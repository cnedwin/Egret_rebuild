// SPDX-License-Identifier: Apache-2.0
// Work of the engine's own that runs between the WebGPU renderer's passes, such as culling on the GPU before the
// shadows or an effect that has to lie under see-through surfaces. A feature lives in a file of its own and has one
// line in RENDER_FEATURES_3D. While none is active, no pass is split and nothing here runs. Not exported.
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import type { Scene3D } from '../../rendering/world3d/Object3D.js';
import type { RenderList3D } from '../../rendering/world3d/RenderList3D.js';
import type { FeatureReport3D } from './featureReport3D.js';
import type { WebGPUFrameRecorder3D } from './webGPUFrameMetrics3D.js';

/**
 * When a feature runs in a view: `before` the shadow maps, with the render list made; at `depth`, after the shadow
 * maps and before the scene's color; after the `opaque` surfaces and the sky; after the `transparent` surfaces.
 */
export type RenderFeatureStage3D = 'before' | 'depth' | 'opaque' | 'transparent';
/** `main` is what the application asked for on the canvas, whether or not it is post-processed. */
export type RenderFeatureView3D = 'main' | 'offscreen' | 'reflection' | 'mask';

/** One feature of one renderer. A constructor makes no GPU object: the first `record` does. */
export interface RenderFeature3D {
  /** Its name, also in `renderer.info.features`. */
  readonly key: string;
  readonly stage: RenderFeatureStage3D;
  /** Smaller runs first within the stage. */
  readonly order: number;
  /** Asked once for every view, mirrors, masks and offscreen targets too. An `opaque` feature that answers yes splits the pass. */
  active(scene: Scene3D, camera: Camera3D, view: RenderFeatureView3D): boolean;
  /** Encode it. Keep nothing of `context` past the call. */
  record(context: RenderFeatureContext3D): void;
  /** The device is gone: drop every GPU object without destroying it. */
  forgetDevice(): void;
  dispose(): void;
}

/** What a feature is given: one object for the whole renderer, changed between views and stages. */
export interface RenderFeatureContext3D {
  readonly device: GPUDevice;
  readonly encoder: GPUCommandEncoder;
  readonly scene: Scene3D;
  readonly camera: Camera3D;
  /** What this view draws, culled and sorted. */
  readonly list: RenderList3D;
  readonly view: RenderFeatureView3D;
  /** Size of what the scene is drawn into. */
  readonly width: number;
  readonly height: number;
  /** For pipelines that draw in `beginScenePass`. */
  readonly colorFormat: GPUTextureFormat;
  readonly depthFormat: GPUTextureFormat;
  readonly samples: number;
  /**
   * The scene so far, single-sampled and readable. From the `opaque` stage on, and only where the scene goes into a
   * texture that can be read, as it does while post-processing is on; undefined on the bare canvas.
   */
  readonly color: GPUTextureView | undefined;
  readonly depth: GPUTextureView | undefined;
  /**
   * Draw over the scene itself, from the `opaque` stage on, in the part of the output the view has. With `readDepth`
   * the pass tests against the depth without writing it and may read `depth` in its shaders, unless samples is over 1.
   */
  beginScenePass(label: string, readDepth: boolean): GPURenderPassEncoder;
  /** A pass over targets of the feature's own. */
  beginPass(label: string, descriptor: GPURenderPassDescriptor, width: number, height: number): GPURenderPassEncoder;
  /** Say how much the pass drew, for `renderer.info` and the frame's timings. */
  endPass(pass: GPURenderPassEncoder, draws?: number, triangles?: number): void;
  beginCompute(label: string): GPUComputePassEncoder;
  endCompute(pass: GPUComputePassEncoder): void;
}

/** One line for each feature; a renderer makes its own of each. */
export const RENDER_FEATURES_3D: (() => RenderFeature3D)[] = [];

const STAGES: readonly RenderFeatureStage3D[] = ['before', 'depth', 'opaque', 'transparent'];

/** Runs a renderer's features and is the context they are given. */
export class RenderFeatureRunner3D implements RenderFeatureContext3D {
  readonly #all = RENDER_FEATURES_3D.map(make => make()).sort((a, b) => a.order - b.order);
  readonly #running: Record<RenderFeatureStage3D, RenderFeature3D[]> = {
    before: [],
    depth: [],
    opaque: [],
    transparent: []
  };
  device!: GPUDevice;
  encoder!: GPUCommandEncoder;
  scene!: Scene3D;
  camera!: Camera3D;
  list!: RenderList3D;
  view: RenderFeatureView3D = 'main';
  width = 1;
  height = 1;
  colorFormat: GPUTextureFormat = 'rgba16float';
  samples = 1;
  color: GPUTextureView | undefined;
  depth: GPUTextureView | undefined;
  /** What the features of this view drew so far. */
  drawCalls = 0;
  triangles = 0;
  #attachment: GPURenderPassColorAttachment | undefined;
  #depthAttachment: GPUTextureView | undefined;
  #place: ((pass: GPURenderPassEncoder) => void) | undefined;

  constructor(
    private readonly metrics: WebGPUFrameRecorder3D,
    readonly depthFormat: GPUTextureFormat
  ) {}
  /** False in a renderer without features: it asks nothing else of this object. */
  get any(): boolean {
    return this.#all.length > 0;
  }
  /** Ask the features about this view. */
  start(
    device: GPUDevice,
    encoder: GPUCommandEncoder,
    scene: Scene3D,
    camera: Camera3D,
    list: RenderList3D,
    view: RenderFeatureView3D,
    width: number,
    height: number,
    colorFormat: GPUTextureFormat,
    samples: number,
    report: FeatureReport3D
  ): void {
    this.device = device;
    this.encoder = encoder;
    this.scene = scene;
    this.camera = camera;
    this.list = list;
    this.view = view;
    this.width = width;
    this.height = height;
    this.colorFormat = colorFormat;
    this.samples = samples;
    this.drawCalls = this.triangles = 0;
    this.detach();
    for (const stage of STAGES) this.#running[stage].length = 0;
    if (view === 'main') report.begin();
    for (const feature of this.#all)
      if (feature.active(scene, camera, view)) {
        this.#running[feature.stage].push(feature);
        if (view === 'main') report.set(feature.key, 'active');
      }
    if (view === 'main') report.end();
  }
  wants(stage: RenderFeatureStage3D): boolean {
    return this.#running[stage].length > 0;
  }
  /** Say what the scene is drawn into, and what of it can be read. `place` sets the view's rectangle on a pass. */
  attach(
    attachment: GPURenderPassColorAttachment,
    depthAttachment: GPUTextureView,
    color: GPUTextureView | undefined,
    depth: GPUTextureView | undefined,
    place: (pass: GPURenderPassEncoder) => void
  ): void {
    this.#attachment = attachment;
    this.#depthAttachment = depthAttachment;
    this.color = color;
    this.depth = depth;
    this.#place = place;
  }
  private detach(): void {
    this.#attachment = undefined;
    this.#depthAttachment = undefined;
    this.#place = undefined;
    this.color = this.depth = undefined;
  }
  run(stage: RenderFeatureStage3D): void {
    for (const feature of this.#running[stage]) feature.record(this);
  }
  beginScenePass(label: string, readDepth: boolean): GPURenderPassEncoder {
    const pass = this.beginPass(
      label,
      {
        colorAttachments: [{ ...this.#attachment!, loadOp: 'load' }],
        depthStencilAttachment: readDepth
          ? { view: this.#depthAttachment!, depthReadOnly: true }
          : { view: this.#depthAttachment!, depthLoadOp: 'load', depthStoreOp: 'store' }
      },
      this.width,
      this.height
    );
    this.#place!(pass);
    return pass;
  }
  beginPass(label: string, descriptor: GPURenderPassDescriptor, width: number, height: number): GPURenderPassEncoder {
    return this.metrics.begin(this.encoder, descriptor, 'feature', width, height, 'feature', undefined, label);
  }
  endPass(pass: GPURenderPassEncoder, draws = 1, triangles = 0): void {
    this.metrics.record(triangles, draws);
    this.drawCalls += draws;
    this.triangles += triangles;
    this.metrics.end(pass);
  }
  beginCompute(label: string): GPUComputePassEncoder {
    return this.metrics.beginCompute(this.encoder, label);
  }
  endCompute(pass: GPUComputePassEncoder): void {
    this.metrics.endCompute(pass);
  }
  forgetDevice(): void {
    for (const feature of this.#all) feature.forgetDevice();
  }
  dispose(): void {
    for (const feature of this.#all) feature.dispose();
  }
}
