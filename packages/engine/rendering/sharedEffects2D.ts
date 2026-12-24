// SPDX-License-Identifier: Apache-2.0
import type { Matrix2D, Rectangle2D, SharedRenderFrame2D } from '@egret/contracts';
import { decodeSRGBByte } from '@egret/contracts';
import type { PreparedFilter2D, SharedShading2D } from './sharedShading2D.js';
/** Top-left coordinates in the backing surface. Siblings reuse a size but may have different origins. */
interface EffectRect2D {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
/** `spread` is the radius in backing pixels of a glow or outline, whose alpha a pass spreads into the group's scratch target, or -1 for neither. */
export interface PreparedEffect2D {
  readonly rect: EffectRect2D;
  readonly parent: EffectRect2D;
  readonly enter: number;
  readonly exit: number;
  readonly depth: number;
  readonly maskPageIndex: number | undefined;
  readonly radius: number;
  readonly spread: number;
  readonly uniform: Float32Array<ArrayBuffer>;
  /**
   * The custom filters that run on the group before its other passes, first to last; absent when none runs. The
   * target of such a group may reach over the edges of the frame, so its `rect` may begin before 0.
   */
  readonly filters?: readonly PreparedFilter2D[];
}
/** The bytes of one group's uniform: 36 vectors of four floats. */
export const EFFECT_UNIFORM_BYTES = 576;
export interface PreparedEffects2D {
  readonly groups: readonly PreparedEffect2D[];
  readonly depth: number;
  readonly levels: readonly { readonly width: number; readonly height: number }[];
  readonly targetCount: number;
  readonly uniformBytes: number;
}
function fail(detail?: string): never {
  throw new RangeError(
    'Shared effect limits or geometry are unsupported' + (detail === undefined ? '' : ': ' + detail)
  );
}
function inverse(m: Matrix2D, rect: Rectangle2D, ratio: number): number[] {
  const det = m.a * m.d - m.b * m.c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) fail();
  const a = m.d / det,
    b = -m.b / det,
    c = -m.c / det,
    d = m.a / det;
  const values = [
    a / ratio,
    b / ratio,
    c / ratio,
    d / ratio,
    -a * m.tx - c * m.ty,
    -b * m.tx - d * m.ty,
    rect.x,
    rect.y,
    rect.width,
    rect.height,
    0,
    0
  ].map(Math.fround);
  if (values.some(v => !Number.isFinite(v)) || values[8]! <= 0 || values[9]! <= 0) fail();
  return values;
}
/** All admission precedes target/buffer allocation. Clips execute at group composition. */
export function prepareEffects2D(frame: SharedRenderFrame2D, ratio: number, enabled: boolean): PreparedEffects2D {
  const surface = { x: 0, y: 0, width: Math.ceil(frame.width * ratio), height: Math.ceil(frame.height * ratio) };
  const groups: PreparedEffect2D[] = [],
    stack: { id: number; index: number }[] = [];
  let depth = 0;
  // A frame that mixes stored codes holds a glow's colour as its codes; one that mixes light, as linear light.
  const channel = frame.colorRecipe === 'egret.srgb-pma/1' ? (code: number) => (code & 255) / 255 : decodeSRGBByte;
  for (const command of frame.commands) {
    if (command.kind !== 'barrier') {
      if (stack.length && frame.materials[command.materialIndex]?.blend === 'add-preserve') fail();
      continue;
    }
    if (command.reason === 'effect-enter') {
      if (!enabled) fail('effects are off: make the Host with `effects: true`');
      if (!command.effect) fail();
      if (groups.length >= 32) fail('more than 32 effect groups in one frame');
      if (stack.length >= 4) fail('effect groups nested more than 4 deep');
      const e = command.effect,
        radius = Math.min(16, Math.ceil(e.blurRadius * ratio));
      if (!Number.isInteger(radius) || radius < 0 || radius > 16 || e.clips.length > 8) fail();
      const uniform = new Float32Array(EFFECT_UNIFORM_BYTES / 4);
      uniform[0] = radius;
      uniform[2] = e.clips.length;
      let spread = 0;
      // Vector 28: whether there is a colour matrix, the kind of spread, its radius and its strength; 29: its colour as the
      // target holds it (linear light, or the code in an sRGB blend space) and its alpha; 30: its offset in backing pixels, inner and knockout; 31-35: the matrix, by rows, and its offsets.
      if (e.colorMatrix !== undefined) {
        if (e.colorMatrix.length !== 20 || e.colorMatrix.some(v => !Number.isFinite(v))) fail();
        uniform[112] = 1;
        for (let row = 0; row < 4; row++) {
          for (let k = 0; k < 4; k++) uniform[124 + row * 4 + k] = e.colorMatrix[row * 5 + k]!;
          uniform[140 + row] = e.colorMatrix[row * 5 + 4]! / 255;
        }
      }
      if (e.glow !== undefined) {
        const g = e.glow;
        spread =
          g.kind === 'outline'
            ? Math.min(16, Math.max(1, Math.round(g.spread * ratio)))
            : Math.min(16, Math.ceil(g.spread * ratio));
        if (!Number.isInteger(spread) || spread < 0 || !Number.isInteger(g.color) || g.color < 0 || g.color > 0xffffff)
          fail();
        uniform[113] = g.kind === 'outline' ? 2 : 1;
        uniform[114] = spread;
        uniform[115] = g.strength;
        uniform[116] = channel(g.color >> 16);
        uniform[117] = channel(g.color >> 8);
        uniform[118] = channel(g.color);
        uniform[119] = g.alpha;
        uniform[120] = Math.round(g.offsetX * ratio);
        uniform[121] = Math.round(g.offsetY * ratio);
        uniform[122] = g.inner ? 1 : 0;
        uniform[123] = g.knockout ? 1 : 0;
      }
      if (e.maskPageIndex !== undefined) {
        if (!Number.isInteger(e.maskPageIndex) || !frame.pages[e.maskPageIndex] || !e.maskRect) fail();
        uniform[3] = 1;
        uniform.set(inverse(e.matrix, e.maskRect, ratio), 4);
      }
      for (let i = 0; i < e.clips.length; i++) {
        const clip = e.clips[i]!;
        uniform.set(inverse(clip.matrix, clip.rect, ratio), 16 + i * 12);
      }
      const index = groups.length;
      groups.push({
        rect: surface,
        parent: surface,
        enter: command.ordinal,
        exit: -1,
        depth: stack.length + 1,
        maskPageIndex: e.maskPageIndex,
        radius,
        spread: e.glow === undefined ? -1 : spread,
        uniform
      });
      stack.push({ id: command.boundaryId, index });
      depth = Math.max(depth, stack.length);
    } else if (command.reason === 'effect-exit') {
      const top = stack.pop();
      if (!top || top.id !== command.boundaryId) fail();
      groups[top.index] = { ...groups[top.index]!, exit: command.ordinal };
    } else if (command.effect !== undefined) fail();
  }
  if (stack.length) fail();
  return {
    groups,
    depth,
    levels: Array.from({ length: depth }, () => surface),
    targetCount: 2 * depth,
    uniformBytes: groups.length * EFFECT_UNIFORM_BYTES
  };
}

// Accept only the facts needed for coverage. The draw preparer owns all other payload and storage details.
type EffectEntry2D =
  | { readonly kind: 'barrier'; readonly ordinal: number }
  | {
      readonly kind: 'draw';
      readonly command?: { readonly ordinal: number };
      readonly pageIndex: number | undefined;
      readonly polygons: readonly (readonly { readonly x: number; readonly y: number }[])[];
    };

interface Extent {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
function include(bounds: Extent, x: number, y: number): void {
  bounds.left = Math.min(bounds.left, x);
  bounds.top = Math.min(bounds.top, y);
  bounds.right = Math.max(bounds.right, x);
  bounds.bottom = Math.max(bounds.bottom, y);
}

/**
 * Keep all source taps, including the unshifted source for a glow. Clips and masks run only at composition. `surface`
 * is what the group is cut to: the frame, or more around it inside a group whose filters read further.
 */
function footprint(group: PreparedEffect2D, b: Extent, surface: EffectRect2D): EffectRect2D {
  const { uniform, radius, spread } = group;
  // A matrix may add alpha to transparent pixels, even on an otherwise empty surface.
  if (uniform[143]! > 0) return surface;
  if (b.left === Infinity) return { x: 0, y: 0, width: 1, height: 1 };
  const dx = uniform[120]!,
    dy = uniform[121]!;
  // Allow a rasterization guard pixel for projected edges, then expand the blur before the offset spread.
  const pad = radius + 1;
  const x = Math.max(surface.x, Math.floor(b.left) - pad + Math.min(0, dx - spread));
  const y = Math.max(surface.y, Math.floor(b.top) - pad + Math.min(0, dy - spread));
  const right = Math.min(surface.x + surface.width, Math.ceil(b.right) + pad + Math.max(0, dx + spread));
  const bottom = Math.min(surface.y + surface.height, Math.ceil(b.bottom) + pad + Math.max(0, dy + spread));
  if (![x, y, right, bottom].every(Number.isSafeInteger) || x >= right || y >= bottom) return surface;
  return { x, y, width: right - x, height: bottom - y };
}

/** The part of an extent inside a limit, or undefined for none. */
function cutTo(b: Extent, limit: EffectRect2D): Extent | undefined {
  const left = Math.max(b.left, limit.x),
    top = Math.max(b.top, limit.y),
    right = Math.min(b.right, limit.x + limit.width),
    bottom = Math.min(b.bottom, limit.y + limit.height);
  return left < right && top < bottom ? { left, top, right, bottom } : undefined;
}
/** Targets of the effects of one frame, with its picture, past which sizes are not rounded up: a frame may take twice. */
const ROUNDED_TARGET_BYTES = 33554432;
const TARGET_STEP = 64;
/**
 * The sizes of the targets a Host drew its last frame's effects in. A filter that grows by a pixel a frame would ask for
 * a new pair of textures in each: a pair is kept while the effects fit in it and fill half of it, and one that has to
 * grow does so by steps. What is drawn is the same in a target of any size. The first frame has exact sizes.
 */
export class EffectTargetSizes2D {
  private last: readonly { readonly width: number; readonly height: number }[] = [];

  public fit(
    exact: readonly { readonly width: number; readonly height: number }[],
    width: number,
    height: number
  ): readonly { width: number; height: number }[] {
    const levels: { width: number; height: number }[] = [];
    let bytes = 4 * width * height;
    for (const [depth, size] of exact.entries()) {
      const last = this.last[depth],
        // A group lies in the target of the one around it.
        most = levels[depth - 1] ?? { width, height };
      const kept =
        last !== undefined &&
        last.width >= size.width &&
        last.height >= size.height &&
        last.width * last.height <= 2 * size.width * size.height + TARGET_STEP * TARGET_STEP;
      const side = (wanted: number, before: number, limit: number): number =>
        // The picture of a filter may be larger than the target around it.
        Math.max(wanted, Math.min(limit, kept ? before : Math.ceil(wanted / TARGET_STEP) * TARGET_STEP));
      const chosen =
        last === undefined || (last.width === size.width && last.height === size.height)
          ? { ...size }
          : { width: side(size.width, last.width, most.width), height: side(size.height, last.height, most.height) };
      bytes += 8 * chosen.width * chosen.height;
      levels.push(chosen);
    }
    this.last = bytes > ROUNDED_TARGET_BYTES ? exact.map(size => ({ ...size })) : levels;
    return this.last;
  }
}
/**
 * Plan only from validated, clipped backing geometry. No retained vertex or draw block is changed.
 * Grow bounds outwards from children, then place the shared pair at each depth inside its actual parent.
 * A wide sibling can change the size of a pair without moving another group's content on screen.
 */
export function fitEffectTargets2D(
  effects: PreparedEffects2D,
  entries: readonly EffectEntry2D[],
  width: number,
  height: number,
  sizes?: Pick<EffectTargetSizes2D, 'fit'>,
  shading?: SharedShading2D
): PreparedEffects2D {
  if (!effects.depth) return effects;
  const surface = { x: 0, y: 0, width, height };
  const exact = Array.from({ length: effects.depth }, () => ({ width: 1, height: 1 }));
  const bounds = effects.groups.map(() => ({ left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }));
  const regions: EffectRect2D[] = [];
  const filters: (readonly PreparedFilter2D[] | undefined)[] = [];
  const stack: number[] = [];
  let next = 0;
  for (const entry of entries) {
    const index = stack[stack.length - 1];
    if (entry.kind === 'draw') {
      if (index !== undefined) {
        const reach = entry.command === undefined ? 0 : (shading?.reachOf(entry.command.ordinal) ?? 0);
        for (const polygon of entry.polygons)
          for (const point of polygon) {
            include(bounds[index]!, point.x, point.y);
            if (reach !== 0) {
              include(bounds[index]!, point.x - reach, point.y - reach);
              include(bounds[index]!, point.x + reach, point.y + reach);
            }
            // Preserve sample ties on scaled textures when changing a target's coordinate system.
            if (entry.pageIndex !== undefined && (!Number.isInteger(point.x) || !Number.isInteger(point.y)))
              include(bounds[index]!, 0, 0);
          }
      }
    } else if (effects.groups[next]?.enter === entry.ordinal) {
      stack.push(next++);
    } else if (index !== undefined && effects.groups[index]!.exit === entry.ordinal) {
      stack.pop();
      const group = effects.groups[index]!;
      const margin = shading?.marginOf(group.enter) ?? 0,
        limit =
          margin === 0 ? surface : { x: -margin, y: -margin, width: width + 2 * margin, height: height + 2 * margin };
      const filtered = shading?.groupOf(group.enter);
      if (filtered !== undefined) {
        // The filters give the whole picture, not only what was drawn of it.
        const cut = cutTo(filtered.extent, limit);
        if (cut !== undefined) {
          bounds[index] = cut;
          filters[index] = filtered.filters;
        }
      }
      const rect = footprint(group, bounds[index]!, limit);
      regions[index] = rect;
      const level = exact[group.depth - 1]!;
      level.width = Math.max(level.width, rect.width);
      level.height = Math.max(level.height, rect.height);
      const parent = stack[stack.length - 1];
      // An empty group still needs a valid pass target. Its 1x1 placeholder covers no pixels.
      if (parent !== undefined && (bounds[index]!.left !== Infinity || group.uniform[143]! > 0)) {
        include(bounds[parent]!, rect.x, rect.y);
        include(bounds[parent]!, rect.x + rect.width, rect.y + rect.height);
      }
    }
  }
  const levels = sizes?.fit(exact, width, height) ?? exact;
  const ancestors = [surface];
  const groups = effects.groups.map((group, index) => {
    const parent = ancestors[group.depth - 1]!;
    const size = levels[group.depth - 1]!;
    const region = bounds[index]!.left === Infinity && group.uniform[143]! <= 0 ? parent : regions[index]!;
    const rect = {
      // A filtered picture may reach over its parent, which then does not hold it back.
      x: Math.min(region.x, Math.max(parent.x + parent.width, region.x + region.width) - size.width),
      y: Math.min(region.y, Math.max(parent.y + parent.height, region.y + region.height) - size.height),
      ...size
    };
    ancestors[group.depth] = rect;
    // Free lanes in the header and the padding after the mask/first clip extents.
    // Draws use local pixels. Compositing needs both the parent position and the global mask position.
    const uniform = group.uniform;
    uniform[1] = parent.height;
    uniform[14] = rect.x;
    uniform[15] = rect.y;
    uniform[26] = rect.x - parent.x;
    uniform[27] = rect.y - parent.y;
    const run = filters[index];
    return run === undefined ? { ...group, rect, parent } : { ...group, rect, parent, filters: run };
  });
  return { ...effects, groups, levels };
}
