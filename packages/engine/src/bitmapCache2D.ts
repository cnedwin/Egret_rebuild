// SPDX-License-Identifier: Apache-2.0
import { attachBitmapCache, DisplayObject, EgretError, observeDisplay, Scope } from '@egret/runtime';
import type { Rectangle2D } from '@egret/contracts';
import type { Engine } from './core/Engine.js';
import type { TargetSurface2D } from './internal/texturedFrameState.js';
import { bakePicture, offerPicture, retirePicture, targetAccess, textureStats } from './renderTexture2D.js';
import type { Picture } from './renderTexture2D.js';

/** Controls when a stable subtree may replace its draws with a retained picture. */
export interface BitmapCacheOptions {
  /** How many unchanged draws to wait. The default is three. */
  readonly stableFrames?: number;
}
/** Controls an optional display cache and reports its latest decision and lifetime counters. */
export interface BitmapCache2D {
  readonly state: 'direct' | 'updating' | 'ready' | 'disposed';
  readonly reason: string;
  readonly hits: number;
  readonly rebuilds: number;
  /** Discard the current image. The next eligible draw starts a new capture. */
  refresh(): void;
  dispose(): void;
}

const forget = Scope.prototype.forget;
const scopeState = Object.getOwnPropertyDescriptor(Scope.prototype, 'state')!.get!;

/** Reuses a stable subtree at its original draw position, falling back to live drawing when needed. */
export function cacheAsBitmap(
  engine: Engine,
  scope: Scope,
  node: DisplayObject,
  options: BitmapCacheOptions = {}
): BitmapCache2D {
  const wait = options.stableFrames ?? 3;
  const [owner, host] = targetAccess(engine, scope);
  if (!Number.isSafeInteger(wait) || wait < 1) throw new EgretError('RENDER_TARGET_BOUNDS');
  const stats = textureStats(owner);
  let ended = false,
    queued = false,
    force = false;
  let stable = 0,
    hits = 0,
    generation = 0,
    rebuilds = 0,
    ratio = 0;
  let reason = host ? 'warming' : 'unsupported';
  let picture: Picture | undefined, pending: TargetSurface2D | undefined;
  let rect: Rectangle2D | undefined;
  function drop(why: string): void {
    generation++;
    stable = 0;
    reason = why;
    pending?.dispose();
    if (picture) retirePicture(picture);
    picture = undefined;
  }
  function accept(): void {
    stats.cacheBypasses--;
    stats.cacheHits++;
    hits++;
    reason = 'hit';
  }
  const detach = attachBitmapCache(
    owner.context,
    node,
    (matrix, change, current, measure) => {
      stats.cacheBypasses++;
      if (!host || ended) return;
      const scale = host.ratio();
      if (change && change !== 'changed') {
        drop(change);
        return;
      }
      if (!Number.isInteger(matrix.tx * scale) || !Number.isInteger(matrix.ty * scale)) {
        drop('subpixel');
        return;
      }
      // Repeated motion leaves the first stable draw counted. There is no work to
      // retire, cancel or prewarm again until a quiet draw or explicit refresh.
      if (
        change === 'changed' &&
        reason === 'changed' &&
        stable === 1 &&
        wait > 1 &&
        !force &&
        !queued &&
        !picture &&
        !pending &&
        ratio === scale
      )
        return;
      if (change || ratio !== scale || (picture && picture.surface.state !== 'ready')) {
        drop(change ?? (ratio !== scale ? 'pixel-ratio' : 'session'));
        ratio = scale;
      }
      if (picture && rect) {
        // Only the accepted capture counts. Dense frames may still fall back to a direct traversal.
        reason = 'budget';
        return { rect, token: picture.token, accept, maxCommands: host.maxCommands };
      }
      if (queued) return;
      if (stable++ === 0 && host.warmSampler) {
        // Link alongside the first real frame. Do not compile on attachment, previews or a host without this path.
        void Promise.resolve()
          .then(() => {
            if (!ended && stable) host.warmSampler!();
          })
          .catch(() => {
            /* The first sample still checks the program through the normal draw path. */
          });
      }
      if (stable < wait && !force) return;
      force = false;
      queued = true;
      reason = 'updating';
      const ticket = generation;
      const active = () => !ended && generation === ticket && scopeState.call(scope) === 'open' && current();
      // Run only after the frame transaction. A later change invalidates this attempt even while the GPU is busy.
      void Promise.resolve().then(async () => {
        try {
          if (!active()) return;
          const area = measure();
          const left = Math.floor(area.x * scale),
            top = Math.floor(area.y * scale);
          const width = Math.ceil((area.x + area.width) * scale) - left;
          const height = Math.ceil((area.y + area.height) * scale) - top;
          const region = Object.freeze({
            x: left / scale,
            y: top / scale,
            width: width / scale,
            height: height / scale
          });
          const next = await bakePicture(
            owner,
            host,
            node,
            { rect: region, scale },
            undefined,
            value => {
              pending = value;
            },
            active,
            undefined,
            { x: left, y: top, width, height }
          );
          if (active() && next.surface.state === 'ready') {
            rect = region;
            picture = next;
            offerPicture(host, next, () => drop('pressure'));
            stats.cacheRebuilds++;
            rebuilds++;
            reason = 'ready';
          } else retirePicture(next);
        } catch (cause) {
          if (generation === ticket) {
            drop(cause instanceof EgretError ? cause.code : 'unavailable');
            // A game drawn on demand draws another frame when the device had no room for this picture. A cache that
            // waits for no more than one frame would ask for the picture in that frame too, and so on without end.
            if (wait === 1) stable = -1;
          }
        } finally {
          queued = false;
        }
      });
      return;
    },
    !!host
  );
  let stop: (() => void) | undefined;
  const controller: BitmapCache2D = Object.freeze({
    get state(): BitmapCache2D['state'] {
      return ended ? 'disposed' : queued ? 'updating' : picture?.surface.state === 'ready' ? 'ready' : 'direct';
    },
    get reason() {
      return !host && !ended ? 'unsupported' : reason;
    },
    get hits() {
      return hits;
    },
    get rebuilds() {
      return rebuilds;
    },
    refresh() {
      if (!ended && host) {
        drop('refresh');
        force = true;
      }
    },
    dispose() {
      if (ended) return;
      ended = true;
      stop?.();
      detach();
      drop('disposed');
      if (scopeState.call(scope) === 'open') forget.call(scope, controller);
    }
  });
  // Registration can be refused during observer feedback. The reader is already attached.
  try {
    stop = observeDisplay(node, { disposed: () => controller.dispose(), removedFromStage: () => drop('detached') });
    return scope.use(controller);
  } catch (cause) {
    controller.dispose();
    throw cause;
  }
}
