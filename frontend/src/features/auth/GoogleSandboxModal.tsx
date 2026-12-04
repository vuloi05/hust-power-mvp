import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import type { GoogleAuthRequest } from '../../api/types';
import { GoogleBrandMark, Icon } from '../../components/Icon';
import { focusModalInitialElement, trapModalTabKey } from '../../components/Layout';
import { useI18n } from '../../i18n';

export interface GoogleSandboxModalProps {
  readonly isOpen: boolean;
  readonly isSubmitting: boolean;
  readonly rateLimited?: boolean;
  readonly errorMessage: string | null;
  readonly onClose: () => void;
  readonly onSelectAccount: (payload: GoogleAuthRequest) => Promise<void>;
}

interface SandboxPresetAccount {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly sub: string;
  readonly isFirstTime: boolean;
}

const SANDBOX_PRESETS: readonly SandboxPresetAccount[] = [
  {
    id: 'first-time',
    email: 'minh.google.new@sis.hust.edu.vn',
    name: 'Nguyen Nhat Minh',
    sub: 'sandbox-google-first-time-001',
    isFirstTime: true,
  },
  {
    id: 'existing-student',
    email: 'anh.nm235768@sis.hust.edu.vn',
    name: 'Nguyen Minh Anh',
    sub: 'sandbox-google-20235768',
    isFirstTime: false,
  },
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_SANDBOX_EMAIL_LENGTH = 160;
const MAX_SANDBOX_NAME_LENGTH = 120;
const MAX_SANDBOX_SUB_LENGTH = 128;
const FNV1A_PRIME_32 = 0x01000193;
const FNV1A_OFFSET_PRIMARY = 0x811c9dc5;
const FNV1A_OFFSET_SECONDARY = 0x9e3779b9;
const SANDBOX_HASH_SUFFIX_LENGTH = 16;

function fnv1a32Hex(value: string, seed: number): string {
  let hash = seed >>> 0;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, FNV1A_PRIME_32) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function buildSandboxSub(normalizedEmail: string): string {
  const rawSub = `sandbox-${normalizedEmail}`;
  if (rawSub.length <= MAX_SANDBOX_SUB_LENGTH) {
    return rawSub;
  }
  // Keep exact 128-char bound while preventing prefix collisions for emails > 120 chars.
  const prefixLength = MAX_SANDBOX_SUB_LENGTH - SANDBOX_HASH_SUFFIX_LENGTH - 1;
  const hash16 = `${fnv1a32Hex(normalizedEmail, FNV1A_OFFSET_PRIMARY)}${fnv1a32Hex(
    normalizedEmail,
    FNV1A_OFFSET_SECONDARY,
  )}`;
  return `${rawSub.slice(0, prefixLength)}-${hash16}`;
}

function GoogleSandboxModalBody({
  isSubmitting,
  rateLimited = false,
  errorMessage,
  onClose,
  onSelectAccount,
}: Omit<GoogleSandboxModalProps, 'isOpen'>) {
  const { t } = useI18n();
  const titleId = useId();
  const emailId = useId();
  const nameId = useId();

  const [customEmail, setCustomEmail] = useState<string>('');
  const [customName, setCustomName] = useState<string>('');
  const [localError, setLocalError] = useState<string | null>(null);
  const modalRef = useRef<HTMLElement | null>(null);
  const pendingRef = useRef<boolean>(false);

  // Use layout timing so focus trap and Escape dismissal attach synchronously before paint.
  useLayoutEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    focusModalInitialElement(modalRef.current);

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        event.stopImmediatePropagation();
        if (!isSubmitting && !pendingRef.current) {
          onClose();
        }
        return;
      }
      trapModalTabKey(event, modalRef.current);
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isSubmitting, onClose]);

  const actionDisabled = isSubmitting || rateLimited;

  const handleRequestClose = (): void => {
    if (isSubmitting || pendingRef.current) {
      return;
    }
    onClose();
  };

  const triggerSelect = async (payload: GoogleAuthRequest): Promise<void> => {
    // Synchronous ref lock prevents two clicks within the same render tick from firing duplicate requests.
    if (pendingRef.current || actionDisabled) {
      return;
    }
    pendingRef.current = true;
    setLocalError(null);
    try {
      await onSelectAccount(payload);
    } finally {
      pendingRef.current = false;
    }
  };

  const handleCustomSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pendingRef.current || actionDisabled) {
      return;
    }
    const trimmedEmail = customEmail.trim();
    if (trimmedEmail.length > MAX_SANDBOX_EMAIL_LENGTH || !EMAIL_PATTERN.test(trimmedEmail)) {
      setLocalError(t.auth.validationEmailInvalid);
      return;
    }
    const derivedName = (
      customName.trim() ||
      trimmedEmail.split('@')[0] ||
      'HUST Google User'
    ).slice(0, MAX_SANDBOX_NAME_LENGTH);
    const sandboxSub = buildSandboxSub(trimmedEmail.toLowerCase());
    void triggerSelect({
      sandboxEmail: trimmedEmail,
      sandboxName: derivedName,
      sandboxSub,
    });
  };

  const activeError = localError ?? errorMessage;

  return (
    <div
      className="pl-ws-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div
        role="presentation"
        className="pl-ws-backdrop-dismiss"
        onClick={handleRequestClose}
      />

      <section ref={modalRef} className="pl-panel pl-ws-modal-card pl-auth-modal-card">
        <div className="pl-panel-header">
          <div>
            <h2 id={titleId} className="pl-panel-title">
              <GoogleBrandMark size={20} />
              <span>{t.auth.googleSandboxTitle}</span>
            </h2>
            <p className="pl-note pl-ws-compact-note">{t.auth.googleSandboxSubtitle}</p>
          </div>
          <button
            type="button"
            className="pl-btn pl-ws-compact-btn"
            onClick={handleRequestClose}
            disabled={isSubmitting}
            aria-label={t.common.close}
            title={t.common.close}
          >
            <Icon name="pl-close" size={16} />
          </button>
        </div>

        {activeError && (
          <div className="pl-ws-action-banner is-error" role="alert">
            <div className="pl-ws-action-banner-copy">
              <Icon name="pl-alert" size={16} />
              <span>{activeError}</span>
            </div>
          </div>
        )}

        <div className="pl-auth-sandbox-section">
          <span className="pl-ws-label">{t.auth.googleSandboxPresetsLabel}</span>
          <div className="pl-auth-sandbox-list">
            {SANDBOX_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="pl-auth-sandbox-item"
                disabled={actionDisabled}
                onClick={() => {
                  void triggerSelect({
                    sandboxEmail: preset.email,
                    sandboxName: preset.name.slice(0, MAX_SANDBOX_NAME_LENGTH),
                    sandboxSub: preset.sub.slice(0, MAX_SANDBOX_SUB_LENGTH),
                  });
                }}
              >
                <span className="pl-auth-sandbox-item-main">
                  <strong>{preset.name}</strong>
                  <span className="pl-mono pl-ws-meta-line">{preset.email}</span>
                </span>
                <span
                  className={`pl-chip ${preset.isFirstTime ? 'pl-chip-loading' : 'pl-chip-up'}`}
                >
                  {preset.isFirstTime
                    ? t.auth.googleSandboxNewUserTag
                    : t.auth.googleSandboxExistingUserTag}
                </span>
              </button>
            ))}
          </div>
        </div>

        <form className="pl-auth-form pl-auth-sandbox-custom" onSubmit={handleCustomSubmit}>
          <span className="pl-ws-label">{t.auth.googleSandboxCustomTitle}</span>
          <div className="pl-ws-form-row">
            <label htmlFor={emailId} className="pl-ws-label">
              {t.auth.googleSandboxEmailLabel}
            </label>
            <input
              id={emailId}
              type="email"
              className="pl-ws-input"
              value={customEmail}
              onChange={(event) => {
                setCustomEmail(event.target.value);
                if (localError) {
                  setLocalError(null);
                }
              }}
              placeholder={t.auth.emailPlaceholder}
              maxLength={MAX_SANDBOX_EMAIL_LENGTH}
              required
            />
          </div>

          <div className="pl-ws-form-row">
            <label htmlFor={nameId} className="pl-ws-label">
              {t.auth.googleSandboxNameLabel}
            </label>
            <input
              id={nameId}
              type="text"
              className="pl-ws-input"
              value={customName}
              onChange={(event) => setCustomName(event.target.value)}
              placeholder={t.auth.displayNamePlaceholder}
              maxLength={MAX_SANDBOX_NAME_LENGTH}
            />
          </div>

          <button
            type="submit"
            className="pl-btn pl-btn-primary pl-ws-full-btn"
            disabled={actionDisabled}
          >
            <GoogleBrandMark size={18} />
            <span>
              {isSubmitting ? t.auth.googleSigningIn : t.auth.googleSandboxContinueButton}
            </span>
          </button>
        </form>
      </section>
    </div>
  );
}

export function GoogleSandboxModal({ isOpen, ...props }: GoogleSandboxModalProps) {
  // Unmount body when closed so custom inputs and local validation errors reset cleanly without effect setState.
  if (!isOpen) {
    return null;
  }
  const modalNode = <GoogleSandboxModalBody {...props} />;
  return typeof document !== 'undefined'
    ? createPortal(modalNode, document.body)
    : modalNode;
}
