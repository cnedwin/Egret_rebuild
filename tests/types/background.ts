// SPDX-License-Identifier: Apache-2.0
import { createBackgroundLayer, mountBackgroundPainter } from '@egret/engine/web/background';
import type {
  BackgroundAdapter, BackgroundLayer, BackgroundLayerOptions, BackgroundPainter,
  BackgroundLayerStatus, BackgroundPaintContext, BackgroundPatch, BackgroundTiming
} from '@egret/engine/web/background';
import * as engine from '@egret/engine';

declare const ctx: CanvasRenderingContext2D;
interface World { tiles: Set<number> }
interface Snapshot { tiles: number[] }
const paint: BackgroundPainter<Snapshot> = {
  draw(g: BackgroundPaintContext, snapshot): BackgroundPatch {
    const { width: w, height: h } = g.canvas;
    g.clearRect(0, 0, w, h);
    for (const x of snapshot.tiles) g.fillRect(x, 0, 1, 1);
    return { x: 0, y: 0, w, h };
  }
};
const adapter: BackgroundAdapter<World, Snapshot> = {
  capture(_, world) { return { tiles: [...world.tiles] }; },
  async create() { return paint; }
};
const options: BackgroundLayerOptions = { workerURL: new URL('./layer.js', import.meta.url), warmTTL: 500 };
const layer: BackgroundLayer<World> = createBackgroundLayer(ctx, adapter, options);
mountBackgroundPainter(adapter);
const committed: Promise<boolean> = layer.paint({ tiles: new Set([1]) });
const prepared: Promise<boolean> = layer.prepare({ tiles: new Set([2]) });
const result: BackgroundLayerStatus = layer.status();
const measured: BackgroundTiming | null = result.last;
void measured; void committed; void prepared;
layer.trim();
layer.dispose();
// @ts-expect-error the default entry stays independent of the browser layer
engine.createBackgroundLayer(ctx, adapter);
// @ts-expect-error the forecast accepts the same game type, not the projected record
layer.prepare({ tiles: [3] });
// @ts-expect-error painting is synchronous after create resolves
const asynchronous: BackgroundPainter<Snapshot> = { async draw() { return null; } };
// @ts-expect-error read-only status cannot change the next request
result.pending = false;
