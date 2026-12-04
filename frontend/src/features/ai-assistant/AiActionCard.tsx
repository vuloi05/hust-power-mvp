import type { AiPendingAction, AiPendingActionStatus } from '../../api/types';
import { Icon } from '../../components/Icon';
import { formatLocaleTimestamp, useI18n } from '../../i18n';

const SAFE_ORIGIN = 'https://powerlink.local';
const SAFE_ROUTE_PREFIXES = ['/map', '/lending', '/staff', '/admin'] as const;
const DOT_SEGMENT_PATTERN = /(^|\/)\.\.?(\/|$)/;

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 31 || code === 127) {
      return true;
    }
  }
  return false;
}

export function isSafeAiLink(to: string): boolean {
  const trimmed = to.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    hasControlChars(trimmed) ||
    /%5c|%00/i.test(trimmed)
  ) {
    return false;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    return false;
  }

  if (
    !decoded.startsWith('/') ||
    decoded.startsWith('//') ||
    decoded.includes('\\') ||
    hasControlChars(decoded)
  ) {
    return false;
  }

  // Reject raw, single-encoded (%2e), and double/multi-encoded (%252e) dot-segment traversal.
  const rawPath = trimmed.split(/[?#]/, 1)[0] ?? '';
  const decodedPath = decoded.split(/[?#]/, 1)[0] ?? '';
  if (
    DOT_SEGMENT_PATTERN.test(rawPath) ||
    DOT_SEGMENT_PATTERN.test(decodedPath) ||
    /%2e/i.test(rawPath) ||
    /%2e/i.test(decodedPath)
  ) {
    return false;
  }

  let probePath = decodedPath;
  for (let pass = 0; pass < 2 && /%[0-9a-f]{2}/i.test(probePath); pass += 1) {
    try {
      const next = decodeURIComponent(probePath);
      if (next === probePath) {
        break;
      }
      probePath = next;
    } catch {
      return false;
    }
    if (DOT_SEGMENT_PATTERN.test(probePath) || /%2e/i.test(probePath) || probePath.includes('\\')) {
      return false;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, SAFE_ORIGIN);
  } catch {
    return false;
  }

  if (parsed.origin !== SAFE_ORIGIN) {
    return false;
  }

  const normalizedPath = parsed.pathname;
  if (DOT_SEGMENT_PATTERN.test(normalizedPath) || /%2e/i.test(normalizedPath)) {
    return false;
  }

  return SAFE_ROUTE_PREFIXES.some(
    (prefix) => normalizedPath === prefix || normalizedPath.startsWith(`${prefix}/`),
  );
}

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

  return (
    <div className="pl-ai-action-card" role="region" aria-label={t.ai.actionCardTitle}>
      <div className="pl-ai-action-head">
        <strong className="pl-ws-subheading">
          <Icon name="pl-spark" size={16} />
          <span>{t.ai.actionCardTitle}</span>
        </strong>
        <span className={`pl-chip ${statusChipClass(effectiveStatus)}`}>
          {t.ai.actionStatusLabels[effectiveStatus]}
        </span>
      </div>

      <p className="pl-ai-action-summary">{action.summary}</p>

      <div className="pl-ai-tools-row">
        <span className="pl-chip pl-mono">{action.tool}</span>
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
