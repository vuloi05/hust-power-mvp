import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import * as m from 'motion/react-m';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary, MotionShell } from './index';

afterEach(() => {
  cleanup();
});

function Bomb({ shouldThrow }: { readonly shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error('WebGL context lost');
  }
  return <div data-testid="safe-child">3D Stage Ready</div>;
}

describe('Layout components', () => {
  it('catches child errors in ErrorBoundary and recovers on reset()', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onError = vi.fn();
    let shouldThrow = true;

    const { rerender } = render(
      <ErrorBoundary
        onError={onError}
        fallback={(error, reset) => (
          <div>
            <span role="alert">{error.message}</span>
            <button
              type="button"
              onClick={() => {
                shouldThrow = false;
                reset();
              }}
            >
              Khôi phục bản đồ
            </button>
          </div>
        )}
      >
        <Bomb shouldThrow={shouldThrow} />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('alert').textContent).toBe('WebGL context lost');
    expect(onError).toHaveBeenCalledTimes(1);

    rerender(
      <ErrorBoundary
        onError={onError}
        fallback={(error, reset) => (
          <div>
            <span role="alert">{error.message}</span>
            <button type="button" onClick={reset}>
              Khôi phục bản đồ
            </button>
          </div>
        )}
      >
        <Bomb shouldThrow={false} />
      </ErrorBoundary>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Khôi phục bản đồ' }));
    expect(screen.getByTestId('safe-child').textContent).toBe('3D Stage Ready');
    consoleErrorSpy.mockRestore();
  });

  it('auto-resets ErrorBoundary when resetKeys change', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { rerender } = render(
      <ErrorBoundary resetKeys={['3d']} fallback={<div>Fallback UI</div>}>
        <Bomb shouldThrow />
      </ErrorBoundary>,
    );

    expect(screen.getByText('Fallback UI')).toBeTruthy();

    rerender(
      <ErrorBoundary resetKeys={['isometric']} fallback={<div>Fallback UI</div>}>
        <Bomb shouldThrow={false} />
      </ErrorBoundary>,
    );

    expect(screen.getByTestId('safe-child').textContent).toBe('3D Stage Ready');
    consoleErrorSpy.mockRestore();
  });

  it('renders MotionShell with strict LazyMotion supporting motion/react-m primitives', () => {
    render(
      <MotionShell>
        <m.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} data-testid="motion-box">
          PowerLink Motion
        </m.div>
      </MotionShell>,
    );

    expect(screen.getByTestId('motion-box').textContent).toBe('PowerLink Motion');
  });
});
