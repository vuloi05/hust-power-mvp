import * as m from 'motion/react-m';
import { useId } from 'react';

export interface HustPowerLogoProps {
  readonly size?: number;
  readonly variant?: 'mark' | 'lockup' | 'splash';
  readonly label?: string;
  readonly animated?: boolean;
  readonly className?: string;
  readonly wordmarkText?: string;
}

export function HustPowerLogo({
  size,
  variant = 'mark',
  label,
  animated = false,
  className,
  wordmarkText = 'Hust Power',
}: HustPowerLogoProps) {
  const reactId = useId();
  const safeId = reactId.replace(/[^a-zA-Z0-9_-]/g, '');
  const archGradId = `hp-arch-${safeId}`;
  const boltGradId = `hp-bolt-${safeId}`;
  const ringGradId = `hp-ring-${safeId}`;
  const clipId = `hp-clip-${safeId}`;
  const splashArchGradId = `hp-splash-arch-${safeId}`;
  const splashBoltGradId = `hp-splash-bolt-${safeId}`;
  const splashFillGradId = `hp-splash-fill-${safeId}`;

  const defaultSize = variant === 'splash' ? 128 : 36;
  const safeSize = size !== undefined && Number.isFinite(size) && size > 0 ? size : defaultSize;
  const trimmedLabel = label?.trim();
  const svgA11yProps =
    (variant === 'mark' || variant === 'splash') && trimmedLabel
      ? ({ role: 'img', 'aria-label': trimmedLabel } as const)
      : ({ 'aria-hidden': true } as const);

  if (variant === 'splash') {
    const archPath = 'M24 106 C36 22, 92 22, 104 106';
    const innerRibPath = 'M36 106 C45 40, 83 40, 92 106';
    const leftConduitPath = 'M46 114 V106 C49 62, 57 44, 64 34';
    const rightConduitPath = 'M82 114 V106 C79 62, 71 44, 64 34';
    const horizonPath = 'M14 106h100';
    const boltPath = 'M70 38 L50 69 H64 L59 96 L81 62 H67 Z';

    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 128 128"
        width={safeSize}
        height={safeSize}
        focusable="false"
        className={className}
        {...svgA11yProps}
      >
        <defs>
          <linearGradient id={splashArchGradId} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="var(--pl-brand-primary)" />
            <stop offset="55%" stopColor="var(--pl-brand-primary-hover)" />
            <stop offset="100%" stopColor="var(--pl-brand-accent)" />
          </linearGradient>
          <linearGradient id={splashBoltGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="var(--pl-brand-accent)" />
            <stop offset="100%" stopColor="var(--pl-brand-primary)" />
          </linearGradient>
          <linearGradient id={splashFillGradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="var(--pl-brand-subtle)" stopOpacity="0.82" />
            <stop offset="100%" stopColor="var(--pl-bg-canvas)" stopOpacity="0.05" />
          </linearGradient>
        </defs>

        <g className="surface-tint">
          <path d="M24 106 C36 22, 92 22, 104 106 Z" fill={`url(#${splashFillGradId})`} />
          {animated ? (
            <m.path
              d={horizonPath}
              fill="none"
              stroke="var(--pl-border-strong)"
              strokeWidth={2}
              strokeLinecap="round"
              initial={{ pathLength: 0, opacity: 0.3 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={{ duration: 0.52, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
            />
          ) : (
            <path
              d={horizonPath}
              fill="none"
              stroke="var(--pl-border-strong)"
              strokeWidth={2}
              strokeLinecap="round"
            />
          )}
        </g>

        <g className="technical-lines" fill="none" strokeLinecap="round" strokeLinejoin="round">
          {animated ? (
            <>
              <m.path
                d={archPath}
                stroke={`url(#${splashArchGradId})`}
                strokeWidth={5.5}
                initial={{ pathLength: 0, opacity: 0.25 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
              />
              <m.path
                d={innerRibPath}
                stroke="var(--pl-border-control)"
                strokeWidth={2}
                initial={{ pathLength: 0, opacity: 0.2 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.6, delay: 0.14, ease: [0.22, 1, 0.36, 1] }}
              />
              <m.path
                d={leftConduitPath}
                stroke="var(--pl-brand-primary)"
                strokeWidth={2.5}
                initial={{ pathLength: 0, opacity: 0.2 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.62, delay: 0.24, ease: [0.22, 1, 0.36, 1] }}
              />
              <m.path
                d={rightConduitPath}
                stroke="var(--pl-brand-primary)"
                strokeWidth={2.5}
                initial={{ pathLength: 0, opacity: 0.2 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.62, delay: 0.24, ease: [0.22, 1, 0.36, 1] }}
              />
            </>
          ) : (
            <>
              <path d={archPath} stroke={`url(#${splashArchGradId})`} strokeWidth={5.5} />
              <path d={innerRibPath} stroke="var(--pl-border-control)" strokeWidth={2} />
              <path d={leftConduitPath} stroke="var(--pl-brand-primary)" strokeWidth={2.5} />
              <path d={rightConduitPath} stroke="var(--pl-brand-primary)" strokeWidth={2.5} />
            </>
          )}
          <circle cx="46" cy="115" r="2.75" fill="var(--pl-brand-accent)" stroke="none" />
          <circle cx="82" cy="115" r="2.75" fill="var(--pl-brand-accent)" stroke="none" />
        </g>

        <g className="energy-flow">
          {animated ? (
            <>
              <m.path
                d={boltPath}
                fill={`url(#${splashBoltGradId})`}
                stroke="var(--pl-bg-canvas)"
                strokeWidth={2}
                strokeLinejoin="round"
                style={{ transformOrigin: '64px 67px' }}
                initial={{ opacity: 0.01, scale: 0.65 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ type: 'spring', stiffness: 320, damping: 20, delay: 0.48 }}
              />
              <m.circle
                cx="64"
                cy="24"
                r="10"
                fill="none"
                stroke="var(--pl-brand-accent)"
                strokeWidth={2}
                style={{ transformOrigin: '64px 24px' }}
                initial={{ scale: 0.4, opacity: 0.01 }}
                animate={{ scale: [0.4, 1.45, 1.7], opacity: [0.01, 0.9, 0] }}
                transition={{ duration: 0.75, delay: 0.78, ease: 'easeOut' }}
              />
            </>
          ) : (
            <path
              d={boltPath}
              fill={`url(#${splashBoltGradId})`}
              stroke="var(--pl-bg-canvas)"
              strokeWidth={2}
              strokeLinejoin="round"
            />
          )}
          <circle cx="64" cy="24" r="3.5" fill="var(--pl-brand-accent)" />
        </g>
      </svg>
    );
  }

  const mark = (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={safeSize}
      height={safeSize}
      focusable="false"
      className={variant === 'mark' ? className : undefined}
      {...svgA11yProps}
    >
      <defs>
        <linearGradient id={archGradId} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--pl-brand-primary)" />
          <stop offset="100%" stopColor="var(--pl-brand-primary-hover)" />
        </linearGradient>
        <linearGradient id={boltGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--pl-brand-accent)" />
          <stop offset="100%" stopColor="var(--pl-brand-primary)" />
        </linearGradient>
        <linearGradient id={ringGradId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="var(--pl-brand-subtle)" />
          <stop offset="100%" stopColor="var(--pl-bg-surface)" />
        </linearGradient>
        <clipPath id={clipId}>
          <rect x="6" y="6" width="52" height="52" rx="12" />
        </clipPath>
      </defs>

      <g className="base-chassis">
        <rect
          x="4"
          y="4"
          width="56"
          height="56"
          rx="14"
          fill="var(--pl-bg-surface)"
          stroke="var(--pl-border-strong)"
          strokeWidth={1.5}
        />
        <path
          d="M11 15v-3.5a1 1 0 0 1 1-1h3.5M48.5 10.5H52a1 1 0 0 1 1 1V15M11 49v3.5a1 1 0 0 0 1 1h3.5M48.5 53.5H52a1 1 0 0 0 1-1V49"
          fill="none"
          stroke="var(--pl-border-control)"
          strokeWidth={1.15}
          strokeLinecap="round"
        />
      </g>

      <g className="surface-tint" clipPath={`url(#${clipId})`}>
        <path
          d="M14 51 C20 13, 44 13, 50 51 Z"
          fill={`url(#${ringGradId})`}
        />
        <path
          d="M10 51h44"
          stroke="var(--pl-border-strong)"
          strokeWidth={1.5}
          strokeLinecap="round"
        />
      </g>

      <g className="technical-lines" fill="none" strokeLinecap="round">
        <path
          d="M14 51 C20 13, 44 13, 50 51"
          stroke={`url(#${archGradId})`}
          strokeWidth={3.25}
        />
        <path
          d="M21 51 C25 23, 39 23, 43 51"
          stroke="var(--pl-border-control)"
          strokeWidth={1.35}
        />
        <path
          d="M12.5 41h4.5M47 41h4.5M14.5 32h3.5M46 32h3.5"
          stroke="var(--pl-border-control)"
          strokeWidth={1.25}
        />
        <path
          d="M25 51v4.5M39 51v4.5"
          stroke="var(--pl-brand-primary)"
          strokeWidth={1.75}
        />
        <circle cx="25" cy="56" r="1.5" fill="var(--pl-brand-accent)" />
        <circle cx="39" cy="56" r="1.5" fill="var(--pl-brand-accent)" />
      </g>

      <g className={animated ? 'energy-flow pl-svg-energy-flow' : 'energy-flow'}>
        <path
          d="M18 51 C22.5 20, 41.5 20, 46 51"
          fill="none"
          stroke="var(--pl-brand-accent)"
          strokeWidth={1.1}
          strokeLinecap="round"
        />
        <path
          d="M34.5 18.5 L24.5 34.5 H31.5 L29 48.5 L40 31.5 H33 Z"
          fill={`url(#${boltGradId})`}
          stroke="var(--pl-bg-surface)"
          strokeWidth={1.25}
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );

  if (variant === 'lockup') {
    return (
      <span
        className={className ? `pl-brand-lockup ${className}` : 'pl-brand-lockup'}
        role={trimmedLabel ? 'img' : undefined}
        aria-label={trimmedLabel}
      >
        {mark}
        <span className="pl-brand-lockup-text">{wordmarkText}</span>
      </span>
    );
  }

  return mark;
}
