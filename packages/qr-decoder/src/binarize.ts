import type { QrImageDataLike, QrScratchBuffers } from './types.js';

const CONTRAST_RANGE_THRESHOLD = 120;
const CONTRAST_LOW_FLOOR = 75;
const CONTRAST_HIGH_CEIL = 180;
const ADAPTIVE_VARIANCE_THRESHOLD = 100;
const ADAPTIVE_GLARE_VARIANCE_THRESHOLD = 25;
const ADAPTIVE_GLARE_MEAN_FLOOR = 185;
const ADAPTIVE_BIAS = 4;
const ADAPTIVE_GLARE_BIAS = 2;
const SHARED_HIST = new Uint32Array(256);
const CONTRAST_LUT = new Uint8Array(256);

export function createQrScratchBuffers(): QrScratchBuffers {
  return {
    lum: new Uint8Array(0),
    scaledLum: new Uint8Array(0),
    workLum: new Uint8Array(0),
    altLum: new Uint8Array(0),
    upLum: new Uint8Array(0),
    bin: new Uint8Array(0),
    intSum: new Uint32Array(0),
    intSq: new Float64Array(0),
    hist: new Uint32Array(256),
  };
}

function allocU8(
  scratch: QrScratchBuffers | undefined,
  slot: 'lum' | 'scaledLum' | 'workLum' | 'altLum' | 'upLum' | 'bin',
  length: number,
): Uint8Array {
  if (!scratch) {
    return new Uint8Array(length);
  }
  let buf = scratch[slot];
  if (buf.length < length) {
    buf = new Uint8Array(length);
    scratch[slot] = buf;
  }
  return buf.subarray(0, length);
}

function allocU32(scratch: QrScratchBuffers | undefined, length: number): Uint32Array {
  if (!scratch) {
    return new Uint32Array(length);
  }
  let buf = scratch.intSum;
  if (buf.length < length) {
    buf = new Uint32Array(length);
    scratch.intSum = buf;
  }
  const view = buf.subarray(0, length);
  view.fill(0);
  return view;
}

function allocF64(scratch: QrScratchBuffers | undefined, length: number): Float64Array {
  if (!scratch) {
    return new Float64Array(length);
  }
  let buf = scratch.intSq;
  if (buf.length < length) {
    buf = new Float64Array(length);
    scratch.intSq = buf;
  }
  const view = buf.subarray(0, length);
  view.fill(0);
  return view;
}

export function extractLuminance(
  imageData: QrImageDataLike,
  scratch?: QrScratchBuffers,
): Uint8Array {
  const { width, height, data } = imageData;
  const total = width * height;
  const lum = allocU8(scratch, 'lum', total);
  for (let i = 0; i < total; i += 1) {
    const off = i * 4;
    const r = data[off] ?? 255;
    const g = data[off + 1] ?? 255;
    const b = data[off + 2] ?? 255;
    const a = data[off + 3] ?? 255;
    // Composite against white background when image has transparency
    const gray = (77 * r + 150 * g + 29 * b) >>> 8;
    if (a === 255) {
      lum[i] = gray;
    } else {
      lum[i] = Math.round((gray * a + 255 * (255 - a)) / 255);
    }
  }
  return lum;
}

export function extractLuminanceRegion(
  imageData: QrImageDataLike,
  x0: number,
  y0: number,
  roiW: number,
  roiH: number,
  scratch?: QrScratchBuffers,
): Uint8Array {
  const { width: imgW, data } = imageData;
  const total = roiW * roiH;
  const lum = allocU8(scratch, 'lum', total);
  for (let y = 0; y < roiH; y += 1) {
    const srcRowOff = (y0 + y) * imgW + x0;
    const dstRowOff = y * roiW;
    for (let x = 0; x < roiW; x += 1) {
      const off = (srcRowOff + x) * 4;
      const r = data[off] ?? 255;
      const g = data[off + 1] ?? 255;
      const b = data[off + 2] ?? 255;
      const a = data[off + 3] ?? 255;
      const gray = (77 * r + 150 * g + 29 * b) >>> 8;
      if (a === 255) {
        lum[dstRowOff + x] = gray;
      } else {
        lum[dstRowOff + x] = Math.round((gray * a + 255 * (255 - a)) / 255);
      }
    }
  }
  return lum;
}

export function invertLuminance(lum: Uint8Array, scratch?: QrScratchBuffers): Uint8Array {
  const len = lum.length;
  const out = allocU8(scratch, 'altLum', len);
  for (let i = 0; i < len; i += 1) {
    out[i] = 255 - lum[i]!;
  }
  return out;
}

export function invertBinaryInPlace(bin: Uint8Array): Uint8Array {
  const len = bin.length;
  for (let i = 0; i < len; i += 1) {
    bin[i] = bin[i]! ^ 1;
  }
  return bin;
}

export function computeHistogram(lum: Uint8Array, hist?: Uint32Array): Uint32Array {
  const target = hist ?? SHARED_HIST;
  target.fill(0);
  const len = lum.length;
  for (let i = 0; i < len; i += 1) {
    target[lum[i]!]! += 1;
  }
  return target;
}

export function computeOtsuFromHistogram(hist: Uint32Array, total: number): number {
  let totalSum = 0;
  for (let i = 0; i < 256; i += 1) {
    totalSum += i * hist[i]!;
  }

  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let threshold = 128;

  for (let t = 0; t < 256; t += 1) {
    const count = hist[t]!;
    if (count === 0) {
      continue;
    }
    wB += count;
    const wF = total - wB;
    if (wF === 0) {
      break;
    }
    sumB += t * count;
    const mB = sumB / wB;
    const mF = (totalSum - sumB) / wF;
    const diff = mB - mF;
    const betweenVar = wB * wF * diff * diff;
    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      threshold = t;
    }
  }

  return threshold;
}

export function computeOtsuThreshold(lum: Uint8Array, hist?: Uint32Array): number {
  const h = computeHistogram(lum, hist);
  return computeOtsuFromHistogram(h, lum.length);
}

export function binarizeOtsu(
  lum: Uint8Array,
  scratch?: QrScratchBuffers,
  reuseHistogram = false,
): Uint8Array {
  const hist = reuseHistogram && scratch ? scratch.hist : computeHistogram(lum, scratch?.hist);
  const threshold = computeOtsuFromHistogram(hist, lum.length);
  const len = lum.length;
  const bin = allocU8(scratch, 'bin', len);
  for (let i = 0; i < len; i += 1) {
    bin[i] = lum[i]! <= threshold ? 1 : 0;
  }
  return bin;
}

function thresholdFromIntegralTables(
  lum: Uint8Array,
  width: number,
  height: number,
  win: number,
  otsu: number,
  intSum: Uint32Array,
  intSq: Float64Array,
  bin: Uint8Array,
  inverted: boolean,
): Uint8Array {
  const half = win >>> 1;
  const stride = width + 1;

  const yInteriorStart = Math.min(height, half);
  const yInteriorEnd = Math.max(yInteriorStart, height - half);
  const xInteriorStart = Math.min(width, half);
  const xInteriorEnd = Math.max(xInteriorStart, width - half);
  const fullWinW = Math.min(width, win);
  const fullWinH = Math.min(height, win);
  const interiorInvArea = 1 / (fullWinW * fullWinH);

  const evalRowRange = (yFrom: number, yTo: number, xFrom: number, xTo: number): void => {
    for (let y = yFrom; y < yTo; y += 1) {
      const y0 = y > half ? y - half : 0;
      const y1 = y + half < height ? y + half : height - 1;
      const r0 = y0 * stride;
      const r1 = (y1 + 1) * stride;
      const ySpan = y1 - y0 + 1;
      const rowOut = y * width;

      for (let x = xFrom; x < xTo; x += 1) {
        const x0 = x > half ? x - half : 0;
        const x1 = x + half < width ? x + half : width - 1;
        const invArea = 1 / ((x1 - x0 + 1) * ySpan);
        const sum =
          intSum[r1 + x1 + 1]! -
          intSum[r0 + x1 + 1]! -
          intSum[r1 + x0]! +
          intSum[r0 + x0]!;
        const sq =
          intSq[r1 + x1 + 1]! -
          intSq[r0 + x1 + 1]! -
          intSq[r1 + x0]! +
          intSq[r0 + x0]!;

        const mean = sum * invArea;
        const variance = sq * invArea - mean * mean;
        const val = lum[rowOut + x]!;

        if (!inverted) {
          let threshold = otsu;
          if (variance >= ADAPTIVE_VARIANCE_THRESHOLD) {
            threshold = mean - ADAPTIVE_BIAS;
          } else if (
            mean >= ADAPTIVE_GLARE_MEAN_FLOOR &&
            variance >= ADAPTIVE_GLARE_VARIANCE_THRESHOLD
          ) {
            threshold = mean - ADAPTIVE_GLARE_BIAS;
          }
          bin[rowOut + x] = val <= threshold ? 1 : 0;
        } else {
          let threshold = otsu;
          if (variance >= ADAPTIVE_VARIANCE_THRESHOLD) {
            threshold = mean + ADAPTIVE_BIAS;
          } else if (
            mean <= 255 - ADAPTIVE_GLARE_MEAN_FLOOR &&
            variance >= ADAPTIVE_GLARE_VARIANCE_THRESHOLD
          ) {
            threshold = mean + ADAPTIVE_GLARE_BIAS;
          }
          bin[rowOut + x] = val >= threshold ? 1 : 0;
        }
      }
    }
  };

  // Top & bottom border bands
  evalRowRange(0, yInteriorStart, 0, width);
  evalRowRange(yInteriorEnd, height, 0, width);

  // Middle rows: left border, branch-free interior, right border
  if (yInteriorEnd > yInteriorStart) {
    evalRowRange(yInteriorStart, yInteriorEnd, 0, xInteriorStart);
    evalRowRange(yInteriorStart, yInteriorEnd, xInteriorEnd, width);

    for (let y = yInteriorStart; y < yInteriorEnd; y += 1) {
      const r0 = (y - half) * stride;
      const r1 = (y + half + 1) * stride;
      const rowOut = y * width;

      for (let x = xInteriorStart; x < xInteriorEnd; x += 1) {
        const c0 = x - half;
        const c1 = x + half + 1;
        const sum = intSum[r1 + c1]! - intSum[r0 + c1]! - intSum[r1 + c0]! + intSum[r0 + c0]!;
        const sq = intSq[r1 + c1]! - intSq[r0 + c1]! - intSq[r1 + c0]! + intSq[r0 + c0]!;

        const mean = sum * interiorInvArea;
        const variance = sq * interiorInvArea - mean * mean;
        const val = lum[rowOut + x]!;

        if (!inverted) {
          let threshold = otsu;
          if (variance >= ADAPTIVE_VARIANCE_THRESHOLD) {
            threshold = mean - ADAPTIVE_BIAS;
          } else if (
            mean >= ADAPTIVE_GLARE_MEAN_FLOOR &&
            variance >= ADAPTIVE_GLARE_VARIANCE_THRESHOLD
          ) {
            threshold = mean - ADAPTIVE_GLARE_BIAS;
          }
          bin[rowOut + x] = val <= threshold ? 1 : 0;
        } else {
          let threshold = otsu;
          if (variance >= ADAPTIVE_VARIANCE_THRESHOLD) {
            threshold = mean + ADAPTIVE_BIAS;
          } else if (
            mean <= 255 - ADAPTIVE_GLARE_MEAN_FLOOR &&
            variance >= ADAPTIVE_GLARE_VARIANCE_THRESHOLD
          ) {
            threshold = mean + ADAPTIVE_GLARE_BIAS;
          }
          bin[rowOut + x] = val >= threshold ? 1 : 0;
        }
      }
    }
  }

  return bin;
}

// Integral-image adaptive local mean/variance hybrid thresholding:
// merges histogram build into the integral pass, eliminates Math.sqrt,
// and caches integral tables in scratch so inverted adaptive passes require zero rebuild.
export function binarizeAdaptive(
  lum: Uint8Array,
  width: number,
  height: number,
  blockSize?: number,
  scratch?: QrScratchBuffers,
): Uint8Array {
  const win = blockSize ?? Math.max(17, Math.floor(Math.min(width, height) / 8) | 1);
  const stride = width + 1;
  const tableLen = (width + 1) * (height + 1);
  const intSum = allocU32(scratch, tableLen);
  const intSq = allocF64(scratch, tableLen);
  const hist = scratch ? scratch.hist : SHARED_HIST;
  hist.fill(0);

  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    let rowSq = 0;
    const yOff = y * width;
    const prevRow = y * stride;
    const curRow = (y + 1) * stride;
    for (let x = 0; x < width; x += 1) {
      const v = lum[yOff + x]!;
      hist[v]! += 1;
      rowSum += v;
      rowSq += v * v;
      intSum[curRow + x + 1] = intSum[prevRow + x + 1]! + rowSum;
      intSq[curRow + x + 1] = intSq[prevRow + x + 1]! + rowSq;
    }
  }

  const otsu = computeOtsuFromHistogram(hist, width * height);
  const bin = allocU8(scratch, 'bin', width * height);
  return thresholdFromIntegralTables(
    lum,
    width,
    height,
    win,
    otsu,
    intSum,
    intSq,
    bin,
    false,
  );
}

export function binarizeAdaptiveInvertedFromScratch(
  lum: Uint8Array,
  width: number,
  height: number,
  scratch: QrScratchBuffers,
  blockSize?: number,
): Uint8Array {
  const win = blockSize ?? Math.max(17, Math.floor(Math.min(width, height) / 8) | 1);
  const otsu = computeOtsuFromHistogram(scratch.hist, width * height);
  const bin = allocU8(scratch, 'bin', width * height);
  return thresholdFromIntegralTables(
    lum,
    width,
    height,
    win,
    otsu,
    scratch.intSum,
    scratch.intSq,
    bin,
    true,
  );
}

export function smoothLuminance3x3(
  lum: Uint8Array,
  width: number,
  height: number,
  scratch?: QrScratchBuffers,
): Uint8Array {
  const out = allocU8(scratch, 'workLum', width * height);
  if (width < 3 || height < 3) {
    out.set(lum);
    return out;
  }

  for (let y = 0; y < height; y += 1) {
    const isBorderY = y === 0 || y === height - 1;
    const yUp = y > 0 ? y - 1 : 0;
    const yDn = y + 1 < height ? y + 1 : height - 1;
    const upOff = yUp * width;
    const midOff = y * width;
    const dnOff = yDn * width;

    if (isBorderY) {
      for (let x = 0; x < width; x += 1) {
        const xLt = x > 0 ? x - 1 : 0;
        const xRt = x + 1 < width ? x + 1 : width - 1;
        out[midOff + x] =
          (lum[upOff + xLt]! +
            lum[upOff + x]! * 2 +
            lum[upOff + xRt]! +
            lum[midOff + xLt]! * 2 +
            lum[midOff + x]! * 4 +
            lum[midOff + xRt]! * 2 +
            lum[dnOff + xLt]! +
            lum[dnOff + x]! * 2 +
            lum[dnOff + xRt]!) >>>
          4;
      }
      continue;
    }

    // Left & right border pixels
    out[midOff] =
      (lum[upOff]! * 3 +
        lum[upOff + 1]! +
        lum[midOff]! * 6 +
        lum[midOff + 1]! * 2 +
        lum[dnOff]! * 3 +
        lum[dnOff + 1]!) >>>
      4;
    const last = width - 1;
    out[midOff + last] =
      (lum[upOff + last - 1]! +
        lum[upOff + last]! * 3 +
        lum[midOff + last - 1]! * 2 +
        lum[midOff + last]! * 6 +
        lum[dnOff + last - 1]! +
        lum[dnOff + last]! * 3) >>>
      4;

    // Branch-free interior
    for (let x = 1; x < last; x += 1) {
      out[midOff + x] =
        (lum[upOff + x - 1]! +
          lum[upOff + x]! * 2 +
          lum[upOff + x + 1]! +
          lum[midOff + x - 1]! * 2 +
          lum[midOff + x]! * 4 +
          lum[midOff + x + 1]! * 2 +
          lum[dnOff + x - 1]! +
          lum[dnOff + x]! * 2 +
          lum[dnOff + x + 1]!) >>>
        4;
    }
  }
  return out;
}

export function sharpenLuminanceUnsharp(
  lum: Uint8Array,
  width: number,
  height: number,
  amount = 1.5,
  scratch?: QrScratchBuffers,
): Uint8Array {
  const out = allocU8(scratch, 'workLum', width * height);
  if (width < 3 || height < 3) {
    out.set(lum);
    return out;
  }

  const centerScale = 1 + amount;
  const blurScale = amount * 0.0625;

  for (let y = 0; y < height; y += 1) {
    const isBorderY = y === 0 || y === height - 1;
    const yUp = y > 0 ? y - 1 : 0;
    const yDn = y + 1 < height ? y + 1 : height - 1;
    const upOff = yUp * width;
    const midOff = y * width;
    const dnOff = yDn * width;

    if (isBorderY) {
      for (let x = 0; x < width; x += 1) {
        const xLt = x > 0 ? x - 1 : 0;
        const xRt = x + 1 < width ? x + 1 : width - 1;
        const center = lum[midOff + x]!;
        const blurSum =
          lum[upOff + xLt]! +
          lum[upOff + x]! * 2 +
          lum[upOff + xRt]! +
          lum[midOff + xLt]! * 2 +
          center * 4 +
          lum[midOff + xRt]! * 2 +
          lum[dnOff + xLt]! +
          lum[dnOff + x]! * 2 +
          lum[dnOff + xRt]!;
        const sharpened = center * centerScale - blurSum * blurScale + 0.5;
        out[midOff + x] = sharpened <= 0 ? 0 : sharpened >= 255 ? 255 : sharpened | 0;
      }
      continue;
    }

    out[midOff] = lum[midOff]!;
    const last = width - 1;
    out[midOff + last] = lum[midOff + last]!;

    // Branch-free interior
    for (let x = 1; x < last; x += 1) {
      const center = lum[midOff + x]!;
      const blurSum =
        lum[upOff + x - 1]! +
        lum[upOff + x]! * 2 +
        lum[upOff + x + 1]! +
        lum[midOff + x - 1]! * 2 +
        center * 4 +
        lum[midOff + x + 1]! * 2 +
        lum[dnOff + x - 1]! +
        lum[dnOff + x]! * 2 +
        lum[dnOff + x + 1]!;
      const sharpened = center * centerScale - blurSum * blurScale + 0.5;
      out[midOff + x] = sharpened <= 0 ? 0 : sharpened >= 255 ? 255 : sharpened | 0;
    }
  }
  return out;
}

export function computeContrastBoundsFromHistogram(
  hist: Uint32Array,
  total: number,
): { readonly low: number; readonly high: number; readonly p2: number; readonly p98: number } {
  const lowTarget = Math.floor(total * 0.02);
  const highTarget = Math.ceil(total * 0.98);

  let cumulative = 0;
  let p2 = 0;
  let foundLow = false;
  let p98 = 255;
  let minVal = 255;
  let maxVal = 0;

  for (let v = 0; v < 256; v += 1) {
    const c = hist[v]!;
    if (c > 0) {
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    }
    cumulative += c;
    if (!foundLow && cumulative >= lowTarget) {
      p2 = v;
      foundLow = true;
    }
    if (cumulative >= highTarget) {
      p98 = v;
      break;
    }
  }
  for (let v = p98 + 1; v < 256; v += 1) {
    if (hist[v]! > 0) {
      maxVal = v;
    }
  }

  const pSpan = p98 - p2;
  if (pSpan <= 4) {
    return { low: minVal, high: maxVal, p2, p98 };
  }
  return { low: p2, high: p98, p2, p98 };
}

export function normalizeContrastPercentile(
  lum: Uint8Array,
  scratch?: QrScratchBuffers,
  reuseHistogram = false,
): Uint8Array | null {
  const hist = reuseHistogram && scratch ? scratch.hist : computeHistogram(lum, scratch?.hist);
  const { low, high, p2, p98 } = computeContrastBoundsFromHistogram(hist, lum.length);
  const span = high - low;
  if (span <= 4) {
    return null;
  }
  if (
    p98 - p2 >= CONTRAST_RANGE_THRESHOLD &&
    p2 <= CONTRAST_LOW_FLOOR &&
    p98 >= CONTRAST_HIGH_CEIL
  ) {
    return null;
  }

  const scale = 255 / span;
  for (let v = 0; v < 256; v += 1) {
    const mapped = Math.round((v - low) * scale);
    CONTRAST_LUT[v] = mapped < 0 ? 0 : mapped > 255 ? 255 : mapped;
  }

  const len = lum.length;
  const out = allocU8(scratch, 'workLum', len);
  for (let i = 0; i < len; i += 1) {
    out[i] = CONTRAST_LUT[lum[i]!]!;
  }
  return out;
}

export function upscaleLuminance2x(
  lum: Uint8Array,
  width: number,
  height: number,
  scratch?: QrScratchBuffers,
): { readonly lum: Uint8Array; readonly width: number; readonly height: number } {
  const newW = width * 2;
  const newH = height * 2;
  const out = allocU8(scratch, 'upLum', newW * newH);
  for (let y = 0; y < newH; y += 1) {
    const sy = Math.min(height - 1, y * 0.5);
    const y0 = Math.floor(sy);
    const y1 = Math.min(height - 1, y0 + 1);
    const wy = sy - y0;
    const row0 = y0 * width;
    const row1 = y1 * width;
    const outRow = y * newW;
    for (let x = 0; x < newW; x += 1) {
      const sx = Math.min(width - 1, x * 0.5);
      const x0 = Math.floor(sx);
      const x1 = Math.min(width - 1, x0 + 1);
      const wx = sx - x0;
      const p00 = lum[row0 + x0]!;
      const p10 = lum[row0 + x1]!;
      const p01 = lum[row1 + x0]!;
      const p11 = lum[row1 + x1]!;
      const top = p00 + (p10 - p00) * wx;
      const bot = p01 + (p11 - p01) * wx;
      out[outRow + x] = Math.round(top + (bot - top) * wy);
    }
  }
  return { lum: out, width: newW, height: newH };
}

export function downscaleLuminance(
  lum: Uint8Array,
  width: number,
  height: number,
  maxDim: number,
  scratch?: QrScratchBuffers,
): { readonly lum: Uint8Array; readonly width: number; readonly height: number; readonly scale: number } {
  const longest = Math.max(width, height);
  if (longest <= maxDim) {
    return { lum, width, height, scale: 1 };
  }
  const scale = maxDim / longest;
  const newW = Math.max(1, Math.round(width * scale));
  const newH = Math.max(1, Math.round(height * scale));
  const out = allocU8(scratch, 'scaledLum', newW * newH);

  let sy0 = 0;
  for (let dy = 0; dy < newH; dy += 1) {
    const sy1 = Math.min(height, Math.max(sy0 + 1, Math.floor(((dy + 1) * height) / newH)));
    const yCount = sy1 - sy0;
    const outRow = dy * newW;
    let sx0 = 0;
    for (let dx = 0; dx < newW; dx += 1) {
      const sx1 = Math.min(width, Math.max(sx0 + 1, Math.floor(((dx + 1) * width) / newW)));
      let sum = 0;
      for (let sy = sy0; sy < sy1; sy += 1) {
        const srcRow = sy * width;
        for (let sx = sx0; sx < sx1; sx += 1) {
          sum += lum[srcRow + sx]!;
        }
      }
      const count = yCount * (sx1 - sx0);
      out[outRow + dx] = Math.round(sum / count);
      sx0 = sx1;
    }
    sy0 = sy1;
  }

  return { lum: out, width: newW, height: newH, scale };
}
