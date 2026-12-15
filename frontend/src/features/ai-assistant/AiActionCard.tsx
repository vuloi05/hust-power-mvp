import { isSafeAiLink } from '../../api';
import type { AiPendingAction, AiPendingActionStatus } from '../../api/types';
import { Icon } from '../../components/Icon';
import { formatLocaleTimestamp, useI18n } from '../../i18n';
import { resolveAiActionTitle, resolveAiToolLabel } from './AiRichCard';

export { isSafeAiLink };

function resolveActionStatusKey(status: string | undefined): AiPendingActionStatus {
  switch (status) {
    case 'EXECUTING':
    case 'EXECUTED':
    case 'CANCELLED':
    case 'FAILED':
    case 'EXPIRED':
      return status;
    default:
      return 'PENDING';
  }
}

function statusChipClass(status: AiPendingActionStatus): string {
  switch (status) {
    case 'EXECUTED':
      return 'pl-chip-up';
    case 'FAILED':
    case 'EXPIRED':
      return 'pl-chip-down';
    case 'EXECUTING':
      return 'pl-chip-loading';
    default:
      return '';
  }
}

export interface AiActionCardProps {
  readonly action: AiPendingAction;
  readonly isConfirming: boolean;
  readonly onConfirm: (action: AiPendingAction) => void;
  readonly onCancel: (actionId: string) => void;
}

export function AiActionCard({
  action,
  isConfirming,
  onConfirm,
  onCancel,
}: AiActionCardProps) {
  const { language, t } = useI18n();
  const statusKey = resolveActionStatusKey(action.status);
  const isPending = statusKey === 'PENDING';
  const effectiveStatus: AiPendingActionStatus =
    isConfirming && isPending ? 'EXECUTING' : statusKey;

  const actionTitle = resolveAiActionTitle(t, action.tool);
  const actionToolLabel = resolveAiToolLabel(t, action.tool);

  return (
    <div className="pl-ai-action-card" role="region" aria-label={actionTitle}>
      <div className="pl-ai-action-head">
        <strong className="pl-ws-subheading">
          <Icon name="pl-spark" size={16} />
          <span>{actionTitle}</span>
        </strong>
        <span className={`pl-chip ${statusChipClass(effectiveStatus)}`}>
          {t.ai.actionStatusLabels[effectiveStatus]}
        </span>
      </div>

      <p className="pl-ai-action-summary">{action.summary}</p>

      <div className="pl-ai-tools-row">
        <span className="pl-chip">{actionToolLabel}</span>
        {action.expiresAt && (
          <span className="pl-ws-meta-line pl-tabular">
            {t.ai.actionExpiresAt(formatLocaleTimestamp(action.expiresAt, language))}
          </span>
        )}
      </div>

      {isPending && (
        <div className="pl-ai-action-actions">
          <button
            type="button"
            className="pl-btn pl-btn-primary pl-ws-compact-btn"
            disabled={isConfirming}
            onClick={() => onConfirm(action)}
          >
            <Icon name="pl-check" size={16} />
            <span>
              {isConfirming ? t.ai.actionConfirmingButton : t.ai.actionConfirmButton}
            </span>
          </button>
          <button
            type="button"
            className="pl-btn pl-ws-compact-btn"
            disabled={isConfirming}
            onClick={() => onCancel(action.actionId)}
          >
            <Icon name="pl-close" size={16} />
            <span>{t.ai.actionCancelButton}</span>
          </button>
        </div>
      )}
    </div>
  );
}
