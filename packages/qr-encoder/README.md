# `@hust-power/qr-encoder`

Pure TypeScript **ISO/IEC 18004** QR Code encoder with zero runtime dependencies.

## Features

- Versions `1` through `40` and error correction levels `L`, `M`, `Q`, and `H`
- Optimal dynamic-programming mode segmentation across `NUMERIC`, `ALPHANUMERIC`, and `BYTE` (UTF-8 via `TextEncoder`)
- GF(256) `0x11D` Reed-Solomon error correction with multi-block interleaving and remainder bits
- All 8 mask patterns evaluated against exact ISO/IEC 18004 Section 7.8.3 penalty rules
- 15-bit BCH `(15,5)` format info (`0x5412`) and 18-bit BCH `(18,6)` version info (`V >= 7`)
- Compact merged-run SVG `<path>` rendering (`quietZone >= 4` enforced on SVG markup) and raw RGBA `renderQrToImageData` helper

## Usage

```ts
import {
  buildQrSvgPath,
  encodeQrMatrix,
  encodeQrSvgMarkup,
  renderQrToImageData,
} from '@hust-power/qr-encoder';

const matrix = encodeQrMatrix('powerlink://hold/PL-0042/20235768', { ecLevel: 'M' });
const { viewBoxSize, pathData } = buildQrSvgPath(matrix);
const svgMarkup = encodeQrSvgMarkup('20235776', { ecLevel: 'M', sizePx: 200 });
const imageData = renderQrToImageData(matrix, 8);
```
