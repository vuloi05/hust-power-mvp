import { useId } from 'react';

export type LegendStatus =
  | 'outlet-available'
  | 'outlet-in-use'
  | 'no-outlet'
  | 'maintenance'
  | 'powerbank-ready'
  | 'camera-detected';

export interface StatusMarkerProps {
  status: LegendStatus;
  className?: string;
}

export function StatusMarker({ status, className }: StatusMarkerProps) {
  const reactId = useId();
  // Sanitize React.useId() output so SVG url(#...) references remain valid CSS selectors.
  const patternId = `pl-pattern-in-use-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  if (status === 'outlet-available') {
    return (
      <svg
        viewBox="0 0 20 20"
        width={20}
        height={20}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        aria-hidden="true"
        focusable="false"
        className={className}
      >
        <circle cx="10" cy="10" r="8" fill="currentColor" stroke="none" />
        <path
          d="M7.75 7.5v5M12.25 7.5v5"
          stroke="var(--pl-status-outlet-available-solid-ink)"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (status === 'outlet-in-use') {
    return (
      <svg
        viewBox="0 0 20 20"
        width={20}
        height={20}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        aria-hidden="true"
        focusable="false"
        className={className}
      >
        <defs>
          <pattern
            id={patternId}
            width={5}
            height={5}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line x1="0" y1="0" x2="0" y2="5" stroke="currentColor" strokeWidth={1.5} />
          </pattern>
        </defs>
        <rect
          x="4"
          y="4"
          width="12"
          height="12"
          rx="2"
          transform="rotate(45 10 10)"
          fill={`url(#${patternId})`}
        />
      </svg>
    );
  }

  if (status === 'no-outlet') {
    return (
      <svg
        viewBox="0 0 20 20"
        width={20}
        height={20}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        aria-hidden="true"
        focusable="false"
        className={className}
      >
        <rect x="3" y="3" width="14" height="14" rx="2" strokeDasharray="3 2" />
        <path d="M7 10h6" strokeLinecap="round" />
      </svg>
    );
  }

  if (status === 'maintenance') {
    return (
      <svg
        viewBox="0 0 20 20"
        width={20}
        height={20}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        className={className}
      >
        <path d="M10 2.75L17.75 17H2.25Z" />
        <path d="M8.75 11.5l2.5 2.5M11.25 11.5l-2.5 2.5" strokeLinecap="round" />
      </svg>
    );
  }

  if (status === 'camera-detected') {
    return (
      <svg
        viewBox="0 0 20 20"
        width={20}
        height={20}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        className={className}
      >
        <path
          d="M3 6.5V4.5a1.5 1.5 0 0 1 1.5-1.5h2M17 6.5V4.5A1.5 1.5 0 0 0 15.5 3h-2M3 13.5v2A1.5 1.5 0 0 0 4.5 17h2M17 13.5v2a1.5 1.5 0 0 1-1.5 1.5h-2"
          strokeLinecap="round"
        />
        <rect x="6" y="6" width="8" height="8" rx="1.5" strokeDasharray="2.5 1.5" />
        <circle cx="10" cy="10" r="1.75" fill="currentColor" stroke="none" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 20 20"
      width={20}
      height={20}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d="M8.5 5.5V2.5h3V5.5" strokeLinecap="round" />
      <rect x="4.5" y="5.5" width="11" height="13" rx="1.5" />
      <path d="M7.5 8.75h5M7.5 12h5M7.5 15.25h5" strokeLinecap="round" />
    </svg>
  );
}
