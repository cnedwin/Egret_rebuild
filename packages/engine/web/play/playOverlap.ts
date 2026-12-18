// SPDX-License-Identifier: Apache-2.0
// Overlap in a play game: what sprites draw, taken as upright boxes on the stage, tested against each other, and maps
// of tiles from rows of characters, with solid cells a sprite can be pushed out of.
import { EgretError } from '@egret/runtime';
import type { DisplayObject, Sprite } from '@egret/engine';
import { boundsOf } from '../internal/stageQueries.js';

const invalid = (why: string): EgretError => new EgretError('PLAY_OPTIONS_INVALID', { cause: new Error(why) });
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const colour = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffff;

/** A map of tiles to make: the size of a tile, where its top left corner is, its colours, which characters are solid, and its layer. */
export interface PlayTilesOptions {
  /** The width and height of one tile; 32 unless given. */
  readonly size?: number;
  readonly x?: number;
  readonly y?: number;
  /** The colour of each character's tiles; `#` is grey and the rest are not drawn unless given. */
  readonly colors?: Readonly<Record<string, number>>;
  /** The characters that are solid; `'#'` unless given. */
  readonly solid?: string;
  readonly layer?: Sprite;
}
/** A map of tiles: read and change its cells, and push a sprite out of its solid ones. */
export interface PlayTiles {
  /** The sprite the tiles are drawn in. */
  readonly sprite: Sprite;
  readonly columns: number;
  readonly rows: number;
  readonly size: number;
  /** The character of a cell, or `''` outside the map. */
  at(column: number, row: number): string;
  /** Changes the character of a cell and draws the map again. */
  set(column: number, row: number, character: string): void;
  /** The cell under a point of the layer the map is in: `{ column, row }`. */
  cellAt(x: number, y: number): { column: number; row: number };
  /** Whether a point of the layer the map is in is on a solid tile. */
  solidAt(x: number, y: number): boolean;
  /** How far to move `a` out of the solid tiles it overlaps, `{ x, y }`, or `undefined` when it overlaps none. */
  pushOut(a: DisplayObject): { x: number; y: number } | undefined;
}

/** An upright box on the stage. */
export interface StageBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export const boxOf = (node: DisplayObject): StageBox | undefined => {
  const own = boundsOf(node);
  if (!(own.width > 0) || !(own.height > 0)) return undefined;
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const [x, y] of [
    [own.x, own.y],
    [own.x + own.width, own.y],
    [own.x, own.y + own.height],
    [own.x + own.width, own.y + own.height]
  ] as const) {
    const at = node.localToGlobal(x, y);
    left = Math.min(left, at.x);
    right = Math.max(right, at.x);
    top = Math.min(top, at.y);
    bottom = Math.max(bottom, at.y);
  }
  return { left, top, right, bottom };
};
const meet = (a: StageBox, b: StageBox, shrink: number): boolean =>
  a.left + shrink < b.right - shrink &&
  b.left + shrink < a.right - shrink &&
  a.top + shrink < b.bottom - shrink &&
  b.top + shrink < a.bottom - shrink;
export const seen = (node: DisplayObject): boolean => !node.isDisposed && node.visible && node.parent !== undefined;

/** Whether what two sprites draw overlaps, taken as upright boxes; `shrink` takes that much off every side of both. */
export function overlaps(a: DisplayObject, b: DisplayObject, shrink = 0): boolean {
  if (!seen(a) || !seen(b)) return false;
  const first = boxOf(a),
    second = boxOf(b);
  return first !== undefined && second !== undefined && meet(first, second, shrink);
}

/** The first of the sprites that overlaps `a`, or undefined. */
export function hits<T extends DisplayObject>(a: DisplayObject, others: readonly T[], shrink = 0): T | undefined {
  if (!seen(a)) return undefined;
  const first = boxOf(a);
  if (first === undefined) return undefined;
  for (const other of others) {
    // A sprite does not hit itself, so a list may hold it.
    if ((other as DisplayObject) === a || !seen(other)) continue;
    const second = boxOf(other);
    if (second !== undefined && meet(first, second, shrink)) return other;
  }
  return undefined;
}

/** Every one of the sprites that overlaps `a`. */
export function hitsAll<T extends DisplayObject>(a: DisplayObject, others: readonly T[], shrink = 0): T[] {
  const found: (typeof others)[number][] = [];
  if (!seen(a)) return found;
  const first = boxOf(a);
  if (first === undefined) return found;
  for (const other of others) {
    if ((other as DisplayObject) === a || !seen(other)) continue;
    const second = boxOf(other);
    if (second !== undefined && meet(first, second, shrink)) found.push(other);
  }
  return found;
}

/** How far to move `a` so that it no longer overlaps `b`, by the shorter way out, or undefined. */
export function pushOut(a: DisplayObject, b: DisplayObject): { x: number; y: number } | undefined {
  if (!seen(a) || !seen(b)) return undefined;
  const first = boxOf(a),
    second = boxOf(b);
  if (first === undefined || second === undefined || !meet(first, second, 0)) return undefined;
  // The four ways out; the shortest is taken, and of two the same length the vertical one, so a box set
  // down on a floor is lifted and not slid.
  const left = second.left - first.right,
    right = second.right - first.left,
    up = second.top - first.bottom,
    down = second.bottom - first.top;
  const x = -left < right ? left : right,
    y = -up < down ? up : down;
  return Math.abs(x) < Math.abs(y) ? { x, y: 0 } : { x: 0, y };
}

/** Whether the middles of what two sprites draw are within `distance` of each other. */
export function near(a: DisplayObject, b: DisplayObject, distance: number): boolean {
  if (!finite(distance) || !seen(a) || !seen(b)) return false;
  const first = boxOf(a),
    second = boxOf(b);
  if (first === undefined || second === undefined) return false;
  const dx = (first.left + first.right - second.left - second.right) / 2,
    dy = (first.top + first.bottom - second.top - second.bottom) / 2;
  return dx * dx + dy * dy <= distance * distance;
}

/** A map of tiles from rows of characters, drawn in one sprite that `sprite` makes in a layer. */
export function createPlayTiles(
  rows: readonly string[],
  o: PlayTilesOptions,
  sprite: (layer: Sprite) => Sprite,
  world: Sprite
): PlayTiles {
  if (!Array.isArray(rows) || rows.length === 0 || rows.some(row => typeof row !== 'string'))
    throw invalid('tiles takes rows of characters');
  const size = finite(o?.size) && o.size > 0 ? o.size : 32,
    solid = typeof o?.solid === 'string' ? o.solid : '#',
    colors: Record<string, number> = { '#': 0x6b7280, ...(o?.colors ?? {}) },
    cells = rows.map(row => [...row]),
    columns = Math.max(...cells.map(row => row.length)),
    node = sprite(o?.layer ?? world);
  node.x = finite(o?.x) ? o.x : 0;
  node.y = finite(o?.y) ? o.y : 0;
  const draw = (): void => {
    const g = node.graphics.clear();
    // An empty fill over the whole map keeps its bounds those of the map.
    g.beginFill(0, 0)
      .drawRect(0, 0, columns * size, cells.length * size)
      .endFill();
    for (let row = 0; row < cells.length; row++)
      for (let column = 0; column < cells[row]!.length; column++) {
        const color = colors[cells[row]![column]!];
        if (colour(color))
          g.beginFill(color)
            .drawRect(column * size, row * size, size, size)
            .endFill();
      }
  };
  draw();
  const at = (column: number, row: number): string => cells[row]?.[column] ?? '';
  const cellAt = (x: number, y: number) => ({
    column: Math.floor((x - node.x) / size),
    row: Math.floor((y - node.y) / size)
  });
  const corner = (column: number, row: number) => node.localToGlobal(column * size, row * size);
  return {
    sprite: node,
    columns,
    rows: cells.length,
    size,
    at,
    set(column, row, character) {
      if (cells[row] === undefined || column < 0 || column >= columns || typeof character !== 'string') return;
      cells[row]![column] = character.slice(0, 1) || ' ';
      draw();
    },
    cellAt,
    solidAt(x, y) {
      const cell = cellAt(x, y);
      return solid.includes(at(cell.column, cell.row) || '\u0000');
    },
    pushOut(a) {
      if (!seen(a) || !seen(node)) return undefined;
      const first = boxOf(a);
      if (first === undefined) return undefined;
      const origin = corner(0, 0),
        far = corner(1, 1),
        unitX = far.x - origin.x,
        unitY = far.y - origin.y;
      if (!(unitX > 0) || !(unitY > 0)) return undefined;
      let moveX = 0,
        moveY = 0;
      // Out of the most overlapped solid tile first, then of what still overlaps, a few times at most.
      for (let round = 0; round < 4; round++) {
        const box = {
          left: first.left + moveX,
          right: first.right + moveX,
          top: first.top + moveY,
          bottom: first.bottom + moveY
        };
        let best: { x: number; y: number } | undefined,
          most = 0;
        const c0 = Math.floor((box.left - origin.x) / unitX),
          c1 = Math.floor((box.right - origin.x) / unitX),
          r0 = Math.floor((box.top - origin.y) / unitY),
          r1 = Math.floor((box.bottom - origin.y) / unitY);
        for (let row = Math.max(0, r0); row <= Math.min(cells.length - 1, r1); row++)
          for (let column = Math.max(0, c0); column <= Math.min(columns - 1, c1); column++) {
            if (!solid.includes(at(column, row) || '\u0000')) continue;
            const cell = {
              left: origin.x + column * unitX,
              right: origin.x + (column + 1) * unitX,
              top: origin.y + row * unitY,
              bottom: origin.y + (row + 1) * unitY
            };
            if (!meet(box, cell, 0)) continue;
            const area =
              (Math.min(box.right, cell.right) - Math.max(box.left, cell.left)) *
              (Math.min(box.bottom, cell.bottom) - Math.max(box.top, cell.top));
            if (area <= most) continue;
            most = area;
            const left = cell.left - box.right,
              right = cell.right - box.left,
              up = cell.top - box.bottom,
              down = cell.bottom - box.top;
            const x = -left < right ? left : right,
              y = -up < down ? up : down;
            best = Math.abs(x) < Math.abs(y) ? { x, y: 0 } : { x: 0, y };
          }
        if (best === undefined) break;
        moveX += best.x;
        moveY += best.y;
      }
      return moveX === 0 && moveY === 0 ? undefined : { x: moveX, y: moveY };
    }
  };
}
