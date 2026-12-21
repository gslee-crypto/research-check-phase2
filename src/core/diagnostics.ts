import type {
  CheckItem,
  DiagnosticCode,
  DiagnosticHint,
  ExternalItem,
  InternalItem,
  MatchedItem,
  MatchOptions
} from '../types';
import {
  descPrefixMatch,
  diffDays,
  extractPersonNames,
  fmtWon,
  getMinDateGap,
  hasConflictingNames,
  normCat
} from '../utils/format';

const DIAG_PRIORITY: Record<DiagnosticCode, number> = {
  ITEMIZED_BUNDLE: 1,
  VAT_10: 2,
  CANCELLED_EXT: 3,
  REFUND_NEAR: 4,
  MINOR_DIFF: 5,
  PERIOD_OR_FAR: 6
};

const DUPLICATE_EXEMPT_CAT_RE = /인건비|수당|장려금|보상금/i;
const FOREIGN_CAT_RE = /국외|해외|국제|외화|항공/i;

function pushHint(item: CheckItem, hint: DiagnosticHint): void {
  if (!item.diagnostics) item.diagnostics = [];
  if (item.diagnostics.some((h) => h.code === hint.code)) return;
  item.diagnostics.push(hint);
  item.diagnostics.sort((a, b) => DIAG_PRIORITY[a.code] - DIAG_PRIORITY[b.code]);
}

function getCatNormOfCheck(item: CheckItem, activeCatMap: Record<string, string>): string {
  if (item.catA) return normCat(activeCatMap[item.catA] || item.catA);
  return normCat(item.catB || item.groupKey);
}

function findBoundedSubset<T extends { amt: number }>(
  pool: T[],
  target: number,
  maxItems = 10,
  maxSteps = 3000
): T[] | null {
  const items = pool.slice(0, 20);
  const pickedOut: T[] = [];
  let steps = 0;

  // 뒤에서부터 남은 합계(suffix sum) 가지치기로 10건 탐색도 수 ms 내 완료
  const suffixSum = new Array<number>(items.length + 1).fill(0);
  for (let i = items.length - 1; i >= 0; i--) {
    suffixSum[i] = suffixSum[i + 1] + items[i].amt;
  }

  function dfs(startIdx: number, remain: number, picked: T[]): boolean {
    if (++steps > maxSteps) return false;
    if (remain === 0 && picked.length >= 2) {
      pickedOut.push(...picked);
      return true;
    }
    if (remain <= 0 || picked.length >= maxItems || startIdx >= items.length) return false;
    if (suffixSum[startIdx] < remain) return false;

    for (let i = startIdx; i < items.length; i++) {
      if (items[i].amt > remain) continue;
      picked.push(items[i]);
      if (dfs(i + 1, remain - items[i].amt, picked)) return true;
      picked.pop();
    }
    return false;
  }

  return dfs(0, target, []) ? pickedOut : null;
}

export interface DiagnosticsInput {
  checkList: CheckItem[];
  zeroListB: ExternalItem[];
  activeCatMap: Record<string, string>;
  dateFrom: string;
  dateTo: string;
  opts: MatchOptions;
}

/** P2-1: 미매칭 원인 6종 자동 추론 (사무용품비 등 품목별 분할·합산 N:1 / 1:N 양방향 포함) */
export function attachDiagnostics(input: DiagnosticsInput): void {
  const { checkList, zeroListB, activeCatMap, dateFrom, dateTo, opts } = input;
  const onlyA = checkList.filter((x) => x.type === 'ONLY_A');
  const onlyB = checkList.filter((x) => x.type === 'ONLY_B');
  const creditA = checkList.filter((x) => x.type === 'CREDIT_A');

  const normMap = new Map<string, string>();
  checkList.forEach((x) => normMap.set(x.key, getCatNormOfCheck(x, activeCatMap)));

  const onlyAByNorm = new Map<string, CheckItem[]>();
  const onlyBByNorm = new Map<string, CheckItem[]>();
  onlyA.forEach((a) => {
    const n = normMap.get(a.key) || '';
    if (!n) return;
    const arr = onlyAByNorm.get(n) || [];
    arr.push(a);
    onlyAByNorm.set(n, arr);
  });
  onlyB.forEach((b) => {
    const n = normMap.get(b.key) || '';
    if (!n) return;
    const arr = onlyBByNorm.get(n) || [];
    arr.push(b);
    onlyBByNorm.set(n, arr);
  });

  // ------------------------------------------------------------
  // 1) ITEMIZED_BUNDLE: 사무용품비 등 품목별 분할기표 ↔ 외부 1건 합산 (양방향)
  // ------------------------------------------------------------
  const bundledBKeys = new Set<string>();
  const bundledAKeys = new Set<string>();

  // 1-A. 동일 발의번호(voucher) 내부 N건 합계 = 외부 1건 (품목 수 제한 없음: 2~50건 즉시 포착)
  const voucherGroups = new Map<string, CheckItem[]>();
  for (const a of onlyA) {
    const v = a.voucher.trim();
    const n = normMap.get(a.key) || '';
    if (!v || !n) continue;
    const gk = `${n}::${v}`;
    const arr = voucherGroups.get(gk) || [];
    arr.push(a);
    voucherGroups.set(gk, arr);
  }
  for (const [gk, grp] of voucherGroups.entries()) {
    if (grp.length < 2) continue;
    const n = gk.split('::')[0];
    const voucher = grp[0].voucher.trim();
    const sumAmt = grp.reduce((s, x) => s + x.amt, 0);
    const matchB = (onlyBByNorm.get(n) || []).find(
      (b) => !bundledBKeys.has(b.key) && b.amt === sumAmt
    );
    if (!matchB) continue;

    bundledBKeys.add(matchB.key);
    grp.forEach((x) => bundledAKeys.add(x.key));
    const keysA = grp.map((x) => x.key);
    const sampleDesc = grp.slice(0, 3).map((x) => `${x.desc}(${fmtWon(x.amt)})`).join(' + ') + (grp.length > 3 ? ` 외 ${grp.length - 3}건` : '');

    pushHint(matchB, {
      code: 'ITEMIZED_BUNDLE',
      label: `품목 합산 ${grp.length}건 일치 (동일 발의번호)`,
      detail: `내부 동일 발의번호(${voucher}) ${grp.length}개 품목 합계 = ${fmtWon(sumAmt)} [${sampleDesc}]`,
      memoText: `품목별 분할기표 합산 일치 (${grp.length}건, 발의번호 ${voucher})`,
      actionType: 'MANUAL_MATCH',
      baseCheckKey: matchB.key,
      preselectKeys: keysA
    });

    for (const a of grp) {
      pushHint(a, {
        code: 'ITEMIZED_BUNDLE',
        label: `품목 합산 ${grp.length}건 → 외부 1건 (${fmtWon(sumAmt)})`,
        detail: `동일 발의번호(${voucher}) ${grp.length}건 합계가 외부 '${matchB.desc}'(${fmtWon(sumAmt)})와 일치합니다. 클릭 시 ${grp.length}건 일괄 매칭 창이 열립니다.`,
        memoText: `품목별 분할기표 합산 일치 (${grp.length}건 → 외부 ${fmtWon(sumAmt)})`,
        actionType: 'MANUAL_MATCH',
        baseCheckKey: matchB.key,
        preselectKeys: keysA
      });
    }
  }

  // 1-B. 발의번호가 없거나 다른 경우: 동일 비목 내 동일일자 합산(무제한) 또는 2~10건 부분합(N:1)
  for (const b of onlyB) {
    if (bundledBKeys.has(b.key)) continue;
    const n = normMap.get(b.key) || '';
    const candsA = (onlyAByNorm.get(n) || []).filter((a) => !bundledAKeys.has(a.key) && a.amt < b.amt && !hasConflictingNames(a, b));
    if (candsA.length < 2) continue;

    // 먼저 같은 발의일자 묶음 합계가 정확히 일치하는지 O(N) 확인 (사무용품 10~20건 일괄 구매 대응)
    let foundA: CheckItem[] | null = null;
    const byDate = new Map<string, CheckItem[]>();
    candsA.forEach((a) => {
      if (!a.date) return;
      const arr = byDate.get(a.date) || [];
      arr.push(a);
      byDate.set(a.date, arr);
    });
    const bDate = b.dateB || b.date;
    const dateGroups = Array.from(byDate.entries()).sort((x, y) => diffDays(x[0], bDate) - diffDays(y[0], bDate));
    for (const [, dGrp] of dateGroups) {
      if (dGrp.length >= 2 && dGrp.reduce((s, x) => s + x.amt, 0) === b.amt) {
        foundA = dGrp;
        break;
      }
    }

    if (!foundA) {
      const sorted = [...candsA].sort(
        (x, y) => getMinDateGap(x, { date: b.dateB || b.date, regDate: b.regDateB }) - getMinDateGap(y, { date: b.dateB || b.date, regDate: b.regDateB })
      );
      foundA = findBoundedSubset(sorted, b.amt, 10, 3000);
    }

    if (foundA) {
      bundledBKeys.add(b.key);
      foundA.forEach((x) => bundledAKeys.add(x.key));
      const keysA = foundA.map((x) => x.key);
      const sampleDesc = foundA.slice(0, 3).map((x) => `${x.desc}(${fmtWon(x.amt)})`).join(' + ') + (foundA.length > 3 ? ` 외 ${foundA.length - 3}건` : '');

      pushHint(b, {
        code: 'ITEMIZED_BUNDLE',
        label: `품목 합산 ${foundA.length}건 일치 후보`,
        detail: `내부 ${foundA.length}건 합계 = ${fmtWon(b.amt)} [${sampleDesc}]`,
        memoText: `품목별 분할기표 합산 일치 (${foundA.length}건 합계 ${fmtWon(b.amt)})`,
        actionType: 'MANUAL_MATCH',
        baseCheckKey: b.key,
        preselectKeys: keysA
      });
      for (const a of foundA) {
        pushHint(a, {
          code: 'ITEMIZED_BUNDLE',
          label: `품목 합산 ${foundA.length}건 → 외부 1건 (${fmtWon(b.amt)})`,
          detail: `내부 ${foundA.length}건 합계가 외부 '${b.desc}'(${fmtWon(b.amt)})와 일치합니다. 클릭 시 ${foundA.length}건 일괄 매칭 창이 열립니다.`,
          memoText: `품목별 분할기표 합산 일치 (${foundA.length}건 → 외부 ${fmtWon(b.amt)})`,
          actionType: 'MANUAL_MATCH',
          baseCheckKey: b.key,
          preselectKeys: keysA
        });
      }
    }
  }

  // 1-C. 역방향 1:N (내부 1건 = 외부 2~10건 합산)
  for (const a of onlyA) {
    if (bundledAKeys.has(a.key)) continue;
    const n = normMap.get(a.key) || '';
    const candsB = (onlyBByNorm.get(n) || []).filter((b) => !bundledBKeys.has(b.key) && b.amt < a.amt && !hasConflictingNames(a, b));
    if (candsB.length < 2) continue;
    const sorted = [...candsB].sort(
      (x, y) => getMinDateGap(a, { date: x.dateB || x.date, regDate: x.regDateB }) - getMinDateGap(a, { date: y.dateB || y.date, regDate: y.regDateB })
    );
    const foundB = findBoundedSubset(sorted, a.amt, 10, 3000);
    if (foundB) {
      bundledAKeys.add(a.key);
      foundB.forEach((x) => bundledBKeys.add(x.key));
      const keysB = foundB.map((x) => x.key);
      pushHint(a, {
        code: 'ITEMIZED_BUNDLE',
        label: `외부 ${foundB.length}건 분할 합산 일치 후보`,
        detail: `외부 ${foundB.length}건 합계 = ${fmtWon(a.amt)}`,
        memoText: `외부 분할 집행 합산 일치 (${foundB.length}건 합계 ${fmtWon(a.amt)})`,
        actionType: 'MANUAL_MATCH',
        baseCheckKey: a.key,
        preselectKeys: keysB
      });
      for (const b of foundB) {
        pushHint(b, {
          code: 'ITEMIZED_BUNDLE',
          label: `외부 ${foundB.length}건 합산 → 내부 1건 (${fmtWon(a.amt)})`,
          detail: `외부 ${foundB.length}건 합계가 내부 '${a.desc}'(${fmtWon(a.amt)})와 일치합니다.`,
          memoText: `외부 분할 집행 합산 일치 (${foundB.length}건 → 내부 ${fmtWon(a.amt)})`,
          actionType: 'MANUAL_MATCH',
          baseCheckKey: a.key,
          preselectKeys: keysB
        });
      }
    }
  }

  // ------------------------------------------------------------
  // 2) VAT_10 (부가세 10% 차이) & 3) MINOR_DIFF (소액·환율 차액)
  // ------------------------------------------------------------
  for (const a of onlyA) {
    const nA = normMap.get(a.key) || '';
    const poolB = onlyBByNorm.get(nA) || [];
    let bestVatB: { b: CheckItem; gap: number } | null = null;
    let bestMinorB: { b: CheckItem; diff: number; gap: number; isForeign: boolean } | null = null;

    for (const b of poolB) {
      if (hasConflictingNames(a, b)) continue;
      const gap = getMinDateGap(a, { date: b.dateB || b.date, regDate: b.regDateB });
      if (gap > 45) continue;

      const minAmt = Math.min(a.amt, b.amt);
      const isVat = minAmt >= 1000 && (
        Math.abs(a.amt - Math.round(b.amt * 1.1)) <= 10 ||
        Math.abs(b.amt - Math.round(a.amt * 1.1)) <= 10
      );
      if (isVat && (!bestVatB || gap < bestVatB.gap)) {
        bestVatB = { b, gap };
        continue;
      }

      if (gap <= 30 && a.amt !== b.amt) {
        const diff = Math.abs(a.amt - b.amt);
        const ratio = diff / Math.max(a.amt, b.amt);
        const descOk = descPrefixMatch(a.desc, b.desc, opts.prefixLen);
        const namesA = extractPersonNames(a.desc);
        const personHit = namesA.some((nm) => b.desc.includes(nm));
        const isForeign = FOREIGN_CAT_RE.test(`${a.catA} ${a.desc} ${b.desc}`);
        if (diff <= 10 || (ratio <= 0.03 && (descOk || personHit || isForeign))) {
          if (!bestMinorB || diff < bestMinorB.diff) {
            bestMinorB = { b, diff, gap, isForeign };
          }
        }
      }
    }

    if (bestVatB) {
      const b = bestVatB.b;
      const diff = a.amt - b.amt;
      pushHint(a, {
        code: 'VAT_10',
        label: '부가세(10%) 차이 의심',
        detail: `외부 '${b.desc}' ${fmtWon(b.amt)}와 10% 차이 (차액 ${fmtWon(diff)})`,
        memoText: `부가세(10%) 차액 의심 (외부 ${fmtWon(b.amt)}, 차액 ${fmtWon(diff)})`,
        actionType: 'MANUAL_MATCH',
        baseCheckKey: a.key,
        preselectKeys: [b.key]
      });
      pushHint(b, {
        code: 'VAT_10',
        label: '부가세(10%) 차이 의심',
        detail: `내부 '${a.desc}' ${fmtWon(a.amt)}와 10% 차이 (차액 ${fmtWon(diff)})`,
        memoText: `부가세(10%) 차액 의심 (내부 ${fmtWon(a.amt)}, 차액 ${fmtWon(diff)})`,
        actionType: 'MANUAL_MATCH',
        baseCheckKey: b.key,
        preselectKeys: [a.key]
      });
    } else if (bestMinorB) {
      const { b, diff, isForeign } = bestMinorB;
      const tag = diff <= 10 ? '원단위 절사' : (isForeign ? '환율·수수료 차액' : '소액 차액');
      pushHint(a, {
        code: 'MINOR_DIFF',
        label: `${tag} 의심 (차액 ${fmtWon(diff)})`,
        detail: `외부 '${b.desc}' (${fmtWon(b.amt)})와 ${fmtWon(diff)} 차이`,
        memoText: `${tag} 의심 (외부 ${fmtWon(b.amt)}, 차액 ${fmtWon(diff)})`,
        actionType: 'MANUAL_MATCH',
        baseCheckKey: a.key,
        preselectKeys: [b.key]
      });
      pushHint(b, {
        code: 'MINOR_DIFF',
        label: `${tag} 의심 (차액 ${fmtWon(diff)})`,
        detail: `내부 '${a.desc}' (${fmtWon(a.amt)})와 ${fmtWon(diff)} 차이`,
        memoText: `${tag} 의심 (내부 ${fmtWon(a.amt)}, 차액 ${fmtWon(diff)})`,
        actionType: 'MANUAL_MATCH',
        baseCheckKey: b.key,
        preselectKeys: [a.key]
      });
    }
  }

  // ------------------------------------------------------------
  // 4) CANCELLED_EXT: 외부 취소·0원 이력 존재 (ONLY_A)
  // ------------------------------------------------------------
  const excludedZeros = zeroListB.filter((z) => z.isExcluded);
  if (excludedZeros.length) {
    for (const a of onlyA) {
      const nA = normMap.get(a.key) || '';
      const hitZ = excludedZeros.find((z) => {
        if (z.catNorm !== nA) return false;
        const gap = getMinDateGap(a, z);
        if (gap > 45) return false;
        if (Math.abs(z.amt) === a.amt) return true;
        return z.amt === 0 && descPrefixMatch(a.desc, z.desc, opts.prefixLen);
      });
      if (hitZ) {
        pushHint(a, {
          code: 'CANCELLED_EXT',
          label: '외부 취소·0원 이력 존재',
          detail: `외부 시스템에 취소/0원 건('${hitZ.desc}', ${hitZ.date || hitZ.regDate || '-'})이 존재합니다. 내부 미반납 여부를 확인하세요.`,
          memoText: `외부 취소·0원 이력 확인 필요 (${hitZ.date || hitZ.regDate || ''})`,
          actionType: 'LOOKUP_EXT'
        });
      }
    }
  }

  // ------------------------------------------------------------
  // 5) REFUND_NEAR: 반납 허용일 초과 상쇄 / 부분 차감 후보
  // ------------------------------------------------------------
  for (const a of onlyA) {
    const nA = normMap.get(a.key) || '';
    const sameCredit = creditA.find((c) => c.catA === a.catA && c.amt === a.amt);
    if (sameCredit) {
      const gap = diffDays(a.date, sameCredit.date);
      pushHint(a, {
        code: 'REFUND_NEAR',
        label: `내부 동일 대변 존재 (${gap === 9999 ? '일자 미상' : `${gap}일 차`})`,
        detail: `같은 비목에 동일 금액 대변('${sameCredit.desc}', ${sameCredit.date || '-'})이 있으나 반납 허용일/선후 기준을 벗어나 미상쇄되었습니다.`,
        memoText: `내부 반납 상쇄 확인 필요 (${sameCredit.date || ''} 대변)`,
        actionType: 'LOOKUP_INT'
      });
      pushHint(sameCredit, {
        code: 'REFUND_NEAR',
        label: `내부 동일 차변 존재 (${gap === 9999 ? '일자 미상' : `${gap}일 차`})`,
        detail: `같은 비목에 동일 금액 차변('${a.desc}', ${a.date || '-'})이 있습니다.`,
        memoText: `내부 지출 반납 상쇄 확인 필요 (${a.date || ''} 차변)`,
        actionType: 'LOOKUP_INT'
      });
    } else {
      const partialB = (onlyBByNorm.get(nA) || []).find((b) => {
        if (a.amt <= b.amt) return false;
        const need = a.amt - b.amt;
        if (b.restoreAmt > 0 && b.restoreAmt === need) return true;
        return creditA.some((c) => normMap.get(c.key) === nA && c.amt === need);
      });
      if (partialB) {
        const diff = a.amt - partialB.amt;
        pushHint(a, {
          code: 'REFUND_NEAR',
          label: `부분 반납/복원 차감 후보 (${fmtWon(diff)})`,
          detail: `외부 ${fmtWon(partialB.amt)} + 반납/복원 ${fmtWon(diff)} = 내부 ${fmtWon(a.amt)}`,
          memoText: `부분 반납/복원 차감 확인 (${fmtWon(diff)})`,
          actionType: 'MANUAL_MATCH',
          baseCheckKey: a.key,
          preselectKeys: [partialB.key]
        });
      }
    }
  }

  // ------------------------------------------------------------
  // 6) PERIOD_OR_FAR: 기간 필터 경계 또는 날짜 초과 타비목 동일 금액
  // ------------------------------------------------------------
  const onlyBByAmt = new Map<number, CheckItem[]>();
  onlyB.forEach((b) => {
    const arr = onlyBByAmt.get(b.amt) || [];
    arr.push(b);
    onlyBByAmt.set(b.amt, arr);
  });

  for (const a of onlyA) {
    const nA = normMap.get(a.key) || '';
    const farCrossB = (onlyBByAmt.get(a.amt) || []).find((b) => {
      if (normMap.get(b.key) === nA || hasConflictingNames(a, b)) return false;
      const gap = getMinDateGap(a, { date: b.dateB || b.date, regDate: b.regDateB });
      return gap > 45 && gap <= 180;
    });
    if (farCrossB) {
      const gap = getMinDateGap(a, { date: farCrossB.dateB || farCrossB.date, regDate: farCrossB.regDateB });
      pushHint(a, {
        code: 'PERIOD_OR_FAR',
        label: `타비목 동일금액 (${gap}일 차)`,
        detail: `외부 [${farCrossB.catB}] '${farCrossB.desc}' (${farCrossB.date || '-'})와 금액 일치`,
        memoText: `타비목·시차 확인 (${farCrossB.catB}, ${gap}일 차)`,
        actionType: 'MANUAL_MATCH',
        baseCheckKey: a.key,
        preselectKeys: [farCrossB.key]
      });
    }
  }

  if (dateFrom || dateTo) {
    for (const item of checkList) {
      if (item.type !== 'ONLY_A' && item.type !== 'ONLY_B') continue;
      const d = item.date || item.dateB;
      if (!d) continue;
      const nearFrom = Boolean(dateFrom && diffDays(d, dateFrom) <= 14);
      const nearTo = Boolean(dateTo && diffDays(d, dateTo) <= 14);
      if (nearFrom || nearTo) {
        pushHint(item, {
          code: 'PERIOD_OR_FAR',
          label: '기간 필터 경계 시차 의심',
          detail: `조회 기간 경계(${nearFrom ? dateFrom : dateTo}) ±14일 이내 건으로 상대 시스템 일자가 기간 밖에 있을 수 있습니다.`,
          memoText: '기간 경계 결제·이체 시차 확인 필요',
          actionType: item.type === 'ONLY_A' ? 'LOOKUP_EXT' : 'LOOKUP_INT'
        });
      }
    }
  }
}

/** P2-6: 이중 기표(중복 결제) 의심 경량 탐지 (인건비·수당 등 반복 지급 비목 자동 제외) */
export function attachDuplicateWarnings(
  debitsA: InternalItem[],
  listB: ExternalItem[],
  checkList: CheckItem[],
  matchedList: MatchedItem[]
): void {
  const sigCountA = new Map<string, number>();
  const keyToSigA = new Map<string, string>();
  for (const a of debitsA) {
    const cleanDesc = a.desc.replace(/\s+/g, '').toLowerCase();
    if (!a.date || cleanDesc.length < 2 || DUPLICATE_EXEMPT_CAT_RE.test(a.catA)) continue;
    const sig = `A|${a.date}|${a.catA}|${a.amt}|${cleanDesc}`;
    keyToSigA.set(a.key, sig);
    sigCountA.set(sig, (sigCountA.get(sig) || 0) + 1);
  }

  const sigCountB = new Map<string, number>();
  const keyToSigB = new Map<string, string>();
  for (const b of listB) {
    const cleanDesc = b.desc.replace(/\s+/g, '').toLowerCase();
    const effDate = b.date || b.regDate;
    if (!effDate || cleanDesc.length < 2 || DUPLICATE_EXEMPT_CAT_RE.test(b.catB)) continue;
    const sig = `B|${effDate}|${b.catB}|${b.amt}|${cleanDesc}`;
    keyToSigB.set(b.key, sig);
    sigCountB.set(sig, (sigCountB.get(sig) || 0) + 1);
  }

  const dupCountOfA = (key: string): number => {
    const sig = keyToSigA.get(key);
    const cnt = sig ? (sigCountA.get(sig) || 0) : 0;
    return cnt >= 2 ? cnt : 0;
  };
  const dupCountOfB = (key: string): number => {
    const sig = keyToSigB.get(key);
    const cnt = sig ? (sigCountB.get(sig) || 0) : 0;
    return cnt >= 2 ? cnt : 0;
  };

  for (const item of checkList) {
    const cnt = Math.max(
      item.keyA ? dupCountOfA(item.keyA) : 0,
      item.keyB ? dupCountOfB(item.keyB) : 0
    );
    if (cnt >= 2) item.duplicateCount = cnt;
  }

  for (const m of matchedList) {
    if (m.isInternalOffset) continue;
    const keysA = Array.isArray(m.keysA) && m.keysA.length ? m.keysA : (m.keyA ? [m.keyA] : []);
    const keysB = Array.isArray(m.keysB) && m.keysB.length ? m.keysB : (m.keyB ? [m.keyB] : []);
    let maxCnt = 0;
    keysA.forEach((k) => { maxCnt = Math.max(maxCnt, dupCountOfA(k)); });
    keysB.forEach((k) => { maxCnt = Math.max(maxCnt, dupCountOfB(k)); });
    if (maxCnt >= 2) m.duplicateCount = maxCnt;
  }
}
