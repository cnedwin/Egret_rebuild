// SPDX-License-Identifier: Apache-2.0
// How the browser layer picks and measures on the stage: the two functions of packages/engine/src/internal/
// stageQueries.ts, with the same budgets, for modules that reach the core only through package entries.
import type { Rectangle2D } from '@egret/contracts';
import type { DisplayObject, Stage } from '@egret/runtime';

/**
 * The budgets of what one frame draws: 65,536 nodes, the node limit of the shared frame capture, and 262,144
 * primitives, the most a bounds query admits. With them, whatever a browser game draws its own code can pick and
 * measure, while `hitTest` and `getBounds` keep their documented defaults for the application.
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
