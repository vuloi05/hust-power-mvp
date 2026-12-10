import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, type LanguageCode } from '../../i18n';
import { en } from '../../i18n/en';
import { ja } from '../../i18n/ja';
import { vi as viDict } from '../../i18n/vi';
import { SseSupersededNotice } from './SseSupersededNotice';

const EMOJI_PATTERN = /\p{Extended_Pictographic}/u;

const LOCALE_DICTS = {
  vi: viDict,
  en,
  ja,
} as const;

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.lang = 'vi';
});

describe('SseSupersededNotice', () => {
  it('renders nothing when isSuperseded is false', () => {
    render(
      <I18nProvider initialLanguage="vi">
        <SseSupersededNotice isSuperseded={false} onReconnect={vi.fn()} />
      </I18nProvider>,
    );

    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByTestId('sse-superseded-notice')).toBeNull();
  });

  it.each(['vi', 'en', 'ja'] as const)(
    'renders accessible role="status" notice with zero emojis in %s locale',
    (locale: LanguageCode) => {
      const dict = LOCALE_DICTS[locale];
      const { container } = render(
        <I18nProvider initialLanguage={locale}>
          <SseSupersededNotice isSuperseded onReconnect={vi.fn()} />
        </I18nProvider>,
      );

      const status = screen.getByRole('status', { name: dict.lending.sseSupersededRegionAria });
      expect(status).toBeTruthy();
      expect(status.getAttribute('aria-live')).toBe('polite');
      expect(status.getAttribute('data-testid')).toBe('sse-superseded-notice');
      expect(status.textContent).toContain(dict.lending.sseSupersededMessage);

      const reconnectBtn = screen.getByRole('button', { name: dict.lending.sseReconnectButton });
      expect(reconnectBtn).toBeTruthy();
      expect(reconnectBtn.getAttribute('data-testid')).toBe('sse-superseded-reconnect');

      const textContent = container.textContent ?? '';
      expect(EMOJI_PATTERN.test(textContent)).toBe(false);
    },
  );

  it('invokes onReconnect once on click and hides automatically when re-rendered with isSuperseded=false', () => {
    const onReconnect = vi.fn();
    const { rerender } = render(
      <I18nProvider initialLanguage="en">
        <SseSupersededNotice isSuperseded onReconnect={onReconnect} />
      </I18nProvider>,
    );

    const reconnectBtn = screen.getByTestId('sse-superseded-reconnect');
    fireEvent.click(reconnectBtn);
    expect(onReconnect).toHaveBeenCalledTimes(1);

    rerender(
      <I18nProvider initialLanguage="en">
        <SseSupersededNotice isSuperseded={false} onReconnect={onReconnect} />
      </I18nProvider>,
    );

    expect(screen.queryByTestId('sse-superseded-notice')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });
});
