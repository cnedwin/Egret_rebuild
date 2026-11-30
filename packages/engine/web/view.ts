// SPDX-License-Identifier: Apache-2.0
// Preserve the old browser entry and its runtime identities through the existing UI import-map key.
import { gameViewRuntime } from '@egret/engine/ui';
import type * as Shared from '@egret/engine/ui/view';
export type {
  Badges,
  CompactOptions,
  Request,
  ViewAnchor,
  ViewSize,
  ViewParagraphStyle,
  ViewPanel,
  ViewText,
  ViewButton,
  ViewBar,
  ViewToggle,
  ViewSpace,
  ViewImage,
  ViewPart,
  ViewSkin,
  ViewDescription,
  ViewRect,
  ViewFrame,
  ViewVariant,
  ViewPlannedPart,
  ViewPlan
} from '@egret/engine/ui/view';
/** A dark skin shared by all view hosts. */
export const DEFAULT_VIEW_SKIN: typeof Shared.DEFAULT_VIEW_SKIN = gameViewRuntime.DEFAULT_VIEW_SKIN;
/** Shorter screen side in CSS pixels that selects a tablet view variant. */
export const TABLET_SHORT_SIDE: typeof Shared.TABLET_SHORT_SIDE = gameViewRuntime.TABLET_SHORT_SIDE;
/** Validate a view description and its named parts. */
export const checkView: typeof Shared.checkView = gameViewRuntime.checkView;
/** Plan the rectangles of a view's selected layout. */
export const planView: typeof Shared.planView = gameViewRuntime.planView;
/** Make a tree of red dots and aggregate badge counts. */
export const createBadges: typeof Shared.createBadges = gameViewRuntime.createBadges;
/** Wrap an asynchronous request with one-in-flight behavior. */
export const createRequest: typeof Shared.createRequest = gameViewRuntime.createRequest;
/** Format a number compactly for the selected locale. */
export const formatCompact: typeof Shared.formatCompact = gameViewRuntime.formatCompact;
/** Give the label for a keyboard or gamepad key. */
export const keyCap: typeof Shared.keyCap = gameViewRuntime.keyCap;
