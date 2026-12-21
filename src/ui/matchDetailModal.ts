import type { MatchedItem } from '../types';
import { saveWorkTemp, state } from '../state/store';
import { fmtWon } from '../utils/format';
import { $, escapeHtml, renderDateCopyBtn, renderVoucherCopyBtn, showToast } from '../utils/dom';

export function findMatchForItemKey(itemKey: string, side: 'A' | 'B'): MatchedItem | null {
  if (!state.result || !itemKey) return null;
  return state.result.matchedList.find((m) => {
    if (side === 'A') return m.keyA === itemKey || m.keyC === itemKey || (Array.isArray(m.keysA) && m.keysA.includes(itemKey));
    return m.keyB === itemKey || (Array.isArray(m.keysB) && m.keysB.includes(itemKey));
  }) || null;
}

export function openMatchDetailModal(matchKey: string): void {
  if (!state.result || !matchKey) return;
  const m = state.result.matchedList.find((x) => x.key === matchKey);
  if (!m) return;
  state.matchDetailKey = m.key;
  if ($('matchDetailStageBadge')) $('matchDetailStageBadge')!.textContent = m.stage;
  if ($('matchDetailSub')) $('matchDetailSub')!.textContent = `내부 ${fmtWon(m.amt)} ↔ 외부 ${fmtWon(m.amtB)}`;

  const allA = [...state.result.debitsA, ...state.result.creditsA];
  const allB = [...state.result.listB, ...state.result.returnsB, ...state.result.zeroListB];
  const mapA = new Map(allA.map((x) => [x.key, x]));
  const mapB = new Map(allB.map((x) => [x.key, x]));
  const keysA = Array.isArray(m.keysA) && m.keysA.length ? m.keysA : (m.keyA ? [m.keyA] : []);
  const keysB = Array.isArray(m.keysB) && m.keysB.length ? m.keysB : (m.keyB ? [m.keyB] : []);
  const itemsA = keysA.map((k) => mapA.get(k)).filter((x): x is NonNullable<typeof x> => Boolean(x));
  const creditItem = m.keyC ? mapA.get(m.keyC) : null;
  const itemsB = keysB.map((k) => mapB.get(k)).filter((x): x is NonNullable<typeof x> => Boolean(x));

  const cardsA = itemsA.map((a) => `
    <div class="p-3 rounded-xl border border-blue-200 bg-blue-50/40 flex items-start justify-between gap-3">
      <div class="space-y-0.5 min-w-0">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="font-bold text-blue-900">${escapeHtml(a.catA)}</span>
          <span class="text-slate-500 tabular-nums">${escapeHtml(a.date || '-')}</span>
          ${renderVoucherCopyBtn(a.voucher)}
        </div>
        <div class="text-slate-700">${escapeHtml(a.desc)}</div>
      </div>
      <div class="font-extrabold text-slate-900 tabular-nums whitespace-nowrap">${fmtWon(a.amt)}</div>
    </div>
  `);

  if (creditItem) {
    cardsA.push(`
      <div class="p-3 rounded-xl border border-purple-200 bg-purple-50/40 flex items-start justify-between gap-3">
        <div class="space-y-0.5 min-w-0">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 text-[10px] font-bold">차감 대변</span>
            <span class="font-bold text-purple-900">${escapeHtml(creditItem.catA)}</span>
            <span class="text-slate-500 tabular-nums">${escapeHtml(creditItem.date || '-')}</span>
            ${renderVoucherCopyBtn(creditItem.voucher)}
          </div>
          <div class="text-slate-700">${escapeHtml(creditItem.desc)}</div>
        </div>
        <div class="font-extrabold text-purple-800 tabular-nums whitespace-nowrap">-${fmtWon(creditItem.amt)}</div>
      </div>
    `);
  }

  const secA = cardsA.length ? cardsA.join('') : `<div class="p-3 rounded-xl border border-slate-200 bg-slate-50 text-slate-600">${escapeHtml(m.descA)}</div>`;
  const secB = m.isInternalOffset
    ? `<div class="p-3 rounded-xl border border-purple-200 bg-purple-50/40"><div class="font-bold text-purple-900">내부 대변 상쇄 건</div><div class="text-slate-700 mt-0.5">${escapeHtml(m.descB)} (${escapeHtml(m.dateB || '-')})</div></div>`
    : (itemsB.length
      ? itemsB.map((b) => `
          <div class="p-3 rounded-xl border border-emerald-200 bg-emerald-50/40 flex items-start justify-between gap-3">
            <div class="space-y-0.5 min-w-0">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="font-bold text-emerald-900">${escapeHtml(b.catB)}</span>
                ${renderDateCopyBtn(b.date, '')}
                ${b.regDate ? renderDateCopyBtn(b.regDate, '등록') : ''}
              </div>
              <div class="text-slate-700">${escapeHtml(b.desc)}</div>
            </div>
            <div class="text-right whitespace-nowrap tabular-nums">
              <div class="font-extrabold text-emerald-900">${fmtWon(b.amt)}</div>
              ${b.restoreAmt > 0 ? `<div class="text-[10px] font-bold text-rose-600">복원 ${fmtWon(b.restoreAmt)}</div>` : ''}
            </div>
          </div>
        `).join('')
      : `<div class="p-3 rounded-xl border border-slate-200 bg-slate-50 text-slate-600">${escapeHtml(m.descB)}</div>`);

  const cntA = itemsA.length + (creditItem ? 1 : 0);
  if ($('matchDetailBody')) {
    $('matchDetailBody')!.innerHTML = `
      <div class="space-y-2"><div class="font-extrabold text-blue-900">A. 내부 각계정원장 (${cntA || 1}건)</div>${secA}</div>
      <div class="space-y-2"><div class="font-extrabold text-emerald-900">${m.isInternalOffset ? 'B. 내부 상쇄 상대 내역' : `B. 외부 연구비 시스템 (${itemsB.length || 1}건)`}</div>${secB}</div>
    `;
  }
  $('matchDetailModal')?.classList.remove('hidden');
}

export function undoMatchByKey(
  matchKey: string,
  onRunComparison: () => void,
  onAfterRefreshLookup?: () => void
): void {
  if (!state.result || !matchKey) return;
  const m = state.result.matchedList.find((x) => x.key === matchKey);
  if (!m) return;
  const addUndone = (k: string) => { if (!state.undoneKeys.includes(k)) state.undoneKeys.push(k); };
  if (m.stageCode === 'MANUAL' && m.manualIdx != null) {
    state.manualPairs.splice(m.manualIdx, 1);
  } else if (m.stageCode === 'APPROVED') {
    state.approvedCross = state.approvedCross.filter((p) => !(p.keyA === m.keyA && p.keyB === m.keyB));
  } else if (Array.isArray(m.keysA) && Array.isArray(m.keysB) && m.keysA.length && m.keysB.length) {
    m.keysA.forEach((ka) => m.keysB!.forEach((kb) => addUndone(`${ka}|${kb}`)));
  } else if (m.keyA && m.keyB) {
    addUndone(`${m.keyA}|${m.keyB}`);
  }
  saveWorkTemp();
  $('matchDetailModal')?.classList.add('hidden');
  onRunComparison();
  if (onAfterRefreshLookup) onAfterRefreshLookup();
  showToast('매칭이 해제되었습니다.', 'info');
}
