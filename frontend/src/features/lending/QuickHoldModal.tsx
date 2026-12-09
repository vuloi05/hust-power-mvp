import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { SuggestedCounter } from '../../api/problemDetail';
import type {
  CounterSummary,
  HoldResponse,
  LendingPolicyResponse,
  LoanResponse,
} from '../../api/types';
import { Icon } from '../../components/Icon';
import { focusModalInitialElement, trapModalTabKey } from '../../components/Layout';
import { Select, type SelectOption } from '../../components/Select';
import { useI18n } from '../../i18n';
import { Link } from '../../router';

export interface QuickHoldModalProps {
  readonly isOpen: boolean;
  readonly counter: CounterSummary | null;
  readonly isAuthenticated: boolean;
  readonly activeHold: HoldResponse | null;
  readonly activeLoan: LoanResponse | null;
  readonly policy: LendingPolicyResponse;
  readonly suggestedAlternatives: readonly SuggestedCounter[];
  readonly onCreateHold: (
    counterId: number,
    needExtensionCord: boolean,
    laptopBatteryPercent: number | undefined,
    requestedLoanMinutes: number,
  ) => Promise<boolean>;
  readonly onSelectCounter: (counterId: number) => void;
  readonly onClose: () => void;
  readonly isHolding: boolean;
  readonly rateLimitRemainingSeconds: number;
  readonly errorMessage?: string | null;
}

const LOW_BATTERY_THRESHOLD = 15;

interface QuickHoldModalBodyProps extends Omit<QuickHoldModalProps, 'isOpen' | 'counter'> {
  readonly counter: CounterSummary;
}

function QuickHoldModalBody({
  counter,
  isAuthenticated,
  activeHold,
  activeLoan,
  policy,
  suggestedAlternatives,
  onCreateHold,
  onSelectCounter,
  onClose,
  isHolding,
  rateLimitRemainingSeconds,
  errorMessage,
}: QuickHoldModalBodyProps) {
  const { t } = useI18n();
  const titleId = useId();
  const batteryInputId = useId();
  const durationSelectId = useId();
  const cordCheckboxId = useId();

  const modalRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const allowedDurations = useMemo(() => {
    const filtered = policy.allowedDurationsMinutes.filter(
      (mins) => mins > 0 && mins <= policy.maxLoanDurationMinutes,
    );
    return filtered.length > 0 ? filtered : [30, 60, 90, 120];
  }, [policy.allowedDurationsMinutes, policy.maxLoanDurationMinutes]);

  const initialDuration = allowedDurations.includes(policy.defaultDurationMinutes)
    ? policy.defaultDurationMinutes
    : (allowedDurations[0] ?? 120);

  const [batteryPercentInput, setBatteryPercentInput] = useState<string>('');
  const [needExtensionCord, setNeedExtensionCord] = useState<boolean>(false);
  const [requestedLoanMinutes, setRequestedLoanMinutes] = useState<number>(initialDuration);

  const handleClose = useCallback(() => {
    onClose();
  }, [onClose]);

  useLayoutEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    focusModalInitialElement(modalRef.current, closeButtonRef.current);

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (
          typeof document !== 'undefined' &&
          document.querySelector('[data-pl-select-open="true"]') !== null
        ) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        handleClose();
        return;
      }
      trapModalTabKey(event, modalRef.current);
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      previousFocusRef.current?.focus();
    };
  }, [handleClose]);

  const parsedBattery =
    batteryPercentInput.trim() === ''
      ? undefined
      : Math.min(100, Math.max(0, Math.round(Number(batteryPercentInput))));
  const validBatteryPercent =
    parsedBattery !== undefined && Number.isFinite(parsedBattery) ? parsedBattery : undefined;
  const isUrgentLowBattery =
    validBatteryPercent !== undefined && validBatteryPercent < LOW_BATTERY_THRESHOLD;
  const rateLimited = rateLimitRemainingSeconds > 0;
  const nearestFallback = suggestedAlternatives[0] ?? counter.nearestAvailableCounter ?? null;

  const durationOptions = useMemo<readonly SelectOption<string>[]>(
    () =>
      allowedDurations.map((minutes) => ({
        value: String(minutes),
        label: t.lending.durationOption(minutes),
      })),
    [allowedDurations, t.lending],
  );

  const handleSubmit = async () => {
    if (isHolding || rateLimited) {
      return;
    }
    const created = await onCreateHold(
      counter.id,
      needExtensionCord,
      validBatteryPercent,
      requestedLoanMinutes,
    );
    if (created) {
      onClose();
    }
  };

  return (
    <div
      className="pl-ws-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div
        role="presentation"
        className="pl-ws-backdrop-dismiss"
        onClick={handleClose}
      />
      <section ref={modalRef} className="pl-panel pl-ws-modal-card pl-ws-hold-modal-card">
        <div className="pl-panel-header">
          <div>
            <h2 id={titleId} className="pl-panel-title">
              <Icon name="pl-qr" size={20} />
              <span>{t.lending.modalTitle(counter.code)}</span>
            </h2>
            <p className="pl-note pl-ws-compact-note pl-tabular">
              {t.lending.stockBatteries(counter.availableBatteries, counter.totalBatteries)} ·{' '}
              {t.lending.stockCords(counter.availableExtensionCords, counter.totalExtensionCords)}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="pl-btn pl-ws-compact-btn"
            onClick={handleClose}
            aria-label={t.common.close}
          >
            <Icon name="pl-close" size={16} />
          </button>
        </div>

        {errorMessage && (
          <div
            className="pl-ws-action-banner is-error"
            role="alert"
            data-testid="quick-hold-modal-error"
          >
            <div className="pl-ws-action-banner-copy">
              <Icon name="pl-alert" size={16} />
              <span>{errorMessage}</span>
            </div>
          </div>
        )}

        {!isAuthenticated ? (
          <div className="pl-ws-hold-modal-guest" data-testid="quick-hold-guest-prompt">
            <div className="pl-ws-hold-modal-notice">
              <Icon name="pl-lock" size={20} />
              <div>
                <strong>{t.lending.modalGuestTitle}</strong>
                <p className="pl-note">{t.lending.modalGuestBody(counter.code)}</p>
              </div>
            </div>
            <div className="pl-ws-hold-modal-actions">
              <Link to="/login?next=%2Flending" className="pl-btn pl-btn-primary">
                <Icon name="pl-user" size={16} />
                <span>{t.lending.modalGuestCta}</span>
              </Link>
              <button type="button" className="pl-btn" onClick={handleClose}>
                {t.common.close}
              </button>
            </div>
          </div>
        ) : activeHold || activeLoan ? (
          <div className="pl-ws-hold-modal-active" data-testid="quick-hold-active-summary">
            <div className="pl-alert" role="status">
              <p className="pl-alert-title">{t.lending.modalActiveLimitTitle}</p>
              <p className="pl-alert-body">
                {activeHold
                  ? t.lending.modalActiveHoldSummary(activeHold.counterCode, activeHold.pickupCode)
                  : activeLoan
                    ? t.lending.modalActiveLoanSummary(
                        activeLoan.counterCode,
                        activeLoan.batterySerial,
                      )
                    : null}
              </p>
            </div>
            <div className="pl-ws-hold-modal-actions">
              <button type="button" className="pl-btn pl-btn-primary" onClick={handleClose}>
                {t.common.close}
              </button>
            </div>
          </div>
        ) : (
          <div className="pl-ws-hold-form">
            <div className="pl-ws-form-row">
              <div className="pl-ws-label-row">
                <label htmlFor={batteryInputId} className="pl-ws-label">
                  {t.lending.laptopBatteryPercentLabel}
                </label>
                {isUrgentLowBattery && (
                  <span className="pl-chip pl-chip-down">
                    <Icon name="pl-laptop-low-battery" size={16} />
                    <span>{t.lending.emergencyLowBatteryLabel}</span>
                  </span>
                )}
              </div>
              <input
                id={batteryInputId}
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                className="pl-ws-input pl-tabular"
                value={batteryPercentInput}
                onChange={(event) => setBatteryPercentInput(event.target.value)}
                placeholder={t.lending.laptopBatteryPercentPlaceholder}
              />
            </div>

            <div className="pl-ws-form-row">
              <label htmlFor={durationSelectId} className="pl-ws-label">
                {t.lending.durationLabel}
              </label>
              <div className="pl-ws-duration-pills" role="group" aria-label={t.lending.durationLabel}>
                {allowedDurations.map((minutes) => {
                  const active = requestedLoanMinutes === minutes;
                  return (
                    <button
                      key={minutes}
                      type="button"
                      className={`pl-btn pl-ws-compact-btn pl-tabular ${
                        active ? 'pl-btn-primary is-active' : ''
                      }`.trim()}
                      aria-pressed={active}
                      onClick={() => setRequestedLoanMinutes(minutes)}
                      data-testid={`hold-duration-${minutes}`}
                    >
                      {t.lending.durationOption(minutes)}
                    </button>
                  );
                })}
              </div>
              <Select
                id={durationSelectId}
                className="pl-ws-select"
                tabular
                ariaLabel={t.lending.durationLabel}
                options={durationOptions}
                value={String(requestedLoanMinutes)}
                onChange={(nextValue) => setRequestedLoanMinutes(Number(nextValue))}
              />
              <p className="pl-note pl-ws-compact-note">
                {t.lending.durationCapHint(policy.maxLoanDurationMinutes)}
              </p>
            </div>

            <label htmlFor={cordCheckboxId} className="pl-ws-checkbox-pill">
              <input
                id={cordCheckboxId}
                type="checkbox"
                checked={needExtensionCord}
                onChange={(event) => setNeedExtensionCord(event.target.checked)}
              />
              <Icon name="pl-extension-cord" size={16} />
              <span>{t.lending.needExtensionCordLabel}</span>
            </label>

            {suggestedAlternatives.length > 0 && nearestFallback && (
              <div className="pl-alert" role="status">
                <p className="pl-alert-body">
                  {t.lending.nearestAlternativePrompt(
                    nearestFallback.counterCode,
                    nearestFallback.availableBatteries,
                  )}
                </p>
                <button
                  type="button"
                  className="pl-btn pl-ws-compact-btn"
                  onClick={() => onSelectCounter(nearestFallback.counterId)}
                >
                  <Icon name="pl-chevron-right" size={16} />
                  <span>{t.lending.switchCounterButton(nearestFallback.counterCode)}</span>
                </button>
              </div>
            )}

            <div className="pl-ws-hold-modal-actions">
              <button
                type="button"
                className="pl-btn pl-btn-primary pl-ws-full-btn"
                disabled={isHolding || rateLimited}
                onClick={() => void handleSubmit()}
                data-testid="quick-hold-modal-submit"
              >
                <Icon name="pl-qr" size={16} />
                <span>{isHolding ? t.lending.holdingButton : t.lending.quickHoldButton}</span>
              </button>
              <button type="button" className="pl-btn" onClick={handleClose}>
                {t.common.cancel}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export function QuickHoldModal({ isOpen, counter, ...rest }: QuickHoldModalProps) {
  if (!isOpen || !counter) {
    return null;
  }
  const node = <QuickHoldModalBody key={counter.id} counter={counter} {...rest} />;
  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}
