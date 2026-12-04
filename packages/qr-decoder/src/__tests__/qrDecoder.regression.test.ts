import fs from 'node:fs';
import path from 'node:path';
import {
  encodeQrMatrix,
  renderQrToImageData,
} from '@hust-power/qr-encoder';
import jsQR from 'jsqr';
import { describe, expect, it } from 'vitest';
import {
  decodeImageDataSync,
  type QrImageDataLike,
} from '../index.js';
import { decodeBaselineJpeg } from './jpegDecode.js';

function createBlankImage(width: number, height: number, fill = 255): QrImageDataLike {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const off = i * 4;
    data[off] = fill;
    data[off + 1] = fill;
    data[off + 2] = fill;
    data[off + 3] = 255;
  }
  return { width, height, data };
}

function sampleGrayBilinear(img: QrImageDataLike, x: number, y: number, bg = 255): number {
  if (x < 0 || x >= img.width - 1 || y < 0 || y >= img.height - 1) {
    return bg;
  }
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const wx = x - x0;
  const wy = y - y0;
  const p00 = img.data[(y0 * img.width + x0) * 4] ?? bg;
  const p10 = img.data[(y0 * img.width + x0 + 1) * 4] ?? bg;
  const p01 = img.data[((y0 + 1) * img.width + x0) * 4] ?? bg;
  const p11 = img.data[((y0 + 1) * img.width + x0 + 1) * 4] ?? bg;
  const top = p00 + (p10 - p00) * wx;
  const bot = p01 + (p11 - p01) * wx;
  return top + (bot - top) * wy;
}

function rotateExact90(img: QrImageDataLike, quarterTurns: number): QrImageDataLike {
  const k = ((quarterTurns % 4) + 4) % 4;
  if (k === 0) {
    return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
  }
  const w = k % 2 === 1 ? img.height : img.width;
  const h = k % 2 === 1 ? img.width : img.height;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < img.height; y += 1) {
    for (let x = 0; x < img.width; x += 1) {
      const nx = k === 1 ? img.height - 1 - y : k === 2 ? img.width - 1 - x : y;
      const ny = k === 1 ? x : k === 2 ? img.height - 1 - y : img.width - 1 - x;
      const src = (y * img.width + x) * 4;
      const dst = (ny * w + nx) * 4;
      out[dst] = img.data[src] ?? 255;
      out[dst + 1] = img.data[src + 1] ?? 255;
      out[dst + 2] = img.data[src + 2] ?? 255;
      out[dst + 3] = img.data[src + 3] ?? 255;
    }
  }
  return { width: w, height: h, data: out };
}

function rotateImage(img: QrImageDataLike, degrees: number, bg = 255): QrImageDataLike {
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const pad = Math.ceil(Math.hypot(img.width, img.height) * 1.15);
  const out = createBlankImage(pad, pad, bg);
  const cxSrc = img.width * 0.5;
  const cySrc = img.height * 0.5;
  const cxDst = pad * 0.5;
  const cyDst = pad * 0.5;

  for (let y = 0; y < pad; y += 1) {
    for (let x = 0; x < pad; x += 1) {
      const dx = x - cxDst;
      const dy = y - cyDst;
      const sx = cos * dx + sin * dy + cxSrc;
      const sy = -sin * dx + cos * dy + cySrc;
      const gray = Math.round(sampleGrayBilinear(img, sx, sy, bg));
      const off = (y * pad + x) * 4;
      out.data[off] = gray;
      out.data[off + 1] = gray;
      out.data[off + 2] = gray;
      out.data[off + 3] = 255;
    }
  }
  return out;
}

function applyTrapezoidTilt(
  img: QrImageDataLike,
  strengthX: number,
  strengthY: number,
): QrImageDataLike {
  const w = Math.round(img.width * 1.4);
  const h = Math.round(img.height * 1.4);
  const out = createBlankImage(w, h, 240);
  const padX = (w - img.width) * 0.5;
  const padY = (h - img.height) * 0.5;

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const u = (x - padX) / img.width;
      const v = (y - padY) / img.height;
      const denom = 1 + strengthY * (v - 0.5) + strengthX * 0.4 * (u - 0.5);
      const sx = ((u - 0.5) / denom + 0.5) * img.width;
      const sy = ((v - 0.5) / denom + 0.5) * img.height;
      const gray = Math.round(sampleGrayBilinear(img, sx, sy, 240));
      const off = (y * w + x) * 4;
      out.data[off] = gray;
      out.data[off + 1] = gray;
      out.data[off + 2] = gray;
      out.data[off + 3] = 255;
    }
  }
  return out;
}

describe('@hust-power/qr-decoder adversarial regressions', () => {
  it('decodes degraded variants of real sample Server/1c4eff571bc89b96c2d9.jpg', () => {
    const samplePath = path.resolve(
      import.meta.dirname,
      '../../../../Server/1c4eff571bc89b96c2d9.jpg',
    );
    if (!fs.existsSync(samplePath)) {
      return;
    }
    const sample = decodeBaselineJpeg(fs.readFileSync(samplePath));

    for (const turns of [0, 1, 2, 3]) {
      expect(decodeImageDataSync(rotateExact90(sample, turns))?.text).toBe('20235776');
    }
    for (const angle of [-30, -15, 15, 30]) {
      expect(decodeImageDataSync(rotateImage(sample, angle))?.text).toBe('20235776');
    }

    // 75% downscale
    const scale = 0.75;
    const dw = Math.round(sample.width * scale);
    const dh = Math.round(sample.height * scale);
    const downscaled = createBlankImage(dw, dh, 255);
    for (let y = 0; y < dh; y += 1) {
      for (let x = 0; x < dw; x += 1) {
        const g = Math.round(sampleGrayBilinear(sample, x / scale, y / scale, 255));
        const off = (y * dw + x) * 4;
        downscaled.data[off] = g;
        downscaled.data[off + 1] = g;
        downscaled.data[off + 2] = g;
        downscaled.data[off + 3] = 255;
      }
    }
    expect(decodeImageDataSync(downscaled)?.text).toBe('20235776');

    // Contrast fade (35% contrast)
    const faded = createBlankImage(sample.width, sample.height, 255);
    const cf = 0.35;
    const offset = 128 * (1 - cf);
    for (let i = 0; i < sample.width * sample.height; i += 1) {
      const off = i * 4;
      for (let c = 0; c < 3; c += 1) {
        faded.data[off + c] = Math.round((sample.data[off + c] ?? 255) * cf + offset);
      }
      faded.data[off + 3] = 255;
    }
    expect(decodeImageDataSync(faded)?.text).toBe('20235776');
  });

  it('decodes rotated Version 9-20 symbols at +/-30 deg and Version 1/6 at +/-45 deg without version underestimation', () => {
    // Regression for horizontal-only moduleSize measurement inflating origTotal/7 by 1/cos(theta)
    const cases: ReadonlyArray<readonly [number, string, number]> = [
      [1, '20235776', 45],
      [6, 'HUST-POWERLINK-V6-ROT45', 45],
      [10, 'HUST-V10-TEST-20235768', 30],
      [15, 'HUST-V15-TEST-20235768', -30],
      [20, 'HUST-V20-TEST-20235768', 30],
    ];

    for (const [version, payload, angle] of cases) {
      const matrix = encodeQrMatrix(payload, {
        ecLevel: 'M',
        minVersion: version,
        maxVersion: version,
      });
      const base = renderQrToImageData(matrix, 5);
      const rotated = rotateImage(base, angle);
      // Confirm reference jsQR decodes this exact image
      expect(jsQR(rotated.data, rotated.width, rotated.height)?.data).toBe(payload);
      expect(decodeImageDataSync(rotated)?.text).toBe(payload);
    }
  });

  it('decodes Version 6+ under moderate trapezoid perspective distortion without alignment false-positives', () => {
    // Regression for 1:1:1-only findAlignmentPattern and tight 5*moduleSize search radius
    const payload = 'HUST-POWERLINK-CAMPUS-D9-T1-20235768-'.repeat(4);
    const matrix = encodeQrMatrix(payload, { ecLevel: 'M' });
    const base = renderQrToImageData(matrix, 6);
    const tilted = applyTrapezoidTilt(base, 0.25, 0.25);

    expect(jsQR(tilted.data, tilted.width, tilted.height)?.data).toBe(payload);
    expect(decodeImageDataSync(tilted)?.text).toBe(payload);
  });
});
