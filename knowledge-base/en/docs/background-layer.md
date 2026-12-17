# Drawing a retained background in the browser

English | [简体中文](../../Cns/docs/background-layer.md)

Use `@egret/engine/web/background` for an independent Canvas 2D layer that can keep the previous picture visible until a replacement is ready. A map changes when a building moves or a season turns. Actors, input, collision, clocks and saves keep running on the main thread. The layer has no effect on the default engine entry or the resolution of the game.

Wing includes the layer in Studio bundles when the selected engine exports it. Older engines without this entry remain usable for other projects. Select an engine with this entry before using the layer.

## Move a marker, then prepare dusk

Provide a dedicated `<canvas id="terrain" width="800" height="450"></canvas>` and `<button id="dusk">Dusk</button>`. Use a bundler that resolves the package for **both** modules and emits the worker at the configured URL. A page import map does not resolve a worker's bare imports. Alternatively, use a relative URL to the same built entry in both modules and keep its relative imports. Serve over HTTP with the required module MIME type and a policy permitting the worker. In a single-file build, `--with background` adds these exports; the worker script still belongs to the game.

```js
// terrain.mjs
export const terrain = {
  capture(_, world) {
    return { sky: world.sky, x: world.markerX };
  },
  create() {
    let previous;
    return {
      draw(g, state) {
        const { width: w, height: h } = g.canvas;
        const full = { x: 0, y: 0, w, h };
        const mark = x => ({ x, y: 0, w: 12, h: 12 });
        if (previous?.sky === state.sky && previous.x === state.x) return null;
        const dirty = previous?.sky === state.sky ? [mark(previous.x), mark(state.x)] : full;

        g.fillStyle = state.sky;
        if (Array.isArray(dirty)) g.fillRect(previous.x, 0, 12, 12);
        else g.fillRect(0, 0, w, h);
        g.fillStyle = '#fff';
        g.fillRect(state.x, 0, 12, 12);
        previous = state;
        return dirty;
      }
    };
  }
};
```

```js
// terrain-worker.mjs
import { mountBackgroundPainter } from '@egret/engine/web/background';
import { terrain } from './terrain.mjs';

mountBackgroundPainter(terrain);
```

```js
// page.mjs
import { createBackgroundLayer } from '@egret/engine/web/background';
import { terrain } from './terrain.mjs';

const ctx = document.querySelector('#terrain').getContext('2d');
const layer = createBackgroundLayer(ctx, terrain, {
  workerURL: new URL('./terrain-worker.mjs', import.meta.url)
});
await layer.paint({ sky: '#407ab2', markerX: 2 });
await layer.paint({ sky: '#407ab2', markerX: 48 });
const dusk = { sky: '#884255', markerX: 48 };
void layer.prepare(dusk);

const button = document.querySelector('#dusk');
button.onclick = async () => {
  const shown = await layer.paint(dusk);
  if (shown) console.log(layer.status().last);
};

export function leave() {
  button.onclick = null;
  layer.dispose();
}
```

Use opaque sky colors and integer marker coordinates inside the canvas in this example. The first paint fills the entire layer. A move replaces the old and new patches. The speculative dusk frame stays hidden until the player confirms it. Normal use should dispatch work on a change, outside the frame loop. Call `leave()` when the scene closes.

## Painter contract

- `capture(ctx, input)` runs synchronously on the page. Return a small deterministic JSON projection with every visual input, including transforms, language and relevant asset versions. Use finite numbers, strings, booleans, null, arrays and plain data objects. Convert sets, maps, dates and functions yourself. Invalid captures may throw synchronously. The layer matches serialized values in property order and canvas dimensions, so keep field order stable. It retains a snapshot for restoration. Keep sensitive state and live references out of the projection.
- `create(inWorker)` loads full-quality resources for a painter. It can return a promise. Use the same drawing logic in both environments. Associate assets with the captured version, or rebuild the layer when changing assets. `draw(g, record)` is synchronous. Paint every changed pixel on the retained working surface before returning dirty rectangles, one rectangle or `null` for no changes. A first draw or a resized surface needs a complete picture. Include old and new positions, filters, shadows, strokes and neighboring cells that depend on the change. If unsure, repaint everything. Returning a larger transfer region cannot repair pixels the painter missed.
- Rectangles use physical pixels. The layer rounds outwards, clips to the canvas and merges overlaps. Invalid hints, over 24 inputs, over eight merged patches or coverage above 65% request a full transfer. A missed baseline also forces a full copy. An unchanged, synchronized surface transfers zero pixels. A clipped copy replaces transparent pixels too. Keep the destination context free of existing clips and paths and owned by this layer alone. Keep the original game canvas with its renderer.
- `paint` resolves true after a canvas commit. Superseded, cancelled or unsuccessful requests resolve false. `ready()` follows replacements until the latest visible request settles. Before capturing a screenshot, check that it returns true. It returns false if the front context is lost or the canvas size no longer matches, even when the last paint succeeded. It does not wait for physical display. A scene should also check its own revision before changing hit areas.
- One job runs and only the latest replacement waits. Worker cancellation is cooperative between steps. A long synchronous draw cannot be interrupted. At most one upcoming frame can be prepared with `prepare`. It may be refused when hidden, busy, over budget or using local drawing. Matching work in progress can become the next visible job. A ready match swaps in without a second draw. Mismatches discard the prediction and require the real input. Speculation moves work earlier and can waste time on wrong guesses. Use it only for predictable transitions.
- `status()` reports request and presentation IDs, coalescing, hits, promotions, discarded cached frames, reservations, transfer pixels, fallback reason and CPU timings. Compare `last.readyMs` with `lastWarm.elapsedMs`, misses and frame spacing. A fast hit alone says nothing about total work or energy use.

## Budget, fallback and cleanup

One full surface costs `width × height × 4` logical bytes. By default `budgetBytes` is 80 MiB. Worker reservations cover one retained surface, up to one snapshot and `adapter.extraSurfaces` additional full worker surfaces. The local route reserves one staging surface. The visible canvas, application assets, decoder caches, browser copies and GPU allocations are separate. Assign budgets across all game layers. This estimate is not a process memory limit.

Worker startup, transfer errors or timeout switch the instance to its local painter. Missing APIs, no worker URL or an insufficient worker budget also use the local path. Local drawing can block the page. `deadlineMs` defaults to 15000 and covers each worker response or local initialization. It cannot preempt JavaScript or cancel the game's own asset loader. A missing full-resolution asset or a budget below one surface should fail the paint without showing reduced art. Losing the front context cancels work. A restore at the same size resubmits the last snapshot. A lost working canvas and its painter are replaced before reuse. The replacement starts with a full draw. On resize, send a new paint including an updated transform.

Completed predictions expire after `warmTTL` milliseconds (5000 by default). Hiding the page drops idle speculation. Use `trim()` on memory pressure or before externally clearing the canvas, then repaint. `dispose()` releases the layer, removes listeners, closes cached bitmaps and terminates its worker. A terminated worker need not execute painter cleanup. Keep external ownership with the game. Each layer owns a dedicated worker, without a global pool.

The design follows the [retained county map](https://github.com/cnedwin/PortedGamesEgret/blob/50a4b025d04e9f0ad19aa23ce3593e26b109dd43/PeachCreek/src/map-worker.mjs) in the Egret examples. No game assets or game state model are required. After building, run `node --test tests/web/background-layer.test.mjs` for controlled tests. On every target browser compare original-resolution frames before measuring performance. Exercise failed workers, wrong predictions, rapid changes, transparent patches, resize and recovery separately. Native hosts need their own adapter.
