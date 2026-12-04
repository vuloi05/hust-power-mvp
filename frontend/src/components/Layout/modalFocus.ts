const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

export function getModalFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) {
    return [];
  }
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true',
  );
}

export function focusModalInitialElement(
  container: HTMLElement | null,
  preferred?: HTMLElement | null,
): void {
  if (typeof document === 'undefined' || !container) {
    return;
  }
  const active = document.activeElement;
  if (active && container.contains(active)) {
    return;
  }
  if (preferred && container.contains(preferred) && !preferred.hasAttribute('disabled')) {
    preferred.focus();
    return;
  }
  const focusables = getModalFocusableElements(container);
  focusables[0]?.focus();
}

export function trapModalTabKey(event: KeyboardEvent, container: HTMLElement | null): void {
  if (event.key !== 'Tab' || typeof document === 'undefined') {
    return;
  }
  const focusables = getModalFocusableElements(container);
  if (focusables.length === 0) {
    event.preventDefault();
    return;
  }
  const first = focusables[0]!;
  const last = focusables[focusables.length - 1]!;
  const active = document.activeElement as HTMLElement | null;
  const insideModal = active !== null && container?.contains(active) === true;

  if (!insideModal) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return;
  }

  if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}
