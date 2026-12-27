// SPDX-License-Identifier: Apache-2.0
import type { GLNativeOwner, GLNativeSession } from '../webgl2/webgl2Native.js';
import { EgretError } from '@egret/runtime';
import { glFailure } from '../webgl2/webgl2Native.js';
import { AwakeWait } from './awakeWait.js';

/** Only the state of the pinned surface is needed after loading the reader. */
export interface ReadbackSurface2D {
  readonly state: 'empty' | 'ready' | 'stale' | 'disposed';
}

// Fixed WebGL2 tokens outside the host's draw-time set.
const READ_FRAMEBUFFER_BINDING = 0x8caa;
const PIXEL_PACK_BUFFER_BINDING = 0x88ed;

/** Issue the copy immediately. No target, buffer binding or pack state is left installed across a task. */
export async function readTargetGL(
  surface: ReadbackSurface2D,
  native: GLNativeSession,
  texture: WebGLTexture,
  width: number,
  height: number
): Promise<Uint8Array> {
  // The target may have been disposed or lost while the reader module loaded.
  if (surface.state !== 'ready' || native.invalidated) throw new EgretError('RENDER_TARGET_STALE');
  const gl = native.gl,
    stride = width * 4,
    size = stride * height,
    owners: GLNativeOwner[] = [];
  try {
    // Give the host its outstanding frame errors before making an independent request.
    native.beforeCleanup?.();
    const framebuffer = native.create('Framebuffer');
    owners.push(framebuffer);
    const buffer = native.create('Buffer', size);
    owners.push(buffer);
    const previousFrame = gl.getParameter(READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null,
      previousPack = gl.getParameter(PIXEL_PACK_BUFFER_BINDING) as WebGLBuffer | null,
      alignment = gl.getParameter(gl.PACK_ALIGNMENT),
      rowLength = gl.getParameter(gl.PACK_ROW_LENGTH),
      skipRows = gl.getParameter(gl.PACK_SKIP_ROWS),
      skipPixels = gl.getParameter(gl.PACK_SKIP_PIXELS);
    try {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer.value as WebGLFramebuffer);
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      if (gl.checkFramebufferStatus(gl.READ_FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw glFailure('WEBGL2_READBACK_FAILED');
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
      gl.pixelStorei(gl.PACK_ROW_LENGTH, 0);
      gl.pixelStorei(gl.PACK_SKIP_ROWS, 0);
      gl.pixelStorei(gl.PACK_SKIP_PIXELS, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer.value as WebGLBuffer);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, size, gl.STREAM_READ);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    } finally {
      if (!native.invalidated) {
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, previousPack);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, previousFrame);
        gl.pixelStorei(gl.PACK_ALIGNMENT, alignment);
        gl.pixelStorei(gl.PACK_ROW_LENGTH, rowLength);
        gl.pixelStorei(gl.PACK_SKIP_ROWS, skipRows);
        gl.pixelStorei(gl.PACK_SKIP_PIXELS, skipPixels);
      }
    }
    const fence = native.create('Sync');
    owners.push(fence);
    gl.flush();
    native.check();
    const wait = new AwakeWait(native.context.canvas, 30000, () => performance.now());
    for (;;) {
      await new Promise<void>(resolve => setTimeout(resolve, 1));
      if (native.invalidated) throw glFailure('WEBGL2_CONTEXT_LOST');
      if (fence.outcome !== 'owned' || buffer.outcome !== 'owned') throw glFailure('WEBGL2_CLOSED');
      const status = gl.clientWaitSync(fence.value as WebGLSync, 0, 0);
      if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) break;
      if (status !== gl.TIMEOUT_EXPIRED) throw glFailure('WEBGL2_SYNC_FAILED', status);
      if (wait.isOver()) throw glFailure('WEBGL2_SYNC_TIMEOUT');
    }
    // Other submissions may have run while the fence was pending. Save their current binding.
    native.beforeCleanup?.();
    const bytes = new Uint8Array(size),
      currentPack = gl.getParameter(PIXEL_PACK_BUFFER_BINDING) as WebGLBuffer | null;
    try {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer.value as WebGLBuffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, bytes);
    } finally {
      if (!native.invalidated) gl.bindBuffer(gl.PIXEL_PACK_BUFFER, currentPack);
    }
    native.check();
    // WebGL reads bottom first. Swap rows in place without allocating a second image.
    for (let top = 0, bottom = size - stride; top < bottom; top += stride, bottom -= stride)
      for (let x = 0; x < stride; x++) {
        const byte = bytes[top + x]!;
        bytes[top + x] = bytes[bottom + x]!;
        bytes[bottom + x] = byte;
      }
    return bytes;
  } finally {
    if (!native.cleanupTogether(owners)) throw glFailure('WEBGL2_CLOSE_UNSAFE', native.cleanupFailure?.cause);
  }
}

/** Copy the submitted version to a request-local MAP_READ buffer and strip WebGPU's row padding. */
export async function readTargetGPU(
  surface: ReadbackSurface2D,
  owner: { readonly device: GPUDevice; readonly invalidated: boolean },
  texture: GPUTexture,
  width: number,
  height: number,
  unsafe: (cause: unknown, phase: 'readback' | 'cleanup') => void
): Promise<Uint8Array> {
  const { device } = owner;
  const stride = width * 4,
    pitch = Math.ceil(stride / 256) * 256;
  const cancelled = {};
  const check = () => {
    if (owner.invalidated) throw new EgretError('WEBGPU_DEVICE_LOST');
    if (surface.state !== 'ready') throw cancelled;
  };
  const proof = async <T>(request: () => Promise<T>): Promise<T> => {
    try {
      return await request();
    } catch (cause) {
      if (!owner.invalidated) unsafe(cause, 'readback');
      throw cause;
    }
  };
  let buffer: GPUBuffer | undefined,
    mapped = false,
    bytes: Uint8Array | undefined;
  const failures: unknown[] = [];
  try {
    check();
    device.pushErrorScope('validation');
    try {
      check();
      buffer = device.createBuffer({ size: pitch * height, usage: 9 }); // MAP_READ | COPY_DST
      check();
      const encoder = device.createCommandEncoder();
      check();
      encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: pitch }, { width, height });
      check();
      const commands = encoder.finish();
      check();
      device.queue.submit([commands]);
    } catch (cause) {
      failures.push(cause);
    }
    // A returned validation error refuses only this request. A missing scope result breaks the device proof.
    const validation = await proof(() => device.popErrorScope());
    if (validation) throw validation;
    if (!failures.length && buffer) {
      check();
      const readable = buffer;
      await proof(() => readable.mapAsync(1));
      mapped = true;
      check();
      const rows = new Uint8Array(readable.getMappedRange());
      bytes = new Uint8Array(stride * height);
      for (let y = 0; y < height; y++) bytes.set(rows.subarray(y * pitch, y * pitch + stride), y * stride);
    }
  } catch (cause) {
    failures.push(cause);
  }
  // Both operations are owed even if the first fails. Preserve the original cause for the caller.
  if (buffer && !owner.invalidated) {
    try {
      if (mapped) buffer.unmap();
    } catch (cause) {
      failures.push(cause);
      unsafe(cause, 'cleanup');
    }
    try {
      buffer.destroy();
    } catch (cause) {
      failures.push(cause);
      unsafe(cause, 'cleanup');
    }
  }
  if (!failures.length && bytes) return bytes;
  if (failures[0] === cancelled) {
    if (failures.length === 1) throw new EgretError('RENDER_TARGET_CANCELLED');
    failures.shift();
  }
  throw new EgretError('WEBGPU_READBACK_FAILED', { cause: failures[0], cleanupErrors: failures.slice(1) });
}
