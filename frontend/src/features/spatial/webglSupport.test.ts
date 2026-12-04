import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachWebGLContextListeners, probeWebGLSupport } from './webglSupport';

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, 'WebGL2RenderingContext');
  Reflect.deleteProperty(window, 'WebGLRenderingContext');
});

describe('webglSupport', () => {
  it('returns webgl-unavailable cleanly in jsdom without invoking getContext or writing stderr', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');

    const result = probeWebGLSupport();

    expect(result).toEqual({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    expect(getContextSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('probes WebGL2 when available and releases probe context via WEBGL_lose_context', () => {
    const loseContextMock = vi.fn();
    const fakeGl2 = {
      getExtension: vi.fn().mockReturnValue({ loseContext: loseContextMock }),
    };

    Object.defineProperty(window, 'WebGL2RenderingContext', {
      configurable: true,
      value: function MockWebGL2() {},
    });

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      ((contextId: string) =>
        contextId === 'webgl2' ? (fakeGl2 as unknown as WebGL2RenderingContext) : null) as typeof HTMLCanvasElement.prototype.getContext,
    );

    const result = probeWebGLSupport();

    expect(result).toEqual({
      supported: true,
      contextVersion: 2,
      reason: 'webgl-ready',
    });
    expect(fakeGl2.getExtension).toHaveBeenCalledWith('WEBGL_lose_context');
    expect(loseContextMock).toHaveBeenCalledTimes(1);
  });

  it('attaches webglcontextlost (preventDefault) and webglcontextrestored listeners and cleans up', () => {
    const canvas = document.createElement('canvas');
    const onContextLost = vi.fn();
    const onContextRestored = vi.fn();

    const cleanup = attachWebGLContextListeners(canvas, {
      onContextLost,
      onContextRestored,
    });

    const lostEvent = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(lostEvent);
    expect(lostEvent.defaultPrevented).toBe(true);
    expect(onContextLost).toHaveBeenCalledTimes(1);

    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(onContextRestored).toHaveBeenCalledTimes(1);

    cleanup();

    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(onContextLost).toHaveBeenCalledTimes(1);
    expect(onContextRestored).toHaveBeenCalledTimes(1);
  });

  it('M4 Bug 3: attaches webglcontextcreationerror listener (custom handler or onContextLost fallback) and cleans up', () => {
    const canvas = document.createElement('canvas');
    const onContextLost = vi.fn();
    const onContextCreationError = vi.fn();

    const cleanupCustom = attachWebGLContextListeners(canvas, {
      onContextLost,
      onContextCreationError,
    });
    const customErrEvent = new Event('webglcontextcreationerror', { cancelable: true });
    canvas.dispatchEvent(customErrEvent);
    expect(customErrEvent.defaultPrevented).toBe(true);
    expect(onContextCreationError).toHaveBeenCalledTimes(1);
    expect(onContextLost).not.toHaveBeenCalled();

    cleanupCustom();
    canvas.dispatchEvent(new Event('webglcontextcreationerror', { cancelable: true }));
    expect(onContextCreationError).toHaveBeenCalledTimes(1);

    const cleanupFallback = attachWebGLContextListeners(canvas, { onContextLost });
    canvas.dispatchEvent(new Event('webglcontextcreationerror', { cancelable: true }));
    expect(onContextLost).toHaveBeenCalledTimes(1);
    cleanupFallback();
  });
});
