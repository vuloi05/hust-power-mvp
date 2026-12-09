import { useEffect, useRef, useState } from 'react';
import { isAbortError } from '../../api';
import type { LendingEventType, LendingSseEvent } from '../../api/types';
import { loadAppConfig } from '../../config/env';

const INITIAL_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;
const FALLBACK_POLL_INTERVAL_MS = 15_000;

const VALID_EVENT_TYPES = new Set<LendingEventType>([
  'HOLD_CREATED',
  'HOLD_CANCELLED',
  'HOLD_EXPIRED',
  'LOAN_CHECKED_OUT',
  'LOAN_EXTENDED',
  'LOAN_RETURNED',
  'LOAN_SWAPPED',
  'LOAN_OVERDUE',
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
}

export interface LendingSseSyncStatus {
  readonly isConnected: boolean;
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

  if (dataLines.length === 0) {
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
  } = options;

  const [rawConnected, setRawConnected] = useState<boolean>(false);

  const getAuthTokenRef = useRef(getAuthToken);
  const refreshAuthRef = useRef(refreshAuth);
  const getLanguageRef = useRef(getLanguage);
  const onEventRef = useRef(onEvent);
  const onResyncRef = useRef(onResync);
  const fetchImplRef = useRef(fetchImpl);

  useEffect(() => {
    getAuthTokenRef.current = getAuthToken;
    refreshAuthRef.current = refreshAuth;
    getLanguageRef.current = getLanguage;
    onEventRef.current = onEvent;
    onResyncRef.current = onResync;
    fetchImplRef.current = fetchImpl;
  }, [fetchImpl, getAuthToken, getLanguage, onEvent, onResync, refreshAuth]);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    const resolvedBase = (basePath ?? loadAppConfig().apiBasePath).replace(/\/$/, '');
    const eventsUrl = `${resolvedBase}/v1/me/lending/events`;
    const fetchFn =
      fetchImplRef.current ??
      ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args));

    let disposed = false;
    let activeAbort: AbortController | null = null;
    let reconnectTimerId: number | null = null;
    let fallbackPollTimerId: number | null = null;
    let retryAttempt = 0;
    let hasConnectedOnce = false;
    let lastEventId: string | undefined;
    let connectedNow = false;

    const clearReconnectTimer = () => {
      if (reconnectTimerId !== null && typeof window !== 'undefined') {
        window.clearTimeout(reconnectTimerId);
        reconnectTimerId = null;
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
      if (!disposed) {
        setRawConnected(false);
        startFallbackPolling();
      }
    };

    const scheduleReconnect = () => {
      if (disposed || typeof window === 'undefined') {
        return;
      }
      clearReconnectTimer();
      const delayMs = Math.min(
        MAX_BACKOFF_MS,
        INITIAL_BACKOFF_MS * Math.pow(2, retryAttempt),
      );
      retryAttempt = Math.min(retryAttempt + 1, 10);
      reconnectTimerId = window.setTimeout(() => {
        reconnectTimerId = null;
        if (!disposed) {
          void connect(false);
        }
      }, delayMs);
    };

    async function connect(retriedAuth: boolean, overrideToken?: string): Promise<void> {
      if (disposed) {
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
        if (disposed || controller.signal.aborted || isAbortError(error)) {
          return;
        }
        markDisconnected();
        scheduleReconnect();
        return;
      }

      if (disposed || controller.signal.aborted) {
        return;
      }

      if (response.status === 401 && !retriedAuth && refreshAuthRef.current) {
        let freshToken: string | null | undefined;
        try {
          freshToken = await refreshAuthRef.current();
        } catch {
          freshToken = null;
        }
        if (disposed || controller.signal.aborted) {
          return;
        }
        const normalizedToken = freshToken?.trim();
        if (normalizedToken) {
          await connect(true, normalizedToken);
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

      retryAttempt = 0;
      connectedNow = true;
      setRawConnected(true);
      stopFallbackPolling();
      if (hasConnectedOnce) {
        onResyncRef.current();
      }
      hasConnectedOnce = true;

      let buffer = '';
      const handleBlock = (block: ParsedSseBlock) => {
        if (block.id) {
          lastEventId = block.id;
        }
        if (block.event !== 'lending-updated' && block.event !== 'message') {
          return;
        }
        const payload = parseLendingSsePayload(block.data, block.id);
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
          while (!disposed && !controller.signal.aborted) {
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
          if (disposed || controller.signal.aborted || isAbortError(error)) {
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
          if (disposed || controller.signal.aborted || isAbortError(error)) {
            return;
          }
        }
      }

      if (!disposed && !controller.signal.aborted) {
        markDisconnected();
        scheduleReconnect();
      }
    }

    const handleVisibilityChange = () => {
      if (disposed || typeof document === 'undefined') {
        return;
      }
      if (document.hidden) {
        stopFallbackPolling();
        return;
      }
      onResyncRef.current();
      if (!connectedNow) {
        clearReconnectTimer();
        retryAttempt = 0;
        void connect(false);
      } else {
        stopFallbackPolling();
      }
    };

    const handleOnline = () => {
      if (disposed) {
        return;
      }
      onResyncRef.current();
      if (!connectedNow) {
        clearReconnectTimer();
        retryAttempt = 0;
        void connect(false);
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
      connectedNow = false;
      setRawConnected(false);
      activeAbort?.abort();
      clearReconnectTimer();
      stopFallbackPolling();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
      }
    };
  }, [basePath, enabled, sessionKey]);

  return { isConnected: enabled && rawConnected };
}
