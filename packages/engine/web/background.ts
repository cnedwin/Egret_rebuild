// SPDX-License-Identifier: Apache-2.0
// No canvas, worker or timer is created by importing this opt-in entry.
export { createBackgroundLayer } from './background/layer.js';
export { mountBackgroundPainter } from './background/worker.js';
export type {
  BackgroundAdapter,
  BackgroundLayer,
  BackgroundLayerOptions,
  BackgroundLayerStatus,
  BackgroundPainter,
  BackgroundPaintContext,
  BackgroundPatch,
  BackgroundTiming
} from './background/types.js';
