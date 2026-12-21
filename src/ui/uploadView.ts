import type { ActiveColKeys, HeaderDef, UploadedFile } from '../types';
import { clearWorkRecords, isCatIncluded, state } from '../state/store';
import {
  autoDetectPresetFromHeadersB,
  buildCategoryMappingFromFiles,
  COL_HINTS_A,
  COL_HINTS_B,
  DEFAULT_PRESETS,
  getUnmappedSuggestions,
  isNoExternalCat,
  normCatStrict,
  resolveHeaderKey
} from '../presets/presetManager';
import { readUploadedFile } from '../core/parser';
import { $, escapeHtml, showToast } from '../utils/dom';

export function setSettingsDirty(dirty: boolean): void {
  state.settingsDirty = Boolean(dirty && state.result);
  const btn = $('btnRunCompare') as HTMLButtonElement | null;
  if (!btn) return;
  if (state.settingsDirty) {
    btn.textContent = '▶ 변경 설정으로 다시 대조';
    btn.className = 'px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-xs font-bold text-white shadow-sm transition';
  } else {
    btn.textContent = '▶ 대조 실행';
    btn.className = 'px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-xs font-bold text-white shadow-sm transition';
  }
}

export function updateRunButtonState(): void {
  const btn = $('btnRunCompare') as HTMLButtonElement | null;
  if (btn) btn.disabled = !(state.filesA.length && state.filesB.length);
}

export function getActiveColKeys(): ActiveColKeys {
  const p = state.presets[state.currentPreset] || DEFAULT_PRESETS['이지바로'];
  const validVal = (
    elId: string,
    headers: HeaderDef[],
    savedName: string,
    hints: string[],
    allowNone = false,
    isAmtCol = false
  ): string => {
    const el = $(elId) as HTMLSelectElement | null;
    const v = el?.value;
    if (allowNone && v === '') return '';
    if (v && headers.some((h) => h.key === v)) return v;
    return allowNone && !savedName ? '' : resolveHeaderKey(headers, savedName, hints, isAmtCol);
  };
  return {
    A: {
      date: validVal('colA_date', state.headersA, p.colNamesA.date, COL_HINTS_A.date),
      cat: validVal('colA_cat', state.headersA, p.colNamesA.cat, COL_HINTS_A.cat),
      desc: validVal('colA_desc', state.headersA, p.colNamesA.desc, COL_HINTS_A.desc),
      debit: validVal('colA_debit', state.headersA, p.colNamesA.debit, COL_HINTS_A.debit, false, true),
      credit: validVal('colA_credit', state.headersA, p.colNamesA.credit, COL_HINTS_A.credit, false, true),
      voucher: validVal('colA_voucher', state.headersA, p.colNamesA.voucher, COL_HINTS_A.voucher, true)
    },
    B: {
      date: validVal('colB_date', state.headersB, p.colNamesB.date, COL_HINTS_B.date),
      regDate: validVal('colB_regDate', state.headersB, p.colNamesB.regDate, COL_HINTS_B.regDate, true),
      cat: validVal('colB_cat', state.headersB, p.colNamesB.cat, COL_HINTS_B.cat),
      desc: validVal('colB_desc', state.headersB, p.colNamesB.desc, COL_HINTS_B.desc),
      amt: validVal('colB_amt', state.headersB, p.colNamesB.amt, COL_HINTS_B.amt, false, true),
      status: validVal('colB_status', state.headersB, p.colNamesB.status, COL_HINTS_B.status, true),
      restore: validVal('colB_restore', state.headersB, p.colNamesB.restore, COL_HINTS_B.restore, true)
    }
  };
}

export function renderFileListUI(): void {
  (['A', 'B'] as const).forEach((side) => {
    const files = side === 'A' ? state.filesA : state.filesB;
    const totalRows = files.reduce((s, f) => s + f.rows.length, 0);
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
  if ($('collapsedFilesA')) $('collapsedFilesA')!.textContent = state.filesA.map((f) => f.name).join(', ') || '-';
  if ($('collapsedFilesB')) $('collapsedFilesB')!.textContent = state.filesB.map((f) => f.name).join(', ') || '-';
}

export function rebuildSideAfterFileChange(side: 'A' | 'B'): void {
  const files = side === 'A' ? state.filesA : state.filesB;
  const seen = new Set<string>();
  const merged: HeaderDef[] = [];
  files.forEach((f) => {
    f.headers.forEach((h) => {
      if (!seen.has(h.key)) { seen.add(h.key); merged.push(h); }
    });
  });
  if (side === 'A') state.headersA = merged;
  else state.headersB = merged;
  renderFileListUI();
}

export function updateUnmappedBadge(): void {
  const badge = $('unmappedBadge');
  if (!badge) return;
  const unmapped = getUnmappedSuggestions(state);
  if (state.catsA.length && unmapped.length > 0) {
    badge.textContent = `미연결·유사확인 세세세목 ${unmapped.length}개 ✎`;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

export function renderCatMapList(): void {
  const listEl = $('catMapList');
  if (!listEl) return;
  const q = (state.catMapQuery || '').trim().toLowerCase();
  const selectedCount = state.catsA.filter((c) => isCatIncluded(c)).length;
  if ($('catMapSummary')) $('catMapSummary')!.textContent = `(선택 ${selectedCount} / 전체 ${state.catsA.length}개)`;
  if (!state.catsA.length) {
    listEl.innerHTML = '<div class="col-span-2 text-center text-slate-400 text-xs py-4">내부 원장 파일을 올리면 세세세목 목록이 자동으로 표시됩니다.</div>';
    return;
  }
  const catsBNorms = new Set(state.catsB.map(normCatStrict).filter(Boolean));
  const filtered = state.catsA.filter((c) => !q || c.toLowerCase().includes(q));
  listEl.innerHTML = filtered.map((cA) => {
    const checked = isCatIncluded(cA);
    const curB = state.activeCatMap[cA] || '';
    const isBlankDefault = !curB && isNoExternalCat(state.currentPreset, cA);
    const blankLabel = isBlankDefault ? '(외부 미연계 · 기본 공란)' : '(미연결 · 내부 단독 유지)';
    const allOptionsB = Array.from(new Set([...state.catsB, ...(curB ? [curB] : [])])).sort((a, b) => a.localeCompare(b, 'ko'));
    const optsHtml = [`<option value="">${blankLabel}</option>`]
      .concat(allOptionsB.map((cB) => {
        const z = state.catsB.length > 0 && !catsBNorms.has(normCatStrict(cB));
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

  const fillSelect = (
    elId: string,
    headers: HeaderDef[],
    savedName: string,
    hints: string[],
    allowNone = false,
    isAmtCol = false
  ) => {
    const el = $(elId) as HTMLSelectElement | null;
    if (!el) return;
    const resolved = allowNone && !savedName ? '' : resolveHeaderKey(headers, savedName, hints, isAmtCol);
    const opts = allowNone ? ['<option value="">(사용 안 함)</option>'] : [];
    headers.forEach((h) => {
      opts.push(`<option value="${escapeHtml(h.key)}" ${h.key === resolved ? 'selected' : ''}>${escapeHtml(h.label)}</option>`);
    });
    if (!headers.length && savedName) {
      opts.push(`<option value="${escapeHtml(savedName)}" selected>${escapeHtml(savedName)}</option>`);
    }
    el.innerHTML = opts.join('');
  };

  fillSelect('colA_date', state.headersA, p.colNamesA.date, COL_HINTS_A.date);
  fillSelect('colA_cat', state.headersA, p.colNamesA.cat, COL_HINTS_A.cat);
  fillSelect('colA_desc', state.headersA, p.colNamesA.desc, COL_HINTS_A.desc);
  fillSelect('colA_debit', state.headersA, p.colNamesA.debit, COL_HINTS_A.debit, false, true);
  fillSelect('colA_credit', state.headersA, p.colNamesA.credit, COL_HINTS_A.credit, false, true);
  fillSelect('colA_voucher', state.headersA, p.colNamesA.voucher, COL_HINTS_A.voucher, true);

  fillSelect('colB_date', state.headersB, p.colNamesB.date, COL_HINTS_B.date);
  fillSelect('colB_regDate', state.headersB, p.colNamesB.regDate, COL_HINTS_B.regDate, true);
  fillSelect('colB_cat', state.headersB, p.colNamesB.cat, COL_HINTS_B.cat);
  fillSelect('colB_desc', state.headersB, p.colNamesB.desc, COL_HINTS_B.desc);
  fillSelect('colB_amt', state.headersB, p.colNamesB.amt, COL_HINTS_B.amt, false, true);
  fillSelect('colB_status', state.headersB, p.colNamesB.status, COL_HINTS_B.status, true);
  fillSelect('colB_restore', state.headersB, p.colNamesB.restore, COL_HINTS_B.restore, true);

  const prefixEl = $('optPrefixLen') as HTMLInputElement | null;
  const refundEl = $('optRefundDays') as HTMLInputElement | null;
  const looseEl = $('optLooseDesc') as HTMLInputElement | null;
  const subEl = $('optEnableSubset') as HTMLInputElement | null;
  if (prefixEl) prefixEl.value = String(p.options.prefixLen || 4);
  if (refundEl) refundEl.value = String(p.options.refundDays || 30);
  if (looseEl) looseEl.checked = p.options.looseDesc !== false;
  if (subEl) subEl.checked = p.options.enableSubset !== false;

  renderCatMapList();
  updateUnmappedBadge();
}

export function extractCategoriesAndBuildMapping(preserveSelection = true): { autoFixedCount: number } {
  const cols = getActiveColKeys();
  const res = buildCategoryMappingFromFiles(state, cols, preserveSelection);
  renderCatMapList();
  updateUnmappedBadge();
  return res;
}

export async function handleFilesUpload(fileList: FileList | null, side: 'A' | 'B'): Promise<void> {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  const hadFilesA = state.filesA.length > 0;
  const prevPreset = state.currentPreset;
  const hadResult = Boolean(state.result);
  const runBtn = $('btnRunCompare') as HTMLButtonElement | null;
  if (runBtn) { runBtn.disabled = true; runBtn.textContent = '⏳ 파일 읽는 중...'; }

  try {
    const parsedList: UploadedFile[] = [];
    for (const f of files) parsedList.push(await readUploadedFile(f, side));

    const target = side === 'A' ? state.filesA : state.filesB;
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
    if (side === 'B' && state.filesB.length) autoDetectPresetFromHeadersB(state);
    renderPresetUI();

    const preserveSelection = hadFilesA && state.currentPreset === prevPreset;
    const { autoFixedCount } = extractCategoriesAndBuildMapping(preserveSelection);

    if (state.result) {
      state.result = null;
      $('resultSection')?.classList.add('hidden');
    }
    setSettingsDirty(false);

    if (loadedRowsSum === 0) {
      showToast(`${side === 'A' ? '내부' : '외부'} 파일에서 데이터 0행 감지 — 시트 구성을 확인해 주세요.`, 'warn');
    } else {
      const notes: string[] = [];
      if (autoFixedCount > 0) notes.push(`유사 표기 ${autoFixedCount}개 자동 보정`);
      if (hadResult || hasOverwrite) notes.push('이전 확인 기록 자동 초기화');
      const suffix = notes.length ? ` (${notes.join(' · ')})` : '';
      showToast(`${side === 'A' ? '내부' : '외부'} 파일 ${files.length}개 로드 완료${suffix}`, 'success');
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    showToast(`파일 처리 오류: ${msg}`, 'error');
  } finally {
    setSettingsDirty(false);
    updateRunButtonState();
  }
}

export function bindDropZone(zoneId: string, inputId: string, side: 'A' | 'B'): void {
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
