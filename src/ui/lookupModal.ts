import type { CheckItem, ExternalItem, InternalItem, LookupMode } from '../types';
import { state } from '../state/store';
import { diffDays, extractPersonNames, fmtWon, getMinDateGap, hasConflictingNames, normCat } from '../utils/format';
import { $, escapeHtml, renderDateCopyBtn, renderVoucherCopyBtn } from '../utils/dom';
import { matchesSearch } from './detailTable';
import { findMatchForItemKey } from './matchDetailModal';

export function openLookupModal(item: CheckItem, mode: LookupMode): void {
  const linkedNorms = new Set<string>();
  if (mode === 'EXT') {
    const m = normCat(item.catB || (item.catA ? state.activeCatMap[item.catA] : ''));
    if (m) linkedNorms.add(m);
  } else if (mode === 'INT') {
    const bn = normCat(item.catB || '');
    state.catsA.forEach((cA) => { if (normCat(state.activeCatMap[cA] || '') === bn) linkedNorms.add(normCat(cA)); });
  }
  state.lookupCtx = {
    item, mode, days30: true, catFilter: 'ALL', linkedOnly: false,
    unmatchedOnly: false, searchQuery: '', sortCol: '', sortDir: 'asc', linkedNorms
  };

  const titles: Record<LookupMode, string> = {
    EXT: '외부내역 및 복원금액 조회',
    INT: '내부 원장 전체 조회',
    SAME: '내부 동일금액 지출 조회'
  };
  if ($('lookupModalTitle')) $('lookupModalTitle')!.textContent = titles[mode];
  const baseCopy = item.voucher
    ? renderVoucherCopyBtn(item.voucher)
    : (item.type === 'ONLY_B' || item.type === 'RETURN_B'
      ? renderDateCopyBtn(item.dateB || item.date, '') + (item.regDateB ? ' ' + renderDateCopyBtn(item.regDateB, '등록') : '')
      : '');
  if ($('lookupModalSub')) {
    $('lookupModalSub')!.innerHTML = `<span>기준: [${escapeHtml(item.catA || item.catB)}] ${escapeHtml(item.date || '-')} · ${escapeHtml(item.desc)} · <b>${fmtWon(item.amt)}</b></span>${baseCopy}`;
  }
  const searchEl = $('lookupSearchInput') as HTMLInputElement | null;
  const linkedEl = $('lookupLinkedOnly') as HTMLInputElement | null;
  const unmEl = $('lookupUnmatchedOnly') as HTMLInputElement | null;
  const daysEl = $('lookupDays30Check') as HTMLInputElement | null;
  if (searchEl) searchEl.value = '';
  if (linkedEl) linkedEl.checked = false;
  if (unmEl) unmEl.checked = false;

  if (!getLookupRows(true).length) state.lookupCtx.days30 = false;
  if (daysEl) daysEl.checked = state.lookupCtx.days30;
  renderLookupModal();
  $('lookupModal')?.classList.remove('hidden');
}

function getLookupRows(days30: boolean): Array<ExternalItem | InternalItem> {
  const ctx = state.lookupCtx;
  if (!ctx || !state.result) return [];
  const base = ctx.item;
  const targetAmt = Math.abs(base.amt);
  const q = (ctx.searchQuery || '').trim().toLowerCase();

  if (ctx.mode === 'EXT') {
    const uniq = Array.from(new Map([...state.result.listB, ...state.result.returnsB, ...state.result.zeroListB].map((x) => [x.key, x])).values());
    return uniq.filter((x) => {
      if (days30 && getMinDateGap(base, x) > 30) return false;
      if (ctx.linkedOnly && !ctx.linkedNorms.has(normCat(x.catB))) return false;
      if (ctx.catFilter !== 'ALL' && x.catB !== ctx.catFilter) return false;
      if (ctx.unmatchedOnly && (x.matched || x.isExcluded)) return false;
      if (q && !matchesSearch(x, q)) return false;
      return true;
    }).sort((a, b) => {
      if (ctx.sortCol) {
        const dir = ctx.sortDir === 'asc' ? 1 : -1;
        if (ctx.sortCol === 'amt') return (a.amt - b.amt) * dir;
        if (ctx.sortCol === 'restore') return ((a.restoreAmt || 0) - (b.restoreAmt || 0)) * dir;
        if (ctx.sortCol === 'date') return String(a.date || a.regDate || '').localeCompare(String(b.date || b.regDate || '')) * dir;
        if (ctx.sortCol === 'cat') return String(a.catB || '').localeCompare(String(b.catB || ''), 'ko') * dir;
      }
      const rA = a.restoreAmt === targetAmt ? 0 : (a.restoreAmt > 0 ? 1 : 2);
      const rB = b.restoreAmt === targetAmt ? 0 : (b.restoreAmt > 0 ? 1 : 2);
      if (rA !== rB) return rA - rB;
      const lA = ctx.linkedNorms.has(normCat(a.catB)) ? 0 : 1;
      const lB = ctx.linkedNorms.has(normCat(b.catB)) ? 0 : 1;
      if (lA !== lB) return lA - lB;
      const nA = !hasConflictingNames(base, a) && extractPersonNames(base.desc).some((n) => String(a.desc || '').includes(n)) ? 0 : 1;
      const nB = !hasConflictingNames(base, b) && extractPersonNames(base.desc).some((n) => String(b.desc || '').includes(n)) ? 0 : 1;
      if (nA !== nB) return nA - nB;
      const dAmt = Math.abs(Math.abs(a.amt) - targetAmt) - Math.abs(Math.abs(b.amt) - targetAmt);
      return dAmt !== 0 ? dAmt : getMinDateGap(base, a) - getMinDateGap(base, b);
    });
  }

  const src = state.result.debitsA.filter((d) => {
    if (ctx.mode === 'SAME' && (d.amt !== targetAmt || d.key === base.keyA)) return false;
    if (days30 && diffDays(d.date, base.date) > 30) return false;
    if (ctx.mode === 'INT' && ctx.linkedOnly && !ctx.linkedNorms.has(normCat(d.catA))) return false;
    if (ctx.mode === 'INT' && ctx.catFilter !== 'ALL' && d.catA !== ctx.catFilter) return false;
    if (ctx.unmatchedOnly && d.matched) return false;
    if (q && !matchesSearch(d, q)) return false;
    return true;
  });
  return src.sort((a, b) => {
    if (ctx.sortCol) {
      const dir = ctx.sortDir === 'asc' ? 1 : -1;
      if (ctx.sortCol === 'amt') return (a.amt - b.amt) * dir;
      if (ctx.sortCol === 'date') return String(a.date || '').localeCompare(String(b.date || '')) * dir;
      if (ctx.sortCol === 'cat') return String(a.catA || '').localeCompare(String(b.catA || ''), 'ko') * dir;
    }
    const lA = ctx.linkedNorms.has(normCat(a.catA)) ? 0 : 1;
    const lB = ctx.linkedNorms.has(normCat(b.catA)) ? 0 : 1;
    if (lA !== lB) return lA - lB;
    const dAmt = Math.abs(a.amt - targetAmt) - Math.abs(b.amt - targetAmt);
    return dAmt !== 0 ? dAmt : diffDays(a.date, base.date) - diffDays(b.date, base.date);
  });
}

export function renderLookupModal(): void {
  const ctx = state.lookupCtx;
  if (!ctx || !state.result) return;
  const daysEl = $('lookupDays30Check') as HTMLInputElement | null;
  if (daysEl) daysEl.checked = ctx.days30;
  const showCatControls = ctx.mode === 'EXT' || ctx.mode === 'INT';
  $('lookupCatFilter')?.classList.toggle('hidden', !showCatControls);
  $('lookupLinkedWrap')?.classList.toggle('hidden', !showCatControls || ctx.linkedNorms.size === 0);

  if (showCatControls) {
    const cntMap = new Map<string, number>();
    let totalPool = 0;
    let linkedCnt = 0;
    if (ctx.mode === 'EXT') {
      const pool = Array.from(new Map([...state.result.listB, ...state.result.returnsB, ...state.result.zeroListB].map((x) => [x.key, x])).values());
      totalPool = pool.length;
      pool.forEach((x) => {
        cntMap.set(x.catB, (cntMap.get(x.catB) || 0) + 1);
        if (ctx.linkedNorms.has(normCat(x.catB))) linkedCnt++;
      });
    } else {
      totalPool = state.result.debitsA.length;
      state.result.debitsA.forEach((x) => {
        cntMap.set(x.catA, (cntMap.get(x.catA) || 0) + 1);
        if (ctx.linkedNorms.has(normCat(x.catA))) linkedCnt++;
      });
    }
    if ($('lookupLinkedText')) $('lookupLinkedText')!.textContent = `연결 비목만 (${linkedCnt}건)`;
    const cats = Array.from(cntMap.keys()).sort((a, b) => {
      const la = ctx.linkedNorms.has(normCat(a)) ? 0 : 1;
      const lb = ctx.linkedNorms.has(normCat(b)) ? 0 : 1;
      return la !== lb ? la - lb : a.localeCompare(b, 'ko');
    });
    const catSel = $('lookupCatFilter') as HTMLSelectElement | null;
    if (catSel) {
      catSel.innerHTML = [`<option value="ALL">전체 ${ctx.mode === 'EXT' ? '외부 항목' : '세세세목'} (${totalPool}건)</option>`]
        .concat(cats.map((k) => `<option value="${escapeHtml(k)}" ${ctx.catFilter === k ? 'selected' : ''}>${ctx.linkedNorms.has(normCat(k)) ? '★연결 · ' : ''}${escapeHtml(k)} (${cntMap.get(k)}건)</option>`))
        .join('');
    }
  }

  const rows = getLookupRows(ctx.days30);
  const thead = $('lookupThead');
  const tbody = $('lookupTbody');
  if (!thead || !tbody) return;
  const arrow = (col: string) => ctx.sortCol === col ? (ctx.sortDir === 'asc' ? ' ▲' : ' ▼') : '';
  const emptyHint = ctx.days30 ? '조건에 맞는 내역이 없습니다. (상단 ±30일 이내 체크를 해제해 전체 기간을 조회해 보세요)' : '조건에 맞는 내역이 없습니다.';

  if (ctx.mode === 'EXT') {
    const extRows = rows as ExternalItem[];
    thead.innerHTML = `<tr><th class="px-3 py-2 text-left sortable" data-lk-sort="date">이체 / 등록일자${arrow('date')}</th><th class="px-3 py-2 text-left sortable" data-lk-sort="cat">외부 항목${arrow('cat')}</th><th class="px-3 py-2 text-left">적요/품목</th><th class="px-3 py-2 text-right sortable" data-lk-sort="amt">집행금액${arrow('amt')}</th><th class="px-3 py-2 text-right sortable" data-lk-sort="restore">복원공급금액${arrow('restore')}</th><th class="px-3 py-2 text-center">매칭 / 상태</th><th class="px-3 py-2 text-center">조치</th></tr>`;
    tbody.innerHTML = extRows.length ? extRows.map((r) => {
      const linkedTag = ctx.linkedNorms.has(normCat(r.catB)) ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">연결</span>' : '';
      const mObj = r.matched ? findMatchForItemKey(r.key, 'B') : null;
      const matchBadge = r.isExcluded
        ? '<span class="px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-bold">취소·0원</span>'
        : (r.matched ? '<span class="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">매칭됨</span>' : '<span class="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">미매칭</span>');
      const actBtns: string[] = [];
      if (!r.matched && !r.isExcluded && (ctx.item.type === 'ONLY_A' || ctx.item.type === 'CAT_MISMATCH')) {
        actBtns.push(`<button type="button" data-lookup-match="${escapeHtml(r.key)}" class="px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold">바로 매칭</button>`);
      } else if (mObj && mObj.stageCode === 'MANUAL' && !mObj.isReturnManual && mObj.manualIdx != null && (ctx.item.type === 'ONLY_A' || ctx.item.type === 'CAT_MISMATCH')) {
        actBtns.push(`<button type="button" data-lookup-append="${mObj.manualIdx}" class="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold">+ 추가</button>`);
        actBtns.push(`<button type="button" data-action="view-match-detail" data-match-key="${escapeHtml(mObj.key)}" class="px-2 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[10px] font-bold">상세</button>`);
      } else if (mObj) {
        actBtns.push(`<button type="button" data-action="view-match-detail" data-match-key="${escapeHtml(mObj.key)}" class="px-2 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[10px] font-bold">매칭 보기</button>`);
      }
      return `<tr class="${r.restoreAmt === Math.abs(ctx.item.amt) ? 'bg-rose-50/70' : 'hover:bg-slate-50'}"><td class="px-3 py-2 whitespace-nowrap tabular-nums"><div>${renderDateCopyBtn(r.date, '') || '-'}</div>${r.regDate ? `<div class="mt-0.5">${renderDateCopyBtn(r.regDate, '등록')}</div>` : ''}</td><td class="px-3 py-2 whitespace-nowrap font-bold">${escapeHtml(r.catB)}${linkedTag}</td><td class="px-3 py-2">${escapeHtml(r.desc)}</td><td class="px-3 py-2 text-right whitespace-nowrap tabular-nums font-bold">${fmtWon(r.amt)}</td><td class="px-3 py-2 text-right whitespace-nowrap tabular-nums font-extrabold ${r.restoreAmt > 0 ? 'text-rose-600' : 'text-slate-300'}">${fmtWon(r.restoreAmt)}</td><td class="px-3 py-2 text-center whitespace-nowrap"><div>${matchBadge}</div>${r.status ? `<div class="text-[10px] text-slate-400 mt-0.5">${escapeHtml(r.status)}</div>` : ''}</td><td class="px-3 py-2 text-center whitespace-nowrap"><div class="inline-flex items-center gap-1">${actBtns.length ? actBtns.join('') : '-'}</div></td></tr>`;
    }).join('') : `<tr><td colspan="7" class="px-3 py-8 text-center text-slate-400">${emptyHint}</td></tr>`;
  } else {
    const intRows = rows as InternalItem[];
    thead.innerHTML = `<tr><th class="px-3 py-2 text-left sortable" data-lk-sort="date">발의일자${arrow('date')}</th><th class="px-3 py-2 text-left sortable" data-lk-sort="cat">세세세목${arrow('cat')}</th><th class="px-3 py-2 text-left">적요</th><th class="px-3 py-2 text-right sortable" data-lk-sort="amt">차변금액${arrow('amt')}</th><th class="px-3 py-2 text-center">매칭 상태</th><th class="px-3 py-2 text-center">조치</th></tr>`;
    tbody.innerHTML = intRows.length ? intRows.map((r) => {
      const linkedTag = ctx.mode === 'INT' && ctx.linkedNorms.has(normCat(r.catA)) ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">연결</span>' : '';
      const mObj = r.matched ? findMatchForItemKey(r.key, 'A') : null;
      const matchBadge = r.matched ? '<span class="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">매칭됨</span>' : '<span class="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">미매칭</span>';
      const actBtns: string[] = [];
      if (!r.matched && ctx.mode === 'INT' && ctx.item.type === 'ONLY_B') {
        actBtns.push(`<button type="button" data-lookup-match-a="${escapeHtml(r.key)}" class="px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold">바로 매칭</button>`);
      } else if (mObj && mObj.stageCode === 'MANUAL' && !mObj.isReturnManual && mObj.manualIdx != null && ctx.mode === 'INT' && ctx.item.type === 'ONLY_B') {
        actBtns.push(`<button type="button" data-lookup-append="${mObj.manualIdx}" class="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold">+ 추가</button>`);
        actBtns.push(`<button type="button" data-action="view-match-detail" data-match-key="${escapeHtml(mObj.key)}" class="px-2 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[10px] font-bold">상세</button>`);
      } else if (mObj) {
        actBtns.push(`<button type="button" data-action="view-match-detail" data-match-key="${escapeHtml(mObj.key)}" class="px-2 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[10px] font-bold">매칭 보기</button>`);
      }
      return `<tr class="hover:bg-slate-50"><td class="px-3 py-2 whitespace-nowrap tabular-nums">${escapeHtml(r.date || '-')}</td><td class="px-3 py-2 whitespace-nowrap font-bold">${escapeHtml(r.catA)}${linkedTag}</td><td class="px-3 py-2">${escapeHtml(r.desc)}${renderVoucherCopyBtn(r.voucher)}</td><td class="px-3 py-2 text-right whitespace-nowrap tabular-nums font-bold">${fmtWon(r.amt)}</td><td class="px-3 py-2 text-center whitespace-nowrap">${matchBadge}</td><td class="px-3 py-2 text-center whitespace-nowrap"><div class="inline-flex items-center gap-1">${actBtns.length ? actBtns.join('') : '-'}</div></td></tr>`;
    }).join('') : `<tr><td colspan="6" class="px-3 py-8 text-center text-slate-400">${emptyHint}</td></tr>`;
  }
}
