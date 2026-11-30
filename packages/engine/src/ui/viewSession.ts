// SPDX-License-Identifier: Apache-2.0
// The shared session is a narrow host adapter entry, not a default Engine API.
export { createPlayViewSession } from './gameViewSession.js';
export type {
  GameViewSession,
  GameViewSessionHooks,
  GameViewDialogsLifecycle,
  PlayView,
  PlayViewBinding,
  PlayViewEditOptions,
  PlayViewOptions
} from './gameViewSession.js';
export type {
  GameViewHost,
  GameViewEditor,
  GameViewTextInputRequest,
  GameViewText,
  GameViewTextOptions,
  GameViewImageOptions,
  GameViewKeySample
} from './gameViewHost.js';
export {
  pointerTapActivation,
  semanticTapActivation,
  directViewActivation,
  viewTapActivation
} from './gameViewActivation.js';
export type { PlayActivationSource, PlayTapActivation, PlayViewActivation } from './gameViewActivation.js';
export { rectanglePolygon, polygonBounds, intersectClipPolygons, clippedDisplayRect } from './gameViewGeometry.js';
export type { ClipPoint } from './gameViewGeometry.js';
export { createPlayViewScrolls } from './gameViewScroll.js';
export type { PlayViewScroll, PlayScrollViewport } from './gameViewScroll.js';
