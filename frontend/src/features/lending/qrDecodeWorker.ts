import {
  createQrScratchBuffers,
  decodeImageData,
  type QrDecodeResult,
  type QrImageDataLike,
  type QrPoint,
  type QrRoiRect,
} from '@hust-power/qr-decoder';

export type QrDecodeWorkerRequest =
  | {
      readonly type: 'decode-bitmap';
      readonly id: number;
      readonly bitmap: ImageBitmap;
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly type: 'decode-imagedata';
      readonly id: number;
      readonly data: Uint8ClampedArray;
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly type: 'reset';
    };

export interface QrDecodeWorkerResultPayload {
  readonly text: string;
  readonly corners?: readonly [QrPoint, QrPoint, QrPoint, QrPoint];
}

export interface QrDecodeWorkerResponse {
  readonly type: 'result';
  readonly id: number;
  readonly result: QrDecodeWorkerResultPayload | null;
  readonly offscreenUnavailable?: boolean;
}

interface WorkerScopeLike {
  onmessage: ((event: MessageEvent<QrDecodeWorkerRequest>) => void) | null;
  postMessage: (message: QrDecodeWorkerResponse, transfer?: Transferable[]) => void;
}

const MIN_ROI_SIZE = 48;
const ROI_MIN_PADDING_PX = 40;
const ROI_PADDING_RATIO = 0.35;
const MAX_ROI_CONSECUTIVE_MISSES = 3;

const scratch = createQrScratchBuffers();
let roiHint: QrRoiRect | undefined;
let consecutiveMisses = 0;
let offscreen: OffscreenCanvas | null = null;
let offscreenCtx: OffscreenCanvasRenderingContext2D | null = null;

function deriveNextRoi(
  result: QrDecodeResult | null,
  frameWidth: number,
  frameHeight: number,
): QrRoiRect | undefined {
  if (!result?.corners || result.corners.length !== 4) {
    return undefined;
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const pt of result.corners) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
      return undefined;
    }
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }

  const bw = maxX - minX;
  const bh = maxY - minY;
  const pad = Math.max(ROI_MIN_PADDING_PX, Math.round(Math.max(bw, bh) * ROI_PADDING_RATIO));
  const x0 = Math.max(0, Math.floor(minX - pad));
  const y0 = Math.max(0, Math.floor(minY - pad));
  const x1 = Math.min(frameWidth, Math.ceil(maxX + pad));
  const y1 = Math.min(frameHeight, Math.ceil(maxY + pad));
  const width = x1 - x0;
  const height = y1 - y0;

  if (width < MIN_ROI_SIZE || height < MIN_ROI_SIZE) {
    return undefined;
  }
  return { x: x0, y: y0, width, height };
}

function getOffscreenContext(
  width: number,
  height: number,
): OffscreenCanvasRenderingContext2D | null {
  if (typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  if (!offscreen) {
    offscreen = new OffscreenCanvas(width, height);
    offscreenCtx = offscreen.getContext('2d', { willReadFrequently: true });
  } else {
    if (offscreen.width !== width) {
      offscreen.width = width;
    }
    if (offscreen.height !== height) {
      offscreen.height = height;
    }
    if (!offscreenCtx) {
      offscreenCtx = offscreen.getContext('2d', { willReadFrequently: true });
    }
  }
  return offscreenCtx;
}

async function decodeFrameImageData(imageData: QrImageDataLike): Promise<QrDecodeWorkerResultPayload | null> {
  const decoded = await decodeImageData(imageData, {
    mode: 'fast-video',
    scratch,
    ...(roiHint ? { roi: roiHint } : {}),
  });

  if (decoded && decoded.text.trim().length > 0) {
    roiHint = deriveNextRoi(decoded, imageData.width, imageData.height);
    consecutiveMisses = 0;
    return {
      text: decoded.text,
      ...(decoded.corners ? { corners: decoded.corners } : {}),
    };
  }

  consecutiveMisses += 1;
  if (consecutiveMisses >= MAX_ROI_CONSECUTIVE_MISSES) {
    roiHint = undefined;
    consecutiveMisses = 0;
  }
  return null;
}

const workerScope = globalThis as unknown as WorkerScopeLike;

if (typeof workerScope.postMessage === 'function') {
  workerScope.onmessage = (event: MessageEvent<QrDecodeWorkerRequest>): void => {
    const msg = event.data;
    if (!msg) {
      return;
    }

    if (msg.type === 'reset') {
      roiHint = undefined;
      consecutiveMisses = 0;
      return;
    }

    if (msg.type === 'decode-bitmap') {
      void (async () => {
        try {
          const ctx = getOffscreenContext(msg.width, msg.height);
          if (!ctx) {
            workerScope.postMessage({
              type: 'result',
              id: msg.id,
              result: null,
              offscreenUnavailable: true,
            });
            return;
          }
          ctx.drawImage(msg.bitmap, 0, 0, msg.width, msg.height);
          const imageData = ctx.getImageData(0, 0, msg.width, msg.height);
          const result = await decodeFrameImageData(imageData);
          workerScope.postMessage({ type: 'result', id: msg.id, result });
        } catch {
          workerScope.postMessage({ type: 'result', id: msg.id, result: null });
        } finally {
          msg.bitmap.close();
        }
      })();
      return;
    }

    if (msg.type === 'decode-imagedata') {
      void (async () => {
        try {
          const result = await decodeFrameImageData({
            width: msg.width,
            height: msg.height,
            data: msg.data,
          });
          workerScope.postMessage({ type: 'result', id: msg.id, result });
        } catch {
          workerScope.postMessage({ type: 'result', id: msg.id, result: null });
        }
      })();
    }
  };
}
