import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createApiClient,
  getActiveDesk,
  getCounters,
  getHealth,
  getLendingPolicy,
  getLendingStatus,
  isAbortError,
  isValidStudentCode,
  leaveDesk,
  staffLogin,
  type ApiClient,
} from '../../api';
import { ApiError } from '../../api/problemDetail';
import type {
  CounterSummary,
  DeskSessionResponse,
  LendingPolicyResponse,
  LendingSseEvent,
  LendingStatusResponse,
} from '../../api/types';
import { useClock, type NowMsProvider } from '../../config/clock';
import { translateProblemError, useI18n, type ThemeMode } from '../../i18n';
import { useLocation, useNavigate } from '../../router';
import { useAuth } from '../auth';
import { useLendingSseSync } from '../lending/useLendingSseSync';
import type { ActionBanner, HealthState, StaffSession, WorkspaceTab } from './types';
import { useTickNow } from './useTickNow';

const THEME_STORAGE_KEY = 'powerlink.theme';
const HEALTH_POLL_INTERVAL_MS = 60_000;
const HEALTH_RETRY_DELAYS_MS = [2500, 5000] as const;
const DEFAULT_LENDING_POLICY: LendingPolicyResponse = {
  allowedDurationsMinutes: [30, 60, 90, 120],
  defaultDurationMinutes: 120,
  maxLoanDurationMinutes: 120,
  extensionWindowMinutes: 5,
  loanReminderMinutes: 5,
};
const EMPTY_LENDING_STATUS: LendingStatusResponse = {
  activeHold: null,
  activeLoan: null,
  history: [],
};

function readStoredTheme(): ThemeMode {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') {
        return saved;
      }
    }
  } catch {
    // Ignore storage read restrictions in private browsing contexts.
  }
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

function writeStoredTheme(theme: ThemeMode): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    }
  } catch {
    // Ignore storage write restrictions in private browsing contexts.
  }
}

interface WorkspaceApiBridge {
  readonly client: ApiClient;
  readonly setLanguage: (language: string) => void;
  readonly setAuthToken: (token: string | null) => void;
  readonly setStaffToken: (token: string | null) => void;
  readonly setRefreshAuth: (handler: () => Promise<string | null>) => void;
  readonly setOnUnauthorized: (handler: (path: string) => void) => void;
}

function createWorkspaceApiBridge(nowMs: NowMsProvider): WorkspaceApiBridge {
  let currentLanguage = 'vi';
  let currentAuthToken: string | null = null;
  let currentStaffToken: string | null = null;
  let refreshAuthHandler: (() => Promise<string | null>) | undefined;
  let unauthorizedHandler: ((path: string) => void) | undefined;

  const client = createApiClient({
    getLanguage: () => currentLanguage,
    getAuthToken: () => currentAuthToken,
    getStaffToken: () => currentStaffToken,
    refreshAuth: () => (refreshAuthHandler ? refreshAuthHandler() : Promise.resolve(null)),
    onUnauthorized: (path) => unauthorizedHandler?.(path),
    nowMs,
  });

  return {
    client,
    setLanguage(language: string) {
      currentLanguage = language;
    },
    setAuthToken(token: string | null) {
      currentAuthToken = token;
    },
    setStaffToken(token: string | null) {
      currentStaffToken = token;
    },
    setRefreshAuth(handler: () => Promise<string | null>) {
      refreshAuthHandler = handler;
    },
    setOnUnauthorized(handler: (path: string) => void) {
      unauthorizedHandler = handler;
    },
  };
}

function resolveTabFromPathname(pathname: string): WorkspaceTab | null {
  if (pathname === '/lending') {
    return 'lending';
  }
  if (pathname === '/staff' || pathname.startsWith('/staff/')) {
    return 'staff';
  }
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return 'admin';
  }
  if (pathname === '/map' || pathname.startsWith('/map/')) {
    return 'outlet-map';
  }
  return null;
}

function routeForTab(tab: WorkspaceTab): string {
  switch (tab) {
    case 'outlet-map':
      return '/map';
    case 'lending':
      return '/lending';
    case 'staff':
      return '/staff';
    case 'admin':
      return '/admin';
  }
}

export interface RoomNavigationTarget {
  readonly seq: number;
  readonly roomCode: string;
  readonly deskId?: number;
}

export type StudentActionIdentity =
  | { readonly authorized: true; readonly studentCode?: string }
  | { readonly authorized: false };

export function useWorkspaceController() {
  const { language, t } = useI18n();
  const { nowMs } = useClock();
  const auth = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const [theme, setTheme] = useState<ThemeMode>(() => readStoredTheme());
  const [fallbackTab, setFallbackTab] = useState<WorkspaceTab>('outlet-map');
  const [health, setHealth] = useState<HealthState>(() => ({
    kind: 'checking',
    onlineStatus:
      typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'online',
  }));
  const [lendingPolicy, setLendingPolicy] = useState<LendingPolicyResponse>(DEFAULT_LENDING_POLICY);

  // Security rule: auth tokens and staffSession live strictly in React state memory.
  const [studentCode, setStudentCode] = useState<string>('');
  const [staffSession, setStaffSession] = useState<StaffSession | null>(null);

  const [counters, setCounters] = useState<readonly CounterSummary[]>([]);
  const [countersLoading, setCountersLoading] = useState<boolean>(false);
  const [activeDesk, setActiveDesk] = useState<DeskSessionResponse | null>(null);
  const [lendingStatus, setLendingStatus] = useState<LendingStatusResponse>(EMPTY_LENDING_STATUS);

  const [preferredCounterId, setPreferredCounterId] = useState<number | null>(null);
  const [roomJumpTarget, setRoomJumpTarget] = useState<RoomNavigationTarget | null>(null);
  const [actionBanner, setActionBanner] = useState<ActionBanner | null>(null);
  const [rateLimitUntilMs, setRateLimitUntilMs] = useState<number | null>(null);
  const [isLeavingDesk, setIsLeavingDesk] = useState<boolean>(false);
  const [deskMutationSeq, setDeskMutationSeq] = useState<number>(0);
  const [lendingMutationSeq, setLendingMutationSeq] = useState<number>(0);

  const tRef = useRef(t);
  const languageRef = useRef(language);
  const authTokenRef = useRef<string | null>(auth.token);
  const sseToastTimerRef = useRef<number | null>(null);
  const studentRefreshAbortRef = useRef<AbortController | null>(null);
  const leaveDeskAbortRef = useRef<AbortController | null>(null);
  const isLeavingDeskRef = useRef<boolean>(false);
  const studentGenRef = useRef<number>(0);
  const activeStudentCodeRef = useRef<string>('');
  const roomJumpSeqRef = useRef<number>(0);

  const apiBridge = useMemo<WorkspaceApiBridge>(
    () => createWorkspaceApiBridge(nowMs),
    [nowMs],
  );
  const apiClient = apiBridge.client;

  const activeTab: WorkspaceTab = resolveTabFromPathname(pathname) ?? fallbackTab;

  const setActiveTab = useCallback(
    (tab: WorkspaceTab) => {
      setFallbackTab(tab);
      if (typeof window !== 'undefined') {
        navigate(routeForTab(tab));
      }
    },
    [navigate],
  );

  useEffect(() => {
    tRef.current = t;
    languageRef.current = language;
    apiBridge.setLanguage(language);
  }, [apiBridge, language, t]);

  useEffect(() => {
    authTokenRef.current = auth.token;
    apiBridge.setAuthToken(auth.token);
  }, [apiBridge, auth.token]);

  const syncRefreshedToken = useCallback(
    (nextToken: string | null) => {
      if (!nextToken) {
        return;
      }
      apiBridge.setAuthToken(nextToken);
      apiBridge.setStaffToken(nextToken);
      // Keep AuthContext-mirrored staffSession (expiresAt === '') synced with refreshed token.
      setStaffSession((prev) =>
        prev && prev.expiresAt === '' ? { ...prev, token: nextToken } : prev,
      );
    },
    [apiBridge],
  );

  const refreshAiAuthToken = useCallback(async (): Promise<string | null> => {
    if (!auth.isProvided) {
      return null;
    }
    const nextToken = await auth.refreshSession();
    syncRefreshedToken(nextToken);
    return nextToken;
  }, [auth, syncRefreshedToken]);

  useEffect(() => {
    apiBridge.setRefreshAuth(refreshAiAuthToken);
    apiBridge.setOnUnauthorized(() => {
      if (auth.isProvided) {
        auth.notifyUnauthorized();
      }
    });
  }, [apiBridge, auth, refreshAiAuthToken]);

  useEffect(() => {
    const effectiveToken = staffSession?.expiresAt
      ? staffSession.token
      : (auth.token ?? staffSession?.token ?? null);
    apiBridge.setStaffToken(effectiveToken);
  }, [apiBridge, auth.token, staffSession]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
  }, [theme]);

  const refreshStudentStateRef = useRef<() => void>(() => {});
  const handleTickVisibilityResync = useCallback(() => {
    refreshStudentStateRef.current();
  }, []);

  const hasLiveCountdown =
    (activeDesk !== null && activeDesk.status === 'ACTIVE') ||
    lendingStatus.activeHold !== null ||
    lendingStatus.activeLoan !== null ||
    rateLimitUntilMs !== null;

  const tickNowMs = useTickNow(hasLiveCountdown, handleTickVisibilityResync);

  const rateLimitRemainingSeconds =
    rateLimitUntilMs !== null ? Math.max(0, Math.ceil((rateLimitUntilMs - tickNowMs) / 1000)) : 0;

  useEffect(() => {
    if (rateLimitUntilMs === null) {
      return undefined;
    }
    const remainingMs = Math.max(0, rateLimitUntilMs - nowMs());
    const timeoutId = window.setTimeout(() => {
      if (nowMs() >= rateLimitUntilMs) {
        setRateLimitUntilMs((prev) => (prev === rateLimitUntilMs ? null : prev));
        setActionBanner((prev) =>
          prev?.code === 'RATE_LIMIT_EXCEEDED' ? null : prev,
        );
      }
    }, remainingMs);
    return () => window.clearTimeout(timeoutId);
  }, [nowMs, rateLimitUntilMs]);

  useEffect(() => {
    if (rateLimitUntilMs === null || tickNowMs < rateLimitUntilMs) {
      return undefined;
    }
    const timeoutId = window.setTimeout(() => {
      setRateLimitUntilMs((prev) => (prev === rateLimitUntilMs ? null : prev));
      setActionBanner((prev) =>
        prev?.code === 'RATE_LIMIT_EXCEEDED' ? null : prev,
      );
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [rateLimitUntilMs, tickNowMs]);

  useEffect(() => {
    return () => {
      studentRefreshAbortRef.current?.abort();
      leaveDeskAbortRef.current?.abort();
      if (sseToastTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(sseToastTimerRef.current);
        sseToastTimerRef.current = null;
      }
    };
  }, []);

  const handleApiError = useCallback(
    (error: unknown, scope: 'student' | 'staff' | 'public' = 'public'): ActionBanner | null => {
      if (isAbortError(error)) {
        return null;
      }

      if (error instanceof ApiError) {
        if (error.code === 'RATE_LIMIT_EXCEEDED') {
          const waitSec = error.retryAfterSeconds ?? 30;
          setRateLimitUntilMs(nowMs() + waitSec * 1000);
        }
        if (error.status === 401 || error.code === 'UNAUTHORIZED_STAFF') {
          if (scope === 'staff') {
            apiBridge.setStaffToken(null);
            setStaffSession(null);
          }
        }

        const banner: ActionBanner = {
          kind: 'error',
          message: translateProblemError(tRef.current, error),
          code: error.code,
          detail: error.detail,
          suggestedAlternatives: error.suggestedAlternatives,
        };
        setActionBanner(banner);
        return banner;
      }

      const fallbackBanner: ActionBanner = {
        kind: 'error',
        message: tRef.current.problemCodes.NETWORK_ERROR,
        code: 'NETWORK_ERROR',
      };
      setActionBanner(fallbackBanner);
      return fallbackBanner;
    },
    [apiBridge, nowMs],
  );

  const healthAbortRef = useRef<AbortController | null>(null);
  const healthRetryTimerRef = useRef<number | null>(null);
  const healthPollTimerRef = useRef<number | null>(null);
  const healthRetryCountRef = useRef<number>(0);
  const refreshHealthRef = useRef<(signal?: AbortSignal) => Promise<void>>(async () => {});

  const clearHealthTimers = useCallback(() => {
    if (healthRetryTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(healthRetryTimerRef.current);
      healthRetryTimerRef.current = null;
    }
    if (healthPollTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearInterval(healthPollTimerRef.current);
      healthPollTimerRef.current = null;
    }
  }, []);

  const refreshHealth = useCallback(
    async (signal?: AbortSignal) => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        healthRetryCountRef.current = 0;
        setHealth({ kind: 'down', onlineStatus: 'offline' });
        return;
      }
      if (typeof document !== 'undefined' && document.hidden) {
        return;
      }

      let ownedController: AbortController | null = null;
      let effectiveSignal = signal;
      if (!effectiveSignal) {
        healthAbortRef.current?.abort();
        ownedController = new AbortController();
        healthAbortRef.current = ownedController;
        effectiveSignal = ownedController.signal;
      }

      try {
        const data = await getHealth(apiClient, effectiveSignal);
        if (effectiveSignal.aborted) {
          return;
        }
        if (data.status === 'UP' && data.database?.status === 'UP') {
          healthRetryCountRef.current = 0;
          setHealth({ kind: 'up', onlineStatus: 'online', data });
        } else {
          healthRetryCountRef.current = 0;
          setHealth({ kind: 'down', onlineStatus: 'server-unavailable' });
        }
      } catch (error) {
        if (isAbortError(error) || effectiveSignal.aborted) {
          return;
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          healthRetryCountRef.current = 0;
          setHealth({ kind: 'down', onlineStatus: 'offline' });
          return;
        }
        const httpStatus = error instanceof ApiError && error.status > 0 ? error.status : undefined;
        const attempt = healthRetryCountRef.current;
        if (attempt < HEALTH_RETRY_DELAYS_MS.length && typeof window !== 'undefined') {
          healthRetryCountRef.current = attempt + 1;
          setHealth({ kind: 'checking', onlineStatus: 'reconnecting' });
          const delay = HEALTH_RETRY_DELAYS_MS[attempt]!;
          if (healthRetryTimerRef.current !== null) {
            window.clearTimeout(healthRetryTimerRef.current);
          }
          healthRetryTimerRef.current = window.setTimeout(() => {
            healthRetryTimerRef.current = null;
            void refreshHealthRef.current();
          }, delay);
          return;
        }
        healthRetryCountRef.current = 0;
        setHealth({ kind: 'down', onlineStatus: 'server-unavailable', httpStatus });
      }
    },
    [apiClient],
  );

  useEffect(() => {
    refreshHealthRef.current = refreshHealth;
  }, [refreshHealth]);

  const refreshCounters = useCallback(
    async (signal?: AbortSignal) => {
      setCountersLoading(true);
      try {
        const list = await getCounters(undefined, apiClient, signal);
        setCounters(list);
      } catch (error) {
        if (!isAbortError(error)) {
          // Non-fatal on background probe; Lending tab surfaces explicit empty/retry state.
        }
      } finally {
        setCountersLoading(false);
      }
    },
    [apiClient],
  );

  const refreshLendingPolicy = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const rawPolicy = await getLendingPolicy(apiClient, signal);
        if (
          rawPolicy &&
          Array.isArray(rawPolicy.allowedDurationsMinutes) &&
          rawPolicy.allowedDurationsMinutes.length > 0 &&
          typeof rawPolicy.maxLoanDurationMinutes === 'number'
        ) {
          setLendingPolicy(rawPolicy);
        }
      } catch (error) {
        if (!isAbortError(error)) {
          // Non-fatal on background probe; preserve last valid lending policy.
        }
      }
    },
    [apiClient],
  );

  const prevTabForPolicyRef = useRef<WorkspaceTab>(activeTab);
  useEffect(() => {
    if (prevTabForPolicyRef.current === activeTab) {
      return undefined;
    }
    prevTabForPolicyRef.current = activeTab;
    if (activeTab !== 'lending' && activeTab !== 'staff') {
      return undefined;
    }
    const controller = new AbortController();
    async function syncPolicyOnTabEntry() {
      try {
        const rawPolicy = await getLendingPolicy(apiClient, controller.signal);
        if (
          !controller.signal.aborted &&
          rawPolicy &&
          Array.isArray(rawPolicy.allowedDurationsMinutes) &&
          rawPolicy.allowedDurationsMinutes.length > 0 &&
          typeof rawPolicy.maxLoanDurationMinutes === 'number'
        ) {
          setLendingPolicy(rawPolicy);
        }
      } catch (error) {
        if (!isAbortError(error)) {
          // Non-fatal on background probe; preserve last valid lending policy.
        }
      }
    }
    void syncPolicyOnTabEntry();
    return () => {
      controller.abort();
    };
  }, [activeTab, apiClient]);

  useEffect(() => {
    refreshHealthRef.current = refreshHealth;
  }, [refreshHealth]);

  const refreshStudentState = useCallback(
    async (targetCode?: string | null, signal?: AbortSignal, expectedGen?: number) => {
      const trimmed = targetCode?.trim() ?? '';
      const useCookiePrincipal = auth.isProvided && auth.status === 'authenticated';
      if (!useCookiePrincipal && !isValidStudentCode(trimmed)) {
        return;
      }

      const effectiveCode = trimmed || undefined;
      const gen = expectedGen ?? studentGenRef.current;
      if (!useCookiePrincipal && (gen !== studentGenRef.current || activeStudentCodeRef.current !== trimmed)) {
        return;
      }

      let ownedController: AbortController | null = null;
      let effectiveSignal = signal;
      if (!effectiveSignal) {
        studentRefreshAbortRef.current?.abort();
        ownedController = new AbortController();
        studentRefreshAbortRef.current = ownedController;
        effectiveSignal = ownedController.signal;
      }

      const isStale = () =>
        Boolean(effectiveSignal?.aborted) ||
        gen !== studentGenRef.current ||
        (!useCookiePrincipal && activeStudentCodeRef.current !== trimmed);

      const [deskResult, lendingResult] = await Promise.allSettled([
        getActiveDesk(effectiveCode, apiClient, effectiveSignal),
        getLendingStatus(effectiveCode, apiClient, effectiveSignal),
      ]);

      if (isStale()) {
        return;
      }

      if (deskResult.status === 'fulfilled') {
        if (!isStale()) {
          setActiveDesk(deskResult.value);
        }
      }

      if (isStale()) {
        return;
      }

      if (lendingResult.status === 'fulfilled') {
        const value = lendingResult.value;
        if (
          !isStale() &&
          value &&
          typeof value === 'object' &&
          !Array.isArray(value) &&
          'activeHold' in value &&
          'activeLoan' in value &&
          Array.isArray(value.history)
        ) {
          setLendingStatus(value);
        }
      }
    },
    [apiClient, auth.isProvided, auth.status],
  );

  useEffect(() => {
    refreshStudentStateRef.current = () => {
      if (lendingStatus.activeHold !== null || lendingStatus.activeLoan !== null) {
        void refreshStudentState(activeStudentCodeRef.current || undefined);
      }
    };
  }, [lendingStatus.activeHold, lendingStatus.activeLoan, refreshStudentState]);

  const showSseToast = useCallback((kind: ActionBanner['kind'], message: string) => {
    const nextBanner: ActionBanner = { kind, message };
    setActionBanner(nextBanner);
    if (typeof window !== 'undefined') {
      if (sseToastTimerRef.current !== null) {
        window.clearTimeout(sseToastTimerRef.current);
      }
      sseToastTimerRef.current = window.setTimeout(() => {
        sseToastTimerRef.current = null;
        setActionBanner((prev) => (prev === nextBanner ? null : prev));
      }, 6_000);
    }
  }, []);

  const handleLendingSseEvent = useCallback(
    (event: LendingSseEvent) => {
      void refreshStudentState(activeStudentCodeRef.current || undefined);
      void refreshCounters();

      const lendingCopy = tRef.current.lending;
      const counter = event.counterCode ?? '';
      const serial = event.batterySerial ?? '';

      switch (event.eventType) {
        case 'LOAN_CHECKED_OUT':
          showSseToast('success', lendingCopy.sseToastCheckedOut(serial, counter));
          break;
        case 'HOLD_EXPIRED':
          showSseToast('info', lendingCopy.sseToastHoldExpired(counter));
          break;
        case 'HOLD_CANCELLED':
          showSseToast('info', lendingCopy.sseToastHoldCancelled(counter));
          break;
        case 'LOAN_RETURNED':
          showSseToast('success', lendingCopy.sseToastLoanReturned(counter));
          break;
        case 'LOAN_SWAPPED':
          showSseToast('info', lendingCopy.sseToastLoanSwapped(serial, counter));
          break;
        case 'LOAN_EXTENDED':
          showSseToast('success', lendingCopy.sseToastLoanExtended(counter));
          break;
        case 'HOLD_CREATED':
        case 'LOAN_OVERDUE':
          break;
      }
    },
    [refreshCounters, refreshStudentState, showSseToast],
  );

  const handleLendingSseResync = useCallback(() => {
    void refreshStudentState(activeStudentCodeRef.current || undefined);
    void refreshCounters();
  }, [refreshCounters, refreshStudentState]);

  const sseSyncEnabled =
    auth.isProvided && auth.status === 'authenticated' && auth.user?.role !== 'STAFF';
  const sseSessionKey = `${auth.status}:${auth.user?.username ?? 'anon'}:${auth.user?.role ?? 'none'}`;

  const lendingSse = useLendingSseSync({
    enabled: sseSyncEnabled,
    sessionKey: sseSessionKey,
    getAuthToken: () => authTokenRef.current,
    refreshAuth: refreshAiAuthToken,
    getLanguage: () => languageRef.current,
    onEvent: handleLendingSseEvent,
    onResync: handleLendingSseResync,
  });

  // Sync workspace state with AuthContext when mounted inside AuthProvider.
  useEffect(() => {
    if (!auth.isProvided || auth.status === 'loading') {
      return undefined;
    }

    studentRefreshAbortRef.current?.abort();
    const controller = new AbortController();
    studentRefreshAbortRef.current = controller;

    async function syncAuthState() {
      await Promise.resolve();
      if (controller.signal.aborted) {
        return;
      }

      if (auth.status === 'unauthenticated' || !auth.user) {
        studentGenRef.current += 1;
        activeStudentCodeRef.current = '';
        setStudentCode('');
        setStaffSession(null);
        setActiveDesk(null);
        setLendingStatus(EMPTY_LENDING_STATUS);
        return;
      }

      const user = auth.user;
      if (user.role === 'STUDENT' || user.role === 'ADMIN') {
        const code = user.role === 'STUDENT' ? (user.studentCode ?? user.username) : '';
        const gen = ++studentGenRef.current;
        activeStudentCodeRef.current = code;
        setStudentCode(code);
        setStaffSession(
          user.role === 'ADMIN'
            ? {
                token: auth.token,
                role: 'ROLE_ADMIN',
                counterCode: user.counterCode,
                expiresAt: '',
              }
            : null,
        );
        await refreshStudentState(code || undefined, controller.signal, gen);
        return;
      }

      // STAFF role
      studentGenRef.current += 1;
      activeStudentCodeRef.current = '';
      setStudentCode('');
      setActiveDesk(null);
      setLendingStatus(EMPTY_LENDING_STATUS);
      setStaffSession({
        token: auth.token,
        role: 'ROLE_STAFF',
        counterCode: user.counterCode,
        expiresAt: '',
      });
    }

    void syncAuthState();
    return () => {
      controller.abort();
    };
  }, [auth.isProvided, auth.status, auth.token, auth.user, refreshStudentState]);

  useEffect(() => {
    const controller = new AbortController();

    async function probeInitialStartup() {
      const [healthRes, countersRes, policyRes] = await Promise.allSettled([
        getHealth(apiClient, controller.signal),
        getCounters(undefined, apiClient, controller.signal),
        getLendingPolicy(apiClient, controller.signal),
      ]);

      if (controller.signal.aborted) {
        return;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setHealth({ kind: 'down', onlineStatus: 'offline' });
      } else if (healthRes.status === 'fulfilled') {
        const data = healthRes.value;
        if (data.status === 'UP' && data.database?.status === 'UP') {
          setHealth({ kind: 'up', onlineStatus: 'online', data });
        } else {
          setHealth({ kind: 'down', onlineStatus: 'server-unavailable' });
        }
      } else if (!isAbortError(healthRes.reason)) {
        const httpStatus =
          healthRes.reason instanceof ApiError && healthRes.reason.status > 0
            ? healthRes.reason.status
            : undefined;
        setHealth({ kind: 'down', onlineStatus: 'server-unavailable', httpStatus });
      }

      if (countersRes.status === 'fulfilled') {
        setCounters(countersRes.value);
      }
      if (policyRes.status === 'fulfilled') {
        const rawPolicy = policyRes.value;
        if (
          rawPolicy &&
          Array.isArray(rawPolicy.allowedDurationsMinutes) &&
          rawPolicy.allowedDurationsMinutes.length > 0 &&
          typeof rawPolicy.maxLoanDurationMinutes === 'number'
        ) {
          setLendingPolicy(rawPolicy);
        }
      }
    }

    void probeInitialStartup();

    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return () => controller.abort();
    }

    const startPollingIfVisible = () => {
      if (document.hidden || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        return;
      }
      if (healthPollTimerRef.current !== null) {
        window.clearInterval(healthPollTimerRef.current);
      }
      healthPollTimerRef.current = window.setInterval(() => {
        if (!document.hidden) {
          void refreshHealth();
        }
      }, HEALTH_POLL_INTERVAL_MS);
    };

    const handleOffline = () => {
      clearHealthTimers();
      healthAbortRef.current?.abort();
      healthRetryCountRef.current = 0;
      setHealth({ kind: 'down', onlineStatus: 'offline' });
    };

    const handleOnline = () => {
      healthRetryCountRef.current = 0;
      setHealth({ kind: 'checking', onlineStatus: 'reconnecting' });
      void refreshHealth();
      startPollingIfVisible();
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        clearHealthTimers();
        healthAbortRef.current?.abort();
      } else {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setHealth({ kind: 'down', onlineStatus: 'offline' });
          return;
        }
        void refreshHealth();
        startPollingIfVisible();
      }
    };

    startPollingIfVisible();
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      controller.abort();
      healthAbortRef.current?.abort();
      clearHealthTimers();
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [apiClient, clearHealthTimers, refreshHealth]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'light' ? 'dark' : 'light';
      writeStoredTheme(next);
      return next;
    });
  }, []);

  const requireStudentIdentity = useCallback((): StudentActionIdentity => {
    if (auth.isProvided) {
      if (auth.status === 'authenticated' && auth.user) {
        if (auth.user.role === 'STUDENT') {
          return {
            authorized: true,
            studentCode: auth.user.studentCode ?? undefined,
          };
        }
        if (auth.user.role === 'ADMIN') {
          return {
            authorized: true,
            studentCode: undefined,
          };
        }
      }
      setActionBanner({
        kind: 'info',
        message: tRef.current.student.requiredNotice,
      });
      return { authorized: false };
    }

    if (isValidStudentCode(studentCode)) {
      return { authorized: true, studentCode: studentCode.trim() };
    }
    setActionBanner({
      kind: 'info',
      message: tRef.current.student.requiredNotice,
    });
    return { authorized: false };
  }, [auth.isProvided, auth.status, auth.user, studentCode]);

  const requireStudentCode = useCallback((): string | null => {
    if (isValidStudentCode(studentCode)) {
      return studentCode.trim();
    }
    setActionBanner({
      kind: 'info',
      message: tRef.current.student.requiredNotice,
    });
    return null;
  }, [studentCode]);

  const handleLeaveActiveDesk = useCallback(async () => {
    if (!activeDesk || isLeavingDeskRef.current) {
      return;
    }
    const identity = requireStudentIdentity();
    if (!identity.authorized) {
      return;
    }
    const gen = studentGenRef.current;
    leaveDeskAbortRef.current?.abort();
    const controller = new AbortController();
    leaveDeskAbortRef.current = controller;
    isLeavingDeskRef.current = true;
    setIsLeavingDesk(true);
    try {
      await leaveDesk(
        activeDesk.deskId,
        { studentCode: identity.studentCode, sessionId: activeDesk.sessionId },
        apiClient,
        controller.signal,
      );
      if (controller.signal.aborted || gen !== studentGenRef.current) {
        return;
      }
      setActiveDesk(null);
      setActionBanner(null);
      setDeskMutationSeq((prev) => prev + 1);
    } catch (error) {
      if (isAbortError(error) || controller.signal.aborted) {
        return;
      }
      if (gen === studentGenRef.current) {
        handleApiError(error, 'student');
        if (
          error instanceof ApiError &&
          (error.status === 409 || error.code === 'INVALID_STATE_TRANSITION')
        ) {
          setActiveDesk(null);
          setDeskMutationSeq((prev) => prev + 1);
          await refreshStudentState(identity.studentCode, controller.signal, gen);
        }
      }
    } finally {
      isLeavingDeskRef.current = false;
      if (!controller.signal.aborted) {
        setIsLeavingDesk(false);
      }
    }
  }, [activeDesk, apiClient, handleApiError, refreshStudentState, requireStudentIdentity]);

  const loginStaff = useCallback(
    async (username: string, password: string): Promise<boolean> => {
      try {
        const response = await staffLogin({ username: username.trim(), password }, apiClient);
        const session: StaffSession = {
          token: response.token,
          role: response.role,
          counterCode: response.counterCode,
          expiresAt: response.expiresAt,
        };
        apiBridge.setStaffToken(session.token);
        setStaffSession(session);
        setActionBanner(null);
        return true;
      } catch (error) {
        handleApiError(error, 'staff');
        return false;
      }
    },
    [apiBridge, apiClient, handleApiError],
  );

  const logoutStaff = useCallback(() => {
    apiBridge.setStaffToken(null);
    setStaffSession(null);
    setActionBanner(null);
  }, [apiBridge]);

  const jumpToLending = useCallback(
    (buildingCode?: string) => {
      if (buildingCode) {
        const match =
          counters.find((c) => c.buildingCode === buildingCode && c.availableBatteries > 0) ??
          counters.find((c) => c.buildingCode === buildingCode);
        if (match) {
          setPreferredCounterId(match.id);
        }
      }
      setActiveTab('lending');
    },
    [counters, setActiveTab],
  );

  const jumpToDeskRoom = useCallback(
    (roomCode: string, deskId?: number) => {
      const nextSeq = ++roomJumpSeqRef.current;
      setRoomJumpTarget({
        seq: nextSeq,
        roomCode,
        deskId,
      });
      if (pathname !== '/map' && !pathname.startsWith('/map/')) {
        setActiveTab('outlet-map');
      }
    },
    [pathname, setActiveTab],
  );

  const acknowledgeRoomJump = useCallback((seq: number) => {
    setRoomJumpTarget((prev) => (prev && prev.seq === seq ? null : prev));
  }, []);

  const triggerRetryHealth = useCallback(() => {
    clearHealthTimers();
    healthRetryCountRef.current = HEALTH_RETRY_DELAYS_MS.length;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setHealth({ kind: 'down', onlineStatus: 'offline' });
      return;
    }
    setHealth({ kind: 'checking', onlineStatus: 'reconnecting' });
    void refreshHealth();
  }, [clearHealthTimers, refreshHealth]);

  const applyAiStateChanges = useCallback(
    (stateChanged: readonly string[]) => {
      if (stateChanged.length === 0) {
        return;
      }
      const changed = new Set(stateChanged);
      if (changed.has('lending')) {
        void refreshCounters();
        setLendingMutationSeq((prev) => prev + 1);
      }
      if (changed.has('lending') || changed.has('desk')) {
        void refreshStudentState(activeStudentCodeRef.current || undefined);
      }
      if (changed.has('desk') || changed.has('rooms') || changed.has('buildings')) {
        setDeskMutationSeq((prev) => prev + 1);
      }
    },
    [refreshCounters, refreshStudentState],
  );

  const getAiAuthToken = useCallback((): string | null => {
    return staffSession?.expiresAt
      ? staffSession.token
      : (auth.token ?? staffSession?.token ?? null);
  }, [auth.token, staffSession]);

  return {
    theme,
    toggleTheme,
    activeTab,
    setActiveTab,
    health,
    retryHealth: triggerRetryHealth,
    apiClient,
    tickNowMs,
    studentCode,
    requireStudentCode,
    requireStudentIdentity,
    staffSession,
    loginStaff,
    logoutStaff,
    counters,
    countersLoading,
    lendingPolicy,
    refreshCounters,
    refreshLendingPolicy,
    activeDesk,
    setActiveDesk,
    lendingStatus,
    setLendingStatus,
    refreshStudentState,
    handleLeaveActiveDesk,
    isLeavingDesk,
    deskMutationSeq,
    lendingMutationSeq,
    applyAiStateChanges,
    getAiAuthToken,
    refreshAiAuthToken,
    preferredCounterId,
    setPreferredCounterId,
    jumpToLending,
    roomJumpTarget,
    jumpToDeskRoom,
    acknowledgeRoomJump,
    actionBanner,
    setActionBanner,
    handleApiError,
    rateLimitRemainingSeconds,
    isLendingSseSuperseded: lendingSse.isSuperseded,
    reconnectLendingSse: lendingSse.reconnect,
  };
}

export type WorkspaceController = ReturnType<typeof useWorkspaceController>;
