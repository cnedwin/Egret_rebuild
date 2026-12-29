// SPDX-License-Identifier: Apache-2.0
import { createAssetRef, createAssetType } from '@egret/engine';

// One registration per versioned chapter URL. Egret shares pending work and owns the independent leases.
// Use a Blob when a custom archive needs byte progress, without a second preload or manual stream reader.
export function createChapterDownload(
  engine,
  { url, byteLength, sha256 },
  { idleMs = 20000, createRequest = () => new XMLHttpRequest(), now = () => performance.now() } = {}
) {
  if (
    typeof url !== 'string' ||
    !url.trim() ||
    !Number.isSafeInteger(byteLength) ||
    byteLength < 1 ||
    byteLength > 8 * 1024 * 1024 ||
    typeof sha256 !== 'string' ||
    !/^[0-9a-f]{64}$/.test(sha256)
  )
    throw new TypeError('Expected a chapter URL, a size up to 8 MiB and a lowercase SHA-256 digest');
  if (!Number.isInteger(idleMs) || idleMs < 1 || idleMs > 300000) throw new RangeError('Invalid idle deadline');

  const type = createAssetType('chapter-archive', value => value instanceof Blob);
  const ref = createAssetRef(type, 'chapter:' + url);
  let latest = { phase: 'idle', received: 0 };
  engine.assets.register(type, {
    load(_, { signal }) {
      const progress = { phase: 'loading', received: 0 };
      latest = progress;
      return new Promise((resolve, reject) => {
        let xhr,
          start,
          done = false;
        function finish(phase, value) {
          if (done) return;
          done = true;
          progress.phase = phase;
          signal.removeEventListener('abort', cancel);
          if (xhr) xhr.onabort = xhr.onerror = xhr.ontimeout = xhr.onprogress = xhr.onload = null;
          if (phase === 'verified') resolve(value);
          else reject(Object.assign(new Error('Chapter ' + phase, { cause: value }), { phase }));
        }
        function cancel() {
          if (done) return;
          finish('cancelled', signal.reason);
          xhr?.abort();
        }
        signal.addEventListener('abort', cancel, { once: true });
        if (signal.aborted) return cancel();
        try {
          xhr = createRequest();
          xhr.open('GET', url);
          xhr.responseType = 'blob';
          xhr.timeout = idleMs;
          const transferFailed = phase => {
            if (progress.phase === 'loading') finish(phase);
          };
          xhr.onerror = () => transferFailed('network');
          xhr.ontimeout = () => transferFailed('stalled');
          xhr.onabort = () => transferFailed('cancelled');
          xhr.onprogress = ({ loaded }) => {
            if (progress.phase !== 'loading' || !Number.isSafeInteger(loaded) || loaded <= progress.received) return;
            if (loaded > byteLength) {
              if (xhr.status && xhr.status !== 200) {
                progress.status = xhr.status;
                finish('http', xhr.status);
              } else finish('corrupt');
              xhr.abort();
              return;
            }
            progress.received = loaded;
            // XHR's timeout is measured from send, even when changed during a transfer.
            xhr.timeout = Math.min(0xffffffff, idleMs + Math.ceil(now() - start));
          };
          xhr.onload = async () => {
            if (progress.phase !== 'loading') return;
            progress.status = xhr.status;
            if (xhr.status !== 200) return finish('http', xhr.status);
            const blob = xhr.response;
            if (!(blob instanceof Blob) || blob.size !== byteLength) return finish('corrupt');
            progress.phase = 'checking';
            progress.received = blob.size;
            try {
              const bytes = await blob.arrayBuffer();
              if (done) return;
              const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
              const hex = Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
              if (hex !== sha256) return finish('corrupt');
              finish('verified', blob);
            } catch (cause) {
              finish('failed', cause);
            }
          };
          start = now();
          xhr.send();
        } catch (cause) {
          finish('failed', cause);
        }
      });
    },
    dispose() {} // Blob needs no native close. Retain it only through the live lease.
  });
  return {
    get status() {
      return { ...latest, expected: byteLength };
    },
    async acquire(scope) {
      return scope.use(await engine.assets.acquire(ref, { signal: scope.signal }));
    },
    dispose() {
      engine.assets.unregister(type);
    }
  };
}
