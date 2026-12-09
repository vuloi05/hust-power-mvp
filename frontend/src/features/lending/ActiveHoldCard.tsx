import * as m from 'motion/react-m';
import { memo, useCallback, useRef, useState } from 'react';
import type { HoldResponse } from '../../api/types';
import { Icon } from '../../components/Icon';
import {
  ONE_MINUTE_MS,
  formatCountdownMmSs,
  getRemainingMs,
} from '../../config/clock';
import { useI18n } from '../../i18n';
import { HoldQrModal } from './HoldQrModal';
import './holdQrModal.css';

export interface ActiveHoldCardProps {
  readonly activeHold: HoldResponse;
  readonly tickNowMs: number;
  readonly onCancelHold: (holdId: number) => Promise<void>;
  readonly isCancelling: boolean;
  readonly rateLimitRemainingSeconds: number;
  readonly variant?: 'panel' | 'embedded';
}

export const ActiveHoldCard = memo(function ActiveHoldCard({
  activeHold,
  tickNowMs,
  onCancelHold,
  isCancelling,
  rateLimitRemainingSeconds,
  variant = 'panel',
}: ActiveHoldCardProps) {
  const { t } = useI18n();
  const [openForHoldId, setOpenForHoldId] = useState<number | null>(null);
  const viewQrButtonRef = useRef<HTMLButtonElement | null>(null);

  const remainingMs = getRemainingMs(activeHold.expiresAt, tickNowMs);
  const holdExpired = remainingMs <= 0;
  const isHoldUrgent =
    activeHold.status === 'HELD' &&
    remainingMs > 0 &&
    remainingMs < ONE_MINUTE_MS;
  const isHoldUrgentOrExpired = isHoldUrgent || holdExpired;
  const urgencyLevel = holdExpired ? 'expired' : isHoldUrgent ? 'urgent' : 'normal';
  const rateLimited = rateLimitRemainingSeconds > 0;
  const isQrModalOpen =
    activeHold.status === 'HELD' && openForHoldId === activeHold.holdId;
  const handleCloseQrModal = useCallback(() => {
    setOpenForHoldId(null);
  }, []);

  const content = (
    <>
      <div className="pl-ws-hold-header">
        <strong>{t.lending.holdCardTitle}</strong>
        <div className="pl-ws-hold-badges">
          {isHoldUrgentOrExpired && (
            <span className="pl-chip pl-chip-down">{t.lending.expiringSoonBadge}</span>
          )}
          <span className="pl-chip pl-chip-up pl-tabular">{activeHold.counterCode}</span>
        </div>
      </div>

      <div className="pl-ws-hold-compact-summary">
        <div className="pl-ws-hold-compact-top">
          <div className="pl-ws-hold-compact-code">
            <span className="pl-ws-label">{t.lending.pickupCodeLabel}</span>
            <strong className="pl-ws-pickup-code pl-tabular">{activeHold.pickupCode}</strong>
          </div>
          <span
            className={`pl-chip pl-tabular ${
              isHoldUrgentOrExpired ? 'pl-chip-down' : 'pl-chip-loading'
            }`}
          >
            {t.lending.holdCountdownLabel(formatCountdownMmSs(remainingMs))}
          </span>
        </div>

        {(activeHold.requestedLoanMinutes !== undefined || activeHold.needExtensionCord) && (
          <div className="pl-ws-hold-compact-chips">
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
        )}
      </div>

      <p className="pl-note pl-ws-compact-note">{t.lending.qrCaption}</p>

      {holdExpired && (
        <p className="pl-alert-body" role="status">
          {t.lending.holdExpiredNotice}
        </p>
      )}

      <div className="pl-ws-hold-card-actions">
        <button
          ref={viewQrButtonRef}
          type="button"
          className="pl-btn pl-btn-primary"
          onClick={() => setOpenForHoldId(activeHold.holdId)}
          disabled={activeHold.status !== 'HELD'}
          data-testid="hold-view-qr-btn"
        >
          <Icon name="pl-qr" size={16} />
          <span>{t.lending.viewQrButton}</span>
        </button>

        <button
          type="button"
          className="pl-btn pl-ws-compact-btn"
          onClick={() => void onCancelHold(activeHold.holdId)}
          disabled={isCancelling || rateLimited}
        >
          <Icon name="pl-close" size={16} />
          <span>{t.lending.cancelHoldButton}</span>
        </button>
      </div>

      <HoldQrModal
        isOpen={isQrModalOpen}
        activeHold={activeHold}
        tickNowMs={tickNowMs}
        onClose={handleCloseQrModal}
        returnFocusRef={viewQrButtonRef}
      />
    </>
  );

  if (variant === 'embedded') {
    return (
      <m.div
        className={`pl-ws-active-hold-card ${isHoldUrgentOrExpired ? 'is-urgent' : ''}`.trim()}
        data-hold-urgency={urgencyLevel}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -10 }}
        transition={{ duration: 0.2 }}
      >
        {content}
      </m.div>
    );
  }

  return (
    <section
      className={`pl-panel pl-ws-active-hold-card ${isHoldUrgentOrExpired ? 'is-urgent' : ''}`.trim()}
      data-hold-urgency={urgencyLevel}
      aria-label={t.lending.holdCardTitle}
    >
      {content}
    </section>
  );
});
