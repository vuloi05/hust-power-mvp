import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import type { HoldResponse } from '../../api/types';
import { Icon, QrMatrixSvg } from '../../components/Icon';
import { focusModalInitialElement, trapModalTabKey } from '../../components/Layout';
import {
  ONE_MINUTE_MS,
  formatCountdownMmSs,
  getRemainingMs,
} from '../../config/clock';
import { useI18n } from '../../i18n';
import { exportHoldQrPng, formatHoldExpiryHoChiMinh } from './qrPngExport';
import './holdQrModal.css';

export interface HoldQrModalProps {
  readonly isOpen: boolean;
  readonly activeHold: HoldResponse | null;
  readonly tickNowMs: number;
  readonly onClose: () => void;
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
}

interface ExportStatusState {
  readonly kind: 'success' | 'error';
  readonly message: string;
}

interface HoldQrModalBodyProps {
  readonly activeHold: HoldResponse;
  readonly tickNowMs: number;
  readonly onClose: () => void;
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
}

const QR_MODAL_MATRIX_SIZE = 232;

function HoldQrModalBody({
  activeHold,
  tickNowMs,
  onClose,
  returnFocusRef,
}: HoldQrModalBodyProps) {
  const { t, language } = useI18n();
  const titleId = useId();
  const modalRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const exportCleanupsRef = useRef<Set<() => void>>(new Set());
  const isMountedRef = useRef<boolean>(true);
  const isExportingRef = useRef<boolean>(false);
  const onCloseRef = useRef(onClose);
  const returnFocusElRef = useRef(returnFocusRef);

  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportStatus, setExportStatus] = useState<ExportStatusState | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
    returnFocusElRef.current = returnFocusRef;
  }, [onClose, returnFocusRef]);

  const handleClose = useCallback(() => {
    onCloseRef.current();
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    const cleanups = exportCleanupsRef.current;
    return () => {
      isMountedRef.current = false;
      cleanups.forEach((cleanup) => cleanup());
      cleanups.clear();
    };
  }, []);

  useLayoutEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    focusModalInitialElement(modalRef.current, closeButtonRef.current);

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      trapModalTabKey(event, modalRef.current);
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      const fallbackFocusEl = returnFocusElRef.current?.current ?? null;
      const restoreTarget =
        previousFocusRef.current &&
        previousFocusRef.current !== document.body &&
        previousFocusRef.current.isConnected
          ? previousFocusRef.current
          : fallbackFocusEl && fallbackFocusEl.isConnected
            ? fallbackFocusEl
            : null;
      restoreTarget?.focus();
    };
  }, []);

  const remainingMs = getRemainingMs(activeHold.expiresAt, tickNowMs);
  const holdExpired = remainingMs <= 0;
  const isHoldUrgent = remainingMs > 0 && remainingMs < ONE_MINUTE_MS;
  const isHoldUrgentOrExpired = isHoldUrgent || holdExpired;

  const locale = language === 'vi' ? 'vi-VN' : language === 'ja' ? 'ja-JP' : 'en-GB';
  const formattedExpiryTime = formatHoldExpiryHoChiMinh(activeHold.expiresAt, locale);

  const handleSavePng = async () => {
    if (isExportingRef.current) {
      return;
    }
    isExportingRef.current = true;
    setIsExporting(true);
    setExportStatus(null);

    try {
      const result = await exportHoldQrPng(
        {
          qrPayload: activeHold.qrPayload,
          pickupCode: activeHold.pickupCode,
          counterCode: activeHold.counterCode,
          expiresAt: activeHold.expiresAt,
          titleText: 'Hust Power',
          pickupLabel: t.lending.pickupCodeLabel,
          counterLabel: t.lending.qrCounterLabel,
          expiryNoticeText: t.lending.qrExpiryCanvasNotice(formattedExpiryTime),
          expiryReminderText: t.lending.qrExpiryCanvasReminder,
          shareTitle: t.lending.qrModalTitle,
          shareText: `${activeHold.pickupCode} · ${activeHold.counterCode}`,
        },
        (cleanup) => {
          if (!isMountedRef.current) {
            cleanup();
            return;
          }
          exportCleanupsRef.current.add(cleanup);
        },
      );

      if (!isMountedRef.current) {
        return;
      }
      if (result.method !== 'cancelled') {
        setExportStatus({
          kind: 'success',
          message: t.lending.qrExportSuccess(result.filename),
        });
      }
    } catch {
      if (isMountedRef.current) {
        setExportStatus({
          kind: 'error',
          message: t.lending.qrExportError,
        });
      }
    } finally {
      isExportingRef.current = false;
      if (isMountedRef.current) {
        setIsExporting(false);
      }
    }
  };

  return (
    <div
      className="pl-ws-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="hold-qr-modal"
    >
      <div
        role="presentation"
        className="pl-ws-backdrop-dismiss"
        onClick={handleClose}
      />
      <section ref={modalRef} className="pl-panel pl-ws-modal-card pl-hold-qr-modal-card">
        <div className="pl-panel-header">
          <div>
            <h2 id={titleId} className="pl-panel-title">
              <Icon name="pl-qr" size={20} />
              <span>{t.lending.qrModalTitle}</span>
            </h2>
            <p className="pl-note pl-ws-compact-note pl-tabular">
              {t.lending.qrCounterLabel}: {activeHold.counterCode}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="pl-btn pl-ws-compact-btn"
            onClick={handleClose}
            aria-label={t.lending.qrCloseDialogAria}
            data-testid="hold-qr-header-close-btn"
          >
            <Icon name="pl-close" size={16} />
          </button>
        </div>

        <div className="pl-hold-qr-stage">
          <div className="pl-hold-qr-frame">
            <QrMatrixSvg
              value={activeHold.qrPayload}
              size={QR_MODAL_MATRIX_SIZE}
              label={t.lending.qrAlt(activeHold.pickupCode)}
            />
          </div>

          <div className="pl-hold-qr-details">
            <span className="pl-ws-label">{t.lending.pickupCodeLabel}</span>
            <strong className="pl-ws-pickup-code pl-tabular">{activeHold.pickupCode}</strong>
            <div className="pl-hold-qr-chips">
              <span className="pl-chip pl-chip-up pl-tabular">{activeHold.counterCode}</span>
              <span
                className={`pl-chip pl-tabular ${
                  isHoldUrgentOrExpired ? 'pl-chip-down' : 'pl-chip-loading'
                }`}
                data-testid="hold-qr-modal-countdown"
              >
                {t.lending.holdCountdownLabel(formatCountdownMmSs(remainingMs))}
              </span>
              {activeHold.requestedLoanMinutes !== undefined && (
                <span className="pl-chip pl-tabular">
                  {t.lending.requestedDurationBadge(activeHold.requestedLoanMinutes)}
                </span>
              )}
              {activeHold.needExtensionCord && (
                <span className="pl-chip">
                  <Icon name="pl-extension-cord" size={16} />
                  <span>{t.lending.extensionCordIncluded}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="pl-hold-qr-brightness-hint" data-testid="hold-qr-brightness-hint">
          <Icon name="pl-sun" size={16} />
          <span>{t.lending.qrBrightnessHint}</span>
        </div>

        {holdExpired && (
          <p className="pl-alert-body" role="status">
            {t.lending.holdExpiredNotice}
          </p>
        )}

        {exportStatus && (
          <p
            className={`pl-hold-qr-export-status ${
              exportStatus.kind === 'error' ? 'is-error' : 'is-success'
            }`}
            role="status"
            aria-live="polite"
            data-testid="hold-qr-export-status"
          >
            {exportStatus.message}
          </p>
        )}

        <div className="pl-hold-qr-actions">
          <button
            type="button"
            className="pl-btn pl-btn-primary"
            onClick={() => void handleSavePng()}
            disabled={isExporting}
            data-testid="hold-save-qr-btn"
          >
            <Icon name="pl-qr" size={16} />
            <span>{isExporting ? t.lending.savingQrButton : t.lending.saveQrButton}</span>
          </button>
          <button
            type="button"
            className="pl-btn"
            onClick={handleClose}
            data-testid="hold-qr-close-btn"
          >
            <span>{t.common.close}</span>
          </button>
        </div>
      </section>
    </div>
  );
}

export function HoldQrModal({
  isOpen,
  activeHold,
  tickNowMs,
  onClose,
  returnFocusRef,
}: HoldQrModalProps) {
  if (!isOpen || !activeHold || activeHold.status !== 'HELD') {
    return null;
  }

  const node = (
    <HoldQrModalBody
      key={activeHold.holdId}
      activeHold={activeHold}
      tickNowMs={tickNowMs}
      onClose={onClose}
      returnFocusRef={returnFocusRef}
    />
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}
