// In-browser OCR with Tesseract.js. The language data (~4 MB) downloads once
// and is cached by the browser; recognition runs entirely on the device.

import { createWorker, PSM, type Worker } from 'tesseract.js';

let workerPromise: Promise<Worker> | null = null;

export function getWorker(): Promise<Worker> {
  workerPromise ??= createWorker('eng').then(async (w) => {
    await w.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: '1' });
    return w;
  });
  workerPromise.catch(() => (workerPromise = null)); // allow a retry (e.g. after going online)
  return workerPromise;
}

/** Card-relative crop rectangles (fractions of card width/height). */
export const REGIONS = {
  title: { x: 0.06, y: 0.035, w: 0.68, h: 0.075 },
  collector: { x: 0.03, y: 0.885, w: 0.5, h: 0.09 },
};

export type Rect = { x: number; y: number; w: number; h: number };

/**
 * Crops `region` (relative to `card`, in source pixels), upscales and binarizes it
 * (Otsu threshold, inverted for light-on-dark text) to help Tesseract.
 */
export function preprocess(source: CanvasImageSource, card: Rect, region: Rect, scale = 2.5): HTMLCanvasElement {
  const sx = card.x + region.x * card.w;
  const sy = card.y + region.y * card.h;
  const sw = region.w * card.w;
  const sh = region.h * card.h;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  const gray = new Uint8Array(d.length / 4);
  const hist = new Array(256).fill(0);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const g = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
    gray[p] = g;
    hist[g]++;
  }
  const t = otsu(hist, gray.length);
  // If most pixels are dark, the text is probably light → invert so text ends up black.
  const darkPixels = hist.slice(0, t).reduce((a, b) => a + b, 0);
  const invert = darkPixels > gray.length / 2;
  for (let p = 0, i = 0; p < gray.length; p++, i += 4) {
    let v = gray[p] > t ? 255 : 0;
    if (invert) v = 255 - v;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function otsu(hist: number[], total: number): number {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0,
    wB = 0,
    best = 0,
    threshold = 127;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      threshold = i;
    }
  }
  return threshold;
}

export async function readRegions(source: CanvasImageSource, card: Rect): Promise<{ title: string; collector: string }> {
  const worker = await getWorker();
  const title = await worker.recognize(preprocess(source, card, REGIONS.title));
  const collector = await worker.recognize(preprocess(source, card, REGIONS.collector, 3));
  return { title: title.data.text, collector: collector.data.text };
}
