export interface FinderCenter {
  x: number;
  y: number;
  moduleSize: number;
  count: number;
}

export interface FinderTriplet {
  readonly topLeft: FinderCenter;
  readonly topRight: FinderCenter;
  readonly bottomLeft: FinderCenter;
  readonly moduleSize: number;
  readonly estimatedVersion: number;
  readonly score: number;
}

function matchesFinderRatio(counts: readonly [number, number, number, number, number]): boolean {
  const total = counts[0] + counts[1] + counts[2] + counts[3] + counts[4];
  if (total < 7) {
    return false;
  }
  const modSize = total / 7;
  const maxVar = Math.max(0.85, modSize * 0.55);
  return (
    Math.abs(modSize - counts[0]) < maxVar &&
    Math.abs(modSize - counts[1]) < maxVar &&
    Math.abs(3 * modSize - counts[2]) < 3 * maxVar &&
    Math.abs(modSize - counts[3]) < maxVar &&
    Math.abs(modSize - counts[4]) < maxVar
  );
}

function centerFromEnd(counts: readonly [number, number, number, number, number], end: number): number {
  return end - counts[4] - counts[3] - counts[2] / 2;
}

function crossCheckVertical(
  bin: Uint8Array,
  width: number,
  height: number,
  startRow: number,
  centerCol: number,
  maxCenterCount: number,
  origTotal: number,
): number {
  const col = Math.round(centerCol);
  if (col < 0 || col >= width) {
    return Number.NaN;
  }
  const c: [number, number, number, number, number] = [0, 0, 0, 0, 0];

  let r = Math.round(startRow);
  while (r >= 0 && bin[r * width + col] === 1) {
    c[2] += 1;
    r -= 1;
  }
  if (r < 0) {
    return Number.NaN;
  }
  while (r >= 0 && bin[r * width + col] === 0 && c[1] <= maxCenterCount) {
    c[1] += 1;
    r -= 1;
  }
  if (r < 0 || c[1] > maxCenterCount) {
    return Number.NaN;
  }
  while (r >= 0 && bin[r * width + col] === 1 && c[0] <= maxCenterCount) {
    c[0] += 1;
    r -= 1;
  }
  if (c[0] > maxCenterCount) {
    return Number.NaN;
  }

  r = Math.round(startRow) + 1;
  while (r < height && bin[r * width + col] === 1) {
    c[2] += 1;
    r += 1;
  }
  if (r >= height) {
    return Number.NaN;
  }
  while (r < height && bin[r * width + col] === 0 && c[3] < maxCenterCount) {
    c[3] += 1;
    r += 1;
  }
  if (r >= height || c[3] >= maxCenterCount) {
    return Number.NaN;
  }
  while (r < height && bin[r * width + col] === 1 && c[4] < maxCenterCount) {
    c[4] += 1;
    r += 1;
  }
  if (c[4] >= maxCenterCount) {
    return Number.NaN;
  }

  const total = c[0] + c[1] + c[2] + c[3] + c[4];
  if (5 * Math.abs(total - origTotal) >= 2 * origTotal) {
    return Number.NaN;
  }
  return matchesFinderRatio(c) ? centerFromEnd(c, r) : Number.NaN;
}

function crossCheckHorizontal(
  bin: Uint8Array,
  width: number,
  height: number,
  centerRow: number,
  startCol: number,
  maxCenterCount: number,
  origTotal: number,
): number {
  const row = Math.round(centerRow);
  if (row < 0 || row >= height) {
    return Number.NaN;
  }
  const rowOff = row * width;
  const c: [number, number, number, number, number] = [0, 0, 0, 0, 0];

  let col = Math.round(startCol);
  while (col >= 0 && bin[rowOff + col] === 1) {
    c[2] += 1;
    col -= 1;
  }
  if (col < 0) {
    return Number.NaN;
  }
  while (col >= 0 && bin[rowOff + col] === 0 && c[1] <= maxCenterCount) {
    c[1] += 1;
    col -= 1;
  }
  if (col < 0 || c[1] > maxCenterCount) {
    return Number.NaN;
  }
  while (col >= 0 && bin[rowOff + col] === 1 && c[0] <= maxCenterCount) {
    c[0] += 1;
    col -= 1;
  }
  if (c[0] > maxCenterCount) {
    return Number.NaN;
  }

  col = Math.round(startCol) + 1;
  while (col < width && bin[rowOff + col] === 1) {
    c[2] += 1;
    col += 1;
  }
  if (col >= width) {
    return Number.NaN;
  }
  while (col < width && bin[rowOff + col] === 0 && c[3] < maxCenterCount) {
    c[3] += 1;
    col += 1;
  }
  if (col >= width || c[3] >= maxCenterCount) {
    return Number.NaN;
  }
  while (col < width && bin[rowOff + col] === 1 && c[4] < maxCenterCount) {
    c[4] += 1;
    col += 1;
  }
  if (c[4] >= maxCenterCount) {
    return Number.NaN;
  }

  const total = c[0] + c[1] + c[2] + c[3] + c[4];
  if (5 * Math.abs(total - origTotal) >= origTotal) {
    return Number.NaN;
  }
  return matchesFinderRatio(c) ? centerFromEnd(c, col) : Number.NaN;
}

function crossCheckDiagonal(
  bin: Uint8Array,
  width: number,
  height: number,
  centerRow: number,
  centerCol: number,
  maxCenterCount: number,
): boolean {
  const r0 = Math.round(centerRow);
  const c0 = Math.round(centerCol);
  const c: [number, number, number, number, number] = [0, 0, 0, 0, 0];

  let i = 0;
  while (r0 >= i && c0 >= i && bin[(r0 - i) * width + (c0 - i)] === 1) {
    c[2] += 1;
    i += 1;
  }
  if (r0 < i || c0 < i) {
    return false;
  }
  while (r0 >= i && c0 >= i && bin[(r0 - i) * width + (c0 - i)] === 0 && c[1] <= maxCenterCount) {
    c[1] += 1;
    i += 1;
  }
  if (r0 < i || c0 < i || c[1] > maxCenterCount) {
    return false;
  }
  while (r0 >= i && c0 >= i && bin[(r0 - i) * width + (c0 - i)] === 1 && c[0] <= maxCenterCount) {
    c[0] += 1;
    i += 1;
  }
  if (c[0] > maxCenterCount) {
    return false;
  }

  i = 1;
  while (r0 + i < height && c0 + i < width && bin[(r0 + i) * width + (c0 + i)] === 1) {
    c[2] += 1;
    i += 1;
  }
  if (r0 + i >= height || c0 + i >= width) {
    return false;
  }
  while (
    r0 + i < height &&
    c0 + i < width &&
    bin[(r0 + i) * width + (c0 + i)] === 0 &&
    c[3] < maxCenterCount
  ) {
    c[3] += 1;
    i += 1;
  }
  if (r0 + i >= height || c0 + i >= width || c[3] >= maxCenterCount) {
    return false;
  }
  while (
    r0 + i < height &&
    c0 + i < width &&
    bin[(r0 + i) * width + (c0 + i)] === 1 &&
    c[4] < maxCenterCount
  ) {
    c[4] += 1;
    i += 1;
  }
  if (c[4] >= maxCenterCount) {
    return false;
  }

  const total = c[0] + c[1] + c[2] + c[3] + c[4];
  if (total < 7) {
    return false;
  }
  const modSize = total / 7;
  const maxVar = Math.max(1.0, modSize * 0.7);
  return (
    Math.abs(modSize - c[0]) < maxVar &&
    Math.abs(modSize - c[1]) < maxVar &&
    Math.abs(3 * modSize - c[2]) < 3 * maxVar &&
    Math.abs(modSize - c[3]) < maxVar &&
    Math.abs(modSize - c[4]) < maxVar
  );
}

function addCandidate(
  centers: FinderCenter[],
  x: number,
  y: number,
  moduleSize: number,
): void {
  for (const center of centers) {
    const dx = Math.abs(center.x - x);
    const dy = Math.abs(center.y - y);
    const dist = Math.hypot(dx, dy);
    const modDiff = Math.abs(center.moduleSize - moduleSize);
    if (dist < Math.max(10, moduleSize * 2.5) && modDiff <= Math.max(1.5, center.moduleSize * 0.6)) {
      const nextCount = center.count + 1;
      center.x = (center.x * center.count + x) / nextCount;
      center.y = (center.y * center.count + y) / nextCount;
      center.moduleSize = (center.moduleSize * center.count + moduleSize) / nextCount;
      center.count = nextCount;
      return;
    }
  }
  centers.push({ x, y, moduleSize, count: 1 });
}

export function findFinderCenters(
  bin: Uint8Array,
  width: number,
  height: number,
): FinderCenter[] {
  const centers: FinderCenter[] = [];
  const rowStep = Math.max(1, Math.min(2, Math.floor(Math.min(width, height) / 400) + 1));

  for (let row = 0; row < height; row += rowStep) {
    const rowOff = row * width;
    const state: [number, number, number, number, number] = [0, 0, 0, 0, 0];
    let currentState = 0;

    for (let col = 0; col < width; col += 1) {
      const isDark = bin[rowOff + col] === 1;
      if (isDark) {
        if ((currentState & 1) === 1) {
          currentState += 1;
        }
        state[currentState]! += 1;
      } else {
        if ((currentState & 1) === 0) {
          if (currentState === 4) {
            if (matchesFinderRatio(state)) {
              const origTotal = state[0] + state[1] + state[2] + state[3] + state[4];
              const estX = centerFromEnd(state, col);
              const estY = crossCheckVertical(
                bin,
                width,
                height,
                row,
                estX,
                state[2],
                origTotal,
              );
              if (!Number.isNaN(estY)) {
                const refinedX = crossCheckHorizontal(
                  bin,
                  width,
                  height,
                  estY,
                  estX,
                  state[2],
                  origTotal,
                );
                if (!Number.isNaN(refinedX) && crossCheckDiagonal(bin, width, height, estY, refinedX, state[2])) {
                  addCandidate(centers, refinedX, estY, origTotal / 7);
                }
              }
              currentState = 3;
              state[0] = state[2];
              state[1] = state[3];
              state[2] = state[4];
              state[3] = 1;
              state[4] = 0;
              continue;
            }
            state[0] = state[2];
            state[1] = state[3];
            state[2] = state[4];
            state[3] = 1;
            state[4] = 0;
            currentState = 3;
          } else {
            currentState += 1;
            state[currentState]! += 1;
          }
        } else {
          state[currentState]! += 1;
        }
      }
    }

    if (currentState === 4 && matchesFinderRatio(state)) {
      const origTotal = state[0] + state[1] + state[2] + state[3] + state[4];
      const estX = centerFromEnd(state, width);
      const estY = crossCheckVertical(bin, width, height, row, estX, state[2], origTotal);
      if (!Number.isNaN(estY)) {
        const refinedX = crossCheckHorizontal(bin, width, height, estY, estX, state[2], origTotal);
        if (!Number.isNaN(refinedX) && crossCheckDiagonal(bin, width, height, estY, refinedX, state[2])) {
          addCandidate(centers, refinedX, estY, origTotal / 7);
        }
      }
    }
  }

  centers.sort((a, b) => b.count - a.count);
  return centers.slice(0, 20);
}

function dist(a: FinderCenter, b: FinderCenter): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function sampleBinAt(bin: Uint8Array, width: number, height: number, x: number, y: number): number {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || ix >= width || iy < 0 || iy >= height) {
    return -1;
  }
  return bin[iy * width + ix] ?? -1;
}

function measureFinderAxisModuleSize(
  bin: Uint8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  ux: number,
  uy: number,
  approxMod: number,
): number | null {
  const step = 0.25;
  const maxHalfSteps = Math.ceil((approxMod * 6) / step);
  if (sampleBinAt(bin, width, height, cx, cy) !== 1) {
    return null;
  }

  const walkHalf = (dirX: number, dirY: number): readonly [number, number, number] | null => {
    let s = step;
    let steps = 0;
    // Inner dark core (half of 3-module center)
    let coreHalf = 0;
    while (steps < maxHalfSteps && sampleBinAt(bin, width, height, cx + dirX * s, cy + dirY * s) === 1) {
      coreHalf += step;
      s += step;
      steps += 1;
    }
    // Inner white ring (1 module)
    let lightRun = 0;
    while (steps < maxHalfSteps && sampleBinAt(bin, width, height, cx + dirX * s, cy + dirY * s) === 0) {
      lightRun += step;
      s += step;
      steps += 1;
    }
    // Outer dark ring (1 module)
    let outerDark = 0;
    while (steps < maxHalfSteps && sampleBinAt(bin, width, height, cx + dirX * s, cy + dirY * s) === 1) {
      outerDark += step;
      s += step;
      steps += 1;
    }
    if (coreHalf <= 0 || lightRun <= 0 || outerDark <= 0 || steps >= maxHalfSteps) {
      return null;
    }
    return [coreHalf, lightRun, outerDark];
  };

  const pos = walkHalf(ux, uy);
  const neg = walkHalf(-ux, -uy);
  if (!pos || !neg) {
    return null;
  }

  const c0 = neg[2];
  const c1 = neg[1];
  const c2 = neg[0] + pos[0];
  const c3 = pos[1];
  const c4 = pos[2];
  const total = c0 + c1 + c2 + c3 + c4;
  if (total < 6) {
    return null;
  }
  const mod = total / 7;
  const maxVar = Math.max(0.9, mod * 0.55);
  if (
    Math.abs(mod - c0) >= maxVar ||
    Math.abs(mod - c1) >= maxVar ||
    Math.abs(3 * mod - c2) >= 3 * maxVar ||
    Math.abs(mod - c3) >= maxVar ||
    Math.abs(mod - c4) >= maxVar
  ) {
    return null;
  }
  return mod;
}

export function selectFinderTriplets(
  centers: readonly FinderCenter[],
  bin?: Uint8Array,
  width?: number,
  height?: number,
): FinderTriplet[] {
  const triplets: FinderTriplet[] = [];
  if (centers.length < 3) {
    return triplets;
  }

  for (let i = 0; i < centers.length - 2; i += 1) {
    for (let j = i + 1; j < centers.length - 1; j += 1) {
      for (let k = j + 1; k < centers.length; k += 1) {
        const a = centers[i]!;
        const b = centers[j]!;
        const c = centers[k]!;

        const minMod = Math.min(a.moduleSize, b.moduleSize, c.moduleSize);
        const maxMod = Math.max(a.moduleSize, b.moduleSize, c.moduleSize);
        if (maxMod > minMod * 1.9) {
          continue;
        }

        const dAB = dist(a, b);
        const dBC = dist(b, c);
        const dAC = dist(a, c);
        if (dAB < 12 || dBC < 12 || dAC < 12) {
          continue;
        }

        let topLeft: FinderCenter;
        let p1: FinderCenter;
        let p2: FinderCenter;
        let leg1: number;
        let leg2: number;
        let hyp: number;

        if (dBC >= dAB && dBC >= dAC) {
          topLeft = a;
          p1 = b;
          p2 = c;
          leg1 = dAB;
          leg2 = dAC;
          hyp = dBC;
        } else if (dAC >= dAB && dAC >= dBC) {
          topLeft = b;
          p1 = a;
          p2 = c;
          leg1 = dAB;
          leg2 = dBC;
          hyp = dAC;
        } else {
          topLeft = c;
          p1 = a;
          p2 = b;
          leg1 = dAC;
          leg2 = dBC;
          hyp = dAB;
        }

        const legRatio = Math.max(leg1, leg2) / Math.min(leg1, leg2);
        if (legRatio > 1.45) {
          continue;
        }

        const v1x = p1.x - topLeft.x;
        const v1y = p1.y - topLeft.y;
        const v2x = p2.x - topLeft.x;
        const v2y = p2.y - topLeft.y;
        const cosAngle = Math.abs((v1x * v2x + v1y * v2y) / (leg1 * leg2));
        if (cosAngle > 0.45) {
          continue;
        }
        // Reject degenerate triangles where hypotenuse isn't reasonably larger than legs
        if (hyp < Math.min(leg1, leg2) * 1.05) {
          continue;
        }

        // Cross product in screen coords (x right, y down): (TR - TL) x (BL - TL) > 0
        const cross = v1x * v2y - v1y * v2x;
        const topRight = cross > 0 ? p1 : p2;
        const bottomLeft = cross > 0 ? p2 : p1;

        const avgScanMod = (a.moduleSize + b.moduleSize + c.moduleSize) / 3;
        const legTR = dist(topLeft, topRight);
        const legBL = dist(topLeft, bottomLeft);
        const ux = (topRight.x - topLeft.x) / legTR;
        const uy = (topRight.y - topLeft.y) / legTR;
        const vx = (bottomLeft.x - topLeft.x) / legBL;
        const vy = (bottomLeft.y - topLeft.y) / legBL;

        // Measure module width directly along grid axes u and v to stay rotation-invariant
        let refinedMod = 0;
        let modSamples = 0;
        if (bin && width !== undefined && height !== undefined) {
          for (const center of [topLeft, topRight, bottomLeft]) {
            const mU = measureFinderAxisModuleSize(
              bin,
              width,
              height,
              center.x,
              center.y,
              ux,
              uy,
              avgScanMod,
            );
            if (mU !== null) {
              refinedMod += mU;
              modSamples += 1;
            }
            const mV = measureFinderAxisModuleSize(
              bin,
              width,
              height,
              center.x,
              center.y,
              vx,
              vy,
              avgScanMod,
            );
            if (mV !== null) {
              refinedMod += mV;
              modSamples += 1;
            }
          }
        }

        const effectiveMod =
          modSamples > 0
            ? refinedMod / modSamples
            : avgScanMod * Math.max(Math.abs(ux), Math.abs(uy), Math.abs(vx), Math.abs(vy));

        const estDim = ((legTR + legBL) * 0.5) / effectiveMod + 7;
        if (estDim < 15) {
          continue;
        }
        const rawVersion = Math.max(1, Math.min(40, Math.round((estDim - 17) / 4)));

        const modSpread = (maxMod - minMod) / avgScanMod;
        const countBonus = (a.count + b.count + c.count) * 0.05;
        const score = cosAngle * 3 + Math.abs(1 - legRatio) * 2 + modSpread - countBonus;

        triplets.push({
          topLeft,
          topRight,
          bottomLeft,
          moduleSize: effectiveMod,
          estimatedVersion: rawVersion,
          score,
        });
      }
    }
  }

  triplets.sort((x, y) => x.score - y.score);
  return triplets.slice(0, 12);
}
