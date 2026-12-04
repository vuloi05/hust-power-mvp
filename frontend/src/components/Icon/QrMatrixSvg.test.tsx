import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QrMatrixSvg, buildQrMatrixPath } from './QrMatrixSvg';

afterEach(() => {
  cleanup();
});

describe('QrMatrixSvg', () => {
  it('generates a deterministic SVG path for identical input and distinct paths for different inputs', () => {
    const pathA1 = buildQrMatrixPath('PL-HOLD-D9-001');
    const pathA2 = buildQrMatrixPath('PL-HOLD-D9-001');
    const pathB = buildQrMatrixPath('PL-HOLD-TQB-002');

    expect(pathA1).toBe(pathA2);
    expect(pathA1).not.toBe(pathB);
    expect(pathA1.length).toBeGreaterThan(100);
  });

  it('renders a single <path> over a quiet-zone <rect> using design tokens and accessible metadata', () => {
    const { container } = render(
      <QrMatrixSvg value="PL-HOLD-D9-001" size={140} label="Mã QR nhận pin D9-001" />,
    );
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('viewBox')).toBe('0 0 23 23');
    expect(svg?.getAttribute('width')).toBe('140');
    expect(svg?.getAttribute('height')).toBe('140');
    expect(svg?.getAttribute('focusable')).toBe('false');
    expect(svg?.getAttribute('role')).toBe('img');
    expect(svg?.getAttribute('aria-label')).toBe('Mã QR nhận pin D9-001');
    expect(svg?.querySelector('title')).toBeNull();

    const rect = svg?.querySelector('rect');
    const paths = svg?.querySelectorAll('path');
    expect(rect?.getAttribute('fill')).toBe('var(--pl-bg-surface)');
    expect(paths).toHaveLength(1);
    expect(paths?.[0]?.getAttribute('fill')).toBe('var(--pl-text-primary)');
  });

  it('marks QR decorative when label is explicitly empty or value is blank without label', () => {
    const { container, rerender } = render(<QrMatrixSvg value="PL-123" label="" />);
    let svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('role')).toBeNull();
    expect(svg?.getAttribute('aria-label')).toBeNull();

    rerender(<QrMatrixSvg value="" />);
    svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('role')).toBeNull();
    expect(svg?.getAttribute('aria-label')).toBeNull();

    rerender(<QrMatrixSvg value="   " />);
    svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('role')).toBeNull();
    expect(svg?.getAttribute('aria-label')).toBeNull();

    rerender(<QrMatrixSvg value="" label="QR Code" />);
    svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBeNull();
    expect(svg?.getAttribute('role')).toBe('img');
    expect(svg?.getAttribute('aria-label')).toBe('QR Code');
  });

  it('falls back to default size 132 without React console errors for NaN, <= 0, and Infinity', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const invalidSizes = [
        Number.NaN,
        -10,
        0,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
      ];

      for (const invalidSize of invalidSizes) {
        const { container, unmount } = render(
          <QrMatrixSvg value="PL-123" size={invalidSize} />,
        );
        const svg = container.querySelector('svg');
        expect(svg?.getAttribute('width')).toBe('132');
        expect(svg?.getAttribute('height')).toBe('132');
        unmount();
      }

      const { container } = render(<QrMatrixSvg value="PL-123" size={160} />);
      const validSvg = container.querySelector('svg');
      expect(validSvg?.getAttribute('width')).toBe('160');
      expect(validSvg?.getAttribute('height')).toBe('160');

      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });
});
