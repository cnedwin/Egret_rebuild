// SPDX-License-Identifier: Apache-2.0
import {
  createAssetRef, createAssetType, createImageData2D, createTexture, isTexture, copyImageData2DPixels
} from '@egret/engine';
import { Texture3D, loadGltf3D } from '@egret/engine/world3d';
import {decodeBytes} from './player-text-assets.mjs';

const MiB = 1024 * 1024;
/** The last page for the pictures of a game. Dynamic pages occupy 160..191 and native UI owns 192..255. */
export const LAST_PICTURE_PAGE = 159;
const valid = name => typeof name === 'string' && name.length > 0 && name.length <= 1024 &&
  !/[\\:\x00-\x1f\x7f]/.test(name) && name.split('/').every(part => part && part !== '.' && part !== '..');

// The player permits eight live packaged reads, including suspended chunk
// iterators. Hold a permit until EOF, failure or early return. Images, models,
// tables and sound share one queue rather than racing separate per-loader caps.
export function wingHost(host) {
  const {assets,signal:lifetime} = host;
  if (!assets || !['readText','readBytes','readChunks'].every(key => typeof assets[key] === 'function'))
    return host;
  // Only a host with a pack manifest supplies this hint. Keep the eight
  // permits and one queue. New downloads cannot claim the last two slots.
  // One admits a cache candidate and one is always available to bundled UI.
  const hint = assets[Symbol.for('egret.assetPackRead')];
  const packed = typeof hint === 'function' ? hint : undefined;
  const waiting = new Set();
  let free = 8, remote = 0;
  function acquire(path,signal) {
    if (lifetime.aborted) throw lifetime.reason;
    if (signal?.aborted) throw signal.reason;
    const download = packed?.(path,null) === true;
    let cached = false;
    const available = () => free && (!download || remote < (cached ? 7 : 6));
    function take() {
      // Capture the lane at admission, before the first await. A hint may be
      // stale by then. The seventh permit can only use the cache-only reader.
      const source = download && remote===6 ? packed.cached : assets;
      free--;
      if (download) remote++;
      let held = true;
      return {source,release() {
        if (!held) return;
        held = false;
        free++;
        if (download) remote--;
        if (!lifetime.aborted) for (const ready of waiting) if (ready()) break;
      }};
    }
    if (available()) return take();
    if (waiting.size >= 512) throw RangeError('Wing packaged asset queue full');
    return new Promise((resolve,reject) => {
      function remove() {
        waiting.delete(ready);
        signal?.removeEventListener('abort',cancel);
        lifetime.removeEventListener('abort',cancel);
      }
      function cancel() {
        remove();
        reject(lifetime.aborted ? lifetime.reason : signal.reason);
      }
      function ready() {
        if (!available()) return false;
        remove();
        resolve(take());
        return true;
      }
      waiting.add(ready);
      signal?.addEventListener('abort',cancel,{once:true});
      lifetime.addEventListener('abort',cancel,{once:true});
      // This probes metadata asynchronously. The native reader still checks
      // the exact stored bytes and hash before returning anything to the game.
      if (download && packed.cached) {
        try {
          packed(path,()=>{
            if (!waiting.has(ready)) return;
            cached = true;
            ready();
          });
        } catch (error) { remove(); reject(error); }
      }
    });
  }
  async function read(method,path,signal) {
    const {source,release} = await acquire(path,signal);
    try { return await source[method](path,signal); }
    finally { release(); }
  }
  function stream(method,params,signal) {
    // A generator's return() normally waits behind a pending next(). Interrupt
    // a queued or downloading pull and retire even a parked permit on abort.
    const stop = packed && new AbortController();
    let returning = false, release;
    function detach() {
      if (stop) {
        signal?.removeEventListener('abort',cancel);
        lifetime.removeEventListener('abort',cancel);
      }
      release?.();
    }
    function cancel() {
      stop.abort(lifetime.aborted ? lifetime.reason : signal?.reason);
      detach();
    }
    async function* iterate() {
      const active = stop?.signal ?? signal;
      if (stop) {
        if (signal?.aborted) throw signal.reason;
        signal?.addEventListener('abort',cancel,{once:true});
        lifetime.addEventListener('abort',cancel,{once:true});
      }
      try {
        const permit = await acquire(params[0],active);
        release = permit.release;
        // return() can run after admission but before this continuation.
        if (stop?.signal.aborted) throw stop.signal.reason;
        yield* permit.source[method](...params,active);
      } catch (error) {
        if (!returning) throw error;
      } finally { detach(); }
    }
    const iterator = iterate();
    if (!stop) return iterator;
    return {
      [Symbol.asyncIterator](){return this;},
      next(){return iterator.next();},
      return(value){returning=true;cancel();return iterator.return(value);}
    };
  }
  return {...host,assets:{
    readText:(path,signal)=>read('readText',path,signal),
    readBytes:(path,signal)=>read('readBytes',path,signal),
    readChunks:(path,signal)=>stream('readChunks',[path],signal),
    ...(assets.readRangeChunks && {readRangeChunks:(path,start,size,signal)=>stream('readRangeChunks',[path,start,size],signal)})
  }};
}

/** Packaged bytes only. No URL is forwarded to a network or a filesystem provider. */
export function wingAssets(services, paths, spatial) {
  // Play games may use a loaded lease in game.scope again. Match that owner
  // so both the implicit lease and an authored scope.use retire with the UI.
  const {engine, views:{scope}, assets, images, signal} = services;
  const uploads = new Set(), pending = new Map(), owned = new WeakMap();
  const index = new Map(Object.entries(paths));
  for (const [key, path] of index) {
    if (!valid(key) || !valid(path)) throw TypeError('Invalid Wing packaged asset');
  }
  function key(url) {
    const path = typeof url === 'string' ? url.replace(/^\.\//, '') : undefined;
    if (!index.has(path)) throw Error('Wing asset absent from the package: ' + url);
    return path;
  }
  function file(url) { return index.get(key(url)); }
  // Small authored sprites (e.g. emitter chips) may be inline. Only the
  // packaged player decoder accepts them, under the small-asset byte limit.
  const maxInline = 256 * 1024;
  function imageKey(url) {
    if (typeof url !== 'string' || !url.startsWith('data:')) return key(url);
    const prefix = /^data:image\/(?:png|jpeg);base64,/i.exec(url)?.[0];
    const length = url.length - (prefix?.length ?? 0);
    if (!prefix || !length || length % 4 || length > Math.ceil(maxInline / 3) * 4 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(url.slice(prefix.length))) {
      throw TypeError('Invalid or oversized inline Wing image');
    }
    return url;
  }
  function imageBytes(id, lifetime) {
    if (!id.startsWith('data:')) return read(file(id), lifetime, 16 * MiB);
    if (lifetime.aborted) throw lifetime.reason;
    return decodeBytes(id.slice(id.indexOf(',') + 1), maxInline);
  }
  async function read(path, lifetime, limit) {
    const chunks = [];
    let length = 0;
    for await (const bytes of assets.readChunks(path, lifetime)) {
      if (lifetime.aborted) throw lifetime.reason;
      if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > limit - length)
        throw RangeError('Invalid Wing asset chunk or size');
      chunks.push(bytes);
      length += bytes.length;
    }
    if (!length) throw Error('Empty Wing asset: ' + path);
    const output = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.length;
    }
    return output;
  }

  // UTF-8 of any length: a host reads no more than 256 KiB as text, and a bare JS runtime may have no TextDecoder.
  async function readText(url) {
    const bytes = await read(file(url), signal, 16 * MiB), text = [];
    for (let i = 0; i < bytes.length;) {
      const lead = bytes[i++], more = lead < 0x80 ? 0 : lead < 0xe0 ? 1 : lead < 0xf0 ? 2 : 3;
      let code = more ? lead & 0x3f >> more : lead;
      for (let k = 0; k < more; k++) code = code << 6 | bytes[i++] & 0x3f;
      text.push(code > 0x10ffff ? '\ufffd' : String.fromCodePoint(code));
    }
    return text.join('').replace(/^\ufeff/, '');
  }

  // The world owns 1..95 in a 3D game.
  /** Puts an image in a page of the player, until it is released. Nothing when no page is free. */
  function publish(image) {
    let slot = spatial ? 96 : 1;
    while (uploads.has(slot)) slot++;
    if (slot > LAST_PICTURE_PAGE) return undefined;
    const handle = services.publishPage(slot, image);
    uploads.add(slot);
    return {release() {
      handle.release();
      uploads.delete(slot);
    }};
  }
  // A shared image is published once for as long as the engine has leases.
  const type = createAssetType('egret.wing.upload', isTexture);
  let serial = 0, resident = 0;
  engine.assets.register(type, {
    async load(ref, context) {
      const image = pending.get(ref.id) ?? await images.decode(
        await imageBytes(ref.id, context.signal), context.signal);
      if (context.signal.aborted) throw context.signal.reason;
      const bytes = image.width * image.height * 4;
      if (image.width > 4096 || image.height > 4096 || bytes > 16 * MiB || bytes + resident > 48 * MiB)
        throw RangeError('Wing texture memory budget reached');
      const texture = createTexture(image);
      try {
        const page = publish(image);
        if (!page) throw RangeError('Wing texture page budget reached');
        resident += bytes;
        owned.set(texture, {page, bytes});
        return texture;
      } catch (error) {
        texture.dispose();
        throw error;
      }
    },
    dispose(texture) {
      const {page, bytes} = owned.get(texture);
      page.release();
      resident -= bytes;
      texture.dispose();
    }
  });
  async function lease(id, owner = scope) {
    if (scope.signal.aborted) throw scope.signal.reason;
    const asset = await engine.assets.acquire(createAssetRef(type, id), {signal: owner.signal});
    try {
      if (scope.signal.aborted) throw scope.signal.reason;
      if (owner.signal.aborted) throw owner.signal.reason;
      return owner.use(asset);
    } catch (error) {
      asset.release();
      throw error;
    }
  }
  async function textureFromPixels(width, height, pixels, owner = scope) {
    const id = 'pixels:' + (++serial);
    const image = createImageData2D({width, height,
      pixels: pixels instanceof Uint8ClampedArray ? new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength) : pixels
    });
    pending.set(id, image);
    try { return await lease(id, owner); }
    finally { pending.delete(id); }
  }
  async function textureFromCanvas(source) {
    const {width, height} = source;
    const context = source.getContext?.('2d');
    if (!context?.getImageData) throw Error('Wing canvas requires native RGBA readback');
    return textureFromPixels(width, height, context.getImageData(0, 0, width, height).data);
  }
  async function decode(bytes, lifetime, flip) {
    const image = await images.decode(bytes, lifetime);
    const {width,height} = image;
    const data = copyImageData2DPixels(image);
    if (flip) {
      const stride = width * 4;
      for (let row = 0; row < Math.floor(height / 2); row++) {
        const from = stride * row, to = stride * (height - 1 - row);
        const line = data.slice(from, from + stride);
        data.copyWithin(from, to, to + stride);
        data.set(line, to);
      }
    }
    return {width, height, data};
  }
  async function loadTexture3D(url, {signal: lifetime = signal, flipY = true, ...options} = {}) {
    const bytes = await imageBytes(imageKey(url), lifetime);
    const source = await decode(bytes, lifetime, flipY);
    if (lifetime.aborted) throw lifetime.reason;
    signal.throwIfAborted();
    return new Texture3D(source, {...options, name: options.name ?? url, flipY: false});
  }
  async function loadGltfFromUrl3D(url, {signal: lifetime = signal, ...options} = {}) {
    const bytes = await read(file(url), lifetime, 64 * MiB);
    const model = await loadGltf3D(bytes, {...options, strictFourInfluences: true,
      decodeImage(request) {
        if (!request.bytes || request.uri) throw Error('Wing requires embedded GLB image bytes');
        return decode(request.bytes, lifetime, false);
      }
    });
    if (lifetime.aborted || signal.aborted) {
      model.dispose();
      throw lifetime.reason ?? signal.reason;
    }
    return model;
  }
  return {
    async loadTexture(url) { return lease(imageKey(url)); },
    textureFromPixels, textureFromCanvas, loadTexture3D, loadGltfFromUrl3D, readText, publish
  };
}
