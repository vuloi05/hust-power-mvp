import {
  ALIGNMENT_PATTERN_COORDS,
  EC_LEVEL_FORMAT_BITS,
} from './tables.js';
import type { QrErrorCorrectionLevel, QrMaskPattern } from './types.js';

const FORMAT_POLY = 0x537;
const FORMAT_MASK = 0x5412;
const VERSION_POLY = 0x1f25;

function computeBch(value: number, poly: number, dataBits: number, totalBits: number): number {
  const eccBits = totalBits - dataBits;
  let rem = value << eccBits;
  const topBit = 1 << totalBits;
  const polyTop = 1 << eccBits;
  for (let bit = totalBits - 1; bit >= eccBits; bit -= 1) {
    if ((rem & (1 << bit)) !== 0) {
      rem ^= poly << (bit - eccBits);
    }
  }
  void topBit;
  void polyTop;
  return ((value << eccBits) | rem) & ((1 << totalBits) - 1);
}

export function computeFormatInfoBits(
  ecLevel: QrErrorCorrectionLevel,
  maskPattern: number,
): number {
  const data = (EC_LEVEL_FORMAT_BITS[ecLevel] << 3) | (maskPattern & 0x7);
  return computeBch(data, FORMAT_POLY, 5, 15) ^ FORMAT_MASK;
}

export function computeVersionInfoBits(version: number): number {
  return computeBch(version & 0x3f, VERSION_POLY, 6, 18);
}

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

function drawFinderWithSeparator(
  modules: Uint8Array,
  isFunc: Uint8Array,
  size: number,
  originRow: number,
  originCol: number,
): void {
  for (let dr = -1; dr <= 7; dr += 1) {
    for (let dc = -1; dc <= 7; dc += 1) {
      const r = originRow + dr;
      const c = originCol + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) {
        continue;
      }
      const idx = r * size + c;
      isFunc[idx] = 1;
      if (dr === -1 || dr === 7 || dc === -1 || dc === 7) {
        modules[idx] = 0;
      } else if (
        dr === 0 ||
        dr === 6 ||
        dc === 0 ||
        dc === 6 ||
        (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
      ) {
        modules[idx] = 1;
      } else {
        modules[idx] = 0;
      }
    }
  }
}

function drawAlignmentPattern(
  modules: Uint8Array,
  isFunc: Uint8Array,
  size: number,
  centerRow: number,
  centerCol: number,
): void {
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) {
      const idx = (centerRow + dr) * size + (centerCol + dc);
      isFunc[idx] = 1;
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      modules[idx] = dist === 2 || dist === 0 ? 1 : 0;
    }
  }
}

function reserveFormatAreas(modules: Uint8Array, isFunc: Uint8Array, size: number): void {
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      isFunc[8 * size + i] = 1;
      isFunc[i * size + 8] = 1;
    }
  }
  for (let i = size - 8; i < size; i += 1) {
    isFunc[8 * size + i] = 1;
  }
  for (let i = size - 7; i < size; i += 1) {
    isFunc[i * size + 8] = 1;
  }
  // Dark module is fixed at (size - 8, 8) = (4 * version + 9, 8)
  const darkIdx = (size - 8) * size + 8;
  isFunc[darkIdx] = 1;
  modules[darkIdx] = 1;
}

function drawFormatInfo(
  modules: Uint8Array,
  size: number,
  ecLevel: QrErrorCorrectionLevel,
  maskPattern: number,
): void {
  const bits = computeFormatInfoBits(ecLevel, maskPattern);
  // Copy 1 around Top-Left finder
  for (let i = 0; i <= 5; i += 1) {
    modules[8 * size + i] = (bits >>> (14 - i)) & 1;
  }
  modules[8 * size + 7] = (bits >>> 8) & 1;
  modules[8 * size + 8] = (bits >>> 7) & 1;
  modules[7 * size + 8] = (bits >>> 6) & 1;
  for (let i = 0; i <= 5; i += 1) {
    modules[(5 - i) * size + 8] = (bits >>> (5 - i)) & 1;
  }

  // Copy 2 around Bottom-Left & Top-Right finders
  for (let i = 0; i <= 6; i += 1) {
    modules[(size - 1 - i) * size + 8] = (bits >>> (14 - i)) & 1;
  }
  for (let i = 0; i <= 7; i += 1) {
    modules[8 * size + (size - 8 + i)] = (bits >>> (7 - i)) & 1;
  }
}

function drawVersionInfo(
  modules: Uint8Array,
  isFunc: Uint8Array,
  size: number,
  version: number,
): void {
  if (version < 7) {
    return;
  }
  const bits = computeVersionInfoBits(version);
  for (let k = 0; k < 18; k += 1) {
    const bit = (bits >>> k) & 1;
    const major = Math.floor(k / 3);
    const minor = size - 11 + (k % 3);

    const blIdx = minor * size + major;
    isFunc[blIdx] = 1;
    modules[blIdx] = bit;

    const trIdx = major * size + minor;
    isFunc[trIdx] = 1;
    modules[trIdx] = bit;
  }
}

function countFinderPatternMatchesInLine(line: Uint8Array, length: number): number {
  let count = 0;
  for (let i = 0; i <= length - 11; i += 1) {
    // 10111010000
    if (
      line[i] === 1 &&
      line[i + 1] === 0 &&
      line[i + 2] === 1 &&
      line[i + 3] === 1 &&
      line[i + 4] === 1 &&
      line[i + 5] === 0 &&
      line[i + 6] === 1 &&
      line[i + 7] === 0 &&
      line[i + 8] === 0 &&
      line[i + 9] === 0 &&
      line[i + 10] === 0
    ) {
      count += 1;
    }
    // 00001011101
    if (
      line[i] === 0 &&
      line[i + 1] === 0 &&
      line[i + 2] === 0 &&
      line[i + 3] === 0 &&
      line[i + 4] === 1 &&
      line[i + 5] === 0 &&
      line[i + 6] === 1 &&
      line[i + 7] === 1 &&
      line[i + 8] === 1 &&
      line[i + 9] === 0 &&
      line[i + 10] === 1
    ) {
      count += 1;
    }
  }
  return count;
}

export function evaluatePenaltyScore(modules: Uint8Array, size: number): number {
  let penalty = 0;
  const colScratch = new Uint8Array(size);
  const rowScratch = new Uint8Array(size);

  // Rule 1 (runs >= 5) & Rule 3 (1:1:3:1:1 + 4 light modules)
  for (let r = 0; r < size; r += 1) {
    let runColor = -1;
    let runLen = 0;
    for (let c = 0; c < size; c += 1) {
      const v = modules[r * size + c]!;
      rowScratch[c] = v;
      if (v === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) {
          penalty += 3 + (runLen - 5);
        }
        runColor = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) {
      penalty += 3 + (runLen - 5);
    }
    penalty += countFinderPatternMatchesInLine(rowScratch, size) * 40;
  }

  for (let c = 0; c < size; c += 1) {
    let runColor = -1;
    let runLen = 0;
    for (let r = 0; r < size; r += 1) {
      const v = modules[r * size + c]!;
      colScratch[r] = v;
      if (v === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) {
          penalty += 3 + (runLen - 5);
        }
        runColor = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) {
      penalty += 3 + (runLen - 5);
    }
    penalty += countFinderPatternMatchesInLine(colScratch, size) * 40;
  }

  // Rule 2 (2x2 same-color blocks)
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = modules[r * size + c]!;
      if (
        v === modules[r * size + c + 1] &&
        v === modules[(r + 1) * size + c] &&
        v === modules[(r + 1) * size + c + 1]
      ) {
        penalty += 3;
      }
    }
  }

  // Rule 4 (dark module ratio deviation from 50%)
  let darkCount = 0;
  const total = size * size;
  for (let i = 0; i < total; i += 1) {
    darkCount += modules[i]!;
  }
  const steps = Math.floor((Math.abs(darkCount * 2 - total) * 10) / total);
  penalty += steps * 10;

  return penalty;
}

export function buildQrMatrix(
  version: number,
  ecLevel: QrErrorCorrectionLevel,
  codewordBits: readonly number[],
  forcedMask?: QrMaskPattern,
): { readonly size: number; readonly maskPattern: number; readonly modules: Uint8Array } {
  const size = 4 * version + 17;
  const baseModules = new Uint8Array(size * size);
  const isFunc = new Uint8Array(size * size);

  // Finder patterns & separators
  drawFinderWithSeparator(baseModules, isFunc, size, 0, 0);
  drawFinderWithSeparator(baseModules, isFunc, size, 0, size - 7);
  drawFinderWithSeparator(baseModules, isFunc, size, size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    const bit = (i & 1) === 0 ? 1 : 0;
    baseModules[6 * size + i] = bit;
    isFunc[6 * size + i] = 1;
    baseModules[i * size + 6] = bit;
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
        drawAlignmentPattern(baseModules, isFunc, size, r, c);
      }
    }
  }

  reserveFormatAreas(baseModules, isFunc, size);
  drawVersionInfo(baseModules, isFunc, size, version);

  // Place data & EC bits in ISO zigzag order
  let bitIdx = 0;
  let goingUp = true;
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) {
      rightCol = 5;
    }
    for (let step = 0; step < size; step += 1) {
      const row = goingUp ? size - 1 - step : step;
      for (let offset = 0; offset < 2; offset += 1) {
        const col = rightCol - offset;
        const idx = row * size + col;
        if (isFunc[idx] === 0) {
          baseModules[idx] = bitIdx < codewordBits.length ? (codewordBits[bitIdx] ?? 0) : 0;
          bitIdx += 1;
        }
      }
    }
    goingUp = !goingUp;
  }

  const candidateMasks: readonly number[] =
    forcedMask !== undefined ? [forcedMask] : [0, 1, 2, 3, 4, 5, 6, 7];

  let bestMask = candidateMasks[0]!;
  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestModules = new Uint8Array(size * size);

  for (const mask of candidateMasks) {
    const candidate = new Uint8Array(baseModules);
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        const idx = r * size + c;
        if (isFunc[idx] === 0 && isMaskBitInverted(mask, r, c)) {
          candidate[idx] = candidate[idx] === 1 ? 0 : 1;
        }
      }
    }
    drawFormatInfo(candidate, size, ecLevel, mask);
    const score = candidateMasks.length === 1 ? 0 : evaluatePenaltyScore(candidate, size);
    if (score < bestPenalty) {
      bestPenalty = score;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  return { size, maskPattern: bestMask, modules: bestModules };
}
