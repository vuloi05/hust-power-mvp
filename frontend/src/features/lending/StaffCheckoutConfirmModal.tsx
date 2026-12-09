import { useCallback, useEffect, useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { StaffCheckoutPreview } from '../../api/types';
import { Icon } from '../../components/Icon';
import { focusModalInitialElement, trapModalTabKey } from '../../components/Layout';
import { useI18n, type LanguageCode } from '../../i18n';
import './staffConfirmModal.css';

export interface StaffCheckoutConfirmModalProps {
  readonly isOpen: boolean;
  readonly preview: StaffCheckoutPreview | null;
  readonly isSubmitting: boolean;
  readonly errorMessage: string | null;
  readonly onConfirm: () => Promise<void> | void;
  readonly onClose: () => void;
}

function formatHoChiMinhHhMm(
  isoTimestamp: string | null | undefined,
  language: LanguageCode,
): string {
  if (!isoTimestamp) {
    return '—';
  }
  const parsedMs = Date.parse(isoTimestamp);
  if (Number.isNaN(parsedMs)) {
    return isoTimestamp.slice(11, 16) || '—';
  }
  const locale = language === 'vi' ? 'vi-VN' : language === 'ja' ? 'ja-JP' : 'en-GB';
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(parsedMs));
}

interface StaffCheckoutConfirmModalBodyProps
  extends Omit<StaffCheckoutConfirmModalProps, 'isOpen' | 'preview'> {
  readonly preview: StaffCheckoutPreview;
}

function StaffCheckoutConfirmModalBody({
  preview,
  isSubmitting,
  errorMessage,
  onConfirm,
  onClose,
}: StaffCheckoutConfirmModalBodyProps) {
  const { t, language } = useI18n();
  const titleId = useId();
  const modalRef = useRef<HTMLElement | null>(null);
  const confirmButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const submitGuardRef = useRef<boolean>(false);
  const onCloseRef = useRef(onClose);
  const isSubmittingRef = useRef(isSubmitting);

  // Sync latest callbacks/flags into refs so the modal focus-trap effect runs only on mount/unmount.
  useEffect(() => {
    onCloseRef.current = onClose;
    isSubmittingRef.current = isSubmitting;
  }, [onClose, isSubmitting]);

  // Disabling the focused confirm button while submitting can drop focus to <body>; once the request settles
  // (for example on a 409 that keeps the modal open) put focus back inside the dialog for keyboard users.
  useEffect(() => {
    if (!isSubmitting) {
      focusModalInitialElement(modalRef.current, confirmButtonRef.current);
    }
  }, [isSubmitting]);

  const handleClose = useCallback(() => {
    if (isSubmittingRef.current) {
      return;
    }
    onCloseRef.current();
  }, []);

  useLayoutEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    focusModalInitialElement(modalRef.current, confirmButtonRef.current);

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (!isSubmittingRef.current) {
          onCloseRef.current();
        }
        return;
      }
      trapModalTabKey(event, modalRef.current);
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      previousFocusRef.current?.focus();
    };
  }, []);

  const handleConfirmClick = async () => {
    if (submitGuardRef.current || isSubmitting) {
      return;
    }
    submitGuardRef.current = true;
    try {
      await onConfirm();
    } finally {
      submitGuardRef.current = false;
    }
  };

  const displayStudentName =
    preview.studentName && preview.studentName.trim().length > 0
      ? preview.studentName
      : t.staff.checkoutConfirmUnregisteredFallback;

  return (
    <div
      className="pl-ws-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="staff-checkout-confirm-modal"
    >
      <div
        role="presentation"
        className="pl-ws-backdrop-dismiss"
        onClick={handleClose}
      />
      <section ref={modalRef} className="pl-panel pl-ws-modal-card pl-staff-confirm-card">
        <div className="pl-panel-header">
          <div>
            <h2 id={titleId} className="pl-panel-title">
              <Icon name="pl-power-bank" size={20} />
              <span>{t.staff.checkoutConfirmTitle}</span>
            </h2>
            <p className="pl-staff-confirm-subtitle">{t.staff.checkoutConfirmSubtitle}</p>
          </div>
          <button
            type="button"
            className="pl-btn pl-ws-compact-btn"
            onClick={handleClose}
            disabled={isSubmitting}
            aria-label={t.common.close}
          >
            <Icon name="pl-close" size={16} />
          </button>
        </div>

        {errorMessage && (
          <div
            className="pl-ws-action-banner is-error"
            role="alert"
            data-testid="staff-confirm-checkout-error"
          >
            <div className="pl-ws-action-banner-copy">
              <Icon name="pl-alert" size={16} />
              <span>{errorMessage}</span>
            </div>
          </div>
        )}

        <dl className="pl-staff-confirm-grid">
          <div className="pl-staff-confirm-item">
            <dt>{t.staff.checkoutConfirmStudentLabel}</dt>
            <dd data-testid="staff-confirm-student-name">{displayStudentName}</dd>
          </div>
          <div className="pl-staff-confirm-item">
            <dt>{t.staff.checkoutConfirmStudentCodeLabel}</dt>
            <dd className="pl-mono pl-tabular" data-testid="staff-confirm-student-code">
              {preview.studentCode}
            </dd>
          </div>
          <div className="pl-staff-confirm-item">
            <dt>{t.staff.checkoutConfirmHoldLabel}</dt>
            <dd className="pl-mono pl-tabular" data-testid="staff-confirm-hold-code">
              {preview.pickupCode ?? t.staff.checkoutConfirmWalkInBadge}
            </dd>
          </div>
          <div className="pl-staff-confirm-item">
            <dt>{t.staff.checkoutConfirmCounterLabel}</dt>
            <dd className="pl-tabular" data-testid="staff-confirm-counter-code">
              {preview.counterCode}
            </dd>
          </div>
          <div className="pl-staff-confirm-item">
            <dt>{t.staff.checkoutConfirmBatteryLabel}</dt>
            <dd className="pl-mono pl-tabular" data-testid="staff-confirm-battery-serial">
              {preview.suggestedBatterySerial || '—'}
              <span className="pl-staff-confirm-meta pl-tabular">
                {t.staff.checkoutConfirmBatteryStockMeta(
                  preview.availableBatteries ?? 0,
                  preview.totalBatteries ?? 0,
                  preview.suggestedBatteryChargePercent ?? 100,
                )}
              </span>
            </dd>
          </div>
          <div className="pl-staff-confirm-item">
            <dt>{t.staff.checkoutConfirmDurationLabel}</dt>
            <dd className="pl-tabular" data-testid="staff-confirm-duration">
              {t.lending.durationOption(preview.requestedLoanMinutes ?? 120)}
              <span className="pl-staff-confirm-meta pl-tabular">
                {t.staff.checkoutConfirmExpectedDueLabel}:{' '}
                {formatHoChiMinhHhMm(preview.expectedDueAt, language)}
              </span>
            </dd>
          </div>
          <div className="pl-staff-confirm-item">
            <dt>{t.staff.checkoutConfirmCordLabel}</dt>
            <dd data-testid="staff-confirm-cord">
              {preview.needExtensionCord
                ? t.staff.checkoutConfirmCordIncluded
                : t.staff.checkoutConfirmCordNotIncluded}
            </dd>
          </div>
        </dl>

        <div className="pl-staff-confirm-actions">
          <button
            ref={confirmButtonRef}
            type="button"
            className="pl-btn pl-btn-primary"
            disabled={isSubmitting}
            onClick={() => void handleConfirmClick()}
            data-testid="staff-confirm-checkout-submit"
          >
            <Icon name="pl-check" size={16} />
            <span>
              {isSubmitting ? t.staff.checkoutConfirmSubmitting : t.staff.checkoutConfirmSubmit}
            </span>
          </button>
          <button
            type="button"
            className="pl-btn"
            disabled={isSubmitting}
            onClick={handleClose}
            data-testid="staff-confirm-checkout-cancel"
          >
            {t.staff.checkoutConfirmCancel}
          </button>
        </div>
      </section>
    </div>
  );
}

export function StaffCheckoutConfirmModal({
  isOpen,
  preview,
  ...rest
}: StaffCheckoutConfirmModalProps) {
  if (!isOpen || !preview) {
    return null;
  }
  const node = (
    <StaffCheckoutConfirmModalBody
      key={`${preview.counterId}-${preview.studentCode}-${preview.holdId ?? 'walkin'}`}
      preview={preview}
      {...rest}
    />
  );
  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}
