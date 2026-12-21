import type { CheckItem } from '../types';
import { state } from '../state/store';
import { fmtWon, normCat } from '../utils/format';
import { $, escapeHtml, renderDateCopyBtn, renderVoucherCopyBtn } from '../utils/dom';

/** Enter 키 기반 검색 입력 공통 바인더 (조합 중 오동작 방지) */
export function bindEnterSearch(elId: string, onSearch: (val: string) => void): void {
  const el = $(elId) as HTMLInputElement | null;
  if (!el) return;
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      onSearch(el.value);
    }
  });
}

/** 기준 항목과 연결된 상대방 비목 정규화 Set 생성 */
export function buildLinkedNorms(item: CheckItem, wantB: boolean): Set<string> {
  const linked = new Set<string>();
  const { activeCatMap, catsA } = state.session;
  if (wantB) {
    const m = normCat(item.catB || (item.catA ? activeCatMap[item.catA] : ''));
    if (m) linked.add(m);
  } else {
    const bn = normCat(item.catB || '');
    catsA.forEach((cA) => {
      if (normCat(activeCatMap[cA] || '') === bn) linked.add(normCat(cA));
    });
  }
  return linked;
}

/** 모달 상단 기준 항목 요약 배너 + 결의번호/일자 원클릭 복사 버튼 */
export function renderBaseItemBanner(item: CheckItem): string {
  const isExt = item.type === 'ONLY_B' || item.type === 'RETURN_B';
  const copyBtn = item.voucher
    ? renderVoucherCopyBtn(item.voucher)
    : (isExt ? renderDateCopyBtn(item.dateB || item.date, '') + (item.regDateB ? ' ' + renderDateCopyBtn(item.regDateB, '등록') : '') : '');
  return `<span>기준: [${escapeHtml(item.catA || item.catB)}] ${escapeHtml(item.date || '-')} · ${escapeHtml(item.desc)} · <b>${fmtWon(item.amt)}</b></span>${copyBtn}`;
}

/** 모달 비목 드롭다운 옵션 일괄 생성 (연결 비목 ★ 우선 정렬) */
export function renderCatFilterOptions(
  selectEl: HTMLSelectElement | null,
  catCounts: Map<string, number>,
  totalCount: number,
  linkedNorms: Set<string>,
  currentFilter: string,
  allLabel: string
): void {
  if (!selectEl) return;
  const sorted = Array.from(catCounts.keys()).sort((a, b) => {
    const la = linkedNorms.has(normCat(a)) ? 0 : 1;
    const lb = linkedNorms.has(normCat(b)) ? 0 : 1;
    return la !== lb ? la - lb : a.localeCompare(b, 'ko');
  });
  selectEl.innerHTML = [`<option value="ALL">전체 ${allLabel} (${totalCount}건)</option>`]
    .concat(
      sorted.map(
        (k) => `<option value="${escapeHtml(k)}" ${currentFilter === k ? 'selected' : ''}>${linkedNorms.has(normCat(k)) ? '★연결 · ' : ''}${escapeHtml(k)} (${catCounts.get(k)}건)</option>`
      )
    )
    .join('');
}

/** 비목 드롭다운 ↔ '연결 비목만' 체크박스 상호 배타 바인딩 */
export function bindMutualExclusiveCatFilter(
  selectId: string,
  linkedCheckId: string,
  getCtx: () => { catFilter: string; linkedOnly: boolean } | null,
  onRender: () => void
): void {
  $(selectId)?.addEventListener('change', (e) => {
    const ctx = getCtx();
    if (!ctx) return;
    ctx.catFilter = (e.target as HTMLSelectElement).value || 'ALL';
    if (ctx.catFilter !== 'ALL') {
      ctx.linkedOnly = false;
      const chk = $(linkedCheckId) as HTMLInputElement | null;
      if (chk) chk.checked = false;
    }
    onRender();
  });

  $(linkedCheckId)?.addEventListener('change', (e) => {
    const ctx = getCtx();
    if (!ctx) return;
    ctx.linkedOnly = (e.target as HTMLInputElement).checked;
    if (ctx.linkedOnly) {
      ctx.catFilter = 'ALL';
      const sel = $(selectId) as HTMLSelectElement | null;
      if (sel) sel.value = 'ALL';
    }
    onRender();
  });
}
