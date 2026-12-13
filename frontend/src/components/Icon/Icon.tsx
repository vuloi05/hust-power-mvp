import type { ReactNode } from 'react';

export const ICON_NAMES = [
  'pl-outlet',
  'pl-power-bank',
  'pl-desk',
  'pl-building',
  'pl-laptop-low-battery',
  'pl-extension-cord',
  'pl-search',
  'pl-filter',
  'pl-checkin',
  'pl-leave',
  'pl-qr',
  'pl-alert',
  'pl-report',
  'pl-language',
  'pl-sun',
  'pl-moon',
  'pl-camera-reset',
  'pl-zoom-in',
  'pl-zoom-out',
  'pl-layers',
  'pl-clock',
  'pl-compass',
  'pl-close',
  'pl-chevron-left',
  'pl-chevron-right',
  'pl-chevron-down',
  'pl-staff',
  'pl-extend',
  'pl-plug-2pin',
  'pl-plug-3pin',
  'pl-usb-c',
  'pl-check',
  'pl-swap',
  'pl-menu',
  'pl-user',
  'pl-shield',
  'pl-eye',
  'pl-eye-off',
  'pl-lock',
  'pl-spark',
  'pl-send',
  'pl-refresh',
  'pl-plus',
  'pl-camera',
  'pl-upload',
  'pl-key',
  'pl-trash',
  'pl-wifi-off',
  'pl-floorplan',
  'pl-room-camera',
  'pl-play',
  'pl-pause',
] as const;

export type IconName = (typeof ICON_NAMES)[number];

export type IconSize = 16 | 20 | 24 | 32;

export interface IconProps {
  name: IconName;
  size?: IconSize;
  /** Required when the icon conveys standalone meaning without visible adjacent text. */
  label?: string;
  className?: string;
}

const ICON_PATHS: Record<IconName, ReactNode> = {
  'pl-outlet': (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="12" cy="12" r="5.5" />
      <path d="M10 11v2M14 11v2M12 6.5v1.25M12 16.25v1.25" />
    </>
  ),
  'pl-power-bank': (
    <>
      <path d="M5 8.25a2 2 0 0 1 2-2h1.5V3.5a.5.5 0 0 1 .5-.5h6a.5.5 0 0 1 .5.5v2.75H17a2 2 0 0 1 2 2V19a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z" />
      <path d="M12.75 8.25L9.5 11.5h5l-3.25 3.25" />
      <circle cx="8.5" cy="17.75" r="0.7" fill="currentColor" stroke="none" />
      <circle cx="12" cy="17.75" r="0.7" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="17.75" r="0.7" fill="currentColor" stroke="none" />
    </>
  ),
  'pl-desk': (
    <>
      <path d="M15 7.5V4a.5.5 0 0 1 .5-.5h3a.5.5 0 0 1 .5.5v3.5" />
      <rect x="3" y="7.5" width="18" height="3.5" rx="1" />
      <path d="M5 11v8.5M19 11v8.5M5 14.5h14" />
    </>
  ),
  'pl-building': (
    <>
      <path d="M8 6.5V3.5a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 .5.5v3" />
      <path d="M4.5 21V7a.5.5 0 0 1 .5-.5h14a.5.5 0 0 1 .5.5v14M3 21h18" />
      <path d="M7.75 9.75h2M14.25 9.75h2M7.75 13.25h2M14.25 13.25h2" />
      <path d="M10.25 21v-3.5a.5.5 0 0 1 .5-.5h2.5a.5.5 0 0 1 .5.5V21" />
    </>
  ),
  'pl-laptop-low-battery': (
    <>
      <rect x="3.25" y="3" width="17.5" height="13.5" rx="1.5" />
      <path d="M3 20h18l-0.75-3.5H3.75L3 20z" />
      <rect x="6.5" y="6.25" width="7.75" height="6.75" rx="0.75" />
      <path d="M17.5 8.625v2" />
      <rect x="9" y="8.625" width="1.5" height="2" rx="0.5" fill="currentColor" stroke="none" />
    </>
  ),
  'pl-extension-cord': (
    <>
      <path d="M3 5.5h2M3 9h2" />
      <rect x="5" y="4" width="4" height="6.5" rx="1" />
      <path d="M9 7.25h5.5a2 2 0 0 1 2 2V14" />
      <rect x="3.5" y="14" width="17" height="7" rx="1.5" />
      <circle cx="7.5" cy="17.5" r="0.85" fill="currentColor" stroke="none" />
      <circle cx="12" cy="17.5" r="0.85" fill="currentColor" stroke="none" />
      <circle cx="16.5" cy="17.5" r="0.85" fill="currentColor" stroke="none" />
    </>
  ),
  'pl-search': (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.25 15.25L20.5 20.5" />
    </>
  ),
  'pl-filter': <path d="M3.5 5h17l-6.5 7.5v6l-4 2v-8L3.5 5z" />,
  'pl-checkin': (
    <>
      <rect x="4" y="3.5" width="16" height="17" rx="2" />
      <path d="M9 12.25l2.25 2.25L15.5 9.5" />
    </>
  ),
  'pl-leave': (
    <>
      <path d="M10 4H5.5a1.5 1.5 0 0 0-1.5 1.5v13A1.5 1.5 0 0 0 5.5 20H10" />
      <path d="M15 8l4 4-4 4M9 12h10" />
    </>
  ),
  'pl-qr': (
    <>
      <rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1" />
      <rect x="14" y="3.5" width="6.5" height="6.5" rx="1" />
      <rect x="3.5" y="14" width="6.5" height="6.5" rx="1" />
      <path d="M14 14h2.5v2.5H14zM18.5 14h2M14 18.5h2M18.5 18.5h2v2h-2" />
    </>
  ),
  'pl-alert': (
    <>
      <path d="M12 3.5L21 19.5H3L12 3.5z" />
      <path d="M12 9.5v4.5" />
      <circle cx="12" cy="16.75" r="0.85" fill="currentColor" stroke="none" />
    </>
  ),
  'pl-report': <path d="M5 20.5v-16h11.5l-2 3.75 2 3.75H5" />,
  'pl-language': (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5a12.5 12.5 0 0 1 0 17M12 3.5a12.5 12.5 0 0 0 0 17" />
    </>
  ),
  'pl-sun': (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4" />
    </>
  ),
  'pl-moon': <path d="M19.5 14.25A7.5 7.5 0 0 1 9.75 4.5a8 8 0 1 0 9.75 9.75z" />,
  'pl-camera-reset': (
    <>
      <path d="M4.5 11a7.5 7.5 0 0 1 13.25-4.75L20 8.5M20 4v4.5h-4.5" />
      <path d="M19.5 13a7.5 7.5 0 0 1-13.25 4.75L4 15.5" />
      <circle cx="12" cy="12" r="2.25" />
    </>
  ),
  'pl-zoom-in': (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="3.5" />
      <path d="M12 7.5v9M7.5 12h9" />
    </>
  ),
  'pl-zoom-out': (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="3.5" />
      <path d="M7.5 12h9" />
    </>
  ),
  'pl-layers': (
    <>
      <path d="M12 4L3.5 8.5 12 13l8.5-4.5L12 4z" />
      <path d="M3.5 12.5L12 17l8.5-4.5M3.5 16.5L12 21l8.5-4.5" />
    </>
  ),
  'pl-clock': (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.25V12l3.25 2" />
    </>
  ),
  'pl-compass': (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M15.25 8.75l-2 5.25-5.25 2 2-5.25 5.25-2z" />
    </>
  ),
  'pl-close': <path d="M6 6l12 12M18 6L6 18" />,
  'pl-chevron-left': <path d="M15 5.5l-6.5 6.5L15 18.5" />,
  'pl-chevron-right': <path d="M9 5.5l6.5 6.5L9 18.5" />,
  'pl-chevron-down': <path d="M6 9l6 6 6-6" />,
  'pl-staff': (
    <>
      <rect x="4" y="4.5" width="16" height="15" rx="2" />
      <circle cx="9.5" cy="10.5" r="2" />
      <path d="M6.5 16c.5-1.5 1.75-2.25 3-2.25s2.5.75 3 2.25M14.5 9.5h3M14.5 13h3" />
    </>
  ),
  'pl-extend': (
    <>
      <path d="M12 5.5a6.5 6.5 0 1 1-6.25 8.25" />
      <path d="M12 8.5V12l2.5 1.5M18 3.5v4M16 5.5h4" />
    </>
  ),
  'pl-plug-2pin': (
    <>
      <path d="M8.5 4v4M15.5 4v4" />
      <rect x="6.5" y="8" width="11" height="6.5" rx="1.5" />
      <path d="M10.5 14.5v2.5h3v-2.5M12 17v3.5" />
    </>
  ),
  'pl-plug-3pin': (
    <>
      <path d="M12 3.5v3.5M7.5 5v2.5M16.5 5v2.5" />
      <rect x="5.5" y="7.5" width="13" height="7" rx="1.5" />
      <path d="M12 14.5v6" />
    </>
  ),
  'pl-usb-c': (
    <>
      <rect x="4" y="7.5" width="16" height="9" rx="4.5" />
      <path d="M8 12h8" />
    </>
  ),
  'pl-check': <path d="M4.5 12.5l5 5 10-10.5" />,
  'pl-swap': <path d="M5 8.5h13l-3-3M19 15.5H6l3 3" />,
  'pl-menu': <path d="M4 6.5h16M4 12h16M4 17.5h16" />,
  'pl-user': (
    <>
      <circle cx="12" cy="8.25" r="3.5" />
      <path d="M5 19.5c.75-3.25 3.5-5 7-5s6.25 1.75 7 5" />
    </>
  ),
  'pl-shield': (
    <>
      <path d="M12 3.25l7.5 3v5.5c0 4.5-3.1 7.75-7.5 9-4.4-1.25-7.5-4.5-7.5-9v-5.5l7.5-3z" />
      <path d="M9.5 12l2 2 3.5-3.75" />
    </>
  ),
  'pl-eye': (
    <>
      <path d="M2.75 12s3.5-6 9.25-6 9.25 6 9.25 6-3.5 6-9.25 6-9.25-6-9.25-6z" />
      <circle cx="12" cy="12" r="2.75" />
    </>
  ),
  'pl-eye-off': (
    <>
      <path d="M3.5 3.5l17 17" />
      <path d="M9.8 6.4A9.8 9.8 0 0 1 12 6c5.75 0 9.25 6 9.25 6a15.2 15.2 0 0 1-3.1 3.9M6.2 8.2A15.4 15.4 0 0 0 2.75 12s3.5 6 9.25 6c1.5 0 2.9-.35 4.1-.95" />
    </>
  ),
  'pl-lock': (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    </>
  ),
  'pl-spark': (
    <>
      <path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2L12 3z" />
      <path d="M18.5 4.5v3M17 6h3" />
    </>
  ),
  'pl-send': (
    <>
      <path d="M20.5 3.5L10.5 13.5" />
      <path d="M20.5 3.5l-6.5 17-3.5-7-7-3.5 17-6.5z" />
    </>
  ),
  'pl-refresh': (
    <>
      <path d="M20 11a8 8 0 1 0-2.34 5.66" />
      <path d="M20 4.5V11h-6.5" />
    </>
  ),
  'pl-plus': <path d="M12 5v14M5 12h14" />,
  'pl-camera': (
    <>
      <path d="M3.5 8.5a2 2 0 0 1 2-2h2.25l1.5-2h5.5l1.5 2H18.5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-9z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
  'pl-upload': (
    <>
      <path d="M4 15.5v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
      <path d="M12 3.5v11.5M7.5 8L12 3.5 16.5 8" />
    </>
  ),
  'pl-key': (
    <>
      <circle cx="8" cy="14" r="4" />
      <path d="M11 11l8.5-8.5M17 5l2.5 2.5M14.5 7.5l2 2" />
    </>
  ),
  'pl-trash': (
    <>
      <path d="M4 6.5h16M9.5 6.5V4.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2" />
      <path d="M6.5 6.5l1 12.5a1.5 1.5 0 0 0 1.5 1.5h6a1.5 1.5 0 0 0 1.5-1.5l1-12.5" />
    </>
  ),
  'pl-wifi-off': (
    <>
      <path d="M3 3l18 18" />
      <path d="M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.2-2.6M15.8 10.7A10 10 0 0 1 19 13M12 19.5h.01" />
    </>
  ),
  'pl-floorplan': (
    <>
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <path d="M3 11h7v9M10 11h5M15 4v10h6" />
    </>
  ),
  'pl-room-camera': (
    <>
      <rect x="2.75" y="6.5" width="13.5" height="11" rx="2" />
      <path d="M16.25 10.25l4.75-2.5v8.5l-4.75-2.5" />
      <circle cx="7" cy="10.25" r="0.85" fill="currentColor" stroke="none" />
    </>
  ),
  'pl-play': <path d="M7 5.5l11 6.5-11 6.5z" />,
  'pl-pause': (
    <>
      <rect x="6.5" y="5.5" width="3.5" height="13" rx="1" />
      <rect x="14" y="5.5" width="3.5" height="13" rx="1" />
    </>
  ),
};

export function Icon({ name, size = 24, label, className }: IconProps) {
  const trimmedLabel = label?.trim();
  const a11yProps = trimmedLabel
    ? ({ role: 'img', 'aria-label': trimmedLabel } as const)
    : ({ 'aria-hidden': true } as const);

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      className={className}
      {...a11yProps}
    >
      {ICON_PATHS[name]}
    </svg>
  );
}
