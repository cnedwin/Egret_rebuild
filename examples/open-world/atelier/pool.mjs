// SPDX-License-Identifier: Apache-2.0
import { atelierRevision, writeIdentity } from './identity.mjs';

// A lease looks like a single-use worker to the stream. Only the pool may
// return a physical worker to the idle list or accept a transfer into the LRU.
export const portraitLease = Symbol('portrait lease');

export function portraitPriority(a, b) {
  return (
    b.visible - a.visible ||
    Number(!!a.job?.demoting) - Number(!!b.job?.demoting) ||
    b.focus - a.focus ||
    a.distance - b.distance
  );
}
const foreground = { visible: true, focus: false, distance: 0 };

function keyOf({ recipe, quality, powerOfTwo = false, prepareBody = false, prepareOutfit = false }) {
  return JSON.stringify([atelierRevision, writeIdentity(recipe), quality, powerOfTwo, prepareBody, prepareOutfit]);
}

// Prepared portraits consist of records, arrays and numeric views. Count the
// whole backing store once even for overlapping subarrays. A shared or detached
// backing store is not an independent snapshot. Native players need no DOM
// structuredClone implementation.
function byteCost(value, seen = new Set()) {
  if (value === null || typeof value !== 'object') return 0;
  if (ArrayBuffer.isView(value)) value = value.buffer;
  if (seen.has(value)) return 0;
  seen.add(value);
  if (value instanceof ArrayBuffer) {
    if (value.detached) throw TypeError('Detached portrait buffer');
    return value.byteLength;
  }
  if (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
    throw TypeError('Invalid portrait data');
  let bytes = 0;
  for (const v of Object.values(value)) bytes += byteCost(v, seen);
  return bytes;
}

function snapshot(value, copies = new Map()) {
  if (value === null || typeof value !== 'object') return value;
  if (copies.has(value)) return copies.get(value);
  let out;
  if (ArrayBuffer.isView(value)) {
    const length = value instanceof DataView ? value.byteLength : value.length;
    out = new value.constructor(snapshot(value.buffer, copies), value.byteOffset, length);
  } else if (value instanceof ArrayBuffer) out = value.slice(0);
  else {
    out = Array.isArray(value) ? [] : {};
    copies.set(value, out);
    for (const key of Object.keys(value)) out[key] = snapshot(value[key], copies);
    return out;
  }
  copies.set(value, out);
  return out;
}

export function createPortraitPool({ worker, maxWorkers = 1, maxQueued = 32, cacheBytes = 0 }) {
  if (typeof worker !== 'function') throw TypeError('Expected portrait worker factory');
  if (!Number.isSafeInteger(maxWorkers) || maxWorkers < 1) throw RangeError('Portrait worker count');
  for (const n of [cacheBytes, maxQueued]) if (!Number.isSafeInteger(n) || n < 0) throw RangeError('Portrait budget');
  const idle = [],
    running = new Set(),
    waiting = new Set(),
    cache = new Map();
  const stats = {
    workersCreated: 0,
    generated: 0,
    hits: 0,
    misses: 0,
    evictions: 0,
    bytes: 0,
    peakBytes: 0,
    cancelled: 0,
    failed: 0
  };
  let closed = false,
    pumping = false,
    lastReleaseError;

  function forget(key) {
    const old = cache.get(key);
    if (old) {
      stats.bytes -= old.bytes;
      cache.delete(key);
    }
  }

  function remember(task, job) {
    if (!cacheBytes) return;
    // Check capacity before duplicating even one buffer of an oversized job.
    const bytes = byteCost(job);
    if (!bytes || bytes > cacheBytes) return;
    forget(task.key);
    while (bytes > cacheBytes - stats.bytes) {
      forget(cache.keys().next().value);
      stats.evictions++;
    }
    cache.set(task.key, { job: snapshot(job), bytes, id: task.id });
    stats.bytes += bytes;
    stats.peakBytes = Math.max(stats.bytes, stats.peakBytes);
  }

  function reuse(task) {
    const hit = cache.get(task.key);
    if (!hit) return false;
    cache.delete(task.key);
    cache.set(task.key, hit);
    task.id = hit.id;
    function read() {
      const job = snapshot(hit.job);
      stats.hits++;
      return job;
    }
    // A roster grants the copy separately, even when a cold queue turns
    // into several cache hits in the same worker message. The cached data
    // itself never leaves this closure.
    if (task.deferCopy) task.read = read;
    task.client.onmessage?.({ data: { job: task.deferCopy ? undefined : read(), atelierRevision } });
    return true;
  }

  function retire(port) {
    try {
      port.onmessage = port.onerror = port.onmessageerror = null;
    } catch (error) {
      lastReleaseError = error;
    }
    try {
      port.terminate();
    } catch (error) {
      lastReleaseError = error;
    }
  }

  function fail(task, error) {
    waiting.delete(task);
    if (running.delete(task)) retire(task.port);
    stats.failed++;
    task.client.onerror?.({ message: error?.message || String(error) });
    pump();
  }

  function dispatch(task, channel) {
    const { port, prefix } = channel;
    running.add(task);
    task.port = port;
    task.id = prefix + ++channel.serial;
    port.onerror = e => {
      if (running.has(task)) fail(task, Error(e.message || 'Portrait worker failed'));
    };
    port.onmessageerror = () => {
      if (running.has(task)) fail(task, Error('Portrait transfer failed'));
    };
    port.onmessage = ({ data }) => {
      if (!running.has(task)) return;
      // Only this port's earlier transfers can be duplicates. Successful
      // replies are contiguous because every error retires the port.
      const id = data?.requestId;
      if (id !== task.id && typeof id === 'string' && id.startsWith(prefix)) {
        const n = Number(id.slice(prefix.length));
        if (Number.isSafeInteger(n) && n > 0 && n < channel.serial && id === prefix + n) return;
      }
      try {
        if (id !== task.id) throw Error('Invalid portrait request id');
        if (!data.job) throw Error(data.failure ?? 'Empty actor');
        if (data.atelierRevision !== atelierRevision) throw Error('Incompatible portrait worker revision');
        const job = data.job;
        if (!job.recipe || keyOf({ ...job, prepareBody: !!job.body, prepareOutfit: !!job.outfitMap }) !== task.key)
          throw Error('Mismatched portrait job');
        remember(task, job);
      } catch (error) {
        fail(task, error);
        return;
      }
      running.delete(task);
      port.onmessage = port.onerror = port.onmessageerror = null;
      idle.push(channel);
      task.client.onmessage?.({ data });
      pump();
    };
    port.postMessage({ ...task.request, requestId: task.id, atelierRevision });
    stats.generated++;
  }

  function pump() {
    if (closed || pumping) return;
    pumping = true;
    try {
      while (waiting.size && running.size < maxWorkers && !closed) {
        let next;
        for (const task of waiting) if (!next || portraitPriority(task.view, next.view) < 0) next = task;
        waiting.delete(next);
        try {
          // A previous transfer can have satisfied a request while it waited.
          if (reuse(next)) continue;
          stats.misses++;
          let channel = idle.pop();
          if (!channel) {
            const port = worker();
            if (typeof port?.terminate !== 'function') throw TypeError('Expected portrait worker');
            if (closed || typeof port.postMessage !== 'function') {
              retire(port);
              throw Error(closed ? 'Closed portrait pool' : 'Expected portrait worker');
            }
            channel = { port, prefix: ++stats.workersCreated + '/', serial: 0 };
          }
          dispatch(next, channel);
        } catch (error) {
          fail(next, error);
        }
      }
    } finally {
      pumping = false;
    }
  }

  function lease() {
    if (closed) throw Error('Closed portrait pool');
    const task = { view: foreground };
    const client = {
      [portraitLease]: task,
      postMessage(request) {
        if (closed || task.request) throw Error('Invalid portrait lease');
        task.request = request;
        task.key = keyOf(request);
        if (reuse(task)) return;
        if (waiting.size >= maxQueued && running.size >= maxWorkers) {
          fail(task, Error('Portrait queue full'));
          return;
        }
        waiting.add(task);
        pump();
      },
      terminate() {
        if (waiting.delete(task)) stats.cancelled++;
        if (running.delete(task)) {
          // Generation is synchronous in the worker. Do not leave a superseded
          // job running ahead of a visible replacement on a single-worker host.
          stats.cancelled++;
          retire(task.port);
          // Give a roster disposing all its slots a turn to cancel the queue.
          if (waiting.size) Promise.resolve().then(pump);
        }
      }
    };
    task.client = client;
    // Failed assembly must not poison retry or evict a newer snapshot.
    task.invalidate = () => {
      if (task.id && cache.get(task.key)?.id === task.id) forget(task.key);
    };
    return client;
  }

  function clear() {
    cache.clear();
    stats.bytes = 0;
  }

  return {
    worker: lease,
    clear,
    get stats() {
      const busy = running.size;
      return { ...stats, busy, workers: idle.length + busy, queued: waiting.size, entries: cache.size };
    },
    get lastReleaseError() {
      return lastReleaseError;
    },
    dispose() {
      if (closed) return;
      closed = true;
      clear();
      for (const { port } of idle.splice(0)) retire(port);
      for (const task of [...running, ...waiting]) fail(task, Error('Closed portrait pool'));
      waiting.clear();
    }
  };
}
