import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { memo, useEffect, useId, useRef, useState } from 'react';
import type { SuggestedCounter } from '../../api/problemDetail';
import type { CounterSummary, HoldResponse } from '../../api/types';
import { Icon, QrMatrixSvg } from '../../components/Icon';
import {
  ONE_MINUTE_MS,
  formatCountdownMmSs,
  getRemainingMs,
} from '../../config/clock';
import { useI18n } from '../../i18n';

export interface QuickHoldPanelProps {
  readonly selectedCounter: CounterSummary | null;
  readonly activeHold: HoldResponse | null;
  readonly tickNowMs: number;
  readonly suggestedAlternatives: readonly SuggestedCounter[];
  readonly onCreateHold: (
    counterId: number,
    needExtensionCord: boolean,
    laptopBatteryPercent?: number,
  ) => Promise<void>;
  readonly onCancelHold: (holdId: number) => Promise<void>;
  readonly onSelectCounter: (counterId: number) => void;
  readonly onHoldExpiredResync: () => void;
  readonly isHolding: boolean;
  readonly isCancelling: boolean;
  readonly rateLimitRemainingSeconds: number;
}

const LOW_BATTERY_THRESHOLD = 15;
const HOLD_EXPIRY_RESYNC_INTERVAL_MS = 5000;
const MAX_HOLD_EXPIRY_RESYNC_RETRIES = 5;

export const QuickHoldPanel = memo(function QuickHoldPanel({
  selectedCounter,
  activeHold,
  tickNowMs,
  suggestedAlternatives,
  onCreateHold,
  onCancelHold,
  onSelectCounter,
  onHoldExpiredResync,
  isHolding,
  isCancelling,
  rateLimitRemainingSeconds,
}: QuickHoldPanelProps) {
  const { t } = useI18n();
  const batteryInputId = useId();
  const cordCheckboxId = useId();

  const [batteryPercentInput, setBatteryPercentInput] = useState<string>('');
  const [needExtensionCord, setNeedExtensionCord] = useState<boolean>(false);
  const lastExpiredHoldIdRef = useRef<number | null>(null);
  const onHoldExpiredResyncRef = useRef(onHoldExpiredResync);

  useEffect(() => {
    onHoldExpiredResyncRef.current = onHoldExpiredResync;
  }, [onHoldExpiredResync]);

  const parsedBattery =
    batteryPercentInput.trim() === ''
      ? undefined
      : Math.min(100, Math.max(0, Math.round(Number(batteryPercentInput))));
  const validBatteryPercent =
    parsedBattery !== undefined && Number.isFinite(parsedBattery)
      ? parsedBattery
      : undefined;
  const isUrgentLowBattery =
    validBatteryPercent !== undefined && validBatteryPercent < LOW_BATTERY_THRESHOLD;

  const remainingMs = activeHold ? getRemainingMs(activeHold.expiresAt, tickNowMs) : 0;
  const holdExpired = activeHold !== null && remainingMs <= 0;
  const isHoldUrgent =
    activeHold !== null &&
    activeHold.status === 'HELD' &&
    remainingMs > 0 &&
    remainingMs < ONE_MINUTE_MS;
  const isHoldUrgentOrExpired = isHoldUrgent || holdExpired;
  const activeHoldId = activeHold?.holdId ?? null;
  const activeHoldStatus = activeHold?.status ?? null;

  useEffect(() => {
    if (activeHoldId === null) {
      lastExpiredHoldIdRef.current = null;
      return undefined;
    }
    if (activeHoldStatus !== 'HELD' || !holdExpired) {
      return undefined;
    }
    if (lastExpiredHoldIdRef.current !== activeHoldId) {
      lastExpiredHoldIdRef.current = activeHoldId;
      onHoldExpiredResyncRef.current();
    }

    // Retry past the 15s backend HoldExpirySweeper interval until activeHold clears or changes state.
    let retryCount = 0;
    const retryIntervalId = window.setInterval(() => {
      retryCount += 1;
      onHoldExpiredResyncRef.current();
      if (retryCount >= MAX_HOLD_EXPIRY_RESYNC_RETRIES) {
        window.clearInterval(retryIntervalId);
      }
    }, HOLD_EXPIRY_RESYNC_INTERVAL_MS);

    return () => {
      window.clearInterval(retryIntervalId);
    };
  }, [activeHoldId, activeHoldStatus, holdExpired]);

  const nearestFallback =
    suggestedAlternatives[0] ?? selectedCounter?.nearestAvailableCounter ?? null;

  const isSelectedOutOfStock =
    selectedCounter !== null && selectedCounter.availableBatteries <= 0;
  const rateLimited = rateLimitRemainingSeconds > 0;

  return (
    <section className="pl-panel pl-ws-hold-panel" aria-labelledby="pl-hold-heading">
      <div className="pl-panel-header">
        <h2 id="pl-hold-heading" className="pl-panel-title">
          <Icon name="pl-qr" size={20} />
          <span>{t.lending.quickHoldButton}</span>
        </h2>
        {selectedCounter && (
          <span className="pl-chip pl-tabular">{selectedCounter.code}</span>
        )}
      </div>

      <AnimatePresence mode="wait">
        {activeHold ? (
          <m.div
            key={`hold-${activeHold.holdId}`}
            className={`pl-ws-active-hold-card ${isHoldUrgentOrExpired ? 'is-urgent' : ''}`.trim()}
            data-hold-urgency={holdExpired ? 'expired' : isHoldUrgent ? 'urgent' : 'normal'}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
          >
            <div className="pl-ws-hold-header">
              <strong>{t.lending.holdCardTitle}</strong>
              <div className="pl-ws-hold-badges">
                {isHoldUrgentOrExpired && (
                  <span className="pl-chip pl-chip-down">{t.lending.expiringSoonBadge}</span>
                )}
                <span className="pl-chip pl-chip-up pl-tabular">
                  {activeHold.counterCode}
                </span>
              </div>
            </div>

            <div className="pl-ws-hold-qr-row">
              <QrMatrixSvg
                value={activeHold.qrPayload}
                size={132}
                label={t.lending.qrAlt(activeHold.pickupCode)}
              />
              <div className="pl-ws-hold-meta">
                <span className="pl-ws-label">{t.lending.pickupCodeLabel}</span>
                <strong className="pl-ws-pickup-code pl-tabular">
                  {activeHold.pickupCode}
                </strong>
                <span
                  className={`pl-chip pl-tabular ${
                    isHoldUrgentOrExpired ? 'pl-chip-down' : 'pl-chip-loading'
                  }`}
                >
                  {t.lending.holdCountdownLabel(formatCountdownMmSs(remainingMs))}
                </span>
                {activeHold.needExtensionCord && (
                  <span className="pl-chip">
                    <Icon name="pl-extension-cord" size={16} />
                    <span>{t.lending.extensionCordIncluded}</span>
                  </span>
                )}
              </div>
            </div>

            <p className="pl-note pl-ws-compact-note">{t.lending.qrCaption}</p>

            {holdExpired && (
              <p className="pl-alert-body" role="status">
                {t.lending.holdExpiredNotice}
              </p>
            )}

            <button
              type="button"
              className="pl-btn pl-ws-full-btn"
              onClick={() => void onCancelHold(activeHold.holdId)}
              disabled={isCancelling || rateLimited}
            >
              <Icon name="pl-close" size={16} />
              <span>{t.lending.cancelHoldButton}</span>
            </button>
          </m.div>
        ) : (
          <m.div
            key="hold-form"
            className="pl-ws-hold-form"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
          >
            <div className="pl-ws-form-row">
              <label htmlFor={batteryInputId} className="pl-ws-label">
                {t.lending.laptopBatteryPercentLabel}
              </label>
              <input
                id={batteryInputId}
                type="number"
                min={0}
                max={100}
                className="pl-ws-input pl-tabular"
                value={batteryPercentInput}
                placeholder={t.lending.laptopBatteryPercentPlaceholder}
                onChange={(event) => setBatteryPercentInput(event.target.value)}
              />
            </div>

            {isUrgentLowBattery && (
              <div className="pl-ws-emergency-banner" role="status">
                <Icon name="pl-laptop-low-battery" size={20} />
                <span className="pl-tabular">
                  {t.lending.emergencyLowBatteryLabel} ({validBatteryPercent}%)
                </span>
              </div>
            )}

            <label htmlFor={cordCheckboxId} className="pl-ws-checkbox-pill">
              <input
                id={cordCheckboxId}
                type="checkbox"
                checked={needExtensionCord}
                onChange={(event) => setNeedExtensionCord(event.target.checked)}
              />
              <span>{t.lending.needExtensionCordLabel}</span>
            </label>

            <button
              type="button"
              className="pl-btn pl-btn-primary pl-ws-full-btn"
              disabled={!selectedCounter || isHolding || rateLimited}
              onClick={() => {
                if (selectedCounter) {
                  void onCreateHold(
                    selectedCounter.id,
                    needExtensionCord,
                    validBatteryPercent,
                  );
                }
              }}
            >
              <Icon name="pl-power-bank" size={16} />
              <span>
                {isHolding ? t.lending.holdingButton : t.lending.quickHoldButton}
              </span>
            </button>

            {(isSelectedOutOfStock || suggestedAlternatives.length > 0) &&
              nearestFallback && (
                <div className="pl-ws-alt-counter-box" role="status">
                  <p className="pl-ws-alt-text">
                    {t.lending.nearestAlternativePrompt(
                      nearestFallback.counterCode,
                      nearestFallback.availableBatteries,
                    )}
                  </p>
                  <button
                    type="button"
                    className="pl-btn pl-btn-primary pl-ws-full-btn"
                    onClick={() => onSelectCounter(nearestFallback.counterId)}
                  >
                    <Icon name="pl-chevron-right" size={16} />
                    <span>
                      {t.lending.switchCounterButton(nearestFallback.counterCode)}
                    </span>
                  </button>
                </div>
              )}
          </m.div>
        )}
      </AnimatePresence>
    </section>
  );
});
