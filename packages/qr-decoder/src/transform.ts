import type { FinderTriplet } from './finder.js';
import type { QrPoint } from './types.js';

export type HomographyMatrix = readonly [
  number, number, number,
  number, number, number,
  number, number, number,
];

// Solve 8x8 linear system A * x = b via Gaussian elimination with partial pivoting
function solve8x8(a: Float64Array, b: Float64Array): Float64Array | null {
  const n = 8;
  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    let maxAbs = Math.abs(a[col * n + col]!);
    for (let row = col + 1; row < n; row += 1) {
      const val = Math.abs(a[row * n + col]!);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = row;
      }
    }
    if (maxAbs < 1e-12) {
      return null;
    }
    if (pivotRow !== col) {
      for (let k = col; k < n; k += 1) {
        const tmp = a[col * n + k]!;
        a[col * n + k] = a[pivotRow * n + k]!;
        a[pivotRow * n + k] = tmp;
      }
      const tmpB = b[col]!;
      b[col] = b[pivotRow]!;
      b[pivotRow] = tmpB;
    }

    const pivot = a[col * n + col]!;
    for (let row = col + 1; row < n; row += 1) {
      const factor = a[row * n + col]! / pivot;
      if (factor === 0) {
        continue;
      }
      for (let k = col; k < n; k += 1) {
        a[row * n + k] = a[row * n + k]! - factor * a[col * n + k]!;
      }
      b[row] = b[row]! - factor * b[col]!;
    }
  }

  const x = new Float64Array(n);
  for (let row = n - 1; row >= 0; row -= 1) {
    let sum = b[row]!;
    for (let k = row + 1; k < n; k += 1) {
      sum -= a[row * n + k]! * x[k]!;
    }
    x[row] = sum / a[row * n + row]!;
  }
  return x;
}

export function computeHomography(
  src: readonly [QrPoint, QrPoint, QrPoint, QrPoint],
  dst: readonly [QrPoint, QrPoint, QrPoint, QrPoint],
): HomographyMatrix | null {
  const a = new Float64Array(64);
  const b = new Float64Array(8);

  for (let i = 0; i < 4; i += 1) {
    const u = src[i]!.x;
    const v = src[i]!.y;
    const x = dst[i]!.x;
    const y = dst[i]!.y;

    const r0 = (2 * i) * 8;
    a[r0] = u;
    a[r0 + 1] = v;
    a[r0 + 2] = 1;
    a[r0 + 6] = -u * x;
    a[r0 + 7] = -v * x;
    b[2 * i] = x;

    const r1 = (2 * i + 1) * 8;
    a[r1 + 3] = u;
    a[r1 + 4] = v;
    a[r1 + 5] = 1;
    a[r1 + 6] = -u * y;
    a[r1 + 7] = -v * y;
    b[2 * i + 1] = y;
  }

  const h = solve8x8(a, b);
  if (!h) {
    return null;
  }
  return [h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7]!, 1];
}

export function applyHomography(h: HomographyMatrix, u: number, v: number): QrPoint {
  const w = h[6] * u + h[7] * v + h[8];
  const invW = Math.abs(w) < 1e-12 ? 1 : 1 / w;
  return {
    x: (h[0] * u + h[1] * v + h[2]) * invW,
    y: (h[3] * u + h[4] * v + h[5]) * invW,
  };
}

function measureRunLength(
  bin: Uint8Array,
  width: number,
  height: number,
  startX: number,
  startY: number,
  dx: number,
  dy: number,
  expectedBit: number,
  maxSteps: number,
): number {
  let steps = 0;
  let x = startX;
  let y = startY;
  while (
    steps < maxSteps &&
    x >= 0 &&
    x < width &&
    y >= 0 &&
    y < height &&
    bin[y * width + x] === expectedBit
  ) {
    steps += 1;
    x += dx;
    y += dy;
  }
  return steps;
}

export function findAlignmentPattern(
  bin: Uint8Array,
  width: number,
  height: number,
  predX: number,
  predY: number,
  moduleSize: number,
  searchRadiusOverride?: number,
): QrPoint | null {
  const searchRadius = searchRadiusOverride ?? Math.max(12, Math.ceil(moduleSize * 12));
  const minX = Math.max(3, Math.floor(predX - searchRadius));
  const maxX = Math.min(width - 4, Math.ceil(predX + searchRadius));
  const minY = Math.max(3, Math.floor(predY - searchRadius));
  const maxY = Math.min(height - 4, Math.ceil(predY + searchRadius));

  const minRun = Math.max(1, Math.floor(moduleSize * 0.4));
  const maxRun = Math.max(4, Math.ceil(moduleSize * 2.5));
  const maxOuterProbe = Math.max(6, Math.ceil(moduleSize * 4));

  let bestPoint: QrPoint | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let y = minY; y <= maxY; y += 1) {
    const rowOff = y * width;
    for (let x = minX; x <= maxX; x += 1) {
      if (bin[rowOff + x] !== 1) {
        continue;
      }
      // Verify horizontal 1:1:1:1:1 (outer dark : inner light : center dark : inner light : outer dark)
      const leftDark = measureRunLength(bin, width, height, x, y, -1, 0, 1, maxRun);
      const rightDark = measureRunLength(bin, width, height, x + 1, y, 1, 0, 1, maxRun);
      const darkW = leftDark + rightDark;
      if (darkW < minRun || darkW > maxRun) {
        continue;
      }
      const leftLight = measureRunLength(bin, width, height, x - leftDark, y, -1, 0, 0, maxRun);
      const rightLight = measureRunLength(bin, width, height, x + 1 + rightDark, y, 1, 0, 0, maxRun);
      if (leftLight < minRun || rightLight < minRun || leftLight > maxRun || rightLight > maxRun) {
        continue;
      }
      // Outer dark ring has no white separator, so adjacent dark data modules may merge with it (only enforce >= minRun)
      const leftOuter = measureRunLength(
        bin,
        width,
        height,
        x - leftDark - leftLight,
        y,
        -1,
        0,
        1,
        maxOuterProbe,
      );
      const rightOuter = measureRunLength(
        bin,
        width,
        height,
        x + 1 + rightDark + rightLight,
        y,
        1,
        0,
        1,
        maxOuterProbe,
      );
      if (leftOuter < minRun || rightOuter < minRun) {
        continue;
      }

      const cx = (x - leftDark + 1 + x + rightDark) * 0.5;
      const cxInt = Math.round(cx);

      // Verify vertical 1:1:1:1:1 at cxInt
      const upDark = measureRunLength(bin, width, height, cxInt, y, 0, -1, 1, maxRun);
      const dnDark = measureRunLength(bin, width, height, cxInt, y + 1, 0, 1, 1, maxRun);
      const darkH = upDark + dnDark;
      if (darkH < minRun || darkH > maxRun) {
        continue;
      }
      const upLight = measureRunLength(bin, width, height, cxInt, y - upDark, 0, -1, 0, maxRun);
      const dnLight = measureRunLength(bin, width, height, cxInt, y + 1 + dnDark, 0, 1, 0, maxRun);
      if (upLight < minRun || dnLight < minRun || upLight > maxRun || dnLight > maxRun) {
        continue;
      }
      const upOuter = measureRunLength(
        bin,
        width,
        height,
        cxInt,
        y - upDark - upLight,
        0,
        -1,
        1,
        maxOuterProbe,
      );
      const dnOuter = measureRunLength(
        bin,
        width,
        height,
        cxInt,
        y + 1 + dnDark + dnLight,
        0,
        1,
        1,
        maxOuterProbe,
      );
      if (upOuter < minRun || dnOuter < minRun) {
        continue;
      }

      const cy = (y - upDark + 1 + y + dnDark) * 0.5;
      const symmetryError =
        Math.abs(darkW - moduleSize) +
        Math.abs(darkH - moduleSize) +
        Math.abs(leftLight - rightLight) +
        Math.abs(upLight - dnLight);
      const distToPred = Math.hypot(cx - predX, cy - predY);
      const score = symmetryError * 4 + distToPred * 0.25;
      if (score < bestScore) {
        bestScore = score;
        bestPoint = { x: cx, y: cy };
      }
    }
  }

  return bestPoint;
}

export function buildGridTransforms(
  bin: Uint8Array,
  width: number,
  height: number,
  triplet: FinderTriplet,
  version: number,
): HomographyMatrix[] {
  const transforms: HomographyMatrix[] = [];
  const size = 4 * version + 17;
  const { topLeft: tl, topRight: tr, bottomLeft: bl } = triplet;

  if (version >= 2) {
    const scale = (size - 10) / (size - 7);
    const predAlignX = tl.x + scale * (tr.x - tl.x + (bl.x - tl.x));
    const predAlignY = tl.y + scale * (tr.y - tl.y + (bl.y - tl.y));
    const qrSpan = Math.max(Math.hypot(tr.x - tl.x, tr.y - tl.y), Math.hypot(bl.x - tl.x, bl.y - tl.y));
    const searchRadius = Math.max(12, Math.ceil(Math.max(triplet.moduleSize * 12, qrSpan * 0.25)));
    const align = findAlignmentPattern(
      bin,
      width,
      height,
      predAlignX,
      predAlignY,
      triplet.moduleSize,
      searchRadius,
    );
    if (align) {
      const h = computeHomography(
        [
          { x: 3.5, y: 3.5 },
          { x: size - 3.5, y: 3.5 },
          { x: 3.5, y: size - 3.5 },
          { x: size - 6.5, y: size - 6.5 },
        ],
        [
          { x: tl.x, y: tl.y },
          { x: tr.x, y: tr.y },
          { x: bl.x, y: bl.y },
          align,
        ],
      );
      if (h) {
        transforms.push(h);
      }
    }
  }

  // Fallback / Version 1: 3-point affine homography
  const brApprox: QrPoint = {
    x: tr.x + bl.x - tl.x,
    y: tr.y + bl.y - tl.y,
  };
  const affine = computeHomography(
    [
      { x: 3.5, y: 3.5 },
      { x: size - 3.5, y: 3.5 },
      { x: 3.5, y: size - 3.5 },
      { x: size - 3.5, y: size - 3.5 },
    ],
    [
      { x: tl.x, y: tl.y },
      { x: tr.x, y: tr.y },
      { x: bl.x, y: bl.y },
      brApprox,
    ],
  );
  if (affine) {
    transforms.push(affine);
  }

  return transforms;
}

export function buildGridTransform(
  bin: Uint8Array,
  width: number,
  height: number,
  triplet: FinderTriplet,
  version: number,
): HomographyMatrix | null {
  return buildGridTransforms(bin, width, height, triplet, version)[0] ?? null;
}

export function sampleBinaryGrid(
  bin: Uint8Array,
  width: number,
  height: number,
  size: number,
  h: HomographyMatrix,
): Uint8Array | null {
  const grid = new Uint8Array(size * size);
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      const pt = applyHomography(h, col + 0.5, row + 0.5);
      const px = Math.round(pt.x);
      const py = Math.round(pt.y);
      if (px < 0 || px >= width || py < 0 || py >= height) {
        return null;
      }
      grid[row * size + col] = bin[py * width + px] ?? 0;
    }
  }
  return grid;
}

function sampleLuminanceBilinear(
  lum: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
): number {
  const cx = Math.max(0, Math.min(width - 1, x));
  const cy = Math.max(0, Math.min(height - 1, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const wx = cx - x0;
  const wy = cy - y0;
  const p00 = lum[y0 * width + x0] ?? 0;
  const p10 = lum[y0 * width + x1] ?? 0;
  const p01 = lum[y1 * width + x0] ?? 0;
  const p11 = lum[y1 * width + x1] ?? 0;
  const top = p00 + (p10 - p00) * wx;
  const bot = p01 + (p11 - p01) * wx;
  return top + (bot - top) * wy;
}

function estimateCornerThreshold(
  lum: Uint8Array,
  width: number,
  height: number,
  h: HomographyMatrix,
  centerU: number,
  centerV: number,
): number {
  const darkPt = applyHomography(h, centerU, centerV);
  const darkLum = sampleLuminanceBilinear(lum, width, height, darkPt.x, darkPt.y);

  const ringOffsets: readonly [number, number][] = [
    [-2, 0],
    [2, 0],
    [0, -2],
    [0, 2],
  ];
  let lightSum = 0;
  for (const [du, dv] of ringOffsets) {
    const pt = applyHomography(h, centerU + du, centerV + dv);
    lightSum += sampleLuminanceBilinear(lum, width, height, pt.x, pt.y);
  }
  const lightLum = lightSum / ringOffsets.length;
  return (darkLum + lightLum) * 0.5;
}

export function sampleLuminanceGrid(
  lum: Uint8Array,
  width: number,
  height: number,
  size: number,
  h: HomographyMatrix,
): Uint8Array | null {
  const tTL = estimateCornerThreshold(lum, width, height, h, 3.5, 3.5);
  const tTR = estimateCornerThreshold(lum, width, height, h, size - 3.5, 3.5);
  const tBL = estimateCornerThreshold(lum, width, height, h, 3.5, size - 3.5);

  const grid = new Uint8Array(size * size);
  for (let row = 0; row < size; row += 1) {
    const vNorm = (row - 3) / Math.max(1, size - 7);
    for (let col = 0; col < size; col += 1) {
      const pt = applyHomography(h, col + 0.5, row + 0.5);
      if (pt.x < -1 || pt.x >= width + 1 || pt.y < -1 || pt.y >= height + 1) {
        return null;
      }
      const uNorm = (col - 3) / Math.max(1, size - 7);
      const localThreshold = tTL + uNorm * (tTR - tTL) + vNorm * (tBL - tTL);
      const val = sampleLuminanceBilinear(lum, width, height, pt.x, pt.y);
      grid[row * size + col] = val <= localThreshold ? 1 : 0;
    }
  }
  return grid;
}

export function getQuadCorners(size: number, h: HomographyMatrix): readonly [QrPoint, QrPoint, QrPoint, QrPoint] {
  return [
    applyHomography(h, 0, 0),
    applyHomography(h, size, 0),
    applyHomography(h, size, size),
    applyHomography(h, 0, size),
  ];
}
