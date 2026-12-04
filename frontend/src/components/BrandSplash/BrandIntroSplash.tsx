import { useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import { useClock, type NowMsProvider } from '../../config/clock';
import { useI18n } from '../../i18n';
import { HustPowerLogo, Icon } from '../Icon';
import './brandIntroSplash.css';

export const SPLASH_STORAGE_KEY = 'hust_power.intro_splash.seen';
export const BRAND_SPLASH_STATE_CHANGE_EVENT = 'pl:brand-splash-state-change';
export const DEFAULT_SPLASH_HOLD_MS = 2700;
export const REDUCED_MOTION_HOLD_MS = 900;
export const NATURAL_EXIT_MS = 320;
export const USER_EXIT_MS = 160;

export function hasActiveBrandSplash(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  return document.querySelector('.pl-splash-overlay:not(.is-exiting)') !== null;
}

type SplashOverlayCssVars = CSSProperties & {
  '--pl-splash-exit-ms': string;
};

export function readSplashSeen(): boolean {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage.getItem(SPLASH_STORAGE_KEY) === '1';
    }
  } catch {
    // Ignore storage read restrictions in sandboxed or private browser modes.
  }
  return false;
}

export function writeSplashSeen(): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');
    }
  } catch {
    // Ignore storage write restrictions in sandboxed or private browser modes.
  }
}

function readMediaReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export interface BrandIntroSplashProps {
  readonly disabled?: boolean;
  readonly holdDurationMs?: number;
  readonly nowMs?: NowMsProvider;
  readonly onComplete?: () => void;
}

export function BrandIntroSplash({
  disabled = false,
  holdDurationMs = DEFAULT_SPLASH_HOLD_MS,
  nowMs: propNowMs,
  onComplete,
}: BrandIntroSplashProps) {
  const { t } = useI18n();
  const { nowMs: contextNowMs } = useClock();
  const effectiveNowMs = propNowMs ?? contextNowMs;
  const motionReduced = useReducedMotion() ?? false;
  const [mediaReduced, setMediaReduced] = useState<boolean>(() => readMediaReducedMotion());

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = (event: MediaQueryListEvent): void => {
      setMediaReduced(event.matches);
    };
    mql.addEventListener?.('change', handleChange);
    return () => {
      mql.removeEventListener?.('change', handleChange);
    };
  }, []);

  const reducedMotion = motionReduced || mediaReduced;

  const [suppressed, setSuppressed] = useState<boolean>(disabled);
  const [phase, setPhase] = useState<'active' | 'exiting' | 'gone'>(() =>
    disabled || readSplashSeen() ? 'gone' : 'active',
  );
  const [exitDurationMs, setExitDurationMs] = useState<number>(NATURAL_EXIT_MS);

  // Latch disabled transitions synchronously in render so PasswordSetupModal is never overlaid
  // and the splash does not replay once password setup finishes.
  if (disabled && !suppressed) {
    setSuppressed(true);
    if (phase !== 'gone') {
      setPhase('gone');
    }
  }

  const isSplashActive = phase === 'active' && !disabled && !suppressed;
  const wasSplashActiveRef = useRef<boolean>(isSplashActive);
  const mountStartMsRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const phaseRef = useRef(phase);

  useLayoutEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    const wasActive = wasSplashActiveRef.current;
    wasSplashActiveRef.current = isSplashActive;
    if (wasActive && !isSplashActive && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(BRAND_SPLASH_STATE_CHANGE_EVENT));
    }
  }, [isSplashActive]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(BRAND_SPLASH_STATE_CHANGE_EVENT));
      }
    };
  }, []);

  const completeDismissal = useCallback(() => {
    setPhase('gone');
    onComplete?.();
  }, [onComplete]);

  const startExit = useCallback(
    (exitMs: number) => {
      if (phaseRef.current !== 'active') {
        return;
      }
      phaseRef.current = 'exiting';
      writeSplashSeen();
      setExitDurationMs(Math.max(0, exitMs));
      setPhase('exiting');
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
      if (exitMs <= 0) {
        phaseRef.current = 'gone';
        completeDismissal();
        return;
      }
      exitTimerRef.current = window.setTimeout(() => {
        exitTimerRef.current = null;
        phaseRef.current = 'gone';
        completeDismissal();
      }, exitMs);
    },
    [completeDismissal],
  );

  useEffect(() => {
    if (disabled || suppressed || phase !== 'active' || typeof window === 'undefined') {
      return undefined;
    }

    const startMs = mountStartMsRef.current ?? effectiveNowMs();
    mountStartMsRef.current = startMs;
    const targetHoldMs = reducedMotion ? REDUCED_MOTION_HOLD_MS : holdDurationMs;
    const elapsedMs = Math.max(0, effectiveNowMs() - startMs);
    const remainingMs = Math.max(0, targetHoldMs - elapsedMs);

    const holdTimer = window.setTimeout(() => {
      startExit(reducedMotion ? 0 : NATURAL_EXIT_MS);
    }, remainingMs);

    return () => {
      window.clearTimeout(holdTimer);
    };
  }, [disabled, effectiveNowMs, holdDurationMs, phase, reducedMotion, startExit, suppressed]);

  useEffect(() => {
    if (phase === 'gone' && exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  }, [phase]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (phase !== 'active' || typeof window === 'undefined') {
      return undefined;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return;
      }
      event.preventDefault();
      startExit(reducedMotion ? 0 : USER_EXIT_MS);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [phase, reducedMotion, startExit]);

  if (phase === 'gone' || disabled || suppressed) {
    return null;
  }

  const overlayStyle: SplashOverlayCssVars = {
    '--pl-splash-exit-ms': `${reducedMotion ? 0 : exitDurationMs}ms`,
  };

  const brandWords = t.appName.split(' ');
  let charRunningIdx = 0;

  const splashNode = (
    <div
      className={`pl-splash-overlay ${phase === 'exiting' ? 'is-exiting' : ''}`.trim()}
      style={overlayStyle}
      role="region"
      aria-label={t.splash.regionAria}
    >
      <div className="pl-splash-ambient-aura" aria-hidden="true" />

      <div className="pl-splash-stage">
        <m.div
          className="pl-splash-emblem-stage"
          initial={reducedMotion ? { opacity: 1, scale: 1, y: 0 } : { opacity: 0.4, scale: 0.88, y: 18 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={
            reducedMotion
              ? { duration: 0 }
              : { type: 'spring', stiffness: 220, damping: 24, delay: 0.05 }
          }
        >
          <m.div
            className="pl-splash-ignition-glow"
            aria-hidden="true"
            initial={reducedMotion ? { opacity: 0.55, scale: 1 } : { opacity: 0, scale: 0.72 }}
            animate={
              reducedMotion
                ? { opacity: 0.55, scale: 1 }
                : { opacity: [0, 0.9, 0.55], scale: [0.72, 1.15, 1] }
            }
            transition={
              reducedMotion
                ? { duration: 0 }
                : { duration: 1.05, delay: 0.25, ease: [0.22, 1, 0.36, 1] }
            }
          />
          <HustPowerLogo
            variant="splash"
            size={128}
            animated={!reducedMotion}
            className="pl-splash-logo-svg"
          />
        </m.div>

        <div className="pl-splash-wordmark-group">
          <h2 className="pl-splash-wordmark" aria-label={t.appName}>
            {brandWords.map((word, wordIdx) => {
              const chars = Array.from(word);
              return (
                <Fragment key={`${word}-${wordIdx}`}>
                  {wordIdx > 0 && (
                    <span className="pl-splash-word-space" aria-hidden="true">
                      {' '}
                    </span>
                  )}
                  <span
                    className={`pl-splash-word ${wordIdx === 1 ? 'pl-splash-word--accent' : ''}`.trim()}
                    aria-hidden="true"
                  >
                    {chars.map((char, localIdx) => {
                      const charDelay = 0.75 + charRunningIdx * 0.036;
                      charRunningIdx += 1;
                      return (
                        <span key={`${wordIdx}-${localIdx}`} className="pl-splash-char-mask">
                          <m.span
                            className="pl-splash-char"
                            initial={
                              reducedMotion
                                ? { y: '0%', opacity: 1, scale: 1 }
                                : { y: '108%', opacity: 0, scale: 0.9 }
                            }
                            animate={{ y: '0%', opacity: 1, scale: 1 }}
                            transition={
                              reducedMotion
                                ? { duration: 0 }
                                : {
                                    type: 'spring',
                                    stiffness: 360,
                                    damping: 26,
                                    delay: charDelay,
                                  }
                            }
                          >
                            {char}
                          </m.span>
                        </span>
                      );
                    })}
                  </span>
                </Fragment>
              );
            })}
          </h2>

          <m.div
            className="pl-splash-energy-sweep"
            aria-hidden="true"
            initial={reducedMotion ? { scaleX: 1, opacity: 1 } : { scaleX: 0, opacity: 0 }}
            animate={{ scaleX: 1, opacity: 1 }}
            transition={
              reducedMotion
                ? { duration: 0 }
                : { duration: 0.56, delay: 1.12, ease: [0.22, 1, 0.36, 1] }
            }
          >
            {!reducedMotion && <span className="pl-splash-energy-spark" />}
          </m.div>

          <m.p
            className="pl-splash-subtitle"
            initial={reducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={
              reducedMotion
                ? { duration: 0 }
                : { duration: 0.45, delay: 1.32, ease: [0.22, 1, 0.36, 1] }
            }
          >
            {t.splash.subtitle}
          </m.p>
        </div>
      </div>

      {/* Render Skip button after stage so el.querySelector('svg') selects HustPowerLogo (>=32x32) rather than 16px chevron. */}
      <button
        type="button"
        className="pl-btn pl-splash-skip-btn"
        aria-label={t.splash.skipButton}
        title={t.splash.skipButton}
        onClick={() => startExit(reducedMotion ? 0 : USER_EXIT_MS)}
      >
        <span>{t.splash.skipButton}</span>
        <Icon name="pl-chevron-right" size={16} />
      </button>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(splashNode, document.body)
    : splashNode;
}
