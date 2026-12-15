import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';

export const DEFAULT_DRIFT_THRESHOLD_SEC = 0.5;
const CLOCK_SYNC_CHECK_INTERVAL_MS = 1_000;

export interface ComputeExpectedLoopSecInput {
  readonly clientNowMs: number;
  readonly clockOffsetMs: number;
  readonly loopEpochMs: number;
  readonly loopDurationMs: number;
}

export function computeClockOffsetMs(
  serverNowIso: string | null | undefined,
  clientNowMs: number,
): number {
  if (!serverNowIso) {
    return 0;
  }
  const parsedServerMs = Date.parse(serverNowIso);
  if (!Number.isFinite(parsedServerMs) || !Number.isFinite(clientNowMs)) {
    return 0;
  }
  return parsedServerMs - clientNowMs;
}

export function computeExpectedLoopSec(
  input: ComputeExpectedLoopSecInput,
): number | null {
  const { clientNowMs, clockOffsetMs, loopEpochMs, loopDurationMs } = input;
  if (
    !Number.isFinite(clientNowMs) ||
    !Number.isFinite(clockOffsetMs) ||
    !Number.isFinite(loopEpochMs) ||
    !Number.isFinite(loopDurationMs) ||
    loopDurationMs <= 0
  ) {
    return null;
  }
  const serverAdjustedMs = clientNowMs + clockOffsetMs;
  const elapsedMs = serverAdjustedMs - loopEpochMs;
  const modMs = ((elapsedMs % loopDurationMs) + loopDurationMs) % loopDurationMs;
  return modMs / 1000;
}

export function computeLoopDriftSec(
  currentTimeSec: number,
  expectedSec: number,
  loopDurationSec: number,
): number {
  if (!Number.isFinite(currentTimeSec) || !Number.isFinite(expectedSec)) {
    return Number.POSITIVE_INFINITY;
  }
  const rawDiff = Math.abs(currentTimeSec - expectedSec);
  if (!Number.isFinite(loopDurationSec) || loopDurationSec <= 0) {
    return rawDiff;
  }
  return Math.min(rawDiff, Math.abs(loopDurationSec - rawDiff));
}

export interface UseServerLoopClockSyncOptions {
  readonly videoRef: RefObject<HTMLVideoElement | null>;
  readonly serverNowIso: string | null | undefined;
  readonly loopEpochAtIso: string | null | undefined;
  readonly loopDurationMs: number | null | undefined;
  readonly enabled: boolean;
  readonly nowMs?: () => number;
  readonly driftThresholdSec?: number;
  readonly onSync?: (expectedSec: number, driftSec: number, sought: boolean) => void;
}

export interface ServerLoopClockSyncResult {
  readonly clockOffsetMs: number;
  readonly expectedSec: number | null;
  readonly driftSec: number | null;
  readonly resyncNow: (forceSeek?: boolean) => void;
}

export function useServerLoopClockSync(
  options: UseServerLoopClockSyncOptions,
): ServerLoopClockSyncResult {
  const {
    videoRef,
    serverNowIso,
    loopEpochAtIso,
    loopDurationMs,
    enabled,
    nowMs = () => Date.now(),
    driftThresholdSec = DEFAULT_DRIFT_THRESHOLD_SEC,
    onSync,
  } = options;

  const nowMsRef = useRef(nowMs);
  const onSyncRef = useRef(onSync);
  const hasInitialSeekRef = useRef(false);
  const offsetAnchorRef = useRef<{ readonly key: string; readonly offsetMs: number }>({
    key: '',
    offsetMs: 0,
  });

  useEffect(() => {
    nowMsRef.current = nowMs;
    onSyncRef.current = onSync;
  }, [nowMs, onSync]);

  const loopEpochMs = useMemo(() => {
    if (!loopEpochAtIso) {
      return Number.NaN;
    }
    return Date.parse(loopEpochAtIso);
  }, [loopEpochAtIso]);

  const [syncState, setSyncState] = useState<{
    readonly clockOffsetMs: number;
    readonly expectedSec: number | null;
    readonly driftSec: number | null;
  }>({ clockOffsetMs: 0, expectedSec: null, driftSec: null });

  const resolveClockOffsetMs = useCallback((): number => {
    const key = serverNowIso ?? '';
    if (offsetAnchorRef.current.key === key) {
      return offsetAnchorRef.current.offsetMs;
    }
    const nextOffset = computeClockOffsetMs(serverNowIso, nowMsRef.current());
    offsetAnchorRef.current = { key, offsetMs: nextOffset };
    return nextOffset;
  }, [serverNowIso]);

  const syncVideoWithClock = useCallback(
    (forceSeek: boolean, deferStateUpdate: boolean, isCancelled?: () => boolean) => {
      if (
        !enabled ||
        typeof loopDurationMs !== 'number' ||
        !Number.isFinite(loopDurationMs) ||
        loopDurationMs <= 0 ||
        !Number.isFinite(loopEpochMs)
      ) {
        return;
      }

      const clockOffsetMs = resolveClockOffsetMs();
      const expected = computeExpectedLoopSec({
        clientNowMs: nowMsRef.current(),
        clockOffsetMs,
        loopEpochMs,
        loopDurationMs,
      });
      if (expected === null) {
        return;
      }

      const video = videoRef.current;
      const loopDurationSec = loopDurationMs / 1000;
      const currentTime = video && Number.isFinite(video.currentTime) ? video.currentTime : 0;
      const drift = computeLoopDriftSec(currentTime, expected, loopDurationSec);

      let sought = false;
      if (video && (forceSeek || !hasInitialSeekRef.current || drift > driftThresholdSec)) {
        try {
          video.currentTime = expected;
          sought = true;
          hasInitialSeekRef.current = true;
        } catch {
          // Wait for loadedmetadata when browser media element is not yet seekable.
        }
      } else if (video && hasInitialSeekRef.current) {
        sought = false;
      }

      const finalDrift = sought
        ? computeLoopDriftSec(video?.currentTime ?? expected, expected, loopDurationSec)
        : drift;

      const commitSyncState = () => {
        if (isCancelled?.()) {
          return;
        }
        setSyncState({ clockOffsetMs, expectedSec: expected, driftSec: finalDrift });
      };

      if (deferStateUpdate) {
        queueMicrotask(commitSyncState);
      } else {
        commitSyncState();
      }
      onSyncRef.current?.(expected, drift, sought);
    },
    [driftThresholdSec, enabled, loopDurationMs, loopEpochMs, resolveClockOffsetMs, videoRef],
  );

  const evaluateAndSync = useCallback(
    (forceSeek = false) => {
      syncVideoWithClock(forceSeek, false);
    },
    [syncVideoWithClock],
  );

  useEffect(() => {
    hasInitialSeekRef.current = false;
    if (!enabled) {
      return undefined;
    }

    let cancelled = false;
    const isCancelled = () => cancelled;
    syncVideoWithClock(true, true, isCancelled);

    const video = videoRef.current;
    const handleMetadata = () => {
      hasInitialSeekRef.current = false;
      syncVideoWithClock(true, false, isCancelled);
    };
    const handleTimeOrPlay = () => {
      syncVideoWithClock(false, false, isCancelled);
    };
    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        syncVideoWithClock(false, false, isCancelled);
      }
    };

    if (video) {
      video.addEventListener('loadedmetadata', handleMetadata);
      video.addEventListener('canplay', handleTimeOrPlay);
      video.addEventListener('play', handleTimeOrPlay);
      video.addEventListener('timeupdate', handleTimeOrPlay);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    const intervalId =
      typeof window !== 'undefined'
        ? window.setInterval(() => {
            syncVideoWithClock(false, false, isCancelled);
          }, CLOCK_SYNC_CHECK_INTERVAL_MS)
        : null;

    return () => {
      cancelled = true;
      if (video) {
        video.removeEventListener('loadedmetadata', handleMetadata);
        video.removeEventListener('canplay', handleTimeOrPlay);
        video.removeEventListener('play', handleTimeOrPlay);
        video.removeEventListener('timeupdate', handleTimeOrPlay);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (intervalId !== null && typeof window !== 'undefined') {
        window.clearInterval(intervalId);
      }
    };
  }, [enabled, syncVideoWithClock, videoRef]);

  return {
    clockOffsetMs: enabled ? syncState.clockOffsetMs : 0,
    expectedSec: enabled ? syncState.expectedSec : null,
    driftSec: enabled ? syncState.driftSec : null,
    resyncNow: evaluateAndSync,
  };
}
