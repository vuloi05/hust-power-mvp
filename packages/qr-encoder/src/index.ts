import { encodePayloadToCodewords } from './encodeData.js';
import { buildQrMatrix } from './matrix.js';
import { buildQrSvgPath, formatQrSvgMarkup, renderQrToImageData } from './render.js';
import type {
  QrEncodeOptions,
  QrErrorCorrectionLevel,
  QrImageDataLike,
  QrMaskPattern,
  QrMatrix,
  QrSvgRenderOptions,
} from './types.js';

export type {
  QrEncodeOptions,
  QrEncodingMode,
  QrErrorCorrectionLevel,
  QrImageDataLike,
  QrMaskPattern,
  QrMatrix,
  QrSvgRenderOptions,
} from './types.js';

export { buildQrSvgPath, renderQrToImageData };

const VALID_EC_LEVELS = new Set<QrErrorCorrectionLevel>(['L', 'M', 'Q', 'H']);

function validateOptions(options: QrEncodeOptions | undefined): {
  readonly ecLevel: QrErrorCorrectionLevel;
  readonly minVersion: number;
  readonly maxVersion: number;
  readonly maskPattern: QrMaskPattern | undefined;
  readonly quietZone: number;
} {
  const ecLevel = options?.ecLevel ?? 'M';
  if (!VALID_EC_LEVELS.has(ecLevel)) {
    throw new RangeError(`Invalid QR error correction level: ${String(ecLevel)}`);
  }

  const minVersion = options?.minVersion ?? 1;
  const maxVersion = options?.maxVersion ?? 40;
  if (
    !Number.isInteger(minVersion) ||
    !Number.isInteger(maxVersion) ||
    minVersion < 1 ||
    maxVersion > 40 ||
    minVersion > maxVersion
  ) {
    throw new RangeError(
      `Invalid QR version range: minVersion=${minVersion}, maxVersion=${maxVersion}`,
    );
  }

  const maskPattern = options?.maskPattern;
  if (
    maskPattern !== undefined &&
    (!Number.isInteger(maskPattern) || maskPattern < 0 || maskPattern > 7)
  ) {
    throw new RangeError(`Invalid QR maskPattern: ${String(maskPattern)}`);
  }

  const quietZone = options?.quietZone ?? 4;
  if (!Number.isInteger(quietZone) || quietZone < 0) {
    throw new RangeError(`Invalid QR quietZone: ${String(quietZone)}`);
  }

  return { ecLevel, minVersion, maxVersion, maskPattern, quietZone };
}

export function encodeQrMatrix(text: string, options?: QrEncodeOptions): QrMatrix {
  if (typeof text !== 'string' || text.length === 0) {
    throw new RangeError('QR input text must be a non-empty string');
  }

  const { ecLevel, minVersion, maxVersion, maskPattern, quietZone } = validateOptions(options);
  const { version, codewordsBits } = encodePayloadToCodewords(
    text,
    ecLevel,
    minVersion,
    maxVersion,
  );
  const { size, maskPattern: chosenMask, modules } = buildQrMatrix(
    version,
    ecLevel,
    codewordsBits,
    maskPattern,
  );

  return {
    version,
    size,
    ecLevel,
    maskPattern: chosenMask,
    quietZone,
    modules,
    get(row: number, col: number): boolean {
      if (row < 0 || row >= size || col < 0 || col >= size) {
        return false;
      }
      return modules[row * size + col] === 1;
    },
  };
}

export function encodeQrSvgMarkup(text: string, options?: QrSvgRenderOptions): string {
  const validatedQuietZone =
    options?.quietZone !== undefined ? Math.max(4, options.quietZone) : 4;
  const encodeOpts: QrEncodeOptions = {
    ...(options?.ecLevel !== undefined ? { ecLevel: options.ecLevel } : {}),
    ...(options?.minVersion !== undefined ? { minVersion: options.minVersion } : {}),
    ...(options?.maxVersion !== undefined ? { maxVersion: options.maxVersion } : {}),
    ...(options?.maskPattern !== undefined ? { maskPattern: options.maskPattern } : {}),
    quietZone: options?.quietZone !== undefined && options.quietZone < 0
      ? options.quietZone
      : validatedQuietZone,
  };
  const matrix = encodeQrMatrix(text, encodeOpts);
  return formatQrSvgMarkup(
    matrix,
    options?.sizePx,
    options?.darkColor,
    options?.lightColor,
  );
}

export type { QrImageDataLike as QrImageData };
