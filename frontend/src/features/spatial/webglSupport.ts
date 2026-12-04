import type { SpatialRendererReason } from './contracts';

export interface WebGLProbeResult {
  readonly supported: boolean;
  readonly contextVersion: 1 | 2 | null;
  readonly reason: SpatialRendererReason;
}

export interface WebGLContextHandlers {
  readonly onContextLost: () => void;
  readonly onContextRestored?: () => void;
  readonly onContextCreationError?: () => void;
}

interface LoseContextExtension {
  loseContext?: () => void;
}

function tryReleaseProbeContext(gl: RenderingContext): void {
  if ('getExtension' in gl && typeof gl.getExtension === 'function') {
    const loseExt = gl.getExtension('WEBGL_lose_context') as LoseContextExtension | null;
    loseExt?.loseContext?.();
  }
}

export function probeWebGLSupport(): WebGLProbeResult {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    };
  }

  // Guard before calling canvas.getContext() so jsdom does not emit stderr warnings.
  const hasWebGL2 =
    'WebGL2RenderingContext' in window && Boolean(window.WebGL2RenderingContext);
  const hasWebGL1 =
    'WebGLRenderingContext' in window && Boolean(window.WebGLRenderingContext);

  if (!hasWebGL2 && !hasWebGL1) {
    return {
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    };
  }

  try {
    const canvas = document.createElement('canvas');
    const contextOptions: WebGLContextAttributes = {
      failIfMajorPerformanceCaveat: false,
      antialias: true,
    };

    if (hasWebGL2) {
      const gl2 = canvas.getContext('webgl2', contextOptions);
      if (gl2) {
        tryReleaseProbeContext(gl2);
        return {
          supported: true,
          contextVersion: 2,
          reason: 'webgl-ready',
        };
      }
    }

    if (hasWebGL1) {
      const gl1 = canvas.getContext('webgl', contextOptions);
      if (gl1) {
        tryReleaseProbeContext(gl1);
        return {
          supported: true,
          contextVersion: 1,
          reason: 'webgl-ready',
        };
      }
    }
  } catch {
    return {
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    };
  }

  return {
    supported: false,
    contextVersion: null,
    reason: 'webgl-unavailable',
  };
}

export function attachWebGLContextListeners(
  canvas: HTMLCanvasElement,
  handlers: WebGLContextHandlers,
): () => void {
  const handleContextLost = (event: Event): void => {
    event.preventDefault();
    handlers.onContextLost();
  };

  const handleContextRestored = (): void => {
    handlers.onContextRestored?.();
  };

  const handleContextCreationError = (event: Event): void => {
    event.preventDefault();
    if (handlers.onContextCreationError) {
      handlers.onContextCreationError();
      return;
    }
    handlers.onContextLost();
  };

  canvas.addEventListener('webglcontextlost', handleContextLost);
  canvas.addEventListener('webglcontextrestored', handleContextRestored);
  canvas.addEventListener('webglcontextcreationerror', handleContextCreationError);

  return () => {
    canvas.removeEventListener('webglcontextlost', handleContextLost);
    canvas.removeEventListener('webglcontextrestored', handleContextRestored);
    canvas.removeEventListener('webglcontextcreationerror', handleContextCreationError);
  };
}
