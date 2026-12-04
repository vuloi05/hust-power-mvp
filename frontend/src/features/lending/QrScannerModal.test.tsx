import * as qrDecoder from '@hust-power/qr-decoder';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../i18n';
import { QrScannerModal } from './QrScannerModal';
import type { QrDecodeWorkerResponse } from './qrDecodeWorker';

const ORIGINAL_MEDIA_DEVICES = navigator.mediaDevices;
const ORIGINAL_WORKER = globalThis.Worker;
const ORIGINAL_OFFSCREEN_CANVAS = globalThis.OffscreenCanvas;
const ORIGINAL_CREATE_IMAGE_BITMAP = globalThis.createImageBitmap;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: ORIGINAL_MEDIA_DEVICES,
  });
  Object.defineProperty(globalThis, 'Worker', {
    configurable: true,
    writable: true,
    value: ORIGINAL_WORKER,
  });
  Object.defineProperty(globalThis, 'OffscreenCanvas', {
    configurable: true,
    writable: true,
    value: ORIGINAL_OFFSCREEN_CANVAS,
  });
  Object.defineProperty(globalThis, 'createImageBitmap', {
    configurable: true,
    writable: true,
    value: ORIGINAL_CREATE_IMAGE_BITMAP,
  });
});

function createMockMediaStream(options?: { readonly focusModes?: readonly string[] }) {
  const stopTrack = vi.fn();
  const applyConstraints = vi.fn().mockResolvedValue(undefined);
  const getCapabilities = vi.fn(() => ({
    focusMode: options?.focusModes ?? [],
  }));
  const track = {
    stop: stopTrack,
    getCapabilities,
    applyConstraints,
  } as unknown as MediaStreamTrack;
  const stream = {
    getTracks: () => [track],
    getVideoTracks: () => [track],
  } as unknown as MediaStream;
  return { stream, stopTrack, applyConstraints, getCapabilities };
}

describe('QrScannerModal', () => {
  it('requests 1280x720 + continuous focus, decodes QR frame via fallback, calls onDecoded, and stops all tracks on close/success', async () => {
    const { stream, stopTrack, applyConstraints } = createMockMediaStream({
      focusModes: ['manual', 'continuous'],
    });
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    const enumerateDevices = vi.fn().mockResolvedValue([
      { kind: 'videoinput', deviceId: 'cam-back' },
      { kind: 'videoinput', deviceId: 'cam-front' },
    ]);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia, enumerateDevices },
    });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);

    const decodeVideoSpy = vi
      .spyOn(qrDecoder, 'decodeVideoFrame')
      .mockResolvedValue({
        text: 'powerlink://hold/PL-0042/20235768',
        rawBytes: new Uint8Array(),
        engine: 'in-house',
      });

    const onDecoded = vi.fn();
    const onClose = vi.fn();

    render(
      <I18nProvider initialLanguage="vi">
        <QrScannerModal
          isOpen
          mode="checkout"
          onDecoded={onDecoded}
          onClose={onClose}
        />
      </I18nProvider>,
    );

    expect(await screen.findByTestId('qr-scanner-modal')).toBeTruthy();
    expect(getUserMedia).toHaveBeenCalledWith({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
    expect(await screen.findByTestId('qr-modal-switch-camera')).toBeTruthy();

    await waitFor(
      () => {
        expect(onDecoded).toHaveBeenCalledWith('powerlink://hold/PL-0042/20235768');
      },
      { timeout: 2000 },
    );
    expect(applyConstraints).toHaveBeenCalledWith({
      advanced: [{ focusMode: 'continuous' }],
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(stopTrack).toHaveBeenCalled();
    expect(decodeVideoSpy).toHaveBeenCalled();
  });

  it('offloads frames to Web Worker when available and terminates worker + tracks cleanly on decode/close', async () => {
    const { stream, stopTrack } = createMockMediaStream();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue(stream),
      },
    });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);

    const terminateSpy = vi.fn();
    const postMessageSpy = vi.fn();
    const mockWorker: {
      onmessage: ((event: MessageEvent<QrDecodeWorkerResponse>) => void) | null;
      onerror: ((event: Event) => void) | null;
      postMessage: typeof postMessageSpy;
      terminate: typeof terminateSpy;
    } = {
      onmessage: null,
      onerror: null,
      postMessage: postMessageSpy,
      terminate: terminateSpy,
    };

    function MockWorker() {
      return mockWorker;
    }

    Object.defineProperty(globalThis, 'Worker', {
      configurable: true,
      writable: true,
      value: MockWorker,
    });

    const closeBitmapSpy = vi.fn();
    Object.defineProperty(globalThis, 'OffscreenCanvas', {
      configurable: true,
      writable: true,
      value: class MockOffscreenCanvas {},
    });
    Object.defineProperty(globalThis, 'createImageBitmap', {
      configurable: true,
      writable: true,
      value: vi.fn().mockResolvedValue({ close: closeBitmapSpy }),
    });

    const onDecoded = vi.fn();
    const onClose = vi.fn();

    render(
      <I18nProvider initialLanguage="vi">
        <QrScannerModal
          isOpen
          mode="checkout"
          onDecoded={onDecoded}
          onClose={onClose}
        />
      </I18nProvider>,
    );

    const videoEl = (await screen.findByTestId('qr-modal-video')) as HTMLVideoElement;
    Object.defineProperty(videoEl, 'videoWidth', { configurable: true, value: 1280 });
    Object.defineProperty(videoEl, 'videoHeight', { configurable: true, value: 720 });
    Object.defineProperty(videoEl, 'readyState', { configurable: true, value: 4 });

    await waitFor(
      () => {
        expect(postMessageSpy).toHaveBeenCalled();
      },
      { timeout: 2000 },
    );

    const sentPayload = postMessageSpy.mock.calls[0]?.[0] as { id: number; type: string };
    expect(sentPayload.type).toBe('decode-bitmap');

    act(() => {
      mockWorker.onmessage?.({
        data: {
          type: 'result',
          id: sentPayload.id,
          result: { text: 'powerlink://hold/PL-0099/20235776' },
        },
      } as MessageEvent<QrDecodeWorkerResponse>);
    });

    expect(onDecoded).toHaveBeenCalledWith('powerlink://hold/PL-0099/20235776');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(terminateSpy).toHaveBeenCalled();
    expect(stopTrack).toHaveBeenCalled();
  });

  it('recovers frame lock if drawImage/getImageData throws in worker ImageData fallback', async () => {
    const { stream, stopTrack } = createMockMediaStream();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue(stream),
      },
    });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);

    const terminateSpy = vi.fn();
    const postMessageSpy = vi.fn();
    const mockWorker: {
      onmessage: ((event: MessageEvent<QrDecodeWorkerResponse>) => void) | null;
      onerror: ((event: Event) => void) | null;
      postMessage: typeof postMessageSpy;
      terminate: typeof terminateSpy;
    } = {
      onmessage: null,
      onerror: null,
      postMessage: postMessageSpy,
      terminate: terminateSpy,
    };

    function MockWorker() {
      return mockWorker;
    }

    Object.defineProperty(globalThis, 'Worker', {
      configurable: true,
      writable: true,
      value: MockWorker,
    });
    Object.defineProperty(globalThis, 'OffscreenCanvas', {
      configurable: true,
      writable: true,
      value: undefined,
    });

    const drawImageSpy = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('Transient video frame not ready');
      })
      .mockImplementation(() => {});
    const getImageDataSpy = vi.fn(() => ({
      width: 1280,
      height: 720,
      data: new Uint8ClampedArray(1280 * 720 * 4),
    }));

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: drawImageSpy,
      getImageData: getImageDataSpy,
    } as unknown as CanvasRenderingContext2D);

    const onDecoded = vi.fn();
    const onClose = vi.fn();

    render(
      <I18nProvider initialLanguage="vi">
        <QrScannerModal
          isOpen
          mode="checkout"
          onDecoded={onDecoded}
          onClose={onClose}
        />
      </I18nProvider>,
    );

    const videoEl = (await screen.findByTestId('qr-modal-video')) as HTMLVideoElement;
    Object.defineProperty(videoEl, 'videoWidth', { configurable: true, value: 1280 });
    Object.defineProperty(videoEl, 'videoHeight', { configurable: true, value: 720 });
    Object.defineProperty(videoEl, 'readyState', { configurable: true, value: 4 });

    await waitFor(
      () => {
        expect(drawImageSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
        expect(postMessageSpy).toHaveBeenCalled();
      },
      { timeout: 2000 },
    );

    const sentPayload = postMessageSpy.mock.calls[0]?.[0] as { id: number; type: string };
    expect(sentPayload.type).toBe('decode-imagedata');

    act(() => {
      mockWorker.onmessage?.({
        data: {
          type: 'result',
          id: sentPayload.id,
          result: { text: '20235776' },
        },
      } as MessageEvent<QrDecodeWorkerResponse>);
    });

    expect(onDecoded).toHaveBeenCalledWith('20235776');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(terminateSpy).toHaveBeenCalled();
    expect(stopTrack).toHaveBeenCalled();
  });

  it('stops all MediaStream tracks cleanly when Escape closes modal', async () => {
    const { stream, stopTrack } = createMockMediaStream();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue(stream),
      },
    });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(qrDecoder, 'decodeVideoFrame').mockResolvedValue(null);

    const onClose = vi.fn();
    render(
      <I18nProvider initialLanguage="vi">
        <QrScannerModal
          isOpen
          mode="return"
          onDecoded={vi.fn()}
          onClose={onClose}
        />
      </I18nProvider>,
    );

    expect(await screen.findByTestId('qr-modal-video')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByText('Đang quét mã QR qua camera...')).toBeTruthy();
    });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(stopTrack).toHaveBeenCalled();
  });

  it('shows localized fallback alert and focuses upload button when camera permission is denied', async () => {
    const deniedError = new Error('Permission denied');
    deniedError.name = 'NotAllowedError';
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(deniedError),
      },
    });

    render(
      <I18nProvider initialLanguage="vi">
        <QrScannerModal
          isOpen
          mode="checkout"
          onDecoded={vi.fn()}
          onClose={vi.fn()}
        />
      </I18nProvider>,
    );

    const fallbackAlert = await screen.findByTestId('qr-modal-camera-fallback');
    expect(fallbackAlert.textContent).toContain('Quyền truy cập camera bị từ chối');

    const uploadBtn = screen.getByTestId('qr-modal-upload-button');
    await waitFor(() => {
      expect(document.activeElement).toBe(uploadBtn);
    });
  });

  it('decodes uploaded image file cleanly and shows role="alert" on invalid image without closing', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: undefined,
    });

    const decodeFileSpy = vi
      .spyOn(qrDecoder, 'decodeImageFile')
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        text: '20235776',
        rawBytes: new Uint8Array(),
        engine: 'in-house',
      });

    const onDecoded = vi.fn();
    const onClose = vi.fn();

    render(
      <I18nProvider initialLanguage="vi">
        <QrScannerModal
          isOpen
          mode="checkout"
          onDecoded={onDecoded}
          onClose={onClose}
        />
      </I18nProvider>,
    );

    const fileInput = screen.getByTestId('qr-modal-file-input') as HTMLInputElement;
    const badFile = new File(['bad-bytes'], 'bad.png', { type: 'image/png' });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [badFile] } });
    });

    expect(await screen.findByTestId('qr-modal-decode-error')).toBeTruthy();
    expect(onDecoded).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    const goodFile = new File(['qr-bytes'], 'student-qr.jpg', { type: 'image/jpeg' });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [goodFile] } });
    });

    expect(decodeFileSpy).toHaveBeenCalledTimes(2);
    expect(onDecoded).toHaveBeenCalledWith('20235776');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
