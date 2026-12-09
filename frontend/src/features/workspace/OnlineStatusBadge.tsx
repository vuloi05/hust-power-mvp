import { Icon, type IconName } from '../../components/Icon';
import { useI18n } from '../../i18n';
import type { HealthState, OnlineStatusKind } from './types';

export interface OnlineStatusBadgeProps {
  readonly health: HealthState;
  readonly onRetry: () => void;
  readonly compactInHeader?: boolean;
}

export function resolveOnlineStatus(health: HealthState): OnlineStatusKind {
  if (health.onlineStatus) {
    return health.onlineStatus;
  }
  if (health.kind === 'up') {
    return 'online';
  }
  if (health.kind === 'checking') {
    return 'reconnecting';
  }
  return 'server-unavailable';
}

export function OnlineStatusBadge({
  health,
  onRetry,
  compactInHeader = false,
}: OnlineStatusBadgeProps) {
  const { t } = useI18n();
  const onlineStatus = resolveOnlineStatus(health);

  const iconByStatus: Record<OnlineStatusKind, IconName> = {
    online: 'pl-check',
    reconnecting: 'pl-refresh',
    offline: 'pl-wifi-off',
    'server-unavailable': 'pl-alert',
  };

  const labelByStatus: Record<OnlineStatusKind, string> = {
    online: t.nav.onlineStatusOnline,
    reconnecting: t.nav.onlineStatusReconnecting,
    offline: t.nav.onlineStatusOffline,
    'server-unavailable': t.nav.onlineStatusServerUnavailable,
  };

  const shortByStatus: Record<OnlineStatusKind, string> = {
    online: 'ON',
    reconnecting: '...',
    offline: 'OFF',
    'server-unavailable': health.kind === 'down' && health.httpStatus !== undefined ? 'ERR' : 'DOWN',
  };

  const chipClass =
    onlineStatus === 'online'
      ? 'pl-chip-up'
      : onlineStatus === 'reconnecting'
        ? 'pl-chip-loading'
        : 'pl-chip-down';

  const statusLabel = labelByStatus[onlineStatus];
  const fullLabel =
    onlineStatus === 'server-unavailable' &&
    health.kind === 'down' &&
    health.httpStatus !== undefined
      ? `${statusLabel} (${health.httpStatus})`
      : statusLabel;

  const badgeChip = (
    <span
      className={`pl-chip ${chipClass} pl-ws-health-chip pl-ws-online-badge is-${onlineStatus}`}
      data-online-status={onlineStatus}
      role="status"
      aria-live="polite"
      aria-label={`${t.nav.onlineStatusLabel}: ${fullLabel}`}
      title={`${t.nav.onlineStatusLabel}: ${fullLabel}`}
    >
      <span className={`pl-ws-status-dot is-${onlineStatus}`} aria-hidden="true" />
      <Icon name={iconByStatus[onlineStatus]} size={16} />
      <span className={compactInHeader ? 'pl-ws-hide-laptop' : undefined}>{fullLabel}</span>
      {compactInHeader && (
        <span className="pl-ws-show-laptop pl-tabular" aria-hidden="true">
          {shortByStatus[onlineStatus]}
        </span>
      )}
    </span>
  );

  if (onlineStatus === 'online') {
    return badgeChip;
  }

  return (
    <div className="pl-ws-health-down-group" data-online-status={onlineStatus}>
      {badgeChip}
      {onlineStatus !== 'offline' && (
        <button
          type="button"
          className="pl-btn pl-ws-compact-btn"
          onClick={onRetry}
          aria-label={t.common.retry}
          title={t.common.retry}
        >
          <Icon name="pl-camera-reset" size={16} />
          <span className={compactInHeader ? 'pl-ws-hide-laptop' : undefined}>{t.common.retry}</span>
        </button>
      )}
    </div>
  );
}
