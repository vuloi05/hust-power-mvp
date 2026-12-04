import { buildQrSvgPath, encodeQrMatrix } from '@hust-power/qr-encoder';
import { useMemo } from 'react';

export interface QrMatrixSvgProps {
  readonly value: string;
  readonly size?: number;
  readonly label?: string;
  readonly className?: string;
}

export interface QrSvgModel {
  readonly viewBoxSize: number;
  readonly pathData: string;
  readonly version: number;
  readonly moduleCount: number;
}

export const DEFAULT_QR_SIZE = 132;
const QR_QUIET_ZONE = 4;
const EMPTY_VIEWBOX_SIZE = 21 + QR_QUIET_ZONE * 2; // 29x29 safe fallback for blank inputs

export function buildQrSvgModel(value: string): QrSvgModel {
  const normalized = value.trim();
  if (normalized.length === 0) {
    return {
      viewBoxSize: EMPTY_VIEWBOX_SIZE,
      pathData: '',
      version: 0,
      moduleCount: 0,
    };
  }

  try {
    const matrix = encodeQrMatrix(normalized, {
      ecLevel: 'M',
      quietZone: QR_QUIET_ZONE,
    });
    const { viewBoxSize, pathData } = buildQrSvgPath(matrix);
    return {
      viewBoxSize,
      pathData,
      version: matrix.version,
      moduleCount: matrix.size,
    };
  } catch {
    return {
      viewBoxSize: EMPTY_VIEWBOX_SIZE,
      pathData: '',
      version: 0,
      moduleCount: 0,
    };
  }
}

export function buildQrMatrixPath(value: string): string {
  return buildQrSvgModel(value).pathData;
}

export function QrMatrixSvg({
  value,
  size = DEFAULT_QR_SIZE,
  label,
  className,
}: QrMatrixSvgProps) {
  const model = useMemo(() => buildQrSvgModel(value), [value]);
  const safeSize = Number.isFinite(size) && size > 0 ? size : DEFAULT_QR_SIZE;

  const resolvedLabel = (label ?? value).trim();
  const a11yProps =
    resolvedLabel.length === 0
      ? ({ 'aria-hidden': true } as const)
      : ({ role: 'img', 'aria-label': resolvedLabel } as const);

  const svgClassName = className ? `pl-qr-matrix ${className}` : 'pl-qr-matrix';

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${model.viewBoxSize} ${model.viewBoxSize}`}
      width={safeSize}
      height={safeSize}
      shapeRendering="crispEdges"
      focusable="false"
      className={svgClassName}
      data-qr-version={model.version}
      data-qr-modules={model.moduleCount}
      {...a11yProps}
    >
      <rect
        width={model.viewBoxSize}
        height={model.viewBoxSize}
        fill="var(--pl-qr-bg)"
      />
      {model.pathData.length > 0 && (
        <path d={model.pathData} fill="var(--pl-qr-fg)" />
      )}
    </svg>
  );
}
