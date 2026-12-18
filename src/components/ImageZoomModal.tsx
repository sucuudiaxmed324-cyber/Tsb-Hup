import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCw, X, ZoomIn, ZoomOut } from 'lucide-react';

interface ImageZoomModalProps {
  open: boolean;
  src: string | null;
  alt: string;
  title?: string;
  subtitle?: string;
  onClose: () => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 5;

function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(z.toFixed(2))));
}

function getTouchDistance(a: React.Touch, b: React.Touch): number {
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

export const ImageZoomModal: React.FC<ImageZoomModalProps> = ({
  open,
  src,
  alt,
  title,
  subtitle,
  onClose,
}) => {
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [isInteracting, setIsInteracting] = useState(false);

  const dragStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);
  const pinchStartRef = useRef<{ dist: number; startZoom: number } | null>(null);
  const lastTapRef = useRef<number>(0);

  const resetView = useCallback(() => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setRotation(0);
  }, []);

  useEffect(() => {
    if (!open) {
      resetView();
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => clampZoom(z + 0.5));
      } else if (e.key === '-') {
        setZoom((z) => {
          const next = clampZoom(z - 0.5);
          if (next <= 1) setOffset({ x: 0, y: 0 });
          return next;
        });
      } else if (e.key === '0') {
        resetView();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose, open, resetView]);

  if (!open || !src) return null;

  const zoomBy = (delta: number) => {
    setZoom((prev) => {
      const next = clampZoom(prev + delta);
      if (next <= 1) setOffset({ x: 0, y: 0 });
      return next;
    });
  };

  const toggleDoubleTapZoom = () => {
    if (zoom > 1.1) {
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    } else {
      setZoom(2.5);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? 0.35 : -0.35);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (zoom <= 1) return;
    e.preventDefault();
    setIsInteracting(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    if (!start) return;
    setOffset({
      x: start.origX + (e.clientX - start.x),
      y: start.origY + (e.clientY - start.y),
    });
  };

  const handleMouseUp = () => {
    dragStartRef.current = null;
    setIsInteracting(false);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      dragStartRef.current = null;
      setIsInteracting(true);
      pinchStartRef.current = {
        dist: getTouchDistance(e.touches[0], e.touches[1]),
        startZoom: zoom,
      };
      return;
    }

    if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        toggleDoubleTapZoom();
        lastTapRef.current = 0;
        return;
      }
      lastTapRef.current = now;

      if (zoom > 1) {
        setIsInteracting(true);
        dragStartRef.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
          origX: offset.x,
          origY: offset.y,
        };
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartRef.current) {
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      if (pinchStartRef.current.dist > 0) {
        const next = clampZoom((dist / pinchStartRef.current.dist) * pinchStartRef.current.startZoom);
        setZoom(next);
        if (next <= 1) setOffset({ x: 0, y: 0 });
      }
      return;
    }

    if (e.touches.length === 1 && dragStartRef.current) {
      setOffset({
        x: dragStartRef.current.origX + (e.touches[0].clientX - dragStartRef.current.x),
        y: dragStartRef.current.origY + (e.touches[0].clientY - dragStartRef.current.y),
      });
    }
  };

  const handleTouchEnd = () => {
    pinchStartRef.current = null;
    dragStartRef.current = null;
    setIsInteracting(false);
  };

  const transformStyle = `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${zoom}) rotate(${rotation}deg)`;

  return (
    <div
      className="fixed inset-0 z-[120] flex flex-col bg-black/95 text-white select-none"
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Sawirka oo weyn'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-black/70 px-4 py-3 backdrop-blur">
        <div className="min-w-0">
          <div className="truncate text-sm font-extrabold">{title || 'Sawirka Lacag-Bixinta'}</div>
          {subtitle && <div className="truncate text-xs text-white/70">{subtitle}</div>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-lg bg-white/10 px-2.5 py-1 font-mono text-xs font-bold tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Xidh sawirka weyn"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white hover:bg-white/20"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Interactive Zoom Stage */}
      <div
        className={`relative flex flex-1 items-center justify-center overflow-hidden touch-none ${
          zoom > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
        }`}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onDoubleClick={toggleDoubleTapZoom}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          style={{ transform: transformStyle }}
          className={`max-h-[82vh] max-w-[96vw] object-contain will-change-transform ${
            isInteracting ? '' : 'transition-transform duration-150 ease-out'
          }`}
        />
      </div>

      {/* Bottom Controls */}
      <div className="flex flex-col items-center gap-2 border-t border-white/10 bg-black/75 px-4 py-3 backdrop-blur">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => zoomBy(-0.5)}
            disabled={zoom <= MIN_ZOOM}
            className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 text-xs font-bold hover:bg-white/20 disabled:opacity-40"
          >
            <ZoomOut className="h-4 w-4" />
            <span>Yaree</span>
          </button>
          <button
            type="button"
            onClick={resetView}
            className="inline-flex h-11 items-center justify-center rounded-xl border border-white/20 bg-white/10 px-3.5 font-mono text-xs font-bold hover:bg-white/20"
          >
            100%
          </button>
          <button
            type="button"
            onClick={() => zoomBy(0.5)}
            disabled={zoom >= MAX_ZOOM}
            className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 text-xs font-bold hover:bg-white/20 disabled:opacity-40"
          >
            <ZoomIn className="h-4 w-4" />
            <span>Weynee</span>
          </button>
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 text-xs font-bold hover:bg-white/20"
          >
            <RotateCw className="h-4 w-4" />
            <span>Wareeji</span>
          </button>
        </div>
        <p className="text-center text-[11px] text-white/65">
          Laba jeer taabo ama laba farood ku weynee / jiid si aad fariinta si cad u akhrido.
        </p>
      </div>
    </div>
  );
};
