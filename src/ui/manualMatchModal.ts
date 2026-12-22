import type { CheckItem } from '../types';
import { createManualPair, saveWorkTemp, state } from '../state/store';
import { diffDays, fmtWon, getMinDateGap, normCat } from '../utils/format';
import { compareDateStr, compareKorean, sortArrow, toggleSort, type SortDir } from '../utils/sort';
import { $, escapeHtml, renderDateCopyBtn, renderVoucherCopyBtn, showToast } from '../utils/dom';
import { matchesSearch } from './detailTable';
import { openConfirm } from './confirmModal';
import {
  bindEnterSearch,
  bindMutualExclusiveCatFilter,
  buildLinkedNorms,
  renderBaseItemBanner,
  renderCatFilterOptions
} from './modalUtils';

export type ManualMatchOpenMode = 'DEFAULT' | 'OFFSET';

interface ManualMatchCtx {
  item: CheckItem;
  wantB: boolean;
  offsetMode: boolean;
  linkedNorms: Set<string>;
  catFilter: string;
  linkedOnly: boolean;
  days30: boolean;
  searchQuery: string;
  sortCol: string;
  sortDir: SortDir;
  selectedKeys: Set<string>;
  recommendedKeys: Set<string>;
}

let ctx: ManualMatchCtx | null = null;

export function clearManualMatchCtx(): void {
  ctx = null;
}

export function openManualMatchModal(
  item: CheckItem,
  preselectKeys: string[] = [],
  mode: ManualMatchOpenMode = 'DEFAULT'
): void {
  const offsetMode = mode === 'OFFSET';
  const wantB = offsetMode
    ? false
    : (item.type === 'ONLY_A' || item.type === 'CAT_MISMATCH' || item.type === 'CREDIT_A');
  const linkedNorms = offsetMode
    ? new Set<string>(item.catA ? [normCat(item.catA)] : [])
    : buildLinkedNorms(item, wantB);
  const cleanPre = preselectKeys.filter((k) => k && k !== item.key);

  ctx = {
    item,
    wantB,
    offsetMode,
    linkedNorms,
    catFilter: 'ALL',
    linkedOnly: false,
    days30: false,
    searchQuery: '',
    sortCol: '',
    sortDir: 'asc',
    selectedKeys: new Set(cleanPre),
    recommendedKeys: new Set(cleanPre)
  };

  if ($('manualMatchTitle')) {
    if (offsetMode) {
      $('manualMatchTitle')!.textContent = cleanPre.length > 0
        ? `추론 후보 수동 내부 상쇄 (${cleanPre.length}건 자동 선택)`
        : '수동 내부 상쇄 대상 선택 (내부 차변 ↔ 대변)';
    } else {
      $('manualMatchTitle')!.textContent = cleanPre.length > 0
        ? `추론 후보 수동 매칭 (${cleanPre.length}건 자동 선택)`
        : (item.type === 'CAT_MISMATCH' ? '다른 건 수동 매칭 선택' : '수동 매칭 대상 선택');
    }
  }
  if ($('manualMatchBaseInfo')) $('manualMatchBaseInfo')!.innerHTML = renderBaseItemBanner(item);
  if ($('manualMatchSearch')) ($('manualMatchSearch') as HTMLInputElement).value = '';
  if ($('manualMatchLinkedOnly')) ($('manualMatchLinkedOnly') as HTMLInputElement).checked = false;
  if ($('manualMatchDays30')) ($('manualMatchDays30') as HTMLInputElement).checked = false;

  renderManualMatchCandidates();
  $('manualMatchModal')?.classList.remove('hidden');
}

function updateManualMatchFooter(visibleCands: CheckItem[]): void {
  const footer = $('manualMatchFooter');
  if (!ctx || !footer || !state.result) return;
  const selCount = ctx.selectedKeys.size;
  if (selCount === 0) { footer.classList.add('hidden'); return; }

  const visibleSet = new Set(visibleCands.map((x) => x.key));
  let sum = 0;
  let hiddenSel = 0;
  ctx.selectedKeys.forEach((k) => {
    const item = state.result!.index.checkByKey.get(k);
    if (item) sum += Math.abs(item.amt);
    if (!visibleSet.has(k)) hiddenSel++;
  });

  const baseAbs = Math.abs(ctx.item.amt);
  const diff = baseAbs - sum;
  const diffBadge = diff === 0
    ? '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-extrabold text-[11px]">✔ 금액 일치</span>'
    : `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-extrabold text-[11px]">차액 ${fmtWon(diff)}</span>`;
  const hiddenNote = hiddenSel > 0 ? `<span class="text-amber-700 font-bold">(필터로 숨겨진 선택 ${hiddenSel}건 포함)</span>` : '';

  if ($('manualMatchSumInfo')) {
    $('manualMatchSumInfo')!.innerHTML = `<span>기준: <b>${fmtWon(baseAbs)}</b></span><span>선택 합계 (${selCount}건): <b class="text-blue-700">${fmtWon(sum)}</b></span>${diffBadge}${hiddenNote}`;
  }
  if ($('btnCommitManualMulti')) {
    $('btnCommitManualMulti')!.textContent = ctx.offsetMode
      ? `선택한 ${selCount}건 일괄 내부 상쇄`
      : `선택한 ${selCount}건 일괄 매칭`;
  }
  footer.classList.remove('hidden');
}

export function renderManualMatchCandidates(): void {
  if (!ctx || !state.result) return;
  const c = ctx;
  const base = c.item;
  const wantB = c.wantB;
  const isReturnMode = !c.offsetMode && (base.type === 'CREDIT_A' || base.type === 'RETURN_B');

  const allCands = state.result.checkList.filter((x) => {
    if (x.key === base.key) return false;
    if (c.offsetMode) return base.type === 'ONLY_A' ? x.type === 'CREDIT_A' : x.type === 'ONLY_A';
    if (isReturnMode) return base.type === 'CREDIT_A' ? x.type === 'RETURN_B' : x.type === 'CREDIT_A';
    return wantB ? (x.type === 'ONLY_B' || x.type === 'CAT_MISMATCH') : (x.type === 'ONLY_A' || x.type === 'CAT_MISMATCH');
  });

  const getCandCat = (x: CheckItem) => (wantB ? (x.catB || x.catA || '') : (x.catA || x.catB || ''));
  const isLinked = (x: CheckItem) => c.linkedNorms.has(normCat(getCandCat(x)));
  const isRec = (x: CheckItem) => c.recommendedKeys.has(x.key);

  const catCounts = new Map<string, number>();
  let linkedCnt = 0;
  allCands.forEach((x) => {
    const k = getCandCat(x);
    catCounts.set(k, (catCounts.get(k) || 0) + 1);
    if (isLinked(x)) linkedCnt++;
  });

  $('manualMatchLinkedWrap')?.classList.toggle('hidden', c.linkedNorms.size === 0);
  if ($('manualMatchLinkedText')) {
    $('manualMatchLinkedText')!.textContent = c.offsetMode ? `동일 비목만 (${linkedCnt}건)` : `연결 비목만 (${linkedCnt}건)`;
  }
  renderCatFilterOptions(
    $('manualMatchCatFilter') as HTMLSelectElement | null,
    catCounts, allCands.length, c.linkedNorms, c.catFilter, wantB ? '외부 항목' : '세세세목'
  );

  const q = c.searchQuery.trim().toLowerCase();
  const cands = allCands.filter((x) => {
    if (c.linkedOnly && !isLinked(x)) return false;
    if (c.catFilter !== 'ALL' && getCandCat(x) !== c.catFilter) return false;
    if (c.days30) {
      const gap = wantB
        ? getMinDateGap(base, { date: x.dateB || x.date, regDate: x.regDateB })
        : getMinDateGap(x, { date: base.dateB || base.date, regDate: base.regDateB });
      if (gap > 30) return false;
    }
    return !q || matchesSearch(x, q);
  });

  const baseAbs = Math.abs(base.amt);
  cands.sort((a, b) => {
    if (c.sortCol) {
      const dir = c.sortDir === 'asc' ? 1 : -1;
      if (c.sortCol === 'amt') return (Math.abs(a.amt) - Math.abs(b.amt)) * dir;
      if (c.sortCol === 'date') return compareDateStr(a.date, b.date) * dir;
      if (c.sortCol === 'cat') return compareKorean(getCandCat(a), getCandCat(b)) * dir;
    }
    const ra = isRec(a) ? 0 : 1;
    const rb = isRec(b) ? 0 : 1;
    if (ra !== rb) return ra - rb;
    const la = isLinked(a) ? 0 : 1;
    const lb = isLinked(b) ? 0 : 1;
    if (la !== lb) return la - lb;
    const da = Math.abs(Math.abs(a.amt) - baseAbs);
    const db = Math.abs(Math.abs(b.amt) - baseAbs);
    return da !== db ? da - db : diffDays(a.date, base.date) - diffDays(b.date, base.date);
  });

  const existingManuals = state.result.matchedList.filter((m) => {
    if (m.stageCode !== 'MANUAL') return false;
    if (c.offsetMode) return m.isInternalOffset && (!q || matchesSearch(m, q));
    return !m.isInternalOffset && Boolean(m.isReturnManual) === isReturnMode && (!q || matchesSearch(m, q));
  });

  const hintEl = $('manualMatchHint');
  if (hintEl) {
    if (c.recommendedKeys.size > 0) {
      hintEl.textContent = c.offsetMode
        ? `💡 내부 동일 금액 상쇄 후보 ${c.recommendedKeys.size}건이 최상단에 자동 선택되었습니다. 확인 후 일괄 내부 상쇄를 진행하세요.`
        : `💡 원인 추론 후보 ${c.recommendedKeys.size}건이 최상단에 자동 선택되었습니다. 하단 합계와 차액을 확인한 뒤 [선택한 ${c.recommendedKeys.size}건 일괄 매칭] 버튼을 누르세요.`;
      hintEl.classList.remove('hidden');
    } else if (c.offsetMode) {
      hintEl.textContent = '💡 자동 내부 상쇄는 오매칭 방지를 위해 꺼져 있습니다. 실제 취소·반납 관계가 확인된 내부 차변↔대변만 직접 선택해 상쇄하세요.';
      hintEl.classList.remove('hidden');
    } else if (cands.some((x) => Math.abs(x.amt) > baseAbs)) {
      hintEl.textContent = '💡 여러 건을 묶으려면 합계(1건) 쪽 행에서 [수동 매칭]을 눌러 여러 건을 체크하거나, 아래 기존 수동 매칭 그룹에 [+ 추가]하세요.';
      hintEl.classList.remove('hidden');
    } else {
      hintEl.classList.add('hidden');
    }
  }

  const arrow = (col: string) => sortArrow(c.sortCol, c.sortDir, col);
  const allVisibleChecked = cands.length > 0 && cands.every((x) => c.selectedKeys.has(x.key));
  const thead = $('manualMatchThead');
  const tbody = $('manualMatchTbody');
  if (!thead || !tbody) return;

  thead.innerHTML = `<tr><th class="px-3 py-2 text-center w-9"><input id="manualMatchCheckAll" type="checkbox" ${allVisibleChecked ? 'checked' : ''} class="rounded border-slate-300 text-blue-600 cursor-pointer" title="현재 목록 전체 선택"></th><th class="px-3 py-2 text-left sortable" data-mm-sort="date">${wantB ? '이체 / 등록일자' : '발의일자'}${arrow('date')}</th><th class="px-3 py-2 text-left sortable" data-mm-sort="cat">${wantB ? '외부 항목' : '세세세목'}${arrow('cat')}</th><th class="px-3 py-2 text-left">적요 / 품목</th><th class="px-3 py-2 text-right sortable" data-mm-sort="amt">금액${arrow('amt')}</th><th class="px-3 py-2 text-center">선택</th></tr>`;

  const rowsHtml = cands.map((x) => {
    const checked = c.selectedKeys.has(x.key);
    const rec = isRec(x);
    const recTag = rec ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 border border-violet-300 text-[10px] font-extrabold">💡 추론 후보</span>' : '';
    const linkedTag = isLinked(x) ? `<span class="ml-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">${c.offsetMode ? '동일비목' : '연결'}</span>` : '';
    const typeTag = c.offsetMode
      ? (x.type === 'CREDIT_A'
        ? '<span class="mr-1 px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200 text-[10px] font-bold">대변</span>'
        : '<span class="mr-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">차변</span>')
      : '';
    const dateHtml = wantB
      ? `<div>${renderDateCopyBtn(x.dateB || x.date, '') || '-'}</div>${x.regDateB ? `<div class="mt-0.5">${renderDateCopyBtn(x.regDateB, '등록')}</div>` : ''}`
      : escapeHtml(x.date || '-');
    const voucherHtml = !wantB ? renderVoucherCopyBtn(x.voucher) : '';
    const restoreTag = wantB && x.restoreAmt > 0 ? `<div class="text-[10px] font-bold text-rose-600">복원 ${fmtWon(x.restoreAmt)}</div>` : '';
    const rowCls = rec && checked ? 'bg-violet-50/70' : (checked ? 'bg-blue-50/70' : 'hover:bg-blue-50/40');
    return `<tr class="${rowCls}"><td class="px-3 py-2 text-center"><input type="checkbox" data-mm-check="${escapeHtml(x.key)}" ${checked ? 'checked' : ''} class="rounded border-slate-300 text-blue-600 cursor-pointer"></td><td class="px-3 py-2 whitespace-nowrap tabular-nums">${dateHtml}</td><td class="px-3 py-2 whitespace-nowrap font-semibold">${typeTag}${escapeHtml(getCandCat(x))}${recTag}${linkedTag}</td><td class="px-3 py-2">${escapeHtml(wantB ? (x.descB || x.desc) : x.desc)}${voucherHtml}</td><td class="px-3 py-2 text-right whitespace-nowrap tabular-nums font-bold ${Math.abs(x.amt) === baseAbs ? 'text-emerald-700' : 'text-slate-700'}"><div>${fmtWon(x.amt)}</div>${restoreTag}</td><td class="px-3 py-2 text-center"><button type="button" data-pick-one="${escapeHtml(x.key)}" class="px-2.5 py-1 rounded ${c.offsetMode ? 'bg-purple-600 hover:bg-purple-700' : 'bg-blue-600 hover:bg-blue-700'} text-white text-[11px] font-bold">${c.offsetMode ? '상쇄' : '선택'}</button></td></tr>`;
  });

  if (existingManuals.length) {
    const groupTitle = c.offsetMode ? '기존 수동 내부 상쇄 그룹에 추가 합류' : '기존 수동 매칭 그룹에 추가 합류';
    rowsHtml.push(`<tr class="bg-slate-100"><td colspan="6" class="px-3 py-1.5 text-[11px] font-extrabold text-slate-600">${groupTitle} (${existingManuals.length}건)</td></tr>`);
    existingManuals.forEach((m) => {
      const dateHtml = wantB ? `<div>${renderDateCopyBtn(m.dateB || m.regDateB, '') || '-'}</div>` : escapeHtml(m.date || '-');
      const sumBOrC = m.isInternalOffset
        ? (m.keysB || []).reduce((s, k) => s + (state.result!.index.itemAByKey.get(k)?.amt || 0), 0)
        : (m.amtB || 0);
      const grpDiff = (m.amt || 0) - sumBOrC;
      const diffTag = grpDiff === 0
        ? '<div class="text-[10px] font-bold text-emerald-700">금액 일치</div>'
        : `<div class="text-[10px] font-bold text-rose-600">잔여 차액 ${fmtWon(grpDiff)}</div>`;
      rowsHtml.push(`<tr class="bg-emerald-50/30 hover:bg-emerald-50/70"><td class="px-3 py-2 text-center text-emerald-700 font-bold">기존</td><td class="px-3 py-2 whitespace-nowrap tabular-nums">${dateHtml}</td><td class="px-3 py-2 whitespace-nowrap font-bold text-emerald-900">${escapeHtml(wantB ? m.catB : m.catA)} <span class="text-[10px] text-slate-500">(${escapeHtml(m.stage)})</span></td><td class="px-3 py-2">${escapeHtml(wantB ? m.descB : m.descA)}${!wantB ? renderVoucherCopyBtn(m.voucher) : ''}</td><td class="px-3 py-2 text-right whitespace-nowrap tabular-nums font-bold text-slate-800"><div>${fmtWon(wantB ? m.amtB : m.amt)}</div>${diffTag}</td><td class="px-3 py-2 text-center whitespace-nowrap"><div class="inline-flex items-center gap-1"><button type="button" data-append-manual="${escapeHtml(m.manualId || String(m.manualIdx ?? ''))}" class="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold">+ 추가</button><button type="button" data-action="view-match-detail" data-match-key="${escapeHtml(m.key)}" class="px-2 py-1 rounded border border-emerald-200 bg-white hover:bg-emerald-100 text-emerald-700 text-[11px] font-semibold">상세</button></div></td></tr>`);
    });
  }

  tbody.innerHTML = rowsHtml.length
    ? rowsHtml.join('')
    : '<tr><td colspan="6" class="px-3 py-8 text-center text-slate-400">조건에 맞는 후보가 없습니다. 상단 필터(±30일 · 연결/동일 비목만)를 해제해 보세요.</td></tr>';
  updateManualMatchFooter(cands);
}

export function commitManualMatch(pickedKeys: string[], onRunComparison: () => void): void {
  if (!ctx || !state.result || !pickedKeys.length) return;
  const c = ctx;
  const base = c.item;
  const isRet = !c.offsetMode && (base.type === 'CREDIT_A' || base.type === 'RETURN_B');
  const picked = pickedKeys
    .map((k) => state.result!.index.checkByKey.get(k))
    .filter((x): x is CheckItem => Boolean(x));
  if (!picked.length) return;

  const doApply = () => {
    let keysA: string[] = [];
    let keysB: string[] = [];
    if (c.offsetMode) {
      keysA = base.type === 'ONLY_A' ? [base.keyA] : picked.map((x) => x.keyA).filter(Boolean);
      keysB = base.type === 'CREDIT_A' ? [base.keyA] : picked.map((x) => x.keyA).filter(Boolean);
    } else if (isRet) {
      keysA = base.type === 'CREDIT_A' ? [base.keyA] : picked.map((x) => x.keyA).filter(Boolean);
      keysB = base.type === 'RETURN_B' ? [base.keyB] : picked.map((x) => x.keyB).filter(Boolean);
    } else if (base.type === 'ONLY_B') {
      keysA = picked.map((x) => x.keyA).filter(Boolean);
      keysB = [base.keyB];
    } else {
      keysA = [base.keyA];
      keysB = picked.map((x) => x.keyB).filter(Boolean);
    }
    if (keysA.length && keysB.length) {
      const kind = c.offsetMode ? 'OFFSET' : (isRet ? 'RETURN' : 'NORMAL');
      state.work.manualPairs.push(createManualPair(keysA, keysB, kind));
      saveWorkTemp();
      $('manualMatchModal')?.classList.add('hidden');
      onRunComparison();
      showToast(
        c.offsetMode
          ? `수동 내부 상쇄(${keysA.length}:${keysB.length})가 연결되었습니다.`
          : `수동 매칭(${keysA.length}:${keysB.length})이 연결되었습니다.`,
        'success'
      );
    }
  };

  const diff = Math.abs(base.amt) - picked.reduce((s, x) => s + Math.abs(x.amt), 0);
  if (diff !== 0) {
    openConfirm(
      '차액 확인',
      `기준 금액과 선택 합계 사이에 ${fmtWon(diff)} 차액이 있습니다.\n그래도 ${c.offsetMode ? '수동 내부 상쇄' : '수동 매칭'}를 연결할까요?`,
      '그대로 연결',
      doApply
    );
  } else {
    doApply();
  }
}

export function appendToManualMatch(manualRef: string, item: CheckItem, onRunComparison: () => void): void {
  const pair = state.work.manualPairs.find((p) => p.id === manualRef)
    || state.work.manualPairs[parseInt(manualRef, 10)];
  if (!pair || !item) return;

  if (pair.kind === 'OFFSET') {
    if (item.type === 'ONLY_A' && item.keyA && !pair.keysA.includes(item.keyA)) pair.keysA.push(item.keyA);
    if (item.type === 'CREDIT_A' && item.keyA && !pair.keysB.includes(item.keyA)) pair.keysB.push(item.keyA);
  } else {
    if (item.keyA && !pair.keysA.includes(item.keyA)) pair.keysA.push(item.keyA);
    if (item.keyB && !pair.keysB.includes(item.keyB)) pair.keysB.push(item.keyB);
  }

  saveWorkTemp();
  $('manualMatchModal')?.classList.add('hidden');
  $('lookupModal')?.classList.add('hidden');
  onRunComparison();
  showToast(`기존 ${pair.kind === 'OFFSET' ? '수동 내부 상쇄' : '수동 매칭'} 그룹(${pair.keysA.length}:${pair.keysB.length})에 추가되었습니다.`, 'success');
}

export function bindManualMatchEvents(onRunComparison: () => void): void {
  bindEnterSearch('manualMatchSearch', (v) => {
    if (ctx) { ctx.searchQuery = v; renderManualMatchCandidates(); }
  });
  bindMutualExclusiveCatFilter('manualMatchCatFilter', 'manualMatchLinkedOnly', () => ctx, renderManualMatchCandidates);
  $('manualMatchDays30')?.addEventListener('change', (e) => {
    if (ctx) { ctx.days30 = (e.target as HTMLInputElement).checked; renderManualMatchCandidates(); }
  });
  $('manualMatchThead')?.addEventListener('click', (e) => {
    const th = (e.target as HTMLElement).closest<HTMLElement>('[data-mm-sort]');
    if (!th?.dataset.mmSort || !ctx) return;
    toggleSort(ctx, th.dataset.mmSort);
    renderManualMatchCandidates();
  });
  $('manualMatchThead')?.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id !== 'manualMatchCheckAll' || !ctx) return;
    $('manualMatchTbody')?.querySelectorAll<HTMLInputElement>('[data-mm-check]').forEach((chk) => {
      if (!chk.dataset.mmCheck) return;
      if (t.checked) ctx!.selectedKeys.add(chk.dataset.mmCheck);
      else ctx!.selectedKeys.delete(chk.dataset.mmCheck);
    });
    renderManualMatchCandidates();
  });
  $('manualMatchTbody')?.addEventListener('change', (e) => {
    const chk = (e.target as HTMLElement).closest<HTMLInputElement>('[data-mm-check]');
    if (!chk?.dataset.mmCheck || !ctx) return;
    if (chk.checked) ctx.selectedKeys.add(chk.dataset.mmCheck);
    else ctx.selectedKeys.delete(chk.dataset.mmCheck);
    renderManualMatchCandidates();
  });
  $('manualMatchTbody')?.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const one = t.closest<HTMLElement>('[data-pick-one]');
    if (one?.dataset.pickOne) { commitManualMatch([one.dataset.pickOne], onRunComparison); return; }
    const app = t.closest<HTMLElement>('[data-append-manual]');
    if (app?.dataset.appendManual && ctx) appendToManualMatch(app.dataset.appendManual, ctx.item, onRunComparison);
  });
  $('btnClearManualSel')?.addEventListener('click', () => {
    if (ctx) { ctx.selectedKeys.clear(); renderManualMatchCandidates(); }
  });
  $('btnCommitManualMulti')?.addEventListener('click', () => {
    if (ctx) commitManualMatch(Array.from(ctx.selectedKeys), onRunComparison);
  });
}
