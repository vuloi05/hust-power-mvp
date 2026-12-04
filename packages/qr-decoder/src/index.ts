import {
  binarizeAdaptive,
  binarizeOtsu,
  createQrScratchBuffers,
  downscaleLuminance,
  extractLuminance,
  extractLuminanceRegion,
  invertBinaryInPlace,
  invertLuminance,
  normalizeContrastPercentile,
  sharpenLuminanceUnsharp,
  smoothLuminance3x3,
  upscaleLuminance2x,
} from './binarize.js';
import { decodeSampledGrid } from './decodeMatrix.js';
import { findFinderCenters, selectFinderTriplets } from './finder.js';
import {
  buildGridTransforms,
  getQuadCorners,
  sampleBinaryGrid,
  sampleLuminanceGrid,
} from './transform.js';
import type {
  QrDecodeMode,
  QrDecodeOptions,
  QrDecodeResult,
  QrImageDataLike,
  QrPoint,
  QrRoiRect,
  QrScratchBuffers,
} from './types.js';

export { createQrScratchBuffers };
export type {
  QrDecodeMode,
  QrDecodeOptions,
  QrDecodeResult,
  QrEncodingMode,
  QrErrorCorrectionLevel,
  QrImageDataLike,
  QrPoint,
  QrRoiRect,
  QrScratchBuffers,
} from './types.js';

const MAX_DECODE_DIMENSION = 2048;
const FAST_VIDEO_CAP_DIMENSION = 1280;
const FAST_VIDEO_PRIMARY_DIMENSION = 720;
const THOROUGH_PRIMARY_DIMENSION = 800;
const THOROUGH_SECONDARY_DIMENSION = 1400;
const MIN_ROI_DIMENSION = 48;
const UPSCALE_SOURCE_MIN_DIM = 480;
const UNSHARP_AMOUNT = 1.5;
const TEXT_ENCODER = new TextEncoder();

interface DetectedBarcodeLike {
  readonly rawValue?: string;
  readonly cornerPoints?: ReadonlyArray<{ readonly x: number; readonly y: number }>;
}

interface BarcodeDetectorLike {
  detect(source: unknown): Promise<readonly DetectedBarcodeLike[]>;
}

interface BarcodeDetectorConstructorLike {
  new (options?: { readonly formats?: readonly string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<readonly string[]>;
}

interface ClampedRoi {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

let cachedBarcodeDetector: {
  readonly ctor: BarcodeDetectorConstructorLike;
  readonly detectorPromise: Promise<BarcodeDetectorLike | null>;
} | null = null;

function getBarcodeDetectorCtor(): BarcodeDetectorConstructorLike | null {
  const g = globalThis as { readonly BarcodeDetector?: unknown };
  if (typeof g.BarcodeDetector === 'function') {
    return g.BarcodeDetector as BarcodeDetectorConstructorLike;
  }
  return null;
}

function getCachedBarcodeDetector(): Promise<BarcodeDetectorLike | null> | null {
  const Ctor = getBarcodeDetectorCtor();
  if (!Ctor) {
    cachedBarcodeDetector = null;
    return null;
  }
  if (cachedBarcodeDetector && cachedBarcodeDetector.ctor === Ctor) {
    return cachedBarcodeDetector.detectorPromise;
  }
  const detectorPromise = (async (): Promise<BarcodeDetectorLike | null> => {
    try {
      if (typeof Ctor.getSupportedFormats === 'function') {
        const supported = await Ctor.getSupportedFormats();
        if (!supported.includes('qr_code')) {
          return null;
        }
      }
      return new Ctor({ formats: ['qr_code'] });
    } catch {
      return null;
    }
  })();
  cachedBarcodeDetector = { ctor: Ctor, detectorPromise };
  return detectorPromise;
}

export function hasNativeBarcodeDetector(): boolean {
  return getBarcodeDetectorCtor() !== null;
}

function tryDecodeWithBinary(
  bin: Uint8Array,
  lum: Uint8Array,
  width: number,
  height: number,
  invScale: number,
): QrDecodeResult | null {
  const centers = findFinderCenters(bin, width, height);
  if (centers.length < 3) {
    return null;
  }
  const triplets = selectFinderTriplets(centers, bin, width, height);
  for (const triplet of triplets) {
    const estV = triplet.estimatedVersion;
    const candidateVersions: number[] = [estV];
    for (const delta of [-1, 1, -2, 2]) {
      const v = estV + delta;
      if (v >= 1 && v <= 40) {
        candidateVersions.push(v);
      }
    }

    for (const version of candidateVersions) {
      const size = 4 * version + 17;
      const transforms = buildGridTransforms(bin, width, height, triplet, version);
      for (const transform of transforms) {
        const lumGrid = sampleLuminanceGrid(lum, width, height, size, transform);
        const lumDecoded = lumGrid ? decodeSampledGrid(lumGrid, version) : null;
        const decoded =
          lumDecoded ??
          (() => {
            const binGrid = sampleBinaryGrid(bin, width, height, size, transform);
            return binGrid ? decodeSampledGrid(binGrid, version) : null;
          })();
        if (decoded) {
          const rawCorners = getQuadCorners(size, transform);
          const scaledCorners: readonly [QrPoint, QrPoint, QrPoint, QrPoint] = [
            { x: rawCorners[0].x * invScale, y: rawCorners[0].y * invScale },
            { x: rawCorners[1].x * invScale, y: rawCorners[1].y * invScale },
            { x: rawCorners[2].x * invScale, y: rawCorners[2].y * invScale },
            { x: rawCorners[3].x * invScale, y: rawCorners[3].y * invScale },
          ];
          return {
            text: decoded.text,
            rawBytes: decoded.rawBytes,
            version: decoded.version,
            ecLevel: decoded.ecLevel,
            engine: 'in-house',
            corners: scaledCorners,
          };
        }
      }
    }
  }
  return null;
}

function tryCorePasses(
  lum: Uint8Array,
  width: number,
  height: number,
  invScale: number,
  scratch: QrScratchBuffers,
  includeExtras: boolean,
  isPrimaryLevel: boolean,
): QrDecodeResult | null {
  // Pass 1: Adaptive local thresholding -> Global Otsu (reuses histogram from adaptive pass)
  const adaptiveBin = binarizeAdaptive(lum, width, height, undefined, scratch);
  const adaptiveHit = tryDecodeWithBinary(adaptiveBin, lum, width, height, invScale);
  if (adaptiveHit) {
    return adaptiveHit;
  }

  const otsuBin = binarizeOtsu(lum, scratch, true);
  const otsuHit = tryDecodeWithBinary(otsuBin, lum, width, height, invScale);
  if (otsuHit) {
    return otsuHit;
  }

  // Pass 2: Unsharp mask sharpening (rescues Gaussian blur sigma 1-2px and motion blur)
  const sharpened = sharpenLuminanceUnsharp(lum, width, height, UNSHARP_AMOUNT, scratch);
  const sharpAdaptive = binarizeAdaptive(sharpened, width, height, undefined, scratch);
  const sharpAdaptiveHit = tryDecodeWithBinary(
    sharpAdaptive,
    sharpened,
    width,
    height,
    invScale,
  );
  if (sharpAdaptiveHit) {
    return sharpAdaptiveHit;
  }

  if (isPrimaryLevel || includeExtras) {
    const sharpOtsu = binarizeOtsu(sharpened, scratch, true);
    const sharpOtsuHit = tryDecodeWithBinary(sharpOtsu, sharpened, width, height, invScale);
    if (sharpOtsuHit) {
      return sharpOtsuHit;
    }
  }

  // Pass 3: Percentile contrast normalization (rescues low-light, washed-out, and glare frames)
  if (isPrimaryLevel || includeExtras) {
    const normalized = normalizeContrastPercentile(lum, scratch);
    if (normalized) {
      const normAdaptive = binarizeAdaptive(normalized, width, height, undefined, scratch);
      const normAdaptiveHit = tryDecodeWithBinary(
        normAdaptive,
        normalized,
        width,
        height,
        invScale,
      );
      if (normAdaptiveHit) {
        return normAdaptiveHit;
      }

      const normOtsu = binarizeOtsu(normalized, scratch, true);
      const normOtsuHit = tryDecodeWithBinary(normOtsu, normalized, width, height, invScale);
      if (normOtsuHit) {
        return normOtsuHit;
      }
    }
  }

  if (includeExtras) {
    // Pass 4: 3x3 Gaussian smoothing (rescues JPEG ringing and high-frequency additive noise)
    const smoothed = smoothLuminance3x3(lum, width, height, scratch);
    const smoothedAdaptive = binarizeAdaptive(smoothed, width, height, undefined, scratch);
    const smoothedHit = tryDecodeWithBinary(
      smoothedAdaptive,
      smoothed,
      width,
      height,
      invScale,
    );
    if (smoothedHit) {
      return smoothedHit;
    }

    const smoothedOtsu = binarizeOtsu(smoothed, scratch, true);
    const smoothedOtsuHit = tryDecodeWithBinary(smoothedOtsu, smoothed, width, height, invScale);
    if (smoothedOtsuHit) {
      return smoothedOtsuHit;
    }
  }

  return null;
}

function tryInvertedCorePasses(
  lum: Uint8Array,
  width: number,
  height: number,
  invScale: number,
  scratch: QrScratchBuffers,
  includeExtras: boolean,
): QrDecodeResult | null {
  const invertedLum = invertLuminance(lum, scratch);
  const invAdaptive = binarizeAdaptive(invertedLum, width, height, undefined, scratch);
  const invAdaptiveHit = tryDecodeWithBinary(invAdaptive, invertedLum, width, height, invScale);
  if (invAdaptiveHit) {
    return invAdaptiveHit;
  }

  const invOtsu = binarizeOtsu(invertedLum, scratch, true);
  const invOtsuHit = tryDecodeWithBinary(invOtsu, invertedLum, width, height, invScale);
  if (invOtsuHit) {
    return invOtsuHit;
  }

  if (includeExtras) {
    const invSharp = sharpenLuminanceUnsharp(
      invertedLum,
      width,
      height,
      UNSHARP_AMOUNT,
      scratch,
    );
    const invSharpAdaptive = binarizeAdaptive(invSharp, width, height, undefined, scratch);
    const invSharpHit = tryDecodeWithBinary(
      invSharpAdaptive,
      invSharp,
      width,
      height,
      invScale,
    );
    if (invSharpHit) {
      return invSharpHit;
    }
  }

  return null;
}

function tryDecodeLuminanceLevel(
  lum: Uint8Array,
  width: number,
  height: number,
  invScale: number,
  scratch: QrScratchBuffers,
  options: {
    readonly tryInverted: boolean;
    readonly allowUpscale: boolean;
    readonly includeExtras: boolean;
    readonly isPrimaryLevel: boolean;
  },
): QrDecodeResult | null {
  if (!options.isPrimaryLevel) {
    // Secondary high-res pyramid levels target tiny/dense codes that missed downscaled passes
    const adaptiveBin = binarizeAdaptive(lum, width, height, undefined, scratch);
    const adaptiveHit = tryDecodeWithBinary(adaptiveBin, lum, width, height, invScale);
    if (adaptiveHit) {
      return adaptiveHit;
    }

    const otsuBin = binarizeOtsu(lum, scratch, true);
    const otsuHit = tryDecodeWithBinary(otsuBin, lum, width, height, invScale);
    if (otsuHit) {
      return otsuHit;
    }

    if (options.tryInverted) {
      const invertedLum = invertLuminance(lum, scratch);
      const invOtsuBin = invertBinaryInPlace(otsuBin);
      const invOtsuHit = tryDecodeWithBinary(invOtsuBin, invertedLum, width, height, invScale);
      if (invOtsuHit) {
        return invOtsuHit;
      }
    }

    if (options.includeExtras) {
      const sharpened = sharpenLuminanceUnsharp(lum, width, height, UNSHARP_AMOUNT, scratch);
      const sharpAdaptive = binarizeAdaptive(sharpened, width, height, undefined, scratch);
      const sharpHit = tryDecodeWithBinary(sharpAdaptive, sharpened, width, height, invScale);
      if (sharpHit) {
        return sharpHit;
      }
    }

    return null;
  }

  const normalHit = tryCorePasses(
    lum,
    width,
    height,
    invScale,
    scratch,
    options.includeExtras,
    true,
  );
  if (normalHit) {
    return normalHit;
  }

  // Pass 5: 2x bilinear upscale when source region is small (< 480px)
  if (options.allowUpscale && Math.min(width, height) < UPSCALE_SOURCE_MIN_DIM) {
    const up = upscaleLuminance2x(lum, width, height, scratch);
    const upInvScale = invScale * 0.5;
    const upAdaptive = binarizeAdaptive(up.lum, up.width, up.height, undefined, scratch);
    const upHit = tryDecodeWithBinary(upAdaptive, up.lum, up.width, up.height, upInvScale);
    if (upHit) {
      return upHit;
    }
    const upOtsu = binarizeOtsu(up.lum, scratch, true);
    const upOtsuHit = tryDecodeWithBinary(upOtsu, up.lum, up.width, up.height, upInvScale);
    if (upOtsuHit) {
      return upOtsuHit;
    }
    if (options.includeExtras) {
      const upSharp = sharpenLuminanceUnsharp(
        up.lum,
        up.width,
        up.height,
        UNSHARP_AMOUNT,
        scratch,
      );
      const upSharpAdaptive = binarizeAdaptive(
        upSharp,
        up.width,
        up.height,
        undefined,
        scratch,
      );
      const upSharpHit = tryDecodeWithBinary(
        upSharpAdaptive,
        upSharp,
        up.width,
        up.height,
        upInvScale,
      );
      if (upSharpHit) {
        return upSharpHit;
      }
    }
  }

  // Pass 6: Inverted polarity
  if (options.tryInverted) {
    const invertedHit = tryInvertedCorePasses(
      lum,
      width,
      height,
      invScale,
      scratch,
      options.includeExtras,
    );
    if (invertedHit) {
      return invertedHit;
    }
  }

  return null;
}

function buildPyramidDimensions(
  width: number,
  height: number,
  mode: QrDecodeMode,
  maxDimensionOverride?: number,
): number[] {
  const longest = Math.max(width, height);
  const defaultCap = mode === 'fast-video' ? FAST_VIDEO_CAP_DIMENSION : MAX_DECODE_DIMENSION;
  const rawCap =
    maxDimensionOverride !== undefined && Number.isFinite(maxDimensionOverride)
      ? Math.round(maxDimensionOverride)
      : defaultCap;
  const capDim = Math.max(MIN_ROI_DIMENSION, Math.min(MAX_DECODE_DIMENSION, rawCap));
  const primaryDim =
    mode === 'fast-video' ? FAST_VIDEO_PRIMARY_DIMENSION : THOROUGH_PRIMARY_DIMENSION;

  const firstTarget = Math.min(longest, primaryDim, capDim);
  const targets: number[] = [firstTarget];

  if (longest > firstTarget && capDim > firstTarget) {
    if (mode === 'fast-video') {
      targets.push(Math.min(longest, capDim));
    } else {
      const midTarget = Math.min(longest, THOROUGH_SECONDARY_DIMENSION, capDim);
      if (midTarget > firstTarget) {
        targets.push(midTarget);
      }
      const finalTarget = Math.min(longest, capDim);
      if (finalTarget > midTarget) {
        targets.push(finalTarget);
      }
    }
  }

  return targets;
}

function decodeLuminancePyramid(
  rawLum: Uint8Array,
  width: number,
  height: number,
  mode: QrDecodeMode,
  tryInverted: boolean,
  scratch: QrScratchBuffers,
  maxDimensionOverride?: number,
): QrDecodeResult | null {
  const targets = buildPyramidDimensions(width, height, mode, maxDimensionOverride);
  const allowUpscale = Math.min(width, height) < UPSCALE_SOURCE_MIN_DIM;

  for (let i = 0; i < targets.length; i += 1) {
    const targetDim = targets[i]!;
    const scaled = downscaleLuminance(rawLum, width, height, targetDim, scratch);
    const invScale = 1 / scaled.scale;
    const hit = tryDecodeLuminanceLevel(scaled.lum, scaled.width, scaled.height, invScale, scratch, {
      tryInverted,
      allowUpscale: allowUpscale && i === 0,
      includeExtras: mode === 'thorough' || i === 0,
      isPrimaryLevel: i === 0,
    });
    if (hit) {
      return hit;
    }
  }

  return null;
}

function clampRoiRect(
  roi: QrRoiRect | undefined,
  imgW: number,
  imgH: number,
): ClampedRoi | null {
  if (!roi) {
    return null;
  }
  if (
    !Number.isFinite(roi.x) ||
    !Number.isFinite(roi.y) ||
    !Number.isFinite(roi.width) ||
    !Number.isFinite(roi.height) ||
    roi.width <= 0 ||
    roi.height <= 0
  ) {
    return null;
  }
  const x0 = Math.max(0, Math.min(imgW - 1, Math.floor(roi.x)));
  const y0 = Math.max(0, Math.min(imgH - 1, Math.floor(roi.y)));
  const x1 = Math.max(0, Math.min(imgW, Math.ceil(roi.x + roi.width)));
  const y1 = Math.max(0, Math.min(imgH, Math.ceil(roi.y + roi.height)));
  const width = x1 - x0;
  const height = y1 - y0;
  if (width < MIN_ROI_DIMENSION || height < MIN_ROI_DIMENSION) {
    return null;
  }
  if (x0 === 0 && y0 === 0 && width >= imgW && height >= imgH) {
    return null;
  }
  return { x: x0, y: y0, width, height };
}

function offsetDecodeResult(result: QrDecodeResult, dx: number, dy: number): QrDecodeResult {
  if (!result.corners) {
    return result;
  }
  return {
    ...result,
    corners: [
      { x: result.corners[0].x + dx, y: result.corners[0].y + dy },
      { x: result.corners[1].x + dx, y: result.corners[1].y + dy },
      { x: result.corners[2].x + dx, y: result.corners[2].y + dy },
      { x: result.corners[3].x + dx, y: result.corners[3].y + dy },
    ],
  };
}

export function decodeImageDataSync(
  imageData: QrImageDataLike,
  options?: QrDecodeOptions,
): QrDecodeResult | null {
  if (
    !imageData ||
    !Number.isFinite(imageData.width) ||
    !Number.isFinite(imageData.height) ||
    imageData.width <= 0 ||
    imageData.height <= 0 ||
    imageData.data.length < imageData.width * imageData.height * 4
  ) {
    return null;
  }

  const mode: QrDecodeMode = options?.mode ?? 'thorough';
  const tryInverted = options?.tryInverted !== false;
  const scratch = options?.scratch ?? createQrScratchBuffers();

  // Attempt ROI crop first when provided and valid, with mandatory full-frame fallback on miss
  const clampedRoi = clampRoiRect(options?.roi, imageData.width, imageData.height);
  if (clampedRoi) {
    const roiLum = extractLuminanceRegion(
      imageData,
      clampedRoi.x,
      clampedRoi.y,
      clampedRoi.width,
      clampedRoi.height,
      scratch,
    );
    const roiHit = decodeLuminancePyramid(
      roiLum,
      clampedRoi.width,
      clampedRoi.height,
      mode,
      tryInverted,
      scratch,
      options?.maxDimension,
    );
    if (roiHit) {
      return offsetDecodeResult(roiHit, clampedRoi.x, clampedRoi.y);
    }
  }

  const rawLum = extractLuminance(imageData, scratch);
  return decodeLuminancePyramid(
    rawLum,
    imageData.width,
    imageData.height,
    mode,
    tryInverted,
    scratch,
    options?.maxDimension,
  );
}

function mapNativeDetections(detections: readonly DetectedBarcodeLike[]): QrDecodeResult | null {
  for (const hit of detections) {
    if (typeof hit.rawValue === 'string' && hit.rawValue.length > 0) {
      let corners: readonly [QrPoint, QrPoint, QrPoint, QrPoint] | undefined;
      if (hit.cornerPoints && hit.cornerPoints.length >= 4) {
        const [p0, p1, p2, p3] = hit.cornerPoints;
        if (
          p0 &&
          p1 &&
          p2 &&
          p3 &&
          Number.isFinite(p0.x) &&
          Number.isFinite(p0.y) &&
          Number.isFinite(p1.x) &&
          Number.isFinite(p1.y) &&
          Number.isFinite(p2.x) &&
          Number.isFinite(p2.y) &&
          Number.isFinite(p3.x) &&
          Number.isFinite(p3.y)
        ) {
          corners = [
            { x: p0.x, y: p0.y },
            { x: p1.x, y: p1.y },
            { x: p2.x, y: p2.y },
            { x: p3.x, y: p3.y },
          ];
        }
      }
      return {
        text: hit.rawValue,
        rawBytes: TEXT_ENCODER.encode(hit.rawValue),
        engine: 'barcode-detector',
        ...(corners ? { corners } : {}),
      };
    }
  }
  return null;
}

async function tryNativeBarcodeDetector(source: unknown): Promise<QrDecodeResult | null> {
  const detectorPromise = getCachedBarcodeDetector();
  if (!detectorPromise) {
    return null;
  }
  try {
    const detector = await detectorPromise;
    if (!detector) {
      return null;
    }
    const detections = await detector.detect(source);
    return mapNativeDetections(detections);
  } catch {
    return null;
  }
}

function createWorkingCanvas(
  width: number,
  height: number,
): HTMLCanvasElement | OffscreenCanvas | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(width, height);
  }
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  return null;
}

export async function decodeImageData(
  imageData: QrImageDataLike,
  options?: QrDecodeOptions,
): Promise<QrDecodeResult | null> {
  if (options?.preferNative !== false && hasNativeBarcodeDetector()) {
    const canvas = createWorkingCanvas(imageData.width, imageData.height);
    if (canvas && typeof ImageData !== 'undefined') {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const clamped = new Uint8ClampedArray(imageData.data);
        const browserImageData = new ImageData(clamped, imageData.width, imageData.height);
        ctx.putImageData(browserImageData, 0, 0);
        const nativeResult = await tryNativeBarcodeDetector(canvas);
        if (nativeResult) {
          return nativeResult;
        }
      }
    }
  }
  return decodeImageDataSync(imageData, options);
}

export async function decodeCanvasElement(
  canvas: HTMLCanvasElement,
  options?: QrDecodeOptions,
): Promise<QrDecodeResult | null> {
  if (canvas.width <= 0 || canvas.height <= 0) {
    return null;
  }
  if (options?.preferNative !== false && hasNativeBarcodeDetector()) {
    const nativeResult = await tryNativeBarcodeDetector(canvas);
    if (nativeResult) {
      return nativeResult;
    }
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return null;
  }
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return decodeImageDataSync(imageData, options);
}

export async function decodeVideoFrame(
  video: HTMLVideoElement,
  scratchCanvas?: HTMLCanvasElement,
  options?: QrDecodeOptions,
): Promise<QrDecodeResult | null> {
  if (video.videoWidth <= 0 || video.videoHeight <= 0 || video.readyState < 2) {
    return null;
  }
  if (options?.preferNative !== false && hasNativeBarcodeDetector()) {
    const nativeResult = await tryNativeBarcodeDetector(video);
    if (nativeResult) {
      return nativeResult;
    }
  }

  const mode: QrDecodeMode = options?.mode ?? 'fast-video';
  const maxDim = Math.max(
    MIN_ROI_DIMENSION,
    Math.min(
      MAX_DECODE_DIMENSION,
      Math.round(options?.maxDimension ?? (mode === 'fast-video' ? FAST_VIDEO_CAP_DIMENSION : MAX_DECODE_DIMENSION)),
    ),
  );
  const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
  const targetW = Math.max(1, Math.round(video.videoWidth * scale));
  const targetH = Math.max(1, Math.round(video.videoHeight * scale));

  const canvas = scratchCanvas ?? createWorkingCanvas(targetW, targetH);
  if (!canvas) {
    return null;
  }
  if (canvas.width !== targetW) {
    canvas.width = targetW;
  }
  if (canvas.height !== targetH) {
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return null;
  }
  ctx.drawImage(video, 0, 0, targetW, targetH);
  const imageData = ctx.getImageData(0, 0, targetW, targetH);

  const scaledRoi: QrRoiRect | undefined =
    options?.roi && scale < 1
      ? {
          x: options.roi.x * scale,
          y: options.roi.y * scale,
          width: options.roi.width * scale,
          height: options.roi.height * scale,
        }
      : options?.roi;

  const decoded = decodeImageDataSync(imageData, {
    ...options,
    mode,
    maxDimension: maxDim,
    roi: scaledRoi,
  });

  if (decoded && scale < 1 && decoded.corners) {
    const inv = 1 / scale;
    return {
      ...decoded,
      corners: [
        { x: decoded.corners[0].x * inv, y: decoded.corners[0].y * inv },
        { x: decoded.corners[1].x * inv, y: decoded.corners[1].y * inv },
        { x: decoded.corners[2].x * inv, y: decoded.corners[2].y * inv },
        { x: decoded.corners[3].x * inv, y: decoded.corners[3].y * inv },
      ],
    };
  }
  return decoded;
}

function loadHtmlImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (typeof URL === 'undefined' || typeof Image === 'undefined') {
      reject(new Error('Image decoding is unavailable in this environment'));
      return;
    }
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to load image file'));
    };
    img.src = objectUrl;
  });
}

export async function decodeImageFile(
  file: Blob,
  options?: QrDecodeOptions,
): Promise<QrDecodeResult | null> {
  if (!file || file.size === 0) {
    return null;
  }

  const mode: QrDecodeMode = options?.mode ?? 'thorough';
  const maxDim = Math.max(
    MIN_ROI_DIMENSION,
    Math.min(MAX_DECODE_DIMENSION, Math.round(options?.maxDimension ?? MAX_DECODE_DIMENSION)),
  );
  const resolvedOptions: QrDecodeOptions = {
    ...options,
    mode,
    maxDimension: maxDim,
  };

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const targetW = Math.max(1, Math.round(bitmap.width * scale));
      const targetH = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = createWorkingCanvas(targetW, targetH);
      if (!canvas) {
        return null;
      }
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        return null;
      }
      ctx.drawImage(bitmap, 0, 0, targetW, targetH);
      if (resolvedOptions.preferNative !== false && hasNativeBarcodeDetector()) {
        const nativeResult = await tryNativeBarcodeDetector(canvas);
        if (nativeResult) {
          return nativeResult;
        }
      }
      const imageData = ctx.getImageData(0, 0, targetW, targetH);
      return decodeImageDataSync(imageData, resolvedOptions);
    } finally {
      bitmap.close();
    }
  }

  const img = await loadHtmlImageFromBlob(file);
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
  const targetH = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = createWorkingCanvas(targetW, targetH);
  if (!canvas) {
    return null;
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return null;
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);
  const imageData = ctx.getImageData(0, 0, targetW, targetH);
  return decodeImageData(imageData, resolvedOptions);
}
