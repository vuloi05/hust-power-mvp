import { rsComputeRemainder } from './gf256.js';
import {
  ALPHANUMERIC_CHARSET,
  RS_BLOCK_TABLE,
  REMAINDER_BITS_BY_VERSION,
  getCharCountBitLength,
  getDataCodewordsCapacity,
} from './tables.js';
import type { QrEncodingMode, QrErrorCorrectionLevel } from './types.js';

function encodeCodePointUtf8(ch: string): Uint8Array {
  const cp = ch.codePointAt(0) ?? 0xfffd;
  if (cp >= 0xd800 && cp <= 0xdfff) {
    return new Uint8Array([0xef, 0xbf, 0xbd]);
  }
  if (cp <= 0x7f) {
    return new Uint8Array([cp]);
  }
  if (cp <= 0x7ff) {
    return new Uint8Array([0xc0 | (cp >>> 6), 0x80 | (cp & 0x3f)]);
  }
  if (cp <= 0xffff) {
    return new Uint8Array([
      0xe0 | (cp >>> 12),
      0x80 | ((cp >>> 6) & 0x3f),
      0x80 | (cp & 0x3f),
    ]);
  }
  return new Uint8Array([
    0xf0 | (cp >>> 18),
    0x80 | ((cp >>> 12) & 0x3f),
    0x80 | ((cp >>> 6) & 0x3f),
    0x80 | (cp & 0x3f),
  ]);
}

const ALPHANUMERIC_MAP = new Map<string, number>();
for (let i = 0; i < ALPHANUMERIC_CHARSET.length; i += 1) {
  ALPHANUMERIC_MAP.set(ALPHANUMERIC_CHARSET[i] ?? '', i);
}

interface TextToken {
  readonly numericDigit: number; // -1 if not numeric
  readonly alphaValue: number; // -1 if not alphanumeric
  readonly utf8Bytes: Uint8Array;
}

export interface EncodedSegment {
  readonly mode: QrEncodingMode;
  readonly count: number;
  readonly values: readonly number[];
}

function tokenizeText(text: string): TextToken[] {
  const tokens: TextToken[] = [];
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    const numericDigit = ch.length === 1 && code >= 48 && code <= 57 ? code - 48 : -1;
    const alphaValue = ch.length === 1 ? (ALPHANUMERIC_MAP.get(ch) ?? -1) : -1;
    const utf8Bytes = encodeCodePointUtf8(ch);
    tokens.push({ numericDigit, alphaValue, utf8Bytes });
  }
  return tokens;
}

type TierRepVersion = 1 | 10 | 27;

interface SegmentRun {
  readonly mode: QrEncodingMode;
  readonly startToken: number;
  readonly endToken: number;
}

// 6-state DP:
// 0: NUMERIC (len % 3 === 1), 1: NUMERIC (len % 3 === 2), 2: NUMERIC (len % 3 === 0)
// 3: ALPHANUMERIC (len % 2 === 1), 4: ALPHANUMERIC (len % 2 === 0)
// 5: BYTE
const STATE_TO_MODE: readonly QrEncodingMode[] = [
  'NUMERIC',
  'NUMERIC',
  'NUMERIC',
  'ALPHANUMERIC',
  'ALPHANUMERIC',
  'BYTE',
];

function findOptimalSegmentation(
  tokens: readonly TextToken[],
  repVersion: TierRepVersion,
): { readonly totalBits: number; readonly runs: readonly SegmentRun[] } {
  const n = tokens.length;
  const inf = Number.POSITIVE_INFINITY;
  const numHeader = 4 + getCharCountBitLength(repVersion, 'NUMERIC');
  const alphaHeader = 4 + getCharCountBitLength(repVersion, 'ALPHANUMERIC');
  const byteHeader = 4 + getCharCountBitLength(repVersion, 'BYTE');

  const prevState = new Int8Array(n * 6).fill(-1);
  let dp = [inf, inf, inf, inf, inf, inf];

  const first = tokens[0]!;
  if (first.numericDigit >= 0) {
    dp[0] = numHeader + 4;
  }
  if (first.alphaValue >= 0) {
    dp[3] = alphaHeader + 6;
  }
  dp[5] = byteHeader + first.utf8Bytes.length * 8;

  for (let i = 1; i < n; i += 1) {
    const tok = tokens[i]!;
    const next = [inf, inf, inf, inf, inf, inf];
    let minPrevCost = inf;
    let minPrevIdx = -1;
    for (let s = 0; s < 6; s += 1) {
      const c = dp[s]!;
      if (c < minPrevCost) {
        minPrevCost = c;
        minPrevIdx = s;
      }
    }

    if (tok.numericDigit >= 0) {
      // Continue numeric run
      const c1 = dp[0]! + 3;
      if (c1 < next[1]!) {
        next[1] = c1;
        prevState[i * 6 + 1] = 0;
      }
      const c2 = dp[1]! + 3;
      if (c2 < next[2]!) {
        next[2] = c2;
        prevState[i * 6 + 2] = 1;
      }
      const cont0 = dp[2]! + 4;
      const start0 = minPrevCost + numHeader + 4;
      if (cont0 <= start0) {
        next[0] = cont0;
        prevState[i * 6 + 0] = 2;
      } else {
        next[0] = start0;
        prevState[i * 6 + 0] = minPrevIdx;
      }
    }

    if (tok.alphaValue >= 0) {
      const c4 = dp[3]! + 5;
      if (c4 < next[4]!) {
        next[4] = c4;
        prevState[i * 6 + 4] = 3;
      }
      const cont3 = dp[4]! + 6;
      const start3 = minPrevCost + alphaHeader + 6;
      if (cont3 <= start3) {
        next[3] = cont3;
        prevState[i * 6 + 3] = 4;
      } else {
        next[3] = start3;
        prevState[i * 6 + 3] = minPrevIdx;
      }
    }

    const byteBits = tok.utf8Bytes.length * 8;
    const contByte = dp[5]! + byteBits;
    const startByte = minPrevCost + byteHeader + byteBits;
    if (contByte <= startByte) {
      next[5] = contByte;
      prevState[i * 6 + 5] = 5;
    } else {
      next[5] = startByte;
      prevState[i * 6 + 5] = minPrevIdx;
    }

    dp = next;
  }

  let bestCost = inf;
  let curState = 5;
  for (let s = 0; s < 6; s += 1) {
    const c = dp[s]!;
    if (c < bestCost) {
      bestCost = c;
      curState = s;
    }
  }

  const statesByIndex = new Uint8Array(n);
  for (let i = n - 1; i >= 0; i -= 1) {
    statesByIndex[i] = curState;
    if (i > 0) {
      curState = prevState[i * 6 + curState]!;
    }
  }

  const runs: SegmentRun[] = [];
  let runStart = 0;
  let runMode = STATE_TO_MODE[statesByIndex[0]!]!;
  for (let i = 1; i < n; i += 1) {
    const prevS = statesByIndex[i - 1]!;
    const curS = statesByIndex[i]!;
    const mode = STATE_TO_MODE[curS]!;
    // A new segment starts whenever mode changes OR when wrapping from a completed 3-digit / 2-char group would only happen on mode switch;
    // since continuing in same mode is always <= starting new header, same mode stays one segment.
    if (mode !== runMode || STATE_TO_MODE[prevS] !== mode) {
      runs.push({ mode: runMode, startToken: runStart, endToken: i });
      runStart = i;
      runMode = mode;
    }
  }
  runs.push({ mode: runMode, startToken: runStart, endToken: n });

  return { totalBits: bestCost, runs };
}

class BitWriter {
  private readonly bytes: number[] = [];
  private bitLength = 0;

  get lengthBits(): number {
    return this.bitLength;
  }

  appendBits(value: number, bitCount: number): void {
    for (let i = bitCount - 1; i >= 0; i -= 1) {
      const bit = (value >>> i) & 1;
      const byteIdx = this.bitLength >>> 3;
      const bitOffset = 7 - (this.bitLength & 7);
      if (byteIdx >= this.bytes.length) {
        this.bytes.push(0);
      }
      if (bit === 1) {
        this.bytes[byteIdx] = (this.bytes[byteIdx] ?? 0) | (1 << bitOffset);
      }
      this.bitLength += 1;
    }
  }

  toUint8Array(targetBytes: number): Uint8Array {
    const result = new Uint8Array(targetBytes);
    for (let i = 0; i < this.bytes.length && i < targetBytes; i += 1) {
      result[i] = this.bytes[i] ?? 0;
    }
    return result;
  }
}

export interface EncodedCodewords {
  readonly version: number;
  readonly codewordsBits: readonly number[];
}

export function encodePayloadToCodewords(
  text: string,
  ecLevel: QrErrorCorrectionLevel,
  minVersion: number,
  maxVersion: number,
): EncodedCodewords {
  const tokens = tokenizeText(text);
  const segTier1 = findOptimalSegmentation(tokens, 1);
  const segTier2 = findOptimalSegmentation(tokens, 10);
  const segTier3 = findOptimalSegmentation(tokens, 27);

  let chosenVersion = -1;
  let chosenRuns: readonly SegmentRun[] = segTier1.runs;

  for (let v = minVersion; v <= maxVersion; v += 1) {
    const seg = v <= 9 ? segTier1 : v <= 26 ? segTier2 : segTier3;
    const capacityBits = getDataCodewordsCapacity(v, ecLevel) * 8;
    if (seg.totalBits <= capacityBits) {
      chosenVersion = v;
      chosenRuns = seg.runs;
      break;
    }
  }

  if (chosenVersion === -1) {
    throw new RangeError(
      `Payload exceeds QR Code capacity for EC level ${ecLevel} within versions ${minVersion}..${maxVersion}`,
    );
  }

  const totalDataCodewords = getDataCodewordsCapacity(chosenVersion, ecLevel);
  const capacityBits = totalDataCodewords * 8;
  const writer = new BitWriter();

  for (const run of chosenRuns) {
    if (run.mode === 'NUMERIC') {
      writer.appendBits(0b0001, 4);
      const count = run.endToken - run.startToken;
      writer.appendBits(count, getCharCountBitLength(chosenVersion, 'NUMERIC'));
      for (let i = run.startToken; i < run.endToken; i += 3) {
        const remaining = run.endToken - i;
        if (remaining >= 3) {
          const val =
            tokens[i]!.numericDigit * 100 +
            tokens[i + 1]!.numericDigit * 10 +
            tokens[i + 2]!.numericDigit;
          writer.appendBits(val, 10);
        } else if (remaining === 2) {
          const val = tokens[i]!.numericDigit * 10 + tokens[i + 1]!.numericDigit;
          writer.appendBits(val, 7);
        } else {
          writer.appendBits(tokens[i]!.numericDigit, 4);
        }
      }
    } else if (run.mode === 'ALPHANUMERIC') {
      writer.appendBits(0b0010, 4);
      const count = run.endToken - run.startToken;
      writer.appendBits(count, getCharCountBitLength(chosenVersion, 'ALPHANUMERIC'));
      for (let i = run.startToken; i < run.endToken; i += 2) {
        if (i + 1 < run.endToken) {
          const val = tokens[i]!.alphaValue * 45 + tokens[i + 1]!.alphaValue;
          writer.appendBits(val, 11);
        } else {
          writer.appendBits(tokens[i]!.alphaValue, 6);
        }
      }
    } else {
      writer.appendBits(0b0100, 4);
      let byteCount = 0;
      for (let i = run.startToken; i < run.endToken; i += 1) {
        byteCount += tokens[i]!.utf8Bytes.length;
      }
      writer.appendBits(byteCount, getCharCountBitLength(chosenVersion, 'BYTE'));
      for (let i = run.startToken; i < run.endToken; i += 1) {
        const bytes = tokens[i]!.utf8Bytes;
        for (let b = 0; b < bytes.length; b += 1) {
          writer.appendBits(bytes[b] ?? 0, 8);
        }
      }
    }
  }

  // Terminator (up to 4 zero bits)
  const terminatorBits = Math.min(4, capacityBits - writer.lengthBits);
  if (terminatorBits > 0) {
    writer.appendBits(0, terminatorBits);
  }

  // Pad to byte boundary
  const mod8 = writer.lengthBits & 7;
  if (mod8 !== 0) {
    writer.appendBits(0, 8 - mod8);
  }

  // Pad with alternating 0xEC, 0x11 codewords
  const dataBytes = writer.toUint8Array(totalDataCodewords);
  let byteOffset = writer.lengthBits >>> 3;
  let padIndex = 0;
  while (byteOffset < totalDataCodewords) {
    dataBytes[byteOffset] = (padIndex & 1) === 0 ? 0xec : 0x11;
    byteOffset += 1;
    padIndex += 1;
  }

  // Split into RS blocks & interleave
  const [ecPerBlock, g1Count, g1Data, g2Count, g2Data] = RS_BLOCK_TABLE[chosenVersion]![ecLevel];
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let cursor = 0;

  for (let i = 0; i < g1Count; i += 1) {
    const block = dataBytes.subarray(cursor, cursor + g1Data);
    cursor += g1Data;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeRemainder(block, ecPerBlock));
  }
  for (let i = 0; i < g2Count; i += 1) {
    const block = dataBytes.subarray(cursor, cursor + g2Data);
    cursor += g2Data;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeRemainder(block, ecPerBlock));
  }

  const maxDataLen = Math.max(g1Data, g2Data);
  const finalBits: number[] = [];

  for (let col = 0; col < maxDataLen; col += 1) {
    for (let b = 0; b < dataBlocks.length; b += 1) {
      const block = dataBlocks[b]!;
      if (col < block.length) {
        const byte = block[col]!;
        for (let bit = 7; bit >= 0; bit -= 1) {
          finalBits.push((byte >>> bit) & 1);
        }
      }
    }
  }

  for (let col = 0; col < ecPerBlock; col += 1) {
    for (let b = 0; b < ecBlocks.length; b += 1) {
      const byte = ecBlocks[b]![col]!;
      for (let bit = 7; bit >= 0; bit -= 1) {
        finalBits.push((byte >>> bit) & 1);
      }
    }
  }

  const remainderBits = REMAINDER_BITS_BY_VERSION[chosenVersion] ?? 0;
  for (let r = 0; r < remainderBits; r += 1) {
    finalBits.push(0);
  }

  return { version: chosenVersion, codewordsBits: finalBits };
}
