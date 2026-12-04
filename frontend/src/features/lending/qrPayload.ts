import { isValidStudentCode } from '../../api';

export type ParsedQrScan =
  | {
      readonly kind: 'hold';
      readonly raw: string;
      readonly pickupCode: string;
      readonly studentCode: string;
    }
  | {
      readonly kind: 'legacy-hold';
      readonly raw: string;
      readonly holdId?: number;
      readonly pickupCode: string;
    }
  | {
      readonly kind: 'pickup-code';
      readonly raw: string;
      readonly pickupCode: string;
    }
  | {
      readonly kind: 'student';
      readonly raw: string;
      readonly studentCode: string;
    }
  | {
      readonly kind: 'unknown';
      readonly raw: string;
    };

const CANONICAL_HOLD_REGEX = /^powerlink:\/\/hold\/([^/\s]+)\/([^/\s]+)\/*$/i;
const LEGACY_HOLD_WITH_ID_REGEX = /^powerlink:hold:(\d+):([A-Za-z0-9-]+)$/i;
const LEGACY_HOLD_NO_ID_REGEX = /^powerlink:hold:([A-Za-z0-9-]+)$/i;
const PICKUP_CODE_REGEX = /^PL-\d{3,}$/i;
const ANY_PL_PREFIX_REGEX = /^PL-\d+$/i;

export function parsePowerLinkQrPayload(raw: string): ParsedQrScan {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { kind: 'unknown', raw: '' };
  }

  const canonicalMatch = CANONICAL_HOLD_REGEX.exec(trimmed);
  if (canonicalMatch) {
    const pickupCode = (canonicalMatch[1] ?? '').trim().toUpperCase();
    const studentCode = (canonicalMatch[2] ?? '').trim();
    if (pickupCode.length > 0 && studentCode.length > 0) {
      return {
        kind: 'hold',
        raw: trimmed,
        pickupCode,
        studentCode,
      };
    }
  }

  const legacyWithIdMatch = LEGACY_HOLD_WITH_ID_REGEX.exec(trimmed);
  if (legacyWithIdMatch) {
    const holdId = Number(legacyWithIdMatch[1]);
    const pickupCode = (legacyWithIdMatch[2] ?? '').trim().toUpperCase();
    return {
      kind: 'legacy-hold',
      raw: trimmed,
      holdId: Number.isSafeInteger(holdId) && holdId > 0 ? holdId : undefined,
      pickupCode,
    };
  }

  const legacyNoIdMatch = LEGACY_HOLD_NO_ID_REGEX.exec(trimmed);
  if (legacyNoIdMatch) {
    const pickupCode = (legacyNoIdMatch[1] ?? '').trim().toUpperCase();
    return {
      kind: 'legacy-hold',
      raw: trimmed,
      pickupCode,
    };
  }

  if (PICKUP_CODE_REGEX.test(trimmed)) {
    return {
      kind: 'pickup-code',
      raw: trimmed,
      pickupCode: trimmed.toUpperCase(),
    };
  }

  if (!ANY_PL_PREFIX_REGEX.test(trimmed) && isValidStudentCode(trimmed)) {
    return {
      kind: 'student',
      raw: trimmed,
      studentCode: trimmed,
    };
  }

  return {
    kind: 'unknown',
    raw: trimmed,
  };
}

export function normalizeParsedQrValue(parsed: ParsedQrScan): string {
  switch (parsed.kind) {
    case 'hold':
      return `powerlink://hold/${parsed.pickupCode}/${parsed.studentCode}`;
    case 'legacy-hold':
      return parsed.holdId !== undefined
        ? `POWERLINK:HOLD:${parsed.holdId}:${parsed.pickupCode}`
        : `POWERLINK:HOLD:${parsed.pickupCode}`;
    case 'pickup-code':
      return parsed.pickupCode;
    case 'student':
      return parsed.studentCode;
    case 'unknown':
      return parsed.raw;
  }
}
