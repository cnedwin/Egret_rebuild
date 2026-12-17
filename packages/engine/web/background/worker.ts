// SPDX-License-Identifier: Apache-2.0
import type { BackgroundAdapter, BackgroundPainter, Task, Transfer } from './types.js';
import { regions, release, watchSurface } from './regions.js';

/** Call once at the top level of a dedicated module worker. All painter code is statically imported by the game. */
export function mountBackgroundPainter<Record>(adapter: Pick<BackgroundAdapter<unknown, Record>, 'create'>): void {
  if (
    typeof document !== 'undefined' ||
    typeof self === 'undefined' ||
    typeof self.postMessage !== 'function' ||
    self.onmessage
  )
    throw Error('Expected a dedicated background worker');
  let ctx: OffscreenCanvasRenderingContext2D | null = null,
    watch: ReturnType<typeof watchSurface> | undefined,
    painter: BackgroundPainter<Record> | undefined;
  let previous = 0,
    busy = false,
    cancelled = 0;
  const fail = (id: number, error: unknown) =>
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  self.onmessageerror = () => fail(0, 'Worker message decode');
  self.onmessage = async ({ data }: MessageEvent<Task<Record> | { cancel: number }>) => {
    if ('cancel' in data) {
      cancelled = data.cancel;
      return;
    }
    const { id, width, height, visible, record, warm } = data;
    if (busy) return fail(id, 'Worker overlap');
    busy = true;
    const parts: Transfer[] = [];
    try {
      const start = performance.now();
      if (!ctx || ctx.canvas.width !== width || ctx.canvas.height !== height || watch?.invalid()) {
        watch?.detach();
        painter?.dispose?.();
        if (ctx) ctx.canvas.width = 0;
        ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
        if (!ctx) throw Error('Missing 2D surface');
        watch = watchSurface(ctx);
        painter = await adapter.create(true);
        if (watch.invalid()) throw Error('Lost 2D surface');
        previous = 0;
      }
      if (id === cancelled) return self.postMessage({ id, cancelled: true });
      const ready = performance.now();
      const change = painter!.draw(ctx, record);
      // A cancelled or unconfirmed draw may have advanced the retained surface ahead of the front buffer.
      const areas = regions(change, width, height, warm || !previous || previous !== visible);
      previous = id;
      const drawn = performance.now();
      for (const rect of areas) {
        if (id === cancelled) return self.postMessage({ id, cancelled: true });
        const bitmap = await createImageBitmap(ctx.canvas, rect.x, rect.y, rect.w, rect.h);
        parts.push({ ...rect, bitmap });
      }
      if (watch?.invalid()) throw Error('Lost 2D surface');
      const cost = { initMs: ready - start, paintMs: drawn - ready, snapshotMs: performance.now() - drawn };
      self.postMessage({ id, parts, cost }, { transfer: parts.map(p => p.bitmap) });
      parts.length = 0;
    } catch (error) {
      fail(id, error);
    } finally {
      release(parts);
      busy = false;
    }
  };
}
