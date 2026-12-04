import { cleanup, render } from '@testing-library/react';
import { StrictMode, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createArchitecturalSignTexture } from './RoomBlueprint3D';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function OrbitStrictModeHarness({
  controls,
  onStart,
}: {
  readonly controls: OrbitControls;
  readonly onStart: () => void;
}) {
  const controlsRef = useRef<OrbitControls>(controls);

  useEffect(() => {
    const current = controlsRef.current;
    current.addEventListener('start', onStart);
    return () => {
      // Mirrors CameraRig fix: remove listener only, never call dispose() inside StrictMode effect.
      current.removeEventListener('start', onStart);
    };
  }, [onStart]);

  return null;
}

function GeometryStrictModeHarness({
  mesh,
  onLifecycleEvent,
}: {
  readonly mesh: THREE.Mesh;
  readonly onLifecycleEvent: (type: 'create' | 'dispose', geom: THREE.BufferGeometry) => void;
}) {
  const meshRef = useRef<THREE.Mesh>(mesh);

  useEffect(() => {
    const targetMesh = meshRef.current;
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-4.2, 0, 0),
      new THREE.Vector3(0, 10.6, 0),
      new THREE.Vector3(4.2, 0, 0),
    );
    const geom = new THREE.TubeGeometry(curve, 12, 0.46, 8, false);
    const prevGeom = targetMesh.geometry;
    targetMesh.geometry = geom;
    prevGeom.dispose();
    onLifecycleEvent('create', geom);

    return () => {
      geom.dispose();
      onLifecycleEvent('dispose', geom);
    };
  }, [onLifecycleEvent]);

  return null;
}

describe('Spatial 3D React 19 <StrictMode> lifecycle safety', () => {
  it('keeps OrbitControls DOM wheel/pointer listeners active across StrictMode double-effect', () => {
    const domElement = document.createElement('canvas');
    const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 400);
    camera.position.set(0, 58, 72);
    const controls = new OrbitControls(camera, domElement);
    controls.update();

    let startEvents = 0;
    const handleStart = (): void => {
      startEvents += 1;
    };

    const { unmount } = render(
      <StrictMode>
        <OrbitStrictModeHarness controls={controls} onStart={handleStart} />
      </StrictMode>,
    );

    // If dispose() had run in StrictMode cleanup, touchAction would be '' and wheel would do nothing.
    expect(domElement.style.touchAction).toBe('none');

    const distanceBeforeWheel = camera.position.distanceTo(controls.target);
    domElement.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }));
    controls.update();
    const distanceAfterWheel = camera.position.distanceTo(controls.target);

    expect(distanceAfterWheel).toBeLessThan(distanceBeforeWheel);
    expect(startEvents).toBeGreaterThanOrEqual(1);

    unmount();
    controls.dispose();
    expect(domElement.style.touchAction).toBe('');
  });

  it('recreates active TubeGeometry on StrictMode remount and disposes cleanly on unmount', () => {
    const mesh = new THREE.Mesh();
    const created: THREE.BufferGeometry[] = [];
    const disposed = new Set<THREE.BufferGeometry>();

    const { unmount } = render(
      <StrictMode>
        <GeometryStrictModeHarness
          mesh={mesh}
          onLifecycleEvent={(type, geom) => {
            if (type === 'create') {
              created.push(geom);
            } else {
              disposed.add(geom);
            }
          }}
        />
      </StrictMode>,
    );

    // StrictMode ran create -> dispose -> create; the currently bound geometry must NOT be disposed.
    expect(created.length).toBeGreaterThanOrEqual(2);
    expect(disposed.has(mesh.geometry)).toBe(false);
    expect(mesh.geometry.attributes.position).toBeDefined();

    unmount();
    for (const geom of created) {
      expect(disposed.has(geom)).toBe(true);
    }
  });

  it('handles missing 2d canvas context safely and disposes CanvasTexture cleanly under StrictMode', () => {
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(null);

    // Null 2d context must return null cleanly without throwing or emitting stderr.
    expect(
      createArchitecturalSignTexture('CỬA RA VÀO', 'rgb(166,25,46)', 'rgb(255,255,255)', 'rgb(255,255,255)'),
    ).toBeNull();
    expect(getContextSpy).toHaveBeenCalledWith('2d');

    const fillRect = vi.fn();
    const strokeRect = vi.fn();
    const clearRect = vi.fn();
    const fillText = vi.fn();

    getContextSpy.mockImplementation(
      () =>
        ({
          clearRect,
          fillRect,
          strokeRect,
          fillText,
          fillStyle: '',
          strokeStyle: '',
          lineWidth: 1,
          font: '',
          textAlign: 'center',
          textBaseline: 'middle',
        }) as unknown as CanvasRenderingContext2D,
    );

    const tex = createArchitecturalSignTexture(
      'BỤC GIẢNG / BẢNG',
      'rgb(255,255,255)',
      'rgb(17,24,39)',
      'rgb(4,108,78)',
    );
    expect(tex).not.toBeNull();
    expect(tex?.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(fillText).toHaveBeenCalledWith('BỤC GIẢNG / BẢNG', 256, 64, 476);
    tex?.dispose();
  });
});
