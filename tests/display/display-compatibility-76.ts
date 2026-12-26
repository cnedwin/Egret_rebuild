// SPDX-License-Identifier: Apache-2.0
// An unchanged consumer of the 7.5 profile. Game fields deliberately collide
// with the concepts added in 7.6. No DOM, host extension or type suppression.
import { Sprite, createEngineForProfile } from '@egret/engine';
import type { SharedRenderFrame2D, SharedRenderHostAdapter } from '@egret/engine';

export class QuestItem extends Sprite {
  zIndex = 'foreground';
  sortableChildren = 'by-cost';
  pixelHitTest = 'ink';
  cacheAsBitmap(): string { return 'inventory'; }
  onAddedToStage(): string { return 'open'; }
}

export function start(draw: (frame: SharedRenderFrame2D) => void, timer: SharedRenderHostAdapter['setTimeout']) {
  const host: SharedRenderHostAdapter = {
    sharedFrameProfile: 'egret.shared-frame2d/1',
    surface: {},
    async close() {},
    setTimeout: timer,
    renderSharedFrame(frame) {
      draw(frame);
      return undefined;
    }
  };
  return createEngineForProfile({ host }, 'egret.shared-frame2d/1');
}

// The optional module also works with that same class and the original host type.
import {
  setSortableChildren, setZIndex, getZIndex, getDrawOrder, getDrawOrderStatus,
  enablePixelHit, createPixelHitMask, getPixelHitStats, observeDisplay, getDisplayLifecycleStats,
  createRenderTexture2D, cacheAsBitmap
} from '@egret/engine/display';
import type {
  DrawOrderStatus, PixelHitMask, PixelHitMaskInput, PixelHitOptions, PixelHitController, PixelHitStats,
  DisplayLifecycleEvent, DisplayLifecycleHandlers, DisplayLifecycleKind, DisplayLifecycleReason,
  DisplayLifecycleOptions, DisplayLifecycleStats, RenderTexture2D, RenderTextureDrawOptions,
  BitmapCache2D, BitmapCacheOptions
} from '@egret/engine/display';

export function drawPanel(
  engine: Awaited<ReturnType<typeof start>>, panel: QuestItem, mask: PixelHitMaskInput,
  cacheOptions: BitmapCacheOptions, options: DisplayLifecycleOptions
) {
  const scope = engine.createScope();
  const handlers: DisplayLifecycleHandlers = {
    addedToStage(event: DisplayLifecycleEvent) {
      const kind: DisplayLifecycleKind = event.kind;
      const reason: DisplayLifecycleReason = event.reason;
      void [kind, reason];
    }
  };
  const stop = observeDisplay(panel, handlers, options);
  engine.stage.addChild(panel);
  setSortableChildren(engine.stage, true);
  setZIndex(panel, 1);
  const status: DrawOrderStatus = getDrawOrderStatus(engine.stage);
  const original: string = panel.zIndex;
  const depth: number = getZIndex(panel);
  const map: PixelHitMask = createPixelHitMask(mask);
  const config: PixelHitOptions = { mask: map };
  const pick: PixelHitController = enablePixelHit(panel, config);
  const usage: PixelHitStats = getPixelHitStats(engine.stage);
  const cache: BitmapCache2D = cacheAsBitmap(engine, scope, panel, cacheOptions);
  const stats: DisplayLifecycleStats = getDisplayLifecycleStats();
  stop();
  return { pick, cache, usage, stats, status, original, depth, order: getDrawOrder(engine.stage), scope };
}

export async function snapshot(engine: Awaited<ReturnType<typeof start>>, item: QuestItem, draw: RenderTextureDrawOptions) {
  const scope = engine.createScope();
  try {
    const picture: RenderTexture2D = createRenderTexture2D(engine, scope);
    await picture.draw(item, draw);
    return await picture.readPixels();
  } finally {
    scope.dispose();
  }
}
