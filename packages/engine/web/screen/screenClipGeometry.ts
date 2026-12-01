// SPDX-License-Identifier: Apache-2.0
// Internal stable clip aliases for browser diagnostics and Play semantics.
import { gameViewRuntime } from '@egret/engine/ui';
import type * as Shared from '@egret/engine/ui/view-session';
export type { ClipPoint } from '@egret/engine/ui/view-session';
export const rectanglePolygon: typeof Shared.rectanglePolygon = gameViewRuntime.rectanglePolygon;
export const polygonBounds: typeof Shared.polygonBounds = gameViewRuntime.polygonBounds;
export const intersectClipPolygons: typeof Shared.intersectClipPolygons = gameViewRuntime.intersectClipPolygons;
export const clippedDisplayRect: typeof Shared.clippedDisplayRect = gameViewRuntime.clippedDisplayRect;
