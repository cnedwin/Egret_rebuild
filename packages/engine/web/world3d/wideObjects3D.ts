// SPDX-License-Identifier: Apache-2.0
// The WebGPU side of draws whose Object block does not fit one slot of the per-draw uniform buffer: meshes that blend
// more than eight morph targets at once take two neighbouring slots. The buffer and its offsets are the ordinary ones,
// so such a draw needs no buffer of its own; only the layout differs, as a binding states how much a shader reads.
import type { RenderItem3D } from '../../rendering/world3d/RenderList3D.js';
import type { Mesh3D } from '../../rendering/world3d/Mesh3D.js';
import { manyMorphs3D } from './manyMorphs3D.js';
import { OBJECT_BLOCK_BYTES_3D } from './wgsl3D.js';

const VERTEX_AND_FRAGMENT = 3;

/** The slots past the first that these items and shadow casters take, one pass over each. */
export function wideSlots3D(items: readonly RenderItem3D[]): number {
  let count = 0;
  for (const item of items) if (manyMorphs3D(item.mesh, item.geometry)) count++;
  return count;
}
export function wideCasterSlots3D(casters: readonly Mesh3D[]): number {
  let count = 0;
  for (const mesh of casters)
    if (manyMorphs3D(mesh, mesh.geometry))
      count += Array.isArray(mesh.material) ? Math.max(mesh.geometry.groups.length, 1) : 1;
  return count;
}

/** The layouts and the binding of wide draws, made for the first of them on a device. */
export class WideObjects3D {
  readonly layout: GPUBindGroupLayout;
  readonly #color: GPUPipelineLayout;
  readonly #depth: GPUPipelineLayout;
  #buffer: GPUBuffer | undefined;
  #group: GPUBindGroup | undefined;
  constructor(
    readonly device: GPUDevice,
    shared: {
      readonly frame: GPUBindGroupLayout;
      readonly depthFrame: GPUBindGroupLayout;
      readonly material: GPUBindGroupLayout;
      readonly draw: GPUBindGroupLayout;
    }
  ) {
    this.layout = device.createBindGroupLayout({
      label: 'wide object',
      entries: [
        {
          binding: 0,
          visibility: VERTEX_AND_FRAGMENT,
          buffer: { hasDynamicOffset: true, minBindingSize: 2 * OBJECT_BLOCK_BYTES_3D }
        }
      ]
    });
    const made = (frame: GPUBindGroupLayout): GPUPipelineLayout =>
      device.createPipelineLayout({ bindGroupLayouts: [frame, shared.material, this.layout, shared.draw] });
    this.#color = made(shared.frame);
    this.#depth = made(shared.depthFrame);
  }
  /** The layout of a pipeline whose other groups are the renderer's default ones. */
  pipeline(depth: boolean): GPUPipelineLayout {
    return depth ? this.#depth : this.#color;
  }
  /** Group 2 over the per-draw buffer the renderer has now. */
  group(buffer: GPUBuffer): GPUBindGroup {
    if (this.#group && this.#buffer === buffer) return this.#group;
    this.#buffer = buffer;
    return (this.#group = this.device.createBindGroup({
      layout: this.layout,
      entries: [{ binding: 0, resource: { buffer, size: 2 * OBJECT_BLOCK_BYTES_3D } }]
    }));
  }
}
