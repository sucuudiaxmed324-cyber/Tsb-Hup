export const MAX_SUPPORT_IMAGE_DATA_URL_LEN = 430_000;
export const MAX_SUPPORT_INLINE_VIDEO_DATA_URL_LEN = 720_000;
export const MAX_SUPPORT_VIDEO_BYTES = 8 * 1024 * 1024; // 8 MB raw video
export const SUPPORT_VIDEO_CHUNK_CHAR_LEN = 500_000;

export const ALLOWED_VIDEO_MIMES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/3gpp',
  'video/x-matroska',
] as const;

export type AllowedVideoMime = (typeof ALLOWED_VIDEO_MIMES)[number];

export interface PreparedSupportVideo {
  mimeType: AllowedVideoMime;
  base64Payload: string;
  dataUrl: string;
  sizeBytes: number;
  durationSec?: number;
  thumbnailDataUrl?: string;
  isInline: boolean;
}

export function formatBytesCompact(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Faylka lama akhriyi karin.'));
      }
    };
    reader.onerror = () => reject(new Error('Faylka lama akhriyi karin.'));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Sawirka lama furi karin. Fadlan dooro sawir kale.'));
    img.src = src;
  });
}

function normalizeVideoMime(rawMime: string, fileName: string): AllowedVideoMime {
  const cleaned = rawMime.trim().toLowerCase().split(';')[0];
  if ((ALLOWED_VIDEO_MIMES as readonly string[]).includes(cleaned)) {
    return cleaned as AllowedVideoMime;
  }
  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith('.webm')) return 'video/webm';
  if (lowerName.endsWith('.mov')) return 'video/quicktime';
  if (lowerName.endsWith('.3gp') || lowerName.endsWith('.3gpp')) return 'video/3gpp';
  if (lowerName.endsWith('.mkv')) return 'video/x-matroska';
  return 'video/mp4';
}

export async function compressImageForSupport(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Fadlan dooro fayl sawir ah (JPG, PNG ama WebP).');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Sawirku aad buu u weyn yahay (ugu badnaan 15 MB).');
  }

  const rawDataUrl = await readBlobAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);

  const attempts: Array<{ maxDim: number; quality: number }> = [
    { maxDim: 1200, quality: 0.84 },
    { maxDim: 1024, quality: 0.76 },
    { maxDim: 880, quality: 0.68 },
    { maxDim: 720, quality: 0.58 },
    { maxDim: 560, quality: 0.48 },
  ];

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Qalabku ma taageerayo diyaarinta sawirka.');
  }

  let lastResult = '';
  for (const step of attempts) {
    const scale = Math.min(1, step.maxDim / Math.max(img.width, img.height, 1));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));
    canvas.width = targetW;
    canvas.height = targetH;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const out = canvas.toDataURL('image/jpeg', step.quality);
    lastResult = out;
    if (out.length <= MAX_SUPPORT_IMAGE_DATA_URL_LEN) {
      return out;
    }
  }

  if (lastResult.length > MAX_SUPPORT_IMAGE_DATA_URL_LEN) {
    throw new Error('Sawirka lama yarayn karin si uu u galo chat-ka. Fadlan isku day sawir kale.');
  }
  return lastResult;
}

async function extractVideoMetadataAndPoster(file: File): Promise<{
  durationSec?: number;
  thumbnailDataUrl?: string;
}> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return {};
  }
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  video.crossOrigin = 'anonymous';

  try {
    const loaded = await new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(() => resolve(false), 4000);
      video.onloadeddata = () => {
        window.clearTimeout(timer);
        resolve(true);
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        resolve(false);
      };
      video.src = objectUrl;
    });

    if (!loaded) return {};

    const rawDuration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined;
    const durationSec = rawDuration ? Math.min(600, Math.max(1, Math.round(rawDuration))) : undefined;

    // Seek slightly forward if possible to avoid black frame 0
    if (video.duration && video.duration > 0.35) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => resolve(), 1500);
        const done = () => {
          window.clearTimeout(timer);
          resolve();
        };
        video.onseeked = done;
        video.onerror = done;
        try {
          video.currentTime = Math.min(0.6, video.duration * 0.15);
        } catch {
          done();
        }
      });
    }

    if (video.videoWidth > 0 && video.videoHeight > 0) {
      const canvas = document.createElement('canvas');
      const maxDim = 480;
      const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const thumb = canvas.toDataURL('image/jpeg', 0.65);
        if (thumb.length <= 110_000) {
          return { durationSec, thumbnailDataUrl: thumb };
        }
      }
    }

    return { durationSec };
  } catch {
    return {};
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

export async function prepareVideoForSupport(file: File): Promise<PreparedSupportVideo> {
  const isVideo =
    file.type.startsWith('video/') || /\.(mp4|webm|mov|3gp|3gpp|mkv)$/i.test(file.name);
  if (!isVideo) {
    throw new Error('Fadlan dooro fayl muuqaal ah (MP4, WebM ama MOV).');
  }
  if (file.size <= 0) {
    throw new Error('Muuqaalkan wuu madhan yahay.');
  }
  if (file.size > MAX_SUPPORT_VIDEO_BYTES) {
    throw new Error(
      `Muuqaalku aad buu u weyn yahay (${formatBytesCompact(file.size)}). Fadlan soo dir muuqaal gaaban oo ka yar 8 MB.`,
    );
  }

  const mimeType = normalizeVideoMime(file.type, file.name);
  const [rawDataUrl, meta] = await Promise.all([
    readBlobAsDataUrl(file),
    extractVideoMetadataAndPoster(file),
  ]);

  const base64Idx = rawDataUrl.indexOf(';base64,');
  if (base64Idx === -1) {
    throw new Error('Muuqaalka lama diyaarin karin. Fadlan isku day muuqaal kale.');
  }
  const base64Payload = rawDataUrl.slice(base64Idx + 8).replace(/\s+/g, '');
  if (!base64Payload) {
    throw new Error('Muuqaalka lama diyaarin karin.');
  }
  const dataUrl = `data:${mimeType};base64,${base64Payload}`;
  const isInline = dataUrl.length <= MAX_SUPPORT_INLINE_VIDEO_DATA_URL_LEN;

  return {
    mimeType,
    base64Payload,
    dataUrl,
    sizeBytes: file.size,
    durationSec: meta.durationSec,
    thumbnailDataUrl: meta.thumbnailDataUrl,
    isInline,
  };
}

export function base64ToBlobUrl(base64Payload: string, mimeType: string): string {
  const binaryStr = atob(base64Payload);
  const len = binaryStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'video/mp4' });
  return URL.createObjectURL(blob);
}
