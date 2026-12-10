import { Icon } from '../../components/Icon';
import { useI18n } from '../../i18n';
import './sseSupersededNotice.css';

export interface SseSupersededNoticeProps {
  readonly isSuperseded: boolean;
  readonly onReconnect: () => void;
}

export function SseSupersededNotice({ isSuperseded, onReconnect }: SseSupersededNoticeProps) {
  const { t } = useI18n();

  if (!isSuperseded) {
    return null;
  }

  return (
    <div
      className="pl-sse-superseded-notice"
      role="status"
      aria-live="polite"
      aria-label={t.lending.sseSupersededRegionAria}
      data-testid="sse-superseded-notice"
    >
      <div className="pl-sse-superseded-copy">
        <Icon name="pl-wifi-off" size={16} />
        <span>{t.lending.sseSupersededMessage}</span>
      </div>
      <button
        type="button"
        className="pl-btn pl-sse-superseded-btn"
        data-testid="sse-superseded-reconnect"
        onClick={onReconnect}
      >
        <Icon name="pl-refresh" size={16} />
        <span>{t.lending.sseReconnectButton}</span>
      </button>
    </div>
  );
}
