import * as THREE from 'three';

export interface SpatialTextureBundle {
  readonly grassTex: THREE.CanvasTexture | null;
  readonly asphaltTex: THREE.CanvasTexture | null;
  readonly plazaStoneTex: THREE.CanvasTexture | null;
  readonly brickCreamFacadeTex: THREE.CanvasTexture | null;
  readonly glassCurtainFacadeTex: THREE.CanvasTexture | null;
  readonly terrazzoFloorTex: THREE.CanvasTexture | null;
  readonly woodDeskTex: THREE.CanvasTexture | null;
  readonly dispose: () => void;
}

function rgbCss(r: number, g: number, b: number, alpha = 1): string {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  return alpha >= 1 ? `rgb(${cr}, ${cg}, ${cb})` : `rgba(${cr}, ${cg}, ${cb}, ${alpha})`;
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

  const grassTex = track(
    makeCanvasTexture(
      128,
      128,
      (ctx, w, h) => {
        ctx.fillStyle = isDark ? rgbCss(24, 42, 33) : rgbCss(198, 219, 186);
        ctx.fillRect(0, 0, w, h);
        for (let y = 0; y < h; y += 8) {
          for (let x = 0; x < w; x += 8) {
            const mod = ((x * 7 + y * 13) % 19) / 19;
            ctx.fillStyle = isDark
              ? rgbCss(28 + mod * 12, 52 + mod * 14, 38 + mod * 10, 0.55)
              : rgbCss(176 + mod * 24, 204 + mod * 18, 162 + mod * 18, 0.55);
            ctx.fillRect(x, y, 4, 4);
          }
        }
      },
      16,
      16,
    ),
  );

  const asphaltTex = track(
    makeCanvasTexture(
      128,
      128,
      (ctx, w, h) => {
        ctx.fillStyle = isDark ? rgbCss(30, 39, 52) : rgbCss(90, 99, 112);
        ctx.fillRect(0, 0, w, h);
        for (let y = 0; y < h; y += 4) {
          for (let x = 0; x < w; x += 4) {
            const grain = ((x * 11 + y * 17) % 13) - 6;
            ctx.fillStyle = isDark
              ? rgbCss(36 + grain, 46 + grain, 60 + grain, 0.45)
              : rgbCss(96 + grain * 2, 105 + grain * 2, 118 + grain * 2, 0.45);
            ctx.fillRect(x, y, 2, 2);
          }
        }
      },
      10,
      2,
    ),
  );

  const plazaStoneTex = track(
    makeCanvasTexture(
      128,
      128,
      (ctx, w, h) => {
        ctx.fillStyle = isDark ? rgbCss(36, 46, 62) : rgbCss(224, 222, 214);
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = isDark ? rgbCss(54, 68, 89) : rgbCss(196, 193, 184);
        ctx.lineWidth = 1.5;
        const rows = 4;
        const rowH = h / rows;
        for (let r = 0; r < rows; r += 1) {
          const y = r * rowH;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
          const offset = r % 2 === 0 ? 0 : w / 4;
          for (let c = 0; c < 2; c += 1) {
            const x = (c * (w / 2) + offset) % w;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x, y + rowH);
            ctx.stroke();
          }
        }
      },
      6,
      4,
    ),
  );

  const brickCreamFacadeTex = track(
    makeCanvasTexture(
      128,
      128,
      (ctx, w, h) => {
        ctx.fillStyle = isDark ? rgbCss(47, 58, 76) : rgbCss(238, 229, 210);
        ctx.fillRect(0, 0, w, h);
        const floors = 4;
        const floorH = h / floors;
        for (let f = 0; f < floors; f += 1) {
          const fy = f * floorH;
          // Subtle floor slab band
          ctx.fillStyle = isDark ? rgbCss(62, 76, 98) : rgbCss(218, 206, 184);
          ctx.fillRect(0, fy, w, 4);
          // Classroom window bays
          const cols = 4;
          const colW = w / cols;
          for (let c = 0; c < cols; c += 1) {
            ctx.fillStyle = isDark ? rgbCss(22, 42, 64) : rgbCss(78, 114, 146);
            ctx.fillRect(c * colW + 5, fy + 8, colW - 10, floorH - 14);
            ctx.strokeStyle = isDark ? rgbCss(100, 120, 146) : rgbCss(196, 186, 168);
            ctx.lineWidth = 1.5;
            ctx.strokeRect(c * colW + 5, fy + 8, colW - 10, floorH - 14);
          }
        }
      },
      2,
      1,
    ),
  );

  const glassCurtainFacadeTex = track(
    makeCanvasTexture(
      128,
      128,
      (ctx, w, h) => {
        ctx.fillStyle = isDark ? rgbCss(26, 48, 74) : rgbCss(72, 116, 152);
        ctx.fillRect(0, 0, w, h);
        // Subtle glazing reflection gradient
        ctx.fillStyle = isDark ? rgbCss(56, 98, 138, 0.25) : rgbCss(164, 206, 234, 0.3);
        ctx.fillRect(0, 0, w * 0.45, h);
        ctx.strokeStyle = isDark ? rgbCss(74, 96, 122) : rgbCss(208, 220, 232);
        ctx.lineWidth = 2;
        for (let y = 0; y <= h; y += 24) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }
        for (let x = 0; x <= w; x += 24) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
          ctx.stroke();
        }
      },
      2,
      2,
    ),
  );

  const terrazzoFloorTex = track(
    makeCanvasTexture(
      128,
      128,
      (ctx, w, h) => {
        ctx.fillStyle = isDark ? rgbCss(25, 34, 48) : rgbCss(242, 240, 234);
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 48; i += 1) {
          const px = (i * 29 + 7) % w;
          const py = (i * 43 + 11) % h;
          ctx.fillStyle = isDark
            ? rgbCss(54, 68, 88, 0.45)
            : rgbCss(198, 194, 184, 0.5);
          ctx.fillRect(px, py, 2, 2);
        }
      },
      4,
      4,
    ),
  );

  const woodDeskTex = track(
    makeCanvasTexture(
      128,
      128,
      (ctx, w, h) => {
        ctx.fillStyle = isDark ? rgbCss(96, 76, 56) : rgbCss(214, 180, 134);
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = isDark ? rgbCss(76, 58, 42, 0.6) : rgbCss(188, 152, 106, 0.6);
        ctx.lineWidth = 1.5;
        for (let y = 6; y < h; y += 10) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y + ((y % 20 === 6) ? 2 : -2));
          ctx.stroke();
        }
      },
      1,
      1,
    ),
  );

  return {
    grassTex,
    asphaltTex,
    plazaStoneTex,
    brickCreamFacadeTex,
    glassCurtainFacadeTex,
    terrazzoFloorTex,
    woodDeskTex,
    dispose: () => {
      for (const tex of created) {
        tex.dispose();
      }
    },
  };
}

export function createCampusSignTexture(
  title: string,
  subtitle: string | null,
  bgStyle: string,
  fgStyle: string,
  borderStyle: string,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 112;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = bgStyle;
  ctx.strokeStyle = borderStyle;
  ctx.lineWidth = 6;
  ctx.fillRect(6, 6, canvas.width - 12, canvas.height - 12);
  ctx.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);

  ctx.fillStyle = fgStyle;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (subtitle) {
    ctx.font = '700 34px "JetBrains Mono", "Inter", sans-serif';
    ctx.fillText(title, canvas.width / 2, 42, canvas.width - 28);
    ctx.font = '600 22px "Inter", "Be Vietnam Pro", sans-serif';
    ctx.fillText(subtitle, canvas.width / 2, 80, canvas.width - 28);
  } else {
    ctx.font = '700 30px "Inter", "Be Vietnam Pro", sans-serif';
    ctx.fillText(title, canvas.width / 2, canvas.height / 2, canvas.width - 28);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
