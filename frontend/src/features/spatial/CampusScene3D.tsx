import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  getBuildingArchitecturalPalette,
  readCampusEnvironmentPalette,
  rgbColor,
  type CampusEnvironmentPalette,
  type SpatialThemePalette,
} from './campusTheme';
import type { CampusBuildingItem, CampusBuildingPart, CampusPolygon } from './contracts';
import {
  HUST_CAMPUS_BENCHES,
  HUST_CAMPUS_LAMPS,
  HUST_CAMPUS_SHRUBS,
  HUST_CAMPUS_TREES,
  HUST_CAMPUS_ZONES,
  HUST_GATES,
  HUST_LANDMARKS,
  HUST_PARKING_ZONES,
  HUST_SPORTS_COURTS,
  HUST_STREETS,
  HUST_TQB_PLAZA_CENTER,
  HUST_TQB_PLAZA_POLYGON,
  HUST_URBAN_CONTEXT_BLOCKS,
  type CampusGate,
  type CampusLandmark,
  type CampusStreet,
} from './hustCampusLayout';
import { computeCampusFogRange } from './spatialCamera';
import {
  createNightWindowEmissiveTexture,
  createSpatialTextureBundle,
  createStreetBannerTexture,
} from './spatialTextures';

export interface CampusScene3DProps {
  readonly buildings: readonly CampusBuildingItem[];
  readonly selectedBuildingCode: string | null;
  readonly onSelectBuilding: (buildingCode: string) => void;
  readonly palette: SpatialThemePalette;
  readonly reducedMotion: boolean;
  readonly framingScale?: number;
  readonly onInvalidate?: () => void;
}

const CampusInvalidateContext = createContext<(() => void) | undefined>(undefined);

const URBAN_GROUND_Y = -0.05;
const LAWN_SURFACE_Y = 0.0;
const SIDEWALK_SURFACE_Y = 0.014;
const STREET_SURFACE_Y = 0.022;
const PLAZA_TOP_Y = 0.028;
const CROSSWALK_SURFACE_Y = 0.038;
const LANE_MARKING_Y = 0.039;
const CURB_SURFACE_Y = 0.044;
const BUILDING_BASE_Y = 0.05;
const SKY_DOME_RADIUS = 850;
const ROAD_EXTENSION_LEN = 62;

const STREET_DISPLAY_NAMES: Record<CampusStreet['nameKey'], string> = {
  daiCoViet: 'Đại Cồ Việt',
  giaiPhong: 'Giải Phóng',
  tranDaiNghia: 'Trần Đại Nghĩa',
  taQuangBuu: 'Tạ Quang Bửu',
  leThanhNghi: 'Lê Thanh Nghị',
};

const STREET_SIGN_ANCHORS: Record<
  CampusStreet['nameKey'],
  { readonly pos: readonly [number, number, number]; readonly rotY: number }
> = {
  daiCoViet: { pos: [-17.5, 0.22, -55.4], rotY: 0.09 },
  giaiPhong: { pos: [-59.2, 0.22, 22.0], rotY: Math.PI / 2 },
  tranDaiNghia: { pos: [15.8, 0.22, -12.0], rotY: Math.PI / 2 },
  taQuangBuu: { pos: [45.0, 0.22, -7.5], rotY: Math.PI / 2 },
  leThanhNghi: { pos: [-22.0, 0.22, 56.8], rotY: 0 },
};

const CROSSWALK_ANCHORS: readonly {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly rotY: number;
}[] = [
  // Cong Parabol / Giai Phong crossing
  { x: -58.9, z: -6.8, width: 4.4, rotY: Math.PI / 2 },
  // Cong So 1 / Dai Co Viet crossing
  { x: -30.5, z: -54.0, width: 4.2, rotY: 0 },
  // Cong Tran Dai Nghia crossing
  { x: 12.6, z: -6.5, width: 3.0, rotY: Math.PI / 2 },
  // Tran Dai Nghia x Le Thanh Nghi junction
  { x: 1.5, z: 52.2, width: 3.8, rotY: 0 },
  // Ta Quang Buu x Le Thanh Nghi junction
  { x: 53.4, z: 25.7, width: 3.6, rotY: 0.72 },
];

function makeShapeFromXZ(polygon: CampusPolygon): THREE.Shape {
  const shape = new THREE.Shape();
  if (polygon.length === 0) {
    return shape;
  }
  const [firstX, firstZ] = polygon[0]!;
  // Rotating X(-90 deg) maps shape (x, y) -> world (x, -y), so use (dx, -dz).
  shape.moveTo(firstX, -firstZ);
  for (let i = 1; i < polygon.length; i += 1) {
    const [px, pz] = polygon[i]!;
    shape.lineTo(px, -pz);
  }
  shape.closePath();
  return shape;
}

function makeFlatShapeGeometry(polygon: CampusPolygon, uvScale = 0.2): THREE.BufferGeometry {
  const shape = makeShapeFromXZ(polygon);
  const geom = new THREE.ShapeGeometry(shape, 1);
  geom.rotateX(-Math.PI / 2);
  const nonIndexed = geom.index ? geom.toNonIndexed() : geom;
  if (nonIndexed !== geom) {
    geom.dispose();
  }
  const pos = nonIndexed.getAttribute('position') as THREE.BufferAttribute;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i += 1) {
    uvs[i * 2] = pos.getX(i) * uvScale;
    uvs[i * 2 + 1] = pos.getZ(i) * uvScale;
  }
  nonIndexed.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

function ensureNonIndexedColoredGeometry(
  rawGeom: THREE.BufferGeometry,
  brightness = 1,
): THREE.BufferGeometry {
  const geom = rawGeom.index ? rawGeom.toNonIndexed() : rawGeom;
  if (geom !== rawGeom) {
    rawGeom.dispose();
  }
  const pos = geom.getAttribute('position') as THREE.BufferAttribute;
  if (!geom.getAttribute('normal')) {
    geom.computeVertexNormals();
  }
  if (!geom.getAttribute('uv')) {
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i += 1) {
      uvs[i * 2] = pos.getX(i) * 0.25;
      uvs[i * 2 + 1] = pos.getZ(i) * 0.25;
    }
    geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }
  if (!geom.getAttribute('color')) {
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i += 1) {
      colors[i * 3] = brightness;
      colors[i * 3 + 1] = brightness;
      colors[i * 3 + 2] = brightness;
    }
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  return geom;
}

function mergeNormalizedGeometries(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geoms.length === 0) {
    return null;
  }
  const normalized = geoms.map((g) => ensureNonIndexedColoredGeometry(g));
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) {
    g.dispose();
  }
  return merged;
}

function tintGeometryWithColor(
  rawGeom: THREE.BufferGeometry,
  color: THREE.Color,
): THREE.BufferGeometry {
  const geom = ensureNonIndexedColoredGeometry(rawGeom, 1);
  const colorAttr = geom.getAttribute('color') as THREE.BufferAttribute;
  for (let i = 0; i < colorAttr.count; i += 1) {
    colorAttr.setXYZ(
      i,
      colorAttr.getX(i) * color.r,
      colorAttr.getY(i) * color.g,
      colorAttr.getZ(i) * color.b,
    );
  }
  colorAttr.needsUpdate = true;
  return geom;
}

function isSimpleConvexPolygon(polygon: CampusPolygon): boolean {
  const n = polygon.length;
  if (n < 3 || n > 6) {
    return false;
  }
  let sign = 0;
  for (let i = 0; i < n; i += 1) {
    const [ax, az] = polygon[i]!;
    const [bx, bz] = polygon[(i + 1) % n]!;
    const [cx, cz] = polygon[(i + 2) % n]!;
    const abx = bx - ax;
    const abz = bz - az;
    if (Math.hypot(abx, abz) < 0.45) {
      return false;
    }
    const cross = abx * (cz - bz) - abz * (cx - bx);
    if (Math.abs(cross) > 1e-5) {
      const nextSign = cross > 0 ? 1 : -1;
      if (sign === 0) {
        sign = nextSign;
      } else if (sign !== nextSign) {
        return false;
      }
    }
  }
  return sign !== 0;
}

function createExtrudedPartGeometry(
  polygon: CampusPolygon,
  yStart: number,
  yEnd: number,
  floors: number,
  isDark: boolean,
  allowBevel = false,
): THREE.BufferGeometry {
  const height = Math.max(0.15, yEnd - yStart);
  const useBevel = allowBevel && height >= 0.25 && isSimpleConvexPolygon(polygon);
  const bevelThickness = useBevel ? 0.04 : 0;
  const bevelSize = useBevel ? 0.03 : 0;
  const extrudeDepth = useBevel ? Math.max(0.12, height - bevelThickness * 2) : height;
  const shape = makeShapeFromXZ(polygon);
  const extruded = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: useBevel,
    bevelThickness,
    bevelSize,
    bevelSegments: 1,
    steps: 1,
  });
  extruded.rotateX(-Math.PI / 2);
  const baseShiftY = yStart + bevelThickness;
  if (baseShiftY !== 0) {
    extruded.translate(0, baseShiftY, 0);
  }

  const geom = extruded.index ? extruded.toNonIndexed() : extruded;
  if (geom !== extruded) {
    extruded.dispose();
  }
  geom.computeVertexNormals();

  const pos = geom.getAttribute('position') as THREE.BufferAttribute;
  const norm = geom.getAttribute('normal') as THREE.BufferAttribute;
  const uvs = new Float32Array(pos.count * 2);
  const colors = new Float32Array(pos.count * 3);

  const baseAo = isDark ? 0.72 : 0.68;
  const eaveAo = isDark ? 0.91 : 0.89;
  const topRoofAo = isDark ? 0.98 : 1.0;

  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = norm.getX(i);
    const ny = norm.getY(i);
    const nz = norm.getZ(i);

    if (Math.abs(ny) > 0.7) {
      uvs[i * 2] = x * 0.25;
      uvs[i * 2 + 1] = z * 0.25;
      const capAo = ny > 0 ? topRoofAo : 0.62;
      colors[i * 3] = capAo;
      colors[i * 3 + 1] = capAo;
      colors[i * 3 + 2] = capAo;
    } else {
      const horiz = Math.abs(nz) >= Math.abs(nx) ? x : z;
      const localT = Math.min(1, Math.max(0, (y - yStart) / height));
      uvs[i * 2] = horiz * 0.28;
      uvs[i * 2 + 1] = localT * (Math.max(1, floors) / 4);
      const ao =
        localT > 0.93 ? eaveAo : baseAo + (1 - baseAo) * Math.pow(localT, 0.46);
      colors[i * 3] = ao;
      colors[i * 3 + 1] = ao;
      colors[i * 3 + 2] = ao;
    }
  }

  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geom;
}

function makePolygonOutlineGeometry(
  polygon: CampusPolygon,
  width: number,
  innerOverlap = 0.08,
): THREE.BufferGeometry | null {
  const n = polygon.length;
  if (n < 3) {
    return null;
  }

  let signedArea = 0;
  for (let i = 0; i < n; i += 1) {
    const [x1, z1] = polygon[i]!;
    const [x2, z2] = polygon[(i + 1) % n]!;
    signedArea += x1 * z2 - x2 * z1;
  }
  const windingSign = signedArea >= 0 ? 1 : -1;

  const edgeNormals: Array<readonly [number, number]> = [];
  for (let i = 0; i < n; i += 1) {
    const [x1, z1] = polygon[i]!;
    const [x2, z2] = polygon[(i + 1) % n]!;
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 1e-5) {
      edgeNormals.push([0, 0]);
    } else {
      edgeNormals.push([(windingSign * dz) / len, (-windingSign * dx) / len]);
    }
  }

  const outerPts: Array<readonly [number, number]> = [];
  const innerPts: Array<readonly [number, number]> = [];
  for (let i = 0; i < n; i += 1) {
    const [px, pz] = polygon[i]!;
    const [nx1, nz1] = edgeNormals[(i - 1 + n) % n]!;
    const [nx2, nz2] = edgeNormals[i]!;
    let mx = nx1 + nx2;
    let mz = nz1 + nz2;
    const mLen = Math.hypot(mx, mz);
    if (mLen < 1e-4) {
      mx = nx2;
      mz = nz2;
    } else {
      mx /= mLen;
      mz /= mLen;
    }
    const dot = mx * nx2 + mz * nz2;
    const miterScale = Math.min(1.85, 1 / Math.max(0.38, dot));
    outerPts.push([px + mx * width * miterScale, pz + mz * width * miterScale]);
    innerPts.push([px - mx * innerOverlap * miterScale, pz - mz * innerOverlap * miterScale]);
  }

  const positions = new Float32Array(n * 6 * 3);
  let ptr = 0;
  const pushVertex = (vx: number, vz: number): void => {
    positions[ptr] = vx;
    positions[ptr + 1] = 0;
    positions[ptr + 2] = vz;
    ptr += 3;
  };

  for (let i = 0; i < n; i += 1) {
    const next = (i + 1) % n;
    const [ix0, iz0] = innerPts[i]!;
    const [ox0, oz0] = outerPts[i]!;
    const [ox1, oz1] = outerPts[next]!;
    const [ix1, iz1] = innerPts[next]!;

    pushVertex(ix0, iz0);
    pushVertex(ix1, iz1);
    pushVertex(ox1, oz1);

    pushVertex(ix0, iz0);
    pushVertex(ox1, oz1);
    pushVertex(ox0, oz0);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.computeVertexNormals();
  return geom;
}

function makeExtrudedPolygonRingGeometry(
  polygon: CampusPolygon,
  outerOffset: number,
  innerInset: number,
  yStart: number,
  yEnd: number,
): THREE.BufferGeometry | null {
  const n = polygon.length;
  if (n < 3) {
    return null;
  }

  let signedArea = 0;
  for (let i = 0; i < n; i += 1) {
    const [x1, z1] = polygon[i]!;
    const [x2, z2] = polygon[(i + 1) % n]!;
    signedArea += x1 * z2 - x2 * z1;
  }
  const ordered = signedArea >= 0 ? polygon : [...polygon].reverse();

  const edgeNormals: Array<readonly [number, number]> = [];
  for (let i = 0; i < n; i += 1) {
    const [x1, z1] = ordered[i]!;
    const [x2, z2] = ordered[(i + 1) % n]!;
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 1e-5) {
      edgeNormals.push([0, 0]);
    } else {
      edgeNormals.push([dz / len, -dx / len]);
    }
  }

  const outerPts: Array<readonly [number, number]> = [];
  const innerPts: Array<readonly [number, number]> = [];
  for (let i = 0; i < n; i += 1) {
    const [px, pz] = ordered[i]!;
    const [nx1, nz1] = edgeNormals[(i - 1 + n) % n]!;
    const [nx2, nz2] = edgeNormals[i]!;
    let mx = nx1 + nx2;
    let mz = nz1 + nz2;
    const mLen = Math.hypot(mx, mz);
    if (mLen < 1e-4) {
      mx = nx2;
      mz = nz2;
    } else {
      mx /= mLen;
      mz /= mLen;
    }
    const dot = mx * nx2 + mz * nz2;
    const miterScale = Math.min(1.85, 1 / Math.max(0.38, dot));
    outerPts.push([px + mx * outerOffset * miterScale, pz + mz * outerOffset * miterScale]);
    innerPts.push([px - mx * innerInset * miterScale, pz - mz * innerInset * miterScale]);
  }

  const positions = new Float32Array(n * 24 * 3);
  const uvs = new Float32Array(n * 24 * 2);
  let pPtr = 0;
  let uvPtr = 0;
  const pushTri = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
  ): void => {
    positions[pPtr] = ax;
    positions[pPtr + 1] = ay;
    positions[pPtr + 2] = az;
    positions[pPtr + 3] = bx;
    positions[pPtr + 4] = by;
    positions[pPtr + 5] = bz;
    positions[pPtr + 6] = cx;
    positions[pPtr + 7] = cy;
    positions[pPtr + 8] = cz;
    pPtr += 9;
    uvs[uvPtr] = ax * 0.2;
    uvs[uvPtr + 1] = az * 0.2;
    uvs[uvPtr + 2] = bx * 0.2;
    uvs[uvPtr + 3] = bz * 0.2;
    uvs[uvPtr + 4] = cx * 0.2;
    uvs[uvPtr + 5] = cz * 0.2;
    uvPtr += 6;
  };

  for (let i = 0; i < n; i += 1) {
    const next = (i + 1) % n;
    const [ix0, iz0] = innerPts[i]!;
    const [ox0, oz0] = outerPts[i]!;
    const [ox1, oz1] = outerPts[next]!;
    const [ix1, iz1] = innerPts[next]!;

    pushTri(ix0, yEnd, iz0, ix1, yEnd, iz1, ox1, yEnd, oz1);
    pushTri(ix0, yEnd, iz0, ox1, yEnd, oz1, ox0, yEnd, oz0);
    pushTri(ix0, yStart, iz0, ox1, yStart, oz1, ix1, yStart, iz1);
    pushTri(ix0, yStart, iz0, ox0, yStart, oz0, ox1, yStart, oz1);
    pushTri(ox0, yStart, oz0, ox1, yEnd, oz1, ox1, yStart, oz1);
    pushTri(ox0, yStart, oz0, ox0, yEnd, oz0, ox1, yEnd, oz1);
    pushTri(ix0, yStart, iz0, ix1, yStart, iz1, ix1, yEnd, iz1);
    pushTri(ix0, yStart, iz0, ix1, yEnd, iz1, ix0, yEnd, iz0);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.computeVertexNormals();
  return geom;
}

function makeSegmentQuad(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  width: number,
  y: number,
  extraHeight = 0,
): THREE.BufferGeometry {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const angleY = -Math.atan2(dz, dx);
  const geom =
    extraHeight > 0
      ? new THREE.BoxGeometry(len + width * 0.25, extraHeight, width)
      : new THREE.PlaneGeometry(len + width * 0.28, width);
  if (extraHeight <= 0) {
    geom.rotateX(-Math.PI / 2);
  }
  geom.rotateY(angleY);
  geom.translate((x1 + x2) * 0.5, y, (z1 + z2) * 0.5);
  return geom;
}

function buildExtendedStreetPoints(street: CampusStreet): readonly (readonly [number, number])[] {
  if (street.side === 'EAST' || street.points.length < 2) {
    return street.points;
  }
  const pts = street.points.map(([x, z]) => [x, z] as const);
  const [x0, z0] = pts[0]!;
  const [x1, z1] = pts[1]!;
  const startLen = Math.hypot(x1 - x0, z1 - z0) || 1;
  const startExt: readonly [number, number] = [
    x0 - ((x1 - x0) / startLen) * ROAD_EXTENSION_LEN,
    z0 - ((z1 - z0) / startLen) * ROAD_EXTENSION_LEN,
  ];

  const last = pts.length - 1;
  const [xp, zp] = pts[last - 1]!;
  const [xn, zn] = pts[last]!;
  const endLen = Math.hypot(xn - xp, zn - zp) || 1;
  const endExt: readonly [number, number] = [
    xn + ((xn - xp) / endLen) * ROAD_EXTENSION_LEN,
    zn + ((zn - zp) / endLen) * ROAD_EXTENSION_LEN,
  ];

  return [startExt, ...pts.slice(1, last), endExt];
}

function SkyHorizonDome({ envPalette }: { readonly envPalette: CampusEnvironmentPalette }) {
  const skyGeo = useMemo(() => {
    const geom = new THREE.SphereGeometry(SKY_DOME_RADIUS, 24, 14);
    const pos = geom.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i += 1) {
      const y = pos.getY(i);
      const t = Math.min(1, Math.max(0, y / (SKY_DOME_RADIUS * 0.72)));
      tmp.copy(envPalette.skyHorizon).lerp(envPalette.skyZenith, Math.pow(t, 0.72));
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geom;
  }, [envPalette.skyHorizon, envPalette.skyZenith]);

  useEffect(() => {
    return () => {
      skyGeo.dispose();
    };
  }, [skyGeo]);

  return (
    <mesh geometry={skyGeo}>
      <meshBasicMaterial vertexColors side={THREE.BackSide} depthWrite={false} fog={false} />
    </mesh>
  );
}

function UrbanContextBlocksMesh({
  envPalette,
}: {
  readonly envPalette: CampusEnvironmentPalette;
}) {
  const mergedGeo = useMemo(() => {
    const parts: THREE.BufferGeometry[] = [];
    for (const block of HUST_URBAN_CONTEXT_BLOCKS) {
      const box = new THREE.BoxGeometry(block.width, block.height, block.depth);
      box.translate(0, block.height * 0.5, 0);
      box.rotateY(block.rotationY);
      box.translate(block.x, 0, block.z);
      const baseColor =
        block.tone === 0 ? envPalette.urbanBlockLight : envPalette.urbanBlockMid;
      const colored = tintGeometryWithColor(box, baseColor);
      const normAttr = colored.getAttribute('normal') as THREE.BufferAttribute;
      const colorAttr = colored.getAttribute('color') as THREE.BufferAttribute;
      for (let i = 0; i < colorAttr.count; i += 1) {
        if (normAttr.getY(i) > 0.7) {
          colorAttr.setXYZ(
            i,
            Math.min(1, colorAttr.getX(i) * 1.07),
            Math.min(1, colorAttr.getY(i) * 1.07),
            Math.min(1, colorAttr.getZ(i) * 1.07),
          );
        }
      }
      colorAttr.needsUpdate = true;
      parts.push(colored);

      const cap = new THREE.BoxGeometry(block.width * 0.86, 0.14, block.depth * 0.86);
      cap.translate(0, block.height + 0.07, 0);
      cap.rotateY(block.rotationY);
      cap.translate(block.x, 0, block.z);
      const capColor = baseColor.clone().multiplyScalar(0.84);
      parts.push(tintGeometryWithColor(cap, capColor));
    }
    return mergeNormalizedGeometries(parts);
  }, [envPalette.urbanBlockLight, envPalette.urbanBlockMid]);

  useEffect(() => {
    return () => {
      mergedGeo?.dispose();
    };
  }, [mergedGeo]);

  if (!mergedGeo) {
    return null;
  }

  return (
    <mesh geometry={mergedGeo} castShadow={false}>
      <meshStandardMaterial color={rgbColor(255, 255, 255)} roughness={0.9} vertexColors />
    </mesh>
  );
}

function CampusGroundZonesMesh({
  grassTex,
  plazaStoneTex,
  courtSurfaceTex,
  envPalette,
}: {
  readonly grassTex: THREE.CanvasTexture | null;
  readonly plazaStoneTex: THREE.CanvasTexture | null;
  readonly courtSurfaceTex: THREE.CanvasTexture | null;
  readonly envPalette: CampusEnvironmentPalette;
}) {
  const { lawnsGeo, plazasGeo, parkingGeo, courtsGeo } = useMemo(() => {
    const lawnParts: THREE.BufferGeometry[] = [];
    const plazaParts: THREE.BufferGeometry[] = [];
    const parkingParts: THREE.BufferGeometry[] = [];
    const courtParts: THREE.BufferGeometry[] = [];

    for (const zone of HUST_CAMPUS_ZONES) {
      if (zone.kind === 'lawn') {
        const geom = makeFlatShapeGeometry(zone.polygon, 0.14);
        geom.translate(0, LAWN_SURFACE_Y, 0);
        const toneColor =
          zone.tone === 'light'
            ? envPalette.grassLight
            : zone.tone === 'dark'
              ? envPalette.grassDark
              : envPalette.grassMid;
        lawnParts.push(tintGeometryWithColor(geom, toneColor));
      } else {
        const geom = makeFlatShapeGeometry(zone.polygon, 0.2);
        const yOffset =
          zone.kind === 'walkway'
            ? PLAZA_TOP_Y
            : zone.kind === 'courtyard'
              ? PLAZA_TOP_Y + 0.002
              : PLAZA_TOP_Y + 0.003;
        geom.translate(0, yOffset, 0);
        const toneColor =
          zone.kind === 'walkway'
            ? envPalette.walkwayStone
            : zone.kind === 'courtyard'
              ? envPalette.plazaBorder
              : envPalette.plazaStone;
        plazaParts.push(tintGeometryWithColor(geom, toneColor));
      }
    }

    const tqbPlaza = makeFlatShapeGeometry(HUST_TQB_PLAZA_POLYGON, 0.2);
    tqbPlaza.translate(HUST_TQB_PLAZA_CENTER[0], PLAZA_TOP_Y + 0.004, HUST_TQB_PLAZA_CENTER[1]);
    plazaParts.push(tintGeometryWithColor(tqbPlaza, envPalette.plazaStone));

    for (const parking of HUST_PARKING_ZONES) {
      const apron = new THREE.PlaneGeometry(parking.width, parking.depth);
      apron.rotateX(-Math.PI / 2);
      apron.rotateY(parking.rotationY);
      apron.translate(parking.x, PLAZA_TOP_Y + 0.002, parking.z);
      parkingParts.push(tintGeometryWithColor(apron, envPalette.parkingApron));

      const isWide = parking.width >= parking.depth;
      const span = isWide ? parking.width : parking.depth;
      const bayLen = (isWide ? parking.depth : parking.width) * 0.58;
      for (let i = 1; i < parking.stallCount; i += 1) {
        const offset = -span * 0.5 + (span * i) / parking.stallCount;
        const stripe = isWide
          ? new THREE.PlaneGeometry(0.11, bayLen)
          : new THREE.PlaneGeometry(bayLen, 0.11);
        stripe.rotateX(-Math.PI / 2);
        stripe.translate(
          isWide ? offset : -(parking.width - bayLen) * 0.45,
          PLAZA_TOP_Y + 0.007,
          isWide ? -(parking.depth - bayLen) * 0.45 : offset,
        );
        stripe.rotateY(parking.rotationY);
        stripe.translate(parking.x, 0, parking.z);
        parkingParts.push(tintGeometryWithColor(stripe, envPalette.parkingStripe));
      }
    }

    for (const court of HUST_SPORTS_COURTS) {
      const slab = new THREE.PlaneGeometry(court.width, court.depth);
      slab.rotateX(-Math.PI / 2);
      slab.rotateY(court.rotationY);
      slab.translate(court.x, PLAZA_TOP_Y + 0.003, court.z);
      courtParts.push(tintGeometryWithColor(slab, envPalette.sportsCourt));

      const hw = court.width * 0.46;
      const hd = court.depth * 0.44;
      const lineQuads = [
        makeSegmentQuad(-hw, -hd, hw, -hd, 0.1, PLAZA_TOP_Y + 0.008),
        makeSegmentQuad(-hw, hd, hw, hd, 0.1, PLAZA_TOP_Y + 0.008),
        makeSegmentQuad(-hw, -hd, -hw, hd, 0.1, PLAZA_TOP_Y + 0.008),
        makeSegmentQuad(hw, -hd, hw, hd, 0.1, PLAZA_TOP_Y + 0.008),
        makeSegmentQuad(0, -hd, 0, hd, 0.1, PLAZA_TOP_Y + 0.008),
      ];
      for (const line of lineQuads) {
        line.rotateY(court.rotationY);
        line.translate(court.x, 0, court.z);
        courtParts.push(tintGeometryWithColor(line, envPalette.sportsLine));
      }
    }

    return {
      lawnsGeo: mergeNormalizedGeometries(lawnParts),
      plazasGeo: mergeNormalizedGeometries(plazaParts),
      parkingGeo: mergeNormalizedGeometries(parkingParts),
      courtsGeo: mergeNormalizedGeometries(courtParts),
    };
  }, [envPalette]);

  useEffect(() => {
    return () => {
      lawnsGeo?.dispose();
      plazasGeo?.dispose();
      parkingGeo?.dispose();
      courtsGeo?.dispose();
    };
  }, [courtsGeo, lawnsGeo, parkingGeo, plazasGeo]);

  return (
    <group>
      {lawnsGeo && (
        <mesh geometry={lawnsGeo} receiveShadow>
          <meshStandardMaterial
            color={rgbColor(255, 255, 255)}
            map={grassTex}
            roughness={0.94}
            vertexColors
          />
        </mesh>
      )}
      {plazasGeo && (
        <mesh geometry={plazasGeo} receiveShadow>
          <meshStandardMaterial
            color={rgbColor(255, 255, 255)}
            map={plazaStoneTex}
            roughness={0.88}
            vertexColors
          />
        </mesh>
      )}
      {parkingGeo && (
        <mesh geometry={parkingGeo} receiveShadow>
          <meshStandardMaterial
            color={rgbColor(255, 255, 255)}
            roughness={0.9}
            vertexColors
          />
        </mesh>
      )}
      {courtsGeo && (
        <mesh geometry={courtsGeo} receiveShadow>
          <meshStandardMaterial
            color={rgbColor(255, 255, 255)}
            map={courtSurfaceTex}
            roughness={0.84}
            vertexColors
          />
        </mesh>
      )}
    </group>
  );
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
    const tex = createStreetBannerTexture(text, bgStyle, fgStyle, borderStyle);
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
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh rotation={[-Math.PI / 2 + 0.1, 0, 0]}>
        <planeGeometry args={[15.2, 3.6]} />
        <meshBasicMaterial
          ref={matRef}
          transparent
          opacity={0.96}
          polygonOffset
          polygonOffsetFactor={-3}
        />
      </mesh>
    </group>
  );
}

function StreetNetwork({
  asphaltTex,
  palette,
  envPalette,
}: {
  readonly asphaltTex: THREE.CanvasTexture | null;
  readonly palette: SpatialThemePalette;
  readonly envPalette: CampusEnvironmentPalette;
}) {
  const dashMeshRef = useRef<THREE.InstancedMesh>(null);
  const invalidate = useContext(CampusInvalidateContext);

  const { asphaltGeo, sidewalkKerbGeo, crosswalkGeo, dashTransforms, signMarkers } = useMemo(() => {
    const asphaltParts: THREE.BufferGeometry[] = [];
    const sidewalkKerbParts: THREE.BufferGeometry[] = [];
    const crosswalkParts: THREE.BufferGeometry[] = [];
    const dashes: Array<{ x: number; z: number; angleY: number }> = [];
    const signs: Array<{
      readonly id: string;
      readonly text: string;
      readonly pos: readonly [number, number, number];
      readonly rotY: number;
    }> = [];

    for (const street of HUST_STREETS) {
      const pts = buildExtendedStreetPoints(street);
      for (let i = 0; i < pts.length - 1; i += 1) {
        const [x1, z1] = pts[i]!;
        const [x2, z2] = pts[i + 1]!;
        const dx = x2 - x1;
        const dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        if (len < 0.2) {
          continue;
        }
        const angleY = -Math.atan2(dz, dx);
        const nx = -dz / len;
        const nz = dx / len;

        sidewalkKerbParts.push(
          tintGeometryWithColor(
            makeSegmentQuad(x1, z1, x2, z2, street.width + 2.4, SIDEWALK_SURFACE_Y),
            envPalette.sidewalk,
          ),
        );
        asphaltParts.push(makeSegmentQuad(x1, z1, x2, z2, street.width, STREET_SURFACE_Y));

        const kerbOffset = street.width * 0.5 + 0.22;
        sidewalkKerbParts.push(
          tintGeometryWithColor(
            makeSegmentQuad(
              x1 + nx * kerbOffset,
              z1 + nz * kerbOffset,
              x2 + nx * kerbOffset,
              z2 + nz * kerbOffset,
              0.42,
              CURB_SURFACE_Y,
              0.055,
            ),
            envPalette.kerb,
          ),
        );
        sidewalkKerbParts.push(
          tintGeometryWithColor(
            makeSegmentQuad(
              x1 - nx * kerbOffset,
              z1 - nz * kerbOffset,
              x2 - nx * kerbOffset,
              z2 - nz * kerbOffset,
              0.42,
              CURB_SURFACE_Y,
              0.055,
            ),
            envPalette.kerb,
          ),
        );

        const dashCount = Math.max(2, Math.floor(len / 6.5));
        for (let d = 0; d < dashCount; d += 1) {
          const ratio = (d + 0.5) / dashCount;
          dashes.push({
            x: x1 + dx * ratio,
            z: z1 + dz * ratio,
            angleY,
          });
        }
      }

      const anchor = STREET_SIGN_ANCHORS[street.nameKey];
      signs.push({
        id: street.id,
        text: STREET_DISPLAY_NAMES[street.nameKey],
        pos: anchor.pos,
        rotY: anchor.rotY,
      });
    }

    for (const cw of CROSSWALK_ANCHORS) {
      const stripeCount = 5;
      const spacing = cw.width / (stripeCount + 0.5);
      for (let s = 0; s < stripeCount; s += 1) {
        const offset = -cw.width * 0.4 + s * spacing;
        const stripe = new THREE.PlaneGeometry(1.7, 0.34);
        stripe.rotateX(-Math.PI / 2);
        stripe.translate(0, CROSSWALK_SURFACE_Y, offset);
        stripe.rotateY(cw.rotY);
        stripe.translate(cw.x, 0, cw.z);
        crosswalkParts.push(stripe);
      }
    }

    return {
      asphaltGeo: mergeNormalizedGeometries(asphaltParts),
      sidewalkKerbGeo: mergeNormalizedGeometries(sidewalkKerbParts),
      crosswalkGeo: mergeNormalizedGeometries(crosswalkParts),
      dashTransforms: dashes,
      signMarkers: signs,
    };
  }, [envPalette.kerb, envPalette.sidewalk]);

  const dashGeo = useMemo(() => new THREE.PlaneGeometry(2.3, 0.16), []);
  const dashMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: envPalette.laneMarking,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    [envPalette.laneMarking],
  );

  useEffect(() => {
    return () => {
      asphaltGeo?.dispose();
      sidewalkKerbGeo?.dispose();
      crosswalkGeo?.dispose();
      dashGeo.dispose();
      dashMat.dispose();
    };
  }, [asphaltGeo, crosswalkGeo, dashGeo, dashMat, sidewalkKerbGeo]);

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
  }, [dashGeo, dashMat, dashTransforms, invalidate]);

  return (
    <group>
      {sidewalkKerbGeo && (
        <mesh geometry={sidewalkKerbGeo} receiveShadow>
          <meshStandardMaterial color={rgbColor(255, 255, 255)} roughness={0.88} vertexColors />
        </mesh>
      )}
      {asphaltGeo && (
        <mesh geometry={asphaltGeo} receiveShadow>
          <meshStandardMaterial
            color={envPalette.asphalt}
            map={asphaltTex}
            roughness={0.9}
          />
        </mesh>
      )}
      {crosswalkGeo && (
        <mesh geometry={crosswalkGeo} receiveShadow>
          <meshStandardMaterial
            color={envPalette.crosswalk}
            roughness={0.72}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}
      {signMarkers.map((sign) => (
        <StreetSignPlate
          key={sign.id}
          text={sign.text}
          position={sign.pos}
          rotationY={sign.rotY}
          palette={palette}
        />
      ))}
      <instancedMesh
        ref={dashMeshRef}
        args={[undefined, undefined, dashTransforms.length]}
        geometry={dashGeo}
        material={dashMat}
      />
    </group>
  );
}

function CampusTreesAndFurnitureInstanced({
  envPalette,
  isDark,
}: {
  readonly envPalette: CampusEnvironmentPalette;
  readonly isDark: boolean;
}) {
  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const broadCrownRef = useRef<THREE.InstancedMesh>(null);
  const avenueCrownRef = useRef<THREE.InstancedMesh>(null);
  const palmCrownRef = useRef<THREE.InstancedMesh>(null);
  const shrubRef = useRef<THREE.InstancedMesh>(null);
  const benchRef = useRef<THREE.InstancedMesh>(null);
  const lampPoleRef = useRef<THREE.InstancedMesh>(null);
  const lampHeadRef = useRef<THREE.InstancedMesh>(null);
  const invalidate = useContext(CampusInvalidateContext);

  const { broadTrees, avenueTrees, palmTrees } = useMemo(() => {
    const broad: typeof HUST_CAMPUS_TREES[number][] = [];
    const avenue: typeof HUST_CAMPUS_TREES[number][] = [];
    const palm: typeof HUST_CAMPUS_TREES[number][] = [];
    for (const tree of HUST_CAMPUS_TREES) {
      if (tree.species === 0) {
        broad.push(tree);
      } else if (tree.species === 1) {
        avenue.push(tree);
      } else {
        palm.push(tree);
      }
    }
    return { broadTrees: broad, avenueTrees: avenue, palmTrees: palm };
  }, []);

  const {
    trunkGeo,
    broadCrownGeo,
    avenueCrownGeo,
    palmCrownGeo,
    shrubGeo,
    benchGeo,
    poleGeo,
    headGeo,
  } = useMemo(() => {
    const trunk = new THREE.CylinderGeometry(0.13, 0.21, 1.5, 7);

    // Species 0: broad dual-sphere shade canopy (Xa cu)
    const broadLower = new THREE.IcosahedronGeometry(1.12, 1);
    broadLower.scale(1.14, 0.84, 1.08);
    const broadUpper = new THREE.IcosahedronGeometry(0.78, 1);
    broadUpper.translate(0.24, 0.62, -0.16);
    const broad = mergeNormalizedGeometries([broadLower, broadUpper]) ?? new THREE.IcosahedronGeometry(1.1, 1);

    // Species 1: upright oval avenue crown (Sao den)
    const avenueLower = new THREE.IcosahedronGeometry(0.88, 1);
    avenueLower.scale(0.86, 1.38, 0.86);
    const avenueUpper = new THREE.IcosahedronGeometry(0.62, 1);
    avenueUpper.scale(0.82, 1.15, 0.82);
    avenueUpper.translate(0, 0.85, 0);
    const avenue = mergeNormalizedGeometries([avenueLower, avenueUpper]) ?? new THREE.IcosahedronGeometry(0.9, 1);

    // Species 2: slender ornamental palm crown (Cau vua)
    const palmCollar = new THREE.CylinderGeometry(0.18, 0.14, 0.72, 6);
    palmCollar.translate(0, -0.15, 0);
    const palmFronds = new THREE.ConeGeometry(1.02, 0.54, 7);
    palmFronds.rotateX(Math.PI);
    palmFronds.translate(0, 0.28, 0);
    const palmTop = new THREE.IcosahedronGeometry(0.54, 1);
    palmTop.scale(1.22, 0.56, 1.22);
    palmTop.translate(0, 0.52, 0);
    const palm = mergeNormalizedGeometries([palmCollar, palmFronds, palmTop]) ?? new THREE.ConeGeometry(0.9, 0.7, 7);

    // Hedgerow shrubs
    const shrub = new THREE.DodecahedronGeometry(0.55, 1);
    shrub.scale(1.0, 0.62, 1.0);

    // Park benches (wooden slats + dark frame)
    const seat = new THREE.BoxGeometry(1.42, 0.1, 0.46);
    seat.translate(0, 0.28, 0);
    const back = new THREE.BoxGeometry(1.42, 0.26, 0.08);
    back.translate(0, 0.48, -0.19);
    const legL = new THREE.BoxGeometry(0.08, 0.28, 0.42);
    legL.translate(-0.58, 0.14, 0);
    const legR = new THREE.BoxGeometry(0.08, 0.28, 0.42);
    legR.translate(0.58, 0.14, 0);
    const bench =
      mergeNormalizedGeometries([
        tintGeometryWithColor(seat, envPalette.benchWood),
        tintGeometryWithColor(back, envPalette.benchWood),
        tintGeometryWithColor(legL, envPalette.benchFrame),
        tintGeometryWithColor(legR, envPalette.benchFrame),
      ]) ?? new THREE.BoxGeometry(1.4, 0.4, 0.5);

    const pole = new THREE.CylinderGeometry(0.055, 0.085, 2.45, 6);
    const head = new THREE.SphereGeometry(0.18, 8, 6);

    return {
      trunkGeo: trunk,
      broadCrownGeo: broad,
      avenueCrownGeo: avenue,
      palmCrownGeo: palm,
      shrubGeo: shrub,
      benchGeo: bench,
      poleGeo: pole,
      headGeo: head,
    };
  }, [envPalette.benchFrame, envPalette.benchWood]);

  const {
    trunkMat,
    broadMat,
    avenueMat,
    palmMat,
    shrubMat,
    benchMat,
    poleMat,
    headMat,
  } = useMemo(() => {
    return {
      trunkMat: new THREE.MeshStandardMaterial({
        color: envPalette.treeBark,
        roughness: 0.92,
      }),
      broadMat: new THREE.MeshStandardMaterial({
        color: envPalette.treeBroadFoliage,
        roughness: 0.84,
      }),
      avenueMat: new THREE.MeshStandardMaterial({
        color: envPalette.treeAvenueFoliage,
        roughness: 0.82,
      }),
      palmMat: new THREE.MeshStandardMaterial({
        color: envPalette.treePalmFoliage,
        roughness: 0.78,
      }),
      shrubMat: new THREE.MeshStandardMaterial({
        color: envPalette.shrubFoliage,
        roughness: 0.86,
      }),
      benchMat: new THREE.MeshStandardMaterial({
        color: rgbColor(255, 255, 255),
        roughness: 0.76,
        vertexColors: true,
      }),
      poleMat: new THREE.MeshStandardMaterial({
        color: envPalette.lampPost,
        roughness: 0.52,
        metalness: 0.45,
      }),
      headMat: new THREE.MeshStandardMaterial({
        color: envPalette.lampGlow,
        emissive: envPalette.lampGlow,
        emissiveIntensity: isDark ? 0.96 : 0.12,
        roughness: 0.28,
      }),
    };
  }, [envPalette, isDark]);

  useEffect(() => {
    return () => {
      trunkGeo.dispose();
      broadCrownGeo.dispose();
      avenueCrownGeo.dispose();
      palmCrownGeo.dispose();
      shrubGeo.dispose();
      benchGeo.dispose();
      poleGeo.dispose();
      headGeo.dispose();
      trunkMat.dispose();
      broadMat.dispose();
      avenueMat.dispose();
      palmMat.dispose();
      shrubMat.dispose();
      benchMat.dispose();
      poleMat.dispose();
      headMat.dispose();
    };
  }, [
    avenueCrownGeo,
    avenueMat,
    benchGeo,
    benchMat,
    broadCrownGeo,
    broadMat,
    headGeo,
    headMat,
    palmCrownGeo,
    palmMat,
    poleGeo,
    poleMat,
    shrubGeo,
    shrubMat,
    trunkGeo,
    trunkMat,
  ]);

  useEffect(() => {
    const dummy = new THREE.Object3D();

    const trunkMesh = trunkRef.current;
    if (trunkMesh && typeof trunkMesh.setMatrixAt === 'function') {
      HUST_CAMPUS_TREES.forEach((tree, idx) => {
        const trunkHeightScale = tree.species === 2 ? tree.scale * 1.45 : tree.scale;
        dummy.position.set(tree.x, 0.75 * trunkHeightScale, tree.z);
        dummy.scale.set(tree.scale, trunkHeightScale, tree.scale);
        dummy.rotation.set(0, idx * 0.7, 0);
        dummy.updateMatrix();
        trunkMesh.setMatrixAt(idx, dummy.matrix);
      });
      trunkMesh.instanceMatrix.needsUpdate = true;
    }

    const broadMesh = broadCrownRef.current;
    if (broadMesh && typeof broadMesh.setMatrixAt === 'function') {
      broadTrees.forEach((tree, idx) => {
        dummy.position.set(tree.x, 2.05 * tree.scale, tree.z);
        dummy.scale.set(tree.scale, tree.scale, tree.scale);
        dummy.rotation.set(0, idx * 1.1, 0);
        dummy.updateMatrix();
        broadMesh.setMatrixAt(idx, dummy.matrix);
      });
      broadMesh.instanceMatrix.needsUpdate = true;
    }

    const avenueMesh = avenueCrownRef.current;
    if (avenueMesh && typeof avenueMesh.setMatrixAt === 'function') {
      avenueTrees.forEach((tree, idx) => {
        dummy.position.set(tree.x, 2.25 * tree.scale, tree.z);
        dummy.scale.set(tree.scale, tree.scale, tree.scale);
        dummy.rotation.set(0, idx * 0.9, 0);
        dummy.updateMatrix();
        avenueMesh.setMatrixAt(idx, dummy.matrix);
      });
      avenueMesh.instanceMatrix.needsUpdate = true;
    }

    const palmMesh = palmCrownRef.current;
    if (palmMesh && typeof palmMesh.setMatrixAt === 'function') {
      palmTrees.forEach((tree, idx) => {
        dummy.position.set(tree.x, 2.4 * tree.scale, tree.z);
        dummy.scale.set(tree.scale, tree.scale, tree.scale);
        dummy.rotation.set(0, idx * 0.5, 0);
        dummy.updateMatrix();
        palmMesh.setMatrixAt(idx, dummy.matrix);
      });
      palmMesh.instanceMatrix.needsUpdate = true;
    }

    const shrubMesh = shrubRef.current;
    if (shrubMesh && typeof shrubMesh.setMatrixAt === 'function') {
      HUST_CAMPUS_SHRUBS.forEach((shrub, idx) => {
        dummy.position.set(shrub.x, 0.24, shrub.z);
        dummy.scale.set(shrub.scaleX, 0.88, shrub.scaleZ);
        dummy.rotation.set(0, shrub.rotationY, 0);
        dummy.updateMatrix();
        shrubMesh.setMatrixAt(idx, dummy.matrix);
      });
      shrubMesh.instanceMatrix.needsUpdate = true;
    }

    const benchMesh = benchRef.current;
    if (benchMesh && typeof benchMesh.setMatrixAt === 'function') {
      HUST_CAMPUS_BENCHES.forEach((bench, idx) => {
        dummy.position.set(bench.x, 0.02, bench.z);
        dummy.scale.set(1, 1, 1);
        dummy.rotation.set(0, bench.rotationY, 0);
        dummy.updateMatrix();
        benchMesh.setMatrixAt(idx, dummy.matrix);
      });
      benchMesh.instanceMatrix.needsUpdate = true;
    }

    const poleMesh = lampPoleRef.current;
    const headMesh = lampHeadRef.current;
    if (
      poleMesh &&
      headMesh &&
      typeof poleMesh.setMatrixAt === 'function' &&
      typeof headMesh.setMatrixAt === 'function'
    ) {
      HUST_CAMPUS_LAMPS.forEach((lamp, idx) => {
        dummy.position.set(lamp.x, 1.22, lamp.z);
        dummy.scale.set(1, 1, 1);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        poleMesh.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(lamp.x, 2.52, lamp.z);
        dummy.updateMatrix();
        headMesh.setMatrixAt(idx, dummy.matrix);
      });
      poleMesh.instanceMatrix.needsUpdate = true;
      headMesh.instanceMatrix.needsUpdate = true;
    }

    invalidate?.();
  }, [
    avenueCrownGeo,
    avenueMat,
    avenueTrees,
    benchGeo,
    benchMat,
    broadCrownGeo,
    broadMat,
    broadTrees,
    headGeo,
    headMat,
    invalidate,
    isDark,
    palmCrownGeo,
    palmMat,
    palmTrees,
    poleGeo,
    poleMat,
    shrubGeo,
    shrubMat,
    trunkGeo,
    trunkMat,
  ]);

  return (
    <group>
      <instancedMesh
        ref={trunkRef}
        args={[undefined, undefined, HUST_CAMPUS_TREES.length]}
        geometry={trunkGeo}
        material={trunkMat}
      />
      <instancedMesh
        ref={broadCrownRef}
        args={[undefined, undefined, broadTrees.length]}
        geometry={broadCrownGeo}
        material={broadMat}
        castShadow
      />
      <instancedMesh
        ref={avenueCrownRef}
        args={[undefined, undefined, avenueTrees.length]}
        geometry={avenueCrownGeo}
        material={avenueMat}
        castShadow
      />
      <instancedMesh
        ref={palmCrownRef}
        args={[undefined, undefined, palmTrees.length]}
        geometry={palmCrownGeo}
        material={palmMat}
        castShadow
      />
      <instancedMesh
        ref={shrubRef}
        args={[undefined, undefined, HUST_CAMPUS_SHRUBS.length]}
        geometry={shrubGeo}
        material={shrubMat}
      />
      <instancedMesh
        ref={benchRef}
        args={[undefined, undefined, HUST_CAMPUS_BENCHES.length]}
        geometry={benchGeo}
        material={benchMat}
      />
      <instancedMesh
        ref={lampPoleRef}
        args={[undefined, undefined, HUST_CAMPUS_LAMPS.length]}
        geometry={poleGeo}
        material={poleMat}
      />
      <instancedMesh
        ref={lampHeadRef}
        args={[undefined, undefined, HUST_CAMPUS_LAMPS.length]}
        geometry={headGeo}
        material={headMat}
      />
    </group>
  );
}

function CampusGatesMesh({
  palette,
  envPalette,
}: {
  readonly palette: SpatialThemePalette;
  readonly envPalette: CampusEnvironmentPalette;
}) {
  const parabolGate = HUST_GATES.find((g) => g.landmarkType === 'PARABOL_ARCH');

  const parabolArchGeo = useMemo(() => {
    if (!parabolGate) {
      return null;
    }
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-4.4, 0, 0),
      new THREE.Vector3(0, 11.4, 0),
      new THREE.Vector3(4.4, 0, 0),
    );
    const tube = new THREE.TubeGeometry(curve, 32, 0.46, 10, false);
    tube.rotateY(parabolGate.rotationY);
    tube.translate(parabolGate.position[0], 0, parabolGate.position[1]);
    return tube;
  }, [parabolGate]);

  const staticGatesGeo = useMemo(() => {
    const parts: THREE.BufferGeometry[] = [];
    const baseTone = envPalette.plazaBorder;
    const pierTone = envPalette.waterBankLimestone;
    const boothTone = envPalette.plazaStone;
    const lintelTone = palette.brandPrimary;

    const addBox = (
      gate: CampusGate,
      w: number,
      h: number,
      d: number,
      lx: number,
      ly: number,
      lz: number,
      color: THREE.Color,
    ): void => {
      const box = new THREE.BoxGeometry(w, h, d);
      box.translate(lx, ly, lz);
      box.rotateY(gate.rotationY);
      box.translate(gate.position[0], 0, gate.position[1]);
      parts.push(tintGeometryWithColor(box, color));
    };

    for (const gate of HUST_GATES) {
      if (gate.landmarkType === 'PARABOL_ARCH') {
        addBox(gate, 11.8, 0.2, 4.4, 0, 0.1, 0, baseTone);
        addBox(gate, 1.45, 1.05, 1.55, -4.4, 0.52, 0, pierTone);
        addBox(gate, 1.45, 1.05, 1.55, 4.4, 0.52, 0, pierTone);
      } else {
        addBox(gate, 0.72, 3.55, 0.72, -3.2, 1.77, 0, pierTone);
        addBox(gate, 0.72, 3.55, 0.72, 3.2, 1.77, 0, pierTone);
        addBox(gate, 7.6, 0.64, 1.04, 0, 3.58, 0, lintelTone);
        addBox(gate, 1.55, 2.25, 1.4, 4.35, 1.12, 0.7, boothTone);
      }
    }

    return mergeNormalizedGeometries(parts);
  }, [envPalette.plazaBorder, envPalette.plazaStone, envPalette.waterBankLimestone, palette.brandPrimary]);

  useEffect(() => {
    return () => {
      parabolArchGeo?.dispose();
      staticGatesGeo?.dispose();
    };
  }, [parabolArchGeo, staticGatesGeo]);

  return (
    <group>
      {parabolArchGeo && (
        <mesh geometry={parabolArchGeo} castShadow>
          <meshStandardMaterial color={palette.brandPrimary} roughness={0.34} metalness={0.22} />
        </mesh>
      )}
      {staticGatesGeo && (
        <mesh geometry={staticGatesGeo} receiveShadow>
          <meshStandardMaterial color={rgbColor(255, 255, 255)} roughness={0.74} vertexColors />
        </mesh>
      )}
    </group>
  );
}

function LandmarkMesh({
  landmark,
  palette,
  envPalette,
  plazaStoneTex,
  waterSurfaceTex,
  reducedMotion,
}: {
  readonly landmark: CampusLandmark;
  readonly palette: SpatialThemePalette;
  readonly envPalette: CampusEnvironmentPalette;
  readonly plazaStoneTex: THREE.CanvasTexture | null;
  readonly waterSurfaceTex: THREE.CanvasTexture | null;
  readonly reducedMotion: boolean;
}) {
  const waterMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const [x, z] = landmark.position;
  const [w, d] = landmark.footprint;

  useFrame((state) => {
    if (reducedMotion || landmark.type !== 'WATER') {
      return;
    }
    const mat = waterMatRef.current;
    if (!mat) {
      return;
    }
    const baseEmissive = envPalette.isDark ? 0.34 : 0.18;
    mat.emissiveIntensity =
      baseEmissive + Math.sin(state.clock.elapsedTime * 1.2) * 0.04;
    if (mat.map) {
      mat.map.offset.set(
        (state.clock.elapsedTime * 0.008) % 1,
        (state.clock.elapsedTime * 0.004) % 1,
      );
    }
  });

  const c1Geos = useMemo(() => {
    if (landmark.type !== 'PLAZA') {
      return null;
    }
    const base = landmark.polygon ? makeFlatShapeGeometry(landmark.polygon, 0.2) : null;
    const outerRing = new THREE.RingGeometry(2.5, 3.05, 28);
    outerRing.rotateX(-Math.PI / 2);
    outerRing.translate(0, 0.014, 0);

    const innerRing = new THREE.RingGeometry(1.45, 1.82, 24);
    innerRing.rotateX(-Math.PI / 2);
    innerRing.translate(0, 0.018, 0);

    const basin = new THREE.CylinderGeometry(1.22, 1.38, 0.42, 20);
    basin.translate(0, 0.22, 0);
    const waterDisc = new THREE.CylinderGeometry(1.06, 1.06, 0.08, 20);
    waterDisc.translate(0, 0.42, 0);
    const tierCol = new THREE.CylinderGeometry(0.24, 0.34, 0.52, 14);
    tierCol.translate(0, 0.62, 0);
    const tierCap = new THREE.CylinderGeometry(0.56, 0.32, 0.14, 16);
    tierCap.translate(0, 0.9, 0);

    const feature = mergeNormalizedGeometries([
      tintGeometryWithColor(outerRing, envPalette.plazaBorder),
      tintGeometryWithColor(innerRing, palette.brandPrimary),
      tintGeometryWithColor(basin, envPalette.waterBankLimestone),
      tintGeometryWithColor(waterDisc, envPalette.waterShallow),
      tintGeometryWithColor(tierCol, envPalette.waterBankInner),
      tintGeometryWithColor(tierCap, envPalette.waterBankLimestone),
    ]);
    return { base, feature };
  }, [envPalette, landmark.polygon, landmark.type, palette.brandPrimary]);

  const hoTienGeos = useMemo(() => {
    if (landmark.type !== 'WATER' || !landmark.polygon) {
      return null;
    }
    const bankGeoms: THREE.BufferGeometry[] = [];
    const outerRing = makeExtrudedPolygonRingGeometry(landmark.polygon, 0.95, -0.32, 0, 0.18);
    if (outerRing) {
      bankGeoms.push(tintGeometryWithColor(outerRing, envPalette.waterBankLimestone));
    }
    const innerRing = makeExtrudedPolygonRingGeometry(landmark.polygon, 0.42, 0.28, 0, 0.11);
    if (innerRing) {
      bankGeoms.push(tintGeometryWithColor(innerRing, envPalette.waterBankInner));
    }
    const bank = mergeNormalizedGeometries(bankGeoms);
    const water = makeFlatShapeGeometry(landmark.polygon, 0.1);
    return { bank, water };
  }, [envPalette.waterBankInner, envPalette.waterBankLimestone, landmark.polygon, landmark.type]);

  const stadiumMergedGeo = useMemo(() => {
    if (landmark.type !== 'STADIUM') {
      return null;
    }
    const trackLen = 19.6;
    const trackRad = 8.4;
    const halfStraight = (trackLen - trackRad * 2) * 0.5;
    const trackShape = new THREE.Shape();
    trackShape.absarc(-halfStraight, 0, trackRad, Math.PI * 0.5, Math.PI * 1.5, false);
    trackShape.lineTo(halfStraight, -trackRad);
    trackShape.absarc(halfStraight, 0, trackRad, -Math.PI * 0.5, Math.PI * 0.5, false);
    trackShape.closePath();
    const trackGeom = new THREE.ShapeGeometry(trackShape, 18);
    trackGeom.rotateX(-Math.PI / 2);

    const pitchGeom = new THREE.PlaneGeometry(15.2, 11.0);
    pitchGeom.rotateX(-Math.PI / 2);
    pitchGeom.translate(0, 0.022, 0);

    const pitchW = 14.8;
    const pitchD = 10.6;
    const lineColor = envPalette.sportsLine;
    const lineParts: THREE.BufferGeometry[] = [
      makeSegmentQuad(-pitchW * 0.5, -pitchD * 0.5, pitchW * 0.5, -pitchD * 0.5, 0.18, 0.038),
      makeSegmentQuad(-pitchW * 0.5, pitchD * 0.5, pitchW * 0.5, pitchD * 0.5, 0.18, 0.038),
      makeSegmentQuad(-pitchW * 0.5, -pitchD * 0.5, -pitchW * 0.5, pitchD * 0.5, 0.18, 0.038),
      makeSegmentQuad(pitchW * 0.5, -pitchD * 0.5, pitchW * 0.5, pitchD * 0.5, 0.18, 0.038),
      makeSegmentQuad(0, -pitchD * 0.5, 0, pitchD * 0.5, 0.18, 0.038),
      makeSegmentQuad(-pitchW * 0.5, -3.2, -pitchW * 0.5 + 2.4, -3.2, 0.15, 0.038),
      makeSegmentQuad(-pitchW * 0.5, 3.2, -pitchW * 0.5 + 2.4, 3.2, 0.15, 0.038),
      makeSegmentQuad(-pitchW * 0.5 + 2.4, -3.2, -pitchW * 0.5 + 2.4, 3.2, 0.15, 0.038),
      makeSegmentQuad(pitchW * 0.5, -3.2, pitchW * 0.5 - 2.4, -3.2, 0.15, 0.038),
      makeSegmentQuad(pitchW * 0.5, 3.2, pitchW * 0.5 - 2.4, 3.2, 0.15, 0.038),
      makeSegmentQuad(pitchW * 0.5 - 2.4, -3.2, pitchW * 0.5 - 2.4, 3.2, 0.15, 0.038),
    ];
    const centerRing = new THREE.RingGeometry(1.75, 1.95, 22);
    centerRing.rotateX(-Math.PI / 2);
    centerRing.translate(0, 0.038, 0);
    lineParts.push(centerRing);

    // Multi-tier terraced grandstand along NW touchline (+42 deg parallel to Le Thanh Nghi)
    const tier1 = new THREE.BoxGeometry(15.2, 0.44, 2.8);
    tier1.translate(0, 0.22, -9.6);
    const tier2 = new THREE.BoxGeometry(15.2, 0.44, 2.0);
    tier2.translate(0, 0.66, -10.0);
    const tier3 = new THREE.BoxGeometry(15.2, 0.44, 1.3);
    tier3.translate(0, 1.1, -10.4);
    const canopyGeo = new THREE.BoxGeometry(15.6, 0.22, 1.95);
    canopyGeo.translate(0, 1.58, -10.1);

    const turfColor = envPalette.isDark ? rgbColor(38, 102, 62) : rgbColor(64, 146, 82);
    const standTierColor = envPalette.waterBankLimestone;
    const standStepColor = envPalette.waterBankInner;

    const allParts: THREE.BufferGeometry[] = [
      tintGeometryWithColor(trackGeom, envPalette.sportsTrack),
      tintGeometryWithColor(pitchGeom, turfColor),
      tintGeometryWithColor(tier1, standTierColor),
      tintGeometryWithColor(tier2, standStepColor),
      tintGeometryWithColor(tier3, standTierColor),
      tintGeometryWithColor(canopyGeo, palette.brandPrimary),
      ...lineParts.map((part) => tintGeometryWithColor(part, lineColor)),
    ];

    return mergeNormalizedGeometries(allParts);
  }, [envPalette, landmark.type, palette.brandPrimary]);

  useEffect(() => {
    return () => {
      c1Geos?.base?.dispose();
      c1Geos?.feature?.dispose();
      hoTienGeos?.bank?.dispose();
      hoTienGeos?.water.dispose();
      stadiumMergedGeo?.dispose();
    };
  }, [c1Geos, hoTienGeos, stadiumMergedGeo]);

  if (landmark.type === 'PLAZA') {
    return (
      <group position={[x, PLAZA_TOP_Y + 0.006, z]}>
        {c1Geos?.base ? (
          <mesh geometry={c1Geos.base} receiveShadow>
            <meshStandardMaterial
              color={envPalette.plazaStone}
              map={plazaStoneTex}
              roughness={0.88}
            />
          </mesh>
        ) : (
          <mesh receiveShadow>
            <boxGeometry args={[w, 0.02, d]} />
            <meshStandardMaterial color={envPalette.plazaStone} map={plazaStoneTex} roughness={0.88} />
          </mesh>
        )}
        {c1Geos?.feature && (
          <mesh geometry={c1Geos.feature}>
            <meshStandardMaterial color={rgbColor(255, 255, 255)} roughness={0.48} vertexColors />
          </mesh>
        )}
      </group>
    );
  }

  if (landmark.type === 'WATER' && hoTienGeos) {
    return (
      <group position={[x, 0.01, z]}>
        {hoTienGeos.bank && (
          <mesh geometry={hoTienGeos.bank} receiveShadow>
            <meshStandardMaterial
              color={rgbColor(255, 255, 255)}
              map={plazaStoneTex}
              roughness={0.84}
              vertexColors
            />
          </mesh>
        )}
        <mesh geometry={hoTienGeos.water} position={[0, 0.14, 0]}>
          <meshStandardMaterial
            ref={waterMatRef}
            color={envPalette.waterShallow}
            map={waterSurfaceTex}
            emissive={envPalette.waterDeep}
            emissiveIntensity={envPalette.isDark ? 0.34 : 0.18}
            roughness={0.16}
            metalness={0.06}
          />
        </mesh>
      </group>
    );
  }

  return (
    <group position={[x, 0.016, z]} rotation={[0, landmark.rotationY ?? 0, 0]}>
      {stadiumMergedGeo && (
        <mesh geometry={stadiumMergedGeo} receiveShadow>
          <meshStandardMaterial color={rgbColor(255, 255, 255)} roughness={0.82} vertexColors />
        </mesh>
      )}
    </group>
  );
}

function ActiveBuildingBeacon({
  roofHeight,
  beaconTopHeight,
  palette,
  reducedMotion,
}: {
  readonly roofHeight: number;
  readonly beaconTopHeight: number;
  readonly palette: SpatialThemePalette;
  readonly reducedMotion: boolean;
}) {
  const beaconRef = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const mastBottomY = BUILDING_BASE_Y + roofHeight - 0.1;
  const mastTopY = BUILDING_BASE_Y + beaconTopHeight + 0.78;
  const mastHeight = Math.max(0.4, mastTopY - mastBottomY);
  const mastCenterY = (mastBottomY + mastTopY) * 0.5;
  const orbBaseY = mastTopY;
  const ringY = BUILDING_BASE_Y + beaconTopHeight + 0.16;

  useFrame((state) => {
    if (reducedMotion) {
      return;
    }
    const elapsed = state.clock.elapsedTime;
    if (beaconRef.current) {
      beaconRef.current.position.y = orbBaseY + Math.sin(elapsed * 2.2) * 0.14;
      beaconRef.current.rotation.y = elapsed * 0.85;
    }
    if (ringRef.current) {
      const scale = 1 + Math.sin(elapsed * 2.2) * 0.12;
      ringRef.current.scale.set(scale, scale, 1);
    }
  });

  return (
    <group>
      <mesh position={[0, mastCenterY, 0]}>
        <cylinderGeometry args={[0.05, 0.06, mastHeight, 6]} />
        <meshStandardMaterial color={palette.borderStrong} roughness={0.45} metalness={0.5} />
      </mesh>
      <mesh ref={beaconRef} position={[0, orbBaseY, 0]}>
        <octahedronGeometry args={[0.5, 0]} />
        <meshStandardMaterial
          color={palette.outletAvailable}
          emissive={palette.outletAvailable}
          emissiveIntensity={0.52}
          roughness={0.26}
        />
      </mesh>
      <mesh
        ref={ringRef}
        position={[0, ringY, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <ringGeometry args={[0.72, 1.02, 20]} />
        <meshBasicMaterial color={palette.outletAvailable} />
      </mesh>
    </group>
  );
}

function resolveBuildingParts(building: CampusBuildingItem): readonly CampusBuildingPart[] {
  if (building.parts && building.parts.length > 0) {
    return building.parts;
  }
  const w = Math.max(3, building.footprintW);
  const d = Math.max(3, building.footprintD);
  const h = Math.max(2, building.height);
  const fallbackPolygon: CampusPolygon = building.footprintPolygon ?? [
    [-w * 0.5, -d * 0.5],
    [w * 0.5, -d * 0.5],
    [w * 0.5, d * 0.5],
    [-w * 0.5, d * 0.5],
  ];
  return [
    {
      id: `${building.code}-fallback`,
      kind: 'wing',
      polygon: fallbackPolygon,
      yStart: 0,
      yEnd: h,
      floors: Math.max(1, building.floors),
      material: building.silhouetteType === 'MODERN_HIGHRISE' ? 'glass' : 'masonry',
    },
  ];
}

function BuildingMesh({
  building,
  isSelected,
  palette,
  brickTex,
  glassTex,
  claddingTex,
  nightWindowTex,
  reducedMotion,
  onSelectBuilding,
}: {
  readonly building: CampusBuildingItem;
  readonly isSelected: boolean;
  readonly palette: SpatialThemePalette;
  readonly brickTex: THREE.CanvasTexture | null;
  readonly glassTex: THREE.CanvasTexture | null;
  readonly claddingTex: THREE.CanvasTexture | null;
  readonly nightWindowTex: THREE.CanvasTexture | null;
  readonly reducedMotion: boolean;
  readonly onSelectBuilding: (buildingCode: string) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const invalidate = useContext(CampusInvalidateContext);
  const w = Math.max(3, building.footprintW);
  const d = Math.max(3, building.footprintD);
  const h = Math.max(2, building.height);

  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined') {
        document.body.style.cursor = 'auto';
      }
    };
  }, []);

  const archPalette = useMemo(
    () => getBuildingArchitecturalPalette(building.code, palette.isDark),
    [building.code, palette.isDark],
  );

  const footprintPolygon = useMemo<CampusPolygon>(
    () =>
      building.footprintPolygon ?? [
        [-w * 0.5, -d * 0.5],
        [w * 0.5, -d * 0.5],
        [w * 0.5, d * 0.5],
        [-w * 0.5, d * 0.5],
      ],
    [building.footprintPolygon, d, w],
  );

  const parts = useMemo(() => resolveBuildingParts(building), [building]);
  const beaconBaseHeight = useMemo(
    () => Math.max(h, ...parts.map((part) => part.yEnd)),
    [h, parts],
  );

  const mergedParts = useMemo(() => {
    const masonryParts: THREE.BufferGeometry[] = [];
    const claddingParts: THREE.BufferGeometry[] = [];
    const glassParts: THREE.BufferGeometry[] = [];
    const trimParts: THREE.BufferGeometry[] = [];

    const accentColor = isSelected ? palette.focusRing : archPalette.trim;

    for (const part of parts) {
      const allowBevel =
        part.kind === 'podium' ||
        part.kind === 'plinth' ||
        part.kind === 'roof-core' ||
        part.kind === 'tower';
      const geom = createExtrudedPartGeometry(
        part.polygon,
        part.yStart,
        part.yEnd,
        part.floors,
        palette.isDark,
        allowBevel,
      );
      if (part.material === 'glass') {
        glassParts.push(geom);
      } else if (part.material === 'cladding') {
        claddingParts.push(geom);
      } else if (part.material === 'stone') {
        trimParts.push(tintGeometryWithColor(geom, archPalette.stone));
      } else if (part.material === 'parapet') {
        trimParts.push(tintGeometryWithColor(geom, archPalette.parapet));
      } else if (part.material === 'accent') {
        trimParts.push(tintGeometryWithColor(geom, accentColor));
      } else {
        masonryParts.push(geom);
      }
    }

    // Add thin architectural cornice trim rim along flat/stepped roof edges without capping whole roof in red
    if (building.roofStyle === 'flat' || building.code === 'C1') {
      const corniceRing = makeExtrudedPolygonRingGeometry(
        footprintPolygon,
        0.14,
        0.1,
        h - 0.02,
        h + 0.18,
      );
      if (corniceRing) {
        trimParts.push(tintGeometryWithColor(corniceRing, accentColor));
      }
    } else if (building.code === 'TQB') {
      for (const part of parts) {
        if (part.kind === 'tower' || part.kind === 'podium') {
          const rim = makeExtrudedPolygonRingGeometry(
            part.polygon,
            0.12,
            0.08,
            part.yEnd - 0.02,
            part.yEnd + 0.16,
          );
          if (rim) {
            trimParts.push(
              tintGeometryWithColor(
                rim,
                part.kind === 'tower' ? accentColor : archPalette.parapet,
              ),
            );
          }
        }
      }
    }

    return {
      masonry: mergeNormalizedGeometries(masonryParts),
      cladding: mergeNormalizedGeometries(claddingParts),
      glass: mergeNormalizedGeometries(glassParts),
      trim: mergeNormalizedGeometries(trimParts),
    };
  }, [archPalette, building.code, building.roofStyle, footprintPolygon, h, isSelected, palette.focusRing, palette.isDark, parts]);

  const outlineGeo = useMemo(() => {
    if (!isSelected && !hovered && !building.powerLinkEnabled) {
      return null;
    }
    const ringWidth = isSelected ? 0.56 : hovered ? 0.42 : 0.24;
    return makePolygonOutlineGeometry(footprintPolygon, ringWidth, 0.08);
  }, [building.powerLinkEnabled, footprintPolygon, hovered, isSelected]);

  useEffect(() => {
    return () => {
      mergedParts.masonry?.dispose();
      mergedParts.cladding?.dispose();
      mergedParts.glass?.dispose();
      mergedParts.trim?.dispose();
      outlineGeo?.dispose();
    };
  }, [mergedParts, outlineGeo]);

  const wallTint = useMemo(() => {
    const base = archPalette.wall.clone();
    if (isSelected) {
      return base.lerp(palette.focusRing, 0.14);
    }
    if (hovered) {
      return base.lerp(palette.bgSurface, 0.18);
    }
    return base;
  }, [archPalette.wall, hovered, isSelected, palette.bgSurface, palette.focusRing]);

  const glassTint = useMemo(() => {
    const base = archPalette.glass.clone();
    if (isSelected) {
      return base.lerp(palette.focusRing, 0.18);
    }
    if (hovered) {
      return base.lerp(palette.powerbankReady, 0.22);
    }
    return base;
  }, [archPalette.glass, hovered, isSelected, palette.focusRing, palette.powerbankReady]);

  const hasLitNightWindows = palette.isDark && building.powerLinkEnabled;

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
    invalidate?.();
  };

  const handlePointerOut = (): void => {
    setHovered(false);
    if (typeof document !== 'undefined') {
      document.body.style.cursor = 'auto';
    }
    invalidate?.();
  };

  const outlineColor = isSelected
    ? palette.focusRing
    : hovered
      ? palette.powerbankReady
      : palette.brandPrimary;

  return (
    <group
      position={[building.mapX, BUILDING_BASE_Y, building.mapZ]}
      onClick={handleClick}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
    >
      {mergedParts.masonry && (
        <mesh geometry={mergedParts.masonry} castShadow receiveShadow>
          <meshStandardMaterial
            color={wallTint}
            map={brickTex}
            emissive={hasLitNightWindows ? archPalette.windowEmissive : rgbColor(0, 0, 0)}
            emissiveMap={hasLitNightWindows ? nightWindowTex : null}
            emissiveIntensity={hasLitNightWindows ? 0.92 : 0}
            roughness={0.68}
            vertexColors
          />
        </mesh>
      )}

      {mergedParts.cladding && (
        <mesh geometry={mergedParts.cladding} castShadow receiveShadow>
          <meshStandardMaterial
            color={wallTint}
            map={claddingTex}
            roughness={0.44}
            metalness={0.14}
            vertexColors
          />
        </mesh>
      )}

      {mergedParts.glass && (
        <mesh
          geometry={mergedParts.glass}
          castShadow={!mergedParts.masonry && !mergedParts.cladding}
          receiveShadow
        >
          <meshStandardMaterial
            color={glassTint}
            map={glassTex}
            emissive={hasLitNightWindows ? archPalette.windowEmissive : rgbColor(0, 0, 0)}
            emissiveMap={hasLitNightWindows ? nightWindowTex : null}
            emissiveIntensity={hasLitNightWindows ? 0.92 : 0}
            roughness={0.22}
            metalness={0.22}
            vertexColors
          />
        </mesh>
      )}

      {mergedParts.trim && (
        <mesh geometry={mergedParts.trim} receiveShadow>
          <meshStandardMaterial color={rgbColor(255, 255, 255)} roughness={0.66} vertexColors />
        </mesh>
      )}

      {outlineGeo && (
        <mesh geometry={outlineGeo} position={[0, 0.015, 0]}>
          <meshBasicMaterial
            color={outlineColor}
            side={THREE.DoubleSide}
            polygonOffset
            polygonOffsetFactor={-2}
          />
        </mesh>
      )}

      {building.powerLinkEnabled && (
        <ActiveBuildingBeacon
          roofHeight={h}
          beaconTopHeight={beaconBaseHeight}
          palette={palette}
          reducedMotion={reducedMotion}
        />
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
  framingScale = 1,
  onInvalidate,
}: CampusScene3DProps) {
  const textures = useMemo(
    () => createSpatialTextureBundle(palette.isDark),
    [palette.isDark],
  );
  const nightWindowTex = useMemo(() => createNightWindowEmissiveTexture(), []);
  const envPalette = useMemo(
    () => readCampusEnvironmentPalette(palette.isDark),
    [palette.isDark],
  );
  const fogRange = useMemo(() => computeCampusFogRange(framingScale), [framingScale]);

  useEffect(() => {
    return () => {
      textures.dispose();
      nightWindowTex?.dispose();
    };
  }, [nightWindowTex, textures]);

  useEffect(() => {
    if (reducedMotion || !onInvalidate || typeof window === 'undefined') {
      return undefined;
    }
    // Drive Ho Tien pond & active building beacons at ~24fps on demand without continuous idle rendering.
    const timer = window.setInterval(() => {
      onInvalidate();
    }, 42);
    return () => {
      window.clearInterval(timer);
    };
  }, [onInvalidate, reducedMotion]);

  return (
    <CampusInvalidateContext.Provider value={onInvalidate}>
      <group>
        <SkyHorizonDome envPalette={envPalette} />
        <fog attach="fog" args={[envPalette.fogColor.getHex(), fogRange.near, fogRange.far]} />

        {/* Expanded Architectural Ground Plane (No gridHelper, No Caro) */}
        <mesh position={[0, URBAN_GROUND_Y, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[250, 240]} />
          <meshStandardMaterial color={envPalette.urbanGround} roughness={0.96} />
        </mesh>

        {/* Surrounding Low-Mass Urban Context Blocks (castShadow={false}) */}
        <UrbanContextBlocksMesh envPalette={envPalette} />

        {/* Landscaped Lawns, Plazas, Walkways, Courtyards, Parking Aprons & Sports Courts */}
        <CampusGroundZonesMesh
          grassTex={textures.grassTex}
          plazaStoneTex={textures.plazaStoneTex}
          courtSurfaceTex={textures.courtSurfaceTex}
          envPalette={envPalette}
        />

        {/* Extended 5 HUST Arterial Streets + Sidewalks + Kerbs + Crosswalks + Centerlines */}
        <StreetNetwork
          asphaltTex={textures.asphaltTex}
          palette={palette}
          envPalette={envPalette}
        />

        {/* 3-Species Foliage, Hedgerow Shrubs, Benches & Lamp Posts (InstancedMesh) */}
        <CampusTreesAndFurnitureInstanced envPalette={envPalette} isDark={palette.isDark} />

        {/* 3 Major Landmarks (Quang truong C1 + Fountain, Ho Tien, SVD Bach Khoa) */}
        {HUST_LANDMARKS.map((landmark) => (
          <LandmarkMesh
            key={landmark.id}
            landmark={landmark}
            palette={palette}
            envPalette={envPalette}
            plazaStoneTex={textures.plazaStoneTex}
            waterSurfaceTex={textures.waterSurfaceTex}
            reducedMotion={reducedMotion}
          />
        ))}

        {/* 3 Campus Gates Merged (Parabol Arch castShadow + Static Piers/Lintels/Booths) */}
        <CampusGatesMesh palette={palette} envPalette={envPalette} />

        {/* 14 Authentic Extruded HUST Buildings */}
        {buildings.map((building) => (
          <BuildingMesh
            key={building.code}
            building={building}
            isSelected={building.code === selectedBuildingCode}
            palette={palette}
            brickTex={textures.brickCreamFacadeTex}
            glassTex={textures.glassCurtainFacadeTex}
            claddingTex={textures.modernCladdingFacadeTex}
            nightWindowTex={nightWindowTex}
            reducedMotion={reducedMotion}
            onSelectBuilding={onSelectBuilding}
          />
        ))}
      </group>
    </CampusInvalidateContext.Provider>
  );
}
