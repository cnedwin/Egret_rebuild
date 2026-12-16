// SPDX-License-Identifier: Apache-2.0
import type { PackedSharedDraw2D } from '../../rendering/packSharedDraws2D.js';
import { noteOwnedPreparationFailure } from '../../rendering/ownedPreparationFailure2D.js';
import { SharedStorageError2D } from '../shared/sharedSubmissionStorage2D.js';

export interface SharedWebGL2ArenaStrides {
  readonly sharedStride: number;
}
interface SharedRange {
  readonly draw: PackedSharedDraw2D;
  readonly vertexOffset: number;
  readonly firstVertex: number;
  readonly uniformOffset: number;
  readonly uniformSize: 128;
}
/** The region table of one record: its own uniform buffer, one window after another, each at an aligned offset. */
export interface SharedWebGL2RegionTable {
  readonly bytes: number;
  readonly stride: number;
  /** The rows of each window, to be written at `offset`. */
  readonly windows: readonly { readonly offset: number; readonly data: Uint32Array<ArrayBuffer> }[];
}
export interface SharedWebGL2ArenaPlan {
  readonly vertexBytes: number;
  readonly uniformBytes: number;
  readonly sharedRanges: readonly SharedRange[];
  /** Present when a draw of the record has a region. Not part of `uniformBytes`. */
  readonly regionTable: SharedWebGL2RegionTable | undefined;
}
export interface SharedWebGL2ArenaOwner {
  readonly pendingVertexArenaBytes: number;
  readonly pendingUniformArenaBytes: number;
}

// The packed layout: 52 bytes for one vertex; 341 regions of twelve u32 values, 16,368 bytes, for one window of the region table.
const VERTEX = 52,
  WINDOW_REGIONS = 341,
  WINDOW_BYTES = 16368;
const RECORD_VERTEX = 33554432,
  RECORD_UNIFORM = 16777216,
  RECORD_TOTAL = 50331648;
const PENDING_VERTEX = 67108864,
  PENDING_UNIFORM = 33554432,
  PENDING_TOTAL = 100663296;
function fail(reason: 'device' | 'budget' | 'backpressure'): never {
  throw noteOwnedPreparationFailure(new SharedStorageError2D(reason));
}

/** Actual GL alignment is finite but need not be a power of two. */
export function qualifySharedWebGL2Alignment(alignment: number): SharedWebGL2ArenaStrides {
  if (!Number.isSafeInteger(alignment) || alignment < 4 || alignment > 256 || alignment % 4 !== 0) fail('device');
  return { sharedStride: Math.ceil(128 / alignment) * alignment };
}

/** Plan only native addresses; existing private payload arrays remain their original owners. */
export function planSharedWebGL2Arenas(
  draws: readonly PackedSharedDraw2D[],
  alignment: number,
  regions?: Uint32Array<ArrayBuffer>
): SharedWebGL2ArenaPlan {
  const { sharedStride } = qualifySharedWebGL2Alignment(alignment);
  const count = draws.length;
  if (!Number.isSafeInteger(count) || count < 0 || count > 65536) fail('budget');
  const uniformBytes = count * sharedStride;
  const sharedRanges: SharedRange[] = [];
  let vertexBytes = 0;
  for (let i = 0; i < count; i++) {
    const draw = draws[i]!,
      bytes = draw.data.byteLength;
    if (
      !Number.isSafeInteger(draw.vertexCount) ||
      draw.vertexCount <= 0 ||
      !Number.isSafeInteger(bytes) ||
      bytes <= 0 ||
      bytes !== VERTEX * draw.vertexCount ||
      bytes > RECORD_VERTEX - vertexBytes ||
      draw.uniform.byteLength !== 128
    )
      fail('budget');
    sharedRanges.push({
      draw,
      vertexOffset: vertexBytes,
      firstVertex: vertexBytes / VERTEX,
      uniformOffset: i * sharedStride,
      uniformSize: 128
    });
    vertexBytes += bytes;
  }
  // Allocation includes final stride padding; range sizes above expose only original payloads.
  if (uniformBytes > RECORD_UNIFORM || uniformBytes > RECORD_TOTAL - vertexBytes) fail('budget');
  let regionTable: SharedWebGL2RegionTable | undefined;
  if (draws.some(draw => draw.regionWindow >= 0)) {
    // A bound window is always the whole block, so the last window is allocated in full too.
    const rows = regions ? regions.length / 12 : 0,
      count = Math.ceil(rows / WINDOW_REGIONS);
    if (
      !regions ||
      !Number.isSafeInteger(rows) ||
      rows <= 0 ||
      rows > 4096 ||
      draws.some(draw => draw.regionWindow >= count)
    )
      fail('budget');
    const stride = Math.ceil(WINDOW_BYTES / alignment) * alignment,
      windows = [];
    for (let i = 0; i < count; i++)
      windows.push({
        offset: i * stride,
        data: regions.subarray(12 * WINDOW_REGIONS * i, Math.min(regions.length, 12 * WINDOW_REGIONS * (i + 1)))
      });
    regionTable = { bytes: (count - 1) * stride + WINDOW_BYTES, stride, windows };
  }
  return { vertexBytes, uniformBytes, sharedRanges, regionTable };
}

/**
 * The rows of every draw of a record, one after another as its vertex buffer holds them, so that one upload writes
 * them all. The rows of a record of one draw are that draw's rows as they are.
 */
export function packSharedWebGL2Vertices(plan: SharedWebGL2ArenaPlan): Float32Array<ArrayBuffer> {
  const ranges = plan.sharedRanges;
  if (ranges.length === 1) return ranges[0]!.draw.data;
  return fillVertexRows(plan, new Float32Array(plan.vertexBytes / 4));
}

function fillVertexRows(plan: SharedWebGL2ArenaPlan, rows: Float32Array<ArrayBuffer>): Float32Array<ArrayBuffer> {
  for (const range of plan.sharedRanges) rows.set(range.draw.data, range.vertexOffset / 4);
  return rows;
}

/** Host-local CPU scratch for synchronous bufferSubData only. Staged writes keep independent rows.
 *  Ranges partition the entire view, including on reuse after a larger frame. No alignment gaps.
 */
export class SharedWebGL2VertexUpload {
  private rows: Float32Array<ArrayBuffer> | undefined;
  private writing = false;

  public write(plan: SharedWebGL2ArenaPlan, upload: (data: Float32Array<ArrayBuffer>) => void): void {
    if (plan.sharedRanges.length < 2 || this.writing || plan.vertexBytes > 2 * 1024 * 1024) {
      upload(packSharedWebGL2Vertices(plan));
      return;
    }
    const count = plan.vertexBytes / 4;
    if (!this.rows || this.rows.length < count) this.rows = new Float32Array(count);
    const view = this.rows.length === count ? this.rows : this.rows.subarray(0, count);
    this.writing = true;
    try {
      upload(fillVertexRows(plan, view));
    } finally {
      this.writing = false;
    }
  }

  public clear(): void {
    this.rows = undefined;
  }
}
/**
 * The block of every draw at its aligned offset, as the record's uniform buffer holds them, up to the end of the last
 * block; bytes between blocks are zero.
 */
export function packSharedWebGL2Uniforms(plan: SharedWebGL2ArenaPlan): Uint8Array<ArrayBuffer> {
  const ranges = plan.sharedRanges,
    last = ranges[ranges.length - 1]!;
  const bytes = new Uint8Array(last.uniformOffset + last.uniformSize);
  for (const range of ranges) bytes.set(range.draw.uniform, range.uniformOffset);
  return bytes;
}
/**
 * The rows of the region table as its uniform buffer holds them: each window at its offset, up to the last row of the
 * last window. The rest of that window is never read.
 */
export function packSharedWebGL2RegionTable(table: SharedWebGL2RegionTable): Uint32Array<ArrayBuffer> {
  const windows = table.windows,
    last = windows[windows.length - 1]!;
  if (windows.length === 1) return last.data;
  const words = new Uint32Array((last.offset + last.data.byteLength) / 4);
  for (const part of windows) words.set(part.data, part.offset / 4);
  return words;
}

function pending(used: number, amount: number, limit: number): void {
  if (!Number.isSafeInteger(used) || used < 0 || !Number.isSafeInteger(amount) || amount < 0 || amount > limit - used)
    fail('backpressure');
}

/** Pure check: Host repeats it with current counters immediately before owner/serial commit. */
export function checkSharedWebGL2ArenaCapacity(plan: SharedWebGL2ArenaPlan, owner: SharedWebGL2ArenaOwner): void {
  pending(owner.pendingVertexArenaBytes, plan.vertexBytes, PENDING_VERTEX);
  pending(owner.pendingUniformArenaBytes, plan.uniformBytes, PENDING_UNIFORM);
  pending(
    owner.pendingVertexArenaBytes + owner.pendingUniformArenaBytes,
    plan.vertexBytes + plan.uniformBytes,
    PENDING_TOTAL
  );
}
