import { useMemo } from 'react';

export interface QrMatrixSvgProps {
  readonly value: string;
  readonly size?: number;
  readonly label?: string;
  readonly className?: string;
}

const MATRIX_SIZE = 21;
const QUIET_ZONE = 1;
const VIEWBOX_SIZE = MATRIX_SIZE + QUIET_ZONE * 2;
const FINDER_SIZE = 7;
const DEFAULT_QR_SIZE = 132;

function hashStringFnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0 || 0x9e3779b9;
}

function nextXorshift32(state: number): number {
  let x = state >>> 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  return x >>> 0;
}

function stampFinderPattern(
  grid: number[][],
  reserved: boolean[][],
  originRow: number,
  originCol: number,
): void {
  for (let dr = -1; dr <= FINDER_SIZE; dr += 1) {
    for (let dc = -1; dc <= FINDER_SIZE; dc += 1) {
      const r = originRow + dr;
      const c = originCol + dc;
      if (r < 0 || r >= MATRIX_SIZE || c < 0 || c >= MATRIX_SIZE) {
        continue;
      }
      reserved[r][c] = true;
      if (dr === -1 || dr === FINDER_SIZE || dc === -1 || dc === FINDER_SIZE) {
        grid[r][c] = 0;
      } else if (
        dr === 0 ||
        dr === FINDER_SIZE - 1 ||
        dc === 0 ||
        dc === FINDER_SIZE - 1 ||
        (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
      ) {
        grid[r][c] = 1;
      } else {
        grid[r][c] = 0;
      }
    }
  }
}

export function buildQrMatrixPath(value: string): string {
  const grid: number[][] = Array.from({ length: MATRIX_SIZE }, () =>
    Array<number>(MATRIX_SIZE).fill(0),
  );
  const reserved: boolean[][] = Array.from({ length: MATRIX_SIZE }, () =>
    Array<boolean>(MATRIX_SIZE).fill(false),
  );

  // Three 7x7 QR finder corners + 1-module quiet separators
  stampFinderPattern(grid, reserved, 0, 0);
  stampFinderPattern(grid, reserved, 0, MATRIX_SIZE - FINDER_SIZE);
  stampFinderPattern(grid, reserved, MATRIX_SIZE - FINDER_SIZE, 0);

  // Timing patterns at row 6 and column 6
  for (let i = FINDER_SIZE + 1; i < MATRIX_SIZE - FINDER_SIZE - 1; i += 1) {
    const bit = i % 2 === 0 ? 1 : 0;
    grid[6][i] = bit;
    reserved[6][i] = true;
    grid[i][6] = bit;
    reserved[i][6] = true;
  }

  // Fixed QR dark module
  grid[13][8] = 1;
  reserved[13][8] = true;

  // Deterministic PRNG seeded by normalized payload value
  let prngState = hashStringFnv1a(value);
  for (let i = 0; i < value.length; i += 1) {
    prngState = nextXorshift32(prngState ^ (value.charCodeAt(i) + i * 31));
  }

  for (let row = 0; row < MATRIX_SIZE; row += 1) {
    for (let col = 0; col < MATRIX_SIZE; col += 1) {
      if (reserved[row][col]) {
        continue;
      }
      prngState = nextXorshift32(prngState);
      grid[row][col] = (prngState & 1) === 1 ? 1 : 0;
    }
  }

  const segments: string[] = [];
  for (let row = 0; row < MATRIX_SIZE; row += 1) {
    for (let col = 0; col < MATRIX_SIZE; col += 1) {
      if (grid[row][col] === 1) {
        const x = col + QUIET_ZONE;
        const y = row + QUIET_ZONE;
        segments.push(`M${x} ${y}h1v1h-1z`);
      }
    }
  }
  return segments.join('');
}

export function QrMatrixSvg({ value, size = DEFAULT_QR_SIZE, label, className }: QrMatrixSvgProps) {
  const pathData = useMemo(() => buildQrMatrixPath(value), [value]);
  const safeSize = Number.isFinite(size) && size > 0 ? size : DEFAULT_QR_SIZE;

  const resolvedLabel = (label ?? value).trim();
  const a11yProps =
    resolvedLabel.length === 0
      ? ({ 'aria-hidden': true } as const)
      : ({ role: 'img', 'aria-label': resolvedLabel } as const);

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${VIEWBOX_SIZE} ${VIEWBOX_SIZE}`}
      width={safeSize}
      height={safeSize}
      shapeRendering="crispEdges"
      focusable="false"
      className={className}
      {...a11yProps}
    >
      <rect width={VIEWBOX_SIZE} height={VIEWBOX_SIZE} fill="var(--pl-bg-surface)" />
      <path d={pathData} fill="var(--pl-text-primary)" />
    </svg>
  );
}
