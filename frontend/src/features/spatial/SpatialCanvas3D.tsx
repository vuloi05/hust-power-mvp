import { Canvas, extend, useFrame, useStore, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { RoomMapDetail } from '../../api/types';
import { pickLocalizedName, useI18n } from '../../i18n';
import { BuildingCutaway3D } from './BuildingCutaway3D';
import {
  resolveCampusLabelLayout,
  type ProjectedBuildingAnchor,
  type ScreenBox,
} from './campusLabelLayout';
import { CampusScene3D } from './CampusScene3D';
import { useSpatialThemePalette, readCampusEnvironmentPalette } from './campusTheme';
import { configureThreeRuntime } from './configureThreeRuntime';
import type {
  CampusBuildingItem,
  CounterFloorItem,
  DeskItem,
  RoomDetailItem,
  RoomFloorItem,
  RoomLandmarkLabels,
  SpatialLevel,
} from './contracts';
import { DrawCallReporter, FloorPlanWorld3D } from './FloorPlan3DScene';
import { HUST_LANDMARKS } from './hustCampusLayout';
import { RoomBlueprint3D } from './RoomBlueprint3D';
import {
  CAMPUS_CAMERA_FOV,
  CAMPUS_DEFAULT_CAMERA_POSITION,
  buildCameraPresetKey,
  computeCampusFramingScale,
  computeZoomedCameraPosition,
  getCameraPreset,
  type CameraPreset,
} from './spatialCamera';
import { attachWebGLContextListeners } from './webglSupport';

configureThreeRuntime();

const OrbitControlsElement = extend(OrbitControls);

export interface CameraControlSignal {
  readonly seq: number;
  readonly zoomFactor: number;
}

export interface SpatialCanvas3DProps {
  readonly level: SpatialLevel;
  readonly buildings: readonly CampusBuildingItem[];
  readonly selectedBuildingCode: string | null;
  readonly onSelectBuilding: (buildingCode: string) => void;
  readonly selectedFloorNumber: number | null;
  readonly onSelectFloor: (floorNumber: number) => void;
  readonly buildingRooms: readonly RoomFloorItem[];
  readonly buildingCounters: readonly CounterFloorItem[];
  readonly floorMapRooms?: readonly RoomMapDetail[];
  readonly highlightedRoomCode?: string | null;
  readonly onRoomHover?: (roomCode: string | null) => void;
  readonly floorFunctionLabel?: string | null;
  readonly floorViewOnly?: boolean;
  readonly selectedRoom: RoomDetailItem | null;
  readonly desks: readonly DeskItem[];
  readonly selectedDeskId: number | null;
  readonly activeUserDeskId: number | null;
  readonly onSelectRoom: (roomCode: string) => void;
  readonly onSelectDesk: (deskId: number) => void;
  readonly onSelectCounter?: (counterId: number) => void;
  readonly reducedMotion: boolean;
  readonly hasActiveDeskFilter?: boolean;
  readonly roomLandmarkLabels?: RoomLandmarkLabels;
  readonly cameraSignal: CameraControlSignal;
  readonly onWebGLContextLost: () => void;
  readonly onWebGLContextRestored: () => void;
  readonly onRenderStall?: () => void;
  readonly loadingLabel?: string;
  readonly ariaLabel: string;
}

const FIRST_FRAME_WATCHDOG_MS = 4000;
const BUILDING_BASE_Y = 0.05;

function FirstFrameNotifier({ onFirstFrame }: { readonly onFirstFrame: () => void }) {
  const notifiedRef = useRef(false);

  useFrame(() => {
    if (!notifiedRef.current) {
      notifiedRef.current = true;
      onFirstFrame();
    }
  });

  return null;
}

function SceneInvalidator({
  level,
  selectedBuildingCode,
  selectedFloorNumber,
  selectedRoomCode,
  highlightedRoomCode,
  cameraPresetKey,
  buildings,
  buildingRooms,
  buildingCounters,
  floorMapRooms,
  desks,
  isDark,
  language,
  viewportWidth,
  viewportHeight,
}: {
  readonly level: SpatialLevel;
  readonly selectedBuildingCode: string | null;
  readonly selectedFloorNumber: number | null;
  readonly selectedRoomCode: string | null;
  readonly highlightedRoomCode: string | null;
  readonly cameraPresetKey: string;
  readonly buildings: readonly CampusBuildingItem[];
  readonly buildingRooms: readonly RoomFloorItem[];
  readonly buildingCounters: readonly CounterFloorItem[];
  readonly floorMapRooms: readonly RoomMapDetail[];
  readonly desks: readonly DeskItem[];
  readonly isDark: boolean;
  readonly language: string;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
}) {
  const invalidate = useThree((state) => state.invalidate);
  const threeSize = useThree((state) => state.size);

  useEffect(() => {
    invalidate();
  }, [
    buildingCounters,
    buildings,
    buildingRooms,
    cameraPresetKey,
    desks,
    floorMapRooms,
    highlightedRoomCode,
    invalidate,
    isDark,
    language,
    level,
    selectedBuildingCode,
    selectedFloorNumber,
    selectedRoomCode,
    threeSize?.height,
    threeSize?.width,
    viewportHeight,
    viewportWidth,
  ]);

  return null;
}

function ViewportAspectSync({
  viewportWidth,
  viewportHeight,
}: {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
}) {
  const store = useStore();
  const threeSize = useThree((state) => state.size);
  const invalidate = useThree((state) => state.invalidate);

  useEffect(() => {
    const w = viewportWidth > 0 ? viewportWidth : (threeSize?.width ?? 0);
    const h = viewportHeight > 0 ? viewportHeight : (threeSize?.height ?? 0);
    if (w <= 0 || h <= 0) {
      return;
    }
    const cam = store.getState().camera;
    if (
      cam &&
      'isPerspectiveCamera' in cam &&
      (cam as THREE.PerspectiveCamera).isPerspectiveCamera &&
      typeof (cam as THREE.PerspectiveCamera).updateProjectionMatrix === 'function'
    ) {
      const perspCam = cam as THREE.PerspectiveCamera;
      const targetAspect = w / h;
      if (Math.abs(perspCam.aspect - targetAspect) > 1e-4) {
        perspCam.aspect = targetAspect;
        perspCam.updateProjectionMatrix();
        invalidate();
      }
    }
  }, [invalidate, store, threeSize?.height, threeSize?.width, viewportHeight, viewportWidth]);

  return null;
}

function getBuildingExtentBounds(building: CampusBuildingItem): {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
} {
  if (building.footprintPolygon && building.footprintPolygon.length > 0) {
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (const [dx, dz] of building.footprintPolygon) {
      if (dx < minX) minX = dx;
      if (dx > maxX) maxX = dx;
      if (dz < minZ) minZ = dz;
      if (dz > maxZ) maxZ = dz;
    }
    return { minX, maxX, minZ, maxZ };
  }
  const hw = Math.max(2, building.footprintW * 0.5);
  const hd = Math.max(2, building.footprintD * 0.5);
  return { minX: -hw, maxX: hw, minZ: -hd, maxZ: hd };
}

function computeProjectedBuildingAnchors(
  buildings: readonly CampusBuildingItem[],
  selectedBuildingCode: string | null,
  camera: THREE.Camera,
  width: number,
  height: number,
): ProjectedBuildingAnchor[] {
  if (width <= 0 || height <= 0) {
    return [];
  }
  if (typeof camera.updateMatrixWorld === 'function') {
    camera.updateMatrixWorld();
  }

  const cornerVec = new THREE.Vector3();
  const anchorVec = new THREE.Vector3();

  return buildings.map((building) => {
    const maxY = BUILDING_BASE_Y + Math.max(2, building.height) + 0.45;
    const ys = [BUILDING_BASE_Y, maxY];

    let x0 = Number.POSITIVE_INFINITY;
    let y0 = Number.POSITIVE_INFINITY;
    let x1 = Number.NEGATIVE_INFINITY;
    let y1 = Number.NEGATIVE_INFINITY;
    let hasCornerInFront = false;

    const projectWorldPoint = (wx: number, wy: number, wz: number): void => {
      cornerVec.set(wx, wy, wz);
      cornerVec.project(camera);
      if (cornerVec.z >= -1 && cornerVec.z <= 1) {
        hasCornerInFront = true;
      }
      const sx = (cornerVec.x * 0.5 + 0.5) * width;
      const sy = (0.5 - cornerVec.y * 0.5) * height;
      if (sx < x0) x0 = sx;
      if (sx > x1) x1 = sx;
      if (sy < y0) y0 = sy;
      if (sy > y1) y1 = sy;
    };

    if (building.footprintPolygon && building.footprintPolygon.length >= 3) {
      for (const [px, pz] of building.footprintPolygon) {
        const wx = building.mapX + px;
        const wz = building.mapZ + pz;
        for (const ly of ys) {
          projectWorldPoint(wx, ly, wz);
        }
      }
    } else {
      const ext = getBuildingExtentBounds(building);
      const rotY = building.rotationY ?? 0;
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      for (const lx of [ext.minX, ext.maxX]) {
        for (const lz of [ext.minZ, ext.maxZ]) {
          const wx = building.mapX + lx * cosY + lz * sinY;
          const wz = building.mapZ - lx * sinY + lz * cosY;
          for (const ly of ys) {
            projectWorldPoint(wx, ly, wz);
          }
        }
      }
    }

    const roofAnchorY =
      BUILDING_BASE_Y +
      Math.max(2, building.height) +
      (building.powerLinkEnabled ? 0.75 : 0.35);
    anchorVec.set(building.mapX, roofAnchorY, building.mapZ);
    anchorVec.project(camera);

    const anchorX = (anchorVec.x * 0.5 + 0.5) * width;
    const anchorY = (0.5 - anchorVec.y * 0.5) * height;
    const inDepthFrustum = anchorVec.z >= -1 && anchorVec.z <= 1 && hasCornerInFront;
    const inHorizontalBounds = x1 >= 0 && x0 <= width && y1 >= 0 && y0 <= height;
    const visible =
      inDepthFrustum &&
      inHorizontalBounds &&
      Number.isFinite(anchorX) &&
      Number.isFinite(anchorY);

    const buildingBox: ScreenBox = {
      x0: Number.isFinite(x0) ? x0 : anchorX - 12,
      y0: Number.isFinite(y0) ? y0 : anchorY - 12,
      x1: Number.isFinite(x1) ? x1 : anchorX + 12,
      y1: Number.isFinite(y1) ? y1 : anchorY + 12,
    };

    return {
      code: building.code,
      powerLinkEnabled: building.powerLinkEnabled,
      availablePortsCount: building.availablePortsCount,
      isSelected: building.code === selectedBuildingCode,
      visible,
      anchorX,
      anchorY,
      buildingBox,
    };
  });
}

function computeProjectedObstacleBoxes(
  camera: THREE.Camera,
  width: number,
  height: number,
): readonly ScreenBox[] {
  if (width <= 0 || height <= 0) {
    return [];
  }
  const hoTien = HUST_LANDMARKS.find((item) => item.id === 'ho-tien');
  if (!hoTien) {
    return [];
  }
  camera.updateMatrixWorld();
  const hw = hoTien.footprint[0] * 0.5;
  const hd = hoTien.footprint[1] * 0.5;
  const vec = new THREE.Vector3();
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  let hasInFront = false;

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      vec.set(hoTien.position[0] + sx * hw, 0.1, hoTien.position[1] + sz * hd);
      vec.project(camera);
      if (vec.z >= -1 && vec.z <= 1) {
        hasInFront = true;
      }
      const px = (vec.x * 0.5 + 0.5) * width;
      const py = (0.5 - vec.y * 0.5) * height;
      x0 = Math.min(x0, px);
      x1 = Math.max(x1, px);
      y0 = Math.min(y0, py);
      y1 = Math.max(y1, py);
    }
  }

  if (!hasInFront || !Number.isFinite(x0) || !Number.isFinite(y0)) {
    return [];
  }
  return [{ x0, y0, x1, y1 }];
}

function buildQuantizedAnchorKey(
  anchors: readonly ProjectedBuildingAnchor[],
  width: number,
  height: number,
): string {
  return (
    `${Math.round(width)}x${Math.round(height)}|` +
    anchors
      .map(
        (a) =>
          `${a.code}:${a.visible ? 1 : 0}:${a.isSelected ? 1 : 0}:${a.availablePortsCount}:` +
          `${Math.round(a.anchorX)},${Math.round(a.anchorY)},` +
          `${Math.round(a.buildingBox.x0)},${Math.round(a.buildingBox.y0)},` +
          `${Math.round(a.buildingBox.x1)},${Math.round(a.buildingBox.y1)}`,
      )
      .join(';')
  );
}

function CampusPinProjector({
  active,
  buildings,
  selectedBuildingCode,
  viewportWidth,
  viewportHeight,
  onProjectionChange,
}: {
  readonly active: boolean;
  readonly buildings: readonly CampusBuildingItem[];
  readonly selectedBuildingCode: string | null;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly onProjectionChange: (
    anchors: readonly ProjectedBuildingAnchor[],
    obstacleBoxes: readonly ScreenBox[],
  ) => void;
}) {
  const store = useStore();
  const threeSize = useThree((state) => state.size);
  const invalidate = useThree((state) => state.invalidate);
  const lastKeyRef = useRef<string>('');

  const syncProjection = useCallback(
    (cam: THREE.Camera | undefined) => {
      if (!active) {
        if (lastKeyRef.current !== 'inactive') {
          lastKeyRef.current = 'inactive';
          onProjectionChange([], []);
        }
        return;
      }
      if (!cam || typeof (cam as { projectionMatrix?: unknown }).projectionMatrix === 'undefined') {
        return;
      }
      const w = viewportWidth > 0 ? viewportWidth : (threeSize?.width ?? 0);
      const h = viewportHeight > 0 ? viewportHeight : (threeSize?.height ?? 0);
      if (w <= 0 || h <= 0) {
        return;
      }
      if (
        'isPerspectiveCamera' in cam &&
        (cam as THREE.PerspectiveCamera).isPerspectiveCamera &&
        typeof (cam as THREE.PerspectiveCamera).updateProjectionMatrix === 'function'
      ) {
        const perspCam = cam as THREE.PerspectiveCamera;
        const targetAspect = w / h;
        if (Math.abs(perspCam.aspect - targetAspect) > 1e-4) {
          perspCam.aspect = targetAspect;
          perspCam.updateProjectionMatrix();
        }
      }
      const nextAnchors = computeProjectedBuildingAnchors(
        buildings,
        selectedBuildingCode,
        cam,
        w,
        h,
      );
      const nextObstacles = computeProjectedObstacleBoxes(cam, w, h);
      const nextKey = buildQuantizedAnchorKey(nextAnchors, w, h);
      if (nextKey !== lastKeyRef.current) {
        lastKeyRef.current = nextKey;
        onProjectionChange(nextAnchors, nextObstacles);
      }
    },
    [
      active,
      buildings,
      onProjectionChange,
      selectedBuildingCode,
      threeSize?.height,
      threeSize?.width,
      viewportHeight,
      viewportWidth,
    ],
  );

  useEffect(() => {
    const cam = store.getState().camera;
    syncProjection(cam);
    invalidate();
  }, [invalidate, store, syncProjection]);

  useFrame((state) => {
    syncProjection(state.camera);
  });

  return null;
}

function CameraRig({
  preset,
  presetKey,
  allowAspectReframe,
  reducedMotion,
  cameraSignal,
}: {
  readonly preset: CameraPreset;
  readonly presetKey: string;
  readonly allowAspectReframe: boolean;
  readonly reducedMotion: boolean;
  readonly cameraSignal: CameraControlSignal;
}) {
  const store = useStore();
  const invalidate = useThree((state) => state.invalidate);
  const controlsRef = useRef<OrbitControls | null>(null);
  const desiredPosRef = useRef(new THREE.Vector3(...preset.position));
  const desiredTargetRef = useRef(new THREE.Vector3(...preset.target));
  const isTransitioningRef = useRef(true);
  const userHasInteractedRef = useRef(false);
  const hasSnappedInitialAspectRef = useRef(false);
  const prevPresetKeyRef = useRef(presetKey);
  const prevSignalSeqRef = useRef(cameraSignal.seq);
  const prevPresetPosKeyRef = useRef(preset.position.join(','));

  useEffect(() => {
    const presetChanged = prevPresetKeyRef.current !== presetKey;
    const signalChanged = prevSignalSeqRef.current !== cameraSignal.seq;
    const presetPosKey = preset.position.join(',');
    const aspectChanged = prevPresetPosKeyRef.current !== presetPosKey;
    prevPresetPosKeyRef.current = presetPosKey;

    if (presetChanged) {
      prevPresetKeyRef.current = presetKey;
      prevSignalSeqRef.current = cameraSignal.seq;
      userHasInteractedRef.current = false;
      const [px, py, pz] = preset.position;
      const [tx, ty, tz] = preset.target;
      desiredPosRef.current.set(px, py, pz);
      desiredTargetRef.current.set(tx, ty, tz);
      isTransitioningRef.current = true;
      invalidate();
      return;
    }

    if (signalChanged) {
      prevSignalSeqRef.current = cameraSignal.seq;
      if (cameraSignal.zoomFactor === 1) {
        userHasInteractedRef.current = false;
        const [px, py, pz] = preset.position;
        const [tx, ty, tz] = preset.target;
        desiredPosRef.current.set(px, py, pz);
        desiredTargetRef.current.set(tx, ty, tz);
      } else {
        userHasInteractedRef.current = true;
        const activeCamera = store.getState().camera;
        const activeControls = controlsRef.current;
        const currentTarget: readonly [number, number, number] = isTransitioningRef.current
          ? [
              desiredTargetRef.current.x,
              desiredTargetRef.current.y,
              desiredTargetRef.current.z,
            ]
          : activeControls
            ? [activeControls.target.x, activeControls.target.y, activeControls.target.z]
            : [
                desiredTargetRef.current.x,
                desiredTargetRef.current.y,
                desiredTargetRef.current.z,
              ];

        const currentPosition: readonly [number, number, number] = isTransitioningRef.current
          ? [desiredPosRef.current.x, desiredPosRef.current.y, desiredPosRef.current.z]
          : [activeCamera.position.x, activeCamera.position.y, activeCamera.position.z];

        const [nx, ny, nz] = computeZoomedCameraPosition({
          currentPosition,
          currentTarget,
          fallbackPosition: preset.position,
          fallbackTarget: preset.target,
          zoomFactor: cameraSignal.zoomFactor,
          minDistance: preset.minDistance,
          maxDistance: preset.maxDistance,
        });
        desiredPosRef.current.set(nx, ny, nz);
        desiredTargetRef.current.set(currentTarget[0], currentTarget[1], currentTarget[2]);
      }
      isTransitioningRef.current = true;
      invalidate();
      return;
    }

    if (aspectChanged && allowAspectReframe && !userHasInteractedRef.current) {
      const [px, py, pz] = preset.position;
      const [tx, ty, tz] = preset.target;
      desiredPosRef.current.set(px, py, pz);
      desiredTargetRef.current.set(tx, ty, tz);
      if (!hasSnappedInitialAspectRef.current) {
        hasSnappedInitialAspectRef.current = true;
        const activeCamera = store.getState().camera;
        activeCamera.position.set(px, py, pz);
        controlsRef.current?.target.set(tx, ty, tz);
        controlsRef.current?.update();
        isTransitioningRef.current = false;
      } else {
        isTransitioningRef.current = true;
      }
      invalidate();
    }
  }, [allowAspectReframe, cameraSignal, invalidate, preset, presetKey, store]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) {
      return undefined;
    }
    const handleStart = (): void => {
      userHasInteractedRef.current = true;
      isTransitioningRef.current = false;
    };
    const handleChange = (): void => {
      invalidate();
    };
    controls.addEventListener('start', handleStart);
    controls.addEventListener('change', handleChange);
    return () => {
      // Do not call controls.dispose() here: under React 19 <StrictMode> simulated unmount,
      // dispose() strips OrbitControls DOM listeners permanently; R3F disposes on real unmount.
      controls.removeEventListener('start', handleStart);
      controls.removeEventListener('change', handleChange);
    };
  }, [invalidate]);

  useFrame((state, delta) => {
    const controls = controlsRef.current;
    if (!controls) {
      return;
    }

    let shouldInvalidate = false;
    if (isTransitioningRef.current) {
      shouldInvalidate = true;
      if (reducedMotion) {
        state.camera.position.copy(desiredPosRef.current);
        controls.target.copy(desiredTargetRef.current);
        isTransitioningRef.current = false;
      } else {
        const alpha = 1 - Math.exp(-11 * Math.min(delta, 0.1));
        state.camera.position.lerp(desiredPosRef.current, alpha);
        controls.target.lerp(desiredTargetRef.current, alpha);

        if (
          state.camera.position.distanceToSquared(desiredPosRef.current) < 0.02 &&
          controls.target.distanceToSquared(desiredTargetRef.current) < 0.02
        ) {
          state.camera.position.copy(desiredPosRef.current);
          controls.target.copy(desiredTargetRef.current);
          isTransitioningRef.current = false;
        }
      }
    }

    const controlsMoved = controls.update();
    if (shouldInvalidate || controlsMoved) {
      invalidate();
    }
  });

  const camera = store.getState().camera;
  const domElement = store.getState().gl.domElement;
  const orbitArgs = useMemo<[THREE.Camera, HTMLElement]>(
    () => [camera, domElement],
    [camera, domElement],
  );

  // Only zoom the 3D scene on intentional Ctrl/Meta + wheel so plain vertical scroll stays unlocked.
  useEffect(() => {
    const targetElement = domElement;
    if (!targetElement || typeof targetElement.addEventListener !== 'function') {
      return undefined;
    }
    const handleWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey && !event.metaKey) {
        // Stop OrbitControls from zooming on plain wheel while leaving browser page scrolling unprevented.
        event.stopImmediatePropagation();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      const activeCamera = store.getState().camera;
      const activeControls = controlsRef.current;
      const zoomFactor = event.deltaY < 0 ? 0.88 : 1.14;
      const currentTarget: readonly [number, number, number] = activeControls
        ? [activeControls.target.x, activeControls.target.y, activeControls.target.z]
        : preset.target;
      const [nx, ny, nz] = computeZoomedCameraPosition({
        currentPosition: [activeCamera.position.x, activeCamera.position.y, activeCamera.position.z],
        currentTarget,
        fallbackPosition: preset.position,
        fallbackTarget: preset.target,
        zoomFactor,
        minDistance: preset.minDistance,
        maxDistance: preset.maxDistance,
      });
      activeCamera.position.set(nx, ny, nz);
      desiredPosRef.current.set(nx, ny, nz);
      desiredTargetRef.current.set(currentTarget[0], currentTarget[1], currentTarget[2]);
      isTransitioningRef.current = false;
      activeControls?.update();
      invalidate();
    };
    targetElement.addEventListener('wheel', handleWheel, { passive: false, capture: true });
    return () => {
      targetElement.removeEventListener('wheel', handleWheel, { capture: true });
    };
  }, [domElement, invalidate, preset, store]);

  return (
    <OrbitControlsElement
      ref={controlsRef}
      args={orbitArgs}
      enableZoom={true}
      touches={{ ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
      enableDamping={!reducedMotion}
      dampingFactor={0.08}
      minDistance={preset.minDistance}
      maxDistance={preset.maxDistance}
      minPolarAngle={0.22}
      maxPolarAngle={Math.PI / 2 - 0.08}
    />
  );
}

function SceneLevelContent({
  level,
  buildings,
  selectedBuilding,
  selectedBuildingCode,
  onSelectBuilding,
  selectedFloorNumber,
  onSelectFloor,
  buildingRooms,
  buildingCounters,
  floorMapRooms,
  highlightedRoomCode,
  onRoomHover,
  floorFunctionLabel,
  floorViewOnly,
  selectedRoom,
  desks,
  selectedDeskId,
  activeUserDeskId,
  onSelectRoom,
  onSelectDesk,
  onSelectCounter,
  palette,
  reducedMotion,
  hasActiveDeskFilter,
  roomLandmarkLabels,
  framingScale,
}: {
  readonly level: SpatialLevel;
  readonly buildings: readonly CampusBuildingItem[];
  readonly selectedBuilding: CampusBuildingItem | null;
  readonly selectedBuildingCode: string | null;
  readonly onSelectBuilding: (buildingCode: string) => void;
  readonly selectedFloorNumber: number | null;
  readonly onSelectFloor: (floorNumber: number) => void;
  readonly buildingRooms: readonly RoomFloorItem[];
  readonly buildingCounters: readonly CounterFloorItem[];
  readonly floorMapRooms: readonly RoomMapDetail[];
  readonly highlightedRoomCode?: string | null;
  readonly onRoomHover?: (roomCode: string | null) => void;
  readonly floorFunctionLabel?: string | null;
  readonly floorViewOnly?: boolean;
  readonly selectedRoom: RoomDetailItem | null;
  readonly desks: readonly DeskItem[];
  readonly selectedDeskId: number | null;
  readonly activeUserDeskId: number | null;
  readonly onSelectRoom: (roomCode: string) => void;
  readonly onSelectDesk: (deskId: number) => void;
  readonly onSelectCounter?: (counterId: number) => void;
  readonly palette: ReturnType<typeof useSpatialThemePalette>;
  readonly reducedMotion: boolean;
  readonly hasActiveDeskFilter: boolean;
  readonly roomLandmarkLabels?: RoomLandmarkLabels;
  readonly framingScale: number;
}) {
  const { t } = useI18n();
  const invalidate = useThree((state) => state.invalidate);

  return (
    <>
      {level === 'campus' && (
        <CampusScene3D
          buildings={buildings}
          selectedBuildingCode={selectedBuildingCode}
          onSelectBuilding={onSelectBuilding}
          streetNames={t.campus.streets}
          palette={palette}
          reducedMotion={reducedMotion}
          framingScale={framingScale}
          onInvalidate={invalidate}
        />
      )}

      {level === 'building' && (
        <BuildingCutaway3D
          building={selectedBuilding}
          selectedFloorNumber={selectedFloorNumber}
          onSelectFloor={onSelectFloor}
          buildingRooms={buildingRooms}
          buildingCounters={buildingCounters}
          onSelectRoom={onSelectRoom}
          onSelectCounter={onSelectCounter}
          floorLabel={t.spatial.controls.floorChipLabel}
          palette={palette}
          onInvalidate={invalidate}
        />
      )}

      {level === 'floor' && (
        <FloorPlanWorld3D
          buildingCode={selectedBuildingCode ?? 'D9'}
          floorNumber={selectedFloorNumber ?? 1}
          rooms={floorMapRooms}
          activeUserDeskId={activeUserDeskId}
          onSelectRoom={onSelectRoom}
          highlightedRoomCode={highlightedRoomCode}
          onRoomHover={onRoomHover}
          floorFunctionLabel={floorFunctionLabel}
          viewOnly={floorViewOnly}
          palette={palette}
          reducedMotion={reducedMotion}
          includeLighting={false}
          onInvalidate={invalidate}
        />
      )}

      {level === 'room' && selectedRoom && (
        <RoomBlueprint3D
          room={selectedRoom}
          desks={desks}
          selectedDeskId={selectedDeskId}
          activeUserDeskId={activeUserDeskId}
          onSelectDesk={onSelectDesk}
          palette={palette}
          reducedMotion={reducedMotion}
          hasActiveFilter={hasActiveDeskFilter}
          landmarkLabels={roomLandmarkLabels}
          onInvalidate={invalidate}
        />
      )}
    </>
  );
}

export default function SpatialCanvas3D({
  level,
  buildings,
  selectedBuildingCode,
  onSelectBuilding,
  selectedFloorNumber,
  onSelectFloor,
  buildingRooms,
  buildingCounters,
  floorMapRooms = [],
  highlightedRoomCode = null,
  onRoomHover,
  floorFunctionLabel = null,
  floorViewOnly = false,
  selectedRoom,
  desks,
  selectedDeskId,
  activeUserDeskId,
  onSelectRoom,
  onSelectDesk,
  onSelectCounter,
  reducedMotion,
  hasActiveDeskFilter = false,
  roomLandmarkLabels,
  cameraSignal,
  onWebGLContextLost,
  onWebGLContextRestored,
  onRenderStall,
  loadingLabel = 'Loading 3D scene...',
  ariaLabel,
}: SpatialCanvas3DProps) {
  const { language, t } = useI18n();
  const palette = useSpatialThemePalette();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasCleanupRef = useRef<(() => void) | null>(null);
  const invalidateRef = useRef<(() => void) | null>(null);
  const onWebGLContextLostRef = useRef(onWebGLContextLost);
  const onWebGLContextRestoredRef = useRef(onWebGLContextRestored);
  const onRenderStallRef = useRef(onRenderStall);
  const [isFirstFrameReady, setIsFirstFrameReady] = useState(false);
  const [viewportSize, setViewportSize] = useState<{
    readonly width: number;
    readonly height: number;
  }>({ width: 0, height: 0 });
  const [projectedAnchors, setProjectedAnchors] = useState<
    readonly ProjectedBuildingAnchor[]
  >([]);
  const [projectedObstacles, setProjectedObstacles] = useState<readonly ScreenBox[]>([]);

  const handleProjectionChange = useCallback(
    (
      nextAnchors: readonly ProjectedBuildingAnchor[],
      nextObstacles: readonly ScreenBox[],
    ) => {
      setProjectedAnchors(nextAnchors);
      setProjectedObstacles(nextObstacles);
    },
    [],
  );

  useEffect(() => {
    onWebGLContextLostRef.current = onWebGLContextLost;
    onWebGLContextRestoredRef.current = onWebGLContextRestored;
    onRenderStallRef.current = onRenderStall;
  }, [onRenderStall, onWebGLContextLost, onWebGLContextRestored]);

  const handleFirstFrame = useCallback(() => {
    setIsFirstFrameReady(true);
  }, []);

  useEffect(() => {
    const hostEl = hostRef.current;
    if (!hostEl) {
      return undefined;
    }

    const syncHostSize = (): void => {
      const nextW = hostEl.clientWidth;
      const nextH = hostEl.clientHeight;
      setViewportSize((prev) =>
        prev.width === nextW && prev.height === nextH
          ? prev
          : { width: nextW, height: nextH },
      );
    };
    syncHostSize();

    const handleCreationError = (event: Event): void => {
      event.preventDefault();
      (onRenderStallRef.current ?? onWebGLContextLostRef.current)();
    };
    hostEl.addEventListener('webglcontextcreationerror', handleCreationError, true);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(() => {
        syncHostSize();
        invalidateRef.current?.();
      });
      observer.observe(hostEl);
    }

    return () => {
      hostEl.removeEventListener('webglcontextcreationerror', handleCreationError, true);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => {
    if (isFirstFrameReady || typeof window === 'undefined') {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      (onRenderStallRef.current ?? onWebGLContextLostRef.current)();
    }, FIRST_FRAME_WATCHDOG_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [isFirstFrameReady]);

  // Disconnect WebGL context listeners before Canvas teardown calls gl.forceContextLoss().
  const isUnmountingRef = useRef<boolean>(false);

  useLayoutEffect(() => {
    isUnmountingRef.current = false;
    return () => {
      isUnmountingRef.current = true;
      canvasCleanupRef.current?.();
      canvasCleanupRef.current = null;
      invalidateRef.current = null;
    };
  }, []);

  const selectedBuilding = useMemo(
    () => buildings.find((item) => item.code === selectedBuildingCode) ?? null,
    [buildings, selectedBuildingCode],
  );

  const buildingByCode = useMemo(
    () => new Map(buildings.map((item) => [item.code, item])),
    [buildings],
  );

  const hasSelectedBuilding = selectedBuilding !== null;
  const buildingMapX = selectedBuilding?.mapX ?? null;
  const buildingMapZ = selectedBuilding?.mapZ ?? null;
  const buildingFloors = selectedBuilding?.floors ?? null;
  const buildingWidth = selectedBuilding?.footprintW ?? null;
  const buildingDepth = selectedBuilding?.footprintD ?? null;
  const floorRoomCount = floorMapRooms.length;
  const hasSelectedRoom = selectedRoom !== null;
  const roomLayoutWidth = selectedRoom?.layoutWidth ?? null;
  const roomLayoutHeight = selectedRoom?.layoutHeight ?? null;

  const cameraPresetKey = buildCameraPresetKey(
    level,
    selectedBuilding,
    selectedFloorNumber,
    selectedRoom,
    floorRoomCount,
  );

  const viewportAspect =
    viewportSize.width > 0 && viewportSize.height > 0
      ? viewportSize.width / viewportSize.height
      : undefined;

  const framingScale = computeCampusFramingScale(viewportAspect);

  const cameraPreset = useMemo(
    () =>
      getCameraPreset({
        level,
        hasSelectedBuilding,
        buildingMapX,
        buildingMapZ,
        buildingFloors,
        buildingWidth,
        buildingDepth,
        selectedFloorNumber,
        floorRoomCount,
        hasSelectedRoom,
        roomLayoutWidth,
        roomLayoutHeight,
        viewportAspect,
      }),
    [
      level,
      hasSelectedBuilding,
      buildingMapX,
      buildingMapZ,
      buildingFloors,
      buildingWidth,
      buildingDepth,
      selectedFloorNumber,
      floorRoomCount,
      hasSelectedRoom,
      roomLayoutWidth,
      roomLayoutHeight,
      viewportAspect,
    ],
  );

  const envPalette = useMemo(
    () => readCampusEnvironmentPalette(palette.isDark),
    [palette.isDark],
  );

  const labelLayout = useMemo(() => {
    if (level !== 'campus' || projectedAnchors.length === 0) {
      return { placed: [], omittedCodes: [] };
    }
    const w = viewportSize.width > 0 ? viewportSize.width : 989;
    const h = viewportSize.height > 0 ? viewportSize.height : 320;
    return resolveCampusLabelLayout(projectedAnchors, w, h, projectedObstacles);
  }, [level, projectedAnchors, projectedObstacles, viewportSize.height, viewportSize.width]);

  const effectiveOverlayW = viewportSize.width > 0 ? viewportSize.width : 989;
  const effectiveOverlayH = viewportSize.height > 0 ? viewportSize.height : 320;

  return (
    <div ref={hostRef} className="pl-spatial-canvas-host" role="region" aria-label={ariaLabel}>
      {!isFirstFrameReady && (
        <div className="pl-spatial-canvas-loading" role="status">
          <span>{loadingLabel}</span>
        </div>
      )}
      <Canvas
        frameloop="demand"
        shadows={viewportSize.width === 0 || viewportSize.width >= 768 ? 'percentage' : false}
        dpr={[1, 1.5]}
        camera={{
          position: [
            CAMPUS_DEFAULT_CAMERA_POSITION[0],
            CAMPUS_DEFAULT_CAMERA_POSITION[1],
            CAMPUS_DEFAULT_CAMERA_POSITION[2],
          ],
          fov: CAMPUS_CAMERA_FOV,
          near: 0.5,
          far: 1400,
        }}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: false,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: palette.isDark ? 1.0 : 1.04,
        }}
        onCreated={({ gl, invalidate }) => {
          invalidateRef.current = invalidate;
          const canvas = gl.domElement;
          const rawContext = typeof gl.getContext === 'function' ? gl.getContext() : null;
          const contextLost =
            rawContext && typeof rawContext.isContextLost === 'function'
              ? rawContext.isContextLost()
              : false;
          if (contextLost) {
            onWebGLContextLostRef.current();
            return;
          }
          canvasCleanupRef.current?.();
          canvasCleanupRef.current = attachWebGLContextListeners(canvas, {
            onContextLost: () => {
              if (!isUnmountingRef.current) {
                onWebGLContextLostRef.current();
              }
            },
            onContextRestored: () => {
              if (!isUnmountingRef.current) {
                onWebGLContextRestoredRef.current();
              }
            },
            onContextCreationError: () => {
              if (!isUnmountingRef.current) {
                (onRenderStallRef.current ?? onWebGLContextLostRef.current)();
              }
            },
          });
          invalidate();
        }}
      >
        <FirstFrameNotifier onFirstFrame={handleFirstFrame} />
        <DrawCallReporter hostRef={hostRef} />
        <ViewportAspectSync
          viewportWidth={viewportSize.width}
          viewportHeight={viewportSize.height}
        />
        <SceneInvalidator
          level={level}
          selectedBuildingCode={selectedBuildingCode}
          selectedFloorNumber={selectedFloorNumber}
          selectedRoomCode={selectedRoom?.code ?? null}
          highlightedRoomCode={highlightedRoomCode}
          cameraPresetKey={cameraPresetKey}
          buildings={buildings}
          buildingRooms={buildingRooms}
          buildingCounters={buildingCounters}
          floorMapRooms={floorMapRooms}
          desks={desks}
          isDark={palette.isDark}
          language={language}
          viewportWidth={viewportSize.width}
          viewportHeight={viewportSize.height}
        />
        <color attach="background" args={[envPalette.fogColor.getHex()]} />
        <ambientLight intensity={palette.isDark ? 0.42 : 0.26} />
        <directionalLight
          color={envPalette.sunColor}
          position={[58, 78, 52]}
          intensity={palette.isDark ? 1.08 : 1.42}
          castShadow
          shadow-mapSize={[1024, 1024]}
          shadow-bias={-0.0004}
          shadow-normalBias={0.03}
          shadow-camera-left={-76}
          shadow-camera-right={76}
          shadow-camera-top={76}
          shadow-camera-bottom={-76}
          shadow-camera-near={10}
          shadow-camera-far={230}
        />
        <hemisphereLight
          args={[envPalette.hemiSky, envPalette.hemiGround, palette.isDark ? 0.85 : 0.68]}
        />

        <CameraRig
          preset={cameraPreset}
          presetKey={cameraPresetKey}
          allowAspectReframe={true}
          reducedMotion={reducedMotion}
          cameraSignal={cameraSignal}
        />

        <CampusPinProjector
          active={level === 'campus'}
          buildings={buildings}
          selectedBuildingCode={selectedBuildingCode}
          viewportWidth={viewportSize.width}
          viewportHeight={viewportSize.height}
          onProjectionChange={handleProjectionChange}
        />

        <SceneLevelContent
          level={level}
          buildings={buildings}
          selectedBuilding={selectedBuilding}
          selectedBuildingCode={selectedBuildingCode}
          onSelectBuilding={onSelectBuilding}
          selectedFloorNumber={selectedFloorNumber}
          onSelectFloor={onSelectFloor}
          buildingRooms={buildingRooms}
          buildingCounters={buildingCounters}
          floorMapRooms={floorMapRooms}
          highlightedRoomCode={highlightedRoomCode}
          onRoomHover={onRoomHover}
          floorFunctionLabel={floorFunctionLabel}
          floorViewOnly={floorViewOnly}
          selectedRoom={selectedRoom}
          desks={desks}
          selectedDeskId={selectedDeskId}
          activeUserDeskId={activeUserDeskId}
          onSelectRoom={onSelectRoom}
          onSelectDesk={onSelectDesk}
          onSelectCounter={onSelectCounter}
          palette={palette}
          reducedMotion={reducedMotion}
          hasActiveDeskFilter={hasActiveDeskFilter}
          roomLandmarkLabels={roomLandmarkLabels}
          framingScale={framingScale}
        />
      </Canvas>

      {level === 'campus' && labelLayout.placed.length > 0 && (() => {
        const hasSelectedBuilding = Boolean(
          selectedBuildingCode && labelLayout.placed.some((p) => p.code === selectedBuildingCode),
        );
        return (
          <div
            className={`pl-spatial-pin-overlay ${hasSelectedBuilding ? 'has-selected-building' : ''}`.trim()}
            data-testid="campus-pin-overlay"
            data-selected-building={hasSelectedBuilding ? (selectedBuildingCode ?? undefined) : undefined}
          >
            <svg
              className="pl-spatial-pin-leaders"
              viewBox={`0 0 ${effectiveOverlayW} ${effectiveOverlayH}`}
              preserveAspectRatio="none"
              aria-hidden="true"
              focusable="false"
            >
              {labelLayout.placed.map((pin) => {
                const isDimmed = hasSelectedBuilding && !pin.isSelected;
                return (
                  <g key={`leader-${pin.code}`}>
                    <line
                      x1={pin.leaderStartX}
                      y1={pin.leaderStartY}
                      x2={pin.anchorX}
                      y2={pin.anchorY}
                      className={[
                        'pl-spatial-pin-line',
                        pin.powerLinkEnabled ? 'is-active' : 'is-contextual',
                        pin.isSelected ? 'is-selected' : '',
                        isDimmed ? 'is-dimmed' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    />
                    <circle
                      cx={pin.anchorX}
                      cy={pin.anchorY}
                      r={pin.powerLinkEnabled ? 2.8 : 2.1}
                      className={[
                        'pl-spatial-pin-dot',
                        pin.powerLinkEnabled ? 'is-active' : 'is-contextual',
                        pin.isSelected ? 'is-selected' : '',
                        isDimmed ? 'is-dimmed' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    />
                  </g>
                );
              })}
            </svg>
            {labelLayout.placed.map((pin) => {
              const building = buildingByCode.get(pin.code);
              const isDimmed = hasSelectedBuilding && !pin.isSelected;
              const pinAria = building
                ? `${building.code} — ${pickLocalizedName(language, building)}, ${
                    building.powerLinkEnabled
                      ? t.spatial.buildingSummaryPorts(
                          building.availablePortsCount,
                          building.totalDesks,
                        )
                      : t.campus.contextualBuildingBadge
                  }`
                : pin.code;

              return (
                <button
                  key={pin.code}
                  type="button"
                  data-pin-code={pin.code}
                  className={[
                    'pl-spatial-pin',
                    pin.powerLinkEnabled ? 'is-active' : 'is-contextual',
                    pin.isSelected ? 'is-selected' : '',
                    isDimmed ? 'is-dimmed' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{
                    left: `${pin.centerX}px`,
                    top: `${pin.centerY}px`,
                    width: `${pin.width}px`,
                    height: `${pin.height}px`,
                  }}
                  aria-pressed={pin.isSelected}
                  aria-label={pinAria}
                  onClick={() => onSelectBuilding(pin.code)}
                >
                  {pin.powerLinkEnabled && (
                    <span className="pl-spatial-pin-dot-inline" aria-hidden="true" />
                  )}
                  <span className="pl-spatial-pin-code">{pin.code}</span>
                  {pin.powerLinkEnabled && (
                    <span className="pl-spatial-pin-ports pl-tabular">
                      {t.spatial.blueprint.freePortsBadge(pin.availablePortsCount)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        );
      })()}
    </div>
  );
}
