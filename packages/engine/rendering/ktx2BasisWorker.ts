// SPDX-License-Identifier: Apache-2.0
// Basis Universal transcoding in workers: the classic worker script, the messages between it and the page, and a
// pool that hands requests to its workers. The pool is given a function that starts a worker and returns its port, so
// nothing here names a browser object: the browser entry starts real workers from the script, and a test may start
// workers of its own. Errors carry the neutral reasons of ktx2Basis.ts.
import type { CancellationSignal } from '@egret/contracts';
import { Ktx2TranscodeError, abortedReason, checkKtx2TranscodeRequest } from './ktx2Basis.js';
import type { Ktx2CheckedTranscode, Ktx2TranscodeResult, Ktx2Transcoder } from './ktx2Basis.js';

/**
 * The classic worker script. Its first message names the transcoder script and its WebAssembly, both absolute
 * addresses: the worker loads the script with importScripts, fetches the WebAssembly and gives its bytes to the
 * module, so the module looks for nothing next to the worker. It answers `ready` or `failed` once, then one `result`
 * or `error` for each `transcode`, the levels transferred. It declares no global name: the transcoder script tests for
 * `module` and `exports` to tell a CommonJS host.
 */
export const BASIS_WORKER_SOURCE = `(function () {
  'use strict';
  var basis = null;
  var started = false;
  function text(error) {
    try {
      if (error && typeof error.message === 'string' && error.message !== '')
        return String(error.name || 'Error') + ': ' + error.message;
      return String(error);
    } catch (ignored) {
      return 'an error that could not be read';
    }
  }
  function flag(value) {
    return value === true || value === 1;
  }
  function refusal(id, reason, message) {
    return { type: 'error', id: id, reason: reason, message: message };
  }
  async function start(data) {
    try {
      importScripts(data.transcoderUrl);
    } catch (error) {
      self.postMessage({ type: 'failed', stage: 'script', message: text(error) });
      return;
    }
    var factory = self.BASIS;
    if (typeof factory !== 'function') {
      self.postMessage({ type: 'failed', stage: 'script', message: 'the script defines no BASIS function' });
      return;
    }
    var wasm;
    try {
      var response = await fetch(data.wasmUrl);
      if (!response.ok) throw new Error('HTTP status ' + response.status);
      wasm = new Uint8Array(await response.arrayBuffer());
    } catch (error) {
      self.postMessage({ type: 'failed', stage: 'wasm', message: text(error) });
      return;
    }
    try {
      var instance = await factory({ wasmBinary: wasm });
      instance.initializeBasis();
      basis = instance;
    } catch (error) {
      self.postMessage({ type: 'failed', stage: 'module', message: text(error) });
      return;
    }
    self.postMessage({ type: 'ready' });
  }
  function run(data) {
    var file = new basis.KTX2File(new Uint8Array(data.file));
    try {
      if (!file.isValid()) return refusal(data.id, 'rejected', 'the transcoder rejected the file');
      var hasAlpha = flag(file.getHasAlpha());
      if (!file.startTranscoding()) return refusal(data.id, 'start', 'transcoding could not start');
      var levels = [];
      for (var level = data.firstLevel; level < data.firstLevel + data.levelCount; level++) {
        var size = file.getImageTranscodedSizeInBytes(level, 0, 0, data.format);
        if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0)
          return refusal(data.id, 'output', 'level ' + level + ' has no transcoded size');
        var pixels = new Uint8Array(size);
        if (!file.transcodeImage(pixels, level, 0, 0, data.format, 0, -1, -1))
          return refusal(data.id, 'level', 'level ' + level + ' could not be transcoded');
        levels.push(pixels.buffer);
      }
      return { type: 'result', id: data.id, hasAlpha: hasAlpha, levels: levels };
    } finally {
      file.close();
      file.delete();
    }
  }
  function transcode(data) {
    var reply;
    try {
      reply = run(data);
    } catch (error) {
      reply = refusal(data.id, 'module', text(error));
    }
    if (reply.type === 'result') self.postMessage(reply, reply.levels);
    else self.postMessage(reply);
  }
  self.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'init' && !started) {
      started = true;
      start(data);
    } else if (data.type === 'transcode' && basis !== null) transcode(data);
  });
})();
`;

/** The first message to a worker: where its transcoder script and WebAssembly are. */
export function basisWorkerInit(transcoderUrl: string, wasmUrl: string): { readonly message: object } {
  return { message: { type: 'init', transcoderUrl, wasmUrl } };
}
/** The message for one request, with a copy of its file that is transferred, so the caller's file stays whole. */
export function basisWorkerJob(
  id: number,
  request: Ktx2CheckedTranscode
): { readonly message: object; readonly transfer: ArrayBuffer[] } {
  const file = request.file.slice().buffer;
  return {
    message: {
      type: 'transcode',
      id,
      file,
      format: request.format,
      firstLevel: request.firstLevel,
      levelCount: request.levelCount
    },
    transfer: [file]
  };
}

/** What a worker says, once read and checked. */
export type BasisWorkerReply =
  | { readonly type: 'ready' }
  | { readonly type: 'failed'; readonly stage: 'script' | 'wasm' | 'module'; readonly message: string }
  | {
      readonly type: 'result';
      readonly id: number;
      readonly hasAlpha: boolean;
      readonly levels: readonly ArrayBuffer[];
    }
  | {
      readonly type: 'error';
      readonly id: number;
      readonly reason: 'rejected' | 'start' | 'level' | 'module' | 'output';
      readonly message: string;
    };
const STAGES: readonly string[] = ['script', 'wasm', 'module'];
const WORK_REASONS: readonly string[] = ['rejected', 'start', 'level', 'module', 'output'];
function protocol(message: string): never {
  throw new Ktx2TranscodeError('worker', 'the worker answered ' + message);
}
function own(data: object, key: string): unknown {
  return Object.getOwnPropertyDescriptor(data, key)?.value;
}

/** Reads a message from a worker, refusing one this protocol does not have. */
export function readBasisWorkerReply(data: unknown): BasisWorkerReply {
  if (typeof data !== 'object' || data === null) protocol('with no message');
  const type = own(data, 'type');
  if (type === 'ready') return { type };
  if (type === 'failed') {
    const stage = own(data, 'stage'),
      message = own(data, 'message');
    if (typeof stage !== 'string' || !STAGES.includes(stage) || typeof message !== 'string')
      protocol('a failure it did not name');
    return { type, stage: stage as 'script' | 'wasm' | 'module', message };
  }
  const id = own(data, 'id');
  if (typeof id !== 'number' || !Number.isSafeInteger(id)) protocol('with no request');
  if (type === 'result') {
    const hasAlpha = own(data, 'hasAlpha'),
      levels = own(data, 'levels');
    if (typeof hasAlpha !== 'boolean' || !Array.isArray(levels) || !levels.every(level => level instanceof ArrayBuffer))
      protocol('a result without its levels');
    return { type, id, hasAlpha, levels: levels as ArrayBuffer[] };
  }
  if (type === 'error') {
    const reason = own(data, 'reason'),
      message = own(data, 'message');
    if (typeof reason !== 'string' || !WORK_REASONS.includes(reason) || typeof message !== 'string')
      protocol('an error it did not name');
    return { type, id, reason: reason as 'rejected' | 'start' | 'level' | 'module' | 'output', message };
  }
  return protocol('a message this protocol does not have');
}

/** A started worker, as the pool uses it. */
export interface BasisWorkerPort {
  post(message: object, transfer: readonly ArrayBuffer[]): void;
  terminate(): void;
}
/** Where a started worker sends what it says and how it failed. */
export interface BasisWorkerEvents {
  message(data: unknown): void;
  error(cause: unknown): void;
}
/** How a pool starts its workers and where they find the transcoder. */
export interface BasisWorkerPoolOptions {
  /** Starts one worker running BASIS_WORKER_SOURCE. It may throw when no worker can be started. */
  readonly start: (events: BasisWorkerEvents) => BasisWorkerPort;
  readonly transcoderUrl: string;
  readonly wasmUrl: string;
  /** The most workers that run at once. */
  readonly workers: number;
}

interface Job {
  readonly id: number;
  readonly request: Ktx2CheckedTranscode;
  readonly signal: CancellationSignal | undefined;
  readonly resolve: (result: Ktx2TranscodeResult) => void;
  readonly reject: (reason: unknown) => void;
  readonly abort: () => void;
  /** Set when the signal aborts while a worker has the request. */
  aborted: { readonly reason: unknown } | undefined;
}
interface Slot {
  port: BasisWorkerPort | undefined;
  state: 'starting' | 'idle' | 'busy' | 'ended';
  job: Job | undefined;
}

/**
 * A transcoder that hands each request to one of at most `workers` workers, started when requests wait for one. A
 * request waits in order until a worker is ready. A worker that cannot load refuses what waits; the next request
 * starts a new worker. A worker that fails refuses the request it has.
 */
export function createBasisWorkerPool(options: BasisWorkerPoolOptions): Ktx2Transcoder {
  const { start, transcoderUrl, wasmUrl, workers } = options;
  const slots: Slot[] = [],
    queue: Job[] = [];
  let closed = false,
    nextId = 1;

  const detach = (job: Job): void => {
    try {
      job.signal?.removeEventListener('abort', job.abort);
    } catch {
      // A signal that refuses to let go of its listener keeps it; the listener ignores a settled request.
    }
  };
  const settle = (job: Job, failure: { readonly cause: unknown } | undefined, result?: Ktx2TranscodeResult): void => {
    detach(job);
    if (job.aborted !== undefined) job.reject(job.aborted.reason);
    else if (failure !== undefined) job.reject(failure.cause);
    else job.resolve(result!);
  };
  const end = (slot: Slot, cause: unknown): void => {
    if (slot.state === 'ended') return;
    const wasStarting = slot.state === 'starting';
    slot.state = 'ended';
    const index = slots.indexOf(slot);
    if (index >= 0) slots.splice(index, 1);
    try {
      slot.port?.terminate();
    } catch {
      // The worker is dropped either way.
    }
    const job = slot.job;
    slot.job = undefined;
    if (job !== undefined) settle(job, { cause });
    // A worker that could not load leaves what waits with nothing to wait for: it is refused, and the next request
    // starts a new worker.
    if (wasStarting) for (const waiting of queue.splice(0)) settle(waiting, { cause });
    pump();
  };
  const finish = (slot: Slot, reply: BasisWorkerReply): void => {
    const job = slot.job!;
    slot.job = undefined;
    slot.state = 'idle';
    if (reply.type === 'error') settle(job, { cause: new Ktx2TranscodeError(reply.reason, reply.message) });
    else if (reply.type === 'result') {
      if (reply.levels.length !== job.request.levelCount)
        settle(job, { cause: new Ktx2TranscodeError('output', 'the worker returned another number of levels') });
      else
        settle(
          job,
          undefined,
          Object.freeze({
            width: job.request.width,
            height: job.request.height,
            hasAlpha: reply.hasAlpha,
            levels: Object.freeze(reply.levels.map(level => new Uint8Array(level)))
          })
        );
    }
    pump();
  };
  const receive = (slot: Slot, data: unknown): void => {
    if (slot.state === 'ended' || closed) return;
    let reply: BasisWorkerReply;
    try {
      reply = readBasisWorkerReply(data);
      if ((reply.type === 'ready' || reply.type === 'failed') !== (slot.state === 'starting')) protocol('out of turn');
      if ((reply.type === 'result' || reply.type === 'error') && reply.id !== slot.job?.id)
        protocol('for another request');
    } catch (cause) {
      end(slot, cause);
      return;
    }
    if (reply.type === 'ready') {
      slot.state = 'idle';
      pump();
    } else if (reply.type === 'failed')
      end(
        slot,
        new Ktx2TranscodeError('load', 'the worker could not load the transcoder ' + reply.stage + ': ' + reply.message)
      );
    else finish(slot, reply);
  };
  const launch = (): void => {
    const slot: Slot = { port: undefined, state: 'starting', job: undefined };
    slots.push(slot);
    try {
      const port = start({
        message: data => receive(slot, data),
        error: cause => {
          if (slot.state === 'ended' || closed) return;
          end(
            slot,
            new Ktx2TranscodeError(slot.state === 'starting' ? 'load' : 'worker', 'the worker failed', { cause })
          );
        }
      });
      slot.port = port;
      // A worker that failed, or a pool closed, while the worker was being started is let go at once.
      if (slot.state === 'ended') {
        port.terminate();
        return;
      }
      port.post(basisWorkerInit(transcoderUrl, wasmUrl).message, []);
    } catch (cause) {
      end(slot, new Ktx2TranscodeError('load', 'the worker could not be started', { cause }));
    }
  };
  const pump = (): void => {
    if (closed) return;
    for (const slot of slots) {
      if (queue.length === 0) break;
      if (slot.state !== 'idle') continue;
      const job = queue.shift()!;
      slot.state = 'busy';
      slot.job = job;
      try {
        const sent = basisWorkerJob(job.id, job.request);
        slot.port!.post(sent.message, sent.transfer);
      } catch (cause) {
        end(slot, new Ktx2TranscodeError('worker', 'the request could not be sent to the worker', { cause }));
        return;
      }
    }
    let starting = slots.filter(slot => slot.state === 'starting').length;
    while (queue.length > starting && slots.length < workers) {
      launch();
      starting++;
    }
  };

  const transcoder: Ktx2Transcoder = {
    transcode(request, signal) {
      return new Promise<Ktx2TranscodeResult>((resolve, reject) => {
        if (closed) throw new Ktx2TranscodeError('closed', 'the transcoder was closed');
        const before = abortedReason(signal);
        if (before !== undefined) throw before.reason;
        const checked = checkKtx2TranscodeRequest(request);
        const job: Job = {
          id: nextId++,
          request: checked,
          signal,
          resolve,
          reject,
          aborted: undefined,
          abort: () => {
            let state: { readonly reason: unknown } | undefined;
            try {
              state = abortedReason(signal) ?? { reason: undefined };
            } catch (cause) {
              state = { reason: cause };
            }
            const waiting = queue.indexOf(job);
            if (waiting >= 0) {
              // Withdrawn before any worker had it.
              queue.splice(waiting, 1);
              job.aborted = state;
              settle(job, undefined);
            } else if (slots.some(slot => slot.job === job)) job.aborted ??= state;
          }
        };
        signal?.addEventListener('abort', job.abort, { once: true });
        queue.push(job);
        pump();
      });
    },
    close() {
      if (closed) return;
      closed = true;
      const refused = new Ktx2TranscodeError('closed', 'the transcoder was closed');
      for (const slot of slots.splice(0)) {
        slot.state = 'ended';
        try {
          slot.port?.terminate();
        } catch {
          // The worker is dropped either way.
        }
        if (slot.job !== undefined) settle(slot.job, { cause: refused });
        slot.job = undefined;
      }
      for (const job of queue.splice(0)) settle(job, { cause: refused });
    }
  };
  return Object.freeze(transcoder);
}
