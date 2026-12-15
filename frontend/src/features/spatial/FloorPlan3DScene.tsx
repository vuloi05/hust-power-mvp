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
import type { RoomMapDetail } from '../../api/types';
import { useI18n } from '../../i18n';
import {
  getBuildingArchitecturalPalette,
  rgbColor,
  useSpatialThemePalette,
  type SpatialThemePalette,
} from './campusTheme';
import {
  CAMPUS_CAMERA_FOV,
  computeClampedPlaqueScale,
  computeFloorGridLayout,
  getCameraPreset,
  getFloorRowPlacementCoords,
  type ClampedPlaqueScaleParams,
  type FloorGridLayout,
} from './spatialCamera';

export { computeClampedPlaqueScale, type ClampedPlaqueScaleParams };
import {
  createSpatialTextureBundle,
  mountCanvasTextureWithFontRefresh,
  truncateCanvasTextWithEllipsis,
} from './spatialTextures';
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
const FLOOR_ENTER_DURATION_SEC = 0.38;

export type FloorRoomStatusKind =
  | 'available'
  | 'in-use'
  | 'maintenance'
  | 'no-outlet'
  | 'view-only';

export interface FloorPlan3DSceneProps {
  readonly buildingCode: string;
  readonly floorNumber: number;
  readonly rooms: readonly RoomMapDetail[];
  readonly activeUserDeskId?: number | null;
  readonly onSelectRoom: (roomCode: string) => void;
  readonly highlightedRoomCode?: string | null;
  readonly onRoomHover?: (roomCode: string | null) => void;
  readonly floorFunctionLabel?: string | null;
  readonly viewOnly?: boolean;
  readonly reducedMotion: boolean;
  readonly onFallback: () => void;
  readonly ariaLabel: string;
}

export interface FloorPlanWorld3DProps {
  readonly buildingCode: string;
  readonly floorNumber?: number;
  readonly rooms: readonly RoomMapDetail[];
  readonly activeUserDeskId?: number | null;
  readonly onSelectRoom: (roomCode: string) => void;
  readonly highlightedRoomCode?: string | null;
  readonly onRoomHover?: (roomCode: string | null) => void;
  readonly floorFunctionLabel?: string | null;
  readonly viewOnly?: boolean;
  readonly palette: SpatialThemePalette;
  readonly reducedMotion: boolean;
  readonly includeLighting?: boolean;
  readonly onInvalidate?: () => void;
}

interface RoomBayPlacement {
  readonly detail: RoomMapDetail;
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly corridorSign: 1 | -1;
  readonly freePorts: number;
  readonly totalPorts: number;
  readonly statusKind: FloorRoomStatusKind;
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

export const MAX_PLAQUE_HORIZONTAL_COMPRESSION = 1.05;
export const BANNER_PLAQUE_WIDTH = 2640;
export const BANNER_PLAQUE_HEIGHT = 670;
export const BANNER_TEXT_X = 64;
export const BANNER_RIGHT_PAD = 32;
export const BANNER_TEXT_MAX_W = BANNER_PLAQUE_WIDTH - BANNER_TEXT_X - BANNER_RIGHT_PAD;
export const ROOM_PLAQUE_WIDTH = 2040;
export const ROOM_PLAQUE_HEIGHT = 1120;
export const ROOM_PLAQUE_BORDER_INSET = 10;
export const ROOM_PLAQUE_BORDER_LINE_WIDTH = 10;
export const ROOM_PLAQUE_VIEW_ONLY_RING_LINE_WIDTH = 32;
const ROOM_PLAQUE_ASPECT = ROOM_PLAQUE_WIDTH / ROOM_PLAQUE_HEIGHT;
const BANNER_PLAQUE_ASPECT = BANNER_PLAQUE_WIDTH / BANNER_PLAQUE_HEIGHT;

export const CHROME_GLYPH_ASCENT_RATIO = 0.64;
export const CHROME_GLYPH_DESCENT_RATIO = 0.54;
export const CHROME_GLYPH_HEIGHT_RATIO = CHROME_GLYPH_ASCENT_RATIO + CHROME_GLYPH_DESCENT_RATIO;

export const ROOM_CODE_FONT_STEPS: readonly number[] = [495, 468, 425, 395];
export const ROOM_CODE_WRAP_FONT_STEPS: readonly number[] = [400, 360, 320];
export const ROOM_SUB_FONT_STEPS: readonly number[] = [440, 400, 365, 340];
export const ROOM_SUB_WRAP_FONT_STEPS: readonly number[] = [300, 270];
export const BANNER_TITLE_FONT_STEPS: readonly number[] = [258, 234, 210, 186];
export const BANNER_SINGLE_TITLE_FONT_STEPS: readonly number[] = [
  380, 360, 340, 300, 258, 234, 210, 186,
];
export const BANNER_SUB_FONT_STEPS: readonly number[] = [238, 214, 192, 162, 152];
export const BANNER_SUB_WRAP_FONT_STEPS: readonly number[] = [204, 184, 166, 152];
const AUTO_STEP_FIT_TOLERANCE = MAX_PLAQUE_HORIZONTAL_COMPRESSION;
const ROOM_AUTO_STEP_FIT_TOLERANCE = MAX_PLAQUE_HORIZONTAL_COMPRESSION;
const ROOM_CODE_ELLIPSIS_LIMIT_FACTOR = MAX_PLAQUE_HORIZONTAL_COMPRESSION;
const ROOM_SUB_ELLIPSIS_LIMIT_FACTOR = MAX_PLAQUE_HORIZONTAL_COMPRESSION;
export const ROOM_PLAQUE_GLYPH_X = 166;
export const ROOM_PLAQUE_TEXT_X = 316;
const ROOM_PLAQUE_TEXT_NO_GLYPH_X = 52;
export const ROOM_PLAQUE_RIGHT_PAD = 14;
export const ROOM_PLAQUE_TEXT_MAX_W = ROOM_PLAQUE_WIDTH - ROOM_PLAQUE_TEXT_X - ROOM_PLAQUE_RIGHT_PAD;

export const ROOM_PLAQUE_TARGET_SCREEN_PX = 48;
export const ROOM_PLAQUE_MIN_WORLD_H = 1.6;
export const ROOM_PLAQUE_MAX_WORLD_H = 4.35;
export const ROOM_PLAQUE_MAX_WORLD_W = 8.75;

export const BANNER_PLAQUE_TARGET_SCREEN_PX = 40;
export const BANNER_PLAQUE_MIN_WORLD_H = 1.42;
export const BANNER_PLAQUE_MAX_WORLD_H = 4.1;
export const BANNER_PLAQUE_MAX_WORLD_W = 13.8;

// Room status glyphs sized to ~22-24% of inner plaque height (H_in=1090) while preserving >=20px border and >=20px text clearance.
const ROOM_GLYPH_AVAILABLE_RADIUS = 128;
const ROOM_GLYPH_IN_USE_HALF = 130;
const ROOM_GLYPH_MAINTENANCE_HALF_W = 130;
const ROOM_GLYPH_MAINTENANCE_TOP_OFFSET = 130;
const ROOM_GLYPH_MAINTENANCE_BOTTOM_OFFSET = 114;
const ROOM_GLYPH_VIEW_ONLY_ARC_RADIUS = 112;
const ROOM_GLYPH_NO_OUTLET_HALF_W = 126;
const ROOM_GLYPH_NO_OUTLET_HALF_H = 36;

const ROOM_MIN_VERTICAL_PAD_PX = 36;
const ROOM_MIN_VERTICAL_PAD_RATIO = 0.036;
const ROOM_INTRA_LINE_GAP_RATIO = 0.08;
const ROOM_GROUP_GAP_RATIO = 0.11;

const BANNER_MIN_VERTICAL_PAD_RATIO = 0.075;
const BANNER_THREE_LINE_TITLE_TO_SUB_RATIO = 1.1;
const BANNER_SINGLE_SUB_GAP_RATIO = 0.2;
const BANNER_MULTI_SUB_GAP_RATIO = 0.18;
const BANNER_SUB_LINE_HEIGHT_RATIO = 1.32;
const BANNER_TWO_LINE_SUB_BLOCK_RATIO = CHROME_GLYPH_HEIGHT_RATIO + BANNER_SUB_LINE_HEIGHT_RATIO;

export interface RoomPlaqueGlyphBounds {
  readonly statusKind: FloorRoomStatusKind;
  readonly innerBorderLeftX: number;
  readonly glyphMinX: number;
  readonly glyphMaxX: number;
  readonly glyphMinY: number;
  readonly glyphMaxY: number;
  readonly textStartX: number;
  readonly borderGapPx: number;
  readonly textGapPx: number;
}

export function getRoomPlaqueGlyphBounds(
  statusKind: FloorRoomStatusKind,
  canvasHeight = ROOM_PLAQUE_HEIGHT,
): RoomPlaqueGlyphBounds {
  const gx = ROOM_PLAQUE_GLYPH_X;
  const gy = canvasHeight / 2;
  const innerBorderLeftX = ROOM_PLAQUE_BORDER_INSET + ROOM_PLAQUE_BORDER_LINE_WIDTH * 0.5;
  let halfW = ROOM_GLYPH_AVAILABLE_RADIUS;
  let topOffset = ROOM_GLYPH_AVAILABLE_RADIUS;
  let bottomOffset = ROOM_GLYPH_AVAILABLE_RADIUS;
  if (statusKind === 'in-use') {
    halfW = ROOM_GLYPH_IN_USE_HALF;
    topOffset = ROOM_GLYPH_IN_USE_HALF;
    bottomOffset = ROOM_GLYPH_IN_USE_HALF;
  } else if (statusKind === 'maintenance') {
    halfW = ROOM_GLYPH_MAINTENANCE_HALF_W;
    topOffset = ROOM_GLYPH_MAINTENANCE_TOP_OFFSET;
    bottomOffset = ROOM_GLYPH_MAINTENANCE_BOTTOM_OFFSET;
  } else if (statusKind === 'view-only') {
    halfW = ROOM_GLYPH_VIEW_ONLY_ARC_RADIUS + ROOM_PLAQUE_VIEW_ONLY_RING_LINE_WIDTH * 0.5;
    topOffset = halfW;
    bottomOffset = halfW;
  } else if (statusKind === 'no-outlet') {
    halfW = ROOM_GLYPH_NO_OUTLET_HALF_W;
    topOffset = ROOM_GLYPH_NO_OUTLET_HALF_H;
    bottomOffset = ROOM_GLYPH_NO_OUTLET_HALF_H;
  }
  const glyphMinX = gx - halfW;
  const glyphMaxX = gx + halfW;
  return {
    statusKind,
    innerBorderLeftX,
    glyphMinX,
    glyphMaxX,
    glyphMinY: gy - topOffset,
    glyphMaxY: gy + bottomOffset,
    textStartX: ROOM_PLAQUE_TEXT_X,
    borderGapPx: glyphMinX - innerBorderLeftX,
    textGapPx: ROOM_PLAQUE_TEXT_X - glyphMaxX,
  };
}

export interface PlaqueLineBox {
  readonly centerY: number;
  readonly fontSize: number;
  readonly topY: number;
  readonly bottomY: number;
}

export interface RoomPlaqueVerticalLayout {
  readonly codeLines: readonly PlaqueLineBox[];
  readonly subLines: readonly PlaqueLineBox[];
  readonly codeFontSize: number;
  readonly subFontSize: number;
  readonly topBorderClearancePx: number;
  readonly bottomBorderClearancePx: number;
  readonly minInterLineGapPx: number;
  readonly minInterLineGapRatio: number;
}

export function computeRoomPlaqueVerticalLayout(
  codeLineCount: number,
  codeFontSize: number,
  subLineCount: number,
  subFontSize: number,
  canvasHeight = ROOM_PLAQUE_HEIGHT,
): RoomPlaqueVerticalLayout {
  const safeCodeCount = Math.max(1, Math.floor(Number.isFinite(codeLineCount) ? codeLineCount : 1));
  const safeSubCount = Math.max(0, Math.floor(Number.isFinite(subLineCount) ? subLineCount : 0));
  const innerTop = ROOM_PLAQUE_BORDER_INSET + ROOM_PLAQUE_BORDER_LINE_WIDTH * 0.5;
  const innerBot = canvasHeight - innerTop;
  const innerH = innerBot - innerTop;
  const minPad = Math.max(ROOM_MIN_VERTICAL_PAD_PX, innerH * ROOM_MIN_VERTICAL_PAD_RATIO);
  const availableH = innerH - 2 * minPad;

  const codeBlockH =
    safeCodeCount * CHROME_GLYPH_HEIGHT_RATIO * codeFontSize +
    Math.max(0, safeCodeCount - 1) * ROOM_INTRA_LINE_GAP_RATIO * codeFontSize;
  const subBlockH =
    safeSubCount > 0
      ? safeSubCount * CHROME_GLYPH_HEIGHT_RATIO * subFontSize +
        Math.max(0, safeSubCount - 1) * ROOM_INTRA_LINE_GAP_RATIO * subFontSize
      : 0;
  const groupGap =
    safeSubCount > 0 ? ROOM_GROUP_GAP_RATIO * Math.max(codeFontSize, subFontSize) : 0;
  const totalTextH = codeBlockH + groupGap + subBlockH;

  const vScale = totalTextH > availableH ? availableH / totalTextH : 1;
  const effCodeFont = Math.floor(codeFontSize * vScale);
  const effSubFont = safeSubCount > 0 ? Math.floor(subFontSize * vScale) : 0;

  const actCodeH =
    safeCodeCount * CHROME_GLYPH_HEIGHT_RATIO * effCodeFont +
    Math.max(0, safeCodeCount - 1) * ROOM_INTRA_LINE_GAP_RATIO * effCodeFont;
  const actSubH =
    safeSubCount > 0
      ? safeSubCount * CHROME_GLYPH_HEIGHT_RATIO * effSubFont +
        Math.max(0, safeSubCount - 1) * ROOM_INTRA_LINE_GAP_RATIO * effSubFont
      : 0;
  const actGroupGap =
    safeSubCount > 0 ? ROOM_GROUP_GAP_RATIO * Math.max(effCodeFont, effSubFont) : 0;
  const actTotalH = actCodeH + actGroupGap + actSubH;

  let y = innerTop + (innerH - actTotalH) * 0.5;
  const codeLines: PlaqueLineBox[] = [];
  for (let i = 0; i < safeCodeCount; i += 1) {
    const topY = y;
    const centerY = topY + CHROME_GLYPH_ASCENT_RATIO * effCodeFont;
    const bottomY = centerY + CHROME_GLYPH_DESCENT_RATIO * effCodeFont;
    codeLines.push({ centerY, fontSize: effCodeFont, topY, bottomY });
    y = i < safeCodeCount - 1 ? bottomY + ROOM_INTRA_LINE_GAP_RATIO * effCodeFont : bottomY;
  }

  const subLines: PlaqueLineBox[] = [];
  if (safeSubCount > 0) {
    y += actGroupGap;
    for (let i = 0; i < safeSubCount; i += 1) {
      const topY = y;
      const centerY = topY + CHROME_GLYPH_ASCENT_RATIO * effSubFont;
      const bottomY = centerY + CHROME_GLYPH_DESCENT_RATIO * effSubFont;
      subLines.push({ centerY, fontSize: effSubFont, topY, bottomY });
      y = i < safeSubCount - 1 ? bottomY + ROOM_INTRA_LINE_GAP_RATIO * effSubFont : bottomY;
    }
  }

  const allLines = [...codeLines, ...subLines];
  const topBorderClearancePx = allLines[0]!.topY - innerTop;
  const bottomBorderClearancePx = innerBot - allLines[allLines.length - 1]!.bottomY;

  let minInterLineGapPx = 0;
  let minInterLineGapRatio = 0;
  if (allLines.length > 1) {
    minInterLineGapPx = Number.POSITIVE_INFINITY;
    minInterLineGapRatio = Number.POSITIVE_INFINITY;
    for (let i = 1; i < allLines.length; i += 1) {
      const prev = allLines[i - 1]!;
      const curr = allLines[i]!;
      const gapPx = curr.topY - prev.bottomY;
      const maxFont = Math.max(prev.fontSize, curr.fontSize);
      const gapRatio = maxFont > 0 ? gapPx / maxFont : 0;
      minInterLineGapPx = Math.min(minInterLineGapPx, gapPx);
      minInterLineGapRatio = Math.min(minInterLineGapRatio, gapRatio);
    }
  }

  return {
    codeLines,
    subLines,
    codeFontSize: effCodeFont,
    subFontSize: effSubFont,
    topBorderClearancePx,
    bottomBorderClearancePx,
    minInterLineGapPx,
    minInterLineGapRatio,
  };
}

export interface BannerVerticalLayout {
  readonly titleLine: PlaqueLineBox;
  readonly subLines: readonly PlaqueLineBox[];
  readonly titleFontSize: number;
  readonly subFontSize: number;
  readonly topBorderClearancePx: number;
  readonly bottomBorderClearancePx: number;
  readonly totalBorderPaddingRatio: number;
  readonly titleToSubGapPx: number;
  readonly subLineHeightRatio: number;
  readonly minInterLineGapPx: number;
}

export function computeBannerVerticalLayout(
  titleFontSize: number,
  subLineCount: number,
  subFontSize: number,
  canvasHeight = BANNER_PLAQUE_HEIGHT,
): BannerVerticalLayout {
  const safeSubCount = Math.max(
    0,
    Math.min(2, Math.floor(Number.isFinite(subLineCount) ? subLineCount : 0)),
  );
  const innerTop = ROOM_PLAQUE_BORDER_INSET + ROOM_PLAQUE_BORDER_LINE_WIDTH * 0.5;
  const innerBot = canvasHeight - innerTop;
  const innerH = innerBot - innerTop;
  const minPad = canvasHeight * BANNER_MIN_VERTICAL_PAD_RATIO;
  const availableH = innerH - 2 * minPad;

  // Cap title size on 3-line banners so hierarchy stays balanced without squeezing the 2-line subtitle.
  const candTitle =
    safeSubCount > 1
      ? Math.min(titleFontSize, Math.round(subFontSize * BANNER_THREE_LINE_TITLE_TO_SUB_RATIO))
      : titleFontSize;
  const gapRatio =
    safeSubCount > 1 ? BANNER_MULTI_SUB_GAP_RATIO : BANNER_SINGLE_SUB_GAP_RATIO;
  const titleToSubGap =
    safeSubCount === 0 ? 0 : gapRatio * Math.max(candTitle, subFontSize);
  const subBlockH =
    safeSubCount === 0
      ? 0
      : safeSubCount === 1
        ? CHROME_GLYPH_HEIGHT_RATIO * subFontSize
        : BANNER_TWO_LINE_SUB_BLOCK_RATIO * subFontSize;
  const totalTextH = CHROME_GLYPH_HEIGHT_RATIO * candTitle + titleToSubGap + subBlockH;

  const vScale = totalTextH > availableH ? availableH / totalTextH : 1;
  const et = Math.floor(candTitle * vScale);
  const es = safeSubCount > 0 ? Math.floor(subFontSize * vScale) : 0;

  const actTitleH = CHROME_GLYPH_HEIGHT_RATIO * et;
  const actTitleToSubGap = safeSubCount === 0 ? 0 : gapRatio * Math.max(et, es);
  const actSubBlockH =
    safeSubCount === 0
      ? 0
      : safeSubCount === 1
        ? CHROME_GLYPH_HEIGHT_RATIO * es
        : BANNER_TWO_LINE_SUB_BLOCK_RATIO * es;
  const actTotalH = actTitleH + actTitleToSubGap + actSubBlockH;

  const tTop = innerTop + (innerH - actTotalH) * 0.5;
  const tCenter = tTop + CHROME_GLYPH_ASCENT_RATIO * et;
  const tBot = tCenter + CHROME_GLYPH_DESCENT_RATIO * et;
  const titleLine: PlaqueLineBox = {
    centerY: tCenter,
    fontSize: et,
    topY: tTop,
    bottomY: tBot,
  };

  if (safeSubCount === 0) {
    const topBorderClearancePx = tTop - innerTop;
    const bottomBorderClearancePx = innerBot - tBot;
    return {
      titleLine,
      subLines: [],
      titleFontSize: et,
      subFontSize: 0,
      topBorderClearancePx,
      bottomBorderClearancePx,
      totalBorderPaddingRatio: (topBorderClearancePx + bottomBorderClearancePx) / canvasHeight,
      titleToSubGapPx: 0,
      subLineHeightRatio: 0,
      minInterLineGapPx: 0,
    };
  }

  const s1Top = tBot + actTitleToSubGap;
  const s1Center = s1Top + CHROME_GLYPH_ASCENT_RATIO * es;
  const s1Bot = s1Center + CHROME_GLYPH_DESCENT_RATIO * es;
  const subLines: PlaqueLineBox[] = [
    { centerY: s1Center, fontSize: es, topY: s1Top, bottomY: s1Bot },
  ];

  let minInterLineGapPx = actTitleToSubGap;
  let subLineHeightRatio = 0;
  if (safeSubCount === 2) {
    const s2Center = s1Center + BANNER_SUB_LINE_HEIGHT_RATIO * es;
    const s2Top = s2Center - CHROME_GLYPH_ASCENT_RATIO * es;
    const s2Bot = s2Center + CHROME_GLYPH_DESCENT_RATIO * es;
    subLines.push({ centerY: s2Center, fontSize: es, topY: s2Top, bottomY: s2Bot });
    minInterLineGapPx = Math.min(actTitleToSubGap, s2Top - s1Bot);
    subLineHeightRatio = BANNER_SUB_LINE_HEIGHT_RATIO;
  }

  const lastSub = subLines[subLines.length - 1]!;
  const topBorderClearancePx = tTop - innerTop;
  const bottomBorderClearancePx = innerBot - lastSub.bottomY;

  return {
    titleLine,
    subLines,
    titleFontSize: et,
    subFontSize: es,
    topBorderClearancePx,
    bottomBorderClearancePx,
    totalBorderPaddingRatio: (topBorderClearancePx + bottomBorderClearancePx) / canvasHeight,
    titleToSubGapPx: actTitleToSubGap,
    subLineHeightRatio,
    minInterLineGapPx,
  };
}

export function computeFloorRoomPlaquePosition(
  x: number,
  z: number,
  corridorSign: 1 | -1,
): readonly [number, number, number] {
  // North plaques sit behind the center marker at y=2.30, z-2.65; South plaques sit at y=2.90, z+3.40 so tilted billboard bottom clears the outer south wall (y=1.40) and preserves aisle spacing.
  return corridorSign > 0 ? [x, 2.3, z - 2.65] : [x, 2.9, z + 3.4];
}

export function computeFloorBannerPosition(
  layout: FloorGridLayout,
): readonly [number, number, number] {
  const insetX = layout.rows === 1 ? 8.4 : 8.7;
  const x = Math.min(0, -layout.spanWidth * 0.5 + insetX);
  if (layout.rows === 1) {
    return [x, 0.62, (layout.corridorZs[0] ?? 3.5) + 3.05];
  }
  const lastRowEdgeZ = (layout.rowZs[layout.rows - 1] ?? 0) + ROOM_BAY_DEPTH * 0.5;
  if (layout.rows === 3) {
    // 3-row floors have an odd North-facing bottom row (no South plaques in front), so banner sits neatly at +2.85.
    return [x, 0.7, lastRowEdgeZ + 2.85];
  }
  if (layout.rows >= 4) {
    return [x, 0.72, lastRowEdgeZ + 5.32];
  }
  return [x, 0.52, lastRowEdgeZ + 5.18];
}

function estimateTextWidthFactor(text: string, monospace: boolean): number {
  let units = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      (code >= 0x3000 && code <= 0x9fff) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      units += 1.0;
    } else if (monospace) {
      units += 0.6;
    } else if (ch === ' ') {
      units += 0.32;
    } else if ("ilI1!|.,:;'\"`-/()ỉĩìíị".includes(ch)) {
      units += 0.38;
    } else if ('mMwWV'.includes(ch)) {
      units += 0.82;
    } else if (ch >= 'A' && ch <= 'Z') {
      units += 0.68;
    } else {
      units += 0.58;
    }
  }
  return units;
}

function tokenizePlaqueText(clean: string): {
  readonly tokens: readonly string[];
  readonly sep: string;
} {
  if (clean.includes(' ')) {
    return { tokens: clean.split(/\s+/), sep: ' ' };
  }
  if (/[-・/]/.test(clean)) {
    const parts = clean.split(/(?<=[-・/])/).filter(Boolean);
    if (parts.length >= 2) {
      return { tokens: parts, sep: '' };
    }
  }
  return { tokens: Array.from(clean), sep: '' };
}

function splitBalancedTwoLinesByEstimate(
  text: string,
  monospace: boolean,
): readonly [string, string] | null {
  const clean = text.trim();
  const { tokens, sep } = tokenizePlaqueText(clean);
  if (tokens.length < 2) {
    return null;
  }
  let best: readonly [string, string] = [tokens[0]!, tokens.slice(1).join(sep)];
  let bestMax = Number.POSITIVE_INFINITY;
  for (let i = 1; i < tokens.length; i += 1) {
    const l1 = tokens.slice(0, i).join(sep);
    const l2 = tokens.slice(i).join(sep);
    const mw = Math.max(
      estimateTextWidthFactor(l1, monospace),
      estimateTextWidthFactor(l2, monospace),
    );
    if (mw < bestMax) {
      bestMax = mw;
      best = [l1, l2];
    }
  }
  return best;
}

function resolveAutoStepTextLayout(
  text: string,
  steps: readonly number[],
  maxWidthPx: number,
  monospace: boolean,
  fitTolerance = AUTO_STEP_FIT_TOLERANCE,
  wrapSteps?: readonly number[],
): { readonly fontSize: number; readonly lineCount: number } {
  const clean = text.trim();
  const fallback = wrapSteps?.[wrapSteps.length - 1] ?? steps[steps.length - 1] ?? 100;
  if (clean.length === 0) {
    return { fontSize: steps[0] ?? fallback, lineCount: 0 };
  }
  const factor = estimateTextWidthFactor(clean, monospace);
  for (const size of steps) {
    if (factor * size <= maxWidthPx * fitTolerance) {
      return { fontSize: size, lineCount: 1 };
    }
  }
  if (wrapSteps && wrapSteps.length > 0) {
    const pair = splitBalancedTwoLinesByEstimate(clean, monospace);
    if (pair) {
      const maxFactor = Math.max(
        estimateTextWidthFactor(pair[0], monospace),
        estimateTextWidthFactor(pair[1], monospace),
      );
      for (const size of wrapSteps) {
        if (maxFactor * size <= maxWidthPx * fitTolerance) {
          return { fontSize: size, lineCount: 2 };
        }
      }
      return { fontSize: fallback, lineCount: 2 };
    }
  }
  return { fontSize: fallback, lineCount: 1 };
}

export function resolveAutoStepFontSize(
  text: string,
  steps: readonly number[],
  maxWidthPx: number,
  monospace: boolean,
  fitTolerance = AUTO_STEP_FIT_TOLERANCE,
  wrapSteps?: readonly number[],
): number {
  return resolveAutoStepTextLayout(
    text,
    steps,
    maxWidthPx,
    monospace,
    fitTolerance,
    wrapSteps,
  ).fontSize;
}

export interface ProjectedFloorLabelBox2D {
  readonly kind: 'room' | 'banner';
  readonly id: string;
  readonly row: number;
  readonly col: number;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly primaryFontCssPx: number;
  readonly secondaryFontCssPx: number;
  readonly ndcX: number;
  readonly ndcY: number;
}

export interface ProjectedFloorObstacle2D {
  readonly kind: 'marker' | 'door' | 'stair';
  readonly id: string;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface FloorLabelProjection2DResult {
  readonly boxes: readonly ProjectedFloorLabelBox2D[];
  readonly obstacles: readonly ProjectedFloorObstacle2D[];
  readonly pairwiseOverlaps: readonly (readonly [string, string])[];
  readonly obstacleOcclusions: readonly (readonly [string, string])[];
  readonly outOfBoundsBoxes: readonly string[];
  readonly minPrimaryFontCssPx: number;
  readonly minSecondaryFontCssPx: number;
  readonly minSouthWallClearanceWorld: number;
}

function projectPointToCanvas2D(
  camPos: THREE.Vector3,
  right: THREE.Vector3,
  up: THREE.Vector3,
  fwd: THREE.Vector3,
  tanHalfV: number,
  tanHalfH: number,
  canvasWidthPx: number,
  canvasHeightPx: number,
  point: readonly [number, number, number],
): {
  readonly sx: number;
  readonly sy: number;
  readonly cz: number;
  readonly ndcX: number;
  readonly ndcY: number;
} {
  const rx = point[0] - camPos.x;
  const ry = point[1] - camPos.y;
  const rz = point[2] - camPos.z;
  const cx = rx * right.x + ry * right.y + rz * right.z;
  const cy = rx * up.x + ry * up.y + rz * up.z;
  const cz = rx * fwd.x + ry * fwd.y + rz * fwd.z;
  const ndcX = cx / (cz * tanHalfH);
  const ndcY = cy / (cz * tanHalfV);
  return {
    sx: (ndcX * 0.5 + 0.5) * canvasWidthPx,
    sy: (0.5 - ndcY * 0.5) * canvasHeightPx,
    cz,
    ndcX,
    ndcY,
  };
}

export function projectFloorLabelBoxes2D(params: {
  readonly roomCodes: readonly string[];
  readonly sampleSubtitles?: readonly string[];
  readonly sampleBannerTitle?: string;
  readonly sampleBannerSubtitle?: string;
  readonly hasBanner?: boolean;
  readonly canvasWidthPx: number;
  readonly canvasHeightPx: number;
  readonly fovDeg?: number;
}): FloorLabelProjection2DResult {
  const {
    roomCodes,
    sampleSubtitles,
    sampleBannerTitle = 'Tầng 3 · Nhà D9',
    sampleBannerSubtitle = '',
    hasBanner = true,
    canvasWidthPx,
    canvasHeightPx,
    fovDeg = CAMPUS_CAMERA_FOV,
  } = params;
  const totalRooms = Math.max(1, roomCodes.length);
  const layout = computeFloorGridLayout(totalRooms);
  const aspect = canvasWidthPx / Math.max(1, canvasHeightPx);
  const preset = getCameraPreset({
    level: 'floor',
    hasSelectedBuilding: true,
    buildingMapX: 0,
    buildingMapZ: 0,
    buildingFloors: 5,
    selectedFloorNumber: 3,
    floorRoomCount: totalRooms,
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

  const boxes: ProjectedFloorLabelBox2D[] = [];
  const obstacles: ProjectedFloorObstacle2D[] = [];

  const stairX = -layout.spanWidth * 0.5 + 0.95;
  const stairZ = layout.corridorZs[0] ?? 0;
  const stairProj = projectPointToCanvas2D(
    camPos,
    right,
    up,
    fwd,
    tanHalfV,
    tanHalfH,
    canvasWidthPx,
    canvasHeightPx,
    [stairX, WALL_HEIGHT * 0.46, stairZ],
  );
  const stairPxPerUnit = canvasHeightPx / (2 * stairProj.cz * tanHalfV);
  const stairHalfW = 0.675 * stairPxPerUnit;
  const stairHalfH = 0.925 * stairPxPerUnit * 0.7;
  obstacles.push({
    kind: 'stair',
    id: 'stair-core',
    x0: stairProj.sx - stairHalfW,
    y0: stairProj.sy - stairHalfH,
    x1: stairProj.sx + stairHalfW,
    y1: stairProj.sy + stairHalfH,
  });

  let minSouthWallClearanceWorld = Number.POSITIVE_INFINITY;
  const southWallTopY = FLOOR_SLAB_HEIGHT + WALL_HEIGHT;

  for (let idx = 0; idx < roomCodes.length; idx += 1) {
    const code = roomCodes[idx]!;
    const coords = getFloorRowPlacementCoords(layout, idx, roomCodes.length);
    const [px, py, pz] = computeFloorRoomPlaquePosition(
      coords.x,
      coords.z,
      coords.corridorSign,
    );
    const plaqueProj = projectPointToCanvas2D(
      camPos,
      right,
      up,
      fwd,
      tanHalfV,
      tanHalfH,
      canvasWidthPx,
      canvasHeightPx,
      [px, py, pz],
    );
    const dist = camPos.distanceTo(new THREE.Vector3(px, py, pz));
    const [worldW, worldH] = computeClampedPlaqueScale({
      distance: dist,
      fovDeg,
      canvasHeightPx,
      textureAspect: ROOM_PLAQUE_ASPECT,
      targetScreenHeightPx: ROOM_PLAQUE_TARGET_SCREEN_PX,
      minWorldHeight: ROOM_PLAQUE_MIN_WORLD_H,
      maxWorldHeight: ROOM_PLAQUE_MAX_WORLD_H,
      maxWorldWidth: ROOM_PLAQUE_MAX_WORLD_W,
    });
    if (coords.corridorSign < 0) {
      const plaqueBottomWorldY = py - worldH * 0.5 * Math.abs(up.y);
      minSouthWallClearanceWorld = Math.min(
        minSouthWallClearanceWorld,
        plaqueBottomWorldY - southWallTopY,
      );
    }
    const pxPerUnit = canvasHeightPx / (2 * plaqueProj.cz * tanHalfV);
    const widthPx = worldW * pxPerUnit;
    const heightPx = worldH * pxPerUnit;
    const roomTextMaxW = ROOM_PLAQUE_TEXT_MAX_W;
    const codeResolved = resolveAutoStepTextLayout(
      code,
      ROOM_CODE_FONT_STEPS,
      roomTextMaxW,
      true,
      ROOM_AUTO_STEP_FIT_TOLERANCE,
      ROOM_CODE_WRAP_FONT_STEPS,
    );
    const subtitle = sampleSubtitles?.[idx] ?? '3/4';
    const subResolved = resolveAutoStepTextLayout(
      subtitle,
      ROOM_SUB_FONT_STEPS,
      roomTextMaxW,
      false,
      ROOM_AUTO_STEP_FIT_TOLERANCE,
      ROOM_SUB_WRAP_FONT_STEPS,
    );
    const roomVert = computeRoomPlaqueVerticalLayout(
      codeResolved.lineCount,
      codeResolved.fontSize,
      subResolved.lineCount,
      subResolved.fontSize,
    );
    boxes.push({
      kind: 'room',
      id: code,
      row: coords.row,
      col: coords.col,
      x0: plaqueProj.sx - widthPx * 0.5,
      y0: plaqueProj.sy - heightPx * 0.5,
      x1: plaqueProj.sx + widthPx * 0.5,
      y1: plaqueProj.sy + heightPx * 0.5,
      widthPx,
      heightPx,
      primaryFontCssPx: heightPx * (roomVert.codeFontSize / ROOM_PLAQUE_HEIGHT),
      secondaryFontCssPx: heightPx * (roomVert.subFontSize / ROOM_PLAQUE_HEIGHT),
      ndcX: plaqueProj.ndcX,
      ndcY: plaqueProj.ndcY,
    });

    const markerProj = projectPointToCanvas2D(
      camPos,
      right,
      up,
      fwd,
      tanHalfV,
      tanHalfH,
      canvasWidthPx,
      canvasHeightPx,
      [coords.x, 0.24, coords.z],
    );
    const markerR = 0.25 * (canvasHeightPx / (2 * markerProj.cz * tanHalfV));
    obstacles.push({
      kind: 'marker',
      id: `marker-${code}`,
      x0: markerProj.sx - markerR,
      y0: markerProj.sy - markerR,
      x1: markerProj.sx + markerR,
      y1: markerProj.sy + markerR,
    });

    const doorZ = coords.z + coords.corridorSign * (ROOM_BAY_DEPTH * 0.5 - WALL_THICKNESS * 0.5);
    const doorProj = projectPointToCanvas2D(
      camPos,
      right,
      up,
      fwd,
      tanHalfV,
      tanHalfH,
      canvasWidthPx,
      canvasHeightPx,
      [coords.x, 0.5, doorZ],
    );
    const doorPxPerUnit = canvasHeightPx / (2 * doorProj.cz * tanHalfV);
    obstacles.push({
      kind: 'door',
      id: `door-${code}`,
      x0: doorProj.sx - DOOR_WIDTH * 0.5 * doorPxPerUnit,
      y0: doorProj.sy - DOOR_HEIGHT * 0.3 * doorPxPerUnit,
      x1: doorProj.sx + DOOR_WIDTH * 0.5 * doorPxPerUnit,
      y1: doorProj.sy + DOOR_HEIGHT * 0.3 * doorPxPerUnit,
    });
  }

  if (hasBanner) {
    const [bx, by, bz] = computeFloorBannerPosition(layout);
    const bannerProj = projectPointToCanvas2D(
      camPos,
      right,
      up,
      fwd,
      tanHalfV,
      tanHalfH,
      canvasWidthPx,
      canvasHeightPx,
      [bx, by, bz],
    );
    const dist = camPos.distanceTo(new THREE.Vector3(bx, by, bz));
    const [worldW, worldH] = computeClampedPlaqueScale({
      distance: dist,
      fovDeg,
      canvasHeightPx,
      textureAspect: BANNER_PLAQUE_ASPECT,
      targetScreenHeightPx: BANNER_PLAQUE_TARGET_SCREEN_PX,
      minWorldHeight: BANNER_PLAQUE_MIN_WORLD_H,
      maxWorldHeight: BANNER_PLAQUE_MAX_WORLD_H,
      maxWorldWidth: BANNER_PLAQUE_MAX_WORLD_W,
    });
    const pxPerUnit = canvasHeightPx / (2 * bannerProj.cz * tanHalfV);
    const widthPx = worldW * pxPerUnit;
    const heightPx = worldH * pxPerUnit;
    const cleanBannerSub = sampleBannerSubtitle.trim();
    const bannerTitleSteps =
      cleanBannerSub.length > 0 ? BANNER_TITLE_FONT_STEPS : BANNER_SINGLE_TITLE_FONT_STEPS;
    const bannerTitleResolved = resolveAutoStepTextLayout(
      sampleBannerTitle,
      bannerTitleSteps,
      BANNER_TEXT_MAX_W,
      false,
      AUTO_STEP_FIT_TOLERANCE,
    );
    const bannerSubResolved =
      cleanBannerSub.length > 0
        ? resolveAutoStepTextLayout(
            cleanBannerSub,
            BANNER_SUB_FONT_STEPS,
            BANNER_TEXT_MAX_W,
            false,
            AUTO_STEP_FIT_TOLERANCE,
            BANNER_SUB_WRAP_FONT_STEPS,
          )
        : { fontSize: 0, lineCount: 0 };
    const bannerVert = computeBannerVerticalLayout(
      bannerTitleResolved.fontSize,
      bannerSubResolved.lineCount,
      bannerSubResolved.fontSize,
    );
    boxes.push({
      kind: 'banner',
      id: 'floor-banner',
      row: layout.rows,
      col: 0,
      x0: bannerProj.sx - widthPx * 0.5,
      y0: bannerProj.sy - heightPx * 0.5,
      x1: bannerProj.sx + widthPx * 0.5,
      y1: bannerProj.sy + heightPx * 0.5,
      widthPx,
      heightPx,
      primaryFontCssPx: heightPx * (bannerVert.titleFontSize / BANNER_PLAQUE_HEIGHT),
      secondaryFontCssPx: heightPx * (bannerVert.subFontSize / BANNER_PLAQUE_HEIGHT),
      ndcX: bannerProj.ndcX,
      ndcY: bannerProj.ndcY,
    });
  }

  const pairwiseOverlaps: Array<readonly [string, string]> = [];
  for (let i = 0; i < boxes.length; i += 1) {
    const a = boxes[i]!;
    for (let j = i + 1; j < boxes.length; j += 1) {
      const b = boxes[j]!;
      if (a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0) {
        pairwiseOverlaps.push([a.id, b.id]);
      }
    }
  }

  const obstacleOcclusions: Array<readonly [string, string]> = [];
  for (const box of boxes) {
    for (const obs of obstacles) {
      if (box.x0 < obs.x1 && box.x1 > obs.x0 && box.y0 < obs.y1 && box.y1 > obs.y0) {
        obstacleOcclusions.push([box.id, obs.id]);
      }
    }
  }

  const outOfBoundsBoxes: string[] = [];
  for (const box of boxes) {
    if (
      box.x0 < 4 ||
      box.y0 < 4 ||
      box.x1 > canvasWidthPx - 4 ||
      box.y1 > canvasHeightPx - 6
    ) {
      outOfBoundsBoxes.push(box.id);
    }
  }

  const minPrimaryFontCssPx = boxes.reduce(
    (min, box) => Math.min(min, box.primaryFontCssPx),
    Number.POSITIVE_INFINITY,
  );
  const minSecondaryFontCssPx = boxes.reduce(
    (min, box) => Math.min(min, box.secondaryFontCssPx),
    Number.POSITIVE_INFINITY,
  );

  return {
    boxes,
    obstacles,
    pairwiseOverlaps,
    obstacleOcclusions,
    outOfBoundsBoxes,
    minPrimaryFontCssPx,
    minSecondaryFontCssPx,
    minSouthWallClearanceWorld,
  };
}

function splitBalancedTwoLinesCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontStr: string,
): readonly [string, string] | null {
  const clean = text.trim();
  const { tokens, sep } = tokenizePlaqueText(clean);
  if (tokens.length < 2) {
    return null;
  }
  ctx.font = fontStr;
  let best: readonly [string, string] = [tokens[0]!, tokens.slice(1).join(sep)];
  let bestMaxW = Number.POSITIVE_INFINITY;
  for (let i = 1; i < tokens.length; i += 1) {
    const l1 = tokens.slice(0, i).join(sep);
    const l2 = tokens.slice(i).join(sep);
    const mw = Math.max(ctx.measureText(l1).width, ctx.measureText(l2).width);
    if (mw < bestMaxW) {
      bestMaxW = mw;
      best = [l1, l2];
    }
  }
  return best;
}

export interface PlaqueTextLayout {
  readonly fontSize: number;
  readonly lines: readonly string[];
  readonly maxRatio: number;
}

export function resolvePlaqueTextLayout(
  ctx: CanvasRenderingContext2D,
  text: string,
  singleLineSteps: readonly number[],
  wrapLineSteps: readonly number[] | null,
  buildFont: (size: number) => string,
  maxWidthPx: number,
  monospace: boolean,
  maxCompressionRatio = MAX_PLAQUE_HORIZONTAL_COMPRESSION,
): PlaqueTextLayout {
  const clean = text.trim();
  if (clean.length === 0) {
    return { fontSize: singleLineSteps[0] ?? 100, lines: [''], maxRatio: 0 };
  }
  if (typeof ctx.measureText !== 'function') {
    const size = resolveAutoStepFontSize(
      clean,
      singleLineSteps,
      maxWidthPx,
      monospace,
      maxCompressionRatio,
      wrapLineSteps ?? undefined,
    );
    return { fontSize: size, lines: [clean], maxRatio: 1 };
  }

  // 1) Try single-line steps strictly within maxCompressionRatio (<= 1.05).
  for (const size of singleLineSteps) {
    ctx.font = buildFont(size);
    const width = ctx.measureText(clean).width;
    if (width <= maxWidthPx * maxCompressionRatio) {
      return { fontSize: size, lines: [clean], maxRatio: width / maxWidthPx };
    }
  }

  // 2) Try balanced 2-line wrap across wrapLineSteps strictly within maxCompressionRatio.
  if (wrapLineSteps && wrapLineSteps.length > 0) {
    for (const size of wrapLineSteps) {
      const fontStr = buildFont(size);
      const pair = splitBalancedTwoLinesCanvas(ctx, clean, fontStr);
      if (!pair) {
        continue;
      }
      ctx.font = fontStr;
      const w1 = ctx.measureText(pair[0]).width;
      const w2 = ctx.measureText(pair[1]).width;
      const maxW = Math.max(w1, w2);
      if (maxW <= maxWidthPx * maxCompressionRatio) {
        return { fontSize: size, lines: pair, maxRatio: maxW / maxWidthPx };
      }
    }

    // 3) Fallback: keep 2 lines at smallest wrap step and truncate overflowing line(s) at maxWidthPx * maxCompressionRatio.
    const fallbackSize = wrapLineSteps[wrapLineSteps.length - 1] ?? 106;
    const fontStr = buildFont(fallbackSize);
    const pair = splitBalancedTwoLinesCanvas(ctx, clean, fontStr);
    if (pair) {
      ctx.font = fontStr;
      const l1 = truncateCanvasTextWithEllipsis(ctx, pair[0], maxWidthPx * maxCompressionRatio);
      const l2 = truncateCanvasTextWithEllipsis(ctx, pair[1], maxWidthPx * maxCompressionRatio);
      const maxW = Math.max(ctx.measureText(l1).width, ctx.measureText(l2).width);
      return { fontSize: fallbackSize, lines: [l1, l2], maxRatio: maxW / maxWidthPx };
    }
  }

  // 4) Single-line fallback with ellipsis capped at maxWidthPx * maxCompressionRatio.
  const fallbackSize = singleLineSteps[singleLineSteps.length - 1] ?? 114;
  ctx.font = buildFont(fallbackSize);
  const fitted = truncateCanvasTextWithEllipsis(ctx, clean, maxWidthPx * maxCompressionRatio);
  const width = ctx.measureText(fitted).width;
  return { fontSize: fallbackSize, lines: [fitted], maxRatio: width / maxWidthPx };
}

export function createRoomPlaqueTexture(
  roomCode: string,
  portsLabel: string,
  bgColor: THREE.Color,
  fgColor: THREE.Color,
  borderColor: THREE.Color,
  statusKind?: FloorRoomStatusKind | 'banner',
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const isBanner = statusKind === 'banner';
  const canvas = document.createElement('canvas');
  canvas.width = isBanner ? BANNER_PLAQUE_WIDTH : ROOM_PLAQUE_WIDTH;
  canvas.height = isBanner ? BANNER_PLAQUE_HEIGHT : ROOM_PLAQUE_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = bgColor.getStyle();
  ctx.strokeStyle = borderColor.getStyle();
  ctx.lineWidth = ROOM_PLAQUE_BORDER_LINE_WIDTH;
  const isDashed = statusKind === 'view-only' || statusKind === 'no-outlet';
  if (isDashed && typeof ctx.setLineDash === 'function') {
    ctx.setLineDash([18, 12]);
  }
  const cornerRadius = isBanner ? 44 : 40;
  const inset = ROOM_PLAQUE_BORDER_INSET;
  if (typeof ctx.roundRect === 'function' && typeof ctx.fill === 'function') {
    ctx.beginPath();
    ctx.roundRect(inset, inset, canvas.width - inset * 2, canvas.height - inset * 2, cornerRadius);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillRect(inset, inset, canvas.width - inset * 2, canvas.height - inset * 2);
    ctx.strokeRect(inset, inset, canvas.width - inset * 2, canvas.height - inset * 2);
  }
  if (typeof ctx.setLineDash === 'function') {
    ctx.setLineDash([]);
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  if (isBanner) {
    // Left crimson accent bar at x=20..30, y=28..height-28; text starts at BANNER_TEXT_X=64 so labels never touch the bar.
    ctx.fillStyle = borderColor.getStyle();
    ctx.fillRect(20, 28, 10, canvas.height - 56);

    const cleanSubtitle = portsLabel.trim();
    const buildBannerTitleFont = (size: number): string =>
      `700 ${size}px "Be Vietnam Pro", "Inter", "JetBrains Mono", "Noto Sans JP Variable", "Noto Sans JP", sans-serif`;
    const bannerTitleSteps =
      cleanSubtitle.length > 0 ? BANNER_TITLE_FONT_STEPS : BANNER_SINGLE_TITLE_FONT_STEPS;
    const titleLayout = resolvePlaqueTextLayout(
      ctx,
      roomCode,
      bannerTitleSteps,
      null,
      buildBannerTitleFont,
      BANNER_TEXT_MAX_W,
      false,
      MAX_PLAQUE_HORIZONTAL_COMPRESSION,
    );

    const buildBannerSubFont = (size: number): string =>
      `600 ${size}px "Be Vietnam Pro", "Inter", "JetBrains Mono", "Noto Sans JP Variable", "Noto Sans JP", sans-serif`;
    const subLayout =
      cleanSubtitle.length > 0
        ? resolvePlaqueTextLayout(
            ctx,
            cleanSubtitle,
            BANNER_SUB_FONT_STEPS,
            BANNER_SUB_WRAP_FONT_STEPS,
            buildBannerSubFont,
            BANNER_TEXT_MAX_W,
            false,
            MAX_PLAQUE_HORIZONTAL_COMPRESSION,
          )
        : null;
    const subLineCount = subLayout && cleanSubtitle.length > 0 ? subLayout.lines.length : 0;
    const vertLayout = computeBannerVerticalLayout(
      titleLayout.fontSize,
      subLineCount,
      subLayout ? subLayout.fontSize : 0,
      canvas.height,
    );

    ctx.fillStyle = fgColor.getStyle();
    ctx.font = buildBannerTitleFont(vertLayout.titleFontSize);
    ctx.fillText(
      titleLayout.lines[0] ?? '',
      BANNER_TEXT_X,
      vertLayout.titleLine.centerY,
      BANNER_TEXT_MAX_W,
    );

    if (subLayout && subLineCount > 0) {
      ctx.font = buildBannerSubFont(vertLayout.subFontSize);
      for (let i = 0; i < vertLayout.subLines.length; i += 1) {
        ctx.fillText(
          subLayout.lines[i] ?? '',
          BANNER_TEXT_X,
          vertLayout.subLines[i]!.centerY,
          BANNER_TEXT_MAX_W,
        );
      }
    }
  } else {
    const hasRoomStatusGlyph = Boolean(statusKind);
    if (hasRoomStatusGlyph) {
      const gx = ROOM_PLAQUE_GLYPH_X;
      const gy = canvas.height / 2;
      ctx.fillStyle = borderColor.getStyle();
      ctx.strokeStyle = borderColor.getStyle();
      if (statusKind === 'available') {
        ctx.beginPath();
        ctx.arc(gx, gy, ROOM_GLYPH_AVAILABLE_RADIUS, 0, Math.PI * 2);
        ctx.closePath();
        ctx.fill();
      } else if (statusKind === 'in-use') {
        ctx.beginPath();
        ctx.moveTo(gx, gy - ROOM_GLYPH_IN_USE_HALF);
        ctx.lineTo(gx + ROOM_GLYPH_IN_USE_HALF, gy);
        ctx.lineTo(gx, gy + ROOM_GLYPH_IN_USE_HALF);
        ctx.lineTo(gx - ROOM_GLYPH_IN_USE_HALF, gy);
        ctx.closePath();
        ctx.fill();
      } else if (statusKind === 'maintenance') {
        ctx.beginPath();
        ctx.moveTo(gx, gy - ROOM_GLYPH_MAINTENANCE_TOP_OFFSET);
        ctx.lineTo(gx + ROOM_GLYPH_MAINTENANCE_HALF_W, gy + ROOM_GLYPH_MAINTENANCE_BOTTOM_OFFSET);
        ctx.lineTo(gx - ROOM_GLYPH_MAINTENANCE_HALF_W, gy + ROOM_GLYPH_MAINTENANCE_BOTTOM_OFFSET);
        ctx.closePath();
        ctx.fill();
      } else if (statusKind === 'view-only') {
        ctx.lineWidth = ROOM_PLAQUE_VIEW_ONLY_RING_LINE_WIDTH;
        ctx.beginPath();
        ctx.arc(gx, gy, ROOM_GLYPH_VIEW_ONLY_ARC_RADIUS, 0, Math.PI * 2);
        ctx.closePath();
        ctx.stroke();
      } else {
        ctx.fillRect(
          gx - ROOM_GLYPH_NO_OUTLET_HALF_W,
          gy - ROOM_GLYPH_NO_OUTLET_HALF_H,
          ROOM_GLYPH_NO_OUTLET_HALF_W * 2,
          ROOM_GLYPH_NO_OUTLET_HALF_H * 2,
        );
      }
    }

    const textX = hasRoomStatusGlyph ? ROOM_PLAQUE_TEXT_X : ROOM_PLAQUE_TEXT_NO_GLYPH_X;
    const textMaxW = canvas.width - textX - ROOM_PLAQUE_RIGHT_PAD;
    const cleanSubtitle = portsLabel.trim();
    const hasSubtitle = cleanSubtitle.length > 0;

    const buildRoomCodeFont = (size: number): string =>
      `700 ${size}px "JetBrains Mono", "Inter", "Be Vietnam Pro", "Noto Sans JP Variable", "Noto Sans JP", sans-serif`;
    const codeLayout = resolvePlaqueTextLayout(
      ctx,
      roomCode,
      ROOM_CODE_FONT_STEPS,
      ROOM_CODE_WRAP_FONT_STEPS,
      buildRoomCodeFont,
      textMaxW,
      true,
      ROOM_CODE_ELLIPSIS_LIMIT_FACTOR,
    );
    const buildRoomSubFont = (size: number): string =>
      `700 ${size}px "Be Vietnam Pro", "Inter", "JetBrains Mono", "Noto Sans JP Variable", "Noto Sans JP", sans-serif`;
    const subLayout = hasSubtitle
      ? resolvePlaqueTextLayout(
          ctx,
          cleanSubtitle,
          ROOM_SUB_FONT_STEPS,
          ROOM_SUB_WRAP_FONT_STEPS,
          buildRoomSubFont,
          textMaxW,
          false,
          ROOM_SUB_ELLIPSIS_LIMIT_FACTOR,
        )
      : null;

    const vertLayout = computeRoomPlaqueVerticalLayout(
      codeLayout.lines.length,
      codeLayout.fontSize,
      subLayout ? subLayout.lines.length : 0,
      subLayout ? subLayout.fontSize : 0,
      canvas.height,
    );

    ctx.fillStyle = fgColor.getStyle();
    ctx.font = buildRoomCodeFont(vertLayout.codeFontSize);
    for (let i = 0; i < vertLayout.codeLines.length; i += 1) {
      ctx.fillText(
        codeLayout.lines[i] ?? '',
        textX,
        vertLayout.codeLines[i]!.centerY,
        textMaxW,
      );
    }

    if (subLayout && vertLayout.subLines.length > 0) {
      ctx.font = buildRoomSubFont(vertLayout.subFontSize);
      for (let i = 0; i < vertLayout.subLines.length; i += 1) {
        ctx.fillText(
          subLayout.lines[i] ?? '',
          textX,
          vertLayout.subLines[i]!.centerY,
          textMaxW,
        );
      }
    }
  }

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
  subtitleLabel,
  statusKind,
  isHovered,
  position,
  palette,
  onSelectRoom,
  onHoverChange,
  onInvalidate,
}: {
  readonly roomCode: string;
  readonly corridorSign: 1 | -1;
  readonly subtitleLabel: string;
  readonly statusKind: FloorRoomStatusKind;
  readonly isHovered: boolean;
  readonly position: readonly [number, number, number];
  readonly palette: SpatialThemePalette;
  readonly onSelectRoom: (roomCode: string) => void;
  readonly onHoverChange: (hovered: boolean) => void;
  readonly onInvalidate?: () => void;
}) {
  const spriteRef = useRef<THREE.Sprite>(null);
  const matRef = useRef<THREE.SpriteMaterial>(null);
  const worldPos = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    const material = matRef.current;
    if (!material) {
      return undefined;
    }
    const baseBorderCol =
      statusKind === 'available'
        ? palette.outletAvailable
        : statusKind === 'in-use'
          ? palette.outletInUse
          : statusKind === 'maintenance'
            ? palette.maintenance
            : statusKind === 'view-only'
              ? palette.borderStrong
              : palette.noOutlet;
    const borderCol = isHovered ? palette.focusRing : baseBorderCol;
    return mountCanvasTextureWithFontRefresh(
      material,
      () =>
        createRoomPlaqueTexture(
          roomCode,
          subtitleLabel,
          palette.bgSurface,
          palette.textPrimary,
          borderCol,
          statusKind,
        ),
      onInvalidate,
    );
  }, [
    isHovered,
    onInvalidate,
    palette.bgSurface,
    palette.borderStrong,
    palette.focusRing,
    palette.maintenance,
    palette.noOutlet,
    palette.outletAvailable,
    palette.outletInUse,
    palette.textPrimary,
    roomCode,
    statusKind,
    subtitleLabel,
  ]);

  useFrame((state) => {
    const sprite = spriteRef.current;
    const cam = state?.camera;
    const canvasH = state?.size?.height;
    if (!sprite || !cam?.position || !canvasH) {
      return;
    }
    if (typeof sprite.getWorldPosition === 'function') {
      sprite.getWorldPosition(worldPos);
    } else if (sprite.position) {
      worldPos.copy(sprite.position);
    } else {
      return;
    }
    const distance =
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
      distance,
      fovDeg,
      canvasHeightPx: canvasH,
      textureAspect: ROOM_PLAQUE_ASPECT,
      targetScreenHeightPx: isHovered
        ? ROOM_PLAQUE_TARGET_SCREEN_PX + 3
        : ROOM_PLAQUE_TARGET_SCREEN_PX,
      minWorldHeight: isHovered ? ROOM_PLAQUE_MIN_WORLD_H + 0.08 : ROOM_PLAQUE_MIN_WORLD_H,
      maxWorldHeight: ROOM_PLAQUE_MAX_WORLD_H,
      maxWorldWidth: ROOM_PLAQUE_MAX_WORLD_W,
    });
    if (sprite.scale && typeof sprite.scale.set === 'function') {
      sprite.scale.set(w, h, 1);
    }
  });

  const plaqueScale: readonly [number, number, number] = isHovered
    ? [3.06, 1.68, 1]
    : [2.91, 1.6, 1];

  return (
    <sprite
      ref={spriteRef}
      name={`room-plaque-${roomCode}`}
      userData={{ roomCode, corridorSign }}
      position={position}
      scale={plaqueScale}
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
      <spriteMaterial
        ref={matRef}
        transparent
        opacity={0.98}
        depthWrite={false}
      />
    </sprite>
  );
}

function FloorBannerPlaque({
  title,
  subtitle,
  position,
  palette,
  onInvalidate,
}: {
  readonly title: string;
  readonly subtitle: string;
  readonly position: readonly [number, number, number];
  readonly palette: SpatialThemePalette;
  readonly onInvalidate?: () => void;
}) {
  const spriteRef = useRef<THREE.Sprite>(null);
  const matRef = useRef<THREE.SpriteMaterial>(null);
  const worldPos = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    const material = matRef.current;
    if (!material) {
      return undefined;
    }
    return mountCanvasTextureWithFontRefresh(
      material,
      () =>
        createRoomPlaqueTexture(
          title,
          subtitle,
          palette.bgSurface,
          palette.textPrimary,
          palette.brandPrimary,
          'banner',
        ),
      onInvalidate,
    );
  }, [onInvalidate, palette.bgSurface, palette.brandPrimary, palette.textPrimary, subtitle, title]);

  useFrame((state) => {
    const sprite = spriteRef.current;
    const cam = state?.camera;
    const canvasH = state?.size?.height;
    if (!sprite || !cam?.position || !canvasH) {
      return;
    }
    if (typeof sprite.getWorldPosition === 'function') {
      sprite.getWorldPosition(worldPos);
    } else if (sprite.position) {
      worldPos.copy(sprite.position);
    } else {
      return;
    }
    const distance =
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
      distance,
      fovDeg,
      canvasHeightPx: canvasH,
      textureAspect: BANNER_PLAQUE_ASPECT,
      targetScreenHeightPx: BANNER_PLAQUE_TARGET_SCREEN_PX,
      minWorldHeight: BANNER_PLAQUE_MIN_WORLD_H,
      maxWorldHeight: BANNER_PLAQUE_MAX_WORLD_H,
      maxWorldWidth: BANNER_PLAQUE_MAX_WORLD_W,
    });
    if (sprite.scale && typeof sprite.scale.set === 'function') {
      sprite.scale.set(w, h, 1);
    }
  });

  return (
    <sprite ref={spriteRef} position={position} scale={[5.32, 1.35, 1]} name="floor-function-plaque">
      <spriteMaterial ref={matRef} transparent opacity={0.98} depthWrite={false} />
    </sprite>
  );
}

function resolveRoomStatusKind(
  detail: RoomMapDetail,
  buildingViewOnly: boolean,
): FloorRoomStatusKind {
  if (detail.viewOnly || detail.room.viewOnly || buildingViewOnly) {
    return 'view-only';
  }
  const totalPorts = detail.desks.reduce((acc, d) => acc + d.totalPorts, 0);
  const freePorts = detail.desks.reduce((acc, d) => acc + d.freePorts, 0);
  if (totalPorts <= 0) {
    return 'no-outlet';
  }
  if (freePorts > 0) {
    return 'available';
  }
  const hasOperational = detail.desks.some((d) => d.hasOutlet && d.status !== 'MAINTENANCE');
  return hasOperational ? 'in-use' : 'maintenance';
}

function computeFloorPlacements(
  rooms: readonly RoomMapDetail[],
  buildingViewOnly: boolean,
): readonly RoomBayPlacement[] {
  if (rooms.length === 0) {
    return [];
  }
  const layout = computeFloorGridLayout(rooms.length);

  return rooms.map((detail, idx) => {
    const coords = getFloorRowPlacementCoords(layout, idx, rooms.length);
    const freePorts = detail.desks.reduce((acc, d) => acc + d.freePorts, 0);
    const totalPorts = detail.desks.reduce((acc, d) => acc + d.totalPorts, 0);

    return {
      detail,
      x: coords.x,
      z: coords.z,
      width: ROOM_BAY_WIDTH,
      depth: ROOM_BAY_DEPTH,
      corridorSign: coords.corridorSign,
      freePorts,
      totalPorts,
      statusKind: resolveRoomStatusKind(detail, buildingViewOnly),
    };
  });
}

export function FloorPlanWorld3D({
  buildingCode,
  floorNumber = 1,
  rooms,
  onSelectRoom,
  highlightedRoomCode = null,
  onRoomHover,
  floorFunctionLabel = null,
  viewOnly = false,
  palette,
  reducedMotion,
  includeLighting = true,
  onInvalidate,
}: FloorPlanWorld3DProps) {
  const { t } = useI18n();
  const [localHoveredRoomCode, setLocalHoveredRoomCode] = useState<string | null>(null);
  const effectiveHoveredRoom = highlightedRoomCode ?? localHoveredRoomCode;

  const highlightResources = useMemo(() => {
    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const rimMat = new THREE.MeshBasicMaterial({
      color: palette.focusRing,
    });
    return {
      unitBoxGeo,
      rimMat,
      dispose: () => {
        unitBoxGeo.dispose();
        rimMat.dispose();
      },
    };
  }, [palette.focusRing]);

  useEffect(() => {
    return () => {
      highlightResources.dispose();
    };
  }, [highlightResources]);

  useEffect(() => {
    onInvalidate?.();
  }, [effectiveHoveredRoom, onInvalidate]);

  const layout = useMemo(() => computeFloorGridLayout(rooms.length), [rooms.length]);
  const placements = useMemo(
    () => computeFloorPlacements(rooms, viewOnly),
    [rooms, viewOnly],
  );
  const { spanWidth, spanDepth } = layout;

  const roomStatusCapacity = Math.max(4, placements.length);

  const corridorPlinthRef = useRef<THREE.Mesh>(null);
  const terrazzoFloorsRef = useRef<THREE.Mesh>(null);
  const baseboardsRef = useRef<THREE.Mesh>(null);
  const wallsRef = useRef<THREE.Mesh>(null);
  const trimsRef = useRef<THREE.Mesh>(null);
  const mullionsRef = useRef<THREE.Mesh>(null);
  const windowGlassRef = useRef<THREE.Mesh>(null);
  const woodArchRef = useRef<THREE.Mesh>(null);
  const stairCoreRef = useRef<THREE.Mesh>(null);
  const conduitsRef = useRef<THREE.Mesh>(null);
  const doorSwingsRef = useRef<THREE.Mesh>(null);

  const floorPlateGroupRef = useRef<THREE.Group>(null);
  const siblingGhostUpperMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const siblingGhostLowerMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const siblingGhostUpperRef = useRef<THREE.Mesh>(null);
  const siblingGhostLowerRef = useRef<THREE.Mesh>(null);
  const enterProgressRef = useRef<number>(reducedMotion ? 1 : 0);

  useEffect(() => {
    enterProgressRef.current = reducedMotion ? 1 : 0;
    onInvalidate?.();
  }, [buildingCode, floorNumber, onInvalidate, reducedMotion]);

  useFrame((_state, delta) => {
    if (reducedMotion || enterProgressRef.current >= 1) {
      if (floorPlateGroupRef.current?.position) {
        floorPlateGroupRef.current.position.y = 0;
      }
      if (siblingGhostUpperRef.current) {
        siblingGhostUpperRef.current.visible = false;
      }
      if (siblingGhostLowerRef.current) {
        siblingGhostLowerRef.current.visible = false;
      }
      return;
    }

    enterProgressRef.current = Math.min(
      1,
      enterProgressRef.current + Math.min(0.05, delta) / FLOOR_ENTER_DURATION_SEC,
    );
    const tNorm = enterProgressRef.current;
    const eased = 1 - Math.pow(1 - tNorm, 3);
    if (floorPlateGroupRef.current?.position) {
      floorPlateGroupRef.current.position.y = (1 - eased) * -0.45;
    }
    const ghostOpacity = (1 - eased) * 0.24;
    const ghostShift = eased * 2.2;
    if (siblingGhostUpperRef.current?.position && siblingGhostUpperMatRef.current) {
      siblingGhostUpperRef.current.visible = ghostOpacity > 0.01;
      siblingGhostUpperRef.current.position.y = 1.6 + ghostShift;
      siblingGhostUpperMatRef.current.opacity = ghostOpacity;
    }
    if (siblingGhostLowerRef.current?.position && siblingGhostLowerMatRef.current) {
      siblingGhostLowerRef.current.visible = ghostOpacity > 0.01;
      siblingGhostLowerRef.current.position.y = -1.6 - ghostShift;
      siblingGhostLowerMatRef.current.opacity = ghostOpacity;
    }
    onInvalidate?.();
  });

  // Room-level 4-channel status markers only (zero individual desks at Level 3 Floor Focus)
  const availPinsInstRef = useRef<THREE.InstancedMesh>(null);
  const inUseDiamondsInstRef = useRef<THREE.InstancedMesh>(null);
  const maintConesInstRef = useRef<THREE.InstancedMesh>(null);
  const noOutletBarsInstRef = useRef<THREE.InstancedMesh>(null);
  const viewOnlyRingsInstRef = useRef<THREE.InstancedMesh>(null);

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
    const stairCoreParts: THREE.BufferGeometry[] = [];
    const conduitParts: THREE.BufferGeometry[] = [];
    const doorSwingParts: THREE.BufferGeometry[] = [];

    // Shared corridor stone slab(s) + stairwell/elevator core + central corridor power trunk
    const corridorSlabD = rooms.length <= 3 ? 2.4 : CORRIDOR_GAP_Z + 0.4;
    corridorParts.push(makeNonIndexedBox(spanWidth, 0.08, spanDepth, 0, -0.04, 0));
    for (const corridorSlabZ of layout.corridorZs) {
      corridorParts.push(makeNonIndexedBox(spanWidth - 0.6, 0.025, corridorSlabD, 0, 0.012, corridorSlabZ));
      if (!viewOnly) {
        conduitParts.push(makeNonIndexedBox(spanWidth - 1.6, 0.03, 0.08, 0, 0.03, corridorSlabZ));
      }
    }

    // Stairwell & elevator core silhouette on the west corridor bay
    const coreX = -spanWidth * 0.5 + 0.95;
    const coreZ = layout.corridorZs[0] ?? 0;
    stairCoreParts.push(makeNonIndexedBox(1.35, WALL_HEIGHT * 0.92, 1.85, coreX, WALL_HEIGHT * 0.46, coreZ));
    trimParts.push(makeNonIndexedBox(1.45, 0.08, 1.95, coreX, WALL_HEIGHT * 0.92 + 0.04, coreZ));
    for (let stepIdx = 0; stepIdx < 4; stepIdx += 1) {
      stairCoreParts.push(
        makeNonIndexedBox(
          0.95,
          0.14,
          0.22,
          coreX,
          0.08 + stepIdx * 0.14,
          coreZ - 0.45 + stepIdx * 0.24,
        ),
      );
    }

    for (const placement of placements) {
      const { detail, x: rx, z: rz, width, depth, corridorSign, statusKind } = placement;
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

      // Concealed corridor wall power conduit strip (PowerLink buildings only)
      if (statusKind !== 'view-only') {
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
    const stairCoreGeo = mergeGeometryList(stairCoreParts);
    const conduitsGeo = mergeGeometryList(conduitParts);
    const doorSwingsGeo = mergeGeometryList(doorSwingParts);

    // Room-level 4-channel color-blind status marker geometries (no individual desks)
    const availPinGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.16, 16);
    const inUseDiamondGeo = new THREE.BoxGeometry(0.38, 0.24, 0.38);
    const maintConeGeo = new THREE.ConeGeometry(0.26, 0.42, 3);
    const noOutletBarGeo = new THREE.BoxGeometry(0.46, 0.09, 0.14);
    const viewOnlyRingGeo = new THREE.RingGeometry(0.22, 0.34, 24);
    viewOnlyRingGeo.rotateX(-Math.PI / 2);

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
    const stairCoreMat = new THREE.MeshStandardMaterial({
      color: archPalette.parapet,
      roughness: 0.72,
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
    const viewOnlyRingMat = new THREE.MeshBasicMaterial({
      color: palette.borderStrong,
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
    const stairCoreMesh = stairCoreRef.current;
    const conduitsMesh = conduitsRef.current;
    const doorSwingsMesh = doorSwingsRef.current;

    const availPinsInst = availPinsInstRef.current;
    const inUseDiamondsInst = inUseDiamondsInstRef.current;
    const maintConesInst = maintConesInstRef.current;
    const noOutletBarsInst = noOutletBarsInstRef.current;
    const viewOnlyRingsInst = viewOnlyRingsInstRef.current;

    assignMeshResource(corridorPlinthMesh, corridorPlinthGeo, corridorMat);
    assignMeshResource(terrazzoFloorsMesh, terrazzoFloorsGeo, terrazzoMat);
    assignMeshResource(baseboardsMesh, baseboardsGeo, baseboardMat);
    assignMeshResource(wallsMesh, wallsGeo, wallMat);
    assignMeshResource(trimsMesh, trimsGeo, trimMat);
    assignMeshResource(mullionsMesh, mullionsGeo, mullionMat);
    assignMeshResource(windowGlassMesh, windowGlassGeo, windowGlassMat);
    assignMeshResource(woodArchMesh, woodArchGeo, woodArchMat);
    assignMeshResource(stairCoreMesh, stairCoreGeo, stairCoreMat);
    assignMeshResource(conduitsMesh, conduitsGeo, conduitMat);
    assignMeshResource(doorSwingsMesh, doorSwingsGeo, doorSwingMat);

    const availMatrices: THREE.Matrix4[] = [];
    const inUseMatrices: THREE.Matrix4[] = [];
    const maintMatrices: THREE.Matrix4[] = [];
    const noOutletMatrices: THREE.Matrix4[] = [];
    const viewOnlyMatrices: THREE.Matrix4[] = [];

    const dummy = new THREE.Object3D();
    const pushMarkerTransform = (
      target: THREE.Matrix4[],
      px: number,
      py: number,
      pz: number,
      ry = 0,
    ): void => {
      dummy.position.set(px, py, pz);
      dummy.rotation.set(0, ry, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      target.push(dummy.matrix.clone());
    };

    for (const placement of placements) {
      const markerY = 0.24;
      if (placement.statusKind === 'available') {
        pushMarkerTransform(availMatrices, placement.x, markerY, placement.z);
      } else if (placement.statusKind === 'in-use') {
        pushMarkerTransform(inUseMatrices, placement.x, markerY + 0.04, placement.z, Math.PI / 4);
      } else if (placement.statusKind === 'maintenance') {
        pushMarkerTransform(maintMatrices, placement.x, markerY + 0.08, placement.z);
      } else if (placement.statusKind === 'view-only') {
        pushMarkerTransform(viewOnlyMatrices, placement.x, 0.11, placement.z);
      } else {
        pushMarkerTransform(noOutletMatrices, placement.x, 0.15, placement.z);
      }
    }

    populateInstancedMesh(availPinsInst, availPinGeo, availPinMat, availMatrices);
    populateInstancedMesh(inUseDiamondsInst, inUseDiamondGeo, inUseDiamondMat, inUseMatrices);
    populateInstancedMesh(maintConesInst, maintConeGeo, maintConeMat, maintMatrices);
    populateInstancedMesh(noOutletBarsInst, noOutletBarGeo, noOutletBarMat, noOutletMatrices);
    populateInstancedMesh(viewOnlyRingsInst, viewOnlyRingGeo, viewOnlyRingMat, viewOnlyMatrices);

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
      stairCoreGeo,
      conduitsGeo,
      doorSwingsGeo,
      availPinGeo,
      inUseDiamondGeo,
      maintConeGeo,
      noOutletBarGeo,
      viewOnlyRingGeo,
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
      stairCoreMat,
      conduitMat,
      doorSwingMat,
      availPinMat,
      inUseDiamondMat,
      maintConeMat,
      noOutletBarMat,
      viewOnlyRingMat,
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
      resetMeshPlaceholder(stairCoreMesh);
      resetMeshPlaceholder(conduitsMesh);
      resetMeshPlaceholder(doorSwingsMesh);

      resetMeshPlaceholder(availPinsInst);
      resetMeshPlaceholder(inUseDiamondsInst);
      resetMeshPlaceholder(maintConesInst);
      resetMeshPlaceholder(noOutletBarsInst);
      resetMeshPlaceholder(viewOnlyRingsInst);

      for (const geo of staticGeos) {
        geo?.dispose();
      }
      for (const mat of staticMats) {
        mat.dispose();
      }
      textures.dispose();
    };
  }, [
    buildingCode,
    layout.corridorZs,
    onInvalidate,
    palette,
    placements,
    rooms.length,
    spanDepth,
    spanWidth,
    viewOnly,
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

      {/* Sibling floor silhouettes that fade/separate vertically during <= 450ms floor transition */}
      <mesh
        ref={siblingGhostUpperRef}
        position={[0, 1.6, 0]}
        visible={false}
        name="floor-sibling-ghost-upper"
      >
        <boxGeometry args={[spanWidth * 0.94, 0.14, spanDepth * 0.94]} />
        <meshBasicMaterial
          ref={siblingGhostUpperMatRef}
          color={palette.borderStrong}
          transparent
          opacity={0}
          depthWrite={false}
        />
      </mesh>
      <mesh
        ref={siblingGhostLowerRef}
        position={[0, -1.6, 0]}
        visible={false}
        name="floor-sibling-ghost-lower"
      >
        <boxGeometry args={[spanWidth * 0.94, 0.14, spanDepth * 0.94]} />
        <meshBasicMaterial
          ref={siblingGhostLowerMatRef}
          color={palette.borderStrong}
          transparent
          opacity={0}
          depthWrite={false}
        />
      </mesh>

      <group ref={floorPlateGroupRef} name={`floor-plate-isolated-${floorNumber}`}>
        {/* Merged Architectural Floor, Corridor & Stair/Elevator Core Meshes (Zero individual desks) */}
        <mesh ref={corridorPlinthRef} receiveShadow />
        <mesh ref={terrazzoFloorsRef} receiveShadow />
        <mesh ref={baseboardsRef} receiveShadow />
        <mesh ref={wallsRef} castShadow receiveShadow />
        <mesh ref={trimsRef} />
        <mesh ref={mullionsRef} />
        <mesh ref={windowGlassRef} />
        <mesh ref={woodArchRef} castShadow receiveShadow />
        <mesh ref={stairCoreRef} castShadow receiveShadow name="floor-stair-core" />
        <mesh ref={conduitsRef} />
        <mesh ref={doorSwingsRef} />

        {/* Room-Level 4-Channel Status Markers (one marker per room bay) */}
        <instancedMesh
          key={`room-avail-${roomStatusCapacity}`}
          ref={availPinsInstRef}
          args={[undefined, undefined, roomStatusCapacity]}
        />
        <instancedMesh
          key={`room-inuse-${roomStatusCapacity}`}
          ref={inUseDiamondsInstRef}
          args={[undefined, undefined, roomStatusCapacity]}
        />
        <instancedMesh
          key={`room-maint-${roomStatusCapacity}`}
          ref={maintConesInstRef}
          args={[undefined, undefined, roomStatusCapacity]}
        />
        <instancedMesh
          key={`room-noout-${roomStatusCapacity}`}
          ref={noOutletBarsInstRef}
          args={[undefined, undefined, roomStatusCapacity]}
        />
        <instancedMesh
          key={`room-viewonly-${roomStatusCapacity}`}
          ref={viewOnlyRingsInstRef}
          args={[undefined, undefined, roomStatusCapacity]}
        />

        {floorFunctionLabel && (
          <FloorBannerPlaque
            title={`${buildingCode} · ${t.spatial.controls.floorOption(floorNumber)}`}
            subtitle=""
            position={computeFloorBannerPosition(layout)}
            palette={palette}
            onInvalidate={onInvalidate}
          />
        )}

        {/* Interactive Room Hit Targets & Upright Camera-Facing Sprite Plaques */}
        {placements.map((placement) => {
          const roomCode = placement.detail.room.code;
          const isHovered = effectiveHoveredRoom === roomCode;
          const [plaqueX, plaqueY, plaqueZ] = computeFloorRoomPlaquePosition(
            placement.x,
            placement.z,
            placement.corridorSign,
          );
          const subtitleLabel =
            placement.statusKind === 'view-only'
              ? ''
              : `${placement.freePorts}/${placement.totalPorts}`;

          return (
            <group key={roomCode} name={`floor-room-bay-${roomCode}`}>
              <mesh
                position={[placement.x, isHovered ? 0.17 : 0.14, placement.z]}
                rotation={[-Math.PI / 2, 0, 0]}
                onClick={(event: ThreeEvent<MouseEvent>) => {
                  event.stopPropagation();
                  onSelectRoom(roomCode);
                }}
                onPointerOver={(event: ThreeEvent<PointerEvent>) => {
                  event.stopPropagation();
                  setLocalHoveredRoomCode(roomCode);
                  onRoomHover?.(roomCode);
                  if (typeof document !== 'undefined') {
                    document.body.style.cursor = 'pointer';
                  }
                  onInvalidate?.();
                }}
                onPointerOut={() => {
                  setLocalHoveredRoomCode((prev) => (prev === roomCode ? null : prev));
                  onRoomHover?.(null);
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
                  opacity={isHovered ? 0.42 : 0}
                  depthWrite={false}
                />
              </mesh>

              {isHovered && (
                <group name={`floor-room-highlight-${roomCode}`}>
                  <mesh
                    position={[placement.x, 0.21, placement.z - placement.depth * 0.5 + 0.11]}
                    scale={[placement.width + 0.22, 0.14, 0.22]}
                    geometry={highlightResources.unitBoxGeo}
                    material={highlightResources.rimMat}
                  />
                  <mesh
                    position={[placement.x, 0.21, placement.z + placement.depth * 0.5 - 0.11]}
                    scale={[placement.width + 0.22, 0.14, 0.22]}
                    geometry={highlightResources.unitBoxGeo}
                    material={highlightResources.rimMat}
                  />
                  <mesh
                    position={[placement.x - placement.width * 0.5 + 0.11, 0.21, placement.z]}
                    scale={[0.22, 0.14, placement.depth + 0.22]}
                    geometry={highlightResources.unitBoxGeo}
                    material={highlightResources.rimMat}
                  />
                  <mesh
                    position={[placement.x + placement.width * 0.5 - 0.11, 0.21, placement.z]}
                    scale={[0.22, 0.14, placement.depth + 0.22]}
                    geometry={highlightResources.unitBoxGeo}
                    material={highlightResources.rimMat}
                  />
                </group>
              )}

              <FloorRoomPlaque
                roomCode={roomCode}
                corridorSign={placement.corridorSign}
                subtitleLabel={subtitleLabel}
                statusKind={placement.statusKind}
                isHovered={isHovered}
                position={[plaqueX, plaqueY, plaqueZ]}
                palette={palette}
                onSelectRoom={onSelectRoom}
                onHoverChange={(nextHovered) => {
                  setLocalHoveredRoomCode((prev) =>
                    nextHovered ? roomCode : prev === roomCode ? null : prev,
                  );
                  onRoomHover?.(nextHovered ? roomCode : null);
                  if (typeof document !== 'undefined') {
                    document.body.style.cursor = nextHovered ? 'pointer' : 'auto';
                  }
                }}
                onInvalidate={onInvalidate}
              />
            </group>
          );
        })}
      </group>
    </group>
  );
}

export function DrawCallReporter({ hostRef }: { readonly hostRef: RefObject<HTMLDivElement | null> }) {
  useFrame((state) => {
    // Schedule right after useFrame so gl.render() completes under frameloop="demand" before reading gl.info.render.
    queueMicrotask(() => {
      const hostEl = hostRef.current;
      const calls = state?.gl?.info?.render?.calls;
      const triangles = state?.gl?.info?.render?.triangles;
      if (hostEl && typeof calls === 'number') {
        hostEl.setAttribute('data-draw-calls', String(calls));
      }
      if (hostEl && typeof triangles === 'number') {
        hostEl.setAttribute('data-triangles', String(triangles));
      }
    });
  });
  return null;
}

function FloorPlanWorldConnector({
  buildingCode,
  floorNumber,
  rooms,
  onSelectRoom,
  highlightedRoomCode,
  onRoomHover,
  floorFunctionLabel,
  viewOnly,
  palette,
  reducedMotion,
}: Omit<FloorPlanWorld3DProps, 'onInvalidate'>) {
  const { invalidate } = useThree();
  return (
    <FloorPlanWorld3D
      buildingCode={buildingCode}
      floorNumber={floorNumber}
      rooms={rooms}
      onSelectRoom={onSelectRoom}
      highlightedRoomCode={highlightedRoomCode}
      onRoomHover={onRoomHover}
      floorFunctionLabel={floorFunctionLabel}
      viewOnly={viewOnly}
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
      minDistance={4}
      maxDistance={maxDistance}
    />
  );
}

export default function FloorPlan3DScene({
  buildingCode,
  floorNumber,
  rooms,
  onSelectRoom,
  highlightedRoomCode = null,
  onRoomHover,
  floorFunctionLabel = null,
  viewOnly = false,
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

  const camDist = Math.max(11, floorLayout.spanWidth * 0.62, floorLayout.spanDepth * 0.68);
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
        camera={{ position: [0, camDist * 0.85, camDist * 0.64], fov: 40, near: 0.5, far: 250 }}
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
          floorNumber={floorNumber}
          rooms={rooms}
          onSelectRoom={onSelectRoom}
          highlightedRoomCode={highlightedRoomCode}
          onRoomHover={onRoomHover}
          floorFunctionLabel={floorFunctionLabel}
          viewOnly={viewOnly}
          palette={palette}
          reducedMotion={reducedMotion}
        />
        <FloorPlanControls reducedMotion={reducedMotion} maxDistance={maxCameraDistance} />
      </Canvas>
    </div>
  );
}
