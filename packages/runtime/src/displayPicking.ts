// SPDX-License-Identifier: Apache-2.0
import { copyImageData2DPixels, IMAGE_LIMITS_2D } from '@egret/contracts';
import type { Stage } from './Stage.js';
import { isScope } from './Scope.js';
import { ownerOf } from './ownership.js';
import type { DisplayObject } from './DisplayObject.js';
import type { DisplayObjectContainer } from './DisplayObjectContainer.js';
import type { TextureImage2D } from './Texture.js';
import { textureWrites } from './Texture.js';
import { EgretError } from './EgretError.js';
import { assertLive, childLists, isDisplayNode, isStageRoot, parentOf } from './displayNodeState.js';
import { engineOf } from './engineAffinity.js';
import {
  assertVisualMutable,
  finite,
  invalidDisplayValue,
  recordVisualChange,
  visualOf,
  VISUAL_APPEARANCE,
  VISUAL_STRUCTURE
} from './displayVisualState.js';
import { installOrderReader, installPixelReader, visualIndices } from './displayPickingState.js';
import { hasBitmapState, readBitmapState } from './bitmapDisplayState.js';
import { readBitmapSource } from './bitmapImage.js';
import { readRenderView } from './renderViewState.js';

function checkNode(node: DisplayObject): void {
  if (!isDisplayNode(node)) throw new EgretError('INVALID_DISPLAY_OBJECT');
  assertLive(node);
  engineOf(node)?.assertOpen();
}

function children(parent: DisplayObjectContainer): readonly DisplayObject[] {
  const list = childLists.get(parent);
  if (!list) throw new EgretError('INVALID_DISPLAY_CONTAINER');
  checkNode(parent);
  return list;
}

/** Work performed while sorting has been enabled on this container. Reading the counters does not sort. */
export interface DrawOrderStatus {
  readonly enabled: boolean;
  readonly sorts: number;
  readonly sortedChildren: number;
}

interface Order {
  revision: number;
  indices: Uint32Array;
  depths: Float64Array;
  sorts: number;
  sortedChildren: number;
}

// An index survives a reparent without keeping a reference to the former child.
// Equal depths always compare by the *current* logical index, even after a previous sort.
let orders: WeakMap<DisplayObject, Order> | undefined;
let depths: WeakMap<DisplayObject, number> | undefined;

function sorted(node: DisplayObject, count: number): Uint32Array | undefined {
  const order = orders!.get(node);
  if (!order) return;
  const revision = visualOf(node).structureRevision;
  if (revision === order.revision && count === order.indices.length) return order.indices;
  const list = childLists.get(node as DisplayObjectContainer);
  if (!list || list.length !== count) throw new EgretError('DISPLAY_TREE_INVARIANT');
  const resize = order.indices.length !== count;
  if (resize) {
    const indices = new Uint32Array(count);
    order.depths = new Float64Array(count);
    order.indices = indices;
  }
  const { indices, depths: keys } = order;
  let monotonic = true;
  for (let i = 0; i < count; i++) {
    const z = depths!.get(list[i]!) ?? 0;
    if (i && keys[i - 1]! > z) monotonic = false;
    keys[i] = z;
    indices[i] = i;
  }
  if (!monotonic) {
    indices.sort((a, b) => keys[a]! - keys[b]! || a - b);
    order.sorts++;
    order.sortedChildren += count;
  }
  order.revision = revision;
  return indices;
}

function startOrders(): void {
  if (orders) return;
  orders = new WeakMap();
  depths = new WeakMap();
  installOrderReader({ read: sorted, remove: orders.delete.bind(orders), removeDepth: depths.delete.bind(depths) });
}

/** Enable a stable drawing order for this parent's direct children. Logical indices never change. */
export function setSortableChildren(parent: DisplayObjectContainer, enabled: boolean): void {
  children(parent);
  assertVisualMutable(parent);
  if (typeof enabled !== 'boolean') throw invalidDisplayValue('sortableChildren', enabled);
  if (enabled === (orders?.has(parent) ?? false)) return;
  if (enabled) {
    startOrders();
    orders!.set(parent, {
      revision: -1,
      indices: new Uint32Array(0),
      depths: new Float64Array(0),
      sorts: 0,
      sortedChildren: 0
    });
  } else orders!.delete(parent);
  recordVisualChange(parent, VISUAL_STRUCTURE);
}

/** Set a finite depth. The parent must opt into sorting for this depth to affect drawing and picking. */
export function setZIndex(node: DisplayObject, value: number): void {
  checkNode(node);
  assertVisualMutable(node);
  if (!finite(value)) throw invalidDisplayValue('zIndex', value);
  if ((depths?.get(node) ?? 0) === value) return;
  startOrders();
  if (value === 0) depths!.delete(node);
  else depths!.set(node, value);
  // Stale a prepared view now, even if nobody has read the new order yet.
  recordVisualChange(node, VISUAL_APPEARANCE);
  const parent = parentOf(node);
  if (parent && orders!.has(parent)) recordVisualChange(parent, VISUAL_STRUCTURE);
}

/** The assigned depth. A node with no explicit depth is at zero. */
export function getZIndex(node: DisplayObject): number {
  checkNode(node);
  return depths?.get(node) ?? 0;
}

/** A frozen, back-to-front snapshot. Queries for child indices still use structural order. */
export function getDrawOrder(parent: DisplayObjectContainer): readonly DisplayObject[] {
  const list = children(parent);
  const order = list.length > 1 ? visualIndices(parent, list.length) : undefined;
  const result: DisplayObject[] = [];
  for (let i = 0; i < list.length; i++) result.push(list[order?.[i] ?? i]!);
  return Object.freeze(result);
}

/** Cumulative sorts and entries actually sorted since enabling. An already ordered list needs no sort. */
export function getDrawOrderStatus(parent: DisplayObjectContainer): DrawOrderStatus {
  children(parent);
  const order = orders?.get(parent);
  return Object.freeze({ enabled: !!order, sorts: order?.sorts ?? 0, sortedChildren: order?.sortedChildren ?? 0 });
}

/** One bit per pixel, row-major from the top left, low bit first. Rows are not padded. */
export interface PixelHitMaskInput {
  readonly width: number;
  readonly height: number;
  readonly bits: Uint8Array;
  /** Alpha values at or above this cutoff were marked. Defaults to 1. */
  readonly threshold?: number;
}

declare const maskBrand: unique symbol;
/** An immutable hit map. Many views of one atlas can share the same map. */
export interface PixelHitMask {
  readonly [maskBrand]: true;
  readonly width: number;
  readonly height: number;
  readonly byteLength: number;
  readonly threshold: number;
}

/** Choose a source alpha threshold or a prepared one-bit mask for a display node. */
export interface PixelHitOptions {
  /** Source alpha from 1 to 255, inclusive. Defaults to the map's cutoff or 1. */
  readonly threshold?: number;
  /** A full source page, or a local map starting at (0, 0) for a container. */
  readonly mask?: PixelHitMask;
}

/** One binding. Replacing it retires this controller. Disposing a retired binding leaves the new one alone. */
export interface PixelHitController {
  readonly state: 'ready' | 'unavailable' | 'disposed';
  /** The reason an enabled binding is unavailable, or undefined. */
  readonly reason: 'missing-source' | 'invalid-lease' | 'mask-required' | 'stale-mask' | 'mask-size' | undefined;
  dispose(): void;
}

/** Live bindings on nodes already owned by a scope when enabled, including detached nodes. */
export interface PixelHitStats {
  /** Managed bindings, including those temporarily unavailable. */
  readonly active: number;
  /** Bytes of distinct one-bit maps held by these bindings in this engine. */
  readonly bytes: number;
  /** Observed transitions from ready to unavailable since engine creation. */
  readonly invalidations: number;
}

interface MapUse {
  users: number;
  readonly bytes: number;
}
interface Counters {
  active: number;
  bytes: number;
  invalidations: number;
  readonly maps: WeakMap<PixelHitMask, MapUse>;
}
interface Handle {
  node: DisplayObject | undefined;
}
interface Binding {
  readonly token: Handle;
  counts: Counters | undefined;
  usage: MapUse | undefined;
  readonly threshold: number;
  readonly mask: PixelHitMask | undefined;
  readonly bits: Uint8Array | undefined;
  readonly source: 'bitmap' | 'view' | 'local';
  readonly image: WeakSet<object> | undefined;
  revision: number | undefined;
  writes: number;
  reason: PixelHitController['reason'];
}

let masks: WeakMap<PixelHitMask, Uint8Array> | undefined;
let bindings: WeakMap<DisplayObject, Binding> | undefined;
let readBinding: (node: DisplayObject) => Binding | undefined;
let deleteBinding: (node: DisplayObject) => boolean;
let totals: WeakMap<object, Counters> | undefined;

/** Read this stage's engine totals without scanning its scene or probing any sources. */
export function getPixelHitStats(stage: Stage): PixelHitStats {
  if (!isStageRoot(stage)) throw new EgretError('HIT_TEST_RECEIVER_INVALID');
  checkNode(stage);
  const counts = totals?.get(engineOf(stage)!);
  return Object.freeze({
    active: counts?.active ?? 0,
    bytes: counts?.bytes ?? 0,
    invalidations: counts?.invalidations ?? 0
  });
}

// A scope owns its live nodes until their terminal cleanup. A bare node may
// instead disappear by GC without notification, so never count it as managed.
function track(node: DisplayObject, binding: Binding): void {
  const engine = engineOf(node),
    owner = ownerOf(node);
  if (!engine || !owner || !isScope(owner)) return;
  let counts = totals?.get(engine);
  if (!counts) {
    counts = { active: 0, bytes: 0, invalidations: 0, maps: new WeakMap() };
    (totals ??= new WeakMap()).set(engine, counts);
  }
  const mask = binding.mask;
  if (mask) {
    let usage = counts.maps.get(mask);
    if (!usage) {
      usage = { users: 0, bytes: mask.byteLength };
      counts.maps.set(mask, usage);
    }
    binding.usage = usage;
    if (usage.users++ === 0) counts.bytes += usage.bytes;
  }
  binding.counts = counts;
  counts.active++;
}

// Called from terminal tree cleanup as well as explicit replacement or removal.
// No allocation, user hooks, lease reads or reference to the previous node survive it.
function removeBinding(node: DisplayObject): boolean {
  const old = readBinding(node);
  if (!old) return false;
  old.token.node = undefined;
  if (old.counts) {
    old.counts.active--;
    if (old.usage && --old.usage.users === 0) old.counts.bytes -= old.usage.bytes;
  }
  return deleteBinding(node);
}

function checkThreshold(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > 255) throw new EgretError('HIT_TEST_THRESHOLD_INVALID');
  return value;
}

/** Copy a tightly packed one-bit map at load time. No caller-owned storage is read by an input callback. */
export function createPixelHitMask(input: PixelHitMaskInput): PixelHitMask {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new EgretError('HIT_TEST_MASK_INVALID');
  const { width, height, bits, threshold = 1 } = input;
  checkThreshold(threshold);
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > IMAGE_LIMITS_2D.maxSourceEdge ||
    height > IMAGE_LIMITS_2D.maxSourceEdge
  )
    throw new EgretError('HIT_TEST_MASK_INVALID');
  const byteLength = Math.ceil((width * height) / 8);
  let copy: Uint8Array;
  try {
    const proto = Object.getPrototypeOf(Uint8Array.prototype);
    if (
      Object.getOwnPropertyDescriptor(proto, Symbol.toStringTag)!.get!.call(bits) !== 'Uint8Array' ||
      Object.getOwnPropertyDescriptor(proto, 'byteLength')!.get!.call(bits) !== byteLength
    )
      throw new TypeError('A packed Uint8Array of the exact size is required');
    copy = new Uint8Array(byteLength);
    copy.set(bits);
  } catch (cause) {
    throw new EgretError('HIT_TEST_MASK_INVALID', { cause });
  }
  const mask = Object.freeze({ width, height, byteLength, threshold }) as PixelHitMask;
  (masks ??= new WeakMap()).set(mask, copy);
  return mask;
}

type Alpha = (image: object, x: number, y: number) => number | undefined;
type Changes = (image: object, since: number) => { readonly version: number } | undefined;
const alpha = (copyImageData2DPixels as unknown as Record<symbol, Alpha>)[
  Symbol.for('egret.contracts.imageData2D.residentAlpha')
]!;
const changes = (copyImageData2DPixels as unknown as Record<symbol, Changes>)[
  Symbol.for('egret.contracts.imageData2D.changes')
]!;

function unavailable(binding: Binding, reason: PixelHitController['reason']): false {
  if (binding.reason === undefined && binding.counts) binding.counts.invalidations++;
  binding.reason = reason;
  return false;
}

function sampleMap(binding: Binding, x: number, y: number): boolean {
  const { width, height } = binding.mask!;
  if (x < 0 || y < 0 || x >= width || y >= height) return false;
  const offset = Math.floor(y) * width + Math.floor(x);
  return (binding.bits![offset >> 3]! & (1 << (offset & 7))) !== 0;
}

/** A call without coordinates checks availability, without walking the tree or reading a full image. */
function sample(node: DisplayObject, binding: Binding, x?: number, y = 0, bind = false): boolean {
  if (binding.source === 'local') return x === undefined || sampleMap(binding, x, y);
  if (binding.source === 'view') {
    const view = readRenderView(node);
    if (!view?.ready) return unavailable(binding, 'missing-source');
    if (binding.mask === undefined) return unavailable(binding, 'mask-required');
    if (view.width !== binding.mask.width || view.height !== binding.mask.height)
      return unavailable(binding, 'mask-size');
    if (bind) binding.revision = view.revision;
    if (binding.revision !== view.revision) return unavailable(binding, 'stale-mask');
    binding.reason = undefined;
    return x === undefined || sampleMap(binding, x, y);
  }

  const bitmap = readBitmapState(node);
  if (!bitmap) return unavailable(binding, 'missing-source');
  // A miss outside the logical rectangle needs no entitlement or source lookup.
  // Read the lease for every in-bounds sample and every explicit status query.
  if (x !== undefined && (x >= bitmap.width || y >= bitmap.height)) return false;
  let image: TextureImage2D;
  try {
    image = readBitmapSource(bitmap.lease);
  } catch (cause) {
    if (cause instanceof EgretError && (cause.code === 'ASSET_LEASE_RELEASED' || cause.code === 'TEXTURE_DISPOSED'))
      return unavailable(binding, 'invalid-lease');
    throw cause;
  }

  if (binding.mask !== undefined) {
    if (binding.mask.width !== image.width || binding.mask.height !== image.height)
      return unavailable(binding, 'mask-size');
    // Mask identity follows the whole source page. Changing an atlas crop on that page is safe.
    if (bind) {
      binding.image!.add(image);
      binding.revision = changes(image, 0)?.version;
    }
    if (!binding.image!.has(image)) return unavailable(binding, 'stale-mask');
    if (binding.revision !== undefined && binding.writes !== textureWrites()) {
      if (binding.revision !== changes(image, 0)?.version) return unavailable(binding, 'stale-mask');
      binding.writes = textureWrites();
    }
  } else if (x === undefined && alpha(image, 0, 0) === undefined) return unavailable(binding, 'mask-required');
  if (x === undefined || binding.mask) binding.reason = undefined;
  if (x === undefined) return true;

  // Reverse the same trim and clockwise packing as the shared 2D page sampler.
  const rect = bitmap.sourceRect,
    view = bitmap.viewRegion,
    layout = bitmap.layout;
  const turn = view?.quarterTurn ?? (layout?.packedRotation === 90 ? 1 : 0);
  const u = Math.floor(x) - (view?.trimX ?? layout?.trimX ?? 0);
  const v = Math.floor(y) - (view?.trimY ?? layout?.trimY ?? 0);
  const odd = turn === 1 || turn === 3;
  if (u < 0 || v < 0 || u >= (odd ? rect.height : rect.width) || v >= (odd ? rect.width : rect.height)) return false;
  const px = rect.x + (turn === 1 ? rect.width - 1 - v : turn === 2 ? rect.width - 1 - u : turn === 3 ? v : u);
  const py = rect.y + (turn === 1 ? u : turn === 2 ? rect.height - 1 - v : turn === 3 ? rect.height - 1 - u : v);
  if (binding.mask) return sampleMap(binding, px, py);
  const value = alpha(image, px, py);
  if (value === undefined) return unavailable(binding, 'mask-required');
  binding.reason = undefined;
  return value >= binding.threshold;
}

function pixel(node: DisplayObject, x: number, y: number): boolean | undefined {
  const binding = bindings!.get(node);
  if (!binding) return undefined;
  // Both source pages and authored local masks start at the local origin.
  return x >= 0 && y >= 0 && sample(node, binding, x, y);
}

function controller(token: Handle): PixelHitController {
  function current(): Binding | undefined {
    const node = token.node;
    if (!node) return;
    const entry = readBinding(node);
    if (entry?.token !== token) return;
    sample(node, entry);
    return entry;
  }
  return Object.freeze({
    get state(): PixelHitController['state'] {
      const entry = current();
      return entry === undefined ? 'disposed' : entry.reason === undefined ? 'ready' : 'unavailable';
    },
    get reason(): PixelHitController['reason'] {
      return current()?.reason;
    },
    dispose(): void {
      if (token.node) removeBinding(token.node);
    }
  });
}

/**
 * Test a bitmap's source alpha, or a precomputed mask for a compressed page,
 * render view or local shape. An explicit hitArea still wins. An unavailable
 * source is a miss, never a silent fallback to a solid rectangle.
 */
export function enablePixelHit(node: DisplayObject, options: PixelHitOptions = {}): PixelHitController {
  checkNode(node);
  assertVisualMutable(node);
  if (isStageRoot(node)) throw new EgretError('HIT_TEST_RECEIVER_INVALID');
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new EgretError('HIT_TEST_VALUE_INVALID');
  const { mask, threshold } = options;
  const bits = mask === undefined ? undefined : masks?.get(mask);
  if (mask !== undefined && bits === undefined) throw new EgretError('HIT_TEST_MASK_INVALID');
  const cutoff = checkThreshold(threshold === undefined ? (mask?.threshold ?? 1) : threshold);
  if (mask && cutoff !== mask.threshold) throw new EgretError('HIT_TEST_MASK_INVALID');
  // Option accessors may have disposed or rebound this node.
  assertVisualMutable(node);
  const source = hasBitmapState(node) ? 'bitmap' : readRenderView(node) ? 'view' : 'local';
  if (source === 'local' && !mask) throw new EgretError('HIT_TEST_PIXEL_UNAVAILABLE');
  const token = { node };
  const binding: Binding = {
    token,
    threshold: cutoff,
    mask,
    bits,
    source,
    counts: undefined,
    usage: undefined,
    image: source === 'bitmap' && mask ? new WeakSet() : undefined,
    revision: undefined,
    writes: textureWrites(),
    reason: undefined
  };
  if (!sample(node, binding, undefined, 0, true)) throw new EgretError('HIT_TEST_PIXEL_UNAVAILABLE');
  if (!bindings) {
    bindings = new WeakMap();
    readBinding = bindings.get.bind(bindings);
    deleteBinding = bindings.delete.bind(bindings);
    installPixelReader({ read: pixel, remove: removeBinding });
  }
  const handle = controller(token);
  track(node, binding);
  removeBinding(node);
  bindings.set(node, binding);
  return handle;
}
