import type { QrEncodingMode, QrErrorCorrectionLevel } from './types.js';

export const ALPHANUMERIC_CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

export const ALIGNMENT_PATTERN_COORDS: readonly (readonly number[])[] = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
  [6, 26, 50, 74],
  [6, 30, 54, 78],
  [6, 30, 56, 82],
  [6, 30, 58, 86],
  [6, 34, 62, 90],
  [6, 28, 50, 72, 94],
  [6, 26, 50, 74, 98],
  [6, 30, 54, 78, 102],
  [6, 28, 54, 80, 106],
  [6, 32, 58, 84, 110],
  [6, 30, 58, 86, 114],
  [6, 34, 62, 90, 118],
  [6, 26, 50, 74, 98, 122],
  [6, 30, 54, 78, 102, 126],
  [6, 26, 52, 78, 104, 130],
  [6, 30, 56, 82, 108, 134],
  [6, 34, 60, 86, 112, 138],
  [6, 30, 58, 86, 114, 142],
  [6, 34, 62, 90, 118, 146],
  [6, 30, 54, 78, 102, 126, 150],
  [6, 24, 50, 76, 102, 128, 154],
  [6, 28, 54, 80, 106, 132, 158],
  [6, 32, 58, 84, 110, 136, 162],
  [6, 26, 54, 82, 110, 138, 166],
  [6, 30, 58, 86, 114, 142, 170],
];

export type RsBlockSpec = readonly [number, number, number, number, number];
type EcBlockMap = Record<QrErrorCorrectionLevel, RsBlockSpec>;

export const RS_BLOCK_TABLE: readonly EcBlockMap[] = [
  { L: [0, 0, 0, 0, 0], M: [0, 0, 0, 0, 0], Q: [0, 0, 0, 0, 0], H: [0, 0, 0, 0, 0] },
  { L: [7, 1, 19, 0, 0], M: [10, 1, 16, 0, 0], Q: [13, 1, 13, 0, 0], H: [17, 1, 9, 0, 0] },
  { L: [10, 1, 34, 0, 0], M: [16, 1, 28, 0, 0], Q: [22, 1, 22, 0, 0], H: [28, 1, 16, 0, 0] },
  { L: [15, 1, 55, 0, 0], M: [26, 1, 44, 0, 0], Q: [18, 2, 17, 0, 0], H: [22, 2, 13, 0, 0] },
  { L: [20, 1, 80, 0, 0], M: [18, 2, 32, 0, 0], Q: [26, 2, 24, 0, 0], H: [16, 4, 9, 0, 0] },
  { L: [26, 1, 108, 0, 0], M: [24, 2, 43, 0, 0], Q: [18, 2, 15, 2, 16], H: [22, 2, 11, 2, 12] },
  { L: [18, 2, 68, 0, 0], M: [16, 4, 27, 0, 0], Q: [24, 4, 19, 0, 0], H: [28, 4, 15, 0, 0] },
  { L: [20, 2, 78, 0, 0], M: [18, 4, 31, 0, 0], Q: [18, 2, 14, 4, 15], H: [26, 4, 13, 1, 14] },
  { L: [24, 2, 97, 0, 0], M: [22, 2, 38, 2, 39], Q: [22, 4, 18, 2, 19], H: [26, 4, 14, 2, 15] },
  { L: [30, 2, 116, 0, 0], M: [22, 3, 36, 2, 37], Q: [20, 4, 16, 4, 17], H: [24, 4, 12, 4, 13] },
  { L: [18, 2, 68, 2, 69], M: [26, 4, 43, 1, 44], Q: [24, 6, 19, 2, 20], H: [28, 6, 15, 2, 16] },
  { L: [20, 4, 81, 0, 0], M: [30, 1, 50, 4, 51], Q: [28, 4, 22, 4, 23], H: [24, 3, 12, 8, 13] },
  { L: [24, 2, 92, 2, 93], M: [22, 6, 36, 2, 37], Q: [26, 4, 20, 6, 21], H: [28, 7, 14, 4, 15] },
  { L: [26, 4, 107, 0, 0], M: [22, 8, 37, 1, 38], Q: [24, 8, 20, 4, 21], H: [22, 12, 11, 4, 12] },
  { L: [30, 3, 115, 1, 116], M: [24, 4, 40, 5, 41], Q: [20, 11, 16, 5, 17], H: [24, 11, 12, 5, 13] },
  { L: [22, 5, 87, 1, 88], M: [24, 5, 41, 5, 42], Q: [30, 5, 24, 7, 25], H: [24, 11, 12, 7, 13] },
  { L: [24, 5, 98, 1, 99], M: [28, 7, 45, 3, 46], Q: [24, 15, 19, 2, 20], H: [30, 3, 15, 13, 16] },
  { L: [28, 1, 107, 5, 108], M: [28, 10, 46, 1, 47], Q: [28, 1, 22, 15, 23], H: [28, 2, 14, 17, 15] },
  { L: [30, 5, 120, 1, 121], M: [26, 9, 43, 4, 44], Q: [28, 17, 22, 1, 23], H: [28, 2, 14, 19, 15] },
  { L: [28, 3, 113, 4, 114], M: [26, 3, 44, 11, 45], Q: [26, 17, 21, 4, 22], H: [26, 9, 13, 16, 14] },
  { L: [28, 3, 107, 5, 108], M: [26, 3, 41, 13, 42], Q: [30, 15, 24, 5, 25], H: [28, 15, 15, 10, 16] },
  { L: [28, 4, 116, 4, 117], M: [26, 17, 42, 0, 0], Q: [28, 17, 22, 6, 23], H: [30, 19, 16, 6, 17] },
  { L: [28, 2, 111, 7, 112], M: [28, 17, 46, 0, 0], Q: [30, 7, 24, 16, 25], H: [24, 34, 13, 0, 0] },
  { L: [30, 4, 121, 5, 122], M: [28, 4, 47, 14, 48], Q: [30, 11, 24, 14, 25], H: [30, 16, 15, 14, 16] },
  { L: [30, 6, 117, 4, 118], M: [28, 6, 45, 14, 46], Q: [30, 11, 24, 16, 25], H: [30, 30, 16, 2, 17] },
  { L: [26, 8, 106, 4, 107], M: [28, 8, 47, 13, 48], Q: [30, 7, 24, 22, 25], H: [30, 22, 15, 13, 16] },
  { L: [28, 10, 114, 2, 115], M: [28, 19, 46, 4, 47], Q: [28, 28, 22, 6, 23], H: [30, 33, 16, 4, 17] },
  { L: [30, 8, 122, 4, 123], M: [28, 22, 45, 3, 46], Q: [30, 8, 23, 26, 24], H: [30, 12, 15, 28, 16] },
  { L: [30, 3, 117, 10, 118], M: [28, 3, 45, 23, 46], Q: [30, 4, 24, 31, 25], H: [30, 11, 15, 31, 16] },
  { L: [30, 7, 116, 7, 117], M: [28, 21, 45, 7, 46], Q: [30, 1, 23, 37, 24], H: [30, 19, 15, 26, 16] },
  { L: [30, 5, 115, 10, 116], M: [28, 19, 47, 10, 48], Q: [30, 15, 24, 25, 25], H: [30, 23, 15, 25, 16] },
  { L: [30, 13, 115, 3, 116], M: [28, 2, 46, 29, 47], Q: [30, 42, 24, 1, 25], H: [30, 23, 15, 28, 16] },
  { L: [30, 17, 115, 0, 0], M: [28, 10, 46, 23, 47], Q: [30, 10, 24, 35, 25], H: [30, 19, 15, 35, 16] },
  { L: [30, 17, 115, 1, 116], M: [28, 14, 46, 21, 47], Q: [30, 29, 24, 19, 25], H: [30, 11, 15, 46, 16] },
  { L: [30, 13, 115, 6, 116], M: [28, 14, 46, 23, 47], Q: [30, 44, 24, 7, 25], H: [30, 59, 16, 1, 17] },
  { L: [30, 12, 121, 7, 122], M: [28, 12, 47, 26, 48], Q: [30, 39, 24, 14, 25], H: [30, 22, 15, 41, 16] },
  { L: [30, 6, 121, 14, 122], M: [28, 6, 47, 34, 48], Q: [30, 46, 24, 10, 25], H: [30, 2, 15, 64, 16] },
  { L: [30, 17, 122, 4, 123], M: [28, 29, 46, 14, 47], Q: [30, 49, 24, 10, 25], H: [30, 24, 15, 46, 16] },
  { L: [30, 4, 122, 18, 123], M: [28, 13, 46, 32, 47], Q: [30, 48, 24, 14, 25], H: [30, 42, 15, 32, 16] },
  { L: [30, 20, 117, 4, 118], M: [28, 40, 47, 7, 48], Q: [30, 43, 24, 22, 25], H: [30, 10, 15, 67, 16] },
  { L: [30, 19, 118, 6, 119], M: [28, 18, 47, 31, 48], Q: [30, 34, 24, 34, 25], H: [30, 20, 15, 61, 16] },
];

export function getCharCountBitLength(version: number, mode: QrEncodingMode): number {
  if (version <= 9) {
    return mode === 'NUMERIC' ? 10 : mode === 'ALPHANUMERIC' ? 9 : 8;
  }
  if (version <= 26) {
    return mode === 'NUMERIC' ? 12 : mode === 'ALPHANUMERIC' ? 11 : 16;
  }
  return mode === 'NUMERIC' ? 14 : mode === 'ALPHANUMERIC' ? 13 : 16;
}

const FORMAT_INFO_DECODE_TABLE: readonly [number, number][] = [
  [0x5412, 0x00], [0x5125, 0x01], [0x5e7c, 0x02], [0x5b4b, 0x03],
  [0x45f9, 0x04], [0x40ce, 0x05], [0x4f97, 0x06], [0x4aa0, 0x07],
  [0x77c4, 0x08], [0x72f3, 0x09], [0x7daa, 0x0a], [0x789d, 0x0b],
  [0x662f, 0x0c], [0x6318, 0x0d], [0x6c41, 0x0e], [0x6976, 0x0f],
  [0x1689, 0x10], [0x13be, 0x11], [0x1ce7, 0x12], [0x19d0, 0x13],
  [0x0762, 0x14], [0x0255, 0x15], [0x0d0c, 0x16], [0x083b, 0x17],
  [0x355f, 0x18], [0x3068, 0x19], [0x3f31, 0x1a], [0x3a06, 0x1b],
  [0x24b4, 0x1c], [0x2183, 0x1d], [0x2eda, 0x1e], [0x2bed, 0x1f],
];

const EC_FROM_BITS: readonly QrErrorCorrectionLevel[] = ['M', 'L', 'H', 'Q'];

function hammingDistance(a: number, b: number): number {
  let x = a ^ b;
  let count = 0;
  while (x !== 0) {
    count += x & 1;
    x >>>= 1;
  }
  return count;
}

export interface DecodedFormatInfo {
  readonly ecLevel: QrErrorCorrectionLevel;
  readonly maskPattern: number;
}

export function decodeFormatBits(rawFormatA: number, rawFormatB: number): DecodedFormatInfo | null {
  let bestDist = 4;
  let bestData = -1;

  for (const [encoded, data] of FORMAT_INFO_DECODE_TABLE) {
    const distA = hammingDistance(rawFormatA, encoded);
    const distB = hammingDistance(rawFormatB, encoded);
    const dist = Math.min(distA, distB);
    if (dist < bestDist) {
      bestDist = dist;
      bestData = data;
      if (dist === 0) {
        break;
      }
    }
  }

  if (bestData < 0) {
    return null;
  }

  const ecBits = (bestData >>> 3) & 0x3;
  const maskPattern = bestData & 0x7;
  const ecLevel = EC_FROM_BITS[ecBits];
  if (!ecLevel) {
    return null;
  }
  return { ecLevel, maskPattern };
}

const VERSION_BCH_TABLE: readonly number[] = (() => {
  const table: number[] = [];
  for (let v = 7; v <= 40; v += 1) {
    let rem = v << 12;
    for (let bit = 17; bit >= 12; bit -= 1) {
      if ((rem & (1 << bit)) !== 0) {
        rem ^= 0x1f25 << (bit - 12);
      }
    }
    table.push((v << 12) | rem);
  }
  return table;
})();

export function decodeVersionBits(rawVersionA: number, rawVersionB: number): number | null {
  let bestDist = 4;
  let bestVersion = -1;
  for (let i = 0; i < VERSION_BCH_TABLE.length; i += 1) {
    const encoded = VERSION_BCH_TABLE[i]!;
    const dist = Math.min(
      hammingDistance(rawVersionA, encoded),
      hammingDistance(rawVersionB, encoded),
    );
    if (dist < bestDist) {
      bestDist = dist;
      bestVersion = i + 7;
      if (dist === 0) {
        break;
      }
    }
  }
  return bestVersion >= 7 ? bestVersion : null;
}
