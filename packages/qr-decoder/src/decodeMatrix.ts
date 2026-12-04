import { rsCorrectCodewords } from './gf256.js';
import {
  ALIGNMENT_PATTERN_COORDS,
  ALPHANUMERIC_CHARSET,
  RS_BLOCK_TABLE,
  decodeFormatBits,
  decodeVersionBits,
  getCharCountBitLength,
} from './tables.js';
import type { QrErrorCorrectionLevel } from './types.js';

const TEXT_DECODER = new TextDecoder('utf-8', { fatal: false });
const TEXT_ENCODER = new TextEncoder();

function isMaskBitInverted(maskPattern: number, row: number, col: number): boolean {
  switch (maskPattern) {
    case 0:
      return ((row + col) & 1) === 0;
    case 1:
      return (row & 1) === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (((row >>> 1) + Math.floor(col / 3)) & 1) === 0;
    case 5:
      return ((row * col) & 1) + ((row * col) % 3) === 0;
    case 6:
      return ((((row * col) & 1) + ((row * col) % 3)) & 1) === 0;
    case 7:
      return ((((row + col) & 1) + ((row * col) % 3)) & 1) === 0;
    default:
      return false;
  }
}

function buildFunctionMask(version: number, size: number): Uint8Array {
  const isFunc = new Uint8Array(size * size);

  const markRect = (r0: number, c0: number, h: number, w: number): void => {
    for (let r = r0; r < r0 + h; r += 1) {
      if (r < 0 || r >= size) {
        continue;
      }
      for (let c = c0; c < c0 + w; c += 1) {
        if (c >= 0 && c < size) {
          isFunc[r * size + c] = 1;
        }
      }
    }
  };

  // Three finders + 1-module separators + format info areas
  markRect(0, 0, 9, 9);
  markRect(0, size - 8, 9, 8);
  markRect(size - 8, 0, 8, 9);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    isFunc[6 * size + i] = 1;
    isFunc[i * size + 6] = 1;
  }

  // Alignment patterns
  const alignCoords = ALIGNMENT_PATTERN_COORDS[version] ?? [];
  for (const r of alignCoords) {
    for (const c of alignCoords) {
      const overlapsTL = r <= 8 && c <= 8;
      const overlapsTR = r <= 8 && c >= size - 9;
      const overlapsBL = r >= size - 9 && c <= 8;
      if (!overlapsTL && !overlapsTR && !overlapsBL) {
        markRect(r - 2, c - 2, 5, 5);
      }
    }
  }

  // Version info areas (V >= 7)
  if (version >= 7) {
    markRect(0, size - 11, 6, 3);
    markRect(size - 11, 0, 3, 6);
  }

  return isFunc;
}

function readFormatBits(grid: Uint8Array, size: number): { rawA: number; rawB: number } {
  let rawA = 0;
  for (let i = 0; i <= 5; i += 1) {
    rawA = (rawA << 1) | (grid[8 * size + i] ?? 0);
  }
  rawA = (rawA << 1) | (grid[8 * size + 7] ?? 0);
  rawA = (rawA << 1) | (grid[8 * size + 8] ?? 0);
  rawA = (rawA << 1) | (grid[7 * size + 8] ?? 0);
  for (let i = 5; i >= 0; i -= 1) {
    rawA = (rawA << 1) | (grid[i * size + 8] ?? 0);
  }

  let rawB = 0;
  for (let i = 0; i <= 6; i += 1) {
    rawB = (rawB << 1) | (grid[(size - 1 - i) * size + 8] ?? 0);
  }
  for (let i = 0; i <= 7; i += 1) {
    rawB = (rawB << 1) | (grid[8 * size + (size - 8 + i)] ?? 0);
  }

  return { rawA, rawB };
}

function readVersionBits(grid: Uint8Array, size: number): { rawA: number; rawB: number } {
  let rawTR = 0;
  let rawBL = 0;
  for (let k = 17; k >= 0; k -= 1) {
    const major = Math.floor(k / 3);
    const minor = size - 11 + (k % 3);
    rawTR = (rawTR << 1) | (grid[major * size + minor] ?? 0);
    rawBL = (rawBL << 1) | (grid[minor * size + major] ?? 0);
  }
  return { rawA: rawTR, rawB: rawBL };
}

class BitReader {
  private bitOffset = 0;
  private readonly totalBits: number;

  constructor(private readonly data: Uint8Array) {
    this.totalBits = data.length * 8;
  }

  get available(): number {
    return this.totalBits - this.bitOffset;
  }

  readBits(count: number): number | null {
    if (count < 0 || count > 32 || count > this.available) {
      return null;
    }
    let result = 0;
    for (let i = 0; i < count; i += 1) {
      const byteIdx = this.bitOffset >>> 3;
      const bitInByte = 7 - (this.bitOffset & 7);
      const bit = ((this.data[byteIdx] ?? 0) >>> bitInByte) & 1;
      result = (result << 1) | bit;
      this.bitOffset += 1;
    }
    return result;
  }
}

function parseDataBytes(
  dataBytes: Uint8Array,
  version: number,
): { readonly text: string; readonly rawBytes: Uint8Array } | null {
  const reader = new BitReader(dataBytes);
  const textParts: string[] = [];
  const rawChunks: number[] = [];

  while (reader.available >= 4) {
    const modeBits = reader.readBits(4);
    if (modeBits === null || modeBits === 0b0000) {
      break;
    }

    if (modeBits === 0b0001) {
      // Numeric
      const countBits = getCharCountBitLength(version, 'NUMERIC');
      const count = reader.readBits(countBits);
      if (count === null) {
        return null;
      }
      let digits = '';
      let remaining = count;
      while (remaining >= 3) {
        const val = reader.readBits(10);
        if (val === null || val >= 1000) {
          return null;
        }
        digits += String(val).padStart(3, '0');
        remaining -= 3;
      }
      if (remaining === 2) {
        const val = reader.readBits(7);
        if (val === null || val >= 100) {
          return null;
        }
        digits += String(val).padStart(2, '0');
      } else if (remaining === 1) {
        const val = reader.readBits(4);
        if (val === null || val >= 10) {
          return null;
        }
        digits += String(val);
      }
      textParts.push(digits);
      for (const byte of TEXT_ENCODER.encode(digits)) {
        rawChunks.push(byte);
      }
    } else if (modeBits === 0b0010) {
      // Alphanumeric
      const countBits = getCharCountBitLength(version, 'ALPHANUMERIC');
      const count = reader.readBits(countBits);
      if (count === null) {
        return null;
      }
      let chars = '';
      let remaining = count;
      while (remaining >= 2) {
        const val = reader.readBits(11);
        if (val === null || val >= 2025) {
          return null;
        }
        const c1 = ALPHANUMERIC_CHARSET[Math.floor(val / 45)];
        const c2 = ALPHANUMERIC_CHARSET[val % 45];
        if (!c1 || !c2) {
          return null;
        }
        chars += c1 + c2;
        remaining -= 2;
      }
      if (remaining === 1) {
        const val = reader.readBits(6);
        if (val === null || val >= 45) {
          return null;
        }
        const c1 = ALPHANUMERIC_CHARSET[val];
        if (!c1) {
          return null;
        }
        chars += c1;
      }
      textParts.push(chars);
      for (const byte of TEXT_ENCODER.encode(chars)) {
        rawChunks.push(byte);
      }
    } else if (modeBits === 0b0100) {
      // Byte (UTF-8)
      const countBits = getCharCountBitLength(version, 'BYTE');
      const count = reader.readBits(countBits);
      if (count === null) {
        return null;
      }
      const bytes = new Uint8Array(count);
      for (let i = 0; i < count; i += 1) {
        const b = reader.readBits(8);
        if (b === null) {
          return null;
        }
        bytes[i] = b;
        rawChunks.push(b);
      }
      textParts.push(TEXT_DECODER.decode(bytes));
    } else if (modeBits === 0b0111) {
      // ECI assignment
      const first = reader.readBits(8);
      if (first === null) {
        return null;
      }
      if ((first & 0x80) !== 0) {
        if ((first & 0xc0) === 0x80) {
          if (reader.readBits(8) === null) return null;
        } else if ((first & 0xe0) === 0xc0) {
          if (reader.readBits(16) === null) return null;
        } else {
          return null;
        }
      }
    } else if (modeBits === 0b0101) {
      // FNC1 first position: indicator only
    } else if (modeBits === 0b1001) {
      // FNC1 second position: 8-bit application indicator
      if (reader.readBits(8) === null) {
        return null;
      }
    } else if (modeBits === 0b0011) {
      // Structured append: 4-bit position + 4-bit total + 8-bit parity
      if (reader.readBits(16) === null) {
        return null;
      }
    } else if (modeBits === 0b1000) {
      // Kanji mode: 13 bits per character (graceful raw byte fallback)
      const countBits = version <= 9 ? 8 : version <= 26 ? 10 : 12;
      const count = reader.readBits(countBits);
      if (count === null) {
        return null;
      }
      const bytes = new Uint8Array(count * 2);
      for (let i = 0; i < count; i += 1) {
        const val = reader.readBits(13);
        if (val === null) {
          return null;
        }
        const assembled = (Math.floor(val / 0xc0) << 8) | (val % 0xc0);
        const sjis = assembled + (assembled < 0x1f00 ? 0x8140 : 0xc140);
        bytes[i * 2] = (sjis >>> 8) & 0xff;
        bytes[i * 2 + 1] = sjis & 0xff;
        rawChunks.push(bytes[i * 2]!, bytes[i * 2 + 1]!);
      }
      textParts.push(TEXT_DECODER.decode(bytes));
    } else {
      return null;
    }
  }

  return {
    text: textParts.join(''),
    rawBytes: Uint8Array.from(rawChunks),
  };
}

export interface DecodedQrMatrixPayload {
  readonly text: string;
  readonly rawBytes: Uint8Array;
  readonly version: number;
  readonly ecLevel: QrErrorCorrectionLevel;
}

export function decodeSampledGrid(
  grid: Uint8Array,
  geometricVersion: number,
): DecodedQrMatrixPayload | null {
  const size = Math.round(Math.sqrt(grid.length));
  if (size * size !== grid.length || size < 21) {
    return null;
  }

  let version = geometricVersion;
  if (version >= 7) {
    const { rawA, rawB } = readVersionBits(grid, size);
    const decodedVer = decodeVersionBits(rawA, rawB);
    if (decodedVer !== null && 4 * decodedVer + 17 === size) {
      version = decodedVer;
    }
  }
  if (version < 1 || version > 40 || 4 * version + 17 !== size) {
    return null;
  }

  const { rawA, rawB } = readFormatBits(grid, size);
  const format = decodeFormatBits(rawA, rawB);
  if (!format) {
    return null;
  }

  const { ecLevel, maskPattern } = format;
  const isFunc = buildFunctionMask(version, size);

  // Read unmasked codeword bytes in ISO zigzag order
  const [ecPerBlock, g1Count, g1Data, g2Count, g2Data] = RS_BLOCK_TABLE[version]![ecLevel];
  const totalBlocks = g1Count + g2Count;
  const totalCodewords =
    g1Count * (g1Data + ecPerBlock) + g2Count * (g2Data + ecPerBlock);
  const codewords = new Uint8Array(totalCodewords);

  let byteIdx = 0;
  let currentByte = 0;
  let bitsInByte = 0;
  let goingUp = true;

  for (let rightCol = size - 1; rightCol >= 1 && byteIdx < totalCodewords; rightCol -= 2) {
    if (rightCol === 6) {
      rightCol = 5;
    }
    for (let step = 0; step < size && byteIdx < totalCodewords; step += 1) {
      const row = goingUp ? size - 1 - step : step;
      for (let offset = 0; offset < 2 && byteIdx < totalCodewords; offset += 1) {
        const col = rightCol - offset;
        const idx = row * size + col;
        if (isFunc[idx] === 0) {
          let bit = grid[idx] ?? 0;
          if (isMaskBitInverted(maskPattern, row, col)) {
            bit ^= 1;
          }
          currentByte = (currentByte << 1) | bit;
          bitsInByte += 1;
          if (bitsInByte === 8) {
            codewords[byteIdx] = currentByte;
            byteIdx += 1;
            currentByte = 0;
            bitsInByte = 0;
          }
        }
      }
    }
    goingUp = !goingUp;
  }

  if (byteIdx !== totalCodewords) {
    return null;
  }

  // De-interleave codewords into RS blocks
  const blocks: Uint8Array[] = [];
  for (let i = 0; i < g1Count; i += 1) {
    blocks.push(new Uint8Array(g1Data + ecPerBlock));
  }
  for (let i = 0; i < g2Count; i += 1) {
    blocks.push(new Uint8Array(g2Data + ecPerBlock));
  }

  let cwCursor = 0;
  const shorterData = Math.min(g1Data, g2Data > 0 ? g2Data : g1Data);
  for (let col = 0; col < shorterData; col += 1) {
    for (let b = 0; b < totalBlocks; b += 1) {
      blocks[b]![col] = codewords[cwCursor++]!;
    }
  }
  if (g2Count > 0 && g2Data > g1Data) {
    for (let b = g1Count; b < totalBlocks; b += 1) {
      blocks[b]![shorterData] = codewords[cwCursor++]!;
    }
  }
  for (let col = 0; col < ecPerBlock; col += 1) {
    for (let b = 0; b < totalBlocks; b += 1) {
      const dataLen = b < g1Count ? g1Data : g2Data;
      blocks[b]![dataLen + col] = codewords[cwCursor++]!;
    }
  }

  // Run RS error correction on every block and assemble data payload
  const totalDataBytes = g1Count * g1Data + g2Count * g2Data;
  const correctedData = new Uint8Array(totalDataBytes);
  let dataOffset = 0;
  for (let b = 0; b < totalBlocks; b += 1) {
    const block = blocks[b]!;
    if (!rsCorrectCodewords(block, ecPerBlock)) {
      return null;
    }
    const dataLen = b < g1Count ? g1Data : g2Data;
    correctedData.set(block.subarray(0, dataLen), dataOffset);
    dataOffset += dataLen;
  }

  const parsed = parseDataBytes(correctedData, version);
  if (!parsed) {
    return null;
  }

  return {
    text: parsed.text,
    rawBytes: parsed.rawBytes,
    version,
    ecLevel,
  };
}
