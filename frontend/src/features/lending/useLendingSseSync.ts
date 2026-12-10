import { useCallback, useEffect, useRef, useState } from 'react';
import { isAbortError } from '../../api';
import type { LendingEventType, LendingSseEvent } from '../../api/types';
import { loadAppConfig } from '../../config/env';

const INITIAL_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;
const FALLBACK_POLL_INTERVAL_MS = 15_000;
const DEFAULT_MIN_HEALTHY_DURATION_MS = 10_000;
const MAX_RETRY_ATTEMPT = 10;

const VALID_EVENT_TYPES = new Set<LendingEventType>([
  'HOLD_CREATED',
  'HOLD_CANCELLED',
  'HOLD_EXPIRED',
  'LOAN_CHECKED_OUT',
  'LOAN_EXTENDED',
  'LOAN_RETURNED',
  'LOAN_SWAPPED',
  'LOAN_OVERDUE',
  'SUPERSEDED',
]);

export interface UseLendingSseSyncOptions {
  readonly enabled: boolean;
  readonly sessionKey: string;
  readonly getAuthToken: () => string | null;
  readonly refreshAuth?: () => Promise<string | null | undefined>;
  readonly getLanguage?: () => string;
  readonly onEvent: (event: LendingSseEvent) => void;
  readonly onResync: () => void;
  readonly fetchImpl?: typeof fetch;
  readonly basePath?: string;
  readonly nowMs?: () => number;
  readonly randomFn?: () => number;
  readonly minHealthyDurationMs?: number;
}

export interface LendingSseSyncStatus {
  readonly isConnected: boolean;
  readonly isSuperseded: boolean;
  readonly reconnect: () => void;
}

interface ParsedSseBlock {
  readonly id?: string;
  readonly event: string;
  readonly data: string;
}

function isSseContentType(contentType: string | null): boolean {
  if (!contentType) {
    return false;
  }
  const normalized = contentType.toLowerCase().split(';')[0]?.trim() ?? '';
  return normalized === 'text/event-stream';
}

function parseSseBlock(rawBlock: string): ParsedSseBlock | null {
  const lines = rawBlock.split('\n');
  let eventName = 'message';
  let eventId: string | undefined;
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(':')) {
      continue;
    }
    if (line.startsWith('id:')) {
      const value = line.slice(3).trim();
      if (value) {
        eventId = value;
      }
      continue;
    }
    if (line.startsWith('event:')) {
      eventName = line.slice(6).trim() || 'message';
      continue;
    }
    if (line.startsWith('data:')) {
      const value = line.slice(5);
      dataLines.push(value.startsWith(' ') ? value.slice(1) : value);
    }
  }

  if (dataLines.length === 0 && eventName !== 'superseded') {
    return null;
  }

  return {
    id: eventId,
    event: eventName,
    data: dataLines.join('\n'),
  };
}

function parseLendingSsePayload(
  rawData: string,
  eventId?: string,
): LendingSseEvent | null {
  if (!rawData) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawData);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return null;
  }
  const obj = parsed as Record<string, unknown>;
  if (
    typeof obj.eventType !== 'string' ||
    !VALID_EVENT_TYPES.has(obj.eventType as LendingEventType) ||
    typeof obj.studentCode !== 'string'
  ) {
    return null;
  }

  return {
    id: eventId,
    eventType: obj.eventType as LendingEventType,
    studentCode: obj.studentCode,
    holdId: typeof obj.holdId === 'number' ? obj.holdId : null,
    loanId: typeof obj.loanId === 'number' ? obj.loanId : null,
    counterCode: typeof obj.counterCode === 'string' ? obj.counterCode : null,
    batterySerial: typeof obj.batterySerial === 'string' ? obj.batterySerial : null,
    occurredAt: typeof obj.occurredAt === 'string' ? obj.occurredAt : '',
  };
}

export function useLendingSseSync(options: UseLendingSseSyncOptions): LendingSseSyncStatus {
  const {
    enabled,
    sessionKey,
    getAuthToken,
    refreshAuth,
    getLanguage,
    onEvent,
    onResync,
    fetchImpl,
    basePath,
    nowMs,
    randomFn,
    minHealthyDurationMs,
  } = options;

  const [rawConnected, setRawConnected] = useState<boolean>(false);
  const [rawSuperseded, setRawSuperseded] = useState<boolean>(false);

  const getAuthTokenRef = useRef(getAuthToken);
  const refreshAuthRef = useRef(refreshAuth);
  const getLanguageRef = useRef(getLanguage);
  const onEventRef = useRef(onEvent);
  const onResyncRef = useRef(onResync);
  const fetchImplRef = useRef(fetchImpl);
  const nowMsRef = useRef(nowMs);
  const randomFnRef = useRef(randomFn);
  const manualReconnectRef = useRef<() => void>(() => {});

  useEffect(() => {
    getAuthTokenRef.current = getAuthToken;
    refreshAuthRef.current = refreshAuth;
    getLanguageRef.current = getLanguage;
    onEventRef.current = onEvent;
    onResyncRef.current = onResync;
    fetchImplRef.current = fetchImpl;
    nowMsRef.current = nowMs;
    randomFnRef.current = randomFn;
  }, [fetchImpl, getAuthToken, getLanguage, nowMs, onEvent, onResync, randomFn, refreshAuth]);

  const reconnect = useCallback(() => {
    manualReconnectRef.current();
  }, []);

  useEffect(() => {
    if (!enabled) {
      manualReconnectRef.current = () => {};
      return undefined;
    }

    const resolvedBase = (basePath ?? loadAppConfig().apiBasePath).replace(/\/$/, '');
    const eventsUrl = `${resolvedBase}/v1/me/lending/events`;
    const fetchFn =
      fetchImplRef.current ??
      ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args));
    const resolvedMinHealthyMs = Math.max(
      0,
      minHealthyDurationMs ?? DEFAULT_MIN_HEALTHY_DURATION_MS,
    );

    const getNowMs = () => (nowMsRef.current ? nowMsRef.current() : Date.now());
    const getUnitRandom = () => {
      const raw = randomFnRef.current ? randomFnRef.current() : Math.random();
      if (!Number.isFinite(raw)) {
        return 0.5;
      }
      return Math.min(1, Math.max(0, raw));
    };

    let disposed = false;
    let activeAbort: AbortController | null = null;
    let reconnectTimerId: number | null = null;
    let healthyTimerId: number | null = null;
    let fallbackPollTimerId: number | null = null;
    let retryAttempt = 0;
    let hasConnectedOnce = false;
    let lastEventId: string | undefined;
    let connectedNow = false;
    let superseded = false;
    let wasHidden = typeof document !== 'undefined' ? document.hidden : false;
    let connectedAtMs: number | null = null;

    const clearReconnectTimer = () => {
      if (reconnectTimerId !== null && typeof window !== 'undefined') {
        window.clearTimeout(reconnectTimerId);
        reconnectTimerId = null;
      }
    };

    const clearHealthyTimer = () => {
      if (healthyTimerId !== null && typeof window !== 'undefined') {
        window.clearTimeout(healthyTimerId);
        healthyTimerId = null;
      }
    };

    const stopFallbackPolling = () => {
      if (fallbackPollTimerId !== null && typeof window !== 'undefined') {
        window.clearInterval(fallbackPollTimerId);
        fallbackPollTimerId = null;
      }
    };

    const startFallbackPolling = () => {
      if (
        disposed ||
        fallbackPollTimerId !== null ||
        typeof window === 'undefined' ||
        (typeof document !== 'undefined' && document.hidden)
      ) {
        return;
      }
      fallbackPollTimerId = window.setInterval(() => {
        if (!disposed && (typeof document === 'undefined' || !document.hidden)) {
          onResyncRef.current();
        }
      }, FALLBACK_POLL_INTERVAL_MS);
    };

    const markDisconnected = () => {
      connectedNow = false;
      clearHealthyTimer();
      connectedAtMs = null;
      if (!disposed) {
        setRawConnected(false);
        startFallbackPolling();
      }
    };

    const markSuperseded = () => {
      superseded = true;
      connectedNow = false;
      connectedAtMs = null;
      clearHealthyTimer();
      clearReconnectTimer();
      if (!disposed) {
        setRawConnected(false);
        setRawSuperseded(true);
        startFallbackPolling();
      }
    };

    const scheduleReconnect = () => {
      if (disposed || superseded || typeof window === 'undefined') {
        return;
      }
      clearReconnectTimer();
      const baseDelayMs = Math.min(
        MAX_BACKOFF_MS,
        INITIAL_BACKOFF_MS * Math.pow(2, retryAttempt),
      );
      // Equal jitter spreads simultaneous reconnects while capping each step at baseDelayMs.
      const jitterFactor = 0.5 + 0.5 * getUnitRandom();
      const delayMs = Math.max(
        1,
        Math.min(MAX_BACKOFF_MS, Math.round(baseDelayMs * jitterFactor)),
      );
      retryAttempt = Math.min(retryAttempt + 1, MAX_RETRY_ATTEMPT);
      reconnectTimerId = window.setTimeout(() => {
        reconnectTimerId = null;
        if (!disposed && !superseded) {
          void connect(false);
        }
      }, delayMs);
    };

    async function connect(
      retriedAuth: boolean,
      overrideToken?: string,
      suppressOpenResync = false,
    ): Promise<void> {
      if (disposed || superseded) {
        return;
      }
      activeAbort?.abort();
      const controller = new AbortController();
      activeAbort = controller;

      const headers = new Headers();
      headers.set('Accept', 'text/event-stream');
      if (getLanguageRef.current) {
        headers.set('Accept-Language', getLanguageRef.current());
      }
      const token = overrideToken ?? getAuthTokenRef.current();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      if (lastEventId) {
        headers.set('Last-Event-ID', lastEventId);
      }

      let response: Response;
      try {
        response = await fetchFn(eventsUrl, {
          method: 'GET',
          headers,
          credentials: 'include',
          cache: 'no-store',
          signal: controller.signal,
        });
      } catch (error) {
        if (disposed || superseded || controller.signal.aborted || isAbortError(error)) {
          return;
        }
        markDisconnected();
        scheduleReconnect();
        return;
      }

      if (disposed || superseded || controller.signal.aborted) {
        return;
      }

      if (response.status === 401 && !retriedAuth && refreshAuthRef.current) {
        let freshToken: string | null | undefined;
        try {
          freshToken = await refreshAuthRef.current();
        } catch {
          freshToken = null;
        }
        if (disposed || superseded || controller.signal.aborted) {
          return;
        }
        const normalizedToken = freshToken?.trim();
        if (normalizedToken) {
          await connect(true, normalizedToken, suppressOpenResync);
          return;
        }
        markDisconnected();
        return;
      }

      if (response.status === 401 || response.status === 403) {
        markDisconnected();
        return;
      }

      if (!response.ok || !isSseContentType(response.headers.get('content-type'))) {
        markDisconnected();
        scheduleReconnect();
        return;
      }

      connectedNow = true;
      superseded = false;
      connectedAtMs = getNowMs();
      setRawConnected(true);
      setRawSuperseded(false);
      stopFallbackPolling();
      clearHealthyTimer();
      // Reset backoff only after the stream survives the healthy threshold so rapid drops escalate.
      if (typeof window !== 'undefined') {
        healthyTimerId = window.setTimeout(() => {
          healthyTimerId = null;
          if (!disposed && connectedNow && !superseded) {
            retryAttempt = 0;
          }
        }, resolvedMinHealthyMs);
      }
      if (hasConnectedOnce && !suppressOpenResync) {
        onResyncRef.current();
      }
      hasConnectedOnce = true;

      let buffer = '';
      const handleBlock = (block: ParsedSseBlock) => {
        if (block.id) {
          lastEventId = block.id;
        }
        const payload = parseLendingSsePayload(block.data, block.id);
        if (block.event === 'superseded' || payload?.eventType === 'SUPERSEDED') {
          markSuperseded();
          controller.abort();
          return;
        }
        if (block.event !== 'lending-updated' && block.event !== 'message') {
          return;
        }
        if (payload) {
          onEventRef.current(payload);
        }
      };

      const processBuffer = (flushAll: boolean) => {
        buffer = buffer.replace(/\r\n/g, '\n');
        let boundary = buffer.indexOf('\n\n');
        while (boundary !== -1) {
          const rawBlock = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const parsed = parseSseBlock(rawBlock);
          if (parsed) {
            handleBlock(parsed);
            if (superseded) {
              return;
            }
          }
          boundary = buffer.indexOf('\n\n');
        }
        if (flushAll && buffer.trim().length > 0) {
          const parsed = parseSseBlock(buffer);
          buffer = '';
          if (parsed) {
            handleBlock(parsed);
          }
        }
      };

      if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        try {
          while (!disposed && !superseded && !controller.signal.aborted) {
            const { done, value } = await reader.read();
            if (done) {
              buffer += decoder.decode();
              processBuffer(true);
              break;
            }
            buffer += decoder.decode(value, { stream: true });
            processBuffer(false);
          }
        } catch (error) {
          if (disposed || superseded || controller.signal.aborted || isAbortError(error)) {
            return;
          }
        } finally {
          try {
            reader.releaseLock();
          } catch {
            // Ignore already-released reader locks on stream teardown.
          }
        }
      } else {
        try {
          buffer = await response.text();
          processBuffer(true);
        } catch (error) {
          if (disposed || superseded || controller.signal.aborted || isAbortError(error)) {
            return;
          }
        }
      }

      if (!disposed && !superseded && !controller.signal.aborted) {
        if (connectedAtMs !== null && getNowMs() - connectedAtMs >= resolvedMinHealthyMs) {
          retryAttempt = 0;
        }
        markDisconnected();
        scheduleReconnect();
      }
    }

    manualReconnectRef.current = () => {
      if (disposed) {
        return;
      }
      superseded = false;
      wasHidden = typeof document !== 'undefined' ? document.hidden : false;
      setRawSuperseded(false);
      clearHealthyTimer();
      clearReconnectTimer();
      retryAttempt = 0;
      void connect(false);
    };

    const handleVisibilityChange = () => {
      if (disposed || typeof document === 'undefined') {
        return;
      }
      if (document.hidden) {
        wasHidden = true;
        stopFallbackPolling();
        return;
      }
      const cameFromHidden = wasHidden;
      wasHidden = false;
      if (!connectedNow) {
        // Require a genuine hidden -> visible transition before clearing superseded state.
        if (superseded && !cameFromHidden) {
          return;
        }
        superseded = false;
        setRawSuperseded(false);
        clearReconnectTimer();
        retryAttempt = 0;
        onResyncRef.current();
        void connect(false, undefined, true);
      } else {
        onResyncRef.current();
        stopFallbackPolling();
      }
    };

    const handleOnline = () => {
      if (disposed) {
        return;
      }
      onResyncRef.current();
      if (!connectedNow && !superseded) {
        clearReconnectTimer();
        retryAttempt = 0;
        void connect(false, undefined, true);
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
    }

    void connect(false);

    return () => {
      disposed = true;
      superseded = false;
      connectedNow = false;
      connectedAtMs = null;
      manualReconnectRef.current = () => {};
      setRawConnected(false);
      setRawSuperseded(false);
      activeAbort?.abort();
      clearHealthyTimer();
      clearReconnectTimer();
      stopFallbackPolling();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
      }
    };
  }, [basePath, enabled, minHealthyDurationMs, sessionKey]);

  return {
    isConnected: enabled && rawConnected,
    isSuperseded: enabled && rawSuperseded,
    reconnect,
  };
}
