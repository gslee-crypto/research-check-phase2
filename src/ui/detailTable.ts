import type { ActiveTab, CheckItem, CompareResult, DiagnosticHint, ExternalItem, MatchedItem } from '../types';
import { getMemo, getTabFilter, isChecked, saveWorkTemp, setReview, setTabFilter, state } from '../state/store';
import { fmtWon, getMinDateGap, normCat } from '../utils/format';
import { compareDateStr, compareKorean, sortArrow, toggleSort } from '../utils/sort';
import { $, escapeHtml, renderDateCopyBtn, renderVoucherCopyBtn, showToast } from '../utils/dom';
import { bindEnterSearch } from './modalUtils';
import { renderSummaryTable, scheduleSummaryRender, updateKpiCheckCount } from './summaryTable';
import { openManualMatchModal } from './manualMatchModal';
import { openLookupModal } from './lookupModal';
import { undoMatchByKey } from './matchDetailModal';

const CHUNK_SIZE = 150;
let chunkRows: Array<CheckItem | MatchedItem | ExternalItem> = [];
let chunkRendered = 0;
let chunkTab: ActiveTab = 'CHECK';

interface CheckRowFlags {
  hasReturnB: boolean;
  hasCreditA: boolean;
  hasOnlyA: boolean;
}

interface DetailBaseCache {
  resultRef: CompareResult | null;
  filterCat: string;
  searchQuery: string;
  baseCheck: CheckItem[];
  baseMatch: MatchedItem[];
  baseZero: ExternalItem[];
  flags: CheckRowFlags;
}

let baseCache: DetailBaseCache = {
  resultRef: null,
  filterCat: '',
  searchQuery: '',
  baseCheck: [],
  baseMatch: [],
  baseZero: [],
  flags: { hasReturnB: false, hasCreditA: false, hasOnlyA: false }
};

export function invalidateDetailBaseCache(): void {
  baseCache.resultRef = null;
}

function getOrBuildBaseCache(res: CompareResult): DetailBaseCache {
  const filterCat = state.view.filterCat;
  const searchQuery = state.view.searchQuery.trim().toLowerCase();
  if (
    baseCache.resultRef === res &&
    baseCache.filterCat === filterCat &&
    baseCache.searchQuery === searchQuery
  ) {
    return baseCache;
  }

  let hasReturnB = false;
  let hasCreditA = false;
  let hasOnlyA = false;
  for (const x of res.checkList) {
    if (x.type === 'RETURN_B') hasReturnB = true;
    else if (x.type === 'CREDIT_A') hasCreditA = true;
    else if (x.type === 'ONLY_A') hasOnlyA = true;
    if (hasReturnB && hasCreditA && hasOnlyA) break;
  }

  baseCache = {
    resultRef: res,
    filterCat,
    searchQuery,
    baseCheck: res.checkList.filter((x) => matchesCatFilter(x, 'CHECK') && matchesSearch(x, searchQuery)),
    baseMatch: res.matchedList.filter((x) => matchesCatFilter(x, 'MATCH') && matchesSearch(x, searchQuery)),
    baseZero: res.zeroListB.filter((x) => matchesCatFilter(x, 'ZERO') && matchesSearch(x, searchQuery)),
    flags: { hasReturnB, hasCreditA, hasOnlyA }
  };
  return baseCache;
}

type SearchableItem = {
  key?: string; date?: string; dateB?: string; regDate?: string; regDateB?: string;
  catA?: string; catB?: string; desc?: string; descA?: string; descB?: string;
  descATitle?: string; descBTitle?: string; voucher?: string; status?: string; stage?: string;
  amt?: number; amtB?: number; restoreAmt?: number; restoreAmtB?: number; _searchHay?: string;
};

interface ChipDef { code: string; label: string; a: string; i: string; }

export function matchesCatFilter(
  item: { catA?: string; catsA?: string[]; catB?: string; type?: string; isCross?: boolean; stageCode?: string },
  tab: ActiveTab
): boolean {
  const filterCat = state.view.filterCat;
  if (filterCat === 'ALL') return true;
  const res = state.result;

  if (filterCat.startsWith('GRP:')) {
    const grp = res?.index.summaryGroupByKey.get(filterCat.slice(4));
    if (!grp) return true;
    const groupCats = new Set(grp.rows.map((r) => r.catA));
    const extNorm = grp.extNorm;
    if (tab === 'ZERO') return Boolean(extNorm && normCat(item.catB || '') === extNorm);
    if (item.catA && groupCats.has(item.catA)) return true;
    if (item.catsA?.some((c) => groupCats.has(c))) return true;
    return Boolean(extNorm && normCat(item.catB || '') === extNorm);
  }

  const isExtOnly = filterCat.startsWith('(내부 미집행 · ');
  const mappedNorm = isExtOnly
    ? normCat(filterCat.replace(/^\(내부 미집행 · |\)$/g, ''))
    : normCat(state.session.activeCatMap[filterCat] || '');

  if (tab === 'ZERO') return Boolean(mappedNorm && normCat(item.catB || '') === mappedNorm);
  if (item.catA === filterCat) return true;
  if (item.catsA?.includes(filterCat)) return true;

  if (tab === 'CHECK') return (!item.catA || item.type === 'CAT_MISMATCH') && Boolean(mappedNorm && normCat(item.catB || '') === mappedNorm);
  if (tab === 'MATCH') return (!item.catA || item.isCross || item.stageCode === 'APPROVED') && Boolean(mappedNorm && normCat(item.catB || '') === mappedNorm);
  return false;
}

export function matchesSearch(item: SearchableItem, q: string): boolean {
  if (!q) return true;
  const memo = item.key ? getMemo(item.key) : '';
  if (memo && memo.toLowerCase().includes(q)) return true;
  if (item._searchHay) return item._searchHay.includes(q);
  const hay = [
    item.date, item.dateB, item.regDate, item.regDateB, item.catA, item.catB,
    item.desc, item.descA, item.descB, item.descATitle, item.descBTitle,
    item.voucher, item.status, item.stage, String(item.amt || ''), fmtWon(item.amt || 0)
  ].join(' ').toLowerCase();
  return hay.includes(q);
}

function passesTabFilter(tab: ActiveTab, item: CheckItem | MatchedItem | ExternalItem, filter: string): boolean {
  if (filter === 'ALL') return true;
  if (tab === 'CHECK') {
    const x = item as CheckItem;
    const chk = isChecked(x.key);
    if (filter === 'UNCHECKED') return !chk;
    if (filter === 'CHECKED') return chk;
    if (filter === 'HAS_MEMO') return Boolean(getMemo(x.key).trim());
    if (filter === 'HAS_DIAG') return Boolean(x.diagnostics?.length);
    if (filter === 'HAS_DUP') return (x.duplicateCount || 0) >= 2;
    return x.type === filter;
  }
  if (tab === 'MATCH') {
    const m = item as MatchedItem;
    if (filter === 'REVIEW') return m.confidence?.level === 'REVIEW';
    if (filter === 'HAS_DUP') return (m.duplicateCount || 0) >= 2;
    return m.stageCode === filter;
  }
  const z = item as ExternalItem;
  if (filter === 'EXCLUDED') return z.isExcluded;
  if (filter === 'PARTIAL') return !z.isExcluded;
  if (filter === 'RESTORE') return z.restoreAmt > 0;
  return true;
}

export function getFilteredCheckList(): CheckItem[] {
  const res = state.result;
  if (!res) return [];
  const { baseCheck } = getOrBuildBaseCache(res);
  const f = getTabFilter('CHECK');
  return f === 'ALL' ? baseCheck : baseCheck.filter((x) => passesTabFilter('CHECK', x, f));
}

function sortRows<T extends { amt?: number; date?: string; regDate?: string; catA?: string; catB?: string }>(list: T[]): T[] {
  const { sortCol, sortDir } = state.view;
  if (!sortCol) return list;
  const dir = sortDir === 'asc' ? 1 : -1;
  return [...list].sort((a, b) => {
    if (sortCol === 'amt') return ((a.amt || 0) - (b.amt || 0)) * dir;
    if (sortCol === 'date') return compareDateStr(a.date || a.regDate || '', b.date || b.regDate || '') * dir;
    const va = sortCol === 'catB' ? (a.catB || '') : (a.catA || a.catB || '');
    const vb = sortCol === 'catB' ? (b.catB || '') : (b.catA || b.catB || '');
    return compareKorean(va, vb) * dir;
  });
}

function renderDiagnosticBadgeHtml(item: CheckItem): string {
  const hints = item.diagnostics;
  if (!hints?.length) return '';
  const primary: DiagnosticHint = hints[0];
  const colorByCode: Record<DiagnosticHint['code'], string> = {
    ITEMIZED_BUNDLE: 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100',
    VAT_10: 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100',
    CANCELLED_EXT: 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100',
    REFUND_NEAR: 'bg-purple-50 text-purple-800 border-purple-200 hover:bg-purple-100',
    MINOR_DIFF: 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100',
    PERIOD_OR_FAR: 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
  };
  const cls = colorByCode[primary.code] || colorByCode.PERIOD_OR_FAR;
  const extraCount = hints.length - 1;
  const extraTip = extraCount > 0 ? `\n추가 추론: ${hints.slice(1).map((h) => h.label).join(', ')}` : '';
  const fullTip = `${primary.detail}${extraTip}\n(클릭 시 후보 연결·조회 창이 열립니다)`;
  const extraTag = extraCount > 0 ? `<span class="ml-1 px-1 rounded bg-white/80 text-[9px] font-extrabold">+${extraCount}</span>` : '';

  return `
    <div class="mt-1 flex items-center gap-1 flex-wrap">
      <button type="button" data-action="diag-apply" data-key="${escapeHtml(item.key)}" title="${escapeHtml(fullTip)}" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold transition cursor-pointer max-w-[290px] truncate ${cls}">
        <span class="truncate">💡 ${escapeHtml(primary.label)}</span>${extraTag}
      </button>
      <button type="button" data-action="diag-memo" data-key="${escapeHtml(item.key)}" title="검토 메모에 자동 입력: ${escapeHtml(primary.memoText)}" class="px-1.5 py-0.5 rounded border border-slate-200 bg-white hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 text-slate-600 text-[10px] font-bold transition whitespace-nowrap">✎ 메모</button>
    </div>
  `;
}

function renderGroupedChips(
  label: string,
  attrName: string,
  groups: ChipDef[][],
  counts: Record<string, number>,
  current: string
): string {
  const renderedGroups = groups
    .map((grp) =>
      grp
        .filter((d) => d.code === 'ALL' || (counts[d.code] || 0) > 0 || current === d.code)
        .map((d) => `<button type="button" ${attrName}="${d.code}" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-bold transition cursor-pointer ${current === d.code ? d.a : d.i}"><span>${d.label}</span><span class="tabular-nums">${counts[d.code] || 0}</span></button>`)
        .join('')
    )
    .filter(Boolean);
  return `<span class="text-slate-500 font-semibold mr-1">${label}:</span>${renderedGroups.join('<span class="w-px h-4 bg-slate-300 mx-0.5 self-center"></span>')}`;
}

export function renderTypeChipsBar(precomputedBase?: Array<CheckItem | MatchedItem | ExternalItem>): void {
  const bar = $('typeChipsBar');
  const res = state.result;
  if (!bar || !res) { bar?.classList.add('hidden'); return; }
  const cache = precomputedBase ? null : getOrBuildBaseCache(res);
  const tab = state.view.activeTab;
  const cur = getTabFilter(tab);

  if (tab === 'CHECK') {
    const base = (precomputedBase as CheckItem[] | undefined) || cache!.baseCheck;
    if (!base.length) { bar.classList.add('hidden'); return; }
    const counts: Record<string, number> = { ALL: base.length, UNCHECKED: 0, CHECKED: 0, HAS_DIAG: 0, HAS_DUP: 0, HAS_MEMO: 0, ONLY_A: 0, ONLY_B: 0, CAT_MISMATCH: 0, CREDIT_A: 0, RETURN_B: 0 };
    base.forEach((x) => {
      if (isChecked(x.key)) counts.CHECKED++; else counts.UNCHECKED++;
      if (x.diagnostics?.length) counts.HAS_DIAG++;
      if ((x.duplicateCount || 0) >= 2) counts.HAS_DUP++;
      if (getMemo(x.key).trim()) counts.HAS_MEMO++;
      if (counts[x.type] != null) counts[x.type]++;
    });
    const groups: ChipDef[][] = [
      [
        { code: 'ALL', label: '전체', a: 'bg-slate-800 text-white border-slate-800', i: 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100' },
        { code: 'UNCHECKED', label: '미확인', a: 'bg-amber-600 text-white border-amber-600', i: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100' },
        { code: 'CHECKED', label: '확인완료', a: 'bg-teal-600 text-white border-teal-600', i: 'bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-100' },
        { code: 'HAS_MEMO', label: '메모 있음', a: 'bg-indigo-600 text-white border-indigo-600', i: 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100' }
      ],
      [
        { code: 'HAS_DIAG', label: '💡 원인 추론됨', a: 'bg-violet-600 text-white border-violet-600', i: 'bg-violet-50 text-violet-800 border-violet-200 hover:bg-violet-100' },
        { code: 'HAS_DUP', label: '⚠ 중복 의심', a: 'bg-rose-600 text-white border-rose-600', i: 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100' }
      ],
      [
        { code: 'ONLY_A', label: '내부만', a: 'bg-blue-600 text-white border-blue-600', i: 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100' },
        { code: 'ONLY_B', label: '외부만', a: 'bg-emerald-600 text-white border-emerald-600', i: 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100' },
        { code: 'CAT_MISMATCH', label: '비목불일치', a: 'bg-orange-600 text-white border-orange-600', i: 'bg-orange-50 text-orange-800 border-orange-200 hover:bg-orange-100' },
        { code: 'CREDIT_A', label: '대변(수입)', a: 'bg-purple-600 text-white border-purple-600', i: 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100' },
        { code: 'RETURN_B', label: '외부반납', a: 'bg-rose-600 text-white border-rose-600', i: 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100' }
      ]
    ];
    bar.innerHTML = renderGroupedChips('빠른 필터', 'data-type-chip', groups, counts, cur);
    bar.classList.remove('hidden');
  } else if (tab === 'MATCH') {
    const base = (precomputedBase as MatchedItem[] | undefined) || cache!.baseMatch;
    if (!base.length) { bar.classList.add('hidden'); return; }
    const counts: Record<string, number> = { ALL: base.length, REVIEW: 0, HAS_DUP: 0, MANUAL: 0, APPROVED: 0, STAGE0: 0, STAGE2: 0, STAGE3: 0, STAGE4: 0 };
    base.forEach((x) => {
      if (x.confidence?.level === 'REVIEW') counts.REVIEW++;
      if ((x.duplicateCount || 0) >= 2) counts.HAS_DUP++;
      if (counts[x.stageCode] != null) counts[x.stageCode]++;
    });
    const mkStd = (code: string, label: string): ChipDef => ({ code, label, a: 'bg-blue-600 text-white border-blue-600', i: 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100' });
    const groups: ChipDef[][] = [
      [mkStd('ALL', '전체')],
      [
        { code: 'REVIEW', label: '⚠ 재확인 권장', a: 'bg-amber-600 text-white border-amber-600', i: 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100' },
        { code: 'HAS_DUP', label: '⚠ 중복 의심', a: 'bg-rose-600 text-white border-rose-600', i: 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100' }
      ],
      [mkStd('MANUAL', '수동 매칭·상쇄'), mkStd('APPROVED', '비목 승인'), mkStd('STAGE0', '0단계·반납'), mkStd('STAGE2', '2단계·1:1'), mkStd('STAGE3', '3단계·차감'), mkStd('STAGE4', '4단계·분할')]
    ];
    bar.innerHTML = renderGroupedChips('매칭 단계', 'data-match-stage-chip', groups, counts, cur);
    bar.classList.remove('hidden');
  } else {
    const base = (precomputedBase as ExternalItem[] | undefined) || cache!.baseZero;
    if (!base.length) { bar.classList.add('hidden'); return; }
    const counts: Record<string, number> = { ALL: base.length, EXCLUDED: 0, PARTIAL: 0, RESTORE: 0 };
    base.forEach((x) => { if (x.isExcluded) counts.EXCLUDED++; else counts.PARTIAL++; if (x.restoreAmt > 0) counts.RESTORE++; });
    const groups: ChipDef[][] = [[
      { code: 'ALL', label: '전체', a: 'bg-slate-800 text-white border-slate-800', i: 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100' },
      { code: 'EXCLUDED', label: '취소·0원(제외)', a: 'bg-slate-600 text-white border-slate-600', i: 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200' },
      { code: 'PARTIAL', label: '부분복원(집행포함)', a: 'bg-rose-600 text-white border-rose-600', i: 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100' },
      { code: 'RESTORE', label: '복원금액 있음', a: 'bg-amber-600 text-white border-amber-600', i: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100' }
    ]];
    bar.innerHTML = renderGroupedChips('구분 필터', 'data-zero-mode-chip', groups, counts, cur);
    bar.classList.remove('hidden');
  }
}

const CHECK_TYPE_META: Record<string, { label: string; cls: string }> = {
  ONLY_A: { label: '내부만 존재', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  ONLY_B: { label: '외부만 존재', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  CAT_MISMATCH: { label: '비목 불일치', cls: 'bg-orange-50 text-orange-800 border-orange-200' },
  CREDIT_A: { label: '미연결 수입(대변)', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
  RETURN_B: { label: '외부 반납(미연결)', cls: 'bg-rose-50 text-rose-700 border-rose-200' }
};

function renderCheckRow(item: CheckItem, flags: CheckRowFlags): string {
  const res = state.result!;
  const chk = isChecked(item.key);
  const memoVal = getMemo(item.key);
  const tm = CHECK_TYPE_META[item.type] || { label: item.type, cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  const voucherHtml = renderVoucherCopyBtn(item.voucher);
  const dupBadge = (item.duplicateCount || 0) >= 2
    ? `<div class="mt-1"><span class="inline-flex items-center px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-extrabold whitespace-nowrap" title="동일 일자·비목·금액·적요 ${item.duplicateCount}건 감지">⚠ 중복 의심 (${item.duplicateCount}건)</span></div>`
    : '';
  const isExtRow = item.type === 'ONLY_B' || item.type === 'RETURN_B';
  const dateCellHtml = isExtRow
    ? `<div>${renderDateCopyBtn(item.dateB || item.date, '') || '-'}</div>${item.regDateB ? `<div class="mt-0.5">${renderDateCopyBtn(item.regDateB, '등록')}</div>` : ''}`
    : (item.type === 'CAT_MISMATCH'
      ? `<div>${escapeHtml(item.date || '-')}</div><div class="mt-0.5 flex flex-wrap gap-1">${renderDateCopyBtn(item.dateB || item.regDateB, '외부')}${item.regDateB && item.regDateB !== item.dateB ? renderDateCopyBtn(item.regDateB, '등록') : ''}</div>`
      : `<div>${escapeHtml(item.date || '-')}</div>`);
  const catHtml = item.type === 'CAT_MISMATCH'
    ? `<div class="font-bold text-slate-900 truncate max-w-[165px]" title="${escapeHtml(item.catA)}">내부: ${escapeHtml(item.catA)}</div><div class="text-[11px] text-orange-700 font-semibold truncate max-w-[165px]" title="${escapeHtml(item.catB)}">외부: ${escapeHtml(item.catB)}</div>`
    : item.catA
      ? `<div class="font-bold text-slate-900 truncate max-w-[165px]" title="${escapeHtml(item.catA)}">${escapeHtml(item.catA)}</div>${item.catB ? `<div class="text-[11px] text-slate-400 truncate max-w-[165px]" title="${escapeHtml(item.catB)}">외부: ${escapeHtml(item.catB)}</div>` : ''}`
      : `<div class="font-bold text-emerald-800 truncate max-w-[165px]" title="${escapeHtml(item.catB)}">${escapeHtml(item.catB)}</div>`;
  const diagHtml = renderDiagnosticBadgeHtml(item);
  const descHtml = item.type === 'CAT_MISMATCH'
    ? `<div>${escapeHtml(item.desc)}${voucherHtml}</div><div class="text-[11px] text-slate-500 mt-0.5">외부: ${escapeHtml(item.descB)}</div>${diagHtml}`
    : `<div>${escapeHtml(item.desc)}${voucherHtml}</div>${diagHtml}`;

  const btns: string[] = [];
  if (item.type === 'CAT_MISMATCH') {
    btns.push(`<button type="button" data-action="approve-cross" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-bold">비목 승인</button>`);
    btns.push(`<button type="button" data-action="manual-match" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold">다른 건 매칭</button>`);
    btns.push(`<button type="button" data-action="lookup-ext" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-semibold">외부 조회</button>`);
  } else if (item.type === 'ONLY_A') {
    btns.push(`<button type="button" data-action="manual-match" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold">수동 매칭</button>`);
    if (flags.hasCreditA) btns.push(`<button type="button" data-action="manual-offset" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded border border-purple-200 bg-purple-50 hover:bg-purple-100 text-purple-700 text-[11px] font-semibold" title="내부 대변(반납/취소)과 수동으로 상쇄 연결합니다">내부 상쇄</button>`);
    btns.push(`<button type="button" data-action="lookup-ext" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-semibold">외부 조회</button>`);
  } else if (item.type === 'ONLY_B') {
    btns.push(`<button type="button" data-action="manual-match" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold">수동 매칭</button>`);
    btns.push(`<button type="button" data-action="lookup-int" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-semibold">내부 조회</button>`);
  } else if (item.type === 'CREDIT_A') {
    const sameCnt = res.sameAmtCountMap.get(Math.abs(item.amt)) || 0;
    if (flags.hasOnlyA) btns.push(`<button type="button" data-action="manual-offset" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-bold" title="내부 차변(지출)과 수동으로 상쇄 연결합니다">내부 상쇄</button>`);
    if (sameCnt > 0) btns.push(`<button type="button" data-action="lookup-same" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] font-semibold">동일금액 ${sameCnt}건</button>`);
    btns.push(`<button type="button" data-action="lookup-ext" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-[11px] font-semibold">외부내역 조회</button>`);
    if (flags.hasReturnB) btns.push(`<button type="button" data-action="manual-match" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-semibold">반납 매칭</button>`);
  } else if (item.type === 'RETURN_B') {
    btns.push(`<button type="button" data-action="manual-match" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-[11px] font-semibold">대변 매칭</button>`);
    btns.push(`<button type="button" data-action="lookup-same" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-semibold">동일금액 조회</button>`);
  }
  const restoreBadge = item.restoreAmt > 0 ? `<div class="mt-0.5"><span class="inline-flex items-center px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">복원 ${fmtWon(item.restoreAmt)}</span></div>` : '';
  return `<tr data-row-key="${escapeHtml(item.key)}" class="${chk ? 'row-checked' : 'hover:bg-slate-50'}"><td class="px-2.5 py-2 text-center"><input type="checkbox" data-review-check="${escapeHtml(item.key)}" ${chk ? 'checked' : ''} class="rounded border-slate-300 text-blue-600 cursor-pointer" /></td><td class="px-2.5 py-2 whitespace-nowrap"><span class="px-2 py-0.5 rounded-md border text-[11px] font-bold ${tm.cls}">${tm.label}</span>${dupBadge}</td><td class="px-2.5 py-2 whitespace-nowrap tabular-nums text-slate-700">${dateCellHtml}</td><td class="px-2.5 py-2 whitespace-nowrap">${catHtml}</td><td class="px-2.5 py-2">${descHtml}</td><td class="px-2.5 py-2 text-right whitespace-nowrap tabular-nums font-bold ${item.amt < 0 ? 'text-rose-600' : 'text-slate-900'}"><div>${fmtWon(item.amt)}</div>${restoreBadge}</td><td class="px-2.5 py-2"><input type="text" data-review-memo="${escapeHtml(item.key)}" value="${escapeHtml(memoVal)}" title="${escapeHtml(memoVal)}" placeholder="메모 입력..." class="w-32 focus:w-48 transition-all px-2 py-1 rounded border border-slate-200 bg-white text-[11px] text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500" /></td><td class="px-2.5 py-2 text-center whitespace-nowrap"><div class="inline-flex items-center gap-1">${btns.join('')}</div></td></tr>`;
}

function renderMatchRow(m: MatchedItem): string {
  const gap = m.isInternalOffset ? 0 : getMinDateGap({ date: m.date }, { date: m.dateB, regDate: m.regDateB });
  const gapBadge = !m.isInternalOffset && gap !== 9999 && gap >= 30 ? `<span class="ml-1 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">${gap}일 차이</span>` : '';
  const conf = m.confidence;
  const confBadge = conf
    ? (conf.level === 'REVIEW'
      ? `<span class="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-extrabold whitespace-nowrap" title="${escapeHtml(conf.reason)}">⚠ 재확인 권장 (${conf.score}%)</span>`
      : conf.level === 'HIGH'
        ? `<span class="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold whitespace-nowrap" title="${escapeHtml(conf.reason)}">확신 ${conf.score}%</span>`
        : `<span class="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-semibold whitespace-nowrap" title="${escapeHtml(conf.reason)}">확신 ${conf.score}%</span>`)
    : '';
  const dupBadge = (m.duplicateCount || 0) >= 2
    ? `<span class="inline-flex items-center px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-extrabold whitespace-nowrap" title="동일 일자·비목·금액·적요 ${m.duplicateCount}건 감지">⚠ 중복 의심 (${m.duplicateCount}건)</span>`
    : '';
  const subBadges = confBadge || dupBadge ? `<div class="mt-1 flex items-center gap-1 flex-wrap">${confBadge}${dupBadge}</div>` : '';
  const voucherHtml = renderVoucherCopyBtn(m.voucher);
  const extDateHtml = m.isInternalOffset
    ? `<div class="text-[11px] text-slate-400">${escapeHtml(m.dateB || '-')}</div>`
    : `<div class="mt-0.5 flex flex-wrap gap-1">${renderDateCopyBtn(m.dateB || m.regDateB, '')}${m.regDateB && m.regDateB !== m.dateB ? renderDateCopyBtn(m.regDateB, '등록') : ''}</div>`;
  const amtDiffHtml = !m.isInternalOffset && m.amt !== m.amtB ? `<div class="text-[11px] text-rose-600 font-semibold">외부 ${fmtWon(m.amtB)} (차액 ${fmtWon(m.amt - m.amtB)})</div>` : '';
  const restoreBadge = m.restoreAmtB > 0 ? `<div class="mt-0.5"><span class="inline-flex items-center px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">복원 ${fmtWon(m.restoreAmtB)}</span></div>` : '';
  const stageBadgeCls = m.isInternalOffset
    ? 'bg-purple-50 text-purple-800 border-purple-200'
    : 'bg-slate-100 text-slate-700 border-slate-200';
  return `<tr class="hover:bg-slate-50"><td class="px-3 py-2 whitespace-nowrap"><span class="px-2 py-0.5 rounded-md border text-[11px] font-semibold ${stageBadgeCls}">${escapeHtml(m.stage)}</span>${subBadges}</td><td class="px-3 py-2 whitespace-nowrap tabular-nums text-slate-700"><div>${escapeHtml(m.date || '-')}${gapBadge}</div>${extDateHtml}</td><td class="px-3 py-2 whitespace-nowrap"><div class="font-bold text-slate-800 truncate max-w-[175px]" title="${escapeHtml(m.catA || '-')}">${escapeHtml(m.catA || '-')}</div><div class="text-[11px] text-slate-400 truncate max-w-[175px]" title="${escapeHtml(m.catB || '-')}">외부: ${escapeHtml(m.catB || '-')}</div></td><td class="px-3 py-2"><div title="${escapeHtml(m.descATitle || m.descA)}">${escapeHtml(m.descA)}${voucherHtml}</div><div class="text-[11px] text-slate-500 mt-0.5" title="${escapeHtml(m.descBTitle || m.descB)}">${escapeHtml(m.descB)}</div></td><td class="px-3 py-2 text-right whitespace-nowrap tabular-nums font-bold text-slate-900"><div>${fmtWon(m.amt)}</div>${amtDiffHtml}${restoreBadge}</td><td class="px-3 py-2 text-center whitespace-nowrap"><div class="inline-flex items-center gap-1"><button type="button" data-action="view-match-detail" data-match-key="${escapeHtml(m.key)}" class="px-2 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-semibold text-emerald-700">상세</button><button type="button" data-action="undo-match" data-key="${escapeHtml(m.key)}" class="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-600 text-[11px] font-semibold text-slate-600">해제</button></div></td></tr>`;
}

function renderZeroRow(z: ExternalItem): string {
  const reflectBadge = z.isExcluded
    ? '<span class="px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-bold">취소·0원(제외)</span>'
    : '<span class="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">부분복원(집행포함)</span>';
  return `<tr class="hover:bg-slate-50"><td class="px-3 py-2 whitespace-nowrap tabular-nums text-slate-700">${renderDateCopyBtn(z.date, '') || '-'}</td><td class="px-3 py-2 whitespace-nowrap tabular-nums text-slate-500">${renderDateCopyBtn(z.regDate, '등록') || '-'}</td><td class="px-3 py-2 whitespace-nowrap font-bold text-slate-800">${escapeHtml(z.catB)}</td><td class="px-3 py-2">${escapeHtml(z.desc)}</td><td class="px-3 py-2 text-right whitespace-nowrap tabular-nums font-bold text-slate-800">${fmtWon(z.amt)}</td><td class="px-3 py-2 text-right whitespace-nowrap tabular-nums font-bold ${z.restoreAmt > 0 ? 'text-rose-600' : 'text-slate-300'}">${fmtWon(z.restoreAmt)}</td><td class="px-3 py-2 text-center whitespace-nowrap"><div>${reflectBadge}</div>${z.status ? `<div class="text-[10px] text-slate-400 mt-0.5">${escapeHtml(z.status)}</div>` : ''}</td></tr>`;
}

function buildLoadMoreRowHtml(colSpan: number): string {
  const remain = chunkRows.length - chunkRendered;
  if (remain <= 0) return '';
  return `<tr data-chunk-footer><td colspan="${colSpan}" class="px-4 py-3 text-center bg-slate-50/80"><div class="inline-flex items-center gap-2 text-xs text-slate-600"><span>현재 <b class="tabular-nums">${chunkRendered.toLocaleString()}</b> / ${chunkRows.length.toLocaleString()}건 표시 중</span><button type="button" data-action="load-more-rows" class="px-3 py-1 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold transition">+ ${Math.min(CHUNK_SIZE, remain)}건 더 보기</button><button type="button" data-action="load-all-rows" class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 font-semibold transition">전체 표시</button></div></td></tr>`;
}

function renderChunkSlice(start: number, end: number, flags: CheckRowFlags): string {
  const slice = chunkRows.slice(start, end);
  if (chunkTab === 'CHECK') return (slice as CheckItem[]).map((x) => renderCheckRow(x, flags)).join('');
  if (chunkTab === 'MATCH') return (slice as MatchedItem[]).map(renderMatchRow).join('');
  return (slice as ExternalItem[]).map(renderZeroRow).join('');
}

function appendNextChunk(loadAll = false): void {
  const tbody = $('detailTbody');
  const res = state.result;
  if (!tbody || !res || chunkRendered >= chunkRows.length) return;

  tbody.querySelector('tr[data-chunk-footer]')?.remove();
  const nextEnd = loadAll ? chunkRows.length : Math.min(chunkRows.length, chunkRendered + CHUNK_SIZE);
  const colSpan = chunkTab === 'CHECK' ? 8 : (chunkTab === 'MATCH' ? 6 : 7);
  const html = renderChunkSlice(chunkRendered, nextEnd, baseCache.flags);
  chunkRendered = nextEnd;
  tbody.insertAdjacentHTML('beforeend', html + buildLoadMoreRowHtml(colSpan));
}

export function syncSearchPendingState(): void {
  const inp = $('detailSearchInput') as HTMLInputElement | null;
  const hint = $('detailSearchPendingHint');
  if (!inp || !hint) return;
  const isPending = inp.value.trim() !== state.view.searchQuery.trim();
  hint.classList.toggle('hidden', !isPending);
  inp.classList.toggle('border-amber-400', isPending);
  inp.classList.toggle('bg-amber-50/40', isPending);
}

export function renderDetailTable(preserveScroll = false): void {
  const res = state.result;
  const wrap = $('detailTableWrap');
  const thead = $('detailThead');
  const tbody = $('detailTbody');
  if (!res || !wrap || !thead || !tbody) return;

  const prevTop = preserveScroll ? wrap.scrollTop : 0;
  const tab = state.view.activeTab;

  // (result, filterCat, searchQuery) 동일 시 캐시 재사용으로 비활성 탭 재스캔 제거
  const { baseCheck, baseMatch, baseZero, flags } = getOrBuildBaseCache(res);

  const fCheck = getTabFilter('CHECK');
  const fMatch = getTabFilter('MATCH');
  const fZero = getTabFilter('ZERO');
  let listCheck = fCheck === 'ALL' ? baseCheck : baseCheck.filter((x) => passesTabFilter('CHECK', x, fCheck));
  let listMatch = fMatch === 'ALL' ? baseMatch : baseMatch.filter((x) => passesTabFilter('MATCH', x, fMatch));
  let listZero = fZero === 'ALL' ? baseZero : baseZero.filter((x) => passesTabFilter('ZERO', x, fZero));

  if (tab === 'CHECK' && fCheck !== 'ALL' && listCheck.length === 0 && baseCheck.length > 0) {
    setTabFilter('CHECK', 'ALL');
    listCheck = baseCheck;
    showToast('선택한 필터 조건의 항목이 모두 처리되어 전체 목록으로 복원했습니다.', 'info');
  } else if (tab === 'MATCH' && fMatch !== 'ALL' && listMatch.length === 0 && baseMatch.length > 0) {
    setTabFilter('MATCH', 'ALL');
    listMatch = baseMatch;
    showToast('선택한 단계 필터 항목이 없어 전체 일치 내역으로 복원했습니다.', 'info');
  } else if (tab === 'ZERO' && fZero !== 'ALL' && listZero.length === 0 && baseZero.length > 0) {
    setTabFilter('ZERO', 'ALL');
    listZero = baseZero;
  }

  if ($('tabCheckCount')) $('tabCheckCount')!.textContent = String(listCheck.length);
  if ($('tabMatchCount')) $('tabMatchCount')!.textContent = String(listMatch.length);
  if ($('tabZeroCount')) $('tabZeroCount')!.textContent = String(listZero.length);

  ([
    { key: 'CHECK', btn: $('tabCheck'), badge: $('tabCheckCount') },
    { key: 'MATCH', btn: $('tabMatch'), badge: $('tabMatchCount') },
    { key: 'ZERO', btn: $('tabZero'), badge: $('tabZeroCount') }
  ] as const).forEach(({ key, btn, badge }) => {
    const active = tab === key;
    if (btn) btn.className = active ? 'px-3.5 py-2 text-xs font-bold border-b-2 border-blue-600 text-blue-700' : 'px-3.5 py-2 text-xs font-bold border-b-2 border-transparent text-slate-500 hover:text-slate-800';
    if (badge) badge.className = active ? 'ml-1 px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 text-[11px]' : 'ml-1 px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px]';
  });

  if (state.view.filterCat !== 'ALL') {
    $('activeFilterPill')?.classList.remove('hidden');
    let label = state.view.filterCat;
    if (state.view.filterCat.startsWith('GRP:')) {
      const grp = res.index.summaryGroupByKey.get(state.view.filterCat.slice(4));
      label = grp ? `${grp.extCat || grp.rows[0]?.catA} (통합 ${grp.rows.length}개)` : state.view.filterCat;
    }
    if ($('activeFilterText')) $('activeFilterText')!.textContent = `비목: ${label}`;
  } else {
    $('activeFilterPill')?.classList.add('hidden');
  }

  const trimmedQ = state.view.searchQuery.trim();
  if (trimmedQ) {
    $('activeSearchPill')?.classList.remove('hidden');
    if ($('activeSearchText')) $('activeSearchText')!.textContent = `검색: ${trimmedQ}`;
  } else {
    $('activeSearchPill')?.classList.add('hidden');
  }
  syncSearchPendingState();

  $('bulkCheckGroup')?.classList.toggle('hidden', tab !== 'CHECK');
  renderTypeChipsBar(tab === 'CHECK' ? baseCheck : (tab === 'MATCH' ? baseMatch : baseZero));

  const arrow = (col: string) => sortArrow(state.view.sortCol, state.view.sortDir, col);
  chunkTab = tab;

  if (tab === 'CHECK') {
    thead.innerHTML = `<tr><th class="px-2.5 py-2.5 text-center w-10">확인</th><th class="px-2.5 py-2.5 text-left">구분</th><th class="px-2.5 py-2.5 text-left sortable" data-sort="date">일자${arrow('date')}</th><th class="px-2.5 py-2.5 text-left sortable" data-sort="catA">세세세목 / 외부항목${arrow('catA')}</th><th class="px-2.5 py-2.5 text-left">적요 / 품목 · 원인 추론</th><th class="px-2.5 py-2.5 text-right sortable" data-sort="amt">금액${arrow('amt')}</th><th class="px-2.5 py-2.5 text-left w-36">검토 메모</th><th class="px-2.5 py-2.5 text-center">조치 / 조회</th></tr>`;
    chunkRows = sortRows(listCheck);
  } else if (tab === 'MATCH') {
    thead.innerHTML = `<tr><th class="px-3 py-2.5 text-left">매칭 단계 / 확신도</th><th class="px-3 py-2.5 text-left sortable" data-sort="date">내부 / 외부 일자${arrow('date')}</th><th class="px-3 py-2.5 text-left sortable" data-sort="catA">세세세목 / 외부항목${arrow('catA')}</th><th class="px-3 py-2.5 text-left">내부 적요 / 외부 품목</th><th class="px-3 py-2.5 text-right sortable" data-sort="amt">금액${arrow('amt')}</th><th class="px-3 py-2.5 text-center">관리</th></tr>`;
    chunkRows = sortRows(listMatch);
  } else {
    thead.innerHTML = `<tr><th class="px-3 py-2.5 text-left sortable" data-sort="date">이체일자${arrow('date')}</th><th class="px-3 py-2.5 text-left">등록일자</th><th class="px-3 py-2.5 text-left sortable" data-sort="catB">외부 항목${arrow('catB')}</th><th class="px-3 py-2.5 text-left">적요 / 품목</th><th class="px-3 py-2.5 text-right sortable" data-sort="amt">집행금액${arrow('amt')}</th><th class="px-3 py-2.5 text-right">복원공급금액</th><th class="px-3 py-2.5 text-center">집행 반영 / 상태</th></tr>`;
    chunkRows = sortRows(listZero);
  }

  const colSpan = tab === 'CHECK' ? 8 : (tab === 'MATCH' ? 6 : 7);
  if (!chunkRows.length) {
    const emptyMsg = tab === 'CHECK' ? '표시할 확인 필요 내역이 없습니다.' : (tab === 'MATCH' ? '표시할 일치 내역이 없습니다.' : '표시할 외부 0원·취소·복원 내역이 없습니다.');
    chunkRendered = 0;
    tbody.innerHTML = `<tr><td colspan="${colSpan}" class="px-4 py-10 text-center text-slate-400">${emptyMsg}</td></tr>`;
  } else {
    const initialCount = Math.min(chunkRows.length, preserveScroll ? Math.max(CHUNK_SIZE, chunkRendered) : CHUNK_SIZE);
    chunkRendered = initialCount;
    tbody.innerHTML = renderChunkSlice(0, initialCount, flags) + buildLoadMoreRowHtml(colSpan);
  }
  if (preserveScroll) wrap.scrollTop = prevTop;
}

export function bindDetailEvents(onRunComparison: () => void): void {
  bindEnterSearch('detailSearchInput', (v) => {
    state.view.searchQuery = v;
    renderDetailTable();
  });
  $('detailSearchInput')?.addEventListener('input', syncSearchPendingState);
  $('btnClearSearch')?.addEventListener('click', () => {
    state.view.searchQuery = '';
    if ($('detailSearchInput')) ($('detailSearchInput') as HTMLInputElement).value = '';
    renderDetailTable();
  });

  (['CHECK', 'MATCH', 'ZERO'] as const).forEach((tab) => {
    const btnId = tab === 'CHECK' ? 'tabCheck' : (tab === 'MATCH' ? 'tabMatch' : 'tabZero');
    $(btnId)?.addEventListener('click', () => {
      state.view.activeTab = tab;
      if ((tab === 'ZERO' && state.view.sortCol === 'catA') || (tab !== 'ZERO' && state.view.sortCol === 'catB')) {
        state.view.sortCol = '';
        state.view.sortDir = 'asc';
      }
      renderDetailTable();
    });
  });

  $('typeChipsBar')?.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const ms = t.closest<HTMLElement>('[data-match-stage-chip]');
    if (ms?.dataset.matchStageChip) {
      const c = ms.dataset.matchStageChip;
      setTabFilter('MATCH', getTabFilter('MATCH') === c && c !== 'ALL' ? 'ALL' : c);
      renderDetailTable();
      return;
    }
    const zm = t.closest<HTMLElement>('[data-zero-mode-chip]');
    if (zm?.dataset.zeroModeChip) {
      const c = zm.dataset.zeroModeChip;
      setTabFilter('ZERO', getTabFilter('ZERO') === c && c !== 'ALL' ? 'ALL' : c);
      renderDetailTable();
      return;
    }
    const chip = t.closest<HTMLElement>('[data-type-chip]');
    if (chip?.dataset.typeChip) {
      const c = chip.dataset.typeChip;
      setTabFilter('CHECK', getTabFilter('CHECK') === c && c !== 'ALL' ? 'ALL' : c);
      renderDetailTable();
    }
  });

  $('detailThead')?.addEventListener('click', (e) => {
    const th = (e.target as HTMLElement).closest<HTMLElement>('[data-sort]');
    if (!th?.dataset.sort) return;
    toggleSort(state.view, th.dataset.sort);
    renderDetailTable();
  });

  $('detailTableWrap')?.addEventListener('scroll', (e) => {
    const el = e.currentTarget as HTMLElement;
    if (chunkRendered < chunkRows.length && el.scrollTop + el.clientHeight >= el.scrollHeight - 160) {
      appendNextChunk(false);
    }
  });

  $('btnBulkCheck')?.addEventListener('click', () => {
    const list = getFilteredCheckList();
    if (!list.length) { showToast('확인 처리할 항목이 없습니다.', 'warn'); return; }
    list.forEach((x) => setReview(x.key, true, getMemo(x.key)));
    saveWorkTemp(); updateKpiCheckCount(); renderSummaryTable(); renderDetailTable(true);
    showToast(`${list.length}건을 일괄 확인 완료했습니다.`, 'success');
  });
  $('btnBulkUncheck')?.addEventListener('click', () => {
    const list = getFilteredCheckList();
    if (!list.length) { showToast('해제할 항목이 없습니다.', 'warn'); return; }
    list.forEach((x) => setReview(x.key, false, getMemo(x.key)));
    saveWorkTemp(); updateKpiCheckCount(); renderSummaryTable(); renderDetailTable(true);
    showToast(`${list.length}건의 확인을 해제했습니다.`, 'info');
  });

  let memoSaveTimer: number | null = null;
  $('detailTbody')?.addEventListener('input', (e) => {
    const inp = (e.target as HTMLElement).closest<HTMLInputElement>('[data-review-memo]');
    if (!inp?.dataset.reviewMemo) return;
    const k = inp.dataset.reviewMemo;
    inp.title = inp.value;
    setReview(k, isChecked(k), inp.value);
    if (state.view.searchQuery.trim()) invalidateDetailBaseCache();
    if (memoSaveTimer !== null) window.clearTimeout(memoSaveTimer);
    memoSaveTimer = window.setTimeout(() => { saveWorkTemp(); renderTypeChipsBar(); }, 250);
  });

  $('detailTbody')?.addEventListener('change', (e) => {
    const t = e.target as HTMLElement;
    const inp = t.closest<HTMLInputElement>('[data-review-memo]');
    if (inp?.dataset.reviewMemo) {
      const k = inp.dataset.reviewMemo;
      inp.title = inp.value;
      setReview(k, isChecked(k), inp.value);
      if (state.view.searchQuery.trim()) invalidateDetailBaseCache();
      if (memoSaveTimer !== null) window.clearTimeout(memoSaveTimer);
      saveWorkTemp(); renderTypeChipsBar();
      return;
    }
    const chk = t.closest<HTMLInputElement>('[data-review-check]');
    if (!chk?.dataset.reviewCheck) return;
    const k = chk.dataset.reviewCheck;
    setReview(k, chk.checked, getMemo(k));
    saveWorkTemp(); updateKpiCheckCount(); scheduleSummaryRender();
    const curFilter = getTabFilter('CHECK');
    if (curFilter === 'UNCHECKED' || curFilter === 'CHECKED') {
      renderDetailTable(true);
    } else {
      const tr = chk.closest('tr');
      if (tr) tr.className = chk.checked ? 'row-checked' : 'hover:bg-slate-50';
      renderTypeChipsBar();
    }
  });

  $('detailTbody')?.addEventListener('click', (e) => {
    const actBtn = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (!actBtn || !state.result) return;
    const act = actBtn.dataset.action;
    if (act === 'load-more-rows') { appendNextChunk(false); return; }
    if (act === 'load-all-rows') { appendNextChunk(true); return; }

    const key = actBtn.dataset.key || '';
    const item = state.result.index.checkByKey.get(key);

    if (act === 'diag-apply') {
      const hint = item?.diagnostics?.[0];
      if (!item || !hint) return;
      if (hint.actionType === 'MANUAL_MATCH') {
        const baseItem = (hint.baseCheckKey ? state.result.index.checkByKey.get(hint.baseCheckKey) : null) || item;
        openManualMatchModal(baseItem, hint.preselectKeys || [], 'DEFAULT');
      } else if (hint.actionType === 'MANUAL_OFFSET') {
        const baseItem = (hint.baseCheckKey ? state.result.index.checkByKey.get(hint.baseCheckKey) : null) || item;
        openManualMatchModal(baseItem, hint.preselectKeys || [], 'OFFSET');
      } else if (hint.actionType === 'LOOKUP_EXT') {
        openLookupModal(item, 'EXT', hint.highlightKey || '');
      } else if (hint.actionType === 'LOOKUP_INT') {
        openLookupModal(item, 'INT', hint.highlightKey || '');
      }
      return;
    }
    if (act === 'diag-memo') {
      const hint = item?.diagnostics?.[0];
      if (!item || !hint?.memoText) return;
      setReview(item.key, isChecked(item.key), hint.memoText);
      if (state.view.searchQuery.trim()) invalidateDetailBaseCache();
      saveWorkTemp();
      const memoInp = actBtn.closest('tr')?.querySelector<HTMLInputElement>('[data-review-memo]');
      if (memoInp) { memoInp.value = hint.memoText; memoInp.title = hint.memoText; }
      actBtn.textContent = '✓ 입력됨';
      actBtn.classList.add('bg-emerald-50', 'text-emerald-700', 'border-emerald-300');
      setTimeout(() => {
        actBtn.textContent = '✎ 메모';
        actBtn.classList.remove('bg-emerald-50', 'text-emerald-700', 'border-emerald-300');
      }, 1100);
      renderTypeChipsBar();
      showToast('추론 사유가 검토 메모에 입력되었습니다.', 'success');
      return;
    }

    if (act === 'approve-cross' && item?.keyA && item.keyB) {
      state.work.approvedCross.push({ keyA: item.keyA, keyB: item.keyB });
      saveWorkTemp(); onRunComparison();
      showToast('비목 교차 일치로 승인되었습니다.', 'success');
    } else if (act === 'manual-match' && item) {
      openManualMatchModal(item, [], 'DEFAULT');
    } else if (act === 'manual-offset' && item) {
      openManualMatchModal(item, [], 'OFFSET');
    } else if (act === 'lookup-same' && item) {
      openLookupModal(item, 'SAME');
    } else if (act === 'lookup-int' && item) {
      openLookupModal(item, 'INT');
    } else if (act === 'lookup-ext' && item) {
      openLookupModal(item, 'EXT');
    } else if (act === 'undo-match') {
      undoMatchByKey(key, onRunComparison);
    }
  });
}
