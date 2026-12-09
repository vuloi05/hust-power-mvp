import { encodeQrMatrix, renderQrToImageData } from '@hust-power/qr-encoder';

export interface HoldQrPngExportParams {
  readonly qrPayload: string;
  readonly pickupCode: string;
  readonly counterCode: string;
  readonly expiresAt: string;
  readonly titleText: string;
  readonly pickupLabel: string;
  readonly counterLabel: string;
  readonly expiryNoticeText: string;
  readonly expiryReminderText?: string;
  readonly shareTitle?: string;
  readonly shareText?: string;
}

export interface HoldQrPngExportResult {
  readonly method: 'share' | 'download' | 'cancelled';
  readonly filename: string;
}

const CARD_WIDTH = 600;
const CARD_HEIGHT = 780;
const CARD_PADDING_X = 48;
const QR_MAX_TARGET_SIZE = 396;
const QR_CENTER_Y = 128;
const REVOKE_OBJECT_URL_DELAY_MS = 1000;

// Canvas card uses strictly neutral white & dark slate ink for optical QR scanner readability.
const CANVAS_BG_WHITE = '#FFFFFF';
const CANVAS_INK_DARK = '#0F172A';

export function sanitizeQrFilenamePart(value: string, fallback: string): string {
  const cleaned = value
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.length > 0 ? cleaned : fallback;
}

export function buildHoldQrPngFilename(pickupCode: string, counterCode: string): string {
  const safePickup = sanitizeQrFilenamePart(pickupCode, 'HOLD');
  const safeCounter = sanitizeQrFilenamePart(counterCode, 'COUNTER');
  return `PowerLink_${safePickup}_${safeCounter}.png`;
}

export function formatHoldExpiryHoChiMinh(isoTimestamp: string, locale: string): string {
  const parsedMs = Date.parse(isoTimestamp);
  if (Number.isNaN(parsedMs)) {
    return isoTimestamp.slice(11, 19) || isoTimestamp;
  }
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(parsedMs));
}

function drawWrappedCenteredText(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  startY: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 2,
): number {
  const normalized = text.trim();
  if (normalized.length === 0) {
    return startY;
  }

  const words = normalized.split(/\s+/);
  const lines: string[] = [];
  let currentLine = '';

  for (const word of words) {
    const candidate = currentLine.length === 0 ? word : `${currentLine} ${word}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      currentLine = candidate;
    } else if (currentLine.length > 0) {
      lines.push(currentLine);
      currentLine = word;
      if (lines.length === maxLines - 1) {
        break;
      }
    } else {
      lines.push(word);
      currentLine = '';
    }
  }

  if (currentLine.length > 0 && lines.length < maxLines) {
    const remainingWordsIdx =
      words.length > 0 && lines.length === maxLines - 1
        ? normalized.indexOf(currentLine)
        : -1;
    if (lines.length === maxLines - 1 && remainingWordsIdx >= 0) {
      const tail = normalized.slice(remainingWordsIdx);
      lines.push(tail);
    } else {
      lines.push(currentLine);
    }
  }

  let y = startY;
  for (const line of lines) {
    ctx.fillText(line, centerX, y, maxWidth);
    y += lineHeight;
  }
  return y;
}

export function renderHoldQrCardToCanvas(params: HoldQrPngExportParams): HTMLCanvasElement {
  if (typeof document === 'undefined') {
    throw new Error('Document is unavailable for canvas rendering');
  }

  const matrix = encodeQrMatrix(params.qrPayload.trim(), {
    ecLevel: 'M',
    quietZone: 4,
  });
  const qrRaster = renderQrToImageData(matrix, 1);

  const canvas = document.createElement('canvas');
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas context is unavailable');
  }

  ctx.fillStyle = CANVAS_BG_WHITE;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Subtle card border using dark slate alpha
  ctx.save();
  ctx.strokeStyle = CANVAS_INK_DARK;
  ctx.globalAlpha = 0.14;
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, CARD_WIDTH - 32, CARD_HEIGHT - 32);
  ctx.restore();

  const centerX = CARD_WIDTH / 2;
  const maxTextWidth = CARD_WIDTH - CARD_PADDING_X * 2;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Header brand + counter
  ctx.fillStyle = CANVAS_INK_DARK;
  ctx.font = '700 28px "Be Vietnam Pro", "Inter", system-ui, sans-serif';
  ctx.fillText(params.titleText, centerX, 58, maxTextWidth);

  ctx.save();
  ctx.globalAlpha = 0.78;
  ctx.font = '600 20px "Inter", "Be Vietnam Pro", system-ui, sans-serif';
  ctx.fillText(`${params.counterLabel}: ${params.counterCode}`, centerX, 94, maxTextWidth);
  ctx.restore();

  // Crisp integer nearest-neighbor scaling of QR raster
  const qrOffscreen = document.createElement('canvas');
  qrOffscreen.width = qrRaster.width;
  qrOffscreen.height = qrRaster.height;
  const qrCtx = qrOffscreen.getContext('2d');
  if (!qrCtx) {
    throw new Error('QR offscreen 2D context is unavailable');
  }
  const imageData = qrCtx.createImageData(qrRaster.width, qrRaster.height);
  imageData.data.set(qrRaster.data);
  qrCtx.putImageData(imageData, 0, 0);

  const integerScale = Math.max(1, Math.floor(QR_MAX_TARGET_SIZE / qrRaster.width));
  const qrDrawSize = qrRaster.width * integerScale;
  const qrX = Math.round((CARD_WIDTH - qrDrawSize) / 2);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qrOffscreen, qrX, QR_CENTER_Y, qrDrawSize, qrDrawSize);
  ctx.restore();

  // Frame around QR quiet zone
  ctx.save();
  ctx.strokeStyle = CANVAS_INK_DARK;
  ctx.globalAlpha = 0.16;
  ctx.lineWidth = 2;
  ctx.strokeRect(qrX - 4, QR_CENTER_Y - 4, qrDrawSize + 8, qrDrawSize + 8);
  ctx.restore();

  const afterQrY = QR_CENTER_Y + qrDrawSize + 40;

  // Pickup code
  ctx.save();
  ctx.globalAlpha = 0.72;
  ctx.font = '600 18px "Inter", "Be Vietnam Pro", system-ui, sans-serif';
  ctx.fillText(params.pickupLabel, centerX, afterQrY, maxTextWidth);
  ctx.restore();

  ctx.font = '700 42px "JetBrains Mono", Consolas, monospace';
  ctx.fillText(params.pickupCode, centerX, afterQrY + 46, maxTextWidth);

  // Divider
  ctx.save();
  ctx.strokeStyle = CANVAS_INK_DARK;
  ctx.globalAlpha = 0.14;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(CARD_PADDING_X, afterQrY + 84);
  ctx.lineTo(CARD_WIDTH - CARD_PADDING_X, afterQrY + 84);
  ctx.stroke();
  ctx.restore();

  // Explicit localized expiry notice + server rejection reminder
  ctx.font = '600 18px "Inter", "Be Vietnam Pro", system-ui, sans-serif';
  const nextY = drawWrappedCenteredText(
    ctx,
    params.expiryNoticeText,
    centerX,
    afterQrY + 114,
    maxTextWidth,
    24,
    2,
  );

  if (params.expiryReminderText) {
    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.font = '500 15px "Inter", "Be Vietnam Pro", system-ui, sans-serif';
    drawWrappedCenteredText(
      ctx,
      params.expiryReminderText,
      centerX,
      Math.max(nextY + 4, afterQrY + 144),
      maxTextWidth,
      20,
      2,
    );
    ctx.restore();
  }

  return canvas;
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to encode QR code PNG blob'));
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}

function isAbortErrorInstance(error: unknown): boolean {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    return (error as { readonly name: unknown }).name === 'AbortError';
  }
  return false;
}

export async function exportHoldQrPng(
  params: HoldQrPngExportParams,
  registerCleanup?: (cleanup: () => void) => void,
): Promise<HoldQrPngExportResult> {
  const filename = buildHoldQrPngFilename(params.pickupCode, params.counterCode);
  const canvas = renderHoldQrCardToCanvas(params);
  const blob = await canvasToPngBlob(canvas);

  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (nav && typeof nav.share === 'function' && typeof File !== 'undefined') {
    const file = new File([blob], filename, { type: 'image/png' });
    const canShare =
      typeof nav.canShare === 'function' ? nav.canShare({ files: [file] }) : false;
    if (canShare) {
      try {
        await nav.share({
          files: [file],
          title: params.shareTitle ?? filename,
          text: params.shareText ?? `${params.pickupCode} · ${params.counterCode}`,
        });
        return { method: 'share', filename };
      } catch (error) {
        if (isAbortErrorInstance(error)) {
          return { method: 'cancelled', filename };
        }
        // Non-AbortError (e.g., iOS Safari NotAllowedError after async toBlob) falls back cleanly to <a download>.
      }
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  let revoked = false;
  const revokeNow = () => {
    if (revoked) {
      return;
    }
    revoked = true;
    URL.revokeObjectURL(objectUrl);
  };

  const timerId = window.setTimeout(revokeNow, REVOKE_OBJECT_URL_DELAY_MS);
  registerCleanup?.(() => {
    window.clearTimeout(timerId);
    revokeNow();
  });

  return { method: 'download', filename };
}
