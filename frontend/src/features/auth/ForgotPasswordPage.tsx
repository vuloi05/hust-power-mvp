import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../../api/problemDetail';
import type { ForgotPasswordResponse } from '../../api/types';
import { HustPowerLogo, Icon } from '../../components/Icon';
import { useI18n, type ThemeMode } from '../../i18n';
import { Link } from '../../router';
import { LanguageSwitcher } from '../workspace/LanguageSwitcher';
import { ThemeToggle } from '../workspace/ThemeToggle';
import { useAuth } from './AuthContext';
import { resolveAuthUiError, toAuthUiError, type AuthUiError } from './authUiError';

export interface ForgotPasswordPageProps {
  readonly theme: ThemeMode;
  readonly onToggleTheme: () => void;
}

type ResetStep = 'request' | 'reset' | 'success';

const COPY_FEEDBACK_DURATION_MS = 2000;

export function ForgotPasswordPage({ theme, onToggleTheme }: ForgotPasswordPageProps) {
  const { t } = useI18n();
  const auth = useAuth();

  const identifierId = useId();
  const codeId = useId();
  const newPasswordId = useId();
  const confirmPasswordId = useId();

  const [step, setStep] = useState<ResetStep>('request');
  const [identifier, setIdentifier] = useState<string>('');
  const [submittedIdentifier, setSubmittedIdentifier] = useState<string>('');
  const [requestResponse, setRequestResponse] = useState<ForgotPasswordResponse | null>(null);

  const [code, setCode] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [showNewPassword, setShowNewPassword] = useState<boolean>(false);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isResending, setIsResending] = useState<boolean>(false);
  const submittingRef = useRef<boolean>(false);

  const [uiError, setUiError] = useState<AuthUiError | null>(null);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number>(0);
  const [resentNotice, setResentNotice] = useState<boolean>(false);
  const [copiedPreview, setCopiedPreview] = useState<boolean>(false);

  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (retryAfterSeconds <= 0) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setRetryAfterSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryAfterSeconds]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleAuthError = (error: unknown) => {
    if (error instanceof ApiError && error.code === 'RATE_LIMIT_EXCEEDED') {
      const waitSec = error.retryAfterSeconds ?? 30;
      setRetryAfterSeconds(waitSec);
    }
    setUiError(toAuthUiError(error));
  };

  const rateLimited = retryAfterSeconds > 0;
  const isRateLimitError = uiError?.kind === 'problem' && uiError.code === 'RATE_LIMIT_EXCEEDED';
  const visibleUiError = isRateLimitError && !rateLimited ? null : uiError;
  const visibleErrorMessage = resolveAuthUiError(
    t,
    visibleUiError,
    rateLimited ? retryAfterSeconds : undefined,
  );
  const busy = isSubmitting || isResending;

  const handleRequestSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current || busy || rateLimited) {
      return;
    }

    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier) {
      setUiError({ kind: 'key', key: 'auth.validationForgotIdentifierRequired' });
      return;
    }

    submittingRef.current = true;
    setUiError(null);
    setResentNotice(false);
    setCopiedPreview(false);
    setIsSubmitting(true);
    try {
      const response = await auth.requestPasswordReset({ identifier: trimmedIdentifier });
      setSubmittedIdentifier(trimmedIdentifier);
      setRequestResponse(response);
      setCode('');
      setNewPassword('');
      setConfirmPassword('');
      setStep('reset');
    } catch (error) {
      handleAuthError(error);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleResendCode = async () => {
    if (submittingRef.current || busy || rateLimited || !submittedIdentifier) {
      return;
    }

    submittingRef.current = true;
    setUiError(null);
    setResentNotice(false);
    setCopiedPreview(false);
    setIsResending(true);
    try {
      const response = await auth.requestPasswordReset({ identifier: submittedIdentifier });
      setRequestResponse(response);
      setResentNotice(true);
    } catch (error) {
      handleAuthError(error);
    } finally {
      submittingRef.current = false;
      setIsResending(false);
    }
  };

  const handleResetSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current || busy || rateLimited) {
      return;
    }

    const trimmedCode = code.trim();
    if (trimmedCode.length < 6 || trimmedCode.length > 128) {
      setUiError({ kind: 'key', key: 'auth.validationResetCodeRequired' });
      return;
    }
    if (
      newPassword.trim().length === 0 ||
      newPassword.length < 8 ||
      newPassword.length > 72
    ) {
      setUiError({ kind: 'key', key: 'auth.validationPasswordLength' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setUiError({ kind: 'key', key: 'auth.validationPasswordMismatch' });
      return;
    }

    submittingRef.current = true;
    setUiError(null);
    setIsSubmitting(true);
    try {
      await auth.resetPassword({
        identifier: submittedIdentifier,
        code: trimmedCode,
        newPassword,
      });
      setCode('');
      setNewPassword('');
      setConfirmPassword('');
      setStep('success');
    } catch (error) {
      handleAuthError(error);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleCopyPreviewCode = async (previewCode: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(previewCode);
      }
      setCopiedPreview(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedPreview(false);
        copyTimerRef.current = null;
      }, COPY_FEEDBACK_DURATION_MS);
    } catch {
      // Clipboard API may be restricted in non-HTTPS contexts; keep Fill action usable.
    }
  };

  const sandboxPreviewCode = requestResponse?.sandboxPreviewCode?.trim() || null;
  const expiresMinutes = requestResponse?.expiresInMinutes ?? 15;

  return (
    <div className="pl-auth-shell">
      <header className="pl-auth-topbar">
        <div className="pl-ws-brand">
          <HustPowerLogo size={36} variant="lockup" wordmarkText={t.appName} />
        </div>
        <div className="pl-auth-topbar-actions">
          <LanguageSwitcher />
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        </div>
      </header>

      <main id="main-content" className="pl-auth-main pl-auth-main--centered">
        <section className="pl-auth-card" aria-labelledby="pl-forgot-heading">
          <div className="pl-auth-brand">
            <HustPowerLogo size={56} animated label={t.appName} />
            <div>
              <h1 id="pl-forgot-heading" className="pl-auth-title">
                {t.auth.forgotTitle}
              </h1>
              <p className="pl-auth-subtitle">{t.auth.forgotSubtitle}</p>
            </div>
          </div>

          {visibleErrorMessage && (
            <div className="pl-ws-action-banner is-error" role="alert">
              <div className="pl-ws-action-banner-copy">
                <Icon name="pl-alert" size={16} />
                <span>{visibleErrorMessage}</span>
              </div>
            </div>
          )}

          {step === 'request' && (
            <div className="pl-auth-panel-body">
              <form className="pl-auth-form" onSubmit={handleRequestSubmit}>
                <div className="pl-ws-form-row">
                  <label htmlFor={identifierId} className="pl-ws-label">
                    {t.auth.forgotIdentifierLabel}
                  </label>
                  <input
                    id={identifierId}
                    type="text"
                    className="pl-ws-input pl-tabular"
                    value={identifier}
                    onChange={(event) => setIdentifier(event.target.value)}
                    placeholder={t.auth.forgotIdentifierPlaceholder}
                    autoComplete="username"
                    maxLength={254}
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="pl-btn pl-btn-primary pl-ws-full-btn"
                  disabled={busy || rateLimited}
                >
                  <Icon name="pl-lock" size={16} />
                  <span>
                    {isSubmitting ? t.auth.forgotSendingButton : t.auth.forgotSubmitButton}
                  </span>
                </button>
              </form>

              <Link to="/login" className="pl-btn pl-ws-full-btn">
                <Icon name="pl-chevron-left" size={16} />
                <span>{t.auth.backToSignIn}</span>
              </Link>
            </div>
          )}

          {step === 'reset' && requestResponse && (
            <div className="pl-auth-panel-body pl-auth-reset-step">
              <div className="pl-ws-action-banner is-info" role="status" aria-live="polite">
                <div className="pl-ws-action-banner-copy">
                  <Icon name="pl-check" size={16} />
                  <span>
                    {resentNotice
                      ? t.auth.forgotResentNotice
                      : t.auth.forgotUniformSentMessage(expiresMinutes)}
                  </span>
                </div>
              </div>

              {sandboxPreviewCode && (
                <div className="pl-auth-reset-preview" role="region" aria-label={t.auth.forgotSandboxTitle}>
                  <div className="pl-auth-reset-preview-head">
                    <span className="pl-ws-label">{t.auth.forgotSandboxTitle}</span>
                    <code className="pl-auth-reset-preview-code pl-mono pl-tabular">
                      {sandboxPreviewCode}
                    </code>
                  </div>
                  <p className="pl-note pl-ws-compact-note">
                    {t.auth.forgotSandboxHint(expiresMinutes)}
                  </p>
                  <div className="pl-auth-reset-preview-actions">
                    <button
                      type="button"
                      className="pl-btn pl-btn-primary pl-ws-compact-btn"
                      onClick={() => {
                        setCode(sandboxPreviewCode);
                        setUiError(null);
                      }}
                    >
                      {t.auth.forgotSandboxFillButton}
                    </button>
                    <button
                      type="button"
                      className="pl-btn pl-ws-compact-btn"
                      onClick={() => void handleCopyPreviewCode(sandboxPreviewCode)}
                    >
                      {copiedPreview
                        ? t.auth.forgotSandboxCopiedButton
                        : t.auth.forgotSandboxCopyButton}
                    </button>
                  </div>
                </div>
              )}

              <div className="pl-auth-reset-account-bar">
                <div className="pl-auth-reset-account-meta">
                  <span className="pl-ws-label">{t.auth.resetTargetAccountLabel}</span>
                  <strong className="pl-mono pl-tabular">{submittedIdentifier}</strong>
                </div>
                <button
                  type="button"
                  className="pl-btn pl-ws-compact-btn"
                  disabled={busy}
                  onClick={() => {
                    setStep('request');
                    setCode('');
                    setNewPassword('');
                    setConfirmPassword('');
                    setUiError(null);
                    setResentNotice(false);
                    setCopiedPreview(false);
                  }}
                >
                  {t.auth.forgotChangeAccountButton}
                </button>
              </div>

              <form className="pl-auth-form" onSubmit={handleResetSubmit}>
                <div className="pl-ws-form-row">
                  <label htmlFor={codeId} className="pl-ws-label">
                    {t.auth.resetCodeLabel}
                  </label>
                  <input
                    id={codeId}
                    type="text"
                    className="pl-ws-input pl-mono pl-tabular"
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                    placeholder={t.auth.resetCodePlaceholder}
                    autoComplete="one-time-code"
                    minLength={6}
                    maxLength={128}
                    required
                  />
                </div>

                <div className="pl-ws-form-row">
                  <label htmlFor={newPasswordId} className="pl-ws-label">
                    {t.auth.resetNewPasswordLabel}
                  </label>
                  <div className="pl-auth-password-wrap">
                    <input
                      id={newPasswordId}
                      type={showNewPassword ? 'text' : 'password'}
                      className="pl-ws-input"
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      autoComplete="new-password"
                      minLength={8}
                      maxLength={72}
                      required
                    />
                    <button
                      type="button"
                      className="pl-btn pl-ws-compact-btn"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      aria-label={showNewPassword ? t.auth.hidePassword : t.auth.showPassword}
                      title={showNewPassword ? t.auth.hidePassword : t.auth.showPassword}
                    >
                      <Icon name={showNewPassword ? 'pl-eye-off' : 'pl-eye'} size={16} />
                    </button>
                  </div>
                </div>

                <div className="pl-ws-form-row">
                  <label htmlFor={confirmPasswordId} className="pl-ws-label">
                    {t.auth.resetConfirmPasswordLabel}
                  </label>
                  <input
                    id={confirmPasswordId}
                    type={showNewPassword ? 'text' : 'password'}
                    className="pl-ws-input"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={72}
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="pl-btn pl-btn-primary pl-ws-full-btn"
                  disabled={busy || rateLimited}
                >
                  <Icon name="pl-check" size={16} />
                  <span>
                    {isSubmitting ? t.auth.resetSubmittingButton : t.auth.resetSubmitButton}
                  </span>
                </button>
              </form>

              <div className="pl-auth-reset-actions">
                <button
                  type="button"
                  className="pl-btn pl-ws-compact-btn"
                  disabled={busy || rateLimited}
                  onClick={() => void handleResendCode()}
                >
                  {isResending
                    ? t.auth.forgotResendingButton
                    : rateLimited
                      ? `${t.auth.forgotResendButton} (${retryAfterSeconds}s)`
                      : t.auth.forgotResendButton}
                </button>
                <Link to="/login" className="pl-btn pl-ws-compact-btn">
                  {t.auth.backToSignIn}
                </Link>
              </div>
            </div>
          )}

          {step === 'success' && (
            <div className="pl-auth-panel-body">
              <div className="pl-ws-action-banner is-success" role="status" aria-live="polite">
                <div className="pl-ws-action-banner-copy">
                  <Icon name="pl-check" size={16} />
                  <div>
                    <strong>{t.auth.resetSuccessTitle}</strong>
                    <p className="pl-note pl-ws-compact-note">{t.auth.resetSuccessMessage}</p>
                  </div>
                </div>
              </div>

              <Link to="/login" className="pl-btn pl-btn-primary pl-ws-full-btn">
                <Icon name="pl-user" size={16} />
                <span>{t.auth.backToSignIn}</span>
              </Link>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
