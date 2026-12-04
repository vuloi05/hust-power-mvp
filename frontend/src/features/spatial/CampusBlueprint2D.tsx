import type { CSSProperties, ReactNode } from 'react';
import { pickLocalizedName, useI18n } from '../../i18n';
import type { CampusBuildingItem } from './contracts';
import {
  HUST_GATES,
  HUST_LANDMARKS,
  HUST_STREETS,
  type CampusStreet,
} from './hustCampusLayout';

export interface CampusBlueprint2DProps {
  readonly zoomScale: number;
  readonly buildings: readonly CampusBuildingItem[];
  readonly selectedBuildingCode: string | null;
  readonly onSelectBuilding: (buildingCode: string) => void;
  readonly ariaLabel: string;
}

const WORLD_SPAN = 128;
const WORLD_OFFSET = 64;
const SVG_SIZE = 800;

function toSvgCoord(coord: number): number {
  return ((coord + WORLD_OFFSET) / WORLD_SPAN) * SVG_SIZE;
}

function toSvgSpan(size: number): number {
  return (size / WORLD_SPAN) * SVG_SIZE;
}

function toPercent(coord: number): string {
  return `${(((coord + WORLD_OFFSET) / WORLD_SPAN) * 100).toFixed(2)}%`;
}

function toSizePercent(size: number): string {
  return `${((size / WORLD_SPAN) * 100).toFixed(2)}%`;
}

function renderStreetSvg(street: CampusStreet, label: string): ReactNode {
  const [[x1, z1], [x2, z2]] = street.points;
  const sx1 = toSvgCoord(x1);
  const sy1 = toSvgCoord(z1);
  const sx2 = toSvgCoord(x2);
  const sy2 = toSvgCoord(z2);
  const strokeWidth = toSvgSpan(street.width);
  const isHorizontal = Math.abs(z2 - z1) < Math.abs(x2 - x1);
  const midX = (sx1 + sx2) * 0.5;
  const midY = (sy1 + sy2) * 0.5;

  const labelTransform = isHorizontal
    ? undefined
    : `rotate(-90 ${midX.toFixed(1)} ${midY.toFixed(1)})`;

  return (
    <g key={street.id} data-street-id={street.id}>
      <line
        x1={sx1}
        y1={sy1}
        x2={sx2}
        y2={sy2}
        stroke="var(--pl-border-control)"
        strokeWidth={strokeWidth + 4}
        strokeLinecap="butt"
      />
      <line
        x1={sx1}
        y1={sy1}
        x2={sx2}
        y2={sy2}
        stroke="var(--pl-bg-grid)"
        strokeWidth={strokeWidth}
        strokeLinecap="butt"
      />
      <line
        x1={sx1}
        y1={sy1}
        x2={sx2}
        y2={sy2}
        stroke="var(--pl-border-strong)"
        strokeWidth={1.5}
        strokeDasharray="10 8"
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
  const cx = toSvgCoord(building.mapX);
  const cy = toSvgCoord(building.mapZ);
  const w = toSvgSpan(building.footprintW);
  const d = toSvgSpan(building.footprintD);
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
            viewBox={`0 0 ${SVG_SIZE} ${SVG_SIZE}`}
            className="pl-bp-campus-svg"
            aria-hidden="true"
            focusable="false"
          >
            {/* Soft campus green lawn zones */}
            <rect
              x={toSvgCoord(-53)}
              y={toSvgCoord(-53)}
              width={toSvgSpan(106)}
              height={toSvgSpan(106)}
              rx={10}
              fill="var(--pl-bg-canvas)"
              stroke="var(--pl-border-subtle)"
              strokeWidth={1.5}
            />
            <rect
              x={toSvgCoord(-46)}
              y={toSvgCoord(-28)}
              width={toSvgSpan(38)}
              height={toSvgSpan(44)}
              rx={12}
              fill="var(--pl-status-outlet-available-bg)"
              fillOpacity={0.32}
            />
            <rect
              x={toSvgCoord(4)}
              y={toSvgCoord(-22)}
              width={toSvgSpan(44)}
              height={toSvgSpan(40)}
              rx={12}
              fill="var(--pl-status-outlet-available-bg)"
              fillOpacity={0.28}
            />

            {/* 5 Named HUST Street Axes */}
            {HUST_STREETS.map((street) =>
              renderStreetSvg(street, t.campus.streets[street.nameKey]),
            )}

            {/* C1 Central Plaza */}
            {c1Plaza && (
              <g data-landmark-id="c1-plaza">
                <rect
                  x={toSvgCoord(c1Plaza.position[0] - c1Plaza.footprint[0] * 0.5)}
                  y={toSvgCoord(c1Plaza.position[1] - c1Plaza.footprint[1] * 0.5)}
                  width={toSvgSpan(c1Plaza.footprint[0])}
                  height={toSvgSpan(c1Plaza.footprint[1])}
                  rx={6}
                  fill="var(--pl-bg-subtle)"
                  stroke="var(--pl-border-control)"
                  strokeWidth={1.5}
                />
                <circle
                  cx={toSvgCoord(c1Plaza.position[0])}
                  cy={toSvgCoord(c1Plaza.position[1])}
                  r={18}
                  fill="none"
                  stroke="var(--pl-border-strong)"
                  strokeWidth={1.25}
                  strokeDasharray="3 3"
                />
                <text
                  x={toSvgCoord(c1Plaza.position[0])}
                  y={toSvgCoord(c1Plaza.position[1]) + 4}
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
                <rect
                  x={toSvgCoord(hoTien.position[0] - hoTien.footprint[0] * 0.5)}
                  y={toSvgCoord(hoTien.position[1] - hoTien.footprint[1] * 0.5)}
                  width={toSvgSpan(hoTien.footprint[0])}
                  height={toSvgSpan(hoTien.footprint[1])}
                  rx={20}
                  fill="var(--pl-status-powerbank-ready-bg)"
                  stroke="var(--pl-status-powerbank-ready-border)"
                  strokeWidth={1.75}
                />
                <ellipse
                  cx={toSvgCoord(hoTien.position[0])}
                  cy={toSvgCoord(hoTien.position[1])}
                  rx={toSvgSpan(hoTien.footprint[0]) * 0.34}
                  ry={toSvgSpan(hoTien.footprint[1]) * 0.28}
                  fill="none"
                  stroke="var(--pl-status-powerbank-ready-border)"
                  strokeWidth={1}
                  strokeDasharray="4 4"
                />
                <text
                  x={toSvgCoord(hoTien.position[0])}
                  y={toSvgCoord(hoTien.position[1]) + 4}
                  textAnchor="middle"
                  className="pl-bp-svg-water-label"
                >
                  {t.campus.landmarks.hoTien}
                </text>
              </g>
            )}

            {/* Bach Khoa Stadium */}
            {stadium && (
              <g data-landmark-id="hust-stadium">
                <rect
                  x={toSvgCoord(stadium.position[0] - stadium.footprint[0] * 0.5)}
                  y={toSvgCoord(stadium.position[1] - stadium.footprint[1] * 0.5)}
                  width={toSvgSpan(stadium.footprint[0])}
                  height={toSvgSpan(stadium.footprint[1])}
                  rx={54}
                  fill="var(--pl-brand-subtle)"
                  stroke="var(--pl-border-strong)"
                  strokeWidth={1.5}
                />
                <rect
                  x={toSvgCoord(stadium.position[0] - (stadium.footprint[0] - 4.4) * 0.5)}
                  y={toSvgCoord(stadium.position[1] - (stadium.footprint[1] - 4.4) * 0.5)}
                  width={toSvgSpan(stadium.footprint[0] - 4.4)}
                  height={toSvgSpan(stadium.footprint[1] - 4.4)}
                  rx={38}
                  fill="var(--pl-status-outlet-available-bg)"
                  stroke="var(--pl-status-outlet-available-border)"
                  strokeWidth={1.25}
                />
                <line
                  x1={toSvgCoord(stadium.position[0])}
                  y1={toSvgCoord(stadium.position[1] - (stadium.footprint[1] - 4.4) * 0.5)}
                  x2={toSvgCoord(stadium.position[0])}
                  y2={toSvgCoord(stadium.position[1] + (stadium.footprint[1] - 4.4) * 0.5)}
                  stroke="var(--pl-status-outlet-available-border)"
                  strokeWidth={1}
                />
                <circle
                  cx={toSvgCoord(stadium.position[0])}
                  cy={toSvgCoord(stadium.position[1])}
                  r={18}
                  fill="none"
                  stroke="var(--pl-status-outlet-available-border)"
                  strokeWidth={1}
                />
                <text
                  x={toSvgCoord(stadium.position[0])}
                  y={toSvgCoord(stadium.position[1]) + 4}
                  textAnchor="middle"
                  className="pl-bp-svg-stadium-label"
                >
                  {t.campus.landmarks.hustStadium}
                </text>
              </g>
            )}

            {/* 3 Campus Gates */}
            {HUST_GATES.map((gate) => {
              const gx = toSvgCoord(gate.position[0]);
              const gy = toSvgCoord(gate.position[1]);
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
            <g transform="translate(744, 52)">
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
          <div className="pl-bp-campus-overlay">
            {buildings.map((building) => {
              const isSelected = building.code === selectedBuildingCode;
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
                    isSelected ? 'is-selected' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{
                    left: toPercent(building.mapX),
                    top: toPercent(building.mapZ),
                    width: toSizePercent(building.footprintW),
                    height: toSizePercent(building.footprintD),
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
        </div>
      </div>
    </div>
  );
}
