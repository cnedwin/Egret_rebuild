// SPDX-License-Identifier: Apache-2.0
import { createTexturedGeometry2D, decodeSRGBByte } from '@egret/contracts';
import { DisplayObjectContainer, EgretError, Mesh2D, Sprite } from '@egret/runtime';
import type { DisplayObject } from '@egret/runtime';
import type { Trail2D, Trail2DOptions, Trail2DPoint, Trail2DSnapshot } from './trail2DTypes.js';

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const invalid = (): EgretError => new EgretError('PARTICLE_OPTIONS_INVALID');
/** A number of the options, its default when left out, within [least, most]. */
function amount(value: unknown, otherwise: number, least: number, most = Infinity): number {
  if (value === undefined) return otherwise;
  if (!finite(value) || value < least || value > most) throw invalid();
  return value;
}
function colour(value: unknown, otherwise: number): number {
  if (value === undefined) return otherwise;
  if (!Number.isSafeInteger(value) || (value as number) < 0 || (value as number) > 0xffffff) throw invalid();
  return value as number;
}
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const byte = (rgb: number, shift: number): number => (rgb >> shift) & 255;

/** A ribbon that follows a moving point, its width, alpha and tint running from its head to its tail. */
export function createTrail2D(options: Trail2DOptions = {}): Trail2D {
  if (!record(options)) throw invalid();
  const o = options as Trail2DOptions;
  const lifetime = amount(o.lifetime, 0.5, Number.MIN_VALUE),
    startWidth = amount(o.startWidth, 16, 0),
    endWidth = amount(o.endWidth, 0, 0),
    startAlpha = amount(o.startAlpha, 1, 0, 1),
    endAlpha = amount(o.endAlpha, 0, 0, 1),
    startColor = colour(o.startColor, 0xffffff),
    endColor = colour(o.endColor, 0xffffff),
    minDistance = amount(o.minDistance, 4, 0),
    maxPoints = o.maxPoints ?? 256,
    emitting0 = o.emitting ?? true,
    lease = o.texture,
    target: DisplayObject | undefined = o.target;
  if (
    !Number.isSafeInteger(maxPoints) ||
    maxPoints < 2 ||
    maxPoints > 4096 ||
    typeof emitting0 !== 'boolean' ||
    (lease !== undefined && (lease === null || typeof lease !== 'object')) ||
    (target !== undefined &&
      (target === null || typeof target !== 'object' || typeof target.localToGlobal !== 'function'))
  )
    throw invalid();

  // The points, oldest first, in a ring of rows: place and age.
  const STRIDE = 3,
    X = 0,
    Y = 1,
    AGE = 2;
  const data = new Float64Array(maxPoints * STRIDE);
  let first = 0,
    count = 0,
    laid = 0,
    time = 0,
    headX = 0,
    headY = 0,
    emitting = emitting0,
    closed = false;
  /** Where the i-th point is kept, 0 the oldest. */
  const row = (i: number): number => ((first + i) % maxPoints) * STRIDE;

  const display = new DisplayObjectContainer();
  if (o.blendMode !== undefined) {
    try {
      display.blendMode = o.blendMode;
    } catch {
      throw invalid();
    }
  }
  let mesh: Mesh2D | undefined, shape: Sprite | undefined;

  const open = (): void => {
    if (closed) throw new EgretError('PARTICLE_CLOSED');
  };
  function place(x: unknown, y: unknown): void {
    if (!finite(x) || !finite(y)) throw invalid();
  }
  /** The head moves; while emitting, a point is laid once the head is far enough from the newest. */
  function moveHead(x: number, y: number): void {
    headX = x;
    headY = y;
    if (!emitting) return;
    if (count > 0) {
      const at = row(count - 1),
        distance = Math.hypot(x - data[at + X]!, y - data[at + Y]!);
      if (distance === 0 || distance < minDistance) return;
    }
    if (count === maxPoints) {
      // The oldest makes way.
      first = (first + 1) % maxPoints;
      count--;
    }
    const at = row(count);
    data[at + X] = x;
    data[at + Y] = y;
    data[at + AGE] = 0;
    count++;
    laid++;
  }
  function follow(): void {
    if (target === undefined || target.isDisposed) return;
    let x: number, y: number;
    try {
      const global = target.localToGlobal(0, 0),
        local = display.globalToLocal(global.x, global.y);
      x = local.x;
      y = local.y;
    } catch {
      // A target or display that cannot be inverted this update is followed again at the next.
      return;
    }
    if (finite(x) && finite(y)) moveHead(x, y);
  }

  /** The points to draw, the head first: the head itself while it lays points and has moved on from the newest. */
  function samples(): { xs: number[]; ys: number[]; ts: number[] } {
    const xs: number[] = [],
      ys: number[] = [],
      ts: number[] = [];
    if (count > 0 && emitting) {
      const at = row(count - 1);
      if (data[at + X] !== headX || data[at + Y] !== headY) {
        xs.push(headX);
        ys.push(headY);
        ts.push(0);
      }
    }
    for (let i = count - 1; i >= 0; i--) {
      const at = row(i);
      xs.push(data[at + X]!);
      ys.push(data[at + Y]!);
      ts.push(Math.min(1, data[at + AGE]! / lifetime));
    }
    return { xs, ys, ts };
  }
  /** Builds the ribbon again from the points kept; with fewer than two it is hidden and keeps what it had. */
  function draw(): void {
    const { xs, ys, ts } = samples(),
      n = xs.length;
    if (n < 2) {
      if (mesh !== undefined) mesh.visible = false;
      if (shape !== undefined) shape.visible = false;
      return;
    }
    // Both edges of the ribbon at each point, across the direction it runs there.
    const left = new Float64Array(n * 2),
      right = new Float64Array(n * 2),
      along = new Float64Array(n);
    let nx = 0,
      ny = 1;
    for (let i = 0; i < n; i++) {
      const before = Math.max(0, i - 1),
        after = Math.min(n - 1, i + 1),
        dx = xs[before]! - xs[after]!,
        dy = ys[before]! - ys[after]!,
        length = Math.hypot(dx, dy);
      // Where two points meet, the edge keeps the direction it had.
      if (length > 0) {
        nx = -dy / length;
        ny = dx / length;
      }
      const half = mix(startWidth, endWidth, ts[i]!) / 2;
      left[i * 2] = xs[i]! + nx * half;
      left[i * 2 + 1] = ys[i]! + ny * half;
      right[i * 2] = xs[i]! - nx * half;
      right[i * 2 + 1] = ys[i]! - ny * half;
      along[i] = i === 0 ? 0 : along[i - 1]! + Math.hypot(xs[i]! - xs[i - 1]!, ys[i]! - ys[i - 1]!);
    }
    const tint = (t: number): number =>
      (Math.round(mix(byte(startColor, 16), byte(endColor, 16), t)) << 16) |
      (Math.round(mix(byte(startColor, 8), byte(endColor, 8), t)) << 8) |
      Math.round(mix(byte(startColor, 0), byte(endColor, 0), t));
    if (lease === undefined) {
      // A plain ribbon: one filled quadrilateral for each stretch between two points, in the tint and alpha of its middle.
      if (shape === undefined) {
        shape = new Sprite();
        display.addChild(shape);
      }
      const graphics = shape.graphics.clear();
      for (let i = 0; i + 1 < n; i++) {
        const t = (ts[i]! + ts[i + 1]!) / 2,
          alpha = mix(startAlpha, endAlpha, t);
        if (alpha <= 0) continue;
        graphics
          .beginFill(tint(t), alpha)
          .moveTo(left[i * 2]!, left[i * 2 + 1]!)
          .lineTo(left[i * 2 + 2]!, left[i * 2 + 3]!)
          .lineTo(right[i * 2 + 2]!, right[i * 2 + 3]!)
          .lineTo(right[i * 2]!, right[i * 2 + 1]!)
          .endFill();
      }
      shape.visible = true;
      return;
    }
    const positions = new Float64Array(n * 4),
      uvs = new Float64Array(n * 4),
      lightColors = new Float64Array(n * 8),
      indices = new Uint32Array((n - 1) * 6);
    const total = along[n - 1]!;
    for (let i = 0; i < n; i++) {
      positions.set([left[i * 2]!, left[i * 2 + 1]!, right[i * 2]!, right[i * 2 + 1]!], i * 4);
      const u = total > 0 ? along[i]! / total : 0;
      uvs.set([u, 0, u, 1], i * 4);
      // The tint as it is seen, in the linear light the renderer multiplies a texture by.
      const rgb = tint(ts[i]!),
        alpha = mix(startAlpha, endAlpha, ts[i]!),
        r = decodeSRGBByte(byte(rgb, 16)),
        g = decodeSRGBByte(byte(rgb, 8)),
        b = decodeSRGBByte(byte(rgb, 0));
      lightColors.set([r, g, b, alpha, r, g, b, alpha], i * 8);
    }
    for (let i = 0; i + 1 < n; i++) {
      const a = i * 2;
      indices.set([a, a + 1, a + 3, a, a + 3, a + 2], i * 6);
    }
    const geometry = createTexturedGeometry2D({ positions, uvs, lightColors, indices });
    if (mesh === undefined) {
      mesh = new Mesh2D(lease, geometry);
      display.addChild(mesh);
    } else {
      mesh.setContent(lease, geometry);
      mesh.visible = true;
    }
  }

  return Object.freeze({
    get state(): 'active' | 'closed' {
      return closed ? 'closed' : 'active';
    },
    display,
    get x(): number {
      return headX;
    },
    get y(): number {
      return headY;
    },
    get emitting(): boolean {
      return emitting;
    },
    moveTo(x: number, y: number): void {
      place(x, y);
      open();
      moveHead(x, y);
    },
    start(): void {
      open();
      emitting = true;
    },
    stop(): void {
      emitting = false;
    },
    clear(): void {
      open();
      first = 0;
      count = 0;
      draw();
    },
    update(seconds: number): void {
      if (!finite(seconds) || seconds < 0) throw invalid();
      open();
      // Age every point; the oldest are first, so those at the end of their life are all at the front.
      for (let i = 0; i < count; i++) data[row(i) + AGE]! += seconds;
      while (count > 0 && data[row(0) + AGE]! >= lifetime) {
        first = (first + 1) % maxPoints;
        count--;
      }
      time += seconds;
      follow();
      draw();
    },
    points(): readonly Trail2DPoint[] {
      const result: Trail2DPoint[] = [];
      for (let i = count - 1; i >= 0; i--) {
        const at = row(i);
        result.push(
          Object.freeze({ x: data[at + X]!, y: data[at + Y]!, age: Math.min(1, data[at + AGE]! / lifetime) })
        );
      }
      return Object.freeze(result);
    },
    snapshot(): Trail2DSnapshot {
      return Object.freeze({ points: count, laid, emitting, time });
    },
    dispose(): void {
      if (closed) return;
      closed = true;
      emitting = false;
      count = 0;
      const failures: unknown[] = [];
      for (const node of [mesh, shape, display])
        try {
          node?.dispose();
        } catch (cause) {
          failures.push(cause);
        }
      mesh = undefined;
      shape = undefined;
      if (failures.length > 0)
        throw new EgretError('PARTICLE_CLEANUP_FAILED', { cause: failures[0], cleanupErrors: failures.slice(1) });
    }
  });
}
