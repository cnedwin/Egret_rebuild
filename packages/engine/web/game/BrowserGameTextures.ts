// SPDX-License-Identifier: Apache-2.0
// The textures of a browser game: images it loads from the page, and pixels painted in code or read from a canvas.
// An image is fetched only when `loadTexture` asks for it, at most four at a time, and decoded by its bytes: a KTX2
// picture is transcoded for the game's Host with the transcoder of the game's `ktx2` option.
import { EgretError } from '@egret/runtime';
import {
  createAssetRef,
  createAssetType,
  createImageData2D,
  createTexture,
  createWritableTexture,
  isTexture
} from '@egret/engine';
import type { AssetLease, DisplayObject, Engine, Scope, Texture, WritableTexture } from '@egret/engine';
import { admitStaticGraphicsTextureOptions, rasterizeStaticGraphics } from '../shared/staticGraphicsTexture.js';
import type { StaticGraphicsTextureOptions } from '../shared/staticGraphicsTexture.js';
import { createBrowserTextureProvider } from '../image.js';
import { decodeBrowserImage, sniffBrowserImageFormat, textureFromCanvas } from '../resources/BrowserImageTextures.js';
import { createGameKtx2Transcoder, decodeKtx2Texture, isKtx2File } from '../ktx2/ktx2Textures.js';
import type { GameKtx2 } from '../ktx2/ktx2Textures.js';
import { createGameImageAdmission } from './GameImageAdmission.js';
import { readDetachedGraphicsCapture, watchLoadedTextures } from '#egret-textured-frame-state';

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

// The CRC-32 of every chunk. The strict provider has walked the chunks to the end of the file, so each is complete.
function pngChecksumsHold(bytes: Uint8Array<ArrayBuffer>): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const table = new Uint32Array(256);
  for (let i = 0; i < table.length; i++) {
    let value = i;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
    table[i] = value;
  }
  for (let at = 8; at < bytes.length; ) {
    const checksum = at + 8 + view.getUint32(at);
    let crc = 0xffffffff;
    for (let i = at + 4; i < checksum; i++) crc = (crc >>> 8) ^ table[(crc ^ bytes[i]!) & 255]!;
    if (~crc >>> 0 !== view.getUint32(checksum)) return false;
    at = checksum + 4;
  }
  return true;
}

// A PNG of a kind the strict provider does not read: with a palette, of greys, of 16 bits, interlaced, with a colour
// profile or with other chunks. The provider has checked its structure, and its size from the header.
async function decodeOtherPng(bytes: Uint8Array<ArrayBuffer>): Promise<Texture> {
  if (!pngChecksumsHold(bytes))
    throw new EgretError('WEB_PNG_STRUCTURE_INVALID', { cause: new TypeError('PNG chunk checksum differs') });
  try {
    // `decodeBrowserImage` would try an <img> next, which shows a damaged PNG as a blank or a half picture.
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    try {
      return textureFromCanvas(bitmap);
    } finally {
      bitmap.close();
    }
  } catch (cause) {
    throw new EgretError('WEB_PNG_DECODE_FAILED', { cause });
  }
}

type TextureImage = Texture['imageData'] | NonNullable<Texture['compressedImageData']>;
/** The part of a Host that uploads images before a frame draws them. */
interface ImageHost {
  prepareSharedImages?(
    images: readonly TextureImage[],
    options?: { readonly mipmaps?: boolean; readonly ahead?: boolean }
  ): Promise<boolean>;
}
const imageOf = (texture: Texture): TextureImage => texture.compressedImageData ?? texture.imageData;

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
  /** A transparent texture whose pixels are written later, leased for the game's scope. */
  createWritableTexture(width: number, height: number): Promise<AssetLease<WritableTexture>>;
  /** A texture of what a canvas holds now, leased for the game's scope. */
  textureFromCanvas(source: HTMLCanvasElement | OffscreenCanvas): Promise<AssetLease<Texture>>;
  /** A bounded independent texture of detached native Graphics. */
  textureFromStaticGraphics(root: DisplayObject, options: StaticGraphicsTextureOptions): Promise<AssetLease<Texture>>;
  /** Uploads textures before a frame draws them; whether all of them are on the device. */
  prepareTextures(
    textures: readonly (Texture | AssetLease<Texture>)[],
    options?: { readonly mipmaps?: boolean }
  ): Promise<boolean>;
  /** After the Engine has ended: the image provider ends, and a KTX2 transcoder the game made is closed. */
  close(): Promise<void>;
}

/**
 * Registers the game's two texture types with its Engine. `ktx2`, the game's option and its Host's formats, lets it
 * load KTX2 pictures; without it a KTX2 picture is refused with `KTX2_TRANSCODER_REQUIRED`.
 */
export function createGameTextures(engine: Engine, scope: Scope, ktx2?: GameKtx2, host?: ImageHost): GameTextures {
  // Whatever loads a texture through the Engine's assets, the Host has it on the device before it is drawn, if it can.
  watchLoadedTextures(engine, texture => void host?.prepareSharedImages?.([imageOf(texture)], { ahead: true }));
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
        if (format === undefined || format === 'png') {
          pendingPngBytes.set(context, bytes);
          try {
            const texture = await images.load(ref, context);
            pngTextures.add(texture);
            return texture;
          } catch (cause) {
            if (!(cause instanceof EgretError) || cause.code !== 'WEB_PNG_PROFILE_UNSUPPORTED') throw cause;
          }
        }
        const texture = await (format === 'png' ? decodeOtherPng(bytes) : decodeBrowserImage(bytes));
        if (!context.signal.aborted) return texture;
        texture.dispose();
        throw context.signal.reason;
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
    return leaseMade(texture, owner);
  };
  /** Puts a texture made in code under the Engine's assets, whose lease ends it. */
  const leaseMade = async <T extends Texture>(texture: T, owner: Scope): Promise<AssetLease<T>> => {
    const key = freePaintedKeys.pop() ?? 'painted-' + ++paintedCount;
    painted.set(key, texture);
    paintedKeys.set(texture, key);
    try {
      const lease = await engine.assets.acquire(createAssetRef(paintedType, key), { signal: owner.signal });
      try {
        // The lease of the texture given: its own type is the asset type of every painted texture.
        return owner.use(lease) as unknown as AssetLease<T>;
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
    async prepareTextures(textures, options = {}) {
      if (!Array.isArray(textures) || options === null || typeof options !== 'object') throw invalid();
      const images = textures.map((item: unknown) => {
        const texture = isTexture(item) ? item : (item as AssetLease<unknown> | undefined)?.value;
        if (!isTexture(texture)) throw invalid();
        return imageOf(texture);
      });
      return (await host?.prepareSharedImages?.(images, { mipmaps: options.mipmaps === true })) ?? false;
    },
    async loadTexture(url: string) {
      if (typeof url !== 'string' || url === '') throw invalid();
      return scope.use(await engine.assets.acquire(createAssetRef(imageType, url), { signal: scope.signal }));
    },
    leasePixels,
    async createWritableTexture(width: number, height: number) {
      if (!whole(width) || !whole(height)) throw invalid();
      let texture: WritableTexture;
      try {
        texture = createWritableTexture(width, height);
      } catch (cause) {
        throw new EgretError('BROWSER_GAME_OPTIONS_INVALID', { cause });
      }
      return leaseMade(texture, scope);
    },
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
