import { useFrame, type ThreeEvent } from '@react-three/fiber';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pickLocalizedName, useI18n, type LanguageCode } from '../../i18n';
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
  CAMPUS_CAMERA_FOV,
  computeBoundingBoxCameraFit,
  computeClampedPlaqueScale,
  getCameraPreset,
} from './spatialCamera';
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
  readonly onSelectRoom?: (roomCode: string) => void;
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
const TALL_CUTAWAY_MIN_FLOORS = 7;
const STAGGERED_CUTAWAY_MIN_FLOORS = 2;
const PLACEHOLDER_CUTAWAY_GEO = new THREE.BufferGeometry();
const PLACEHOLDER_CUTAWAY_MAT = new THREE.MeshBasicMaterial();

const BuildingInvalidateContext = createContext<(() => void) | undefined>(undefined);

function makeCutawayBoxGeo(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
): THREE.BufferGeometry {
  const raw = new THREE.BoxGeometry(Math.max(0.01, w), Math.max(0.01, h), Math.max(0.01, d));
  const geom = raw.index ? raw.toNonIndexed() : raw;
  if (geom !== raw) {
    raw.dispose();
  }
  geom.translate(x, y, z);
  return geom;
}

function mergeCutawayGeos(list: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (list.length === 0) {
    return null;
  }
  for (const g of list) {
    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }
    if (!g.getAttribute('uv')) {
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
    }
  }
  const merged = mergeGeometries(list, false);
  for (const g of list) {
    g.dispose();
  }
  return merged;
}

function assignCutawayMergedMesh(
  mesh: THREE.Mesh | null,
  geometry: THREE.BufferGeometry | null,
  material: THREE.Material,
): void {
  if (!mesh) {
    return;
  }
  if (!geometry) {
    mesh.visible = false;
    mesh.geometry = PLACEHOLDER_CUTAWAY_GEO;
    mesh.material = PLACEHOLDER_CUTAWAY_MAT;
    return;
  }
  mesh.geometry = geometry;
  mesh.material = material;
  mesh.visible = true;
}

function resetCutawayMergedMesh(mesh: THREE.Mesh | null): void {
  if (!mesh) {
    return;
  }
  mesh.visible = false;
  mesh.geometry = PLACEHOLDER_CUTAWAY_GEO;
  mesh.material = PLACEHOLDER_CUTAWAY_MAT;
}

export function computeCutawayFloorBadgeLocalPosition(
  dims: CutawayFloorDimensions,
  floorNum: number,
  floorCount: number,
  maxSlabWidth: number = dims.width,
  maxSlabDepth: number = dims.depth,
): readonly [number, number, number] {
  // Anchor all floors (>= 2F) to building maxSlabWidth/maxSlabDepth so podium-to-tower transitions (TQB T5->T6, D8 T3->T4) and mid-rise stacks never overlap horizontally or vertically.
  const isEvenStagger = floorCount >= STAGGERED_CUTAWAY_MIN_FLOORS && floorNum % 2 === 0;
  const xOffset = isEvenStagger
    ? floorCount >= TALL_CUTAWAY_MIN_FLOORS
      ? 8.65
      : 6.65
    : 1.85;
  return [maxSlabWidth * 0.5 + xOffset, 0.85, maxSlabDepth * 0.34 - dims.offsetZ];
}

export interface ProjectedCutawayBadge2D {
  readonly floor: number;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly fontCssPx: number;
  readonly ndcX: number;
  readonly ndcY: number;
}

export function projectCutawayFloorBadges2D(params: {
  readonly buildingCode: string;
  readonly floors: number;
  readonly slabW: number;
  readonly slabD: number;
  readonly selectedFloorNumber: number | null;
  readonly canvasWidthPx: number;
  readonly canvasHeightPx: number;
  readonly fovDeg?: number;
}): {
  readonly badges: readonly ProjectedCutawayBadge2D[];
  readonly pairwiseOverlaps: readonly (readonly [number, number])[];
  readonly outOfBoundsBadges: readonly number[];
  readonly minFontCssPx: number;
} {
  const {
    buildingCode,
    floors,
    slabW,
    slabD,
    selectedFloorNumber,
    canvasWidthPx,
    canvasHeightPx,
    fovDeg = CAMPUS_CAMERA_FOV,
  } = params;
  const clampedSlabW = Math.min(22, Math.max(12, slabW));
  const clampedSlabD = Math.min(14, Math.max(8, slabD));
  const clampedFloors = Math.max(1, Math.min(12, floors));
  const aspect = canvasWidthPx / Math.max(1, canvasHeightPx);
  const preset = getCameraPreset({
    level: 'building',
    hasSelectedBuilding: true,
    buildingMapX: 0,
    buildingMapZ: 0,
    buildingFloors: clampedFloors,
    buildingWidth: clampedSlabW,
    buildingDepth: clampedSlabD,
    selectedFloorNumber,
    hasSelectedRoom: false,
    viewportAspect: aspect,
  });

  const camPos = new THREE.Vector3(...preset.position);
  const camTarget = new THREE.Vector3(...preset.target);
  const fwd = camTarget.clone().sub(camPos).normalize();
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
  const tanHalfV = Math.tan((fovDeg * Math.PI) / 360);
  const tanHalfH = tanHalfV * aspect;
  const isTall = clampedFloors >= TALL_CUTAWAY_MIN_FLOORS;
  // Ensure helper import is referenced cleanly for camera bounds parity.
  void computeBoundingBoxCameraFit;

  const badges: ProjectedCutawayBadge2D[] = [];
  for (let floorNum = 1; floorNum <= clampedFloors; floorNum += 1) {
    const dims = computeCutawayFloorDimensions(buildingCode, floorNum, clampedSlabW, clampedSlabD);
    const cutawayOffset =
      selectedFloorNumber !== null && floorNum > selectedFloorNumber ? FLOOR_CUTAWAY_GAP : 0;
    const floorY = (floorNum - 1) * FLOOR_SPACING_Y + cutawayOffset + 0.35;
    const [lx, ly, lz] = computeCutawayFloorBadgeLocalPosition(
      dims,
      floorNum,
      clampedFloors,
      clampedSlabW,
      clampedSlabD,
    );
    const worldPt = new THREE.Vector3(lx, floorY + ly, dims.offsetZ + lz);
    const rel = worldPt.clone().sub(camPos);
    const cx = rel.dot(right);
    const cy = rel.dot(up);
    const cz = rel.dot(fwd);
    const ndcX = cx / (cz * tanHalfH);
    const ndcY = cy / (cz * tanHalfV);
    const sx = (ndcX * 0.5 + 0.5) * canvasWidthPx;
    const sy = (0.5 - ndcY * 0.5) * canvasHeightPx;

    const [worldW, worldH] = computeClampedPlaqueScale({
      distance: camPos.distanceTo(worldPt),
      fovDeg,
      canvasHeightPx,
      textureAspect: 2.0,
      targetScreenHeightPx: isTall ? 42 : 28,
      minWorldHeight: 1.6,
      maxWorldHeight: isTall ? 2.65 : FLOOR_SPACING_Y - 0.35,
      maxWorldWidth: isTall ? 5.3 : 3.9,
    });
    const pxPerUnit = canvasHeightPx / (2 * cz * tanHalfV);
    const cssW = worldW * pxPerUnit;
    const cssH = worldH * pxPerUnit;
    badges.push({
      floor: floorNum,
      x0: sx - cssW * 0.5,
      y0: sy - cssH * 0.5,
      x1: sx + cssW * 0.5,
      y1: sy + cssH * 0.5,
      fontCssPx: cssH * (196 / 256),
      ndcX,
      ndcY,
    });
  }

  const pairwiseOverlaps: Array<readonly [number, number]> = [];
  for (let i = 0; i < badges.length; i += 1) {
    const a = badges[i]!;
    for (let j = i + 1; j < badges.length; j += 1) {
      const b = badges[j]!;
      if (a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0) {
        pairwiseOverlaps.push([a.floor, b.floor]);
      }
    }
  }

  const outOfBoundsBadges: number[] = [];
  for (const b of badges) {
    if (
      b.x0 < 2 ||
      b.y0 < 2 ||
      b.x1 > canvasWidthPx - 2 ||
      b.y1 > canvasHeightPx - 8
    ) {
      outOfBoundsBadges.push(b.floor);
    }
  }

  const minFontCssPx = badges.reduce(
    (min, b) => Math.min(min, b.fontCssPx),
    Number.POSITIVE_INFINITY,
  );
  return { badges, pairwiseOverlaps, outOfBoundsBadges, minFontCssPx };
}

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

function resolveFloorFunctionSubtitle(
  building: CampusBuildingItem | null,
  floorNumber: number,
  language: LanguageCode,
): string | null {
  const fn = building?.floorFunctions?.find((item) => item.floorNumber === floorNumber);
  if (!fn) {
    return null;
  }
  const localized = pickLocalizedName(language, {
    nameVi: fn.labelVi,
    nameEn: fn.labelEn,
    nameJa: fn.labelJa,
  }).trim();
  return localized.length > 0 ? localized : null;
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
  isTallBuilding = false,
  faceCamera = false,
  onClick,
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
  readonly isTallBuilding?: boolean;
  readonly faceCamera?: boolean;
  readonly onClick?: (event: ThreeEvent<MouseEvent>) => void;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const worldPos = useMemo(() => new THREE.Vector3(), []);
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

  useFrame((state) => {
    const mesh = meshRef.current;
    const cam = state?.camera;
    if (faceCamera && mesh?.quaternion && cam?.quaternion) {
      mesh.quaternion.copy(cam.quaternion);
    }
    if (isFloorBadge && mesh && cam?.position && state?.size?.height) {
      if (typeof mesh.getWorldPosition === 'function') {
        mesh.getWorldPosition(worldPos);
      } else if (mesh.position) {
        worldPos.copy(mesh.position);
      } else {
        return;
      }
      const dist =
        typeof cam.position.distanceTo === 'function'
          ? cam.position.distanceTo(worldPos)
          : Math.hypot(
              cam.position.x - worldPos.x,
              cam.position.y - worldPos.y,
              cam.position.z - worldPos.z,
            );
      const fovDeg =
        'fov' in cam && typeof (cam as { fov?: unknown }).fov === 'number'
          ? (cam as THREE.PerspectiveCamera).fov
          : CAMPUS_CAMERA_FOV;
      const [w, h] = computeClampedPlaqueScale({
        distance: dist,
        fovDeg,
        canvasHeightPx: state.size.height,
        textureAspect: 2.0,
        targetScreenHeightPx: isTallBuilding ? 42 : 28,
        minWorldHeight: 1.6,
        maxWorldHeight: isTallBuilding ? 2.65 : FLOOR_SPACING_Y - 0.35,
        maxWorldWidth: isTallBuilding ? 5.3 : 3.9,
      });
      if (mesh.scale && typeof mesh.scale.set === 'function') {
        mesh.scale.set(w, h, 1);
      }
    }
  });

  return (
    <mesh
      ref={meshRef}
      position={position}
      rotation={rotation}
      scale={scale}
      geometry={geometry}
      onClick={onClick}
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
  onSelectCounter,
  floorLabel,
  palette,
  onInvalidate,
}: BuildingCutaway3DProps) {
  const { language, t } = useI18n();
  const resolveFloorLabel = floorLabel ?? t.spatial.controls.floorChipLabel;
  const buildingCode = building?.code ?? 'D9';
  const isViewOnlyBuilding = building?.viewOnly ?? !(building?.powerLinkEnabled ?? true);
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
    const floorLabelGeo = new THREE.PlaneGeometry(1, 1);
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
  const isTallBuilding = floorCount >= TALL_CUTAWAY_MIN_FLOORS;
  const podiumColumnOffsets: readonly (readonly [number, number])[] = useMemo(
    () => [
      [-slabW * 0.46, -slabD * 0.44],
      [slabW * 0.46, -slabD * 0.44],
      [-slabW * 0.46, slabD * 0.44],
      [slabW * 0.46, slabD * 0.44],
      [0, -slabD * 0.44],
    ],
    [slabD, slabW],
  );
  const towerColumnOffsets: readonly (readonly [number, number])[] = useMemo(
    () =>
      hasSteppedTower
        ? [
            [-towerDims.width * 0.45, towerDims.offsetZ - towerDims.depth * 0.43],
            [towerDims.width * 0.45, towerDims.offsetZ - towerDims.depth * 0.43],
            [-towerDims.width * 0.45, towerDims.offsetZ + towerDims.depth * 0.43],
            [towerDims.width * 0.45, towerDims.offsetZ + towerDims.depth * 0.43],
          ]
        : [],
    [hasSteppedTower, towerDims.depth, towerDims.offsetZ, towerDims.width],
  );

  const mergedWallsRef = useRef<THREE.Mesh>(null);
  const mergedParapetRef = useRef<THREE.Mesh>(null);
  const mergedTrimRef = useRef<THREE.Mesh>(null);
  const mergedBalustradeRef = useRef<THREE.Mesh>(null);
  const mergedRoomFreeGlassRef = useRef<THREE.Mesh>(null);
  const mergedRoomBusyGlassRef = useRef<THREE.Mesh>(null);
  const mergedStatusFreeRef = useRef<THREE.Mesh>(null);
  const mergedStatusBusyRef = useRef<THREE.Mesh>(null);

  // Batch repeated static cutaway columns, edge beams, balustrades, mullions, and room enclosures so D8 11F stays <= 95 draw calls.
  useEffect(() => {
    const wallParts: THREE.BufferGeometry[] = [];
    const parapetParts: THREE.BufferGeometry[] = [];
    const trimParts: THREE.BufferGeometry[] = [];
    const balustradeParts: THREE.BufferGeometry[] = [];
    const roomFreeGlassParts: THREE.BufferGeometry[] = [];
    const roomBusyGlassParts: THREE.BufferGeometry[] = [];
    const statusFreeParts: THREE.BufferGeometry[] = [];
    const statusBusyParts: THREE.BufferGeometry[] = [];

    trimParts.push(makeCutawayBoxGeo(slabW + 1.65, 0.05, slabD + 1.65, 0, 0.15, 0));

    for (const [cx, cz] of podiumColumnOffsets) {
      parapetParts.push(makeCutawayBoxGeo(0.42, podiumHeight, 0.42, cx, podiumHeight * 0.5, cz));
    }
    for (const [cx, cz] of towerColumnOffsets) {
      wallParts.push(
        makeCutawayBoxGeo(0.38, totalStructureHeight, 0.38, cx, totalStructureHeight * 0.5, cz),
      );
    }

    for (let floorNum = 1; floorNum <= floorCount; floorNum += 1) {
      const dims = computeCutawayFloorDimensions(buildingCode, floorNum, slabW, slabD);
      const isPodiumTransition = floorNum === podiumTransitionFloor && hasSteppedTower;
      const cutawayOffset =
        selectedFloorNumber !== null && floorNum > selectedFloorNumber ? FLOOR_CUTAWAY_GAP : 0;
      const floorY = (floorNum - 1) * FLOOR_SPACING_Y + cutawayOffset + 0.35;
      const floorZ = dims.offsetZ;

      wallParts.push(
        makeCutawayBoxGeo(dims.width + 0.24, 0.24, dims.depth + 0.24, 0, floorY - 0.02, floorZ),
      );
      balustradeParts.push(
        makeCutawayBoxGeo(
          dims.width - 0.16,
          0.66,
          0.06,
          0,
          floorY + 0.52,
          floorZ + dims.depth * 0.5 - 0.04,
        ),
      );
      parapetParts.push(
        makeCutawayBoxGeo(
          dims.width + 0.04,
          0.06,
          0.1,
          0,
          floorY + 0.86,
          floorZ + dims.depth * 0.5 - 0.04,
        ),
      );
      balustradeParts.push(
        makeCutawayBoxGeo(
          0.06,
          0.66,
          dims.depth - 0.16,
          -dims.width * 0.5 + 0.04,
          floorY + 0.52,
          floorZ,
        ),
      );
      balustradeParts.push(
        makeCutawayBoxGeo(
          0.06,
          0.66,
          dims.depth - 0.16,
          dims.width * 0.5 - 0.04,
          floorY + 0.52,
          floorZ,
        ),
      );

      const mullionCount = Math.max(3, Math.round(dims.width / 3.2));
      for (let i = 0; i < mullionCount; i += 1) {
        const mx =
          mullionCount === 1
            ? 0
            : -dims.width * 0.44 + (i / (mullionCount - 1)) * (dims.width * 0.88);
        parapetParts.push(
          makeCutawayBoxGeo(
            0.08,
            0.68,
            0.08,
            mx,
            floorY + 0.52,
            floorZ + dims.depth * 0.5 - 0.04,
          ),
        );
      }

      if (isPodiumTransition) {
        trimParts.push(
          makeCutawayBoxGeo(dims.width + 0.42, 0.14, dims.depth + 0.42, 0, floorY + 0.24, floorZ),
        );
      }

      const roomsOnFloor = buildingRooms.filter((room) => room.floorNumber === floorNum);
      const roomPlacements = computeCutawayFloorRoomPlacements(roomsOnFloor, dims.width, dims.depth);
      for (const { room, x: roomX, z: roomZ, width: roomW, depth: roomD } of roomPlacements) {
        const roomIsViewOnly = Boolean(room.viewOnly) || isViewOnlyBuilding;
        const hasFreePorts = !roomIsViewOnly && (room.freePorts ?? 0) > 0;
        const rx = roomX;
        const ry = floorY + 0.2;
        const rz = floorZ + roomZ;

        if (hasFreePorts) {
          roomFreeGlassParts.push(makeCutawayBoxGeo(roomW, 1.15, roomD, rx, ry + 0.62, rz));
        } else {
          roomBusyGlassParts.push(makeCutawayBoxGeo(roomW, 1.15, roomD, rx, ry + 0.62, rz));
        }
        wallParts.push(makeCutawayBoxGeo(0.08, 0.78, roomD, rx - roomW * 0.48, ry + 0.42, rz));
        wallParts.push(makeCutawayBoxGeo(0.08, 0.78, roomD, rx + roomW * 0.48, ry + 0.42, rz));

        const lintelGeo = makeCutawayBoxGeo(
          roomW * 0.92,
          0.14,
          roomD * 0.92,
          rx,
          ry + 1.24,
          rz,
        );
        if (roomIsViewOnly) {
          parapetParts.push(lintelGeo);
        } else if (hasFreePorts) {
          statusFreeParts.push(lintelGeo);
        } else {
          statusBusyParts.push(lintelGeo);
        }
      }
    }

    const wallGeo = mergeCutawayGeos(wallParts);
    const parapetGeo = mergeCutawayGeos(parapetParts);
    const trimGeo = mergeCutawayGeos(trimParts);
    const balustradeGeo = mergeCutawayGeos(balustradeParts);
    const roomFreeGlassGeo = mergeCutawayGeos(roomFreeGlassParts);
    const roomBusyGlassGeo = mergeCutawayGeos(roomBusyGlassParts);
    const statusFreeGeo = mergeCutawayGeos(statusFreeParts);
    const statusBusyGeo = mergeCutawayGeos(statusBusyParts);

    const wallMesh = mergedWallsRef.current;
    const parapetMesh = mergedParapetRef.current;
    const trimMesh = mergedTrimRef.current;
    const balustradeMesh = mergedBalustradeRef.current;
    const roomFreeGlassMesh = mergedRoomFreeGlassRef.current;
    const roomBusyGlassMesh = mergedRoomBusyGlassRef.current;
    const statusFreeMesh = mergedStatusFreeRef.current;
    const statusBusyMesh = mergedStatusBusyRef.current;

    assignCutawayMergedMesh(wallMesh, wallGeo, resources.wallMat);
    assignCutawayMergedMesh(parapetMesh, parapetGeo, resources.parapetMat);
    assignCutawayMergedMesh(trimMesh, trimGeo, resources.trimMat);
    assignCutawayMergedMesh(balustradeMesh, balustradeGeo, resources.balustradeGlassMat);
    assignCutawayMergedMesh(roomFreeGlassMesh, roomFreeGlassGeo, resources.roomFreeGlassMat);
    assignCutawayMergedMesh(roomBusyGlassMesh, roomBusyGlassGeo, resources.roomBusyGlassMat);
    assignCutawayMergedMesh(statusFreeMesh, statusFreeGeo, resources.statusFreeMat);
    assignCutawayMergedMesh(statusBusyMesh, statusBusyGeo, resources.statusBusyMat);

    onInvalidate?.();

    return () => {
      resetCutawayMergedMesh(wallMesh);
      resetCutawayMergedMesh(parapetMesh);
      resetCutawayMergedMesh(trimMesh);
      resetCutawayMergedMesh(balustradeMesh);
      resetCutawayMergedMesh(roomFreeGlassMesh);
      resetCutawayMergedMesh(roomBusyGlassMesh);
      resetCutawayMergedMesh(statusFreeMesh);
      resetCutawayMergedMesh(statusBusyMesh);
      wallGeo?.dispose();
      parapetGeo?.dispose();
      trimGeo?.dispose();
      balustradeGeo?.dispose();
      roomFreeGlassGeo?.dispose();
      roomBusyGlassGeo?.dispose();
      statusFreeGeo?.dispose();
      statusBusyGeo?.dispose();
    };
  }, [
    buildingCode,
    buildingRooms,
    floorCount,
    hasSteppedTower,
    isViewOnlyBuilding,
    onInvalidate,
    podiumColumnOffsets,
    podiumHeight,
    podiumTransitionFloor,
    resources,
    selectedFloorNumber,
    slabD,
    slabW,
    totalStructureHeight,
    towerColumnOffsets,
  ]);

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
        <mesh ref={mergedWallsRef} name="cutaway-merged-walls" />
        <mesh ref={mergedParapetRef} name="cutaway-merged-parapet" castShadow />
        <mesh ref={mergedTrimRef} name="cutaway-merged-trim" />
        <mesh ref={mergedBalustradeRef} name="cutaway-merged-balustrades" />
        <mesh ref={mergedRoomFreeGlassRef} name="cutaway-merged-room-free-glass" />
        <mesh ref={mergedRoomBusyGlassRef} name="cutaway-merged-room-busy-glass" />
        <mesh ref={mergedStatusFreeRef} name="cutaway-merged-status-free" />
        <mesh ref={mergedStatusBusyRef} name="cutaway-merged-status-busy" />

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

              {/* Floor Label Tag */}
              <CutawaySignPlate
                title={resolveFloorLabel(floorNum)}
                subtitle={resolveFloorFunctionSubtitle(building, floorNum, language)}
                position={computeCutawayFloorBadgeLocalPosition(
                  dims,
                  floorNum,
                  floorCount,
                  slabW,
                  slabD,
                )}
                rotation={FLOOR_BADGE_INITIAL_ROTATION}
                scale={[3.2, 1.6, 1]}
                bgColor={isSelectedFloor ? palette.brandPrimary : palette.bgSurface}
                fgColor={isSelectedFloor ? palette.textInverse : palette.textPrimary}
                borderColor={isSelectedFloor ? palette.textInverse : palette.borderStrong}
                geometry={resources.floorLabelGeo}
                isFloorBadge
                isTallBuilding={isTallBuilding}
                faceCamera
                onClick={handleFloorClick}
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

              {/* Surveyed Classrooms & Study Halls Silhouettes (Floor-First: clicks enter Floor Focus, zero desks) */}
              {(() => {
                const floorRoomPlacements = computeCutawayFloorRoomPlacements(
                  roomsOnFloor,
                  dims.width,
                  dims.depth,
                );
                return (
                  <>
                    {floorRoomPlacements.map(({ room, x: roomX, z: roomZ, width: roomW, depth: roomD }) => {
                      const roomIsViewOnly = Boolean(room.viewOnly) || isViewOnlyBuilding;
                      const hasFreePorts = !roomIsViewOnly && (room.freePorts ?? 0) > 0;
                      const statusColor = roomIsViewOnly
                        ? palette.borderStrong
                        : hasFreePorts
                          ? palette.outletAvailable
                          : palette.outletInUse;
                      const plaqueScale = Math.min(1, Math.max(0.58, roomW / 2.05));

                      const handleRoomVolumeClick = (event: ThreeEvent<MouseEvent>): void => {
                        event.stopPropagation();
                        onSelectFloor(floorNum);
                      };

                      return (
                        <group
                          key={room.code}
                          name={`cutaway-room-${room.code}`}
                          position={[roomX, 0.2, roomZ]}
                          onClick={handleRoomVolumeClick}
                        >
                          <CutawaySignPlate
                            title={room.code}
                            subtitle={
                              roomIsViewOnly
                                ? t.spatial.contextualCard.viewOnlyBadge
                                : `${room.freePorts ?? 0}/${room.totalPorts ?? 0}`
                            }
                            position={[0, 1.66, roomD * 0.54]}
                            scale={[plaqueScale, plaqueScale, 1]}
                            bgColor={palette.bgSurface}
                            fgColor={palette.textPrimary}
                            borderColor={statusColor}
                            geometry={resources.roomLabelGeo}
                            onClick={handleRoomVolumeClick}
                          />
                        </group>
                      );
                    })}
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
