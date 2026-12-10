import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

const REQUIRED_CLOUDINARY_ORIGIN = 'https://res.cloudinary.com';

const BACKEND_SECURITY_HEADERS_REL =
  'backend/src/main/java/vn/edu/hust/powerlink/security/SecurityHeaders.java';
const NGINX_SECURITY_HEADERS_REL = 'frontend/nginx.security-headers.conf';
const E2E_MOCK_SERVER_REL = 'e2e/src/mock-server.ts';

export function stripHashCommentsPreservingQuotes(source: string): string {
  let out = '';
  let quote: '"' | "'" | null = null;
  let escaped = false;

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i] ?? '';
    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }
    if (quote !== null) {
      out += ch;
      if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '#') {
      while (i < source.length && source[i] !== '\n') {
        i += 1;
      }
      if (i < source.length && source[i] === '\n') {
        out += '\n';
      }
      continue;
    }
    out += ch;
  }

  return out;
}

export function stripCLikeCommentsPreservingStrings(source: string): string {
  let out = '';
  let quote: '"' | "'" | '`' | null = null;
  let escaped = false;

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i] ?? '';
    const next = source[i + 1] ?? '';

    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }
    if (quote !== null) {
      out += ch;
      if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < source.length && source[i] !== '\n') {
        i += 1;
      }
      if (i < source.length && source[i] === '\n') {
        out += '\n';
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') {
          out += '\n';
        }
        i += 1;
      }
      i += 1;
      out += ' ';
      continue;
    }
    out += ch;
  }

  return out;
}

export function extractJavaCspHeader(source: string): string {
  const uncommented = stripCLikeCommentsPreservingStrings(source);
  const assignmentMatches = Array.from(
    uncommented.matchAll(/\bVALUE_CSP\s*=\s*((?:"(?:[^"\\]|\\.)*"(?:\s*\+\s*)?)+)\s*;/g),
  );
  if (assignmentMatches.length !== 1 || !assignmentMatches[0]?.[1]) {
    throw new Error(
      `Expected exactly 1 uncommented VALUE_CSP constant in ${BACKEND_SECURITY_HEADERS_REL}, found ${assignmentMatches.length}`,
    );
  }
  const literals: string[] = [];
  const literalRegex = /"((?:[^"\\]|\\.)*)"/g;
  for (const match of assignmentMatches[0][1].matchAll(literalRegex)) {
    literals.push((match[1] ?? '').replace(/\\"/g, '"'));
  }
  const combined = literals.join('');
  if (!combined) {
    throw new Error(`VALUE_CSP in ${BACKEND_SECURITY_HEADERS_REL} contained no string literals`);
  }
  return combined;
}

export function extractNginxCspHeader(source: string): string {
  const uncommented = stripHashCommentsPreservingQuotes(source);
  const matches = Array.from(
    uncommented.matchAll(/add_header\s+Content-Security-Policy\s+(?:"([^"]+)"|'([^']+)')/gi),
  );
  if (matches.length !== 1) {
    throw new Error(
      `Expected exactly 1 uncommented Content-Security-Policy header in ${NGINX_SECURITY_HEADERS_REL}, found ${matches.length}`,
    );
  }
  const value = matches[0]?.[1] ?? matches[0]?.[2];
  if (!value) {
    throw new Error(`Could not locate Content-Security-Policy header in ${NGINX_SECURITY_HEADERS_REL}`);
  }
  return value;
}

export function extractMockServerCspHeader(source: string): string {
  const uncommented = stripCLikeCommentsPreservingStrings(source);
  const matches = Array.from(
    uncommented.matchAll(
      /["']Content-Security-Policy["']\s*:\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/gi,
    ),
  );
  if (matches.length !== 1) {
    throw new Error(
      `Expected exactly 1 uncommented Content-Security-Policy header in ${E2E_MOCK_SERVER_REL}, found ${matches.length}`,
    );
  }
  const value = matches[0]?.[1] ?? matches[0]?.[2];
  if (!value) {
    throw new Error(`Could not locate Content-Security-Policy header in ${E2E_MOCK_SERVER_REL}`);
  }
  return value;
}

export function extractNormalizedImgSrcTokens(cspValue: string, sourceLabel: string): string[] {
  const directives = cspValue
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  const imgSrcDirectives = directives.filter((directive) => /^img-src(?:\s+|$)/i.test(directive));
  if (imgSrcDirectives.length !== 1) {
    throw new Error(
      `Expected exactly 1 img-src directive in ${sourceLabel}, found ${imgSrcDirectives.length}: ${cspValue}`,
    );
  }

  const rawTokens = imgSrcDirectives[0]!
    .replace(/^img-src\b/i, '')
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0);

  return Array.from(new Set(rawTokens)).sort();
}

export function assertCspImgSrcSync(
  entries: ReadonlyArray<{ readonly source: string; readonly tokens: readonly string[] }>,
): void {
  const missingCloudinary = entries
    .filter((entry) => !entry.tokens.includes(REQUIRED_CLOUDINARY_ORIGIN))
    .map((entry) => `${entry.source}: [${entry.tokens.join(', ')}]`);
  if (missingCloudinary.length > 0) {
    throw new Error(
      `img-src missing required ${REQUIRED_CLOUDINARY_ORIGIN} in:\n  - ${missingCloudinary.join('\n  - ')}`,
    );
  }

  const baseline = entries[0];
  if (!baseline) {
    throw new Error('At least one CSP entry is required');
  }
  const baselineKey = baseline.tokens.join(' ');
  const drifted = entries.filter((entry) => entry.tokens.join(' ') !== baselineKey);
  if (drifted.length > 0) {
    const summary = entries
      .map((entry) => `  - ${entry.source}: [${entry.tokens.join(', ')}]`)
      .join('\n');
    throw new Error(`CSP img-src drift detected across security layers:\n${summary}`);
  }
}

describe('3-way CSP img-src synchronization guard', () => {
  it('keeps identical normalized img-src tokens including https://res.cloudinary.com across backend Java, frontend Nginx, and e2e mock-server', () => {
    const javaSource = fs.readFileSync(path.join(REPO_ROOT, BACKEND_SECURITY_HEADERS_REL), 'utf8');
    const nginxSource = fs.readFileSync(path.join(REPO_ROOT, NGINX_SECURITY_HEADERS_REL), 'utf8');
    const mockSource = fs.readFileSync(path.join(REPO_ROOT, E2E_MOCK_SERVER_REL), 'utf8');

    const entries = [
      {
        source: BACKEND_SECURITY_HEADERS_REL,
        tokens: extractNormalizedImgSrcTokens(
          extractJavaCspHeader(javaSource),
          BACKEND_SECURITY_HEADERS_REL,
        ),
      },
      {
        source: NGINX_SECURITY_HEADERS_REL,
        tokens: extractNormalizedImgSrcTokens(
          extractNginxCspHeader(nginxSource),
          NGINX_SECURITY_HEADERS_REL,
        ),
      },
      {
        source: E2E_MOCK_SERVER_REL,
        tokens: extractNormalizedImgSrcTokens(
          extractMockServerCspHeader(mockSource),
          E2E_MOCK_SERVER_REL,
        ),
      },
    ];

    assertCspImgSrcSync(entries);

    expect(entries[0]?.tokens).toEqual([
      "'self'",
      'blob:',
      'data:',
      'https://res.cloudinary.com',
    ]);
  });

  it('ignores commented-out CSP lines in Nginx, Java, and TypeScript so a stale comment cannot mask active drift', () => {
    const nginxWithCommentedCloudinaryAboveDriftedActive = [
      '# add_header Content-Security-Policy "default-src \'self\'; img-src \'self\' data: blob: https://res.cloudinary.com;" always;',
      'add_header Content-Security-Policy "default-src \'self\'; img-src \'self\' data: blob:;" always;',
    ].join('\n');

    const nginxTokens = extractNormalizedImgSrcTokens(
      extractNginxCspHeader(nginxWithCommentedCloudinaryAboveDriftedActive),
      'nginx-test',
    );
    expect(nginxTokens).toEqual(["'self'", 'blob:', 'data:']);
    expect(() =>
      assertCspImgSrcSync([
        { source: 'backend', tokens: ["'self'", 'blob:', 'data:', 'https://res.cloudinary.com'] },
        { source: 'nginx-test', tokens: nginxTokens },
      ]),
    ).toThrow(/missing required https:\/\/res\.cloudinary\.com/);

    const javaWithCommentedCsp = [
      '// public static final String VALUE_CSP = "img-src \'self\' data: blob: https://res.cloudinary.com;";',
      '/* public static final String VALUE_CSP = "img-src \'self\' data: blob: https://res.cloudinary.com;"; */',
      'public static final String VALUE_CSP = "default-src \'self\'; " + "img-src \'self\' data: blob:;";',
    ].join('\n');
    const javaTokens = extractNormalizedImgSrcTokens(
      extractJavaCspHeader(javaWithCommentedCsp),
      'java-test',
    );
    expect(javaTokens).toEqual(["'self'", 'blob:', 'data:']);

    const mockWithCommentedCsp = [
      '// "Content-Security-Policy": "img-src \'self\' data: blob: https://res.cloudinary.com;",',
      '/* "Content-Security-Policy": "img-src \'self\' data: blob: https://res.cloudinary.com;", */',
      'const OWASP = { "Content-Security-Policy": "default-src \'self\'; img-src \'self\' data: blob:;" };',
    ].join('\n');
    const mockTokens = extractNormalizedImgSrcTokens(
      extractMockServerCspHeader(mockWithCommentedCsp),
      'mock-test',
    );
    expect(mockTokens).toEqual(["'self'", 'blob:', 'data:']);
  });

  it('fails loudly with a descriptive diff when any layer drifts or drops Cloudinary', () => {
    expect(() =>
      assertCspImgSrcSync([
        { source: 'backend', tokens: ["'self'", 'blob:', 'data:', 'https://res.cloudinary.com'] },
        { source: 'nginx', tokens: ["'self'", 'blob:', 'data:'] },
      ]),
    ).toThrow(/missing required https:\/\/res\.cloudinary\.com/);

    expect(() =>
      assertCspImgSrcSync([
        { source: 'backend', tokens: ["'self'", 'blob:', 'data:', 'https://res.cloudinary.com'] },
        {
          source: 'e2e',
          tokens: ["'self'", 'blob:', 'data:', 'https://cdn.example.com', 'https://res.cloudinary.com'],
        },
      ]),
    ).toThrow(/CSP img-src drift detected/);
  });
});
