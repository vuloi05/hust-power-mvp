import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { ApiError } from '../../api/problemDetail';
import type { AuthUser } from '../../api/types';
import { Icon } from '../../components/Icon';
import { focusModalInitialElement, trapModalTabKey } from '../../components/Layout';
import { translateProblemError, useI18n } from '../../i18n';
import { useAuth } from './AuthContext';

interface PasswordSetupModalBodyProps {
  readonly user: AuthUser;
}

function PasswordSetupModalBody({ user }: PasswordSetupModalBodyProps) {
  const { t } = useI18n();
  const auth = useAuth();
  const titleId = useId();
  const newPasswordId = useId();
  const confirmPasswordId = useId();
  const modalRef = useRef<HTMLElement | null>(null);
  const firstInputRef = useRef<HTMLInputElement | null>(null);

  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const submittingRef = useRef<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isRateLimitError, setIsRateLimitError] = useState<boolean>(false);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number>(0);

  useEffect(() => {
    if (retryAfterSeconds <= 0) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setRetryAfterSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryAfterSeconds]);

  // Use layout timing so initial focus and the Escape/Tab trap are active before paint or MutationObserver ticks.
  useLayoutEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }

    focusModalInitialElement(modalRef.current, firstInputRef.current);

    // Non-dismissible mandatory setup modal: swallow Escape and trap Tab/Shift+Tab inside the dialog.
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        return;
      }
      trapModalTabKey(event, modalRef.current);
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, []);

  const rateLimited = retryAfterSeconds > 0;
  const visibleErrorMessage = isRateLimitError && !rateLimited ? null : errorMessage;
  const accountLabel = user.email ?? user.username;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current || isSubmitting || rateLimited) {
      return;
    }

    if (
      newPassword.trim().length === 0 ||
      newPassword.length < 8 ||
      newPassword.length > 100
    ) {
      setIsRateLimitError(false);
      setErrorMessage(t.auth.validationPasswordLength);
      return;
    }
    if (newPassword !== confirmPassword) {
      setIsRateLimitError(false);
      setErrorMessage(t.auth.validationPasswordMismatch);
      return;
    }

    submittingRef.current = true;
    setIsRateLimitError(false);
    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      await auth.setupPassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
    } catch (error) {
      if (error instanceof ApiError && error.code === 'RATE_LIMIT_EXCEEDED') {
        setRetryAfterSeconds(error.retryAfterSeconds ?? 30);
        setIsRateLimitError(true);
      } else {
        setIsRateLimitError(false);
      }
      setErrorMessage(translateProblemError(t, error));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="pl-ws-modal-backdrop pl-auth-setup-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <section ref={modalRef} className="pl-panel pl-ws-modal-card pl-auth-modal-card">
        <div className="pl-panel-header">
          <div>
            <h2 id={titleId} className="pl-panel-title">
              <Icon name="pl-lock" size={20} />
              <span>{t.auth.setupPasswordTitle}</span>
            </h2>
            <p className="pl-note pl-ws-compact-note">{t.auth.setupPasswordSubtitle}</p>
          </div>
        </div>

        <div className="pl-auth-setup-account">
          <span className="pl-ws-label">{t.auth.setupPasswordAccountLabel}</span>
          <strong className="pl-mono pl-tabular">{accountLabel}</strong>
        </div>

        {visibleErrorMessage && (
          <div className="pl-ws-action-banner is-error" role="alert">
            <div className="pl-ws-action-banner-copy">
              <Icon name="pl-alert" size={16} />
              <span>
                {rateLimited
                  ? `${t.problemCodes.RATE_LIMIT_EXCEEDED} ${t.problemCodes.rateLimitRetryAfter(retryAfterSeconds)}`
                  : visibleErrorMessage}
              </span>
            </div>
          </div>
        )}

        <form className="pl-auth-form" onSubmit={handleSubmit}>
          <div className="pl-ws-form-row">
            <label htmlFor={newPasswordId} className="pl-ws-label">
              {t.auth.setupPasswordNewLabel}
            </label>
            <div className="pl-auth-password-wrap">
              <input
                ref={firstInputRef}
                id={newPasswordId}
                type={showPassword ? 'text' : 'password'}
                className="pl-ws-input"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete="new-password"
                minLength={8}
                maxLength={100}
                required
              />
              <button
                type="button"
                className="pl-btn pl-ws-compact-btn"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? t.auth.hidePassword : t.auth.showPassword}
                title={showPassword ? t.auth.hidePassword : t.auth.showPassword}
              >
                <Icon name={showPassword ? 'pl-eye-off' : 'pl-eye'} size={16} />
              </button>
            </div>
          </div>

          <div className="pl-ws-form-row">
            <label htmlFor={confirmPasswordId} className="pl-ws-label">
              {t.auth.setupPasswordConfirmLabel}
            </label>
            <input
              id={confirmPasswordId}
              type={showPassword ? 'text' : 'password'}
              className="pl-ws-input"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              autoComplete="new-password"
              minLength={8}
              maxLength={100}
              required
            />
          </div>

          <div className="pl-auth-setup-actions">
            <button
              type="submit"
              className="pl-btn pl-btn-primary pl-ws-full-btn"
              disabled={isSubmitting || rateLimited}
            >
              <Icon name="pl-check" size={16} />
              <span>
                {isSubmitting ? t.auth.setupPasswordSaving : t.auth.setupPasswordSubmit}
              </span>
            </button>

            <button
              type="button"
              className="pl-btn pl-ws-full-btn"
              disabled={isSubmitting || auth.isSigningOut}
              onClick={() => void auth.signOut()}
            >
              <Icon name="pl-leave" size={16} />
              <span>{t.nav.signOut}</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

export function PasswordSetupModal() {
  const auth = useAuth();
  if (
    auth.status !== 'authenticated' ||
    !auth.user ||
    auth.user.mustSetPassword !== true
  ) {
    return null;
  }
  const modalNode = <PasswordSetupModalBody key={auth.user.username} user={auth.user} />;
  return typeof document !== 'undefined'
    ? createPortal(modalNode, document.body)
    : modalNode;
}
