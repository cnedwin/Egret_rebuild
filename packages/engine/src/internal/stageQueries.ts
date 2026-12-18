// SPDX-License-Identifier: Apache-2.0
// How the code of the engine picks and measures on the stage. The browser layer reaches the core only through package
// entries and holds its own copy of these two functions, with the same budgets, in web/internal/stageQueries.ts.
import type { Rectangle2D } from '@egret/contracts';
import type { DisplayObject, Stage } from '@egret/runtime';

/**
 * The budgets of what one frame draws: the node limit of the shared frame capture, which pointer and hover input also
 * pick with when their options give none, and the most primitives a bounds query admits, which covers the content of
 * such a frame. With them, whatever the engine draws its own code can pick and measure. `hitTest` and `getBounds` keep
 * their documented defaults for the application; tests/display/first-party-stage-queries.test.mjs refuses a call of
 * either from first-party code outside these two modules.
 */
const PICK = Object.freeze({ maxNodes: 65536 });
const MEASURE = Object.freeze({ maxNodes: 65536, maxPrimitives: 262144 });

/** The topmost node under a point of the stage, as its `hitTest` finds it, with the node budget of one frame. */
export function hitTestStage(stage: Stage, x: number, y: number): DisplayObject | undefined {
  return stage.hitTest(x, y, PICK);
}

/** What a node and its children draw, in its own units, as `getBounds` measures it, with the budgets of one frame. */
export function boundsOf(node: DisplayObject): Rectangle2D {
  return node.getBounds(MEASURE);
}
