import { useRef, useState } from 'react';
import type {
  AiHoldQrCard,
  AiLoanTimerCard,
  AiRichCard,
  CounterSummary,
  HoldStatus,
  LendingStatusResponse,
  LoanStatus,
} from '../../api/types';
import { Icon } from '../../components/Icon';
import {
  FIVE_MINUTES_MS,
  ONE_MINUTE_MS,
  TEN_MINUTES_MS,
  formatCountdownHhMmSs,
  formatCountdownMmSs,
  getRemainingMs,
  isLoanExpiringSoon,
  isLoanOverdue,
  isWithinExtensionWindow,
} from '../../config/clock';
import { useI18n, type LanguageCode, type TranslationDictionary } from '../../i18n';

const GUEST_RAW_ID_REGEX = /^G_[0-9a-f]+$/i;

export function resolveSafeDisplayName(
  displayName?: string | null,
  username?: string | null,
): string {
  const trimmedDisplay = displayName?.trim() ?? '';
  if (!trimmedDisplay || GUEST_RAW_ID_REGEX.test(trimmedDisplay)) {
    return '';
  }
  const trimmedUser = username?.trim() ?? '';
  if (trimmedUser && trimmedDisplay.toLowerCase() === trimmedUser.toLowerCase()) {
    return '';
  }
  return trimmedDisplay;
}

export function resolveAiToolLabel(t: TranslationDictionary, toolName: string): string {
  const key = toolName.trim();
  return t.ai.toolLabels[key] ?? t.ai.toolLabelFallback;
}

export function resolveAiActionTitle(t: TranslationDictionary, toolName: string): string {
  const key = toolName.trim();
  return t.ai.actionTitles[key] ?? t.ai.actionCardTitle;
}

export function resolveCounterDisplayName(
  counterCode: string,
  fallbackName: string,
  counters: readonly CounterSummary[],
  language: LanguageCode,
): string {
  const normalizedCode = counterCode.trim().toUpperCase();
  const matched = counters.find((c) => c.code.trim().toUpperCase() === normalizedCode);
  if (matched) {
    const localized =
      language === 'vi'
        ? matched.locationNoteVi
        : language === 'ja'
          ? matched.locationNoteJa
          : matched.locationNoteEn;
    if (localized && localized.trim().length > 0) {
      return localized.trim();
    }
  }
  const cleanedFallback = fallbackName.trim();
  return cleanedFallback.length > 0 ? cleanedFallback : normalizedCode;
}

export interface ReconciledHoldQrCard {
  readonly card: AiHoldQrCard;
  readonly counterCode: string;
  readonly counterName: string;
  readonly pickupCode: string;
  readonly status: HoldStatus;
  readonly remainingMs: number;
  readonly progressRatio: number;
  readonly isUrgent: boolean;
  readonly isActiveHeld: boolean;
}

function parseHoldStatus(raw: string): HoldStatus {
  switch (raw.trim().toUpperCase()) {
    case 'HELD':
    case 'ACTIVE':
      return 'HELD';
    case 'CONVERTED':
      return 'CONVERTED';
    case 'CANCELLED':
      return 'CANCELLED';
    default:
      return 'EXPIRED';
  }
}

function didHoldConvertToLoan(
  card: AiHoldQrCard,
  lendingStatus: LendingStatusResponse,
): boolean {
  const heldAtMs = card.heldAt ? Date.parse(card.heldAt) : Number.NaN;
  const candidates = [
    ...(lendingStatus.activeLoan ? [lendingStatus.activeLoan] : []),
    ...lendingStatus.history,
  ];
  return candidates.some((loan) => {
    if (loan.counterCode.trim().toUpperCase() !== card.counterCode.trim().toUpperCase()) {
      return false;
    }
    if (!Number.isFinite(heldAtMs)) {
      return lendingStatus.activeLoan?.loanId === loan.loanId;
    }
    const checkedOutMs = Date.parse(loan.checkedOutAt);
    return Number.isFinite(checkedOutMs) && checkedOutMs >= heldAtMs - 5_000;
  });
}

export function reconcileHoldQrCard(
  card: AiHoldQrCard,
  lendingStatus: LendingStatusResponse,
  counters: readonly CounterSummary[],
  nowMsValue: number,
  language: LanguageCode,
  trackedHoldOutcomes: Readonly<Record<number, HoldStatus>>,
): ReconciledHoldQrCard {
  const liveHold =
    lendingStatus.activeHold?.holdId === card.holdId ? lendingStatus.activeHold : null;

  const counterCode = (liveHold?.counterCode ?? card.counterCode).trim().toUpperCase();
  const counterName = resolveCounterDisplayName(
    counterCode,
    card.counterName,
    counters,
    language,
  );
  const pickupCode = liveHold?.pickupCode ?? card.pickupCode;
  const heldAt = liveHold?.heldAt ?? card.heldAt ?? null;
  const expiresAt = liveHold?.expiresAt ?? card.expiresAt ?? null;
  const remainingMs = expiresAt ? getRemainingMs(expiresAt, nowMsValue) : 0;

  let resolvedStatus: HoldStatus;
  if (liveHold) {
    resolvedStatus = parseHoldStatus(liveHold.status);
  } else if (trackedHoldOutcomes[card.holdId]) {
    resolvedStatus = trackedHoldOutcomes[card.holdId]!;
  } else if (card.status.trim().toUpperCase() === 'HELD' && didHoldConvertToLoan(card, lendingStatus)) {
    resolvedStatus = 'CONVERTED';
  } else {
    resolvedStatus = parseHoldStatus(card.status);
  }

  if (resolvedStatus === 'HELD' && expiresAt && remainingMs <= 0) {
    resolvedStatus = 'EXPIRED';
  }

  let totalWindowMs = FIVE_MINUTES_MS;
  if (heldAt && expiresAt) {
    const startMs = Date.parse(heldAt);
    const endMs = Date.parse(expiresAt);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
      totalWindowMs = endMs - startMs;
    }
  }

  const isActiveHeld = resolvedStatus === 'HELD' && remainingMs > 0;
  const progressRatio = isActiveHeld
    ? Math.min(1, Math.max(0, remainingMs / totalWindowMs))
    : 0;
  const isUrgent = isActiveHeld && remainingMs < ONE_MINUTE_MS;

  return {
    card: {
      ...card,
      counterCode,
      counterName,
      pickupCode,
      status: resolvedStatus,
      heldAt,
      expiresAt,
      needExtensionCord: liveHold?.needExtensionCord ?? card.needExtensionCord,
      requestedLoanMinutes: liveHold?.requestedLoanMinutes ?? card.requestedLoanMinutes,
    },
    counterCode,
    counterName,
    pickupCode,
    status: resolvedStatus,
    remainingMs,
    progressRatio,
    isUrgent,
    isActiveHeld,
  };
}

export interface ReconciledLoanTimerCard {
  readonly card: AiLoanTimerCard;
  readonly counterCode: string;
  readonly counterName: string;
  readonly status: LoanStatus;
  readonly remainingMs: number;
  readonly expiringSoon: boolean;
  readonly overdue: boolean;
  readonly withinExtensionWindow: boolean;
  readonly canShowExtendActions: boolean;
  readonly canSubmitExtend: boolean;
  readonly extensionCount: number;
  readonly maxExtensions: number;
}

function parseLoanStatus(raw: string): LoanStatus {
  switch (raw.trim().toUpperCase()) {
    case 'RETURNED':
      return 'RETURNED';
    case 'OVERDUE':
      return 'OVERDUE';
    default:
      return 'ACTIVE';
  }
}

export function reconcileLoanTimerCard(
  card: AiLoanTimerCard,
  lendingStatus: LendingStatusResponse,
  counters: readonly CounterSummary[],
  nowMsValue: number,
  language: LanguageCode,
  extensionWindowMinutes: number,
  loanReminderMinutes: number,
  rateLimitRemainingSeconds: number,
): ReconciledLoanTimerCard {
  const liveLoan =
    lendingStatus.activeLoan?.loanId === card.loanId
      ? lendingStatus.activeLoan
      : (lendingStatus.history.find((item) => item.loanId === card.loanId) ?? null);

  const counterCode = (liveLoan?.counterCode ?? card.counterCode).trim().toUpperCase();
  const counterName = resolveCounterDisplayName(
    counterCode,
    card.counterName,
    counters,
    language,
  );
  const dueAt = liveLoan?.dueAt ?? card.dueAt ?? null;
  const checkedOutAt = liveLoan?.checkedOutAt ?? card.checkedOutAt ?? null;
  const extensionCount = liveLoan?.extensionCount ?? card.extensionCount ?? 0;
  const maxExtensions = liveLoan?.maxExtensions ?? card.maxExtensions ?? 2;
  const batterySerial = liveLoan?.batterySerial ?? card.batterySerial ?? null;
  const batteryChargePercent =
    liveLoan?.batteryChargePercent ?? card.batteryChargePercent ?? null;
  const hasExtensionCord = liveLoan?.hasExtensionCord ?? card.hasExtensionCord ?? false;

  let status = parseLoanStatus(liveLoan?.status ?? card.status);
  const remainingMs = dueAt ? getRemainingMs(dueAt, nowMsValue) : 0;
  const overdue =
    status === 'OVERDUE' ||
    (status === 'ACTIVE' && dueAt !== null && isLoanOverdue({ status, dueAt }, nowMsValue));
  if (overdue && status === 'ACTIVE') {
    status = 'OVERDUE';
  }

  const reminderThresholdMs = Math.max(
    TEN_MINUTES_MS,
    loanReminderMinutes * ONE_MINUTE_MS,
  );
  const expiringSoon =
    status === 'ACTIVE' &&
    dueAt !== null &&
    isLoanExpiringSoon({ status: 'ACTIVE', dueAt }, nowMsValue, reminderThresholdMs);
  const withinExtensionWindow =
    status === 'ACTIVE' &&
    dueAt !== null &&
    isWithinExtensionWindow({ status: 'ACTIVE', dueAt }, nowMsValue, extensionWindowMinutes);

  const quotaAvailable = extensionCount < maxExtensions;
  const canShowExtendActions = status === 'ACTIVE' && quotaAvailable && withinExtensionWindow;
  const canSubmitExtend = canShowExtendActions && rateLimitRemainingSeconds <= 0;

  return {
    card: {
      ...card,
      counterCode,
      counterName,
      batterySerial,
      batteryChargePercent,
      hasExtensionCord,
      status,
      checkedOutAt,
      dueAt,
      extensionCount,
      maxExtensions,
    },
    counterCode,
    counterName,
    status,
    remainingMs,
    expiringSoon,
    overdue,
    withinExtensionWindow,
    canShowExtendActions,
    canSubmitExtend,
    extensionCount,
    maxExtensions,
  };
}

interface HoldQrPreviewCardViewProps {
  readonly reconciled: ReconciledHoldQrCard;
  readonly onOpenQrModal: (card: AiHoldQrCard, buttonEl: HTMLButtonElement | null) => void;
}

function HoldQrPreviewCardView({
  reconciled,
  onOpenQrModal,
}: HoldQrPreviewCardViewProps) {
  const { t } = useI18n();
  const openBtnRef = useRef<HTMLButtonElement | null>(null);
  const { card, counterCode, counterName, pickupCode, status, remainingMs, progressRatio, isUrgent, isActiveHeld } =
    reconciled;

  const statusChipClass =
    status === 'CONVERTED'
      ? 'pl-chip-up'
      : status === 'EXPIRED' || isUrgent
        ? 'pl-chip-down'
        : status === 'HELD'
          ? 'pl-chip-loading'
          : '';

  return (
    <section
      className={`pl-ai-rich-card is-hold ${isUrgent ? 'is-urgent' : ''}`.trim()}
      aria-label={`${t.ai.holdCardTitle} ${counterCode}`}
      data-testid={`ai-hold-card-${card.holdId}`}
      data-card-status={status}
    >
      <div className="pl-ai-rich-card-head">
        <strong className="pl-ai-rich-card-title">
          <Icon name="pl-qr" size={16} />
          <span>{t.ai.holdCardTitle}</span>
        </strong>
        <span className={`pl-chip ${statusChipClass}`.trim()}>
          {t.ai.holdStatuses[status]}
        </span>
      </div>

      <div className="pl-ai-rich-card-meta">
        <span className="pl-chip pl-chip-up pl-tabular">{counterCode}</span>
        {counterName && counterName !== counterCode && (
          <span className="pl-ai-rich-card-counter-name">{counterName}</span>
        )}
      </div>

      <div className="pl-ai-rich-card-stats">
        {pickupCode && (
          <span className="pl-ai-rich-card-code pl-tabular">{pickupCode}</span>
        )}
        <span
          className={`pl-chip pl-tabular ${isActiveHeld ? (isUrgent ? 'pl-chip-down' : 'pl-chip-loading') : 'pl-chip-down'}`}
          data-testid={`ai-hold-countdown-${card.holdId}`}
        >
          {isActiveHeld
            ? t.ai.holdCardRemaining(formatCountdownMmSs(remainingMs))
            : t.ai.holdCardExpiredShort}
        </span>
      </div>

      {isActiveHeld && (
        <div className="pl-ai-rich-progress-track" aria-hidden="true">
          <div
            className={`pl-ai-rich-progress-fill ${isUrgent ? 'is-urgent' : ''}`.trim()}
            style={{ transform: `scaleX(${progressRatio})` }}
          />
        </div>
      )}

      <div className="pl-ai-rich-card-actions">
        <button
          ref={openBtnRef}
          type="button"
          className={`pl-btn ${isActiveHeld ? 'pl-btn-primary' : ''} pl-ai-rich-action-btn`.trim()}
          onClick={() => onOpenQrModal(card, openBtnRef.current)}
          data-testid={`ai-open-qr-btn-${card.holdId}`}
        >
          <Icon name="pl-qr" size={16} />
          <span>
            {isActiveHeld ? t.ai.holdCardOpenQrButton : t.ai.holdCardViewStatusButton}
          </span>
        </button>
      </div>
    </section>
  );
}

interface LoanTimerPreviewCardViewProps {
  readonly reconciled: ReconciledLoanTimerCard;
  readonly extensionWindowMinutes: number;
  readonly isExtending: boolean;
  readonly onExtendLoan: (loanId: number, extendMinutes: 30 | 60) => Promise<void>;
}

function LoanTimerPreviewCardView({
  reconciled,
  extensionWindowMinutes,
  isExtending,
  onExtendLoan,
}: LoanTimerPreviewCardViewProps) {
  const { t } = useI18n();
  const [pendingExtendMinutes, setPendingExtendMinutes] = useState<30 | 60 | null>(null);

  const {
    card,
    counterCode,
    counterName,
    status,
    remainingMs,
    expiringSoon,
    overdue,
    withinExtensionWindow,
    canShowExtendActions,
    canSubmitExtend,
    extensionCount,
    maxExtensions,
  } = reconciled;

  const isUrgent = expiringSoon || overdue;
  const minutesLeft = Math.max(1, Math.ceil(remainingMs / ONE_MINUTE_MS));

  const statusChipClass =
    status === 'RETURNED'
      ? ''
      : isUrgent
        ? 'pl-chip-down'
        : 'pl-chip-up';

  const statusText =
    status === 'RETURNED'
      ? t.lending.loanStatuses.RETURNED
      : overdue
        ? t.lending.loanStatuses.OVERDUE
        : expiringSoon
          ? t.lending.expiringSoonBadge
          : t.lending.loanStatuses.ACTIVE;

  const showPendingConfirm = pendingExtendMinutes !== null && canShowExtendActions;

  return (
    <section
      className={`pl-ai-rich-card is-loan ${isUrgent ? 'is-urgent' : ''}`.trim()}
      aria-label={`${t.ai.loanCardTitle} ${counterCode}`}
      data-testid={`ai-loan-card-${card.loanId}`}
      data-card-status={status}
    >
      <div className="pl-ai-rich-card-head">
        <strong className="pl-ai-rich-card-title">
          <Icon name="pl-power-bank" size={16} />
          <span>{t.ai.loanCardTitle}</span>
        </strong>
        <span className={`pl-chip ${statusChipClass}`.trim()}>{statusText}</span>
      </div>

      <div className="pl-ai-rich-card-meta">
        <span className="pl-chip pl-chip-up pl-tabular">{counterCode}</span>
        {counterName && counterName !== counterCode && (
          <span className="pl-ai-rich-card-counter-name">{counterName}</span>
        )}
        {card.batterySerial && (
          <span className="pl-chip pl-tabular">{card.batterySerial}</span>
        )}
        {card.batteryChargePercent !== null && card.batteryChargePercent !== undefined && (
          <span className="pl-chip pl-tabular">{card.batteryChargePercent}%</span>
        )}
      </div>

      {status !== 'RETURNED' && (
        <div className="pl-ai-rich-card-stats">
          <span
            className={`pl-ai-rich-card-code pl-tabular ${isUrgent ? 'is-urgent' : ''}`.trim()}
            data-testid={`ai-loan-countdown-${card.loanId}`}
          >
            {t.ai.loanCardRemaining(formatCountdownHhMmSs(remainingMs))}
          </span>
          <span className="pl-chip pl-tabular">
            {t.lending.extensionsQuota(extensionCount, maxExtensions)}
          </span>
        </div>
      )}

      {expiringSoon && !overdue && (
        <p
          className="pl-ai-rich-reminder"
          role="status"
          data-testid={`ai-loan-reminder-${card.loanId}`}
        >
          <Icon name="pl-alert" size={16} />
          <span>{t.ai.loanCardExpiringReminder(minutesLeft)}</span>
        </p>
      )}

      {overdue && (
        <p className="pl-ai-rich-reminder is-overdue" role="alert">
          <Icon name="pl-alert" size={16} />
          <span>{t.lending.overdueBanner}</span>
        </p>
      )}

      {canShowExtendActions && !showPendingConfirm && (
        <div className="pl-ai-rich-extend-row">
          <button
            type="button"
            className="pl-btn pl-ai-rich-action-btn"
            disabled={!canSubmitExtend || isExtending}
            onClick={() => setPendingExtendMinutes(30)}
            data-testid={`ai-loan-extend-30-${card.loanId}`}
          >
            <Icon name="pl-extend" size={16} />
            <span>{t.lending.extend30Button}</span>
          </button>
          <button
            type="button"
            className="pl-btn pl-btn-primary pl-ai-rich-action-btn"
            disabled={!canSubmitExtend || isExtending}
            onClick={() => setPendingExtendMinutes(60)}
            data-testid={`ai-loan-extend-60-${card.loanId}`}
          >
            <Icon name="pl-extend" size={16} />
            <span>{t.lending.extend60Button}</span>
          </button>
        </div>
      )}

      {showPendingConfirm && (
        <div
          className="pl-ai-rich-extend-confirm"
          role="group"
          aria-label={t.ai.loanCardExtendConfirmPrompt(pendingExtendMinutes, counterCode)}
          data-testid={`ai-loan-extend-confirm-${card.loanId}`}
        >
          <p className="pl-ai-rich-extend-prompt">
            {t.ai.loanCardExtendConfirmPrompt(pendingExtendMinutes, counterCode)}
          </p>
          <div className="pl-ai-rich-extend-row">
            <button
              type="button"
              className="pl-btn pl-btn-primary pl-ai-rich-action-btn"
              disabled={!canSubmitExtend || isExtending}
              onClick={() => {
                void onExtendLoan(card.loanId, pendingExtendMinutes).finally(() => {
                  setPendingExtendMinutes(null);
                });
              }}
              data-testid={`ai-loan-extend-confirm-btn-${card.loanId}`}
            >
              <Icon name="pl-check" size={16} />
              <span>{t.ai.loanCardExtendConfirmButton}</span>
            </button>
            <button
              type="button"
              className="pl-btn pl-ai-rich-action-btn"
              disabled={isExtending}
              onClick={() => setPendingExtendMinutes(null)}
              data-testid={`ai-loan-extend-cancel-btn-${card.loanId}`}
            >
              <Icon name="pl-close" size={16} />
              <span>{t.ai.loanCardExtendCancelButton}</span>
            </button>
          </div>
        </div>
      )}

      {status === 'ACTIVE' &&
        !overdue &&
        extensionCount < maxExtensions &&
        !withinExtensionWindow && (
          <p className="pl-ai-rich-hint">
            {t.ai.loanCardExtendWindowHint(extensionWindowMinutes)}
          </p>
        )}
    </section>
  );
}

export interface AiRichCardListProps {
  readonly cards: readonly AiRichCard[];
  readonly isStudentRole: boolean;
  readonly lendingStatus: LendingStatusResponse;
  readonly counters: readonly CounterSummary[];
  readonly trackedHoldOutcomes: Readonly<Record<number, HoldStatus>>;
  readonly nowMsValue: number;
  readonly extensionWindowMinutes: number;
  readonly loanReminderMinutes: number;
  readonly rateLimitRemainingSeconds: number;
  readonly isExtendingLoan: boolean;
  readonly onOpenQrModal: (card: AiHoldQrCard, buttonEl: HTMLButtonElement | null) => void;
  readonly onExtendLoan: (loanId: number, extendMinutes: 30 | 60) => Promise<void>;
}

export function AiRichCardList({
  cards,
  isStudentRole,
  lendingStatus,
  counters,
  trackedHoldOutcomes,
  nowMsValue,
  extensionWindowMinutes,
  loanReminderMinutes,
  rateLimitRemainingSeconds,
  isExtendingLoan,
  onOpenQrModal,
  onExtendLoan,
}: AiRichCardListProps) {
  const { language } = useI18n();

  if (!isStudentRole || cards.length === 0) {
    return null;
  }

  return (
    <div className="pl-ai-rich-cards">
      {cards.map((card, idx) => {
        if (card.type === 'HOLD_QR') {
          const reconciled = reconcileHoldQrCard(
            card,
            lendingStatus,
            counters,
            nowMsValue,
            language,
            trackedHoldOutcomes,
          );
          return (
            <HoldQrPreviewCardView
              key={`hold-${card.holdId}-${idx}`}
              reconciled={reconciled}
              onOpenQrModal={onOpenQrModal}
            />
          );
        }

        const reconciledLoan = reconcileLoanTimerCard(
          card,
          lendingStatus,
          counters,
          nowMsValue,
          language,
          extensionWindowMinutes,
          loanReminderMinutes,
          rateLimitRemainingSeconds,
        );
        return (
          <LoanTimerPreviewCardView
            key={`loan-${card.loanId}-${idx}`}
            reconciled={reconciledLoan}
            extensionWindowMinutes={extensionWindowMinutes}
            isExtending={isExtendingLoan}
            onExtendLoan={onExtendLoan}
          />
        );
      })}
    </div>
  );
}
