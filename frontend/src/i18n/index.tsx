import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { ApiError } from '../api/problemDetail';
import { en } from './en';
import { ja } from './ja';
import {
  SUPPORTED_LANGUAGES,
  type LanguageCode,
  type TranslationDictionary,
} from './types';
import { vi } from './vi';

export * from './types';
export { vi } from './vi';
export { en } from './en';
export { ja } from './ja';

const STORAGE_KEY = 'powerlink.language';

const DICTIONARIES: Record<LanguageCode, TranslationDictionary> = {
  vi,
  en,
  ja,
};

function isSupportedLanguage(value: string | null): value is LanguageCode {
  return value === 'vi' || value === 'en' || value === 'ja';
}

function readStoredLanguage(): LanguageCode {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (isSupportedLanguage(raw)) {
        return raw;
      }
    }
  } catch {
    // Ignore storage access errors in restricted browser contexts.
  }
  return 'vi';
}

export interface I18nContextValue {
  readonly language: LanguageCode;
  readonly setLanguage: (language: LanguageCode) => void;
  readonly t: TranslationDictionary;
  readonly languages: readonly LanguageCode[];
}

const I18nContext = createContext<I18nContextValue>({
  language: 'vi',
  setLanguage: () => {},
  t: vi,
  languages: SUPPORTED_LANGUAGES,
});

export interface I18nProviderProps {
  readonly initialLanguage?: LanguageCode;
  readonly children: ReactNode;
}

export function I18nProvider({ initialLanguage, children }: I18nProviderProps) {
  const [language, setLanguageState] = useState<LanguageCode>(
    () => initialLanguage ?? readStoredLanguage(),
  );

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
    }
  }, [language]);

  const setLanguage = useCallback((next: LanguageCode) => {
    setLanguageState(next);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY, next);
      }
    } catch {
      // Ignore storage write errors in private/restricted browser contexts.
    }
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({
      language,
      setLanguage,
      t: DICTIONARIES[language],
      languages: SUPPORTED_LANGUAGES,
    }),
    [language, setLanguage],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

export function pickLocalizedName(
  language: LanguageCode,
  item: { readonly nameVi: string; readonly nameEn: string; readonly nameJa: string },
): string {
  switch (language) {
    case 'en':
      return item.nameEn;
    case 'ja':
      return item.nameJa;
    default:
      return item.nameVi;
  }
}

export function pickLocalizedLocationNote(
  language: LanguageCode,
  item: {
    readonly locationNoteVi: string;
    readonly locationNoteEn: string;
    readonly locationNoteJa: string;
  },
): string {
  switch (language) {
    case 'en':
      return item.locationNoteEn;
    case 'ja':
      return item.locationNoteJa;
    default:
      return item.locationNoteVi;
  }
}

const LOCALE_BY_LANGUAGE: Record<LanguageCode, string> = {
  vi: 'vi-VN',
  en: 'en-US',
  ja: 'ja-JP',
};

export function formatLocaleTimestamp(
  iso: string | null | undefined,
  language: LanguageCode,
): string {
  if (!iso) {
    return '';
  }
  const parsedMs = Date.parse(iso);
  if (Number.isNaN(parsedMs)) {
    return iso;
  }
  return new Intl.DateTimeFormat(LOCALE_BY_LANGUAGE[language], {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(parsedMs));
}

export function translateShiftCode(
  t: TranslationDictionary,
  shiftCode: string | null | undefined,
): string {
  if (!shiftCode) {
    return '';
  }
  return (t.shifts.names as Record<string, string>)[shiftCode] ?? shiftCode;
}

export function translateBuildingZone(
  t: TranslationDictionary,
  zone: string | null | undefined,
): string {
  if (!zone) {
    return '';
  }
  return t.campus.buildingZones[zone] ?? zone;
}

export function translateProblemError(t: TranslationDictionary, error: unknown): string {
  if (!(error instanceof ApiError)) {
    return t.problemCodes.NETWORK_ERROR;
  }

  const baseMessage = t.problemCodes[error.code] ?? t.problemCodes.UNEXPECTED_RESPONSE;
  const parts: string[] = [baseMessage];

  if (error.code === 'RATE_LIMIT_EXCEEDED' && error.retryAfterSeconds !== undefined) {
    parts.push(t.problemCodes.rateLimitRetryAfter(error.retryAfterSeconds));
  }

  if (error.code === 'VALIDATION_ERROR' && error.violations.length > 0) {
    parts.push(t.problemCodes.validationFieldCount(error.violations.length));
  }

  return parts.join(' ');
}
