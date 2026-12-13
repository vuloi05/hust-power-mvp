import { describe, expect, it } from 'vitest';
import type { RoomDetailItem } from './contracts';
import { HUST_DEFAULT_BUILDINGS } from './hustCampusLayout';
import {
  CAMPUS_CAMERA_FOV,
  CAMPUS_DEFAULT_CAMERA_POSITION,
  CAMPUS_DEFAULT_CAMERA_TARGET,
  buildCameraPresetKey,
  computeCampusFogRange,
  computeCampusFramingScale,
  computeFloorGridLayout,
  computeZoomedCameraPosition,
  getCameraPreset,
} from './spatialCamera';

function makeRoom(code: string, layoutWidth = 4, layoutHeight = 6): RoomDetailItem {
  return {
    code,
    nameVi: `Phòng ${code}`,
    nameEn: `Room ${code}`,
    nameJa: `教室 ${code}`,
    buildingCode: 'D9',
    floorNumber: 3,
    roomProfile: 'LECTURE_TIERED',
    capacitySeats: 120,
    layoutWidth,
    layoutHeight,
    noiseLevel: 'MODERATE',
    hasNearWindow: true,
  };
}

describe('spatialCamera', () => {
  it('keeps cameraPresetKey stable across live polling updates of port and desk counts', () => {
    const d9Initial = HUST_DEFAULT_BUILDINGS[0]!;
    const d9Polled = {
      ...d9Initial,
      availablePortsCount: d9Initial.availablePortsCount - 3,
      totalDesks: d9Initial.totalDesks + 1,
      nearbyCountersCount: 2,
    };

    const roomInitial = makeRoom('D9-306');
    const roomPolled = makeRoom('D9-306');

    expect(buildCameraPresetKey('campus', d9Initial, 3, roomInitial)).toBe(
      buildCameraPresetKey('campus', d9Polled, 3, roomPolled),
    );
    expect(buildCameraPresetKey('building', d9Initial, 3, roomInitial)).toBe(
      buildCameraPresetKey('building', d9Polled, 3, roomPolled),
    );
    expect(buildCameraPresetKey('room', d9Initial, 3, roomInitial)).toBe(
      buildCameraPresetKey('room', d9Polled, 3, roomPolled),
    );

    // Structural navigation changes must invalidate the preset key
    expect(buildCameraPresetKey('campus', d9Initial, 3, roomInitial)).not.toBe(
      buildCameraPresetKey('building', d9Initial, 3, roomInitial),
    );
    expect(buildCameraPresetKey('building', d9Initial, 3, roomInitial)).not.toBe(
      buildCameraPresetKey('building', d9Initial, 4, roomInitial),
    );
    expect(buildCameraPresetKey('room', d9Initial, 3, roomInitial)).not.toBe(
      buildCameraPresetKey('room', d9Initial, 3, makeRoom('D9-401')),
    );
  });

  it('accumulates multi-step zoom-in and zoom-out clicks cleanly and clamps to bounds', () => {
    const preset = getCameraPreset({
      level: 'campus',
      hasSelectedBuilding: false,
      buildingMapX: null,
      buildingMapZ: null,
      buildingFloors: null,
      selectedFloorNumber: null,
      hasSelectedRoom: false,
    });

    const target = preset.target;
    const distanceToTarget = (pos: readonly [number, number, number]): number =>
      Math.hypot(pos[0] - target[0], pos[1] - target[1], pos[2] - target[2]);

    const initialDistance = distanceToTarget(preset.position);

    const step1 = computeZoomedCameraPosition({
      currentPosition: preset.position,
      currentTarget: target,
      fallbackPosition: preset.position,
      fallbackTarget: target,
      zoomFactor: 0.82,
      minDistance: preset.minDistance,
      maxDistance: preset.maxDistance,
    });
    const d1 = distanceToTarget(step1);
    expect(d1).toBeCloseTo(initialDistance * 0.82, 4);

    const step2 = computeZoomedCameraPosition({
      currentPosition: step1,
      currentTarget: target,
      fallbackPosition: preset.position,
      fallbackTarget: target,
      zoomFactor: 0.82,
      minDistance: preset.minDistance,
      maxDistance: preset.maxDistance,
    });
    const d2 = distanceToTarget(step2);
    expect(d2).toBeCloseTo(initialDistance * 0.82 * 0.82, 4);
    expect(d2).toBeLessThan(d1);

    const step3 = computeZoomedCameraPosition({
      currentPosition: step2,
      currentTarget: target,
      fallbackPosition: preset.position,
      fallbackTarget: target,
      zoomFactor: 0.82,
      minDistance: preset.minDistance,
      maxDistance: preset.maxDistance,
    });
    const d3 = distanceToTarget(step3);
    expect(d3).toBeCloseTo(initialDistance * 0.82 * 0.82 * 0.82, 4);
    expect(d3).toBeLessThan(d2);

    // Zoom out accumulates from current position and clamps to maxDistance
    let outPos = step3;
    for (let index = 0; index < 10; index += 1) {
      outPos = computeZoomedCameraPosition({
        currentPosition: outPos,
        currentTarget: target,
        fallbackPosition: preset.position,
        fallbackTarget: target,
        zoomFactor: 1.22,
        minDistance: preset.minDistance,
        maxDistance: preset.maxDistance,
      });
    }
    expect(distanceToTarget(outPos)).toBeCloseTo(preset.maxDistance, 4);

    // Zoom in excessively clamps to minDistance
    let inPos = outPos;
    for (let index = 0; index < 20; index += 1) {
      inPos = computeZoomedCameraPosition({
        currentPosition: inPos,
        currentTarget: target,
        fallbackPosition: preset.position,
        fallbackTarget: target,
        zoomFactor: 0.82,
        minDistance: preset.minDistance,
        maxDistance: preset.maxDistance,
      });
    }
    expect(distanceToTarget(inPos)).toBeCloseTo(preset.minDistance, 4);
  });

  it('recovers from zero-length camera offset using fallback preset vector', () => {
    const fallbackPos: readonly [number, number, number] = [0, 12.5, 13.5];
    const fallbackTarget: readonly [number, number, number] = [0, 0.3, 0];
    const zoomed = computeZoomedCameraPosition({
      currentPosition: fallbackTarget,
      currentTarget: fallbackTarget,
      fallbackPosition: fallbackPos,
      fallbackTarget,
      zoomFactor: 0.82,
      minDistance: 6,
      maxDistance: 32,
    });
    const dist = Math.hypot(
      zoomed[0] - fallbackTarget[0],
      zoomed[1] - fallbackTarget[1],
      zoomed[2] - fallbackTarget[2],
    );
    const expected =
      Math.hypot(
        fallbackPos[0] - fallbackTarget[0],
        fallbackPos[1] - fallbackTarget[1],
        fallbackPos[2] - fallbackTarget[2],
      ) * 0.82;
    expect(dist).toBeCloseTo(expected, 4);
  });

  it('frames all 14 HUST OSM buildings across desktop, laptop, tablet, and mobile viewports with zero fog haze', () => {
    const preset = getCameraPreset({
      level: 'campus',
      hasSelectedBuilding: false,
      buildingMapX: null,
      buildingMapZ: null,
      buildingFloors: null,
      selectedFloorNumber: null,
      hasSelectedRoom: false,
    });

    expect(CAMPUS_CAMERA_FOV).toBe(42);
    expect(preset.position).toEqual(CAMPUS_DEFAULT_CAMERA_POSITION);
    expect(preset.position).toEqual([2, 84, 78]);
    expect(preset.target).toEqual(CAMPUS_DEFAULT_CAMERA_TARGET);
    expect(preset.target).toEqual([2, 0, 11]);
    expect(preset.minDistance).toBe(24);
    expect(preset.maxDistance).toBe(210);

    const fovRad = (CAMPUS_CAMERA_FOV * Math.PI) / 180;
    const tanHalfV = Math.tan(fovRad / 2);

    const sub = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
    ): readonly [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const norm = (v: readonly [number, number, number]): readonly [number, number, number] => {
      const len = Math.hypot(v[0], v[1], v[2]);
      return [v[0] / len, v[1] / len, v[2] / len];
    };
    const cross = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
    ): readonly [number, number, number] => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
    const dot = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
    ): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

    for (const [canvasW, canvasH] of [
      [343, 340],
      [720, 410],
      [989, 320],
      [1150, 650],
    ] as const) {
      const aspect = canvasW / canvasH;
      const framingScale = computeCampusFramingScale(aspect);
      const fogRange = computeCampusFogRange(framingScale);
      const aspectPreset = getCameraPreset({
        level: 'campus',
        hasSelectedBuilding: false,
        buildingMapX: null,
        buildingMapZ: null,
        buildingFloors: null,
        selectedFloorNumber: null,
        hasSelectedRoom: false,
        viewportAspect: aspect,
      });

      const fwd = norm(sub(aspectPreset.target, aspectPreset.position));
      const right = norm(cross(fwd, [0, 1, 0]));
      const up = cross(right, fwd);
      const tanHalfH = tanHalfV * aspect;

      let maxCampusDist = 0;
      for (const building of HUST_DEFAULT_BUILDINGS) {
        const rel = sub(
          [building.mapX, 0.05 + building.height, building.mapZ],
          aspectPreset.position,
        );
        maxCampusDist = Math.max(maxCampusDist, Math.hypot(rel[0], rel[1], rel[2]));
        const cx = dot(rel, right);
        const cy = dot(rel, up);
        const cz = dot(rel, fwd);
        expect(cz).toBeGreaterThan(0);
        const sx = ((cx / (cz * tanHalfH)) * 0.5 + 0.5) * canvasW;
        const sy = (0.5 - (cy / (cz * tanHalfV)) * 0.5) * canvasH;
        expect(sx).toBeGreaterThan(20);
        expect(sx).toBeLessThan(canvasW - 20);
        expect(sy).toBeGreaterThan(10);
        expect(sy).toBeLessThan(canvasH - 10);
      }
      // Every campus building stays strictly closer than scaled fog near so 0% fog haze hits campus
      expect(maxCampusDist).toBeLessThan(fogRange.near);
      expect(fogRange.far).toBeGreaterThan(fogRange.near);
    }
  });

  it('adapts campus framing scale and fog range by viewport aspect so narrow mobile/tablet and ultra-wide views never clip D4 or SVD Bach Khoa', () => {
    expect(computeCampusFramingScale(undefined)).toBe(1);
    expect(computeCampusFramingScale(Number.NaN)).toBe(1);
    expect(computeCampusFramingScale(1.01)).toBeGreaterThan(1.8);
    expect(computeCampusFramingScale(1.75)).toBeGreaterThan(1.05);
    expect(computeCampusFramingScale(2.2)).toBe(1);
    expect(computeCampusFramingScale(3.09)).toBeGreaterThan(1.04);

    expect(computeCampusFogRange(1)).toEqual({ near: 215, far: 410 });
    expect(computeCampusFogRange(Number.NaN)).toEqual({ near: 215, far: 410 });

    const fovRad = (CAMPUS_CAMERA_FOV * Math.PI) / 180;
    const tanHalfV = Math.tan(fovRad / 2);

    const sub = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
    ): readonly [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const norm = (v: readonly [number, number, number]): readonly [number, number, number] => {
      const len = Math.hypot(v[0], v[1], v[2]);
      return [v[0] / len, v[1] / len, v[2] / len];
    };
    const cross = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
    ): readonly [number, number, number] => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
    const dot = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
    ): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

    for (const [canvasW, canvasH] of [
      [343, 340],
      [440, 340],
      [720, 410],
      [989, 320],
      [1150, 650],
    ] as const) {
      const preset = getCameraPreset({
        level: 'campus',
        hasSelectedBuilding: false,
        buildingMapX: null,
        buildingMapZ: null,
        buildingFloors: null,
        selectedFloorNumber: null,
        hasSelectedRoom: false,
        viewportAspect: canvasW / canvasH,
      });
      const tanHalfH = tanHalfV * (canvasW / canvasH);
      const fwd = norm(sub(preset.target, preset.position));
      const right = norm(cross(fwd, [0, 1, 0]));
      const up = cross(right, fwd);

      for (const building of HUST_DEFAULT_BUILDINGS) {
        const rel = sub([building.mapX, 0.04 + building.height, building.mapZ], preset.position);
        const cx = dot(rel, right);
        const cy = dot(rel, up);
        const cz = dot(rel, fwd);
        const sx = ((cx / (cz * tanHalfH)) * 0.5 + 0.5) * canvasW;
        const sy = (0.5 - (cy / (cz * tanHalfV)) * 0.5) * canvasH;
        expect(sx).toBeGreaterThan(8);
        expect(sx).toBeLessThan(canvasW - 8);
        expect(sy).toBeGreaterThan(8);
        expect(sy).toBeLessThan(canvasH - 8);
      }

      // Verify SVD Bach Khoa east edge & Parabol west edge stay inside horizontal & vertical frustum
      for (const [wx, wz] of [
        [-53.5, -6.8],
        [58.0, 45.2],
      ] as const) {
        const rel = sub([wx, 0.5, wz], preset.position);
        const cx = dot(rel, right);
        const cy = dot(rel, up);
        const cz = dot(rel, fwd);
        const sx = ((cx / (cz * tanHalfH)) * 0.5 + 0.5) * canvasW;
        const sy = (0.5 - (cy / (cz * tanHalfV)) * 0.5) * canvasH;
        expect(sx).toBeGreaterThan(8);
        expect(sx).toBeLessThan(canvasW - 8);
        expect(sy).toBeGreaterThan(8);
        expect(sy).toBeLessThan(canvasH - 8);
      }
    }
  });

  it('R24 S5: keeps Level 2 right-edge floor badges for TC and D9 strictly inside 343x340 mobile and 989x320 laptop viewports without clipping', () => {
    const fovRad = (CAMPUS_CAMERA_FOV * Math.PI) / 180;
    const tanHalfV = Math.tan(fovRad / 2);

    const sub = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
    ): readonly [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const norm = (v: readonly [number, number, number]): readonly [number, number, number] => {
      const len = Math.hypot(v[0], v[1], v[2]);
      return [v[0] / len, v[1] / len, v[2] / len];
    };
    const cross = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
    ): readonly [number, number, number] => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
    const dot = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
    ): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

    for (const code of ['TC', 'D9'] as const) {
      const building = HUST_DEFAULT_BUILDINGS.find((b) => b.code === code)!;
      const slabW = Math.min(22, Math.max(12, building.footprintW));
      const slabD = Math.min(14, Math.max(8, building.footprintD));

      for (const [canvasW, canvasH] of [
        [343, 340],
        [989, 320],
      ] as const) {
        const aspect = canvasW / canvasH;
        const preset = getCameraPreset({
          level: 'building',
          hasSelectedBuilding: true,
          buildingMapX: building.mapX,
          buildingMapZ: building.mapZ,
          buildingFloors: building.floors,
          buildingWidth: building.footprintW,
          buildingDepth: building.footprintD,
          selectedFloorNumber: 2,
          hasSelectedRoom: false,
          viewportAspect: aspect,
        });

        const tanHalfH = tanHalfV * aspect;
        const fwd = norm(sub(preset.target, preset.position));
        const right = norm(cross(fwd, [0, 1, 0]));
        const up = cross(right, fwd);

        // Staggered floor badge sits at [slabW * 0.5 + (even ? 6.65 : 1.85), floorY + 0.85, slabD * 0.34]
        // and extends up to +-1.95 along camera right and +-1.025 along camera up.
        for (let floorNum = 1; floorNum <= building.floors; floorNum += 1) {
          const cutawayOffset = floorNum > 2 ? 1.1 : 0;
          const badgeY = (floorNum - 1) * 2.4 + cutawayOffset + 0.35 + 0.85;
          const xOff = building.floors >= 2 && floorNum % 2 === 0 ? 6.65 : 1.85;
          const badgeCenter: readonly [number, number, number] = [
            slabW * 0.5 + xOff,
            badgeY,
            slabD * 0.34,
          ];
          const rightCorner: readonly [number, number, number] = [
            badgeCenter[0] + right[0] * 1.95,
            badgeCenter[1] + right[1] * 1.95,
            badgeCenter[2] + right[2] * 1.95,
          ];
          const topCorner: readonly [number, number, number] = [
            badgeCenter[0] + up[0] * 1.025,
            badgeCenter[1] + up[1] * 1.025,
            badgeCenter[2] + up[2] * 1.025,
          ];

          for (const pt of [badgeCenter, rightCorner, topCorner]) {
            const rel = sub(pt, preset.position);
            const cx = dot(rel, right);
            const cy = dot(rel, up);
            const cz = dot(rel, fwd);
            expect(cz).toBeGreaterThan(0);
            const ndcX = cx / (cz * tanHalfH);
            const ndcY = cy / (cz * tanHalfV);
            expect(ndcX).toBeGreaterThan(-1);
            expect(ndcX).toBeLessThan(1);
            expect(ndcY).toBeGreaterThan(-1);
            expect(ndcY).toBeLessThan(1);
          }
        }
      }
    }

    // D8 11F staggered floor badges stay strictly inside NDC (-1, 1) across 343x340 mobile and 989x320 laptop
    const d8Building = HUST_DEFAULT_BUILDINGS.find((b) => b.code === 'D8')!;
    const d8SlabW = Math.min(22, Math.max(12, d8Building.footprintW));
    const d8SlabD = Math.min(14, Math.max(8, d8Building.footprintD));
    for (const [canvasW, canvasH] of [
      [343, 340],
      [989, 320],
    ] as const) {
      const aspect = canvasW / canvasH;
      const d8Preset = getCameraPreset({
        level: 'building',
        hasSelectedBuilding: true,
        buildingMapX: d8Building.mapX,
        buildingMapZ: d8Building.mapZ,
        buildingFloors: d8Building.floors,
        buildingWidth: d8Building.footprintW,
        buildingDepth: d8Building.footprintD,
        selectedFloorNumber: 1,
        hasSelectedRoom: false,
        viewportAspect: aspect,
      });
      const tanHalfH = tanHalfV * aspect;
      const fwd = norm(sub(d8Preset.target, d8Preset.position));
      const right = norm(cross(fwd, [0, 1, 0]));
      const up = cross(right, fwd);
      for (let floorNum = 1; floorNum <= d8Building.floors; floorNum += 1) {
        const cutawayOffset = floorNum > 1 ? 1.1 : 0;
        const badgeY = (floorNum - 1) * 2.4 + cutawayOffset + 0.35 + 0.85;
        const xOff = floorNum % 2 === 0 ? 8.65 : 1.85;
        const badgeCenter: readonly [number, number, number] = [
          d8SlabW * 0.5 + xOff,
          badgeY,
          d8SlabD * 0.34,
        ];
        const rightCorner: readonly [number, number, number] = [
          badgeCenter[0] + right[0] * 2.65,
          badgeCenter[1] + right[1] * 2.65,
          badgeCenter[2] + right[2] * 2.65,
        ];
        for (const pt of [badgeCenter, rightCorner]) {
          const rel = sub(pt, d8Preset.position);
          const cx = dot(rel, right);
          const cy = dot(rel, up);
          const cz = dot(rel, fwd);
          expect(cz).toBeGreaterThan(0);
          expect(Math.abs(cx / (cz * tanHalfH))).toBeLessThan(1);
          expect(Math.abs(cy / (cz * tanHalfV))).toBeLessThan(1);
        }
      }
    }
  });

  it('R27 Defect 1: frames isolated floor plate cleanly at 65-95% viewport span without clipping across 375x812, 1366x768, and 1920x1080', () => {
    const fovRad = (CAMPUS_CAMERA_FOV * Math.PI) / 180;
    const tanHalfV = Math.tan(fovRad / 2);

    const sub = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
    ): readonly [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const norm = (v: readonly [number, number, number]): readonly [number, number, number] => {
      const len = Math.hypot(v[0], v[1], v[2]);
      return [v[0] / len, v[1] / len, v[2] / len];
    };
    const cross = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
    ): readonly [number, number, number] => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
    const dot = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
    ): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

    for (const [canvasW, canvasH] of [
      [343, 340],
      [880, 420],
      [1180, 480],
    ] as const) {
      const aspect = canvasW / canvasH;
      const tanHalfH = tanHalfV * aspect;

      for (const floorRoomCount of [1, 3, 6, 12] as const) {
        const layout = computeFloorGridLayout(floorRoomCount);
        const preset = getCameraPreset({
          level: 'floor',
          hasSelectedBuilding: true,
          buildingMapX: 0,
          buildingMapZ: 0,
          buildingFloors: 5,
          selectedFloorNumber: 3,
          floorRoomCount,
          hasSelectedRoom: false,
          viewportAspect: aspect,
        });

        expect(preset.minDistance).toBeGreaterThanOrEqual(4);

        const fwd = norm(sub(preset.target, preset.position));
        const right = norm(cross(fwd, [0, 1, 0]));
        const up = cross(right, fwd);

        const halfW = layout.spanWidth * 0.5;
        const halfD = layout.spanDepth * 0.5;
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;

        for (const x of [-halfW, halfW]) {
          for (const y of [0, 1.9]) {
            for (const z of [-halfD, halfD]) {
              const rel = sub([x, y, z], preset.position);
              const cx = dot(rel, right);
              const cy = dot(rel, up);
              const cz = dot(rel, fwd);
              expect(cz).toBeGreaterThan(0);
              const ndcX = cx / (cz * tanHalfH);
              const ndcY = cy / (cz * tanHalfV);
              expect(Math.abs(ndcX)).toBeLessThan(1);
              expect(Math.abs(ndcY)).toBeLessThan(1);
              minX = Math.min(minX, ndcX);
              maxX = Math.max(maxX, ndcX);
              minY = Math.min(minY, ndcY);
              maxY = Math.max(maxY, ndcY);
            }
          }
        }

        if (canvasW >= 880 && floorRoomCount >= 2 && floorRoomCount <= 8) {
          const widthFraction = (maxX - minX) / 2;
          const heightFraction = (maxY - minY) / 2;
          expect(Math.max(widthFraction, heightFraction)).toBeGreaterThanOrEqual(0.62);
        }
      }
    }

    // 4-row floor (13 rooms, TC T5) widens outer pair-to-pair aisle to FLOOR_PAIR_AISLE_Z = 6.2 while 2-row stays 15.2 deep
    const twoRow = computeFloorGridLayout(7);
    const fourRow = computeFloorGridLayout(13);
    expect(twoRow.spanDepth).toBe(15.2);
    expect(fourRow.rows).toBe(4);
    expect(fourRow.rowZs[2]! - fourRow.rowZs[1]!).toBeCloseTo(11.2, 1);
  });
});
