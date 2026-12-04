import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { SpatialThemePalette } from './campusTheme';
import type { DeskItem, RoomDetailItem, RoomLandmarkLabels } from './contracts';
import { buildRoomDeskGeometry, type PositionedDeskGeometry } from './hustCampusLayout';
import { createSpatialTextureBundle } from './spatialTextures';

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

const DEFAULT_LANDMARK_LABELS: RoomLandmarkLabels = {
  podiumBoard: 'LECTURE PODIUM / BOARD',
  librarianZone: 'LIBRARIAN DESK',
  entranceDoor: 'ENTRANCE DOOR',
  corridorPowerWall: 'CORRIDOR WALL (CONCEALED POWER LINE)',
  windowWall: 'WINDOW WALL',
};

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
  ctx.font = '700 28px "Inter", "Be Vietnam Pro", sans-serif';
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

    const texture = createArchitecturalSignTexture(
      text,
      bgStyle,
      fgStyle,
      borderStyle,
    );
    if (!texture) {
      return undefined;
    }

    material.map = texture;
    material.needsUpdate = true;
    invalidate?.();

    return () => {
      material.map = null;
      material.needsUpdate = true;
      texture.dispose();
    };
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

function getDeskStatusColor(
  status: DeskItem['status'],
  palette: SpatialThemePalette,
): THREE.Color {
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

function rgbColor(r: number, g: number, b: number): THREE.Color {
  return new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
}

function DeskStatusSculpture({
  status,
  color,
  dimmed,
}: {
  readonly status: DeskItem['status'];
  readonly color: THREE.Color;
  readonly dimmed: boolean;
}) {
  const opacity = dimmed ? 0.36 : 1;

  if (status === 'AVAILABLE') {
    return (
      <group position={[0, 0.56, 0]}>
        <mesh>
          <cylinderGeometry args={[0.18, 0.18, 0.14, 18]} />
          <meshStandardMaterial color={color} roughness={0.35} transparent={dimmed} opacity={opacity} />
        </mesh>
        <mesh position={[-0.06, 0.11, 0]}>
          <cylinderGeometry args={[0.025, 0.025, 0.12, 8]} />
          <meshStandardMaterial color={color} transparent={dimmed} opacity={opacity} />
        </mesh>
        <mesh position={[0.06, 0.11, 0]}>
          <cylinderGeometry args={[0.025, 0.025, 0.12, 8]} />
          <meshStandardMaterial color={color} transparent={dimmed} opacity={opacity} />
        </mesh>
      </group>
    );
  }

  if (status === 'IN_USE') {
    return (
      <group position={[0, 0.58, 0]}>
        <mesh rotation={[0, Math.PI / 4, 0]}>
          <boxGeometry args={[0.28, 0.16, 0.28]} />
          <meshStandardMaterial color={color} roughness={0.42} transparent={dimmed} opacity={opacity} />
        </mesh>
        <mesh position={[0, 0.11, 0]} rotation={[0, Math.PI / 4, 0]}>
          <boxGeometry args={[0.32, 0.04, 0.06]} />
          <meshStandardMaterial color={color} transparent={dimmed} opacity={opacity} />
        </mesh>
      </group>
    );
  }

  if (status === 'MAINTENANCE') {
    return (
      <group position={[0, 0.6, 0]}>
        <mesh>
          <coneGeometry args={[0.2, 0.28, 3]} />
          <meshStandardMaterial color={color} roughness={0.45} transparent={dimmed} opacity={opacity} />
        </mesh>
        <mesh position={[0, 0.16, 0]} rotation={[0, 0, Math.PI / 4]}>
          <boxGeometry args={[0.28, 0.05, 0.05]} />
          <meshStandardMaterial color={color} transparent={dimmed} opacity={opacity} />
        </mesh>
        <mesh position={[0, 0.16, 0]} rotation={[0, 0, -Math.PI / 4]}>
          <boxGeometry args={[0.28, 0.05, 0.05]} />
          <meshStandardMaterial color={color} transparent={dimmed} opacity={opacity} />
        </mesh>
      </group>
    );
  }

  // NO_OUTLET: low muted outline bar
  return (
    <mesh position={[0, 0.51, 0]}>
      <boxGeometry args={[0.32, 0.05, 0.08]} />
      <meshStandardMaterial color={color} roughness={0.85} transparent={dimmed} opacity={opacity} />
    </mesh>
  );
}

function DeskNode3D({
  item,
  isSelected,
  isUserActive,
  hasActiveFilter,
  palette,
  woodDeskTex,
  legGeo,
  chairSeatGeo,
  chairBackGeo,
  reducedMotion,
  onSelectDesk,
}: {
  readonly item: PositionedDeskGeometry;
  readonly isSelected: boolean;
  readonly isUserActive: boolean;
  readonly hasActiveFilter: boolean;
  readonly palette: SpatialThemePalette;
  readonly woodDeskTex: THREE.CanvasTexture | null;
  readonly legGeo: THREE.BoxGeometry;
  readonly chairSeatGeo: THREE.BoxGeometry;
  readonly chairBackGeo: THREE.BoxGeometry;
  readonly reducedMotion: boolean;
  readonly onSelectDesk: (deskId: number) => void;
}) {
  const activeRingRef = useRef<THREE.Mesh>(null);
  const { desk, worldX, worldY, worldZ, width, depth } = item;
  const statusColor = getDeskStatusColor(desk.status, palette);
  const isFilteredOut = desk.matchesFilter === false;
  const dimmedColor = useMemo(
    () => statusColor.clone().lerp(palette.bgGrid, 0.72),
    [statusColor, palette.bgGrid],
  );
  const dimmedLegColor = useMemo(
    () => palette.borderControl.clone().lerp(palette.bgGrid, 0.65),
    [palette.borderControl, palette.bgGrid],
  );
  const effectiveStatusColor = isFilteredOut ? dimmedColor : statusColor;
  const legColor = isFilteredOut ? dimmedLegColor : palette.borderStrong;
  const deskOpacity = isFilteredOut ? 0.34 : 1;

  const desktopColor = useMemo(() => {
    if (isFilteredOut) {
      return palette.bgGrid;
    }
    if (item.isCenterNoOutlet) {
      return palette.isDark ? rgbColor(64, 74, 88) : rgbColor(214, 212, 206);
    }
    return palette.isDark ? rgbColor(116, 94, 68) : rgbColor(224, 192, 146);
  }, [isFilteredOut, item.isCenterNoOutlet, palette.bgGrid, palette.isDark]);

  const chairColor = useMemo(
    () => (palette.isDark ? rgbColor(52, 66, 86) : rgbColor(74, 92, 118)),
    [palette.isDark],
  );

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
        <mesh position={[0, -worldY * 0.5, 0]} receiveShadow>
          <boxGeometry args={[width + 0.35, worldY, depth + 0.35]} />
          <meshStandardMaterial color={palette.bgGrid} roughness={0.9} />
        </mesh>
      )}

      {/* Shared Steel Frame Legs */}
      <mesh geometry={legGeo} position={[-width * 0.4, 0.22, -depth * 0.35]}>
        <meshStandardMaterial color={legColor} transparent={isFilteredOut} opacity={deskOpacity} />
      </mesh>
      <mesh geometry={legGeo} position={[width * 0.4, 0.22, -depth * 0.35]}>
        <meshStandardMaterial color={legColor} transparent={isFilteredOut} opacity={deskOpacity} />
      </mesh>
      <mesh geometry={legGeo} position={[-width * 0.4, 0.22, depth * 0.35]}>
        <meshStandardMaterial color={legColor} transparent={isFilteredOut} opacity={deskOpacity} />
      </mesh>
      <mesh geometry={legGeo} position={[width * 0.4, 0.22, depth * 0.35]}>
        <meshStandardMaterial color={legColor} transparent={isFilteredOut} opacity={deskOpacity} />
      </mesh>

      {/* Warm Oak Wood Tabletop */}
      <mesh position={[0, 0.46, 0]} castShadow receiveShadow>
        <boxGeometry args={[width, 0.08, depth]} />
        <meshStandardMaterial
          key={isFilteredOut ? 'dimmed' : 'active'}
          color={desktopColor}
          map={isFilteredOut ? null : woodDeskTex}
          roughness={0.58}
          transparent={isFilteredOut}
          opacity={isFilteredOut ? 0.36 : 1}
        />
      </mesh>

      {/* Student Chair tucked behind desk */}
      <group position={[0, 0, depth * 0.52]}>
        <mesh geometry={chairSeatGeo} position={[0, 0.28, 0]} castShadow>
          <meshStandardMaterial color={chairColor} roughness={0.7} transparent={isFilteredOut} opacity={deskOpacity} />
        </mesh>
        <mesh geometry={chairBackGeo} position={[0, 0.48, 0.18]} castShadow>
          <meshStandardMaterial color={chairColor} roughness={0.7} transparent={isFilteredOut} opacity={deskOpacity} />
        </mesh>
      </group>

      {/* Realistic Open Laptop when Desk is IN_USE */}
      {desk.status === 'IN_USE' && (
        <group position={[-width * 0.16, 0.51, 0.04]}>
          <mesh position={[0, 0.015, 0]}>
            <boxGeometry args={[0.42, 0.025, 0.28]} />
            <meshStandardMaterial color={palette.borderStrong} metalness={0.4} roughness={0.35} />
          </mesh>
          <mesh position={[0, 0.15, -0.14]} rotation={[-0.22, 0, 0]}>
            <boxGeometry args={[0.42, 0.26, 0.02]} />
            <meshStandardMaterial
              color={palette.powerbankReady}
              emissive={palette.powerbankReady}
              emissiveIntensity={0.22}
              roughness={0.25}
            />
          </mesh>
        </group>
      )}

      {/* Powered Edge Strip */}
      {!item.isCenterNoOutlet && (
        <mesh position={[0, 0.505, -depth * 0.42]}>
          <boxGeometry args={[width * 0.84, 0.03, 0.1]} />
          <meshStandardMaterial
            color={effectiveStatusColor}
            roughness={0.4}
            transparent={isFilteredOut}
            opacity={deskOpacity}
          />
        </mesh>
      )}

      {/* Distinct 4-channel Geometry Marker */}
      <DeskStatusSculpture
        status={desk.status}
        color={effectiveStatusColor}
        dimmed={isFilteredOut}
      />

      {/* Filter Match Highlight Ring */}
      {hasActiveFilter && !isFilteredOut && (
        <mesh position={[0, 0.018, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[width * 0.5, width * 0.56, 28]} />
          <meshBasicMaterial
            color={palette.outletAvailable}
            polygonOffset
            polygonOffsetFactor={-1}
          />
        </mesh>
      )}

      {/* Selection Ring */}
      {isSelected && (
        <mesh position={[0, 0.025, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[width * 0.56, width * 0.65, 28]} />
          <meshBasicMaterial color={palette.focusRing} />
        </mesh>
      )}

      {/* Active User Ring */}
      {isUserActive && (
        <mesh ref={activeRingRef} position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[width * 0.68, width * 0.76, 28]} />
          <meshBasicMaterial
            color={palette.brandPrimary}
            transparent={isFilteredOut}
            opacity={isFilteredOut ? 0.7 : 1}
          />
        </mesh>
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
  landmarkLabels = DEFAULT_LANDMARK_LABELS,
  onInvalidate,
}: RoomBlueprint3DProps) {
  const textures = useMemo(
    () => createSpatialTextureBundle(palette.isDark),
    [palette.isDark],
  );
  const legGeo = useMemo(() => new THREE.BoxGeometry(0.07, 0.44, 0.07), []);
  const chairSeatGeo = useMemo(() => new THREE.BoxGeometry(0.46, 0.05, 0.42), []);
  const chairBackGeo = useMemo(() => new THREE.BoxGeometry(0.46, 0.38, 0.05), []);

  useEffect(() => {
    return () => {
      textures.dispose();
      legGeo.dispose();
      chairSeatGeo.dispose();
      chairBackGeo.dispose();
    };
  }, [chairBackGeo, chairSeatGeo, legGeo, textures]);

  const hasActiveUserRing = useMemo(
    () =>
      desks.some(
        (desk) => desk.id === activeUserDeskId || desk.isUserActive === true,
      ),
    [activeUserDeskId, desks],
  );

  useEffect(() => {
    if (reducedMotion || !hasActiveUserRing || !onInvalidate || typeof window === 'undefined') {
      return undefined;
    }
    const timer = window.setInterval(() => {
      onInvalidate();
    }, 42);
    return () => {
      window.clearInterval(timer);
    };
  }, [hasActiveUserRing, onInvalidate, reducedMotion]);

  const geometry = buildRoomDeskGeometry(room, desks);
  const { roomWidth, roomDepth, doorPosition, librarianDeskPosition } = geometry;

  const doorHalfW = doorPosition.width * 0.5;
  const frontWallMinZ = -roomDepth * 0.5;
  const backWallMaxZ = roomDepth * 0.5;
  const frontCorridorLen = Math.max(0, doorPosition.z - doorHalfW - frontWallMinZ);
  const backCorridorLen = Math.max(0, backWallMaxZ - (doorPosition.z + doorHalfW));
  const frontCorridorCenterZ = frontWallMinZ + frontCorridorLen * 0.5;
  const backCorridorCenterZ = doorPosition.z + doorHalfW + backCorridorLen * 0.5;

  const chalkboardGreen = useMemo(
    () => (palette.isDark ? rgbColor(24, 72, 54) : rgbColor(29, 86, 62)),
    [palette.isDark],
  );

  return (
    <RoomInvalidateContext.Provider value={onInvalidate}>
      <group>
      {/* Terrazzo Room Floor Slab (No gridHelper) */}
      <mesh position={[0, -0.05, 0]} receiveShadow>
        <boxGeometry args={[roomWidth, 0.1, roomDepth]} />
        <meshStandardMaterial
          color={palette.bgSurface}
          map={textures.terrazzoFloorTex}
          roughness={0.88}
        />
      </mesh>

      {/* Left Corridor Wall (-X) with Door Opening, Concealed Conduit Strip, and Labels */}
      {frontCorridorLen > 0.05 && (
        <mesh position={[-roomWidth * 0.5 - 0.1, 0.65, frontCorridorCenterZ]}>
          <boxGeometry args={[0.2, 1.3, frontCorridorLen]} />
          <meshStandardMaterial color={palette.bgSubtle} roughness={0.85} />
        </mesh>
      )}
      {backCorridorLen > 0.05 && (
        <mesh position={[-roomWidth * 0.5 - 0.1, 0.65, backCorridorCenterZ]}>
          <boxGeometry args={[0.2, 1.3, backCorridorLen]} />
          <meshStandardMaterial color={palette.bgSubtle} roughness={0.85} />
        </mesh>
      )}
      {/* Door Lintel & Frame */}
      <mesh position={[-roomWidth * 0.5 - 0.1, 1.15, doorPosition.z]}>
        <boxGeometry args={[0.2, 0.3, doorPosition.width]} />
        <meshStandardMaterial color={palette.bgSubtle} roughness={0.85} />
      </mesh>
      <mesh position={[-roomWidth * 0.5 - 0.04, 0.5, doorPosition.z - doorHalfW]}>
        <boxGeometry args={[0.14, 1.0, 0.08]} />
        <meshStandardMaterial color={palette.brandPrimary} roughness={0.5} />
      </mesh>
      <mesh position={[-roomWidth * 0.5 - 0.04, 0.5, doorPosition.z + doorHalfW]}>
        <boxGeometry args={[0.14, 1.0, 0.08]} />
        <meshStandardMaterial color={palette.brandPrimary} roughness={0.5} />
      </mesh>
      {/* Open Wooden Door Leaf & Floor Swing Arc */}
      <group position={[-roomWidth * 0.5, 0, doorPosition.z - doorHalfW]} rotation={[0, -0.58, 0]}>
        <mesh position={[0.45, 0.5, 0.03]}>
          <boxGeometry args={[0.9, 1.0, 0.05]} />
          <meshStandardMaterial color={palette.brandPrimary} map={textures.woodDeskTex} roughness={0.55} />
        </mesh>
      </group>
      <mesh position={[-roomWidth * 0.5, 0.012, doorPosition.z - doorHalfW]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.78, 0.86, 24, 1, -Math.PI * 0.48, Math.PI * 0.45]} />
        <meshBasicMaterial color={palette.brandPrimary} polygonOffset polygonOffsetFactor={-1} />
      </mesh>
      <ArchitecturalSignPlate
        text={landmarkLabels.entranceDoor}
        bgColor={palette.brandPrimary}
        fgColor={palette.textInverse}
        borderColor={palette.bgSurface}
        position={[-roomWidth * 0.5 + 0.08, 1.56, doorPosition.z]}
        rotation={[0, Math.PI / 2, 0]}
        width={1.9}
        height={0.44}
      />

      {/* Concealed Power Conduit Strip along Corridor Wall */}
      <mesh position={[-roomWidth * 0.5 + 0.03, 0.42, backCorridorCenterZ * 0.35]}>
        <boxGeometry args={[0.05, 0.1, Math.max(2.4, roomDepth * 0.6)]} />
        <meshStandardMaterial color={palette.outletAvailable} roughness={0.4} />
      </mesh>
      <ArchitecturalSignPlate
        text={landmarkLabels.corridorPowerWall}
        bgColor={palette.bgSurface}
        fgColor={palette.textPrimary}
        borderColor={palette.outletAvailable}
        position={[-roomWidth * 0.5 + 0.08, 1.48, backCorridorCenterZ * 0.55]}
        rotation={[0, Math.PI / 2, 0]}
        width={3.6}
        height={0.48}
      />

      {/* Right Window Wall (+X) */}
      {geometry.hasWindowWall ? (
        <group position={[roomWidth * 0.5 + 0.1, 0, 0]}>
          <mesh position={[0, 0.28, 0]}>
            <boxGeometry args={[0.2, 0.56, roomDepth]} />
            <meshStandardMaterial color={palette.bgSubtle} roughness={0.85} />
          </mesh>
          {[-roomDepth * 0.3, 0, roomDepth * 0.3].map((paneZ) => (
            <mesh key={`win-pane-${paneZ.toFixed(2)}`} position={[0, 0.92, paneZ]}>
              <boxGeometry args={[0.06, 0.68, roomDepth * 0.25]} />
              <meshStandardMaterial
                color={palette.powerbankReady}
                transparent
                opacity={0.34}
                roughness={0.18}
              />
            </mesh>
          ))}
          {[-roomDepth * 0.16, roomDepth * 0.16].map((mullionZ) => (
            <mesh key={`win-mullion-${mullionZ.toFixed(2)}`} position={[0, 0.92, mullionZ]}>
              <boxGeometry args={[0.2, 0.72, 0.14]} />
              <meshStandardMaterial color={palette.borderStrong} roughness={0.75} />
            </mesh>
          ))}
          <ArchitecturalSignPlate
            text={landmarkLabels.windowWall}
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
        <mesh position={[roomWidth * 0.5 + 0.1, 0.65, 0]}>
          <boxGeometry args={[0.2, 1.3, roomDepth]} />
          <meshStandardMaterial color={palette.bgSubtle} roughness={0.85} />
        </mesh>
      )}

      {/* Front Lecture Podium, Wood Lectern & Chalkboard */}
      {geometry.hasPodium && (
        <group position={[0, 0, -roomDepth * 0.5 + 1.15]}>
          <mesh position={[0, 0.12, 0]} receiveShadow>
            <boxGeometry args={[roomWidth * 0.48, 0.24, 1.35]} />
            <meshStandardMaterial color={palette.borderStrong} map={textures.woodDeskTex} roughness={0.72} />
          </mesh>
          <mesh position={[-roomWidth * 0.12, 0.56, 0.15]} castShadow>
            <boxGeometry args={[0.68, 0.72, 0.48]} />
            <meshStandardMaterial color={palette.bgSurface} map={textures.woodDeskTex} roughness={0.62} />
          </mesh>
          {geometry.hasChalkboard && (
            <group position={[0, 1.0, -0.78]}>
              <mesh>
                <boxGeometry args={[roomWidth * 0.58, 1.1, 0.12]} />
                <meshStandardMaterial color={chalkboardGreen} roughness={0.76} />
              </mesh>
              <mesh position={[0, -0.58, 0.08]}>
                <boxGeometry args={[roomWidth * 0.6, 0.06, 0.18]} />
                <meshStandardMaterial color={palette.borderControl} metalness={0.35} roughness={0.45} />
              </mesh>
            </group>
          )}
          <ArchitecturalSignPlate
            text={landmarkLabels.podiumBoard}
            bgColor={palette.bgSurface}
            fgColor={palette.textPrimary}
            borderColor={palette.outletAvailable}
            position={[0, 1.85, -0.68]}
            width={3.1}
            height={0.5}
          />
        </group>
      )}

      {/* Perimeter Bookshelves & Librarian Desk for LIBRARY_STUDY / LIBRARY_GROUP */}
      {geometry.hasBookshelves && (
        <group position={[0, 0, -roomDepth * 0.5 + 0.6]}>
          <mesh position={[-roomWidth * 0.28, 0.75, 0]} castShadow>
            <boxGeometry args={[roomWidth * 0.26, 1.5, 0.45]} />
            <meshStandardMaterial color={palette.borderControl} map={textures.woodDeskTex} roughness={0.72} />
          </mesh>
          <mesh position={[roomWidth * 0.28, 0.75, 0]} castShadow>
            <boxGeometry args={[roomWidth * 0.26, 1.5, 0.45]} />
            <meshStandardMaterial color={palette.borderControl} map={textures.woodDeskTex} roughness={0.72} />
          </mesh>
          {librarianDeskPosition && (
            <group position={[librarianDeskPosition.x, 0.4, 0.55]}>
              <mesh receiveShadow castShadow>
                <boxGeometry args={[1.9, 0.8, 0.85]} />
                <meshStandardMaterial color={palette.brandPrimary} roughness={0.58} />
              </mesh>
              <mesh position={[0, 0.56, 0]}>
                <boxGeometry args={[0.52, 0.34, 0.06]} />
                <meshStandardMaterial color={palette.powerbankReady} roughness={0.3} />
              </mesh>
            </group>
          )}
          <ArchitecturalSignPlate
            text={landmarkLabels.librarianZone}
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
        >
          <planeGeometry args={[0.35, roomDepth - 2.8]} />
          <meshBasicMaterial color={palette.bgGrid} />
        </mesh>
      ))}

      {/* Realistic Study Desks, Chairs & 4-Channel Power Pods */}
      {geometry.desks.map((item) => (
        <DeskNode3D
          key={item.desk.id}
          item={item}
          isSelected={item.desk.id === selectedDeskId || item.desk.isSelected === true}
          isUserActive={item.desk.id === activeUserDeskId || item.desk.isUserActive === true}
          hasActiveFilter={hasActiveFilter}
          palette={palette}
          woodDeskTex={textures.woodDeskTex}
          legGeo={legGeo}
          chairSeatGeo={chairSeatGeo}
          chairBackGeo={chairBackGeo}
          reducedMotion={reducedMotion}
          onSelectDesk={onSelectDesk}
        />
      ))}
    </group>
    </RoomInvalidateContext.Provider>
  );
}
