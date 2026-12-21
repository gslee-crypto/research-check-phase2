import type { CheckItem, ExternalItem, InternalItem, LookupMode } from '../types';
import { createManualPair, saveWorkTemp, state } from '../state/store';
import { diffDays, extractPersonNames, fmtWon, getMinDateGap, hasConflictingNames, normCat } from '../utils/format';
import { compareDateStr, compareKorean, sortArrow, toggleSort, type SortDir } from '../utils/sort';
import { $, escapeHtml, renderDateCopyBtn, renderVoucherCopyBtn, showToast } from '../utils/dom';
import { matchesSearch } from './detailTable';
import { findMatchForItemKey } from './matchDetailModal';
import { appendToManualMatch } from './manualMatchModal';
import { openConfirm } from './confirmModal';
import {
  bindEnterSearch,
  bindMutualExclusiveCatFilter,
  buildLinkedNorms,
  renderBaseItemBanner,
  renderCatFilterOptions
} from './modalUtils';

interface LookupCtx {
  item: CheckItem;
  mode: LookupMode;
  days30: boolean;
  catFilter: string;
  linkedOnly: boolean;
  unmatchedOnly: boolean;
  searchQuery: string;
  sortCol: string;
  sortDir: SortDir;
  linkedNorms: Set<string>;
  highlightKey: string;
}

let ctx: LookupCtx | null = null;

export function clearLookupCtx(): void {
  ctx = null;
}

export function isLookupModalOpen(): boolean {
  const modal = $('lookupModal');
  return Boolean(modal && !modal.classList.contains('hidden'));
}

export function openLookupModal(item: CheckItem, mode: LookupMode, highlightKey = ''): void {
  const linkedNorms = mode === 'SAME' ? new Set<string>() : buildLinkedNorms(item, mode === 'EXT');
  ctx = {
    item,
    mode,
    days30: !highlightKey,
    catFilter: 'ALL',
    linkedOnly: false,
    unmatchedOnly: false,
    searchQuery: '',
    sortCol: '',
    sortDir: 'asc',
    linkedNorms,
    highlightKey
  };

  const titles: Record<LookupMode, string> = {
    EXT: '외부내역 및 복원금액 조회',
    INT: '내부 원장 전체 조회',
    SAME: '내부 동일금액 지출 조회'
  };
  if ($('lookupModalTitle')) $('lookupModalTitle')!.textContent = titles[mode];
  if ($('lookupModalSub')) $('lookupModalSub')!.innerHTML = renderBaseItemBanner(item);
  if ($('lookupSearchInput')) ($('lookupSearchInput') as HTMLInputElement).value = '';
  if ($('lookupLinkedOnly')) ($('lookupLinkedOnly') as HTMLInputElement).checked = false;
  if ($('lookupUnmatchedOnly')) ($('lookupUnmatchedOnly') as HTMLInputElement).checked = false;

  if (!highlightKey && !getLookupRows(true).length) ctx.days30 = false;
  if ($('lookupDays30Check')) ($('lookupDays30Check') as HTMLInputElement).checked = ctx.days30;

  renderLookupModal();
  $('lookupModal')?.classList.remove('hidden');
}

function getInternalPool(c: LookupCtx): InternalItem[] {
  const res = state.result;
  if (!res) return [];
  const needCredits = c.mode === 'INT' && (c.highlightKey.startsWith('A_C_') || c.item.type === 'ONLY_A');
  return needCredits ? [...res.debitsA, ...res.creditsA] : res.debitsA;
}

function getLookupRows(days30: boolean): Array<ExternalItem | InternalItem> {
  if (!ctx || !state.result) return [];
  const c = ctx;
  const base = c.item;
  const targetAmt = Math.abs(base.amt);
  const q = c.searchQuery.trim().toLowerCase();

  if (c.mode === 'EXT') {
    const uniq = Array.from(state.result.index.itemBByKey.values());
    return uniq.filter((x) => {
      if (days30 && getMinDateGap(base, x) > 30) return false;
      if (c.linkedOnly && !c.linkedNorms.has(normCat(x.catB))) return false;
      if (c.catFilter !== 'ALL' && x.catB !== c.catFilter) return false;
      if (c.unmatchedOnly && (x.matched || x.isExcluded)) return false;
      return !q || matchesSearch(x, q);
    }).sort((a, b) => {
      if (c.highlightKey) {
        if (a.key === c.highlightKey) return -1;
        if (b.key === c.highlightKey) return 1;
      }
      if (c.sortCol) {
        const dir = c.sortDir === 'asc' ? 1 : -1;
        if (c.sortCol === 'amt') return (a.amt - b.amt) * dir;
        if (c.sortCol === 'restore') return ((a.restoreAmt || 0) - (b.restoreAmt || 0)) * dir;
        if (c.sortCol === 'date') return compareDateStr(a.date || a.regDate, b.date || b.regDate) * dir;
        if (c.sortCol === 'cat') return compareKorean(a.catB, b.catB) * dir;
      }
      const rA = a.restoreAmt === targetAmt ? 0 : (a.restoreAmt > 0 ? 1 : 2);
      const rB = b.restoreAmt === targetAmt ? 0 : (b.restoreAmt > 0 ? 1 : 2);
      if (rA !== rB) return rA - rB;
      const lA = c.linkedNorms.has(normCat(a.catB)) ? 0 : 1;
      const lB = c.linkedNorms.has(normCat(b.catB)) ? 0 : 1;
      if (lA !== lB) return lA - lB;
      const nA = !hasConflictingNames(base, a) && extractPersonNames(base.desc).some((n) => a.desc.includes(n)) ? 0 : 1;
      const nB = !hasConflictingNames(base, b) && extractPersonNames(base.desc).some((n) => b.desc.includes(n)) ? 0 : 1;
      if (nA !== nB) return nA - nB;
      const dAmt = Math.abs(Math.abs(a.amt) - targetAmt) - Math.abs(Math.abs(b.amt) - targetAmt);
      return dAmt !== 0 ? dAmt : getMinDateGap(base, a) - getMinDateGap(base, b);
    });
  }

  const src = getInternalPool(c).filter((d) => {
    if (c.mode === 'SAME' && (d.amt !== targetAmt || d.key === base.keyA)) return false;
    if (days30 && diffDays(d.date, base.date) > 30) return false;
    if (c.mode === 'INT' && c.linkedOnly && !c.linkedNorms.has(normCat(d.catA))) return false;
    if (c.mode === 'INT' && c.catFilter !== 'ALL' && d.catA !== c.catFilter) return false;
    if (c.unmatchedOnly && d.matched) return false;
    return !q || matchesSearch(d, q);
  });

  return src.sort((a, b) => {
    if (c.highlightKey) {
      if (a.key === c.highlightKey) return -1;
      if (b.key === c.highlightKey) return 1;
    }
    if (c.sortCol) {
      const dir = c.sortDir === 'asc' ? 1 : -1;
      if (c.sortCol === 'amt') return (a.amt - b.amt) * dir;
      if (c.sortCol === 'date') return compareDateStr(a.date, b.date) * dir;
      if (c.sortCol === 'cat') return compareKorean(a.catA, b.catA) * dir;
    }
    const lA = c.linkedNorms.has(normCat(a.catA)) ? 0 : 1;
    const lB = c.linkedNorms.has(normCat(b.catA)) ? 0 : 1;
    if (lA !== lB) return lA - lB;
    const dAmt = Math.abs(a.amt - targetAmt) - Math.abs(b.amt - targetAmt);
    return dAmt !== 0 ? dAmt : diffDays(a.date, base.date) - diffDays(b.date, base.date);
  });
}

function renderLookupExtRows(rows: ExternalItem[], c: LookupCtx, emptyHint: string): string {
  if (!rows.length) return `<tr><td colspan="7" class="px-3 py-8 text-center text-slate-400">${emptyHint}</td></tr>`;
  return rows.map((r) => {
    const isHit = c.highlightKey === r.key;
    const hitTag = isHit ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-extrabold">🎯 추론 대상</span>' : '';
    const linkedTag = c.linkedNorms.has(normCat(r.catB)) ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">연결</span>' : '';
    const mObj = r.matched ? findMatchForItemKey(r.key, 'B') : null;
    const matchBadge = r.isExcluded
      ? '<span class="px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-bold">취소·0원</span>'
      : (r.matched ? '<span class="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">매칭됨</span>' : '<span class="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">미매칭</span>');
    const actBtns: string[] = [];
    if (!r.matched && !r.isExcluded && (c.item.type === 'ONLY_A' || c.item.type === 'CAT_MISMATCH')) {
      actBtns.push(`<button type="button" data-lookup-match="${escapeHtml(r.key)}" class="px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold">바로 매칭</button>`);
    } else if (mObj && mObj.stageCode === 'MANUAL' && !mObj.isReturnManual && (c.item.type === 'ONLY_A' || c.item.type === 'CAT_MISMATCH')) {
      actBtns.push(`<button type="button" data-lookup-append="${escapeHtml(mObj.manualId || String(mObj.manualIdx ?? ''))}" class="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold">+ 추가</button>`);
      actBtns.push(`<button type="button" data-action="view-match-detail" data-match-key="${escapeHtml(mObj.key)}" class="px-2 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[10px] font-bold">상세</button>`);
    } else if (mObj) {
      actBtns.push(`<button type="button" data-action="view-match-detail" data-match-key="${escapeHtml(mObj.key)}" class="px-2 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[10px] font-bold">매칭 보기</button>`);
    }
    const rowCls = isHit ? 'bg-rose-50 ring-1 ring-inset ring-rose-300' : (r.restoreAmt === Math.abs(c.item.amt) ? 'bg-rose-50/70' : 'hover:bg-slate-50');
    return `<tr class="${rowCls}"><td class="px-3 py-2 whitespace-nowrap tabular-nums"><div>${renderDateCopyBtn(r.date, '') || '-'}</div>${r.regDate ? `<div class="mt-0.5">${renderDateCopyBtn(r.regDate, '등록')}</div>` : ''}</td><td class="px-3 py-2 whitespace-nowrap font-bold">${escapeHtml(r.catB)}${hitTag}${linkedTag}</td><td class="px-3 py-2">${escapeHtml(r.desc)}</td><td class="px-3 py-2 text-right whitespace-nowrap tabular-nums font-bold">${fmtWon(r.amt)}</td><td class="px-3 py-2 text-right whitespace-nowrap tabular-nums font-extrabold ${r.restoreAmt > 0 ? 'text-rose-600' : 'text-slate-300'}">${fmtWon(r.restoreAmt)}</td><td class="px-3 py-2 text-center whitespace-nowrap"><div>${matchBadge}</div>${r.status ? `<div class="text-[10px] text-slate-400 mt-0.5">${escapeHtml(r.status)}</div>` : ''}</td><td class="px-3 py-2 text-center whitespace-nowrap"><div class="inline-flex items-center gap-1">${actBtns.length ? actBtns.join('') : '-'}</div></td></tr>`;
  }).join('');
}

function renderLookupIntRows(rows: InternalItem[], c: LookupCtx, emptyHint: string): string {
  if (!rows.length) return `<tr><td colspan="6" class="px-3 py-8 text-center text-slate-400">${emptyHint}</td></tr>`;
  return rows.map((r) => {
    const isHit = c.highlightKey === r.key;
    const isCredit = r.key.startsWith('A_C_');
    const hitTag = isHit ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 border border-purple-300 text-[10px] font-extrabold">🎯 추론 대상</span>' : '';
    const creditTag = isCredit ? '<span class="mr-1 px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200 text-[10px] font-bold">대변</span>' : '';
    const linkedTag = c.mode === 'INT' && c.linkedNorms.has(normCat(r.catA)) ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">연결</span>' : '';
    const mObj = r.matched ? findMatchForItemKey(r.key, 'A') : null;
    const matchBadge = r.matched
      ? '<span class="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">매칭됨</span>'
      : '<span class="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">미매칭</span>';
    const actBtns: string[] = [];
    if (!r.matched && !isCredit && c.mode === 'INT' && c.item.type === 'ONLY_B') {
      actBtns.push(`<button type="button" data-lookup-match-a="${escapeHtml(r.key)}" class="px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold">바로 매칭</button>`);
    } else if (mObj && mObj.stageCode === 'MANUAL' && !mObj.isReturnManual && c.mode === 'INT' && c.item.type === 'ONLY_B') {
      actBtns.push(`<button type="button" data-lookup-append="${escapeHtml(mObj.manualId || String(mObj.manualIdx ?? ''))}" class="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold">+ 추가</button>`);
      actBtns.push(`<button type="button" data-action="view-match-detail" data-match-key="${escapeHtml(mObj.key)}" class="px-2 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[10px] font-bold">상세</button>`);
    } else if (mObj) {
      actBtns.push(`<button type="button" data-action="view-match-detail" data-match-key="${escapeHtml(mObj.key)}" class="px-2 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[10px] font-bold">매칭 보기</button>`);
    }
    const rowCls = isHit ? 'bg-purple-50/80 ring-1 ring-inset ring-purple-300' : 'hover:bg-slate-50';
    return `<tr class="${rowCls}"><td class="px-3 py-2 whitespace-nowrap tabular-nums">${escapeHtml(r.date || '-')}</td><td class="px-3 py-2 whitespace-nowrap font-bold">${creditTag}${escapeHtml(r.catA)}${hitTag}${linkedTag}</td><td class="px-3 py-2">${escapeHtml(r.desc)}${renderVoucherCopyBtn(r.voucher)}</td><td class="px-3 py-2 text-right whitespace-nowrap tabular-nums font-bold ${isCredit ? 'text-purple-700' : ''}">${isCredit ? '-' : ''}${fmtWon(r.amt)}</td><td class="px-3 py-2 text-center whitespace-nowrap">${matchBadge}</td><td class="px-3 py-2 text-center whitespace-nowrap"><div class="inline-flex items-center gap-1">${actBtns.length ? actBtns.join('') : '-'}</div></td></tr>`;
  }).join('');
}

export function renderLookupModal(): void {
  if (!ctx || !state.result) return;
  const c = ctx;
  if ($('lookupDays30Check')) ($('lookupDays30Check') as HTMLInputElement).checked = c.days30;
  const showCat = c.mode === 'EXT' || c.mode === 'INT';
  $('lookupCatFilter')?.classList.toggle('hidden', !showCat);
  $('lookupLinkedWrap')?.classList.toggle('hidden', !showCat || c.linkedNorms.size === 0);

  if (showCat) {
    const cntMap = new Map<string, number>();
    let totalPool = 0;
    let linkedCnt = 0;
    if (c.mode === 'EXT') {
      const pool = Array.from(state.result.index.itemBByKey.values());
      totalPool = pool.length;
      pool.forEach((x) => {
        cntMap.set(x.catB, (cntMap.get(x.catB) || 0) + 1);
        if (c.linkedNorms.has(normCat(x.catB))) linkedCnt++;
      });
    } else {
      const pool = getInternalPool(c);
      totalPool = pool.length;
      pool.forEach((x) => {
        cntMap.set(x.catA, (cntMap.get(x.catA) || 0) + 1);
        if (c.linkedNorms.has(normCat(x.catA))) linkedCnt++;
      });
    }
    if ($('lookupLinkedText')) $('lookupLinkedText')!.textContent = `연결 비목만 (${linkedCnt}건)`;
    renderCatFilterOptions(
      $('lookupCatFilter') as HTMLSelectElement | null,
      cntMap, totalPool, c.linkedNorms, c.catFilter, c.mode === 'EXT' ? '외부 항목' : '세세세목'
    );
  }

  const rows = getLookupRows(c.days30);
  const thead = $('lookupThead');
  const tbody = $('lookupTbody');
  if (!thead || !tbody) return;
  const arrow = (col: string) => sortArrow(c.sortCol, c.sortDir, col);
  const emptyHint = c.days30 ? '조건에 맞는 내역이 없습니다. (상단 ±30일 이내 체크를 해제해 전체 기간을 조회해 보세요)' : '조건에 맞는 내역이 없습니다.';

  if (c.mode === 'EXT') {
    thead.innerHTML = `<tr><th class="px-3 py-2 text-left sortable" data-lk-sort="date">이체 / 등록일자${arrow('date')}</th><th class="px-3 py-2 text-left sortable" data-lk-sort="cat">외부 항목${arrow('cat')}</th><th class="px-3 py-2 text-left">적요/품목</th><th class="px-3 py-2 text-right sortable" data-lk-sort="amt">집행금액${arrow('amt')}</th><th class="px-3 py-2 text-right sortable" data-lk-sort="restore">복원공급금액${arrow('restore')}</th><th class="px-3 py-2 text-center">매칭 / 상태</th><th class="px-3 py-2 text-center">조치</th></tr>`;
    tbody.innerHTML = renderLookupExtRows(rows as ExternalItem[], c, emptyHint);
  } else {
    thead.innerHTML = `<tr><th class="px-3 py-2 text-left sortable" data-lk-sort="date">발의일자${arrow('date')}</th><th class="px-3 py-2 text-left sortable" data-lk-sort="cat">세세세목${arrow('cat')}</th><th class="px-3 py-2 text-left">적요</th><th class="px-3 py-2 text-right sortable" data-lk-sort="amt">금액${arrow('amt')}</th><th class="px-3 py-2 text-center">매칭 상태</th><th class="px-3 py-2 text-center">조치</th></tr>`;
    tbody.innerHTML = renderLookupIntRows(rows as InternalItem[], c, emptyHint);
  }
}

export function bindLookupEvents(onRunComparison: () => void): void {
  bindEnterSearch('lookupSearchInput', (v) => {
    if (ctx) { ctx.searchQuery = v; renderLookupModal(); }
  });
  bindMutualExclusiveCatFilter('lookupCatFilter', 'lookupLinkedOnly', () => ctx, renderLookupModal);
  $('lookupDays30Check')?.addEventListener('change', (e) => {
    if (ctx) { ctx.days30 = (e.target as HTMLInputElement).checked; renderLookupModal(); }
  });
  $('lookupUnmatchedOnly')?.addEventListener('change', (e) => {
    if (ctx) { ctx.unmatchedOnly = (e.target as HTMLInputElement).checked; renderLookupModal(); }
  });
  $('lookupThead')?.addEventListener('click', (e) => {
    const th = (e.target as HTMLElement).closest<HTMLElement>('[data-lk-sort]');
    if (!th?.dataset.lkSort || !ctx) return;
    toggleSort(ctx, th.dataset.lkSort);
    renderLookupModal();
  });
  $('lookupTbody')?.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const mb = t.closest<HTMLElement>('[data-lookup-match]');
    if (mb?.dataset.lookupMatch && ctx?.item.keyA && state.result) {
      const kA = ctx.item.keyA;
      const kB = mb.dataset.lookupMatch;
      const targetB = state.result.index.itemBByKey.get(kB);
      const doApply = () => {
        state.work.manualPairs.push(createManualPair([kA], [kB], 'NORMAL'));
        saveWorkTemp(); $('lookupModal')?.classList.add('hidden'); onRunComparison();
        showToast('외부 내역과 바로 매칭되었습니다.', 'success');
      };
      const diff = targetB ? Math.abs(ctx.item.amt) - Math.abs(targetB.amt) : 0;
      if (diff !== 0) openConfirm('차액 확인', `기준 금액과 선택한 외부 내역 사이에 ${fmtWon(diff)} 차액이 있습니다.\n그래도 바로 매칭할까요?`, '그대로 매칭', doApply);
      else doApply();
      return;
    }
    const ma = t.closest<HTMLElement>('[data-lookup-match-a]');
    if (ma?.dataset.lookupMatchA && ctx?.item.keyB && state.result) {
      const kA = ma.dataset.lookupMatchA;
      const kB = ctx.item.keyB;
      const targetA = state.result.index.itemAByKey.get(kA);
      const doApply = () => {
        state.work.manualPairs.push(createManualPair([kA], [kB], 'NORMAL'));
        saveWorkTemp(); $('lookupModal')?.classList.add('hidden'); onRunComparison();
        showToast('내부 내역과 바로 매칭되었습니다.', 'success');
      };
      const diff = targetA ? Math.abs(ctx.item.amt) - Math.abs(targetA.amt) : 0;
      if (diff !== 0) openConfirm('차액 확인', `기준 금액과 선택한 내부 내역 사이에 ${fmtWon(diff)} 차액이 있습니다.\n그래도 바로 매칭할까요?`, '그대로 매칭', doApply);
      else doApply();
      return;
    }
    const ap = t.closest<HTMLElement>('[data-lookup-append]');
    if (ap?.dataset.lookupAppend && ctx) appendToManualMatch(ap.dataset.lookupAppend, ctx.item, onRunComparison);
  });
}
