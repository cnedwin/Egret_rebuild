// SPDX-License-Identifier: Apache-2.0
// Culling of 2D sequence controllers: a view an application makes once and many controllers judge against, and
// whether the Bitmap a controller drives can be seen on the stage, as a Spine display's culling judges it.
import { EgretError, Stage } from '@egret/runtime';
import type { DisplayObject } from '@egret/runtime';
import type { Rectangle2D } from '@egret/contracts';
import type { SequenceCullView } from './types.js';
import { boundsOf } from '../internal/stageQueries.js';

/** A view as admitted: a rectangle of the stage in stage units, and the margin that widens it on every side. */
export interface CullRectangle {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly margin: number;
}
/** What a cull view holds now; undefined while culling is off. */
export interface CullState {
  current: CullRectangle | undefined;
}

const CODE = 'ANIMATION_OPTIONS_INVALID';
/** The largest coordinate, size or margin a view may have. */
const LIMIT = 1e9;
/** The engine bounds its display trees; this only keeps a walk to the stage finite. */
const MAX_DEPTH = 65536;
// Genuine views, by identity: a lookalike object never culls.
const states = new WeakMap<object, CullState>();

/** The own data fields of a view, read without running a getter. Anything else is refused. */
function ownData(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== 'object') throw new EgretError(CODE);
  const row: Record<string, unknown> = {};
  try {
    if (Array.isArray(value)) throw new EgretError(CODE);
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== 'string' || !keys.includes(key)) throw new EgretError(CODE);
      const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !('value' in descriptor)) throw new EgretError(CODE);
      row[key] = descriptor.value;
    }
  } catch (cause) {
    if (cause instanceof EgretError && cause.code === CODE) throw cause;
    throw new EgretError(CODE, { cause });
  }
  return row;
}
const within = (value: unknown, least: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= least && value <= LIMIT;

/**
 * A view of own data fields `x`, `y`, `width` and `height`, finite, with a positive width and height and every value
 * within ±10⁹, and a margin from 0 to 10⁹; undefined turns culling off.
 */
function admit(view: unknown, margin: unknown): CullRectangle | undefined {
  if (view === undefined) return undefined;
  const { x, y, width, height } = ownData(view, ['x', 'y', 'width', 'height']);
  if (
    !within(x, -LIMIT) ||
    !within(y, -LIMIT) ||
    !within(width, Number.MIN_VALUE) ||
    !within(height, Number.MIN_VALUE) ||
    !within(margin, 0)
  )
    throw new EgretError(CODE);
  return Object.freeze({ x: x === 0 ? 0 : x, y: y === 0 ? 0 : y, width, height, margin: margin === 0 ? 0 : margin });
}

/**
 * Makes a view for culling sequence controllers: a rectangle of the stage in stage units, normally the area the host
 * draws, and a margin that widens it on every side. Undefined makes a view that culls nothing until it is set.
 */
export function createSequenceCullView(view?: Rectangle2D, margin: number = 0): SequenceCullView {
  const state: CullState = { current: admit(view, margin) };
  const check = (receiver: unknown): void => {
    if (receiver !== handle) throw new EgretError(CODE);
  };
  const handle = Object.freeze({
    get view(): Rectangle2D | undefined {
      check(this);
      const current = state.current;
      return current === undefined
        ? undefined
        : Object.freeze({ x: current.x, y: current.y, width: current.width, height: current.height });
    },
    get margin(): number {
      check(this);
      return state.current?.margin ?? 0;
    },
    set(next?: Rectangle2D, nextMargin: number = 0): void {
      check(this);
      state.current = admit(next, nextMargin);
    }
  }) as SequenceCullView;
  states.set(handle, state);
  return handle;
}

/** The state of a genuine view, for a controller's options; anything else is refused. */
export function requireCullView(value: unknown): CullState {
  const state = value !== null && typeof value === 'object' ? states.get(value) : undefined;
  if (state === undefined) throw new EgretError(CODE);
  return state;
}

/**
 * Whether `target` cannot be seen: it or a container above it has `visible` false, it is not on a Stage, or its
 * bounds, carried to the stage through every transform above it, miss the view widened by its margin. A camera that
 * places a world container is taken into account without being named. A target that cannot be measured counts as seen,
 * so that its next update runs and reports what is wrong with it.
 */
export function outOfView(target: DisplayObject, view: CullRectangle): boolean {
  try {
    let node: DisplayObject = target;
    for (let depth = 0; ; depth++) {
      if (!node.visible) return true;
      const parent = node.parent;
      if (parent === undefined) break;
      if (depth > MAX_DEPTH) return false;
      node = parent;
    }
    if (!(node instanceof Stage)) return true;
    const bounds = boundsOf(target);
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    for (const [x, y] of [
      [bounds.x, bounds.y],
      [bounds.x + bounds.width, bounds.y],
      [bounds.x + bounds.width, bounds.y + bounds.height],
      [bounds.x, bounds.y + bounds.height]
    ] as const) {
      const point = target.localToGlobal(x, y);
      left = Math.min(left, point.x);
      right = Math.max(right, point.x);
      top = Math.min(top, point.y);
      bottom = Math.max(bottom, point.y);
    }
    const m = view.margin;
    return (
      right < view.x - m || left > view.x + view.width + m || bottom < view.y - m || top > view.y + view.height + m
    );
  } catch {
    return false;
  }
}
