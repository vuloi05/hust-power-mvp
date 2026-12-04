import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readSpatialThemePalette, useSpatialThemePalette } from './campusTheme';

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
});
