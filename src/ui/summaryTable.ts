import type { SummaryGroup } from '../types';
import {
  applyWorkSnapshot,
  buildWorkSnapshot,
  clearWorkRecords,
  getMemo,
  isChecked,
  saveWorkTemp,
  setReview,
  state
} from '../state/store';
import { copyDiffSummary, downloadExcel } from '../core/exporter';
import { fmtWon, normCat } from '../utils/format';
import { $, escapeHtml, showToast, triggerDownload } from '../utils/dom';
import { openConfirm } from './confirmModal';
import { renderCatMapList, renderPresetUI, updateUnmappedBadge } from './uploadView';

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

function computeUncheckedCounts(): { byCatA: Map<string, number>; byExtNorm: Map<string, number> } {
  const byCatA = new Map<string, number>();
  const byExtNorm = new Map<string, number>();
  const res = state.result;
  if (!res) return { byCatA, byExtNorm };

  for (const item of res.checkList) {
    if (isChecked(item.key)) continue;
    if (item.catA) byCatA.set(item.catA, (byCatA.get(item.catA) || 0) + 1);
    if (!item.catA || item.type === 'CAT_MISMATCH') {
      const en = normCat(item.catB || item.groupKey);
      const mappedNormA = item.catA ? normCat(state.session.activeCatMap[item.catA] || item.catA) : '';
      if (en && en !== mappedNormA) byExtNorm.set(en, (byExtNorm.get(en) || 0) + 1);
    }
  }
  return { byCatA, byExtNorm };
}

function renderSummaryGroupRows(
  g: SummaryGroup,
  gIdx: number,
  byCatA: Map<string, number>,
  byExtNorm: Map<string, number>,
  groupUnchecked: number
): string {
  const isDiff = g.diff !== 0;
  const rowSpan = g.rows.length;
  const filterCat = state.view.filterCat;
  const isWholeGroupSelected = filterCat === `GRP:${g.key}`;
  const groupSelected = isWholeGroupSelected || g.rows.some((r) => r.catA === filterCat);

  const extCatCellBg = groupSelected ? (isDiff ? 'bg-rose-100' : 'bg-blue-100') : (isDiff ? 'bg-rose-50' : 'bg-white');
  const extCellBg = groupSelected ? (isDiff ? 'bg-rose-100' : 'bg-blue-100') : (isDiff ? 'bg-rose-50' : 'bg-emerald-50/50');
  const diffCellBg = groupSelected ? (isDiff ? 'bg-rose-100' : 'bg-blue-100') : (isDiff ? 'bg-rose-50' : 'bg-slate-50/60');
  const statusCellBg = groupSelected ? (isDiff ? 'bg-rose-100' : 'bg-blue-100') : (isDiff ? 'bg-rose-50' : 'bg-white');
  const extAmtTextCls = g.extAmt === 0 ? (isDiff ? 'text-rose-600/80' : 'text-slate-400') : 'text-emerald-800';
  const statusBadge = isDiff
    ? '<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-rose-100 text-rose-700 border border-rose-300 whitespace-nowrap">차액 발생</span>'
    : '<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">일치</span>';
  const crossBadge = g.crossCount > 0 ? `<div class="mt-1"><span class="inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold whitespace-nowrap">교차승인 ${g.crossCount}건</span></div>` : '';
  const uncheckedStatusBadge = groupUnchecked > 0 ? `<div class="mt-1"><span class="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold whitespace-nowrap">미확인 ${groupUnchecked}건</span></div>` : '';
  const extLabelHtml = g.extCat
    ? `<span class="font-semibold text-slate-700">${escapeHtml(g.extCat)}</span>${rowSpan > 1 ? `<div class="text-[10px] text-slate-400 mt-0.5">세세세목 ${rowSpan}개 통합</div>` : ''}`
    : '<span class="text-amber-700 text-[11px] font-semibold">(외부 미연계)</span>';
  const grpAttr = rowSpan > 1 ? ` data-summary-group="${escapeHtml(g.key)}"` : '';

  return g.rows.map((r, idx) => {
    const isSelected = isWholeGroupSelected || filterCat === r.catA;
    const rowUnchecked = r.isExternalOnly ? (g.extNorm ? (byExtNorm.get(g.extNorm) || 0) : 0) : (byCatA.get(r.catA) || 0);
    const groupTopBorder = gIdx > 0 && idx === 0 ? 'border-t-2 border-slate-200' : '';
    const rowBg = isSelected ? (isDiff ? 'bg-rose-100' : 'bg-blue-100') : (isDiff ? 'bg-rose-50/45' : 'bg-white');
    const leftBar = isSelected
      ? (isDiff ? 'border-l-4 border-l-red-600' : 'border-l-4 border-l-blue-600')
      : (isDiff ? 'border-l-4 border-l-rose-500' : 'border-l-4 border-l-transparent');
    const netCellBg = isSelected ? (isDiff ? 'bg-rose-100' : 'bg-blue-100') : 'bg-blue-50/40';
    const rowUncheckedTag = rowSpan > 1 && rowUnchecked > 0
      ? `<span class="ml-1.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold whitespace-nowrap">미확인 ${rowUnchecked}</span>`
      : '';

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
    return tr;
  }).join('');
}

export function renderSummaryTable(): void {
  const res = state.result;
  const tbody = $('summaryTbody');
  const tfoot = $('summaryTfoot');
  if (!res || !tbody || !tfoot) return;

  const { byCatA, byExtNorm } = computeUncheckedCounts();
  const getGroupUnchecked = (g: SummaryGroup): number =>
    g.rows.reduce((s, r) => s + (byCatA.get(r.catA) || 0), 0) + (g.extNorm ? (byExtNorm.get(g.extNorm) || 0) : 0);

  let groups = res.summaryGroups;
  if (state.view.diffCatsOnly) groups = groups.filter((g) => g.diff !== 0);
  if (state.view.uncheckedCatsOnly) groups = groups.filter((g) => getGroupUnchecked(g) > 0);

  tbody.innerHTML = groups.length
    ? groups.map((g, gIdx) => renderSummaryGroupRows(g, gIdx, byCatA, byExtNorm, getGroupUnchecked(g))).join('')
    : '<tr><td colspan="8" class="px-4 py-8 text-center text-slate-400 text-xs">표시할 비목이 없습니다.</td></tr>';

  const t = res.totals;
  const rowCount = res.summaryGroups.reduce((s, g) => s + g.rows.length, 0);
  const shownCount = groups.reduce((s, g) => s + g.rows.length, 0);
  const filtered = state.view.diffCatsOnly || state.view.uncheckedCatsOnly;
  const footerLabel = filtered ? `총합계 (전체 ${rowCount}개 기준 · 현재 ${shownCount}개 표시)` : `총합계 (전체 ${rowCount}개 항목)`;
  tfoot.innerHTML = `<tr id="summaryTotalRow" class="bg-slate-800 hover:bg-slate-700 text-white font-extrabold cursor-pointer transition"><td colspan="2" class="px-4 py-3">${footerLabel}</td><td class="px-4 py-3 text-right tabular-nums whitespace-nowrap border-l border-slate-700">${fmtWon(t.debitA)}</td><td class="px-4 py-3 text-right tabular-nums whitespace-nowrap text-purple-200">${fmtWon(t.creditA)}</td><td class="px-4 py-3 text-right tabular-nums whitespace-nowrap border-l border-slate-700 text-blue-200">${fmtWon(t.netA)}</td><td class="px-4 py-3 text-right tabular-nums whitespace-nowrap border-l border-slate-700 text-emerald-200">${fmtWon(t.extB)}</td><td class="px-4 py-3 text-right tabular-nums whitespace-nowrap border-l border-slate-700 ${t.diff !== 0 ? 'text-rose-300' : 'text-slate-300'}">${fmtWon(t.diff)}</td><td class="px-4 py-3 text-center border-l border-slate-700">${t.diff === 0 ? '전체 일치' : '차액 존재'}</td></tr>`;
}

export function bindSummaryEvents(
  onFilterChanged: () => void,
  onJumpUnchecked: () => void,
  onRunComparison: () => void,
  onRenderResultUI: () => void
): void {
  $('optDiffCatsOnly')?.addEventListener('change', (e) => {
    state.view.diffCatsOnly = (e.target as HTMLInputElement).checked;
    renderSummaryTable();
  });
  $('optUncheckedCatsOnly')?.addEventListener('change', (e) => {
    state.view.uncheckedCatsOnly = (e.target as HTMLInputElement).checked;
    renderSummaryTable();
  });
  $('kpiDiffCard')?.addEventListener('click', () => {
    state.view.diffCatsOnly = !state.view.diffCatsOnly;
    const chk = $('optDiffCatsOnly') as HTMLInputElement | null;
    if (chk) chk.checked = state.view.diffCatsOnly;
    renderSummaryTable();
  });
  $('kpiCheckCard')?.addEventListener('click', () => {
    onJumpUnchecked();
    $('detailCardSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  $('btnDownloadExcel')?.addEventListener('click', () => { void downloadExcel(state); });
  $('btnCopyDiffSummary')?.addEventListener('click', () => copyDiffSummary(state));

  // 과제 검토 스냅샷 저장·불러오기·기록 비우기
  $('btnSaveSnapshot')?.addEventListener('click', () => {
    const snap = buildWorkSnapshot({
      preset: state.currentPreset,
      dateFrom: ($('optDateFrom') as HTMLInputElement | null)?.value || '',
      dateTo: ($('optDateTo') as HTMLInputElement | null)?.value || '',
      excludedCatsA: Array.from(state.session.excludedCatsA)
    });
    triggerDownload(new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json;charset=utf-8' }), `과제검토기록_${new Date().toISOString().slice(0, 10)}.json`);
    showToast('과제 검토 기록(.json)이 저장되었습니다.', 'success');
  });
  $('btnLoadSnapshot')?.addEventListener('click', () => ($('loadSnapshotInput') as HTMLInputElement | null)?.click());
  $('loadSnapshotInput')?.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const meta = applyWorkSnapshot(JSON.parse(String(ev.target?.result || '')));
        let metaMsg = '';
        if (meta) {
          if (meta.preset && state.presets[meta.preset]) state.currentPreset = meta.preset;
          if ($('optDateFrom')) ($('optDateFrom') as HTMLInputElement).value = meta.dateFrom || '';
          if ($('optDateTo')) ($('optDateTo') as HTMLInputElement).value = meta.dateTo || '';
          if (Array.isArray(meta.excludedCatsA)) state.session.excludedCatsA = new Set(meta.excludedCatsA);
          renderPresetUI(); renderCatMapList(); updateUnmappedBadge();
          metaMsg = ' (프리셋·기간·제외비목 함께 복원)';
        }
        if (state.result) onRunComparison();
        showToast(`과제 검토 기록을 불러왔습니다.${metaMsg}`, 'success');
      } catch (err) {
        showToast(`불러오기 오류: ${err instanceof Error ? err.message : String(err)}`, 'error');
      }
    };
    reader.readAsText(file, 'utf-8');
    input.value = '';
  });
  $('btnClearReviews')?.addEventListener('click', () => {
    openConfirm(
      '확인 기록 비우기',
      '확인 체크 표시만 해제할까요, 아니면 검토 메모·수동 매칭·비목 승인 기록까지 모두 비울까요?',
      '전체 비우기 (메모·수동매칭 포함)',
      () => { clearWorkRecords(); if (state.result) onRunComparison(); showToast('모든 확인·검토 메모·수동매칭 기록이 비워졌습니다.', 'info'); },
      '체크만 해제 (메모 유지)',
      () => {
        Object.keys(state.work.reviews).forEach((k) => setReview(k, false, getMemo(k)));
        saveWorkTemp();
        if (state.result) onRenderResultUI();
        showToast('확인 체크만 해제되었습니다. (검토 메모 유지)', 'info');
      }
    );
  });

  let hoveredGroupId: string | null = null;
  const clearHover = () => {
    if (hoveredGroupId == null) return;
    $('summaryTbody')?.querySelectorAll(`tr[data-group-id="${hoveredGroupId}"]`).forEach((el) => el.classList.remove('summary-group-hover'));
    hoveredGroupId = null;
  };
  $('summaryTbody')?.addEventListener('mouseover', (e) => {
    const tr = (e.target as HTMLElement).closest<HTMLElement>('tr[data-group-id]');
    const gid = tr?.dataset.groupId || null;
    if (gid === hoveredGroupId) return;
    clearHover();
    if (gid != null) {
      hoveredGroupId = gid;
      $('summaryTbody')?.querySelectorAll(`tr[data-group-id="${gid}"]`).forEach((el) => el.classList.add('summary-group-hover'));
    }
  });
  $('summaryTbody')?.addEventListener('mouseleave', clearHover);

  $('summaryTbody')?.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const grpTd = t.closest<HTMLElement>('[data-summary-group]');
    if (grpTd?.dataset.summaryGroup) {
      const target = `GRP:${grpTd.dataset.summaryGroup}`;
      state.view.filterCat = state.view.filterCat === target ? 'ALL' : target;
      renderSummaryTable();
      onFilterChanged();
      return;
    }
    const tr = t.closest<HTMLElement>('[data-summary-cat]');
    if (tr?.dataset.summaryCat) {
      state.view.filterCat = state.view.filterCat === tr.dataset.summaryCat ? 'ALL' : tr.dataset.summaryCat;
      renderSummaryTable();
      onFilterChanged();
    }
  });
  $('summaryTfoot')?.addEventListener('click', () => {
    state.view.filterCat = 'ALL';
    renderSummaryTable();
    onFilterChanged();
  });
  $('btnClearCatFilter')?.addEventListener('click', () => {
    state.view.filterCat = 'ALL';
    renderSummaryTable();
    onFilterChanged();
  });
}
