import type { UnmappedSuggestion } from '../presets/presetManager';
import { getUnmappedSuggestions, savePresetsToStorage } from '../presets/presetManager';
import { state } from '../state/store';
import { $, escapeHtml } from '../utils/dom';
import { renderCatMapList, updateUnmappedBadge } from './uploadView';

let pendingRunAfterUnmapped = false;

export function updateUnmappedRowStyle(rowEl: HTMLElement): void {
  const chk = rowEl.querySelector<HTMLInputElement>('[data-unmap-check]');
  const sel = rowEl.querySelector<HTMLSelectElement>('[data-unmap-select]');
  const badge = rowEl.querySelector<HTMLElement>('[data-unmap-badge]');
  const rec = rowEl.dataset.unmapRec || '';
  const prev = rowEl.dataset.unmapPrev || '';
  const reason = rowEl.dataset.unmapReason || '';
  const isCheckedRow = Boolean(chk?.checked);
  const curVal = sel?.value || '';

  if (sel) sel.disabled = !isCheckedRow;
  rowEl.classList.remove('border-blue-200', 'bg-blue-50/30', 'border-amber-200', 'bg-amber-50/40', 'border-slate-200', 'bg-slate-50', 'opacity-55');
  if (!isCheckedRow) rowEl.classList.add('border-slate-200', 'bg-slate-50', 'opacity-55');
  else if (curVal && curVal !== prev) rowEl.classList.add('border-blue-200', 'bg-blue-50/30');
  else rowEl.classList.add('border-amber-200', 'bg-amber-50/40');

  if (badge) {
    if (!isCheckedRow) {
      badge.textContent = '대조 제외';
      badge.className = 'px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 border border-slate-300 text-[10px] font-bold whitespace-nowrap';
    } else if (curVal && curVal === rec) {
      badge.textContent = reason || '유사 항목 추천';
      badge.className = 'px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold whitespace-nowrap';
    } else if (curVal && curVal === prev) {
      badge.textContent = '기존 연결 유지';
      badge.className = 'px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold whitespace-nowrap';
    } else if (curVal) {
      badge.textContent = '직접 선택';
      badge.className = 'px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold whitespace-nowrap';
    } else {
      badge.textContent = '외부 미연계 유지';
      badge.className = 'px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-bold whitespace-nowrap';
    }
  }
}

export function openUnmappedModal(suggestions: UnmappedSuggestion[], fromRun = false): void {
  pendingRunAfterUnmapped = fromRun;
  const listEl = $('unmappedList');
  if (!listEl || !Array.isArray(suggestions)) return;
  $('btnSkipUnmappedRun')?.classList.toggle('hidden', !fromRun);

  const catsB = state.session.catsB;
  listEl.innerHTML = suggestions.map((s) => {
    const rec = s.recommendedB;
    const prev = s.currentMappedB;
    const keepOpt = prev && !catsB.includes(prev)
      ? [`<option value="${escapeHtml(prev)}" ${!rec ? 'selected' : ''}>기존 연결 유지 (${escapeHtml(prev)})</option>`]
      : [];
    const optsHtml = ['<option value="">(외부 미연계 · 내부 단독 유지)</option>']
      .concat(keepOpt)
      .concat(catsB.map((cB) => `<option value="${escapeHtml(cB)}" ${rec === cB ? 'selected' : ''}>${escapeHtml(cB)}${rec === cB ? ` ★ 추천 (${s.score}%)` : ''}</option>`))
      .join('');
    const promptLine = rec
      ? `<div class="text-[11px] text-blue-700 font-semibold mt-0.5">가장 유사한 <b>[${escapeHtml(rec)}]</b> 항목으로 연결할까요? <span class="text-slate-400">(${escapeHtml(s.reason)})</span></div>`
      : '<div class="text-[11px] text-amber-700 mt-0.5">외부 파일에 대응 후보가 없습니다. 직접 선택하거나 체크 해제해 제외하세요.</div>';
    const mismatchHint = s.isMismatch && prev
      ? `<div class="text-[10px] text-rose-600 font-semibold truncate mt-0.5">기존 프리셋: ${escapeHtml(prev)} (외부 0건)</div>`
      : '';
    return `
      <div data-unmap-row data-unmap-rec="${escapeHtml(rec)}" data-unmap-prev="${escapeHtml(prev)}" data-unmap-reason="${escapeHtml(s.reason)}" class="p-3 rounded-xl border ${rec ? 'border-blue-200 bg-blue-50/30' : 'border-amber-200 bg-amber-50/40'} text-xs space-y-2 transition">
        <div class="flex flex-wrap sm:flex-nowrap items-center gap-2.5">
          <label class="inline-flex items-start gap-2 min-w-0 sm:w-52 flex-shrink-0 cursor-pointer" title="체크 해제 시 이번 대조에서 제외됩니다">
            <input type="checkbox" data-unmap-check="${escapeHtml(s.catA)}" checked class="mt-0.5 rounded border-slate-300 text-blue-600 flex-shrink-0" />
            <div class="min-w-0">
              <div class="font-bold text-slate-900 truncate" title="${escapeHtml(s.catA)}">${escapeHtml(s.catA)}</div>
              ${mismatchHint}
            </div>
          </label>
          <span class="text-slate-400 font-bold hidden sm:inline">→</span>
          <select data-unmap-select="${escapeHtml(s.catA)}" class="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-100 disabled:text-slate-400">${optsHtml}</select>
          <span data-unmap-badge class="px-1.5 py-0.5 rounded ${rec ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-amber-50 text-amber-800 border-amber-200'} border text-[10px] font-bold whitespace-nowrap">${escapeHtml(rec ? (s.reason || '유사 추천') : '직접 선택')}</span>
        </div>
        ${promptLine}
      </div>
    `;
  }).join('');

  $('unmappedModal')?.classList.remove('hidden');
}

export function applyUnmappedModal(onRunComparison: () => void): void {
  const p = state.presets[state.currentPreset];
  const saveToPreset = Boolean(($('optSaveUnmappedToPreset') as HTMLInputElement | null)?.checked);
  $('unmappedList')?.querySelectorAll<HTMLElement>('[data-unmap-row]').forEach((row) => {
    const chk = row.querySelector<HTMLInputElement>('[data-unmap-check]');
    const sel = row.querySelector<HTMLSelectElement>('[data-unmap-select]');
    const cA = chk?.dataset.unmapCheck || '';
    if (!chk || !cA) return;
    if (chk.checked) {
      state.session.excludedCatsA.delete(cA);
      const val = sel ? sel.value : '';
      state.session.activeCatMap[cA] = val;
      if (saveToPreset && p && val) p.catMap[cA] = val;
    } else {
      state.session.excludedCatsA.add(cA);
    }
  });

  if (saveToPreset && p) {
    p.excludedCatsA = Array.from(state.session.excludedCatsA);
    p.savedAt = new Date().toISOString().slice(0, 10);
    savePresetsToStorage(state);
  }
  if ($('presetStatusBadge') && p) {
    $('presetStatusBadge')!.textContent = `${state.currentPreset} 적용 (${p.savedAt || '기본'})`;
  }
  renderCatMapList();
  updateUnmappedBadge();
  $('unmappedModal')?.classList.add('hidden');
  if (pendingRunAfterUnmapped || state.result) {
    pendingRunAfterUnmapped = false;
    onRunComparison();
  }
}

export function bindUnmappedEvents(onRunComparison: () => void): void {
  $('unmappedBadge')?.addEventListener('click', () => {
    const suggestions = getUnmappedSuggestions(state);
    if (suggestions.length > 0) openUnmappedModal(suggestions, false);
  });
  $('unmappedList')?.addEventListener('change', (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-unmap-row]');
    if (row) updateUnmappedRowStyle(row);
  });
  $('btnApplyUnmapped')?.addEventListener('click', () => applyUnmappedModal(onRunComparison));
  $('btnSkipUnmappedRun')?.addEventListener('click', () => {
    $('unmappedModal')?.classList.add('hidden');
    pendingRunAfterUnmapped = false;
    onRunComparison();
  });
}
