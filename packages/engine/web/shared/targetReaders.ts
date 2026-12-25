// SPDX-License-Identifier: Apache-2.0
import { EgretError } from '@egret/runtime';
import type { GLNativeSession } from '../webgl2/webgl2Native.js';
import type { readTargetGL, readTargetGPU } from './targetReadback2D.js';

export const targetReaders: {
  sampler?: (native: GLNativeSession, vertex: string) => () => WebGLProgram;
  bytes?: typeof targetReadbackBytes;
  load?: () => Promise<{ readTargetGL: typeof readTargetGL; readTargetGPU: typeof readTargetGPU }>;
} = {};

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
