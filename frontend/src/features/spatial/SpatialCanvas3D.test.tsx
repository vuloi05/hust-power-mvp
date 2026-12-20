import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect, useImperativeHandle, useRef, type ReactNode, type Ref } from 'react';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SpatialCanvas3D from './SpatialCanvas3D';
import { boxesOverlap } from './campusLabelLayout';
import { HUST_DEFAULT_BUILDINGS } from './hustCampusLayout';

import {
  CAMPUS_CAMERA_FOV,
  CAMPUS_DEFAULT_CAMERA_POSITION,
  CAMPUS_DEFAULT_CAMERA_TARGET,
  getCameraPreset,
} from './spatialCamera';

function createDefaultCampusCamera(): THREE.PerspectiveCamera {
  const aspect = 989 / 320;
  const preset = getCameraPreset({
    level: 'campus',
    hasSelectedBuilding: false,
    buildingMapX: null,
    buildingMapZ: null,
    buildingFloors: null,
    selectedFloorNumber: null,
    hasSelectedRoom: false,
    viewportAspect: aspect,
  });
  const cam = new THREE.PerspectiveCamera(CAMPUS_CAMERA_FOV, aspect, 0.5, 1400);
  cam.position.set(preset.position[0], preset.position[1], preset.position[2]);
  cam.lookAt(preset.target[0], preset.target[1], preset.target[2]);
  cam.updateMatrixWorld(true);
  return cam;
}

const canvasHarness = vi.hoisted(() => ({
  fireFrameOnMount: true,
  contextLostOnCreate: false,
  lastCanvasProps: null as Record<string, unknown> | null,
  lastOrbitProps: null as Record<string, unknown> | null,
  lastCreatedDomElement: null as HTMLCanvasElement | null,
  invalidateMock: vi.fn(),
  size: { width: 989, height: 320 },
  camera: null as THREE.PerspectiveCamera | null,
  frameCallbacks: [] as Array<(state: unknown, delta: number) => void>,
}));

vi.mock('@react-three/fiber', () => ({
  extend: () => {
    return function OrbitControlsMock({
      ref,
      ...rest
    }: {
      readonly ref?: Ref<{
        target: { lerp: () => void; copy: () => void; distanceToSquared: () => number };
        update: () => void;
        addEventListener: () => void;
        removeEventListener: () => void;
      }>;
      readonly [key: string]: unknown;
    }) {
      canvasHarness.lastOrbitProps = rest;
      useImperativeHandle(ref, () => ({
        target: {
          set: vi.fn(),
          lerp: vi.fn(),
          copy: vi.fn(),
          distanceToSquared: () => 0,
        },
        update: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }));
      return null;
    };
  },
  useFrame: (cb: (state: unknown, delta: number) => void) => {
    canvasHarness.frameCallbacks.push(cb);
  },
  useThree: (selector: (s: { invalidate: () => void; size: { width: number; height: number } }) => unknown) =>
    selector({
      invalidate: canvasHarness.invalidateMock,
      size: canvasHarness.size,
    }),
  useStore: () => ({
    getState: () => ({
      camera: canvasHarness.camera ?? createDefaultCampusCamera(),
      gl: { domElement: canvasHarness.lastCreatedDomElement ?? document.createElement('canvas') },
    }),
  }),
  Canvas: ({
    children,
    onCreated,
    shadows,
    dpr,
    gl,
    frameloop,
  }: {
    readonly children: ReactNode;
    readonly onCreated?: (state: { gl: unknown; invalidate: () => void }) => void;
    readonly shadows?: unknown;
    readonly dpr?: unknown;
    readonly gl?: unknown;
    readonly frameloop?: unknown;
  }) => {
    canvasHarness.lastCanvasProps = { shadows, dpr, gl, frameloop };
    const createdOnceRef = useRef(false);
    const canvas = canvasHarness.lastCreatedDomElement ?? document.createElement('canvas');
    canvasHarness.lastCreatedDomElement = canvas;
    if (!createdOnceRef.current) {
      createdOnceRef.current = true;
      const mockGl = {
        domElement: canvas,
        getContext: () => ({
          isContextLost: () => canvasHarness.contextLostOnCreate,
        }),
      };
      onCreated?.({ gl: mockGl, invalidate: canvasHarness.invalidateMock });
    }
    useEffect(() => {
      if (canvasHarness.fireFrameOnMount) {
        queueMicrotask(() => {
          for (const cb of [...canvasHarness.frameCallbacks]) {
            cb(
              {
                camera: canvasHarness.camera ?? createDefaultCampusCamera(),
                invalidate: canvasHarness.invalidateMock,
              },
              0.016,
            );
          }
        });
      }
    }, []);
    return <div data-testid="r3f-canvas-mock">{children}</div>;
  },
}));

vi.mock('./CampusScene3D', () => ({
  CampusScene3D: () => <div data-testid="campus-scene-3d" />,
}));
vi.mock('./BuildingCutaway3D', () => ({
  BuildingCutaway3D: () => <div data-testid="building-cutaway-3d" />,
}));
vi.mock('./RoomBlueprint3D', () => ({
  RoomBlueprint3D: () => <div data-testid="room-blueprint-3d" />,
}));

beforeEach(() => {
  canvasHarness.fireFrameOnMount = true;
  canvasHarness.contextLostOnCreate = false;
  canvasHarness.lastCanvasProps = null;
  canvasHarness.lastCreatedDomElement = document.createElement('canvas');
  canvasHarness.invalidateMock.mockReset();
  canvasHarness.size = { width: 989, height: 320 };
  canvasHarness.camera = createDefaultCampusCamera();
  canvasHarness.frameCallbacks = [];
  // R3F intrinsic tags (<color>, <ambientLight>, etc.) warn when mounted into jsdom DOM.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('SpatialCanvas3D', () => {
  it('configures frameloop="demand", shadows="percentage", dpr=[1,1.5], preserveDrawingBuffer=false, invalidates, and clears loading overlay on first frame', async () => {
    const onWebGLContextLost = vi.fn();
    const onWebGLContextRestored = vi.fn();
    const onRenderStall = vi.fn();

    render(
      <SpatialCanvas3D
        level="campus"
        buildings={HUST_DEFAULT_BUILDINGS}
        selectedBuildingCode={null}
        onSelectBuilding={vi.fn()}
        selectedFloorNumber={null}
        onSelectFloor={vi.fn()}
        buildingRooms={[]}
        buildingCounters={[]}
        selectedRoom={null}
        desks={[]}
        selectedDeskId={null}
        activeUserDeskId={null}
        onSelectRoom={vi.fn()}
        onSelectDesk={vi.fn()}
        reducedMotion={false}
        cameraSignal={{ seq: 0, zoomFactor: 1 }}
        onWebGLContextLost={onWebGLContextLost}
        onWebGLContextRestored={onWebGLContextRestored}
        onRenderStall={onRenderStall}
        loadingLabel="Đang tải mô hình 3D..."
        ariaLabel="3D Campus"
      />,
    );

    expect(canvasHarness.lastCanvasProps?.shadows).toBe('percentage');
    expect(canvasHarness.lastCanvasProps?.frameloop).toBe('demand');
    expect(canvasHarness.lastCanvasProps?.dpr).toEqual([1, 1.5]);
    expect((canvasHarness.lastCanvasProps?.gl as Record<string, unknown>)?.preserveDrawingBuffer).toBe(false);
    expect(canvasHarness.invalidateMock).toHaveBeenCalled();

    // Wait for first-frame microtask to clear the loading overlay.
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole('status')).toBeNull();
    expect(onRenderStall).not.toHaveBeenCalled();
  });

  it('triggers onRenderStall after 4000ms watchdog when first frame never arrives and handles immediate context loss', () => {
    vi.useFakeTimers();
    canvasHarness.fireFrameOnMount = false;
    const onWebGLContextLost = vi.fn();
    const onRenderStall = vi.fn();

    const { unmount } = render(
      <SpatialCanvas3D
        level="campus"
        buildings={HUST_DEFAULT_BUILDINGS}
        selectedBuildingCode={null}
        onSelectBuilding={vi.fn()}
        selectedFloorNumber={null}
        onSelectFloor={vi.fn()}
        buildingRooms={[]}
        buildingCounters={[]}
        selectedRoom={null}
        desks={[]}
        selectedDeskId={null}
        activeUserDeskId={null}
        onSelectRoom={vi.fn()}
        onSelectDesk={vi.fn()}
        reducedMotion={false}
        cameraSignal={{ seq: 0, zoomFactor: 1 }}
        onWebGLContextLost={onWebGLContextLost}
        onWebGLContextRestored={vi.fn()}
        onRenderStall={onRenderStall}
        loadingLabel="Loading 3D..."
        ariaLabel="3D Campus"
      />,
    );

    expect(screen.getByRole('status').textContent).toBe('Loading 3D...');
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(onRenderStall).toHaveBeenCalledTimes(1);
    unmount();

    // Immediate context lost on creation
    canvasHarness.contextLostOnCreate = true;
    render(
      <SpatialCanvas3D
        level="campus"
        buildings={HUST_DEFAULT_BUILDINGS}
        selectedBuildingCode={null}
        onSelectBuilding={vi.fn()}
        selectedFloorNumber={null}
        onSelectFloor={vi.fn()}
        buildingRooms={[]}
        buildingCounters={[]}
        selectedRoom={null}
        desks={[]}
        selectedDeskId={null}
        activeUserDeskId={null}
        onSelectRoom={vi.fn()}
        onSelectDesk={vi.fn()}
        reducedMotion={false}
        cameraSignal={{ seq: 0, zoomFactor: 1 }}
        onWebGLContextLost={onWebGLContextLost}
        onWebGLContextRestored={vi.fn()}
        onRenderStall={onRenderStall}
        ariaLabel="3D Campus"
      />,
    );
    expect(onWebGLContextLost).toHaveBeenCalledTimes(1);
  });

  it('uses frameloop="demand" when reducedMotion is true', () => {
    render(
      <SpatialCanvas3D
        level="campus"
        buildings={HUST_DEFAULT_BUILDINGS}
        selectedBuildingCode={null}
        onSelectBuilding={vi.fn()}
        selectedFloorNumber={null}
        onSelectFloor={vi.fn()}
        buildingRooms={[]}
        buildingCounters={[]}
        selectedRoom={null}
        desks={[]}
        selectedDeskId={null}
        activeUserDeskId={null}
        onSelectRoom={vi.fn()}
        onSelectDesk={vi.fn()}
        reducedMotion
        cameraSignal={{ seq: 0, zoomFactor: 1 }}
        onWebGLContextLost={vi.fn()}
        onWebGLContextRestored={vi.fn()}
        ariaLabel="3D Campus"
      />,
    );

    expect(canvasHarness.lastCanvasProps?.frameloop).toBe('demand');
  });

  it('R14 fail-first (B5): enables OrbitControls touch pinch-zoom while allowing plain wheel page scroll via capture stopImmediatePropagation', () => {
    render(
      <SpatialCanvas3D
        level="campus"
        buildings={HUST_DEFAULT_BUILDINGS}
        selectedBuildingCode={null}
        onSelectBuilding={vi.fn()}
        selectedFloorNumber={null}
        onSelectFloor={vi.fn()}
        buildingRooms={[]}
        buildingCounters={[]}
        selectedRoom={null}
        desks={[]}
        selectedDeskId={null}
        activeUserDeskId={null}
        onSelectRoom={vi.fn()}
        onSelectDesk={vi.fn()}
        reducedMotion={false}
        cameraSignal={{ seq: 0, zoomFactor: 1 }}
        onWebGLContextLost={vi.fn()}
        onWebGLContextRestored={vi.fn()}
        ariaLabel="3D Campus"
      />,
    );

    expect(canvasHarness.lastOrbitProps?.enableZoom).toBe(true);
    expect(canvasHarness.lastOrbitProps?.touches).toMatchObject({
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    });

    const canvasEl = canvasHarness.lastCreatedDomElement;
    expect(canvasEl).not.toBeNull();

    const orbitLaterWheelSpy = vi.fn();
    canvasEl!.addEventListener('wheel', orbitLaterWheelSpy);

    const plainWheel = new WheelEvent('wheel', {
      deltaY: 120,
      ctrlKey: false,
      metaKey: false,
      cancelable: true,
      bubbles: true,
    });
    const stopSpy = vi.spyOn(plainWheel, 'stopImmediatePropagation');
    canvasEl!.dispatchEvent(plainWheel);
    expect(plainWheel.defaultPrevented).toBe(false);
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(orbitLaterWheelSpy).not.toHaveBeenCalled();

    const ctrlWheel = new WheelEvent('wheel', {
      deltaY: -120,
      ctrlKey: true,
      cancelable: true,
      bubbles: true,
    });
    const ctrlStopSpy = vi.spyOn(ctrlWheel, 'stopImmediatePropagation');
    canvasEl!.dispatchEvent(ctrlWheel);
    expect(ctrlWheel.defaultPrevented).toBe(true);
    expect(ctrlStopSpy).toHaveBeenCalledTimes(1);
  });

  it('projects roof-anchored screen-space pins with SVG leader lines, zero overlaps, click interaction, and frustum culling', async () => {
    const onSelectBuilding = vi.fn();
    const { container } = render(
      <SpatialCanvas3D
        level="campus"
        buildings={HUST_DEFAULT_BUILDINGS}
        selectedBuildingCode="D9"
        onSelectBuilding={onSelectBuilding}
        selectedFloorNumber={null}
        onSelectFloor={vi.fn()}
        buildingRooms={[]}
        buildingCounters={[]}
        selectedRoom={null}
        desks={[]}
        selectedDeskId={null}
        activeUserDeskId={null}
        onSelectRoom={vi.fn()}
        onSelectDesk={vi.fn()}
        reducedMotion={false}
        cameraSignal={{ seq: 0, zoomFactor: 1 }}
        onWebGLContextLost={vi.fn()}
        onWebGLContextRestored={vi.fn()}
        ariaLabel="3D Campus"
      />,
    );

    const overlay = await waitFor(() => {
      const el = container.querySelector('[data-testid="campus-pin-overlay"]');
      expect(el).not.toBeNull();
      return el!;
    });

    const lines = overlay.querySelectorAll('svg.pl-spatial-pin-leaders line.pl-spatial-pin-line');
    const dots = overlay.querySelectorAll('svg.pl-spatial-pin-leaders circle.pl-spatial-pin-dot');
    const pinButtons = Array.from(
      overlay.querySelectorAll('button.pl-spatial-pin'),
    ) as HTMLButtonElement[];

    expect(pinButtons.length).toBeGreaterThanOrEqual(5);
    expect(lines.length).toBe(pinButtons.length);
    expect(dots.length).toBe(pinButtons.length);

    // Selected D9 pin must reflect pressed state and dim non-selected pins in focus mode
    expect(overlay.classList.contains('has-selected-building')).toBe(true);
    expect(overlay.getAttribute('data-selected-building')).toBe('D9');
    const d9Pin = overlay.querySelector('button[data-pin-code="D9"]') as HTMLButtonElement | null;
    expect(d9Pin).not.toBeNull();
    expect(d9Pin?.getAttribute('aria-pressed')).toBe('true');
    expect(d9Pin?.classList.contains('is-dimmed')).toBe(false);

    // Click TQB pin triggers navigation callback; non-selected TQB pin is marked dimmed
    const tqbPin = overlay.querySelector('button[data-pin-code="TQB"]') as HTMLButtonElement | null;
    expect(tqbPin).not.toBeNull();
    expect(tqbPin?.classList.contains('is-dimmed')).toBe(true);
    fireEvent.click(tqbPin!);
    expect(onSelectBuilding).toHaveBeenCalledWith('TQB');

    // Zero overlapping pin boxes
    const pinBoxes = pinButtons.map((btn) => {
      const cx = Number.parseFloat(btn.style.left);
      const cy = Number.parseFloat(btn.style.top);
      const w = Number.parseFloat(btn.style.width);
      const h = Number.parseFloat(btn.style.height);
      return { x0: cx - w * 0.5, y0: cy - h * 0.5, x1: cx + w * 0.5, y1: cy + h * 0.5 };
    });
    for (let i = 0; i < pinBoxes.length; i += 1) {
      for (let j = i + 1; j < pinBoxes.length; j += 1) {
        expect(boxesOverlap(pinBoxes[i]!, pinBoxes[j]!, 2)).toBe(false);
      }
    }

    // Rotate camera completely away from campus so buildings are out of frustum
    const awayCamera = createDefaultCampusCamera();
    awayCamera.position.set(
      CAMPUS_DEFAULT_CAMERA_POSITION[0],
      CAMPUS_DEFAULT_CAMERA_POSITION[1],
      CAMPUS_DEFAULT_CAMERA_POSITION[2],
    );
    awayCamera.lookAt(
      CAMPUS_DEFAULT_CAMERA_TARGET[0],
      CAMPUS_DEFAULT_CAMERA_POSITION[1],
      300,
    );
    awayCamera.updateMatrixWorld(true);
    canvasHarness.camera = awayCamera;

    await act(async () => {
      for (const cb of [...canvasHarness.frameCallbacks]) {
        cb({ camera: awayCamera, invalidate: canvasHarness.invalidateMock }, 0.016);
      }
    });

    expect(container.querySelector('[data-testid="campus-pin-overlay"]')).toBeNull();
  });

  it('BUG 3 regression: re-invalidates and updates camera.aspect + pin projections when ResizeObserver fires on viewport resize', async () => {
    let resizeCallback: ResizeObserverCallback | null = null;
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb;
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver);

    let hostWidth = 1366;
    let hostHeight = 600;
    const cam = createDefaultCampusCamera();
    const updateProjSpy = vi.spyOn(cam, 'updateProjectionMatrix');
    canvasHarness.camera = cam;
    canvasHarness.size = { width: hostWidth, height: hostHeight };

    const { container } = render(
      <SpatialCanvas3D
        level="campus"
        buildings={HUST_DEFAULT_BUILDINGS}
        selectedBuildingCode={null}
        onSelectBuilding={vi.fn()}
        selectedFloorNumber={null}
        onSelectFloor={vi.fn()}
        buildingRooms={[]}
        buildingCounters={[]}
        selectedRoom={null}
        desks={[]}
        selectedDeskId={null}
        activeUserDeskId={null}
        onSelectRoom={vi.fn()}
        onSelectDesk={vi.fn()}
        reducedMotion={false}
        cameraSignal={{ seq: 0, zoomFactor: 1 }}
        loadingLabel="Loading 3D"
        ariaLabel="HUST Campus 3D"
        onWebGLContextLost={vi.fn()}
        onWebGLContextRestored={vi.fn()}
      />,
    );

    const host = container.querySelector('.pl-spatial-canvas-host') as HTMLElement;
    Object.defineProperty(host, 'clientWidth', { configurable: true, get: () => hostWidth });
    Object.defineProperty(host, 'clientHeight', { configurable: true, get: () => hostHeight });

    canvasHarness.invalidateMock.mockClear();
    updateProjSpy.mockClear();

    // Simulate resize 1366x600 -> 375x340
    hostWidth = 375;
    hostHeight = 340;
    canvasHarness.size = { width: 375, height: 340 };

    await act(async () => {
      resizeCallback?.([], {} as ResizeObserver);
    });

    expect(canvasHarness.invalidateMock).toHaveBeenCalled();
    expect(cam.aspect).toBeCloseTo(375 / 340, 3);
    expect(updateProjSpy).toHaveBeenCalled();

    // Simulate resize 375x340 -> 1920x720
    hostWidth = 1920;
    hostHeight = 720;
    canvasHarness.size = { width: 1920, height: 720 };
    canvasHarness.invalidateMock.mockClear();
    updateProjSpy.mockClear();

    await act(async () => {
      resizeCallback?.([], {} as ResizeObserver);
    });

    expect(canvasHarness.invalidateMock).toHaveBeenCalled();
    expect(cam.aspect).toBeCloseTo(1920 / 720, 3);
    expect(updateProjSpy).toHaveBeenCalled();

    vi.unstubAllGlobals();
  });
});
