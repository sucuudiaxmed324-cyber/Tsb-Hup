import { createWorker, PSM, type Worker } from 'tesseract.js';
import { classifyRegistrationPaymentSms } from './ussd-sms-result';

function getLocalOcrBaseUrl(): string {
  if (typeof window === 'undefined' || !window.location?.origin) {
    return '/ocr';
  }
  return `${window.location.origin.replace(/\/$/, '')}/ocr`;
}

function toErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err.trim()) return err.trim();
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message;
  }
  return 'Unknown OCR error';
}

async function createConfiguredWorker(
  options: Record<string, unknown>,
): Promise<Worker> {
  const worker = await createWorker('eng', 1, options);
  try {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.AUTO,
    });
    return worker;
  } catch (err) {
    await worker.terminate().catch(() => {});
    throw err;
  }
}

let smsOcrWorkerPromise: Promise<Worker> | null = null;

async function getSmsOcrWorker(): Promise<Worker> {
  if (!smsOcrWorkerPromise) {
    smsOcrWorkerPromise = (async () => {
      const ocrBase = getLocalOcrBaseUrl();
      const attempts: Array<{ label: string; opts: Record<string, unknown> }> = [
        {
          label: 'local-direct',
          opts: {
            workerPath: `${ocrBase}/worker.min.js`,
            corePath: ocrBase,
            langPath: ocrBase,
            workerBlobURL: false,
          },
        },
        {
          label: 'local-blob',
          opts: {
            workerPath: `${ocrBase}/worker.min.js`,
            corePath: ocrBase,
            langPath: ocrBase,
            workerBlobURL: true,
          },
        },
        {
          label: 'cdn-fallback',
          opts: {},
        },
      ];

      let lastErr: unknown = null;
      for (const attempt of attempts) {
        try {
          return await createConfiguredWorker(attempt.opts);
        } catch (err) {
          lastErr = err;
          console.warn(`[TSP OCR] Worker init failed (${attempt.label}):`, toErrorMessage(err));
        }
      }
      throw new Error(`OCR_INIT_FAILED: ${toErrorMessage(lastErr)}`);
    })().catch((err) => {
      smsOcrWorkerPromise = null;
      throw err;
    });
  }
  return smsOcrWorkerPromise;
}

export interface PreparedScreenshotImages {
  ocrDataUrl: string;
  ocrCanvas: HTMLCanvasElement;
  proofDataUrl: string;
}

function renderScaledCanvas(
  img: HTMLImageElement,
  maxWidth: number,
): HTMLCanvasElement {
  const srcW = Math.max(1, img.naturalWidth);
  const srcH = Math.max(1, img.naturalHeight);
  const scale = srcW > maxWidth ? maxWidth / srcW : 1;
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);
  }
  return canvas;
}

function encodeCanvasWithinLimit(
  sourceCanvas: HTMLCanvasElement,
  maxChars: number = 325_000,
): string {
  let workingCanvas = sourceCanvas;
  const qualities = [0.76, 0.64, 0.52, 0.4];

  for (let pass = 0; pass < 3; pass += 1) {
    for (const q of qualities) {
      const candidate = workingCanvas.toDataURL('image/jpeg', q);
      if (candidate.length <= maxChars) {
        return candidate;
      }
    }
    const nextW = Math.max(360, Math.round(workingCanvas.width * 0.72));
    const nextH = Math.max(360, Math.round(workingCanvas.height * 0.72));
    const shrunk = document.createElement('canvas');
    shrunk.width = nextW;
    shrunk.height = nextH;
    const ctx = shrunk.getContext('2d');
    if (ctx) {
      ctx.drawImage(workingCanvas, 0, 0, nextW, nextH);
    }
    workingCanvas = shrunk;
  }

  return workingCanvas.toDataURL('image/jpeg', 0.35).slice(0, maxChars);
}

/**
 * Loads the user-selected screenshot file and returns:
 * - high-res OCR canvas/dataUrl (for sharp multi-SMS extraction)
 * - compressed JPEG dataUrl (<= 325 KB chars) safe for Firestore Admin proof storage
 */
export async function prepareScreenshotForScanAndProof(
  file: File,
): Promise<PreparedScreenshotImages> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Sawirka lama furi karin.'));
      img.src = objectUrl;
    });

    const ocrCanvas = renderScaledCanvas(img, 1400);
    const ocrDataUrl = ocrCanvas.toDataURL('image/jpeg', 0.88);
    const proofCanvas = renderScaledCanvas(img, 860);
    const proofDataUrl = encodeCanvasWithinLimit(proofCanvas, 325_000);

    return { ocrDataUrl, ocrCanvas, proofDataUrl };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Builds candidate SMS blocks out of noisy multi-message OCR text so an
 * unrelated failed SMS elsewhere in the screenshot never blocks a valid
 * transfer confirmation SMS below or above it.
 */
export function splitOcrTextIntoSmsCandidates(rawText: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  const pushCandidate = (text: string) => {
    const cleaned = text.replace(/\s+/g, ' ').trim().slice(0, 600);
    if (cleaned.length < 20 || seen.has(cleaned)) return;
    seen.add(cleaned);
    out.push(cleaned);
  };

  // 1. Blank-line paragraphs
  for (const para of rawText.split(/\n\s*\n+/)) {
    pushCandidate(para);
  }

  // 2. Telecom SMS prefix splits ([-[--ZAAD, Tixraac:, ZAAD, eDahab)
  const markerSplit = rawText.split(/(?=(?:\[-\[|\bzaad\b|\bedahab\b|\btixraac\s*[:\-]))/i);
  for (const seg of markerSplit) {
    pushCandidate(seg);
  }

  // 3. Sliding line windows (1 to 7 lines) to capture wrapped SMS bubbles
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (let start = 0; start < lines.length; start += 1) {
    for (let len = 1; len <= 7 && start + len <= lines.length; len += 1) {
      pushCandidate(lines.slice(start, start + len).join(' '));
    }
  }

  return out;
}

function cropBottomRegionCanvas(
  source: HTMLCanvasElement,
  bottomFraction: number,
): HTMLCanvasElement {
  const cropH = Math.max(1, Math.round(source.height * bottomFraction));
  const startY = Math.max(0, source.height - cropH);
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = cropH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return source;
  ctx.drawImage(source, 0, startY, source.width, cropH, 0, 0, source.width, cropH);
  return canvas;
}

function buildHighContrastCanvas(
  source: HTMLCanvasElement,
  invert: boolean,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return source;

  ctx.drawImage(source, 0, 0);
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imgData.data;

  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const adjusted = invert ? 255 - lum : lum;
    const boosted = adjusted > 160 ? 255 : adjusted < 90 ? 0 : adjusted;
    data[i] = boosted;
    data[i + 1] = boosted;
    data[i + 2] = boosted;
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

function scorePaymentSmsCandidate(body: string, hasTxRef: boolean): number {
  let score = 0;
  if (hasTxRef) score += 20;
  if (/^(?:<|\[|[-–—]{1,}|zaad|edahab|tixraac|waxaad)/i.test(body)) score += 15;
  if (/slsh\s*[0-9,.]+\s+ku\s+shubtay/i.test(body)) score += 25;
  if (/cabdifa+ta+x\s+axmed\s+cisma+n(?:\s+xas+an)?\s*\(\s*511[0-9x*]{2,8}\s*\)/i.test(body)) {
    score += 25;
  }
  if (/hadhaagaagu|haraagaagu/i.test(body)) score += 5;
  return score;
}

function pickBestPaymentSmsCandidate(
  candidates: string[],
  expectedFee: number,
): { matched: true; smsBody: string; txRef?: string } | null {
  let best: { score: number; length: number; smsBody: string; txRef?: string } | null = null;
  for (const candidate of candidates) {
    const classified = classifyRegistrationPaymentSms(candidate, expectedFee);
    if (classified.status === 'success') {
      const score = scorePaymentSmsCandidate(classified.body, Boolean(classified.txRef));
      if (
        !best ||
        score > best.score ||
        (score === best.score && classified.body.length < best.length)
      ) {
        best = {
          score,
          length: classified.body.length,
          smsBody: classified.body,
          txRef: classified.txRef,
        };
      }
    }
  }
  if (!best) return null;
  return {
    matched: true,
    smsBody: best.smsBody,
    txRef: best.txRef,
  };
}

async function tryApiScreenshotScan(
  imageDataUrl: string,
  expectedFee: number,
): Promise<{ messages: string[]; rawText: string } | null> {
  if (typeof window === 'undefined') return null;
  if (
    window.location.protocol === 'capacitor:' ||
    (window.location.hostname === 'localhost' && window.location.port === '')
  ) {
    // Capacitor WebView offline shell has no Express /api server
    return null;
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 8500);
  try {
    const res = await fetch('/api/scan-payment-screenshot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageDataUrl, expectedFee }),
      signal: controller.signal,
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) return null;
    const data = (await res.json()) as { messages?: unknown; rawText?: unknown };
    const messages = Array.isArray(data.messages)
      ? data.messages.filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
      : [];
    const rawText = typeof data.rawText === 'string' ? data.rawText : messages.join('\n\n');
    return { messages, rawText };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export interface ScreenshotScanResult {
  matched: boolean;
  smsBody?: string;
  txRef?: string;
  rawText?: string;
}

/**
 * Automatically scans an uploaded screenshot (with 1 or many SMS bubbles or
 * dark-mode bottom USSD confirmation popups) and extracts the matching ZAAD SLSH
 * registration transfer confirmation.
 */
export async function scanPaymentScreenshot(
  prepared: PreparedScreenshotImages,
  expectedFee: number,
): Promise<ScreenshotScanResult> {
  // 1. Fast cloud scan when running on hosted Express/Vite web app
  const apiRes = await tryApiScreenshotScan(prepared.ocrDataUrl, expectedFee);
  if (apiRes) {
    const apiCandidates = [
      ...apiRes.messages,
      ...splitOcrTextIntoSmsCandidates(apiRes.rawText),
    ];
    const match = pickBestPaymentSmsCandidate(apiCandidates, expectedFee);
    if (match) {
      return match;
    }
  }

  // 2. Offline / native APK OCR pipeline using bundled Tesseract (supports light + dark mode + bottom USSD dialogs)
  const worker = await getSmsOcrWorker();
  const bottomCrop = cropBottomRegionCanvas(prepared.ocrCanvas, 0.48);
  const passes: HTMLCanvasElement[] = [
    bottomCrop,
    buildHighContrastCanvas(bottomCrop, true),
    prepared.ocrCanvas,
    buildHighContrastCanvas(prepared.ocrCanvas, true),
    buildHighContrastCanvas(prepared.ocrCanvas, false),
  ];

  let combinedText = apiRes?.rawText || '';
  for (const canvasPass of passes) {
    try {
      const { data } = await worker.recognize(canvasPass);
      const text = data.text || '';
      if (text) {
        combinedText = combinedText ? `${combinedText}\n\n${text}` : text;
        const candidates = splitOcrTextIntoSmsCandidates(text);
        const match = pickBestPaymentSmsCandidate(candidates, expectedFee);
        if (match) {
          return match;
        }
      }
    } catch (err) {
      console.warn('[TSP OCR] Pass failed:', toErrorMessage(err));
    }
  }

  return {
    matched: false,
    rawText: combinedText.trim(),
  };
}
