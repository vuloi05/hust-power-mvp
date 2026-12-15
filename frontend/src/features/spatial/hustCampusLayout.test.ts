import { describe, expect, it } from 'vitest';
import { vi as viDict } from '../../i18n';
import { en } from '../../i18n/en';
import { ja } from '../../i18n/ja';
import type { DeskItem, RoomDetailItem } from './contracts';
import {
  HUST_CAMPUS_BENCHES,
  HUST_CAMPUS_BOUNDARY_POLYGONS,
  HUST_CAMPUS_BOUNDS,
  HUST_CAMPUS_LAMPS,
  HUST_CAMPUS_SHRUBS,
  HUST_CAMPUS_TREES,
  HUST_CAMPUS_ZONES,
  HUST_DEFAULT_BUILDINGS,
  HUST_GATES,
  HUST_GATE_OPENINGS,
  HUST_LANDMARKS,
  HUST_PARKING_ZONES,
  HUST_PERIMETER_FENCE_SEGMENTS,
  HUST_SIDEWALK_BOLLARDS,
  HUST_SPORTS_COURTS,
  HUST_STREETS,
  HUST_URBAN_CONTEXT_BLOCKS,
  HUST_WAYFINDING_POLES,
  buildRoomDeskGeometry,
  distancePointToSegment,
  findNearestPowerLinkBuilding,
  isPointInPolygon,
  normalizeDeskCode,
  normalizeRoomSearchQuery,
  rotateLocalPoint,
} from './hustCampusLayout';

function makeDesk(overrides: Partial<DeskItem>): DeskItem {
  return {
    id: 1,
    deskCode: 'A1',
    gridX: 1,
    gridY: 1,
    elevationLevel: 0,
    zone: 'WALL_OUTLET',
    hasOutlet: true,
    status: 'AVAILABLE',
    totalPorts: 2,
    freePorts: 2,
    outletTypes: ['TWO_PIN'],
    extensionCordRecommended: false,
    activeHolderMasked: null,
    lastVerifiedAt: null,
    ports: [],
    ...overrides,
  };
}

function makeRoom(overrides: Partial<RoomDetailItem>): RoomDetailItem {
  return {
    code: 'D9-401',
    nameVi: 'Giảng đường D9-401',
    nameEn: 'Hall D9-401',
    nameJa: 'D9-401階段講義室',
    buildingCode: 'D9',
    floorNumber: 4,
    roomProfile: 'LECTURE_TIERED',
    capacitySeats: 224,
    layoutWidth: 4,
    layoutHeight: 7,
    noiseLevel: 'MODERATE',
    hasNearWindow: true,
    ...overrides,
  };
}

describe('hustCampusLayout', () => {
  it('defines authentic HUST campus topology (5 streets, 3 gates, 3 landmarks, 14 buildings)', () => {
    expect(HUST_CAMPUS_BOUNDS).toEqual({
      minX: -68,
      maxX: 68,
      minZ: -64,
      maxZ: 64,
      scaleMetersPerUnit: 6.0,
    });
    expect(HUST_STREETS).toHaveLength(5);
    for (const street of HUST_STREETS) {
      expect(street.points.length).toBeGreaterThanOrEqual(2);
    }
    expect(HUST_GATES).toHaveLength(3);
    expect(HUST_LANDMARKS).toHaveLength(3);
    expect(HUST_DEFAULT_BUILDINGS).toHaveLength(14);

    const activeBuildings = HUST_DEFAULT_BUILDINGS.filter((b) => b.powerLinkEnabled);
    const contextualBuildings = HUST_DEFAULT_BUILDINGS.filter((b) => !b.powerLinkEnabled);
    expect(activeBuildings.map((b) => b.code)).toEqual(['D9', 'TQB', 'D4', 'TC']);
    expect(contextualBuildings).toHaveLength(10);

    for (const building of HUST_DEFAULT_BUILDINGS) {
      expect(building.footprintPolygon?.length ?? 0).toBeGreaterThanOrEqual(4);
      expect(building.parts?.length ?? 0).toBeGreaterThanOrEqual(1);
      for (const part of building.parts ?? []) {
        expect(part.yEnd).toBeGreaterThan(part.yStart);
        expect(part.polygon.length).toBeGreaterThanOrEqual(3);
      }
    }
    for (const landmarkCode of ['D9', 'TQB', 'TC', 'C1', 'C7', 'D8', 'B1'] as const) {
      const building = HUST_DEFAULT_BUILDINGS.find((b) => b.code === landmarkCode)!;
      expect(building.parts?.length ?? 0).toBeGreaterThanOrEqual(2);
    }

    const parabolGate = HUST_GATES.find((g) => g.id === 'parabol-gate');
    expect(parabolGate?.landmarkType).toBe('PARABOL_ARCH');
    expect(parabolGate?.position).toEqual([-53.5, -6.8]);
    expect(parabolGate?.rotationY).toBeCloseTo(Math.PI / 2, 5);

    const c1Plaza = HUST_LANDMARKS.find((l) => l.id === 'c1-plaza');
    expect(c1Plaza?.position).toEqual([-30.6, -29.4]);
    expect(c1Plaza?.footprint).toEqual([10.9, 17.6]);
    expect(c1Plaza?.polygon?.length ?? 0).toBeGreaterThanOrEqual(8);

    // SVD Bach Khoa long axis runs SW -> NE (+42 deg in Three.js Y-up), parallel to Le Thanh Nghi
    const stadium = HUST_LANDMARKS.find((l) => l.id === 'hust-stadium');
    expect(stadium?.rotationY).toBeCloseTo(42 * (Math.PI / 180), 6);

    // Verify all 14 buildings' floors and rotationY signs/magnitudes
    const degToRad = Math.PI / 180;
    const expectedSpecs: Readonly<Record<string, readonly [number, number]>> = {
      D9: [5, -3.3 * degToRad],
      TQB: [10, 1.3 * degToRad],
      D4: [5, -1.8 * degToRad],
      TC: [5, -42.0 * degToRad],
      C1: [4, 0],
      C2: [3, 0],
      C7: [9, 0],
      D3: [5, 0],
      'D3-5': [5, 0],
      D5: [5, 0],
      D6: [4, 1.3 * degToRad],
      D7: [5, 39.8 * degToRad],
      D8: [11, -1.5 * degToRad],
      B1: [10, -41.7 * degToRad],
    };
    const byCode = new Map(HUST_DEFAULT_BUILDINGS.map((b) => [b.code, b]));
    expect(byCode.size).toBe(14);
    for (const [code, [expectedFloors, expectedRotY]] of Object.entries(expectedSpecs)) {
      const b = byCode.get(code)!;
      expect(b.floors).toBe(expectedFloors);
      expect(b.rotationY ?? 0).toBeCloseTo(expectedRotY, 5);
    }

    // Relative OSM bearings and metric distances
    expect(byCode.get('D4')!.mapX).toBeLessThan(byCode.get('TQB')!.mapX);
    expect(byCode.get('D9')!.mapZ).toBeGreaterThan(byCode.get('TQB')!.mapZ);
    expect(byCode.get('C1')!.mapZ).toBeLessThan(c1Plaza!.position[1]);
    expect(byCode.get('C1')!.mapX).toBeLessThan(byCode.get('C7')!.mapX);
    expect(byCode.get('D3')!.mapZ).toBeLessThan(byCode.get('D3-5')!.mapZ);
    expect(byCode.get('D3-5')!.mapZ).toBeLessThan(byCode.get('D5')!.mapZ);
    expect(byCode.get('B1')!.mapX).toBeGreaterThan(15);
    expect(stadium!.position[0]).toBeGreaterThan(byCode.get('TC')!.mapX);
    const tqbToD9Meters =
      Math.hypot(
        byCode.get('D9')!.mapX - byCode.get('TQB')!.mapX,
        byCode.get('D9')!.mapZ - byCode.get('TQB')!.mapZ,
      ) * HUST_CAMPUS_BOUNDS.scaleMetersPerUnit;
    expect(tqbToD9Meters).toBeCloseTo(69.0, 1);
  });

  it('calculates nearest PowerLink building accurately under 6.0 m/unit OSM coordinates', () => {
    const fromC7 = findNearestPowerLinkBuilding('C7');
    expect(fromC7?.building.code).toBe('TQB');
    expect(fromC7?.distanceMeters).toBe(158.3);
    expect(fromC7?.walkMinutes).toBe(2);

    const fromB1 = findNearestPowerLinkBuilding('B1');
    expect(fromB1?.building.code).toBe('TC');
    expect(fromB1?.distanceMeters).toBe(198.3);
    expect(fromB1?.walkMinutes).toBe(3);

    const fromD35Alias = findNearestPowerLinkBuilding('D3,5');
    expect(fromD35Alias?.building.code).toBe('TQB');
    expect(fromD35Alias?.distanceMeters).toBe(119.7);
    expect(fromD35Alias?.walkMinutes).toBe(2);

    const fromActiveD9 = findNearestPowerLinkBuilding('D9');
    expect(fromActiveD9?.building.code).toBe('D9');
    expect(fromActiveD9?.distanceMeters).toBe(0);
    expect(fromActiveD9?.walkMinutes).toBe(0);
  });

  it('handles edge cases safely in findNearestPowerLinkBuilding', () => {
    expect(findNearestPowerLinkBuilding('C7', [])).toBeNull();
    expect(
      findNearestPowerLinkBuilding(
        'C7',
        HUST_DEFAULT_BUILDINGS.filter((b) => !b.powerLinkEnabled),
      ),
    ).toBeNull();
    expect(findNearestPowerLinkBuilding('UNKNOWN')).toBeNull();
    expect(findNearestPowerLinkBuilding('   ')).toBeNull();

    // Non-finite source coordinates must return null cleanly
    const nanSource = { ...HUST_DEFAULT_BUILDINGS[4]!, mapX: Number.NaN };
    expect(findNearestPowerLinkBuilding(nanSource, HUST_DEFAULT_BUILDINGS)).toBeNull();

    // A candidate with NaN coordinates placed before valid D9 must be skipped, not lock bestResult
    const nanCandidate = {
      ...HUST_DEFAULT_BUILDINGS[0]!,
      code: 'Z_NAN',
      mapX: Number.NaN,
      mapZ: 0,
      powerLinkEnabled: true,
    };
    const validD9 = HUST_DEFAULT_BUILDINGS[0]!;
    const fromC7WithNanCandidate = findNearestPowerLinkBuilding('C7', [
      ...HUST_DEFAULT_BUILDINGS.filter((b) => b.code === 'C7'),
      nanCandidate,
      validD9,
    ]);
    expect(fromC7WithNanCandidate?.building.code).toBe('D9');
    expect(fromC7WithNanCandidate?.distanceMeters).toBe(217.6);
    expect(fromC7WithNanCandidate?.walkMinutes).toBe(3);
  });

  it('normalizes HUST room search variants accurately', () => {
    expect(normalizeRoomSearchQuery('  d9 306  ')).toEqual({
      raw: '  d9 306  ',
      canonicalRoomCode: 'D9-306',
      buildingCode: 'D9',
      floorNumber: 3,
      isContextualBuilding: false,
    });

    expect(normalizeRoomSearchQuery('D9306').canonicalRoomCode).toBe('D9-306');
    expect(normalizeRoomSearchQuery('TC204').canonicalRoomCode).toBe('TC-204');

    expect(normalizeRoomSearchQuery('D3,5-201')).toEqual({
      raw: 'D3,5-201',
      canonicalRoomCode: 'D3-5-201',
      buildingCode: 'D3-5',
      floorNumber: 2,
      isContextualBuilding: true,
    });
    expect(normalizeRoomSearchQuery('d3, 5 201').canonicalRoomCode).toBe('D3-5-201');
    expect(normalizeRoomSearchQuery('D3,5').buildingCode).toBe('D3-5');

    expect(normalizeRoomSearchQuery('TQB P.301')).toEqual({
      raw: 'TQB P.301',
      canonicalRoomCode: 'TQB-301',
      buildingCode: 'TQB',
      floorNumber: 3,
      isContextualBuilding: false,
    });
    expect(normalizeRoomSearchQuery('TQB-P301').canonicalRoomCode).toBe('TQB-301');

    expect(normalizeRoomSearchQuery('TQB T4')).toEqual({
      raw: 'TQB T4',
      canonicalRoomCode: 'TQB-T4',
      buildingCode: 'TQB',
      floorNumber: 4,
      isContextualBuilding: false,
    });

    expect(normalizeRoomSearchQuery('C7-E301')).toEqual({
      raw: 'C7-E301',
      canonicalRoomCode: 'C7-E301',
      buildingCode: 'C7',
      floorNumber: 3,
      isContextualBuilding: true,
    });

    expect(normalizeRoomSearchQuery('B1-301A')).toEqual({
      raw: 'B1-301A',
      canonicalRoomCode: 'B1-301a',
      buildingCode: 'B1',
      floorNumber: 3,
      isContextualBuilding: true,
    });

    expect(normalizeRoomSearchQuery('')).toEqual({
      raw: '',
      canonicalRoomCode: '',
      buildingCode: null,
      floorNumber: null,
      isContextualBuilding: false,
    });

    expect(normalizeRoomSearchQuery('XYZ-999')).toEqual({
      raw: 'XYZ-999',
      canonicalRoomCode: 'XYZ-999',
      buildingCode: null,
      floorNumber: null,
      isContextualBuilding: false,
    });
  });

  it('builds room geometry tailored to all 4 room profiles', () => {
    const lectureDesks = [
      makeDesk({ id: 1, deskCode: 'A1', gridX: 1, gridY: 1, elevationLevel: 0, zone: 'WALL_OUTLET' }),
      makeDesk({ id: 2, deskCode: 'B1', gridX: 2, gridY: 1, elevationLevel: 0, zone: 'CENTER_NO_OUTLET', hasOutlet: false, status: 'NO_OUTLET' }),
      makeDesk({ id: 3, deskCode: 'A2', gridX: 1, gridY: 2, elevationLevel: 0.08, zone: 'WALL_OUTLET' }),
      makeDesk({ id: 4, deskCode: 'D2', gridX: 4, gridY: 2, elevationLevel: 0.08, zone: 'WINDOW_OUTLET' }),
    ];

    const tiered = buildRoomDeskGeometry(makeRoom({ roomProfile: 'LECTURE_TIERED' }), lectureDesks);
    expect(tiered.hasPodium).toBe(true);
    expect(tiered.hasBookshelves).toBe(false);
    expect(tiered.aisleOffsetsX.length).toBe(2);
    expect(tiered.desks[0]?.worldY).toBe(0);
    expect(tiered.desks[2]?.worldY).toBeCloseTo(0.08, 4);

    const compact = buildRoomDeskGeometry(
      makeRoom({ code: 'D4-302', roomProfile: 'CLASSROOM_COMPACT', layoutWidth: 2, layoutHeight: 5 }),
      [makeDesk({ id: 10, gridX: 1, gridY: 1 }), makeDesk({ id: 11, gridX: 2, gridY: 2 })],
    );
    expect(compact.hasPodium).toBe(true);
    expect(compact.hasBookshelves).toBe(false);
    expect(compact.desks[1]?.worldY).toBe(0);

    const libraryStudy = buildRoomDeskGeometry(
      makeRoom({ code: 'TQB-301', roomProfile: 'LIBRARY_STUDY', layoutWidth: 4, layoutHeight: 4 }),
      [makeDesk({ id: 20, gridX: 1, gridY: 1, zone: 'WINDOW_OUTLET' })],
    );
    expect(libraryStudy.hasPodium).toBe(false);
    expect(libraryStudy.hasBookshelves).toBe(true);
    expect(libraryStudy.isGroupPodLayout).toBe(false);

    const libraryGroup = buildRoomDeskGeometry(
      makeRoom({ code: 'TQB-501', roomProfile: 'LIBRARY_GROUP', layoutWidth: 4, layoutHeight: 3 }),
      [makeDesk({ id: 30, gridX: 1, gridY: 1, totalPorts: 4, freePorts: 4 })],
    );
    expect(libraryGroup.hasPodium).toBe(false);
    expect(libraryGroup.hasBookshelves).toBe(true);
    expect(libraryGroup.isGroupPodLayout).toBe(true);
    expect(libraryGroup.desks[0]?.width).toBeGreaterThan(compact.desks[0]?.width ?? 0);
  });

  it('guards buildRoomDeskGeometry against NaN/Infinity coordinates without poisoning valid desks', () => {
    const validAndBrokenDesks = [
      makeDesk({ id: 1, deskCode: 'A1', gridX: 1, gridY: 1, elevationLevel: 0 }),
      makeDesk({ id: 2, deskCode: 'B2', gridX: 2, gridY: 2, elevationLevel: 0.08 }),
      makeDesk({ id: 3, deskCode: 'D3', gridX: 4, gridY: 3, elevationLevel: 0.16 }),
      makeDesk({
        id: 4,
        deskCode: 'BAD',
        gridX: Number.NaN,
        gridY: Number.POSITIVE_INFINITY,
        elevationLevel: Number.NaN,
      }),
    ];

    const result = buildRoomDeskGeometry(
      makeRoom({
        roomProfile: 'LECTURE_TIERED',
        layoutWidth: Number.NaN,
        layoutHeight: Number.NaN,
      }),
      validAndBrokenDesks,
    );

    expect(Number.isFinite(result.roomWidth)).toBe(true);
    expect(Number.isFinite(result.roomDepth)).toBe(true);
    expect(result.aisleOffsetsX).toHaveLength(2);
    expect(result.aisleOffsetsX.every((offset) => Number.isFinite(offset))).toBe(true);

    for (const positioned of result.desks) {
      expect(Number.isFinite(positioned.worldX)).toBe(true);
      expect(Number.isFinite(positioned.worldY)).toBe(true);
      expect(Number.isFinite(positioned.worldZ)).toBe(true);
    }

    expect(result.desks[0]?.worldY).toBe(0);
    expect(result.desks[1]?.worldY).toBeCloseTo(0.08, 4);
    expect(result.desks[2]?.worldY).toBeCloseTo(0.16, 4);
    expect(result.desks[3]?.worldY).toBe(0);
  });

  it('computes architectural room blueprint landmarks (corridor west wall, entrance door, and librarian desk)', () => {
    const lectureGeo = buildRoomDeskGeometry(
      makeRoom({ code: 'D9-306', roomProfile: 'LECTURE_TIERED' }),
      [makeDesk({ id: 1, gridX: 1, gridY: 1 })],
    );
    expect(lectureGeo.corridorWallSide).toBe('west');
    expect(Number.isFinite(lectureGeo.doorPosition.x)).toBe(true);
    expect(Number.isFinite(lectureGeo.doorPosition.z)).toBe(true);
    expect(lectureGeo.doorPosition.width).toBeGreaterThan(0);
    expect(lectureGeo.librarianDeskPosition).toBeNull();

    const compactGeo = buildRoomDeskGeometry(
      makeRoom({ code: 'D4-302', roomProfile: 'CLASSROOM_COMPACT' }),
      [makeDesk({ id: 2, gridX: 1, gridY: 1 })],
    );
    expect(compactGeo.librarianDeskPosition).toBeNull();

    const studyGeo = buildRoomDeskGeometry(
      makeRoom({ code: 'TQB-301', roomProfile: 'LIBRARY_STUDY' }),
      [makeDesk({ id: 3, gridX: 1, gridY: 1 })],
    );
    expect(studyGeo.librarianDeskPosition).not.toBeNull();
    expect(Number.isFinite(studyGeo.librarianDeskPosition?.x)).toBe(true);
    expect(Number.isFinite(studyGeo.librarianDeskPosition?.z)).toBe(true);

    const groupGeo = buildRoomDeskGeometry(
      makeRoom({ code: 'TQB-501', roomProfile: 'LIBRARY_GROUP' }),
      [makeDesk({ id: 4, gridX: 1, gridY: 1 })],
    );
    expect(groupGeo.librarianDeskPosition).not.toBeNull();
  });

  it('provides localized architecturalCueKeys across all 14 HUST_DEFAULT_BUILDINGS in vi, en, and ja (Bug #6)', () => {
    expect(HUST_DEFAULT_BUILDINGS).toHaveLength(14);
    for (const building of HUST_DEFAULT_BUILDINGS) {
      const cueKeys = building.architecturalCueKeys ?? [];
      expect(cueKeys.length, `Missing architecturalCueKeys for ${building.code}`).toBeGreaterThanOrEqual(2);
      for (const cueKey of cueKeys) {
        expect(viDict.campus.buildingCueLabels[cueKey], `Missing vi cue ${cueKey}`).toBeTruthy();
        expect(en.campus.buildingCueLabels[cueKey], `Missing en cue ${cueKey}`).toBeTruthy();
        expect(ja.campus.buildingCueLabels[cueKey], `Missing ja cue ${cueKey}`).toBeTruthy();
      }
    }
  });

  it('enriches all 14 buildings with pre-rotated architectural parts, C2 sloped roof, C7 louvres, and keeps HUST_STREETS locked to 2D bounds', () => {
    for (const street of HUST_STREETS) {
      for (const [sx, sz] of street.points) {
        expect(sx).toBeGreaterThanOrEqual(HUST_CAMPUS_BOUNDS.minX);
        expect(sx).toBeLessThanOrEqual(HUST_CAMPUS_BOUNDS.maxX);
        expect(sz).toBeGreaterThanOrEqual(HUST_CAMPUS_BOUNDS.minZ);
        expect(sz).toBeLessThanOrEqual(HUST_CAMPUS_BOUNDS.maxZ);
      }
    }

    const byCode = new Map(HUST_DEFAULT_BUILDINGS.map((b) => [b.code, b]));
    expect(byCode.get('C2')?.roofStyle).toBe('sloped');
    expect(byCode.get('C7')?.parts?.some((p) => p.kind === 'louvre')).toBe(true);
    expect(byCode.get('TQB')?.parts?.some((p) => p.kind === 'portico')).toBe(true);
    expect(byCode.get('D9')?.parts?.some((p) => p.kind === 'canopy')).toBe(true);

    // Every building has >= 3 architectural parts, roof cornices use parapet (never accent), and vertices stay inside local envelope
    for (const building of HUST_DEFAULT_BUILDINGS) {
      expect(building.parts?.length ?? 0).toBeGreaterThanOrEqual(3);
      const maxRadius = Math.hypot(building.footprintW, building.footprintD) * 0.65 + 1.5;
      for (const part of building.parts ?? []) {
        if (part.id.endsWith('-cornice') || part.id === 'tqb-crown') {
          expect(part.material, `Part ${part.id} should use architectural parapet material`).toBe('parapet');
        }
        for (const [vx, vz] of part.polygon) {
          expect(
            Math.hypot(vx, vz),
            `Part ${part.id} on ${building.code} vertex (${vx},${vz}) exceeds envelope`,
          ).toBeLessThanOrEqual(maxRadius);
        }
      }
    }

    // Verify rotateLocalPoint matches Three.js Y-up rotation sign
    const [rx, rz] = rotateLocalPoint(10, 0, Math.PI / 2);
    expect(rx).toBeCloseTo(0, 5);
    expect(rz).toBeCloseTo(-10, 5);
  });

  it('keeps 3-species trees, shrubs, benches, lamps, parking, and urban blocks clear of buildings, Ho Tien water, and roads', () => {
    expect(HUST_CAMPUS_ZONES.length).toBeGreaterThanOrEqual(12);
    expect(HUST_PARKING_ZONES.length).toBeGreaterThanOrEqual(3);
    expect(HUST_SPORTS_COURTS.length).toBeGreaterThanOrEqual(2);
    expect(HUST_URBAN_CONTEXT_BLOCKS.length).toBeGreaterThanOrEqual(40);

    const speciesSet = new Set(HUST_CAMPUS_TREES.map((t) => t.species));
    expect(speciesSet.has(0)).toBe(true);
    expect(speciesSet.has(1)).toBe(true);
    expect(speciesSet.has(2)).toBe(true);

    const hoTien = HUST_LANDMARKS.find((l) => l.id === 'ho-tien')!;
    const hoTienWorldPoly = (hoTien.polygon ?? []).map(
      ([dx, dz]) => [hoTien.position[0] + dx, hoTien.position[1] + dz] as const,
    );

    const assertClearOfCampusObstacles = (label: string, x: number, z: number): void => {
      // Clear of Ho Tien water body
      expect(
        isPointInPolygon(x, z, hoTienWorldPoly),
        `${label} at (${x}, ${z}) overlaps Ho Tien`,
      ).toBe(false);

      // Clear of all 14 building polygons
      for (const b of HUST_DEFAULT_BUILDINGS) {
        const poly = (b.footprintPolygon ?? []).map(
          ([dx, dz]) => [b.mapX + dx, b.mapZ + dz] as const,
        );
        expect(
          isPointInPolygon(x, z, poly),
          `${label} at (${x}, ${z}) overlaps building ${b.code}`,
        ).toBe(false);
      }

      // Clear of all 5 street corridors
      for (const street of HUST_STREETS) {
        for (let i = 0; i < street.points.length - 1; i += 1) {
          const a = street.points[i]!;
          const b = street.points[i + 1]!;
          const dist = distancePointToSegment(x, z, a[0], a[1], b[0], b[1]);
          expect(
            dist,
            `${label} at (${x}, ${z}) is inside street ${street.id}`,
          ).toBeGreaterThanOrEqual(street.width * 0.5 + 0.35);
        }
      }

      // Clear of parking zones
      for (const p of HUST_PARKING_ZONES) {
        const insideParking =
          Math.abs(x - p.x) < p.width * 0.5 && Math.abs(z - p.z) < p.depth * 0.5;
        expect(insideParking, `${label} at (${x}, ${z}) overlaps parking ${p.id}`).toBe(false);
      }
    };

    HUST_CAMPUS_TREES.forEach((t, idx) => {
      assertClearOfCampusObstacles(`tree#${idx}`, t.x, t.z);
      // Keep trees clear of the Tran Dai Nghia road banner corridor near [15.8, -12.0]
      expect(Math.hypot(t.x - 15.8, t.z - -12.0), `tree#${idx} overlaps TDN banner`).toBeGreaterThanOrEqual(2.5);
    });
    HUST_CAMPUS_SHRUBS.forEach((s, idx) => assertClearOfCampusObstacles(`shrub#${idx}`, s.x, s.z));
    HUST_CAMPUS_BENCHES.forEach((b, idx) => assertClearOfCampusObstacles(`bench#${idx}`, b.x, b.z));
    HUST_CAMPUS_LAMPS.forEach((l, idx) => assertClearOfCampusObstacles(`lamp#${idx}`, l.x, l.z));

    // All urban context blocks sit outside the 5 bounding avenues, stay subtle in height/footprint, and clear of campus obstacles
    for (const block of HUST_URBAN_CONTEXT_BLOCKS) {
      assertClearOfCampusObstacles(`context-${block.id}`, block.x, block.z);
      const outsideCoreCampus =
        block.x <= -66 || block.x >= 50 || block.z <= -64 || block.z >= 64;
      expect(outsideCoreCampus, `Context block ${block.id} sits inside campus`).toBe(true);
      expect(block.height).toBeGreaterThanOrEqual(1.1);
      expect(block.height).toBeLessThanOrEqual(2.7);
      expect(block.width).toBeLessThanOrEqual(14);
      expect(block.depth).toBeLessThanOrEqual(13);
    }
  });

  it('Gate 2 regression: normalizes ROOM-DESK queries such as D9-306-A01 without breaking D9-T1 or C7-E301', () => {
    expect(normalizeDeskCode('A01')).toBe('A1');
    expect(normalizeDeskCode('b12')).toBe('B12');

    expect(normalizeRoomSearchQuery('D9-306-A01')).toMatchObject({
      canonicalRoomCode: 'D9-306',
      buildingCode: 'D9',
      floorNumber: 3,
      deskCode: 'A1',
      isContextualBuilding: false,
    });

    expect(normalizeRoomSearchQuery('TQB-301 B02')).toMatchObject({
      canonicalRoomCode: 'TQB-301',
      buildingCode: 'TQB',
      floorNumber: 3,
      deskCode: 'B2',
      isContextualBuilding: false,
    });

    expect(normalizeRoomSearchQuery('D3,5-201-A1')).toMatchObject({
      canonicalRoomCode: 'D3-5-201',
      buildingCode: 'D3-5',
      deskCode: 'A1',
      isContextualBuilding: true,
    });

    const c7Res = normalizeRoomSearchQuery('C7-E301');
    expect(c7Res).toMatchObject({
      canonicalRoomCode: 'C7-E301',
      buildingCode: 'C7',
      isContextualBuilding: true,
    });
    expect(c7Res.deskCode).toBeUndefined();

    expect(normalizeRoomSearchQuery('B1-HOI-TRUONG')).toMatchObject({
      canonicalRoomCode: 'B1-HOI-TRUONG',
      buildingCode: 'B1',
      floorNumber: 3,
      isContextualBuilding: true,
    });
    expect(normalizeRoomSearchQuery('Hội trường B1')).toMatchObject({
      canonicalRoomCode: 'B1-HOI-TRUONG',
      buildingCode: 'B1',
      floorNumber: 3,
      isContextualBuilding: true,
    });
  });

  it('T3 perimeter integrity: encloses all 14 buildings inside OSM boundaries, aligns gate openings with fence segments, and avoids overlaps', () => {
    expect(HUST_CAMPUS_BOUNDARY_POLYGONS).toHaveLength(4);
    expect(HUST_PERIMETER_FENCE_SEGMENTS.length).toBeGreaterThanOrEqual(30);
    expect(HUST_GATE_OPENINGS.length).toBeGreaterThanOrEqual(3);

    const d6 = HUST_DEFAULT_BUILDINGS.find((b) => b.code === 'D6')!;
    expect(d6.floors).toBe(4);

    // Every vertex of all 14 building footprints sits inside one of the 4 campus boundary polygons
    for (const building of HUST_DEFAULT_BUILDINGS) {
      const worldPoly = (building.footprintPolygon ?? []).map(
        ([dx, dz]) => [building.mapX + dx, building.mapZ + dz] as const,
      );
      expect(worldPoly.length).toBeGreaterThanOrEqual(4);
      const enclosingZone = HUST_CAMPUS_BOUNDARY_POLYGONS.find((zone) =>
        worldPoly.every(([vx, vz]) => isPointInPolygon(vx, vz, zone.polygon)),
      );
      expect(enclosingZone, `${building.code} footprint must lie inside a campus boundary`).toBeDefined();
    }

    const minSegToSegDist = (
      a: readonly [number, number],
      b: readonly [number, number],
      c: readonly [number, number],
      d: readonly [number, number],
    ): number => {
      let best = Number.POSITIVE_INFINITY;
      for (let i = 0; i <= 12; i += 1) {
        const t = i / 12;
        best = Math.min(
          best,
          distancePointToSegment(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, c[0], c[1], d[0], d[1]),
          distancePointToSegment(c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t, a[0], a[1], b[0], b[1]),
        );
      }
      return best;
    };

    // Zero fence segment overlaps any of the 14 buildings or 5 street roadways
    for (const seg of HUST_PERIMETER_FENCE_SEGMENTS) {
      expect(seg.length).toBeGreaterThan(0.2);
      for (const building of HUST_DEFAULT_BUILDINGS) {
        const poly = (building.footprintPolygon ?? []).map(
          ([dx, dz]) => [building.mapX + dx, building.mapZ + dz] as const,
        );
        for (let i = 0; i < poly.length; i += 1) {
          const p0 = poly[i]!;
          const p1 = poly[(i + 1) % poly.length]!;
          expect(
            minSegToSegDist(seg.start, seg.end, p0, p1),
            `Fence ${seg.id} overlaps ${building.code}`,
          ).toBeGreaterThanOrEqual(0.24);
        }
      }
      for (const street of HUST_STREETS) {
        for (let i = 0; i < street.points.length - 1; i += 1) {
          const s0 = street.points[i]!;
          const s1 = street.points[i + 1]!;
          expect(
            minSegToSegDist(seg.start, seg.end, s0, s1),
            `Fence ${seg.id} overlaps street ${street.id}`,
          ).toBeGreaterThanOrEqual(street.width * 0.5);
        }
      }
    }

    // Gate openings align with adjacent fence segment endpoints within 0.05 units
    const endpointsMatch = (a: readonly [number, number], b: readonly [number, number]): boolean =>
      Math.hypot(a[0] - b[0], a[1] - b[1]) <= 0.05;

    for (const opening of HUST_GATE_OPENINGS) {
      const zoneSegs = HUST_PERIMETER_FENCE_SEGMENTS.filter((s) => s.zoneId === opening.zoneId);
      const touchesStart = zoneSegs.some(
        (s) => endpointsMatch(s.start, opening.start) || endpointsMatch(s.end, opening.start),
      );
      const touchesEnd = zoneSegs.some(
        (s) => endpointsMatch(s.start, opening.end) || endpointsMatch(s.end, opening.end),
      );
      expect(touchesStart, `Gate opening ${opening.id} start must align with fence`).toBe(true);
      expect(touchesEnd, `Gate opening ${opening.id} end must align with fence`).toBe(true);
    }

    // Main 3 HUST gates sit right inside their corresponding fence openings
    for (const gate of HUST_GATES) {
      const opening = HUST_GATE_OPENINGS.find((o) => o.gateId === gate.id);
      expect(opening, `Missing fence opening for ${gate.id}`).toBeDefined();
      const dist = distancePointToSegment(
        gate.position[0],
        gate.position[1],
        opening!.start[0],
        opening!.start[1],
        opening!.end[0],
        opening!.end[1],
      );
      expect(dist, `Gate ${gate.id} misaligned from fence opening`).toBeLessThanOrEqual(1.6);
    }

    // Sidewalk bollards and wayfinding poles stay clear of buildings and street roadways
    for (const item of [...HUST_SIDEWALK_BOLLARDS, ...HUST_WAYFINDING_POLES]) {
      for (const b of HUST_DEFAULT_BUILDINGS) {
        const poly = (b.footprintPolygon ?? []).map(
          ([dx, dz]) => [b.mapX + dx, b.mapZ + dz] as const,
        );
        expect(isPointInPolygon(item.x, item.z, poly)).toBe(false);
      }
      for (const street of HUST_STREETS) {
        for (let i = 0; i < street.points.length - 1; i += 1) {
          const a = street.points[i]!;
          const b = street.points[i + 1]!;
          expect(distancePointToSegment(item.x, item.z, a[0], a[1], b[0], b[1])).toBeGreaterThanOrEqual(
            street.width * 0.5,
          );
        }
      }
    }
  });
});
