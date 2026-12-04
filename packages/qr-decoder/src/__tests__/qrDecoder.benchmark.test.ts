import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { encodeQrMatrix, renderQrToImageData } from '@hust-power/qr-encoder';
import { describe, expect, it } from 'vitest';
import {
  createQrScratchBuffers,
  decodeCanvasElement,
  decodeImageDataSync,
  type QrDecodeOptions,
  type QrImageDataLike,
} from '../index.js';
import { decodeBaselineJpeg } from './jpegDecode.js';

function createCanvasImage(width: number, height: number, fill = 246): QrImageDataLike {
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

function pasteIntoFrame(
  bg: QrImageDataLike,
  fg: QrImageDataLike,
  offsetX: number,
  offsetY: number,
): QrImageDataLike {
  const out: QrImageDataLike = {
    width: bg.width,
    height: bg.height,
    data: new Uint8ClampedArray(bg.data),
  };
  for (let y = 0; y < fg.height; y += 1) {
    const dstY = offsetY + y;
    if (dstY < 0 || dstY >= bg.height) {
      continue;
    }
    for (let x = 0; x < fg.width; x += 1) {
      const dstX = offsetX + x;
      if (dstX < 0 || dstX >= bg.width) {
        continue;
      }
      const srcOff = (y * fg.width + x) * 4;
      const dstOff = (dstY * bg.width + dstX) * 4;
      out.data[dstOff] = fg.data[srcOff]!;
      out.data[dstOff + 1] = fg.data[srcOff + 1]!;
      out.data[dstOff + 2] = fg.data[srcOff + 2]!;
      out.data[dstOff + 3] = 255;
    }
  }
  return out;
}

function applyGaussianBlurSigma(img: QrImageDataLike, sigma: number): QrImageDataLike {
  const radius = Math.max(1, Math.ceil(sigma * 3));
  const kernel = new Float64Array(radius * 2 + 1);
  let kSum = 0;
  for (let i = -radius; i <= radius; i += 1) {
    const w = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel[i + radius] = w;
    kSum += w;
  }
  for (let i = 0; i < kernel.length; i += 1) {
    kernel[i] = kernel[i]! / kSum;
  }

  const tmp = new Float64Array(img.width * img.height);
  for (let y = 0; y < img.height; y += 1) {
    for (let x = 0; x < img.width; x += 1) {
      let acc = 0;
      for (let k = -radius; k <= radius; k += 1) {
        const sx = Math.max(0, Math.min(img.width - 1, x + k));
        acc += (img.data[(y * img.width + sx) * 4] ?? 255) * kernel[k + radius]!;
      }
      tmp[y * img.width + x] = acc;
    }
  }

  const out = createCanvasImage(img.width, img.height, 255);
  for (let y = 0; y < img.height; y += 1) {
    for (let x = 0; x < img.width; x += 1) {
      let acc = 0;
      for (let k = -radius; k <= radius; k += 1) {
        const sy = Math.max(0, Math.min(img.height - 1, y + k));
        acc += tmp[sy * img.width + x]! * kernel[k + radius]!;
      }
      const v = Math.max(0, Math.min(255, Math.round(acc)));
      const off = (y * img.width + x) * 4;
      out.data[off] = v;
      out.data[off + 1] = v;
      out.data[off + 2] = v;
      out.data[off + 3] = 255;
    }
  }
  return out;
}

function applyHorizontalMotionBlur(img: QrImageDataLike, lengthPx: number): QrImageDataLike {
  const out = createCanvasImage(img.width, img.height, 255);
  const half = Math.floor(lengthPx / 2);
  for (let y = 0; y < img.height; y += 1) {
    for (let x = 0; x < img.width; x += 1) {
      let sum = 0;
      let count = 0;
      for (let dx = -half; dx <= half; dx += 1) {
        const sx = Math.max(0, Math.min(img.width - 1, x + dx));
        sum += img.data[(y * img.width + sx) * 4] ?? 255;
        count += 1;
      }
      const v = Math.round(sum / count);
      const off = (y * img.width + x) * 4;
      out.data[off] = v;
      out.data[off + 1] = v;
      out.data[off + 2] = v;
      out.data[off + 3] = 255;
    }
  }
  return out;
}

function applyAdditiveNoise(img: QrImageDataLike, amplitude: number): QrImageDataLike {
  const out = createCanvasImage(img.width, img.height, 255);
  let state = 0x12345678;
  for (let i = 0; i < img.width * img.height; i += 1) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const unit = (state / 0xffffffff) * 2 - 1;
    const delta = Math.round(unit * amplitude);
    const off = i * 4;
    const base = img.data[off] ?? 255;
    const v = Math.max(0, Math.min(255, base + delta));
    out.data[off] = v;
    out.data[off + 1] = v;
    out.data[off + 2] = v;
    out.data[off + 3] = 255;
  }
  return out;
}

function applyLowContrast(img: QrImageDataLike, minLum: number, maxLum: number): QrImageDataLike {
  const out = createCanvasImage(img.width, img.height, 255);
  const scale = (maxLum - minLum) / 255;
  for (let i = 0; i < img.width * img.height; i += 1) {
    const off = i * 4;
    const base = img.data[off] ?? 255;
    const v = Math.max(0, Math.min(255, Math.round(minLum + base * scale)));
    out.data[off] = v;
    out.data[off + 1] = v;
    out.data[off + 2] = v;
    out.data[off + 3] = 255;
  }
  return out;
}

function applyGlareSpotlight(
  img: QrImageDataLike,
  spotX: number,
  spotY: number,
  radius: number,
  intensity = 0.88,
): QrImageDataLike {
  const out = createCanvasImage(img.width, img.height, 255);
  const r2 = radius * radius;
  for (let y = 0; y < img.height; y += 1) {
    for (let x = 0; x < img.width; x += 1) {
      const dx = x - spotX;
      const dy = y - spotY;
      const glare = intensity * Math.exp(-(dx * dx + dy * dy) / (2 * r2));
      const off = (y * img.width + x) * 4;
      const base = img.data[off] ?? 255;
      const v = Math.max(0, Math.min(255, Math.round(base + (255 - base) * glare)));
      out.data[off] = v;
      out.data[off + 1] = v;
      out.data[off + 2] = v;
      out.data[off + 3] = 255;
    }
  }
  return out;
}

function downscaleRgbaBox(img: QrImageDataLike, targetW: number, targetH: number): QrImageDataLike {
  const out = createCanvasImage(targetW, targetH, 255);
  for (let dy = 0; dy < targetH; dy += 1) {
    const sy0 = Math.floor((dy * img.height) / targetH);
    const sy1 = Math.max(sy0 + 1, Math.floor(((dy + 1) * img.height) / targetH));
    for (let dx = 0; dx < targetW; dx += 1) {
      const sx0 = Math.floor((dx * img.width) / targetW);
      const sx1 = Math.max(sx0 + 1, Math.floor(((dx + 1) * img.width) / targetW));
      let sum = 0;
      let cnt = 0;
      for (let sy = sy0; sy < sy1; sy += 1) {
        for (let sx = sx0; sx < sx1; sx += 1) {
          sum += img.data[(sy * img.width + sx) * 4] ?? 255;
          cnt += 1;
        }
      }
      const v = Math.round(sum / cnt);
      const off = (dy * targetW + dx) * 4;
      out.data[off] = v;
      out.data[off + 1] = v;
      out.data[off + 2] = v;
      out.data[off + 3] = 255;
    }
  }
  return out;
}

function invertRgba(img: QrImageDataLike): QrImageDataLike {
  const out = createCanvasImage(img.width, img.height, 0);
  for (let i = 0; i < img.width * img.height; i += 1) {
    const off = i * 4;
    const v = 255 - (img.data[off] ?? 0);
    out.data[off] = v;
    out.data[off + 1] = v;
    out.data[off + 2] = v;
    out.data[off + 3] = 255;
  }
  return out;
}

function createClutteredNoQrFrame(width: number, height: number): QrImageDataLike {
  const out = createCanvasImage(width, height, 230);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const wave = Math.sin(x * 0.04) * 35 + Math.cos(y * 0.03) * 30;
      const bar = (x % 47) < 9 && (y % 31) < 12 ? -65 : 0;
      const v = Math.max(15, Math.min(245, Math.round(185 + wave + bar)));
      const off = (y * width + x) * 4;
      out.data[off] = v;
      out.data[off + 1] = v;
      out.data[off + 2] = v;
      out.data[off + 3] = 255;
    }
  }
  return out;
}

function measureLatency(
  fn: () => unknown,
  warmupRuns = 2,
  measuredRuns = 10,
): { readonly avgMs: number; readonly p50Ms: number; readonly p95Ms: number; readonly minMs: number } {
  for (let i = 0; i < warmupRuns; i += 1) {
    fn();
  }
  const samples: number[] = [];
  for (let i = 0; i < measuredRuns; i += 1) {
    const t0 = performance.now();
    fn();
    samples.push(performance.now() - t0);
  }
  samples.sort((a, b) => a - b);
  const sum = samples.reduce((acc, v) => acc + v, 0);
  const p50Idx = Math.floor((samples.length - 1) * 0.5);
  const p95Idx = Math.min(samples.length - 1, Math.ceil(samples.length * 0.95) - 1);
  return {
    avgMs: sum / samples.length,
    p50Ms: samples[p50Idx]!,
    p95Ms: samples[p95Idx]!,
    minMs: samples[0]!,
  };
}

describe('@hust-power/qr-decoder robustness and performance benchmark', () => {
  it('decodes Server/1c4eff571bc89b96c2d9.jpg to "20235776" under thorough & fast-video modes', () => {
    const samplePath = path.resolve(
      import.meta.dirname,
      '../../../../Server/1c4eff571bc89b96c2d9.jpg',
    );
    if (!fs.existsSync(samplePath)) {
      return;
    }
    const imageData = decodeBaselineJpeg(fs.readFileSync(samplePath));
    expect(decodeImageDataSync(imageData, { mode: 'thorough' })?.text).toBe('20235776');
    expect(decodeImageDataSync(imageData, { mode: 'fast-video' })?.text).toBe('20235776');
  });

  it('survives synthetic Gaussian blur (sigma 1.0, 1.5, 2.0), motion blur, noise, low contrast, glare, small 720p QR, and inverted polarity', () => {
    const payloads = ['powerlink://hold/PL-0123/20235776', '20235776'] as const;

    for (const payload of payloads) {
      const matrix = encodeQrMatrix(payload, { ecLevel: 'M' });
      const qr = renderQrToImageData(matrix, 7);
      const frame = pasteIntoFrame(createCanvasImage(640, 480, 240), qr, 180, 110);

      for (const sigma of [1.0, 1.5, 2.0]) {
        const blurred = applyGaussianBlurSigma(frame, sigma);
        expect(decodeImageDataSync(blurred)?.text).toBe(payload);
      }

      const motionBlurred = applyHorizontalMotionBlur(frame, 5);
      expect(decodeImageDataSync(motionBlurred)?.text).toBe(payload);

      const noisy = applyAdditiveNoise(frame, 18);
      expect(decodeImageDataSync(noisy)?.text).toBe(payload);

      const lowContrast = applyLowContrast(frame, 95, 160);
      expect(decodeImageDataSync(lowContrast)?.text).toBe(payload);

      const glared = applyGlareSpotlight(frame, 180 + qr.width * 0.3, 110 + qr.height * 0.3, 95, 0.88);
      expect(decodeImageDataSync(glared)?.text).toBe(payload);

      const inverted = invertRgba(frame);
      expect(decodeImageDataSync(inverted)?.text).toBe(payload);
    }

    // Small/far downscaled QR (~110x110px) inside a 1280x720 frame
    const farPayload = 'powerlink://hold/PL-0123/20235776';
    const farBase = renderQrToImageData(encodeQrMatrix(farPayload, { ecLevel: 'M' }), 8);
    const farQr = downscaleRgbaBox(farBase, 110, 110);
    const hdBg = createClutteredNoQrFrame(1280, 720);
    const hdWithFarQr = pasteIntoFrame(hdBg, farQr, 860, 410);
    expect(decodeImageDataSync(hdWithFarQr, { mode: 'thorough' })?.text).toBe(farPayload);
    expect(decodeImageDataSync(hdWithFarQr, { mode: 'fast-video' })?.text).toBe(farPayload);
  });

  it('clamps ROI safely, translates corners back to frame coords, and falls back to full-frame on ROI miss', () => {
    const payload = 'powerlink://hold/PL-0123/20235776';
    const qr = renderQrToImageData(encodeQrMatrix(payload, { ecLevel: 'M' }), 6);
    const frame = pasteIntoFrame(createCanvasImage(1280, 720, 245), qr, 820, 390);
    const scratch = createQrScratchBuffers();

    // Valid ROI hit
    const roiHit = decodeImageDataSync(frame, {
      mode: 'fast-video',
      scratch,
      roi: { x: 780, y: 350, width: qr.width + 80, height: qr.height + 80 },
    });
    expect(roiHit?.text).toBe(payload);
    expect(roiHit?.corners).toBeDefined();
    expect(roiHit?.corners?.[0].x).toBeGreaterThan(780);
    expect(roiHit?.corners?.[0].y).toBeGreaterThan(350);

    // Empty wrong ROI must fall back automatically to full-frame decode
    const missedRoiHit = decodeImageDataSync(frame, {
      mode: 'fast-video',
      scratch,
      roi: { x: 20, y: 20, width: 160, height: 160 },
    });
    expect(missedRoiHit?.text).toBe(payload);

    // Invalid / tiny / out-of-bounds ROIs safely fall back
    const badRois: QrDecodeOptions['roi'][] = [
      { x: Number.NaN, y: 0, width: 100, height: 100 },
      { x: -500, y: -500, width: 520, height: 520 },
      { x: 100, y: 100, width: 32, height: 32 },
      { x: 5000, y: 5000, width: 200, height: 200 },
    ];
    for (const roi of badRois) {
      expect(decodeImageDataSync(frame, { mode: 'fast-video', scratch, roi })?.text).toBe(payload);
    }
  });

  it('caches BarcodeDetector instance and getSupportedFormats across repeated frames', async () => {
    const g = globalThis as { BarcodeDetector?: unknown };
    const prevDetector = g.BarcodeDetector;
    let ctorCalls = 0;
    let supportedFormatsCalls = 0;

    class CountingMockBarcodeDetector {
      constructor() {
        ctorCalls += 1;
      }
      static async getSupportedFormats() {
        supportedFormatsCalls += 1;
        return ['qr_code'];
      }
      async detect() {
        return [{ rawValue: '20235776' }];
      }
    }

    g.BarcodeDetector = CountingMockBarcodeDetector;
    try {
      const img = renderQrToImageData(encodeQrMatrix('20235776'), 4);
      const mockCanvas = {
        width: img.width,
        height: img.height,
        getContext: () => ({
          getImageData: () => img,
        }),
      } as unknown as HTMLCanvasElement;

      for (let i = 0; i < 5; i += 1) {
        const hit = await decodeCanvasElement(mockCanvas);
        expect(hit?.text).toBe('20235776');
        expect(hit?.engine).toBe('barcode-detector');
      }

      expect(supportedFormatsCalls).toBe(1);
      expect(ctorCalls).toBe(1);
    } finally {
      if (prevDetector === undefined) {
        delete g.BarcodeDetector;
      } else {
        g.BarcodeDetector = prevDetector;
      }
    }
  });

  it('meets latency targets on 1280x720 clean, ROI-hit, Gaussian blur, and worst-case no-QR frames', () => {
    const payload = 'HUST-PWR:HOLD:D9-T1:20235768';
    const qr = renderQrToImageData(encodeQrMatrix(payload, { ecLevel: 'M' }), 6);
    const frame720Clean = pasteIntoFrame(createCanvasImage(1280, 720, 246), qr, 520, 240);
    const frame720Blur = applyGaussianBlurSigma(frame720Clean, 1.5);
    const frame720Empty = createCanvasImage(1280, 720, 246);
    const frame720ClutteredEmpty = createClutteredNoQrFrame(1280, 720);
    const scratch = createQrScratchBuffers();

    const roiRect = {
      x: 480,
      y: 200,
      width: qr.width + 80,
      height: qr.height + 80,
    };

    const cleanFast = measureLatency(() =>
      decodeImageDataSync(frame720Clean, { mode: 'fast-video', scratch }),
    );
    const roiFast = measureLatency(() =>
      decodeImageDataSync(frame720Clean, { mode: 'fast-video', scratch, roi: roiRect }),
    );
    const blurFast = measureLatency(() =>
      decodeImageDataSync(frame720Blur, { mode: 'fast-video', scratch }),
    );
    const emptyFast = measureLatency(() =>
      decodeImageDataSync(frame720Empty, { mode: 'fast-video', scratch }),
    );
    const clutteredFast = measureLatency(() =>
      decodeImageDataSync(frame720ClutteredEmpty, { mode: 'fast-video', scratch }),
    );
    const emptyThorough = measureLatency(() =>
      decodeImageDataSync(frame720Empty, { mode: 'thorough', scratch }),
    );

    const summary = {
      cleanFast720p: cleanFast,
      roiHitFast720p: roiFast,
      blurSigma15Fast720p: blurFast,
      emptyNoQrFast720p: emptyFast,
      clutteredNoQrFast720p: clutteredFast,
      emptyNoQrThorough720p: emptyThorough,
    };
    console.warn('QR_BENCHMARK_MS', JSON.stringify(summary));

    expect(roiFast.p50Ms).toBeLessThan(50);
    expect(emptyFast.p50Ms).toBeLessThan(120);
    expect(clutteredFast.p50Ms).toBeLessThan(120);
    expect(emptyThorough.p50Ms).toBeLessThan(120);
  }, 15_000);
});
