// SPDX-License-Identifier: Apache-2.0
// One optional display borrows existing page leases and the instance's explicit time.
import { SkeletonRendererCore } from '@esotericsoftware/spine-core';
import type { Skeleton } from '@esotericsoftware/spine-core';
import { DisplayObject, DisplayObjectContainer, Mesh2D, Scope, Stage, EgretError } from '@egret/engine';
import type { Point2D, Rectangle2D, SharedGeometry2D, SharedMaterial2D } from '@egret/engine';
import type { SpineInstance } from './instanceTypes.js';
import type { SpineBoneFollowOptions, SpineDisplay, SpineDisplayOptions, SpineDisplayStatus } from './displayTypes.js';
import { requireSpineRender } from './renderAuthority.js';
import { registerResetDisplay } from './resetAuthority.js';
import type { SpineDrawCandidate, SpineDrawSink } from './renderAuthority.js';
import { copySpineDraws, drawFault, SpineDrawScratch } from './drawGeometry.js';
import type { SpineDrawRow } from './drawGeometry.js';
const bindCall = Function.prototype.bind.bind(Function.prototype.call),
  addChild = bindCall(DisplayObjectContainer.prototype.addChild) as (
    parent: DisplayObjectContainer,
    child: DisplayObject
  ) => DisplayObject,
  addChildAt = bindCall(DisplayObjectContainer.prototype.addChildAt) as (
    parent: DisplayObjectContainer,
    child: DisplayObject,
    index: number
  ) => DisplayObject,
  removeChild = bindCall(DisplayObjectContainer.prototype.removeChild) as (
    parent: DisplayObjectContainer,
    child: DisplayObject
  ) => DisplayObject;
const numChildren = bindCall(
    Object.getOwnPropertyDescriptor(DisplayObjectContainer.prototype, 'numChildren')!.get!
  ) as (parent: DisplayObjectContainer) => number,
  getChildAt = bindCall(DisplayObjectContainer.prototype.getChildAt) as (
    parent: DisplayObjectContainer,
    index: number
  ) => DisplayObject;
const disposeContainer = bindCall(DisplayObjectContainer.prototype.dispose) as (
    container: DisplayObjectContainer
  ) => void,
  useInScope = bindCall(Scope.prototype.use) as <T extends { dispose(): void }>(scope: Scope, resource: T) => T;
// The genuine display operations, read once: a caller's subclass or own property cannot stand in for them.
function getter<T>(name: string): (node: DisplayObject) => T {
  return bindCall(Object.getOwnPropertyDescriptor(DisplayObject.prototype, name)!.get!) as (node: DisplayObject) => T;
}
function setter(name: string): (node: DisplayObject, value: number) => void {
  return bindCall(Object.getOwnPropertyDescriptor(DisplayObject.prototype, name)!.set!) as (
    node: DisplayObject,
    value: number
  ) => void;
}
const parentOf = getter<DisplayObjectContainer | undefined>('parent'),
  visibleOf = getter<boolean>('visible'),
  disposedOf = getter<boolean>('isDisposed'),
  localToGlobal = bindCall(DisplayObject.prototype.localToGlobal) as (
    node: DisplayObject,
    x: number,
    y: number
  ) => Point2D;
const place = {
  x: setter('x'),
  y: setter('y'),
  rotation: setter('rotation'),
  scaleX: setter('scaleX'),
  scaleY: setter('scaleY'),
  skewX: setter('skewX'),
  skewY: setter('skewY')
};
const DEGREES = 180 / Math.PI,
  MAX_FOLLOWERS = 32,
  // Beyond the engine's ±1e6 transform range with room for a skeleton's own extent.
  MAX_CULL_COORDINATE = 1e9;
type Binding = ReturnType<typeof Mesh2D.createBinding<SharedGeometry2D>>;
interface Follower {
  readonly node: DisplayObjectContainer;
  readonly bone: number;
  readonly rotation: boolean;
  readonly scale: boolean;
}
/** A follower's transform: x, y, rotation, scaleX, scaleY and skewX; skewY stays zero. */
type Placement = readonly [number, number, number, number, number, number];
/**
 * Where a follower stands. Spine's world matrix [a b; c d] maps a bone's axes with y pointing up; the drawing flips y
 * once, so in display terms the bone's x axis is (a, -c) and its y axis is (-b, d), placed at (worldX, -worldY).
 */
function placement(skeleton: Skeleton, follower: Follower): Placement {
  const pose = skeleton.bones[follower.bone]!.appliedPose;
  const ax = pose.a,
    ay = -pose.c,
    bx = -pose.b,
    by = pose.d;
  const x = pose.worldX,
    y = -pose.worldY;
  if (![ax, ay, bx, by, x, y].every(Number.isFinite)) throw drawFault('FOLLOWER_INVALID');
  if (!follower.rotation)
    return follower.scale ? [x, y, 0, Math.hypot(ax, ay), Math.hypot(bx, by), 0] : [x, y, 0, 1, 1, 0];
  // A mirrored bone keeps its x axis and turns its y axis over.
  const mirror = ax * by - ay * bx < 0 ? -1 : 1,
    turn = Math.atan2(ay, ax);
  if (!follower.scale) return [x, y, turn * DEGREES, 1, mirror, 0];
  let lean = Math.atan2(-bx * mirror, by * mirror) - turn;
  lean -= 2 * Math.PI * Math.round(lean / (2 * Math.PI));
  // Rounding alone is not a shear.
  if (Math.abs(lean) < 1e-12) lean = 0;
  return [x, y, turn * DEGREES, Math.hypot(ax, ay), mirror * Math.hypot(bx, by), lean * DEGREES];
}
function cullFault(): EgretError {
  return drawFault('CULL_VIEW_INVALID');
}
/** Own data fields only: no getter or proxy trap of the caller's runs. */
function ownData(value: unknown, keys: readonly string[], fault: () => EgretError): Record<string, unknown> {
  if (!value || typeof value !== 'object') throw fault();
  const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !keys.includes(key)) throw fault();
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw fault();
    result[key] = descriptor.value;
  }
  return result;
}
/** Bind one authenticated semantic player to the ordinary ordered shared render path. */
export function createSpineDisplay(instance: SpineInstance, scope: Scope, options: SpineDisplayOptions): SpineDisplay {
  const port = requireSpineRender(instance);
  port.asset.authenticate(scope, false);
  const limits = { commands: 256, vertices: 65536, indices: 196608 };
  {
    if (!options || typeof options !== 'object') throw drawFault('OPTIONS_INVALID');
    const profile = Object.getOwnPropertyDescriptor(options, 'colorProfile');
    if (!profile || !Object.hasOwn(profile, 'value') || profile.value !== 'egret-shared-linear/1')
      throw drawFault('COLOR_PROFILE_REQUIRED');
    if (!options || typeof options !== 'object') throw drawFault('OPTIONS_INVALID');
    for (const key of Reflect.ownKeys(options)) {
      if (key === 'colorProfile') continue;
      const name =
        key === 'maxCommands'
          ? 'commands'
          : key === 'maxVertices'
            ? 'vertices'
            : key === 'maxIndices'
              ? 'indices'
              : undefined;
      const descriptor = Object.getOwnPropertyDescriptor(options, key);
      if (
        !name ||
        !descriptor ||
        !Object.hasOwn(descriptor, 'value') ||
        !Number.isSafeInteger(descriptor.value) ||
        descriptor.value < 1 ||
        descriptor.value > limits[name]
      )
        throw drawFault('OPTIONS_INVALID');
      limits[name] = descriptor.value as number;
    }
  }
  port.asset.authenticate(scope, false);
  let disposed = false,
    revision = 0,
    detach: (() => void) | undefined,
    renderer: SkeletonRendererCore | undefined = new SkeletonRendererCore();
  let current: DisplayObjectContainer | undefined,
    meshes: DisplayObject[] = [],
    bindings: Binding[] = [],
    rows: SpineDrawRow[] = [];
  // The skeleton of the drawing last committed, so that a new follower is placed at once.
  let posed: Skeleton | undefined;
  let followers: Follower[] = [];
  // The extent of the drawing last committed, in the coordinates of its container; undefined when it draws nothing.
  let drawn: readonly [number, number, number, number] | undefined;
  let cull: Readonly<{ x: number; y: number; width: number; height: number; margin: number }> | undefined,
    culled = false;
  const materials = new Map<string, SharedMaterial2D>();
  const scratch = new SpineDrawScratch();
  type Retired = { container: DisplayObjectContainer | undefined; bindings: Binding[]; finish?: (() => void)[] };
  const retired = new Set<Retired>();
  function markRetired(row: Retired): void {
    row.finish ??= row.bindings.map(binding => binding.beginDispose());
  }
  function release(row: Retired): void {
    markRetired(row);
    const errors: unknown[] = [];
    for (const finish of row.finish!)
      try {
        finish();
      } catch (cause) {
        errors.push(cause);
      }
    try {
      if (row.container) disposeContainer(row.container);
    } catch (cause) {
      errors.push(cause);
    } finally {
      retired.delete(row);
    }
    if (errors.length)
      throw new EgretError('SPINE_DISPLAY_CLEANUP_FAILED', { cause: errors[0], cleanupErrors: errors.slice(1) });
  }
  let status: SpineDisplayStatus = Object.freeze({
    colorProfile: 'egret-shared-linear/1',
    isDisposed: false,
    revision,
    commands: 0,
    vertices: 0,
    indices: 0,
    culled: false,
    followers: 0
  });
  // The public node permits placement, but terminal disposal must also revoke the private participant.
  class Root extends DisplayObjectContainer {
    override dispose(): void {
      dispose();
    }
  }
  const root = new Root();
  Object.freeze(root);
  function assertOpen(): void {
    if (disposed) throw drawFault('DISPOSED');
    port.asset.assertOpen();
  }
  /** A follower the caller disposed has left the root; the rest stay, in the order they were made. */
  function prune(): void {
    if (followers.some(follower => disposedOf(follower.node)))
      followers = followers.filter(follower => !disposedOf(follower.node));
  }
  function intact(): void {
    assertOpen();
    prune();
    const first = current ? 1 : 0;
    if (
      numChildren(root) !== first + followers.length ||
      (current && (current.isDisposed || getChildAt(root, 0) !== current || numChildren(current) !== meshes.length))
    )
      throw drawFault('TOPOLOGY_CHANGED');
    for (let i = 0; i < meshes.length; i++)
      if (meshes[i]!.isDisposed || getChildAt(current!, i) !== meshes[i]) throw drawFault('TOPOLOGY_CHANGED');
    for (let i = 0; i < followers.length; i++)
      if (getChildAt(root, first + i) !== followers[i]!.node) throw drawFault('TOPOLOGY_CHANGED');
  }
  function locate(follower: Follower, at: Placement): void {
    const node = follower.node;
    place.x(node, at[0]);
    place.y(node, at[1]);
    place.rotation(node, at[2]);
    place.scaleX(node, at[3]);
    place.scaleY(node, at[4]);
    place.skewX(node, at[5]);
  }
  function publishStatus(): void {
    status = Object.freeze({ ...status, culled, followers: followers.length });
  }
  /**
   * Whether the drawing cannot be seen: the node or a container above it is hidden, it is not on a stage, or the
   * extent last drawn, placed on the stage, misses the view. With nothing drawn there is nothing to judge by.
   */
  function outOfView(): boolean {
    if (!cull || disposed || !drawn || !current) return false;
    try {
      let node: DisplayObject = root;
      for (let depth = 0; ; depth++) {
        if (!visibleOf(node)) return true;
        const parent = parentOf(node);
        if (!parent) break;
        // The engine bounds its trees; this only keeps the walk finite.
        if (depth > 65536) return false;
        node = parent;
      }
      if (!(node instanceof Stage)) return true;
      const [x0, y0, x1, y1] = drawn;
      let left = Infinity,
        top = Infinity,
        right = -Infinity,
        bottom = -Infinity;
      for (const [x, y] of [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1]
      ] as const) {
        const point = localToGlobal(current, x, y);
        left = Math.min(left, point.x);
        right = Math.max(right, point.x);
        top = Math.min(top, point.y);
        bottom = Math.max(bottom, point.y);
      }
      const m = cull.margin;
      return (
        right < cull.x - m || left > cull.x + cull.width + m || bottom < cull.y - m || top > cull.y + cull.height + m
      );
    } catch {
      // A node that cannot be measured is drawn as usual, where any fault in it is reported.
      return false;
    }
  }
  function dispose(): void {
    if (disposed) return;
    disposed = true;
    const unregister = detach;
    detach = undefined;
    unregister?.();
    renderer = undefined;
    posed = undefined;
    followers = [];
    drawn = undefined;
    cull = undefined;
    materials.clear();
    scratch.clear();
    const failures: unknown[] = [],
      active = { container: current, bindings };
    current = undefined;
    meshes = [];
    bindings = [];
    rows = [];
    status = Object.freeze({ ...status, isDisposed: true, culled: false, followers: 0 });
    const owned = [active, ...retired];
    for (const row of owned) markRetired(row);
    for (const row of owned)
      try {
        release(row);
      } catch (cause) {
        failures.push(cause);
      }
    try {
      disposeContainer(root);
    } catch (cause) {
      failures.push(cause);
    }
    if (failures.length)
      throw new EgretError('SPINE_DISPLAY_CLEANUP_FAILED', { cause: failures[0], cleanupErrors: failures.slice(1) });
  }
  const sink: SpineDrawSink = {
    dispose,
    culled() {
      culled = outOfView();
      if (culled !== status.culled) publishStatus();
      return culled;
    },
    prepare(skeleton): SpineDrawCandidate {
      intact();
      const next = copySpineDraws(
        renderer!.render(skeleton, false, undefined, 2),
        port.asset,
        limits,
        materials,
        scratch,
        rows
      );
      const placements = followers.map(follower => placement(skeleton, follower));
      const reuse =
        next.length === rows.length &&
        next.every((row, i) => row.lease === rows[i]!.lease && row.material === rows[i]!.material);
      const prepared = reuse ? next.map((row, i) => bindings[i]!.prepare(row.lease, row.geometry)) : [];
      let staged: DisplayObjectContainer | undefined,
        newMeshes: DisplayObject[] = [],
        newBindings: Binding[] = [];
      if (!reuse) {
        staged = new DisplayObjectContainer();
        try {
          for (const row of next) {
            const binding = Mesh2D.createBinding(row.lease, row.geometry);
            newBindings.push(binding);
            const mesh = binding.node;
            mesh.sharedMaterial = row.material;
            addChild(staged, mesh);
            newMeshes.push(mesh);
          }
          Object.freeze(staged);
        } catch (cause) {
          for (const binding of newBindings) binding.dispose();
          disposeContainer(staged);
          throw cause;
        }
      }
      let settled = false,
        old: Retired | undefined;
      return {
        abort() {
          if (settled) return;
          settled = true;
          for (const item of prepared) item.abort();
          for (const binding of newBindings) binding.dispose();
          if (staged) disposeContainer(staged);
        },
        commit() {
          if (settled) throw drawFault('CANDIDATE_RETIRED');
          intact();
          // All owned geometry and topology are validated before callback-free content publication.
          if (reuse) {
            for (const item of prepared) item.commit();
          } else {
            const previous = current,
              previousBindings = bindings;
            // The skeleton is drawn first, under every follower.
            addChildAt(root, staged!, 0);
            if (previous) removeChild(root, previous);
            current = staged;
            meshes = newMeshes;
            bindings = newBindings;
            if (previous) {
              old = { container: previous, bindings: previousBindings };
              retired.add(old);
            }
          }
          rows = next;
          posed = skeleton;
          // Followers were checked by `intact` against the same list the placements were made for.
          for (let i = 0; i < followers.length; i++) locate(followers[i]!, placements[i]!);
          let extent: [number, number, number, number] | undefined;
          for (const row of next) {
            const [x0, y0, x1, y1] = row.bounds;
            if (!extent) extent = [x0, y0, x1, y1];
            else {
              if (x0 < extent[0]) extent[0] = x0;
              if (y0 < extent[1]) extent[1] = y0;
              if (x1 > extent[2]) extent[2] = x1;
              if (y1 > extent[3]) extent[3] = y1;
            }
          }
          drawn = extent;
          settled = true;
          revision++;
          status = Object.freeze({
            colorProfile: 'egret-shared-linear/1',
            isDisposed: false,
            revision,
            commands: next.length,
            vertices: next.reduce((n, row) => n + row.geometry.vertexCount, 0),
            indices: next.reduce((n, row) => n + row.geometry.indexCount, 0),
            culled,
            followers: followers.length
          });
        },
        retire() {
          if (old) {
            const row = old;
            old = undefined;
            release(row);
          }
        }
      };
    }
  };
  const display: SpineDisplay = Object.freeze({
    node: root,
    dispose,
    getStatus() {
      if (disposed) return Object.freeze({ ...status, isDisposed: true });
      prune();
      if (followers.length !== status.followers) publishStatus();
      return status;
    },
    followBone(bone: string, options?: SpineBoneFollowOptions): DisplayObjectContainer {
      assertOpen();
      const data = port.asset.getSetup().data;
      const index = typeof bone === 'string' && bone.length > 0 ? data.bones.findIndex(row => row.name === bone) : -1;
      if (index < 0) throw drawFault('BONE_INVALID');
      const row =
        options === undefined ? {} : ownData(options, ['rotation', 'scale'], () => drawFault('OPTIONS_INVALID'));
      const rotation = row.rotation ?? true,
        scale = row.scale ?? true;
      if (typeof rotation !== 'boolean' || typeof scale !== 'boolean') throw drawFault('OPTIONS_INVALID');
      assertOpen();
      intact();
      if (followers.length >= MAX_FOLLOWERS) throw drawFault('FOLLOWER_LIMIT');
      const follower: Follower = { node: new DisplayObjectContainer(), bone: index, rotation, scale };
      if (posed) locate(follower, placement(posed, follower));
      addChild(root, follower.node);
      followers.push(follower);
      publishStatus();
      return follower.node;
    },
    setCullView(view: Rectangle2D | undefined, margin = 0): void {
      assertOpen();
      if (view === undefined) {
        cull = undefined;
        culled = false;
        publishStatus();
        return;
      }
      const row = ownData(view, ['x', 'y', 'width', 'height'], cullFault);
      assertOpen();
      const { x, y, width, height } = row;
      const within = (value: unknown, least: number): value is number =>
        typeof value === 'number' && Number.isFinite(value) && value >= least && value <= MAX_CULL_COORDINATE;
      if (
        !within(x, -MAX_CULL_COORDINATE) ||
        !within(y, -MAX_CULL_COORDINATE) ||
        !within(width, Number.MIN_VALUE) ||
        !within(height, Number.MIN_VALUE) ||
        !within(margin, 0)
      )
        throw cullFault();
      cull = Object.freeze({ x, y, width, height, margin });
    }
  });
  try {
    useInScope(scope, root);
    detach = port.attach(scope, sink);
    useInScope(scope, display);
    assertOpen();
  } catch (cause) {
    dispose();
    throw cause;
  }
  registerResetDisplay(display, instance);
  return display;
}
