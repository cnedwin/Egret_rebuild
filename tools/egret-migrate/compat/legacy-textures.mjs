// SPDX-License-Identifier: Apache-2.0
import { captureTextAtlas, logicalCrop } from './text-atlas.mjs';
const maxEncodedBytes = 64 * 1024;
const maxPixels = 1024 * 1024;
const pngPrefix = 'iVBORw0KGgo';
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function problem(message) {
  return Object.assign(new Error(message), { code: 'LEGACY_TEXTURE_SOURCE_UNSUPPORTED' });
}

export function exactImageSize(width, height) {
  if (![width, height].every(v => Number.isInteger(v) && v > 0 && v <= 4096) || width * height > maxPixels)
    throw problem('Image dimensions exceed the migration texture budget.');
  return { width, height };
}

function encodedPng(type, data) {
  if (type === 'arraybuffer') {
    if (!(data instanceof ArrayBuffer) || !data.byteLength || data.byteLength > maxEncodedBytes)
      throw problem('Expected a PNG ArrayBuffer of at most 64 KiB.');
    const bytes = new Uint8Array(data);
    let result = '';
    for (let i = 0; i < bytes.length; i += 3) {
      const bits = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
      result +=
        alphabet[bits >>> 18] +
        alphabet[(bits >>> 12) & 63] +
        (i + 1 < bytes.length ? alphabet[(bits >>> 6) & 63] : '=') +
        (i + 2 < bytes.length ? alphabet[bits & 63] : '=');
    }
    data = result;
  } else if (type !== 'base64') throw problem('Expected base64 or arraybuffer.');
  if (
    typeof data !== 'string' ||
    data.length > Math.ceil(maxEncodedBytes / 3) * 4 ||
    !data.startsWith(pngPrefix) ||
    data.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(data) ||
    (data.length / 4) * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0) > maxEncodedBytes
  )
    throw problem('Expected a bounded base64 PNG.');
  // Validate IHDR before either host starts decoding compressed pixels.
  const head = [];
  for (let i = 0; i + 3 < data.length && head.length < 24; i += 4) {
    const n =
      (alphabet.indexOf(data[i]) << 18) |
      (alphabet.indexOf(data[i + 1]) << 12) |
      (alphabet.indexOf(data[i + 2]) << 6) |
      alphabet.indexOf(data[i + 3]);
    head.push((n >>> 16) & 255, (n >>> 8) & 255, n & 255);
  }
  if (head.length < 24 || head.slice(8, 16).join(',') !== '0,0,0,13,73,72,68,82') throw problem('Invalid PNG header.');
  const u32 = i => head[i] * 16777216 + head[i + 1] * 65536 + head[i + 2] * 256 + head[i + 3];
  return { data, ...exactImageSize(u32(16), u32(20)) };
}

function copyGrid(grid) {
  if (grid == null) return undefined;
  if (['x', 'y', 'width', 'height'].some(k => !Number.isFinite(grid[k]) || grid[k] < 0))
    throw new RangeError('Invalid Texture scale9Grid rectangle.');
  return Object.freeze({ x: grid.x, y: grid.y, width: grid.width, height: grid.height });
}

const MAX_SHEET_CHUNK_FRAMES = 1024;
const MAX_SHEET_CHUNK_NAME_CHARS = 30000;

/**
 * Splits large sprite sheets (> 1024 frames or > 30,000 UTF-16 name characters) across multiple
 * underlying engine SpriteSheets while exposing a single unified SpriteSheet facade.
 */
export function createChunkedSpriteSheet(sdk, lease, frames, profile) {
  if (!Array.isArray(frames) || frames.length === 0) {
    return sdk.createSpriteSheet(lease, frames, profile);
  }
  let totalChars = 0;
  let allStringNames = true;
  for (let i = 0; i < frames.length; i++) {
    const item = frames[i];
    if (!item || typeof item !== 'object' || typeof item.name !== 'string') {
      allStringNames = false;
      break;
    }
    totalChars += item.name.length;
  }
  if (allStringNames && frames.length <= MAX_SHEET_CHUNK_FRAMES && totalChars <= MAX_SHEET_CHUNK_NAME_CHARS) {
    return sdk.createSpriteSheet(lease, frames, profile);
  }
  if (!allStringNames) {
    return sdk.createSpriteSheet(lease, frames.slice(0, MAX_SHEET_CHUNK_FRAMES), profile);
  }
  const firstByName = new Map();
  for (const frame of frames) {
    if (firstByName.has(frame.name)) {
      return sdk.createSpriteSheet(lease, [firstByName.get(frame.name), frame], profile);
    }
    firstByName.set(frame.name, frame);
  }
  const chunks = [];
  let current = [];
  let currentChars = 0;
  for (const frame of frames) {
    const len = frame.name.length;
    if (
      current.length > 0 &&
      (current.length >= MAX_SHEET_CHUNK_FRAMES || currentChars + len > MAX_SHEET_CHUNK_NAME_CHARS)
    ) {
      chunks.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(frame);
    currentChars += len;
  }
  if (current.length > 0) chunks.push(current);
  if (chunks.length === 1) {
    return sdk.createSpriteSheet(lease, chunks[0], profile);
  }
  const sheets = [];
  const ownerByName = new Map();
  try {
    for (const chunk of chunks) {
      const sheet = sdk.createSpriteSheet(lease, chunk, profile);
      sheets.push(sheet);
      for (const frame of chunk) ownerByName.set(frame.name, sheet);
    }
  } catch (error) {
    for (const sheet of sheets) {
      try {
        sheet.dispose();
      } catch {
        // Preserve primary creation failure.
      }
    }
    throw error;
  }
  const allNames = Object.freeze(sheets.flatMap(s => s.names));
  let disposed = false;
  return Object.freeze({
    get frameCount() {
      return allNames.length;
    },
    get names() {
      return allNames;
    },
    get atlasWidth() {
      return sheets[0].atlasWidth;
    },
    get atlasHeight() {
      return sheets[0].atlasHeight;
    },
    get isDisposed() {
      return disposed;
    },
    getRegion(name) {
      const target = typeof name === 'string' ? ownerByName.get(name) : undefined;
      return (target ?? sheets[0]).getRegion(name);
    },
    createBitmap(name) {
      const target = typeof name === 'string' ? ownerByName.get(name) : undefined;
      return (target ?? sheets[0]).createBitmap(name);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const sheet of sheets) sheet.dispose();
    }
  });
}

// Every drawable record points into the same lease map used by RES and Bitmap.
// A cropped Texture holds geometry metadata only. The page owner retires its storage.
export function createLegacyTextures(
  sdk,
  game,
  entries,
  HashObject,
  ports,
  observe,
  readField,
  isContainer,
  prepareOrder
) {
  // The most pixels of one picture, as the engine beneath the game says: more since 7.5.0.
  const largest = sdk.IMAGE_LIMITS_2D?.maxSourcePixels ?? 4194304;
  const dataRows = new WeakMap(),
    textureRows = new WeakMap(),
    byLease = new WeakMap(),
    adoptedData = new WeakMap();
  const signal = game.scope.signal;
  const assertOpen = () => {
    if (signal.aborted) throw signal.reason ?? problem('Game has closed.');
  };
  function subscribe(list, callback) {
    const ref = new WeakRef(callback);
    if (list.size >= 256) for (const item of list) if (!item.deref()) list.delete(item);
    list.add(ref);
    return () => {
      if (ref.deref() === callback) list.delete(ref);
    };
  }
  function notify(list) {
    for (const item of [...list]) {
      const callback = item.deref();
      if (callback) callback();
      else list.delete(item);
    }
  }
  function publish(texture, entry) {
    if (entry) entries.set(texture, entry);
    else entries.delete(texture);
    const row = textureRows.get(texture);
    if (signal.aborted) {
      row.listeners.clear();
      return;
    }
    notify(row.listeners);
  }
  function changeData(data, lease) {
    const row = dataRows.get(data);
    row.lease = lease;
    notify(row.listeners);
  }
  function retireData(data, owner) {
    const row = dataRows.get(data);
    if (!row || row.closed || (row.borrowed && !owner)) return;
    row.closed = true;
    const lease = row.lease;
    try {
      changeData(data, undefined);
    } finally {
      row.listeners.clear();
      if (!row.borrowed) lease?.release();
      row.source = undefined;
    }
  }
  function start(data, acquire, callback) {
    const row = dataRows.get(data);
    observe(
      Promise.resolve()
        .then(() => {
          if (signal.aborted || row.closed) return;
          return acquire();
        })
        .then(lease => {
          if (!lease) return;
          if (signal.aborted || row.closed) {
            lease.release();
            return;
          }
          row.width = lease.value.width;
          row.height = lease.value.height;
          changeData(data, lease);
          if (!signal.aborted && !row.closed) callback?.(data);
        })
        .catch(error => {
          if (!signal.aborted && !row.closed) throw error;
        })
    );
    return data;
  }
  class BitmapData extends HashObject {
    constructor(source) {
      super();
      assertOpen();
      const row = { width: 0, height: 0, source, listeners: new Set() };
      dataRows.set(this, row);
      if (source != null) {
        if (!ports.imageSource) throw problem('This host cannot read a browser image element.');
        Object.assign(row, exactImageSize(source.naturalWidth ?? source.width, source.naturalHeight ?? source.height));
        start(this, () => ports.imageSource(source));
      }
    }
    static create(type, input, callback) {
      assertOpen();
      if (callback != null && typeof callback !== 'function') throw new TypeError('Expected an image callback.');
      if (!ports.pngBytes) throw problem('The host has no runtime PNG decoder.');
      const png = encodedPng(type, input);
      return start(new BitmapData(), () => ports.pngBytes(png), callback);
    }
    get width() {
      return dataRows.get(this).width;
    }
    get height() {
      return dataRows.get(this).height;
    }
    get source() {
      return dataRows.get(this).source;
    }
    $dispose() {
      retireData(this, false);
    }
  }
  function borrowedData(lease) {
    let value = byLease.get(lease);
    if (value) return value;
    value = new BitmapData();
    Object.assign(dataRows.get(value), { width: lease.value.width, height: lease.value.height, lease, borrowed: true });
    byLease.set(lease, value);
    return value;
  }
  function bind(texture, data, frame, entry) {
    const row = textureRows.get(texture);
    row.disconnect?.();
    row.derived?.dispose();
    row.derived = undefined;
    row.data = data;
    row.frame = frame;
    if (frame?.scale9Grid && row.scale9Grid === undefined) row.scale9Grid = copyGrid(frame.scale9Grid);
    const d = dataRows.get(data);
    const refresh = () => {
      row.derived?.dispose();
      row.derived = undefined;
      if (signal.aborted || !d?.lease || d.closed) {
        publish(texture, undefined);
        return;
      }
      if (!frame || entry) {
        publish(texture, entry ?? d.lease);
        return;
      }
      const rotated = frame.rotated === true;
      // Only previously admitted crops may go dormant when their snapshot shrinks.
      // A new invalid crop must still fail validation at createTexture.
      if (
        d.logical &&
        row.disconnect &&
        (frame.x + (rotated ? frame.height : frame.width) > d.width ||
          frame.y + (rotated ? frame.width : frame.height) > d.height)
      ) {
        publish(texture, undefined);
        return;
      }
      const sheet = sdk.createSpriteSheet(
        d.lease,
        [
          {
            name: 'crop',
            x: frame.x,
            y: frame.y,
            width: rotated ? frame.height : frame.width,
            height: rotated ? frame.width : frame.height,
            layout: {
              sourceWidth: frame.sourceWidth,
              sourceHeight: frame.sourceHeight,
              trimX: frame.offsetX,
              trimY: frame.offsetY,
              packedRotation: rotated ? 90 : 0
            }
          }
        ],
        'trim-rotation-v1'
      );
      row.derived = sheet;
      publish(texture, { sheet, name: 'crop', page: d.lease, frame });
    };
    refresh();
    row.disconnect = undefined;
    if (d && !d.closed) {
      row.disconnect = subscribe(d.listeners, refresh);
    }
  }
  class Texture extends HashObject {
    constructor() {
      super();
      assertOpen();
      this.disposeBitmapData = true;
      textureRows.set(this, { listeners: new Set(), scale9Grid: undefined });
    }
    get scale9Grid() {
      return textureRows.get(this).scale9Grid;
    }
    set scale9Grid(value) {
      const row = textureRows.get(this);
      row.scale9Grid = copyGrid(value);
      notify(row.listeners);
    }
    get bitmapData() {
      return textureRows.get(this).data;
    }
    set bitmapData(data) {
      assertOpen();
      if (data != null && !dataRows.has(data)) throw problem('BitmapData belongs to a different game.');
      if (dataRows.get(data)?.logical || textureRows.get(this).atlas)
        throw problem('A logical render target is published through its own atlas.');
      bind(this, data, undefined);
    }
    get textureWidth() {
      const row = textureRows.get(this);
      return row.frame?.sourceWidth ?? row.data?.width ?? 0;
    }
    get textureHeight() {
      const row = textureRows.get(this);
      return row.frame?.sourceHeight ?? row.data?.height ?? 0;
    }
    dispose() {
      const entry = entries.get(this);
      if (entry?.sheet || entry?.tiles) releaseStandalone(entry);
      const row = textureRows.get(this),
        data = row.data;
      row.virtual?.stop();
      row.surfaceLease?.release();
      row.surfaceLease = undefined;
      row.surfaceSnapshot = undefined;
      row.releaseFrame?.();
      row.releaseFrame = undefined;
      bind(this, undefined, undefined);
      if (data && this.disposeBitmapData) retireData(data, false);
    }
  }
  const activeLogical = new Set();
  signal.addEventListener(
    'abort',
    () => {
      for (const view of [...activeLogical]) view.stop();
    },
    { once: true }
  );
  function logicalView(texture, atlas, frame) {
    const view = { users: 0, serial: 0, scheduled: false, lease: undefined, dead: false };
    const current = id => !view.dead && !atlas.closed && !signal.aborted && view.users > 0 && view.serial === id;
    const refresh = () => {
      view.serial++;
      if (!view.users || view.dead || atlas.closed || signal.aborted || view.scheduled) return;
      view.scheduled = true;
      observe(
        Promise.resolve().then(async () => {
          view.scheduled = false;
          const id = view.serial;
          if (!current(id)) return;
          const page = atlas.page;
          const area = frame ?? {
            x: 0,
            y: 0,
            width: page?.width,
            height: page?.height,
            sourceWidth: page?.width,
            sourceHeight: page?.height,
            offsetX: 0,
            offsetY: 0
          };
          const runs = page && logicalCrop(page, area);
          let next;
          try {
            if (runs?.length) next = await ports.atlasRaster(area.width, area.height, runs);
            if (!current(id)) {
              next?.release();
              return;
            }
            const old = view.lease;
            view.lease = next;
            try {
              if (!textureRows.get(texture).surfaceSnapshot) publish(texture, next);
            } finally {
              old?.release();
            }
          } catch (error) {
            if (current(id)) throw error;
          }
        })
      );
    };
    function drop() {
      view.serial++;
      atlas.views.delete(view);
      activeLogical.delete(view);
      const old = view.lease;
      view.lease = undefined;
      try {
        if (!textureRows.get(texture).surfaceSnapshot) publish(texture, undefined);
      } finally {
        old?.release();
      }
    }
    Object.assign(view, {
      refresh,
      attach() {
        if (view.dead || atlas.closed || signal.aborted) return;
        if (++view.users === 1) {
          atlas.views.add(view);
          activeLogical.add(view);
          refresh();
        }
      },
      detach() {
        if (view.users > 0 && --view.users === 0) drop();
      },
      stop() {
        if (view.dead) return;
        view.dead = true;
        view.users = 0;
        drop();
      }
    });
    return view;
  }
  class RenderTexture extends Texture {
    #drawSerial = 0;
    // A pending GPU request supersedes an older request, but cannot revoke a successful
    // synchronous draw until the new image is actually ready to publish.
    #request = 0;
    constructor() {
      super();
      const row = textureRows.get(this);
      const data = new BitmapData();
      row.data = data;
      dataRows.get(data).logical = true;
      row.atlas = { page: undefined, views: new Set(), closed: false };
      row.virtual = logicalView(this, row.atlas);
    }
    drawToTexture(display, clip, scale = 1) {
      assertOpen();
      const row = textureRows.get(this);
      if (row.atlas.closed) return false;
      prepareOrder?.(display);
      // Try lossless logical text atlas first; fall back to browser Canvas2D mixed-subtree capture when available.
      try {
        if (!ports.atlasRaster && !ports.surfaceRaster) throw problem('The host has no render texture rasterizer.');
        if (ports.atlasRaster) {
          const page = captureTextAtlas(display, clip, scale, readField, isContainer);
          if (!page) return false;
          this.#request++;
          this.#drawSerial++;
          row.surfaceSnapshot = undefined;
          row.atlas.page = page;
          if (row.surfaceLease) this.#replaceLease(row, undefined);
          Object.assign(dataRows.get(row.data), { width: page.width, height: page.height });
          for (const view of row.atlas.views) view.refresh();
          return true;
        }
      } catch (error) {
        if (!ports.surfaceRaster || error?.code !== 'LEGACY_TEXT_ATLAS_UNSUPPORTED') throw error;
      }
      const captured = ports.surfaceRaster(display, clip, scale);
      if (!captured) return false;
      this.#request++;
      this.#setSurface(row, captured);
      const serial = ++this.#drawSerial;
      observe(
        Promise.resolve()
          .then(() => captured.upload())
          .then(lease => {
            if (signal.aborted || row.atlas.closed || serial !== this.#drawSerial) {
              lease?.release();
              return;
            }
            this.#replaceLease(row, lease);
          })
      );
      return true;
    }
    // Explicit opt-in only. Egret 5 drawToTexture must still return a boolean synchronously.
    // A failed export, superseded request or closed game must not replace the last usable picture.
    async drawToTextureAsync(display, clip, scale = 1) {
      assertOpen();
      const row = textureRows.get(this);
      if (row.atlas.closed) return false;
      if (typeof sdk.createRenderTexture2D !== 'function' || !ports.pixelSurface)
        throw problem(
          'drawToTextureAsync needs the Web host and an Egret 7.6 or newer bundle built with --with display.'
        );
      prepareOrder?.(display);
      const serial = ++this.#request;
      const current = () => !signal.aborted && !row.atlas.closed && serial === this.#request;
      // Avoid competing for the same readback slot as a frame that has not retired yet.
      if (typeof game.host?.whenIdle === 'function') {
        await game.host.whenIdle();
        if (!current()) return false;
      }
      const target = sdk.createRenderTexture2D(game.engine, game.scope);
      let captured;
      try {
        const rect = clip && { x: clip.x, y: clip.y, width: clip.width, height: clip.height };
        await target.draw(display, { ...(rect && { rect }), scale, signal });
        if (!current()) return false;
        const bytes = await target.readPixels();
        if (!current()) return false;
        captured = ports.pixelSurface(target.width, target.height, bytes);
      } finally {
        target.dispose();
      }
      const lease = await captured.upload();
      if (!current() || !lease) {
        lease?.release();
        return false;
      }
      this.#drawSerial++;
      this.#setSurface(row, captured);
      this.#replaceLease(row, lease);
      return true;
    }
    #setSurface(row, captured) {
      row.atlas.page = undefined;
      row.surfaceSnapshot = captured;
      Object.assign(dataRows.get(row.data), { width: captured.width, height: captured.height });
      // Cancel any pending logical text uploads. Views drawn from the old atlas are no longer valid.
      for (const view of row.atlas.views) view.refresh();
    }
    #replaceLease(row, lease) {
      const previous = row.surfaceLease;
      row.surfaceLease = lease;
      dataRows.get(row.data).lease = lease;
      try {
        publish(this, lease);
        notify(dataRows.get(row.data).listeners);
      } finally {
        previous?.release();
      }
    }
    toDataURL(type = 'image/png', encoderOptions) {
      assertOpen();
      const snap = textureRows.get(this).surfaceSnapshot;
      if (!snap?.toDataURL) throw problem('toDataURL requires a browser-rasterized RenderTexture.');
      return snap.toDataURL(type, encoderOptions);
    }
    getPixel32(x, y) {
      assertOpen();
      const snap = textureRows.get(this).surfaceSnapshot;
      if (!snap?.getPixel32) throw problem('getPixel32 requires a browser-rasterized RenderTexture.');
      return snap.getPixel32(Math.trunc(x), Math.trunc(y));
    }
    dispose() {
      const row = textureRows.get(this);
      if (row.atlas.closed) return;
      this.#drawSerial++;
      row.atlas.closed = true;
      row.atlas.page = undefined;
      row.surfaceSnapshot = undefined;
      if (row.surfaceLease) this.#replaceLease(row, undefined);
      row.virtual.stop();
      for (const view of [...row.atlas.views]) view.stop();
      super.dispose();
    }
  }
  class SpriteSheet extends HashObject {
    #base;
    #frames = new Map();
    #owned = new Set();
    constructor(texture) {
      super();
      assertOpen();
      if (
        !textureRows.has(texture) ||
        !texture.bitmapData ||
        (textureRows.get(texture).virtual && !textureRows.get(texture).atlas)
      )
        throw problem('Expected a single-page texture or the original logical text atlas.');
      this.#base = texture;
    }
    getTexture(name) {
      return this.#frames.get(name);
    }
    createTexture(
      name,
      x,
      y,
      width,
      height,
      offsetX = 0,
      offsetY = 0,
      sourceWidth = offsetX + width,
      sourceHeight = offsetY + height
    ) {
      assertOpen();
      const base = textureRows.get(this.#base);
      if (!base?.data || (!base.atlas?.page && !base.surfaceSnapshot && !entries.has(this.#base)))
        throw problem('The source texture is not ready.');
      if (typeof name !== 'string' || !name || name.length > 256 || this.#owned.size >= 8192)
        throw problem('Invalid frame name or frame table limit.');
      const original = base.frame;
      const frame = {
        x: x + (original?.x ?? 0) - (original?.offsetX ?? 0),
        y: y + (original?.y ?? 0) - (original?.offsetY ?? 0),
        width,
        height,
        offsetX,
        offsetY,
        sourceWidth,
        sourceHeight
      };
      const texture = new Texture();
      texture.disposeBitmapData = false;
      if (base.atlas && !base.surfaceSnapshot) {
        if (!base.atlas.page || base.atlas.closed) throw problem('The logical atlas has closed.');
        logicalCrop(base.atlas.page, frame);
        const child = textureRows.get(texture);
        child.frame = frame;
        child.data = base.data;
        child.virtual = logicalView(texture, base.atlas, frame);
      } else bind(texture, base.data, frame);
      this.#owned.add(texture);
      textureRows.get(texture).releaseFrame = () => {
        this.#owned.delete(texture);
        if (this.#frames.get(name) === texture) this.#frames.delete(name);
      };
      this.#frames.set(name, texture);
      return texture;
    }
    dispose() {
      for (const texture of this.#owned) texture.dispose();
      this.#frames.clear();
      if (this.#base && !dataRows.get(this.#base.bitmapData)?.borrowed) this.#base.dispose();
      this.#base = undefined;
    }
  }
  function adopt(lease, entry, defaultGrid) {
    const texture = new Texture();
    texture.disposeBitmapData = false;
    const data = borrowedData(lease);
    adoptedData.set(texture, data);
    if (defaultGrid) textureRows.get(texture).scale9Grid = copyGrid(defaultGrid);
    bind(texture, data, entry?.frame, entry);
    return texture;
  }
  function leaseOf(value) {
    if (value == null) return undefined;
    if (entries.has(value)) {
      const entry = entries.get(value);
      return entry?.page ? undefined : entry?.tiles ? undefined : entry;
    }
    if (dataRows.has(value)) return dataRows.get(value)?.lease;
    return undefined;
  }
  const pagePixelCache = new WeakMap();
  const standaloneEntries = new WeakMap();
  const activeStandaloneLeases = new Set();
  let standaloneAsset;
  signal.addEventListener(
    'abort',
    () => {
      for (const lease of [...activeStandaloneLeases]) {
        try {
          lease.release();
        } catch {
          // Scope teardown cleans remaining leases.
        }
      }
      activeStandaloneLeases.clear();
    },
    { once: true }
  );
  function readPagePixels(imageData) {
    let pixels = pagePixelCache.get(imageData);
    if (!pixels) {
      pixels = sdk.copyImageData2DPixels(imageData);
      pagePixelCache.set(imageData, pixels);
    }
    return pixels;
  }
  function buildStandaloneTexture(entry) {
    if (
      typeof sdk.copyImageData2DPixels !== 'function' ||
      typeof sdk.createImageData2D !== 'function' ||
      typeof sdk.createTexture !== 'function'
    ) {
      return null;
    }
    if (entry.sheet && entry.page?.value?.imageData && entry.frame) {
      const frame = entry.frame;
      const imageData = entry.page.value.imageData;
      const srcW = imageData.width;
      const srcH = imageData.height;
      const w = frame.width;
      const h = frame.height;
      const outW = frame.sourceWidth ?? w;
      const outH = frame.sourceHeight ?? h;
      const trimX = frame.offsetX ?? 0;
      const trimY = frame.offsetY ?? 0;
      const rotated = frame.rotated === true;
      if (outW <= 0 || outH <= 0 || outW > 4096 || outH > 4096 || outW * outH > largest) return null;
      const src = readPagePixels(imageData);
      const dst = new Uint8Array(outW * outH * 4);
      for (let dy = 0; dy < h; dy++) {
        const dstY = trimY + dy;
        if (dstY < 0 || dstY >= outH) continue;
        for (let dx = 0; dx < w; dx++) {
          const dstX = trimX + dx;
          if (dstX < 0 || dstX >= outW) continue;
          const sx = rotated ? frame.x + (h - 1 - dy) : frame.x + dx;
          const sy = rotated ? frame.y + dx : frame.y + dy;
          if (sx < 0 || sx >= srcW || sy < 0 || sy >= srcH) continue;
          const si = (sy * srcW + sx) * 4;
          const di = (dstY * outW + dstX) * 4;
          dst[di] = src[si];
          dst[di + 1] = src[si + 1];
          dst[di + 2] = src[si + 2];
          dst[di + 3] = src[si + 3];
        }
      }
      return sdk.createTexture(sdk.createImageData2D({ width: outW, height: outH, pixels: dst }));
    }
    if (entry.tiles && entry.width > 0 && entry.height > 0) {
      const outW = entry.width;
      const outH = entry.height;
      if (outW > 4096 || outH > 4096 || outW * outH > largest) return null;
      if (!entry.tiles.every(t => t.lease?.value?.imageData)) return null;
      const dst = new Uint8Array(outW * outH * 4);
      for (const tile of entry.tiles) {
        const img = tile.lease.value.imageData;
        const src = readPagePixels(img);
        const srcW = img.width;
        for (let dy = 0; dy < tile.height; dy++) {
          const sy = tile.top + dy;
          const dstY = tile.y + dy;
          if (sy < 0 || sy >= img.height || dstY < 0 || dstY >= outH) continue;
          for (let dx = 0; dx < tile.width; dx++) {
            const sx = tile.left + dx;
            const dstX = tile.x + dx;
            if (sx < 0 || sx >= srcW || dstX < 0 || dstX >= outW) continue;
            const si = (sy * srcW + sx) * 4;
            const di = (dstY * outW + dstX) * 4;
            dst[di] = src[si];
            dst[di + 1] = src[si + 1];
            dst[di + 2] = src[si + 2];
            dst[di + 3] = src[si + 3];
          }
        }
      }
      return sdk.createTexture(sdk.createImageData2D({ width: outW, height: outH, pixels: dst }));
    }
    return null;
  }
  function standaloneLease(entry) {
    if (!entry) return { lease: undefined, pending: null };
    if (!entry.sheet && !entry.tiles) return { lease: entry, pending: null };
    if (entry.sheet && entry.frame && entry.page?.value) {
      const f = entry.frame;
      const pw = entry.page.value.width;
      const ph = entry.page.value.height;
      if (
        !f.rotated &&
        f.x === 0 &&
        f.y === 0 &&
        f.width === pw &&
        f.height === ph &&
        (f.offsetX ?? 0) === 0 &&
        (f.offsetY ?? 0) === 0 &&
        (f.sourceWidth ?? f.width) === pw &&
        (f.sourceHeight ?? f.height) === ph
      ) {
        return { lease: entry.page, pending: null };
      }
    }
    let record = standaloneEntries.get(entry);
    if (record) {
      return { lease: record.lease, pending: record.pending };
    }
    if (
      typeof sdk.createAssetType !== 'function' ||
      typeof sdk.createAssetRef !== 'function' ||
      !game.engine?.assets?.register ||
      !game.engine?.assets?.acquire
    ) {
      if (typeof ports.extractSubTexture === 'function') {
        const task = Promise.resolve()
          .then(() => ports.extractSubTexture(entry))
          .then(lease => {
            if (!lease) {
              record.pending = null;
              return null;
            }
            if (signal.aborted || record.disposed) {
              lease.release?.();
              return null;
            }
            record.lease = lease;
            record.pending = null;
            activeStandaloneLeases.add(lease);
            return lease;
          });
        record = { lease: undefined, pending: task, disposed: false };
        standaloneEntries.set(entry, record);
        return { lease: undefined, pending: task };
      }
      return { lease: undefined, pending: null };
    }
    const built = buildStandaloneTexture(entry);
    if (!built) {
      if (typeof ports.extractSubTexture === 'function') {
        const task = Promise.resolve()
          .then(() => ports.extractSubTexture(entry))
          .then(lease => {
            if (!lease) {
              record.pending = null;
              return null;
            }
            if (signal.aborted || record.disposed) {
              lease.release?.();
              return null;
            }
            record.lease = lease;
            record.pending = null;
            activeStandaloneLeases.add(lease);
            return lease;
          });
        record = { lease: undefined, pending: task, disposed: false };
        standaloneEntries.set(entry, record);
        return { lease: undefined, pending: task };
      }
      return { lease: undefined, pending: null };
    }
    if (!standaloneAsset) {
      const sources = new Map();
      standaloneAsset = {
        type: sdk.createAssetType('legacy-standalone-subtexture', sdk.isTexture),
        sources,
        serial: 0
      };
      game.engine.assets.register(standaloneAsset.type, {
        async load(ref) {
          const tex = sources.get(ref.id);
          sources.delete(ref.id);
          return tex;
        },
        dispose(value) {
          value.dispose();
        }
      });
    }
    const id = 'subtex-' + ++standaloneAsset.serial;
    standaloneAsset.sources.set(id, built);
    record = { lease: undefined, pending: null, disposed: false };
    const task = game.engine.assets
      .acquire(sdk.createAssetRef(standaloneAsset.type, id), { signal })
      .then(lease => {
        if (signal.aborted || record.disposed) {
          lease.release();
          return null;
        }
        record.lease = lease;
        record.pending = null;
        activeStandaloneLeases.add(lease);
        return lease;
      })
      .catch(err => {
        record.pending = null;
        if (!signal.aborted && !record.disposed) throw err;
        return null;
      });
    record.pending = task;
    standaloneEntries.set(entry, record);
    return { lease: undefined, pending: task };
  }
  function releaseStandalone(entry) {
    if (!entry || typeof entry !== 'object') return;
    const record = standaloneEntries.get(entry);
    if (!record || record.disposed) return;
    record.disposed = true;
    standaloneEntries.delete(entry);
    if (record.lease) {
      activeStandaloneLeases.delete(record.lease);
      record.lease.release?.();
      record.lease = undefined;
    }
  }
  return {
    types: { Texture, BitmapData, SpriteSheet, RenderTexture },
    ownImage(lease) {
      const data = new BitmapData();
      Object.assign(dataRows.get(data), { width: lease.value.width, height: lease.value.height, lease });
      return data;
    },
    adopt,
    leaseOf,
    standaloneLease,
    releaseStandalone,
    retire(texture, ownsPage) {
      const entry = entries.get(texture);
      if (entry?.sheet || entry?.tiles) releaseStandalone(entry);
      const data = adoptedData.get(texture);
      adoptedData.delete(texture);
      texture.dispose();
      if (ownsPage && data) retireData(data, true);
    },
    has: value => textureRows.has(value),
    watch(texture, fn) {
      const row = textureRows.get(texture);
      if (!row) return;
      if (row.atlas?.page && row.atlas.page.width * row.atlas.page.height > maxPixels)
        throw problem('Display a child crop of the large logical text atlas.');
      const off = subscribe(row.listeners, fn);
      row.virtual?.attach();
      return () => {
        off();
        row.virtual?.detach();
      };
    }
  };
}
