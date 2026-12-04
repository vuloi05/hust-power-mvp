import type { ThreeEvent } from '@react-three/fiber';
import { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { SpatialThemePalette } from './campusTheme';
import type {
  CampusBuildingItem,
  CounterFloorItem,
  RoomFloorItem,
} from './contracts';
import {
  createCampusSignTexture,
  createSpatialTextureBundle,
} from './spatialTextures';

export interface BuildingCutaway3DProps {
  readonly building: CampusBuildingItem | null;
  readonly selectedFloorNumber: number | null;
  readonly onSelectFloor: (floorNumber: number) => void;
  readonly buildingRooms: readonly RoomFloorItem[];
  readonly buildingCounters: readonly CounterFloorItem[];
  readonly onSelectRoom: (roomCode: string) => void;
  readonly onSelectCounter?: (counterId: number) => void;
  readonly palette: SpatialThemePalette;
  readonly onInvalidate?: () => void;
}

const FLOOR_SPACING_Y = 2.4;
const FLOOR_CUTAWAY_GAP = 1.1;
const BuildingInvalidateContext = createContext<(() => void) | undefined>(undefined);

function CutawaySignPlate({
  title,
  subtitle,
  position,
  bgColor,
  fgColor,
  borderColor,
  width = 2.4,
  height = 0.72,
}: {
  readonly title: string;
  readonly subtitle: string | null;
  readonly position: readonly [number, number, number];
  readonly bgColor: THREE.Color;
  readonly fgColor: THREE.Color;
  readonly borderColor: THREE.Color;
  readonly width?: number;
  readonly height?: number;
}) {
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
    const tex = createCampusSignTexture(title, subtitle, bgStyle, fgStyle, borderStyle);
    if (!tex) {
      return undefined;
    }
    mat.map = tex;
    mat.needsUpdate = true;
    invalidate?.();
    return () => {
      mat.map = null;
      mat.needsUpdate = true;
      tex.dispose();
    };
  }, [bgStyle, borderStyle, fgStyle, invalidate, subtitle, title]);

  return (
    <mesh position={position}>
      <planeGeometry args={[width, height]} />
      <meshBasicMaterial ref={matRef} transparent opacity={0.96} side={THREE.DoubleSide} />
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
  palette,
  onInvalidate,
}: BuildingCutaway3DProps) {
  const textures = useMemo(
    () => createSpatialTextureBundle(palette.isDark),
    [palette.isDark],
  );

  useEffect(() => {
    return () => {
      textures.dispose();
    };
  }, [textures]);

  const floorCount = Math.max(1, Math.min(12, building?.floors ?? 5));
  const slabW = Math.min(22, Math.max(12, building?.footprintW ?? 16));
  const slabD = Math.min(14, Math.max(8, building?.footprintD ?? 9));
  const totalStructureHeight =
    floorCount * FLOOR_SPACING_Y + (selectedFloorNumber !== null ? FLOOR_CUTAWAY_GAP : 0) + 0.8;

  const floorNumbers = Array.from({ length: floorCount }, (_, index) => index + 1);

  const columnOffsets: readonly (readonly [number, number])[] = [
    [-slabW * 0.46, -slabD * 0.44],
    [slabW * 0.46, -slabD * 0.44],
    [-slabW * 0.46, slabD * 0.44],
    [slabW * 0.46, slabD * 0.44],
    [0, -slabD * 0.44],
  ];

  return (
    <BuildingInvalidateContext.Provider value={onInvalidate}>
      <group>
      {/* Architectural Courtyard Base Plinth (No gridHelper) */}
      <mesh position={[0, -0.05, 0]} receiveShadow>
        <boxGeometry args={[slabW + 12, 0.1, slabD + 12]} />
        <meshStandardMaterial
          color={palette.bgSubtle}
          map={textures.plazaStoneTex}
          roughness={0.92}
        />
      </mesh>
      <mesh position={[0, 0.06, 0]} receiveShadow>
        <boxGeometry args={[slabW + 1.4, 0.12, slabD + 1.4]} />
        <meshStandardMaterial color={palette.borderControl} roughness={0.85} />
      </mesh>

      {/* Structural Perimeter Columns */}
      {columnOffsets.map(([cx, cz], idx) => (
        <mesh
          key={`col-${idx}`}
          position={[cx, totalStructureHeight * 0.5, cz]}
          castShadow
        >
          <boxGeometry args={[0.42, totalStructureHeight, 0.42]} />
          <meshStandardMaterial color={palette.borderStrong} roughness={0.75} />
        </mesh>
      ))}

      {/* Vertical Stair & Elevator Core */}
      <mesh
        position={[-slabW * 0.43, totalStructureHeight * 0.5, 0]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[1.6, totalStructureHeight, slabD * 0.62]} />
        <meshStandardMaterial
          color={palette.bgSubtle}
          roughness={0.8}
          transparent
          opacity={0.78}
        />
      </mesh>

      {/* Translucent Rear Glazed Cutaway Wall */}
      <mesh position={[0, totalStructureHeight * 0.5, -slabD * 0.48]}>
        <boxGeometry args={[slabW - 0.6, totalStructureHeight - 0.6, 0.14]} />
        <meshStandardMaterial
          color={palette.powerbankReady}
          map={textures.glassCurtainFacadeTex}
          transparent
          opacity={0.28}
          roughness={0.25}
        />
      </mesh>

      {floorNumbers.map((floorNum) => {
        const isSelectedFloor = floorNum === selectedFloorNumber;
        const roomsOnFloor = buildingRooms.filter((room) => room.floorNumber === floorNum);
        const countersOnFloor = buildingCounters.filter(
          (counter) => counter.floorNumber === floorNum,
        );

        const cutawayOffset =
          selectedFloorNumber !== null && floorNum > selectedFloorNumber ? FLOOR_CUTAWAY_GAP : 0;
        const floorY = (floorNum - 1) * FLOOR_SPACING_Y + cutawayOffset + 0.35;

        const handleFloorClick = (event: ThreeEvent<MouseEvent>): void => {
          event.stopPropagation();
          onSelectFloor(floorNum);
        };

        return (
          <group key={floorNum} position={[0, floorY, 0]}>
            {/* Terrazzo Floor Slab */}
            <mesh onClick={handleFloorClick} castShadow receiveShadow>
              <boxGeometry args={[slabW, 0.28, slabD]} />
              <meshStandardMaterial
                color={isSelectedFloor ? palette.brandSubtle : palette.bgSurface}
                map={textures.terrazzoFloorTex}
                roughness={0.74}
              />
            </mesh>

            {/* Floor Perimeter Edge Beam */}
            <mesh position={[0, 0.16, 0]}>
              <boxGeometry args={[slabW + 0.2, 0.08, slabD + 0.2]} />
              <meshStandardMaterial
                color={isSelectedFloor ? palette.brandPrimary : palette.borderControl}
                roughness={0.48}
              />
            </mesh>

            {/* Floor Label Tag */}
            <CutawaySignPlate
              title={`T${floorNum}`}
              subtitle={null}
              position={[slabW * 0.5 + 0.2, 0.42, slabD * 0.38]}
              bgColor={isSelectedFloor ? palette.brandPrimary : palette.bgSurface}
              fgColor={isSelectedFloor ? palette.textInverse : palette.textPrimary}
              borderColor={isSelectedFloor ? palette.brandPrimary : palette.borderControl}
              width={1.15}
              height={0.55}
            />

            {/* 100W Power Bank Lending Counters (L-shaped desk + charging cabinet + sign) */}
            {countersOnFloor.map((counter, idx) => {
              const offsetX = -slabW * 0.22 + idx * 4.2;
              const hasStock = counter.availableBatteries > 0;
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
                  position={[offsetX, 0.2, slabD * 0.22]}
                  onClick={handleCounterClick}
                >
                  {/* Counter base */}
                  <mesh position={[0, 0.45, 0]} castShadow>
                    <boxGeometry args={[2.8, 0.9, 1.3]} />
                    <meshStandardMaterial
                      color={hasStock ? palette.powerbankReady : palette.maintenance}
                      roughness={0.42}
                    />
                  </mesh>
                  {/* Wood counter top */}
                  <mesh position={[0, 0.94, 0]}>
                    <boxGeometry args={[2.96, 0.09, 1.46]} />
                    <meshStandardMaterial
                      color={palette.bgSurface}
                      map={textures.woodDeskTex}
                      roughness={0.55}
                    />
                  </mesh>
                  {/* 100W Charging dock cabinet behind counter */}
                  <mesh position={[1.15, 0.65, -0.95]} castShadow>
                    <boxGeometry args={[0.95, 1.3, 0.65]} />
                    <meshStandardMaterial color={palette.borderStrong} roughness={0.5} />
                  </mesh>
                  <CutawaySignPlate
                    title={counter.code}
                    subtitle={`${counter.availableBatteries}/${counter.totalBatteries}`}
                    position={[0, 1.48, 0.2]}
                    bgColor={palette.bgSurface}
                    fgColor={palette.textPrimary}
                    borderColor={hasStock ? palette.powerbankReady : palette.maintenance}
                    width={2.1}
                    height={0.68}
                  />
                </group>
              );
            })}

            {/* Surveyed Classrooms & Study Halls on Floor */}
            {roomsOnFloor.map((room, idx) => {
              const count = Math.max(1, roomsOnFloor.length);
              const span = slabW - 4.8;
              const step = count === 1 ? 0 : span / (count - 1);
              const roomX = (count === 1 ? 0.6 : -span * 0.5 + idx * step + 0.6);
              const roomW = Math.min(3.4, Math.max(2.1, span / count - 0.5));
              const hasFreePorts = (room.freePorts ?? 0) > 0;
              const statusColor = hasFreePorts ? palette.outletAvailable : palette.outletInUse;

              const handleRoomClick = (event: ThreeEvent<MouseEvent>): void => {
                event.stopPropagation();
                onSelectRoom(room.code);
              };

              return (
                <group
                  key={room.code}
                  position={[roomX, 0.2, -slabD * 0.14]}
                  onClick={handleRoomClick}
                >
                  {/* Translucent classroom bay enclosure */}
                  <mesh position={[0, 0.62, 0]} castShadow>
                    <boxGeometry args={[roomW, 1.15, slabD * 0.44]} />
                    <meshStandardMaterial
                      color={statusColor}
                      transparent
                      opacity={0.38}
                      roughness={0.36}
                    />
                  </mesh>
                  {/* Mini interior study desks */}
                  <mesh position={[-roomW * 0.22, 0.26, 0]}>
                    <boxGeometry args={[roomW * 0.34, 0.28, slabD * 0.28]} />
                    <meshStandardMaterial color={palette.bgSurface} map={textures.woodDeskTex} roughness={0.6} />
                  </mesh>
                  <mesh position={[roomW * 0.22, 0.26, 0]}>
                    <boxGeometry args={[roomW * 0.34, 0.28, slabD * 0.28]} />
                    <meshStandardMaterial color={palette.bgSurface} map={textures.woodDeskTex} roughness={0.6} />
                  </mesh>
                  {/* Status door lintel */}
                  <mesh position={[0, 1.24, 0]}>
                    <boxGeometry args={[roomW * 0.92, 0.14, slabD * 0.4]} />
                    <meshStandardMaterial color={statusColor} roughness={0.5} />
                  </mesh>
                  <CutawaySignPlate
                    title={room.code}
                    subtitle={`${room.freePorts ?? 0}/${room.totalPorts ?? 0}`}
                    position={[0, 1.66, slabD * 0.24]}
                    bgColor={palette.bgSurface}
                    fgColor={palette.textPrimary}
                    borderColor={statusColor}
                    width={Math.max(1.9, roomW * 0.85)}
                    height={0.64}
                  />
                </group>
              );
            })}
          </group>
        );
      })}
    </group>
    </BuildingInvalidateContext.Provider>
  );
}
