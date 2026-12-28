import jsQR from 'jsqr';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Modal } from '../admin/Modal';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScan: (code: string) => void;
}

type BarcodeDetectorLike = {
  detect: (source: HTMLVideoElement | HTMLCanvasElement) => Promise<Array<{ rawValue?: string }>>;
};

export function QrScannerModal({ open, onClose, onScan }: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'unavailable'>('starting');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');

  useEffect(() => {
    if (!open) return;
    setManualCode('');
    setCameraError(null);
    setCameraState('starting');

    let stopped = false;
    let stream: MediaStream | null = null;
    let timerId: number | null = null;
    let detected = false;

    async function startScanner() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraState('unavailable');
        setCameraError('Camera access is not available in this browser. Enter the QR code below.');
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
      } catch {
        if (!stopped) {
          setCameraState('unavailable');
          setCameraError('Camera permission was denied or no camera was found. Enter the QR code below.');
        }
        return;
      }

      if (stopped) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const video = videoRef.current;
      if (!video) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        // Ignore autoplay interruption; user can still use manual entry.
      }

      setCameraState('active');

      let nativeDetector: BarcodeDetectorLike | null = null;
      const win = window as unknown as {
        BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
      };
      if (typeof win.BarcodeDetector === 'function') {
        try {
          nativeDetector = new win.BarcodeDetector({ formats: ['qr_code'] });
        } catch {
          nativeDetector = null;
        }
      }

      const scanFrame = async () => {
        if (stopped || detected) return;
        const vid = videoRef.current;
        const canvas = canvasRef.current;
        if (vid && vid.readyState >= 2 && vid.videoWidth > 0 && vid.videoHeight > 0) {
          try {
            if (nativeDetector) {
              const codes = await nativeDetector.detect(vid);
              const raw = codes[0]?.rawValue?.trim();
              if (raw) {
                detected = true;
                onScanRef.current(raw);
                return;
              }
            }
          } catch {
            // Fall through to jsQR decoding.
          }

          if (canvas) {
            const targetW = Math.min(480, vid.videoWidth);
            const scale = targetW / vid.videoWidth;
            const targetH = Math.max(1, Math.round(vid.videoHeight * scale));
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(vid, 0, 0, targetW, targetH);
              const imgData = ctx.getImageData(0, 0, targetW, targetH);
              const decoded = jsQR(imgData.data, targetW, targetH, {
                inversionAttempts: 'dontInvert',
              });
              const value = decoded?.data?.trim();
              if (value) {
                detected = true;
                onScanRef.current(value);
                return;
              }
            }
          }
        }

        timerId = window.setTimeout(scanFrame, 180);
      };

      timerId = window.setTimeout(scanFrame, 250);
    }

    startScanner();

    return () => {
      stopped = true;
      if (timerId !== null) window.clearTimeout(timerId);
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };
  }, [open]);

  function handleManualSubmit(e: FormEvent) {
    e.preventDefault();
    const code = manualCode.trim();
    if (!code) return;
    onScan(code);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Scan Guest QR Code"
      subtitle="Point the rear camera at the guest invitation QR code."
      maxWidthClass="max-w-sm"
    >
      <div className="space-y-4">
        <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-inverse-surface border border-sand">
          <video
            ref={videoRef}
            playsInline
            muted
            className="w-full h-full object-cover"
            aria-label="QR camera preview"
          />
          <canvas ref={canvasRef} className="hidden" aria-hidden="true" />

          {cameraState === 'active' && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-52 h-52 rounded-2xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(20,19,18,0.35)]" />
            </div>
          )}

          {cameraState === 'starting' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-inverse-surface/90 text-white text-xs">
              <span aria-hidden="true" className="material-symbols-outlined text-2xl animate-pulse">
                photo_camera
              </span>
              <span>Starting camera...</span>
            </div>
          )}

          {cameraState === 'unavailable' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface-container-low p-6 text-center">
              <span aria-hidden="true" className="material-symbols-outlined text-3xl text-status-warning">
                videocam_off
              </span>
              <p className="text-xs font-medium text-on-surface-variant leading-relaxed">
                {cameraError}
              </p>
            </div>
          )}
        </div>

        <form onSubmit={handleManualSubmit} className="space-y-2">
          <label htmlFor="manual-qr-input" className="block text-xs font-semibold text-on-surface">
            Manual QR Code Entry
          </label>
          <div className="flex items-center gap-2">
            <input
              id="manual-qr-input"
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="APA-..."
              className="flex-1 min-h-[44px] px-3 rounded-xl bg-surface-container-lowest border border-sand text-sm text-inverse-surface focus:outline-none focus:ring-2 focus:ring-secondary"
            />
            <button
              type="submit"
              disabled={!manualCode.trim()}
              className="min-h-[44px] px-4 rounded-xl bg-inverse-surface text-inverse-primary text-sm font-semibold disabled:opacity-50"
            >
              Find Guest
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
