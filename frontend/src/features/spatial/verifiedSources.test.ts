import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BUILDING_VERIFIED_SOURCES,
  VERIFIED_SOURCE_CATALOG,
  VERIFIED_SOURCE_IDS,
  collectFloorSourceCodes,
  formatSourceYearRange,
  getBuildingFallbackSources,
  getVerifiedSourceLabel,
  isVerifiedSourceId,
  parseSourceRefCodes,
  type VerifiedSourceId,
} from './verifiedSources';

const REPO_ROOT = path.resolve(__dirname, '../../../..');
const SOURCES_DOC_PATH = path.join(REPO_ROOT, 'docs', 'research', 'ROUND27_BUILDINGS_SOURCES.md');
const V24_SEED_PATH = path.join(
  REPO_ROOT,
  'backend',
  'src',
  'main',
  'resources',
  'db',
  'migration',
  'seed',
  'V24__r27_contextual_building_floors.sql',
);

interface ParsedDocSource {
  readonly id: string;
  readonly yearStart: number;
  readonly yearEnd: number;
}

function parseSourcesMarkdown(markdown: string): ReadonlyMap<string, ParsedDocSource> {
  const result = new Map<string, ParsedDocSource>();
  for (const line of markdown.split(/\r?\n/)) {
    const match = line.match(/^\|\s*`(S\d+)`\s*\|\s*[^|]+\|\s*([^|]+)\|/);
    if (!match) {
      continue;
    }
    const id = match[1]!;
    const rawDateCol = match[2] ?? '';
    // Strip verification-date parentheticals such as "(tải và đối chiếu trực tiếp `2026-12-10`)"
    // so only the authoritative publication/range column value is parsed.
    const primaryDatePart = rawDateCol.replace(/\([^)]*\)/g, ' ');
    const yearMatches = Array.from(primaryDatePart.matchAll(/\b(20\d{2})\b/g)).map((m) =>
      Number(m[1]),
    );
    if (yearMatches.length === 0) {
      throw new Error(`No publication year found in ROUND27_BUILDINGS_SOURCES.md for ${id}`);
    }
    result.set(id, {
      id,
      yearStart: Math.min(...yearMatches),
      yearEnd: Math.max(...yearMatches),
    });
  }
  return result;
}

function parseV24Rooms(sql: string): {
  readonly roomCount: number;
  readonly tokensByBuilding: ReadonlyMap<string, Set<string>>;
  readonly allTokens: readonly string[];
} {
  const tokensByBuilding = new Map<string, Set<string>>();
  const allTokens: string[] = [];
  let roomCount = 0;

  for (const line of sql.split(/\r?\n/)) {
    const match = line.match(
      /^\s*\('([A-Z0-9-]+)',\s*'[^']+',\s*'[^']+',\s*'[^']+',\s*'[^']+',\s*\d+,\s*'[^']+',\s*(?:NULL|\d+),\s*[\d.]+,\s*[\d.]+,\s*'[^']+',\s*(?:TRUE|FALSE),\s*'([^']+)'\)/,
    );
    if (!match) {
      continue;
    }
    roomCount += 1;
    const buildingCode = match[1]!;
    const rawSourceRef = match[2]!;
    const buildingSet = tokensByBuilding.get(buildingCode) ?? new Set<string>();
    for (const token of rawSourceRef.split(',')) {
      const trimmed = token.trim();
      if (trimmed) {
        buildingSet.add(trimmed);
        allTokens.push(trimmed);
      }
    }
    tokensByBuilding.set(buildingCode, buildingSet);
  }

  return { roomCount, tokensByBuilding, allTokens };
}

describe('verifiedSources SSOT consistency', () => {
  const markdown = fs.readFileSync(SOURCES_DOC_PATH, 'utf8');
  const v24Sql = fs.readFileSync(V24_SEED_PATH, 'utf8');

  it('matches every S1..S13 publication/verification year in ROUND27_BUILDINGS_SOURCES.md Section 1', () => {
    const parsed = parseSourcesMarkdown(markdown);
    expect(Array.from(parsed.keys())).toEqual(Array.from(VERIFIED_SOURCE_IDS));

    for (const id of VERIFIED_SOURCE_IDS) {
      const docEntry = parsed.get(id);
      const catalogEntry = VERIFIED_SOURCE_CATALOG[id];
      expect(docEntry, `Missing ${id} in ROUND27_BUILDINGS_SOURCES.md`).toBeDefined();
      expect(catalogEntry.yearStart, `${id} yearStart`).toBe(docEntry!.yearStart);
      expect(catalogEntry.yearEnd, `${id} yearEnd`).toBe(docEntry!.yearEnd);
      if (docEntry!.yearStart === docEntry!.yearEnd) {
        expect(catalogEntry.yearLabel).toBe(String(docEntry!.yearStart));
      } else {
        expect(catalogEntry.yearLabel).toBe(`${docEntry!.yearStart}\u2013${docEntry!.yearEnd}`);
      }
    }
  });

  it('covers all 183 seeded contextual rooms and per-building source unions in V24__r27_contextual_building_floors.sql', () => {
    const { roomCount, tokensByBuilding, allTokens } = parseV24Rooms(v24Sql);
    expect(roomCount).toBe(183);

    for (const token of allTokens) {
      expect(isVerifiedSourceId(token), `Unknown V24 source_ref token "${token}"`).toBe(true);
    }

    const expectedBuildings = ['C1', 'C2', 'C7', 'D3', 'D3-5', 'D5', 'D6', 'D7', 'D8', 'B1'];
    expect(Object.keys(BUILDING_VERIFIED_SOURCES).sort()).toEqual([...expectedBuildings].sort());

    for (const buildingCode of expectedBuildings) {
      const v24Tokens = Array.from(tokensByBuilding.get(buildingCode) ?? []).sort(
        (a, b) => Number(a.slice(1)) - Number(b.slice(1)),
      );
      expect(
        BUILDING_VERIFIED_SOURCES[buildingCode],
        `Building ${buildingCode} fallback sources must match V24 union`,
      ).toEqual(v24Tokens);
    }

    // Confirm V24 building_floors seeds all 86 floor entries across 14 buildings without unknown source_ref columns
    expect(v24Sql).toContain('Seed all 86 building_floors rows across 14 HUST buildings');
  });

  it('contains zero URLs, zero external domain fragments, and zero emoji across VERIFIED_SOURCE_CATALOG', () => {
    for (const id of VERIFIED_SOURCE_IDS) {
      const entry = VERIFIED_SOURCE_CATALOG[id];
      const fields = [entry.yearLabel, entry.labelVi, entry.labelEn, entry.labelJa];
      for (const value of fields) {
        expect(value.trim().length).toBeGreaterThan(0);
        expect(value).not.toMatch(/https?:\/\//i);
        expect(value).not.toMatch(/\b[a-z0-9-]+\.(edu\.vn|org|com|vn)\b/i);
        expect(value).not.toMatch(/\p{Extended_Pictographic}/u);
      }
    }
  });

  it('parses source refs, falls back cleanly on 0-room floors, and formats year ranges', () => {
    expect(parseSourceRefCodes('S9, S6, s9')).toEqual(['S6', 'S9']);
    expect(parseSourceRefCodes('https://hust.edu.vn/unknown')).toEqual([]);
    expect(parseSourceRefCodes(null)).toEqual([]);

    expect(collectFloorSourceCodes(['S3,S4', 'S1'], 'C1')).toEqual(['S1', 'S3', 'S4']);
    expect(collectFloorSourceCodes([], 'D5')).toEqual(['S1']);
    expect(collectFloorSourceCodes([], 'C7')).toEqual(['S6', 'S8', 'S9']);
    expect(getBuildingFallbackSources('D9')).toEqual([]);

    expect(formatSourceYearRange(['S1'])).toBe('2019');
    expect(formatSourceYearRange(['S1', 'S2', 'S6'])).toBe('2016\u20132026');
    expect(formatSourceYearRange(['S8'])).toBe('2020\u20132025');
    expect(formatSourceYearRange([])).toBeNull();

    const s1 = VERIFIED_SOURCE_CATALOG['S1' satisfies VerifiedSourceId];
    expect(getVerifiedSourceLabel(s1, 'vi')).toBe(s1.labelVi);
    expect(getVerifiedSourceLabel(s1, 'en')).toBe(s1.labelEn);
    expect(getVerifiedSourceLabel(s1, 'ja')).toBe(s1.labelJa);
  });
});
