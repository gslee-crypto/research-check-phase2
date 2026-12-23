import type {
  ActiveColKeys, ApprovedCrossPair, CheckItem, CompareIndex, CompareResult, ExternalItem,
  InternalItem, ManualPair, MatchedItem, MatchOptions, Preset, SummaryGroup, UploadedFile
} from '../types';
import {
  descPrefixMatch, diffDays, fmtWon, getMinDateGap, hasConflictingEmbeddedDates,
  hasConflictingNames, isSummaryRow, normalizeDate, normCat, parseAmount
} from '../utils/format';
import { findSubsetSum } from '../utils/subsetSum';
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

export { findSubsetSum };

/** P2-4: 동일 금액 경합 버킷 전역 최적 매칭 (최대 매칭 건수 우선 → 총 점수 최대화) */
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
    const maxEdge = order.map((i) => (adj[i].length ? adj[i][0].score : 0));
    const sufCnt = new Array<number>(n + 1).fill(0);
    const sufScore = new Array<number>(n + 1).fill(0);
    for (let k = n - 1; k >= 0; k--) {
      sufCnt[k] = sufCnt[k + 1] + (adj[order[k]].length > 0 ? 1 : 0);
      sufScore[k] = sufScore[k + 1] + maxEdge[k];
    }

    const usedB = new Uint8Array(m);
    let bestCount = 0;
    let bestScore = -1;
    let bestAssign: Array<{ i: number; j: number; score: number }> = [];
    const cur: Array<{ i: number; j: number; score: number }> = [];
    let steps = 0;

    const dfs = (pos: number, count: number, totalScore: number) => {
      if (++steps > 8000) return;
      if (count + sufCnt[pos] < bestCount) return;
      if (count + sufCnt[pos] === bestCount && totalScore + sufScore[pos] <= bestScore) return;
      if (pos === n) {
        if (count > bestCount || (count === bestCount && totalScore > bestScore)) {
          bestCount = count;
          bestScore = totalScore;
          bestAssign = [...cur];
        }
        return;
      }
      const i = order[pos];
      for (const edge of adj[i]) {
        if (usedB[edge.j]) continue;
        usedB[edge.j] = 1;
        cur.push({ i, j: edge.j, score: edge.score });
        dfs(pos + 1, count + 1, totalScore + edge.score);
        cur.pop();
        usedB[edge.j] = 0;
      }
      dfs(pos + 1, count, totalScore);
    };
    dfs(0, 0, 0);
    return bestAssign.map((p) => ({ a: itemsA[p.i], b: itemsB[p.j], score: p.score }));
  }

  const edges: Array<{ i: number; j: number; score: number }> = [];
  for (let i = 0; i < n; i++) for (const e of adj[i]) edges.push({ i, j: e.j, score: e.score });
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

function groupBy<T, K>(items: T[], keyFn: (x: T) => K | null): Map<K, T[]> {
  const map = new Map<K, T[]>();
  for (const item of items) {
    const k = keyFn(item);
    if (k == null) continue;
    const arr = map.get(k);
    if (arr) arr.push(item);
    else map.set(k, [item]);
  }
  return map;
}

function collectInternalEntries(input: CompareInput) {
  const { filesA, cols, activeCatMap, excludedCatsA, dateFrom, dateTo } = input;
  const debitsA: InternalItem[] = [];
  const creditsA: InternalItem[] = [];
  const stats = new Map<string, InternalCatStat>();

  for (const f of filesA) {
    for (const r of f.rows) {
      const catA = String(r[cols.A.cat] == null ? '' : r[cols.A.cat]).trim();
      const desc = String(r[cols.A.desc] == null ? '' : r[cols.A.desc]).trim();
      if (!catA || excludedCatsA.has(catA) || isSummaryRow(catA, r[cols.A.date], desc)) continue;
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
      if (!stats.has(catA)) stats.set(catA, { catA, mappedB, debit: 0, credit: 0 });
      const st = stats.get(catA)!;
      st.debit += debit;
      st.credit += credit;

      if (debit > 0) debitsA.push({ key: `A_D_${f.name}_${r.__rowNum}`, date, catA, catB: mappedB, catNorm, desc, voucher, amt: debit, matched: false });
      if (credit > 0) creditsA.push({ key: `A_C_${f.name}_${r.__rowNum}`, date, catA, catB: mappedB, catNorm, desc, voucher, amt: credit, matched: false });
    }
  }
  return { debitsA, creditsA, internalStatsByCat: stats };
}

function collectExternalEntries(input: CompareInput) {
  const { filesB, cols, catsA, activeCatMap, excludedCatsA, preset, dateFrom, dateTo } = input;
  const includedExtNorms = new Set<string>();
  for (const cA of catsA) {
    if (excludedCatsA.has(cA)) continue;
    const n = normCat(activeCatMap[cA] || '');
    if (n) includedExtNorms.add(n);
  }
  const skipExtNorms = new Set<string>();
  excludedCatsA.forEach((cA) => {
    const mappedB = cA in activeCatMap ? activeCatMap[cA] : ((preset.catMap && preset.catMap[cA]) || '');
    const n = normCat(mappedB);
    if (n && !includedExtNorms.has(n)) skipExtNorms.add(n);
  });

  const listB: ExternalItem[] = [];
  const returnsB: ExternalItem[] = [];
  const zeroListB: ExternalItem[] = [];
  const stats = new Map<string, ExtCatStat>();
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

      if (!stats.has(catNorm)) stats.set(catNorm, { catB, amt: 0 });
      stats.get(catNorm)!.amt += amt;
      if (amt < 0) returnsB.push(itemB); else listB.push(itemB);
    }
  }
  return { listB, returnsB, zeroListB, extStatsByNorm: stats, zeroExtCount, restoreExtCount };
}

function applyManualAndApproved(
  manualPairs: ManualPair[],
  approvedCross: ApprovedCrossPair[],
  debitByKey: Map<string, InternalItem>,
  creditByKey: Map<string, InternalItem>,
  extByKey: Map<string, ExternalItem>,
  returnByKey: Map<string, ExternalItem>,
  matchedList: MatchedItem[],
  addCross: (nA: string, nB: string) => void
): void {
  manualPairs.forEach((p, idx) => {
    if (p.kind === 'OFFSET') {
      const debits = p.keysA.map((k) => debitByKey.get(k)).filter((x): x is InternalItem => Boolean(x && !x.matched));
      const credits = p.keysB.map((k) => creditByKey.get(k)).filter((x): x is InternalItem => Boolean(x && !x.matched));
      if (!debits.length || !credits.length) return;
      debits.forEach((x) => { x.matched = true; });
      credits.forEach((x) => { x.matched = true; });

      const sumD = debits.reduce((s, x) => s + x.amt, 0);
      const sumC = credits.reduce((s, x) => s + x.amt, 0);
      const uniqCatsA = Array.from(new Set(debits.map((x) => x.catA)));
      const fullA = debits.map((x) => `${x.desc} (${fmtWon(x.amt)})`).join(' + ');
      const fullC = credits.map((x) => `${x.desc} (${fmtWon(x.amt)})`).join(' + ');
      const sumDescA = debits.length >= 4 ? `${debits[0].desc} 외 ${debits.length - 1}건 (총 ${debits.length}건)` : (debits.length > 1 ? fullA : debits[0].desc);
      const sumDescC = credits.length >= 4 ? `${credits[0].desc} 외 ${credits.length - 1}건 (총 ${credits.length}건)` : (credits.length > 1 ? fullC : credits[0].desc);
      const ratio = debits.length > 1 || credits.length > 1 ? ` (${debits.length}:${credits.length})` : '';

      matchedList.push({
        key: `M_OFF_${p.id}_${debits[0].key}`, manualId: p.id, manualIdx: idx, isReturnManual: false,
        stage: `수동 내부 상쇄${ratio}`, stageCode: 'MANUAL', isInternalOffset: true, isCross: false,
        date: debits[0].date, dateB: credits[0].date, regDateB: '',
        catA: uniqCatsA.join(', '), catsA: uniqCatsA, catB: '(수동 내부 상쇄)', groupKey: debits[0].catB || debits[0].catA,
        voucher: [...debits, ...credits].map((x) => x.voucher).filter(Boolean).join(', '),
        descA: sumDescA, descATitle: fullA,
        descB: `[대변 상쇄] ${sumDescC}${sumD !== sumC ? ` (차액 ${fmtWon(sumD - sumC)})` : ''}`, descBTitle: fullC,
        amt: sumD, amtB: 0, restoreAmtB: 0,
        keyA: debits[0].key, keyB: credits[0].key, keysA: debits.map((x) => x.key), keysB: credits.map((x) => x.key)
      });
      return;
    }

    const isRet = p.kind === 'RETURN';
    const itemsA = p.keysA.map((k) => (isRet ? creditByKey : debitByKey).get(k)).filter((x): x is InternalItem => Boolean(x && !x.matched));
    const itemsB = p.keysB.map((k) => (isRet ? returnByKey : extByKey).get(k)).filter((x): x is ExternalItem => Boolean(x && !x.matched));
    if (!itemsA.length || !itemsB.length) return;
    itemsA.forEach((x) => { x.matched = true; });
    itemsB.forEach((x) => { x.matched = true; });

    const sumA = itemsA.reduce((s, x) => s + x.amt, 0);
    const sumB = itemsB.reduce((s, x) => s + x.amt, 0);
    const isCross = itemsA.some((a) => itemsB.some((b) => a.catNorm !== b.catNorm));
    if (isCross) itemsA.forEach((a) => itemsB.forEach((b) => { if (a.catNorm !== b.catNorm) addCross(a.catNorm, b.catNorm); }));

    const uniqCatsA = Array.from(new Set(itemsA.map((x) => x.catA)));
    const uniqCatsB = Array.from(new Set(itemsB.map((x) => x.catB)));
    const fullA = itemsA.map((x) => `${x.desc} (${fmtWon(x.amt)})`).join(' + ');
    const fullB = itemsB.map((x) => `${x.desc} (${fmtWon(x.amt)})`).join(' + ');
    const sumDescA = itemsA.length >= 4 ? `${itemsA[0].desc} 외 ${itemsA.length - 1}건 (총 ${itemsA.length}건)` : (itemsA.length > 1 ? fullA : itemsA[0].desc);
    const sumDescB = itemsB.length >= 4 ? `${itemsB[0].desc} 외 ${itemsB.length - 1}건 (총 ${itemsB.length}건)` : (itemsB.length > 1 ? fullB : itemsB[0].desc);
    const ratio = itemsA.length > 1 || itemsB.length > 1 ? ` (${itemsA.length}:${itemsB.length})` : '';

    matchedList.push({
      key: `M_MAN_${p.id}_${itemsA[0].key}`, manualId: p.id, manualIdx: idx, isReturnManual: isRet,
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

  approvedCross.forEach((p, idx) => {
    const a = debitByKey.get(p.keyA);
    const b = extByKey.get(p.keyB);
    if (!a || !b || a.matched || b.matched) return;
    a.matched = true; b.matched = true;
    addCross(a.catNorm, b.catNorm);
    matchedList.push({
      key: `M_APP_${idx}_${a.key}`, stage: '비목 승인', stageCode: 'APPROVED', isInternalOffset: false, isCross: true,
      date: a.date, dateB: b.date, regDateB: b.regDate, catA: a.catA, catB: b.catB, groupKey: a.catB || b.catB,
      voucher: a.voucher, descA: a.desc, descB: b.desc, amt: a.amt, amtB: b.amt, restoreAmtB: b.restoreAmt || 0, keyA: a.key, keyB: b.key
    });
  });
}

function matchStage0Returns(
  creditsA: InternalItem[],
  returnsB: ExternalItem[],
  isUndone: (kA: string, kB: string) => boolean,
  matchedList: MatchedItem[]
): void {
  const byNormAmt = groupBy(creditsA, (c) => (!c.matched && c.catNorm ? `${c.catNorm}:${c.amt}` : null));
  for (const ret of returnsB) {
    if (ret.matched) continue;
    let bestC: InternalItem | null = null;
    let bestGap = 9999;
    for (const c of byNormAmt.get(`${ret.catNorm}:${Math.abs(ret.amt)}`) || []) {
      if (c.matched || isUndone(c.key, ret.key)) continue;
      const gap = getMinDateGap(c, ret);
      if (gap < bestGap) { bestGap = gap; bestC = c; }
    }
    if (!bestC) continue;
    bestC.matched = true; ret.matched = true;
    matchedList.push({
      key: `M_S0_${bestC.key}_${ret.key}`, stage: '0단계 · 반납 일치', stageCode: 'STAGE0', isInternalOffset: false,
      date: bestC.date, dateB: ret.date, regDateB: ret.regDate, catA: bestC.catA, catB: ret.catB, groupKey: ret.catB,
      voucher: bestC.voucher, descA: `[대변] ${bestC.desc}`, descB: `[외부반납] ${ret.desc}`,
      amt: -bestC.amt, amtB: ret.amt, restoreAmtB: ret.restoreAmt || 0, keyA: bestC.key, keyB: ret.key
    });
  }
}

function matchStage2Exact(
  debitsA: InternalItem[],
  listB: ExternalItem[],
  opts: MatchOptions,
  isUndone: (kA: string, kB: string) => boolean,
  matchedList: MatchedItem[]
): void {
  const bA = groupBy(debitsA, (a) => (!a.matched && a.catNorm ? `${a.catNorm}:${a.amt}` : null));
  const bB = groupBy(listB, (b) => (!b.matched && b.catNorm ? `${b.catNorm}:${b.amt}` : null));
  for (const [k, bucketA] of bA.entries()) {
    const bucketB = bB.get(k);
    if (!bucketB?.length) continue;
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
}

function matchStage3RefundDeduct(
  debitsA: InternalItem[],
  creditsA: InternalItem[],
  listB: ExternalItem[],
  opts: MatchOptions,
  isUndone: (kA: string, kB: string) => boolean,
  matchedList: MatchedItem[]
): void {
  const creditIdx = groupBy(creditsA, (c) => (!c.matched && c.catNorm ? `${c.catNorm}:${c.amt}` : null));
  const debitsByNorm = groupBy(debitsA, (d) => (!d.matched && d.catNorm ? d.catNorm : null));

  for (const b of listB) {
    if (b.matched || !b.catNorm) continue;
    let best: { d: InternalItem; c: InternalItem; isRestoreExact: boolean } | null = null;
    let bestScore = -1;
    for (const d of debitsByNorm.get(b.catNorm) || []) {
      if (d.matched || d.amt <= b.amt || isUndone(d.key, b.key)) continue;
      const needCredit = d.amt - b.amt;
      const candsC = creditIdx.get(`${b.catNorm}:${needCredit}`);
      if (!candsC) continue;
      const isRestoreExact = b.restoreAmt > 0 && b.restoreAmt === needCredit;
      if (!isRestoreExact && hasConflictingNames(d, b)) continue;
      for (const c of candsC) {
        if (c.matched || isUndone(d.key, c.key)) continue;
        if (!isRestoreExact && d.date && c.date) {
          const gapDC = diffDays(d.date, c.date);
          if ((c.date < d.date && gapDC > 3) || gapDC > opts.refundDays) continue;
        }
        const score = (isRestoreExact ? 6000 : 0) + Math.max(0, 2000 - getMinDateGap(d, b) * 10);
        if (score > bestScore) { bestScore = score; best = { d, c, isRestoreExact }; }
      }
    }
    if (!best) continue;
    best.d.matched = true; best.c.matched = true; b.matched = true;
    matchedList.push({
      key: `M_S3_${best.d.key}_${b.key}`, stage: best.isRestoreExact ? '3단계 · 복원반납 일치' : '3단계 · 반납 차감 일치',
      stageCode: 'STAGE3', isInternalOffset: false, date: best.d.date, dateB: b.date, regDateB: b.regDate,
      catA: best.d.catA, catB: b.catB, groupKey: b.catB, voucher: best.d.voucher,
      descA: `${best.d.desc} (차변 ${fmtWon(best.d.amt)} - 대변 ${fmtWon(best.c.amt)})`, descB: b.desc,
      amt: b.amt, amtB: b.amt, restoreAmtB: b.restoreAmt || 0, keyA: best.d.key, keyB: b.key, keyC: best.c.key
    });
  }
}

function matchStage4Subset(
  debitsA: InternalItem[],
  listB: ExternalItem[],
  isUndone: (kA: string, kB: string) => boolean,
  matchedList: MatchedItem[]
): void {
  const unBByCat = groupBy(listB, (b) => (!b.matched && b.catNorm ? b.catNorm : null));
  for (const a of debitsA) {
    if (a.matched || !a.catNorm) continue;
    const pool = (unBByCat.get(a.catNorm) || []).filter((b) => !b.matched && b.amt < a.amt && !hasConflictingNames(a, b) && !isUndone(a.key, b.key));
    if (pool.length < 2) continue;
    pool.sort((x, y) => getMinDateGap(a, x) - getMinDateGap(a, y));
    const sub = findSubsetSum(pool, a.amt, 4, 25, 5000);
    if (!sub) continue;
    a.matched = true; sub.forEach((b) => { b.matched = true; });
    matchedList.push({
      key: `M_S4A_${a.key}`, stage: `4단계 · 분할 일치 (1:${sub.length})`, stageCode: 'STAGE4', isInternalOffset: false,
      date: a.date, dateB: sub[0].date, regDateB: sub[0].regDate, catA: a.catA, catsA: [a.catA], catB: sub[0].catB, groupKey: sub[0].catB,
      voucher: a.voucher, descA: a.desc, descB: sub.map((x) => `${x.desc} (${fmtWon(x.amt)})`).join(' + '),
      amt: a.amt, amtB: a.amt, restoreAmtB: sub.reduce((s, x) => s + (x.restoreAmt || 0), 0),
      keyA: a.key, keyB: sub[0].key, keysA: [a.key], keysB: sub.map((x) => x.key)
    });
  }

  const unAByCat = groupBy(debitsA, (a) => (!a.matched && a.catNorm ? a.catNorm : null));
  for (const b of listB) {
    if (b.matched || !b.catNorm) continue;
    const pool = (unAByCat.get(b.catNorm) || []).filter((a) => !a.matched && a.amt < b.amt && !hasConflictingNames(a, b) && !isUndone(a.key, b.key));
    if (pool.length < 2) continue;
    pool.sort((x, y) => getMinDateGap(x, b) - getMinDateGap(y, b));
    const sub = findSubsetSum(pool, b.amt, 4, 25, 5000);
    if (!sub) continue;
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

function matchStage5AndCollectChecks(
  debitsA: InternalItem[],
  creditsA: InternalItem[],
  listB: ExternalItem[],
  returnsB: ExternalItem[],
  opts: MatchOptions,
  isUndone: (kA: string, kB: string) => boolean
): CheckItem[] {
  const checkList: CheckItem[] = [];
  const bA = groupBy(debitsA, (a) => (!a.matched ? a.amt : null));
  const bB = groupBy(listB, (b) => (!b.matched ? b.amt : null));

  for (const [amt, bucketA] of bA.entries()) {
    const bucketB = bB.get(amt);
    if (!bucketB?.length) continue;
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

  for (const a of debitsA) if (!a.matched) checkList.push({ key: `C_OA_${a.key}`, type: 'ONLY_A', date: a.date, dateB: '', regDateB: '', catA: a.catA, catB: a.catB, groupKey: a.catB, voucher: a.voucher, desc: a.desc, descB: '', amt: a.amt, restoreAmt: 0, keyA: a.key, keyB: '' });
  for (const b of listB) if (!b.matched) checkList.push({ key: `C_OB_${b.key}`, type: 'ONLY_B', date: b.date || b.regDate, dateB: b.date, regDateB: b.regDate, catA: '', catB: b.catB, groupKey: b.catB, voucher: '', desc: b.desc, descB: b.desc, amt: b.amt, restoreAmt: b.restoreAmt || 0, keyA: '', keyB: b.key });
  for (const c of creditsA) if (!c.matched) checkList.push({ key: `C_CR_${c.key}`, type: 'CREDIT_A', date: c.date, dateB: '', regDateB: '', catA: c.catA, catB: c.catB, groupKey: c.catB, voucher: c.voucher, desc: c.desc, descB: '', amt: c.amt, restoreAmt: 0, keyA: c.key, keyB: '' });
  for (const ret of returnsB) if (!ret.matched) checkList.push({ key: `C_RB_${ret.key}`, type: 'RETURN_B', date: ret.date || ret.regDate, dateB: ret.date, regDateB: ret.regDate, catA: '', catB: ret.catB, groupKey: ret.catB, voucher: '', desc: ret.desc, descB: ret.desc, amt: ret.amt, restoreAmt: ret.restoreAmt || 0, keyA: '', keyB: ret.key });

  return checkList;
}

function buildCompareIndex(
  debitsA: InternalItem[],
  creditsA: InternalItem[],
  listB: ExternalItem[],
  returnsB: ExternalItem[],
  zeroListB: ExternalItem[],
  checkList: CheckItem[],
  matchedList: MatchedItem[],
  summaryGroups: SummaryGroup[]
): CompareIndex {
  const itemAByKey = new Map<string, InternalItem>();
  debitsA.forEach((x) => itemAByKey.set(x.key, x));
  creditsA.forEach((x) => itemAByKey.set(x.key, x));

  const itemBByKey = new Map<string, ExternalItem>();
  listB.forEach((x) => itemBByKey.set(x.key, x));
  returnsB.forEach((x) => itemBByKey.set(x.key, x));
  zeroListB.forEach((x) => itemBByKey.set(x.key, x));

  const matchByKey = new Map<string, MatchedItem>();
  const matchByItemAKey = new Map<string, MatchedItem>();
  const matchByItemBKey = new Map<string, MatchedItem>();

  for (const m of matchedList) {
    matchByKey.set(m.key, m);
    if (m.keyA) matchByItemAKey.set(m.keyA, m);
    if (m.keyC) matchByItemAKey.set(m.keyC, m);
    m.keysA?.forEach((k) => matchByItemAKey.set(k, m));
    if (m.isInternalOffset) {
      if (m.keyB) matchByItemAKey.set(m.keyB, m);
      m.keysB?.forEach((k) => matchByItemAKey.set(k, m));
    } else {
      if (m.keyB) matchByItemBKey.set(m.keyB, m);
      m.keysB?.forEach((k) => matchByItemBKey.set(k, m));
    }
  }

  return {
    checkByKey: new Map(checkList.map((x) => [x.key, x])),
    matchByKey,
    itemAByKey,
    itemBByKey,
    matchByItemAKey,
    matchByItemBKey,
    summaryGroupByKey: new Map(summaryGroups.map((g) => [g.key, g]))
  };
}

function buildSearchHay(item: Record<string, unknown>, wonCache: Map<number, string>): string {
  const fmtCached = (n: number): string => {
    let s = wonCache.get(n);
    if (s === undefined) {
      s = fmtWon(n);
      wonCache.set(n, s);
    }
    return s;
  };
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
    amt ? `${amt} ${fmtCached(amt)}` : '',
    amtB != null && amtB !== amt ? `${amtB} ${fmtCached(amtB)}` : '',
    rA ? `${rA} ${fmtCached(rA)}` : '',
    rB ? `${rB} ${fmtCached(rB)}` : ''
  ].filter(Boolean).join(' ').toLowerCase();
}

export function executeComparison(input: CompareInput): CompareResult {
  const undoneSet = new Set(input.undoneKeys);
  const isUndone = (kA: string, kB: string) => undoneSet.has(`${kA}|${kB}`);

  const { debitsA, creditsA, internalStatsByCat } = collectInternalEntries(input);
  const { listB, returnsB, zeroListB, extStatsByNorm, zeroExtCount, restoreExtCount } = collectExternalEntries(input);

  const matchedList: MatchedItem[] = [];
  const crossCountMap = new Map<string, number>();
  const addCross = (nA: string, nB: string) => {
    if (nA) crossCountMap.set(nA, (crossCountMap.get(nA) || 0) + 1);
    if (nB && nB !== nA) crossCountMap.set(nB, (crossCountMap.get(nB) || 0) + 1);
  };

  applyManualAndApproved(
    input.manualPairs,
    input.approvedCross,
    new Map(debitsA.map((x) => [x.key, x])),
    new Map(creditsA.map((x) => [x.key, x])),
    new Map(listB.map((x) => [x.key, x])),
    new Map(returnsB.map((x) => [x.key, x])),
    matchedList,
    addCross
  );

  matchStage0Returns(creditsA, returnsB, isUndone, matchedList);
  // 자동 내부 상쇄(1단계·1-2차) 비활성화: 사용자가 필요 시 수동 내부 상쇄(OFFSET)로 직접 연계
  matchStage2Exact(debitsA, listB, input.opts, isUndone, matchedList);
  matchStage3RefundDeduct(debitsA, creditsA, listB, input.opts, isUndone, matchedList);
  if (input.opts.enableSubset) matchStage4Subset(debitsA, listB, isUndone, matchedList);

  const checkList = matchStage5AndCollectChecks(debitsA, creditsA, listB, returnsB, input.opts, isUndone);

  attachMatchConfidences(matchedList, input.opts);
  attachDiagnostics({
    checkList, zeroListB, activeCatMap: input.activeCatMap,
    dateFrom: input.dateFrom, dateTo: input.dateTo, opts: input.opts
  });
  attachDuplicateWarnings(debitsA, listB, checkList, matchedList);

  // 동일 객체 참조 중복 제거 + 금액 포맷 캐시로 _searchHay 생성 고속화
  const wonCache = new Map<number, string>();
  const uniqueCacheTargets = new Set<{ _searchHay?: string }>([
    ...checkList, ...matchedList, ...zeroListB, ...debitsA, ...creditsA, ...listB, ...returnsB
  ]);
  uniqueCacheTargets.forEach((x) => {
    x._searchHay = buildSearchHay(x as unknown as Record<string, unknown>, wonCache);
  });

  const summaryGroups = buildSummaryGroups(internalStatsByCat, extStatsByNorm, crossCountMap);
  const debitA = Array.from(internalStatsByCat.values()).reduce((s, x) => s + x.debit, 0);
  const creditA = Array.from(internalStatsByCat.values()).reduce((s, x) => s + x.credit, 0);
  const netA = debitA - creditA;
  const extB = Array.from(extStatsByNorm.values()).reduce((s, x) => s + x.amt, 0);
  const sameAmtCountMap = new Map<number, number>();
  debitsA.forEach((d) => sameAmtCountMap.set(d.amt, (sameAmtCountMap.get(d.amt) || 0) + 1));

  const index = buildCompareIndex(debitsA, creditsA, listB, returnsB, zeroListB, checkList, matchedList, summaryGroups);

  return {
    debitsA, creditsA, listB, returnsB, zeroListB, matchedList, checkList, summaryGroups, sameAmtCountMap,
    totals: { debitA, creditA, netA, extB, diff: netA - extB, validExtCount: listB.length, returnExtCount: returnsB.length, zeroExtCount, restoreExtCount },
    index
  };
}
