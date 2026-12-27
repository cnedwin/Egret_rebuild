// SPDX-License-Identifier: Apache-2.0
import { copyImageData2DPixels } from '@egret/contracts';
import type { ClipRectangle2D, Matrix2D, Rectangle2D, SharedRectangleCommand2D } from '@egret/contracts';
import type { DisplayObject } from './DisplayObject.js';
import type { VisualState } from './displayVisualState.js';
import {
  recordVisualChange,
  trackBitmapCache,
  VISUAL_CONTENT,
  visualEditCount,
  visualOf
} from './displayVisualState.js';
import { queryDisplayBounds } from './displayBounds.js';
import { assertLive, childAtOf, childCountOf, isDisplayNode, isStageRoot, parentOf } from './displayTreeState.js';
import { engineOf } from './engineAffinity.js';
import { readBitmapState } from './bitmapDisplayState.js';
import { readBitmapSource } from './bitmapImage.js';
import { readMeshState } from './meshDisplayState.js';
import { assertTextFieldScope, readTextFieldState } from './textDisplayState.js';
import { textureWrites } from './Texture.js';
import type { Texture, TextureImage2D } from './Texture.js';
import type { AssetLease } from './AssetLease.js';
import { EgretError } from './EgretError.js';

const same = Object.is;
const freeze = Object.freeze;

interface Cost {
  node(): void;
  authoring(n: number): void;
  source(source: TextureImage2D): void;
  draws(n: number, clips: undefined): boolean;
}
type View = {
  readonly rect: Rectangle2D;
  readonly token: object;
  readonly accept: () => void;
  readonly maxCommands?: number;
};
export interface CacheReader {
  read(matrix: Matrix2D, inherited: boolean, budget: Cost, capture: number): View | undefined;
  command(
    view: View,
    ordinal: number,
    occurrenceId: number,
    materialIndex: number,
    matrix: Matrix2D,
    clips: readonly ClipRectangle2D[]
  ): SharedRectangleCommand2D;
}
interface Member {
  state: VisualState;
  node: DisplayObject;
  changes: number;
  transform: number;
  parent: DisplayObject | undefined;
}
interface Source {
  lease: AssetLease<Texture>;
  image: TextureImage2D;
  version: number | undefined;
  regions: Rectangle2D[];
}
type Changes = (
  image: object,
  since: number
) =>
  | {
      readonly version: number;
      readonly rects: readonly Rectangle2D[] | undefined;
    }
  | undefined;
function changes(image: object, since: number): ReturnType<Changes> {
  return (copyImageData2DPixels as unknown as Record<symbol, Changes>)[
    Symbol.for('egret.contracts.imageData2D.changes')
  ]!(image, since);
}
function touches(a: Rectangle2D, b: Rectangle2D): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** The genuine Engine owns the capability. Only an opted-in root holds a dependency list. */
export function attachBitmapCache(
  context: object,
  root: DisplayObject,
  sample: (
    matrix: Matrix2D,
    reason: string | undefined,
    current: () => boolean,
    measure: () => Rectangle2D
  ) => View | undefined,
  supported = true
): () => void {
  if (!isDisplayNode(root) || isStageRoot(root) || engineOf(root) !== context) throw new EgretError('ENGINE_MISMATCH');
  assertLive(root);
  const state = visualOf(root);
  if (state.bitmapCache) throw new EgretError('RENDER_TARGET_PENDING');
  let verified = false,
    last: SharedRectangleCommand2D | undefined;
  let members: Member[] = [],
    sources: Source[] = [],
    texts: ReturnType<typeof readTextFieldState>[] = [];
  let moving: Member | undefined;
  let checkedEdits = 0;
  let units = 0,
    writes = -1,
    stamp = 0,
    blocked: string | undefined;

  function measure(): Rectangle2D {
    return queryDisplayBounds(root, { maxNodes: 65536, maxPrimitives: 262144 });
  }
  function scan(): void {
    moving = undefined;
    verified = false;
    last = undefined;
    members = [];
    sources = [];
    texts = [];
    const leases = new Map<AssetLease<Texture>, Rectangle2D[]>();
    const use = (lease: AssetLease<Texture>, region: Rectangle2D) => {
      const regions = leases.get(lease);
      if (regions) regions.push(region);
      else leases.set(lease, [region]);
    };
    units = 0;
    writes = textureWrites();
    blocked = undefined;
    const todo = [root];
    while (todo.length) {
      const node = todo.pop()!,
        value = visualOf(node);
      members.push({
        node,
        state: value,
        changes: value.changes,
        transform: value.transformRevision,
        parent: node === root ? undefined : parentOf(node)
      });
      if (node !== root && value.bitmapCache) {
        blocked = 'nested';
        break;
      }
      if (
        members.length > 65536 ||
        value.renderBoundary !== 'none' ||
        value.shading ||
        value.renderEffect ||
        value.maskUsers ||
        value.sharedMaterial ||
        value.shape ||
        value.renderView ||
        value.clipRect ||
        !value.visible ||
        !value.alpha ||
        readMeshState(node)
      ) {
        blocked = 'dependency';
        break;
      }
      const bitmap = readBitmapState(node),
        text = readTextFieldState(node);
      units += value.primitives.length;
      if (bitmap) {
        units++;
        use(bitmap.lease, bitmap.viewRegion?.packed ?? bitmap.sourceRect);
      }
      if (text) {
        texts.push(text);
        if (text.committed) units++;
        if (text.committed?.lease && text.committed.sourceRect) use(text.committed.lease, text.committed.sourceRect);
      }
      if (units > 4095 || todo.length + childCountOf(node) > 65536) {
        blocked = 'budget';
        break;
      }
      for (let i = 0; i < childCountOf(node); i++) todo.push(childAtOf(node, i)!);
    }
    stamp = state.changes - state.transformRevision;
    if (!blocked)
      for (const [lease, regions] of leases) {
        const image = readBitmapSource(lease);
        sources.push({ lease, image, regions, version: changes(image, 0)?.version });
      }
  }
  // During animation a transform-only change needs no new dependency list.
  let moved = false;
  function current(updateTransforms = false): boolean {
    if (!members.length || state.changes - state.transformRevision !== stamp) return false;
    // If one member accounts for every intervening edit, its motion alone forces a miss.
    // A stop, reparent, sibling edit or texture write takes the full path. Never use
    // this shortcut to authorize a hit or publish an in-flight picture.
    if (updateTransforms && moving && !blocked && writes === textureWrites()) {
      const delta = visualEditCount - checkedEdits;
      if (
        delta > 0 &&
        delta === moving.state.changes - moving.changes &&
        delta === moving.state.transformRevision - moving.transform
      ) {
        moving.changes = moving.state.changes;
        moving.transform = moving.state.transformRevision;
        checkedEdits = visualEditCount;
        moved = true;
        return true;
      }
    }
    for (let i = 1; i < members.length; i++) {
      const entry = members[i]!;
      if (entry.state.changes === entry.changes) continue;
      if (!updateTransforms || entry.state.changes - entry.changes !== entry.state.transformRevision - entry.transform)
        return false;
      entry.changes = entry.state.changes;
      entry.transform = entry.state.transformRevision;
      moving = entry;
      moved = true;
    }
    if (writes !== textureWrites()) {
      for (const source of sources) {
        if (source.version === undefined) continue;
        const delta = changes(source.image, source.version);
        if (!delta?.rects || delta.rects.some(d => source.regions.some(r => touches(d, r)))) return false;
        source.version = delta.version;
      }
      writes = textureWrites();
    }
    if (updateTransforms) checkedEdits = visualEditCount;
    return true;
  }

  const read: CacheReader['read'] = (matrix, inherited, budget, capture) => {
    let result: View | undefined;
    try {
      if (!supported) return sample(matrix, 'unsupported', current, measure);
      if (inherited || state.alpha !== 1 || matrix.a !== 1 || matrix.d !== 1 || matrix.b !== 0 || matrix.c !== 0)
        return sample(matrix, 'transform', current, measure);
      moved = false;
      const changed = !current(true);
      if (changed) scan();
      result = sample(matrix, blocked ?? (changed || moved ? 'changed' : undefined), current, measure);
      if (!result) return;
      // If a resource expired, the ordinary traversal must report it at the original position in the frame.
      for (const text of texts) assertTextFieldScope(text!.scope);
      for (const { lease, image } of sources) if (readBitmapSource(lease) !== image) return;
      // Termination, reparenting and binding all advance changes. Verify the private
      // node tables once per scan, but never reuse an earlier capture's visit stamps.
      if (state.changes - state.transformRevision !== stamp) return;
      for (let i = 1; i < members.length; i++) {
        const member = members[i]!;
        if (member.state.seenBy === capture || member.state.changes !== member.changes) return;
        if (!verified) {
          assertLive(member.node);
          if (parentOf(member.node) !== member.parent || engineOf(member.node) !== context) return;
        }
      }
      verified = true;
    } catch {
      members = [];
      return;
    }
    if (!budget.draws(Math.max(0, units - 3), undefined)) return;
    for (let i = 1; i < members.length; i++) {
      budget.node();
      members[i]!.state.seenBy = capture;
    }
    budget.authoring(units);
    for (const source of sources) budget.source(source.image);
    return result;
  };
  // Preserve command identity for the existing preparation and packing caches.
  // Only the opted-in root retains one immutable draw. A new token always replaces it.
  const reader: CacheReader = {
    read,
    command(view, ordinal, occurrenceId, materialIndex, matrix, clips) {
      if (
        last &&
        last.ordinal === ordinal &&
        last.occurrenceId === occurrenceId &&
        last.materialIndex === materialIndex &&
        last.clips === clips &&
        last.rect === view.rect &&
        last.target2D === view.token &&
        same(last.matrix.tx, matrix.tx) &&
        same(last.matrix.ty, matrix.ty) &&
        same(last.matrix.a, matrix.a) &&
        same(last.matrix.d, matrix.d) &&
        same(last.matrix.b, matrix.b) &&
        same(last.matrix.c, matrix.c)
      )
        return last;
      return (last = freeze({
        kind: 'rect' as const,
        ordinal,
        occurrenceId,
        materialIndex,
        matrix: freeze(matrix),
        opacity: 1,
        clips,
        rect: view.rect,
        target2D: view.token,
        fillColor: 0xffffff,
        fillAlpha: 1
      }));
    }
  };
  trackBitmapCache(context, 1);
  state.bitmapCache = reader;
  recordVisualChange(root, VISUAL_CONTENT);
  return () => {
    if (state.bitmapCache !== reader) return;
    last = undefined;
    delete state.bitmapCache;
    trackBitmapCache(context, -1);
    moving = undefined;
    members = [];
    texts = [];
    sources = [];
    recordVisualChange(root, VISUAL_CONTENT);
  };
}
