import { state } from '../state/store';
import { $ } from '../utils/dom';

export function openConfirm(
  title: string,
  message: string,
  primaryLabel: string,
  onPrimary: () => void,
  secondaryLabel = '',
  onSecondary: (() => void) | null = null
): void {
  const titleEl = $('confirmTitle');
  const msgEl = $('confirmMessage');
  const priBtn = $('btnConfirmPrimary');
  const secBtn = $('btnConfirmSecondary');
  if (titleEl) titleEl.textContent = title;
  if (msgEl) msgEl.textContent = message;
  if (priBtn) priBtn.textContent = primaryLabel || '확인';
  state.confirmPrimaryCb = onPrimary;

  if (secBtn) {
    if (secondaryLabel && onSecondary) {
      secBtn.textContent = secondaryLabel;
      secBtn.classList.remove('hidden');
      state.confirmSecondaryCb = onSecondary;
    } else {
      secBtn.classList.add('hidden');
      state.confirmSecondaryCb = null;
    }
  }
  $('confirmModal')?.classList.remove('hidden');
}

export function bindConfirmModal(): void {
  $('btnConfirmPrimary')?.addEventListener('click', () => {
    $('confirmModal')?.classList.add('hidden');
    const cb = state.confirmPrimaryCb;
    state.confirmPrimaryCb = null;
    state.confirmSecondaryCb = null;
    if (typeof cb === 'function') cb();
  });
  $('btnConfirmSecondary')?.addEventListener('click', () => {
    $('confirmModal')?.classList.add('hidden');
    const cb = state.confirmSecondaryCb;
    state.confirmPrimaryCb = null;
    state.confirmSecondaryCb = null;
    if (typeof cb === 'function') cb();
  });
}
