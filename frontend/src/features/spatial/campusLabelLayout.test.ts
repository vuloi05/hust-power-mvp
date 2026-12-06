import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  boxesOverlap,
  resolveCampusLabelLayout,
  segmentIntersectsBox,
  segmentsIntersect,
  type ProjectedBuildingAnchor,
  type ScreenBox,
} from './campusLabelLayout';
import { HUST_DEFAULT_BUILDINGS, HUST_LANDMARKS } from './hustCampusLayout';
import { CAMPUS_CAMERA_FOV, getCameraPreset } from './spatialCamera';

function projectCampusBuildings(
  width: number,
  height: number,
  selectedBuildingCode: string | null = null,
): readonly ProjectedBuildingAnchor[] {
  const preset = getCameraPreset({
    level: 'campus',
    hasSelectedBuilding: false,
    buildingMapX: null,
    buildingMapZ: null,
    buildingFloors: null,
    selectedFloorNumber: null,
    hasSelectedRoom: false,
    viewportAspect: width / height,
  });

  const camera = new THREE.PerspectiveCamera(CAMPUS_CAMERA_FOV, width / height, 0.5, 1400);
  camera.position.set(preset.position[0], preset.position[1], preset.position[2]);
  camera.lookAt(preset.target[0], preset.target[1], preset.target[2]);
  camera.updateMatrixWorld(true);

  const corner = new THREE.Vector3();
  const anchors: ProjectedBuildingAnchor[] = [];

  for (const building of HUST_DEFAULT_BUILDINGS) {
    const maxY = 0.04 + building.height + 0.45;
    let x0 = Number.POSITIVE_INFINITY;
    let x1 = Number.NEGATIVE_INFINITY;
    let y0 = Number.POSITIVE_INFINITY;
    let y1 = Number.NEGATIVE_INFINITY;
    let visibleCorners = 0;

    const projectPt = (wx: number, wy: number, wz: number): void => {
      corner.set(wx, wy, wz).project(camera);
      if (corner.z >= -1 && corner.z <= 1) {
        visibleCorners += 1;
      }
      const px = (corner.x * 0.5 + 0.5) * width;
      const py = (-corner.y * 0.5 + 0.5) * height;
      x0 = Math.min(x0, px);
      x1 = Math.max(x1, px);
      y0 = Math.min(y0, py);
      y1 = Math.max(y1, py);
    };

    if (building.footprintPolygon && building.footprintPolygon.length >= 3) {
      for (const [px, pz] of building.footprintPolygon) {
        for (const wy of [0.04, maxY]) {
          projectPt(building.mapX + px, wy, building.mapZ + pz);
        }
      }
    } else {
      const cosR = Math.cos(building.rotationY ?? 0);
      const sinR = Math.sin(building.rotationY ?? 0);
      for (const lx of [-building.footprintW * 0.5, building.footprintW * 0.5]) {
        for (const lz of [-building.footprintD * 0.5, building.footprintD * 0.5]) {
          const wx = building.mapX + lx * cosR + lz * sinR;
          const wz = building.mapZ - lx * sinR + lz * cosR;
          for (const wy of [0.04, maxY]) {
            projectPt(wx, wy, wz);
          }
        }
      }
    }

    corner.set(building.mapX, maxY, building.mapZ).project(camera);
    const anchorX = (corner.x * 0.5 + 0.5) * width;
    const anchorY = (-corner.y * 0.5 + 0.5) * height;
    const visible =
      visibleCorners > 0 &&
      corner.z >= -1 &&
      corner.z <= 1 &&
      x1 >= 0 &&
      x0 <= width &&
      y1 >= 0 &&
      y0 <= height;

    anchors.push({
      code: building.code,
      powerLinkEnabled: building.powerLinkEnabled,
      isSelected: building.code === selectedBuildingCode,
      availablePortsCount: building.availablePortsCount,
      anchorX,
      anchorY,
      buildingBox: { x0, y0, x1, y1 },
      visible,
    });
  }

  return anchors;
}

describe('campusLabelLayout', () => {
  it('detects screen-space AABB overlaps with optional safety padding', () => {
    const a: ScreenBox = { x0: 10, y0: 10, x1: 60, y1: 30 };
    const b: ScreenBox = { x0: 55, y0: 20, x1: 90, y1: 40 };
    const c: ScreenBox = { x0: 65, y0: 10, x1: 110, y1: 30 };

    expect(boxesOverlap(a, b)).toBe(true);
    expect(boxesOverlap(a, c, 0)).toBe(false);
    expect(boxesOverlap(a, c, 6)).toBe(true);
  });

  it.each([
    ['mobile 375x812', 343, 340],
    ['tablet 768x1024', 720, 410],
    ['laptop 1366x768', 989, 320],
    ['desktop 1920x1080', 1150, 650],
  ] as const)(
    'places all priority pins with 0 overlapping pills and 0 own-building occlusions at %s',
    (_label, width, height) => {
      const anchors = projectCampusBuildings(width, height, 'C7');
      const anchorByCode = new Map(anchors.map((item) => [item.code, item]));
      const result = resolveCampusLabelLayout(anchors, width, height);

      expect(result.placed).toHaveLength(14);
      expect(result.omittedCodes).toEqual([]);
      const placedCodes = new Set(result.placed.map((pin) => pin.code));
      expect(placedCodes.has('D9')).toBe(true);
      expect(placedCodes.has('TQB')).toBe(true);
      expect(placedCodes.has('D4')).toBe(true);
      expect(placedCodes.has('TC')).toBe(true);
      expect(placedCodes.has('C7')).toBe(true);

      // Every placed pill stays within the canvas viewport bounds
      for (const pin of result.placed) {
        expect(pin.box.x0).toBeGreaterThanOrEqual(0);
        expect(pin.box.x1).toBeLessThanOrEqual(width);
        expect(pin.box.y0).toBeGreaterThanOrEqual(0);
        expect(pin.box.y1).toBeLessThanOrEqual(height);

        // Zero pills overlap their own building footprint projection
        const anchor = anchorByCode.get(pin.code);
        expect(anchor).toBeDefined();
        expect(boxesOverlap(pin.box, anchor!.buildingBox, 0)).toBe(false);
      }

      // Zero overlapping pills between any pair of placed pins
      for (let i = 0; i < result.placed.length; i += 1) {
        for (let j = i + 1; j < result.placed.length; j += 1) {
          expect(boxesOverlap(result.placed[i]!.box, result.placed[j]!.box, 2)).toBe(false);
        }
      }
    },
  );

  it('avoids leader-line crossings across other buildings, Ho Tien pond, and hugs open lawn closely for D9', () => {
    const anchors = projectCampusBuildings(989, 320, null);
    const anchorByCode = new Map(anchors.map((item) => [item.code, item]));

    // Project Ho Tien pond obstacle box using exact same aspect-aware camera
    const hoTien = HUST_LANDMARKS.find((item) => item.id === 'ho-tien')!;
    const preset = getCameraPreset({
      level: 'campus',
      hasSelectedBuilding: false,
      buildingMapX: null,
      buildingMapZ: null,
      buildingFloors: null,
      selectedFloorNumber: null,
      hasSelectedRoom: false,
      viewportAspect: 989 / 320,
    });
    const cam = new THREE.PerspectiveCamera(CAMPUS_CAMERA_FOV, 989 / 320, 0.5, 1400);
    cam.position.set(preset.position[0], preset.position[1], preset.position[2]);
    cam.lookAt(preset.target[0], preset.target[1], preset.target[2]);
    cam.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    let hx0 = Number.POSITIVE_INFINITY;
    let hx1 = Number.NEGATIVE_INFINITY;
    let hy0 = Number.POSITIVE_INFINITY;
    let hy1 = Number.NEGATIVE_INFINITY;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        v.set(
          hoTien.position[0] + sx * hoTien.footprint[0] * 0.5,
          0.1,
          hoTien.position[1] + sz * hoTien.footprint[1] * 0.5,
        ).project(cam);
        const px = (v.x * 0.5 + 0.5) * 989;
        const py = (0.5 - v.y * 0.5) * 320;
        hx0 = Math.min(hx0, px);
        hx1 = Math.max(hx1, px);
        hy0 = Math.min(hy0, py);
        hy1 = Math.max(hy1, py);
      }
    }
    const hoTienBox: ScreenBox = { x0: hx0, y0: hy0, x1: hx1, y1: hy1 };

    const result = resolveCampusLabelLayout(anchors, 989, 320, [hoTienBox]);

    // Zero pairs of placed leader lines cross each other
    for (let i = 0; i < result.placed.length; i += 1) {
      const a = result.placed[i]!;
      for (let j = i + 1; j < result.placed.length; j += 1) {
        const b = result.placed[j]!;
        expect({
          pair: `${a.code}-${b.code}`,
          intersects: segmentsIntersect(
            a.leaderStartX,
            a.leaderStartY,
            a.anchorX,
            a.anchorY,
            b.leaderStartX,
            b.leaderStartY,
            b.anchorX,
            b.anchorY,
          ),
        }).toEqual({ pair: `${a.code}-${b.code}`, intersects: false });
      }

      // No placed leader crosses Ho Tien water surface
      expect({
        pin: a.code,
        crossesHoTien: segmentIntersectsBox(
          a.leaderStartX,
          a.leaderStartY,
          a.anchorX,
          a.anchorY,
          hoTienBox,
          0,
        ),
      }).toEqual({ pin: a.code, crossesHoTien: false });

      // All 4 active PowerLink buildings and standalone landmarks have zero leader crossings across other buildings
      if (['D9', 'TQB', 'D4', 'TC', 'C1', 'C2', 'C7', 'B1'].includes(a.code)) {
        for (const other of anchors) {
          if (other.code !== a.code && other.visible) {
            expect({
              pin: a.code,
              other: other.code,
              crosses: segmentIntersectsBox(
                a.leaderStartX,
                a.leaderStartY,
                a.anchorX,
                a.anchorY,
                other.buildingBox,
                0,
              ),
            }).toEqual({ pin: a.code, other: other.code, crosses: false });
          }
        }
      }
    }

    // D9 hugs closely without flying upward across TQB
    const d9Pin = result.placed.find((pin) => pin.code === 'D9');
    const tqbAnchor = anchorByCode.get('TQB');
    expect(d9Pin).toBeDefined();
    expect(tqbAnchor).toBeDefined();
    const d9LeaderLen = Math.hypot(
      d9Pin!.leaderStartX - d9Pin!.anchorX,
      d9Pin!.leaderStartY - d9Pin!.anchorY,
    );
    expect(d9LeaderLen).toBeLessThanOrEqual(45);
    expect(
      segmentIntersectsBox(
        d9Pin!.leaderStartX,
        d9Pin!.leaderStartY,
        d9Pin!.anchorX,
        d9Pin!.anchorY,
        tqbAnchor!.buildingBox,
        0,
      ),
    ).toBe(false);
  });

  it('culls out-of-frustum anchors cleanly', () => {
    const anchors = projectCampusBuildings(989, 320, null).map((anchor) =>
      anchor.code === 'B1' ? { ...anchor, visible: false } : anchor,
    );
    const result = resolveCampusLabelLayout(anchors, 989, 320);

    expect(result.placed.some((pin) => pin.code === 'B1')).toBe(false);
    expect(result.omittedCodes).toContain('B1');
  });
});
