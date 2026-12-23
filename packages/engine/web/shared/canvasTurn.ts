// SPDX-License-Identifier: Apache-2.0
// Which canvases the engine shows a quarter turned, and the arithmetic between such a canvas and the page.
//
// A browser game with an `orientation`, on a phone that is held the other way, plans its stage for the element turned,
// lays the canvas out upright and turns it with a CSS transform of the engine's own. The rectangle the page gives for
// it is then the turned one, as wide as the stage is high. Whatever maps the page to the stage, or lays an element of
// the page over the canvas, asks here. A canvas that is not turned, as every canvas is without that option, gets the
// arithmetic each of those places had before, operation for operation, so the numbers are the same to the last bit.

/** 0: as it is laid out. 90: a quarter clockwise, as a landscape game is shown. -90: a quarter the other way. */
export type CanvasTurn = 0 | 90 | -90;
/** What is read of an element's rectangle on the page. */
export interface PageBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}
/** How far in from each edge something reaches. */
export interface TurnEdges {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

const turns = new WeakMap<object, Exclude<CanvasTurn, 0>>();
const listeners = new WeakMap<object, Set<() => void>>();

/** How the engine shows this canvas now. An element it does not know is as the page lays it out: 0. */
export function canvasTurn(canvas: object): CanvasTurn {
  return turns.get(canvas) ?? 0;
}
/** Notes how the engine shows this canvas, with the transform it writes; `tellCanvasTurn` once it is placed. */
export function setCanvasTurn(canvas: object, turn: CanvasTurn): void {
  if (turn === 0) turns.delete(canvas);
  else turns.set(canvas, turn);
}
/** Calls the listeners of this canvas, after it was turned or turned back and the stage follows the new plan. */
export function tellCanvasTurn(canvas: object): void {
  for (const listener of [...(listeners.get(canvas) ?? [])]) listener();
}
/**
 * Calls `listener` whenever the canvas was turned or turned back: what lies over it is then to be placed again. A turn
 * can leave the canvas's own layout size as it was, so no observer of its size tells of it. Returns the removal.
 */
export function onCanvasTurn(canvas: object, listener: () => void): () => void {
  const told = listeners.get(canvas) ?? new Set();
  listeners.set(canvas, told);
  // A listener of its own, so that the same function given twice is told, and removed, twice.
  const own = (): void => listener();
  told.add(own);
  return () => {
    told.delete(own);
  };
}

/** The CSS transform of a turned canvas, moved by `x` and `y`: whole numbers, as `rotate(90deg)` is not everywhere. */
export function turnTransform(turn: Exclude<CanvasTurn, 0>, x = 0, y = 0): string {
  return overTransform(turn, 1, 1, x, y);
}
/** Whether a computed `transform` is a canvas's of this turn, wherever it moves it: not scaled, and not skewed. */
export function isTurnTransform(transform: string, turn: CanvasTurn): boolean {
  if (turn === 0) return false;
  const values = /^matrix\(([^)]*)\)$/.exec(transform)?.[1]?.split(',').map(Number);
  // Compared as numbers: a browser may write the same matrix with other spaces, or a zero with its sign.
  return (
    values !== undefined &&
    values.length === 6 &&
    values.every(Number.isFinite) &&
    values[0] === 0 &&
    values[1] === (turn === 90 ? 1 : -1) &&
    values[2] === (turn === 90 ? -1 : 1) &&
    values[3] === 0
  );
}
/**
 * The CSS transform that lays an element over a turned canvas, about the element's own top left corner: `across` and
 * `down` are the page's pixels in a unit of the element along the stage's axes.
 */
export function overTransform(turn: Exclude<CanvasTurn, 0>, across: number, down: number, x = 0, y = 0): string {
  return turn === 90
    ? `matrix(0, ${across}, ${-down}, 0, ${x}, ${y})`
    : `matrix(0, ${-across}, ${down}, 0, ${x}, ${y})`;
}
/** The canvas's size as the stage has it, in the page's pixels: a turned one's rectangle has its sides exchanged. */
export function uprightSize(
  box: { readonly width: number; readonly height: number },
  turn: CanvasTurn
): { readonly width: number; readonly height: number } {
  return turn === 0 ? box : { width: box.height, height: box.width };
}

/**
 * A distance along an axis of the page that the stage's own axis runs against. The canvas's first pixel on the page
 * is then the stage's last: a point on that edge is given just inside the stage, whose areas do not contain their far
 * edge.
 */
function against(distance: number, length: number, size: number): number {
  const at = ((length - distance) * size) / length;
  return at >= size && distance >= 0 ? size * (1 - Number.EPSILON) : at;
}
/** Where a point of the page is on the stage, which is `width` by `height` and fills the canvas. */
export function stagePoint(
  box: PageBox,
  turn: CanvasTurn,
  width: number,
  height: number,
  x: number,
  y: number
): { x: number; y: number } {
  if (turn === 0) return { x: ((x - box.left) * width) / box.width, y: ((y - box.top) * height) / box.height };
  return turn === 90
    ? { x: ((y - box.top) * width) / box.height, y: against(x - box.left, box.width, height) }
    : { x: against(y - box.top, box.height, width), y: ((x - box.left) * height) / box.width };
}
/** Where a rectangle of the stage is on the page. A quarter turn leaves it a rectangle, its sides exchanged. */
export function pageRect(
  box: PageBox,
  turn: CanvasTurn,
  width: number,
  height: number,
  rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
): { x: number; y: number; width: number; height: number } {
  const size = uprightSize(box, turn),
    across = size.width / width,
    down = size.height / height;
  if (turn === 0)
    return {
      x: box.left + rect.x * across,
      y: box.top + rect.y * down,
      width: rect.width * across,
      height: rect.height * down
    };
  const wide = rect.height * down,
    tall = rect.width * across;
  return turn === 90
    ? { x: box.left + box.width - rect.y * down - wide, y: box.top + rect.x * across, width: wide, height: tall }
    : { x: box.left + rect.y * down, y: box.top + box.height - rect.x * across - tall, width: wide, height: tall };
}
/** Where a point `x`, `y` from the stage's top left corner is on the page, `x` and `y` in the page's pixels. */
export function pageCorner(box: PageBox, turn: CanvasTurn, x = 0, y = 0): { readonly x: number; readonly y: number } {
  if (turn === 0) return { x: box.left + x, y: box.top + y };
  return turn === 90
    ? { x: box.left + box.width - y, y: box.top + x }
    : { x: box.left + y, y: box.top + box.height - x };
}
/** A movement on the page, along the stage's axes. */
export function stageMove(turn: CanvasTurn, x: number, y: number): { readonly x: number; readonly y: number } {
  return turn === 0 ? { x, y } : turn === 90 ? { x: y, y: -x } : { x: -y, y: x };
}
/** What reaches in from the page's edges, as the stage has it: turned clockwise, its left is the page's top. */
export function turnEdges(edges: TurnEdges, turn: CanvasTurn): TurnEdges {
  if (turn === 0) return edges;
  return turn === 90
    ? { top: edges.right, right: edges.bottom, bottom: edges.left, left: edges.top }
    : { top: edges.left, right: edges.top, bottom: edges.right, left: edges.bottom };
}
