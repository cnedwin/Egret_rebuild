// SPDX-License-Identifier: Apache-2.0
// The textures of a browser game: images it loads from the page, and pixels painted in code or read from a canvas.
// An image is fetched only when `loadTexture` asks for it, at most four at a time, and decoded by its bytes: a KTX2
// picture is transcoded for the game's Host with the transcoder of the game's `ktx2` option.
import { EgretError } from '@egret/runtime';
import { createAssetRef, createAssetType, createImageData2D, createTexture, isTexture } from '@egret/engine';
import type { AssetLease, DisplayObject, Engine, Scope, Texture } from '@egret/engine';
import { admitStaticGraphicsTextureOptions, rasterizeStaticGraphics } from '../shared/staticGraphicsTexture.js';
import type { StaticGraphicsTextureOptions } from '../shared/staticGraphicsTexture.js';
import { createBrowserTextureProvider } from '../image.js';
import { decodeBrowserImage, sniffBrowserImageFormat } from '../resources/BrowserImageTextures.js';
import { createGameKtx2Transcoder, decodeKtx2Texture, isKtx2File } from '../ktx2/ktx2Textures.js';
import type { GameKtx2 } from '../ktx2/ktx2Textures.js';
import { createGameImageAdmission } from './GameImageAdmission.js';
import { readDetachedGraphicsCapture } from '#egret-textured-frame-state';

const invalid = (): EgretError => new EgretError('BROWSER_GAME_OPTIONS_INVALID');
const whole = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const MAX_GAME_IMAGE_JOBS = 4;
const MAX_GAME_IMAGE_BYTES = 8 * 1024 * 1024;

function gameImageLimit(): EgretError {
  return new EgretError('WEB_PNG_INPUT_LIMIT', { cause: new RangeError('Game image encoded payload limit') });
}

async function boundedGameImageBytes(response: Response): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(response.headers.get('content-length')) > MAX_GAME_IMAGE_BYTES) throw gameImageLimit();
  if (response.body === null) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBufferLike>[] = [];
  let length = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > MAX_GAME_IMAGE_BYTES) throw gameImageLimit();
      chunks.push(chunk.value);
    }
  } catch (cause) {
    void reader.cancel().catch(() => {});
    throw cause;
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

// Check every original chunk, including the one omitted for display. Build the PNG CRC-32 table
// only for a candidate with a complete, bounded chunk walk.
function gamePngChecksums(view: DataView): boolean {
  const table = new Uint32Array(256);
  for (let i = 0; i < table.length; i++) {
    let value = i;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
    table[i] = value;
  }
  for (let at = 8; at < view.byteLength; ) {
    const checksum = at + 8 + view.getUint32(at);
    let crc = 0xffffffff;
    for (let i = at + 4; i < checksum; i++) crc = (crc >>> 8) ^ table[(crc ^ view.getUint8(i)) & 255]!;
    if (~crc >>> 0 !== view.getUint32(checksum)) return false;
    at = checksum + 4;
  }
  return true;
}

// Only an ordinary game URL may omit one pre-image caBX from its private download. The original
// byte and chunk limits apply. On any doubt, let the strict provider diagnose the unmodified input.
// It still owns image structure, colour and decoding. This makes no claim about the credentials.
function gamePngBytes(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 8 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a) return bytes;
  let chunks = 0,
    start = 0,
    end = 0,
    imageBytes = 0;
  for (let at = 8; at + 12 <= bytes.length; ) {
    const size = view.getUint32(at);
    const next = at + 12 + size;
    if (++chunks > 1024 || next > bytes.length) return bytes;
    const type = String.fromCharCode(bytes[at + 4]!, bytes[at + 5]!, bytes[at + 6]!, bytes[at + 7]!);
    if (at === 8) {
      if (type !== 'IHDR' || size !== 13) return bytes;
    } else if (type === 'caBX') {
      if (start || !size) return bytes;
      start = at;
      end = next;
    } else if (type === 'IDAT') {
      if (!start) return bytes;
      imageBytes += size;
    } else if (type === 'IEND') {
      if (!imageBytes || size !== 0 || next !== bytes.length || !gamePngChecksums(view)) return bytes;
      bytes.copyWithin(start, end);
      return bytes.subarray(0, bytes.length - (end - start));
    } else if (type !== 'sRGB' && type !== 'gAMA' && type !== 'cHRM') return bytes;
    at = next;
  }
  return bytes;
}

/** The textures of a game, and the end of its image provider. */
export interface GameTextures {
  /** A texture of the image at a URL, leased for the game's scope. */
  loadTexture(url: string): Promise<AssetLease<Texture>>;
  /** A texture of `width` × `height` RGBA pixels painted in code, leased for `owner` (the game's scope unless given). */
  leasePixels(
    width: number,
    height: number,
    pixels: Uint8Array | Uint8ClampedArray,
    owner?: Scope
  ): Promise<AssetLease<Texture>>;
  /** A texture of what a canvas holds now, leased for the game's scope. */
  textureFromCanvas(source: HTMLCanvasElement | OffscreenCanvas): Promise<AssetLease<Texture>>;
  /** A bounded independent texture of detached native Graphics. */
  textureFromStaticGraphics(root: DisplayObject, options: StaticGraphicsTextureOptions): Promise<AssetLease<Texture>>;
  /** After the Engine has ended: the image provider ends, and a KTX2 transcoder the game made is closed. */
  close(): Promise<void>;
}

/**
 * Registers the game's two texture types with its Engine. `ktx2`, the game's option and its Host's formats, lets it
 * load KTX2 pictures; without it a KTX2 picture is refused with `KTX2_TRANSCODER_REQUIRED`.
 */
export function createGameTextures(engine: Engine, scope: Scope, ktx2?: GameKtx2): GameTextures {
  // Keep the strict PNG decoder and its ownership contract. Route other known encodings by
  // bytes so file names, query strings and response content types cannot select a wrong decoder.
  const imageType = createAssetType<Texture>('egret.browser-game.image', isTexture);
  // A lent transcoder is used as it is; one of addresses is made by the first KTX2 picture and closed with the game.
  const transcoder = ktx2 === undefined ? undefined : createGameKtx2Transcoder(ktx2.option);
  const pendingPngBytes = new WeakMap<object, Uint8Array<ArrayBuffer>>();
  const pngTextures = new WeakSet<Texture>();
  const imageJobs = createGameImageAdmission(MAX_GAME_IMAGE_JOBS);
  const images = createBrowserTextureProvider({
    async readBytes(_ref, context) {
      const bytes = pendingPngBytes.get(context);
      if (bytes === undefined) throw new Error('Missing PNG bytes for the current image load');
      return bytes;
    }
  });
  engine.assets.register(imageType, {
    async load(ref, context) {
      // Hold the original admission budget through fetch and decode for every format.
      // Even a cancelled native decode retains its slot until the browser settles it.
      const release = await imageJobs.admit(context.signal);
      const stop = new AbortController(),
        abort = (): void => stop.abort();
      try {
        context.signal.addEventListener('abort', abort, { once: true });
        if (context.signal.aborted) throw context.signal.reason;
        let bytes: Uint8Array<ArrayBuffer>;
        try {
          const response = await globalThis.fetch(ref.id, { signal: stop.signal });
          if (!response.ok)
            throw new EgretError('WEB_PNG_READ_FAILED', {
              cause: new EgretError('BROWSER_GAME_IMAGE_FAILED', { cause: new Error(response.status + ' ' + ref.id) })
            });
          bytes = await boundedGameImageBytes(response);
        } catch (cause) {
          stop.abort();
          if (context.signal.aborted) throw context.signal.reason;
          if (cause instanceof EgretError) throw cause;
          throw new EgretError('WEB_PNG_READ_FAILED', { cause });
        }
        if (context.signal.aborted) throw context.signal.reason;
        if (isKtx2File(bytes)) {
          if (transcoder === undefined) throw new EgretError('KTX2_TRANSCODER_REQUIRED');
          const lent = await transcoder.get();
          if (context.signal.aborted) throw context.signal.reason;
          // The formats are those of the game's Host as the picture is decoded: none while it is lost, which gives RGBA.
          const texture = await decodeKtx2Texture(bytes, { transcoder: lent, formats: ktx2!.formats }, context.signal);
          if (!context.signal.aborted) return texture;
          texture.dispose();
          throw context.signal.reason;
        }
        const format = sniffBrowserImageFormat(bytes);
        if (format !== undefined && format !== 'png') {
          const texture = await decodeBrowserImage(bytes);
          if (!context.signal.aborted) return texture;
          texture.dispose();
          throw context.signal.reason;
        }
        pendingPngBytes.set(context, format === 'png' ? gamePngBytes(bytes) : bytes);
        const texture = await images.load(ref, context);
        pngTextures.add(texture);
        return texture;
      } finally {
        context.signal.removeEventListener('abort', abort);
        pendingPngBytes.delete(context);
        release();
      }
    },
    dispose(texture) {
      if (pngTextures.has(texture)) images.dispose(texture);
      else texture.dispose();
    }
  });
  // Textures painted in code: each call puts its texture under a key of its own, and its lease ends it. The key of a
  // texture that has ended names a later one, so the keys, and the IDs the Engine keeps for them, are no more than the
  // textures alive at once.
  const paintedType = createAssetType<Texture>('egret.browser-game.painted', isTexture),
    painted = new Map<string, Texture>(),
    paintedKeys = new WeakMap<Texture, string>(),
    freePaintedKeys: string[] = [];
  let paintedCount = 0;
  let staticGraphicsPending = false;
  engine.assets.register(paintedType, {
    async load(ref) {
      const texture = painted.get(ref.id);
      painted.delete(ref.id);
      if (texture === undefined) throw invalid();
      return texture;
    },
    dispose(texture) {
      const key = paintedKeys.get(texture);
      paintedKeys.delete(texture);
      // Its entry has left the Engine's routing, so its key is free for a later texture.
      if (key !== undefined) freePaintedKeys.push(key);
      texture.dispose();
    }
  });
  const leasePixels = async (
    width: number,
    height: number,
    pixels: Uint8Array | Uint8ClampedArray,
    owner = scope
  ): Promise<AssetLease<Texture>> => {
    if (
      !whole(width) ||
      !whole(height) ||
      !(pixels instanceof Uint8Array || pixels instanceof Uint8ClampedArray) ||
      pixels.length !== width * height * 4
    )
      throw invalid();
    let texture: Texture;
    try {
      texture = createTexture(
        createImageData2D({ width, height, pixels: new Uint8Array(pixels) as Uint8Array<ArrayBuffer> })
      );
    } catch (cause) {
      // Larger than the 2D image limits: 4,096 pixels on an edge, 4,194,304 in all.
      throw new EgretError('BROWSER_GAME_OPTIONS_INVALID', { cause });
    }
    const key = freePaintedKeys.pop() ?? 'painted-' + ++paintedCount;
    painted.set(key, texture);
    paintedKeys.set(texture, key);
    try {
      const lease = await engine.assets.acquire(createAssetRef(paintedType, key), { signal: owner.signal });
      try {
        return owner.use(lease);
      } catch (cause) {
        lease.release();
        throw cause;
      }
    } finally {
      // Not loaded (the scope ended first): the texture is ended here, and its key is free again.
      if (painted.delete(key)) {
        paintedKeys.delete(texture);
        freePaintedKeys.push(key);
        texture.dispose();
      }
    }
  };
  return {
    async loadTexture(url: string) {
      if (typeof url !== 'string' || url === '') throw invalid();
      return scope.use(await engine.assets.acquire(createAssetRef(imageType, url), { signal: scope.signal }));
    },
    leasePixels,
    async textureFromCanvas(source: HTMLCanvasElement | OffscreenCanvas) {
      if (source === null || typeof source !== 'object' || typeof source.getContext !== 'function') throw invalid();
      const { width, height } = source;
      if (!whole(width) || !whole(height)) throw invalid();
      let context = source.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
      if (context === null) {
        // A canvas of another kind of context: drawn onto a 2D canvas of its size, and read there.
        const copy =
          typeof OffscreenCanvas === 'function'
            ? new OffscreenCanvas(width, height)
            : Object.assign(document.createElement('canvas'), { width, height });
        context = copy.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
        if (context === null) throw invalid();
        context.drawImage(source, 0, 0);
      }
      return leasePixels(width, height, context.getImageData(0, 0, width, height).data);
    },
    async textureFromStaticGraphics(root: DisplayObject, options: StaticGraphicsTextureOptions) {
      if (staticGraphicsPending) throw new EgretError('STATIC_GRAPHICS_PENDING');
      staticGraphicsPending = true;
      try {
        const extent = admitStaticGraphicsTextureOptions(options);
        const cancelled = () => scope.signal.aborted || extent.signal?.aborted === true;
        if (cancelled()) throw new EgretError('STATIC_GRAPHICS_CANCELED');
        try {
          // An action can request preparation during the existing Play update. Capture after its stack returns.
          await Promise.resolve();
          if (cancelled()) throw new EgretError('STATIC_GRAPHICS_CANCELED');
          const capture = readDetachedGraphicsCapture(engine);
          if (!capture) throw new EgretError('FRAME_STAGE_INVALID');
          const frame = capture(root, {
            width: extent.width,
            height: extent.height,
            clearAlpha: 0,
            outputAlpha: 'premultiplied'
          });
          const pixels = await rasterizeStaticGraphics(frame, extent, cancelled);
          if (cancelled()) throw new EgretError('STATIC_GRAPHICS_CANCELED');
          const lease = await leasePixels(extent.pixelWidth, extent.pixelHeight, pixels);
          if (cancelled()) {
            lease.release();
            throw new EgretError('STATIC_GRAPHICS_CANCELED');
          }
          return lease;
        } catch (cause) {
          if (cancelled() && (!(cause instanceof EgretError) || cause.code !== 'STATIC_GRAPHICS_CANCELED'))
            throw new EgretError('STATIC_GRAPHICS_CANCELED', { cause });
          throw cause;
        }
      } finally {
        staticGraphicsPending = false;
      }
    },
    close: async () => {
      transcoder?.close();
      await images.close();
    }
  };
}
