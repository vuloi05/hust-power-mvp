import { describe, expect, it } from 'vitest';
import type { RoomDetailItem } from './contracts';
import { HUST_DEFAULT_BUILDINGS } from './hustCampusLayout';
import {
  buildCameraPresetKey,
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
});
