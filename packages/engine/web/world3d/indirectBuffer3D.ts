// SPDX-License-Identifier: Apache-2.0
// Keeps the light of a scene's probes on the graphics card for WebGPU.
import type { IndirectLight3D } from '../../rendering/world3d/IndirectLight3D.js';
import { PROBE_FLOATS_3D } from '../../rendering/world3d/LightProbes3D.js';
import { PROBE_RECORDS_START_3D, REFLECTION_TABLE_START_3D } from './probeShader3D.js';
import type { WebGPUMemoryTracker3D } from './webgpuMemory3D.js';

/**
 * The buffer one scene's probes are read from: both tables, then every volume's records one after another. Call
 * `upload` once a frame after the light's `update`; it sends only what that changed.
 */
export class IndirectLightBuffer3D {
  readonly #device: GPUDevice;
  readonly #memory: WebGPUMemoryTracker3D;
  #buffer: GPUBuffer | undefined;
  /** The light's update that was sent last. Another renderer may have had some in between. */
  #sent = 0;

  constructor(device: GPUDevice, memory: WebGPUMemoryTracker3D) {
    this.#device = device;
    this.#memory = memory;
  }
  get buffer(): GPUBuffer | undefined {
    return this.#buffer;
  }
  upload(light: IndirectLight3D, reflections: Float32Array): GPUBuffer {
    const size = (PROBE_RECORDS_START_3D + light.probeCount * PROBE_FLOATS_3D) * 4,
      queue = this.#device.queue,
      { changes, volumes } = light;
    let all = changes.all || (this.#sent < light.updates - 1 && this.#sent < light.changedAt),
      buffer = this.#buffer;
    if (!buffer || buffer.size < size) {
      const next = this.#memory.buffer(this.#device, 'textures', {
        label: 'light probes',
        size,
        usage: 128 /* STORAGE */ | 8 /* COPY_DST */
      });
      if (buffer) this.#memory.destroy(buffer);
      this.#buffer = buffer = next;
      all = true;
    }
    this.#sent = light.updates;
    queue.writeBuffer(buffer, 0, light.table as Float32Array<ArrayBuffer>);
    queue.writeBuffer(buffer, REFLECTION_TABLE_START_3D * 4, reflections as Float32Array<ArrayBuffer>);
    let start = PROBE_RECORDS_START_3D;
    for (let v = 0; v < volumes.length; v++) {
      const { records } = volumes[v]!;
      if (all) queue.writeBuffer(buffer, start * 4, records as Float32Array<ArrayBuffer>);
      else
        for (let run = 0; run < changes.count * 3; run += 3) {
          if (changes.runs[run] !== v) continue;
          const first = changes.runs[run + 1]! * PROBE_FLOATS_3D;
          queue.writeBuffer(
            buffer,
            (start + first) * 4,
            records as Float32Array<ArrayBuffer>,
            first,
            changes.runs[run + 2]! * PROBE_FLOATS_3D
          );
        }
      start += records.length;
    }
    return buffer;
  }
  dispose(): void {
    if (this.#buffer) this.#memory.destroy(this.#buffer);
    this.#buffer = undefined;
  }
}
