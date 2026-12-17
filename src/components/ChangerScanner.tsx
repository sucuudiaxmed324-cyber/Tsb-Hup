import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, RefreshCw, X } from 'lucide-react';
import { recognizeBoardImage } from '../lib/changer-ocr';
import { matchChangerFromOcrText } from '../lib/changer-scan';
import { emitTspNotification } from '../lib/tsp-notification-events';
import type { MoneyChanger } from '../lib/tsp-types';

interface ChangerScannerProps {
  open: boolean;
  onClose: () => void;
  moneyChangers: MoneyChanger[];
  onSelectChanger: (changer: MoneyChanger) => void;
}

function drawResizedToCanvas(
  source: HTMLVideoElement | HTMLImageElement,
  srcWidth: number,
  srcHeight: number,
): HTMLCanvasElement {
  const maxWidth = 1600;
  const scale = srcWidth > maxWidth ? maxWidth / srcWidth : 1;
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(source, 0, 0, targetWidth, targetHeight);
  }
  return canvas;
}

export const ChangerScanner: React.FC<ChangerScannerProps> = ({
  open,
  onClose,
  moneyChangers,
  onSelectChanger,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const opTokenRef = useRef<number>(0);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setCameraReady(false);
    stopCamera();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'Camera browser-ka ama qalabkan lagama heli karo. Waxaad isticmaali kartaa Sawir dooro.',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
        },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('denied') || msg.toLowerCase().includes('permission')) {
        setCameraError(
          'Oggolaanshaha camera-ga waa la diiday. Fadlan ka oggolow settings-ka ama isticmaal Sawir dooro.',
        );
      } else {
        setCameraError('Camera-ga lama furi karin. Isku day Camera Retry ama Sawir dooro.');
      }
    }
  }, [stopCamera]);

  useEffect(() => {
    if (open) {
      setStatusMessage(null);
      setProgress(0);
      setBusy(false);
      void startCamera();
    } else {
      opTokenRef.current += 1;
      setBusy(false);
      stopCamera();
    }
    return () => {
      opTokenRef.current += 1;
      stopCamera();
    };
  }, [open, startCamera, stopCamera]);

  const handleClose = () => {
    opTokenRef.current += 1;
    setBusy(false);
    stopCamera();
    onClose();
  };

  const runOcrOnCanvas = async (canvas: HTMLCanvasElement) => {
    if (busy) return;
    const token = ++opTokenRef.current;
    setBusy(true);
    setProgress(10);
    setStatusMessage('Aqoonsiga lambarada ayaa socda...');

    try {
      const text = await recognizeBoardImage(canvas, (p) => {
        if (opTokenRef.current === token) {
          setProgress(Math.round(p * 100));
        }
      });

      if (opTokenRef.current !== token) return;

      const result = matchChangerFromOcrText(text, moneyChangers);
      if (result.matchedChanger) {
        stopCamera();
        onSelectChanger(result.matchedChanger);
        emitTspNotification(
          'Sarrifle waa la helay',
          `${result.matchedChanger.name} (${result.matchedChanger.changer_id})`,
          'success',
        );
        onClose();
        return;
      }

      if (result.matchedDigits) {
        setStatusMessage(
          `Lambar 6-god ah (${result.matchedDigits}) waa la akhriyey, laakiin Partners kuma jiro. Marka hore ku diiwaangeli qaybta Partners.`,
        );
      } else {
        setStatusMessage(
          '6 lambar oo sarrifle ah lama akhrin. Fadlan iftiinka hagaaji oo boodhka u soo dhowee.',
        );
      }
    } catch {
      if (opTokenRef.current === token) {
        setStatusMessage(
          'Aqoonsiga sawirka waa uu fashilmay. Fadlan hubi iftiinka ama mar kale isku day.',
        );
      }
    } finally {
      if (opTokenRef.current === token) {
        setBusy(false);
        setProgress(0);
      }
    }
  };

  const handleCaptureClick = async () => {
    if (busy) return;
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setStatusMessage('Camera weli ma diyaar aha. Fadlan sug ama taabo Camera Retry.');
      return;
    }
    const canvas = drawResizedToCanvas(video, video.videoWidth, video.videoHeight);
    await runOcrOnCanvas(canvas);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || busy) return;

    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Sawirka lama furi karin'));
        img.src = url;
      });
      const canvas = drawResizedToCanvas(img, img.naturalWidth, img.naturalHeight);
      await runOcrOnCanvas(canvas);
    } catch {
      setStatusMessage('Sawirka lama akhriyi karin. Fadlan dooro sawir kale.');
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  if (!open) return null;

  return (
    <div className="tsp-modal-backdrop" role="dialog" aria-modal="true" aria-label="Scan Sarriflaha">
      <div className="tsp-modal-card max-w-md p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Scan Sarriflaha</h2>
            <p className="text-xs text-[var(--tsp-text-muted)]">
              Boodhka sarriflaha ku beeg gudaha kaararka si 6-da lambar loo akhriyo.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Xidh scanner-ka"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--tsp-border)] text-[var(--tsp-text)] hover:bg-[var(--tsp-surface-subtle)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="relative mb-4 aspect-[4/3] w-full overflow-hidden rounded-2xl bg-[#06143D]">
          <video
            ref={videoRef}
            playsInline
            muted
            onLoadedMetadata={() => {
              const v = videoRef.current;
              if (v && v.videoWidth > 0 && v.videoHeight > 0) {
                setCameraReady(true);
              }
            }}
            onCanPlay={() => {
              const v = videoRef.current;
              if (v && v.videoWidth > 0 && v.videoHeight > 0) {
                setCameraReady(true);
              }
            }}
            className="h-full w-full object-cover"
          />

          {/* Frame corners & scanning line */}
          <div className="pointer-events-none absolute inset-6">
            <div className="absolute top-0 left-0 h-7 w-7 rounded-tl-lg border-t-4 border-l-4 border-[#12C9F3]" />
            <div className="absolute top-0 right-0 h-7 w-7 rounded-tr-lg border-t-4 border-r-4 border-[#12C9F3]" />
            <div className="absolute bottom-0 left-0 h-7 w-7 rounded-bl-lg border-b-4 border-l-4 border-[#12C9F3]" />
            <div className="absolute right-0 bottom-0 h-7 w-7 rounded-br-lg border-b-4 border-r-4 border-[#12C9F3]" />
            {!cameraError && (
              <div className="tsp-scan-line absolute right-2 left-2 h-0.5 bg-[#12C9F3] shadow-[0_0_10px_#12C9F3]" />
            )}
          </div>

          {!cameraReady && !cameraError && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#06143D]/75 px-4 text-center text-sm text-white">
              Camera weli ma diyaar aha...
            </div>
          )}

          {cameraError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#06143D]/90 px-4 text-center text-sm text-white">
              <p>{cameraError}</p>
              <button
                type="button"
                onClick={() => void startCamera()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#063CA4] px-4 py-2 text-sm font-semibold text-white"
              >
                <RefreshCw className="h-4 w-4" />
                Camera Retry
              </button>
            </div>
          )}
        </div>

        {busy && (
          <div className="mb-3 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[var(--tsp-text-muted)]">
              <span>OCR offline waa socdaa...</span>
              <span className="tabular-nums font-semibold">{progress}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--tsp-surface-subtle)]">
              <div
                className="h-full bg-[#12C9F3] transition-all duration-150"
                style={{ width: `${Math.max(12, progress)}%` }}
              />
            </div>
          </div>
        )}

        {statusMessage && (
          <div className="mb-3 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] px-3.5 py-2.5 text-sm text-[var(--tsp-text)]">
            {statusMessage}
          </div>
        )}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            disabled={!cameraReady || busy}
            onClick={() => void handleCaptureClick()}
            className="tsp-btn-primary inline-flex items-center justify-center gap-2 px-4 text-sm whitespace-nowrap"
          >
            <Camera className="h-4 w-4" />
            SCAN SAMEE
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] px-4 text-sm font-semibold text-[var(--tsp-text)] hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
          >
            <ImagePlus className="h-4 w-4" />
            Sawir dooro
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => void handleFileChange(e)}
        />
      </div>
    </div>
  );
};
