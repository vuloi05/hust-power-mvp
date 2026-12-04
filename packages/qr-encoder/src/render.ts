import type { QrImageDataLike, QrMatrix } from './types.js';

function escapeXmlAttribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function buildQrSvgPath(matrix: QrMatrix): {
  readonly viewBoxSize: number;
  readonly pathData: string;
} {
  const { size, quietZone, modules } = matrix;
  const viewBoxSize = size + quietZone * 2;
  const segments: string[] = [];

  for (let row = 0; row < size; row += 1) {
    let col = 0;
    while (col < size) {
      if (modules[row * size + col] === 1) {
        const startCol = col;
        while (col < size && modules[row * size + col] === 1) {
          col += 1;
        }
        const runLen = col - startCol;
        const x = startCol + quietZone;
        const y = row + quietZone;
        segments.push(`M${x} ${y}h${runLen}v1h-${runLen}z`);
      } else {
        col += 1;
      }
    }
  }

  return { viewBoxSize, pathData: segments.join('') };
}

export function formatQrSvgMarkup(
  matrix: QrMatrix,
  sizePx = 256,
  darkColor = '#111827',
  lightColor = '#ffffff',
): string {
  const safeSize = Number.isFinite(sizePx) && sizePx > 0 ? sizePx : 256;
  const { viewBoxSize, pathData } = buildQrSvgPath(matrix);
  const safeDark = escapeXmlAttribute(darkColor);
  const safeLight = escapeXmlAttribute(lightColor);

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewBoxSize} ${viewBoxSize}" ` +
    `width="${safeSize}" height="${safeSize}" shape-rendering="crispEdges">` +
    `<rect width="${viewBoxSize}" height="${viewBoxSize}" fill="${safeLight}"/>` +
    `<path d="${pathData}" fill="${safeDark}"/>` +
    `</svg>`
  );
}

export function renderQrToImageData(
  matrix: QrMatrix,
  modulePx = 8,
): QrImageDataLike {
  if (!Number.isInteger(modulePx) || modulePx < 1) {
    throw new RangeError(`modulePx must be an integer >= 1, got ${modulePx}`);
  }
  const totalModules = matrix.size + matrix.quietZone * 2;
  const dim = totalModules * modulePx;
  const data = new Uint8ClampedArray(dim * dim * 4);
  data.fill(255);

  for (let row = 0; row < matrix.size; row += 1) {
    const baseY = (row + matrix.quietZone) * modulePx;
    for (let col = 0; col < matrix.size; col += 1) {
      if (matrix.modules[row * matrix.size + col] === 1) {
        const baseX = (col + matrix.quietZone) * modulePx;
        for (let dy = 0; dy < modulePx; dy += 1) {
          const rowOffset = (baseY + dy) * dim;
          for (let dx = 0; dx < modulePx; dx += 1) {
            const pxIdx = (rowOffset + baseX + dx) * 4;
            data[pxIdx] = 0;
            data[pxIdx + 1] = 0;
            data[pxIdx + 2] = 0;
            data[pxIdx + 3] = 255;
          }
        }
      }
    }
  }

  return { width: dim, height: dim, data };
}
