import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MotionShell } from '../Layout';
import { HustPowerLogo } from './HustPowerLogo';

afterEach(() => {
  cleanup();
});

describe('HustPowerLogo Tier-2 SVG', () => {
  it('generates collision-free sanitized useId() defs across multiple simultaneous instances', () => {
    const { container } = render(
      <div>
        <HustPowerLogo size={32} label="Header Logo" />
        <HustPowerLogo size={72} label="Hero Logo" animated />
      </div>,
    );

    const svgs = container.querySelectorAll('svg');
    expect(svgs).toHaveLength(2);

    const gradIds = Array.from(container.querySelectorAll('linearGradient')).map((el) =>
      el.getAttribute('id'),
    );
    expect(gradIds.length).toBe(6);
    expect(new Set(gradIds).size).toBe(6);
    for (const id of gradIds) {
      expect(id).toMatch(/^hp-(arch|bolt|ring)-[a-zA-Z0-9_-]+$/);
    }

    const clipIds = Array.from(container.querySelectorAll('clipPath')).map((el) =>
      el.getAttribute('id'),
    );
    expect(clipIds).toHaveLength(2);
    expect(new Set(clipIds).size).toBe(2);
  });

  it('supports decorative mode (aria-hidden) and lockup wordmark variant without <title>', () => {
    const { container } = render(
      <div>
        <HustPowerLogo size={28} />
        <HustPowerLogo size={64} variant="lockup" wordmarkText="Hust Power" />
      </div>,
    );

    const svgs = container.querySelectorAll('svg');
    expect(svgs[0]?.getAttribute('aria-hidden')).toBe('true');
    expect(svgs[0]?.getAttribute('focusable')).toBe('false');
    expect(container.querySelector('title')).toBeNull();
    expect(screen.getByText('Hust Power')).toBeTruthy();
  });

  it('renders frameless splash variant (128x128, zero <rect> frame) with unique hp-splash-* defs IDs', () => {
    const { container } = render(
      <MotionShell>
        <div>
          <HustPowerLogo variant="splash" label="Splash Emblem 1" animated />
          <HustPowerLogo variant="splash" label="Splash Emblem 2" animated={false} />
        </div>
      </MotionShell>,
    );

    const svgs = container.querySelectorAll('svg');
    expect(svgs).toHaveLength(2);
    for (const svg of svgs) {
      expect(svg.getAttribute('viewBox')).toBe('0 0 128 128');
      expect(svg.getAttribute('width')).toBe('128');
      expect(svg.getAttribute('height')).toBe('128');
      expect(svg.getAttribute('role')).toBe('img');
      expect(svg.querySelector('rect')).toBeNull();
      expect(svg.querySelector('pattern')).toBeNull();
      expect(svg.querySelector('title')).toBeNull();
    }

    const gradIds = Array.from(container.querySelectorAll('linearGradient')).map((el) =>
      el.getAttribute('id'),
    );
    expect(gradIds).toHaveLength(6);
    expect(new Set(gradIds).size).toBe(6);
    for (const id of gradIds) {
      expect(id).toMatch(/^hp-splash-(arch|bolt|fill)-[a-zA-Z0-9_-]+$/);
    }
  });
});
