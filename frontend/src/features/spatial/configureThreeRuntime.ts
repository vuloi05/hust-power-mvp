import * as THREE from 'three';

type ThreeConsoleLevel = 'log' | 'warn' | 'error';

const R3F_DEPRECATED_CLOCK_MESSAGE =
  'Clock: This module has been deprecated. Please use THREE.Timer instead.';

function handleThreeConsole(
  type: ThreeConsoleLevel,
  message: string,
  ...params: unknown[]
): void {
  // Suppress only R3F 9.8.2's internal THREE.Clock instantiation notice while keeping real WebGL/shader logs intact.
  if (type === 'warn' && typeof message === 'string' && message.includes(R3F_DEPRECATED_CLOCK_MESSAGE)) {
    return;
  }
  const targetConsole: Console | undefined = globalThis.console;
  if (!targetConsole) {
    return;
  }
  if (type === 'error') {
    targetConsole.error(message, ...params);
    return;
  }
  if (type === 'warn') {
    targetConsole.warn(message, ...params);
    return;
  }
  targetConsole.log(message, ...params);
}

export function configureThreeRuntime(): void {
  if (typeof THREE.setConsoleFunction !== 'function') {
    return;
  }
  if (typeof THREE.getConsoleFunction === 'function' && THREE.getConsoleFunction() === handleThreeConsole) {
    return;
  }
  THREE.setConsoleFunction(handleThreeConsole);
}
