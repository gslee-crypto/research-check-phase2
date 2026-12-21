import type {
  ActiveColKeys, ApprovedCrossPair, CheckItem, CompareResult, ExternalItem,
  InternalItem, ManualPair, MatchedItem, MatchOptions, Preset, UploadedFile
} from '../types';
import {
  descPrefixMatch, diffDays, fmtWon, getMinDateGap, hasConflictingEmbeddedDates,
  hasConflictingNames, isSummaryRow, normalizeDate, normCat, parseAmount
} from '../utils/format';
import { attachMatchConfidences } from './confidence';
import { attachDiagnostics, attachDuplicateWarnings } from './diagnostics';
import { buildSummaryGroups, type ExtCatStat, type InternalCatStat } from './summary';

export interface CompareInput {
  filesA: UploadedFile[];
  filesB: UploadedFile[];
  cols: ActiveColKeys;
  catsA: string[];
  activeCatMap: Record<string, string>;
  excludedCatsA: Set<string>;
  preset: Preset;
  dateFrom: string;
  dateTo: string;
  opts: MatchOptions;
  manualPairs: ManualPair[];
  approvedCross: ApprovedCrossPair[];
  undoneKeys: string[];
}

/**
 * P2-4: 동일 금액 경합 버킷 전역 최적 매칭 (최대 매칭 건수 우선 → 총 유사도 점수 최대화)
 * - N <= 10 소규모 경합은 정확 최적 배정(Branch & Bound)
 * - N > 10 대규모 경합은 강제 유일 후보 우선 후 전역 점수 내림차순 배정
 */
export function solveOptimalBipartite<A, B>(
  itemsA: A[],
  itemsB: B[],
  scoreFn: (a: A, b: B) => number
): Array<{ a: A; b: B; score: number }> {
  const n = itemsA.length;
  const m = itemsB.length;
  if (!n || !m) return [];

  if (n === 1) {
    let bestJ = -1;
    let bestS = -1;
    for (let j = 0; j < m; j++) {
      const s = scoreFn(itemsA[0], itemsB[j]);
      if (s > bestS) { bestS = s; bestJ = j; }
    }
    return bestJ >= 0 ? [{ a: itemsA[0], b: itemsB[bestJ], score: bestS }] : [];
  }

  const adj: Array<Array<{ j: number; score: number }>> = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const s = scoreFn(itemsA[i], itemsB[j]);
      if (s >= 0) adj[i].push({ j, score: s });
    }
    adj[i].sort((x, y) => y.score - x.score);
  }

  if (n <= 10 && m <= 10) {
    const order = Array.from({ length: n }, (_, i) => i).sort((x, y) => adj[x].length - adj[y].length);
    const maxEdgePerRow = order.map((i) => (adj[i].length ? adj[i][0].score : 0));
    const suffixMaxCount = new Array<number>(n + 1).fill(0);
    const suffixMaxScore = new Array<number>(n + 1).fill(0);
    for (let k = n - 1; k >= 0; k--) {
      const hasEdge = adj[order[k]].length > 0 ? 1 : 0;
      suffixMaxCount[k] = suffixMaxCount[k + 1] + hasEdge;
      suffixMaxScore[k] = suffixMaxScore[k + 1] + maxEdgePerRow[k];
    }

    const usedB = new Uint8Array(m);
    let bestCount = 0;
    let bestScore = -1;
    let bestAssign: Array<{ i: number; j: number; score: number }> = [];
    const curAssign: Array<{ i: number; j: number; score: number }> = [];
    let steps = 0;

    const dfs = (pos: number, count: number, totalScore: number) => {
      if (++steps > 8000) return;
      if (count + suffixMaxCount[pos] < bestCount) return;
      if (count + suffixMaxCount[pos] === bestCount && totalScore + suffixMaxScore[pos] <= bestScore) return;

      if (pos === n) {
        if (count > bestCount || (count === bestCount && totalScore > bestScore)) {
          bestCount = count;
          bestScore = totalScore;
          bestAssign = [...curAssign];
        }
        return;
      }

      const i = order[pos];
      for (const edge of adj[i]) {
        if (usedB[edge.j]) continue;
        usedB[edge.j] = 1;
        curAssign.push({ i, j: edge.j, score: edge.score });
        dfs(pos + 1, count + 1, totalScore + edge.score);
        curAssign.pop();
        usedB[edge.j] = 0;
      }
      dfs(pos + 1, count, totalScore);
    };

    dfs(0, 0, 0);
    return bestAssign.map((p) => ({ a: itemsA[p.i], b: itemsB[p.j], score: p.score }));
  }

  // 대규모 버킷 폴백: 유일 후보 우선 + 전역 점수 내림차순 배정
  const edges: Array<{ i: number; j: number; score: number }> = [];
  for (let i = 0; i < n; i++) {
    for (const e of adj[i]) edges.push({ i, j: e.j, score: e.score });
  }
  edges.sort((x, y) => y.score - x.score);
  const usedA = new Uint8Array(n);
  const usedB = new Uint8Array(m);
  const picked: Array<{ a: A; b: B; score: number }> = [];

  for (const e of edges) {
    if (usedA[e.i] || usedB[e.j]) continue;
    usedA[e.i] = 1;
    usedB[e.j] = 1;
    picked.push({ a: itemsA[e.i], b: itemsB[e.j], score: e.score });
  }
  return picked;
}

export function findSubsetSum<T extends { amt: number }>(pool: T[], target: number, maxItems = 4): T[] | null {
  const items = pool.slice(0, 25);
  const result: T[] = [];
  let steps = 0;
  function dfs(startIdx: number, remain: number, picked: T[]): boolean {
    if (++steps > 5000) return false;
    if (remain === 0 && picked.length >= 2) { result.push(...picked); return true; }
    if (remain <= 0 || picked.length >= maxItems) return false;
    for (let i = startIdx; i < items.length; i++) {
      if (items[i].amt > remain) continue;
      picked.push(items[i]);
      if (dfs(i + 1, remain - items[i].amt, picked)) return true;
      picked.pop();
    }
    return false;
  }
  return dfs(0, target, []) ? result : null;
}

function buildSearchHay(item: Record<string, unknown>): string {
  const amt = Number(item.amt || 0);
  const amtB = item.amtB != null ? Number(item.amtB) : null;
  const rA = Number(item.restoreAmt || 0);
  const rB = Number(item.restoreAmtB || 0);
  const diagTxt = Array.isArray(item.diagnostics)
    ? (item.diagnostics as Array<{ label?: string; detail?: string }>).map((d) => `${d.label || ''} ${d.detail || ''}`).join(' ')
    : '';
  return [
    item.date, item.dateB, item.regDate, item.regDateB, item.catA, item.catB,
    item.desc, item.descA, item.descB, item.descATitle, item.descBTitle,
    item.voucher, item.status, item.stage, diagTxt,
    String(amt || ''), fmtWon(amt),
    amtB != null ? `${amtB} ${fmtWon(amtB)}` : '',
    rA ? `${rA} ${fmtWon(rA)}` : '',
    rB ? `${rB} ${fmtWon(rB)}` : ''
  ].join(' ').toLowerCase();
}

export function executeComparison(input: CompareInput): CompareResult {
  const { filesA, filesB, cols, catsA, activeCatMap, excludedCatsA, preset, dateFrom, dateTo, opts, manualPairs, approvedCross, undoneKeys } = input;
  const undoneSet = new Set(undoneKeys);
  const isUndone = (kA: string, kB: string) => undoneSet.has(`${kA}|${kB}`);
  const isCatInc = (cA: string) => !excludedCatsA.has(cA);

  const includedExtNorms = new Set<string>();
  for (const cA of catsA) {
    if (!isCatInc(cA)) continue;
    const n = normCat(activeCatMap[cA] || '');
    if (n) includedExtNorms.add(n);
  }
  const skipExtNorms = new Set<string>();
  excludedCatsA.forEach((cA) => {
    const mappedB = cA in activeCatMap ? activeCatMap[cA] : ((preset.catMap && preset.catMap[cA]) || '');
    const n = normCat(mappedB);
    if (n && !includedExtNorms.has(n)) skipExtNorms.add(n);
  });

  const debitsA: InternalItem[] = [];
  const creditsA: InternalItem[] = [];
  const internalStatsByCat = new Map<string, InternalCatStat>();

  for (const f of filesA) {
    for (const r of f.rows) {
      const catA = String(r[cols.A.cat] == null ? '' : r[cols.A.cat]).trim();
      const desc = String(r[cols.A.desc] == null ? '' : r[cols.A.desc]).trim();
      if (!catA || !isCatInc(catA) || isSummaryRow(catA, r[cols.A.date], desc)) continue;
      const date = normalizeDate(r[cols.A.date]);
      if (dateFrom && date && date < dateFrom) continue;
      if (dateTo && date && date > dateTo) continue;

      const voucher = cols.A.voucher ? String(r[cols.A.voucher] == null ? '' : r[cols.A.voucher]).trim() : '';
      let debit = parseAmount(r[cols.A.debit]);
      let credit = parseAmount(r[cols.A.credit]);
      if (debit === 0 && credit === 0) continue;
      if (debit < 0 && credit === 0) { credit = Math.abs(debit); debit = 0; }
      else if (credit < 0 && debit === 0) { debit = Math.abs(credit); credit = 0; }

      const mappedB = activeCatMap[catA] || '';
      const catNorm = normCat(mappedB || catA);
      if (!internalStatsByCat.has(catA)) internalStatsByCat.set(catA, { catA, mappedB, debit: 0, credit: 0 });
      const st = internalStatsByCat.get(catA)!;
      st.debit += debit;
      st.credit += credit;

      if (debit > 0) debitsA.push({ key: `A_D_${f.name}_${r.__rowNum}`, date, catA, catB: mappedB, catNorm, desc, voucher, amt: debit, matched: false });
      if (credit > 0) creditsA.push({ key: `A_C_${f.name}_${r.__rowNum}`, date, catA, catB: mappedB, catNorm, desc, voucher, amt: credit, matched: false });
    }
  }

  const listB: ExternalItem[] = [];
  const returnsB: ExternalItem[] = [];
  const zeroListB: ExternalItem[] = [];
  const extStatsByNorm = new Map<string, ExtCatStat>();
  let zeroExtCount = 0;
  let restoreExtCount = 0;

  for (const f of filesB) {
    for (const r of f.rows) {
      const catB = String(r[cols.B.cat] == null ? '' : r[cols.B.cat]).trim();
      const desc = String(r[cols.B.desc] == null ? '' : r[cols.B.desc]).trim();
      if (!catB || isSummaryRow(catB, r[cols.B.date], desc)) continue;
      const catNorm = normCat(catB);
      if (skipExtNorms.has(catNorm)) continue;
      const date = normalizeDate(r[cols.B.date]);
      const regDate = cols.B.regDate ? normalizeDate(r[cols.B.regDate]) : '';
      const effDate = date || regDate;
      if (dateFrom && effDate && effDate < dateFrom) continue;
      if (dateTo && effDate && effDate > dateTo) continue;

      const amt = parseAmount(r[cols.B.amt]);
      const status = cols.B.status ? String(r[cols.B.status] == null ? '' : r[cols.B.status]).trim() : '';
      const restoreAmt = cols.B.restore ? parseAmount(r[cols.B.restore]) : 0;
      const isCancel = /취소|반려|무효|^Y$/i.test(status);
      if (restoreAmt > 0) restoreExtCount++;

      const itemB: ExternalItem = { key: `B_${f.name}_${r.__rowNum}`, date, regDate, catB, catNorm, desc, amt, status, restoreAmt, isExcluded: false, matched: false };
      if (amt === 0 || isCancel) { zeroExtCount++; itemB.isExcluded = true; zeroListB.push(itemB); continue; }
      if (restoreAmt > 0) zeroListB.push(itemB);

      if (!extStatsByNorm.has(catNorm)) extStatsByNorm.set(catNorm, { catB, amt: 0 });
      extStatsByNorm.get(catNorm)!.amt += amt;
      if (amt < 0) returnsB.push(itemB); else listB.push(itemB);
    }
  }

  const matchedList: MatchedItem[] = [];
  const crossCountMap = new Map<string, number>();
  const addCrossCount = (nA: string, nB: string) => {
    if (nA) crossCountMap.set(nA, (crossCountMap.get(nA) || 0) + 1);
    if (nB && nB !== nA) crossCountMap.set(nB, (crossCountMap.get(nB) || 0) + 1);
  };

  const debitByKey = new Map(debitsA.map((x) => [x.key, x]));
  const creditByKey = new Map(creditsA.map((x) => [x.key, x]));
  const extByKey = new Map(listB.map((x) => [x.key, x]));
  const returnByKey = new Map(returnsB.map((x) => [x.key, x]));

  // 수동 매칭 (1:1 · 1:N · N:1)
  manualPairs.forEach((p, idx) => {
    const keysA = Array.isArray(p.keysA) && p.keysA.length ? p.keysA : (p.keyA ? [p.keyA] : []);
    const keysB = Array.isArray(p.keysB) && p.keysB.length ? p.keysB : (p.keyB ? [p.keyB] : []);
    const isRet = p.kind === 'RETURN';
    const itemsA = keysA.map((k) => (isRet ? creditByKey : debitByKey).get(k)).filter((x): x is InternalItem => Boolean(x && !x.matched));
    const itemsB = keysB.map((k) => (isRet ? returnByKey : extByKey).get(k)).filter((x): x is ExternalItem => Boolean(x && !x.matched));
    if (!itemsA.length || !itemsB.length) return;
    itemsA.forEach((x) => { x.matched = true; });
    itemsB.forEach((x) => { x.matched = true; });
    const sumA = itemsA.reduce((s, x) => s + x.amt, 0);
    const sumB = itemsB.reduce((s, x) => s + x.amt, 0);
    const isCross = itemsA.some((a) => itemsB.some((b) => a.catNorm !== b.catNorm));
    if (isCross) itemsA.forEach((a) => itemsB.forEach((b) => { if (a.catNorm !== b.catNorm) addCrossCount(a.catNorm, b.catNorm); }));
    const uniqCatsA = Array.from(new Set(itemsA.map((x) => x.catA)));
    const uniqCatsB = Array.from(new Set(itemsB.map((x) => x.catB)));
    const fullA = itemsA.map((x) => `${x.desc} (${fmtWon(x.amt)})`).join(' + ');
    const fullB = itemsB.map((x) => `${x.desc} (${fmtWon(x.amt)})`).join(' + ');
    const sumDescA = itemsA.length >= 4 ? `${itemsA[0].desc} 외 ${itemsA.length - 1}건 (총 ${itemsA.length}건)` : (itemsA.length > 1 ? fullA : itemsA[0].desc);
    const sumDescB = itemsB.length >= 4 ? `${itemsB[0].desc} 외 ${itemsB.length - 1}건 (총 ${itemsB.length}건)` : (itemsB.length > 1 ? fullB : itemsB[0].desc);
    const ratio = itemsA.length > 1 || itemsB.length > 1 ? ` (${itemsA.length}:${itemsB.length})` : '';
    matchedList.push({
      key: `M_MAN_${idx}_${itemsA[0].key}`, manualIdx: idx, isReturnManual: isRet,
      stage: (isRet ? '수동 매칭 (반납)' : '수동 매칭') + ratio, stageCode: 'MANUAL', isInternalOffset: false, isCross,
      date: itemsA[0].date, dateB: itemsB[0].date, regDateB: itemsB[0].regDate,
      catA: uniqCatsA.join(', '), catsA: uniqCatsA, catB: uniqCatsB.join(', '), groupKey: itemsA[0].catB || itemsB[0].catB,
      voucher: itemsA.map((x) => x.voucher).filter(Boolean).join(', '),
      descA: isRet ? `[대변] ${sumDescA}` : sumDescA, descATitle: fullA,
      descB: isRet ? `[외부반납] ${sumDescB}` : sumDescB, descBTitle: fullB,
      amt: isRet ? -sumA : sumA, amtB: sumB, restoreAmtB: itemsB.reduce((s, x) => s + (x.restoreAmt || 0), 0),
      keyA: itemsA[0].key, keyB: itemsB[0].key, keysA: itemsA.map((x) => x.key), keysB: itemsB.map((x) => x.key)
    });
  });

  // 비목 교차 승인
  approvedCross.forEach((p, idx) => {
    const a = debitByKey.get(p.keyA);
    const b = extByKey.get(p.keyB);
    if (a && b && !a.matched && !b.matched) {
      a.matched = true; b.matched = true;
      addCrossCount(a.catNorm, b.catNorm);
      matchedList.push({
        key: `M_APP_${idx}_${a.key}`, stage: '비목 승인', stageCode: 'APPROVED', isInternalOffset: false, isCross: true,
        date: a.date, dateB: b.date, regDateB: b.regDate, catA: a.catA, catB: b.catB, groupKey: a.catB || b.catB,
        voucher: a.voucher, descA: a.desc, descB: b.desc, amt: a.amt, amtB: b.amt, restoreAmtB: b.restoreAmt || 0, keyA: a.key, keyB: b.key
      });
    }
  });

  // 0단계: 외부 반납(음수) ↔ 내부 대변
  const creditsByNormAmt = new Map<string, InternalItem[]>();
  for (const c of creditsA) {
    if (c.matched || !c.catNorm) continue;
    const k = `${c.catNorm}:${c.amt}`;
    const arr = creditsByNormAmt.get(k) || [];
    arr.push(c);
    creditsByNormAmt.set(k, arr);
  }
  for (const ret of returnsB) {
    if (ret.matched) continue;
    const targetAmt = Math.abs(ret.amt);
    let bestC: InternalItem | null = null;
    let bestGap = 9999;
    for (const c of creditsByNormAmt.get(`${ret.catNorm}:${targetAmt}`) || []) {
      if (c.matched || isUndone(c.key, ret.key)) continue;
      const gap = getMinDateGap(c, ret);
      if (gap < bestGap) { bestGap = gap; bestC = c; }
    }
    if (bestC) {
      bestC.matched = true; ret.matched = true;
      matchedList.push({
        key: `M_S0_${bestC.key}_${ret.key}`, stage: '0단계 · 반납 일치', stageCode: 'STAGE0', isInternalOffset: false,
        date: bestC.date, dateB: ret.date, regDateB: ret.regDate, catA: bestC.catA, catB: ret.catB, groupKey: ret.catB,
        voucher: bestC.voucher, descA: `[대변] ${bestC.desc}`, descB: `[외부반납] ${ret.desc}`,
        amt: -bestC.amt, amtB: ret.amt, restoreAmtB: ret.restoreAmt || 0, keyA: bestC.key, keyB: ret.key
      });
    }
  }

  // 1단계: 당월 내부 상쇄 (날짜 역전 가드 포함)
  const debitsByCatAmt = new Map<string, InternalItem[]>();
  for (const d of debitsA) {
    if (d.matched) continue;
    const k = `${d.catA}:${d.amt}`;
    const arr = debitsByCatAmt.get(k) || [];
    arr.push(d);
    debitsByCatAmt.set(k, arr);
  }
  for (const c of creditsA) {
    if (c.matched) continue;
    let bestD: InternalItem | null = null;
    let bestScore = -1;
    for (const d of debitsByCatAmt.get(`${c.catA}:${c.amt}`) || []) {
      if (d.matched || isUndone(d.key, c.key)) continue;
      const gap = diffDays(d.date, c.date);
      if (gap > opts.refundDays) continue;
      const descOk = descPrefixMatch(d.desc, c.desc, opts.prefixLen);
      const isReverse = Boolean(d.date && c.date && c.date < d.date && gap > 3);
      if (isReverse && !descOk) continue;
      const score = (descOk ? 2000 : 0) + (isReverse ? 0 : 1500) + Math.max(0, 1000 - gap * 10);
      if (score > bestScore) { bestScore = score; bestD = d; }
    }
    if (bestD) {
      bestD.matched = true; c.matched = true;
      matchedList.push({
        key: `M_S1_${bestD.key}_${c.key}`, stage: '1단계 · 내부 상쇄', stageCode: 'STAGE1', isInternalOffset: true,
        date: bestD.date, dateB: c.date, regDateB: '', catA: bestD.catA, catB: '(내부 자체 상쇄)', groupKey: bestD.catB || bestD.catA,
        voucher: bestD.voucher, descA: bestD.desc, descB: `[대변 상쇄] ${c.desc}`,
        amt: bestD.amt, amtB: 0, restoreAmtB: 0, keyA: bestD.key, keyB: c.key
      });
    }
  }

  // 2단계: 1:1 정밀 일치 (P2-4 전역 최적 매칭 적용)
  const s2BucketsA = new Map<string, InternalItem[]>();
  const s2BucketsB = new Map<string, ExternalItem[]>();
  for (const a of debitsA) {
    if (a.matched || !a.catNorm) continue;
    const k = `${a.catNorm}:${a.amt}`;
    const arr = s2BucketsA.get(k) || [];
    arr.push(a);
    s2BucketsA.set(k, arr);
  }
  for (const b of listB) {
    if (b.matched || !b.catNorm) continue;
    const k = `${b.catNorm}:${b.amt}`;
    const arr = s2BucketsB.get(k) || [];
    arr.push(b);
    s2BucketsB.set(k, arr);
  }
  for (const [bucketKey, bucketA] of s2BucketsA.entries()) {
    const bucketB = s2BucketsB.get(bucketKey);
    if (!bucketB || !bucketB.length) continue;
    const pairs = solveOptimalBipartite(bucketA, bucketB, (a, b) => {
      if (hasConflictingNames(a, b) || hasConflictingEmbeddedDates(a, b) || isUndone(a.key, b.key)) return -1;
      const descOk = descPrefixMatch(a.desc, b.desc, opts.prefixLen);
      if (!descOk && !opts.looseDesc) return -1;
      return (descOk ? 5000 : 0) + Math.max(0, 2000 - getMinDateGap(a, b) * 10);
    });
    for (const { a, b } of pairs) {
      a.matched = true; b.matched = true;
      matchedList.push({
        key: `M_S2_${a.key}_${b.key}`, stage: '2단계 · 1:1 정밀 일치', stageCode: 'STAGE2', isInternalOffset: false,
        date: a.date, dateB: b.date, regDateB: b.regDate, catA: a.catA, catB: b.catB, groupKey: b.catB,
        voucher: a.voucher, descA: a.desc, descB: b.desc, amt: a.amt, amtB: b.amt, restoreAmtB: b.restoreAmt || 0, keyA: a.key, keyB: b.key
      });
    }
  }

  // 1-2차: 타월 내부 상쇄
  for (const c of creditsA) {
    if (c.matched) continue;
    let bestD: InternalItem | null = null;
    let bestScore = -1;
    for (const d of debitsByCatAmt.get(`${c.catA}:${c.amt}`) || []) {
      if (d.matched || isUndone(d.key, c.key)) continue;
      const gap = diffDays(d.date, c.date);
      const descOk = descPrefixMatch(d.desc, c.desc, opts.prefixLen);
      const isReverse = Boolean(d.date && c.date && c.date < d.date && gap > 3);
      if (isReverse && !descOk) continue;
      if (!descOk && gap > 120) continue;
      const score = (descOk ? 2000 : 0) + (isReverse ? 0 : 1500) + Math.max(0, 1000 - gap);
      if (score > bestScore) { bestScore = score; bestD = d; }
    }
    if (bestD) {
      bestD.matched = true; c.matched = true;
      matchedList.push({
        key: `M_S1B_${bestD.key}_${c.key}`, stage: '1-2차 · 타월 상쇄', stageCode: 'STAGE1', isInternalOffset: true,
        date: bestD.date, dateB: c.date, regDateB: '', catA: bestD.catA, catB: '(타월 내부 상쇄)', groupKey: bestD.catB || bestD.catA,
        voucher: bestD.voucher, descA: bestD.desc, descB: `[타월 대변] ${c.desc}`,
        amt: bestD.amt, amtB: 0, restoreAmtB: 0, keyA: bestD.key, keyB: c.key
      });
    }
  }

  // 3단계: 반납 차감 일치 (RCMS 복원공급금액 우선)
  const creditIndex = new Map<string, InternalItem[]>();
  const debitsByCatNorm = new Map<string, InternalItem[]>();
  for (const c of creditsA) {
    if (c.matched || !c.catNorm) continue;
    const k = `${c.catNorm}:${c.amt}`;
    const arr = creditIndex.get(k) || [];
    arr.push(c);
    creditIndex.set(k, arr);
  }
  for (const d of debitsA) {
    if (d.matched || !d.catNorm) continue;
    const arr = debitsByCatNorm.get(d.catNorm) || [];
    arr.push(d);
    debitsByCatNorm.set(d.catNorm, arr);
  }
  for (const b of listB) {
    if (b.matched || !b.catNorm) continue;
    let bestPair: { d: InternalItem; c: InternalItem; isRestoreExact: boolean } | null = null;
    let bestScore = -1;
    for (const d of debitsByCatNorm.get(b.catNorm) || []) {
      if (d.matched || d.amt <= b.amt || isUndone(d.key, b.key)) continue;
      const needCredit = d.amt - b.amt;
      const candsC = creditIndex.get(`${b.catNorm}:${needCredit}`);
      if (!candsC) continue;
      const isRestoreExact = b.restoreAmt > 0 && b.restoreAmt === needCredit;
      if (!isRestoreExact && hasConflictingNames(d, b)) continue;
      for (const c of candsC) {
        if (c.matched) continue;
        if (!isRestoreExact && d.date && c.date) {
          const gapDC = diffDays(d.date, c.date);
          if ((c.date < d.date && gapDC > 3) || gapDC > opts.refundDays) continue;
        }
        const score = (isRestoreExact ? 6000 : 0) + Math.max(0, 2000 - getMinDateGap(d, b) * 10);
        if (score > bestScore) { bestScore = score; bestPair = { d, c, isRestoreExact }; }
      }
    }
    if (bestPair) {
      bestPair.d.matched = true; bestPair.c.matched = true; b.matched = true;
      matchedList.push({
        key: `M_S3_${bestPair.d.key}_${b.key}`, stage: bestPair.isRestoreExact ? '3단계 · 복원반납 일치' : '3단계 · 반납 차감 일치',
        stageCode: 'STAGE3', isInternalOffset: false, date: bestPair.d.date, dateB: b.date, regDateB: b.regDate,
        catA: bestPair.d.catA, catB: b.catB, groupKey: b.catB, voucher: bestPair.d.voucher,
        descA: `${bestPair.d.desc} (차변 ${fmtWon(bestPair.d.amt)} - 대변 ${fmtWon(bestPair.c.amt)})`, descB: b.desc,
        amt: b.amt, amtB: b.amt, restoreAmtB: b.restoreAmt || 0, keyA: bestPair.d.key, keyB: b.key, keyC: bestPair.c.key
      });
    }
  }

  // 4단계: 분할·합산 일치 (1:N · N:1)
  if (opts.enableSubset) {
    const unBByCat = new Map<string, ExternalItem[]>();
    for (const b of listB) {
      if (!b.matched && b.catNorm) {
        const arr = unBByCat.get(b.catNorm) || [];
        arr.push(b);
        unBByCat.set(b.catNorm, arr);
      }
    }
    for (const a of debitsA) {
      if (a.matched || !a.catNorm) continue;
      const pool = (unBByCat.get(a.catNorm) || []).filter((b) => !b.matched && b.amt < a.amt && !hasConflictingNames(a, b) && !isUndone(a.key, b.key));
      if (pool.length < 2) continue;
      pool.sort((x, y) => getMinDateGap(a, x) - getMinDateGap(a, y));
      const sub = findSubsetSum(pool, a.amt, 4);
      if (sub) {
        a.matched = true; sub.forEach((b) => { b.matched = true; });
        matchedList.push({
          key: `M_S4A_${a.key}`, stage: `4단계 · 분할 일치 (1:${sub.length})`, stageCode: 'STAGE4', isInternalOffset: false,
          date: a.date, dateB: sub[0].date, regDateB: sub[0].regDate, catA: a.catA, catsA: [a.catA], catB: sub[0].catB, groupKey: sub[0].catB,
          voucher: a.voucher, descA: a.desc, descB: sub.map((x) => `${x.desc} (${fmtWon(x.amt)})`).join(' + '),
          amt: a.amt, amtB: a.amt, restoreAmtB: sub.reduce((s, x) => s + (x.restoreAmt || 0), 0),
          keyA: a.key, keyB: sub[0].key, keysA: [a.key], keysB: sub.map((x) => x.key)
        });
      }
    }

    const unAByCat = new Map<string, InternalItem[]>();
    for (const a of debitsA) {
      if (!a.matched && a.catNorm) {
        const arr = unAByCat.get(a.catNorm) || [];
        arr.push(a);
        unAByCat.set(a.catNorm, arr);
      }
    }
    for (const b of listB) {
      if (b.matched || !b.catNorm) continue;
      const pool = (unAByCat.get(b.catNorm) || []).filter((a) => !a.matched && a.amt < b.amt && !hasConflictingNames(a, b) && !isUndone(a.key, b.key));
      if (pool.length < 2) continue;
      pool.sort((x, y) => getMinDateGap(x, b) - getMinDateGap(y, b));
      const sub = findSubsetSum(pool, b.amt, 4);
      if (sub) {
        b.matched = true; sub.forEach((a) => { a.matched = true; });
        const uniqCatsA = Array.from(new Set(sub.map((x) => x.catA)));
        matchedList.push({
          key: `M_S4B_${b.key}`, stage: `4단계 · 합산 일치 (${sub.length}:1)`, stageCode: 'STAGE4', isInternalOffset: false,
          date: sub[0].date, dateB: b.date, regDateB: b.regDate, catA: uniqCatsA.join(', '), catsA: uniqCatsA, catB: b.catB, groupKey: b.catB,
          voucher: sub.map((x) => x.voucher).filter(Boolean).join(', '),
          descA: sub.map((x) => `${x.desc} (${fmtWon(x.amt)})`).join(' + '), descB: b.desc,
          amt: b.amt, amtB: b.amt, restoreAmtB: b.restoreAmt || 0,
          keyA: sub[0].key, keyB: b.key, keysA: sub.map((x) => x.key), keysB: [b.key]
        });
      }
    }
  }

  // 5단계: 비목 불일치 탐지 (P2-4 전역 최적 매칭 적용)
  const checkList: CheckItem[] = [];
  const s5BucketsA = new Map<number, InternalItem[]>();
  const s5BucketsB = new Map<number, ExternalItem[]>();
  for (const a of debitsA) {
    if (a.matched) continue;
    const arr = s5BucketsA.get(a.amt) || [];
    arr.push(a);
    s5BucketsA.set(a.amt, arr);
  }
  for (const b of listB) {
    if (b.matched) continue;
    const arr = s5BucketsB.get(b.amt) || [];
    arr.push(b);
    s5BucketsB.set(b.amt, arr);
  }
  for (const [amt, bucketA] of s5BucketsA.entries()) {
    const bucketB = s5BucketsB.get(amt);
    if (!bucketB || !bucketB.length) continue;
    const pairs = solveOptimalBipartite(bucketA, bucketB, (a, b) => {
      if (b.catNorm === a.catNorm || hasConflictingNames(a, b) || isUndone(a.key, b.key)) return -1;
      const gap = getMinDateGap(a, b);
      const descOk = descPrefixMatch(a.desc, b.desc, opts.prefixLen);
      if (!descOk && gap > 45) return -1;
      return (descOk ? 5000 : 0) + Math.max(0, 2000 - gap * 10);
    });
    for (const { a, b } of pairs) {
      a.matched = true; b.matched = true;
      checkList.push({
        key: `C_MIS_${a.key}_${b.key}`, type: 'CAT_MISMATCH', date: a.date, dateB: b.date, regDateB: b.regDate,
        catA: a.catA, catB: b.catB, groupKey: a.catB || b.catB, voucher: a.voucher,
        desc: a.desc, descB: b.desc, amt: a.amt, restoreAmt: b.restoreAmt || 0, keyA: a.key, keyB: b.key
      });
    }
  }

  for (const a of debitsA) {
    if (!a.matched) checkList.push({ key: `C_OA_${a.key}`, type: 'ONLY_A', date: a.date, dateB: '', regDateB: '', catA: a.catA, catB: a.catB, groupKey: a.catB, voucher: a.voucher, desc: a.desc, descB: '', amt: a.amt, restoreAmt: 0, keyA: a.key, keyB: '' });
  }
  for (const b of listB) {
    if (!b.matched) checkList.push({ key: `C_OB_${b.key}`, type: 'ONLY_B', date: b.date || b.regDate, dateB: b.date, regDateB: b.regDate, catA: '', catB: b.catB, groupKey: b.catB, voucher: '', desc: b.desc, descB: b.desc, amt: b.amt, restoreAmt: b.restoreAmt || 0, keyA: '', keyB: b.key });
  }
  for (const c of creditsA) {
    if (!c.matched) checkList.push({ key: `C_CR_${c.key}`, type: 'CREDIT_A', date: c.date, dateB: '', regDateB: '', catA: c.catA, catB: c.catB, groupKey: c.catB, voucher: c.voucher, desc: c.desc, descB: '', amt: c.amt, restoreAmt: 0, keyA: c.key, keyB: '' });
  }
  for (const ret of returnsB) {
    if (!ret.matched) checkList.push({ key: `C_RB_${ret.key}`, type: 'RETURN_B', date: ret.date || ret.regDate, dateB: ret.date, regDateB: ret.regDate, catA: '', catB: ret.catB, groupKey: ret.catB, voucher: '', desc: ret.desc, descB: ret.desc, amt: ret.amt, restoreAmt: ret.restoreAmt || 0, keyA: '', keyB: ret.key });
  }

  // Phase 2: 확신도(P2-3) · 미매칭 원인 추론(P2-1) · 중복 결제 경량 탐지(P2-6)
  attachMatchConfidences(matchedList, opts);
  attachDiagnostics({ checkList, zeroListB, activeCatMap, dateFrom, dateTo, opts });
  attachDuplicateWarnings(debitsA, listB, checkList, matchedList);

  // 전체 항목 검색 문자열 사전 캐시 (추론 배지 텍스트 포함)
  const allToCache: Array<{ _searchHay?: string }> = [...checkList, ...matchedList, ...zeroListB, ...debitsA, ...creditsA, ...listB, ...returnsB];
  allToCache.forEach((x) => { x._searchHay = buildSearchHay(x as unknown as Record<string, unknown>); });

  const summaryGroups = buildSummaryGroups(internalStatsByCat, extStatsByNorm, crossCountMap);
  const debitA = Array.from(internalStatsByCat.values()).reduce((s, x) => s + x.debit, 0);
  const creditA = Array.from(internalStatsByCat.values()).reduce((s, x) => s + x.credit, 0);
  const netA = debitA - creditA;
  const extB = Array.from(extStatsByNorm.values()).reduce((s, x) => s + x.amt, 0);
  const sameAmtCountMap = new Map<number, number>();
  debitsA.forEach((d) => sameAmtCountMap.set(d.amt, (sameAmtCountMap.get(d.amt) || 0) + 1));

  return {
    debitsA, creditsA, listB, returnsB, zeroListB, matchedList, checkList, summaryGroups, sameAmtCountMap,
    totals: { debitA, creditA, netA, extB, diff: netA - extB, validExtCount: listB.length, returnExtCount: returnsB.length, zeroExtCount, restoreExtCount }
  };
}
