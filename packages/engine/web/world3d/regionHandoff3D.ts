// SPDX-License-Identifier: Apache-2.0
import { World3DError } from '../../rendering/world3d/core3D.js';
import { createRegionStream3D } from './regionStream3D.js';
import type { StreamFocus3D, StreamRegion3D } from './regionStream3D.js';

type Phase = 'prepare' | 'timeout' | 'attach' | 'discard' | 'detach';

/** Region selection, asynchronous preparation and ownership callbacks for one scene. */
export interface RegionHandoffOptions3D<Data, Handle> {
  readonly radius?: number;
  readonly aheadSeconds?: number;
  readonly maxRegions?: number;
  /** Current preparations plus results waiting for attachment. Defaults to 3, at most 64. */
  readonly maxPending?: number;
  /** Checked on pump and on completion, without a timer. Defaults to 30000 ms. */
  readonly timeoutMs?: number;
  readonly now?: () => number;
  /** Observe cancellation and clean up partial work on rejection. Late results go to discard. */
  readonly prepare: (id: string, signal: AbortSignal) => Data | Promise<Data>;
  /** Synchronous. Take ownership of data on success. On failure throw and leave previous usable. */
  readonly attach: (id: string, data: Data, previous: Handle | undefined) => Handle;
  /** Release a published handle. Returning the previous handle from attach keeps it alive. */
  readonly detach: (id: string, handle: Handle) => void;
  /** Release data never accepted by attach. Omit for garbage-collected values. */
  readonly discard?: (id: string, data: Data) => void;
  readonly onError?: (id: string, cause: unknown, phase: Phase) => void;
}

/** Limits on starting preparations and attaching their results during one pump. */
export interface RegionHandoffBudget3D {
  /** Defaults to maxPending. */
  readonly maxStarts?: number;
  /** Number of attachment attempts, including failures. Defaults to 1. */
  readonly maxCommits?: number;
  /** Soft limit across both kinds of work, checked between callbacks. Defaults to 2 ms. */
  readonly budgetMs?: number;
}

/** A local queue for preparing, replacing and releasing the regions near a moving focus. */
export interface RegionHandoff3D<Handle> {
  /** Use stable logical IDs. Selection and priority follow the region stream. No byte accounting. */
  focus(regions: readonly StreamRegion3D[], player: StreamFocus3D): void;
  /** Prepare a fresh version of a selected ID. Keep the published handle until replacement succeeds. */
  invalidate(id: string): boolean;
  /** Attach ready results in launch order, then start preparations. Even sync data waits for a later pump. */
  pump(budget?: RegionHandoffBudget3D): { starts: number; commits: number };
  /** Borrow until replacement, departure or disposal. */
  get(id: string): Handle | undefined;
  /** Active counts published handles, including those being refreshed. */
  stats(): { wanted: number; queued: number; pending: number; ready: number; failed: number; active: number };
  /** Cancel preparations and release published handles. Does not await external producers or cleanup. */
  dispose(): void;
}

interface Job {
  id: string;
  key: string;
  expire?: (time: number) => void;
  failed?: 'attach' | 'timeout';
}

/** Budget asynchronous region preparation separately from publishing replacements into a scene. */
export function createRegionHandoff3D<Data, Handle>(
  options: RegionHandoffOptions3D<Data, Handle>
): RegionHandoff3D<Handle> {
  const invalid = (detail = 'region handoff') => new World3DError('WORLD3D_INPUT_INVALID', detail);
  if (!options) throw invalid();
  const {
    prepare,
    attach,
    detach,
    discard,
    onError,
    maxPending = 3,
    timeoutMs = 30000,
    now = () => performance.now()
  } = options;
  if (
    !Number.isInteger(maxPending) ||
    typeof prepare !== 'function' ||
    typeof attach !== 'function' ||
    typeof detach !== 'function' ||
    typeof now !== 'function' ||
    (discard !== undefined && typeof discard !== 'function') ||
    (onError !== undefined && typeof onError !== 'function') ||
    !Number.isFinite(timeoutMs) ||
    timeoutMs <= 0
  )
    throw invalid();
  if (Object.prototype.toString.call(attach) === '[object AsyncFunction]')
    throw invalid('region attach must be synchronous');

  type Slot = { region: StreamRegion3D; job: Job };
  type Packet = { job: Job; data?: Data };
  let slots = new Map<string, Slot>();
  let player: StreamFocus3D = { x: 0, z: 0 };
  let version = 0,
    closed = false,
    pumping = false;
  const staged = new Set<Job>();
  const active = new Map<string, Handle>();
  const open = () => {
    if (closed) throw new World3DError('WORLD3D_DISPOSED', 'region handoff');
  };
  function report(id: string, cause: unknown, phase: Phase): void {
    try {
      const task: unknown = onError?.(id, cause, phase);
      if (task) void Promise.resolve(task).catch(() => {});
    } catch {
      // Diagnostics must not prevent release of other results.
    }
  }
  function release(id: string, phase: 'detach' | 'discard', cleanup: () => unknown): void {
    try {
      const task = cleanup();
      if (task) void Promise.resolve(task).catch(error => report(id, error, phase));
    } catch (error) {
      report(id, error, phase);
    }
  }
  const drop = (id: string, data: Data) => release(id, 'discard', () => discard?.(id, data));
  const remove = (id: string, handle: Handle) => release(id, 'detach', () => detach(id, handle));
  const lookup = (key: string) => slots.get(key.slice(key.indexOf(':') + 1))?.job;

  const stream = createRegionStream3D<Packet>({
    ...(options.radius !== undefined && { radius: options.radius }),
    ...(options.aheadSeconds !== undefined && { aheadSeconds: options.aheadSeconds }),
    ...(options.maxRegions !== undefined && { maxRegions: options.maxRegions }),
    concurrency: maxPending,
    stepsPerFrame: 1,
    now,
    load(key, { signal }) {
      const job = lookup(key)!;
      const { id } = job;
      const deadline = now() + timeoutMs;
      staged.add(job);
      // Settle the stream's promise even when a cancelled producer never responds.
      // An external worker ignoring its signal can still run beyond maxPending.
      return new Promise<Packet>((resolve, reject) => {
        function finish(): void {
          signal.removeEventListener('abort', abort);
          delete job.expire;
        }
        function fail(error: unknown): void {
          // The stream aborts failed attempts after updating their status.
          // Until then a synchronous throw still consumes a pending slot.
          delete job.expire;
          reject(error);
        }
        function abort(): void {
          finish();
          staged.delete(job);
          reject(signal.reason);
        }
        job.expire = time => {
          if (time < deadline) return;
          job.failed = 'timeout';
          fail(new World3DError('WORLD3D_RESOURCE_FAILED', 'region preparation timed out'));
        };
        signal.addEventListener('abort', abort);
        try {
          void Promise.resolve(prepare(id, signal)).then(data => {
            try {
              job.expire?.(now());
            } catch (error) {
              fail(error);
            }
            if (!job.expire) return drop(id, data);
            finish();
            resolve({ job, data });
          }, fail);
        } catch (error) {
          fail(error);
        }
      });
    },
    dispose(packet) {
      if (staged.delete(packet.job)) drop(packet.job.id, packet.data as Data);
    },
    onError(key, cause) {
      const job = lookup(key);
      if (job?.key === key) report(job.id, cause, job.failed ?? 'prepare');
    }
  });

  function selected(id: string): Job | undefined {
    // During abort or discard, slots still includes out-of-range candidates.
    // Only the stream knows which of their requests survived the new focus.
    const job = slots.get(id)?.job;
    return job && stream.status(job.key) !== 'absent' ? job : undefined;
  }

  function select(regions: readonly StreamRegion3D[], focus: StreamFocus3D, renew?: string): void {
    open();
    const next = new Map<string, Slot>();
    const candidates = regions.map(source => {
      const region = { ...source };
      const { id } = region;
      if (typeof id !== 'string' || !id || next.has(id)) throw invalid();
      const job = (id === renew ? undefined : selected(id)) ?? { id, key: ++version + ':' + id };
      next.set(id, { region, job });
      return { ...region, id: job.key };
    });
    // The stream validates before changing its focus. Cancellation hooks may
    // reenter with a newer selection, which must win over this one.
    const old = slots,
      before = player;
    player = { ...focus };
    slots = next;
    try {
      stream.focus(candidates, player);
    } catch (error) {
      slots = old;
      player = before;
      throw error;
    }
    if (slots !== next || closed) return;
    for (const [id, { job }] of next) if (stream.status(job.key) === 'absent') next.delete(id);
    for (const [id, handle] of active) {
      if (slots.has(id)) continue;
      active.delete(id);
      remove(id, handle);
    }
  }

  function publish(packet: Packet): void {
    const { job, data } = packet;
    const { id } = job;
    // Relinquish the packet before calling user code. An attach hook may
    // invalidate this very request or dispose the entire scene.
    staged.delete(job);
    delete packet.data;
    const previous = active.get(id);
    const hadPrevious = active.has(id);
    let handle: Handle;
    try {
      handle = attach(id, data as Data, previous);
      if (typeof (handle as { then?: unknown } | null)?.then === 'function') {
        // A regular function can still return a promise. Never publish it or
        // dispose its input while it might still be producing a handle.
        job.failed = 'attach';
        void Promise.resolve(handle).then(
          late => {
            if (hadPrevious && Object.is(late, previous)) return;
            if (active.has(id) && Object.is(late, active.get(id))) return;
            remove(id, late as Handle);
          },
          () => drop(id, data as Data)
        );
        report(id, invalid('region attach must be synchronous'), 'attach');
        return;
      }
    } catch (error) {
      job.failed = 'attach';
      drop(id, data as Data);
      report(id, error, 'attach');
      return;
    }
    const reused = hadPrevious && Object.is(handle, previous);
    if (slots.get(id)?.job !== job) {
      if (!reused) remove(id, handle);
      return;
    }
    active.set(id, handle);
    if (hadPrevious && !reused) remove(id, previous as Handle);
  }

  return {
    focus: (regions, focus) => select(regions, focus),
    invalidate(id) {
      open();
      if (!selected(id)) return false;
      select(
        Array.from(slots.values(), slot => slot.region),
        player,
        id
      );
      return true;
    },
    pump({ maxStarts = maxPending, maxCommits = 1, budgetMs = 2 } = {}) {
      open();
      if (
        pumping ||
        !Number.isSafeInteger(maxStarts) ||
        maxStarts < 0 ||
        !Number.isSafeInteger(maxCommits) ||
        maxCommits < 0 ||
        typeof budgetMs !== 'number' ||
        !(budgetMs >= 0)
      )
        throw invalid();
      const before = now();
      let starts = 0,
        commits = 0;
      pumping = true;
      try {
        for (const job of staged) job.expire?.(before);
        for (const job of staged) {
          if (commits >= maxCommits || now() - before >= budgetMs) break;
          const packet = stream.get(job.key);
          if (!packet) continue;
          commits++;
          publish(packet);
        }
        while (!closed && starts < maxStarts && staged.size < maxPending && now() - before < budgetMs) {
          if (!stream.pump()) break;
          starts++;
        }
      } finally {
        pumping = false;
      }
      return { starts, commits };
    },
    get: id => active.get(id),
    stats() {
      let queued = 0,
        pending = 0,
        ready = 0,
        failed = 0;
      for (const { job } of slots.values()) {
        const status = stream.status(job.key);
        if (status === 'absent') continue;
        if (job.failed || status === 'failed') failed++;
        else if (status === 'queued') queued++;
        else if (status === 'loading') pending++;
        else if (staged.has(job)) ready++;
      }
      return { wanted: stream.size, queued, pending, ready, failed, active: active.size };
    },
    dispose() {
      if (closed) return;
      closed = true;
      slots.clear();
      stream.dispose();
      for (const [id, handle] of active) {
        active.delete(id);
        remove(id, handle);
      }
    }
  };
}
