import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { isAbortError, isValidStudentCode } from '../../api';
import { ApiError } from '../../api/problemDetail';
import type { AuthProvidersResponse, GoogleAuthRequest, UserRole } from '../../api/types';
import { GoogleBrandMark, HustPowerLogo, Icon } from '../../components/Icon';
import { translateProblemError, useI18n, type ThemeMode } from '../../i18n';
import { Link, Navigate, sanitizeNextPath, useNavigate, useSearchParams } from '../../router';
import { LanguageSwitcher } from '../workspace/LanguageSwitcher';
import { ThemeToggle } from '../workspace/ThemeToggle';
import { getRoleHomeRoute, useAuth } from './AuthContext';
import { GoogleSandboxModal } from './GoogleSandboxModal';

export interface LoginPageProps {
  readonly theme: ThemeMode;
  readonly onToggleTheme: () => void;
}

type AuthTabMode = 'login' | 'register';

const OAUTH_NEXT_STORAGE_KEY = 'powerlink.oauth.next';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const DEFAULT_PROVIDERS: AuthProvidersResponse = {
  googleEnabled: false,
  googleMode: 'disabled',
  registrationEnabled: true,
  demoQuickLoginEnabled: false,
};

function storeOAuthNext(nextPath: string | null): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      if (nextPath) {
        window.sessionStorage.setItem(OAUTH_NEXT_STORAGE_KEY, nextPath);
      } else {
        window.sessionStorage.removeItem(OAUTH_NEXT_STORAGE_KEY);
      }
    }
  } catch {
    // Ignore storage write errors in restricted contexts.
  }
}

function readStoredOAuthNext(): string | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return sanitizeNextPath(window.sessionStorage.getItem(OAUTH_NEXT_STORAGE_KEY));
    }
  } catch {
    // Ignore storage read errors in restricted contexts.
  }
  return null;
}

function clearStoredOAuthNext(): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(OAUTH_NEXT_STORAGE_KEY);
    }
  } catch {
    // Ignore storage remove errors in restricted contexts.
  }
}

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

  // Quick Register form state
  const [regDisplayName, setRegDisplayName] = useState<string>('');
  const [regStudentCode, setRegStudentCode] = useState<string>('');
  const [regEmail, setRegEmail] = useState<string>('');
  const [regPassword, setRegPassword] = useState<string>('');
  const [regConfirmPassword, setRegConfirmPassword] = useState<string>('');
  const [showRegPassword, setShowRegPassword] = useState<boolean>(false);

  // Google sandbox modal state
  const [isSandboxOpen, setIsSandboxOpen] = useState<boolean>(false);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const submittingRef = useRef<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isRateLimitError, setIsRateLimitError] = useState<boolean>(false);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number>(0);

  const oauthParam = searchParams.get('oauth');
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

  useEffect(() => {
    if (auth.status === 'authenticated' && auth.user) {
      clearStoredOAuthNext();
    }
  }, [auth.status, auth.user]);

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
    const safeNext = sanitizeNextPath(searchParams.get('next')) ?? readStoredOAuthNext();
    const destination = safeNext ?? getRoleHomeRoute(auth.user.role);
    return <Navigate to={destination} replace />;
  }

  const resolveDestination = (role: UserRole): string => {
    const safeNext = sanitizeNextPath(searchParams.get('next')) ?? readStoredOAuthNext();
    clearStoredOAuthNext();
    return safeNext ?? getRoleHomeRoute(role);
  };

  const handleAuthError = (error: unknown) => {
    if (error instanceof ApiError && error.code === 'RATE_LIMIT_EXCEEDED') {
      const waitSec = error.retryAfterSeconds ?? 30;
      setRetryAfterSeconds(waitSec);
      setIsRateLimitError(true);
    } else {
      setIsRateLimitError(false);
    }
    setErrorMessage(translateProblemError(t, error));
  };

  const performSignIn = async (targetUser: string, targetPass: string) => {
    if (submittingRef.current || isSubmitting || retryAfterSeconds > 0) {
      return;
    }
    submittingRef.current = true;
    setIsRateLimitError(false);
    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      const signedInUser = await auth.signIn(targetUser, targetPass);
      navigate(resolveDestination(signedInUser.role), { replace: true });
    } catch (error) {
      handleAuthError(error);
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
      retryAfterSeconds > 0
    ) {
      return;
    }
    void performSignIn(username, password);
  };

  const handleRegisterSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current || isSubmitting || retryAfterSeconds > 0) {
      return;
    }

    const trimmedName = regDisplayName.trim();
    const trimmedStudentCode = regStudentCode.trim();
    const trimmedEmail = regEmail.trim();

    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setIsRateLimitError(false);
      setErrorMessage(t.auth.validationDisplayNameRequired);
      return;
    }
    if (!trimmedStudentCode) {
      setIsRateLimitError(false);
      setErrorMessage(t.auth.validationIdentifierRequired);
      return;
    }
    if (!isValidStudentCode(trimmedStudentCode)) {
      setIsRateLimitError(false);
      setErrorMessage(t.auth.validationStudentCodeInvalid);
      return;
    }
    if (trimmedEmail && !EMAIL_PATTERN.test(trimmedEmail)) {
      setIsRateLimitError(false);
      setErrorMessage(t.auth.validationEmailInvalid);
      return;
    }
    if (
      regPassword.trim().length === 0 ||
      regPassword.length < 8 ||
      regPassword.length > 100
    ) {
      setIsRateLimitError(false);
      setErrorMessage(t.auth.validationPasswordLength);
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setIsRateLimitError(false);
      setErrorMessage(t.auth.validationPasswordMismatch);
      return;
    }

    submittingRef.current = true;
    setIsRateLimitError(false);
    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      // Backend resolveRegistrationCode rejects conflicting username/studentCode; send unified studentCode only.
      const registeredUser = await auth.registerAccount({
        displayName: trimmedName,
        studentCode: trimmedStudentCode,
        email: trimmedEmail || undefined,
        password: regPassword,
      });
      navigate(resolveDestination(registeredUser.role), { replace: true });
    } catch (error) {
      handleAuthError(error);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleGoogleTrigger = () => {
    if (submittingRef.current || isSubmitting || retryAfterSeconds > 0) {
      return;
    }
    setIsRateLimitError(false);
    setErrorMessage(null);
    if (providers.googleMode === 'oauth2') {
      storeOAuthNext(sanitizeNextPath(searchParams.get('next')));
      window.location.assign('/api/v1/auth/google/authorize');
      return;
    }
    if (providers.googleMode === 'sandbox') {
      setIsSandboxOpen(true);
    }
  };

  const handleGoogleSandboxSelect = async (payload: GoogleAuthRequest) => {
    if (submittingRef.current || isSubmitting || retryAfterSeconds > 0) {
      return;
    }
    submittingRef.current = true;
    setIsRateLimitError(false);
    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      const signedInUser = await auth.signInWithGoogle(payload);
      setIsSandboxOpen(false);
      navigate(resolveDestination(signedInUser.role), { replace: true });
    } catch (error) {
      handleAuthError(error);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const rateLimited = retryAfterSeconds > 0;
  const visibleErrorMessage = isRateLimitError && !rateLimited ? null : errorMessage;
  const activeError =
    visibleErrorMessage ?? (oauthParam === 'error' ? t.auth.googleAuthError : null);
  const showGoogleButton =
    providers.googleEnabled && providers.googleMode !== 'disabled';
  const isRegisterActive = providers.registrationEnabled && tabMode === 'register';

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
                  setIsRateLimitError(false);
                  setErrorMessage(null);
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
                  setIsRateLimitError(false);
                  setErrorMessage(null);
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
                <span>
                  {rateLimited
                    ? `${t.problemCodes.RATE_LIMIT_EXCEEDED} ${t.problemCodes.rateLimitRetryAfter(retryAfterSeconds)}`
                    : activeError}
                </span>
              </div>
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
                  <label htmlFor={passwordId} className="pl-ws-label">
                    {t.auth.passwordLabel}
                  </label>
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
                  <div className="pl-auth-forgot-row">
                    <Link to="/forgot-password" className="pl-auth-forgot-link">
                      {t.auth.forgotPasswordLink}
                    </Link>
                  </div>
                </div>

                <button
                  type="submit"
                  className="pl-btn pl-btn-primary pl-ws-full-btn"
                  disabled={isSubmitting || rateLimited}
                >
                  <Icon name="pl-user" size={16} />
                  <span>
                    {isSubmitting ? t.auth.signingInButton : t.auth.signInButton}
                  </span>
                </button>
              </form>

              {showGoogleButton && (
                <>
                  <div className="pl-auth-divider" aria-hidden="true">
                    <span>{t.auth.orDivider}</span>
                  </div>

                  <button
                    type="button"
                    className="pl-btn pl-auth-google-btn pl-ws-full-btn"
                    disabled={isSubmitting || rateLimited}
                    onClick={handleGoogleTrigger}
                  >
                    <GoogleBrandMark size={18} />
                    <span>{t.auth.continueWithGoogle}</span>
                  </button>
                </>
              )}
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
                    className="pl-ws-input pl-tabular"
                    value={regStudentCode}
                    onChange={(event) => setRegStudentCode(event.target.value)}
                    placeholder={t.auth.studentCodePlaceholder}
                    aria-describedby={regStudentCodeHintId}
                    autoComplete="username"
                    maxLength={20}
                    required
                  />
                  <span id={regStudentCodeHintId} className="pl-note pl-ws-compact-note">
                    {t.auth.studentCodeHint}
                  </span>
                </div>

                <div className="pl-ws-form-row">
                  <label htmlFor={regEmailId} className="pl-ws-label">
                    {t.auth.emailLabel}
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
                      maxLength={100}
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
                    maxLength={100}
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="pl-btn pl-btn-primary pl-ws-full-btn"
                  disabled={isSubmitting || rateLimited}
                >
                  <Icon name="pl-check" size={16} />
                  <span>
                    {isSubmitting ? t.auth.registeringButton : t.auth.registerButton}
                  </span>
                </button>
              </form>

              {showGoogleButton && (
                <>
                  <div className="pl-auth-divider" aria-hidden="true">
                    <span>{t.auth.orDivider}</span>
                  </div>

                  <button
                    type="button"
                    className="pl-btn pl-auth-google-btn pl-ws-full-btn"
                    disabled={isSubmitting || rateLimited}
                    onClick={handleGoogleTrigger}
                  >
                    <GoogleBrandMark size={18} />
                    <span>{t.auth.continueWithGoogle}</span>
                  </button>
                </>
              )}
            </div>
          )}
        </section>
      </main>

      <GoogleSandboxModal
        isOpen={isSandboxOpen && providers.googleMode === 'sandbox'}
        isSubmitting={isSubmitting}
        rateLimited={rateLimited}
        errorMessage={
          rateLimited
            ? `${t.problemCodes.RATE_LIMIT_EXCEEDED} ${t.problemCodes.rateLimitRetryAfter(retryAfterSeconds)}`
            : visibleErrorMessage
        }
        onClose={() => setIsSandboxOpen(false)}
        onSelectAccount={handleGoogleSandboxSelect}
      />
    </div>
  );
}
