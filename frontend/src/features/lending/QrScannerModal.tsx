import {
  createQrScratchBuffers,
  decodeImageFile,
  decodeVideoFrame,
  type QrScratchBuffers,
} from '@hust-power/qr-decoder';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../components/Icon';
import { focusModalInitialElement, trapModalTabKey } from '../../components/Layout';
import { useI18n } from '../../i18n';
import type { QrDecodeWorkerResponse } from './qrDecodeWorker';

export type QrScannerMode = 'checkout' | 'return';

export interface QrScannerModalProps {
  readonly isOpen: boolean;
  readonly mode: QrScannerMode;
  readonly initialError?: string | null;
  readonly onDecoded: (decodedText: string) => void;
  readonly onClose: () => void;
}

type CameraStatus = 'starting' | 'streaming' | 'fallback';

interface ExtendedMediaTrackCapabilities extends MediaTrackCapabilities {
  readonly focusMode?: readonly string[];
}

const IDEAL_CAMERA_WIDTH = 1280;
const IDEAL_CAMERA_HEIGHT = 720;
const WORKER_MAX_DECODE_DIMENSION = 1280;
const FALLBACK_FRAME_INTERVAL_MS = 75;

function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) {
    return;
  }
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore already-stopped track errors during teardown.
    }
  }
}

async function applyContinuousFocusIfSupported(stream: MediaStream): Promise<void> {
  const tracks = typeof stream.getVideoTracks === 'function' ? stream.getVideoTracks() : [];
  const primaryTrack = tracks[0];
  if (
    !primaryTrack ||
    typeof primaryTrack.getCapabilities !== 'function' ||
    typeof primaryTrack.applyConstraints !== 'function'
  ) {
    return;
  }
  try {
    const caps = primaryTrack.getCapabilities() as ExtendedMediaTrackCapabilities;
    if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
      await primaryTrack.applyConstraints({
        advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
      });
    }
  } catch {
    // Some camera drivers report continuous focus capability yet reject dynamic applyConstraints.
  }
}

export function QrScannerModal({
  isOpen,
  mode,
  initialError = null,
  onDecoded,
  onClose,
}: QrScannerModalProps) {
  const { t } = useI18n();
  const titleId = useId();
  const fileInputId = useId();

  const modalRef = useRef<HTMLElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const uploadBtnRef = useRef<HTMLButtonElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const workerFailedRef = useRef<boolean>(false);
  const offscreenUnsupportedRef = useRef<boolean>(false);
  const fallbackScratchRef = useRef<QrScratchBuffers | null>(null);
  const vfcHandleRef = useRef<number | null>(null);
  const rafHandleRef = useRef<number | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const lastAttemptMsRef = useRef<number>(0);
  const frameSeqRef = useRef<number>(0);
  const pendingFrameIdRef = useRef<number | null>(null);
  const isDecodingFrameRef = useRef<boolean>(false);
  const isDecodingFileRef = useRef<boolean>(false);
  const onDecodedRef = useRef(onDecoded);
  const onCloseRef = useRef(onClose);

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('starting');
  const [cameraNotice, setCameraNotice] = useState<string | null>(null);
  const [decodeError, setDecodeError] = useState<string | null>(initialError);
  const [isDecodingFile, setIsDecodingFile] = useState<boolean>(false);
  const [videoDevices, setVideoDevices] = useState<readonly MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);

  const openScopeKey = `${String(isOpen)}:${mode}:${initialError ?? ''}`;
  const [prevOpenScopeKey, setPrevOpenScopeKey] = useState<string>(openScopeKey);
  if (prevOpenScopeKey !== openScopeKey) {
    setPrevOpenScopeKey(openScopeKey);
    setDecodeError(isOpen ? (initialError ?? null) : null);
  }

  useEffect(() => {
    onDecodedRef.current = onDecoded;
    onCloseRef.current = onClose;
  }, [onClose, onDecoded]);

  const stopCameraResources = useCallback(() => {
    const videoEl = videoRef.current;
    if (
      vfcHandleRef.current !== null &&
      videoEl &&
      typeof videoEl.cancelVideoFrameCallback === 'function'
    ) {
      try {
        videoEl.cancelVideoFrameCallback(vfcHandleRef.current);
      } catch {
        // Ignore already-cancelled frame callbacks.
      }
      vfcHandleRef.current = null;
    }
    if (rafHandleRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(rafHandleRef.current);
      rafHandleRef.current = null;
    }
    if (fallbackTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    if (workerRef.current) {
      try {
        workerRef.current.terminate();
      } catch {
        // Ignore worker termination errors during teardown.
      }
      workerRef.current = null;
    }
    workerFailedRef.current = false;
    offscreenUnsupportedRef.current = false;
    pendingFrameIdRef.current = null;
    isDecodingFrameRef.current = false;
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleCloseModal = useCallback(() => {
    stopCameraResources();
    onCloseRef.current();
  }, [stopCameraResources]);

  const handleSuccessfulDecode = useCallback(
    (decodedText: string) => {
      stopCameraResources();
      setDecodeError(null);
      onDecodedRef.current(decodedText);
      onCloseRef.current();
    },
    [stopCameraResources],
  );

  useLayoutEffect(() => {
    if (!isOpen || typeof window === 'undefined') {
      return undefined;
    }

    focusModalInitialElement(modalRef.current, uploadBtnRef.current);

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        handleCloseModal();
        return;
      }
      trapModalTabKey(event, modalRef.current);
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [handleCloseModal, isOpen]);

  useEffect(() => {
    if (!isOpen) {
      stopCameraResources();
      return undefined;
    }

    let cancelled = false;

    const enterFallback = (message: string): void => {
      if (cancelled) {
        return;
      }
      stopCameraResources();
      setCameraStatus('fallback');
      setCameraNotice(message);
      window.setTimeout(() => {
        if (!cancelled) {
          uploadBtnRef.current?.focus();
        }
      }, 0);
    };

    const startCamera = async (): Promise<void> => {
      const hasSecureContext =
        typeof window === 'undefined' || window.isSecureContext !== false;
      const mediaDevices =
        typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;

      if (!hasSecureContext || !mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
        enterFallback(t.staff.qrCameraUnavailable);
        return;
      }

      setCameraStatus('starting');
      setCameraNotice(null);

      try {
        const videoConstraints: MediaTrackConstraints = selectedDeviceId
          ? {
              deviceId: { exact: selectedDeviceId },
              width: { ideal: IDEAL_CAMERA_WIDTH },
              height: { ideal: IDEAL_CAMERA_HEIGHT },
            }
          : {
              facingMode: { ideal: 'environment' },
              width: { ideal: IDEAL_CAMERA_WIDTH },
              height: { ideal: IDEAL_CAMERA_HEIGHT },
            };

        const stream = await mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });

        if (cancelled) {
          stopMediaStream(stream);
          return;
        }

        stopMediaStream(streamRef.current);
        streamRef.current = stream;

        await applyContinuousFocusIfSupported(stream);
        if (cancelled) {
          stopMediaStream(stream);
          return;
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          if (typeof videoRef.current.play === 'function') {
            try {
              await videoRef.current.play();
            } catch {
              // Ignore autoplay promise rejection when muted playsInline settles asynchronously.
            }
          }
        }

        if (typeof mediaDevices.enumerateDevices === 'function') {
          try {
            const devices = await mediaDevices.enumerateDevices();
            if (!cancelled) {
              setVideoDevices(devices.filter((device) => device.kind === 'videoinput'));
            }
          } catch {
            // Device enumeration is optional; primary stream still works.
          }
        }

        if (cancelled) {
          stopCameraResources();
          return;
        }

        setCameraStatus('streaming');

        if (typeof document !== 'undefined' && !scratchCanvasRef.current) {
          scratchCanvasRef.current = document.createElement('canvas');
        }

        if (typeof Worker !== 'undefined' && !workerRef.current && !workerFailedRef.current) {
          try {
            const worker = new Worker(new URL('./qrDecodeWorker.ts', import.meta.url), {
              type: 'module',
            });
            worker.onmessage = (event: MessageEvent<QrDecodeWorkerResponse>): void => {
              const msg = event.data;
              if (!msg || msg.type !== 'result') {
                return;
              }
              if (msg.offscreenUnavailable) {
                offscreenUnsupportedRef.current = true;
              }
              if (pendingFrameIdRef.current === null || msg.id === pendingFrameIdRef.current) {
                isDecodingFrameRef.current = false;
                pendingFrameIdRef.current = null;
              }
              if (!cancelled && msg.result && msg.result.text.trim().length > 0) {
                handleSuccessfulDecode(msg.result.text);
              }
            };
            worker.onerror = (): void => {
              isDecodingFrameRef.current = false;
              pendingFrameIdRef.current = null;
              workerFailedRef.current = true;
              try {
                worker.terminate();
              } catch {
                // Ignore terminate failure.
              }
              if (workerRef.current === worker) {
                workerRef.current = null;
              }
            };
            workerRef.current = worker;
          } catch {
            workerFailedRef.current = true;
          }
        }

        lastAttemptMsRef.current = 0;

        const dispatchFrameDecode = (): void => {
          if (cancelled || isDecodingFrameRef.current || !videoRef.current) {
            return;
          }
          const video = videoRef.current;
          const worker = workerRef.current;

          if (worker && !workerFailedRef.current) {
            if (video.videoWidth <= 0 || video.videoHeight <= 0 || video.readyState < 2) {
              return;
            }
            isDecodingFrameRef.current = true;
            const frameId = frameSeqRef.current + 1;
            frameSeqRef.current = frameId;
            pendingFrameIdRef.current = frameId;

            const scale = Math.min(
              1,
              WORKER_MAX_DECODE_DIMENSION / Math.max(video.videoWidth, video.videoHeight),
            );
            const targetW = Math.max(1, Math.round(video.videoWidth * scale));
            const targetH = Math.max(1, Math.round(video.videoHeight * scale));

            if (
              !offscreenUnsupportedRef.current &&
              typeof OffscreenCanvas !== 'undefined' &&
              typeof createImageBitmap === 'function'
            ) {
              try {
                const bitmapPromise =
                  targetW < video.videoWidth || targetH < video.videoHeight
                    ? createImageBitmap(video, 0, 0, video.videoWidth, video.videoHeight, {
                        resizeWidth: targetW,
                        resizeHeight: targetH,
                      })
                    : createImageBitmap(video);

                void bitmapPromise
                  .then((bitmap) => {
                    if (cancelled || workerRef.current !== worker) {
                      bitmap.close();
                      isDecodingFrameRef.current = false;
                      pendingFrameIdRef.current = null;
                      return;
                    }
                    try {
                      worker.postMessage(
                        {
                          type: 'decode-bitmap',
                          id: frameId,
                          bitmap,
                          width: targetW,
                          height: targetH,
                        },
                        [bitmap],
                      );
                    } catch {
                      bitmap.close();
                      isDecodingFrameRef.current = false;
                      pendingFrameIdRef.current = null;
                    }
                  })
                  .catch(() => {
                    isDecodingFrameRef.current = false;
                    pendingFrameIdRef.current = null;
                  });
              } catch {
                isDecodingFrameRef.current = false;
                pendingFrameIdRef.current = null;
              }
              return;
            }

            const canvas = scratchCanvasRef.current;
            if (!canvas) {
              isDecodingFrameRef.current = false;
              pendingFrameIdRef.current = null;
              return;
            }
            try {
              if (canvas.width !== targetW) {
                canvas.width = targetW;
              }
              if (canvas.height !== targetH) {
                canvas.height = targetH;
              }
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (!ctx) {
                isDecodingFrameRef.current = false;
                pendingFrameIdRef.current = null;
                return;
              }
              ctx.drawImage(video, 0, 0, targetW, targetH);
              const imageData = ctx.getImageData(0, 0, targetW, targetH);
              worker.postMessage(
                {
                  type: 'decode-imagedata',
                  id: frameId,
                  data: imageData.data,
                  width: targetW,
                  height: targetH,
                },
                [imageData.data.buffer],
              );
            } catch {
              isDecodingFrameRef.current = false;
              pendingFrameIdRef.current = null;
            }
            return;
          }

          // Fallback when Worker is unavailable (jsdom tests / restricted environments)
          isDecodingFrameRef.current = true;
          if (!fallbackScratchRef.current) {
            fallbackScratchRef.current = createQrScratchBuffers();
          }
          void decodeVideoFrame(video, scratchCanvasRef.current ?? undefined, {
            mode: 'fast-video',
            scratch: fallbackScratchRef.current,
          })
            .then((result) => {
              if (!cancelled && result && result.text.trim().length > 0) {
                handleSuccessfulDecode(result.text);
              }
            })
            .catch(() => {
              // Keep polling smoothly on transient frame errors.
            })
            .finally(() => {
              isDecodingFrameRef.current = false;
            });
        };

        const scheduleNextFrame = (): void => {
          if (cancelled) {
            return;
          }
          const videoEl = videoRef.current;
          if (videoEl && typeof videoEl.requestVideoFrameCallback === 'function') {
            vfcHandleRef.current = videoEl.requestVideoFrameCallback((now) => {
              vfcHandleRef.current = null;
              if (cancelled) {
                return;
              }
              if (
                lastAttemptMsRef.current === 0 ||
                now - lastAttemptMsRef.current >= FALLBACK_FRAME_INTERVAL_MS
              ) {
                lastAttemptMsRef.current = now || performance.now();
                dispatchFrameDecode();
              }
              scheduleNextFrame();
            });
            return;
          }

          if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
            rafHandleRef.current = window.requestAnimationFrame((now) => {
              rafHandleRef.current = null;
              if (cancelled) {
                return;
              }
              if (
                lastAttemptMsRef.current === 0 ||
                now - lastAttemptMsRef.current >= FALLBACK_FRAME_INTERVAL_MS
              ) {
                lastAttemptMsRef.current = now || performance.now();
                dispatchFrameDecode();
              }
              scheduleNextFrame();
            });
            return;
          }

          if (typeof window !== 'undefined') {
            fallbackTimerRef.current = window.setTimeout(() => {
              fallbackTimerRef.current = null;
              if (cancelled) {
                return;
              }
              dispatchFrameDecode();
              scheduleNextFrame();
            }, FALLBACK_FRAME_INTERVAL_MS);
          }
        };

        scheduleNextFrame();
      } catch (error) {
        const errName = error instanceof Error ? error.name : '';
        if (
          errName === 'NotAllowedError' ||
          errName === 'PermissionDeniedError' ||
          errName === 'NotReadableError' ||
          errName === 'TrackStartError'
        ) {
          enterFallback(t.staff.qrCameraDenied);
        } else {
          enterFallback(t.staff.qrCameraUnavailable);
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopCameraResources();
    };
  }, [
    handleSuccessfulDecode,
    isOpen,
    selectedDeviceId,
    stopCameraResources,
    t.staff.qrCameraDenied,
    t.staff.qrCameraUnavailable,
  ]);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    if (!file || isDecodingFileRef.current) {
      return;
    }

    isDecodingFileRef.current = true;
    setIsDecodingFile(true);
    setDecodeError(null);

    try {
      const result = await decodeImageFile(file);
      if (result && result.text.trim().length > 0) {
        handleSuccessfulDecode(result.text);
        return;
      }
      setDecodeError(t.staff.qrDecodeFailed);
    } catch {
      setDecodeError(t.staff.qrDecodeFailed);
    } finally {
      isDecodingFileRef.current = false;
      setIsDecodingFile(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleSwitchCamera = (): void => {
    if (videoDevices.length < 2) {
      return;
    }
    const currentIdx = videoDevices.findIndex((d) => d.deviceId === selectedDeviceId);
    const nextIdx = (currentIdx + 1) % videoDevices.length;
    const nextDevice = videoDevices[nextIdx];
    if (nextDevice) {
      setSelectedDeviceId(nextDevice.deviceId);
    }
  };

  if (!isOpen) {
    return null;
  }

  const modalTitle =
    mode === 'checkout' ? t.staff.qrModalCheckoutTitle : t.staff.qrModalReturnTitle;

  const modalNode = (
    <div
      className="pl-ws-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="qr-scanner-modal"
    >
      <div
        role="presentation"
        className="pl-ws-backdrop-dismiss"
        onClick={handleCloseModal}
      />

      <section
        ref={modalRef}
        className="pl-panel pl-ws-modal-card pl-qr-scanner-modal"
      >
        <div className="pl-panel-header">
          <div>
            <h2 id={titleId} className="pl-panel-title">
              <Icon name="pl-camera" size={20} />
              <span>{modalTitle}</span>
            </h2>
            <p className="pl-onboarding-subtitle">{t.staff.qrModalSubtitle}</p>
          </div>
          <button
            type="button"
            className="pl-btn pl-ws-compact-btn"
            onClick={handleCloseModal}
            aria-label={t.common.close}
            title={t.common.close}
            data-testid="qr-modal-close-button"
          >
            <Icon name="pl-close" size={16} />
          </button>
        </div>

        <div className="pl-qr-scanner-stage">
          {cameraStatus !== 'fallback' ? (
            <div className="pl-qr-video-frame">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="pl-qr-video"
                data-testid="qr-modal-video"
              />
              <div className="pl-qr-reticle" aria-hidden="true">
                <span className="pl-qr-reticle-corner is-tl" />
                <span className="pl-qr-reticle-corner is-tr" />
                <span className="pl-qr-reticle-corner is-bl" />
                <span className="pl-qr-reticle-corner is-br" />
              </div>
            </div>
          ) : (
            <div className="pl-alert" role="alert" data-testid="qr-modal-camera-fallback">
              <p className="pl-alert-body">{cameraNotice ?? t.staff.qrCameraUnavailable}</p>
            </div>
          )}

          <div className="pl-qr-scanner-status-row">
            {cameraStatus === 'streaming' && (
              <span className="pl-chip pl-chip-loading" role="status">
                <Icon name="pl-camera" size={16} />
                <span>{t.staff.qrCameraScanning}</span>
              </span>
            )}
            {videoDevices.length > 1 && cameraStatus === 'streaming' && (
              <button
                type="button"
                className="pl-btn pl-ws-compact-btn"
                onClick={handleSwitchCamera}
                data-testid="qr-modal-switch-camera"
              >
                <Icon name="pl-refresh" size={16} />
                <span>{t.staff.qrCameraSwitchButton}</span>
              </button>
            )}
          </div>
        </div>

        {decodeError && (
          <div className="pl-alert" role="alert" data-testid="qr-modal-decode-error">
            <p className="pl-alert-body">{decodeError}</p>
          </div>
        )}

        <div className="pl-qr-modal-actions">
          <input
            ref={fileInputRef}
            id={fileInputId}
            type="file"
            accept="image/*"
            className="pl-sr-only"
            data-testid="qr-modal-file-input"
            onChange={(event) => void handleFileChange(event)}
          />
          <button
            ref={uploadBtnRef}
            type="button"
            className="pl-btn pl-btn-primary pl-ws-full-btn"
            disabled={isDecodingFile}
            onClick={() => fileInputRef.current?.click()}
            data-testid="qr-modal-upload-button"
          >
            <Icon name="pl-upload" size={16} />
            <span>
              {isDecodingFile ? t.common.loading : t.staff.uploadQrImageButton}
            </span>
          </button>
        </div>
      </section>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalNode, document.body)
    : modalNode;
}
