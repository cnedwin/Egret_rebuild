// SPDX-License-Identifier: Apache-2.0
import type {
  SHARED_BATCH_PAGES_2D,
  SHARED_REGION_WINDOW_BYTES_2D,
  SHARED_VERTEX_BYTES_2D
} from '../../rendering/packSharedDraws2D.js';

// Type-check the layout without loading the packer or either backend during browser selection.
const pages: typeof SHARED_BATCH_PAGES_2D = 8;
const minima = {
  maxTextureDimension2D: 1,
  maxBufferSize: 1,
  maxVertexBuffers: 1,
  maxVertexAttributes: 5,
  maxVertexBufferArrayStride: 52 satisfies typeof SHARED_VERTEX_BYTES_2D,
  maxColorAttachments: 1,
  maxColorAttachmentBytesPerSample: 4,
  maxBindGroups: 2,
  maxBindingsPerBindGroup: 2 + pages,
  maxSampledTexturesPerShaderStage: pages,
  maxSamplersPerShaderStage: 1,
  maxUniformBuffersPerShaderStage: 2,
  maxUniformBufferBindingSize: 16368 satisfies typeof SHARED_REGION_WINDOW_BYTES_2D,
  maxBindGroupsPlusVertexBuffers: 3,
  maxInterStageShaderVariables: 8
} satisfies Partial<GPUSupportedLimits>;
const keys = Object.keys(minima) as (keyof typeof minima)[];

/** Read each driver getter once. The Host checks for cancellation after each read, including during recovery. */
export function readWebGPULimits(
  limits: GPUSupportedLimits,
  gate?: () => void,
  reject?: (error: TypeError) => never
): Record<string, number> {
  const captured: Record<string, number> = {};
  for (const key of keys) {
    let value: number;
    try {
      value = limits[key];
    } catch (cause) {
      throw new TypeError('Cannot read device limit ' + key, { cause });
    }
    gate?.();
    if (!Number.isSafeInteger(value) || value <= 0) {
      const error = new TypeError('Device limit ' + key + ' must be a positive safe integer');
      if (reject) reject(error);
      throw error;
    }
    captured[key] = value;
  }
  return captured;
}

/** Positive limits are checked separately so a non-recovering Host first registers its device generation. */
export function insufficientWebGPULimit(captured: Record<string, number>): TypeError | undefined {
  for (const key of keys) {
    if (captured[key]! < minima[key]) return new TypeError('Device limit ' + key + ' must be at least ' + minima[key]);
  }
  return undefined;
}
