import type { QrImageDataLike } from '../types.js';

const ZIGZAG_ORDER = new Uint8Array([
  0, 1, 8, 16, 9, 2, 3, 10,
  17, 24, 32, 25, 18, 11, 4, 5,
  12, 19, 26, 33, 40, 48, 41, 34,
  27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36,
  29, 22, 15, 23, 30, 37, 44, 51,
  58, 59, 52, 45, 38, 31, 39, 46,
  53, 60, 61, 54, 47, 55, 62, 63,
]);

// Precompute 8x8 1D IDCT cosine basis matrix: cos((2*x + 1) * u * pi / 16) * alpha(u)
const IDCT_COS = (() => {
  const table = new Float64Array(64);
  const invSqrt2 = 1 / Math.SQRT2;
  for (let x = 0; x < 8; x += 1) {
    for (let u = 0; u < 8; u += 1) {
      const cu = u === 0 ? invSqrt2 : 1;
      table[x * 8 + u] = 0.5 * cu * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
    }
  }
  return table;
})();

interface HuffmanTable {
  readonly maxCode: Int32Array;
  readonly minCode: Int32Array;
  readonly valPtr: Int32Array;
  readonly values: Uint8Array;
}

function buildHuffmanTable(counts: Uint8Array, values: Uint8Array): HuffmanTable {
  const maxCode = new Int32Array(17).fill(-1);
  const minCode = new Int32Array(17).fill(0);
  const valPtr = new Int32Array(17).fill(0);
  let code = 0;
  let ptr = 0;

  for (let len = 1; len <= 16; len += 1) {
    const cnt = counts[len - 1] ?? 0;
    if (cnt === 0) {
      maxCode[len] = -1;
    } else {
      valPtr[len] = ptr;
      minCode[len] = code;
      ptr += cnt;
      code += cnt;
      maxCode[len] = code - 1;
    }
    code <<= 1;
  }

  return { maxCode, minCode, valPtr, values };
}

interface JpegComponent {
  readonly id: number;
  readonly hSample: number;
  readonly vSample: number;
  readonly quantId: number;
  dcPred: number;
  blocksPerLine: number;
  blocksPerCol: number;
  blocks: Int16Array[];
}

class JpegBitReader {
  private bitBuffer = 0;
  private bitsLeft = 0;

  constructor(
    private readonly data: Uint8Array,
    public offset: number,
  ) {}

  reset(): void {
    this.bitBuffer = 0;
    this.bitsLeft = 0;
  }

  private nextByte(): number {
    if (this.offset >= this.data.length) {
      return 0;
    }
    const b = this.data[this.offset++]!;
    if (b === 0xff) {
      const next = this.data[this.offset];
      if (next === 0x00) {
        this.offset += 1;
        return 0xff;
      }
      if (next !== undefined && next >= 0xd0 && next <= 0xd7) {
        // Restart marker encountered inside entropy stream; skip it and continue
        this.offset += 1;
        return this.nextByte();
      }
    }
    return b;
  }

  readBit(): number {
    if (this.bitsLeft === 0) {
      this.bitBuffer = this.nextByte();
      this.bitsLeft = 8;
    }
    this.bitsLeft -= 1;
    return (this.bitBuffer >>> this.bitsLeft) & 1;
  }

  readBits(count: number): number {
    let val = 0;
    for (let i = 0; i < count; i += 1) {
      val = (val << 1) | this.readBit();
    }
    return val;
  }

  decodeHuffman(table: HuffmanTable): number {
    let code = 0;
    for (let len = 1; len <= 16; len += 1) {
      code = (code << 1) | this.readBit();
      const max = table.maxCode[len]!;
      if (max >= 0 && code <= max) {
        const idx = table.valPtr[len]! + (code - table.minCode[len]!);
        return table.values[idx] ?? 0;
      }
    }
    throw new Error('Invalid Huffman code in JPEG scan');
  }

  receiveExtend(length: number): number {
    if (length === 0) {
      return 0;
    }
    const bits = this.readBits(length);
    const threshold = 1 << (length - 1);
    return bits < threshold ? bits - (1 << length) + 1 : bits;
  }
}

function idct8x8(coeffs: Int32Array, outPixels: Uint8Array): void {
  const tmp = new Float64Array(64);
  for (let y = 0; y < 8; y += 1) {
    const rowOff = y * 8;
    for (let x = 0; x < 8; x += 1) {
      let sum = 0;
      const cosX = x * 8;
      for (let u = 0; u < 8; u += 1) {
        sum += coeffs[rowOff + u]! * IDCT_COS[cosX + u]!;
      }
      tmp[rowOff + x] = sum;
    }
  }

  for (let x = 0; x < 8; x += 1) {
    for (let y = 0; y < 8; y += 1) {
      let sum = 0;
      const cosY = y * 8;
      for (let v = 0; v < 8; v += 1) {
        sum += tmp[v * 8 + x]! * IDCT_COS[cosY + v]!;
      }
      const val = Math.round(sum + 128);
      outPixels[y * 8 + x] = val < 0 ? 0 : val > 255 ? 255 : val;
    }
  }
}

export function decodeBaselineJpeg(bytes: Uint8Array): QrImageDataLike {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new Error('Not a valid JPEG file (missing SOI marker)');
  }

  const quantTables: Array<Uint16Array | undefined> = [];
  const dcTables: Array<HuffmanTable | undefined> = [];
  const acTables: Array<HuffmanTable | undefined> = [];
  let width = 0;
  let height = 0;
  let restartInterval = 0;
  const components: JpegComponent[] = [];
  const compById = new Map<number, JpegComponent>();

  let pos = 2;
  while (pos < bytes.length) {
    if (bytes[pos] !== 0xff) {
      pos += 1;
      continue;
    }
    while (pos < bytes.length && bytes[pos] === 0xff) {
      pos += 1;
    }
    if (pos >= bytes.length) {
      break;
    }
    const marker = bytes[pos++]!;
    if (marker === 0xd9) {
      break;
    }
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      continue;
    }

    const segLen = (bytes[pos]! << 8) | bytes[pos + 1]!;
    const segEnd = pos + segLen;
    pos += 2;

    if (marker === 0xdb) {
      // DQT
      while (pos < segEnd) {
        const info = bytes[pos++]!;
        const precision = (info >>> 4) & 0xf;
        const id = info & 0xf;
        const table = new Uint16Array(64);
        for (let i = 0; i < 64; i += 1) {
          table[i] = precision === 0 ? bytes[pos++]! : ((bytes[pos++]! << 8) | bytes[pos++]!);
        }
        quantTables[id] = table;
      }
    } else if (marker === 0xc4) {
      // DHT
      while (pos < segEnd) {
        const info = bytes[pos++]!;
        const cls = (info >>> 4) & 0xf;
        const id = info & 0xf;
        const counts = bytes.subarray(pos, pos + 16);
        pos += 16;
        let total = 0;
        for (let i = 0; i < 16; i += 1) {
          total += counts[i] ?? 0;
        }
        const vals = bytes.subarray(pos, pos + total);
        pos += total;
        const table = buildHuffmanTable(counts, vals);
        if (cls === 0) {
          dcTables[id] = table;
        } else {
          acTables[id] = table;
        }
      }
    } else if (marker === 0xdd) {
      // DRI
      restartInterval = (bytes[pos]! << 8) | bytes[pos + 1]!;
    } else if (marker === 0xc0) {
      // SOF0 (Baseline DCT)
      const precision = bytes[pos++]!;
      if (precision !== 8) {
        throw new Error(`Unsupported JPEG precision: ${precision}`);
      }
      height = (bytes[pos]! << 8) | bytes[pos + 1]!;
      width = (bytes[pos + 2]! << 8) | bytes[pos + 3]!;
      pos += 4;
      const numComps = bytes[pos++]!;
      for (let i = 0; i < numComps; i += 1) {
        const id = bytes[pos++]!;
        const sampling = bytes[pos++]!;
        const hSample = (sampling >>> 4) & 0xf;
        const vSample = sampling & 0xf;
        const quantId = bytes[pos++]!;
        const comp: JpegComponent = {
          id,
          hSample,
          vSample,
          quantId,
          dcPred: 0,
          blocksPerLine: 0,
          blocksPerCol: 0,
          blocks: [],
        };
        components.push(comp);
        compById.set(id, comp);
      }
    } else if (marker === 0xc2) {
      throw new Error('Progressive JPEG (SOF2) is not supported by minimal baseline decoder');
    } else if (marker === 0xda) {
      // SOS
      const numScanComps = bytes[pos++]!;
      const scanSpecs: Array<{ comp: JpegComponent; dcId: number; acId: number }> = [];
      for (let i = 0; i < numScanComps; i += 1) {
        const id = bytes[pos++]!;
        const tableIds = bytes[pos++]!;
        const comp = compById.get(id);
        if (!comp) {
          throw new Error(`Unknown JPEG component id: ${id}`);
        }
        scanSpecs.push({
          comp,
          dcId: (tableIds >>> 4) & 0xf,
          acId: tableIds & 0xf,
        });
      }
      pos += 3; // Ss, Se, Ah/Al

      let maxH = 1;
      let maxV = 1;
      for (const c of components) {
        if (c.hSample > maxH) maxH = c.hSample;
        if (c.vSample > maxV) maxV = c.vSample;
      }
      const mcusX = Math.ceil(width / (maxH * 8));
      const mcusY = Math.ceil(height / (maxV * 8));

      for (const c of components) {
        c.blocksPerLine = mcusX * c.hSample;
        c.blocksPerCol = mcusY * c.vSample;
        c.blocks = Array.from(
          { length: c.blocksPerLine * c.blocksPerCol },
          () => new Int16Array(64),
        );
      }

      const reader = new JpegBitReader(bytes, pos);
      let mcuCounter = 0;
      const totalMcus = mcusX * mcusY;

      for (let mcuY = 0; mcuY < mcusY; mcuY += 1) {
        for (let mcuX = 0; mcuX < mcusX; mcuX += 1) {
          if (restartInterval > 0 && mcuCounter > 0 && mcuCounter % restartInterval === 0) {
            reader.reset();
            for (const c of components) {
              c.dcPred = 0;
            }
          }
          for (const spec of scanSpecs) {
            const dcTable = dcTables[spec.dcId];
            const acTable = acTables[spec.acId];
            if (!dcTable || !acTable) {
              throw new Error('Missing Huffman table for JPEG scan');
            }
            const comp = spec.comp;
            for (let v = 0; v < comp.vSample; v += 1) {
              for (let h = 0; h < comp.hSample; h += 1) {
                const bx = mcuX * comp.hSample + h;
                const by = mcuY * comp.vSample + v;
                const block = comp.blocks[by * comp.blocksPerLine + bx]!;

                const dcBits = reader.decodeHuffman(dcTable);
                const dcDiff = reader.receiveExtend(dcBits);
                comp.dcPred += dcDiff;
                block[0] = comp.dcPred;

                let k = 1;
                while (k < 64) {
                  const rs = reader.decodeHuffman(acTable);
                  const run = (rs >>> 4) & 0xf;
                  const size = rs & 0xf;
                  if (size === 0) {
                    if (run === 15) {
                      k += 16;
                    } else {
                      break;
                    }
                  } else {
                    k += run;
                    if (k < 64) {
                      block[ZIGZAG_ORDER[k]!] = reader.receiveExtend(size);
                      k += 1;
                    }
                  }
                }
              }
            }
          }
          mcuCounter += 1;
        }
      }
      void totalMcus;
      break;
    }

    pos = segEnd;
  }

  if (width === 0 || height === 0 || components.length === 0) {
    throw new Error('Invalid JPEG dimensions or missing SOF0 header');
  }

  let maxH = 1;
  let maxV = 1;
  for (const c of components) {
    if (c.hSample > maxH) maxH = c.hSample;
    if (c.vSample > maxV) maxV = c.vSample;
  }

  const planeBuffers = components.map((c) => {
    const qTable = quantTables[c.quantId];
    if (!qTable) {
      throw new Error(`Missing quantization table ${c.quantId}`);
    }
    const planeW = c.blocksPerLine * 8;
    const planeH = c.blocksPerCol * 8;
    const plane = new Uint8Array(planeW * planeH);
    const dequant = new Int32Array(64);
    const idctOut = new Uint8Array(64);

    for (let by = 0; by < c.blocksPerCol; by += 1) {
      for (let bx = 0; bx < c.blocksPerLine; bx += 1) {
        const block = c.blocks[by * c.blocksPerLine + bx]!;
        for (let i = 0; i < 64; i += 1) {
          dequant[ZIGZAG_ORDER[i]!] = block[ZIGZAG_ORDER[i]!]! * qTable[i]!;
        }
        idct8x8(dequant, idctOut);
        for (let py = 0; py < 8; py += 1) {
          const dstOff = (by * 8 + py) * planeW + bx * 8;
          for (let px = 0; px < 8; px += 1) {
            plane[dstOff + px] = idctOut[py * 8 + px]!;
          }
        }
      }
    }
    return { plane, planeW, hSample: c.hSample, vSample: c.vSample };
  });

  const rgba = new Uint8ClampedArray(width * height * 4);
  const yComp = planeBuffers[0]!;
  const cbComp = planeBuffers[1];
  const crComp = planeBuffers[2];

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const yx = Math.floor((x * yComp.hSample) / maxH);
      const yy = Math.floor((y * yComp.vSample) / maxV);
      const yVal = yComp.plane[yy * yComp.planeW + yx] ?? 0;

      const outIdx = (y * width + x) * 4;
      if (!cbComp || !crComp) {
        rgba[outIdx] = yVal;
        rgba[outIdx + 1] = yVal;
        rgba[outIdx + 2] = yVal;
        rgba[outIdx + 3] = 255;
      } else {
        const cbx = Math.floor((x * cbComp.hSample) / maxH);
        const cby = Math.floor((y * cbComp.vSample) / maxV);
        const cb = (cbComp.plane[cby * cbComp.planeW + cbx] ?? 128) - 128;
        const crx = Math.floor((x * crComp.hSample) / maxH);
        const cry = Math.floor((y * crComp.vSample) / maxV);
        const cr = (crComp.plane[cry * crComp.planeW + crx] ?? 128) - 128;

        const r = Math.round(yVal + 1.402 * cr);
        const g = Math.round(yVal - 0.344136 * cb - 0.714136 * cr);
        const b = Math.round(yVal + 1.772 * cb);
        rgba[outIdx] = r < 0 ? 0 : r > 255 ? 255 : r;
        rgba[outIdx + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        rgba[outIdx + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
        rgba[outIdx + 3] = 255;
      }
    }
  }

  return { width, height, data: rgba };
}
