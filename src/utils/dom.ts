export function $(id: string): HTMLElement | null {
  return document.getElementById(id);
}

export function escapeHtml(str: unknown): string {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function showToast(msg: string, type: 'info' | 'success' | 'warn' | 'error' = 'info'): void {
  const box = $('toastBox');
  if (!box) return;
  const colors: Record<string, string> = {
    info: 'bg-slate-800 text-white',
    success: 'bg-emerald-700 text-white',
    warn: 'bg-amber-600 text-white',
    error: 'bg-rose-700 text-white'
  };
  const el = document.createElement('div');
  el.className = `px-4 py-2.5 rounded-xl shadow-lg text-xs font-bold transition-opacity duration-300 ${colors[type] || colors.info}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, 2800);
}

export function copyTextSafe(text: string): void {
  const val = String(text || '');
  if (!val) return;
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(val).catch(() => fallbackCopy(val));
  } else {
    fallbackCopy(val);
  }
  function fallbackCopy(t: string): void {
    const ta = document.createElement('textarea');
    ta.value = t;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove();
  }
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function renderVoucherCopyBtn(voucher: string): string {
  const raw = String(voucher || '').trim();
  if (!raw) return '';
  const parts = Array.from(new Set(raw.split(/\s*,\s*/).filter(Boolean)));
  if (!parts.length) return '';
  const mkBtn = (v: string) =>
    `<button type="button" data-copy-voucher="${escapeHtml(v)}" class="ml-1 px-1.5 py-0.5 rounded bg-slate-100 hover:bg-blue-100 text-slate-600 hover:text-blue-700 text-[10px] font-mono transition" title="클릭하여 결의/발의번호 복사">${escapeHtml(v)}</button>`;
  if (parts.length <= 3) return parts.map(mkBtn).join('');
  return parts.slice(0, 2).map(mkBtn).join('') +
    `<span class="ml-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-semibold" title="전체 결의번호: ${escapeHtml(parts.join(', '))}">외 ${parts.length - 2}건</span>`;
}

export function renderDateCopyBtn(dateVal: string, prefixLabel = ''): string {
  const d = String(dateVal || '').trim();
  if (!d) return '';
  const lbl = prefixLabel ? `${prefixLabel} ${d}` : d;
  return `<button type="button" data-copy-date="${escapeHtml(d)}" data-copy-label="${escapeHtml(prefixLabel || '이체일자')}" class="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 hover:bg-emerald-100 text-slate-600 hover:text-emerald-800 text-[10px] font-mono tabular-nums transition" title="클릭하여 ${escapeHtml(prefixLabel || '이체일자')} 복사">${escapeHtml(lbl)}</button>`;
}
