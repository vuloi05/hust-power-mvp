import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCampusSignTexture,
  createNightWindowEmissiveTexture,
  createSpatialTextureBundle,
  createStreetBannerTexture,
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
});
