import { useId, type ReactNode } from 'react';

export const COMPLEX_SVG_NAMES = [
  'powerbank-100w-cutaway',
  'adapter-extension-kit',
  'hust-parabol-emblem',
  'building-silhouette-d9',
  'building-silhouette-tqb',
  'building-silhouette-c7',
  'building-silhouette-tc',
  'building-silhouette-d4',
  'campus-compass-rose',
] as const;

export type ComplexSvgName = (typeof COMPLEX_SVG_NAMES)[number];

export interface ComplexSvgProps {
  readonly name: ComplexSvgName;
  readonly label?: string;
  readonly animated?: boolean;
  readonly className?: string;
  readonly width?: number;
  readonly height?: number;
}

interface DefIds {
  readonly gradId: string;
  readonly clipId: string;
  readonly flowClass: string;
}

function getDefaultViewBox(name: ComplexSvgName): string {
  if (name === 'hust-parabol-emblem' || name === 'campus-compass-rose') {
    return '0 0 96 96';
  }
  return '0 0 160 112';
}

function getDefaultSize(name: ComplexSvgName): { width: number; height: number } {
  if (name === 'hust-parabol-emblem' || name === 'campus-compass-rose') {
    return { width: 96, height: 96 };
  }
  return { width: 160, height: 112 };
}

function renderSchematic(name: ComplexSvgName, ids: DefIds): ReactNode {
  const { gradId, clipId, flowClass } = ids;

  switch (name) {
    case 'powerbank-100w-cutaway':
      return (
        <>
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="var(--pl-status-powerbank-ready-bg)" />
              <stop offset="100%" stopColor="var(--pl-status-outlet-available-bg)" />
            </linearGradient>
            <clipPath id={clipId}>
              <rect x="22" y="26" width="84" height="60" rx="5" />
            </clipPath>
          </defs>
          <g className="base-chassis">
            <rect
              x="12"
              y="16"
              width="136"
              height="80"
              rx="8"
              fill="var(--pl-bg-subtle)"
              stroke="var(--pl-border-control)"
              strokeWidth={1.5}
            />
            <rect
              x="18"
              y="22"
              width="124"
              height="68"
              rx="6"
              fill="var(--pl-bg-surface)"
              stroke="var(--pl-border-strong)"
              strokeWidth={1.5}
            />
          </g>
          <g className="surface-tint" clipPath={`url(#${clipId})`}>
            <rect x="22" y="26" width="84" height="60" fill={`url(#${gradId})`} />
            <rect x="26" y="31" width="16" height="50" rx="2" fill="var(--pl-bg-surface)" stroke="var(--pl-status-powerbank-ready-border)" strokeWidth={1.25} />
            <rect x="46" y="31" width="16" height="50" rx="2" fill="var(--pl-bg-surface)" stroke="var(--pl-status-powerbank-ready-border)" strokeWidth={1.25} />
            <rect x="66" y="31" width="16" height="50" rx="2" fill="var(--pl-bg-surface)" stroke="var(--pl-status-powerbank-ready-border)" strokeWidth={1.25} />
            <rect x="86" y="31" width="16" height="50" rx="2" fill="var(--pl-bg-surface)" stroke="var(--pl-status-powerbank-ready-border)" strokeWidth={1.25} />
          </g>
          <g className="technical-lines" fill="none" stroke="var(--pl-border-control)" strokeWidth={1.25}>
            <rect x="114" y="28" width="22" height="12" rx="4" fill="var(--pl-bg-subtle)" />
            <rect x="114" y="48" width="22" height="12" rx="4" fill="var(--pl-bg-subtle)" />
            <rect x="114" y="68" width="22" height="14" rx="2" fill="var(--pl-bg-subtle)" />
            <path d="M119 34h12M119 54h12M119 75h12" stroke="var(--pl-text-primary)" strokeWidth={1.5} />
            <path d="M34 38v36M54 38v36M74 38v36M94 38v36" strokeDasharray="3 3" />
          </g>
          <g className={flowClass} fill="none" stroke="var(--pl-status-powerbank-ready-fg)" strokeWidth={2} strokeLinecap="round">
            <path d="M26 28h80l8 6M26 56h80l8-2M26 82h80l8-7" />
          </g>
        </>
      );

    case 'adapter-extension-kit':
      return (
        <>
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="var(--pl-status-outlet-available-bg)" />
              <stop offset="100%" stopColor="var(--pl-bg-subtle)" />
            </linearGradient>
            <clipPath id={clipId}>
              <rect x="74" y="42" width="70" height="44" rx="5" />
            </clipPath>
          </defs>
          <g className="base-chassis">
            <rect x="8" y="10" width="144" height="92" rx="8" fill="var(--pl-bg-subtle)" stroke="var(--pl-border-subtle)" strokeWidth={1.25} />
            <rect x="18" y="24" width="32" height="24" rx="4" fill="var(--pl-bg-surface)" stroke="var(--pl-border-control)" strokeWidth={1.5} />
            <rect x="74" y="42" width="70" height="44" rx="5" fill="var(--pl-bg-surface)" stroke="var(--pl-border-strong)" strokeWidth={1.5} />
          </g>
          <g className="surface-tint" clipPath={`url(#${clipId})`}>
            <rect x="74" y="42" width="70" height="44" fill={`url(#${gradId})`} />
          </g>
          <g className="technical-lines" fill="none" stroke="var(--pl-text-primary)" strokeWidth={1.5} strokeLinecap="round">
            <path d="M27 15v9M41 15v9M34 14v10" />
            <circle cx="90" cy="64" r="7.5" fill="var(--pl-bg-surface)" stroke="var(--pl-border-control)" />
            <circle cx="109" cy="64" r="7.5" fill="var(--pl-bg-surface)" stroke="var(--pl-border-control)" />
            <circle cx="128" cy="64" r="7.5" fill="var(--pl-bg-surface)" stroke="var(--pl-border-control)" />
            <path d="M87.5 64h5M106.5 64h5M125.5 64h5" stroke="var(--pl-status-outlet-available-fg)" />
            <rect x="20" y="66" width="30" height="16" rx="4" fill="var(--pl-bg-subtle)" stroke="var(--pl-border-control)" />
            <path d="M26 74h18" />
          </g>
          <g className={flowClass} fill="none" stroke="var(--pl-status-outlet-available-fg)" strokeWidth={2} strokeLinecap="round">
            <path d="M34 48v10c0 6 4 9 10 9h30" />
            <path d="M50 74h24" />
          </g>
        </>
      );

    case 'hust-parabol-emblem':
      return (
        <>
          <defs>
            <linearGradient id={gradId} x1="0%" y1="100%" x2="0%" y2="0%">
              <stop offset="0%" stopColor="var(--pl-brand-subtle)" />
              <stop offset="100%" stopColor="var(--pl-bg-surface)" />
            </linearGradient>
            <clipPath id={clipId}>
              <circle cx="48" cy="48" r="40" />
            </clipPath>
          </defs>
          <g className="base-chassis" clipPath={`url(#${clipId})`}>
            <circle cx="48" cy="48" r="40" fill="var(--pl-bg-subtle)" />
            <path d="M20 74 C28 18, 68 18, 76 74 Z" fill={`url(#${gradId})`} />
          </g>
          <g className="surface-tint">
            <circle cx="48" cy="48" r="40" fill="none" stroke="var(--pl-border-control)" strokeWidth={1.5} />
            <path d="M12 74h72" stroke="var(--pl-border-strong)" strokeWidth={1.5} />
          </g>
          <g className="technical-lines" fill="none" strokeLinecap="round">
            <path d="M22 74 C30 22, 66 22, 74 74" stroke="var(--pl-brand-primary)" strokeWidth={3} />
            <path d="M30 74 C36 34, 60 34, 66 74" stroke="var(--pl-brand-primary)" strokeWidth={1.5} strokeDasharray="3 3" />
            <path d="M48 14v64M16 48h64" stroke="var(--pl-border-subtle)" strokeWidth={1} strokeDasharray="2 3" />
          </g>
          <g className={flowClass} fill="none" stroke="var(--pl-status-outlet-available-fg)" strokeWidth={1.75} strokeLinecap="round">
            <path d="M28 74 C35 30, 61 30, 68 74" />
          </g>
        </>
      );

    case 'building-silhouette-d9':
      return (
        <>
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="var(--pl-bg-surface)" />
              <stop offset="100%" stopColor="var(--pl-bg-subtle)" />
            </linearGradient>
            <clipPath id={clipId}>
              <rect x="20" y="24" width="120" height="72" rx="2" />
            </clipPath>
          </defs>
          <g className="base-chassis">
            <rect x="8" y="8" width="144" height="96" rx="6" fill="var(--pl-bg-subtle)" stroke="var(--pl-border-subtle)" strokeWidth={1} />
            <rect x="20" y="24" width="120" height="72" rx="2" fill={`url(#${gradId})`} stroke="var(--pl-border-strong)" strokeWidth={1.5} />
            <rect x="52" y="16" width="56" height="8" rx="1" fill="var(--pl-bg-subtle)" stroke="var(--pl-border-control)" strokeWidth={1.25} />
          </g>
          <g className="surface-tint" clipPath={`url(#${clipId})`}>
            <rect x="24" y="80" width="44" height="16" fill="var(--pl-status-powerbank-ready-bg)" stroke="var(--pl-status-powerbank-ready-border)" strokeWidth={1.25} />
            <rect x="74" y="48" width="60" height="12" fill="var(--pl-status-outlet-available-bg)" />
          </g>
          <g className="technical-lines" fill="none" stroke="var(--pl-border-control)" strokeWidth={1.25}>
            <path d="M24 38h112M24 51h112M24 64h112M24 77h112" />
            <path d="M14 96h132" stroke="var(--pl-border-strong)" strokeWidth={1.5} />
            <path d="M46 24v53M80 24v53M114 24v53" strokeDasharray="2 3" />
          </g>
          <g className={flowClass} fill="none" stroke="var(--pl-status-outlet-available-fg)" strokeWidth={1.75} strokeLinecap="round">
            <path d="M24 80h44M74 54h60" />
          </g>
        </>
      );

    case 'building-silhouette-tqb':
      return (
        <>
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="var(--pl-brand-subtle)" />
              <stop offset="100%" stopColor="var(--pl-bg-surface)" />
            </linearGradient>
            <clipPath id={clipId}>
              <rect x="50" y="14" width="60" height="82" rx="2" />
            </clipPath>
          </defs>
          <g className="base-chassis">
            <rect x="8" y="8" width="144" height="96" rx="6" fill="var(--pl-bg-canvas)" stroke="var(--pl-border-subtle)" strokeWidth={1} />
            <rect x="18" y="54" width="124" height="42" rx="2" fill="var(--pl-bg-subtle)" stroke="var(--pl-border-strong)" strokeWidth={1.5} />
            <rect x="50" y="14" width="60" height="82" rx="2" fill={`url(#${gradId})`} stroke="var(--pl-border-strong)" strokeWidth={1.5} />
          </g>
          <g className="surface-tint" clipPath={`url(#${clipId})`}>
            <rect x="52" y="56" width="56" height="18" fill="var(--pl-status-powerbank-ready-bg)" stroke="var(--pl-status-powerbank-ready-border)" strokeWidth={1.25} />
          </g>
          <g className="technical-lines" fill="none" stroke="var(--pl-border-control)" strokeWidth={1.25}>
            <path d="M62 18v74M74 18v74M86 18v74M98 18v74" />
            <path d="M22 68h28M110 68h28M22 82h28M110 82h28" />
            <path d="M12 96h136" stroke="var(--pl-border-strong)" strokeWidth={1.5} />
          </g>
          <g className={flowClass} fill="none" stroke="var(--pl-status-powerbank-ready-fg)" strokeWidth={1.75} strokeLinecap="round">
            <path d="M54 62h52M54 70h52" />
          </g>
        </>
      );

    case 'building-silhouette-c7':
      return (
        <>
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="var(--pl-bg-subtle)" />
              <stop offset="100%" stopColor="var(--pl-bg-surface)" />
            </linearGradient>
            <clipPath id={clipId}>
              <path d="M30 20h92v18H56v12h58v16H56v12h66v18H30z" />
            </clipPath>
          </defs>
          <g className="base-chassis">
            <rect x="8" y="8" width="144" height="96" rx="6" fill="var(--pl-bg-subtle)" stroke="var(--pl-border-subtle)" strokeWidth={1} />
          </g>
          <g className="surface-tint" clipPath={`url(#${clipId})`}>
            <rect x="30" y="20" width="92" height="76" fill={`url(#${gradId})`} />
          </g>
          <g className="technical-lines" fill="none" stroke="var(--pl-border-strong)" strokeWidth={1.5} strokeLinejoin="round">
            <path d="M30 20h92v18H56v12h58v16H56v12h66v18H30z" />
            <path d="M42 26v64" stroke="var(--pl-border-control)" strokeDasharray="3 3" />
          </g>
          <g className={flowClass} fill="none" stroke="var(--pl-border-control)" strokeWidth={1.25} strokeLinecap="round">
            <path d="M64 29h48M64 58h42M64 87h48" />
          </g>
        </>
      );

    case 'building-silhouette-tc':
      return (
        <>
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="var(--pl-bg-surface)" />
              <stop offset="100%" stopColor="var(--pl-status-outlet-available-bg)" />
            </linearGradient>
            <clipPath id={clipId}>
              <rect x="18" y="28" width="124" height="68" rx="3" />
            </clipPath>
          </defs>
          <g className="base-chassis">
            <rect x="8" y="8" width="144" height="96" rx="6" fill="var(--pl-bg-subtle)" stroke="var(--pl-border-subtle)" strokeWidth={1} />
            <rect x="18" y="28" width="124" height="68" rx="3" fill={`url(#${gradId})`} stroke="var(--pl-border-strong)" strokeWidth={1.5} />
          </g>
          <g className="surface-tint" clipPath={`url(#${clipId})`}>
            <rect x="24" y="76" width="52" height="18" fill="var(--pl-status-powerbank-ready-bg)" stroke="var(--pl-status-powerbank-ready-border)" strokeWidth={1.25} />
          </g>
          <g className="technical-lines" fill="none" stroke="var(--pl-border-control)" strokeWidth={1.25}>
            <path d="M22 42h116M22 56h116M22 70h116" />
            <path d="M48 28v42M80 28v42M112 28v42" />
            <path d="M12 96h136" stroke="var(--pl-border-strong)" strokeWidth={1.5} />
          </g>
          <g className={flowClass} fill="none" stroke="var(--pl-status-outlet-available-fg)" strokeWidth={1.75} strokeLinecap="round">
            <path d="M28 84h44M86 62h44" />
          </g>
        </>
      );

    case 'building-silhouette-d4':
      return (
        <>
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="var(--pl-bg-surface)" />
              <stop offset="100%" stopColor="var(--pl-bg-subtle)" />
            </linearGradient>
            <clipPath id={clipId}>
              <rect x="30" y="26" width="100" height="70" rx="2" />
            </clipPath>
          </defs>
          <g className="base-chassis">
            <rect x="8" y="8" width="144" height="96" rx="6" fill="var(--pl-bg-subtle)" stroke="var(--pl-border-subtle)" strokeWidth={1} />
            <rect x="30" y="26" width="100" height="70" rx="2" fill={`url(#${gradId})`} stroke="var(--pl-border-strong)" strokeWidth={1.5} />
          </g>
          <g className="surface-tint" clipPath={`url(#${clipId})`}>
            <rect x="86" y="78" width="40" height="16" fill="var(--pl-status-powerbank-ready-bg)" stroke="var(--pl-status-powerbank-ready-border)" strokeWidth={1.25} />
            <rect x="34" y="42" width="10" height="34" fill="var(--pl-status-outlet-available-bg)" />
            <rect x="116" y="42" width="10" height="34" fill="var(--pl-status-outlet-available-bg)" />
          </g>
          <g className="technical-lines" fill="none" stroke="var(--pl-border-control)" strokeWidth={1.25}>
            <path d="M34 40h92M34 54h92M34 68h92" />
            <path d="M16 96h128" stroke="var(--pl-border-strong)" strokeWidth={1.5} />
          </g>
          <g className={flowClass} fill="none" stroke="var(--pl-status-outlet-available-fg)" strokeWidth={1.75} strokeLinecap="round">
            <path d="M39 44v30M121 44v30" />
          </g>
        </>
      );

    case 'campus-compass-rose':
      return (
        <>
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="var(--pl-brand-primary)" />
              <stop offset="100%" stopColor="var(--pl-brand-subtle)" />
            </linearGradient>
            <clipPath id={clipId}>
              <circle cx="48" cy="48" r="40" />
            </clipPath>
          </defs>
          <g className="base-chassis" clipPath={`url(#${clipId})`}>
            <circle cx="48" cy="48" r="40" fill="var(--pl-bg-subtle)" />
            <circle cx="48" cy="48" r="32" fill="var(--pl-bg-surface)" stroke="var(--pl-border-control)" strokeWidth={1.25} />
          </g>
          <g className="surface-tint">
            <circle cx="48" cy="48" r="40" fill="none" stroke="var(--pl-border-strong)" strokeWidth={1.5} />
            <polygon points="48,14 55,48 48,44 41,48" fill={`url(#${gradId})`} stroke="var(--pl-brand-primary)" strokeWidth={1.25} />
            <polygon points="48,82 55,48 48,52 41,48" fill="var(--pl-bg-subtle)" stroke="var(--pl-border-control)" strokeWidth={1.25} />
          </g>
          <g className="technical-lines" fill="none" stroke="var(--pl-border-control)" strokeWidth={1.25} strokeLinecap="round">
            <path d="M14 48h20M62 48h20" />
            <circle cx="48" cy="48" r="3" fill="var(--pl-bg-surface)" />
          </g>
          <g className={flowClass} fill="none" stroke="var(--pl-status-powerbank-ready-fg)" strokeWidth={1.5}>
            <circle cx="48" cy="48" r="24" />
          </g>
        </>
      );
  }
}

export function ComplexSvg({
  name,
  label,
  animated = false,
  className,
  width,
  height,
}: ComplexSvgProps) {
  const reactId = useId();
  const safeId = reactId.replace(/[^a-zA-Z0-9_-]/g, '');
  const trimmedLabel = label?.trim();
  const defaults = getDefaultSize(name);
  const safeWidth =
    width !== undefined && Number.isFinite(width) && width > 0 ? width : defaults.width;
  const safeHeight =
    height !== undefined && Number.isFinite(height) && height > 0 ? height : defaults.height;
  const viewBox = getDefaultViewBox(name);
  const a11yProps = trimmedLabel
    ? ({ role: 'img', 'aria-label': trimmedLabel } as const)
    : ({ 'aria-hidden': true } as const);

  const ids: DefIds = {
    gradId: `pl-grad-${safeId}`,
    clipId: `pl-clip-${safeId}`,
    flowClass: animated ? 'energy-flow pl-svg-energy-flow' : 'energy-flow',
  };

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={viewBox}
      width={safeWidth}
      height={safeHeight}
      focusable="false"
      className={className}
      {...a11yProps}
    >
      {renderSchematic(name, ids)}
    </svg>
  );
}
