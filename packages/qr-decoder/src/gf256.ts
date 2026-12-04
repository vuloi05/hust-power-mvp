// GF(256) arithmetic & Reed-Solomon error correction (primitive poly 0x11D).
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if ((x & 0x100) !== 0) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255] ?? 0;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) {
    return 0;
  }
  return GF_EXP[(GF_LOG[a] ?? 0) + (GF_LOG[b] ?? 0)] ?? 0;
}

function gfDiv(a: number, b: number): number {
  if (b === 0) {
    throw new RangeError('Division by zero in GF(256)');
  }
  if (a === 0) {
    return 0;
  }
  const diff = (GF_LOG[a] ?? 0) - (GF_LOG[b] ?? 0) + 255;
  return GF_EXP[diff % 255] ?? 0;
}

function gfInv(a: number): number {
  if (a === 0) {
    throw new RangeError('Inverse of zero in GF(256)');
  }
  return GF_EXP[255 - (GF_LOG[a] ?? 0)] ?? 0;
}

function evalPoly(poly: readonly number[], x: number): number {
  let acc = 0;
  for (let i = poly.length - 1; i >= 0; i -= 1) {
    acc = gfMul(acc, x) ^ (poly[i] ?? 0);
  }
  return acc;
}

export function rsCorrectCodewords(codewords: Uint8Array, ecCount: number): boolean {
  const n = codewords.length;
  const syndromes = new Uint8Array(ecCount);
  let hasError = false;

  for (let i = 0; i < ecCount; i += 1) {
    const root = GF_EXP[i] ?? 1;
    let s = 0;
    for (let j = 0; j < n; j += 1) {
      s = gfMul(s, root) ^ (codewords[j] ?? 0);
    }
    syndromes[i] = s;
    if (s !== 0) {
      hasError = true;
    }
  }

  if (!hasError) {
    return true;
  }

  // Berlekamp-Massey to compute error locator polynomial C(x)
  const c: number[] = [1];
  let b: number[] = [1];
  let l = 0;
  let m = 1;
  let bScalar = 1;

  for (let step = 0; step < ecCount; step += 1) {
    let discrepancy = syndromes[step] ?? 0;
    for (let i = 1; i <= l; i += 1) {
      discrepancy ^= gfMul(c[i] ?? 0, syndromes[step - i] ?? 0);
    }
    if (discrepancy === 0) {
      m += 1;
      continue;
    }

    const temp = c.slice();
    const coef = gfDiv(discrepancy, bScalar);
    const neededLen = Math.max(c.length, b.length + m);
    while (c.length < neededLen) {
      c.push(0);
    }
    for (let i = 0; i < b.length; i += 1) {
      c[i + m] = (c[i + m] ?? 0) ^ gfMul(coef, b[i] ?? 0);
    }
    if (2 * l <= step) {
      l = step + 1 - l;
      b = temp;
      bScalar = discrepancy;
      m = 1;
    } else {
      m += 1;
    }
  }

  // Trim trailing zeros in C(x)
  while (c.length > 1 && c[c.length - 1] === 0) {
    c.pop();
  }
  const numErrors = c.length - 1;
  if (numErrors === 0 || numErrors * 2 > ecCount) {
    return false;
  }

  // Omega(x) = (S(x) * C(x)) mod x^ecCount
  const omega = new Array<number>(ecCount).fill(0);
  for (let i = 0; i < ecCount; i += 1) {
    const si = syndromes[i] ?? 0;
    if (si === 0) {
      continue;
    }
    for (let j = 0; j < c.length && i + j < ecCount; j += 1) {
      omega[i + j] = (omega[i + j] ?? 0) ^ gfMul(si, c[j] ?? 0);
    }
  }

  // Formal derivative C'(x) in GF(2^m): keep odd powers shifted down by 1
  const cPrime: number[] = [];
  for (let i = 1; i < c.length; i += 2) {
    cPrime[i - 1] = c[i] ?? 0;
    if (i + 1 < c.length) {
      cPrime[i] = 0;
    }
  }

  // Chien search over X = alpha^(N - 1 - pos), Z = X^-1
  const errorPositions: number[] = [];
  const errorMagnitudes: number[] = [];
  for (let pos = 0; pos < n; pos += 1) {
    const power = n - 1 - pos;
    const x = GF_EXP[power % 255] ?? 1;
    const z = gfInv(x);
    if (evalPoly(c, z) === 0) {
      const denom = evalPoly(cPrime, z);
      if (denom === 0) {
        return false;
      }
      const numer = gfMul(x, evalPoly(omega, z));
      errorPositions.push(pos);
      errorMagnitudes.push(gfDiv(numer, denom));
    }
  }

  if (errorPositions.length !== numErrors) {
    return false;
  }

  for (let i = 0; i < errorPositions.length; i += 1) {
    const pos = errorPositions[i]!;
    codewords[pos] = (codewords[pos] ?? 0) ^ (errorMagnitudes[i] ?? 0);
  }

  // Re-verify zero syndromes after correction
  for (let i = 0; i < ecCount; i += 1) {
    const root = GF_EXP[i] ?? 1;
    let s = 0;
    for (let j = 0; j < n; j += 1) {
      s = gfMul(s, root) ^ (codewords[j] ?? 0);
    }
    if (s !== 0) {
      return false;
    }
  }

  return true;
}
