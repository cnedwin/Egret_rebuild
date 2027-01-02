// SPDX-License-Identifier: Apache-2.0
// WebGPU backend for the world3d scene graph. It consumes the same render
// list, frame block and shadow plan as the WebGL2 backend and mirrors its
// passes: shadow atlas, sorted opaque draws, skybox, back-to-front blending.
// Scene matrices keep OpenGL clip conventions; the shaders remap depth.
import type { TexturePreparationOptions3D } from './texturePreparation3D.js';
import { textureRows3D, type TextureImage3D, type TextureStage3D } from './textureSlices3D.js';
import { yieldPreparationFrame3D } from './host3D.js';
import {
  inPreparationView3D,
  preparationDraws3D,
  writesSceneDepth3D,
  type PassKind,
  type PreparedDraw3D
} from './pipelinePreparation3D.js';
import { deviceSource3D, requireSameFaces3D, samplesFormat3D } from './deviceSource3D.js';
import { streamBackendWebGPU3D } from './streamUpload3D.js';
import { TextureStreamingSettings3D, streamTextures3D } from './textureStreaming3D.js';
import { TextureResidency3D, type TextureAllocation3D, type TextureReplacement3D } from './textureResidency3D.js';
import { WebGPUMemoryTracker3D } from './webgpuMemory3D.js';
import type { WebGPUMemory3D } from './webgpuMemory3D.js';
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import { World3DError } from '../../rendering/world3d/core3D.js';
import {
  detailMaterial3D,
  detailMip3D,
  detailTexture3D,
  detailTier3D,
  setDetailTier3D
} from '../../rendering/world3d/detail3D.js';
import type { Attribute3D, Geometry3D } from '../../rendering/world3d/Geometry3D.js';
import { liveBinding3D, LiveRayTexture3D } from '../../rendering/world3d/LiveRays3D.js';
import type { Light3D } from '../../rendering/world3d/Light3D.js';
import {
  customTextureCount3D,
  customTextures3D,
  isCustomArray3D,
  type CustomShader3D,
  type Material3D
} from '../../rendering/world3d/Material3D.js';
import type { Lod3D } from '../../rendering/world3d/helpers3D.js';
import { linearToSrgb, mat4Invert } from '../../rendering/world3d/math3D.js';
import { instanceEdits3D, instanceStreamRevisions3D } from '../../rendering/world3d/Mesh3D.js';
import { MassRows3D } from './massRows3D.js';
import { NO_TURN3D, tangentsTurn3D } from '../../rendering/world3d/tangentSide3D.js';
import type { TangentTurn3D } from '../../rendering/world3d/tangentSide3D.js';
import {
  KEEPS_WINDING_3D,
  MIXED_WINDING_3D,
  TURNS_WINDING_3D,
  drawnFace3D,
  placeOf3D,
  placedNormal3D,
  showsOneSide3D,
  windingOf3D,
  windingSign3D
} from '../../rendering/world3d/winding3D.js';
import { wireIndices3D, wireRevision3D } from '../../rendering/world3d/wireIndices3D.js';
import type { InstancedMesh3D, Mesh3D, Skeleton3D } from '../../rendering/world3d/Mesh3D.js';
import { manyMorphsAsked3D } from '../../rendering/world3d/morphInfluences3D.js';
import {
  type AnimationTexture3D,
  SkinnedInstancedMesh3D,
  drawnInstances3D
} from '../../rendering/world3d/AnimationTexture3D.js';
import { GpuParticles3D } from '../../rendering/world3d/GpuParticles3D.js';
import { MASS_RANGE_STRIDE_3D } from '../../rendering/world3d/massCull3D.js';
import type { MassView3D } from '../../rendering/world3d/massCull3D.js';
import type { MassInstances3D } from '../../rendering/world3d/MassInstances3D.js';
import { eachMassDraw3D, isMass3D, massSource3D, mostMassDraws3D } from '../../rendering/world3d/massSource3D.js';
import { MASS_ROWS_3D } from '../../rendering/world3d/massShader3D.js';
import type { Scene3D } from '../../rendering/world3d/Object3D.js';
import { invalidateReflection3D, type PlanarReflectionPass3D } from '../../rendering/world3d/Water3D.js';
import { AutoBatchMesh3D, RenderList3D, requireDrawRange3D } from '../../rendering/world3d/RenderList3D.js';
import type { RenderItem3D } from '../../rendering/world3d/RenderList3D.js';
import { StreamedTexture3D } from '../../rendering/world3d/StreamedTexture3D.js';
import {
  CubeTexture3D,
  RenderTarget3D,
  TEXTURE3D_LIMITS,
  Texture3D,
  compressedChainLayout3D,
  halfFloatLevels3D,
  isBlockPixels3D,
  isHalfFloatPixels3D,
  isTexturePixels3D,
  linearOnlyFormat3D
} from '../../rendering/world3d/Texture3D.js';
import type {
  BlockFormat3D,
  BlockPixels3D,
  CompressedFormat3D,
  HalfFloatPixels3D,
  TextureColorSpace3D
} from '../../rendering/world3d/Texture3D.js';
import type { TextureBase3D, TextureSource3D } from '../../rendering/world3d/Texture3D.js';
import { TextureArray3D } from '../../rendering/world3d/TextureArray3D.js';
import {
  FRAME_BLOCK_FLOATS_3D,
  FRAME_OFFSETS_3D,
  TILED_LIGHTS_3D,
  drawsAfterPost3D,
  hookDiscards3D,
  writeTiledLights3D,
  outputToneMapping3D,
  planShadows3D,
  viewToneMapping3D,
  writeFrameBlock3D
} from './frame3D.js';
import {
  chainSettings3D,
  createPostProcessSettings3D,
  outlineActive3D,
  POST_DEPTH_COPY_WGSL_3D,
  postViewFromCamera3D
} from './post3D.js';
import type { PostProcessSettings3D } from './post3D.js';
import { WebGPUFrameRecorder3D, type WebGPUFrameMetrics3D } from './webGPUFrameMetrics3D.js';
import { PostChainWebGPU3D } from './postWebGPU3D.js';
import type { PostExtras3D } from './postWebGPU3D.js';
import { PostParts3D, PostViews3D } from './postFrame3D.js';
import type { PostPart3D, PostViewState3D } from './postFrame3D.js';
import { postEnvironment3D } from './postEffects3D.js';
import type { MutablePostFrame3D, PostEnvironment3D } from './postEffects3D.js';
import { PostPlan3D, sceneOutputsOf3D } from './postPlan3D.js';
import { RenderFeatureRunner3D } from './renderFeatures3D.js';
import { coversAlike3D, extensionsCutAlike3D, LATE_3D, PATCH_3D, SceneDepthPlan3D } from './sceneDepthPlan3D.js';
import type { Renderer3D, Renderer3DInfo, ToneMapping3D } from './frame3D.js';
import {
  DEPTH_RESOLVE_WGSL_3D,
  MATERIAL_BLOCK_BYTES_3D,
  MIPMAP_WGSL_3D,
  OBJECT_BLOCK_BYTES_3D,
  SKYBOX_WGSL_3D,
  buildMaterialWgsl3D,
  shaderFeatureKey3D
} from './wgsl3D.js';
import type { ShaderFeatures3D } from './wgsl3D.js';
import {
  DEPTH_FRAME_LAYOUT_ENTRIES_3D,
  DRAW_LAYOUT_ENTRIES_3D,
  ExtensionBindings3D,
  FRAME_LAYOUT_ENTRIES_3D,
  MATERIAL_LAYOUT_ENTRIES_3D
} from './extensionBindings3D.js';
import type { FrameBinding3D, MaterialBindings3D } from './extensionBindings3D.js';
import { FeatureReport3D } from './featureReport3D.js';
import { manyMorphs3D } from './manyMorphs3D.js';
import { WideObjects3D, wideCasterSlots3D, wideSlots3D } from './wideObjects3D.js';
import { FrameExtWriter3D, ViewHistory3D } from './frameExt3D.js';
import {
  SCENE_EXTENSIONS_3D,
  type DrawOwnView3D,
  type SceneExtension3D,
  type SceneView3D
} from './sceneExtension3D.js';
import {
  SCENE_OUTPUTS_3D,
  SCENE_OUTPUT_TARGETS_3D,
  SCREEN_VELOCITY_EXTENSION_3D,
  VELOCITY_EXTENSION_3D,
  ViewMemory3D,
  drawOutputs3D,
  jitterProjection3D
} from './sceneOutputs3D.js';
import {
  EXTENSION_BINDINGS_3D,
  composeExtensions3D,
  hasSlot3D,
  needs3D,
  reachesDepth3D
} from './shaderExtensions3D.js';
import type { ExtensionTexture3D, ExtensionTextureKind3D, ShaderExtension3D } from './shaderExtensions3D.js';
import {
  convertVertexAttribute3D,
  instanceLayout3D,
  packInstanceStream3D,
  packMorphStorage3D,
  packStreamSlot3D,
  skinLayout3D,
  surfaceHints3D,
  surfaceLayouts3D,
  vertexInputs3D,
  writeObjectMorph3D
} from './webgpuPacking3D.js';
import { temporalMipBias3D } from './temporalEffect3D.js';
import { PreviousFrame3D, listsPreviousMorphs3D } from './velocity3D.js';
import type { InstanceLayout3D, StreamLayout3D, VertexStream3D } from './webgpuPacking3D.js';

/** A WebGPU renderer to make: its canvas and device, its tone mapping and exposure, its shadows, and what is called when the device is lost. */
export interface WebGPURenderer3DOptions {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  /** Four-sample multisampling of the canvas pass. Defaults to true. */
  readonly antialias?: boolean;
  /** Keep an alpha channel so the page shows through where nothing is drawn. */
  readonly alpha?: boolean;
  readonly powerPreference?: GPUPowerPreference;
  readonly toneMapping?: ToneMapping3D;
  readonly exposure?: number;
  readonly shadows?: boolean;
  /** Edge of the shared shadow atlas in texels; each shadow light receives a quarter. */
  readonly shadowAtlasSize?: number;
  /** Optional advisory limit in bytes. Exceeding it only changes the memory snapshot. */
  readonly memoryBudgetBytes?: number;
  /** Borrow an existing device instead of requesting one; the caller keeps ownership. */
  readonly device?: GPUDevice;
  /**
   * Called each time the device is lost. Nothing is drawn until `restoreDevice()` gives the renderer another device;
   * `createWorld3DApp` does that by itself.
   */
  readonly onDeviceLost?: (message: string) => void;
}

// Only strips include the index format in the pipeline. Other primitives select it at buffer binding.
function stripIndexFormat(geometry: Geometry3D, gpu: PipelineInputs3D): GPUIndexFormat | undefined {
  return geometry.topology === 'line-strip' ? gpu.index?.format : undefined;
}

interface PipelineInputs3D {
  skin: { layout: StreamLayout3D } | undefined;
  morph: { channels: number } | undefined;
  index: { format: GPUIndexFormat } | undefined;
}

/** The same layout facts as resident geometry, without allocating or uploading a single GPU buffer. */
function preparationInputs(geometry: Geometry3D): PipelineInputs3D {
  const skin = skinLayout3D(geometry),
    targets = geometry.morphTargets;
  return {
    skin: skin && { layout: skin },
    morph: targets.length ? { channels: targets.some(target => target.normal) ? 2 : 1 } : undefined,
    index: geometry.index ? { format: geometry.index.data instanceof Uint32Array ? 'uint32' : 'uint16' } : undefined
  };
}

interface PipelineJob3D {
  done: Promise<World3DError | undefined>;
  finish: (pipeline?: GPURenderPipeline, cause?: unknown) => void;
}

interface BufferGpu {
  buffer: GPUBuffer;
  version: number;
  bytes: number;
}
/**
 * An interleaved vertex stream of a geometry (see webgpuPacking3D.ts). Its records are kept on the CPU once one of its
 * attributes has changed, or when one is marked dynamic, so that a later change packs only that attribute again.
 */
interface StreamGpu {
  /** Every plan using this stream holds one reference. Streams with any dynamic slot stay private. */
  owners: number;
  key: string | undefined;
  gpu: BufferGpu | undefined;
  readonly layout: StreamLayout3D;
  readonly vertexCount: number;
  records: { readonly floats: Float32Array; readonly integers: Uint32Array } | undefined;
  /** The attribute in each slot and its version, as the buffer holds them. */
  readonly attributes: (Attribute3D | undefined)[];
  readonly versions: number[];
}
const POSITION_LAYOUT: StreamLayout3D = {
  slots: [{ name: 'position', location: 0, offset: 0, components: 3, integer: false }],
  words: 3,
  key: 'position'
};
interface GeometryGpu {
  /** The positions, alone: depth and shadow passes read only them, and they are what changes most often. */
  position: StreamGpu | undefined;
  /** Shared geometry can be drawn with and without skinning or instances in the same command buffer. */
  readonly surfaces: Map<number, { streams: StreamGpu[]; serial: number }>;
  hints: number;
  inputVersion: number;
  skin: StreamGpu | undefined;
  index: (BufferGpu & { format: GPUIndexFormat; attribute: Attribute3D }) | undefined;
  wire: { buffer: GPUBuffer; count: number; version: number } | undefined;
  morph: { buffer: GPUBuffer; channels: number; vertexCount: number } | undefined;
  layoutVersion: number;
  /** Render-call serial of the last version check. */
  serial: number;
  readonly unsubscribe: () => void;
}
/**
 * The instance stream of a mesh: one record an instance holding its matrix, then its color and baked animation when
 * it has them. A record of the matrix alone is the matrix array itself, written as it is.
 */
interface InstanceGpu {
  gpu: BufferGpu | undefined;
  layout: InstanceLayout3D;
  /** The interleaved records, while the layout holds more than the matrix. */
  records: Uint32Array | undefined;
  /** The source array and revision of the matrices, colors and animation as the records hold them. */
  readonly sources: (Float32Array | undefined)[];
  readonly revisions: number[];
  /** Instances whose records are current, in the records and in the buffer. */
  packed: number;
  lastFrame: number;
}
interface TextureGpu extends TextureAllocation3D {
  texture: GPUTexture;
  view: GPUTextureView;
  sampler: GPUSampler;
  version: number;
  maxMip: number;
  readonly unsubscribe: () => void;
}
interface TargetGpu {
  color: GPUTexture;
  colorView: GPUTextureView;
  depth: GPUTexture | undefined;
  depthView: GPUTextureView | undefined;
  version: number;
  readonly unsubscribe: () => void;
}
interface MaterialGpu {
  readonly buffer: GPUBuffer;
  /** What the group holds past the default bindings, and the extension's numbers as the GPU has them. */
  bindings: MaterialBindings3D | undefined;
  params: { readonly buffer: GPUBuffer; readonly data: Float32Array } | undefined;
  group: GPUBindGroup | undefined;
  key: string;
  serial: number;
  readonly unsubscribe: () => void;
}
interface SkinGpu {
  group: GPUBindGroup;
  bones: GPUBuffer;
  morph: GPUBuffer;
}
/** One kind of draw of a material and geometry, ready to repeat. */
interface DrawVariant3D {
  pipeline: GPURenderPipeline;
  features: ShaderFeatures3D;
  topology: Geometry3D['topology'];
  strip: GPUIndexFormat | undefined;
  layoutVersion: number;
  /** The buffers the pipeline reads, in slot order. */
  streams: readonly VertexStream3D[];
  /** Key of the pipeline that runs the fragment hook, made in the background; drawn until then without it. */
  upgrade?: string | undefined;
  /** Names of the storage buffers its extensions read of each draw. */
  data: readonly string[];
}
interface MaterialVariants3D {
  version: number;
  slope: number | undefined;
  bias: number | undefined;
  program: ShaderExtension3D | undefined;
  pictures: number;
  variants: Map<number, Map<number, DrawVariant3D>>;
}
/** What the draws of a pass have in common past their kind, and the variants made for it. */
interface PassSelection3D {
  readonly extensions: readonly SceneExtension3D[];
  /** What the pass writes besides the color, as SCENE_OUTPUTS_3D bits. */
  readonly outputs: number;
  /** Whether maps are read a little sharper, for a picture that is gathered from several frames. */
  readonly mipBias: boolean;
  readonly variants: WeakMap<Material3D, MaterialVariants3D>;
}
const NO_NAMES: readonly string[] = [];
const NO_JITTER = new Float32Array(2);
const skyboxKey = (kind: PassKind, outputs: number): string =>
  'skybox/' + kind + (outputs === 0 ? '' : '/outputs' + outputs);
type MutableView3D = { -readonly [K in keyof SceneView3D]: SceneView3D[K] };
interface BonesGpu {
  buffer: GPUBuffer;
  version: number;
  count: number;
  lastFrame: number;
}

// WebGPU flag values, spelled out so this module needs no global constant namespaces.
const SHADER_STAGE = Object.freeze({ VERTEX: 1, FRAGMENT: 2 } as const);
const BUFFER_USAGE = Object.freeze({
  MAP_READ: 1,
  COPY_DST: 8,
  INDEX: 16,
  VERTEX: 32,
  UNIFORM: 64,
  STORAGE: 128
} as const);
const TEXTURE_USAGE = Object.freeze({ COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, RENDER_ATTACHMENT: 16 } as const);
const MAP_MODE_READ = 1;
const TARGET_FORMAT: GPUTextureFormat = 'rgba8unorm-srgb',
  HDR_FORMAT: GPUTextureFormat = 'rgba16float';
const SHADOW_FORMAT: GPUTextureFormat = 'depth32float';
const DEPTH_FORMAT: GPUTextureFormat = 'depth24plus';
// Color formats that every WebGPU device draws and resolves with 4 samples, the one count above 1 it offers.
const MULTISAMPLED_FORMATS: ReadonlySet<GPUTextureFormat> = new Set<GPUTextureFormat>([
  'rgba16float',
  'rgba8unorm',
  'rgba8unorm-srgb',
  'bgra8unorm',
  'bgra8unorm-srgb'
]);
/** Samples a multisampled scene of this color format gets: 4, or 1 for a format WebGPU does not multisample. */
const multisampleCount3D = (format: GPUTextureFormat): number => (MULTISAMPLED_FORMATS.has(format) ? 4 : 1);
const IDENTITY4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const PRUNE_INTERVAL = 600;

function hostSize(source: object): [number, number] {
  const size = source as {
    width?: number;
    height?: number;
    videoWidth?: number;
    videoHeight?: number;
    naturalWidth?: number;
    naturalHeight?: number;
  };
  return [
    Math.max(1, size.videoWidth ?? size.naturalWidth ?? size.width ?? 1),
    Math.max(1, size.videoHeight ?? size.naturalHeight ?? size.height ?? 1)
  ];
}

// The device loss promise can outlive a renderer that borrows the device.
function observeDeviceLoss(device: GPUDevice, listener: ((info: GPUDeviceLostInfo) => void) | undefined): () => void {
  void device.lost.then(info => {
    const callback = listener;
    listener = undefined;
    callback?.(info);
  });
  return () => {
    listener = undefined;
  };
}

/** A device from the browser's adapter, with every block-compression family the adapter offers. */
async function requestDevice3D(powerPreference: GPUPowerPreference | undefined): Promise<GPUDevice> {
  if (typeof navigator === 'undefined' || !navigator.gpu)
    throw new World3DError('WORLD3D_CONTEXT_UNAVAILABLE', 'webgpu');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: powerPreference ?? 'high-performance' });
  if (!adapter) throw new World3DError('WORLD3D_CONTEXT_UNAVAILABLE', 'webgpu adapter');
  // A device cannot gain timestamp queries later. Request them only if offered, and allocate
  // no queries until the caller opts in. Borrowed devices keep their original feature set.
  const requiredFeatures = (
    [
      'texture-compression-bc',
      'texture-compression-etc2',
      'texture-compression-astc',
      'timestamp-query'
    ] as GPUFeatureName[]
  ).filter(feature => adapter.features.has(feature));
  try {
    return await adapter.requestDevice({ requiredFeatures });
  } catch (cause) {
    throw new World3DError('WORLD3D_CONTEXT_UNAVAILABLE', 'webgpu device', cause);
  }
}

/** The bones place a skin, and a billboard is laid out facing the camera, whatever the matrix of the mesh mirrors. */
function turnsWinding(features: ShaderFeatures3D): boolean {
  return !features.skinning && !features.billboard;
}
/** The textures in the order of their bindings. Ground layers borrow the slots of the maps they stand in for. */
function materialSlots3D(material: Material3D): readonly (Texture3D | undefined)[] {
  const splat = material.splat;
  // A missing layer reads the first.
  return splat
    ? [
        splat.layers[0],
        material.normalMap,
        splat.layers[3] ?? splat.layers[0],
        splat.layers[2] ?? splat.layers[0],
        splat.layers[1] ?? splat.layers[0],
        splat.weights,
        material.reflectionMap
      ]
    : [
        material.map,
        material.normalMap,
        material.metallicRoughnessMap,
        material.occlusionMap,
        material.emissiveMap,
        material.lightMap,
        material.reflectionMap
      ];
}
/** Whether the normal map stores its two slopes only, and the shader works out the third direction. */
function twoChannelNormal3D(material: Material3D): boolean {
  const source = material.normalMap?.source;
  return isBlockPixels3D(source) && source.format === 'bc5';
}
/** Which of those slots hold a target drawn before, one bit each. The mirror image has a place on screen instead. */
function targetSlots3D(material: Material3D): number {
  if (!material.splat)
    return (
      (material.map?.source instanceof RenderTarget3D ? 1 : 0) |
      (material.normalMap?.source instanceof RenderTarget3D ? 2 : 0) |
      (material.metallicRoughnessMap?.source instanceof RenderTarget3D ? 4 : 0) |
      (material.occlusionMap?.source instanceof RenderTarget3D ? 8 : 0) |
      (material.emissiveMap?.source instanceof RenderTarget3D ? 16 : 0) |
      (material.lightMap?.source instanceof RenderTarget3D ? 32 : 0)
    );
  let bits = 0;
  materialSlots3D(material).forEach((texture, slot) => {
    if (slot < 6 && texture?.source instanceof RenderTarget3D) bits |= 1 << slot;
  });
  return bits;
}
/** The features that say so, for the maps this draw reads. */
function readsTargets3D(features: ShaderFeatures3D, slots: number): Partial<ShaderFeatures3D> {
  const splat = features.splat === true;
  return {
    ...(slots & 1 && (features.map || splat) ? { mapFromTarget: true } : {}),
    ...(slots & 2 && features.normalMap ? { normalFromTarget: true } : {}),
    ...(slots & 4 && (features.metallicRoughnessMap || splat) ? { metallicRoughnessFromTarget: true } : {}),
    ...(slots & 8 && (features.occlusionMap || splat) ? { occlusionFromTarget: true } : {}),
    ...(slots & 16 && (features.emissiveMap || splat || (features.shading === 'matcap' && !features.depthOnly))
      ? { emissiveFromTarget: true }
      : {}),
    ...(slots & 32 && (features.lightMap || splat) ? { lightFromTarget: true } : {})
  };
}
/** The same depth features without the fragment hook: what is drawn until, or unless, the hook's pipeline is made. */
function withoutDepthHook3D(features: ShaderFeatures3D): ShaderFeatures3D {
  const { customWgsl: _hook, depthHook: _runsHook, customKey, ...rest } = features;
  return customKey !== undefined && (features.customVertexWgsl !== undefined || features.customNormalWgsl !== undefined)
    ? { ...rest, customKey }
    : rest;
}

/** A mesh as an error names it: by its name, or by its id when it has none. */
function meshName3D(mesh: Mesh3D): string {
  return mesh.name ? 'mesh "' + mesh.name + '"' : 'mesh #' + mesh.id;
}

/** Draws 3D scenes with WebGPU: set its size, render a scene from a camera, and read what it drew. */
export class WebGPURenderer3D implements Renderer3D {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  toneMapping: ToneMapping3D;
  exposure: number;
  shadowsEnabled: boolean;
  /** Bloom, color grading and FXAA; set `enabled` to turn the chain on. */
  readonly postProcess: PostProcessSettings3D = createPostProcessSettings3D();
  readonly textureStreaming = new TextureStreamingSettings3D();
  viewport: readonly [number, number, number, number] | undefined;
  autoClear = true;
  #post: PostChainWebGPU3D | undefined;
  #inPost = false;
  /** What the frame being post-processed goes into, when that is not the canvas. */
  #postTarget: RenderTarget3D | undefined;
  /** Multisampled color and depth of a post-processed scene, while `postProcess.msaa` is on. */
  #multisample:
    | { color: GPUTexture; depth: GPUTexture; colorView: GPUTextureView; depthView: GPUTextureView; samples: number }
    | undefined;
  /** True while the chain's scene is being drawn into `#multisample`. */
  #multisampling = false;
  /** While the chain's scene is drawn, the draws that wait for the chain are gathered here instead. */
  #afterPost: RenderItem3D[] | undefined;
  readonly #afterPostItems: RenderItem3D[] = [];
  #afterPostFlags = { fog: false, environment: false };
  // The settings the chain runs with when FXAA stands in for multisampling the device does not give.
  readonly #chainSettings = createPostProcessSettings3D();
  #depthResolve:
    | {
        pipeline: GPURenderPipeline;
        layout: GPUBindGroupLayout;
        source: GPUTextureView | undefined;
        group: GPUBindGroup | undefined;
      }
    | undefined;
  #frameToneMapping: ToneMapping3D = 'none';
  readonly info: Renderer3DInfo = {
    frame: 0,
    drawCalls: 0,
    triangles: 0,
    visited: 0,
    culled: 0,
    lightsDropped: 0,
    lightsTiled: 0,
    shadowMaps: 0,
    programs: 0,
    geometries: 0,
    textures: 0,
    postSamples: 1,
    internalWidth: 0,
    internalHeight: 0,
    features: {}
  };
  readonly #plan = new PostPlan3D('wgsl');
  #postExtras: PostExtras3D | undefined;
  readonly #planReport = new FeatureReport3D(this.info.features!);
  readonly #featureReport = new FeatureReport3D(this.info.features!);
  readonly #views = new PostViews3D(view => {
    this.#post?.forgetView(view);
    this.#plan.forgetView(view);
  });
  readonly #memory: WebGPUMemoryTracker3D;
  readonly #options: WebGPURenderer3DOptions;
  readonly #context: GPUCanvasContext;
  readonly #format: GPUTextureFormat;
  readonly #sampleCount: number;
  readonly #alpha: boolean;
  #device: GPUDevice;
  #ownsDevice: boolean;
  readonly #metrics: WebGPUFrameRecorder3D;
  readonly #features: RenderFeatureRunner3D;
  readonly #list = new RenderList3D();
  readonly #frameData = new Float32Array(FRAME_BLOCK_FLOATS_3D);
  /** The scene's surroundings as its own surfaces are lit by them, for effects. The vectors are parts of the frame. */
  readonly #postEnvironment = postEnvironment3D(this.#frameData);
  readonly #tiledTable = new Float32Array(TILED_LIGHTS_3D.width * TILED_LIGHTS_3D.rows * 4);
  // Device objects made by build(), again for each device after a loss.
  #frameBuffer!: GPUBuffer;
  #tiledBuffer!: GPUBuffer;
  #frameLayout!: GPUBindGroupLayout;
  #depthFrameLayout!: GPUBindGroupLayout;
  #materialLayout!: GPUBindGroupLayout;
  #objectLayout!: GPUBindGroupLayout;
  #skinLayout!: GPUBindGroupLayout;
  #pipelineLayout!: GPUPipelineLayout;
  #depthPipelineLayout!: GPUPipelineLayout;
  #whiteTexture!: GPUTexture;
  #whiteCubeTexture!: GPUTexture;
  #white!: GPUTextureView;
  #whiteCube!: GPUTextureView;
  /** Read in place of a render target while that target is being drawn into; made on first use. */
  #clear: { texture: GPUTexture; view: GPUTextureView } | undefined;
  #unsubscribeDeviceLoss!: () => void;
  #defaultSampler!: GPUSampler;
  #shadowSampler!: GPUSampler;
  #grabSampler!: GPUSampler;
  #dummyBones!: GPUBuffer;
  #dummyMorph!: GPUBuffer;
  #dummySkin!: GPUBindGroup;
  #shadowAtlasSize!: number;
  #maxDisplayEdge!: number;
  #objectBuffer!: GPUBuffer;
  #objectGroup!: GPUBindGroup;
  /** Made for the first mesh that blends many morph targets. */
  #wideObjects: WideObjects3D | undefined;
  // Caches of device objects, emptied when the device is lost.
  readonly #modules = new Map<string, GPUShaderModule>();
  readonly #pipelines = new Map<string, GPURenderPipeline>();
  /** Pipelines being made in the background, by key; only failed optional depth hooks stay refused. */
  readonly #pendingPipelines = new Map<string, PipelineJob3D | 'refused'>();
  readonly #geometries = new Map<Geometry3D, GeometryGpu>();
  readonly #staticStreams = new Map<string, StreamGpu>();
  readonly #attributeIds = new WeakMap<Attribute3D, number>();
  #nextAttributeId = 0;
  readonly #instances = new Map<InstancedMesh3D, InstanceGpu>();
  readonly #textures = new Map<Texture3D | CubeTexture3D | TextureArray3D, TextureGpu>();
  /** Which `setLayer` calls the layers of each array on the GPU include. */
  readonly #layerVersions = new WeakMap<TextureArray3D, { revision: number; layers: number[] }>();
  readonly #residency = new TextureResidency3D(
    this,
    (texture, source) => this.prepareChain(texture, source),
    (texture, source) => this.stageTexture(texture, source, true),
    texture => this.releaseTexture(texture),
    streamBackendWebGPU3D({
      device: () => this.device,
      memory: () => this.#memory,
      format: texture => this.compressedFormat(texture.format, texture.colorSpace === 'srgb'),
      present: texture => this.#textures.get(texture)!.texture,
      replace: (texture, chain) => {
        const entry = this.#textures.get(texture)!;
        entry.texture = chain;
        entry.view = chain.createView();
        this.#residency.revise(entry);
      }
    }),
    this.textureStreaming
  );
  readonly #targets = new Map<RenderTarget3D, TargetGpu>();
  readonly #materials = new Map<Material3D, MaterialGpu>();
  readonly #bones = new Map<Skeleton3D, BonesGpu>();
  readonly #animations = new Map<AnimationTexture3D, GPUBuffer>();
  /** The rows of masses of instances; made for the first one that is drawn. */
  readonly #massRows: MassRows3D;
  #sceneDepth: { texture: GPUTexture; view: GPUTextureView; buffer: GPUBuffer; frame: FrameBinding3D } | undefined;
  /** True while the frame being drawn has a depth image of its solid geometry. */
  #softDepth = false;
  /** Where that image comes from. */
  private readonly sceneDepthPlan = new SceneDepthPlan3D('webgpu');
  readonly #hookCuts = new WeakMap<
    CustomShader3D,
    { readonly wgsl: string | undefined; readonly wgslNormal: string | undefined; readonly cuts: boolean }
  >();
  /** Copies the scene's depth into that image. */
  #depthCopy:
    | {
        readonly layout: GPUBindGroupLayout;
        readonly pipeline: GPURenderPipeline;
        source: GPUTextureView;
        group: GPUBindGroup;
      }
    | undefined;
  /** The frame group with the scene's own depth, for the pass that has it attached read-only. */
  #sharedFrame: { depth: GPUTextureView; of: FrameBinding3D; frame: FrameBinding3D } | undefined;
  #sceneDepthSerial = 0;
  #skins = new WeakMap<Mesh3D, SkinGpu>();
  readonly #samplers = new Map<string, GPUSampler>();
  readonly #mipPipelines = new Map<GPUTextureFormat, GPURenderPipeline>();
  readonly #shadowSlots = new Map<Light3D, number>();
  readonly #depthFrames: { buffer: GPUBuffer; frame: FrameBinding3D }[] = [];
  #smallShadowAtlas = false;
  #shadowTexture: GPUTexture | undefined;
  #shadowView: GPUTextureView | undefined;
  #frame: FrameBinding3D | undefined;
  /** The frame group with the soft surfaces' depth image at the output's size, for draws after the chain. */
  readonly #postParts = new PostParts3D();
  #resizedFrame: { depth: GPUTextureView; of: FrameBinding3D; frame: FrameBinding3D } | undefined;
  /** Copies of the output for see-through surfaces, one per kind of output. */
  readonly #grabs = new Map<
    string,
    { texture: GPUTexture; view: GPUTextureView; frame: FrameBinding3D | undefined; key: string }
  >();
  #frameKey = '';
  // ---- what materials and capabilities of the scene add; untouched by a scene that has neither ----
  /** Capabilities of the scene. The list only grows: a bit stands for each. */
  private readonly sceneExtensions = SCENE_EXTENSIONS_3D.map(make => make());
  /** Where the storage buffers that extensions name for a draw come from. */
  private readonly drawData = new Map(this.sceneExtensions.flatMap(({ drawData = {} }) => Object.entries(drawData)));
  #extended: ExtensionBindings3D | undefined;
  #probes: PostEnvironment3D['probes'];
  /** What the scene of a post-processed picture writes beside its color: SCENE_OUTPUTS_3D bits its effects need. */
  private sceneOutputs = 0;
  /** Where in a pixel that scene is sampled, in clip space. The effect that gathers the samples sets it each frame. */
  private readonly sceneJitter = new Float32Array(2);
  readonly #postPreparation = { jitter: this.sceneJitter } as MutablePostFrame3D;
  /** Attachments 1 and 2 of that scene, at its size; kept while they are asked for. */
  private readonly sceneTextures: ({ readonly texture: GPUTexture; readonly view: GPUTextureView } | undefined)[] = [];
  readonly #frameExt = new FrameExtWriter3D();
  /** The view being drawn, and how far its `frameExt` is: not written, written here, or on the GPU as well. */
  #view: MutableView3D | undefined;
  readonly #viewSize = [1, 1, 1, 1];
  #frameExtState: 'none' | 'written' | 'uploaded' = 'none';
  /** What each view that follows its own last picture remembers of it, and that of the view being drawn. */
  readonly #histories = new ViewMemory3D(() => new ViewHistory3D());
  /** Those of scenes drawn over another, which the same camera may have shown in the same frame. */
  readonly #overHistories = new ViewMemory3D(() => new ViewHistory3D());
  #history: ViewHistory3D | undefined;
  /** The last frame's data of the view being drawn. Each view is submitted on its own, so one buffer serves them all. */
  #previousBuffer: GPUBuffer | undefined;
  /** Set by the first post chain that has steps of its own; views then keep their history, whatever a frame asks. */
  #follows = false;
  /** What became of the extensions that the main view's materials and scene asked for. */
  readonly #extensionReport = new FeatureReport3D(this.info.features!);
  #plain: PassSelection3D = { extensions: [], outputs: 0, mipBias: false, variants: new WeakMap() };
  readonly #selections = new Map<number, PassSelection3D>();
  #selection = this.#plain;
  #activeMask = 0;
  /** Where the picture being post-processed goes, while its scene is drawn. */
  readonly #chainOutput = {
    scene: undefined as RenderTarget3D | undefined,
    target: undefined as RenderTarget3D | undefined,
    width: 1,
    height: 1,
    /** This scene leaves what the last one drew in the same output. */
    over: false
  };
  /** One group of each mesh for each list of names: its shadow may read less than its color. */
  #dataGroups = new WeakMap<
    Mesh3D,
    {
      group: GPUBindGroup | undefined;
      readonly data: readonly string[];
      /** For a mass of instances: whether the group has the rows picked for the view instead of all of them. */
      readonly picked: boolean;
      readonly buffers: GPUBuffer[];
    }[]
  >();
  /** One array for each list of names, so that groups can be compared by it. */
  readonly #dataNames = new Map<string, readonly string[]>();
  /** The white texel as an array of one layer. */
  #whiteArray: GPUTextureView | undefined;
  #objectCapacity = 256;
  #objectStaging = new ArrayBuffer(256 * OBJECT_BLOCK_BYTES_3D);
  #objectFloats = new Float32Array(this.#objectStaging);
  #objectInts = new Int32Array(this.#objectStaging);
  #objectCount = 0;
  #canvasDepth: GPUTexture | undefined;
  #canvasColor: GPUTexture | undefined;
  #canvasKey = '';
  #skyBuffer: GPUBuffer | undefined;
  #skyGroup: { group: GPUBindGroup; key: string } | undefined;
  #skyLayout: GPUBindGroupLayout | undefined;
  /** The render target the frame being drawn goes into, if any. */
  #rayCamera: Camera3D | undefined;
  #drawing: RenderTarget3D | undefined;
  #serial = 0;
  #geometrySlice: { bytes: number } | undefined;
  #shadowCount = 0;
  #lost = false;
  #restoring: Promise<void> | undefined;
  #disposed = false;
  readonly #scratch16 = new Float32Array(16);
  readonly #scratch9 = new Float32Array(9);
  readonly #materialData = new Float32Array(MATERIAL_BLOCK_BYTES_3D / 4);

  /** Use createWebGPURenderer3D(); the constructor needs an acquired device. */
  constructor(options: WebGPURenderer3DOptions, device: GPUDevice, ownsDevice: boolean) {
    this.#memory = new WebGPUMemoryTracker3D(options.memoryBudgetBytes);
    this.#massRows = new MassRows3D(this.#memory);
    this.info.textureResidency = this.#residency.info;
    this.info.textureStreaming = this.#residency.streaming.info;
    this.#metrics = new WebGPUFrameRecorder3D(this.#memory);
    this.#features = new RenderFeatureRunner3D(this.#metrics, DEPTH_FORMAT);
    const canvas = options.canvas;
    const context = (canvas as HTMLCanvasElement).getContext('webgpu') as GPUCanvasContext | null;
    if (!context) throw new World3DError('WORLD3D_CONTEXT_UNAVAILABLE', 'webgpu canvas context');
    this.canvas = canvas;
    this.#options = options;
    this.#device = device;
    this.#ownsDevice = ownsDevice;
    this.#context = context;
    this.#format = navigator.gpu.getPreferredCanvasFormat();
    this.#alpha = options.alpha ?? false;
    this.#sampleCount = (options.antialias ?? true) ? 4 : 1;
    this.toneMapping = options.toneMapping ?? 'aces';
    this.exposure = options.exposure ?? 1;
    this.shadowsEnabled = options.shadows ?? true;
    this.#memory.prepare(() => this.build(device));
  }
  /** Frozen estimate of renderer-owned buffer and texture storage, including idle caches. */
  get memory(): WebGPUMemory3D {
    return this.#memory.snapshot();
  }
  /** The device drawn with; another one after `restoreDevice()`. */
  get device(): GPUDevice {
    return this.#device;
  }
  /** Make the renderer's own objects on `device` and give it the canvas. Every cached object is made again as drawn. */
  private build(device: GPUDevice): void {
    const context = this.#context;
    const maxTexture = device.limits.maxTextureDimension2D;
    this.#shadowAtlasSize = Math.min(this.#options.shadowAtlasSize ?? 2048, maxTexture);
    this.#maxDisplayEdge = Math.min(TEXTURE3D_LIMITS.maxEdge, maxTexture);
    // The canvas image is copied when see-through surfaces need what lies behind them.
    context.configure({
      device,
      format: this.#format,
      alphaMode: this.#alpha ? 'premultiplied' : 'opaque',
      usage: TEXTURE_USAGE.RENDER_ATTACHMENT | TEXTURE_USAGE.COPY_SRC
    });

    this.#frameLayout = device.createBindGroupLayout({ entries: [...FRAME_LAYOUT_ENTRIES_3D] });
    this.#depthFrameLayout = device.createBindGroupLayout({ entries: [...DEPTH_FRAME_LAYOUT_ENTRIES_3D] });
    this.#materialLayout = device.createBindGroupLayout({ entries: [...MATERIAL_LAYOUT_ENTRIES_3D] });
    this.#objectLayout = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: SHADER_STAGE.VERTEX | SHADER_STAGE.FRAGMENT,
          buffer: { hasDynamicOffset: true, minBindingSize: OBJECT_BLOCK_BYTES_3D }
        }
      ]
    });
    this.#skinLayout = device.createBindGroupLayout({ entries: [...DRAW_LAYOUT_ENTRIES_3D] });
    this.#pipelineLayout = device.createPipelineLayout({
      bindGroupLayouts: [this.#frameLayout, this.#materialLayout, this.#objectLayout, this.#skinLayout]
    });
    this.#depthPipelineLayout = device.createPipelineLayout({
      bindGroupLayouts: [this.#depthFrameLayout, this.#materialLayout, this.#objectLayout, this.#skinLayout]
    });

    this.#frameBuffer = this.#memory.buffer(device, 'internal', {
      size: FRAME_BLOCK_FLOATS_3D * 4,
      usage: BUFFER_USAGE.UNIFORM | BUFFER_USAGE.COPY_DST
    });
    this.#tiledBuffer = this.#memory.buffer(device, 'internal', {
      size: this.#tiledTable.byteLength,
      usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST
    });
    this.#objectBuffer = this.createObjectBuffer(this.#objectCapacity);
    this.#objectGroup = this.createObjectGroup(this.#objectBuffer);
    const white = (this.#whiteTexture = this.#memory.texture(device, 'internal', {
      size: [1, 1],
      format: 'rgba8unorm',
      usage: TEXTURE_USAGE.TEXTURE_BINDING | TEXTURE_USAGE.COPY_DST
    }));
    device.queue.writeTexture({ texture: white }, new Uint8Array([255, 255, 255, 255]), {}, [1, 1]);
    this.#white = white.createView();
    const whiteCube = (this.#whiteCubeTexture = this.#memory.texture(device, 'internal', {
      size: [1, 1, 6],
      format: 'rgba8unorm',
      usage: TEXTURE_USAGE.TEXTURE_BINDING | TEXTURE_USAGE.COPY_DST
    }));
    for (let face = 0; face < 6; face++)
      device.queue.writeTexture(
        { texture: whiteCube, origin: [0, 0, face] },
        new Uint8Array([255, 255, 255, 255]),
        {},
        [1, 1]
      );
    this.#whiteCube = whiteCube.createView({ dimension: 'cube' });
    this.#clear = undefined;
    this.#whiteArray = undefined;
    this.#defaultSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
    this.#shadowSampler = device.createSampler({ compare: 'less-equal', magFilter: 'linear', minFilter: 'linear' });
    this.#grabSampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge'
    });
    this.#dummyBones = this.#memory.buffer(device, 'internal', { size: 64, usage: BUFFER_USAGE.STORAGE });
    this.#dummyMorph = this.#memory.buffer(device, 'internal', { size: 16, usage: BUFFER_USAGE.STORAGE });
    this.#dummySkin = this.createSkinGroup(this.#dummyBones, this.#dummyMorph);
    this.#unsubscribeDeviceLoss = observeDeviceLoss(device, info => {
      this.#lost = true;
      this.forgetDevice();
      this.#options.onDeviceLost?.(info.message);
    });
  }
  /**
   * Let go of every object made on the lost device without destroying it, and of the scene objects' dispose
   * callbacks, so that drawing on another device makes each again from the scene as it is then.
   */
  private forgetDevice(): void {
    this.#metrics.reset(true);
    this.#residency.clear(true);
    this.#memory.forgetDevice();
    for (const entry of this.#geometries.values()) entry.unsubscribe();
    for (const entry of this.#textures.values()) entry.unsubscribe();
    for (const [target, entry] of this.#targets) {
      // Reading or sampling the same target after recovery can allocate an empty replacement.
      invalidateReflection3D(target);
      entry.unsubscribe();
    }
    for (const entry of this.#materials.values()) entry.unsubscribe();
    this.#geometries.clear();
    this.#staticStreams.clear();
    this.#textures.clear();
    this.#targets.clear();
    this.#materials.clear();
    this.#instances.clear();
    this.#bones.clear();
    this.#animations.clear();
    this.#massRows.forgetDevice();
    this.#modules.clear();
    this.#pipelines.clear();
    this.cancelCompilation();
    this.#samplers.clear();
    this.#mipPipelines.clear();
    this.#grabs.clear();
    this.#depthFrames.length = 0;
    this.#skins = new WeakMap();
    this.forgetVariants();
    this.#extended = this.#probes = undefined;
    for (const extension of this.sceneExtensions) extension.forgetDevice();
    this.#post = undefined;
    this.#plan.forgetDevice();
    this.#views.clear();
    this.#features.forgetDevice();
    this.#multisample = undefined;
    this.sceneTextures.length = 0;
    this.#histories.clear();
    this.#overHistories.clear();
    this.#history = undefined;
    this.#previousBuffer = undefined;
    this.#depthResolve = undefined;
    this.#sceneDepth = undefined;
    this.#depthCopy = undefined;
    this.#sharedFrame = undefined;
    this.#shadowTexture = this.#shadowView = undefined;
    this.#frame = undefined;
    this.#frameKey = '';
    this.#resizedFrame = undefined;
    this.#canvasDepth = this.#canvasColor = undefined;
    this.#canvasKey = '';
    this.#skyBuffer = undefined;
    this.#skyGroup = undefined;
    this.#skyLayout = undefined;
    this.resetPassState();
  }
  /** True from the device's loss until `restoreDevice()` gives the renderer another device. */
  get isDeviceLost(): boolean {
    return this.#lost;
  }
  /**
   * Draw on after the device was lost: on `device` when given, which the caller keeps, or else on a device asked of
   * the browser as `createWebGPURenderer3D` asks for one, which the renderer owns. The canvas, settings and scene
   * stay; every GPU object is made again from the scene objects as they are drawn, and render targets start empty.
   * Resolves once the renderer draws again. Rejects when no device is given, leaving the renderer lost; another
   * call may try again. Calls while one runs share it.
   */
  restoreDevice(device?: GPUDevice): Promise<void> {
    if (this.#disposed) return Promise.reject(new World3DError('WORLD3D_DISPOSED', 'renderer'));
    if (!this.#lost) return Promise.reject(new World3DError('WORLD3D_INPUT_INVALID', 'the device is not lost'));
    if (device !== undefined && (typeof device !== 'object' || device === null))
      return Promise.reject(new World3DError('WORLD3D_INPUT_INVALID', 'device'));
    return (this.#restoring ??= this.restore(device).finally(() => {
      this.#restoring = undefined;
    }));
  }
  private async restore(supplied: GPUDevice | undefined): Promise<void> {
    const device = supplied ?? (await requestDevice3D(this.#options.powerPreference));
    if (this.#disposed) {
      if (!supplied) device.destroy();
      throw new World3DError('WORLD3D_DISPOSED', 'renderer');
    }
    if (this.#ownsDevice) this.#device.destroy();
    this.#device = device;
    this.#ownsDevice = supplied === undefined;
    this.#lost = false;
    try {
      this.#memory.prepare(() => this.build(device));
    } catch (cause) {
      this.#lost = true;
      this.forgetDevice();
      throw new World3DError('WORLD3D_CONTEXT_LOST', 'webgpu device restore', cause);
    }
  }

  setSize(width: number, height: number, pixelRatio = 1): void {
    const w = Math.max(1, Math.floor(width * pixelRatio)),
      h = Math.max(1, Math.floor(height * pixelRatio));
    if (!Number.isFinite(w) || !Number.isFinite(h)) throw new World3DError('WORLD3D_INPUT_INVALID', 'size');
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  }
  resizeToDisplaySize(pixelRatio = 1): boolean {
    const element = this.canvas as HTMLCanvasElement;
    const width = element.clientWidth;
    if (typeof width !== 'number') return false;
    const height = element.clientHeight;
    // Keep the camera aspect when an automatic quality change would outgrow a scene target.
    const ratio = Math.min(pixelRatio, this.#maxDisplayEdge / Math.max(1, width, height));
    const w = Math.max(1, Math.floor(width * ratio)),
      h = Math.max(1, Math.floor(height * ratio));
    if (element.width === w && element.height === h) return false;
    element.width = w;
    element.height = h;
    return true;
  }

  // ---- small GPU helpers -----------------------------------------------------
  private createObjectBuffer(capacity: number): GPUBuffer {
    return this.#memory.buffer(this.device, 'internal', {
      size: capacity * OBJECT_BLOCK_BYTES_3D,
      usage: BUFFER_USAGE.UNIFORM | BUFFER_USAGE.COPY_DST
    });
  }
  private createObjectGroup(buffer: GPUBuffer): GPUBindGroup {
    return this.device.createBindGroup({
      layout: this.#objectLayout,
      entries: [{ binding: 0, resource: { buffer, size: OBJECT_BLOCK_BYTES_3D } }]
    });
  }
  private wideObjects(): WideObjects3D {
    if (this.#wideObjects?.device !== this.device)
      this.#wideObjects = new WideObjects3D(this.device, {
        frame: this.#frameLayout,
        depthFrame: this.#depthFrameLayout,
        material: this.#materialLayout,
        draw: this.#skinLayout
      });
    return this.#wideObjects;
  }
  private createSkinGroup(bones: GPUBuffer, morph: GPUBuffer): GPUBindGroup {
    return this.device.createBindGroup({
      layout: this.#skinLayout,
      entries: [
        { binding: 0, resource: { buffer: bones } },
        { binding: 1, resource: { buffer: morph } }
      ]
    });
  }
  /** Group 0 of the color passes. The scene color is a copy that only see-through surfaces read. */
  private createFrame(
    atlas: GPUTextureView,
    environment: TextureGpu | undefined,
    sceneColor: GPUTextureView,
    sceneDepth: GPUTextureView
  ): FrameBinding3D {
    const entries: GPUBindGroupEntry[] = [
      { binding: 0, resource: { buffer: this.#frameBuffer } },
      { binding: 1, resource: atlas },
      { binding: 2, resource: this.#shadowSampler },
      { binding: 3, resource: environment?.view ?? this.#whiteCube },
      { binding: 4, resource: environment?.sampler ?? this.#defaultSampler },
      { binding: 5, resource: sceneColor },
      { binding: 6, resource: this.#grabSampler },
      { binding: 7, resource: sceneDepth },
      { binding: 8, resource: { buffer: this.#tiledBuffer } }
    ];
    return { entries, group: this.device.createBindGroup({ layout: this.#frameLayout, entries }), depth: false };
  }
  private createDepthFrame(buffer: GPUBuffer): FrameBinding3D {
    const entries: GPUBindGroupEntry[] = [{ binding: 0, resource: { buffer } }];
    return { entries, group: this.device.createBindGroup({ layout: this.#depthFrameLayout, entries }), depth: true };
  }
  /**
   * Write elements [start, length) into a buffer of at least capacity elements. When growing the buffer,
   * write its complete prefix. Only whole-word instance records use a nonzero start.
   */
  private writeBuffer(
    entry: BufferGpu | undefined,
    data: Float32Array | Uint32Array | Uint16Array,
    usage: number,
    category: 'geometry' | 'instances' | 'animation' = 'geometry',
    length = data.length,
    capacity = length,
    start = 0
  ): BufferGpu {
    const bytes = Math.max(4, Math.ceil((Math.max(length, capacity) * data.BYTES_PER_ELEMENT) / 4) * 4);
    if (entry && entry.bytes >= bytes) {
      this.uploadBuffer(entry.buffer, data, length, start);
      return entry;
    }
    // Subranges depend on the prior contents. A fresh allocation always needs the full active prefix.
    const next = this.#memory.prepare(() => {
      const buffer = this.#memory.buffer(this.device, category, { size: bytes, usage: usage | BUFFER_USAGE.COPY_DST });
      this.uploadBuffer(buffer, data, length, 0);
      return { buffer, version: -1, bytes };
    });
    this.#memory.destroy(entry?.buffer);
    return next;
  }
  private uploadBuffer(
    buffer: GPUBuffer,
    data: Float32Array | Uint32Array | Uint16Array,
    length: number,
    start: number
  ): void {
    // Count submitted ranges, not allocation capacity. A reused buffer may receive only a subrange.
    if (this.#geometrySlice)
      this.#geometrySlice.bytes += Math.ceil(((length - start) * data.BYTES_PER_ELEMENT) / 4) * 4;
    // Uint16 index data may end on a 2-byte boundary; pad the final write to 4 bytes.
    if ((length * data.BYTES_PER_ELEMENT) % 4 === 0)
      this.device.queue.writeBuffer(
        buffer,
        start * data.BYTES_PER_ELEMENT,
        data.buffer as ArrayBuffer,
        data.byteOffset + start * data.BYTES_PER_ELEMENT,
        (length - start) * data.BYTES_PER_ELEMENT
      );
    else {
      const padded = new Uint16Array(length + 1);
      padded.set((data as Uint16Array).subarray(0, length));
      this.device.queue.writeBuffer(buffer, 0, padded);
    }
  }
  private sampler(texture: TextureBase3D, lodMinClamp = 0): GPUSampler {
    const anisotropy =
      texture.magFilter === 'linear' && texture.minFilter === 'linear' && texture.mipmaps
        ? Math.min(Math.max(Math.floor(texture.anisotropy), 1), 16)
        : 1;
    const key =
      texture.wrapS +
      texture.wrapT +
      texture.magFilter +
      texture.minFilter +
      texture.mipmaps +
      anisotropy +
      ':' +
      lodMinClamp;
    let sampler = this.#samplers.get(key);
    if (!sampler) {
      const wrap = (mode: string): GPUAddressMode =>
        mode === 'clamp' ? 'clamp-to-edge' : mode === 'mirror' ? 'mirror-repeat' : 'repeat';
      sampler = this.device.createSampler({
        addressModeU: wrap(texture.wrapS),
        addressModeV: wrap(texture.wrapT),
        addressModeW: 'clamp-to-edge',
        magFilter: texture.magFilter,
        minFilter: texture.minFilter,
        mipmapFilter: texture.mipmaps ? 'linear' : 'nearest',
        lodMinClamp,
        maxAnisotropy: anisotropy
      });
      this.#samplers.set(key, sampler);
    }
    return sampler;
  }

  // ---- textures ---------------------------------------------------------------
  private uploadSource(texture: GPUTexture, source: TextureSource3D, layer: number, flipY: boolean): void {
    const queue = this.device.queue;
    if (isTexturePixels3D(source)) {
      let data = source.data;
      if (flipY) {
        const row = source.width * 4,
          flipped = new Uint8Array(data.length);
        for (let y = 0; y < source.height; y++)
          flipped.set(data.subarray(y * row, y * row + row), (source.height - 1 - y) * row);
        data = flipped;
      }
      queue.writeTexture(
        { texture, origin: [0, 0, layer] },
        data.buffer as ArrayBuffer,
        { offset: data.byteOffset, bytesPerRow: source.width * 4, rowsPerImage: source.height },
        [source.width, source.height]
      );
      return;
    }
    const [width, height] = hostSize(source);
    queue.copyExternalImageToTexture(
      { source: source as GPUCopyExternalImageSource, flipY },
      { texture, origin: [0, 0, layer] },
      [width, height]
    );
  }
  /** Half-float levels as they are stored, one source a layer: none is generated. */
  private createHalfFloatTexture(sources: readonly HalfFloatPixels3D[], flipY = false): GPUTexture {
    const { width, height } = sources[0]!,
      limit = this.device.limits.maxTextureDimension2D;
    if (width > limit || height > limit) throw new World3DError('WORLD3D_BUDGET', 'texture size');
    const chains = sources.map(halfFloatLevels3D);
    const gpu = this.#memory.texture(this.device, 'textures', {
      size: [width, height, sources.length],
      format: HDR_FORMAT,
      mipLevelCount: chains[0]!.length,
      usage: TEXTURE_USAGE.TEXTURE_BINDING | TEXTURE_USAGE.COPY_DST
    });
    chains.forEach((levels, layer) =>
      levels.forEach((data, mipLevel) => {
        const w = Math.max(1, width >> mipLevel),
          h = Math.max(1, height >> mipLevel);
        let rows = data;
        if (flipY) {
          rows = new Uint16Array(data.length);
          for (let y = 0; y < h; y++) rows.set(data.subarray(y * w * 4, (y + 1) * w * 4), (h - 1 - y) * w * 4);
        }
        this.device.queue.writeTexture(
          { texture: gpu, mipLevel, origin: [0, 0, layer] },
          rows.buffer as ArrayBuffer,
          { offset: rows.byteOffset, bytesPerRow: w * 8, rowsPerImage: h },
          [w, h]
        );
      })
    );
    return gpu;
  }
  private describeMipmaps(format: GPUTextureFormat): GPURenderPipelineDescriptor {
    const module = this.device.createShaderModule({ code: MIPMAP_WGSL_3D });
    return {
      label: 'mipmap/' + format,
      layout: 'auto',
      vertex: { module, entryPoint: 'vertexMain' },
      fragment: { module, entryPoint: 'fragmentMain', targets: [{ format }] },
      primitive: { topology: 'triangle-list' }
    };
  }
  private generateMipmaps(texture: GPUTexture, layers: number, first = 0): void {
    const device = this.device,
      format = texture.format;
    let pipeline = this.#mipPipelines.get(format);
    if (!pipeline) {
      pipeline = device.createRenderPipeline(this.describeMipmaps(format));
      this.#mipPipelines.set(format, pipeline);
    }
    const encoder = device.createCommandEncoder();
    for (let layer = first; layer < first + layers; layer++) {
      for (let level = 1; level < texture.mipLevelCount; level++) {
        const source = texture.createView({
          dimension: '2d',
          baseMipLevel: level - 1,
          mipLevelCount: 1,
          baseArrayLayer: layer,
          arrayLayerCount: 1
        });
        const pass = this.#metrics.begin(
          encoder,
          {
            colorAttachments: [
              {
                view: texture.createView({
                  dimension: '2d',
                  baseMipLevel: level,
                  mipLevelCount: 1,
                  baseArrayLayer: layer,
                  arrayLayerCount: 1
                }),
                loadOp: 'clear',
                storeOp: 'store'
              }
            ]
          },
          'mipmap',
          Math.max(1, texture.width >> level),
          Math.max(1, texture.height >> level),
          'mipmap'
        );
        pass.setPipeline(pipeline);
        pass.setBindGroup(
          0,
          device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: source },
              { binding: 1, resource: this.#defaultSampler }
            ]
          })
        );
        pass.draw(3);
        this.#metrics.end(pass, true);
      }
    }
    device.queue.submit([encoder.finish()]);
    this.#metrics.submitted(encoder);
  }
  private createColorTexture(width: number, height: number, layers: number, texture: TextureBase3D): GPUTexture {
    const limit = this.device.limits.maxTextureDimension2D;
    if (width > limit || height > limit) throw new World3DError('WORLD3D_BUDGET', 'texture size');
    return this.#memory.texture(this.device, 'textures', {
      size: [width, height, layers],
      format: texture.colorSpace === 'srgb' ? 'rgba8unorm-srgb' : 'rgba8unorm',
      mipLevelCount: texture.mipmaps ? Math.floor(Math.log2(Math.max(width, height))) + 1 : 1,
      usage: TEXTURE_USAGE.TEXTURE_BINDING | TEXTURE_USAGE.COPY_DST | TEXTURE_USAGE.RENDER_ATTACHMENT
    });
  }
  private textureEntry(
    texture: Texture3D | CubeTexture3D | TextureArray3D,
    create: () => { texture: GPUTexture; view: GPUTextureView },
    prepared?: TextureImage3D
  ): TextureGpu {
    let entry = this.#textures.get(texture);
    if (entry && entry.version === texture.version) return entry;
    // A live image has fixed dimensions, format and sampler for its lifetime. Its view never changes.
    if (entry && texture instanceof LiveRayTexture3D) {
      this.uploadSource(entry.texture, texture.source, 0, false);
      entry.version = texture.version;
      return entry;
    }
    const { texture: gpu, view } = this.#memory.prepare(create);
    const previous = entry?.texture;
    if (entry) {
      entry.texture = gpu;
      entry.view = view;
    } else {
      const created: TextureGpu = {
        texture: gpu,
        view,
        sampler: this.#defaultSampler,
        version: -1,
        maxMip: 0,
        bytes: 0,
        firstMip: 0,
        revision: 0,
        unsubscribe: texture.onDispose(() => this.releaseTexture(texture))
      };
      this.#textures.set(texture, (entry = created));
    }
    this.#memory.destroy(previous);
    entry.sampler = this.sampler(texture);
    entry.maxMip = gpu.mipLevelCount - 1;
    entry.version = texture.version;
    if (texture instanceof Texture3D)
      this.#residency.register(texture, entry, gpu.width, gpu.height, gpu.mipLevelCount, prepared);
    return entry;
  }
  private releaseTexture(texture: Texture3D | CubeTexture3D | TextureArray3D): void {
    const entry = this.#textures.get(texture);
    if (!entry) return;
    this.#textures.delete(texture);
    entry.unsubscribe();
    if (texture instanceof Texture3D) this.#residency.release(texture, entry);
    this.#memory.destroy(entry.texture);
  }
  private createCompressedTexture(texture: Texture3D, source: BlockPixels3D): GPUTexture {
    const format = this.compressedFormat(source.format, texture.colorSpace === 'srgb');
    if (!format)
      throw new World3DError(
        'WORLD3D_RESOURCE_FAILED',
        'compressed format ' + source.format + ' is not supported by this device'
      );
    // WebGPU sizes a block-compressed texture in whole blocks, so the base is rounded up to them.
    const layout = compressedChainLayout3D(source, true);
    const gpu = this.#memory.texture(this.device, 'textures', {
      size: [layout.width, layout.height],
      format,
      mipLevelCount: source.levels.length,
      // The small levels of a streamed texture are copied into the larger chains that replace them.
      usage:
        TEXTURE_USAGE.TEXTURE_BINDING |
        TEXTURE_USAGE.COPY_DST |
        (texture instanceof StreamedTexture3D ? TEXTURE_USAGE.COPY_SRC : 0)
    });
    this.writeCompressedChain(gpu, source, 0);
    return gpu;
  }
  private prepareChain(texture: Texture3D, source: BlockPixels3D): TextureReplacement3D {
    const device = this.device;
    const entry = this.#textures.get(texture)!;
    // Close the scopes synchronously so a game's next draw is never captured. A late completion
    // touches only this proof, including after disposal, cancellation or a device change.
    let status: ReturnType<TextureReplacement3D['poll']> = 'pending';
    const { gpu, view, sampler } = this.#memory.prepare(() => {
      let scopes = 0;
      const checks: Promise<GPUError | null | void>[] = [];
      try {
        for (const filter of ['validation', 'out-of-memory', 'internal'] as const) {
          device.pushErrorScope(filter);
          scopes++;
        }
        const gpu = this.createCompressedTexture(texture, source);
        const view = gpu.createView();
        const sampler = this.sampler(texture);
        checks.push(device.queue.onSubmittedWorkDone());
        return { gpu, view, sampler };
      } finally {
        while (scopes-- > 0) checks.push(device.popErrorScope());
        void Promise.all(checks).then(
          results => {
            status = results.some(Boolean) ? 'failed' : 'ready';
          },
          () => {
            status = 'failed';
          }
        );
      }
    });
    return {
      poll: () => status,
      finish: commit => {
        const previous = entry.texture;
        if (commit) {
          entry.texture = gpu;
          entry.view = view;
          entry.sampler = sampler;
        }
        // No encoder can be open here. WebGPU retains backing for submitted work after destroy().
        this.#memory.destroy(commit ? previous : gpu);
      }
    };
  }
  /** GPU view and sampler for a 2D texture, uploading when its version changed. */
  private texture2d(texture: Texture3D, adaptive: boolean): { view: GPUTextureView; sampler: GPUSampler; key: string } {
    const source = texture.source;
    if (source instanceof RenderTarget3D) {
      // A pass cannot sample the texture it draws into: while a target is drawn, a material that reads it reads
      // transparent black.
      if (source === this.#drawing) {
        // A new texture holds zeros: transparent black.
        const clear = (this.#clear ??= (() => {
          const made = this.#memory.texture(this.device, 'internal', {
            size: [1, 1],
            format: 'rgba8unorm',
            usage: TEXTURE_USAGE.TEXTURE_BINDING | TEXTURE_USAGE.COPY_DST
          });
          return { texture: made, view: made.createView() };
        })());
        return { view: clear.view, sampler: this.sampler(texture), key: 'drawing' };
      }
      // A target's texture samples the color attachment directly.
      const target = this.target(source);
      return { view: target.colorView, sampler: this.sampler(texture), key: 't' + source.id + ':' + source.version };
    }
    const entry = this.textureEntry(texture, () => {
      const srgb = texture.colorSpace === 'srgb',
        image = deviceSource3D(
          source,
          format => this.compressedFormat(format, srgb) !== undefined,
          texture instanceof StreamedTexture3D
        );
      if (isBlockPixels3D(image)) {
        const gpu = this.createCompressedTexture(texture, image);
        return { texture: gpu, view: gpu.createView() };
      }
      if (isHalfFloatPixels3D(image)) {
        const gpu = this.createHalfFloatTexture([image], texture.flipY);
        return { texture: gpu, view: gpu.createView() };
      }
      const [width, height] = isTexturePixels3D(image) ? [image.width, image.height] : hostSize(image);
      const gpu = this.createColorTexture(width, height, 1, texture);
      this.uploadSource(gpu, image, 0, texture.flipY);
      if (gpu.mipLevelCount > 1) this.generateMipmaps(gpu, 1);
      return { texture: gpu, view: gpu.createView() };
    });
    if (texture instanceof StreamedTexture3D) {
      const fade = entry.fade ?? 0;
      return {
        view: entry.view,
        sampler: fade ? this.sampler(texture, fade) : entry.sampler,
        key: texture.id + ':' + entry.revision + ':' + fade
      };
    }
    // Sampling is relative to the first resident mip. A new view always invalidates cached material bindings.
    let minLod = 0;
    if (adaptive && detailTexture3D(texture)) {
      // A partial edge block rounds the GPU allocation up, but does not add any authored texels.
      const extent = isBlockPixels3D(source) ? source : entry.texture;
      minLod = Math.max(0, detailMip3D(this, extent.width, extent.height, entry.maxMip) - entry.firstMip);
    }
    return {
      view: entry.view,
      sampler: minLod ? this.sampler(texture, minLod) : entry.sampler,
      key: texture.id + ':' + entry.revision + ':' + minLod
    };
  }
  /**
   * Write a stored compressed chain into layer `layer` of `gpu`, whose base is the chain's rounded up to whole blocks.
   * Each level stores whole 4x4 blocks, counted from its own size in the chain: a 2x2 or 1x1 level is one block. The
   * copy names exactly those blocks, as WebGPU requires of block formats, and stays inside the texture's level, which is
   * never smaller than the chain's. Where rounding the base up gives a level one more block than the chain stores, as
   * for an 18-texel edge at its 4- and 5-texel level, that block stays zero.
   */
  private writeCompressedChain(gpu: GPUTexture, source: BlockPixels3D, layer: number): void {
    const layout = compressedChainLayout3D(source, true);
    source.levels.forEach((level, mipLevel) => {
      const { bytesPerRow, rows, uploadWidth, uploadHeight } = layout.levels[mipLevel]!;
      this.device.queue.writeTexture(
        { texture: gpu, mipLevel, origin: [0, 0, layer] },
        level.buffer as ArrayBuffer,
        { offset: level.byteOffset, bytesPerRow, rowsPerImage: rows },
        [uploadWidth, uploadHeight]
      );
    });
  }
  private compressedFormat(format: BlockFormat3D, srgb: boolean): GPUTextureFormat | undefined {
    const table: Record<BlockFormat3D, [GPUFeatureName, string]> = {
      'bc1': ['texture-compression-bc', 'bc1-rgba-unorm'],
      'bc3': ['texture-compression-bc', 'bc3-rgba-unorm'],
      'bc7': ['texture-compression-bc', 'bc7-rgba-unorm'],
      'etc2-rgb8': ['texture-compression-etc2', 'etc2-rgb8unorm'],
      'etc2-rgba8': ['texture-compression-etc2', 'etc2-rgba8unorm'],
      'astc-4x4': ['texture-compression-astc', 'astc-4x4-unorm'],
      'bc5': ['texture-compression-bc', 'bc5-rg-unorm'],
      'bc6h': ['texture-compression-bc', 'bc6h-rgb-ufloat']
    };
    const entry = table[format];
    if (!entry || !this.device.features.has(entry[0]) || (srgb && linearOnlyFormat3D(format))) return undefined;
    return (entry[1] + (srgb ? '-srgb' : '')) as GPUTextureFormat;
  }
  /** Check one of the six original compressed formats, with the same color space rules as supportsBlockFormat. */
  supportsCompressedFormat(format: CompressedFormat3D, colorSpace?: TextureColorSpace3D): boolean {
    return this.supportsBlockFormat(format, colorSpace);
  }
  /**
   * True when textures in this compressed format can be used on this device, in `colorSpace`, or in both colour
   * spaces when it is left out. Each WebGPU feature carries the sRGB and linear variants together. BC5 and BC6H have
   * no sRGB variant and count as usable without it.
   */
  supportsBlockFormat(format: BlockFormat3D, colorSpace?: TextureColorSpace3D): boolean {
    return samplesFormat3D((name, srgb) => this.compressedFormat(name, srgb) !== undefined, format, colorSpace);
  }
  private textureCube(texture: CubeTexture3D): TextureGpu {
    return this.textureEntry(texture, () => {
      const faces = texture.faces.map(face =>
          deviceSource3D(face, format => this.compressedFormat(format, false) !== undefined)
        ),
        first = faces[0]!;
      if (faces.every(isHalfFloatPixels3D)) {
        requireSameFaces3D(faces);
        const gpu = this.createHalfFloatTexture(faces);
        return { texture: gpu, view: gpu.createView({ dimension: 'cube' }) };
      }
      if (isBlockPixels3D(first)) {
        // Faces of one compressed format, as a KTX2 cube map holds them: every stored level is uploaded, none made.
        const format = this.compressedFormat(first.format, texture.colorSpace === 'srgb');
        if (!format)
          throw new World3DError(
            'WORLD3D_RESOURCE_FAILED',
            'compressed format ' + first.format + ' is not supported by this device'
          );
        const blocks = requireSameFaces3D(faces.filter(isBlockPixels3D));
        const edge = compressedChainLayout3D(first, true).width;
        const gpu = this.#memory.texture(this.device, 'textures', {
          size: [edge, edge, 6],
          format,
          mipLevelCount: first.levels.length,
          usage: TEXTURE_USAGE.TEXTURE_BINDING | TEXTURE_USAGE.COPY_DST
        });
        blocks.forEach((face, layer) => this.writeCompressedChain(gpu, face, layer));
        return { texture: gpu, view: gpu.createView({ dimension: 'cube' }) };
      }
      const size = isTexturePixels3D(first) ? first.width : hostSize(first)[0];
      const gpu = this.createColorTexture(size, size, 6, texture);
      faces.forEach((face, layer) => this.uploadSource(gpu, face, layer, false));
      if (gpu.mipLevelCount > 1) this.generateMipmaps(gpu, 6);
      return { texture: gpu, view: gpu.createView({ dimension: 'cube' }) };
    });
  }
  /** The layers of a texture array, all of them the first time and afterwards those that were replaced. */
  private textureArray(texture: TextureArray3D): TextureGpu {
    const { layers } = texture,
      write = (gpu: GPUTexture, layer: number): void => {
        const source = layers[layer]!;
        if (isBlockPixels3D(source)) this.writeCompressedChain(gpu, source, layer);
        else this.uploadSource(gpu, source, layer, texture.flipY);
      };
    let versions = this.#layerVersions.get(texture);
    const known = this.#textures.get(texture);
    if (known && known.version === texture.version && versions) {
      if (versions.revision !== texture.revision) {
        versions.revision = texture.revision;
        for (let layer = 0; layer < layers.length; layer++) {
          const version = texture.layerVersion(layer);
          if (versions.layers[layer] === version) continue;
          versions.layers[layer] = version;
          write(known.texture, layer);
          if (known.maxMip > 0 && !isBlockPixels3D(layers[layer]!)) this.generateMipmaps(known.texture, 1, layer);
        }
      }
      return known;
    }
    const entry = this.textureEntry(texture, () => {
      const first = layers[0]!;
      let gpu: GPUTexture;
      if (isBlockPixels3D(first)) {
        const format = this.compressedFormat(first.format, texture.colorSpace === 'srgb');
        if (!format)
          throw new World3DError(
            'WORLD3D_RESOURCE_FAILED',
            'compressed format ' + first.format + ' is not supported by this device'
          );
        const { width, height } = compressedChainLayout3D(first, true);
        gpu = this.#memory.texture(this.device, 'textures', {
          size: [width, height, layers.length],
          format,
          mipLevelCount: first.levels.length,
          usage: TEXTURE_USAGE.TEXTURE_BINDING | TEXTURE_USAGE.COPY_DST
        });
      } else gpu = this.createColorTexture(texture.width, texture.height, layers.length, texture);
      for (let layer = 0; layer < layers.length; layer++) write(gpu, layer);
      if (gpu.mipLevelCount > 1 && !isBlockPixels3D(first)) this.generateMipmaps(gpu, layers.length);
      return { texture: gpu, view: gpu.createView({ dimension: '2d-array' }) };
    });
    versions = { revision: texture.revision, layers: layers.map((_, layer) => texture.layerVersion(layer)) };
    this.#layerVersions.set(texture, versions);
    return entry;
  }
  private target(target: RenderTarget3D): TargetGpu {
    if (target.isDisposed) throw new World3DError('WORLD3D_DISPOSED', 'render target');
    let entry = this.#targets.get(target);
    if (entry && entry.version === target.version) return entry;
    const limit = this.device.limits.maxTextureDimension2D;
    if (target.width > limit || target.height > limit) throw new World3DError('WORLD3D_BUDGET', 'render target size');
    const category = target === this.#post?.scene || target === this.#post?.mask ? 'post' : 'targets';
    // Keep the old pair usable if allocation of the new depth image or either view fails.
    const { color, colorView, depth, depthView } = this.#memory.prepare(() => {
      const color = this.#memory.texture(this.device, category, {
        size: [target.width, target.height],
        format: target.format === 'rgba16f' ? HDR_FORMAT : TARGET_FORMAT,
        usage: TEXTURE_USAGE.RENDER_ATTACHMENT | TEXTURE_USAGE.TEXTURE_BINDING | TEXTURE_USAGE.COPY_SRC
      });
      const depth = target.depth
        ? this.#memory.texture(this.device, category, {
            size: [target.width, target.height],
            format: DEPTH_FORMAT,
            usage: target.depthTexture
              ? TEXTURE_USAGE.RENDER_ATTACHMENT | TEXTURE_USAGE.TEXTURE_BINDING
              : TEXTURE_USAGE.RENDER_ATTACHMENT
          })
        : undefined;
      return { color, colorView: color.createView(), depth, depthView: depth?.createView() };
    });
    if (entry) {
      if (category === 'post') {
        this.#memory.park(entry.color);
        this.#memory.park(entry.depth);
      } else {
        this.#memory.destroy(entry.color);
        this.#memory.destroy(entry.depth);
      }
      entry.color = color;
      entry.colorView = colorView;
      entry.depth = depth;
      entry.depthView = depthView;
    } else {
      const created: TargetGpu = {
        color,
        colorView,
        depth,
        depthView,
        version: -1,
        unsubscribe: target.onDispose(() => {
          const current = this.#targets.get(target);
          if (current && this.#targets.delete(target)) {
            this.#memory.destroy(current.color);
            this.#memory.destroy(current.depth);
          }
        })
      };
      this.#targets.set(target, (entry = created));
    }
    entry.version = target.version;
    return entry;
  }

  // ---- geometry ---------------------------------------------------------------
  private geometry(geometry: Geometry3D): GeometryGpu {
    let entry = this.#geometries.get(geometry);
    // Buffers are checked against the CPU versions once per render call.
    if (entry && entry.serial === this.#serial) return entry;
    if (!entry) {
      const created: GeometryGpu = {
        position: undefined,
        surfaces: new Map(),
        hints: 0,
        inputVersion: 0,
        skin: undefined,
        index: undefined,
        wire: undefined,
        morph: undefined,
        layoutVersion: -1,
        serial: -1,
        unsubscribe: geometry.onDispose(() => this.releaseGeometry(geometry))
      };
      this.#geometries.set(geometry, (entry = created));
    }
    const position = geometry.getAttribute('position');
    // Include the dynamic flags of the reserved position and skin slots when deciding whether to share.
    const hints =
      surfaceHints3D(geometry) |
      (position?.dynamic ? 1 : 0) |
      (geometry.getAttribute('joints')?.dynamic ? 1 << 5 : 0) |
      (geometry.getAttribute('weights')?.dynamic ? 1 << 6 : 0);
    if (entry.layoutVersion !== geometry.layoutVersion || entry.hints !== hints) {
      entry.hints = hints;
      entry.inputVersion++;
      entry.position = this.restream(entry.position, position && POSITION_LAYOUT, geometry);
      for (const [budget, plan] of entry.surfaces)
        plan.streams = this.planSurface(geometry, budget, hints, plan.streams);
      entry.skin = this.restream(entry.skin, skinLayout3D(geometry), geometry);
    }
    if (entry.position) this.packStream(entry.position, geometry);
    if (entry.skin) this.packStream(entry.skin, geometry);
    const index = geometry.index;
    if (index) {
      if (entry.index?.attribute !== index || entry.index.version !== index.version) {
        const data =
          index.data instanceof Uint32Array || index.data instanceof Uint16Array
            ? index.data
            : Uint16Array.from(index.data);
        const next = this.writeBuffer(entry.index, data, BUFFER_USAGE.INDEX);
        entry.index = {
          buffer: next.buffer,
          bytes: next.bytes,
          version: index.version,
          attribute: index,
          format: data instanceof Uint32Array ? 'uint32' : 'uint16'
        };
      }
    } else if (entry.index) {
      this.#memory.destroy(entry.index.buffer);
      entry.index = undefined;
    }
    if (entry.layoutVersion !== geometry.layoutVersion) {
      this.#memory.destroy(entry.morph?.buffer);
      entry.morph = undefined;
      const targets = geometry.morphTargets;
      if (targets.length > 0) {
        const vertexCount = geometry.vertexCount,
          channels = targets.some(target => target.normal) ? 2 : 1;
        const data = packMorphStorage3D(targets, channels, vertexCount);
        if (data.byteLength > this.device.limits.maxStorageBufferBindingSize)
          throw new World3DError('WORLD3D_BUDGET', 'morph target data');
        entry.morph = {
          buffer: this.writeBuffer(undefined, data, BUFFER_USAGE.STORAGE, 'animation').buffer,
          channels,
          vertexCount
        };
      }
      this.#memory.destroy(entry.wire?.buffer);
      entry.wire = undefined;
      entry.layoutVersion = geometry.layoutVersion;
    }
    entry.serial = this.#serial;
    return entry;
  }
  private wireframe(geometry: Geometry3D, entry: GeometryGpu): { buffer: GPUBuffer; count: number } {
    // The revision both renderers read; it follows the index data as well as the geometry.
    const revision = wireRevision3D(geometry);
    if (entry.wire && entry.wire.version === revision) return entry.wire;
    const lines = wireIndices3D(geometry, true) as Uint32Array;
    this.#memory.destroy(entry.wire?.buffer);
    const wire = {
      buffer: this.writeBuffer(undefined, lines, BUFFER_USAGE.INDEX).buffer,
      count: lines.length,
      version: revision
    };
    entry.wire = wire;
    return wire;
  }
  private releaseGeometry(geometry: Geometry3D): void {
    const entry = this.#geometries.get(geometry);
    if (!entry) return;
    this.#geometries.delete(geometry);
    this.releaseStream(entry.position);
    for (const plan of entry.surfaces.values()) for (const stream of plan.streams) this.releaseStream(stream);
    this.releaseStream(entry.skin);
    this.#memory.destroy(entry.index?.buffer);
    this.#memory.destroy(entry.wire?.buffer);
    this.#memory.destroy(entry.morph?.buffer);
  }
  private planSurface(geometry: Geometry3D, budget: number, hints: number, old: StreamGpu[]): StreamGpu[] {
    const layouts = surfaceLayouts3D(geometry, budget, hints);
    for (let i = layouts.length; i < old.length; i++) this.releaseStream(old[i]);
    return layouts.map((layout, i) => this.restream(old[i], layout, geometry)!);
  }

  /** Prewarming a future automatic batch must reserve the slot that its instance data will occupy. */
  private surfaceBudget(mesh: Mesh3D, gpu: PipelineInputs3D, instanced: boolean): number {
    const skin = gpu.skin && (mesh.skeleton || mesh instanceof SkinnedInstancedMesh3D) ? 1 : 0;
    const slots = Math.min(4, this.device.limits.maxVertexBuffers ?? 4);
    // Keep one packed surface even on smaller devices. The pipeline checks what the shader actually reads.
    return Math.max(1, slots - 1 - skin - Number(instanced));
  }

  private surfaceStreams(geometry: Geometry3D, gpu: GeometryGpu, budget: number): StreamGpu[] {
    let plan = gpu.surfaces.get(budget);
    if (!plan) {
      plan = { streams: this.planSurface(geometry, budget, gpu.hints, []), serial: -1 };
      gpu.surfaces.set(budget, plan);
    }
    if (plan.serial !== this.#serial) {
      for (const stream of plan.streams) this.packStream(stream, geometry);
      plan.serial = this.#serial;
    }
    return plan.streams;
  }

  /** Key only when planning a layout. Versions invalidate the contents, not the identity of the stream. */
  private streamKey(layout: StreamLayout3D, geometry: Geometry3D): string | undefined {
    let key = layout.key + ':' + geometry.vertexCount;
    for (const slot of layout.slots) {
      const attribute = geometry.getAttribute(slot.name)!;
      if (attribute.dynamic) return undefined;
      let id = this.#attributeIds.get(attribute);
      if (id === undefined) this.#attributeIds.set(attribute, (id = ++this.#nextAttributeId));
      key += ':' + id;
    }
    return key;
  }

  private releaseStream(stream: StreamGpu | undefined): void {
    if (!stream || --stream.owners > 0) return;
    if (stream.key !== undefined) this.#staticStreams.delete(stream.key);
    this.#memory.destroy(stream.gpu?.buffer);
  }

  /** Reuse complete static streams across LODs. Only a sole owner can repurpose a buffer for a different source. */
  private restream(
    current: StreamGpu | undefined,
    layout: StreamLayout3D | undefined,
    geometry: Geometry3D
  ): StreamGpu | undefined {
    if (!layout) {
      this.releaseStream(current);
      return undefined;
    }
    const key = this.streamKey(layout, geometry);
    const shared = key === undefined ? undefined : this.#staticStreams.get(key);
    if (shared) {
      if (current !== shared) {
        shared.owners++;
        this.releaseStream(current);
      }
      return shared;
    }
    if (current && current.owners > 1) {
      this.releaseStream(current);
      current = undefined;
    }
    if (current?.key !== undefined) this.#staticStreams.delete(current.key);
    const vertexCount = geometry.vertexCount;
    if (current && current.layout.key === layout.key && current.vertexCount === vertexCount) current.key = key;
    else
      current = {
        owners: 1,
        key,
        gpu: current?.gpu,
        layout,
        vertexCount,
        records: undefined,
        attributes: layout.slots.map(() => undefined),
        versions: layout.slots.map(() => -1)
      };
    if (key !== undefined) this.#staticStreams.set(key, current);
    return current;
  }
  /**
   * Pack the attributes of a stream that changed since the buffer was written, and write the records. A stream whose
   * records were not kept packs every attribute again; it keeps them from then on, as it does from the start when an
   * attribute is marked dynamic, so a geometry that never changes holds no second copy of its vertices.
   */
  private packStream(stream: StreamGpu, geometry: Geometry3D): void {
    const { layout, attributes, versions } = stream,
      slots = layout.slots;
    let changed = false,
      dynamic = false;
    for (let i = 0; i < slots.length; i++) {
      const attribute = geometry.getAttribute(slots[i]!.name)!;
      if (attributes[i] !== attribute || versions[i] !== attribute.version) changed = true;
      if (attribute.dynamic) dynamic = true;
    }
    if (!changed) return;
    // A complete float column needs neither interleaving nor a persistent CPU mirror.
    if (slots.length === 1) {
      const slot = slots[0]!,
        attribute = geometry.getAttribute(slot.name)!,
        data = attribute.data;
      if (
        layout === POSITION_LAYOUT ||
        (data instanceof Float32Array &&
          attribute.itemSize === slot.components &&
          data.length === stream.vertexCount * layout.words)
      ) {
        const column = data instanceof Float32Array ? data : convertVertexAttribute3D(slot.name, attribute);
        stream.gpu = this.writeBuffer(stream.gpu, column, BUFFER_USAGE.VERTEX);
        stream.records = undefined;
        attributes[0] = attribute;
        versions[0] = attribute.version;
        return;
      }
    }
    const written = stream.gpu !== undefined && stream.versions.some(version => version >= 0);
    let records = stream.records;
    const whole = records === undefined;
    if (!records) {
      const bytes = new ArrayBuffer(stream.vertexCount * layout.words * 4);
      records = { floats: new Float32Array(bytes), integers: new Uint32Array(bytes) };
    }
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i]!,
        attribute = geometry.getAttribute(slot.name)!;
      if (whole || attributes[i] !== attribute || versions[i] !== attribute.version)
        packStreamSlot3D(records.floats, records.integers, layout.words, slot, attribute, stream.vertexCount);
    }
    try {
      stream.gpu = this.writeBuffer(stream.gpu, records.floats, BUFFER_USAGE.VERTEX);
    } catch (error) {
      // Packed CPU data may have changed. Even a rollback to the previous input must rebuild it.
      versions.fill(-1);
      throw error;
    }
    for (let i = 0; i < slots.length; i++) {
      const attribute = geometry.getAttribute(slots[i]!.name)!;
      attributes[i] = attribute;
      versions[i] = attribute.version;
    }
    stream.records = written || dynamic ? records : undefined;
  }

  /** The instance stream layout of a mesh as it is now. */
  private instanceLayout(mesh: InstancedMesh3D): InstanceLayout3D {
    return instanceLayout3D(mesh.instanceColors ? mesh.instanceColorSize : 0, mesh instanceof SkinnedInstancedMesh3D);
  }
  /**
   * Keep the instance stream of a mesh resident. The buffer is sized for every instance the mesh can hold, so drawing
   * more of them later does not make it again, but only the instances drawn are written, and only when a source, its
   * revision or a larger count asks for more than the buffer holds. A record of the matrix alone is written from the
   * matrices as they are; a record that interleaves more packs only the sources that changed.
   */
  private instances(mesh: InstancedMesh3D, frame: number): InstanceGpu {
    const crowd = mesh instanceof SkinnedInstancedMesh3D ? mesh : undefined;
    const revisions = crowd ? undefined : instanceStreamRevisions3D(mesh);
    const matrices = crowd?.drawMatrices ?? mesh.instanceMatrices,
      colors = crowd ? crowd.drawColors : mesh.instanceColors,
      animation = crowd?.drawAnimation;
    const layout = this.instanceLayout(mesh),
      words = layout.words,
      colorSize = mesh.instanceColorSize;
    let entry = this.#instances.get(mesh);
    if (!entry) {
      entry = {
        gpu: undefined,
        layout,
        records: undefined,
        sources: [undefined, undefined, undefined],
        revisions: [-1, -1, -1],
        packed: 0,
        lastFrame: frame
      };
      this.#instances.set(mesh, entry);
    }
    entry.lastFrame = frame;
    if (entry.layout !== layout) {
      entry.layout = layout;
      entry.records = undefined;
      entry.sources.fill(undefined);
      entry.packed = 0;
    }
    const capacity = Math.floor(matrices.length / 16);
    const drawn = drawnInstances3D(mesh);
    const matrixRevision = revisions?.matrices ?? mesh.instanceVersion;
    const sameSources = entry.sources[0] === matrices && entry.sources[1] === colors;
    // Temporary colors removed before drawing cannot invalidate a matrix-only buffer, even after the edit log wraps.
    const unchanged =
      revisions && entry.revisions[0] === matrixRevision && (words === 16 || entry.revisions[1] === revisions.colors);
    if (unchanged && sameSources && entry.gpu && drawn <= entry.packed) {
      entry.revisions[1] = revisions.colors;
      return entry;
    }
    if (revisions && !unchanged && sameSources && entry.gpu) {
      const edits = instanceEdits3D(revisions, entry.revisions[0]!, entry.revisions[1]!);
      if (edits) {
        // Update the CPU copy as well: a later bulk change of the other field may write the whole row.
        for (const field of edits) {
          const index = Math.floor(field / 2);
          const color = field % 2 !== 0;
          // A color array may have been removed before the next draw. New rows are written together below.
          if (index >= drawn || index >= entry.packed || (color && !colors)) continue;
          const width = color ? colorSize : 16,
            offset = color ? layout.color!.offset : 0,
            source = color ? colors! : matrices,
            start = index * words + offset;
          const records = entry.records;
          if (records) packInstanceStream3D(records, words, offset, source, width, index, index + 1);
          const data = records ?? matrices;
          this.device.queue.writeBuffer(
            entry.gpu.buffer,
            start * 4,
            data.buffer as ArrayBuffer,
            data.byteOffset + start * 4,
            width * 4
          );
        }
        entry.revisions[0] = matrixRevision;
        entry.revisions[1] = revisions.colors;
        if (drawn <= entry.packed) {
          // A setter above the draw count is picked up when this prefix grows again.
          entry.packed = drawn;
          return entry;
        }
      }
    }
    if (words === 16) {
      const start = sameSources && entry.revisions[0] === matrixRevision ? entry.packed * 16 : 0;
      entry.gpu = this.writeBuffer(
        entry.gpu,
        matrices,
        BUFFER_USAGE.VERTEX,
        'instances',
        drawn * 16,
        capacity * 16,
        start
      );
      entry.sources[0] = matrices;
      entry.revisions[0] = matrixRevision;
      entry.revisions[1] = revisions?.colors ?? mesh.instanceVersion;
      entry.packed = drawn;
      return entry;
    }
    let records = entry.records;
    if (!records || records.length < capacity * words) {
      records = entry.records = new Uint32Array(capacity * words);
      entry.sources.fill(undefined);
      entry.packed = 0;
    }
    const sources = [matrices, colors, animation],
      current = [matrixRevision, revisions?.colors ?? mesh.instanceVersion, mesh.instanceVersion],
      widths = [16, colorSize, 12],
      offsets = [0, layout.color?.offset ?? 0, layout.animation ?? 0];
    let wrote = false,
      changed = false;
    for (let s = 0; s < 3; s++) {
      const source = sources[s];
      if (!source) continue;
      const stale = entry.sources[s] !== source || entry.revisions[s] !== current[s];
      const from = stale ? 0 : entry.packed;
      if (from < drawn) {
        packInstanceStream3D(records, words, offsets[s]!, source, widths[s]!, from, drawn);
        wrote = true;
      }
      if (stale) changed = true;
    }
    // A draw binds the buffer even when a short source leaves no instance to write.
    if (wrote || !entry.gpu)
      entry.gpu = this.writeBuffer(
        entry.gpu,
        records,
        BUFFER_USAGE.VERTEX,
        'instances',
        drawn * words,
        capacity * words,
        changed ? 0 : entry.packed * words
      );
    // Publish revisions only once the queue has accepted the write.
    if (changed)
      for (let s = 0; s < sources.length; s++) {
        entry.sources[s] = sources[s];
        entry.revisions[s] = current[s]!;
      }
    entry.packed = changed ? drawn : Math.max(entry.packed, drawn);
    return entry;
  }
  /** Bind group holding the bone matrices and morph deltas for a mesh, and the storage its extensions name. */
  private skin(
    mesh: Mesh3D,
    gpu: GeometryGpu,
    skinned: boolean,
    frame: number,
    data: readonly string[] = NO_NAMES,
    picked = false
  ): GPUBindGroup {
    const crowd = !skinned && mesh instanceof SkinnedInstancedMesh3D ? mesh.animations : undefined;
    if (!skinned && !gpu.morph && !crowd && data.length === 0) return this.#dummySkin;
    let bonesBuffer = this.#dummyBones;
    if (crowd) {
      // Baked poses are uploaded once and stay until the table is disposed.
      let table = this.#animations.get(crowd);
      if (!table) {
        table = this.#memory.buffer(this.device, 'animation', {
          size: crowd.data.byteLength,
          usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST
        });
        this.device.queue.writeBuffer(
          table,
          0,
          crowd.data.buffer as ArrayBuffer,
          crowd.data.byteOffset,
          crowd.data.byteLength
        );
        this.#animations.set(crowd, table);
        const created = table;
        crowd.onDispose(() => {
          if (this.#animations.get(crowd) === created) {
            this.#memory.destroy(created);
            this.#animations.delete(crowd);
          }
        });
      }
      bonesBuffer = table;
    }
    if (skinned) {
      const skeleton = mesh.skeleton!,
        count = skeleton.bones.length;
      let bones = this.#bones.get(skeleton);
      if (!bones || bones.count !== count) {
        this.#memory.destroy(bones?.buffer);
        bones = {
          buffer: this.#memory.buffer(this.device, 'animation', {
            size: Math.max(count, 1) * 64,
            usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST
          }),
          version: -1,
          count,
          lastFrame: frame
        };
        this.#bones.set(skeleton, bones);
      }
      bones.lastFrame = frame;
      if (bones.version !== skeleton.version && count > 0) {
        this.device.queue.writeBuffer(
          bones.buffer,
          0,
          skeleton.boneMatrices.buffer as ArrayBuffer,
          skeleton.boneMatrices.byteOffset,
          skeleton.boneMatrices.byteLength
        );
        bones.version = skeleton.version;
      }
      bonesBuffer = bones.buffer;
    }
    const morphBuffer = gpu.morph?.buffer ?? this.#dummyMorph;
    if (data.length > 0) return this.drawDataGroup(mesh, frame, bonesBuffer, morphBuffer, data, picked);
    let entry = this.#skins.get(mesh);
    if (!entry || entry.bones !== bonesBuffer || entry.morph !== morphBuffer) {
      entry = { group: this.createSkinGroup(bonesBuffer, morphBuffer), bones: bonesBuffer, morph: morphBuffer };
      this.#skins.set(mesh, entry);
    }
    return entry.group;
  }

  private drawDataGroup(
    mesh: Mesh3D,
    frame: number,
    bones: GPUBuffer,
    morph: GPUBuffer,
    data: readonly string[],
    picked: boolean
  ): GPUBindGroup {
    const extended = this.extended();
    let groups = this.#dataGroups.get(mesh);
    if (!groups) this.#dataGroups.set(mesh, (groups = []));
    let entry;
    for (const known of groups) if (known.data === data && known.picked === picked) entry = known;
    if (!entry) groups.push((entry = { group: undefined, data, picked, buffers: [] }));
    let current = entry.buffers[0] === bones && entry.buffers[1] === morph;
    entry.buffers[0] = bones;
    entry.buffers[1] = morph;
    for (let i = 0; i < data.length; i++) {
      const buffer =
        data[i] === MASS_ROWS_3D
          ? this.#massRows.buffer(this.device, mesh as MassInstances3D, frame, picked)
          : (this.drawData.get(data[i]!)?.(mesh, frame) ?? extended.zeros);
      if (entry.buffers[2 + i] !== buffer) current = false;
      entry.buffers[2 + i] = buffer;
    }
    if (!current || !entry.group) {
      entry.group = this.device.createBindGroup({
        layout: extended.draw(data.length),
        entries: entry.buffers.map((buffer, binding) => ({ binding, resource: { buffer } }))
      });
    }
    return entry.group;
  }

  // ---- what extensions add ---------------------------------------------------------
  private extended(): ExtensionBindings3D {
    return (this.#extended ??= new ExtensionBindings3D(this.device, this.#memory));
  }
  /** What passes over the scene draw with: `mask` has a bit for each of the scene's extensions that is active. */
  private select(mask: number, outputs: number, mipBias = false): PassSelection3D {
    if (mask === 0 && outputs === 0 && !mipBias) return this.#plain;
    const signature = mask * 8 + outputs * 2 + (mipBias ? 1 : 0);
    let selection = this.#selections.get(signature);
    if (!selection) {
      const extensions = this.sceneExtensions.filter((_, index) => (mask & (1 << index)) !== 0);
      this.#selections.set(signature, (selection = { extensions, outputs, mipBias, variants: new WeakMap() }));
    }
    return selection;
  }
  private activeExtensions(scene: Scene3D, camera: Camera3D): number {
    let mask = 0;
    for (let index = 0; index < this.sceneExtensions.length; index++)
      if (this.sceneExtensions[index]!.active(scene, camera)) mask |= 1 << index;
    return mask;
  }
  private forgetVariants(): void {
    this.#selection = this.#plain = { extensions: [], outputs: 0, mipBias: false, variants: new WeakMap() };
    this.#selections.clear();
    this.#dataGroups = new WeakMap();
  }
  /** Start a view, before anything of its scene is gathered: what takes part in it, and what it remembers. */
  private beginView(
    scene: Scene3D,
    camera: Camera3D,
    target: RenderTarget3D | undefined,
    reflection: boolean,
    outlineMask: boolean
  ): void {
    const chain = this.#chainOutput,
      chained = chain.scene !== undefined && target === chain.scene,
      outputs = chained ? this.sceneOutputs : 0,
      // An outline mask is flat white: nothing of the scene shows in it.
      mask = outlineMask ? 0 : this.activeExtensions(scene, camera),
      output = chained ? chain.target : target,
      view = (this.#view ??= { frameExt: this.#frameExt.data, memory: this.#memory } as MutableView3D);
    this.#activeMask = mask;
    this.#selection = this.select(mask, outputs, chained && this.#plan.temporal !== undefined);
    this.#frameExtState = 'none';
    view.device = this.device;
    view.scene = scene;
    view.camera = camera;
    view.main = !reflection && !outlineMask && output === undefined;
    view.lights = this.#list;
    // Kept from the first view on that has a use for it, whether or not the next ones do.
    this.#history =
      !reflection &&
      !outlineMask &&
      (chained || view.main) &&
      (this.#follows || this.#extended || mask !== 0 || outputs !== 0)
        ? (chained && chain.over ? this.#overHistories : this.#histories).get(camera, output)
        : undefined;
    const history = this.#history,
      moves = (outputs & SCENE_OUTPUTS_3D.velocity) !== 0;
    this.#list.motion = moves ? history!.motion : undefined;
    if (history) {
      history.motion.next();
      if (moves) (history.previous ??= new PreviousFrame3D()).next();
      else history.previous = undefined;
    }
    if (view.main) this.#extensionReport.begin();
  }
  /** Let the active extensions make what the view reads. `width` and `height` are those of what it draws into. */
  private prepareView(target: RenderTarget3D | undefined, width: number, height: number): void {
    const chain = this.#chainOutput,
      chained = chain.scene !== undefined && target === chain.scene,
      size = this.#viewSize,
      { extensions } = this.#selection;
    // The scene of a post-processed picture may be smaller than the picture.
    size[0] = width;
    size[1] = height;
    size[2] = chained ? chain.width : width;
    size[3] = chained ? chain.height : height;
    if (this.#history || extensions.length > 0) this.writeFrameExt();
    const previous = this.previousBuffer();
    if (extensions.length === 0) {
      (previous ? this.extended() : this.#extended)?.gather(extensions, previous);
      return;
    }
    for (const extension of extensions) {
      extension.prepare?.(this.#view!);
      if (this.#view!.main && extension.adds?.(this.#view!.scene) !== false)
        this.#extensionReport.set(extension.key, 'active');
    }
    this.extended().gather(extensions, previous);
  }
  /**
   * What the surfaces of the scene just drawn took the light of its IndirectLight3D from, for effects that replace what
   * they reflected. A light that is switched off is bound as well, and counts no probe.
   */
  private probesOf(scene: Scene3D): PostEnvironment3D['probes'] {
    const bindings = this.#extended;
    if (!bindings || !scene.indirectLight) return undefined;
    const last = this.#probes;
    if (last?.data.buffer === bindings.storage && last.pictures === bindings.cubes) return last;
    return (this.#probes = { data: { buffer: bindings.storage }, pictures: bindings.cubes });
  }
  /** What holds the last frame's data of a view that writes its movement: large enough before anything binds it. */
  private previousBuffer(): GPUBuffer | undefined {
    const previous = this.#history?.previous;
    if (!previous) return undefined;
    const size = previous.room * 4;
    if (!this.#previousBuffer || this.#previousBuffer.size < size) {
      const next = this.#memory.buffer(this.device, 'animation', {
        size: Math.max(4096, 2 ** Math.ceil(Math.log2(size))),
        usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST
      });
      this.#memory.destroy(this.#previousBuffer);
      this.#previousBuffer = next;
    }
    return this.#previousBuffer;
  }
  /** Where a draw finds the bones, instances and morph targets of the last frame; `o` is where its own block starts. */
  private previousOffset(mesh: Mesh3D, features: ShaderFeatures3D, o: number): number {
    const previous = this.#history!.previous!;
    // The members of a batch did not move, or they would not be in it.
    const place = features.skinning
      ? previous.block(mesh.skeleton!, mesh.skeleton!.boneMatrices)
      : features.instancing && !(mesh instanceof AutoBatchMesh3D || mesh instanceof GpuParticles3D)
        ? previous.rows(mesh as InstancedMesh3D)
        : 0;
    if (!listsPreviousMorphs3D(features)) return place;
    const ints = this.#objectInts;
    // Many influences follow the block, in the slot after its own.
    const [targets, weights] = features.manyMorphs ? [o + 64, o + 96] : [o + 48, o + 56];
    return previous.morph(mesh, ints, targets, this.#objectFloats, weights, ints[o + 46]!, place);
  }
  private writeFrameExt(): void {
    if (this.#frameExtState !== 'none') return;
    const { scene, camera, main } = this.#view!;
    // The first draw that reads the block may come in the middle of a view.
    if (main) this.#history ??= this.#histories.get(camera, undefined);
    this.#frameExt.write(
      scene,
      camera,
      this.#history,
      this.#viewSize,
      this.#chainOutput.scene ? this.sceneJitter : NO_JITTER
    );
    this.#frameExtState = 'written';
  }
  /** Attachments of a scene pass after its color: those asked for, and null where one was not. */
  private outputAttachments(loadOp: GPULoadOp): (GPURenderPassColorAttachment | null)[] {
    const { outputs } = this.#selection,
      made: (GPURenderPassColorAttachment | null)[] = [];
    SCENE_OUTPUT_TARGETS_3D.forEach(({ clear }, index) => {
      if (outputs >> index === 0) return;
      const view = this.sceneTextures[index]?.view;
      made.push((outputs & (1 << index)) !== 0 ? { view: view!, clearValue: clear, loadOp, storeOp: 'store' } : null);
    });
    return made;
  }
  /** The same for a pipeline of the pass, whose draws have `outputs` of their own. */
  private outputTargets(passOutputs: number, outputs: number): (GPUColorTargetState | null)[] {
    const made: (GPUColorTargetState | null)[] = [],
      // The bit that wipes an attachment stands two above the one that writes it.
      written = outputs | (outputs >> 2);
    SCENE_OUTPUT_TARGETS_3D.forEach(({ format }, index) => {
      const bit = 1 << index;
      if (passOutputs >> index === 0) return;
      made.push((passOutputs & bit) === 0 ? null : (written & bit) !== 0 ? { format } : { format, writeMask: 0 });
    });
    return made;
  }
  /** Make the attachments a scene of this size writes, and release those it no longer does. */
  private ensureOutputs(outputs: number, width: number, height: number): void {
    if (this.#previousBuffer && (outputs & SCENE_OUTPUTS_3D.velocity) === 0) {
      this.#extended?.gather([]);
      this.#memory.destroy(this.#previousBuffer);
      this.#previousBuffer = undefined;
    }
    SCENE_OUTPUT_TARGETS_3D.forEach(({ format }, index) => {
      const current = this.sceneTextures[index],
        wanted = (outputs & (1 << index)) !== 0;
      if (wanted ? current?.texture.width === width && current.texture.height === height : !current) return;
      this.#memory.park(current?.texture);
      this.sceneTextures[index] = undefined;
      if (!wanted) return;
      const texture = this.#memory.texture(this.device, 'targets', {
        size: [width, height],
        format,
        usage: TEXTURE_USAGE.RENDER_ATTACHMENT | TEXTURE_USAGE.TEXTURE_BINDING | TEXTURE_USAGE.COPY_SRC
      });
      this.sceneTextures[index] = { texture, view: texture.createView() };
    });
  }
  /** `frameExt` of the view being drawn, on the GPU. */
  private frameExtBuffer(): GPUBuffer {
    const { frameExt } = this.extended();
    if (this.#frameExtState !== 'uploaded') {
      this.writeFrameExt();
      this.device.queue.writeBuffer(frameExt, 0, this.#frameExt.data);
      this.#frameExtState = 'uploaded';
    }
    return frameExt;
  }
  /** The storage buffers a draw's extensions name, in the order they are declared. */
  private dataNames(features: ShaderFeatures3D): readonly string[] {
    const names = features.extensions?.flatMap(extension => extension.drawData.map(data => data.name)) ?? NO_NAMES;
    if (names.length === 0) return NO_NAMES;
    const key = names.join(' ');
    let known = this.#dataNames.get(key);
    if (!known) this.#dataNames.set(key, (known = names));
    return known;
  }
  private bindFrame(pass: GPURenderPassEncoder, frame: FrameBinding3D): void {
    pass.setBindGroup(0, frame.group);
    this.#passFrame = frame;
    this.#boundFrame = frame.group;
  }
  /** What the material's group holds past the default bindings, if anything. */
  private bindingsOf(material: Material3D, known?: MaterialBindings3D): MaterialBindings3D | undefined {
    const program = material.extension?.program,
      pictures = customTextures3D(material.shader);
    if (program === undefined && pictures === 0) return undefined;
    if (known && known.program === program && known.pictures === pictures) return known;
    return this.extended().material(program, pictures);
  }
  /** Add what the material's extension and custom textures bind. Returns their part of the group's key. */
  private bindExtension(material: Material3D, entry: MaterialGpu, entries: GPUBindGroupEntry[]): string {
    const { program, pictures, key } = entry.bindings!,
      extension = material.extension,
      B = EXTENSION_BINDINGS_3D;
    let identity = key;
    if (program && extension) {
      const { uniforms } = extension;
      if (uniforms.length !== program.uniforms)
        throw new World3DError(
          'WORLD3D_INPUT_INVALID',
          'extension "' + program.key + '" reads ' + program.uniforms + ' uniform floats, not ' + uniforms.length
        );
      if (this.#view?.main) this.#extensionReport.set(program.feature ?? program.key, 'active');
      if (uniforms.length > 0) {
        let params = entry.params;
        if (!params || params.data.length !== uniforms.length) {
          this.#memory.destroy(params?.buffer);
          params = entry.params = {
            buffer: this.#memory.buffer(this.device, 'materials', {
              size: uniforms.byteLength,
              usage: BUFFER_USAGE.UNIFORM | BUFFER_USAGE.COPY_DST
            }),
            data: new Float32Array(uniforms.length).fill(NaN)
          };
        }
        const { data } = params;
        for (let i = 0; i < data.length; i++)
          if (data[i] !== uniforms[i]) {
            data.set(uniforms);
            this.device.queue.writeBuffer(params.buffer, 0, data);
            break;
          }
        entries.push({ binding: B.params, resource: { buffer: params.buffer } });
      }
      let anisotropy = 1;
      const { textures } = program;
      for (let i = 0; i < textures.length; i++) {
        const { name, kind } = textures[i]!,
          texture = extension.textures[name],
          gpu = this.extensionTexture(program, name, kind, texture);
        entries.push({ binding: B.textures + i, resource: gpu.view });
        identity += '|' + gpu.key;
        if (texture && texture.mipmaps) anisotropy = Math.max(anisotropy, Math.min(Math.floor(texture.anisotropy), 16));
      }
      if (program.textures.length > 0) {
        entries.push({ binding: B.sampler, resource: this.extensionSampler(anisotropy) });
        identity += '|' + anisotropy;
      }
    }
    for (let i = 0; i < customTextureCount3D(pictures); i++) {
      const texture = material.shader!.textures![i]!;
      let view: GPUTextureView,
        sampler = this.#defaultSampler;
      if (texture.isDisposed) {
        view = this.whiteView(isCustomArray3D(pictures, i) ? '2d-array' : '2d');
        identity += '|-';
      } else if (texture instanceof TextureArray3D) {
        ({ view, sampler } = this.textureArray(texture));
        identity += '|' + texture.id + ':' + texture.version;
      } else {
        const gpu = this.texture2d(texture, false);
        ({ view, sampler } = gpu);
        identity += '|' + gpu.key;
      }
      entries.push({ binding: B.customTexture0 - i, resource: view });
      if (i === 0) entries.push({ binding: B.customSampler, resource: sampler });
    }
    return identity;
  }
  /** What a texture that is missing or disposed of reads as. */
  private whiteView(kind: ExtensionTextureKind3D): GPUTextureView {
    if (kind === '2d') return this.#white;
    if (kind === 'cube') return this.#whiteCube;
    return (this.#whiteArray ??= this.#whiteTexture.createView({ dimension: '2d-array' }));
  }
  private extensionTexture(
    program: ShaderExtension3D,
    name: string,
    kind: ExtensionTextureKind3D,
    texture: ExtensionTexture3D | undefined
  ): { view: GPUTextureView; key: string } {
    if (!texture || texture.isDisposed) return { view: this.whiteView(kind), key: '-' };
    if (kind === '2d' && texture instanceof Texture3D) return this.texture2d(texture, false);
    if (kind === '2d-array' && texture instanceof TextureArray3D) {
      const { view } = this.textureArray(texture);
      return { view, key: texture.id + ':' + texture.version };
    }
    if (kind === 'cube' && texture instanceof CubeTexture3D) {
      const { view } = this.textureCube(texture);
      return { view, key: texture.id + ':' + texture.version };
    }
    throw new World3DError(
      'WORLD3D_INPUT_INVALID',
      'extension "' + program.key + '": texture ' + name + ' must be of kind ' + kind
    );
  }
  private extensionSampler(anisotropy: number): GPUSampler {
    const key = 'extension' + anisotropy;
    let sampler = this.#samplers.get(key);
    if (!sampler)
      this.#samplers.set(
        key,
        (sampler = this.device.createSampler({
          addressModeU: 'repeat',
          addressModeV: 'repeat',
          magFilter: 'linear',
          minFilter: 'linear',
          mipmapFilter: 'linear',
          maxAnisotropy: anisotropy
        }))
      );
    return sampler;
  }

  // ---- materials and pipelines ---------------------------------------------------
  private material(material: Material3D): GPUBindGroup {
    let entry = this.#materials.get(material);
    if (!entry) {
      const buffer = this.#memory.buffer(this.device, 'materials', {
        size: MATERIAL_BLOCK_BYTES_3D,
        usage: BUFFER_USAGE.UNIFORM | BUFFER_USAGE.COPY_DST
      });
      const created: MaterialGpu = {
        buffer,
        bindings: undefined,
        params: undefined,
        group: undefined,
        key: '',
        serial: -1,
        unsubscribe: material.onDispose(() => {
          if (!this.#materials.delete(material)) return;
          this.#memory.destroy(buffer);
          this.#memory.destroy(created.params?.buffer);
        })
      };
      this.#materials.set(material, (entry = created));
    }
    if (entry.serial === this.#serial && entry.group) return entry.group;
    entry.serial = this.#serial;
    // Scalars are rewritten once per frame so plain field edits need no touch().
    const data = this.#materialData,
      e = material.emissiveIntensity,
      map = material.map;
    data[0] = material.color[0]!;
    data[1] = material.color[1]!;
    data[2] = material.color[2]!;
    data[3] = material.opacity;
    data[4] = material.emissive[0]! * e;
    data[5] = material.emissive[1]! * e;
    data[6] = material.emissive[2]! * e;
    data[7] = material.softness;
    data[8] = material.metallic;
    data[9] = material.roughness;
    data[10] = material.normalScale;
    data[11] = material.occlusionStrength;
    data[12] = material.specular[0]!;
    data[13] = material.specular[1]!;
    data[14] = material.specular[2]!;
    data[15] = material.shading === 'toon' ? material.toonSteps : material.shininess;
    data[16] = material.alphaCutoff;
    data[17] = material.environmentIntensity;
    data[18] = material.clearcoat;
    data[19] = material.clearcoatRoughness;
    let ax = 1,
      bx = 0,
      tx = 0,
      ay = 0,
      by = 1,
      ty = 0;
    if (map?.hasTransform) {
      const c = Math.cos(map.rotation),
        s = Math.sin(map.rotation);
      ax = c * map.repeat[0]!;
      bx = -s * map.repeat[1]!;
      tx = map.offset[0]!;
      ay = s * map.repeat[0]!;
      by = c * map.repeat[1]!;
      ty = map.offset[1]!;
    }
    data[20] = ax;
    data[21] = bx;
    data[22] = tx;
    data[23] = material.invertNormalMapY ? -material.normalScale : material.normalScale;
    data[24] = ay;
    data[25] = by;
    data[26] = ty;
    // Where the hook of a view that writes its movement finds the parameters of the last frame.
    data[27] =
      this.#history?.previous && material.shader?.wgslVertex !== undefined
        ? this.#history.previous.block(material.shader, material.shader.uniforms)
        : 0;
    data[28] = material.rotation;
    data[29] = material.sizeAttenuation ? 1 : 0;
    data[30] = material.reflectionDistortion;
    data[31] = material.reflectionStrength;
    if (material.shader) data.set(material.shader.uniforms, 32);
    else data.fill(0, 32, 48);
    data[48] = material.sheenColor[0]! * material.sheen;
    data[49] = material.sheenColor[1]! * material.sheen;
    data[50] = material.sheenColor[2]! * material.sheen;
    data[51] = material.sheenRoughness;
    data[52] = material.lightMapIntensity;
    data[53] = material.transmission;
    data[54] = material.ior;
    data[55] = material.thickness;
    data[56] = material.attenuationColor[0]!;
    data[57] = material.attenuationColor[1]!;
    data[58] = material.attenuationColor[2]!;
    data[59] = Number.isFinite(material.attenuationDistance) ? material.attenuationDistance : 0;
    const splat = material.splat;
    data[60] = splat?.repeat[0] ?? 1;
    data[61] = splat?.repeat[1] ?? 1;
    data[62] = splat?.repeat[2] ?? 1;
    data[63] = splat?.repeat[3] ?? 1;
    this.device.queue.writeBuffer(entry.buffer, 0, data);
    const entries: GPUBindGroupEntry[] = [{ binding: 0, resource: { buffer: entry.buffer } }];
    let key = '';
    const adaptive = detailMaterial3D(material, this.#list);
    const live = liveBinding3D(material, this.#rayCamera, this.#list.directionalLights[0]);
    materialSlots3D(material).forEach((texture, i) => {
      if (i === 6 && live) texture = live.texture;
      const gpu = texture && !texture.isDisposed ? this.texture2d(texture, adaptive) : undefined;
      entries.push(
        { binding: 1 + i * 2, resource: gpu?.view ?? this.#white },
        { binding: 2 + i * 2, resource: gpu?.sampler ?? this.#defaultSampler }
      );
      key += (gpu?.key ?? '-') + '|';
    });
    entry.bindings = this.bindingsOf(material, entry.bindings);
    if (entry.bindings) key += this.bindExtension(material, entry, entries);
    if (!entry.group || entry.key !== key) {
      entry.group = this.device.createBindGroup({ layout: entry.bindings?.layout ?? this.#materialLayout, entries });
      entry.key = key;
    }
    return entry.group;
  }
  /**
   * Prepare the next view's material Texture3D pixel rows and compressed mip chains, including streamed tails.
   * Keep the scene and camera stable until ready. Limits are soft for one row, decoding and mip generation.
   * Browser images, render targets, live ray images, arrays and cubes stay on the normal draw path.
   * Completed uploads follow their texture's lifetime. Reissue after a device change or source edit.
   */
  async prepareSceneTextures(
    scene: Scene3D,
    camera: Camera3D,
    options: TexturePreparationOptions3D = {}
  ): Promise<void> {
    const device = this.#device;
    return this.#residency.preparation.run(this, scene, camera, options, {
      shadowsEnabled: this.shadowsEnabled,
      check: () => {
        if (this.#disposed) throw new World3DError('WORLD3D_DISPOSED', 'renderer');
        if (this.#lost || this.#device !== device)
          throw new World3DError('WORLD3D_CONTEXT_LOST', 'texture preparation');
      },
      supported: (format, srgb) => this.compressedFormat(format, srgb) !== undefined,
      cached: texture => this.#textures.get(texture)?.version === texture.version,
      start: (texture, image) => this.stageTexture(texture, image, false)
    });
  }

  private stageTexture(texture: Texture3D, image: TextureImage3D, replacement: boolean): TextureStage3D {
    const device = this.device,
      memory = this.#memory,
      rows = textureRows3D(image, true, texture.flipY),
      blocks = isBlockPixels3D(image),
      half = isHalfFloatPixels3D(image);
    if (Math.max(rows.width, rows.height) > device.limits.maxTextureDimension2D)
      throw new World3DError('WORLD3D_BUDGET', 'texture size');
    const format = blocks ? this.compressedFormat(image.format, texture.colorSpace === 'srgb') : HDR_FORMAT;
    if (!format) throw new World3DError('WORLD3D_RESOURCE_FAILED', 'unsupported compressed texture');
    let gpu: GPUTexture | undefined, view: GPUTextureView, sampler: GPUSampler;
    let checks = 0,
      failed = false;
    const watch = (check: Promise<GPUError | null | void>): void => {
      checks++;
      void check.then(
        error => {
          failed ||= Boolean(error);
          checks--;
        },
        () => {
          failed = true;
        }
      );
    };
    return {
      width: rows.width,
      height: rows.height,
      advance: (bytes, until) => {
        // Never leave a scope open over a yield: the loading screen may draw in between.
        let scopes = 0;
        try {
          for (const filter of ['validation', 'out-of-memory', 'internal'] as const) {
            device.pushErrorScope(filter);
            scopes++;
          }
          const handle = (gpu ??=
            blocks || half
              ? memory.texture(device, 'textures', {
                  size: [rows.width, rows.height],
                  format,
                  mipLevelCount: rows.levels,
                  usage:
                    TEXTURE_USAGE.TEXTURE_BINDING |
                    TEXTURE_USAGE.COPY_DST |
                    (blocks && texture instanceof StreamedTexture3D ? TEXTURE_USAGE.COPY_SRC : 0)
                })
              : this.createColorTexture(rows.width, rows.height, 1, texture));
          const sent = rows.write(bytes, until, part =>
            device.queue.writeTexture(
              { texture: handle, mipLevel: part.level, origin: [0, part.top, 0] },
              part.data.buffer as ArrayBuffer,
              { offset: part.data.byteOffset, bytesPerRow: part.bytesPerRow, rowsPerImage: part.rows },
              [part.width, part.height]
            )
          );
          if (rows.done) {
            if (!blocks && !half && handle.mipLevelCount > 1) this.generateMipmaps(handle, 1);
            view = handle.createView();
            sampler = this.sampler(texture);
            watch(device.queue.onSubmittedWorkDone());
          }
          return sent;
        } finally {
          while (scopes-- > 0) watch(device.popErrorScope());
        }
      },
      poll: () => (failed ? 'failed' : !rows.done ? 'writing' : checks ? 'pending' : 'ready'),
      finish: commit => {
        if (!commit) memory.destroy(gpu);
        else if (replacement) {
          const entry = this.#textures.get(texture)!;
          memory.destroy(entry.texture);
          entry.texture = gpu!;
          entry.view = view;
          entry.sampler = sampler;
        } else this.textureEntry(texture, () => ({ texture: gpu!, view }), image);
      }
    };
  }

  /**
   * Stage geometry for the next view in the normal draw cache. Keep the scene and camera stable until
   * completion. Matrices and bounds are refreshed, but no draw, user draw hook or LOD selection runs.
   * Includes potential shadow casters and instance layouts. Does not prepare textures, per-instance data,
   * pipelines or extension views. Reissue after device replacement. This does not wait for GPU completion.
   *
   * Yield before the first slice, between slices and after the last upload. Limits are soft: one geometry
   * or stream layout may exceed a slice. Completed entries follow their geometry's lifetime even after cancellation.
   */
  async prepareSceneGeometry(
    scene: Scene3D,
    camera: Camera3D,
    options: {
      /** CPU milliseconds per slice, 0.25 to 16. Defaults to 2. */
      budgetMs?: number;
      /** Buffer writes per slice in bytes, including padding. Defaults to 2 MiB. */
      maxBytesPerSlice?: number;
      /** Geometry layouts per slice, 1 to 64. Defaults to 16. */
      maxPerSlice?: number;
      /** Resume after a loading frame. By default wait for a task following the next animation callback. */
      yieldFrame?: () => Promise<void>;
      /** Stop at a frame boundary. A custom yieldFrame must arrange its own cancellation while suspended. */
      signal?: AbortSignal;
    } = {}
  ): Promise<void> {
    if (scene?.kind !== 'scene' || camera?.kind !== 'camera' || !options || typeof options !== 'object')
      throw new World3DError('WORLD3D_INPUT_INVALID', 'geometry preparation options');
    const { budgetMs = 2, maxBytesPerSlice = 2097152, maxPerSlice = 16, signal, yieldFrame } = options;
    if (
      !Number.isFinite(budgetMs) ||
      budgetMs < 0.25 ||
      budgetMs > 16 ||
      !Number.isSafeInteger(maxBytesPerSlice) ||
      maxBytesPerSlice < 1 ||
      !Number.isInteger(maxPerSlice) ||
      maxPerSlice < 1 ||
      maxPerSlice > 64 ||
      (yieldFrame !== undefined && typeof yieldFrame !== 'function') ||
      (signal !== undefined &&
        (!signal ||
          typeof signal.aborted !== 'boolean' ||
          typeof signal.addEventListener !== 'function' ||
          typeof signal.removeEventListener !== 'function'))
    )
      throw new World3DError('WORLD3D_INPUT_INVALID', 'geometry preparation options');
    const device = this.#device;
    const check = (): void => {
      if (this.#disposed) throw new World3DError('WORLD3D_DISPOSED', 'renderer');
      if (this.#lost || this.#device !== device) throw new World3DError('WORLD3D_CONTEXT_LOST', 'geometry preparation');
      if (signal?.aborted)
        throw new World3DError('WORLD3D_RESOURCE_FAILED', 'geometry preparation cancelled', signal.reason);
    };
    const pause = yieldFrame ?? (() => yieldPreparationFrame3D(signal));
    const prepared = new Map<Geometry3D, number>();
    const levels = new Map<Lod3D, Set<number>>();
    const slice = { bytes: 0 };
    check();
    if (!scene.children.length) return;
    await pause();
    check();
    // A new version-check epoch, independent of the draw list and the frame counters.
    this.#serial++;
    let started = performance.now(),
      steps = 0,
      count = 0;
    camera.updateViewMatrices();
    for (const draw of preparationDraws3D(
      scene,
      camera,
      'canvas',
      undefined,
      this.shadowsEnabled,
      this.#list.autoInstanceThreshold
    )) {
      // Include traversal (even empty steps) in the time budget. Keep a bound with a coarse clock.
      if (
        steps >= 256 ||
        count >= maxPerSlice ||
        slice.bytes >= maxBytesPerSlice ||
        performance.now() - started >= budgetMs
      ) {
        await pause();
        check();
        this.#serial++;
        started = performance.now();
        slice.bytes = 0;
        steps = count = 0;
      }
      steps++;
      if (!draw) continue;
      const { item, kind, batch } = draw;
      const { geometry, mesh, material } = item;
      if (geometry.isDisposed || material.isDisposed)
        throw new World3DError('WORLD3D_DISPOSED', 'geometry preparation input');
      if (!inPreparationView3D(this, mesh, camera, kind === 'depth', levels)) continue;
      requireDrawRange3D(item);
      this.#geometrySlice = slice;
      try {
        const gpu = this.geometry(geometry);
        if (!gpu.position) continue;
        const budget = this.surfaceBudget(mesh, gpu, mesh.isInstanced || batch);
        // Bits 1..3 identify vertex stream layouts. Bit zero covers the extra index buffer for wireframe.
        const wire = material.wireframe && kind !== 'depth' && geometry.topology === 'triangles';
        const prior = prepared.get(geometry) ?? 0;
        const needed = (1 << budget) | Number(wire);
        if ((prior & needed) === needed) continue;
        this.surfaceStreams(geometry, gpu, budget);
        if (wire && !(prior & 1)) this.wireframe(geometry, gpu);
        prepared.set(geometry, prior | needed);
        count++;
      } finally {
        this.#geometrySlice = undefined;
      }
    }
    // Do not make the caller stack its first real draw on top of the final upload.
    if (slice.bytes) {
      await pause();
      check();
    }
  }

  /**
   * Prepare material pipelines for a stable scene and output without drawing or running callbacks.
   * Returns false when the device has no async compiler. A lost or disposed renderer rejects the request.
   * Reissue after device restoration or a change to the scene's variants. `settings` are the post settings to prepare
   * for, those of the renderer unless given: prepare for the ones a player may switch to, and the switch compiles
   * nothing. Covers the scene's materials, its sky and the steps of the chain. Does not upload assets or warm
   * reflection passes and outline masks.
   */
  async preparePipelines(
    scene: Scene3D,
    camera: Camera3D,
    target?: RenderTarget3D,
    settings: PostProcessSettings3D = this.postProcess
  ): Promise<boolean> {
    const device = this.#device;
    const check = (): void => {
      if (this.#disposed) throw new World3DError('WORLD3D_DISPOSED', 'renderer');
      if (this.#lost || this.#device !== device) throw new World3DError('WORLD3D_CONTEXT_LOST', 'pipeline preparation');
      if (target?.isDisposed) throw new World3DError('WORLD3D_DISPOSED', 'render target');
    };
    check();
    if (typeof device.createRenderPipelineAsync !== 'function') return false;
    const pause = () => new Promise<void>(resolve => setTimeout(resolve, 0));
    await pause();
    check();
    const post = settings.enabled;
    const output = target ? (target.format === 'rgba16f' ? 'hdr' : 'target') : 'canvas';
    // The next frame makes the plan again for its own settings.
    const plan = this.#plan,
      { width, height } = target ?? this.canvas;
    if (post) plan.update(settings, Math.max(width, 1), Math.max(height, 1), new FeatureReport3D({}), camera);
    plan.seeThrough = this.seesThrough(scene, target);
    const outputs = post ? sceneOutputsOf3D(plan.needs) : 0,
      multisampled = post && this.multisamples(plan, settings) && multisampleCount3D(HDR_FORMAT) > 1;
    const color = post ? (multisampled ? 'hdr-msaa' : 'hdr') : output;
    const after = post ? (output === 'canvas' ? 'canvas-single' : output) : undefined;
    const flags = { fog: scene.fog !== undefined, environment: !!scene.environment && !scene.environment.isDisposed };
    const tone = post ? 'none' : outputToneMapping3D(this.toneMapping, target);
    const active = this.activeExtensions(scene, camera),
      selection = this.select(active, outputs, post && plan.temporal !== undefined),
      afterwards = this.select(active, 0);
    const chain = post
      ? this.warmChain(plan, settings, target, multisampled, scene.indirectLight !== undefined)
      : undefined;
    // Answered below; until then a refusal is not one that nobody handles.
    chain?.catch(() => undefined);
    const inputs = new Map<Geometry3D, PipelineInputs3D>();
    // Keep up to eight jobs in flight. One slow shader must not leave seven slots idle.
    // A shared job gets just one observer per warmup, even when it spans many refills.
    const jobs = new Set<PipelineJob3D>();
    let submitted = 0;
    let wake: (() => void) | undefined;
    let failed: World3DError | undefined;
    const track = (job: PipelineJob3D): void => {
      if (jobs.has(job)) return;
      jobs.add(job);
      submitted++;
      void job.done.then(failure => {
        jobs.delete(job);
        failed ??= failure;
        wake?.();
        wake = undefined;
      });
    };
    if (scene.background instanceof CubeTexture3D && !scene.background.isDisposed) {
      const key = skyboxKey(color, outputs);
      if (!this.#pipelines.has(key)) {
        const pending = this.#pendingPipelines.get(key);
        if (pending === 'refused') throw new World3DError('WORLD3D_SHADER_FAILED', key);
        track(pending ?? this.compilePipeline(key, this.skyboxPipeline(key, color, outputs), false));
      }
    }
    const mipFormats = new Set<GPUTextureFormat>();
    const seeMap = (texture: Texture3D | undefined): void => {
      if (!texture?.mipmaps || texture.isDisposed || texture instanceof StreamedTexture3D) return;
      const source = texture.source;
      // Only the plain color path in texture2d generates levels. Never unpack a fallback to predict work.
      if (source instanceof RenderTarget3D || isBlockPixels3D(source) || isHalfFloatPixels3D(source)) return;
      const [width, height] = isTexturePixels3D(source) ? [source.width, source.height] : hostSize(source);
      if (Math.max(width, height) > 1) mipFormats.add(texture.colorSpace === 'srgb' ? 'rgba8unorm-srgb' : 'rgba8unorm');
    };
    let steps = 0;
    const waitForSlot = async (): Promise<void> => {
      // Bound submission and traversal separately. An unrelated draw never waits for this work.
      if (steps >= 128 || submitted >= 8) {
        await pause();
        check();
        if (failed) throw failed;
        steps = submitted = 0;
      }
      if (jobs.size >= 8) {
        await new Promise<void>(resolve => {
          wake = resolve;
        });
        check();
        if (failed) throw failed;
      }
    };
    for (const draw of preparationDraws3D(
      scene,
      camera,
      color,
      after,
      this.shadowsEnabled,
      this.#list.autoInstanceThreshold
    )) {
      if (++steps >= 128 || submitted >= 8 || jobs.size >= 8) await waitForSlot();
      if (!draw) continue;
      const { item, kind, mirrored } = draw;
      const { geometry, material } = item;
      if (geometry.isDisposed || material.isDisposed) continue;
      let gpu = inputs.get(geometry);
      if (!gpu) inputs.set(geometry, (gpu = preparationInputs(geometry)));
      const { mesh } = item,
        skinned = mesh.skeleton !== undefined && gpu.skin !== undefined;
      const winding =
        kind !== 'depth' && (mesh.isInstanced || skinned) && showsOneSide3D(material, geometry.topology)
          ? windingOf3D(mesh, skinned, true)
          : KEEPS_WINDING_3D;
      // What waits for the chain writes its color alone.
      const chosen = post && drawsAfterPost3D(material) ? afterwards : selection;
      const built = this.features(item, gpu, kind, flags, winding, draw, tone, chosen);
      const turned =
        (mirrored && turnsWinding(built) && placeOf3D(mesh) === mesh.matrixWorld) !== (winding === TURNS_WINDING_3D);
      const wire = material.wireframe && kind !== 'depth' && geometry.topology === 'triangles';
      const budget = this.surfaceBudget(item.mesh, gpu, item.mesh.isInstanced || draw.batch === true);
      const surfaces = surfaceLayouts3D(geometry, budget, surfaceHints3D(geometry)).map(layout => ({ layout }));
      this.pipeline(built, item, gpu, surfaces, kind, turned, wire, track, chosen.outputs);
      // Match the bound slots, including terrain layers. Only two formats can be generated here.
      if (mipFormats.size < 2) {
        for (const texture of materialSlots3D(material)) {
          seeMap(texture);
          if (mipFormats.size === 2) break;
        }
      }
    }
    for (const format of mipFormats) {
      if (submitted >= 8 || jobs.size >= 8) await waitForSlot();
      if (this.#mipPipelines.has(format)) continue;
      const key = 'mipmap/' + format;
      const pending = this.#pendingPipelines.get(key);
      if (pending === 'refused') throw new World3DError('WORLD3D_SHADER_FAILED', key);
      track(pending ?? this.compilePipeline(key, this.describeMipmaps(format), false, format));
    }
    await Promise.all(Array.from(jobs, job => job.done));
    check();
    if (failed) throw failed;
    try {
      await chain;
    } catch (cause) {
      check();
      throw new World3DError('WORLD3D_SHADER_FAILED', 'post chain', cause);
    }
    check();
    // Views that an extension draws of its own have a half-float target, and none of the settings.
    for (const extension of this.sceneExtensions) {
      const own = extension.ownView?.(scene);
      if (own && (post || output !== 'hdr' || own.camera !== camera))
        await this.preparePipelines(scene, own.camera, own.target, { ...settings, enabled: false });
    }
    return true;
  }

  /** The post chain's part of preparePipelines, which waits for all of it. */
  private async warmChain(
    plan: PostPlan3D,
    settings: PostProcessSettings3D,
    target: RenderTarget3D | undefined,
    multisampled: boolean,
    probes: boolean
  ): Promise<void> {
    const format = target ? (target.format === 'rgba16f' ? HDR_FORMAT : TARGET_FORMAT) : this.#format,
      { device } = this,
      chain = this.postChain().warm(plan, settings, format, multisampled, probes);
    if (multisampled && !this.#depthResolve) {
      const [layout, descriptor] = this.describeDepthResolve(),
        made = device.createRenderPipelineAsync(descriptor);
      // Both are waited for, so that a refusal of either is handled.
      const [pipeline] = await Promise.all([made, chain]);
      // The device may have gone in the meantime, and its pipeline with it.
      if (this.#device === device) this.#depthResolve ??= { layout, source: undefined, group: undefined, pipeline };
    } else await chain;
  }
  private cancelCompilation(): void {
    for (const job of this.#pendingPipelines.values()) if (job !== 'refused') job.finish();
    this.#pendingPipelines.clear();
  }

  /** Resolve waiters even when the driver never settles. A late driver callback holds only the detached job. */
  private compilePipeline(
    key: string,
    descriptor: GPURenderPipelineDescriptor,
    hook: boolean,
    mipFormat?: GPUTextureFormat
  ): PipelineJob3D {
    let resolve!: (failure: World3DError | undefined) => void;
    const done = new Promise<World3DError | undefined>(finish => {
      resolve = finish;
    });
    const job: PipelineJob3D = {
      done,
      finish: (pipeline, cause) => {
        job.finish = () => {};
        this.#pendingPipelines.delete(key);
        if (pipeline) {
          // A synchronous draw may already have populated the cache while this job was in flight.
          if (mipFormat !== undefined) {
            if (!this.#mipPipelines.has(mipFormat)) this.#mipPipelines.set(mipFormat, pipeline);
          } else if (!this.#pipelines.has(key)) this.#pipelines.set(key, pipeline);
        } else if (hook) this.#pendingPipelines.set(key, 'refused');
        resolve(pipeline ? undefined : new World3DError('WORLD3D_SHADER_FAILED', key, cause));
      }
    };
    this.#pendingPipelines.set(key, job);
    try {
      Promise.resolve(this.#device.createRenderPipelineAsync(descriptor)).then(
        p => job.finish(p),
        cause => job.finish(undefined, cause)
      );
    } catch (cause) {
      job.finish(undefined, cause);
    }
    return job;
  }

  private features(
    item: RenderItem3D,
    gpu: PipelineInputs3D,
    kind: PassKind,
    frameFlags: { fog: boolean; environment: boolean },
    winding: number,
    prepared?: PreparedDraw3D,
    tone = this.#frameToneMapping,
    selection = this.#selection
  ): ShaderFeatures3D {
    const { mesh, material } = item,
      depthOnly = kind === 'depth' || kind === 'scene-depth';
    const lit = material.shading !== 'unlit' && material.shading !== 'matcap' && !depthOnly;
    const uv = item.geometry.getAttribute('uv') !== undefined,
      instanced = mesh.isInstanced || prepared?.batch === true;
    // A map on the second coordinate set needs only that set; it falls back to the first when the geometry lacks it.
    const second = item.geometry.getAttribute('uv1') !== undefined && !depthOnly,
      occlusionUv1 = second && lit && material.occlusionMap?.channel === 1;
    const emissiveUv1 = second && material.shading !== 'matcap' && material.emissiveMap?.channel === 1;
    const lightUv1 = second && lit && material.lightMap?.channel === 1,
      lightMap = lit && material.lightMap !== undefined && (uv || lightUv1);
    const skinning = mesh.skeleton !== undefined && gpu.skin !== undefined;
    // Baked instances do without tangents, vertex colors and second coordinates, as WebGL2 draws them, though the four
    // vertex buffers and sixteen attributes of a draw would now hold them.
    const baked = instanced && !skinning && mesh instanceof SkinnedInstancedMesh3D;
    // A fragment hook that discards cuts the same holes into shadow and depth images, so it runs there too.
    const depthHook = depthOnly && hookDiscards3D(material.shader?.wgsl);
    const targets = targetSlots3D(material);
    const live =
      !prepared && lit ? liveBinding3D(material, this.#rayCamera, this.#list.directionalLights[0]) : undefined;
    const reflectionMap = lit && material.shading === 'standard' && material.reflectionMap !== undefined,
      softDepth = !depthOnly && material.softness > 0 && (prepared?.soft ?? this.#softDepth),
      transmission =
        !depthOnly && (prepared?.grab ?? this.#grabbed) && material.shading === 'standard' && material.transmission > 0;
    const built: ShaderFeatures3D = {
      shading: material.shading,
      depthOnly,
      normal:
        item.geometry.getAttribute('normal') !== undefined &&
        (!depthOnly || material.shader?.wgslVertex !== undefined || depthHook),
      uv:
        uv &&
        (!depthOnly ||
          (material.map !== undefined && material.alphaMode !== 'opaque') ||
          material.shader?.wgslVertex !== undefined ||
          depthHook),
      tangent:
        lit && uv && material.normalMap !== undefined && item.geometry.getAttribute('tangent') !== undefined && !baked,
      vertexColor: material.vertexColors && item.geometry.getAttribute('color') !== undefined && !baked,
      skinning,
      morph: gpu.morph !== undefined,
      morphNormals: gpu.morph?.channels === 2,
      ...(gpu.morph !== undefined && manyMorphs3D(mesh, item.geometry) ? { manyMorphs: true } : {}),
      skinInstancing: instanced && !skinning && mesh instanceof SkinnedInstancedMesh3D && gpu.skin !== undefined,
      splat: !depthOnly && uv && material.splat !== undefined,
      gpuParticles: instanced && !depthOnly && mesh instanceof GpuParticles3D,
      softDepth,
      instancing: instanced,
      instanceColor: instanced && !depthOnly && (mesh as InstancedMesh3D).instanceColors !== undefined,
      billboard: material.billboard && !material.screenSpace,
      screenSpace: material.screenSpace,
      map: uv && material.map !== undefined && (!depthOnly || material.alphaMode !== 'opaque' || depthHook),
      mapFromTarget: false,
      normalMap: lit && uv && material.normalMap !== undefined,
      ...(lit && uv && twoChannelNormal3D(material) ? { normalTwoChannel: true } : {}),
      metallicRoughnessMap: lit && uv && material.metallicRoughnessMap !== undefined && material.shading === 'standard',
      occlusionMap: lit && (uv || occlusionUv1) && material.occlusionMap !== undefined,
      uv1: (occlusionUv1 || emissiveUv1 || lightUv1) && !baked,
      occlusionUv1: occlusionUv1 && !baked,
      emissiveUv1: emissiveUv1 && !baked,
      lightMap,
      lightUv1: lightUv1 && !baked,
      transmission,
      ...(transmission && softDepth && material.refractionDepthTest ? { refractionDepthTest: true } : {}),
      emissiveMap:
        !depthOnly && (uv || emissiveUv1) && material.emissiveMap !== undefined && material.shading !== 'matcap',
      alphaMask: material.alphaMode === 'mask',
      alphaBlend: material.alphaMode === 'blend',
      // A multisampled color pass spreads a cut-out edge over the pixel's samples; depth passes keep the discard.
      ...(!depthOnly && material.alphaMode === 'mask' && this.passSamples(kind) > 1 ? { alphaToCoverage: true } : {}),
      premultipliedAlpha: !depthOnly && material.alphaMode === 'blend' && material.blending === 'premultiplied',
      flatShading: material.flatShading,
      doubleSided: material.side === 'double',
      // No culling fits parts that turn both ways: the shader leaves out the side that is not shown.
      ...(winding !== MIXED_WINDING_3D ? {} : material.side === 'back' ? { discardNear: true } : { discardFar: true }),
      receiveShadow: lit && mesh.receiveShadow && (prepared?.shadows ?? this.#shadowCount > 0),
      environment: lit && frameFlags.environment,
      fog: !depthOnly && frameFlags.fog && material.fog,
      ...((!depthOnly || depthHook) && material.shader?.wgsl !== undefined
        ? { customKey: material.shader.key, customWgsl: material.shader.wgsl }
        : {}),
      ...(depthHook ? { depthHook: true } : {}),
      ...(material.shader?.wgslVertex !== undefined
        ? { customKey: material.shader.key, customVertexWgsl: material.shader.wgslVertex }
        : {}),
      ...(lit && material.shader?.wgslNormal !== undefined
        ? {
            customKey: material.shader.key,
            customNormalWgsl: material.shader.wgslNormal,
            ...(material.shader.normalRoughness ? { normalRoughness: true } : {})
          }
        : {}),
      // The vertex hook is given these places already; only a hook that runs for the pixels needs them carried on.
      ...(material.shader?.objectSpace === true &&
      (((!depthOnly || depthHook) && material.shader.wgsl !== undefined) ||
        (lit && material.shader.wgslNormal !== undefined))
        ? { objectSpace: true }
        : {}),
      reflectionMap,
      ...(live?.kind === 'shadow' && mesh.receiveShadow ? { rayShadow: true } : {}),
      ...(live?.kind === 'water' ? { rayWater: true } : {}),
      ...(reflectionMap && material.reflectionMask && material.shader?.wgsl !== undefined
        ? { reflectionMask: true }
        : {}),
      ...(reflectionMap && material.reflectionBlur ? { reflectionBlur: true } : {}),
      toneMapped: !depthOnly && tone !== 'none' && material.toneMapped,
      linearOutput: kind === 'target' || kind === 'hdr' || kind === 'hdr-msaa',
      // Only what reads a map of its own is made again.
      ...(selection.mipBias && !depthOnly && materialSlots3D(material).some(map => map !== undefined)
        ? { mipBias: true }
        : {})
    };
    const drawn = targets === 0 ? built : { ...built, ...readsTargets3D(built, targets) };
    // The hooks that run in this pass read the material's own textures.
    const pictures = drawn.customKey === undefined ? 0 : customTextures3D(material.shader),
      program = material.extension?.program;
    if (selection === this.#plain && program === undefined && pictures === 0 && !item.mass) return drawn;
    const parts: ShaderExtension3D[] = [];
    for (const part of selection.extensions)
      if (part.extension && (!depthOnly || reachesDepth3D(part.extension)) && part.applies?.(drawn) !== false)
        parts.push(part.extension);
    if (program && (!depthOnly || reachesDepth3D(program))) parts.push(program);
    if (item.mass)
      parts.push(
        massSource3D(mesh as MassInstances3D).shaders[
          (item.massPart! & 1) + (drawn.customVertexWgsl === undefined ? 0 : 2)
        ]!
      );
    const outputs = depthOnly
      ? 0
      : drawOutputs3D(
          selection.outputs,
          mesh,
          material,
          parts.some(part => part.moves)
        );
    if ((outputs & SCENE_OUTPUTS_3D.velocity) !== 0)
      parts.push(material.screenSpace ? SCREEN_VELOCITY_EXTENSION_3D : VELOCITY_EXTENSION_3D);
    const extensions = composeExtensions3D(parts, pictures),
      extended = {
        ...drawn,
        ...(extensions ? { extensions } : {}),
        ...(pictures > 0 ? { customTextures: pictures } : {}),
        ...(outputs !== 0 ? { outputs } : {})
      };
    // An extension reads of the geometry what a plain draw of this material would have left out.
    if (needs3D(extended, 'normal')) extended.normal = item.geometry.getAttribute('normal') !== undefined;
    if (needs3D(extended, 'uv')) extended.uv = uv;
    if (needs3D(extended, 'tangent')) extended.tangent = item.geometry.getAttribute('tangent') !== undefined && !baked;
    return extended;
  }
  /**
   * The pipeline for a draw, by its key. A depth pipeline that runs a fragment hook is made in the background where
   * the device can: the hook was written for the color pass and may name what a depth pass does not bind, so such a
   * pipeline is used only once the device has made it, and is undefined until then or when it could not be made.
   */
  private pipeline(
    features: ShaderFeatures3D,
    item: RenderItem3D,
    gpu: PipelineInputs3D,
    surfaces: readonly { readonly layout: StreamLayout3D }[],
    kind: PassKind,
    mirrored: boolean,
    wire: boolean,
    track?: (job: PipelineJob3D) => void,
    passOutputs = this.#selection.outputs
  ): {
    readonly key: string;
    readonly pipeline: GPURenderPipeline | undefined;
    readonly streams: readonly VertexStream3D[];
  } {
    const { geometry, material, mesh } = item,
      shadow = kind === 'depth',
      depthOnly = shadow || kind === 'scene-depth';
    const featureKey = shaderFeatureKey3D(features);
    const inputs = vertexInputs3D(
      features,
      surfaces.map(stream => stream.layout),
      gpu.skin?.layout,
      mesh.isInstanced
        ? this.instanceLayout(mesh as InstancedMesh3D)
        : features.instancing
          ? instanceLayout3D(0, false)
          : undefined
    );
    const streams = inputs.streams;
    const topology: GPUPrimitiveTopology = wire
      ? 'line-list'
      : geometry.topology === 'triangles'
        ? 'triangle-list'
        : geometry.topology === 'lines'
          ? 'line-list'
          : geometry.topology === 'line-strip'
            ? 'line-strip'
            : 'point-list';
    // Shadow maps draw both faces: closed and open meshes then cast alike.
    const mixed = features.discardFar === true || features.discardNear === true;
    const cull: GPUCullMode =
      shadow || mixed || material.side === 'double' || material.billboard
        ? 'none'
        : material.side === 'back'
          ? 'front'
          : 'back';
    const blend = !depthOnly && material.alphaMode === 'blend' ? material.blending : 'off';
    // As in WebGL2, a material without depth test writes no depth either; shadow maps always test and write.
    const depthWrite = shadow || (material.depthWrite && material.depthTest),
      offset = shadow ? '1.5,2' : material.polygonOffset ? material.polygonOffset.join(',') : '';
    const strip = stripIndexFormat(geometry, gpu);
    const bindings = this.bindingsOf(material),
      extended = features.extensions !== undefined,
      data = this.dataNames(features);
    let key = [
      featureKey,
      kind,
      topology,
      cull,
      mirrored ? 'cw' : 'ccw',
      blend,
      depthWrite,
      material.depthTest,
      offset,
      inputs.key,
      strip
    ].join('/');
    // A pass that runs none of the material's extension still binds the material's one group.
    if (bindings) key += '/' + bindings.key;
    if (passOutputs !== 0 && !depthOnly) key += '/outputs' + passOutputs;
    let pipeline = this.#pipelines.get(key);
    if (pipeline) return { key, pipeline, streams };
    const device = this.device,
      background = features.depthHook === true && typeof device.createRenderPipelineAsync === 'function';
    if (background || track) {
      const pending = this.#pendingPipelines.get(key);
      if (pending) {
        if (pending === 'refused') {
          if (track) throw new World3DError('WORLD3D_SHADER_FAILED', key);
        } else track?.(pending);
        return { key, pipeline: undefined, streams };
      }
    }
    // A pipeline that reads more buffers or attributes than the device allows would be refused, and with it the whole
    // frame's commands; the draw is refused here instead, naming the mesh and what it reads.
    const { maxVertexBuffers, maxVertexAttributes } = device.limits;
    if (
      (typeof maxVertexBuffers === 'number' && inputs.buffers.length > maxVertexBuffers) ||
      (typeof maxVertexAttributes === 'number' && inputs.attributes > maxVertexAttributes)
    )
      throw new World3DError(
        'WORLD3D_BUDGET',
        meshName3D(mesh) +
          ' reads ' +
          inputs.buffers.length +
          ' vertex buffers and ' +
          inputs.attributes +
          ' vertex attributes: ' +
          inputs.description +
          '; this device allows ' +
          maxVertexBuffers +
          ' buffers and ' +
          maxVertexAttributes +
          ' attributes'
      );
    // Locations are sparse (instance color is at 12), so the count alone cannot prove the descriptor is legal.
    const stride = device.limits.maxVertexBufferArrayStride;
    for (const buffer of inputs.buffers) {
      if (typeof stride === 'number' && buffer.arrayStride > stride)
        throw new World3DError(
          'WORLD3D_BUDGET',
          meshName3D(mesh) + ' vertex stride ' + buffer.arrayStride + ' exceeds ' + stride
        );
      for (const attribute of buffer.attributes)
        if (typeof maxVertexAttributes === 'number' && attribute.shaderLocation >= maxVertexAttributes)
          throw new World3DError(
            'WORLD3D_BUDGET',
            meshName3D(mesh) +
              ' vertex location ' +
              attribute.shaderLocation +
              ' requires maxVertexAttributes above ' +
              attribute.shaderLocation
          );
    }
    let module = this.#modules.get(featureKey);
    if (!module) {
      // Async pipeline creation reports shader validation to the caller. Never leave a scope open across a yield.
      const scoped = (background || track !== undefined) && typeof device.pushErrorScope === 'function';
      if (scoped) device.pushErrorScope('validation');
      try {
        module = device.createShaderModule({ code: buildMaterialWgsl3D(features), label: featureKey });
      } finally {
        if (scoped) Promise.resolve(device.popErrorScope()).catch(() => undefined);
      }
      this.#modules.set(featureKey, module);
    }
    const blendState: GPUBlendState | undefined =
      blend === 'off'
        ? undefined
        : blend === 'additive'
          ? { color: { srcFactor: 'src-alpha', dstFactor: 'one' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } }
          : blend === 'multiply'
            ? { color: { srcFactor: 'dst', dstFactor: 'zero' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } }
            : blend === 'premultiplied'
              ? {
                  color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
                  alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }
                }
              : {
                  color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
                  alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }
                };
    const needsFragment =
      !depthOnly ||
      mixed ||
      features.alphaMask ||
      features.alphaBlend ||
      features.depthHook === true ||
      hasSlot3D(features, 'depth');
    const filled = topology === 'triangle-list';
    const descriptor: GPURenderPipelineDescriptor = {
      label: key,
      layout:
        extended || bindings
          ? this.extended().pipeline(
              {
                frame: depthOnly ? this.#depthFrameLayout : this.#frameLayout,
                material: this.#materialLayout,
                object: features.manyMorphs ? this.wideObjects().layout : this.#objectLayout,
                draw: this.#skinLayout
              },
              depthOnly,
              extended,
              bindings,
              data.length,
              features.manyMorphs
            )
          : features.manyMorphs
            ? this.wideObjects().pipeline(depthOnly)
            : depthOnly
              ? this.#depthPipelineLayout
              : this.#pipelineLayout,
      vertex: { module, entryPoint: 'vertexMain', buffers: inputs.buffers },
      primitive: {
        topology,
        cullMode: cull,
        frontFace: mirrored ? 'cw' : 'ccw',
        ...(strip ? { stripIndexFormat: strip } : {})
      },
      depthStencil: {
        format: depthOnly ? SHADOW_FORMAT : DEPTH_FORMAT,
        depthWriteEnabled: depthWrite,
        depthCompare: material.depthTest || shadow ? 'less-equal' : 'always',
        // Depth bias applies to filled triangles only.
        ...(filled && shadow ? { depthBias: 2, depthBiasSlopeScale: 1.5 } : {}),
        ...(filled && !shadow && material.polygonOffset
          ? { depthBias: Math.round(material.polygonOffset[1]), depthBiasSlopeScale: material.polygonOffset[0] }
          : {})
      },
      multisample: {
        count: this.passSamples(kind),
        ...(features.alphaToCoverage === true ? { alphaToCoverageEnabled: true } : {})
      },
      ...(needsFragment
        ? {
            fragment: {
              module,
              entryPoint: 'fragmentMain',
              targets: depthOnly
                ? []
                : [
                    { format: this.colorFormat(kind), ...(blendState ? { blend: blendState } : {}) },
                    ...this.outputTargets(passOutputs, features.outputs ?? 0)
                  ]
            }
          }
        : {})
    };
    if (background || track) {
      const job = this.compilePipeline(key, descriptor, background);
      track?.(job);
      return { key, pipeline: undefined, streams };
    }
    pipeline = device.createRenderPipeline(descriptor);
    this.#pipelines.set(key, pipeline);
    return { key, pipeline, streams };
  }

  // ---- drawing -----------------------------------------------------------------
  /** `face`: 1 for lines and points, which have one side, and -1 where every instance or bone mirrors. */
  private writeObject(
    mesh: Mesh3D,
    gpu: GeometryGpu,
    skinned: boolean,
    turn: TangentTurn3D,
    face: number,
    sign: number,
    // The features of a draw that writes how far it moved.
    moving: ShaderFeatures3D | undefined,
    wide: boolean
  ): number {
    const index = this.#objectCount,
      o = index * (OBJECT_BLOCK_BYTES_3D / 4),
      floats = this.#objectFloats,
      ints = this.#objectInts;
    this.#objectCount += wide ? 2 : 1;
    if (skinned) {
      floats.set(IDENTITY4, o);
      floats.set(mesh.bindMatrix, o + 28);
    } else {
      const place = placeOf3D(mesh);
      floats.set(place, o);
      const normal = placedNormal3D(this.#scratch9, place, sign);
      for (let column = 0; column < 3; column++) {
        floats[o + 16 + column * 4] = normal[column * 3]!;
        floats[o + 17 + column * 4] = normal[column * 3 + 1]!;
        floats[o + 18 + column * 4] = normal[column * 3 + 2]!;
      }
      // Without a skin the bind matrix has no reader but this one.
      if (moving) floats.set(this.#history!.motion.previous(mesh), o + 28);
    }
    if (gpu.morph) {
      writeObjectMorph3D(mesh, gpu, floats, ints, o);
    } else ints[o + 46] = 0;
    if (moving) ints[o + 47] = this.previousOffset(mesh, moving, o);
    floats[o + 19] = turn.red ? -1 : 1;
    floats[o + 23] = turn.green ? -1 : 1;
    floats[o + 27] = face;
    return index * OBJECT_BLOCK_BYTES_3D;
  }
  // Pass-local memo of the last bound state; consecutive draws that share it skip the redundant calls.
  #boundPipeline: GPURenderPipeline | undefined;
  #boundMaterial: GPUBindGroup | undefined;
  #boundSkin: GPUBindGroup | undefined;
  #boundVertices: unknown;
  #boundIndex: GPUBuffer | undefined;
  #boundFrame: GPUBindGroup | undefined;
  /** Group 0 of the pass being encoded. */
  #passFrame: FrameBinding3D | undefined;
  #grabbed = false;
  private resetPassState(): void {
    this.#boundPipeline = undefined;
    this.#boundMaterial = undefined;
    this.#boundSkin = undefined;
    this.#boundVertices = undefined;
    this.#boundIndex = undefined;
    this.#boundFrame = undefined;
  }
  private draw(
    pass: GPURenderPassEncoder,
    item: RenderItem3D,
    kind: PassKind,
    frameFlags: { fog: boolean; environment: boolean }
  ): void {
    const { mesh, geometry, material } = item,
      frame = this.#list.frame;
    requireDrawRange3D(item);
    const gpu = this.geometry(geometry);
    if (!gpu.position) return;
    const instanced = mesh.isInstanced;
    // The same number sized the instance upload, so the draw never reads past the stream.
    const instances = instanced ? drawnInstances3D(mesh as InstancedMesh3D) : 1;
    const wide = gpu.morph !== undefined && manyMorphs3D(mesh, geometry);
    if (instances <= 0 || this.#objectCount + (wide ? 2 : 1) > this.#objectCapacity) return;
    const surfaces = this.surfaceStreams(geometry, gpu, this.surfaceBudget(mesh, gpu, instanced));
    const skinned = mesh.skeleton !== undefined && gpu.skin !== undefined;
    // Shadow maps draw both faces, and the members of a folded batch never mirror.
    const winding =
      kind !== 'depth' &&
      (instanced || skinned) &&
      !(mesh instanceof AutoBatchMesh3D) &&
      showsOneSide3D(material, geometry.topology)
        ? windingOf3D(mesh, skinned)
        : KEEPS_WINDING_3D;
    // The bones place a skin, and a billboard is laid out facing the camera, whatever the matrix of the mesh mirrors.
    const sign = skinned ? 1 : windingSign3D(mesh, placeOf3D(mesh));
    const mirrored = (!(material.billboard && !material.screenSpace) && sign < 0) !== (winding === TURNS_WINDING_3D);
    const wire = material.wireframe && kind !== 'depth' && geometry.topology === 'triangles';
    // Everything that selects a pipeline besides the material and geometry themselves,
    // packed into one number so the common case is a single map lookup.
    const bits =
      (kind === 'canvas'
        ? 0
        : kind === 'target'
          ? 1
          : kind === 'depth'
            ? 2
            : kind === 'hdr'
              ? 3
              : kind === 'hdr-msaa'
                ? 65539
                : kind === 'canvas-single'
                  ? 65537
                  : 65536) |
      (wire ? 4 : 0) |
      (mirrored ? 8 : 0) |
      (instanced ? 16 : 0) |
      (instanced && (mesh as InstancedMesh3D).instanceColors ? 32 : 0) |
      (mesh.skeleton ? 64 : 0) |
      (mesh.receiveShadow && this.#shadowCount > 0 ? 128 : 0) |
      (frameFlags.fog ? 256 : 0) |
      (frameFlags.environment ? 512 : 0) |
      (this.#frameToneMapping !== 'none' ? 1024 : 0) |
      (instanced && (mesh as InstancedMesh3D).instanceColorSize === 4 ? 2048 : 0) |
      (material.side === 'double' ? 4096 : material.side === 'back' ? 8192 : 0) |
      (mesh instanceof SkinnedInstancedMesh3D ? 16384 : 0) |
      (mesh instanceof GpuParticles3D ? 32768 : 0);
    const table = this.#selection.variants;
    let cache = table.get(material);
    // The pipeline key includes both bias values. A presence bit alone aliases different offsets.
    const slope = material.polygonOffset?.[0],
      bias = material.polygonOffset?.[1],
      program = material.extension?.program,
      pictures = customTextures3D(material.shader);
    if (
      !cache ||
      cache.version !== material.version ||
      cache.slope !== slope ||
      cache.bias !== bias ||
      cache.program !== program ||
      cache.pictures !== pictures
    )
      table.set(material, (cache = { version: material.version, slope, bias, program, pictures, variants: new Map() }));
    // Material fields that select shader features or pipeline state. They are read every
    // draw so plain assignments (a new map, another blend mode) need no touch().
    const map = material.map;
    const surface =
      (map ? 1 : 0) |
      (map?.source instanceof RenderTarget3D ? 2 : 0) |
      (material.normalMap ? 4 : 0) |
      (material.metallicRoughnessMap ? 8 : 0) |
      (material.occlusionMap ? 16 : 0) |
      (material.emissiveMap ? 32 : 0) |
      (material.alphaMode === 'mask' ? 64 : material.alphaMode === 'blend' ? 128 : 0) |
      (material.blending === 'premultiplied'
        ? 256
        : material.blending === 'additive'
          ? 32768
          : material.blending === 'multiply'
            ? 65536
            : 0) |
      (material.flatShading ? 512 : 0) |
      (material.vertexColors ? 1024 : 0) |
      (material.billboard ? 2048 : 0) |
      (material.screenSpace ? 4096 : 0) |
      (material.depthTest ? 8192 : 0) |
      (material.depthWrite ? 16384 : 0) |
      (material.fog ? 131072 : 0) |
      (material.toneMapped ? 262144 : 0) |
      (material.polygonOffset ? 524288 : 0) |
      (material.occlusionMap?.channel === 1 ? 1048576 : 0) |
      (material.emissiveMap?.channel === 1 ? 2097152 : 0) |
      (material.lightMap ? 4194304 : 0) |
      (material.lightMap?.channel === 1 ? 8388608 : 0) |
      (material.reflectionMap ? 16777216 : 0) |
      (material.softness > 0 && this.#softDepth ? 33554432 : 0) |
      (material.splat ? 67108864 : 0) |
      (material.transmission > 0 && this.#grabbed && material.shading === 'standard' ? 134217728 : 0);
    // Rare enough to stand apart: maps drawn before, parts that turn both ways and two-channel normals. 45 bits are
    // taken below them, and these eight fill what a number holds exactly.
    const rare =
      targetSlots3D(material) | (winding === MIXED_WINDING_3D ? 64 : 0) | (twoChannelNormal3D(material) ? 128 : 0);
    const variantKey = rare * 35184372088832 + surface * 131072 + bits;
    // The key is full, and three kinds of draw need places of their own beside a plain mesh of the same model and
    // material: many morph targets, and a mass whole and fading. They are the numbers below 0, three for a geometry.
    const place = item.mass ? -3 * geometry.id - 1 - (item.massPart! & 1) : wide ? -3 * geometry.id : geometry.id;
    let byGeometry = cache.variants.get(place);
    if (!byGeometry) cache.variants.set(place, (byGeometry = new Map()));
    let variant = byGeometry.get(variantKey);
    // The 53-bit variant key is full. A secondary view must never reuse a main-view ray program.
    if (variant && !variant.features.depthOnly) {
      const binding = liveBinding3D(material, this.#rayCamera, this.#list.directionalLights[0]);
      if (
        !!variant.features.rayWater !== (binding?.kind === 'water') ||
        !!variant.features.rayShadow !== (binding?.kind === 'shadow' && mesh.receiveShadow)
      )
        variant = undefined;
    }
    // The selected primitive and strip index format can change independently of attribute layout.
    const strip = stripIndexFormat(geometry, gpu);
    if (
      !variant ||
      variant.layoutVersion !== gpu.inputVersion ||
      variant.topology !== geometry.topology ||
      variant.strip !== strip
    ) {
      const built = this.features(item, gpu, kind, frameFlags, winding);
      const made = this.pipeline(built, item, gpu, surfaces, kind, mirrored, wire);
      // Until the hook's depth pipeline is made, the same vertex inputs are drawn without the hook.
      variant = {
        features: built,
        pipeline:
          made.pipeline ??
          this.pipeline(withoutDepthHook3D(built), item, gpu, surfaces, kind, mirrored, wire).pipeline!,
        topology: geometry.topology,
        strip,
        layoutVersion: gpu.inputVersion,
        streams: made.streams,
        upgrade: made.pipeline ? undefined : made.key,
        data: built.extensions ? this.dataNames(built) : NO_NAMES
      };
      byGeometry.set(variantKey, variant);
    } else if (variant.upgrade !== undefined) {
      const ready = this.#pipelines.get(variant.upgrade);
      if (ready) {
        variant.pipeline = ready;
        variant.upgrade = undefined;
      } else if (this.#pendingPipelines.get(variant.upgrade) === 'refused') variant.upgrade = undefined;
    }
    const features = variant.features;
    if (variant.pipeline !== this.#boundPipeline) {
      pass.setPipeline(variant.pipeline);
      this.#boundPipeline = variant.pipeline;
    }
    const passFrame = this.#passFrame!;
    let frameGroup = passFrame.group;
    if (features.extensions !== undefined) {
      this.frameExtBuffer();
      frameGroup = this.extended().frame(passFrame);
    }
    if (frameGroup !== this.#boundFrame) {
      pass.setBindGroup(0, frameGroup);
      this.#boundFrame = frameGroup;
    }
    const materialGroup = this.material(material);
    if (materialGroup !== this.#boundMaterial) {
      pass.setBindGroup(1, materialGroup);
      this.#boundMaterial = materialGroup;
    }
    // Baked instances are drawn without the tangents of their geometry.
    const turn = features.normalMap && !features.tangent ? tangentsTurn3D(geometry, material.map) : NO_TURN3D;
    pass.setBindGroup(2, wide ? this.wideObjects().group(this.#objectBuffer) : this.#objectGroup, [
      this.writeObject(
        mesh,
        gpu,
        features.skinning,
        turn,
        drawnFace3D(mirrored, wire || geometry.topology !== 'triangles'),
        sign,
        ((features.outputs ?? 0) & SCENE_OUTPUTS_3D.velocity) !== 0 ? features : undefined,
        wide
      )
    ]);
    if (!item.mass) this.bindDraw(pass, this.skin(mesh, gpu, features.skinning, frame, variant.data));
    // Vertex bindings depend on the geometry and on which streams this variant reads.
    if (instanced || this.#boundVertices !== variant || this.#boundPipeline !== variant.pipeline) {
      const streams = variant.streams;
      for (let slot = 0; slot < streams.length; slot++) {
        const stream = streams[slot];
        pass.setVertexBuffer(
          slot,
          stream === 'position'
            ? gpu.position.gpu!.buffer
            : typeof stream === 'number'
              ? surfaces[stream]!.gpu!.buffer
              : stream === 'skin'
                ? gpu.skin!.gpu!.buffer
                : this.instances(mesh as InstancedMesh3D, frame).gpu!.buffer
        );
      }
      this.#boundVertices = instanced ? undefined : variant;
      this.#boundIndex = undefined;
    }
    if (item.mass) this.drawMass(pass, item, item.mass, gpu, variant.data, wire, kind);
    else if (wire) {
      // Wireframe draws the whole geometry: its edge list is not split by groups.
      const lines = this.wireframe(geometry, gpu);
      pass.setIndexBuffer(lines.buffer, 'uint32');
      pass.drawIndexed(lines.count, instances);
      this.#boundIndex = undefined;
    } else if (gpu.index) {
      if (gpu.index.buffer !== this.#boundIndex) {
        pass.setIndexBuffer(gpu.index.buffer, gpu.index.format);
        this.#boundIndex = gpu.index.buffer;
      }
      pass.drawIndexed(item.count, instances, item.start);
    } else pass.draw(item.count, instances, item.start);
    if (item.mass) return;
    if (this.#metrics.current)
      this.#metrics.record(!wire && geometry.topology === 'triangles' ? Math.floor(item.count / 3) * instances : 0);
    if (kind !== 'depth' && kind !== 'scene-depth') {
      this.info.drawCalls++;
      if (!wire && geometry.topology === 'triangles') this.info.triangles += (item.count / 3) * instances;
    }
  }
  private bindDraw(pass: GPURenderPassEncoder, group: GPUBindGroup): void {
    if (group === this.#boundSkin) return;
    pass.setBindGroup(3, group);
    this.#boundSkin = group;
  }
  /** One draw for each run of rows: first those among all the rows, then the ones picked for the view. */
  private drawMass(
    pass: GPURenderPassEncoder,
    { mesh, geometry, start, count, massPart }: RenderItem3D,
    { ranges, starts }: MassView3D,
    gpu: GeometryGpu,
    data: readonly string[],
    wire: boolean,
    kind: PassKind
  ): void {
    const { frame } = this.#list,
      lines = wire ? this.wireframe(geometry, gpu) : undefined,
      triangles = !wire && geometry.topology === 'triangles' ? count / 3 : 0,
      shown = kind !== 'depth' && kind !== 'scene-depth';
    if (shown && this.#view?.main) this.#extensionReport.set('mass', 'active');
    if (lines) {
      pass.setIndexBuffer(lines.buffer, 'uint32');
      this.#boundIndex = undefined;
    } else if (gpu.index && gpu.index.buffer !== this.#boundIndex) {
      pass.setIndexBuffer(gpu.index.buffer, gpu.index.format);
      this.#boundIndex = gpu.index.buffer;
    }
    let bound = -1;
    for (let i = starts[massPart!]!; i < starts[massPart! + 1]!; i++) {
      const at = i * MASS_RANGE_STRIDE_3D,
        picked = ranges[at + 2]!,
        first = ranges[at + 3]!,
        rows = ranges[at + 4]!;
      if (picked !== bound) this.bindDraw(pass, this.skin(mesh, gpu, false, frame, data, picked === 1));
      bound = picked;
      if (lines) pass.drawIndexed(lines.count, rows, 0, 0, first);
      else if (gpu.index) pass.drawIndexed(count, rows, start, 0, first);
      else pass.draw(count, rows, start, first);
      if (this.#metrics.current) this.#metrics.record(Math.floor(triangles) * rows);
      if (shown) {
        this.info.drawCalls++;
        this.info.triangles += triangles * rows;
      }
    }
  }
  private readonly depthItem: RenderItem3D = {
    mesh: undefined as unknown as Mesh3D,
    geometry: undefined as unknown as Geometry3D,
    material: undefined as unknown as Material3D,
    start: 0,
    count: 0,
    depth: 0
  };
  /** Apart from `drawDepth`, whose every call would otherwise make room for what the callback here holds on to. */
  private drawMassDepth(
    pass: GPURenderPassEncoder,
    mesh: MassInstances3D,
    slot: number,
    flags: { fog: boolean; environment: boolean }
  ): void {
    const mass = massSource3D(mesh).view(slot + 1),
      of = { ...this.depthItem, mesh, mass, massPart: 0 };
    eachMassDraw3D(mesh, mass, (geometry, material, start, count, massPart) => {
      if (geometry.topology === 'triangles' && material.visible && !material.isDisposed && !material.billboard)
        this.draw(pass, Object.assign(of, { geometry, material, start, count, massPart }), 'depth', flags);
    });
  }
  private drawDepth(pass: GPURenderPassEncoder, mesh: Mesh3D, slot: number): void {
    const geometry = mesh.geometry,
      item = this.depthItem,
      groups = geometry.groups,
      flags = { fog: false, environment: false };
    if (isMass3D(mesh)) return this.drawMassDepth(pass, mesh, slot, flags);
    if (geometry.topology !== 'triangles') return;
    item.mesh = mesh;
    item.geometry = geometry;
    if (Array.isArray(mesh.material) && groups.length > 0) {
      for (const group of groups) {
        item.material = mesh.materialAt(group.materialIndex);
        item.start = group.start;
        item.count = group.count;
        if (item.material.visible && !item.material.isDisposed && !item.material.billboard)
          this.draw(pass, item, 'depth', flags);
      }
    } else {
      item.material = mesh.materialAt(0);
      item.start = 0;
      item.count = geometry.drawCount;
      if (item.material.visible && !item.material.isDisposed && !item.material.billboard)
        this.draw(pass, item, 'depth', flags);
    }
  }
  private ensureShadowAtlas(enabled: boolean): GPUTextureView {
    // A comparison binding is required even when the pass draws no shadows. Allocate
    // the full atlas lazily, then keep it across alternating mirror and main views.
    if (!this.#shadowTexture || (enabled && this.#smallShadowAtlas)) {
      const size = enabled ? this.#shadowAtlasSize : 1;
      const { texture, view } = this.#memory.prepare(() => {
        const texture = this.#memory.texture(this.device, 'shadows', {
          size: [size, size],
          format: SHADOW_FORMAT,
          usage: TEXTURE_USAGE.RENDER_ATTACHMENT | TEXTURE_USAGE.TEXTURE_BINDING
        });
        return { texture, view: texture.createView() };
      });
      this.#memory.destroy(this.#shadowTexture);
      this.#shadowTexture = texture;
      this.#shadowView = view;
      this.#smallShadowAtlas = !enabled;
    }
    return this.#shadowView!;
  }
  private canvasAttachments(texture: GPUTexture): { color: GPUTextureView | undefined; depth: GPUTextureView } {
    const key = texture.width + 'x' + texture.height;
    if (key !== this.#canvasKey || !this.#canvasDepth) {
      // Retire the old canvas size first to avoid holding two full sets of MSAA attachments.
      this.#memory.destroy(this.#canvasDepth);
      this.#memory.destroy(this.#canvasColor);
      this.#canvasDepth = undefined;
      this.#canvasColor = undefined;
      this.#canvasKey = '';
      const { depth, color } = this.#memory.prepare(() => {
        const attachment = (format: GPUTextureFormat) =>
          this.#memory.texture(this.device, 'canvas', {
            size: [texture.width, texture.height],
            format,
            sampleCount: this.#sampleCount,
            usage: TEXTURE_USAGE.RENDER_ATTACHMENT
          });
        return { depth: attachment(DEPTH_FORMAT), color: this.#sampleCount > 1 ? attachment(this.#format) : undefined };
      });
      this.#canvasDepth = depth;
      this.#canvasColor = color;
      this.#canvasKey = key;
    }
    return { color: this.#canvasColor?.createView(), depth: this.#canvasDepth.createView() };
  }
  /** Multisampled storage for a post-processed scene of this size, or undefined where its format has none. */
  private multisample(
    width: number,
    height: number
  ): { colorView: GPUTextureView; depthView: GPUTextureView; samples: number } | undefined {
    const samples = multisampleCount3D(HDR_FORMAT);
    if (samples < 2) return undefined;
    const current = this.#multisample;
    if (current && current.color.width === width && current.color.height === height && current.samples === samples)
      return current;
    this.releaseMultisample();
    this.#multisample = this.#memory.prepare(() => {
      const color = this.#memory.texture(this.device, 'post', {
        size: [width, height],
        format: HDR_FORMAT,
        sampleCount: samples,
        usage: TEXTURE_USAGE.RENDER_ATTACHMENT
      });
      const depth = this.#memory.texture(this.device, 'post', {
        size: [width, height],
        format: DEPTH_FORMAT,
        sampleCount: samples,
        usage: TEXTURE_USAGE.RENDER_ATTACHMENT | TEXTURE_USAGE.TEXTURE_BINDING
      });
      return { color, depth, colorView: color.createView(), depthView: depth.createView(), samples };
    });
    return this.#multisample;
  }
  private releaseMultisample(): void {
    this.#memory.park(this.#multisample?.color);
    this.#memory.park(this.#multisample?.depth);
    this.#multisample = undefined;
  }
  private describeDepthResolve(): [GPUBindGroupLayout, GPURenderPipelineDescriptor] {
    const { device } = this,
      layout = device.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: SHADER_STAGE.FRAGMENT, texture: { sampleType: 'depth', multisampled: true } }
        ]
      }),
      module = device.createShaderModule({ code: DEPTH_RESOLVE_WGSL_3D, label: 'depth resolve' });
    return [
      layout,
      {
        label: 'depth resolve',
        layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
        vertex: { module, entryPoint: 'vertexMain' },
        fragment: { module, entryPoint: 'fragmentMain', targets: [] },
        primitive: { topology: 'triangle-list' },
        depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'always' }
      }
    ];
  }
  /** Write the first sample of each pixel of a multisampled depth image into a single-sampled depth attachment. */
  private resolveDepth(
    encoder: GPUCommandEncoder,
    source: GPUTextureView,
    into: GPUTextureView,
    width: number,
    height: number
  ): void {
    const device = this.device;
    if (!this.#depthResolve) {
      const [layout, descriptor] = this.describeDepthResolve();
      this.#depthResolve = {
        layout,
        source: undefined,
        group: undefined,
        pipeline: device.createRenderPipeline(descriptor)
      };
    }
    const pass = this.#metrics.begin(
      encoder,
      {
        colorAttachments: [],
        depthStencilAttachment: { view: into, depthLoadOp: 'clear', depthClearValue: 1, depthStoreOp: 'store' }
      },
      'depth-resolve',
      width,
      height,
      'depth-resolve'
    );
    const resolve = this.#depthResolve;
    if (resolve.source !== source) {
      resolve.source = source;
      resolve.group = device.createBindGroup({ layout: resolve.layout, entries: [{ binding: 0, resource: source }] });
    }
    pass.setPipeline(resolve.pipeline);
    pass.setBindGroup(0, resolve.group!);
    pass.draw(3);
    this.#metrics.end(pass, true);
    this.resetPassState();
  }
  /** Whether a hook of a shader cuts holes. Asked of every item of a frame, so the sources are searched only once. */
  private hookCuts(shader: CustomShader3D): boolean {
    const { wgsl, wgslNormal } = shader;
    let known = this.#hookCuts.get(shader);
    if (!known || known.wgsl !== wgsl || known.wgslNormal !== wgslNormal)
      this.#hookCuts.set(
        shader,
        (known = { wgsl, wgslNormal, cuts: hookDiscards3D(wgsl) || hookDiscards3D(wgslNormal) })
      );
    return known.cuts;
  }
  /** Whether the scene gives an item the depth the pass before it would: see SceneDepthPlan3D. */
  private readonly drawsItsDepth = (item: RenderItem3D): boolean => {
    const { shader } = item.material;
    if (!coversAlike3D(item) || (shader && this.hookCuts(shader))) return false;
    return (
      (!item.material.extension && this.#selection.extensions.length === 0) ||
      extensionsCutAlike3D(item, this.#selection.extensions)
    );
  };
  /**
   * Take the depth of what the scene has drawn so far for its soft surfaces, and add what the scene leaves out or
   * draws after it.
   */
  private copySceneDepth(
    encoder: GPUCommandEncoder,
    source: GPUTextureView,
    width: number,
    height: number,
    list: RenderList3D
  ): void {
    const device = this.device,
      depth = this.#sceneDepth!;
    let copy = this.#depthCopy;
    if (!copy || copy.source !== source) {
      const layout =
        copy?.layout ??
        device.createBindGroupLayout({
          entries: [{ binding: 0, visibility: SHADER_STAGE.FRAGMENT, texture: { sampleType: 'depth' } }]
        });
      let pipeline = copy?.pipeline;
      if (!pipeline) {
        const module = device.createShaderModule({ code: POST_DEPTH_COPY_WGSL_3D, label: 'depth copy' });
        pipeline = device.createRenderPipeline({
          label: 'depth copy',
          layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
          vertex: { module, entryPoint: 'vertexMain' },
          fragment: { module, entryPoint: 'fragmentMain', targets: [] },
          primitive: { topology: 'triangle-list' },
          depthStencil: { format: SHADOW_FORMAT, depthWriteEnabled: true, depthCompare: 'always' }
        });
      }
      copy = this.#depthCopy = {
        layout,
        pipeline,
        source,
        group: device.createBindGroup({ layout, entries: [{ binding: 0, resource: source }] })
      };
    }
    const pass = this.#metrics.begin(
      encoder,
      {
        colorAttachments: [],
        depthStencilAttachment: { view: depth.view, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' }
      },
      'depth-prepass',
      width,
      height,
      'depth-prepass',
      undefined,
      'copy'
    );
    pass.setPipeline(copy.pipeline);
    pass.setBindGroup(0, copy.group);
    pass.draw(3);
    this.#metrics.record(1);
    if (this.sceneDepthPlan.patched) {
      const { roles } = this.sceneDepthPlan,
        none = { fog: false, environment: false };
      this.resetPassState();
      this.bindFrame(pass, depth.frame);
      for (let i = 0; i < roles.length; i++)
        if (roles[i]! & PATCH_3D) this.draw(pass, list.opaque[i]!, 'scene-depth', none);
    }
    this.#metrics.end(pass);
  }
  /** The frame's group with the depth of the scene in place of an image of its own. */
  private sharedFrame(depth: GPUTextureView): FrameBinding3D {
    const of = this.#frame!;
    if (this.#sharedFrame?.of !== of || this.#sharedFrame.depth !== depth) {
      const entries = of.entries.map(entry => (entry.binding === 7 ? { binding: 7, resource: depth } : entry));
      const group = this.device.createBindGroup({ layout: this.#frameLayout, entries });
      this.#sharedFrame = { depth, of, frame: { entries, group, depth: false } };
    }
    return this.#sharedFrame.frame;
  }
  private colorFormat(kind: PassKind): GPUTextureFormat {
    return kind === 'target' ? TARGET_FORMAT : kind === 'hdr' || kind === 'hdr-msaa' ? HDR_FORMAT : this.#format;
  }
  /** Samples per pixel of a pass of this kind. */
  private passSamples(kind: PassKind): number {
    return kind === 'canvas' ? this.#sampleCount : kind === 'hdr-msaa' ? multisampleCount3D(HDR_FORMAT) : 1;
  }
  private skyboxPipeline(key: string, kind: PassKind, outputs: number): GPURenderPipelineDescriptor {
    const { device } = this;
    this.#skyLayout ??= device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: SHADER_STAGE.VERTEX | SHADER_STAGE.FRAGMENT, buffer: {} },
        { binding: 1, visibility: SHADER_STAGE.FRAGMENT, texture: { viewDimension: 'cube' } },
        { binding: 2, visibility: SHADER_STAGE.FRAGMENT, sampler: {} }
      ]
    });
    const module = device.createShaderModule({ code: SKYBOX_WGSL_3D, label: 'skybox' });
    return {
      label: key,
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.#skyLayout] }),
      vertex: { module, entryPoint: 'vertexMain' },
      fragment: {
        module,
        entryPoint: 'fragmentMain',
        targets: [{ format: this.colorFormat(kind) }, ...this.outputTargets(outputs, 0)]
      },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'less-equal' },
      multisample: { count: this.passSamples(kind) }
    };
  }
  private drawSkybox(
    pass: GPURenderPassEncoder,
    texture: CubeTexture3D,
    intensity: number,
    camera: Camera3D,
    kind: PassKind
  ): void {
    const device = this.device,
      { outputs } = this.#selection,
      key = skyboxKey(kind, outputs);
    // The frame begins with the matrix its surfaces are drawn with, moved by the jitter of the samples if there is one.
    if (!mat4Invert(this.#scratch16, this.#frameData)) return;
    let pipeline = this.#pipelines.get(key);
    if (!pipeline)
      this.#pipelines.set(key, (pipeline = device.createRenderPipeline(this.skyboxPipeline(key, kind, outputs))));
    this.#skyBuffer ??= this.#memory.buffer(device, 'internal', {
      size: 80,
      usage: BUFFER_USAGE.UNIFORM | BUFFER_USAGE.COPY_DST
    });
    const data = new Float32Array(20);
    data.set(this.#scratch16);
    data[16] = intensity;
    data[17] = kind === 'canvas' ? 0 : 1;
    data[18] = this.exposure;
    data[19] = this.#frameToneMapping === 'aces' ? 2 : this.#frameToneMapping === 'reinhard' ? 1 : 0;
    device.queue.writeBuffer(this.#skyBuffer, 0, data);
    const cube = this.textureCube(texture),
      groupKey = texture.id + ':' + texture.version;
    if (!this.#skyGroup || this.#skyGroup.key !== groupKey) {
      this.#skyGroup = {
        key: groupKey,
        group: device.createBindGroup({
          layout: this.#skyLayout!,
          entries: [
            { binding: 0, resource: { buffer: this.#skyBuffer } },
            { binding: 1, resource: cube.view },
            { binding: 2, resource: cube.sampler }
          ]
        })
      };
    }
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, this.#skyGroup.group);
    pass.draw(3);
    this.#metrics.record(1);
    this.info.drawCalls++;
  }

  /**
   * Draw one frame to the canvas, or into `target` when given. Returns false
   * when the device is lost and nothing was drawn.
   */
  /**
   * Draw runs of plain meshes that share a geometry and a material as one
   * instanced draw each, in the main view and in shadow maps. On by default;
   * the meshes themselves are untouched.
   */
  /** Point lights past the eight nearest are lit by screen tile, up to 256; false drops them instead. */
  get tiledLights(): boolean {
    return this.#list.tiledLights;
  }
  set tiledLights(value: boolean) {
    this.#list.tiledLights = Boolean(value);
  }
  get autoInstancing(): boolean {
    return this.#list.autoInstanceThreshold > 1;
  }
  set autoInstancing(value: boolean) {
    this.#list.autoInstanceThreshold = value ? 8 : 0;
  }
  /**
   * Measure synchronous renderer calls. GPU timestamps are opt-in and never stall the draw.
   * gpuPassLimit is the maximum number of timed passes in this capture, 1 to 256, default 64.
   */
  measureFrame(
    draw: () => void,
    options?: { readonly gpuTiming?: boolean; readonly gpuPassLimit?: number }
  ): WebGPUFrameMetrics3D {
    if (this.#disposed) throw new World3DError('WORLD3D_DISPOSED', 'renderer');
    return this.#metrics.capture(this.device, this.#lost, draw, options?.gpuTiming === true, options?.gpuPassLimit);
  }

  /** Publish completed readbacks without waiting. Starting another measurement also polls. */
  pollFrameTimings(): void {
    this.#metrics.poll();
  }

  render(scene: Scene3D, camera: Camera3D, target?: RenderTarget3D): boolean {
    // The mask and HDR scene belong to the outer view. Count its CPU time only once.
    if (this.#inPost) return this.renderView(scene, camera, target);
    if (!this.#lost && !this.#disposed)
      for (const extension of this.sceneExtensions) extension.before?.(scene, this.drawOwnView);
    return this.renderMeasuredView(scene, camera, target);
  }
  /** A view that an extension draws for itself. `#inPost` keeps it from the chain, and from asking for more of them. */
  private readonly drawOwnView: DrawOwnView3D = (scene, camera, target) => {
    const { viewport, autoClear, exposure } = this;
    this.#inPost = true;
    this.viewport = undefined;
    this.autoClear = true;
    this.exposure = 1;
    try {
      return this.renderMeasuredView(scene, camera, target) ? this.target(target).colorView : undefined;
    } finally {
      this.#inPost = false;
      this.viewport = viewport;
      this.autoClear = autoClear;
      this.exposure = exposure;
    }
  };

  private renderMeasuredView(
    scene: Scene3D,
    camera: Camera3D,
    target?: RenderTarget3D,
    reflection?: PlanarReflectionPass3D
  ): boolean {
    const frame = this.#metrics.current;
    if (!frame) return this.renderView(scene, camera, target, reflection);
    frame.view = reflection ? 'reflection' : target ? 'offscreen' : 'main';
    frame.viewIndex++;
    const start = performance.now();
    try {
      const rendered = this.renderView(scene, camera, target, reflection);
      if (rendered && reflection) frame.reflections.rendered++;
      return rendered;
    } finally {
      frame.cpuMs += performance.now() - start;
    }
  }

  /** Draw the mirror directly with its own output, shadows and object selection. */
  renderReflectionPass(scene: Scene3D, camera: Camera3D, pass: PlanarReflectionPass3D): boolean {
    return this.renderMeasuredView(scene, camera, pass.target, pass);
  }

  /** The retained mirror image must still belong to the live WebGPU device. */
  reuseReflection(target: RenderTarget3D): boolean {
    const valid = !this.#disposed && !this.#lost && this.#targets.get(target)?.version === target.version;
    const frame = this.#metrics.current;
    if (valid && frame) frame.reflections.reused++;
    return valid;
  }

  private renderView(
    scene: Scene3D,
    camera: Camera3D,
    target: RenderTarget3D | undefined,
    reflection?: PlanarReflectionPass3D
  ): boolean {
    if (this.#disposed) throw new World3DError('WORLD3D_DISPOSED', 'renderer');
    if (this.#lost) return false;
    if (target) invalidateReflection3D(target);
    if (!reflection && this.postProcess.enabled && !this.#inPost) return this.renderPost(scene, camera, target);
    const device = this.device,
      list = this.#list,
      info = this.info,
      kind: PassKind = target
        ? target.format !== 'rgba16f'
          ? 'target'
          : this.#multisampling && target === this.#post?.scene
            ? 'hdr-msaa'
            : 'hdr'
        : 'canvas';
    if (target?.isDisposed) throw new World3DError('WORLD3D_DISPOSED', 'render target');
    // Draws that wait for the post chain are gathered for it rather than drawn into its scene.
    const after = this.#afterPost;
    this.#afterPost = undefined;
    // Material bind groups are made once a frame, for its shadow, depth and color passes alike.
    this.#drawing = target;
    this.#frameToneMapping = outputToneMapping3D(
      viewToneMapping3D(this.toneMapping, this.postProcess.enabled, reflection),
      target
    );
    // An outline mask skips shadows locally, leaving the game's shadow setting untouched.
    const outlineMask = target !== undefined && target === this.#post?.mask;
    const drawShadows = !outlineMask && this.shadowsEnabled && (reflection?.shadows ?? true);
    setDetailTier3D(list, detailTier3D(this));
    this.beginView(scene, camera, target, reflection !== undefined, outlineMask);
    list.build(scene, camera, reflection, drawShadows);
    const mainView = !reflection && (!target || target === this.#post?.scene);
    this.#rayCamera = mainView ? camera : undefined;
    this.#residency.begin(list, mainView);
    // A picture gathered from several frames shows the detail of its own size, whatever that of the scene is.
    const shownHeight = this.#selection.mipBias ? this.#chainOutput.height : (target?.height ?? this.canvas.height);
    streamTextures3D(this.#residency.streaming, list, camera, shownHeight, this, mainView);
    this.#serial++;
    this.#objectCount = 0;
    info.frame = list.frame;
    info.drawCalls = info.triangles = 0;
    info.visited = list.stats.visited;
    info.culled = list.stats.culled;
    info.lightsDropped = list.stats.lightsDropped;

    const atlas = this.ensureShadowAtlas(drawShadows);
    const plans = planShadows3D(
      this.#frameData,
      list,
      this.#shadowAtlasSize,
      drawShadows,
      true,
      this.#shadowSlots,
      camera
    );
    this.#shadowCount = plans.length;
    const environment =
      scene.environment && !scene.environment.isDisposed ? this.textureCube(scene.environment) : undefined;
    writeFrameBlock3D(this.#frameData, scene, camera, list, this.#shadowSlots, {
      exposure: this.exposure,
      toneMapping: this.#frameToneMapping,
      environmentMaxMip: environment?.maxMip ?? 0
    });
    const jitter = target !== undefined && target === this.#chainOutput.scene ? this.sceneJitter : NO_JITTER,
      jittered = jitter[0] !== 0 || jitter[1] !== 0;
    if (jittered) jitterProjection3D(this.#frameData, FRAME_OFFSETS_3D.viewProjection, jitter[0]!, jitter[1]!);
    if (this.#selection.mipBias)
      this.#frameData[FRAME_OFFSETS_3D.fogParams + 3] = temporalMipBias3D(target!.width, this.#chainOutput.width);
    this.#frameData[FRAME_OFFSETS_3D.clipInfo + 2] = this.viewport ? this.viewport[2] : 1;
    this.#frameData[FRAME_OFFSETS_3D.clipInfo + 3] = this.viewport ? this.viewport[3] : 1;
    {
      // Lights past the eight in the frame block go to the tiled list, read by screen tile.
      const fullWidth = target ? target.width : this.#context.getCurrentTexture().width,
        fullHeight = target ? target.height : this.#context.getCurrentTexture().height;
      const rect = this.viewport;
      const tileWidth = rect ? Math.max(Math.round(rect[2] * fullWidth), 1) : fullWidth,
        tileHeight = rect ? Math.max(Math.round(rect[3] * fullHeight), 1) : fullHeight;
      const originX = rect ? Math.round(rect[0] * fullWidth) : 0,
        originY = rect ? Math.max(fullHeight - Math.round(rect[1] * fullHeight) - tileHeight, 0) : 0;
      const tiled = writeTiledLights3D(
        this.#frameData,
        this.#tiledTable,
        list.tiledPointLights,
        camera.viewProjectionMatrix,
        tileWidth,
        tileHeight,
        true,
        originX,
        originY
      );
      if (tiled > 0) device.queue.writeBuffer(this.#tiledBuffer, 0, this.#tiledTable);
      this.info.lightsTiled = tiled;
    }
    device.queue.writeBuffer(this.#frameBuffer, 0, this.#frameData);
    // Surfaces that fade near solid geometry read its depth, drawn once before the frame or taken from the scene.
    const soft = list.transparent.some(item => item.material.softness > 0);
    // See-through surfaces read a copy of everything drawn before them, which splits the pass in two.
    const grab = list.transparent.some(
      item =>
        item.material.transmission > 0 &&
        item.material.shading === 'standard' &&
        !(after && drawsAfterPost3D(item.material))
    );
    const depthPlan = this.sceneDepthPlan,
      reuses = soft && kind === 'hdr' && target === this.#post?.scene && !this.viewport && !scene.clippingPlanes.length;
    if (reuses) depthPlan.update(list, after !== undefined, grab, this.drawsItsDepth);
    const depthSource = reuses ? depthPlan.source : 'draw',
      ownDepth = soft && depthSource !== 'share';
    const softWidth = target ? target.width : this.#context.getCurrentTexture().width,
      softHeight = target ? target.height : this.#context.getCurrentTexture().height;
    this.prepareView(target, softWidth, softHeight);
    if (
      ownDepth &&
      (!this.#sceneDepth ||
        this.#sceneDepth.texture.width !== softWidth ||
        this.#sceneDepth.texture.height !== softHeight)
    ) {
      const next = this.#memory.prepare(() => {
        const texture = this.#memory.texture(device, 'targets', {
          size: [softWidth, softHeight],
          format: SHADOW_FORMAT,
          usage: TEXTURE_USAGE.RENDER_ATTACHMENT | TEXTURE_USAGE.TEXTURE_BINDING
        });
        const buffer = this.#memory.buffer(device, 'internal', {
          size: 128,
          usage: BUFFER_USAGE.UNIFORM | BUFFER_USAGE.COPY_DST
        });
        return { texture, view: texture.createView(), buffer, frame: this.createDepthFrame(buffer) };
      });
      this.#memory.park(this.#sceneDepth?.texture);
      this.#memory.destroy(this.#sceneDepth?.buffer);
      this.#sceneDepth = next;
      this.#sceneDepthSerial++;
    }
    this.#softDepth = soft;
    const sceneDepthView = ownDepth ? this.#sceneDepth!.view : atlas;
    // The frame and transmission groups both sample the atlas. Rebind when replacing the one-texel view.
    const frameKey =
      (this.#smallShadowAtlas ? 'fallback|' : 'atlas|') +
      (environment ? scene.environment!.id + ':' + scene.environment!.version : '-') +
      (ownDepth ? '|d' + this.#sceneDepthSerial : '');
    if (!this.#frame || this.#frameKey !== frameKey) {
      this.#frame = this.createFrame(atlas, environment, this.#white, sceneDepthView);
      this.#frameKey = frameKey;
    }
    // Size the per-draw uniform buffer before any pass references its bind group.
    let needed = list.opaque.length * (soft ? 2 : 1) + list.transparent.length;
    for (const plan of plans)
      for (const mesh of plan.casters)
        needed += isMass3D(mesh)
          ? mostMassDraws3D(mesh)
          : Array.isArray(mesh.material)
            ? Math.max(mesh.geometry.groups.length, 1)
            : 1;
    if (manyMorphsAsked3D()) {
      needed += wideSlots3D(list.opaque) * (soft ? 2 : 1) + wideSlots3D(list.transparent);
      for (const plan of plans) needed += wideCasterSlots3D(plan.casters);
    }
    if (needed > this.#objectCapacity) {
      // Publish capacity only when the CPU views and GPU binding can all address the new range.
      let capacity = this.#objectCapacity;
      while (capacity < needed) capacity *= 2;
      const staging = new ArrayBuffer(capacity * OBJECT_BLOCK_BYTES_3D);
      const floats = new Float32Array(staging);
      const ints = new Int32Array(staging);
      const { buffer, group } = this.#memory.prepare(() => {
        const buffer = this.createObjectBuffer(capacity);
        return { buffer, group: this.createObjectGroup(buffer) };
      });
      this.#memory.destroy(this.#objectBuffer);
      this.#objectBuffer = buffer;
      this.#objectGroup = group;
      this.#objectStaging = staging;
      this.#objectFloats = floats;
      this.#objectInts = ints;
      this.#objectCapacity = capacity;
    }

    const encoder = device.createCommandEncoder();
    const features = this.#features.any ? this.#features : undefined;
    if (features) {
      const view = outlineMask
        ? 'mask'
        : reflection
          ? 'reflection'
          : target && target !== this.#post?.scene
            ? 'offscreen'
            : this.#postTarget
              ? 'offscreen'
              : 'main';
      const samples = this.passSamples(kind),
        format = this.colorFormat(kind);
      features.start(
        device,
        encoder,
        scene,
        camera,
        list,
        view,
        softWidth,
        softHeight,
        format,
        samples,
        this.#featureReport
      );
      features.run('before');
    }
    if (plans.length > 0) {
      this.resetPassState();
      const pass = this.#metrics.begin(
        encoder,
        {
          colorAttachments: [],
          depthStencilAttachment: { view: atlas, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' }
        },
        'shadow',
        this.#shadowAtlasSize,
        this.#shadowAtlasSize,
        'shadow',
        this.#metrics.current ? plans.map(plan => plan.tile) : undefined
      );
      for (const plan of plans) {
        let slot = this.#depthFrames[plan.slot];
        if (!slot) {
          const buffer = this.#memory.buffer(device, 'shadows', {
            size: 128,
            usage: BUFFER_USAGE.UNIFORM | BUFFER_USAGE.COPY_DST
          });
          slot = this.#depthFrames[plan.slot] = { buffer, frame: this.createDepthFrame(buffer) };
        }
        device.queue.writeBuffer(slot.buffer, 0, plan.matrix);
        pass.setViewport(plan.x, plan.y, plan.tile, plan.tile, 0, 1);
        pass.setScissorRect(plan.x, plan.y, plan.tile, plan.tile);
        this.bindFrame(pass, slot.frame);
        for (const mesh of plan.casters) this.drawDepth(pass, mesh, plan.slot);
      }
      this.#metrics.end(pass);
    }
    if (ownDepth) {
      const depth = this.#sceneDepth!;
      // The depth-only frame block holds a view-projection matrix followed by the view matrix.
      if (jittered) device.queue.writeBuffer(depth.buffer, 0, this.#frameData, FRAME_OFFSETS_3D.viewProjection, 16);
      else device.queue.writeBuffer(depth.buffer, 0, camera.viewProjectionMatrix);
      device.queue.writeBuffer(depth.buffer, 64, camera.viewMatrix);
    }
    if (ownDepth && depthSource === 'draw') {
      const depth = this.#sceneDepth!;
      this.resetPassState();
      const pass = this.#metrics.begin(
        encoder,
        {
          colorAttachments: [],
          depthStencilAttachment: { view: depth.view, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' }
        },
        'depth-prepass',
        softWidth,
        softHeight,
        'depth-prepass'
      );
      const rect = this.viewport;
      if (rect) {
        const w = Math.max(Math.round(rect[2] * softWidth), 1),
          h = Math.max(Math.round(rect[3] * softHeight), 1);
        const x = Math.min(Math.max(Math.round(rect[0] * softWidth), 0), softWidth - 1),
          y = Math.min(Math.max(softHeight - Math.round(rect[1] * softHeight) - h, 0), softHeight - 1);
        pass.setViewport(x, y, Math.min(w, softWidth - x), Math.min(h, softHeight - y), 0, 1);
      }
      this.bindFrame(pass, depth.frame);
      const none = { fog: false, environment: false };
      // Scene depth follows the main view's culling and material offset.
      for (const item of list.opaque) {
        if (writesSceneDepth3D(item)) this.draw(pass, item, 'scene-depth', none);
      }
      this.#metrics.end(pass);
    }
    features?.run('depth');

    const background = scene.background;
    // sRGB targets encode on write, so they are cleared with linear values.
    const encode = target ? (value: number): number => value : linearToSrgb;
    const clearValue: GPUColor = Array.isArray(background)
      ? [encode(background[0]!), encode(background[1]!), encode(background[2]!), 1]
      : [0, 0, 0, (target || this.#alpha) && !background ? 0 : 1];
    let colorAttachment: GPURenderPassColorAttachment,
      depthView: GPUTextureView | undefined,
      outputWidth: number,
      outputHeight: number,
      outputTexture: GPUTexture;
    const drawn = (item: RenderItem3D): boolean => {
      if (!after || !drawsAfterPost3D(item.material)) return true;
      after.push(item);
      return false;
    };
    if (after) this.#afterPostFlags = { fog: scene.fog !== undefined, environment: environment !== undefined };
    const loadOp: GPULoadOp = this.autoClear ? 'clear' : 'load';
    if (target) {
      const entry = this.target(target),
        multisample = kind === 'hdr-msaa' ? this.#multisample : undefined;
      // A multisampled scene resolves into the target at the end of each pass; its own samples are kept for the
      // pass after a copy for see-through surfaces, and its depth for the depth resolve that follows.
      colorAttachment = multisample
        ? { view: multisample.colorView, resolveTarget: entry.colorView, clearValue, loadOp, storeOp: 'store' }
        : { view: entry.colorView, clearValue, loadOp, storeOp: 'store' };
      depthView = multisample ? multisample.depthView : entry.depthView;
      outputTexture = entry.color;
      outputWidth = target.width;
      outputHeight = target.height;
      if (!depthView)
        throw new World3DError('WORLD3D_INPUT_INVALID', 'the WebGPU backend requires render targets with depth');
    } else {
      const current = this.#context.getCurrentTexture(),
        attachments = this.canvasAttachments(current),
        view = current.createView();
      // The multisampled color is kept so a later view of the same frame can load it.
      colorAttachment = attachments.color
        ? { view: attachments.color, resolveTarget: view, clearValue, loadOp, storeOp: 'store' }
        : { view, clearValue, loadOp, storeOp: 'store' };
      depthView = attachments.depth;
      outputTexture = current;
      outputWidth = current.width;
      outputHeight = current.height;
    }
    this.resetPassState();
    const colorStage = outlineMask ? 'outline-mask' : 'color';
    // Features between the surfaces split the pass, as a copy for see-through surfaces does.
    const split = features !== undefined && features.wants('opaque'),
      over = features !== undefined && features.wants('transparent');
    const finalDepthOp: GPUStoreOp = target?.depthTexture || over ? 'store' : 'discard';
    const depthStoreOp: GPUStoreOp = grab || split || depthSource !== 'draw' ? 'store' : finalDepthOp;
    let pass = this.#metrics.begin(
      encoder,
      {
        // What stays of the last view's picture keeps its normals and its movement, unless a background covers it.
        colorAttachments: [colorAttachment, ...this.outputAttachments(background ? 'clear' : loadOp)],
        depthStencilAttachment: { view: depthView, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp }
      },
      colorStage,
      outputWidth,
      outputHeight,
      colorStage
    );
    const view = this.viewport;
    const frame = (into: GPURenderPassEncoder): void => {
      if (!view) return;
      // The public rectangle has its origin at the bottom left; WebGPU's is at the top left.
      const w = Math.max(Math.round(view[2] * outputWidth), 1),
        h = Math.max(Math.round(view[3] * outputHeight), 1);
      const x = Math.min(Math.max(Math.round(view[0] * outputWidth), 0), outputWidth - 1),
        y = Math.min(Math.max(outputHeight - Math.round(view[1] * outputHeight) - h, 0), outputHeight - 1);
      const cw = Math.min(w, outputWidth - x),
        ch = Math.min(h, outputHeight - y);
      into.setViewport(x, y, cw, ch, 0, 1);
      into.setScissorRect(x, y, cw, ch);
    };
    frame(pass);
    const runFeatures = !(split || over)
      ? undefined
      : (stage: 'opaque' | 'transparent'): void => {
          const entry = target && this.target(target),
            readable = target?.depthTexture ? entry!.depthView : undefined;
          // What a feature reads has one sample a pixel; the color was resolved as its pass ended.
          if (readable && readable !== depthView)
            this.resolveDepth(encoder, depthView!, readable, outputWidth, outputHeight);
          features!.attach(colorAttachment, depthView!, entry?.colorView, readable, frame);
          features!.run(stage);
        };
    const flags = { fog: scene.fog !== undefined, environment: environment !== undefined };
    this.bindFrame(pass, this.#frame);
    const late = depthSource === 'copy' && depthPlan.late,
      { roles } = depthPlan;
    for (let i = 0; i < list.opaque.length; i++) {
      const item = list.opaque[i]!;
      if (drawn(item) && !(late && roles[i]! & LATE_3D)) this.draw(pass, item, kind, flags);
    }
    if (late) {
      // Their own depth is not what soft surfaces should see, so it is taken before they are drawn.
      this.#metrics.end(pass);
      this.copySceneDepth(encoder, depthView, outputWidth, outputHeight, list);
      pass = this.#metrics.begin(
        encoder,
        {
          colorAttachments: [{ ...colorAttachment, loadOp: 'load' }, ...this.outputAttachments('load')],
          depthStencilAttachment: { view: depthView, depthLoadOp: 'load', depthStoreOp: 'store' }
        },
        'color',
        outputWidth,
        outputHeight,
        'color'
      );
      this.resetPassState();
      this.bindFrame(pass, this.#frame);
      for (let i = 0; i < roles.length; i++) if (roles[i]! & LATE_3D) this.draw(pass, list.opaque[i]!, kind, flags);
    }
    if (background instanceof CubeTexture3D && !background.isDisposed) {
      this.drawSkybox(pass, background, scene.backgroundIntensity, camera, kind);
      this.resetPassState();
      this.bindFrame(pass, this.#frame);
    }
    // A pass that would only load and store the picture is not worth its bandwidth.
    let open = true;
    const share = depthSource === 'share',
      stop = split || share || (depthSource === 'copy' && !late);
    // What soft surfaces read may be attached as they are drawn, as long as nothing writes it.
    const depthKept: GPURenderPassDepthStencilAttachment = share
      ? { view: depthView, depthReadOnly: true }
      : { view: depthView, depthLoadOp: 'load', depthStoreOp: finalDepthOp };
    if (stop) {
      this.#metrics.end(pass);
      if (depthSource === 'copy' && !late) this.copySceneDepth(encoder, depthView, outputWidth, outputHeight, list);
      if (split) runFeatures!('opaque');
      open = !grab && list.transparent.some(item => !after || !drawsAfterPost3D(item.material));
      if (open) {
        pass = this.#metrics.begin(
          encoder,
          {
            colorAttachments: [{ ...colorAttachment, loadOp: 'load' }, ...this.outputAttachments('load')],
            depthStencilAttachment: depthKept
          },
          'color',
          outputWidth,
          outputHeight,
          'color'
        );
        frame(pass);
        this.resetPassState();
        this.bindFrame(pass, share ? this.sharedFrame(depthView) : this.#frame);
      }
    }
    if (grab) {
      if (!stop) this.#metrics.end(pass);
      open = true;
      const format = this.colorFormat(kind);
      let entry = this.#grabs.get(kind);
      if (
        !entry ||
        entry.texture.width !== outputWidth ||
        entry.texture.height !== outputHeight ||
        entry.texture.format !== format
      ) {
        this.#memory.park(entry?.texture);
        const texture = this.#memory.texture(device, 'targets', {
          size: [outputWidth, outputHeight],
          format,
          usage: TEXTURE_USAGE.TEXTURE_BINDING | TEXTURE_USAGE.COPY_DST
        });
        this.#grabs.set(kind, (entry = { texture, view: texture.createView(), frame: undefined, key: '' }));
      }
      const key = share ? frameKey + '|s' + target!.version : frameKey;
      if (!entry.frame || entry.key !== key) {
        entry.frame = this.createFrame(atlas, environment, entry.view, share ? depthView : sceneDepthView);
        entry.key = key;
      }
      encoder.copyTextureToTexture({ texture: outputTexture }, { texture: entry.texture }, [outputWidth, outputHeight]);
      pass = this.#metrics.begin(
        encoder,
        {
          colorAttachments: [{ ...colorAttachment, loadOp: 'load' }, ...this.outputAttachments('load')],
          depthStencilAttachment: depthKept
        },
        'color',
        outputWidth,
        outputHeight,
        'transmission'
      );
      frame(pass);
      this.resetPassState();
      this.bindFrame(pass, entry.frame);
      this.#grabbed = true;
    }
    for (const item of list.transparent) if (drawn(item)) this.draw(pass, item, kind, flags);
    this.#grabbed = false;
    if (open) this.#metrics.end(pass);
    if (over) runFeatures!('transparent');
    if (features) {
      info.drawCalls += features.drawCalls;
      info.triangles += features.triangles;
    }
    if (this.#objectCount > 0)
      device.queue.writeBuffer(
        this.#objectBuffer,
        0,
        this.#objectStaging,
        0,
        this.#objectCount * OBJECT_BLOCK_BYTES_3D
      );
    const previous = this.#history?.previous;
    if (previous) device.queue.writeBuffer(this.#previousBuffer!, 0, previous.data, 0, previous.size);
    device.queue.submit([encoder.finish()]);
    this.#metrics.submitted(encoder);

    this.#rayCamera = undefined;
    this.#drawing = undefined;
    this.prune(list.frame);
    info.programs = this.#pipelines.size;
    info.geometries = this.#geometries.size;
    info.textures = this.#textures.size;
    info.shadowMaps = plans.length;
    if (this.#view!.main) this.#extensionReport.end();
    if (!this.#inPost && !reflection) {
      info.internalWidth = outputWidth;
      info.internalHeight = outputHeight;
      if (!target && !this.postProcess.enabled) {
        this.#planReport.clear();
        this.#views.clear();
      }
    }
    return true;
  }
  private postChain(): PostChainWebGPU3D {
    return (this.#post ??= this.#memory.prepare(
      () => new PostChainWebGPU3D(this.device, this.#memory, this.#metrics, texture => this.texture2d(texture, false))
    ));
  }
  /** Whether what the scene does not cover stays transparent in the output, for what lies behind it. */
  private seesThrough(scene: Scene3D, target: RenderTarget3D | undefined): boolean {
    return (target !== undefined || this.#alpha) && !scene.background;
  }
  /** Whether the scene of this plan is drawn with several samples a pixel, on a device that has them. */
  private multisamples(plan: PostPlan3D, settings = this.postProcess): boolean {
    return settings.msaa && !plan.temporal && sceneOutputsOf3D(plan.needs) === 0;
  }
  /** Let the effects of a frame see it before its scene is drawn. One may move where in a pixel the scene is sampled. */
  private preparePost(
    plan: PostPlan3D,
    scene: Scene3D,
    camera: Camera3D,
    view: PostViewState3D | undefined,
    width: number,
    height: number
  ): void {
    this.sceneJitter.fill(0);
    if (!view || !plan.prepares) return;
    camera.updateViewMatrices();
    const frame = this.#postPreparation;
    frame.settings = this.postProcess;
    frame.scene = scene;
    frame.camera = camera;
    frame.view = view;
    frame.under = view.under;
    frame.innerWidth = plan.innerWidth;
    frame.innerHeight = plan.innerHeight;
    frame.outputWidth = width;
    frame.outputHeight = height;
    plan.prepare(frame);
    // Nothing of the application is kept between frames.
    frame.scene = frame.camera = frame.view = undefined!;
    frame.under = undefined;
  }
  /** Draw what the chain works on. A view with a part of the output fills all of it. */
  private renderPart(scene: Scene3D, camera: Camera3D, into: RenderTarget3D, part: PostPart3D | undefined): boolean {
    if (!part) return this.render(scene, camera, into);
    const { viewport, autoClear } = this;
    this.viewport = undefined;
    this.autoClear ||= !this.#postParts.same;
    try {
      return this.render(scene, camera, into);
    } finally {
      this.viewport = viewport;
      this.autoClear = autoClear;
    }
  }
  /** Draw the scene into the half-float chain target, then post-process into the output. */
  private renderPost(scene: Scene3D, camera: Camera3D, target: RenderTarget3D | undefined): boolean {
    if (target?.isDisposed) throw new World3DError('WORLD3D_DISPOSED', 'render target');
    const current = target ? undefined : this.#context.getCurrentTexture();
    const fullWidth = target ? target.width : current!.width,
      fullHeight = target ? target.height : current!.height;
    let width = fullWidth,
      height = fullHeight;
    const post = this.postChain();
    post.open();
    const plan = this.#plan,
      report = this.#planReport;
    plan.update(this.postProcess, Math.max(width, 1), Math.max(height, 1), report, camera);
    plan.seeThrough = this.seesThrough(scene, target);
    let part: PostPart3D | undefined;
    if (plan.extended) part = this.#postParts.of(this.viewport, width, height, target, this.autoClear);
    else this.#postParts.forget();
    if (part) {
      ({ width, height } = part);
      plan.fit(width, height);
    }
    this.#memory.turn(part !== undefined);
    const { innerWidth, innerHeight } = plan,
      outputs = sceneOutputsOf3D(plan.needs);
    this.info.internalWidth = innerWidth;
    this.info.internalHeight = innerHeight;
    post.scene.setSize(innerWidth, innerHeight);
    this.sceneOutputs = outputs;
    this.ensureOutputs(outputs, innerWidth, innerHeight);
    // Normals and movement cannot be averaged over the samples of a pixel, and a temporal effect gathers its own
    // samples over time, so a scene for either has one.
    const multisample = this.multisamples(plan) ? this.multisample(innerWidth, innerHeight) : undefined;
    if (this.postProcess.msaa && plan.extended) report.set('msaa', multisample ? 'active' : 'unavailable');
    report.end();
    if (!multisample) this.releaseMultisample();
    this.info.postSamples = multisample?.samples ?? 1;
    // Outlined objects are drawn once more, flat white, into a mask the composite traces. The mask is drawn first,
    // so the scene's frame data, shadows and lights stay in place for the draws that follow the chain.
    let maskView: GPUTextureView | undefined;
    if (outlineActive3D(this.postProcess)) {
      post.mask.setSize(Math.max(width, 1), Math.max(height, 1));
      const saved = {
        layerMask: camera.layerMask,
        override: scene.overrideMaterial,
        background: scene.background
      };
      camera.layerMask = this.postProcess.outlineLayers;
      scene.overrideMaterial = post.maskMaterial;
      scene.background = [0, 0, 0];
      this.#inPost = true;
      this.#postTarget = target;
      // The counters describe the scene, not this helper pass.
      const counted = { ...this.info };
      try {
        if (this.renderPart(scene, camera, post.mask, part)) maskView = this.target(post.mask).colorView;
      } finally {
        this.#inPost = false;
        this.#postTarget = undefined;
        camera.layerMask = saved.layerMask;
        scene.overrideMaterial = saved.override;
        scene.background = saved.background;
        Object.assign(this.info, counted);
      }
    }
    const over = !this.autoClear && !scene.background;
    let viewState: PostViewState3D | undefined;
    if (plan.extended) {
      this.#follows = true;
      viewState = this.#views.next(camera, target, over);
    } else this.#views.clear();
    this.preparePost(plan, scene, camera, viewState, width, height);
    const untoned = this.#afterPostItems;
    untoned.length = 0;
    this.#afterPost = untoned;
    this.#inPost = true;
    this.#postTarget = target;
    this.#multisampling = multisample !== undefined;
    const chain = this.#chainOutput;
    chain.scene = post.scene;
    chain.width = width;
    chain.height = height;
    chain.target = target;
    chain.over = over;
    try {
      if (!this.renderPart(scene, camera, post.scene, part)) {
        untoned.length = 0;
        return false;
      }
    } finally {
      this.#afterPost = undefined;
      this.#inPost = false;
      this.#postTarget = undefined;
      this.#multisampling = false;
      chain.scene = undefined;
    }
    let extras: PostExtras3D | undefined;
    if (viewState) {
      extras = this.#postExtras ??= {
        plan,
        scene,
        view: viewState,
        frame: this.#frameExt.data,
        environment: this.#postEnvironment,
        normal: undefined,
        velocity: undefined,
        part
      };
      extras.part = part;
      extras.scene = scene;
      extras.view = viewState;
      extras.normal = this.sceneTextures[0]?.view;
      extras.velocity = this.sceneTextures[1]?.view;
      const cube = scene.environment && !scene.environment.isDisposed ? this.textureCube(scene.environment) : undefined,
        environment = this.#postEnvironment;
      environment.cube = cube?.view ?? this.#whiteCube;
      environment.sampler = cube?.sampler ?? this.#defaultSampler;
      environment.lastMip = cube?.maxMip ?? 0;
      environment.intensity = cube ? scene.environmentIntensity : 0;
      environment.probes = this.probesOf(scene);
    }
    const encoder = this.device.createCommandEncoder();
    if (multisample)
      this.resolveDepth(encoder, multisample.depthView, this.target(post.scene).depthView!, innerWidth, innerHeight);
    // 8-bit targets encode sRGB on write and half-float targets store linear light; only the canvas needs encoded values.
    const output = target ? this.target(target).colorView : current!.createView();
    const format = target ? (target.format === 'rgba16f' ? HDR_FORMAT : TARGET_FORMAT) : this.#format;
    const sceneEntry = this.target(post.scene);
    this.info.drawCalls += post.run(
      encoder,
      sceneEntry.colorView,
      sceneEntry.depthView,
      maskView,
      postViewFromCamera3D(camera),
      width,
      height,
      output,
      format,
      target !== undefined,
      chainSettings3D(this.postProcess, multisample?.samples ?? 1, this.#chainSettings),
      target?.format === 'rgba16f' ? 'none' : this.toneMapping,
      extras
    );
    // The chain keeps no scene alive between frames.
    if (extras) extras.scene = undefined;
    try {
      if (untoned.length > 0) {
        const resized = part !== undefined || innerWidth !== width || innerHeight !== height;
        this.drawAfterPost(
          encoder,
          untoned,
          output,
          resized
            ? post.resizeDepth('after', encoder, sceneEntry.depthView!, fullWidth, fullHeight, part)
            : sceneEntry.depthView!,
          target,
          resized
            ? this.resizedFrame(encoder, post, untoned, width / innerWidth, fullWidth, fullHeight, part)
            : this.steadyFrame()
        );
      }
    } finally {
      untoned.length = 0;
    }
    this.device.queue.submit([encoder.finish()]);
    this.#metrics.submitted(encoder);
    return true;
  }
  /**
   * The frame's lights and depth image for draws on an output larger than the scene was drawn: both are looked up by
   * pixel. The scene's own passes were submitted, so its numbers can change now.
   */
  private resizedFrame(
    encoder: GPUCommandEncoder,
    post: PostChainWebGPU3D,
    items: readonly RenderItem3D[],
    ratio: number,
    width: number,
    height: number,
    part: PostPart3D | undefined
  ): FrameBinding3D {
    this.steadyFrame();
    if (this.info.lightsTiled > 0 || part) {
      const data = this.#frameData,
        at = FRAME_OFFSETS_3D;
      data[at.tileGrid + 2]! *= ratio;
      // The scene of a part starts at its own corner, the output's pixels at the output's.
      data[at.tileGrid + 3] = part ? part.x : data[at.tileGrid + 3]! * ratio;
      data[at.tileInfo + 3] = part ? part.y : data[at.tileInfo + 3]! * ratio;
      if (part) {
        data[at.clipInfo + 2] = part.width / width;
        data[at.clipInfo + 3] = part.height / height;
      }
      this.device.queue.writeBuffer(this.#frameBuffer, 0, data);
    }
    const frame = this.#frame!;
    if (!this.#softDepth || !items.some(item => item.material.softness > 0)) return frame;
    const depth = post.resizeDepth('soft', encoder, this.#sceneDepth!.view, width, height, part);
    if (this.#resizedFrame?.depth !== depth || this.#resizedFrame.of !== frame) {
      const entries = frame.entries.map(entry => (entry.binding === 7 ? { binding: 7, resource: depth } : entry));
      this.#resizedFrame = {
        depth,
        of: frame,
        frame: { entries, group: this.device.createBindGroup({ layout: this.#frameLayout, entries }), depth: false }
      };
    }
    return this.#resizedFrame.frame;
  }
  /** The scene's frame for draws over the finished picture, which stand still where the scene's samples moved. */
  private steadyFrame(): FrameBinding3D {
    if (this.sceneJitter[0] !== 0 || this.sceneJitter[1] !== 0) {
      this.#frameData.set(this.#view!.camera.viewProjectionMatrix, FRAME_OFFSETS_3D.viewProjection);
      this.device.queue.writeBuffer(this.#frameBuffer, 0, this.#frameData);
    }
    return this.#frame!;
  }
  /**
   * Draw what the chain must not reach over its finished picture: the scene's untoned draws, in list order, with the
   * frame's lights, fog and shadows, depth tested against the scene the chain processed and encoded for the output.
   */
  private drawAfterPost(
    encoder: GPUCommandEncoder,
    items: readonly RenderItem3D[],
    output: GPUTextureView,
    depth: GPUTextureView,
    target: RenderTarget3D | undefined,
    frame: FrameBinding3D
  ): void {
    const kind: PassKind = target ? (target.format === 'rgba16f' ? 'hdr' : 'target') : 'canvas-single';
    // Material groups are made again so a material that reads the output reads transparent black.
    this.#drawing = target;
    this.#serial++;
    this.#objectCount = 0;
    this.resetPassState();
    const pass = this.#metrics.begin(
      encoder,
      {
        colorAttachments: [{ view: output, loadOp: 'load', storeOp: 'store' }],
        depthStencilAttachment: { view: depth, depthLoadOp: 'load', depthStoreOp: 'discard' }
      },
      'color',
      target?.width ?? this.canvas.width,
      target?.height ?? this.canvas.height,
      'after-post'
    );
    const view = this.viewport;
    if (view) {
      const width = target ? target.width : this.#context.getCurrentTexture().width,
        height = target ? target.height : this.#context.getCurrentTexture().height;
      const w = Math.max(Math.round(view[2] * width), 1),
        h = Math.max(Math.round(view[3] * height), 1);
      const x = Math.min(Math.max(Math.round(view[0] * width), 0), width - 1),
        y = Math.min(Math.max(height - Math.round(view[1] * height) - h, 0), height - 1);
      const cw = Math.min(w, width - x),
        ch = Math.min(h, height - y);
      pass.setViewport(x, y, cw, ch, 0, 1);
      pass.setScissorRect(x, y, cw, ch);
    }
    this.bindFrame(pass, frame);
    // What waits for the chain writes its color alone.
    this.#selection = this.select(this.#activeMask, 0);
    try {
      for (const item of items) this.draw(pass, item, kind, this.#afterPostFlags);
    } finally {
      this.#metrics.end(pass);
      this.#drawing = undefined;
    }
    if (this.#objectCount > 0)
      this.device.queue.writeBuffer(
        this.#objectBuffer,
        0,
        this.#objectStaging,
        0,
        this.#objectCount * OBJECT_BLOCK_BYTES_3D
      );
  }
  /** Retire per-mesh and per-skeleton buffers that have not been drawn recently. */
  private prune(frame: number): void {
    if (frame % PRUNE_INTERVAL !== 0) return;
    this.#massRows.retire(frame - PRUNE_INTERVAL + 1);
    for (const [mesh, entry] of this.#instances) {
      if (frame - entry.lastFrame < PRUNE_INTERVAL) continue;
      this.#memory.destroy(entry.gpu?.buffer);
      this.#instances.delete(mesh);
    }
    for (const [skeleton, entry] of this.#bones) {
      if (frame - entry.lastFrame < PRUNE_INTERVAL) continue;
      this.#memory.destroy(entry.buffer);
      this.#bones.delete(skeleton);
    }
  }
  /** RGBA8 pixels of a render target, top row first. */
  async readRenderTargetPixels(target: RenderTarget3D): Promise<Uint8Array> {
    if (target.format === 'rgba16f')
      throw new World3DError('WORLD3D_INPUT_INVALID', 'half-float targets cannot be read back as bytes');
    if (this.#disposed) throw new World3DError('WORLD3D_DISPOSED', 'renderer');
    if (this.#lost) throw new World3DError('WORLD3D_CONTEXT_LOST', 'readback');
    const device = this.device,
      entry = this.target(target),
      width = target.width,
      height = target.height;
    // Buffer rows must be padded to a multiple of 256 bytes.
    const bytesPerRow = Math.ceil((width * 4) / 256) * 256;
    const buffer = this.#memory.buffer(device, 'readback', {
      size: bytesPerRow * height,
      usage: BUFFER_USAGE.COPY_DST | BUFFER_USAGE.MAP_READ
    });
    try {
      const encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer({ texture: entry.color }, { buffer, bytesPerRow, rowsPerImage: height }, [
        width,
        height
      ]);
      device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(MAP_MODE_READ);
      const mapped = new Uint8Array(buffer.getMappedRange()),
        out = new Uint8Array(width * height * 4);
      for (let y = 0; y < height; y++)
        out.set(mapped.subarray(y * bytesPerRow, y * bytesPerRow + width * 4), y * width * 4);
      buffer.unmap();
      return out;
    } catch (cause) {
      throw new World3DError('WORLD3D_RESOURCE_FAILED', 'render target readback', cause);
    } finally {
      this.#memory.destroy(buffer);
    }
  }
  /** Release every GPU object and unconfigure the canvas. Idempotent. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.cancelCompilation();
    this.forgetVariants();
    this.resetPassState();
    this.#unsubscribeDeviceLoss();
    this.#metrics.reset(false);
    this.#residency.clear(false);
    this.#list.clear();
    this.#views.clear();
    this.#plan.dispose();
    this.#features.dispose();
    this.#post?.dispose();
    this.#post = undefined;
    this.releaseMultisample();
    this.#depthResolve = undefined;
    for (const geometry of [...this.#geometries.keys()]) {
      this.#geometries.get(geometry)!.unsubscribe();
      this.releaseGeometry(geometry);
    }
    for (const entry of this.#textures.values()) {
      entry.unsubscribe();
      this.#memory.destroy(entry.texture);
    }
    for (const entry of this.#targets.values()) {
      entry.unsubscribe();
      this.#memory.destroy(entry.color);
      this.#memory.destroy(entry.depth);
    }
    for (const entry of this.#materials.values()) {
      entry.unsubscribe();
      this.#memory.destroy(entry.buffer);
      this.#memory.destroy(entry.params?.buffer);
    }
    for (const extension of this.sceneExtensions) extension.dispose();
    for (const entry of this.sceneTextures) this.#memory.destroy(entry?.texture);
    this.sceneTextures.length = 0;
    this.#memory.destroy(this.#previousBuffer);
    this.#previousBuffer = undefined;
    this.#extended?.dispose();
    this.#extended = this.#probes = undefined;
    this.#view = undefined;
    this.#history = undefined;
    this.#histories.clear();
    this.#overHistories.clear();
    for (const entry of this.#instances.values()) {
      this.#memory.destroy(entry.gpu?.buffer);
    }
    for (const entry of this.#bones.values()) this.#memory.destroy(entry.buffer);
    for (const table of this.#animations.values()) this.#memory.destroy(table);
    this.#animations.clear();
    this.#massRows.retire(Infinity);
    for (const slot of this.#depthFrames) this.#memory.destroy(slot?.buffer);
    this.#textures.clear();
    this.#targets.clear();
    this.#materials.clear();
    this.#instances.clear();
    this.#bones.clear();
    this.#pipelines.clear();
    this.#mipPipelines.clear();
    this.#modules.clear();
    this.#memory.destroy(this.#frameBuffer);
    this.#memory.destroy(this.#tiledBuffer);
    this.#memory.destroy(this.#objectBuffer);
    this.#memory.destroy(this.#skyBuffer);
    this.#memory.destroy(this.#dummyBones);
    this.#memory.destroy(this.#dummyMorph);
    this.#memory.destroy(this.#whiteTexture);
    this.#memory.destroy(this.#whiteCubeTexture);
    this.#memory.destroy(this.#clear?.texture);
    this.#clear = undefined;
    for (const entry of this.#grabs.values()) this.#memory.destroy(entry.texture);
    this.#grabs.clear();
    this.#memory.destroy(this.#shadowTexture);
    this.#memory.destroy(this.#canvasDepth);
    this.#memory.destroy(this.#canvasColor);
    this.#memory.destroy(this.#sceneDepth?.texture);
    this.#memory.destroy(this.#sceneDepth?.buffer);
    this.#sceneDepth = undefined;
    this.#memory.unpark();
    try {
      this.#context.unconfigure();
    } catch {
      /* The canvas may already be detached. */
    }
    if (this.#ownsDevice) this.device.destroy();
  }
}

/** Acquire a device (unless one is borrowed) and create the WebGPU renderer. */
export async function createWebGPURenderer3D(options: WebGPURenderer3DOptions): Promise<WebGPURenderer3D> {
  const canvas = options?.canvas;
  if (!canvas || typeof (canvas as HTMLCanvasElement).getContext !== 'function')
    throw new World3DError('WORLD3D_INPUT_INVALID', 'canvas');
  if (options.device) return new WebGPURenderer3D(options, options.device, false);
  const device = await requestDevice3D(options.powerPreference);
  try {
    return new WebGPURenderer3D(options, device, true);
  } catch (cause) {
    device.destroy();
    throw cause;
  }
}
