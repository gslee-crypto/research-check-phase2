import type { ActiveColKeys, HeaderDef, UploadedFile } from '../types';
import { STORAGE_PRESETS_KEY } from '../version';
import { clearWorkRecords, isCatIncluded, resetSessionAndView, state } from '../state/store';
import {
  autoDetectPresetFromHeadersB,
  buildCategoryMappingFromFiles,
  COL_HINTS_A,
  COL_HINTS_B,
  DEFAULT_PRESETS,
  getUnmappedSuggestions,
  isNoExternalCat,
  loadPresets,
  parseImportedPresetsFile,
  resolveCategoryMapping,
  resolveHeaderKey,
  sanitizePreset,
  savePresetsToStorage
} from '../presets/presetManager';
import { readUploadedFile } from '../core/parser';
import { normCat } from '../utils/format';
import { $, escapeHtml, showToast, triggerDownload } from '../utils/dom';
import { openConfirm } from './confirmModal';
import { openUnmappedModal } from './unmappedModal';
import { bindEnterSearch } from './modalUtils';

export function setSettingsDirty(dirty: boolean): void {
  state.session.settingsDirty = Boolean(dirty && state.result);
  const btn = $('btnRunCompare') as HTMLButtonElement | null;
  if (!btn) return;
  if (state.session.settingsDirty) {
    btn.textContent = '▶ 변경 설정으로 다시 대조';
    btn.className = 'px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-xs font-bold text-white shadow-sm transition';
  } else {
    btn.textContent = '▶ 대조 실행';
    btn.className = 'px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-xs font-bold text-white shadow-sm transition';
  }
}

export function updateRunButtonState(): void {
  const btn = $('btnRunCompare') as HTMLButtonElement | null;
  if (btn) btn.disabled = !(state.session.filesA.length && state.session.filesB.length);
}

export function getActiveColKeys(): ActiveColKeys {
  const p = state.presets[state.currentPreset] || DEFAULT_PRESETS['이지바로'];
  const s = state.session;
  const validVal = (
    elId: string,
    headers: HeaderDef[],
    savedName: string,
    hints: string[],
    allowNone = false,
    isAmtCol = false
  ): string => {
    const v = ($(elId) as HTMLSelectElement | null)?.value;
    if (allowNone && v === '') return '';
    if (v && headers.some((h) => h.key === v)) return v;
    return allowNone && !savedName ? '' : resolveHeaderKey(headers, savedName, hints, isAmtCol);
  };
  return {
    A: {
      date: validVal('colA_date', s.headersA, p.colNamesA.date, COL_HINTS_A.date),
      cat: validVal('colA_cat', s.headersA, p.colNamesA.cat, COL_HINTS_A.cat),
      desc: validVal('colA_desc', s.headersA, p.colNamesA.desc, COL_HINTS_A.desc),
      debit: validVal('colA_debit', s.headersA, p.colNamesA.debit, COL_HINTS_A.debit, false, true),
      credit: validVal('colA_credit', s.headersA, p.colNamesA.credit, COL_HINTS_A.credit, false, true),
      voucher: validVal('colA_voucher', s.headersA, p.colNamesA.voucher, COL_HINTS_A.voucher, true)
    },
    B: {
      date: validVal('colB_date', s.headersB, p.colNamesB.date, COL_HINTS_B.date),
      regDate: validVal('colB_regDate', s.headersB, p.colNamesB.regDate, COL_HINTS_B.regDate, true),
      cat: validVal('colB_cat', s.headersB, p.colNamesB.cat, COL_HINTS_B.cat),
      desc: validVal('colB_desc', s.headersB, p.colNamesB.desc, COL_HINTS_B.desc),
      amt: validVal('colB_amt', s.headersB, p.colNamesB.amt, COL_HINTS_B.amt, false, true),
      status: validVal('colB_status', s.headersB, p.colNamesB.status, COL_HINTS_B.status, true),
      restore: validVal('colB_restore', s.headersB, p.colNamesB.restore, COL_HINTS_B.restore, true)
    }
  };
}

export function renderFileListUI(): void {
  const s = state.session;
  (['A', 'B'] as const).forEach((side) => {
    const files = side === 'A' ? s.filesA : s.filesB;
    const totalRows = files.reduce((sum, f) => sum + f.rows.length, 0);
    const countEl = $(side === 'A' ? 'fileCountA' : 'fileCountB');
    const infoEl = $(side === 'A' ? 'headerInfoA' : 'headerInfoB');
    const listEl = $(side === 'A' ? 'fileListA' : 'fileListB');
    if (countEl) countEl.textContent = files.length ? `${files.length}개 (${totalRows.toLocaleString()}행)` : '0개';
    if (infoEl) infoEl.textContent = files.length ? `헤더 ${files[0].headerRowIdx}행 감지` : '';
    if (listEl) {
      const cls = side === 'A' ? 'bg-blue-50 text-blue-800 border-blue-200' : 'bg-emerald-50 text-emerald-800 border-emerald-200';
      listEl.innerHTML = files.map((f, i) => `
        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${cls}">
          <span>${escapeHtml(f.name)} (${f.rows.length}행)</span>
          <button type="button" data-remove-file="${side}:${i}" class="hover:text-rose-600 font-bold">✕</button>
        </span>
      `).join('');
    }
  });
  if ($('collapsedFilesA')) $('collapsedFilesA')!.textContent = s.filesA.map((f) => f.name).join(', ') || '-';
  if ($('collapsedFilesB')) $('collapsedFilesB')!.textContent = s.filesB.map((f) => f.name).join(', ') || '-';
}

export function rebuildSideAfterFileChange(side: 'A' | 'B'): void {
  const files = side === 'A' ? state.session.filesA : state.session.filesB;
  const seen = new Set<string>();
  const merged: HeaderDef[] = [];
  files.forEach((f) => {
    f.headers.forEach((h) => { if (!seen.has(h.key)) { seen.add(h.key); merged.push(h); } });
  });
  if (side === 'A') state.session.headersA = merged;
  else state.session.headersB = merged;
  renderFileListUI();
}

export function updateUnmappedBadge(): void {
  const badge = $('unmappedBadge');
  if (!badge) return;
  const unmapped = getUnmappedSuggestions(state);
  if (state.session.catsA.length && unmapped.length > 0) {
    badge.textContent = `미연결·유사확인 세세세목 ${unmapped.length}개 ✎`;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

export function renderCatMapList(): void {
  const listEl = $('catMapList');
  if (!listEl) return;
  const s = state.session;
  const q = state.view.catMapQuery.trim().toLowerCase();
  const selectedCount = s.catsA.filter((c) => isCatIncluded(c)).length;
  if ($('catMapSummary')) $('catMapSummary')!.textContent = `(선택 ${selectedCount} / 전체 ${s.catsA.length}개)`;
  if (!s.catsA.length) {
    listEl.innerHTML = '<div class="col-span-2 text-center text-slate-400 text-xs py-4">내부 원장 파일을 올리면 세세세목 목록이 자동으로 표시됩니다.</div>';
    return;
  }
  const catsBNorms = new Set(s.catsB.map(normCat).filter(Boolean));
  const filtered = s.catsA.filter((c) => !q || c.toLowerCase().includes(q));
  listEl.innerHTML = filtered.map((cA) => {
    const checked = isCatIncluded(cA);
    const curB = s.activeCatMap[cA] || '';
    const isBlankDefault = !curB && isNoExternalCat(state.currentPreset, cA);
    const blankLabel = isBlankDefault ? '(외부 미연계 · 기본 공란)' : '(미연결 · 내부 단독 유지)';
    const allOptionsB = Array.from(new Set([...s.catsB, ...(curB ? [curB] : [])])).sort((a, b) => a.localeCompare(b, 'ko'));
    const optsHtml = [`<option value="">${blankLabel}</option>`]
      .concat(allOptionsB.map((cB) => {
        const z = s.catsB.length > 0 && !catsBNorms.has(normCat(cB));
        return `<option value="${escapeHtml(cB)}" ${curB === cB ? 'selected' : ''}>${escapeHtml(cB)}${z ? ' (외부 0건)' : ''}</option>`;
      }))
      .join('');
    return `
      <div class="flex items-center gap-2 p-2 rounded-lg border ${checked ? 'border-slate-200 bg-white' : 'border-slate-100 bg-slate-50 opacity-60'} text-xs">
        <input type="checkbox" data-cat-check="${escapeHtml(cA)}" ${checked ? 'checked' : ''} class="rounded border-slate-300 text-blue-600 cursor-pointer" />
        <span class="font-bold text-slate-800 truncate w-40 flex-shrink-0" title="${escapeHtml(cA)}">${escapeHtml(cA)}</span>
        <span class="text-slate-400">→</span>
        <select data-cat-map="${escapeHtml(cA)}" class="flex-1 min-w-0 px-2 py-1 rounded border border-slate-300 bg-white text-xs text-slate-800">${optsHtml}</select>
      </div>
    `;
  }).join('');
}

export function renderPresetUI(): void {
  const sel = $('presetSelect') as HTMLSelectElement | null;
  if (sel) {
    sel.innerHTML = Object.keys(state.presets)
      .map((k) => `<option value="${escapeHtml(k)}" ${k === state.currentPreset ? 'selected' : ''}>${escapeHtml(k)}</option>`)
      .join('');
  }
  const p = state.presets[state.currentPreset] || DEFAULT_PRESETS['이지바로'];
  if ($('presetStatusBadge')) $('presetStatusBadge')!.textContent = `${state.currentPreset} 적용 (${p.savedAt || '기본'})`;

  const fillSelect = (elId: string, headers: HeaderDef[], savedName: string, hints: string[], allowNone = false, isAmtCol = false) => {
    const el = $(elId) as HTMLSelectElement | null;
    if (!el) return;
    const resolved = allowNone && !savedName ? '' : resolveHeaderKey(headers, savedName, hints, isAmtCol);
    const opts = allowNone ? ['<option value="">(사용 안 함)</option>'] : [];
    headers.forEach((h) => opts.push(`<option value="${escapeHtml(h.key)}" ${h.key === resolved ? 'selected' : ''}>${escapeHtml(h.label)}</option>`));
    if (!headers.length && savedName) opts.push(`<option value="${escapeHtml(savedName)}" selected>${escapeHtml(savedName)}</option>`);
    el.innerHTML = opts.join('');
  };

  const s = state.session;
  fillSelect('colA_date', s.headersA, p.colNamesA.date, COL_HINTS_A.date);
  fillSelect('colA_cat', s.headersA, p.colNamesA.cat, COL_HINTS_A.cat);
  fillSelect('colA_desc', s.headersA, p.colNamesA.desc, COL_HINTS_A.desc);
  fillSelect('colA_debit', s.headersA, p.colNamesA.debit, COL_HINTS_A.debit, false, true);
  fillSelect('colA_credit', s.headersA, p.colNamesA.credit, COL_HINTS_A.credit, false, true);
  fillSelect('colA_voucher', s.headersA, p.colNamesA.voucher, COL_HINTS_A.voucher, true);

  fillSelect('colB_date', s.headersB, p.colNamesB.date, COL_HINTS_B.date);
  fillSelect('colB_regDate', s.headersB, p.colNamesB.regDate, COL_HINTS_B.regDate, true);
  fillSelect('colB_cat', s.headersB, p.colNamesB.cat, COL_HINTS_B.cat);
  fillSelect('colB_desc', s.headersB, p.colNamesB.desc, COL_HINTS_B.desc);
  fillSelect('colB_amt', s.headersB, p.colNamesB.amt, COL_HINTS_B.amt, false, true);
  fillSelect('colB_status', s.headersB, p.colNamesB.status, COL_HINTS_B.status, true);
  fillSelect('colB_restore', s.headersB, p.colNamesB.restore, COL_HINTS_B.restore, true);

  if ($('optPrefixLen')) ($('optPrefixLen') as HTMLInputElement).value = String(p.options.prefixLen || 4);
  if ($('optRefundDays')) ($('optRefundDays') as HTMLInputElement).value = String(p.options.refundDays || 30);
  if ($('optLooseDesc')) ($('optLooseDesc') as HTMLInputElement).checked = p.options.looseDesc !== false;
  if ($('optEnableSubset')) ($('optEnableSubset') as HTMLInputElement).checked = p.options.enableSubset !== false;

  renderCatMapList();
  updateUnmappedBadge();
}

export function extractCategoriesAndBuildMapping(preserveSelection = true): { autoFixedCount: number } {
  const res = buildCategoryMappingFromFiles(state, getActiveColKeys(), preserveSelection);
  renderCatMapList();
  updateUnmappedBadge();
  return res;
}

export async function handleFilesUpload(fileList: FileList | null, side: 'A' | 'B'): Promise<void> {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  const hadFilesA = state.session.filesA.length > 0;
  const prevPreset = state.currentPreset;
  const hadResult = Boolean(state.result);
  const runBtn = $('btnRunCompare') as HTMLButtonElement | null;
  if (runBtn) { runBtn.disabled = true; runBtn.textContent = '⏳ 파일 읽는 중...'; }

  try {
    const parsedList: UploadedFile[] = [];
    for (const f of files) parsedList.push(await readUploadedFile(f, side));

    const target = side === 'A' ? state.session.filesA : state.session.filesB;
    let hasOverwrite = false;
    let loadedRowsSum = 0;
    parsedList.forEach((parsed) => {
      loadedRowsSum += parsed.rows.length;
      const dupIdx = target.findIndex((x) => x.name === parsed.name);
      if (dupIdx >= 0) { target[dupIdx] = parsed; hasOverwrite = true; }
      else target.push(parsed);
    });

    if (hadResult || hasOverwrite) clearWorkRecords();
    rebuildSideAfterFileChange(side);
    if (side === 'B' && state.session.filesB.length) autoDetectPresetFromHeadersB(state);
    renderPresetUI();

    const { autoFixedCount } = extractCategoriesAndBuildMapping(hadFilesA && state.currentPreset === prevPreset);
    if (state.result) { state.result = null; $('resultSection')?.classList.add('hidden'); }
    setSettingsDirty(false);

    if (loadedRowsSum === 0) {
      showToast(`${side === 'A' ? '내부' : '외부'} 파일에서 데이터 0행 감지 — 시트 구성을 확인해 주세요.`, 'warn');
    } else {
      const notes: string[] = [];
      if (autoFixedCount > 0) notes.push(`유사 표기 ${autoFixedCount}개 자동 보정`);
      if (hadResult || hasOverwrite) notes.push('이전 확인 기록 자동 초기화');
      showToast(`${side === 'A' ? '내부' : '외부'} 파일 ${files.length}개 로드 완료${notes.length ? ` (${notes.join(' · ')})` : ''}`, 'success');
    }
  } catch (err) {
    showToast(`파일 처리 오류: ${err instanceof Error ? err.message : String(err)}`, 'error');
  } finally {
    setSettingsDirty(false);
    updateRunButtonState();
  }
}

function bindDropZone(zoneId: string, inputId: string, side: 'A' | 'B'): void {
  const zone = $(zoneId);
  const input = $(inputId) as HTMLInputElement | null;
  if (!zone || !input) return;
  zone.addEventListener('click', () => input.click());
  input.addEventListener('change', (e) => {
    const target = e.target as HTMLInputElement;
    void handleFilesUpload(target.files, side);
    target.value = '';
  });
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('border-blue-500', 'bg-blue-50/50'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('border-blue-500', 'bg-blue-50/50'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('border-blue-500', 'bg-blue-50/50');
    if (e.dataTransfer?.files?.length) void handleFilesUpload(e.dataTransfer.files, side);
  });
}

export function bindUploadAndPresetEvents(onRunComparison: () => void, onResetModals: () => void): void {
  bindDropZone('dropZoneA', 'fileInputA', 'A');
  bindDropZone('dropZoneB', 'fileInputB', 'B');
  bindEnterSearch('catMapSearch', (v) => { state.view.catMapQuery = v; renderCatMapList(); });

  $('btnExpandUpload')?.addEventListener('click', () => {
    $('uploadExpanded')?.classList.remove('hidden');
    $('uploadCollapsedBar')?.classList.add('hidden');
  });

  $('presetSelect')?.addEventListener('change', (e) => {
    state.currentPreset = (e.target as HTMLSelectElement).value;
    renderPresetUI();
    extractCategoriesAndBuildMapping(false);
    if (state.result) {
      const unmapped = getUnmappedSuggestions(state);
      if (unmapped.length > 0) {
        setSettingsDirty(true);
        openUnmappedModal(unmapped, true);
      } else {
        onRunComparison();
      }
    }
  });

  $('btnToggleSettings')?.addEventListener('click', () => {
    const h = $('settingsPanel')?.classList.toggle('hidden');
    if ($('btnToggleSettings')) $('btnToggleSettings')!.textContent = h ? '⚙ 세부 설정 펼치기' : '⚙ 세부 설정 접기';
  });

  $('btnRunCompare')?.addEventListener('click', () => {
    if (state.session.catsA.length > 0 && state.session.catsA.every((c) => !isCatIncluded(c))) {
      showToast('선택된 세세세목이 없습니다. 세부 설정에서 대조할 비목을 선택해 주세요.', 'warn');
      return;
    }
    const suggestions = getUnmappedSuggestions(state);
    if (suggestions.length > 0) openUnmappedModal(suggestions, true);
    else onRunComparison();
  });

  $('btnResetAll')?.addEventListener('click', () => {
    openConfirm('전체 초기화', '업로드된 파일, 대조 결과 및 확인·메모·수동매칭 기록을 모두 초기화할까요?', '전체 초기화', () => {
      resetSessionAndView();
      clearWorkRecords();
      onResetModals();
      setSettingsDirty(false);
      ['detailSearchInput', 'optDateFrom', 'optDateTo', 'catMapSearch', 'manualMatchSearch', 'lookupSearchInput'].forEach((id) => {
        const el = $(id) as HTMLInputElement | null;
        if (el) el.value = '';
      });
      ['optDiffCatsOnly', 'optUncheckedCatsOnly'].forEach((id) => {
        const el = $(id) as HTMLInputElement | null;
        if (el) el.checked = false;
      });
      ['activePeriodBadge', 'activeSearchPill', 'activeFilterPill', 'detailSearchPendingHint'].forEach((id) => $(id)?.classList.add('hidden'));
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
    if (chk?.dataset.catCheck) {
      if (chk.checked) state.session.excludedCatsA.delete(chk.dataset.catCheck);
      else state.session.excludedCatsA.add(chk.dataset.catCheck);
      renderCatMapList(); updateUnmappedBadge(); setSettingsDirty(true);
      return;
    }
    const sel = t.closest<HTMLSelectElement>('[data-cat-map]');
    if (sel?.dataset.catMap) {
      state.session.activeCatMap[sel.dataset.catMap] = sel.value;
      updateUnmappedBadge(); setSettingsDirty(true);
    }
  });

  $('btnAutoMapCats')?.addEventListener('click', () => {
    const p = state.presets[state.currentPreset] || DEFAULT_PRESETS['이지바로'];
    state.session.catsA.forEach((cA) => {
      state.session.activeCatMap[cA] = resolveCategoryMapping(cA, state.currentPreset, p.catMap, state.session.catsB).mappedB;
    });
    renderCatMapList(); updateUnmappedBadge(); setSettingsDirty(true);
    showToast('스마트 비목 자동 매칭이 재적용되었습니다.', 'success');
  });
  $('btnSelectAllCats')?.addEventListener('click', () => { state.session.excludedCatsA.clear(); renderCatMapList(); updateUnmappedBadge(); setSettingsDirty(true); });
  $('btnDeselectAllCats')?.addEventListener('click', () => { state.session.excludedCatsA = new Set(state.session.catsA); renderCatMapList(); updateUnmappedBadge(); setSettingsDirty(true); });

  const clearPeriodFilter = () => {
    if ($('optDateFrom')) ($('optDateFrom') as HTMLInputElement).value = '';
    if ($('optDateTo')) ($('optDateTo') as HTMLInputElement).value = '';
    if (state.result) onRunComparison();
  };
  $('btnClearPeriod')?.addEventListener('click', clearPeriodFilter);
  $('btnClearPeriodBadge')?.addEventListener('click', clearPeriodFilter);

  $('btnSavePreset')?.addEventListener('click', () => {
    const p = state.presets[state.currentPreset];
    if (!p) return;
    const valOf = (id: string) => ($(id) as HTMLSelectElement | null)?.value || '';
    p.colNamesA = { date: valOf('colA_date'), cat: valOf('colA_cat'), desc: valOf('colA_desc'), debit: valOf('colA_debit'), credit: valOf('colA_credit'), voucher: valOf('colA_voucher') };
    p.colNamesB = { date: valOf('colB_date'), regDate: valOf('colB_regDate'), cat: valOf('colB_cat'), desc: valOf('colB_desc'), amt: valOf('colB_amt'), status: valOf('colB_status'), restore: valOf('colB_restore') };
    Object.keys(state.session.activeCatMap).forEach((cA) => { p.catMap[cA] = state.session.activeCatMap[cA] || ''; });
    p.excludedCatsA = Array.from(state.session.excludedCatsA);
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
        state.session.activeCatMap = {};
        renderPresetUI();
        extractCategoriesAndBuildMapping(false);
        if (state.result) onRunComparison();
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
      state.session.activeCatMap = {};
      renderPresetUI();
      extractCategoriesAndBuildMapping(false);
      if (state.result) onRunComparison();
      showToast('기본 프리셋으로 복원되었습니다.', 'info');
    });
  });
}
