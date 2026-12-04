import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const tokensCss = fs.readFileSync(
  path.resolve(process.cwd(), 'src/styles/tokens.css'),
  'utf8',
);
const workspaceCss = fs.readFileSync(
  path.resolve(process.cwd(), 'src/styles/workspace.css'),
  'utf8',
);
const spatialStageCss = fs.readFileSync(
  path.resolve(process.cwd(), 'src/features/spatial/spatialStage.css'),
  'utf8',
);

describe('M6 Responsive CSS Layout Contracts', () => {
  it('uses --pl-bg-surface token and never references non-existent --pl-surface', () => {
    expect(workspaceCss).not.toMatch(/--pl-surface\b/);
    expect(spatialStageCss).not.toMatch(/--pl-surface\b/);
  });

  it('Finding #1: enforces minimalist single-row header controls, dropdowns, desktop compact tokens, and >=44px touch targets on mobile/coarse', () => {
    const normalizedCss = workspaceCss.replace(/\r\n/g, '\n');
    const normalizedTokens = tokensCss.replace(/\r\n/g, '\n');

    expect(normalizedTokens).toMatch(/@media \(pointer: fine\) and \(min-width: 768px\)\s*\{[^}]*--pl-control-h:\s*38px;[^}]*--pl-control-compact-h:\s*34px;/s);
    expect(normalizedCss).toMatch(/\.pl-ws-lang-trigger,\s*\.pl-ws-account-trigger\s*\{[^}]*min-height:\s*var\(--pl-control-h\);/s);
    expect(normalizedCss).toMatch(/\.pl-ws-theme-switch\s*\{[^}]*min-height:\s*var\(--pl-control-h\);/s);
    expect(normalizedCss).toMatch(/\.pl-ws-dropdown-item\s*\{[^}]*min-height:\s*var\(--pl-control-h\);/s);
    expect(normalizedCss).toMatch(/\.pl-auth-shell\s*\{[^}]*--pl-control-h:\s*var\(--pl-touch-min\);[^}]*--pl-control-compact-h:\s*var\(--pl-touch-min\);/s);
    expect(normalizedCss).toMatch(/@media \(pointer: coarse\),\s*\(max-width: 767px\)\s*\{[^}]*--pl-control-h:\s*var\(--pl-touch-min\);[^}]*--pl-control-compact-h:\s*var\(--pl-touch-min\);/s);
    expect(normalizedCss).toMatch(/@media \(pointer: fine\) and \(min-width: 1024px\)\s*\{\s*\.pl-ws-shell \.pl-ws-header-inner\s*\{\s*min-height:\s*48px;\s*max-height:\s*52px;\s*\}\s*\}/s);
    const fine768Idx = normalizedCss.indexOf('@media (pointer: fine) and (min-width: 768px)');
    const fine1024Idx = normalizedCss.indexOf('@media (pointer: fine) and (min-width: 1024px)');
    expect(fine768Idx).toBeGreaterThan(-1);
    expect(fine1024Idx).toBeGreaterThan(fine768Idx);
    expect(normalizedCss.slice(fine768Idx, fine1024Idx)).not.toContain('.pl-ws-header-inner');

    const tabletHeaderIdx = normalizedCss.indexOf('@media (min-width: 768px) and (max-width: 1023px)');
    expect(tabletHeaderIdx).toBeGreaterThan(-1);
    const tabletHeaderSection = normalizedCss.slice(
      tabletHeaderIdx,
      normalizedCss.indexOf('@media (min-width: 1024px) and (max-width: 1439px)'),
    );
    expect(tabletHeaderSection).toContain('flex-wrap: wrap;');
    expect(tabletHeaderSection).toContain('justify-content: flex-end;');
    expect(tabletHeaderSection).toContain('.pl-ws-hide-laptop');
    expect(tabletHeaderSection).toContain('.pl-ws-show-laptop');

    const narrowLaptopIdx = normalizedCss.indexOf('@media (min-width: 1024px) and (max-width: 1239px)');
    expect(narrowLaptopIdx).toBeGreaterThan(-1);
    const narrowLaptopSection = normalizedCss.slice(
      narrowLaptopIdx,
      normalizedCss.indexOf('@media (min-width: 1024px) and (max-width: 1199px)'),
    );
    expect(narrowLaptopSection).toContain('.pl-ws-header-utilities');
    expect(narrowLaptopSection).toContain('flex: 0 1 auto;');
    expect(narrowLaptopSection).toContain('min-width: 0;');
    expect(narrowLaptopSection).toContain('.pl-ws-account-name');
    expect(narrowLaptopSection).toContain('max-width: 88px;');

    const mobileFilterIdx = normalizedCss.indexOf(
      '@media (max-width: 767px) {\n  .pl-ws-filter-controls.is-mobile-collapsed',
    );
    expect(mobileFilterIdx).toBeGreaterThan(-1);
    const mobileFilterSection = normalizedCss.slice(mobileFilterIdx, mobileFilterIdx + 220);
    expect(mobileFilterSection).toContain('.pl-ws-filter-controls.is-mobile-collapsed');
    expect(mobileFilterSection).toContain('display: none;');
  });

  it('M6 Iter2: bounds .pl-ws-shift-control and select width on <768px mobile to prevent en/ja horizontal overflow', () => {
    const normalizedCss = workspaceCss.replace(/\r\n/g, '\n');
    const tabletMediaIdx = normalizedCss.indexOf('/* Tablet (>= 768px) */');
    expect(tabletMediaIdx).toBeGreaterThan(-1);
    const baseSection = normalizedCss.slice(0, tabletMediaIdx);

    expect(baseSection).toMatch(/\.pl-ws-shift-control\s*\{[^}]*width:\s*100%;[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s);
    expect(baseSection).toMatch(/\.pl-ws-shift-control \.pl-ws-select\s*\{[^}]*width:\s*100%;[^}]*max-width:\s*100%;[^}]*min-width:\s*0;[^}]*text-overflow:\s*ellipsis;/s);
    expect(baseSection).toMatch(/\.pl-ws-filter-field \.pl-ws-select\s*\{[^}]*max-width:\s*100%;[^}]*text-overflow:\s*ellipsis;/s);

    const tabletSection = normalizedCss.slice(
      tabletMediaIdx,
      normalizedCss.indexOf('@media (min-width: 768px) and (max-width: 1439px)'),
    );
    expect(tabletSection).toContain('.pl-ws-shift-control .pl-ws-select');
    expect(tabletSection).toContain('max-width: min(320px, 100%);');
  });

  it('Finding #2: keeps mobile PinnedActiveBar solid opaque and left-aligned without post-media cascade override', () => {
    const baseCopyIdx = workspaceCss.indexOf('.pl-ws-pinned-copy {');
    const mobilePinnedMediaIdx = workspaceCss.indexOf('@media (max-width: 767px) {\n  .pl-ws-pinned-bar');
    const normalizedCss = workspaceCss.replace(/\r\n/g, '\n');
    const normBaseCopyIdx = normalizedCss.indexOf('.pl-ws-pinned-copy {');
    const normMobileMediaIdx = normalizedCss.indexOf('@media (max-width: 767px) {\n  .pl-ws-pinned-bar');

    expect(baseCopyIdx).toBeGreaterThan(-1);
    expect(normMobileMediaIdx).toBeGreaterThan(normBaseCopyIdx);
    void mobilePinnedMediaIdx;

    const afterMobilePinnedIdx = normalizedCss.indexOf('/* Mobile Thumb-Zone Bottom Nav');
    const mobilePinnedSection = normalizedCss.slice(normMobileMediaIdx, afterMobilePinnedIdx);
    expect(mobilePinnedSection).toContain('background-color: var(--pl-bg-surface);');
    expect(mobilePinnedSection).toContain('opacity: 1;');
    expect(mobilePinnedSection).toContain('align-items: flex-start;');
    expect(mobilePinnedSection).toContain('text-align: left;');
    expect(mobilePinnedSection).toContain('text-overflow: ellipsis;');

    const afterSection = normalizedCss.slice(afterMobilePinnedIdx);
    expect(afterSection).not.toMatch(/\.pl-ws-pinned-copy\s*\{[^}]*flex-direction:\s*column/);
  });

  it('Finding #3: keeps DeskInspectorDrawer in-flow sticky at 1024-1439px and limits fixed overlay + backdrop to < 1024px', () => {
    const normalizedCss = workspaceCss.replace(/\r\n/g, '\n');

    expect(normalizedCss).toContain('@media (min-width: 768px) and (max-width: 1023px) {\n  .pl-ws-inspector-card');
    expect(normalizedCss).not.toContain('@media (min-width: 768px) and (max-width: 1439px) {\n  .pl-ws-inspector-card');
    expect(normalizedCss).toContain('@media (min-width: 1024px) {\n  .pl-ws-inspector-backdrop {\n    display: none;');
    expect(normalizedCss).toContain('.pl-ws-outlet-grid.has-desk-selected .pl-ws-inspector-card {\n    position: sticky;');
    expect(normalizedCss).toContain('grid-template-columns: 224px minmax(0, 1fr) 304px;');
    expect(normalizedCss).toContain('grid-template-columns: 248px minmax(0, 1fr) 336px;');
  });

  it('Finding #5: enforces compact control sizing on desktop and >=44px touch targets on coarse/mobile for .pl-spatial-building-chip', () => {
    const chipIdx = spatialStageCss.indexOf('.pl-spatial-building-chip {');
    expect(chipIdx).toBeGreaterThan(-1);
    const chipRule = spatialStageCss.slice(chipIdx, spatialStageCss.indexOf('}', chipIdx));
    expect(chipRule).toContain('min-width: var(--pl-control-h);');
    expect(chipRule).toContain('min-height: var(--pl-control-compact-h);');
    expect(spatialStageCss).toMatch(/@media \(pointer: coarse\),\s*\(max-width: 767px\)\s*\{[^}]*\.pl-spatial-building-chip[^}]*min-height:\s*var\(--pl-touch-min\);/s);
  });

  it('M6 Iter2: keeps 2D blueprint grid stacked below 1120px and when drawer is open at 1120-1279px so desk tiles never overlap', () => {
    const normalizedSpatial = spatialStageCss.replace(/\r\n/g, '\n');

    expect(normalizedSpatial).not.toMatch(
      /@media \(min-width: 768px\)\s*\{\s*\.pl-spatial-room-blueprint-grid/,
    );
    expect(normalizedSpatial).toContain('@media (min-width: 1120px) {\n  .pl-spatial-room-blueprint-grid');
    expect(normalizedSpatial).toContain('@media (min-width: 1120px) and (max-width: 1279px)');
    expect(normalizedSpatial).toContain(
      '.pl-ws-outlet-grid.has-desk-selected .pl-spatial-room-blueprint-grid',
    );
    expect(normalizedSpatial).toMatch(
      /\.pl-spatial-room-center-col\s*\{[^}]*min-width:\s*0;[^}]*overflow-x:\s*auto;/s,
    );
    expect(normalizedSpatial).toContain(
      'grid-template-columns: repeat(var(--pl-room-cols, 3), minmax(var(--pl-touch-min), 1fr));',
    );
  });

  it('Iter2: hides HealthBadge long labels on <768px mobile header utilities and keeps compact >=44px retry button', () => {
    const normalizedCss = workspaceCss.replace(/\r\n/g, '\n');
    const mobileStart = normalizedCss.indexOf('@media (max-width: 767px) {\n  .pl-ws-filter-controls.is-mobile-collapsed');
    expect(mobileStart).toBeGreaterThan(-1);
    const mobileEnd = normalizedCss.indexOf('@media (min-width: 768px) and (max-width: 1023px)', mobileStart);
    expect(mobileEnd).toBeGreaterThan(mobileStart);
    const mobileSection = normalizedCss.slice(mobileStart, mobileEnd);

    expect(mobileSection).toContain('.pl-ws-header-utilities .pl-ws-hide-laptop {\n    display: none;');
    expect(mobileSection).toContain('.pl-ws-header-utilities .pl-ws-show-laptop {\n    display: inline;');
    expect(mobileSection).toContain('.pl-ws-header-utilities .pl-ws-health-down-group');
    expect(mobileSection).toContain('min-height: var(--pl-touch-min);');
    expect(mobileSection).toContain('min-width: var(--pl-touch-min);');
  });

  it('M3 Symmetry: keeps .pl-btn text-decoration: none and hides mobile-only controls at >= 768px', () => {
    const globalCss = fs
      .readFileSync(path.resolve(process.cwd(), 'src/styles/global.css'), 'utf8')
      .replace(/\r\n/g, '\n');
    const normalizedWorkspace = workspaceCss.replace(/\r\n/g, '\n');
    const normalizedSpatial = spatialStageCss.replace(/\r\n/g, '\n');

    expect(globalCss).toMatch(/\.pl-btn\s*\{[^}]*text-decoration:\s*none;/s);

    const tabletStart = normalizedWorkspace.indexOf('@media (min-width: 768px) {');
    const tabletEnd = normalizedWorkspace.indexOf('@media (min-width: 768px) and (max-width: 1439px)');
    expect(tabletStart).toBeGreaterThan(-1);
    expect(tabletEnd).toBeGreaterThan(tabletStart);
    const tabletBlock = normalizedWorkspace.slice(tabletStart, tabletEnd);
    expect(tabletBlock).toMatch(/\.pl-ws-mobile-controls\s*\{\s*display:\s*none;\s*\}/s);

    const spatialTabletStart = normalizedSpatial.indexOf('@media (min-width: 768px) {\n  .pl-spatial-collapse-btn');
    expect(spatialTabletStart).toBeGreaterThan(-1);
    const spatialTabletSlice = normalizedSpatial.slice(spatialTabletStart, spatialTabletStart + 120);
    expect(spatialTabletSlice).toContain('display: none;');
  });

  it('M3b Responsive Buttons: enforces single-line .pl-btn, flex-nowrap search form, and <768px icon-only rules', () => {
    const globalCss = fs
      .readFileSync(path.resolve(process.cwd(), 'src/styles/global.css'), 'utf8')
      .replace(/\r\n/g, '\n');
    const normalizedWorkspace = workspaceCss.replace(/\r\n/g, '\n');
    const normalizedSpatial = spatialStageCss.replace(/\r\n/g, '\n');

    expect(globalCss).toMatch(/\.pl-btn\s*\{[^}]*white-space:\s*nowrap;[^}]*text-decoration:\s*none;/s);
    expect(globalCss).toMatch(/\.pl-btn-label-desktop\s*\{\s*display:\s*none;\s*\}/s);
    expect(globalCss).toMatch(
      /@media \(min-width: 768px\)\s*\{\s*\.pl-btn-label-desktop\s*\{\s*display:\s*inline;\s*\}\s*\}/s,
    );
    expect(globalCss).toMatch(
      /@media \(max-width: 767px\)\s*\{\s*\.pl-btn\.pl-btn-icon-mobile\s*\{[^}]*width:\s*var\(--pl-touch-min\);[^}]*min-width:\s*var\(--pl-touch-min\);[^}]*min-height:\s*var\(--pl-touch-min\);/s,
    );
    expect(globalCss).toMatch(/\.pl-btn\.pl-ai-suggestion-btn\s*\{[^}]*white-space:\s*normal;[^}]*height:\s*auto;/s);

    expect(normalizedWorkspace).toMatch(
      /\.pl-ws-search-form\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*nowrap;[^}]*align-items:\s*stretch;/s,
    );
    expect(normalizedWorkspace).toContain(
      '.pl-ws-search-form .pl-btn:not(.pl-btn-icon-mobile)',
    );
    expect(normalizedWorkspace).toContain(
      '.pl-ws-pinned-actions .pl-ws-compact-btn:not(.pl-btn-icon-mobile)',
    );
    const brandSplashCss = fs
      .readFileSync(
        path.resolve(process.cwd(), 'src/components/BrandSplash/brandIntroSplash.css'),
        'utf8',
      )
      .replace(/\r\n/g, '\n');
    expect(brandSplashCss).toContain('--pl-splash-exit-ms: 320ms;');
    expect(brandSplashCss).toContain('var(--pl-splash-exit-ms)');
    expect(normalizedWorkspace).toMatch(/\.pl-ws-extend-actions\s*\{[^}]*grid-template-columns:\s*1fr;/s);
    expect(normalizedWorkspace).toMatch(
      /@media \(min-width: 480px\)\s*\{\s*\.pl-ws-extend-actions\s*\{\s*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/s,
    );
    expect(normalizedWorkspace).toMatch(
      /\.pl-ws-staff-btn-pair\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(175px,\s*1fr\)\);/s,
    );
    expect(normalizedWorkspace).toMatch(/\.pl-admin-subnav-link\s*\{[^}]*white-space:\s*nowrap;/s);

    expect(normalizedSpatial).toMatch(/\.pl-spatial-crumb-btn\s*\{[^}]*white-space:\s*nowrap;/s);
    expect(normalizedSpatial).toMatch(/\.pl-spatial-seg-btn\s*\{[^}]*white-space:\s*nowrap;/s);
    expect(normalizedSpatial).toMatch(/\.pl-spatial-collapse-btn\s*\{[^}]*white-space:\s*nowrap;/s);
    expect(normalizedSpatial).toMatch(/\.pl-spatial-floor-btn\s*\{[^}]*white-space:\s*nowrap;/s);
    expect(normalizedSpatial).toMatch(/\.pl-spatial-room-btn\s*\{[^}]*white-space:\s*nowrap;/s);
  });

  it('Residual #3: reserves footer clearance for fixed AI trigger on >=768px and mobile nav on <768px', () => {
    const normalizedCss = workspaceCss.replace(/\r\n/g, '\n');

    expect(normalizedCss).toMatch(
      /@media \(max-width: 767px\)\s*\{[^}]*\.pl-ws-main:has\(\.pl-ws-pinned-bar\)[^}]*\}\s*\.pl-ws-shell \.pl-footer\s*\{[^}]*padding-bottom:\s*calc\(66px \+ env\(safe-area-inset-bottom, 0px\)\);/s,
    );

    const tabletStart = normalizedCss.indexOf('@media (min-width: 768px) {');
    const tabletEnd = normalizedCss.indexOf('@media (min-width: 768px) and (max-width: 1439px)');
    expect(tabletStart).toBeGreaterThan(-1);
    expect(tabletEnd).toBeGreaterThan(tabletStart);
    const tabletBlock = normalizedCss.slice(tabletStart, tabletEnd);
    expect(tabletBlock).toMatch(
      /\.pl-ws-shell \.pl-footer\s*\{[^}]*padding-inline-end:\s*calc\(var\(--pl-space-5\) \+ 64px \+ var\(--pl-space-3\)\);/s,
    );
  });
});
