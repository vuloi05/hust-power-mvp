import { useId } from 'react';

export interface AiRobotSvg2DProps {
  readonly size?: number;
  readonly isHovered?: boolean;
  readonly isStreaming?: boolean;
  readonly isOpen?: boolean;
  readonly reducedMotion?: boolean;
  readonly className?: string;
}

export function AiRobotSvg2D({
  size = 56,
  isHovered = false,
  isStreaming = false,
  isOpen = false,
  reducedMotion = false,
  className,
}: AiRobotSvg2DProps) {
  const reactId = useId();
  const safeId = reactId.replace(/[^a-zA-Z0-9_-]/g, '');
  const bodyGradId = `pl-robot-body-${safeId}`;
  const visorGradId = `pl-robot-visor-${safeId}`;
  const crimsonGradId = `pl-robot-crimson-${safeId}`;
  const glowGradId = `pl-robot-glow-${safeId}`;
  const visorClipId = `pl-robot-visor-clip-${safeId}`;

  const safeSize = Number.isFinite(size) && size > 0 ? size : 56;
  const eyeColor = isStreaming
    ? 'var(--pl-ai-visor-eye-streaming)'
    : 'var(--pl-ai-visor-eye)';
  const beaconColor = isStreaming
    ? 'var(--pl-status-powerbank-ready-solid)'
    : isHovered || isOpen
      ? 'var(--pl-brand-accent)'
      : 'var(--pl-brand-primary)';
  const eyeHeight = isHovered || isStreaming ? 6.4 : 5.2;
  const eyeY = isHovered || isStreaming ? 24.4 : 25;
  const energyFlowClass = reducedMotion ? 'energy-flow' : 'energy-flow pl-svg-energy-flow';

  const rootClassName = [
    'pl-ai-robot-svg',
    isHovered ? 'is-hovered' : '',
    isStreaming ? 'is-streaming' : '',
    isOpen ? 'is-open' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 72 72"
      width={safeSize}
      height={safeSize}
      aria-hidden="true"
      focusable="false"
      className={rootClassName}
    >
      <defs>
        <linearGradient id={bodyGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--pl-bg-surface)" />
          <stop offset="100%" stopColor="var(--pl-bg-subtle)" />
        </linearGradient>
        <linearGradient id={visorGradId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="var(--pl-ai-visor-start)" />
          <stop offset="100%" stopColor="var(--pl-ai-visor-end)" />
        </linearGradient>
        <linearGradient id={crimsonGradId} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--pl-brand-primary)" />
          <stop offset="100%" stopColor="var(--pl-brand-accent)" />
        </linearGradient>
        <radialGradient id={glowGradId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--pl-status-powerbank-ready-solid)" stopOpacity="0.26" />
          <stop offset="100%" stopColor="var(--pl-status-powerbank-ready-solid)" stopOpacity="0" />
        </radialGradient>
        <clipPath id={visorClipId}>
          <rect x="20" y="20.5" width="32" height="14" rx="7" />
        </clipPath>
      </defs>

      <g className="base-chassis">
        <ellipse
          cx="36"
          cy="63.5"
          rx="15"
          ry="2.8"
          fill="var(--pl-border-strong)"
          fillOpacity="0.24"
        />
        {/* Floating Sculpted Companion Arms */}
        <rect
          x="12"
          y="42.5"
          width="5.5"
          height="11"
          rx="2.75"
          fill={`url(#${bodyGradId})`}
          stroke="var(--pl-border-strong)"
          strokeWidth={1.35}
        />
        <rect
          x="54.5"
          y="42.5"
          width="5.5"
          height="11"
          rx="2.75"
          fill={`url(#${bodyGradId})`}
          stroke="var(--pl-border-strong)"
          strokeWidth={1.35}
        />
        {/* Tapered Capsule Torso */}
        <path
          d="M21 42C21 40.5 22.5 39.5 24 39.5H48C49.5 39.5 51 40.5 51 42V50C51 55.2 46.5 59 41.5 59H30.5C25.5 59 21 55.2 21 50Z"
          fill={`url(#${bodyGradId})`}
          stroke="var(--pl-brand-primary)"
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
        {/* Ear Sensor Pods */}
        <rect
          x="11.5"
          y="22.5"
          width="4.5"
          height="10.5"
          rx="2.25"
          fill="var(--pl-brand-subtle)"
          stroke="var(--pl-brand-primary)"
          strokeWidth={1.35}
        />
        <rect
          x="56"
          y="22.5"
          width="4.5"
          height="10.5"
          rx="2.25"
          fill="var(--pl-brand-subtle)"
          stroke="var(--pl-brand-primary)"
          strokeWidth={1.35}
        />
        {/* Ellipsoid Pod Head */}
        <rect
          x="15.5"
          y="14.5"
          width="41"
          height="25.5"
          rx="12.75"
          fill={`url(#${bodyGradId})`}
          stroke="var(--pl-border-strong)"
          strokeWidth={1.65}
        />
      </g>

      <g className="surface-tint">
        <circle cx="36" cy="36" r="24" fill={`url(#${glowGradId})`} />
        <g clipPath={`url(#${visorClipId})`}>
          <rect x="20" y="20.5" width="32" height="14" rx="7" fill={`url(#${visorGradId})`} />
          <path
            d="M22.5 23C27 21.8 45 21.8 49.5 23"
            stroke="var(--pl-ai-visor-glint)"
            strokeOpacity="0.45"
            strokeWidth={1.25}
            strokeLinecap="round"
          />
        </g>
        <rect
          x="20"
          y="20.5"
          width="32"
          height="14"
          rx="7"
          fill="none"
          stroke="var(--pl-border-strong)"
          strokeWidth={1.35}
        />
        <path
          d="M28 54.5C30.2 44.5 41.8 44.5 44 54.5Z"
          fill="var(--pl-brand-subtle)"
        />
      </g>

      <g
        className="technical-lines"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M36 14.5V9" stroke="var(--pl-border-strong)" strokeWidth={1.6} />
        <path d="M31.5 14.5H40.5" stroke="var(--pl-brand-primary)" strokeWidth={1.55} />
        <path
          d="M28 54.5C30.2 44.5 41.8 44.5 44 54.5"
          stroke={`url(#${crimsonGradId})`}
          strokeWidth={2.1}
        />
        <path d="M26 54.5H46" stroke="var(--pl-border-control)" strokeWidth={1.25} />
        <circle
          cx="36"
          cy="6.5"
          r="2.7"
          fill={beaconColor}
          stroke="var(--pl-bg-surface)"
          strokeWidth={1}
        />
      </g>

      <g className={energyFlowClass}>
        <rect x="25.5" y={eyeY} width="5.6" height={eyeHeight} rx="2.8" fill={eyeColor} />
        <rect x="40.9" y={eyeY} width="5.6" height={eyeHeight} rx="2.8" fill={eyeColor} />
        <circle cx="27.4" cy={eyeY + 1.5} r="0.9" fill="var(--pl-ai-visor-glint)" />
        <circle cx="42.8" cy={eyeY + 1.5} r="0.9" fill="var(--pl-ai-visor-glint)" />
        <path
          d="M36.6 46.2L33.9 50.4H36.2L35.4 53.8L38.3 49.5H36Z"
          fill="var(--pl-brand-accent)"
        />
      </g>
    </svg>
  );
}
