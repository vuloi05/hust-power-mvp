import fs from 'node:fs';
import path from 'node:path';
import {
  encodeQrMatrix,
  renderQrToImageData,
  type QrErrorCorrectionLevel,
  type QrMaskPattern,
} from '@hust-power/qr-encoder';
import QRCode from 'qrcode';
import { describe, expect, it } from 'vitest';
import {
  decodeImageData,
  decodeImageDataSync,
  hasNativeBarcodeDetector,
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

function sampleRgbaBilinear(img: QrImageDataLike, x: number, y: number): number {
  if (x < 0 || x >= img.width - 1 || y < 0 || y >= img.height - 1) {
    return 255;
  }
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const wx = x - x0;
  const wy = y - y0;
  const p00 = img.data[(y0 * img.width + x0) * 4] ?? 255;
  const p10 = img.data[(y0 * img.width + x0 + 1) * 4] ?? 255;
  const p01 = img.data[((y0 + 1) * img.width + x0) * 4] ?? 255;
  const p11 = img.data[((y0 + 1) * img.width + x0 + 1) * 4] ?? 255;
  const top = p00 + (p10 - p00) * wx;
  const bot = p01 + (p11 - p01) * wx;
  return top + (bot - top) * wy;
}

function rotateImage(img: QrImageDataLike, degrees: number): QrImageDataLike {
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const pad = Math.ceil(Math.hypot(img.width, img.height) * 1.15);
  const out = createBlankImage(pad, pad, 255);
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
      const gray = Math.round(sampleRgbaBilinear(img, sx, sy));
      const off = (y * pad + x) * 4;
      out.data[off] = gray;
      out.data[off + 1] = gray;
      out.data[off + 2] = gray;
      out.data[off + 3] = 255;
    }
  }
  return out;
}

function applyPerspectiveTilt(img: QrImageDataLike): QrImageDataLike {
  const w = Math.round(img.width * 1.25);
  const h = Math.round(img.height * 1.25);
  const out = createBlankImage(w, h, 245);
  const padX = (w - img.width) * 0.5;
  const padY = (h - img.height) * 0.5;

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const u = (x - padX) / img.width;
      const v = (y - padY) / img.height;
      // Mild keystone tilt: top slightly narrower, bottom slightly wider
      const denom = 1 + 0.12 * (v - 0.5) - 0.08 * (u - 0.5);
      const sx = ((u - 0.5) / denom + 0.5) * img.width;
      const sy = ((v - 0.5) / denom + 0.5) * img.height;
      const gray = Math.round(sampleRgbaBilinear(img, sx, sy));
      const off = (y * w + x) * 4;
      out.data[off] = gray;
      out.data[off + 1] = gray;
      out.data[off + 2] = gray;
      out.data[off + 3] = 255;
    }
  }
  return out;
}

function applyUnevenLighting(img: QrImageDataLike): QrImageDataLike {
  const out = createBlankImage(img.width, img.height, 255);
  for (let y = 0; y < img.height; y += 1) {
    for (let x = 0; x < img.width; x += 1) {
      const off = (y * img.width + x) * 4;
      const orig = img.data[off] ?? 255;
      // Diagonal shadow from bright 1.0 top-left to dim 0.35 bottom-right
      const factor = 1.0 - 0.65 * ((x / img.width + y / img.height) * 0.5);
      const val = Math.max(0, Math.min(255, Math.round(orig * factor + 25 * (1 - factor))));
      out.data[off] = val;
      out.data[off + 1] = val;
      out.data[off + 2] = val;
      out.data[off + 3] = 255;
    }
  }
  return out;
}

function applyGaussianBlur3x3(img: QrImageDataLike): QrImageDataLike {
  const out = createBlankImage(img.width, img.height, 255);
  for (let y = 0; y < img.height; y += 1) {
    for (let x = 0; x < img.width; x += 1) {
      let acc = 0;
      let weightSum = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const sy = Math.max(0, Math.min(img.height - 1, y + dy));
          const sx = Math.max(0, Math.min(img.width - 1, x + dx));
          const w = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
          acc += (img.data[(sy * img.width + sx) * 4] ?? 255) * w;
          weightSum += w;
        }
      }
      const val = Math.round(acc / weightSum);
      const off = (y * img.width + x) * 4;
      out.data[off] = val;
      out.data[off + 1] = val;
      out.data[off + 2] = val;
      out.data[off + 3] = 255;
    }
  }
  return out;
}

function invertImage(img: QrImageDataLike): QrImageDataLike {
  const data = new Uint8ClampedArray(img.data.length);
  for (let i = 0; i < img.width * img.height; i += 1) {
    const off = i * 4;
    data[off] = 255 - (img.data[off] ?? 0);
    data[off + 1] = 255 - (img.data[off + 1] ?? 0);
    data[off + 2] = 255 - (img.data[off + 2] ?? 0);
    data[off + 3] = 255;
  }
  return { width: img.width, height: img.height, data };
}

function renderReferenceQrCode(
  text: string,
  ecLevel: QrErrorCorrectionLevel,
  modulePx = 8,
  quietZone = 4,
): QrImageDataLike {
  const qr = QRCode.create(text, { errorCorrectionLevel: ecLevel });
  const size = qr.modules.size;
  const total = size + quietZone * 2;
  const dim = total * modulePx;
  const img = createBlankImage(dim, dim, 255);
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (qr.modules.get(r, c)) {
        const y0 = (r + quietZone) * modulePx;
        const x0 = (c + quietZone) * modulePx;
        for (let dy = 0; dy < modulePx; dy += 1) {
          for (let dx = 0; dx < modulePx; dx += 1) {
            const off = ((y0 + dy) * dim + (x0 + dx)) * 4;
            img.data[off] = 0;
            img.data[off + 1] = 0;
            img.data[off + 2] = 0;
            img.data[off + 3] = 255;
          }
        }
      }
    }
  }
  return img;
}

describe('@hust-power/qr-decoder', () => {
  it('decodes real sample Server/1c4eff571bc89b96c2d9.jpg to exact "20235776" when present', () => {
    const samplePath = path.resolve(
      import.meta.dirname,
      '../../../../Server/1c4eff571bc89b96c2d9.jpg',
    );
    if (!fs.existsSync(samplePath)) {
      return;
    }
    const jpegBytes = fs.readFileSync(samplePath);
    const imageData = decodeBaselineJpeg(jpegBytes);
    expect(imageData.width).toBe(445);
    expect(imageData.height).toBe(454);

    const result = decodeImageDataSync(imageData);
    expect(result).not.toBeNull();
    expect(result?.text).toBe('20235776');
    expect(result?.engine).toBe('in-house');
  });

  it('round-trips @hust-power/qr-encoder across Versions 1-15, L/M/Q/H, all 8 masks, and UTF-8 vi/ja', () => {
    const payloads = [
      '20235776',
      'PL-0042',
      'powerlink://hold/PL-0042/20235768',
      'POWERLINK:HOLD:17:PL-0042',
      'Đại học Bách khoa Hà Nội',
      '東京工業大学 電源貸出システム 100W',
    ];
    const levels: readonly QrErrorCorrectionLevel[] = ['L', 'M', 'Q', 'H'];

    for (const payload of payloads) {
      for (const ecLevel of levels) {
        const matrix = encodeQrMatrix(payload, { ecLevel });
        const img = renderQrToImageData(matrix, 6);
        const decoded = decodeImageDataSync(img);
        expect(decoded?.text).toBe(payload);
        expect(decoded?.version).toBe(matrix.version);
        expect(decoded?.ecLevel).toBe(ecLevel);
        expect(decoded?.engine).toBe('in-house');
      }
    }

    const versionPayloads: ReadonlyArray<readonly [number, string]> = [
      [1, '20235776'],
      [2, 'PL-0042/20235768'],
      [3, 'powerlink://hold/PL-0042/20235768'],
      [5, 'powerlink://hold/PL-0042/20235768'],
      [7, 'powerlink://hold/PL-0042/20235768'],
      [10, 'powerlink://hold/PL-0042/20235768'],
      [15, 'powerlink://hold/PL-0042/20235768'],
    ];

    for (const [targetVersion, payload] of versionPayloads) {
      const m = encodeQrMatrix(payload, {
        ecLevel: 'M',
        minVersion: targetVersion,
        maxVersion: targetVersion,
      });
      const img = renderQrToImageData(m, 5);
      const decoded = decodeImageDataSync(img);
      expect(decoded?.text).toBe(payload);
      expect(decoded?.version).toBe(targetVersion);
    }

    const masks: readonly QrMaskPattern[] = [0, 1, 2, 3, 4, 5, 6, 7];
    for (const maskPattern of masks) {
      const m = encodeQrMatrix('powerlink://hold/PL-0042/20235768', {
        ecLevel: 'Q',
        maskPattern,
      });
      const img = renderQrToImageData(m, 6);
      expect(decodeImageDataSync(img)?.text).toBe('powerlink://hold/PL-0042/20235768');
    }
  });

  it('cross-validates against independent reference qrcode library across payloads and EC levels', () => {
    const payloads = [
      '20235776',
      'powerlink://hold/PL-0042/20235768',
      'https://hustpower.id.vn/map/D9/D9-306',
      'Sinh viên Bách Khoa Hà Nội - Phòng D9-306',
      'HUST-POWER-LONGER-PAYLOAD-0123456789-ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    ];
    const levels: readonly QrErrorCorrectionLevel[] = ['L', 'M', 'Q', 'H'];

    for (const payload of payloads) {
      for (const ec of levels) {
        const img = renderReferenceQrCode(payload, ec, 6, 4);
        const decoded = decodeImageDataSync(img);
        expect(decoded?.text).toBe(payload);
        expect(decoded?.ecLevel).toBe(ec);
      }
    }
  });

  it('survives rotation (+/-25 deg, 90/180/270), perspective tilt, uneven lighting, blur, tight quiet zone, and inverted contrast', () => {
    const payload = 'powerlink://hold/PL-0042/20235768';
    const baseMatrix = encodeQrMatrix(payload, { ecLevel: 'M' });
    const baseImg = renderQrToImageData(baseMatrix, 8);

    // Rotations
    for (const angle of [-25, -15, 15, 25, 90, 180, 270]) {
      const rotated = rotateImage(baseImg, angle);
      const hit = decodeImageDataSync(rotated);
      expect(hit?.text).toBe(payload);
    }

    // Mild perspective tilt
    const tilted = applyPerspectiveTilt(baseImg);
    expect(decodeImageDataSync(tilted)?.text).toBe(payload);

    // Uneven lighting gradient
    const shadowed = applyUnevenLighting(baseImg);
    expect(decodeImageDataSync(shadowed)?.text).toBe(payload);

    // Gaussian blur 3x3
    const blurred = applyGaussianBlur3x3(baseImg);
    expect(decodeImageDataSync(blurred)?.text).toBe(payload);

    // Small quiet zone (2 modules)
    const tightMatrix = encodeQrMatrix(payload, { ecLevel: 'M', quietZone: 2 });
    const tightImg = renderQrToImageData(tightMatrix, 7);
    expect(decodeImageDataSync(tightImg)?.text).toBe(payload);

    // Inverted contrast (light modules on dark background)
    const inverted = invertImage(baseImg);
    expect(decodeImageDataSync(inverted, { tryInverted: true })?.text).toBe(payload);
    expect(decodeImageDataSync(inverted, { tryInverted: false })).toBeNull();
  });

  it('recovers from module corruption via GF(256) Reed-Solomon error correction', () => {
    const payload = '20235776';
    const m = encodeQrMatrix(payload, { ecLevel: 'H' });
    const modulePx = 8;
    const img = renderQrToImageData(m, modulePx);

    // Flip a 2x2 patch of data modules inside the lower-right data region
    for (let dy = 0; dy < modulePx * 2; dy += 1) {
      for (let dx = 0; dx < modulePx * 2; dx += 1) {
        const y = (m.quietZone + 14) * modulePx + dy;
        const x = (m.quietZone + 14) * modulePx + dx;
        const off = (y * img.width + x) * 4;
        const inv = 255 - (img.data[off] ?? 0);
        img.data[off] = inv;
        img.data[off + 1] = inv;
        img.data[off + 2] = inv;
      }
    }

    expect(decodeImageDataSync(img)?.text).toBe(payload);
  });

  it('decodes QR placed below dark printed header bars and under combined rotation + uneven lighting + blur', () => {
    const payload = '20235776';
    const qrImg = renderQrToImageData(encodeQrMatrix(payload, { ecLevel: 'M' }), 7);
    const cardW = qrImg.width + 80;
    const cardH = qrImg.height + 140;
    const card = createBlankImage(cardW, cardH, 248);

    // Draw simulated dark text header bars above QR symbol
    for (let y = 30; y < 78; y += 14) {
      for (let x = 35; x < cardW - 35; x += 1) {
        if ((x % 17) < 11) {
          for (let dy = 0; dy < 7; dy += 1) {
            const off = ((y + dy) * cardW + x) * 4;
            card.data[off] = 20;
            card.data[off + 1] = 20;
            card.data[off + 2] = 20;
          }
        }
      }
    }

    // Paste QR symbol in lower section
    const offsetX = 40;
    const offsetY = 110;
    for (let y = 0; y < qrImg.height; y += 1) {
      for (let x = 0; x < qrImg.width; x += 1) {
        const srcOff = (y * qrImg.width + x) * 4;
        const dstOff = ((offsetY + y) * cardW + (offsetX + x)) * 4;
        card.data[dstOff] = qrImg.data[srcOff]!;
        card.data[dstOff + 1] = qrImg.data[srcOff + 1]!;
        card.data[dstOff + 2] = qrImg.data[srcOff + 2]!;
        card.data[dstOff + 3] = 255;
      }
    }

    expect(decodeImageDataSync(card)?.text).toBe(payload);

    // Combined camera stress: rotate +20 deg, uneven shadow, and 3x3 blur
    const combined = applyGaussianBlur3x3(applyUnevenLighting(rotateImage(card, 20)));
    expect(decodeImageDataSync(combined)?.text).toBe(payload);
  });

  it('handles Node environment safely and supports async decodeImageData, canvas, video, and BarcodeDetector paths', async () => {
    expect(typeof hasNativeBarcodeDetector()).toBe('boolean');
    const matrix = encodeQrMatrix('20235776');
    const img = renderQrToImageData(matrix, 6);
    const asyncResult = await decodeImageData(img);
    expect(asyncResult?.text).toBe('20235776');

    const { decodeCanvasElement, decodeVideoFrame } = await import('../index.js');

    const mockCanvas = {
      width: img.width,
      height: img.height,
      getContext: () => ({
        getImageData: () => img,
        drawImage: () => {},
      }),
    } as unknown as HTMLCanvasElement;
    expect((await decodeCanvasElement(mockCanvas))?.text).toBe('20235776');

    const mockVideo = {
      videoWidth: img.width,
      videoHeight: img.height,
      readyState: 4,
    } as unknown as HTMLVideoElement;
    expect((await decodeVideoFrame(mockVideo, mockCanvas))?.text).toBe('20235776');

    // Mock BarcodeDetector fast path cleanly
    const g = globalThis as { BarcodeDetector?: unknown };
    const prevDetector = g.BarcodeDetector;
    class MockBarcodeDetector {
      static async getSupportedFormats() {
        return ['qr_code'];
      }
      async detect() {
        return [
          {
            rawValue: 'powerlink://hold/PL-0042/20235768',
            cornerPoints: [
              { x: 0, y: 0 },
              { x: 100, y: 0 },
              { x: 100, y: 100 },
              { x: 0, y: 100 },
            ],
          },
        ];
      }
    }
    g.BarcodeDetector = MockBarcodeDetector;
    try {
      expect(hasNativeBarcodeDetector()).toBe(true);
      const nativeHit = await decodeCanvasElement(mockCanvas);
      expect(nativeHit?.engine).toBe('barcode-detector');
      expect(nativeHit?.text).toBe('powerlink://hold/PL-0042/20235768');

      // preferNative: false forces in-house engine even when BarcodeDetector exists
      const forcedInHouse = await decodeCanvasElement(mockCanvas, { preferNative: false });
      expect(forcedInHouse?.engine).toBe('in-house');
      expect(forcedInHouse?.text).toBe('20235776');
    } finally {
      if (prevDetector === undefined) {
        delete g.BarcodeDetector;
      } else {
        g.BarcodeDetector = prevDetector;
      }
    }

    const empty = createBlankImage(64, 64, 255);
    expect(decodeImageDataSync(empty)).toBeNull();
    expect(decodeImageDataSync({ width: 0, height: 0, data: new Uint8ClampedArray(0) })).toBeNull();
  });
});
