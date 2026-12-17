// SPDX-License-Identifier: Apache-2.0
import type { BackgroundPatch, BackgroundPaintContext, Transfer } from './types.js';

type Part = Transfer | (BackgroundPatch & { source: BackgroundPaintContext['canvas'] });

// A restored working canvas has lost its retained pixels even if the next draw sees a healthy context.
export function watchSurface(ctx: BackgroundPaintContext) {
  let lost = false;
  const invalidate = () => {
    lost = true;
  };
  const surface: EventTarget = ctx.canvas;
  surface.addEventListener?.('contextlost', invalidate);
  return {
    invalid: () => lost || !!ctx.isContextLost?.(),
    detach: () => surface.removeEventListener?.('contextlost', invalidate)
  };
}

export const pixels = (areas: readonly BackgroundPatch[]) => areas.reduce((n, a) => n + a.w * a.h, 0);

// The painter has already updated its retained surface. Bad or excessive hints cost a full transfer.
export function regions(
  change: BackgroundPatch | readonly BackgroundPatch[] | null | undefined,
  w: number,
  h: number,
  force: boolean
): BackgroundPatch[] {
  if (change && typeof change === 'object' && 'then' in change && typeof change.then === 'function') {
    void Promise.resolve(change).catch(() => undefined);
    throw TypeError('Painting must be synchronous');
  }
  const full = [{ x: 0, y: 0, w, h }];
  if (force) return full;
  if (change === null) return [];
  const dirty: readonly (BackgroundPatch | undefined)[] = Array.isArray(change) ? change : [change];
  if (!dirty.length || dirty.length > 24) return full;
  const list: BackgroundPatch[] = [];
  for (const a of dirty) {
    if (!a || ![a.x, a.y, a.w, a.h].every(Number.isFinite) || a.w <= 0 || a.h <= 0) return full;
    let x = Math.max(0, Math.floor(a.x)),
      y = Math.max(0, Math.floor(a.y));
    let r = Math.min(w, Math.ceil(a.x + a.w)),
      b = Math.min(h, Math.ceil(a.y + a.h));
    if (r <= x || b <= y) return full;
    for (let i = 0; i < list.length; ) {
      const q = list[i]!;
      if (x >= q.x + q.w || y >= q.y + q.h || r <= q.x || b <= q.y) {
        i++;
        continue;
      }
      x = Math.min(x, q.x);
      y = Math.min(y, q.y);
      r = Math.max(r, q.x + q.w);
      b = Math.max(b, q.y + q.h);
      list.splice(i, 1);
      i = 0;
    }
    list.push({ x, y, w: r - x, h: b - y });
  }
  return list.length > 8 || pixels(list) > w * h * 0.65 ? full : list;
}

export function release(parts?: Transfer[]) {
  if (Array.isArray(parts)) for (const item of parts) item?.bitmap?.close?.();
}

export function validate(parts: Part[], width: number, height: number, full: boolean) {
  if (
    !Array.isArray(parts) ||
    parts.length > 8 ||
    (full && (parts.length !== 1 || parts[0]?.w !== width || parts[0]?.h !== height))
  )
    throw Error('Incomplete repair');
  for (const part of parts) {
    const { x, y, w, h } = part;
    if (
      ![x, y, w, h].every(Number.isSafeInteger) ||
      x < 0 ||
      y < 0 ||
      w < 1 ||
      h < 1 ||
      x + w > width ||
      y + h > height ||
      ('source' in part
        ? part.source.width !== width || part.source.height !== height
        : part.bitmap?.width !== w || part.bitmap?.height !== h)
    )
      throw Error('Invalid patch');
  }
}

// Validate the complete delivery before touching the canvas. A clipped copy can clear transparent pixels too.
export function present(ctx: CanvasRenderingContext2D, parts: Part[], full: boolean) {
  const { width, height } = ctx.canvas;
  validate(parts, width, height, full);
  for (const part of parts) {
    const { x, y, w, h } = part;
    ctx.save();
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'copy';
      ctx.shadowColor = 'transparent';
      if ('filter' in ctx) ctx.filter = 'none';
      if (w !== width || h !== height) {
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();
        ctx.beginPath();
      }
      if ('source' in part) ctx.drawImage(part.source, x, y, w, h, x, y, w, h);
      else ctx.drawImage(part.bitmap, x, y);
    } finally {
      ctx.restore();
    }
  }
}
