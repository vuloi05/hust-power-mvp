import { useEffect, useRef, useState } from 'react';
import { getRoomVisionEventsUrl } from '../../api/endpoints';
import type { CameraStatusUpdateEvent, VisionDeskUpdateEvent } from '../../api/types';

export const VISION_POLL_FALLBACK_INTERVAL_MS = 10_000;
const INITIAL_RECONNECT_BACKOFF_MS = 1_000;
const MAX_RECONNECT_BACKOFF_MS = 30_000;
const MAX_RETRY_ATTEMPT = 6;

export type RoomVisionSseMode = 'idle' | 'connecting' | 'connected' | 'fallback-polling';

export interface EventSourceLike {
  readonly readyState?: number;
  onopen: ((event: Event) => void) | null;
  onerror: ((event: Event) => void) | null;
  addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
  removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
  close: () => void;
}

export type EventSourceFactory = (url: string, init: EventSourceInit) => EventSourceLike;

export interface UseRoomVisionSseOptions {
  readonly roomCode: string | null | undefined;
  readonly enabled: boolean;
  readonly basePath?: string;
  readonly onVisionDeskUpdate: (event: VisionDeskUpdateEvent) => void;
  readonly onCameraStatusUpdate: (event: CameraStatusUpdateEvent) => void;
  readonly onPollFallback: () => void;
  readonly onOpen?: () => void;
  readonly eventSourceFactory?: EventSourceFactory;
  readonly randomFn?: () => number;
}

export interface RoomVisionSseStatus {
  readonly mode: RoomVisionSseMode;
  readonly isConnected: boolean;
  readonly isPollingFallback: boolean;
}

function parseJsonPayload<T>(raw: string): T | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === 'object' && parsed !== null ? (parsed as T) : null;
  } catch {
    return null;
  }
}

export function useRoomVisionSse(options: UseRoomVisionSseOptions): RoomVisionSseStatus {
  const {
    roomCode,
    enabled,
    basePath,
    onVisionDeskUpdate,
    onCameraStatusUpdate,
    onPollFallback,
    onOpen,
    eventSourceFactory,
    randomFn,
  } = options;

  const normalizedRoom = roomCode?.trim() ?? '';
  const sessionKey = enabled && normalizedRoom ? `${normalizedRoom}|${basePath ?? ''}` : '';
  const [sseState, setSseState] = useState<{
    readonly key: string;
    readonly mode: RoomVisionSseMode;
  }>({ key: '', mode: 'idle' });

  const onVisionDeskUpdateRef = useRef(onVisionDeskUpdate);
  const onCameraStatusUpdateRef = useRef(onCameraStatusUpdate);
  const onPollFallbackRef = useRef(onPollFallback);
  const onOpenRef = useRef(onOpen);
  const eventSourceFactoryRef = useRef(eventSourceFactory);
  const randomFnRef = useRef(randomFn);

  useEffect(() => {
    onVisionDeskUpdateRef.current = onVisionDeskUpdate;
    onCameraStatusUpdateRef.current = onCameraStatusUpdate;
    onPollFallbackRef.current = onPollFallback;
    onOpenRef.current = onOpen;
    eventSourceFactoryRef.current = eventSourceFactory;
    randomFnRef.current = randomFn;
  }, [
    eventSourceFactory,
    onCameraStatusUpdate,
    onOpen,
    onPollFallback,
    onVisionDeskUpdate,
    randomFn,
  ]);

  useEffect(() => {
    if (!sessionKey) {
      return undefined;
    }

    const factory: EventSourceFactory | null =
      eventSourceFactoryRef.current ??
      (typeof globalThis.EventSource === 'function'
        ? (url, init) => new globalThis.EventSource(url, init)
        : null);

    let disposed = false;
    let activeSource: EventSourceLike | null = null;
    let reconnectTimerId: number | null = null;
    let pollTimerId: number | null = null;
    let retryAttempt = 0;
    let hasDisconnected = false;

    const updateMode = (nextMode: RoomVisionSseMode) => {
      if (!disposed) {
        setSseState({ key: sessionKey, mode: nextMode });
      }
    };

    const clearReconnectTimer = () => {
      if (reconnectTimerId !== null && typeof window !== 'undefined') {
        window.clearTimeout(reconnectTimerId);
        reconnectTimerId = null;
      }
    };

    const stopFallbackPolling = () => {
      if (pollTimerId !== null && typeof window !== 'undefined') {
        window.clearInterval(pollTimerId);
        pollTimerId = null;
      }
    };

    const startFallbackPolling = () => {
      if (disposed || pollTimerId !== null || typeof window === 'undefined') {
        return;
      }
      pollTimerId = window.setInterval(() => {
        if (!disposed && (typeof document === 'undefined' || !document.hidden)) {
          onPollFallbackRef.current();
        }
      }, VISION_POLL_FALLBACK_INTERVAL_MS);
    };

    const closeActiveSource = () => {
      if (!activeSource) {
        return;
      }
      activeSource.onopen = null;
      activeSource.onerror = null;
      activeSource.close();
      activeSource = null;
    };

    const scheduleReconnect = () => {
      if (disposed || !factory || typeof window === 'undefined') {
        return;
      }
      clearReconnectTimer();
      const baseDelayMs = Math.min(
        MAX_RECONNECT_BACKOFF_MS,
        INITIAL_RECONNECT_BACKOFF_MS * Math.pow(2, retryAttempt),
      );
      const rawRand = randomFnRef.current ? randomFnRef.current() : Math.random();
      const safeRand = Number.isFinite(rawRand) ? Math.min(1, Math.max(0, rawRand)) : 0.5;
      const delayMs = Math.max(1, Math.round(baseDelayMs * (0.5 + 0.5 * safeRand)));
      retryAttempt = Math.min(retryAttempt + 1, MAX_RETRY_ATTEMPT);

      reconnectTimerId = window.setTimeout(() => {
        reconnectTimerId = null;
        if (!disposed) {
          connect();
        }
      }, delayMs);
    };

    const connect = (fromEffect = false) => {
      if (disposed) {
        return;
      }
      closeActiveSource();

      if (!factory) {
        startFallbackPolling();
        if (fromEffect) {
          queueMicrotask(() => updateMode('fallback-polling'));
        } else {
          updateMode('fallback-polling');
        }
        return;
      }

      if (!fromEffect) {
        updateMode('connecting');
      }
      const eventsUrl = getRoomVisionEventsUrl(normalizedRoom, basePath);
      const source = factory(eventsUrl, { withCredentials: true });
      activeSource = source;

      const handleVisionDeskUpdate: EventListener = (evt) => {
        if (disposed) {
          return;
        }
        const rawData = (evt as MessageEvent<string>).data;
        const payload = parseJsonPayload<VisionDeskUpdateEvent>(rawData);
        if (payload) {
          onVisionDeskUpdateRef.current(payload);
        }
      };

      const handleCameraStatusUpdate: EventListener = (evt) => {
        if (disposed) {
          return;
        }
        const rawData = (evt as MessageEvent<string>).data;
        const payload = parseJsonPayload<CameraStatusUpdateEvent>(rawData);
        if (payload) {
          onCameraStatusUpdateRef.current(payload);
        }
      };

      source.addEventListener('vision-desk-update', handleVisionDeskUpdate);
      source.addEventListener('camera-status-update', handleCameraStatusUpdate);

      source.onopen = () => {
        if (disposed) {
          return;
        }
        const shouldReconcileAfterDisconnect = hasDisconnected;
        hasDisconnected = false;
        retryAttempt = 0;
        clearReconnectTimer();
        stopFallbackPolling();
        updateMode('connected');
        if (shouldReconcileAfterDisconnect) {
          onPollFallbackRef.current();
        } else {
          onOpenRef.current?.();
        }
      };

      source.onerror = () => {
        if (disposed) {
          return;
        }
        hasDisconnected = true;
        source.removeEventListener('vision-desk-update', handleVisionDeskUpdate);
        source.removeEventListener('camera-status-update', handleCameraStatusUpdate);
        closeActiveSource();
        updateMode('fallback-polling');
        startFallbackPolling();
        scheduleReconnect();
      };
    };

    const handleOnline = () => {
      if (disposed) {
        return;
      }
      onPollFallbackRef.current();
      if (!activeSource) {
        clearReconnectTimer();
        retryAttempt = 0;
        connect(false);
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
    }

    connect(true);

    return () => {
      disposed = true;
      clearReconnectTimer();
      stopFallbackPolling();
      closeActiveSource();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
      }
    };
  }, [basePath, normalizedRoom, sessionKey]);

  const effectiveMode: RoomVisionSseMode = !sessionKey
    ? 'idle'
    : sseState.key === sessionKey
      ? sseState.mode
      : 'connecting';

  return {
    mode: effectiveMode,
    isConnected: Boolean(sessionKey) && effectiveMode === 'connected',
    isPollingFallback: Boolean(sessionKey) && effectiveMode === 'fallback-polling',
  };
}
