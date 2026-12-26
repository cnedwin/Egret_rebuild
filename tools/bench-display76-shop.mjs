// SPDX-License-Identifier: Apache-2.0
// This fixture is appended to the timer module only when the candidate supports display.
// No forced draw limits, single-page batching, custom shaders, masks or extra render passes.
import { Sprite } from '@egret/engine';
import { cacheAsBitmap } from '@egret/engine/display';

export function setup(sdk, scope, lease, scenario, arm) {
  const panel = sdk.stage.addChild(scope.use(new Sprite()));
  panel.graphics.beginFill(0x162337).drawRect(0, 0, 512, 512);
  panel.x = 128;
  panel.y = 50;
  const icons = [];
  // Each card has one background and one item, five rating stars, a coin and a price digit.
  // All icons share a single atlas. Consecutive icons can be batched in both configurations.
  for (let i = 0; i < 25; i++) {
    const card = panel.addChild(new Sprite());
    card.x = 8 + (i % 5) * 100;
    card.y = 8 + Math.floor(i / 5) * 100;
    card.graphics.beginFill(0x384c69).drawRect(0, 0, 96, 96);
    function icon(cell, x, y, size) {
      const bitmap = card.addChild(new Bitmap(lease));
      bitmap.x = x;
      bitmap.y = y;
      bitmap.scaleX = bitmap.scaleY = size / 16;
      bitmap.sourceRect = { x: (cell % 16) * 16, y: (cell >> 4) * 16, width: 16, height: 16 };
      icons.push(bitmap);
    }
    icon(i, 24, 4, 48);
    for (let j = 0; j < 5; j++) icon(j < (i % 5) + 1 ? 37 : 38, 8 + j * 16, 56, 16);
    icon(49, 30, 76, 16);
    icon(64 + (i % 10), 50, 76, 16);
  }
  if (icons.length !== 200 || panel.width !== 512 || panel.height !== 512) throw Error('Bad panel');
  let cache,
    dynamic = false,
    start;
  return {
    step(k) {
      if (dynamic) icons[0].x = 24 + (k % 2);
      else panel.x = 128 + (k >= 300 ? k % 2 : 0);
    },
    async initialize(draw, host) {
      // Warm the direct pipeline before attaching the hint. Account for both clocks independently.
      for (let i = 0; i < 300; i++) {
        draw(i);
        await host.whenIdle();
      }
      const start = performance.now();
      if (arm === 'c') cache = cacheAsBitmap(sdk, scope, panel);
      const attach = performance.now() - start;
      const draws = [];
      // A draw schedules the optional bake on a microtask. Include the initial synchronous
      // capture and preparation there. Track asynchronous GPU completion in wallMs only.
      for (let i = 0; i < 5; i++) {
        const t = performance.now();
        draw(i);
        await Promise.resolve();
        const cpuMs = performance.now() - t;
        await host.whenIdle();
        draws.push({ cpuMs, wallMs: performance.now() - t, state: cache?.state });
      }
      const elapsed = performance.now() - start;
      const steady = [];
      if (scenario === 'shop') {
        for (let i = 0; i < 300; i++) {
          const t = performance.now();
          draw(i);
          await Promise.resolve();
          const cpuMs = performance.now() - t;
          await host.whenIdle();
          steady.push({ cpuMs, wallMs: performance.now() - t });
        }
      } else {
        dynamic = true;
        for (let i = 1; i <= 600; i++) {
          draw(i);
          await host.whenIdle();
          steady.push({ rebuilds: cache?.rebuilds, reason: cache?.reason });
        }
      }
      return { elapsed, attach, draws, steady, state: cache?.state, reason: cache?.reason };
    },
    status() {
      const time = performance.now();
      const elapsed = start && time - start;
      start = time;
      return {
        elements: icons.length + 25,
        elapsed,
        hits: cache?.hits,
        rebuilds: cache?.rebuilds,
        state: cache?.state,
        reason: cache?.reason
      };
    }
  };
}
