import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ClockProvider,
  FIVE_MINUTES_MS,
  formatCountdownHhMmSs,
  formatCountdownMmSs,
  getRemainingMs,
  isLoanExpiringSoon,
  isLoanOverdue,
  isWithinExtensionWindow,
  useClock,
  useVisibilityResync,
} from './clock';

afterEach(() => {
  cleanup();
});

function ClockProbe() {
  const { nowMs } = useClock();
  return <span data-testid="now-value">{nowMs()}</span>;
}

function VisibilityProbe({ onResync }: { readonly onResync: () => void }) {
  useVisibilityResync(onResync);
  return <div>Visibility Active</div>;
}

describe('clock utilities and ClockProvider', () => {
  it('injects deterministic nowMs via ClockProvider without real-time sleeps', () => {
    const fixedNow = Date.parse('2026-12-01T09:00:00Z');
    render(
      <ClockProvider nowMs={() => fixedNow}>
        <ClockProbe />
      </ClockProvider>,
    );
    expect(screen.getByTestId('now-value').textContent).toBe(String(fixedNow));
  });

  it('evaluates isLoanExpiringSoon and isWithinExtensionWindow strictly within (0, 5 minutes] for ACTIVE loans', () => {
    const dueAt = '2026-12-01T10:00:00Z';
    const dueMs = Date.parse(dueAt);

    expect(isLoanExpiringSoon({ status: 'ACTIVE', dueAt }, dueMs - FIVE_MINUTES_MS - 1)).toBe(false);
    expect(isLoanExpiringSoon({ status: 'ACTIVE', dueAt }, dueMs - FIVE_MINUTES_MS)).toBe(true);
    expect(isLoanExpiringSoon({ status: 'ACTIVE', dueAt }, dueMs - 2 * 60 * 1000)).toBe(true);
    expect(isLoanExpiringSoon({ status: 'ACTIVE', dueAt }, dueMs)).toBe(false);
    expect(isLoanExpiringSoon({ status: 'RETURNED', dueAt }, dueMs - 60_000)).toBe(false);
    expect(isLoanExpiringSoon({ status: 'ACTIVE', dueAt: 'not-a-date' }, dueMs)).toBe(false);

    expect(isWithinExtensionWindow({ status: 'ACTIVE', dueAt }, dueMs - FIVE_MINUTES_MS - 1000)).toBe(false);
    expect(isWithinExtensionWindow({ status: 'ACTIVE', dueAt }, dueMs - FIVE_MINUTES_MS)).toBe(true);
    expect(isWithinExtensionWindow({ status: 'ACTIVE', dueAt }, dueMs)).toBe(false);
  });

  it('computes overdue status, remaining ms, and mm:ss / hh:mm:ss formatting', () => {
    const dueAt = '2026-12-01T10:00:00Z';
    const dueMs = Date.parse(dueAt);

    expect(isLoanOverdue({ status: 'ACTIVE', dueAt }, dueMs - 1000)).toBe(false);
    expect(isLoanOverdue({ status: 'ACTIVE', dueAt }, dueMs)).toBe(true);
    expect(isLoanOverdue({ status: 'OVERDUE', dueAt }, dueMs - 60_000)).toBe(true);

    expect(getRemainingMs(dueAt, dueMs - 299_000)).toBe(299_000);
    expect(getRemainingMs(dueAt, dueMs + 5000)).toBe(0);
    expect(formatCountdownMmSs(299_000)).toBe('04:59');
    expect(formatCountdownHhMmSs(7_092_000)).toBe('01:58:12');
  });

  it('guards NaN and Infinity in countdown formatters without outputting NaN or Infinity', () => {
    expect(formatCountdownMmSs(Number.NaN)).toBe('00:00');
    expect(formatCountdownMmSs(Number.POSITIVE_INFINITY)).toBe('00:00');
    expect(formatCountdownMmSs(Number.NEGATIVE_INFINITY)).toBe('00:00');
    expect(formatCountdownMmSs(-5000)).toBe('00:00');

    expect(formatCountdownHhMmSs(Number.NaN)).toBe('00:00:00');
    expect(formatCountdownHhMmSs(Number.POSITIVE_INFINITY)).toBe('00:00:00');
    expect(formatCountdownHhMmSs(Number.NEGATIVE_INFINITY)).toBe('00:00:00');
    expect(formatCountdownHhMmSs(-5000)).toBe('00:00:00');
  });

  it('fires useVisibilityResync only when document becomes visible and cleans up listener on unmount', () => {
    const onResync = vi.fn();
    let visibilityState: DocumentVisibilityState = 'hidden';

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibilityState,
    });

    const { unmount } = render(<VisibilityProbe onResync={onResync} />);

    document.dispatchEvent(new Event('visibilitychange'));
    expect(onResync).toHaveBeenCalledTimes(0);

    visibilityState = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onResync).toHaveBeenCalledTimes(1);

    unmount();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onResync).toHaveBeenCalledTimes(1);
  });
});
