// SPDX-License-Identifier: Apache-2.0
import { World3DError } from '../../rendering/world3d/core3D.js';

const categories = [
  'internal',
  'geometry',
  'instances',
  'animation',
  'materials',
  'textures',
  'targets',
  'canvas',
  'shadows',
  'post',
  'readback'
] as const;

/** Each renderer-owned allocation has exactly one category, including while cached. */
export type WebGPUMemoryCategory3D = (typeof categories)[number];
type Usage = { bytes: number; count: number };
type Totals = Record<WebGPUMemoryCategory3D, Usage>;

/** Logical WebGPU allocation sizes in bytes. The peak spans device replacements. */
export interface WebGPUMemory3D {
  readonly budgetBytes: number | undefined;
  readonly usedBytes: number;
  readonly peakBytes: number;
  readonly overBudget: boolean;
  readonly excessBytes: number;
  readonly byCategory: Readonly<Record<WebGPUMemoryCategory3D, Readonly<Usage>>>;
}

/** The renderer requests 2D images, arrays of them, six-face cubes among these, and 3D images of one level. */
type TextureRequest = GPUTextureDescriptor & { size: number[] };

function textureBytes({ size, format, mipLevelCount = 1, sampleCount = 1 }: TextureRequest): number {
  let [width = 1, height = 1, layers = 1] = size;
  // The compressed formats admitted by the renderer all use 4x4 blocks. Even a 1x1 tail takes a full block.
  const compressed = format.startsWith('bc') || format.startsWith('etc2-') || format.startsWith('astc-');
  const edge = compressed ? 4 : 1;
  // Reserve four bytes for depth24plus as an estimate. The device chooses its representation.
  const bytes = compressed
    ? format.startsWith('bc1-') || format.startsWith('etc2-rgb8unorm')
      ? 8
      : 16
    : format === 'rgba16float' || format === 'rg32uint' || format === 'rg32float'
      ? 8
      : 4;
  let blocks = 0;
  for (let level = 0; level < mipLevelCount; level++) {
    blocks += Math.ceil(width / edge) * Math.ceil(height / edge);
    width = Math.max(1, Math.floor(width / 2));
    height = Math.max(1, Math.floor(height / 2));
  }
  return blocks * bytes * layers * sampleCount;
}

/** Account at the allocation boundary. Views, bindings and repeated draws never acquire another charge. */
export class WebGPUMemoryTracker3D {
  readonly #budget: number | undefined;
  readonly #totals = {} as Totals;
  #live = new WeakMap<GPUBuffer | GPUTexture, { usage: Usage; bytes: number }>();
  #pending: (GPUBuffer | GPUTexture)[] | undefined;
  #used = 0;
  #peak = 0;

  constructor(budget: number | undefined) {
    if (budget !== undefined && (!Number.isSafeInteger(budget) || budget < 0))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'memoryBudgetBytes');
    this.#budget = budget;
    for (const key of categories) this.#totals[key] = { bytes: 0, count: 0 };
  }

  /** Only group synchronous allocations that have no owner until the whole operation succeeds. */
  prepare<T>(create: () => T): T {
    const outer = this.#pending;
    const pending: (GPUBuffer | GPUTexture)[] = [];
    this.#pending = pending;
    try {
      return create();
    } catch (error) {
      for (const resource of pending) {
        try {
          this.destroy(resource);
        } catch {
          // Preserve the original failure and continue releasing the remaining allocations.
        }
      }
      throw error;
    } finally {
      this.#pending = outer;
    }
  }

  buffer(device: GPUDevice, category: WebGPUMemoryCategory3D, request: GPUBufferDescriptor): GPUBuffer {
    const buffer = device.createBuffer(request);
    this.charge(buffer, category, request.size);
    return buffer;
  }

  texture(device: GPUDevice, category: WebGPUMemoryCategory3D, request: TextureRequest): GPUTexture {
    const texture = device.createTexture(request);
    this.charge(texture, category, textureBytes(request));
    return texture;
  }

  private charge(resource: GPUBuffer | GPUTexture, category: WebGPUMemoryCategory3D, bytes: number): void {
    if (this.#live.has(resource)) return;
    this.#pending?.push(resource);
    const usage = this.#totals[category];
    this.#live.set(resource, { usage, bytes });
    usage.bytes += bytes;
    usage.count++;
    this.#used += bytes;
    this.#peak = Math.max(this.#peak, this.#used);
  }

  destroy(resource: GPUBuffer | GPUTexture | undefined): void {
    if (!resource) return;
    resource.destroy();
    const charge = this.#live.get(resource);
    if (!charge) return;
    this.#live.delete(resource);
    charge.usage.bytes -= charge.bytes;
    charge.usage.count--;
    this.#used -= charge.bytes;
  }

  /** A pending readback may finish after restoration. Its old handle must never debit the new generation. */
  forgetDevice(): void {
    this.#live = new WeakMap();
    this.#used = 0;
    for (const key of categories) this.#totals[key] = { bytes: 0, count: 0 };
  }

  snapshot(): WebGPUMemory3D {
    const byCategory = {} as Totals;
    for (const key of categories) byCategory[key] = Object.freeze({ ...this.#totals[key] });
    const excessBytes = this.#budget === undefined ? 0 : Math.max(0, this.#used - this.#budget);
    return Object.freeze({
      budgetBytes: this.#budget,
      usedBytes: this.#used,
      peakBytes: this.#peak,
      overBudget: excessBytes > 0,
      excessBytes,
      byCategory: Object.freeze(byCategory)
    });
  }
}
