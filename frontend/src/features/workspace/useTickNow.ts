import { useCallback, useEffect, useState } from 'react';
import { useClock, useVisibilityResync } from '../../config/clock';

const TICK_INTERVAL_MS = 1000;

/**
 * Triggers a 1-second re-render cadence and visibilitychange resync while `enabled` is true,
 * returning the current value from the injected `nowMs()` clock provider without stale lag.
 */
export function useTickNow(enabled: boolean, onVisibilityResync?: () => void): number {
  const { nowMs } = useClock();
  const [, setTickSeq] = useState<number>(0);

  const handleResync = useCallback(() => {
    setTickSeq((prev) => prev + 1);
    onVisibilityResync?.();
  }, [onVisibilityResync]);

  useVisibilityResync(handleResync, enabled);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      return undefined;
    }

    const timerId = window.setInterval(() => {
      setTickSeq((prev) => prev + 1);
    }, TICK_INTERVAL_MS);

    return () => {
      window.clearInterval(timerId);
    };
  }, [enabled]);

  return nowMs();
}
