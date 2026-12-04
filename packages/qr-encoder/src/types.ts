export type QrErrorCorrectionLevel = 'L' | 'M' | 'Q' | 'H';

export type QrEncodingMode = 'NUMERIC' | 'ALPHANUMERIC' | 'BYTE';

export type QrMaskPattern = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface QrEncodeOptions {
  readonly ecLevel?: QrErrorCorrectionLevel;
  readonly minVersion?: number;
  readonly maxVersion?: number;
  readonly maskPattern?: QrMaskPattern;
  readonly quietZone?: number;
}

export interface QrMatrix {
  readonly version: number;
  readonly size: number;
  readonly ecLevel: QrErrorCorrectionLevel;
  readonly maskPattern: number;
  readonly quietZone: number;
  readonly modules: Uint8Array;
  get(row: number, col: number): boolean;
}

export interface QrSvgRenderOptions extends QrEncodeOptions {
  readonly sizePx?: number;
  readonly darkColor?: string;
  readonly lightColor?: string;
}

export interface QrImageDataLike {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}
