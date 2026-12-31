// SPDX-License-Identifier: Apache-2.0
// WebGPU side of the world3d post-processing chain; mirrors postWebGL23D.
import type { Scene3D } from '../../rendering/world3d/Object3D.js';
import { World3DError } from '../../rendering/world3d/core3D.js';
import { Material3D } from '../../rendering/world3d/Material3D.js';
import { RenderTarget3D } from '../../rendering/world3d/Texture3D.js';
import type { WebGPUFrameRecorder3D, WebGPUStage3D } from './webGPUFrameMetrics3D.js';
import type { WebGPUMemoryTracker3D } from './webgpuMemory3D.js';
import type { ToneMapping3D } from './frame3D.js';
import {
  POST_COPY_WGSL_3D,
  POST_DEPTH_COPY_WGSL_3D,
  POST_DOF_WGSL_3D,
  POST_FXAA_WGSL_3D,
  POST_PARAMS_FLOATS_3D,
  POST_SSAO_WGSL_3D,
  POST_UPSCALE_WGSL_3D,
  POST_UP_WGSL_3D,
  bloomLevelCount3D,
  postCompositeWgsl3D,
  postDownWgsl3D,
  postSettleWgsl3D,
  writeCompositeParams3D,
  writePostParams3D
} from './post3D.js';
import type { CustomPost3D, PostProcessSettings3D, PostView3D } from './post3D.js';
import type { PostPart3D, PostViewState3D } from './postFrame3D.js';
import type { PostCompositePart3D, PostEffect3D, PostEnvironment3D, PostResource3D } from './postEffects3D.js';
import { POST_PICTURE_FORMAT_3D, PostGraphWebGPU3D, newGroups } from './postGraphWebGPU3D.js';
import type { Groups, PostTextureSource3D } from './postGraphWebGPU3D.js';
import { isPostPass3D } from './postPlan3D.js';
import type { PostPlan3D, PostStep3D } from './postPlan3D.js';

// Numeric WebGPU flags, so this module does not depend on the browser globals at load time.
const UNIFORM = 0x40,
  COPY_DST = 0x08,
  TEXTURE_COPY_DST = 0x02,
  RENDER_ATTACHMENT = 0x10,
  TEXTURE_BINDING = 0x04,
  FRAGMENT = 0x2;
const HDR: GPUTextureFormat = 'rgba16float',
  LDR: GPUTextureFormat = 'rgba8unorm';
interface Surface {
  texture: GPUTexture;
  view: GPUTextureView;
  width: number;
  height: number;
}
/** A bind group and the views it was made for. */
interface Bound {
  readonly group: GPUBindGroup;
  readonly source: GPUTextureView;
  readonly bloom: GPUTextureView;
  readonly depth: GPUTextureView;
  readonly ao: GPUTextureView;
  readonly mask: GPUTextureView;
}
interface Slot {
  readonly buffer: GPUBuffer;
  /** The last one used, and the one before it: the picture a temporal effect gives takes turns between two. */
  bound: Bound | undefined;
  other: Bound | undefined;
  /** Those with the bindings of parts. */
  parts: Groups | undefined;
}
const SHADERS = {
  up: POST_UP_WGSL_3D,
  fxaa: POST_FXAA_WGSL_3D,
  ssao: POST_SSAO_WGSL_3D,
  dof: POST_DOF_WGSL_3D,
  upscale: POST_UPSCALE_WGSL_3D,
  copy: POST_COPY_WGSL_3D
} as const;
/** The programs that take more: the application's custom hook, or the parts that effects put into them. */
const HOOKED = {
  composite: (custom?: string, parts?: PostParts3D) => postCompositeWgsl3D(custom, parts?.exposure, parts?.grade),
  settle: (custom?: string) => postSettleWgsl3D(custom),
  down: (_?: string, parts?: PostParts3D) => postDownWgsl3D(parts?.exposure)
} as const;
const NONE: readonly number[] = [0, 0, 0, 0],
  DECODE: readonly number[] = [0, 0, 1, 0];
const isHooked = (name: string): name is keyof typeof HOOKED => name in HOOKED;

/** What effects put into a program of the chain, and the bindings that takes. */
interface PostParts3D {
  readonly key: string;
  readonly exposure: string | undefined;
  readonly grade: string | undefined;
  readonly layout: GPUBindGroupLayout;
  readonly pipelineLayout: GPUPipelineLayout;
}
/** Bindings every program of the chain has; those of parts follow. */
const CHAIN_BINDINGS = 7;

/** Frames of plain plans after which what extended ones left goes back. */
const KEPT_FRAMES = 60;

const chainEntries = (): GPUBindGroupLayoutEntry[] => [
  { binding: 0, visibility: FRAGMENT, buffer: {} },
  { binding: 1, visibility: FRAGMENT, texture: {} },
  { binding: 2, visibility: FRAGMENT, sampler: {} },
  { binding: 3, visibility: FRAGMENT, texture: {} },
  { binding: 4, visibility: FRAGMENT, texture: { sampleType: 'depth' } },
  { binding: 5, visibility: FRAGMENT, texture: {} },
  { binding: 6, visibility: FRAGMENT, texture: {} }
];

/** What run() takes beside the settings when the plan is extended. */
export interface PostExtras3D {
  readonly plan: PostPlan3D;
  view: PostViewState3D;
  /** The frame's numbers, laid out as FRAME_EXT_OFFSETS_3D says. */
  readonly frame: Float32Array;
  readonly environment: PostEnvironment3D;
  scene: Scene3D | undefined;
  /** What the scene pass wrote beside its color, where it did. */
  normal: GPUTextureView | undefined;
  velocity: GPUTextureView | undefined;
  /** Where in the output the view's picture goes, when that is not all of it. */
  part: PostPart3D | undefined;
}

export class PostChainWebGPU3D {
  /** Half-float scene target the renderer draws into before run(). */
  readonly scene = new RenderTarget3D(1, 1, { format: 'rgba16f', depthTexture: true, name: 'world3d.post.scene' });
  /** Target and flat white material for the outline mask. */
  readonly mask = new RenderTarget3D(1, 1, { name: 'world3d.post.mask' });
  readonly maskMaterial = (() => {
    const material = new Material3D('unlit', { side: 'double' });
    material.fog = false;
    material.toneMapped = false;
    return material;
  })();
  readonly #device: GPUDevice;
  readonly #memory: WebGPUMemoryTracker3D;
  readonly #layout: GPUBindGroupLayout;
  readonly #pipelineLayout: GPUPipelineLayout;
  readonly #sampler: GPUSampler;
  #black: GPUTexture | undefined;
  #blackView!: GPUTextureView;
  readonly #modules = new Map<string, GPUShaderModule>();
  readonly #pipelines = new Map<string, GPURenderPipeline>();
  readonly #levels: Surface[] = [];
  readonly #slots: Slot[] = [];
  #ldr: Surface | undefined;
  #ao: Surface | undefined;
  #dof: Surface | undefined;
  #slot = 0;
  #graph: PostGraphWebGPU3D | undefined;
  /** Frames since the plan was last extended. */
  #idle = 0;
  /** What this frame's picture goes to, and which part of it is the view's. */
  #output: GPUTextureView | undefined;
  #part: PostPart3D | undefined;
  #depthCopy: { layout: GPUBindGroupLayout; pipeline: GPURenderPipeline } | undefined;
  readonly #depthCopies = new Map<string, Surface & { source: GPUTextureView; group: GPUBindGroup }>();
  readonly #params = new Float32Array(POST_PARAMS_FLOATS_3D);
  readonly #composite = new Float32Array(8);
  #maskView: GPUTextureView | undefined;
  #outline: PostProcessSettings3D | undefined;
  #noDepth: GPUTexture | undefined;
  #noDepthView!: GPUTextureView;
  // State shared by the passes of one run().
  #view: PostView3D = { inverseProjection: new Float32Array(16) };
  #depthView: GPUTextureView | undefined;
  #aoView: GPUTextureView | undefined;
  #custom: CustomPost3D | undefined;
  /** What effects put into the pass being drawn, and what that binds. */
  #parts: PostParts3D | undefined;
  readonly #partResources: PostResource3D[] = [];
  readonly #partsMade = new Map<string, PostParts3D>();
  #width = 1;
  #height = 1;

  constructor(
    device: GPUDevice,
    memory: WebGPUMemoryTracker3D,
    private readonly metrics: WebGPUFrameRecorder3D,
    private readonly textures: PostTextureSource3D
  ) {
    this.#memory = memory;
    this.#device = device;
    this.#layout = device.createBindGroupLayout({ entries: chainEntries() });
    this.#pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [this.#layout] });
    this.#sampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge'
    });
  }
  /** Make the texels that stand in for pictures a frame does not have. Until then a chain only holds programs. */
  open(): void {
    if (this.#black) return;
    const device = this.#device;
    this.#memory.prepare(() => {
      const black = this.#memory.texture(device, 'post', {
        size: [1, 1],
        format: LDR,
        usage: TEXTURE_BINDING | TEXTURE_COPY_DST
      });
      device.queue.writeTexture({ texture: black }, new Uint8Array(4), {}, [1, 1]);
      this.#blackView = black.createView();
      // Stands in when the scene target has no readable depth; it reads as the near plane and is never used for effects.
      this.#noDepth = this.#memory.texture(device, 'post', {
        size: [1, 1],
        format: 'depth24plus',
        usage: TEXTURE_BINDING | RENDER_ATTACHMENT
      });
      this.#noDepthView = this.#noDepth.createView();
      this.#black = black;
    });
  }
  private surface(existing: Surface | undefined, width: number, height: number, format: GPUTextureFormat): Surface {
    if (existing && existing.width === width && existing.height === height) return existing;
    // A failed resize must leave the cached view usable at its original size.
    const next = this.#memory.prepare(() => {
      const texture = this.#memory.texture(this.#device, 'post', {
        size: [width, height],
        format,
        usage: RENDER_ATTACHMENT | TEXTURE_BINDING
      });
      return { texture, view: texture.createView(), width, height };
    });
    this.#memory.park(existing?.texture);
    return next;
  }
  private pipeline(
    name: keyof typeof SHADERS | keyof typeof HOOKED,
    format: GPUTextureFormat,
    additive: boolean
  ): GPURenderPipeline {
    const key = this.programKey(name) + '/' + format + (additive ? '/add' : '');
    let pipeline = this.#pipelines.get(key);
    if (!pipeline)
      this.#pipelines.set(
        key,
        (pipeline = this.#device.createRenderPipeline(this.describe(name, key, format, additive)))
      );
    return pipeline;
  }
  /** A source that holds the application's hook or parts of effects is keyed by them. */
  private programKey(name: keyof typeof SHADERS | keyof typeof HOOKED): string {
    if (!isHooked(name)) return name;
    const custom = name === 'down' ? undefined : this.#custom,
      key = custom ? name + '|' + custom.key : name;
    return this.#parts && name !== 'settle' ? key + '|' + this.#parts.key : key;
  }
  private describe(
    name: keyof typeof SHADERS | keyof typeof HOOKED,
    key: string,
    format: GPUTextureFormat,
    additive: boolean
  ): GPURenderPipelineDescriptor {
    const moduleKey = this.programKey(name),
      parts = isHooked(name) && name !== 'settle' ? this.#parts : undefined;
    let module = this.#modules.get(moduleKey);
    if (!module)
      this.#modules.set(
        moduleKey,
        (module = this.#device.createShaderModule({
          code: isHooked(name) ? HOOKED[name](this.#custom?.wgsl, parts) : SHADERS[name],
          label: 'post/' + moduleKey
        }))
      );
    const blend: GPUBlendState = {
      color: { srcFactor: 'one', dstFactor: 'one' },
      alpha: { srcFactor: 'one', dstFactor: 'one' }
    };
    return {
      label: 'post/' + key,
      layout: parts?.pipelineLayout ?? this.#pipelineLayout,
      vertex: { module, entryPoint: 'vertexMain' },
      fragment: { module, entryPoint: 'fragmentMain', targets: [{ format, ...(additive ? { blend } : {}) }] },
      primitive: { topology: 'triangle-list' }
    };
  }
  // ---- what effects put into the chain's own programs -----------------------------
  /** The programs' parts for these two, the bindings of the exposure first. */
  private partsOf(
    exposure: PostCompositePart3D | undefined,
    grade: PostCompositePart3D | undefined
  ): PostParts3D | undefined {
    if (!exposure && !grade) return undefined;
    const key = (exposure ? 'exposure:' + exposure.key : '') + (grade ? '|grade:' + grade.key : '');
    let parts = this.#partsMade.get(key);
    if (!parts) {
      const device = this.#device,
        bindings = [...(exposure?.bindings ?? []), ...(grade?.bindings ?? [])];
      const layout = device.createBindGroupLayout({
        label: 'post/' + key,
        entries: [
          ...chainEntries(),
          ...bindings.map((entry, i) => ({ ...entry, binding: CHAIN_BINDINGS + i, visibility: FRAGMENT }))
        ]
      });
      parts = {
        key,
        exposure: exposure?.wgsl(CHAIN_BINDINGS),
        grade: grade?.wgsl(CHAIN_BINDINGS + (exposure?.bindings.length ?? 0)),
        layout,
        pipelineLayout: device.createPipelineLayout({ bindGroupLayouts: [layout] })
      };
      this.#partsMade.set(key, parts);
    }
    return parts;
  }
  /** Have the next passes hold these parts, with what their effects gave this frame. */
  private takeParts(exposure: PostEffect3D | undefined, grade: PostEffect3D | undefined): void {
    const resources = this.#partResources,
      given = this.#graph!.parts;
    resources.length = CHAIN_BINDINGS;
    for (const effect of [exposure, grade]) {
      const own = effect && given.get(effect);
      if (!own) continue;
      if (own.length !== effect.composite!.bindings.length)
        throw new World3DError(
          'WORLD3D_INPUT_INVALID',
          'effect "' +
            effect.key +
            '" gives the composite ' +
            own.length +
            ' resources and declares ' +
            effect.composite!.bindings.length
        );
      resources.push(...own);
    }
    this.#parts = this.partsOf(exposure?.composite, grade?.composite);
  }
  /** Compile what a frame of this plan draws with, ahead of it. `settings` are those the plan was made from. */
  async warm(
    plan: PostPlan3D,
    settings: PostProcessSettings3D,
    outputFormat: GPUTextureFormat,
    msaa: boolean,
    probes: boolean
  ): Promise<void> {
    const jobs: Promise<unknown>[] = [],
      make = (name: keyof typeof SHADERS | keyof typeof HOOKED, format = HDR, additive = false): void => {
        const key = this.programKey(name) + '/' + format + (additive ? '/add' : '');
        if (this.#pipelines.has(key)) return;
        jobs.push(
          this.#device
            .createRenderPipelineAsync(this.describe(name, key, format, additive))
            .then(pipeline => void (this.#pipelines.has(key) || this.#pipelines.set(key, pipeline)))
        );
      };
    const custom = settings.custom?.wgsl === undefined ? undefined : settings.custom,
      ssao = settings.ssao && settings.ssaoIntensity > 0,
      // FXAA stands in where the device gives a multisampled scene one sample.
      fxaa = (settings.fxaa || (settings.msaa && !msaa)) && !plan.temporal,
      display = plan.display.length > 0;
    if (ssao) make('ssao', LDR);
    if (settings.dof && settings.dofRadius > 0) make('dof');
    if (plan.extended) {
      const graph = (this.#graph ??= this.makeGraph());
      this.#idle = 0;
      if (ssao && plan.settlesOcclusion) make('settle');
      const hooks = [plan.settlesCustom ? custom : undefined];
      for (const step of [...plan.scene, ...plan.hdr]) if (isPostPass3D(step)) hooks.push(step.custom);
      for (const hook of hooks) {
        this.#custom = hook;
        if (hook) make('settle');
      }
      this.#custom = undefined;
      if (plan.innerWidth < plan.fullWidth) {
        if (!plan.temporal) make('upscale');
        // For what is drawn over the finished picture.
        if (!this.#depthCopy) {
          const layout = this.depthCopyLayout();
          jobs.push(
            this.#device
              .createRenderPipelineAsync(this.describeDepthCopy(layout))
              .then(pipeline => void (this.#depthCopy ??= { layout, pipeline }))
          );
        }
      }
      if (display && !fxaa && !isPostPass3D(plan.display[plan.display.length - 1]!)) make('copy', outputFormat);
      for (const steps of [plan.scene, plan.hdr, plan.composite])
        for (const step of steps)
          if (!isPostPass3D(step) || !step.custom) graph.warm(step, settings, plan, [graph.format], jobs, probes);
      if (plan.temporal) graph.warm(plan.temporal, settings, plan, [graph.format], jobs, probes);
      plan.display.forEach((step, i) =>
        graph.warm(
          step,
          settings,
          plan,
          [i === plan.display.length - 1 && !fxaa ? outputFormat : graph.format],
          jobs,
          probes
        )
      );
    }
    const exposure = plan.partAt('exposure')?.composite,
      grade = plan.partAt('grade')?.composite;
    if (settings.bloom && settings.bloomIntensity > 0) {
      make('down');
      make('up', HDR, true);
      this.#parts = this.partsOf(exposure, undefined);
      if (this.#parts) make('down');
    }
    this.#custom = plan.settlesCustom ? undefined : custom;
    this.#parts = this.partsOf(exposure, grade);
    make('composite', display ? POST_PICTURE_FORMAT_3D : fxaa ? LDR : outputFormat);
    this.#custom = this.#parts = undefined;
    if (fxaa) make('fxaa', outputFormat);
    await Promise.all(jobs);
  }
  private depthCopyLayout(): GPUBindGroupLayout {
    return this.#device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: FRAGMENT, texture: { sampleType: 'depth' } }]
    });
  }
  private describeDepthCopy(layout: GPUBindGroupLayout): GPURenderPipelineDescriptor {
    const module = this.#device.createShaderModule({ code: POST_DEPTH_COPY_WGSL_3D, label: 'post/depth' });
    return {
      label: 'post/depth',
      layout: this.#device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      vertex: { module, entryPoint: 'vertexMain' },
      fragment: { module, entryPoint: 'fragmentMain', targets: [] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'always' }
    };
  }
  private makeGraph(): PostGraphWebGPU3D {
    return new PostGraphWebGPU3D(this.#device, this.#memory, this.metrics, this.textures);
  }
  private pass(
    encoder: GPUCommandEncoder,
    pipeline: GPURenderPipeline,
    source: GPUTextureView,
    bloom: GPUTextureView,
    output: GPUTextureView,
    load: boolean,
    a: readonly number[],
    b: readonly number[],
    stage: WebGPUStage3D | 'post-settle' | 'upscale',
    width = this.#width,
    height = this.#height
  ): void {
    const device = this.#device;
    // Each pass in a frame owns one small uniform buffer, since all writes land before the encoder runs.
    let slot = this.#slots[this.#slot];
    if (!slot)
      slot = this.#slots[this.#slot] = {
        buffer: this.#memory.buffer(device, 'post', { size: this.#params.byteLength, usage: UNIFORM | COPY_DST }),
        bound: undefined,
        other: undefined,
        parts: undefined
      };
    this.#slot++;
    const p = this.#params,
      depth = this.#depthView ?? this.#noDepthView,
      ao = this.#aoView ?? this.#blackView;
    const mask = this.#maskView ?? this.#blackView;
    writePostParams3D(
      p,
      a,
      b,
      this.#view,
      this.#aoView !== undefined,
      this.#width,
      this.#height,
      this.#custom,
      this.#outline
    );
    device.queue.writeBuffer(slot.buffer, 0, p);
    // A surface cannot be sampled by the pass that renders into it.
    const aoInput = ao === output ? this.#blackView : ao;
    const fits = (bound: Bound | undefined): boolean =>
      bound !== undefined &&
      bound.source === source &&
      bound.bloom === bloom &&
      bound.depth === depth &&
      bound.ao === aoInput &&
      bound.mask === mask;
    const parts = this.#parts;
    let group: GPUBindGroup;
    if (parts) {
      const all = this.#partResources;
      all[0] = this.#graph!.binding(slot.buffer);
      all[1] = source;
      all[2] = this.#sampler;
      all[3] = bloom;
      all[4] = depth;
      all[5] = aoInput;
      all[6] = mask;
      group = this.#graph!.bind((slot.parts ??= newGroups()), parts.layout, all);
    } else {
      if (!fits(slot.bound)) {
        const old = slot.other;
        slot.other = slot.bound;
        slot.bound = fits(old)
          ? old
          : {
              group: device.createBindGroup({
                layout: this.#layout,
                entries: [
                  { binding: 0, resource: { buffer: slot.buffer } },
                  { binding: 1, resource: source },
                  { binding: 2, resource: this.#sampler },
                  { binding: 3, resource: bloom },
                  { binding: 4, resource: depth },
                  { binding: 5, resource: aoInput },
                  { binding: 6, resource: mask }
                ]
              }),
              source,
              bloom,
              depth,
              ao: aoInput,
              mask
            };
      }
      group = slot.bound!.group;
    }
    const part = output === this.#output ? this.#part : undefined;
    const pass = this.metrics.begin(
      encoder,
      {
        colorAttachments: [
          {
            view: output,
            loadOp: load || (part && !part.clear) ? 'load' : 'clear',
            storeOp: 'store',
            clearValue: [0, 0, 0, 0]
          }
        ]
      },
      'postprocess',
      width,
      height,
      stage
    );
    if (part) pass.setViewport(part.x, part.y, part.width, part.height, 0, 1);
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.draw(3);
    this.metrics.end(pass, true);
  }
  // ---- the steps of an extended plan --------------------------------------------
  /** Put what the composite would have added to the scene into the picture now, ahead of the steps that read it. */
  private settle(encoder: GPUCommandEncoder, custom: CustomPost3D | undefined): void {
    const graph = this.#graph!,
      next = graph.spare(graph.width, graph.height);
    this.#custom = custom;
    this.pass(
      encoder,
      this.pipeline('settle', HDR, false),
      graph.color,
      this.#blackView,
      next,
      false,
      NONE,
      NONE,
      'post-settle'
    );
    this.#custom = undefined;
    graph.picture(next, graph.width, graph.height);
  }
  private steps(encoder: GPUCommandEncoder, steps: readonly PostStep3D[]): void {
    for (const step of steps)
      if (isPostPass3D(step) && step.custom) this.settle(encoder, step.custom);
      else this.#graph!.step(step);
  }
  /** Blur what is out of focus, `share` as wide as the settings say. What follows reads this picture as the scene. */
  private defocus(
    encoder: GPUCommandEncoder,
    source: GPUTextureView,
    into: GPUTextureView,
    { dofFocus, dofRange, dofRadius }: PostProcessSettings3D,
    share = 1
  ): void {
    const shape = [dofFocus, Math.max(dofRange, 0.001), dofRadius * share, 0];
    this.pass(encoder, this.pipeline('dof', HDR, false), source, this.#blackView, into, false, shape, NONE, 'dof');
  }
  /** The scene stage, the temporal effect and the enlargement: from the scene's size to the output's. */
  private stageScene(
    encoder: GPUCommandEncoder,
    plan: PostPlan3D,
    custom: CustomPost3D | undefined,
    defocused: PostProcessSettings3D | undefined
  ): void {
    const graph = this.#graph!;
    if (this.#aoView && plan.settlesOcclusion) {
      // With nothing to read the scene in between, the custom hook goes along.
      const together = plan.settlesCustom && plan.scene.length === 0 ? custom : undefined;
      this.settle(encoder, together);
      this.#aoView = undefined;
      if (together) custom = undefined;
    }
    this.steps(encoder, plan.scene);
    if (custom && plan.settlesCustom) this.settle(encoder, custom);
    if (plan.temporal) {
      // The depth of each frame is that of other places within its pixels. A blur by it has to be gathered with them,
      // or thin things in front of a blurred distance flicker.
      if (defocused) {
        const next = graph.spare(graph.width, graph.height);
        this.defocus(encoder, graph.color, next, defocused, graph.width / graph.outputWidth);
        graph.picture(next, graph.width, graph.height);
      }
      graph.step(plan.temporal);
    }
    this.#width = graph.outputWidth;
    this.#height = graph.outputHeight;
    if (graph.width === this.#width && graph.height === this.#height) return;
    const next = graph.spare(this.#width, this.#height);
    this.pass(
      encoder,
      this.pipeline('upscale', HDR, false),
      graph.color,
      this.#blackView,
      next,
      false,
      NONE,
      NONE,
      'upscale'
    );
    graph.picture(next, this.#width, this.#height);
  }
  /**
   * Run the display stage on the encoded picture. The last pass writes the output itself unless FXAA follows; an
   * effect always draws into a surface of the chain, which is then copied.
   */
  private stageDisplay(
    encoder: GPUCommandEncoder,
    steps: readonly PostStep3D[],
    output: GPUTextureView | undefined,
    outputFormat: GPUTextureFormat,
    outputEncodes: boolean
  ): void {
    const graph = this.#graph!,
      last = steps.length - 1;
    for (let i = 0; i < last; i++) graph.step(steps[i]!);
    const step = steps[last]!;
    if (output && isPostPass3D(step)) {
      graph.pass(step, output, outputFormat, outputEncodes);
      return;
    }
    graph.step(step);
    if (output)
      this.pass(
        encoder,
        this.pipeline('copy', outputFormat, false),
        graph.color,
        this.#blackView,
        output,
        false,
        outputEncodes ? DECODE : NONE,
        NONE,
        'composite'
      );
  }
  /**
   * `depth` at another size, as an attachment that can be read too: what is drawn over the finished picture is tested
   * against it. It fills `part` of the copy. Copies are kept by `name`.
   */
  resizeDepth(
    name: string,
    encoder: GPUCommandEncoder,
    depth: GPUTextureView,
    width: number,
    height: number,
    part?: PostPart3D
  ): GPUTextureView {
    const device = this.#device;
    if (!this.#depthCopy) {
      const layout = this.depthCopyLayout();
      this.#depthCopy = { layout, pipeline: device.createRenderPipeline(this.describeDepthCopy(layout)) };
    }
    const { layout, pipeline } = this.#depthCopy;
    const old = this.#depthCopies.get(name),
      surface = this.surface(old, width, height, 'depth24plus');
    let copy = old;
    if (!copy || copy !== surface || copy.source !== depth) {
      const { texture, view } = surface;
      const group = device.createBindGroup({ layout, entries: [{ binding: 0, resource: depth }] });
      this.#depthCopies.set(name, (copy = { texture, view, width, height, source: depth, group }));
    }
    const pass = this.metrics.begin(
      encoder,
      {
        colorAttachments: [],
        depthStencilAttachment: {
          view: copy.view,
          depthLoadOp: 'clear',
          depthClearValue: 1,
          depthStoreOp: 'store'
        }
      },
      'postprocess',
      width,
      height,
      'depth-upscale'
    );
    if (part) pass.setViewport(part.x, part.y, part.width, part.height, 0, 1);
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, copy.group);
    pass.draw(3);
    this.metrics.end(pass, true);
    return copy.view;
  }
  /** What the graph keeps for a view that is no longer drawn. */
  forgetView(view: PostViewState3D): void {
    this.#graph?.forgetView(view);
  }
  /**
   * Process `sceneView` into `output`. `outputEncodes` is true when the
   * output format converts linear values to sRGB on write.
   */
  run(
    encoder: GPUCommandEncoder,
    sceneView: GPUTextureView,
    depthView: GPUTextureView | undefined,
    maskView: GPUTextureView | undefined,
    view: PostView3D,
    width: number,
    height: number,
    output: GPUTextureView,
    outputFormat: GPUTextureFormat,
    outputEncodes: boolean,
    settings: PostProcessSettings3D,
    toneMapping: ToneMapping3D,
    extras?: PostExtras3D
  ): number {
    const plan = extras?.plan,
      // Everything of the scene stage works at the size the scene was drawn.
      innerWidth = plan?.innerWidth ?? width,
      innerHeight = plan?.innerHeight ?? height;
    this.#slot = 0;
    this.#view = view;
    this.#depthView = depthView;
    this.#aoView = undefined;
    this.#custom = undefined;
    this.#width = innerWidth;
    this.#height = innerHeight;
    this.#maskView = maskView;
    this.#outline = maskView ? settings : undefined;
    this.#output = output;
    this.#part = extras?.part;
    const black = this.#blackView;
    if (settings.ssao && depthView && settings.ssaoIntensity > 0) {
      const ao = (this.#ao = this.surface(this.#ao, innerWidth, innerHeight, LDR));
      this.pass(
        encoder,
        this.pipeline('ssao', LDR, false),
        sceneView,
        black,
        ao.view,
        false,
        [Math.max(settings.ssaoRadius, 0.001), settings.ssaoIntensity, settings.ssaoBias, 0],
        [0, 0, 0, 0],
        'ssao'
      );
      this.#aoView = ao.view;
    }
    // The hook needs depth; without a depth texture it is left out rather than reading garbage.
    let custom = depthView && settings.custom?.wgsl !== undefined ? settings.custom : undefined;
    const defocused = settings.dof && depthView && settings.dofRadius > 0 ? settings : undefined;
    let graph: PostGraphWebGPU3D | undefined;
    if (!extras) {
      if (this.#graph && ++this.#idle === KEPT_FRAMES) this.releaseGraph();
    } else {
      this.#idle = 0;
      graph = this.#graph ??= this.makeGraph();
      graph.draws = 0;
      graph.begin(
        encoder,
        extras.plan,
        extras.view,
        extras.frame,
        extras.environment,
        view,
        settings,
        extras.scene!,
        sceneView,
        depthView ?? this.#noDepthView,
        extras.normal,
        extras.velocity,
        width,
        height,
        output,
        extras.part
      );
      this.stageScene(encoder, extras.plan, custom, defocused);
      if (extras.plan.settlesCustom) custom = undefined;
      sceneView = graph.color;
    }
    if (defocused && !plan?.temporal) {
      const dof = (this.#dof = this.surface(this.#dof, width, height, HDR));
      this.defocus(encoder, sceneView, dof.view, defocused);
      sceneView = dof.view;
    }
    if (graph && plan!.hdr.length > 0) {
      graph.picture(sceneView, width, height);
      this.steps(encoder, plan!.hdr);
      sceneView = graph.color;
    }
    let exposure: PostEffect3D | undefined, grade: PostEffect3D | undefined;
    if (graph && plan!.composite.length > 0) {
      graph.picture(sceneView, width, height);
      for (const effect of plan!.composite) graph.step(effect);
      exposure = plan!.partAt('exposure');
      grade = plan!.partAt('grade');
      // An effect that gave nothing this frame is left out.
      if (exposure && !graph.parts.has(exposure)) exposure = undefined;
      if (grade && !graph.parts.has(grade)) grade = undefined;
    }
    const levels = bloomLevelCount3D(settings, width, height);
    if (levels > 0) {
      // The first level picks what is bright, by the light it will be shown with.
      if (exposure) this.takeParts(exposure, undefined);
      let down = this.pipeline('down', HDR, false);
      const up = this.pipeline('up', HDR, true);
      let w = width,
        h = height,
        source = sceneView;
      for (let i = 0; i < levels; i++) {
        const sourceWidth = w,
          sourceHeight = h;
        w = Math.max(w >> 1, 1);
        h = Math.max(h >> 1, 1);
        const level = (this.#levels[i] = this.surface(this.#levels[i], w, h, HDR));
        this.pass(
          encoder,
          down,
          source,
          black,
          level.view,
          false,
          [1 / sourceWidth, 1 / sourceHeight, settings.bloomThreshold, Math.min(Math.max(settings.bloomKnee, 0), 1)],
          [i === 0 ? 1 : 0, 0, 0, 0],
          'bloom-down',
          w,
          h
        );
        if (this.#parts) {
          this.#parts = undefined;
          down = this.pipeline('down', HDR, false);
        }
        source = level.view;
      }
      for (let i = levels - 1; i > 0; i--) {
        const from = this.#levels[i]!,
          to = this.#levels[i - 1]!;
        this.pass(
          encoder,
          up,
          from.view,
          black,
          to.view,
          true,
          [1 / from.width, 1 / from.height, 0, 0],
          [0, 0, 0, 0],
          'bloom-up',
          to.width,
          to.height
        );
      }
    }
    this.#custom = custom;
    if (exposure || grade) this.takeParts(exposure, grade);
    const bloom = levels > 0 ? this.#levels[0]!.view : black,
      p = this.#composite;
    if (graph && plan!.display.length > 0) {
      // A temporal effect has smoothed the edges already.
      const fxaa = settings.fxaa && !plan!.temporal,
        encoded = graph.spare(width, height);
      writeCompositeParams3D(p, settings, levels, toneMapping, true);
      this.pass(
        encoder,
        this.pipeline('composite', POST_PICTURE_FORMAT_3D, false),
        sceneView,
        bloom,
        encoded,
        false,
        [...p.subarray(0, 4)],
        [...p.subarray(4, 8)],
        'composite'
      );
      this.#custom = this.#parts = undefined;
      graph.picture(encoded, width, height);
      this.stageDisplay(encoder, plan!.display, fxaa ? undefined : output, outputFormat, outputEncodes);
      if (fxaa)
        this.pass(
          encoder,
          this.pipeline('fxaa', outputFormat, false),
          graph.color,
          black,
          output,
          false,
          [1 / width, 1 / height, outputEncodes ? 1 : 0, 0],
          NONE,
          'fxaa'
        );
    } else if (settings.fxaa && !plan?.temporal) {
      const ldr = (this.#ldr = this.surface(this.#ldr, width, height, LDR));
      writeCompositeParams3D(p, settings, levels, toneMapping, true);
      this.pass(
        encoder,
        this.pipeline('composite', LDR, false),
        sceneView,
        bloom,
        ldr.view,
        false,
        [...p.subarray(0, 4)],
        [...p.subarray(4, 8)],
        'composite'
      );
      this.#parts = undefined;
      this.pass(
        encoder,
        this.pipeline('fxaa', outputFormat, false),
        ldr.view,
        black,
        output,
        false,
        [1 / width, 1 / height, outputEncodes ? 1 : 0, 0],
        [0, 0, 0, 0],
        'fxaa'
      );
    } else {
      writeCompositeParams3D(p, settings, levels, toneMapping, !outputEncodes);
      this.pass(
        encoder,
        this.pipeline('composite', outputFormat, false),
        sceneView,
        bloom,
        output,
        false,
        [...p.subarray(0, 4)],
        [...p.subarray(4, 8)],
        'composite'
      );
    }
    this.#parts = this.#output = this.#part = undefined;
    this.#partResources.length = 0;
    graph?.finish();
    return this.#slot + (graph?.draws ?? 0);
  }
  /** The pictures, histories and depth copies of extended plans. */
  private releaseGraph(): void {
    this.#graph?.rest();
    for (const slot of this.#slots) slot.parts = undefined;
    for (const copy of this.#depthCopies.values()) this.#memory.destroy(copy.texture);
    this.#depthCopies.clear();
  }
  dispose(): void {
    this.releaseGraph();
    this.#graph?.dispose();
    this.#graph = undefined;
    for (const surface of this.#levels) this.#memory.destroy(surface.texture);
    this.#memory.destroy(this.#ldr?.texture);
    this.#memory.destroy(this.#ao?.texture);
    this.#memory.destroy(this.#dof?.texture);
    this.#memory.destroy(this.#noDepth);
    for (const slot of this.#slots) this.#memory.destroy(slot.buffer);
    this.#memory.destroy(this.#black);
    this.#levels.length = 0;
    this.#slots.length = 0;
    this.#ldr = undefined;
    this.#ao = undefined;
    this.#dof = undefined;
    this.#pipelines.clear();
    this.#modules.clear();
    this.scene.dispose();
    this.mask.dispose();
    this.maskMaterial.dispose();
  }
}
