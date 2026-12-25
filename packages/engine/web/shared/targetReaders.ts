// SPDX-License-Identifier: Apache-2.0
import type { TargetSurface2D } from '#egret-textured-frame-state';
import { EgretError } from '@egret/runtime';
import type { SharedWebGL2ArenaPlan } from '../webgl2/sharedWebGL2Arena.js';
import type { GLNativeSession } from '../webgl2/webgl2Native.js';
import type { readTargetGL, readTargetGPU } from './targetReadback2D.js';
import type { repeatedTarget } from '../webgl2/repeatedTarget2D.js';

export const targetReaders: {
  repeat?: typeof repeatedTarget;
  withQuad?: (
    arena: SharedWebGL2ArenaPlan,
    alignment: number,
    reserve: (role: 'vertex' | 'uniform', bytes: number) => number
  ) => SharedWebGL2ArenaPlan;
  sampler?: (native: GLNativeSession, vertex: string) => () => WebGLProgram;
  read?: <T extends ReadableRevision>(
    surface: TargetSurface2D,
    width: number,
    height: number,
    layers: {
      readonly slots: { get(surface: TargetSurface2D): { readonly ready: T | undefined } | undefined };
      unpin(revision: T): void;
    },
    busy: boolean,
    limitBytes: number,
    pending: () => number,
    account: (delta: number) => void,
    sample: () => void,
    sweep: () => void
  ) => Promise<Uint8Array>;
} = {};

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
