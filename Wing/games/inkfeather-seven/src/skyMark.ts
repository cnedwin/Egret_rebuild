import { mobilePresentation } from './stage.ts';
import type { Wing } from './data.ts';

type Mark = {ink: ImageData; teal?: ImageData; seven: ImageData; full?:ImageData};
const ready = new WeakMap<Wing['scenes']['scope'], Promise<Mark>>();

function drawing(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d', {willReadFrequently: true})!;
}

function fallback(words: string): Mark {
  const ctx = drawing(1024, 156);
  ctx.font = '600 94px Arial, sans-serif';
  ctx.textBaseline = 'middle';
  const prefix = words.replace(/7\s*$/, '');
  const x = (ctx.canvas.width - ctx.measureText(words).width) / 2;
  ctx.fillStyle = '#101820';
  ctx.fillText(prefix, x, 78);
  const ink = ctx.getImageData(0, 0, 1024, 156);
  ctx.clearRect(0, 0, 1024, 156);
  ctx.fillStyle = '#007F82';
  ctx.fillText('7', x + ctx.measureText(prefix).width, 78);
  return {ink, seven: ctx.getImageData(0, 0, 1024, 156)};
}

async function pixels(url: string, signal: AbortSignal) {
  const response = await fetch(url, {signal});
  if (!response.ok) throw Error('Unavailable brand image');
  const image = await createImageBitmap(await response.blob());
  try {
    const scale = mobilePresentation() ? Math.min(1, 640 / image.width) : 1;
    const ctx = drawing(Math.round(image.width * scale), Math.round(image.height * scale));
    const {width, height} = ctx.canvas;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height);
  } finally {
    image.close();
  }
}

/** Decode the registered originals together. Only a complete, aligned set is staged. */
export function prepareSkyMark(w: Wing): Promise<Mark> {
  const scope = w.scenes.scope;
  const existing = ready.get(scope);
  if (existing) return existing;
  const request = new AbortController();
  scope.use({dispose(){ request.abort(); }});
  const load = async (): Promise<Mark> => {
    const urls = [
      ...['ink', 'teal', 'seven'].map(layer => w.asset('egret7-stacked-en-' + layer)),
      w.asset('egret7-stacked-en'),
    ];
    if (urls.every((url): url is string => !!url)) {
      const [ink, teal, seven, full] = await Promise.all(urls.map(url => pixels(url, request.signal)));
      if ([teal, seven, full].every(layer => layer.width === ink.width && layer.height === ink.height))
        return {ink, teal, seven, full};
    }
    return fallback(w.text('brand'));
  };
  const promise = load().catch(() => fallback(w.text('brand')));
  ready.set(scope, promise);
  return promise;
}

/** Soft light scattered onto the air. The original crisp seven is drawn in front of it. */
export function lightSpill(source: ImageData) {
  const full = drawing(source.width, source.height);
  full.putImageData(source, 0, 0);
  const width = Math.max(1, Math.round(source.width / 4));
  const height = Math.max(1, Math.round(source.height / 4));
  const ctx = drawing(width, height);
  // The long, low-frequency spill must still be visible against paper-white sky.
  for (const radius of [width/38, width/38, width/72]) {
    ctx.filter = 'blur(' + Math.max(2,radius) + 'px)';
    ctx.drawImage(full.canvas, 0, 0, width, height);
  }
  ctx.filter = 'none';
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = '#00B6AD';
  ctx.fillRect(0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

export function firstPaintedRow(source: ImageData) {
  for (let at = 3; at < source.data.length; at += 4)
    if (source.data[at] > 0) return Math.floor((at - 3) / (source.width * 4)) / source.height;
  return 1;
}
