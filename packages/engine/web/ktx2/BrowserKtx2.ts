// SPDX-License-Identifier: Apache-2.0
// KTX2 pictures in the browser: the Basis Universal transcoder on the page's thread or in workers, and the decode of
// a 2D picture for a page. The steps are the rendering layer's; this module starts the workers, reads addresses
// against the page and turns neutral refusals into Egret errors. The engine ships no transcoder: the application
// hosts the official basis_transcoder.js and basis_transcoder.wasm, with their licence.
import { EgretError } from '@egret/runtime';
import type { CancellationSignal, CompressedImageFormat2D } from '@egret/contracts';
import { Ktx2ContainerError } from '../../rendering/ktx2Container.js';
import { Ktx2TranscodeError, createBasisTranscoder } from '../../rendering/ktx2Basis.js';
import type {
  BasisModule,
  Ktx2TranscodeRequest,
  Ktx2TranscodeResult,
  Ktx2TranscodeTarget,
  Ktx2Transcoder
} from '../../rendering/ktx2Basis.js';
import { BASIS_WORKER_SOURCE, createBasisWorkerPool } from '../../rendering/ktx2BasisWorker.js';
import { readKtx2ImageInfo2D, transcodeKtx2Image2D } from '../../rendering/ktx2Image2D.js';
import type { Ktx2Image2D, Ktx2ImageInfo2D, Ktx2ImageOptions2D } from '../../rendering/ktx2Image2D.js';

/**
 * The parts of an initialized Basis Universal transcoder module, `await BASIS()` of the official
 * `basis_transcoder.js`, that are called: `initializeBasis` and the methods of its `KTX2File`.
 */
export type BasisModule2D = BasisModule;
/**
 * Transcodes KTX 2.0 files without blocking its caller. A request whose signal is aborted before it starts is
 * withdrawn; one already started finishes, and its result is dropped. `close` ends the transcoder: what it has not
 * finished is refused with `KTX2_TRANSCODER_CLOSED`, and so is every later request.
 */
export type Ktx2Transcoder2D = Ktx2Transcoder;
/** What to transcode: a whole KTX 2.0 file, the target, and the levels from `firstLevel` for `levelCount` levels. */
export type Ktx2TranscodeRequest2D = Ktx2TranscodeRequest;
/** A transcoded file: the size of its first transcoded level, whether it stores alpha, and the bytes of each level. */
export type Ktx2TranscodeResult2D = Ktx2TranscodeResult;
/** The formats a Basis Universal payload is transcoded to: 4 x 4 blocks of a GPU format, or RGBA, 8 bits a channel. */
export type Ktx2TranscodeTarget2D = Ktx2TranscodeTarget;

/** Where the workers of `createBasisWorkerTranscoder2D` find the transcoder, and how many there may be. */
export interface BasisWorkerTranscoderOptions2D {
  /**
   * The address of the official `basis_transcoder.js` the application hosts; a relative one is read against the
   * page.
   */
  readonly transcoderUrl: string;
  /** The address of its `basis_transcoder.wasm`; a relative one is read against the page. */
  readonly wasmUrl: string;
  /** How many workers may transcode at once, 1 to 4; 1 when left out. */
  readonly workers?: number;
}

/**
 * The `ktx2` option of `createBrowserGame` and `play`, which a game needs to load KTX2 pictures. `{ transcoder }` lends
 * the game a transcoder the application made and keeps: the game does not close it. `{ transcoderUrl, wasmUrl,
 * workers }` names the official transcoder the application hosts: the game makes `createBasisWorkerTranscoder2D` of
 * it when it loads its first KTX2 picture, and closes it when the game ends.
 */
export type BrowserKtx2Options = { readonly transcoder: Ktx2Transcoder2D } | BasisWorkerTranscoderOptions2D;

/**
 * The `ktx2` option of a loader of textures: `decodeBrowserImage`, `createBrowserImageTextureProvider` and
 * `createManifestContentLoader`. The loader borrows the transcoder and never closes it.
 */
export interface Ktx2TextureOptions2D {
  readonly transcoder: Ktx2Transcoder2D;
  /**
   * The block formats of the Host that draws the textures, as its `compressedPageFormats` lists them, or a function
   * that gives them: `() => host.compressedPageFormats ?? []`. A function is called once for each picture, as it is decoded,
   * so pictures follow the Host through a lost and restored context or device. A picture is transcoded to the first
   * of ASTC 4x4, BC7 and ETC2 RGBA8 listed, or to RGBA when none is.
   */
  readonly formats: readonly CompressedImageFormat2D[] | (() => readonly CompressedImageFormat2D[]);
}

/**
 * The Egret error for a refusal of the shared steps; an Egret error, and the reason of an aborted signal, pass as they
 * are.
 */
function egretError(error: unknown, signal?: CancellationSignal): unknown {
  if (error instanceof EgretError) return error;
  if (signal !== undefined)
    try {
      if (signal.aborted && signal.reason === error) return error;
    } catch {
      // A signal that cannot be read is not the reason of this refusal.
    }
  if (error instanceof Ktx2ContainerError) return new EgretError('KTX2_INVALID', { cause: error });
  if (error instanceof Ktx2TranscodeError) {
    if (error.reason === 'closed') return new EgretError('KTX2_TRANSCODER_CLOSED');
    if (error.reason === 'invalid' || error.reason === 'rejected')
      return new EgretError('KTX2_INVALID', { cause: error });
  }
  return new EgretError('KTX2_TRANSCODE_FAILED', { cause: error });
}
function invalid(message: string, cause?: unknown): EgretError {
  return new EgretError('KTX2_INVALID', {
    cause: new Ktx2TranscodeError('invalid', message, cause === undefined ? undefined : { cause })
  });
}
/** A transcoder whose refusals are Egret errors. */
function egretTranscoder(inner: Ktx2Transcoder, close: () => void): Ktx2Transcoder {
  const transcoder: Ktx2Transcoder = {
    transcode(request, signal) {
      let pending: Promise<Ktx2TranscodeResult>;
      try {
        pending = inner.transcode(request, signal);
      } catch (error) {
        return Promise.reject(egretError(error, signal));
      }
      return pending.then(undefined, (error: unknown) => {
        throw egretError(error, signal);
      });
    },
    close
  };
  return Object.freeze(transcoder);
}

/**
 * A transcoder that runs an initialized Basis Universal module, `await BASIS()` of the official
 * `basis_transcoder.js`, on the page's thread: the page waits while the module works, which for a large picture is
 * long enough to miss frames; `createBasisWorkerTranscoder2D` keeps that work off the page. The module is initialized
 * on the first request; `close` refuses later requests and leaves the module to its owner.
 */
export function createBasisTranscoder2D(basis: BasisModule2D): Ktx2Transcoder2D {
  let inner: Ktx2Transcoder;
  try {
    inner = createBasisTranscoder(basis);
  } catch (error) {
    throw egretError(error);
  }
  return egretTranscoder(inner, () => inner.close());
}

/** The page's own address, against which relative addresses are read, if there is a page. */
function pageAddress(): string | undefined {
  if (typeof document !== 'undefined' && typeof document.baseURI === 'string') return document.baseURI;
  if (typeof location !== 'undefined' && typeof location.href === 'string') return location.href;
  return undefined;
}
function address(value: unknown, label: string): string {
  if (typeof value !== 'string' || value === '') throw invalid(label + ' is not an address');
  const base = pageAddress();
  try {
    return new URL(value, base).href;
  } catch (cause) {
    throw invalid(label + ' is not an address' + (base === undefined ? ' this page can read' : ''), cause);
  }
}
function read(options: object, key: string): unknown {
  try {
    return (options as Record<string, unknown>)[key];
  } catch (cause) {
    throw invalid(key + ' could not be read', cause);
  }
}

/**
 * A transcoder that runs the official Basis Universal transcoder in workers, so the page does not wait for it. The
 * workers start when requests need them, at most `workers` of them, each loading the script and the WebAssembly
 * from the two addresses, which are read against the page first. Requests wait in order for a worker; one withdrawn
 * by its signal before a worker has it never reaches one, and one a worker already has finishes there and its
 * result is dropped. A worker that cannot be started or cannot load the transcoder refuses what waits with
 * `KTX2_TRANSCODE_FAILED`, the cause attached; the next request starts a new one. `close` ends every worker and
 * refuses what is unfinished with `KTX2_TRANSCODER_CLOSED`. The workers run from a script the engine makes as a
 * `blob:` address, which a page's content security policy must allow as a worker source.
 */
export function createBasisWorkerTranscoder2D(options: BasisWorkerTranscoderOptions2D): Ktx2Transcoder2D {
  if (typeof options !== 'object' || options === null) throw invalid('the options are an object');
  const transcoderInput = read(options, 'transcoderUrl'),
    wasmInput = read(options, 'wasmUrl'),
    workersInput = read(options, 'workers');
  const transcoderUrl = address(transcoderInput, 'transcoderUrl'),
    wasmUrl = address(wasmInput, 'wasmUrl'),
    workers = workersInput ?? 1;
  if (typeof workers !== 'number' || !Number.isSafeInteger(workers) || workers < 1 || workers > 4)
    throw invalid('workers is a whole number from 1 to 4');
  let script: string | undefined,
    closed = false;
  const pool = createBasisWorkerPool({
    transcoderUrl,
    wasmUrl,
    workers,
    start(events) {
      script ??= URL.createObjectURL(new Blob([BASIS_WORKER_SOURCE], { type: 'text/javascript' }));
      const worker = new Worker(script, { name: 'egret-basis-transcoder' });
      worker.addEventListener('message', event => events.message(event.data));
      worker.addEventListener('messageerror', () =>
        events.error(new Error('a message of the worker could not be read'))
      );
      worker.addEventListener('error', event => {
        // The pool reports it; the page's console need not.
        event.preventDefault();
        events.error(
          new Error(typeof event.message === 'string' && event.message !== '' ? event.message : 'the worker failed')
        );
      });
      return {
        post: (message, transfer) => worker.postMessage(message, [...transfer]),
        terminate: () => worker.terminate()
      };
    }
  });
  return egretTranscoder(pool, () => {
    if (closed) return;
    closed = true;
    pool.close();
    if (script !== undefined) URL.revokeObjectURL(script);
    script = undefined;
  });
}

/**
 * Decodes a KTX2 picture of the Egret content build for a 2D page: to blocks of the first format of
 * `options.formats` in the order ASTC 4x4, BC7, ETC2 RGBA8, or to RGBA with straight alpha when it lists none.
 * `width` and `height` are the picture's own; blocks cover it rounded up to multiples of 4, and a page shows the
 * picture as the region of that size at the top left. A file that is not such a picture is refused with
 * `KTX2_INVALID`, a transcoder that fails with `KTX2_TRANSCODE_FAILED`, and an aborted signal rejects with its reason.
 */
export async function decodeKtx2Image2D(
  bytes: Uint8Array,
  options: Ktx2ImageOptions2D,
  signal?: CancellationSignal
): Promise<Ktx2Image2D> {
  try {
    return await transcodeKtx2Image2D(bytes, options, signal);
  } catch (error) {
    throw egretError(error, signal);
  }
}

/**
 * Checks a KTX2 picture of the Egret content build without transcoding it: its size, the picture's own, and whether
 * it stores alpha. A file that is not such a picture is refused with `KTX2_INVALID`, its cause naming the check.
 */
export function inspectKtx2Image2D(bytes: Uint8Array): Ktx2ImageInfo2D {
  try {
    return readKtx2ImageInfo2D(bytes);
  } catch (error) {
    throw egretError(error);
  }
}
