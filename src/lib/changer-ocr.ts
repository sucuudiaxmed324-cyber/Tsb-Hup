import { createWorker, PSM, type Worker } from 'tesseract.js';

let workerPromise: Promise<Worker> | null = null;

function getLocalOcrBaseUrl(): string {
  if (typeof window === 'undefined' || !window.location?.origin) {
    return '/ocr';
  }
  return `${window.location.origin.replace(/\/$/, '')}/ocr`;
}

async function getOcrWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const ocrBase = getLocalOcrBaseUrl();
      const attempts: Array<Record<string, unknown>> = [
        {
          workerPath: `${ocrBase}/worker.min.js`,
          corePath: ocrBase,
          langPath: ocrBase,
          workerBlobURL: false,
        },
        {
          workerPath: `${ocrBase}/worker.min.js`,
          corePath: ocrBase,
          langPath: ocrBase,
          workerBlobURL: true,
        },
        {},
      ];
      let lastErr: unknown = null;
      for (const opts of attempts) {
        try {
          const worker = await createWorker('eng', 1, opts);
          try {
            await worker.setParameters({
              tessedit_pageseg_mode: PSM.SPARSE_TEXT,
            });
            return worker;
          } catch (paramErr) {
            await worker.terminate().catch(() => {});
            throw paramErr;
          }
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr instanceof Error ? lastErr : new Error(String(lastErr || 'OCR init failed'));
    })().catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

export async function recognizeBoardImage(
  source: HTMLCanvasElement | Blob | File | string,
  onProgress?: (progress: number) => void,
): Promise<string> {
  onProgress?.(0.15);
  const worker = await getOcrWorker();
  onProgress?.(0.45);
  const { data } = await worker.recognize(source);
  onProgress?.(1);
  return data.text || '';
}
