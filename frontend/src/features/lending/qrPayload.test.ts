import { describe, expect, it } from 'vitest';
import { normalizeParsedQrValue, parsePowerLinkQrPayload } from './qrPayload';

describe('parsePowerLinkQrPayload', () => {
  it('parses canonical powerlink://hold/<pickupCode>/<studentCode> case-insensitively and trims trailing slashes', () => {
    const parsed = parsePowerLinkQrPayload('  POWERLINK://HOLD/pl-0042/20235768/  ');
    expect(parsed).toEqual({
      kind: 'hold',
      raw: 'POWERLINK://HOLD/pl-0042/20235768/',
      pickupCode: 'PL-0042',
      studentCode: '20235768',
    });
    expect(normalizeParsedQrValue(parsed)).toBe('powerlink://hold/PL-0042/20235768');
  });

  it('parses legacy POWERLINK:HOLD:<id>:<pickupCode> format cleanly', () => {
    const parsed = parsePowerLinkQrPayload('powerlink:hold:99:pl-4821');
    expect(parsed).toEqual({
      kind: 'legacy-hold',
      raw: 'powerlink:hold:99:pl-4821',
      holdId: 99,
      pickupCode: 'PL-4821',
    });
    expect(normalizeParsedQrValue(parsed)).toBe('POWERLINK:HOLD:99:PL-4821');
  });

  it('parses bare pickup codes PL-xxxx without falling through to student code', () => {
    const parsed = parsePowerLinkQrPayload('pl-0042');
    expect(parsed).toEqual({
      kind: 'pickup-code',
      raw: 'pl-0042',
      pickupCode: 'PL-0042',
    });
    expect(normalizeParsedQrValue(parsed)).toBe('PL-0042');
  });

  it('parses 8-digit HUST MSSV and valid alphanumeric student codes', () => {
    const mssv = parsePowerLinkQrPayload(' 20235776 ');
    expect(mssv).toEqual({
      kind: 'student',
      raw: '20235776',
      studentCode: '20235776',
    });

    const demo = parsePowerLinkQrPayload('student_demo');
    expect(demo).toEqual({
      kind: 'student',
      raw: 'student_demo',
      studentCode: 'student_demo',
    });
  });

  it('returns unknown for blank or malformed strings', () => {
    expect(parsePowerLinkQrPayload('   ')).toEqual({ kind: 'unknown', raw: '' });
    expect(parsePowerLinkQrPayload('PL-12')).toEqual({ kind: 'unknown', raw: 'PL-12' });
    expect(parsePowerLinkQrPayload('https://example.com/not-powerlink')).toEqual({
      kind: 'unknown',
      raw: 'https://example.com/not-powerlink',
    });
  });
});
