import { useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useState,
  type RefObject,
} from 'react';
import { ErrorBoundary } from '../../components/Layout';
import { useI18n } from '../../i18n';
import { probeWebGLSupport, type WebGLProbeResult } from '../spatial/webglSupport';
import { AiRobotSvg2D } from './AiRobotSvg2D';
import './aiAssistant.css';

const LazyAiRobotCanvas3D = lazy(() => import('./AiRobotCanvas3D'));

export interface AiRobotTriggerProps {
  readonly isOpen: boolean;
  readonly isStreaming: boolean;
  readonly hasPinnedBar?: boolean;
  readonly hasMobileNav?: boolean;
  readonly onToggle: () => void;
  readonly triggerRef: RefObject<HTMLButtonElement | null>;
}

function readMediaReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function AiRobotTrigger({
  isOpen,
  isStreaming,
  hasPinnedBar = false,
  hasMobileNav = false,
  onToggle,
  triggerRef,
}: AiRobotTriggerProps) {
  const { t } = useI18n();
  const motionReduced = useReducedMotion() ?? false;
  const [mediaReduced, setMediaReduced] = useState<boolean>(() => readMediaReducedMotion());
  const [webglProbe] = useState<WebGLProbeResult>(() => probeWebGLSupport());
  const [webglFailed, setWebglFailed] = useState<boolean>(false);
  const [isHovered, setIsHovered] = useState<boolean>(false);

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

  const handleFallback = useCallback(() => {
    setWebglFailed(true);
  }, []);

  const svgFallback = (
    <AiRobotSvg2D
      size={54}
      isHovered={isHovered}
      isStreaming={isStreaming}
      isOpen={isOpen}
      reducedMotion={reducedMotion}
    />
  );

  const shouldRender3D = webglProbe.supported && !webglFailed;

  const buttonClassName = [
    'pl-ai-robot-trigger',
    hasMobileNav ? 'has-mobile-nav' : '',
    hasPinnedBar ? 'has-pinned-bar' : '',
    isOpen ? 'is-open' : '',
    isStreaming ? 'is-streaming' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      ref={triggerRef}
      type="button"
      data-pl-ai-trigger="true"
      className={buttonClassName}
      aria-label={t.ai.launcherLabel}
      title={t.ai.launcherLabel}
      aria-expanded={isOpen}
      aria-haspopup="dialog"
      onClick={onToggle}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={() => setIsHovered(true)}
      onBlur={() => setIsHovered(false)}
    >
      <m.div
        className="pl-ai-robot-motion"
        whileHover={reducedMotion ? undefined : { scale: 1.07, y: -2 }}
        whileTap={reducedMotion ? undefined : { scale: 0.94, y: 1 }}
        transition={
          reducedMotion
            ? { duration: 0 }
            : { type: 'spring', stiffness: 440, damping: 28 }
        }
      >
        {shouldRender3D ? (
          <ErrorBoundary fallback={svgFallback} onError={handleFallback}>
            <Suspense fallback={svgFallback}>
              <LazyAiRobotCanvas3D
                isHovered={isHovered}
                isStreaming={isStreaming}
                isOpen={isOpen}
                reducedMotion={reducedMotion}
                onFallback={handleFallback}
              />
            </Suspense>
          </ErrorBoundary>
        ) : (
          svgFallback
        )}
      </m.div>

      <span
        className={`pl-ai-robot-status-dot ${isStreaming ? 'is-streaming' : isOpen ? 'is-open' : ''}`.trim()}
        aria-hidden="true"
      />
    </button>
  );
}
