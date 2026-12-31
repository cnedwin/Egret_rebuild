// SPDX-License-Identifier: Apache-2.0
// The pictures of reflection probes on the graphics card: a cube of half floats for each probe, blurred level by
// level for rougher surfaces, all in one array that a shader reads.
// Methods: Karis, "Real Shading in Unreal Engine 4", 2013 (GGX prefiltering); Colbert and Krivanek, "GPU-Based
// Importance Sampling", GPU Gems 3, 2007 (reading a blurred level for rays that stand for much of the sky).
import { World3DError } from '../../rendering/world3d/core3D.js';
import type { WebGPUMemoryTracker3D } from './webgpuMemory3D.js';

const FORMAT = 'rgba16float',
  /** Rays a texel gathers from. More would not show, as each reads a level as wide as the gap between rays. */
  RAYS = 128,
  /** Bytes between two sets of numbers in the uniform buffer, as every device allows. */
  STRIDE = 256;

const SHADER = /* wgsl */ `
struct Step {
    face: f32,
    roughness: f32,
    size: f32,     // edge of the source's largest level
    brightest: f32,
}
@group(0) @binding(0) var<uniform> step: Step;
@group(0) @binding(1) var linearSampler: sampler;
@group(0) @binding(2) var view: texture_2d<f32>;
@group(0) @binding(3) var around: texture_cube<f32>;

struct Corner {
    @builtin(position) clip: vec4f,
    @location(0) at: vec2f,
}
@vertex fn corner(@builtin(vertex_index) index: u32) -> Corner {
    var out: Corner;
    let at = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
    out.clip = vec4f(at * 2.0 - 1.0, 0.0, 1.0);
    out.at = vec2f(at.x, 1.0 - at.y);
    return out;
}
/** A camera inside the cube sees each face mirrored against how a cube map stores it. */
@fragment fn takeFace(in: Corner) -> @location(0) vec4f {
    let color = textureSampleLevel(view, linearSampler, vec2f(1.0 - in.at.x, in.at.y), 0.0).rgb;
    return vec4f(clamp(color, vec3f(0.0), vec3f(step.brightest)), 1.0);
}
@fragment fn halve(in: Corner) -> @location(0) vec4f {
    return textureSampleLevel(view, linearSampler, in.at, 0.0);
}
fn faceDirection(face: i32, at: vec2f) -> vec3f {
    let s = at.x * 2.0 - 1.0;
    let t = at.y * 2.0 - 1.0;
    switch (face) {
        case 0: { return vec3f(1.0, -t, -s); }
        case 1: { return vec3f(-1.0, -t, s); }
        case 2: { return vec3f(s, 1.0, t); }
        case 3: { return vec3f(s, -1.0, -t); }
        case 4: { return vec3f(s, -t, 1.0); }
        default: { return vec3f(-s, -t, -1.0); }
    }
}
@fragment fn blur(in: Corner) -> @location(0) vec4f {
    let n = normalize(faceDirection(i32(step.face), in.at));
    if (step.roughness <= 0.0) { return vec4f(textureSampleLevel(around, linearSampler, n, 0.0).rgb, 1.0); }
    let up = select(vec3f(0.0, 0.0, 1.0), vec3f(1.0, 0.0, 0.0), abs(n.z) > 0.99);
    let tangent = normalize(cross(up, n));
    let bitangent = cross(n, tangent);
    let a = step.roughness * step.roughness;
    let texel = 4.0 * 3.14159265 / (6.0 * step.size * step.size);
    var sum = vec3f(0.0);
    var weight = 0.0;
    for (var i = 0u; i < ${RAYS}u; i++) {
        let u = (f32(i) + 0.5) / ${RAYS}.0;
        let turn = 6.2831853 * fract(f32(i) * 0.61803399);
        let cosine = sqrt((1.0 - u) / (1.0 + (a * a - 1.0) * u));
        let sine = sqrt(max(1.0 - cosine * cosine, 0.0));
        let h = tangent * (sine * cos(turn)) + bitangent * (sine * sin(turn)) + n * cosine;
        let l = 2.0 * dot(n, h) * h - n;
        let nl = dot(n, l);
        if (nl <= 0.0) { continue; }
        let d = cosine * cosine * (a * a - 1.0) + 1.0;
        let share = a * a / (3.14159265 * d * d) * 0.25;
        let level = max(0.5 * log2(1.0 / (${RAYS}.0 * share * texel)) + 0.5, 0.0);
        sum += textureSampleLevel(around, linearSampler, l, level).rgb * nl;
        weight += nl;
    }
    return vec4f(sum / max(weight, 0.0001), 1.0);
}
`;

interface Parts {
  readonly take: GPURenderPipeline;
  readonly halve: GPURenderPipeline;
  readonly blur: GPURenderPipeline;
  readonly sampler: GPUSampler;
  readonly numbers: GPUBuffer;
  /** Where a picture is put together before it is blurred. */
  readonly work: GPUTexture;
}

/** The array of pictures and what makes them. Made when the first probe is captured. */
export class ReflectionPictures3D {
  /** Edge of a picture in texels, and how many there is room for. */
  readonly size: number;
  readonly count: number;
  readonly texture: GPUTexture;
  /** As a shader binds it. */
  readonly view: GPUTextureView;
  readonly levels: number;
  readonly #device: GPUDevice;
  readonly #memory: WebGPUMemoryTracker3D;
  #parts: Parts | undefined;

  constructor(device: GPUDevice, memory: WebGPUMemoryTracker3D, count: number, size = 128) {
    if (!Number.isInteger(Math.log2(size)) || size < 16 || size > 512)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'reflection picture size: a power of two from 16 to 512');
    this.#device = device;
    this.#memory = memory;
    this.size = size;
    this.count = count;
    // It ends at 8 by 8, as a high dynamic range environment does: a surface of roughness 1 needs no more.
    this.levels = Math.log2(size) - 2;
    this.texture = memory.texture(device, 'textures', {
      size: [size, size, 6 * count],
      format: FORMAT,
      mipLevelCount: this.levels,
      usage: 4 /* TEXTURE_BINDING */ | 16 /* RENDER_ATTACHMENT */ | 1 /* COPY_SRC */ | 2 /* COPY_DST */
    });
    this.view = this.texture.createView({ dimension: 'cube-array' });
  }

  private parts(): Parts {
    if (this.#parts) return this.#parts;
    const device = this.#device,
      module = device.createShaderModule({ code: SHADER }),
      pipeline = (entryPoint: string): GPURenderPipeline =>
        device.createRenderPipeline({
          label: 'reflection picture ' + entryPoint,
          layout: 'auto',
          vertex: { module, entryPoint: 'corner' },
          fragment: { module, entryPoint, targets: [{ format: FORMAT }] }
        }),
      steps = 6 * (this.levels + 1),
      [numbers, work] = this.#memory.prepare(() => [
        this.#memory.buffer(device, 'internal', { size: steps * STRIDE, usage: 64 /* UNIFORM */ | 8 /* COPY_DST */ }),
        this.#memory.texture(device, 'internal', {
          size: [this.size, this.size, 6],
          format: FORMAT,
          mipLevelCount: this.levels,
          usage: 4 /* TEXTURE_BINDING */ | 16 /* RENDER_ATTACHMENT */
        })
      ]);
    const data = new Float32Array((steps * STRIDE) / 4);
    for (let i = 0; i < steps; i++) {
      const level = Math.floor(i / 6);
      data.set([i % 6, Math.min(level / (this.levels - 1), 1), this.size, 1000], (i * STRIDE) / 4);
    }
    device.queue.writeBuffer(numbers, 0, data);
    return (this.#parts = {
      take: pipeline('takeFace'),
      halve: pipeline('halve'),
      blur: pipeline('blur'),
      sampler: device.createSampler({
        magFilter: 'linear',
        minFilter: 'linear',
        mipmapFilter: 'linear'
      }),
      numbers,
      work
    });
  }
  private draw(
    encoder: GPUCommandEncoder,
    pipeline: GPURenderPipeline,
    view: GPUTextureView,
    entries: GPUBindGroupEntry[]
  ): void {
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }]
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, this.#device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries }));
    pass.draw(3);
    pass.end();
  }
  private numbers(parts: Parts, level: number, face: number): GPUBindGroupEntry {
    return { binding: 0, resource: { buffer: parts.numbers, offset: (level * 6 + face) * STRIDE, size: 16 } };
  }

  /**
   * Takes over one face of the picture being made, from an image a camera with a field of view of 90 degrees drew.
   * It holds linear light, first row on top.
   */
  takeFace(encoder: GPUCommandEncoder, face: number, image: GPUTextureView): void {
    const parts = this.parts(),
      view = (baseMipLevel: number): GPUTextureView =>
        parts.work.createView({
          dimension: '2d',
          baseArrayLayer: face,
          arrayLayerCount: 1,
          baseMipLevel,
          mipLevelCount: 1
        }),
      sampler = { binding: 1, resource: parts.sampler };
    this.draw(encoder, parts.take, view(0), [this.numbers(parts, 0, face), sampler, { binding: 2, resource: image }]);
    for (let level = 1; level < this.levels; level++)
      this.draw(encoder, parts.halve, view(level), [sampler, { binding: 2, resource: view(level - 1) }]);
  }
  /** Blurs the six faces taken last into the array: afterwards `picture` shows them. */
  finish(encoder: GPUCommandEncoder, picture: number): void {
    if (!(picture >= 0 && picture < this.count))
      throw new World3DError('WORLD3D_INPUT_INVALID', `reflection picture ${picture} of ${this.count}`);
    const parts = this.parts(),
      around = { binding: 3, resource: parts.work.createView({ dimension: 'cube' }) },
      sampler = { binding: 1, resource: parts.sampler };
    for (let level = 0; level < this.levels; level++)
      for (let face = 0; face < 6; face++)
        this.draw(
          encoder,
          parts.blur,
          this.texture.createView({
            dimension: '2d',
            baseArrayLayer: picture * 6 + face,
            arrayLayerCount: 1,
            baseMipLevel: level,
            mipLevelCount: 1
          }),
          [this.numbers(parts, level, face), sampler, around]
        );
  }
  /**
   * Take over the pictures of a smaller array of the same picture size, so that more can join them. The sides of the
   * picture being made come along, and what makes them: the other is of no further use.
   */
  copyFrom(encoder: GPUCommandEncoder, other: ReflectionPictures3D): void {
    for (let mipLevel = 0; mipLevel < this.levels; mipLevel++) {
      const edge = this.size >> mipLevel;
      encoder.copyTextureToTexture({ texture: other.texture, mipLevel }, { texture: this.texture, mipLevel }, [
        edge,
        edge,
        6 * Math.min(this.count, other.count)
      ]);
    }
    this.#parts = other.#parts;
    other.#parts = undefined;
  }
  dispose(): void {
    this.#memory.destroy(this.texture);
    if (this.#parts) {
      this.#memory.destroy(this.#parts.work);
      this.#memory.destroy(this.#parts.numbers);
      this.#parts = undefined;
    }
  }
}
