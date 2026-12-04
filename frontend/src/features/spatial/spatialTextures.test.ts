import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCampusSignTexture,
  createSpatialTextureBundle,
} from './spatialTextures';

afterEach(() => {
  vi.restoreAllMocks();
});

function createMock2DContext() {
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

describe('spatialTextures', () => {
  it('returns null textures safely without throwing when 2D canvas context is unavailable', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

    const bundle = createSpatialTextureBundle(false);
    expect(bundle.grassTex).toBeNull();
    expect(bundle.asphaltTex).toBeNull();
    expect(bundle.plazaStoneTex).toBeNull();
    expect(bundle.brickCreamFacadeTex).toBeNull();
    expect(bundle.glassCurtainFacadeTex).toBeNull();
    expect(bundle.terrazzoFloorTex).toBeNull();
    expect(bundle.woodDeskTex).toBeNull();
    expect(() => bundle.dispose()).not.toThrow();

    expect(
      createCampusSignTexture('D9', '44p', 'rgb(255,255,255)', 'rgb(17,24,39)', 'rgb(166,25,46)'),
    ).toBeNull();
  });

  it('creates all 7 procedural textures and disposes every texture deterministically', () => {
    const mockCtx = createMock2DContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);
    const disposeSpy = vi.spyOn(THREE.CanvasTexture.prototype, 'dispose');

    const lightBundle = createSpatialTextureBundle(false);
    expect(lightBundle.grassTex).toBeInstanceOf(THREE.CanvasTexture);
    expect(lightBundle.asphaltTex).toBeInstanceOf(THREE.CanvasTexture);
    expect(lightBundle.plazaStoneTex).toBeInstanceOf(THREE.CanvasTexture);
    expect(lightBundle.brickCreamFacadeTex).toBeInstanceOf(THREE.CanvasTexture);
    expect(lightBundle.glassCurtainFacadeTex).toBeInstanceOf(THREE.CanvasTexture);
    expect(lightBundle.terrazzoFloorTex).toBeInstanceOf(THREE.CanvasTexture);
    expect(lightBundle.woodDeskTex).toBeInstanceOf(THREE.CanvasTexture);
    expect(lightBundle.grassTex?.wrapS).toBe(THREE.RepeatWrapping);

    lightBundle.dispose();
    expect(disposeSpy).toHaveBeenCalledTimes(7);

    const darkBundle = createSpatialTextureBundle(true);
    expect(darkBundle.brickCreamFacadeTex).toBeInstanceOf(THREE.CanvasTexture);
    darkBundle.dispose();
    expect(disposeSpy).toHaveBeenCalledTimes(14);

    const signTex = createCampusSignTexture(
      'D9',
      '44p',
      'rgb(255,255,255)',
      'rgb(17,24,39)',
      'rgb(166,25,46)',
    );
    expect(signTex).toBeInstanceOf(THREE.CanvasTexture);
    signTex?.dispose();
    expect(disposeSpy).toHaveBeenCalledTimes(15);
  });
});
