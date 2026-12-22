import type {
  CheckItem, DiagnosticCode, DiagnosticHint, ExternalItem,
  InternalItem, MatchedItem, MatchOptions
} from '../types';
import {
  descPrefixMatch, diffDays, extractPersonNames, fmtWon,
  getMinDateGap, hasConflictingNames, normCat
} from '../utils/format';
import { findSubsetSum } from '../utils/subsetSum';

const DIAG_PRIORITY: Record<DiagnosticCode, number> = {
  ITEMIZED_BUNDLE: 1, VAT_10: 2, CANCELLED_EXT: 3, REFUND_NEAR: 4, MINOR_DIFF: 5, PERIOD_OR_FAR: 6
};
const DUPLICATE_EXEMPT_CAT_RE = /인건비|수당|장려금|보상금/i;
const FOREIGN_CAT_RE = /국외|해외|국제|외화|항공/i;
const TRAVEL_CAT_OR_DESC_RE = /출장|여비/i;
const ACCOMPANY_COUNT_RE = /외\s*(\d+)\s*(?:명|인)/;

export interface DiagnosticsInput {
  checkList: CheckItem[];
  zeroListB: ExternalItem[];
  activeCatMap: Record<string, string>;
  dateFrom: string;
  dateTo: string;
  opts: MatchOptions;
}

interface DiagContext {
  onlyA: CheckItem[];
  onlyB: CheckItem[];
  creditA: CheckItem[];
  normMap: Map<string, string>;
  onlyAByNorm: Map<string, CheckItem[]>;
  onlyBByNorm: Map<string, CheckItem[]>;
}

/**
 * 출장비 적요에 '외 N명 / 외 N인'이 기입된 경우 정상 허용 건수(1 + N)를 산출
 * - 예: '정다혜 외 1명' -> 2건까지 정상, 3건 이상일 때 중복 의심
 * - 예: '홍길동 외 2명' -> 3건까지 정상, 4건 이상일 때 중복 의심
 */
export function getExpectedDuplicateLimit(cat: string, desc: string): number {
  if (!TRAVEL_CAT_OR_DESC_RE.test(`${cat} ${desc}`)) return 1;
  const m = String(desc || '').match(ACCOMPANY_COUNT_RE);
  if (!m) return 1;
  const extra = parseInt(m[1], 10);
  if (!Number.isFinite(extra) || extra < 1 || extra > 100) return 1;
  return 1 + extra;
}

function pushHint(item: CheckItem, hint: DiagnosticHint): void {
  if (!item.diagnostics) item.diagnostics = [];
  if (item.diagnostics.some((h) => h.code === hint.code)) return;
  item.diagnostics.push(hint);
  item.diagnostics.sort((a, b) => DIAG_PRIORITY[a.code] - DIAG_PRIORITY[b.code]);
}

function attachBundlePairHints(
  itemsA: CheckItem[],
  itemB: CheckItem,
  voucher: string,
  bundledAKeys: Set<string>,
  bundledBKeys: Set<string>
): void {
  bundledBKeys.add(itemB.key);
  itemsA.forEach((x) => bundledAKeys.add(x.key));
  const keysA = itemsA.map((x) => x.key);
  const sample = itemsA.slice(0, 3).map((x) => `${x.desc}(${fmtWon(x.amt)})`).join(' + ') + (itemsA.length > 3 ? ` 외 ${itemsA.length - 3}건` : '');
  const byVoucher = Boolean(voucher);

  pushHint(itemB, {
    code: 'ITEMIZED_BUNDLE',
    label: byVoucher ? `품목 합산 ${itemsA.length}건 일치 (동일 발의번호)` : `품목 합산 ${itemsA.length}건 일치 후보`,
    detail: `${byVoucher ? `내부 동일 발의번호(${voucher}) ` : '내부 '}${itemsA.length}건 합계 = ${fmtWon(itemB.amt)} [${sample}]`,
    memoText: byVoucher ? `품목별 분할기표 합산 일치 (${itemsA.length}건, 발의번호 ${voucher})` : `품목별 분할기표 합산 일치 (${itemsA.length}건 합계 ${fmtWon(itemB.amt)})`,
    actionType: 'MANUAL_MATCH',
    baseCheckKey: itemB.key,
    preselectKeys: keysA
  });
  for (const a of itemsA) {
    pushHint(a, {
      code: 'ITEMIZED_BUNDLE',
      label: `품목 합산 ${itemsA.length}건 → 외부 1건 (${fmtWon(itemB.amt)})`,
      detail: `${byVoucher ? `동일 발의번호(${voucher}) ` : '내부 '}${itemsA.length}건 합계가 외부 '${itemB.desc}'(${fmtWon(itemB.amt)})와 일치합니다. 클릭 시 ${itemsA.length}건 일괄 매칭 창이 열립니다.`,
      memoText: `품목별 분할기표 합산 일치 (${itemsA.length}건 → 외부 ${fmtWon(itemB.amt)})`,
      actionType: 'MANUAL_MATCH',
      baseCheckKey: itemB.key,
      preselectKeys: keysA
    });
  }
}

/** 1) 사무용품비 등 품목별 분할기표 ↔ 외부 1건 합산 (발의번호 · 동일일자 · 2~10건 부분합 양방향) */
function detectItemizedBundles(ctx: DiagContext): void {
  const bundledA = new Set<string>();
  const bundledB = new Set<string>();

  const byVoucher = new Map<string, CheckItem[]>();
  for (const a of ctx.onlyA) {
    const v = a.voucher.trim();
    const n = ctx.normMap.get(a.key) || '';
    if (!v || !n) continue;
    const gk = `${n}::${v}`;
    const arr = byVoucher.get(gk) || [];
    arr.push(a);
    byVoucher.set(gk, arr);
  }
  for (const [gk, grp] of byVoucher.entries()) {
    if (grp.length < 2) continue;
    const n = gk.split('::')[0];
    const sumAmt = grp.reduce((s, x) => s + x.amt, 0);
    const matchB = (ctx.onlyBByNorm.get(n) || []).find((b) => !bundledB.has(b.key) && b.amt === sumAmt);
    if (matchB) attachBundlePairHints(grp, matchB, grp[0].voucher.trim(), bundledA, bundledB);
  }

  for (const b of ctx.onlyB) {
    if (bundledB.has(b.key)) continue;
    const n = ctx.normMap.get(b.key) || '';
    const candsA = (ctx.onlyAByNorm.get(n) || []).filter((a) => !bundledA.has(a.key) && a.amt < b.amt && !hasConflictingNames(a, b));
    if (candsA.length < 2) continue;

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
      if (dGrp.length >= 2 && dGrp.reduce((s, x) => s + x.amt, 0) === b.amt) { foundA = dGrp; break; }
    }

    if (!foundA) {
      const refB = { date: bDate, regDate: b.regDateB };
      const near = candsA.filter((a) => getMinDateGap(a, refB) <= 14).sort((x, y) => getMinDateGap(x, refB) - getMinDateGap(y, refB));
      const pool = near.length >= 2 ? near : [...candsA].sort((x, y) => getMinDateGap(x, refB) - getMinDateGap(y, refB));
      foundA = findSubsetSum(pool, b.amt, 10, 30, 3000);
    }
    if (foundA) attachBundlePairHints(foundA, b, '', bundledA, bundledB);
  }

  for (const a of ctx.onlyA) {
    if (bundledA.has(a.key)) continue;
    const n = ctx.normMap.get(a.key) || '';
    const candsB = (ctx.onlyBByNorm.get(n) || []).filter((b) => !bundledB.has(b.key) && b.amt < a.amt && !hasConflictingNames(a, b));
    if (candsB.length < 2) continue;
    const sorted = [...candsB].sort(
      (x, y) => getMinDateGap(a, { date: x.dateB || x.date, regDate: x.regDateB }) - getMinDateGap(a, { date: y.dateB || y.date, regDate: y.regDateB })
    );
    const foundB = findSubsetSum(sorted, a.amt, 10, 30, 3000);
    if (!foundB) continue;
    bundledA.add(a.key);
    foundB.forEach((x) => bundledB.add(x.key));
    const keysB = foundB.map((x) => x.key);
    pushHint(a, {
      code: 'ITEMIZED_BUNDLE', label: `외부 ${foundB.length}건 분할 합산 일치 후보`, detail: `외부 ${foundB.length}건 합계 = ${fmtWon(a.amt)}`,
      memoText: `외부 분할 집행 합산 일치 (${foundB.length}건 합계 ${fmtWon(a.amt)})`, actionType: 'MANUAL_MATCH', baseCheckKey: a.key, preselectKeys: keysB
    });
    for (const b of foundB) {
      pushHint(b, {
        code: 'ITEMIZED_BUNDLE', label: `외부 ${foundB.length}건 합산 → 내부 1건 (${fmtWon(a.amt)})`,
        detail: `외부 ${foundB.length}건 합계가 내부 '${a.desc}'(${fmtWon(a.amt)})와 일치합니다.`,
        memoText: `외부 분할 집행 합산 일치 (${foundB.length}건 → 내부 ${fmtWon(a.amt)})`, actionType: 'MANUAL_MATCH', baseCheckKey: a.key, preselectKeys: keysB
      });
    }
  }
}

/** 2) VAT_10 & 3) MINOR_DIFF */
function detectVatAndMinorDiff(ctx: DiagContext, opts: MatchOptions): void {
  for (const a of ctx.onlyA) {
    const poolB = ctx.onlyBByNorm.get(ctx.normMap.get(a.key) || '') || [];
    let bestVat: { b: CheckItem; gap: number } | null = null;
    let bestMinor: { b: CheckItem; diff: number; isForeign: boolean } | null = null;

    for (const b of poolB) {
      if (hasConflictingNames(a, b)) continue;
      const gap = getMinDateGap(a, { date: b.dateB || b.date, regDate: b.regDateB });
      if (gap > 45) continue;

      const minAmt = Math.min(a.amt, b.amt);
      const isVat = minAmt >= 1000 && (Math.abs(a.amt - Math.round(b.amt * 1.1)) <= 10 || Math.abs(b.amt - Math.round(a.amt * 1.1)) <= 10);
      if (isVat && (!bestVat || gap < bestVat.gap)) { bestVat = { b, gap }; continue; }

      if (gap <= 30 && a.amt !== b.amt) {
        const diff = Math.abs(a.amt - b.amt);
        const ratio = diff / Math.max(a.amt, b.amt);
        const descOk = descPrefixMatch(a.desc, b.desc, opts.prefixLen);
        const personHit = extractPersonNames(a.desc).some((nm) => b.desc.includes(nm));
        const isForeign = FOREIGN_CAT_RE.test(`${a.catA} ${a.desc} ${b.desc}`);
        if ((diff <= 10 || (ratio <= 0.03 && (descOk || personHit || isForeign))) && (!bestMinor || diff < bestMinor.diff)) {
          bestMinor = { b, diff, isForeign };
        }
      }
    }

    if (bestVat) {
      const b = bestVat.b;
      const diff = a.amt - b.amt;
      pushHint(a, { code: 'VAT_10', label: '부가세(10%) 차이 의심', detail: `외부 '${b.desc}' ${fmtWon(b.amt)}와 10% 차이 (차액 ${fmtWon(diff)})`, memoText: `부가세(10%) 차액 의심 (외부 ${fmtWon(b.amt)}, 차액 ${fmtWon(diff)})`, actionType: 'MANUAL_MATCH', baseCheckKey: a.key, preselectKeys: [b.key] });
      pushHint(b, { code: 'VAT_10', label: '부가세(10%) 차이 의심', detail: `내부 '${a.desc}' ${fmtWon(a.amt)}와 10% 차이 (차액 ${fmtWon(diff)})`, memoText: `부가세(10%) 차액 의심 (내부 ${fmtWon(a.amt)}, 차액 ${fmtWon(diff)})`, actionType: 'MANUAL_MATCH', baseCheckKey: b.key, preselectKeys: [a.key] });
    } else if (bestMinor) {
      const { b, diff, isForeign } = bestMinor;
      const tag = diff <= 10 ? '원단위 절사' : (isForeign ? '환율·수수료 차액' : '소액 차액');
      pushHint(a, { code: 'MINOR_DIFF', label: `${tag} 의심 (차액 ${fmtWon(diff)})`, detail: `외부 '${b.desc}' (${fmtWon(b.amt)})와 ${fmtWon(diff)} 차이`, memoText: `${tag} 의심 (외부 ${fmtWon(b.amt)}, 차액 ${fmtWon(diff)})`, actionType: 'MANUAL_MATCH', baseCheckKey: a.key, preselectKeys: [b.key] });
      pushHint(b, { code: 'MINOR_DIFF', label: `${tag} 의심 (차액 ${fmtWon(diff)})`, detail: `내부 '${a.desc}' (${fmtWon(a.amt)})와 ${fmtWon(diff)} 차이`, memoText: `${tag} 의심 (내부 ${fmtWon(a.amt)}, 차액 ${fmtWon(diff)})`, actionType: 'MANUAL_MATCH', baseCheckKey: b.key, preselectKeys: [a.key] });
    }
  }
}

/** 4) CANCELLED_EXT */
function detectCancelledExt(ctx: DiagContext, zeroListB: ExternalItem[], opts: MatchOptions): void {
  const excludedZeros = zeroListB.filter((z) => z.isExcluded);
  if (!excludedZeros.length) return;
  for (const a of ctx.onlyA) {
    const nA = ctx.normMap.get(a.key) || '';
    const hitZ = excludedZeros.find((z) => {
      if (z.catNorm !== nA || getMinDateGap(a, z) > 45) return false;
      return Math.abs(z.amt) === a.amt || (z.amt === 0 && descPrefixMatch(a.desc, z.desc, opts.prefixLen));
    });
    if (hitZ) {
      pushHint(a, {
        code: 'CANCELLED_EXT', label: '외부 취소·0원 이력 존재',
        detail: `외부 시스템에 취소/0원 건('${hitZ.desc}', ${hitZ.date || hitZ.regDate || '-'})이 존재합니다. 내부 미반납 여부를 확인하세요.`,
        memoText: `외부 취소·0원 이력 확인 필요 (${hitZ.date || hitZ.regDate || ''})`, actionType: 'LOOKUP_EXT', highlightKey: hitZ.key
      });
    }
  }
}

/** 5) REFUND_NEAR (Set 기반 O(1) 부분 반납 조회 + 수동 내부 상쇄 원클릭 연동) */
function detectRefundNear(ctx: DiagContext): void {
  const creditByCatAmt = new Map<string, CheckItem>();
  const creditNormAmtSet = new Set<string>();
  ctx.creditA.forEach((c) => {
    const ck = `${c.catA}:${c.amt}`;
    if (!creditByCatAmt.has(ck)) creditByCatAmt.set(ck, c);
    const n = ctx.normMap.get(c.key) || '';
    if (n) creditNormAmtSet.add(`${n}:${c.amt}`);
  });

  for (const a of ctx.onlyA) {
    const nA = ctx.normMap.get(a.key) || '';
    const sameCredit = creditByCatAmt.get(`${a.catA}:${a.amt}`);
    if (sameCredit) {
      const gap = diffDays(a.date, sameCredit.date);
      const gapTxt = gap === 9999 ? '일자 미상' : `${gap}일 차`;
      pushHint(a, {
        code: 'REFUND_NEAR', label: `내부 동일 대변 존재 (${gapTxt})`,
        detail: `같은 비목에 동일 금액 대변('${sameCredit.desc}', ${sameCredit.date || '-'})이 있습니다. 클릭 시 수동 내부 상쇄 창이 열립니다.`,
        memoText: `내부 반납 상쇄 확인 필요 (${sameCredit.date || ''} 대변)`,
        actionType: 'MANUAL_OFFSET', baseCheckKey: a.key, preselectKeys: [sameCredit.key], highlightKey: sameCredit.keyA
      });
      pushHint(sameCredit, {
        code: 'REFUND_NEAR', label: `내부 동일 차변 존재 (${gapTxt})`,
        detail: `같은 비목에 동일 금액 차변('${a.desc}', ${a.date || '-'})이 있습니다. 클릭 시 수동 내부 상쇄 창이 열립니다.`,
        memoText: `내부 지출 반납 상쇄 확인 필요 (${a.date || ''} 차변)`,
        actionType: 'MANUAL_OFFSET', baseCheckKey: sameCredit.key, preselectKeys: [a.key], highlightKey: a.keyA
      });
    } else {
      const partialB = (ctx.onlyBByNorm.get(nA) || []).find((b) => {
        if (a.amt <= b.amt) return false;
        const need = a.amt - b.amt;
        return (b.restoreAmt > 0 && b.restoreAmt === need) || creditNormAmtSet.has(`${nA}:${need}`);
      });
      if (partialB) {
        const diff = a.amt - partialB.amt;
        pushHint(a, {
          code: 'REFUND_NEAR', label: `부분 반납/복원 차감 후보 (${fmtWon(diff)})`,
          detail: `외부 ${fmtWon(partialB.amt)} + 반납/복원 ${fmtWon(diff)} = 내부 ${fmtWon(a.amt)}`,
          memoText: `부분 반납/복원 차감 확인 (${fmtWon(diff)})`,
          actionType: 'MANUAL_MATCH', baseCheckKey: a.key, preselectKeys: [partialB.key]
        });
      }
    }
  }
}

/** 6) PERIOD_OR_FAR */
function detectPeriodOrFar(ctx: DiagContext, checkList: CheckItem[], dateFrom: string, dateTo: string): void {
  const onlyBByAmt = new Map<number, CheckItem[]>();
  ctx.onlyB.forEach((b) => {
    const arr = onlyBByAmt.get(b.amt) || [];
    arr.push(b);
    onlyBByAmt.set(b.amt, arr);
  });

  for (const a of ctx.onlyA) {
    const nA = ctx.normMap.get(a.key) || '';
    const farCrossB = (onlyBByAmt.get(a.amt) || []).find((b) => {
      if (ctx.normMap.get(b.key) === nA || hasConflictingNames(a, b)) return false;
      const gap = getMinDateGap(a, { date: b.dateB || b.date, regDate: b.regDateB });
      return gap > 45 && gap <= 180;
    });
    if (farCrossB) {
      const gap = getMinDateGap(a, { date: farCrossB.dateB || farCrossB.date, regDate: farCrossB.regDateB });
      pushHint(a, {
        code: 'PERIOD_OR_FAR', label: `타비목 동일금액 (${gap}일 차)`,
        detail: `외부 [${farCrossB.catB}] '${farCrossB.desc}' (${farCrossB.date || '-'})와 금액 일치`,
        memoText: `타비목·시차 확인 (${farCrossB.catB}, ${gap}일 차)`,
        actionType: 'MANUAL_MATCH', baseCheckKey: a.key, preselectKeys: [farCrossB.key]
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
          code: 'PERIOD_OR_FAR', label: '기간 필터 경계 시차 의심',
          detail: `조회 기간 경계(${nearFrom ? dateFrom : dateTo}) ±14일 이내 건으로 상대 시스템 일자가 기간 밖에 있을 수 있습니다.`,
          memoText: '기간 경계 결제·이체 시차 확인 필요',
          actionType: item.type === 'ONLY_A' ? 'LOOKUP_EXT' : 'LOOKUP_INT'
        });
      }
    }
  }
}

export function attachDiagnostics(input: DiagnosticsInput): void {
  const { checkList, zeroListB, activeCatMap, dateFrom, dateTo, opts } = input;
  const normMap = new Map<string, string>();
  checkList.forEach((x) => normMap.set(x.key, x.catA ? normCat(activeCatMap[x.catA] || x.catA) : normCat(x.catB || x.groupKey)));

  const onlyA = checkList.filter((x) => x.type === 'ONLY_A');
  const onlyB = checkList.filter((x) => x.type === 'ONLY_B');
  const creditA = checkList.filter((x) => x.type === 'CREDIT_A');

  const onlyAByNorm = new Map<string, CheckItem[]>();
  const onlyBByNorm = new Map<string, CheckItem[]>();
  onlyA.forEach((a) => { const n = normMap.get(a.key); if (n) { const arr = onlyAByNorm.get(n) || []; arr.push(a); onlyAByNorm.set(n, arr); } });
  onlyB.forEach((b) => { const n = normMap.get(b.key); if (n) { const arr = onlyBByNorm.get(n) || []; arr.push(b); onlyBByNorm.set(n, arr); } });

  const ctx: DiagContext = { onlyA, onlyB, creditA, normMap, onlyAByNorm, onlyBByNorm };
  detectItemizedBundles(ctx);
  detectVatAndMinorDiff(ctx, opts);
  detectCancelledExt(ctx, zeroListB, opts);
  detectRefundNear(ctx);
  detectPeriodOrFar(ctx, checkList, dateFrom, dateTo);
}

/** P2-6: 이중 기표(중복 결제) 의심 경량 탐지 (인건비·수당 제외 · 출장비 '외 N명' 허용 · 발의번호 구분) */
export function attachDuplicateWarnings(
  debitsA: InternalItem[],
  listB: ExternalItem[],
  checkList: CheckItem[],
  matchedList: MatchedItem[]
): void {
  const sigCountA = new Map<string, number>();
  const sigLimitA = new Map<string, number>();
  const keyToSigA = new Map<string, string>();
  const debitByKey = new Map<string, InternalItem>();

  for (const a of debitsA) {
    debitByKey.set(a.key, a);
    const cleanDesc = a.desc.replace(/\s+/g, '').toLowerCase();
    const voucherKey = a.voucher.trim().toLowerCase();
    if (!a.date || cleanDesc.length < 2 || DUPLICATE_EXEMPT_CAT_RE.test(a.catA)) continue;
    const sig = `A|${a.date}|${a.catA}|${a.amt}|${cleanDesc}|${voucherKey}`;
    keyToSigA.set(a.key, sig);
    sigCountA.set(sig, (sigCountA.get(sig) || 0) + 1);
    if (!sigLimitA.has(sig)) sigLimitA.set(sig, getExpectedDuplicateLimit(a.catA, a.desc));
  }

  const sigCountB = new Map<string, number>();
  const sigLimitB = new Map<string, number>();
  const keyToSigB = new Map<string, string>();

  for (const b of listB) {
    const cleanDesc = b.desc.replace(/\s+/g, '').toLowerCase();
    const effDate = b.date || b.regDate;
    if (!effDate || cleanDesc.length < 2 || DUPLICATE_EXEMPT_CAT_RE.test(b.catB)) continue;
    const sig = `B|${effDate}|${b.catB}|${b.amt}|${cleanDesc}`;
    keyToSigB.set(b.key, sig);
    sigCountB.set(sig, (sigCountB.get(sig) || 0) + 1);
    if (!sigLimitB.has(sig)) sigLimitB.set(sig, getExpectedDuplicateLimit(b.catB, b.desc));
  }

  // [H-1] 일치 내역에서 일반 비목(limit === 1)의 외부 건들이 서로 다른 내부 발의번호로 모두 정상 매칭된 경우 dupB 오탐 억제
  const sigBMatchedVouchers = new Map<string, Set<string>>();
  const sigBMatchedCount = new Map<string, number>();
  for (const m of matchedList) {
    if (m.isInternalOffset) continue;
    const keysA = m.keysA?.length ? m.keysA : (m.keyA ? [m.keyA] : []);
    const keysB = m.keysB?.length ? m.keysB : (m.keyB ? [m.keyB] : []);
    const vouchers = keysA.map((k) => debitByKey.get(k)?.voucher.trim().toLowerCase() || '').filter(Boolean);
    const vSig = vouchers.length ? Array.from(new Set(vouchers)).sort().join(',') : '';
    for (const kb of keysB) {
      const sigB = keyToSigB.get(kb);
      if (!sigB) continue;
      sigBMatchedCount.set(sigB, (sigBMatchedCount.get(sigB) || 0) + 1);
      if (vSig) {
        let set = sigBMatchedVouchers.get(sigB);
        if (!set) { set = new Set(); sigBMatchedVouchers.set(sigB, set); }
        set.add(vSig);
      }
    }
  }

  const dupA = (k: string) => {
    const sig = keyToSigA.get(k);
    if (!sig) return 0;
    const cnt = sigCountA.get(sig) || 0;
    const limit = sigLimitA.get(sig) || 1;
    return cnt > limit ? cnt : 0;
  };
  const dupB = (k: string, allowVoucherSuppress = false) => {
    const sig = keyToSigB.get(k);
    if (!sig) return 0;
    const cnt = sigCountB.get(sig) || 0;
    const limit = sigLimitB.get(sig) || 1;
    if (cnt <= limit) return 0;
    if (allowVoucherSuppress && limit === 1) {
      const matchedCnt = sigBMatchedCount.get(sig) || 0;
      const distinctVouchers = sigBMatchedVouchers.get(sig)?.size || 0;
      if (matchedCnt === cnt && distinctVouchers === cnt) return 0;
    }
    return cnt;
  };

  for (const item of checkList) {
    const cnt = Math.max(item.keyA ? dupA(item.keyA) : 0, item.keyB ? dupB(item.keyB, false) : 0);
    if (cnt >= 2) item.duplicateCount = cnt;
  }
  for (const m of matchedList) {
    if (m.isInternalOffset) continue;
    const keysA = m.keysA?.length ? m.keysA : (m.keyA ? [m.keyA] : []);
    const keysB = m.keysB?.length ? m.keysB : (m.keyB ? [m.keyB] : []);
    let maxCnt = 0;
    keysA.forEach((k) => { maxCnt = Math.max(maxCnt, dupA(k)); });
    keysB.forEach((k) => { maxCnt = Math.max(maxCnt, dupB(k, true)); });
    if (maxCnt >= 2) m.duplicateCount = maxCnt;
  }
}
