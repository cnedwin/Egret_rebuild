// SPDX-License-Identifier: Apache-2.0
import type { SharedWebGL2ArenaPlan } from '../webgl2/sharedWebGL2Arena.js';
import type { GLNativeSession } from '../webgl2/webgl2Native.js';
import type { readTargetGL, readTargetGPU, ReadbackSurface2D } from './targetReadback2D.js';
import type { SharedRenderFrame2D } from '@egret/contracts';
import type { SharedPreparationRetention2D } from '../../rendering/sharedPreparationRetention2D.js';
import type { PreparedSharedBatchPlan2D } from '../../rendering/preparedSharedBatches2D.js';
import type { SharedSubmissionStorage2D } from './sharedSubmissionStorage2D.js';
import type { SharedWebGL2Configuration } from '../webgl2/sharedWebGL2Options.js';

import { EgretError } from '@egret/runtime';

interface Layout {
  storage: SharedSubmissionStorage2D;
  arena: SharedWebGL2ArenaPlan;
}
interface Sample extends Layout {
  batch: PreparedSharedBatchPlan2D;
}

export const targetReaders: {
  repeat?: ReturnType<typeof createTargetReplay>;
  withQuad?: (
    arena: SharedWebGL2ArenaPlan,
    alignment: number,
    reserve: (role: 'vertex' | 'uniform', bytes: number) => number
  ) => SharedWebGL2ArenaPlan;
  fragment?: string;
  sampler?: (native: GLNativeSession, vertex: string) => () => WebGLProgram;
  read?: <T extends ReadableRevision, Surface extends ReadbackSurface2D>(
    surface: Surface,
    width: number,
    height: number,
    layers: {
      readonly slots: { get(surface: Surface): { readonly ready: T | undefined } | undefined };
      unpin(revision: T): void;
    },
    busy: boolean,
    limitBytes: number,
    pending: () => number,
    account: (delta: number) => void,
    sample: () => void,
    sweep: () => void,
    unsafe?: (cause: unknown, phase: 'readback' | 'cleanup') => void
  ) => Promise<Uint8Array>;
} = {};

/** Install only with the bitmap cache. This port has no runtime dependency on either browser backend. */
export function createTargetReplay() {
  // The retention key changes at every full preparation, resize, trim and context loss.
  // No textures, pins, page plan or mutable batch belong to this table.
  const layouts = new WeakMap<object, Layout & { options: SharedWebGL2Configuration }>();

  /** A stand-alone cached subtree occupies one isolated, immutable draw between its two explicit barriers. */
  return function repeatedTarget(
    retention: SharedPreparationRetention2D,
    frame: SharedRenderFrame2D,
    options: SharedWebGL2Configuration,
    keep?: Sample
  ): Sample | undefined {
    if (
      frame.commands.length !== 3 ||
      frame.materials.length !== 1 ||
      frame.pages.length ||
      frame.geometries.length ||
      frame.regions.length ||
      frame.shaders ||
      frame.shaderUses ||
      frame.shaderRows ||
      frame.shadersReading ||
      frame.time !== undefined
    )
      return;
    const [enter, draw, exit] = frame.commands;
    if (
      enter?.kind !== 'barrier' ||
      enter.reason !== 'explicit-enter' ||
      enter.effect ||
      exit?.kind !== 'barrier' ||
      exit.reason !== 'explicit-exit' ||
      exit.effect ||
      draw?.kind !== 'rect' ||
      !draw.target2D ||
      draw.shader
    )
      return;
    const key = retention.layoutKey;
    if (!key) return;
    if (keep) {
      const { storage, batch, arena } = keep;
      if (
        !batch.bytes &&
        !arena.regionTable &&
        !storage.prepared.shading &&
        arena.sharedRanges.length === 1 &&
        retention.holdsPacked(arena.sharedRanges[0]!.draw) &&
        !retention.batches &&
        retention.draws === 1
      )
        layouts.set(key, { storage, arena, options });
      return;
    }
    const previous = layouts.get(key);
    if (!previous || previous.options !== options) return;
    const { storage, arena } = previous;
    const { prepared } = storage,
      { budget, frame: old } = prepared;
    const [start, command, end] = old.commands;
    // Only the capture path can reuse this frozen command, including its token, clips, opacity and transform.
    // The barriers are new. Check all their values and the charges for this exact set of inputs.
    if (
      frame.width !== old.width ||
      frame.height !== old.height ||
      frame.materials[0] !== old.materials[0] ||
      draw !== command ||
      start?.kind !== 'barrier' ||
      end?.kind !== 'barrier' ||
      enter.ordinal !== start.ordinal ||
      enter.boundaryId !== start.boundaryId ||
      enter.occurrenceId !== start.occurrenceId ||
      exit.ordinal !== end.ordinal ||
      exit.boundaryId !== end.boundaryId ||
      exit.occurrenceId !== end.occurrenceId ||
      budget.preparedVerticesCharged > options.maxPreparedVertices ||
      budget.predicatesCharged > options.maxClipEdgeTests ||
      budget.tupleComparisonsCharged > options.maxTupleComparisons
    )
      return;
    const packed = arena.sharedRanges[0]!.draw;
    if (!retention.holdsPacked(packed)) return;
    return {
      storage: { ...storage, prepared: { ...prepared, frame } },
      arena,
      batch: {
        draws: [packed],
        logicalDraws: undefined,
        logicalSpans: [{ first: 1, count: 1 }],
        bytes: 0,
        transferred: false,
        released: false
      }
    };
  };
}

// The reader only borrows the submitted revision and never owns the host.
type ReadableRevision = { pins: number } & (
  | { readonly native: Parameters<typeof readTargetGL>[1]; readonly owner: { readonly value: object | undefined } }
  | { readonly owner: Parameters<typeof readTargetGPU>[1]; readonly resource: { readonly texture: GPUTexture } }
);

/** Same limit and two charges as a frame readback. WebGPU requires 256-byte rows in its staging buffer. */
export function targetReadbackBytes(
  backend: 'WEBGL2' | 'WEBGPU',
  width: number,
  height: number,
  limitBytes: number,
  pending: number
): number {
  const stride = width * 4,
    pitch = backend === 'WEBGL2' ? stride : Math.ceil(stride / 256) * 256,
    amount = (pitch + stride) * height;
  if (amount <= limitBytes - pending) return amount;
  const over = amount > limitBytes;
  throw new EgretError(backend + (over ? '_FRAME_BUDGET' : '_BACKPRESSURE'), {
    details: {
      reason: over ? 'readback' : 'pending-readback',
      width,
      height,
      depth: 0,
      limitBytes,
      requestedBytes: over ? amount : pending + amount,
      hint: over ? 'Reduce the render texture size.' : 'Wait for an earlier readback to finish.'
    }
  });
}
