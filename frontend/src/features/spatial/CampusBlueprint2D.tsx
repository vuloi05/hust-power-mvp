import type { CSSProperties, ReactNode } from 'react';
import { pickLocalizedName, useI18n } from '../../i18n';
import type { CampusBuildingItem, CampusPolygon } from './contracts';
import {
  HUST_CAMPUS_BOUNDS,
  HUST_GATES,
  HUST_GATE_OPENINGS,
  HUST_LANDMARKS,
  HUST_PARKING_ZONES,
  HUST_PERIMETER_FENCE_SEGMENTS,
  HUST_SPORTS_COURTS,
  HUST_STREETS,
  HUST_TQB_PLAZA_CENTER,
  HUST_TQB_PLAZA_POLYGON,
  type CampusStreet,
} from './hustCampusLayout';

export interface CampusBlueprint2DProps {
  readonly zoomScale: number;
  readonly buildings: readonly CampusBuildingItem[];
  readonly selectedBuildingCode: string | null;
  readonly onSelectBuilding: (buildingCode: string) => void;
  readonly ariaLabel: string;
}

const MIN_X = HUST_CAMPUS_BOUNDS.minX;
const SPAN_X = HUST_CAMPUS_BOUNDS.maxX - HUST_CAMPUS_BOUNDS.minX;
const MIN_Z = HUST_CAMPUS_BOUNDS.minZ;
const SPAN_Z = HUST_CAMPUS_BOUNDS.maxZ - HUST_CAMPUS_BOUNDS.minZ;
const SVG_WIDTH = 850;
const SVG_HEIGHT = 800;

function toSvgX(x: number): number {
  return ((x - MIN_X) / SPAN_X) * SVG_WIDTH;
}

function toSvgY(z: number): number {
  return ((z - MIN_Z) / SPAN_Z) * SVG_HEIGHT;
}

function toSvgSpanX(size: number): number {
  return (size / SPAN_X) * SVG_WIDTH;
}

function toSvgSpanZ(size: number): number {
  return (size / SPAN_Z) * SVG_HEIGHT;
}

function toPercentX(x: number): string {
  return `${(((x - MIN_X) / SPAN_X) * 100).toFixed(2)}%`;
}

function toPercentZ(z: number): string {
  return `${(((z - MIN_Z) / SPAN_Z) * 100).toFixed(2)}%`;
}

function toSizePercentX(size: number): string {
  return `${((size / SPAN_X) * 100).toFixed(2)}%`;
}

function toSizePercentZ(size: number): string {
  return `${((size / SPAN_Z) * 100).toFixed(2)}%`;
}

function toSvgPolygonPoints(
  originX: number,
  originZ: number,
  polygon: CampusPolygon,
): string {
  return polygon
    .map(([dx, dz]) => `${toSvgX(originX + dx).toFixed(1)},${toSvgY(originZ + dz).toFixed(1)}`)
    .join(' ');
}

function renderStreetSvg(street: CampusStreet, label: string): ReactNode {
  const polyPoints = street.points
    .map(([x, z]) => `${toSvgX(x).toFixed(1)},${toSvgY(z).toFixed(1)}`)
    .join(' ');
  const strokeWidth = toSvgSpanX(street.width);

  let longestStart = street.points[0];
  let longestEnd = street.points[1] ?? street.points[0];
  let bestLen = -1;
  for (let i = 0; i < street.points.length - 1; i += 1) {
    const a = street.points[i];
    const b = street.points[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > bestLen) {
      bestLen = len;
      longestStart = a;
      longestEnd = b;
    }
  }

  const sx1 = toSvgX(longestStart[0]);
  const sy1 = toSvgY(longestStart[1]);
  const sx2 = toSvgX(longestEnd[0]);
  const sy2 = toSvgY(longestEnd[1]);
  const midX = (sx1 + sx2) * 0.5;
  const midY = (sy1 + sy2) * 0.5;
  let angleDeg = (Math.atan2(sy2 - sy1, sx2 - sx1) * 180) / Math.PI;
  if (angleDeg > 90) {
    angleDeg -= 180;
  } else if (angleDeg < -90) {
    angleDeg += 180;
  }
  const labelTransform =
    Math.abs(angleDeg) > 1.5
      ? `rotate(${angleDeg.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)})`
      : undefined;

  return (
    <g key={street.id} data-street-id={street.id}>
      <polyline
        points={polyPoints}
        fill="none"
        stroke="var(--pl-border-control)"
        strokeWidth={strokeWidth + 4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <polyline
        points={polyPoints}
        fill="none"
        stroke="var(--pl-bg-grid)"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <polyline
        points={polyPoints}
        fill="none"
        stroke="var(--pl-border-strong)"
        strokeWidth={1.5}
        strokeDasharray="10 8"
        strokeLinejoin="round"
      />
      <text
        x={midX}
        y={midY + 3.5}
        textAnchor="middle"
        transform={labelTransform}
        className="pl-bp-svg-street-label"
      >
        {label}
      </text>
    </g>
  );
}

function renderBuildingFootprint(
  building: CampusBuildingItem,
  isSelected: boolean,
): ReactNode {
  const cx = toSvgX(building.mapX);
  const cy = toSvgY(building.mapZ);
  const w = toSvgSpanX(building.footprintW);
  const d = toSvgSpanZ(building.footprintD);
  const x = cx - w * 0.5;
  const y = cy - d * 0.5;

  const fill = isSelected
    ? 'var(--pl-brand-subtle)'
    : building.powerLinkEnabled
      ? 'var(--pl-bg-surface)'
      : 'var(--pl-bg-subtle)';
  const stroke = isSelected
    ? 'var(--pl-focus-ring)'
    : building.powerLinkEnabled
      ? 'var(--pl-brand-primary)'
      : 'var(--pl-border-control)';
  const strokeWidth = building.powerLinkEnabled || isSelected ? 2.4 : 1.5;
  const strokeDasharray = building.powerLinkEnabled ? undefined : '5 3';

  if (building.footprintPolygon && building.footprintPolygon.length >= 3) {
    const basePoints = toSvgPolygonPoints(
      building.mapX,
      building.mapZ,
      building.footprintPolygon,
    );
    const towerParts = (building.parts ?? []).filter((part) => part.kind === 'tower');
    return (
      <g>
        <polygon
          points={basePoints}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeDasharray={strokeDasharray}
          strokeLinejoin="round"
        />
        {towerParts.map((tower) => (
          <polygon
            key={tower.id}
            points={toSvgPolygonPoints(building.mapX, building.mapZ, tower.polygon)}
            fill="var(--pl-status-powerbank-ready-bg)"
            fillOpacity={0.72}
            stroke="var(--pl-status-powerbank-ready-border)"
            strokeWidth={1.4}
            strokeLinejoin="round"
          />
        ))}
      </g>
    );
  }

  if (building.silhouetteType === 'E_SHAPED_TOWER') {
    const spineW = w * 0.34;
    const armD = d * 0.24;
    const midArmTop = cy - armD * 0.5;
    const midArmBot = cy + armD * 0.5;
    const innerRight = x + w - spineW;
    const points = [
      `${x},${y}`,
      `${x + w},${y}`,
      `${x + w},${y + d}`,
      `${x},${y + d}`,
      `${x},${y + d - armD}`,
      `${innerRight},${y + d - armD}`,
      `${innerRight},${midArmBot}`,
      `${x + w * 0.14},${midArmBot}`,
      `${x + w * 0.14},${midArmTop}`,
      `${innerRight},${midArmTop}`,
      `${innerRight},${y + armD}`,
      `${x},${y + armD}`,
    ].join(' ');
    return (
      <polygon
        points={points}
        fill={fill}
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeDasharray={strokeDasharray}
        strokeLinejoin="round"
      />
    );
  }

  if (building.silhouetteType === 'C1_WINGED_HALL') {
    const wingW = w * 0.28;
    const wingD = d * 0.72;
    const centerW = w * 0.52;
    return (
      <g>
        <rect
          x={x - 3}
          y={y - 3}
          width={w + 6}
          height={d + 6}
          rx={3}
          fill="var(--pl-bg-grid)"
          stroke="var(--pl-border-subtle)"
          strokeWidth={1}
        />
        <rect
          x={x}
          y={y + d * 0.14}
          width={wingW}
          height={wingD}
          rx={2}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeDasharray={strokeDasharray}
        />
        <rect
          x={x + w - wingW}
          y={y + d * 0.14}
          width={wingW}
          height={wingD}
          rx={2}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeDasharray={strokeDasharray}
        />
        <rect
          x={cx - centerW * 0.5}
          y={y}
          width={centerW}
          height={d}
          rx={2}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeDasharray={strokeDasharray}
        />
      </g>
    );
  }

  if (building.silhouetteType === 'LIBRARY_PODIUM_TOWER') {
    const towerW = w * 0.56;
    const towerD = d * 0.58;
    return (
      <g>
        <rect
          x={x}
          y={y}
          width={w}
          height={d}
          rx={4}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
        />
        <rect
          x={cx - towerW * 0.5}
          y={cy - towerD * 0.56}
          width={towerW}
          height={towerD}
          rx={3}
          fill="var(--pl-status-powerbank-ready-bg)"
          stroke="var(--pl-status-powerbank-ready-border)"
          strokeWidth={1.6}
        />
      </g>
    );
  }

  return (
    <rect
      x={x}
      y={y}
      width={w}
      height={d}
      rx={3}
      fill={fill}
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeDasharray={strokeDasharray}
    />
  );
}

export function CampusBlueprint2D({
  zoomScale,
  buildings,
  selectedBuildingCode,
  onSelectBuilding,
  ariaLabel,
}: CampusBlueprint2DProps) {
  const { language, t } = useI18n();

  const surfaceStyle = {
    '--pl-iso-scale': String(zoomScale),
  } as CSSProperties;

  const c1Plaza = HUST_LANDMARKS.find((item) => item.id === 'c1-plaza');
  const hoTien = HUST_LANDMARKS.find((item) => item.id === 'ho-tien');
  const stadium = HUST_LANDMARKS.find((item) => item.id === 'hust-stadium');

  return (
    <div
      className="pl-spatial-viewport pl-spatial-viewport-frame pl-bp-campus-viewport"
      role="region"
      aria-label={ariaLabel}
      data-spatial-mode="2d"
      data-spatial-level="campus"
    >
      <div className="pl-bp-campus-header">
        <span className="pl-bp-campus-heading">
          {t.spatial.blueprint.campusSchematicTitle}
        </span>
        <div className="pl-bp-campus-mini-legend">
          <span className="pl-bp-mini-legend-item">
            <span className="pl-bp-mini-swatch is-active" aria-hidden="true" />
            <span>{t.spatial.blueprint.activeBadge}</span>
          </span>
          <span className="pl-bp-mini-legend-item">
            <span className="pl-bp-mini-swatch is-ref" aria-hidden="true" />
            <span>{t.spatial.blueprint.referenceBadge}</span>
          </span>
        </div>
      </div>

      <div className="pl-bp-campus-scroll-stage">
        <div className="pl-bp-campus-surface" style={surfaceStyle}>
          <svg
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            className="pl-bp-campus-svg"
            aria-hidden="true"
            focusable="false"
          >
            {/* Soft campus green lawn zones */}
            <rect
              x={toSvgX(-55)}
              y={toSvgY(-52)}
              width={toSvgSpanX(110)}
              height={toSvgSpanZ(105)}
              rx={10}
              fill="var(--pl-bg-canvas)"
              stroke="var(--pl-border-subtle)"
              strokeWidth={1.5}
            />
            <rect
              x={toSvgX(-48)}
              y={toSvgY(-28)}
              width={toSvgSpanX(42)}
              height={toSvgSpanZ(48)}
              rx={12}
              fill="var(--pl-status-outlet-available-bg)"
              fillOpacity={0.32}
            />
            <rect
              x={toSvgX(6)}
              y={toSvgY(-22)}
              width={toSvgSpanX(46)}
              height={toSvgSpanZ(42)}
              rx={12}
              fill="var(--pl-status-outlet-available-bg)"
              fillOpacity={0.28}
            />

            {/* 5 Named HUST Street Axes */}
            {HUST_STREETS.map((street) =>
              renderStreetSvg(street, t.campus.streets[street.nameKey]),
            )}

            {/* TQB Plaza */}
            <polygon
              data-landmark-id="tqb-plaza"
              points={toSvgPolygonPoints(
                HUST_TQB_PLAZA_CENTER[0],
                HUST_TQB_PLAZA_CENTER[1],
                HUST_TQB_PLAZA_POLYGON,
              )}
              fill="var(--pl-bg-subtle)"
              stroke="var(--pl-border-subtle)"
              strokeWidth={1.25}
              strokeLinejoin="round"
            />

            {/* C1 Central Plaza */}
            {c1Plaza && (
              <g data-landmark-id="c1-plaza">
                {c1Plaza.polygon ? (
                  <polygon
                    points={toSvgPolygonPoints(
                      c1Plaza.position[0],
                      c1Plaza.position[1],
                      c1Plaza.polygon,
                    )}
                    fill="var(--pl-bg-subtle)"
                    stroke="var(--pl-border-control)"
                    strokeWidth={1.5}
                    strokeLinejoin="round"
                  />
                ) : (
                  <rect
                    x={toSvgX(c1Plaza.position[0] - c1Plaza.footprint[0] * 0.5)}
                    y={toSvgY(c1Plaza.position[1] - c1Plaza.footprint[1] * 0.5)}
                    width={toSvgSpanX(c1Plaza.footprint[0])}
                    height={toSvgSpanZ(c1Plaza.footprint[1])}
                    rx={6}
                    fill="var(--pl-bg-subtle)"
                    stroke="var(--pl-border-control)"
                    strokeWidth={1.5}
                  />
                )}
                <circle
                  cx={toSvgX(c1Plaza.position[0])}
                  cy={toSvgY(c1Plaza.position[1])}
                  r={18}
                  fill="none"
                  stroke="var(--pl-border-strong)"
                  strokeWidth={1.25}
                  strokeDasharray="3 3"
                />
                <text
                  x={toSvgX(c1Plaza.position[0])}
                  y={toSvgY(c1Plaza.position[1]) + 4}
                  textAnchor="middle"
                  className="pl-bp-svg-landmark-label"
                >
                  {t.campus.landmarks.c1Plaza}
                </text>
              </g>
            )}

            {/* Ho Tien Pond */}
            {hoTien && (
              <g data-landmark-id="ho-tien">
                {hoTien.polygon ? (
                  <polygon
                    points={toSvgPolygonPoints(
                      hoTien.position[0],
                      hoTien.position[1],
                      hoTien.polygon,
                    )}
                    fill="var(--pl-status-powerbank-ready-bg)"
                    stroke="var(--pl-status-powerbank-ready-border)"
                    strokeWidth={1.75}
                    strokeLinejoin="round"
                  />
                ) : (
                  <rect
                    x={toSvgX(hoTien.position[0] - hoTien.footprint[0] * 0.5)}
                    y={toSvgY(hoTien.position[1] - hoTien.footprint[1] * 0.5)}
                    width={toSvgSpanX(hoTien.footprint[0])}
                    height={toSvgSpanZ(hoTien.footprint[1])}
                    rx={20}
                    fill="var(--pl-status-powerbank-ready-bg)"
                    stroke="var(--pl-status-powerbank-ready-border)"
                    strokeWidth={1.75}
                  />
                )}
                <ellipse
                  cx={toSvgX(hoTien.position[0])}
                  cy={toSvgY(hoTien.position[1])}
                  rx={toSvgSpanX(hoTien.footprint[0]) * 0.34}
                  ry={toSvgSpanZ(hoTien.footprint[1]) * 0.28}
                  fill="none"
                  stroke="var(--pl-status-powerbank-ready-border)"
                  strokeWidth={1}
                  strokeDasharray="4 4"
                />
                <text
                  x={toSvgX(hoTien.position[0])}
                  y={toSvgY(hoTien.position[1]) + 4}
                  textAnchor="middle"
                  className="pl-bp-svg-water-label"
                >
                  {t.campus.landmarks.hoTien}
                </text>
              </g>
            )}

            {/* Bach Khoa Stadium */}
            {stadium && (() => {
              const stCx = toSvgX(stadium.position[0]);
              const stCy = toSvgY(stadium.position[1]);
              const stW = toSvgSpanX(stadium.footprint[0]);
              const stD = toSvgSpanZ(stadium.footprint[1]);
              const stRotDeg = stadium.rotationY
                ? -((stadium.rotationY * 180) / Math.PI)
                : 0;
              const stadiumTransform =
                Math.abs(stRotDeg) > 0.5
                  ? `rotate(${stRotDeg.toFixed(1)} ${stCx.toFixed(1)} ${stCy.toFixed(1)})`
                  : undefined;

              return (
                <g data-landmark-id="hust-stadium" transform={stadiumTransform}>
                  <rect
                    x={stCx - stW * 0.5}
                    y={stCy - stD * 0.5}
                    width={stW}
                    height={stD}
                    rx={54}
                    fill="var(--pl-brand-subtle)"
                    stroke="var(--pl-border-strong)"
                    strokeWidth={1.5}
                  />
                  <rect
                    x={stCx - toSvgSpanX(stadium.footprint[0] - 4.4) * 0.5}
                    y={stCy - toSvgSpanZ(stadium.footprint[1] - 4.4) * 0.5}
                    width={toSvgSpanX(stadium.footprint[0] - 4.4)}
                    height={toSvgSpanZ(stadium.footprint[1] - 4.4)}
                    rx={38}
                    fill="var(--pl-status-outlet-available-bg)"
                    stroke="var(--pl-status-outlet-available-border)"
                    strokeWidth={1.25}
                  />
                  <line
                    x1={stCx}
                    y1={stCy - toSvgSpanZ(stadium.footprint[1] - 4.4) * 0.5}
                    x2={stCx}
                    y2={stCy + toSvgSpanZ(stadium.footprint[1] - 4.4) * 0.5}
                    stroke="var(--pl-status-outlet-available-border)"
                    strokeWidth={1}
                  />
                  <circle
                    cx={stCx}
                    cy={stCy}
                    r={18}
                    fill="none"
                    stroke="var(--pl-status-outlet-available-border)"
                    strokeWidth={1}
                  />
                  {/* Football goalposts at both ends */}
                  {[-1, 1].map((endSign) => {
                    const goalX =
                      stCx + endSign * toSvgSpanX(stadium.footprint[0] - 8.6) * 0.5;
                    return (
                      <line
                        key={`goal-${endSign}`}
                        x1={goalX}
                        y1={stCy - 8}
                        x2={goalX}
                        y2={stCy + 8}
                        stroke="var(--pl-text-primary)"
                        strokeWidth={2.2}
                        strokeLinecap="round"
                      />
                    );
                  })}
                  <text
                    x={stCx}
                    y={stCy + 4}
                    textAnchor="middle"
                    className="pl-bp-svg-stadium-label"
                  >
                    {t.campus.landmarks.hustStadium}
                  </text>
                </g>
              );
            })()}

            {/* 3 Covered Parking Sheds */}
            <g data-testid="campus-2d-parking-sheds">
              {HUST_PARKING_ZONES.map((parking) => {
                const px = toSvgX(parking.x);
                const py = toSvgY(parking.z);
                const pw = toSvgSpanX(parking.width);
                const pd = toSvgSpanZ(parking.depth);
                const rotDeg = -((parking.rotationY * 180) / Math.PI);
                const transform =
                  Math.abs(rotDeg) > 0.5
                    ? `rotate(${rotDeg.toFixed(1)} ${px.toFixed(1)} ${py.toFixed(1)})`
                    : undefined;
                return (
                  <g key={parking.id} data-parking-id={parking.id} transform={transform}>
                    <rect
                      x={px - pw * 0.5}
                      y={py - pd * 0.5}
                      width={pw}
                      height={pd}
                      rx={3}
                      fill="var(--pl-bg-subtle)"
                      stroke="var(--pl-border-strong)"
                      strokeWidth={1.4}
                    />
                    <rect
                      x={px - pw * 0.44}
                      y={py - pd * 0.42}
                      width={pw * 0.88}
                      height={pd * 0.84}
                      rx={2}
                      fill="var(--pl-status-powerbank-ready-bg)"
                      fillOpacity={0.55}
                      stroke="var(--pl-status-powerbank-ready-border)"
                      strokeWidth={1}
                    />
                  </g>
                );
              })}
            </g>

            {/* 2 Sports Courts with Perimeter Enclosures */}
            <g data-testid="campus-2d-sports-courts">
              {HUST_SPORTS_COURTS.map((court) => {
                const cx = toSvgX(court.x);
                const cy = toSvgY(court.z);
                const cw = toSvgSpanX(court.width);
                const cd = toSvgSpanZ(court.depth);
                const rotDeg = -((court.rotationY * 180) / Math.PI);
                const transform =
                  Math.abs(rotDeg) > 0.5
                    ? `rotate(${rotDeg.toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)})`
                    : undefined;
                return (
                  <g
                    key={court.id}
                    data-court-id={court.id}
                    data-court-kind={court.kind}
                    transform={transform}
                  >
                    <rect
                      x={cx - cw * 0.5 - 2}
                      y={cy - cd * 0.5 - 2}
                      width={cw + 4}
                      height={cd + 4}
                      rx={3}
                      fill="none"
                      stroke="var(--pl-border-strong)"
                      strokeWidth={1.5}
                    />
                    <rect
                      x={cx - cw * 0.5}
                      y={cy - cd * 0.5}
                      width={cw}
                      height={cd}
                      rx={2}
                      fill="var(--pl-status-powerbank-ready-bg)"
                      stroke="var(--pl-status-powerbank-ready-border)"
                      strokeWidth={1.2}
                    />
                    <line
                      x1={cx}
                      y1={cy - cd * 0.45}
                      x2={cx}
                      y2={cy + cd * 0.45}
                      stroke="var(--pl-bg-surface)"
                      strokeWidth={1.2}
                    />
                    {court.kind === 'basketball' && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={5}
                        fill="none"
                        stroke="var(--pl-bg-surface)"
                        strokeWidth={1}
                      />
                    )}
                  </g>
                );
              })}
            </g>

            {/* Continuous Campus Perimeter Fence & Gate Openings */}
            <g data-testid="campus-2d-perimeter-fence">
              {HUST_PERIMETER_FENCE_SEGMENTS.map((seg) => (
                <line
                  key={seg.id}
                  data-fence-segment-id={seg.id}
                  data-fence-zone={seg.zoneId}
                  x1={toSvgX(seg.start[0])}
                  y1={toSvgY(seg.start[1])}
                  x2={toSvgX(seg.end[0])}
                  y2={toSvgY(seg.end[1])}
                  stroke="var(--pl-border-strong)"
                  strokeWidth={2.2}
                  strokeLinecap="round"
                />
              ))}
              {HUST_GATE_OPENINGS.map((opening) => (
                <line
                  key={opening.id}
                  data-gate-opening-id={opening.id}
                  x1={toSvgX(opening.start[0])}
                  y1={toSvgY(opening.start[1])}
                  x2={toSvgX(opening.end[0])}
                  y2={toSvgY(opening.end[1])}
                  stroke="var(--pl-brand-primary)"
                  strokeWidth={2}
                  strokeDasharray="4 3"
                  strokeLinecap="round"
                />
              ))}
            </g>

            {/* 3 Campus Gates */}
            {HUST_GATES.map((gate) => {
              const gx = toSvgX(gate.position[0]);
              const gy = toSvgY(gate.position[1]);
              if (gate.landmarkType === 'PARABOL_ARCH') {
                return (
                  <g key={gate.id} data-gate-id={gate.id}>
                    <path
                      d={`M ${gx - 14} ${gy + 8} Q ${gx} ${gy - 20} ${gx + 14} ${gy + 8}`}
                      fill="none"
                      stroke="var(--pl-brand-primary)"
                      strokeWidth={3.5}
                      strokeLinecap="round"
                    />
                    <rect
                      x={gx + 14}
                      y={gy - 10}
                      width={86}
                      height={18}
                      rx={3}
                      fill="var(--pl-brand-subtle)"
                      stroke="var(--pl-brand-primary)"
                      strokeWidth={1}
                    />
                    <text
                      x={gx + 57}
                      y={gy + 3}
                      textAnchor="middle"
                      className="pl-bp-svg-gate-label"
                    >
                      {t.campus.gates[gate.nameKey]}
                    </text>
                  </g>
                );
              }
              return (
                <g key={gate.id} data-gate-id={gate.id}>
                  <circle
                    cx={gx}
                    cy={gy}
                    r={6}
                    fill="var(--pl-brand-primary)"
                    stroke="var(--pl-bg-surface)"
                    strokeWidth={2}
                  />
                  <text
                    x={gx}
                    y={gy + (gate.id === 'main-gate-1' ? 18 : -12)}
                    textAnchor="middle"
                    className="pl-bp-svg-gate-label"
                  >
                    {t.campus.gates[gate.nameKey]}
                  </text>
                </g>
              );
            })}

            {/* 14 HUST Architectural Building Footprints */}
            {buildings.map((building) => {
              const isSelected = building.code === selectedBuildingCode;
              return (
                <g key={`svg-bldg-${building.code}`}>
                  {renderBuildingFootprint(building, isSelected)}
                </g>
              );
            })}

            {/* Compass North Indicator */}
            <g transform={`translate(${SVG_WIDTH - 56}, 52)`}>
              <circle
                cx={0}
                cy={0}
                r={22}
                fill="var(--pl-bg-surface)"
                stroke="var(--pl-border-control)"
                strokeWidth={1.25}
              />
              <polygon points="0,-16 5,2 0,-2 -5,2" fill="var(--pl-brand-primary)" />
              <polygon points="0,16 5,2 0,6 -5,2" fill="var(--pl-border-control)" />
              <text x={0} y={-26} textAnchor="middle" className="pl-bp-svg-compass-label">
                {t.spatial.blueprint.compassNorth}
              </text>
            </g>
          </svg>

          {/* Accessible Interactive Building Buttons Aligned Over SVG Footprints */}
          {(() => {
            const hasSelectedBuilding = Boolean(
              selectedBuildingCode && buildings.some((b) => b.code === selectedBuildingCode),
            );
            return (
              <div
                className={`pl-bp-campus-overlay ${hasSelectedBuilding ? 'has-selected-building' : ''}`.trim()}
              >
                {buildings.map((building) => {
                  const isSelected = building.code === selectedBuildingCode;
                  const isDimmed = hasSelectedBuilding && !isSelected;
                  const isConnector = building.code === 'D3-5';
                  const isCompactFootprint =
                    isConnector || building.footprintW < 5.5 || building.footprintD < 5.5;
                  const labelZ = isConnector ? 1.7 : building.mapZ;
                  const buildingLabel = `${building.code} — ${pickLocalizedName(language, building)}, ${
                    building.powerLinkEnabled
                      ? t.spatial.buildingSummaryPorts(
                          building.availablePortsCount,
                          building.totalDesks,
                        )
                      : t.campus.contextualBuildingBadge
                  }`;

                  return (
                    <button
                      key={building.code}
                      type="button"
                      data-building-code={building.code}
                      className={[
                        'pl-bp-building-btn',
                        building.powerLinkEnabled ? 'is-active' : 'is-contextual',
                        isCompactFootprint ? 'is-compact' : '',
                        isConnector ? 'is-connector' : '',
                        isSelected ? 'is-selected' : '',
                        isDimmed ? 'is-dimmed' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      style={{
                        left: toPercentX(building.mapX),
                        top: toPercentZ(labelZ),
                        width: toSizePercentX(building.footprintW),
                        height: toSizePercentZ(building.footprintD),
                      }}
                      aria-pressed={isSelected}
                      aria-label={buildingLabel}
                      onClick={() => onSelectBuilding(building.code)}
                    >
                      <span className="pl-bp-building-code">
                    {building.powerLinkEnabled && (
                      <span className="pl-bp-live-dot" aria-hidden="true" />
                    )}
                    <span>{building.code}</span>
                  </span>
                  {building.powerLinkEnabled && (
                    <span className="pl-bp-building-ports pl-tabular">
                      {t.spatial.blueprint.freePortsBadge(building.availablePortsCount)}
                    </span>
                  )}
                </button>
              );
            })}
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
