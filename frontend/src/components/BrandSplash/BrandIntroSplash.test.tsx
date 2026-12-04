import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClockProvider } from '../../config/clock';
import { I18nProvider, type LanguageCode } from '../../i18n';
import { MotionShell } from '../Layout';
import {
  BrandIntroSplash,
  DEFAULT_SPLASH_HOLD_MS,
  NATURAL_EXIT_MS,
  REDUCED_MOTION_HOLD_MS,
  SPLASH_STORAGE_KEY,
  USER_EXIT_MS,
} from './BrandIntroSplash';

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.sessionStorage.clear();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: originalMatchMedia,
  });
  vi.restoreAllMocks();
});

function renderSplash(
  props: Parameters<typeof BrandIntroSplash>[0] = {},
  language: LanguageCode = 'vi',
  strict = false,
) {
  const tree = (
    <ClockProvider nowMs={props.nowMs}>
      <I18nProvider initialLanguage={language}>
        <MotionShell>
          <BrandIntroSplash {...props} />
        </MotionShell>
      </I18nProvider>
    </ClockProvider>
  );
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

describe('BrandIntroSplash', () => {
  it('renders HustPowerLogo + Hust Power typography into document.body portal and auto-dismisses within 2.5s-3.2s', () => {
    vi.useFakeTimers();
    let fakeNow = 10_000;
    const onComplete = vi.fn();

    renderSplash({ nowMs: () => fakeNow, onComplete }, 'vi', true);

    const region = screen.getByRole('region', {
      name: 'Màn hình giới thiệu thương hiệu Hust Power',
    });
    expect(region.parentElement).toBe(document.body);
    expect(region.getAttribute('role')).toBe('region');
    expect(region.querySelector('svg')).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Hust Power' }).textContent).toBe('Hust Power');
    expect(screen.getByRole('button', { name: 'Bỏ qua giới thiệu' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Bỏ qua' })).toBeNull();
    expect(region.querySelector('.pl-loading, .pl-route-loading')).toBeNull();

    act(() => {
      fakeNow += DEFAULT_SPLASH_HOLD_MS;
      vi.advanceTimersByTime(DEFAULT_SPLASH_HOLD_MS);
    });
    expect(window.sessionStorage.getItem(SPLASH_STORAGE_KEY)).toBe('1');
    expect(region.classList.contains('is-exiting')).toBe(true);

    act(() => {
      fakeNow += 320;
      vi.advanceTimersByTime(320);
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole('region', { name: 'Màn hình giới thiệu thương hiệu Hust Power' }),
    ).toBeNull();
  });

  it('skips immediately when sessionStorage flag is already set or disabled is true', () => {
    window.sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');
    renderSplash({}, 'en');
    expect(screen.queryByRole('region')).toBeNull();

    window.sessionStorage.clear();
    const { rerender } = render(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <MotionShell>
            <BrandIntroSplash disabled={false} />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );
    expect(screen.getByRole('region', { name: 'Hust Power brand intro' })).toBeTruthy();

    rerender(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <MotionShell>
            <BrandIntroSplash disabled />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('dismisses via Skip button and Escape key while respecting defaultPrevented', () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();

    renderSplash({ onComplete }, 'ja');
    expect(screen.getByRole('button', { name: 'イントロをスキップ' })).toBeTruthy();

    // Prevented Escape (e.g. from open dropdown/modal) must not close splash
    const preventedEvent = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    preventedEvent.preventDefault();
    window.dispatchEvent(preventedEvent);
    expect(screen.getByRole('region', { name: 'Hust Power ブランドイントロ' })).toBeTruthy();

    // Unprevented Escape dismisses splash immediately and sets sessionStorage
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(window.sessionStorage.getItem(SPLASH_STORAGE_KEY)).toBe('1');
    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('region')).toBeNull();

    // Second run: Skip button
    window.sessionStorage.clear();
    renderSplash({}, 'en');
    fireEvent.click(screen.getByRole('button', { name: 'Skip intro' }));
    expect(window.sessionStorage.getItem(SPLASH_STORAGE_KEY)).toBe('1');
    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('shortens dismissal cleanly under prefers-reduced-motion: reduce', () => {
    vi.useFakeTimers();
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    const onComplete = vi.fn();
    renderSplash({ onComplete }, 'vi');
    expect(screen.getByRole('heading', { name: 'Hust Power' }).textContent).toBe('Hust Power');

    act(() => {
      vi.advanceTimersByTime(REDUCED_MOTION_HOLD_MS);
    });
    expect(window.sessionStorage.getItem(SPLASH_STORAGE_KEY)).toBe('1');
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('T4-17 DOM order & exit duration sync: places frameless splash SVG (>=32x32) before Skip button, removes loading/caro clutter, and syncs --pl-splash-exit-ms', () => {
    vi.useFakeTimers();
    renderSplash({}, 'vi');

    const region = screen.getByRole('region', {
      name: 'Màn hình giới thiệu thương hiệu Hust Power',
    });
    const firstSvg = region.querySelector('svg');
    const skipBtn = screen.getByRole('button', { name: 'Bỏ qua giới thiệu' });
    const stage = region.querySelector('.pl-splash-stage');

    expect(firstSvg).not.toBeNull();
    expect(skipBtn.contains(firstSvg)).toBe(false);
    expect(firstSvg?.classList.contains('pl-splash-logo-svg')).toBe(true);
    expect(firstSvg?.getAttribute('viewBox')).toBe('0 0 128 128');
    expect(firstSvg?.querySelector('rect')).toBeNull();
    expect(Number(firstSvg?.getAttribute('width'))).toBeGreaterThanOrEqual(32);
    expect(Number(firstSvg?.getAttribute('height'))).toBeGreaterThanOrEqual(32);

    expect(region.querySelector('.pl-splash-backdrop-grid')).toBeNull();
    expect(region.querySelector('.pl-splash-progress-track')).toBeNull();
    expect(region.querySelector('.pl-splash-progress-fill')).toBeNull();
    expect(region.querySelector('.pl-splash-badge')).toBeNull();
    expect(region.querySelector('.pl-splash-corner')).toBeNull();
    expect(region.querySelector('.pl-splash-logo-core')).toBeNull();
    expect(region.querySelector('.pl-splash-energy-sweep')).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Hust Power' }).textContent).toBe('Hust Power');

    expect(stage).not.toBeNull();
    expect(
      Boolean(
        stage &&
          (stage.compareDocumentPosition(skipBtn) & Node.DOCUMENT_POSITION_FOLLOWING),
      ),
    ).toBe(true);
    expect(region.style.getPropertyValue('--pl-splash-exit-ms')).toBe(`${NATURAL_EXIT_MS}ms`);

    fireEvent.click(skipBtn);
    expect(region.classList.contains('is-exiting')).toBe(true);
    expect(region.style.getPropertyValue('--pl-splash-exit-ms')).toBe(`${USER_EXIT_MS}ms`);
    act(() => {
      vi.advanceTimersByTime(USER_EXIT_MS);
    });
    expect(screen.queryByRole('region')).toBeNull();
  });
});
