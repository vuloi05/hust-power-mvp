import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = path.resolve(process.cwd(), 'src');

interface SourceFile {
  readonly relPath: string;
  readonly ext: '.css' | '.ts' | '.tsx';
  readonly raw: string;
  readonly stripped: string;
}

function collectSourceFiles(dir: string): readonly SourceFile[] {
  const results: SourceFile[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath));
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }
    const relPath = path.relative(SRC_ROOT, fullPath).replace(/\\/g, '/');
    if (relPath.includes('.test.')) {
      continue;
    }
    if (entry.name.endsWith('.css')) {
      const raw = fs.readFileSync(fullPath, 'utf8');
      results.push({ relPath, ext: '.css', raw, stripped: stripCssComments(raw) });
    } else if (entry.name.endsWith('.tsx')) {
      const raw = fs.readFileSync(fullPath, 'utf8');
      results.push({ relPath, ext: '.tsx', raw, stripped: stripTsComments(raw) });
    } else if (entry.name.endsWith('.ts')) {
      const raw = fs.readFileSync(fullPath, 'utf8');
      results.push({ relPath, ext: '.ts', raw, stripped: stripTsComments(raw) });
    }
  }
  return results;
}

function stripCssComments(input: string): string {
  return input.replace(/\/\*[\s\S]*?\*\//g, '');
}

function stripTsComments(input: string): string {
  // Strip JSX comments, block comments, and full/trailing line comments while keeping http(s):// URLs intact.
  return input
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

interface CssBlock {
  readonly selector: string;
  readonly body: string;
}

function extractCssBlocks(css: string): readonly CssBlock[] {
  const blocks: CssBlock[] = [];
  const blockRegex = /([^{}@]+)\{([^{}]*)\}/g;
  for (const match of css.matchAll(blockRegex)) {
    const selector = match[1]?.trim() ?? '';
    const body = match[2] ?? '';
    if (selector && body) {
      blocks.push({ selector, body });
    }
  }
  return blocks;
}

function extractCssDeclarations(body: string): string[] {
  const declarations: string[] = [];
  let start = 0;
  let quote: '"' | "'" | null = null;
  let parenDepth = 0;
  let escaped = false;

  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i] ?? '';
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && quote !== null) {
      escaped = true;
      continue;
    }
    if (quote !== null) {
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') {
      parenDepth += 1;
      continue;
    }
    if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      continue;
    }
    if (ch === ';' && parenDepth === 0) {
      const slice = body.slice(start, i).trim();
      if (slice) {
        declarations.push(slice);
      }
      start = i + 1;
    }
  }

  const tail = body.slice(start).trim();
  if (tail) {
    declarations.push(tail);
  }
  return declarations;
}

function stripParenContents(input: string): string {
  let out = '';
  let depth = 0;
  for (const ch of input) {
    if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
    } else if (depth === 0) {
      out += ch;
    }
  }
  return out;
}

function hasPixelTilingSize(declarations: readonly string[], decl?: string): boolean {
  for (const item of declarations) {
    const sizeMatch = item.match(/^background-size\s*:\s*([\s\S]+)$/i);
    if (sizeMatch && /\b\d+(?:\.\d+)?px\b/i.test(sizeMatch[1] ?? '')) {
      return true;
    }
  }
  if (decl) {
    const outsideParens = stripParenContents(decl);
    if (/\/\s*[\s\S]*\b\d+(?:\.\d+)?px\b/i.test(outsideParens)) {
      return true;
    }
  }
  return false;
}

const ORTHOGONAL_AXIS_REGEX = /\b(to\s+(right|left|top|bottom)|0deg|90deg|180deg|270deg)\b/gi;
const RADIAL_DOT_REGEX =
  /radial-gradient\s*\([^)]*\b(?:0?\.\d+|[1-6](?:\.\d+)?)\s*px\s*(?:,|\s)[^)]*\btransparent\b/i;
const SVG_DATA_URI_PATTERN_REGEXES: readonly RegExp[] = [
  /"data:image\/svg\+xml(?:[^"\\]|\\.)*(?:<|%3C)pattern\b/i,
  /'data:image\/svg\+xml(?:[^'\\]|\\.)*(?:<|%3C)pattern\b/i,
  /`data:image\/svg\+xml(?:[^`\\]|\\.)*(?:<|%3C)pattern\b/i,
  /url\(\s*data:image\/svg\+xml[^)]*(?:<|%3C)pattern\b/i,
];
const SVG_DATA_URI_BASE64_REGEX = /data:image\/svg\+xml[^"'`)\s]*;base64,([A-Za-z0-9+/=]+)/gi;
const SVG_PATTERN_TAG_REGEX =
  /<pattern\b(?:(?:[^>"']|"[^"]*"|'[^']*')*\/>|[\s\S]*?<\/pattern>)/gi;

function hasSvgDataUriPattern(input: string): boolean {
  if (SVG_DATA_URI_PATTERN_REGEXES.some((regex) => regex.test(input))) {
    return true;
  }
  for (const match of input.matchAll(SVG_DATA_URI_BASE64_REGEX)) {
    const encoded = match[1];
    if (!encoded) {
      continue;
    }
    try {
      const decoded = Buffer.from(encoded, 'base64').toString('utf8');
      if (/<pattern\b/i.test(decoded)) {
        return true;
      }
    } catch {
      // Ignore malformed base64 payloads; tiling is still checked by Rule B.
    }
  }
  return false;
}

function scanRuleAViolations(files: readonly SourceFile[]): string[] {
  const violations: string[] = [];
  for (const file of files) {
    if (/repeating-radial-gradient\s*\(/i.test(file.stripped)) {
      violations.push(`RuleA:repeating-radial-gradient(${file.relPath})`);
    }
    if (/repeating-conic-gradient\s*\(/i.test(file.stripped)) {
      violations.push(`RuleA:repeating-conic-gradient(${file.relPath})`);
    }
    if (file.ext !== '.css' && /repeating-linear-gradient\s*\(/i.test(file.stripped)) {
      violations.push(`RuleA:script-repeating-linear(${file.relPath})`);
    }
    if (file.ext === '.css') {
      for (const block of extractCssBlocks(file.stripped)) {
        if (!/repeating-linear-gradient\s*\(/i.test(block.body)) {
          continue;
        }
        const isAllowedHatch =
          file.relPath === 'features/spatial/spatialStage.css' &&
          block.selector.includes('.pl-desk-tile--in-use') &&
          /repeating-linear-gradient\(\s*45deg\b/i.test(block.body);
        if (!isAllowedHatch) {
          violations.push(`RuleA:css-repeating-linear(${file.relPath}:${block.selector})`);
        }
      }
    }
  }
  return violations;
}

function scanRuleBViolations(files: readonly SourceFile[]): string[] {
  const violations: string[] = [];
  for (const file of files) {
    if (file.ext === '.css') {
      for (const block of extractCssBlocks(file.stripped)) {
        const declarations = extractCssDeclarations(block.body);
        const bgDeclarations = declarations.filter((item) =>
          /^(?:background(?:-image)?|--[a-z0-9_-]+)\s*:/i.test(item),
        );
        for (const decl of bgDeclarations) {
          const linearCount = (decl.match(/linear-gradient\s*\(/gi) ?? []).length;
          const axisMatches = decl.match(ORTHOGONAL_AXIS_REGEX) ?? [];
          if (linearCount >= 2 && axisMatches.length >= 2) {
            violations.push(`RuleB:dual-axis-linear(${file.relPath}:${block.selector})`);
          }
          if (linearCount >= 1 && hasPixelTilingSize(declarations, decl)) {
            violations.push(`RuleB:pixel-tiled-linear(${file.relPath}:${block.selector})`);
          }
          if (
            /radial-gradient\s*\(/i.test(decl) &&
            (RADIAL_DOT_REGEX.test(decl) || hasPixelTilingSize(declarations, decl))
          ) {
            violations.push(`RuleB:radial-dot(${file.relPath}:${block.selector})`);
          }
          if (/conic-gradient\s*\(/i.test(decl) && hasPixelTilingSize(declarations, decl)) {
            violations.push(`RuleB:conic-checkerboard(${file.relPath}:${block.selector})`);
          }
          if (/data:image\/svg\+xml/i.test(decl) && hasPixelTilingSize(declarations, decl)) {
            violations.push(`RuleB:svg-data-uri-tile(${file.relPath}:${block.selector})`);
          }
        }
      }
      continue;
    }

    if (/conic-gradient\s*\(/i.test(file.stripped)) {
      violations.push(`RuleB:script-conic-gradient(${file.relPath})`);
    }
    if (RADIAL_DOT_REGEX.test(file.stripped)) {
      violations.push(`RuleB:script-radial-dot(${file.relPath})`);
    }
    const inlineSnippets =
      file.stripped.match(/(?:style\s*=\s*\{\{[\s\S]*?\}\}|background(?:Image)?\s*[:=]\s*[^\n}]+)/gi) ??
      [];
    for (const snippet of inlineSnippets) {
      const linearCount = (snippet.match(/linear-gradient\s*\(/gi) ?? []).length;
      const axisMatches = snippet.match(ORTHOGONAL_AXIS_REGEX) ?? [];
      if (linearCount >= 2 && axisMatches.length >= 2) {
        violations.push(`RuleB:script-dual-axis-linear(${file.relPath})`);
      }
      const hasJsBgSize = /backgroundSize\s*:\s*['"`][^'"`]*\b\d+(?:\.\d+)?px\b/i.test(snippet);
      const hasShorthandPx = /\/\s*[^'"`]*\b\d+(?:\.\d+)?px\b/i.test(stripParenContents(snippet));
      if (linearCount >= 1 && (hasJsBgSize || hasShorthandPx)) {
        violations.push(`RuleB:script-pixel-tiled-linear(${file.relPath})`);
      }
      if (/radial-gradient\s*\(/i.test(snippet) && (hasJsBgSize || hasShorthandPx)) {
        violations.push(`RuleB:script-pixel-tiled-radial(${file.relPath})`);
      }
      if (/data:image\/svg\+xml/i.test(snippet) && (hasJsBgSize || hasShorthandPx)) {
        violations.push(`RuleB:script-svg-data-uri-tile(${file.relPath})`);
      }
    }
  }
  return violations;
}

function scanRuleCViolations(files: readonly SourceFile[]): string[] {
  const violations: string[] = [];
  for (const file of files) {
    if (hasSvgDataUriPattern(file.stripped)) {
      violations.push(`RuleC:svg-data-uri-pattern(${file.relPath})`);
    }
    if (file.ext === '.css') {
      continue;
    }
    const patternMatches = file.stripped.match(SVG_PATTERN_TAG_REGEX) ?? [];
    if (file.relPath !== 'components/Icon/StatusMarker.tsx') {
      if (patternMatches.length > 0) {
        violations.push(`RuleC:svg-pattern(${file.relPath})`);
      }
      continue;
    }
    if (patternMatches.length !== 1) {
      violations.push(`RuleC:status-marker-pattern-count(${patternMatches.length})`);
      continue;
    }
    const patternMarkup = patternMatches[0] ?? '';
    if (
      !patternMarkup.includes('patternTransform="rotate(45)"') ||
      !patternMarkup.includes('<line') ||
      patternMarkup.includes('<path')
    ) {
      violations.push('RuleC:status-marker-hatch-invalid');
    }
  }
  return violations;
}

function scanRuleDViolations(files: readonly SourceFile[]): string[] {
  const violations: string[] = [];
  for (const file of files) {
    if (
      file.ext !== '.css' &&
      /\b(gridHelper|GridHelper|polarGridHelper|PolarGridHelper)\b/.test(file.stripped)
    ) {
      violations.push(`RuleD:three-gridHelper(${file.relPath})`);
    }
  }
  return violations;
}

export function findAntiCaroViolations(files: readonly SourceFile[]): readonly string[] {
  return [
    ...scanRuleAViolations(files),
    ...scanRuleBViolations(files),
    ...scanRuleCViolations(files),
    ...scanRuleDViolations(files),
  ];
}

describe('Anti-Caro & Anti-Grid Background Guard', () => {
  const sourceFiles = collectSourceFiles(SRC_ROOT);
  const cssFiles = sourceFiles.filter((file) => file.ext === '.css');
  const scriptFiles = sourceFiles.filter((file) => file.ext === '.ts' || file.ext === '.tsx');

  it('Rule A: bans repeating-*-gradient grids/checkerboards/dot-grids except 45deg color-blind hatch on .pl-desk-tile--in-use', () => {
    expect(scanRuleAViolations(sourceFiles)).toEqual([]);
  });

  it('Rule B: bans dual-axis orthogonal linear-gradient grids, tiled radial dot-grids, and conic checkerboards across CSS and TSX', () => {
    expect(scanRuleBViolations(sourceFiles)).toEqual([]);
  });

  it('Rule C: bans SVG <pattern> (and CSS SVG data-URI <pattern>) outside StatusMarker.tsx and enforces 45-degree hatch in StatusMarker.tsx', () => {
    expect(scanRuleCViolations(sourceFiles)).toEqual([]);
  });

  it('Rule D: bans Three.js gridHelper and PolarGridHelper outside comments', () => {
    expect(scanRuleDViolations(sourceFiles)).toEqual([]);
  });

  it('Rule E: preserves legitimate non-caro domain patterns and CSS display: grid', () => {
    const statusMarker = scriptFiles.find((f) => f.relPath === 'components/Icon/StatusMarker.tsx');
    const spatialStage = cssFiles.find((f) => f.relPath === 'features/spatial/spatialStage.css');
    const spatialTextures = scriptFiles.find((f) => f.relPath === 'features/spatial/spatialTextures.ts');
    const adminAi = cssFiles.find((f) => f.relPath === 'features/admin/adminAi.css');

    expect(statusMarker?.stripped).toContain('patternTransform="rotate(45)"');
    expect(spatialStage?.stripped).toContain('.pl-desk-tile--in-use');
    expect(spatialStage?.stripped).toContain('repeating-linear-gradient(');
    expect(spatialTextures?.stripped).toContain('glassCurtainFacadeTex');
    expect(adminAi?.stripped).toContain('.pl-admin-ai-chart-grid');
    expect(cssFiles.some((f) => /display\s*:\s*grid\b/i.test(f.stripped))).toBe(true);
  });

  it('Rule F (self-test): catches all adversarial bypass patterns (including Iteration 3 gaps) + standard caro patterns while allowing valid patterns', () => {
    const makeFile = (relPath: string, ext: '.css' | '.ts' | '.tsx', raw: string): SourceFile => ({
      relPath,
      ext,
      raw,
      stripped: ext === '.css' ? stripCssComments(raw) : stripTsComments(raw),
    });

    const adversarialCases: ReadonlyArray<readonly [string, SourceFile]> = [
      [
        'bypass_no_trailing_semicolon',
        makeFile(
          'bad1.css',
          '.css',
          '.x { background-size: 24px 24px; background-image: linear-gradient(90deg, #000 1px, transparent 1px), linear-gradient(0deg, #000 1px, transparent 1px) }',
        ),
      ],
      [
        'bypass_single_value_bg_size_linear',
        makeFile(
          'bad2.css',
          '.css',
          '.x { background-image: linear-gradient(90deg, #000 1px, transparent 1px); background-size: 24px; }',
        ),
      ],
      [
        'bypass_bg_shorthand_slash_size',
        makeFile(
          'bad3.css',
          '.css',
          '.x { background: linear-gradient(45deg, #ccc 25%, transparent 25%) 0 0 / 16px 16px; }',
        ),
      ],
      [
        'bypass_radial_1_5px_single_bg_size',
        makeFile(
          'bad4.css',
          '.css',
          '.x { background-image: radial-gradient(circle, rgba(0, 0, 0, 0.2) 1.5px, transparent 1.5px); background-size: 16px; }',
        ),
      ],
      [
        'bypass_conic_single_bg_size',
        makeFile(
          'bad5.css',
          '.css',
          '.x { background-image: conic-gradient(#000 90deg, #fff 90deg 180deg, #000 180deg 270deg, #fff 270deg); background-size: 20px; }',
        ),
      ],
      [
        'bypass_tsx_inline_dual_linear',
        makeFile(
          'Bad6.tsx',
          '.tsx',
          'export const X = () => <div style={{ backgroundImage: "linear-gradient(90deg, #000 1px, transparent 1px), linear-gradient(0deg, #000 1px, transparent 1px)" }} />;',
        ),
      ],
      [
        'bypass_css_svg_data_uri_pattern',
        makeFile(
          'bad7.css',
          '.css',
          '.x { background-image: url("data:image/svg+xml,<svg><pattern id=\\"g\\" width=\\"8\\" height=\\"8\\"></pattern></svg>"); }',
        ),
      ],
      [
        'bypass_css_svg_data_uri_with_spaces',
        makeFile(
          'bad8.css',
          '.css',
          '.x { background-image: url("data:image/svg+xml,<svg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 8 8\'><pattern id=\'g\' width=\'8\' height=\'8\'><path d=\'M8 0H0v8\'/></pattern></svg>"); }',
        ),
      ],
      [
        'bypass_css_custom_prop_gradient',
        makeFile(
          'bad9.css',
          '.css',
          '.x { --bg: linear-gradient(90deg, #000 1px, transparent 1px), linear-gradient(0deg, #000 1px, transparent 1px); background-image: var(--bg); background-size: 24px 24px; }',
        ),
      ],
      [
        'bypass_css_svg_data_uri_tile_no_pattern_inline',
        makeFile(
          'bad10.css',
          '.css',
          '.x { background-image: url("data:image/svg+xml,<svg viewBox=\'0 0 24 24\'><path d=\'M24 0H0v24\'/></svg>"); background-size: 24px 24px; }',
        ),
      ],
      [
        'bypass_css_svg_data_uri_tile_no_pattern_base64',
        makeFile(
          'bad11.css',
          '.css',
          '.x { background: url("data:image/svg+xml;base64,PHN2ZyB2aWV3Qm94PScwIDAgMjQgMjQnPjxwYXRoIGQ9J00yNCAwSDB2MjQnLz48L3N2Zz4=") 0 0 / 24px 24px; }',
        ),
      ],
      [
        'bypass_tsx_self_closing_svg_pattern',
        makeFile(
          'Bad12.tsx',
          '.tsx',
          'export const P = () => <svg><pattern id="g" width="10" height="10" /></svg>;',
        ),
      ],
      [
        'prompt_repeating_linear_90deg',
        makeFile(
          'p1.css',
          '.css',
          '.x { background: repeating-linear-gradient(90deg, #000 0 1px, transparent 1px 24px); }',
        ),
      ],
      [
        'prompt_repeating_conic',
        makeFile(
          'p2.css',
          '.css',
          '.x { background: repeating-conic-gradient(#000 0 25%, #fff 0 50%); }',
        ),
      ],
      [
        'prompt_three_gridHelper',
        makeFile('P3.tsx', '.tsx', 'export const G = () => <gridHelper args={[20, 20]} />;'),
      ],
    ];

    for (const [label, file] of adversarialCases) {
      expect(findAntiCaroViolations([file]).length, `Expected ${label} to be caught`).toBeGreaterThan(
        0,
      );
    }

    const legitimateCases: readonly SourceFile[] = [
      makeFile(
        'features/spatial/spatialStage.css',
        '.css',
        '.pl-desk-tile--in-use { background: repeating-linear-gradient(45deg, var(--pl-bg-surface), var(--pl-bg-surface) 4px, var(--pl-bg-subtle) 4px, var(--pl-bg-subtle) 8px); }',
      ),
      makeFile(
        'components/BrandSplash/brandIntroSplash.css',
        '.css',
        '.pl-splash-aura { background: radial-gradient(ellipse 68% 54% at 50% 38%, rgba(166, 25, 46, 0.13) 0%, transparent 68%); } .pl-splash-sweep { background: linear-gradient(90deg, transparent 0%, var(--pl-brand-primary) 50%, transparent 100%); }',
      ),
      makeFile(
        'components/Icon/StatusMarker.tsx',
        '.tsx',
        '<pattern id="p" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" /></pattern>',
      ),
    ];

    expect(findAntiCaroViolations(legitimateCases)).toEqual([]);
  });
});
