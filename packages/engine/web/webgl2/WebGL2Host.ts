// SPDX-License-Identifier: Apache-2.0
import { AwakeWait, HELD_DEVICE_MS } from '../shared/awakeWait.js';
import { deferred } from '../shared/sharedHostDeferred.js';
import { SharedLayerLedger2D } from '../shared/sharedLayerLedger2D.js';
import type { SharedLayerSlot2D, SharedLayerWrite2D } from '../shared/sharedLayerLedger2D.js';
import {
  sharedEffectGLSL,
  sharedEffectSlots2D,
  walkSharedEffects2D,
  EFFECT_PASSES,
  EFFECT_UNIFORM_BYTES
} from '../shared/sharedEffectShaders.js';
import type { SharedEffectPass } from '../shared/sharedEffectShaders.js';
import { EffectTargetSizes2D } from '../../rendering/sharedEffects2D.js';
import type { PreparedEffect2D } from '../../rendering/sharedEffects2D.js';
import { SHARED_FRAME_PROFILE_2D } from '@egret/contracts';
import type {
  CancellationSignal,
  CompressedImageData2D,
  CompressedImageFormat2D,
  ImageData2D,
  SharedRenderFrame2D,
  SharedShader2D
} from '@egret/contracts';
import type {
  SharedDeviceSessionStatus,
  SharedHostResourceStatus,
  SharedTextureStatus
} from '../shared/sharedDeviceSession.js';
import type {
  SharedFrameUpload,
  SharedFrameUploadOptions,
  SharedFrameUploadReady,
  SharedFrameSubmission
} from '../shared/sharedFrameUpload.js';
import { type TargetHost2D, readOwnedSharedFrame, targetBakes, targetHosts } from '#egret-textured-frame-state';
import { targetReaders } from '../shared/targetReaders.js';
import { admitSharedWebGL2Options } from './sharedWebGL2Options.js';
import type { SharedWebGL2HostOptions, SharedWebGL2Configuration } from './sharedWebGL2Options.js';
import type {
  SharedWebGL2FrameTiming,
  SharedWebGL2TimingPhase,
  SharedWebGL2TimingSample,
  SharedWebGL2StartupTiming
} from './webgl2Types.js';
import type {
  SharedLayerWebGL2Host,
  SharedWebGL2Layer2D,
  SharedWebGL2LayerPlacement2D,
  SharedWebGL2LayerStatus,
  SharedWebGL2Readback,
  SharedWebGL2HostStatus,
  WebGL2HostState,
  WebGL2HostStatus,
  WebGL2HostFailure,
  WebGL2HostErrorCode,
  WebGL2HostDiagnostic
} from './webgl2Types.js';
import {
  prepareSharedDrawsForSubmission2D,
  sharedBackingExtent2D,
  SharedPreparationError
} from '../../rendering/prepareSharedDraws2D.js';
import type { PreparedSharedFrame2D } from '../../rendering/prepareSharedDraws2D.js';
import { SharedPreparationRetention2D } from '../../rendering/sharedPreparationRetention2D.js';
import { SHARED_SHADER_WINDOW_ALIGNMENT_2D, SHARED_SHADER_WINDOW_BYTES_2D } from '../../rendering/sharedShading2D.js';
import type { SharedShaderAdmission2D } from '../../rendering/sharedShading2D.js';
import { GeometryPreparationError } from '../../rendering/prepareRectangles2D.js';
import {
  packSharedDraws2D,
  packSharedRegions2D,
  SHARED_BATCH_PAGES_2D,
  SHARED_REGION_WINDOW_BYTES_2D
} from '../../rendering/packSharedDraws2D.js';
import { PreparedBatchScratch2D } from '../../rendering/preparedBatches2D.js';
import { prepareSharedBatches2D } from '../../rendering/preparedSharedBatches2D.js';
import type { PreparedSharedBatchPlan2D } from '../../rendering/preparedSharedBatches2D.js';
import {
  halveSharedPagePixels,
  sharedFrameProfileRefusal2D,
  sharedHalfPage2D,
  sharedPageChanges,
  sharedPageLevelLayout2D,
  sharedPageChainBytes2D,
  sharedTargetChannel2D
} from '../../rendering/sharedColor2D.js';
import { runOwnedPreparationScope } from '../../rendering/ownedPreparationFailure2D.js';
import {
  planSharedStorageFees2D,
  withSharedReadbackLayout2D,
  checkSharedCapacity2D,
  materializeSharedPages2D,
  sharedPageNeeds2D,
  substituteSharedRegions2D,
  SharedStorageError2D
} from '../shared/sharedSubmissionStorage2D.js';
import type { SharedOwnerSnapshot2D, SharedSubmissionStorage2D } from '../shared/sharedSubmissionStorage2D.js';
import {
  planSharedWebGL2Arenas,
  checkSharedWebGL2ArenaCapacity,
  qualifySharedWebGL2Alignment,
  packSharedWebGL2Vertices,
  SharedWebGL2VertexUpload,
  packSharedWebGL2Uniforms,
  packSharedWebGL2RegionTable
} from './sharedWebGL2Arena.js';
import type { SharedWebGL2ArenaPlan } from './sharedWebGL2Arena.js';
import { MemoryWatch, readDeviceMemory, strongerCall } from '../shared/memoryPressure.js';
import type { MemoryCall } from '../shared/memoryPressure.js';
import { PagePreparation2D, PreparationTurns, arePageImages } from '../shared/pagePreparation2D.js';
import type { PagePreparationPort2D, PreparationHost, SharedImagePreparation } from '../shared/pagePreparation2D.js';
import { SharedPageResidency2D, sharedPageBudget2D } from '../shared/sharedPageResidency2D.js';
import type { SharedPageEntry2D, SharedPagePlan2D } from '../shared/sharedPageResidency2D.js';
import { createRetentionLedger } from '../shared/sharedRetentionLedger.js';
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
  RetentionLedger,
  LedgerLease,
  LedgerHandle,
  LedgerPlan,
  KeyedRetentionRequest
} from '../shared/sharedRetentionLedger.js';
import { GLNativeSession, glFailure, isGLFailure } from './webgl2Native.js';
import type { GLNativeOwner, GLNativeResourceDiagnostics } from './webgl2Native.js';
import {
  sharedWebGL2VertexSource,
  sampledFragmentSource,
  hardwareSampledFragmentSource,
  sharedWebGL2SolidVertexSource,
  sharedWebGL2SolidFragment,
  sharedWebGL2ResolveVertexSource,
  sharedWebGL2ResolveFragment,
  sharedWebGL2BlendFactors
} from './sharedWebGL2Shaders.js';
import {
  MAX_LAYER_HANDLES,
  sharedLayerBakeRefusal2D,
  writeWithAllShaders,
  createWebGL2LayerProgram,
  webGL2LayerProgramSources,
  readWebGL2LayerEffect,
  readWebGL2LayerPlacement
} from './webgl2LayerState.js';
import type { LayerRevision, LayerRead, LayerProgram } from './webgl2LayerState.js';
import type { RecordShading, ShadingTarget, SharedWebGL2Shading } from './webgl2Shading.js';

const schedule = globalThis.setTimeout.bind(globalThis),
  cancel = globalThis.clearTimeout.bind(globalThis);
const invoke = Reflect.apply;
const clock = (): number => performance.now();
/** How long the fence of a frame or an upload is waited for before its Host gives up. */
const FENCE_WAIT_MS = 30000;
const TIMING_CAPACITY = 2048;
const TIMING_PHASES = [
  'texture-prepare',
  'texture-upload',
  'working-framebuffer-validation',
  'default-framebuffer-validation',
  'submit',
  'fence-poll',
  'completion-error-query',
  'retire',
  'sync-delete-error-query'
] as const satisfies readonly SharedWebGL2TimingPhase[];
function createFrameTiming() {
  const totals = Object.fromEntries(TIMING_PHASES.map(phase => [phase, { count: 0, totalMs: 0, maxMs: 0 }])) as Record<
    SharedWebGL2TimingPhase,
    { count: number; totalMs: number; maxMs: number }
  >;
  return { totals, samples: [] as SharedWebGL2TimingSample[], next: 0, dropped: 0 };
}
const ATTRIBUTES = Object.freeze({
  alpha: true,
  premultipliedAlpha: true,
  antialias: false,
  depth: false,
  stencil: false,
  preserveDrawingBuffer: false
});
interface Request {
  readonly id: number;
  readonly byteLength: number;
  readonly role: 'vertex' | 'uniform' | 'color';
  readonly width: number;
  readonly height: number;
}
type Lease = LedgerLease<Request, GLNativeOwner>;
type Handle = LedgerHandle<Request, GLNativeOwner>;
type Ticket = ReturnType<typeof deferred<SharedWebGL2Readback>> & { bound: boolean };
/** What a texture of a page is and how it samples now. The residence of the Host holds how long it is kept. */
interface Page {
  readonly native: GLNativeOwner;
  /** Whether the page is one opaque white pixel, as the page of every shape is: each sample of it is 1. */
  readonly white: boolean;
  /** Levels the texture holds: 1, or the page and each smaller copy of it. */
  readonly levels: number;
  minFilter: number;
  magFilter: number;
  wrapS: number;
  wrapT: number;
}
type PagePlan = SharedPagePlan2D<Page>;
type PageEntry = SharedPageEntry2D<Page>;
const whitePixel = (source: ImageData2D | CompressedImageData2D, pixels: Uint8Array): boolean =>
  !('bytesPerBlockRow' in source) &&
  source.width === 1 &&
  source.height === 1 &&
  pixels.length === 4 &&
  pixels[0] === 255 &&
  pixels[1] === 255 &&
  pixels[2] === 255 &&
  pixels[3] === 255 &&
  // Only an immutable page stays white for the lifetime of its cached texture.
  sharedPageChanges(source, 0) === undefined;
const sizeOf = ({ width, height }: ImageData2D | CompressedImageData2D): { width: number; height: number } => ({
  width,
  height
});
const reservedPages = (plan: PagePlan): number => [...plan.made.values()].reduce((sum, { bytes }) => sum + bytes, 0);
/** No compressed page format: what a Host lists while it is not active, and after it closes. */
const NO_PAGE_FORMATS: readonly CompressedImageFormat2D[] = Object.freeze([]);
/** The blocks of a compressed page, written in rows of blocks: a row of blocks is four rows of pixels. */
interface BlockWrite {
  readonly kind: 'blocks';
  readonly page: Page;
  readonly blocks: Uint8Array<ArrayBuffer>;
  /** The internal format of the page's texture. */
  readonly format: number;
  readonly width: number;
  /** Bytes of one row of blocks. */
  readonly stride: number;
  readonly rows: number;
  /** The next row of blocks to write. */
  row: number;
}
function blockWrite(
  page: Page,
  source: CompressedImageData2D,
  blocks: Uint8Array<ArrayBuffer>,
  format: number
): BlockWrite {
  // A row that no single write holds could never be written; no page is that wide.
  if (source.bytesPerBlockRow > 4194304) throw glFailure('WEBGL2_FRAME_BUDGET');
  return {
    kind: 'blocks',
    page,
    blocks,
    format,
    width: source.width,
    stride: source.bytesPerBlockRow,
    rows: source.height / 4,
    row: 0
  };
}
/**
 * Writes the next whole rows of blocks that fit in `budget` bytes, and at most 4 MiB, as one call; returns the bytes
 * written, none when no row fits. The blocks go to the GPU as they are: no conversion, no smaller copies.
 */
function writeBlockRows(gl: WebGL2RenderingContext, write: BlockWrite, budget: number): number {
  const rows = Math.min(write.rows - write.row, Math.floor(Math.min(budget, 4194304) / write.stride));
  if (rows <= 0) return 0;
  const offset = write.row * write.stride,
    bytes = rows * write.stride;
  gl.bindTexture(gl.TEXTURE_2D, write.page.native.value as WebGLTexture);
  gl.compressedTexSubImage2D(
    gl.TEXTURE_2D,
    0,
    0,
    4 * write.row,
    write.width,
    4 * rows,
    write.format,
    write.blocks.subarray(offset, offset + bytes)
  );
  write.row += rows;
  return bytes;
}
type LayerSlot = SharedLayerSlot2D<LayerRevision>;
type LayerWrite = SharedLayerWrite2D<LayerRevision>;
type LayerInput = { readonly write: LayerWrite } | { readonly placements: readonly SharedWebGL2LayerPlacement2D[] };
const DRAW_UNIFORM_MEMBERS = [
  'viewport',
  'materialLight',
  'materialDark',
  'pageUnits0',
  'pageUnits1',
  'domain',
  'samplerPolicy',
  'pageExecution'
] as const;
interface PreparedRecord {
  layerWrite: LayerWrite | undefined;
  layerReads: LayerRead[] | undefined;
  storage: SharedSubmissionStorage2D;
  arena: SharedWebGL2ArenaPlan;
  batch: PreparedSharedBatchPlan2D;
  canonicalBytes: number;
  projections: (Uint8Array<ArrayBuffer> | undefined)[];
  ticket: Ticket | undefined;
  pagePlan: PagePlan;
  shading: RecordShading | undefined;
}
interface RecordLayout {
  vertex: number;
  uniform: number;
  regions: number;
  shaders: number;
  color: number;
  effectTargets: number[];
  effectUniforms: number[];
  pageTextures: Map<number, Page>;
}
interface UploadSignal {
  readonly source: CancellationSignal;
  readonly add: CancellationSignal['addEventListener'];
  readonly remove: CancellationSignal['removeEventListener'];
  readonly token: object;
  listener: () => void;
  subscribed: boolean;
  aborted: boolean;
  failure: Error | undefined;
  control: UploadControl | undefined;
}
interface UploadControl {
  readonly token: object;
  readonly generation: number;
  readonly frameId: number;
  readonly end: number;
  readonly ready: ReturnType<typeof deferred<SharedFrameUploadReady>>;
  record: Record2D | undefined;
  signal: UploadSignal | undefined;
  timer: ReturnType<typeof schedule> | undefined;
  phase: 'admitted' | 'uploading' | 'ready' | 'submitted' | 'retired';
  transferred: boolean;
  revoked: boolean;
  failure: Error | undefined;
}
type UploadWrite =
  | {
      kind: 'page';
      page: Page;
      pixels: Uint8Array<ArrayBuffer>;
      row: number;
      level: number;
      width: number;
      height: number;
    }
  | BlockWrite
  | {
      kind: 'buffer';
      target: number;
      lease: number;
      offset: number;
      data: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer> | Uint8Array<ArrayBuffer>;
      unit: number;
      cursor: number;
    };
interface UploadWork {
  readonly control: UploadControl;
  readonly requests: KeyedRetentionRequest<Request>[];
  readonly plan: LedgerPlan<Request, GLNativeOwner>;
  readonly layout: RecordLayout;
  readonly writes: UploadWrite[];
  readonly arena: SharedWebGL2ArenaPlan;
  readonly batch: PreparedSharedBatchPlan2D;
  claimed: boolean;
  allocated: boolean;
  writeIndex: number;
}
interface StageInput {
  readonly options: SharedFrameUploadOptions | undefined;
  readonly token: object;
  readonly end: number;
  signal: UploadSignal | undefined;
}
interface Record2D {
  serial: number;
  readonly generation: number;
  readonly storage: SharedSubmissionStorage2D;
  readonly vertexArenaBytes: number;
  readonly uniformArenaBytes: number;
  readonly canonicalBytes: number;
  reservedPageBytes: number;
  projections: (Uint8Array<ArrayBuffer> | undefined)[];
  readonly done: ReturnType<typeof deferred<void>>;
  readonly leases: Lease[];
  readonly pagePlan: PagePlan;
  /** Pages this frame let go of, their textures not deleted yet. */
  pageVictims: readonly PageEntry[];
  readonly native: GLNativeSession;
  readonly pool: RetentionLedger<Request, GLNativeOwner>;
  readonly rawOwners: GLNativeOwner[];
  readback: SharedWebGL2Readback | undefined;
  ticket: Ticket | undefined;
  pbo: GLNativeOwner | undefined;
  sync: GLNativeOwner | undefined;
  failure: unknown;
  retired: boolean;
  /** How long its fence is waited for. */
  wait: AwakeWait;
  /** The native objects the session had made before this frame, until it is submitted, and whether it asks: see asks. */
  created: number | undefined;
  asking: boolean;
  /** For a frame that does not ask itself: a question between frames found nothing, or found this error. */
  settled: boolean;
  late: ReturnType<typeof glFailure> | undefined;
  layerWrite?: LayerWrite;
  layerReads?: LayerRead[];
  shading: RecordShading | undefined;
  upload?: UploadWork;
  completion?: ReturnType<typeof deferred<void>>;
}
interface Limits {
  texture: number;
  renderbuffer: number;
  viewportWidth: number;
  viewportHeight: number;
  alignment: number;
}

class SharedGLHost implements SharedLayerWebGL2Host {
  public readonly surface: HTMLCanvasElement;
  public readonly sharedFrameProfile = SHARED_FRAME_PROFILE_2D;
  /** The space this Host mixes in; an Engine's frames record it. */
  public readonly sharedBlendSpace: 'linear' | 'srgb';
  private readonly options: SharedWebGL2Configuration;
  private readonly callback: ((event: WebGL2HostDiagnostic) => unknown) | undefined;
  private state: WebGL2HostState = 'new';
  private generation = 0;
  private attempt = 0;
  private serial = 0;
  private firstFailure: WebGL2HostFailure | null = null;
  /** The failure of a frame that was already submitted, for the next submission to throw. */
  private lateFailure: Error | undefined;
  private generationFailure: WebGL2HostFailure | null = null;
  /** The generation whose context was there at the last gate of the synchronous code that runs now. */
  private gated: object | undefined;
  private callbackFailureCount = 0;
  private lastCallbackFailure: WebGL2HostFailure | null = null;
  private cleanupOutcome: WebGL2HostStatus['cleanupOutcome'] = 'not-started';
  private ready: ReturnType<typeof deferred<void>> | undefined;
  private starting: Promise<void> | undefined;
  private closing: Promise<void> | undefined;
  private cpu = deferred<void>();
  private busy = false;
  private phase: 'initialize' | 'render' | 'upload' | 'poll' | undefined;
  private uploading: Record2D | undefined;
  private token: object = {};
  private lossToken: object | undefined;
  private native: GLNativeSession | undefined;
  private context: WebGL2RenderingContext | undefined;
  private lostNative: (() => boolean) | undefined;
  // Fixed-size observations only; original records/native owners still authorize every transition.
  private readonly frameTiming: ReturnType<typeof createFrameTiming> | undefined;
  private readonly resourceCpu = createPageCopyDiagnostics();
  private readonly resourceUnknown = createUnknownNativeDiagnostics();
  private readonly resourceReuse = createReuseDiagnostics(this.resourceUnknown);
  private readonly resourceHighPending = createPendingHighWater();
  private readonly resourceHighImages = createImagesHighWater();
  private readonly resourceTotals = createResourceTotals();
  private resourceSaturated = false;
  private readonly resourceNative: GLNativeResourceDiagnostics = {
    pageBytes: 0,
    highPageBytes: 0,
    reservedPageBytes: 0,
    highReservedPageBytes: 0,
    unknown: this.resourceUnknown,
    totals: this.resourceTotals,
    saturated: false
  };
  private pool = createRetentionLedger<Request, GLNativeOwner>(this.token, this.resourceReuse);
  private readonly scratch = new PreparedBatchScratch2D();
  private readonly vertexUpload = new SharedWebGL2VertexUpload();
  /** The prepared draws of the last ordinary frame. A Host that is not active keeps none. */
  private readonly retention = new SharedPreparationRetention2D();
  private readonly records = new Set<Record2D>();
  private readonly settledHandles = new WeakSet<object>();
  private readonly residency: SharedPageResidency2D<Page>;
  private readonly memory: MemoryWatch;
  /** Uploads pictures between frames, before one draws them. */
  private readonly preparation: PagePreparation2D<Page>;
  private readonly turns: PreparationTurns<Page>;
  private largeFrameWait = 0;
  /** What the system asked for while a frame was being made, answered when it is. */
  private memoryCall: MemoryCall | undefined;
  /** One transparent texel: what the draws of a page the device had no room for sample, once there is one. */
  private blankPage: Page | undefined;
  /** The compressed page formats of the current generation, asked of its context as it started. */
  private pageFormats = NO_PAGE_FORMATS;
  private readonly layers = new SharedLayerLedger2D<SharedWebGL2Layer2D, LayerRevision>();
  private layerBytes = 0;
  private layerProgram: LayerProgram | undefined;
  private layerEffectProgram: LayerProgram | undefined;
  private ticket: Ticket | undefined;
  private limits: Limits | undefined;
  private framebuffer: WebGLFramebuffer | undefined;
  private program: WebGLProgram | undefined;
  private warmQuad: typeof targetReaders.withQuad;
  private targetProgram?: (() => WebGLProgram) | undefined;
  private solidProgram: WebGLProgram | undefined;
  private pagedProgram: WebGLProgram | undefined;
  /** The programs that repeat a region, of one page (false) and of several (true), made when a batch first needs one. */
  private readonly repeatPrograms = new Map<boolean, WebGLProgram>();
  private effectPrograms = new Map<SharedEffectPass, WebGLProgram>();
  private readonly uniformLocations = new WeakMap<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private startupTiming: SharedWebGL2StartupTiming | undefined;
  private resolveProgram: WebGLProgram | undefined;
  private drawVAO: WebGLVertexArrayObject | undefined;
  private resolveVAO: WebGLVertexArrayObject | undefined;
  /** The custom shaders, loaded with the first frame or preparation that has one. */
  private shading: SharedWebGL2Shading | undefined;
  private shadingLoad: Promise<SharedWebGL2Shading | undefined> | undefined;
  private shadingWants: Parameters<SharedShaderAdmission2D>[] = [];
  private pump: ReturnType<typeof schedule> | undefined;
  private restoreTimer: ReturnType<typeof schedule> | undefined;
  private restoreWait: AwakeWait | undefined;
  private restoreAttempt = false;
  private removeListeners: (() => void) | undefined;
  private unsafe = false;
  private retiredUnknownBytes = 0;
  /** Draw calls of the last frame drawn: its draws, effect passes, layers and the resolve to the canvas. */
  private frameDrawCalls = 0;
  private targetReadbackBytes = 0;
  private presentationSize: { readonly width: number; readonly height: number } | undefined;
  private retiredUnknownObjects = 0;

  public constructor(input: SharedWebGL2HostOptions) {
    try {
      const admitted = admitSharedWebGL2Options(input);
      this.surface = admitted.surface;
      this.options = admitted.configuration;
      this.sharedBlendSpace = admitted.configuration.blendSpace;
      this.residency = new SharedPageResidency2D({
        readyBytes: this.options.maxReadyPageBytes,
        budgetBytes: sharedPageBudget2D(readDeviceMemory())
      });
      this.memory = new MemoryWatch(this.surface, call => this.answerMemory(call));
      this.preparation = new PagePreparation2D(this.residency, this.preparationPort(), clock);
      this.turns = new PreparationTurns(this.preparation, this.preparationHost(), clock);
      this.retention.targets = new EffectTargetSizes2D();
      this.callback = admitted.callback;
      this.frameTiming = admitted.measureSharedFrames ? createFrameTiming() : undefined;
    } catch (cause) {
      throw glFailure('WEBGL2_OPTIONS_INVALID', cause);
    }
    let port: TargetHost2D | undefined;
    targetHosts.set(
      this,
      () =>
        (port ??= {
          warmSampler: () => {
            if (!this.busy && this.state === 'active' && this.native && !this.targetProgram) {
              this.sampleProgram(this.native);
              this.warmQuad = targetReaders.withQuad;
            }
          },
          generation: () => this.generation,
          retained: () => this.layerBytes,
          create: () => this.createSharedLayer2D(),
          coded: this.options.blendSpace === 'srgb',
          maxCommands: this.options.maxCommands,
          ratio: () => this.options.pixelRatio,
          read: (surface, width, height) =>
            targetReaders.read!(
              surface,
              width,
              height,
              this.layers,
              this.busy,
              this.options.maxReadbackBytes,
              () => this.snapshot().pendingReadbackBytes,
              delta => {
                this.targetReadbackBytes += delta;
              },
              () => this.sampleResourcePending(),
              () => this.sweepLayers()
            )
        })
    );
    Object.defineProperty(this, 'surface', { writable: false, configurable: false });
    Object.defineProperty(this, 'sharedFrameProfile', { writable: false, configurable: false });
    Object.defineProperty(this, 'sharedBlendSpace', { writable: false, configurable: false });
    this.cpu.resolve();
  }
  /**
   * The compressed page formats this Host samples now, of `astc-4x4`, `bc7` and `etc2-rgba8` in that order: those
   * whose extension its current context generation has, asked again of each new generation. Empty while the Host is
   * not active, and after it closes.
   */
  public get compressedPageFormats(): readonly CompressedImageFormat2D[] {
    return this.state === 'active' ? this.pageFormats : NO_PAGE_FORMATS;
  }
  private recordTiming(
    phase: SharedWebGL2TimingPhase,
    startMs: number,
    generation: number,
    serial: number | null
  ): void {
    const timing = this.frameTiming!,
      durationMs = clock() - startMs,
      total = timing.totals[phase];
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    if (total.count < Number.MAX_SAFE_INTEGER) {
      total.count++;
      total.totalMs += durationMs;
      total.maxMs = Math.max(total.maxMs, durationMs);
    }
    if (timing.samples.length === TIMING_CAPACITY)
      timing.dropped = Math.min(timing.dropped + 1, Number.MAX_SAFE_INTEGER);
    timing.samples[timing.next] = { phase, startMs, durationMs, generation, serial };
    timing.next = (timing.next + 1) % TIMING_CAPACITY;
  }

  public getSharedFrameTiming(): SharedWebGL2FrameTiming | null {
    const timing = this.frameTiming;
    if (!timing) return null;
    const first = timing.samples.length === TIMING_CAPACITY ? timing.next : 0;
    const recent = Array.from({ length: timing.samples.length }, (_, index) =>
      Object.freeze({ ...timing.samples[(first + index) % TIMING_CAPACITY]! })
    );
    const totals = Object.fromEntries(
      TIMING_PHASES.map(phase => [phase, Object.freeze({ ...timing.totals[phase] })])
    ) as SharedWebGL2FrameTiming['totals'];
    return Object.freeze({ totals: Object.freeze(totals), recent: Object.freeze(recent), dropped: timing.dropped });
  }

  private reservePageDiagnostics(record: Record2D): void {
    this.resourceNative.reservedPageBytes += record.reservedPageBytes;
    this.resourceNative.highReservedPageBytes = Math.max(
      this.resourceNative.highReservedPageBytes,
      this.resourceNative.reservedPageBytes
    );
    this.sampleResourcePending();
    this.sampleResourceImages();
  }
  private sampleResourcePending(): void {
    raisePendingHighWater(this.resourceHighPending, this.resourcePending());
  }
  /** What is promised and not yet settled, as the owner snapshot counts it. */
  private resourcePending(): SharedResourcePending2D {
    const owner = this.snapshot();
    return {
      frames: owner.pendingFrames,
      uploadCreditBytes: owner.pendingUploadBytes,
      pageCreditBytes: owner.pendingTextureBytes,
      readbackCreditBytes: owner.pendingReadbackBytes,
      geometryCreditBytes: owner.pendingGeometryBytes,
      colorCreditBytes: owner.pendingColorBytes
    };
  }
  private sampleResourceImages(): void {
    raiseImagesHighWater(this.resourceHighImages, this.resourceImages());
  }
  /** The page images kept ready and pinned now, with their native accounting. */
  private resourceImages(): SharedResourceImages2D {
    const { readyBytes, readyEntries, pinnedReadyBytes, pinnedReadyEntries } = this.residency.status();
    return {
      readyBytes,
      readyEntries,
      pinnedReadyBytes,
      pinnedReadyEntries,
      allocatedLogicalBytes: this.resourceNative.pageBytes,
      reservedCreditBytes: this.resourceNative.reservedPageBytes
    };
  }
  private resourceTotal(key: keyof SharedResourceTotals2D, amount: number): void {
    if (addResourceTotal(this.resourceTotals, key, amount)) this.resourceSaturated = true;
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
      // Native page accounting keeps its own lifetime maxima.
      highImages: {
        ...this.resourceHighImages,
        allocatedLogicalBytes: this.resourceNative.highPageBytes,
        reservedCreditBytes: this.resourceNative.highReservedPageBytes
      },
      totals: this.resourceTotals,
      saturated: this.resourceSaturated || this.resourceNative.saturated,
      ...(this.shading === undefined ? undefined : { shaders: this.shading.status() })
    });
  }
  private stateError(): Error {
    const code: WebGL2HostErrorCode =
      this.state === 'lost'
        ? 'WEBGL2_CONTEXT_LOST'
        : this.state === 'restoring'
          ? 'WEBGL2_CONTEXT_RESTORING'
          : this.state === 'stopped'
            ? 'WEBGL2_STOPPED'
            : this.state === 'closing' || this.state === 'closed'
              ? 'WEBGL2_CLOSED'
              : this.state === 'failed'
                ? 'WEBGL2_FAILED'
                : 'WEBGL2_NOT_STARTED';
    return glFailure(code, this.generationFailure?.cause);
  }
  private active(): void {
    if (this.state !== 'active') {
      this.retention.clear();
      const late = this.state === 'failed' ? this.lateFailure : undefined;
      this.lateFailure = undefined;
      throw late ?? this.stateError();
    }
  }
  private generationState(token: object): void {
    if (token !== this.token || this.state === 'lost' || this.state === 'closed') throw this.stateError();
    if ((this.phase === 'render' || this.phase === 'upload') && this.state !== 'active') throw this.stateError();
    if (this.phase === 'upload' && this.uploading?.upload?.control.revoked)
      throw this.uploading.upload.control.failure ?? glFailure('WEBGL2_UPLOAD_ABORTED');
    if (this.phase === 'initialize') {
      // A newer restore can be queued while the previous generation is still awaiting its shader checks.
      if (this.lossToken === token) throw glFailure('WEBGL2_CONTEXT_LOST');
      if (this.state !== 'starting' && this.state !== 'restoring') throw this.stateError();
    }
  }
  /**
   * The gate of the native session. A context is lost in a call, which the gate after it sees, or between two tasks. So
   * the gate before a call asks the context itself only where synchronous code begins, and goes by the state after that.
   */
  private callGate(token: object, before = false): void {
    if (before && this.gated === token) return this.generationState(token);
    this.generationGate(token);
    if (this.gated === token) return;
    this.gated = token;
    queueMicrotask(() => (this.gated = undefined));
  }
  private generationGate(token: object): void {
    this.generationState(token);
    if (this.lostNative?.()) {
      this.onLoss();
      throw glFailure('WEBGL2_CONTEXT_LOST');
    }
    // The captured native loss observation may itself reenter the Host.
    this.generationState(token);
    if (this.state === 'restoring' && this.restoreWait!.isOver()) throw glFailure('WEBGL2_RESTORE_TIMEOUT');
  }
  private note(
    code: WebGL2HostErrorCode,
    cause: unknown,
    phase: WebGL2HostFailure['phase'],
    serial: number | null = null
  ): Error {
    const failure = Object.freeze({ code, cause, phase, serial, generation: this.generation });
    this.firstFailure ??= failure;
    this.generationFailure ??= failure;
    this.report(failure);
    return glFailure(code, cause);
  }
  /** Tells the application, and records nothing: what the Host goes on after is no failure of it. */
  private report(failure: WebGL2HostFailure): void {
    const { serial } = failure,
      callback = this.callback;
    if (callback)
      queueMicrotask(() => {
        if (this.state === 'closed') return;
        const failed = (fault: unknown): void => {
          this.callbackFailureCount = Math.min(Number.MAX_SAFE_INTEGER, this.callbackFailureCount + 1);
          this.lastCallbackFailure = Object.freeze({
            code: 'WEBGL2_DIAGNOSTIC_CALLBACK_FAILED',
            cause: fault,
            phase: 'callback',
            serial,
            generation: failure.generation
          });
        };
        try {
          Promise.resolve(callback.call(undefined, Object.freeze({ ...failure, severity: 'error' as const }))).catch(
            failed
          );
        } catch (fault) {
          failed(fault);
        }
        this.gated = undefined;
      });
  }
  private rejectUnbound(cause: unknown): void {
    if (this.ticket && !this.ticket.bound) {
      this.ticket.reject(cause);
      this.ticket = undefined;
    }
  }
  public start(): Promise<void> {
    if (this.state === 'starting' || this.state === 'active') return this.starting!;
    if (this.state !== 'new') {
      const result = deferred<void>();
      result.reject(this.stateError());
      return result.promise;
    }
    this.state = 'starting';
    this.memory.open();
    this.ready = deferred<void>();
    this.starting = this.ready.promise;
    // Store the public barrier before any externally controlled canvas method.
    queueMicrotask(() => {
      void this.initialize(false);
    });
    return this.starting;
  }
  public whenReady(): Promise<void> {
    if (this.state === 'starting' || this.state === 'active' || this.state === 'lost' || this.state === 'restoring')
      return this.ready!.promise;
    const result = deferred<void>();
    result.reject(this.stateError());
    return result.promise;
  }
  public whenIdle(): Promise<void> {
    const result = deferred<void>();
    const refused = this.state !== 'active' && this.state !== 'stopped' ? this.stateError() : undefined;
    Promise.allSettled([...this.records].map(record => record.done.promise)).then(outcomes => {
      const first = outcomes.find(row => row.status === 'rejected');
      if (first?.status === 'rejected') result.reject(first.reason);
      else if (refused) result.reject(refused);
      else result.resolve();
    });
    return result.promise;
  }
  public requestReadback(): Promise<SharedWebGL2Readback> {
    const result = deferred<SharedWebGL2Readback>();
    if (this.state !== 'active') result.reject(this.stateError());
    else if (!this.options.enableReadback) result.reject(glFailure('WEBGL2_READBACK_DISABLED'));
    else if (this.ticket) result.reject(glFailure('WEBGL2_READBACK_PENDING'));
    else this.ticket = { ...result, bound: false };
    return result.promise;
  }
  public stop(): void {
    if (this.state === 'closed' || this.state === 'closing' || this.state === 'failed' || this.state === 'stopped')
      return;
    this.state = 'stopped';
    this.vertexUpload.clear();
    void this.shading?.end();
    const failure = glFailure('WEBGL2_STOPPED');
    this.turns.stop();
    this.ready?.reject(failure);
    this.cancelRestore();
    this.rejectUnbound(failure);
    this.revokeUploads(failure);
  }
  public setTimeout(callback: () => void, delayMs: number): () => void {
    const id = schedule(callback, delayMs);
    return () => cancel(id);
  }
  private cancelRestore(): void {
    if (this.restoreTimer !== undefined) {
      cancel(this.restoreTimer);
      this.restoreTimer = undefined;
    }
  }
  private bindListeners(): void {
    const lost = (event: Event): void => {
      if (!this.lostNative?.()) return;
      event.preventDefault();
      this.onLoss();
    };
    const restored = (): void => {
      if (this.state !== 'lost' || this.restoreAttempt || this.lostNative?.()) return;
      this.restoreAttempt = true;
      this.state = 'restoring';
      void this.cpu.promise.then(() => this.initialize(true));
    };
    const add = this.surface.addEventListener.bind(this.surface),
      remove = this.surface.removeEventListener.bind(this.surface);
    let a = false,
      b = false;
    this.removeListeners = () => {
      let failure: { cause: unknown } | undefined;
      // Listener cleanup is independent: one failing removal cannot skip the other.
      if (a) {
        a = false;
        try {
          remove('webglcontextlost', lost);
        } catch (cause) {
          failure = { cause };
        }
      }
      if (b) {
        b = false;
        try {
          remove('webglcontextrestored', restored);
        } catch (cause) {
          failure ??= { cause };
        }
      }
      if (failure) throw failure.cause;
    };
    a = true;
    add('webglcontextlost', lost);
    b = true;
    add('webglcontextrestored', restored);
  }
  private watchRestore(wait: AwakeWait): void {
    this.restoreTimer = schedule(() => {
      this.restoreTimer = undefined;
      if (this.state !== 'lost' && this.state !== 'restoring') return;
      if (!wait.isOver()) {
        this.watchRestore(wait);
        return;
      }
      const failure = this.note('WEBGL2_RESTORE_TIMEOUT', undefined, 'restore');
      this.state = 'failed';
      this.ready!.reject(failure);
    }, wait.nextLookMs);
  }
  private onLoss(): void {
    if (this.state === 'closed' || this.state === 'lost' || this.lossToken === this.token) return;
    const wasClosing = this.state === 'closing',
      wasStopped = this.state === 'stopped';
    const canRestore = this.state === 'active' || this.state === 'restoring';
    this.lossToken = this.token;
    const cause = this.note('WEBGL2_CONTEXT_LOST', undefined, 'context');
    this.native?.lose();
    this.shading?.lose();
    this.layers.dropAll();
    this.pool.invalidate();
    this.residency.noteLoss();
    this.residency.clear();
    this.preparation.restart();
    this.blankPage = undefined;
    this.vertexUpload.clear();
    this.sampleResourceImages();
    this.rejectUnbound(cause);
    for (const handle of this.pool.detachIdleForClose())
      if (!this.settledHandles.has(handle)) {
        this.pool.settled(handle, 'context-invalidated');
        this.settledHandles.add(handle);
      }
    for (const record of this.records) record.failure ??= cause;
    if (canRestore && !this.unsafe) {
      this.ready?.reject(cause);
      this.cancelRestore();
      this.state = 'lost';
      this.ready = deferred<void>();
      this.restoreAttempt = false;
      this.restoreWait = new AwakeWait(this.surface, this.options.restoreTimeoutMs, clock);
      this.watchRestore(this.restoreWait);
    } else {
      this.state = wasClosing ? 'closing' : wasStopped ? 'stopped' : 'failed';
      this.ready?.reject(cause);
      this.cancelRestore();
    }
    this.revokeUploads(cause);
    if (!this.busy) {
      this.retireLost();
      this.sweepLayers();
    }
  }
  private retireLost(): void {
    for (const record of [...this.records]) if (record.native.invalidated) this.retire(record);
  }
  private async initialize(restoring: boolean): Promise<void> {
    const started = clock();
    this.startupTiming = undefined;
    const barrier = this.ready!;
    this.busy = true;
    this.cpu = deferred<void>();
    this.phase = 'initialize';
    try {
      if ((restoring && this.state !== 'restoring') || (!restoring && this.state !== 'starting'))
        throw this.stateError();
      if (restoring && (this.restoreWait!.isOver() || this.records.size || this.unsafe))
        throw glFailure('WEBGL2_RESTORE_TIMEOUT');
      if (this.generation >= Number.MAX_SAFE_INTEGER || (restoring && this.attempt >= Number.MAX_SAFE_INTEGER))
        throw glFailure('WEBGL2_GENERATION_EXHAUSTED');
      if (restoring) this.attempt++;
      // Fixed native handles never cross a context generation, including partial startup.
      this.framebuffer = undefined;
      this.program = undefined;
      this.solidProgram = undefined;
      this.pagedProgram = undefined;
      this.repeatPrograms.clear();
      this.resolveProgram = undefined;
      this.warmQuad = undefined;
      this.targetProgram = undefined;
      this.layerProgram = undefined;
      this.layerEffectProgram = undefined;
      this.effectPrograms.clear();
      this.drawVAO = undefined;
      this.resolveVAO = undefined;
      this.limits = undefined;
      this.native = undefined;
      this.pageFormats = NO_PAGE_FORMATS;
      this.generation++;
      this.token = {};
      const token = this.token;
      this.pool = createRetentionLedger<Request, GLNativeOwner>(token, this.resourceReuse);
      const attributes = Object.freeze({ ...ATTRIBUTES, preserveDrawingBuffer: this.options.preserveDrawingBuffer });
      const context = this.surface.getContext('webgl2', attributes) as WebGL2RenderingContext | null;
      if (!context) throw glFailure('WEBGL2_CONTEXT_UNAVAILABLE');
      this.context = context;
      this.lostNative = context.isContextLost.bind(context);
      this.generationGate(token);
      if (!restoring) this.bindListeners();
      const generation = this.generation;
      const native = new GLNativeSession(
        context,
        before => this.callGate(token, before),
        this.resourceNative,
        this.frameTiming ? (phase, started, serial) => this.recordTiming(phase, started, generation, serial) : undefined
      );
      native.beforeCleanup = () => {
        try {
          this.settle(native, false);
        } catch {
          // A context that is gone: the deletion sees it too.
        }
      };
      native.codedTargets = this.options.blendSpace === 'srgb';
      native.hardwarePages = this.options.sampling === 'hardware';
      this.native = native;
      const gl = native.gl,
        attrs = gl.getContextAttributes();
      if (
        context.canvas !== this.surface ||
        !attrs ||
        Object.entries(attributes).some(([key, value]) => (attrs as unknown as Record<string, unknown>)[key] !== value)
      )
        throw glFailure('WEBGL2_CONTEXT_ATTRIBUTES_UNSUPPORTED');
      // Explicitly request the one supported drawing-buffer color space when exposed.
      if ('drawingBufferColorSpace' in context) {
        context.drawingBufferColorSpace = 'srgb';
        this.generationGate(token);
        if (context.drawingBufferColorSpace !== 'srgb') throw glFailure('WEBGL2_FORMAT_UNSUPPORTED');
      }
      const integer = (name: number, min: number): number => {
        const value: unknown = gl.getParameter(name);
        if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min)
          throw glFailure('WEBGL2_CONTEXT_LIMIT');
        return value;
      };
      const alignment = integer(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT, 4);
      try {
        qualifySharedWebGL2Alignment(alignment);
      } catch (cause) {
        throw glFailure('WEBGL2_CONTEXT_LIMIT', cause);
      }
      // The vertex stage of a sampled draw reads a second block: one window of the region table.
      integer(gl.MAX_UNIFORM_BLOCK_SIZE, SHARED_REGION_WINDOW_BYTES_2D);
      integer(gl.MAX_UNIFORM_BUFFER_BINDINGS, 2);
      integer(gl.MAX_VERTEX_UNIFORM_BLOCKS, 2);
      integer(gl.MAX_FRAGMENT_UNIFORM_BLOCKS, 1);
      integer(gl.MAX_TEXTURE_IMAGE_UNITS, SHARED_BATCH_PAGES_2D);
      integer(gl.MAX_VERTEX_ATTRIBS, 5);
      const dims = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
      if (
        !dims ||
        dims.length !== 2 ||
        ![dims[0], dims[1]].every(n => n !== undefined && Number.isSafeInteger(n) && n > 0)
      )
        throw glFailure('WEBGL2_CONTEXT_LIMIT');
      this.limits = {
        alignment,
        texture: integer(gl.MAX_TEXTURE_SIZE, 1),
        renderbuffer: integer(gl.MAX_RENDERBUFFER_SIZE, 1),
        viewportWidth: dims[0]!,
        viewportHeight: dims[1]!
      };
      for (const type of [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER]) {
        const p = gl.getShaderPrecisionFormat(type, gl.HIGH_FLOAT);
        if (!p || p.precision < 23 || p.rangeMin < 126 || p.rangeMax < 127) throw glFailure('WEBGL2_CONTEXT_LIMIT');
      }
      // Asked of each generation; the Host lists them once the generation is active.
      const pageFormats = native.compressedPageFormats();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      native.attachment(false);
      this.framebuffer = native.create('Framebuffer').value as WebGLFramebuffer;
      const target = native.create('Texture', 4);
      native.reset(1, 1);
      native.texture(target, 1, 1, true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.value as WebGLTexture, 0);
      native.attachment(true);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!native.cleanup(target)) throw glFailure('WEBGL2_CLOSE_UNSAFE', native.cleanupFailure?.cause);
      const coded = native.codedTargets,
        sampledFragment = this.options.sampling === 'hardware' ? hardwareSampledFragmentSource : sampledFragmentSource,
        contextReady = clock();
      const effectPasses = this.options.enableEffects ? EFFECT_PASSES : [];
      const sources: (readonly [string, string])[] = [
        [sharedWebGL2VertexSource, sampledFragment(false, coded)],
        [sharedWebGL2SolidVertexSource, sharedWebGL2SolidFragment(coded)],
        [
          sharedWebGL2ResolveVertexSource,
          sharedWebGL2ResolveFragment(coded, this.options.presentationResize === 'stable')
        ],
        ...effectPasses.map(mode => [sharedWebGL2ResolveVertexSource, sharedEffectGLSL(mode, coded)] as const)
      ];
      // The faster UI policy omits this source altogether, including when asynchronous parallel compilation is available.
      if (this.options.pageBatching === 'multi-page')
        sources.push([sharedWebGL2VertexSource, sampledFragment(true, coded)]);
      // Consumers which request kept layers opt in before the first draw, without expanding ordinary startup.
      if (this.options.prepareLayerPrograms) {
        sources.push(webGL2LayerProgramSources(false));
        if (this.options.enableEffects) sources.push(webGL2LayerProgramSources(true));
      }
      // Preserve the main branch's shared publication and generation gates. On unsupported browsers,
      // yield between programs; never defer work past host readiness.
      const prepared = native.preparePrograms(sources, () => new Promise<void>(resolve => schedule(resolve, 8)));
      const programs = prepared === undefined ? undefined : await prepared;
      this.generationGate(token);
      const preparationReady = clock();
      let next = 0;
      const nextProgram = async (): Promise<WebGLProgram> => {
        const index = next++;
        if (programs) return programs[index]!;
        if (index > 0) {
          await new Promise<void>(resolve => schedule(resolve, 0));
          this.generationGate(token);
        }
        return native.program(...sources[index]!);
      };
      this.program = await nextProgram();
      native.block(this.program, 'DrawUniform', DRAW_UNIFORM_MEMBERS, 128);
      native.block(this.program, 'RegionWindow', ['regions'], SHARED_REGION_WINDOW_BYTES_2D, 1);
      const sampledReady = clock();
      this.solidProgram = await nextProgram();
      native.block(this.solidProgram, 'DrawUniform', DRAW_UNIFORM_MEMBERS, 128);
      const solidReady = clock();
      this.resolveProgram = await nextProgram();
      const resolveReady = clock();
      for (const mode of effectPasses) {
        const program = await nextProgram();
        const index = gl.getUniformBlockIndex(program, 'Effect');
        if (index === gl.INVALID_INDEX) throw glFailure('WEBGL2_CONTEXT_LIMIT');
        gl.uniformBlockBinding(program, index, 0);
        this.effectPrograms.set(mode, program);
      }
      const effectsReady = clock();
      if (this.options.pageBatching === 'multi-page') {
        this.pagedProgram = await nextProgram();
        native.block(this.pagedProgram, 'DrawUniform', DRAW_UNIFORM_MEMBERS, 128);
        native.block(this.pagedProgram, 'RegionWindow', ['regions'], SHARED_REGION_WINDOW_BYTES_2D, 1);
        gl.useProgram(this.pagedProgram);
        for (let unit = 0; unit < SHARED_BATCH_PAGES_2D; unit++)
          gl.uniform1i(gl.getUniformLocation(this.pagedProgram, 'page' + unit), unit);
        gl.useProgram(null);
      }
      const pagedReady = clock();
      if (this.options.prepareLayerPrograms) {
        this.layerProgram = createWebGL2LayerProgram(native, false, await nextProgram());
        if (this.options.enableEffects)
          this.layerEffectProgram = createWebGL2LayerProgram(native, true, await nextProgram());
      }
      this.drawVAO = native.create('VertexArray').value as WebGLVertexArrayObject;
      this.resolveVAO = native.create('VertexArray').value as WebGLVertexArrayObject;
      native.check();
      this.generationGate(token);
      this.pageFormats = pageFormats;
      this.state = 'active';
      this.shading?.begin(native);
      this.turns.resume();
      this.generationFailure = null;
      const ended = clock();
      this.startupTiming = Object.freeze({
        generation,
        contextMs: contextReady - started,
        parallelPrograms: programs !== undefined,
        programPreparationMs: preparationReady - contextReady,
        sampledMs: sampledReady - preparationReady,
        solidMs: solidReady - sampledReady,
        resolveMs: resolveReady - solidReady,
        effectsMs: effectsReady - resolveReady,
        pagedMs: this.options.pageBatching === 'single-page' ? 0 : pagedReady - effectsReady,
        finishMs: ended - pagedReady,
        totalMs: ended - started
      });
      this.cancelRestore();
      barrier.resolve();
    } catch (cause) {
      // A distinct attempted generation may already own a new recovery barrier.
      // This cancelled attempt can settle only the barrier captured on entry.
      if (this.ready !== barrier) {
        barrier.reject(glFailure('WEBGL2_CONTEXT_LOST', cause));
        return;
      }
      const code = isGLFailure(cause)
        ? (cause.code as WebGL2HostErrorCode)
        : restoring
          ? 'WEBGL2_RESTORE_FAILED'
          : 'WEBGL2_START_FAILED';
      const failure = this.note(code, isGLFailure(cause) ? cause.cause : cause, restoring ? 'restore' : 'startup');
      if (this.state !== 'closing' && this.state !== 'closed' && this.state !== 'stopped') this.state = 'failed';
      this.cancelRestore();
      barrier.reject(failure);
    } finally {
      this.phase = undefined;
      this.busy = false;
      this.retireLost();
      this.cpu.resolve();
    }
  }
  private snapshot(): SharedOwnerSnapshot2D {
    const owner: SharedOwnerSnapshot2D = {
      pendingFrames: this.records.size,
      pendingUploadBytes: 0,
      pendingReadbackBytes: this.targetReadbackBytes,
      pendingTextureBytes: 0,
      pendingGeometryBytes: 0,
      pendingColorBytes: 0,
      pendingCanonicalBytes: 0,
      serial: this.serial
    };
    // At most two accepted records; counters derive from their still-owned immutable fees.
    const mutable = owner as { -readonly [K in keyof SharedOwnerSnapshot2D]: SharedOwnerSnapshot2D[K] };
    for (const r of this.records) {
      mutable.pendingUploadBytes += r.storage.upload;
      mutable.pendingReadbackBytes += r.storage.staging + r.storage.output;
      mutable.pendingTextureBytes += r.storage.prepared.pageBytes;
      mutable.pendingGeometryBytes += r.storage.prepared.geometryBytes;
      mutable.pendingColorBytes += r.storage.colorBytes + r.storage.effectBytes;
      mutable.pendingCanonicalBytes += r.canonicalBytes;
    }
    return owner;
  }
  private arenaOwner(): { pendingVertexArenaBytes: number; pendingUniformArenaBytes: number } {
    let pendingVertexArenaBytes = 0,
      pendingUniformArenaBytes = 0;
    for (const r of this.records) {
      pendingVertexArenaBytes += r.vertexArenaBytes;
      pendingUniformArenaBytes += r.uniformArenaBytes;
    }
    return { pendingVertexArenaBytes, pendingUniformArenaBytes };
  }

  public createSharedLayer2D(): SharedWebGL2Layer2D {
    this.active();
    if (this.busy) throw glFailure('WEBGL2_REENTRANT');
    if (this.layers.slots.size >= MAX_LAYER_HANDLES) throw glFailure('WEBGL2_LAYER_BUDGET');
    const slot = this.layers.open();
    const host = this;
    const handle: SharedWebGL2Layer2D = Object.freeze({
      get state() {
        return host.layers.state(slot, host.state, revision => revision?.owner.outcome === 'owned');
      },
      update: (frame: SharedRenderFrame2D) => this.updateLayer(slot, frame),
      dispose: () => this.disposeLayer(handle, slot)
    });
    this.layers.slots.set(handle, slot);
    return handle;
  }
  public getSharedLayerStatus(): SharedWebGL2LayerStatus {
    return this.layers.status(revision => revision?.owner.outcome === 'owned', this.layerBytes);
  }
  public renderSharedFrameWithLayers(
    frame: SharedRenderFrame2D,
    layers: readonly SharedWebGL2LayerPlacement2D[]
  ): undefined {
    return this.renderOwned(frame, undefined, { placements: layers });
  }
  private updateLayer(slot: LayerSlot, frame: SharedRenderFrame2D): Promise<void> {
    // A layer is drawn once, so its shaders are compiled first; the capture does not change meanwhile.
    const shaders = readOwnedSharedFrame(frame)?.shaders;
    return shaders === undefined
      ? this.writeLayer(slot, frame)
      : this.prepareShaders(shaders, frame).then(() =>
          writeWithAllShaders({
            write: () => this.writeLayer(slot, frame),
            heldBack: () => this.shading?.heldBack ?? 0,
            wait: () => new Promise(resolve => schedule(resolve, 16)),
            notReady: () => glFailure('WEBGL2_LAYER_NOT_READY')
          })
        );
  }
  private writeLayer(slot: LayerSlot, frame: SharedRenderFrame2D): Promise<void> {
    return this.layers.write(slot, {
      disposed: () => glFailure('WEBGL2_LAYER_DISPOSED'),
      admit: () => {
        this.active();
        if (this.busy) throw glFailure('WEBGL2_REENTRANT');
      },
      pending: () => glFailure('WEBGL2_LAYER_PENDING'),
      render: write => this.renderOwned(frame, undefined, { write })
    });
  }
  private disposeLayer(handle: SharedWebGL2Layer2D, slot: LayerSlot): void {
    if (!this.layers.retire(handle, slot, () => glFailure('WEBGL2_LAYER_DISPOSED'))) return;
    if (!this.busy) {
      this.busy = true;
      this.cpu = deferred<void>();
      this.phase = 'poll';
      try {
        this.sweepLayers();
      } finally {
        this.phase = undefined;
        this.busy = false;
        this.retireLost();
        this.cpu.resolve();
      }
    }
  }
  private sweepLayers(): void {
    for (const revision of this.layers.garbage) {
      this.layers.garbage.delete(revision);
      this.layerBytes -= revision.owner.bytes;
      const native = revision.native;
      if (!native.cleanup(revision.owner)) {
        this.unsafe = true;
        const failure = this.note('WEBGL2_CLOSE_UNSAFE', native.cleanupFailure?.cause, 'cleanup');
        if (this.state === 'active') {
          this.state = 'failed';
          this.revokeUploads(failure);
        }
      }
      if (native.invalidated && native === this.native) this.onLoss();
    }
  }
  private readLayers(
    input: readonly SharedWebGL2LayerPlacement2D[],
    frameWidth: number,
    frameHeight: number
  ): LayerRead[] {
    if (!Array.isArray(input)) throw glFailure('WEBGL2_LAYER_INVALID');
    const count = input.length;
    if (count > MAX_LAYER_HANDLES) throw glFailure('WEBGL2_LAYER_BUDGET');
    if (!Number.isSafeInteger(count) || count < 0) throw glFailure('WEBGL2_LAYER_INVALID');
    const reads: LayerRead[] = [];
    const ratio = this.options.pixelRatio;
    for (let index = 0; index < count; index++) {
      const item = input[index];
      if (!item || typeof item !== 'object') throw glFailure('WEBGL2_LAYER_INVALID');
      const { layer, x, y, width, height, effect } = item;
      const light =
        effect === undefined ? undefined : readWebGL2LayerEffect(this.options, effect, frameWidth, frameHeight);
      this.active();
      const slot = this.layers.slots.get(layer);
      if (!slot) throw glFailure('WEBGL2_LAYER_INVALID');
      const revision = slot.ready;
      if (!revision || revision.native !== this.native || revision.owner.outcome !== 'owned')
        throw glFailure('WEBGL2_LAYER_NOT_READY');
      reads.push(readWebGL2LayerPlacement(revision, x, y, width, height, ratio, light));
    }
    // A later placement getter may have disposed an earlier revision.
    if (reads.some(read => !read.revision.retained)) throw glFailure('WEBGL2_LAYER_NOT_READY');
    return reads;
  }

  private finishLayerRecord(record: Record2D): void {
    this.layers.releaseSamples(record);
    for (const read of record.layerReads ?? []) this.layers.unpin(read.revision);
    const write = record.layerWrite;
    if (!write) {
      this.sweepLayers();
      return;
    }
    const { slot, revision } = write;
    let failure = record.failure;
    if (!failure && slot.disposed) failure = glFailure('WEBGL2_LAYER_DISPOSED');
    if (!failure && (this.state !== 'active' || record.native.invalidated)) failure = this.stateError();
    if (!failure && write.short) failure = glFailure('WEBGL2_OUT_OF_MEMORY');
    if (!failure && this.unsafe) failure = glFailure('WEBGL2_CLOSE_UNSAFE', record.native.cleanupFailure?.cause);
    if (!failure && revision?.owner.outcome !== 'owned') failure = glFailure('WEBGL2_RENDER_FAILED');
    // Publish after the completion proof.
    if (!failure && revision) this.layers.publish(slot, revision);
    if (revision) this.layers.unpin(revision);
    this.sweepLayers();
    if (!failure && this.unsafe) failure = glFailure('WEBGL2_CLOSE_UNSAFE', record.native.cleanupFailure?.cause);
    if (!failure && (this.state !== 'active' || record.native.invalidated)) failure = this.stateError();
    slot.pending = undefined;
    if (!failure && slot.disposed) failure = glFailure('WEBGL2_LAYER_DISPOSED');
    if (failure) write.done.reject(failure);
    else write.done.resolve();
  }

  /** The part of the Host for custom shaders. A frame that finds it missing draws without them, and asks for it. */
  private loadShading(): Promise<SharedWebGL2Shading | undefined> {
    return (this.shadingLoad ??= import('./webgl2Shading.js').then(
      ({ SharedWebGL2Shading }) => {
        if (this.state === 'closing' || this.state === 'closed') return undefined;
        const shading = new SharedWebGL2Shading({
          host: this,
          settings: { coded: this.options.blendSpace === 'srgb', hardware: this.options.sampling === 'hardware' },
          active: () => this.state === 'active',
          whenReady: async () => {
            for (;;)
              try {
                return await this.whenReady();
              } catch (cause) {
                // A context that went again while it came back: the Host waits for it anew, with another promise.
                if (this.state !== 'lost' && this.state !== 'restoring') throw cause;
              }
          },
          schedule: (run, delayMs) => void schedule(run, delayMs),
          now: clock,
          watch: (isDone, over) =>
            new AwakeWait(this.surface, HELD_DEVICE_MS, clock).watch(
              (run, delayMs) => void schedule(run, delayMs),
              isDone,
              over
            ),
          settle: () => void this.settle(this.native!, false),
          shortOfCopies: cause => this.reportFrame('FRAME_SHADER_BUDGET', cause, null)
        });
        this.shading = shading;
        if (this.state === 'active') shading.begin(this.native!);
        for (const [shader, draw] of this.shadingWants) shading.admit(shader, draw);
        this.shadingWants = [];
        return shading;
      },
      (cause: unknown) => {
        // Asked again a while later: the page may have been without its network.
        schedule(() => (this.shadingLoad = undefined), 2000);
        throw cause;
      }
    ));
  }
  private shaderAdmission(frame: SharedRenderFrame2D): SharedShaderAdmission2D | undefined {
    const { shaders } = frame,
      { shading } = this;
    // The windows of parameters begin at multiples of 256 bytes, which every known device takes.
    if (shaders === undefined || SHARED_SHADER_WINDOW_ALIGNMENT_2D % this.limits!.alignment !== 0) return undefined;
    if (shading !== undefined) return (shader, draw) => shading.admit(shader, draw);
    // What this frame would draw is compiled first, and nothing else.
    this.shadingWants = [];
    this.loadShading().catch(() => undefined);
    return (...asked) => {
      this.shadingWants.push(asked);
      return false;
    };
  }
  public prepareShaders2D(shaders: readonly SharedShader2D[]): Promise<void> {
    return this.prepareShaders(shaders);
  }
  private async prepareShaders(shaders: readonly SharedShader2D[], frame?: SharedRenderFrame2D): Promise<void> {
    await (await this.loadShading())?.prepare(shaders, frame);
  }
  public renderSharedFrame(input: SharedRenderFrame2D): undefined {
    return this.renderOwned(input);
  }
  public stageSharedFrame(input: SharedRenderFrame2D, options?: SharedFrameUploadOptions): SharedFrameUpload {
    return this.stageOwned(input, options);
  }
  private stageOwned(input: SharedRenderFrame2D, options: SharedFrameUploadOptions | undefined): SharedFrameUpload {
    this.active();
    if (this.busy) throw glFailure('WEBGL2_REENTRANT');
    return this.renderOwned(input, { options, token: this.token, end: clock() + 10000, signal: undefined });
  }
  private renderOwned(input: SharedRenderFrame2D, staging?: undefined, layerInput?: LayerInput): undefined;
  private renderOwned(input: SharedRenderFrame2D, staging: StageInput): SharedFrameUpload;
  private renderOwned(
    input: SharedRenderFrame2D,
    staging?: StageInput,
    layerInput?: LayerInput
  ): undefined | SharedFrameUpload {
    this.active();
    if (this.busy) throw glFailure('WEBGL2_REENTRANT');
    // The application may have lost the context itself since the last call of this task.
    this.gated = undefined;
    this.busy = true;
    this.cpu = deferred<void>();
    this.phase = 'render';
    let batch: PreparedSharedBatchPlan2D | undefined;
    let materialized = 0;
    try {
      let owned: object | undefined;
      let admitted: PreparedRecord;
      try {
        admitted = runOwnedPreparationScope(
          () => {
            const frame = readOwnedSharedFrame(input);
            if (!frame || !this.layers.accepts(frame)) throw glFailure('WEBGL2_FRAME_PROFILE_UNSUPPORTED');
            if (staging) staging.signal = this.captureSignal(staging.options, staging.token);
            const layerWrite = layerInput && 'write' in layerInput ? layerInput.write : undefined;
            const layerReads =
              layerInput && 'placements' in layerInput
                ? this.readLayers(layerInput.placements, frame.width, frame.height)
                : undefined;
            const options = layerWrite ? { ...this.options, pixelRatio: 1 } : this.options;
            const alpha = layerWrite ? 'premultiplied' : options.outputAlpha;
            const refusal = sharedFrameProfileRefusal2D(frame, this.options.blendSpace, alpha);
            if (refusal)
              throw glFailure(refusal === 'profile' ? 'WEBGL2_FRAME_PROFILE_UNSUPPORTED' : 'WEBGL2_FRAME_INVALID');
            if (layerWrite) {
              const validateTarget = targetBakes.get(frame);
              validateTarget?.();
              const target = !!validateTarget;
              const reused = this.layers.charge(layerWrite, frame.width * frame.height * 4, target);
              const bake = sharedLayerBakeRefusal2D(frame, this.layerBytes - reused, target);
              if (bake)
                throw glFailure(
                  bake === 'reading'
                    ? 'WEBGL2_LAYER_NOT_READY'
                    : bake === 'invalid'
                      ? 'WEBGL2_LAYER_INVALID'
                      : 'WEBGL2_LAYER_BUDGET'
                );
            }
            const backing = sharedBackingExtent2D(frame, options.pixelRatio, options.maxBackingPixels);
            if (!backing) throw glFailure('WEBGL2_BACKING_LIMIT');
            const { width, height } = backing;
            const repeat = frame.targetProfile && !layerInput && !staging && !this.ticket && targetReaders.repeat;
            const previous = repeat && repeat(this.retention, frame, options);
            if (previous) {
              const { storage, arena } = previous;
              batch = previous.batch;
              checkSharedCapacity2D(storage, this.snapshot());
              this.active();
              if (this.preparation.holds([], this.largeFrameWait)) throw glFailure('WEBGL2_BACKPRESSURE');
              this.preparation.finish([]);
              const pagePlan = this.residency.plan([]);
              this.active();
              checkSharedWebGL2ArenaCapacity(arena, this.arenaOwner());
              return {
                storage,
                arena,
                batch,
                projections: [],
                canonicalBytes: 0,
                pagePlan,
                layerReads,
                layerWrite,
                ticket: undefined,
                shading: undefined
              };
            }
            // A frame baked into a layer is another sequence of frames; it neither takes nor replaces what the ordinary frames keep.
            // A compressed page of a format this generation cannot sample is refused here, as `profile`.
            const prepare = (admit: SharedShaderAdmission2D | undefined): PreparedSharedFrame2D =>
              prepareSharedDrawsForSubmission2D(
                frame,
                width,
                height,
                options,
                layerWrite ? undefined : this.retention,
                this.pageFormats,
                admit
              );
            const limits = this.limits!,
              admit = this.shaderAdmission(frame);
            let prepared = prepare(admit);
            // The picture of a filter may be larger than the frame, and then than a target can be: without its filter.
            if (
              prepared.shading &&
              prepared.effects.levels.some(
                level =>
                  Math.max(level.width, level.height) > limits.texture ||
                  level.width > limits.viewportWidth ||
                  level.height > limits.viewportHeight
              )
            )
              prepared = prepare((shader, draw) => draw !== undefined && admit!(shader, draw));
            const ticket = !layerWrite && !staging && this.ticket && !this.ticket.bound ? this.ticket : undefined;
            const reserve = staging ? options.enableReadback : !!ticket;
            const fees = planSharedStorageFees2D(prepared, options),
              layout = withSharedReadbackLayout2D(fees, {
                rowPitch: reserve ? 4 * width : 0,
                staging: reserve ? fees.colorBytes : 0,
                output: reserve ? fees.colorBytes : 0
              });
            if (
              width > limits.texture ||
              height > limits.texture ||
              width > limits.viewportWidth ||
              height > limits.viewportHeight
            )
              throw glFailure('WEBGL2_CONTEXT_LIMIT');
            const projectionPlan = {
              views: frame.pages.map((page, index) => {
                const image = page.compressedSource ?? page.source;
                const levels = prepared.pageLevels?.[index] ?? 1;
                return {
                  image,
                  region: { x: 0, y: 0, width: image.width, height: image.height },
                  byteLength:
                    levels === 1 ? image.byteLength : sharedPageChainBytes2D(image.width, image.height, levels),
                  levels,
                  encoding: page.encoding ?? ('page' as const)
                };
              }),
              commandViews: [],
              projectionBytes: prepared.pageBytes,
              scratchBytes: 0
            };
            if (projectionPlan.views.some(({ image }) => image.width > limits.texture || image.height > limits.texture))
              throw glFailure('WEBGL2_CONTEXT_LIMIT');
            const storage: SharedSubmissionStorage2D = { ...layout, projectionPlan };
            checkSharedCapacity2D(storage, this.snapshot());
            const packed = packSharedDraws2D(prepared, false);
            this.active();
            const sampled = packed.map(draw =>
              'barrier' in draw || !draw.vertexCount ? undefined : draw.prepared.pageIndex
            );
            if (prepared.shading) sampled.push(...this.shading!.pages(prepared, packed));
            const needs = sharedPageNeeds2D(storage, sampled);
            if (!staging && !layerWrite && !ticket && this.preparation.holds(needs, this.largeFrameWait))
              throw glFailure('WEBGL2_BACKPRESSURE');
            this.preparation.finish(needs);
            const pagePlan = this.residency.plan(needs);
            this.preparation.refresh(needs, pagePlan);
            const timingNative = pagePlan.made.size ? this.native : undefined,
              started = timingNative?.startTiming();
            let pages: ReturnType<typeof materializeSharedPages2D>;
            try {
              pages = materializeSharedPages2D(storage, pagePlan.made, this.resourceCpu);
            } finally {
              timingNative?.finishTiming('texture-prepare', started);
            }
            materialized = pages.canonicalBytes;
            this.active();
            for (const { index, cause } of pages.unread) {
              this.residency.unread(pagePlan, index);
              this.reportFrame('WEBGL2_IMAGE_UNREADABLE', cause, staging ? null : this.serial + 1);
            }
            // A staged frame writes its rows after later frames are prepared, so it is given batches of its own.
            batch = prepareSharedBatches2D(
              packed,
              options.maxUploadBytes,
              this.scratch,
              staging ? undefined : prepared.retention,
              options.pageBatching === 'single-page' ? 1 : SHARED_BATCH_PAGES_2D
            );
            this.active();
            const arena = planSharedWebGL2Arenas(
              batch.draws,
              limits.alignment,
              batch.draws.some(draw => draw.regionWindow >= 0) ? packSharedRegions2D(frame) : undefined
            );
            checkSharedWebGL2ArenaCapacity(arena, this.arenaOwner());
            const shading = prepared.shading && this.shading!.plan(prepared, arena);
            if (repeat) repeat(this.retention, frame, options, { storage, arena, batch });
            return { storage, arena, batch, ...pages, ticket, pagePlan, layerWrite, layerReads, shading };
          },
          failure => {
            owned = failure;
          }
        );
      } catch (cause) {
        if (staging) this.stageLife(staging.token);
        if (this.state !== 'active') throw this.stateError();
        if (isGLFailure(cause)) throw cause;
        if (cause === owned) {
          if (cause instanceof SharedPreparationError)
            throw glFailure(
              cause.reason === 'profile'
                ? 'WEBGL2_FRAME_PROFILE_UNSUPPORTED'
                : cause.reason === 'budget'
                  ? 'WEBGL2_FRAME_BUDGET'
                  : cause.reason === 'precision'
                    ? 'WEBGL2_PRECISION_UNSUPPORTED'
                    : 'WEBGL2_FRAME_INVALID',
              cause
            );
          if (cause instanceof SharedStorageError2D)
            throw glFailure(
              cause.reason === 'device'
                ? 'WEBGL2_CONTEXT_LIMIT'
                : cause.reason === 'backpressure'
                  ? 'WEBGL2_BACKPRESSURE'
                  : cause.reason === 'serial'
                    ? 'WEBGL2_SERIAL_EXHAUSTED'
                    : 'WEBGL2_FRAME_BUDGET',
              cause,
              cause.details
            );
          if (cause instanceof GeometryPreparationError) throw glFailure('WEBGL2_GEOMETRY_RANGE', cause);
        }
        throw glFailure('WEBGL2_FRAME_INVALID', cause);
      }
      return staging ? this.admitUpload(admitted, staging) : this.submit(admitted);
    } finally {
      if (!batch?.transferred) this.resourceCpu.canonicalBytes -= materialized;
      if (batch && !batch.transferred) this.scratch.release(batch);
      this.sweepLayers();
      this.phase = undefined;
      this.busy = false;
      this.retireLost();
      this.answerWaitingCall();
      this.turns.drawn();
      this.cpu.resolve();
    }
  }
  private planRecord(p: PreparedRecord): {
    charge: SharedWebGL2ArenaPlan;
    requests: KeyedRetentionRequest<Request>[];
    plan: LedgerPlan<Request, GLNativeOwner>;
    layout: RecordLayout;
  } {
    const { width, height, effects } = p.storage.prepared;
    const requests: KeyedRetentionRequest<Request>[] = [];
    const add = (role: Request['role'], byteLength: number, width = 0, height = 0): number => {
      const id = requests.length;
      const request = Object.freeze({ id, role, byteLength, width, height });
      requests.push({ request, key: role + ':' + byteLength + ':' + request.width + ':' + request.height });
      return id;
    };
    const vertex = p.arena.vertexBytes ? add('vertex', p.arena.vertexBytes) : -1,
      uniform = p.arena.uniformBytes ? add('uniform', p.arena.uniformBytes) : -1,
      color = p.layerWrite ? -1 : add('color', p.storage.colorBytes, width, height);
    const regions = p.arena.regionTable ? add('uniform', p.arena.regionTable.bytes) : -1,
      shaders = p.shading ? add('uniform', p.shading.bytes) : -1;
    // Siblings share a source and scratch by extent. Their screen origins belong to the draws, not the pool key.
    const effectTargets: number[] = [];
    for (const { width, height } of effects.levels) {
      const bytes = 4 * width * height;
      effectTargets.push(add('color', bytes, width, height), add('color', bytes, width, height));
    }
    const effectUniforms = effects.groups.map(group => add('uniform', group.uniform.byteLength));
    // The first cache hit needs a six-vertex quad. Allocate its tiny buffers with the first real bake,
    // using ordinary checked retention leases. The next draw can reuse them without an allocation stall.
    let charge = p.arena;
    if (this.warmQuad && p.layerWrite?.target) {
      charge = this.warmQuad(p.arena, this.limits!.alignment, add);
      this.warmQuad = undefined;
    }
    const plan = this.pool.plan(requests);
    this.active();
    checkSharedCapacity2D(p.storage, this.snapshot());
    checkSharedWebGL2ArenaCapacity(charge, this.arenaOwner());
    if (!this.residency.isCurrent(p.pagePlan)) throw glFailure('WEBGL2_FRAME_INVALID');
    return {
      requests,
      plan,
      charge,
      layout: { vertex, uniform, regions, shaders, color, effectTargets, effectUniforms, pageTextures: new Map() }
    };
  }
  private stageLife(token: object): void {
    this.active();
    if (token !== this.token) throw glFailure('WEBGL2_UPLOAD_STALE');
  }
  private signalRead<T>(token: object, read: () => T): T {
    let value: T;
    try {
      value = read();
    } catch (cause) {
      this.stageLife(token);
      throw glFailure('WEBGL2_UPLOAD_OPTIONS_INVALID', cause);
    }
    this.stageLife(token);
    return value;
  }
  private captureSignal(options: SharedFrameUploadOptions | undefined, token: object): UploadSignal | undefined {
    if (options === undefined) return undefined;
    if (typeof options !== 'object' || options === null) throw glFailure('WEBGL2_UPLOAD_OPTIONS_INVALID');
    const source = this.signalRead(token, () => options.signal);
    if (source === undefined) return undefined;
    if (typeof source !== 'object' || source === null) throw glFailure('WEBGL2_UPLOAD_OPTIONS_INVALID');
    const aborted = this.signalRead(token, () => source.aborted);
    if (typeof aborted !== 'boolean') throw glFailure('WEBGL2_UPLOAD_OPTIONS_INVALID');
    if (aborted) throw this.abortFailure(source, token);
    const add = this.signalRead(token, () => source.addEventListener),
      remove = this.signalRead(token, () => source.removeEventListener);
    if (typeof add !== 'function' || typeof remove !== 'function') throw glFailure('WEBGL2_UPLOAD_OPTIONS_INVALID');
    const captured: UploadSignal = {
      source,
      add,
      remove,
      token,
      listener: () => undefined,
      subscribed: false,
      aborted: false,
      failure: undefined,
      control: undefined
    };
    captured.listener = () => {
      if (captured.subscribed && captured.control && !captured.control.revoked) this.observeAbort(captured);
    };
    return captured;
  }
  private abortFailure(source: CancellationSignal, token: object): Error {
    try {
      const reason = source.reason;
      this.stageLife(token);
      return glFailure('WEBGL2_UPLOAD_ABORTED', reason);
    } catch (cause) {
      this.stageLife(token);
      return glFailure('WEBGL2_UPLOAD_OPTIONS_INVALID', cause);
    }
  }
  private observeAbort(signal: UploadSignal): void {
    const control = signal.control;
    if (signal.aborted || control?.revoked || control?.transferred || control?.phase === 'retired') return;
    // Latch before a reason getter can recursively deliver another abort.
    signal.aborted = true;
    if (control) control.revoked = true;
    const ownsSection = !this.busy;
    if (ownsSection) {
      this.busy = true;
      this.cpu = deferred<void>();
      this.phase = 'poll';
    }
    try {
      let error: Error;
      try {
        error = this.abortFailure(signal.source, signal.token);
      } catch (terminal) {
        error = terminal as Error;
      }
      signal.failure = error;
      if (control) this.revokeUpload(control, error);
    } finally {
      if (ownsSection) {
        this.phase = undefined;
        this.busy = false;
        this.retireLost();
        this.cpu.resolve();
        this.schedulePump();
      }
    }
  }
  private removeUploadSignal(control: UploadControl): void {
    const signal = control.signal;
    if (!signal?.subscribed) return;
    signal.subscribed = false;
    try {
      invoke(signal.remove, signal.source, ['abort', signal.listener]);
    } catch (cause) {
      let error: Error;
      try {
        this.stageLife(control.token);
        error = glFailure('WEBGL2_UPLOAD_OPTIONS_INVALID', cause);
      } catch (terminal) {
        error = terminal as Error;
      }
      control.failure ??= error;
      if (control.record) control.record.failure ??= error;
      control.ready.reject(error);
    }
  }
  private clearUploadAdmission(control: UploadControl): void {
    if (control.timer !== undefined) {
      const timer = control.timer;
      control.timer = undefined;
      cancel(timer);
    }
    this.removeUploadSignal(control);
  }
  private revokeUpload(control: UploadControl, error: Error): void {
    if (control.transferred || control.phase === 'retired') return;
    const ownsSection = !this.busy;
    if (ownsSection) {
      this.busy = true;
      this.cpu = deferred<void>();
      this.phase = 'poll';
    }
    try {
      control.revoked = true;
      control.failure ??= error;
      const record = control.record;
      if (record) record.failure ??= control.failure;
      control.ready.reject(control.failure);
      this.clearUploadAdmission(control);
      // A running native section always installs its original proof in finally.
      if (record && ownsSection && !record.sync) this.retire(record);
      else this.schedulePump();
    } finally {
      if (ownsSection) {
        this.phase = undefined;
        this.busy = false;
        this.retireLost();
        this.cpu.resolve();
        this.schedulePump();
      }
    }
  }
  private revokeUploads(error: Error): void {
    // Revoke every publication before the first external listener removal.
    const controls = [...this.records].flatMap(record =>
      !record.retired && record.upload && !record.upload.control.transferred ? [record.upload.control] : []
    );
    for (const control of controls) {
      control.revoked = true;
      control.failure ??= error;
      control.record!.failure ??= control.failure;
      control.ready.reject(control.failure);
    }
    for (const control of controls) this.revokeUpload(control, error);
  }
  private admitUpload(p: PreparedRecord, input: StageInput): SharedFrameUpload {
    this.stageLife(input.token);
    const { requests, plan, layout, charge } = this.planRecord(p),
      native = this.native!;
    const control: UploadControl = {
      token: input.token,
      generation: this.generation,
      frameId: p.storage.prepared.frame.frameId,
      end: input.end,
      ready: deferred<SharedFrameUploadReady>(),
      record: undefined,
      signal: input.signal,
      timer: undefined,
      phase: 'admitted',
      transferred: false,
      revoked: false,
      failure: undefined
    };
    const record: Record2D = {
      serial: 0,
      generation: this.generation,
      storage: p.storage,
      vertexArenaBytes: charge.vertexBytes,
      uniformArenaBytes: charge.uniformBytes,
      canonicalBytes: p.canonicalBytes,
      reservedPageBytes: reservedPages(p.pagePlan),
      projections: p.projections,
      done: deferred<void>(),
      leases: [],
      pagePlan: p.pagePlan,
      pageVictims: [],
      shading: p.shading,
      native,
      pool: this.pool,
      rawOwners: [],
      readback: undefined,
      ticket: undefined,
      pbo: undefined,
      sync: undefined,
      failure: undefined,
      retired: false,
      wait: this.fenceWait(),
      created: 0,
      asking: true,
      settled: false,
      late: undefined
    };
    record.upload = {
      control,
      requests,
      plan,
      layout,
      arena: p.arena,
      batch: p.batch,
      writes: [],
      claimed: false,
      allocated: false,
      writeIndex: 0
    };
    control.record = record;
    this.records.add(record);
    p.batch.transferred = true;
    this.reservePageDiagnostics(record);
    try {
      const signal = input.signal;
      if (signal) {
        signal.control = control;
        signal.subscribed = true;
        try {
          invoke(signal.add, signal.source, ['abort', signal.listener, { once: true }]);
        } catch (cause) {
          this.stageLife(input.token);
          throw signal.failure ?? glFailure('WEBGL2_UPLOAD_OPTIONS_INVALID', cause);
        }
        this.stageLife(input.token);
        if (signal.failure) throw signal.failure;
        const aborted = this.signalRead(input.token, () => signal.source.aborted);
        if (typeof aborted !== 'boolean') throw glFailure('WEBGL2_UPLOAD_OPTIONS_INVALID');
        if (aborted) this.observeAbort(signal);
        this.stageLife(input.token);
        if (signal.failure) throw signal.failure;
      }
      if (clock() >= control.end) throw glFailure('WEBGL2_UPLOAD_EXPIRED');
      if (control.failure) throw control.failure;
      record.pool.claim(plan);
      record.upload.claimed = true;
      for (const lease of plan.leases) record.leases[lease.requestId] = lease;
      // Every page the frame draws from is held before any victim is cleaned.
      this.beginPages(record);
      const owner = this;
      const handle = Object.freeze({
        ready: control.ready.promise,
        submit(this: unknown): SharedFrameSubmission {
          if (this !== handle) throw glFailure('WEBGL2_UPLOAD_INVALID');
          return owner.submitUpload(control);
        },
        dispose(this: unknown): void {
          if (this !== handle) throw glFailure('WEBGL2_UPLOAD_INVALID');
          owner.revokeUpload(control, glFailure('WEBGL2_UPLOAD_DISPOSED'));
        }
      }) as unknown as SharedFrameUpload;
      control.timer = schedule(
        () => this.revokeUpload(control, glFailure('WEBGL2_UPLOAD_EXPIRED')),
        Math.max(0, control.end - clock())
      );
      this.schedulePump();
      return handle;
    } catch (cause) {
      let error: Error;
      try {
        this.stageLife(input.token);
        error = control.failure ?? (isGLFailure(cause) ? cause : glFailure('WEBGL2_UPLOAD_OPTIONS_INVALID', cause));
      } catch (terminal) {
        error = terminal as Error;
      }
      this.revokeUpload(control, error);
      this.retire(record);
      throw error;
    }
  }
  /**
   * Whether a frame asks for errors while it is submitted, so that one is refused before it reaches the canvas: when
   * it made a native object, gave the canvas a new size, writes a legacy layer or is read back. A private target
   * never reaches the canvas before its fence. Storage and framebuffer qualification are still checked immediately.
   * Its draw joins the existing pending error check before the revision can be published or sampled.
   */
  private asks(record: Record2D): boolean {
    if (record.layerWrite) return !record.layerWrite.target;
    return (record.asking ||=
      record.ticket !== undefined || (record.created !== undefined && record.native.created !== record.created));
  }
  /** GL does not say which frame raised an error, so every frame that has not asked yet fails with the one found. */
  private failUnasked(failure: unknown): void {
    for (const record of this.records)
      if (record.sync && record.serial && !record.retired && !this.asks(record)) record.failure ??= failure;
  }
  /**
   * Asks for the errors of the frames that have not asked, before a question about something else would find them.
   * What it finds is kept for their fences. Whether it asked and there was none; not `again` when it asked already.
   */
  private settle(native: GLNativeSession, again = true): boolean {
    const frames = [...this.records].filter(
      record =>
        record.native === native &&
        record.sync &&
        record.serial &&
        !record.retired &&
        !record.failure &&
        !record.late &&
        !this.asks(record)
    );
    if (!frames.some(({ settled }) => again || !settled)) return false;
    try {
      native.check();
    } catch (cause) {
      if (!isGLFailure(cause) || cause.code === 'WEBGL2_CONTEXT_LOST') throw cause;
      for (const record of frames) record.late = cause;
      return false;
    }
    for (const record of frames) record.settled = true;
    return true;
  }
  /** Both direct and staged submissions allocate exactly the storage described by the lease key. */
  private allocateRequests(record: Record2D, requests: readonly KeyedRetentionRequest<Request>[]): boolean {
    const native = record.native,
      gl = native.gl;
    let created = false;
    for (const entry of requests) {
      const { request } = entry;
      if (record.leases[request.id]) continue;
      created = true;
      const owner = native.create(request.role === 'color' ? 'Texture' : 'Buffer', request.byteLength);
      const lease = record.pool.registerCreated(entry, owner);
      record.leases[request.id] = lease;
      owner.accounting = 'retention';
      if (request.role === 'color') native.texture(owner, request.width, request.height, true);
      else {
        const target = request.role === 'vertex' ? gl.ARRAY_BUFFER : gl.UNIFORM_BUFFER;
        gl.bindBuffer(target, owner.value as WebGLBuffer);
        gl.bufferData(target, request.byteLength, gl.DYNAMIC_DRAW);
      }
    }
    // Asked before the pages are made, so that what is found there is a page's.
    // Private targets finish allocating their own color texture immediately below.
    // Include the quad buffers in that same check, still before any page writes.
    if (created && record.layerWrite?.target) return true;
    if (created) native.check();
    return false;
  }
  /** Holds the pages the frame draws from, and lets go of those that make room for what it makes. */
  private beginPages(record: Record2D): void {
    this.residency.begin(record.pagePlan);
    record.pageVictims = record.pagePlan.victims;
    this.resourceTotal('readyCapacityEvictions', record.pageVictims.length);
    this.sampleResourceImages();
  }
  private deletePages(native: GLNativeSession, entries: readonly PageEntry[]): void {
    for (const entry of entries) {
      if (entry.resource === undefined) continue;
      if (native.cleanup(entry.resource.native)) this.residency.deleted(entry);
      else this.unsafe = true;
    }
  }
  private deletePageVictims(record: Record2D): void {
    const victims = record.pageVictims;
    record.pageVictims = [];
    this.deletePages(record.native, victims);
  }
  /** Settles what the frame held of the residence, once. */
  private finishPages(record: Record2D, kept: boolean): void {
    this.deletePageVictims(record);
    this.deletePages(record.native, this.residency.finish(record.pagePlan, kept));
    this.sampleResourceImages();
  }
  /** Promises the bytes of a page that is made again, or takes back what it is not made with. */
  private reservePage(record: Record2D, bytes: number): void {
    record.reservedPageBytes += bytes;
    this.resourceNative.reservedPageBytes += bytes;
  }
  /** Makes the texture of one page, with room for what it holds and nothing written. */
  private makePage(record: Record2D, index: number, entry: PageEntry): void {
    const native = record.native,
      gl = native.gl,
      { image, levels = 1, encoding } = record.storage.projectionPlan.views[index]!,
      {
        width,
        height,
        levels: kept
      } = entry.grade === 'half' ? sharedHalfPage2D(image, levels)! : { ...sizeOf(image), levels },
      owner = native.create('Texture', entry.bytes, undefined, record);
    this.residency.allocated(record.pagePlan, entry, {
      native: owner,
      white: whitePixel(image, record.projections[index]!),
      levels: kept,
      minFilter: kept > 1 ? gl.NEAREST_MIPMAP_NEAREST : gl.NEAREST,
      magFilter: gl.NEAREST,
      wrapS: gl.CLAMP_TO_EDGE,
      wrapT: gl.CLAMP_TO_EDGE
    });
    if (image.format === 'rgba8unorm') native.texture(owner, width, height, encoding === 'data' ? 'data' : false, kept);
    else native.texture(owner, width, height, false, 1, image.format);
  }
  private unmakePage(record: Record2D, entry: PageEntry): void {
    const owner = entry.resource?.native;
    if (owner === undefined) return;
    if (!record.native.cleanup(owner)) {
      this.unsafe = true;
      throw glFailure('WEBGL2_CLOSE_UNSAFE', record.native.cleanupFailure?.cause);
    }
    this.residency.withdrawn(record.pagePlan, entry);
    this.reservePage(record, entry.bytes);
  }
  /**
   * Makes the textures of the pages the frame uploads. When the device has no room for them all, every page and
   * buffer not in use goes, and they are made again one by one, the smallest first; one there is still no room for is
   * made at half its size, and then left out. The frame is drawn without it.
   */
  private makePages(record: Record2D, layout: RecordLayout): void {
    const { native, pagePlan } = record;
    this.deletePageVictims(record);
    if (this.unsafe) throw glFailure('WEBGL2_CLOSE_UNSAFE');
    // An earlier frame that ran out of memory says nothing of these.
    if (pagePlan.made.size > 0) this.settle(native, false);
    for (const [index, entry] of pagePlan.made) this.makePage(record, index, entry);
    if (pagePlan.made.size > 0 && !native.hasRoom()) {
      this.releaseIdle(native);
      const order = [...pagePlan.made].sort((a, b) => a[1].bytes - b[1].bytes);
      for (const [, entry] of order) this.unmakePage(record, entry);
      let short = false;
      for (const [index, entry] of order)
        for (;;) {
          this.makePage(record, index, entry);
          if (native.hasRoom()) break;
          short = true;
          this.unmakePage(record, entry);
          const bytes = entry.bytes,
            verdict = this.residency.refuse(pagePlan, index);
          this.reservePage(record, (verdict === 'half' ? entry.bytes : 0) - bytes);
          if (verdict !== 'half') break;
        }
      if (short) this.reportFrame('WEBGL2_OUT_OF_MEMORY', undefined, record.serial || null);
    }
    for (const [index, entry] of pagePlan.hits) layout.pageTextures.set(index, entry.resource!);
    for (const [index, entry] of pagePlan.made) layout.pageTextures.set(index, entry.resource!);
    for (const index of pagePlan.missing) layout.pageTextures.set(index, this.readBlankPage(native));
    if (record.layerWrite)
      record.layerWrite.short =
        pagePlan.missing.size > 0 ||
        (record.layerWrite.target === true &&
          [...pagePlan.hits.values(), ...pagePlan.made.values()].some(entry => entry.grade === 'half'));
  }
  private readBlankPage(native: GLNativeSession): Page {
    if (this.blankPage) return this.blankPage;
    const { gl, recordOwners } = native;
    // It outlives the frame that asks for it first.
    native.recordOwners = undefined;
    try {
      const owner = native.create('Texture', 4);
      native.texture(owner, 1, 1, false, 1);
      return (this.blankPage = {
        native: owner,
        white: false,
        levels: 1,
        minFilter: gl.NEAREST,
        magFilter: gl.NEAREST,
        wrapS: gl.CLAMP_TO_EDGE,
        wrapT: gl.CLAMP_TO_EDGE
      });
    } finally {
      native.recordOwners = recordOwners;
    }
  }
  /** The levels a page this frame makes is written with. */
  private pageWrites(record: Record2D): UploadWrite[] {
    const writes: UploadWrite[] = [];
    for (const [index, entry] of record.pagePlan.made) {
      const { image, levels = 1 } = record.storage.projectionPlan.views[index]!,
        page = entry.resource!;
      let pixels = record.projections[index]!,
        size: { readonly width: number; readonly height: number; readonly levels: number } = {
          ...sizeOf(image),
          levels
        };
      if (image.format !== 'rgba8unorm') {
        // A compressed page is its one level of blocks, written in rows of blocks, at most 4 MiB a call.
        writes.push(blockWrite(page, image, pixels, record.native.pageFormat(image.format)));
        continue;
      }
      if (entry.grade === 'half') {
        pixels = halveSharedPagePixels(pixels, image.width, image.height, levels);
        size = sharedHalfPage2D(image, levels)!;
      }
      for (const [level, { width, height, offset }] of sharedPageLevelLayout2D(
        size.width,
        size.height,
        size.levels
      ).entries())
        writes.push({
          kind: 'page',
          page,
          pixels: pixels.subarray(offset, offset + 4 * width * height),
          row: 0,
          level,
          width,
          height
        });
    }
    return writes;
  }
  /** Tells of a frame drawn with less than it asked for, or not at all, after which the Host goes on. */
  private reportFrame(
    code: 'WEBGL2_OUT_OF_MEMORY' | 'WEBGL2_IMAGE_UNREADABLE' | 'FRAME_SHADER_BUDGET',
    cause: unknown,
    serial: number | null
  ): void {
    this.report(Object.freeze({ code, cause, phase: 'frame', serial, generation: this.generation }));
  }
  /** Deletes every page, buffer and target no frame uses. Returns whether there was one. */
  private releaseIdle(native: GLNativeSession): boolean {
    const pages = this.residency.relieve(),
      handles = this.pool.detachIdleForClose();
    this.resourceTotal('readyCapacityEvictions', pages.length);
    this.deletePages(native, pages);
    for (const handle of handles) this.disposeHandle(handle, native, this.pool);
    this.shading?.releaseScreens();
    return pages.length + handles.length > 0;
  }
  public prepareSharedImages(
    images: readonly (ImageData2D | CompressedImageData2D)[],
    options: SharedImagePreparation = {}
  ): Promise<boolean> {
    if (!arePageImages(images)) throw glFailure('WEBGL2_OPTIONS_INVALID', new TypeError('Images to prepare'));
    return this.preparation.add(images, options.mipmaps === true, options.ahead === true);
  }
  public getTextureStatus(): SharedTextureStatus {
    return this.preparation.status(this.snapshot().pendingColorBytes, this.pool.getStatus().idleBytes);
  }
  public holdLargeFrames(waitMs: number): void {
    this.largeFrameWait = waitMs > 0 ? waitMs : 0;
  }
  private preparationHost(): PreparationHost {
    return {
      state: () =>
        this.state === 'active' && !this.unsafe
          ? 'active'
          : ['new', 'starting', 'lost', 'restoring'].includes(this.state)
            ? 'waiting'
            : 'ended',
      isBusy: () => this.busy,
      isHidden: () => this.surface.ownerDocument?.visibilityState === 'hidden',
      turn: work => {
        const native = this.native!;
        this.busy = true;
        this.cpu = deferred<void>();
        this.phase = 'poll';
        try {
          // An error of a frame would be taken for one of the pages written now, or want of memory for theirs.
          this.settle(native, false);
          work();
        } catch (cause) {
          if (!native.invalidated && this.state === 'active') {
            const failure = this.note(
              isGLFailure(cause) ? (cause.code as WebGL2HostErrorCode) : 'WEBGL2_RENDER_FAILED',
              isGLFailure(cause) ? cause.cause : cause,
              'frame'
            );
            this.state = 'failed';
            this.revokeUploads(failure);
          }
        } finally {
          this.phase = undefined;
          this.busy = false;
          this.retireLost();
          this.answerWaitingCall();
          this.sampleResourceImages();
          this.cpu.resolve();
        }
      },
      later: (run, ms) => {
        const id = schedule(run, ms);
        return () => cancel(id);
      }
    };
  }
  private preparationPort(): PagePreparationPort2D<Page> {
    return {
      accepts: image => {
        const edge = this.limits?.texture ?? 0;
        return (
          image.width <= edge &&
          image.height <= edge &&
          (image.format === 'rgba8unorm' || this.pageFormats.includes(image.format))
        );
      },
      begin: () => this.native!.reset(1, 1),
      make: (image, { width, height, levels }, bytes) => {
        const native = this.native!,
          { gl } = native;
        this.resourceNative.reservedPageBytes += bytes;
        const owner = native.create('Texture', bytes, undefined, { reservedPageBytes: bytes });
        if (image.format === 'rgba8unorm') native.texture(owner, width, height, false, levels);
        else native.texture(owner, width, height, false, 1, image.format);
        if (!native.hasRoom()) {
          if (!native.cleanup(owner)) this.unsafe = true;
          return undefined;
        }
        return {
          resource: {
            native: owner,
            white: false,
            levels,
            minFilter: levels > 1 ? gl.NEAREST_MIPMAP_NEAREST : gl.NEAREST,
            magFilter: gl.NEAREST,
            wrapS: gl.CLAMP_TO_EDGE,
            wrapT: gl.CLAMP_TO_EDGE
          }
        };
      },
      write: (page, image, { level, width, x, y, height, data }) => {
        const { gl } = this.native!;
        gl.bindTexture(gl.TEXTURE_2D, page.native.value as WebGLTexture);
        if (image.format === 'rgba8unorm')
          gl.texSubImage2D(gl.TEXTURE_2D, level, x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
        else
          gl.compressedTexSubImage2D(
            gl.TEXTURE_2D,
            level,
            0,
            y,
            width,
            height,
            this.native!.pageFormat(image.format),
            data
          );
      },
      settled: () => this.native!.hasRoom(),
      remove: entry => this.deletePages(this.native!, [entry]),
      wake: () => this.turns.schedule()
    };
  }
  private answerWaitingCall(): void {
    const call = this.memoryCall;
    if (call === undefined) return;
    this.memoryCall = undefined;
    this.answerMemory(call);
  }
  /** Gives back what nothing has drawn lately, when the system wants memory or the page goes out of view. */
  private answerMemory(call: MemoryCall): void {
    if (this.busy) {
      this.memoryCall = strongerCall(this.memoryCall, call);
      return;
    }
    const { native } = this;
    if (this.state !== 'active' || this.unsafe || !native || native.invalidated) return;
    if (call === 'critical') this.turns.pause();
    const pages = this.residency.shrink(call !== 'hidden');
    this.resourceTotal('readyCapacityEvictions', pages.length);
    this.deletePages(native, pages);
    if (call !== 'moderate') {
      for (const handle of this.pool.detachIdleForClose()) this.disposeHandle(handle, native, this.pool);
      this.shading?.releaseScreens();
    }
    this.sampleResourceImages();
  }
  /**
   * Whether a frame failed because the device has no memory for it. The frame is not drawn, and the Host goes on:
   * what nothing uses is deleted, and when there was nothing, or it has not helped, the largest pages of the frame
   * are smaller in the next.
   */
  private ranOutOfMemory(record: Record2D, cause: unknown): boolean {
    const { native } = record;
    if (this.state !== 'active' || this.unsafe || native.invalidated || !native.isOutOfMemory(cause)) return false;
    if (record.failure) return true;
    record.failure = glFailure('WEBGL2_OUT_OF_MEMORY', isGLFailure(cause) ? cause.cause : cause);
    this.reportFrame('WEBGL2_OUT_OF_MEMORY', undefined, record.serial || null);
    const again = this.residency.wasRelieved(record.pagePlan),
      released = this.releaseIdle(native);
    // A frame still being drawn gives its room back; one that failed as this did gave it already.
    if (again || (!released && ![...this.records].some(other => other !== record && !other.failure)))
      this.residency.refuseLargest(record.pagePlan);
    this.finishPages(record, false);
    return true;
  }
  /** Reads a page held at half its size, or left out, as what it is. */
  private substituteRegions({ storage, pagePlan }: Record2D, { regionTable }: SharedWebGL2ArenaPlan): void {
    // The windows are parts of the one table packed for this frame, from its start.
    if (regionTable)
      substituteSharedRegions2D(new Uint32Array(regionTable.windows[0]!.data.buffer), storage.prepared.frame, pagePlan);
  }
  private allocateUpload(record: Record2D): void {
    const work = record.upload!,
      native = record.native,
      gl = native.gl;
    for (const victim of work.plan.victims) this.disposeHandle(victim, native, record.pool);
    if (this.unsafe) throw glFailure('WEBGL2_CLOSE_UNSAFE');
    this.allocateRequests(record, work.requests);
    this.makePages(record, work.layout);
    this.substituteRegions(record, work.arena);
    work.writes.push(...this.pageWrites(record));
    const buffer = (
      target: number,
      lease: number,
      offset: number,
      data: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer> | Uint8Array<ArrayBuffer>,
      unit: number
    ): void => {
      if (data.byteLength) work.writes.push({ kind: 'buffer', target, lease, offset, data, unit, cursor: 0 });
    };
    // Each buffer is one write of everything it holds, copied into one block first; chunks split it by whole rows.
    const { vertex, uniform, regions, shaders } = work.layout,
      moved = record.shading?.moved;
    if (vertex >= 0) buffer(gl.ARRAY_BUFFER, vertex, 0, moved?.rows ?? packSharedWebGL2Vertices(work.arena), 52);
    if (uniform >= 0) buffer(gl.UNIFORM_BUFFER, uniform, 0, moved?.blocks ?? packSharedWebGL2Uniforms(work.arena), 16);
    if (shaders >= 0) buffer(gl.UNIFORM_BUFFER, shaders, 0, record.storage.prepared.shading!.table, 16);
    if (regions >= 0) buffer(gl.UNIFORM_BUFFER, regions, 0, packSharedWebGL2RegionTable(work.arena.regionTable!), 16);
    for (let i = 0; i < record.storage.prepared.effects.groups.length; i++)
      buffer(
        gl.UNIFORM_BUFFER,
        work.layout.effectUniforms[i]!,
        0,
        record.storage.prepared.effects.groups[i]!.uniform,
        16
      );
    work.allocated = true;
  }
  private uploadChunk(record: Record2D): void {
    const work = record.upload!,
      control = work.control,
      native = record.native,
      gl = native.gl;
    if (control.revoked) {
      this.retire(record);
      return;
    }
    this.phase = 'upload';
    this.uploading = record;
    native.recordOwners = record.rawOwners;
    control.phase = 'uploading';
    let issued = false;
    try {
      this.stageLife(control.token);
      if (clock() >= control.end) {
        this.revokeUpload(control, glFailure('WEBGL2_UPLOAD_EXPIRED'));
        throw control.failure;
      }
      issued = true;
      native.reset(record.storage.prepared.width, record.storage.prepared.height);
      if (!work.allocated) this.allocateUpload(record);
      let remaining = 4194304;
      while (work.writeIndex < work.writes.length) {
        const write = work.writes[work.writeIndex]!;
        if (write.kind === 'page') {
          const stride = write.width * 4;
          if (stride > 4194304) throw glFailure('WEBGL2_FRAME_BUDGET');
          const rows = Math.min(write.height - write.row, Math.floor(remaining / stride));
          if (rows === 0) break;
          gl.bindTexture(gl.TEXTURE_2D, write.page.native.value as WebGLTexture);
          const bytes = rows * stride,
            offset = write.row * stride;
          gl.texSubImage2D(
            gl.TEXTURE_2D,
            write.level,
            0,
            write.row,
            write.width,
            rows,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            write.pixels.subarray(offset, offset + bytes)
          );
          write.row += rows;
          remaining -= bytes;
          if (write.row === write.height) work.writeIndex++;
        } else if (write.kind === 'blocks') {
          // Whole rows of blocks, as whole rows of pixels above.
          const bytes = writeBlockRows(gl, write, remaining);
          if (bytes === 0) break;
          remaining -= bytes;
          if (write.row === write.rows) work.writeIndex++;
        } else {
          const bytes = Math.min(write.data.byteLength - write.cursor, Math.floor(remaining / write.unit) * write.unit);
          if (bytes === 0) break;
          gl.bindBuffer(write.target, record.leases[write.lease]!.handle.resource.value as WebGLBuffer);
          const view = new Uint8Array(write.data.buffer, write.data.byteOffset + write.cursor, bytes);
          gl.bufferSubData(write.target, write.offset + write.cursor, view);
          write.cursor += bytes;
          remaining -= bytes;
          if (write.cursor === write.data.byteLength) work.writeIndex++;
        }
        if (clock() >= control.end) {
          this.revokeUpload(control, glFailure('WEBGL2_UPLOAD_EXPIRED'));
          throw control.failure;
        }
      }
      native.check();
    } catch (cause) {
      if (!record.failure && this.ranOutOfMemory(record, cause)) this.revokeUpload(control, record.failure as Error);
      if (!record.failure) {
        const error = this.note(
          isGLFailure(cause) ? (cause.code as WebGL2HostErrorCode) : 'WEBGL2_RENDER_FAILED',
          isGLFailure(cause) ? cause.cause : cause,
          'frame'
        );
        record.failure = error;
        this.failUnasked(error);
        if (this.state === 'active') {
          this.state = 'failed';
          this.revokeUploads(error);
        } else this.revokeUpload(control, error);
      }
    } finally {
      // Even cancellation after a write needs the real original GL proof.
      this.uploading = undefined;
      this.phase = 'poll';
      try {
        if (issued) this.issueUploadFence(record);
        else if (record.failure) this.retire(record);
      } finally {
        native.recordOwners = undefined;
      }
    }
  }
  private issueUploadFence(record: Record2D): void {
    const native = record.native;
    if (!native.invalidated) {
      try {
        this.detachContainers(native);
        record.sync = native.create('Sync');
        record.wait = this.fenceWait();
        native.gl.flush();
        if (this.asks(record)) native.check();
        record.created = undefined;
      } catch (cause) {
        const short = record.sync !== undefined && this.ranOutOfMemory(record, cause);
        record.failure ??= this.note('WEBGL2_SYNC_FAILED', cause, 'frame', record.serial || null);
        if (!native.invalidated && !short) {
          this.unsafe = true;
          this.markUnknown(record);
          if (this.state === 'active') {
            this.state = 'failed';
            this.revokeUploads(record.failure as Error);
          }
        }
        if (record.upload && !record.upload.control.transferred)
          this.revokeUpload(record.upload.control, record.failure as Error);
      }
    }
    if (native.invalidated || !record.sync) this.retire(record);
  }
  private submitUpload(control: UploadControl): SharedFrameSubmission {
    this.stageLife(control.token);
    if (this.busy) throw glFailure('WEBGL2_REENTRANT');
    if (control.transferred) throw glFailure('WEBGL2_UPLOAD_USED');
    if (clock() >= control.end) this.revokeUpload(control, glFailure('WEBGL2_UPLOAD_EXPIRED'));
    if (control.failure) throw control.failure;
    if (control.phase !== 'ready' || !control.record) throw glFailure('WEBGL2_UPLOAD_NOT_READY');
    if (this.serial >= Number.MAX_SAFE_INTEGER) throw glFailure('WEBGL2_SERIAL_EXHAUSTED');
    const record = control.record,
      work = record.upload!,
      native = record.native;
    const submitted = native.startTiming();
    this.busy = true;
    this.cpu = deferred<void>();
    this.phase = 'render';
    try {
      this.generationGate(control.token);
      const ticket = this.ticket && !this.ticket.bound ? this.ticket : undefined;
      record.serial = ++this.serial;
      if (this.frameTiming) native.timingSerial = record.serial;
      record.ticket = ticket;
      if (ticket) ticket.bound = true;
      record.completion = deferred<void>();
      control.transferred = true;
      control.phase = 'submitted';
      this.clearUploadAdmission(control);
      native.recordOwners = record.rawOwners;
      let issued = false;
      try {
        // Removal is caller-owned code. Recheck before even reading or
        // resizing the visible target, and unwind unstarted transfer.
        this.stageLife(control.token);
        if (record.failure) throw record.failure;
        this.generationGate(control.token);
        issued = true;
        this.prepareSurface(record);
        this.drawRecord(record, work.layout, work.arena);
      } catch (cause) {
        const short = issued && this.ranOutOfMemory(record, cause);
        record.failure ??=
          !issued && isGLFailure(cause)
            ? cause
            : this.note(
                isGLFailure(cause) ? (cause.code as WebGL2HostErrorCode) : 'WEBGL2_RENDER_FAILED',
                isGLFailure(cause) ? cause.cause : cause,
                'frame',
                record.serial
              );
        this.failUnasked(record.failure);
        if (this.state === 'active' && !short && (issued || !isGLFailure(cause))) {
          this.state = 'failed';
          this.revokeUploads(record.failure as Error);
        }
      }
      this.phase = 'poll';
      if (issued) this.issueUploadFence(record);
      else this.retire(record);
      native.recordOwners = undefined;
      this.schedulePump();
      if (record.failure) {
        record.completion.reject(record.failure);
        throw record.failure;
      }
      return Object.freeze({
        generation: record.generation,
        frameId: control.frameId,
        serial: record.serial,
        completed: record.completion.promise
      });
    } finally {
      if (submitted !== undefined) {
        native.finishTiming('submit', submitted);
        native.timingSerial = null;
      }
      native.recordOwners = undefined;
      this.phase = undefined;
      this.busy = false;
      this.retireLost();
      this.cpu.resolve();
    }
  }
  private submit(p: PreparedRecord): undefined {
    const native = this.native!,
      gl = native.gl,
      { width, height } = p.storage.prepared;
    const { requests, plan, layout, charge } = this.planRecord(p),
      { vertex, uniform, regions, shaders } = layout,
      moved = p.shading?.moved;
    const record: Record2D = {
      serial: this.serial + 1,
      generation: this.generation,
      storage: p.storage,
      vertexArenaBytes: charge.vertexBytes,
      uniformArenaBytes: charge.uniformBytes,
      canonicalBytes: p.canonicalBytes,
      reservedPageBytes: reservedPages(p.pagePlan),
      projections: p.projections,
      done: deferred<void>(),
      leases: [],
      pagePlan: p.pagePlan,
      pageVictims: [],
      shading: p.shading,
      native,
      pool: this.pool,
      rawOwners: [],
      readback: undefined,
      ticket: p.ticket,
      pbo: undefined,
      sync: undefined,
      failure: undefined,
      retired: false,
      wait: this.fenceWait(),
      created: native.created,
      asking: false,
      settled: false,
      late: undefined
    };
    for (const lease of plan.leases) record.leases[lease.requestId] = lease;
    this.records.add(record);
    this.serial = record.serial;
    p.batch.transferred = true;
    this.reservePageDiagnostics(record);
    if (p.ticket) p.ticket.bound = true;
    if (p.layerWrite) {
      record.layerWrite = p.layerWrite;
      p.layerWrite.submitted = true;
    }
    if (p.layerReads) {
      record.layerReads = p.layerReads;
      for (const read of p.layerReads) read.revision.pins++;
    }
    native.recordOwners = record.rawOwners;
    const submitted = native.startTiming();
    if (submitted !== undefined) native.timingSerial = record.serial;
    try {
      this.pool.claim(plan);
      this.beginPages(record);
      for (const victim of plan.victims) this.disposeHandle(victim, native, this.pool);
      if (this.unsafe) throw glFailure('WEBGL2_CLOSE_UNSAFE');
      const unchecked = this.allocateRequests(record, requests);
      if (record.layerWrite) {
        const reused = this.layers.recycle(record.layerWrite);
        native.reset(width, height);
        if (!reused) {
          const owner = native.create('Texture', p.storage.colorBytes);
          const revision: LayerRevision = { native, owner, pins: 1, retained: false };
          record.layerWrite.revision = revision;
          this.layerBytes += owner.bytes;
          native.texture(owner, width, height, true);
        }
        // One allocation check for the private target and its buffers before making pages.
        if (!reused || unchecked) native.check();
      } else this.prepareSurface(record);
      this.makePages(record, layout);
      this.substituteRegions(record, p.arena);
      for (const write of this.pageWrites(record)) {
        if (write.kind === 'blocks') while (write.row < write.rows) writeBlockRows(gl, write, 4194304);
        else if (write.kind === 'page') {
          gl.bindTexture(gl.TEXTURE_2D, write.page.native.value as WebGLTexture);
          gl.texSubImage2D(
            gl.TEXTURE_2D,
            write.level,
            0,
            0,
            write.width,
            write.height,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            write.pixels
          );
        }
      }
      // One upload for each buffer: the rows of every draw, the blocks of every draw and the region table, each
      // copied into one block first.
      if (vertex >= 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, record.leases[vertex]!.handle.resource.value as WebGLBuffer);
        if (moved) gl.bufferSubData(gl.ARRAY_BUFFER, 0, moved.rows);
        else this.vertexUpload.write(p.arena, rows => gl.bufferSubData(gl.ARRAY_BUFFER, 0, rows));
      }
      if (uniform >= 0) {
        gl.bindBuffer(gl.UNIFORM_BUFFER, record.leases[uniform]!.handle.resource.value as WebGLBuffer);
        gl.bufferSubData(gl.UNIFORM_BUFFER, 0, moved?.blocks ?? packSharedWebGL2Uniforms(p.arena));
      }
      if (shaders >= 0) {
        gl.bindBuffer(gl.UNIFORM_BUFFER, record.leases[shaders]!.handle.resource.value as WebGLBuffer);
        gl.bufferSubData(gl.UNIFORM_BUFFER, 0, p.storage.prepared.shading!.table);
      }
      if (regions >= 0) {
        gl.bindBuffer(gl.UNIFORM_BUFFER, record.leases[regions]!.handle.resource.value as WebGLBuffer);
        gl.bufferSubData(gl.UNIFORM_BUFFER, 0, packSharedWebGL2RegionTable(p.arena.regionTable!));
      }
      for (let i = 0; i < record.storage.prepared.effects.groups.length; i++) {
        gl.bindBuffer(
          gl.UNIFORM_BUFFER,
          record.leases[layout.effectUniforms[i]!]!.handle.resource.value as WebGLBuffer
        );
        gl.bufferSubData(gl.UNIFORM_BUFFER, 0, record.storage.prepared.effects.groups[i]!.uniform);
      }
      this.drawRecord(record, layout, p.arena);
      this.residency.submitted(record.pagePlan);
    } catch (cause) {
      const short = this.ranOutOfMemory(record, cause);
      record.failure ??= this.note(
        isGLFailure(cause) ? (cause.code as WebGL2HostErrorCode) : 'WEBGL2_RENDER_FAILED',
        isGLFailure(cause) ? cause.cause : cause,
        'frame',
        record.serial
      );
      this.failUnasked(record.failure);
      if (this.state === 'active' && !short) {
        this.state = 'failed';
        this.revokeUploads(record.failure as Error);
      }
    } finally {
      // bufferSubData has copied the CPU rows. Only the native leases and their fence remain pending.
      this.scratch.release(p.batch);
    }
    // Even a partially issued draw owns a completion proof before resources can be reused.
    if (!native.invalidated) {
      const old = this.phase;
      this.phase = 'poll';
      try {
        this.detachContainers(native);
        record.sync = native.create('Sync');
        record.wait = this.fenceWait();
        gl.flush();
        if (this.asks(record)) native.check();
        record.created = undefined;
      } catch (cause) {
        const short = record.sync !== undefined && this.ranOutOfMemory(record, cause);
        record.failure ??= this.note('WEBGL2_SYNC_FAILED', cause, 'frame', record.serial);
        if (!native.invalidated && !short) {
          this.unsafe = true;
          this.markUnknown(record);
        }
      } finally {
        this.phase = old;
      }
    }
    if (submitted !== undefined) {
      native.finishTiming('submit', submitted);
      native.timingSerial = null;
    }
    native.recordOwners = undefined;
    if (native.invalidated) this.retireLost();
    else if (!record.sync) this.retire(record);
    else this.schedulePump();
    if (record.failure) throw record.failure;
    return undefined;
  }
  private prepareSurface(record: Record2D): void {
    const native = record.native,
      { width, height } = record.storage.prepared,
      output = this.presentationSize ?? { width, height };
    if (this.presentationSize === undefined) {
      if (this.surface.width !== output.width || this.surface.height !== output.height) record.asking = true;
      if (this.surface.width !== output.width) this.surface.width = output.width;
      this.generationGate(this.token);
      if (this.surface.height !== output.height) this.surface.height = output.height;
      this.generationGate(this.token);
    }
    if (this.surface.width !== output.width || this.surface.height !== output.height)
      throw new Error('Canvas rejected dimensions');
    if (this.context!.drawingBufferWidth !== output.width || this.context!.drawingBufferHeight !== output.height)
      throw glFailure('WEBGL2_BACKING_LIMIT');
    this.generationGate(this.token);
    if (this.options.presentationResize === 'stable') this.presentationSize = output;
    // The root target uses the frame backing size even when the presentation surface stays fixed.
    native.reset(width, height);
  }

  private drawLayers(record: Record2D, width: number, height: number): void {
    const reads = record.layerReads;
    if (!reads?.length) return;
    const native = record.native,
      gl = native.gl;
    gl.bindVertexArray(this.resolveVAO!);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    let current: LayerProgram | undefined;
    for (const read of reads) {
      const variant = this.getLayerProgram(native, read.effect !== undefined);
      if (current !== variant) {
        current = variant;
        gl.useProgram(variant.program);
        gl.uniform1i(variant.texture, 0);
        gl.uniform2f(variant.viewport, width, height);
      }
      if (read.effect && variant.effect) {
        const { left, top, right, bottom, scale, emission } = read.effect,
          loc = variant.effect;
        gl.uniform2f(loc.min, left, top);
        gl.uniform2f(loc.max, right, bottom);
        gl.uniform2f(loc.scaleRG, scale[0], scale[1]);
        gl.uniform2f(loc.scaleBAddR, scale[2], emission[0]);
        gl.uniform2f(loc.addGB, emission[1], emission[2]);
      }
      gl.bindTexture(gl.TEXTURE_2D, read.revision.owner.value as WebGLTexture);
      gl.uniform2f(variant.origin, read.x, read.y);
      gl.uniform2f(variant.extent, read.width, read.height);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      this.frameDrawCalls++;
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /**
   * The program of a batch that repeats a region, of one page or of several. The programs a Host builds when it starts
   * hold a region at its edge, as they did before a region could repeat; this one is built the first time a batch
   * repeats one, as a kept layer's program is, and kept for the generation.
   */
  private regionRepeatProgram(native: GLNativeSession, paged: boolean): WebGLProgram {
    const existing = this.repeatPrograms.get(paged);
    if (existing) return existing;
    // An error of the frame so far would be found as the shaders are let go, and taken for theirs.
    native.check();
    const gl = native.gl,
      fragment = this.options.sampling === 'hardware' ? hardwareSampledFragmentSource : sampledFragmentSource,
      program = native.program(sharedWebGL2VertexSource, fragment(paged, native.codedTargets, true));
    native.block(program, 'DrawUniform', DRAW_UNIFORM_MEMBERS, 128);
    native.block(program, 'RegionWindow', ['regions'], SHARED_REGION_WINDOW_BYTES_2D, 1);
    // Its samplers read the units the batch binds: the first alone, or all eight.
    gl.useProgram(program);
    if (paged)
      for (let unit = 0; unit < SHARED_BATCH_PAGES_2D; unit++)
        gl.uniform1i(gl.getUniformLocation(program, 'page' + unit), unit);
    else gl.uniform1i(gl.getUniformLocation(program, 'page'), 0);
    this.repeatPrograms.set(paged, program);
    return program;
  }

  /** A sample already in the working blend space, with the UVs of the clipped rectangle. */
  private sampleProgram(native: GLNativeSession): () => WebGLProgram {
    return (this.targetProgram ??= targetReaders.sampler!(native, sharedWebGL2SolidVertexSource));
  }

  private getLayerProgram(native: GLNativeSession, effect: boolean): LayerProgram {
    const existing = effect ? this.layerEffectProgram : this.layerProgram;
    if (existing) return existing;
    native.check();
    const variant = createWebGL2LayerProgram(native, effect);
    if (effect) this.layerEffectProgram = variant;
    else this.layerProgram = variant;
    return variant;
  }

  private uniformLocation(gl: GLNativeSession['gl'], program: WebGLProgram, name: string): WebGLUniformLocation | null {
    let cache = this.uniformLocations.get(program);
    if (cache === undefined) {
      cache = new Map();
      this.uniformLocations.set(program, cache);
    }
    if (cache.has(name)) return cache.get(name)!;
    const location = gl.getUniformLocation(program, name);
    cache.set(name, location);
    return location;
  }

  private drawRecord(record: Record2D, layout: RecordLayout, arena: SharedWebGL2ArenaPlan): void {
    this.frameDrawCalls = 0;
    const native = record.native,
      gl = native.gl,
      { width, height, frame } = record.storage.prepared;
    const { vertex, uniform, regions, shaders, color, pageTextures } = layout;
    const { prepared } = record.storage,
      shaded = record.shading,
      shading = shaded && this.shading;
    shading?.frame();
    const colorTexture = (record.layerWrite?.revision?.owner ?? record.leases[color]!.handle.resource)
      .value as WebGLTexture;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer!);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorTexture, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);
    native.workingAttachment(colorTexture, null, this.asks(record), record.layerWrite?.target);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    const c = frame.clearColor,
      a = frame.clearAlpha;
    // The clear colour as the target holds it: light, or the codes of a target that mixes them.
    const space = this.options.blendSpace;
    gl.clearColor(
      a * sharedTargetChannel2D(space, c >>> 16),
      a * sharedTargetChannel2D(space, c >>> 8),
      a * sharedTargetChannel2D(space, c),
      a
    );
    gl.clear(gl.COLOR_BUFFER_BIT);
    // The program and the window of the region table that are current; both change only between batches.
    let program: WebGLProgram | undefined,
      bound = -1;
    // The page each texture unit after the first holds. A unit keeps its page until a batch needs another there.
    const units: (number | undefined)[] = [];
    // Where draws go now, and how that target is bound again after a copy of it was made for a shader that reads it.
    let drawn: ShadingTarget = { texture: colorTexture, rect: { x: 0, y: 0, width, height }, depth: 0 },
      rebind = (): void => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer!);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorTexture, 0);
        gl.viewport(0, 0, width, height);
        gl.scissor(0, 0, width, height);
      };
    /** Binds what a custom shader reads beside its first page. The units it takes hold no page of a batch after it. */
    const bindShader = (
      call: Parameters<SharedWebGL2Shading['bind']>[3],
      kind: Parameters<SharedWebGL2Shading['bind']>[4],
      origin: PreparedEffect2D['rect'] | undefined,
      behind: ShadingTarget
    ): void => {
      const taken = shading!.bind(
        native,
        shaded!,
        prepared,
        call,
        kind,
        origin,
        behind,
        record.leases[shaders]!.handle.resource.value as WebGLBuffer,
        index => pageTextures.get(index)!
      );
      for (const unit of taken) units[unit] = -1;
    };
    const table = arena.regionTable;
    // Effect passes set their own blend factors. Re-establish them on the first draw after every bind.
    let lastBlend: Parameters<typeof sharedWebGL2BlendFactors>[0] | undefined;
    const bindDraw = (): void => {
      lastBlend = undefined;
      program = this.program!;
      bound = -1;
      gl.activeTexture(gl.TEXTURE0);
      gl.useProgram(program);
      gl.bindVertexArray(this.drawVAO!);
      if (vertex >= 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, record.leases[vertex]!.handle.resource.value as WebGLBuffer);
        for (const [index, size, offset] of [
          [0, 2, 0],
          [1, 2, 8],
          [2, 4, 16],
          [3, 3, 32],
          [4, 2, 44]
        ]) {
          gl.enableVertexAttribArray(index!);
          gl.vertexAttribPointer(index!, size!, gl.FLOAT, false, 52, offset!);
          gl.vertexAttribDivisor(index!, 0);
        }
      }
      gl.uniform1i(this.uniformLocation(gl, this.program!, 'page'), 0);
      gl.enable(gl.BLEND);
    };
    // A shape is triangles over one white pixel. Every sample of that pixel is 1, whatever the filter and the
    // address, when every region of the page is the whole pixel: a draw of it then gives what a draw without a page
    // gives, so it takes that program and samples nothing. Asked once for a page of a record.
    const plainPages = new Map<number, boolean>();
    const plainPage = (index: number): boolean => {
      let plain = plainPages.get(index);
      if (plain === undefined) {
        plain =
          pageTextures.get(index)!.white &&
          frame.regions.every(
            region =>
              region.pageIndex !== index ||
              (region.logicalWidth === 1 && region.logicalHeight === 1 && region.trimX === 0 && region.trimY === 0)
          );
        plainPages.set(index, plain);
      }
      return plain;
    };
    const hardware = this.options.sampling === 'hardware';
    const wrapToken = (mode: string): number =>
      mode === 'repeat' ? gl.REPEAT : mode === 'mirror-repeat' ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE;
    const syncHardwarePage = (
      entry: Page,
      material: SharedWebGL2ArenaPlan['sharedRanges'][number]['draw']['prepared']['material']
    ): void => {
      const linear = material.filter === 'linear';
      const magFilter = linear ? gl.LINEAR : gl.NEAREST;
      const minFilter =
        material.mipmapFilter === 'linear' && entry.levels > 1
          ? linear
            ? gl.LINEAR_MIPMAP_LINEAR
            : gl.NEAREST_MIPMAP_LINEAR
          : magFilter;
      const pageDomain = material.samplingDomain === 'page';
      const wrapS = pageDomain ? wrapToken(material.addressU) : gl.CLAMP_TO_EDGE;
      const wrapT = pageDomain ? wrapToken(material.addressV) : gl.CLAMP_TO_EDGE;
      if (entry.minFilter !== minFilter) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
        entry.minFilter = minFilter;
      }
      if (entry.magFilter !== magFilter) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, magFilter);
        entry.magFilter = magFilter;
      }
      if (entry.wrapS !== wrapS) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS);
        entry.wrapS = wrapS;
      }
      if (entry.wrapT !== wrapT) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT);
        entry.wrapT = wrapT;
      }
    };
    const needsHardwareSync = (
      entry: Page,
      material: SharedWebGL2ArenaPlan['sharedRanges'][number]['draw']['prepared']['material']
    ): boolean => {
      const linear = material.filter === 'linear';
      const magFilter = linear ? gl.LINEAR : gl.NEAREST;
      const minFilter =
        material.mipmapFilter === 'linear' && entry.levels > 1
          ? linear
            ? gl.LINEAR_MIPMAP_LINEAR
            : gl.NEAREST_MIPMAP_LINEAR
          : magFilter;
      const pageDomain = material.samplingDomain === 'page';
      const wrapS = pageDomain ? wrapToken(material.addressU) : gl.CLAMP_TO_EDGE;
      const wrapT = pageDomain ? wrapToken(material.addressV) : gl.CLAMP_TO_EDGE;
      return (
        entry.minFilter !== minFilter || entry.magFilter !== magFilter || entry.wrapS !== wrapS || entry.wrapT !== wrapT
      );
    };
    const drawOne = (range: SharedWebGL2ArenaPlan['sharedRanges'][number]): void => {
      const draw = range.draw,
        material = draw.prepared.material,
        page = draw.prepared.pageIndex;
      if (shading?.before(native, shaded!, prepared, draw, drawn, this.framebuffer!, this.resolveVAO!)) {
        this.frameDrawCalls++;
        rebind();
        bindDraw();
      }
      const plain = page === undefined || (draw.pages.length === 1 && plainPage(draw.pages[0]!));
      // A batch's block holds its material's address modes, so a batch repeats a region or holds it at its edge.
      const repeat =
        !plain &&
        material.samplingDomain === 'region' &&
        (material.addressU !== 'clamp-to-edge' || material.addressV !== 'clamp-to-edge');
      const token = draw.prepared.command.kind === 'rect' ? draw.prepared.command.target2D : undefined;
      const target = token && this.layers.sample(record, token);
      const wanted = target
        ? this.sampleProgram(native)()
        : plain
          ? this.solidProgram!
          : repeat
            ? this.regionRepeatProgram(native, draw.pages.length > 1)
            : draw.pages.length > 1
              ? this.pagedProgram!
              : this.program!;
      if (draw.shader) {
        bindShader(
          draw.shader,
          { material, solid: draw.prepared.command.kind === 'rect' },
          shaded!.origins.get(range),
          drawn
        );
        program = undefined;
      } else if (wanted !== program) {
        gl.useProgram(wanted);
        program = wanted;
      }
      if (draw.regionWindow >= 0 && draw.regionWindow !== bound) {
        bound = draw.regionWindow;
        gl.bindBufferRange(
          gl.UNIFORM_BUFFER,
          1,
          record.leases[regions]!.handle.resource.value as WebGLBuffer,
          bound * table!.stride,
          SHARED_REGION_WINDOW_BYTES_2D
        );
      }
      const firstPage = page === undefined ? undefined : pageTextures.get(draw.pages[0]!)!;
      gl.bindTexture(
        gl.TEXTURE_2D,
        target
          ? (target.owner.value as WebGLTexture)
          : firstPage === undefined
            ? null
            : (firstPage.native.value as WebGLTexture)
      );
      if (hardware && !plain && firstPage !== undefined) syncHardwarePage(firstPage, material);
      for (let unit = 1; unit < draw.pages.length; unit++) {
        const index = draw.pages[unit]!,
          entry = pageTextures.get(index)!;
        const dirty = hardware && needsHardwareSync(entry, material);
        if (units[unit] === index && !dirty) continue;
        gl.activeTexture(gl.TEXTURE0 + unit);
        if (units[unit] !== index) {
          gl.bindTexture(gl.TEXTURE_2D, entry.native.value as WebGLTexture);
          units[unit] = index;
        }
        if (dirty) syncHardwarePage(entry, material);
        gl.activeTexture(gl.TEXTURE0);
      }
      gl.bindBufferRange(
        gl.UNIFORM_BUFFER,
        0,
        record.leases[uniform]!.handle.resource.value as WebGLBuffer,
        range.uniformOffset,
        128
      );
      if (lastBlend !== material.blend) {
        gl.blendFuncSeparate(...sharedWebGL2BlendFactors(material.blend));
        lastBlend = material.blend;
      }
      gl.drawArrays(gl.TRIANGLES, range.firstVertex, draw.vertexCount);
      this.frameDrawCalls++;
    };
    this.drawLayers(record, width, height);
    bindDraw();
    if (record.storage.prepared.effects.groups.length === 0) {
      for (const range of arena.sharedRanges) drawOne(range);
    } else {
      const targets = layout.effectTargets.map(id => record.leases[id]!.handle.resource.value as WebGLTexture);
      const setTarget = (
        target: WebGLTexture,
        clear: boolean,
        rect: PreparedEffect2D['rect'],
        parent?: PreparedEffect2D['parent']
      ): void => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer!);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);
        // Groups switch targets several times each. The check before the resolve, at the end of a layer or after the
        // fence asks for all.
        native.workingAttachment(target, null, false);
        // Only a composite takes a subrectangle. GL measures its bottom edge from the bottom of the parent.
        const x = parent ? rect.x - parent.x : 0,
          y = parent ? parent.height - (rect.y - parent.y) - rect.height : 0;
        gl.viewport(x, y, rect.width, rect.height);
        gl.scissor(x, y, rect.width, rect.height);
        if (clear) {
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
      };
      const drawInto = (target: WebGLTexture, rect: PreparedEffect2D['rect'], depth: number): void => {
        drawn = { texture: target, rect, depth };
        // Keep the original projection and sample locations, even for a fractional transform. The positions of draws
        // in a target that reaches over the edge of the frame, where GL would cut them, count from the target already.
        const place = (): void => {
          if (rect.x < 0 || rect.y < 0 || rect.x + rect.width > width || rect.y + rect.height > height)
            gl.viewport(0, 0, rect.width, rect.height);
          else gl.viewport(-rect.x, rect.y + rect.height - height, width, height);
        };
        rebind = () => {
          setTarget(target, false, rect);
          place();
        };
        place();
      };
      const groups = record.storage.prepared.effects.groups;
      const ranges = new Map(arena.sharedRanges.map(range => [range.draw.prepared.command.ordinal, range]));
      const effectPass = (
        group: PreparedEffect2D,
        mode: SharedEffectPass,
        target: WebGLTexture,
        source: WebGLTexture,
        glow?: WebGLTexture
      ): void => {
        const composite = mode === 'composite';
        setTarget(target, !composite, group.rect, composite ? group.parent : undefined);
        const program = this.effectPrograms.get(mode)!;
        gl.useProgram(program);
        gl.bindVertexArray(this.resolveVAO!);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, source);
        gl.uniform1i(this.uniformLocation(gl, program, 'sourceTexture'), 0);
        if (composite) {
          gl.activeTexture(gl.TEXTURE1);
          gl.bindSampler(1, null);
          gl.bindTexture(
            gl.TEXTURE_2D,
            group.maskPageIndex === undefined
              ? source
              : (pageTextures.get(group.maskPageIndex)!.native.value as WebGLTexture)
          );
          gl.uniform1i(this.uniformLocation(gl, program, 'maskTexture'), 1);
          gl.activeTexture(gl.TEXTURE0 + 2);
          gl.bindSampler(2, null);
          gl.bindTexture(gl.TEXTURE_2D, glow ?? source);
          gl.uniform1i(this.uniformLocation(gl, program, 'glowTexture'), 2);
          gl.activeTexture(gl.TEXTURE0);
          gl.enable(gl.BLEND);
          gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        } else gl.disable(gl.BLEND);
        gl.bindBufferRange(
          gl.UNIFORM_BUFFER,
          0,
          record.leases[layout.effectUniforms[groups.indexOf(group)]!]!.handle.resource.value as WebGLBuffer,
          0,
          EFFECT_UNIFORM_BYTES
        );
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        this.frameDrawCalls++;
        // Only the mask and glow displace cached pages. Keep the higher units tracked for reuse and final unbinding.
        gl.activeTexture(gl.TEXTURE0 + 2);
        gl.bindTexture(gl.TEXTURE_2D, null);
        units[2] = undefined;
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, null);
        units[1] = undefined;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, null);
      };
      gl.enable(gl.SCISSOR_TEST);
      try {
        walkSharedEffects2D(frame.commands, groups, targets, colorTexture, {
          enter: (target, group) => {
            setTarget(target, true, group.rect);
            shaded?.screens.cleared(group.depth);
            drawInto(target, group.rect, group.depth);
            bindDraw();
          },
          leave: () => undefined,
          pass: effectPass,
          resume: (target, group) => {
            setTarget(target, false, group.parent);
            shaded?.screens.drew(group.depth - 1, false, () => ({
              ...group.rect,
              x: group.rect.x - group.parent.x,
              y: group.rect.y - group.parent.y
            }));
            drawInto(target, group.parent, group.depth - 1);
            bindDraw();
          },
          filter: (group, index, target, source) => {
            const { use, span } = group.filters![index]!,
              depth = group.depth - 1,
              parent: ShadingTarget = {
                texture: depth === 0 ? colorTexture : targets[sharedEffectSlots2D(group).parent]!,
                rect: group.parent,
                depth
              };
            if (shading!.beforeFilter(native, shaded!, prepared, use, parent, this.framebuffer!, this.resolveVAO!))
              this.frameDrawCalls++;
            setTarget(target, true, group.rect);
            gl.disable(gl.BLEND);
            gl.bindVertexArray(this.resolveVAO!);
            gl.bindTexture(gl.TEXTURE_2D, source);
            // The texture unit mixes the picture's texels. Every other pass reads single ones.
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            bindShader({ use, span }, undefined, undefined, parent);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            this.frameDrawCalls++;
            gl.bindTexture(gl.TEXTURE_2D, null);
          },
          draw: ordinal => {
            const range = ranges.get(ordinal);
            if (range) drawOne(range);
          }
        });
      } finally {
        if (!native.invalidated && this.state === 'active') gl.disable(gl.SCISSOR_TEST);
      }
    }
    // No page stays bound to a unit only a batch of several pages uses.
    for (let unit = 1; unit < units.length; unit++)
      if (units[unit] !== undefined) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.activeTexture(gl.TEXTURE0);
      }
    if (record.layerWrite) {
      if (this.asks(record)) native.check();
      return;
    }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.drawBuffers([gl.BACK]);
    // The target profile samples immutable storage within this generation. The back buffer was qualified at
    // startup and is checked again after resize, allocation or readback. On a warm sample the six synchronous
    // format queries would only repeat that proof. Keep the original frame profile's validation schedule.
    const ask = this.asks(record);
    if (ask || !frame.targetProfile) native.attachment(false, ask);
    gl.useProgram(this.resolveProgram!);
    gl.bindVertexArray(this.resolveVAO!);
    gl.bindTexture(gl.TEXTURE_2D, colorTexture);
    gl.uniform1i(this.uniformLocation(gl, this.resolveProgram!, 'workingTexture'), 0);
    gl.uniform1i(
      this.uniformLocation(gl, this.resolveProgram!, 'opaque'),
      this.options.outputAlpha === 'opaque' ? 1 : 0
    );
    if (this.presentationSize !== undefined) {
      const output = this.presentationSize;
      gl.viewport(0, 0, output.width, output.height);
      gl.scissor(0, 0, output.width, output.height);
      gl.uniform2f(this.uniformLocation(gl, this.resolveProgram!, 'outputSize'), output.width, output.height);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.frameDrawCalls++;
    if (record.ticket) {
      record.pbo = native.create('Buffer', record.storage.staging);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, record.pbo.value as WebGLBuffer);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, record.storage.staging, gl.STREAM_READ);
      gl.readBuffer(gl.BACK);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    }
    if (this.asks(record)) native.check();
  }
  private disposeHandle(handle: Handle, native: GLNativeSession, pool: RetentionLedger<Request, GLNativeOwner>): void {
    if (this.settledHandles.has(handle)) return;
    pool.detach(handle);
    const safe = native.cleanup(handle.resource);
    if (native.invalidated) {
      native.lose();
      pool.invalidate();
      this.onLoss();
    }
    pool.settled(
      handle,
      safe ? (handle.resource.outcome === 'context-invalidated' ? 'context-invalidated' : 'destroyed') : 'unknown'
    );
    this.settledHandles.add(handle);
    if (!safe) this.unsafe = true;
  }
  private fenceWait(): AwakeWait {
    return new AwakeWait(this.surface, FENCE_WAIT_MS, clock);
  }
  private schedulePump(): void {
    if (
      this.pump !== undefined ||
      ![...this.records].some(
        record =>
          !record.retired &&
          (!record.upload || record.sync || record.failure || record.upload.control.phase !== 'ready')
      )
    )
      return;
    this.pump = schedule(() => {
      this.pump = undefined;
      this.poll();
    }, 0);
  }
  private detachContainers(native: GLNativeSession): void {
    const gl = native.gl;
    // Zero offsets explicitly clear fixed VAO references without a placeholder buffer.
    for (const [vao, layout] of [
      [
        this.drawVAO,
        [
          [0, 2],
          [1, 2],
          [2, 4],
          [3, 3],
          [4, 2]
        ]
      ]
    ] as const) {
      if (!vao) continue;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      for (const [index, size] of layout) {
        gl.disableVertexAttribArray(index);
        gl.vertexAttribPointer(index, size, gl.FLOAT, false, 0, 0);
        gl.vertexAttribDivisor(index, 0);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    gl.bindBufferRange(gl.UNIFORM_BUFFER, 0, null, 0, 128);
    gl.bindBufferRange(gl.UNIFORM_BUFFER, 1, null, 0, SHARED_REGION_WINDOW_BYTES_2D);
    if (this.shading) gl.bindBufferRange(gl.UNIFORM_BUFFER, 2, null, 0, SHARED_SHADER_WINDOW_BYTES_2D);
    gl.bindBuffer(gl.UNIFORM_BUFFER, null);
    if (this.options.enableEffects) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    if (this.framebuffer) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(null);
  }
  private poll(): void {
    if (this.busy) {
      this.schedulePump();
      return;
    }
    this.busy = true;
    this.cpu = deferred<void>();
    this.phase = 'poll';
    let uploaded = false;
    try {
      for (const record of [...this.records]) {
        if (record.retired) continue;
        if (record.native.invalidated) {
          this.retire(record);
          continue;
        }
        const work = record.upload;
        if (work && !work.control.transferred && !record.sync) {
          if (record.failure) {
            this.retire(record);
            continue;
          }
          if (work.control.phase !== 'ready' && !uploaded) {
            uploaded = true;
            this.uploadChunk(record);
          }
          continue;
        }
        if (!record.sync) continue;
        try {
          if (record.wait.isOver()) throw glFailure('WEBGL2_SYNC_TIMEOUT');
          const native = record.native,
            gl = native.gl,
            started = native.startTiming();
          let result: number;
          if (started !== undefined) native.timingSerial = record.serial || null;
          try {
            result = gl.clientWaitSync(record.sync.value as WebGLSync, 0, 0);
          } finally {
            native.finishTiming('fence-poll', started);
          }
          if (result === gl.TIMEOUT_EXPIRED) {
            if (!record.wait.isOver()) continue;
            throw glFailure('WEBGL2_SYNC_TIMEOUT');
          }
          if (result !== gl.ALREADY_SIGNALED && result !== gl.CONDITION_SATISFIED)
            throw glFailure('WEBGL2_SYNC_FAILED', result);
          const checked = native.startTiming();
          try {
            const clean = this.settle(native),
              { late } = record;
            if (late !== undefined && !record.failure) {
              // Its fence has passed, so it fails as a refused frame does and its objects can still be let go.
              const short = this.ranOutOfMemory(record, late);
              record.failure ??= this.note(late.code as WebGL2HostErrorCode, late.cause, 'frame', record.serial);
              this.failUnasked(record.failure);
              if (this.state === 'active' && !short) {
                this.state = 'failed';
                this.lateFailure = record.failure as Error;
                this.revokeUploads(record.failure as Error);
              }
            }
            // One question proves the completion, whichever frame asked it.
            if (!clean) native.check();
          } finally {
            native.finishTiming('completion-error-query', checked);
          }
          if (record.wait.isOver()) throw glFailure('WEBGL2_SYNC_TIMEOUT');
          if (work && !work.control.transferred) {
            const sync = record.sync;
            record.sync = undefined;
            if (!record.native.cleanup(sync))
              throw glFailure('WEBGL2_CLOSE_UNSAFE', record.native.cleanupFailure?.cause);
            if (record.native.invalidated) {
              record.native.lose();
              this.onLoss();
              this.retire(record);
              continue;
            }
            if (record.failure) {
              this.retire(record);
              continue;
            }
            this.stageLife(work.control.token);
            if (clock() >= work.control.end) {
              this.revokeUpload(work.control, glFailure('WEBGL2_UPLOAD_EXPIRED'));
              this.retire(record);
              continue;
            }
            if (work.writeIndex === work.writes.length) {
              work.control.phase = 'ready';
              this.residency.submitted(record.pagePlan);
              work.control.ready.resolve(
                Object.freeze({ generation: record.generation, frameId: work.control.frameId })
              );
            }
            continue;
          }
          if (record.failure) record.completion?.reject(record.failure);
          else record.completion?.resolve();
          if (record.ticket && !record.failure) {
            const { width, height, frame } = record.storage.prepared,
              bytes = new Uint8Array(record.storage.output);
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, record.pbo!.value as WebGLBuffer);
            gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, bytes);
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
            record.native.check();
            // Flip in place with scalar swaps: no additional full-image or row allocation.
            const pitch = 4 * width;
            for (let y = 0; y < Math.floor(height / 2); y++)
              for (let x = 0; x < pitch; x++) {
                const a = y * pitch + x,
                  b = (height - 1 - y) * pitch + x,
                  temp = bytes[a]!;
                bytes[a] = bytes[b]!;
                bytes[b] = temp;
              }
            if (record.wait.isOver()) throw glFailure('WEBGL2_SYNC_TIMEOUT');
            record.readback = Object.freeze({
              generation: record.generation,
              serial: record.serial,
              frameId: frame.frameId,
              width,
              height,
              format: 'rgba8unorm',
              sourceFormat: 'rgba8unorm',
              colorSpace: 'srgb',
              alphaMode: this.options.outputAlpha,
              bytes
            });
          }
        } catch (cause) {
          const short = this.ranOutOfMemory(record, cause);
          record.failure ??= this.note(
            isGLFailure(cause) ? (cause.code as WebGL2HostErrorCode) : 'WEBGL2_READBACK_FAILED',
            cause,
            'readback',
            record.serial || null
          );
          if (!record.native.invalidated && !short) {
            this.unsafe = true;
            this.markUnknown(record);
          }
          if (this.state === 'active' && !short) {
            this.state = 'failed';
            this.revokeUploads(record.failure as Error);
          }
        } finally {
          if (this.frameTiming) record.native.timingSerial = null;
        }
        this.retire(record);
      }
    } finally {
      this.phase = undefined;
      this.busy = false;
      this.retireLost();
      this.answerWaitingCall();
      this.cpu.resolve();
      this.schedulePump();
    }
  }
  private markUnknown(record: Record2D): void {
    // A failed completion proof keeps every possibly in-use allocation charged.
    record.pool.invalidate();
    for (const lease of record.leases)
      if (lease && !this.settledHandles.has(lease.handle)) {
        lease.handle.resource.outcome = 'unknown';
        record.native.observeResource(lease.handle.resource);
        record.pool.settled(lease.handle, 'unknown');
        this.settledHandles.add(lease.handle);
      }
    for (const owner of record.rawOwners)
      if (owner.outcome === 'owned') {
        owner.outcome = 'unknown';
        record.native.observeResource(owner);
      }
    const { hits, made } = record.pagePlan;
    for (const { resource } of [...hits.values(), ...made.values()]) {
      if (resource === undefined || resource.native.outcome !== 'owned') continue;
      resource.native.outcome = 'unknown';
      record.native.observeResource(resource.native);
    }
    for (const read of record.layerReads ?? []) {
      read.revision.owner.outcome = 'unknown';
      record.native.observeResource(read.revision.owner);
    }
    if (record.pbo) {
      record.pbo.outcome = 'unknown';
      record.native.observeResource(record.pbo);
    }
    if (record.sync) {
      record.sync.outcome = 'unknown';
      record.native.observeResource(record.sync);
    }
  }
  private retire(record: Record2D): void {
    if (record.retired) return;
    record.retired = true;
    const native = record.native,
      work = record.upload;
    const started = native.startTiming(),
      previousSerial = native.timingSerial;
    if (started !== undefined) native.timingSerial = record.serial || null;
    if (work) {
      work.control.phase = 'retired';
      this.clearUploadAdmission(work.control);
    }
    try {
      if (work?.claimed) for (const victim of work.plan.victims) this.disposeHandle(victim, native, record.pool);
      if (native.invalidated) record.pool.invalidate();
      if (record.failure || this.state !== 'active' || native.invalidated || this.unsafe) {
        for (const lease of record.leases) if (lease) this.disposeHandle(lease.handle, native, record.pool);
      } else {
        const returns = record.pool.reserveReturns(record.leases);
        try {
          record.pool.publishReturns(returns);
        } catch (cause) {
          for (const handle of record.pool.cancelReturns(returns)) this.disposeHandle(handle, native, record.pool);
          throw cause;
        }
        for (const handle of returns.transient) this.disposeHandle(handle, native, record.pool);
      }
      this.finishPages(record, !record.failure && !native.invalidated && this.state === 'active' && !this.unsafe);
      if (record.pbo && !native.cleanup(record.pbo)) this.unsafe = true;
      if (record.sync && !native.cleanup(record.sync, record.failure !== undefined || this.asks(record)))
        this.unsafe = true;
      if (work || record.layerWrite) {
        // What the residence kept of the pages this frame made.
        const kept = new Set([...record.pagePlan.made.values()].map(entry => entry.resource?.native));
        for (const owner of record.rawOwners) {
          // A native create may return an owner and then fail its gate before
          // registration. This original record still owns that raw result.
          if (owner === record.layerWrite?.revision?.owner || owner.accounting === 'retention' || kept.has(owner))
            continue;
          if (!native.cleanup(owner)) this.unsafe = true;
        }
      }
    } catch (cause) {
      this.unsafe = true;
      record.failure ??= this.note('WEBGL2_CLOSE_UNSAFE', cause, 'cleanup', record.serial);
    } finally {
      if (native.cleanupFailure) this.unsafe = true;
      this.finishLayerRecord(record);
      if (this.unsafe) {
        record.failure ??= this.note('WEBGL2_CLOSE_UNSAFE', native.cleanupFailure?.cause, 'cleanup', record.serial);
        if (this.state !== 'closing' && this.state !== 'closed' && this.state !== 'stopped') {
          this.state = 'failed';
          this.revokeUploads(record.failure as Error);
        }
      }
      this.resourceCpu.canonicalBytes -= record.canonicalBytes;
      this.resourceNative.reservedPageBytes -= record.reservedPageBytes;
      record.reservedPageBytes = 0;
      record.projections = [];
      if (work) this.scratch.release(work.batch);
      this.records.delete(record);
      if (record.shading) this.shading?.finished(record.shading, !record.failure);
      if (record.ticket) {
        if (record.failure) record.ticket.reject(record.failure);
        else if (record.readback) record.ticket.resolve(record.readback);
        else record.ticket.reject(glFailure('WEBGL2_READBACK_FAILED'));
        if (this.ticket === record.ticket) this.ticket = undefined;
      }
      if (record.failure) record.done.reject(record.failure);
      else record.done.resolve();
      if (record.failure) record.completion?.reject(record.failure);
      else record.completion?.resolve();
      if (work) {
        if (record.failure) {
          work.control.failure ??= record.failure as Error;
          work.control.ready.reject(record.failure);
        }
        if (work.control.signal) work.control.signal.control = undefined;
        work.control.signal = undefined;
        work.control.record = undefined;
        work.writes.length = 0;
        work.layout.pageTextures.clear();
      }
      if (started !== undefined) {
        native.finishTiming('retire', started);
        native.timingSerial = previousSerial;
      }
    }
  }
  public close(): Promise<void> {
    if (this.closing) return this.closing;
    const barrier = deferred<void>();
    this.closing = barrier.promise;
    this.state = 'closing';
    const compiling = this.shading?.end();
    this.memory.close();
    this.turns.stop();
    this.vertexUpload.clear();
    this.cleanupOutcome = 'pending';
    this.cancelRestore();
    this.retention.clear();
    const failure = glFailure('WEBGL2_CLOSED');
    this.ready?.reject(failure);
    this.rejectUnbound(failure);
    this.revokeUploads(failure);
    this.layers.dropAll();
    this.layers.slots.clear();
    const cpu = this.cpu.promise;
    void cpu.then(async () => {
      await Promise.allSettled([...[...this.records].map(record => record.done.promise), compiling]);
      let failure = this.native?.cleanupFailure;
      const attempt = (cleanup: () => void): void => {
        try {
          cleanup();
        } catch (cause) {
          this.unsafe = true;
          failure ??= { cause };
        }
      };
      // Teardown steps are independent; a failed detach must not abandon known owners.
      attempt(() => {
        if (this.native && !this.native.invalidated) {
          try {
            this.detachContainers(this.native);
            this.native.check();
          } catch (cause) {
            if (!this.native.invalidated) throw cause;
          }
        }
      });
      attempt(() => {
        for (const handle of this.pool.detachIdleForClose())
          attempt(() => this.disposeHandle(handle, this.native!, this.pool));
      });
      attempt(() => this.pool.invalidate());
      this.residency.clear();
      this.sampleResourceImages();
      attempt(() => this.sweepLayers());
      attempt(() => {
        if (this.native && !this.native.cleanupAll()) this.unsafe = true;
      });
      failure ??= this.native?.cleanupFailure;
      attempt(() => this.removeListeners?.());
      this.removeListeners = undefined;
      if (this.pump !== undefined) {
        const pump = this.pump;
        this.pump = undefined;
        attempt(() => cancel(pump));
      }
      this.state = 'closed';
      this.cleanupOutcome = this.unsafe ? 'unsafe' : 'safe';
      if (this.unsafe) barrier.reject(glFailure('WEBGL2_CLOSE_UNSAFE', failure?.cause));
      else barrier.resolve();
    });
    return this.closing;
  }
  public getStartupTiming(): SharedWebGL2StartupTiming | undefined {
    return this.startupTiming;
  }
  public getSessionStatus(): SharedDeviceSessionStatus<WebGL2HostFailure> {
    return Object.freeze({
      state: this.state === 'active' ? 'ready' : this.state,
      generation: this.generation,
      attempt: this.attempt,
      firstFailure: this.firstFailure,
      generationFailure: this.generationFailure
    });
  }
  public getStatus(): WebGL2HostStatus {
    const owner = this.snapshot();
    return Object.freeze({
      state: this.state,
      generation: this.generation,
      lastSerial: this.serial,
      pendingFrames: owner.pendingFrames,
      pendingUploadBytes: owner.pendingUploadBytes,
      pendingReadbackBytes: owner.pendingReadbackBytes,
      firstFailure: this.firstFailure,
      generationFailure: this.generationFailure,
      callbackFailureCount: this.callbackFailureCount,
      lastCallbackFailure: this.lastCallbackFailure,
      cleanupOutcome: this.cleanupOutcome
    });
  }
  public observeSharedPreparation(): ReturnType<SharedPreparationRetention2D['observe']> {
    return this.retention.observe();
  }
  public getFrameDrawCalls(): number {
    return this.frameDrawCalls;
  }
  public getSharedStatus(): SharedWebGL2HostStatus {
    const owner = this.snapshot(),
      unknown = this.native?.unknown() ?? { bytes: 0, objects: 0 },
      retention = this.pool.getStatus();
    return Object.freeze({
      host: this.getStatus(),
      pendingGeometryBytes: owner.pendingGeometryBytes,
      pendingColorBytes: owner.pendingColorBytes,
      pendingCanonicalBytes: owner.pendingCanonicalBytes,
      resources: this.resourceStatus(),
      retention: Object.freeze({
        idleBytes: retention.idleBytes,
        idleEntries: retention.idleEntries,
        reservedBytes: retention.reservedBytes,
        reservedEntries: retention.reservedEntries,
        unknownBytes: retention.unknownBytes,
        unknownEntries: retention.unknownEntries,
        unknownNativeBytes: this.retiredUnknownBytes + unknown.bytes,
        unknownNativeObjects: this.retiredUnknownObjects + unknown.objects
      })
    });
  }
}

/** Explicit compatibility backend; the Engine retains the original shared-frame contract. */
export function createSharedWebGL2Host(options: SharedWebGL2HostOptions): SharedLayerWebGL2Host {
  return new SharedGLHost(options);
}
