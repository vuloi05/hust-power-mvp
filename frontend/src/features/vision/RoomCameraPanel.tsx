import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  apiClient as defaultApiClient,
  getRoomCamera,
  getRoomCameraStreamUrl,
  isAbortError,
  type ApiClient,
} from '../../api';
import { ApiError } from '../../api/problemDetail';
import type {
  CameraHealthStatus,
  CameraStatusUpdateEvent,
  DeskStatus,
  RoomCameraMetadata,
  RoomCameraOverlayItem,
  VisionDeskUpdateEvent,
} from '../../api/types';
import { hasActiveBrandSplash } from '../../components/BrandSplash';
import { Icon, StatusMarker, type LegendStatus } from '../../components/Icon';
import { useClock, type NowMsProvider } from '../../config/clock';
import { useI18n, type LanguageCode } from '../../i18n';
import { Link, useLocation } from '../../router';
import { useRoomVisionSse, type EventSourceFactory } from './useRoomVisionSse';
import { useServerLoopClockSync } from './useServerLoopClockSync';
import './vision.css';

export interface RoomCameraPanelProps {
  readonly roomCode: string;
  readonly apiClient?: ApiClient;
  readonly isAuthenticated?: boolean;
  readonly nowMs?: NowMsProvider;
  readonly eventSourceFactory?: EventSourceFactory;
  readonly onClose: () => void;
  readonly onOverlaysUpdate?: (overlays: readonly RoomCameraOverlayItem[]) => void;
  readonly onCameraStatusChange?: (event: CameraStatusUpdateEvent) => void;
  readonly onVisionDeskUpdate?: (event: VisionDeskUpdateEvent) => void;
  readonly onPollFallback?: () => void;
}

type PanelLoadErrorState =
  | { readonly kind: 'auth-required' }
  | { readonly kind: 'unavailable'; readonly status?: number }
  | { readonly kind: 'not-found' };

function pickNoticeText(language: LanguageCode, metadata: RoomCameraMetadata): string {
  switch (language) {
    case 'en':
      return metadata.noticeTextEn;
    case 'ja':
      return metadata.noticeTextJa;
    default:
      return metadata.noticeTextVi;
  }
}

function mapOverlayToLegendStatus(item: RoomCameraOverlayItem): LegendStatus {
  if (item.effectiveStatus === 'AVAILABLE') {
    return 'outlet-available';
  }
  if (item.effectiveStatus === 'IN_USE') {
    return 'outlet-in-use';
  }
  if (item.effectiveStatus === 'MAINTENANCE') {
    return 'maintenance';
  }
  return 'no-outlet';
}

function mapHealthChipClass(healthStatus: CameraHealthStatus): string {
  switch (healthStatus) {
    case 'ONLINE':
      return 'pl-chip-up';
    case 'DEGRADED':
      return 'pl-chip-loading';
    case 'OFFLINE':
    case 'DISABLED':
      return 'pl-chip-down';
  }
}

interface OverlayPalette {
  readonly available: string;
  readonly inUse: string;
  readonly maintenance: string;
  readonly noOutlet: string;
  readonly textInverse: string;
  readonly bgSurface: string;
  readonly textPrimary: string;
}

function readOverlayPalette(element: HTMLElement): OverlayPalette {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return {
      available: 'currentColor',
      inUse: 'currentColor',
      maintenance: 'currentColor',
      noOutlet: 'currentColor',
      textInverse: 'currentColor',
      bgSurface: 'Canvas',
      textPrimary: 'CanvasText',
    };
  }
  const styles = window.getComputedStyle(element);
  const readVar = (name: string, fallback: string) =>
    styles.getPropertyValue(name).trim() || fallback;
  return {
    available: readVar('--pl-status-outlet-available-solid', 'currentColor'),
    inUse: readVar('--pl-status-outlet-in-use-solid', 'currentColor'),
    maintenance: readVar('--pl-status-maintenance-solid', 'currentColor'),
    noOutlet: readVar('--pl-status-no-outlet-solid', 'currentColor'),
    textInverse: readVar('--pl-text-inverse', 'Canvas'),
    bgSurface: readVar('--pl-bg-surface', 'Canvas'),
    textPrimary: readVar('--pl-text-primary', 'CanvasText'),
  };
}

function resolveStatusStrokeColor(status: DeskStatus, palette: OverlayPalette): string {
  switch (status) {
    case 'AVAILABLE':
      return palette.available;
    case 'IN_USE':
      return palette.inUse;
    case 'MAINTENANCE':
      return palette.maintenance;
    default:
      return palette.noOutlet;
  }
}

function drawPolygonOverlays(
  canvas: HTMLCanvasElement,
  overlays: readonly RoomCameraOverlayItem[],
  videoWidth: number,
  videoHeight: number,
  statusLabels: Record<RoomCameraOverlayItem['visionStatus'], string>,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return;
  }
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  if (width <= 0 || height <= 0) {
    return;
  }

  const palette = readOverlayPalette(canvas);
  const refW = videoWidth > 0 ? videoWidth : width;
  const refH = videoHeight > 0 ? videoHeight : height;

  for (const item of overlays) {
    const polygon = item.polygon;
    if (!polygon || polygon.length < 3) {
      continue;
    }

    const points = polygon.map(([rawX, rawY]) => {
      const isNormalized = rawX >= 0 && rawX <= 1 && rawY >= 0 && rawY <= 1;
      return [
        isNormalized ? rawX * width : (rawX / refW) * width,
        isNormalized ? rawY * height : (rawY / refH) * height,
      ] as const;
    });

    const strokeColor = resolveStatusStrokeColor(item.effectiveStatus, palette);
    ctx.save();
    ctx.beginPath();
    points.forEach(([px, py], idx) => {
      if (idx === 0) {
        ctx.moveTo(px, py);
      } else {
        ctx.lineTo(px, py);
      }
    });
    ctx.closePath();

    if (item.effectiveStatus === 'IN_USE') {
      ctx.setLineDash([]);
    } else if (item.effectiveStatus === 'AVAILABLE') {
      ctx.setLineDash([]);
    } else {
      ctx.setLineDash([6, 4]);
    }

    ctx.lineWidth = 2.5;
    ctx.strokeStyle = strokeColor;
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = strokeColor;
    ctx.fill();

    // Draw 45-degree diagonal hatch inside IN_USE polygons for color-blind shape/pattern parity.
    if (item.effectiveStatus === 'IN_USE') {
      ctx.save();
      ctx.clip();
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 1.5;
      for (let offset = -height; offset < width + height; offset += 10) {
        ctx.beginPath();
        ctx.moveTo(offset, 0);
        ctx.lineTo(offset + height, height);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.globalAlpha = 0.95;
    ctx.stroke();

    const centroidX = points.reduce((sum, [px]) => sum + px, 0) / points.length;
    const centroidY = points.reduce((sum, [, py]) => sum + py, 0) / points.length;
    const labelText = `${item.deskCode} · ${statusLabels[item.visionStatus]}`;

    ctx.font = '700 11px "JetBrains Mono", "Inter", sans-serif';
    const textWidth = ctx.measureText(labelText).width;
    const boxW = textWidth + 12;
    const boxH = 20;
    const boxX = Math.max(4, Math.min(width - boxW - 4, centroidX - boxW / 2));
    const boxY = Math.max(4, Math.min(height - boxH - 4, centroidY - boxH / 2));

    ctx.setLineDash([]);
    ctx.fillStyle = palette.bgSurface;
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.rect(boxX, boxY, boxW, boxH);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = palette.textPrimary;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, boxX + boxW / 2, boxY + boxH / 2);
    ctx.restore();
  }
}

function disposeMediaElement(video: HTMLVideoElement | null): void {
  if (!video) {
    return;
  }
  try {
    video.pause();
  } catch {
    // Ignore media pause errors in headless/jsdom environments.
  }
  video.removeAttribute('src');
  try {
    video.load();
  } catch {
    // Ignore media load errors in headless/jsdom environments.
  }
}

function toOfflineUnknownOverlays(
  overlays: readonly RoomCameraOverlayItem[],
): readonly RoomCameraOverlayItem[] {
  return overlays.map((item) => ({
    ...item,
    visionStatus: item.monitored ? 'UNKNOWN' : 'UNMONITORED',
    confidence: null,
    observedAt: null,
    advisoryFlag: null,
  }));
}

function synthesizeCameraStatusEvent(data: RoomCameraMetadata): CameraStatusUpdateEvent {
  return {
    roomCode: data.roomCode,
    cameraCode: data.cameraCode,
    enabled: data.enabled,
    healthStatus: data.healthStatus,
    sourceKind: data.sourceKind,
    isDemo: data.isDemo,
    blurEnforced: data.blurEnforced,
    loopEpochAt: data.loopEpochAt,
    loopDurationMs: data.loopDurationMs,
    serverNow: data.serverNow,
    overlays: data.overlays,
  };
}

function isStreamableCamera(data: RoomCameraMetadata): boolean {
  return data.enabled && data.healthStatus !== 'OFFLINE' && data.healthStatus !== 'DISABLED';
}

function isTerminalLoadError(err: PanelLoadErrorState): boolean {
  return err.kind === 'auth-required' || err.kind === 'not-found';
}

export function RoomCameraPanel({
  roomCode,
  apiClient = defaultApiClient,
  isAuthenticated = true,
  nowMs: injectedNowMs,
  eventSourceFactory,
  onClose,
  onOverlaysUpdate,
  onCameraStatusChange,
  onVisionDeskUpdate,
  onPollFallback,
}: RoomCameraPanelProps) {
  const { language, t } = useI18n();
  const { nowMs: contextNowMs } = useClock();
  const nowMs = injectedNowMs ?? contextNowMs;
  const { pathname, search } = useLocation();
  const loginTarget = `/login?next=${encodeURIComponent(`${pathname}${search}`)}`;

  const panelRef = useRef<HTMLElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onOverlaysUpdateRef = useRef(onOverlaysUpdate);
  const onCameraStatusChangeRef = useRef(onCameraStatusChange);
  const onVisionDeskUpdateRef = useRef(onVisionDeskUpdate);
  const onPollFallbackRef = useRef(onPollFallback);
  const metadataSyncAbortRef = useRef<AbortController | null>(null);
  const metadataSyncSeqRef = useRef(0);
  const isMountedRef = useRef<boolean>(true);

  const [metadata, setMetadata] = useState<RoomCameraMetadata | null>(null);
  const [loadError, setLoadError] = useState<PanelLoadErrorState | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [streamError, setStreamError] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [showOverlays, setShowOverlays] = useState<boolean>(true);
  const [isPip, setIsPip] = useState<boolean>(false);
  const [reloadSeq, setReloadSeq] = useState<number>(0);
  const [streamRecoverySeq, setStreamRecoverySeq] = useState<number>(0);

  const metadataRef = useRef<RoomCameraMetadata | null>(metadata);
  const streamErrorRef = useRef<boolean>(streamError);

  useEffect(() => {
    onOverlaysUpdateRef.current = onOverlaysUpdate;
    onCameraStatusChangeRef.current = onCameraStatusChange;
    onVisionDeskUpdateRef.current = onVisionDeskUpdate;
    onPollFallbackRef.current = onPollFallback;
  }, [onCameraStatusChange, onOverlaysUpdate, onPollFallback, onVisionDeskUpdate]);

  useEffect(() => {
    metadataRef.current = metadata;
  }, [metadata]);

  useEffect(() => {
    streamErrorRef.current = streamError;
  }, [streamError]);

  const invalidateMetadataSync = useCallback((): number => {
    metadataSyncSeqRef.current += 1;
    metadataSyncAbortRef.current?.abort();
    metadataSyncAbortRef.current = null;
    return metadataSyncSeqRef.current;
  }, []);

  const startMetadataSync = useCallback((): {
    readonly controller: AbortController;
    readonly seq: number;
  } => {
    metadataSyncAbortRef.current?.abort();
    const controller = new AbortController();
    metadataSyncAbortRef.current = controller;
    const seq = ++metadataSyncSeqRef.current;
    return { controller, seq };
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      invalidateMetadataSync();
    };
  }, [invalidateMetadataSync]);

  const disposeVideoElement = useCallback(() => {
    disposeMediaElement(videoRef.current);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return;
      }
      if (
        hasActiveBrandSplash() ||
        (typeof document !== 'undefined' &&
          (document.querySelector('[data-pl-select-open="true"]') !== null ||
            document.querySelector('.pl-ai-drawer') !== null ||
            document.querySelector('.pl-ws-inspector-card') !== null))
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      disposeVideoElement();
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [disposeVideoElement, onClose]);

  const resolveLoadError = (error: unknown): PanelLoadErrorState => {
    if (error instanceof ApiError) {
      if (error.status === 401 || error.code === 'UNAUTHORIZED_STAFF') {
        return { kind: 'auth-required' };
      }
      if (error.status === 404 || error.code === 'RESOURCE_NOT_FOUND') {
        return { kind: 'not-found' };
      }
      return { kind: 'unavailable', status: error.status };
    }
    return { kind: 'unavailable' };
  };

  useEffect(() => {
    const { controller, seq } = startMetadataSync();
    getRoomCamera(roomCode, apiClient, controller.signal, {
      skipAuthRefresh: !isAuthenticated,
    })
      .then((data) => {
        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          seq !== metadataSyncSeqRef.current
        ) {
          return;
        }
        metadataRef.current = data;
        setMetadata(data);
        setLoadError(null);
        streamErrorRef.current = false;
        setStreamError(false);
        setIsLoading(false);
        if (isStreamableCamera(data)) {
          onOverlaysUpdateRef.current?.(data.overlays);
        } else {
          onCameraStatusChangeRef.current?.(synthesizeCameraStatusEvent(data));
        }
      })
      .catch((error: unknown) => {
        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          seq !== metadataSyncSeqRef.current ||
          isAbortError(error)
        ) {
          return;
        }
        setIsLoading(false);
        setLoadError(resolveLoadError(error));
      });
    return () => {
      controller.abort();
      invalidateMetadataSync();
    };
  }, [apiClient, invalidateMetadataSync, isAuthenticated, reloadSeq, roomCode, startMetadataSync]);

  const handleVisionDeskUpdate = useCallback(
    (event: VisionDeskUpdateEvent) => {
      const prev = metadataRef.current;
      if (!prev || event.roomCode !== prev.roomCode) {
        return;
      }
      // Invalidate any prior in-flight getRoomCamera so stale snapshots cannot overwrite newer SSE desk data.
      invalidateMetadataSync();
      const nextOverlays = event.overlays ?? prev.overlays;
      const nextMetadata: RoomCameraMetadata = {
        ...prev,
        ...(event.loopEpochAt !== undefined ? { loopEpochAt: event.loopEpochAt } : {}),
        ...(event.loopDurationMs !== undefined ? { loopDurationMs: event.loopDurationMs } : {}),
        ...(event.serverNow ? { serverNow: event.serverNow } : {}),
        overlays: nextOverlays,
      };
      metadataRef.current = nextMetadata;
      setMetadata((current) => {
        if (!current || event.roomCode !== current.roomCode) {
          return current;
        }
        return {
          ...current,
          ...(event.loopEpochAt !== undefined ? { loopEpochAt: event.loopEpochAt } : {}),
          ...(event.loopDurationMs !== undefined ? { loopDurationMs: event.loopDurationMs } : {}),
          ...(event.serverNow ? { serverNow: event.serverNow } : {}),
          overlays: event.overlays ?? current.overlays,
        };
      });
      onOverlaysUpdateRef.current?.(nextOverlays);
      onVisionDeskUpdateRef.current?.(event);
    },
    [invalidateMetadataSync],
  );

  const handleCameraStatusUpdate = useCallback(
    (event: CameraStatusUpdateEvent) => {
      const prev = metadataRef.current;
      if (!prev || event.roomCode !== prev.roomCode) {
        return;
      }
      const isNonStreamable =
        !event.enabled ||
        event.healthStatus === 'OFFLINE' ||
        event.healthStatus === 'DISABLED';

      if (isNonStreamable) {
        invalidateMetadataSync();
        const nextOverlays =
          event.overlays && event.overlays.length > 0
            ? event.overlays
            : toOfflineUnknownOverlays(prev.overlays);
        const nextMetadata: RoomCameraMetadata = {
          ...prev,
          enabled: event.enabled,
          healthStatus: event.healthStatus,
          ...(event.sourceKind ? { sourceKind: event.sourceKind } : {}),
          ...(event.isDemo !== undefined ? { isDemo: event.isDemo } : {}),
          ...(event.blurEnforced !== undefined ? { blurEnforced: event.blurEnforced } : {}),
          ...(event.loopEpochAt !== undefined ? { loopEpochAt: event.loopEpochAt } : {}),
          ...(event.loopDurationMs !== undefined ? { loopDurationMs: event.loopDurationMs } : {}),
          ...(event.serverNow ? { serverNow: event.serverNow } : {}),
          overlays: nextOverlays,
        };
        metadataRef.current = nextMetadata;
        setMetadata((current) => {
          if (!current || event.roomCode !== current.roomCode) {
            return current;
          }
          return {
            ...current,
            enabled: event.enabled,
            healthStatus: event.healthStatus,
            ...(event.sourceKind ? { sourceKind: event.sourceKind } : {}),
            ...(event.isDemo !== undefined ? { isDemo: event.isDemo } : {}),
            ...(event.blurEnforced !== undefined ? { blurEnforced: event.blurEnforced } : {}),
            ...(event.loopEpochAt !== undefined ? { loopEpochAt: event.loopEpochAt } : {}),
            ...(event.loopDurationMs !== undefined
              ? { loopDurationMs: event.loopDurationMs }
              : {}),
            ...(event.serverNow ? { serverNow: event.serverNow } : {}),
            overlays:
              event.overlays && event.overlays.length > 0
                ? event.overlays
                : toOfflineUnknownOverlays(current.overlays),
          };
        });
        onCameraStatusChangeRef.current?.(event);
        return;
      }

      const wasNonStreamable =
        !prev.enabled ||
        prev.healthStatus === 'OFFLINE' ||
        prev.healthStatus === 'DISABLED' ||
        streamErrorRef.current;
      const loopEpochChanged =
        event.loopEpochAt !== undefined && event.loopEpochAt !== prev.loopEpochAt;

      streamErrorRef.current = false;
      setStreamError(false);
      if (wasNonStreamable || loopEpochChanged) {
        setStreamRecoverySeq((prevSeq) => prevSeq + 1);
      }

      const nextOverlays =
        event.overlays && event.overlays.length > 0 ? event.overlays : prev.overlays;
      const nextMetadata: RoomCameraMetadata = {
        ...prev,
        enabled: event.enabled,
        healthStatus: event.healthStatus,
        ...(event.sourceKind ? { sourceKind: event.sourceKind } : {}),
        ...(event.isDemo !== undefined ? { isDemo: event.isDemo } : {}),
        ...(event.blurEnforced !== undefined ? { blurEnforced: event.blurEnforced } : {}),
        ...(event.loopEpochAt !== undefined ? { loopEpochAt: event.loopEpochAt } : {}),
        ...(event.loopDurationMs !== undefined ? { loopDurationMs: event.loopDurationMs } : {}),
        ...(event.serverNow ? { serverNow: event.serverNow } : {}),
        overlays: nextOverlays,
      };
      metadataRef.current = nextMetadata;
      setMetadata((current) => {
        if (!current || event.roomCode !== current.roomCode) {
          return current;
        }
        return {
          ...current,
          enabled: event.enabled,
          healthStatus: event.healthStatus,
          ...(event.sourceKind ? { sourceKind: event.sourceKind } : {}),
          ...(event.isDemo !== undefined ? { isDemo: event.isDemo } : {}),
          ...(event.blurEnforced !== undefined ? { blurEnforced: event.blurEnforced } : {}),
          ...(event.loopEpochAt !== undefined ? { loopEpochAt: event.loopEpochAt } : {}),
          ...(event.loopDurationMs !== undefined ? { loopDurationMs: event.loopDurationMs } : {}),
          ...(event.serverNow ? { serverNow: event.serverNow } : {}),
          overlays: event.overlays && event.overlays.length > 0 ? event.overlays : current.overlays,
        };
      });

      const { controller, seq } = startMetadataSync();
      void getRoomCamera(roomCode, apiClient, controller.signal, {
        skipAuthRefresh: !isAuthenticated,
      })
        .then((data) => {
          if (
            !isMountedRef.current ||
            controller.signal.aborted ||
            seq !== metadataSyncSeqRef.current
          ) {
            return;
          }
          const latestEpochChanged =
            metadataRef.current !== null && data.loopEpochAt !== metadataRef.current.loopEpochAt;
          if (latestEpochChanged || streamErrorRef.current) {
            setStreamRecoverySeq((prevSeq) => prevSeq + 1);
          }
          metadataRef.current = data;
          setMetadata(data);
          setLoadError(null);
          streamErrorRef.current = false;
          setStreamError(false);
          if (!onCameraStatusChangeRef.current && isStreamableCamera(data)) {
            onOverlaysUpdateRef.current?.(data.overlays);
          }
        })
        .catch((error: unknown) => {
          if (
            !isMountedRef.current ||
            controller.signal.aborted ||
            seq !== metadataSyncSeqRef.current ||
            isAbortError(error)
          ) {
            return;
          }
          const resolved = resolveLoadError(error);
          if (metadataRef.current === null || isTerminalLoadError(resolved)) {
            setLoadError(resolved);
          }
        });

      onCameraStatusChangeRef.current?.(event);
    },
    [apiClient, invalidateMetadataSync, isAuthenticated, roomCode, startMetadataSync],
  );

  const handlePollFallback = useCallback(() => {
    const { controller, seq } = startMetadataSync();

    void getRoomCamera(roomCode, apiClient, controller.signal, {
      skipAuthRefresh: !isAuthenticated,
    })
      .then((data) => {
        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          seq !== metadataSyncSeqRef.current
        ) {
          return;
        }
        const prev = metadataRef.current;
        const isRecoveringOnline =
          data.enabled && (data.healthStatus === 'ONLINE' || data.healthStatus === 'DEGRADED');
        const wasNonStreamable =
          !prev ||
          !prev.enabled ||
          prev.healthStatus === 'OFFLINE' ||
          prev.healthStatus === 'DISABLED' ||
          streamErrorRef.current;
        const loopEpochChanged = prev !== null && data.loopEpochAt !== prev.loopEpochAt;
        if (isRecoveringOnline && (wasNonStreamable || loopEpochChanged)) {
          setStreamRecoverySeq((prevSeq) => prevSeq + 1);
        }
        metadataRef.current = data;
        setMetadata(data);
        setLoadError(null);
        streamErrorRef.current = false;
        setStreamError(false);
        if (!onPollFallbackRef.current && isStreamableCamera(data)) {
          onOverlaysUpdateRef.current?.(data.overlays);
        }
      })
      .catch((error: unknown) => {
        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          seq !== metadataSyncSeqRef.current ||
          isAbortError(error)
        ) {
          return;
        }
        const resolved = resolveLoadError(error);
        if (metadataRef.current === null || isTerminalLoadError(resolved)) {
          setLoadError(resolved);
        }
      });
    onPollFallbackRef.current?.();
  }, [apiClient, isAuthenticated, roomCode, startMetadataSync]);

  const canSubscribeSse =
    isAuthenticated &&
    loadError === null &&
    metadata !== null &&
    metadata.hasCamera;

  const sseStatus = useRoomVisionSse({
    roomCode,
    enabled: canSubscribeSse,
    onVisionDeskUpdate: handleVisionDeskUpdate,
    onCameraStatusUpdate: handleCameraStatusUpdate,
    onPollFallback: handlePollFallback,
    eventSourceFactory,
  });

  const isSafeToStream = metadata !== null && (metadata.isDemo || metadata.blurEnforced);
  const canRenderVideoStream =
    loadError === null &&
    !streamError &&
    metadata !== null &&
    metadata.hasCamera &&
    metadata.enabled &&
    metadata.healthStatus !== 'DISABLED' &&
    metadata.healthStatus !== 'OFFLINE' &&
    isSafeToStream;

  useEffect(() => {
    if (!canRenderVideoStream) {
      disposeMediaElement(videoRef.current);
      return undefined;
    }
    // Capture the mounted <video> node because React 19 clears refs before unmount effect cleanups run.
    const mountedVideo = videoRef.current;
    return () => {
      disposeMediaElement(mountedVideo);
    };
  }, [canRenderVideoStream]);

  const clockSync = useServerLoopClockSync({
    videoRef,
    serverNowIso: metadata?.serverNow,
    loopEpochAtIso: metadata?.loopEpochAt,
    loopDurationMs: metadata?.loopDurationMs,
    enabled: canRenderVideoStream,
    nowMs,
  });

  const streamUrl = useMemo(() => {
    if (!metadata) {
      return getRoomCameraStreamUrl(roomCode);
    }
    const rawUrl = metadata.streamUrl?.trim();
    if (!rawUrl || rawUrl.includes('token=')) {
      return getRoomCameraStreamUrl(roomCode);
    }
    return rawUrl;
  }, [metadata, roomCode]);

  const redrawOverlayCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    if (!showOverlays || !metadata || !canRenderVideoStream) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    const video = videoRef.current;
    const rect = canvas.getBoundingClientRect();
    const targetW = Math.max(1, Math.round(rect.width || canvas.clientWidth || 640));
    const targetH = Math.max(1, Math.round(rect.height || canvas.clientHeight || 360));
    if (canvas.width !== targetW) {
      canvas.width = targetW;
    }
    if (canvas.height !== targetH) {
      canvas.height = targetH;
    }
    drawPolygonOverlays(
      canvas,
      metadata.overlays,
      video?.videoWidth ?? targetW,
      video?.videoHeight ?? targetH,
      t.vision.statusLabels,
    );
  }, [canRenderVideoStream, metadata, showOverlays, t.vision.statusLabels]);

  useEffect(() => {
    redrawOverlayCanvas();
  }, [redrawOverlayCanvas, clockSync.expectedSec]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver !== 'function') {
      return undefined;
    }
    const observer = new ResizeObserver(() => {
      redrawOverlayCanvas();
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [redrawOverlayCanvas]);

  const handleTogglePlayPause = () => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    if (video.paused) {
      setIsPlaying(true);
      try {
        const playResult = video.play();
        if (playResult && typeof playResult.catch === 'function') {
          void playResult.catch(() => {
            setIsPlaying(false);
          });
        }
      } catch {
        setIsPlaying(false);
      }
      clockSync.resyncNow(false);
    } else {
      try {
        video.pause();
      } catch {
        // Ignore pause error in synthetic environments.
      }
      setIsPlaying(false);
    }
  };

  const handleClose = () => {
    disposeVideoElement();
    onClose();
  };

  const handleRetry = () => {
    setLoadError(null);
    streamErrorRef.current = false;
    setStreamError(false);
    setIsLoading(true);
    setReloadSeq((prev) => prev + 1);
  };

  const noticeText = metadata ? pickNoticeText(language, metadata) : '';
  const syncedSecondsText =
    clockSync.expectedSec !== null ? clockSync.expectedSec.toFixed(1) : '0.0';

  return (
    <section
      ref={panelRef}
      className={`pl-vision-panel ${isPip ? 'is-pip' : ''}`.trim()}
      data-testid="room-camera-panel"
      data-room-code={roomCode}
      aria-label={t.vision.panelTitle(roomCode)}
    >
      <div className="pl-vision-header">
        <div className="pl-vision-title-group">
          <h3 className="pl-vision-title">
            <Icon name="pl-room-camera" size={20} />
            <span>{t.vision.panelTitle(roomCode)}</span>
          </h3>

          {metadata && (
            <div className="pl-vision-badges">
              {metadata.isDemo && (
                <span className="pl-chip pl-chip-loading" data-testid="vision-demo-badge">
                  {t.vision.demoBadge}
                </span>
              )}
              <span
                className={`pl-chip ${mapHealthChipClass(metadata.healthStatus)}`}
                data-testid="vision-health-badge"
              >
                {metadata.healthStatus === 'ONLINE' && !metadata.isDemo
                  ? t.vision.liveBadge
                  : t.vision.healthBadges[metadata.healthStatus]}
              </span>
            </div>
          )}
        </div>

        <div className="pl-vision-header-actions">
          <button
            type="button"
            className="pl-btn pl-ws-compact-btn"
            aria-pressed={isPip}
            onClick={() => setIsPip((prev) => !prev)}
            aria-label={isPip ? t.vision.pipExpand : t.vision.pipCollapse}
            title={isPip ? t.vision.pipExpand : t.vision.pipCollapse}
          >
            <Icon name="pl-layers" size={16} />
          </button>
          <button
            type="button"
            className="pl-btn pl-ws-compact-btn"
            onClick={handleClose}
            aria-label={t.common.close}
            title={t.common.close}
          >
            <Icon name="pl-close" size={16} />
          </button>
        </div>
      </div>

      {isLoading && !metadata && (
        <p className="pl-note pl-ws-compact-note" role="status">
          {t.common.loading}
        </p>
      )}

      {loadError?.kind === 'auth-required' && (
        <div className="pl-vision-state-box" data-testid="vision-auth-required" role="status">
          <p className="pl-vision-state-title">{t.vision.loginRequiredTitle}</p>
          <p className="pl-vision-state-body">{t.vision.loginRequiredBody}</p>
          <Link to={loginTarget} className="pl-btn pl-btn-primary pl-ws-compact-btn">
            <Icon name="pl-user" size={16} />
            <span>{t.vision.loginRequiredCta}</span>
          </Link>
        </div>
      )}

      {loadError?.kind === 'unavailable' && (
        <div className="pl-vision-state-box" data-testid="vision-unavailable-state" role="alert">
          <p className="pl-vision-state-title">{t.vision.unavailableTitle}</p>
          <p className="pl-vision-state-body">{t.vision.unavailableBody}</p>
          <button type="button" className="pl-btn pl-ws-compact-btn" onClick={handleRetry}>
            <Icon name="pl-refresh" size={16} />
            <span>{t.common.retry}</span>
          </button>
        </div>
      )}

      {loadError?.kind === 'not-found' && (
        <div className="pl-vision-state-box" data-testid="vision-not-found-state" role="status">
          <p className="pl-vision-state-title">{t.vision.unavailableTitle}</p>
          <p className="pl-vision-state-body">{t.vision.unavailableBody}</p>
        </div>
      )}

      {!loadError && metadata && (
        <>
          {noticeText && (
            <p className="pl-vision-notice" data-testid="vision-privacy-notice">
              {noticeText}
            </p>
          )}

          {!metadata.enabled || metadata.healthStatus === 'DISABLED' ? (
            <div className="pl-vision-state-box" data-testid="vision-disabled-state" role="status">
              <p className="pl-vision-state-title">{t.vision.disabledTitle}</p>
              <p className="pl-vision-state-body">{t.vision.disabledBody}</p>
            </div>
          ) : metadata.healthStatus === 'OFFLINE' ? (
            <div className="pl-vision-state-box" data-testid="vision-offline-state" role="status">
              <p className="pl-vision-state-title">{t.vision.offlineTitle}</p>
              <p className="pl-vision-state-body">{t.vision.offlineBody}</p>
            </div>
          ) : !isSafeToStream ? (
            <div className="pl-vision-state-box" data-testid="vision-nondemo-refused" role="status">
              <p className="pl-vision-state-title">{t.vision.nonDemoRefusedTitle}</p>
              <p className="pl-vision-state-body">{t.vision.nonDemoRefusedBody}</p>
            </div>
          ) : streamError ? (
            <div className="pl-vision-state-box" data-testid="vision-stream-error" role="alert">
              <p className="pl-vision-state-title">{t.vision.unavailableTitle}</p>
              <p className="pl-vision-state-body">{t.vision.streamLoadError}</p>
              <button type="button" className="pl-btn pl-ws-compact-btn" onClick={handleRetry}>
                <Icon name="pl-refresh" size={16} />
                <span>{t.common.retry}</span>
              </button>
            </div>
          ) : (
            <>
              <div className="pl-vision-stage">
                <video
                  key={streamRecoverySeq}
                  ref={videoRef}
                  className="pl-vision-video"
                  data-testid="vision-video-element"
                  src={streamUrl}
                  controls={false}
                  controlsList="nodownload noplaybackrate"
                  disablePictureInPicture
                  playsInline
                  muted
                  loop
                  autoPlay
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onError={() => {
                    streamErrorRef.current = true;
                    setStreamError(true);
                  }}
                />
                <canvas
                  ref={canvasRef}
                  className="pl-vision-canvas"
                  data-testid="vision-polygon-canvas"
                  aria-hidden="true"
                />
              </div>

              <div className="pl-vision-controls">
                <div className="pl-vision-control-buttons">
                  <button
                    type="button"
                    className="pl-btn pl-ws-compact-btn"
                    onClick={handleTogglePlayPause}
                  >
                    <Icon name={isPlaying ? 'pl-pause' : 'pl-play'} size={16} />
                    <span>{isPlaying ? t.vision.pauseVideo : t.vision.playVideo}</span>
                  </button>

                  <button
                    type="button"
                    className="pl-btn pl-ws-compact-btn"
                    aria-pressed={showOverlays}
                    onClick={() => setShowOverlays((prev) => !prev)}
                  >
                    <Icon name={showOverlays ? 'pl-eye-off' : 'pl-eye'} size={16} />
                    <span>{showOverlays ? t.vision.hideOverlay : t.vision.showOverlay}</span>
                  </button>

                  <button
                    type="button"
                    className="pl-btn pl-ws-compact-btn"
                    onClick={() => clockSync.resyncNow(true)}
                  >
                    <Icon name="pl-clock" size={16} />
                    <span>{t.vision.resyncClock}</span>
                  </button>
                </div>

                <div className="pl-vision-meta-row">
                  <span className="pl-chip pl-tabular" data-testid="vision-clock-sync-chip">
                    {t.vision.clockSyncMeta(syncedSecondsText)}
                  </span>
                  <span className="pl-chip" data-testid="vision-sse-status-chip">
                    {sseStatus.isConnected
                      ? t.vision.sseConnected
                      : sseStatus.isPollingFallback
                        ? t.vision.sseFallbackPolling
                        : t.vision.sseReconnecting}
                  </span>
                </div>
              </div>
            </>
          )}

          {metadata.overlays.length > 0 ? (
            <ul
              className="pl-vision-overlay-list"
              aria-label={t.vision.overlayLegendTitle}
              data-testid="vision-overlay-list"
            >
              {metadata.overlays.map((item) => (
                <li key={`${item.deskId}-${item.deskCode}`} className="pl-vision-overlay-item">
                  <StatusMarker status={mapOverlayToLegendStatus(item)} />
                  <span className="pl-mono pl-tabular">{item.deskCode}</span>
                  <span>{t.vision.statusLabels[item.visionStatus]}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="pl-note pl-ws-compact-note">{t.vision.noOverlayNotice}</p>
          )}
        </>
      )}
    </section>
  );
}

export default RoomCameraPanel;
