import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createApiClient,
  createStudentSession,
  getActiveDesk,
  getCounters,
  getHealth,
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
  LendingStatusResponse,
} from '../../api/types';
import { useClock, type NowMsProvider } from '../../config/clock';
import { translateProblemError, useI18n, type ThemeMode } from '../../i18n';
import { useLocation, useNavigate } from '../../router';
import { useAuth } from '../auth';
import type { ActionBanner, HealthState, StaffSession, WorkspaceTab } from './types';
import { useTickNow } from './useTickNow';

const THEME_STORAGE_KEY = 'powerlink.theme';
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
  readonly setStudentToken: (token: string | null) => void;
  readonly setRefreshAuth: (handler: () => Promise<string | null>) => void;
  readonly setOnUnauthorized: (handler: (path: string) => void) => void;
}

function createWorkspaceApiBridge(nowMs: NowMsProvider): WorkspaceApiBridge {
  let currentLanguage = 'vi';
  let currentAuthToken: string | null = null;
  let currentStaffToken: string | null = null;
  let currentStudentToken: string | null = null;
  let refreshAuthHandler: (() => Promise<string | null>) | undefined;
  let unauthorizedHandler: ((path: string) => void) | undefined;

  const client = createApiClient({
    getLanguage: () => currentLanguage,
    getAuthToken: () => currentAuthToken,
    getStaffToken: () => currentStaffToken,
    getStudentToken: () => currentStudentToken,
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
    setStudentToken(token: string | null) {
      currentStudentToken = token;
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
  const [health, setHealth] = useState<HealthState>({ kind: 'checking' });

  // Security rule: studentToken and staffSession live strictly in React state memory.
  const [studentCode, setStudentCode] = useState<string>('');
  const [studentToken, setStudentToken] = useState<string | null>(null);
  const [studentSessionActive, setStudentSessionActive] = useState<boolean>(false);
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
  const [studentFocusTick, setStudentFocusTick] = useState<number>(0);
  const [deskMutationSeq, setDeskMutationSeq] = useState<number>(0);
  const [lendingMutationSeq, setLendingMutationSeq] = useState<number>(0);

  const tRef = useRef(t);
  const studentAbortRef = useRef<AbortController | null>(null);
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
    apiBridge.setLanguage(language);
  }, [apiBridge, language, t]);

  useEffect(() => {
    apiBridge.setAuthToken(auth.token);
  }, [apiBridge, auth.token]);

  useEffect(() => {
    apiBridge.setRefreshAuth(async () => {
      if (!auth.isProvided) {
        return null;
      }
      const nextToken = await auth.refreshSession();
      if (nextToken) {
        apiBridge.setAuthToken(nextToken);
        apiBridge.setStaffToken(nextToken);
        apiBridge.setStudentToken(nextToken);
      }
      return nextToken;
    });
    apiBridge.setOnUnauthorized(() => {
      if (auth.isProvided) {
        auth.notifyUnauthorized();
      }
    });
  }, [apiBridge, auth]);

  useEffect(() => {
    apiBridge.setStaffToken(staffSession?.token ?? auth.token ?? null);
  }, [apiBridge, auth.token, staffSession]);

  useEffect(() => {
    apiBridge.setStudentToken(studentToken);
  }, [apiBridge, studentToken]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
  }, [theme]);

  const hasLiveCountdown =
    (activeDesk !== null && activeDesk.status === 'ACTIVE') ||
    lendingStatus.activeHold !== null ||
    lendingStatus.activeLoan !== null ||
    rateLimitUntilMs !== null;

  const tickNowMs = useTickNow(hasLiveCountdown);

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
      studentAbortRef.current?.abort();
      studentRefreshAbortRef.current?.abort();
      leaveDeskAbortRef.current?.abort();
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
          } else if (scope === 'student' && !auth.isProvided) {
            apiBridge.setStudentToken(null);
            setStudentToken(null);
            setStudentSessionActive(false);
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
    [apiBridge, auth.isProvided, nowMs],
  );

  const refreshHealth = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const data = await getHealth(apiClient, signal);
        if (data.status === 'UP' && data.database?.status === 'UP') {
          setHealth({ kind: 'up', data });
        } else {
          setHealth({ kind: 'down' });
        }
      } catch (error) {
        if (isAbortError(error)) {
          return;
        }
        const httpStatus = error instanceof ApiError && error.status > 0 ? error.status : undefined;
        setHealth({ kind: 'down', httpStatus });
      }
    },
    [apiClient],
  );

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
      } else if (
        !useCookiePrincipal &&
        !isAbortError(deskResult.reason) &&
        deskResult.reason instanceof ApiError &&
        deskResult.reason.status === 401
      ) {
        apiBridge.setStudentToken(null);
        setStudentToken(null);
        setStudentSessionActive(false);
        try {
          const retryDesk = await getActiveDesk(effectiveCode, apiClient, effectiveSignal);
          if (!isStale()) {
            setActiveDesk(retryDesk);
          }
        } catch {
          // Preserve current state if retry also fails.
        }
      }

      if (isStale()) {
        return;
      }

      if (lendingResult.status === 'fulfilled') {
        if (!isStale()) {
          setLendingStatus(lendingResult.value);
        }
      } else if (
        !useCookiePrincipal &&
        !isAbortError(lendingResult.reason) &&
        lendingResult.reason instanceof ApiError &&
        lendingResult.reason.status === 401
      ) {
        apiBridge.setStudentToken(null);
        setStudentToken(null);
        setStudentSessionActive(false);
        try {
          const retryLending = await getLendingStatus(effectiveCode, apiClient, effectiveSignal);
          if (!isStale()) {
            setLendingStatus(retryLending);
          }
        } catch {
          // Preserve current state if retry also fails.
        }
      }
    },
    [apiBridge, apiClient, auth.isProvided, auth.status],
  );

  // Sync workspace state with AuthContext when mounted inside AuthProvider.
  useEffect(() => {
    if (!auth.isProvided || auth.status === 'loading') {
      return undefined;
    }

    const controller = new AbortController();

    async function syncAuthState() {
      await Promise.resolve();
      if (controller.signal.aborted) {
        return;
      }

      if (auth.status === 'unauthenticated' || !auth.user) {
        studentGenRef.current += 1;
        activeStudentCodeRef.current = '';
        setStudentCode('');
        setStudentToken(null);
        setStudentSessionActive(false);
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
        setStudentToken(auth.token);
        setStudentSessionActive(true);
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
      setStudentToken(null);
      setStudentSessionActive(false);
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
      const [healthRes, countersRes] = await Promise.allSettled([
        getHealth(apiClient, controller.signal),
        getCounters(undefined, apiClient, controller.signal),
      ]);

      if (controller.signal.aborted) {
        return;
      }

      if (healthRes.status === 'fulfilled') {
        const data = healthRes.value;
        if (data.status === 'UP' && data.database?.status === 'UP') {
          setHealth({ kind: 'up', data });
        } else {
          setHealth({ kind: 'down' });
        }
      } else if (!isAbortError(healthRes.reason)) {
        const httpStatus =
          healthRes.reason instanceof ApiError && healthRes.reason.status > 0
            ? healthRes.reason.status
            : undefined;
        setHealth({ kind: 'down', httpStatus });
      }

      if (countersRes.status === 'fulfilled') {
        setCounters(countersRes.value);
      }
    }

    void probeInitialStartup();
    return () => controller.abort();
  }, [apiClient]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'light' ? 'dark' : 'light';
      writeStoredTheme(next);
      return next;
    });
  }, []);

  const connectStudent = useCallback(
    async (rawCode: string): Promise<boolean> => {
      const trimmed = rawCode.trim();
      if (!isValidStudentCode(trimmed)) {
        setActionBanner({
          kind: 'error',
          message: tRef.current.student.invalidCodeError,
          code: 'VALIDATION_ERROR',
        });
        return false;
      }

      studentAbortRef.current?.abort();
      const controller = new AbortController();
      studentAbortRef.current = controller;
      const gen = ++studentGenRef.current;

      let issuedToken: string | null = null;
      let sessionActive = false;
      try {
        const session = await createStudentSession(trimmed, apiClient, controller.signal);
        if (controller.signal.aborted || gen !== studentGenRef.current) {
          return false;
        }
        issuedToken = session.token;
        sessionActive = true;
      } catch (error) {
        if (isAbortError(error) || controller.signal.aborted || gen !== studentGenRef.current) {
          return false;
        }
        if (
          error instanceof ApiError &&
          (error.code === 'RATE_LIMIT_EXCEEDED' ||
            error.status === 429 ||
            error.status === 400 ||
            error.status === 401 ||
            error.status === 403)
        ) {
          handleApiError(error, 'student');
          return false;
        }
        issuedToken = null;
        sessionActive = false;
      }

      if (controller.signal.aborted || gen !== studentGenRef.current) {
        return false;
      }
      studentRefreshAbortRef.current?.abort();
      const isSwitchingStudent = activeStudentCodeRef.current !== trimmed;
      activeStudentCodeRef.current = trimmed;
      setStudentCode(trimmed);
      apiBridge.setStudentToken(issuedToken);
      setStudentToken(issuedToken);
      setStudentSessionActive(sessionActive);
      if (isSwitchingStudent) {
        setActiveDesk(null);
        setLendingStatus(EMPTY_LENDING_STATUS);
      }
      setActionBanner(null);

      await refreshStudentState(trimmed, controller.signal, gen);
      return !controller.signal.aborted && gen === studentGenRef.current;
    },
    [apiBridge, apiClient, handleApiError, refreshStudentState],
  );

  const disconnectStudent = useCallback(() => {
    studentGenRef.current += 1;
    activeStudentCodeRef.current = '';
    studentAbortRef.current?.abort();
    studentAbortRef.current = null;
    studentRefreshAbortRef.current?.abort();
    studentRefreshAbortRef.current = null;
    apiBridge.setStudentToken(null);
    setStudentCode('');
    setStudentToken(null);
    setStudentSessionActive(false);
    setActiveDesk(null);
    setLendingStatus(EMPTY_LENDING_STATUS);
    setActionBanner(null);
  }, [apiBridge]);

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
    setStudentFocusTick((prev) => prev + 1);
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
    setStudentFocusTick((prev) => prev + 1);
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
    setHealth({ kind: 'checking' });
    void refreshHealth();
  }, [refreshHealth]);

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
    return staffSession?.token ?? auth.token ?? studentToken ?? null;
  }, [auth.token, staffSession?.token, studentToken]);

  const refreshAiAuthToken = useCallback(async (): Promise<string | null> => {
    if (!auth.isProvided) {
      return null;
    }
    const nextToken = await auth.refreshSession();
    if (nextToken) {
      apiBridge.setAuthToken(nextToken);
      apiBridge.setStaffToken(nextToken);
      apiBridge.setStudentToken(nextToken);
    }
    return nextToken;
  }, [apiBridge, auth]);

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
    studentSessionActive,
    studentFocusTick,
    connectStudent,
    disconnectStudent,
    requireStudentCode,
    requireStudentIdentity,
    staffSession,
    loginStaff,
    logoutStaff,
    counters,
    countersLoading,
    refreshCounters,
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
  };
}

export type WorkspaceController = ReturnType<typeof useWorkspaceController>;
