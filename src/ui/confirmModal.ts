import { $ } from '../utils/dom';

let primaryCb: (() => void) | null = null;
let secondaryCb: (() => void) | null = null;

export function openConfirm(
  title: string,
  message: string,
  primaryLabel: string,
  onPrimary: () => void,
  secondaryLabel = '',
  onSecondary: (() => void) | null = null
): void {
  if ($('confirmTitle')) $('confirmTitle')!.textContent = title;
  if ($('confirmMessage')) $('confirmMessage')!.textContent = message;
  if ($('btnConfirmPrimary')) $('btnConfirmPrimary')!.textContent = primaryLabel || '확인';
  primaryCb = onPrimary;

  const secBtn = $('btnConfirmSecondary');
  if (secBtn) {
    if (secondaryLabel && onSecondary) {
      secBtn.textContent = secondaryLabel;
      secBtn.classList.remove('hidden');
      secondaryCb = onSecondary;
    } else {
      secBtn.classList.add('hidden');
      secondaryCb = null;
    }
  }
  $('confirmModal')?.classList.remove('hidden');
}

export function bindConfirmModal(): void {
  $('btnConfirmPrimary')?.addEventListener('click', () => {
    $('confirmModal')?.classList.add('hidden');
    const cb = primaryCb;
    primaryCb = null;
    secondaryCb = null;
    if (typeof cb === 'function') cb();
  });
  $('btnConfirmSecondary')?.addEventListener('click', () => {
    $('confirmModal')?.classList.add('hidden');
    const cb = secondaryCb;
    primaryCb = null;
    secondaryCb = null;
    if (typeof cb === 'function') cb();
  });
}
