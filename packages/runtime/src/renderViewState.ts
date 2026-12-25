// SPDX-License-Identifier: Apache-2.0
import type { DisplayObject } from './DisplayObject.js';
import { recordVisualChange, visualOf, VISUAL_CONTENT } from './displayVisualState.js';
import { assertLive } from './displayTreeState.js';

/** A render view borrows an opaque revision. No CPU image, coordinates or GPU handles can be supplied by a node. */
export interface RenderViewState {
  readonly width: number;
  readonly height: number;
  readonly revision: number;
  readonly ready: boolean;
  readonly token: object;
}

export function readRenderView(node: DisplayObject): RenderViewState | undefined {
  return visualOf(node).renderView;
}

export function publishRenderView(node: DisplayObject, view: RenderViewState): void {
  assertLive(node);
  const state = visualOf(node);
  state.renderView = view;
  // The same bounds serve measurement, picking and clipping, even though the source stays on the GPU.
  state.primitives = [{ rect: { x: 0, y: 0, width: view.width, height: view.height }, color: 0xffffff, alpha: 1 }];
  recordVisualChange(node, VISUAL_CONTENT);
}
