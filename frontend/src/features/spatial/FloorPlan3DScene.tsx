import { Canvas, extend, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { DeskStatus, RoomMapDetail } from '../../api/types';
import {
  getBuildingArchitecturalPalette,
  rgbColor,
  useSpatialThemePalette,
  type SpatialThemePalette,
} from './campusTheme';
import { buildRoomDeskGeometry, type RoomBlueprintGeometry } from './hustCampusLayout';
import { computeFloorGridLayout, getFloorRowPlacementCoords } from './spatialCamera';
import { createSpatialTextureBundle, mountCanvasTextureWithFontRefresh } from './spatialTextures';
import { attachWebGLContextListeners } from './webglSupport';

const FloorPlanOrbitControlsElement = extend(OrbitControls);

// Shared immutable placeholder objects swapped onto meshes before disposing effect-owned resources.
const PLACEHOLDER_GEO = new THREE.BufferGeometry();
const PLACEHOLDER_MAT = new THREE.MeshBasicMaterial();

const ROOM_BAY_WIDTH = 6.2;
const ROOM_BAY_DEPTH = 5.0;
const CORRIDOR_GAP_Z = 2.4;
const WALL_THICKNESS = 0.16;
const WALL_HEIGHT = 1.32;
const DOOR_WIDTH = 1.05;
const DOOR_HEIGHT = 1.02;
const FLOOR_SLAB_HEIGHT = 0.08;
const BOOK_SLOTS = [-0.38, -0.22, -0.06, 0.1, 0.26, 0.4] as const;
const SHELF_LEVELS = [0.34, 0.72, 1.1] as const;

export interface FloorPlan3DSceneProps {
  readonly buildingCode: string;
  readonly floorNumber: number;
  readonly rooms: readonly RoomMapDetail[];
  readonly activeUserDeskId: number | null;
  readonly onSelectRoom: (roomCode: string) => void;
  readonly reducedMotion: boolean;
  readonly onFallback: () => void;
  readonly ariaLabel: string;
}

export interface FloorPlanWorld3DProps {
  readonly buildingCode: string;
  readonly rooms: readonly RoomMapDetail[];
  readonly activeUserDeskId: number | null;
  readonly onSelectRoom: (roomCode: string) => void;
  readonly palette: SpatialThemePalette;
  readonly reducedMotion: boolean;
  readonly includeLighting?: boolean;
  readonly onInvalidate?: () => void;
}

interface RoomBayPlacement {
  readonly detail: RoomMapDetail;
  readonly geometry: RoomBlueprintGeometry;
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly corridorSign: 1 | -1;
  readonly freePorts: number;
  readonly totalPorts: number;
}

interface DeskInstanceTransform {
  readonly deskId: number;
  readonly status: DeskStatus;
  readonly hasOutlet: boolean;
  readonly isCenterNoOutlet: boolean;
  readonly isUserActive: boolean;
  readonly corridorSign: 1 | -1;
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
  readonly deskW: number;
  readonly deskD: number;
  readonly riserHeight: number;
}

interface BookInstanceTransform {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly colorIndex: number;
}

function makeNonIndexedBox(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rotY = 0,
): THREE.BufferGeometry {
  const raw = new THREE.BoxGeometry(Math.max(0.01, w), Math.max(0.01, h), Math.max(0.01, d));
  const geom = raw.index ? raw.toNonIndexed() : raw;
  if (geom !== raw) {
    raw.dispose();
  }
  if (rotY !== 0) {
    geom.rotateY(rotY);
  }
  geom.translate(x, y, z);
  return geom;
}

function makeNonIndexedRing(
  innerR: number,
  outerR: number,
  thetaStart: number,
  thetaLength: number,
  x: number,
  y: number,
  z: number,
): THREE.BufferGeometry {
  const raw = new THREE.RingGeometry(innerR, outerR, 18, 1, thetaStart, thetaLength);
  raw.rotateX(-Math.PI / 2);
  const geom = raw.index ? raw.toNonIndexed() : raw;
  if (geom !== raw) {
    raw.dispose();
  }
  geom.translate(x, y, z);
  return geom;
}

function mergeGeometryList(list: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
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

function assignMeshResource(
  mesh: THREE.Mesh | null,
  geometry: THREE.BufferGeometry | null,
  material: THREE.Material,
): void {
  if (!mesh) {
    return;
  }
  if (!geometry) {
    mesh.visible = false;
    mesh.geometry = PLACEHOLDER_GEO;
    mesh.material = PLACEHOLDER_MAT;
    return;
  }
  mesh.geometry = geometry;
  mesh.material = material;
  mesh.visible = true;
}

function resetMeshPlaceholder(mesh: THREE.Mesh | null): void {
  if (!mesh) {
    return;
  }
  mesh.visible = false;
  mesh.geometry = PLACEHOLDER_GEO;
  mesh.material = PLACEHOLDER_MAT;
}

function populateInstancedMesh(
  mesh: THREE.InstancedMesh | null,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  matrices: readonly THREE.Matrix4[],
  colors?: readonly THREE.Color[],
): void {
  if (!mesh) {
    return;
  }
  mesh.geometry = geometry;
  mesh.material = material;
  mesh.count = matrices.length;
  mesh.visible = matrices.length > 0;
  if (matrices.length === 0) {
    return;
  }
  if (typeof mesh.setMatrixAt === 'function') {
    for (let i = 0; i < matrices.length; i += 1) {
      mesh.setMatrixAt(i, matrices[i]!);
      if (colors && colors[i] && typeof mesh.setColorAt === 'function') {
        mesh.setColorAt(i, colors[i]!);
      }
    }
  }
  if (mesh.instanceMatrix) {
    mesh.instanceMatrix.needsUpdate = true;
  }
  if (colors && mesh.instanceColor) {
    mesh.instanceColor.needsUpdate = true;
  }
  if (typeof mesh.computeBoundingSphere === 'function') {
    mesh.computeBoundingSphere();
  }
}

export function createRoomPlaqueTexture(
  roomCode: string,
  portsLabel: string,
  bgColor: THREE.Color,
  fgColor: THREE.Color,
  borderColor: THREE.Color,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = bgColor.getStyle();
  ctx.strokeStyle = borderColor.getStyle();
  ctx.lineWidth = 8;
  if (typeof ctx.roundRect === 'function' && typeof ctx.fill === 'function') {
    ctx.beginPath();
    ctx.roundRect(8, 8, canvas.width - 16, canvas.height - 16, 26);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillRect(8, 8, canvas.width - 16, canvas.height - 16);
    ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
  }

  ctx.fillStyle = fgColor.getStyle();
  ctx.font =
    '700 44px "JetBrains Mono", "Inter", "Be Vietnam Pro", "Noto Sans JP Variable", "Noto Sans JP", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${roomCode} · ${portsLabel}`, canvas.width / 2, canvas.height / 2, canvas.width - 40);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function FloorRoomPlaque({
  roomCode,
  corridorSign,
  freePorts,
  totalPorts,
  position,
  rotation,
  palette,
  onSelectRoom,
  onHoverChange,
  onInvalidate,
}: {
  readonly roomCode: string;
  readonly corridorSign: 1 | -1;
  readonly freePorts: number;
  readonly totalPorts: number;
  readonly position: readonly [number, number, number];
  readonly rotation: readonly [number, number, number];
  readonly palette: SpatialThemePalette;
  readonly onSelectRoom: (roomCode: string) => void;
  readonly onHoverChange: (hovered: boolean) => void;
  readonly onInvalidate?: () => void;
}) {
  const matRef = useRef<THREE.MeshBasicMaterial>(null);

  useEffect(() => {
    const material = matRef.current;
    if (!material) {
      return undefined;
    }
    const borderCol = freePorts > 0 ? palette.outletAvailable : palette.maintenance;
    return mountCanvasTextureWithFontRefresh(
      material,
      () =>
        createRoomPlaqueTexture(
          roomCode,
          `${freePorts}/${totalPorts}`,
          palette.bgSurface,
          palette.textPrimary,
          borderCol,
        ),
      onInvalidate,
    );
  }, [
    freePorts,
    onInvalidate,
    palette.bgSurface,
    palette.maintenance,
    palette.outletAvailable,
    palette.textPrimary,
    roomCode,
    totalPorts,
  ]);

  return (
    <mesh
      name={`room-plaque-${roomCode}`}
      userData={{ roomCode, corridorSign }}
      position={position}
      rotation={rotation}
      onClick={(event: ThreeEvent<MouseEvent>) => {
        event.stopPropagation();
        onSelectRoom(roomCode);
      }}
      onPointerOver={(event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation();
        onHoverChange(true);
        onInvalidate?.();
      }}
      onPointerOut={() => {
        onHoverChange(false);
        onInvalidate?.();
      }}
    >
      <planeGeometry args={[2.5, 0.62]} />
      <meshBasicMaterial
        ref={matRef}
        transparent
        opacity={0.97}
        polygonOffset
        polygonOffsetFactor={-2}
      />
    </mesh>
  );
}

function computeFloorPlacements(rooms: readonly RoomMapDetail[]): readonly RoomBayPlacement[] {
  if (rooms.length === 0) {
    return [];
  }
  const layout = computeFloorGridLayout(rooms.length);

  return rooms.map((detail, idx) => {
    const coords = getFloorRowPlacementCoords(layout, idx, rooms.length);
    const geometry = buildRoomDeskGeometry(detail.room, detail.desks);
    const freePorts = detail.desks.reduce((acc, d) => acc + d.freePorts, 0);
    const totalPorts = detail.desks.reduce((acc, d) => acc + d.totalPorts, 0);

    return {
      detail,
      geometry,
      x: coords.x,
      z: coords.z,
      width: ROOM_BAY_WIDTH,
      depth: ROOM_BAY_DEPTH,
      corridorSign: coords.corridorSign,
      freePorts,
      totalPorts,
    };
  });
}

function getStatusColor(status: DeskStatus, palette: SpatialThemePalette): THREE.Color {
  switch (status) {
    case 'AVAILABLE':
      return palette.outletAvailable;
    case 'IN_USE':
      return palette.outletInUse;
    case 'MAINTENANCE':
      return palette.maintenance;
    default:
      return palette.noOutlet;
  }
}

export function FloorPlanWorld3D({
  buildingCode,
  rooms,
  activeUserDeskId,
  onSelectRoom,
  palette,
  reducedMotion,
  includeLighting = true,
  onInvalidate,
}: FloorPlanWorld3DProps) {
  const [hoveredRoomCode, setHoveredRoomCode] = useState<string | null>(null);

  const layout = useMemo(() => computeFloorGridLayout(rooms.length), [rooms.length]);
  const placements = useMemo(() => computeFloorPlacements(rooms), [rooms]);
  const { spanWidth, spanDepth } = layout;

  const { allDesks, allBooks } = useMemo(() => {
    const deskList: DeskInstanceTransform[] = [];
    const bookList: BookInstanceTransform[] = [];

    for (const placement of placements) {
      const { geometry, x: rx, z: rz, width, depth, corridorSign } = placement;
      const scaleX = (width - 0.85) / Math.max(1, geometry.roomWidth);
      const scaleZ = (depth - 0.95) / Math.max(1, geometry.roomDepth);

      for (const item of geometry.desks) {
        const dx = rx + item.worldX * scaleX;
        const dz = rz + item.worldZ * scaleZ * corridorSign;
        const deskW = Math.max(0.46, Math.min(1.06, item.width * scaleX * 0.86));
        const deskD = Math.max(0.34, Math.min(0.84, item.depth * scaleZ * 0.84));
        const riserH = item.worldY > 0 ? Math.min(0.32, Math.max(0.08, item.worldY * 0.6)) : 0;
        const isUserActive =
          item.desk.id === activeUserDeskId || item.desk.isUserActive === true;

        deskList.push({
          deskId: item.desk.id,
          status: item.desk.status,
          hasOutlet: item.desk.hasOutlet,
          isCenterNoOutlet: item.isCenterNoOutlet,
          isUserActive,
          corridorSign,
          worldX: dx,
          worldY: riserH,
          worldZ: dz,
          deskW,
          deskD,
          riserHeight: riserH,
        });
      }

      if (geometry.hasBookshelves) {
        const teachingZ = rz - corridorSign * (depth * 0.5 - 0.42);
        const shelfXs = [-width * 0.28, width * 0.28];
        for (let sIdx = 0; sIdx < shelfXs.length; sIdx += 1) {
          const sx = rx + shelfXs[sIdx]!;
          for (let lIdx = 0; lIdx < SHELF_LEVELS.length; lIdx += 1) {
            const sy = 0.08 + SHELF_LEVELS[lIdx]!;
            for (let bIdx = 0; bIdx < BOOK_SLOTS.length; bIdx += 1) {
              bookList.push({
                x: sx + BOOK_SLOTS[bIdx]! * (width * 0.22),
                y: sy,
                z: teachingZ + corridorSign * 0.08,
                colorIndex: bIdx + lIdx + sIdx,
              });
            }
          }
        }
      }
    }

    return { allDesks: deskList, allBooks: bookList };
  }, [activeUserDeskId, placements]);

  // Bucket capacities avoid recreating InstancedMesh nodes on theme toggle while sizing safely for multi-room floors.
  const deskCapacity = Math.max(8, Math.ceil(Math.max(1, allDesks.length) / 16) * 16);
  const frameCapacity = deskCapacity * 5;
  const chairCapacity = deskCapacity * 2;
  const bookCapacity = Math.max(8, Math.ceil(Math.max(1, allBooks.length) / 16) * 16);

  const corridorPlinthRef = useRef<THREE.Mesh>(null);
  const terrazzoFloorsRef = useRef<THREE.Mesh>(null);
  const baseboardsRef = useRef<THREE.Mesh>(null);
  const wallsRef = useRef<THREE.Mesh>(null);
  const trimsRef = useRef<THREE.Mesh>(null);
  const mullionsRef = useRef<THREE.Mesh>(null);
  const windowGlassRef = useRef<THREE.Mesh>(null);
  const woodArchRef = useRef<THREE.Mesh>(null);
  const chalkboardsRef = useRef<THREE.Mesh>(null);
  const conduitsRef = useRef<THREE.Mesh>(null);
  const doorSwingsRef = useRef<THREE.Mesh>(null);

  const risersInstRef = useRef<THREE.InstancedMesh>(null);
  const deskTopsInstRef = useRef<THREE.InstancedMesh>(null);
  const deskFramesInstRef = useRef<THREE.InstancedMesh>(null);
  const chairsInstRef = useRef<THREE.InstancedMesh>(null);
  const socketStripsInstRef = useRef<THREE.InstancedMesh>(null);
  const socketLedsInstRef = useRef<THREE.InstancedMesh>(null);
  const laptopBasesInstRef = useRef<THREE.InstancedMesh>(null);
  const laptopScreensInstRef = useRef<THREE.InstancedMesh>(null);
  const booksInstRef = useRef<THREE.InstancedMesh>(null);
  const availPinsInstRef = useRef<THREE.InstancedMesh>(null);
  const inUseDiamondsInstRef = useRef<THREE.InstancedMesh>(null);
  const maintConesInstRef = useRef<THREE.InstancedMesh>(null);
  const noOutletBarsInstRef = useRef<THREE.InstancedMesh>(null);
  const mineRingsInstRef = useRef<THREE.InstancedMesh>(null);

  // Allocate geometries, materials, and CanvasTextures strictly inside useEffect so StrictMode remount never reuses disposed objects.
  useEffect(() => {
    const textures = createSpatialTextureBundle(palette.isDark);
    const archPalette = getBuildingArchitecturalPalette(buildingCode, palette.isDark);

    const corridorParts: THREE.BufferGeometry[] = [];
    const terrazzoParts: THREE.BufferGeometry[] = [];
    const baseboardParts: THREE.BufferGeometry[] = [];
    const wallParts: THREE.BufferGeometry[] = [];
    const trimParts: THREE.BufferGeometry[] = [];
    const mullionParts: THREE.BufferGeometry[] = [];
    const glassParts: THREE.BufferGeometry[] = [];
    const woodArchParts: THREE.BufferGeometry[] = [];
    const chalkboardParts: THREE.BufferGeometry[] = [];
    const conduitParts: THREE.BufferGeometry[] = [];
    const doorSwingParts: THREE.BufferGeometry[] = [];

    // Shared corridor stone slab(s) + central corridor power trunk(s)
    const corridorSlabD = rooms.length <= 3 ? 2.4 : CORRIDOR_GAP_Z + 0.4;
    corridorParts.push(makeNonIndexedBox(spanWidth, 0.08, spanDepth, 0, -0.04, 0));
    for (const corridorSlabZ of layout.corridorZs) {
      corridorParts.push(makeNonIndexedBox(spanWidth - 0.6, 0.025, corridorSlabD, 0, 0.012, corridorSlabZ));
      conduitParts.push(makeNonIndexedBox(spanWidth - 1.6, 0.03, 0.08, 0, 0.03, corridorSlabZ));
    }

    for (const placement of placements) {
      const { detail, geometry, x: rx, z: rz, width, depth, corridorSign } = placement;
      const hw = width * 0.5;
      const hd = depth * 0.5;
      const corridorZ = rz + corridorSign * (hd - WALL_THICKNESS * 0.5);
      const teachingZ = rz - corridorSign * (hd - WALL_THICKNESS * 0.5);

      // Room terrazzo floor slab & perimeter baseboard
      terrazzoParts.push(makeNonIndexedBox(width, FLOOR_SLAB_HEIGHT, depth, rx, 0.04, rz));
      baseboardParts.push(
        makeNonIndexedBox(width + 0.24, 0.08, depth + 0.24, rx, 0.03, rz),
      );

      // Left partition wall (-X)
      wallParts.push(
        makeNonIndexedBox(
          WALL_THICKNESS,
          WALL_HEIGHT,
          depth,
          rx - hw + WALL_THICKNESS * 0.5,
          0.08 + WALL_HEIGHT * 0.5,
          rz,
        ),
      );

      // Teaching / front-of-room wall (away from corridor)
      wallParts.push(
        makeNonIndexedBox(
          width,
          WALL_HEIGHT,
          WALL_THICKNESS,
          rx,
          0.08 + WALL_HEIGHT * 0.5,
          teachingZ,
        ),
      );

      // Right wall (+X): Glazed window bays when hasNearWindow is true, solid partition otherwise
      const winX = rx + hw - WALL_THICKNESS * 0.5;
      if (detail.room.hasNearWindow) {
        wallParts.push(makeNonIndexedBox(WALL_THICKNESS, 0.5, depth, winX, 0.08 + 0.25, rz));
        wallParts.push(makeNonIndexedBox(WALL_THICKNESS, 0.14, depth, winX, 0.08 + 1.25, rz));
        wallParts.push(makeNonIndexedBox(WALL_THICKNESS, 0.68, 0.24, winX, 0.08 + 0.84, rz - hd + 0.12));
        wallParts.push(makeNonIndexedBox(WALL_THICKNESS, 0.68, 0.24, winX, 0.08 + 0.84, rz + hd - 0.12));
        mullionParts.push(makeNonIndexedBox(WALL_THICKNESS + 0.05, 0.05, depth - 0.18, winX, 0.08 + 0.52, rz));
        mullionParts.push(makeNonIndexedBox(WALL_THICKNESS + 0.02, 0.05, depth - 0.18, winX, 0.08 + 1.18, rz));
        for (const mz of [-depth * 0.16, depth * 0.16]) {
          mullionParts.push(makeNonIndexedBox(WALL_THICKNESS + 0.02, 0.66, 0.09, winX, 0.08 + 0.85, rz + mz));
        }
        for (const pz of [-depth * 0.3, 0, depth * 0.3]) {
          glassParts.push(makeNonIndexedBox(0.05, 0.62, depth * 0.24, winX, 0.08 + 0.85, rz + pz));
        }
      } else {
        wallParts.push(
          makeNonIndexedBox(WALL_THICKNESS, WALL_HEIGHT, depth, winX, 0.08 + WALL_HEIGHT * 0.5, rz),
        );
      }

      // Corridor wall with framed door opening, lintel, jambs, open wooden door leaf, swing arc & conduit
      const sideSegW = (width - DOOR_WIDTH) * 0.5;
      const doorX = rx;
      wallParts.push(
        makeNonIndexedBox(
          sideSegW,
          WALL_HEIGHT,
          WALL_THICKNESS,
          doorX - DOOR_WIDTH * 0.5 - sideSegW * 0.5,
          0.08 + WALL_HEIGHT * 0.5,
          corridorZ,
        ),
      );
      wallParts.push(
        makeNonIndexedBox(
          sideSegW,
          WALL_HEIGHT,
          WALL_THICKNESS,
          doorX + DOOR_WIDTH * 0.5 + sideSegW * 0.5,
          0.08 + WALL_HEIGHT * 0.5,
          corridorZ,
        ),
      );
      wallParts.push(
        makeNonIndexedBox(
          DOOR_WIDTH,
          WALL_HEIGHT - DOOR_HEIGHT,
          WALL_THICKNESS,
          doorX,
          0.08 + DOOR_HEIGHT + (WALL_HEIGHT - DOOR_HEIGHT) * 0.5,
          corridorZ,
        ),
      );
      // Door jambs + threshold
      trimParts.push(
        makeNonIndexedBox(0.08, DOOR_HEIGHT, WALL_THICKNESS + 0.05, doorX - DOOR_WIDTH * 0.5, 0.08 + DOOR_HEIGHT * 0.5, corridorZ),
      );
      trimParts.push(
        makeNonIndexedBox(0.08, DOOR_HEIGHT, WALL_THICKNESS + 0.05, doorX + DOOR_WIDTH * 0.5, 0.08 + DOOR_HEIGHT * 0.5, corridorZ),
      );
      trimParts.push(
        makeNonIndexedBox(DOOR_WIDTH, 0.03, WALL_THICKNESS + 0.08, doorX, 0.09, corridorZ),
      );

      // Open wooden door leaf swinging inward + floor swing arc
      const hingeX = doorX - DOOR_WIDTH * 0.5 + 0.05;
      const doorLen = 0.82;
      const swingAngle = corridorSign > 0 ? 0.58 : -0.58;
      const leafCenterX = hingeX + Math.cos(swingAngle) * (doorLen * 0.5);
      const leafCenterZ = corridorZ - corridorSign * Math.sin(Math.abs(swingAngle)) * (doorLen * 0.5);
      woodArchParts.push(
        makeNonIndexedBox(
          doorLen,
          DOOR_HEIGHT - 0.04,
          0.05,
          leafCenterX,
          0.08 + (DOOR_HEIGHT - 0.04) * 0.5,
          leafCenterZ,
          corridorSign > 0 ? 0.58 : -0.58,
        ),
      );
      doorSwingParts.push(
        makeNonIndexedRing(
          0.7,
          0.77,
          corridorSign > 0 ? 0 : -Math.PI * 0.45,
          Math.PI * 0.45,
          hingeX,
          0.086,
          corridorZ,
        ),
      );

      // Concealed corridor wall power conduit strip
      conduitParts.push(
        makeNonIndexedBox(
          sideSegW * 0.86,
          0.07,
          0.04,
          doorX + DOOR_WIDTH * 0.5 + sideSegW * 0.5,
          0.42,
          corridorZ - corridorSign * (WALL_THICKNESS * 0.5 + 0.02),
        ),
      );

      // Profile-specific interior furnishings
      const innerFrontZ = teachingZ + corridorSign * (WALL_THICKNESS * 0.5 + 0.48);
      if (geometry.hasPodium) {
        woodArchParts.push(
          makeNonIndexedBox(width * 0.46, 0.14, 0.86, rx, 0.08 + 0.07, innerFrontZ),
        );
        woodArchParts.push(
          makeNonIndexedBox(
            0.52,
            0.56,
            0.38,
            rx - width * 0.14,
            0.08 + 0.14 + 0.28,
            innerFrontZ + corridorSign * 0.06,
          ),
        );
        if (geometry.hasChalkboard) {
          const boardZ = teachingZ + corridorSign * (WALL_THICKNESS * 0.5 + 0.05);
          woodArchParts.push(
            makeNonIndexedBox(width * 0.58, 0.78, 0.06, rx, 0.08 + 0.74, boardZ),
          );
          chalkboardParts.push(
            makeNonIndexedBox(
              width * 0.53,
              0.68,
              0.04,
              rx,
              0.08 + 0.74,
              boardZ + corridorSign * 0.025,
            ),
          );
          mullionParts.push(
            makeNonIndexedBox(
              width * 0.58,
              0.05,
              0.13,
              rx,
              0.08 + 0.34,
              boardZ + corridorSign * 0.06,
            ),
          );
        }
      }

      if (geometry.hasBookshelves) {
        const shelfZ = teachingZ + corridorSign * (WALL_THICKNESS * 0.5 + 0.24);
        for (const sx of [-width * 0.28, width * 0.28]) {
          woodArchParts.push(makeNonIndexedBox(width * 0.26, 1.24, 0.34, rx + sx, 0.08 + 0.62, shelfZ));
        }
        // Librarian / service counter
        const libZ = shelfZ + corridorSign * 0.48;
        trimParts.push(makeNonIndexedBox(1.25, 0.56, 0.52, rx, 0.08 + 0.28, libZ));
        woodArchParts.push(makeNonIndexedBox(1.34, 0.06, 0.58, rx, 0.08 + 0.59, libZ));
      }
    }

    const corridorPlinthGeo = mergeGeometryList(corridorParts);
    const terrazzoFloorsGeo = mergeGeometryList(terrazzoParts);
    const baseboardsGeo = mergeGeometryList(baseboardParts);
    const wallsGeo = mergeGeometryList(wallParts);
    const trimsGeo = mergeGeometryList(trimParts);
    const mullionsGeo = mergeGeometryList(mullionParts);
    const windowGlassGeo = mergeGeometryList(glassParts);
    const woodArchGeo = mergeGeometryList(woodArchParts);
    const chalkboardsGeo = mergeGeometryList(chalkboardParts);
    const conduitsGeo = mergeGeometryList(conduitParts);
    const doorSwingsGeo = mergeGeometryList(doorSwingParts);

    // Instanced shared unit & status silhouette geometries
    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const availPinGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.1, 14);
    const inUseDiamondGeo = new THREE.BoxGeometry(0.18, 0.12, 0.18);
    const maintConeGeo = new THREE.ConeGeometry(0.13, 0.22, 3);
    const noOutletBarGeo = new THREE.BoxGeometry(0.22, 0.04, 0.06);
    const mineRingGeo = new THREE.RingGeometry(0.32, 0.42, 24);
    mineRingGeo.rotateX(-Math.PI / 2);

    // Architectural Materials
    const corridorMat = new THREE.MeshStandardMaterial({
      color: archPalette.stone,
      map: textures.plazaStoneTex,
      roughness: 0.9,
    });
    const terrazzoMat = new THREE.MeshStandardMaterial({
      color: palette.isDark ? rgbColor(74, 92, 118) : rgbColor(244, 242, 236),
      map: textures.terrazzoFloorTex,
      roughness: 0.88,
    });
    const baseboardMat = new THREE.MeshStandardMaterial({
      color: archPalette.stone,
      roughness: 0.8,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      color: archPalette.wall,
      roughness: 0.82,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: archPalette.trim,
      roughness: 0.5,
    });
    const mullionMat = new THREE.MeshStandardMaterial({
      color: archPalette.parapet,
      roughness: 0.58,
    });
    const windowGlassMat = new THREE.MeshStandardMaterial({
      color: archPalette.glass,
      map: textures.glassCurtainFacadeTex,
      transparent: true,
      opacity: 0.45,
      roughness: 0.18,
    });
    const woodArchMat = new THREE.MeshStandardMaterial({
      color: palette.isDark ? rgbColor(174, 134, 94) : rgbColor(232, 198, 152),
      map: textures.woodDeskTex,
      roughness: 0.65,
    });
    const chalkboardMat = new THREE.MeshStandardMaterial({
      color: palette.isDark ? rgbColor(24, 72, 54) : rgbColor(29, 86, 62),
      roughness: 0.76,
    });
    const conduitMat = new THREE.MeshStandardMaterial({
      color: palette.outletAvailable,
      roughness: 0.4,
    });
    const doorSwingMat = new THREE.MeshBasicMaterial({
      color: archPalette.trim,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    // Instanced Desk & Marker Materials (white base where instanceColor is applied)
    const riserMat = new THREE.MeshStandardMaterial({
      color: archPalette.stone,
      roughness: 0.86,
    });
    const deskTopMat = new THREE.MeshStandardMaterial({
      color: rgbColor(255, 255, 255),
      map: textures.woodDeskTex,
      roughness: 0.58,
    });
    const legMat = new THREE.MeshStandardMaterial({
      color: palette.borderStrong,
      metalness: 0.25,
      roughness: 0.52,
    });
    const chairMat = new THREE.MeshStandardMaterial({
      color: palette.isDark ? rgbColor(58, 74, 96) : rgbColor(74, 92, 118),
      roughness: 0.68,
    });
    const socketHousingMat = new THREE.MeshStandardMaterial({
      color: palette.isDark ? rgbColor(52, 62, 78) : rgbColor(234, 236, 240),
      roughness: 0.45,
    });
    const ledMat = new THREE.MeshBasicMaterial({
      color: rgbColor(255, 255, 255),
    });
    const laptopBaseMat = new THREE.MeshStandardMaterial({
      color: palette.borderStrong,
      metalness: 0.42,
      roughness: 0.34,
    });
    const laptopScreenMat = new THREE.MeshStandardMaterial({
      color: palette.powerbankReady,
      emissive: palette.powerbankReady,
      emissiveIntensity: 0.28,
      roughness: 0.22,
    });
    const bookInstMat = new THREE.MeshStandardMaterial({
      color: rgbColor(255, 255, 255),
      roughness: 0.65,
    });
    const availPinMat = new THREE.MeshStandardMaterial({
      color: palette.outletAvailable,
      roughness: 0.4,
    });
    const inUseDiamondMat = new THREE.MeshStandardMaterial({
      color: palette.outletInUse,
      roughness: 0.42,
    });
    const maintConeMat = new THREE.MeshStandardMaterial({
      color: palette.maintenance,
      roughness: 0.45,
    });
    const noOutletBarMat = new THREE.MeshStandardMaterial({
      color: palette.noOutlet,
      roughness: 0.85,
    });
    const mineRingMat = new THREE.MeshBasicMaterial({
      color: palette.brandPrimary,
      side: THREE.DoubleSide,
    });

    const corridorPlinthMesh = corridorPlinthRef.current;
    const terrazzoFloorsMesh = terrazzoFloorsRef.current;
    const baseboardsMesh = baseboardsRef.current;
    const wallsMesh = wallsRef.current;
    const trimsMesh = trimsRef.current;
    const mullionsMesh = mullionsRef.current;
    const windowGlassMesh = windowGlassRef.current;
    const woodArchMesh = woodArchRef.current;
    const chalkboardsMesh = chalkboardsRef.current;
    const conduitsMesh = conduitsRef.current;
    const doorSwingsMesh = doorSwingsRef.current;

    const risersInst = risersInstRef.current;
    const deskTopsInst = deskTopsInstRef.current;
    const deskFramesInst = deskFramesInstRef.current;
    const chairsInst = chairsInstRef.current;
    const socketStripsInst = socketStripsInstRef.current;
    const socketLedsInst = socketLedsInstRef.current;
    const laptopBasesInst = laptopBasesInstRef.current;
    const laptopScreensInst = laptopScreensInstRef.current;
    const booksInst = booksInstRef.current;
    const availPinsInst = availPinsInstRef.current;
    const inUseDiamondsInst = inUseDiamondsInstRef.current;
    const maintConesInst = maintConesInstRef.current;
    const noOutletBarsInst = noOutletBarsInstRef.current;
    const mineRingsInst = mineRingsInstRef.current;

    // Assign static merged floor architecture meshes
    assignMeshResource(corridorPlinthMesh, corridorPlinthGeo, corridorMat);
    assignMeshResource(terrazzoFloorsMesh, terrazzoFloorsGeo, terrazzoMat);
    assignMeshResource(baseboardsMesh, baseboardsGeo, baseboardMat);
    assignMeshResource(wallsMesh, wallsGeo, wallMat);
    assignMeshResource(trimsMesh, trimsGeo, trimMat);
    assignMeshResource(mullionsMesh, mullionsGeo, mullionMat);
    assignMeshResource(windowGlassMesh, windowGlassGeo, windowGlassMat);
    assignMeshResource(woodArchMesh, woodArchGeo, woodArchMat);
    assignMeshResource(chalkboardsMesh, chalkboardsGeo, chalkboardMat);
    assignMeshResource(conduitsMesh, conduitsGeo, conduitMat);
    assignMeshResource(doorSwingsMesh, doorSwingsGeo, doorSwingMat);

    // Build instance matrices & colors across all rooms on the floor
    const riserMatrices: THREE.Matrix4[] = [];
    const deskTopMatrices: THREE.Matrix4[] = [];
    const deskTopColors: THREE.Color[] = [];
    const frameMatrices: THREE.Matrix4[] = [];
    const chairMatrices: THREE.Matrix4[] = [];
    const socketMatrices: THREE.Matrix4[] = [];
    const ledMatrices: THREE.Matrix4[] = [];
    const ledColors: THREE.Color[] = [];
    const laptopBaseMatrices: THREE.Matrix4[] = [];
    const laptopScreenMatrices: THREE.Matrix4[] = [];
    const availMatrices: THREE.Matrix4[] = [];
    const inUseMatrices: THREE.Matrix4[] = [];
    const maintMatrices: THREE.Matrix4[] = [];
    const noOutletMatrices: THREE.Matrix4[] = [];
    const mineRingMatrices: THREE.Matrix4[] = [];

    const poweredOakColor = palette.isDark ? rgbColor(176, 138, 96) : rgbColor(238, 214, 174);
    const centerUnpoweredColor = palette.isDark ? rgbColor(102, 116, 136) : rgbColor(218, 216, 210);

    const dummy = new THREE.Object3D();
    const pushTransform = (
      target: THREE.Matrix4[],
      px: number,
      py: number,
      pz: number,
      sx = 1,
      sy = 1,
      sz = 1,
      rx = 0,
      ry = 0,
    ): void => {
      dummy.position.set(px, py, pz);
      dummy.rotation.set(rx, ry, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      target.push(dummy.matrix.clone());
    };

    for (const d of allDesks) {
      const floorTopY = 0.08 + d.worldY;
      if (d.riserHeight > 0) {
        pushTransform(
          riserMatrices,
          d.worldX,
          0.08 + d.riserHeight * 0.5,
          d.worldZ,
          d.deskW + 0.16,
          d.riserHeight,
          d.deskD + 0.16,
        );
      }

      // Desk tabletop
      pushTransform(deskTopMatrices, d.worldX, floorTopY + 0.34, d.worldZ, d.deskW, 0.05, d.deskD);
      deskTopColors.push(d.isCenterNoOutlet ? centerUnpoweredColor : poweredOakColor);

      // 4 legs + modesty bar oriented toward teaching wall via corridorSign
      const lx = d.deskW * 0.4;
      const lz = d.deskD * 0.36;
      pushTransform(frameMatrices, d.worldX - lx, floorTopY + 0.16, d.worldZ - lz, 0.04, 0.32, 0.04);
      pushTransform(frameMatrices, d.worldX + lx, floorTopY + 0.16, d.worldZ - lz, 0.04, 0.32, 0.04);
      pushTransform(frameMatrices, d.worldX - lx, floorTopY + 0.16, d.worldZ + lz, 0.04, 0.32, 0.04);
      pushTransform(frameMatrices, d.worldX + lx, floorTopY + 0.16, d.worldZ + lz, 0.04, 0.32, 0.04);
      pushTransform(
        frameMatrices,
        d.worldX,
        floorTopY + 0.23,
        d.worldZ - d.corridorSign * lz,
        d.deskW * 0.84,
        0.14,
        0.025,
      );

      // Student chair behind desk on the corridor-facing side
      const chairZ = d.worldZ + d.corridorSign * d.deskD * 0.52;
      pushTransform(chairMatrices, d.worldX, floorTopY + 0.2, chairZ, 0.3, 0.04, 0.28);
      pushTransform(
        chairMatrices,
        d.worldX,
        floorTopY + 0.33,
        chairZ + d.corridorSign * 0.12,
        0.3,
        0.24,
        0.04,
      );

      // Socket strip & LED on powered desks along the front (teaching-facing) edge
      if (!d.isCenterNoOutlet) {
        const stripZ = d.worldZ - d.corridorSign * d.deskD * 0.36;
        pushTransform(socketMatrices, d.worldX, floorTopY + 0.375, stripZ, d.deskW * 0.66, 0.025, 0.075);
        pushTransform(
          ledMatrices,
          d.worldX + d.corridorSign * d.deskW * 0.24,
          floorTopY + 0.39,
          stripZ,
          0.04,
          0.015,
          0.025,
        );
        ledColors.push(getStatusColor(d.status, palette));
      }

      // Open laptop when IN_USE, facing the seated student
      if (d.status === 'IN_USE') {
        const laptopX = d.worldX - d.corridorSign * d.deskW * 0.16;
        const laptopYaw = d.corridorSign < 0 ? Math.PI : 0;
        pushTransform(
          laptopBaseMatrices,
          laptopX,
          floorTopY + 0.372,
          d.worldZ + d.corridorSign * 0.03,
          0.24,
          0.018,
          0.17,
          0,
          laptopYaw,
        );
        pushTransform(
          laptopScreenMatrices,
          laptopX,
          floorTopY + 0.45,
          d.worldZ - d.corridorSign * 0.05,
          0.24,
          0.16,
          0.016,
          -0.22 * d.corridorSign,
          laptopYaw,
        );
      }

      // 4-channel status geometry marker
      if (!d.hasOutlet || d.status === 'NO_OUTLET') {
        pushTransform(noOutletMatrices, d.worldX, floorTopY + 0.39, d.worldZ);
      } else if (d.status === 'AVAILABLE') {
        pushTransform(availMatrices, d.worldX, floorTopY + 0.43, d.worldZ);
      } else if (d.status === 'IN_USE') {
        pushTransform(inUseMatrices, d.worldX, floorTopY + 0.45, d.worldZ, 1, 1, 1, 0, Math.PI / 4);
      } else {
        pushTransform(maintMatrices, d.worldX, floorTopY + 0.48, d.worldZ);
      }

      if (d.isUserActive) {
        pushTransform(mineRingMatrices, d.worldX, floorTopY + 0.018, d.worldZ);
      }
    }

    const bookPalette = [
      archPalette.trim,
      palette.powerbankReady,
      archPalette.wall,
      palette.outletAvailable,
    ];
    const bookMatrices: THREE.Matrix4[] = [];
    const bookColors: THREE.Color[] = [];
    for (const b of allBooks) {
      pushTransform(bookMatrices, b.x, b.y, b.z, 0.07, 0.22, 0.18);
      bookColors.push(bookPalette[b.colorIndex % bookPalette.length]!);
    }

    populateInstancedMesh(risersInst, unitBoxGeo, riserMat, riserMatrices);
    populateInstancedMesh(deskTopsInst, unitBoxGeo, deskTopMat, deskTopMatrices, deskTopColors);
    populateInstancedMesh(deskFramesInst, unitBoxGeo, legMat, frameMatrices);
    populateInstancedMesh(chairsInst, unitBoxGeo, chairMat, chairMatrices);
    populateInstancedMesh(socketStripsInst, unitBoxGeo, socketHousingMat, socketMatrices);
    populateInstancedMesh(socketLedsInst, unitBoxGeo, ledMat, ledMatrices, ledColors);
    populateInstancedMesh(laptopBasesInst, unitBoxGeo, laptopBaseMat, laptopBaseMatrices);
    populateInstancedMesh(laptopScreensInst, unitBoxGeo, laptopScreenMat, laptopScreenMatrices);
    populateInstancedMesh(booksInst, unitBoxGeo, bookInstMat, bookMatrices, bookColors);
    populateInstancedMesh(availPinsInst, availPinGeo, availPinMat, availMatrices);
    populateInstancedMesh(inUseDiamondsInst, inUseDiamondGeo, inUseDiamondMat, inUseMatrices);
    populateInstancedMesh(maintConesInst, maintConeGeo, maintConeMat, maintMatrices);
    populateInstancedMesh(noOutletBarsInst, noOutletBarGeo, noOutletBarMat, noOutletMatrices);
    populateInstancedMesh(mineRingsInst, mineRingGeo, mineRingMat, mineRingMatrices);

    onInvalidate?.();

    const staticGeos: Array<THREE.BufferGeometry | null> = [
      corridorPlinthGeo,
      terrazzoFloorsGeo,
      baseboardsGeo,
      wallsGeo,
      trimsGeo,
      mullionsGeo,
      windowGlassGeo,
      woodArchGeo,
      chalkboardsGeo,
      conduitsGeo,
      doorSwingsGeo,
      unitBoxGeo,
      availPinGeo,
      inUseDiamondGeo,
      maintConeGeo,
      noOutletBarGeo,
      mineRingGeo,
    ];
    const staticMats: THREE.Material[] = [
      corridorMat,
      terrazzoMat,
      baseboardMat,
      wallMat,
      trimMat,
      mullionMat,
      windowGlassMat,
      woodArchMat,
      chalkboardMat,
      conduitMat,
      doorSwingMat,
      riserMat,
      deskTopMat,
      legMat,
      chairMat,
      socketHousingMat,
      ledMat,
      laptopBaseMat,
      laptopScreenMat,
      bookInstMat,
      availPinMat,
      inUseDiamondMat,
      maintConeMat,
      noOutletBarMat,
      mineRingMat,
    ];

    return () => {
      resetMeshPlaceholder(corridorPlinthMesh);
      resetMeshPlaceholder(terrazzoFloorsMesh);
      resetMeshPlaceholder(baseboardsMesh);
      resetMeshPlaceholder(wallsMesh);
      resetMeshPlaceholder(trimsMesh);
      resetMeshPlaceholder(mullionsMesh);
      resetMeshPlaceholder(windowGlassMesh);
      resetMeshPlaceholder(woodArchMesh);
      resetMeshPlaceholder(chalkboardsMesh);
      resetMeshPlaceholder(conduitsMesh);
      resetMeshPlaceholder(doorSwingsMesh);

      resetMeshPlaceholder(risersInst);
      resetMeshPlaceholder(deskTopsInst);
      resetMeshPlaceholder(deskFramesInst);
      resetMeshPlaceholder(chairsInst);
      resetMeshPlaceholder(socketStripsInst);
      resetMeshPlaceholder(socketLedsInst);
      resetMeshPlaceholder(laptopBasesInst);
      resetMeshPlaceholder(laptopScreensInst);
      resetMeshPlaceholder(booksInst);
      resetMeshPlaceholder(availPinsInst);
      resetMeshPlaceholder(inUseDiamondsInst);
      resetMeshPlaceholder(maintConesInst);
      resetMeshPlaceholder(noOutletBarsInst);
      resetMeshPlaceholder(mineRingsInst);

      for (const geo of staticGeos) {
        geo?.dispose();
      }
      for (const mat of staticMats) {
        mat.dispose();
      }
      textures.dispose();
    };
  }, [
    allBooks,
    allDesks,
    buildingCode,
    layout.corridorZs,
    onInvalidate,
    palette,
    placements,
    rooms.length,
    spanDepth,
    spanWidth,
  ]);

  return (
    <group name={`floor-plan-world-${buildingCode}`}>
      {includeLighting && (
        <>
          <ambientLight intensity={palette.isDark ? 0.45 : 0.34} />
          <directionalLight
            position={[14, 22, 16]}
            intensity={palette.isDark ? 1.05 : 1.32}
            castShadow
            shadow-mapSize={[1024, 1024]}
            shadow-bias={-0.0004}
            shadow-normalBias={0.03}
            shadow-camera-left={-spanWidth * 0.75}
            shadow-camera-right={spanWidth * 0.75}
            shadow-camera-top={spanDepth * 0.75}
            shadow-camera-bottom={-spanDepth * 0.75}
            shadow-camera-near={2}
            shadow-camera-far={70}
          />
          <hemisphereLight
            args={[palette.bgSurface, palette.bgSubtle, palette.isDark ? 0.72 : 0.58]}
          />
        </>
      )}

      {/* Merged Architectural Floor & Corridor Meshes */}
      <mesh ref={corridorPlinthRef} receiveShadow />
      <mesh ref={terrazzoFloorsRef} receiveShadow />
      <mesh ref={baseboardsRef} receiveShadow />
      <mesh ref={wallsRef} castShadow receiveShadow />
      <mesh ref={trimsRef} />
      <mesh ref={mullionsRef} />
      <mesh ref={windowGlassRef} />
      <mesh ref={woodArchRef} castShadow receiveShadow />
      <mesh ref={chalkboardsRef} />
      <mesh ref={conduitsRef} />
      <mesh ref={doorSwingsRef} />

      {/* GPU-Instanced Desks, Chairs, Risers, Sockets, Laptops, Books & 4-Channel Markers */}
      <instancedMesh key={`risers-${deskCapacity}`} ref={risersInstRef} args={[undefined, undefined, deskCapacity]} receiveShadow />
      <instancedMesh key={`desks-${deskCapacity}`} ref={deskTopsInstRef} args={[undefined, undefined, deskCapacity]} castShadow receiveShadow />
      <instancedMesh key={`frames-${frameCapacity}`} ref={deskFramesInstRef} args={[undefined, undefined, frameCapacity]} />
      <instancedMesh key={`chairs-${chairCapacity}`} ref={chairsInstRef} args={[undefined, undefined, chairCapacity]} />
      <instancedMesh key={`sockets-${deskCapacity}`} ref={socketStripsInstRef} args={[undefined, undefined, deskCapacity]} />
      <instancedMesh key={`leds-${deskCapacity}`} ref={socketLedsInstRef} args={[undefined, undefined, deskCapacity]} />
      <instancedMesh key={`lapbase-${deskCapacity}`} ref={laptopBasesInstRef} args={[undefined, undefined, deskCapacity]} />
      <instancedMesh key={`lapscr-${deskCapacity}`} ref={laptopScreensInstRef} args={[undefined, undefined, deskCapacity]} />
      <instancedMesh key={`books-${bookCapacity}`} ref={booksInstRef} args={[undefined, undefined, bookCapacity]} />
      <instancedMesh key={`avail-${deskCapacity}`} ref={availPinsInstRef} args={[undefined, undefined, deskCapacity]} />
      <instancedMesh key={`inuse-${deskCapacity}`} ref={inUseDiamondsInstRef} args={[undefined, undefined, deskCapacity]} />
      <instancedMesh key={`maint-${deskCapacity}`} ref={maintConesInstRef} args={[undefined, undefined, deskCapacity]} />
      <instancedMesh key={`noout-${deskCapacity}`} ref={noOutletBarsInstRef} args={[undefined, undefined, deskCapacity]} />
      <instancedMesh key={`mine-${deskCapacity}`} ref={mineRingsInstRef} args={[undefined, undefined, deskCapacity]} />

      {/* Interactive Room Hit Targets & Corridor-Edge Non-Occluding Plaques */}
      {placements.map((placement) => {
        const roomCode = placement.detail.room.code;
        const isHovered = hoveredRoomCode === roomCode;
        const plaqueZ = placement.z + placement.corridorSign * (placement.depth * 0.5 + 0.58);
        // Elevate row-2 (corridorSign < 0) plaques above the south corridor lintel (1.40) so +Z isometric camera has unobstructed sightline.
        const plaqueY = placement.corridorSign < 0 ? 1.46 : 0.48;
        return (
          <group key={roomCode}>
            <mesh
              position={[placement.x, 0.14, placement.z]}
              rotation={[-Math.PI / 2, 0, 0]}
              onClick={(event: ThreeEvent<MouseEvent>) => {
                event.stopPropagation();
                onSelectRoom(roomCode);
              }}
              onPointerOver={(event: ThreeEvent<PointerEvent>) => {
                event.stopPropagation();
                setHoveredRoomCode(roomCode);
                if (typeof document !== 'undefined') {
                  document.body.style.cursor = 'pointer';
                }
                onInvalidate?.();
              }}
              onPointerOut={() => {
                setHoveredRoomCode((prev) => (prev === roomCode ? null : prev));
                if (typeof document !== 'undefined') {
                  document.body.style.cursor = 'auto';
                }
                onInvalidate?.();
              }}
            >
              <planeGeometry args={[placement.width, placement.depth]} />
              <meshBasicMaterial
                color={palette.focusRing}
                transparent
                opacity={isHovered ? 0.14 : 0}
                depthWrite={false}
              />
            </mesh>

            <FloorRoomPlaque
              roomCode={roomCode}
              corridorSign={placement.corridorSign}
              freePorts={placement.freePorts}
              totalPorts={placement.totalPorts}
              position={[placement.x, plaqueY, plaqueZ]}
              rotation={[-0.68, 0, 0]}
              palette={palette}
              onSelectRoom={onSelectRoom}
              onHoverChange={(nextHovered) => {
                setHoveredRoomCode(nextHovered ? roomCode : null);
                if (typeof document !== 'undefined') {
                  document.body.style.cursor = nextHovered ? 'pointer' : 'auto';
                }
              }}
              onInvalidate={onInvalidate}
            />
          </group>
        );
      })}

      {/* Keep reducedMotion prop referenced cleanly for Scene-level motion hooks */}
      {reducedMotion ? null : null}
    </group>
  );
}

export function DrawCallReporter({ hostRef }: { readonly hostRef: RefObject<HTMLDivElement | null> }) {
  useFrame((state) => {
    // Schedule right after useFrame so gl.render() completes under frameloop="demand" before reading gl.info.render.calls.
    queueMicrotask(() => {
      const hostEl = hostRef.current;
      const calls = state?.gl?.info?.render?.calls;
      if (hostEl && typeof calls === 'number') {
        hostEl.setAttribute('data-draw-calls', String(calls));
      }
    });
  });
  return null;
}

function FloorPlanWorldConnector({
  buildingCode,
  rooms,
  activeUserDeskId,
  onSelectRoom,
  palette,
  reducedMotion,
}: Omit<FloorPlanWorld3DProps, 'onInvalidate'>) {
  const { invalidate } = useThree();
  return (
    <FloorPlanWorld3D
      buildingCode={buildingCode}
      rooms={rooms}
      activeUserDeskId={activeUserDeskId}
      onSelectRoom={onSelectRoom}
      palette={palette}
      reducedMotion={reducedMotion}
      onInvalidate={invalidate}
    />
  );
}

function FloorPlanControls({
  reducedMotion,
  maxDistance,
}: {
  readonly reducedMotion: boolean;
  readonly maxDistance: number;
}) {
  const { camera, gl, invalidate } = useThree();
  const controlsRef = useRef<OrbitControls | null>(null);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) {
      return undefined;
    }
    const handleChange = () => invalidate();
    controls.addEventListener('change', handleChange);
    return () => {
      // Do not call controls.dispose() here so React 19 <StrictMode> keeps DOM wheel/pointer listeners intact.
      controls.removeEventListener('change', handleChange);
    };
  }, [invalidate]);

  useFrame(() => {
    if (!reducedMotion && controlsRef.current?.update()) {
      invalidate();
    }
  });

  return (
    <FloorPlanOrbitControlsElement
      ref={controlsRef}
      args={[camera, gl.domElement]}
      enableDamping={!reducedMotion}
      dampingFactor={0.08}
      maxPolarAngle={Math.PI * 0.46}
      minPolarAngle={0.22}
      minDistance={6}
      maxDistance={maxDistance}
    />
  );
}

export default function FloorPlan3DScene({
  buildingCode,
  floorNumber,
  rooms,
  activeUserDeskId,
  onSelectRoom,
  reducedMotion,
  onFallback,
  ariaLabel,
}: FloorPlan3DSceneProps) {
  const palette = useSpatialThemePalette();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const isUnmountingRef = useRef<boolean>(false);
  const onFallbackRef = useRef(onFallback);
  const [viewportWidth, setViewportWidth] = useState<number>(0);

  useEffect(() => {
    onFallbackRef.current = onFallback;
  }, [onFallback]);

  useEffect(() => {
    const hostEl = hostRef.current;
    if (!hostEl) {
      return undefined;
    }
    const syncWidth = () => setViewportWidth(hostEl.clientWidth);
    syncWidth();
    if (typeof ResizeObserver !== 'function') {
      return undefined;
    }
    const observer = new ResizeObserver(syncWidth);
    observer.observe(hostEl);
    return () => {
      observer.disconnect();
    };
  }, []);

  const floorLayout = useMemo(() => computeFloorGridLayout(rooms.length), [rooms.length]);

  // Clear GL context listeners before Canvas teardown calls gl.forceContextLoss() so unmount never triggers fallback.
  useLayoutEffect(() => {
    isUnmountingRef.current = false;
    return () => {
      isUnmountingRef.current = true;
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, []);

  const handleCreated = useCallback(
    ({ gl, invalidate }: { gl: THREE.WebGLRenderer; invalidate: () => void }) => {
      const canvas = gl.domElement;
      cleanupRef.current?.();
      cleanupRef.current = attachWebGLContextListeners(canvas, {
        onContextLost: () => {
          if (!isUnmountingRef.current) {
            onFallbackRef.current();
          }
        },
        onContextCreationError: () => {
          if (!isUnmountingRef.current) {
            onFallbackRef.current();
          }
        },
      });
      invalidate();
    },
    [],
  );

  const camDist = Math.max(13, floorLayout.spanWidth * 0.72, floorLayout.spanDepth * 0.76);
  const maxCameraDistance = Math.max(
    48,
    Math.round(Math.max(floorLayout.spanWidth, floorLayout.spanDepth) * 1.65),
  );
  const enableShadows = viewportWidth === 0 || viewportWidth >= 768;

  return (
    <div
      ref={hostRef}
      className="pl-floorplan-3d-host"
      role="region"
      aria-label={ariaLabel}
      data-building={buildingCode}
      data-floor={floorNumber}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
    >
      <Canvas
        frameloop="demand"
        shadows={enableShadows}
        dpr={[1, 1.5]}
        camera={{ position: [0, camDist * 0.72, camDist * 0.85], fov: 40, near: 0.5, far: 250 }}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: palette.isDark ? 1.0 : 1.04,
        }}
        onCreated={handleCreated}
      >
        <color attach="background" args={[palette.bgCanvas.getHex()]} />
        <DrawCallReporter hostRef={hostRef} />
        <FloorPlanWorldConnector
          buildingCode={buildingCode}
          rooms={rooms}
          activeUserDeskId={activeUserDeskId}
          onSelectRoom={onSelectRoom}
          palette={palette}
          reducedMotion={reducedMotion}
        />
        <FloorPlanControls reducedMotion={reducedMotion} maxDistance={maxCameraDistance} />
      </Canvas>
    </div>
  );
}
