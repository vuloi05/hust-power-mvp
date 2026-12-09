import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  isAbortError,
  isAllowedHustEmailDomain,
  isEmailLocalPartMatchingStudentCode,
  isValidHustStudentCode,
} from '../../api';
import { ApiError } from '../../api/problemDetail';
import type {
  AuthProvidersResponse,
  RegisterResponse,
  UserRole,
} from '../../api/types';
import { HustPowerLogo, Icon } from '../../components/Icon';
import { useI18n, type ThemeMode } from '../../i18n';
import { Link, Navigate, sanitizeNextPath, useNavigate, useSearchParams } from '../../router';
import { LanguageSwitcher } from '../workspace/LanguageSwitcher';
import { ThemeToggle } from '../workspace/ThemeToggle';
import { getRoleHomeRoute, useAuth } from './AuthContext';
import {
  resolveAuthUiError,
  toAuthUiError,
  type AuthUiError,
  type AuthValidationKey,
} from './authUiError';

export interface LoginPageProps {
  readonly theme: ThemeMode;
  readonly onToggleTheme: () => void;
}

type AuthTabMode = 'login' | 'register';

interface PendingVerificationState {
  readonly response: RegisterResponse;
  readonly identifier: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const DEFAULT_PROVIDERS: AuthProvidersResponse = {
  registrationEnabled: true,
  demoQuickLoginEnabled: false,
  allowedEmailDomains: ['sis.hust.edu.vn'],
};

export function LoginPage({ theme, onToggleTheme }: LoginPageProps) {
  const { t } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  const searchParams = useSearchParams();

  const usernameId = useId();
  const passwordId = useId();
  const regDisplayNameId = useId();
  const regStudentCodeId = useId();
  const regStudentCodeHintId = useId();
  const regEmailId = useId();
  const regPasswordId = useId();
  const regConfirmPasswordId = useId();
  const loginPanelId = useId();
  const registerPanelId = useId();

  const [tabMode, setTabMode] = useState<AuthTabMode>('login');
  const [providers, setProviders] = useState<AuthProvidersResponse>(DEFAULT_PROVIDERS);

  // Login form state
  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [unverifiedLoginIdentifier, setUnverifiedLoginIdentifier] = useState<string | null>(null);
  const [loginResendNotice, setLoginResendNotice] = useState<boolean>(false);
  const [loginResendSandboxToken, setLoginResendSandboxToken] = useState<string | null>(null);

  // Register form state
  const [regDisplayName, setRegDisplayName] = useState<string>('');
  const [regStudentCode, setRegStudentCode] = useState<string>('');
  const [regEmail, setRegEmail] = useState<string>('');
  const [regPassword, setRegPassword] = useState<string>('');
  const [regConfirmPassword, setRegConfirmPassword] = useState<string>('');
  const [showRegPassword, setShowRegPassword] = useState<boolean>(false);
  const [pendingVerification, setPendingVerification] =
    useState<PendingVerificationState | null>(null);
  const [regResendNotice, setRegResendNotice] = useState<boolean>(false);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isResending, setIsResending] = useState<boolean>(false);
  const submittingRef = useRef<boolean>(false);
  const [uiError, setUiError] = useState<AuthUiError | null>(null);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number>(0);

  const fetchAuthProviders = auth.fetchAuthProviders;

  useEffect(() => {
    const controller = new AbortController();

    async function loadProviders() {
      try {
        const res = await fetchAuthProviders(controller.signal);
        if (!controller.signal.aborted) {
          setProviders(res);
          if (!res.registrationEnabled) {
            setTabMode('login');
          }
        }
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) {
          return;
        }
        setProviders(DEFAULT_PROVIDERS);
      }
    }

    void loadProviders();
    return () => controller.abort();
  }, [fetchAuthProviders]);

  useEffect(() => {
    if (retryAfterSeconds <= 0) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setRetryAfterSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryAfterSeconds]);

  if (auth.status === 'loading') {
    return (
      <div className="pl-auth-shell">
        <div className="pl-status-page">
          <div className="pl-status-card" role="status" aria-live="polite">
            <HustPowerLogo size={56} animated />
            <p className="pl-note">{t.auth.loadingSession}</p>
          </div>
        </div>
      </div>
    );
  }

  if (auth.status === 'authenticated' && auth.user) {
    const safeNext = sanitizeNextPath(searchParams.get('next'));
    const destination = safeNext ?? getRoleHomeRoute(auth.user.role);
    return <Navigate to={destination} replace />;
  }

  const resolveDestination = (role: UserRole): string => {
    const safeNext = sanitizeNextPath(searchParams.get('next'));
    return safeNext ?? getRoleHomeRoute(role);
  };

  const handleAuthError = (error: unknown, overrideKey?: AuthValidationKey) => {
    if (error instanceof ApiError && error.code === 'RATE_LIMIT_EXCEEDED') {
      const waitSec = error.retryAfterSeconds ?? 30;
      setRetryAfterSeconds(waitSec);
    }
    setUiError(overrideKey ? { kind: 'key', key: overrideKey } : toAuthUiError(error));
  };

  const performSignIn = async (targetUser: string, targetPass: string) => {
    if (submittingRef.current || isSubmitting || isResending || retryAfterSeconds > 0) {
      return;
    }
    submittingRef.current = true;
    setUiError(null);
    setUnverifiedLoginIdentifier(null);
    setLoginResendNotice(false);
    setLoginResendSandboxToken(null);
    setIsSubmitting(true);
    try {
      const signedInUser = await auth.signIn(targetUser, targetPass);
      navigate(resolveDestination(signedInUser.role), { replace: true });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'EMAIL_NOT_VERIFIED') {
        setUnverifiedLoginIdentifier(targetUser.trim());
        handleAuthError(error, 'auth.emailNotVerifiedBanner');
      } else {
        handleAuthError(error);
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleLoginSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (
      !username.trim() ||
      !password ||
      submittingRef.current ||
      isSubmitting ||
      isResending ||
      retryAfterSeconds > 0
    ) {
      return;
    }
    void performSignIn(username, password);
  };

  const handleResendFromLogin = async () => {
    if (
      !unverifiedLoginIdentifier ||
      submittingRef.current ||
      isSubmitting ||
      isResending ||
      retryAfterSeconds > 0
    ) {
      return;
    }
    submittingRef.current = true;
    setLoginResendNotice(false);
    setIsResending(true);
    try {
      const res = await auth.resendVerification(unverifiedLoginIdentifier);
      setLoginResendNotice(true);
      setLoginResendSandboxToken(res.sandboxPreviewToken?.trim() || null);
    } catch (error) {
      handleAuthError(error);
    } finally {
      submittingRef.current = false;
      setIsResending(false);
    }
  };

  const handleRegisterSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current || isSubmitting || isResending || retryAfterSeconds > 0) {
      return;
    }

    const trimmedName = regDisplayName.trim();
    const trimmedStudentCode = regStudentCode.trim();
    const trimmedEmail = regEmail.trim();

    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setUiError({ kind: 'key', key: 'auth.validationDisplayNameRequired' });
      return;
    }
    if (!trimmedStudentCode) {
      setUiError({ kind: 'key', key: 'auth.validationIdentifierRequired' });
      return;
    }
    if (!isValidHustStudentCode(trimmedStudentCode)) {
      setUiError({ kind: 'key', key: 'auth.validationStudentCodeHust' });
      return;
    }
    if (!trimmedEmail || !EMAIL_PATTERN.test(trimmedEmail)) {
      setUiError({ kind: 'key', key: 'auth.validationEmailInvalid' });
      return;
    }
    if (!isAllowedHustEmailDomain(trimmedEmail, providers.allowedEmailDomains)) {
      setUiError({ kind: 'key', key: 'auth.validationEmailDomainInvalid' });
      return;
    }
    if (!isEmailLocalPartMatchingStudentCode(trimmedEmail, trimmedStudentCode)) {
      setUiError({ kind: 'key', key: 'problem.EMAIL_STUDENT_CODE_MISMATCH' });
      return;
    }
    if (
      regPassword.trim().length === 0 ||
      regPassword.length < 8 ||
      regPassword.length > 72
    ) {
      setUiError({ kind: 'key', key: 'auth.validationPasswordLength' });
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setUiError({ kind: 'key', key: 'auth.validationPasswordMismatch' });
      return;
    }

    submittingRef.current = true;
    setUiError(null);
    setRegResendNotice(false);
    setIsSubmitting(true);
    try {
      const registerResult = await auth.registerAccount({
        displayName: trimmedName,
        studentCode: trimmedStudentCode,
        email: trimmedEmail,
        password: regPassword,
      });
      setRegPassword('');
      setRegConfirmPassword('');
      setPendingVerification({
        response: registerResult,
        identifier: trimmedStudentCode,
      });
    } catch (error) {
      handleAuthError(error);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleResendFromPending = async () => {
    if (
      !pendingVerification ||
      submittingRef.current ||
      isSubmitting ||
      isResending ||
      retryAfterSeconds > 0
    ) {
      return;
    }
    submittingRef.current = true;
    setUiError(null);
    setRegResendNotice(false);
    setIsResending(true);
    try {
      const res = await auth.resendVerification(pendingVerification.identifier);
      setRegResendNotice(true);
      setPendingVerification((prev) =>
        prev
          ? {
              ...prev,
              response: {
                ...prev.response,
                sandboxPreviewToken: res.sandboxPreviewToken ?? null,
                expiresInHours: res.expiresInHours || prev.response.expiresInHours,
                deliveryMode: res.deliveryMode || prev.response.deliveryMode,
              },
            }
          : null,
      );
    } catch (error) {
      handleAuthError(error);
    } finally {
      submittingRef.current = false;
      setIsResending(false);
    }
  };

  const rateLimited = retryAfterSeconds > 0;
  const isRateLimitError = uiError?.kind === 'problem' && uiError.code === 'RATE_LIMIT_EXCEEDED';
  const visibleUiError = isRateLimitError && !rateLimited ? null : uiError;
  const activeError = resolveAuthUiError(
    t,
    visibleUiError,
    rateLimited ? retryAfterSeconds : undefined,
  );
  const isRegisterActive = providers.registrationEnabled && tabMode === 'register';
  const busy = isSubmitting || isResending;
  const sandboxVerifyToken = pendingVerification?.response.sandboxPreviewToken?.trim() || null;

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
        <section className="pl-auth-card" aria-labelledby="pl-login-heading">
          <div className="pl-auth-brand">
            <HustPowerLogo size={56} animated label={t.appName} />
            <div>
              <h1 id="pl-login-heading" className="pl-auth-title">
                {isRegisterActive ? t.auth.registerTitle : t.auth.pageTitle}
              </h1>
              <p className="pl-auth-subtitle">
                {isRegisterActive ? t.auth.registerSubtitle : t.auth.pageSubtitle}
              </p>
            </div>
          </div>

          {providers.registrationEnabled && (
            <div className="pl-auth-tabs" role="tablist" aria-label={t.auth.pageTitle}>
              <button
                type="button"
                role="tab"
                aria-selected={!isRegisterActive}
                aria-controls={loginPanelId}
                className={`pl-auth-tab-btn ${!isRegisterActive ? 'is-active' : ''}`.trim()}
                onClick={() => {
                  setTabMode('login');
                  setUiError(null);
                  setUnverifiedLoginIdentifier(null);
                  setLoginResendNotice(false);
                  setLoginResendSandboxToken(null);
                }}
              >
                {t.auth.tabSignIn}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isRegisterActive}
                aria-controls={registerPanelId}
                className={`pl-auth-tab-btn ${isRegisterActive ? 'is-active' : ''}`.trim()}
                onClick={() => {
                  setTabMode('register');
                  setUiError(null);
                  setUnverifiedLoginIdentifier(null);
                  setLoginResendNotice(false);
                  setLoginResendSandboxToken(null);
                }}
              >
                {t.auth.tabRegister}
              </button>
            </div>
          )}

          {activeError && (
            <div className="pl-ws-action-banner is-error" role="alert">
              <div className="pl-ws-action-banner-copy">
                <Icon name="pl-alert" size={16} />
                <span>{activeError}</span>
              </div>
              {!isRegisterActive && unverifiedLoginIdentifier && (
                <button
                  type="button"
                  className="pl-btn pl-ws-banner-cta"
                  disabled={busy || rateLimited}
                  onClick={() => void handleResendFromLogin()}
                >
                  {isResending
                    ? t.auth.verifyEmailResendingButton
                    : t.auth.verifyEmailResendButton}
                </button>
              )}
            </div>
          )}

          {!isRegisterActive && loginResendNotice && (
            <div className="pl-ws-action-banner is-info" role="status" aria-live="polite">
              <div className="pl-ws-action-banner-copy">
                <Icon name="pl-check" size={16} />
                <span>{t.auth.verifyEmailResentNotice}</span>
              </div>
              {loginResendSandboxToken && (
                <Link
                  to={`/verify-email?token=${encodeURIComponent(loginResendSandboxToken)}`}
                  className="pl-btn pl-btn-primary pl-ws-banner-cta"
                >
                  {t.auth.verifyEmailSandboxLink}
                </Link>
              )}
            </div>
          )}

          {!isRegisterActive ? (
            <div id={loginPanelId} role="tabpanel" className="pl-auth-panel-body">
              <form className="pl-auth-form" onSubmit={handleLoginSubmit}>
                <div className="pl-ws-form-row">
                  <label htmlFor={usernameId} className="pl-ws-label">
                    {t.auth.usernameLabel}
                  </label>
                  <input
                    id={usernameId}
                    type="text"
                    className="pl-ws-input pl-tabular"
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    placeholder={t.auth.usernamePlaceholder}
                    autoComplete="username"
                    required
                  />
                </div>

                <div className="pl-ws-form-row">
                  <div className="pl-auth-label-row">
                    <label htmlFor={passwordId} className="pl-ws-label">
                      {t.auth.passwordLabel}
                    </label>
                    <Link to="/forgot-password" className="pl-auth-forgot-link">
                      {t.auth.forgotPasswordLink}
                    </Link>
                  </div>
                  <div className="pl-auth-password-wrap">
                    <input
                      id={passwordId}
                      type={showPassword ? 'text' : 'password'}
                      className="pl-ws-input"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="current-password"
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

                <button
                  type="submit"
                  className="pl-btn pl-btn-primary pl-ws-full-btn"
                  disabled={busy || rateLimited}
                >
                  <Icon name="pl-user" size={16} />
                  <span>
                    {isSubmitting ? t.auth.signingInButton : t.auth.signInButton}
                  </span>
                </button>
              </form>
            </div>
          ) : pendingVerification ? (
            <div id={registerPanelId} role="tabpanel" className="pl-auth-panel-body">
              <div className="pl-ws-action-banner is-info" role="status" aria-live="polite">
                <div className="pl-ws-action-banner-copy">
                  <Icon name="pl-check" size={16} />
                  <div>
                    <strong>{t.auth.verifyEmailPendingTitle}</strong>
                    <p className="pl-note pl-ws-compact-note">
                      {t.auth.verifyEmailUniformPendingMessage}
                    </p>
                  </div>
                </div>
              </div>

              {regResendNotice && (
                <div className="pl-ws-action-banner is-success" role="status" aria-live="polite">
                  <div className="pl-ws-action-banner-copy">
                    <Icon name="pl-check" size={16} />
                    <span>{t.auth.verifyEmailResentNotice}</span>
                  </div>
                </div>
              )}

              {sandboxVerifyToken && (
                <div
                  className="pl-auth-reset-preview"
                  role="region"
                  aria-label={t.auth.verifyEmailSandboxTitle}
                >
                  <span className="pl-ws-label">{t.auth.verifyEmailSandboxTitle}</span>
                  <Link
                    to={`/verify-email?token=${encodeURIComponent(sandboxVerifyToken)}`}
                    className="pl-btn pl-btn-primary pl-ws-full-btn"
                  >
                    <Icon name="pl-check" size={16} />
                    <span>{t.auth.verifyEmailSandboxLink}</span>
                  </Link>
                </div>
              )}

              <button
                type="button"
                className="pl-btn pl-ws-full-btn"
                disabled={busy || rateLimited}
                onClick={() => void handleResendFromPending()}
              >
                <Icon name="pl-refresh" size={16} />
                <span>
                  {isResending
                    ? t.auth.verifyEmailResendingButton
                    : rateLimited
                      ? `${t.auth.verifyEmailResendButton} (${retryAfterSeconds}s)`
                      : t.auth.verifyEmailResendButton}
                </span>
              </button>

              <div className="pl-auth-reset-actions">
                <button
                  type="button"
                  className="pl-btn pl-ws-compact-btn"
                  disabled={busy}
                  onClick={() => {
                    setTabMode('login');
                    setPendingVerification(null);
                    setRegResendNotice(false);
                    setUiError(null);
                  }}
                >
                  {t.auth.backToSignIn}
                </button>
                <button
                  type="button"
                  className="pl-btn pl-ws-compact-btn"
                  disabled={busy}
                  onClick={() => {
                    setPendingVerification(null);
                    setRegResendNotice(false);
                    setUiError(null);
                  }}
                >
                  {t.auth.verifyEmailUseDifferentAccount}
                </button>
              </div>
            </div>
          ) : (
            <div id={registerPanelId} role="tabpanel" className="pl-auth-panel-body">
              <form className="pl-auth-form" onSubmit={handleRegisterSubmit}>
                <div className="pl-ws-form-row">
                  <label htmlFor={regDisplayNameId} className="pl-ws-label">
                    {t.auth.displayNameLabel}
                  </label>
                  <input
                    id={regDisplayNameId}
                    type="text"
                    className="pl-ws-input"
                    value={regDisplayName}
                    onChange={(event) => setRegDisplayName(event.target.value)}
                    placeholder={t.auth.displayNamePlaceholder}
                    autoComplete="name"
                    minLength={2}
                    maxLength={120}
                    required
                  />
                </div>

                <div className="pl-ws-form-row">
                  <label htmlFor={regStudentCodeId} className="pl-ws-label">
                    {t.auth.studentCodeLabel}
                  </label>
                  <input
                    id={regStudentCodeId}
                    type="text"
                    inputMode="numeric"
                    className="pl-ws-input pl-tabular"
                    value={regStudentCode}
                    onChange={(event) => setRegStudentCode(event.target.value)}
                    placeholder={t.auth.studentCodePlaceholder}
                    aria-describedby={regStudentCodeHintId}
                    autoComplete="username"
                    maxLength={8}
                    required
                  />
                  <span id={regStudentCodeHintId} className="pl-note pl-ws-compact-note">
                    {t.auth.studentCodeHint}
                  </span>
                </div>

                <div className="pl-ws-form-row">
                  <label htmlFor={regEmailId} className="pl-ws-label">
                    {t.auth.emailRequiredLabel}
                  </label>
                  <input
                    id={regEmailId}
                    type="email"
                    className="pl-ws-input"
                    value={regEmail}
                    onChange={(event) => setRegEmail(event.target.value)}
                    placeholder={t.auth.emailPlaceholder}
                    autoComplete="email"
                    maxLength={160}
                    required
                  />
                </div>

                <div className="pl-ws-form-row">
                  <label htmlFor={regPasswordId} className="pl-ws-label">
                    {t.auth.setupPasswordNewLabel}
                  </label>
                  <div className="pl-auth-password-wrap">
                    <input
                      id={regPasswordId}
                      type={showRegPassword ? 'text' : 'password'}
                      className="pl-ws-input"
                      value={regPassword}
                      onChange={(event) => setRegPassword(event.target.value)}
                      autoComplete="new-password"
                      minLength={8}
                      maxLength={72}
                      required
                    />
                    <button
                      type="button"
                      className="pl-btn pl-ws-compact-btn"
                      onClick={() => setShowRegPassword((prev) => !prev)}
                      aria-label={showRegPassword ? t.auth.hidePassword : t.auth.showPassword}
                      title={showRegPassword ? t.auth.hidePassword : t.auth.showPassword}
                    >
                      <Icon name={showRegPassword ? 'pl-eye-off' : 'pl-eye'} size={16} />
                    </button>
                  </div>
                </div>

                <div className="pl-ws-form-row">
                  <label htmlFor={regConfirmPasswordId} className="pl-ws-label">
                    {t.auth.confirmPasswordLabel}
                  </label>
                  <input
                    id={regConfirmPasswordId}
                    type={showRegPassword ? 'text' : 'password'}
                    className="pl-ws-input"
                    value={regConfirmPassword}
                    onChange={(event) => setRegConfirmPassword(event.target.value)}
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
                    {isSubmitting ? t.auth.registeringButton : t.auth.registerButton}
                  </span>
                </button>
              </form>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
