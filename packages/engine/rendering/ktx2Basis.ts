// SPDX-License-Identifier: Apache-2.0
// Basis Universal transcoding of KTX 2.0 files, shared by 2D pages and World3D. The official transcoder is a
// WebAssembly module the application loads itself; this module calls only the documented methods of its KTX2File.
// It defines the asynchronous transcoder both dimensions use and a same-thread implementation of it, and gives the
// World3D adapter the steps it runs in its own order. Errors carry a neutral reason; each caller turns them into its
// own error type. Nothing here touches the DOM.
import type { CancellationSignal } from '@egret/contracts';
import { isKtx2File } from './ktx2Container.js';

/** The formats a Basis Universal payload is transcoded to: 4 x 4 blocks of a GPU format, or RGBA, 8 bits a channel. */
export type Ktx2TranscodeTarget = 'astc-4x4' | 'bc7' | 'etc2-rgba8' | 'etc2-rgb8' | 'bc3' | 'bc1' | 'rgba8';

/** The transcoder's number for each target (its `transcoder_texture_format`), which its public interface fixes. */
export const BASIS_TARGETS: Readonly<Record<Ktx2TranscodeTarget, number>> = Object.freeze({
  'etc2-rgb8': 0,
  'etc2-rgba8': 1,
  bc1: 2,
  bc3: 3,
  bc7: 6,
  'astc-4x4': 10,
  rgba8: 13
});

/**
 * What to transcode: a whole KTX 2.0 file, the target, and the levels from `firstLevel` (0 when left out) for
 * `levelCount` levels (every level from it when left out).
 */
export interface Ktx2TranscodeRequest {
  readonly file: Uint8Array;
  readonly target: Ktx2TranscodeTarget;
  readonly firstLevel?: number;
  readonly levelCount?: number;
}
/** A transcoded file: the size of its first transcoded level, whether it stores alpha, and the bytes of each level. */
export interface Ktx2TranscodeResult {
  readonly width: number;
  readonly height: number;
  readonly hasAlpha: boolean;
  /** Block-compressed levels hold whole 4 x 4 blocks; an RGBA level holds exactly its pixels, rows from the top. */
  readonly levels: readonly Uint8Array<ArrayBuffer>[];
}
/**
 * Transcodes KTX 2.0 files without blocking its caller. A request whose signal is aborted before it starts is
 * withdrawn; one already started finishes, and its result is dropped. `close` ends the transcoder: what it has not
 * finished is refused, and so is every later request.
 */
export interface Ktx2Transcoder {
  transcode(request: Ktx2TranscodeRequest, signal?: CancellationSignal): Promise<Ktx2TranscodeResult>;
  close(): void;
}
/** The parts of an initialized Basis Universal transcoder module (`await BASIS()`) that are called here. */
export interface BasisModule {
  initializeBasis(): void;
  readonly KTX2File: new (data: Uint8Array) => Record<string, unknown>;
}

/**
 * Why a transcode failed, for the caller to turn into its own error: what was given is `invalid`, the transcoder
 * `rejected` the file, could not `start`, or could not transcode a `level`; the `module` lacks a method or failed;
 * what came back is not the `output` asked for; a worker could not `load` or failed while it worked (`worker`); or
 * the transcoder was `closed`.
 */
export type Ktx2TranscodeReason =
  | 'invalid'
  | 'rejected'
  | 'start'
  | 'level'
  | 'module'
  | 'output'
  | 'load'
  | 'worker'
  | 'closed';

/** A refused or failed transcode: `reason` names the step and the message says what it found. */
export class Ktx2TranscodeError extends Error {
  public constructor(
    public readonly reason: Ktx2TranscodeReason,
    message: string,
    options?: { readonly cause?: unknown }
  ) {
    super(message, options);
    this.name = 'Ktx2TranscodeError';
  }
}

type BasisFile = Record<string, unknown>;
type AnyCall = (...args: unknown[]) => unknown;

/** Calls a method of an object the module made, refusing a method it lacks. */
export function callBasis(object: BasisFile, name: string, ...args: unknown[]): unknown {
  const method = object[name];
  if (typeof method !== 'function') throw new Ktx2TranscodeError('module', 'decoder module has no ' + name);
  return (method as AnyCall).apply(object, args);
}
/** A flag of the file: builds of the transcoder answer true or 1. */
export function basisFlag(file: BasisFile, name: string): boolean {
  const value = callBasis(file, name);
  return value === true || value === 1;
}
/**
 * Transcodes levels `first` to `end - 1` of a file whose transcoding has started, each into an array of its own.
 * `channels` names the two channels of the file that a two-channel target stores; the module chooses when left out.
 */
export function transcodeBasisLevels(
  file: BasisFile,
  target: number,
  first: number,
  end: number,
  channels: readonly [number, number] = [-1, -1]
): Uint8Array<ArrayBuffer>[] {
  const levels: Uint8Array<ArrayBuffer>[] = [];
  for (let level = first; level < end; level++) {
    const size = callBasis(file, 'getImageTranscodedSizeInBytes', level, 0, 0, target);
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0)
      throw new Ktx2TranscodeError('output', 'level ' + level + ' has no transcoded size');
    const pixels = new Uint8Array(size);
    if (!callBasis(file, 'transcodeImage', pixels, level, 0, 0, target, 0, channels[0], channels[1]))
      throw new Ktx2TranscodeError('level', 'level ' + level + ' could not be transcoded');
    levels.push(pixels);
  }
  return levels;
}

/** A request read once and checked against the file's header. */
export interface Ktx2CheckedTranscode {
  readonly file: Uint8Array;
  readonly target: Ktx2TranscodeTarget;
  /** The transcoder's number for the target. */
  readonly format: number;
  readonly firstLevel: number;
  readonly levelCount: number;
  /** The size of the first transcoded level. */
  readonly width: number;
  readonly height: number;
}
function invalid(message: string, cause?: unknown): never {
  throw new Ktx2TranscodeError('invalid', message, cause === undefined ? undefined : { cause });
}
function field(request: object, key: string): unknown {
  try {
    return (request as Record<string, unknown>)[key];
  } catch (cause) {
    return invalid('the request could not be read', cause);
  }
}
const levelSide = (side: number, level: number): number => Math.max(1, Math.floor(side / 2 ** level));

/** Reads a request's fields once, in order, and checks them against the header of its file. */
export function checkKtx2TranscodeRequest(request: unknown): Ktx2CheckedTranscode {
  if (typeof request !== 'object' || request === null) invalid('a request is an object');
  const file = field(request, 'file'),
    target = field(request, 'target'),
    first = field(request, 'firstLevel'),
    count = field(request, 'levelCount');
  if (!(file instanceof Uint8Array)) invalid('the file is not a Uint8Array');
  if (!isKtx2File(file) || file.byteLength < 80) invalid('the file is not a KTX 2.0 file');
  if (typeof target !== 'string' || !Object.hasOwn(BASIS_TARGETS, target))
    invalid('target ' + (typeof target === 'string' ? JSON.stringify(target) : typeof target) + ' is not known');
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const width = view.getUint32(20, true),
    height = view.getUint32(24, true),
    levels = Math.max(1, view.getUint32(40, true));
  if (width === 0 || height === 0) invalid('the file has no size');
  const firstLevel = first === undefined ? 0 : first;
  if (typeof firstLevel !== 'number' || !Number.isSafeInteger(firstLevel) || firstLevel < 0 || firstLevel >= levels)
    invalid('firstLevel is not a level of the file');
  const levelCount = count === undefined ? levels - firstLevel : count;
  if (
    typeof levelCount !== 'number' ||
    !Number.isSafeInteger(levelCount) ||
    levelCount < 1 ||
    firstLevel + levelCount > levels
  )
    invalid('levelCount is not a count of levels of the file');
  const name = target as Ktx2TranscodeTarget;
  return Object.freeze({
    file,
    target: name,
    format: BASIS_TARGETS[name],
    firstLevel,
    levelCount,
    width: levelSide(width, firstLevel),
    height: levelSide(height, firstLevel)
  });
}

/** Reads the abort state of a signal: undefined while it runs on, or the reason it was aborted with. */
export function abortedReason(signal: CancellationSignal | undefined): { readonly reason: unknown } | undefined {
  if (signal === undefined) return undefined;
  return signal.aborted ? { reason: signal.reason } : undefined;
}

/** Closes and deletes a file; a failure of either is thrown after both were tried. */
function release(file: BasisFile): void {
  let failure: { readonly cause: unknown } | undefined;
  for (const name of ['close', 'delete']) {
    try {
      callBasis(file, name);
    } catch (cause) {
      failure ??= { cause };
    }
  }
  if (failure !== undefined) throw failure.cause;
}

/** Transcodes a checked request with a module that is initialized. */
export function transcodeWithBasis(basis: BasisModule, request: Ktx2CheckedTranscode): Ktx2TranscodeResult {
  let file: BasisFile;
  try {
    file = new basis.KTX2File(request.file);
  } catch (cause) {
    throw new Ktx2TranscodeError('module', 'the module could not open the file', { cause });
  }
  let result: Ktx2TranscodeResult | undefined, failure: { readonly cause: unknown } | undefined;
  try {
    if (!callBasis(file, 'isValid')) throw new Ktx2TranscodeError('rejected', 'the transcoder rejected the file');
    const hasAlpha = basisFlag(file, 'getHasAlpha');
    if (!callBasis(file, 'startTranscoding')) throw new Ktx2TranscodeError('start', 'transcoding could not start');
    const levels = transcodeBasisLevels(
      file,
      request.format,
      request.firstLevel,
      request.firstLevel + request.levelCount
    );
    result = Object.freeze({ width: request.width, height: request.height, hasAlpha, levels: Object.freeze(levels) });
  } catch (cause) {
    failure = { cause };
  }
  try {
    release(file);
  } catch (cause) {
    // A failure to release does not replace the failure of the work.
    failure ??= { cause: new Ktx2TranscodeError('module', 'the file could not be released', { cause }) };
  }
  if (failure !== undefined) throw failure.cause;
  return result!;
}

/**
 * A transcoder that runs an initialized Basis Universal module on the caller's thread: each request is transcoded
 * at once, so the caller waits as long as the module works. The module is initialized on the first request.
 */
export function createBasisTranscoder(basis: BasisModule): Ktx2Transcoder {
  if (
    (typeof basis !== 'object' && typeof basis !== 'function') ||
    basis === null ||
    typeof basis.KTX2File !== 'function' ||
    typeof basis.initializeBasis !== 'function'
  )
    invalid('not an initialized Basis Universal transcoder module');
  let initialized = false,
    closed = false;
  const transcoder: Ktx2Transcoder = {
    async transcode(request, signal) {
      if (closed) throw new Ktx2TranscodeError('closed', 'the transcoder was closed');
      const before = abortedReason(signal);
      if (before !== undefined) throw before.reason;
      const checked = checkKtx2TranscodeRequest(request);
      if (!initialized) {
        try {
          basis.initializeBasis();
        } catch (cause) {
          throw new Ktx2TranscodeError('module', 'the module could not be initialized', { cause });
        }
        initialized = true;
      }
      const result = transcodeWithBasis(basis, checked);
      // A callback of the module may abort or close; the result of a request withdrawn so is dropped.
      if (closed) throw new Ktx2TranscodeError('closed', 'the transcoder was closed');
      const after = abortedReason(signal);
      if (after !== undefined) throw after.reason;
      return result;
    },
    close() {
      closed = true;
    }
  };
  return Object.freeze(transcoder);
}
