// SPDX-License-Identifier: Apache-2.0
// A game in a page from one call: a Host chosen for the browser, an Engine, a scope, pointer and keyboard input and
// a frame loop, each made the way its own entry makes it, and all of them ended by one dispose.
import { EgretError, requestDisplayFrame } from '@egret/runtime';
import { createEngineForProfile, SHARED_FRAME_PROFILE_2D } from '@egret/engine';
import type {
  AssetLease,
  CompressedImageFormat2D,
  DisplayObject,
  DiagnosticHandler,
  Engine,
  Scope,
  Stage,
  SharedFrameOptions2D,
  SharedRenderFrame2D,
  Texture,
  WritableTexture
} from '@egret/engine';
import { insufficientWebGPULimit, readWebGPULimits } from '../shared/webgpuLimits.js';
import { createBrowserTextWork } from '../text/browserTextWork.js';
import type { CanvasWorkSchedule } from '../text/browserTextWork.js';
import { createBrowserStaticLayers } from '../shared/browserStaticLayers.js';
import type { BrowserGameStaticLayers } from '../shared/browserStaticLayers.js';
import { createGameTextures } from './BrowserGameTextures.js';
import { readBrowserKtx2Options } from '../ktx2/ktx2Textures.js';
import type { BrowserKtx2Options } from '../ktx2/BrowserKtx2.js';
import { createGameFrameUsage, heldTooMuch, waitsForRoom } from './browserGameFrameUsage.js';
import type { BrowserGameFrameUsage, BrowserGameWarning } from './browserGameFrameUsage.js';
import type { StaticGraphicsTextureOptions } from '../shared/staticGraphicsTexture.js';
import type { SharedHostResourceStatus, SharedTextureStatus } from '../shared/sharedDeviceSession.js';
import { boundsOf } from '../internal/stageQueries.js';
import { createTextRasterCache } from '@egret/engine/text';
import type { TextRasterCache } from '@egret/engine/text';
import { createGameLabels } from './browserGameLabels.js';
import type { BrowserGameAtlasLabel, BrowserGameLabel, BrowserGameLabelCreateOptions } from './browserGameLabels.js';
import type { BrowserGameParagraphLabel, BrowserGameParagraphLabelCreateOptions } from './browserGameParagraph.js';
import type { BrowserGameGlyphFont, BrowserGameGlyphFontOptions } from './browserGameGlyphFont.js';
import { createBrowserFrameLoop } from '../loop.js';
import type { BrowserFrameLoop, BrowserFrameLoopOptions, BrowserFrameTiming } from '../loop.js';
import { createBrowserPointerInput } from '../pointer.js';
import type { PointerInput } from '../pointer.js';
import { releaseBrowserPointerHost } from '../input/BrowserPointerInput.js';
import { createBrowserKeyboardInput } from '../keyboard.js';
import type { KeyboardInput } from '../keyboard.js';
import type { createBrowserHoverInput } from '../hover.js';

/** The hover and wheel input of the page, as `createBrowserHoverInput` of `@egret/engine/web/hover` makes it. */
type BrowserGameHoverInput = ReturnType<typeof createBrowserHoverInput>;
import { createBrowserStatsPanel } from './BrowserStatsPanel.js';
import type { BrowserStatsPanel } from './BrowserStatsPanel.js';
import { planScreen } from '../screen.js';
import { canvasTurn, stagePoint, uprightSize } from '../shared/canvasTurn.js';
import { fitGameCanvas } from './browserGameScreen.js';
import { framePixels } from './browserGameDensity.js';
import type { ScreenFit, ScreenInsets, ScreenPlan, ScreenSize, ScreenUiScale } from '../screen.js';
import type { SharedWebGL2StartupTiming, SharedWebGL2PageBatching } from '../webgl2.js';

export type {
  BrowserGameAtlasLabel,
  BrowserGameLabel,
  BrowserGameLabelCreateOptions,
  BrowserGameLabelOptions
} from './browserGameLabels.js';
export type { BrowserGameFrameUsage, BrowserGameWarning } from './browserGameFrameUsage.js';
/** Which GPU interface a browser game draws with. */
export type BrowserGameBackend = 'webgpu' | 'webgl2';
/**
 * How the canvas fills the element it is in: not at all, whole inside it, covering it, stretched to it, filling it with
 * a stage that grows around the design (`'expand'`), or filling it as the stage scale modes of Egret 5 did
 * (`'fixedWidth'`, `'fixedHeight'`, `'fixedNarrow'`, `'fixedWide'`; see `planScreen` of `@egret/engine/web/screen`).
 */
export type BrowserGameFit = 'none' | 'cover' | 'stretch' | ScreenFit;
const GAME_FITS: readonly BrowserGameFit[] = [
  'none',
  'contain',
  'cover',
  'stretch',
  'expand',
  'fixedWidth',
  'fixedHeight',
  'fixedNarrow',
  'fixedWide'
];
/** The fits of which the stage follows the plan of the screen, its size included. */
const plannedFit = (fit: BrowserGameFit): ScreenFit | undefined =>
  fit === 'none' || fit === 'cover' || fit === 'stretch' ? undefined : fit;
/** A browser game to make: its canvas and size, its backend and colors, its update, its input and stats, and how it fits the page. */
/** Continuous presentation or a retained frame, with the same simulation clock in either mode. */
export type BrowserGameRenderMode = 'continuous' | 'on-demand';
/** Wall-clock preparation durations, and the first accepted SDK submission (not GPU completion or presentation). */
export interface BrowserGameStartupTiming {
  readonly backendSelectMs: number;
  readonly backendModuleMs: number;
  readonly hostCreateMs: number;
  readonly engineOpenMs: number;
  readonly setupMs: number;
  readonly readyMs: number;
  readonly firstSubmitMs?: number;
  readonly webgl2?: SharedWebGL2StartupTiming;
}
/** A loop sample with a frame refused for holding too much distinguished from a submitted frame. */
export interface BrowserGameFrameTiming extends Omit<BrowserFrameTiming, 'outcome'> {
  readonly outcome: Exclude<BrowserFrameTiming['outcome'], 'rendered'> | 'submitted' | 'refused';
  /** Only for this loop's own submitted frame with measureSharedFrames enabled. */
  readonly preparation?: NonNullable<BrowserGameFrameUsage['preparation']>;
}
export interface BrowserGameOptions {
  /** The canvas the game is drawn on. The page gives it its size on the screen. */
  readonly canvas: HTMLCanvasElement;
  /** The size of the stage, in the game's own units, whatever the size of the canvas on the page. */
  readonly width: number;
  readonly height: number;
  /** "auto", unless given: WebGPU when the probe device meets the 2D limits, WebGL2 otherwise. */
  readonly backend?: 'auto' | BrowserGameBackend;
  /**
   * Canvas pixels for each unit of the canvas's own width. The device's ratio unless given, and then never more than 2;
   * 1 with `wholeScale`, which takes no other.
   */
  readonly pixelRatio?: number;
  /**
   * With a fit other than "none", "cover" and "stretch": a stage unit covers a whole number of the device's pixels, the
   * canvas is drawn at a pixel a unit and enlarged without smoothing, and what the whole steps leave of the element is
   * bars. For pixel art. False unless given.
   */
  readonly wholeScale?: boolean;
  /** What a frame is cleared to before the stage is drawn: 0x000000 and 1 unless given. */
  readonly clearColor?: number;
  readonly clearAlpha?: number;
  /**
   * Where translucent draws mix with what is under them: "linear" light unless given, or the stored "srgb"
   * codes, as a 2D canvas and Egret 5 mix them, so a faint white over a dark ground stays faint.
   */
  readonly blendSpace?: 'linear' | 'srgb';
  /**
   * Whether render effects are drawn: blurs, colour matrices, glows, outlines, and masks of images or of shapes.
   * A frame has at most 32 nodes with one, nested at most 4 deep; one with more is not drawn, and the loop goes on.
   * Off unless given; a frame with an effect is refused without it.
   */
  readonly effects?: boolean;
  /** Opt into explicit retained GPU background placements, on either backend. */
  readonly staticLayers?: boolean;
  /** On demand retains the last frame until visual, screen, native-generation or explicit invalidation changes. */
  readonly renderMode?: BrowserGameRenderMode;
  /**
   * The most steps and frames a second, a number from 10 to 1000: 30 spares a phone's battery and keeps it cooler. It
   * sets how often the game steps, not how fast it goes: `update` is given the time since the step before. Without it
   * every frame of the display is one, 120 a second on a 120 Hz screen. `game.frameRate` changes it later.
   */
  readonly frameRate?: number | undefined;
  /** Opt-in Canvas text work budget (milliseconds between display frames, > 0 and <= 16). */
  readonly textWorkBudgetMs?: number;
  /** With a budget, pace new Canvas jobs only while this predicate returns true. */
  readonly textWorkBudgetWhen?: () => boolean;
  /** Opt-in CPU frame timing; submitted does not mean GPU complete or presented. */
  readonly onFrameTiming?: (sample: BrowserGameFrameTiming) => void;
  /** Report shared 2D preparation counts on either backend and bounded WebGL2 Host phase samples. */
  readonly measureSharedFrames?: boolean;
  /** WebGL2-only: single-page omits the multi-page shader at startup, trading extra draws across pages. */
  readonly webgl2PageBatching?: SharedWebGL2PageBatching;
  /** WebGL2 loop only. Use one pending frame to reuse a full-size drawing target. Defaults to two. */
  readonly webgl2MaxPendingFrames?: 1 | 2;
  /** WebGL2-only: `'hardware'` uses GPU `SRGB8_ALPHA8` page textures and TMU filtering; `'exact'` is the default. */
  readonly webgl2Sampling?: 'exact' | 'hardware';
  /** One step of the game, called before each frame with the seconds since the step before. */
  readonly update?: (deltaSeconds: number) => void;
  /** Presentation-only work after frame admission, before capture. */
  readonly beforeRender?: BrowserFrameLoopOptions<unknown>['beforeRender'];
  /** Synchronous presentation work after this turn's primary submission or retention. */
  readonly afterFrame?: BrowserFrameLoopOptions<unknown>['afterFrame'];
  /** Optional bounded recovery of a render failure. Game logic and preparation errors still stop the loop. */
  readonly renderRetry?: BrowserFrameLoopOptions<unknown>['renderRetry'];
  /** Told once of what stopped the game's loop. Without it the failure is thrown where the console shows it. */
  readonly onError?: (error: unknown) => void;
  /**
   * Told of what a game should know before it shows: a frame near its limit of images, a frame not drawn for holding
   * more images, effects or shapes than a frame may, a label whose words could not be drawn. Each is told when it
   * begins, not on every frame. Without it they are not told: the engine writes nothing to the console. A game that is
   * to stop where a frame holds too much stops here.
   */
  readonly onWarning?: (warning: BrowserGameWarning) => void;
  /** Touch, mouse and pen on display objects, and the keyboard. Both are made unless false is given. */
  readonly pointer?: boolean;
  readonly keyboard?: boolean;
  /**
   * Hover and the mouse wheel over display objects, as `createBrowserHoverInput` makes them: what a scroll control's
   * `wheel` and a button's hover look need. Made only when true is given; its module is loaded only then.
   */
  readonly hover?: boolean;
  /**
   * The most display nodes the pointer and hover input the game makes may visit to find what a contact is over: their
   * `maxNodes`, a whole number from 1 to 65,536. Each input's own default, 65,536, when not given.
   */
  readonly inputMaxNodes?: number;
  /** A panel over the canvas with frames a second, what a frame holds and how busy the Host is. Not made unless true is given. */
  readonly stats?: boolean;
  /**
   * "none" unless given. The canvas is sized inside `fitTo`, or its parent element, and again whenever that changes
   * size. With "expand" the stage keeps the scale at which `width` × `height` fits whole and grows to fill the element,
   * so `game.screen` gives a stage at least that size, and the design in its middle.
   */
  readonly fit?: BrowserGameFit;
  readonly fitTo?: HTMLElement;
  /**
   * The stage's size while the element is taller than it is wide, with a fit other than "none", "cover" and
   * "stretch". `width` × `height` otherwise. The stage changes size when the element changes shape;
   * `game.onScreenChange` tells of it.
   */
  readonly portrait?: ScreenSize;
  /**
   * The orientation the game is made for, with any fit other than "none". "any" unless given: the element is filled
   * whatever its shape. With "portrait" or "landscape", an element of the other shape shows the game a quarter turned on
   * a device whose main pointer is a finger, so that it fills the element and the player turns the device: the stage is
   * planned for the element turned, "landscape" clockwise and "portrait" the other way. Input, `toStage`, the safe part,
   * and the text fields, semantic tree and stats panel the engine lays over the canvas are turned with it; elements of
   * the page's own over the canvas are not. Beside a mouse the game stays upright, in the largest box of its design's
   * shape in the middle of the element. While text is typed in a field of the page the game stays turned, or not turned,
   * as it was. In a mini-game the host turns the screen, and this changes nothing.
   */
  readonly orientation?: 'any' | 'portrait' | 'landscape';
  /**
   * What covers the edges of the element, in CSS pixels, for `game.screen.safe`. The page's own `safe-area-inset`
   * values unless given, which the page has when its viewport meta tag says `viewport-fit=cover`. A page whose
   * `globalThis.__egretAgent` has `insets` (`{ top, right, bottom, left }`, CSS pixels of the window) takes those as the
   * window's instead: a tool stands in that way for the notch and the home bar of a phone a headless browser lacks.
   */
  readonly insets?: ScreenInsets;
  /** Bounds CSS pixels per interface unit for the filling fits. The stage and all input follow the new plan. */
  readonly uiScale?: ScreenUiScale;
  /** The loop starts at once unless false is given; then `game.loop.start()` starts it. */
  readonly autoStart?: boolean;
  /**
   * What `loadTexture` transcodes KTX2 pictures with, which it knows by their first bytes: `{ transcoder }` of
   * `@egret/engine/web/ktx2`, which the game uses and does not close, or `{ transcoderUrl, wasmUrl, workers }`, the
   * addresses of the official `basis_transcoder.js` and `basis_transcoder.wasm` the page hosts, of which the game makes
   * `createBasisWorkerTranscoder2D` when it loads its first KTX2 picture and which it closes when it ends. Without it a
   * KTX2 picture is refused with `KTX2_TRANSCODER_REQUIRED`.
   */
  readonly ktx2?: BrowserKtx2Options;
}
/** A game in a canvas: its Engine, host and stage, its frame loop and input, and calls that load textures and make labels. */
export interface BrowserGame {
  /** Request a new frame in on-demand mode; useful for presentation data outside the display tree. */
  invalidate(): void;
  getStartupTiming(): BrowserGameStartupTiming;
  readonly backend: BrowserGameBackend;
  readonly engine: Engine;
  /**
   * The Host that draws: its status says what it holds and what last went wrong, and `compressedPageFormats` the block
   * formats its context or device samples now, none while it is lost. It ends with the game.
   */
  readonly host: {
    getStatus(): { readonly pendingFrames: number };
    whenIdle(): Promise<void>;
    readonly compressedPageFormats?: readonly CompressedImageFormat2D[];
    /** Where the memory of the game's images is: in the page, on the graphics device, and on the way there. */
    getTextureStatus?(): SharedTextureStatus;
    /** What the Host holds and has done; `resources.shaders` counts custom shaders and the copies made for `screen`. */
    getSharedStatus?(): { readonly resources: SharedHostResourceStatus };
  };
  /** Available only on opted-in games, on WebGL2 and WebGPU alike. Other games keep their original rendering path. */
  readonly staticLayers?: BrowserGameStaticLayers;
  /** The stage of the Engine: what is added to it is drawn. */
  readonly stage: Stage;
  /** A scope for what the game creates. It is disposed with the game. */
  readonly scope: Scope;
  /** The frame the loop draws: the stage's size and what it is cleared to. */
  readonly frame: SharedFrameOptions2D;
  /**
   * Where the stage is on the screen now: its size in stage units, the scale, the design's place on it and the part
   * no notch or home bar covers. With a fit other than "none", "cover" and "stretch" it follows the element;
   * otherwise the stage is `width` × `height` and all of it is safe.
   */
  readonly screen: ScreenPlan;
  /** Calls `listener` with the new plan after the stage size, CSS scale or safe part changes. Returns its removal. */
  onScreenChange(listener: (screen: ScreenPlan) => void): () => void;
  /**
   * Calls `listener` with `'lost'` when the game finds that the browser has taken its WebGL2 context or WebGPU device,
   * and with `'restored'` once it has drawn the first frame on the context or device its Host made again: pointer and
   * hover input are resumed by then, and layers of `staticLayers` are stale, to be baked again and placed anew.
   * Returns its removal; the listeners end with the game. A listener that throws is told to `onError`, or to the page,
   * and the other listeners and the game go on. When `onError` throws as well, the page is told of both.
   */
  onContextChange(listener: (change: 'lost' | 'restored') => void): () => void;
  readonly loop: BrowserFrameLoop;
  /**
   * The most steps and frames a second, as the option `frameRate` gives it, or undefined for every frame of the display.
   * It can be set at any time. A number outside 10 to 1000 is refused.
   */
  frameRate: number | undefined;
  readonly pointer: PointerInput | undefined;
  readonly keyboard: KeyboardInput | undefined;
  /** The hover and wheel input, when `hover: true` was given. */
  readonly hover: BrowserGameHoverInput | undefined;
  readonly stats: BrowserStatsPanel | undefined;
  /**
   * Loads a PNG, JPEG, WebP, GIF, AVIF or KTX2 image and gives the lease of its texture, for `new Bitmap(lease)` or
   * `graphics.beginBitmapFill(lease)`. The lease belongs to the game's scope. The same address loaded twice is one texture.
   * The format is read from the first bytes, not the address. A KTX2 picture is transcoded with the `ktx2` option for
   * the formats the Host samples as it is decoded, to compressed blocks, or to RGBA pixels when the Host lists none; a
   * texture of blocks has no pixels to read, and its size is the picture's even where its blocks cover a little more.
   */
  loadTexture(url: string): Promise<AssetLease<Texture>>;
  /**
   * The lease of a texture of pixels painted in code: `width` × `height` pixels of 4 bytes each, red, green, blue and
   * alpha, rows from the top, alpha not multiplied in (as `ImageData` holds them). The bytes are copied, so the array can
   * be changed after. At most 4,096 pixels on an edge. The lease belongs to the game's scope; each
   * call is a texture of its own, ended with its lease.
   */
  textureFromPixels(
    width: number,
    height: number,
    pixels: Uint8Array | Uint8ClampedArray
  ): Promise<AssetLease<Texture>>;
  /**
   * The lease of a texture of what a canvas holds now, as `textureFromPixels` of its pixels. A canvas with a 2D context,
   * or none yet, is read with that context; one drawn by WebGL or WebGPU is copied through a 2D canvas first. To scale
   * down a larger picture, or read an image or bitmap, `textureFromCanvas` of `@egret/engine/web/kit` gives a texture.
   */
  textureFromCanvas(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<AssetLease<Texture>>;
  /** Bake a genuine detached solid Graphics tree into an independent texture lease. One pending bake per game. */
  textureFromStaticGraphics(root: DisplayObject, options: StaticGraphicsTextureOptions): Promise<AssetLease<Texture>>;
  /**
   * The lease of a transparent texture to write pixels to, a rectangle at a time, with `lease.value.write(region,
   * pixels)`: only what was written since the last frame is sent to the graphics device. The lease belongs to the
   * game's scope. At most 4,096 pixels on an edge.
   */
  createWritableTexture(width: number, height: number): Promise<AssetLease<WritableTexture>>;
  /**
   * Uploads textures to the graphics device now, a few milliseconds at a time between frames, so that the frame that
   * first draws them has no pixels to send: call it before a scene, behind a loading screen. Resolves with `true` once
   * all are there. `false` says that some are not, because there was no room for them or the game ended first: they are
   * uploaded when they are drawn. Prepared pages stay for about a minute while nothing draws them. Give `mipmaps` for
   * textures of materials that sample smaller copies. Textures the game loads are uploaded in idle time without this
   * call, as far as there is room to spare.
   */
  prepareTextures(
    textures: readonly (Texture | AssetLease<Texture>)[],
    options?: { readonly mipmaps?: boolean }
  ): Promise<boolean>;
  /** A line of text for the stage. The first call loads the page's text rasterizer. */
  createLabel(options?: BrowserGameLabelCreateOptions): Promise<BrowserGameLabel>;
  /**
   * A line of text drawn on a page of images it shares with other such labels, so that many short labels on one screen
   * take a few images and are drawn together, and give back their place in the text cache once drawn. The words
   * are drawn as `createLabel` draws them. A label's display, its parent or an ancestor disposed ends it.
   */
  createAtlasLabel(options?: BrowserGameLabelCreateOptions): Promise<BrowserGameAtlasLabel>;
  /** The same optional budget for a caller-owned Canvas paragraph provider; owned by the game. */
  readonly scheduleTextWork?: CanvasWorkSchedule;
  /** Measured, width-wrapped text using the existing Canvas paragraph provider and cache. */
  createParagraphLabel(options: BrowserGameParagraphLabelCreateOptions): Promise<BrowserGameParagraphLabel>;
  /** Build one reusable immutable page of fixed-advance glyphs for ordinary BitmapText counters. */
  createGlyphFont(options: BrowserGameGlyphFontOptions): Promise<BrowserGameGlyphFont>;
  /** What the last frame drawn held of a frame's images. */
  getFrameUsage(): BrowserGameFrameUsage;
  /**
   * Draws one frame as the game's loop draws it, for a loop of the game's own: it ends labels whose display is gone,
   * measures what the frame holds, and leaves a frame of more images, effects or shapes than a frame may hold undrawn,
   * with a warning, and gives undefined for it, as it does while more than 64 MiB of new pictures are sent ahead of a
   * frame. Other failures are thrown.
   */
  drawFrame(frame: SharedFrameOptions2D): SharedRenderFrame2D | undefined;
  /**
   * Text scheduler and logical cache accounting. Available before the first label is prepared. A label whose display
   * was disposed, or taken off a parent that was then disposed, is ended first, so its place in the cache is counted
   * as given back.
   */
  getLabelStatus(): Readonly<{
    drawing: number;
    queued: number;
    refusals: number;
    releasedRasters: number;
    cache: ReturnType<TextRasterCache['getStatus']> | undefined;
    /** Labels of `createAtlasLabel` that are drawn, the shared pages that hold them, and those still being drawn. */
    atlasLabels: number;
    atlasPages: number;
    atlasPending: number;
  }>;
  /**
   * Stage units in one CSS pixel as the canvas is shown now, the larger of across and down: `44 * game.unitsPerCssPixel`
   * is a touch target a finger can hit. 1 before the canvas is laid out.
   */
  readonly unitsPerCssPixel: number;
  /**
   * Gives a display object a hit area at least `cssPixels` (44 unless given) square as the canvas is shown now, centred
   * on what it draws and never smaller than it, so a small icon is as easy to press as a finger needs. Call it again
   * after the node, its ancestors or the canvas change transform or size. Returns the area, in the node's own units.
   */
  padHitArea(
    node: DisplayObject,
    cssPixels?: number
  ): { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  /** A place in the page, as a pointer event gives it in `clientX` and `clientY`, as a place on the stage. */
  toStage(clientX: number, clientY: number): { x: number; y: number };
  /** Stops the loop and ends the input, the scope, the Engine and its Host. */
  dispose(): Promise<void>;
}

const invalid = (): EgretError => new EgretError('BROWSER_GAME_OPTIONS_INVALID');
const whole = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
/** The most frames a second, as given; what the loop would refuse is refused here, with the game's own code. */
function readFrameRate(value: number | undefined): number | undefined {
  if (value === undefined || (finite(value) && value >= 10 && value <= 1000)) return value;
  throw new EgretError('BROWSER_GAME_OPTIONS_INVALID', {
    cause: new Error('frameRate is a number from 10 to 1000 frames a second, or undefined for no limit')
  });
}

// WebKit may discard a one-off frame or stop presenting after a backing resize. Chromium also advertises
// AppleWebKit in its compatibility UA; these presentation policies apply only to WebKit.
function isWebKitBrowser(): boolean {
  const userAgent = globalThis.navigator?.userAgent ?? '';
  return /AppleWebKit\//.test(userAgent) && !/(?:Chrome|Chromium|Edg|OPR|SamsungBrowser)\//.test(userAgent);
}

/** How long the picture before a scene of many new images may stay while they are uploaded. */
const LARGE_FRAME_WAIT_MS = 250;
/** How long `'auto'` waits for the browser to give a WebGPU adapter and a device of it before it draws with WebGL2. */
const WEBGPU_WAIT_MS = 3000;

/** What `'auto'` found of WebGPU: usable, absent, or present and failing, with what went wrong for the warning. */
interface WebGPUProbe {
  readonly usable: boolean;
  readonly trouble?: { readonly reason: string; readonly cause?: unknown };
}

/**
 * Whether WebGPU works here, asked without touching the canvas, which can hold one kind of context only: the page's
 * `navigator.gpu` is read, an adapter is asked for, and a device of it is made, with the features the Host asks for,
 * and destroyed again, all within `WEBGPU_WAIT_MS`. A page without WebGPU or without an adapter has none to use; a read
 * that throws, a request that is refused and a wait that runs out are troubles a game is warned of.
 */
async function probeWebGPU(): Promise<WebGPUProbe> {
  type Device = { readonly limits: GPUSupportedLimits; destroy?(): void } | null | undefined;
  type Adapter = {
    readonly features?: unknown;
    requestDevice(descriptor: { readonly requiredFeatures: string[] }): Promise<Device>;
  };
  type Gpu = { requestAdapter(): Promise<Adapter | null | undefined> };
  const trouble = (reason: string, cause?: unknown): WebGPUProbe => ({
    usable: false,
    trouble: cause === undefined ? { reason } : { reason, cause }
  });
  const asked = (async (): Promise<WebGPUProbe> => {
    let gpu: Gpu | null | undefined;
    try {
      gpu = (globalThis.navigator as { readonly gpu?: Gpu | null } | undefined)?.gpu;
    } catch (cause) {
      return trouble('reading navigator.gpu threw', cause);
    }
    if (gpu === undefined || gpu === null) return { usable: false };
    let adapter: Awaited<ReturnType<Gpu['requestAdapter']>>;
    try {
      adapter = await gpu.requestAdapter();
    } catch (cause) {
      return trouble('the browser refused an adapter', cause);
    }
    if (adapter === undefined || adapter === null) return { usable: false };
    let device: Device;
    try {
      // Made as the WebGPU Host makes its own, with each block-compression family the adapter offers, so a device the
      // Host could not make is found here, before the canvas is given to WebGPU.
      const offered = adapter.features;
      const has =
        typeof offered === 'object' && offered !== null ? (offered as { readonly has?: unknown }).has : undefined;
      const requiredFeatures = [
        'texture-compression-astc',
        'texture-compression-bc',
        'texture-compression-etc2'
      ].filter(feature => typeof has === 'function' && has.call(offered, feature) === true);
      device = await adapter.requestDevice({ requiredFeatures });
    } catch (cause) {
      return trouble('the browser refused a device', cause);
    }
    if (device === undefined || device === null) return trouble('the browser gave no device');
    // A successful request alone does not guarantee the 2D pipeline fits. The canvas is still free here.
    try {
      const insufficient = insufficientWebGPULimit(readWebGPULimits(device.limits));
      if (insufficient) throw insufficient;
      return { usable: true };
    } catch (cause) {
      return trouble('the WebGPU device did not meet the 2D limits', cause);
    } finally {
      // A late device is ours too, even when the wait has already selected WebGL2.
      try {
        device.destroy?.();
      } catch {
        /* A device that cannot be destroyed is the browser's to end. */
      }
    }
  })();
  let timer: number | undefined;
  const waited = new Promise<WebGPUProbe>(resolve => {
    const late = (): void =>
      resolve(trouble('the browser gave no adapter and device within ' + WEBGPU_WAIT_MS + ' ms'));
    // The one timer a game starts: this bounded wait, cleared as soon as the browser answers.
    timer = setTimeout(late, WEBGPU_WAIT_MS);
  });
  try {
    return await Promise.race([asked, waited]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Whether the page has the GPUDevice interface a WebGPU Host reads to watch the device it makes, and to make another
 * when that one is lost. Browsers with WebGPU have it; where it is missing the Host is made without recovery, as before.
 */
function nativeDeviceInterface(): boolean {
  try {
    const device = (globalThis as { readonly GPUDevice?: unknown }).GPUDevice;
    if (typeof device !== 'function') return false;
    const prototype = (device as { readonly prototype?: unknown }).prototype;
    if (prototype === null || typeof prototype !== 'object') return false;
    return (
      typeof Object.getOwnPropertyDescriptor(prototype, 'lost')?.get === 'function' &&
      typeof Object.getOwnPropertyDescriptor(prototype, 'limits')?.get === 'function'
    );
  } catch {
    return false;
  }
}

/**
 * The WebGPU Host's failures that come before it asks the canvas for a context: WebGPU missing, a canvas format it
 * cannot draw to, or no context given. They leave the canvas free for WebGL2. Any later failure, of the adapter, the
 * device, its limits or the pipelines, comes after the canvas holds a WebGPU context for good.
 */
const BEFORE_CANVAS: ReadonlySet<string> = new Set([
  'WEBGPU_UNAVAILABLE',
  'WEBGPU_FORMAT_UNSUPPORTED',
  'WEBGPU_CONTEXT_UNAVAILABLE'
]);
function failedBeforeCanvas(error: unknown): boolean {
  try {
    let cause = error;
    for (let depth = 0; depth < 4 && cause !== null && typeof cause === 'object'; depth++) {
      const code = (cause as { readonly code?: unknown }).code;
      if (typeof code === 'string' && code.startsWith('WEBGPU_')) return BEFORE_CANVAS.has(code);
      cause = (cause as { readonly cause?: unknown }).cause;
    }
  } catch {
    /* An error that cannot be read is not one the game can fall back from. */
  }
  return false;
}

/** What a game with `backend: 'auto'` is told when WebGPU is present but cannot be used, and WebGL2 draws instead. */
function fellBack(reason: string, cause: unknown): BrowserGameWarning {
  return {
    code: 'BACKEND_FALLBACK',
    message: 'WebGPU could not be used here, so the game draws with WebGL2: ' + reason + '.',
    ...(cause === undefined ? {} : { cause })
  };
}

/** Tells a tool's `globalThis.__egretAgent.warning`, where a page has one, of a warning; what it throws is the tool's. */
function tellAgent(warning: BrowserGameWarning): void {
  const agent = (globalThis as { readonly __egretAgent?: { readonly warning?: unknown } }).__egretAgent;
  if (typeof agent?.warning !== 'function') return;
  try {
    (agent.warning as (warning: BrowserGameWarning) => void)(warning);
  } catch {
    /* The tool's own failure, not the game's. */
  }
}

/**
 * What a game does with the diagnostics of its Engine. An error the Engine can only report, such as a listener of
 * pointer input that threw, which ends that input, is told as a failure of the loop is: to `onError`, or to the page,
 * where the console shows it. Without this it was told to no one, and the game went on without its input.
 */
export function gameDiagnostics(
  onError: ((error: unknown) => void) | undefined,
  passing?: (diagnostic: Parameters<DiagnosticHandler>[0]) => boolean
): DiagnosticHandler {
  return diagnostic => {
    // A failure the game recovers from by itself, such as a frame refused while the Host restores its device, is not told.
    if (diagnostic.severity !== 'error' || passing?.(diagnostic) === true) return;
    tellError(onError, diagnostic.cause ?? new EgretError(diagnostic.code));
  };
}
/** Tells an error the game can only report: to `onError`, or to the page, where the console shows it. */
function tellError(onError: ((error: unknown) => void) | undefined, error: unknown): void {
  if (onError !== undefined) {
    onError(error);
    return;
  }
  const tell = (globalThis as { reportError?: (error: unknown) => void }).reportError;
  if (typeof tell === 'function') tell(error);
  // A page without reportError still shows a promise that nothing handled.
  else void Promise.reject(error);
}
/**
 * Tells what a listener of the game threw, as `tellError` does, and never throws itself, so that the other listeners
 * and the game go on: when `onError` throws as well, the page is told of both, as the screen stack tells them.
 */
function tellListenerError(onError: ((error: unknown) => void) | undefined, error: unknown): void {
  const page = (what: unknown): void => {
    try {
      tellError(undefined, what);
    } catch {
      // Nothing is left to tell.
    }
  };
  if (onError === undefined) return page(error);
  try {
    onError(error);
  } catch (again) {
    page(error);
    page(again);
  }
}

/**
 * The options of a game, read in the order they always were and refused together with `BROWSER_GAME_OPTIONS_INVALID`
 * before anything is made. The plan of the stage is refused here too, when the portrait size or the insets are not
 * valid; each plan reads the options it needs again.
 */
function readGameOptions(options: BrowserGameOptions) {
  if (options === null || typeof options !== 'object') throw invalid();
  const { canvas, width, height, update, onError, onWarning, onFrameTiming } = options;
  const asked = options.backend ?? 'auto',
    clearColor = options.clearColor ?? 0,
    clearAlpha = options.clearAlpha ?? 1,
    blendSpace = options.blendSpace ?? 'linear',
    enableEffects = options.effects ?? false,
    renderMode = options.renderMode ?? 'continuous',
    webgl2MaxPendingFrames = options.webgl2MaxPendingFrames;
  const deviceRatio = (): number => {
    const ratio = Number((globalThis as { readonly devicePixelRatio?: unknown }).devicePixelRatio);
    return ratio > 0 && Number.isFinite(ratio) ? ratio : 1;
  };
  const wholeScale = options.wholeScale ?? false,
    pixelRatio = options.pixelRatio ?? (wholeScale ? 1 : Math.min(deviceRatio(), 2));
  if (
    canvas === null ||
    typeof canvas !== 'object' ||
    typeof canvas.getBoundingClientRect !== 'function' ||
    !whole(width) ||
    !whole(height) ||
    (asked !== 'auto' && asked !== 'webgpu' && asked !== 'webgl2') ||
    typeof pixelRatio !== 'number' ||
    !(pixelRatio > 0) ||
    !Number.isFinite(pixelRatio) ||
    !Number.isInteger(clearColor) ||
    clearColor < 0 ||
    clearColor > 0xffffff ||
    typeof clearAlpha !== 'number' ||
    !(clearAlpha >= 0 && clearAlpha <= 1) ||
    (blendSpace !== 'linear' && blendSpace !== 'srgb') ||
    typeof enableEffects !== 'boolean' ||
    (renderMode !== 'continuous' && renderMode !== 'on-demand') ||
    (webgl2MaxPendingFrames !== undefined && webgl2MaxPendingFrames !== 1 && webgl2MaxPendingFrames !== 2) ||
    (options.textWorkBudgetMs !== undefined &&
      (!Number.isFinite(options.textWorkBudgetMs) || options.textWorkBudgetMs <= 0 || options.textWorkBudgetMs > 16)) ||
    (options.textWorkBudgetWhen !== undefined &&
      (options.textWorkBudgetMs === undefined || typeof options.textWorkBudgetWhen !== 'function')) ||
    (options.webgl2PageBatching !== undefined &&
      options.webgl2PageBatching !== 'single-page' &&
      options.webgl2PageBatching !== 'multi-page') ||
    (options.webgl2Sampling !== undefined &&
      options.webgl2Sampling !== 'exact' &&
      options.webgl2Sampling !== 'hardware') ||
    (options.uiScale !== undefined && (plannedFit(options.fit ?? 'none') === undefined || wholeScale)) ||
    (update !== undefined && typeof update !== 'function') ||
    (onError !== undefined && typeof onError !== 'function') ||
    (options.beforeRender !== undefined && typeof options.beforeRender !== 'function') ||
    (options.afterFrame !== undefined && typeof options.afterFrame !== 'function') ||
    (onFrameTiming !== undefined && typeof onFrameTiming !== 'function') ||
    (options.measureSharedFrames !== undefined && typeof options.measureSharedFrames !== 'boolean') ||
    (options.renderRetry !== undefined &&
      (options.renderRetry === null ||
        typeof options.renderRetry !== 'object' ||
        !Number.isSafeInteger(options.renderRetry.maxConsecutive) ||
        options.renderRetry.maxConsecutive < 1 ||
        options.renderRetry.maxConsecutive > 8 ||
        typeof options.renderRetry.shouldRetry !== 'function')) ||
    (onWarning !== undefined && typeof onWarning !== 'function') ||
    [options.pointer, options.keyboard, options.hover, options.autoStart, options.stats, options.staticLayers].some(
      flag => flag !== undefined && typeof flag !== 'boolean'
    ) ||
    (options.inputMaxNodes !== undefined &&
      (!Number.isInteger(options.inputMaxNodes) || options.inputMaxNodes < 1 || options.inputMaxNodes > 65536)) ||
    !GAME_FITS.includes(options.fit ?? 'none') ||
    (options.orientation !== undefined && !['any', 'portrait', 'landscape'].includes(options.orientation)) ||
    typeof wholeScale !== 'boolean' ||
    (wholeScale && (plannedFit(options.fit ?? 'none') === undefined || pixelRatio !== 1)) ||
    (options.fitTo !== undefined && (options.fitTo === null || typeof options.fitTo !== 'object'))
  )
    throw invalid();
  const frameRate = readFrameRate(options.frameRate);
  let ktx2: BrowserKtx2Options | undefined;
  try {
    ktx2 = readBrowserKtx2Options(options.ktx2);
  } catch (cause) {
    throw new EgretError('BROWSER_GAME_OPTIONS_INVALID', { cause });
  }
  const planFor = (box: ScreenSize, insets?: ScreenInsets): ScreenPlan =>
    planScreen({
      box,
      design: { width, height },
      ...(options.portrait === undefined ? {} : { portrait: options.portrait }),
      fit: plannedFit(options.fit ?? 'none') ?? 'contain',
      ...(wholeScale ? { wholeScale, pixelRatio: deviceRatio() } : {}),
      ...(insets === undefined ? {} : { insets }),
      ...(options.uiScale === undefined ? {} : { uiScale: options.uiScale })
    });
  try {
    planFor({ width, height }, options.insets);
  } catch {
    throw invalid();
  }
  return {
    canvas,
    width,
    height,
    update,
    onError,
    onWarning,
    onFrameTiming,
    asked,
    clearColor,
    clearAlpha,
    blendSpace,
    enableEffects,
    renderMode,
    webgl2MaxPendingFrames,
    frameRate,
    wholeScale,
    pixelRatio,
    planFor,
    ktx2
  };
}

/**
 * Makes a game ready to draw: `await createBrowserGame({ canvas, width, height, update })`, then add display objects
 * to `game.stage`. Everything it makes is what the separate entries make; a game that outgrows it takes them apart.
 */
export async function createBrowserGame(options: BrowserGameOptions): Promise<BrowserGame> {
  const started = performance.now();
  const {
    canvas,
    width,
    height,
    update,
    onError,
    onWarning,
    onFrameTiming,
    asked,
    clearColor,
    clearAlpha,
    blendSpace,
    enableEffects,
    renderMode,
    webgl2MaxPendingFrames,
    frameRate,
    wholeScale,
    pixelRatio,
    planFor,
    ktx2
  } = readGameOptions(options);
  let screen = planFor({ width, height });
  let redrawAfterMemory: (() => void) | undefined;
  let memoryShort: ((cause: unknown) => void) | undefined, copiesShort: ((cause: unknown) => void) | undefined;
  let shaderFailed: ((cause: unknown) => void) | undefined;
  // Measure the selected module and native host separately. Neither needs to load the other backend.
  const open = async (chosen: BrowserGameBackend) => {
    const opening = performance.now();
    let moduleReady = opening;
    const host =
      chosen === 'webgpu'
        ? await import('../webgpu.js').then(module => {
            moduleReady = performance.now();
            const shared = (canvas as HTMLCanvasElement & { readonly egretOverlayDevice?: GPUDevice })
              .egretOverlayDevice;
            return module.createSharedWebGPUHost({
              canvas,
              pixelRatio,
              blendSpace,
              enableEffects,
              ...(options.staticLayers === true ? { enableLayers: true } : {}),
              // WebGPU tells after a frame that there was no memory for it: it was not drawn, and is asked for again.
              onDiagnostic: ({ code, phase, cause }) => {
                if (code === 'FRAME_SHADER_BUDGET') copiesShort?.(cause);
                if (code !== 'WEBGPU_OUT_OF_MEMORY' || phase !== 'frame') return;
                redrawAfterMemory?.();
                memoryShort?.(cause);
              },
              // Desktop overlays use the world's device. Only the owner can replace it.
              ...(shared
                ? { device: { kind: 'borrow' as const, device: shared } }
                : nativeDeviceInterface()
                  ? { recovery: { mode: 'automatic' } as const }
                  : {})
            });
          })
        : await import('../webgl2.js').then(module => {
            moduleReady = performance.now();
            return module.createSharedWebGL2Host({
              onDiagnostic: ({ code, phase, cause }) => {
                if (code === 'FRAME_SHADER_BUDGET') copiesShort?.(cause);
                if (code !== 'WEBGL2_OUT_OF_MEMORY' || phase !== 'frame') return;
                redrawAfterMemory?.();
                memoryShort?.(cause);
              },
              canvas,
              pixelRatio,
              blendSpace,
              enableEffects,
              ...(isWebKitBrowser()
                ? {
                    presentationResize: 'stable',
                    ...(renderMode === 'on-demand' ? { preserveDrawingBuffer: true } : {})
                  }
                : {}),
              ...(options.measureSharedFrames === undefined
                ? {}
                : { measureSharedFrames: options.measureSharedFrames }),
              ...(options.webgl2PageBatching === undefined ? {} : { pageBatching: options.webgl2PageBatching }),
              ...(options.webgl2Sampling === undefined ? {} : { sampling: options.webgl2Sampling }),
              ...(options.staticLayers === true ? { prepareLayerPrograms: true } : {})
            });
          });
    const hostCreated = performance.now();
    const staticCache =
      options.staticLayers === true && 'createSharedLayer2D' in host ? createBrowserStaticLayers(host) : undefined;
    // Between a lost context or device and its restoration, which the Host makes itself, frames wait rather than fail.
    // A WebGPU Host whose one attempt to make a device again failed stays lost: that loss is final for the game.
    const restoring = (): boolean => {
      const session = host.getSessionStatus();
      return (
        session.state === 'restoring' ||
        (session.state === 'lost' && session.generationFailure?.code !== 'WEBGPU_RECOVERY_FAILED')
      );
    };
    const tellFailure = gameDiagnostics(
      onError,
      ({ code, cause }) =>
        code === 'FRAME_RENDER_FAILED' && (restoring() || heldTooMuch(cause) !== undefined || waitsForRoom(cause))
    );
    let engine: Engine;
    try {
      engine = await createEngineForProfile(
        {
          host: staticCache?.adapter ?? host,
          // A frame that held too much is told as a warning, where it is refused.
          onDiagnostic(diagnostic) {
            // A custom 2D shader that is wrong stops nothing: its objects are drawn without it.
            if (diagnostic.code === 'SHADER2D_COMPILE_FAILED') shaderFailed?.(diagnostic.cause);
            else tellFailure(diagnostic);
          }
        },
        SHARED_FRAME_PROFILE_2D
      );
    } catch (cause) {
      try {
        await host.close();
      } catch {
        /* The first failure is the one to tell. */
      }
      throw cause;
    }
    return { host, staticCache, restoring, engine, opening, moduleReady, hostCreated };
  };
  // "auto" asks for WebGPU without touching the canvas, and falls back to WebGL2, with a warning, from a WebGPU that is
  // present and fails before the canvas is given to it. A canvas that holds a WebGPU context cannot be given to WebGL2.
  let backend: BrowserGameBackend = asked === 'auto' ? 'webgl2' : asked,
    fallback: BrowserGameWarning | undefined;
  if (asked === 'auto') {
    const probe = await probeWebGPU();
    if (probe.usable) backend = 'webgpu';
    else if (probe.trouble !== undefined) fallback = fellBack(probe.trouble.reason, probe.trouble.cause);
  }
  let opened: Awaited<ReturnType<typeof open>>;
  try {
    opened = await open(backend);
  } catch (cause) {
    if (asked !== 'auto' || backend !== 'webgpu' || !failedBeforeCanvas(cause)) throw cause;
    fallback = fellBack('the WebGPU Host could not start', cause);
    backend = 'webgl2';
    opened = await open(backend);
  }
  const { host, staticCache, restoring, engine, moduleReady, hostCreated } = opened,
    backendReady = opened.opening;
  const engineOpened = performance.now();
  const webgl2Startup = 'getStartupTiming' in host ? host.getStartupTiming() : undefined;
  let ready = engineOpened,
    firstSubmit: number | undefined;
  let loop: BrowserFrameLoop | undefined, stats: BrowserStatsPanel | undefined, disposal: Promise<void> | undefined;
  let unfit = (): void => {};
  try {
    const scope = engine.createScope(),
      initialFrame: SharedFrameOptions2D = Object.freeze({ width, height, clearColor, clearAlpha });
    const textWork =
      options.textWorkBudgetMs === undefined
        ? undefined
        : scope.use(createBrowserTextWork(options.textWorkBudgetMs, options.textWorkBudgetWhen));
    const scheduleTextWork = textWork?.schedule;
    let frame = initialFrame;
    const revision = renderMode === 'on-demand' ? engine.watchDisplayRevision(scope) : undefined;
    let lastFrame: SharedFrameOptions2D | undefined,
      lastScreen: ScreenPlan | undefined,
      lastRevision = -1,
      lastLayerRevision = -1,
      lastGeneration = -1;
    // Play draws the game below it with a loop of its own, which looks at the same stage.
    const invalidate = (): void => requestDisplayFrame(engine.stage);
    redrawAfterMemory = invalidate;
    const frameNow = (): SharedFrameOptions2D => frame;
    const stageSize = (): { readonly width: number; readonly height: number } => frame;
    const inputBudget = options.inputMaxNodes === undefined ? {} : { maxNodes: options.inputMaxNodes };
    const pointer =
      options.pointer === false
        ? undefined
        : createBrowserPointerInput({ engine, scope, width, height, size: stageSize, ...inputBudget });
    const keyboard = options.keyboard === false ? undefined : createBrowserKeyboardInput({ engine, scope });
    // The entry makes the input; the adapter's own module, which the entry re-exports, lets the game take the adapter
    // over for its rendering host, so that a lost context holds the adapter and leaves the input as it is.
    const [hoverModule, hoverHost] =
      options.hover === true
        ? await Promise.all([import('../hover.js'), import('../input/BrowserHoverInput.js')])
        : [undefined, undefined];
    const hover =
      hoverModule === undefined
        ? undefined
        : scope.use(
            hoverModule.createBrowserHoverInput({
              engine,
              scope,
              canvas,
              width,
              height,
              size: stageSize,
              ...inputBudget,
              ...(onError === undefined ? {} : { onError })
            })
          );
    if (hover !== undefined) hoverHost?.takeBrowserHoverHost(hover);
    // A lost WebGL context suspends pointer input for the Host and holds the hover adapter. While the Host restores
    // its context or device, the game notes the loss and tells it; the first frame drawn on the restored one ends both
    // and is told. A suspension the application asked for itself stays.
    const contextListeners = new Set<(change: 'lost' | 'restored') => void>();
    const tellContext = (change: 'lost' | 'restored'): void => {
      for (const listener of [...contextListeners])
        try {
          listener(change);
        } catch (cause) {
          tellListenerError(onError, cause);
        }
    };
    let lost = false,
      drawnGeneration: number | undefined;
    const noteLoss = (): void => {
      if (lost) return;
      lost = true;
      tellContext('lost');
    };
    /** After a frame drawn on `generation`: whether it is the first on a context or device made again since a loss. */
    const drewOn = (generation: number): boolean => {
      const restored = lost || (drawnGeneration !== undefined && generation !== drawnGeneration);
      drawnGeneration = generation;
      if (restored) {
        if (pointer !== undefined) releaseBrowserPointerHost(pointer);
        if (hover !== undefined) hoverHost?.releaseBrowserHoverHost(hover);
      }
      return restored;
    };
    /** Told once the frame is kept; a loss the game did not see while it lasted is told first. */
    const tellRestored = (): void => {
      noteLoss();
      lost = false;
      tellContext('restored');
    };
    const panel = (stats = options.stats === true ? createBrowserStatsPanel({ canvas, label: backend }) : undefined);
    let drawn: SharedRenderFrame2D | undefined;
    const readPreparation = options.measureSharedFrames ? host.observeSharedPreparation?.() : undefined;
    let lastDrawAccepted = false;
    let lastPreparation: BrowserGameFrameUsage['preparation'];
    const warn = (warning: BrowserGameWarning): void => {
      tellAgent(Object.freeze(warning));
      if (onWarning === undefined) return;
      try {
        onWarning(Object.freeze(warning));
      } catch (cause) {
        // A warning handler that throws stops the game, as an update that throws does.
        made.stop();
        if (onError === undefined) throw cause;
        onError(cause);
      }
    };
    shaderFailed = cause => {
      const { cause: finding } = cause as { readonly cause?: { readonly message?: string } };
      warn({
        code: 'SHADER2D_COMPILE_FAILED',
        message: 'A custom shader is wrong, and what has it is drawn without it: ' + finding?.message,
        cause
      });
    };
    copiesShort = cause => warn({ code: 'FRAME_SHADER_BUDGET', message: (cause as Error).message, cause });
    let toldShortAt = -Infinity;
    memoryShort = cause => {
      // Told once while it lasts. A game that has gone on for a minute without is told of the next one.
      const now = performance.now(),
        since = now - toldShortAt;
      toldShortAt = now;
      if (since < 60000) return;
      const { bytes, halved, missing } = host.getTextureStatus!(),
        MiB = (value: number): number => Math.ceil(value / 1048576);
      warn({
        code: 'TEXTURE_MEMORY_SHORT',
        message:
          'The graphics device had no room for the images of a frame: the frame uses ' +
          MiB(bytes.drawn) +
          ' MiB of images, with ' +
          MiB(bytes.resident) +
          ' MiB on the device: ' +
          halved +
          ' are drawn at half their size and ' +
          missing +
          ' are left out. Use smaller or compressed images, or fewer at a time.',
        cause
      });
    };
    // What the last frame drawn held of a frame's images, and the frames not drawn for holding too much.
    const frameUsage = createGameFrameUsage(warn);
    // Each frame is drawn through this, which ends the labels whose display is gone, keeps the frame for the usage and
    // the panel, and lets a frame that holds more images, effects or shapes than a frame may go undrawn, with a warning,
    // rather than stop the game.
    const drawFrame = (given: SharedFrameOptions2D): SharedRenderFrame2D | undefined => {
      // Only the running on-demand loop prepares labels before deciding whether to draw. External draws
      // (including Play, whose own clock drives this game) must still perform that maintenance here.
      if (revision === undefined || loop?.state !== 'running') {
        labels.sweep();
        labels.waitAtlas();
      }
      // Nothing is drawn while the Host restores its context or device; the next frame after it is.
      if (restoring()) {
        noteLoss();
        return undefined;
      }
      const nextRevision = revision?.revision,
        nextLayer = staticCache?.api.revision ?? 0,
        nextScreen = screen,
        nextGeneration = revision === undefined ? -1 : host.getSessionStatus().generation;
      {
        let frame: SharedRenderFrame2D;
        try {
          frame = engine.renderSharedFrame(framePixels(given, pixelRatio));
        } catch (cause) {
          // A context or device lost while this frame was drawn: the Host restores it, and a later frame is drawn.
          if (restoring()) {
            noteLoss();
            return undefined;
          }
          // The Host has no room for it yet: the next frame is asked for as this one was.
          if (waitsForRoom(cause)) return undefined;
          const code = heldTooMuch(cause);
          if (code === undefined) throw cause;
          frameUsage.refuse(code, cause);
          return undefined;
        }
        drawn = frame;
        if (firstSubmit === undefined) firstSubmit = performance.now();
        const restored = drewOn(host.getSessionStatus().generation);
        // A refused frame leaves the dirty request pending; a late mutation after capture is not acknowledged.
        if (nextRevision !== undefined) {
          lastFrame = given;
          lastScreen = nextScreen;
          lastRevision = nextRevision;
          lastLayerRevision = nextLayer;
          lastGeneration = nextGeneration;
        }
        frameUsage.measure(frame, readPreparation?.());
        if (restored) tellRestored();
        return frame;
      }
    };
    const drawing = {
      clock: engine.clock,
      advanceTime: (seconds: number) => engine.advanceTime(seconds),
      renderSharedFrame:
        onFrameTiming === undefined
          ? drawFrame
          : (given: SharedFrameOptions2D) => {
              const result = drawFrame(given);
              lastDrawAccepted = result !== undefined;
              if (readPreparation) lastPreparation = frameUsage.current().preparation;
              return result;
            }
    };
    // With a panel, each step tells it what the last one did.
    const made: BrowserFrameLoop = (loop = createBrowserFrameLoop({
      engine: drawing,
      host,
      frame: frameNow,
      frameRate,
      // A press can dirty a retained HUD while its last submission still owns the full-size target.
      // Let that target retire instead of allocating and synchronously validating another one.
      // Updates still run and the revision stays dirty until a submission succeeds.
      ...(webgl2MaxPendingFrames === 1 && backend === 'webgl2' ? { maxPendingFrames: 1 } : {}),
      ...(revision === undefined
        ? // While the Host restores its context or device, nothing is drawn; time and input still advance.
          {
            shouldRender: () => {
              if (!restoring()) return true;
              noteLoss();
              return false;
            }
          }
        : {
            shouldRender: () => {
              // Raster packing/disposal is work that must settle even when a static frame is retained.
              labels.sweep();
              labels.waitAtlas();
              if (restoring()) {
                noteLoss();
                return false;
              }
              return (
                lastRevision !== revision.revision ||
                lastLayerRevision !== (staticCache?.api.revision ?? 0) ||
                lastGeneration !== host.getSessionStatus().generation ||
                lastFrame !== frame ||
                lastScreen !== screen
              );
            }
          }),
      ...(onFrameTiming === undefined
        ? {}
        : {
            onFrameTiming: (sample: BrowserFrameTiming) => {
              const outcome =
                sample.outcome === 'rendered' ? (lastDrawAccepted ? 'submitted' : 'refused') : sample.outcome;
              onFrameTiming(
                Object.freeze({
                  ...sample,
                  outcome,
                  ...(outcome === 'submitted' && lastPreparation !== undefined ? { preparation: lastPreparation } : {})
                })
              );
            }
          }),
      ...(options.beforeRender === undefined ? {} : { beforeRender: options.beforeRender }),
      ...(options.afterFrame === undefined ? {} : { afterFrame: options.afterFrame }),
      ...(options.renderRetry === undefined ? {} : { renderRetry: options.renderRetry }),
      ...(onError === undefined ? {} : { onError }),
      update(seconds: number): void {
        if (panel !== undefined) {
          const now = made.snapshot();
          panel.sample({
            ...(drawn === undefined ? {} : { frame: drawn }),
            pendingFrames: host.getStatus().pendingFrames,
            drawCalls: host.getFrameDrawCalls(),
            frames: now.frames,
            skipped: now.skipped
          });
        }
        drawn = undefined;
        update?.(seconds);
      }
    }));
    // A scene with more than 64 MiB of new pictures is sent over a few beats, a quarter of a second at most.
    host.holdLargeFrames?.(LARGE_FRAME_WAIT_MS);
    // Images the game loads, and pixels painted in code; each texture is leased for a scope.
    // A KTX2 picture is transcoded for the formats the game's Host samples when the picture is decoded.
    const textures = createGameTextures(
        engine,
        scope,
        ktx2 === undefined ? undefined : { option: ktx2, formats: () => host.compressedPageFormats ?? [] },
        host
      ),
      leasePixels = textures.leasePixels;
    // The canvas in its element: sized now and whenever the element changes size. With the planned fits the
    // stage follows the plan of the screen: its size, and, with a portrait size, its shape.
    const screenListeners = new Set<(screen: ScreenPlan) => void>();
    unfit = fitGameCanvas({
      canvas,
      holder: options.fitTo ?? canvas.parentElement,
      fit: options.fit ?? 'none',
      width,
      height,
      wholeScale,
      orientation: options.orientation ?? 'any',
      shape:
        options.orientation === 'portrait' && plannedFit(options.fit ?? 'none') !== undefined
          ? (options.portrait ?? { width, height })
          : { width, height },
      insets: options.insets,
      plan: planFor,
      current: () => screen,
      follow: next => {
        screen = next;
        if (next.width !== frame.width || next.height !== frame.height)
          frame = Object.freeze({ width: next.width, height: next.height, clearColor, clearAlpha });
      },
      movedTo: next => {
        for (const listener of [...screenListeners]) listener(next);
      }
    });
    // Labels: one text cache for the Engine, made with the page's rasterizer when the first label is asked for.
    const labels = createGameLabels({
      engine,
      scope,
      pixelRatio,
      scheduleTextWork,
      page: () => canvas.ownerDocument,
      warn,
      leasePixels,
      openTextCache: adopt =>
        import('../text.js').then(text => {
          const cache = createTextRasterCache(engine.assets, {
            provider: text.createCanvasTextRasterProvider({
              compatibility: 'game-labels',
              ...(scheduleTextWork === undefined ? {} : { schedule: scheduleTextWork })
            })
          });
          adopt(cache);
          return cache;
        }),
      // The two extra text paths load only on first use; ordinary labels keep the existing T1 provider and identity.
      loadParagraphs: () => import('./browserGameParagraph.js'),
      loadGlyphFont: () => import('./browserGameGlyphFont.js')
    });
    const game: BrowserGame = Object.freeze({
      invalidate,
      getStartupTiming: () =>
        Object.freeze({
          backendSelectMs: backendReady - started,
          backendModuleMs: moduleReady - backendReady,
          hostCreateMs: hostCreated - moduleReady,
          engineOpenMs: engineOpened - hostCreated,
          setupMs: ready - engineOpened,
          readyMs: ready - started,
          ...(firstSubmit === undefined ? {} : { firstSubmitMs: firstSubmit - started }),
          ...(webgl2Startup === undefined ? {} : { webgl2: webgl2Startup })
        }),
      backend,
      engine,
      host,
      ...(staticCache === undefined ? {} : { staticLayers: staticCache.api }),
      stage: engine.stage,
      scope,
      get frame() {
        return frame;
      },
      get screen() {
        return screen;
      },
      onScreenChange(listener: (screen: ScreenPlan) => void) {
        if (typeof listener !== 'function') throw invalid();
        screenListeners.add(listener);
        return () => {
          screenListeners.delete(listener);
        };
      },
      onContextChange(listener: (change: 'lost' | 'restored') => void) {
        if (typeof listener !== 'function') throw invalid();
        if (disposal === undefined) contextListeners.add(listener);
        return () => {
          contextListeners.delete(listener);
        };
      },
      loop: made,
      get frameRate() {
        return made.frameRate;
      },
      set frameRate(value: number | undefined) {
        made.frameRate = readFrameRate(value);
      },
      pointer,
      keyboard,
      hover,
      stats: panel,
      createLabel: labels.createLabel,
      ...(scheduleTextWork === undefined ? {} : { scheduleTextWork }),
      getLabelStatus() {
        return labels.status();
      },
      createAtlasLabel: labels.createAtlasLabel,
      createParagraphLabel: labels.createParagraphLabel,
      createGlyphFont: labels.createGlyphFont,
      getFrameUsage: () => frameUsage.current(),
      drawFrame,
      loadTexture: textures.loadTexture,
      prepareTextures: textures.prepareTextures,
      createWritableTexture: textures.createWritableTexture,
      textureFromPixels: (width: number, height: number, pixels: Uint8Array | Uint8ClampedArray) =>
        leasePixels(width, height, pixels),
      textureFromCanvas: textures.textureFromCanvas,
      textureFromStaticGraphics: textures.textureFromStaticGraphics,
      padHitArea(node: DisplayObject, cssPixels = 44) {
        if (
          node === null ||
          typeof node !== 'object' ||
          typeof node.getBounds !== 'function' ||
          !(typeof cssPixels === 'number' && cssPixels >= 0 && Number.isFinite(cssPixels))
        )
          throw invalid();
        const drawn = boundsOf(node),
          box = uprightSize(canvas.getBoundingClientRect(), canvasTurn(canvas));
        const laidOut = box.width > 0 && box.height > 0;
        const halfX = (cssPixels / 2) * (laidOut ? frame.width / box.width : 1);
        const halfY = (cssPixels / 2) * (laidOut ? frame.height / box.height : 1);
        let wide = drawn.width,
          tall = drawn.height;
        if (cssPixels > 0) {
          const cx = drawn.x + drawn.width / 2,
            cy = drawn.y + drawn.height / 2;
          const center = node.localToGlobal(cx, cy);
          try {
            // Opposite corners are symmetric. Two adjacent corners give the local extents of the entire CSS square.
            const top = node.globalToLocal(center.x + halfX, center.y - halfY);
            const bottom = node.globalToLocal(center.x + halfX, center.y + halfY);
            wide = Math.max(wide, 2 * Math.abs(top.x - cx), 2 * Math.abs(bottom.x - cx));
            tall = Math.max(tall, 2 * Math.abs(top.y - cy), 2 * Math.abs(bottom.y - cy));
          } catch (cause) {
            if (!(cause instanceof EgretError) || cause.code !== 'COORDINATE_TRANSFORM_SINGULAR') throw cause;
            // A collapsed node cannot receive a two-dimensional hit. Keep a finite area until it is laid out again.
            const perCss = laidOut ? Math.max(frame.width / box.width, frame.height / box.height) : 1;
            wide = Math.max(wide, (cssPixels * perCss) / (Math.abs(node.scaleX) || 1));
            tall = Math.max(tall, (cssPixels * perCss) / (Math.abs(node.scaleY) || 1));
          }
        }
        const area = Object.freeze({
          x: drawn.x - (wide - drawn.width) / 2,
          y: drawn.y - (tall - drawn.height) / 2,
          width: wide,
          height: tall
        });
        node.hitArea = area;
        return area;
      },
      get unitsPerCssPixel() {
        const box = uprightSize(canvas.getBoundingClientRect(), canvasTurn(canvas));
        // Before the page lays the canvas out, one unit is one pixel.
        return box.width > 0 && box.height > 0 ? Math.max(frame.width / box.width, frame.height / box.height) : 1;
      },
      toStage(clientX: number, clientY: number) {
        const box = canvas.getBoundingClientRect();
        return stagePoint(box, canvasTurn(canvas), frame.width, frame.height, clientX, clientY);
      },
      dispose() {
        // The scope ends the input it was given; the Engine ends its scopes and its Host.
        return (disposal ??= (async () => {
          made.dispose();
          panel?.dispose();
          unfit();
          screenListeners.clear();
          contextListeners.clear();
          // The scope ends the labels; then the cache they were drawn from can end, before the Engine does.
          scope.dispose();
          await labels.close();
          await engine.dispose();
          await textures.close();
        })());
      }
    });
    // Told once the game can be told, through the path every warning takes.
    if (fallback !== undefined) warn(fallback);
    ready = performance.now();
    if (options.autoStart !== false) made.start();
    return game;
  } catch (cause) {
    loop?.dispose();
    stats?.dispose();
    unfit();
    try {
      await engine.dispose();
    } catch {
      /* The first failure is the one to tell. */
    }
    throw cause;
  }
}
