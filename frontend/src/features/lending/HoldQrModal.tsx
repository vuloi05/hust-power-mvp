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
import type { AiHoldQrCard, HoldResponse } from '../../api/types';
import { Icon, QrMatrixSvg } from '../../components/Icon';
import { focusModalInitialElement, trapModalTabKey } from '../../components/Layout';
import {
  FIVE_MINUTES_MS,
  ONE_MINUTE_MS,
  formatCountdownMmSs,
  getRemainingMs,
  useVisibilityResync,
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
  readonly showTerminalStates?: boolean;
  readonly isLoading?: boolean;
  readonly counterName?: string;
  readonly fallbackHold?: AiHoldQrCard | null;
  readonly onResync?: () => void;
  readonly onOpenLending?: () => void;
}

interface ExportStatusState {
  readonly kind: 'success' | 'error';
  readonly message: string;
}

interface HoldQrModalBodyProps {
  readonly activeHold: HoldResponse | null;
  readonly tickNowMs: number;
  readonly onClose: () => void;
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
  readonly showTerminalStates: boolean;
  readonly isLoading: boolean;
  readonly counterName?: string;
  readonly fallbackHold?: AiHoldQrCard | null;
  readonly onResync?: () => void;
  readonly onOpenLending?: () => void;
}

const QR_MODAL_MATRIX_SIZE = 232;

function isFocusableRestoreTarget(el: HTMLElement | null): el is HTMLElement {
  return (
    el !== null &&
    el !== document.body &&
    el.isConnected &&
    !('disabled' in el && Boolean((el as HTMLButtonElement).disabled))
  );
}

function computeHoldTotalWindowMs(heldAt?: string | null, expiresAt?: string | null): number {
  if (heldAt && expiresAt) {
    const startMs = Date.parse(heldAt);
    const endMs = Date.parse(expiresAt);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
      return endMs - startMs;
    }
  }
  return FIVE_MINUTES_MS;
}

function HoldQrModalBody({
  activeHold,
  tickNowMs,
  onClose,
  returnFocusRef,
  showTerminalStates,
  isLoading,
  counterName,
  fallbackHold,
  onResync,
  onOpenLending,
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
  const onResyncRef = useRef(onResync);
  const returnFocusElRef = useRef(returnFocusRef);

  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportStatus, setExportStatus] = useState<ExportStatusState | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
    onResyncRef.current = onResync;
    returnFocusElRef.current = returnFocusRef;
  }, [onClose, onResync, returnFocusRef]);

  useVisibilityResync(() => {
    onResyncRef.current?.();
  }, Boolean(onResync));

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
      const explicitReturnFocusEl = returnFocusElRef.current?.current ?? null;
      const restoreTarget = isFocusableRestoreTarget(explicitReturnFocusEl)
        ? explicitReturnFocusEl
        : isFocusableRestoreTarget(previousFocusRef.current)
          ? previousFocusRef.current
          : null;
      restoreTarget?.focus();
    };
  }, []);

  const resolvedCounterCode = activeHold?.counterCode ?? fallbackHold?.counterCode ?? '';
  const resolvedCounterName = counterName?.trim() || fallbackHold?.counterName?.trim() || '';
  const resolvedPickupCode = activeHold?.pickupCode ?? fallbackHold?.pickupCode ?? '';
  const resolvedExpiresAt = activeHold?.expiresAt ?? fallbackHold?.expiresAt ?? '';
  const resolvedHeldAt = activeHold?.heldAt ?? fallbackHold?.heldAt ?? null;
  const resolvedRequestedMinutes =
    activeHold?.requestedLoanMinutes ?? fallbackHold?.requestedLoanMinutes;
  const resolvedNeedExtensionCord =
    activeHold?.needExtensionCord ?? fallbackHold?.needExtensionCord ?? false;

  const remainingMs = resolvedExpiresAt ? getRemainingMs(resolvedExpiresAt, tickNowMs) : 0;
  const holdExpired = remainingMs <= 0;
  const isHoldUrgent = remainingMs > 0 && remainingMs < ONE_MINUTE_MS;
  const isHoldUrgentOrExpired = isHoldUrgent || holdExpired;
  const isActiveHeld = Boolean(
    activeHold && activeHold.status === 'HELD' && (!showTerminalStates || remainingMs > 0),
  );
  const totalWindowMs = computeHoldTotalWindowMs(resolvedHeldAt, resolvedExpiresAt);
  const progressRatio = Math.min(1, Math.max(0, remainingMs / totalWindowMs));

  const rawTerminalStatus = (activeHold?.status ?? fallbackHold?.status ?? 'EXPIRED').toUpperCase();
  const terminalStatus: 'CONVERTED' | 'CANCELLED' | 'EXPIRED' =
    rawTerminalStatus === 'CONVERTED'
      ? 'CONVERTED'
      : rawTerminalStatus === 'CANCELLED'
        ? 'CANCELLED'
        : 'EXPIRED';

  const locale = language === 'vi' ? 'vi-VN' : language === 'ja' ? 'ja-JP' : 'en-GB';
  const formattedExpiryTime = resolvedExpiresAt
    ? formatHoldExpiryHoChiMinh(resolvedExpiresAt, locale)
    : '';

  const handleSavePng = async () => {
    if (isExportingRef.current || !activeHold || !isActiveHeld) {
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

  const terminalTitle =
    terminalStatus === 'CONVERTED'
      ? t.lending.qrTerminalConvertedTitle
      : terminalStatus === 'CANCELLED'
        ? t.lending.qrTerminalCancelledTitle
        : t.lending.qrTerminalExpiredTitle;

  const terminalBody =
    terminalStatus === 'CONVERTED'
      ? t.lending.qrTerminalConvertedBody(resolvedCounterCode)
      : terminalStatus === 'CANCELLED'
        ? t.lending.qrTerminalCancelledBody(resolvedCounterCode)
        : t.lending.qrTerminalExpiredBody(resolvedCounterCode);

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
            {resolvedCounterCode && (
              <p className="pl-note pl-ws-compact-note pl-tabular">
                {t.lending.qrCounterLabel}: {resolvedCounterCode}
                {resolvedCounterName && resolvedCounterName !== resolvedCounterCode
                  ? ` · ${resolvedCounterName}`
                  : ''}
              </p>
            )}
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

        {showTerminalStates && isLoading && !activeHold ? (
          <div className="pl-hold-qr-loading" role="status" data-testid="hold-qr-loading">
            <Icon name="pl-clock" size={20} />
            <span>{t.common.loading}</span>
          </div>
        ) : isActiveHeld && activeHold ? (
          <>
            <div className="pl-hold-qr-stage">
              <div className="pl-hold-qr-frame">
                <QrMatrixSvg
                  value={activeHold.qrPayload}
                  size={QR_MODAL_MATRIX_SIZE}
                  label={t.lending.qrAlt(activeHold.pickupCode)}
                />
              </div>

              <div
                className="pl-hold-qr-progress-track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progressRatio * 100)}
                aria-label={t.lending.qrProgressAria(formatCountdownMmSs(remainingMs))}
                data-testid="hold-qr-progress-track"
              >
                <div
                  className={`pl-hold-qr-progress-fill ${
                    isHoldUrgentOrExpired ? 'is-urgent' : ''
                  }`.trim()}
                  style={{ transform: `scaleX(${progressRatio})` }}
                  data-testid="hold-qr-progress-fill"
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
                  {resolvedRequestedMinutes !== undefined && (
                    <span className="pl-chip pl-tabular">
                      {t.lending.requestedDurationBadge(resolvedRequestedMinutes)}
                    </span>
                  )}
                  {resolvedNeedExtensionCord && (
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
          </>
        ) : (
          <div
            className={`pl-hold-qr-terminal is-${terminalStatus.toLowerCase()}`}
            role="status"
            data-testid="hold-qr-terminal-state"
            data-hold-terminal-status={terminalStatus}
          >
            <div className="pl-hold-qr-terminal-head">
              <Icon
                name={terminalStatus === 'CONVERTED' ? 'pl-check' : 'pl-alert'}
                size={20}
              />
              <strong>{terminalTitle}</strong>
            </div>
            <p className="pl-hold-qr-terminal-body">{terminalBody}</p>
            <div className="pl-hold-qr-chips">
              {resolvedCounterCode && (
                <span className="pl-chip pl-tabular">{resolvedCounterCode}</span>
              )}
              {resolvedPickupCode && (
                <span className="pl-chip pl-tabular">{resolvedPickupCode}</span>
              )}
              <span
                className={`pl-chip ${
                  terminalStatus === 'CONVERTED'
                    ? 'pl-chip-up'
                    : terminalStatus === 'EXPIRED'
                      ? 'pl-chip-down'
                      : ''
                }`.trim()}
              >
                {t.ai.holdStatuses[terminalStatus]}
              </span>
            </div>
          </div>
        )}

        <div className="pl-hold-qr-actions">
          {isActiveHeld && activeHold ? (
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
          ) : (
            showTerminalStates &&
            onOpenLending && (
              <button
                type="button"
                className="pl-btn pl-btn-primary"
                onClick={onOpenLending}
                data-testid="hold-qr-open-lending-btn"
              >
                <Icon name="pl-power-bank" size={16} />
                <span>{t.lending.qrTerminalOpenLendingCta}</span>
              </button>
            )
          )}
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
  showTerminalStates = false,
  isLoading = false,
  counterName,
  fallbackHold = null,
  onResync,
  onOpenLending,
}: HoldQrModalProps) {
  if (!isOpen) {
    return null;
  }

  if (!showTerminalStates && (!activeHold || activeHold.status !== 'HELD')) {
    return null;
  }

  const bodyKey = activeHold?.holdId ?? fallbackHold?.holdId ?? 'syncing';
  const node = (
    <HoldQrModalBody
      key={bodyKey}
      activeHold={activeHold}
      tickNowMs={tickNowMs}
      onClose={onClose}
      returnFocusRef={returnFocusRef}
      showTerminalStates={showTerminalStates}
      isLoading={isLoading}
      counterName={counterName}
      fallbackHold={fallbackHold}
      onResync={onResync}
      onOpenLending={onOpenLending}
    />
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}
