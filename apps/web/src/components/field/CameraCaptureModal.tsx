import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import {
  captureVideoFrameAsPhoto,
  compressAttendancePhoto,
  type CompressedPhoto,
} from '../../lib/imageCompression';
import { Modal } from '../admin/Modal';

interface CameraCaptureModalProps {
  open: boolean;
  title?: string;
  onClose: () => void;
  onCapture: (photo: CompressedPhoto) => void;
}

export function CameraCaptureModal({
  open,
  title = 'Take Guest Photo',
  onClose,
  onCapture,
}: CameraCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileFallbackRef = useRef<HTMLInputElement>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'unavailable'>('starting');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;

    let stopped = false;
    let stream: MediaStream | null = null;
    setCameraState('starting');
    setCameraError(null);
    setCaptureError(null);

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraState('unavailable');
        setCameraError('Camera access is not available in this browser. Use a file instead.');
        return;
      }

      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: facingMode },
              width: { ideal: 1280 },
              height: { ideal: 960 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }
      } catch {
        if (!stopped) {
          setCameraState('unavailable');
          setCameraError(
            'Camera permission was denied or no camera was found on this device.'
          );
        }
        return;
      }

      if (stopped) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      const video = videoRef.current;
      if (!video) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        // Ignore autoplay interruption; video metadata may still be playable.
      }

      if (!stopped) {
        setCameraState('active');
      }
    }

    startCamera();

    return () => {
      stopped = true;
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };
  }, [open, facingMode]);

  async function handleCapture() {
    const video = videoRef.current;
    if (!video || cameraState !== 'active') return;
    setCapturing(true);
    setCaptureError(null);
    try {
      const photo = await captureVideoFrameAsPhoto(video, 1280, 0.75);
      onCapture(photo);
    } catch (err) {
      setCaptureError(err instanceof Error ? err.message : 'Could not capture photo');
    } finally {
      setCapturing(false);
    }
  }

  async function handleFallbackFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCapturing(true);
    setCaptureError(null);
    try {
      const photo = await compressAttendancePhoto(file, 1280, 0.75);
      onCapture(photo);
    } catch (err) {
      setCaptureError(err instanceof Error ? err.message : 'Could not process image file');
    } finally {
      setCapturing(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle="Photo is compressed and uploaded in the background so check-in stays fast."
      maxWidthClass="max-w-md"
    >
      <div className="space-y-4">
        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-inverse-surface border border-sand">
          <video
            ref={videoRef}
            playsInline
            muted
            className="w-full h-full object-cover"
            aria-label="Guest camera preview"
          />

          {cameraState === 'starting' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-inverse-surface/90 text-white text-xs">
              <span aria-hidden="true" className="material-symbols-outlined text-2xl animate-pulse">
                photo_camera
              </span>
              <span>Opening camera...</span>
            </div>
          )}

          {cameraState === 'unavailable' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-surface-container-low p-6 text-center">
              <span aria-hidden="true" className="material-symbols-outlined text-3xl text-status-warning">
                videocam_off
              </span>
              <p className="text-xs font-medium text-on-surface-variant leading-relaxed">
                {cameraError}
              </p>
              <button
                type="button"
                disabled={capturing}
                onClick={() => fileFallbackRef.current?.click()}
                className="min-h-[44px] px-4 rounded-xl border border-sand bg-surface-container-lowest text-xs font-semibold text-inverse-surface hover:border-inverse-surface transition-colors"
              >
                {capturing ? 'Processing...' : 'Choose File Instead'}
              </button>
            </div>
          )}
        </div>

        <input
          ref={fileFallbackRef}
          type="file"
          accept="image/*"
          onChange={handleFallbackFile}
          className="hidden"
        />

        {captureError && (
          <p role="alert" className="text-xs font-medium text-status-danger">
            {captureError}
          </p>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={cameraState !== 'active' || capturing}
            onClick={() => setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))}
            aria-label="Switch camera"
            className="min-h-[48px] px-3.5 rounded-xl border border-sand bg-surface-container-lowest text-xs font-semibold text-inverse-surface inline-flex items-center justify-center gap-1.5 hover:border-inverse-surface disabled:opacity-50 transition-colors shrink-0"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
              flip_camera_ios
            </span>
            <span>Switch</span>
          </button>

          <button
            type="button"
            disabled={cameraState !== 'active' || capturing}
            onClick={handleCapture}
            className="flex-1 min-h-[48px] px-4 rounded-xl bg-inverse-surface text-inverse-primary font-headline font-bold text-sm inline-flex items-center justify-center gap-2 hover:bg-on-surface disabled:opacity-50 transition-colors"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
              photo_camera
            </span>
            <span>{capturing ? 'Capturing...' : 'Capture Photo'}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}
