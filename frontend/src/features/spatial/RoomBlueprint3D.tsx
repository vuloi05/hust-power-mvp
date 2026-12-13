import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { DeskStatus } from '../../api/types';
import { useI18n } from '../../i18n';
import {
  getBuildingArchitecturalPalette,
  rgbColor,
  type SpatialThemePalette,
} from './campusTheme';
import type { DeskItem, RoomDetailItem, RoomLandmarkLabels } from './contracts';
import {
  buildRoomDeskGeometry,
  normalizeRoomSearchQuery,
  type PositionedDeskGeometry,
} from './hustCampusLayout';
import { getSpatialCopy } from './spatialI18n';
import { createSpatialTextureBundle, mountCanvasTextureWithFontRefresh } from './spatialTextures';

export interface RoomBlueprint3DProps {
  readonly room: RoomDetailItem;
  readonly desks: readonly DeskItem[];
  readonly selectedDeskId: number | null;
  readonly activeUserDeskId: number | null;
  readonly onSelectDesk: (deskId: number) => void;
  readonly palette: SpatialThemePalette;
  readonly reducedMotion: boolean;
  readonly hasActiveFilter?: boolean;
  readonly landmarkLabels?: RoomLandmarkLabels;
  readonly onInvalidate?: () => void;
}

const RoomInvalidateContext = createContext<(() => void) | undefined>(undefined);

const SOCKET_PORT_OFFSETS = [-0.28, 0, 0.28] as const;
const SHELF_LEVELS = [0.36, 0.78, 1.2] as const;
const BOOK_SLOTS = [-0.4, -0.24, -0.08, 0.08, 0.24, 0.4] as const;

export function resolveRoomBuildingCode(
  room: Pick<RoomDetailItem, 'buildingCode' | 'code'>,
): string {
  const direct = room.buildingCode?.trim();
  if (direct) {
    const collapsed = direct.toUpperCase().replace(/\s+/g, '');
    if (collapsed === 'D3,5' || collapsed === 'D3.5' || collapsed === 'D35') {
      return 'D3-5';
    }
    return collapsed;
  }
  return normalizeRoomSearchQuery(room.code).buildingCode ?? 'D9';
}

export function createArchitecturalSignTexture(
  text: string,
  bgStyle: string,
  fgStyle: string,
  borderStyle: string,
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
  ctx.fillStyle = bgStyle;
  ctx.strokeStyle = borderStyle;
  ctx.lineWidth = 6;
  ctx.fillRect(6, 6, canvas.width - 12, canvas.height - 12);
  ctx.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);

  ctx.fillStyle = fgStyle;
  ctx.font =
    '700 28px "Inter", "Be Vietnam Pro", "Noto Sans JP Variable", "Noto Sans JP", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2, canvas.width - 36);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function ArchitecturalSignPlate({
  text,
  bgColor,
  fgColor,
  borderColor,
  position,
  rotation = [0, 0, 0],
  width = 2.6,
  height = 0.56,
}: {
  readonly text: string;
  readonly bgColor: THREE.Color;
  readonly fgColor: THREE.Color;
  readonly borderColor: THREE.Color;
  readonly position: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number];
  readonly width?: number;
  readonly height?: number;
}) {
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const invalidate = useContext(RoomInvalidateContext);
  const bgStyle = bgColor.getStyle();
  const fgStyle = fgColor.getStyle();
  const borderStyle = borderColor.getStyle();

  useEffect(() => {
    const material = matRef.current;
    if (!material) {
      return undefined;
    }

    return mountCanvasTextureWithFontRefresh(
      material,
      () => createArchitecturalSignTexture(text, bgStyle, fgStyle, borderStyle),
      invalidate,
    );
  }, [bgStyle, borderStyle, fgStyle, invalidate, text]);

  return (
    <mesh position={position} rotation={rotation}>
      <planeGeometry args={[width, height]} />
      <meshBasicMaterial
        ref={matRef}
        transparent
        opacity={0.96}
        polygonOffset
        polygonOffsetFactor={-2}
      />
    </mesh>
  );
}

interface SharedRoomResources {
  readonly unitBoxGeo: THREE.BoxGeometry;
  readonly legGeo: THREE.BoxGeometry;
  readonly modestyPanelGeo: THREE.BoxGeometry;
  readonly cableTrayGeo: THREE.BoxGeometry;
  readonly deskTopGeo: THREE.BoxGeometry;
  readonly deskTrimBandGeo: THREE.BoxGeometry;
  readonly chairSeatGeo: THREE.BoxGeometry;
  readonly chairPostGeo: THREE.BoxGeometry;
  readonly chairBackGeo: THREE.BoxGeometry;
  readonly laptopBaseGeo: THREE.BoxGeometry;
  readonly laptopScreenGeo: THREE.BoxGeometry;
  readonly socketStripGeo: THREE.BoxGeometry;
  readonly socketPortGeo: THREE.BoxGeometry;
  readonly socketLedGeo: THREE.BoxGeometry;
  readonly filterRingGeo: THREE.RingGeometry;
  readonly selectedRingGeo: THREE.RingGeometry;
  readonly activeRingGeo: THREE.RingGeometry;
  readonly cameraBeaconGeo: THREE.TorusGeometry;
  readonly advisoryRingGeo: THREE.RingGeometry;
  readonly availCylGeo: THREE.CylinderGeometry;
  readonly availPinGeo: THREE.CylinderGeometry;
  readonly inUseBoxGeo: THREE.BoxGeometry;
  readonly inUseBarGeo: THREE.BoxGeometry;
  readonly maintConeGeo: THREE.ConeGeometry;
  readonly maintCrossGeo: THREE.BoxGeometry;
  readonly noOutletBarGeo: THREE.BoxGeometry;
  readonly bookGeo: THREE.BoxGeometry;
  readonly aisleStripGeo: THREE.PlaneGeometry;
  readonly doorSwingGeo: THREE.RingGeometry;
  readonly wallMat: THREE.MeshStandardMaterial;
  readonly wallBaseboardMat: THREE.MeshStandardMaterial;
  readonly parapetMat: THREE.MeshStandardMaterial;
  readonly trimMat: THREE.MeshStandardMaterial;
  readonly windowGlassMat: THREE.MeshStandardMaterial;
  readonly terrazzoMat: THREE.MeshStandardMaterial;
  readonly riserMat: THREE.MeshStandardMaterial;
  readonly woodPodiumMat: THREE.MeshStandardMaterial;
  readonly woodShelfMat: THREE.MeshStandardMaterial;
  readonly chalkboardMat: THREE.MeshStandardMaterial;
  readonly chalkTrayMat: THREE.MeshStandardMaterial;
  readonly chalkStickMat: THREE.MeshStandardMaterial;
  readonly eraserMat: THREE.MeshStandardMaterial;
  readonly deskOakMat: THREE.MeshStandardMaterial;
  readonly deskCenterMat: THREE.MeshStandardMaterial;
  readonly deskDimmedMat: THREE.MeshStandardMaterial;
  readonly deskTrimMat: THREE.MeshStandardMaterial;
  readonly deskTrimDimmedMat: THREE.MeshStandardMaterial;
  readonly legMat: THREE.MeshStandardMaterial;
  readonly legDimmedMat: THREE.MeshStandardMaterial;
  readonly chairMat: THREE.MeshStandardMaterial;
  readonly chairDimmedMat: THREE.MeshStandardMaterial;
  readonly socketHousingMat: THREE.MeshStandardMaterial;
  readonly socketHousingDimmedMat: THREE.MeshStandardMaterial;
  readonly socketRecessMat: THREE.MeshStandardMaterial;
  readonly laptopBaseMat: THREE.MeshStandardMaterial;
  readonly laptopScreenMat: THREE.MeshStandardMaterial;
  readonly statusMats: Readonly<Record<DeskStatus, THREE.MeshStandardMaterial>>;
  readonly statusDimmedMats: Readonly<Record<DeskStatus, THREE.MeshStandardMaterial>>;
  readonly ledMats: Readonly<Record<DeskStatus, THREE.MeshStandardMaterial>>;
  readonly bookMats: readonly THREE.MeshStandardMaterial[];
  readonly filterRingMat: THREE.MeshBasicMaterial;
  readonly selectedRingMat: THREE.MeshBasicMaterial;
  readonly activeUserRingMat: THREE.MeshBasicMaterial;
  readonly activeUserRingDimmedMat: THREE.MeshBasicMaterial;
  readonly cameraBeaconMat: THREE.MeshBasicMaterial;
  readonly advisoryRingMat: THREE.MeshBasicMaterial;
  readonly aisleMat: THREE.MeshBasicMaterial;
  readonly doorLeafMat: THREE.MeshStandardMaterial;
  readonly doorSwingMat: THREE.MeshBasicMaterial;
  readonly conduitMat: THREE.MeshStandardMaterial;
  readonly librarianMonitorMat: THREE.MeshStandardMaterial;
  readonly dispose: () => void;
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

function DeskStatusSculpture({
  status,
  material,
  resources,
}: {
  readonly status: DeskStatus;
  readonly material: THREE.Material;
  readonly resources: SharedRoomResources;
}) {
  if (status === 'AVAILABLE') {
    return (
      <group position={[0, 0.57, 0]}>
        <mesh geometry={resources.availCylGeo} material={material} />
        <mesh
          position={[-0.06, 0.11, 0]}
          geometry={resources.availPinGeo}
          material={material}
        />
        <mesh
          position={[0.06, 0.11, 0]}
          geometry={resources.availPinGeo}
          material={material}
        />
      </group>
    );
  }

  if (status === 'IN_USE') {
    return (
      <group position={[0, 0.59, 0]}>
        <mesh
          rotation={[0, Math.PI / 4, 0]}
          geometry={resources.inUseBoxGeo}
          material={material}
        />
        <mesh
          position={[0, 0.11, 0]}
          rotation={[0, Math.PI / 4, 0]}
          geometry={resources.inUseBarGeo}
          material={material}
        />
      </group>
    );
  }

  if (status === 'MAINTENANCE') {
    return (
      <group position={[0, 0.61, 0]}>
        <mesh geometry={resources.maintConeGeo} material={material} />
        <mesh
          position={[0, 0.16, 0]}
          rotation={[0, 0, Math.PI / 4]}
          geometry={resources.maintCrossGeo}
          material={material}
        />
        <mesh
          position={[0, 0.16, 0]}
          rotation={[0, 0, -Math.PI / 4]}
          geometry={resources.maintCrossGeo}
          material={material}
        />
      </group>
    );
  }

  return (
    <mesh
      position={[0, 0.52, 0]}
      geometry={resources.noOutletBarGeo}
      material={material}
    />
  );
}

function DeskNode3D({
  item,
  isSelected,
  isUserActive,
  hasActiveFilter,
  resources,
  reducedMotion,
  onSelectDesk,
}: {
  readonly item: PositionedDeskGeometry;
  readonly isSelected: boolean;
  readonly isUserActive: boolean;
  readonly hasActiveFilter: boolean;
  readonly resources: SharedRoomResources;
  readonly reducedMotion: boolean;
  readonly onSelectDesk: (deskId: number) => void;
}) {
  const activeRingRef = useRef<THREE.Mesh>(null);
  const { desk, worldX, worldY, worldZ, width, depth } = item;
  const isFilteredOut = desk.matchesFilter === false;
  const legMaterial = isFilteredOut ? resources.legDimmedMat : resources.legMat;
  const chairMaterial = isFilteredOut ? resources.chairDimmedMat : resources.chairMat;
  const statusMaterial = isFilteredOut
    ? resources.statusDimmedMats[desk.status]
    : resources.statusMats[desk.status];
  const ledMaterial = isFilteredOut
    ? resources.statusDimmedMats[desk.status]
    : resources.ledMats[desk.status];
  const tabletopMaterial = isFilteredOut
    ? resources.deskDimmedMat
    : item.isCenterNoOutlet
      ? resources.deskCenterMat
      : resources.deskOakMat;
  const trimMaterial = isFilteredOut
    ? resources.deskTrimDimmedMat
    : resources.deskTrimMat;
  const socketHousingMaterial = isFilteredOut
    ? resources.socketHousingDimmedMat
    : resources.socketHousingMat;

  useFrame((state) => {
    if (reducedMotion || !isUserActive || !activeRingRef.current) {
      return;
    }
    const pulse = 1 + Math.sin(state.clock.elapsedTime * 3) * 0.08;
    activeRingRef.current.scale.set(pulse, pulse, 1);
  });

  const handleClick = (event: ThreeEvent<MouseEvent>): void => {
    event.stopPropagation();
    onSelectDesk(desk.id);
  };

  return (
    <group position={[worldX, worldY, worldZ]} onClick={handleClick}>
      {/* Tiered Riser Platform for LECTURE_TIERED rows */}
      {worldY > 0 && (
        <mesh
          position={[0, -worldY * 0.5, 0]}
          scale={[width + 0.35, worldY, depth + 0.35]}
          geometry={resources.unitBoxGeo}
          material={resources.riserMat}
          receiveShadow
        />
      )}

      {/* Shared Steel Frame Legs + Modesty & Cable-Tray Frame */}
      <mesh
        geometry={resources.legGeo}
        material={legMaterial}
        position={[-width * 0.4, 0.22, -depth * 0.35]}
      />
      <mesh
        geometry={resources.legGeo}
        material={legMaterial}
        position={[width * 0.4, 0.22, -depth * 0.35]}
      />
      <mesh
        geometry={resources.legGeo}
        material={legMaterial}
        position={[-width * 0.4, 0.22, depth * 0.35]}
      />
      <mesh
        geometry={resources.legGeo}
        material={legMaterial}
        position={[width * 0.4, 0.22, depth * 0.35]}
      />
      <mesh
        geometry={resources.modestyPanelGeo}
        material={legMaterial}
        position={[0, 0.3, -depth * 0.35]}
      />
      <mesh
        geometry={resources.cableTrayGeo}
        material={legMaterial}
        position={[0, 0.38, -depth * 0.26]}
      />

      {/* Chamfered / Layered Oak Tabletop */}
      <mesh
        position={[0, 0.445, 0]}
        geometry={resources.deskTrimBandGeo}
        material={trimMaterial}
      />
      <mesh
        position={[0, 0.47, 0]}
        geometry={resources.deskTopGeo}
        material={tabletopMaterial}
        castShadow
        receiveShadow
      />

      {/* Student Chair tucked behind desk */}
      <group position={[0, 0, depth * 0.52]}>
        <mesh
          geometry={resources.chairPostGeo}
          material={legMaterial}
          position={[0, 0.14, 0]}
        />
        <mesh
          geometry={resources.chairSeatGeo}
          material={chairMaterial}
          position={[0, 0.28, 0]}
          castShadow
        />
        <mesh
          geometry={resources.chairBackGeo}
          material={chairMaterial}
          position={[0, 0.48, 0.18]}
          castShadow
        />
      </group>

      {/* Open Laptop when Desk is IN_USE */}
      {desk.status === 'IN_USE' && (
        <group position={[-width * 0.16, 0.51, 0.04]} name="desk-laptop">
          <mesh
            position={[0, 0.015, 0]}
            geometry={resources.laptopBaseGeo}
            material={resources.laptopBaseMat}
          />
          <mesh
            position={[0, 0.15, -0.14]}
            rotation={[-0.22, 0, 0]}
            geometry={resources.laptopScreenGeo}
            material={resources.laptopScreenMat}
          />
        </group>
      )}

      {/* 3-Pin / USB-C Socket Strip with LED Status Dots */}
      {!item.isCenterNoOutlet && (
        <group
          position={[0, 0.518, -depth * 0.39]}
          name={`socket-strip-${desk.deskCode}`}
          userData={{ deskCode: desk.deskCode }}
        >
          <mesh
            geometry={resources.socketStripGeo}
            material={socketHousingMaterial}
          />
          {SOCKET_PORT_OFFSETS.map((px, idx) => (
            <mesh
              key={`port-${desk.id}-${idx}`}
              position={[px * (width * 0.48), 0.018, 0]}
              geometry={resources.socketPortGeo}
              material={resources.socketRecessMat}
            />
          ))}
          <mesh
            position={[width * 0.3, 0.019, 0]}
            geometry={resources.socketLedGeo}
            material={ledMaterial}
          />
        </group>
      )}

      {/* Distinct 4-channel Geometry Marker */}
      <DeskStatusSculpture
        status={desk.status}
        material={statusMaterial}
        resources={resources}
      />

      {/* Camera-Detected 4-Channel Beacon Ring */}
      {desk.provenance === 'CAMERA' && (
        <mesh
          position={[0, 0.78, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          geometry={resources.cameraBeaconGeo}
          material={resources.cameraBeaconMat}
          name={`desk-camera-beacon-${desk.deskCode}`}
          userData={{ provenance: 'CAMERA', deskCode: desk.deskCode }}
        />
      )}

      {/* Checked-In Empty Long Advisory Ring */}
      {desk.advisoryFlag === 'CHECKED_IN_EMPTY_LONG' && (
        <mesh
          position={[0, 0.036, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          geometry={resources.advisoryRingGeo}
          material={resources.advisoryRingMat}
          name={`desk-advisory-ring-${desk.deskCode}`}
          userData={{ advisoryFlag: 'CHECKED_IN_EMPTY_LONG', deskCode: desk.deskCode }}
        />
      )}

      {/* Filter Match Highlight Ring */}
      {hasActiveFilter && !isFilteredOut && (
        <mesh
          position={[0, 0.018, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          geometry={resources.filterRingGeo}
          material={resources.filterRingMat}
        />
      )}

      {/* Selection Ring */}
      {isSelected && (
        <mesh
          position={[0, 0.025, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          geometry={resources.selectedRingGeo}
          material={resources.selectedRingMat}
        />
      )}

      {/* Active User Ring */}
      {isUserActive && (
        <mesh
          ref={activeRingRef}
          position={[0, 0.03, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          geometry={resources.activeRingGeo}
          material={
            isFilteredOut
              ? resources.activeUserRingDimmedMat
              : resources.activeUserRingMat
          }
        />
      )}
    </group>
  );
}

export function RoomBlueprint3D({
  room,
  desks,
  selectedDeskId,
  activeUserDeskId,
  onSelectDesk,
  palette,
  reducedMotion,
  hasActiveFilter = false,
  landmarkLabels,
  onInvalidate,
}: RoomBlueprint3DProps) {
  const { language } = useI18n();
  const resolvedLandmarkLabels = useMemo<RoomLandmarkLabels>(() => {
    if (landmarkLabels) {
      return landmarkLabels;
    }
    const level3 = getSpatialCopy(language).level3;
    return {
      podiumBoard: level3.podiumBoardLabel,
      librarianZone: level3.librarianZoneLabel,
      entranceDoor: level3.entranceDoorLabel,
      corridorPowerWall: level3.corridorPowerWallLabel,
      windowWall: level3.windowWallLandmarkLabel,
    };
  }, [landmarkLabels, language]);
  const buildingCode = resolveRoomBuildingCode(room);
  const textures = useMemo(
    () => createSpatialTextureBundle(palette.isDark),
    [palette.isDark],
  );
  const archPalette = useMemo(
    () => getBuildingArchitecturalPalette(buildingCode, palette.isDark),
    [buildingCode, palette.isDark],
  );

  const geometry = useMemo(
    () => buildRoomDeskGeometry(room, desks),
    [desks, room],
  );
  const { roomWidth, roomDepth, doorPosition, librarianDeskPosition } = geometry;
  const deskWidth =
    room.roomProfile === 'LIBRARY_GROUP'
      ? 2.1
      : room.roomProfile === 'LIBRARY_STUDY'
        ? 1.85
        : 1.55;
  const deskDepth = room.roomProfile === 'LIBRARY_GROUP' ? 1.35 : 0.92;

  const resources = useMemo<SharedRoomResources>(() => {
    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const legGeo = new THREE.BoxGeometry(0.065, 0.44, 0.065);
    const modestyPanelGeo = new THREE.BoxGeometry(deskWidth * 0.86, 0.22, 0.03);
    const cableTrayGeo = new THREE.BoxGeometry(deskWidth * 0.78, 0.05, 0.12);
    const deskTopGeo = new THREE.BoxGeometry(deskWidth, 0.065, deskDepth);
    const deskTrimBandGeo = new THREE.BoxGeometry(
      deskWidth + 0.04,
      0.025,
      deskDepth + 0.04,
    );
    const chairSeatGeo = new THREE.BoxGeometry(0.46, 0.05, 0.42);
    const chairPostGeo = new THREE.BoxGeometry(0.06, 0.28, 0.06);
    const chairBackGeo = new THREE.BoxGeometry(0.46, 0.36, 0.05);
    const laptopBaseGeo = new THREE.BoxGeometry(0.42, 0.025, 0.28);
    const laptopScreenGeo = new THREE.BoxGeometry(0.42, 0.26, 0.02);
    const socketStripGeo = new THREE.BoxGeometry(deskWidth * 0.72, 0.035, 0.11);
    const socketPortGeo = new THREE.BoxGeometry(0.08, 0.014, 0.06);
    const socketLedGeo = new THREE.BoxGeometry(0.045, 0.016, 0.025);
    const filterRingGeo = new THREE.RingGeometry(
      deskWidth * 0.5,
      deskWidth * 0.56,
      28,
    );
    const selectedRingGeo = new THREE.RingGeometry(
      deskWidth * 0.56,
      deskWidth * 0.65,
      28,
    );
    const activeRingGeo = new THREE.RingGeometry(
      deskWidth * 0.68,
      deskWidth * 0.76,
      28,
    );
    const cameraBeaconGeo = new THREE.TorusGeometry(0.16, 0.03, 8, 16);
    const advisoryRingGeo = new THREE.RingGeometry(
      deskWidth * 0.6,
      deskWidth * 0.67,
      6,
    );
    const availCylGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.14, 18);
    const availPinGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.12, 8);
    const inUseBoxGeo = new THREE.BoxGeometry(0.28, 0.16, 0.28);
    const inUseBarGeo = new THREE.BoxGeometry(0.32, 0.04, 0.06);
    const maintConeGeo = new THREE.ConeGeometry(0.2, 0.28, 3);
    const maintCrossGeo = new THREE.BoxGeometry(0.28, 0.05, 0.05);
    const noOutletBarGeo = new THREE.BoxGeometry(0.32, 0.05, 0.08);
    const bookGeo = new THREE.BoxGeometry(0.11, 0.25, 0.28);
    const aisleStripGeo = new THREE.PlaneGeometry(
      0.35,
      Math.max(2, roomDepth - 2.8),
    );
    const doorSwingGeo = new THREE.RingGeometry(
      0.78,
      0.86,
      24,
      1,
      -Math.PI * 0.48,
      Math.PI * 0.45,
    );

    const wallMat = new THREE.MeshStandardMaterial({
      color: archPalette.wall,
      roughness: 0.84,
    });
    const wallBaseboardMat = new THREE.MeshStandardMaterial({
      color: archPalette.stone,
      roughness: 0.8,
    });
    const parapetMat = new THREE.MeshStandardMaterial({
      color: archPalette.parapet,
      roughness: 0.68,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: archPalette.trim,
      roughness: 0.48,
    });
    const windowGlassMat = new THREE.MeshStandardMaterial({
      color: archPalette.glass,
      map: textures.glassCurtainFacadeTex,
      transparent: true,
      opacity: 0.42,
      roughness: 0.18,
    });
    const terrazzoMat = new THREE.MeshStandardMaterial({
      color: palette.isDark ? rgbColor(74, 92, 118) : rgbColor(244, 242, 236),
      map: textures.terrazzoFloorTex,
      roughness: 0.88,
    });
    const riserMat = new THREE.MeshStandardMaterial({
      color: archPalette.stone,
      roughness: 0.88,
    });
    const woodPodiumMat = new THREE.MeshStandardMaterial({
      color: palette.isDark ? rgbColor(174, 134, 94) : rgbColor(232, 198, 152),
      map: textures.woodDeskTex,
      roughness: 0.66,
    });
    const woodShelfMat = new THREE.MeshStandardMaterial({
      color: palette.isDark ? rgbColor(168, 128, 88) : rgbColor(214, 178, 134),
      map: textures.woodDeskTex,
      roughness: 0.72,
    });
    const chalkboardMat = new THREE.MeshStandardMaterial({
      color: palette.isDark ? rgbColor(24, 72, 54) : rgbColor(29, 86, 62),
      roughness: 0.76,
    });
    const chalkTrayMat = new THREE.MeshStandardMaterial({
      color: archPalette.parapet,
      metalness: 0.32,
      roughness: 0.46,
    });
    const chalkStickMat = new THREE.MeshStandardMaterial({
      color: palette.bgSurface,
      roughness: 0.8,
    });
    const eraserMat = new THREE.MeshStandardMaterial({
      color: archPalette.trim,
      roughness: 0.7,
    });

    const deskOakMat = new THREE.MeshStandardMaterial({
      color: palette.isDark ? rgbColor(176, 138, 96) : rgbColor(238, 214, 174),
      map: textures.woodDeskTex,
      roughness: 0.56,
    });
    const deskCenterMat = new THREE.MeshStandardMaterial({
      color: palette.isDark ? rgbColor(102, 116, 136) : rgbColor(218, 216, 210),
      map: textures.woodDeskTex,
      roughness: 0.66,
    });
    const deskDimmedMat = new THREE.MeshStandardMaterial({
      color: palette.bgGrid,
      roughness: 0.72,
      transparent: true,
      opacity: 0.36,
    });
    const deskTrimMat = new THREE.MeshStandardMaterial({
      color: archPalette.parapet,
      roughness: 0.55,
    });
    const deskTrimDimmedMat = new THREE.MeshStandardMaterial({
      color: palette.bgGrid,
      roughness: 0.72,
      transparent: true,
      opacity: 0.36,
    });

    const legMat = new THREE.MeshStandardMaterial({
      color: palette.borderStrong,
      metalness: 0.25,
      roughness: 0.52,
    });
    const legDimmedMat = new THREE.MeshStandardMaterial({
      color: palette.borderControl.clone().lerp(palette.bgGrid, 0.65),
      roughness: 0.7,
      transparent: true,
      opacity: 0.34,
    });
    const chairMat = new THREE.MeshStandardMaterial({
      color: palette.isDark ? rgbColor(58, 74, 96) : rgbColor(74, 92, 118),
      roughness: 0.68,
    });
    const chairDimmedMat = new THREE.MeshStandardMaterial({
      color: palette.bgGrid,
      roughness: 0.75,
      transparent: true,
      opacity: 0.34,
    });

    const socketHousingMat = new THREE.MeshStandardMaterial({
      color: palette.isDark ? rgbColor(52, 62, 78) : rgbColor(234, 236, 240),
      roughness: 0.45,
    });
    const socketHousingDimmedMat = new THREE.MeshStandardMaterial({
      color: palette.bgGrid,
      roughness: 0.7,
      transparent: true,
      opacity: 0.34,
    });
    const socketRecessMat = new THREE.MeshStandardMaterial({
      color: palette.isDark ? rgbColor(22, 28, 38) : rgbColor(56, 65, 80),
      roughness: 0.65,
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

    const statuses: readonly DeskStatus[] = [
      'AVAILABLE',
      'IN_USE',
      'MAINTENANCE',
      'NO_OUTLET',
    ];
    const statusMats = {} as Record<DeskStatus, THREE.MeshStandardMaterial>;
    const statusDimmedMats = {} as Record<DeskStatus, THREE.MeshStandardMaterial>;
    const ledMats = {} as Record<DeskStatus, THREE.MeshStandardMaterial>;

    for (const st of statuses) {
      const baseColor = getStatusColor(st, palette);
      statusMats[st] = new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: st === 'NO_OUTLET' ? 0.85 : 0.4,
      });
      statusDimmedMats[st] = new THREE.MeshStandardMaterial({
        color: baseColor.clone().lerp(palette.bgGrid, 0.72),
        roughness: 0.7,
        transparent: true,
        opacity: 0.36,
      });
      ledMats[st] = new THREE.MeshStandardMaterial({
        color: baseColor,
        emissive: baseColor,
        emissiveIntensity: st === 'NO_OUTLET' ? 0 : 0.78,
        roughness: 0.24,
      });
    }

    const bookMats = [
      new THREE.MeshStandardMaterial({ color: archPalette.trim, roughness: 0.66 }),
      new THREE.MeshStandardMaterial({ color: palette.powerbankReady, roughness: 0.62 }),
      new THREE.MeshStandardMaterial({ color: archPalette.wall, roughness: 0.72 }),
      new THREE.MeshStandardMaterial({ color: palette.outletAvailable, roughness: 0.65 }),
    ];

    const filterRingMat = new THREE.MeshBasicMaterial({
      color: palette.outletAvailable,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const selectedRingMat = new THREE.MeshBasicMaterial({
      color: palette.focusRing,
    });
    const activeUserRingMat = new THREE.MeshBasicMaterial({
      color: palette.brandPrimary,
    });
    const activeUserRingDimmedMat = new THREE.MeshBasicMaterial({
      color: palette.brandPrimary,
      transparent: true,
      opacity: 0.7,
    });
    const cameraBeaconMat = new THREE.MeshBasicMaterial({
      color: palette.powerbankReady,
    });
    const advisoryRingMat = new THREE.MeshBasicMaterial({
      color: palette.outletInUse,
    });
    const aisleMat = new THREE.MeshBasicMaterial({
      color: palette.bgGrid,
    });
    const doorLeafMat = new THREE.MeshStandardMaterial({
      color: archPalette.trim,
      map: textures.woodDeskTex,
      roughness: 0.55,
    });
    const doorSwingMat = new THREE.MeshBasicMaterial({
      color: archPalette.trim,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const conduitMat = new THREE.MeshStandardMaterial({
      color: palette.outletAvailable,
      roughness: 0.4,
    });
    const librarianMonitorMat = new THREE.MeshStandardMaterial({
      color: palette.powerbankReady,
      emissive: palette.powerbankReady,
      emissiveIntensity: 0.25,
      roughness: 0.3,
    });

    const allGeos: THREE.BufferGeometry[] = [
      unitBoxGeo,
      legGeo,
      modestyPanelGeo,
      cableTrayGeo,
      deskTopGeo,
      deskTrimBandGeo,
      chairSeatGeo,
      chairPostGeo,
      chairBackGeo,
      laptopBaseGeo,
      laptopScreenGeo,
      socketStripGeo,
      socketPortGeo,
      socketLedGeo,
      filterRingGeo,
      selectedRingGeo,
      activeRingGeo,
      cameraBeaconGeo,
      advisoryRingGeo,
      availCylGeo,
      availPinGeo,
      inUseBoxGeo,
      inUseBarGeo,
      maintConeGeo,
      maintCrossGeo,
      noOutletBarGeo,
      bookGeo,
      aisleStripGeo,
      doorSwingGeo,
    ];

    const allMats: THREE.Material[] = [
      wallMat,
      wallBaseboardMat,
      parapetMat,
      trimMat,
      windowGlassMat,
      terrazzoMat,
      riserMat,
      woodPodiumMat,
      woodShelfMat,
      chalkboardMat,
      chalkTrayMat,
      chalkStickMat,
      eraserMat,
      deskOakMat,
      deskCenterMat,
      deskDimmedMat,
      deskTrimMat,
      deskTrimDimmedMat,
      legMat,
      legDimmedMat,
      chairMat,
      chairDimmedMat,
      socketHousingMat,
      socketHousingDimmedMat,
      socketRecessMat,
      laptopBaseMat,
      laptopScreenMat,
      ...Object.values(statusMats),
      ...Object.values(statusDimmedMats),
      ...Object.values(ledMats),
      ...bookMats,
      filterRingMat,
      selectedRingMat,
      activeUserRingMat,
      activeUserRingDimmedMat,
      cameraBeaconMat,
      advisoryRingMat,
      aisleMat,
      doorLeafMat,
      doorSwingMat,
      conduitMat,
      librarianMonitorMat,
    ];

    return {
      unitBoxGeo,
      legGeo,
      modestyPanelGeo,
      cableTrayGeo,
      deskTopGeo,
      deskTrimBandGeo,
      chairSeatGeo,
      chairPostGeo,
      chairBackGeo,
      laptopBaseGeo,
      laptopScreenGeo,
      socketStripGeo,
      socketPortGeo,
      socketLedGeo,
      filterRingGeo,
      selectedRingGeo,
      activeRingGeo,
      cameraBeaconGeo,
      advisoryRingGeo,
      availCylGeo,
      availPinGeo,
      inUseBoxGeo,
      inUseBarGeo,
      maintConeGeo,
      maintCrossGeo,
      noOutletBarGeo,
      bookGeo,
      aisleStripGeo,
      doorSwingGeo,
      wallMat,
      wallBaseboardMat,
      parapetMat,
      trimMat,
      windowGlassMat,
      terrazzoMat,
      riserMat,
      woodPodiumMat,
      woodShelfMat,
      chalkboardMat,
      chalkTrayMat,
      chalkStickMat,
      eraserMat,
      deskOakMat,
      deskCenterMat,
      deskDimmedMat,
      deskTrimMat,
      deskTrimDimmedMat,
      legMat,
      legDimmedMat,
      chairMat,
      chairDimmedMat,
      socketHousingMat,
      socketHousingDimmedMat,
      socketRecessMat,
      laptopBaseMat,
      laptopScreenMat,
      statusMats,
      statusDimmedMats,
      ledMats,
      bookMats,
      filterRingMat,
      selectedRingMat,
      activeUserRingMat,
      activeUserRingDimmedMat,
      cameraBeaconMat,
      advisoryRingMat,
      aisleMat,
      doorLeafMat,
      doorSwingMat,
      conduitMat,
      librarianMonitorMat,
      dispose: () => {
        for (const geo of allGeos) {
          geo.dispose();
        }
        for (const mat of allMats) {
          mat.dispose();
        }
      },
    };
  }, [archPalette, deskDepth, deskWidth, palette, roomDepth, textures]);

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

  const hasActiveUserRing = useMemo(
    () =>
      desks.some(
        (desk) => desk.id === activeUserDeskId || desk.isUserActive === true,
      ),
    [activeUserDeskId, desks],
  );

  useEffect(() => {
    if (
      reducedMotion ||
      !hasActiveUserRing ||
      !onInvalidate ||
      typeof window === 'undefined'
    ) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      onInvalidate();
    }, 42);
    return () => {
      window.clearInterval(timer);
    };
  }, [hasActiveUserRing, onInvalidate, reducedMotion]);

  const doorHalfW = doorPosition.width * 0.5;
  const frontWallMinZ = -roomDepth * 0.5;
  const backWallMaxZ = roomDepth * 0.5;
  const frontCorridorLen = Math.max(0, doorPosition.z - doorHalfW - frontWallMinZ);
  const backCorridorLen = Math.max(0, backWallMaxZ - (doorPosition.z + doorHalfW));
  const frontCorridorCenterZ = frontWallMinZ + frontCorridorLen * 0.5;
  const backCorridorCenterZ = doorPosition.z + doorHalfW + backCorridorLen * 0.5;

  return (
    <RoomInvalidateContext.Provider value={onInvalidate}>
      <group name={`room-blueprint-${buildingCode}`} userData={{ buildingCode }}>
        {/* Terrazzo Room Floor Slab & Perimeter Stone Base Trim (No gridHelper) */}
        <mesh
          position={[0, -0.05, 0]}
          scale={[roomWidth, 0.1, roomDepth]}
          geometry={resources.unitBoxGeo}
          material={resources.terrazzoMat}
          receiveShadow
        />
        <mesh
          position={[0, -0.08, 0]}
          scale={[roomWidth + 0.44, 0.08, roomDepth + 0.44]}
          geometry={resources.unitBoxGeo}
          material={resources.wallBaseboardMat}
          receiveShadow
        />

        {/* Left Corridor Wall (-X) with Parent-Building Palette, Door Opening & Conduit */}
        {frontCorridorLen > 0.05 && (
          <mesh
            position={[-roomWidth * 0.5 - 0.1, 0.65, frontCorridorCenterZ]}
            scale={[0.2, 1.3, frontCorridorLen]}
            geometry={resources.unitBoxGeo}
            material={resources.wallMat}
          />
        )}
        {backCorridorLen > 0.05 && (
          <mesh
            position={[-roomWidth * 0.5 - 0.1, 0.65, backCorridorCenterZ]}
            scale={[0.2, 1.3, backCorridorLen]}
            geometry={resources.unitBoxGeo}
            material={resources.wallMat}
          />
        )}
        {/* Door Lintel & Parent-Palette Frame */}
        <mesh
          position={[-roomWidth * 0.5 - 0.1, 1.15, doorPosition.z]}
          scale={[0.2, 0.3, doorPosition.width]}
          geometry={resources.unitBoxGeo}
          material={resources.wallMat}
        />
        <mesh
          position={[-roomWidth * 0.5 - 0.04, 0.5, doorPosition.z - doorHalfW]}
          scale={[0.14, 1.0, 0.08]}
          geometry={resources.unitBoxGeo}
          material={resources.trimMat}
        />
        <mesh
          position={[-roomWidth * 0.5 - 0.04, 0.5, doorPosition.z + doorHalfW]}
          scale={[0.14, 1.0, 0.08]}
          geometry={resources.unitBoxGeo}
          material={resources.trimMat}
        />
        {/* Open Wooden Door Leaf & Floor Swing Arc */}
        <group
          position={[-roomWidth * 0.5, 0, doorPosition.z - doorHalfW]}
          rotation={[0, -0.58, 0]}
        >
          <mesh
            position={[0.45, 0.5, 0.03]}
            scale={[0.9, 1.0, 0.05]}
            geometry={resources.unitBoxGeo}
            material={resources.doorLeafMat}
          />
        </group>
        <mesh
          position={[-roomWidth * 0.5, 0.012, doorPosition.z - doorHalfW]}
          rotation={[-Math.PI / 2, 0, 0]}
          geometry={resources.doorSwingGeo}
          material={resources.doorSwingMat}
        />
        <ArchitecturalSignPlate
          text={resolvedLandmarkLabels.entranceDoor}
          bgColor={palette.brandPrimary}
          fgColor={palette.textInverse}
          borderColor={palette.bgSurface}
          position={[-roomWidth * 0.5 + 0.08, 1.56, doorPosition.z]}
          rotation={[0, Math.PI / 2, 0]}
          width={1.9}
          height={0.44}
        />

        {/* Concealed Power Conduit Strip along Corridor Wall */}
        <mesh
          position={[-roomWidth * 0.5 + 0.03, 0.42, backCorridorCenterZ * 0.35]}
          scale={[0.05, 0.1, Math.max(2.4, roomDepth * 0.6)]}
          geometry={resources.unitBoxGeo}
          material={resources.conduitMat}
        />
        <ArchitecturalSignPlate
          text={resolvedLandmarkLabels.corridorPowerWall}
          bgColor={palette.bgSurface}
          fgColor={palette.textPrimary}
          borderColor={palette.outletAvailable}
          position={[-roomWidth * 0.5 + 0.08, 1.48, backCorridorCenterZ * 0.55]}
          rotation={[0, Math.PI / 2, 0]}
          width={3.6}
          height={0.48}
        />

        {/* Right Window Wall (+X) with Glazed Bays, Transom & Parent-Building Mullions */}
        {geometry.hasWindowWall ? (
          <group position={[roomWidth * 0.5 + 0.1, 0, 0]} name="window-bay">
            <mesh
              position={[0, 0.28, 0]}
              scale={[0.22, 0.56, roomDepth]}
              geometry={resources.unitBoxGeo}
              material={resources.wallMat}
            />
            <mesh
              position={[0, 0.57, 0]}
              scale={[0.26, 0.06, roomDepth]}
              geometry={resources.unitBoxGeo}
              material={resources.wallBaseboardMat}
            />
            <mesh
              position={[0, 1.28, 0]}
              scale={[0.22, 0.08, roomDepth]}
              geometry={resources.unitBoxGeo}
              material={resources.parapetMat}
            />
            {[-roomDepth * 0.3, 0, roomDepth * 0.3].map((paneZ) => (
              <mesh
                key={`win-pane-${paneZ.toFixed(2)}`}
                position={[0, 0.92, paneZ]}
                scale={[0.06, 0.68, roomDepth * 0.25]}
                geometry={resources.unitBoxGeo}
                material={resources.windowGlassMat}
              />
            ))}
            {[-roomDepth * 0.16, roomDepth * 0.16].map((mullionZ) => (
              <mesh
                key={`win-mullion-${mullionZ.toFixed(2)}`}
                position={[0, 0.92, mullionZ]}
                scale={[0.2, 0.72, 0.14]}
                geometry={resources.unitBoxGeo}
                material={resources.parapetMat}
              />
            ))}
            <ArchitecturalSignPlate
              text={resolvedLandmarkLabels.windowWall}
              bgColor={palette.bgSurface}
              fgColor={palette.textPrimary}
              borderColor={palette.powerbankReady}
              position={[-0.18, 1.56, 0]}
              rotation={[0, -Math.PI / 2, 0]}
              width={2.4}
              height={0.46}
            />
          </group>
        ) : (
          <mesh
            position={[roomWidth * 0.5 + 0.1, 0.65, 0]}
            scale={[0.2, 1.3, roomDepth]}
            geometry={resources.unitBoxGeo}
            material={resources.wallMat}
          />
        )}

        {/* Front Lecture Podium, Wood Lectern & Detailed Chalkboard + Chalk Tray */}
        {geometry.hasPodium && (
          <group position={[0, 0, -roomDepth * 0.5 + 1.15]}>
            <mesh
              position={[0, 0.12, 0]}
              scale={[roomWidth * 0.48, 0.24, 1.35]}
              geometry={resources.unitBoxGeo}
              material={resources.woodShelfMat}
              receiveShadow
            />
            <mesh
              position={[-roomWidth * 0.12, 0.56, 0.15]}
              scale={[0.68, 0.72, 0.48]}
              geometry={resources.unitBoxGeo}
              material={resources.woodPodiumMat}
              castShadow
            />
            {geometry.hasChalkboard && (
              <group position={[0, 1.0, -0.78]} name="room-chalkboard">
                {/* Outer oak frame */}
                <mesh
                  scale={[roomWidth * 0.6, 1.16, 0.08]}
                  geometry={resources.unitBoxGeo}
                  material={resources.woodShelfMat}
                />
                {/* Green slate writing surface */}
                <mesh
                  position={[0, 0, 0.03]}
                  scale={[roomWidth * 0.56, 1.04, 0.08]}
                  geometry={resources.unitBoxGeo}
                  material={resources.chalkboardMat}
                />
                {/* Aluminium chalk tray + chalk sticks + felt eraser */}
                <mesh
                  position={[0, -0.58, 0.1]}
                  scale={[roomWidth * 0.6, 0.06, 0.18]}
                  geometry={resources.unitBoxGeo}
                  material={resources.chalkTrayMat}
                />
                <mesh
                  position={[-0.6, -0.53, 0.12]}
                  scale={[0.16, 0.03, 0.03]}
                  geometry={resources.unitBoxGeo}
                  material={resources.chalkStickMat}
                />
                <mesh
                  position={[0.45, -0.52, 0.12]}
                  scale={[0.24, 0.05, 0.08]}
                  geometry={resources.unitBoxGeo}
                  material={resources.eraserMat}
                />
              </group>
            )}
            <ArchitecturalSignPlate
              text={resolvedLandmarkLabels.podiumBoard}
              bgColor={palette.bgSurface}
              fgColor={palette.textPrimary}
              borderColor={palette.outletAvailable}
              position={[0, 1.85, -0.68]}
              width={3.1}
              height={0.5}
            />
          </group>
        )}

        {/* Perimeter Bookshelves with Multi-Toned Book Rows & Librarian Desk */}
        {geometry.hasBookshelves && (
          <group
            position={[0, 0, -roomDepth * 0.5 + 0.6]}
            name="room-bookshelves"
          >
            {[-roomWidth * 0.28, roomWidth * 0.28].map((shelfX, shelfIdx) => (
              <group key={`bookshelf-${shelfIdx}`} position={[shelfX, 0, 0]}>
                <mesh
                  position={[0, 0.75, 0]}
                  scale={[roomWidth * 0.26, 1.5, 0.42]}
                  geometry={resources.unitBoxGeo}
                  material={resources.woodShelfMat}
                  castShadow
                />
                {SHELF_LEVELS.map((shelfY, lvlIdx) => (
                  <group key={`shelf-row-${shelfIdx}-${lvlIdx}`}>
                    <mesh
                      position={[0, shelfY - 0.14, 0.06]}
                      scale={[roomWidth * 0.24, 0.04, 0.36]}
                      geometry={resources.unitBoxGeo}
                      material={resources.woodPodiumMat}
                    />
                    {BOOK_SLOTS.map((bxFactor, bookIdx) => (
                      <mesh
                        key={`book-${shelfIdx}-${lvlIdx}-${bookIdx}`}
                        position={[
                          bxFactor * (roomWidth * 0.48),
                          shelfY,
                          0.12,
                        ]}
                        geometry={resources.bookGeo}
                        material={
                          resources.bookMats[
                            (bookIdx + lvlIdx + shelfIdx) % resources.bookMats.length
                          ]
                        }
                      />
                    ))}
                  </group>
                ))}
              </group>
            ))}
            {librarianDeskPosition && (
              <group position={[librarianDeskPosition.x, 0.4, 0.55]}>
                <mesh
                  scale={[1.9, 0.8, 0.85]}
                  geometry={resources.unitBoxGeo}
                  material={resources.trimMat}
                  receiveShadow
                  castShadow
                />
                <mesh
                  position={[0, 0.43, 0]}
                  scale={[2.0, 0.07, 0.92]}
                  geometry={resources.unitBoxGeo}
                  material={resources.woodPodiumMat}
                />
                <mesh
                  position={[0, 0.58, 0]}
                  scale={[0.52, 0.34, 0.06]}
                  geometry={resources.unitBoxGeo}
                  material={resources.librarianMonitorMat}
                />
              </group>
            )}
            <ArchitecturalSignPlate
              text={resolvedLandmarkLabels.librarianZone}
              bgColor={palette.bgSurface}
              fgColor={palette.textPrimary}
              borderColor={palette.brandPrimary}
              position={[0, 1.75, 0.2]}
              width={2.8}
              height={0.48}
            />
          </group>
        )}

        {/* Center Aisle Strip Markers */}
        {geometry.aisleOffsetsX.map((aisleX) => (
          <mesh
            key={`aisle-${aisleX.toFixed(2)}`}
            position={[aisleX, 0.008, 0.4]}
            rotation={[-Math.PI / 2, 0, 0]}
            geometry={resources.aisleStripGeo}
            material={resources.aisleMat}
          />
        ))}

        {/* Study Desks, Chairs, Socket Strips & 4-Channel Power Pods (All Shared Geometry/Materials) */}
        {geometry.desks.map((item) => (
          <DeskNode3D
            key={item.desk.id}
            item={item}
            isSelected={item.desk.id === selectedDeskId || item.desk.isSelected === true}
            isUserActive={
              item.desk.id === activeUserDeskId || item.desk.isUserActive === true
            }
            hasActiveFilter={hasActiveFilter}
            resources={resources}
            reducedMotion={reducedMotion}
            onSelectDesk={onSelectDesk}
          />
        ))}
      </group>
    </RoomInvalidateContext.Provider>
  );
}
