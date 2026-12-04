import { Canvas, extend, useFrame, useStore, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { BuildingCutaway3D } from './BuildingCutaway3D';
import { CampusScene3D } from './CampusScene3D';
import { useSpatialThemePalette } from './campusTheme';
import type {
  CampusBuildingItem,
  CounterFloorItem,
  DeskItem,
  RoomDetailItem,
  RoomFloorItem,
  RoomLandmarkLabels,
  SpatialLevel,
} from './contracts';
import { RoomBlueprint3D } from './RoomBlueprint3D';
import {
  buildCameraPresetKey,
  computeZoomedCameraPosition,
  getCameraPreset,
  type CameraPreset,
} from './spatialCamera';
import { attachWebGLContextListeners } from './webglSupport';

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
  cameraPresetKey,
  buildings,
  buildingRooms,
  buildingCounters,
  desks,
  isDark,
}: {
  readonly level: SpatialLevel;
  readonly selectedBuildingCode: string | null;
  readonly selectedFloorNumber: number | null;
  readonly selectedRoomCode: string | null;
  readonly cameraPresetKey: string;
  readonly buildings: readonly CampusBuildingItem[];
  readonly buildingRooms: readonly RoomFloorItem[];
  readonly buildingCounters: readonly CounterFloorItem[];
  readonly desks: readonly DeskItem[];
  readonly isDark: boolean;
}) {
  const invalidate = useThree((state) => state.invalidate);

  useEffect(() => {
    invalidate();
  }, [
    buildingCounters,
    buildings,
    buildingRooms,
    cameraPresetKey,
    desks,
    invalidate,
    isDark,
    level,
    selectedBuildingCode,
    selectedFloorNumber,
    selectedRoomCode,
  ]);

  return null;
}

function CameraRig({
  preset,
  presetKey,
  reducedMotion,
  cameraSignal,
}: {
  readonly preset: CameraPreset;
  readonly presetKey: string;
  readonly reducedMotion: boolean;
  readonly hasActiveDeskFilter?: boolean;
  readonly roomLandmarkLabels?: RoomLandmarkLabels;
  readonly cameraSignal: CameraControlSignal;
}) {
  const store = useStore();
  const invalidate = useThree((state) => state.invalidate);
  const controlsRef = useRef<OrbitControls | null>(null);
  const desiredPosRef = useRef(new THREE.Vector3(...preset.position));
  const desiredTargetRef = useRef(new THREE.Vector3(...preset.target));
  const isTransitioningRef = useRef(true);
  const prevPresetKeyRef = useRef(presetKey);
  const prevSignalSeqRef = useRef(cameraSignal.seq);

  useEffect(() => {
    const presetChanged = prevPresetKeyRef.current !== presetKey;
    const signalChanged = prevSignalSeqRef.current !== cameraSignal.seq;

    if (presetChanged) {
      prevPresetKeyRef.current = presetKey;
      prevSignalSeqRef.current = cameraSignal.seq;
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
        const [px, py, pz] = preset.position;
        const [tx, ty, tz] = preset.target;
        desiredPosRef.current.set(px, py, pz);
        desiredTargetRef.current.set(tx, ty, tz);
      } else {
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
    }
  }, [cameraSignal, invalidate, preset, presetKey, store]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) {
      return undefined;
    }
    const handleStart = (): void => {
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
        const alpha = 1 - Math.exp(-8 * Math.min(delta, 0.1));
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

  return (
    <OrbitControlsElement
      ref={controlsRef}
      args={orbitArgs}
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
}) {
  const invalidate = useThree((state) => state.invalidate);

  return (
    <>
      {level === 'campus' && (
        <CampusScene3D
          buildings={buildings}
          selectedBuildingCode={selectedBuildingCode}
          onSelectBuilding={onSelectBuilding}
          palette={palette}
          reducedMotion={reducedMotion}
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
          palette={palette}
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
  const palette = useSpatialThemePalette();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasCleanupRef = useRef<(() => void) | null>(null);
  const invalidateRef = useRef<(() => void) | null>(null);
  const onWebGLContextLostRef = useRef(onWebGLContextLost);
  const onWebGLContextRestoredRef = useRef(onWebGLContextRestored);
  const onRenderStallRef = useRef(onRenderStall);
  const [isFirstFrameReady, setIsFirstFrameReady] = useState(false);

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

    const handleCreationError = (event: Event): void => {
      event.preventDefault();
      (onRenderStallRef.current ?? onWebGLContextLostRef.current)();
    };
    hostEl.addEventListener('webglcontextcreationerror', handleCreationError, true);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(() => {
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

  useEffect(() => {
    return () => {
      canvasCleanupRef.current?.();
      canvasCleanupRef.current = null;
      invalidateRef.current = null;
    };
  }, []);

  const selectedBuilding = useMemo(
    () => buildings.find((item) => item.code === selectedBuildingCode) ?? null,
    [buildings, selectedBuildingCode],
  );

  const hasSelectedBuilding = selectedBuilding !== null;
  const buildingMapX = selectedBuilding?.mapX ?? null;
  const buildingMapZ = selectedBuilding?.mapZ ?? null;
  const buildingFloors = selectedBuilding?.floors ?? null;
  const hasSelectedRoom = selectedRoom !== null;

  const cameraPresetKey = buildCameraPresetKey(
    level,
    selectedBuilding,
    selectedFloorNumber,
    selectedRoom,
  );

  const cameraPreset = useMemo(
    () =>
      getCameraPreset({
        level,
        hasSelectedBuilding,
        buildingMapX,
        buildingMapZ,
        buildingFloors,
        selectedFloorNumber,
        hasSelectedRoom,
      }),
    [
      level,
      hasSelectedBuilding,
      buildingMapX,
      buildingMapZ,
      buildingFloors,
      selectedFloorNumber,
      hasSelectedRoom,
    ],
  );

  return (
    <div ref={hostRef} className="pl-spatial-canvas-host" role="region" aria-label={ariaLabel}>
      {!isFirstFrameReady && (
        <div className="pl-spatial-canvas-loading" role="status">
          <span>{loadingLabel}</span>
        </div>
      )}
      <Canvas
        frameloop="demand"
        shadows
        dpr={[1, 1.5]}
        camera={{ position: [0, 58, 72], fov: 42, near: 0.5, far: 400 }}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: false,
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
            onContextLost: () => onWebGLContextLostRef.current(),
            onContextRestored: () => onWebGLContextRestoredRef.current(),
            onContextCreationError: () =>
              (onRenderStallRef.current ?? onWebGLContextLostRef.current)(),
          });
          invalidate();
        }}
      >
        <FirstFrameNotifier onFirstFrame={handleFirstFrame} />
        <SceneInvalidator
          level={level}
          selectedBuildingCode={selectedBuildingCode}
          selectedFloorNumber={selectedFloorNumber}
          selectedRoomCode={selectedRoom?.code ?? null}
          cameraPresetKey={cameraPresetKey}
          buildings={buildings}
          buildingRooms={buildingRooms}
          buildingCounters={buildingCounters}
          desks={desks}
          isDark={palette.isDark}
        />
        <color attach="background" args={[palette.bgCanvas.getHex()]} />
        <ambientLight intensity={palette.isDark ? 0.65 : 0.78} />
        <directionalLight
          position={[48, 74, 38]}
          intensity={palette.isDark ? 0.95 : 1.15}
          castShadow
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
        />
        <hemisphereLight args={[palette.bgSurface, palette.bgSubtle, 0.45]} />

        <CameraRig
          preset={cameraPreset}
          presetKey={cameraPresetKey}
          reducedMotion={reducedMotion}
          cameraSignal={cameraSignal}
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
        />
      </Canvas>
    </div>
  );
}
