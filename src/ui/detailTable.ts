import type { ActiveTab, CheckItem, DiagnosticHint, ExternalItem, MatchedItem } from '../types';
import { getMemo, isChecked, state } from '../state/store';
import { fmtWon, getMinDateGap, normCat } from '../utils/format';
import { $, escapeHtml, renderDateCopyBtn, renderVoucherCopyBtn } from '../utils/dom';

type SearchableItem = {
  key?: string; date?: string; dateB?: string; regDate?: string; regDateB?: string;
  catA?: string; catB?: string; desc?: string; descA?: string; descB?: string;
  descATitle?: string; descBTitle?: string; voucher?: string; status?: string; stage?: string;
  amt?: number; amtB?: number; restoreAmt?: number; restoreAmtB?: number; _searchHay?: string;
};

export function matchesCatFilter(
  item: { catA?: string; catsA?: string[]; catB?: string; type?: string; isCross?: boolean; stageCode?: string },
  tab: ActiveTab
): boolean {
  if (state.filterCat === 'ALL') return true;
  const res = state.result;

  if (state.filterCat.startsWith('GRP:')) {
    const gKey = state.filterCat.slice(4);
    const grp = res?.summaryGroups.find((g) => g.key === gKey);
    if (!grp) return true;
    const groupCats = new Set(grp.rows.map((r) => r.catA));
    const extNorm = grp.extNorm;
    if (tab === 'ZERO') return Boolean(extNorm && normCat(item.catB || '') === extNorm);
    if (item.catA && groupCats.has(item.catA)) return true;
    if (Array.isArray(item.catsA) && item.catsA.some((c) => groupCats.has(c))) return true;
    return Boolean(extNorm && normCat(item.catB || '') === extNorm);
  }

  const targetCatA = state.filterCat;
  const isExtOnlyLabel = targetCatA.startsWith('(내부 미집행 · ');
  const extOnlyNorm = isExtOnlyLabel ? normCat(targetCatA.replace(/^\(내부 미집행 · |\)$/g, '')) : '';
  const mappedNorm = isExtOnlyLabel ? extOnlyNorm : normCat(state.activeCatMap[targetCatA] || '');

  if (tab === 'ZERO') return Boolean(mappedNorm && normCat(item.catB || '') === mappedNorm);
  if (item.catA === targetCatA) return true;
  if (Array.isArray(item.catsA) && item.catsA.includes(targetCatA)) return true;

  if (tab === 'CHECK') {
    if (!item.catA || item.type === 'CAT_MISMATCH') return Boolean(mappedNorm && normCat(item.catB || '') === mappedNorm);
    return false;
  }
  if (tab === 'MATCH') {
    if (!item.catA || item.isCross || item.stageCode === 'APPROVED') return Boolean(mappedNorm && normCat(item.catB || '') === mappedNorm);
    return false;
  }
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
    item.voucher, item.status, item.stage,
    String(item.amt || ''), fmtWon(item.amt || 0),
    item.amtB != null ? `${item.amtB} ${fmtWon(item.amtB)}` : '',
    item.restoreAmt ? `${item.restoreAmt} ${fmtWon(item.restoreAmt)}` : '',
    item.restoreAmtB ? `${item.restoreAmtB} ${fmtWon(item.restoreAmtB)}` : ''
  ].join(' ').toLowerCase();
  return hay.includes(q);
}

export function getFilteredCheckList(): CheckItem[] {
  const res = state.result;
  if (!res) return [];
  const q = state.searchQuery.trim().toLowerCase();
  return res.checkList.filter((item) => {
    if (!matchesCatFilter(item, 'CHECK') || !matchesSearch(item, q)) return false;
    const chk = isChecked(item.key);
    if (state.filterType === 'UNCHECKED' && chk) return false;
    if (state.filterType === 'CHECKED' && !chk) return false;
    if (state.filterType === 'HAS_MEMO' && !getMemo(item.key).trim()) return false;
    if (state.filterType === 'HAS_DIAG' && !(item.diagnostics && item.diagnostics.length > 0)) return false;
    if (state.filterType === 'HAS_DUP' && !((item.duplicateCount || 0) >= 2)) return false;
    if (!['ALL', 'UNCHECKED', 'CHECKED', 'HAS_MEMO', 'HAS_DIAG', 'HAS_DUP'].includes(state.filterType) && item.type !== state.filterType) return false;
    return true;
  });
}

export function getFilteredMatchList(): MatchedItem[] {
  const res = state.result;
  if (!res) return [];
  const q = state.searchQuery.trim().toLowerCase();
  return res.matchedList.filter((item) => {
    if (!matchesCatFilter(item, 'MATCH') || !matchesSearch(item, q)) return false;
    if (state.filterMatchStage === 'REVIEW') return item.confidence?.level === 'REVIEW';
    if (state.filterMatchStage === 'HAS_DUP') return (item.duplicateCount || 0) >= 2;
    if (state.filterMatchStage !== 'ALL' && item.stageCode !== state.filterMatchStage) return false;
    return true;
  });
}

export function getFilteredZeroList(): ExternalItem[] {
  const res = state.result;
  if (!res) return [];
  const q = state.searchQuery.trim().toLowerCase();
  return res.zeroListB.filter((item) => {
    if (!matchesCatFilter(item, 'ZERO') || !matchesSearch(item, q)) return false;
    if (state.filterZeroMode === 'EXCLUDED' && !item.isExcluded) return false;
    if (state.filterZeroMode === 'PARTIAL' && item.isExcluded) return false;
    if (state.filterZeroMode === 'RESTORE' && !(item.restoreAmt > 0)) return false;
    return true;
  });
}

function sortRows<T extends { amt?: number; date?: string; regDate?: string; catA?: string; catB?: string }>(list: T[]): T[] {
  if (!state.sortCol) return list;
  const dir = state.sortDir === 'asc' ? 1 : -1;
  return [...list].sort((a, b) => {
    if (state.sortCol === 'amt') return ((a.amt || 0) - (b.amt || 0)) * dir;
    if (state.sortCol === 'date') {
      const da = a.date || a.regDate || '';
      const db = b.date || b.regDate || '';
      if (!da && !db) return 0;
      if (!da) return 1;
      if (!db) return -1;
      return da.localeCompare(db) * dir;
    }
    const va = state.sortCol === 'catB' ? (a.catB || '') : (a.catA || a.catB || '');
    const vb = state.sortCol === 'catB' ? (b.catB || '') : (b.catA || b.catB || '');
    return va.localeCompare(vb, 'ko') * dir;
  });
}

/** P2-1 & P2-2: 행당 대표 원인 추론 배지 + 원클릭 연결 + 메모 자동 채우기 버튼 렌더링 */
function renderDiagnosticBadgeHtml(item: CheckItem): string {
  const hints = item.diagnostics;
  if (!hints || !hints.length) return '';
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
  const extraTooltip = extraCount > 0 ? `\n추가 추론: ${hints.slice(1).map((h) => h.label).join(', ')}` : '';
  const fullTip = `${primary.detail}${extraTooltip}\n(클릭 시 후보 연결·조회 창이 열립니다)`;
  const extraTag = extraCount > 0 ? `<span class="ml-1 px-1 rounded bg-white/80 text-[9px] font-extrabold">+${extraCount}</span>` : '';

  return `
    <div class="mt-1 flex items-center gap-1 flex-wrap">
      <button type="button" data-action="diag-apply" data-key="${escapeHtml(item.key)}" title="${escapeHtml(fullTip)}" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold transition cursor-pointer ${cls}">
        <span>💡 ${escapeHtml(primary.label)}</span>${extraTag}
      </button>
      <button type="button" data-action="diag-memo" data-key="${escapeHtml(item.key)}" title="검토 메모에 추론 사유 자동 입력: ${escapeHtml(primary.memoText)}" class="px-1.5 py-0.5 rounded border border-slate-200 bg-white hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 text-slate-500 text-[10px] font-bold transition">✎</button>
    </div>
  `;
}

export function renderTypeChipsBar(): void {
  const bar = $('typeChipsBar');
  const res = state.result;
  if (!bar || !res) { bar?.classList.add('hidden'); return; }
  const q = state.searchQuery.trim().toLowerCase();

  if (state.activeTab === 'CHECK') {
    const baseList = res.checkList.filter((item) => matchesCatFilter(item, 'CHECK') && matchesSearch(item, q));
    if (!baseList.length) { bar.classList.add('hidden'); return; }
    const counts: Record<string, number> = {
      ALL: baseList.length, UNCHECKED: 0, CHECKED: 0, HAS_DIAG: 0, HAS_DUP: 0, HAS_MEMO: 0,
      ONLY_A: 0, ONLY_B: 0, CAT_MISMATCH: 0, CREDIT_A: 0, RETURN_B: 0
    };
    baseList.forEach((x) => {
      if (isChecked(x.key)) counts.CHECKED++; else counts.UNCHECKED++;
      if (x.diagnostics && x.diagnostics.length > 0) counts.HAS_DIAG++;
      if ((x.duplicateCount || 0) >= 2) counts.HAS_DUP++;
      if (getMemo(x.key).trim()) counts.HAS_MEMO++;
      if (counts[x.type] != null) counts[x.type]++;
    });
    const defs = [
      { code: 'ALL', label: '전체', a: 'bg-slate-800 text-white border-slate-800', i: 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100' },
      { code: 'UNCHECKED', label: '미확인', a: 'bg-amber-600 text-white border-amber-600', i: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100' },
      { code: 'CHECKED', label: '확인완료', a: 'bg-teal-600 text-white border-teal-600', i: 'bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-100' },
      { code: 'HAS_DIAG', label: '💡 원인 추론됨', a: 'bg-violet-600 text-white border-violet-600', i: 'bg-violet-50 text-violet-800 border-violet-200 hover:bg-violet-100' },
      { code: 'HAS_DUP', label: '⚠ 중복 의심', a: 'bg-rose-600 text-white border-rose-600', i: 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100' },
      { code: 'HAS_MEMO', label: '메모 있음', a: 'bg-indigo-600 text-white border-indigo-600', i: 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100' },
      { code: 'ONLY_A', label: '내부만', a: 'bg-blue-600 text-white border-blue-600', i: 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100' },
      { code: 'ONLY_B', label: '외부만', a: 'bg-emerald-600 text-white border-emerald-600', i: 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100' },
      { code: 'CAT_MISMATCH', label: '비목불일치', a: 'bg-orange-600 text-white border-orange-600', i: 'bg-orange-50 text-orange-800 border-orange-200 hover:bg-orange-100' },
      { code: 'CREDIT_A', label: '대변(수입)', a: 'bg-purple-600 text-white border-purple-600', i: 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100' },
      { code: 'RETURN_B', label: '외부반납', a: 'bg-rose-600 text-white border-rose-600', i: 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100' }
    ];
    const chips = defs.filter((d) => d.code === 'ALL' || counts[d.code] > 0 || state.filterType === d.code)
      .map((d) => `<button type="button" data-type-chip="${d.code}" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-bold transition cursor-pointer ${state.filterType === d.code ? d.a : d.i}"><span>${d.label}</span><span class="tabular-nums">${counts[d.code]}</span></button>`);
    bar.innerHTML = `<span class="text-slate-500 font-semibold mr-1">빠른 필터:</span>${chips.join('')}`;
    bar.classList.remove('hidden');
  } else if (state.activeTab === 'MATCH') {
    const baseList = res.matchedList.filter((item) => matchesCatFilter(item, 'MATCH') && matchesSearch(item, q));
    if (!baseList.length) { bar.classList.add('hidden'); return; }
    const counts: Record<string, number> = {
      ALL: baseList.length, REVIEW: 0, HAS_DUP: 0, MANUAL: 0, APPROVED: 0,
      STAGE0: 0, STAGE1: 0, STAGE2: 0, STAGE3: 0, STAGE4: 0
    };
    baseList.forEach((x) => {
      if (x.confidence?.level === 'REVIEW') counts.REVIEW++;
      if ((x.duplicateCount || 0) >= 2) counts.HAS_DUP++;
      if (counts[x.stageCode] != null) counts[x.stageCode]++;
    });
    const defs = [
      { code: 'ALL', label: '전체', a: 'bg-blue-600 text-white border-blue-600', i: 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100' },
      { code: 'REVIEW', label: '⚠ 재확인 권장', a: 'bg-amber-600 text-white border-amber-600', i: 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100' },
      { code: 'HAS_DUP', label: '⚠ 중복 의심', a: 'bg-rose-600 text-white border-rose-600', i: 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100' },
      { code: 'MANUAL', label: '수동 매칭', a: 'bg-blue-600 text-white border-blue-600', i: 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100' },
      { code: 'APPROVED', label: '비목 승인', a: 'bg-blue-600 text-white border-blue-600', i: 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100' },
      { code: 'STAGE0', label: '0단계·반납', a: 'bg-blue-600 text-white border-blue-600', i: 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100' },
      { code: 'STAGE1', label: '1단계·상쇄', a: 'bg-blue-600 text-white border-blue-600', i: 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100' },
      { code: 'STAGE2', label: '2단계·1:1', a: 'bg-blue-600 text-white border-blue-600', i: 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100' },
      { code: 'STAGE3', label: '3단계·차감', a: 'bg-blue-600 text-white border-blue-600', i: 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100' },
      { code: 'STAGE4', label: '4단계·분할', a: 'bg-blue-600 text-white border-blue-600', i: 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100' }
    ];
    const cur = state.filterMatchStage || 'ALL';
    const chips = defs.filter((d) => d.code === 'ALL' || counts[d.code] > 0 || cur === d.code)
      .map((d) => `<button type="button" data-match-stage-chip="${d.code}" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-bold transition cursor-pointer ${cur === d.code ? d.a : d.i}"><span>${d.label}</span><span class="tabular-nums">${counts[d.code]}</span></button>`);
    bar.innerHTML = `<span class="text-slate-500 font-semibold mr-1">매칭 단계:</span>${chips.join('')}`;
    bar.classList.remove('hidden');
  } else {
    const baseList = res.zeroListB.filter((item) => matchesCatFilter(item, 'ZERO') && matchesSearch(item, q));
    if (!baseList.length) { bar.classList.add('hidden'); return; }
    const counts: Record<string, number> = { ALL: baseList.length, EXCLUDED: 0, PARTIAL: 0, RESTORE: 0 };
    baseList.forEach((x) => { if (x.isExcluded) counts.EXCLUDED++; else counts.PARTIAL++; if (x.restoreAmt > 0) counts.RESTORE++; });
    const defs = [
      { code: 'ALL', label: '전체', a: 'bg-slate-800 text-white border-slate-800', i: 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100' },
      { code: 'EXCLUDED', label: '취소·0원(제외)', a: 'bg-slate-600 text-white border-slate-600', i: 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200' },
      { code: 'PARTIAL', label: '부분복원(집행포함)', a: 'bg-rose-600 text-white border-rose-600', i: 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100' },
      { code: 'RESTORE', label: '복원금액 있음', a: 'bg-amber-600 text-white border-amber-600', i: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100' }
    ];
    const cur = state.filterZeroMode || 'ALL';
    const chips = defs.filter((d) => d.code === 'ALL' || counts[d.code] > 0 || cur === d.code)
      .map((d) => `<button type="button" data-zero-mode-chip="${d.code}" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-bold transition cursor-pointer ${cur === d.code ? d.a : d.i}"><span>${d.label}</span><span class="tabular-nums">${counts[d.code]}</span></button>`);
    bar.innerHTML = `<span class="text-slate-500 font-semibold mr-1">구분 필터:</span>${chips.join('')}`;
    bar.classList.remove('hidden');
  }
}

export function renderDetailTable(preserveScroll = false): void {
  const res = state.result;
  const wrap = $('detailTableWrap');
  const thead = $('detailThead');
  const tbody = $('detailTbody');
  if (!res || !wrap || !thead || !tbody) return;

  const prevTop = preserveScroll ? wrap.scrollTop : 0;
  const listCheck = getFilteredCheckList();
  const listMatch = getFilteredMatchList();
  const listZero = getFilteredZeroList();

  if ($('tabCheckCount')) $('tabCheckCount')!.textContent = String(listCheck.length);
  if ($('tabMatchCount')) $('tabMatchCount')!.textContent = String(listMatch.length);
  if ($('tabZeroCount')) $('tabZeroCount')!.textContent = String(listZero.length);

  ([
    { key: 'CHECK', btn: $('tabCheck'), badge: $('tabCheckCount') },
    { key: 'MATCH', btn: $('tabMatch'), badge: $('tabMatchCount') },
    { key: 'ZERO', btn: $('tabZero'), badge: $('tabZeroCount') }
  ] as const).forEach(({ key, btn, badge }) => {
    const active = state.activeTab === key;
    if (btn) btn.className = active ? 'px-3.5 py-2 text-xs font-bold border-b-2 border-blue-600 text-blue-700' : 'px-3.5 py-2 text-xs font-bold border-b-2 border-transparent text-slate-500 hover:text-slate-800';
    if (badge) badge.className = active ? 'ml-1 px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 text-[11px]' : 'ml-1 px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px]';
  });

  if (state.filterCat !== 'ALL') {
    $('activeFilterPill')?.classList.remove('hidden');
    let label = state.filterCat;
    if (state.filterCat.startsWith('GRP:')) {
      const grp = res.summaryGroups.find((g) => g.key === state.filterCat.slice(4));
      label = grp ? `${grp.extCat || grp.rows[0]?.catA} (통합 ${grp.rows.length}개)` : state.filterCat;
    }
    if ($('activeFilterText')) $('activeFilterText')!.textContent = `비목: ${label}`;
  } else {
    $('activeFilterPill')?.classList.add('hidden');
  }

  const trimmedQ = state.searchQuery.trim();
  if (trimmedQ) {
    $('activeSearchPill')?.classList.remove('hidden');
    if ($('activeSearchText')) $('activeSearchText')!.textContent = `검색: ${trimmedQ}`;
  } else {
    $('activeSearchPill')?.classList.add('hidden');
  }

  $('bulkCheckGroup')?.classList.toggle('hidden', state.activeTab !== 'CHECK');
  renderTypeChipsBar();
  const sortArrow = (col: string) => state.sortCol === col ? (state.sortDir === 'asc' ? ' ▲' : ' ▼') : '';

  if (state.activeTab === 'CHECK') {
    thead.innerHTML = `<tr><th class="px-3 py-2.5 text-center w-10">확인</th><th class="px-3 py-2.5 text-left">구분</th><th class="px-3 py-2.5 text-left sortable" data-sort="date">일자${sortArrow('date')}</th><th class="px-3 py-2.5 text-left sortable" data-sort="catA">세세세목 / 외부항목${sortArrow('catA')}</th><th class="px-3 py-2.5 text-left">적요 / 품목 · 원인 추론</th><th class="px-3 py-2.5 text-right sortable" data-sort="amt">금액${sortArrow('amt')}</th><th class="px-3 py-2.5 text-left min-w-[140px]">검토 메모</th><th class="px-3 py-2.5 text-center">조치 / 조회</th></tr>`;
    const rows = sortRows(listCheck);
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="px-4 py-10 text-center text-slate-400">표시할 확인 필요 내역이 없습니다.</td></tr>';
    } else {
      const typeMeta: Record<string, { label: string; cls: string }> = {
        ONLY_A: { label: '내부만 존재', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
        ONLY_B: { label: '외부만 존재', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
        CAT_MISMATCH: { label: '비목 불일치', cls: 'bg-orange-50 text-orange-800 border-orange-200' },
        CREDIT_A: { label: '미연결 수입(대변)', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
        RETURN_B: { label: '외부 반납(미연결)', cls: 'bg-rose-50 text-rose-700 border-rose-200' }
      };
      tbody.innerHTML = rows.map((item) => {
        const chk = isChecked(item.key);
        const memoVal = getMemo(item.key);
        const tm = typeMeta[item.type] || { label: item.type, cls: 'bg-slate-100 text-slate-700 border-slate-200' };
        const voucherHtml = renderVoucherCopyBtn(item.voucher);
        const dupBadge = (item.duplicateCount || 0) >= 2
          ? `<div class="mt-1"><span class="inline-flex items-center px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-extrabold whitespace-nowrap" title="동일 일자·비목·금액·적요가 ${item.duplicateCount}건 감지되었습니다. 이중 기표 여부를 확인하세요.">⚠ 중복 의심 (${item.duplicateCount}건)</span></div>`
          : '';
        const isExtRow = item.type === 'ONLY_B' || item.type === 'RETURN_B';
        const dateCellHtml = isExtRow
          ? `<div>${renderDateCopyBtn(item.dateB || item.date, '') || '-'}</div>${item.regDateB ? `<div class="mt-0.5">${renderDateCopyBtn(item.regDateB, '등록')}</div>` : ''}`
          : (item.type === 'CAT_MISMATCH'
            ? `<div>${escapeHtml(item.date || '-')}</div><div class="mt-0.5 flex flex-wrap gap-1">${renderDateCopyBtn(item.dateB || item.regDateB, '외부')}${item.regDateB && item.regDateB !== item.dateB ? renderDateCopyBtn(item.regDateB, '등록') : ''}</div>`
            : `<div>${escapeHtml(item.date || '-')}</div>`);
        const catHtml = item.type === 'CAT_MISMATCH'
          ? `<div class="font-bold text-slate-900">내부: ${escapeHtml(item.catA)}</div><div class="text-[11px] text-orange-700 font-semibold">외부: ${escapeHtml(item.catB)}</div>`
          : item.catA ? `<div class="font-bold text-slate-900">${escapeHtml(item.catA)}</div>${item.catB ? `<div class="text-[11px] text-slate-400">외부: ${escapeHtml(item.catB)}</div>` : ''}` : `<div class="font-bold text-emerald-800">${escapeHtml(item.catB)}</div>`;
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
          btns.push(`<button type="button" data-action="lookup-ext" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-semibold">외부 조회</button>`);
        } else if (item.type === 'ONLY_B') {
          btns.push(`<button type="button" data-action="manual-match" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold">수동 매칭</button>`);
          btns.push(`<button type="button" data-action="lookup-int" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-semibold">내부 조회</button>`);
        } else if (item.type === 'CREDIT_A') {
          const sameCnt = res.sameAmtCountMap.get(Math.abs(item.amt)) || 0;
          if (sameCnt > 0) btns.push(`<button type="button" data-action="lookup-same" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] font-semibold">동일금액 ${sameCnt}건</button>`);
          btns.push(`<button type="button" data-action="lookup-ext" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-[11px] font-semibold">외부내역 조회</button>`);
          if (res.checkList.some((x) => x.type === 'RETURN_B')) btns.push(`<button type="button" data-action="manual-match" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-semibold">반납 매칭</button>`);
        } else if (item.type === 'RETURN_B') {
          btns.push(`<button type="button" data-action="manual-match" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-[11px] font-semibold">대변 매칭</button>`);
          btns.push(`<button type="button" data-action="lookup-same" data-key="${escapeHtml(item.key)}" class="px-2 py-1 rounded bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-semibold">동일금액 조회</button>`);
        }
        const restoreBadgeHtml = item.restoreAmt > 0 ? `<div class="mt-0.5"><span class="inline-flex items-center px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">복원 ${fmtWon(item.restoreAmt)}</span></div>` : '';
        return `<tr data-row-key="${escapeHtml(item.key)}" class="${chk ? 'row-checked' : 'hover:bg-slate-50'}"><td class="px-3 py-2 text-center"><input type="checkbox" data-review-check="${escapeHtml(item.key)}" ${chk ? 'checked' : ''} class="rounded border-slate-300 text-blue-600 cursor-pointer" /></td><td class="px-3 py-2 whitespace-nowrap"><span class="px-2 py-0.5 rounded-md border text-[11px] font-bold ${tm.cls}">${tm.label}</span>${dupBadge}</td><td class="px-3 py-2 whitespace-nowrap tabular-nums text-slate-700">${dateCellHtml}</td><td class="px-3 py-2 whitespace-nowrap">${catHtml}</td><td class="px-3 py-2">${descHtml}</td><td class="px-3 py-2 text-right whitespace-nowrap tabular-nums font-bold ${item.amt < 0 ? 'text-rose-600' : 'text-slate-900'}"><div>${fmtWon(item.amt)}</div>${restoreBadgeHtml}</td><td class="px-3 py-2"><input type="text" data-review-memo="${escapeHtml(item.key)}" value="${escapeHtml(memoVal)}" title="${escapeHtml(memoVal)}" placeholder="메모 입력..." class="w-full min-w-[130px] px-2 py-1 rounded border border-slate-200 bg-white text-[11px] text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500" /></td><td class="px-3 py-2 text-center whitespace-nowrap"><div class="inline-flex items-center gap-1">${btns.join('')}</div></td></tr>`;
      }).join('');
    }
  } else if (state.activeTab === 'MATCH') {
    thead.innerHTML = `<tr><th class="px-3 py-2.5 text-left">매칭 단계 / 확신도</th><th class="px-3 py-2.5 text-left sortable" data-sort="date">내부 / 외부 일자${sortArrow('date')}</th><th class="px-3 py-2.5 text-left sortable" data-sort="catA">세세세목 / 외부항목${sortArrow('catA')}</th><th class="px-3 py-2.5 text-left">내부 적요 / 외부 품목</th><th class="px-3 py-2.5 text-right sortable" data-sort="amt">금액${sortArrow('amt')}</th><th class="px-3 py-2.5 text-center">관리</th></tr>`;
    const rows = sortRows(listMatch);
    tbody.innerHTML = rows.length ? rows.map((m) => {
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
        ? `<span class="inline-flex items-center px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-extrabold whitespace-nowrap" title="동일 일자·비목·금액·적요가 ${m.duplicateCount}건 감지되었습니다.">⚠ 중복 의심 (${m.duplicateCount}건)</span>`
        : '';
      const subBadges = (confBadge || dupBadge) ? `<div class="mt-1 flex items-center gap-1 flex-wrap">${confBadge}${dupBadge}</div>` : '';
      const voucherHtml = renderVoucherCopyBtn(m.voucher);
      const extDateHtml = m.isInternalOffset
        ? `<div class="text-[11px] text-slate-400">${escapeHtml(m.dateB || '-')}</div>`
        : `<div class="mt-0.5 flex flex-wrap gap-1">${renderDateCopyBtn(m.dateB || m.regDateB, '')}${m.regDateB && m.regDateB !== m.dateB ? renderDateCopyBtn(m.regDateB, '등록') : ''}</div>`;
      const amtDiffHtml = !m.isInternalOffset && m.amt !== m.amtB ? `<div class="text-[11px] text-rose-600 font-semibold">외부 ${fmtWon(m.amtB)} (차액 ${fmtWon(m.amt - m.amtB)})</div>` : '';
      const restoreBadge = m.restoreAmtB > 0 ? `<div class="mt-0.5"><span class="inline-flex items-center px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">복원 ${fmtWon(m.restoreAmtB)}</span></div>` : '';
      return `<tr class="hover:bg-slate-50"><td class="px-3 py-2 whitespace-nowrap"><span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-semibold">${escapeHtml(m.stage)}</span>${subBadges}</td><td class="px-3 py-2 whitespace-nowrap tabular-nums text-slate-700"><div>${escapeHtml(m.date || '-')}${gapBadge}</div>${extDateHtml}</td><td class="px-3 py-2 whitespace-nowrap"><div class="font-bold text-slate-800">${escapeHtml(m.catA || '-')}</div><div class="text-[11px] text-slate-400">외부: ${escapeHtml(m.catB || '-')}</div></td><td class="px-3 py-2"><div title="${escapeHtml(m.descATitle || m.descA)}">${escapeHtml(m.descA)}${voucherHtml}</div><div class="text-[11px] text-slate-500 mt-0.5" title="${escapeHtml(m.descBTitle || m.descB)}">${escapeHtml(m.descB)}</div></td><td class="px-3 py-2 text-right whitespace-nowrap tabular-nums font-bold text-slate-900"><div>${fmtWon(m.amt)}</div>${amtDiffHtml}${restoreBadge}</td><td class="px-3 py-2 text-center whitespace-nowrap"><div class="inline-flex items-center gap-1"><button type="button" data-action="view-match-detail" data-match-key="${escapeHtml(m.key)}" class="px-2 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-semibold text-emerald-700">상세</button><button type="button" data-action="undo-match" data-key="${escapeHtml(m.key)}" class="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-600 text-[11px] font-semibold text-slate-600">해제</button></div></td></tr>`;
    }).join('') : '<tr><td colspan="6" class="px-4 py-10 text-center text-slate-400">표시할 일치 내역이 없습니다.</td></tr>';
  } else {
    thead.innerHTML = `<tr><th class="px-3 py-2.5 text-left sortable" data-sort="date">이체일자${sortArrow('date')}</th><th class="px-3 py-2.5 text-left">등록일자</th><th class="px-3 py-2.5 text-left sortable" data-sort="catB">외부 항목${sortArrow('catB')}</th><th class="px-3 py-2.5 text-left">적요 / 품목</th><th class="px-3 py-2.5 text-right sortable" data-sort="amt">집행금액${sortArrow('amt')}</th><th class="px-3 py-2.5 text-right">복원공급금액</th><th class="px-3 py-2.5 text-center">집행 반영 / 상태</th></tr>`;
    const rows = sortRows(listZero);
    tbody.innerHTML = rows.length ? rows.map((z) => {
      const reflectBadge = z.isExcluded ? '<span class="px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-bold">취소·0원(제외)</span>' : '<span class="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">부분복원(집행포함)</span>';
      return `<tr class="hover:bg-slate-50"><td class="px-3 py-2 whitespace-nowrap tabular-nums text-slate-700">${renderDateCopyBtn(z.date, '') || '-'}</td><td class="px-3 py-2 whitespace-nowrap tabular-nums text-slate-500">${renderDateCopyBtn(z.regDate, '등록') || '-'}</td><td class="px-3 py-2 whitespace-nowrap font-bold text-slate-800">${escapeHtml(z.catB)}</td><td class="px-3 py-2">${escapeHtml(z.desc)}</td><td class="px-3 py-2 text-right whitespace-nowrap tabular-nums font-bold text-slate-800">${fmtWon(z.amt)}</td><td class="px-3 py-2 text-right whitespace-nowrap tabular-nums font-bold ${z.restoreAmt > 0 ? 'text-rose-600' : 'text-slate-300'}">${fmtWon(z.restoreAmt)}</td><td class="px-3 py-2 text-center whitespace-nowrap"><div>${reflectBadge}</div>${z.status ? `<div class="text-[10px] text-slate-400 mt-0.5">${escapeHtml(z.status)}</div>` : ''}</td></tr>`;
    }).join('') : '<tr><td colspan="7" class="px-4 py-10 text-center text-slate-400">표시할 외부 0원·취소·복원 내역이 없습니다.</td></tr>';
  }
  if (preserveScroll) wrap.scrollTop = prevTop;
}
