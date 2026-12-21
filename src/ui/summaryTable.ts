import type { SummaryGroup } from '../types';
import { isChecked, state } from '../state/store';
import { fmtWon, normCat } from '../utils/format';
import { $, escapeHtml } from '../utils/dom';

let summaryRafId = 0;

export function updateKpiCards(): void {
  const res = state.result;
  if (!res) return;
  const t = res.totals;

  if ($('kpiInternalNet')) $('kpiInternalNet')!.textContent = fmtWon(t.netA);
  if ($('kpiInternalSub')) $('kpiInternalSub')!.textContent = `차변 ${fmtWon(t.debitA)} · 대변 ${fmtWon(t.creditA)}`;
  if ($('kpiExternalTotal')) $('kpiExternalTotal')!.textContent = fmtWon(t.extB);
  if ($('kpiExternalSub')) {
    const parts = [`유효 ${t.validExtCount}건`, `0원/취소 ${t.zeroExtCount}건`];
    if (t.returnExtCount > 0) parts.push(`반납 ${t.returnExtCount}건`);
    if (t.restoreExtCount > 0) parts.push(`복원 ${t.restoreExtCount}건`);
    $('kpiExternalSub')!.textContent = parts.join(' · ');
  }
  const diffEl = $('kpiDiffTotal');
  if (diffEl) {
    diffEl.textContent = fmtWon(t.diff);
    diffEl.className = `text-xl font-extrabold tabular-nums mt-1 ${t.diff !== 0 ? 'text-rose-600' : 'text-emerald-700'}`;
  }
  if ($('kpiDiffSub')) {
    const diffCatCnt = res.summaryGroups.filter((g) => g.diff !== 0).length;
    $('kpiDiffSub')!.textContent = t.diff === 0 ? '내부·외부 총액 완전 일치' : `차액 발생 비목 그룹 ${diffCatCnt}개`;
  }
  updateKpiCheckCount();
}

export function updateKpiCheckCount(): void {
  const res = state.result;
  if (!res) return;
  const total = res.checkList.length;
  const checked = res.checkList.filter((x) => isChecked(x.key)).length;
  if ($('kpiCheckCount')) $('kpiCheckCount')!.textContent = `${checked} / ${total}건`;
  if ($('kpiCheckSub')) {
    $('kpiCheckSub')!.textContent = total === 0
      ? '확인 필요 항목 없음 (100% 일치)'
      : `미확인 ${total - checked}건 · 자동/수동 일치 ${res.matchedList.length}건`;
  }
}

export function scheduleSummaryRender(): void {
  if (summaryRafId) return;
  summaryRafId = window.requestAnimationFrame(() => {
    summaryRafId = 0;
    renderSummaryTable();
  });
}

export function renderSummaryTable(): void {
  const res = state.result;
  const tbody = $('summaryTbody');
  const tfoot = $('summaryTfoot');
  if (!res || !tbody || !tfoot) return;

  const uncheckedByCatA = new Map<string, number>();
  const uncheckedByExtNorm = new Map<string, number>();
  res.checkList.forEach((item) => {
    if (isChecked(item.key)) return;
    if (item.catA) uncheckedByCatA.set(item.catA, (uncheckedByCatA.get(item.catA) || 0) + 1);
    if (!item.catA || item.type === 'CAT_MISMATCH') {
      const en = normCat(item.catB || item.groupKey);
      const mappedNormA = item.catA ? normCat(state.activeCatMap[item.catA] || item.catA) : '';
      if (en && en !== mappedNormA) uncheckedByExtNorm.set(en, (uncheckedByExtNorm.get(en) || 0) + 1);
    }
  });

  const getGroupUnchecked = (g: SummaryGroup): number =>
    g.rows.reduce((s, r) => s + (uncheckedByCatA.get(r.catA) || 0), 0) +
    (g.extNorm ? (uncheckedByExtNorm.get(g.extNorm) || 0) : 0);

  let groups = res.summaryGroups;
  if (state.diffCatsOnly) groups = groups.filter((g) => g.diff !== 0);
  if (state.uncheckedCatsOnly) groups = groups.filter((g) => getGroupUnchecked(g) > 0);

  if (!groups.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="px-4 py-8 text-center text-slate-400 text-xs">표시할 비목이 없습니다.</td></tr>';
  } else {
    const htmlRows: string[] = [];
    groups.forEach((g, gIdx) => {
      const isDiff = g.diff !== 0;
      const rowSpan = g.rows.length;
      const isWholeGroupSelected = state.filterCat === `GRP:${g.key}`;
      const groupSelected = isWholeGroupSelected || g.rows.some((r) => r.catA === state.filterCat);
      const groupUnchecked = getGroupUnchecked(g);

      g.rows.forEach((r, idx) => {
        const isSelected = isWholeGroupSelected || state.filterCat === r.catA;
        const rowUnchecked = r.isExternalOnly
          ? (g.extNorm ? (uncheckedByExtNorm.get(g.extNorm) || 0) : 0)
          : (uncheckedByCatA.get(r.catA) || 0);
        const groupTopBorder = gIdx > 0 && idx === 0 ? 'border-t-2 border-slate-200' : '';
        let rowBg = isDiff ? 'bg-rose-50/45' : 'bg-white';
        let leftBar = isDiff ? 'border-l-4 border-l-rose-500' : 'border-l-4 border-l-transparent';
        if (isSelected) {
          rowBg = isDiff ? 'bg-rose-100' : 'bg-blue-100';
          leftBar = isDiff ? 'border-l-4 border-l-red-600' : 'border-l-4 border-l-blue-600';
        }
        const netCellBg = isSelected ? (isDiff ? 'bg-rose-100' : 'bg-blue-100') : 'bg-blue-50/40';
        const extCatCellBg = groupSelected ? (isDiff ? 'bg-rose-100' : 'bg-blue-100') : (isDiff ? 'bg-rose-50' : 'bg-white');
        const extCellBg = groupSelected ? (isDiff ? 'bg-rose-100' : 'bg-blue-100') : (isDiff ? 'bg-rose-50' : 'bg-emerald-50/50');
        const diffCellBg = groupSelected ? (isDiff ? 'bg-rose-100' : 'bg-blue-100') : (isDiff ? 'bg-rose-50' : 'bg-slate-50/60');
        const statusCellBg = groupSelected ? (isDiff ? 'bg-rose-100' : 'bg-blue-100') : (isDiff ? 'bg-rose-50' : 'bg-white');
        const extAmtTextCls = g.extAmt === 0 ? (isDiff ? 'text-rose-600/80' : 'text-slate-400') : 'text-emerald-800';
        const statusBadge = isDiff
          ? '<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-rose-100 text-rose-700 border border-rose-300 whitespace-nowrap">차액 발생</span>'
          : '<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">일치</span>';
        const crossBadge = g.crossCount > 0
          ? `<div class="mt-1"><span class="inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold whitespace-nowrap">교차승인 ${g.crossCount}건</span></div>`
          : '';
        const uncheckedStatusBadge = groupUnchecked > 0
          ? `<div class="mt-1"><span class="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold whitespace-nowrap">미확인 ${groupUnchecked}건</span></div>`
          : '';
        const rowUncheckedTag = rowSpan > 1 && rowUnchecked > 0
          ? `<span class="ml-1.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold whitespace-nowrap">미확인 ${rowUnchecked}</span>`
          : '';
        const extLabelHtml = g.extCat
          ? `<span class="font-semibold text-slate-700">${escapeHtml(g.extCat)}</span>${rowSpan > 1 ? `<div class="text-[10px] text-slate-400 mt-0.5">세세세목 ${rowSpan}개 통합</div>` : ''}`
          : '<span class="text-amber-700 text-[11px] font-semibold">(외부 미연계)</span>';

        const grpAttr = rowSpan > 1 ? ` data-summary-group="${escapeHtml(g.key)}"` : '';
        let tr = `<tr data-summary-cat="${escapeHtml(r.catA)}" data-group-id="${gIdx}" class="cursor-pointer transition ${rowBg} ${groupTopBorder}">`;
        tr += `<td class="px-4 py-2.5 font-bold ${r.isExternalOnly ? 'text-slate-500 italic' : 'text-slate-900'} ${leftBar}">${escapeHtml(r.catA)}${rowUncheckedTag}</td>`;
        if (idx === 0) tr += `<td rowspan="${rowSpan}"${grpAttr} class="px-4 py-2.5 border-l border-slate-200 align-middle ${extCatCellBg}">${extLabelHtml}</td>`;
        tr += `<td class="px-4 py-2.5 text-right tabular-nums whitespace-nowrap border-l border-slate-200 ${r.debit === 0 ? 'text-slate-300' : 'text-slate-700'}">${fmtWon(r.debit)}</td>`;
        tr += `<td class="px-4 py-2.5 text-right tabular-nums whitespace-nowrap ${r.credit === 0 ? 'text-slate-300' : 'text-purple-700 font-semibold'}">${fmtWon(r.credit)}</td>`;
        tr += `<td class="px-4 py-2.5 text-right tabular-nums whitespace-nowrap font-extrabold border-l border-slate-200 ${netCellBg} ${r.netA === 0 ? 'text-slate-400' : 'text-slate-900'}">${fmtWon(r.netA)}</td>`;
        if (idx === 0) {
          tr += `<td rowspan="${rowSpan}"${grpAttr} class="px-4 py-2.5 text-right tabular-nums whitespace-nowrap font-extrabold border-l border-slate-200 align-middle ${extCellBg} ${extAmtTextCls}">${fmtWon(g.extAmt)}</td>`;
          tr += `<td rowspan="${rowSpan}"${grpAttr} class="px-4 py-2.5 text-right tabular-nums whitespace-nowrap font-extrabold border-l border-slate-200 align-middle ${diffCellBg} ${isDiff ? 'text-rose-700 text-[14px]' : 'text-slate-400'}">${fmtWon(g.diff)}</td>`;
          tr += `<td rowspan="${rowSpan}"${grpAttr} class="px-4 py-2.5 text-center border-l border-slate-200 align-middle ${statusCellBg}">${statusBadge}${uncheckedStatusBadge}${crossBadge}</td>`;
        }
        tr += '</tr>';
        htmlRows.push(tr);
      });
    });
    tbody.innerHTML = htmlRows.join('');
  }

  const t = res.totals;
  const rowCount = res.summaryGroups.reduce((s, g) => s + g.rows.length, 0);
  const shownCount = groups.reduce((s, g) => s + g.rows.length, 0);
  const filtered = state.diffCatsOnly || state.uncheckedCatsOnly;
  const footerLabel = filtered ? `총합계 (전체 ${rowCount}개 기준 · 현재 ${shownCount}개 표시)` : `총합계 (전체 ${rowCount}개 항목)`;
  tfoot.innerHTML = `<tr id="summaryTotalRow" class="bg-slate-800 hover:bg-slate-700 text-white font-extrabold cursor-pointer transition"><td colspan="2" class="px-4 py-3">${footerLabel}</td><td class="px-4 py-3 text-right tabular-nums whitespace-nowrap border-l border-slate-700">${fmtWon(t.debitA)}</td><td class="px-4 py-3 text-right tabular-nums whitespace-nowrap text-purple-200">${fmtWon(t.creditA)}</td><td class="px-4 py-3 text-right tabular-nums whitespace-nowrap border-l border-slate-700 text-blue-200">${fmtWon(t.netA)}</td><td class="px-4 py-3 text-right tabular-nums whitespace-nowrap border-l border-slate-700 text-emerald-200">${fmtWon(t.extB)}</td><td class="px-4 py-3 text-right tabular-nums whitespace-nowrap border-l border-slate-700 ${t.diff !== 0 ? 'text-rose-300' : 'text-slate-300'}">${fmtWon(t.diff)}</td><td class="px-4 py-3 text-center border-l border-slate-700">${t.diff === 0 ? '전체 일치' : '차액 존재'}</td></tr>`;
}
