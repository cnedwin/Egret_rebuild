// SPDX-License-Identifier: Apache-2.0
import { PART_BYTES, rawPart } from './asset-layout.mjs';

// JSVM need not provide TextDecoder. Reject malformed, overlong, surrogate and
// out-of-range sequences, preserving the UTF-8 BOM just like the iOS reader.
function utf8(bytes) {
  if (typeof TextDecoder === 'function') return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  const parts = [];
  for (let i = 0; i < bytes.length;) {
    const first = bytes[i++];
    let code = first, count = 0;
    if (first >= 0xc2 && first <= 0xdf) { code = first & 31; count = 1; }
    else if (first >= 0xe0 && first <= 0xef) { code = first & 15; count = 2; }
    else if (first >= 0xf0 && first <= 0xf4) { code = first & 7; count = 3; }
    else if (first >= 0x80) throw new TypeError('Invalid UTF-8 lead byte');
    if (i + count > bytes.length) throw new TypeError('Truncated UTF-8 sequence');
    for (let k = 0; k < count; k++) {
      const next = bytes[i++];
      if ((next & 0xc0) !== 0x80) throw new TypeError('Invalid UTF-8 continuation');
      code = code * 64 + (next & 63);
    }
    if ((count === 2 && code < 0x800) || (count === 3 && code < 0x10000) ||
        (code >= 0xd800 && code <= 0xdfff) || code > 0x10ffff) throw new TypeError('Invalid UTF-8 code point');
    parts.push(String.fromCodePoint(code));
  }
  return parts.join('');
}

export function createHarmonyAssetReads(manifest, notify) {
  const pending = new Map();
  const results = new Map();

  function complete(request, status, result) {
    request.queued = request.inFlight = false;
    if (status || request.kind !== 'chunks') pending.delete(request.id);
    if (!status) results.set(request.id, result);
    notify(request.id, status);
  }

  function schedule(request) {
    request.queued = true;
    // Completion is always asynchronous, including empty files and manifest failures.
    if (request.status || request.offset === request.meta?.bytes) {
      queueMicrotask(() => {
        if (pending.get(request.id) !== request || !request.queued) return;
        const status = request.status || (request.kind === 'chunks' ? 'eof' : '');
        complete(request, status, request.kind === 'text' ? '' : new Uint8Array(0));
      });
    }
  }

  function start(id, name, kind) {
    if (pending.size >= 8 || pending.has(id)) return false;
    const meta = Object.hasOwn(manifest, name) ? manifest[name] : undefined;
    let status = '';
    if (!meta) status = 'NotFoundError';
    else if (!Number.isSafeInteger(meta.bytes) || meta.bytes < 0 || !/^asset-[a-f0-9]{64}\.data$/.test(meta.resource)) status = 'NotReadableError';
    else if (kind !== 'chunks' && meta.bytes > 256 * 1024) status = 'RangeError';
    const request = { id, kind, meta, status, offset: 0, queued: false, inFlight: false };
    pending.set(id, request);
    schedule(request);
    return true;
  }

  function take(id) {
    const result = results.get(id);
    results.delete(id);
    return result;
  }

  function pull(capacity) {
    const reads = [];
    for (const request of pending.values()) {
      if (reads.length >= capacity) break;
      if (!request.queued || request.inFlight || request.status || request.offset >= request.meta.bytes) continue;
      request.queued = false;
      request.inFlight = true;
      reads.push({ id: request.id, resource: rawPart(request.meta, request.offset) });
    }
    return reads;
  }

  function deliver(id, buffer) {
    const request = pending.get(id);
    if (!request?.inFlight) return;
    const bytes = buffer && new Uint8Array(buffer);
    if (!bytes || bytes.length !== Math.min(PART_BYTES, request.meta.bytes - request.offset)) {
      complete(request, 'NotReadableError');
      return;
    }
    request.inFlight = false;
    if (request.kind === 'chunks') {
      request.offset += bytes.length;
      complete(request, '', bytes);
      return;
    }
    let data = bytes;
    if (request.meta.bytes > PART_BYTES) {
      request.whole ??= new Uint8Array(request.meta.bytes);
      request.whole.set(bytes, request.offset);
      data = request.whole;
    }
    request.offset += bytes.length;
    if (request.offset < request.meta.bytes) { schedule(request); return; }
    if (request.kind === 'text') {
      try { data = utf8(data); } catch { complete(request, 'TypeError'); return; }
    }
    complete(request, '', data);
  }

  return {
    pull, deliver,
    bridge: {
      readText: (id, name) => start(id, name, 'text'),
      readBytes: (id, name) => start(id, name, 'bytes'),
      openChunks: (id, name) => start(id, name, 'chunks'),
      nextChunk(id) {
        const request = pending.get(id);
        if (request?.kind !== 'chunks' || request.inFlight || request.queued) return false;
        schedule(request);
        return true;
      },
      cancelReadText(id) { pending.delete(id); results.delete(id); },
      takeTextResult: take,
      takeBytesResult: take
    }
  };
}
