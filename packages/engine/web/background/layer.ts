// SPDX-License-Identifier: Apache-2.0
import { regions, pixels, present, release, validate, watchSurface } from './regions.js';
import type {
  BackgroundAdapter,
  BackgroundLayer,
  BackgroundLayerOptions,
  BackgroundLayerStatus,
  BackgroundPainter,
  BackgroundPaintContext,
  Delivery,
  Timing,
  Transfer
} from './types.js';

interface Size {
  width: number;
  height: number;
}
interface Job extends Size {
  id: number;
  warm: boolean;
  key: string;
  start: number;
  started: number;
  finished: Promise<boolean>;
  done: ((ok: boolean) => void) | null;
  cancelled?: boolean;
  target?: Job;
  cancel?: () => void;
}
const now = () => performance.now();
const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const sameSurface = (a: Size | undefined, b: Size) => a?.width === b.width && a.height === b.height;
const equivalent = (a: Job | undefined, b: Job) => !!a && sameSurface(a, b) && a.key === b.key;
const settle = (job: Job | undefined, ok: boolean) => {
  job?.done?.(ok);
  if (job) job.done = null;
};

// Keep a single serialized snapshot of each projection, never a reference to live simulation state.
// Validate the original value too: JSON serializes a Date as a string before the replacer runs.
function encode(record: unknown) {
  return JSON.stringify(record, function (k, v: unknown) {
    if (this[k] !== v) throw TypeError('Non-JSON painter input at ' + k);
    if (
      v === null ||
      typeof v === 'boolean' ||
      typeof v === 'string' ||
      (typeof v === 'number' && Number.isFinite(v) && !Object.is(v, -0)) ||
      Array.isArray(v) ||
      (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype)
    )
      return v;
    throw TypeError('Non-JSON painter input at ' + k);
  });
}

/** Attach to one dedicated Canvas 2D context. Worker failure falls back to the same painter at full resolution. */
export function createBackgroundLayer<Input, Record>(
  ctx: CanvasRenderingContext2D,
  adapter: BackgroundAdapter<Input, Record>,
  {
    workerURL,
    budgetBytes = 80 * 1024 ** 2,
    deadlineMs = 15000,
    warmTTL = 5000,
    host = globalThis
  }: BackgroundLayerOptions = {}
): BackgroundLayer<Input> {
  const canvas = ctx.canvas;
  const extra = adapter.extraSurfaces ?? 0;
  if (
    ![extra, budgetBytes, deadlineMs, warmTTL].every(Number.isSafeInteger) ||
    extra < 0 ||
    budgetBytes < 0 ||
    deadlineMs < 1 ||
    warmTTL < 1 ||
    deadlineMs > 2147483647 ||
    warmTTL > 2147483647
  )
    throw RangeError('Invalid drawing limits');
  let worker: Worker | null = null,
    timer: number | undefined,
    expiry: number | undefined;
  let active: Job | null = null,
    latest: Job | null = null,
    idle: Job | null = null;
  let prepared: { job: Job; parts: Transfer[]; cost: Timing } | null = null;
  let local: {
    ctx: BackgroundPaintContext;
    painter: BackgroundPainter<Record>;
    watch: ReturnType<typeof watchSurface>;
    id: number;
  } | null = null;
  let last: BackgroundLayerStatus['last'] = null,
    lastWarm: BackgroundLayerStatus['lastWarm'] = null;
  let seq = 0,
    visible = 0,
    presented = 0,
    generation = 0,
    blocked = '',
    frontLost = false,
    disposed = false;
  const metrics = {
    requests: 0,
    coalesced: 0,
    hits: 0,
    promotions: 0,
    wasted: 0,
    copiedPixels: 0,
    bytesReserved: 0,
    peakReserved: 0,
    pixels: 0,
    reason: ''
  };
  const matches = (job: Job) => !frontLost && sameSurface(job, canvas) && !ctx.isContextLost?.();
  const supported = () =>
    workerURL &&
    typeof host.Worker === 'function' &&
    typeof host.OffscreenCanvas === 'function' &&
    typeof host.createImageBitmap === 'function';
  const mode = () => (disposed ? 'disposed' : worker ? 'worker' : local ? 'local' : 'idle');
  const status = (): BackgroundLayerStatus => ({
    ...metrics,
    last: last && { ...last },
    lastWarm: lastWarm && { ...lastWarm },
    mode: mode(),
    pending: !!latest?.done,
    active: active?.id ?? 0,
    presented,
    requested: latest?.id ?? 0,
    hasPrediction: !!prepared
  });
  function reserve(n: number) {
    metrics.bytesReserved = n;
    metrics.peakReserved = Math.max(metrics.peakReserved, n);
  }
  function forget() {
    clearTimeout(expiry);
    if (prepared) {
      metrics.wasted++;
      release(prepared.parts);
      prepared = null;
    }
  }
  function finish(job: Job, ok: boolean) {
    if (job?.target) settle(job.target, ok);
    settle(job, ok);
  }
  function releaseLocal() {
    if (local) {
      const prior = local;
      local = null;
      prior.watch.detach();
      prior.ctx.canvas.width = 0;
      try {
        prior.painter.dispose?.();
      } catch (error) {
        metrics.reason = reasonOf(error);
      }
    }
  }
  function stop() {
    generation++;
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
    releaseLocal();
    if (active?.warm) settle(active, false);
    active = null;
    visible = 0;
    reserve(0);
    forget();
  }
  function cancelIdle() {
    if (!idle) return;
    idle.cancel?.();
    settle(idle, false);
    idle = null;
  }
  function fallback(err: unknown) {
    if (disposed) return;
    blocked = metrics.reason = reasonOf(err) || 'Worker failed';
    stop();
    pump();
  }
  function task(record: Record, warm: boolean): Job {
    const start = now();
    const { width, height } = canvas;
    if (width < 1 || height < 1 || !Number.isSafeInteger(width * height * 4)) throw RangeError('Invalid surface');
    const key = encode(record);
    let done!: (ok: boolean) => void;
    const finished = new Promise<boolean>(resolve => {
      done = resolve;
    });
    return { id: ++seq, width, height, key, warm, start, started: start, finished, done };
  }
  function commit(job: Job, target: Job, parts: Parameters<typeof present>[1], cost: Timing, hit: boolean) {
    if (disposed || !matches(target) || target !== latest || !target.done) {
      visible = 0;
      finish(job, false);
      settle(target, false);
      return;
    }
    const before = now();
    present(ctx, parts, !visible || job.warm);
    if (ctx.isContextLost?.()) throw Error('Lost presentation surface');
    const end = now();
    visible = job.id;
    presented = target.id;
    metrics.pixels = pixels(parts);
    metrics.copiedPixels += metrics.pixels;
    last = {
      id: target.id,
      ...cost,
      hit,
      mode: mode(),
      pixels: metrics.pixels,
      queueMs: hit ? 0 : Math.max(0, job.started - target.start),
      presentMs: end - before,
      readyMs: end - target.start
    };
    settle(target, true);
    finish(job, true);
  }
  function receive(owner: Worker, data: Delivery) {
    let keep = false,
      received: Job | null = null;
    try {
      if (owner !== worker || disposed) return;
      if (data.error !== undefined) return fallback(data.error);
      const job = (received = active);
      if (!job || job.id !== data.id) return fallback('Unexpected delivery');
      clearTimeout(timer);
      active = null;
      const target = job.target ?? job;
      if (job.cancelled || !target.done || data.cancelled) {
        visible = 0;
        finish(job, false);
        return;
      }
      const { initMs, paintMs, snapshotMs } = data.cost;
      if (![initMs, paintMs, snapshotMs].every(ms => Number.isFinite(ms) && ms >= 0))
        throw Error('Invalid worker timing');
      const cost = {
        initMs,
        paintMs,
        snapshotMs,
        transportMs: Math.max(0, now() - job.started - initMs - paintMs - snapshotMs)
      };
      if (!Array.isArray(data.parts) || data.parts.some(p => !p?.bitmap || 'source' in p)) throw Error('Invalid patch');
      if (job.warm && !job.target) {
        if (!matches(job)) {
          settle(job, false);
          visible = 0;
          return;
        }
        validate(data.parts, job.width, job.height, true);
        lastWarm = { ...cost, elapsedMs: now() - job.start, pixels: job.width * job.height };
        prepared = { job, parts: data.parts, cost };
        keep = true;
        expiry = setTimeout(forget, warmTTL);
        settle(job, true);
      } else commit(job, target, data.parts, cost, false);
    } catch (err) {
      if (received?.warm) settle(received, false);
      fallback(err);
    } finally {
      if (!keep) release(data?.parts);
      if (owner === worker) pump();
    }
  }
  function launch() {
    if (worker) return;
    const owner = (worker = new host.Worker!(workerURL!, { type: 'module', name: 'Egret background layer' }));
    owner.onerror = event => {
      event.preventDefault?.();
      if (worker === owner) fallback(event.message || 'Worker unavailable');
    };
    owner.onmessageerror = () => {
      if (worker === owner) fallback('Transfer failed');
    };
    owner.onmessage = event => receive(owner, event.data);
  }
  async function localDraw(job: Job) {
    const gen = generation;
    try {
      const started = now();
      if (local?.watch.invalid()) releaseLocal();
      if (!local) {
        // An unresolved decoder may outlive its deadline. Never let it retain a staging surface.
        const painter = await adapter.create(false);
        if (gen !== generation) {
          painter.dispose?.();
          return;
        }
        let surface: HTMLCanvasElement | OffscreenCanvas | undefined;
        try {
          surface = canvas.ownerDocument?.createElement('canvas') ?? new host.OffscreenCanvas!(job.width, job.height);
          surface.width = job.width;
          surface.height = job.height;
          const g = surface.getContext('2d', { willReadFrequently: true });
          if (!g || g.isContextLost?.()) throw Error('No local 2D surface');
          local = { ctx: g, painter, watch: watchSurface(g), id: 0 };
        } catch (error) {
          if (surface) surface.width = 0;
          painter.dispose?.();
          throw error;
        }
      }
      if (gen !== generation || !job.done) return;
      const ready = now();
      const change = local.painter.draw(local.ctx, JSON.parse(job.key));
      const areas = regions(change, job.width, job.height, !visible || visible !== local.id);
      if (local.watch.invalid()) throw Error('Lost local working surface');
      const source = local.ctx.canvas;
      const parts = areas.map(r => ({ ...r, source }));
      local.id = job.id;
      commit(
        job,
        job,
        parts,
        { initMs: ready - started, paintMs: now() - ready, snapshotMs: 0, transportMs: 0 },
        false
      );
    } catch (err) {
      if (gen === generation) {
        metrics.reason = reasonOf(err);
        settle(job, false);
        stop();
        pump();
      }
    } finally {
      if (gen === generation) {
        clearTimeout(timer);
        active = null;
        pump();
      }
    }
  }
  let size: Size | undefined;
  function pump(hint?: Job) {
    if (disposed || active) return;
    const job = latest?.done ? latest : hint;
    if (!job?.done) return;
    if (!matches(job)) {
      visible = 0;
      settle(job, false);
      return;
    }
    const bytes = job.width * job.height * 4;
    if (!sameSurface(size, job)) {
      stop();
      size = { width: job.width, height: job.height };
    }
    const workerBytes = (2 + extra) * bytes;
    const useWorker = !blocked && supported() && workerBytes <= budgetBytes;
    if (job.warm && !useWorker) {
      settle(job, false);
      return;
    }
    forget();
    if (!useWorker && worker) stop();
    job.started = now();
    active = job;
    if (!useWorker) {
      metrics.reason = blocked || (!supported() ? 'Worker unavailable' : 'Worker budget');
      if (bytes > budgetBytes) {
        metrics.reason = 'Surface budget';
        stop();
        settle(job, false);
        return;
      }
      reserve(bytes);
      timer = setTimeout(() => {
        if (active !== job) return;
        metrics.reason = 'Local asset timeout';
        settle(job, false);
        stop();
        pump();
      }, deadlineMs);
      queueMicrotask(() => {
        if (active === job) void localDraw(job);
      });
      return;
    }
    reserve(workerBytes);
    try {
      launch();
      worker!.postMessage({
        id: job.id,
        visible,
        width: job.width,
        height: job.height,
        record: JSON.parse(job.key),
        warm: job.warm
      });
      timer = setTimeout(() => {
        if (active === job) fallback('Worker timeout');
      }, deadlineMs);
    } catch (err) {
      fallback(err);
    }
  }
  function request(record: Record) {
    if (disposed) return Promise.resolve(false);
    const job = task(record, false);
    cancelIdle();
    metrics.requests++;
    if (latest?.done) {
      settle(latest, false);
      metrics.coalesced++;
    }
    latest = job;
    if (prepared && equivalent(job, prepared.job)) {
      const cached = prepared;
      clearTimeout(expiry);
      prepared = null;
      try {
        commit(cached.job, job, cached.parts, cached.cost, true);
        if (visible) metrics.hits++;
      } catch (err) {
        fallback(err);
      } finally {
        release(cached.parts);
      }
    } else if (active?.warm && !active.cancelled && equivalent(job, active)) {
      active.target = job;
      metrics.promotions++;
    } else {
      if (active && !active.cancelled && worker) {
        active.cancelled = true;
        if (active.warm) settle(active, false);
        try {
          worker.postMessage({ cancel: active.id });
        } catch (err) {
          fallback(err);
        }
      }
      pump();
    }
    return job.finished;
  }
  function paint(input: Input) {
    return disposed ? Promise.resolve(false) : request(adapter.capture(ctx, input));
  }
  function prepare(input: Input) {
    if (
      disposed ||
      blocked ||
      !supported() ||
      active ||
      latest?.done ||
      canvas.ownerDocument?.hidden ||
      canvas.width * canvas.height * 4 * (2 + extra) > budgetBytes
    )
      return Promise.resolve(false);
    cancelIdle();
    const job = task(adapter.capture(ctx, input), true);
    if (equivalent(prepared?.job, job)) return Promise.resolve(true);
    idle = job;
    const run = () => {
      if (idle === job) {
        idle = null;
        pump(job);
      }
    };
    if (host.requestIdleCallback && host.cancelIdleCallback) {
      const ticket = host.requestIdleCallback(run);
      job.cancel = () => host.cancelIdleCallback!(ticket);
    } else {
      const ticket = setTimeout(run, 0);
      job.cancel = () => clearTimeout(ticket);
    }
    return job.finished;
  }
  async function ready() {
    while (latest && !disposed) {
      const job = latest;
      const ok = await job.finished;
      if (latest === job) return ok && presented === job.id && matches(job);
    }
    return false;
  }
  function trim() {
    cancelIdle();
    stop();
    settle(latest ?? undefined, false);
  }
  function loseFront() {
    frontLost = true;
    trim();
  }
  function restore() {
    if (disposed) return;
    frontLost = false;
    trim();
    if (latest && sameSurface(latest, canvas)) request(JSON.parse(latest.key));
  }
  function visibility() {
    if (!canvas.ownerDocument?.hidden) return;
    cancelIdle();
    if (!latest?.done && (prepared || active?.warm)) stop();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    trim();
    latest = null;
    canvas.ownerDocument?.removeEventListener?.('visibilitychange', visibility);
    canvas.removeEventListener?.('contextlost', loseFront);
    canvas.removeEventListener?.('contextrestored', restore);
  }
  canvas.ownerDocument?.addEventListener?.('visibilitychange', visibility);
  canvas.addEventListener?.('contextlost', loseFront);
  canvas.addEventListener?.('contextrestored', restore);
  return { paint, prepare, ready, trim, dispose, status };
}
