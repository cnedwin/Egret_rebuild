// SPDX-License-Identifier: Apache-2.0
// A World3D game in a page from one call: the backend chosen from the address or the device, an Engine on a
// World3D host, a renderer set up for a picture quality, a frame loop, and a drawing resolution that follows the
// frame rate. Each piece is made the way its own module makes it, and one dispose ends them all.
import { createEngine } from '@egret/engine';
import type { Engine } from '@egret/engine';
import type { Scope } from '@egret/runtime';
import type { Disposable } from '@egret/contracts';
import { World3DError } from '../../rendering/world3d/core3D.js';
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import type { Scene3D } from '../../rendering/world3d/Object3D.js';
import type { AnimationMixer3D } from '../../rendering/world3d/Animation3D.js';
import type { Renderer3D, ToneMapping3D } from './frame3D.js';
import type { PostProcessSettings3D } from './post3D.js';
import { createWorld3DHost, startWorld3DLoop } from './host3D.js';
import { AdaptiveFrame3D, adaptiveViews3D } from './adaptiveFrame3D.js';
import { PostDemand3D, setDynamicScale3D } from './postPlan3D.js';
import { World3DView } from './World3DView.js';
import { suspendProbePost3D } from './probe3D.js';
import { setDetailTier3D } from '../../rendering/world3d/detail3D.js';
import { createAdaptiveQuality3D } from './adaptiveQuality3D.js';
import { readDeviceMemory } from '../shared/memoryPressure.js';
// Reuse the same timing policy from the existing native host helper. The browser entry exports stay unchanged.
export { createAdaptiveQuality3D, setDetailTier3D };
export {
  detailMaterial3D,
  detailMip3D,
  detailTexture3D,
  detailShadowTier3D
} from '../../rendering/world3d/detail3D.js';
export { reflectionInterval3D, reflectionRevision3D, reflectionGuard3D } from '../../rendering/world3d/Water3D.js';
import type { World3DViewTiming } from './World3DView.js';
import type { World3DLoopTiming } from './host3D.js';
import type { OrbitControls3D } from './OrbitControls3D.js';
import type { WebGPURenderer3D } from './WebGPURenderer3D.js';

/** Which GPU interface a 3D app draws with. */
export type World3DBackend = 'webgl2' | 'webgpu';
/** How much a 3D app draws: low, medium or high quality. */
export type World3DQuality = 'low' | 'medium' | 'high';

/** What one picture quality turns on. */
export interface World3DQualityPreset {
  /** Largest device pixel ratio drawn at. */
  readonly pixelRatio: number;
  /** Multisampling of the canvas, used while post-processing is off; fixed when the renderer is made. */
  readonly antialias: boolean;
  readonly shadows: boolean;
  /** Edge of the shadow atlas in texels; fixed when the renderer is made. */
  readonly shadowAtlasSize: number;
  /** The post-processing chain, and which of its parts run. */
  readonly post: boolean;
  readonly bloom: boolean;
  readonly ssao: boolean;
  readonly fxaa: boolean;
  /** Multisampling of the post-processed scene, up to 4 samples where the device gives them. */
  readonly msaa: boolean;
}

/**
 * The three qualities. A phone gets `low`, a desktop `high`; `medium` sits between for weaker computers. `high`
 * smooths edges by multisampling the scene, `medium` by FXAA, which costs far less memory and blurs a little.
 */
export const WORLD3D_QUALITY_PRESETS: Readonly<Record<World3DQuality, World3DQualityPreset>> = Object.freeze({
  low: Object.freeze({
    pixelRatio: 1,
    antialias: false,
    shadows: false,
    shadowAtlasSize: 1024,
    post: false,
    bloom: false,
    ssao: false,
    fxaa: false,
    msaa: false
  }),
  medium: Object.freeze({
    pixelRatio: 1.5,
    antialias: true,
    shadows: true,
    shadowAtlasSize: 2048,
    post: true,
    bloom: true,
    ssao: false,
    fxaa: true,
    msaa: false
  }),
  high: Object.freeze({
    pixelRatio: 2,
    antialias: true,
    shadows: true,
    shadowAtlasSize: 4096,
    post: true,
    bloom: true,
    ssao: true,
    fxaa: false,
    msaa: true
  })
});

/** What `pickWorld3DQuality` reads about the device. Every field is optional; missing ones are read from the page. */
export interface World3DDeviceHints {
  /** The page address's query, as `location.search` or its parsed form. `quality=low|medium|high` wins. */
  readonly query?: string | URLSearchParams;
  /** A quality the player chose before, as kept in a save. Wins over the device, not over the address. */
  readonly stored?: string | null;
  /** True when the main pointer is a finger. */
  readonly coarsePointer?: boolean;
  /** Accepted for source compatibility. The shorter side of a window no longer selects a tier. */
  readonly shortSide?: number;
  /** `navigator.deviceMemory`, in gigabytes, where the browser reports it. */
  readonly deviceMemory?: number;
  /** True when the page is drawn by software, without a graphics card. Not read from the page: see `isSoftwareRendered3D`. */
  readonly softwareRenderer?: boolean;
}

const QUALITIES: readonly string[] = ['low', 'medium', 'high'];
const isQuality = (value: unknown): value is World3DQuality => typeof value === 'string' && QUALITIES.includes(value);
const params = (query: string | URLSearchParams | undefined): URLSearchParams | undefined => {
  if (query instanceof URLSearchParams) return query;
  if (typeof query === 'string') return new URLSearchParams(query);
  const search = (globalThis as { location?: { search?: string } }).location?.search;
  return typeof search === 'string' ? new URLSearchParams(search) : undefined;
};

/**
 * The picture quality for this device: the address's `quality`, then a stored choice, then `low` for software
 * rendering or touch input, `medium` for 4 GB of memory or less, and `high` otherwise.
 */
export function pickWorld3DQuality(hints: World3DDeviceHints = {}): World3DQuality {
  const asked = params(hints.query)?.get('quality');
  if (isQuality(asked)) return asked;
  if (isQuality(hints.stored)) return hints.stored;
  const g = globalThis as { matchMedia?: (query: string) => { matches: boolean } };
  // Drawn by the processor, every effect is paid for many times over.
  if (hints.softwareRenderer === true) return 'low';
  const coarse = hints.coarsePointer ?? g.matchMedia?.('(pointer: coarse)').matches ?? false;
  if (coarse) return 'low';
  const memory = hints.deviceMemory ?? readDeviceMemory();
  if (typeof memory === 'number' && memory <= 4) return 'medium';
  return 'high';
}

/**
 * Whether WebGL here is drawn by software (SwiftShader, llvmpipe and the like), as in a headless browser, a virtual
 * machine or a page whose graphics card is blocked. It asks a throwaway context for its renderer's name.
 */
export function isSoftwareRendered3D(document: Document = globalThis.document): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return false;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|softpipe|software/i.test(name);
  } catch {
    return false;
  }
}

/** The backend asked for by the address (`backend=webgpu`), or `fallback`. */
export function pickWorld3DBackend(
  query?: string | URLSearchParams,
  fallback: World3DBackend = 'webgl2'
): World3DBackend {
  const asked = params(query)?.get('backend');
  return asked === 'webgpu' || asked === 'webgl2' ? asked : fallback;
}

/** How dynamic resolution moves: its least and greatest scale, its step, and the frame rates and times that move it. */
export interface DynamicResolutionOptions3D {
  /** Smallest share of the quality's pixel ratio drawn at. Defaults to 0.6. */
  readonly min?: number;
  /** Largest share. Defaults to 1. */
  readonly max?: number;
  /** How much one change moves the share. Defaults to 0.15. */
  readonly step?: number;
  /** Below this smoothed frame rate the share goes down. Defaults to 45. */
  readonly lowFps?: number;
  /** Above this smoothed frame rate the share goes up. Defaults to 57. */
  readonly highFps?: number;
  /** Seconds the rate must stay low before going down. Defaults to 1.5. */
  readonly downAfter?: number;
  /** Seconds the rate must stay high before going up. Defaults to 6. */
  readonly upAfter?: number;
}
/** A drawing resolution that follows the frame rate: down quickly when frames are slow, up slowly when they are not. */
export interface DynamicResolution3D {
  /** The share of the pixel ratio to draw at now. */
  readonly scale: number;
  /** The smoothed frame rate. */
  readonly fps: number;
  /** Takes one frame's seconds and returns the share to draw at. */
  update(deltaSeconds: number): number;
  /** Back to the largest share, as after a change of scene. */
  reset(): void;
}

/** Makes a resolution scale that drops when frames are slow and rises when they are fast. */
export function createDynamicResolution3D(options: DynamicResolutionOptions3D = {}): DynamicResolution3D {
  return resolutionTiming(options).controller;
}

function resolutionTiming(options: DynamicResolutionOptions3D = {}) {
  const min = options.min ?? 0.6,
    max = options.max ?? 1,
    step = options.step ?? 0.15,
    lowFps = options.lowFps ?? 45,
    highFps = options.highFps ?? 57,
    downAfter = options.downAfter ?? 1.5,
    upAfter = options.upAfter ?? 6;
  const numbers = [min, max, step, lowFps, highFps, downAfter, upAfter];
  if (!numbers.every(n => typeof n === 'number' && Number.isFinite(n) && n > 0) || min > max || lowFps >= highFps)
    throw new World3DError('WORLD3D_INPUT_INVALID', 'dynamic resolution');
  let scale = max,
    fps = 60,
    slow = 0,
    fast = 0;
  const interrupt = (): void => {
    fps = 60;
    slow = fast = 0;
  };
  const controller: DynamicResolution3D = {
    get scale() {
      return scale;
    },
    get fps() {
      return fps;
    },
    update(deltaSeconds: number): number {
      // A frame of zero or of a hidden tab says nothing about the device.
      if (!(deltaSeconds > 0) || deltaSeconds > 0.5) return scale;
      fps += (1 / deltaSeconds - fps) * 0.05;
      slow = fps < lowFps ? slow + deltaSeconds : 0;
      fast = fps > highFps ? fast + deltaSeconds : 0;
      if (slow >= downAfter && scale > min) {
        scale = Math.max(min, scale - step);
        slow = 0;
      } else if (fast >= upAfter && scale < max) {
        scale = Math.min(max, scale + step);
        fast = 0;
      }
      return scale;
    },
    reset(): void {
      scale = max;
      interrupt();
    }
  };
  return { controller, interrupt };
}

// Only an actual page canvas uses this browser compositor presentation policy.
function mobileAppleWebKit3D(canvas: HTMLCanvasElement | OffscreenCanvas): boolean {
  if (!('ownerDocument' in canvas)) return false;
  const nav = globalThis.navigator;
  if (!nav?.userAgent?.includes('AppleWebKit/')) return false;
  if (/\b(?:iPhone|iPad|iPod)\b/.test(nav.userAgent)) return true;
  return nav.userAgent.includes('Macintosh') && (nav.maxTouchPoints ?? 0) > 1;
}

/** A 3D app to make: its backend and quality, dynamic resolution, tone mapping and failure callbacks. */
export interface World3DAppOptions {
  /** `webgl2` or `webgpu`. Defaults to what the address asks (`backend=`), else WebGL2. */
  readonly backend?: World3DBackend;
  /** A fixed quality, or `auto` (the default) to start with `pickWorld3DQuality` and adapt to sustained load. */
  readonly quality?: World3DQuality | 'auto';
  /** A quality the player chose before; used by `auto` after the address. */
  readonly storedQuality?: string | null;
  /** The address's query; `location.search` by default. */
  readonly query?: string | URLSearchParams;
  /** Let the drawing resolution follow the frame rate. On by default; pass options or `false`. */
  readonly dynamicResolution?: boolean | DynamicResolutionOptions3D;
  /**
   * WebGL2 canvas resize policy. Auto (default) requests stable presentation on mobile
   * Apple WebKit; direct retains canvas backing resize, and stable can be chosen explicitly.
   * The adaptive scene resolution still changes in stable mode. WebGPU is unaffected.
   */
  readonly presentationResize?: 'auto' | 'direct' | 'stable';
  readonly toneMapping?: ToneMapping3D;
  readonly exposure?: number;
  readonly powerPreference?: 'default' | 'low-power' | 'high-performance';
  /**
   * Told of failures while updating or drawing, of a stopped loop, and of a lost WebGPU device that could not be
   * replaced. Without it they are thrown.
   */
  readonly onError?: (cause: unknown) => void;
  /**
   * Told each time the graphics device is lost. The app draws on by itself: on WebGPU it asks the browser for another
   * device, and on WebGL2 it waits for the browser to restore the context. Frames in between are not drawn.
   */
  readonly onDeviceLost?: (message: string) => void;
  /** Opt-in time-origin observations for the app's 3D animation-frame loop. */
  readonly onLoopTiming?: (sample: World3DLoopTiming) => void;
}
/** What a 3D app shows: its update, mixers and controls. */
export interface World3DShowOptions {
  /** Called every frame before animation and drawing. */
  readonly onUpdate?: (deltaSeconds: number, elapsedSeconds: number) => void;
  readonly onFrameTiming?: (sample: World3DViewTiming) => void;
  readonly mixers?: readonly AnimationMixer3D[];
  readonly controls?: OrbitControls3D;
}
/** A 3D app: its Engine, renderer and view, its quality and resolution, and calls that show a scene and start and stop it. */
export interface World3DApp extends Disposable {
  readonly engine: Engine;
  /** The Engine scope the app's view and renderer belong to. */
  readonly scope: Scope;
  readonly renderer: Renderer3D;
  /**
   * The backend in use. A WebGPU request falls back to WebGL2 when the browser has no adapter, gives none or no device
   * within three seconds each, or its renderer fails before it takes the canvas.
   */
  readonly backend: World3DBackend;
  /** True when WebGPU was asked for and WebGL2 is drawing instead. */
  readonly fellBack: boolean;
  readonly quality: World3DQuality;
  /** The share of the quality's pixel ratio drawn at, 1 without dynamic resolution. */
  readonly resolutionScale: number;
  /** Automatic policy's last full foreground window, in milliseconds. Absent while fixed or warming up. */
  readonly qualityStats?:
    | Readonly<{
        reason: string;
        effects: World3DQuality;
        frameMs: number;
        updateMs: number;
        submitMs: number;
        gpuMs: number | null;
        outcome: 'testing' | 'kept' | 'reverted' | null;
        beforeMs: number | null;
        afterMs: number | null;
      }>
    | undefined;
  /** The view showing now, if any. */
  readonly view: World3DView | undefined;
  /**
   * Locks the selected quality and applies its shadows, post-processing (multisampling of the scene included) and pixel ratio. Canvas
   * antialiasing and the atlas size stay.
   */
  setQuality(quality: World3DQuality): void;
  /** Shows a scene through a camera, replacing what was shown. The loop starts if it is not running. */
  show(scene: Scene3D, camera: Camera3D, options?: World3DShowOptions): World3DView;
  /** Starts or stops the frame loop. */
  start(): void;
  stop(): void;
}

/**
 * Draw one static loading picture before starting the game loop. Size the renderer, set the camera aspect
 * and populate the scene first. Keep them exclusive until this promise settles. This uploads real resources
 * and can change the canvas, render history and counters. It does not call game updates or advance a clock.
 * WebGPU also waits for submitted queue work. WebGL2 only confirms submission. Neither confirms scan-out.
 * Returns false on cancellation, device replacement or a failed draw. Cancellation cannot undo submitted work.
 * Errors from compilation, drawing or the queue propagate to the caller.
 */
export async function prepareFirstFrame3D(
  renderer: Renderer3D,
  scene: Scene3D,
  camera: Camera3D,
  signal?: AbortSignal
): Promise<boolean> {
  if (signal?.aborted) return false;
  const gpu = renderer as Renderer3D & { readonly device?: GPUDevice };
  const device = gpu.device;
  const current = (): boolean => !signal?.aborted && gpu.device === device;
  // An unsupported async compiler still permits a normal draw during loading.
  await renderer.preparePipelines?.(scene, camera);
  if (!current() || !renderer.render(scene, camera)) return false;
  if (device) await device.queue.onSubmittedWorkDone();
  return current();
}

/** How long a WebGPU request waits for the browser's adapter, and again for the renderer's device, before WebGL2 draws. */
const WEBGPU_WAIT_MS = 3000;
/**
 * How a lost WebGPU device is replaced: up to three requests for another, the later ones after these waits, and no
 * more than three losses within a minute before the app stops asking and tells `onError`.
 */
const WEBGPU_RESTORE = Object.freeze({ retryMs: [250, 1000], losses: 3, windowMs: 60000 } as const);
/** The value of `work`, or `late` when it has not settled within `milliseconds`. */
async function within<T, L>(work: Promise<T>, milliseconds: number, late: L): Promise<T | L> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<L>(resolve => (timer = setTimeout(() => resolve(late), milliseconds)))
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Whether the browser gives a WebGPU adapter within `WEBGPU_WAIT_MS`. Reading `navigator.gpu` is asked too, since a
 * page may have a getter there that throws; a page whose adapter never comes draws with WebGL2 rather than waiting.
 */
async function hasWebGPUAdapter(powerPreference: string | undefined): Promise<boolean> {
  try {
    const gpu = (globalThis as { navigator?: { gpu?: { requestAdapter(options?: object): Promise<unknown> } } })
      .navigator?.gpu;
    if (!gpu || typeof gpu.requestAdapter !== 'function') return false;
    const options = powerPreference && powerPreference !== 'default' ? { powerPreference } : undefined;
    const adapter = await within(gpu.requestAdapter(options), WEBGPU_WAIT_MS, null);
    return adapter !== null && adapter !== undefined;
  } catch {
    return false;
  }
}

/**
 * Failures of making a WebGPU renderer that come before it asks the canvas for a context, which leave the canvas free
 * for WebGL2: no WebGPU, no adapter, no device, or no context given. A device that is not given in time is one too.
 */
const WEBGPU_NOT_IN_TIME = Symbol('webgpu not in time');
const failedBeforeCanvas3D = (cause: unknown): boolean =>
  cause === WEBGPU_NOT_IN_TIME || (cause instanceof World3DError && cause.code === 'WORLD3D_CONTEXT_UNAVAILABLE');

// The factory always supplies these. Third-party renderers and older app implementations need not do so.
type BuiltInRenderer = Renderer3D &
  Required<Pick<Renderer3D, 'preparePipelines'>> & {
    readonly postProcess: PostProcessSettings3D & Required<Pick<PostProcessSettings3D, 'passes' | 'renderScale'>>;
  };
type BuiltInApp = World3DApp & { readonly renderer: BuiltInRenderer };

/**
 * Starts a World3D game on `canvas`: an Engine, a renderer for the chosen backend and quality, and a frame loop.
 * Call `show(scene, camera)` to draw. `dispose()` ends the loop, the view, the renderer and the Engine.
 */
export async function createWorld3DApp(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  options?: World3DAppOptions
): Promise<BuiltInApp>;
// Calls get the built-in defaults. Keep the original final overload for adapters typed with ReturnType.
export async function createWorld3DApp(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  options?: World3DAppOptions
): Promise<World3DApp>;
export async function createWorld3DApp(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  options: World3DAppOptions = {}
): Promise<BuiltInApp> {
  if (typeof canvas !== 'object' || canvas === null) throw new World3DError('WORLD3D_INPUT_INVALID', 'canvas');
  if (
    typeof options !== 'object' ||
    options === null ||
    (options.onLoopTiming !== undefined && typeof options.onLoopTiming !== 'function')
  )
    throw new World3DError('WORLD3D_INPUT_INVALID', 'options');
  if (
    options.presentationResize !== undefined &&
    options.presentationResize !== 'direct' &&
    options.presentationResize !== 'stable' &&
    options.presentationResize !== 'auto'
  )
    throw new World3DError('WORLD3D_INPUT_INVALID', 'presentation resize');
  // An option of the 2D game that a 3D picture does not follow: refused, so that it is not taken for one that works.
  if ((options as { readonly orientation?: unknown }).orientation !== undefined)
    throw new World3DError('WORLD3D_INPUT_INVALID', 'orientation');
  const asked = options.backend ?? pickWorld3DBackend(options.query);
  if (asked !== 'webgl2' && asked !== 'webgpu') throw new World3DError('WORLD3D_INPUT_INVALID', 'backend');
  const askedQuality = options.quality ?? 'auto';
  if (askedQuality !== 'auto' && !isQuality(askedQuality)) throw new World3DError('WORLD3D_INPUT_INVALID', 'quality');
  const fromAddress = askedQuality === 'auto' ? params(options.query)?.get('quality') : undefined;
  const fixed =
    askedQuality !== 'auto'
      ? askedQuality
      : isQuality(fromAddress)
        ? fromAddress
        : isQuality(options.storedQuality)
          ? options.storedQuality
          : undefined;
  const page = 'ownerDocument' in canvas ? canvas.ownerDocument : undefined;
  const software = fixed === undefined && isSoftwareRendered3D(page);
  const coarse = fixed === undefined && globalThis.matchMedia?.('(pointer: coarse)').matches === true;
  const memory = readDeviceMemory();
  let quality = fixed ?? pickWorld3DQuality({ query: '', softwareRenderer: software, coarsePointer: coarse });
  // Explicit settings own their policy. A touch screen starts conservatively.
  // A small browser window says nothing about the speed of its graphics device.
  const useDisplayTime = options.dynamicResolution === undefined || options.dynamicResolution === true;
  const automatic = fixed === undefined && !software && useDisplayTime;
  const ceiling = memory !== undefined && memory <= 4 ? 'medium' : 'high';
  let adaptation = automatic
    ? createAdaptiveQuality3D(coarse || mobileAppleWebKit3D(canvas) ? 'mobile' : 'desktop', quality, ceiling)
    : undefined;
  const preset = WORLD3D_QUALITY_PRESETS[quality];
  const timing =
    options.dynamicResolution === false
      ? undefined
      : resolutionTiming(options.dynamicResolution === true ? {} : options.dynamicResolution);
  const resolution = timing?.controller;
  const costs = automatic ? new AdaptiveFrame3D() : undefined;
  const effectsTier = () => adaptation?.effects ?? quality;
  const scale = () => adaptation?.scale ?? resolution?.scale ?? 1;

  let backend: World3DBackend =
    asked === 'webgpu' && (await hasWebGPUAdapter(options.powerPreference)) ? 'webgpu' : 'webgl2';
  const common = {
    canvas,
    antialias: preset.antialias,
    shadows: preset.shadows,
    shadowAtlasSize: preset.shadowAtlasSize,
    ...(options.toneMapping === undefined ? {} : { toneMapping: options.toneMapping }),
    ...(options.exposure === undefined ? {} : { exposure: options.exposure })
  };
  const engine = await createEngine({ host: createWorld3DHost(canvas) });
  let renderer: BuiltInRenderer;
  // Set once the app is made: asks for another device after the WebGPU renderer's is lost.
  let restoreDevice: (() => void) | undefined;
  try {
    let made: BuiltInRenderer | undefined;
    // A WebGPU renderer that comes after the wait is used if WebGL2 has not taken the canvas yet, and ended if it has.
    const late: { renderer?: BuiltInRenderer; abandoned: boolean } = { abandoned: false };
    if (backend === 'webgpu') {
      const { createWebGPURenderer3D } = await import('./WebGPURenderer3D.js');
      const making = createWebGPURenderer3D({
        ...common,
        ...(options.powerPreference && options.powerPreference !== 'default'
          ? { powerPreference: options.powerPreference }
          : {}),
        onDeviceLost(message) {
          options.onDeviceLost?.(message);
          restoreDevice?.();
        }
      });
      making.then(
        renderer => {
          if (late.abandoned) renderer.dispose();
          else late.renderer = renderer;
        },
        () => undefined
      );
      try {
        const result = await within(making, WEBGPU_WAIT_MS, WEBGPU_NOT_IN_TIME);
        // Once WebGL2 has the canvas, a device that comes later finds no WebGPU context and the renderer that asked for
        // it destroys it.
        if (result === WEBGPU_NOT_IN_TIME) throw WEBGPU_NOT_IN_TIME;
        made = result;
      } catch (cause) {
        // A WebGPU request falls back to WebGL2 while the canvas is free for it; after that the failure is told.
        if (!failedBeforeCanvas3D(cause)) throw cause;
        backend = 'webgl2';
      }
    }
    if (made === undefined) {
      const { createWebGL2Renderer3D } = await import('./WebGL2Renderer3D.js');
      if (late.renderer !== undefined) {
        // The WebGPU renderer came while that module loaded: it has the canvas, and draws after all.
        made = late.renderer;
        backend = 'webgpu';
      } else {
        // WebGL2 takes the canvas now, with no wait between; a WebGPU renderer that still comes is ended.
        late.abandoned = true;
        made = createWebGL2Renderer3D({
          ...common,
          presentationResize:
            options.presentationResize === undefined || options.presentationResize === 'auto'
              ? mobileAppleWebKit3D(canvas)
                ? 'stable'
                : 'direct'
              : options.presentationResize,
          ...(options.powerPreference ? { powerPreference: options.powerPreference } : {}),
          ...(options.onDeviceLost ? { onContextLost: () => options.onDeviceLost!('context lost') } : {})
        });
      }
    }
    renderer = made;
  } catch (cause) {
    await engine.dispose();
    throw cause;
  }
  const scope = engine.createScope();
  scope.use(renderer);
  const postDemand = new PostDemand3D();

  const apply = (next: World3DQualityPreset): void => {
    renderer.shadowsEnabled = next.shadows;
    const post = renderer.postProcess;
    post.enabled = next.post;
    post.bloom = next.bloom;
    post.ssao = next.ssao;
    post.fxaa = next.fxaa;
    post.msaa = next.msaa;
  };
  apply(preset);

  // An explicit write, even of the current value, takes ownership of that switch. Only install
  // accessors on this app's own newly created settings, before exposing them to the game.
  if (adaptation) {
    setDetailTier3D(renderer, quality);
    const post = renderer.postProcess;
    const originalLevels = post.bloomLevels;
    let authoredLevels: number | undefined;
    Object.defineProperty(post, 'bloomLevels', {
      enumerable: true,
      configurable: true,
      get: () =>
        authoredLevels ??
        (!adaptation || effectsTier() === 'high' ? originalLevels : effectsTier() === 'medium' ? 3 : 2),
      set: (value: number) => {
        authoredLevels = value;
      }
    });
    const follow = (
      owner: object,
      key: string,
      setting: 'shadows' | 'bloom' | 'fxaa' | 'msaa' | 'ssao'
    ): (() => boolean) => {
      let authored: boolean | undefined;
      Object.defineProperty(owner, key, {
        enumerable: true,
        configurable: true,
        get: () => authored ?? WORLD3D_QUALITY_PRESETS[setting === 'shadows' ? quality : effectsTier()][setting],
        set: (value: boolean) => {
          authored = value;
        }
      });
      return () => authored === true;
    };
    follow(renderer, 'shadowsEnabled', 'shadows');
    const effects = (['bloom', 'ssao', 'fxaa', 'msaa'] as const).map(key => follow(post, key, key));
    // Authored passes can keep the chain on. Strength values alone wait for the preset, as in Wing.
    let enabled: boolean | undefined;
    let captures = 0;
    suspendProbePost3D.set(renderer, () => {
      captures++;
      return () => {
        captures--;
      };
    });
    Object.defineProperty(post, 'enabled', {
      enumerable: true,
      configurable: true,
      get: () =>
        captures === 0 &&
        (enabled ??
          (WORLD3D_QUALITY_PRESETS[effectsTier()].post ||
            post.custom !== undefined ||
            post.dof ||
            post.outlineLayers !== 0 ||
            postDemand.needsChain(post) ||
            effects.some(active => active()))),
      set: (value: boolean) => {
        enabled = value;
      }
    });
  }

  let view: World3DView | undefined,
    loop: Disposable | undefined,
    disposed = false;
  const fail = (cause: unknown): void => {
    if (!options.onError) throw cause;
    options.onError(cause);
  };
  const resize = (camera: Camera3D): void => {
    const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
    // With the scene drawn smaller than the output anyway, its size gives way and the canvas keeps every pixel.
    const inside = postDemand.scalesInside(renderer.postProcess);
    setDynamicScale3D(renderer.postProcess, inside ? scale() : 1);
    const ratio = Math.min(dpr, WORLD3D_QUALITY_PRESETS[quality].pixelRatio) * (inside ? 1 : scale());
    renderer.resizeToDisplaySize(ratio);
    const drawn = renderer.renderSize ?? renderer.canvas;
    if (drawn.height > 0) camera.aspect = drawn.width / drawn.height;
  };

  // Sample the source clock once per drawn frame. Gameplay ticks can be stretched, skipped or
  // split by time scaling. Pauses, device loss and changes of view break the sample window.
  let previous: number | undefined;
  let lastScene: Scene3D | undefined;
  let lastCamera: Camera3D | undefined;
  let lastWidth = 0,
    lastHeight = 0,
    lastUpdate = 0,
    lastSubmit = 0;
  const interrupt = (): void => {
    previous = undefined;
    lastScene = undefined;
    lastCamera = undefined;
    costs?.reset();
    adaptation?.reset();
    timing?.interrupt();
  };
  const source = {
    clock: engine.clock,
    advanceTime(seconds: number): void {
      const current = view;
      const frame = renderer.info.frame;
      costs?.begin();
      const tick = engine.advanceTime(seconds);
      if (
        !tick ||
        !current ||
        current !== view ||
        current.paused ||
        !loop ||
        page?.hidden ||
        (adaptation && !costs?.drawn) ||
        renderer.info.frame === frame
      ) {
        interrupt();
        return;
      }
      // Use the CSS presentation size only to discard resize transients.
      // Reading the backing size here would also discard our own adjustments.
      const width = 'clientWidth' in canvas ? canvas.clientWidth : 0;
      const height = 'clientHeight' in canvas ? canvas.clientHeight : 0;
      const update = costs?.updateMs ?? 0,
        submit = costs?.submitMs ?? 0;
      if (lastScene !== current.scene || lastCamera !== current.camera || width !== lastWidth || height !== lastHeight)
        interrupt();
      if (previous !== undefined) {
        const delta = seconds - previous;
        if (!adaptation) resolution?.update(delta);
        else {
          // RAF spacing includes the work performed by the preceding frame.
          const gpu = costs?.poll(renderer, seconds, adaptation.needsGpuSample);
          const next = adaptation.update(delta, lastUpdate, lastSubmit, gpu, costs?.postBound);
          if (next !== quality) {
            quality = next;
            setDetailTier3D(renderer, quality);
          }
        }
      }
      previous = seconds;
      lastScene = current.scene;
      lastWidth = width;
      lastHeight = height;
      lastCamera = current.camera;
      lastUpdate = update;
      lastSubmit = submit;
    }
  };

  const app: BuiltInApp = {
    engine,
    scope,
    renderer,
    backend,
    fellBack: asked === 'webgpu' && backend === 'webgl2',
    get quality() {
      return quality;
    },
    get qualityStats() {
      return adaptation?.stats;
    },
    get resolutionScale() {
      return scale();
    },
    get view() {
      return view;
    },
    setQuality(next: World3DQuality): void {
      if (!isQuality(next)) throw new World3DError('WORLD3D_INPUT_INVALID', 'quality');
      interrupt();
      if (view) adaptiveViews3D.delete(view);
      adaptation = undefined;
      setDetailTier3D(renderer, 'high');
      quality = next;
      apply(WORLD3D_QUALITY_PRESETS[next]);
      resolution?.reset();
    },
    show(scene: Scene3D, camera: Camera3D, show: World3DShowOptions = {}): World3DView {
      if (disposed) throw new World3DError('WORLD3D_DISPOSED', 'app');
      if (view) adaptiveViews3D.delete(view);
      view?.dispose();
      interrupt();
      resolution?.reset();
      const created = new World3DView(engine, scope, {
        renderer,
        scene,
        camera,
        autoResize: false,
        ...(show.mixers ? { mixers: show.mixers } : {}),
        ...(show.controls ? { controls: show.controls } : {}),
        ...(show.onFrameTiming === undefined ? {} : { onFrameTiming: show.onFrameTiming }),
        ...(options.onError ? { onError: options.onError } : {}),
        onUpdate(deltaSeconds, elapsedSeconds) {
          // Custom resolution policies retain their old tick contract. In a manually driven
          // view there is no display interval to infer from a scaled simulation step.
          if (!useDisplayTime || (!loop && engine.clock.timeScale === 1)) resolution?.update(deltaSeconds);
          resize(created.camera);
          show.onUpdate?.(deltaSeconds, elapsedSeconds);
        }
      });
      if (adaptation && costs) adaptiveViews3D.set(created, costs);
      view = created;
      app.start();
      return created;
    },
    start(): void {
      if (disposed) throw new World3DError('WORLD3D_DISPOSED', 'app');
      loop ??= startWorld3DLoop(
        useDisplayTime ? source : engine,
        cause => {
          loop = undefined;
          interrupt();
          fail(cause);
        },
        options.onLoopTiming === undefined ? {} : { onFrameTiming: options.onLoopTiming }
      );
    },
    stop(): void {
      loop?.dispose();
      loop = undefined;
      interrupt();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      setDetailTier3D(renderer, 'high');
      app.stop();
      if (view) adaptiveViews3D.delete(view);
      view?.dispose();
      view = undefined;
      // Closing the Engine closes its scopes, which dispose the renderer.
      void engine.dispose();
    }
  };
  if (backend === 'webgpu') {
    // The frame loop and the view go on through a loss: frames are refused until the renderer has another device.
    const gpu = renderer as WebGPURenderer3D,
      losses: number[] = [];
    const tell = (cause: unknown): void => {
      if (options.onError) options.onError(cause);
      else
        queueMicrotask(() => {
          throw cause;
        });
    };
    const attempt = (tries: number): void => {
      gpu.restoreDevice().catch((cause: unknown) => {
        // Ended, or given a device by another call meanwhile.
        if (disposed || !gpu.isDeviceLost) return;
        const wait = WEBGPU_RESTORE.retryMs[tries];
        if (wait !== undefined) setTimeout(() => !disposed && gpu.isDeviceLost && attempt(tries + 1), wait);
        else tell(new World3DError('WORLD3D_CONTEXT_LOST', 'webgpu device could not be replaced', cause));
      });
    };
    restoreDevice = () => {
      if (disposed) return;
      const now = performance.now();
      while (losses.length > 0 && now - losses[0]! > WEBGPU_RESTORE.windowMs) losses.shift();
      if (losses.length >= WEBGPU_RESTORE.losses) {
        tell(new World3DError('WORLD3D_CONTEXT_LOST', 'webgpu device lost too often to replace'));
        return;
      }
      losses.push(now);
      attempt(0);
    };
    // A device lost while the app was being made.
    if (gpu.isDeviceLost) restoreDevice();
  }
  return app;
}
