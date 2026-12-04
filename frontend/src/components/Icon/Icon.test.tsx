import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { GoogleBrandMark, ICON_NAMES, Icon, StatusMarker } from './index';

afterEach(() => {
  cleanup();
});

describe('Icon', () => {
  it('renders decorative icons with aria-hidden, focusable=false, viewBox 0 0 24 24, and zero <title>', () => {
    for (const name of ICON_NAMES) {
      const { container, unmount } = render(<Icon name={name} size={20} />);
      const svg = container.querySelector('svg');
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
      expect(svg?.getAttribute('width')).toBe('20');
      expect(svg?.getAttribute('height')).toBe('20');
      expect(svg?.getAttribute('focusable')).toBe('false');
      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      expect(svg?.getAttribute('role')).toBeNull();
      expect(svg?.querySelector('title')).toBeNull();
      unmount();
    }
  });

  it('switches to role="img" and aria-label when label is provided', () => {
    const { container } = render(<Icon name="pl-outlet" size={32} label="Ổ cắm đang trống" />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('role')).toBe('img');
    expect(svg?.getAttribute('aria-label')).toBe('Ổ cắm đang trống');
    expect(svg?.getAttribute('aria-hidden')).toBeNull();
    expect(svg?.getAttribute('focusable')).toBe('false');
  });

  it('falls back to aria-hidden="true" when label is whitespace-only', () => {
    const { container } = render(<Icon name="pl-outlet" size={24} label="   " />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('role')).toBeNull();
    expect(svg?.getAttribute('aria-label')).toBeNull();
  });

  it('generates distinct SVG pattern IDs across multiple outlet-in-use StatusMarker instances', () => {
    const { container } = render(
      <div>
        <StatusMarker status="outlet-in-use" />
        <StatusMarker status="outlet-in-use" />
      </div>,
    );
    const patterns = Array.from(container.querySelectorAll('pattern'));
    expect(patterns).toHaveLength(2);
    const id0 = patterns[0].getAttribute('id');
    const id1 = patterns[1].getAttribute('id');
    expect(id0).toBeTruthy();
    expect(id1).toBeTruthy();
    expect(id0).not.toBe(id1);
  });

  it('renders official 4-color GoogleBrandMark with 4 token paths, safe defaults, and accessible attributes', () => {
    const { container, rerender } = render(<GoogleBrandMark />);
    let svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg?.getAttribute('width')).toBe('18');
    expect(svg?.getAttribute('height')).toBe('18');
    expect(svg?.getAttribute('stroke')).toBe('none');
    expect(svg?.getAttribute('focusable')).toBe('false');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('role')).toBeNull();
    expect(svg?.querySelector('title')).toBeNull();

    const paths = Array.from(svg?.querySelectorAll('path') ?? []);
    expect(paths).toHaveLength(4);
    expect(paths.map((p) => p.getAttribute('fill'))).toEqual([
      'var(--pl-brand-google-blue)',
      'var(--pl-brand-google-green)',
      'var(--pl-brand-google-yellow)',
      'var(--pl-brand-google-red)',
    ]);

    rerender(<GoogleBrandMark size={-4} label="Google" />);
    svg = container.querySelector('svg');
    expect(svg?.getAttribute('width')).toBe('18');
    expect(svg?.getAttribute('role')).toBe('img');
    expect(svg?.getAttribute('aria-label')).toBe('Google');
    expect(svg?.getAttribute('aria-hidden')).toBeNull();
  });
});
