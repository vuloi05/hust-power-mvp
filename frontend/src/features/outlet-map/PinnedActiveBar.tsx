import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useState } from 'react';
import type { DeskSessionResponse, HoldResponse, LoanResponse } from '../../api/types';
import { Icon, StatusMarker } from '../../components/Icon';
import {
  formatCountdownHhMmSs,
  formatCountdownMmSs,
  getRemainingMs,
} from '../../config/clock';
import { useI18n } from '../../i18n';
import { deriveCrossModeStatusSummary } from '../workspace/activeIndicators';

export interface PinnedActiveBarProps {
  readonly activeDesk: DeskSessionResponse | null;
  readonly activeHold?: HoldResponse | null;
  readonly activeLoan?: LoanResponse | null;
  readonly tickNowMs: number;
  readonly isLeaving: boolean;
  readonly onLeaveDesk: () => void;
  readonly onJumpToDesk: (roomCode: string, deskId: number) => void;
  readonly onJumpToLending?: (counterCode?: string) => void;
}

export function PinnedActiveBar({
  activeDesk,
  activeHold = null,
  activeLoan = null,
  tickNowMs,
  isLeaving,
  onLeaveDesk,
  onJumpToDesk,
  onJumpToLending,
}: PinnedActiveBarProps) {
  const { t } = useI18n();
  const [isExpandedMobile, setIsExpandedMobile] = useState<boolean>(false);
  const statusSummary = deriveCrossModeStatusSummary(
    activeDesk,
    activeHold,
    activeLoan,
    tickNowMs,
  );

  const hasDesk = statusSummary.deskActive && activeDesk !== null;
  const hasLoan = statusSummary.lendingKind === 'loan' && activeLoan !== null;
  const hasHold = statusSummary.lendingKind === 'hold' && activeHold !== null;
  const isVisible = hasDesk || hasLoan || hasHold;
  const isLendingUrgent = statusSummary.lendingTone === 'urgent';

  const deskRemainingMs = hasDesk
    ? getRemainingMs(activeDesk.autoResetAt, tickNowMs)
    : 0;
  const deskCountdownText = formatCountdownHhMmSs(deskRemainingMs);

  const lendingCountdownText = hasLoan
    ? formatCountdownHhMmSs(statusSummary.lendingRemainingMs)
    : hasHold
      ? formatCountdownMmSs(statusSummary.lendingRemainingMs)
      : '';

  const lendingTitle = hasLoan
    ? t.lending.pinnedLoanTitle(activeLoan.counterCode, activeLoan.batterySerial)
    : hasHold
      ? t.lending.pinnedHoldTitle(activeHold.counterCode, activeHold.pickupCode)
      : '';

  const lendingUrgentBadgeText =
    statusSummary.lendingUrgency === 'overdue'
      ? t.lending.loanStatuses.OVERDUE
      : isLendingUrgent
        ? t.lending.expiringSoonBadge
        : null;

  const barAriaLabel =
    hasDesk && (hasLoan || hasHold)
      ? `${t.outletMap.pinnedBarTitle(activeDesk.deskCode, activeDesk.roomCode)} · ${lendingTitle}`
      : hasDesk
        ? t.outletMap.pinnedBarTitle(activeDesk.deskCode, activeDesk.roomCode)
        : lendingTitle;

  return (
    <AnimatePresence>
      {isVisible && (
        <m.aside
          key="pinned-active-bar"
          className={`pl-ws-pinned-bar ${isLendingUrgent ? 'has-urgent' : ''} ${
            hasDesk && (hasLoan || hasHold) ? 'has-dual-segments' : ''
          } ${isExpandedMobile ? 'is-expanded-mobile' : ''}`.trim()}
          initial={{ y: 12 }}
          animate={{ y: 0 }}
          exit={{ y: 12 }}
          transition={{ duration: 0.2 }}
          aria-label={barAriaLabel}
        >
          {hasDesk && activeDesk && (
            <div className="pl-ws-pinned-segment is-desk">
              <div className="pl-ws-pinned-info">
                <StatusMarker status="outlet-in-use" />
                <div className="pl-ws-pinned-copy">
                  <strong className="pl-tabular">
                    <span className={isExpandedMobile ? undefined : 'pl-ws-hide-mobile'}>
                      {t.outletMap.pinnedBarTitle(activeDesk.deskCode, activeDesk.roomCode)}
                    </span>
                    {!isExpandedMobile && (
                      <span className="pl-ws-show-mobile">
                        {t.outletMap.pinnedBarMobileDesk(activeDesk.deskCode, activeDesk.roomCode)}
                      </span>
                    )}
                  </strong>
                  <span className="pl-ws-pinned-countdown pl-tabular">
                    <span className={isExpandedMobile ? undefined : 'pl-ws-hide-mobile'}>
                      {t.outletMap.pinnedBarAutoReset(deskCountdownText)}
                    </span>
                    {!isExpandedMobile && (
                      <span className="pl-ws-show-mobile">
                        {t.outletMap.pinnedBarMobileCountdown(deskCountdownText)}
                      </span>
                    )}
                  </span>
                </div>
              </div>

              <div className="pl-ws-pinned-actions">
                <button
                  type="button"
                  className="pl-btn pl-ws-compact-btn"
                  aria-label={activeDesk.roomCode}
                  title={activeDesk.roomCode}
                  onClick={() => onJumpToDesk(activeDesk.roomCode, activeDesk.deskId)}
                >
                  <Icon name="pl-desk" size={16} />
                  <span className="pl-ws-hide-mobile pl-tabular">{activeDesk.roomCode}</span>
                </button>
                <button
                  type="button"
                  className="pl-btn pl-btn-primary pl-ws-compact-btn"
                  aria-label={
                    isLeaving
                      ? t.outletMap.leavingDeskButton
                      : t.outletMap.leaveDeskButton
                  }
                  title={t.outletMap.leaveDeskButton}
                  onClick={onLeaveDesk}
                  disabled={isLeaving}
                >
                  <Icon name="pl-leave" size={16} />
                  <span>
                    {isLeaving
                      ? t.outletMap.leavingDeskButton
                      : t.outletMap.leaveDeskButton}
                  </span>
                </button>
              </div>
            </div>
          )}

          {(hasLoan || hasHold) && (
            <div
              className={`pl-ws-pinned-segment is-lending ${
                isLendingUrgent ? 'is-urgent' : ''
              }`.trim()}
              data-lending-urgency={statusSummary.lendingUrgency}
            >
              <div className="pl-ws-pinned-info">
                {isLendingUrgent ? (
                  <span className="pl-ws-pinned-urgent-icon" aria-hidden="true">
                    <Icon name="pl-alert" size={20} />
                  </span>
                ) : (
                  <StatusMarker status="powerbank-ready" />
                )}
                <div className="pl-ws-pinned-copy">
                  <div className="pl-ws-pinned-title-row">
                    <strong className="pl-tabular">{lendingTitle}</strong>
                    {lendingUrgentBadgeText && (
                      <span className="pl-chip pl-chip-down">{lendingUrgentBadgeText}</span>
                    )}
                  </div>
                  <span
                    className={`pl-ws-pinned-countdown pl-tabular ${
                      isLendingUrgent ? 'is-urgent' : ''
                    }`.trim()}
                  >
                    {hasLoan
                      ? t.lending.loanCountdownLabel(lendingCountdownText)
                      : t.lending.holdCountdownLabel(lendingCountdownText)}
                  </span>
                </div>
              </div>

              <div className="pl-ws-pinned-actions">
                <button
                  type="button"
                  className="pl-btn pl-ws-compact-btn pl-btn-icon-mobile"
                  aria-label={t.lending.pinnedJumpToLending}
                  title={t.lending.pinnedJumpToLending}
                  onClick={() =>
                    onJumpToLending?.(activeLoan?.counterCode ?? activeHold?.counterCode)
                  }
                >
                  <Icon name="pl-power-bank" size={16} />
                  <span className="pl-btn-label-desktop">
                    {t.lending.pinnedJumpToLending}
                  </span>
                </button>
              </div>
            </div>
          )}

          {hasDesk && (hasLoan || hasHold) && (
            <button
              type="button"
              className="pl-btn pl-ws-compact-btn pl-ws-mobile-controls"
              aria-expanded={isExpandedMobile}
              aria-label={
                isExpandedMobile ? t.nav.compactCollapseBar : t.nav.compactExpandBar
              }
              onClick={() => setIsExpandedMobile((prev) => !prev)}
            >
              <Icon
                name="pl-chevron-down"
                size={16}
                className={`pl-ws-chevron ${isExpandedMobile ? 'is-open' : ''}`.trim()}
              />
            </button>
          )}
        </m.aside>
      )}
    </AnimatePresence>
  );
}
