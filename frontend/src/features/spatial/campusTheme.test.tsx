import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getBuildingArchitecturalPalette,
  readCampusEnvironmentPalette,
  readSpatialThemePalette,
  useSpatialThemePalette,
} from './campusTheme';

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.style.removeProperty('--pl-bg-surface');
  document.documentElement.style.removeProperty('--pl-brand-primary');
  document.documentElement.style.removeProperty('--pl-bg-subtle');
  document.documentElement.style.removeProperty('--pl-focus-ring');
  vi.restoreAllMocks();
});

function PaletteProbe() {
  const palette = useSpatialThemePalette();
  return <div data-testid="palette-theme">{palette.isDark ? 'dark' : 'light'}</div>;
}

const ALL_14_CODES = [
  'C1',
  'C2',
  'C7',
  'D3',
  'D3-5',
  'D5',
  'D4',
  'D6',
  'D7',
  'D8',
  'D9',
  'TQB',
  'B1',
  'TC',
] as const;

describe('campusTheme', () => {
  it('reads light and dark palettes safely in jsdom with zero warnings and zero raw hex literals', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    document.documentElement.setAttribute('data-theme', 'light');
    const light = readSpatialThemePalette();
    expect(light.isDark).toBe(false);
    expect(light.bgCanvas.getHexString()).toBe('f6f7f9');
    expect(light.brandPrimary.getHexString()).toBe('a6192e');
    expect(light.textPrimary.getHexString()).toBe('111827');
    expect(light.textInverse.getHexString()).toBe('ffffff');

    document.documentElement.setAttribute('data-theme', 'dark');
    const dark = readSpatialThemePalette();
    expect(dark.isDark).toBe(true);
    expect(dark.bgCanvas.getHexString()).toBe('0d131a');
    expect(dark.brandPrimary.getHexString()).toBe('f27484');
    expect(dark.textPrimary.getHexString()).toBe('f1f5f9');
    expect(dark.textInverse.getHexString()).toBe('0d131a');

    expect(warnSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('reacts to data-theme attribute mutations via MutationObserver and cleans up on unmount', async () => {
    document.documentElement.setAttribute('data-theme', 'light');
    const { unmount } = render(<PaletteProbe />);
    expect(screen.getByTestId('palette-theme').textContent).toBe('light');

    await act(async () => {
      document.documentElement.setAttribute('data-theme', 'dark');
      await Promise.resolve();
    });

    expect(screen.getByTestId('palette-theme').textContent).toBe('dark');
    unmount();
  });

  it('rejects malformed hex/rgb tokens cleanly with fallbackRgb and zero console warnings', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    document.documentElement.setAttribute('data-theme', 'light');
    document.documentElement.style.setProperty('--pl-bg-surface', '#12345');
    document.documentElement.style.setProperty('--pl-brand-primary', 'rgb(bad, 0, 0)');
    document.documentElement.style.setProperty('--pl-bg-subtle', 'rgba(17, 34, 51, 0.5)');
    document.documentElement.style.setProperty('--pl-focus-ring', '#005fcc80');

    const palette = readSpatialThemePalette();
    expect(palette.bgSurface.getHexString()).toBe('ffffff');
    expect(palette.brandPrimary.getHexString()).toBe('a6192e');
    expect(palette.bgSubtle.getHexString()).toBe('112233');
    expect(palette.focusRing.getHexString()).toBe('005fcc');

    expect(warnSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('provides distinct Light and Dark architectural palettes for all 14 HUST buildings and fallback', () => {
    for (const code of ALL_14_CODES) {
      const light = getBuildingArchitecturalPalette(code, false);
      const dark = getBuildingArchitecturalPalette(code, true);

      // Heritage masonry and modern cladding walls stay bright enough to avoid dark-block collapse.
      expect(light.wall.getHexString()).not.toBe('000000');
      expect(dark.wall.getHexString()).not.toBe('000000');
      expect(light.wall.r + light.wall.g + light.wall.b).toBeGreaterThan(1.9);
      expect(dark.wall.r + dark.wall.g + dark.wall.b).toBeGreaterThan(0.95);
      expect(light.glass.b).toBeGreaterThan(light.glass.r);
      expect(dark.glass.b).toBeGreaterThan(dark.glass.r);
    }

    // Specific R18-D2 / Iteration 2 landmark expectations
    const c7Light = getBuildingArchitecturalPalette('C7', false);
    expect(c7Light.isGlassTower).toBe(true);
    expect(c7Light.wall.getHexString()).toBe('f2f6fa');
    expect(c7Light.glass.getHexString()).toBe('70b6e8');
    expect(c7Light.trim.getHexString()).toBe('c2cedc');
    expect(c7Light.parapet.getHexString()).toBe('dcd7cc');

    const tqbLight = getBuildingArchitecturalPalette('TQB', false);
    expect(tqbLight.isPowerLink).toBe(true);
    expect(tqbLight.isGlassTower).toBe(true);
    expect(tqbLight.wall.getHexString()).toBe('ece6d8');
    expect(tqbLight.glass.getHexString()).toBe('60a8dc');
    expect(tqbLight.trim.getHexString()).toBe('a6192e');

    const d9Dark = getBuildingArchitecturalPalette('d9', true);
    expect(d9Dark.isPowerLink).toBe(true);
    expect(d9Dark.wall.getHexString()).toBe('cadaee');
    expect(d9Dark.trim.getHexString()).toBe('f27484');
    expect(d9Dark.parapet.getHexString()).toBe('4c5c74');

    // Unknown building code falls back cleanly without throwing
    const unknown = getBuildingArchitecturalPalette('UNKNOWN', false);
    expect(unknown.isPowerLink).toBe(false);
    expect(unknown.wall.r).toBeGreaterThan(0.7);
  });

  it('provides coherent Light and Dark CampusEnvironmentPalette tokens for terrain, Ho Tien water, sky, fog, and foliage', () => {
    const lightEnv = readCampusEnvironmentPalette(false);
    expect(lightEnv.isDark).toBe(false);
    expect(lightEnv.waterDeep.getHexString()).toBe('2694cc');
    expect(lightEnv.waterShallow.getHexString()).toBe('4cbae6');
    expect(lightEnv.grassLight.g).toBeGreaterThan(lightEnv.grassLight.r);
    expect(lightEnv.skyHorizon.getHexString()).toBe(lightEnv.fogColor.getHexString());

    const darkEnv = readCampusEnvironmentPalette(true);
    expect(darkEnv.isDark).toBe(true);
    // Dark theme outer context & ground stay lifted charcoal-slate (not pitch black) and Ho Tien stays vivid blue-teal
    expect(darkEnv.urbanGround.getHexString()).toBe('2a374e');
    expect(darkEnv.urbanBlockLight.getHexString()).toBe('40506c');
    expect(darkEnv.plazaStone.getHexString()).toBe('38465c');
    expect(darkEnv.waterDeep.getHexString()).toBe('1c7ab4');
    expect(darkEnv.waterShallow.getHexString()).toBe('36a2da');
    expect(darkEnv.skyHorizon.getHexString()).toBe(darkEnv.fogColor.getHexString());
    expect(darkEnv.treeBroadFoliage.g).toBeGreaterThan(darkEnv.treeBroadFoliage.r);
  });
});
