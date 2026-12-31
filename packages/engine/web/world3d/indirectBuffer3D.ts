// SPDX-License-Identifier: Apache-2.0
// Keeps the light of a scene's probes on the graphics card for WebGPU.
import { floatToHalf3D } from '../../rendering/world3d/EnvironmentMap3D.js';
import type { IndirectLight3D } from '../../rendering/world3d/IndirectLight3D.js';
import { PROBE_FLOATS_3D, type LightProbeVolume3D } from '../../rendering/world3d/LightProbes3D.js';
import { PROBE_RECORDS_START_3D, PROBE_WORDS_3D, REFLECTION_TABLE_START_3D } from './probeShader3D.js';
import type { WebGPUMemoryTracker3D } from './webgpuMemory3D.js';

/** Words of a probe's light, and as many again of what is seen of the cell it begins. */
const HALF = PROBE_WORDS_3D / 2;
/** Probes that are packed at a time. */
const BATCH = 1024;

/**
 * The buffer one scene's probes are read from: both tables, then every volume's probes one after another. Call
 * `upload` once a frame after the light's `update`; it sends only what that changed.
 *
 * A pixel reads the eight probes around it, so they are packed to be read quickly. First comes the light of all probes
 * of a volume, 16 half floats each: the sky, red, green and blue. Then, for each probe, how far the eight probes of the
 * cell that begins at it see into that cell: a whole number each as `LightProbes3D` packs it, or all ones where the
 * light is borrowed.
 */
export class IndirectLightBuffer3D {
  readonly #device: GPUDevice;
  readonly #memory: WebGPUMemoryTracker3D;
  readonly #words = new Uint32Array(BATCH * HALF);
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
    const size = (PROBE_RECORDS_START_3D + light.probeCount * PROBE_WORDS_3D) * 4,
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
      const volume = volumes[v]!;
      if (all) {
        this.#sendLight(buffer, start, volume, 0, volume.probeCount);
        this.#sendReach(buffer, start + volume.probeCount * HALF, volume);
      } else
        for (let run = 0; run < changes.count * 3; run += 3)
          if (changes.runs[run] === v)
            this.#sendLight(buffer, start, volume, changes.runs[run + 1]!, changes.runs[run + 2]!);
      start += volume.probeCount * PROBE_WORDS_3D;
    }
    return buffer;
  }
  #sendLight(buffer: GPUBuffer, start: number, { records }: LightProbeVolume3D, first: number, count: number): void {
    const words = this.#words,
      end = first + count;
    for (let probe = first; probe < end; ) {
      const at = (start + probe * HALF) * 4;
      let filled = 0;
      for (; filled < words.length && probe < end; probe++) {
        const from = probe * PROBE_FLOATS_3D;
        for (let i = from; i < from + HALF * 2; i += 2)
          words[filled++] = floatToHalf3D(records[i]!) | (floatToHalf3D(records[i + 1]!) << 16);
      }
      this.#device.queue.writeBuffer(buffer, at, words, 0, filled);
    }
  }
  #sendReach(buffer: GPUBuffer, start: number, { records, counts, probeCount }: LightProbeVolume3D): void {
    const words = this.#words,
      row = counts[0]!,
      level = row * counts[1]!;
    for (let cell = 0; cell < probeCount; ) {
      const at = (start + cell * HALF) * 4;
      let filled = 0;
      for (; filled < words.length && cell < probeCount; cell++)
        for (let near = 0; near < 8; near++) {
          const probe = cell + (near & 1) + ((near >> 1) & 1) * row + (near >> 2) * level;
          // Seen from a probe, the cell lies across from the probe's own corner of it. The -1 of borrowed light is all
          // ones here. No cell begins at the last probe of an axis: what is put there is never read.
          words[filled++] = probe < probeCount ? records[probe * PROBE_FLOATS_3D + 16 + 7 - near]! : 0;
        }
      this.#device.queue.writeBuffer(buffer, at, words, 0, filled);
    }
  }
  dispose(): void {
    if (this.#buffer) this.#memory.destroy(this.#buffer);
    this.#buffer = undefined;
  }
}
