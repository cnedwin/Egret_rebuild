import type { CancellationSignal } from '@egret/contracts';
import { AwakeWait, HELD_DEVICE_MS } from '../shared/awakeWait.js';
import type {
  SharedDeviceSessionStatus,
  SharedHostResourceStatus,
  SharedTextureStatus
} from '../shared/sharedDeviceSession.js';
import {
  addResourceTotal,
  createImagesHighWater,
  createPageCopyDiagnostics,
  createPendingHighWater,
  createResourceTotals,
  createReuseDiagnostics,
  createUnknownNativeDiagnostics,
  raiseImagesHighWater,
  raisePendingHighWater,
  sharedResourceStatus
} from '../shared/sharedResourceDiagnostics.js';
import type {
  SharedResourceImages2D,
  SharedResourcePending2D,
  SharedResourceTotals2D
} from '../shared/sharedResourceDiagnostics.js';
import type {
  SharedFrameUploadOptions,
  SharedFrameUploadReady,
  SharedFrameSubmission,
  SharedFrameUpload
} from '../shared/sharedFrameUpload.js';
import type {
  CompressedImageFormat2D,
  SharedRenderFrame2D,
  SharedRenderHostAdapter,
  SharedShader2D
} from '@egret/contracts';
import { SHARED_FRAME_PROFILE_2D } from '@egret/contracts';
import { admitSharedWebGPUOptions } from './sharedWebGPUOptions.js';
import type { SharedWebGPUHostOptions, SharedWebGPUConfiguration } from './sharedWebGPUOptions.js';
import {
  prepareSharedDrawsForSubmission2D,
  sharedBackingExtent2D,
  SharedPreparationError
} from '../../rendering/prepareSharedDraws2D.js';
import { SharedPreparationRetention2D } from '../../rendering/sharedPreparationRetention2D.js';
import {
  planSharedSubmission2D,
  packSharedSubmission2D,
  packSharedRegionWindows2D,
  SHARED_REGION_WINDOW_STRIDE_2D,
  SHARED_REGION_WINDOW_BYTES_2D,
  materializeSharedPages2D,
  checkSharedCapacity2D,
  SharedStorageError2D,
  planSharedUploadLayout2D,
  packSharedVertexSegment2D,
  packSharedUniformSegment2D
} from '../shared/prepareSharedSubmission2D.js';
import type {
  SharedSubmissionStorage2D,
  SharedOwnerSnapshot2D,
  SharedUploadLayout2D
} from '../shared/prepareSharedSubmission2D.js';
import type { PackedSharedDraw2D } from '../../rendering/packSharedDraws2D.js';
import { SHARED_BATCH_PAGES_2D } from '../../rendering/packSharedDraws2D.js';
import { prepareSharedBatches2D } from '../../rendering/preparedSharedBatches2D.js';
import type { PreparedSharedBatchPlan2D } from '../../rendering/preparedSharedBatches2D.js';
import {
  halveSharedPagePixels,
  sharedFrameProfileRefusal2D,
  sharedHalfPage2D,
  sharedPageLevelLayout2D,
  sharedTargetChannel2D
} from '../../rendering/sharedColor2D.js';
import { createSharedWebGPUPipeline, SHARED_BLENDS, SHARED_PIPELINE_KINDS } from './webgpuSharedPass.js';
import type { WebGPUShaderPrograms2D, WebGPUShaderRole2D } from './webgpuShader2D.js';
import { SHARED_SHADER_WINDOW_BYTES_2D } from '../../rendering/sharedShading2D.js';
import type { SharedShaderAdmission2D } from '../../rendering/sharedShading2D.js';
import { screenCopiesError, sharedDrawPlace2D, SharedScreenReads2D } from '../shared/sharedScreenReads2D.js';
import {
  createSharedEffectPipeline,
  sharedEffectSlots2D,
  walkSharedEffects2D,
  EFFECT_PASSES,
  EFFECT_UNIFORM_BYTES
} from '../shared/sharedEffectShaders.js';
import type { SharedEffectPass } from '../shared/sharedEffectShaders.js';
import { EffectTargetSizes2D } from '../../rendering/sharedEffects2D.js';
import type { PreparedEffect2D } from '../../rendering/sharedEffects2D.js';
import {
  createSharedResolvePipeline,
  createSharedWebGPULayerPipeline,
  SHARED_LAYER_UNIFORM_BYTES
} from './webgpuSharedResolvePass.js';
import {
  MAX_LAYER_HANDLES,
  readSharedLayerEffect2D,
  readSharedLayerPlacement2D,
  sharedLayerBakeRefusal2D,
  writeWithAllShaders
} from '../shared/sharedLayers2D.js';
import type { SharedLayerRead2D } from '../shared/sharedLayers2D.js';
import { SharedLayerLedger2D } from '../shared/sharedLayerLedger2D.js';
import type { SharedLayerSlot2D, SharedLayerWrite2D } from '../shared/sharedLayerLedger2D.js';
import { createWebGPURetentionPool } from './webgpuRetentionPool.js';
import type {
  RetentionHandle,
  RetentionLease,
  RetentionPlan,
  RetentionReturnPlan,
  RetentionRequest
} from './webgpuRetentionPool.js';
export type { SharedWebGPUHostOptions } from './sharedWebGPUOptions.js';
import { readOwnedSharedFrame, targetBakes, targetHosts } from '#egret-textured-frame-state';
import { targetReaders } from '../shared/targetReaders.js';
import type { CompressedImageData2D, ImageData2D } from '@egret/contracts';
import { EgretError } from '@egret/runtime';
import { GeometryPreparationError } from '../../rendering/prepareRectangles2D.js';
import { PreparedBatchScratch2D } from '../../rendering/preparedBatches2D.js';
import type { ProjectionPlan2D } from '../shared/imageProjections2D.js';
import { MemoryWatch, readDeviceMemory, strongerCall } from '../shared/memoryPressure.js';
import type { MemoryCall } from '../shared/memoryPressure.js';
import { PagePreparation2D, PreparationTurns, arePageImages } from '../shared/pagePreparation2D.js';
import type { PagePreparationPort2D, PreparationHost, SharedImagePreparation } from '../shared/pagePreparation2D.js';
import { SharedPageResidency2D, sharedPageBudget2D } from '../shared/sharedPageResidency2D.js';
import type { SharedPageEntry2D, SharedPagePlan2D } from '../shared/sharedPageResidency2D.js';
import { sharedPageNeeds2D } from '../shared/sharedSubmissionStorage2D.js';
import { sharedWebGPUPageFormat } from './webgpuImageResidency.js';
import type { ImageResidencyFormat, WebGPUPage } from './webgpuImageResidency.js';
import {
  observed,
  deferred,
  cleanupWebGPUBuffer,
  cleanupWebGPUTexture,
  observeWebGPUDeviceLoss,
  observeAuthenticatedWebGPUDeviceLoss
} from './webgpuLifetime.js';
import type { OwnedWebGPUBuffer, OwnedWebGPUTexture } from './webgpuLifetime.js';
import { runOwnedPreparationScope } from '../../rendering/ownedPreparationFailure2D.js';
import type { SubmissionBufferLease, SubmissionBufferRequest } from './webgpuBufferPool.js';
import { createWebGPUBindingCache } from './webgpuBindingCache.js';
import type { DrawBindingCandidate, DrawBindingKey } from './webgpuBindingCache.js';

/** Cache decisions, freshly packed vertex rows and planned 2D batches for one frame. */
interface SharedPreparationSample2D {
  readonly cacheHits: number;
  readonly cacheMisses: number;
  readonly cacheMissAbsent: number;
  readonly cacheMissTransform: number;
  readonly cacheMissClip: number;
  readonly cacheMissChanged: number;
  readonly cacheMissDynamic: number;
  readonly cacheMissBudget: number;
  readonly rebuiltVertices: number;
  readonly batches: number;
  readonly reusedBatches: number;
}

/** Where a WebGPU host is: new, starting, active, stopped, failed, closing or closed. */
export type WebGPUHostState = 'new' | 'starting' | 'active' | 'stopped' | 'failed' | 'closing' | 'closed';
/** What went wrong in a WebGPU host. */
export type WebGPUHostErrorCode =
  | 'WEBGPU_OPTIONS_INVALID'
  | 'WEBGPU_UNAVAILABLE'
  | 'WEBGPU_ADAPTER_UNAVAILABLE'
  | 'WEBGPU_DEVICE_FAILED'
  | 'WEBGPU_CONTEXT_UNAVAILABLE'
  | 'WEBGPU_FORMAT_UNSUPPORTED'
  | 'WEBGPU_START_FAILED'
  | 'WEBGPU_START_CANCELLED'
  | 'WEBGPU_NOT_STARTED'
  | 'WEBGPU_STOPPED'
  | 'WEBGPU_CLOSED'
  | 'WEBGPU_FAILED'
  | 'WEBGPU_REENTRANT'
  | 'WEBGPU_FRAME_PROFILE_UNSUPPORTED'
  | 'WEBGPU_FRAME_INVALID'
  | 'WEBGPU_BACKING_LIMIT'
  | 'WEBGPU_GEOMETRY_RANGE'
  | 'WEBGPU_PRECISION_UNSUPPORTED'
  | 'WEBGPU_FRAME_BUDGET'
  | 'WEBGPU_BACKPRESSURE'
  | 'WEBGPU_DEVICE_LIMIT'
  | 'WEBGPU_SERIAL_EXHAUSTED'
  | 'WEBGPU_RENDER_FAILED'
  | 'WEBGPU_VALIDATION'
  | 'WEBGPU_OUT_OF_MEMORY'
  | 'WEBGPU_IMAGE_UNREADABLE'
  | 'FRAME_SHADER_BUDGET'
  | 'WEBGPU_INTERNAL'
  | 'WEBGPU_SCOPE_FAILED'
  | 'WEBGPU_QUEUE_FAILED'
  | 'WEBGPU_DEVICE_LOST'
  | 'WEBGPU_UNCAPTURED_ERROR'
  | 'WEBGPU_READBACK_DISABLED'
  | 'WEBGPU_READBACK_PENDING'
  | 'WEBGPU_READBACK_FAILED'
  | 'WEBGPU_DIAGNOSTIC_CALLBACK_FAILED'
  | 'WEBGPU_CLOSE_UNSAFE'
  | 'WEBGPU_UPLOAD_INVALID'
  | 'WEBGPU_UPLOAD_OPTIONS_INVALID'
  | 'WEBGPU_UPLOAD_NOT_READY'
  | 'WEBGPU_UPLOAD_USED'
  | 'WEBGPU_UPLOAD_DISPOSED'
  | 'WEBGPU_UPLOAD_ABORTED'
  | 'WEBGPU_UPLOAD_EXPIRED'
  | 'WEBGPU_UPLOAD_STALE'
  | 'WEBGPU_RECOVERY_DISABLED'
  | 'WEBGPU_RECOVERY_STATE_INVALID'
  | 'WEBGPU_RECOVERY_DEVICE_INVALID'
  | 'WEBGPU_RECOVERY_TIMEOUT'
  | 'WEBGPU_RECOVERY_FAILED'
  | 'WEBGPU_RECOVERY_LIMIT'
  | 'WEBGPU_GENERATION_EXHAUSTED'
  | 'WEBGPU_LAYER_DISABLED'
  | 'WEBGPU_LAYER_INVALID'
  | 'WEBGPU_LAYER_EFFECT_INVALID'
  | 'WEBGPU_LAYER_BUDGET'
  | 'WEBGPU_LAYER_NOT_READY'
  | 'WEBGPU_LAYER_PENDING'
  | 'WEBGPU_LAYER_DISPOSED';
/** A failure of a WebGPU host: its code, the frame it happened at, the phase, and its cause. */
export interface WebGPUHostFailure {
  readonly code: WebGPUHostErrorCode;
  readonly serial: number | null;
  readonly phase: 'startup' | 'frame' | 'readback' | 'device' | 'cleanup' | 'callback';
  readonly cause: unknown;
}
/** Something a WebGPU host reports: a failure, with how serious it is. */
export interface WebGPUHostDiagnostic extends WebGPUHostFailure {
  readonly severity: 'error';
}
/** A WebGPU host to make: its canvas and device, its pixel ratio, its limits, whether it reads back, and what it reports to. */
export interface WebGPUHostOptions {
  readonly canvas: HTMLCanvasElement;
  readonly device?: { readonly kind: 'acquire' } | { readonly kind: 'borrow'; readonly device: GPUDevice };
  readonly pixelRatio?: number;
  readonly maxBackingPixels?: number;
  readonly maxCommands?: number;
  readonly maxClipRectangles?: number;
  readonly maxPreparedVertices?: number;
  readonly maxClipEdgeTests?: number;
  readonly maxUploadBytes?: number;
  readonly maxPendingUploadBytes?: number;
  readonly maxPendingFrames?: number;
  readonly maxReadbackBytes?: number;
  readonly enableReadback?: boolean;
  readonly onDiagnostic?: (diagnostic: WebGPUHostDiagnostic) => unknown;
}
/** The pixels of a frame read back: its frame, size, format, color space and alpha, and its bytes. */
export interface WebGPUReadback {
  readonly serial: number;
  readonly frameId: number;
  readonly width: number;
  readonly height: number;
  readonly format: 'rgba8unorm';
  readonly sourceFormat: 'rgba8unorm' | 'bgra8unorm';
  readonly colorSpace: 'srgb';
  readonly alphaMode: 'premultiplied';
  readonly bytes: Uint8Array;
}
/** A WebGPU host as it is now: its state, frames and bytes pending, and its failures. */
export interface WebGPUHostStatus {
  readonly state: WebGPUHostState;
  readonly lastSerial: number;
  readonly pendingFrames: number;
  readonly pendingUploadBytes: number;
  readonly pendingReadbackBytes: number;
  readonly firstFailure: WebGPUHostFailure | null;
  readonly callbackFailureCount: number;
  readonly lastCallbackFailure: WebGPUHostFailure | null;
  readonly cleanupOutcome: 'not-started' | 'pending' | 'safe' | 'unsafe';
}
/** Pixels read back from a shared frame, with their alpha mode and device generation. */
export interface SharedWebGPUReadback extends Omit<WebGPUReadback, 'alphaMode'> {
  readonly alphaMode: 'premultiplied' | 'opaque';
  readonly generation: number;
}
/** A shared WebGPU host as it is now: its host status, the bytes pending, and its resources. */
export interface SharedWebGPUHostStatus {
  readonly host: WebGPUHostStatus;
  readonly pendingGeometryBytes: number;
  readonly pendingColorBytes: number;
  readonly pendingCanonicalBytes: number;
  readonly resources: SharedHostResourceStatus;
}
/** A layer drawn once and kept on the GPU: update it, or dispose of it. */
export interface SharedWebGPULayer2D {
  readonly state: 'empty' | 'ready' | 'stale' | 'disposed';
  /**
   * Bake a transparent Engine capture. The current revision remains usable until the replacement completes, and stays
   * when the bake fails, as it does with `WEBGPU_OUT_OF_MEMORY` when the device has no room for one of its pictures.
   */
  update(frame: SharedRenderFrame2D): Promise<void>;
  dispose(): void;
}
type LayerRGB = readonly [number, number, number];
/** How a kept layer is tinted when it is placed: its bounds and its multiplied and added color. */
export interface SharedWebGPULayerEffect2D {
  /** Half-open rectangle in logical frame coordinates. */
  readonly bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly multiply?: LayerRGB;
  readonly add?: LayerRGB;
}
/** Where a kept layer is placed in a frame, how large, and with what effect. */
export interface SharedWebGPULayerPlacement2D {
  readonly layer: SharedWebGPULayer2D;
  /** Destination bounds in logical frame coordinates, before the host pixel ratio. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly effect?: SharedWebGPULayerEffect2D;
}
/** The kept layers of a host: the bytes they hold, and how many are ready and pending. */
export interface SharedWebGPULayerStatus {
  /** Logical RGBA8 bytes for live targets, including pending and pinned superseded revisions. */
  readonly residentBytes: number;
  readonly readyLayers: number;
  readonly pendingLayers: number;
}
/** A host that draws shared frames with WebGPU: start and stop it, stage frames, read them back, and recover from a lost device. */
export interface SharedWebGPUHost
  extends Pick<SharedRenderHostAdapter, 'sharedFrameProfile' | 'renderSharedFrame' | 'prepareShaders2D'> {
  readonly surface: HTMLCanvasElement;
  start(): Promise<void>;
  stop(): void;
  close(): Promise<void>;
  whenIdle(): Promise<void>;
  /**
   * Uploads images before a frame draws them, a few milliseconds at a time between frames. Resolves with `true` once
   * all are on the device, and with `false` when some are not, for want of room or because the host ended: those are
   * uploaded by the frame that draws them. `mipmaps` prepares their smaller copies too, for a material that samples
   * them. With `ahead` nobody waits: they are uploaded when there is idle time and room to spare.
   */
  prepareSharedImages?(
    images: readonly (ImageData2D | CompressedImageData2D)[],
    options?: SharedImagePreparation
  ): Promise<boolean>;
  /**
   * Lets the picture on the screen stay for up to `waitMs` when one frame brings more than 64 MiB of new images: such
   * a frame is refused with `WEBGPU_BACKPRESSURE`, some of its images are uploaded, and the caller asks for the frame
   * again at the next beat. Zero, as at the start, draws each frame at once. A frame to be read back is never held.
   */
  holdLargeFrames?(waitMs: number): void;
  getStatus(): WebGPUHostStatus;
  setTimeout(callback: () => void, delayMs: number): () => void;
  getSessionStatus(): SharedDeviceSessionStatus<WebGPUHostFailure>;
  whenReady(): Promise<void>;
  recover(device?: GPUDevice): Promise<void>;
  stageSharedFrame(frame: SharedRenderFrame2D, options?: SharedFrameUploadOptions): SharedFrameUpload;
  requestReadback(): Promise<SharedWebGPUReadback>;
  getSharedStatus(): SharedWebGPUHostStatus;
  /** Where the memory of 2D images is, and how the device's part of it is kept. */
  getTextureStatus?(): SharedTextureStatus;
  /** Draw calls of the last frame encoded: its batches, a pass for each effect, kept layers and the copy to the canvas. */
  getFrameDrawCalls(): number;
  /** Enable shared 2D preparation counts. Read the last completed ordinary batch plan, if any. */
  observeSharedPreparation?(): () => SharedPreparationSample2D | undefined;
  /** A new kept layer, empty until its first update. The Host must be made with `enableLayers: true`. */
  createSharedLayer2D(): SharedWebGPULayer2D;
  /** Draw a frame over kept layers: the layers in painter order over the frame's clear, then the frame. */
  renderSharedFrameWithLayers(frame: SharedRenderFrame2D, layers: readonly SharedWebGPULayerPlacement2D[]): undefined;
  getSharedLayerStatus(): SharedWebGPULayerStatus;
  /**
   * The compressed formats a frame's pages may hold: those whose texture-compression feature the device has, in the
   * order `'astc-4x4'`, `'bc7'`, `'etc2-rgba8'`. A Host that makes its device asks for each of these features its
   * adapter offers; a borrowed device keeps the features it was made with. Empty until the Host is ready, while its
   * device is lost or being replaced, and once it is stopped or closed. A frame with a compressed page in a format
   * not listed is refused with `WEBGPU_FRAME_PROFILE_UNSUPPORTED`.
   */
  readonly compressedPageFormats?: readonly CompressedImageFormat2D[];
}
type Ticket = ReturnType<typeof deferred<WebGPUReadback | SharedWebGPUReadback>> & { bound: boolean };
/** Preallocated ownership until a returned target is registered or destroyed. */
interface RawTargetSlot {
  readonly requestId: number;
  texture: GPUTexture | undefined;
  destroy: (() => void) | undefined;
  cleanupAttempted: boolean;
  logicalByteLength?: number;
  diagnosticUnknown?: boolean;
}
type NativeCapture = {
  device: GPUDevice;
  lost: Promise<GPUDeviceLostInfo>;
  limits: Record<string, number>;
  add: GPUDevice['addEventListener'];
  remove: GPUDevice['removeEventListener'];
  write: GPUQueue['writeBuffer'];
  writeTexture: GPUQueue['writeTexture'];
  submit: GPUQueue['submit'];
  fence: GPUQueue['onSubmittedWorkDone'];
  push: GPUDevice['pushErrorScope'];
  pop: GPUDevice['popErrorScope'];
  buffer: GPUDevice['createBuffer'];
  texture: GPUDevice['createTexture'];
  encoder: GPUDevice['createCommandEncoder'];
  bindGroup: GPUDevice['createBindGroup'];
  sampler: GPUDevice['createSampler'];
  shader: GPUDevice['createShaderModule'];
  pipeline: GPUDevice['createRenderPipelineAsync'];
  lazyPipeline: GPUDevice['createRenderPipeline'];
  compressedFormats: readonly CompressedImageFormat2D[];
};
/** Each compressed page format, with the device feature that samples it, in the order a Host lists them. */
const COMPRESSED_PAGE_FEATURES = [
  ['astc-4x4', 'texture-compression-astc'],
  ['bc7', 'texture-compression-bc'],
  ['etc2-rgba8', 'texture-compression-etc2']
] as const;
const NO_COMPRESSED_FORMATS: readonly CompressedImageFormat2D[] = Object.freeze([]);
/**
 * The rows of `COMPRESSED_PAGE_FEATURES` whose feature a set of features has: an adapter's or a device's. A value that
 * is not a set of features, such as a device stand-in without one, has none.
 */
function offeredCompression(features: unknown, gate: () => void): (typeof COMPRESSED_PAGE_FEATURES)[number][] {
  if (!isObject(features)) return [];
  const has = (features as { readonly has?: unknown }).has;
  gate();
  if (typeof has !== 'function') return [];
  const offered: (typeof COMPRESSED_PAGE_FEATURES)[number][] = [];
  for (const row of COMPRESSED_PAGE_FEATURES) {
    const present = has.call(features, row[1]) === true;
    gate();
    if (present) offered.push(row);
  }
  return offered;
}
/** The compressed page formats a device's features sample, frozen. */
function compressedFormatsOf(features: unknown, gate: () => void): readonly CompressedImageFormat2D[] {
  const offered = offeredCompression(features, gate);
  return offered.length === 0 ? NO_COMPRESSED_FORMATS : Object.freeze(offered.map(([format]) => format));
}
/**
 * The bytes of one row a page is written in, and how many rows of texels it covers: a row of RGBA8 texels, or a row
 * of 4 x 4 blocks of 16 bytes for a compressed format.
 */
function pageRowLayout(format: ImageResidencyFormat, width: number): { bytes: number; texels: 1 | 4 } {
  return format === 'rgba8unorm-srgb' || format === 'rgba8unorm'
    ? { bytes: 4 * width, texels: 1 }
    : { bytes: 16 * (width / 4), texels: 4 };
}
const DEVICE_LIMIT_KEYS = [
  'maxTextureDimension2D',
  'maxBufferSize',
  'maxVertexBuffers',
  'maxVertexAttributes',
  'maxVertexBufferArrayStride',
  'maxColorAttachments',
  'maxColorAttachmentBytesPerSample',
  'maxBindGroups',
  'maxBindingsPerBindGroup',
  'maxSampledTexturesPerShaderStage',
  'maxSamplersPerShaderStage',
  'maxUniformBuffersPerShaderStage',
  'maxUniformBufferBindingSize',
  'maxBindGroupsPlusVertexBuffers',
  'maxInterStageShaderVariables'
] as const;
interface GenerationOwner {
  readonly number: number;
  readonly device: GPUDevice;
  readonly pool: ReturnType<typeof createWebGPURetentionPool>;
  readonly cache: ReturnType<typeof createWebGPUBindingCache>;
  readonly epoch: object;
  readonly format: 'rgba8unorm' | 'bgra8unorm';
  readonly alpha: 'premultiplied' | 'opaque';
  /** The compressed page formats this generation's device samples. */
  readonly compressedFormats: readonly CompressedImageFormat2D[];
  readonly fence: GPUQueue['onSubmittedWorkDone'];
  readonly pop: () => Promise<GPUError | null>;
  readonly native: {
    write: GPUQueue['writeBuffer'];
    writeTexture: GPUQueue['writeTexture'];
    submit: GPUQueue['submit'];
    push: GPUDevice['pushErrorScope'];
    buffer: GPUDevice['createBuffer'];
    texture: GPUDevice['createTexture'];
    bindGroup: GPUDevice['createBindGroup'];
    encoder: GPUDevice['createCommandEncoder'];
    configure: GPUCanvasContext['configure'];
    unconfigure: GPUCanvasContext['unconfigure'];
    currentTexture: GPUCanvasContext['getCurrentTexture'];
  };
  invalidated: boolean;
  unknown: boolean;
  diagnosticUnknown?: boolean;
  finishReadbackLossWait?: () => void;
}
/** One baked target of a kept layer, on the generation that made it; frames that sample it pin it. */
interface LayerRevision {
  readonly owner: GenerationOwner;
  readonly resource: OwnedWebGPUTexture;
  view: GPUTextureView | undefined;
  readonly bytes: number;
  pins: number;
  retained: boolean;
}
type LayerSlot = SharedLayerSlot2D<LayerRevision>;
type LayerWrite = SharedLayerWrite2D<LayerRevision>;
type LayerInput = { readonly write: LayerWrite } | { readonly placements: readonly SharedWebGPULayerPlacement2D[] };
type LayerRead = SharedLayerRead2D<LayerRevision>;
type PagePlan = SharedPagePlan2D<WebGPUPage>;
type PageEntry = SharedPageEntry2D<WebGPUPage>;
/** What a submission draws from the residence of the Host, until it retires. */
interface PageUse {
  readonly plan: PagePlan;
  /** What the frames that wrote the pages it borrows are told of their errors. */
  readonly validations: Set<Promise<void>>;
  touchedQueue: boolean;
}
/** `regions` is the region table as its buffer holds it, present when a draw of the frame has a region. */
type SharedPlan = {
  storage: SharedSubmissionStorage2D;
  imagePlan: PagePlan;
  projections: (Uint8Array<ArrayBuffer> | undefined)[];
  canonicalBytes: number;
  ticket: Ticket | undefined;
  batch: PreparedSharedBatchPlan2D;
  regions: Uint32Array<ArrayBuffer> | undefined;
  /** A bake into a kept layer: its target replaces the working target, and nothing reaches the canvas. */
  layerWrite: LayerWrite | undefined;
  /** Kept layers drawn over the clear before the frame's own draws. */
  layerReads: LayerRead[] | undefined;
  /** Where the frame's rows and blocks go, planned when the frame is submitted. */
  uploads?: SharedUploadLayout2D;
  /** The copies of targets that custom shaders of the frame read, or undefined for none. */
  screens?: SharedScreenReads2D | undefined;
};
interface SharedRecipe {
  effectTargets: { resource: OwnedWebGPUTexture; view: GPUTextureView }[];
  effects: Map<PreparedEffect2D, Map<SharedEffectPass, GPUBindGroup>>;

  /** The vertex buffer that holds a draw's rows, and the index of its first row there. */
  vertices: Map<PackedSharedDraw2D, { readonly buffer: GPUBuffer; readonly first: number }>;
  bindings: Map<PackedSharedDraw2D, GPUBindGroup>;
  regionBindings: Map<PackedSharedDraw2D, GPUBindGroup>;
  color: { resource: OwnedWebGPUTexture; view: GPUTextureView };
  /** Absent for a bake, which has no copy to the canvas. */
  resolveBinding: GPUBindGroup | undefined;
  layerBindings: GPUBindGroup[];
  /** Present when a draw or a filter of the frame runs a custom shader. */
  shaders?: SharedShaderRecipe;
}
type Target = { resource: OwnedWebGPUTexture; view: GPUTextureView };
/** What the custom shaders of a frame bind, held by the frame whatever the programs of the Host become. */
interface SharedShaderRecipe {
  readonly programs: WebGPUShaderPrograms2D;
  readonly draws: Map<PackedSharedDraw2D, { role: WebGPUShaderRole2D; binding: GPUBindGroup; reads: boolean }>;
  /** For each group with filters, in order. */
  readonly filters: Map<PreparedEffect2D, { role: WebGPUShaderRole2D; binding: GPUBindGroup; reads: boolean }[]>;
  /** By the depth of the target a copy is of. */
  readonly screens: Map<number, Target>;
}
type StageWrite =
  | {
      kind: 'buffer';
      buffer: GPUBuffer;
      data: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer> | Uint8Array<ArrayBuffer>;
      unit: number;
      offset: number;
    }
  | {
      kind: 'texture';
      texture: GPUTexture;
      data: Uint8Array<ArrayBuffer>;
      width: number;
      height: number;
      /** Bytes of one row written, and the rows of texels it covers: 1, or 4 for a row of compressed blocks. */
      rowBytes: number;
      rowTexels: 1 | 4;
      offset: number;
      mipLevel: number;
    };
interface StageSignal {
  signal: CancellationSignal;
  add: CancellationSignal['addEventListener'];
  remove: CancellationSignal['removeEventListener'];
  aborted: boolean;
  abortFailure: EgretError | undefined;
  readingReason: boolean;
}
interface StageRecord {
  readonly deadline: number;
  plan: SharedPlan | undefined;
  readonly frameId: number;
  readonly generation: number;
  readonly done: ReturnType<typeof deferred<void>>;
  readonly ready: ReturnType<typeof deferred<SharedFrameUploadReady>>;
  readonly native: ReturnType<typeof deferred<void>>;
  signal: StageSignal | undefined;
  phase: 'admitted' | 'uploading' | 'proof' | 'ready' | 'submitted' | 'revoked';
  failure: EgretError | undefined;
  returned: boolean;
  listener: (() => void) | undefined;
  removeOnce: boolean;
  cancelDeadline: (() => void) | undefined;
  recipe: SharedRecipe | undefined;
  writes: StageWrite[];
  cursor: number;
  outcomes: Promise<void>[];
  touched: boolean;
  proofStarted: boolean;
  proofSettled: boolean;
  inside: boolean;
}
interface Submission {
  owner?: GenerationOwner;
  stage?: StageRecord;
  batchPlan: PreparedSharedBatchPlan2D;
  shared?: {
    frame: SharedRenderFrame2D;
    draws: PackedSharedDraw2D[];
    colorBytes: number;
    canonicalBytes: number;
    rawTargets: RawTargetSlot[];
  };
  serial: number;
  upload: number;
  readback: number;
  textureBytes: number;
  geometryBytes: number;
  resources: OwnedWebGPUBuffer[];
  textures: OwnedWebGPUTexture[];
  views: GPUTextureView[];
  bindings: GPUBindGroup[];
  projectionPlan: ProjectionPlan2D | undefined;
  projections: (Uint8Array<ArrayBuffer> | undefined)[];
  imageUse: PageUse | undefined;
  /** One transparent texel: what the draws of a page the device had no room for sample in this frame. */
  blankPage?: WebGPUPage;
  /** The device had no memory for something of this frame. Its other errors follow from that. */
  outOfMemory?: EgretError;
  bufferPlan: RetentionPlan;
  bufferClaimed: boolean;
  bufferLeases: (RetentionLease | undefined)[];
  bufferReturns: RetentionReturnPlan | undefined;
  retiring: boolean;
  bindingCandidates: (DrawBindingCandidate & { image: PageEntry | undefined })[];
  outcome: Promise<void>;
  completion: Promise<void>;
  failure: EgretError | undefined;
  unsafe: boolean;
  retired: boolean;
  layerWrite?: LayerWrite | undefined;
  layerReads?: LayerRead[] | undefined;
}
function error(code: WebGPUHostErrorCode, cause?: unknown, details?: EgretError['details']): EgretError {
  return new EgretError(code, { cause, details });
}
/** Private control-flow origin; callers receive only publicError, never this signal. */
class ClassifiedWebGPUFailure {
  public constructor(
    public readonly code: WebGPUHostErrorCode,
    public readonly original: unknown = undefined,
    public readonly publicError: EgretError = error(code, original)
  ) {}
}
function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}
const SHARED_OPTIONS = new WeakMap<object, SharedWebGPUConfiguration>();
/** A Host with layers draws a placement plainly, and with an effect when it was made with effects. */
function layerVariants(options: SharedWebGPUConfiguration): readonly boolean[] {
  return options.enableEffects ? [false, true] : [false];
}

/** The sole lifecycle/submission authority; resource helpers only record settled ownership. */
class WebGPUHostImplementation {
  public readonly surface: HTMLCanvasElement;
  private readonly options: SharedWebGPUConfiguration;
  private borrowed: GPUDevice | undefined;
  private borrowedPolicy = false;
  private readonly callback: ((diagnostic: WebGPUHostDiagnostic) => unknown) | undefined;
  private state: WebGPUHostState | 'lost' | 'restoring' = 'new';
  private starting: Promise<void> | undefined;
  private startingPending = false;
  private closing: Promise<void> | undefined;
  private busy = false;
  private cpu = deferred<void>();
  private firstFailure: WebGPUHostFailure | null = null;
  private callbackFailureCount = 0;
  private lastCallbackFailure: WebGPUHostFailure | null = null;
  private cleanupOutcome: WebGPUHostStatus['cleanupOutcome'] = 'not-started';
  private unsafeCause: unknown;
  private unsafe = false;
  private finalizing = false;
  private lastSerial = 0;
  private pendingUploadBytes = 0;
  private pendingReadbackBytes = 0;
  private pendingTextureBytes = 0;
  private pendingGeometryBytes = 0;
  private pendingColorBytes = 0;
  private pendingCanonicalBytes = 0;
  private frameDrawCalls = 0;
  private readonly ledger = new Set<Submission>();
  private readonly batchScratch = new PreparedBatchScratch2D();
  /** The prepared draws of the last frame. A Host that is not active keeps none. */
  private readonly retention = new SharedPreparationRetention2D();
  // Fixed-size observations only; original records/native owners still authorize every transition.
  private readonly resourceCpu = createPageCopyDiagnostics();
  private readonly resourceUnknown = createUnknownNativeDiagnostics();
  private readonly resourceReuse = createReuseDiagnostics();
  private readonly resourceHighPending = createPendingHighWater();
  private readonly resourceHighImages = createImagesHighWater();
  private readonly resourceTotals = createResourceTotals();
  private resourceSaturated = false;
  private imageEpoch = {};
  private bufferPool = createWebGPURetentionPool(this.imageEpoch, this.resourceReuse);
  private bindingCache = createWebGPUBindingCache(this.imageEpoch);
  // Detached allocations retain an explicit owner even when an earlier native
  // destroy throws. Unknown destruction is charged permanently and never retried.
  private readonly bufferCleanup = new Set<RetentionHandle>();
  private closingBuffers: readonly RetentionHandle[] = [];
  private imageEnabled = false;
  private readonly residency: SharedPageResidency2D<WebGPUPage>;
  private readonly memory: MemoryWatch;
  /** Uploads pictures between frames, before one draws them. */
  private readonly preparation: PagePreparation2D<WebGPUPage>;
  private readonly turns: PreparationTurns<WebGPUPage>;
  private largeFrameWait = 0;
  /** What the system asked for while a frame was being made, answered when it is. */
  private memoryCall: MemoryCall | undefined;
  /** Pages no longer found whose textures are not known to be deleted. */
  private readonly imageCleanup = new Set<PageEntry>();
  private ticket: Ticket | undefined;
  private device: GPUDevice | undefined;
  private destroyDevice: (() => void) | undefined;
  private context: GPUCanvasContext | undefined;
  private configure: ((configuration: GPUCanvasConfiguration) => void) | undefined;
  private unconfigure: (() => void) | undefined;
  private currentTexture: (() => GPUTexture) | undefined;
  private configured = false;
  private format: 'rgba8unorm' | 'bgra8unorm' = 'rgba8unorm';
  private limits = { maxTextureDimension2D: 0, maxBufferSize: 0 };
  private readonly sharedPipelines = new Map<
    string,
    { pipeline: GPURenderPipeline; layout: GPUBindGroupLayout; regions: GPUBindGroupLayout | undefined }
  >();
  private readonly sharedSamplers = new Map<string, GPUSampler>();
  private effectPipelines = new Map<SharedEffectPass, { pipeline: GPURenderPipeline; layout: GPUBindGroupLayout }>();
  /** The layer pipelines of a Host made with layers, without and with an effect. */
  private readonly layerPipelines = new Map<boolean, { pipeline: GPURenderPipeline; layout: GPUBindGroupLayout }>();
  private readonly layers = new SharedLayerLedger2D<SharedWebGPULayer2D, LayerRevision>();
  private layerBytes = 0;
  private resolvePipeline: GPURenderPipeline | undefined;
  private resolveLayout: GPUBindGroupLayout | undefined;
  private push: ((filter: GPUErrorFilter) => void) | undefined;
  private pop: (() => Promise<GPUError | null>) | undefined;
  private write: GPUQueue['writeBuffer'] | undefined;
  private writeTexture: GPUQueue['writeTexture'] | undefined;
  private submit: GPUQueue['submit'] | undefined;
  private fence: GPUQueue['onSubmittedWorkDone'] | undefined;
  private buffer: GPUDevice['createBuffer'] | undefined;
  private texture: GPUDevice['createTexture'] | undefined;
  private bindGroup: GPUDevice['createBindGroup'] | undefined;
  private encoder: GPUDevice['createCommandEncoder'] | undefined;
  /**
   * What makes a pipeline that repeats a region, inside the error scopes of the frame that first needs it. The
   * pipeline is used in that frame's commands at once, so it is made by the method that returns it, not a promise.
   */
  private shaderModule: GPUDevice['createShaderModule'] | undefined;
  private lazyPipeline: GPUDevice['createRenderPipeline'] | undefined;
  /** The custom shaders of this Host. Their module loads with the first one; until then `shaderWants` keeps what was asked. */
  private shaders: WebGPUShaderPrograms2D | undefined;
  private shaderLoading: Promise<void> | undefined;
  private shaderWants: Parameters<SharedShaderAdmission2D>[] = [];
  private removeListener: (() => void) | undefined;
  // Pending borrowed device.lost retains only this detachable cell after lease return.
  private lossCell: { notify?: (cause: unknown) => void; unknown?: (cause: unknown) => void } = {};
  private generation = 0;
  private attempt = 0;
  private episodeAttempts = 0;
  private generationFailure: WebGPUHostFailure | null = null;
  private owner: GenerationOwner | undefined;
  private readonly usedDevices = new WeakSet<object>();
  private readiness: ReturnType<typeof deferred<void>> | undefined;
  private readinessPending = false;
  private recoveryAttempt:
    | {
        barrier: ReturnType<typeof deferred<void>>;
        actual: Promise<void>;
        wait: AwakeWait;
        failure: EgretError | undefined;
        cancelled: boolean;
        cancelTimer: (() => void) | undefined;
      }
    | undefined;
  private stagePumpScheduled = false;
  private cancelStagePump: (() => void) | undefined;
  private monotonicNow: (() => number) | undefined;
  private now(): number {
    this.monotonicNow ??= globalThis.performance.now.bind(globalThis.performance);
    return this.monotonicNow();
  }
  private timers: { set: typeof globalThis.setTimeout; clear: typeof globalThis.clearTimeout } | undefined;

  public constructor(input: SharedWebGPUHostOptions) {
    try {
      const admitted = admitSharedWebGPUOptions(input);
      this.surface = admitted.surface;
      Object.defineProperty(this, 'surface', { writable: false, configurable: false });
      this.options = admitted.configuration;
      this.residency = new SharedPageResidency2D({
        readyBytes: admitted.configuration.maxReadyPageBytes,
        budgetBytes: sharedPageBudget2D(readDeviceMemory()),
        answersLater: true,
        detached: entry => {
          if (entry.resource === undefined) return;
          this.imageCleanup.add(entry);
          this.bindingCache.invalidateTexture(entry.resource);
        }
      });
      this.memory = new MemoryWatch(admitted.surface, call => this.answerMemory(call));
      this.preparation = new PagePreparation2D(this.residency, this.preparationPort(), () => this.now());
      this.turns = new PreparationTurns(this.preparation, this.preparationHost(), () => this.now());
      this.retention.targets = new EffectTargetSizes2D();
      this.borrowed = admitted.borrowed;
      this.callback = admitted.callback;
      SHARED_OPTIONS.set(this, admitted.configuration);
    } catch (cause) {
      throw error('WEBGPU_OPTIONS_INVALID', cause);
    }
    this.borrowedPolicy = this.borrowed !== undefined;
    targetHosts.set(this, {
      generation: () => this.generation,
      retained: () => this.layerBytes,
      create: () => this.createLayer(true),
      coded: SHARED_OPTIONS.get(this)!.blendSpace === 'srgb',
      ratio: () => SHARED_OPTIONS.get(this)!.pixelRatio,
      read: async (surface, width, height) => {
        const revision = this.layers.slots.get(surface)?.ready;
        if (!revision || surface.state !== 'ready' || this.busy) throw new EgretError('RENDER_TARGET_STALE');
        const bytes = targetReaders.bytes!(
          'WEBGPU',
          width,
          height,
          this.options.maxReadbackBytes,
          this.pendingReadbackBytes
        );
        this.pendingReadbackBytes += bytes;
        revision.pins++;
        try {
          this.sampleResourcePending();
          const { readTargetGPU } = await targetReaders.load!();
          if (surface.state !== 'ready' || revision.owner.invalidated) throw new EgretError('RENDER_TARGET_STALE');
          return await readTargetGPU(revision.owner.device, revision.resource.texture, width, height);
        } finally {
          this.pendingReadbackBytes -= bytes;
          this.layers.unpin(revision);
          this.sweepLayers();
        }
      }
    });
    const admittedSpace = SHARED_OPTIONS.get(this)!.blendSpace;
    Object.defineProperties(this, {
      sharedFrameProfile: { value: SHARED_FRAME_PROFILE_2D, enumerable: true },
      // The space this Host mixes in; an Engine's frames record it.
      sharedBlendSpace: { value: admittedSpace, enumerable: true },
      renderSharedFrame: {
        value: (frame: SharedRenderFrame2D): undefined => this.renderSharedOwnedFrame(frame) as undefined,
        enumerable: true
      },
      getSessionStatus: {
        value: () =>
          Object.freeze({
            state: this.state === 'active' ? 'ready' : this.state,
            generation: this.generation,
            attempt: this.attempt,
            firstFailure: this.firstFailure,
            generationFailure: this.generationFailure
          }),
        enumerable: true
      },
      whenReady: { value: () => this.sharedWhenReady(), enumerable: true },
      recover: { value: (device?: GPUDevice) => this.recoverShared(device), enumerable: true },
      stageSharedFrame: {
        value: (frame: SharedRenderFrame2D, options?: SharedFrameUploadOptions) =>
          this.renderSharedOwnedFrame(frame, { options }),
        enumerable: true
      },
      observeSharedPreparation: {
        value: (): (() => SharedPreparationSample2D | undefined) => this.retention.observe()
      },
      getFrameDrawCalls: {
        value: (): number => this.frameDrawCalls,
        enumerable: true
      },
      getSharedStatus: {
        value: (): SharedWebGPUHostStatus =>
          Object.freeze({
            host: this.getStatus(),
            pendingGeometryBytes: this.pendingGeometryBytes,
            pendingColorBytes: this.pendingColorBytes,
            pendingCanonicalBytes: this.pendingCanonicalBytes,
            resources: this.resourceStatus()
          }),
        enumerable: true
      },
      prepareShaders2D: {
        value: (shaders: readonly SharedShader2D[]): Promise<void> => this.prepareShaders([...shaders]),
        enumerable: true
      },
      createSharedLayer2D: { value: (): SharedWebGPULayer2D => this.createLayer(), enumerable: true },
      renderSharedFrameWithLayers: {
        value: (frame: SharedRenderFrame2D, layers: readonly SharedWebGPULayerPlacement2D[]): undefined => {
          this.active();
          if (!SHARED_OPTIONS.get(this)?.enableLayers) throw error('WEBGPU_LAYER_DISABLED');
          return this.renderSharedOwnedFrame(frame, undefined, { placements: layers }) as undefined;
        },
        enumerable: true
      },
      getSharedLayerStatus: { value: (): SharedWebGPULayerStatus => this.layerStatus(), enumerable: true },
      compressedPageFormats: {
        get: (): readonly CompressedImageFormat2D[] => this.sampledCompressedFormats(),
        enumerable: true
      }
    });
  }
  /** The compressed page formats of the device frames are drawn with now; none while no frame can be drawn. */
  private sampledCompressedFormats(): readonly CompressedImageFormat2D[] {
    const owner = this.owner;
    return this.state === 'active' && owner !== undefined && !owner.invalidated
      ? owner.compressedFormats
      : NO_COMPRESSED_FORMATS;
  }
  /** A revision is ready while the Host is on the generation that baked it. */
  private layerReady(revision: LayerRevision | undefined): revision is LayerRevision {
    return revision !== undefined && revision.owner === this.owner && !revision.owner.invalidated;
  }
  private createLayer(target = false): SharedWebGPULayer2D {
    this.active();
    if (this.busy) throw error('WEBGPU_REENTRANT');
    if (!target && !SHARED_OPTIONS.get(this)?.enableLayers) throw error('WEBGPU_LAYER_DISABLED');
    if (this.layers.slots.size >= MAX_LAYER_HANDLES) throw error('WEBGPU_LAYER_BUDGET');
    const slot = this.layers.open();
    const host = this;
    const handle: SharedWebGPULayer2D = Object.freeze({
      get state() {
        return host.layers.state(slot, host.state, revision => host.layerReady(revision));
      },
      update: (frame: SharedRenderFrame2D) => this.updateLayer(slot, frame),
      dispose: () => this.disposeLayer(handle, slot)
    });
    this.layers.slots.set(handle, slot);
    return handle;
  }
  private layerStatus(): SharedWebGPULayerStatus {
    // A ready handle is one whose state says so: the Host is active on the generation that baked it.
    return this.layers.status(revision => this.state === 'active' && this.layerReady(revision), this.layerBytes);
  }
  /** Loads the module of custom shaders, once. While it cannot be had, objects are drawn without their shaders. */
  private loadShaders(): Promise<void> {
    return (this.shaderLoading ??= import('./webgpuShader2D.js').then(
      ({ WebGPUShaderPrograms2D }) => {
        if (this.closing) return;
        const { blendSpace } = SHARED_OPTIONS.get(this)!;
        this.shaders = new WebGPUShaderPrograms2D(
          this,
          blendSpace === 'srgb',
          () => this.now(),
          (isDone, over) =>
            new AwakeWait(this.surface, HELD_DEVICE_MS, () => this.now()).watch(
              (run, delayMs) => void this.setTimeout(run, delayMs),
              isDone,
              over
            )
        );
        this.attachShaders();
        for (const [shader, draw] of this.shaderWants) this.shaders.admit(shader, draw);
        this.shaderWants = [];
      },
      (cause: unknown) => {
        // Asked again a while later: the page may have been without its network.
        this.setTimeout(() => (this.shaderLoading = undefined), 2000);
        throw cause;
      }
    ));
  }
  /** Gives the programs the device frames are drawn with now. */
  private attachShaders(): void {
    const { shaders, device, state } = this;
    if (shaders === undefined || device === undefined || state !== 'active') return;
    // Read when a program compiles, so that a device without one of these refuses that program and nothing else.
    const native = <K extends keyof GPUDevice>(key: K): GPUDevice[K] => this.method(device, key, () => undefined);
    shaders.attach({
      module: this.shaderModule!,
      pipeline: descriptor => native('createRenderPipelineAsync')(descriptor),
      groupLayout: descriptor => native('createBindGroupLayout')(descriptor),
      pipelineLayout: descriptor => native('createPipelineLayout')(descriptor),
      push: this.push!,
      pop: this.pop!
    });
  }
  /** Which custom shaders a frame runs. A frame without any asks nothing. */
  private shaderAdmission(frame: SharedRenderFrame2D): SharedShaderAdmission2D | undefined {
    if (frame.shaders === undefined) return undefined;
    if (this.shaders === undefined) {
      this.shaderWants = [];
      this.loadShaders().catch(() => undefined);
    }
    this.shaders?.begin();
    return (shader, draw) => {
      if (this.shaders !== undefined) return this.shaders.admit(shader, draw);
      this.shaderWants.push([shader, draw]);
      return false;
    };
  }
  private async prepareShaders(shaders: readonly SharedShader2D[], frame?: SharedRenderFrame2D): Promise<void> {
    if (this.shaders === undefined) {
      if (this.closing) return;
      await this.loadShaders();
    }
    // A Host that has failed or was stopped compiles nothing any more, so nothing is to wait for it.
    if (this.state === 'failed' || this.state === 'stopped') return;
    await this.shaders?.prepare(shaders, frame);
  }
  private async updateLayer(slot: LayerSlot, frame: SharedRenderFrame2D): Promise<void> {
    // A layer is drawn once: it waits for the shaders it is to be drawn with.
    const shaders = this.state === 'active' ? readOwnedSharedFrame(frame)?.shaders : undefined;
    if (shaders !== undefined) await this.prepareShaders(shaders, frame);
    const write = (): Promise<void> =>
      this.layers.write(slot, {
        disposed: () => error('WEBGPU_LAYER_DISPOSED'),
        admit: () => {
          this.active();
          if (this.busy) throw error('WEBGPU_REENTRANT');
        },
        pending: () => error('WEBGPU_LAYER_PENDING'),
        render: write => this.renderSharedOwnedFrame(frame, undefined, { write })
      });
    return shaders === undefined
      ? write()
      : writeWithAllShaders({
          write,
          heldBack: () => this.shaders?.heldBack ?? 0,
          wait: () => new Promise(resolve => this.setTimeout(resolve, 16)),
          notReady: () => error('WEBGPU_LAYER_NOT_READY')
        });
  }
  private disposeLayer(handle: SharedWebGPULayer2D, slot: LayerSlot): void {
    if (!this.layers.retire(handle, slot, () => error('WEBGPU_LAYER_DISPOSED'))) return;
    if (!this.busy) {
      this.busy = true;
      this.cpu = deferred<void>();
      try {
        this.sweepLayers();
      } finally {
        this.busy = false;
        this.cpu.resolve();
      }
    }
  }
  private sweepLayers(): void {
    for (const revision of this.layers.garbage) {
      this.layers.garbage.delete(revision);
      this.layerBytes -= revision.bytes;
      const failures = cleanupWebGPUTexture(revision.resource);
      if (failures.length) {
        this.noteUnknownResource(revision.resource);
        for (const cause of failures) this.fail('WEBGPU_RENDER_FAILED', cause, 'cleanup', null, true);
      }
    }
  }
  /** Reads every placement before any native work; a later getter may dispose an earlier revision. */
  private readLayers(
    input: readonly SharedWebGPULayerPlacement2D[],
    frameWidth: number,
    frameHeight: number,
    refuse: (code: WebGPUHostErrorCode) => never
  ): LayerRead[] {
    if (!Array.isArray(input)) refuse('WEBGPU_LAYER_INVALID');
    const count = input.length;
    if (count > MAX_LAYER_HANDLES) refuse('WEBGPU_LAYER_BUDGET');
    if (!Number.isSafeInteger(count) || count < 0) refuse('WEBGPU_LAYER_INVALID');
    const options = SHARED_OPTIONS.get(this)!,
      reads: LayerRead[] = [];
    const invalid: () => never = () => refuse('WEBGPU_LAYER_INVALID'),
      effectInvalid: () => never = () => refuse('WEBGPU_LAYER_EFFECT_INVALID');
    for (let index = 0; index < count; index++) {
      const item = input[index];
      if (!item || typeof item !== 'object') invalid();
      const { layer, x, y, width, height, effect } = item;
      const light =
        effect === undefined
          ? undefined
          : readSharedLayerEffect2D(
              options.enableEffects,
              options.pixelRatio,
              effect,
              frameWidth,
              frameHeight,
              effectInvalid
            );
      this.active();
      const slot = this.layers.slots.get(layer);
      if (!slot) invalid();
      const revision = slot.ready;
      if (!this.layerReady(revision)) refuse('WEBGPU_LAYER_NOT_READY');
      reads.push(readSharedLayerPlacement2D(revision, x, y, width, height, options.pixelRatio, light, invalid));
    }
    if (reads.some(read => !read.revision.retained)) refuse('WEBGPU_LAYER_NOT_READY');
    return reads;
  }
  /**
   * Settles what a retired frame did to kept layers: its readers let go of their revisions, and a bake publishes its
   * target after the completion proof, or gives it back. The bake's target leaves the frame's textures either way.
   */
  private finishLayerRecord(record: Submission): void {
    this.layers.releaseSamples(record);
    const reads = record.layerReads;
    record.layerReads = undefined;
    for (const read of reads ?? []) this.layers.unpin(read.revision);
    const write = record.layerWrite;
    record.layerWrite = undefined;
    if (!write) {
      this.sweepLayers();
      return;
    }
    const { slot, revision } = write;
    let failure = record.failure;
    if (!failure && slot.disposed) failure = error('WEBGPU_LAYER_DISPOSED');
    if (!failure && (this.state !== 'active' || !this.layerReady(revision))) failure = this.stateError();
    if (!failure && write.short) failure = error('WEBGPU_OUT_OF_MEMORY');
    if (!failure && (this.unsafe || record.unsafe)) failure = error('WEBGPU_CLOSE_UNSAFE', this.unsafeCause);
    if (revision) {
      const index = record.textures.indexOf(revision.resource);
      if (index >= 0) record.textures.splice(index, 1);
      if (!failure) this.layers.publish(slot, revision);
      this.layers.unpin(revision);
    }
    this.sweepLayers();
    if (slot.pending === write) slot.pending = undefined;
    if (!failure && slot.disposed) failure = error('WEBGPU_LAYER_DISPOSED');
    if (failure) write.done.reject(failure);
    else write.done.resolve();
  }
  /**
   * A frame whose native ownership is unknown is not retired: its bake fails, and its target and the revisions it
   * sampled stay charged with it.
   */
  private abandonLayerRecord(record: Submission): void {
    const write = record.layerWrite;
    if (!write) return;
    record.layerWrite = undefined;
    if (write.slot.pending === write) write.slot.pending = undefined;
    write.done.reject(record.failure ?? error('WEBGPU_CLOSE_UNSAFE', this.unsafeCause));
  }
  public getStatus(): WebGPUHostStatus {
    return Object.freeze({
      state: this.state === 'lost' ? 'failed' : this.state === 'restoring' ? 'starting' : this.state,
      lastSerial: this.lastSerial,
      pendingFrames: this.ledger.size,
      pendingUploadBytes: this.pendingUploadBytes,
      pendingReadbackBytes: this.pendingReadbackBytes,
      firstFailure: this.firstFailure,
      callbackFailureCount: this.callbackFailureCount,
      lastCallbackFailure: this.lastCallbackFailure,
      cleanupOutcome: this.cleanupOutcome
    });
  }
  private sampleResourcePending(): void {
    raisePendingHighWater(this.resourceHighPending, this.resourcePending());
  }
  /** What is promised and not yet settled, as the submission ledger counts it. */
  private resourcePending(): SharedResourcePending2D {
    return {
      frames: this.ledger.size,
      uploadCreditBytes: this.pendingUploadBytes,
      pageCreditBytes: this.pendingTextureBytes,
      readbackCreditBytes: this.pendingReadbackBytes,
      geometryCreditBytes: this.pendingGeometryBytes,
      colorCreditBytes: this.pendingColorBytes
    };
  }
  private sampleResourceImages(): void {
    raiseImagesHighWater(this.resourceHighImages, this.resourceImages());
  }
  /** The page images kept ready and pinned now, with their allocation accounting. */
  private resourceImages(): SharedResourceImages2D {
    const pages = this.residency.status();
    return {
      readyBytes: pages.readyBytes,
      readyEntries: pages.readyEntries,
      pinnedReadyBytes: pages.pinnedReadyBytes,
      pinnedReadyEntries: pages.pinnedReadyEntries,
      allocatedLogicalBytes: pages.allocatedBytes,
      reservedCreditBytes: pages.reservedBytes
    };
  }
  private resourceTotal(key: keyof SharedResourceTotals2D, amount: number): void {
    if (addResourceTotal(this.resourceTotals, key, amount)) this.resourceSaturated = true;
  }
  private resourcePageWrite(bytes: number): void {
    this.resourceTotal('pageWriteCalls', 1);
    this.resourceTotal('pageWriteBytes', bytes);
  }
  /** Read-only logical observations; no native call, callback or state transition. */
  private resourceStatus(): SharedHostResourceStatus {
    return sharedResourceStatus({
      pending: this.resourcePending(),
      images: this.resourceImages(),
      cpu: this.resourceCpu,
      reuse: this.resourceReuse,
      unknown: this.resourceUnknown,
      highPending: this.resourceHighPending,
      highImages: this.resourceHighImages,
      totals: this.resourceTotals,
      saturated: this.resourceSaturated,
      ...(this.shaders === undefined ? undefined : { shaders: this.shaders.status() })
    });
  }
  private noteUnknownResource(resource: {
    logicalByteLength?: number;
    diagnosticUnknown?: boolean;
    cleaned?: boolean;
    settlement?: unknown;
  }): void {
    if (
      resource.diagnosticUnknown ||
      resource.settlement === 'destroyed' ||
      resource.settlement === 'context-invalidated'
    )
      return;
    resource.diagnosticUnknown = true;
    const bytes = resource.logicalByteLength ?? 0,
      state = this.resourceUnknown;
    if (bytes > Number.MAX_SAFE_INTEGER - state.knownLogicalBytes || state.objects === Number.MAX_SAFE_INTEGER)
      state.saturated = true;
    state.knownLogicalBytes = Math.min(Number.MAX_SAFE_INTEGER, state.knownLogicalBytes + bytes);
    state.objects = Math.min(Number.MAX_SAFE_INTEGER, state.objects + 1);
    state.highKnownLogicalBytes = Math.max(state.highKnownLogicalBytes, state.knownLogicalBytes);
    state.highObjects = Math.max(state.highObjects, state.objects);
  }
  private noteUnknownRecord(record: Submission): void {
    for (const resource of record.resources) this.noteUnknownResource(resource);
    for (const resource of record.textures) this.noteUnknownResource(resource);
    for (const lease of record.bufferLeases) if (lease) this.noteUnknownResource(lease.handle.resource);
    if (record.imageUse)
      for (const { resource } of record.imageUse.plan.hits.values())
        if (resource) this.noteUnknownResource(resource.resource);
    if (record.shared)
      for (const raw of record.shared.rawTargets) if (raw.texture !== undefined) this.noteUnknownResource(raw);
  }
  private active(): void {
    if (this.state !== 'active') {
      this.retention.clear();
      throw this.stateError();
    }
  }
  private stateError(): EgretError {
    return error(
      this.state === 'stopped'
        ? 'WEBGPU_STOPPED'
        : this.state === 'closing' || this.state === 'closed'
          ? 'WEBGPU_CLOSED'
          : this.state === 'failed'
            ? 'WEBGPU_FAILED'
            : this.state === 'lost' || this.state === 'restoring'
              ? 'WEBGPU_DEVICE_LOST'
              : 'WEBGPU_NOT_STARTED',
      (SHARED_OPTIONS.get(this)?.recovery ? this.generationFailure : this.firstFailure)?.cause
    );
  }
  private startupCancelled(): boolean {
    return this.state === 'stopped' || this.state === 'closing' || this.state === 'closed';
  }
  private startupGate(): void {
    if (this.state === 'failed' && this.firstFailure) {
      throw new ClassifiedWebGPUFailure(this.firstFailure.code, this.firstFailure.cause);
    }
    if (this.state !== 'starting') {
      throw new ClassifiedWebGPUFailure('WEBGPU_START_CANCELLED', this.firstFailure?.cause);
    }
  }
  private proofFailed(cause: unknown): void {
    if (this.owner) {
      this.owner.unknown = true;
      this.noteUnknownResource(this.owner);
    }
    for (const record of this.ledger) this.noteUnknownRecord(record);
    this.invalidateImageResidency();
    if (!this.unsafe) {
      this.unsafe = true;
      this.unsafeCause = cause;
    }
  }
  private fail(
    code: WebGPUHostErrorCode,
    cause: unknown,
    phase: WebGPUHostFailure['phase'],
    serial: number | null,
    unsafe = false
  ): EgretError {
    this.invalidateImageResidency();
    const attempt = this.recoveryAttempt;
    const safeRecovery = attempt && !attempt.cancelled && this.state === 'restoring' && !unsafe && !this.unsafe;
    const failure = Object.freeze({ code, cause, phase: attempt ? ('device' as const) : phase, serial });
    if (safeRecovery) attempt.failure ??= error(code, cause);
    if (unsafe) {
      if (this.owner) this.owner.unknown = true;
      this.proofFailed(cause);
    }
    if (this.firstFailure === null) this.firstFailure = failure;
    this.generationFailure = failure;
    if (this.state !== 'closing' && this.state !== 'closed' && this.state !== 'stopped' && !safeRecovery) {
      this.state = 'failed';
      this.shaders?.settle();
    }
    this.cancelTicket(error(code, cause));
    this.diagnose(failure);
    this.revokeStages(error(code, cause));
    return error(code, cause);
  }
  private diagnose(failure: WebGPUHostFailure): void {
    const serial = failure.serial;
    const callback = this.callback;
    if (callback && this.state !== 'closed' && !this.finalizing) {
      queueMicrotask(() => {
        if (this.state === 'closed') return;
        const callbackFailure = (fault: unknown): void => {
          this.callbackFailureCount = Math.min(Number.MAX_SAFE_INTEGER, this.callbackFailureCount + 1);
          this.lastCallbackFailure = Object.freeze({
            code: 'WEBGPU_DIAGNOSTIC_CALLBACK_FAILED',
            cause: fault,
            phase: 'callback',
            serial
          });
        };
        try {
          observed(callback.call(undefined, Object.freeze({ ...failure, severity: 'error' as const }))).catch(
            callbackFailure
          );
        } catch (fault) {
          callbackFailure(fault);
        }
      });
    }
  }
  private cancelTicket(cause: unknown): void {
    if (this.ticket && !this.ticket.bound) {
      this.ticket.reject(cause);
      this.ticket = undefined;
    }
  }
  public stop(): void {
    if (
      this.state === 'new' ||
      this.state === 'starting' ||
      this.state === 'active' ||
      this.state === 'lost' ||
      this.state === 'restoring'
    )
      this.state = 'stopped';
    const failure = error('WEBGPU_STOPPED');
    this.turns.stop();
    this.shaders?.settle();
    this.revokeRecovery(failure);
    this.revokeStages(failure);
    this.invalidateImageResidency();
    this.cancelTicket(failure);
  }
  public start(): Promise<void> {
    if (this.state === 'lost' || this.state === 'restoring')
      return observed(Promise.reject(error('WEBGPU_DEVICE_LOST', this.generationFailure?.cause)));
    if (this.state === 'starting' || this.state === 'active') return this.starting!;
    if (this.state !== 'new') return observed(Promise.reject(this.stateError()));
    const barrier = deferred<void>();
    this.starting = barrier.promise;
    this.startingPending = true;
    this.state = 'starting';
    this.memory.open();
    if (SHARED_OPTIONS.has(this)) {
      this.readiness = barrier;
      this.readinessPending = true;
    }
    // Cache before any getter/call can reenter start or close.
    this.initialize().then(
      () => {
        this.startingPending = false;
        if (this.readiness === barrier) this.readinessPending = false;
        barrier.resolve();
      },
      cause => {
        this.startingPending = false;
        if (this.readiness === barrier) this.readinessPending = false;
        barrier.reject(cause);
      }
    );
    return barrier.promise;
  }
  private method<T extends object, K extends keyof T>(object: T, key: K, gate: () => void): T[K] {
    const value = object[key];
    gate();
    if (typeof value !== 'function') throw new TypeError(String(key));
    return value.bind(object) as T[K];
  }

  private sharedWhenReady(): Promise<void> {
    if (this.recoveryAttempt) this.checkRecoveryDeadline(this.recoveryAttempt);
    if (this.state === 'starting' || this.state === 'active' || this.state === 'lost' || this.state === 'restoring')
      return this.readiness?.promise ?? observed(Promise.reject(this.stateError()));
    return observed(Promise.reject(this.stateError()));
  }
  /** Fixed WebIDL getters authenticate the native receiver; method capture never adopts it. */
  private captureNativeDevice(device: GPUDevice, gate: () => void): NativeCapture {
    if (!isObject(device) || this.usedDevices.has(device)) throw new TypeError('Fresh native GPUDevice required');
    const constructor = globalThis.GPUDevice;
    gate();
    if (typeof constructor !== 'function') throw new TypeError('Native GPUDevice unavailable');
    const prototype = constructor.prototype;
    gate();
    const lostGetter = Object.getOwnPropertyDescriptor(prototype, 'lost')?.get;
    const limitsGetter = Object.getOwnPropertyDescriptor(prototype, 'limits')?.get;
    // Optional: a device whose features cannot be read samples no compressed page.
    const featuresGetter = Object.getOwnPropertyDescriptor(prototype, 'features')?.get;
    if (typeof lostGetter !== 'function' || typeof limitsGetter !== 'function')
      throw new TypeError('Native GPUDevice accessors unavailable');
    const lost = observed(lostGetter.call(device) as Promise<GPUDeviceLostInfo>);
    gate();
    const limitsObject = limitsGetter.call(device) as GPUSupportedLimits;
    gate();
    const limits: Record<string, number> = {};
    for (const key of DEVICE_LIMIT_KEYS) {
      limits[key] = limitsObject[key];
      gate();
      if (!Number.isSafeInteger(limits[key]) || limits[key]! <= 0) throw new TypeError('Device limit');
    }
    if (
      limits['maxVertexBuffers']! < 1 ||
      limits['maxVertexAttributes']! < 5 ||
      limits['maxVertexBufferArrayStride']! < 52 ||
      limits['maxColorAttachments']! < 1 ||
      limits['maxColorAttachmentBytesPerSample']! < 4 ||
      limits['maxBindGroups']! < 2 ||
      limits['maxBindingsPerBindGroup']! < 2 + SHARED_BATCH_PAGES_2D ||
      limits['maxSampledTexturesPerShaderStage']! < SHARED_BATCH_PAGES_2D ||
      limits['maxSamplersPerShaderStage']! < 1 ||
      limits['maxUniformBuffersPerShaderStage']! < 2 ||
      limits['maxUniformBufferBindingSize']! < SHARED_REGION_WINDOW_BYTES_2D ||
      limits['maxBindGroupsPlusVertexBuffers']! < 3 ||
      limits['maxInterStageShaderVariables']! < 8
    )
      throw new TypeError('Device capabilities');
    let compressedFormats = NO_COMPRESSED_FORMATS;
    if (typeof featuresGetter === 'function') {
      const features: unknown = featuresGetter.call(device);
      gate();
      compressedFormats = compressedFormatsOf(features, gate);
    }
    const queue = device.queue;
    gate();
    const capture = <K extends keyof GPUDevice>(key: K): GPUDevice[K] => this.method(device, key, gate);
    return {
      device,
      lost,
      limits,
      compressedFormats,
      add: capture('addEventListener'),
      remove: capture('removeEventListener'),
      write: this.method(queue, 'writeBuffer', gate),
      writeTexture: this.method(queue, 'writeTexture', gate),
      submit: this.method(queue, 'submit', gate),
      fence: this.method(queue, 'onSubmittedWorkDone', gate),
      push: capture('pushErrorScope'),
      pop: capture('popErrorScope'),
      buffer: capture('createBuffer'),
      texture: capture('createTexture'),
      encoder: capture('createCommandEncoder'),
      bindGroup: capture('createBindGroup'),
      sampler: capture('createSampler'),
      shader: capture('createShaderModule'),
      pipeline: capture('createRenderPipelineAsync'),
      lazyPipeline: capture('createRenderPipeline')
    };
  }
  private nativeLoss(owner: GenerationOwner, cause: unknown): void {
    if (this.owner !== owner || owner.invalidated || this.state === 'closed') return;
    owner.invalidated = true;
    owner.finishReadbackLossWait?.();
    if (owner.unknown || this.unsafe) {
      this.revokeStages(error('WEBGPU_DEVICE_LOST', cause));
      return;
    }
    const wasReady = this.state === 'active' && !this.readinessPending;
    if (wasReady) this.episodeAttempts = 0;
    const terminal = this.state === 'stopped' || this.state === 'closing';
    if (!terminal) this.state = 'lost';
    const failure = Object.freeze({
      code: 'WEBGPU_DEVICE_LOST' as const,
      cause,
      phase: 'device' as const,
      serial: null
    });
    this.firstFailure ??= failure;
    this.generationFailure = failure;
    const refused = error('WEBGPU_DEVICE_LOST', cause);
    for (const record of this.ledger)
      if (record.owner === owner) {
        record.failure ??= refused;
        record.stage?.native.reject(refused);
      }
    if (!terminal && !this.recoveryAttempt) {
      this.readiness = deferred<void>();
      this.readinessPending = true;
    }
    this.residency.noteLoss();
    this.shaders?.detach(true);
    // Confirmed generation loss invalidates CPU retention before ready stages retire.
    // Otherwise context-invalidated settlement reaches a still-active ledger.
    this.invalidateImageResidency();
    // Kept layers of the lost generation become stale; their targets went with the device.
    this.layers.dropAll();
    this.sweepLayers();
    this.revokeStages(refused);
    this.cancelTicket(refused);
    this.diagnose(failure);
    if (!terminal && !this.recoveryAttempt && SHARED_OPTIONS.get(this)?.recovery?.mode === 'automatic') {
      // Publication was revoked synchronously; the one automatic attempt begins in a later microtask.
      queueMicrotask(() => {
        if (this.state === 'lost' && !this.recoveryAttempt && this.episodeAttempts === 0)
          observed(this.recoverShared());
      });
    }
  }
  private checkRecoveryDeadline(attempt: NonNullable<WebGPUHostImplementation['recoveryAttempt']>): void {
    if (this.recoveryAttempt !== attempt || attempt.cancelled || !attempt.wait.isOver()) return;
    attempt.cancelled = true;
    this.state = 'failed';
    this.shaders?.settle();
    const failure = error('WEBGPU_RECOVERY_TIMEOUT');
    this.generationFailure = Object.freeze({
      code: 'WEBGPU_RECOVERY_TIMEOUT',
      cause: failure,
      phase: 'device',
      serial: null
    });
    this.firstFailure ??= this.generationFailure;
    attempt.barrier.reject(failure);
    this.readinessPending = false;
    this.revokeStages(failure);
    this.diagnose(this.generationFailure);
  }
  private revokeRecovery(cause: EgretError): void {
    const attempt = this.recoveryAttempt;
    if (attempt) {
      attempt.cancelled = true;
      attempt.cancelTimer?.();
      attempt.cancelTimer = undefined;
      attempt.barrier.reject(cause);
      this.readinessPending = false;
    } else if (this.readinessPending && this.readiness?.promise !== this.starting) {
      this.readiness?.reject(cause);
      this.readinessPending = false;
    }
  }
  private recoverShared(device?: GPUDevice): Promise<void> {
    const recovery = SHARED_OPTIONS.get(this)?.recovery;
    try {
      if (!recovery) throw error('WEBGPU_RECOVERY_DISABLED');
      if (this.busy) throw error('WEBGPU_REENTRANT');
      if (this.state === 'stopped' || this.state === 'closing' || this.state === 'closed' || this.state === 'failed')
        throw this.stateError();
      if (this.recoveryAttempt) {
        this.checkRecoveryDeadline(this.recoveryAttempt);
        return this.recoveryAttempt.barrier.promise;
      }
      if (this.state !== 'lost') throw error('WEBGPU_RECOVERY_STATE_INVALID');
      if (this.episodeAttempts >= 3) throw error('WEBGPU_RECOVERY_LIMIT');
      if (this.attempt === Number.MAX_SAFE_INTEGER || this.generation === Number.MAX_SAFE_INTEGER)
        throw error('WEBGPU_GENERATION_EXHAUSTED');
      let captured: NativeCapture | undefined;
      this.busy = true;
      this.cpu = deferred<void>();
      try {
        if (this.borrowedPolicy) {
          if (device === undefined) throw new TypeError('Replacement borrowed device required');
          captured = this.captureNativeDevice(device, () => {
            if (this.state !== 'lost') throw this.stateError();
          });
        } else if (device !== undefined) throw new TypeError('Acquire policy does not accept a device');
      } catch (cause) {
        if (this.state !== 'lost') throw this.stateError();
        throw error('WEBGPU_RECOVERY_DEVICE_INVALID', cause);
      } finally {
        this.busy = false;
        this.cpu.resolve();
      }
      const barrier = this.readinessPending && this.readiness ? this.readiness : deferred<void>();
      this.readiness = barrier;
      this.readinessPending = true;
      this.attempt++;
      this.episodeAttempts++;
      this.state = 'restoring';
      const attempt = {
        barrier,
        actual: Promise.resolve(),
        wait: new AwakeWait(this.surface, recovery.timeoutMs, () => this.now()),
        failure: undefined as EgretError | undefined,
        cancelled: false,
        cancelTimer: undefined as (() => void) | undefined
      };
      this.recoveryAttempt = attempt;
      const watch = (): void => {
        attempt.cancelTimer = this.ownedTimeout(() => {
          this.checkRecoveryDeadline(attempt);
          if (this.recoveryAttempt === attempt && !attempt.cancelled) watch();
        }, attempt.wait.nextLookMs);
      };
      watch();
      const gate = (): void => {
        this.checkRecoveryDeadline(attempt);
        if (attempt.cancelled || this.state !== 'restoring') throw this.stateError();
      };
      attempt.actual = observed(
        (async () => {
          try {
            if (this.startingPending && this.starting) await Promise.allSettled([this.starting]);
            await Promise.allSettled([...this.ledger].map(record => record.outcome));
            gate();
            await this.releaseGeneration();
            gate();
            if (this.unsafe) throw error('WEBGPU_CLOSE_UNSAFE', this.unsafeCause);
            this.imageEpoch = {};
            this.bufferPool = createWebGPURetentionPool(this.imageEpoch, this.resourceReuse);
            this.bindingCache = createWebGPUBindingCache(this.imageEpoch);
            this.residency.clear();
            this.preparation.restart();
            this.lossCell = {};
            this.owner = undefined;
            this.sharedPipelines.clear();
            this.sharedSamplers.clear();
            await this.initialize(captured);
            this.checkRecoveryDeadline(attempt);
            if (attempt.cancelled || this.state !== 'active') throw this.stateError();
            this.generationFailure = null;
            this.readinessPending = false;
            barrier.resolve();
          } catch (cause) {
            if (!this.startupCancelled() && !attempt.cancelled) {
              await this.releaseGeneration();
              this.checkRecoveryDeadline(attempt);
              if (!this.startupCancelled() && !attempt.cancelled) {
                this.state = this.unsafe || this.episodeAttempts >= 3 ? 'failed' : 'lost';
                // A retry can still compile the waiting shaders. Only a terminal failure ends their wait.
                if (this.state === 'failed') this.shaders?.settle();
                const code = this.unsafe
                  ? 'WEBGPU_CLOSE_UNSAFE'
                  : this.episodeAttempts >= 3
                    ? 'WEBGPU_RECOVERY_LIMIT'
                    : 'WEBGPU_RECOVERY_FAILED';
                const failure = error(code, cause);
                this.generationFailure = Object.freeze({ code, cause, phase: 'device', serial: null });
                this.firstFailure ??= this.generationFailure;
                barrier.reject(failure);
                this.readinessPending = false;
              }
            }
            if (this.startupCancelled()) {
              barrier.reject(this.stateError());
              this.readinessPending = false;
            }
          } finally {
            attempt.cancelTimer?.();
            attempt.cancelTimer = undefined;
            if (this.recoveryAttempt === attempt) this.recoveryAttempt = undefined;
          }
        })()
      );
      return barrier.promise;
    } catch (cause) {
      return observed(Promise.reject(cause));
    }
  }
  private async releaseGeneration(): Promise<void> {
    for (const record of [...this.ledger])
      if (!record.unsafe) {
        try {
          this.retire(record);
        } catch (cause) {
          this.proofFailed(cause);
        }
      }
    this.layers.dropAll();
    this.sweepLayers();
    this.closeBuffers();
    this.closeImageResidency();
    if (this.configured) {
      this.configured = false;
      try {
        this.unconfigure!();
      } catch (cause) {
        this.proofFailed(cause);
      }
    }
    if (this.removeListener) {
      const remove = this.removeListener;
      this.removeListener = undefined;
      try {
        remove();
      } catch (cause) {
        this.proofFailed(cause);
      }
    }
    await Promise.resolve();
    delete this.lossCell.notify;
    delete this.lossCell.unknown;
    if (this.destroyDevice) {
      const destroy = this.destroyDevice;
      this.destroyDevice = undefined;
      try {
        destroy();
      } catch (cause) {
        this.proofFailed(cause);
      }
    }
    this.clearNativeReferences();
  }
  private clearNativeReferences(): void {
    this.device = undefined;
    this.owner = undefined;
    this.context = undefined;
    this.configure = undefined;
    this.unconfigure = undefined;
    this.currentTexture = undefined;
    this.push = undefined;
    this.pop = undefined;
    this.write = undefined;
    this.writeTexture = undefined;
    this.submit = undefined;
    this.fence = undefined;
    this.buffer = undefined;
    this.texture = undefined;
    this.bindGroup = undefined;
    this.encoder = undefined;
    this.shaderModule = undefined;
    this.lazyPipeline = undefined;
    this.shaders?.detach(false);
    this.resolvePipeline = undefined;
    this.resolveLayout = undefined;
    this.effectPipelines.clear();
    this.layerPipelines.clear();
    this.sharedPipelines.clear();
    this.sharedSamplers.clear();
  }

  private async initialize(supplied?: NativeCapture): Promise<void> {
    let stage: WebGPUHostErrorCode = 'WEBGPU_UNAVAILABLE';
    const operation = this.recoveryAttempt;
    const gate = (): void => {
      if (operation) {
        this.checkRecoveryDeadline(operation);
        if (operation.failure)
          throw new ClassifiedWebGPUFailure(
            operation.failure.code as WebGPUHostErrorCode,
            operation.failure.cause,
            operation.failure
          );
        if (this.recoveryAttempt !== operation || operation.cancelled || this.state !== 'restoring')
          throw new ClassifiedWebGPUFailure('WEBGPU_START_CANCELLED', this.generationFailure?.cause);
      } else this.startupGate();
    };
    try {
      const navigatorValue = globalThis.navigator;
      gate();
      const gpu = navigatorValue?.gpu;
      gate();
      if (!gpu) throw new ClassifiedWebGPUFailure('WEBGPU_UNAVAILABLE');
      const preferred = this.method(gpu, 'getPreferredCanvasFormat', gate);
      const format = preferred();
      gate();
      if (format !== 'rgba8unorm' && format !== 'bgra8unorm')
        throw new ClassifiedWebGPUFailure('WEBGPU_FORMAT_UNSUPPORTED');
      this.format = format;
      stage = 'WEBGPU_CONTEXT_UNAVAILABLE';
      const getContext = this.method(this.surface, 'getContext', gate);
      const context = getContext('webgpu') as GPUCanvasContext | null;
      gate();
      if (!context) throw new ClassifiedWebGPUFailure('WEBGPU_CONTEXT_UNAVAILABLE');
      this.context = context;
      this.configure = this.method(context, 'configure', gate);
      this.unconfigure = this.method(context, 'unconfigure', gate);
      this.currentTexture = this.method(context, 'getCurrentTexture', gate);
      let device: GPUDevice;
      if (supplied) device = supplied.device;
      else if (this.borrowed) device = this.borrowed;
      else {
        stage = 'WEBGPU_ADAPTER_UNAVAILABLE';
        const request = this.method(gpu, 'requestAdapter', gate);
        const adapter = await observed(request());
        gate();
        if (!adapter) throw new ClassifiedWebGPUFailure('WEBGPU_ADAPTER_UNAVAILABLE');
        stage = 'WEBGPU_DEVICE_FAILED';
        const acquire = this.method(adapter, 'requestDevice', gate);
        // A device cannot gain a feature later: ask for each block-compression family the adapter offers, so the
        // pages of every compressed format it can sample may be drawn.
        const offered: unknown = adapter.features;
        gate();
        const requiredFeatures = offeredCompression(offered, gate).map(([, feature]) => feature);
        device = await observed(acquire({ requiredFeatures }));
      }
      // Acquire ownership before checking cancellation so close can clean a late device.
      this.device = device;
      stage = 'WEBGPU_START_FAILED';
      const cleanupGate = (): void => undefined;
      if (!this.borrowedPolicy) {
        try {
          this.destroyDevice = this.method(device, 'destroy', cleanupGate);
        } catch (cause) {
          this.proofFailed(cause);
          throw cause;
        }
      }
      const recovery = SHARED_OPTIONS.get(this)?.recovery;
      const native = recovery ? (supplied ?? this.captureNativeDevice(device, gate)) : undefined;
      gate();
      const lost = native?.lost ?? device.lost;
      const add = native?.add ?? this.method(device, 'addEventListener', gate),
        remove = native?.remove ?? this.method(device, 'removeEventListener', gate);
      const queue = native ? undefined : device.queue;
      gate();
      this.write = native?.write ?? this.method(queue!, 'writeBuffer', gate);
      this.writeTexture = native?.writeTexture ?? this.method(queue!, 'writeTexture', gate);
      this.submit = native?.submit ?? this.method(queue!, 'submit', gate);
      this.fence = native?.fence ?? this.method(queue!, 'onSubmittedWorkDone', gate);
      this.push = native?.push ?? this.method(device, 'pushErrorScope', gate);
      this.pop = native?.pop ?? this.method(device, 'popErrorScope', gate);
      this.buffer = native?.buffer ?? this.method(device, 'createBuffer', gate);
      this.encoder = native?.encoder ?? this.method(device, 'createCommandEncoder', gate);
      this.texture = native?.texture ?? this.method(device, 'createTexture', gate);
      this.bindGroup = native?.bindGroup ?? this.method(device, 'createBindGroup', gate);
      const sampler = native?.sampler ?? this.method(device, 'createSampler', gate),
        shader = native?.shader ?? this.method(device, 'createShaderModule', gate),
        pipeline = native?.pipeline ?? this.method(device, 'createRenderPipelineAsync', gate);
      this.shaderModule = shader;
      this.lazyPipeline = native?.lazyPipeline ?? this.method(device, 'createRenderPipeline', gate);
      const captured: Record<string, number> = native?.limits ?? {};
      if (!native) {
        const limits = device.limits;
        gate();
        for (const key of DEVICE_LIMIT_KEYS) {
          captured[key] = limits[key];
          gate();
          if (!Number.isSafeInteger(captured[key]) || captured[key]! <= 0)
            throw new ClassifiedWebGPUFailure('WEBGPU_DEVICE_LIMIT');
        }
      }
      // What the device samples is judged by its own features: a borrowed device keeps those it was made with.
      let compressedFormats = native?.compressedFormats;
      if (!compressedFormats) {
        const features: unknown = device.features;
        gate();
        compressedFormats = compressedFormatsOf(features, gate);
      }
      {
        if (this.generation === Number.MAX_SAFE_INTEGER)
          throw new ClassifiedWebGPUFailure('WEBGPU_GENERATION_EXHAUSTED');
        const owner: GenerationOwner = {
          number: ++this.generation,
          device,
          pool: this.bufferPool,
          cache: this.bindingCache,
          epoch: this.imageEpoch,
          format: this.format,
          alpha: SHARED_OPTIONS.get(this)!.outputAlpha,
          compressedFormats,
          fence: this.fence!,
          pop: this.pop!,
          native: {
            write: this.write!,
            writeTexture: this.writeTexture!,
            submit: this.submit!,
            push: this.push!,
            buffer: this.buffer!,
            texture: this.texture!,
            bindGroup: this.bindGroup!,
            encoder: this.encoder!,
            configure: this.configure!,
            unconfigure: this.unconfigure!,
            currentTexture: this.currentTexture!
          },
          invalidated: false,
          unknown: false
        };
        this.owner = owner;
        this.usedDevices.add(device);
        if (recovery) this.borrowed = undefined;
        const cell = this.lossCell;
        if (recovery) {
          cell.notify = cause => this.nativeLoss(owner, cause);
          cell.unknown = cause => {
            if (this.owner === owner) {
              owner.unknown = true;
              owner.finishReadbackLossWait?.();
              const failure = this.fail('WEBGPU_DEVICE_LOST', cause, 'device', null, true);
              this.revokeRecovery(failure);
              this.revokeStages(failure);
            }
          };
          observeAuthenticatedWebGPUDeviceLoss(lost, cell);
        } else {
          cell.notify = cause => {
            this.fail('WEBGPU_DEVICE_LOST', cause, 'device', null, true);
            this.revokeStages(error('WEBGPU_DEVICE_LOST', cause));
          };
          observeWebGPUDeviceLoss(lost, cell);
        }
      }
      gate();
      stage = 'WEBGPU_START_FAILED';
      const observedOwner = this.owner;
      const listener = (event: Event): void => {
        if (observedOwner && this.owner !== observedOwner) return;
        this.fail('WEBGPU_UNCAPTURED_ERROR', (event as GPUUncapturedErrorEvent).error, 'device', null);
      };
      this.removeListener = () => remove('uncapturederror', listener);
      add('uncapturederror', listener);
      gate();
      if (
        captured['maxVertexBuffers']! < 1 ||
        captured['maxVertexAttributes']! < 5 ||
        captured['maxVertexBufferArrayStride']! < 52 ||
        captured['maxColorAttachments']! < 1 ||
        captured['maxColorAttachmentBytesPerSample']! < 4 ||
        captured['maxBindGroups']! < 2 ||
        captured['maxBindingsPerBindGroup']! < 2 + SHARED_BATCH_PAGES_2D ||
        captured['maxSampledTexturesPerShaderStage']! < SHARED_BATCH_PAGES_2D ||
        captured['maxSamplersPerShaderStage']! < 1 ||
        captured['maxUniformBuffersPerShaderStage']! < 2 ||
        captured['maxUniformBufferBindingSize']! < SHARED_REGION_WINDOW_BYTES_2D ||
        captured['maxBindGroupsPlusVertexBuffers']! < 3 ||
        captured['maxInterStageShaderVariables']! < 8
      )
        throw new ClassifiedWebGPUFailure('WEBGPU_DEVICE_LIMIT');
      if (
        SHARED_OPTIONS.get(this)?.enableEffects &&
        (captured['maxUniformBufferBindingSize']! < EFFECT_UNIFORM_BYTES ||
          captured['maxSampledTexturesPerShaderStage']! < 3)
      )
        throw new ClassifiedWebGPUFailure('WEBGPU_DEVICE_LIMIT');
      this.limits = {
        maxTextureDimension2D: captured['maxTextureDimension2D']!,
        maxBufferSize: captured['maxBufferSize']!
      };
      const scopes: Promise<void>[] = [];
      const pipelines: Promise<GPURenderPipeline>[] = [];
      const capturedShader = (descriptor: GPUShaderModuleDescriptor): GPUShaderModule => {
        gate();
        const module = shader(descriptor);
        gate();
        return module;
      };
      const capturedPipeline = (descriptor: GPURenderPipelineDescriptor): Promise<GPURenderPipeline> => {
        gate();
        const result = observed(pipeline(descriptor));
        // A later call/gate can throw; close must still drain every already started peer.
        pipelines.push(result);
        gate();
        return result;
      };
      let synchronous: { readonly cause: unknown } | undefined;
      try {
        this.scoped(null, 'startup', scopes, gate, () => {
          // A target that mixes stored codes, as a 2D canvas does, is ordinary UNORM; its pipelines write codes.
          const coded = SHARED_OPTIONS.get(this)!.blendSpace === 'srgb';
          for (const kind of SHARED_PIPELINE_KINDS)
            for (const blend of SHARED_BLENDS)
              createSharedWebGPUPipeline(capturedShader, capturedPipeline, kind, blend, coded);
          createSharedResolvePipeline(
            capturedShader,
            capturedPipeline,
            this.format,
            SHARED_OPTIONS.get(this)!.outputAlpha === 'opaque',
            coded
          );
          if (SHARED_OPTIONS.get(this)!.enableEffects)
            for (const mode of EFFECT_PASSES) createSharedEffectPipeline(capturedShader, capturedPipeline, mode, coded);
          if (SHARED_OPTIONS.get(this)!.enableLayers)
            for (const effect of layerVariants(SHARED_OPTIONS.get(this)!))
              createSharedWebGPULayerPipeline(capturedShader, capturedPipeline, effect, coded);
          for (const filter of ['nearest', 'linear'] as const)
            for (const u of ['clamp-to-edge', 'repeat', 'mirror-repeat'] as const)
              for (const v of ['clamp-to-edge', 'repeat', 'mirror-repeat'] as const) {
                const value = sampler({
                  addressModeU: u,
                  addressModeV: v,
                  addressModeW: 'clamp-to-edge',
                  minFilter: filter,
                  magFilter: filter,
                  mipmapFilter: 'nearest',
                  lodMinClamp: 0,
                  lodMaxClamp: 0,
                  maxAnisotropy: 1
                });
                this.sharedSamplers.set(filter + ':' + u + ':' + v, value);
                gate();
              }
        });
      } catch (cause) {
        // Occurrence is independent of the arbitrary thrown value, including undefined.
        synchronous = { cause };
      }
      // Pop all scopes before awaiting independently observed async pipeline work.
      const outcomes = await Promise.allSettled([...scopes, ...pipelines]);
      if (synchronous && this.startupCancelled()) throw synchronous.cause;
      gate();
      if (synchronous) throw synchronous.cause;
      const rejected = outcomes.find(outcome => outcome.status === 'rejected');
      if (rejected?.status === 'rejected') throw rejected.reason;
      // Scope outcomes do not select pipeline roles; the pipelines' own ordered results do.
      const roles = outcomes.slice(scopes.length) as PromiseFulfilledResult<GPURenderPipeline>[];
      {
        let index = 0;
        for (const kind of SHARED_PIPELINE_KINDS)
          for (const blend of SHARED_BLENDS) {
            const value = roles[index++]!.value;
            const layout = this.method(value, 'getBindGroupLayout', gate)(0);
            gate();
            const regions = kind !== 'solid' ? this.method(value, 'getBindGroupLayout', gate)(1) : undefined;
            gate();
            this.sharedPipelines.set(kind + ':' + blend, { pipeline: value, layout, regions });
          }
        this.resolvePipeline = roles[index++]!.value;
        this.resolveLayout = this.method(this.resolvePipeline, 'getBindGroupLayout', gate)(0);
        gate();
        if (SHARED_OPTIONS.get(this)!.enableEffects)
          for (const mode of EFFECT_PASSES) {
            const pipeline = roles[index++]!.value,
              layout = this.method(pipeline, 'getBindGroupLayout', gate)(0);
            gate();
            this.effectPipelines.set(mode, { pipeline, layout });
          }
        if (SHARED_OPTIONS.get(this)!.enableLayers)
          for (const effect of layerVariants(SHARED_OPTIONS.get(this)!)) {
            const pipeline = roles[index++]!.value,
              layout = this.method(pipeline, 'getBindGroupLayout', gate)(0);
            gate();
            this.layerPipelines.set(effect, { pipeline, layout });
          }
      }
      const configureScopes: Promise<void>[] = [];
      let configureFailure: { readonly cause: unknown } | undefined;
      try {
        this.scoped(null, 'startup', configureScopes, gate, () => this.configureSurface(gate));
      } catch (cause) {
        configureFailure = { cause };
      }
      const configured = await Promise.allSettled(configureScopes);
      if (configureFailure && this.startupCancelled()) throw configureFailure.cause;
      gate();
      if (configureFailure) throw configureFailure.cause;
      const failed = configured.find(outcome => outcome.status === 'rejected');
      if (failed?.status === 'rejected') throw failed.reason;
      this.state = 'active';
      this.attachShaders();
      this.imageEnabled = true;
      this.generationFailure = null;
      this.turns.resume();
    } catch (cause) {
      const classified = cause instanceof ClassifiedWebGPUFailure ? cause : undefined;
      const original = classified ? classified.original : cause;
      if (this.startupCancelled()) {
        throw error('WEBGPU_START_CANCELLED', original);
      }
      if (operation?.cancelled) throw this.stateError();
      if (
        this.state === 'lost' ||
        (!operation && SHARED_OPTIONS.get(this)?.recovery && this.readiness?.promise !== this.starting)
      )
        throw error('WEBGPU_DEVICE_LOST', this.generationFailure?.cause);
      if (classified && this.firstFailure?.code === classified.code) {
        throw classified.publicError;
      }
      // Public EgretError instances are ordinary external causes, regardless of their code.
      throw this.fail(classified ? classified.code : stage, original, 'startup', null);
    }
  }
  private scoped(
    serial: number | null,
    phase: 'startup' | 'frame',
    outcomes: Promise<void>[],
    gate: () => void,
    work: () => void,
    record?: Submission
  ): void {
    const owner = this.owner,
      push = this.push!,
      pop = this.pop!;
    const scopeFailure = (code: WebGPUHostErrorCode, cause: unknown, unsafe = false): EgretError => {
      if (owner?.invalidated && !owner.unknown) return error('WEBGPU_DEVICE_LOST', cause);
      if (owner && this.owner !== owner) {
        if (unsafe) this.proofFailed(cause);
        return error(code, cause);
      }
      return this.fail(code, cause, phase, serial, unsafe);
    };
    const filters: GPUErrorFilter[] = ['out-of-memory', 'internal', 'validation'];
    // The outermost scope answers whether there was memory. Until it has, an error of the others says nothing.
    const memory = deferred<void>();
    let pushed = 0;
    try {
      for (const filter of filters) {
        gate();
        push(filter);
        pushed++;
        gate();
      }
      work();
    } finally {
      if (pushed === 0) memory.resolve();
      while (pushed > 0) {
        const filter = filters[--pushed]!;
        try {
          const result = observed(pop()).then(
            async fault => {
              if (fault && filter === 'out-of-memory' && record && this.ranOutOfMemory(record, fault)) memory.resolve();
              else if (fault && filter !== 'out-of-memory' && record) await this.memoryAnswered(record, memory.promise);
              // Drawing with a texture there was no memory for is an error of its own, and says nothing more.
              if (fault && record?.outOfMemory)
                throw new ClassifiedWebGPUFailure('WEBGPU_OUT_OF_MEMORY', fault, record.outOfMemory);
              if (fault) {
                const code =
                  filter === 'validation'
                    ? 'WEBGPU_VALIDATION'
                    : filter === 'internal'
                      ? 'WEBGPU_INTERNAL'
                      : 'WEBGPU_OUT_OF_MEMORY';
                throw new ClassifiedWebGPUFailure(code, fault, scopeFailure(code, fault));
              }
            },
            cause => {
              throw new ClassifiedWebGPUFailure(
                'WEBGPU_SCOPE_FAILED',
                cause,
                scopeFailure('WEBGPU_SCOPE_FAILED', cause, true)
              );
            }
          );
          outcomes.push(observed(result));
          if (filter === 'out-of-memory') result.then(memory.resolve, memory.resolve);
        } catch (cause) {
          const failure = new ClassifiedWebGPUFailure(
            'WEBGPU_SCOPE_FAILED',
            cause,
            scopeFailure('WEBGPU_SCOPE_FAILED', cause, true)
          );
          outcomes.push(observed(Promise.reject(failure)));
          if (filter === 'out-of-memory') memory.resolve();
        }
      }
    }
  }
  public prepareSharedImages(
    images: readonly (ImageData2D | CompressedImageData2D)[],
    options: SharedImagePreparation = {}
  ): Promise<boolean> {
    if (!arePageImages(images)) throw error('WEBGPU_OPTIONS_INVALID', new TypeError('Images to prepare'));
    return this.preparation.add(images, options.mipmaps === true, options.ahead === true);
  }
  public getTextureStatus(): SharedTextureStatus {
    return this.preparation.status(this.pendingColorBytes, this.resourceStatus().current.reusable.idleBytes);
  }
  public holdLargeFrames(waitMs: number): void {
    this.largeFrameWait = waitMs > 0 ? waitMs : 0;
  }
  private preparationHost(): PreparationHost {
    return {
      state: () =>
        this.state === 'active' && !this.unsafe && this.imageEnabled && !this.owner?.invalidated
          ? 'active'
          : ['new', 'starting', 'active', 'lost', 'restoring'].includes(this.state) && !this.unsafe
            ? 'waiting'
            : 'ended',
      isBusy: () => this.busy,
      isHidden: () => this.surface.ownerDocument?.visibilityState === 'hidden',
      turn: work => {
        this.busy = true;
        this.cpu = deferred<void>();
        const { owner } = this;
        try {
          work();
        } catch (cause) {
          if (this.state === 'active' && !owner?.invalidated) this.fail('WEBGPU_RENDER_FAILED', cause, 'frame', null);
        } finally {
          this.busy = false;
          const call = this.memoryCall;
          if (call !== undefined) {
            this.memoryCall = undefined;
            this.answerMemory(call);
          }
          this.sampleResourceImages();
          this.cpu.resolve();
        }
      },
      later: (run, ms) => this.ownedTimeout(run, ms)
    };
  }
  private preparationPort(): PagePreparationPort2D<WebGPUPage> {
    return {
      accepts: image => {
        const edge = this.limits.maxTextureDimension2D;
        return (
          image.width <= edge &&
          image.height <= edge &&
          (image.format === 'rgba8unorm' || this.sampledCompressedFormats().includes(image.format))
        );
      },
      begin: () => undefined,
      make: (image, size, bytes) => this.makeAhead(sharedWebGPUPageFormat(image), size, bytes),
      write: (page, _image, { level, width, x, y, height, bytesPerRow, data }) => {
        const write = (): void =>
          (this.owner?.native.writeTexture ?? this.writeTexture!)(
            { texture: page.resource.texture, mipLevel: level, origin: { x, y, z: 0 }, aspect: 'all' },
            data,
            { offset: 0, bytesPerRow, rowsPerImage: data.byteLength / bytesPerRow },
            { width, height, depthOrArrayLayers: 1 }
          );
        if (page.validation === undefined) write();
        else {
          // The device has not said yet whether the page has room. Those who draw it are told, and not twice.
          this.push!('validation');
          try {
            write();
          } finally {
            void observed(this.pop!());
          }
        }
        this.resourcePageWrite(data.byteLength);
      },
      settled: () => true,
      remove: entry => this.destroyPage(entry),
      wake: () => this.turns.schedule()
    };
  }
  /** The texture of a page no frame draws yet, in error scopes of its own: they say later whether there was room. */
  private makeAhead(
    format: ImageResidencyFormat,
    size: { readonly width: number; readonly height: number; readonly levels: number },
    bytes: number
  ): { readonly resource: WebGPUPage; readonly answer: Promise<boolean> } {
    const { owner } = this,
      push = this.push!,
      pop = this.pop!,
      answers: Promise<GPUError | null>[] = [],
      // What making a page asks of a frame: its generation, and places for what it makes.
      record = { owner, views: [], textures: [], unsafe: false } as unknown as Submission;
    let made: WebGPUPage | undefined,
      pushed = 0;
    try {
      for (const filter of ['out-of-memory', 'validation'] as const) {
        push(filter);
        pushed++;
      }
      this.pageTexture(
        record,
        () => this.active(),
        format,
        size,
        bytes,
        page => (made = page)
      );
    } catch (cause) {
      if (made) for (const _failure of cleanupWebGPUTexture(made.resource)) this.noteUnknownResource(made.resource);
      throw cause;
    } finally {
      for (; pushed > 0; pushed--) answers.push(observed(pop()));
    }
    return {
      resource: made!,
      answer: Promise.all(answers).then(
        faults => faults.every(fault => !fault),
        () => false
      )
    };
  }
  /** Gives back what nothing has drawn lately, when the system wants memory or the page goes out of view. */
  private answerMemory(call: MemoryCall): void {
    if (this.busy) {
      this.memoryCall = strongerCall(this.memoryCall, call);
      return;
    }
    if (this.state !== 'active' || this.unsafe || !this.imageEnabled || this.owner?.invalidated) return;
    if (call === 'critical') this.turns.pause();
    const pages = this.residency.shrink(call !== 'hidden');
    this.resourceTotal('readyCapacityEvictions', pages.length);
    try {
      for (const entry of pages) this.destroyPage(entry);
      if (call !== 'moderate')
        for (const handle of this.bufferPool.detachIdleForClose()) this.destroyPooledBuffer(handle);
    } catch (cause) {
      this.fail('WEBGPU_RENDER_FAILED', cause, 'cleanup', null, true);
    }
    this.sampleResourceImages();
  }
  /** Waits for what is known of memory: in this frame, and in those that wrote the pages it draws. */
  private async memoryAnswered(record: Submission, own: Promise<void>): Promise<void> {
    const written = [...(record.imageUse?.validations ?? [])];
    await own;
    for (const result of await Promise.allSettled(written))
      if (result.status === 'rejected' && result.reason instanceof ClassifiedWebGPUFailure)
        if (result.reason.code === 'WEBGPU_OUT_OF_MEMORY') record.outOfMemory ??= result.reason.publicError;
  }
  /**
   * The device had no memory for something of a frame. The frame is not drawn, and the Host goes on: what nothing
   * uses is deleted, and when there was nothing, or it has not helped, the largest pages of the frame are smaller
   * from the next one on.
   */
  private ranOutOfMemory(record: Submission, fault: GPUError): boolean {
    if (this.state !== 'active' || this.unsafe || record.owner?.invalidated) return false;
    if (record.outOfMemory) return true;
    record.outOfMemory = error('WEBGPU_OUT_OF_MEMORY', fault);
    this.diagnose(
      Object.freeze({ code: 'WEBGPU_OUT_OF_MEMORY', cause: fault, phase: 'frame', serial: record.serial || null })
    );
    const again = record.imageUse !== undefined && this.residency.wasRelieved(record.imageUse.plan),
      pages = this.residency.relieve(),
      handles = this.bufferPool.detachIdleForClose();
    this.resourceTotal('readyCapacityEvictions', pages.length);
    try {
      for (const entry of pages) this.destroyPage(entry);
      for (const handle of handles) this.destroyPooledBuffer(handle);
    } catch (cause) {
      this.fail('WEBGPU_RENDER_FAILED', cause, 'cleanup', null, true);
    }
    // A frame the device still draws gives its room back; one that failed as this did holds nothing longer.
    const draws = [...this.ledger].some(other => other !== record && !other.failure && !other.outOfMemory);
    if (record.imageUse && (again || (pages.length + handles.length === 0 && !draws)))
      this.residency.refuseLargest(record.imageUse.plan);
    return true;
  }
  private configureSurface(gate: () => void): void {
    gate();
    // A throwing external configure may already have changed the leased context.
    this.configured = true;
    this.configure!({
      device: this.device!,
      format: this.format,
      colorSpace: 'srgb',
      alphaMode: SHARED_OPTIONS.get(this)?.outputAlpha ?? 'premultiplied',
      usage: 16 | (this.options.enableReadback ? 1 : 0)
    });
    gate();
  }
  private ownedBuffer(size: number, usage: number, record: Submission, gate: () => void): OwnedWebGPUBuffer {
    gate();
    const buffer = (record.owner?.native.buffer ?? this.buffer!)({ size, usage });
    // Record ownership immediately, even if capture getters throw or close reentrantly.
    const resource: OwnedWebGPUBuffer = {
      buffer,
      destroy: () => {
        throw new TypeError('uncaptured destroy');
      },
      unmap: () => {
        throw new TypeError('uncaptured unmap');
      },
      map: () => Promise.reject(new TypeError('uncaptured map')),
      mappedRange: () => {
        throw new TypeError('uncaptured range');
      },
      mapped: false,
      cleaned: false,
      logicalByteLength: size
    };
    if (record.owner) resource.generation = record.owner;
    record.resources.push(resource);
    let destroy: () => void;
    try {
      destroy = this.method(buffer, 'destroy', () => undefined);
    } catch (cause) {
      record.unsafe = true;
      this.proofFailed(cause);
      throw cause;
    }
    Object.assign(resource, { destroy });
    gate();
    const unmap = this.method(buffer, 'unmap', gate),
      map = this.method(buffer, 'mapAsync', gate),
      mappedRange = this.method(buffer, 'getMappedRange', gate);
    Object.assign(resource, { unmap, map, mappedRange });
    gate();
    return resource;
  }
  /** Makes a texture that is written once and then sampled. */
  private pageTexture(
    record: Submission,
    gate: () => void,
    format: ImageResidencyFormat,
    size: { readonly width: number; readonly height: number; readonly levels: number },
    bytes: number,
    own: (page: WebGPUPage) => void
  ): WebGPUPage {
    gate();
    const texture = (record.owner?.native.texture ?? this.texture!)({
      size: { width: size.width, height: size.height, depthOrArrayLayers: 1 },
      dimension: '2d',
      format,
      mipLevelCount: size.levels,
      sampleCount: 1,
      usage: 2 | 4
    });
    // Register the returned object before any gate or cleanup/view getter can reenter close.
    const resource: OwnedWebGPUTexture = {
      texture,
      destroy: () => {
        throw new TypeError('uncaptured texture destroy');
      },
      cleaned: false,
      logicalByteLength: bytes
    };
    if (record.owner) resource.generation = record.owner;
    const page: WebGPUPage = { format, resource, view: undefined };
    own(page);
    let destroy: () => void;
    try {
      destroy = this.method(texture, 'destroy', () => undefined);
    } catch (cause) {
      record.unsafe = true;
      this.proofFailed(cause);
      throw cause;
    }
    Object.assign(resource, { destroy });
    gate();
    const createView = this.method(texture, 'createView', gate);
    gate();
    page.view = createView();
    record.views.push(page.view);
    gate();
    return page;
  }
  private assertPagePlanCurrent(plan: PagePlan): void {
    this.active();
    if (!this.imageEnabled || !this.residency.isCurrent(plan)) throw new TypeError('stale image plan');
  }
  /** Deletes the texture of a page no longer found; its dependent bindings are gone already. */
  private destroyPage(entry: PageEntry): void {
    const resource = entry.resource?.resource;
    if (!resource || resource.cleaned) return;
    const failures = cleanupWebGPUTexture(resource);
    if (failures.length) {
      this.noteUnknownResource(resource);
      this.proofFailed(failures[0]);
      throw failures[0];
    }
    // The native callback ran with the entire detached allocation charged.
    this.residency.deleted(entry);
    this.imageCleanup.delete(entry);
  }
  private beginImageResidency(record: Submission, plan: PagePlan): void {
    this.assertPagePlanCurrent(plan);
    if (!this.busy) throw new TypeError('stale image plan');
    // This phase only transfers metadata. Buffer leases must be attached and
    // claimed before any victim's captured native destroy can reenter.
    this.residency.begin(plan);
    record.imageUse = { plan, validations: new Set(), touchedQueue: false };
    for (const { resource } of plan.hits.values())
      if (resource?.validation) record.imageUse.validations.add(resource.validation);
    this.resourceTotal('readyCapacityEvictions', plan.victims.length);
    this.sampleResourceImages();
  }
  /** Makes and writes the texture of a page, or queues its rows for a staged frame. */
  private makePage(record: Submission, gate: () => void, index: number, entry: PageEntry): WebGPUPage {
    const use = record.imageUse!,
      { image, levels: wanted = 1, encoding } = record.projectionPlan!.views[index]!,
      half = entry.grade === 'half' ? sharedHalfPage2D(image, wanted)! : undefined,
      size = half ?? { width: image.width, height: image.height, levels: wanted },
      page = this.pageTexture(record, gate, sharedWebGPUPageFormat(image, encoding), size, entry.bytes, made => {
        record.textures.push(made.resource);
        this.residency.allocated(use.plan, entry, made);
        this.sampleResourceImages();
      });
    // A page with smaller copies carries each level's bytes after the one before it. A compressed page has one level,
    // its blocks as they are, written a row of blocks at a time: bytesPerRow and rowsPerImage count rows of blocks.
    const whole = record.projections[index]!,
      chain = half ? halveSharedPagePixels(whole, image.width, image.height, wanted) : whole,
      levels = sharedPageLevelLayout2D(size.width, size.height, size.levels);
    if (record.stage) {
      for (const [mipLevel, { width, height, offset }] of levels.entries()) {
        const row = pageRowLayout(page.format, width);
        record.stage.writes.push({
          kind: 'texture',
          texture: page.resource.texture,
          data: chain.subarray(offset, offset + row.bytes * (height / row.texels)),
          width,
          height,
          rowBytes: row.bytes,
          rowTexels: row.texels,
          offset: 0,
          mipLevel
        });
      }
      return page;
    }
    // Attempted queue writes retain the original fence obligation, including throws.
    use.touchedQueue = true;
    for (const [mipLevel, { width, height, offset }] of levels.entries()) {
      const row = pageRowLayout(page.format, width),
        rows = height / row.texels;
      (record.owner?.native.writeTexture ?? this.writeTexture!)(
        { texture: page.resource.texture, mipLevel, origin: { x: 0, y: 0, z: 0 }, aspect: 'all' },
        chain.subarray(offset, offset + row.bytes * rows),
        { offset: 0, bytesPerRow: row.bytes, rowsPerImage: rows },
        { width, height, depthOrArrayLayers: 1 }
      );
    }
    if (record.shared) this.resourcePageWrite(chain.byteLength);
    gate();
    return page;
  }
  /** The texture the draws of a page sample: held, made now, or, for one the device had no room for, one clear texel. */
  private realizePage(record: Submission, gate: () => void, index: number): WebGPUPage {
    gate();
    const { plan } = record.imageUse!,
      held = plan.hits.get(index)?.resource;
    if (held) {
      record.views.push(held.view!);
      return held;
    }
    const entry = plan.made.get(index);
    if (entry) return this.makePage(record, gate, index, entry);
    const size = { width: 1, height: 1, levels: 1 };
    // A texture starts as zero, which is transparent: nothing is written.
    // Each frame has its own: one another frame made may be what there was no memory for.
    return (record.blankPage ??= this.pageTexture(record, gate, 'rgba8unorm-srgb', size, 4, page => {
      record.textures.push(page.resource);
    }));
  }
  /**
   * Makes a page the device refused before whole again, in error scopes of its own: whether there was room now is
   * known after the frame, which draws what stands for the page until then.
   */
  private tryPage(record: Submission, gate: () => void, outcomes: Promise<unknown>[]): void {
    const { plan } = record.imageUse!,
      { trial } = plan;
    if (!trial) return;
    const push = this.push!,
      pop = this.pop!,
      answers: Promise<GPUError | null>[] = [];
    let pushed = 0;
    try {
      for (const filter of ['out-of-memory', 'validation'] as const) {
        gate();
        push(filter);
        pushed++;
      }
      gate();
      this.makePage(record, gate, trial.index, trial.entry);
    } finally {
      for (; pushed > 0; pushed--) {
        try {
          answers.push(observed(pop()));
        } catch (cause) {
          answers.push(observed(Promise.reject(cause)));
        }
      }
      outcomes.push(
        observed(
          Promise.all(answers).then(
            faults => {
              if (faults.every(fault => !fault) || record.owner?.invalidated) return;
              const resource = trial.entry.resource?.resource;
              if (!resource || resource.cleaned) return;
              record.textures.splice(record.textures.indexOf(resource), 1);
              for (const cause of cleanupWebGPUTexture(resource)) {
                this.noteUnknownResource(resource);
                throw this.recordAsyncFailure(record, 'WEBGPU_RENDER_FAILED', cause, 'cleanup');
              }
              this.residency.withdrawn(plan, trial.entry);
              this.residency.refuseTrial(plan);
              this.sampleResourceImages();
            },
            cause => {
              throw this.recordAsyncFailure(record, 'WEBGPU_SCOPE_FAILED', cause, 'frame');
            }
          )
        )
      );
    }
  }
  private sharedWrite(
    record: Submission,
    buffer: GPUBuffer,
    data: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer> | Uint8Array<ArrayBuffer>,
    unit: number
  ): void {
    if (record.stage) {
      record.stage.writes.push({ kind: 'buffer', buffer, data, unit, offset: 0 });
      return;
    }
    if (record.imageUse) record.imageUse.touchedQueue = true;
    (record.owner?.native.write ?? this.write!)(buffer, 0, data);
  }
  private isReuseEligible(record: Submission): boolean {
    return (
      this.state === 'active' &&
      this.imageEnabled &&
      (SHARED_OPTIONS.get(this)?.recovery ? !this.generationFailure : !this.firstFailure) &&
      (!record.owner || (record.owner === this.owner && !record.owner.invalidated)) &&
      !this.unsafe &&
      !this.finalizing &&
      !record.failure &&
      !record.unsafe
    );
  }
  private finishImageResidency(record: Submission, allowPromotion: boolean): void {
    const use = record.imageUse;
    if (!use) return;
    record.imageUse = undefined;
    const made = [...use.plan.made.values(), ...(use.plan.trial ? [use.plan.trial.entry] : [])];
    const gone = this.residency.finish(use.plan, allowPromotion && this.isReuseEligible(record));
    for (const { resource } of made) {
      if (!resource) continue;
      delete resource.validation;
      // Whether kept, still drawn by another frame, or gone: the Host owns it now, the record no longer.
      const at = record.textures.indexOf(resource.resource);
      if (at >= 0) record.textures.splice(at, 1);
    }
    for (const entry of gone) {
      try {
        this.destroyPage(entry);
      } catch (cause) {
        const failure = this.fail('WEBGPU_RENDER_FAILED', cause, 'cleanup', record.serial, true);
        record.unsafe = true;
        record.failure ??= failure;
      }
    }
    this.sampleResourceImages();
  }
  private invalidateImageResidency(): void {
    this.imageEnabled = false;
    this.bufferPool.invalidate();
    this.bindingCache.invalidate();
  }
  private closeImageResidency(): void {
    this.invalidateImageResidency();
    for (const entry of new Set([...this.residency.release(), ...this.imageCleanup])) {
      try {
        this.destroyPage(entry);
      } catch (cause) {
        this.fail('WEBGPU_RENDER_FAILED', cause, 'cleanup', null, true);
      }
    }
  }

  private submissionBuffer(record: Submission, requestId: number, gate: () => void): SubmissionBufferLease {
    gate();
    const existing = record.bufferLeases[requestId];
    if (existing) return existing as SubmissionBufferLease;
    const request = record.bufferPlan.requests[requestId]!;
    if (request.kind !== 'buffer') throw new TypeError('Expected buffer lease');
    const resource = this.ownedBuffer(request.byteLength, request.usage, record, gate);
    const lease = (record.owner?.pool ?? this.bufferPool).registerCreated(request, resource);
    // Slots are preallocated before admission commits, in request order.
    // Transfer from the raw owner without a post-registration allocation.
    record.bufferLeases[requestId] = lease;
    record.resources.length--;
    return lease as SubmissionBufferLease;
  }
  private submissionBinding(
    record: Submission,
    key: DrawBindingKey,
    entries: GPUBindGroupEntry[],
    image: PageEntry | undefined,
    gate: () => void
  ): GPUBindGroup {
    gate();
    const binding =
      (record.owner?.cache ?? this.bindingCache).lookup(key) ??
      (record.owner?.native.bindGroup ?? this.bindGroup!)({ layout: key.layout, entries });
    // The record owns the returned binding before checking a native callback's state.
    record.bindings.push(binding);
    record.bindingCandidates.push({ key, binding, image });
    gate();
    return binding;
  }
  // The historical method name is retained, but the single cleanup path is
  // kind-aware for mixed target/buffer victims, returns and terminal close.
  private destroyPooledBuffer(handle: RetentionHandle, pool = this.bufferPool, cache = this.bindingCache): void {
    this.bufferCleanup.add(handle);
    if (handle.kind === 'buffer') cache.invalidateBuffer(handle.identity);
    pool.detach(handle);
    if (handle.resource.cleaned) return;
    const failures =
      handle.kind === 'buffer' ? cleanupWebGPUBuffer(handle.resource) : cleanupWebGPUTexture(handle.resource);
    if (handle.resource.settlement === 'context-invalidated') pool.contextInvalidated(handle);
    else pool.destroyed(handle, failures.length === 0);
    if (failures.length) {
      this.noteUnknownResource(handle.resource);
      this.proofFailed(failures[0]);
      throw failures[0];
    }
    this.bufferCleanup.delete(handle);
  }
  private closeBuffers(): void {
    this.bufferPool.invalidate();
    this.bindingCache.clear();
    this.closingBuffers = this.bufferPool.detachIdleForClose();
    for (const handle of this.closingBuffers) {
      try {
        this.destroyPooledBuffer(handle);
      } catch (cause) {
        this.fail('WEBGPU_RENDER_FAILED', cause, 'cleanup', null, true);
      }
    }
    for (const handle of this.bufferCleanup) {
      if (handle.resource.cleaned) continue;
      try {
        this.destroyPooledBuffer(handle);
      } catch (cause) {
        this.fail('WEBGPU_RENDER_FAILED', cause, 'cleanup', null, true);
      }
    }
    this.closingBuffers = [];
  }

  private sharedOwnerSnapshot(): SharedOwnerSnapshot2D {
    this.active();
    return {
      pendingFrames: this.ledger.size,
      pendingUploadBytes: this.pendingUploadBytes,
      pendingReadbackBytes: this.pendingReadbackBytes,
      pendingTextureBytes: this.pendingTextureBytes,
      pendingGeometryBytes: this.pendingGeometryBytes,
      serial: this.lastSerial,
      pendingColorBytes: this.pendingColorBytes,
      pendingCanonicalBytes: this.pendingCanonicalBytes
    };
  }
  private renderSharedOwnedFrame(
    input: SharedRenderFrame2D,
    staging?: { options: SharedFrameUploadOptions | undefined },
    layerInput?: LayerInput
  ): undefined | SharedFrameUpload {
    this.active();
    if (this.busy) throw error('WEBGPU_REENTRANT');
    this.busy = true;
    this.cpu = deferred<void>();
    let batch: PreparedSharedBatchPlan2D | undefined,
      signal: StageSignal | undefined,
      materialized = 0;
    try {
      let ownedFailure: object | undefined;
      const trusted = new WeakSet<object>();
      const refuse: (code: WebGPUHostErrorCode) => never = code => {
        const failure = new ClassifiedWebGPUFailure(code);
        trusted.add(failure);
        throw failure;
      };
      let admitted: SharedPlan;
      try {
        admitted = runOwnedPreparationScope(
          () => {
            const admitted = SHARED_OPTIONS.get(this);
            if (!admitted) refuse('WEBGPU_FRAME_PROFILE_UNSUPPORTED');
            const frame = readOwnedSharedFrame(input);
            if (!frame || !this.layers.accepts(frame)) refuse('WEBGPU_FRAME_PROFILE_UNSUPPORTED');
            if (staging) {
              try {
                signal = this.captureStageSignal(staging.options);
              } catch (cause) {
                if (cause instanceof ClassifiedWebGPUFailure) trusted.add(cause);
                throw cause;
              }
            }
            const layerWrite = layerInput && 'write' in layerInput ? layerInput.write : undefined;
            const layerReads =
              layerInput && 'placements' in layerInput
                ? this.readLayers(layerInput.placements, frame.width, frame.height, refuse)
                : undefined;
            // A bake is drawn at one texel per source unit and keeps its alpha.
            const options = layerWrite ? { ...admitted, pixelRatio: 1 } : admitted;
            const alpha = layerWrite ? 'premultiplied' : options.outputAlpha;
            const refusal = sharedFrameProfileRefusal2D(frame, options.blendSpace, alpha);
            if (refusal) refuse(refusal === 'profile' ? 'WEBGPU_FRAME_PROFILE_UNSUPPORTED' : 'WEBGPU_FRAME_INVALID');
            if (layerWrite) {
              const validateTarget = targetBakes.get(frame);
              validateTarget?.();
              const target = !!validateTarget;
              const reused = this.layers.charge(layerWrite, frame.width * frame.height * 4, target);
              const bake = sharedLayerBakeRefusal2D(frame, this.layerBytes - reused, target);
              if (bake)
                refuse(
                  bake === 'reading'
                    ? 'WEBGPU_LAYER_NOT_READY'
                    : bake === 'invalid'
                      ? 'WEBGPU_LAYER_INVALID'
                      : 'WEBGPU_LAYER_BUDGET'
                );
            }
            const backing = sharedBackingExtent2D(frame, options.pixelRatio, options.maxBackingPixels);
            if (!backing) refuse('WEBGPU_BACKING_LIMIT');
            const { width, height } = backing;
            // A bake is another sequence of frames; it neither takes nor replaces what the ordinary frames keep.
            // A compressed page is admitted only in a format the current device samples.
            const prepared = prepareSharedDrawsForSubmission2D(
                frame,
                width,
                height,
                options,
                layerWrite ? undefined : this.retention,
                this.sampledCompressedFormats(),
                this.shaderAdmission(frame)
              ),
              ticket = !layerWrite && this.ticket && !this.ticket.bound ? this.ticket : undefined;
            const storage = planSharedSubmission2D(
              prepared,
              options,
              this.limits,
              this.sharedOwnerSnapshot(),
              staging ? options.enableReadback : ticket !== undefined
            );
            this.active();
            const packed = packSharedSubmission2D(prepared);
            this.active();
            const sampled = packed.map(entry =>
              'barrier' in entry || entry.vertexCount === 0 ? undefined : entry.prepared.pageIndex
            );
            // And the extra pictures of its shaders. Those of a shader that does not run yet are ready when it does.
            for (const use of frame.shaderUses ?? []) sampled.push(...use.pages);
            const needs = sharedPageNeeds2D(storage, sampled);
            if (!staging && !layerWrite && !ticket && this.preparation.holds(needs, this.largeFrameWait))
              refuse('WEBGPU_BACKPRESSURE');
            this.preparation.finish(needs);
            const imagePlan = this.residency.plan(needs, !staging);
            this.preparation.refresh(needs, imagePlan);
            const pages = materializeSharedPages2D(
              storage,
              { has: index => imagePlan.made.has(index) || imagePlan.trial?.index === index },
              this.resourceCpu
            );
            materialized = pages.canonicalBytes;
            this.active();
            for (const { index, cause } of pages.unread) {
              this.residency.unread(imagePlan, index);
              this.diagnose(Object.freeze({ code: 'WEBGPU_IMAGE_UNREADABLE', cause, phase: 'frame', serial: null }));
            }
            // A staged frame writes its rows after later frames are prepared, so it is given batches of its own.
            batch = prepareSharedBatches2D(
              packed,
              this.limits.maxBufferSize,
              this.batchScratch,
              staging ? undefined : prepared.retention
            );
            this.active();
            const regions = batch.draws.some(draw => draw.regionWindow >= 0)
              ? packSharedRegionWindows2D(prepared.frame, imagePlan)
              : undefined;
            return { storage, imagePlan, ...pages, ticket, batch, regions, layerWrite, layerReads };
          },
          failure => {
            ownedFailure = failure;
          }
        );
      } catch (cause) {
        if (this.state !== 'active') throw this.stateError();
        if (cause instanceof ClassifiedWebGPUFailure && trusted.has(cause)) throw cause.publicError;
        if (cause === ownedFailure) {
          if (cause instanceof SharedPreparationError)
            throw error(
              cause.reason === 'profile'
                ? 'WEBGPU_FRAME_PROFILE_UNSUPPORTED'
                : cause.reason === 'budget'
                  ? 'WEBGPU_FRAME_BUDGET'
                  : cause.reason === 'precision'
                    ? 'WEBGPU_PRECISION_UNSUPPORTED'
                    : 'WEBGPU_FRAME_INVALID',
              cause
            );
          if (cause instanceof SharedStorageError2D)
            throw error(
              cause.reason === 'device'
                ? 'WEBGPU_DEVICE_LIMIT'
                : cause.reason === 'backpressure'
                  ? 'WEBGPU_BACKPRESSURE'
                  : cause.reason === 'serial'
                    ? 'WEBGPU_SERIAL_EXHAUSTED'
                    : 'WEBGPU_FRAME_BUDGET',
              cause,
              cause.details
            );
          if (cause instanceof GeometryPreparationError)
            throw error(
              cause.reason === 'range'
                ? 'WEBGPU_GEOMETRY_RANGE'
                : cause.reason === 'budget'
                  ? 'WEBGPU_FRAME_BUDGET'
                  : 'WEBGPU_PRECISION_UNSUPPORTED',
              cause.cause
            );
        }
        throw error('WEBGPU_FRAME_INVALID', cause);
      }
      return this.submitShared(admitted, staging ? { signal } : undefined);
    } finally {
      if (!batch?.transferred) this.resourceCpu.canonicalBytes -= materialized;
      if (batch && !batch.transferred) this.batchScratch.release(batch);
      this.busy = false;
      const call = this.memoryCall;
      if (call !== undefined) {
        this.memoryCall = undefined;
        this.answerMemory(call);
      }
      this.turns.drawn();
      this.cpu.resolve();
    }
  }

  private captureStageSignal(options: SharedFrameUploadOptions | undefined): StageSignal | undefined {
    const gate = (): void => this.active();
    try {
      if (options !== undefined && !isObject(options)) throw new TypeError('Upload options');
      const signal = options?.signal;
      gate();
      if (signal === undefined) return undefined;
      if (!isObject(signal)) throw new TypeError('Upload signal');
      const add = this.method(signal, 'addEventListener', gate),
        remove = this.method(signal, 'removeEventListener', gate);
      const aborted = signal.aborted;
      gate();
      if (typeof aborted !== 'boolean') throw new TypeError('Signal aborted');
      const captured: StageSignal = {
        signal,
        add,
        remove,
        aborted: false,
        abortFailure: undefined,
        readingReason: false
      };
      if (aborted) {
        const failure = this.stageAbortReason(captured);
        throw new ClassifiedWebGPUFailure(failure.code as WebGPUHostErrorCode, failure.cause, failure);
      }
      return captured;
    } catch (cause) {
      if (this.state !== 'active') throw this.stateError();
      if (cause instanceof ClassifiedWebGPUFailure) throw cause;
      throw new ClassifiedWebGPUFailure('WEBGPU_UPLOAD_OPTIONS_INVALID', cause);
    }
  }
  private stageAbortReason(signal: StageSignal): EgretError {
    if (signal.abortFailure) return signal.abortFailure;
    signal.aborted = true;
    signal.readingReason = true;
    let failure: EgretError;
    try {
      const reason = signal.signal.reason;
      failure = error('WEBGPU_UPLOAD_ABORTED', reason);
    } catch (cause) {
      failure = error('WEBGPU_UPLOAD_OPTIONS_INVALID', cause);
    }
    signal.readingReason = false;
    if (this.state !== 'active') failure = this.stateError();
    signal.abortFailure = failure;
    return failure;
  }
  private stageGate(record: Submission): void {
    this.active();
    if (record.owner !== this.owner || record.owner?.invalidated) throw error('WEBGPU_UPLOAD_STALE');
    if (
      record.stage &&
      !record.stage.failure &&
      record.stage.phase !== 'submitted' &&
      this.now() >= record.stage.deadline
    )
      this.revokeStage(record, error('WEBGPU_UPLOAD_EXPIRED'));
    this.active();
    if (record.stage?.failure) throw record.stage.failure;
    if (record.stage?.phase === 'revoked') throw error('WEBGPU_UPLOAD_ABORTED');
  }
  private removeStageListener(stage: StageRecord): void {
    if (stage.removeOnce) return;
    stage.removeOnce = true;
    stage.cancelDeadline?.();
    stage.cancelDeadline = undefined;
    const listener = stage.listener,
      signal = stage.signal;
    stage.listener = undefined;
    stage.signal = undefined;
    if (listener && signal) signal.remove('abort', listener);
  }
  /** A retained public ticket closes over only its cleared record, never admission arguments. */
  private createStageHandle(record: Submission): SharedFrameUpload {
    const stage = record.stage!;
    const host = this;
    const handle = Object.freeze({
      ready: stage.ready.promise,
      submit(this: unknown): SharedFrameSubmission {
        if (this !== handle) throw error('WEBGPU_UPLOAD_INVALID');
        return host.submitStage(record);
      },
      dispose(this: unknown): void {
        if (this !== handle) throw error('WEBGPU_UPLOAD_INVALID');
        if (stage.phase === 'submitted' || stage.phase === 'revoked') return;
        host.revokeStage(record, error('WEBGPU_UPLOAD_DISPOSED'));
      }
    }) as unknown as SharedFrameUpload;

    return handle;
  }
  private admitStageRecord(
    record: Submission,
    p: SharedPlan,
    done: ReturnType<typeof deferred<void>>,
    signal: StageSignal | undefined,
    deadline: number
  ): SharedFrameUpload {
    const stage: StageRecord = {
      deadline,
      plan: p,
      frameId: p.storage.prepared.frame.frameId,
      generation: record.owner!.number,
      done,
      ready: deferred<SharedFrameUploadReady>(),
      native: deferred<void>(),
      signal,
      phase: 'admitted',
      failure: undefined,
      returned: false,
      listener: undefined,
      removeOnce: false,
      cancelDeadline: undefined,
      recipe: undefined,
      writes: [],
      cursor: 0,
      outcomes: [],
      touched: false,
      proofStarted: false,
      proofSettled: false,
      inside: false
    };
    record.stage = stage;
    record.completion = observed(
      done.promise.then(() => {
        if (record.failure) throw record.failure;
      })
    );
    const handle = this.createStageHandle(record);
    try {
      stage.cancelDeadline = this.ownedTimeout(() => this.revokeStage(record, error('WEBGPU_UPLOAD_EXPIRED')), 10000);
      if (signal) {
        stage.listener = () => {
          if (signal.aborted || stage.phase === 'submitted' || stage.phase === 'revoked') return;
          // Revoke authority before the controlled reason getter, but publish its tagged result afterwards.
          stage.phase = 'revoked';
          signal.aborted = true;
          const failure = this.stageAbortReason(signal);
          this.revokeStage(record, failure);
        };
        signal.add('abort', stage.listener, { once: true });
        this.active();
        const aborted = signal.signal.aborted;
        this.active();
        if (typeof aborted !== 'boolean') throw new TypeError('Signal aborted');
        if (aborted && !signal.aborted) stage.listener();
        if (stage.failure) throw stage.failure;
      }
      this.stageGate(record);
      for (const handle of record.bufferPlan.victims) this.bufferCleanup.add(handle);
      this.beginImageResidency(record, p.imagePlan);
      this.bufferPool.claim(record.bufferPlan);
      record.bufferClaimed = true;
      this.stageGate(record);
      stage.returned = true;
      this.scheduleStagePump();
      return handle;
    } catch (cause) {
      const failure =
        this.state !== 'active' ? this.stateError() : (stage.failure ?? error('WEBGPU_UPLOAD_OPTIONS_INVALID', cause));
      // No native operation has begun. Subscription failures unwind this exact charged record synchronously.
      stage.phase = 'revoked';
      stage.failure = failure;
      record.failure = failure;
      stage.ready.reject(failure);
      stage.native.reject(failure);
      try {
        this.removeStageListener(stage);
      } catch {}
      try {
        this.retire(record);
      } finally {
        done.resolve();
      }
      throw failure;
    }
  }
  private revokeStages(cause: EgretError): void {
    // Latch every authority before the first captured signal-removal callback can reenter.
    const affected: Submission[] = [];
    for (const record of this.ledger) {
      const stage = record.stage;
      if (stage && stage.phase !== 'submitted' && !stage.failure) {
        stage.phase = 'revoked';
        stage.failure = cause;
        record.failure ??= cause;
        stage.ready.reject(cause);
        stage.native.reject(cause);
        affected.push(record);
      }
    }
    for (const record of affected) this.finishStageRevocation(record);
  }
  private revokeStage(record: Submission, cause: EgretError): void {
    const stage = record.stage!;
    if (stage.phase === 'submitted' || stage.failure) return;
    stage.phase = 'revoked';
    stage.failure = this.state === 'active' ? cause : this.stateError();
    record.failure ??= stage.failure;
    stage.ready.reject(stage.failure);
    stage.native.reject(stage.failure);
    this.finishStageRevocation(record);
  }
  private finishStageRevocation(record: Submission): void {
    const stage = record.stage!;
    try {
      this.removeStageListener(stage);
    } catch (cause) {
      stage.failure ??= error('WEBGPU_UPLOAD_OPTIONS_INVALID', cause);
      record.failure ??= stage.failure;
    }
    if (![...this.ledger].some(item => item.stage?.phase === 'admitted' || item.stage?.phase === 'uploading')) {
      this.cancelStagePump?.();
      this.cancelStagePump = undefined;
      this.stagePumpScheduled = false;
    }
    if (!stage.returned || stage.inside) return;
    if (stage.proofSettled) this.retireStage(record);
    else if (!stage.proofStarted) this.proveStage(record);
  }
  private retireStage(record: Submission): void {
    const stage = record.stage!;
    // Scope rejection and observer failure are Host/owner classifications.
    // Latch them before the shared retirement sink can release this record.
    if (this.unsafe || record.owner?.unknown) record.unsafe = true;
    try {
      if (!record.unsafe) this.retire(record);
    } catch (cause) {
      record.unsafe = true;
      record.failure ??= this.fail('WEBGPU_RENDER_FAILED', cause, 'cleanup', record.serial, true);
    } finally {
      stage.writes.length = 0;
      stage.recipe = undefined;
      stage.done.resolve();
    }
  }
  private scheduleStagePump(): void {
    if (this.stagePumpScheduled) return;
    this.stagePumpScheduled = true;
    this.cancelStagePump = this.ownedTimeout(() => {
      this.cancelStagePump = undefined;
      this.stagePumpScheduled = false;
      this.pumpStages();
    }, 0);
  }
  private pumpStages(): void {
    if (this.busy) {
      this.scheduleStagePump();
      return;
    }
    let remaining = 4194304,
      more = false;
    this.busy = true;
    this.cpu = deferred<void>();
    try {
      for (const record of this.ledger) {
        const stage = record.stage;
        if (!stage || (stage.phase !== 'admitted' && stage.phase !== 'uploading')) continue;
        if (remaining === 0) {
          more = true;
          continue;
        }
        stage.inside = true;
        const gate = (): void => this.stageGate(record);
        try {
          gate();
          stage.phase = 'uploading';
          this.scoped(
            null,
            'frame',
            stage.outcomes,
            gate,
            () => {
              if (!stage.recipe) {
                for (const entry of stage.plan!.imagePlan.victims) {
                  gate();
                  this.destroyPage(entry);
                  gate();
                }
                for (const handle of record.bufferPlan.victims) {
                  gate();
                  this.destroyPooledBuffer(handle);
                  gate();
                }
                const color = record.bufferPlan.requests.find(request => request.kind === 'color')!.id;
                stage.recipe = this.prepareSharedGPU(record, stage.plan!, color, gate, stage.outcomes);
              }
              while (stage.cursor < stage.writes.length) {
                const write = stage.writes[stage.cursor]!;
                // A texture is written in whole rows: of texels, or of 4 x 4 blocks for a compressed page.
                const unit = write.kind === 'buffer' ? write.unit : write.rowBytes;
                const available =
                  write.kind === 'buffer'
                    ? write.data.byteLength - write.offset
                    : write.rowBytes * (write.height / write.rowTexels) - write.offset;
                const count = Math.min(available, Math.floor(remaining / unit) * unit);
                if (count === 0) {
                  more = true;
                  break;
                }
                gate();
                stage.touched = true;
                if (record.imageUse) record.imageUse.touchedQueue = true;
                if (write.kind === 'buffer') {
                  const view = new Uint8Array(write.data.buffer, write.data.byteOffset + write.offset, count);
                  record.owner!.native.write(write.buffer, write.offset, view);
                } else {
                  const row = write.rowBytes,
                    rows = count / row;
                  record.owner!.native.writeTexture(
                    {
                      texture: write.texture,
                      mipLevel: write.mipLevel,
                      origin: { x: 0, y: (write.offset / row) * write.rowTexels, z: 0 },
                      aspect: 'all'
                    },
                    write.data,
                    { offset: write.offset, bytesPerRow: row, rowsPerImage: rows },
                    { width: write.width, height: rows * write.rowTexels, depthOrArrayLayers: 1 }
                  );
                  this.resourcePageWrite(count);
                }
                write.offset += count;
                remaining -= count;
                gate();
                if (count === available) stage.cursor++;
              }
            },
            record
          );
        } catch (cause) {
          const failure =
            stage.failure ??
            (this.state !== 'active'
              ? this.stateError()
              : cause instanceof ClassifiedWebGPUFailure
                ? cause.publicError
                : this.fail('WEBGPU_RENDER_FAILED', cause, 'frame', null));
          this.revokeStage(record, failure);
        } finally {
          stage.inside = false;
        }
        if (stage.failure || stage.cursor === stage.writes.length) this.proveStage(record);
        else more = true;
      }
    } finally {
      this.busy = false;
      this.cpu.resolve();
    }
    if (more && this.state === 'active') this.scheduleStagePump();
  }
  private proveStage(record: Submission): void {
    const stage = record.stage!;
    if (stage.proofStarted) return;
    stage.proofStarted = true;
    if (!stage.failure) stage.phase = 'proof';
    const outcomes = [...stage.outcomes];
    if (stage.touched) {
      try {
        outcomes.push(
          observed(record.owner!.fence()).catch(cause => {
            throw this.recordAsyncFailure(record, 'WEBGPU_QUEUE_FAILED', cause, 'frame');
          })
        );
      } catch (cause) {
        outcomes.push(observed(Promise.reject(this.recordAsyncFailure(record, 'WEBGPU_QUEUE_FAILED', cause, 'frame'))));
      }
    }
    observed(
      Promise.allSettled(outcomes).then(results => {
        stage.proofSettled = true;
        const rejected = results.find(result => result.status === 'rejected');
        if (rejected?.status === 'rejected' && !stage.failure) {
          const cause = rejected.reason;
          this.revokeStage(
            record,
            cause instanceof ClassifiedWebGPUFailure ? cause.publicError : (cause as EgretError)
          );
        }
        if (!stage.failure) {
          try {
            this.stageGate(record);
            stage.phase = 'ready';
            stage.ready.resolve(Object.freeze({ generation: stage.generation, frameId: stage.frameId }));
          } catch (cause) {
            this.revokeStage(record, cause as EgretError);
          }
        }
        if (stage.failure) this.retireStage(record);
      })
    ).catch(cause => {
      record.unsafe = true;
      record.failure = this.fail('WEBGPU_RENDER_FAILED', cause, 'cleanup', null, true);
      stage.ready.reject(record.failure);
      stage.done.resolve();
    });
  }
  private submitStage(record: Submission): SharedFrameSubmission {
    const stage = record.stage!;
    this.active();
    if (this.busy) throw error('WEBGPU_REENTRANT');
    if (stage.generation !== this.generation || this.owner?.invalidated) throw error('WEBGPU_UPLOAD_STALE');
    if (stage.phase === 'submitted') throw error('WEBGPU_UPLOAD_USED');
    if (!stage.failure && this.now() >= stage.deadline) this.revokeStage(record, error('WEBGPU_UPLOAD_EXPIRED'));
    this.active();
    if (stage.failure) throw stage.failure;
    if (stage.phase !== 'ready') throw error('WEBGPU_UPLOAD_NOT_READY');
    if (this.lastSerial === Number.MAX_SAFE_INTEGER) throw error('WEBGPU_SERIAL_EXHAUSTED');
    this.busy = true;
    this.cpu = deferred<void>();
    const plan = stage.plan!,
      { storage } = plan,
      { frame, width, height } = storage.prepared;
    let ticket: Ticket | undefined,
      staging: OwnedWebGPUBuffer | undefined,
      synchronous: EgretError | undefined,
      submitted = false,
      touched = false;
    const outcomes: Promise<unknown>[] = [];
    try {
      record.serial = ++this.lastSerial;
      stage.phase = 'submitted';
      if (record.imageUse) record.imageUse.touchedQueue = false;
      ticket = this.ticket && !this.ticket.bound ? this.ticket : undefined;
      if (ticket) ticket.bound = true;
      this.removeStageListener(stage);
      const gate = (): void => {
        this.active();
        if (record.owner !== this.owner || record.owner?.invalidated) throw error('WEBGPU_UPLOAD_STALE');
      };
      this.scoped(
        record.serial,
        'frame',
        outcomes as Promise<void>[],
        gate,
        () => {
          const oldWidth = this.surface.width;
          gate();
          const oldHeight = this.surface.height;
          gate();
          if (oldWidth !== width) {
            this.surface.width = width;
            gate();
          }
          if (oldHeight !== height) {
            this.surface.height = height;
            gate();
          }
          const actualWidth = this.surface.width;
          gate();
          const actualHeight = this.surface.height;
          gate();
          if (actualWidth !== width || actualHeight !== height) throw new Error('Canvas rejected dimensions');
          if (oldWidth !== width || oldHeight !== height) this.configureSurface(gate);
          staging = ticket ? this.ownedBuffer(storage.staging, 9, record, gate) : undefined;
          touched = true;
          submitted = this.drawSharedGPU(record, plan, stage.recipe!, staging, ticket, gate);
        },
        record
      );
    } catch (cause) {
      synchronous =
        this.state !== 'active'
          ? this.stateError()
          : cause instanceof ClassifiedWebGPUFailure
            ? cause.publicError
            : this.fail('WEBGPU_RENDER_FAILED', cause, 'frame', record.serial);
      record.failure = synchronous;
    }
    try {
      this.finishSubmission(
        record,
        ticket,
        stage.done,
        outcomes,
        touched,
        synchronous,
        submitted,
        staging,
        frame.frameId,
        width,
        height,
        storage.rowPitch,
        storage.output
      );
      return Object.freeze({
        generation: stage.generation,
        frameId: frame.frameId,
        serial: record.serial,
        completed: stage.native.promise
      });
    } finally {
      this.busy = false;
      this.cpu.resolve();
    }
  }
  private recordAsyncFailure(
    record: Submission,
    code: WebGPUHostErrorCode,
    cause: unknown,
    phase: WebGPUHostFailure['phase']
  ): EgretError {
    const owner = record.owner;
    if (owner?.invalidated && !owner.unknown && !record.unsafe)
      return record.failure ?? error('WEBGPU_DEVICE_LOST', cause);
    record.unsafe = true;
    if (owner) owner.unknown = true;
    if (owner && this.owner !== owner) {
      this.proofFailed(cause);
      return error(code, cause);
    }
    return this.fail(code, cause, phase, record.serial, true);
  }

  private submissionTarget(
    record: Submission,
    requestId: number,
    gate: () => void
  ): { resource: OwnedWebGPUTexture; view: GPUTextureView } {
    gate();
    const request = record.bufferPlan.requests[requestId]!;
    if (request.kind === 'buffer') throw new TypeError('Expected target lease');
    let lease = record.bufferLeases[requestId];
    if (!lease) {
      const raw = record.shared?.rawTargets.find(slot => slot.requestId === requestId);
      if (!raw) throw new TypeError('Missing raw target owner');
      // The slot already exists: retain the returned native object before
      // allocating its registered wrapper or reading any external method.
      raw.logicalByteLength = request.byteLength;
      raw.texture = (record.owner?.native.texture ?? this.texture!)({
        size: { width: request.width, height: request.height, depthOrArrayLayers: 1 },
        dimension: '2d',
        format: request.format,
        mipLevelCount: 1,
        sampleCount: 1,
        usage: request.usage
      });
      const texture = raw.texture;
      try {
        raw.destroy = this.method(texture, 'destroy', () => undefined);
      } catch (cause) {
        record.unsafe = true;
        this.proofFailed(cause);
        throw cause;
      }
      gate();
      const resource: OwnedWebGPUTexture = {
        texture,
        destroy: raw.destroy,
        cleaned: false,
        logicalByteLength: request.byteLength,
        ...(raw.diagnosticUnknown ? { diagnosticUnknown: true } : {})
      };
      if (record.owner) resource.generation = record.owner;
      lease = (record.owner?.pool ?? this.bufferPool).registerCreated(request, resource);
      record.bufferLeases[requestId] = lease;
      // Only the completed, recorded registration transfers ownership.
      raw.texture = undefined;
      raw.destroy = undefined;
    }
    if (lease.handle.kind === 'buffer') throw new TypeError('Target lease kind');
    const resource = lease.handle.resource,
      view = this.method(resource.texture, 'createView', gate)();
    record.views.push(view);
    gate();
    return { resource, view };
  }
  private submitShared(p: SharedPlan, stageInput?: { signal: StageSignal | undefined }): undefined | SharedFrameUpload {
    const { storage, imagePlan, batch } = p,
      { prepared } = storage,
      { frame, width, height } = prepared;
    this.assertPagePlanCurrent(imagePlan);
    const requests: RetentionRequest[] = [];
    const buffer = (
      role: SubmissionBufferRequest['role'],
      usage: SubmissionBufferRequest['usage'],
      byteLength: number
    ): void => {
      if (byteLength > 0) requests.push({ kind: 'buffer', id: requests.length, role, usage, byteLength });
    };
    // One vertex buffer holds the rows of every draw and one uniform buffer every block, each of a size class the
    // pool keeps between frames; a frame larger than the device's largest buffer takes more than one.
    const uploads = planSharedUploadLayout2D(
      batch.draws,
      p.regions?.byteLength ?? 0,
      prepared.effects.groups.map(group => group.uniform.byteLength),
      (p.layerReads ?? []).map(() => SHARED_LAYER_UNIFORM_BYTES),
      this.limits.maxBufferSize,
      prepared.shading?.table.byteLength
    );
    p.uploads = uploads;
    const shaders = prepared.shading && this.shadersOf(p);
    for (const segment of uploads.vertexSegments) buffer('vertex', 40, segment.size);
    for (const segment of uploads.uniformSegments) buffer('uniform', 72, segment.size);
    // Working targets hold light, encoded by the format on store, or the codes of a space that mixes them.
    const target =
      SHARED_OPTIONS.get(this)!.blendSpace === 'srgb'
        ? ({ format: 'rgba8unorm', recipe: 'egret.encoded-srgb-pma8-target/1' } as const)
        : ({ format: 'rgba8unorm-srgb', recipe: 'egret.srgb-pma8-target/1' } as const);
    const rawTargets: RawTargetSlot[] = [];
    const addTarget = (width: number, height: number): number => {
      const id = requests.length;
      requests.push({
        kind: 'color',
        id,
        width,
        height,
        ...target,
        usage: 20,
        byteLength: 4 * width * height,
        sampleCount: 1,
        mipLevelCount: 1,
        depthOrArrayLayers: 1
      });
      rawTargets.push({ requestId: id, texture: undefined, destroy: undefined, cleanupAttempted: false });
      return id;
    };
    // A bake draws into the layer's own target. Each effect depth shares one source and one scratch across siblings.
    const colorId = p.layerWrite ? -1 : addTarget(width, height);
    for (const { width, height } of prepared.effects.levels) {
      addTarget(width, height);
      addTarget(width, height);
    }
    let screenBytes = 0;
    for (const depth of p.screens?.depths ?? []) {
      const { width, height } = p.screens!.sizeOf(depth);
      addTarget(width, height);
      screenBytes += 4 * width * height;
    }
    const bufferPlan = this.bufferPool.plan(requests),
      bufferLeases: (RetentionLease | undefined)[] = new Array(requests.length).fill(undefined);
    for (const lease of bufferPlan.leases) bufferLeases[lease.requestId] = lease;
    this.assertPagePlanCurrent(imagePlan);
    checkSharedCapacity2D(storage, this.sharedOwnerSnapshot());
    const stageDeadline = stageInput ? this.now() + 10000 : 0;
    this.active();
    const owner = this.owner;
    // This shared-only path requires the exact prepared generation before charging a record.
    if (
      !owner ||
      owner.invalidated ||
      owner.number !== this.generation ||
      owner.device !== this.device ||
      owner.epoch !== this.imageEpoch ||
      owner.pool !== this.bufferPool
    )
      throw error('WEBGPU_DEVICE_LOST', this.generationFailure?.cause);
    const serial = stageInput ? 0 : ++this.lastSerial,
      done = deferred<void>();
    const record: Submission = {
      owner,
      batchPlan: batch,
      shared: {
        frame,
        draws: batch.draws,
        colorBytes: storage.colorBytes + storage.effectBytes + screenBytes,
        canonicalBytes: p.canonicalBytes,
        rawTargets
      },
      serial,
      upload: storage.upload,
      readback: storage.staging + storage.output,
      textureBytes: prepared.pageBytes,
      geometryBytes: prepared.geometryBytes,
      resources: [],
      textures: [],
      views: [],
      bindings: [],
      projectionPlan: storage.projectionPlan,
      projections: p.projections,
      imageUse: undefined,
      bufferPlan,
      bufferClaimed: false,
      bufferLeases,
      bufferReturns: undefined,
      retiring: false,
      bindingCandidates: [],
      outcome: done.promise,
      completion: done.promise,
      failure: undefined,
      unsafe: false,
      retired: false
    };
    this.ledger.add(record);
    batch.transferred = true;
    if (p.layerWrite) {
      record.layerWrite = p.layerWrite;
      p.layerWrite.submitted = true;
    }
    if (p.layerReads) {
      record.layerReads = p.layerReads;
      for (const read of p.layerReads) read.revision.pins++;
    }
    this.pendingUploadBytes += record.upload;
    this.pendingReadbackBytes += record.readback;
    this.pendingTextureBytes += record.textureBytes;
    this.pendingGeometryBytes += record.geometryBytes;
    // Active targets and retained canonical CPU arrays have separate ledgers.
    // Neither is an upload byte or a second idle retention allowance.
    this.pendingColorBytes += record.shared!.colorBytes;
    this.pendingCanonicalBytes += p.canonicalBytes;
    this.sampleResourcePending();
    if (shaders) this.shaders!.drew(shaders, done.promise);
    if (stageInput) return this.admitStageRecord(record, p, done, stageInput.signal, stageDeadline);
    const ticket = p.ticket;
    if (ticket) ticket.bound = true;
    const outcomes: Promise<unknown>[] = [];
    let touchedQueue = false,
      synchronous: EgretError | undefined,
      staging: OwnedWebGPUBuffer | undefined,
      submitted = false;
    const gate = (): void => this.active();
    try {
      for (const handle of bufferPlan.victims) this.bufferCleanup.add(handle);
      this.beginImageResidency(record, imagePlan);
      this.bufferPool.claim(bufferPlan);
      record.bufferClaimed = true;
      for (const entry of imagePlan.victims) {
        gate();
        this.destroyPage(entry);
        gate();
      }
      for (const handle of bufferPlan.victims) {
        gate();
        this.destroyPooledBuffer(handle);
        gate();
      }
      this.scoped(
        serial,
        'frame',
        outcomes as Promise<void>[],
        gate,
        () => {
          // A bake leaves the canvas as it is.
          if (!record.layerWrite) {
            const oldWidth = this.surface.width;
            gate();
            const oldHeight = this.surface.height;
            gate();
            if (oldWidth !== width) {
              this.surface.width = width;
              gate();
            }
            if (oldHeight !== height) {
              this.surface.height = height;
              gate();
            }
            const actualWidth = this.surface.width;
            gate();
            const actualHeight = this.surface.height;
            gate();
            if (actualWidth !== width || actualHeight !== height) throw new Error('Canvas rejected dimensions');
            if (oldWidth !== width || oldHeight !== height) this.configureSurface(gate);
          }
          const recipe = this.prepareSharedGPU(record, p, colorId, gate, outcomes);
          staging = ticket ? this.ownedBuffer(storage.staging, 9, record, gate) : undefined;
          touchedQueue = true;
          submitted = this.drawSharedGPU(record, p, recipe, staging, ticket, gate);
        },
        record
      );
    } catch (cause) {
      synchronous =
        cause instanceof ClassifiedWebGPUFailure
          ? cause.publicError
          : this.fail('WEBGPU_RENDER_FAILED', cause, 'frame', serial);
      record.failure = synchronous;
    } finally {
      // Direct uploads have copied the rows and draw encoding is synchronous.
      // The submission still owns its native resources until completion.
      this.batchScratch.release(batch);
    }
    return this.finishSubmission(
      record,
      ticket,
      done,
      outcomes,
      touchedQueue,
      synchronous,
      submitted,
      staging,
      frame.frameId,
      width,
      height,
      storage.rowPitch,
      storage.output
    );
  }
  /**
   * The pipeline of a draw: without a region, of one page, or of several pages. A batch's block holds its material's
   * address modes, so a batch repeats a region or holds it at its edge; one that repeats takes the pipeline of its kind
   * and blend that does, made the first time such a batch is drawn and kept for the generation.
   */
  private sharedRole(
    draw: PackedSharedDraw2D,
    gate: () => void
  ): {
    pipeline: GPURenderPipeline;
    layout: GPUBindGroupLayout;
    regions: GPUBindGroupLayout | undefined;
  } {
    const material = draw.prepared.material,
      kind =
        draw.prepared.command.kind === 'rect' && draw.prepared.command.target2D
          ? 'target'
          : draw.pages.length === 0
            ? 'solid'
            : draw.pages.length > 1
              ? 'paged'
              : 'sampled',
      repeat =
        kind !== 'target' &&
        kind !== 'solid' &&
        material.samplingDomain === 'region' &&
        (material.addressU !== 'clamp-to-edge' || material.addressV !== 'clamp-to-edge'),
      key = kind + (repeat ? ' repeat:' : ':') + material.blend;
    const role = this.sharedPipelines.get(key);
    if (role !== undefined || (!repeat && kind !== 'target')) return role!;
    const shader = this.shaderModule!,
      make = this.lazyPipeline!;
    const pipeline = createSharedWebGPUPipeline(
      descriptor => {
        gate();
        const module = shader(descriptor);
        gate();
        return module;
      },
      descriptor => {
        gate();
        const made = make(descriptor);
        gate();
        return made;
      },
      kind,
      material.blend,
      SHARED_OPTIONS.get(this)!.blendSpace === 'srgb',
      true
    );
    const layout = this.method(pipeline, 'getBindGroupLayout', gate)(0);
    gate();
    const regions = kind === 'target' ? undefined : this.method(pipeline, 'getBindGroupLayout', gate)(1);
    gate();
    const made = { pipeline, layout, regions };
    this.sharedPipelines.set(key, made);
    return made;
  }
  /** The pipeline and the layouts of a draw: those of its custom shader, or one of the Host's own. */
  private drawRole(
    draw: PackedSharedDraw2D,
    frame: SharedRenderFrame2D,
    gate: () => void
  ): Pick<WebGPUShaderRole2D, 'pipeline' | 'layout' | 'regions'> {
    const { shader, prepared } = draw;
    return shader === undefined
      ? this.sharedRole(draw, gate)
      : this.shaders!.role(
          frame.shaders![frame.shaderUses![shader.use]!.shaderIndex]!,
          prepared.pageIndex === undefined ? 'solid' : 'sampled',
          prepared.material.blend
        );
  }
  /** The custom shaders that run in a frame. Finds which targets they read, so that the frame gets copies of them. */
  private shadersOf(p: SharedPlan): readonly SharedShader2D[] {
    const { frame, width, height, effects } = p.storage.prepared,
      shaderOf = (use: number): SharedShader2D => frame.shaders![frame.shaderUses![use]!.shaderIndex]!,
      run = new Set<SharedShader2D>(),
      screens = new SharedScreenReads2D();
    const read = (depth: number): void =>
      screens.need(depth, depth === 0 ? { width, height } : effects.levels[depth - 1]!);
    for (const draw of p.batch.draws) {
      if (draw.shader === undefined) continue;
      const shader = shaderOf(draw.shader.use),
        { ordinal } = draw.prepared.command;
      run.add(shader);
      if (shader.usesScreen)
        read(
          effects.groups.reduce((d, one) => (one.enter < ordinal && ordinal < one.exit ? Math.max(d, one.depth) : d), 0)
        );
    }
    for (const { filters, depth } of effects.groups)
      for (const { shader } of filters ?? []) {
        run.add(shader);
        if (shader.usesScreen) read(depth - 1);
      }
    if (screens.depths.length > 0) p.screens = screens;
    return [...run];
  }
  /** What the custom shaders of a frame bind: their window of the table, their pictures and what is drawn so far. */
  private shaderRecipe(
    record: Submission,
    p: SharedPlan,
    recipe: SharedRecipe,
    pages: ReadonlyMap<number, WebGPUPage>,
    uniforms: readonly SubmissionBufferLease[],
    gate: () => void
  ): SharedShaderRecipe {
    const { frame, shading, effects } = p.storage.prepared,
      programs = this.shaders!,
      uploads = p.uploads!,
      table = uploads.shaderPlace!,
      smooth = this.sharedSamplers.get('linear:clamp-to-edge:clamp-to-edge')!,
      screens = new Map<number, Target>();
    const { effectTargets } = recipe;
    p.screens?.depths.forEach((depth, i) => screens.set(depth, effectTargets[2 * effects.levels.length + i]!));
    const bind = (
      { use, span }: { readonly use: number; readonly span: number },
      role: WebGPUShaderRole2D,
      depth: number,
      more: GPUBindGroupEntry[] = []
    ): GPUBindGroup => {
      const { shaderIndex, pages: extra } = frame.shaderUses![use]!,
        shader = frame.shaders![shaderIndex]!;
      const entries: GPUBindGroupEntry[] = [
        {
          binding: 0,
          resource: {
            buffer: uniforms[table.segment]!.handle.resource.buffer,
            offset: table.offset + shading!.offsets[span]!,
            size: SHARED_SHADER_WINDOW_BYTES_2D
          }
        },
        ...more
      ];
      shader.textures.forEach(({ filter, wrap }, i) => {
        const mode = wrap === 'repeat' ? wrap : 'clamp-to-edge';
        entries.push(
          { binding: 1 + i, resource: pages.get(extra[i]!)!.view! },
          { binding: 5 + i, resource: this.sharedSamplers.get(`${filter}:${mode}:${mode}`)! }
        );
      });
      if (shader.usesScreen)
        entries.push({ binding: 9, resource: screens.get(depth)!.view }, { binding: 10, resource: smooth });
      const binding = record.owner!.native.bindGroup({ layout: role.own, entries });
      record.bindings.push(binding);
      gate();
      return binding;
    };
    const draws: SharedShaderRecipe['draws'] = new Map(),
      filters: SharedShaderRecipe['filters'] = new Map();
    for (const draw of p.batch.draws) {
      if (draw.shader === undefined) continue;
      const role = this.drawRole(draw, frame, gate) as WebGPUShaderRole2D,
        { ordinal } = draw.prepared.command,
        depth = effects.groups.reduce((d, g) => (g.enter < ordinal && ordinal < g.exit ? Math.max(d, g.depth) : d), 0);
      const reads = frame.shaders![frame.shaderUses![draw.shader.use]!.shaderIndex]!.usesScreen;
      draws.set(draw, { role, binding: bind(draw.shader, role, depth), reads });
    }
    effects.groups.forEach((group, g) => {
      if (group.filters === undefined) return;
      const slots = sharedEffectSlots2D(group),
        block = uploads.effectPlaces[g]!;
      filters.set(
        group,
        group.filters.map((filter, i) => {
          const role = programs.role(filter.shader, 'filter');
          const binding = bind(filter, role, group.depth - 1, [
            { binding: 11, resource: effectTargets[i & 1 ? slots.scratch : slots.source]!.view },
            { binding: 12, resource: smooth },
            {
              binding: 13,
              resource: {
                buffer: uniforms[block.segment]!.handle.resource.buffer,
                offset: block.offset,
                size: EFFECT_UNIFORM_BYTES
              }
            }
          ]);
          return { role, binding, reads: filter.shader.usesScreen };
        })
      );
    });
    return { programs, draws, filters, screens };
  }
  private prepareSharedGPU(
    record: Submission,
    p: SharedPlan,
    colorId: number,
    gate: () => void,
    outcomes: Promise<unknown>[]
  ): SharedRecipe {
    const { batch } = p,
      plan = record.imageUse!.plan;
    const realized = new Map<number, WebGPUPage>();
    const realize = (index: number): void => {
      if (!realized.has(index)) realized.set(index, this.realizePage(record, gate, index));
    };
    const { shading, frame } = p.storage.prepared;
    if (shading) for (const use of frame.shaderUses!) use.pages.forEach(realize);
    for (const draw of batch.draws) for (const index of draw.pages) realize(index);
    for (const { maskPageIndex } of p.storage.prepared.effects.groups)
      if (maskPageIndex !== undefined) realize(maskPageIndex);
    // And what the frame uploads for its shaders, which no draw names.
    for (const index of plan.made.keys()) realize(index);
    this.tryPage(record, gate, outcomes);
    if (record.layerWrite)
      record.layerWrite.short =
        plan.missing.size > 0 ||
        (record.layerWrite.target === true &&
          [...plan.hits.values(), ...plan.made.values()].some(entry => entry.grade === 'half'));
    // The buffers of the frame's uploads, in the order the submission asked for them: its vertex buffers, then its
    // uniform buffers. Each is written once, with every row or block it holds.
    const uploads = p.uploads!,
      { width, height } = p.storage.prepared,
      groups = p.storage.prepared.effects.groups;
    let requestId = 0;
    const vertexBuffers: GPUBuffer[] = [];
    for (let segment = 0; segment < uploads.vertexSegments.length; segment++)
      vertexBuffers.push(this.submissionBuffer(record, requestId++, gate).handle.resource.buffer);
    const uniformLeases: SubmissionBufferLease[] = [];
    for (let segment = 0; segment < uploads.uniformSegments.length; segment++)
      uniformLeases.push(this.submissionBuffer(record, requestId++, gate));
    // Each placement has a block of its own: where it lies, the target's size and its effect.
    const layerBlocks = (p.layerReads ?? []).map(read => {
      const block = new Float32Array(SHARED_LAYER_UNIFORM_BYTES / 4),
        effect = read.effect;
      block.set([read.x, read.y, read.width, read.height, width, height]);
      if (effect) {
        block.set([effect.left, effect.top, effect.right, effect.bottom], 6);
        block.set(effect.scale, 12);
        block.set(effect.emission, 16);
      }
      return block;
    });
    for (let segment = 0; segment < vertexBuffers.length; segment++) {
      this.sharedWrite(record, vertexBuffers[segment]!, packSharedVertexSegment2D(uploads, segment, batch.draws), 52);
      gate();
    }
    for (let segment = 0; segment < uniformLeases.length; segment++) {
      this.sharedWrite(
        record,
        uniformLeases[segment]!.handle.resource.buffer,
        packSharedUniformSegment2D(uploads, segment, {
          blocks: batch.draws.map(draw => draw.uniform),
          regions: p.regions,
          effects: groups.map(group => group.uniform),
          layers: layerBlocks,
          shaders: shading?.table
        }),
        16
      );
      gate();
    }
    const vertices = new Map<PackedSharedDraw2D, { readonly buffer: GPUBuffer; readonly first: number }>(),
      bindings = new Map<PackedSharedDraw2D, GPUBindGroup>();
    for (let i = 0; i < batch.draws.length; i++) {
      const draw = batch.draws[i]!,
        rows = uploads.vertexPlaces[i]!,
        block = uploads.blockPlaces[i]!,
        lease = uniformLeases[block.segment]!,
        uniform = lease.handle.resource;
      vertices.set(draw, { buffer: vertexBuffers[rows.segment]!, first: rows.offset / 52 });
      const source = draw.prepared,
        index = source.pageIndex,
        sampled = index !== undefined,
        role = this.drawRole(draw, frame, gate);
      const image = sampled ? (plan.hits.get(index) ?? plan.made.get(index)) : undefined;
      const view = sampled ? realized.get(index)!.view : undefined,
        sampler = sampled
          ? this.sharedSamplers.get(
              (source.material.filter === 'linear-srgb' ? 'nearest' : source.material.filter) +
                ':' +
                source.material.addressU +
                ':' +
                source.material.addressV
            )
          : undefined;
      const key: DrawBindingKey = {
        session: this.imageEpoch,
        layout: role.layout,
        texture: sampled ? realized.get(index) : undefined,
        view,
        sampler,
        uniform: lease.handle,
        offset: block.offset,
        size: 128
      };
      const entries: GPUBindGroupEntry[] = [
        { binding: 0, resource: { buffer: uniform.buffer, offset: block.offset, size: 128 } }
      ];
      const token = source.command.kind === 'rect' ? source.command.target2D : undefined;
      if (token) {
        const target = this.layers.sample(record, token);
        entries.push(
          { binding: 1, resource: target.view! },
          {
            binding: 2,
            resource: this.sharedSamplers.get('nearest:clamp-to-edge:clamp-to-edge')!
          }
        );
      }
      if (sampled) entries.push({ binding: 1, resource: view! }, { binding: 2, resource: sampler! });
      // A batch of several pages has a view for each of the eight units of its pipeline. A unit the batch does not name
      // holds the first page again; no vertex selects it. The cache knows a group by one page, so this group is made
      // for the record and kept by it alone. So is the group of a page left out, whose texture goes with the record.
      if (token || draw.pages.length > 1 || (sampled && !image)) {
        for (let unit = 1; draw.pages.length > 1 && unit < SHARED_BATCH_PAGES_2D; unit++)
          entries.push({
            binding: 2 + unit,
            resource: unit < draw.pages.length ? realized.get(draw.pages[unit]!)!.view! : view!
          });
        const binding = (record.owner?.native.bindGroup ?? this.bindGroup!)({ layout: role.layout, entries });
        record.bindings.push(binding);
        gate();
        bindings.set(draw, binding);
      } else bindings.set(draw, this.submissionBinding(record, key, entries, image, gate));
    }
    // The region table lies in a uniform buffer of the record. A sampled draw binds its window of it as a second
    // group, made once for each pipeline and window the record uses and kept by the record alone.
    const regionBindings = new Map<PackedSharedDraw2D, GPUBindGroup>();
    if (p.regions) {
      const at = uploads.regionPlace!,
        table = uniformLeases[at.segment]!.handle.resource;
      const made = new Map<GPUBindGroupLayout, Map<number, GPUBindGroup>>();
      for (const draw of batch.draws) {
        if (draw.regionWindow < 0) continue;
        const layout = this.drawRole(draw, frame, gate).regions!;
        let byWindow = made.get(layout);
        if (!byWindow) {
          byWindow = new Map();
          made.set(layout, byWindow);
        }
        let binding = byWindow.get(draw.regionWindow);
        if (!binding) {
          binding = (record.owner?.native.bindGroup ?? this.bindGroup!)({
            layout,
            entries: [
              {
                binding: 0,
                resource: {
                  buffer: table.buffer,
                  offset: at.offset + draw.regionWindow * SHARED_REGION_WINDOW_STRIDE_2D,
                  size: SHARED_REGION_WINDOW_BYTES_2D
                }
              }
            ]
          });
          record.bindings.push(binding);
          gate();
          byWindow.set(draw.regionWindow, binding);
        }
        regionBindings.set(draw, binding);
      }
    }
    // Raw slots follow request order even for pooled textures, in both direct and staged submissions.
    const effectTargets: Target[] = [];
    for (const slot of record.shared!.rawTargets)
      if (slot.requestId !== colorId) effectTargets.push(this.submissionTarget(record, slot.requestId, gate));
    const effects = new Map<PreparedEffect2D, Map<SharedEffectPass, GPUBindGroup>>();
    for (let g = 0; g < groups.length; g++) {
      const group = groups[g]!,
        at = uploads.effectPlaces[g]!,
        uniform = uniformLeases[at.segment]!.handle.resource;
      const bindings = new Map<SharedEffectPass, GPUBindGroup>(),
        slots = sharedEffectSlots2D(group),
        // Each custom filter leaves its picture in the other of the two.
        turned = ((group.filters?.length ?? 0) & 1) === 1,
        source = effectTargets[turned ? slots.scratch : slots.source]!,
        scratch = effectTargets[turned ? slots.source : slots.scratch]!;
      for (const mode of EFFECT_PASSES) {
        const role = this.effectPipelines.get(mode)!;
        const entries: GPUBindGroupEntry[] = [
          {
            binding: 0,
            resource: { buffer: uniform.buffer, offset: at.offset, size: EFFECT_UNIFORM_BYTES }
          },
          { binding: 1, resource: (mode === 'vertical' ? scratch : source).view }
        ];
        if (mode === 'composite')
          entries.push(
            {
              binding: 2,
              resource: group.maskPageIndex === undefined ? source.view : realized.get(group.maskPageIndex)!.view!
            },
            { binding: 3, resource: scratch.view }
          );
        const binding = record.owner!.native.bindGroup({ layout: role.layout, entries });
        record.bindings.push(binding);
        gate();
        bindings.set(mode, binding);
      }
      effects.set(group, bindings);
    }
    const layerBindings: GPUBindGroup[] = [];
    const reads = p.layerReads ?? [];
    for (let index = 0; index < reads.length; index++) {
      const read = reads[index]!,
        at = uploads.layerPlaces[index]!,
        uniform = uniformLeases[at.segment]!.handle.resource;
      const role = this.layerPipelines.get(read.effect !== undefined)!;
      const binding = record.owner!.native.bindGroup({
        layout: role.layout,
        entries: [
          { binding: 0, resource: { buffer: uniform.buffer, offset: at.offset, size: SHARED_LAYER_UNIFORM_BYTES } },
          { binding: 1, resource: read.revision.view! },
          { binding: 2, resource: this.sharedSamplers.get('nearest:clamp-to-edge:clamp-to-edge')! }
        ]
      });
      record.bindings.push(binding);
      gate();
      layerBindings.push(binding);
    }
    const color = p.layerWrite
      ? this.layerTarget(record, p.layerWrite, width, height, gate)
      : this.submissionTarget(record, colorId, gate);
    let resolveBinding: GPUBindGroup | undefined;
    if (!p.layerWrite) {
      resolveBinding = record.owner!.native.bindGroup({
        layout: this.resolveLayout!,
        entries: [{ binding: 0, resource: color.view }]
      });
      record.bindings.push(resolveBinding);
      gate();
    }

    const recipe: SharedRecipe = {
      vertices,
      bindings,
      regionBindings,
      color,
      resolveBinding,
      effectTargets,
      effects,
      layerBindings
    };
    if (shading) recipe.shaders = this.shaderRecipe(record, p, recipe, realized, uniformLeases, gate);
    return recipe;
  }
  /**
   * The target of a bake: made for the layer rather than taken from the pool, owned by the frame until its completion
   * proof publishes it, and charged to the layers from the moment it exists.
   */
  private layerTarget(
    record: Submission,
    write: LayerWrite,
    width: number,
    height: number,
    gate: () => void
  ): { resource: OwnedWebGPUTexture; view: GPUTextureView } {
    gate();
    const reused = this.layers.recycle(write);
    if (reused) return { resource: reused.resource, view: reused.view! };
    const texture = record.owner!.native.texture({
      size: { width, height, depthOrArrayLayers: 1 },
      dimension: '2d',
      format: SHARED_OPTIONS.get(this)!.blendSpace === 'srgb' ? 'rgba8unorm' : 'rgba8unorm-srgb',
      mipLevelCount: 1,
      sampleCount: 1,
      usage: write.target ? 1 | 4 | 16 : 4 | 16
    });
    const bytes = width * height * 4;
    // Register the returned object before any getter can reenter close.
    const resource: OwnedWebGPUTexture = {
      texture,
      destroy: () => {
        throw new TypeError('uncaptured layer destroy');
      },
      cleaned: false,
      logicalByteLength: bytes,
      generation: record.owner!
    };
    record.textures.push(resource);
    const revision: LayerRevision = {
      owner: record.owner!,
      resource,
      view: undefined,
      bytes,
      pins: 1,
      retained: false
    };
    write.revision = revision;
    this.layerBytes += bytes;
    let destroy: () => void;
    try {
      destroy = this.method(texture, 'destroy', () => undefined);
    } catch (cause) {
      record.unsafe = true;
      this.proofFailed(cause);
      throw cause;
    }
    Object.assign(resource, { destroy });
    gate();
    const view = this.method(texture, 'createView', gate)();
    revision.view = view;
    record.views.push(view);
    gate();
    return { resource, view };
  }
  private drawSharedGPU(
    record: Submission,
    p: SharedPlan,
    recipe: SharedRecipe,
    staging: OwnedWebGPUBuffer | undefined,
    ticket: Ticket | undefined,
    gate: () => void
  ): true {
    this.frameDrawCalls = 0;
    const { storage, batch } = p,
      { frame, width, height } = storage.prepared,
      serial = record.serial;
    const { vertices, bindings, color, resolveBinding } = recipe;
    // A bake draws into its layer alone and never reaches the canvas.
    let texture: GPUTexture | undefined, canvasView: GPUTextureView | undefined;
    if (!record.layerWrite) {
      texture = record.owner!.native.currentTexture();
      gate();
      canvasView = this.method(texture, 'createView', gate)();
      gate();
    }
    const encoder = record.owner!.native.encoder();
    gate();
    const begin = this.method(encoder, 'beginRenderPass', gate),
      finish = this.method(encoder, 'finish', gate),
      copy = ticket ? this.method(encoder, 'copyTextureToBuffer', gate) : undefined;
    // The clear colour as the target holds it: light, or the codes of a target that mixes them.
    const c = frame.clearColor,
      a = frame.clearAlpha,
      space = SHARED_OPTIONS.get(this)!.blendSpace;
    const attachment: GPURenderPassColorAttachment = {
      view: color.view,
      loadOp: 'clear',
      storeOp: 'store',
      clearValue: {
        r: a * sharedTargetChannel2D(space, c >>> 16),
        g: a * sharedTargetChannel2D(space, c >>> 8),
        b: a * sharedTargetChannel2D(space, c),
        a
      }
    };
    const capture = (
      pass: GPURenderPassEncoder,
      keys: readonly (keyof GPURenderPassEncoder)[]
    ): GPURenderPassEncoder => {
      const captured = {} as GPURenderPassEncoder;
      for (const key of keys) {
        const method = this.method(pass, key, gate) as (...args: unknown[]) => unknown;
        Object.defineProperty(captured, key, {
          value: (...args: unknown[]) => {
            gate();
            const result = method(...args);
            gate();
            return result;
          }
        });
      }
      return captured;
    };
    const openPass = (view: GPUTextureView, clear: boolean, initial = false) => {
      const colors: GPURenderPassColorAttachment = initial
        ? attachment
        : {
            view,
            loadOp: clear ? 'clear' : 'load',
            storeOp: 'store',
            ...(clear ? { clearValue: { r: 0, g: 0, b: 0, a: 0 } } : {})
          };
      const raw = begin({ colorAttachments: [colors] });
      gate();
      return {
        hasFullViewport: false,
        vertexBuffer: undefined as GPUBuffer | undefined,
        pass: capture(raw, ['setPipeline', 'setViewport', 'setScissorRect', 'setVertexBuffer', 'setBindGroup', 'draw']),
        end: this.method(raw, 'end', gate)
      };
    };
    let active = openPass(color.view, false, true);
    // Kept layers lie over the clear, in painter order, under everything the frame draws.
    const reads = record.layerReads ?? [];
    for (let index = 0; index < reads.length; index++) {
      active.pass.setPipeline(this.layerPipelines.get(reads[index]!.effect !== undefined)!.pipeline);
      if (!active.hasFullViewport) {
        active.pass.setViewport(0, 0, width, height, 0, 1);
        active.pass.setScissorRect(0, 0, width, height);
        active.hasFullViewport = true;
      }
      active.pass.setBindGroup(0, recipe.layerBindings[index]!);
      active.pass.draw(6);
      this.frameDrawCalls++;
    }
    const { shaders } = recipe,
      { screens } = p;
    // The target of the draws, while the frame has custom shaders: where it is and how deep in groups.
    let depth = 0,
      drawn: { readonly view: GPUTextureView; readonly rect: PreparedEffect2D['rect'] } = {
        view: color.view,
        rect: { x: 0, y: 0, width, height }
      };
    /** Brings the copy of a target up to date for a shader that reads it. No pass is open. */
    const copyScreen = (of: number, view: GPUTextureView, part: PreparedEffect2D['rect']): void => {
      const { pipeline, layout } = shaders!.programs.copy!,
        size = screens!.sizeOf(of),
        whole = part.width === size.width && part.height === size.height;
      const binding = record.owner!.native.bindGroup({ layout, entries: [{ binding: 0, resource: view }] });
      record.bindings.push(binding);
      gate();
      const run = openPass(shaders!.screens.get(of)!.view, whole);
      run.pass.setPipeline(pipeline);
      run.pass.setViewport(0, 0, size.width, size.height, 0, 1);
      run.pass.setScissorRect(part.x, part.y, part.width, part.height);
      run.pass.setBindGroup(0, binding);
      run.pass.draw(3);
      this.frameDrawCalls++;
      run.end();
      gate();
    };
    const drawOne = (draw: PackedSharedDraw2D): void => {
      const custom = shaders?.draws.get(draw);
      if (custom?.reads) {
        const part = screens!.read(depth);
        if (part) {
          active.end();
          gate();
          copyScreen(depth, drawn.view, part);
          active = openPass(drawn.view, false);
          active.pass.setViewport(0, 0, drawn.rect.width, drawn.rect.height, 0, 1);
          active.pass.setScissorRect(0, 0, drawn.rect.width, drawn.rect.height);
          active.hasFullViewport = true;
        }
      }
      screens?.drew(depth, custom?.reads === true, () => sharedDrawPlace2D(draw.data, drawn.rect));
      const role = custom?.role ?? this.sharedRole(draw, gate);
      active.pass.setPipeline(role.pipeline);
      // These two states belong to the pass, including across pipeline changes.
      // The initial pass sets its viewport lazily. A reopened attachment already has its own full viewport.
      if (!active.hasFullViewport) {
        active.pass.setViewport(0, 0, width, height, 0, 1);
        active.pass.setScissorRect(0, 0, width, height);
        active.hasFullViewport = true;
      }
      // A pass binds a vertex buffer of the frame once; each draw starts at its first row there.
      const rows = vertices.get(draw)!;
      if (active.vertexBuffer !== rows.buffer) {
        active.pass.setVertexBuffer(0, rows.buffer);
        active.vertexBuffer = rows.buffer;
      }
      active.pass.setBindGroup(0, bindings.get(draw)!);
      if (draw.regionWindow >= 0) active.pass.setBindGroup(1, recipe.regionBindings.get(draw)!);
      if (custom) active.pass.setBindGroup(custom.role.group, custom.binding);
      active.pass.draw(draw.vertexCount, 1, rows.first, 0);
      this.frameDrawCalls++;
    };
    if (storage.prepared.effects.groups.length === 0) {
      for (const draw of batch.draws) drawOne(draw);
    } else {
      const byOrdinal = new Map(batch.draws.map(draw => [draw.prepared.command.ordinal, draw]));
      const setViewport = (
        pass: GPURenderPassEncoder,
        rect: PreparedEffect2D['rect'],
        parent?: PreparedEffect2D['parent']
      ): void => {
        // WebGPU measures a composite from the parent's top left. All other passes fill their own attachment.
        // The picture of a custom filter may reach over the parent, and is cut there. One beside it covers nothing, and
        // an empty rectangle has to begin inside too: the device refuses the whole frame otherwise.
        const x = parent ? Math.min(parent.width, Math.max(0, rect.x - parent.x)) : 0,
          y = parent ? Math.min(parent.height, Math.max(0, rect.y - parent.y)) : 0,
          right = parent ? Math.min(parent.width, rect.x - parent.x + rect.width) : rect.width,
          bottom = parent ? Math.min(parent.height, rect.y - parent.y + rect.height) : rect.height;
        pass.setViewport(x, y, Math.max(0, right - x), Math.max(0, bottom - y), 0, 1);
        pass.setScissorRect(x, y, Math.max(0, right - x), Math.max(0, bottom - y));
      };
      const openDrawPass = (view: GPUTextureView, clear: boolean, rect: PreparedEffect2D['rect']): void => {
        active = openPass(view, clear);
        setViewport(active.pass, rect);
        active.hasFullViewport = true;
        drawn = { view, rect };
      };
      const effectPass = (group: PreparedEffect2D, mode: SharedEffectPass, view: GPUTextureView): void => {
        const composite = mode === 'composite';
        const run = openPass(view, !composite);
        run.pass.setPipeline(this.effectPipelines.get(mode)!.pipeline);
        setViewport(run.pass, group.rect, composite ? group.parent : undefined);
        run.pass.setBindGroup(0, recipe.effects.get(group)!.get(mode)!);
        run.pass.draw(3);
        this.frameDrawCalls++;
        run.end();
        gate();
      };
      walkSharedEffects2D(frame.commands, storage.prepared.effects.groups, recipe.effectTargets, color, {
        enter: (target, group) => {
          active.end();
          gate();
          screens?.cleared((depth = group.depth));
          openDrawPass(target.view, true, group.rect);
        },
        leave: () => {
          active.end();
          gate();
        },
        pass: (group, mode, target) => effectPass(group, mode, target.view),
        filter: (group, index, target) => {
          const { role, binding, reads } = shaders!.filters.get(group)![index]!,
            part = reads ? screens!.read(group.depth - 1) : undefined;
          if (part)
            copyScreen(
              group.depth - 1,
              group.depth === 1 ? color.view : recipe.effectTargets[sharedEffectSlots2D(group).parent]!.view,
              part
            );
          const run = openPass(target.view, true);
          run.pass.setPipeline(role.pipeline);
          setViewport(run.pass, group.rect);
          run.pass.setBindGroup(0, binding);
          run.pass.draw(3);
          this.frameDrawCalls++;
          run.end();
          gate();
        },
        resume: (target, group) => {
          depth = group.depth - 1;
          screens?.drew(depth, false, () => ({
            ...group.rect,
            x: group.rect.x - group.parent.x,
            y: group.rect.y - group.parent.y
          }));
          openDrawPass(target.view, false, group.parent);
        },
        draw: ordinal => {
          const draw = byOrdinal.get(ordinal);
          if (draw) drawOne(draw);
        }
      });
    }
    active.end();
    gate();
    if (screens && shaders) {
      shaders.programs.screenCopies += screens.copies;
      if (shaders.programs.screenCopiesSkipped === 0 && screens.skipped > 0)
        this.diagnose(
          Object.freeze({ code: 'FRAME_SHADER_BUDGET', cause: screenCopiesError(), phase: 'frame', serial: null })
        );
      shaders.programs.screenCopiesSkipped += screens.skipped;
    }
    if (canvasView) {
      const resolveRaw = begin({
        colorAttachments: [
          { view: canvasView, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }
        ]
      });
      gate();
      const resolve = capture(resolveRaw, ['setPipeline', 'setViewport', 'setScissorRect', 'setBindGroup', 'draw']),
        endResolve = this.method(resolveRaw, 'end', gate);
      resolve.setPipeline(this.resolvePipeline!);
      resolve.setViewport(0, 0, width, height, 0, 1);
      resolve.setScissorRect(0, 0, width, height);
      resolve.setBindGroup(0, resolveBinding!);
      resolve.draw(3);
      this.frameDrawCalls++;
      endResolve();
      gate();
    }
    if (staging) {
      try {
        copy!(
          { texture: texture! },
          { buffer: staging.buffer, bytesPerRow: storage.rowPitch, rowsPerImage: height },
          { width, height, depthOrArrayLayers: 1 }
        );
      } catch (cause) {
        throw new ClassifiedWebGPUFailure(
          'WEBGPU_READBACK_FAILED',
          cause,
          this.fail('WEBGPU_READBACK_FAILED', cause, 'readback', serial)
        );
      }
      gate();
    }
    const commands = finish();
    gate();
    record.owner!.native.submit([commands]);
    gate();

    return true;
  }
  private finishSubmission(
    record: Submission,
    ticket: Ticket | undefined,
    done: ReturnType<typeof deferred<void>>,
    outcomes: Promise<unknown>[],
    touchedQueue: boolean,
    synchronous: EgretError | undefined,
    submitted: boolean,
    staging: OwnedWebGPUBuffer | undefined,
    frameId: number,
    width: number,
    height: number,
    rowPitch: number,
    output: number
  ): undefined {
    const serial = record.serial;
    let result: WebGPUReadback | SharedWebGPUReadback | undefined;
    const use = record.imageUse;
    if (use) outcomes.push(...use.validations);
    // Queue order makes the completed writes visible to the next direct draw. Its own completion must
    // also observe producer validation errors, even when the consumer's fence is reported first.
    const pageValidation =
      !record.stage && submitted && !synchronous && use?.plan.made.size
        ? observed(Promise.all(outcomes).then(() => undefined))
        : undefined;
    const nativeOutcomes = [...outcomes],
      nativeFailure = synchronous;
    if (submitted && staging && !synchronous) {
      try {
        outcomes.push(
          this.readPixels(staging, record, frameId, width, height, rowPitch, output).then(value => {
            result = value;
          })
        );
      } catch (cause) {
        synchronous = this.recordAsyncFailure(record, 'WEBGPU_READBACK_FAILED', cause, 'readback');
        record.failure = synchronous;
      }
    }
    if (touchedQueue || record.imageUse?.touchedQueue) {
      let proof: Promise<void>;
      try {
        proof = observed((record.owner?.fence ?? this.fence!)()).catch(cause => {
          throw this.recordAsyncFailure(record, 'WEBGPU_QUEUE_FAILED', cause, 'frame');
        });
      } catch (cause) {
        proof = observed(Promise.reject(this.recordAsyncFailure(record, 'WEBGPU_QUEUE_FAILED', cause, 'frame')));
      }
      outcomes.push(proof);
      nativeOutcomes.push(proof);
    }
    if (record.stage) {
      const stage = record.stage;
      observed(
        Promise.allSettled(nativeOutcomes).then(results => {
          const rejected = results.find(value => value.status === 'rejected');
          if (nativeFailure) stage.native.reject(nativeFailure);
          else if (record.owner?.invalidated) stage.native.reject(record.failure ?? error('WEBGPU_DEVICE_LOST'));
          else if (rejected?.status === 'rejected')
            stage.native.reject(
              rejected.reason instanceof ClassifiedWebGPUFailure ? rejected.reason.publicError : rejected.reason
            );
          else stage.native.resolve();
        })
      );
    }
    const settled = Promise.allSettled(outcomes).then(results => {
      const rejected = results.find(value => value.status === 'rejected');
      if (rejected?.status === 'rejected')
        record.failure ??=
          rejected.reason instanceof ClassifiedWebGPUFailure
            ? rejected.reason.publicError
            : (rejected.reason as EgretError);
      if (this.unsafe) record.unsafe = true;
      if (!record.unsafe) this.retire(record);
      this.abandonLayerRecord(record);
      if (ticket) {
        if (record.failure) ticket.reject(record.failure);
        else if (!SHARED_OPTIONS.get(this)?.recovery && this.firstFailure)
          ticket.reject(error(this.firstFailure.code, this.firstFailure.cause));
        else if (result) ticket.resolve(result);
        else ticket.reject(error('WEBGPU_READBACK_FAILED'));
        if (this.ticket === ticket) this.ticket = undefined;
      }
      done.resolve();
    });
    observed(settled).catch(cause => {
      record.unsafe = true;
      record.failure = this.fail('WEBGPU_RENDER_FAILED', cause, 'cleanup', serial, true);
      ticket?.reject(record.failure);
      this.abandonLayerRecord(record);
      done.resolve();
    });
    record.completion = observed(
      done.promise.then(() => {
        if (record.failure) throw record.failure;
        if (
          !SHARED_OPTIONS.get(this)?.recovery &&
          this.firstFailure &&
          (this.firstFailure.serial === null || this.firstFailure.serial <= serial)
        )
          throw error(this.firstFailure.code, this.firstFailure.cause);
      })
    );
    if (pageValidation && use && this.isReuseEligible(record)) {
      for (const { resource } of use.plan.made.values()) if (resource) resource.validation = pageValidation;
      this.residency.submitted(use.plan);
    }
    if (synchronous) throw synchronous;
    return undefined;
  }
  private async rejectReadbackMapping(record: Submission, cause: unknown): Promise<never> {
    const owner = record.owner,
      recovery = SHARED_OPTIONS.get(this)?.recovery;
    if (
      recovery &&
      owner &&
      owner === this.owner &&
      !record.stage &&
      !owner.invalidated &&
      !owner.unknown &&
      !record.unsafe &&
      !this.unsafe
    ) {
      let abort = false;
      try {
        const name = Object.getOwnPropertyDescriptor(DOMException.prototype, 'name')?.get;
        abort = name !== undefined && Reflect.apply(name, cause, []) === 'AbortError';
      } catch {
        // Missing platform support or a non-DOMException must take the original failure path.
      }
      if (abort) {
        // A native map abort can arrive before the authenticated loss notification.
        // It is never loss proof on its own. Do not subscribe again to device.lost.
        await new Promise<void>(resolve => {
          let cancel: (() => void) | undefined,
            settled = false;
          const finish = (): void => {
            if (settled) return;
            settled = true;
            delete owner.finishReadbackLossWait;
            try {
              cancel?.();
            } catch {
              // A failed cancellation cannot keep this waiter or obstruct genuine loss.
            }
            resolve();
          };
          owner.finishReadbackLossWait = finish;
          try {
            cancel = this.ownedTimeout(finish, Math.min(recovery.timeoutMs, 1000));
          } catch {
            finish();
          }
        });
      }
    }
    throw this.recordAsyncFailure(record, 'WEBGPU_READBACK_FAILED', cause, 'readback');
  }
  private readPixels(
    staging: OwnedWebGPUBuffer,
    record: Submission,
    frameId: number,
    width: number,
    height: number,
    rowPitch: number,
    output: number
  ): Promise<WebGPUReadback | SharedWebGPUReadback> {
    const owner = record.owner,
      format = owner?.format ?? this.format,
      alpha = owner?.alpha ?? 'premultiplied';
    const mapping = observed(staging.map(1));
    return observed(
      mapping.then(
        () => {
          try {
            if (owner?.invalidated) throw record.failure ?? error('WEBGPU_DEVICE_LOST');
            staging.mapped = true;
            const mapped = new Uint8Array(staging.mappedRange()),
              bytes = new Uint8Array(output);
            if (owner?.invalidated) throw record.failure ?? error('WEBGPU_DEVICE_LOST');
            for (let y = 0; y < height; y++)
              bytes.set(mapped.subarray(y * rowPitch, y * rowPitch + width * 4), y * width * 4);
            if (format === 'bgra8unorm')
              for (let i = 0; i < bytes.length; i += 4) {
                const blue = bytes[i]!;
                bytes[i] = bytes[i + 2]!;
                bytes[i + 2] = blue;
              }
            const value = {
              serial: record.serial,
              frameId,
              width,
              height,
              format: 'rgba8unorm' as const,
              sourceFormat: format,
              colorSpace: 'srgb' as const,
              alphaMode: alpha,
              bytes
            };
            return owner
              ? Object.freeze({ ...value, generation: owner.number })
              : Object.freeze({ ...value, alphaMode: 'premultiplied' as const });
          } catch (cause) {
            throw this.recordAsyncFailure(record, 'WEBGPU_READBACK_FAILED', cause, 'readback');
          }
        },
        cause => this.rejectReadbackMapping(record, cause)
      )
    );
  }
  private retire(record: Submission): void {
    if (record.retired || record.retiring) return;
    record.retiring = true;
    const pool = record.owner?.pool ?? this.bufferPool,
      cache = record.owner?.cache ?? this.bindingCache;
    if (record.unsafe || record.owner?.unknown) this.noteUnknownRecord(record);
    const failed = (cause: unknown): void => {
      const failure = this.fail('WEBGPU_RENDER_FAILED', cause, 'cleanup', record.serial, true);
      record.failure ??= failure;
      record.unsafe = true;
    };
    const cleanLease = (index: number): void => {
      const lease = record.bufferLeases[index];
      if (!lease) return;
      try {
        this.destroyPooledBuffer(lease.handle, pool, cache);
      } catch (cause) {
        failed(cause);
      }
      // The persistent detached owner retains unknown destruction. If its
      // registration failed before cleanup, keep this record's exact slot.
      if (lease.handle.resource.cleaned) record.bufferLeases[index] = undefined;
    };
    try {
      // Admission can detach victims before the first scheduled task. Their existing
      // cleanup ownership must settle even when the stage is revoked before that task.
      if (record.stage?.plan && record.imageUse) {
        for (const entry of record.stage.plan.imagePlan.victims) {
          if (this.imageCleanup.has(entry) && !entry.resource!.resource.cleaned) {
            try {
              this.destroyPage(entry);
            } catch (cause) {
              failed(cause);
            }
          }
        }
      }
      if (record.stage && record.bufferClaimed) {
        for (const handle of record.bufferPlan.victims) {
          if (this.bufferCleanup.has(handle) && !handle.resource.cleaned) {
            try {
              this.destroyPooledBuffer(handle, pool, cache);
            } catch (cause) {
              failed(cause);
            }
          }
        }
      }
      if (!record.bufferClaimed) record.bufferLeases.fill(undefined);
      if (!record.bufferReturns && this.isReuseEligible(record)) {
        const leases = record.bufferLeases.filter((lease): lease is RetentionLease => lease !== undefined);
        // Any later metadata failure leaves this exact reservation and
        // every lease reachable from the unretired ledger record.
        record.bufferReturns = pool.reserveReturns(leases);
      }
      const retained = new Set(record.bufferReturns?.retained);
      // A bake's target leaves the frame here, published to its layer or released by the layers.
      this.finishLayerRecord(record);
      for (const resource of record.resources) for (const cause of cleanupWebGPUBuffer(resource)) failed(cause);
      for (let index = 0; index < record.bufferLeases.length; index++) {
        const lease = record.bufferLeases[index];
        if (lease && !retained.has(lease.handle)) cleanLease(index);
      }
      const pages = record.imageUse?.plan,
        pageOwned = new Set(
          [...(pages?.made.values() ?? []), ...(pages?.trial ? [pages.trial.entry] : [])].map(
            entry => entry.resource?.resource
          )
        );
      for (const resource of record.textures) {
        if (pageOwned.has(resource)) continue;
        for (const cause of cleanupWebGPUTexture(resource)) failed(cause);
      }
      if (record.shared)
        for (const raw of record.shared.rawTargets) {
          if (raw.texture === undefined || raw.cleanupAttempted) continue;
          // Unknown cleanup is terminal. Keep the exact native owner and
          // the submission charge; neither close nor a later retire retries.
          raw.cleanupAttempted = true;
          try {
            if (!raw.destroy) throw new TypeError('Target destruction method was not captured');
            if (!record.owner?.invalidated) raw.destroy();
            raw.texture = undefined;
            raw.destroy = undefined;
          } catch (cause) {
            failed(cause);
          }
        }
      this.finishImageResidency(record, !this.finalizing);
      if (record.bufferReturns) {
        let published = false;
        if (this.isReuseEligible(record)) {
          try {
            pool.publishReturns(record.bufferReturns);
            published = true;
          } catch (cause) {
            failed(cause);
          }
        }
        if (published) {
          // The pool is now the sole native owner. Clear only the
          // transferred slots before any subsequent metadata work.
          for (let index = 0; index < record.bufferLeases.length; index++) {
            const lease = record.bufferLeases[index];
            if (lease && retained.has(lease.handle)) record.bufferLeases[index] = undefined;
          }
          record.bufferReturns = undefined;
        } else {
          pool.cancelReturns(record.bufferReturns);
          record.bufferReturns = undefined;
          for (let index = 0; index < record.bufferLeases.length; index++) cleanLease(index);
          retained.clear();
        }
      }
      if (this.isReuseEligible(record)) {
        try {
          cache.publish(
            record.bindingCandidates.filter(
              candidate =>
                retained.has(candidate.key.uniform as RetentionHandle) &&
                (!candidate.image || (candidate.image.state === 'ready' && !candidate.image.resource!.resource.cleaned))
            )
          );
        } catch (cause) {
          failed(cause);
        }
      }
      // An uncompleted ownership transfer must retain both its ledger
      // charge and record for explicit close; never silently drop it.
      if (record.bufferLeases.some(lease => lease !== undefined)) throw new TypeError('Unfinished buffer cleanup');
      if (record.shared?.rawTargets.some(raw => raw.texture !== undefined))
        throw new TypeError('Unfinished target cleanup');
      // New staged/recovery authority retains unknown charges. Legacy immediate
      // retirement releases logical accounting only after its once cleanup;
      // unsafe outcome and persistent detached owners remain quarantined.
      if (
        (record.stage || SHARED_OPTIONS.get(this)?.recovery) &&
        (record.unsafe ||
          record.resources.some(resource => resource.settlement === 'unknown') ||
          record.textures.some(resource => resource.settlement === 'unknown'))
      )
        throw new TypeError('Unknown native ownership remains charged');
      this.ledger.delete(record);
      this.pendingUploadBytes -= record.upload;
      this.pendingReadbackBytes -= record.readback;
      this.pendingTextureBytes -= record.textureBytes;
      this.pendingGeometryBytes -= record.geometryBytes;
      if (record.shared) {
        this.pendingColorBytes -= record.shared.colorBytes;
        this.pendingCanonicalBytes -= record.shared.canonicalBytes;
        this.resourceCpu.canonicalBytes -= record.shared.canonicalBytes;
        record.shared.draws.length = 0;
        delete record.shared;
      }
      record.resources.length = 0;
      record.textures.length = 0;
      record.views.length = 0;
      record.bindings.length = 0;
      record.projections.length = 0;
      record.projectionPlan = undefined;
      record.bufferLeases.length = 0;
      record.bindingCandidates.length = 0;
      this.batchScratch.release(record.batchPlan);
      record.retired = true;
      if (record.stage) {
        record.stage.writes.length = 0;
        record.stage.recipe = undefined;
        record.stage.outcomes.length = 0;
        record.stage.plan = undefined;
      }
      delete record.owner;
    } catch (cause) {
      failed(cause);
      throw cause;
    } finally {
      record.retiring = false;
    }
  }
  public requestReadback(): Promise<WebGPUReadback | SharedWebGPUReadback> {
    try {
      this.active();
      if (!this.options.enableReadback) throw error('WEBGPU_READBACK_DISABLED');
      if (this.ticket) throw error('WEBGPU_READBACK_PENDING');
      this.ticket = { ...deferred<WebGPUReadback | SharedWebGPUReadback>(), bound: false };
      return this.ticket.promise;
    } catch (cause) {
      return observed(Promise.reject(cause));
    }
  }
  public whenIdle(): Promise<void> {
    if (this.cleanupOutcome === 'unsafe')
      return observed(Promise.reject(error('WEBGPU_CLOSE_UNSAFE', this.unsafeCause)));
    const shared = SHARED_OPTIONS.has(this),
      recovery = SHARED_OPTIONS.get(this)?.recovery;
    if (shared && (recovery || [...this.ledger].some(record => record.stage))) {
      const pending = [...this.ledger].map(record => record.completion);
      const capturedFailure = this.state === 'lost' || this.state === 'failed' ? this.generationFailure : null;
      if (this.startingPending && this.starting) pending.push(this.starting);
      const attempt = this.recoveryAttempt;
      if (attempt) pending.push(attempt.barrier.promise, attempt.actual);
      return observed(
        Promise.allSettled(pending).then(results => {
          const rejected = results.find(result => result.status === 'rejected');
          if (rejected?.status === 'rejected') throw rejected.reason;
          if (capturedFailure) throw error(capturedFailure.code, capturedFailure.cause);
        })
      );
    }
    if (this.firstFailure) return observed(Promise.reject(error(this.firstFailure.code, this.firstFailure.cause)));
    if (this.state === 'closed') return Promise.resolve();
    const serial = this.lastSerial,
      pending = [...this.ledger].map(record => record.completion);
    if (this.starting) pending.push(this.starting);
    return observed(
      Promise.allSettled(pending).then(results => {
        const failed = results.find(result => result.status === 'rejected');
        if (failed?.status === 'rejected') throw failed.reason;
        if (this.firstFailure && (this.firstFailure.serial === null || this.firstFailure.serial <= serial))
          throw error(this.firstFailure.code, this.firstFailure.cause);
      })
    );
  }
  public close(): Promise<void> {
    if (this.closing) return this.closing;
    this.invalidateImageResidency();

    const barrier = deferred<void>();
    this.closing = barrier.promise;
    this.state = 'closing';
    this.memory.close();
    this.shaders?.close();
    this.turns.stop();
    this.cleanupOutcome = 'pending';
    this.retention.clear();
    this.revokeRecovery(error('WEBGPU_CLOSED'));
    this.revokeStages(error('WEBGPU_CLOSED'));
    this.cancelTicket(error('WEBGPU_CLOSED'));
    // Close disposes every kept layer; a revision a frame still samples is released when that frame retires.
    this.layers.dropAll();
    this.layers.slots.clear();
    this.cleanup().then(barrier.resolve, barrier.reject);
    return barrier.promise;
  }
  private async cleanup(): Promise<void> {
    if (this.starting) await Promise.allSettled([this.starting]);
    if (this.recoveryAttempt) await Promise.allSettled([this.recoveryAttempt.actual]);
    if (this.busy) await this.cpu.promise;
    await Promise.allSettled([...this.ledger].map(record => record.outcome));
    if (this.fence && !this.unsafe && !this.owner?.invalidated) {
      try {
        await observed(this.fence());
      } catch (cause) {
        this.proofFailed(cause);
      }
    }
    this.finalizing = true;
    for (const record of [...this.ledger]) {
      try {
        this.retire(record);
      } catch (cause) {
        this.fail('WEBGPU_RENDER_FAILED', cause, 'cleanup', record.serial, true);
      }
    }
    this.sweepLayers();
    this.closeBuffers();
    this.closeImageResidency();
    if (this.configured) {
      this.configured = false;
      try {
        this.unconfigure!();
      } catch (cause) {
        this.proofFailed(cause);
      }
    }
    if (this.removeListener) {
      const remove = this.removeListener;
      this.removeListener = undefined;
      try {
        remove();
      } catch (cause) {
        this.proofFailed(cause);
      }
    }
    // Deliver a loss queued by a cleanup boundary before detaching the leased observer.
    await Promise.resolve();
    // The safe return boundary ends the borrowed lease; deliberate owned destruction is ignored.
    delete this.lossCell.notify;
    delete this.lossCell.unknown;
    if (this.destroyDevice) {
      const destroy = this.destroyDevice;
      this.destroyDevice = undefined;
      try {
        destroy();
      } catch (cause) {
        this.proofFailed(cause);
      }
    }
    if (SHARED_OPTIONS.get(this)?.recovery && !this.unsafe) {
      this.borrowed = undefined;
      this.clearNativeReferences();
    }
    this.cleanupOutcome = this.unsafe ? 'unsafe' : 'safe';
    this.state = 'closed';
    if (this.unsafe) throw error('WEBGPU_CLOSE_UNSAFE', this.unsafeCause);
  }
  public setTimeout(callback: () => void, delayMs: number): () => void {
    return this.ownedTimeout(callback, delayMs);
  }
  private ownedTimeout(callback: () => void, delayMs: number): () => void {
    this.timers ??= { set: globalThis.setTimeout.bind(globalThis), clear: globalThis.clearTimeout.bind(globalThis) };
    const timer = this.timers.set(callback, delayMs);
    let cancelled = false;
    const clear = this.timers.clear;
    return () => {
      if (!cancelled) {
        cancelled = true;
        clear(timer);
      }
    };
  }
}
/** A host that draws shared frames with WebGPU on a canvas. */
export function createSharedWebGPUHost(options: SharedWebGPUHostOptions): SharedWebGPUHost {
  return new WebGPUHostImplementation(options) as unknown as SharedWebGPUHost;
}
