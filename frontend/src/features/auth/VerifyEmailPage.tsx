import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../api/problemDetail';
import { HustPowerLogo, Icon } from '../../components/Icon';
import { useI18n, type ThemeMode } from '../../i18n';
import { Link, useSearchParams } from '../../router';
import { LanguageSwitcher } from '../workspace/LanguageSwitcher';
import { ThemeToggle } from '../workspace/ThemeToggle';
import { useAuth } from './AuthContext';
import { resolveAuthUiError, toAuthUiError, type AuthUiError } from './authUiError';

export interface VerifyEmailPageProps {
  readonly theme: ThemeMode;
  readonly onToggleTheme: () => void;
}

type VerifyStepState = 'ready' | 'success' | 'error';

export function VerifyEmailPage({ theme, onToggleTheme }: VerifyEmailPageProps) {
  const { t } = useI18n();
  const auth = useAuth();
  const searchParams = useSearchParams();

  const token = searchParams.get('token')?.trim() ?? '';
  const hasToken = token.length > 0;

  const [step, setStep] = useState<VerifyStepState>('ready');
  const [uiError, setUiError] = useState<AuthUiError | null>(null);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number>(0);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const submittingRef = useRef<boolean>(false);

  useEffect(() => {
    if (retryAfterSeconds <= 0) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setRetryAfterSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryAfterSeconds]);

  const handleConfirmVerification = async () => {
    if (!hasToken || submittingRef.current || isSubmitting || retryAfterSeconds > 0) {
      return;
    }
    submittingRef.current = true;
    setUiError(null);
    setIsSubmitting(true);
    try {
      await auth.verifyEmail(token);
      setStep('success');
    } catch (error) {
      if (error instanceof ApiError && error.code === 'RATE_LIMIT_EXCEEDED') {
        setRetryAfterSeconds(error.retryAfterSeconds ?? 30);
        setUiError(toAuthUiError(error));
      } else if (
        error instanceof ApiError &&
        (error.code === 'EMAIL_VERIFICATION_INVALID' || error.code === 'VALIDATION_ERROR')
      ) {
        setUiError({ kind: 'key', key: 'auth.verifyEmailInvalidToken' });
      } else {
        setUiError(toAuthUiError(error));
      }
      setStep('error');
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const rateLimited = retryAfterSeconds > 0;
  const isRateLimitError = uiError?.kind === 'problem' && uiError.code === 'RATE_LIMIT_EXCEEDED';
  const effectiveUiError: AuthUiError | null = !hasToken
    ? { kind: 'key', key: 'auth.verifyEmailInvalidToken' }
    : isRateLimitError && !rateLimited
      ? null
      : uiError;
  const visibleErrorMessage = resolveAuthUiError(
    t,
    effectiveUiError,
    rateLimited ? retryAfterSeconds : undefined,
  );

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
        <section className="pl-auth-card" aria-labelledby="pl-verify-email-heading">
          <div className="pl-auth-brand">
            <HustPowerLogo size={56} animated label={t.appName} />
            <div>
              <h1 id="pl-verify-email-heading" className="pl-auth-title">
                {t.auth.verifyEmailPageTitle}
              </h1>
              <p className="pl-auth-subtitle">{t.auth.verifyEmailPageSubtitle}</p>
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

          {step === 'success' ? (
            <div className="pl-auth-panel-body">
              <div className="pl-ws-action-banner is-success" role="status" aria-live="polite">
                <div className="pl-ws-action-banner-copy">
                  <Icon name="pl-check" size={16} />
                  <div>
                    <strong>{t.auth.verifyEmailSuccessTitle}</strong>
                    <p className="pl-note pl-ws-compact-note">{t.auth.verifyEmailSuccessBody}</p>
                  </div>
                </div>
              </div>

              <Link to="/login" className="pl-btn pl-btn-primary pl-ws-full-btn">
                <Icon name="pl-user" size={16} />
                <span>{t.auth.backToSignIn}</span>
              </Link>
            </div>
          ) : (
            <div className="pl-auth-panel-body">
              {hasToken && (
                <button
                  type="button"
                  className="pl-btn pl-btn-primary pl-ws-full-btn"
                  disabled={isSubmitting || rateLimited}
                  onClick={() => void handleConfirmVerification()}
                >
                  <Icon name="pl-check" size={16} />
                  <span>
                    {isSubmitting ? t.auth.verifyEmailVerifying : t.auth.verifyEmailConfirmButton}
                  </span>
                </button>
              )}

              <Link
                to="/login"
                className={
                  hasToken ? 'pl-btn pl-ws-full-btn' : 'pl-btn pl-btn-primary pl-ws-full-btn'
                }
              >
                <Icon name="pl-chevron-left" size={16} />
                <span>{t.auth.backToSignIn}</span>
              </Link>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
