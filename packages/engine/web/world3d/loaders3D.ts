// SPDX-License-Identifier: Apache-2.0
// Browser loaders: fetch and decode images into textures, and load glTF
// assets with their external buffers and images resolved against the file URL.
import type { RegionLoad3D } from './regionStream3D.js';
import { World3DError } from '../../rendering/world3d/core3D.js';
import { keepEncodedImage3D } from '../../rendering/world3d/EncodedImages3D.js';
import { loadGltf3D } from '../../rendering/world3d/Gltf3D.js';
import type { GltfAsset3D, GltfImageRequest3D, GltfLoadOptions3D } from '../../rendering/world3d/Gltf3D.js';
import { isKtx23D, parseKtx23D } from '../../rendering/world3d/Ktx23D.js';
import type { Ktx2Options3D } from '../../rendering/world3d/Ktx23D.js';
import { createStreamedTexture3D } from '../../rendering/world3d/StreamedTexture3D.js';
import type {
  StreamedTexture3D,
  StreamedTextureOptions3D,
  TextureRangeReader3D
} from '../../rendering/world3d/StreamedTexture3D.js';
import { CubeTexture3D, Texture3D, isHalfFloatPixels3D } from '../../rendering/world3d/Texture3D.js';
import type { TextureOptions3D, TextureSource3D } from '../../rendering/world3d/Texture3D.js';

/** How a 3D asset is loaded: a signal that cancels it, and the most bytes it reads. */
export interface LoadOptions3D {
  readonly signal?: AbortSignal;
  /** Upper bound for one downloaded file, in bytes. Defaults to 256 MiB. */
  readonly maxBytes?: number;
  /** Budget the start of parsing and image decodes through a region stream. */
  readonly schedule?: RegionLoad3D['schedule'];
}

/** Texture loading options; `transcodeKtx2` handles KTX2 payloads the built-in reader cannot use directly. */
export interface TextureLoadOptions3D extends TextureOptions3D, LoadOptions3D {
  readonly transcodeKtx2?: Ktx2Options3D['transcode'];
  readonly maxKtx2Edge?: number;
  /** Give 'normal' for a normal map: `transcodeKtx2` may then pick BC5. A normal map also needs `colorSpace: 'linear'`. */
  readonly usage?: 'normal';
}
/** glTF loading options: download limits plus the optional KTX2, meshopt and Draco decoders. */
export interface GltfUrlLoadOptions3D
  extends LoadOptions3D,
    Pick<GltfLoadOptions3D, 'transcodeKtx2' | 'maxKtx2Edge' | 'decodeMeshopt' | 'decodeDraco' | 'keepImageBytes'> {
  /** Borrow cached root file bytes instead of downloading them. Relative URIs still resolve against the URL. */
  readonly bytes?: Uint8Array;
}

const DEFAULT_MAX_BYTES = 268435456;

function byteLimit(options: LoadOptions3D): number {
  const limit = options.maxBytes ?? DEFAULT_MAX_BYTES;
  if (!Number.isSafeInteger(limit) || limit < 0) throw new World3DError('WORLD3D_INPUT_INVALID', 'maxBytes');
  return limit;
}
function checkActive(options: LoadOptions3D): void {
  if (options.signal?.aborted)
    throw new World3DError('WORLD3D_RESOURCE_FAILED', 'load cancelled', options.signal.reason);
}
export async function fetchBytes(url: string, options: LoadOptions3D): Promise<Uint8Array> {
  const limit = byteLimit(options);
  checkActive(options);
  let response: Response;
  try {
    response = await fetch(url, options.signal ? { signal: options.signal } : {});
  } catch (cause) {
    throw new World3DError('WORLD3D_RESOURCE_FAILED', url, cause);
  }
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (!response.ok || declared > limit) {
    void response.body?.cancel().catch(() => {});
    if (!response.ok) throw new World3DError('WORLD3D_RESOURCE_FAILED', url + ' (HTTP ' + response.status + ')');
    throw new World3DError('WORLD3D_BUDGET', url);
  }
  const reader = response.body?.getReader();
  if (!reader) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > limit) throw new World3DError('WORLD3D_BUDGET', url);
    return bytes;
  }
  // Count decoded bytes, even with chunked transfers or content encoding. Preallocate
  // only for moderate known lengths, after data arrives, and tolerate incorrect hints.
  const chunks: Uint8Array[] = [];
  let length = 0;
  let direct: Uint8Array | undefined;
  // A cache or host response may keep reading even when the original fetch signal is aborted.
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  options.signal?.addEventListener('abort', cancel, { once: true });
  try {
    checkActive(options);
    for (;;) {
      const { done, value } = await reader.read();
      checkActive(options);
      if (done) break;
      if (!value.length) continue;
      if (value.length > limit - length) throw new World3DError('WORLD3D_BUDGET', url);
      if (
        !length &&
        Number.isSafeInteger(declared) &&
        declared > value.length &&
        declared <= 32 * 1024 * 1024 &&
        !response.headers.has('content-encoding')
      )
        direct = new Uint8Array(declared);
      if (direct && length + value.length <= direct.length) direct.set(value, length);
      else {
        if (direct) {
          chunks.push(direct.subarray(0, length));
          direct = undefined;
        }
        chunks.push(value);
      }
      length += value.length;
    }
  } catch (error) {
    // The signal may have fired before a host returned the response. Cancelling a closed reader is safe.
    cancel();
    if (error instanceof World3DError) throw error;
    throw new World3DError('WORLD3D_RESOURCE_FAILED', url, error);
  } finally {
    options.signal?.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
  if (direct) return direct.length === length ? direct : direct.slice(0, length);
  if (chunks.length === 1) return chunks[0]!;
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}
async function decode(blob: Blob, url: string, flipY = false): Promise<ImageBitmap> {
  // Decode without color-space conversion or premultiplication: the renderer handles both.
  // Rows are flipped here because WebGL ignores its unpack flip flag for ImageBitmap sources.
  try {
    return await createImageBitmap(blob, {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
      imageOrientation: flipY ? 'flipY' : 'from-image'
    });
  } catch (cause) {
    throw new World3DError('WORLD3D_RESOURCE_FAILED', 'image decode: ' + url, cause);
  }
}

async function decodeStep<T>(options: LoadOptions3D, start: () => Promise<T>): Promise<T> {
  const run = () => {
    checkActive(options);
    return start();
  };
  return options.schedule ? options.schedule('decode', run) : run();
}

function textureOptions(options: TextureLoadOptions3D): TextureOptions3D {
  const {
    signal: _signal,
    maxBytes: _maxBytes,
    schedule: _schedule,
    maxKtx2Edge: _edge,
    transcodeKtx2: _transcode,
    usage: _usage,
    ...rest
  } = options;
  return rest;
}
/**
 * Load an image or KTX2 file as a texture. `flipY` defaults to true so V = 0 is the bottom
 * row, matching the built-in primitives.
 */
export async function loadTexture3D(url: string, options: TextureLoadOptions3D = {}): Promise<Texture3D> {
  const bytes = await fetchBytes(url, options);
  if (isKtx23D(bytes)) {
    // KTX2 rows are stored top-down and cannot be flipped once block-compressed. A colour space the caller chose
    // reaches the transcoder, which picks a format the device samples in it.
    const parsed = await decodeStep(options, () =>
      parseKtx23D(bytes, {
        ...(options.transcodeKtx2 ? { transcode: options.transcodeKtx2 } : {}),
        ...(options.maxKtx2Edge === undefined ? {} : { maxEdge: options.maxKtx2Edge }),
        ...(options.colorSpace === undefined ? {} : { colorSpace: options.colorSpace }),
        ...(options.usage === undefined ? {} : { usage: options.usage })
      })
    );
    checkActive(options);
    const { source } = parsed;
    const levels =
      'levels' in source ? source.levels.length : isHalfFloatPixels3D(source) ? 1 + (source.mips?.length ?? 0) : 1;
    return new Texture3D(source, {
      ...textureOptions(options),
      colorSpace: options.colorSpace ?? parsed.colorSpace,
      flipY: false,
      mipmaps: levels > 1,
      name: options.name ?? url
    });
  }
  const bitmap = await decodeStep(options, () => decode(new Blob([bytes as BlobPart]), url, options.flipY ?? true));
  try {
    checkActive(options);
    // The bitmap is already oriented, so the texture itself must not flip again.
    const texture = new Texture3D(bitmap, { ...textureOptions(options), flipY: false, name: options.name ?? url });
    texture.onDispose(() => bitmap.close());
    return texture;
  } catch (error) {
    bitmap.close();
    throw error;
  }
}
/** Load six square images in +X, -X, +Y, -Y, +Z, -Z order as a cube texture. */
export async function loadCubeTexture3D(
  urls: readonly string[],
  options: TextureOptions3D & LoadOptions3D = {}
): Promise<CubeTexture3D> {
  if (!Array.isArray(urls) || urls.length !== 6) throw new World3DError('WORLD3D_INPUT_INVALID', 'cube urls');
  const settled = await Promise.allSettled(
    urls.map(async url => {
      const bytes = await fetchBytes(url, options);
      return decodeStep(options, () => decode(new Blob([bytes as BlobPart]), url));
    })
  );
  const bitmaps = settled.flatMap(result => (result.status === 'fulfilled' ? [result.value] : []));
  const failure = settled.find(result => result.status === 'rejected');
  const close = () => {
    for (const bitmap of bitmaps) bitmap.close();
  };
  try {
    if (failure) throw failure.reason;
    checkActive(options);
    const edge = bitmaps[0]!.width;
    if (!edge || bitmaps.some(face => face.width !== edge || face.height !== edge))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'cube face dimensions');
    const texture = new CubeTexture3D(bitmaps, { ...textureOptions(options), name: options.name ?? urls[0]! });
    texture.onDispose(close);
    return texture;
  } catch (error) {
    close();
    throw error;
  }
}

/** Load a .glb or .gltf file; relative buffer and image URIs resolve against `url`. */
export async function loadGltfFromUrl3D(url: string, options: GltfUrlLoadOptions3D = {}): Promise<GltfAsset3D> {
  const base = new URL(url, typeof location === 'undefined' ? 'http://localhost/' : location.href);
  const resolve = (uri: string): string => new URL(uri, base).href;
  const bitmaps: ImageBitmap[] = [];
  const deferred = <T>(start: () => Promise<T>): Promise<T> => {
    const run = () => {
      if (abandoned || options.signal?.aborted) throw new World3DError('WORLD3D_RESOURCE_FAILED', 'glTF cancelled');
      return start();
    };
    return options.schedule ? options.schedule('decode', run) : run();
  };
  let abandoned = false;
  const closeBitmaps = (): void => {
    for (const bitmap of bitmaps.splice(0)) bitmap.close();
  };
  const decodeImage = async (request: GltfImageRequest3D): Promise<TextureSource3D> => {
    const bytes = request.bytes ?? (await fetchBytes(resolve(request.uri ?? ''), options));
    const bitmap = await deferred(() =>
      decode(
        new Blob([bytes as BlobPart], request.mimeType ? { type: request.mimeType } : {}),
        request.uri ?? 'embedded image ' + request.index
      )
    );
    // A sibling decode can reject before this ImageBitmap becomes available.
    if (abandoned) {
      bitmap.close();
      throw new World3DError('WORLD3D_RESOURCE_FAILED', 'asset already failed: ' + base.href);
    }
    bitmaps.push(bitmap);
    // The core keeps the pictures inside the file; those beside it are fetched here.
    if (options.keepImageBytes && request.bytes === undefined) keepEncodedImage3D(bitmap, bytes);
    return bitmap;
  };
  try {
    const bytes = options.bytes ?? (await fetchBytes(base.href, options));
    if (!(bytes instanceof Uint8Array)) throw new World3DError('WORLD3D_INPUT_INVALID', 'glTF bytes');
    if (bytes.byteLength > byteLimit(options)) throw new World3DError('WORLD3D_BUDGET', base.href);
    const asset = await deferred(() =>
      loadGltf3D(bytes, {
        decodeImage,
        loadBuffer: uri => fetchBytes(resolve(uri), options),
        ...(options.transcodeKtx2 ? { transcodeKtx2: options.transcodeKtx2 } : {}),
        ...(options.maxKtx2Edge === undefined ? {} : { maxKtx2Edge: options.maxKtx2Edge }),
        ...(options.keepImageBytes ? { keepImageBytes: true } : {}),
        ...(options.decodeMeshopt ? { decodeMeshopt: options.decodeMeshopt } : {}),
        ...(options.decodeDraco ? { decodeDraco: options.decodeDraco } : {})
      })
    );
    if (options.signal?.aborted) {
      asset.dispose();
      throw new World3DError('WORLD3D_RESOURCE_FAILED', 'glTF cancelled');
    }
    const dispose = asset.dispose.bind(asset);
    // Close decoded bitmaps together with the rest of the asset.
    return {
      ...asset,
      dispose: () => {
        try {
          dispose();
        } finally {
          closeBitmaps();
        }
      }
    };
  } catch (cause) {
    abandoned = true;
    closeBitmaps();
    throw cause;
  }
}

/**
 * Open a KTX2 file whose large levels are read from the server while the game runs, as many as the picture shows. The
 * server must answer range requests (`Accept-Ranges: bytes`); one that sends whole files works too, but then the whole
 * file stays in memory. `maxBytes` limits such a file. The file is stored without supercompression, as
 * `tools/encode-textures3d.mjs` writes it.
 */
export async function loadStreamedTexture3D(
  url: string,
  options: StreamedTextureOptions3D & Pick<LoadOptions3D, 'maxBytes'> = {}
): Promise<StreamedTexture3D> {
  const { maxBytes = DEFAULT_MAX_BYTES, ...rest } = options;
  byteLimit({ maxBytes });
  return createStreamedTexture3D(rangeReader(url, maxBytes), { ...rest, name: options.name ?? url });
}
function rangeReader(url: string, maxBytes: number): TextureRangeReader3D {
  let whole: Uint8Array | undefined;
  return async (offset, length, signal) => {
    if (whole) return whole.subarray(offset, offset + length);
    const failed = (reason: string, cause?: unknown): never => {
      throw new World3DError('WORLD3D_RESOURCE_FAILED', url + ' (' + reason + ')', cause);
    };
    let response: Response, bytes: Uint8Array;
    try {
      response = await fetch(url, {
        headers: { Range: 'bytes=' + offset + '-' + (offset + length - 1) },
        ...(signal instanceof AbortSignal ? { signal } : {})
      });
      if (response.ok && response.status !== 206 && Number(response.headers.get('content-length') ?? 0) > maxBytes) {
        void response.body?.cancel().catch(() => {});
        throw new World3DError('WORLD3D_BUDGET', url + ': the server sends whole files, and this one passes maxBytes');
      }
      bytes = new Uint8Array(await response.arrayBuffer());
    } catch (cause) {
      return cause instanceof World3DError ? Promise.reject(cause) : failed('range request', cause);
    }
    if (!response.ok) return failed('HTTP ' + response.status);
    if (response.status === 206) return bytes;
    if (bytes.byteLength > maxBytes) throw new World3DError('WORLD3D_BUDGET', url);
    whole = bytes;
    return whole.subarray(offset, offset + length);
  };
}
