import { decodeImageDataSync } from '@hust-power/qr-decoder';
import { encodeQrMatrix, renderQrToImageData } from '@hust-power/qr-encoder';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_QR_SIZE,
  QrMatrixSvg,
  buildQrMatrixPath,
  buildQrSvgModel,
} from './QrMatrixSvg';

afterEach(() => {
  cleanup();
});

describe('QrMatrixSvg (ISO/IEC 18004)', () => {
  it('generates deterministic ISO/IEC 18004 SVG paths with quiet zone >= 4', () => {
    const payloadA = 'powerlink://hold/PL-0042/20235768';
    const payloadB = 'powerlink://hold/PL-0099/20225678';

    const pathA1 = buildQrMatrixPath(payloadA);
    const pathA2 = buildQrMatrixPath(payloadA);
    const pathB = buildQrMatrixPath(payloadB);

    expect(pathA1).toBe(pathA2);
    expect(pathA1).not.toBe(pathB);
    expect(pathA1.length).toBeGreaterThan(100);

    const modelA = buildQrSvgModel(payloadA);
    expect(modelA.version).toBeGreaterThanOrEqual(1);
    expect(modelA.moduleCount).toBe(4 * modelA.version + 17);
    expect(modelA.viewBoxSize).toBeGreaterThanOrEqual(modelA.moduleCount + 8);
  });

  it('renders real ISO/IEC 18004 metadata, quiet zone >= 4, light/dark polarity tokens, and accessible attributes', () => {
    const payload = 'powerlink://hold/PL-0042/20235768';
    const { container } = render(
      <QrMatrixSvg value={payload} size={140} label="Mã QR nhận pin PL-0042" />,
    );

    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();

    const version = Number(svg?.getAttribute('data-qr-version'));
    const modules = Number(svg?.getAttribute('data-qr-modules'));
    expect(version).toBeGreaterThanOrEqual(1);
    expect(modules).toBe(4 * version + 17);

    const viewBox = svg?.getAttribute('viewBox') ?? '';
    const vbParts = viewBox.split(/\s+/).map(Number);
    expect(vbParts).toHaveLength(4);
    expect(vbParts[2]).toBeGreaterThanOrEqual(modules + 8);
    expect(vbParts[3]).toBe(vbParts[2]);

    expect(svg?.getAttribute('width')).toBe('140');
    expect(svg?.getAttribute('height')).toBe('140');
    expect(svg?.getAttribute('focusable')).toBe('false');
    expect(svg?.getAttribute('shape-rendering')).toBe('crispEdges');
    expect(svg?.getAttribute('role')).toBe('img');
    expect(svg?.getAttribute('aria-label')).toBe('Mã QR nhận pin PL-0042');
    expect(svg?.querySelector('title')).toBeNull();

    const rect = svg?.querySelector('rect');
    const paths = svg?.querySelectorAll('path');
    expect(rect?.getAttribute('fill')).toBe('var(--pl-qr-bg)');
    expect(paths).toHaveLength(1);
    expect(paths?.[0]?.getAttribute('fill')).toBe('var(--pl-qr-fg)');
  });

  it('round-trip decodes generated QR matrices via @hust-power/qr-decoder for Hold URI and MSSV', () => {
    const payloads = ['powerlink://hold/PL-0042/20235768', '20235776'] as const;

    for (const payload of payloads) {
      const matrix = encodeQrMatrix(payload, { ecLevel: 'M', quietZone: 4 });
      const model = buildQrSvgModel(payload);
      expect(model.version).toBe(matrix.version);
      expect(model.moduleCount).toBe(matrix.size);
      expect(model.viewBoxSize).toBe(matrix.size + 8);

      const imageData = renderQrToImageData(matrix, 8);
      const decoded = decodeImageDataSync(imageData, { preferNative: false });
      expect(decoded).not.toBeNull();
      expect(decoded?.text).toBe(payload);
    }
  });

  it('renders empty quiet background box with viewBox="0 0 29 29" and no <path> for blank values', () => {
    const { container, rerender } = render(<QrMatrixSvg value="20235776" label="" />);
    let svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('role')).toBeNull();
    expect(svg?.getAttribute('aria-label')).toBeNull();
    expect(svg?.querySelectorAll('path')).toHaveLength(1);

    rerender(<QrMatrixSvg value="" />);
    svg = container.querySelector('svg');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 29 29');
    expect(svg?.getAttribute('data-qr-version')).toBe('0');
    expect(svg?.getAttribute('data-qr-modules')).toBe('0');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.querySelector('rect')?.getAttribute('fill')).toBe('var(--pl-qr-bg)');
    expect(svg?.querySelectorAll('path')).toHaveLength(0);

    rerender(<QrMatrixSvg value="   " />);
    svg = container.querySelector('svg');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 29 29');
    expect(svg?.querySelectorAll('path')).toHaveLength(0);
    expect(svg?.getAttribute('aria-hidden')).toBe('true');

    rerender(<QrMatrixSvg value="" label="QR Code" />);
    svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBeNull();
    expect(svg?.getAttribute('role')).toBe('img');
    expect(svg?.getAttribute('aria-label')).toBe('QR Code');
  });

  it('falls back to default size 132 without React console errors for NaN, <= 0, and Infinity', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const invalidSizes = [
        Number.NaN,
        -10,
        0,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
      ];

      for (const invalidSize of invalidSizes) {
        const { container, unmount } = render(
          <QrMatrixSvg value="20235776" size={invalidSize} />,
        );
        const svg = container.querySelector('svg');
        expect(svg?.getAttribute('width')).toBe(String(DEFAULT_QR_SIZE));
        expect(svg?.getAttribute('height')).toBe(String(DEFAULT_QR_SIZE));
        unmount();
      }

      const { container } = render(<QrMatrixSvg value="20235776" size={160} />);
      const validSvg = container.querySelector('svg');
      expect(validSvg?.getAttribute('width')).toBe('160');
      expect(validSvg?.getAttribute('height')).toBe('160');

      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });
});
