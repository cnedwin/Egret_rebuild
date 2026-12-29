// SPDX-License-Identifier: Apache-2.0
// What the optional full-screen effects (reflections, exposure, color table, motion blur) share: one pass that keeps
// its pipeline and bind groups, one surface that keeps its size, and the shape of what the chain hands them.
import type { WebGPUMemoryTracker3D } from './webgpuMemory3D.js';

/** Where the values these effects read sit in the frame extension, counted in floats. */
export const FX_FRAME_3D = Object.freeze({
  viewProjection: 0,
  previousViewProjection: 16,
  inverseViewProjection: 32,
  deltaSeconds: 59
} as const);

/** The light a surface reflects where nothing else is found; the same values its material was lit with. */
export interface FxEnvironment3D {
  /** The scene's environment cube, or undefined when ambient and hemisphere light stand in for it. */
  cube: GPUTextureView | undefined;
  sampler: GPUSampler | undefined;
  /** The last mip level of the cube: roughness 1 reads it. */
  lastMip: number;
  intensity: number;
  readonly ambient: ArrayLike<number>;
  readonly hemisphereSky: ArrayLike<number>;
  readonly hemisphereGround: ArrayLike<number>;
  /** The scene's fog as its materials read it: 0 none, 1 linear, 2 exponential; then near or density, then far. */
  readonly fog: ArrayLike<number>;
}

/** One frame as an effect sees it. The chain keeps one object and refills it. */
export interface FxFrame3D {
  readonly device: GPUDevice;
  readonly memory: Pick<WebGPUMemoryTracker3D, 'buffer' | 'texture' | 'destroy'>;
  encoder: GPUCommandEncoder;
  width: number;
  height: number;
  /** The frame extension's floats; see FX_FRAME_3D. */
  frame: Float32Array;
  /** Linear scene color, rgba16float. */
  color: GPUTextureView;
  depth: GPUTextureView;
  /** rgb10a2unorm: octahedral world normal, roughness, and 0 where no surface wrote it, 2/3 on one, 1 on a metal. */
  normal: GPUTextureView | undefined;
  /** rg16float: position on screen, 0 to 1, less the position a frame before. */
  velocity: GPUTextureView | undefined;
  environment: FxEnvironment3D | undefined;
  begin(descriptor: GPURenderPassDescriptor, label: string, width: number, height: number): GPURenderPassEncoder;
  end(pass: GPURenderPassEncoder): void;
}

/** A triangle over the whole output; texture rows run top-down, so V is flipped from clip space. */
export const FX_VERTEX_WGSL_3D = /* wgsl */ `
struct VertexOutput { @builtin(position) position: vec4f, @location(0) uv: vec2f }
@vertex fn vertexMain(@builtin(vertex_index) index: u32) -> VertexOutput {
    let p = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
    var output: VertexOutput;
    output.position = vec4f(p * 2.0 - 1.0, 0.0, 1.0);
    output.uv = vec2f(p.x, 1.0 - p.y);
    return output;
}
`;

/** Bind groups one pass keeps: two for a pair of history images, and two more for a second view. */
const KEPT_GROUPS = 4;
type Bound = { readonly resources: GPUBindingResource[]; readonly group: GPUBindGroup };

/**
 * One full-screen pass. Binding `i` of its shader is `resources[i]`; the caller keeps that array and only changes what
 * is in it, and as long as the same resources come back, no bind group is made.
 */
export class FxPass3D {
  #pipeline: GPURenderPipeline | undefined;
  readonly #groups: Bound[] = [];
  #next = 0;
  readonly #attachment: GPURenderPassColorAttachment = {
    view: undefined as unknown as GPUTextureView,
    loadOp: 'clear',
    storeOp: 'store',
    clearValue: [0, 0, 0, 0]
  };
  readonly #descriptor: GPURenderPassDescriptor;

  constructor(
    readonly label: string,
    readonly wgsl: string,
    readonly format: GPUTextureFormat
  ) {
    this.#descriptor = { label, colorAttachments: [this.#attachment] };
  }
  draw(
    context: FxFrame3D,
    output: GPUTextureView,
    width: number,
    height: number,
    resources: readonly GPUBindingResource[]
  ): void {
    const pipeline = (this.#pipeline ??= this.create(context.device));
    this.#attachment.view = output;
    const pass = context.begin(this.#descriptor, this.label, width, height);
    pass.setPipeline(pipeline);
    if (resources.length > 0) pass.setBindGroup(0, this.group(context.device, pipeline, resources));
    pass.draw(3);
    context.end(pass);
  }
  /** Drop everything made on the device; the next draw makes it again. */
  forget(): void {
    this.#pipeline = undefined;
    this.#groups.length = 0;
    this.#next = 0;
  }
  private create(device: GPUDevice): GPURenderPipeline {
    const module = device.createShaderModule({ code: this.wgsl, label: this.label });
    return device.createRenderPipeline({
      label: this.label,
      layout: 'auto',
      vertex: { module, entryPoint: 'vertexMain' },
      fragment: { module, entryPoint: 'fragmentMain', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list' }
    });
  }
  private group(
    device: GPUDevice,
    pipeline: GPURenderPipeline,
    resources: readonly GPUBindingResource[]
  ): GPUBindGroup {
    search: for (let g = 0; g < this.#groups.length; g++) {
      const kept = this.#groups[g]!;
      for (let i = 0; i < resources.length; i++) if (kept.resources[i] !== resources[i]) continue search;
      return kept.group;
    }
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: resources.map((resource, binding) => ({ binding, resource }))
    });
    this.#groups[this.#next] = { resources: [...resources], group };
    this.#next = (this.#next + 1) % KEPT_GROUPS;
    return group;
  }
}

/** A texture an effect draws into and reads, with one view of each mip and one of all. */
export interface FxSurface3D {
  readonly texture: GPUTexture;
  readonly view: GPUTextureView;
  readonly mips: readonly GPUTextureView[];
  readonly width: number;
  readonly height: number;
}
const RENDER_ATTACHMENT = 0x10,
  TEXTURE_BINDING = 0x04;
/** `existing` when it has the size asked for, or a new surface in its place. */
export function fxSurface3D(
  context: FxFrame3D,
  existing: FxSurface3D | undefined,
  width: number,
  height: number,
  format: GPUTextureFormat,
  mipLevelCount = 1
): FxSurface3D {
  if (
    existing &&
    existing.width === width &&
    existing.height === height &&
    existing.mips.length === Math.max(mipLevelCount, 1)
  )
    return existing;
  // Made before the old one goes, so a failure leaves the effect as it was.
  const texture = context.memory.texture(context.device, 'post', {
    size: [width, height],
    format,
    mipLevelCount,
    usage: RENDER_ATTACHMENT | TEXTURE_BINDING
  });
  const mips = Array.from({ length: mipLevelCount }, (_, baseMipLevel) =>
    texture.createView({ baseMipLevel, mipLevelCount: 1 })
  );
  context.memory.destroy(existing?.texture);
  return { texture, view: mipLevelCount === 1 ? mips[0]! : texture.createView(), mips, width, height };
}
