import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { SpatialThemePalette } from './campusTheme';
import type { CampusBuildingItem } from './contracts';
import {
  HUST_GATES,
  HUST_LANDMARKS,
  HUST_STREETS,
  type CampusGate,
  type CampusLandmark,
  type CampusStreet,
} from './hustCampusLayout';
import {
  createCampusSignTexture,
  createSpatialTextureBundle,
} from './spatialTextures';

export interface CampusScene3DProps {
  readonly buildings: readonly CampusBuildingItem[];
  readonly selectedBuildingCode: string | null;
  readonly onSelectBuilding: (buildingCode: string) => void;
  readonly palette: SpatialThemePalette;
  readonly reducedMotion: boolean;
  readonly onInvalidate?: () => void;
}

const CampusInvalidateContext = createContext<(() => void) | undefined>(undefined);

const PLAZA_TOP_Y = 0.015;
const BUILDING_BASE_Y = 0.05;
const STREET_SURFACE_Y = 0.006;
const LANE_MARKING_Y = 0.01;

const TREE_COORDS: readonly (readonly [number, number, number])[] = [
  // Dai Co Viet northern avenue
  [-44, -50, 1.05], [-34, -50, 1.15], [-24, -50, 1.0], [-4, -50, 1.1], [6, -50, 1.0], [24, -50, 1.15], [46, -50, 1.05],
  // Giai Phong western avenue & Parabol approach
  [-49, -44, 1.1], [-49, -24, 1.15], [-49, -12, 1.0], [-49, 2, 1.1], [-49, 14, 1.05], [-49, 32, 1.1], [-49, 46, 1.0],
  // Tran Dai Nghia eastern edge
  [50, -44, 1.05], [50, -24, 1.0], [50, 14, 1.1], [50, 32, 1.05], [50, 48, 1.1],
  // Around Ho Tien pond & central walkways
  [-22, -16, 1.15], [-22, -4, 1.05], [-18, 4, 1.1], [2, -16, 1.05], [4, -4, 1.0], [-4, -22, 0.95], [-26, -24, 1.05],
  // Between D-cluster lecture halls & TQB axis
  [-22, 16, 1.1], [-22, 28, 1.0], [10, 20, 1.1], [28, 18, 1.05], [28, 30, 1.15], [14, 32, 1.0],
  // Around Bach Khoa Stadium & Le Thanh Nghi
  [-44, 50, 1.05], [-28, 51, 1.1], [12, 51, 1.05], [24, 51, 1.1],
];

const STREET_DISPLAY_NAMES: Record<CampusStreet['nameKey'], string> = {
  daiCoViet: 'Đại Cồ Việt',
  giaiPhong: 'Giải Phóng',
  tranDaiNghia: 'Trần Đại Nghĩa',
  taQuangBuu: 'Tạ Quang Bửu',
  leThanhNghi: 'Lê Thanh Nghị',
};

function computeStreetTransform(street: CampusStreet): {
  readonly x: number;
  readonly z: number;
  readonly length: number;
  readonly angleY: number;
} {
  const [[x1, z1], [x2, z2]] = street.points;
  const dx = x2 - x1;
  const dz = z2 - z1;
  const length = Math.hypot(dx, dz);
  const angleY = -Math.atan2(dz, dx);
  return {
    x: (x1 + x2) * 0.5,
    z: (z1 + z2) * 0.5,
    length,
    angleY,
  };
}

function rgbColor(r: number, g: number, b: number): THREE.Color {
  return new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
}

function StreetSignPlate({
  text,
  position,
  rotationY,
  palette,
}: {
  readonly text: string;
  readonly position: readonly [number, number, number];
  readonly rotationY: number;
  readonly palette: SpatialThemePalette;
}) {
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const invalidate = useContext(CampusInvalidateContext);
  const bgStyle = palette.bgSurface.getStyle();
  const fgStyle = palette.textPrimary.getStyle();
  const borderStyle = palette.borderControl.getStyle();

  useEffect(() => {
    const mat = matRef.current;
    if (!mat) {
      return undefined;
    }
    const tex = createCampusSignTexture(text, null, bgStyle, fgStyle, borderStyle);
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
  }, [bgStyle, borderStyle, fgStyle, invalidate, text]);

  return (
    <mesh position={position} rotation={[-Math.PI / 2, 0, rotationY]}>
      <planeGeometry args={[7.5, 2.2]} />
      <meshBasicMaterial ref={matRef} transparent opacity={0.94} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  );
}

function BuildingBadgePlate({
  title,
  subtitle,
  position,
  bgColor,
  fgColor,
  borderColor,
}: {
  readonly title: string;
  readonly subtitle: string | null;
  readonly position: readonly [number, number, number];
  readonly bgColor: THREE.Color;
  readonly fgColor: THREE.Color;
  readonly borderColor: THREE.Color;
}) {
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const invalidate = useContext(CampusInvalidateContext);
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
    <mesh position={position} rotation={[-0.36, 0, 0]}>
      <planeGeometry args={[subtitle ? 5.6 : 4.2, subtitle ? 2.1 : 1.5]} />
      <meshBasicMaterial ref={matRef} transparent opacity={0.97} side={THREE.DoubleSide} />
    </mesh>
  );
}

function StreetNetwork({
  asphaltTex,
  palette,
}: {
  readonly asphaltTex: THREE.CanvasTexture | null;
  readonly palette: SpatialThemePalette;
}) {
  const dashMeshRef = useRef<THREE.InstancedMesh>(null);
  const invalidate = useContext(CampusInvalidateContext);
  const curbColor = useMemo(
    () => (palette.isDark ? rgbColor(72, 86, 108) : rgbColor(186, 189, 194)),
    [palette.isDark],
  );
  const roadColor = useMemo(
    () => (palette.isDark ? rgbColor(42, 52, 68) : rgbColor(106, 114, 126)),
    [palette.isDark],
  );

  const dashGeo = useMemo(() => new THREE.PlaneGeometry(2.6, 0.18), []);
  const dashMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: palette.isDark ? rgbColor(168, 178, 196) : rgbColor(238, 240, 244),
      }),
    [palette.isDark],
  );

  useEffect(() => {
    return () => {
      dashGeo.dispose();
      dashMat.dispose();
    };
  }, [dashGeo, dashMat]);

  const dashTransforms = useMemo(() => {
    const list: Array<{ x: number; z: number; angleY: number }> = [];
    for (const street of HUST_STREETS) {
      const { x, z, length, angleY } = computeStreetTransform(street);
      const dashCount = Math.max(6, Math.floor(length / 8));
      const span = length - 8;
      const cosA = Math.cos(angleY);
      const sinA = Math.sin(angleY);
      for (let idx = 0; idx < dashCount; idx += 1) {
        const ratio = dashCount === 1 ? 0.5 : idx / (dashCount - 1);
        const offset = -span * 0.5 + ratio * span;
        list.push({
          x: x + offset * cosA,
          z: z - offset * sinA,
          angleY,
        });
      }
    }
    return list;
  }, []);

  useEffect(() => {
    const mesh = dashMeshRef.current;
    if (!mesh || typeof mesh.setMatrixAt !== 'function') {
      return;
    }
    const dummy = new THREE.Object3D();
    dashTransforms.forEach((item, index) => {
      dummy.position.set(item.x, LANE_MARKING_Y, item.z);
      dummy.rotation.set(-Math.PI / 2, 0, item.angleY);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    invalidate?.();
  }, [dashTransforms, invalidate]);

  return (
    <group>
      {HUST_STREETS.map((street) => {
        const { x, z, length, angleY } = computeStreetTransform(street);
        const isVertical = Math.abs(angleY) > 0.5;
        return (
          <group key={street.id}>
            <group position={[x, 0, z]} rotation={[0, angleY, 0]}>
              <mesh position={[0, STREET_SURFACE_Y, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
                <planeGeometry args={[length, street.width]} />
                <meshStandardMaterial
                  color={roadColor}
                  map={asphaltTex}
                  roughness={0.92}
                  polygonOffset
                  polygonOffsetFactor={1}
                  polygonOffsetUnits={1}
                />
              </mesh>
              <mesh position={[0, STREET_SURFACE_Y + 0.03, street.width * 0.5 + 0.14]} receiveShadow>
                <boxGeometry args={[length, 0.08, 0.28]} />
                <meshStandardMaterial color={curbColor} roughness={0.85} />
              </mesh>
              <mesh position={[0, STREET_SURFACE_Y + 0.03, -street.width * 0.5 - 0.14]} receiveShadow>
                <boxGeometry args={[length, 0.08, 0.28]} />
                <meshStandardMaterial color={curbColor} roughness={0.85} />
              </mesh>
            </group>
            <StreetSignPlate
              text={STREET_DISPLAY_NAMES[street.nameKey]}
              position={[
                isVertical ? x + (x < 0 ? -4.2 : 4.2) : x,
                0.04,
                isVertical ? z : z + (z < 0 ? -4.0 : 4.0),
              ]}
              rotationY={isVertical ? Math.PI / 2 : 0}
              palette={palette}
            />
          </group>
        );
      })}

      {/* All lane markings rendered in a single InstancedMesh draw call */}
      <instancedMesh
        ref={dashMeshRef}
        args={[dashGeo, dashMat, dashTransforms.length]}
      />
    </group>
  );
}

function CampusTreesInstanced({
  palette,
}: {
  readonly palette: SpatialThemePalette;
}) {
  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const canopyRef = useRef<THREE.InstancedMesh>(null);
  const invalidate = useContext(CampusInvalidateContext);

  const trunkGeo = useMemo(() => new THREE.CylinderGeometry(0.18, 0.26, 1.6, 7), []);
  const canopyGeo = useMemo(() => new THREE.DodecahedronGeometry(1.15, 1), []);
  const trunkMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: palette.isDark ? rgbColor(74, 58, 44) : rgbColor(112, 84, 58),
        roughness: 0.9,
      }),
    [palette.isDark],
  );
  const canopyMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: palette.isDark ? rgbColor(36, 92, 62) : rgbColor(68, 134, 80),
        roughness: 0.85,
      }),
    [palette.isDark],
  );

  useEffect(() => {
    return () => {
      trunkGeo.dispose();
      canopyGeo.dispose();
      trunkMat.dispose();
      canopyMat.dispose();
    };
  }, [canopyGeo, canopyMat, trunkGeo, trunkMat]);

  useEffect(() => {
    const trunkMesh = trunkRef.current;
    const canopyMesh = canopyRef.current;
    if (
      !trunkMesh ||
      !canopyMesh ||
      typeof trunkMesh.setMatrixAt !== 'function' ||
      typeof canopyMesh.setMatrixAt !== 'function'
    ) {
      return;
    }
    const dummy = new THREE.Object3D();
    TREE_COORDS.forEach(([tx, tz, scale], idx) => {
      dummy.position.set(tx, 0.8 * scale, tz);
      dummy.scale.set(scale, scale, scale);
      dummy.rotation.set(0, idx * 0.6, 0);
      dummy.updateMatrix();
      trunkMesh.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tx, 2.2 * scale, tz);
      dummy.scale.set(scale * 1.05, scale * 0.95, scale * 1.05);
      dummy.updateMatrix();
      canopyMesh.setMatrixAt(idx, dummy.matrix);
    });
    trunkMesh.instanceMatrix.needsUpdate = true;
    canopyMesh.instanceMatrix.needsUpdate = true;
    invalidate?.();
  }, [invalidate]);

  return (
    <group>
      <instancedMesh
        ref={trunkRef}
        args={[trunkGeo, trunkMat, TREE_COORDS.length]}
        castShadow
      />
      <instancedMesh
        ref={canopyRef}
        args={[canopyGeo, canopyMat, TREE_COORDS.length]}
        castShadow
      />
    </group>
  );
}

function ParabolGateMesh({
  gate,
  palette,
}: {
  readonly gate: CampusGate;
  readonly palette: SpatialThemePalette;
}) {
  const tubeMeshRef = useRef<THREE.Mesh>(null);
  const invalidate = useContext(CampusInvalidateContext);

  useEffect(() => {
    const mesh = tubeMeshRef.current;
    if (!mesh) {
      return undefined;
    }
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-4.4, 0, 0),
      new THREE.Vector3(0, 11.2, 0),
      new THREE.Vector3(4.4, 0, 0),
    );
    const geom = new THREE.TubeGeometry(curve, 36, 0.48, 12, false);
    const prevGeom = mesh.geometry;
    mesh.geometry = geom;
    if (prevGeom && typeof prevGeom.dispose === 'function') {
      prevGeom.dispose();
    }
    invalidate?.();
    return () => {
      geom.dispose();
    };
  }, [invalidate]);

  return (
    <group position={[gate.position[0], 0, gate.position[1]]} rotation={[0, gate.rotationY, 0]}>
      <mesh position={[0, 0.12, 0]} receiveShadow>
        <boxGeometry args={[11.2, 0.24, 3.6]} />
        <meshStandardMaterial color={palette.bgSubtle} roughness={0.85} />
      </mesh>
      <mesh ref={tubeMeshRef} castShadow>
        <meshStandardMaterial color={palette.brandPrimary} roughness={0.38} metalness={0.2} />
      </mesh>
      <mesh position={[-4.4, 0.45, 0]} castShadow>
        <boxGeometry args={[1.2, 0.9, 1.4]} />
        <meshStandardMaterial color={palette.borderStrong} roughness={0.72} />
      </mesh>
      <mesh position={[4.4, 0.45, 0]} castShadow>
        <boxGeometry args={[1.2, 0.9, 1.4]} />
        <meshStandardMaterial color={palette.borderStrong} roughness={0.72} />
      </mesh>
    </group>
  );
}

function StandardGateMesh({
  gate,
  palette,
}: {
  readonly gate: CampusGate;
  readonly palette: SpatialThemePalette;
}) {
  return (
    <group position={[gate.position[0], 0, gate.position[1]]} rotation={[0, gate.rotationY, 0]}>
      <mesh position={[-3.3, 1.9, 0]} castShadow>
        <boxGeometry args={[0.75, 3.8, 0.75]} />
        <meshStandardMaterial color={palette.borderStrong} roughness={0.7} />
      </mesh>
      <mesh position={[3.3, 1.9, 0]} castShadow>
        <boxGeometry args={[0.75, 3.8, 0.75]} />
        <meshStandardMaterial color={palette.borderStrong} roughness={0.7} />
      </mesh>
      <mesh position={[0, 3.8, 0]} castShadow>
        <boxGeometry args={[7.6, 0.7, 1.1]} />
        <meshStandardMaterial color={palette.brandPrimary} roughness={0.48} />
      </mesh>
      <mesh position={[4.5, 1.2, 0.8]}>
        <boxGeometry args={[1.6, 2.4, 1.6]} />
        <meshStandardMaterial color={palette.bgSurface} roughness={0.75} />
      </mesh>
    </group>
  );
}

function LandmarkMesh({
  landmark,
  palette,
  plazaStoneTex,
  reducedMotion,
}: {
  readonly landmark: CampusLandmark;
  readonly palette: SpatialThemePalette;
  readonly plazaStoneTex: THREE.CanvasTexture | null;
  readonly reducedMotion: boolean;
}) {
  const waterMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const [x, z] = landmark.position;
  const [w, d] = landmark.footprint;

  useFrame((state) => {
    if (reducedMotion || landmark.type !== 'WATER' || !waterMatRef.current) {
      return;
    }
    const pulse = 0.14 + Math.sin(state.clock.elapsedTime * 1.3) * 0.04;
    waterMatRef.current.emissiveIntensity = pulse;
  });

  if (landmark.type === 'PLAZA') {
    return (
      <group position={[x, PLAZA_TOP_Y, z]}>
        <mesh receiveShadow>
          <boxGeometry args={[w, 0.02, d]} />
          <meshStandardMaterial
            color={palette.isDark ? rgbColor(44, 56, 74) : rgbColor(226, 224, 216)}
            map={plazaStoneTex}
            roughness={0.92}
            polygonOffset
            polygonOffsetFactor={2}
            polygonOffsetUnits={2}
          />
        </mesh>
        <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[2.2, 2.75, 32]} />
          <meshBasicMaterial color={palette.brandPrimary} />
        </mesh>
        <mesh position={[0, 0.3, 0]}>
          <cylinderGeometry args={[1.4, 1.5, 0.55, 24]} />
          <meshStandardMaterial color={palette.outletAvailable} roughness={0.85} />
        </mesh>
      </group>
    );
  }

  if (landmark.type === 'WATER') {
    return (
      <group position={[x, 0.012, z]}>
        <mesh receiveShadow>
          <boxGeometry args={[w + 1.8, 0.022, d + 1.8]} />
          <meshStandardMaterial color={palette.borderControl} map={plazaStoneTex} roughness={0.88} />
        </mesh>
        <mesh position={[0, 0.018, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[w, d]} />
          <meshStandardMaterial
            ref={waterMatRef}
            color={palette.isDark ? rgbColor(24, 96, 134) : rgbColor(46, 146, 188)}
            emissive={palette.powerbankReady}
            emissiveIntensity={0.14}
            roughness={0.16}
            metalness={0.28}
          />
        </mesh>
      </group>
    );
  }

  return (
    <group position={[x, 0.014, z]}>
      {/* Brick-red athletic running track */}
      <mesh receiveShadow>
        <boxGeometry args={[w, 0.024, d]} />
        <meshStandardMaterial
          color={palette.isDark ? rgbColor(118, 52, 40) : rgbColor(178, 82, 62)}
          roughness={0.88}
        />
      </mesh>
      {/* Green football turf */}
      <mesh position={[0, 0.022, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[w - 4.4, d - 4.4]} />
        <meshStandardMaterial
          color={palette.isDark ? rgbColor(26, 78, 46) : rgbColor(52, 132, 74)}
          roughness={0.86}
        />
      </mesh>
      {/* White pitch markings */}
      <mesh position={[0, 0.026, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[2.3, 2.65, 28]} />
        <meshBasicMaterial color={palette.bgSurface} />
      </mesh>
      <mesh position={[0, 0.026, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.25, d - 4.8]} />
        <meshBasicMaterial color={palette.bgSurface} />
      </mesh>
      {/* 3-tier north grandstand */}
      <mesh position={[0, 0.45, -d * 0.5 + 1.0]} castShadow>
        <boxGeometry args={[w - 3.6, 0.9, 1.8]} />
        <meshStandardMaterial color={palette.bgSubtle} roughness={0.78} />
      </mesh>
      <mesh position={[0, 1.05, -d * 0.5 + 0.65]} castShadow>
        <boxGeometry args={[w - 4.0, 0.5, 1.1]} />
        <meshStandardMaterial color={palette.brandPrimary} roughness={0.6} />
      </mesh>
    </group>
  );
}

function ActiveBuildingBeacon({
  height,
  palette,
  reducedMotion,
}: {
  readonly height: number;
  readonly palette: SpatialThemePalette;
  readonly reducedMotion: boolean;
}) {
  const beaconRef = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const baseY = BUILDING_BASE_Y + height + 1.5;

  useFrame((state) => {
    if (reducedMotion) {
      return;
    }
    const elapsed = state.clock.elapsedTime;
    if (beaconRef.current) {
      beaconRef.current.position.y = baseY + Math.sin(elapsed * 2.4) * 0.28;
      beaconRef.current.rotation.y = elapsed * 0.9;
    }
    if (ringRef.current) {
      const scale = 1 + Math.sin(elapsed * 2.4) * 0.14;
      ringRef.current.scale.set(scale, scale, 1);
    }
  });

  return (
    <group>
      <mesh ref={beaconRef} position={[0, baseY, 0]}>
        <octahedronGeometry args={[0.72, 0]} />
        <meshStandardMaterial
          color={palette.outletAvailable}
          emissive={palette.outletAvailable}
          emissiveIntensity={0.45}
          roughness={0.28}
        />
      </mesh>
      <mesh ref={ringRef} position={[0, BUILDING_BASE_Y + height + 0.24, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.1, 1.48, 24]} />
        <meshBasicMaterial color={palette.outletAvailable} />
      </mesh>
    </group>
  );
}

function EShapedTowerBody({
  w,
  d,
  h,
  color,
  edgeColor,
  glassTex,
}: {
  readonly w: number;
  readonly d: number;
  readonly h: number;
  readonly color: THREE.Color;
  readonly edgeColor: THREE.Color;
  readonly glassTex: THREE.CanvasTexture | null;
}) {
  const towerMeshRef = useRef<THREE.Mesh>(null);
  const invalidate = useContext(CampusInvalidateContext);

  useEffect(() => {
    const mesh = towerMeshRef.current;
    if (!mesh) {
      return undefined;
    }
    const halfW = w * 0.5;
    const halfD = d * 0.5;
    const spineW = w * 0.34;
    const armD = d * 0.24;

    const shape = new THREE.Shape();
    shape.moveTo(-halfW, -halfD);
    shape.lineTo(halfW, -halfD);
    shape.lineTo(halfW, halfD);
    shape.lineTo(-halfW, halfD);
    shape.lineTo(-halfW, halfD - armD);
    shape.lineTo(halfW - spineW, halfD - armD);
    shape.lineTo(halfW - spineW, armD * 0.5);
    shape.lineTo(-halfW * 0.85, armD * 0.5);
    shape.lineTo(-halfW * 0.85, -armD * 0.5);
    shape.lineTo(halfW - spineW, -armD * 0.5);
    shape.lineTo(halfW - spineW, -halfD + armD);
    shape.lineTo(-halfW, -halfD + armD);
    shape.closePath();

    const extruded = new THREE.ExtrudeGeometry(shape, {
      depth: h,
      bevelEnabled: false,
      steps: 1,
    });
    extruded.rotateX(-Math.PI / 2);

    const prevGeometry = mesh.geometry;
    mesh.geometry = extruded;
    if (prevGeometry && typeof prevGeometry.dispose === 'function') {
      prevGeometry.dispose();
    }
    invalidate?.();

    return () => {
      extruded.dispose();
    };
  }, [d, h, invalidate, w]);

  return (
    <group>
      <mesh ref={towerMeshRef} position={[0, BUILDING_BASE_Y, 0]} castShadow receiveShadow>
        <meshStandardMaterial
          color={color}
          map={glassTex}
          roughness={0.42}
          metalness={0.22}
        />
      </mesh>
      <mesh position={[w * 0.16, BUILDING_BASE_Y + h + 0.34, 0]}>
        <boxGeometry args={[w * 0.35, 0.56, d * 0.84]} />
        <meshStandardMaterial color={edgeColor} roughness={0.5} />
      </mesh>
    </group>
  );
}

function BuildingMesh({
  building,
  isSelected,
  palette,
  brickTex,
  glassTex,
  reducedMotion,
  onSelectBuilding,
}: {
  readonly building: CampusBuildingItem;
  readonly isSelected: boolean;
  readonly palette: SpatialThemePalette;
  readonly brickTex: THREE.CanvasTexture | null;
  readonly glassTex: THREE.CanvasTexture | null;
  readonly reducedMotion: boolean;
  readonly onSelectBuilding: (buildingCode: string) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const w = Math.max(4, building.footprintW);
  const d = Math.max(4, building.footprintD);
  const h = Math.max(2, building.height);

  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined') {
        document.body.style.cursor = 'auto';
      }
    };
  }, []);

  const creamWall = useMemo(() => {
    if (isSelected) {
      return palette.brandPrimary;
    }
    if (hovered) {
      return building.powerLinkEnabled ? palette.brandSubtle : palette.bgSurface;
    }
    return palette.isDark ? rgbColor(72, 86, 108) : rgbColor(242, 234, 216);
  }, [building.powerLinkEnabled, hovered, isSelected, palette]);

  const glassWall = useMemo(() => {
    if (isSelected) {
      return palette.brandPrimary;
    }
    if (hovered) {
      return palette.powerbankReady;
    }
    return palette.isDark ? rgbColor(46, 84, 122) : rgbColor(102, 152, 192);
  }, [hovered, isSelected, palette]);

  const roofTrimColor = useMemo(() => {
    if (isSelected) {
      return palette.focusRing;
    }
    if (building.powerLinkEnabled) {
      return palette.brandPrimary;
    }
    return palette.isDark ? rgbColor(112, 128, 152) : rgbColor(138, 48, 56);
  }, [building.powerLinkEnabled, isSelected, palette]);

  const handleClick = (event: ThreeEvent<MouseEvent>): void => {
    event.stopPropagation();
    onSelectBuilding(building.code);
  };

  const handlePointerOver = (event: ThreeEvent<PointerEvent>): void => {
    event.stopPropagation();
    setHovered(true);
    if (typeof document !== 'undefined') {
      document.body.style.cursor = 'pointer';
    }
  };

  const handlePointerOut = (): void => {
    setHovered(false);
    if (typeof document !== 'undefined') {
      document.body.style.cursor = 'auto';
    }
  };

  const renderSilhouette = () => {
    switch (building.silhouetteType) {
      case 'E_SHAPED_TOWER':
        return (
          <EShapedTowerBody
            w={w}
            d={d}
            h={h}
            color={glassWall}
            edgeColor={roofTrimColor}
            glassTex={glassTex}
          />
        );

      case 'LIBRARY_PODIUM_TOWER': {
        const podiumH = h * 0.44;
        const towerH = h * 0.56;
        return (
          <group>
            {/* 5-story broad stone podium */}
            <mesh position={[0, BUILDING_BASE_Y + podiumH * 0.5, 0]} castShadow receiveShadow>
              <boxGeometry args={[w, podiumH, d]} />
              <meshStandardMaterial color={creamWall} map={brickTex} roughness={0.68} />
            </mesh>
            {/* Entrance colonnade steps */}
            <mesh position={[0, BUILDING_BASE_Y + 0.55, d * 0.5 + 0.6]} castShadow>
              <boxGeometry args={[w * 0.46, 1.1, 1.2]} />
              <meshStandardMaterial color={palette.bgSurface} roughness={0.6} />
            </mesh>
            {/* 10-story blue glass reading tower */}
            <mesh position={[0, BUILDING_BASE_Y + podiumH + towerH * 0.5, -d * 0.06]} castShadow>
              <boxGeometry args={[w * 0.56, towerH, d * 0.58]} />
              <meshStandardMaterial
                color={glassWall}
                map={glassTex}
                roughness={0.28}
                metalness={0.3}
              />
            </mesh>
            {/* Technical crown */}
            <mesh position={[0, BUILDING_BASE_Y + h + 0.18, -d * 0.06]}>
              <boxGeometry args={[w * 0.6, 0.36, d * 0.62]} />
              <meshStandardMaterial color={roofTrimColor} roughness={0.45} />
            </mesh>
          </group>
        );
      }

      case 'PODIUM_TOWER': {
        const podiumH = h * 0.34;
        const towerH = h * 0.66;
        return (
          <group>
            <mesh position={[0, BUILDING_BASE_Y + podiumH * 0.5, 0]} castShadow receiveShadow>
              <boxGeometry args={[w, podiumH, d]} />
              <meshStandardMaterial color={creamWall} map={brickTex} roughness={0.72} />
            </mesh>
            <mesh position={[w * 0.1, BUILDING_BASE_Y + podiumH + towerH * 0.5, 0]} castShadow>
              <boxGeometry args={[w * 0.6, towerH, d * 0.64]} />
              <meshStandardMaterial
                color={glassWall}
                map={glassTex}
                roughness={0.35}
                metalness={0.22}
              />
            </mesh>
          </group>
        );
      }

      case 'MODERN_HIGHRISE': {
        const mainH = h * 0.86;
        const crownH = h * 0.14;
        return (
          <group>
            <mesh position={[0, BUILDING_BASE_Y + mainH * 0.5, 0]} castShadow receiveShadow>
              <boxGeometry args={[w, mainH, d]} />
              <meshStandardMaterial
                color={glassWall}
                map={glassTex}
                roughness={0.42}
                metalness={0.18}
              />
            </mesh>
            {[0.25, 0.5, 0.75].map((ratio) => (
              <mesh key={`d8-band-${ratio}`} position={[0, BUILDING_BASE_Y + mainH * ratio, 0]}>
                <boxGeometry args={[w + 0.32, 0.18, d + 0.32]} />
                <meshStandardMaterial color={palette.borderControl} roughness={0.65} />
              </mesh>
            ))}
            <mesh position={[0, BUILDING_BASE_Y + mainH + crownH * 0.5, 0]}>
              <boxGeometry args={[w * 0.72, crownH, d * 0.72]} />
              <meshStandardMaterial color={roofTrimColor} roughness={0.5} />
            </mesh>
          </group>
        );
      }

      case 'C1_WINGED_HALL':
        return (
          <group>
            {/* Foundation plinth kept strictly at y >= 0.05 above c1-plaza (y = 0.015). */}
            <mesh position={[0, BUILDING_BASE_Y + 0.14, 0]} receiveShadow>
              <boxGeometry args={[w + 1.4, 0.28, d + 1.2]} />
              <meshStandardMaterial color={palette.borderControl} roughness={0.85} />
            </mesh>
            <mesh position={[0, BUILDING_BASE_Y + 0.28 + (h - 0.28) * 0.5, 0]} castShadow receiveShadow>
              <boxGeometry args={[w * 0.52, h - 0.28, d]} />
              <meshStandardMaterial color={creamWall} map={brickTex} roughness={0.7} />
            </mesh>
            <mesh position={[-w * 0.36, BUILDING_BASE_Y + 0.28 + h * 0.36, 0.3]} castShadow>
              <boxGeometry args={[w * 0.28, h * 0.72, d * 0.72]} />
              <meshStandardMaterial color={creamWall} map={brickTex} roughness={0.72} />
            </mesh>
            <mesh position={[w * 0.36, BUILDING_BASE_Y + 0.28 + h * 0.36, 0.3]} castShadow>
              <boxGeometry args={[w * 0.28, h * 0.72, d * 0.72]} />
              <meshStandardMaterial color={creamWall} map={brickTex} roughness={0.72} />
            </mesh>
            {/* Front portico canopy + crimson roof trim */}
            <mesh position={[0, BUILDING_BASE_Y + h * 0.34, d * 0.55]} castShadow>
              <boxGeometry args={[w * 0.24, 0.28, 1.4]} />
              <meshStandardMaterial color={roofTrimColor} roughness={0.55} />
            </mesh>
            <mesh position={[0, BUILDING_BASE_Y + h + 0.08, 0]}>
              <boxGeometry args={[w * 0.54, 0.22, d + 0.5]} />
              <meshStandardMaterial color={roofTrimColor} roughness={0.52} />
            </mesh>
          </group>
        );

      case 'AUDITORIUM_BLOCK':
        return (
          <group>
            <mesh position={[0, BUILDING_BASE_Y + h * 0.45, 0]} castShadow receiveShadow>
              <boxGeometry args={[w, h * 0.9, d]} />
              <meshStandardMaterial color={creamWall} map={brickTex} roughness={0.74} />
            </mesh>
            <mesh position={[0, BUILDING_BASE_Y + h * 0.96, 0]} rotation={[0.08, 0, 0]} castShadow>
              <boxGeometry args={[w + 0.6, 0.44, d + 0.6]} />
              <meshStandardMaterial color={roofTrimColor} roughness={0.62} />
            </mesh>
          </group>
        );

      case 'CONNECTOR_BRIDGE':
        return (
          <group>
            <mesh position={[0, BUILDING_BASE_Y + h * 0.62, 0]} castShadow receiveShadow>
              <boxGeometry args={[w * 0.82, h * 0.76, d]} />
              <meshStandardMaterial color={creamWall} map={brickTex} roughness={0.72} />
            </mesh>
            <mesh position={[-w * 0.24, BUILDING_BASE_Y + h * 0.12, 0]}>
              <boxGeometry args={[0.7, h * 0.24, d * 0.8]} />
              <meshStandardMaterial color={palette.borderControl} roughness={0.78} />
            </mesh>
            <mesh position={[w * 0.24, BUILDING_BASE_Y + h * 0.12, 0]}>
              <boxGeometry args={[0.7, h * 0.24, d * 0.8]} />
              <meshStandardMaterial color={palette.borderControl} roughness={0.78} />
            </mesh>
          </group>
        );

      default:
        return (
          <group>
            <mesh position={[0, BUILDING_BASE_Y + h * 0.5, 0]} castShadow receiveShadow>
              <boxGeometry args={[w, h, d]} />
              <meshStandardMaterial color={creamWall} map={brickTex} roughness={0.65} />
            </mesh>
            {/* Entrance canopy */}
            <mesh position={[0, BUILDING_BASE_Y + 0.75, d * 0.5 + 0.45]} castShadow>
              <boxGeometry args={[w * 0.34, 0.2, 0.9]} />
              <meshStandardMaterial color={roofTrimColor} roughness={0.55} />
            </mesh>
            {/* Architectural roof overhang */}
            <mesh position={[0, BUILDING_BASE_Y + h + 0.14, 0]}>
              <boxGeometry args={[w + 0.45, 0.28, d + 0.45]} />
              <meshStandardMaterial color={roofTrimColor} roughness={0.48} />
            </mesh>
          </group>
        );
    }
  };

  return (
    <group
      position={[building.mapX, 0, building.mapZ]}
      onClick={handleClick}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
    >
      {renderSilhouette()}

      {isSelected && (
        <mesh position={[0, BUILDING_BASE_Y + 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[Math.max(w, d) * 0.58, Math.max(w, d) * 0.65, 32]} />
          <meshBasicMaterial color={palette.focusRing} />
        </mesh>
      )}

      {building.powerLinkEnabled && (
        <>
          <ActiveBuildingBeacon height={h} palette={palette} reducedMotion={reducedMotion} />
          <BuildingBadgePlate
            title={building.code}
            subtitle={`${building.availablePortsCount}p`}
            position={[0, BUILDING_BASE_Y + h + 3.4, 0]}
            bgColor={palette.bgSurface}
            fgColor={palette.textPrimary}
            borderColor={palette.brandPrimary}
          />
        </>
      )}
    </group>
  );
}

export function CampusScene3D({
  buildings,
  selectedBuildingCode,
  onSelectBuilding,
  palette,
  reducedMotion,
  onInvalidate,
}: CampusScene3DProps) {
  const textures = useMemo(
    () => createSpatialTextureBundle(palette.isDark),
    [palette.isDark],
  );

  useEffect(() => {
    return () => {
      textures.dispose();
    };
  }, [textures]);

  useEffect(() => {
    if (reducedMotion || !onInvalidate || typeof window === 'undefined') {
      return undefined;
    }
    // Drive Ho Tien pond & active building beacons at ~24fps on demand without continuous 60fps idle rendering.
    const timer = window.setInterval(() => {
      onInvalidate();
    }, 42);
    return () => {
      window.clearInterval(timer);
    };
  }, [onInvalidate, reducedMotion]);

  const lawnColor = useMemo(
    () => (palette.isDark ? rgbColor(24, 42, 33) : rgbColor(204, 222, 192)),
    [palette.isDark],
  );
  const courtyardColor = useMemo(
    () => (palette.isDark ? rgbColor(32, 42, 58) : rgbColor(228, 226, 218)),
    [palette.isDark],
  );

  return (
    <CampusInvalidateContext.Provider value={onInvalidate}>
      <group>
      {/* Realistic HUST Campus Lawn Ground (No gridHelper) */}
      <mesh position={[0, 0, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[148, 148]} />
        <meshStandardMaterial color={lawnColor} map={textures.grassTex} roughness={0.96} />
      </mesh>

      {/* Central Stone Courtyard Paving (North-Central & D-Zone) */}
      <mesh position={[0, 0.004, -4]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[98, 92]} />
        <meshStandardMaterial
          color={courtyardColor}
          map={textures.plazaStoneTex}
          roughness={0.93}
          polygonOffset
          polygonOffsetFactor={2}
          polygonOffsetUnits={2}
        />
      </mesh>

      {/* 5 HUST Street Axes + Curbs + Instanced Lane Markings */}
      <StreetNetwork asphaltTex={textures.asphaltTex} palette={palette} />

      {/* Campus Trees (2 InstancedMesh draw calls) */}
      <CampusTreesInstanced palette={palette} />

      {/* 3 Campus Landmarks */}
      {HUST_LANDMARKS.map((landmark) => (
        <LandmarkMesh
          key={landmark.id}
          landmark={landmark}
          palette={palette}
          plazaStoneTex={textures.plazaStoneTex}
          reducedMotion={reducedMotion}
        />
      ))}

      {/* 3 Campus Gates */}
      {HUST_GATES.map((gate) =>
        gate.landmarkType === 'PARABOL_ARCH' ? (
          <ParabolGateMesh key={gate.id} gate={gate} palette={palette} />
        ) : (
          <StandardGateMesh key={gate.id} gate={gate} palette={palette} />
        ),
      )}

      {/* 14 Authentic HUST Buildings */}
      {buildings.map((building) => (
        <BuildingMesh
          key={building.code}
          building={building}
          isSelected={building.code === selectedBuildingCode}
          palette={palette}
          brickTex={textures.brickCreamFacadeTex}
          glassTex={textures.glassCurtainFacadeTex}
          reducedMotion={reducedMotion}
          onSelectBuilding={onSelectBuilding}
        />
      ))}
    </group>
    </CampusInvalidateContext.Provider>
  );
}
