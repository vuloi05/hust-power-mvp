import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { useI18n } from '../../i18n';
import type { AuthCropErrorKey } from './authUiError';

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const AVATAR_OUTPUT_SIZE = 512;
const AVATAR_PREVIEW_SIZE = 220;

export interface AvatarCropperProps {
  readonly file: File;
  readonly isUploading: boolean;
  readonly onConfirm: (blob: Blob, filename: string) => void;
  readonly onCancel: () => void;
  readonly onError: (errorKey: AuthCropErrorKey) => void;
}

export function AvatarCropper({
  file,
  isUploading,
  onConfirm,
  onCancel,
  onError,
}: AvatarCropperProps) {
  const { t } = useI18n();
  const zoomId = useId();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const onErrorRef = useRef(onError);
  const [imageReady, setImageReady] = useState<boolean>(false);
  const [zoom, setZoom] = useState<number>(1);
  const [offsetX, setOffsetX] = useState<number>(0);
  const [offsetY, setOffsetY] = useState<number>(0);
  const dragOriginRef = useRef<{ x: number; y: number; startX: number; startY: number } | null>(
    null,
  );

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    let active = true;
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (!active) {
        return;
      }
      imageRef.current = img;
      setImageReady(true);
    };
    img.onerror = () => {
      if (!active) {
        return;
      }
      imageRef.current = null;
      onErrorRef.current('profile.cropProcessingError');
    };
    img.src = objectUrl;

    return () => {
      active = false;
      URL.revokeObjectURL(objectUrl);
      imageRef.current = null;
    };
  }, [file]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const img = imageRef.current;
    if (!canvas || !img || !imageReady) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    const size = AVATAR_PREVIEW_SIZE;
    ctx.clearRect(0, 0, size, size);

    const minDim = Math.max(1, Math.min(img.naturalWidth, img.naturalHeight));
    const cropDim = minDim / zoom;
    const maxPanX = Math.max(0, (img.naturalWidth - cropDim) / 2);
    const maxPanY = Math.max(0, (img.naturalHeight - cropDim) / 2);
    const centerX = img.naturalWidth / 2 - offsetX * maxPanX;
    const centerY = img.naturalHeight / 2 - offsetY * maxPanY;
    const sx = Math.max(0, Math.min(img.naturalWidth - cropDim, centerX - cropDim / 2));
    const sy = Math.max(0, Math.min(img.naturalHeight - cropDim, centerY - cropDim / 2));

    ctx.drawImage(img, sx, sy, cropDim, cropDim, 0, 0, size, size);
  }, [imageReady, offsetX, offsetY, zoom]);

  const handleConfirm = () => {
    const img = imageRef.current;
    if (!img || !imageReady || isUploading) {
      return;
    }

    const outCanvas = document.createElement('canvas');
    outCanvas.width = AVATAR_OUTPUT_SIZE;
    outCanvas.height = AVATAR_OUTPUT_SIZE;
    const ctx = outCanvas.getContext('2d');
    if (!ctx) {
      onErrorRef.current('profile.cropProcessingError');
      return;
    }

    const minDim = Math.max(1, Math.min(img.naturalWidth, img.naturalHeight));
    const cropDim = minDim / zoom;
    const maxPanX = Math.max(0, (img.naturalWidth - cropDim) / 2);
    const maxPanY = Math.max(0, (img.naturalHeight - cropDim) / 2);
    const centerX = img.naturalWidth / 2 - offsetX * maxPanX;
    const centerY = img.naturalHeight / 2 - offsetY * maxPanY;
    const sx = Math.max(0, Math.min(img.naturalWidth - cropDim, centerX - cropDim / 2));
    const sy = Math.max(0, Math.min(img.naturalHeight - cropDim, centerY - cropDim / 2));

    ctx.drawImage(img, sx, sy, cropDim, cropDim, 0, 0, AVATAR_OUTPUT_SIZE, AVATAR_OUTPUT_SIZE);
    outCanvas.toBlob(
      (blob) => {
        if (!blob) {
          onErrorRef.current('profile.cropProcessingError');
          return;
        }
        if (blob.size > AVATAR_MAX_BYTES) {
          onErrorRef.current('profile.cropFileTooLarge');
          return;
        }
        onConfirm(blob, 'avatar.jpg');
      },
      'image/jpeg',
      0.9,
    );
  };

  return (
    <div className="pl-avatar-cropper">
      <div className="pl-avatar-cropper-header">
        <strong>{t.profile.cropTitle}</strong>
      </div>
      <div className="pl-avatar-cropper-stage">
        <canvas
          ref={canvasRef}
          width={AVATAR_PREVIEW_SIZE}
          height={AVATAR_PREVIEW_SIZE}
          className="pl-avatar-cropper-canvas"
          onPointerDown={(event) => {
            dragOriginRef.current = {
              x: event.clientX,
              y: event.clientY,
              startX: offsetX,
              startY: offsetY,
            };
          }}
          onPointerMove={(event) => {
            const drag = dragOriginRef.current;
            if (!drag) {
              return;
            }
            const dx = (event.clientX - drag.x) / (AVATAR_PREVIEW_SIZE / 2);
            const dy = (event.clientY - drag.y) / (AVATAR_PREVIEW_SIZE / 2);
            setOffsetX(Math.max(-1, Math.min(1, drag.startX + dx)));
            setOffsetY(Math.max(-1, Math.min(1, drag.startY + dy)));
          }}
          onPointerUp={() => {
            dragOriginRef.current = null;
          }}
          onPointerCancel={() => {
            dragOriginRef.current = null;
          }}
        />
      </div>
      <div className="pl-avatar-cropper-controls">
        <label htmlFor={zoomId} className="pl-ws-label">
          {t.profile.cropZoomLabel}
        </label>
        <input
          id={zoomId}
          type="range"
          min={1}
          max={2.5}
          step={0.05}
          value={zoom}
          disabled={isUploading}
          onChange={(event) => setZoom(Number(event.target.value))}
          className="pl-avatar-zoom-range"
        />
      </div>
      <div className="pl-avatar-cropper-actions">
        <button
          type="button"
          className="pl-btn pl-btn-primary pl-ws-compact-btn"
          disabled={!imageReady || isUploading}
          onClick={handleConfirm}
        >
          <Icon name="pl-check" size={16} />
          <span>{isUploading ? t.profile.uploadingAvatarButton : t.profile.cropConfirmButton}</span>
        </button>
        <button
          type="button"
          className="pl-btn pl-ws-compact-btn"
          disabled={isUploading}
          onClick={onCancel}
        >
          <Icon name="pl-close" size={16} />
          <span>{t.profile.cropCancelButton}</span>
        </button>
      </div>
    </div>
  );
}
