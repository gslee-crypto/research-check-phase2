import './styles/app.css';
import { STORAGE_PRESETS_KEY } from './version';
import {
  applyWorkSnapshot,
  buildWorkSnapshot,
  clearWorkRecords,
  getMemo,
  initWorkSession,
  isCatIncluded,
  isChecked,
  markTabClosing,
  saveWorkTemp,
  state
} from './state/store';
import {
  DEFAULT_PRESETS,
  getUnmappedSuggestions,
  loadPresets,
  parseImportedPresetsFile,
  resolveCategoryMapping,
  sanitizePreset,
  savePresetsToStorage
} from './presets/presetManager';
import { executeComparison } from './core/matcher';
import { copyDiffSummary, downloadExcel } from './core/exporter';
import { $, copyTextSafe, showToast, triggerDownload } from './utils/dom';
import { fmtWon } from './utils/format';
import { bindConfirmModal, openConfirm } from './ui/confirmModal';
import { mountManualModal } from './ui/manualModal';
import { checkUpdate } from './ui/updateModal';
import {
  bindDropZone,
  extractCategoriesAndBuildMapping,
  getActiveColKeys,
  rebuildSideAfterFileChange,
  renderCatMapList,
  renderFileListUI,
  renderPresetUI,
  setSettingsDirty,
  updateRunButtonState,
  updateUnmappedBadge
} from './ui/uploadView';
import { renderSummaryTable, scheduleSummaryRender, updateKpiCards, updateKpiCheckCount } from './ui/summaryTable';
import { getFilteredCheckList, renderDetailTable, renderTypeChipsBar } from './ui/detailTable';
import { applyUnmappedModal, openUnmappedModal, updateUnmappedRowStyle } from './ui/unmappedModal';
import { openMatchDetailModal, undoMatchByKey } from './ui/matchDetailModal';
import { appendToManualMatch, commitManualMatch, openManualMatchModal, renderManualMatchCandidates } from './ui/manualMatchModal';
import { openLookupModal, renderLookupModal } from './ui/lookupModal';

function renderResultUI(): void {
  updateKpiCards();
  renderSummaryTable();
  renderDetailTable();
}

function runComparison(): void {
  if (!state.filesA.length || !state.filesB.length) return;
  const dateFrom = ($('optDateFrom') as HTMLInputElement | null)?.value || '';
  const dateTo = ($('optDateTo') as HTMLInputElement | null)?.value || '';
  if (dateFrom && dateTo && dateFrom > dateTo) {
    showToast('기간 필터의 시작일이 종료일보다 늦습니다. 날짜를 확인해 주세요.', 'warn');
    return;
  }

  const preset = state.presets[state.currentPreset] || DEFAULT_PRESETS['이지바로'];
  const result = executeComparison({
    filesA: state.filesA,
    filesB: state.filesB,
    cols: getActiveColKeys(),
    catsA: state.catsA,
    activeCatMap: state.activeCatMap,
    excludedCatsA: state.excludedCatsA,
    preset,
    dateFrom,
    dateTo,
    opts: {
      prefixLen: parseInt(($('optPrefixLen') as HTMLInputElement | null)?.value || '4', 10) || 4,
      refundDays: parseInt(($('optRefundDays') as HTMLInputElement | null)?.value || '30', 10) || 30,
      looseDesc: ($('optLooseDesc') as HTMLInputElement | null)?.checked !== false,
      enableSubset: ($('optEnableSubset') as HTMLInputElement | null)?.checked !== false
    },
    manualPairs: state.manualPairs,
    approvedCross: state.approvedCross,
    undoneKeys: state.undoneKeys
  });

  if (state.filterCat !== 'ALL') {
    const isGroupFilter = state.filterCat.startsWith('GRP:');
    const valid = isGroupFilter
      ? result.summaryGroups.some((g) => g.key === state.filterCat.slice(4))
      : result.summaryGroups.some((g) => g.rows.some((r) => r.catA === state.filterCat));
    if (!valid) state.filterCat = 'ALL';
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

function initApp(): void {
  mountManualModal();
  bindConfirmModal();
  loadPresets(state);
  const { expired } = initWorkSession();
  renderPresetUI();

  window.addEventListener('pagehide', markTabClosing);
  if (expired) {
    setTimeout(() => showToast('보안 정책에 따라 3분 경과된 이전 임시 작업 기록을 자동 삭제했습니다.', 'info'), 400);
  }

  bindDropZone('dropZoneA', 'fileInputA', 'A');
  bindDropZone('dropZoneB', 'fileInputB', 'B');

  const bindEnterSearch = (elId: string, cb: (val: string) => void) => {
    const el = $(elId) as HTMLInputElement | null;
    if (!el) return;
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); cb(el.value); }
    });
  };
  bindEnterSearch('detailSearchInput', (v) => { state.searchQuery = v; renderDetailTable(); });
  bindEnterSearch('manualMatchSearch', (v) => { if (state.manualMatchCtx) { state.manualMatchCtx.searchQuery = v; renderManualMatchCandidates(); } });
  bindEnterSearch('lookupSearchInput', (v) => { if (state.lookupCtx) { state.lookupCtx.searchQuery = v; renderLookupModal(); } });
  bindEnterSearch('catMapSearch', (v) => { state.catMapQuery = v; renderCatMapList(); });

  // 전역 클릭 위임 (복사 · 매칭 상세 · 파일 삭제 · 모달 닫기)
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
    if (rm && rm.dataset.removeFile) {
      const [side, idxStr] = rm.dataset.removeFile.split(':') as ['A' | 'B', string];
      (side === 'A' ? state.filesA : state.filesB).splice(parseInt(idxStr, 10), 1);
      clearWorkRecords();
      rebuildSideAfterFileChange(side);
      renderPresetUI();
      extractCategoriesAndBuildMapping(true);
      updateRunButtonState();
      if (state.result) { state.result = null; $('resultSection')?.classList.add('hidden'); }
      setSettingsDirty(false);
      if (!state.filesA.length || !state.filesB.length) {
        $('uploadExpanded')?.classList.remove('hidden');
        $('uploadCollapsedBar')?.classList.add('hidden');
      }
    }
  });

  $('btnExpandUpload')?.addEventListener('click', () => {
    $('uploadExpanded')?.classList.remove('hidden');
    $('uploadCollapsedBar')?.classList.add('hidden');
  });
  $('presetSelect')?.addEventListener('change', (e) => {
    state.currentPreset = (e.target as HTMLSelectElement).value;
    renderPresetUI();
    extractCategoriesAndBuildMapping(false);
    if (state.result) runComparison();
  });
  $('btnToggleSettings')?.addEventListener('click', () => {
    const h = $('settingsPanel')?.classList.toggle('hidden');
    if ($('btnToggleSettings')) $('btnToggleSettings')!.textContent = h ? '⚙ 세부 설정 펼치기' : '⚙ 세부 설정 접기';
  });
  $('btnRunCompare')?.addEventListener('click', () => {
    if (state.catsA.length > 0 && state.catsA.every((c) => !isCatIncluded(c))) {
      showToast('선택된 세세세목이 없습니다. 세부 설정에서 대조할 비목을 선택해 주세요.', 'warn');
      return;
    }
    const suggestions = getUnmappedSuggestions(state);
    if (suggestions.length > 0) openUnmappedModal(suggestions, true);
    else runComparison();
  });

  $('unmappedBadge')?.addEventListener('click', () => {
    const suggestions = getUnmappedSuggestions(state);
    if (suggestions.length > 0) openUnmappedModal(suggestions, false);
  });
  $('unmappedList')?.addEventListener('change', (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-unmap-row]');
    if (row) updateUnmappedRowStyle(row);
  });
  $('btnApplyUnmapped')?.addEventListener('click', () => applyUnmappedModal(runComparison));
  $('btnSkipUnmappedRun')?.addEventListener('click', () => {
    $('unmappedModal')?.classList.add('hidden');
    state.pendingRunAfterUnmapped = false;
    runComparison();
  });

  $('btnResetAll')?.addEventListener('click', () => {
    openConfirm('전체 초기화', '업로드된 파일, 대조 결과 및 확인·메모·수동매칭 기록을 모두 초기화할까요?', '전체 초기화', () => {
      state.filesA = []; state.filesB = []; state.headersA = []; state.headersB = [];
      state.catsA = []; state.catsB = []; state.activeCatMap = {}; state.excludedCatsA = new Set();
      state.result = null; state.activeTab = 'CHECK'; state.filterCat = 'ALL'; state.filterType = 'ALL';
      state.filterMatchStage = 'ALL'; state.filterZeroMode = 'ALL'; state.searchQuery = ''; state.catMapQuery = '';
      state.diffCatsOnly = false; state.uncheckedCatsOnly = false; state.matchDetailKey = '';
      state.manualMatchCtx = null; state.lookupCtx = null; state.sortCol = ''; state.sortDir = 'asc';
      clearWorkRecords();
      setSettingsDirty(false);
      ['detailSearchInput', 'optDateFrom', 'optDateTo', 'catMapSearch', 'manualMatchSearch', 'lookupSearchInput'].forEach((id) => {
        const el = $(id) as HTMLInputElement | null;
        if (el) el.value = '';
      });
      ['optDiffCatsOnly', 'optUncheckedCatsOnly'].forEach((id) => {
        const el = $(id) as HTMLInputElement | null;
        if (el) el.checked = false;
      });
      ['activePeriodBadge', 'activeSearchPill', 'activeFilterPill'].forEach((id) => $(id)?.classList.add('hidden'));
      renderFileListUI();
      renderPresetUI();
      updateRunButtonState();
      $('uploadExpanded')?.classList.remove('hidden');
      $('uploadCollapsedBar')?.classList.add('hidden');
      $('resultSection')?.classList.add('hidden');
      showToast('파일과 확인·메모 기록이 모두 초기화되었습니다.', 'info');
    });
  });

  ['colA_date', 'colA_cat', 'colA_desc', 'colA_debit', 'colA_credit', 'colA_voucher', 'colB_date', 'colB_regDate', 'colB_cat', 'colB_desc', 'colB_amt', 'colB_status', 'colB_restore', 'optDateFrom', 'optDateTo', 'optPrefixLen', 'optRefundDays', 'optLooseDesc', 'optEnableSubset'].forEach((id) => {
    $(id)?.addEventListener('change', () => {
      if (id === 'colA_cat' || id === 'colB_cat') extractCategoriesAndBuildMapping(true);
      setSettingsDirty(true);
    });
  });
  $('catMapList')?.addEventListener('change', (e) => {
    const t = e.target as HTMLElement;
    const chk = t.closest<HTMLInputElement>('[data-cat-check]');
    if (chk && chk.dataset.catCheck) {
      if (chk.checked) state.excludedCatsA.delete(chk.dataset.catCheck);
      else state.excludedCatsA.add(chk.dataset.catCheck);
      renderCatMapList(); updateUnmappedBadge(); setSettingsDirty(true);
      return;
    }
    const sel = t.closest<HTMLSelectElement>('[data-cat-map]');
    if (sel && sel.dataset.catMap) {
      state.activeCatMap[sel.dataset.catMap] = sel.value;
      updateUnmappedBadge(); setSettingsDirty(true);
    }
  });
  $('btnAutoMapCats')?.addEventListener('click', () => {
    const p = state.presets[state.currentPreset] || DEFAULT_PRESETS['이지바로'];
    state.catsA.forEach((cA) => {
      state.activeCatMap[cA] = resolveCategoryMapping(cA, state.currentPreset, p.catMap, state.catsB).mappedB;
    });
    renderCatMapList(); updateUnmappedBadge(); setSettingsDirty(true);
    showToast('스마트 비목 자동 매칭이 재적용되었습니다.', 'success');
  });
  $('btnSelectAllCats')?.addEventListener('click', () => { state.excludedCatsA.clear(); renderCatMapList(); updateUnmappedBadge(); setSettingsDirty(true); });
  $('btnDeselectAllCats')?.addEventListener('click', () => { state.excludedCatsA = new Set(state.catsA); renderCatMapList(); updateUnmappedBadge(); setSettingsDirty(true); });

  const clearPeriodFilter = () => {
    if ($('optDateFrom')) ($('optDateFrom') as HTMLInputElement).value = '';
    if ($('optDateTo')) ($('optDateTo') as HTMLInputElement).value = '';
    if (state.result) runComparison();
  };
  $('btnClearPeriod')?.addEventListener('click', clearPeriodFilter);
  $('btnClearPeriodBadge')?.addEventListener('click', clearPeriodFilter);

  // 프리셋 저장·추가·삭제·백업·불러오기·복원
  $('btnSavePreset')?.addEventListener('click', () => {
    const p = state.presets[state.currentPreset];
    if (!p) return;
    const valOf = (id: string) => ($(id) as HTMLSelectElement | null)?.value || '';
    p.colNamesA = { date: valOf('colA_date'), cat: valOf('colA_cat'), desc: valOf('colA_desc'), debit: valOf('colA_debit'), credit: valOf('colA_credit'), voucher: valOf('colA_voucher') };
    p.colNamesB = { date: valOf('colB_date'), regDate: valOf('colB_regDate'), cat: valOf('colB_cat'), desc: valOf('colB_desc'), amt: valOf('colB_amt'), status: valOf('colB_status'), restore: valOf('colB_restore') };
    Object.keys(state.activeCatMap).forEach((cA) => { p.catMap[cA] = state.activeCatMap[cA] || ''; });
    p.excludedCatsA = Array.from(state.excludedCatsA);
    p.options = {
      prefixLen: parseInt(($('optPrefixLen') as HTMLInputElement | null)?.value || '4', 10) || 4,
      refundDays: parseInt(($('optRefundDays') as HTMLInputElement | null)?.value || '30', 10) || 30,
      looseDesc: ($('optLooseDesc') as HTMLInputElement | null)?.checked !== false,
      enableSubset: ($('optEnableSubset') as HTMLInputElement | null)?.checked !== false
    };
    p.savedAt = new Date().toISOString().slice(0, 10);
    savePresetsToStorage(state);
    renderPresetUI();
    showToast(`[${state.currentPreset}] 프리셋이 저장되었습니다.`, 'success');
  });

  $('btnAddPreset')?.addEventListener('click', () => {
    const inp = $('newPresetNameInput') as HTMLInputElement | null;
    if (inp) inp.value = '';
    $('addPresetModal')?.classList.remove('hidden');
    setTimeout(() => inp?.focus(), 50);
  });
  const confirmAddPreset = () => {
    const name = (($('newPresetNameInput') as HTMLInputElement | null)?.value || '').trim();
    if (!name) return;
    if (state.presets[name]) { showToast('이미 같은 이름의 프리셋이 있습니다.', 'warn'); return; }
    state.presets[name] = sanitizePreset(state.presets[state.currentPreset], name);
    state.presets[name].savedAt = new Date().toISOString().slice(0, 10);
    state.currentPreset = name;
    savePresetsToStorage(state);
    renderPresetUI();
    $('addPresetModal')?.classList.add('hidden');
    showToast(`[${name}] 프리셋이 추가되었습니다.`, 'success');
  };
  $('btnConfirmAddPreset')?.addEventListener('click', confirmAddPreset);
  $('newPresetNameInput')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') confirmAddPreset(); });

  $('btnDeletePreset')?.addEventListener('click', () => {
    if (Object.keys(state.presets).length <= 1) { showToast('최소 1개의 프리셋은 유지되어야 합니다.', 'warn'); return; }
    openConfirm('프리셋 삭제', `[${state.currentPreset}] 프리셋을 삭제할까요?`, '삭제', () => {
      delete state.presets[state.currentPreset];
      state.currentPreset = Object.keys(state.presets)[0];
      savePresetsToStorage(state);
      renderPresetUI();
      showToast('프리셋이 삭제되었습니다.', 'info');
    });
  });

  $('btnExportPreset')?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ type: 'rc_presets_backup', exportedAt: new Date().toISOString(), presets: state.presets }, null, 2)], { type: 'application/json;charset=utf-8' });
    triggerDownload(blob, `연구비점검_프리셋백업_${new Date().toISOString().slice(0, 10)}.json`);
    showToast('프리셋 JSON 파일이 저장되었습니다.', 'success');
  });
  $('btnImportPreset')?.addEventListener('click', () => ($('importPresetInput') as HTMLInputElement | null)?.click());
  $('importPresetInput')?.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const imported = parseImportedPresetsFile(file.name, String(ev.target?.result || ''));
        Object.keys(imported).forEach((k) => { state.presets[k] = imported[k]; });
        savePresetsToStorage(state);
        state.activeCatMap = {};
        renderPresetUI();
        extractCategoriesAndBuildMapping(false);
        if (state.result) runComparison();
        showToast('프리셋을 성공적으로 불러왔습니다.', 'success');
      } catch (err) {
        showToast(`불러오기 실패: ${err instanceof Error ? err.message : String(err)}`, 'error');
      }
    };
    reader.readAsText(file, 'utf-8');
    input.value = '';
  });
  $('btnResetPresets')?.addEventListener('click', () => {
    openConfirm('기본값 복원', '모든 프리셋을 초기 기본값으로 되돌릴까요?', '복원', () => {
      localStorage.removeItem(STORAGE_PRESETS_KEY);
      loadPresets(state);
      state.activeCatMap = {};
      renderPresetUI();
      extractCategoriesAndBuildMapping(false);
      if (state.result) runComparison();
      showToast('기본 프리셋으로 복원되었습니다.', 'info');
    });
  });

  // 비교표 및 엑셀·요약 복사
  $('optDiffCatsOnly')?.addEventListener('change', (e) => { state.diffCatsOnly = (e.target as HTMLInputElement).checked; renderSummaryTable(); });
  $('optUncheckedCatsOnly')?.addEventListener('change', (e) => { state.uncheckedCatsOnly = (e.target as HTMLInputElement).checked; renderSummaryTable(); });
  $('btnDownloadExcel')?.addEventListener('click', () => { void downloadExcel(state); });
  $('btnCopyDiffSummary')?.addEventListener('click', () => copyDiffSummary(state));

  let hoveredGroupId: string | null = null;
  const clearSummaryHover = () => {
    if (hoveredGroupId == null) return;
    $('summaryTbody')?.querySelectorAll(`tr[data-group-id="${hoveredGroupId}"]`).forEach((el) => el.classList.remove('summary-group-hover'));
    hoveredGroupId = null;
  };
  $('summaryTbody')?.addEventListener('mouseover', (e) => {
    const tr = (e.target as HTMLElement).closest<HTMLElement>('tr[data-group-id]');
    const gid = tr ? (tr.dataset.groupId || null) : null;
    if (gid === hoveredGroupId) return;
    clearSummaryHover();
    if (gid != null) {
      hoveredGroupId = gid;
      $('summaryTbody')?.querySelectorAll(`tr[data-group-id="${gid}"]`).forEach((el) => el.classList.add('summary-group-hover'));
    }
  });
  $('summaryTbody')?.addEventListener('mouseleave', clearSummaryHover);
  $('summaryTbody')?.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const grpTd = t.closest<HTMLElement>('[data-summary-group]');
    if (grpTd && grpTd.dataset.summaryGroup) {
      const target = `GRP:${grpTd.dataset.summaryGroup}`;
      state.filterCat = state.filterCat === target ? 'ALL' : target;
      renderSummaryTable(); renderDetailTable();
      return;
    }
    const tr = t.closest<HTMLElement>('[data-summary-cat]');
    if (tr && tr.dataset.summaryCat) {
      state.filterCat = state.filterCat === tr.dataset.summaryCat ? 'ALL' : tr.dataset.summaryCat;
      renderSummaryTable(); renderDetailTable();
    }
  });
  $('summaryTfoot')?.addEventListener('click', () => { state.filterCat = 'ALL'; renderSummaryTable(); renderDetailTable(); });
  $('btnClearCatFilter')?.addEventListener('click', () => { state.filterCat = 'ALL'; renderSummaryTable(); renderDetailTable(); });
  $('btnClearSearch')?.addEventListener('click', () => {
    state.searchQuery = '';
    if ($('detailSearchInput')) ($('detailSearchInput') as HTMLInputElement).value = '';
    renderDetailTable();
  });

  // 상세 탭·칩·정렬·체크·메모·조치
  (['CHECK', 'MATCH', 'ZERO'] as const).forEach((tab) => {
    const btnId = tab === 'CHECK' ? 'tabCheck' : (tab === 'MATCH' ? 'tabMatch' : 'tabZero');
    $(btnId)?.addEventListener('click', () => {
      state.activeTab = tab;
      if ((tab === 'ZERO' && state.sortCol === 'catA') || (tab !== 'ZERO' && state.sortCol === 'catB')) {
        state.sortCol = ''; state.sortDir = 'asc';
      }
      renderDetailTable();
    });
  });
  $('typeChipsBar')?.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const ms = t.closest<HTMLElement>('[data-match-stage-chip]');
    if (ms && ms.dataset.matchStageChip) {
      const c = ms.dataset.matchStageChip;
      state.filterMatchStage = state.filterMatchStage === c && c !== 'ALL' ? 'ALL' : c;
      renderDetailTable(); return;
    }
    const zm = t.closest<HTMLElement>('[data-zero-mode-chip]');
    if (zm && zm.dataset.zeroModeChip) {
      const c = zm.dataset.zeroModeChip;
      state.filterZeroMode = state.filterZeroMode === c && c !== 'ALL' ? 'ALL' : c;
      renderDetailTable(); return;
    }
    const chip = t.closest<HTMLElement>('[data-type-chip]');
    if (chip && chip.dataset.typeChip) {
      const c = chip.dataset.typeChip;
      state.filterType = state.filterType === c && c !== 'ALL' ? 'ALL' : c;
      renderDetailTable();
    }
  });
  $('detailThead')?.addEventListener('click', (e) => {
    const th = (e.target as HTMLElement).closest<HTMLElement>('[data-sort]');
    if (!th || !th.dataset.sort) return;
    const col = th.dataset.sort;
    if (state.sortCol === col) state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
    else { state.sortCol = col; state.sortDir = 'asc'; }
    renderDetailTable();
  });
  $('btnBulkCheck')?.addEventListener('click', () => {
    const list = getFilteredCheckList();
    if (!list.length) { showToast('확인 처리할 항목이 없습니다.', 'warn'); return; }
    list.forEach((x) => { state.reviews[x.key] = { checked: true, memo: getMemo(x.key) }; });
    saveWorkTemp(); updateKpiCheckCount(); renderSummaryTable(); renderDetailTable(true);
    showToast(`${list.length}건을 일괄 확인 완료했습니다.`, 'success');
  });
  $('btnBulkUncheck')?.addEventListener('click', () => {
    const list = getFilteredCheckList();
    if (!list.length) { showToast('해제할 항목이 없습니다.', 'warn'); return; }
    list.forEach((x) => { state.reviews[x.key] = { checked: false, memo: getMemo(x.key) }; });
    saveWorkTemp(); updateKpiCheckCount(); renderSummaryTable(); renderDetailTable(true);
    showToast(`${list.length}건의 확인을 해제했습니다.`, 'info');
  });

  let memoSaveTimer: number | null = null;
  $('detailTbody')?.addEventListener('input', (e) => {
    const inp = (e.target as HTMLElement).closest<HTMLInputElement>('[data-review-memo]');
    if (!inp || !inp.dataset.reviewMemo) return;
    const k = inp.dataset.reviewMemo;
    inp.title = inp.value;
    state.reviews[k] = { checked: isChecked(k), memo: inp.value };
    if (memoSaveTimer !== null) window.clearTimeout(memoSaveTimer);
    memoSaveTimer = window.setTimeout(saveWorkTemp, 250);
  });
  $('detailTbody')?.addEventListener('change', (e) => {
    const t = e.target as HTMLElement;
    const inp = t.closest<HTMLInputElement>('[data-review-memo]');
    if (inp && inp.dataset.reviewMemo) {
      const k = inp.dataset.reviewMemo;
      inp.title = inp.value;
      state.reviews[k] = { checked: isChecked(k), memo: inp.value };
      if (memoSaveTimer !== null) window.clearTimeout(memoSaveTimer);
      saveWorkTemp(); renderTypeChipsBar();
      return;
    }
    const chk = t.closest<HTMLInputElement>('[data-review-check]');
    if (!chk || !chk.dataset.reviewCheck) return;
    const k = chk.dataset.reviewCheck;
    state.reviews[k] = { checked: chk.checked, memo: getMemo(k) };
    saveWorkTemp(); updateKpiCheckCount(); scheduleSummaryRender();
    if (state.filterType === 'UNCHECKED' || state.filterType === 'CHECKED') {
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
    const key = actBtn.dataset.key || '';

    if (act === 'diag-apply') {
      const item = state.result.checkList.find((x) => x.key === key);
      const hint = item?.diagnostics?.[0];
      if (!item || !hint) return;
      if (hint.actionType === 'MANUAL_MATCH') {
        const baseItem = (hint.baseCheckKey ? state.result.checkList.find((x) => x.key === hint.baseCheckKey) : null) || item;
        openManualMatchModal(baseItem, hint.preselectKeys || []);
      } else if (hint.actionType === 'LOOKUP_EXT') {
        openLookupModal(item, 'EXT');
      } else if (hint.actionType === 'LOOKUP_INT') {
        openLookupModal(item, 'INT');
      }
      return;
    }
    if (act === 'diag-memo') {
      const item = state.result.checkList.find((x) => x.key === key);
      const hint = item?.diagnostics?.[0];
      if (!item || !hint?.memoText) return;
      state.reviews[item.key] = { checked: isChecked(item.key), memo: hint.memoText };
      saveWorkTemp();
      renderDetailTable(true);
      showToast('추론 내용이 검토 메모에 입력되었습니다.', 'success');
      return;
    }

    if (act === 'approve-cross') {
      const item = state.result.checkList.find((x) => x.key === key);
      if (item && item.keyA && item.keyB) {
        state.approvedCross.push({ keyA: item.keyA, keyB: item.keyB });
        saveWorkTemp(); runComparison();
        showToast('비목 교차 일치로 승인되었습니다.', 'success');
      }
    } else if (act === 'manual-match') {
      const item = state.result.checkList.find((x) => x.key === key);
      if (item) openManualMatchModal(item);
    } else if (act === 'lookup-same') {
      const item = state.result.checkList.find((x) => x.key === key);
      if (item) openLookupModal(item, 'SAME');
    } else if (act === 'lookup-int') {
      const item = state.result.checkList.find((x) => x.key === key);
      if (item) openLookupModal(item, 'INT');
    } else if (act === 'lookup-ext') {
      const item = state.result.checkList.find((x) => x.key === key);
      if (item) openLookupModal(item, 'EXT');
    } else if (act === 'undo-match') {
      undoMatchByKey(key, runComparison);
    }
  });

  // 수동 매칭 모달 이벤트
  $('manualMatchCatFilter')?.addEventListener('change', (e) => {
    if (!state.manualMatchCtx) return;
    state.manualMatchCtx.catFilter = (e.target as HTMLSelectElement).value || 'ALL';
    if (state.manualMatchCtx.catFilter !== 'ALL') {
      state.manualMatchCtx.linkedOnly = false;
      if ($('manualMatchLinkedOnly')) ($('manualMatchLinkedOnly') as HTMLInputElement).checked = false;
    }
    renderManualMatchCandidates();
  });
  $('manualMatchLinkedOnly')?.addEventListener('change', (e) => {
    if (!state.manualMatchCtx) return;
    const checked = (e.target as HTMLInputElement).checked;
    state.manualMatchCtx.linkedOnly = checked;
    if (checked) {
      state.manualMatchCtx.catFilter = 'ALL';
      if ($('manualMatchCatFilter')) ($('manualMatchCatFilter') as HTMLSelectElement).value = 'ALL';
    }
    renderManualMatchCandidates();
  });
  $('manualMatchDays30')?.addEventListener('change', (e) => {
    if (!state.manualMatchCtx) return;
    state.manualMatchCtx.days30 = (e.target as HTMLInputElement).checked;
    renderManualMatchCandidates();
  });
  $('manualMatchThead')?.addEventListener('click', (e) => {
    const th = (e.target as HTMLElement).closest<HTMLElement>('[data-mm-sort]');
    if (!th || !th.dataset.mmSort || !state.manualMatchCtx) return;
    const c = th.dataset.mmSort;
    if (state.manualMatchCtx.sortCol === c) state.manualMatchCtx.sortDir = state.manualMatchCtx.sortDir === 'asc' ? 'desc' : 'asc';
    else { state.manualMatchCtx.sortCol = c; state.manualMatchCtx.sortDir = 'asc'; }
    renderManualMatchCandidates();
  });
  $('manualMatchThead')?.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id !== 'manualMatchCheckAll' || !state.manualMatchCtx) return;
    $('manualMatchTbody')?.querySelectorAll<HTMLInputElement>('[data-mm-check]').forEach((chk) => {
      if (!chk.dataset.mmCheck) return;
      if (t.checked) state.manualMatchCtx!.selectedKeys.add(chk.dataset.mmCheck);
      else state.manualMatchCtx!.selectedKeys.delete(chk.dataset.mmCheck);
    });
    renderManualMatchCandidates();
  });
  $('manualMatchTbody')?.addEventListener('change', (e) => {
    const chk = (e.target as HTMLElement).closest<HTMLInputElement>('[data-mm-check]');
    if (!chk || !chk.dataset.mmCheck || !state.manualMatchCtx) return;
    if (chk.checked) state.manualMatchCtx.selectedKeys.add(chk.dataset.mmCheck);
    else state.manualMatchCtx.selectedKeys.delete(chk.dataset.mmCheck);
    renderManualMatchCandidates();
  });
  $('manualMatchTbody')?.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const one = t.closest<HTMLElement>('[data-pick-one]');
    if (one && one.dataset.pickOne) { commitManualMatch([one.dataset.pickOne], runComparison); return; }
    const app = t.closest<HTMLElement>('[data-append-manual]');
    if (app && app.dataset.appendManual && state.manualMatchCtx) {
      appendToManualMatch(parseInt(app.dataset.appendManual, 10), state.manualMatchCtx.item, runComparison);
    }
  });
  $('btnClearManualSel')?.addEventListener('click', () => {
    if (state.manualMatchCtx) { state.manualMatchCtx.selectedKeys.clear(); renderManualMatchCandidates(); }
  });
  $('btnCommitManualMulti')?.addEventListener('click', () => {
    if (state.manualMatchCtx) commitManualMatch(Array.from(state.manualMatchCtx.selectedKeys), runComparison);
  });

  // 통합 조회 & 매칭 상세 모달 이벤트
  $('lookupDays30Check')?.addEventListener('change', (e) => {
    if (state.lookupCtx) { state.lookupCtx.days30 = (e.target as HTMLInputElement).checked; renderLookupModal(); }
  });
  $('lookupCatFilter')?.addEventListener('change', (e) => {
    if (!state.lookupCtx) return;
    state.lookupCtx.catFilter = (e.target as HTMLSelectElement).value || 'ALL';
    if (state.lookupCtx.catFilter !== 'ALL') {
      state.lookupCtx.linkedOnly = false;
      if ($('lookupLinkedOnly')) ($('lookupLinkedOnly') as HTMLInputElement).checked = false;
    }
    renderLookupModal();
  });
  $('lookupLinkedOnly')?.addEventListener('change', (e) => {
    if (!state.lookupCtx) return;
    const checked = (e.target as HTMLInputElement).checked;
    state.lookupCtx.linkedOnly = checked;
    if (checked) {
      state.lookupCtx.catFilter = 'ALL';
      if ($('lookupCatFilter')) ($('lookupCatFilter') as HTMLSelectElement).value = 'ALL';
    }
    renderLookupModal();
  });
  $('lookupUnmatchedOnly')?.addEventListener('change', (e) => {
    if (state.lookupCtx) { state.lookupCtx.unmatchedOnly = (e.target as HTMLInputElement).checked; renderLookupModal(); }
  });
  $('lookupThead')?.addEventListener('click', (e) => {
    const th = (e.target as HTMLElement).closest<HTMLElement>('[data-lk-sort]');
    if (!th || !th.dataset.lkSort || !state.lookupCtx) return;
    const c = th.dataset.lkSort;
    if (state.lookupCtx.sortCol === c) state.lookupCtx.sortDir = state.lookupCtx.sortDir === 'asc' ? 'desc' : 'asc';
    else { state.lookupCtx.sortCol = c; state.lookupCtx.sortDir = 'asc'; }
    renderLookupModal();
  });
  $('lookupTbody')?.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const mb = t.closest<HTMLElement>('[data-lookup-match]');
    if (mb && mb.dataset.lookupMatch && state.lookupCtx && state.lookupCtx.item.keyA && state.result) {
      const kA = state.lookupCtx.item.keyA;
      const kB = mb.dataset.lookupMatch;
      const targetB = [...state.result.listB, ...state.result.returnsB].find((x) => x.key === kB);
      const doApply = () => {
        state.manualPairs.push({ keysA: [kA], keysB: [kB], keyA: kA, keyB: kB });
        saveWorkTemp(); $('lookupModal')?.classList.add('hidden'); runComparison();
        showToast('외부 내역과 바로 매칭되었습니다.', 'success');
      };
      const diff = targetB ? Math.abs(state.lookupCtx.item.amt) - Math.abs(targetB.amt) : 0;
      if (diff !== 0) openConfirm('차액 확인', `기준 금액과 선택한 외부 내역 사이에 ${fmtWon(diff)} 차액이 있습니다.\n그래도 바로 매칭할까요?`, '그대로 매칭', doApply);
      else doApply();
      return;
    }
    const ma = t.closest<HTMLElement>('[data-lookup-match-a]');
    if (ma && ma.dataset.lookupMatchA && state.lookupCtx && state.lookupCtx.item.keyB && state.result) {
      const kA = ma.dataset.lookupMatchA;
      const kB = state.lookupCtx.item.keyB;
      const targetA = state.result.debitsA.find((x) => x.key === kA);
      const doApply = () => {
        state.manualPairs.push({ keysA: [kA], keysB: [kB], keyA: kA, keyB: kB });
        saveWorkTemp(); $('lookupModal')?.classList.add('hidden'); runComparison();
        showToast('내부 내역과 바로 매칭되었습니다.', 'success');
      };
      const diff = targetA ? Math.abs(state.lookupCtx.item.amt) - Math.abs(targetA.amt) : 0;
      if (diff !== 0) openConfirm('차액 확인', `기준 금액과 선택한 내부 내역 사이에 ${fmtWon(diff)} 차액이 있습니다.\n그래도 바로 매칭할까요?`, '그대로 매칭', doApply);
      else doApply();
      return;
    }
    const ap = t.closest<HTMLElement>('[data-lookup-append]');
    if (ap && ap.dataset.lookupAppend && state.lookupCtx) {
      appendToManualMatch(parseInt(ap.dataset.lookupAppend, 10), state.lookupCtx.item, runComparison);
    }
  });
  $('btnUndoFromDetail')?.addEventListener('click', () => {
    undoMatchByKey(state.matchDetailKey, runComparison, () => {
      if ($('lookupModal') && !$('lookupModal')!.classList.contains('hidden')) renderLookupModal();
    });
  });

  // 과제 검토 스냅샷 저장·불러오기·비우기
  $('btnSaveSnapshot')?.addEventListener('click', () => {
    const snap = buildWorkSnapshot({
      preset: state.currentPreset,
      dateFrom: ($('optDateFrom') as HTMLInputElement | null)?.value || '',
      dateTo: ($('optDateTo') as HTMLInputElement | null)?.value || '',
      excludedCatsA: Array.from(state.excludedCatsA)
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
          if (Array.isArray(meta.excludedCatsA)) state.excludedCatsA = new Set(meta.excludedCatsA);
          renderPresetUI(); renderCatMapList(); updateUnmappedBadge();
          metaMsg = ' (프리셋·기간·제외비목 함께 복원)';
        }
        if (state.result) runComparison();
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
      () => { clearWorkRecords(); if (state.result) runComparison(); showToast('모든 확인·검토 메모·수동매칭 기록이 비워졌습니다.', 'info'); },
      '체크만 해제 (메모 유지)',
      () => {
        Object.keys(state.reviews).forEach((k) => {
          const m = getMemo(k);
          if (m) state.reviews[k] = { checked: false, memo: m };
          else delete state.reviews[k];
        });
        saveWorkTemp();
        if (state.result) renderResultUI();
        showToast('확인 체크만 해제되었습니다. (검토 메모 유지)', 'info');
      }
    );
  });

  // 상단 버튼 및 단축키 (ESC · Ctrl+F)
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
      if ($('manualMatchModal') && !$('manualMatchModal')!.classList.contains('hidden')) {
        e.preventDefault();
        const el = $('manualMatchSearch') as HTMLInputElement | null;
        el?.focus(); el?.select(); return;
      }
      if ($('lookupModal') && !$('lookupModal')!.classList.contains('hidden')) {
        e.preventDefault();
        const el = $('lookupSearchInput') as HTMLInputElement | null;
        el?.focus(); el?.select(); return;
      }
      if (state.result && !$('resultSection')?.classList.contains('hidden')) {
        e.preventDefault();
        const el = $('detailSearchInput') as HTMLInputElement | null;
        el?.focus(); el?.select();
      }
    }
  });

  setTimeout(() => { void checkUpdate(true); }, 800);
}

initApp();
