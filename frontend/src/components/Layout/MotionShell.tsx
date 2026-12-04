import type { ReactNode } from 'react';
import { LazyMotion, MotionConfig, domMax } from 'motion/react';

export interface MotionShellProps {
  readonly children: ReactNode;
}

/**
 * Root motion boundary honoring OS reduced-motion preferences and lazy-loading domMax
 * so shared layoutId tab/filter indicators animate via GPU transforms in strict mode.
 */
export function MotionShell({ children }: MotionShellProps) {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domMax} strict>
        {children}
      </LazyMotion>
    </MotionConfig>
  );
}
