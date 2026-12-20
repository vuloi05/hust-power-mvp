import { memo } from 'react';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import type { LoanResponse } from '../../api/types';
import { Icon } from '../../components/Icon';
import {
  ONE_MINUTE_MS,
  formatCountdownHhMmSs,
  getRemainingMs,
  isLoanExpiringSoon,
  isLoanOverdue,
  isWithinExtensionWindow,
} from '../../config/clock';
import { useI18n } from '../../i18n';

export interface ActiveLoanPanelProps {
  readonly activeLoan: LoanResponse | null;
  readonly history: readonly LoanResponse[];
  readonly tickNowMs: number;
  readonly onExtendLoan: (loanId: number, extendMinutes: 30 | 60) => Promise<void>;
  readonly isExtending: boolean;
  readonly rateLimitRemainingSeconds: number;
  readonly extensionWindowMinutes?: number;
  readonly loanReminderMinutes?: number;
  readonly showActiveLoan?: boolean;
  readonly showHistory?: boolean;
}

const RING_RADIUS = 38;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export const ActiveLoanPanel = memo(function ActiveLoanPanel({
  activeLoan,
  history,
  tickNowMs,
  onExtendLoan,
  isExtending,
  rateLimitRemainingSeconds,
  extensionWindowMinutes = 120,
  loanReminderMinutes = 10,
  showActiveLoan = true,
  showHistory = true,
}: ActiveLoanPanelProps) {
  const { t } = useI18n();

  const remainingMs = activeLoan ? getRemainingMs(activeLoan.dueAt, tickNowMs) : 0;
  const expiringSoon = activeLoan
    ? isLoanExpiringSoon(activeLoan, tickNowMs, loanReminderMinutes * ONE_MINUTE_MS)
    : false;
  const overdue = activeLoan ? isLoanOverdue(activeLoan, tickNowMs) : false;
  const withinExtensionWindow = activeLoan
    ? isWithinExtensionWindow(activeLoan, tickNowMs, extensionWindowMinutes)
    : false;
  const isUrgent = expiringSoon || overdue;
  const urgencyLevel = overdue
    ? 'overdue'
    : expiringSoon
      ? 'expiring-soon'
      : 'normal';

  const totalDurationMs = activeLoan
    ? Math.max(1, Date.parse(activeLoan.dueAt) - Date.parse(activeLoan.checkedOutAt))
    : 1;
  const progressRatio = activeLoan
    ? Math.min(1, Math.max(0, remainingMs / totalDurationMs))
    : 0;
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progressRatio);

  const minutesLeft = Math.max(1, Math.ceil(remainingMs / 60_000));
  const quotaReached =
    activeLoan !== null && activeLoan.extensionCount >= activeLoan.maxExtensions;
  const canExtend =
    activeLoan !== null &&
    activeLoan.status === 'ACTIVE' &&
    !overdue &&
    !quotaReached &&
    withinExtensionWindow &&
    !isExtending &&
    rateLimitRemainingSeconds <= 0;

  const dueTimeClockLabel = activeLoan
    ? new Intl.DateTimeFormat('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Ho_Chi_Minh',
      }).format(new Date(activeLoan.dueAt))
    : '';

  return (
    <section
      className="pl-panel pl-ws-loan-panel"
      aria-labelledby={showActiveLoan ? 'pl-loan-heading' : 'pl-loan-history-heading'}
    >
      {showActiveLoan && (
        <div className="pl-panel-header">
          <h2 id="pl-loan-heading" className="pl-panel-title">
            <Icon name="pl-clock" size={20} />
            <span>{t.lending.activeLoanTitle}</span>
          </h2>
          {activeLoan && (
            <span
              className={`pl-chip ${isUrgent ? 'pl-chip-down' : 'pl-chip-up'}`}
            >
              {overdue
                ? t.lending.loanStatuses.OVERDUE
                : expiringSoon
                  ? t.lending.expiringSoonBadge
                  : t.lending.loanStatuses[activeLoan.status]}
            </span>
          )}
        </div>
      )}

      {showActiveLoan && (
        <AnimatePresence mode="wait">
          {activeLoan ? (
            <m.div
              key={`loan-${activeLoan.loanId}`}
              className={`pl-ws-loan-card ${
                overdue ? 'is-overdue is-urgent' : expiringSoon ? 'is-expiring-soon is-urgent' : ''
              }`.trim()}
              data-loan-urgency={urgencyLevel}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
            >
              <div className="pl-ws-loan-timer-row">
                <div className="pl-ws-loan-ring">
                  <svg viewBox="0 0 92 92" width={92} height={92} aria-hidden="true" focusable="false">
                    <circle
                      cx="46"
                      cy="46"
                      r={RING_RADIUS}
                      fill="none"
                      stroke="var(--pl-border-subtle)"
                      strokeWidth="6"
                    />
                    <circle
                      cx="46"
                      cy="46"
                      r={RING_RADIUS}
                      fill="none"
                      stroke={
                        isUrgent
                          ? 'var(--pl-status-maintenance-fg)'
                          : 'var(--pl-status-powerbank-ready-fg)'
                      }
                      strokeWidth="6"
                      strokeLinecap="round"
                      strokeDasharray={RING_CIRCUMFERENCE}
                      strokeDashoffset={Number.isFinite(strokeDashoffset) ? strokeDashoffset : 0}
                      transform="rotate(-90 46 46)"
                    />
                  </svg>
                </div>

                <div className="pl-ws-loan-summary">
                  <strong
                    className={`pl-ws-loan-countdown pl-tabular ${
                      isUrgent ? 'is-urgent' : ''
                    }`.trim()}
                  >
                    {formatCountdownHhMmSs(remainingMs)}
                  </strong>
                  <span className="pl-ws-meta-line pl-tabular">
                    {t.lending.loanCountdownLabel(formatCountdownHhMmSs(remainingMs))}
                  </span>
                  <div className="pl-ws-loan-chips">
                    <span className="pl-chip pl-tabular" data-testid="active-loan-id-chip">
                      #{activeLoan.loanId}
                    </span>
                    <span className="pl-chip pl-tabular">
                      {t.lending.batterySerialLabel}: {activeLoan.batterySerial}
                    </span>
                    <span className="pl-chip pl-tabular" data-testid="active-loan-due-time-chip">
                      {dueTimeClockLabel}
                    </span>
                    <span className="pl-chip pl-tabular">
                      {t.lending.batteryChargeLabel(activeLoan.batteryChargePercent)}
                    </span>
                    <span className="pl-chip pl-tabular">{activeLoan.counterCode}</span>
                    {activeLoan.requestedLoanMinutes !== undefined && (
                      <span className="pl-chip pl-tabular">
                        {t.lending.requestedDurationBadge(activeLoan.requestedLoanMinutes)}
                      </span>
                    )}
                    {activeLoan.hasExtensionCord && (
                      <span className="pl-chip">
                        <Icon name="pl-extension-cord" size={16} />
                        <span>{t.lending.extensionCordIncluded}</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {expiringSoon && !overdue && (
                <div className="pl-ws-warning-banner is-urgent" role="alert">
                  <Icon name="pl-alert" size={16} />
                  <span>
                    {t.lending.expiringSoonBanner(
                      minutesLeft,
                      withinExtensionWindow,
                      extensionWindowMinutes,
                    )}
                  </span>
                </div>
              )}

              {overdue && (
                <div className="pl-alert" role="alert">
                  <p className="pl-alert-body">{t.lending.overdueBanner}</p>
                </div>
              )}

              <div className="pl-ws-extend-row">
                <span className="pl-chip pl-tabular">
                  {t.lending.extensionsQuota(
                    activeLoan.extensionCount,
                    activeLoan.maxExtensions,
                  )}
                </span>
                <div className="pl-ws-extend-actions">
                  <button
                    type="button"
                    className="pl-btn pl-ws-compact-btn"
                    disabled={!canExtend}
                    onClick={() => void onExtendLoan(activeLoan.loanId, 30)}
                  >
                    <Icon name="pl-extend" size={16} />
                    <span>{t.lending.extend30Button}</span>
                  </button>
                  <button
                    type="button"
                    className="pl-btn pl-btn-primary pl-ws-compact-btn"
                    disabled={!canExtend}
                    onClick={() => void onExtendLoan(activeLoan.loanId, 60)}
                  >
                    <Icon name="pl-extend" size={16} />
                    <span>{t.lending.extend60Button}</span>
                  </button>
                </div>
              </div>

              {activeLoan.status === 'ACTIVE' &&
                !overdue &&
                !quotaReached &&
                !withinExtensionWindow && (
                  <p className="pl-note pl-ws-compact-note" data-testid="extend-window-locked-hint">
                    {t.lending.extendWindowLockedHint(extensionWindowMinutes)}
                  </p>
                )}
            </m.div>
          ) : null}
        </AnimatePresence>
      )}

      {showHistory && (
        <div className="pl-ws-history-block">
          <h3 id="pl-loan-history-heading" className="pl-ws-subheading">
            {t.lending.loanHistoryTitle}
          </h3>
          {history.length === 0 ? (
            <p className="pl-note pl-ws-compact-note">{t.lending.loanHistoryEmpty}</p>
          ) : (
            <ul className="pl-ws-history-list">
              {history.map((item) => (
                <li key={item.loanId} className="pl-ws-history-item pl-tabular">
                  <span>
                    #{item.loanId} · {item.counterCode} · {item.batterySerial}
                  </span>
                  <span className="pl-chip">{t.lending.loanStatuses[item.status]}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
});
