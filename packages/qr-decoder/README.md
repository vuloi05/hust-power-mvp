# `@hust-power/qr-decoder`

Pure TypeScript **ISO/IEC 18004** QR Code decoder with optional browser `BarcodeDetector` fast path and zero runtime dependencies.

## Features

- Deterministic `decodeImageDataSync` usable in Node, Web Workers, and browsers without DOM dependencies
- Optional native `BarcodeDetector` fast path (`preferNative !== false`) with automatic pure-TS fallback
- Browser convenience helpers: `decodeImageData`, `decodeCanvasElement`, `decodeVideoFrame`, and `decodeImageFile` (with `2048px` max-dimension guard)
- Multi-pass adaptive local and global luminance threshold passes, 3x3 smoothing, 2x upscaling, and inverted-contrast retry (`tryInverted` default `true`)
- Geometric `1:1:3:1:1` finder detection, clustering, and right-angle triplet validation (resilient to surrounding text/headers)
- Alignment pattern refinement, 4-point perspective transform, and corner-interpolated luminance sampling
- 15-bit BCH `(15,5)` format and 18-bit BCH `(18,6)` version decoding, unmasking, de-interleaving, and GF(256) `0x11D` Reed-Solomon error correction
- Supports Numeric, Alphanumeric, UTF-8 Byte, ECI, FNC1, and Kanji segments

## Usage

```ts
import {
  decodeCanvasElement,
  decodeImageDataSync,
  decodeImageFile,
  decodeVideoFrame,
  hasNativeBarcodeDetector,
} from '@hust-power/qr-decoder';

const result = decodeImageDataSync({ width, height, data });
```
