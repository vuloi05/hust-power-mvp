import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COMPLEX_SVG_NAMES, ComplexSvg } from './ComplexSvg';

afterEach(() => {
  cleanup();
});

describe('ComplexSvg', () => {
  it('renders all 9 Tier 2 schematics with focusable=false, aria-hidden when decorative, and zero <title>', () => {
    for (const name of COMPLEX_SVG_NAMES) {
      const { container, unmount } = render(<ComplexSvg name={name} />);
      const svg = container.querySelector('svg');
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute('focusable')).toBe('false');
      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      expect(svg?.getAttribute('role')).toBeNull();
      expect(svg?.querySelector('title')).toBeNull();
      expect(svg?.querySelector('image')).toBeNull();
      expect(svg?.querySelector('defs pattern')).toBeNull();
      unmount();
    }
  });

  it('switches to role="img" and aria-label when label is provided', () => {
    const { container } = render(
      <ComplexSvg name="powerbank-100w-cutaway" label="Sơ đồ pin dự phòng 100W" animated />,
    );
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('role')).toBe('img');
    expect(svg?.getAttribute('aria-label')).toBe('Sơ đồ pin dự phòng 100W');
    expect(svg?.getAttribute('aria-hidden')).toBeNull();
    expect(svg?.querySelector('.pl-svg-energy-flow')).not.toBeNull();
  });

  it('generates collision-free sanitized <defs> IDs across multiple simultaneous instances', () => {
    const { container } = render(
      <div>
        <ComplexSvg name="powerbank-100w-cutaway" />
        <ComplexSvg name="powerbank-100w-cutaway" />
      </div>,
    );

    const defElements = Array.from(
      container.querySelectorAll('defs linearGradient, defs clipPath'),
    );
    expect(defElements).toHaveLength(4);

    const ids = defElements.map((el) => el.getAttribute('id'));
    for (const id of ids) {
      expect(id).toBeTruthy();
      expect(id).toMatch(/^[a-zA-Z0-9_-]+$/);
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('falls back to default dimensions without React console errors for NaN, <= 0, and Infinity', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const invalidPairs: ReadonlyArray<readonly [number, number]> = [
        [Number.NaN, Number.NaN],
        [-10, 0],
        [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY],
      ];

      for (const [invalidWidth, invalidHeight] of invalidPairs) {
        const { container: wideContainer, unmount: unmountWide } = render(
          <ComplexSvg
            name="powerbank-100w-cutaway"
            width={invalidWidth}
            height={invalidHeight}
          />,
        );
        const wideSvg = wideContainer.querySelector('svg');
        expect(wideSvg?.getAttribute('width')).toBe('160');
        expect(wideSvg?.getAttribute('height')).toBe('112');
        unmountWide();

        const { container: squareContainer, unmount: unmountSquare } = render(
          <ComplexSvg
            name="hust-parabol-emblem"
            width={invalidWidth}
            height={invalidHeight}
          />,
        );
        const squareSvg = squareContainer.querySelector('svg');
        expect(squareSvg?.getAttribute('width')).toBe('96');
        expect(squareSvg?.getAttribute('height')).toBe('96');
        unmountSquare();
      }

      const { container: validContainer } = render(
        <ComplexSvg name="powerbank-100w-cutaway" width={200} height={140} />,
      );
      const validSvg = validContainer.querySelector('svg');
      expect(validSvg?.getAttribute('width')).toBe('200');
      expect(validSvg?.getAttribute('height')).toBe('140');

      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });
});
