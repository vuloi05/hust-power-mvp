export type QrErrorCorrectionLevel = 'L' | 'M' | 'Q' | 'H';

export type QrEncodingMode = 'NUMERIC' | 'ALPHANUMERIC' | 'BYTE';

export type QrDecodeMode = 'fast-video' | 'thorough';

export interface QrPoint {
  readonly x: number;
  readonly y: number;
}

export interface QrRoiRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface QrScratchBuffers {
  lum: Uint8Array;
  scaledLum: Uint8Array;
  workLum: Uint8Array;
  altLum: Uint8Array;
  upLum: Uint8Array;
  bin: Uint8Array;
  intSum: Uint32Array;
  intSq: Float64Array;
  readonly hist: Uint32Array;
}

export interface QrDecodeResult {
  readonly text: string;
  readonly rawBytes: Uint8Array;
  readonly version?: number;
  readonly ecLevel?: QrErrorCorrectionLevel;
  readonly engine: 'barcode-detector' | 'in-house' | 'fallback';
  readonly corners?: readonly [QrPoint, QrPoint, QrPoint, QrPoint];
}

export interface QrImageDataLike {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

export interface QrDecodeOptions {
  readonly preferNative?: boolean | undefined;
  readonly tryInverted?: boolean | undefined;
  readonly maxDimension?: number | undefined;
  readonly roi?: QrRoiRect | undefined;
  readonly scratch?: QrScratchBuffers | undefined;
  readonly mode?: QrDecodeMode | undefined;
}
