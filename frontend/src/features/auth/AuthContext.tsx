import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createApiClient,
  forgotPassword as forgotPasswordEndpoint,
  getAuthProviders,
  isAbortError,
  login,
  logout,
  refreshAuthSession,
  registerAccount as registerAccountEndpoint,
  resetPassword as resetPasswordEndpoint,
  setupPassword as setupPasswordEndpoint,
  signInWithGoogle as signInWithGoogleEndpoint,
  type ApiClient,
} from '../../api';
import { ApiError } from '../../api/problemDetail';
import type {
  AuthProvidersResponse,
  AuthUser,
  ForgotPasswordRequest,
  ForgotPasswordResponse,
  GoogleAuthRequest,
  RegisterRequest,
  ResetPasswordRequest,
  ResetPasswordResponse,
  UserRole,
} from '../../api/types';
import { useI18n } from '../../i18n';
import { useNavigate } from '../../router/RouterContext';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

export interface AuthContextValue {
  readonly isProvided: boolean;
  readonly status: AuthStatus;
  readonly user: AuthUser | null;
  readonly token: string | null;
  readonly isSigningOut: boolean;
  readonly signIn: (username: string, password: string) => Promise<AuthUser>;
  readonly registerAccount: (payload: RegisterRequest) => Promise<AuthUser>;
  readonly signInWithGoogle: (payload: GoogleAuthRequest) => Promise<AuthUser>;
  readonly setupPassword: (newPassword: string) => Promise<AuthUser>;
  readonly requestPasswordReset: (payload: ForgotPasswordRequest) => Promise<ForgotPasswordResponse>;
  readonly resetPassword: (payload: ResetPasswordRequest) => Promise<ResetPasswordResponse>;
  readonly refreshSession: () => Promise<string | null>;
  readonly fetchAuthProviders: (signal?: AbortSignal) => Promise<AuthProvidersResponse>;
  readonly signOut: () => Promise<void>;
  readonly notifyUnauthorized: () => void;
}

export function getRoleHomeRoute(role: UserRole): string {
  switch (role) {
    case 'ADMIN':
      return '/admin';
    case 'STAFF':
      return '/staff';
    case 'STUDENT':
      return '/map';
  }
}

interface AuthApiBridge {
  readonly client: ApiClient;
  readonly setLanguage: (language: string) => void;
  readonly setToken: (token: string | null) => void;
  readonly setRefreshAuth: (handler: () => Promise<string | null>) => void;
  readonly setOnUnauthorized: (handler: () => void) => void;
}

function createAuthApiBridge(): AuthApiBridge {
  let currentLanguage = 'vi';
  let currentToken: string | null = null;
  let refreshHandler: (() => Promise<string | null>) | undefined;
  let unauthorizedHandler: (() => void) | undefined;

  const client = createApiClient({
    getLanguage: () => currentLanguage,
    getAuthToken: () => currentToken,
    refreshAuth: () => (refreshHandler ? refreshHandler() : Promise.resolve(null)),
    onUnauthorized: () => unauthorizedHandler?.(),
  });

  return {
    client,
    setLanguage(language: string) {
      currentLanguage = language;
    },
    setToken(token: string | null) {
      currentToken = token;
    },
    setRefreshAuth(handler: () => Promise<string | null>) {
      refreshHandler = handler;
    },
    setOnUnauthorized(handler: () => void) {
      unauthorizedHandler = handler;
    },
  };
}

const AuthContext = createContext<AuthContextValue>({
  isProvided: false,
  status: 'unauthenticated',
  user: null,
  token: null,
  isSigningOut: false,
  signIn: async () => {
    throw new Error('AuthProvider not mounted');
  },
  registerAccount: async () => {
    throw new Error('AuthProvider not mounted');
  },
  signInWithGoogle: async () => {
    throw new Error('AuthProvider not mounted');
  },
  setupPassword: async () => {
    throw new Error('AuthProvider not mounted');
  },
  requestPasswordReset: async () => {
    throw new Error('AuthProvider not mounted');
  },
  resetPassword: async () => {
    throw new Error('AuthProvider not mounted');
  },
  refreshSession: async () => null,
  fetchAuthProviders: async () => ({
    googleEnabled: false,
    googleMode: 'disabled',
    registrationEnabled: true,
    demoQuickLoginEnabled: false,
  }),
  signOut: async () => {},
  notifyUnauthorized: () => {},
});

export interface AuthProviderProps {
  readonly children: ReactNode;
  readonly client?: ApiClient;
}

export function AuthProvider({ children, client }: AuthProviderProps) {
  const { language } = useI18n();
  const navigate = useNavigate();

  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState<boolean>(false);
  const signingOutRef = useRef<boolean>(false);
  const refreshPromiseRef = useRef<Promise<string | null> | null>(null);

  const bridge = useMemo<AuthApiBridge>(() => createAuthApiBridge(), []);
  const authClient = client ?? bridge.client;

  const applyAuthenticatedResponse = useCallback(
    (nextToken: string, nextUser: AuthUser): AuthUser => {
      bridge.setToken(nextToken);
      setToken(nextToken);
      setUser(nextUser);
      setStatus('authenticated');
      return nextUser;
    },
    [bridge],
  );

  const notifyUnauthorized = useCallback(() => {
    bridge.setToken(null);
    setToken(null);
    setUser(null);
    setStatus('unauthenticated');
  }, [bridge]);

  const refreshSession = useCallback(async (): Promise<string | null> => {
    if (refreshPromiseRef.current) {
      return refreshPromiseRef.current;
    }

    const task = (async () => {
      try {
        const res = await refreshAuthSession(authClient);
        if (!res.token || res.token.trim().length === 0) {
          throw new Error('Empty refresh token');
        }
        applyAuthenticatedResponse(res.token, res.user);
        return res.token;
      } catch {
        bridge.setToken(null);
        setToken(null);
        setUser(null);
        setStatus('unauthenticated');
        return null;
      } finally {
        refreshPromiseRef.current = null;
      }
    })();

    refreshPromiseRef.current = task;
    return task;
  }, [applyAuthenticatedResponse, authClient, bridge]);

  useEffect(() => {
    bridge.setLanguage(language);
  }, [bridge, language]);

  useEffect(() => {
    bridge.setToken(token);
  }, [bridge, token]);

  useEffect(() => {
    bridge.setRefreshAuth(refreshSession);
    bridge.setOnUnauthorized(notifyUnauthorized);
  }, [bridge, notifyUnauthorized, refreshSession]);

  useEffect(() => {
    const controller = new AbortController();

    async function hydrateSession() {
      try {
        const res = await authClient.request<{ readonly user: AuthUser }>('/v1/auth/me', {
          signal: controller.signal,
          skipAuthRefresh: true,
        });
        if (controller.signal.aborted) {
          return;
        }
        setUser(res.user);
        setStatus('authenticated');
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) {
          return;
        }
        if (error instanceof ApiError && error.status === 401) {
          const refreshedToken = await refreshSession();
          if (controller.signal.aborted || refreshedToken) {
            return;
          }
        }
        setUser(null);
        setToken(null);
        setStatus('unauthenticated');
      }
    }

    void hydrateSession();
    return () => {
      controller.abort();
    };
  }, [authClient, refreshSession]);

  const signIn = useCallback(
    async (username: string, password: string): Promise<AuthUser> => {
      const response = await login({ username, password }, authClient);
      return applyAuthenticatedResponse(response.token, response.user);
    },
    [applyAuthenticatedResponse, authClient],
  );

  const registerAccount = useCallback(
    async (payload: RegisterRequest): Promise<AuthUser> => {
      const response = await registerAccountEndpoint(payload, authClient);
      return applyAuthenticatedResponse(response.token, response.user);
    },
    [applyAuthenticatedResponse, authClient],
  );

  const signInWithGoogle = useCallback(
    async (payload: GoogleAuthRequest): Promise<AuthUser> => {
      const response = await signInWithGoogleEndpoint(payload, authClient);
      return applyAuthenticatedResponse(response.token, response.user);
    },
    [applyAuthenticatedResponse, authClient],
  );

  const setupPassword = useCallback(
    async (newPassword: string): Promise<AuthUser> => {
      const response = await setupPasswordEndpoint({ newPassword }, authClient);
      return applyAuthenticatedResponse(response.token, response.user);
    },
    [applyAuthenticatedResponse, authClient],
  );

  const requestPasswordReset = useCallback(
    (payload: ForgotPasswordRequest): Promise<ForgotPasswordResponse> =>
      forgotPasswordEndpoint(payload, authClient),
    [authClient],
  );

  const resetPassword = useCallback(
    (payload: ResetPasswordRequest): Promise<ResetPasswordResponse> =>
      resetPasswordEndpoint(payload, authClient),
    [authClient],
  );

  const fetchAuthProviders = useCallback(
    (signal?: AbortSignal): Promise<AuthProvidersResponse> =>
      getAuthProviders(authClient, signal),
    [authClient],
  );

  const signOut = useCallback(async (): Promise<void> => {
    if (signingOutRef.current) {
      return;
    }
    signingOutRef.current = true;
    setIsSigningOut(true);
    try {
      await logout(authClient);
    } catch {
      // Clear local session state even if network request fails.
    } finally {
      bridge.setToken(null);
      setToken(null);
      setUser(null);
      setStatus('unauthenticated');
      signingOutRef.current = false;
      setIsSigningOut(false);
      navigate('/login', { replace: true });
    }
  }, [authClient, bridge, navigate]);

  const value = useMemo<AuthContextValue>(
    () => ({
      isProvided: true,
      status,
      user,
      token,
      isSigningOut,
      signIn,
      registerAccount,
      signInWithGoogle,
      setupPassword,
      requestPasswordReset,
      resetPassword,
      refreshSession,
      fetchAuthProviders,
      signOut,
      notifyUnauthorized,
    }),
    [
      fetchAuthProviders,
      isSigningOut,
      notifyUnauthorized,
      refreshSession,
      registerAccount,
      requestPasswordReset,
      resetPassword,
      setupPassword,
      signIn,
      signInWithGoogle,
      signOut,
      status,
      token,
      user,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
