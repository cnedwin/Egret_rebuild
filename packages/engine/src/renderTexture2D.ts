// SPDX-License-Identifier: Apache-2.0
import { copyImageData2DPixels } from '@egret/contracts';
import type { CancellationSignal, Rectangle2D } from '@egret/contracts';
import { DisplayObject, EgretError, observeDisplay, Scope } from '@egret/runtime';
import { boundsOf } from './internal/stageQueries.js';
import type { Engine } from './core/Engine.js';
import { targetBakes, targetEngines, targetHosts, targetSamples } from './internal/texturedFrameState.js';
import type { TargetSurface2D, TargetEngine2D, TargetHost2D } from './internal/texturedFrameState.js';

/** Selects a local rectangle, pixel scale and cancellation signal for a snapshot. */
export interface RenderTextureDrawOptions {
  /** Rectangle in root-local units. The root's position in its parent is not part of the picture. */
  readonly rect?: Rectangle2D;
  readonly scale?: number;
  readonly signal?: CancellationSignal;
}

/** A scope-owned GPU snapshot with a borrowed node for ordinary display and composition. */
export interface RenderTexture2D {
  /** A borrowed display node. A new draw replaces its picture while preserving its placement. */
  readonly display: DisplayObject;
  readonly state: 'empty' | 'updating' | 'ready' | 'stale' | 'disposed';
  readonly width: number;
  readonly height: number;
  readonly revision: number;
  draw(root: DisplayObject, options?: RenderTextureDrawOptions): Promise<void>;
  /** A copy, top to bottom, in straight sRGB RGBA8. Ordinary sampling never reads pixels. */
  readPixels(): Promise<Uint8Array>;
  dispose(): void;
}

const fail = (code: string): never => {
  throw new EgretError('RENDER_TARGET_' + code);
};
const writing = new WeakSet<object>();
const forget = Scope.prototype.forget;
const disposed = Object.getOwnPropertyDescriptor(DisplayObject.prototype, 'isDisposed')!.get!;
const scopeState = Object.getOwnPropertyDescriptor(Scope.prototype, 'state')!.get!;

export function targetAccess(engine: Engine, scope: Scope): [TargetEngine2D, TargetHost2D | undefined] {
  const owner = targetEngines.get(engine)?.();
  if (!owner) throw new EgretError('ENGINE_MISMATCH');
  owner.check(scope);
  if (scopeState.call(scope) !== 'open') fail('DISPOSED');
  return [owner, targetHosts.get(owner.host)?.()];
}

/** Convert the working attachment exactly once. Alpha is independent of the sRGB transfer function. */
function straight(bytes: Uint8Array, coded: boolean): Uint8Array {
  const decode = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  const encode = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
  for (let i = 0; i < bytes.length; i += 4) {
    const a = bytes[i + 3]! / 255;
    if (a === 1) continue;
    for (let c = i; c < i + 3; c++) {
      const x = bytes[c]! / 255;
      bytes[c] = a === 0 ? 0 : Math.min(255, Math.round(255 * (coded ? x / a : encode(decode(x) / a))));
    }
  }
  return bytes;
}

/** Cumulative draws and current memory of this Engine's shared layer and snapshot host, in bytes. */
export interface DisplayTextureStats {
  readonly updates: number;
  readonly failures: number;
  readonly pendingWrites: number;
  readonly readbacks: number;
  readonly cacheHits: number;
  readonly cacheRebuilds: number;
  readonly cacheBypasses: number;
  readonly residentBytes: number;
  readonly peakResidentBytes: number;
}
type Counts = { -readonly [K in keyof DisplayTextureStats]: number };
const counters = new WeakMap<TargetEngine2D, Counts>();
export function textureStats(owner: TargetEngine2D): Counts {
  let value = counters.get(owner);
  if (!value) {
    value = {
      updates: 0,
      failures: 0,
      pendingWrites: 0,
      readbacks: 0,
      cacheHits: 0,
      cacheRebuilds: 0,
      cacheBypasses: 0,
      residentBytes: 0,
      peakResidentBytes: 0
    };
    counters.set(owner, value);
  }
  return value;
}
function sampleBytes(stats: Counts, host: TargetHost2D | undefined): void {
  stats.residentBytes = host?.retained() ?? 0;
  stats.peakResidentBytes = Math.max(stats.peakResidentBytes, stats.residentBytes);
}
/** Returns a frozen snapshot without submitting a frame, waiting for the GPU or reading pixels. */
export function getDisplayTextureStats(engine: Engine): DisplayTextureStats {
  const owner = targetEngines.get(engine)?.();
  if (!owner) throw new EgretError('ENGINE_MISMATCH');
  const stats = textureStats(owner);
  sampleBytes(stats, targetHosts.get(owner.host)?.());
  return Object.freeze({ ...stats });
}

export interface Picture {
  readonly host: TargetHost2D;
  readonly surface: TargetSurface2D;
  readonly width: number;
  readonly height: number;
  readonly token: object;
}
// Only optional caches and hidden back buffers can be reclaimed. Published snapshots are never victims.
const reclaimable = new WeakMap<TargetHost2D, Map<Picture, () => void>>();
export function offerPicture(host: TargetHost2D, picture: Picture, release: () => void): void {
  let pool = reclaimable.get(host);
  if (!pool) reclaimable.set(host, (pool = new Map()));
  pool.set(picture, release);
}

function makeRoom(host: TargetHost2D, bytes: number): void {
  const pool = reclaimable.get(host);
  if (!pool) return;
  for (const [old, release] of pool) {
    if (host.retained() + bytes <= 32 * 1024 * 1024) break;
    pool.delete(old);
    release();
  }
}

export async function bakePicture(
  owner: TargetEngine2D,
  host: TargetHost2D,
  root: DisplayObject,
  options: RenderTextureDrawOptions,
  previous: Picture | undefined,
  pending: (surface: TargetSurface2D | undefined) => void,
  active: () => boolean,
  takeSpare?: (width: number, height: number) => TargetSurface2D | undefined,
  pixels?: Rectangle2D
): Promise<Picture> {
  // A missing detached root must never be interpreted as the entire stage.
  if (root === undefined || root === null) throw new EgretError('FRAME_STAGE_INVALID');
  const { rect, scale = 1, signal } = options;
  const { x, y, width: w, height: h } = rect ?? boundsOf(root);
  // The automatic cache already aligned its edges to integer pixels. Never round those through local units twice.
  const width = pixels?.width ?? Math.ceil(w * scale),
    height = pixels?.height ?? Math.ceil(h * scale);
  if (![x, y, w, h, scale, x * scale, y * scale].every(Number.isFinite) || scale <= 0 || width <= 0 || height <= 0)
    fail('BOUNDS');
  if (width > 2048 || height > 2048) fail('LIMIT');
  if (signal?.aborted || !active()) fail('CANCELLED');
  const frame = owner.capture(
    root,
    width,
    height,
    Object.freeze({
      a: scale,
      b: 0,
      c: 0,
      d: scale,
      tx: -(pixels?.x ?? x * scale),
      ty: -(pixels?.y ?? y * scale)
    }),
    pixels || (width === w * scale && height === h * scale)
      ? undefined
      : Object.freeze({ x: 0, y: 0, width: w * scale, height: h * scale })
  );
  if (frame.shadersReading || frame.shaders?.some(shader => shader.usesScreen || shader.usesTime)) fail('DEPENDENCY');
  if (!rect && frame.commands.some(c => c.kind === 'barrier' && c.effect)) fail('BOUNDS');
  if (
    frame.targetProfile &&
    frame.commands.some(
      c => c.kind === 'rect' && c.target2D && (c.target2D === previous?.token || writing.has(c.target2D))
    )
  )
    fail('FEEDBACK');
  const generation = host.generation();
  const guard = signal || frame.shaders ? owner.guard(root) : undefined;
  const changes = (
    copyImageData2DPixels as unknown as Record<
      symbol,
      (image: object, version: number) => { version: number } | undefined
    >
  )[Symbol.for('egret.contracts.imageData2D.changes')]!;
  const revisions = guard && frame.pages.map(page => changes(page.compressedSource ?? page.source, 0)?.version);
  const validate = () => {
    if (host.generation() !== generation) fail('STALE');
    guard?.();
    if (
      revisions &&
      frame.pages.some((page, i) => revisions[i] !== changes(page.compressedSource ?? page.source, 0)?.version)
    )
      fail('DEPENDENCY');
  };
  const spare = takeSpare?.(width, height);
  if (!spare && takeSpare) makeRoom(host, width * height * 4);
  let surface: TargetSurface2D;
  try {
    surface = spare ?? host.create();
  } catch (cause) {
    const victim = reclaimable.get(host)?.values().next().value;
    if (!takeSpare || !victim || !(cause instanceof EgretError && cause.code.endsWith('_LAYER_BUDGET'))) throw cause;
    victim();
    surface = host.create();
  }
  pending(surface);
  let listening = true;
  const cancel = () => {
    if (listening) surface.dispose();
  };
  try {
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted || !active()) fail('CANCELLED');
    targetBakes.set(frame, validate);
    const stats = textureStats(owner);
    stats.pendingWrites++;
    try {
      const result = surface.update(frame);
      sampleBytes(stats, host);
      await result;
      sampleBytes(stats, host);
    } finally {
      stats.pendingWrites--;
    }
    if (signal?.aborted || !active() || surface.state !== 'ready') fail('CANCELLED');
    const token = Object.freeze({});
    targetSamples.set(token, surface);
    return { host, surface, width, height, token };
  } catch (error) {
    surface.dispose();
    throw error;
  } finally {
    targetBakes.delete(frame);
    pending(undefined);
    listening = false;
    // A foreign signal must not mask a rendering error or strand an already completed picture.
    try {
      signal?.removeEventListener('abort', cancel);
    } catch {
      /* A retained listener is now inert. */
    }
  }
}

export function retirePicture(picture: Picture | undefined): void {
  if (!picture) return;
  reclaimable.get(picture.host)?.delete(picture);
  targetSamples.delete(picture.token);
  picture.surface.dispose();
}

/** One explicit snapshot. Rendering a later frame of the source does not change this picture. */
export function createRenderTexture2D(engine: Engine, scope: Scope): RenderTexture2D {
  const [owner, port] = targetAccess(engine, scope);
  if (!port) throw new EgretError('RENDER_TARGET_UNSUPPORTED');
  const host = port,
    stats = textureStats(owner);
  const display = scope.use(new DisplayObject());
  let stop: (() => void) | undefined;
  let picture: Picture | undefined, spare: Picture | undefined, pending: TargetSurface2D | undefined;
  function takeSpare(width: number, height: number): TargetSurface2D | undefined {
    const value = spare;
    spare = undefined;
    if (value) reclaimable.get(host)?.delete(value);
    if (value?.width === width && value.height === height && value.surface.state === 'ready') return value.surface;
    retirePicture(value);
    return;
  }
  let revision = 0,
    ended = false,
    updating = false,
    reading = false;
  const active = () => !ended && !disposed.call(display) && scopeState.call(scope) === 'open';
  const target: RenderTexture2D = Object.freeze({
    display,
    get state(): RenderTexture2D['state'] {
      return !active() ? 'disposed' : updating ? 'updating' : (picture?.surface.state ?? 'empty');
    },
    get width() {
      return picture?.width ?? 0;
    },
    get height() {
      return picture?.height ?? 0;
    },
    get revision() {
      return revision;
    },
    async draw(root: DisplayObject, options: RenderTextureDrawOptions = {}): Promise<void> {
      if (!active()) fail('DISPOSED');
      if (updating) fail('PENDING');
      if (root === display) fail('FEEDBACK');
      updating = true;
      const oldToken = picture?.token;
      if (oldToken) writing.add(oldToken);
      let next: Picture | undefined;
      try {
        next = await bakePicture(
          owner,
          host,
          root,
          options,
          picture,
          value => {
            pending = value;
          },
          active,
          takeSpare
        );
        if (!active() || options.signal?.aborted || next.surface.state !== 'ready') fail('CANCELLED');
        const { width, height, token, surface } = next;
        owner.publish(
          display,
          Object.freeze({
            width,
            height,
            token,
            revision: revision + 1,
            get ready() {
              return surface.state === 'ready';
            }
          })
        );
        const old = picture;
        stats.updates++;
        revision++;
        picture = next;
        next = undefined;
        if (old && old.width === width && old.height === height && old.surface.state === 'ready') {
          targetSamples.delete(old.token);
          spare = old;
          offerPicture(host, old, () => {
            if (spare === old) spare = undefined;
            retirePicture(old);
          });
        } else retirePicture(old);
      } catch (error) {
        stats.failures++;
        throw error;
      } finally {
        if (oldToken) writing.delete(oldToken);
        updating = false;
        retirePicture(next);
      }
    },
    async readPixels(): Promise<Uint8Array> {
      const value = picture;
      if (!active()) fail('DISPOSED');
      if (reading) fail('PENDING');
      if (!value || value.surface.state !== 'ready') throw new EgretError('RENDER_TARGET_STALE');
      reading = true;
      try {
        stats.readbacks++;
        const pixels = await host.read(value.surface, value.width, value.height);
        if (!active() || value.surface.state !== 'ready') fail('CANCELLED');
        return straight(pixels, host.coded);
      } finally {
        reading = false;
      }
    },
    dispose() {
      if (ended) return;
      ended = true;
      stop?.();
      pending?.dispose();
      retirePicture(spare);
      spare = undefined;
      retirePicture(picture);
      picture = undefined;
      if (scopeState.call(scope) === 'open') forget.call(scope, target);
      if (!disposed.call(display)) display.dispose();
    }
  });
  // The scope already holds the display. Release it if publication or observer registration fails.
  try {
    owner.publish(display, Object.freeze({ width: 0, height: 0, revision: 0, ready: false, token: Object.freeze({}) }));
    stop = observeDisplay(display, { disposed: () => target.dispose() });
    return scope.use(target);
  } catch (cause) {
    target.dispose();
    throw cause;
  }
}
