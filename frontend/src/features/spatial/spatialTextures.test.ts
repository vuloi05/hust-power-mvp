import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FLOOR_SIGN_HEIGHT,
  FLOOR_SIGN_WIDTH,
  createCampusSignTexture,
  createFloorSignTexture,
  createNightWindowEmissiveTexture,
  createSpatialTextureBundle,
  createStreetBannerTexture,
  mountCanvasTextureWithFontRefresh,
  truncateCanvasTextWithEllipsis,
} from './spatialTextures';

afterEach(() => {
  vi.restoreAllMocks();
});

function createMinimal8MethodMock2DContext() {
  return {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    fillText: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'center',
    textBaseline: 'middle',
  } as unknown as CanvasRenderingContext2D;
}

function createFullMock2DContext() {
  return {
    ...createMinimal8MethodMock2DContext(),
    roundRect: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    closePath: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    createLinearGradient: vi.fn(() => ({
      addColorStop: vi.fn(),
    })),
  } as unknown as CanvasRenderingContext2D;
}

describe('spatialTextures', () => {
  it('returns null textures safely without throwing when 2D canvas context is unavailable', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

    const bundle = createSpatialTextureBundle(false);
    expect(bundle.grassTex).toBeNull();
    expect(bundle.asphaltTex).toBeNull();
    expect(bundle.plazaStoneTex).toBeNull();
    expect(bundle.brickCreamFacadeTex).toBeNull();
    expect(bundle.glassCurtainFacadeTex).toBeNull();
    expect(bundle.modernCladdingFacadeTex).toBeNull();
    expect(bundle.terrazzoFloorTex).toBeNull();
    expect(bundle.woodDeskTex).toBeNull();
    expect(bundle.waterSurfaceTex).toBeNull();
    expect(bundle.courtSurfaceTex).toBeNull();
    expect(() => bundle.dispose()).not.toThrow();

    expect(
      createCampusSignTexture('D9', '44p', 'rgb(255,255,255)', 'rgb(17,24,39)', 'rgb(166,25,46)'),
    ).toBeNull();
    expect(
      createFloorSignTexture('T1', 'rgb(255,255,255)', 'rgb(17,24,39)', 'rgb(71,85,105)'),
    ).toBeNull();
    expect(
      createStreetBannerTexture(
        'Đại Cồ Việt',
        'rgb(255,255,255)',
        'rgb(17,24,39)',
        'rgb(183,178,168)',
      ),
    ).toBeNull();
    expect(createNightWindowEmissiveTexture()).toBeNull();
  });

  it('creates all 10 procedural textures at 256x256 with anisotropy=8 and disposes every texture deterministically', () => {
    const mockCtx = createFullMock2DContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);
    const disposeSpy = vi.spyOn(THREE.CanvasTexture.prototype, 'dispose');

    const lightBundle = createSpatialTextureBundle(false);
    const textures = [
      lightBundle.grassTex,
      lightBundle.asphaltTex,
      lightBundle.plazaStoneTex,
      lightBundle.brickCreamFacadeTex,
      lightBundle.glassCurtainFacadeTex,
      lightBundle.modernCladdingFacadeTex,
      lightBundle.terrazzoFloorTex,
      lightBundle.woodDeskTex,
      lightBundle.waterSurfaceTex,
      lightBundle.courtSurfaceTex,
    ];
    for (const tex of textures) {
      expect(tex).toBeInstanceOf(THREE.CanvasTexture);
      expect(tex?.anisotropy).toBe(8);
      expect(tex?.colorSpace).toBe(THREE.SRGBColorSpace);
      const img = tex?.image as { width: number; height: number } | undefined;
      expect(img?.width).toBe(256);
      expect(img?.height).toBe(256);
    }
    expect(lightBundle.grassTex?.wrapS).toBe(THREE.RepeatWrapping);

    lightBundle.dispose();
    expect(disposeSpy).toHaveBeenCalledTimes(10);

    const darkBundle = createSpatialTextureBundle(true);
    expect(darkBundle.modernCladdingFacadeTex).toBeInstanceOf(THREE.CanvasTexture);
    expect(darkBundle.waterSurfaceTex).toBeInstanceOf(THREE.CanvasTexture);
    darkBundle.dispose();
    expect(disposeSpy).toHaveBeenCalledTimes(20);

    const signTex = createCampusSignTexture(
      'D9',
      '44p',
      'rgb(255,255,255)',
      'rgb(17,24,39)',
      'rgb(166,25,46)',
    );
    expect(signTex).toBeInstanceOf(THREE.CanvasTexture);
    signTex?.dispose();
    expect(disposeSpy).toHaveBeenCalledTimes(21);
  });

  it('falls back cleanly without throwing on minimal 8-method Canvas 2D stubs', () => {
    const minimalCtx = createMinimal8MethodMock2DContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(minimalCtx);

    const bundle = createSpatialTextureBundle(false);
    expect(bundle.waterSurfaceTex).toBeInstanceOf(THREE.CanvasTexture);
    expect(bundle.courtSurfaceTex).toBeInstanceOf(THREE.CanvasTexture);
    expect(bundle.modernCladdingFacadeTex).toBeInstanceOf(THREE.CanvasTexture);
    bundle.dispose();

    const sign = createCampusSignTexture(
      'Đại Cồ Việt',
      null,
      'rgb(255,255,255)',
      'rgb(17,24,39)',
      'rgb(166,25,46)',
    );
    expect(sign).toBeInstanceOf(THREE.CanvasTexture);
    sign?.dispose();

    const bannerFallback = createStreetBannerTexture(
      'Trần Đại Nghĩa',
      'rgb(255,255,255)',
      'rgb(17,24,39)',
      'rgb(183,178,168)',
    );
    expect(bannerFallback).toBeInstanceOf(THREE.CanvasTexture);
    expect(bannerFallback?.generateMipmaps).toBe(true);
    expect(bannerFallback?.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    bannerFallback?.dispose();
  });

  it('uses crisp 768x192 non-mipmapped sign canvas with 84px/62px/108px fonts, optional subtitleColor, and bright neutral base facades', () => {
    const fillColors: string[] = [];
    const fonts: string[] = [];
    const fillTextCalls: Array<{ text: string; fillStyle: string; font: string }> = [];
    const mockCtx = {
      ...createFullMock2DContext(),
      set fillStyle(val: string) {
        fillColors.push(val);
      },
      get fillStyle() {
        return fillColors[fillColors.length - 1] ?? '';
      },
      set font(val: string) {
        fonts.push(val);
      },
      get font() {
        return fonts[fonts.length - 1] ?? '';
      },
      fillText: vi.fn((text: string) => {
        fillTextCalls.push({
          text,
          fillStyle: fillColors[fillColors.length - 1] ?? '',
          font: fonts[fonts.length - 1] ?? '',
        });
      }),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);

    const signTex = createCampusSignTexture(
      'D9',
      '44p',
      'rgb(11, 18, 32)',
      'rgb(255, 255, 255)',
      'rgb(242, 116, 132)',
      'rgb(52, 211, 153)',
    );
    const signImg = signTex?.image as { width: number; height: number } | undefined;
    expect(signImg?.width).toBe(768);
    expect(signImg?.height).toBe(192);
    expect(signImg?.width).toBeGreaterThanOrEqual(512);
    expect(signImg?.height).toBeGreaterThanOrEqual(192);
    expect(fonts.some((f) => /84px/.test(f))).toBe(true);
    expect(fonts.some((f) => /62px/.test(f))).toBe(true);
    expect(signTex?.generateMipmaps).toBe(false);
    expect(signTex?.minFilter).toBe(THREE.LinearFilter);
    expect(signTex?.magFilter).toBe(THREE.LinearFilter);
    expect(signTex?.anisotropy).toBe(8);
    expect(fillTextCalls.find((c) => c.text === 'D9')?.fillStyle).toBe('rgb(255, 255, 255)');
    expect(fillTextCalls.find((c) => c.text === '44p')?.fillStyle).toBe('rgb(52, 211, 153)');
    signTex?.dispose();

    fonts.length = 0;
    fillTextCalls.length = 0;
    const landmarkTex = createCampusSignTexture(
      'C1',
      null,
      'rgb(11, 18, 32)',
      'rgb(255, 255, 255)',
      'rgb(147, 197, 253)',
    );
    expect(fonts.some((f) => /108px/.test(f))).toBe(true);
    expect(landmarkTex?.generateMipmaps).toBe(false);
    expect(landmarkTex?.minFilter).toBe(THREE.LinearFilter);
    expect(landmarkTex?.magFilter).toBe(THREE.LinearFilter);
    landmarkTex?.dispose();

    fillColors.length = 0;
    const darkBundle = createSpatialTextureBundle(true);
    const parsedRgb = fillColors
      .map((css) => (typeof css === 'string' ? css.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/) : null))
      .filter((m): m is RegExpMatchArray => Boolean(m))
      .map((m) => [Number(m[1]), Number(m[2]), Number(m[3])] as const);
    // Bright neutral-white masonry/cladding/terrazzo/wood bases (>= 218) prevent color * map double-darkening.
    expect(parsedRgb.some(([r, g, b]) => r >= 218 && g >= 218 && b >= 218)).toBe(true);
    expect(parsedRgb.some(([r, g, b]) => r === 242 && g === 240 && b === 235)).toBe(true);
    expect(parsedRgb.some(([r, g, b]) => r === 244 && g === 234 && b === 218)).toBe(true);
    expect(parsedRgb.some(([r, g, b]) => r >= 120 && g >= 135 && b >= 155)).toBe(true);
    expect(parsedRgb.some(([r, g, b]) => r >= 70 && g >= 115 && b >= 150)).toBe(true);
    // Continuous horizontal ribbon window bands span the full 256px texture width
    const fullWidthBandCalls = (mockCtx.fillRect as ReturnType<typeof vi.fn>).mock.calls.filter(
      (args) => args[0] === 0 && args[2] === 256 && Number(args[3]) >= 20 && Number(args[3]) < 256,
    );
    expect(fullWidthBandCalls.length).toBeGreaterThanOrEqual(8);
    expect(mockCtx.stroke).toHaveBeenCalled();
    darkBundle.dispose();

    const streetBanner = createStreetBannerTexture(
      'Đại Cồ Việt',
      'rgb(255, 255, 255)',
      'rgb(17, 24, 39)',
      'rgb(183, 178, 168)',
    );
    const bannerImg = streetBanner?.image as { width: number; height: number } | undefined;
    expect(bannerImg?.width).toBe(768);
    expect(bannerImg?.height).toBe(192);
    expect(streetBanner?.generateMipmaps).toBe(true);
    expect(streetBanner?.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(streetBanner?.magFilter).toBe(THREE.LinearFilter);
    expect(streetBanner?.anisotropy).toBe(8);
    streetBanner?.dispose();
  });

  it('R23 P3 fail-first: includes Noto Sans JP Variable and Noto Sans JP in Canvas 2D sign and banner font stacks', () => {
    const fonts: string[] = [];
    const mockCtx = {
      ...createFullMock2DContext(),
      set font(val: string) {
        fonts.push(val);
      },
      get font() {
        return fonts[fonts.length - 1] ?? '';
      },
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);

    const signWithSub = createCampusSignTexture(
      'D9',
      '44p',
      'rgb(255,255,255)',
      'rgb(17,24,39)',
      'rgb(166,25,46)',
    );
    const signNoSub = createCampusSignTexture(
      '1F',
      null,
      'rgb(255,255,255)',
      'rgb(17,24,39)',
      'rgb(166,25,46)',
    );
    const streetBanner = createStreetBannerTexture(
      'ダイコーヴィエト通り',
      'rgb(255,255,255)',
      'rgb(17,24,39)',
      'rgb(183,178,168)',
    );

    expect(fonts.length).toBeGreaterThanOrEqual(4);
    for (const fontStr of fonts) {
      expect(fontStr).toContain('"Noto Sans JP Variable"');
      expect(fontStr).toContain('"Noto Sans JP"');
    }

    signWithSub?.dispose();
    signNoSub?.dispose();
    streetBanner?.dispose();
  });

  it('R23 Gate 2 minor: redraws and disposes previous texture on document.fonts loadingdone even after fonts.ready, and removes listener on cleanup', async () => {
    const mockCtx = createFullMock2DContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);
    const disposeSpy = vi.spyOn(THREE.CanvasTexture.prototype, 'dispose');

    const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
    const addEventListener = vi.fn(
      (type: string, listener: EventListenerOrEventListenerObject) => {
        if (!listeners.has(type)) {
          listeners.set(type, new Set());
        }
        listeners.get(type)!.add(listener);
      },
    );
    const removeEventListener = vi.fn(
      (type: string, listener: EventListenerOrEventListenerObject) => {
        listeners.get(type)?.delete(listener);
      },
    );

    const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: {
        ready: Promise.resolve(),
        addEventListener,
        removeEventListener,
      },
    });

    const material = new THREE.MeshBasicMaterial();
    const invalidateSpy = vi.fn();
    let createCount = 0;

    try {
      const cleanup = mountCanvasTextureWithFontRefresh(
        material,
        () => {
          createCount += 1;
          return createStreetBannerTexture(
            'ダイコーヴィエト通り',
            'rgb(255,255,255)',
            'rgb(17,24,39)',
            'rgb(183,178,168)',
          );
        },
        invalidateSpy,
      );

      expect(cleanup).toBeDefined();
      expect(addEventListener).toHaveBeenCalledWith('loadingdone', expect.any(Function));

      // Flush initial ready promise
      await Promise.resolve();
      expect(createCount).toBe(2);
      expect(disposeSpy).toHaveBeenCalledTimes(1);
      expect(invalidateSpy).toHaveBeenCalledTimes(2);
      const texBeforeLateFont = material.map;

      // Simulate late FontFace loadingdone firing after fonts.ready already resolved
      for (const listener of listeners.get('loadingdone') ?? []) {
        if (typeof listener === 'function') {
          listener(new Event('loadingdone'));
        }
      }

      expect(createCount).toBe(3);
      expect(disposeSpy).toHaveBeenCalledTimes(2);
      expect(invalidateSpy).toHaveBeenCalledTimes(3);
      expect(material.map).not.toBeNull();
      expect(material.map).not.toBe(texBeforeLateFont);

      // Cleanup removes listener and disposes active texture; subsequent loadingdone does nothing
      cleanup?.();
      expect(removeEventListener).toHaveBeenCalledWith('loadingdone', expect.any(Function));
      expect(listeners.get('loadingdone')?.size ?? 0).toBe(0);
      expect(disposeSpy).toHaveBeenCalledTimes(3);
      expect(material.map).toBeNull();
    } finally {
      material.dispose();
      if (originalFonts) {
        Object.defineProperty(document, 'fonts', originalFonts);
      } else {
        delete (document as unknown as { fonts?: unknown }).fonts;
      }
    }
  });

  it('R24 S5 / R27b T1: creates 512x256 non-mipmapped floor sign textures with 170px bold font and crisp pill stroke', () => {
    const fonts: string[] = [];
    const fillTextCalls: Array<{ text: string; x: number; y: number; maxWidth?: number }> = [];
    const mockCtx = {
      ...createFullMock2DContext(),
      set font(val: string) {
        fonts.push(val);
      },
      get font() {
        return fonts[fonts.length - 1] ?? '';
      },
      fillText: vi.fn((text: string, x: number, y: number, maxWidth?: number) => {
        fillTextCalls.push({ text, x, y, maxWidth });
      }),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);

    expect(FLOOR_SIGN_WIDTH).toBe(512);
    expect(FLOOR_SIGN_HEIGHT).toBe(256);

    for (const label of ['T1', 'F1', '1F', 'T11'] as const) {
      const tex = createFloorSignTexture(
        label,
        'rgb(255,255,255)',
        'rgb(17,24,39)',
        'rgb(71,85,105)',
      );
      expect(tex).toBeInstanceOf(THREE.CanvasTexture);
      const img = tex?.image as { width: number; height: number } | undefined;
      expect(img?.width).toBe(512);
      expect(img?.height).toBe(256);
      expect(tex?.generateMipmaps).toBe(false);
      expect(tex?.minFilter).toBe(THREE.LinearFilter);
      expect(tex?.magFilter).toBe(THREE.LinearFilter);
      expect(tex?.anisotropy).toBe(8);
      expect(tex?.colorSpace).toBe(THREE.SRGBColorSpace);
      tex?.dispose();
    }

    expect(fonts.every((f) => /800 196px/.test(f))).toBe(true);
    expect(fillTextCalls).toEqual([
      { text: 'T1', x: 256, y: 128, maxWidth: 440 },
      { text: 'F1', x: 256, y: 128, maxWidth: 440 },
      { text: '1F', x: 256, y: 128, maxWidth: 440 },
      { text: 'T11', x: 256, y: 128, maxWidth: 440 },
    ]);
  });

  it('R27b T1: truncateCanvasTextWithEllipsis handles vi diacritics, en, and ja CJK cleanly', () => {
    const mockCtx = {
      measureText: vi.fn((text: string) => ({
        width: Array.from(text).reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e00 ? 24 : 14), 0),
      })),
    } as unknown as CanvasRenderingContext2D;

    expect(truncateCanvasTextWithEllipsis(mockCtx, '  D9-306  ', 200)).toBe('D9-306');

    const viTrunc = truncateCanvasTextWithEllipsis(
      mockCtx,
      'Giảng đường & Phòng học tầng 3 khu vực trung tâm',
      220,
    );
    expect(viTrunc.endsWith('…')).toBe(true);
    expect(mockCtx.measureText(viTrunc).width).toBeLessThanOrEqual(220);

    const enTrunc = truncateCanvasTextWithEllipsis(
      mockCtx,
      'Floor 3 Lecture Halls & Classrooms Central Wing',
      220,
    );
    expect(enTrunc.endsWith('…')).toBe(true);
    expect(mockCtx.measureText(enTrunc).width).toBeLessThanOrEqual(220);

    const jaTrunc = truncateCanvasTextWithEllipsis(
      mockCtx,
      '電気電子(SEEE)・機械(SME)学部事務室および実験室',
      240,
    );
    expect(jaTrunc.endsWith('…')).toBe(true);
    expect(mockCtx.measureText(jaTrunc).width).toBeLessThanOrEqual(240);
  });
});
