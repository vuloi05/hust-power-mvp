import { useFrame, type ThreeEvent } from '@react-three/fiber';
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import * as THREE from 'three';
import { useI18n } from '../../i18n';
import {
  getBuildingArchitecturalPalette,
  rgbColor,
  type SpatialThemePalette,
} from './campusTheme';
import type {
  CampusBuildingItem,
  CounterFloorItem,
  RoomFloorItem,
} from './contracts';
import {
  createCampusSignTexture,
  createFloorSignTexture,
  createSpatialTextureBundle,
  mountCanvasTextureWithFontRefresh,
} from './spatialTextures';

export interface BuildingCutaway3DProps {
  readonly building: CampusBuildingItem | null;
  readonly selectedFloorNumber: number | null;
  readonly onSelectFloor: (floorNumber: number) => void;
  readonly buildingRooms: readonly RoomFloorItem[];
  readonly buildingCounters: readonly CounterFloorItem[];
  readonly onSelectRoom: (roomCode: string) => void;
  readonly onSelectCounter?: (counterId: number) => void;
  readonly floorLabel?: (floorNumber: number) => string;
  readonly palette: SpatialThemePalette;
  readonly onInvalidate?: () => void;
}

export interface CutawayFloorDimensions {
  readonly width: number;
  readonly depth: number;
  readonly offsetZ: number;
  readonly isTowerFloor: boolean;
}

const FLOOR_SPACING_Y = 2.4;
const FLOOR_CUTAWAY_GAP = 1.1;
const DOCK_SLOT_COUNT = 5;
const FLOOR_BADGE_INITIAL_ROTATION = [-0.22, 0.60, 0.12] as const;
const MINI_DESK_OFFSETS: readonly (readonly [number, number])[] = [
  [-0.24, -0.22],
  [0.24, -0.22],
  [-0.24, 0.22],
  [0.24, 0.22],
];

const BuildingInvalidateContext = createContext<(() => void) | undefined>(undefined);

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeCutawayFloorDimensions(
  buildingCode: string,
  floorNumber: number,
  slabW: number,
  slabD: number,
): CutawayFloorDimensions {
  const code = buildingCode.trim().toUpperCase();
  if (code === 'TQB' && floorNumber >= 6) {
    return {
      width: round2(slabW * 0.62),
      depth: round2(slabD * 0.58),
      offsetZ: round2(slabD * 0.04),
      isTowerFloor: true,
    };
  }
  if (code === 'D8' && floorNumber >= 4) {
    return {
      width: round2(slabW * 0.88),
      depth: round2(slabD * 0.8),
      offsetZ: 0,
      isTowerFloor: true,
    };
  }
  return {
    width: round2(slabW),
    depth: round2(slabD),
    offsetZ: 0,
    isTowerFloor: false,
  };
}

export interface CutawayRoomLayoutItem {
  readonly room: RoomFloorItem;
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly row: number;
  readonly col: number;
}

export function computeCutawayFloorRoomPlacements(
  roomsOnFloor: readonly RoomFloorItem[],
  dimsWidth: number,
  dimsDepth: number,
): readonly CutawayRoomLayoutItem[] {
  const count = roomsOnFloor.length;
  if (count === 0) {
    return [];
  }
  const rows = count <= 5 ? 1 : 2;
  const cols = rows === 1 ? count : Math.ceil(count / 2);
  const gapX = rows === 1 ? 0.36 : 0.24;
  const usableW = Math.max(4, dimsWidth - (rows === 1 ? 3.8 : 3.0));
  const roomW = Math.min(3.4, Math.max(1.05, (usableW - Math.max(0, cols - 1) * gapX) / cols));
  const roomD =
    rows === 1
      ? Math.max(2.0, dimsDepth * 0.42)
      : Math.max(1.3, Math.min(2.35, (dimsDepth - 2.4) * 0.44));

  return roomsOnFloor.map((room, idx) => {
    const row = rows === 1 ? 0 : Math.floor(idx / cols);
    const col = rows === 1 ? idx : idx % cols;
    const rowCols = rows === 1 ? count : row === 0 ? cols : count - cols;
    const rowSpan = rowCols * roomW + Math.max(0, rowCols - 1) * gapX;
    const xCenterOffset = rows === 1 ? 0.5 : 0;
    const x = -rowSpan * 0.5 + roomW * 0.5 + col * (roomW + gapX) + xCenterOffset;
    const z =
      rows === 1
        ? -dimsDepth * 0.13
        : row === 0
          ? -(roomD * 0.55 + 0.42)
          : roomD * 0.55 - 0.12;

    return {
      room,
      x: round2(x),
      z: round2(z),
      width: round2(roomW),
      depth: round2(roomD),
      row,
      col,
    };
  });
}

function CutawayFloorMiniDesks({
  placements,
  baseGeo,
  baseMat,
  topGeo,
  topMat,
}: {
  readonly placements: readonly CutawayRoomLayoutItem[];
  readonly baseGeo: THREE.BufferGeometry;
  readonly baseMat: THREE.Material;
  readonly topGeo: THREE.BufferGeometry;
  readonly topMat: THREE.Material;
}) {
  const baseInstRef = useRef<THREE.InstancedMesh>(null);
  const topInstRef = useRef<THREE.InstancedMesh>(null);
  const totalInstances = placements.length * MINI_DESK_OFFSETS.length;

  useLayoutEffect(() => {
    const baseMesh = baseInstRef.current;
    const topMesh = topInstRef.current;
    if (!baseMesh || !topMesh || totalInstances === 0) {
      return;
    }
    const matrix = new THREE.Matrix4();
    const scaleX = placements[0] ? Math.min(1, placements[0].width / 2.2) : 1;
    const scaleZ = placements[0] ? Math.min(1, placements[0].depth / 2.2) : 1;
    let instanceIdx = 0;
    for (const item of placements) {
      for (const [dxFactor, dzFactor] of MINI_DESK_OFFSETS) {
        const wx = item.x + item.width * dxFactor;
        const wz = item.z + item.depth * dzFactor;
        matrix.makeScale(scaleX, 1, scaleZ);
        matrix.setPosition(wx, 0.34, wz);
        if (typeof baseMesh.setMatrixAt === 'function') {
          baseMesh.setMatrixAt(instanceIdx, matrix);
        }
        matrix.setPosition(wx, 0.47, wz);
        if (typeof topMesh.setMatrixAt === 'function') {
          topMesh.setMatrixAt(instanceIdx, matrix);
        }
        instanceIdx += 1;
      }
    }
    if (baseMesh.instanceMatrix) {
      baseMesh.instanceMatrix.needsUpdate = true;
    }
    if (topMesh.instanceMatrix) {
      topMesh.instanceMatrix.needsUpdate = true;
    }
    if (typeof baseMesh.computeBoundingSphere === 'function') {
      baseMesh.computeBoundingSphere();
    }
    if (typeof topMesh.computeBoundingSphere === 'function') {
      topMesh.computeBoundingSphere();
    }
  }, [placements, totalInstances]);

  if (totalInstances === 0) {
    return null;
  }

  return (
    <group name="cutaway-mini-desks-instanced">
      <instancedMesh
        ref={baseInstRef}
        args={[baseGeo, baseMat, totalInstances]}
      />
      <instancedMesh
        ref={topInstRef}
        args={[topGeo, topMat, totalInstances]}
      />
    </group>
  );
}

function getPodiumTransitionFloor(buildingCode: string): number | null {
  const code = buildingCode.trim().toUpperCase();
  if (code === 'TQB') {
    return 5;
  }
  if (code === 'D8') {
    return 3;
  }
  return null;
}

function CutawaySignPlate({
  title,
  subtitle,
  position,
  rotation = [0, 0, 0],
  scale = [1, 1, 1],
  bgColor,
  fgColor,
  borderColor,
  geometry,
  isFloorBadge = false,
  faceCamera = false,
}: {
  readonly title: string;
  readonly subtitle: string | null;
  readonly position: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number];
  readonly scale?: readonly [number, number, number];
  readonly bgColor: THREE.Color;
  readonly fgColor: THREE.Color;
  readonly borderColor: THREE.Color;
  readonly geometry: THREE.PlaneGeometry;
  readonly isFloorBadge?: boolean;
  readonly faceCamera?: boolean;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const invalidate = useContext(BuildingInvalidateContext);
  const bgStyle = bgColor.getStyle();
  const fgStyle = fgColor.getStyle();
  const borderStyle = borderColor.getStyle();

  useEffect(() => {
    const mat = matRef.current;
    if (!mat) {
      return undefined;
    }
    return mountCanvasTextureWithFontRefresh(
      mat,
      () =>
        isFloorBadge
          ? createFloorSignTexture(title, bgStyle, fgStyle, borderStyle)
          : createCampusSignTexture(title, subtitle, bgStyle, fgStyle, borderStyle),
      invalidate,
    );
  }, [bgStyle, borderStyle, fgStyle, invalidate, isFloorBadge, subtitle, title]);

  useFrame(({ camera }) => {
    if (faceCamera && meshRef.current?.quaternion && camera?.quaternion) {
      meshRef.current.quaternion.copy(camera.quaternion);
    }
  });

  return (
    <mesh
      ref={meshRef}
      position={position}
      rotation={rotation}
      scale={scale}
      geometry={geometry}
    >
      <meshBasicMaterial
        ref={matRef}
        transparent={!isFloorBadge}
        alphaTest={isFloorBadge ? 0.5 : 0}
        opacity={isFloorBadge ? 1.0 : 0.96}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

export function BuildingCutaway3D({
  building,
  selectedFloorNumber,
  onSelectFloor,
  buildingRooms,
  buildingCounters,
  onSelectRoom,
  onSelectCounter,
  floorLabel,
  palette,
  onInvalidate,
}: BuildingCutaway3DProps) {
  const { t } = useI18n();
  const resolveFloorLabel = floorLabel ?? t.spatial.controls.floorChipLabel;
  const buildingCode = building?.code ?? 'D9';
  const textures = useMemo(
    () => createSpatialTextureBundle(palette.isDark),
    [palette.isDark],
  );
  const archPalette = useMemo(
    () => getBuildingArchitecturalPalette(buildingCode, palette.isDark),
    [buildingCode, palette.isDark],
  );

  const floorCount = Math.max(1, Math.min(12, building?.floors ?? 5));
  const slabW = Math.min(22, Math.max(12, building?.footprintW ?? 16));
  const slabD = Math.min(14, Math.max(8, building?.footprintD ?? 9));
  const hasCutawayGap =
    selectedFloorNumber !== null && selectedFloorNumber < floorCount;
  const totalStructureHeight =
    floorCount * FLOOR_SPACING_Y + (hasCutawayGap ? FLOOR_CUTAWAY_GAP : 0) + 0.8;

  const podiumTransitionFloor = getPodiumTransitionFloor(buildingCode);
  const hasSteppedTower =
    podiumTransitionFloor !== null && floorCount > podiumTransitionFloor;
  const towerDims = computeCutawayFloorDimensions(
    buildingCode,
    floorCount,
    slabW,
    slabD,
  );
  const podiumHeight =
    podiumTransitionFloor !== null
      ? podiumTransitionFloor * FLOOR_SPACING_Y +
        (selectedFloorNumber !== null && podiumTransitionFloor > selectedFloorNumber
          ? FLOOR_CUTAWAY_GAP
          : 0)
      : totalStructureHeight;

  const resources = useMemo(() => {
    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const floorLabelGeo = new THREE.PlaneGeometry(3.2, 1.6);
    const counterLabelGeo = new THREE.PlaneGeometry(2.15, 0.7);
    const roomLabelGeo = new THREE.PlaneGeometry(2.05, 0.64);
    const counterBaseGeo = new THREE.BoxGeometry(2.85, 0.84, 1.28);
    const counterKickGeo = new THREE.BoxGeometry(2.74, 0.12, 1.18);
    const counterTopGeo = new THREE.BoxGeometry(3.04, 0.09, 1.44);
    const dockCabinetGeo = new THREE.BoxGeometry(1.42, 1.38, 0.62);
    const dockBayGeo = new THREE.BoxGeometry(1.22, 0.78, 0.08);
    const dockSlotGeo = new THREE.BoxGeometry(0.18, 0.28, 0.12);
    const batteryUnitGeo = new THREE.BoxGeometry(0.14, 0.24, 0.16);
    const dockHeaderLedGeo = new THREE.BoxGeometry(1.16, 0.06, 0.08);
    const mullionPostGeo = new THREE.BoxGeometry(0.08, 0.68, 0.08);
    const miniDeskTopGeo = new THREE.BoxGeometry(0.38, 0.06, 0.28);
    const miniDeskBaseGeo = new THREE.BoxGeometry(0.32, 0.2, 0.22);

    const courtyardMat = new THREE.MeshStandardMaterial({
      color: archPalette.stone,
      map: textures.plazaStoneTex,
      roughness: 0.9,
    });
    const plinthMat = new THREE.MeshStandardMaterial({
      color: archPalette.stone,
      roughness: 0.82,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: archPalette.trim,
      roughness: 0.48,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      color: archPalette.wall,
      roughness: 0.74,
    });
    const parapetMat = new THREE.MeshStandardMaterial({
      color: archPalette.parapet,
      roughness: 0.64,
    });
    const stairCoreMat = new THREE.MeshStandardMaterial({
      color: archPalette.stone,
      roughness: 0.78,
      transparent: true,
      opacity: 0.84,
    });
    const rearGlassMat = new THREE.MeshStandardMaterial({
      color: archPalette.glass,
      map: textures.glassCurtainFacadeTex,
      transparent: true,
      opacity: 0.36,
      roughness: 0.22,
    });
    const balustradeGlassMat = new THREE.MeshStandardMaterial({
      color: archPalette.glass,
      transparent: true,
      opacity: 0.3,
      roughness: 0.18,
    });
    const slabMat = new THREE.MeshStandardMaterial({
      color: palette.isDark ? rgbColor(78, 96, 124) : rgbColor(244, 242, 236),
      map: textures.terrazzoFloorTex,
      roughness: 0.74,
    });
    const selectedSlabMat = new THREE.MeshStandardMaterial({
      color: archPalette.wall.clone().lerp(palette.brandPrimary, 0.18),
      map: textures.terrazzoFloorTex,
      roughness: 0.68,
    });
    const selectedRimMat = new THREE.MeshStandardMaterial({
      color: palette.brandPrimary,
      roughness: 0.42,
    });
    const woodMat = new THREE.MeshStandardMaterial({
      color: palette.isDark ? rgbColor(178, 138, 98) : rgbColor(232, 198, 152),
      map: textures.woodDeskTex,
      roughness: 0.56,
    });
    const statusReadyMat = new THREE.MeshStandardMaterial({
      color: palette.powerbankReady,
      roughness: 0.42,
    });
    const statusMaintMat = new THREE.MeshStandardMaterial({
      color: palette.maintenance,
      roughness: 0.46,
    });
    const statusFreeMat = new THREE.MeshStandardMaterial({
      color: palette.outletAvailable,
      roughness: 0.45,
    });
    const statusBusyMat = new THREE.MeshStandardMaterial({
      color: palette.outletInUse,
      roughness: 0.48,
    });
    const roomFreeGlassMat = new THREE.MeshStandardMaterial({
      color: palette.outletAvailable,
      transparent: true,
      opacity: 0.24,
      roughness: 0.34,
    });
    const roomBusyGlassMat = new THREE.MeshStandardMaterial({
      color: palette.outletInUse,
      transparent: true,
      opacity: 0.24,
      roughness: 0.34,
    });
    const dockBayMat = new THREE.MeshStandardMaterial({
      color: palette.isDark ? palette.bgCanvas : palette.borderStrong,
      roughness: 0.65,
    });
    const dockActiveGlowMat = new THREE.MeshStandardMaterial({
      color: palette.powerbankReady,
      emissive: palette.powerbankReady,
      emissiveIntensity: 0.72,
      roughness: 0.25,
    });
    const dockIdleMat = new THREE.MeshStandardMaterial({
      color: palette.borderControl,
      roughness: 0.68,
    });
    const dockEmptyGlowMat = new THREE.MeshStandardMaterial({
      color: palette.maintenance,
      emissive: palette.maintenance,
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });

    const geometries: THREE.BufferGeometry[] = [
      unitBoxGeo,
      floorLabelGeo,
      counterLabelGeo,
      roomLabelGeo,
      counterBaseGeo,
      counterKickGeo,
      counterTopGeo,
      dockCabinetGeo,
      dockBayGeo,
      dockSlotGeo,
      batteryUnitGeo,
      dockHeaderLedGeo,
      mullionPostGeo,
      miniDeskTopGeo,
      miniDeskBaseGeo,
    ];

    const materials: THREE.Material[] = [
      courtyardMat,
      plinthMat,
      trimMat,
      wallMat,
      parapetMat,
      stairCoreMat,
      rearGlassMat,
      balustradeGlassMat,
      slabMat,
      selectedSlabMat,
      selectedRimMat,
      woodMat,
      statusReadyMat,
      statusMaintMat,
      statusFreeMat,
      statusBusyMat,
      roomFreeGlassMat,
      roomBusyGlassMat,
      dockBayMat,
      dockActiveGlowMat,
      dockIdleMat,
      dockEmptyGlowMat,
    ];

    return {
      unitBoxGeo,
      floorLabelGeo,
      counterLabelGeo,
      roomLabelGeo,
      counterBaseGeo,
      counterKickGeo,
      counterTopGeo,
      dockCabinetGeo,
      dockBayGeo,
      dockSlotGeo,
      batteryUnitGeo,
      dockHeaderLedGeo,
      mullionPostGeo,
      miniDeskTopGeo,
      miniDeskBaseGeo,
      courtyardMat,
      plinthMat,
      trimMat,
      wallMat,
      parapetMat,
      stairCoreMat,
      rearGlassMat,
      balustradeGlassMat,
      slabMat,
      selectedSlabMat,
      selectedRimMat,
      woodMat,
      statusReadyMat,
      statusMaintMat,
      statusFreeMat,
      statusBusyMat,
      roomFreeGlassMat,
      roomBusyGlassMat,
      dockBayMat,
      dockActiveGlowMat,
      dockIdleMat,
      dockEmptyGlowMat,
      dispose: () => {
        for (const geo of geometries) {
          geo.dispose();
        }
        for (const mat of materials) {
          mat.dispose();
        }
      },
    };
  }, [archPalette, palette, textures]);

  useEffect(() => {
    return () => {
      resources.dispose();
    };
  }, [resources]);

  useEffect(() => {
    return () => {
      textures.dispose();
    };
  }, [textures]);

  const floorNumbers = Array.from({ length: floorCount }, (_, index) => index + 1);
  const podiumColumnOffsets: readonly (readonly [number, number])[] = [
    [-slabW * 0.46, -slabD * 0.44],
    [slabW * 0.46, -slabD * 0.44],
    [-slabW * 0.46, slabD * 0.44],
    [slabW * 0.46, slabD * 0.44],
    [0, -slabD * 0.44],
  ];
  const towerColumnOffsets: readonly (readonly [number, number])[] = hasSteppedTower
    ? [
        [-towerDims.width * 0.45, towerDims.offsetZ - towerDims.depth * 0.43],
        [towerDims.width * 0.45, towerDims.offsetZ - towerDims.depth * 0.43],
        [-towerDims.width * 0.45, towerDims.offsetZ + towerDims.depth * 0.43],
        [towerDims.width * 0.45, towerDims.offsetZ + towerDims.depth * 0.43],
      ]
    : [];

  const topCrownY =
    (floorCount - 1) * FLOOR_SPACING_Y +
    (selectedFloorNumber !== null && floorCount > selectedFloorNumber
      ? FLOOR_CUTAWAY_GAP
      : 0) +
    0.35 +
    1.85;

  return (
    <BuildingInvalidateContext.Provider value={onInvalidate}>
      <group name={`building-cutaway-${buildingCode}`} userData={{ buildingCode }}>
        {/* Architectural Courtyard Base Plinth & Accent Rim (No gridHelper) */}
        <mesh
          position={[0, -0.05, 0]}
          scale={[slabW + 12, 0.1, slabD + 12]}
          geometry={resources.unitBoxGeo}
          material={resources.courtyardMat}
          receiveShadow
        />
        <mesh
          position={[0, 0.06, 0]}
          scale={[slabW + 1.5, 0.14, slabD + 1.5]}
          geometry={resources.unitBoxGeo}
          material={resources.plinthMat}
          receiveShadow
        />
        <mesh
          position={[0, 0.15, 0]}
          scale={[slabW + 1.65, 0.05, slabD + 1.65]}
          geometry={resources.unitBoxGeo}
          material={resources.trimMat}
        />

        {/* Podium Structural Columns */}
        {podiumColumnOffsets.map(([cx, cz], idx) => (
          <mesh
            key={`podium-col-${idx}`}
            position={[cx, podiumHeight * 0.5, cz]}
            scale={[0.42, podiumHeight, 0.42]}
            geometry={resources.unitBoxGeo}
            material={resources.parapetMat}
            castShadow
          />
        ))}

        {/* Tower Structural Columns when Building Steps Inward (TQB / D8) */}
        {towerColumnOffsets.map(([cx, cz], idx) => (
          <mesh
            key={`tower-col-${idx}`}
            position={[cx, totalStructureHeight * 0.5, cz]}
            scale={[0.38, totalStructureHeight, 0.38]}
            geometry={resources.unitBoxGeo}
            material={resources.wallMat}
            castShadow
          />
        ))}

        {/* Vertical Stair & Elevator Core */}
        <mesh
          name="stair-core"
          position={[
            hasSteppedTower ? -towerDims.width * 0.43 : -slabW * 0.43,
            totalStructureHeight * 0.5,
            hasSteppedTower ? towerDims.offsetZ : 0,
          ]}
          scale={[
            1.55,
            totalStructureHeight,
            (hasSteppedTower ? towerDims.depth : slabD) * 0.58,
          ]}
          geometry={resources.unitBoxGeo}
          material={resources.stairCoreMat}
          castShadow
          receiveShadow
        />

        {/* Translucent Rear Glazed Curtain Wall */}
        {hasSteppedTower ? (
          <>
            <mesh
              name="rear-curtain-glass-podium"
              position={[0, podiumHeight * 0.5, -slabD * 0.48]}
              scale={[slabW - 0.6, Math.max(1, podiumHeight - 0.5), 0.14]}
              geometry={resources.unitBoxGeo}
              material={resources.rearGlassMat}
            />
            <mesh
              name="rear-curtain-glass-tower"
              position={[
                0,
                podiumHeight + (totalStructureHeight - podiumHeight) * 0.5,
                towerDims.offsetZ - towerDims.depth * 0.48,
              ]}
              scale={[
                towerDims.width - 0.5,
                Math.max(1, totalStructureHeight - podiumHeight - 0.4),
                0.14,
              ]}
              geometry={resources.unitBoxGeo}
              material={resources.rearGlassMat}
            />
          </>
        ) : (
          <mesh
            name="rear-curtain-glass"
            position={[0, totalStructureHeight * 0.5, -slabD * 0.48]}
            scale={[slabW - 0.6, totalStructureHeight - 0.6, 0.14]}
            geometry={resources.unitBoxGeo}
            material={resources.rearGlassMat}
          />
        )}

        {/* Rooftop Mechanical Crown & Cornice Matching Level 1 */}
        <group
          position={[0, topCrownY, towerDims.offsetZ]}
          name="rooftop-crown"
        >
          <mesh
            position={[0, 0, 0]}
            scale={[towerDims.width + 0.5, 0.18, towerDims.depth + 0.5]}
            geometry={resources.unitBoxGeo}
            material={resources.trimMat}
            castShadow
          />
          <mesh
            position={[0, 0.16, 0]}
            scale={[towerDims.width + 0.25, 0.16, towerDims.depth + 0.25]}
            geometry={resources.unitBoxGeo}
            material={resources.parapetMat}
            castShadow
          />
          <mesh
            position={[-towerDims.width * 0.12, 0.48, -towerDims.depth * 0.08]}
            scale={[towerDims.width * 0.42, 0.52, towerDims.depth * 0.46]}
            geometry={resources.unitBoxGeo}
            material={resources.wallMat}
            castShadow
          />
          <mesh
            position={[towerDims.width * 0.22, 0.38, -towerDims.depth * 0.12]}
            scale={[1.4, 0.34, 1.1]}
            geometry={resources.unitBoxGeo}
            material={resources.parapetMat}
            castShadow
          />
        </group>

        {floorNumbers.map((floorNum) => {
          const isSelectedFloor = floorNum === selectedFloorNumber;
          const dims = computeCutawayFloorDimensions(
            buildingCode,
            floorNum,
            slabW,
            slabD,
          );
          const isPodiumTransition = floorNum === podiumTransitionFloor && hasSteppedTower;
          const roomsOnFloor = buildingRooms.filter(
            (room) => room.floorNumber === floorNum,
          );
          const countersOnFloor = buildingCounters.filter(
            (counter) => counter.floorNumber === floorNum,
          );

          const cutawayOffset =
            selectedFloorNumber !== null && floorNum > selectedFloorNumber
              ? FLOOR_CUTAWAY_GAP
              : 0;
          const floorY = (floorNum - 1) * FLOOR_SPACING_Y + cutawayOffset + 0.35;

          const handleFloorClick = (event: ThreeEvent<MouseEvent>): void => {
            event.stopPropagation();
            onSelectFloor(floorNum);
          };

          const mullionCount = Math.max(3, Math.round(dims.width / 3.2));
          const mullionXs = Array.from({ length: mullionCount }, (_, i) => {
            if (mullionCount === 1) {
              return 0;
            }
            return -dims.width * 0.44 + (i / (mullionCount - 1)) * (dims.width * 0.88);
          });

          return (
            <group
              key={floorNum}
              position={[0, floorY, dims.offsetZ]}
              name={`floor-${floorNum}`}
              userData={{
                floorNumber: floorNum,
                floorWidth: dims.width,
                floorDepth: dims.depth,
                floorTier: dims.isTowerFloor ? 'tower' : 'podium',
              }}
            >
              {/* Terrazzo Floor Slab */}
              <mesh
                onClick={handleFloorClick}
                scale={[dims.width, 0.28, dims.depth]}
                geometry={resources.unitBoxGeo}
                material={isSelectedFloor ? resources.selectedSlabMat : resources.slabMat}
                castShadow
                receiveShadow
              />

              {/* Architectural Floor Edge Beam & Spandrel (below terrazzo top face so slab stays crisp) */}
              <mesh
                position={[0, -0.02, 0]}
                scale={[dims.width + 0.24, 0.24, dims.depth + 0.24]}
                geometry={resources.unitBoxGeo}
                material={resources.wallMat}
              />

              {/* Crisp Crimson Perimeter Rim around Selected Floor Slab */}
              {isSelectedFloor && (
                <group name={`selected-floor-rim-${floorNum}`}>
                  <mesh
                    position={[0, 0.155, dims.depth * 0.5 + 0.04]}
                    scale={[dims.width + 0.28, 0.06, 0.16]}
                    geometry={resources.unitBoxGeo}
                    material={resources.selectedRimMat}
                  />
                  <mesh
                    position={[0, 0.155, -dims.depth * 0.5 - 0.04]}
                    scale={[dims.width + 0.28, 0.06, 0.16]}
                    geometry={resources.unitBoxGeo}
                    material={resources.selectedRimMat}
                  />
                  <mesh
                    position={[-dims.width * 0.5 - 0.04, 0.155, 0]}
                    scale={[0.16, 0.06, dims.depth + 0.08]}
                    geometry={resources.unitBoxGeo}
                    material={resources.selectedRimMat}
                  />
                  <mesh
                    position={[dims.width * 0.5 + 0.04, 0.155, 0]}
                    scale={[0.16, 0.06, dims.depth + 0.08]}
                    geometry={resources.unitBoxGeo}
                    material={resources.selectedRimMat}
                  />
                </group>
              )}

              {/* Glazed Balustrade Front & Side Rims with Mullion Posts */}
              <mesh
                position={[0, 0.52, dims.depth * 0.5 - 0.04]}
                scale={[dims.width - 0.16, 0.66, 0.06]}
                geometry={resources.unitBoxGeo}
                material={resources.balustradeGlassMat}
              />
              <mesh
                position={[0, 0.86, dims.depth * 0.5 - 0.04]}
                scale={[dims.width + 0.04, 0.06, 0.1]}
                geometry={resources.unitBoxGeo}
                material={resources.parapetMat}
              />
              <mesh
                position={[-dims.width * 0.5 + 0.04, 0.52, 0]}
                scale={[0.06, 0.66, dims.depth - 0.16]}
                geometry={resources.unitBoxGeo}
                material={resources.balustradeGlassMat}
              />
              <mesh
                position={[dims.width * 0.5 - 0.04, 0.52, 0]}
                scale={[0.06, 0.66, dims.depth - 0.16]}
                geometry={resources.unitBoxGeo}
                material={resources.balustradeGlassMat}
              />
              {mullionXs.map((mx, idx) => (
                <mesh
                  key={`mullion-${floorNum}-${idx}`}
                  position={[mx, 0.52, dims.depth * 0.5 - 0.04]}
                  geometry={resources.mullionPostGeo}
                  material={resources.parapetMat}
                />
              ))}

              {/* Stepped Podium Terrace Parapet Rim */}
              {isPodiumTransition && (
                <mesh
                  position={[0, 0.24, 0]}
                  scale={[dims.width + 0.42, 0.14, dims.depth + 0.42]}
                  geometry={resources.unitBoxGeo}
                  material={resources.trimMat}
                />
              )}

              {/* Floor Label Tag */}
              <CutawaySignPlate
                title={resolveFloorLabel(floorNum)}
                subtitle={null}
                position={[dims.width * 0.5 + 1.85, 0.85, dims.depth * 0.34]}
                rotation={FLOOR_BADGE_INITIAL_ROTATION}
                bgColor={isSelectedFloor ? palette.brandPrimary : palette.bgSurface}
                fgColor={isSelectedFloor ? palette.textInverse : palette.textPrimary}
                borderColor={isSelectedFloor ? palette.textInverse : palette.borderStrong}
                geometry={resources.floorLabelGeo}
                isFloorBadge
                faceCamera
              />

              {/* 100W Power Bank Lending Counters with Glowing Charging Dock Slots */}
              {countersOnFloor.map((counter, idx) => {
                const offsetX = Math.max(
                  -dims.width * 0.34,
                  Math.min(dims.width * 0.34, -dims.width * 0.22 + idx * 4.2),
                );
                const hasStock = counter.availableBatteries > 0;
                const litSlotCount = hasStock
                  ? Math.min(
                      DOCK_SLOT_COUNT,
                      Math.max(
                        1,
                        Math.round(
                          (counter.availableBatteries /
                            Math.max(1, counter.totalBatteries)) *
                            DOCK_SLOT_COUNT,
                        ),
                      ),
                    )
                  : 0;
                const handleCounterClick = (event: ThreeEvent<MouseEvent>): void => {
                  event.stopPropagation();
                  if (onSelectCounter) {
                    onSelectCounter(counter.id);
                  } else {
                    onSelectFloor(floorNum);
                  }
                };
                return (
                  <group
                    key={counter.id}
                    position={[offsetX, 0.2, dims.depth * 0.2]}
                    onClick={handleCounterClick}
                    name={`lending-counter-${counter.code}`}
                    userData={{ counterCode: counter.code }}
                  >
                    {/* Kick plinth */}
                    <mesh
                      position={[0, 0.06, 0]}
                      geometry={resources.counterKickGeo}
                      material={resources.parapetMat}
                    />
                    {/* Counter front body */}
                    <mesh
                      position={[0, 0.5, 0]}
                      geometry={resources.counterBaseGeo}
                      material={
                        hasStock ? resources.statusReadyMat : resources.statusMaintMat
                      }
                      castShadow
                    />
                    {/* Warm oak counter top */}
                    <mesh
                      position={[0, 0.96, 0]}
                      geometry={resources.counterTopGeo}
                      material={resources.woodMat}
                    />
                    {/* 100W Charging dock cabinet + recessed charging bay */}
                    <group position={[1.08, 0.69, -0.92]}>
                      <mesh
                        geometry={resources.dockCabinetGeo}
                        material={resources.parapetMat}
                        castShadow
                      />
                      <mesh
                        position={[0, 0.04, 0.3]}
                        geometry={resources.dockBayGeo}
                        material={resources.dockBayMat}
                      />
                      <mesh
                        position={[0, 0.52, 0.3]}
                        geometry={resources.dockHeaderLedGeo}
                        material={
                          hasStock ? resources.dockActiveGlowMat : resources.dockEmptyGlowMat
                        }
                      />
                      {Array.from({ length: DOCK_SLOT_COUNT }, (_, slotIdx) => {
                        const slotX = (slotIdx - (DOCK_SLOT_COUNT - 1) * 0.5) * 0.23;
                        const isLit = slotIdx < litSlotCount;
                        return (
                          <group
                            key={`dock-slot-${counter.id}-${slotIdx}`}
                            position={[slotX, 0.04, 0.34]}
                          >
                            <mesh
                              geometry={resources.dockSlotGeo}
                              material={
                                isLit
                                  ? resources.dockActiveGlowMat
                                  : hasStock
                                    ? resources.dockIdleMat
                                    : resources.dockEmptyGlowMat
                              }
                            />
                            {isLit && (
                              <mesh
                                position={[0, 0, 0.06]}
                                geometry={resources.batteryUnitGeo}
                                material={resources.dockActiveGlowMat}
                              />
                            )}
                          </group>
                        );
                      })}
                    </group>
                    <CutawaySignPlate
                      title={counter.code}
                      subtitle={`${counter.availableBatteries}/${counter.totalBatteries}`}
                      position={[0, 1.54, 0.2]}
                      bgColor={palette.bgSurface}
                      fgColor={palette.textPrimary}
                      borderColor={hasStock ? palette.powerbankReady : palette.maintenance}
                      geometry={resources.counterLabelGeo}
                    />
                  </group>
                );
              })}

              {/* Surveyed Classrooms & Study Halls with 2-Row Clustering & Instanced Mini-Desks */}
              {(() => {
                const floorRoomPlacements = computeCutawayFloorRoomPlacements(
                  roomsOnFloor,
                  dims.width,
                  dims.depth,
                );
                return (
                  <>
                    {floorRoomPlacements.map(({ room, x: roomX, z: roomZ, width: roomW, depth: roomD }) => {
                      const hasFreePorts = (room.freePorts ?? 0) > 0;
                      const statusColor = hasFreePorts
                        ? palette.outletAvailable
                        : palette.outletInUse;
                      const plaqueScale = Math.min(1, Math.max(0.58, roomW / 2.05));

                      const handleRoomClick = (event: ThreeEvent<MouseEvent>): void => {
                        event.stopPropagation();
                        onSelectRoom(room.code);
                      };

                      return (
                        <group
                          key={room.code}
                          name={`cutaway-room-${room.code}`}
                          position={[roomX, 0.2, roomZ]}
                          onClick={handleRoomClick}
                        >
                          {/* Translucent classroom bay enclosure */}
                          <mesh
                            position={[0, 0.62, 0]}
                            scale={[roomW, 1.15, roomD]}
                            geometry={resources.unitBoxGeo}
                            material={
                              hasFreePorts
                                ? resources.roomFreeGlassMat
                                : resources.roomBusyGlassMat
                            }
                            castShadow
                          />
                          {/* Interior architectural partition side strips */}
                          <mesh
                            position={[-roomW * 0.48, 0.42, 0]}
                            scale={[0.08, 0.78, roomD]}
                            geometry={resources.unitBoxGeo}
                            material={resources.wallMat}
                          />
                          <mesh
                            position={[roomW * 0.48, 0.42, 0]}
                            scale={[0.08, 0.78, roomD]}
                            geometry={resources.unitBoxGeo}
                            material={resources.wallMat}
                          />
                          {/* Status door lintel */}
                          <mesh
                            position={[0, 1.24, 0]}
                            scale={[roomW * 0.92, 0.14, roomD * 0.92]}
                            geometry={resources.unitBoxGeo}
                            material={
                              hasFreePorts ? resources.statusFreeMat : resources.statusBusyMat
                            }
                          />
                          <CutawaySignPlate
                            title={room.code}
                            subtitle={`${room.freePorts ?? 0}/${room.totalPorts ?? 0}`}
                            position={[0, 1.66, roomD * 0.54]}
                            scale={[plaqueScale, plaqueScale, 1]}
                            bgColor={palette.bgSurface}
                            fgColor={palette.textPrimary}
                            borderColor={statusColor}
                            geometry={resources.roomLabelGeo}
                          />
                        </group>
                      );
                    })}
                    <CutawayFloorMiniDesks
                      placements={floorRoomPlacements}
                      baseGeo={resources.miniDeskBaseGeo}
                      baseMat={resources.parapetMat}
                      topGeo={resources.miniDeskTopGeo}
                      topMat={resources.woodMat}
                    />
                  </>
                );
              })()}
            </group>
          );
        })}
      </group>
    </BuildingInvalidateContext.Provider>
  );
}
