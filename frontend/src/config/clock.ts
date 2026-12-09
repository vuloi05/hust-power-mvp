import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';

export type NowMsProvider = () => number;

export const systemNowMs: NowMsProvider = () => Date.now();
export const ONE_MINUTE_MS = 60 * 1000;
export const FIVE_MINUTES_MS = 5 * 60 * 1000;
export const TEN_MINUTES_MS = 10 * 60 * 1000;

export interface ClockContextValue {
  readonly nowMs: NowMsProvider;
}

const ClockContext = createContext<ClockContextValue>({ nowMs: systemNowMs });

export interface ClockProviderProps {
  readonly nowMs?: NowMsProvider;
  readonly children: ReactNode;
}

export function ClockProvider({ nowMs = systemNowMs, children }: ClockProviderProps) {
  const value = useMemo<ClockContextValue>(() => ({ nowMs }), [nowMs]);
  return createElement(ClockContext.Provider, { value }, children);
}

export function useClock(): ClockContextValue {
  return useContext(ClockContext);
}

export function useVisibilityResync(onResync: () => void, enabled = true): void {
  const callbackRef = useRef(onResync);

  useEffect(() => {
    callbackRef.current = onResync;
  }, [onResync]);

  useEffect(() => {
    if (!enabled || typeof document === 'undefined') {
      return undefined;
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        callbackRef.current();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [enabled]);
}

export function getRemainingMs(targetIso: string, nowMsValue: number): number {
  const targetMs = Date.parse(targetIso);
  if (!Number.isFinite(targetMs)) {
    return 0;
  }
  return Math.max(0, targetMs - nowMsValue);
}

// Defensive client-side pre-expiry flag computed from server dueAt & injected clock (defaults to 5m).
export function isLoanExpiringSoon(
  loan: { readonly status: string; readonly dueAt: string },
  nowMsValue: number,
  thresholdMs = FIVE_MINUTES_MS,
): boolean {
  if (loan.status !== 'ACTIVE') {
    return false;
  }
  const dueMs = Date.parse(loan.dueAt);
  if (!Number.isFinite(dueMs)) {
    return false;
  }
  const remaining = dueMs - nowMsValue;
  return remaining > 0 && remaining <= thresholdMs;
}

export function isWithinExtensionWindow(
  loan: { readonly status: string; readonly dueAt: string },
  nowMsValue: number,
  extensionWindowMinutes = 5,
): boolean {
  if (loan.status !== 'ACTIVE') {
    return false;
  }
  const dueMs = Date.parse(loan.dueAt);
  if (!Number.isFinite(dueMs)) {
    return false;
  }
  const remaining = dueMs - nowMsValue;
  return remaining > 0 && remaining <= Math.max(1, extensionWindowMinutes) * ONE_MINUTE_MS;
}

export function isLoanOverdue(
  loan: { readonly status: string; readonly dueAt: string },
  nowMsValue: number,
): boolean {
  if (loan.status === 'OVERDUE') {
    return true;
  }
  if (loan.status !== 'ACTIVE') {
    return false;
  }
  const dueMs = Date.parse(loan.dueAt);
  return Number.isFinite(dueMs) && dueMs <= nowMsValue;
}

export function formatCountdownMmSs(remainingMs: number): string {
  if (!Number.isFinite(remainingMs)) {
    return '00:00';
  }
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function formatCountdownHhMmSs(remainingMs: number): string {
  if (!Number.isFinite(remainingMs)) {
    return '00:00:00';
  }
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}
