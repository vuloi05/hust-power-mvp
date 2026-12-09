import fs from 'node:fs';
import path from 'node:path';
import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClockProvider } from '../../config/clock';
import { I18nProvider, type LanguageCode } from '../../i18n';
import { MotionShell } from '../Layout';
import {
  BrandIntroSplash,
  DEFAULT_SPLASH_HOLD_MS,
  NATURAL_EXIT_MS,
  SPLASH_STORAGE_KEY,
  hasActiveBrandSplash,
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
  it('renders non-blocking aria-hidden splash into document.body portal without skip button and auto-dismisses promptly', () => {
    vi.useFakeTimers();
    let fakeNow = 10_000;
    const onComplete = vi.fn();

    renderSplash({ nowMs: () => fakeNow, onComplete }, 'vi', true);

    const overlay = document.body.querySelector('.pl-splash-overlay') as HTMLElement | null;
    expect(overlay).not.toBeNull();
    expect(overlay?.parentElement).toBe(document.body);
    expect(overlay?.getAttribute('aria-hidden')).toBe('true');
    expect(overlay?.style.pointerEvents).toBe('none');
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(overlay?.querySelector('.pl-splash-skip-btn')).toBeNull();
    expect(overlay?.querySelector('svg')).not.toBeNull();
    expect(overlay?.querySelector('.pl-splash-wordmark')?.textContent).toBe('Hust Power');
    expect(overlay?.querySelector('.pl-loading, .pl-route-loading')).toBeNull();

    act(() => {
      fakeNow += DEFAULT_SPLASH_HOLD_MS;
      vi.advanceTimersByTime(DEFAULT_SPLASH_HOLD_MS);
    });
    expect(window.sessionStorage.getItem(SPLASH_STORAGE_KEY)).toBe('1');
    expect(overlay?.classList.contains('is-exiting')).toBe(true);
    expect(onComplete).not.toHaveBeenCalled();

    act(() => {
      fakeNow += NATURAL_EXIT_MS;
      vi.advanceTimersByTime(NATURAL_EXIT_MS);
    });
    expect(DEFAULT_SPLASH_HOLD_MS + NATURAL_EXIT_MS).toBe(3020);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('.pl-splash-overlay')).toBeNull();
  });

  it('skips immediately when sessionStorage flag is already set or disabled is true', () => {
    window.sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');
    const onComplete = vi.fn();
    renderSplash({ onComplete }, 'en');
    expect(document.body.querySelector('.pl-splash-overlay')).toBeNull();
    expect(onComplete).not.toHaveBeenCalled();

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
    expect(document.body.querySelector('.pl-splash-overlay')).not.toBeNull();

    rerender(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <MotionShell>
            <BrandIntroSplash disabled />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );
    expect(document.body.querySelector('.pl-splash-overlay')).toBeNull();
  });

  it('never traps focus, never blocks Escape key events, and reports non-blocking status', () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();

    render(
      <ClockProvider>
        <I18nProvider initialLanguage="ja">
          <MotionShell>
            <button type="button">Underlying control</button>
            <BrandIntroSplash onComplete={onComplete} />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    const underlyingBtn = screen.getByRole('button', { name: 'Underlying control' });
    underlyingBtn.focus();
    expect(document.activeElement).toBe(underlyingBtn);
    expect(hasActiveBrandSplash()).toBe(false);

    const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    window.dispatchEvent(escapeEvent);
    expect(escapeEvent.defaultPrevented).toBe(false);
    expect(document.body.querySelector('.pl-splash-overlay')).not.toBeNull();

    act(() => {
      vi.advanceTimersByTime(DEFAULT_SPLASH_HOLD_MS + NATURAL_EXIT_MS);
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('.pl-splash-overlay')).toBeNull();
  });

  it('does not render at all under prefers-reduced-motion: reduce and immediately marks sessionStorage and calls onComplete', () => {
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
    renderSplash({ onComplete }, 'vi', true);

    expect(document.body.querySelector('.pl-splash-overlay')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(window.sessionStorage.getItem(SPLASH_STORAGE_KEY)).toBe('1');
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('dismisses immediately when prefers-reduced-motion changes to reduce mid-splash', () => {
    vi.useFakeTimers();
    let listener: ((event: MediaQueryListEvent) => void) | null = null;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: (_type: string, cb: (event: MediaQueryListEvent) => void) => {
          listener = cb;
        },
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    const onComplete = vi.fn();
    renderSplash({ onComplete }, 'en');
    expect(document.body.querySelector('.pl-splash-overlay')).not.toBeNull();

    act(() => {
      listener?.({ matches: true } as MediaQueryListEvent);
    });
    expect(document.body.querySelector('.pl-splash-overlay')).toBeNull();
    expect(window.sessionStorage.getItem(SPLASH_STORAGE_KEY)).toBe('1');
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('enforces pointer-events: none in CSS, removes skip button styles, preserves exit CSS token, and omits legacy clutter', () => {
    const cssPath = path.resolve(process.cwd(), 'src/components/BrandSplash/brandIntroSplash.css');
    const brandSplashCss = fs.readFileSync(cssPath, 'utf8').replace(/\r\n/g, '\n');

    expect(brandSplashCss).toMatch(/\.pl-splash-overlay\s*\{[^}]*pointer-events:\s*none;/s);
    expect(brandSplashCss).not.toContain('.pl-splash-skip-btn');
    expect(brandSplashCss).toContain('--pl-splash-exit-ms: 320ms;');
    expect(brandSplashCss).toContain('var(--pl-splash-exit-ms)');

    vi.useFakeTimers();
    renderSplash({}, 'vi');

    const overlay = document.body.querySelector('.pl-splash-overlay') as HTMLElement | null;
    expect(overlay).not.toBeNull();
    const logoSvg = overlay?.querySelector('svg') ?? null;

    expect(logoSvg).not.toBeNull();
    expect(logoSvg?.classList.contains('pl-splash-logo-svg')).toBe(true);
    expect(logoSvg?.getAttribute('viewBox')).toBe('0 0 128 128');
    expect(logoSvg?.querySelector('rect')).toBeNull();
    expect(Number(logoSvg?.getAttribute('width'))).toBeGreaterThanOrEqual(32);
    expect(Number(logoSvg?.getAttribute('height'))).toBeGreaterThanOrEqual(32);

    expect(overlay?.querySelector('.pl-splash-backdrop-grid')).toBeNull();
    expect(overlay?.querySelector('.pl-splash-progress-track')).toBeNull();
    expect(overlay?.querySelector('.pl-splash-progress-fill')).toBeNull();
    expect(overlay?.querySelector('.pl-splash-badge')).toBeNull();
    expect(overlay?.querySelector('.pl-splash-corner')).toBeNull();
    expect(overlay?.querySelector('.pl-splash-logo-core')).toBeNull();
    expect(overlay?.querySelector('.pl-splash-energy-sweep')).not.toBeNull();
    expect(overlay?.style.getPropertyValue('--pl-splash-exit-ms')).toBe(`${NATURAL_EXIT_MS}ms`);
  });
});
