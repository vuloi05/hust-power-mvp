import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { isValidStudentCode } from '../../api';
import { Icon } from '../../components/Icon';
import { useI18n } from '../../i18n';

export interface StudentSessionChipProps {
  readonly studentCode: string;
  readonly sessionTokenActive: boolean;
  readonly focusTriggerTick: number;
  readonly onConnect: (studentCode: string) => Promise<boolean>;
  readonly onDisconnect: () => void;
}

const DEMO_PRIMARY_CODE = '20225678';
const DEMO_SECONDARY_CODE = '20219999';

export function StudentSessionChip({
  studentCode,
  sessionTokenActive,
  focusTriggerTick,
  onConnect,
  onDisconnect,
}: StudentSessionChipProps) {
  const { t } = useI18n();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [draftCode, setDraftCode] = useState<string>(studentCode);
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (focusTriggerTick > 0) {
      inputRef.current?.focus();
    }
  }, [focusTriggerTick]);

  const handleSubmitCode = async (rawCode: string) => {
    const trimmed = rawCode.trim();
    if (!isValidStudentCode(trimmed)) {
      setLocalError(t.student.invalidCodeError);
      return;
    }

    setLocalError(null);
    setIsSubmitting(true);
    try {
      const ok = await onConnect(trimmed);
      if (ok) {
        setDraftCode(trimmed);
        setIsEditing(false);
      } else if (studentCode) {
        setDraftCode(studentCode);
        setIsEditing(false);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void handleSubmitCode(draftCode);
  };

  if (studentCode && !isEditing) {
    return (
      <div className="pl-ws-student-active" aria-label={t.student.identityBarLabel}>
        <span className="pl-chip pl-chip-up pl-tabular">
          <Icon name="pl-check" size={16} />
          <span>{t.student.activeStudentBadge(studentCode)}</span>
        </span>
        {sessionTokenActive && (
          <span className="pl-ws-session-badge pl-ws-hide-laptop">
            {t.student.sessionTokenActive}
          </span>
        )}
        <button
          type="button"
          className="pl-btn pl-ws-compact-btn"
          aria-label={t.student.disconnectButton}
          title={t.student.disconnectButton}
          onClick={() => {
            setDraftCode(studentCode);
            setIsEditing(true);
          }}
        >
          <Icon name="pl-close" size={16} />
          <span className="pl-ws-hide-laptop">{t.student.disconnectButton}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="pl-ws-student-form-wrap">
      <form
        className="pl-ws-student-form"
        onSubmit={handleFormSubmit}
        aria-label={t.student.identityBarLabel}
      >
        <label htmlFor={inputId} className="pl-sr-only">
          {t.student.inputLabel}
        </label>
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          className="pl-ws-input pl-tabular"
          value={draftCode}
          onChange={(event) => {
            setDraftCode(event.target.value);
            if (localError) {
              setLocalError(null);
            }
          }}
          placeholder={t.student.inputPlaceholder}
          aria-invalid={localError ? 'true' : undefined}
          maxLength={20}
        />
        <button
          type="submit"
          className="pl-btn pl-btn-primary pl-ws-compact-btn"
          aria-label={t.student.connectButton}
          title={t.student.connectButton}
          disabled={isSubmitting}
        >
          <Icon name="pl-check" size={16} />
          <span className="pl-ws-hide-laptop">{t.student.connectButton}</span>
        </button>
        <button
          type="button"
          className="pl-btn pl-ws-compact-btn pl-tabular"
          onClick={() => void handleSubmitCode(DEMO_PRIMARY_CODE)}
          disabled={isSubmitting}
          title={t.student.demoPresetsLabel}
        >
          {DEMO_PRIMARY_CODE}
        </button>
        <button
          type="button"
          className="pl-btn pl-ws-compact-btn pl-tabular pl-ws-hide-mobile pl-ws-hide-laptop"
          onClick={() => void handleSubmitCode(DEMO_SECONDARY_CODE)}
          disabled={isSubmitting}
          title={t.student.demoPresetsLabel}
        >
          {DEMO_SECONDARY_CODE}
        </button>
        {studentCode && (
          <button
            type="button"
            className="pl-btn pl-ws-compact-btn"
            aria-label={t.common.clear}
            title={t.common.clear}
            onClick={() => {
              setIsEditing(false);
              onDisconnect();
            }}
          >
            <Icon name="pl-close" size={16} />
            <span className="pl-ws-hide-laptop">{t.common.clear}</span>
          </button>
        )}
      </form>
      {localError && (
        <span className="pl-ws-inline-error" role="alert">
          {localError}
        </span>
      )}
    </div>
  );
}
