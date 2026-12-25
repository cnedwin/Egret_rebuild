/** Present the supplied horizontal mark. It is far larger than it is shown, so it is scaled once, smoothly, to the
 * pixels it takes on this screen: its thin strokes would break up if every frame sampled the full picture. */
import { Bitmap } from '@egret/3d';
import type { Game, Wing } from './data.ts';

export async function horizontalBrand(g: Game, w: Wing, x: number, y: number, width: number, dark = false, maxHeight = 52,
  parent: ReturnType<Game['sprite']> = g.ui) {
  const layer = g.sprite(undefined, parent);
  layer.touchEnabled = false;
  const scope = w.scenes.scope;
  const url = w.asset('egret7-horizontal-' + (w.language === 'en' ? 'en' : 'zh') + (dark ? '-reverse' : ''));
  if (url) {
    const request = new AbortController();
    scope.use({dispose: () => request.abort()});
    try {
      const response = await fetch(url, {signal:request.signal});
      if (response.ok) {
        const original = await createImageBitmap(await response.blob());
        const canvas = document.createElement('canvas');
        const scale = Math.min(width / original.width, maxHeight / original.height);
        const density = Math.max(1, globalThis.devicePixelRatio || 1);
        canvas.width = Math.max(1, Math.round(original.width * Math.min(1, scale * density)));
        canvas.height = Math.max(1, Math.round(original.height * Math.min(1, scale * density)));
        try {
          const ctx = canvas.getContext('2d')!;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(original, 0, 0, canvas.width, canvas.height);
        }
        finally { original.close(); }
        if (scope.signal.aborted || layer.isDisposed) return;
        const texture = await g.browser.textureFromCanvas(canvas);
        if (scope.signal.aborted || layer.isDisposed) { texture.release(); return; }
        const image = new Bitmap(texture);
        image.scaleX = image.scaleY = Math.min(width / canvas.width, maxHeight / canvas.height);
        image.x = x - canvas.width * image.scaleX / 2;
        image.y = y - canvas.height * image.scaleY / 2;
        image.touchEnabled = false;
        layer.addChild(image);
        scope.use({dispose: () => { image.dispose(); texture.release(); }});
        return;
      }
    } catch { /* Optional artwork can be absent from an export. */ }
  }
  if (!scope.signal.aborted && !layer.isDisposed) {
    g.text(w.text('brand'), { layer, x, y, align: 'center', baseline: 'middle', size: 19,
      bold: true, color: dark ? 0xf2f7f7 : 0x101820 });
  }
}
