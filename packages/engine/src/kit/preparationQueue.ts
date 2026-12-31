// SPDX-License-Identifier: Apache-2.0
import type { CancellationSignal } from '@egret/contracts';
import { CancellationController, EgretError } from '@egret/runtime';

/** true confirms readiness. A missed upload or an unsupported compiler returns false.
 * Return 'more' to request another slice on a later advance. */
export type PreparationResult = boolean | 'more';

/** A key names one immutable variant including the device and quality revision.
 * Keep its resources in a shared owner. The first admitted task owns the callbacks. */
export interface PreparationTask {
  readonly key: string;
  /** Reservation for the whole lifetime, including work in progress. */
  readonly bytes: number;
  /** Maximum bytes uploaded by a single invocation. */
  readonly uploadBytes?: number;
  readonly run: (signal: CancellationSignal) => PreparationResult | Promise<PreparationResult>;
  /** Releases the admitted task once, even on partial failure, after its last invocation settles. */
  readonly dispose?: () => void;
}

/** CPU, upload and reservation limits for a single game or scene. */
export interface PreparationOptions {
  /** A monotonic millisecond clock, independent of game time. */
  readonly now: () => number;
  readonly maxBytes: number;
  readonly maxEntries?: number;
  readonly maxActive?: number;
  readonly maxSteps?: number;
  readonly frameMs?: number;
  readonly reserveMs?: number;
  readonly budgetMs?: number;
  readonly loadingMs?: number;
  readonly uploadBytesPerFrame?: number;
  /** Lifetime in calls to advance after prediction or final release. */
  readonly keepFrames?: number;
}

/** State of a single caller's interest in one resource. */
export type PreparationState = 'pending' | 'ready' | 'failed' | 'cancelled' | 'released';
/** A hold on a preparation, independent of other callers for the same key. */
export interface PreparationTicket {
  readonly key: string;
  readonly state: PreparationState;
  /** Resolves false on failure, invalidation or early release. Recheck state before using the resource. */
  readonly ready: Promise<boolean>;
  readonly error: unknown;
  release(): void;
}

/** Counts and declared byte reservations, including unsettled cancelled work. */
export interface PreparationStatus {
  readonly entries: number;
  readonly bytes: number;
  readonly active: number;
  readonly pending: number;
  readonly ready: number;
  readonly pinned: number;
  readonly failed: number;
  readonly evicted: number;
  readonly refused: number;
  readonly overruns: number;
  readonly lastReleaseError: unknown;
}

/** One possible next interaction. Times are estimated by the game, in milliseconds. */
export interface PreparationHint {
  readonly task: PreparationTask;
  /** Remaining time until use, for example distance / speed. */
  readonly etaMs: number;
  /** How far in advance this task should start. */
  readonly leadMs: number;
  /** Relative likelihood, from 0 to 1. Defaults to 1. */
  readonly likelihood?: number;
}

/** A group of holds required to enter a scene or open a panel. */
export interface PreparationBatch {
  readonly tickets: readonly PreparationTicket[];
  /** Recheck before entering, including after a device reset. */
  readonly complete: boolean;
  readonly ready: Promise<boolean>;
  release(): void;
}

/** Share required work and use spare time for likely next interactions. */
export interface PreparationQueue {
  /** Reserve a set of required tasks together. Drive advance until ready. */
  warmup(tasks: readonly PreparationTask[]): PreparationBatch;
  /** Replace the previous forecast and cancel obsolete speculative work. */
  forecast(hints: readonly PreparationHint[]): number;
  /** Requests outrank speculation. Hold the ticket for as long as the resource is in use. */
  request(task: PreparationTask, priority?: number): PreparationTicket;
  /** A prediction is never pinned. Higher scores run first. A false result means no admission. */
  predict(task: PreparationTask, score?: number): boolean;
  /** Called once per frame. Counts slices and retirements. Loading uses its own time cap. */
  advance(spentMs?: number, loading?: boolean): number;
  /** Retire even pinned entries on a device or content revision change. */
  invalidate(key?: string): void;
  status(): PreparationStatus;
  dispose(): void;
}

interface Entry {
  task: PreparationTask;
  state: Exclude<PreparationState, 'released'>;
  error?: unknown;
  controller: CancellationController;
  pins: Map<(ok: boolean) => void, number>;
  groups: Set<() => void>;
  priority: number;
  predicted: number | undefined;
  forecast: number | undefined;
  touched: number;
  ran: number;
  running: boolean;
  charged: boolean;
}

// The two sources can change while a ticket holds the entry. Never let a hint
// promote a request above a real consumer, or a released request erase a hint.
function speculativePriority(e: Entry): number {
  if (e.forecast === undefined) return e.predicted ?? 0;
  return e.predicted === undefined ? e.forecast : Math.max(e.predicted, e.forecast);
}

function invalid(): never {
  throw new EgretError('PREPARATION_INVALID');
}
function count(value: number, min = 1): number {
  return Number.isSafeInteger(value) && value >= min ? value : invalid();
}
function time(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : invalid();
}

/** A pull-driven queue. It never starts work on a promise continuation.
 * Limits apply to new work; a synchronous slice cannot be preempted. */
export function createPreparationQueue(options: PreparationOptions): PreparationQueue {
  if (!options || typeof options.now !== 'function') invalid();
  const { now } = options;
  const maxBytes = count(options.maxBytes, 0),
    maxEntries = count(options.maxEntries ?? 128);
  const maxActive = count(options.maxActive ?? 2),
    maxSteps = count(options.maxSteps ?? 8);
  const frameMs = time(options.frameMs ?? 1000 / 60),
    reserveMs = options.reserveMs ?? Math.min(2, frameMs / 4);
  if (!Number.isFinite(reserveMs) || reserveMs < 0 || reserveMs >= frameMs) invalid();
  const budgetMs = time(options.budgetMs ?? 1),
    loadingMs = time(options.loadingMs ?? 6);
  const uploadLimit = count(options.uploadBytesPerFrame ?? 4 * 1024 * 1024);
  const keep = count(options.keepFrames ?? 120);
  const live = new Map<string, Entry>();
  let frame = 0,
    active = 0,
    bytes = 0,
    entries = 0,
    overruns = 0,
    failed = 0,
    evicted = 0,
    refused = 0;
  let previous = -1;
  function clock() {
    const value = now();
    if (!Number.isFinite(value) || value < 0 || value < previous) invalid();
    previous = value;
    return value;
  }
  let closed = false,
    advancing = false,
    lastReleaseError: unknown;

  function free(e: Entry) {
    if (!e.charged || e.running) return;
    e.charged = false;
    bytes -= e.task.bytes;
    entries--;
    try {
      e.task.dispose?.();
    } catch (error) {
      lastReleaseError = error;
    }
  }

  function retire(e: Entry, state: 'cancelled' | 'failed' = 'cancelled', error?: unknown) {
    if (live.get(e.task.key) !== e) return;
    live.delete(e.task.key);
    e.state = state;
    e.error = error;
    if (state === 'failed') failed++;
    for (const resolve of e.pins.keys()) resolve(false);
    e.pins.clear();
    for (const release of e.groups) release();
    e.groups.clear();
    e.controller.abort(error);
    free(e);
  }

  function admit(task: PreparationTask, priority: number, predicting: boolean, forecast = false): Entry | undefined {
    if (closed) throw new EgretError('PREPARATION_CLOSED');
    if (!task) invalid();
    const { key, run, dispose } = task;
    const size = count(task.bytes, 0),
      uploadBytes = count(task.uploadBytes ?? 0, 0);
    if (
      typeof key !== 'string' ||
      !key ||
      typeof run !== 'function' ||
      !Number.isFinite(priority) ||
      (dispose !== undefined && typeof dispose !== 'function')
    )
      invalid();
    if (closed) throw new EgretError('PREPARATION_CLOSED');
    const old = live.get(key);
    if (old) {
      if (old.task.bytes !== size || old.task.uploadBytes !== uploadBytes) invalid();
      old.touched = frame;
      if (predicting) {
        if (forecast) old.forecast = priority;
        else old.predicted = priority;
        if (!old.pins.size) old.priority = speculativePriority(old);
      } else old.priority = old.pins.size ? Math.max(old.priority, priority) : priority;
      return old;
    }
    if (size > maxBytes || uploadBytes > uploadLimit) return;
    if (entries >= maxEntries || size > maxBytes - bytes) {
      const victims = Array.from(live.values()).filter(
        e => !e.pins.size && !e.running && (!predicting || e.priority < priority)
      );
      victims.sort((a, b) => a.touched - b.touched || a.priority - b.priority);
      let spare = maxBytes - bytes,
        n = 0;
      for (const e of victims) {
        spare += e.task.bytes;
        n++;
        if (entries - n < maxEntries && spare >= size) break;
      }
      if (entries - n >= maxEntries || spare < size) return;
      for (let i = 0; i < n; i++) {
        const e = victims[i];
        if (!e) break;
        if (e.pins.size || live.get(e.task.key) !== e) continue;
        evicted++;
        retire(e);
      }
      // Disposal hooks can invalidate the queue or make a new request.
      if (closed || live.has(key) || entries >= maxEntries || size > maxBytes - bytes) return;
    }
    const e: Entry = {
      task: Object.freeze({ key, bytes: size, uploadBytes, run, ...(dispose ? { dispose } : {}) }),
      state: 'pending',
      controller: new CancellationController(),
      priority,
      predicted: predicting && !forecast ? priority : undefined,
      forecast: forecast ? priority : undefined,
      pins: new Map(),
      groups: new Set(),
      touched: frame,
      ran: -1,
      running: false,
      charged: true
    };
    live.set(key, e);
    entries++;
    bytes += size;
    return e;
  }

  function request(task: PreparationTask, priority = 0): PreparationTicket {
    const e = admit(task, priority, false);
    if (!e) {
      refused++;
      const error = new EgretError('PREPARATION_CAPACITY');
      return { key: task.key, state: 'failed', ready: Promise.resolve(false), error, release() {} };
    }
    let finish!: (ok: boolean) => void;
    const ready = new Promise<boolean>(resolve => {
      finish = resolve;
    });
    let released = false;
    e.pins.set(finish, priority);
    if (e.state === 'ready') finish(true);
    return {
      key: e.task.key,
      ready,
      get state() {
        return released ? 'released' : e.state;
      },
      get error() {
        return e.error;
      },
      release() {
        if (released) return;
        released = true;
        finish(false);
        if (!e.pins.delete(finish)) return;
        if (e.pins.size) {
          if (e.priority === priority) {
            e.priority = -Infinity;
            for (const remaining of e.pins.values()) e.priority = Math.max(e.priority, remaining);
          }
          return;
        }
        e.touched = frame;
        if (e.state === 'pending' && e.predicted === undefined && e.forecast === undefined) retire(e);
        else e.priority = speculativePriority(e);
      }
    };
  }
  function warmup(tasks: readonly PreparationTask[]): PreparationBatch {
    if (!Array.isArray(tasks) || tasks.length > maxEntries) invalid();
    const tickets: PreparationTicket[] = [];
    const watched = new Set<Entry>();
    let released = false;
    function detach() {
      for (const e of watched) e.groups.delete(release);
      watched.clear();
    }
    function release() {
      if (released) return;
      released = true;
      detach();
      for (const t of tickets) t.release();
    }
    function complete() {
      return !released && tickets.every(t => t.state === 'ready');
    }
    try {
      for (const task of tasks) {
        const ticket = request(task);
        tickets.push(ticket);
        const e = live.get(ticket.key);
        if (released || !e || ticket.state === 'failed') {
          ticket.release();
          release();
          break;
        }
        watched.add(e);
        e.groups.add(release);
      }
    } catch (error) {
      release();
      throw error;
    }
    Object.freeze(tickets);
    const ready = Promise.all(tickets.map(t => t.ready)).then(() => {
      detach();
      if (!complete()) {
        release();
        return false;
      }
      return true;
    });
    return {
      tickets,
      ready,
      get complete() {
        return complete();
      },
      release
    };
  }

  function forecast(hints: readonly PreparationHint[]): number {
    if (!Array.isArray(hints) || hints.length > maxEntries) invalid();
    const scores = new Map<string, { task: PreparationTask; score: number }>();
    for (const hint of hints) {
      if (!hint?.task) invalid();
      const { etaMs, leadMs, likelihood = 1, task } = hint;
      time(leadMs);
      if (!Number.isFinite(etaMs) || etaMs < 0 || !Number.isFinite(likelihood) || likelihood < 0 || likelihood > 1)
        invalid();
      if (!likelihood || etaMs > leadMs) continue;
      const score = likelihood / (1 + etaMs / leadMs);
      const best = scores.get(task.key);
      if (!best || score > best.score) scores.set(task.key, { task, score });
    }
    // Withdraw only predictions made by this path. A live consumer always wins.
    for (const e of Array.from(live.values())) {
      if (e.forecast === undefined || scores.has(e.task.key)) continue;
      e.forecast = undefined;
      if (!e.pins.size) {
        if (e.predicted === undefined && e.state === 'pending') retire(e);
        else e.priority = e.predicted ?? -1;
      }
    }
    let admitted = 0;
    for (const { task, score } of Array.from(scores.values()).sort((a, b) => b.score - a.score)) {
      if (admit(task, score, true, true)) admitted++;
      else refused++;
    }
    return admitted;
  }

  function settle(e: Entry, result: PreparationResult, error?: unknown) {
    e.running = false;
    active--;
    if (live.get(e.task.key) !== e) {
      free(e);
      return;
    }
    if (result === 'more') return;
    if (result !== true) {
      retire(e, 'failed', error ?? new EgretError('PREPARATION_INCOMPLETE'));
      return;
    }
    e.state = 'ready';
    e.touched = frame;
    for (const finish of e.pins.keys()) finish(true);
  }

  function start(e: Entry) {
    e.ran = frame;
    e.running = true;
    active++;
    try {
      const result = e.task.run(e.controller.signal);
      if (typeof result === 'boolean' || result === 'more') settle(e, result);
      else
        Promise.resolve(result).then(
          ok => settle(e, ok),
          err => settle(e, false, err)
        );
    } catch (error) {
      settle(e, false, error);
    }
  }

  function advance(spentMs = 0, loading = false): number {
    if (advancing || !Number.isFinite(spentMs) || spentMs < 0 || typeof loading !== 'boolean') invalid();
    if (closed || !live.size) return 0;
    advancing = true;
    try {
      frame++;
      const ms = loading ? loadingMs : Math.min(budgetMs, frameMs - reserveMs - spentMs);
      if (ms <= 0) return 0;
      const deadline = clock() + ms;
      if (!Number.isFinite(deadline)) invalid();
      let steps = 0,
        left = uploadLimit;
      while (!closed && steps < maxSteps && clock() < deadline) {
        let next: Entry | undefined, expired: Entry | undefined;
        for (const e of live.values()) {
          if (!e.pins.size && frame - e.touched > keep) {
            expired ??= e;
            continue;
          }
          if (e.state !== 'pending' || e.running || e.ran === frame || (e.task.uploadBytes ?? 0) > left) continue;
          if (
            !next ||
            Number(!!e.pins.size) > Number(!!next.pins.size) ||
            (!!e.pins.size === !!next.pins.size &&
              (e.priority > next.priority || (e.priority === next.priority && e.ran < next.ran)))
          )
            next = e;
        }
        if (expired && !next?.pins.size) {
          evicted++;
          retire(expired);
          steps++;
          continue;
        }
        if (!next) break;
        if (active >= maxActive) {
          if (next.pins.size) {
            for (const waiting of live.values()) {
              if (waiting.running && !waiting.pins.size) {
                retire(waiting);
                steps++;
                break;
              }
            }
          }
          break;
        }
        left -= next.task.uploadBytes ?? 0;
        start(next);
        steps++;
      }
      if (steps && clock() > deadline) overruns++;
      return steps;
    } finally {
      advancing = false;
    }
  }

  function invalidate(key?: string) {
    if (key === undefined) {
      for (const entry of Array.from(live.values())) retire(entry);
    } else {
      const entry = live.get(key);
      if (entry) retire(entry);
    }
  }
  return {
    request,
    warmup,
    forecast,
    predict(task, score = 0) {
      if (admit(task, score, true)) return true;
      refused++;
      return false;
    },
    advance,
    invalidate,
    status() {
      let pending = 0,
        pinned = 0;
      for (const e of live.values()) {
        if (e.pins.size) pinned++;
        if (e.state === 'pending') pending++;
      }
      return {
        entries,
        active,
        bytes,
        pending,
        ready: live.size - pending,
        pinned,
        failed,
        evicted,
        refused,
        overruns,
        lastReleaseError
      };
    },
    dispose() {
      if (closed) return;
      closed = true;
      invalidate();
    }
  };
}
