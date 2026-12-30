// SPDX-License-Identifier: Apache-2.0
// The engine's own 2D interface over a World3D scene: menus, bars, buttons,
// text and dialogs drawn by the 2D stage on a transparent canvas laid exactly
// over the 3D one. A touch or click that lands on 2D content goes to the 2D
// stage; one that lands where the interface is empty goes on to the 3D canvas
// below, so the scene can still be orbited, aimed at and picked.
import { EgretError } from '@egret/runtime';
import { createBrowserGame } from '../game.js';
import { displayedDensity, screenDensity } from '../game/browserGameDensity.js';
import type {
  BrowserGame,
  BrowserGameBackend,
  BrowserGameFrameTiming,
  BrowserGameRenderMode,
  BrowserGameStartupTiming,
  BrowserGameWarning
} from '../game.js';
import type { SharedWebGL2PageBatching } from '../webgl2.js';
import type { ScreenFit, ScreenInsets, ScreenSize, ScreenUiScale } from '../screen.js';
import { createOverlayScreenReporter } from './overlayScreenReport.js';
import { hitTestStage } from '../internal/stageQueries.js';

/** A 2D overlay to make over a 3D view: its size, backend, pixel ratio, update, and whether it lets input through. */
export interface World3DOverlayOptions {
  /** The stage size, in the interface's own units. */
  readonly width: number;
  readonly height: number;
  /** The 2D backend; WebGL2 by default, so the 3D renderer keeps WebGPU for itself where it uses it. */
  readonly backend?: 'auto' | BrowserGameBackend;
  /** Canvas pixels per stage unit. Defaults to screen density at startup within the frame budget. */
  readonly pixelRatio?: number;
  /** Retain static UI frames in on-demand mode while clocks, input and updates keep running. Continuous by default. */
  readonly renderMode?: BrowserGameRenderMode;
  /** Native hover/wheel input on interactive 2D content. Disabled by default. */
  readonly hover?: boolean;
  /** Observe 2D CPU timings, RAF timestamps and admission outcomes without changing the loop. */
  readonly onFrameTiming?: (sample: BrowserGameFrameTiming) => void;
  /** Report 2D preparation counts on either backend and bounded WebGL2 Host phase timings. */
  readonly measureSharedFrames?: boolean;
  /** Effects are enabled by default. Set false only when the overlay uses no masks, filters or effects. */
  readonly effects?: boolean;
  /** WebGL2 single-page batching skips the multi-page shader instead of deferring it to the first interaction. */
  readonly webgl2PageBatching?: SharedWebGL2PageBatching;
  /** WebGL2 hardware sampling uses GPU SRGB8_ALPHA8 page textures and TMU filtering instead of software sRGB decode. */
  readonly webgl2Sampling?: 'exact' | 'hardware';
  /** One step of the interface, called before each 2D frame. */
  readonly update?: (deltaSeconds: number) => void;
  readonly onError?: (error: unknown) => void;
  /**
   * Told what `createBrowserGame` tells its `onWarning`, such as an interface frame that was not drawn for holding too
   * much, while the scene goes on under the last one drawn.
   */
  readonly onWarning?: (warning: BrowserGameWarning) => void;
  /** How translucent interface draws mix: `linear` light unless given, or the stored `srgb` codes, as a 2D canvas does. */
  readonly blendSpace?: 'linear' | 'srgb';
  /** Send presses on empty parts of the interface to the 3D canvas. On by default. */
  readonly passThrough?: boolean;
  /**
   * How the stage of `width` × `height` is laid over the 3D canvas when their shapes differ, as a phone turns:
   * `stretch` (the default) fills the canvas and squashes the interface; `contain` keeps its shape, as large as fits,
   * centred, with the scene showing at the sides; `cover` keeps its shape and fills the canvas, its edges cut off by the
   * canvas's parent. With these three the stage stays `width` × `height`.
   *
   * `expand` keeps the scale at which `width` × `height` fits whole and grows the stage to fill the 3D canvas, so an
   * interface placed from `game.screen` and `game.safe` reaches every edge on any shape, clear of a notch. The fixed
   * modes of Egret 5 (`fixedWidth`, `fixedHeight`, `fixedNarrow`, `fixedWide`) fill it too. With these five the stage
   * follows the canvas, `game.screen` says how, and `game.onScreenChange` tells of each change, as for
   * `createBrowserGame`. Read `overlay.box` for where it is.
   */
  readonly fit?: 'stretch' | 'contain' | 'cover' | Exclude<ScreenFit, 'contain'>;
  /** The stage while the 3D canvas is taller than wide, with a fit that fills it. `width` × `height` otherwise. */
  readonly portrait?: ScreenSize;
  /**
   * What covers the edges of the 3D canvas, in CSS pixels, for `game.safe`, with a fit that fills it. The page's own
   * `safe-area-inset` values unless given, as for `createBrowserGame`.
   */
  readonly insets?: ScreenInsets;
  /** Bounds the filling overlay's scale independently of the scene, in CSS px per stage unit. */
  readonly uiScale?: ScreenUiScale;
}
export interface World3DOverlayStartupTiming {
  readonly placementMs: number;
  readonly readyMs: number;
  readonly game: BrowserGameStartupTiming;
}
/** A 2D game drawn on a canvas over a 3D view. */
export interface World3DOverlay {
  /** The 2D game on the overlay: its stage, scope, pointer, keyboard, loop and textures. */
  readonly game: BrowserGame;
  readonly canvas: HTMLCanvasElement;
  /** Separate overlay placement/ready times and the 2D game's own preparation/submission durations. */
  getStartupTiming(): World3DOverlayStartupTiming;
  /** Where the stage is now, in CSS pixels from the 3D canvas's top left corner, and its scale: CSS pixels per unit. */
  readonly box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly scale: number;
  };
  /** Ends the 2D game and takes the overlay canvas away. The 3D canvas is left as it was. */
  dispose(): Promise<void>;
}

/** The fits an overlay takes: three that lay a stage of fixed size over the 3D canvas, and five that fill it. */
const PLANNED = ['expand', 'fixedWidth', 'fixedHeight', 'fixedNarrow', 'fixedWide'] as const;
const OVERLAY_FITS = ['stretch', 'contain', 'cover', ...PLANNED] as const;

const FORWARDED = [
  'pointerdown',
  'pointermove',
  'pointerup',
  'pointercancel',
  'click',
  'wheel',
  'contextmenu',
  'dblclick'
] as const;

/**
 * Lays a transparent 2D stage over `canvas` (the 3D canvas, which must sit in a positioned parent) and starts it.
 * Give interface nodes hit areas as usual; presses elsewhere fall through to the 3D canvas.
 */
export async function createWorld3DOverlay(
  canvas: HTMLCanvasElement,
  options: World3DOverlayOptions
): Promise<World3DOverlay> {
  const started = performance.now();
  if (!canvas || typeof canvas.getBoundingClientRect !== 'function' || !canvas.parentElement)
    throw new EgretError('WORLD3D_OVERLAY_OPTIONS_INVALID');
  if (!options || !(options.width > 0) || !(options.height > 0))
    throw new EgretError('WORLD3D_OVERLAY_OPTIONS_INVALID');
  if (
    (options.renderMode !== undefined && options.renderMode !== 'continuous' && options.renderMode !== 'on-demand') ||
    (options.effects !== undefined && typeof options.effects !== 'boolean') ||
    (options.hover !== undefined && typeof options.hover !== 'boolean') ||
    (options.onFrameTiming !== undefined && typeof options.onFrameTiming !== 'function') ||
    (options.measureSharedFrames !== undefined && typeof options.measureSharedFrames !== 'boolean') ||
    (options.webgl2PageBatching !== undefined &&
      options.webgl2PageBatching !== 'single-page' &&
      options.webgl2PageBatching !== 'multi-page') ||
    (options.webgl2Sampling !== undefined &&
      options.webgl2Sampling !== 'exact' &&
      options.webgl2Sampling !== 'hardware')
  )
    throw new EgretError('WORLD3D_OVERLAY_OPTIONS_INVALID');
  if ((options as { readonly orientation?: unknown }).orientation !== undefined)
    throw new EgretError('WORLD3D_OVERLAY_OPTIONS_INVALID', {
      cause: 'an overlay takes no orientation: it lies over a 3D picture, which is not turned'
    });
  const fit = options.fit ?? 'stretch';
  if (!(OVERLAY_FITS as readonly unknown[]).includes(fit)) throw new EgretError('WORLD3D_OVERLAY_OPTIONS_INVALID');
  // With a fit that fills the 3D canvas, the 2D game plans its own stage in an element laid exactly over it.
  const fills = (PLANNED as readonly string[]).includes(fit);
  if ((options.portrait !== undefined || options.insets !== undefined || options.uiScale !== undefined) && !fills)
    throw new EgretError('WORLD3D_OVERLAY_OPTIONS_INVALID', {
      cause: 'portrait, insets and uiScale go with a fit that fills the 3D canvas: ' + PLANNED.join(', ')
    });
  let placed = { x: 0, y: 0, width: 0, height: 0, scale: 0 };
  const doc = canvas.ownerDocument;
  const overlay = doc.createElement('canvas');
  overlay.className = 'egret-world3d-overlay';
  overlay.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;touch-action:none;background:transparent';
  const holder = fills ? doc.createElement('div') : undefined;
  if (holder !== undefined) {
    holder.className = 'egret-world3d-overlay-box';
    holder.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;pointer-events:none';
    overlay.style.pointerEvents = 'auto';
    // The whole element until the 2D game sizes it, so that its input has a surface to measure from the start.
    overlay.style.width = overlay.style.height = '100%';
    holder.appendChild(overlay);
  }
  canvas.parentElement.appendChild(holder ?? overlay);
  // The overlay follows the 3D canvas's box, wherever the page lays it out.
  const place = (): void => {
    const parent = canvas.parentElement!.getBoundingClientRect(),
      box = canvas.getBoundingClientRect();
    if (holder !== undefined) {
      // The 2D game sizes its canvas inside this element, and plans its stage, as the element changes.
      holder.style.left = `${box.left - parent.left + canvas.parentElement!.scrollLeft}px`;
      holder.style.top = `${box.top - parent.top + canvas.parentElement!.scrollTop}px`;
      holder.style.width = `${box.width}px`;
      holder.style.height = `${box.height}px`;
      return;
    }
    let width = box.width,
      height = box.height;
    if (fit !== 'stretch' && width > 0 && height > 0) {
      const wide = width / options.width,
        tall = height / options.height,
        scale = fit === 'contain' ? Math.min(wide, tall) : Math.max(wide, tall);
      width = options.width * scale;
      height = options.height * scale;
    }
    const x = (box.width - width) / 2,
      y = (box.height - height) / 2;
    placed = Object.freeze({ x, y, width, height, scale: width / options.width });
    overlay.style.left = `${box.left - parent.left + canvas.parentElement!.scrollLeft + x}px`;
    overlay.style.top = `${box.top - parent.top + canvas.parentElement!.scrollTop + y}px`;
    overlay.style.width = `${width}px`;
    overlay.style.height = `${height}px`;
  };
  place();
  const Resize = (globalThis as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
  const observer = Resize ? new Resize(place) : undefined;
  observer?.observe(canvas);
  const win = doc.defaultView ?? (globalThis as unknown as Window);
  win.addEventListener('resize', place);

  // Only the overlay gets more pixels. A stretched stage needs the larger of its two displayed scales.
  const automaticDensity = (): number | undefined => {
    const ratio = Number(win.devicePixelRatio ?? globalThis.devicePixelRatio),
      deviceRatio = ratio > 0 && Number.isFinite(ratio) ? ratio : 1;
    if (holder === undefined) return displayedDensity(options, placed, deviceRatio);
    return screenDensity({
      canvas: overlay,
      holder,
      fit: fit as ScreenFit,
      design: { width: options.width, height: options.height },
      portrait: options.portrait,
      orientation: 'any',
      shape: options,
      deviceRatio,
      reserveTurn: true,
      ...(options.uiScale === undefined ? {} : { uiScale: options.uiScale })
    });
  };
  const placedAt = performance.now();
  let game: BrowserGame;
  try {
    const pixelRatio = options.pixelRatio ?? automaticDensity();
    game = await createBrowserGame({
      canvas: overlay,
      width: options.width,
      height: options.height,
      backend: options.backend ?? 'webgl2',
      clearColor: 0,
      clearAlpha: 0,
      ...(options.renderMode === 'on-demand' ? { webgl2MaxPendingFrames: 1 } : {}),
      effects: options.effects ?? true,
      ...(options.renderMode === undefined ? {} : { renderMode: options.renderMode }),
      ...(options.hover === undefined ? {} : { hover: options.hover }),
      ...(options.onFrameTiming === undefined ? {} : { onFrameTiming: options.onFrameTiming }),
      ...(options.measureSharedFrames === undefined ? {} : { measureSharedFrames: options.measureSharedFrames }),
      ...(options.webgl2PageBatching === undefined ? {} : { webgl2PageBatching: options.webgl2PageBatching }),
      ...(options.webgl2Sampling === undefined ? {} : { webgl2Sampling: options.webgl2Sampling }),
      ...(options.uiScale === undefined ? {} : { uiScale: options.uiScale }),
      ...(fills && holder !== undefined ? { fit: fit as ScreenFit, fitTo: holder } : {}),
      ...(options.portrait === undefined ? {} : { portrait: options.portrait }),
      ...(options.insets === undefined ? {} : { insets: options.insets }),
      ...(options.blendSpace === undefined ? {} : { blendSpace: options.blendSpace }),
      ...(pixelRatio === undefined ? {} : { pixelRatio }),
      ...(options.update ? { update: options.update } : {}),
      ...(options.onError ? { onError: options.onError } : {}),
      ...(options.onWarning ? { onWarning: options.onWarning } : {})
    });
  } catch (cause) {
    observer?.disconnect();
    win.removeEventListener('resize', place);
    (holder ?? overlay).remove();
    throw cause;
  }

  // Pointers that started on an empty part of the interface belong to the 3D canvas until they lift.
  const passing = new Set<number>();
  let pendingClick: { id: number; x: number; y: number } | undefined;
  const empty = (event: MouseEvent): boolean => {
    const box = overlay.getBoundingClientRect();
    if (!(box.width > 0 && box.height > 0)) return true;
    // The stage's size now: the design, or with a fit that fills the 3D canvas, the plan's.
    const stage = fills ? game.screen : options;
    const x = ((event.clientX - box.left) / box.width) * stage.width,
      y = ((event.clientY - box.top) / box.height) * stage.height;
    try {
      return hitTestStage(game.stage, x, y) === undefined;
    } catch {
      return true;
    }
  };
  const reportHoverFailure = (cause: unknown): void => {
    if (options.onError !== undefined) options.onError(cause);
    else if (typeof globalThis.reportError === 'function') globalThis.reportError(cause);
    else void Promise.reject(cause);
  };
  const forward = (event: Event): void => {
    if (options.passThrough === false) return;
    const pointer = event as PointerEvent;
    const id = Number.isSafeInteger(pointer.pointerId) ? pointer.pointerId : -1;
    // A scene listener may obtain actual native capture from a forwarded down. Its trusted terminal
    // event then bypasses the overlay. Never retain that ownership for the next use of the same id.
    if (event.target !== overlay) {
      if (event.isTrusted && (event.type === 'pointerup' || event.type === 'pointercancel')) {
        passing.delete(id);
        if (pointer.isPrimary) pendingClick = undefined;
      }
      return;
    }
    let send: boolean;
    if (event.type === 'pointerdown') {
      passing.delete(id);
      if (pointer.isPrimary) pendingClick = undefined;
      send = empty(pointer);
      if (send) passing.add(id);
    } else if (event.type === 'pointerup' || event.type === 'pointercancel') {
      send = passing.delete(id);
      if (pointer.isPrimary) {
        // Native click is separate from the pointer pair. A drag out of UI cannot acquire scene click ownership.
        pendingClick =
          send && event.isTrusted && event.type === 'pointerup' && pointer.button === 0 && empty(pointer)
            ? { id, x: pointer.clientX, y: pointer.clientY }
            : undefined;
      }
    } else if (event.type === 'click') {
      const claimed = pendingClick;
      if (event.isTrusted) pendingClick = undefined;
      // Older browsers can report a trusted click as MouseEvent without an identifier.
      send =
        event.isTrusted &&
        pointer.detail > 0 &&
        claimed !== undefined &&
        (id === claimed.id ||
          (id === -1 && Math.abs(pointer.clientX - claimed.x) <= 1 && Math.abs(pointer.clientY - claimed.y) <= 1));
    } else if (event.type === 'pointermove') {
      // A drag that began on the scene stays with it; a hover goes where the interface is empty.
      send = passing.has(id) || (pointer.buttons === 0 && empty(pointer));
    } else send = empty(pointer);
    if (!send) return;
    event.stopImmediatePropagation();
    if (event.type !== 'pointermove' || passing.has(id)) event.preventDefault();
    const Kind = (event.constructor as typeof Event) ?? Event;
    const copy = new (Kind as unknown as new (type: string, init: object) => Event)(event.type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      detail: pointer.detail,
      clientX: pointer.clientX,
      clientY: pointer.clientY,
      screenX: pointer.screenX,
      screenY: pointer.screenY,
      movementX: pointer.movementX,
      movementY: pointer.movementY,
      button: pointer.button,
      buttons: pointer.buttons,
      pointerId: pointer.pointerId,
      pointerType: pointer.pointerType,
      isPrimary: pointer.isPrimary,
      pressure: pointer.pressure,
      ctrlKey: pointer.ctrlKey,
      shiftKey: pointer.shiftKey,
      altKey: pointer.altKey,
      metaKey: pointer.metaKey,
      deltaX: (event as WheelEvent).deltaX,
      deltaY: (event as WheelEvent).deltaY,
      deltaMode: (event as WheelEvent).deltaMode
    });
    canvas.dispatchEvent(copy);
    // A scene-owned original never reaches the overlay adapter. End its former hover, even if an
    // app's leave callback fails: the scene has already received its event.
    if (
      game.hover?.state === 'active' &&
      id >= 0 &&
      (pointer.pointerType === 'mouse' || pointer.pointerType === 'pen')
    ) {
      try {
        if (event.type === 'pointerdown') game.hover.leave(id, 'contact');
        else if (event.type === 'pointercancel') game.hover.leave(id, 'pointercancel');
        else if (event.type === 'pointermove') game.hover.leave(id, pointer.buttons === 0 ? 'outside' : 'contact');
      } catch (cause) {
        reportHoverFailure(cause);
      }
    }
  };
  // Capturing on the window runs before the 2D game's own listeners on the overlay.
  for (const type of FORWARDED) win.addEventListener(type, forward, { capture: true, passive: false });
  const releaseOwnership = (): void => {
    passing.clear();
    pendingClick = undefined;
  };
  const visibility = (): void => {
    if (doc.visibilityState === 'hidden') releaseOwnership();
  };
  const lock = (): void => {
    releaseOwnership();
    if (doc.pointerLockElement !== null && game.hover?.state === 'active') {
      try {
        game.hover.leaveAll('outside');
      } catch (cause) {
        reportHoverFailure(cause);
      }
    }
  };
  win.addEventListener('blur', releaseOwnership);
  win.addEventListener('pagehide', releaseOwnership);
  doc.addEventListener('visibilitychange', visibility);
  doc.addEventListener('pointerlockchange', lock);

  const stopScreenReport = createOverlayScreenReporter(game, overlay, canvas);
  const ready = performance.now();
  return {
    game,
    canvas: overlay,
    getStartupTiming: () =>
      Object.freeze({ placementMs: placedAt - started, readyMs: ready - started, game: game.getStartupTiming() }),
    get box() {
      if (!fills) return placed;
      const screen = game.screen,
        // The overlay is as large as the 3D canvas is, to the part of a unit that the whole units of the stage leave.
        size = (written: string, units: number): number => Number.parseFloat(written) || units * screen.scale;
      return Object.freeze({
        x: screen.left,
        y: screen.top,
        width: size(overlay.style.width, screen.width),
        height: size(overlay.style.height, screen.height),
        scale: screen.scale
      });
    },
    async dispose(): Promise<void> {
      stopScreenReport();
      for (const type of FORWARDED) win.removeEventListener(type, forward, { capture: true });
      win.removeEventListener('blur', releaseOwnership);
      win.removeEventListener('pagehide', releaseOwnership);
      doc.removeEventListener('visibilitychange', visibility);
      doc.removeEventListener('pointerlockchange', lock);
      releaseOwnership();
      observer?.disconnect();
      win.removeEventListener('resize', place);
      await game.dispose();
      (holder ?? overlay).remove();
    }
  };
}
