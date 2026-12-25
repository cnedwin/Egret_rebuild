import type { SharedPageCopyDiagnostics2D } from '../../rendering/sharedColor2D.js';
import type { PreparedSharedFrame2D } from '../../rendering/prepareSharedDraws2D.js';
import {
  packSharedDraws2D,
  packSharedRegions2D,
  SHARED_REGION_WINDOW_2D,
  SHARED_REGION_WINDOW_BYTES_2D
} from '../../rendering/packSharedDraws2D.js';
import { noteOwnedPreparationFailure } from '../../rendering/ownedPreparationFailure2D.js';
import type { ProjectionPlan2D } from './imageProjections2D.js';
import { sharedPageChainBytes2D } from '../../rendering/sharedColor2D.js';
import type { SharedWebGPUConfiguration } from '../webgpu/sharedWebGPUOptions.js';
import {
  SharedStorageError2D,
  planSharedStorageFees2D,
  substituteSharedRegions2D,
  withSharedReadbackLayout2D,
  checkSharedCapacity2D as checkSharedStorageCapacity2D,
  materializeSharedPages2D as materializeSharedStoragePages2D
} from './sharedSubmissionStorage2D.js';
import type {
  SharedOwnerSnapshot2D,
  SharedSubmissionStorage2D as NeutralSharedSubmissionStorage2D
} from './sharedSubmissionStorage2D.js';

// Retain the existing error constructor identity and private WebGPU callable types.
export { SharedStorageError2D } from './sharedSubmissionStorage2D.js';
export type { SharedOwnerSnapshot2D } from './sharedSubmissionStorage2D.js';
export interface SharedSubmissionStorage2D extends NeutralSharedSubmissionStorage2D {
  readonly options: SharedWebGPUConfiguration;
}
export const checkSharedCapacity2D: (storage: SharedSubmissionStorage2D, owner: SharedOwnerSnapshot2D) => void =
  checkSharedStorageCapacity2D;
export const materializeSharedPages2D: (
  storage: SharedSubmissionStorage2D,
  cold: { readonly has: (index: number) => boolean },
  diagnostics?: SharedPageCopyDiagnostics2D
) => ReturnType<typeof materializeSharedStoragePages2D> = materializeSharedStoragePages2D;
function failDevice(): never {
  throw noteOwnedPreparationFailure(new SharedStorageError2D('device'));
}
/** Every window of the region table starts at a multiple of this many bytes of its buffer. */
export const SHARED_REGION_WINDOW_STRIDE_2D = 16384;

/** Preserve WebGPU fees, 256-byte rows, native checks and pending order before payloads. */
export function planSharedSubmission2D(
  prepared: PreparedSharedFrame2D,
  options: SharedWebGPUConfiguration,
  hardware: { maxTextureDimension2D: number; maxBufferSize: number },
  owner: SharedOwnerSnapshot2D,
  readback: boolean
): SharedSubmissionStorage2D {
  const fees = planSharedStorageFees2D(prepared, options),
    { width, height } = prepared;
  const rowPitch = readback ? Math.ceil((4 * width) / 256) * 256 : 0,
    staging = rowPitch * height,
    output = readback ? fees.colorBytes : 0;
  const layout = withSharedReadbackLayout2D(fees, { rowPitch, staging, output });
  if (
    width > hardware.maxTextureDimension2D ||
    height > hardware.maxTextureDimension2D ||
    staging > hardware.maxBufferSize
  )
    failDevice();
  for (const draw of prepared.entries)
    if (draw.kind === 'draw' && (52 * draw.vertexReservation > hardware.maxBufferSize || 128 > hardware.maxBufferSize))
      failDevice();
  // The table of a frame's shader parameters is one part of a uniform buffer, and a filtered group may be larger than the frame.
  if (
    prepared.shading !== undefined &&
    (prepared.shading.bytes > hardware.maxBufferSize ||
      prepared.effects.levels.some(
        level => level.width > hardware.maxTextureDimension2D || level.height > hardware.maxTextureDimension2D
      ))
  )
    failDevice();
  // The region table is one buffer of whole windows; a frame with a draw that has a region needs it.
  if (
    prepared.entries.some(draw => draw.kind === 'draw' && draw.region !== undefined && draw.vertexReservation > 0) &&
    (Math.ceil(prepared.frame.regions.length / SHARED_REGION_WINDOW_2D) - 1) * SHARED_REGION_WINDOW_STRIDE_2D +
      SHARED_REGION_WINDOW_BYTES_2D >
      hardware.maxBufferSize
  )
    failDevice();
  const views = prepared.frame.pages.map((page, index) => {
    const image = page.compressedSource ?? page.source,
      levels = prepared.pageLevels?.[index] ?? 1;
    if (image.width > hardware.maxTextureDimension2D || image.height > hardware.maxTextureDimension2D) failDevice();
    return {
      image,
      region: { x: 0, y: 0, width: image.width, height: image.height },
      byteLength: levels === 1 ? image.byteLength : sharedPageChainBytes2D(image.width, image.height, levels),
      levels,
      encoding: page.encoding ?? ('page' as const)
    };
  });
  const projectionPlan: ProjectionPlan2D = {
    views,
    commandViews: [],
    projectionBytes: prepared.pageBytes,
    scratchBytes: 0
  };
  const storage = { ...layout, options, projectionPlan };
  checkSharedCapacity2D(storage, owner);
  return storage;
}
export const packSharedSubmission2D = packSharedDraws2D;
export { SHARED_REGION_WINDOW_BYTES_2D };
/**
 * The region table as its uniform buffer holds it: whole windows, the last one allocated in full. With a plan, the
 * regions of pages held at half their size or left out are written as such.
 */
export function packSharedRegionWindows2D(
  frame: PreparedSharedFrame2D['frame'],
  plan?: Parameters<typeof substituteSharedRegions2D>[2]
): Uint32Array<ArrayBuffer> {
  const rows = packSharedRegions2D(frame);
  if (plan) substituteSharedRegions2D(rows, frame, plan);
  const count = Math.ceil(frame.regions.length / SHARED_REGION_WINDOW_2D);
  const bytes = (count - 1) * SHARED_REGION_WINDOW_STRIDE_2D + SHARED_REGION_WINDOW_BYTES_2D,
    table = new Uint32Array(bytes / 4);
  for (let i = 0; i < count; i++)
    table.set(
      rows.subarray(12 * SHARED_REGION_WINDOW_2D * i, Math.min(rows.length, 12 * SHARED_REGION_WINDOW_2D * (i + 1))),
      (i * SHARED_REGION_WINDOW_STRIDE_2D) / 4
    );
  return table;
}
/**
 * Every block a draw binds starts at a multiple of this many bytes of its uniform buffer: the alignment of a bound
 * offset that every WebGPU device accepts, since no device may ask for more.
 */
export const SHARED_UNIFORM_ALIGNMENT_2D = 256;
/** The least size a frame asks of the buffer pool; larger sizes double. */
const LEAST_BUFFER_CLASS = 4096;
/**
 * The size of the buffer a frame asks the pool for, to hold `bytes`: the next power of two from 4 KiB, so that frames
 * whose rows differ a little ask for the same size and take a buffer another frame gave back. A size larger than the
 * device's largest buffer is that largest size, rounded down to whole words; `bytes` always fits in it.
 */
export function sharedBufferClass2D(bytes: number, maxBufferSize: number): number {
  let size = LEAST_BUFFER_CLASS;
  while (size < bytes) size *= 2;
  return Math.min(size, maxBufferSize - (maxBufferSize % 4));
}
/** One buffer of a frame's uploads: the bytes the frame writes from its start, and the size asked of the pool. */
export interface SharedUploadSegment2D {
  readonly used: number;
  readonly size: number;
}
/** Where one part of a frame's uploads lies: its buffer, and its first byte there. */
export interface SharedUploadPlace2D {
  readonly segment: number;
  readonly offset: number;
}
/**
 * Where a frame's uploads go. The rows of all draws lie one after another in one vertex buffer, and the block of every
 * draw, the region table, the block of every effect group and of every kept layer in one uniform buffer, each block
 * at an aligned offset. Draws that share a block share its place. A frame larger than the device's largest buffer
 * takes a second buffer of the same kind where the first is full; no part is split between two.
 */
export interface SharedUploadLayout2D {
  readonly vertexSegments: readonly SharedUploadSegment2D[];
  /** For each draw, in the order of the batch: its buffer and the byte of its first row, a whole number of rows. */
  readonly vertexPlaces: readonly SharedUploadPlace2D[];
  readonly uniformSegments: readonly SharedUploadSegment2D[];
  /** For each draw, in the order of the batch. */
  readonly blockPlaces: readonly SharedUploadPlace2D[];
  readonly regionPlace: SharedUploadPlace2D | undefined;
  readonly effectPlaces: readonly SharedUploadPlace2D[];
  readonly layerPlaces: readonly SharedUploadPlace2D[];
  /** The table of shader parameters: window `i` begins at this place and `shading.offsets[i]` bytes more. */
  readonly shaderPlace?: SharedUploadPlace2D;
}
/** What the layout of a frame's uploads reads of a draw. */
export interface SharedUploadDraw2D {
  readonly data: { readonly byteLength: number };
  readonly uniform: { readonly byteLength: number };
}
/**
 * Plans where the uploads of a frame go. Sizes are in bytes, each a whole number of words; every part is at most
 * `maxBufferSize`, as preparation and the submission plan have checked. The plan reads sizes and the identity of each
 * draw's block and writes nothing.
 */
export function planSharedUploadLayout2D(
  draws: readonly SharedUploadDraw2D[],
  regionBytes: number,
  effectBytes: readonly number[],
  layerBytes: readonly number[],
  maxBufferSize: number,
  shaderBytes = 0
): SharedUploadLayout2D {
  const limit = maxBufferSize - (maxBufferSize % 4);
  const close = (segments: SharedUploadSegment2D[], used: number): void => {
    if (used > 0) segments.push({ used, size: sharedBufferClass2D(used, maxBufferSize) });
  };
  const vertexSegments: SharedUploadSegment2D[] = [],
    vertexPlaces: SharedUploadPlace2D[] = [];
  let used = 0;
  for (const draw of draws) {
    const bytes = draw.data.byteLength;
    if (used > 0 && bytes > limit - used) {
      close(vertexSegments, used);
      used = 0;
    }
    vertexPlaces.push({ segment: vertexSegments.length, offset: used });
    used += bytes;
  }
  close(vertexSegments, used);
  const uniformSegments: SharedUploadSegment2D[] = [];
  used = 0;
  const place = (bytes: number): SharedUploadPlace2D => {
    let offset = Math.ceil(used / SHARED_UNIFORM_ALIGNMENT_2D) * SHARED_UNIFORM_ALIGNMENT_2D;
    if (used > 0 && (offset > limit || bytes > limit - offset)) {
      close(uniformSegments, used);
      offset = 0;
    }
    used = offset + bytes;
    return { segment: uniformSegments.length, offset };
  };
  const blocks = new Map<object, SharedUploadPlace2D>(),
    blockPlaces: SharedUploadPlace2D[] = [];
  for (const draw of draws) {
    let at = blocks.get(draw.uniform);
    if (at === undefined) {
      at = place(draw.uniform.byteLength);
      blocks.set(draw.uniform, at);
    }
    blockPlaces.push(at);
  }
  const regionPlace = regionBytes > 0 ? place(regionBytes) : undefined;
  const effectPlaces = effectBytes.map(place),
    layerPlaces = layerBytes.map(place),
    shaderPlace = shaderBytes > 0 ? place(shaderBytes) : undefined;
  close(uniformSegments, used);
  return {
    vertexSegments,
    vertexPlaces,
    uniformSegments,
    blockPlaces,
    regionPlace,
    effectPlaces,
    layerPlaces,
    ...(shaderPlace === undefined ? {} : { shaderPlace })
  };
}
/** Bytes of a typed array, as a view of the same memory. */
function bytesOf(data: ArrayBufferView<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}
/**
 * The bytes of one vertex buffer of a frame, from its start: the rows of its draws, copied one after another, so
 * that one write uploads them all. A buffer of one draw is that draw's rows as they are.
 */
export function packSharedVertexSegment2D(
  layout: SharedUploadLayout2D,
  segment: number,
  draws: readonly { readonly data: Float32Array<ArrayBuffer> }[]
): Float32Array<ArrayBuffer> {
  const { used } = layout.vertexSegments[segment]!;
  let first = -1,
    count = 0;
  for (let i = 0; i < draws.length; i++)
    if (layout.vertexPlaces[i]!.segment === segment) {
      if (first < 0) first = i;
      count++;
    }
  if (count === 1 && draws[first]!.data.byteLength === used) return draws[first]!.data;
  const rows = new Float32Array(used / 4);
  for (let i = first; i < first + count; i++) rows.set(draws[i]!.data, layout.vertexPlaces[i]!.offset / 4);
  return rows;
}
/**
 * The bytes of one uniform buffer of a frame, from its start: every block, the region table and the blocks of effect
 * groups and kept layers that lie in it, each at its place. Bytes between them are zero.
 */
export function packSharedUniformSegment2D(
  layout: SharedUploadLayout2D,
  segment: number,
  parts: {
    readonly blocks: readonly Uint8Array<ArrayBuffer>[];
    readonly regions: Uint32Array<ArrayBuffer> | undefined;
    readonly effects: readonly ArrayBufferView<ArrayBuffer>[];
    readonly layers: readonly ArrayBufferView<ArrayBuffer>[];
    readonly shaders?: Uint8Array<ArrayBuffer> | undefined;
  }
): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(layout.uniformSegments[segment]!.used);
  const put = (at: SharedUploadPlace2D | undefined, data: ArrayBufferView<ArrayBuffer> | undefined): void => {
    if (at !== undefined && data !== undefined && at.segment === segment) bytes.set(bytesOf(data), at.offset);
  };
  for (let i = 0; i < parts.blocks.length; i++) put(layout.blockPlaces[i], parts.blocks[i]);
  put(layout.regionPlace, parts.regions);
  for (let i = 0; i < parts.effects.length; i++) put(layout.effectPlaces[i], parts.effects[i]);
  for (let i = 0; i < parts.layers.length; i++) put(layout.layerPlaces[i], parts.layers[i]);
  put(layout.shaderPlace, parts.shaders);
  return bytes;
}
