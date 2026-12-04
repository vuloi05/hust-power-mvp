import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MotionShell } from '../../components/Layout';
import { I18nProvider } from '../../i18n';
import * as webglSupport from '../spatial/webglSupport';
import AiRobotCanvas3D from './AiRobotCanvas3D';
import { AiRobotTrigger } from './AiRobotTrigger';

const canvasHarness = vi.hoisted(() => ({
  fireFrameOnMount: true,
  contextLostOnCreate: false,
  lastCanvasProps: null as Record<string, unknown> | null,
  createdCanvas: null as HTMLCanvasElement | null,
  invalidateMock: vi.fn(),
  frameCallbacks: [] as Array<(state: unknown, delta: number) => void>,
}));

vi.mock('@react-three/fiber', () => ({
  useFrame: (cb: (state: unknown, delta: number) => void) => {
    canvasHarness.frameCallbacks.push(cb);
  },
  Canvas: ({
    children,
    onCreated,
    dpr,
    gl,
    frameloop,
    camera,
  }: {
    readonly children: ReactNode;
    readonly onCreated?: (state: { gl: unknown; invalidate: () => void }) => void;
    readonly dpr?: unknown;
    readonly gl?: unknown;
    readonly frameloop?: unknown;
    readonly camera?: unknown;
  }) => {
    canvasHarness.lastCanvasProps = { dpr, gl, frameloop, camera };
    const canvas = document.createElement('canvas');
    canvasHarness.createdCanvas = canvas;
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
          cb({ clock: { elapsedTime: 0.5 } }, 0.016);
        }
      });
    }
    return <div data-testid="ai-robot-r3f-canvas">{children}</div>;
  },
}));

beforeEach(() => {
  canvasHarness.fireFrameOnMount = true;
  canvasHarness.contextLostOnCreate = false;
  canvasHarness.lastCanvasProps = null;
  canvasHarness.createdCanvas = null;
  canvasHarness.invalidateMock.mockReset();
  canvasHarness.frameCallbacks = [];
  // R3F intrinsic tags (<ambientLight>, <mesh>, etc.) emit React DOM warnings in jsdom.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function mockMatchMediaReducedMotion(matches: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? matches : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe('AiRobotTrigger & lazy AiRobotCanvas3D resilience', () => {
  it('renders AiRobotSvg2D fallback immediately when WebGL is unsupported and preserves accessibility + pinned offsets without .pl-loading or aria-busy', () => {
    mockMatchMediaReducedMotion(false);
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });

    const triggerRef = createRef<HTMLButtonElement>();
    const onToggle = vi.fn();

    const { container } = render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <AiRobotTrigger
            isOpen={false}
            isStreaming
            hasMobileNav
            hasPinnedBar
            onToggle={onToggle}
            triggerRef={triggerRef}
          />
        </MotionShell>
      </I18nProvider>,
    );

    const button = screen.getByRole('button', { name: 'Mở trợ lý ảo HustPower AI' });
    expect(triggerRef.current).toBe(button);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.getAttribute('aria-haspopup')).toBe('dialog');
    expect(button.getAttribute('data-pl-ai-trigger')).toBe('true');
    expect(button.classList.contains('pl-ai-robot-trigger')).toBe(true);
    expect(button.classList.contains('has-mobile-nav')).toBe(true);
    expect(button.classList.contains('has-pinned-bar')).toBe(true);
    expect(button.classList.contains('is-streaming')).toBe(true);

    // Must never block CDP readiness checks.
    expect(container.querySelector('.pl-loading')).toBeNull();
    expect(container.querySelector('.pl-route-loading')).toBeNull();
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();

    const svg = container.querySelector('svg.pl-ai-robot-svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.querySelector('title')).toBeNull();
    expect(svg?.querySelector('.energy-flow')?.classList.contains('pl-svg-energy-flow')).toBe(true);
    expect(screen.queryByTestId('ai-robot-r3f-canvas')).toBeNull();

    fireEvent.click(button);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('mounts lazy AiRobotCanvas3D with alpha:true and falls back cleanly on webglcontextlost', async () => {
    mockMatchMediaReducedMotion(false);
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: true,
      contextVersion: 2,
      reason: 'webgl-ready',
    });

    const triggerRef = createRef<HTMLButtonElement>();
    const { container } = render(
      <I18nProvider initialLanguage="en">
        <MotionShell>
          <AiRobotTrigger
            isOpen
            isStreaming={false}
            onToggle={vi.fn()}
            triggerRef={triggerRef}
          />
        </MotionShell>
      </I18nProvider>,
    );

    const button = screen.getByRole('button', { name: 'Open HustPower AI Assistant' });
    expect(button.getAttribute('aria-expanded')).toBe('true');

    expect(await screen.findByTestId('ai-robot-r3f-canvas')).toBeTruthy();
    expect(canvasHarness.lastCanvasProps?.dpr).toEqual([1, 1.5]);
    expect(canvasHarness.lastCanvasProps?.frameloop).toBe('always');
    expect((canvasHarness.lastCanvasProps?.gl as Record<string, unknown>)?.alpha).toBe(true);
    expect(
      (canvasHarness.lastCanvasProps?.gl as Record<string, unknown>)?.preserveDrawingBuffer,
    ).toBe(true);
    expect(canvasHarness.invalidateMock).toHaveBeenCalled();

    // Simulate runtime WebGL context loss -> fallback cleanly to AiRobotSvg2D.
    expect(canvasHarness.createdCanvas).not.toBeNull();
    act(() => {
      canvasHarness.createdCanvas?.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    });

    await waitFor(() => {
      expect(screen.queryByTestId('ai-robot-r3f-canvas')).toBeNull();
    });
    expect(container.querySelector('svg.pl-ai-robot-svg')).not.toBeNull();
  });

  it('triggers 4000ms first-frame watchdog fallback when R3F never emits a frame and pauses motion when reducedMotion is active', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockMatchMediaReducedMotion(true);
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: true,
      contextVersion: 2,
      reason: 'webgl-ready',
    });
    canvasHarness.fireFrameOnMount = false;

    const triggerRef = createRef<HTMLButtonElement>();
    const { container } = render(
      <I18nProvider initialLanguage="en">
        <MotionShell>
          <AiRobotTrigger
            isOpen={false}
            isStreaming={false}
            onToggle={vi.fn()}
            triggerRef={triggerRef}
          />
        </MotionShell>
      </I18nProvider>,
    );

    expect(await screen.findByTestId('ai-robot-r3f-canvas')).toBeTruthy();

    // Invoke recorded useFrame callbacks directly under reducedMotion=true: must exit immediately without mutating anything.
    for (const cb of canvasHarness.frameCallbacks) {
      expect(() => cb({ clock: { elapsedTime: 2.5 } }, 0.016)).not.toThrow();
    }

    act(() => {
      vi.advanceTimersByTime(4000);
    });

    await waitFor(() => {
      expect(screen.queryByTestId('ai-robot-r3f-canvas')).toBeNull();
    });
    const svg = container.querySelector('svg.pl-ai-robot-svg');
    expect(svg).not.toBeNull();
    expect(svg?.querySelector('.energy-flow')?.classList.contains('pl-svg-energy-flow')).toBe(
      false,
    );
  });

  it('resets eye scale, chest rotation, and emissiveIntensity when reducedMotion dynamically switches false -> true', async () => {
    const onFallback = vi.fn();
    const { container, rerender } = render(
      <AiRobotCanvas3D
        isHovered
        isStreaming
        isOpen={false}
        reducedMotion={false}
        onFallback={onFallback}
      />,
    );

    expect(await screen.findByTestId('ai-robot-r3f-canvas')).toBeTruthy();

    const meshes = Array.from(container.querySelectorAll('mesh'));
    const leftEyeMesh = meshes.find((el) =>
      el.querySelector('capsulegeometry[args="0.042,0.052,8,14"]'),
    ) as (HTMLElement & { scale?: THREE.Vector3 }) | undefined;
    const rightEyeMesh = meshes.filter((el) =>
      el.querySelector('capsulegeometry[args="0.042,0.052,8,14"]'),
    )[1] as (HTMLElement & { scale?: THREE.Vector3 }) | undefined;
    const chestCoreMesh = meshes.find((el) =>
      el.querySelector('icosahedrongeometry[args="0.052,0"]'),
    ) as (HTMLElement & { rotation?: THREE.Euler }) | undefined;

    expect(leftEyeMesh).toBeTruthy();
    expect(rightEyeMesh).toBeTruthy();
    expect(chestCoreMesh).toBeTruthy();

    const leftEyeMat = leftEyeMesh!.querySelector('meshstandardmaterial') as
      | (HTMLElement & { emissiveIntensity?: number })
      | null;
    const rightEyeMat = rightEyeMesh!.querySelector('meshstandardmaterial') as
      | (HTMLElement & { emissiveIntensity?: number })
      | null;
    const chestCoreMat = chestCoreMesh!.querySelector('meshstandardmaterial') as
      | (HTMLElement & { emissiveIntensity?: number })
      | null;
    const beaconSphereMesh = meshes.find((el) =>
      el.querySelector('spheregeometry[args="0.058,16,16"]'),
    );
    const beaconMat = beaconSphereMesh?.querySelector('meshstandardmaterial') as
      | (HTMLElement & { emissiveIntensity?: number })
      | null;

    expect(leftEyeMat).toBeTruthy();
    expect(rightEyeMat).toBeTruthy();
    expect(chestCoreMat).toBeTruthy();
    expect(beaconMat).toBeTruthy();

    leftEyeMesh!.scale = new THREE.Vector3(1, 0.25, 1);
    rightEyeMesh!.scale = new THREE.Vector3(1, 0.25, 1);
    chestCoreMesh!.rotation = new THREE.Euler(0, 1.25, 0);

    for (const cb of canvasHarness.frameCallbacks) {
      cb({ clock: { elapsedTime: 0.2 } }, 0.016);
    }

    expect(leftEyeMat!.emissiveIntensity).toBeGreaterThan(1.0);
    expect(beaconMat!.emissiveIntensity).toBeGreaterThan(1.0);
    expect(chestCoreMat!.emissiveIntensity).toBeGreaterThan(1.0);
    expect(chestCoreMesh!.rotation.y).toBeGreaterThan(1.25);

    rerender(
      <AiRobotCanvas3D
        isHovered
        isStreaming
        isOpen={false}
        reducedMotion
        onFallback={onFallback}
      />,
    );

    expect(leftEyeMesh!.scale.x).toBe(1);
    expect(leftEyeMesh!.scale.y).toBe(1);
    expect(leftEyeMesh!.scale.z).toBe(1);
    expect(rightEyeMesh!.scale.y).toBe(1);
    expect(chestCoreMesh!.rotation.x).toBe(0);
    expect(chestCoreMesh!.rotation.y).toBe(0);
    expect(chestCoreMesh!.rotation.z).toBe(0);
    expect(leftEyeMat!.emissiveIntensity).toBe(0.78);
    expect(rightEyeMat!.emissiveIntensity).toBe(0.78);
    expect(beaconMat!.emissiveIntensity).toBe(0.65);
    expect(chestCoreMat!.emissiveIntensity).toBe(0.6);
  });
});
