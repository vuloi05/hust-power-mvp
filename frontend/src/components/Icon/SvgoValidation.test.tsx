import { cleanup, render } from '@testing-library/react';
import { optimize } from 'svgo';
import { afterEach, describe, expect, it } from 'vitest';
import tier1Config from '../../../svgo.config.mjs';
import tier2Config from '../../../svgo.tier2.config.mjs';
import { AiRobotSvg2D } from '../../features/ai-assistant/AiRobotSvg2D';
import { MotionShell } from '../Layout';
import { COMPLEX_SVG_NAMES, ComplexSvg } from './ComplexSvg';
import { GoogleBrandMark } from './GoogleBrandMark';
import { HustPowerLogo } from './HustPowerLogo';
import { ICON_NAMES, Icon } from './Icon';
import { StatusMarker, type LegendStatus } from './StatusMarker';

afterEach(() => {
  cleanup();
});

const LEGEND_STATUSES: readonly LegendStatus[] = [
  'outlet-available',
  'outlet-in-use',
  'no-outlet',
  'maintenance',
  'powerbank-ready',
];

describe('SVGO validation', () => {
  it(`optimizes all ${ICON_NAMES.length} Tier 1 icons cleanly while keeping viewBox and aria attributes`, () => {
    for (const name of ICON_NAMES) {
      const { container, unmount } = render(<Icon name={name} label={`Label ${name}`} />);
      const svg = container.querySelector('svg');
      expect(svg).not.toBeNull();

      const result = optimize(svg!.outerHTML, tier1Config);
      expect(result.data).toContain('viewBox="0 0 24 24"');
      expect(result.data).toContain('role="img"');
      expect(result.data).toContain(`aria-label="Label ${name}"`);
      expect(result.data).not.toContain('<title');
      unmount();
    }
  });

  it('validates StatusMarker SVGs with Tier 2 config so pattern IDs survive optimization', () => {
    for (const status of LEGEND_STATUSES) {
      const { container, unmount } = render(<StatusMarker status={status} />);
      const svg = container.querySelector('svg');
      expect(svg).not.toBeNull();

      const result = optimize(svg!.outerHTML, tier2Config);
      expect(result.data).toContain('viewBox="0 0 20 20"');
      if (status === 'outlet-in-use') {
        expect(result.data).toContain('<defs>');
        expect(result.data).toContain('id="pl-pattern-in-use-');
        expect(result.data).toContain('url(#pl-pattern-in-use-');
      }
      unmount();
    }
  });

  it('optimizes all 9 Tier 2 ComplexSvg schematics while preserving <defs>, IDs, and CSS tokens', () => {
    for (const name of COMPLEX_SVG_NAMES) {
      const { container, unmount } = render(<ComplexSvg name={name} label={`Schema ${name}`} />);
      const svg = container.querySelector('svg');
      expect(svg).not.toBeNull();

      const result = optimize(svg!.outerHTML, tier2Config);
      expect(result.data).toContain('<defs>');
      expect(result.data).toContain('pl-grad-');
      expect(result.data).not.toContain('<pattern');
      expect(result.data).toContain('pl-clip-');
      expect(result.data).toContain('var(--pl-');
      expect(result.data).toContain(`aria-label="Schema ${name}"`);
      expect(result.data).not.toContain('<title');
      unmount();
    }
  });

  it('optimizes Tier 2 HustPowerLogo cleanly while preserving <defs>, unique hp-* IDs, and CSS tokens', () => {
    const { container, unmount } = render(
      <HustPowerLogo size={72} label="Hust Power Emblem" animated />,
    );
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();

    const result = optimize(svg!.outerHTML, tier2Config);
    expect(result.data).toContain('viewBox="0 0 64 64"');
    expect(result.data).toContain('<defs>');
    expect(result.data).toContain('hp-arch-');
    expect(result.data).toContain('hp-bolt-');
    expect(result.data).toContain('hp-clip-');
    expect(result.data).toContain('var(--pl-brand-primary)');
    expect(result.data).toContain('aria-label="Hust Power Emblem"');
    expect(result.data).not.toContain('<title');
    unmount();
  });

  it('optimizes official 4-color GoogleBrandMark through Tier 2 config while preserving 4 CSS token fills', () => {
    const { container, unmount } = render(<GoogleBrandMark size={20} label="Google" />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();

    const result = optimize(svg!.outerHTML, tier2Config);
    expect(result.data).toContain('viewBox="0 0 24 24"');
    expect(result.data).toContain('role="img"');
    expect(result.data).toContain('aria-label="Google"');
    expect(result.data).not.toContain('<title');
    expect(result.data).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(result.data).toContain('var(--pl-brand-google-blue)');
    expect(result.data).toContain('var(--pl-brand-google-green)');
    expect(result.data).toContain('var(--pl-brand-google-yellow)');
    expect(result.data).toContain('var(--pl-brand-google-red)');
    expect(result.data.match(/<path\b/g)).toHaveLength(4);
    unmount();
  });

  it('optimizes Tier 2 AiRobotSvg2D cleanly and prevents <defs> ID collisions across simultaneous instances', () => {
    const { container, unmount } = render(
      <div>
        <AiRobotSvg2D size={56} isHovered={false} isStreaming={false} />
        <AiRobotSvg2D size={24} isHovered isStreaming reducedMotion />
      </div>,
    );

    const svgs = container.querySelectorAll('svg');
    expect(svgs).toHaveLength(2);

    const collectedIds = new Set<string>();
    for (const svg of svgs) {
      const result = optimize(svg.outerHTML, tier2Config);
      expect(result.data).toContain('viewBox="0 0 72 72"');
      expect(result.data).toContain('<defs>');
      expect(result.data).toContain('pl-robot-body-');
      expect(result.data).toContain('pl-robot-visor-');
      expect(result.data).toContain('var(--pl-ai-visor-start)');
      expect(result.data).toContain('var(--pl-ai-visor-end)');
      expect(result.data).toContain('var(--pl-');
      expect(result.data).toContain('aria-hidden="true"');
      expect(result.data).not.toContain('<title');
      expect(result.data).not.toMatch(/#[0-9a-fA-F]{3,8}/);

      const idMatches = result.data.matchAll(/\bid="(pl-robot-[^"]+)"/g);
      let countForSvg = 0;
      for (const match of idMatches) {
        const id = match[1];
        expect(id).toBeTruthy();
        expect(collectedIds.has(id!)).toBe(false);
        collectedIds.add(id!);
        countForSvg += 1;
      }
      expect(countForSvg).toBeGreaterThanOrEqual(4);
    }

    expect(svgs[0]?.querySelector('.energy-flow')?.classList.contains('pl-svg-energy-flow')).toBe(
      true,
    );
    expect(svgs[1]?.querySelector('.energy-flow')?.classList.contains('pl-svg-energy-flow')).toBe(
      false,
    );
    expect(svgs[0]?.querySelector('.technical-lines circle[cx="36"][cy="6.5"]')).not.toBeNull();
    expect(svgs[0]?.querySelector('.energy-flow circle[cx="36"][cy="6.5"]')).toBeNull();
    unmount();
  });

  it('optimizes Tier 2 HustPowerLogo splash variant cleanly and prevents <defs> ID collisions across simultaneous instances', () => {
    const { container, unmount } = render(
      <MotionShell>
        <div>
          <HustPowerLogo variant="splash" size={128} label="Hust Power Splash Emblem" animated />
          <HustPowerLogo variant="splash" size={128} label="Hust Power Splash Static" animated={false} />
        </div>
      </MotionShell>,
    );

    const svgs = container.querySelectorAll('svg');
    expect(svgs).toHaveLength(2);

    const collectedIds = new Set<string>();
    for (const svg of svgs) {
      const result = optimize(svg.outerHTML, tier2Config);
      expect(result.data).toContain('viewBox="0 0 128 128"');
      expect(result.data).toContain('<defs>');
      expect(result.data).toContain('hp-splash-arch-');
      expect(result.data).toContain('hp-splash-bolt-');
      expect(result.data).toContain('hp-splash-fill-');
      expect(result.data).toContain('var(--pl-');
      expect(result.data).not.toContain('<pattern');
      expect(result.data).not.toContain('<title');
      expect(result.data).not.toMatch(/#[0-9a-fA-F]{3,8}/);

      const idMatches = result.data.matchAll(/\bid="(hp-splash-[^"]+)"/g);
      let countForSvg = 0;
      for (const match of idMatches) {
        const id = match[1];
        expect(id).toBeTruthy();
        expect(collectedIds.has(id!)).toBe(false);
        collectedIds.add(id!);
        countForSvg += 1;
      }
      expect(countForSvg).toBeGreaterThanOrEqual(3);
    }

    unmount();
  });
});
