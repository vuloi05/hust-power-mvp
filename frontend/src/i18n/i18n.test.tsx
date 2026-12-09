import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiError } from '../api/problemDetail';
import { en } from './en';
import {
  I18nProvider,
  translateBuildingZone,
  translateProblemError,
  translateShiftCode,
  useI18n,
  vi as viDict,
} from './index';
import { ja } from './ja';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.lang = 'vi';
});

const EMOJI_PATTERN = /\p{Extended_Pictographic}/u;

function collectStringLeaves(node: unknown, path = ''): Array<{ path: string; value: string }> {
  if (typeof node === 'string') {
    return [{ path, value: node }];
  }
  if (Array.isArray(node)) {
    return node.flatMap((item, index) => collectStringLeaves(item, `${path}[${index}]`));
  }
  if (typeof node === 'object' && node !== null) {
    return Object.entries(node).flatMap(([key, val]) =>
      collectStringLeaves(val, path ? `${path}.${key}` : key),
    );
  }
  return [];
}

function LanguageProbe() {
  const { language, setLanguage, t } = useI18n();
  return (
    <div>
      <span data-testid="lang-code">{language}</span>
      <span data-testid="tab-label">{t.nav.tabOutletMap}</span>
      <button type="button" onClick={() => setLanguage('en')}>
        EN
      </button>
      <button type="button" onClick={() => setLanguage('ja')}>
        JA
      </button>
    </div>
  );
}

describe('Trilingual i18n', () => {
  it('defaults to vi, updates <html lang> and localStorage when switching languages', () => {
    render(
      <I18nProvider>
        <LanguageProbe />
      </I18nProvider>,
    );

    expect(screen.getByTestId('lang-code').textContent).toBe('vi');
    expect(screen.getByTestId('tab-label').textContent).toBe('Bản đồ ổ điện');
    expect(document.documentElement.lang).toBe('vi');

    fireEvent.click(screen.getByRole('button', { name: 'EN' }));
    expect(screen.getByTestId('lang-code').textContent).toBe('en');
    expect(screen.getByTestId('tab-label').textContent).toBe('Outlet Map');
    expect(document.documentElement.lang).toBe('en');
    expect(window.localStorage.getItem('powerlink.language')).toBe('en');

    fireEvent.click(screen.getByRole('button', { name: 'JA' }));
    expect(screen.getByTestId('lang-code').textContent).toBe('ja');
    expect(screen.getByTestId('tab-label').textContent).toBe('電源マップ');
    expect(document.documentElement.lang).toBe('ja');
    expect(window.localStorage.getItem('powerlink.language')).toBe('ja');
  });

  it('maintains full non-empty key parity and zero emojis across vi, en, and ja', () => {
    const dictionaries = [
      { code: 'vi', dict: viDict },
      { code: 'en', dict: en },
      { code: 'ja', dict: ja },
    ] as const;

    const viLeaves = collectStringLeaves(viDict).map((entry) => entry.path);
    for (const { code, dict } of dictionaries) {
      const leaves = collectStringLeaves(dict);
      expect(leaves.map((entry) => entry.path), `Key parity mismatch for ${code}`).toEqual(viLeaves);
      for (const leaf of leaves) {
        expect(leaf.value.trim().length, `Empty string at ${code}.${leaf.path}`).toBeGreaterThan(0);
        expect(EMOJI_PATTERN.test(leaf.value), `Emoji detected at ${code}.${leaf.path}`).toBe(
          false,
        );
      }
    }
  });

  it('localizes ProblemDetail codes including 429 retryAfter and validation violation count', () => {
    const rateLimitError = new ApiError({
      status: 429,
      code: 'RATE_LIMIT_EXCEEDED',
      retryAfterSeconds: 12,
    });
    const validationError = new ApiError({
      status: 400,
      code: 'VALIDATION_ERROR',
      violations: [{ field: 'studentCode', message: 'invalid' }],
    });

    expect(translateProblemError(viDict, rateLimitError)).toContain('12 giây');
    expect(translateProblemError(en, rateLimitError)).toContain('12 seconds');
    expect(translateProblemError(ja, rateLimitError)).toContain('12秒');

    expect(translateProblemError(viDict, validationError)).toContain('1 trường dữ liệu');
    expect(translateProblemError(en, validationError)).toContain('1 field(s)');
    expect(translateProblemError(ja, validationError)).toContain('1件');

    const invalidResetError = new ApiError({ status: 400, code: 'INVALID_RESET_CODE' });
    const mailDeliveryError = new ApiError({ status: 503, code: 'MAIL_DELIVERY_FAILED' });
    const passwordSetupRequiredError = new ApiError({
      status: 409,
      code: 'PASSWORD_SETUP_REQUIRED',
    });
    const notAcceptableError = new ApiError({ status: 406, code: 'NOT_ACCEPTABLE' });
    const unsupportedMediaTypeError = new ApiError({ status: 415, code: 'UNSUPPORTED_MEDIA_TYPE' });
    for (const dict of [viDict, en, ja]) {
      expect(translateProblemError(dict, invalidResetError)).toBe(dict.problemCodes.INVALID_RESET_CODE);
      expect(translateProblemError(dict, mailDeliveryError)).toBe(dict.problemCodes.MAIL_DELIVERY_FAILED);
      expect(translateProblemError(dict, passwordSetupRequiredError)).toBe(
        dict.problemCodes.PASSWORD_SETUP_REQUIRED,
      );
      expect(translateProblemError(dict, notAcceptableError)).toBe(dict.problemCodes.NOT_ACCEPTABLE);
      expect(translateProblemError(dict, unsupportedMediaTypeError)).toBe(
        dict.problemCodes.UNSUPPORTED_MEDIA_TYPE,
      );
    }
  });

  it('translates all 6 shift codes, all 8 HUST building zones, and M6 mobile/2D keys across vi/en/ja', () => {
    const shiftCodes = ['CA_1', 'CA_2', 'CA_3', 'CA_4', 'SELF_STUDY', 'BETWEEN_SHIFTS'] as const;
    const zones = [
      'TA_QUANG_BUU_AXIS',
      'WEST_LECTURE',
      'CENTRAL_NORTH',
      'EAST_LECTURE',
      'SOUTHEAST_LECTURE',
      'SOUTHEAST_CORNER',
      'NORTHEAST',
      'SOUTHWEST',
    ] as const;

    for (const dict of [viDict, en, ja]) {
      for (const code of shiftCodes) {
        const label = translateShiftCode(dict, code);
        expect(label).not.toBe(code);
        expect(label.trim().length).toBeGreaterThan(0);
        expect(EMOJI_PATTERN.test(label)).toBe(false);
      }
      for (const zone of zones) {
        const label = translateBuildingZone(dict, zone);
        expect(label).not.toBe(zone);
        expect(label.trim().length).toBeGreaterThan(0);
        expect(EMOJI_PATTERN.test(label)).toBe(false);
      }
      expect(dict.outletMap.pinnedBarMobileDesk('A2', 'D9-306')).toContain('A2');
      expect(dict.outletMap.pinnedBarMobileCountdown('01:15:00')).toContain('01:15:00');
      expect(dict.spatial.controls.expandStage2d).toContain('2D');
      expect(dict.spatial.controls.collapseStage2d).toContain('2D');
      expect(dict.outletMap.closeInspectorBackdrop).not.toBe(dict.common.close);
      expect(dict.admin.reports.noOutletInvariantNote).not.toContain('NO_OUTLET');
      expect(dict.lending.qrCaption).not.toMatch(/10 giây|10-second|10秒/);
      expect(dict.auth.usernamePlaceholder).not.toMatch(/staff_d9|admin_hust/);
      expect(dict.auth.studentCodePlaceholder).not.toMatch(/staff_d9|admin_hust/);
      expect(dict.auth.emailPlaceholder).not.toMatch(/staff_d9|admin_hust/);
      expect(dict.auth.forgotIdentifierPlaceholder).not.toMatch(/staff_d9|admin_hust/);
      expect(dict.auth.pageSubtitle).not.toMatch(/staff_d9|admin_hust/);
    }

    expect(viDict.outletMap.roomSearchPlaceholder).toBe('VD: D9-306');
    expect(en.outletMap.roomSearchPlaceholder).toBe('e.g. D9-306');
    expect(ja.outletMap.roomSearchPlaceholder).toBe('例: D9-306');
    expect(en.spatial.blueprint.groundPlinthLabel).toBe('GROUND PLINTH · F1');
  });
});
