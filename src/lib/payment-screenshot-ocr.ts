import { createWorker, PSM, type Worker } from 'tesseract.js';
import { classifyRegistrationPaymentSms } from './ussd-sms-result';

export const MAX_SCAN_DURATION_MS = 8_000;
const WORKER_INIT_ATTEMPT_TIMEOUT_MS = 3_500;
const API_SCAN_TIMEOUT_MS = 5_500;

let apiScanAvailable: boolean | null = null;

function getLocalOcrBaseUrl(): string {
  if (typeof window === 'undefined' || !window.location?.origin) {
    return '/ocr';
  }
  return `${window.location.origin.replace(/\/$/, '')}/ocr`;
}

function isStaticOrNativeHost(): boolean {
  if (typeof window === 'undefined') return true;
  const { protocol, hostname, port } = window.location;
  if (protocol === 'capacitor:') return true;
  if (hostname === 'localhost' && port === '') return true;
  if (hostname.endsWith('.pages.dev')) return true;
  return false;
}

function toErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err.trim()) return err.trim();
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message;
  }
  return 'Unknown OCR error';
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutCode: string,
  onTimeout?: () => void,
): Promise<T> {
  if (timeoutMs <= 0) {
    onTimeout?.();
    return Promise.reject(new Error(timeoutCode));
  }
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      try {
        onTimeout?.();
      } catch {
        // Ignore cleanup errors
      }
      reject(new Error(timeoutCode));
    }, timeoutMs);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function createConfiguredWorker(
  options: Record<string, unknown>,
  timeoutMs: number,
): Promise<Worker> {
  let createdWorker: Worker | null = null;
  let timedOut = false;

  const initTask = (async () => {
    const worker = await createWorker('eng', 1, options);
    if (timedOut) {
      await worker.terminate().catch(() => {});
      throw new Error('OCR_INIT_TIMEOUT');
    }
    createdWorker = worker;
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.AUTO,
    });
    if (timedOut) {
      await worker.terminate().catch(() => {});
      throw new Error('OCR_INIT_TIMEOUT');
    }
    return worker;
  })();

  return withTimeout(initTask, timeoutMs, 'OCR_INIT_TIMEOUT', () => {
    timedOut = true;
    if (createdWorker) {
      void createdWorker.terminate().catch(() => {});
    }
  });
}

let smsOcrWorkerPromise: Promise<Worker> | null = null;
let smsOcrWorkerInstance: Worker | null = null;

function resetSmsOcrWorker(): void {
  const existing = smsOcrWorkerInstance;
  smsOcrWorkerInstance = null;
  smsOcrWorkerPromise = null;
  if (existing) {
    void existing.terminate().catch(() => {});
  }
}

async function getSmsOcrWorker(deadlineMs?: number): Promise<Worker> {
  if (!smsOcrWorkerPromise) {
    smsOcrWorkerPromise = (async () => {
      const ocrBase = getLocalOcrBaseUrl();
      const attempts: Array<{ label: string; opts: Record<string, unknown> }> = [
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
          label: 'local-direct',
          opts: {
            workerPath: `${ocrBase}/worker.min.js`,
            corePath: ocrBase,
            langPath: ocrBase,
            workerBlobURL: false,
          },
        },
        {
          label: 'cdn-fallback',
          opts: {},
        },
      ];

      let lastErr: unknown = null;
      for (const attempt of attempts) {
        const remaining = deadlineMs ? deadlineMs - Date.now() : WORKER_INIT_ATTEMPT_TIMEOUT_MS;
        if (remaining < 900) {
          lastErr = new Error('OCR_TIMEOUT');
          break;
        }
        const perAttemptTimeout = Math.min(WORKER_INIT_ATTEMPT_TIMEOUT_MS, remaining);
        try {
          const worker = await createConfiguredWorker(attempt.opts, perAttemptTimeout);
          smsOcrWorkerInstance = worker;
          return worker;
        } catch (err) {
          lastErr = err;
          console.warn(`[TSP OCR] Worker init failed (${attempt.label}):`, toErrorMessage(err));
        }
      }
      const msg = toErrorMessage(lastErr);
      throw new Error(msg === 'OCR_TIMEOUT' ? 'OCR_TIMEOUT' : `OCR_INIT_FAILED: ${msg}`);
    })().catch((err) => {
      smsOcrWorkerPromise = null;
      smsOcrWorkerInstance = null;
      throw err;
    });
  }

  if (!deadlineMs) return smsOcrWorkerPromise;
  const remaining = deadlineMs - Date.now();
  return withTimeout(smsOcrWorkerPromise, remaining, 'OCR_TIMEOUT', () => {
    resetSmsOcrWorker();
  });
}

/**
 * Silently pre-warms the local OCR engine in the background while the user is
 * typing their name / sending payment so screenshot verification completes quickly.
 */
export function warmupPaymentOcrWorker(): void {
  if (typeof window === 'undefined' || smsOcrWorkerPromise) return;
  void getSmsOcrWorker(Date.now() + 25_000).catch(() => {
    // Non-fatal; will retry on actual screenshot upload
  });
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

    const ocrCanvas = renderScaledCanvas(img, 960);
    const ocrDataUrl = ocrCanvas.toDataURL('image/jpeg', 0.85);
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

  // 2. Telecom SMS prefix splits ([-[--ZAAD, Tixraac:, ZAAD, eDahab, Somtel, Soltelco, Telesom)
  const markerSplit = rawText.split(
    /(?=(?:\[-\[|\bzaad\b|\bedahab\b|\bsomtel\b|\bsoltelco\b|\btelesom\b|\btixraac\s*[:\-]|\bwaad\s+dirtay\b|\bwaxaad\s+u\s+dirtay\b))/i,
  );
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

interface ApiScanPayload {
  verified?: boolean;
  smsBody?: string;
  txRef?: string;
  amountSlsh?: number | null;
  txDateText?: string;
  txDateIso?: string;
  recipientNumber?: string;
  recipientName?: string;
  senderName?: string;
  senderPhone?: string;
  failureReason?: string;
  messages?: unknown;
  rawText?: unknown;
}

export interface ScreenshotScanContext {
  expectedRecipient?: string;
  payerName?: string;
  payerPhone?: string;
  todayIso?: string;
}

async function tryApiScreenshotScan(
  imageDataUrl: string,
  expectedFee: number,
  deadlineMs: number,
  ctx?: ScreenshotScanContext,
): Promise<ApiScanPayload | null> {
  if (apiScanAvailable === false || isStaticOrNativeHost()) {
    return null;
  }

  const remaining = deadlineMs - Date.now();
  const timeoutMs = Math.min(API_SCAN_TIMEOUT_MS, remaining);
  if (timeoutMs < 400) return null;

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('/api/scan-payment-screenshot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageDataUrl,
        expectedFee,
        expectedRecipient: ctx?.expectedRecipient || '51134045',
        payerName: ctx?.payerName || '',
        payerPhone: ctx?.payerPhone || '',
        todayIso: ctx?.todayIso || new Date().toISOString().slice(0, 10),
      }),
      signal: controller.signal,
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      apiScanAvailable = false;
      return null;
    }
    apiScanAvailable = true;
    return (await res.json()) as ApiScanPayload;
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
  amountSlsh?: number;
  txDateText?: string;
  txDateIso?: string;
  recipientNumber?: string;
  recipientName?: string;
  failureReason?: string;
  rawText?: string;
}

/**
 * Automatically verifies an uploaded payment screenshot (~5s target) via the
 * server verification endpoint, falling back to fast on-device OCR only when
 * offline or running on a static host.
 */
export async function scanPaymentScreenshot(
  prepared: PreparedScreenshotImages,
  expectedFee: number,
  ctx?: ScreenshotScanContext,
): Promise<ScreenshotScanResult> {
  const deadlineMs = Date.now() + MAX_SCAN_DURATION_MS;

  // 1. Primary fast structured verification via server endpoint (max ~5.5s)
  const apiRes = await tryApiScreenshotScan(prepared.ocrDataUrl, expectedFee, deadlineMs, ctx);
  if (apiRes) {
    const messages = Array.isArray(apiRes.messages)
      ? apiRes.messages.filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
      : [];
    const rawText = typeof apiRes.rawText === 'string' ? apiRes.rawText : messages.join('\n\n');

    if (apiRes.verified && apiRes.smsBody) {
      return {
        matched: true,
        smsBody: apiRes.smsBody.trim().slice(0, 600),
        txRef: apiRes.txRef?.trim() || undefined,
        amountSlsh:
          typeof apiRes.amountSlsh === 'number' && Number.isFinite(apiRes.amountSlsh)
            ? Math.round(apiRes.amountSlsh)
            : expectedFee,
        txDateText: apiRes.txDateText?.trim() || undefined,
        txDateIso: apiRes.txDateIso?.trim() || undefined,
        recipientNumber: apiRes.recipientNumber?.trim() || ctx?.expectedRecipient || '51134045',
        recipientName: apiRes.recipientName?.trim() || undefined,
        rawText,
      };
    }

    // Always trust the server's structured single-message decision (never fall back to legacy OCR mixing)
    return {
      matched: false,
      failureReason:
        apiRes.failureReason?.trim() ||
        'Sawirkan lagama helin fariin sax ah oo xaqiijinaysa lacag-bixinta maanta. Fadlan soo geli sawir cad oo muujinaya fariinta lacag-dirista.',
      smsBody: apiRes.smsBody?.trim() || undefined,
      rawText,
    };
  }

  // 2. Fast on-device OCR fallback (offline / static APK hosts)
  const worker = await getSmsOcrWorker(deadlineMs);
  const bottomCrop = cropBottomRegionCanvas(prepared.ocrCanvas, 0.48);
  const passes: Array<{ label: string; canvas: HTMLCanvasElement; minMs: number }> = [
    { label: 'bottom-orig', canvas: bottomCrop, minMs: 500 },
    { label: 'bottom-inv', canvas: buildHighContrastCanvas(bottomCrop, true), minMs: 500 },
    { label: 'full-orig', canvas: prepared.ocrCanvas, minMs: 900 },
    { label: 'full-inv', canvas: buildHighContrastCanvas(prepared.ocrCanvas, true), minMs: 1200 },
  ];

  let combinedText = '';
  for (const pass of passes) {
    const remaining = deadlineMs - Date.now();
    if (remaining < pass.minMs) {
      break;
    }
    try {
      const { data } = await withTimeout(
        worker.recognize(pass.canvas),
        remaining,
        'OCR_TIMEOUT',
        () => resetSmsOcrWorker(),
      );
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
      if (err instanceof Error && err.message === 'OCR_TIMEOUT') {
        throw err;
      }
      console.warn(`[TSP OCR] Pass failed (${pass.label}):`, toErrorMessage(err));
    }
  }

  return {
    matched: false,
    failureReason:
      'Sawirkan lagama helin fariin sax ah oo xaqiijinaysa lacag-bixinta maanta. Fadlan soo geli sawir cad oo muujinaya fariinta lacag-dirista.',
    rawText: combinedText.trim(),
  };
}
