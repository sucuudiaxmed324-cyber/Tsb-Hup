import { createWorker, PSM, type Worker } from 'tesseract.js';

let workerPromise: Promise<Worker> | null = null;

async function getOcrWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const worker = await createWorker('eng', 1, {
        workerPath: '/ocr/worker.min.js',
        corePath: '/ocr',
        langPath: '/ocr',
      });
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
      });
      return worker;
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
