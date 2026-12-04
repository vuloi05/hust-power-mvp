import { act, cleanup, render, screen } from '@testing-library/react';
import { useImperativeHandle, type ReactNode, type Ref } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SpatialCanvas3D from './SpatialCanvas3D';
import { HUST_DEFAULT_BUILDINGS } from './hustCampusLayout';

const canvasHarness = vi.hoisted(() => ({
  fireFrameOnMount: true,
  contextLostOnCreate: false,
  lastCanvasProps: null as Record<string, unknown> | null,
  invalidateMock: vi.fn(),
  frameCallbacks: [] as Array<(state: unknown, delta: number) => void>,
}));

vi.mock('@react-three/fiber', () => ({
  extend: () => {
    return function OrbitControlsMock({
      ref,
    }: {
      readonly ref?: Ref<{
        target: { lerp: () => void; copy: () => void; distanceToSquared: () => number };
        update: () => void;
        addEventListener: () => void;
        removeEventListener: () => void;
      }>;
    }) {
      useImperativeHandle(ref, () => ({
        target: {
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
  useThree: (selector: (s: { invalidate: () => void }) => unknown) =>
    selector({ invalidate: canvasHarness.invalidateMock }),
  useStore: () => ({
    getState: () => ({
      camera: {
        position: { x: 0, y: 58, z: 72, copy: vi.fn(), lerp: vi.fn(), distanceToSquared: () => 0 },
      },
      gl: { domElement: document.createElement('canvas') },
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
    const canvas = document.createElement('canvas');
    const mockGl = {
      domElement: canvas,
      getContext: () => ({
        isContextLost: () => canvasHarness.contextLostOnCreate,
      }),
    };
    onCreated?.({ gl: mockGl, invalidate: canvasHarness.invalidateMock });
    if (canvasHarness.fireFrameOnMount) {
      queueMicrotask(() => {
        for (const cb of [...canvasHarness.frameCallbacks]) {
          cb(
            {
              camera: {
                position: { copy: vi.fn(), lerp: vi.fn(), distanceToSquared: () => 0 },
              },
              invalidate: canvasHarness.invalidateMock,
            },
            0.016,
          );
        }
      });
    }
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
  canvasHarness.invalidateMock.mockReset();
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
  it('configures frameloop="demand", shadows=true, dpr=[1,1.5], preserveDrawingBuffer=false, invalidates, and clears loading overlay on first frame', async () => {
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

    expect(canvasHarness.lastCanvasProps?.shadows).toBe(true);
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
});
