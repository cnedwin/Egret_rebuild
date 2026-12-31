// SPDX-License-Identifier: Apache-2.0
// The part of the WebGPU post chain that runs the engine's effects and the application's passes: the surfaces the
// picture moves through, and the textures, buffers, bind groups and pipelines those steps keep between frames.
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import type { Scene3D } from '../../rendering/world3d/Object3D.js';
import type { Texture3D } from '../../rendering/world3d/Texture3D.js';
import {
  POST_DATA_VECTORS_3D,
  POST_PASS_FLOATS_3D,
  POST_PASS_OFFSETS_3D,
  POST_UNWRITTEN_3D,
  POST_VERTEX_WGSL_3D,
  postPassWgsl3D
} from './post3D.js';
import type { PostProcessSettings3D, PostView3D } from './post3D.js';
import type {
  PostContext3D,
  PostEffect3D,
  PostEnvironment3D,
  PostHistory3D,
  PostPyramid3D,
  PostResource3D,
  PostWarmup3D
} from './postEffects3D.js';
import { FRAME_EXT_FLOATS_3D, FRAME_EXT_OFFSETS_3D } from './frameExt3D.js';
import type { PostPart3D, PostViewState3D } from './postFrame3D.js';
import { readsPostData3D } from './postPass3D.js';
import type { PostPassNode3D } from './postPass3D.js';
import type { PostPlan3D, PostStep3D } from './postPlan3D.js';
import { isPostPass3D } from './postPlan3D.js';
import type { WebGPUFrameRecorder3D } from './webGPUFrameMetrics3D.js';
import type { WebGPUMemoryTracker3D } from './webgpuMemory3D.js';

// Numeric WebGPU flags, so this module does not depend on the browser globals at load time.
const UNIFORM = 0x40,
  COPY_DST = 0x08,
  TEXTURE_COPY_DST = 0x02,
  TEXTURE_BINDING = 0x04,
  STORAGE_BINDING = 0x08,
  RENDER_ATTACHMENT = 0x10,
  FRAGMENT = 0x2;
/** The picture stays in half floats all the way, display passes included, so that no step adds banding. */
export const POST_PICTURE_FORMAT_3D: GPUTextureFormat = 'rgba16float';
/** Bind groups kept for one use: two for histories that take turns, for two views. */
const KEPT_GROUPS = 4;
/** Frames a picture surface stays without use, as when two views of different sizes take turns. */
const KEPT_FRAMES = 60;
/** The most picture surfaces, and sizes of one scratch texture, that stay while the size keeps changing. */
const KEPT_PICTURES = 8,
  KEPT_SIZES = 2;

/** Resolves a texture of the application to what a pass binds. */
export type PostTextureSource3D = (texture: Texture3D) => {
  readonly view: GPUTextureView;
  readonly sampler: GPUSampler;
};

interface Surface extends PostPyramid3D {
  readonly texture: GPUTexture;
  readonly width: number;
  readonly height: number;
  readonly format: GPUTextureFormat;
  readonly storage: boolean;
  used: number;
}
class History implements PostHistory3D {
  valid = false;
  turn = 0;
  last = -1;
  constructor(readonly surfaces: readonly [Surface, Surface]) {}
  get read(): GPUTextureView {
    return this.surfaces[1 - this.turn]!.view;
  }
  get write(): GPUTextureView {
    return this.surfaces[this.turn]!.view;
  }
}
export interface Groups {
  readonly resources: PostResource3D[][];
  readonly groups: GPUBindGroup[];
  next: number;
}
/** What one effect keeps, by the names it gave. */
interface Store {
  readonly scratch: Map<string, Surface[]>;
  readonly uniforms: Map<string, GPUBufferBinding & { size: number }>;
  readonly groups: Map<string, Groups>;
  readonly pipelines: Map<string, GPURenderPipeline>;
  readonly layouts: Map<GPUBindGroupLayout, GPUPipelineLayout>;
}
/** One list pass of a frame: its numbers and groups. Passes take these by position, so an unlisted pass leaves none. */
interface Slot {
  readonly binding: GPUBufferBinding;
  readonly groups: Groups;
  /** What a pass that reads its data binds besides. */
  data: { readonly binding: GPUBufferBinding; readonly groups: Groups } | undefined;
}
/** How a list pass is bound. */
interface PassLayout {
  readonly group: GPUBindGroupLayout;
  readonly pipeline: GPUPipelineLayout;
}

export const newGroups = (): Groups => ({ resources: [], groups: [], next: 0 });
/** A buffer binding made anew each frame still names the same buffer. */
const same = (a: PostResource3D, b: PostResource3D): boolean =>
  a === b || ('buffer' in a && 'buffer' in b && a.buffer === b.buffer && a.offset === b.offset && a.size === b.size);

export class PostGraphWebGPU3D implements PostContext3D {
  readonly format = POST_PICTURE_FORMAT_3D;
  seeThrough = false;
  // The frame, set by begin().
  encoder!: GPUCommandEncoder;
  settings!: PostProcessSettings3D;
  scene!: Scene3D;
  camera!: Camera3D;
  color!: GPUTextureView;
  width = 1;
  height = 1;
  innerWidth = 1;
  innerHeight = 1;
  outputWidth = 1;
  outputHeight = 1;
  depth!: GPUTextureView;
  normal!: GPUTextureView;
  velocity!: GPUTextureView;
  frame!: Float32Array;
  environment!: PostEnvironment3D;
  frameBuffer!: GPUBufferBinding;
  readonly linear: GPUSampler;
  readonly nearest: GPUSampler;

  view!: PostViewState3D;
  /** What the parts of the composite bind this frame. */
  readonly parts = new Map<PostEffect3D, readonly PostResource3D[]>();
  #projection!: PostView3D;
  get inverseProjection(): Float32Array {
    return this.#projection.inverseProjection;
  }
  #plan!: PostPlan3D;
  #frameNumber = 0;
  #effect: PostEffect3D | undefined;
  #next: GPUTextureView | undefined;
  #nextWidth = 1;
  #nextHeight = 1;
  readonly #pictures: Surface[] = [];
  readonly #stores = new Map<PostEffect3D, Store>();
  readonly #histories = new Map<PostViewState3D, Map<PostEffect3D, Map<string, History>>>();
  readonly #slots: Slot[] = [];
  #slot = 0;
  readonly #params = new Float32Array(POST_PASS_FLOATS_3D);
  readonly #passLayout: PassLayout;
  // Made with the first pass that reads its data.
  #dataLayout: PassLayout | undefined;
  #data: Float32Array<ArrayBuffer> | undefined;
  readonly #passPipelines = new Map<
    string,
    { source: string; layout: PassLayout; module: GPUShaderModule; made: Map<GPUTextureFormat, GPURenderPipeline> }
  >();
  readonly #resources: PostResource3D[] = [];
  #open = false;
  #blank: GPUTexture | undefined;
  #blankView!: GPUTextureView;
  #still: GPUTexture | undefined;
  #stillView!: GPUTextureView;
  // One render pass descriptor, changed for each pass.
  readonly #attachment: GPURenderPassColorAttachment = {
    view: undefined!,
    loadOp: 'clear',
    storeOp: 'store',
    clearValue: [0, 0, 0, 0]
  };
  #output: GPUTextureView | undefined;
  #part: PostPart3D | undefined;
  readonly #descriptor: GPURenderPassDescriptor = { colorAttachments: [this.#attachment] };

  constructor(
    readonly device: GPUDevice,
    readonly memory: WebGPUMemoryTracker3D,
    private readonly metrics: WebGPUFrameRecorder3D,
    private readonly textures: PostTextureSource3D
  ) {
    const clamp = { addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' } as const;
    this.linear = device.createSampler({ magFilter: 'linear', minFilter: 'linear', ...clamp });
    this.nearest = device.createSampler({ magFilter: 'nearest', minFilter: 'nearest', ...clamp });
    this.#passLayout = this.passLayout([]);
  }
  private passLayout(more: readonly GPUBindGroupLayoutEntry[]): PassLayout {
    const { device } = this,
      texture = { visibility: FRAGMENT, texture: {} };
    const group = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: FRAGMENT, buffer: {} },
        { binding: 1, ...texture },
        { binding: 2, visibility: FRAGMENT, sampler: {} },
        { binding: 3, visibility: FRAGMENT, texture: { sampleType: 'depth' } },
        { binding: 4, ...texture },
        { binding: 5, ...texture },
        { binding: 6, ...texture },
        { binding: 7, ...texture },
        { binding: 8, visibility: FRAGMENT, sampler: {} },
        ...more
      ]
    });
    return { group, pipeline: device.createPipelineLayout({ bindGroupLayouts: [group] }) };
  }
  /** What every frame binds, made with the first one and given back by rest(). */
  private open(): void {
    const { device, memory } = this;
    memory.prepare(() => {
      this.frameBuffer = {
        buffer: memory.buffer(device, 'post', { size: FRAME_EXT_FLOATS_3D * 4, usage: UNIFORM | COPY_DST })
      };
      // One texel each that says "not written", bound where the scene pass wrote no normals or velocities.
      this.#blank = memory.texture(device, 'post', {
        size: [1, 1],
        format: 'rgba8unorm',
        usage: TEXTURE_BINDING | TEXTURE_COPY_DST
      });
      this.#still = memory.texture(device, 'post', {
        size: [1, 1],
        format: 'rg16float',
        usage: TEXTURE_BINDING | TEXTURE_COPY_DST
      });
    });
    device.queue.writeTexture({ texture: this.#blank! }, new Uint8Array(4).fill(POST_UNWRITTEN_3D.normal), {}, [1, 1]);
    device.queue.writeTexture(
      { texture: this.#still! },
      new Uint16Array(2).fill(POST_UNWRITTEN_3D.velocityHalf),
      {},
      [1, 1]
    );
    this.#blankView = this.#blank!.createView();
    this.#stillView = this.#still!.createView();
    this.#open = true;
  }

  begin(
    encoder: GPUCommandEncoder,
    plan: PostPlan3D,
    view: PostViewState3D,
    frame: Float32Array,
    environment: PostEnvironment3D,
    projection: PostView3D,
    settings: PostProcessSettings3D,
    scene: Scene3D,
    color: GPUTextureView,
    depth: GPUTextureView,
    normal: GPUTextureView | undefined,
    velocity: GPUTextureView | undefined,
    width: number,
    height: number,
    output: GPUTextureView,
    part: PostPart3D | undefined
  ): void {
    if (!this.#open) this.open();
    this.#output = output;
    this.#part = part;
    this.encoder = encoder;
    this.settings = settings;
    this.scene = scene;
    this.camera = view.camera;
    this.#plan = plan;
    this.view = view;
    this.#projection = projection;
    this.frame = frame;
    this.environment = environment;
    this.depth = depth;
    this.normal = normal ?? this.#blankView;
    this.velocity = velocity ?? this.#stillView;
    this.innerWidth = plan.innerWidth;
    this.innerHeight = plan.innerHeight;
    this.outputWidth = width;
    this.outputHeight = height;
    this.seeThrough = plan.seeThrough;
    this.#slot = 0;
    this.#frameNumber++;
    this.picture(color, plan.innerWidth, plan.innerHeight);
    this.device.queue.writeBuffer(this.frameBuffer.buffer, 0, frame as Float32Array<ArrayBuffer>);
    this.#fill();
    if (this.#frameNumber % KEPT_FRAMES === 0) this.prune();
  }
  /** Keep neither the scene nor the camera between frames. */
  finish(): void {
    this.scene = this.camera = this.encoder = this.view = undefined!;
    this.#output = this.#part = undefined;
    this.parts.clear();
  }
  /** The members every list pass of the frame shares. */
  #fill(): void {
    const p = this.#params,
      at = POST_PASS_OFFSETS_3D,
      F = FRAME_EXT_OFFSETS_3D,
      { frame, camera } = this;
    for (let i = 0; i < 16; i++) {
      p[at.viewProjection + i] = frame[F.viewProjection + i]!;
      p[at.previousViewProjection + i] = frame[F.previousViewProjection + i]!;
      p[at.cameraMatrix + i] = camera.matrixWorld[i]!;
      p[at.inverseProjection + i] = this.#projection.inverseProjection[i]!;
    }
    for (let i = 0; i < 4; i++) {
      p[at.resolution + i] = frame[F.size + i]!;
      p[at.time + i] = frame[F.time + i]!;
      p[at.cameraPosition + i] = i < 3 ? camera.matrixWorld[12 + i]! : 1;
    }
  }
  /** Say what the picture is now. */
  picture(view: GPUTextureView, width: number, height: number): void {
    this.color = view;
    this.width = width;
    this.height = height;
  }
  /** A surface of this size that is not the picture. */
  spare(width: number, height: number): GPUTextureView {
    let found: Surface | undefined;
    for (let i = this.#pictures.length - 1; i >= 0; i--) {
      const surface = this.#pictures[i]!;
      if (surface.width === width && surface.height === height && surface.view !== this.color) found = surface;
      else if (this.#frameNumber - surface.used > KEPT_FRAMES) {
        this.memory.destroy(surface.texture);
        this.#pictures.splice(i, 1);
      }
    }
    if (!found) {
      found = this.surface(width, height, this.format, false);
      this.retire(this.#pictures, KEPT_PICTURES - 1);
      this.#pictures.push(found);
    }
    found.used = this.#frameNumber;
    return found.view;
  }
  /** Leave at most `count`, the latest used. What this frame has drawn into stays. */
  private retire(surfaces: Surface[], count: number): void {
    while (surfaces.length > count) {
      let oldest = 0;
      for (let i = 1; i < surfaces.length; i++) if (surfaces[i]!.used < surfaces[oldest]!.used) oldest = i;
      if (surfaces[oldest]!.used === this.#frameNumber) return;
      this.memory.park(surfaces[oldest]!.texture);
      surfaces.splice(oldest, 1);
    }
  }
  private surface(
    width: number,
    height: number,
    format: GPUTextureFormat,
    storage: boolean,
    mipLevelCount = 1
  ): Surface {
    return this.memory.prepare(() => {
      const texture = this.memory.texture(this.device, 'post', {
        size: [width, height],
        format,
        ...(mipLevelCount > 1 ? { mipLevelCount } : {}),
        usage: RENDER_ATTACHMENT | TEXTURE_BINDING | (storage ? STORAGE_BINDING : 0)
      });
      const view = texture.createView(),
        mips =
          mipLevelCount === 1
            ? [view]
            : Array.from({ length: mipLevelCount }, (_, baseMipLevel) =>
                texture.createView({ baseMipLevel, mipLevelCount: 1 })
              );
      return { texture, view, mips, width, height, format, storage, used: this.#frameNumber };
    });
  }

  /** Run one step of the plan. A step that gives no picture leaves the last one. */
  step(step: PostStep3D): void {
    if (isPostPass3D(step)) {
      const next = this.spare(this.width, this.height);
      this.pass(step, next, this.format, false);
      this.picture(next, this.width, this.height);
      return;
    }
    this.#effect = step;
    this.#next = undefined;
    this.#nextWidth = step.stage === 'temporal' ? this.outputWidth : this.width;
    this.#nextHeight = step.stage === 'temporal' ? this.outputHeight : this.height;
    try {
      step.record(this);
      if (this.#next) this.picture(this.#next, this.#nextWidth, this.#nextHeight);
    } finally {
      this.#effect = this.#next = undefined;
    }
  }
  /** Draw a list pass from the picture into `output`; `decode` when that converts linear values to sRGB on write. */
  pass(pass: PostPassNode3D, output: GPUTextureView, format: GPUTextureFormat, decode: boolean): void {
    let slot = this.#slots[this.#slot];
    if (!slot)
      this.#slots[this.#slot] = slot = {
        binding: {
          buffer: this.memory.buffer(this.device, 'post', {
            size: POST_PASS_FLOATS_3D * 4,
            usage: UNIFORM | COPY_DST
          })
        },
        groups: newGroups(),
        data: undefined
      };
    this.#slot++;
    const p = this.#params,
      at = POST_PASS_OFFSETS_3D;
    p.set(pass.uniforms, at.custom);
    p[at.size] = this.width;
    p[at.size + 1] = this.height;
    p[at.size + 2] = 1 / this.width;
    p[at.size + 3] = 1 / this.height;
    p[at.output] = decode ? 1 : 0;
    this.device.queue.writeBuffer(slot.binding.buffer, 0, p);
    const [first, second] = pass.textures,
      a = first && !first.isDisposed ? this.textures(first) : undefined,
      b = second && !second.isDisposed ? this.textures(second) : undefined;
    const resources = this.#resources;
    resources[0] = slot.binding;
    resources[1] = this.color;
    resources[2] = this.linear;
    resources[3] = this.depth;
    resources[4] = this.normal;
    resources[5] = this.velocity;
    resources[6] = a?.view ?? this.#blankView;
    resources[7] = b?.view ?? this.#blankView;
    resources[8] = a?.sampler ?? b?.sampler ?? this.linear;
    resources.length = 9;
    let { groups } = slot;
    const { layout } = this.program(pass);
    if (pass.data && layout === this.#dataLayout) {
      const size = POST_DATA_VECTORS_3D * 16,
        data = (this.#data ??= new Float32Array(POST_DATA_VECTORS_3D * 4));
      slot.data ??= {
        binding: { buffer: this.memory.buffer(this.device, 'post', { size, usage: UNIFORM | COPY_DST }) },
        groups: newGroups()
      };
      data.set(pass.data);
      data.fill(0, pass.data.length);
      this.device.queue.writeBuffer(slot.data.binding.buffer, 0, data);
      resources[9] = slot.data.binding;
      groups = slot.data.groups;
    }
    this.fullscreen(
      pass.key,
      this.passPipeline(pass, format),
      this.bind(groups, layout.group, resources),
      output,
      this.width,
      this.height
    );
  }
  private passPipeline(pass: PostPassNode3D, format: GPUTextureFormat): GPURenderPipeline {
    const program = this.program(pass);
    let pipeline = program.made.get(format);
    if (!pipeline)
      program.made.set(
        format,
        (pipeline = this.device.createRenderPipeline(this.describePass(pass.key, program, format)))
      );
    return pipeline;
  }
  private describePass(
    key: string,
    { module, layout }: { readonly module: GPUShaderModule; readonly layout: PassLayout },
    format: GPUTextureFormat
  ): GPURenderPipelineDescriptor {
    return {
      label: 'post/pass/' + key + '/' + format,
      layout: layout.pipeline,
      vertex: { module, entryPoint: 'vertexMain' },
      fragment: { module, entryPoint: 'fragmentMain', targets: [{ format }] },
      primitive: { topology: 'triangle-list' }
    };
  }
  private program(pass: PostPassNode3D): {
    readonly module: GPUShaderModule;
    readonly layout: PassLayout;
    readonly made: Map<GPUTextureFormat, GPURenderPipeline>;
  } {
    const { key } = pass,
      source = pass.wgsl!;
    let program = this.#passPipelines.get(key);
    if (!program || program.source !== source) {
      const data = readsPostData3D(source),
        module = this.device.createShaderModule({ code: postPassWgsl3D(source, data), label: 'post/pass/' + key }),
        layout = data
          ? (this.#dataLayout ??= this.passLayout([{ binding: 9, visibility: FRAGMENT, buffer: {} }]))
          : this.#passLayout;
      this.#passPipelines.set(key, (program = { source, layout, module, made: new Map() }));
      // A frame drawn with a broken program is lost whole. Leave the pass out as soon as the compiler has answered;
      // the browser reports its message.
      const { refused } = this.#plan;
      void module.getCompilationInfo?.().then(
        info => {
          if (info?.messages.some(message => message.type === 'error')) refused.set(key, source);
        },
        () => undefined
      );
    }
    return program;
  }

  // ---- what effects call --------------------------------------------------------
  private store(effect = this.#effect!): Store {
    let store = this.#stores.get(effect);
    if (!store)
      this.#stores.set(
        effect,
        (store = {
          scratch: new Map(),
          uniforms: new Map(),
          groups: new Map(),
          pipelines: new Map(),
          layouts: new Map()
        })
      );
    return store;
  }
  write(): GPUTextureView {
    return (this.#next ??= this.spare(this.#nextWidth, this.#nextHeight));
  }
  replace(view: GPUTextureView): void {
    this.#next = view;
  }
  scratch(name: string, width: number, height: number, format: GPUTextureFormat, storage = false): GPUTextureView {
    return this.kept(name, width, height, format, storage, 1).view;
  }
  pyramid(name: string, width: number, height: number, format: GPUTextureFormat, levels: number): PostPyramid3D {
    return this.kept(name, width, height, format, false, levels);
  }
  private kept(
    name: string,
    width: number,
    height: number,
    format: GPUTextureFormat,
    storage: boolean,
    levels: number
  ): Surface {
    const { scratch } = this.store();
    let sizes = scratch.get(name);
    if (!sizes) scratch.set(name, (sizes = []));
    for (const surface of sizes)
      if (surface.mips.length === levels && fits(surface, width, height, format, storage)) {
        surface.used = this.#frameNumber;
        return surface;
      }
    // Two views of different sizes may take turns.
    const next = this.surface(width, height, format, storage, levels);
    this.retire(sizes, KEPT_SIZES - 1);
    sizes.push(next);
    return next;
  }
  history(name: string, width: number, height: number, format: GPUTextureFormat, storage = false): PostHistory3D {
    const effect = this.#effect!,
      view = this.view;
    let ofView = this.#histories.get(view);
    if (!ofView) this.#histories.set(view, (ofView = new Map()));
    let ofEffect = ofView.get(effect);
    if (!ofEffect) ofView.set(effect, (ofEffect = new Map()));
    let history = ofEffect.get(name);
    if (!history || !fits(history.surfaces[0], width, height, format, storage)) {
      const next = this.memory.prepare(
        () => new History([this.surface(width, height, format, storage), this.surface(width, height, format, storage)])
      );
      if (history) this.release(history);
      ofEffect.set(name, (history = next));
    }
    history.surfaces[0].used = this.#frameNumber;
    if (history.last !== view.count) {
      history.valid = history.last === view.count - 1;
      history.turn = 1 - history.turn;
      history.last = view.count;
    }
    return history;
  }
  uniform(name: string, data: Float32Array): GPUBufferBinding {
    const { uniforms } = this.store();
    let binding = uniforms.get(name);
    if (!binding || binding.size !== data.byteLength) {
      this.memory.destroy(binding?.buffer);
      binding = {
        buffer: this.memory.buffer(this.device, 'post', { size: data.byteLength, usage: UNIFORM | COPY_DST }),
        size: data.byteLength
      };
      uniforms.set(name, binding);
    }
    this.device.queue.writeBuffer(binding.buffer, 0, data as Float32Array<ArrayBuffer>);
    return binding;
  }
  group(name: string, layout: GPUBindGroupLayout, resources: readonly PostResource3D[]): GPUBindGroup {
    const { groups } = this.store();
    let kept = groups.get(name);
    if (!kept) groups.set(name, (kept = newGroups()));
    return this.bind(kept, layout, resources);
  }
  /** The binding of a whole buffer, one object for each buffer. */
  binding(buffer: GPUBuffer): GPUBufferBinding {
    let binding = this.#bindings.get(buffer);
    if (!binding) this.#bindings.set(buffer, (binding = { buffer }));
    return binding;
  }
  readonly #bindings = new WeakMap<GPUBuffer, GPUBufferBinding>();
  bind(kept: Groups, layout: GPUBindGroupLayout, resources: readonly PostResource3D[]): GPUBindGroup {
    for (let i = 0; i < kept.groups.length; i++) {
      const old = kept.resources[i]!;
      let matches = old.length === resources.length;
      for (let j = 0; matches && j < old.length; j++) matches = same(old[j]!, resources[j]!);
      if (matches) return kept.groups[i]!;
    }
    const group = this.device.createBindGroup({
      layout,
      entries: resources.map((resource, binding) => ({ binding, resource }))
    });
    kept.resources[kept.next] = [...resources];
    kept.groups[kept.next] = group;
    kept.next = (kept.next + 1) % KEPT_GROUPS;
    return group;
  }
  pipeline(
    name: string,
    source: string,
    layout: GPUBindGroupLayout,
    format: GPUTextureFormat | readonly GPUTextureFormat[],
    blend?: GPUBlendState
  ): GPURenderPipeline {
    const { pipelines } = this.store();
    let pipeline = pipelines.get(name);
    if (!pipeline)
      pipelines.set(
        name,
        (pipeline = this.device.createRenderPipeline(this.describe(this.#effect!, name, source, layout, format, blend)))
      );
    return pipeline;
  }
  private describe(
    effect: PostEffect3D,
    name: string,
    source: string,
    layout: GPUBindGroupLayout,
    format: GPUTextureFormat | readonly GPUTextureFormat[],
    blend: GPUBlendState | undefined
  ): GPURenderPipelineDescriptor {
    const { layouts } = this.store(effect),
      label = 'post/' + effect.key + '/' + name,
      module = this.device.createShaderModule({ code: POST_VERTEX_WGSL_3D + source, label }),
      formats = typeof format === 'string' ? [format] : format;
    let pipelineLayout = layouts.get(layout);
    if (!pipelineLayout)
      layouts.set(layout, (pipelineLayout = this.device.createPipelineLayout({ bindGroupLayouts: [layout] })));
    return {
      label,
      layout: pipelineLayout,
      vertex: { module, entryPoint: 'vertexMain' },
      fragment: {
        module,
        entryPoint: 'fragmentMain',
        targets: formats.map(format => ({ format, ...(blend ? { blend } : {}) }))
      },
      primitive: { topology: 'triangle-list' }
    };
  }
  /** Make what this step draws with in the background. Adds a promise for each pipeline to `jobs`. */
  warm(
    step: PostStep3D,
    settings: PostProcessSettings3D,
    plan: PostPlan3D,
    formats: readonly GPUTextureFormat[],
    jobs: Promise<unknown>[],
    probes: boolean
  ): void {
    if (isPostPass3D(step)) {
      this.#plan = plan;
      for (const format of formats) {
        const program = this.program(step),
          { made } = program;
        if (!made.has(format))
          jobs.push(
            this.device
              .createRenderPipelineAsync(this.describePass(step.key, program, format))
              // A pass whose shader is refused is reported by name and left out; it does not hold up the others.
              .then(
                pipeline => void (made.has(format) || made.set(format, pipeline)),
                () => undefined
              )
          );
      }
      return;
    }
    const { pipelines } = this.store(step);
    step.warm?.({
      device: this.device,
      settings,
      probes,
      format: this.format,
      seeThrough: plan.seeThrough,
      pipeline: (name, source, layout, format, blend) => {
        if (pipelines.has(name)) return;
        jobs.push(
          this.device
            .createRenderPipelineAsync(this.describe(step, name, source, layout, format, blend))
            .then(pipeline => void (pipelines.has(name) || pipelines.set(name, pipeline)))
        );
      }
    } satisfies PostWarmup3D);
  }
  beginPass(label: string, descriptor: GPURenderPassDescriptor, width: number, height: number): GPURenderPassEncoder {
    return this.metrics.begin(this.encoder, descriptor, 'postprocess', width, height, 'post-effect', undefined, label);
  }
  endPass(pass: GPURenderPassEncoder): void {
    this.metrics.end(pass, true);
    this.draws++;
  }
  compose(resources: readonly PostResource3D[]): void {
    this.parts.set(this.#effect!, resources);
  }
  fullscreen(
    label: string,
    pipeline: GPURenderPipeline,
    group: GPUBindGroup,
    target: GPUTextureView,
    width: number,
    height: number,
    load = false
  ): void {
    this.#attachment.view = target;
    const part = target === this.#output ? this.#part : undefined;
    this.#attachment.loadOp = load || (part && !part.clear) ? 'load' : 'clear';
    // The recorder may have asked this descriptor for timestamps in an earlier frame.
    delete this.#descriptor.timestampWrites;
    const pass = this.metrics.begin(
      this.encoder,
      this.#descriptor,
      'postprocess',
      width,
      height,
      this.#effect ? 'post-effect' : 'post-pass',
      undefined,
      label
    );
    if (part) pass.setViewport(part.x, part.y, part.width, part.height, 0, 1);
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.draw(3);
    this.metrics.end(pass, true);
    this.draws++;
  }
  /** Triangles drawn since the chain last asked. */
  draws = 0;
  beginCompute(label: string): GPUComputePassEncoder {
    return this.metrics.beginCompute(this.encoder, label);
  }
  endCompute(pass: GPUComputePassEncoder): void {
    this.metrics.endCompute(pass);
  }

  // ---- letting go ---------------------------------------------------------------
  private release(history: History): void {
    for (const surface of history.surfaces) this.memory.destroy(surface.texture);
  }
  /** Textures of an effect that was turned off go back after a while, not at once, since it may be turned on again. */
  private prune(): void {
    for (const { scratch } of this.#stores.values())
      for (const sizes of scratch.values())
        for (let i = sizes.length - 1; i >= 0; i--)
          if (this.#frameNumber - sizes[i]!.used > KEPT_FRAMES) {
            this.memory.destroy(sizes[i]!.texture);
            sizes.splice(i, 1);
          }
    for (const ofView of this.#histories.values())
      for (const ofEffect of ofView.values())
        for (const [name, history] of ofEffect)
          if (this.#frameNumber - history.surfaces[0].used > KEPT_FRAMES) {
            this.release(history);
            ofEffect.delete(name);
          }
  }
  forgetView(view: PostViewState3D): void {
    for (const ofEffect of this.#histories.get(view)?.values() ?? [])
      for (const history of ofEffect.values()) this.release(history);
    this.#histories.delete(view);
  }
  /**
   * Give back the pictures, histories and buffers. The programs stay: turning an effect off and on again compiles
   * nothing.
   */
  rest(): void {
    for (const view of [...this.#histories.keys()]) this.forgetView(view);
    for (const store of this.#stores.values()) {
      for (const sizes of store.scratch.values()) for (const surface of sizes) this.memory.destroy(surface.texture);
      for (const binding of store.uniforms.values()) this.memory.destroy(binding.buffer);
      store.scratch.clear();
      store.uniforms.clear();
      store.groups.clear();
    }
    for (const surface of this.#pictures) this.memory.destroy(surface.texture);
    this.#pictures.length = 0;
    for (const slot of this.#slots) {
      this.memory.destroy(slot.binding.buffer);
      this.memory.destroy(slot.data?.binding.buffer);
    }
    this.#slots.length = 0;
    this.#resources.length = 0;
    this.color = this.depth = this.normal = this.velocity = undefined!;
    this.#attachment.view = undefined!;
    if (!this.#open) return;
    this.#open = false;
    this.memory.destroy(this.frameBuffer.buffer);
    this.memory.destroy(this.#blank);
    this.memory.destroy(this.#still);
  }
  dispose(): void {
    this.rest();
    this.#stores.clear();
    this.#passPipelines.clear();
  }
}

const fits = (surface: Surface, width: number, height: number, format: GPUTextureFormat, storage: boolean): boolean =>
  surface.width === width && surface.height === height && surface.format === format && surface.storage === storage;
