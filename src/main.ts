import './styles/app.css';
import { clearWorkRecords, initWorkSession, markTabClosing, setTabFilter, state } from './state/store';
import { DEFAULT_PRESETS, loadPresets } from './presets/presetManager';
import { executeComparison } from './core/matcher';
import { $, copyTextSafe, showToast } from './utils/dom';
import { bindConfirmModal } from './ui/confirmModal';
import { mountManualModal } from './ui/manualModal';
import { checkUpdate } from './ui/updateModal';
import {
  bindUploadAndPresetEvents,
  extractCategoriesAndBuildMapping,
  getActiveColKeys,
  rebuildSideAfterFileChange,
  renderPresetUI,
  setSettingsDirty,
  updateRunButtonState
} from './ui/uploadView';
import { bindSummaryEvents, renderSummaryTable, updateKpiCards } from './ui/summaryTable';
import { bindDetailEvents, renderDetailTable } from './ui/detailTable';
import { bindUnmappedEvents } from './ui/unmappedModal';
import { bindMatchDetailEvents, openMatchDetailModal } from './ui/matchDetailModal';
import { bindManualMatchEvents, clearManualMatchCtx } from './ui/manualMatchModal';
import { bindLookupEvents, clearLookupCtx, isLookupModalOpen, renderLookupModal } from './ui/lookupModal';

function renderResultUI(): void {
  updateKpiCards();
  renderSummaryTable();
  renderDetailTable();
}

function runComparison(): void {
  const s = state.session;
  if (!s.filesA.length || !s.filesB.length) return;
  const dateFrom = ($('optDateFrom') as HTMLInputElement | null)?.value || '';
  const dateTo = ($('optDateTo') as HTMLInputElement | null)?.value || '';
  if (dateFrom && dateTo && dateFrom > dateTo) {
    showToast('기간 필터의 시작일이 종료일보다 늦습니다. 날짜를 확인해 주세요.', 'warn');
    return;
  }

  const preset = state.presets[state.currentPreset] || DEFAULT_PRESETS['이지바로'];
  const result = executeComparison({
    filesA: s.filesA, filesB: s.filesB, cols: getActiveColKeys(), catsA: s.catsA,
    activeCatMap: s.activeCatMap, excludedCatsA: s.excludedCatsA, preset, dateFrom, dateTo,
    opts: {
      prefixLen: parseInt(($('optPrefixLen') as HTMLInputElement | null)?.value || '4', 10) || 4,
      refundDays: parseInt(($('optRefundDays') as HTMLInputElement | null)?.value || '30', 10) || 30,
      looseDesc: ($('optLooseDesc') as HTMLInputElement | null)?.checked !== false,
      enableSubset: ($('optEnableSubset') as HTMLInputElement | null)?.checked !== false
    },
    manualPairs: state.work.manualPairs,
    approvedCross: state.work.approvedCross,
    undoneKeys: state.work.undoneKeys
  });

  if (state.view.filterCat !== 'ALL') {
    const fc = state.view.filterCat;
    const valid = fc.startsWith('GRP:')
      ? result.index.summaryGroupByKey.has(fc.slice(4))
      : result.summaryGroups.some((g) => g.rows.some((r) => r.catA === fc));
    if (!valid) state.view.filterCat = 'ALL';
  }

  state.result = result;
  $('uploadExpanded')?.classList.add('hidden');
  $('uploadCollapsedBar')?.classList.remove('hidden');

  const periodBadge = $('activePeriodBadge');
  if (periodBadge) {
    if (dateFrom || dateTo) {
      if ($('activePeriodText')) $('activePeriodText')!.textContent = `기간: ${dateFrom || '처음'} ~ ${dateTo || '끝'}`;
      periodBadge.classList.remove('hidden');
    } else {
      periodBadge.classList.add('hidden');
    }
  }
  $('resultSection')?.classList.remove('hidden');
  setSettingsDirty(false);
  renderResultUI();
}

function bindGlobalDelegationAndShortcuts(): void {
  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const closeBtn = target.closest<HTMLElement>('[data-close-modal]');
    if (closeBtn) { $(closeBtn.dataset.closeModal || '')?.classList.add('hidden'); return; }
    if (target.hasAttribute('data-modal-backdrop')) { target.classList.add('hidden'); return; }

    const copyBtn = target.closest<HTMLElement>('[data-copy-voucher]');
    if (copyBtn) { copyTextSafe(copyBtn.dataset.copyVoucher || ''); showToast(`발의/결의번호 복사됨: ${copyBtn.dataset.copyVoucher}`, 'info'); return; }
    const dateBtn = target.closest<HTMLElement>('[data-copy-date]');
    if (dateBtn) { copyTextSafe(dateBtn.dataset.copyDate || ''); showToast(`${dateBtn.dataset.copyLabel || '일자'} 복사됨: ${dateBtn.dataset.copyDate}`, 'info'); return; }
    const mdBtn = target.closest<HTMLElement>('[data-action="view-match-detail"]');
    if (mdBtn) { openMatchDetailModal(mdBtn.dataset.matchKey || ''); return; }

    const rm = target.closest<HTMLElement>('[data-remove-file]');
    if (rm?.dataset.removeFile) {
      const [side, idxStr] = rm.dataset.removeFile.split(':') as ['A' | 'B', string];
      (side === 'A' ? state.session.filesA : state.session.filesB).splice(parseInt(idxStr, 10), 1);
      clearWorkRecords(); rebuildSideAfterFileChange(side); renderPresetUI();
      extractCategoriesAndBuildMapping(true); updateRunButtonState();
      if (state.result) { state.result = null; $('resultSection')?.classList.add('hidden'); }
      setSettingsDirty(false);
      if (!state.session.filesA.length || !state.session.filesB.length) {
        $('uploadExpanded')?.classList.remove('hidden');
        $('uploadCollapsedBar')?.classList.add('hidden');
      }
    }
  });

  $('btnOpenManual')?.addEventListener('click', () => $('manualModal')?.classList.remove('hidden'));
  $('btnCheckUpdate')?.addEventListener('click', () => { void checkUpdate(false); });
  $('btnReloadLatestPage')?.addEventListener('click', () => {
    const url = new URL(location.href);
    url.searchParams.set('v', String(Date.now()));
    location.replace(url.toString());
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if ($('confirmModal') && !$('confirmModal')!.classList.contains('hidden')) { $('confirmModal')!.classList.add('hidden'); return; }
      if ($('matchDetailModal') && !$('matchDetailModal')!.classList.contains('hidden')) { $('matchDetailModal')!.classList.add('hidden'); return; }
      document.querySelectorAll('[data-modal-backdrop]').forEach((m) => m.classList.add('hidden'));
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      const focusInput = (id: string) => {
        const el = $(id) as HTMLInputElement | null;
        if (!el) return;
        e.preventDefault(); el.focus(); el.select();
      };
      if ($('manualMatchModal') && !$('manualMatchModal')!.classList.contains('hidden')) { focusInput('manualMatchSearch'); return; }
      if (isLookupModalOpen()) { focusInput('lookupSearchInput'); return; }
      if (state.result && !$('resultSection')?.classList.contains('hidden')) focusInput('detailSearchInput');
    }
  });
}

function initApp(): void {
  mountManualModal(); bindConfirmModal(); loadPresets(state);
  const { expired } = initWorkSession();
  renderPresetUI();

  window.addEventListener('pagehide', markTabClosing);
  if (expired) setTimeout(() => showToast('보안 정책에 따라 3분 경과된 이전 임시 작업 기록을 자동 삭제했습니다.', 'info'), 400);

  bindUploadAndPresetEvents(runComparison, () => { clearManualMatchCtx(); clearLookupCtx(); });
  bindUnmappedEvents(runComparison);
  bindSummaryEvents(
    () => renderDetailTable(),
    () => { state.view.activeTab = 'CHECK'; setTabFilter('CHECK', 'UNCHECKED'); renderDetailTable(); },
    runComparison,
    renderResultUI
  );
  bindDetailEvents(runComparison);
  bindManualMatchEvents(runComparison);
  bindLookupEvents(runComparison);
  bindMatchDetailEvents(runComparison, () => { if (isLookupModalOpen()) renderLookupModal(); });
  bindGlobalDelegationAndShortcuts();

  setTimeout(() => { void checkUpdate(true); }, 800);
}

initApp();
