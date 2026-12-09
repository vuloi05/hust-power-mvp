import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureThreeRuntime } from './configureThreeRuntime';

describe('configureThreeRuntime', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    THREE.setConsoleFunction(null as unknown as Parameters<typeof THREE.setConsoleFunction>[0]);
  });

  it('registers an idempotent THREE console handler and suppresses only the R3F THREE.Clock deprecation warning', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    configureThreeRuntime();
    const firstHandler = THREE.getConsoleFunction();
    expect(typeof firstHandler).toBe('function');

    configureThreeRuntime();
    expect(THREE.getConsoleFunction()).toBe(firstHandler);

    new THREE.Clock();
    expect(warnSpy).not.toHaveBeenCalled();

    firstHandler('warn', 'THREE.Clock: This module has been deprecated. Please use THREE.Timer instead.');
    expect(warnSpy).not.toHaveBeenCalled();

    firstHandler('warn', 'THREE.WebGLRenderer: Context Lost.', { detail: 1 });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith('THREE.WebGLRenderer: Context Lost.', { detail: 1 });

    firstHandler('error', 'THREE.WebGLProgram: Shader Error', 'fragment');
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith('THREE.WebGLProgram: Shader Error', 'fragment');

    firstHandler('log', 'THREE.Renderer: Ready', 42);
    expect(logSpy).toHaveBeenCalledTimes(1);
    expect(logSpy).toHaveBeenCalledWith('THREE.Renderer: Ready', 42);
  });
});
