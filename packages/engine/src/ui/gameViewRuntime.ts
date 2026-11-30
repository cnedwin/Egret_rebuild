// SPDX-License-Identifier: Apache-2.0
import { prepareConfirmCopy, planConfirmLayout } from './gameViewConfirm.js';
import {
  DEFAULT_VIEW_SKIN,
  TABLET_SHORT_SIDE,
  checkView,
  planView,
  createBadges,
  createRequest,
  formatCompact,
  keyCap
} from './gameView.js';
import {
  createPlayViewSession,
  pointerTapActivation,
  semanticTapActivation,
  directViewActivation,
  viewTapActivation,
  rectanglePolygon,
  polygonBounds,
  intersectClipPolygons,
  clippedDisplayRect,
  createPlayViewScrolls
} from './viewSession.js';

/** Stable grouped runtime seam for browser adapters using the existing UI entry.
 * Raw ESM games need no new import-map keys to keep using Play or its old view API.
 * The optional view entries retain the same function and object identities.
 */
export const gameViewRuntime = Object.freeze({
  DEFAULT_VIEW_SKIN,
  TABLET_SHORT_SIDE,
  checkView,
  planView,
  createBadges,
  createRequest,
  formatCompact,
  keyCap,
  createPlayViewSession,
  pointerTapActivation,
  semanticTapActivation,
  directViewActivation,
  viewTapActivation,
  rectanglePolygon,
  polygonBounds,
  intersectClipPolygons,
  clippedDisplayRect,
  createPlayViewScrolls,
  prepareConfirmCopy,
  planConfirmLayout
});
