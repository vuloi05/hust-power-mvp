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
  changePassword as changePasswordEndpoint,
  createApiClient,
  deleteAvatar as deleteAvatarEndpoint,
  forgotPassword as forgotPasswordEndpoint,
  getAuthProviders,
  getAuthSession,
  isAbortError,
  login,
  logout,
  refreshAuthSession,
  registerAccount as registerAccountEndpoint,
  resendVerification as resendVerificationEndpoint,
  resetPassword as resetPasswordEndpoint,
  setupPassword as setupPasswordEndpoint,
  updateProfile as updateProfileEndpoint,
  uploadAvatar as uploadAvatarEndpoint,
  verifyEmail as verifyEmailEndpoint,
  type ApiClient,
} from '../../api';
import type {
  AuthProvidersResponse,
  AuthUser,
  ForgotPasswordRequest,
  ForgotPasswordResponse,
  RegisterRequest,
  RegisterResponse,
  ResendVerificationResponse,
  ResetPasswordRequest,
  ResetPasswordResponse,
  UserRole,
  VerifyEmailResponse,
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
  readonly registerAccount: (payload: RegisterRequest) => Promise<RegisterResponse>;
  readonly verifyEmail: (token: string) => Promise<VerifyEmailResponse>;
  readonly resendVerification: (identifier: string) => Promise<ResendVerificationResponse>;
  readonly setupPassword: (newPassword: string) => Promise<AuthUser>;
  readonly updateProfile: (displayName: string) => Promise<AuthUser>;
  readonly changePassword: (currentPassword: string, newPassword: string) => Promise<AuthUser>;
  readonly uploadAvatar: (file: Blob, filename?: string) => Promise<AuthUser>;
  readonly deleteAvatar: () => Promise<AuthUser>;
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
  verifyEmail: async () => {
    throw new Error('AuthProvider not mounted');
  },
  resendVerification: async () => {
    throw new Error('AuthProvider not mounted');
  },
  setupPassword: async () => {
    throw new Error('AuthProvider not mounted');
  },
  updateProfile: async () => {
    throw new Error('AuthProvider not mounted');
  },
  changePassword: async () => {
    throw new Error('AuthProvider not mounted');
  },
  uploadAvatar: async () => {
    throw new Error('AuthProvider not mounted');
  },
  deleteAvatar: async () => {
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
    registrationEnabled: true,
    demoQuickLoginEnabled: false,
    avatarUploadEnabled: false,
    allowedEmailDomains: ['sis.hust.edu.vn'],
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
        const res = await getAuthSession(authClient, controller.signal);
        if (controller.signal.aborted) {
          return;
        }
        if (res.authenticated && res.user) {
          setUser(res.user);
          setStatus('authenticated');
          return;
        }
        if (res.canRefresh) {
          const refreshedToken = await refreshSession();
          if (controller.signal.aborted || refreshedToken) {
            return;
          }
        }
        setUser(null);
        setToken(null);
        setStatus('unauthenticated');
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) {
          return;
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
    (payload: RegisterRequest): Promise<RegisterResponse> =>
      registerAccountEndpoint(payload, authClient),
    [authClient],
  );

  const verifyEmail = useCallback(
    (tokenValue: string): Promise<VerifyEmailResponse> =>
      verifyEmailEndpoint({ token: tokenValue }, authClient),
    [authClient],
  );

  const resendVerification = useCallback(
    (identifier: string): Promise<ResendVerificationResponse> =>
      resendVerificationEndpoint({ identifier }, authClient),
    [authClient],
  );

  const setupPassword = useCallback(
    async (newPassword: string): Promise<AuthUser> => {
      const response = await setupPasswordEndpoint({ newPassword }, authClient);
      return applyAuthenticatedResponse(response.token, response.user);
    },
    [applyAuthenticatedResponse, authClient],
  );

  const updateProfile = useCallback(
    async (displayName: string): Promise<AuthUser> => {
      const response = await updateProfileEndpoint({ displayName }, authClient);
      setUser(response.user);
      setStatus('authenticated');
      return response.user;
    },
    [authClient],
  );

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<AuthUser> => {
      const response = await changePasswordEndpoint(
        { currentPassword, newPassword },
        authClient,
      );
      return applyAuthenticatedResponse(response.token, response.user);
    },
    [applyAuthenticatedResponse, authClient],
  );

  const uploadAvatar = useCallback(
    async (file: Blob, filename = 'avatar.jpg'): Promise<AuthUser> => {
      const response = await uploadAvatarEndpoint(file, filename, authClient);
      setUser(response.user);
      setStatus('authenticated');
      return response.user;
    },
    [authClient],
  );

  const deleteAvatar = useCallback(async (): Promise<AuthUser> => {
    const response = await deleteAvatarEndpoint(authClient);
    setUser(response.user);
    setStatus('authenticated');
    return response.user;
  }, [authClient]);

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
      verifyEmail,
      resendVerification,
      setupPassword,
      updateProfile,
      changePassword,
      uploadAvatar,
      deleteAvatar,
      requestPasswordReset,
      resetPassword,
      refreshSession,
      fetchAuthProviders,
      signOut,
      notifyUnauthorized,
    }),
    [
      changePassword,
      deleteAvatar,
      fetchAuthProviders,
      isSigningOut,
      notifyUnauthorized,
      refreshSession,
      registerAccount,
      requestPasswordReset,
      resendVerification,
      resetPassword,
      setupPassword,
      signIn,
      signOut,
      status,
      token,
      updateProfile,
      uploadAvatar,
      user,
      verifyEmail,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
