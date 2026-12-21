import type { CheckItem } from '../types';
import { saveWorkTemp, state } from '../state/store';
import { diffDays, fmtWon, getMinDateGap, normCat } from '../utils/format';
import { $, escapeHtml, renderDateCopyBtn, renderVoucherCopyBtn, showToast } from '../utils/dom';
import { matchesSearch } from './detailTable';
import { openConfirm } from './confirmModal';

export function openManualMatchModal(item: CheckItem, preselectKeys: string[] = []): void {
  const wantB = item.type === 'ONLY_A' || item.type === 'CAT_MISMATCH' || item.type === 'CREDIT_A';
  const linkedNorms = new Set<string>();
  if (wantB) {
    const m = normCat(item.catB || (item.catA ? state.activeCatMap[item.catA] : ''));
    if (m) linkedNorms.add(m);
  } else {
    const bn = normCat(item.catB || '');
    state.catsA.forEach((cA) => { if (normCat(state.activeCatMap[cA] || '') === bn) linkedNorms.add(normCat(cA)); });
  }
  const cleanPreselect = preselectKeys.filter((k) => k && k !== item.key);
  state.manualMatchCtx = {
    item, wantB, linkedNorms, catFilter: 'ALL', linkedOnly: false, days30: false,
    searchQuery: '', sortCol: '', sortDir: 'asc',
    selectedKeys: new Set<string>(cleanPreselect),
    recommendedKeys: new Set<string>(cleanPreselect)
  };

  if ($('manualMatchTitle')) {
    $('manualMatchTitle')!.textContent = cleanPreselect.length > 0
      ? `추론 후보 수동 매칭 (${cleanPreselect.length}건 자동 선택)`
      : (item.type === 'CAT_MISMATCH' ? '다른 건 수동 매칭 선택' : '수동 매칭 대상 선택');
  }
  const baseCopy = item.voucher
    ? renderVoucherCopyBtn(item.voucher)
    : (item.type === 'ONLY_B' || item.type === 'RETURN_B'
      ? renderDateCopyBtn(item.dateB || item.date, '') + (item.regDateB ? ' ' + renderDateCopyBtn(item.regDateB, '등록') : '')
      : '');
  if ($('manualMatchBaseInfo')) {
    $('manualMatchBaseInfo')!.innerHTML = `<span>기준: [${escapeHtml(item.catA || item.catB)}] ${escapeHtml(item.date || '-')} · ${escapeHtml(item.desc)} · <b>${fmtWon(item.amt)}</b></span>${baseCopy}`;
  }
  const searchEl = $('manualMatchSearch') as HTMLInputElement | null;
  const linkedEl = $('manualMatchLinkedOnly') as HTMLInputElement | null;
  const daysEl = $('manualMatchDays30') as HTMLInputElement | null;
  if (searchEl) searchEl.value = '';
  if (linkedEl) linkedEl.checked = false;
  if (daysEl) daysEl.checked = false;

  renderManualMatchCandidates();
  $('manualMatchModal')?.classList.remove('hidden');
}

export function renderManualMatchCandidates(): void {
  const ctx = state.manualMatchCtx;
  if (!ctx || !state.result) return;
  const base = ctx.item;
  const wantB = ctx.wantB;
  const isReturnMode = base.type === 'CREDIT_A' || base.type === 'RETURN_B';

  const allCands = state.result.checkList.filter((x) => {
    if (x.key === base.key) return false;
    if (isReturnMode) return base.type === 'CREDIT_A' ? x.type === 'RETURN_B' : x.type === 'CREDIT_A';
    return wantB ? (x.type === 'ONLY_B' || x.type === 'CAT_MISMATCH') : (x.type === 'ONLY_A' || x.type === 'CAT_MISMATCH');
  });

  const getCandCat = (c: CheckItem) => (wantB ? (c.catB || c.catA || '') : (c.catA || c.catB || ''));
  const isLinked = (c: CheckItem) => ctx.linkedNorms.has(normCat(getCandCat(c)));
  const isRec = (c: CheckItem) => Boolean(ctx.recommendedKeys?.has(c.key));
  const catCounts = new Map<string, number>();
  allCands.forEach((c) => { const k = getCandCat(c); catCounts.set(k, (catCounts.get(k) || 0) + 1); });
  const linkedCnt = allCands.filter(isLinked).length;

  $('manualMatchLinkedWrap')?.classList.toggle('hidden', ctx.linkedNorms.size === 0);
  if ($('manualMatchLinkedText')) $('manualMatchLinkedText')!.textContent = `연결 비목만 (${linkedCnt}건)`;

  const selEl = $('manualMatchCatFilter') as HTMLSelectElement | null;
  if (selEl) {
    const sortedCats = Array.from(catCounts.keys()).sort((a, b) => {
      const la = ctx.linkedNorms.has(normCat(a)) ? 0 : 1;
      const lb = ctx.linkedNorms.has(normCat(b)) ? 0 : 1;
      return la !== lb ? la - lb : a.localeCompare(b, 'ko');
    });
    selEl.innerHTML = [`<option value="ALL">전체 ${wantB ? '외부 항목' : '세세세목'} (${allCands.length}건)</option>`]
      .concat(sortedCats.map((k) => `<option value="${escapeHtml(k)}" ${ctx.catFilter === k ? 'selected' : ''}>${ctx.linkedNorms.has(normCat(k)) ? '★연결 · ' : ''}${escapeHtml(k)} (${catCounts.get(k)}건)</option>`))
      .join('');
  }

  const q = (ctx.searchQuery || '').trim().toLowerCase();
  const cands = allCands.filter((c) => {
    if (ctx.linkedOnly && !isLinked(c)) return false;
    if (ctx.catFilter !== 'ALL' && getCandCat(c) !== ctx.catFilter) return false;
    if (ctx.days30) {
      const gap = wantB
        ? getMinDateGap(base, { date: c.dateB || c.date, regDate: c.regDateB })
        : getMinDateGap(c, { date: base.dateB || base.date, regDate: base.regDateB });
      if (gap > 30) return false;
    }
    if (q && !matchesSearch(c, q)) return false;
    return true;
  });

  const baseAbs = Math.abs(base.amt);
  cands.sort((a, b) => {
    if (ctx.sortCol) {
      const dir = ctx.sortDir === 'asc' ? 1 : -1;
      if (ctx.sortCol === 'amt') return (Math.abs(a.amt) - Math.abs(b.amt)) * dir;
      if (ctx.sortCol === 'date') return String(a.date || '').localeCompare(String(b.date || '')) * dir;
      if (ctx.sortCol === 'cat') return getCandCat(a).localeCompare(getCandCat(b), 'ko') * dir;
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

  const existingManuals = state.result.matchedList.filter(
    (m) => m.stageCode === 'MANUAL' && Boolean(m.isReturnManual) === isReturnMode && (!q || matchesSearch(m, q))
  );

  const hintEl = $('manualMatchHint');
  if (hintEl) {
    const recCount = ctx.recommendedKeys ? ctx.recommendedKeys.size : 0;
    const hasLarger = cands.some((c) => Math.abs(c.amt) > baseAbs);
    if (recCount > 0) {
      hintEl.textContent = `💡 원인 추론 후보 ${recCount}건이 최상단에 자동 선택되었습니다. 하단 합계와 차액을 확인한 뒤 [선택한 ${recCount}건 일괄 매칭] 버튼을 누르세요.`;
      hintEl.classList.remove('hidden');
    } else if (hasLarger) {
      hintEl.textContent = '💡 여러 건을 묶으려면 합계(1건) 쪽 행에서 [수동 매칭]을 눌러 여러 건을 체크하거나, 아래 기존 수동 매칭 그룹에 [+ 추가]하세요.';
      hintEl.classList.remove('hidden');
    } else {
      hintEl.classList.add('hidden');
    }
  }

  const arrow = (col: string) => ctx.sortCol === col ? (ctx.sortDir === 'asc' ? ' ▲' : ' ▼') : '';
  const allVisibleChecked = cands.length > 0 && cands.every((c) => ctx.selectedKeys.has(c.key));
  const thead = $('manualMatchThead');
  const tbody = $('manualMatchTbody');
  if (!thead || !tbody) return;

  thead.innerHTML = `<tr><th class="px-3 py-2 text-center w-9"><input id="manualMatchCheckAll" type="checkbox" ${allVisibleChecked ? 'checked' : ''} class="rounded border-slate-300 text-blue-600 cursor-pointer" title="현재 목록 전체 선택"></th><th class="px-3 py-2 text-left sortable" data-mm-sort="date">${wantB ? '이체 / 등록일자' : '발의일자'}${arrow('date')}</th><th class="px-3 py-2 text-left sortable" data-mm-sort="cat">${wantB ? '외부 항목' : '세세세목'}${arrow('cat')}</th><th class="px-3 py-2 text-left">적요 / 품목</th><th class="px-3 py-2 text-right sortable" data-mm-sort="amt">금액${arrow('amt')}</th><th class="px-3 py-2 text-center">선택</th></tr>`;

  const rowsHtml = cands.map((c) => {
    const checked = ctx.selectedKeys.has(c.key);
    const rec = isRec(c);
    const recTag = rec ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 border border-violet-300 text-[10px] font-extrabold">💡 추론 후보</span>' : '';
    const linkedTag = isLinked(c) ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">연결</span>' : '';
    const dateHtml = wantB
      ? `<div>${renderDateCopyBtn(c.dateB || c.date, '') || '-'}</div>${c.regDateB ? `<div class="mt-0.5">${renderDateCopyBtn(c.regDateB, '등록')}</div>` : ''}`
      : escapeHtml(c.date || '-');
    const voucherHtml = !wantB ? renderVoucherCopyBtn(c.voucher) : '';
    const restoreTag = wantB && c.restoreAmt > 0 ? `<div class="text-[10px] font-bold text-rose-600">복원 ${fmtWon(c.restoreAmt)}</div>` : '';
    const rowCls = rec && checked ? 'bg-violet-50/70' : (checked ? 'bg-blue-50/70' : 'hover:bg-blue-50/40');
    return `<tr class="${rowCls}"><td class="px-3 py-2 text-center"><input type="checkbox" data-mm-check="${escapeHtml(c.key)}" ${checked ? 'checked' : ''} class="rounded border-slate-300 text-blue-600 cursor-pointer"></td><td class="px-3 py-2 whitespace-nowrap tabular-nums">${dateHtml}</td><td class="px-3 py-2 whitespace-nowrap font-semibold">${escapeHtml(getCandCat(c))}${recTag}${linkedTag}</td><td class="px-3 py-2">${escapeHtml(wantB ? (c.descB || c.desc) : c.desc)}${voucherHtml}</td><td class="px-3 py-2 text-right whitespace-nowrap tabular-nums font-bold ${Math.abs(c.amt) === baseAbs ? 'text-emerald-700' : 'text-slate-700'}"><div>${fmtWon(c.amt)}</div>${restoreTag}</td><td class="px-3 py-2 text-center"><button type="button" data-pick-one="${escapeHtml(c.key)}" class="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold">선택</button></td></tr>`;
  });

  if (existingManuals.length) {
    rowsHtml.push(`<tr class="bg-slate-100"><td colspan="6" class="px-3 py-1.5 text-[11px] font-extrabold text-slate-600">기존 수동 매칭 그룹에 추가 합류 (${existingManuals.length}건)</td></tr>`);
    existingManuals.forEach((m) => {
      const dateHtml = wantB ? `<div>${renderDateCopyBtn(m.dateB || m.regDateB, '') || '-'}</div>` : escapeHtml(m.date || '-');
      const grpDiff = (m.amt || 0) - (m.amtB || 0);
      const diffTag = grpDiff === 0
        ? '<div class="text-[10px] font-bold text-emerald-700">금액 일치</div>'
        : `<div class="text-[10px] font-bold text-rose-600">잔여 차액 ${fmtWon(grpDiff)}</div>`;
      rowsHtml.push(`<tr class="bg-emerald-50/30 hover:bg-emerald-50/70"><td class="px-3 py-2 text-center text-emerald-700 font-bold">기존</td><td class="px-3 py-2 whitespace-nowrap tabular-nums">${dateHtml}</td><td class="px-3 py-2 whitespace-nowrap font-bold text-emerald-900">${escapeHtml(wantB ? m.catB : m.catA)} <span class="text-[10px] text-slate-500">(${escapeHtml(m.stage)})</span></td><td class="px-3 py-2">${escapeHtml(wantB ? m.descB : m.descA)}${!wantB ? renderVoucherCopyBtn(m.voucher) : ''}</td><td class="px-3 py-2 text-right whitespace-nowrap tabular-nums font-bold text-slate-800"><div>${fmtWon(wantB ? m.amtB : m.amt)}</div>${diffTag}</td><td class="px-3 py-2 text-center whitespace-nowrap"><div class="inline-flex items-center gap-1"><button type="button" data-append-manual="${m.manualIdx}" class="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold">+ 추가</button><button type="button" data-action="view-match-detail" data-match-key="${escapeHtml(m.key)}" class="px-2 py-1 rounded border border-emerald-200 bg-white hover:bg-emerald-100 text-emerald-700 text-[11px] font-semibold">상세</button></div></td></tr>`);
    });
  }

  tbody.innerHTML = rowsHtml.length
    ? rowsHtml.join('')
    : '<tr><td colspan="6" class="px-3 py-8 text-center text-slate-400">조건에 맞는 후보가 없습니다. 상단 필터(±30일 · 연결 비목만)를 해제해 보세요.</td></tr>';
  updateManualMatchFooter(cands);
}

export function updateManualMatchFooter(visibleCands: CheckItem[]): void {
  const ctx = state.manualMatchCtx;
  const footer = $('manualMatchFooter');
  if (!ctx || !footer || !state.result) return;
  const selCount = ctx.selectedKeys.size;
  if (selCount === 0) { footer.classList.add('hidden'); return; }

  const visibleSet = new Set(visibleCands.map((x) => x.key));
  let sum = 0;
  let hiddenSel = 0;
  ctx.selectedKeys.forEach((k) => {
    const item = state.result!.checkList.find((x) => x.key === k);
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
  if ($('btnCommitManualMulti')) $('btnCommitManualMulti')!.textContent = `선택한 ${selCount}건 일괄 매칭`;
  footer.classList.remove('hidden');
}

export function commitManualMatch(pickedKeys: string[], onRunComparison: () => void): void {
  const ctx = state.manualMatchCtx;
  if (!ctx || !state.result || !pickedKeys.length) return;
  const base = ctx.item;
  const isRet = base.type === 'CREDIT_A' || base.type === 'RETURN_B';
  const picked = pickedKeys
    .map((k) => state.result!.checkList.find((x) => x.key === k))
    .filter((x): x is CheckItem => Boolean(x));
  if (!picked.length) return;

  const doApply = () => {
    let keysA: string[] = [];
    let keysB: string[] = [];
    if (isRet) {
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
      state.manualPairs.push(isRet ? { keysA, keysB, keyA: keysA[0], keyB: keysB[0], kind: 'RETURN' } : { keysA, keysB, keyA: keysA[0], keyB: keysB[0] });
      saveWorkTemp();
      $('manualMatchModal')?.classList.add('hidden');
      onRunComparison();
      showToast(`수동 매칭(${keysA.length}:${keysB.length})이 연결되었습니다.`, 'success');
    }
  };

  const diff = Math.abs(base.amt) - picked.reduce((s, x) => s + Math.abs(x.amt), 0);
  if (diff !== 0) {
    openConfirm('차액 확인', `기준 금액과 선택 합계 사이에 ${fmtWon(diff)} 차액이 있습니다.\n그래도 수동 매칭을 연결할까요?`, '그대로 매칭', doApply);
  } else {
    doApply();
  }
}

export function appendToManualMatch(manualIdx: number, item: CheckItem, onRunComparison: () => void): void {
  const p = state.manualPairs[manualIdx];
  if (!p || !item) return;
  const keysA = Array.isArray(p.keysA) && p.keysA.length ? [...p.keysA] : (p.keyA ? [p.keyA] : []);
  const keysB = Array.isArray(p.keysB) && p.keysB.length ? [...p.keysB] : (p.keyB ? [p.keyB] : []);
  if (item.keyA && !keysA.includes(item.keyA)) keysA.push(item.keyA);
  if (item.keyB && !keysB.includes(item.keyB)) keysB.push(item.keyB);
  p.keysA = keysA;
  p.keysB = keysB;
  p.keyA = keysA[0];
  p.keyB = keysB[0];
  saveWorkTemp();
  $('manualMatchModal')?.classList.add('hidden');
  $('lookupModal')?.classList.add('hidden');
  onRunComparison();
  showToast(`기존 수동 매칭 그룹(${keysA.length}:${keysB.length})에 추가되었습니다.`, 'success');
}
