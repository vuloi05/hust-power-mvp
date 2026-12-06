export interface ScreenBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface ProjectedBuildingAnchor {
  readonly code: string;
  readonly powerLinkEnabled: boolean;
  readonly availablePortsCount: number;
  readonly isSelected: boolean;
  readonly visible: boolean;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly buildingBox: ScreenBox;
}

export interface PlacedCampusLabel {
  readonly code: string;
  readonly powerLinkEnabled: boolean;
  readonly availablePortsCount: number;
  readonly isSelected: boolean;
  readonly centerX: number;
  readonly centerY: number;
  readonly width: number;
  readonly height: number;
  readonly box: ScreenBox;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly leaderStartX: number;
  readonly leaderStartY: number;
}

export interface CampusLabelLayoutResult {
  readonly placed: readonly PlacedCampusLabel[];
  readonly omittedCodes: readonly string[];
}

const LANDMARK_PRIORITY_ORDER: Readonly<Record<string, number>> = {
  D9: 1,
  TQB: 2,
  D4: 3,
  TC: 4,
  C1: 5,
  C7: 6,
  D8: 7,
  B1: 8,
  D3: 9,
  'D3-5': 10,
  D5: 11,
  D6: 12,
  D7: 13,
  C2: 14,
};

const VIEWPORT_PADDING_PX = 6;
const PILL_CLEARANCE_PX = 5;
const OWN_BUILDING_GAP_PX = 4;
const ROOF_OFFSET_GAP_PX = 10;

export function boxesOverlap(a: ScreenBox, b: ScreenBox, padding = 0): boolean {
  return (
    a.x0 < b.x1 + padding &&
    a.x1 + padding > b.x0 &&
    a.y0 < b.y1 + padding &&
    a.y1 + padding > b.y0
  );
}

function pointInBox(x: number, y: number, box: ScreenBox, padding = 0): boolean {
  return (
    x >= box.x0 - padding &&
    x <= box.x1 + padding &&
    y >= box.y0 - padding &&
    y <= box.y1 + padding
  );
}

function orientation(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function onSegment(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  px: number,
  py: number,
): boolean {
  return (
    px >= Math.min(ax, bx) - 1e-6 &&
    px <= Math.max(ax, bx) + 1e-6 &&
    py >= Math.min(ay, by) - 1e-6 &&
    py <= Math.max(ay, by) + 1e-6
  );
}

export function segmentsIntersect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  x4: number,
  y4: number,
): boolean {
  if (
    Math.max(x1, x2) < Math.min(x3, x4) ||
    Math.max(x3, x4) < Math.min(x1, x2) ||
    Math.max(y1, y2) < Math.min(y3, y4) ||
    Math.max(y3, y4) < Math.min(y1, y2)
  ) {
    return false;
  }
  const o1 = orientation(x1, y1, x2, y2, x3, y3);
  const o2 = orientation(x1, y1, x2, y2, x4, y4);
  const o3 = orientation(x3, y3, x4, y4, x1, y1);
  const o4 = orientation(x3, y3, x4, y4, x2, y2);

  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) {
    return true;
  }
  if (Math.abs(o1) < 1e-6 && onSegment(x1, y1, x2, y2, x3, y3)) {
    return true;
  }
  if (Math.abs(o2) < 1e-6 && onSegment(x1, y1, x2, y2, x4, y4)) {
    return true;
  }
  if (Math.abs(o3) < 1e-6 && onSegment(x3, y3, x4, y4, x1, y1)) {
    return true;
  }
  if (Math.abs(o4) < 1e-6 && onSegment(x3, y3, x4, y4, x2, y2)) {
    return true;
  }
  return false;
}

export function segmentIntersectsBox(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  box: ScreenBox,
  padding = 0,
): boolean {
  if (pointInBox(x1, y1, box, padding) || pointInBox(x2, y2, box, padding)) {
    return true;
  }
  const bx0 = box.x0 - padding;
  const by0 = box.y0 - padding;
  const bx1 = box.x1 + padding;
  const by1 = box.y1 + padding;
  return (
    segmentsIntersect(x1, y1, x2, y2, bx0, by0, bx1, by0) ||
    segmentsIntersect(x1, y1, x2, y2, bx1, by0, bx1, by1) ||
    segmentsIntersect(x1, y1, x2, y2, bx1, by1, bx0, by1) ||
    segmentsIntersect(x1, y1, x2, y2, bx0, by1, bx0, by0)
  );
}

function estimatePillSize(
  anchor: ProjectedBuildingAnchor,
  viewportWidth: number,
): { readonly width: number; readonly height: number } {
  const isCompactViewport = viewportWidth < 640;
  const codeWidth = anchor.code.length * (isCompactViewport ? 7.2 : 8.2);
  if (anchor.powerLinkEnabled) {
    const portsText = `${anchor.availablePortsCount}p`;
    const portsWidth = portsText.length * (isCompactViewport ? 6.6 : 7.4);
    return {
      width: Math.round(Math.max(isCompactViewport ? 60 : 68, codeWidth + portsWidth + (isCompactViewport ? 22 : 28))),
      height: isCompactViewport ? 24 : 26,
    };
  }
  return {
    width: Math.round(Math.max(isCompactViewport ? 32 : 36, codeWidth + (isCompactViewport ? 14 : 18))),
    height: isCompactViewport ? 20 : 22,
  };
}

function clampBoxCenter(
  cx: number,
  cy: number,
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number,
): { readonly cx: number; readonly cy: number } {
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const minX = VIEWPORT_PADDING_PX + halfW;
  const maxX = Math.max(minX, viewportWidth - VIEWPORT_PADDING_PX - halfW);
  const minY = VIEWPORT_PADDING_PX + halfH;
  const maxY = Math.max(minY, viewportHeight - VIEWPORT_PADDING_PX - halfH);
  return {
    cx: Math.min(maxX, Math.max(minX, cx)),
    cy: Math.min(maxY, Math.max(minY, cy)),
  };
}

function makeBox(cx: number, cy: number, width: number, height: number): ScreenBox {
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  return {
    x0: cx - halfW,
    y0: cy - halfH,
    x1: cx + halfW,
    y1: cy + halfH,
  };
}

function computeLeaderStart(
  box: ScreenBox,
  cx: number,
  cy: number,
  anchorX: number,
  anchorY: number,
): { readonly x: number; readonly y: number } {
  if (box.y1 <= anchorY - 2) {
    return { x: Math.min(box.x1 - 4, Math.max(box.x0 + 4, anchorX)), y: box.y1 };
  }
  if (box.y0 >= anchorY + 2) {
    return { x: Math.min(box.x1 - 4, Math.max(box.x0 + 4, anchorX)), y: box.y0 };
  }
  if (box.x1 <= anchorX) {
    return { x: box.x1, y: cy };
  }
  if (box.x0 >= anchorX) {
    return { x: box.x0, y: cy };
  }
  return { x: cx, y: box.y1 };
}

function priorityScore(anchor: ProjectedBuildingAnchor): number {
  if (anchor.isSelected) {
    return -1000;
  }
  if (anchor.powerLinkEnabled) {
    return (LANDMARK_PRIORITY_ORDER[anchor.code] ?? 20) - 100;
  }
  return LANDMARK_PRIORITY_ORDER[anchor.code] ?? 50;
}

export function resolveCampusLabelLayout(
  anchors: readonly ProjectedBuildingAnchor[],
  viewportWidth: number,
  viewportHeight: number,
  obstacleBoxes: readonly ScreenBox[] = [],
): CampusLabelLayoutResult {
  if (viewportWidth <= 0 || viewportHeight <= 0 || anchors.length === 0) {
    return { placed: [], omittedCodes: anchors.map((item) => item.code) };
  }

  const ordered = [...anchors].sort((a, b) => {
    const diff = priorityScore(a) - priorityScore(b);
    if (diff !== 0) {
      return diff;
    }
    return a.anchorY - b.anchorY;
  });

  const allBuildingBoxes = anchors
    .filter((item) => item.visible)
    .map((item) => ({ code: item.code, box: item.buildingBox }));

  const placed: PlacedCampusLabel[] = [];
  const omittedCodes: string[] = [];

  for (const anchor of ordered) {
    if (!anchor.visible) {
      omittedCodes.push(anchor.code);
      continue;
    }

    const { width, height } = estimatePillSize(anchor, viewportWidth);
    const halfW = width * 0.5;
    const halfH = height * 0.5;
    const roofTopY = Math.min(anchor.anchorY, anchor.buildingBox.y0);
    const roofBotY = anchor.buildingBox.y1;
    const baseAboveY = roofTopY - ROOF_OFFSET_GAP_PX - halfH;
    const belowY = roofBotY + ROOF_OFFSET_GAP_PX + halfH;
    const leftX = anchor.buildingBox.x0 - OWN_BUILDING_GAP_PX - 6 - halfW;
    const rightX = anchor.buildingBox.x1 + OWN_BUILDING_GAP_PX + 6 + halfW;

    const candidates: Array<{ cx: number; cy: number }> = [];
    const horizontalOffsets = [0, -24, 24, -48, 48, -76, 76, -108, 108];

    // Tight skyward ring (tier 0..1)
    for (const tier of [0, 1]) {
      const cy = baseAboveY - tier * (height + 8);
      for (const dx of horizontalOffsets) {
        candidates.push({ cx: anchor.anchorX + dx, cy });
      }
    }

    // Tight below-footprint ring (ideal for southern campus lawns like D9 / TC)
    for (const dx of [0, -24, 24, -48, 48, -76, 76, -108, 108]) {
      candidates.push({ cx: anchor.anchorX + dx, cy: belowY });
    }

    // Tight lateral flanks cleanly outside buildingBox [x0..x1]
    for (const dy of [0, -height * 0.85, height * 0.85, -height * 1.8, height * 1.8]) {
      candidates.push({ cx: leftX, cy: anchor.anchorY + dy });
      candidates.push({ cx: rightX, cy: anchor.anchorY + dy });
      candidates.push({ cx: leftX - width * 0.65, cy: anchor.anchorY + dy });
      candidates.push({ cx: rightX + width * 0.65, cy: anchor.anchorY + dy });
    }

    // Extended skyward & below fallback tiers
    for (const tier of [2, 3]) {
      const cy = baseAboveY - tier * (height + 8);
      for (const dx of horizontalOffsets) {
        candidates.push({ cx: anchor.anchorX + dx, cy });
      }
    }
    for (const tier of [1, 2]) {
      const cy = belowY + tier * (height + 8);
      for (const dx of [0, -16, 16, -34, 34, -68, 68]) {
        candidates.push({ cx: anchor.anchorX + dx, cy });
      }
    }

    let bestCandidate: {
      readonly cx: number;
      readonly cy: number;
      readonly box: ScreenBox;
      readonly score: number;
    } | null = null;

    for (const raw of candidates) {
      const clamped = clampBoxCenter(
        raw.cx,
        raw.cy,
        width,
        height,
        viewportWidth,
        viewportHeight,
      );
      const roundedCx = Math.round(clamped.cx);
      const roundedCy = Math.round(clamped.cy);
      const candidateBox = makeBox(roundedCx, roundedCy, width, height);

      // Hard invariant 1: never cover own building AABB
      if (boxesOverlap(candidateBox, anchor.buildingBox, OWN_BUILDING_GAP_PX)) {
        continue;
      }

      // Hard invariant 2: zero overlap with any higher-priority placed pill
      const collidesPlaced = placed.some((existing) =>
        boxesOverlap(candidateBox, existing.box, PILL_CLEARANCE_PX),
      );
      if (collidesPlaced) {
        continue;
      }

      const leaderStart = computeLeaderStart(
        candidateBox,
        roundedCx,
        roundedCy,
        anchor.anchorX,
        anchor.anchorY,
      );

      // Soft penalty for overlapping other buildings' boxes or crossing them with leader lines
      let otherBuildingOverlapCount = 0;
      let otherBuildingLeaderCrossings = 0;
      for (const other of allBuildingBoxes) {
        if (other.code === anchor.code) {
          continue;
        }
        if (boxesOverlap(candidateBox, other.box, 1)) {
          otherBuildingOverlapCount += 1;
        }
        if (
          segmentIntersectsBox(
            leaderStart.x,
            leaderStart.y,
            anchor.anchorX,
            anchor.anchorY,
            other.box,
            0,
          )
        ) {
          otherBuildingLeaderCrossings += 1;
        }
      }

      // Soft penalty for crossing already-placed leader lines or sitting on them
      let placedLeaderCrossings = 0;
      let placedLeaderOverlapCount = 0;
      for (const existing of placed) {
        if (
          segmentsIntersect(
            leaderStart.x,
            leaderStart.y,
            anchor.anchorX,
            anchor.anchorY,
            existing.leaderStartX,
            existing.leaderStartY,
            existing.anchorX,
            existing.anchorY,
          )
        ) {
          placedLeaderCrossings += 1;
        }
        if (
          segmentIntersectsBox(
            existing.leaderStartX,
            existing.leaderStartY,
            existing.anchorX,
            existing.anchorY,
            candidateBox,
            2,
          )
        ) {
          placedLeaderOverlapCount += 1;
        }
      }

      // Soft penalty for overlapping or crossing landmark obstacles (e.g. Ho Tien pond)
      let obstacleBoxOverlaps = 0;
      let obstacleLeaderCrossings = 0;
      for (const obstacle of obstacleBoxes) {
        if (boxesOverlap(candidateBox, obstacle, 1)) {
          obstacleBoxOverlaps += 1;
        }
        if (
          segmentIntersectsBox(
            leaderStart.x,
            leaderStart.y,
            anchor.anchorX,
            anchor.anchorY,
            obstacle,
            0,
          )
        ) {
          obstacleLeaderCrossings += 1;
        }
      }

      const leaderDist = Math.hypot(
        leaderStart.x - anchor.anchorX,
        leaderStart.y - anchor.anchorY,
      );
      const placementBias =
        roundedCy <= roofTopY ? 0 : roundedCy >= roofBotY ? 8 : 10;

      const score =
        leaderDist +
        placementBias +
        otherBuildingOverlapCount * 180 +
        otherBuildingLeaderCrossings * 360 +
        placedLeaderCrossings * 420 +
        placedLeaderOverlapCount * 220 +
        obstacleBoxOverlaps * 90 +
        obstacleLeaderCrossings * 120;

      if (!bestCandidate || score < bestCandidate.score) {
        bestCandidate = {
          cx: roundedCx,
          cy: roundedCy,
          box: candidateBox,
          score,
        };
      }
    }

    if (!bestCandidate) {
      omittedCodes.push(anchor.code);
      continue;
    }

    const roundedBox = makeBox(
      bestCandidate.cx,
      bestCandidate.cy,
      width,
      height,
    );
    const leaderStart = computeLeaderStart(
      roundedBox,
      bestCandidate.cx,
      bestCandidate.cy,
      anchor.anchorX,
      anchor.anchorY,
    );

    placed.push({
      code: anchor.code,
      powerLinkEnabled: anchor.powerLinkEnabled,
      availablePortsCount: anchor.availablePortsCount,
      isSelected: anchor.isSelected,
      centerX: bestCandidate.cx,
      centerY: bestCandidate.cy,
      width,
      height,
      box: roundedBox,
      anchorX: Math.round(anchor.anchorX),
      anchorY: Math.round(anchor.anchorY),
      leaderStartX: Math.round(leaderStart.x),
      leaderStartY: Math.round(leaderStart.y),
    });
  }

  return { placed, omittedCodes };
}
