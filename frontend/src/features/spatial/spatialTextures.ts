import * as THREE from 'three';

export interface SpatialTextureBundle {
  readonly grassTex: THREE.CanvasTexture | null;
  readonly asphaltTex: THREE.CanvasTexture | null;
  readonly plazaStoneTex: THREE.CanvasTexture | null;
  readonly brickCreamFacadeTex: THREE.CanvasTexture | null;
  readonly glassCurtainFacadeTex: THREE.CanvasTexture | null;
  readonly modernCladdingFacadeTex: THREE.CanvasTexture | null;
  readonly terrazzoFloorTex: THREE.CanvasTexture | null;
  readonly woodDeskTex: THREE.CanvasTexture | null;
  readonly waterSurfaceTex: THREE.CanvasTexture | null;
  readonly courtSurfaceTex: THREE.CanvasTexture | null;
  readonly dispose: () => void;
}

const TEXTURE_SIZE = 256;
const SIGN_WIDTH = 768;
const SIGN_HEIGHT = 192;
export const FLOOR_SIGN_WIDTH = 512;
export const FLOOR_SIGN_HEIGHT = 256;
const DEFAULT_ANISOTROPY = 8;

function rgbCss(r: number, g: number, b: number, alpha = 1): string {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  return alpha >= 1 ? `rgb(${cr}, ${cg}, ${cb})` : `rgba(${cr}, ${cg}, ${cb}, ${alpha})`;
}

function drawRoundedRectOrFallback(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  if (
    typeof ctx.roundRect === 'function' &&
    typeof ctx.fill === 'function' &&
    typeof ctx.closePath === 'function'
  ) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    return;
  }
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);
}

function makeCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  draw(ctx, width, height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = DEFAULT_ANISOTROPY;
  texture.needsUpdate = true;
  return texture;
}

export function createSpatialTextureBundle(isDark: boolean): SpatialTextureBundle {
  const created: THREE.CanvasTexture[] = [];
  const track = (tex: THREE.CanvasTexture | null): THREE.CanvasTexture | null => {
    if (tex) {
      created.push(tex);
    }
    return tex;
  };

  // Bright neutral-white base values on tintable textures prevent linear-space color * map darkening.
  const grassTex = track(
    makeCanvasTexture(
      TEXTURE_SIZE,
      TEXTURE_SIZE,
      (ctx, w, h) => {
        ctx.fillStyle = isDark ? rgbCss(226, 234, 228) : rgbCss(238, 244, 234);
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 420; i += 1) {
          const px = (i * 53 + 17) % w;
          const py = (i * 97 + 31) % h;
          const rad = 2 + (i % 5);
          const shade = ((i * 19) % 23) / 23;
          ctx.fillStyle = isDark
            ? rgbCss(204 + shade * 32, 222 + shade * 24, 210 + shade * 24, 0.45)
            : rgbCss(212 + shade * 30, 230 + shade * 20, 206 + shade * 26, 0.44);
          ctx.fillRect(px, py, rad, Math.max(2, Math.round(rad * 0.7)));
        }
      },
      12,
      12,
    ),
  );

  const asphaltTex = track(
    makeCanvasTexture(
      TEXTURE_SIZE,
      TEXTURE_SIZE,
      (ctx, w, h) => {
        ctx.fillStyle = isDark ? rgbCss(222, 226, 234) : rgbCss(230, 234, 238);
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 520; i += 1) {
          const x = (i * 37 + 11) % w;
          const y = (i * 61 + 23) % h;
          const grain = (i % 15) - 7;
          ctx.fillStyle = rgbCss(222 + grain * 2, 226 + grain * 2, 232 + grain * 2, 0.46);
          ctx.fillRect(x, y, 2, 2);
        }
      },
      1,
      1,
    ),
  );

  const plazaStoneTex = track(
    makeCanvasTexture(
      TEXTURE_SIZE,
      TEXTURE_SIZE,
      (ctx, w, h) => {
        ctx.fillStyle = isDark ? rgbCss(232, 236, 242) : rgbCss(244, 242, 236);
        ctx.fillRect(0, 0, w, h);
        // Subtle staggered running-bond stone pavers (never an orthogonal grid)
        ctx.strokeStyle = isDark ? rgbCss(204, 210, 220) : rgbCss(214, 208, 198);
        ctx.lineWidth = 1.5;
        const rows = 6;
        const rowH = h / rows;
        for (let r = 0; r < rows; r += 1) {
          const y = r * rowH;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
          const offset = r % 2 === 0 ? 0 : w / 6;
          for (let c = 0; c < 3; c += 1) {
            const x = (c * (w / 3) + offset) % w;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x, y + rowH);
            ctx.stroke();
          }
        }
      },
      1,
      1,
    ),
  );

  const brickCreamFacadeTex = track(
    makeCanvasTexture(
      TEXTURE_SIZE,
      TEXTURE_SIZE,
      (ctx, w, h) => {
        // Bright neutral-white masonry base with continuous horizontal floor spandrels & ribbon windows
        // (avoids square checkerboard dots on wide podiums such as TQB and D9).
        ctx.fillStyle = rgbCss(246, 244, 240);
        ctx.fillRect(0, 0, w, h);
        const floors = 4;
        const floorH = h / floors;
        for (let f = 0; f < floors; f += 1) {
          const fy = f * floorH;
          // Continuous horizontal floor slab spandrel + subtle under-eave shadow hairline
          ctx.fillStyle = rgbCss(236, 234, 228);
          ctx.fillRect(0, fy, w, 14);
          ctx.fillStyle = rgbCss(212, 208, 200);
          ctx.fillRect(0, fy + 14, w, 3);

          // Wide architectural window ribbon band spanning the floor
          const ribbonY = fy + 20;
          const ribbonH = floorH - 28;
          ctx.fillStyle = isDark ? rgbCss(164, 194, 224) : rgbCss(168, 194, 218);
          ctx.fillRect(0, ribbonY, w, ribbonH);
          // Subtle upper sky reflection sheen across ribbon glass
          ctx.fillStyle = rgbCss(208, 226, 242, 0.45);
          ctx.fillRect(0, ribbonY, w, Math.round(ribbonH * 0.42));

          // Crisp thin vertical mullions & subtle center sub-mullions
          const cols = 4;
          const colW = w / cols;
          for (let c = 0; c < cols; c += 1) {
            const mx = c * colW;
            ctx.fillStyle = rgbCss(242, 240, 234);
            ctx.fillRect(mx, ribbonY - 2, 5, ribbonH + 4);
            ctx.fillStyle = rgbCss(232, 230, 224);
            ctx.fillRect(mx + colW * 0.5 - 1, ribbonY, 2, ribbonH);
          }

          // Continuous horizontal window sill trim
          ctx.fillStyle = rgbCss(224, 220, 212);
          ctx.fillRect(0, ribbonY + ribbonH, w, 4);
        }
      },
      1,
      1,
    ),
  );

  const glassCurtainFacadeTex = track(
    makeCanvasTexture(
      TEXTURE_SIZE,
      TEXTURE_SIZE,
      (ctx, w, h) => {
        // Bright neutral-sky curtain wall so glass tints remain luminous in both Light and Dark.
        ctx.fillStyle = isDark ? rgbCss(204, 228, 248) : rgbCss(214, 234, 248);
        ctx.fillRect(0, 0, w, h);
        // Soft vertical sky reflections across curtain glass panels
        ctx.fillStyle = rgbCss(246, 251, 255, 0.48);
        ctx.fillRect(0, 0, w * 0.38, h);
        ctx.fillStyle = rgbCss(162, 206, 242, 0.34);
        ctx.fillRect(w * 0.52, 0, w * 0.24, h);

        const floors = 4;
        const floorH = h / floors;
        for (let f = 0; f < floors; f += 1) {
          const fy = f * floorH;
          // Aluminium spandrel band per story
          ctx.fillStyle = rgbCss(236, 242, 248);
          ctx.fillRect(0, fy, w, 12);
          ctx.fillStyle = rgbCss(212, 222, 232);
          ctx.fillRect(0, fy + 12, w, 3);
        }
        ctx.strokeStyle = rgbCss(242, 246, 252);
        ctx.lineWidth = 3;
        for (let x = 0; x <= w; x += 64) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
          ctx.stroke();
        }
      },
      1,
      1,
    ),
  );

  const modernCladdingFacadeTex = track(
    makeCanvasTexture(
      TEXTURE_SIZE,
      TEXTURE_SIZE,
      (ctx, w, h) => {
        // High-contrast bright silver-white Alucobond cladding spandrels + sky-blue glass ribbons.
        ctx.fillStyle = rgbCss(245, 248, 252);
        ctx.fillRect(0, 0, w, h);
        const floors = 4;
        const floorH = h / floors;
        for (let f = 0; f < floors; f += 1) {
          const fy = f * floorH;
          // Crisp bright architectural spandrel panel band + shadow reveal
          ctx.fillStyle = rgbCss(245, 248, 252);
          ctx.fillRect(0, fy, w, 18);
          ctx.fillStyle = rgbCss(198, 210, 224);
          ctx.fillRect(0, fy + 18, w, 4);

          const ribbonY = fy + 22;
          const ribbonH = floorH - 26;
          ctx.fillStyle = isDark ? rgbCss(154, 200, 236) : rgbCss(162, 206, 238);
          ctx.fillRect(0, ribbonY, w, ribbonH);
          // Soft sky specular band across upper glass ribbon
          ctx.fillStyle = rgbCss(224, 242, 255, 0.38);
          ctx.fillRect(0, ribbonY, w, Math.round(ribbonH * 0.36));

          // Crisp vertical silver mullions
          const cols = 6;
          const colW = w / cols;
          for (let c = 0; c < cols; c += 1) {
            ctx.fillStyle = rgbCss(244, 247, 251);
            ctx.fillRect(c * colW, ribbonY - 2, 5, ribbonH + 4);
          }
        }
      },
      1,
      1,
    ),
  );

  const terrazzoFloorTex = track(
    makeCanvasTexture(
      TEXTURE_SIZE,
      TEXTURE_SIZE,
      (ctx, w, h) => {
        // Bright neutral-white tintable base in both Light and Dark so material.color * map never double-darkens.
        ctx.fillStyle = rgbCss(242, 240, 235);
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 96; i += 1) {
          const px = (i * 29 + 7) % w;
          const py = (i * 43 + 11) % h;
          const tone = 214 + (i % 15);
          ctx.fillStyle = rgbCss(tone, tone - 2, tone - 6, 0.55);
          ctx.fillRect(px, py, 3, 3);
        }
      },
      4,
      4,
    ),
  );

  const woodDeskTex = track(
    makeCanvasTexture(
      TEXTURE_SIZE,
      TEXTURE_SIZE,
      (ctx, w, h) => {
        // Bright neutral warm-ivory wood grain in both Light and Dark so oak/walnut color tints read cleanly.
        ctx.fillStyle = rgbCss(244, 234, 218);
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = rgbCss(224, 212, 194, 0.7);
        ctx.lineWidth = 2;
        for (let y = 10; y < h; y += 16) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y + (y % 32 === 10 ? 3 : -3));
          ctx.stroke();
        }
      },
      1,
      1,
    ),
  );

  const waterSurfaceTex = track(
    makeCanvasTexture(
      TEXTURE_SIZE,
      TEXTURE_SIZE,
      (ctx, w, h) => {
        // Uniform cerulean-teal base guarantees 100% seamless tiling across all 4 UV edges.
        ctx.fillStyle = isDark ? rgbCss(32, 130, 188) : rgbCss(44, 156, 212);
        ctx.fillRect(0, 0, w, h);

        // Periodic [0, 2*PI] sine-wave shimmer bands so x=0 matches x=w and y=0 matches y=h identically.
        const stepX = 16;
        const stepY = 8;
        for (let y = 0; y < h; y += stepY) {
          const vPhase = (y / h) * Math.PI * 2;
          for (let x = 0; x < w; x += stepX) {
            const uPhase = (x / w) * Math.PI * 2;
            const wave = Math.sin(uPhase * 2 + Math.sin(vPhase));
            if (wave > 0.15) {
              const alpha = (wave - 0.15) * (isDark ? 0.14 : 0.18);
              ctx.fillStyle = isDark
                ? rgbCss(104, 196, 238, alpha)
                : rgbCss(164, 230, 252, alpha);
              ctx.fillRect(x, y, stepX, stepY);
            }
          }
        }

        // Seamless periodic horizontal wave ribbons wrapping across [0, 2*PI]
        ctx.strokeStyle = isDark
          ? rgbCss(148, 216, 248, 0.2)
          : rgbCss(220, 246, 255, 0.28);
        ctx.lineWidth = 2;
        const bands = 8;
        for (let b = 0; b < bands; b += 1) {
          const baseY = ((b + 0.5) / bands) * h;
          const phaseOffset = (b / bands) * Math.PI * 2;
          ctx.beginPath();
          for (let x = 0; x <= w; x += 8) {
            const u = (x / w) * Math.PI * 2;
            const y = baseY + Math.sin(u * 2 + phaseOffset) * 4.5;
            if (x === 0) {
              ctx.moveTo(x, y);
            } else {
              ctx.lineTo(x, y);
            }
          }
          ctx.stroke();
        }
      },
      1,
      1,
    ),
  );

  const courtSurfaceTex = track(
    makeCanvasTexture(
      TEXTURE_SIZE,
      TEXTURE_SIZE,
      (ctx, w, h) => {
        ctx.fillStyle = rgbCss(238, 240, 244);
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 360; i += 1) {
          const px = (i * 41 + 13) % w;
          const py = (i * 73 + 29) % h;
          const delta = (i % 11) - 5;
          ctx.fillStyle = rgbCss(232 + delta * 2, 234 + delta * 2, 238 + delta * 2, 0.45);
          ctx.fillRect(px, py, 2, 2);
        }
      },
      2,
      2,
    ),
  );

  return {
    grassTex,
    asphaltTex,
    plazaStoneTex,
    brickCreamFacadeTex,
    glassCurtainFacadeTex,
    modernCladdingFacadeTex,
    terrazzoFloorTex,
    woodDeskTex,
    waterSurfaceTex,
    courtSurfaceTex,
    dispose: () => {
      for (const tex of created) {
        tex.dispose();
      }
    },
  };
}

export function truncateCanvasTextWithEllipsis(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidthPx: number,
): string {
  const trimmed = text.trim();
  if (trimmed.length === 0 || typeof ctx.measureText !== 'function') {
    return trimmed;
  }
  if (maxWidthPx <= 0) {
    return '…';
  }
  if (ctx.measureText(trimmed).width <= maxWidthPx) {
    return trimmed;
  }
  // Iterate over Unicode code points so Vietnamese diacritics and CJK glyphs never split surrogate pairs.
  const chars = Array.from(trimmed);
  const ellipsis = '…';
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = `${chars.slice(0, mid).join('').trimEnd()}${ellipsis}`;
    if (ctx.measureText(candidate).width <= maxWidthPx) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? `${chars.slice(0, lo).join('').trimEnd()}${ellipsis}` : ellipsis;
}

export function createCampusSignTexture(
  title: string,
  subtitle: string | null,
  bgStyle: string,
  fgStyle: string,
  borderStyle: string,
  subtitleStyle?: string,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = SIGN_WIDTH;
  canvas.height = SIGN_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = bgStyle;
  ctx.strokeStyle = borderStyle;
  ctx.lineWidth = 8;
  drawRoundedRectOrFallback(ctx, 8, 8, canvas.width - 16, canvas.height - 16, 44);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (subtitle) {
    ctx.fillStyle = fgStyle;
    ctx.font = '800 84px "JetBrains Mono", "Inter", "Noto Sans JP Variable", "Noto Sans JP", sans-serif';
    ctx.fillText(title, canvas.width / 2, 64, canvas.width - 48);
    ctx.fillStyle = subtitleStyle ?? fgStyle;
    ctx.font = '700 62px "Inter", "Be Vietnam Pro", "Noto Sans JP Variable", "Noto Sans JP", sans-serif';
    ctx.fillText(subtitle, canvas.width / 2, 138, canvas.width - 48);
  } else {
    ctx.fillStyle = fgStyle;
    ctx.font = '800 108px "JetBrains Mono", "Inter", "Be Vietnam Pro", "Noto Sans JP Variable", "Noto Sans JP", sans-serif';
    ctx.fillText(title, canvas.width / 2, canvas.height / 2, canvas.width - 56);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // Disable mipmapping on crisp high-DPI pill banners to prevent oblique aliasing/blur.
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = DEFAULT_ANISOTROPY;
  texture.needsUpdate = true;
  return texture;
}

export function createFloorSignTexture(
  label: string,
  bgStyle: string,
  fgStyle: string,
  borderStyle: string,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = FLOOR_SIGN_WIDTH;
  canvas.height = FLOOR_SIGN_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = bgStyle;
  ctx.strokeStyle = borderStyle;
  ctx.lineWidth = 12;
  drawRoundedRectOrFallback(ctx, 10, 10, canvas.width - 20, canvas.height - 20, 48);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = fgStyle;
  // 196px on 512x256 (76.56% height) keeps T1..T11 legible >= 12 CSS px across all 14 buildings including TQB 10F on 1280x720.
  ctx.font =
    '800 196px "JetBrains Mono", "Inter", "Be Vietnam Pro", "Noto Sans JP Variable", "Noto Sans JP", sans-serif';
  ctx.fillText(label, canvas.width / 2, canvas.height / 2, 440);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = DEFAULT_ANISOTROPY;
  texture.needsUpdate = true;
  return texture;
}

export function createStreetBannerTexture(
  text: string,
  bgColor: string,
  textColor: string,
  borderColor: string,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = SIGN_WIDTH;
  canvas.height = SIGN_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = bgColor;
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 8;
  drawRoundedRectOrFallback(ctx, 10, 10, canvas.width - 20, canvas.height - 20, 56);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = textColor;
  ctx.font = '700 84px "Inter", "Be Vietnam Pro", "Noto Sans JP Variable", "Noto Sans JP", sans-serif';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2, canvas.width - 64);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // Mipmapping + trilinear filtering eliminates grazing-angle jagged edges on 3D road banners.
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = DEFAULT_ANISOTROPY;
  texture.needsUpdate = true;
  return texture;
}

export function createGateTotemTexture(
  gateLabel: string,
  roadLabel: string,
  bgStyle: string,
  fgStyle: string,
  accentStyle: string,
  borderStyle: string,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = SIGN_WIDTH;
  canvas.height = SIGN_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = bgStyle;
  ctx.strokeStyle = borderStyle;
  ctx.lineWidth = 8;
  drawRoundedRectOrFallback(ctx, 10, 10, canvas.width - 20, canvas.height - 20, 32);

  // Crimson/accent top header bar on gate directional totem
  ctx.fillStyle = accentStyle;
  ctx.fillRect(14, 14, canvas.width - 28, 34);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = fgStyle;
  ctx.font =
    '800 58px "Inter", "Be Vietnam Pro", "Noto Sans JP Variable", "Noto Sans JP", sans-serif';
  ctx.fillText(gateLabel, canvas.width / 2, 92, canvas.width - 56);

  ctx.fillStyle = accentStyle;
  ctx.font =
    '700 40px "JetBrains Mono", "Inter", "Be Vietnam Pro", "Noto Sans JP Variable", "Noto Sans JP", sans-serif';
  ctx.fillText(roadLabel, canvas.width / 2, 148, canvas.width - 56);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = DEFAULT_ANISOTROPY;
  texture.needsUpdate = true;
  return texture;
}

export function mountCanvasTextureWithFontRefresh(
  material: THREE.MeshBasicMaterial | THREE.SpriteMaterial,
  createTexture: () => THREE.CanvasTexture | null,
  onInvalidate?: () => void,
): (() => void) | undefined {
  let cancelled = false;
  let currentTex = createTexture();
  if (!currentTex) {
    return undefined;
  }
  material.map = currentTex;
  material.needsUpdate = true;
  onInvalidate?.();

  const refreshTexture = (): void => {
    if (cancelled) {
      return;
    }
    const nextTex = createTexture();
    if (!nextTex) {
      return;
    }
    const prevTex = currentTex;
    currentTex = nextTex;
    material.map = nextTex;
    material.needsUpdate = true;
    prevTex?.dispose();
    onInvalidate?.();
  };

  const fontSet = typeof document !== 'undefined' ? document.fonts : undefined;
  // Re-draw both after initial fonts.ready and any late async FontFace registration (e.g. dynamic 'ja' CSS import).
  if (fontSet?.ready) {
    void fontSet.ready.then(refreshTexture);
  }
  const hasLoadingDoneListener = typeof fontSet?.addEventListener === 'function';
  if (hasLoadingDoneListener) {
    fontSet.addEventListener('loadingdone', refreshTexture);
  }

  return () => {
    cancelled = true;
    if (hasLoadingDoneListener && typeof fontSet?.removeEventListener === 'function') {
      fontSet.removeEventListener('loadingdone', refreshTexture);
    }
    material.map = null;
    material.needsUpdate = true;
    currentTex?.dispose();
    currentTex = null;
  };
}

export function createNightWindowEmissiveTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(
    TEXTURE_SIZE,
    TEXTURE_SIZE,
    (ctx, w, h) => {
      ctx.fillStyle = rgbCss(0, 0, 0);
      ctx.fillRect(0, 0, w, h);
      const floors = 4;
      const cols = 4;
      const floorH = h / floors;
      const colW = w / cols;
      for (let f = 0; f < floors; f += 1) {
        const fy = f * floorH;
        for (let c = 0; c < cols; c += 1) {
          // Deterministic lit-room occupancy pattern so active buildings read alive at night.
          const litSeed = (f * 7 + c * 11) % 5;
          if (litSeed === 1) {
            continue;
          }
          const warmth = litSeed === 0 ? 1 : 0.72;
          ctx.fillStyle = rgbCss(255 * warmth, 208 * warmth, 128 * warmth);
          ctx.fillRect(c * colW + 10, fy + 18, colW - 20, floorH - 30);
        }
      }
    },
    1,
    1,
  );
}
