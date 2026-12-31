// SPDX-License-Identifier: Apache-2.0
import type { CancellationSignal } from '@egret/contracts';
import { EgretError } from '@egret/runtime';

type MessageListener = (event: { readonly data: unknown }) => void;
type ErrorListener = (event: { readonly error?: unknown; readonly message?: string; preventDefault?(): void }) => void;

/** The part of a dedicated Worker that a preparation pool owns. */
export interface PreparationWorker {
  postMessage(message: unknown, transfer: ArrayBuffer[]): void;
  addEventListener(type: 'message', listener: MessageListener): void;
  addEventListener(type: 'error' | 'messageerror', listener: ErrorListener): void;
  removeEventListener(type: 'message', listener: MessageListener): void;
  removeEventListener(type: 'error' | 'messageerror', listener: ErrorListener): void;
  terminate(): void;
}

/** Factory for dedicated workers and limits for the requests they serve. */
export interface PreparationWorkersOptions {
  /** Make a fresh worker that sends exactly one reply per message. No greeting or progress messages. */
  readonly createWorker: () => PreparationWorker;
  /** Maximum simultaneous requests. Defaults to one. */
  readonly concurrency?: number;
  /** Waiting requests in addition to those in flight. Defaults to 32. Zero refuses to wait. */
  readonly maxQueued?: number;
  /** Keep a worker after a successful reply. Set to false for scripts that exit after one message. */
  readonly reuse?: boolean;
  /** Deadline per dispatch in milliseconds. Zero (the default) disables the deadline. */
  readonly timeoutMs?: number;
  /** Required for a deadline. Return a function that cancels the scheduled callback. */
  readonly schedule?: (callback: () => void, delayMs: number) => () => void;
}

/** Cancelling a waiting request withdraws it. Cancelling one in flight also terminates its worker. */
export interface PreparationWorkerRunOptions {
  /** Higher priorities go first among waiting requests. Equal priorities go in arrival order. Defaults to zero. */
  readonly priority?: number;
  readonly signal?: CancellationSignal;
  /** These buffers pass to the worker only when dispatched. Keep the message and its buffers intact until then. */
  readonly transfer?: readonly ArrayBuffer[];
}

/** A pool owns its workers until closed. Each worker serves at most one request at a time. */
export interface PreparationWorkers<Request = unknown, Reply = unknown> {
  readonly active: number;
  readonly queued: number;
  readonly closed: boolean;
  /** Send the message as given. The worker's reply is returned as given, including any application-level error. */
  run(message: Request, options?: PreparationWorkerRunOptions): Promise<Reply>;
  /** Reject all outstanding work, terminate every worker and stop accepting new work. Safe to call again. */
  close(): void;
}

function cleanup(release: () => void): void {
  try {
    release();
  } catch {
    // A broken host must not keep the remaining workers, listeners or deadlines alive.
  }
}

/**
 * Start workers on demand. Each worker handles one request at a time. A failed, cancelled or timed-out request
 * retires its worker so that a late reply cannot reach a later request. Never retry a transferred input.
 */
export function createPreparationWorkers<Request = unknown, Reply = unknown>(
  options: PreparationWorkersOptions
): PreparationWorkers<Request, Reply> {
  if (!options || typeof options !== 'object') throw new EgretError('PREPARATION_WORKER_INVALID');
  const { createWorker, concurrency = 1, maxQueued = 32, reuse = true, timeoutMs = 0, schedule } = options;
  if (
    typeof createWorker !== 'function' ||
    !Number.isSafeInteger(concurrency) ||
    concurrency < 1 ||
    !Number.isSafeInteger(maxQueued) ||
    maxQueued < 0 ||
    typeof reuse !== 'boolean' ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 0 ||
    (timeoutMs > 0 && typeof schedule !== 'function')
  )
    throw new EgretError('PREPARATION_WORKER_INVALID');

  interface Job {
    readonly message: Request;
    readonly transfer: ArrayBuffer[];
    readonly priority: number;
    readonly signal: CancellationSignal | undefined;
    readonly abort: () => void;
    readonly resolve: (reply: Reply) => void;
    readonly reject: (cause: unknown) => void;
    slot?: Slot;
    cancelTimer?: () => void;
    done: boolean;
  }
  interface Slot {
    readonly worker: PreparationWorker;
    readonly message: MessageListener;
    readonly error: ErrorListener;
    job: Job | undefined;
  }

  const queue: Job[] = [];
  const running = new Set<Job>();
  const idle = new Set<Slot>();
  const owned = new WeakSet<PreparationWorker>();
  let closed = false,
    pumping = false;

  function retire(slot: Slot): void {
    idle.delete(slot);
    const { worker, message, error } = slot;
    cleanup(() => worker.removeEventListener('message', message));
    cleanup(() => worker.removeEventListener('error', error));
    cleanup(() => worker.removeEventListener('messageerror', error));
    cleanup(() => worker.terminate());
  }

  function finish(job: Job, result: { reply: Reply } | { error: unknown }): void {
    if (job.done) return;
    job.done = true;
    if (!running.delete(job)) {
      const index = queue.indexOf(job);
      if (index >= 0) queue.splice(index, 1);
    }
    const slot = job.slot;
    if (slot) {
      slot.job = undefined;
      if (reuse && !closed && 'reply' in result) idle.add(slot);
      else retire(slot);
    }
    if (job.cancelTimer) cleanup(job.cancelTimer);
    cleanup(() => job.signal?.removeEventListener('abort', job.abort));
    if ('error' in result) job.reject(result.error);
    else job.resolve(result.reply);
    pump();
  }

  function connect(worker: PreparationWorker): Slot {
    const slot: Slot = {
      worker,
      job: undefined,
      message(event) {
        if (slot.job) finish(slot.job, { reply: event.data as Reply });
        else if (idle.has(slot)) retire(slot);
      },
      error(event) {
        cleanup(() => event.preventDefault?.());
        if (slot.job) {
          const cause = event.error ?? (event.message ? new Error(event.message) : event);
          finish(slot.job, { error: new EgretError('PREPARATION_WORKER_FAILED', { cause }) });
        } else if (idle.has(slot)) retire(slot);
      }
    };
    try {
      if (typeof worker.terminate !== 'function' || typeof worker.removeEventListener !== 'function')
        throw new TypeError('Expected a dedicated worker');
      worker.addEventListener('message', slot.message);
      worker.addEventListener('error', slot.error);
      worker.addEventListener('messageerror', slot.error);
      return slot;
    } catch (cause) {
      retire(slot);
      throw cause;
    }
  }

  function dispatch(job: Job): void {
    running.add(job);
    try {
      let slot = idle.values().next().value;
      if (slot) idle.delete(slot);
      else {
        const worker = createWorker();
        // A factory must not give two requests the same worker, or return one already retired.
        if (!worker || owned.has(worker)) throw new TypeError('Expected a fresh worker');
        owned.add(worker);
        if (job.done) {
          cleanup(() => worker.terminate());
          return;
        }
        // Attach the job only after registration: even the host's last listener addition could cancel it.
        slot = connect(worker);
        if (job.done) {
          retire(slot);
          return;
        }
      }
      job.slot = slot;
      slot.job = job;
      if (timeoutMs > 0 && schedule) {
        const cancel = schedule(() => finish(job, { error: new EgretError('PREPARATION_WORKER_TIMEOUT') }), timeoutMs);
        if (typeof cancel !== 'function') throw new TypeError('Expected a deadline cancellation function');
        if (job.done) {
          cleanup(cancel);
          return;
        }
        job.cancelTimer = cancel;
      }
      slot.worker.postMessage(job.message, job.transfer);
    } catch (cause) {
      finish(job, { error: new EgretError('PREPARATION_WORKER_FAILED', { cause }) });
    }
  }

  function pump(): void {
    if (pumping || closed) return;
    pumping = true;
    try {
      // A factory or postMessage can fail synchronously. Keep draining without recursing into another dispatch.
      while (!closed && queue.length && running.size < concurrency) {
        const next = queue.shift();
        if (next) dispatch(next);
      }
    } finally {
      pumping = false;
    }
  }

  return {
    get active() {
      return running.size;
    },
    get queued() {
      return queue.length;
    },
    get closed() {
      return closed;
    },
    run(message, runOptions = {}) {
      return new Promise<Reply>((resolve, reject) => {
        if (closed) throw new EgretError('PREPARATION_WORKER_CLOSED');
        const { signal, priority = 0, transfer = [] } = runOptions;
        if (!Number.isFinite(priority) || !Array.isArray(transfer)) throw new EgretError('PREPARATION_WORKER_INVALID');
        if (signal?.aborted) throw signal.reason;
        const job: Job = {
          message,
          priority,
          transfer: [...transfer],
          signal,
          resolve,
          reject,
          done: false,
          abort() {
            if (job.done) return;
            let reason: unknown;
            try {
              reason = signal?.reason;
            } catch (error) {
              reason = error;
            }
            finish(job, { error: reason });
          }
        };
        try {
          signal?.addEventListener('abort', job.abort, { once: true });
          if (job.done) {
            cleanup(() => signal?.removeEventListener('abort', job.abort));
            return;
          }
          if (signal?.aborted) return job.abort();
          if (job.done) return;
          if (closed) throw new EgretError('PREPARATION_WORKER_CLOSED');
          if (running.size + queue.length >= concurrency + maxQueued) throw new EgretError('PREPARATION_WORKER_FULL');
          const before = queue.findIndex(other => other.priority < priority);
          if (before < 0) queue.push(job);
          else queue.splice(before, 0, job);
          pump();
        } catch (error) {
          finish(job, { error });
        }
      });
    },
    close() {
      if (closed) return;
      closed = true;
      const error = new EgretError('PREPARATION_WORKER_CLOSED');
      for (const job of queue.splice(0)) finish(job, { error });
      for (const job of running) finish(job, { error });
      for (const slot of idle) retire(slot);
    }
  };
}
