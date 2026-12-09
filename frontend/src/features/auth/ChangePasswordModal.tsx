import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { ApiError } from '../../api/problemDetail';
import type { AuthUser } from '../../api/types';
import { Icon } from '../../components/Icon';
import { focusModalInitialElement, trapModalTabKey } from '../../components/Layout';
import { useI18n } from '../../i18n';
import { useAuth } from './AuthContext';
import { resolveAuthUiError, toAuthUiError, type AuthUiError } from './authUiError';

export interface ChangePasswordModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
}

type PasswordStrengthLevel = 'weak' | 'fair' | 'strong';

const COMMON_WEAK_PASSWORDS = new Set([
  'password',
  'password123',
  '12345678',
  '123456789',
  'qwerty123',
  'admin123',
  'hustpower',
]);

function evaluatePasswordStrength(password: string): PasswordStrengthLevel {
  if (password.length < 8 || COMMON_WEAK_PASSWORDS.has(password.toLowerCase())) {
    return 'weak';
  }
  let categories = 0;
  if (/[a-z]/.test(password)) categories += 1;
  if (/[A-Z]/.test(password)) categories += 1;
  if (/\d/.test(password)) categories += 1;
  if (/[^A-Za-z0-9]/.test(password)) categories += 1;

  if (password.length >= 12 && categories >= 2) {
    return 'strong';
  }
  if (password.length >= 10 || categories >= 3) {
    return 'fair';
  }
  return 'weak';
}

interface ChangePasswordModalBodyProps {
  readonly user: AuthUser;
  readonly onClose: () => void;
}

function ChangePasswordModalBody({ user, onClose }: ChangePasswordModalBodyProps) {
  const { t } = useI18n();
  const auth = useAuth();
  const titleId = useId();
  const currentPasswordId = useId();
  const newPasswordId = useId();
  const confirmPasswordId = useId();

  const modalRef = useRef<HTMLElement | null>(null);
  const firstInputRef = useRef<HTMLInputElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [currentPassword, setCurrentPassword] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [showPasswords, setShowPasswords] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [uiError, setUiError] = useState<AuthUiError | null>(null);
  const [hasSucceeded, setHasSucceeded] = useState<boolean>(false);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number>(0);

  const clearSensitiveFields = useCallback(() => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowPasswords(false);
  }, []);

  const handleClose = useCallback(() => {
    clearSensitiveFields();
    onClose();
  }, [clearSensitiveFields, onClose]);

  useEffect(() => {
    if (retryAfterSeconds <= 0) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setRetryAfterSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryAfterSeconds]);

  useLayoutEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    focusModalInitialElement(modalRef.current, firstInputRef.current);

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        handleClose();
        return;
      }
      trapModalTabKey(event, modalRef.current);
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      previousFocusRef.current?.focus();
    };
  }, [handleClose]);

  const strength = useMemo(() => evaluatePasswordStrength(newPassword), [newPassword]);
  const lengthValid = newPassword.length >= 8 && newPassword.length <= 72;
  const differsFromCurrent =
    currentPassword.length === 0 || (newPassword.length > 0 && newPassword !== currentPassword);
  const strengthLabel =
    strength === 'strong'
      ? t.changePassword.strengthStrong
      : strength === 'fair'
        ? t.changePassword.strengthFair
        : t.changePassword.strengthWeak;

  const [isPasswordSetupRequired] = useState<boolean>(() => user.mustSetPassword === true);
  const rateLimited = retryAfterSeconds > 0;
  const isRateLimitError = uiError?.kind === 'problem' && uiError.code === 'RATE_LIMIT_EXCEEDED';
  const visibleUiError = isRateLimitError && !rateLimited ? null : uiError;
  const errorMessage = resolveAuthUiError(
    t,
    visibleUiError,
    rateLimited ? retryAfterSeconds : undefined,
  );
  const successMessage = hasSucceeded ? t.changePassword.successMessage : null;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting || rateLimited) {
      return;
    }
    setHasSucceeded(false);
    setUiError(null);

    if (!isPasswordSetupRequired && currentPassword.length === 0) {
      setUiError({ kind: 'key', key: 'changePassword.validationCurrentRequired' });
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 72) {
      setUiError({ kind: 'key', key: 'changePassword.validationNewLength' });
      return;
    }
    if (!isPasswordSetupRequired && newPassword === currentPassword) {
      setUiError({ kind: 'key', key: 'changePassword.validationSameAsCurrent' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setUiError({ kind: 'key', key: 'changePassword.validationMismatch' });
      return;
    }

    setIsSubmitting(true);
    try {
      if (isPasswordSetupRequired) {
        await auth.setupPassword(newPassword);
      } else {
        await auth.changePassword(currentPassword, newPassword);
      }
      clearSensitiveFields();
      setHasSucceeded(true);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'RATE_LIMIT_EXCEEDED') {
        setRetryAfterSeconds(error.retryAfterSeconds ?? 30);
      }
      setUiError(toAuthUiError(error));
    } finally {
      setIsSubmitting(false);
    }
  };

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
        onClick={handleClose}
      />
      <section ref={modalRef} className="pl-panel pl-ws-modal-card pl-auth-modal-card">
        <div className="pl-panel-header">
          <div>
            <h2 id={titleId} className="pl-panel-title">
              <Icon name="pl-key" size={20} />
              <span>
                {isPasswordSetupRequired ? t.auth.setupPasswordTitle : t.changePassword.title}
              </span>
            </h2>
            <p className="pl-note pl-ws-compact-note">
              {isPasswordSetupRequired
                ? t.changePassword.passwordSetupNotice
                : t.changePassword.subtitle}
            </p>
          </div>
          <button
            type="button"
            className="pl-btn pl-ws-compact-btn"
            onClick={handleClose}
            aria-label={t.common.close}
          >
            <Icon name="pl-close" size={16} />
          </button>
        </div>

        {errorMessage && (
          <div className="pl-ws-action-banner is-error" role="alert">
            <div className="pl-ws-action-banner-copy">
              <Icon name="pl-alert" size={16} />
              <span>{errorMessage}</span>
            </div>
          </div>
        )}

        {successMessage && (
          <div className="pl-ws-action-banner is-success" role="status">
            <div className="pl-ws-action-banner-copy">
              <Icon name="pl-check" size={16} />
              <span>{successMessage}</span>
            </div>
          </div>
        )}

        <form className="pl-auth-form" onSubmit={handleSubmit}>
          {!isPasswordSetupRequired && (
            <div className="pl-ws-form-row">
              <label htmlFor={currentPasswordId} className="pl-ws-label">
                {t.changePassword.currentPasswordLabel}
              </label>
              <div className="pl-auth-password-wrap">
                <input
                  ref={firstInputRef}
                  id={currentPasswordId}
                  type={showPasswords ? 'text' : 'password'}
                  className="pl-ws-input"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="pl-btn pl-ws-compact-btn"
                  onClick={() => setShowPasswords((prev) => !prev)}
                  aria-label={
                    showPasswords
                      ? t.changePassword.hidePassword
                      : t.changePassword.showPassword
                  }
                >
                  <Icon name={showPasswords ? 'pl-eye-off' : 'pl-eye'} size={16} />
                </button>
              </div>
            </div>
          )}

          <div className="pl-ws-form-row">
            <label htmlFor={newPasswordId} className="pl-ws-label">
              {t.changePassword.newPasswordLabel}
            </label>
            <div className="pl-auth-password-wrap">
              <input
                ref={isPasswordSetupRequired ? firstInputRef : undefined}
                id={newPasswordId}
                type={showPasswords ? 'text' : 'password'}
                className="pl-ws-input"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete="new-password"
                minLength={8}
                maxLength={72}
                required
              />
              {isPasswordSetupRequired && (
                <button
                  type="button"
                  className="pl-btn pl-ws-compact-btn"
                  onClick={() => setShowPasswords((prev) => !prev)}
                  aria-label={
                    showPasswords
                      ? t.changePassword.hidePassword
                      : t.changePassword.showPassword
                  }
                >
                  <Icon name={showPasswords ? 'pl-eye-off' : 'pl-eye'} size={16} />
                </button>
              )}
            </div>
          </div>

          <div className="pl-ws-form-row">
            <label htmlFor={confirmPasswordId} className="pl-ws-label">
              {t.changePassword.confirmPasswordLabel}
            </label>
            <input
              id={confirmPasswordId}
              type={showPasswords ? 'text' : 'password'}
              className="pl-ws-input"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              autoComplete="new-password"
              minLength={8}
              maxLength={72}
              required
            />
          </div>

          {newPassword.length > 0 && (
            <div className={`pl-password-strength is-${strength}`} aria-live="polite">
              <div className="pl-password-strength-meter">
                <span className="pl-password-strength-fill" />
              </div>
              <span className="pl-password-strength-label">
                {t.changePassword.strengthLabel}: {strengthLabel}
              </span>
            </div>
          )}

          <div className="pl-password-hints">
            <strong className="pl-ws-label">{t.changePassword.policyHintsTitle}</strong>
            <ul className="pl-password-hints-list">
              <li className={lengthValid ? 'is-met' : undefined}>
                {t.changePassword.policyHintMinLength}
              </li>
              {!isPasswordSetupRequired && (
                <li className={differsFromCurrent ? 'is-met' : undefined}>
                  {t.changePassword.policyHintNotSame}
                </li>
              )}
              <li>{t.changePassword.policyHintAvoidCommon}</li>
            </ul>
          </div>

          <div className="pl-profile-actions">
            <button
              type="submit"
              className="pl-btn pl-btn-primary"
              disabled={isSubmitting || rateLimited}
            >
              <Icon name="pl-check" size={16} />
              <span>
                {isSubmitting
                  ? t.changePassword.submittingButton
                  : isPasswordSetupRequired
                    ? t.changePassword.passwordSetupCta
                    : t.changePassword.submitButton}
              </span>
            </button>
            <button type="button" className="pl-btn" onClick={handleClose}>
              {t.common.close}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

export function ChangePasswordModal({ isOpen, onClose }: ChangePasswordModalProps) {
  const auth = useAuth();
  if (!isOpen || auth.status !== 'authenticated' || !auth.user) {
    return null;
  }
  const node = (
    <ChangePasswordModalBody
      key={auth.user.username}
      user={auth.user}
      onClose={onClose}
    />
  );
  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}
