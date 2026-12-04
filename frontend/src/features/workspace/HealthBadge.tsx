import { Icon } from '../../components/Icon';
import { useI18n } from '../../i18n';
import type { HealthState } from './types';

export interface HealthBadgeProps {
  readonly health: HealthState;
  readonly onRetry: () => void;
}

export function HealthBadge({ health, onRetry }: HealthBadgeProps) {
  const { t } = useI18n();

  if (health.kind === 'up') {
    return (
      <span
        className="pl-chip pl-chip-up pl-ws-health-chip"
        role="status"
        aria-live="polite"
        aria-label={t.nav.serverStatusUp}
        title={t.nav.serverStatusUp}
      >
        <Icon name="pl-check" size={16} />
        <span className="pl-ws-hide-laptop">{t.nav.serverStatusUp}</span>
        <span className="pl-ws-show-laptop pl-tabular" aria-hidden="true">
          UP
        </span>
      </span>
    );
  }

  if (health.kind === 'checking') {
    return (
      <span
        className="pl-chip pl-chip-loading pl-ws-health-chip"
        role="status"
        aria-live="polite"
        aria-label={t.nav.serverStatusChecking}
        title={t.nav.serverStatusChecking}
      >
        <Icon name="pl-clock" size={16} />
        <span className="pl-ws-hide-laptop">{t.nav.serverStatusChecking}</span>
        <span className="pl-ws-show-laptop" aria-hidden="true">
          ...
        </span>
      </span>
    );
  }

  const downLabel = `${t.nav.serverStatusDown}${
    health.httpStatus !== undefined ? ` (${health.httpStatus})` : ''
  }`;

  return (
    <div className="pl-ws-health-down-group" role="status" aria-live="polite">
      <span
        className="pl-chip pl-chip-down pl-ws-health-chip"
        aria-label={downLabel}
        title={downLabel}
      >
        <Icon name="pl-alert" size={16} />
        <span className="pl-ws-hide-laptop">{downLabel}</span>
        <span className="pl-ws-show-laptop pl-tabular" aria-hidden="true">
          {health.httpStatus !== undefined ? 'ERR' : 'DOWN'}
        </span>
      </span>
      <button
        type="button"
        className="pl-btn pl-ws-compact-btn"
        onClick={onRetry}
        aria-label={t.common.retry}
        title={t.common.retry}
      >
        <Icon name="pl-camera-reset" size={16} />
        <span className="pl-ws-hide-laptop">{t.common.retry}</span>
      </button>
    </div>
  );
}
