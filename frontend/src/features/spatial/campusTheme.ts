import { useEffect, useState } from 'react';
import * as THREE from 'three';

export interface SpatialThemePalette {
  readonly isDark: boolean;
  readonly bgCanvas: THREE.Color;
  readonly bgSurface: THREE.Color;
  readonly bgSubtle: THREE.Color;
  readonly bgGrid: THREE.Color;
  readonly textPrimary: THREE.Color;
  readonly textInverse: THREE.Color;
  readonly borderControl: THREE.Color;
  readonly borderStrong: THREE.Color;
  readonly brandPrimary: THREE.Color;
  readonly brandSubtle: THREE.Color;
  readonly focusRing: THREE.Color;
  readonly outletAvailable: THREE.Color;
  readonly outletInUse: THREE.Color;
  readonly noOutlet: THREE.Color;
  readonly maintenance: THREE.Color;
  readonly powerbankReady: THREE.Color;
}

const HEX_COLOR_RE =
  /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RGB_INT_RE =
  /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*(?:\d+(?:\.\d+)?|\.\d+)\s*)?\)$/;
const RGB_PCT_RE =
  /^rgba?\(\s*(\d+(?:\.\d+)?|\.\d+)%\s*,\s*(\d+(?:\.\d+)?|\.\d+)%\s*,\s*(\d+(?:\.\d+)?|\.\d+)%\s*(?:,\s*(?:\d+(?:\.\d+)?|\.\d+)\s*)?\)$/;
const HSL_RE =
  /^hsla?\(\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*,\s*(\d+(?:\.\d+)?|\.\d+)%\s*,\s*(\d+(?:\.\d+)?|\.\d+)%\s*(?:,\s*(?:\d+(?:\.\d+)?|\.\d+)\s*)?\)$/;

function tryApplyValidCssColor(color: THREE.Color, rawValue: string): boolean {
  if (HEX_COLOR_RE.test(rawValue)) {
    // Strip alpha nibbles/bytes from 4/8-digit hex because THREE.Color.setStyle warns on them.
    const hexBody = rawValue.slice(1);
    const opaqueHex =
      hexBody.length === 4
        ? `#${hexBody.slice(0, 3)}`
        : hexBody.length === 8
          ? `#${hexBody.slice(0, 6)}`
          : rawValue;
    color.setStyle(opaqueHex, THREE.SRGBColorSpace);
    return true;
  }

  const rgbInt = RGB_INT_RE.exec(rawValue);
  if (rgbInt && rgbInt[1] && rgbInt[2] && rgbInt[3]) {
    color.setRGB(
      Math.min(255, Number.parseInt(rgbInt[1], 10)) / 255,
      Math.min(255, Number.parseInt(rgbInt[2], 10)) / 255,
      Math.min(255, Number.parseInt(rgbInt[3], 10)) / 255,
      THREE.SRGBColorSpace,
    );
    return true;
  }

  const rgbPct = RGB_PCT_RE.exec(rawValue);
  if (rgbPct && rgbPct[1] && rgbPct[2] && rgbPct[3]) {
    color.setRGB(
      Math.min(100, Number.parseFloat(rgbPct[1])) / 100,
      Math.min(100, Number.parseFloat(rgbPct[2])) / 100,
      Math.min(100, Number.parseFloat(rgbPct[3])) / 100,
      THREE.SRGBColorSpace,
    );
    return true;
  }

  const hslMatch = HSL_RE.exec(rawValue);
  if (hslMatch && hslMatch[1] && hslMatch[2] && hslMatch[3]) {
    color.setHSL(
      Number.parseFloat(hslMatch[1]) / 360,
      Math.min(100, Number.parseFloat(hslMatch[2])) / 100,
      Math.min(100, Number.parseFloat(hslMatch[3])) / 100,
      THREE.SRGBColorSpace,
    );
    return true;
  }

  return false;
}

function parseTokenColor(
  styles: CSSStyleDeclaration | null,
  tokenName: string,
  fallbackRgb: readonly [number, number, number],
): THREE.Color {
  const color = new THREE.Color();
  if (styles) {
    const rawValue = styles.getPropertyValue(tokenName).trim();
    if (rawValue && tryApplyValidCssColor(color, rawValue)) {
      return color;
    }
  }
  // Normalized RGB fallback prevents jsdom warnings without embedding raw hex literals in TS.
  color.setRGB(
    fallbackRgb[0] / 255,
    fallbackRgb[1] / 255,
    fallbackRgb[2] / 255,
    THREE.SRGBColorSpace,
  );
  return color;
}

function detectDarkTheme(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

export function readSpatialThemePalette(): SpatialThemePalette {
  const isDark = detectDarkTheme();
  const styles =
    typeof window !== 'undefined' && typeof document !== 'undefined'
      ? window.getComputedStyle(document.documentElement)
      : null;

  if (isDark) {
    return {
      isDark,
      bgCanvas: parseTokenColor(styles, '--pl-bg-canvas', [13, 19, 26]),
      bgSurface: parseTokenColor(styles, '--pl-bg-surface', [21, 30, 41]),
      bgSubtle: parseTokenColor(styles, '--pl-bg-subtle', [30, 41, 56]),
      bgGrid: parseTokenColor(styles, '--pl-bg-grid', [34, 47, 64]),
      textPrimary: parseTokenColor(styles, '--pl-text-primary', [241, 245, 249]),
      textInverse: parseTokenColor(styles, '--pl-text-inverse', [13, 19, 26]),
      borderControl: parseTokenColor(styles, '--pl-border-control', [126, 143, 166]),
      borderStrong: parseTokenColor(styles, '--pl-border-strong', [155, 169, 189]),
      brandPrimary: parseTokenColor(styles, '--pl-brand-primary', [242, 116, 132]),
      brandSubtle: parseTokenColor(styles, '--pl-brand-subtle', [58, 22, 30]),
      focusRing: parseTokenColor(styles, '--pl-focus-ring', [96, 165, 250]),
      outletAvailable: parseTokenColor(styles, '--pl-status-outlet-available-solid', [52, 211, 153]),
      outletInUse: parseTokenColor(styles, '--pl-status-outlet-in-use-solid', [251, 191, 36]),
      noOutlet: parseTokenColor(styles, '--pl-status-no-outlet-solid', [148, 163, 184]),
      maintenance: parseTokenColor(styles, '--pl-status-maintenance-solid', [255, 107, 74]),
      powerbankReady: parseTokenColor(styles, '--pl-status-powerbank-ready-solid', [56, 189, 248]),
    };
  }

  return {
    isDark,
    bgCanvas: parseTokenColor(styles, '--pl-bg-canvas', [246, 247, 249]),
    bgSurface: parseTokenColor(styles, '--pl-bg-surface', [255, 255, 255]),
    bgSubtle: parseTokenColor(styles, '--pl-bg-subtle', [234, 238, 243]),
    bgGrid: parseTokenColor(styles, '--pl-bg-grid', [223, 229, 236]),
    textPrimary: parseTokenColor(styles, '--pl-text-primary', [17, 24, 39]),
    textInverse: parseTokenColor(styles, '--pl-text-inverse', [255, 255, 255]),
    borderControl: parseTokenColor(styles, '--pl-border-control', [100, 114, 132]),
    borderStrong: parseTokenColor(styles, '--pl-border-strong', [71, 85, 105]),
    brandPrimary: parseTokenColor(styles, '--pl-brand-primary', [166, 25, 46]),
    brandSubtle: parseTokenColor(styles, '--pl-brand-subtle', [252, 238, 239]),
    focusRing: parseTokenColor(styles, '--pl-focus-ring', [0, 95, 204]),
    outletAvailable: parseTokenColor(styles, '--pl-status-outlet-available-solid', [4, 108, 78]),
    outletInUse: parseTokenColor(styles, '--pl-status-outlet-in-use-solid', [154, 71, 0]),
    noOutlet: parseTokenColor(styles, '--pl-status-no-outlet-solid', [82, 96, 113]),
    maintenance: parseTokenColor(styles, '--pl-status-maintenance-solid', [194, 54, 22]),
    powerbankReady: parseTokenColor(styles, '--pl-status-powerbank-ready-solid', [13, 93, 163]),
  };
}

export function useSpatialThemePalette(): SpatialThemePalette {
  const [palette, setPalette] = useState<SpatialThemePalette>(() => readSpatialThemePalette());

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return undefined;
    }

    const observer = new MutationObserver(() => {
      setPalette(readSpatialThemePalette());
    });

    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });

    return () => {
      observer.disconnect();
    };
  }, []);

  return palette;
}
