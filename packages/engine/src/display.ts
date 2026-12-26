// SPDX-License-Identifier: Apache-2.0
export { observeDisplay, getDisplayLifecycleStats } from '@egret/runtime';
export type {
  DisplayLifecycleEvent,
  DisplayLifecycleHandlers,
  DisplayLifecycleOptions,
  DisplayLifecycleKind,
  DisplayLifecycleReason,
  DisplayLifecycleStats
} from '@egret/runtime';
export {
  setSortableChildren,
  setZIndex,
  getZIndex,
  getDrawOrder,
  getDrawOrderStatus,
  getPixelHitStats,
  enablePixelHit,
  createPixelHitMask
} from '@egret/runtime';
export type {
  DrawOrderStatus,
  PixelHitStats,
  PixelHitOptions,
  PixelHitMask,
  PixelHitMaskInput,
  PixelHitController
} from '@egret/runtime';
export { createRenderTexture2D, getDisplayTextureStats } from './renderTexture2D.js';
export type { RenderTexture2D, RenderTextureDrawOptions, DisplayTextureStats } from './renderTexture2D.js';
export { cacheAsBitmap } from './bitmapCache2D.js';
export type { BitmapCache2D, BitmapCacheOptions } from './bitmapCache2D.js';
