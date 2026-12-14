// SPDX-License-Identifier: Apache-2.0

const MAX_ASSET_BYTES = 256 * 1024;
const CHUNK_BYTES = 64 * 1024;
const END = Object.freeze({ done: true, value: undefined });

// Bare JavaScriptCore hosts do not have the browser atob global. Native readers
// emit standard padded Base64, so the portable fallback accepts only that format.
function decodeStandardBase64(encoded) {
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  if(encoded.length%4) throw new TypeError('Invalid native Base64 length');
  const padding=encoded.endsWith('==')?2:encoded.endsWith('=')?1:0;
  const result=new Uint8Array(encoded.length/4*3-padding);
  let output=0;
  for(let offset=0;offset<encoded.length;offset+=4) {
    let bits=0;
    for(let index=0;index<4;index++) {
      const position=offset+index;
      const value=position>=encoded.length-padding ? (encoded[position]==='=' ? 0 : -1) : alphabet.indexOf(encoded[position]);
      if(value<0) throw new TypeError('Invalid native Base64 character');
      bits=bits*64+value;
    }
    for(let shift=16;shift>=0 && output<result.length;shift-=8) result[output++]=(bits>>>shift)&255;
  }
  return result;
}

export function decodeBytes(encoded, maxBytes) {
  const tooLarge = () => new RangeError('Project binary asset exceeds ' + maxBytes / 1024 + ' KiB');
  if (encoded.length > Math.ceil(maxBytes / 3) * 4) throw tooLarge();
  // Each read returns a fresh caller-owned buffer regardless of the host codec.
  const bytes = typeof Uint8Array.fromBase64 === 'function' ? Uint8Array.fromBase64(encoded)
    : typeof globalThis.atob === 'function' ? Uint8Array.from(globalThis.atob(encoded), char => char.charCodeAt(0))
    : decodeStandardBase64(encoded);
  if (bytes.length > maxBytes) throw tooLarge();
  return bytes;
}

function readError(name, path) {
  const message = 'Cannot read project asset: ' + path;
  if (name === 'RangeError') return new RangeError(message);
  if (name === 'TypeError') return new TypeError(message);
  return Object.assign(new Error(message), { name });
}

export function createPlayerAssets(native, lifetime) {
  const pending = new Map();
  let lastId = 0;

  function detach(id) {
    const request = pending.get(id);
    if (request) {
      pending.delete(id);
      request.signal?.removeEventListener('abort', request.abort);
    }
    return request;
  }

  function cancelNative(id) {
    // A retiring WebView may already have detached Java. Closing the native
    // session also releases its outstanding operations.
    try { native.cancelReadText(id); } catch { /* Local ownership has ended. */ }
  }

  function cancel(id, reason) {
    const request = detach(id);
    if (!request) return;
    request.reject(reason);
    cancelNative(id);
  }

  lifetime.addEventListener('abort', () => {
    for (const id of pending.keys()) cancel(id, lifetime.reason);
  }, { once: true });

  function register(method, path, signal, result, reject) {
    if (lifetime.aborted) throw lifetime.reason;
    if (signal?.aborted) throw signal.reason;
    if (typeof path !== 'string' || !path.length) throw new TypeError('Expected a project asset path');
    if (typeof native[method] !== 'function' || ((method === 'openChunks'||method==='openRangeChunks') && typeof native.nextChunk !== 'function') ||
        typeof native.takeTextResult !== 'function' || typeof native.cancelReadText !== 'function')
      throw Object.assign(new Error('This player library does not support ' + method), { name: 'NotSupportedError' });
    // Never reuse an ID: an earlier completion can still be queued after cancellation.
    if (pending.size >= 8 || lastId === 0x7fffffff) throw new RangeError('Project asset read limit reached');
    const id = ++lastId;
    if (signal === lifetime) signal = undefined;
    const abort = () => cancel(id, signal.reason);
    pending.set(id, { signal, abort, result, reject });
    signal?.addEventListener('abort', abort, { once: true });
    return id;
  }

  function take(id, path) {
    const value = native.takeTextResult(id);
    if (typeof value !== 'string') throw new Error('Missing project asset result: ' + path);
    return value;
  }

  function takeBytes(id, path, limit) {
    if (typeof native.takeBytesResult !== 'function') return decodeBytes(take(id, path), limit);
    // Binary hosts transfer a fresh, caller-owned view and never recycle its storage.
    const bytes = native.takeBytesResult(id);
    if (!(bytes instanceof Uint8Array)) throw new TypeError('Missing binary asset result: ' + path);
    if (bytes.byteLength > limit) throw new RangeError('Binary asset result exceeds the read limit');
    return bytes;
  }

  function read(method, path, signal, cacheOnly) {
    return new Promise((resolve, reject) => {
      const id = register(method, path, signal, status => {
        detach(id);
        try {
          if (status) throw readError(status, path);
          resolve(method === 'readBytes' ? takeBytes(id, path, MAX_ASSET_BYTES) : take(id, path));
        } catch (error) { reject(error); }
      }, reject);
      try {
        const accepted = cacheOnly
          ? native.readAssetCache(id,path,method==='readBytes'?'bytes':'text',0,-1)
          : native[method](id, path);
        if (!accepted) throw new RangeError('Project asset read limit reached');
      } catch (error) {
        detach(id);
        reject(error);
      }
    });
  }

  function readChunks(path, signal, range, cacheOnly) {
    let id, waiter, error;
    let done = false, failed = false;

    function fail(reason) {
      failed = true;
      error = reason;
      waiter?.reject(reason);
      waiter = undefined;
    }

    function result(status) {
      if (!waiter) return;
      if (status) {
        detach(id);
        if (status !== 'eof') { fail(readError(status, path)); return; }
        done = true;
        waiter.resolve(END);
      } else {
        try {
          const bytes = takeBytes(id, path, CHUNK_BYTES);
          if (!bytes.length) throw new Error('Missing project asset chunk: ' + path);
          waiter.resolve({ done: false, value: bytes });
        } catch (reason) { cancel(id, reason); }
      }
      waiter = undefined;
    }

    // A parked iterator still owns the native file. Explicit pulls provide
    // backpressure; return() and abort can interrupt a pull already in flight.
    return {
      [Symbol.asyncIterator]() { return this; },
      next() {
        if (done) return Promise.resolve(END);
        if (failed) return Promise.reject(error);
        if (waiter) return Promise.reject(new TypeError('A project asset chunk read is already pending'));
        return new Promise((resolve, reject) => {
          waiter = { resolve, reject };
          try {
            let accepted;
            if (id === undefined) {
              id = register(range?'openRangeChunks':'openChunks', path, signal, result, fail);
              accepted = cacheOnly
                ? native.readAssetCache(id,path,'chunks',range?.start??0,range?.length??-1)
                : range?native.openRangeChunks(id,path,range.start,range.length):native.openChunks(id,path);
            } else {
              accepted = native.nextChunk(id);
            }
            if (!accepted) throw new RangeError('Project asset chunk read was not accepted');
          } catch (reason) {
            if (id === undefined) fail(reason);
            else cancel(id, reason);
          }
        });
      },
      return(value) {
        done = true;
        if (detach(id)) cancelNative(id);
        waiter?.resolve(END);
        waiter = undefined;
        return Promise.resolve({ done: true, value });
      }
    };
  }

  function textResult(id, status) { pending.get(id)?.result(status); }

  const readers = cacheOnly => ({
    readText: (path, signal) => read('readText', path, signal, cacheOnly),
    readBytes: (path, signal) => read('readBytes', path, signal, cacheOnly),
    readChunks: (path, signal) => readChunks(path, signal, undefined, cacheOnly),
    ...(typeof native.openRangeChunks==='function'&&{readRangeChunks(path,start,length,signal){
      if(!Number.isSafeInteger(start)||start<0||start>0x7fffffff||!Number.isSafeInteger(length)||length<1||length>64*1024*1024||start+length>0x7fffffff)
        throw new RangeError('Invalid packaged asset range');
      return readChunks(path,signal,{start,length},cacheOnly);
    }})
  });
  const assets = readers(false);
  // Wing bundles a separate copy of its adapters. Keep the private scheduler
  // discoverable across copies without changing the game's asset methods.
  if (typeof native.assetPackRead==='function') {
    const probe = (path,hit)=>native.assetPackRead(path,hit);
    if (typeof native.readAssetCache==='function') probe.cached=Object.freeze(readers(true));
    assets[Symbol.for('egret.assetPackRead')]=Object.freeze(probe);
  }
  return { assets:Object.freeze(assets), textResult };
}
