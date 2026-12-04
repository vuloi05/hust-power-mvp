import jsQR from 'jsqr';
import { describe, expect, it } from 'vitest';
import {
  buildQrSvgPath,
  encodeQrMatrix,
  encodeQrSvgMarkup,
  renderQrToImageData,
  type QrErrorCorrectionLevel,
  type QrMaskPattern,
} from '../index.js';
import {
  ALIGNMENT_PATTERN_COORDS,
  REMAINDER_BITS_BY_VERSION,
  RS_BLOCK_TABLE,
} from '../tables.js';

function decodeWithJsQr(text: string, ecLevel: QrErrorCorrectionLevel, maskPattern?: QrMaskPattern): string {
  const matrix = encodeQrMatrix(text, {
    ecLevel,
    ...(maskPattern !== undefined ? { maskPattern } : {}),
  });
  const img = renderQrToImageData(matrix, 6);
  const decoded = jsQR(img.data, img.width, img.height);
  if (!decoded) {
    throw new Error(`jsQR failed to decode "${text}" (v=${matrix.version}, ec=${ecLevel}, mask=${matrix.maskPattern})`);
  }
  return decoded.data;
}

describe('@hust-power/qr-encoder', () => {
  it('matches exact ISO/IEC 18004 module geometry across all 40 versions and 4 EC levels', () => {
    const levels: readonly QrErrorCorrectionLevel[] = ['L', 'M', 'Q', 'H'];
    for (let version = 1; version <= 40; version += 1) {
      const size = 4 * version + 17;
      const alignCount = ALIGNMENT_PATTERN_COORDS[version]!.length;
      // Compute total data+EC bits directly from non-overlapping function regions
      const grid = new Uint8Array(size * size);
      const mark = (r: number, c: number) => {
        if (r >= 0 && r < size && c >= 0 && c < size) {
          grid[r * size + c] = 1;
        }
      };
      for (let r = 0; r < 8; r += 1) {
        for (let c = 0; c < 8; c += 1) {
          mark(r, c);
          mark(r, size - 1 - c);
          mark(size - 1 - r, c);
        }
      }
      for (let i = 8; i < size - 8; i += 1) {
        mark(6, i);
        mark(i, 6);
      }
      for (const r of ALIGNMENT_PATTERN_COORDS[version]!) {
        for (const c of ALIGNMENT_PATTERN_COORDS[version]!) {
          if (!(r <= 8 && c <= 8) && !(r <= 8 && c >= size - 9) && !(r >= size - 9 && c <= 8)) {
            for (let dr = -2; dr <= 2; dr += 1) {
              for (let dc = -2; dc <= 2; dc += 1) {
                mark(r + dr, c + dc);
              }
            }
          }
        }
      }
      for (let i = 0; i <= 8; i += 1) {
        mark(8, i);
        mark(i, 8);
      }
      for (let i = size - 8; i < size; i += 1) {
        mark(8, i);
        mark(i, 8);
      }
      if (version >= 7) {
        for (let a = 0; a < 6; a += 1) {
          for (let b = size - 11; b < size - 8; b += 1) {
            mark(a, b);
            mark(b, a);
          }
        }
      }
      let dataModules = 0;
      for (let i = 0; i < grid.length; i += 1) {
        if (grid[i] === 0) {
          dataModules += 1;
        }
      }
      const expectedCodewords = Math.floor(dataModules / 8);
      const expectedRemainder = dataModules % 8;
      expect(REMAINDER_BITS_BY_VERSION[version]).toBe(expectedRemainder);
      void alignCount;

      for (const ec of levels) {
        const [ecPerBlock, g1Count, g1Data, g2Count, g2Data] = RS_BLOCK_TABLE[version]![ec];
        const total =
          g1Count * (g1Data + ecPerBlock) + g2Count * (g2Data + ecPerBlock);
        expect(total).toBe(expectedCodewords);
      }
    }
  });

  it('cross-validates against jsQR for PowerLink payloads, Numeric, Alphanumeric, and UTF-8 vi/ja', () => {
    const payloads = [
      '20235776',
      '20235768',
      'PL-0042',
      'powerlink://hold/PL-0042/20235768',
      'POWERLINK:HOLD:17:PL-0042',
      'HTTPS://HUSTPOWER.ID.VN/LENDING?COUNTER=D9-T1',
      'Đại học Bách khoa Hà Nội - Cổng Trần Đại Nghĩa',
      '東京工業大学 電源貸出システム 100W',
      '0123456789'.repeat(12),
      'ABC-123/456:789 '.repeat(8),
      'Mixed 1234567890 UTF-8 Tiếng Việt & 日本語 payload with symbols !@#$%^&*()',
    ];

    const levels: readonly QrErrorCorrectionLevel[] = ['L', 'M', 'Q', 'H'];
    for (const payload of payloads) {
      for (const ec of levels) {
        expect(decodeWithJsQr(payload, ec)).toBe(payload);
      }
    }
  });

  it('cross-validates all 8 mask patterns explicitly', () => {
    const masks: readonly QrMaskPattern[] = [0, 1, 2, 3, 4, 5, 6, 7];
    for (const mask of masks) {
      expect(decodeWithJsQr('powerlink://hold/PL-0042/20235768', 'M', mask)).toBe(
        'powerlink://hold/PL-0042/20235768',
      );
      // Also test version >= 7 with explicit mask to verify 18-bit version info
      const v8Payload = 'HUST-POWER-V8-CHECK-'.repeat(10);
      expect(decodeWithJsQr(v8Payload, 'H', mask)).toBe(v8Payload);
    }
  });

  it('supports Versions 1 through 40 including large multi-block payloads', () => {
    for (const targetVersion of [1, 2, 5, 7, 10, 15, 22, 30, 40]) {
      const m = encodeQrMatrix('20235776', {
        ecLevel: 'M',
        minVersion: targetVersion,
        maxVersion: targetVersion,
      });
      expect(m.version).toBe(targetVersion);
      expect(m.size).toBe(4 * targetVersion + 17);
      const img = renderQrToImageData(m, 4);
      const decoded = jsQR(img.data, img.width, img.height);
      expect(decoded?.data).toBe('20235776');
    }

    // Near max capacity Version 40 Byte L (~2953 bytes)
    const huge = 'hust-20235776-'.repeat(205);
    const m40 = encodeQrMatrix(huge, { ecLevel: 'L' });
    expect(m40.version).toBe(40);
    const img40 = renderQrToImageData(m40, 3);
    expect(jsQR(img40.data, img40.width, img40.height)?.data).toBe(huge);
  });

  it('builds merged-run SVG paths and enforces quietZone >= 4 on SVG markup', () => {
    const matrix = encodeQrMatrix('powerlink://hold/PL-0042/20235768');
    expect(matrix.quietZone).toBe(4);
    const { viewBoxSize, pathData } = buildQrSvgPath(matrix);
    expect(viewBoxSize).toBe(matrix.size + 8);
    expect(pathData.startsWith('M4 4h7v1h-7z')).toBe(true);

    const svg = encodeQrSvgMarkup('20235776', { quietZone: 1, sizePx: 180 });
    expect(svg).toContain('viewBox="0 0 29 29"');
    expect(svg).toContain('width="180" height="180"');
    expect(svg).toContain('shape-rendering="crispEdges"');

    // encodeQrMatrix allows quietZone override < 4 for synthetic stress tests
    const tight = encodeQrMatrix('20235776', { quietZone: 2 });
    expect(tight.quietZone).toBe(2);
    expect(buildQrSvgPath(tight).viewBoxSize).toBe(tight.size + 4);
  });

  it('rejects invalid inputs with descriptive RangeError', () => {
    expect(() => encodeQrMatrix('')).toThrow(RangeError);
    expect(() => encodeQrMatrix('abc', { quietZone: -1 })).toThrow(RangeError);
    expect(() => encodeQrMatrix('abc', { minVersion: 0 })).toThrow(RangeError);
    expect(() => encodeQrMatrix('abc', { minVersion: 5, maxVersion: 3 })).toThrow(RangeError);
    expect(() => encodeQrMatrix('A'.repeat(3000), { ecLevel: 'H' })).toThrow(RangeError);
    expect(() => encodeQrSvgMarkup('abc', { quietZone: -1 })).toThrow(RangeError);
    const m = encodeQrMatrix('20235776');
    expect(() => renderQrToImageData(m, 0)).toThrow(RangeError);
  });
});
