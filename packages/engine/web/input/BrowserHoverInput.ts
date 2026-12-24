// SPDX-License-Identifier: Apache-2.0
import { EgretError } from '@egret/runtime';
import { createHoverInput } from '@egret/engine/input/hover';
import type { HoverInput, HoverInputOptions, HoverLeaveReason, WheelUnit } from '@egret/engine/input/hover';
import { canvasTurn, isTurnTransform, stagePoint } from '../shared/canvasTurn.js';
import type { CanvasTurn } from '../shared/canvasTurn.js';

/**
 * Whether a wheel over the canvas also scrolls the page: only when nothing consumed it, never
 * (the canvas owns the wheel), or always (the listener is passive and cannot hold the page).
 */
export type WheelPagePolicy = 'unconsumed' | 'never' | 'always';
/** Browser hover input to make: its canvas, how far a page of wheel scrolls, and what is called on an error. */
export interface BrowserHoverInputOptions extends HoverInputOptions {
  /** The canvas the Engine draws on. Its CSS rectangle is mapped to the logical width and height. */
  readonly canvas: HTMLCanvasElement;
  /** Defaults to 'unconsumed'. */
  readonly wheelPage?: WheelPagePolicy;
  /**
   * For a stage whose size changes, as one fitted with `planScreen` does when the screen turns: its size now, read for
   * each event. `width` and `height` unless given.
   */
  readonly size?: () => { readonly width: number; readonly height: number };
  /**
   * Told when the adapter has stopped because a callback or an event failed. The input is closed
   * by then. Without it the failure is reported to the page as an uncaught error.
   */
  readonly onError?: (cause: unknown) => void;
}

interface Rectangle {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** How the engine itself shows the canvas, where the game has an orientation the page has not. */
  readonly turn: CanvasTurn;
}
/** Why the page cannot be mapped now. CSS the adapter cannot map is told; a canvas with no box is an ordinary state. */
interface Unmapped {
  readonly error: EgretError;
  readonly told: boolean;
}
interface Pair {
  readonly target: EventTarget;
  readonly type: string;
  readonly listener: EventListener;
  readonly options: AddEventListenerOptions;
}
const ownedSurfaces = new WeakSet<object>();
const units: readonly WheelUnit[] = ['pixel', 'line', 'page'];
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const same = (a: Rectangle, b: Rectangle): boolean =>
  a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height && a.turn === b.turn;
/** What a browser game does with the adapter it made: take it over for its rendering host, and release it. */
const gameHosts = new WeakMap<HoverInput, { take(): void; release(): void }>();
/**
 * Private host readiness for the browser game. An adapter the game has taken over no longer suspends the input when
 * the WebGL context is lost: it holds itself for the game's Host as it does for a page it cannot map, leaving what is
 * hovered with reason `viewport` and dropping events. The logical input is not touched, so a suspension of the
 * application stays through the loss and the restoration.
 */
export function takeBrowserHoverHost(input: HoverInput): void {
  gameHosts.get(input)?.take();
}
/** Gives up that hold, once the game has drawn a frame on the restored context. */
export function releaseBrowserHoverHost(input: HoverInput): void {
  gameHosts.get(input)?.release();
}

/**
 * Hover and wheel of the page for the canvas of a started Engine, in the same connected
 * profile as the pointer adapter, untransformed but for the engine's own turn. It captures no
 * pointer and sets no style, so it shares the canvas with that adapter.
 */
export function createBrowserHoverInput(options: BrowserHoverInputOptions): HoverInput {
  if (options === null || typeof options !== 'object' || Array.isArray(options))
    throw new EgretError('HOVER_INPUT_OPTIONS_INVALID');
  const { canvas: surface, wheelPage = 'unconsumed', onError, size, ...configuration } = options;
  if (
    (wheelPage !== 'unconsumed' && wheelPage !== 'never' && wheelPage !== 'always') ||
    (onError !== undefined && typeof onError !== 'function') ||
    (size !== undefined && typeof size !== 'function') ||
    surface === null ||
    typeof surface !== 'object'
  )
    throw new EgretError('HOVER_INPUT_OPTIONS_INVALID');
  const input = createHoverInput(configuration);
  const pairs: Pair[] = [];
  let closed = false,
    owned: object | undefined;
  /** A failure has nowhere to return to from a listener of the page. */
  function report(cause: unknown): void {
    if (onError !== undefined) onError(cause);
    else if (typeof globalThis.reportError === 'function') globalThis.reportError(cause);
  }
  function cleanup(): void {
    if (closed) return;
    closed = true;
    const failures: unknown[] = [];
    for (const pair of pairs.splice(0).reverse())
      try {
        pair.target.removeEventListener(pair.type, pair.listener, pair.options);
      } catch (cause) {
        failures.push(cause);
      }
    if (owned !== undefined) {
      ownedSurfaces.delete(owned);
      owned = undefined;
    }
    for (const cause of failures) report(cause);
  }
  try {
    input.onClose(cleanup);
    const win = globalThis.window,
      page = globalThis.document;
    if (win === undefined || page === undefined || typeof win.getComputedStyle !== 'function')
      throw new EgretError('HOVER_INPUT_SURFACE_INVALID');
    const { width: givenWidth, height: givenHeight } = input;
    const refused = (cause?: Error, told = true): Unmapped => ({
      error: new EgretError('HOVER_INPUT_SURFACE_INVALID', cause === undefined ? {} : { cause }),
      told
    });
    /** The rectangle of the canvas on the page, or why one scale and one offset cannot map it now. */
    function profile(): Rectangle | Unmapped {
      if (typeof surface?.getBoundingClientRect !== 'function') throw new EgretError('HOVER_INPUT_SURFACE_INVALID');
      if (surface.ownerDocument !== page || surface.isConnected !== true) return refused(undefined, false);
      const turn = canvasTurn(surface);
      // Of a canvas that the page hides a browser tells no transform: one the engine has turned is looked for first.
      if (turn !== 0 && measure() === undefined) return refused(undefined, false);
      let current: Node | null = surface,
        depth = 0;
      // Ordinary ancestors only: a turn, a skew, a mirror or a zoom would need a mapping this adapter does not have. It
      // has that of the quarter turn the engine itself gives a canvas.
      while (current !== page) {
        if (current === null || current.nodeType !== 1 || ++depth > 64) return refused();
        const style = win.getComputedStyle(current as Element),
          read = (name: string): string => style.getPropertyValue(name).trim();
        // Moving and positive scaling keep the canvas an upright rectangle, which the bounding rectangle maps as it is.
        const matrix = /^matrix\(([^)]*)\)$/.exec(read('transform'))?.[1]?.split(',').map(Number),
          scale = read('scale');
        if (
          (current === surface && turn !== 0
            ? !isTurnTransform(read('transform'), turn)
            : read('transform') !== 'none' &&
              !(
                matrix !== undefined &&
                matrix.length === 6 &&
                matrix.every(Number.isFinite) &&
                matrix[0]! > 0 &&
                matrix[3]! > 0 &&
                matrix[1] === 0 &&
                matrix[2] === 0
              )) ||
          read('rotate') !== 'none' ||
          read('perspective') !== 'none' ||
          (scale !== 'none' && !scale.split(/\s+/).every(part => Number(part) > 0))
        )
          return refused(
            new Error('the canvas or an element around it is rotated, skewed, mirrored or in perspective')
          );
        const zoom = read('zoom');
        if (zoom !== 'normal' && zoom !== '1') return refused();
        if (current === surface) {
          const edges = [
            'padding-top',
            'padding-right',
            'padding-bottom',
            'padding-left',
            'border-top-width',
            'border-right-width',
            'border-bottom-width',
            'border-left-width'
          ];
          if (
            read('object-fit') !== 'fill' ||
            edges.some(name => {
              const value = read(name);
              return value !== '0px' && value !== '0';
            })
          )
            return refused();
        }
        current = current.parentNode;
      }
      return measure() ?? refused(undefined, false);
    }
    /** The rectangle of the canvas, or nothing while it has no box. */
    function measure(): Rectangle | undefined {
      const { left, top, width: wide, height: high } = surface.getBoundingClientRect();
      if (!finite(left) || !finite(top) || !finite(wide) || !finite(high) || wide <= 0 || high <= 0) return undefined;
      return { left, top, width: wide, height: high, turn: canvasTurn(surface) };
    }
    const mapped = (value: Rectangle | Unmapped): value is Rectangle => !('error' in value);
    // Creation is strict: a page that cannot be mapped now is refused.
    const first = profile();
    if (!mapped(first)) throw first.error;
    let bounds = first;
    if (ownedSurfaces.has(surface)) throw new EgretError('HOVER_INPUT_SURFACE_BUSY');
    ownedSurfaces.add(surface);
    owned = surface;
    function fail(cause: unknown): void {
      cleanup();
      const failures = [cause];
      try {
        input.dispose();
      } catch (secondary) {
        failures.push(secondary);
      }
      for (const failure of failures) report(failure);
    }
    // A failure of the adapter's own work, or of a logical call that closed the input, ends the adapter.
    function guard(action: () => void): void {
      if (closed) return;
      try {
        action();
      } catch (cause) {
        fail(cause);
      }
    }
    // Refusals come with every movement of the mouse: one is told, and the next only after an accepted sample.
    let told = false;
    /**
     * One call into the logical input. When it throws and the input is still open, only that event was refused, as
     * a pointer too many or a pick over the node budget is: the others go on hovering. When the input has closed,
     * the error goes on to `guard`. A refused call returns nothing.
     */
    function logical<R>(operation: () => R): R | undefined {
      try {
        return operation();
      } catch (cause) {
        if (closed || input.state === 'closed') throw cause;
        if (!told) report(cause);
        told = true;
        return undefined;
      }
    }
    // While the page cannot be mapped, what was hovered has been left and events are dropped; the listeners stay.
    let unmapped = false,
      toldUnmapped = false;
    // The same while a browser game holds the adapter for its rendering host after a lost context.
    let gameHost = false,
      hostHeld = false;
    /** What is hovered is told under the old mapping; the next movement uses the new one. */
    function remap(): void {
      const next = profile();
      if (!mapped(next)) {
        if (!unmapped) {
          unmapped = true;
          logical(() => input.leaveAll('viewport'));
        }
        // CSS that cannot be mapped is told once; a canvas that is not shown is an ordinary state of the page.
        if (next.told && !toldUnmapped) {
          toldUnmapped = true;
          report(next.error);
        }
        return;
      }
      if (input.state !== 'closed') logical(() => input.setViewportRevision(input.viewportRevision + 1));
      unmapped = false;
      toldUnmapped = false;
      bounds = next;
    }
    /** The current mapping; nothing while the page cannot be mapped. */
    function current(): Rectangle | undefined {
      if (hostHeld) return undefined;
      // A layout change without a resize or a scroll shows as a rectangle that moved, or one that is gone.
      const now = measure();
      if (unmapped || now === undefined || !same(bounds, now)) remap();
      return unmapped ? undefined : bounds;
    }
    let observed = 0;
    // The platform orders its events; a clock that steps back is not passed on as a refused sample.
    const time = (event: Event): number =>
      (observed = Math.max(observed, finite(event.timeStamp) && event.timeStamp > 0 ? event.timeStamp : 0));
    function place(event: MouseEvent): { readonly globalX: number; readonly globalY: number } | undefined {
      const rect = current();
      if (rect === undefined) return undefined;
      if (!finite(event.clientX) || !finite(event.clientY)) throw new EgretError('HOVER_INPUT_EVENT_INVALID');
      const now = size?.(),
        sized = now !== undefined && finite(now.width) && finite(now.height) && now.width > 0 && now.height > 0;
      const width = sized ? now.width : givenWidth,
        height = sized ? now.height : givenHeight;
      const { x: globalX, y: globalY } = stagePoint(rect, rect.turn, width, height, event.clientX, event.clientY);
      return globalX >= 0 && globalY >= 0 && globalX < width && globalY < height ? { globalX, globalY } : undefined;
    }
    function identify(
      event: PointerEvent
    ): { readonly pointerId: number; readonly pointerType: 'mouse' | 'pen' } | undefined {
      const { pointerId, pointerType } = event;
      return Number.isSafeInteger(pointerId) && pointerId >= 0 && (pointerType === 'mouse' || pointerType === 'pen')
        ? { pointerId, pointerType }
        : undefined;
    }
    function hover(event: PointerEvent): void {
      const identity = identify(event);
      if (identity === undefined || input.state !== 'active') return;
      // A pressed pointer belongs to the contact that began with the press.
      if (event.buttons !== 0) {
        logical(() => input.leave(identity.pointerId, 'contact'));
        return;
      }
      const point = page.visibilityState === 'visible' ? place(event) : undefined;
      // A captured pointer is still reported after it has left the canvas.
      if (point === undefined) {
        logical(() => input.leave(identity.pointerId, 'outside'));
        return;
      }
      const accepted = logical(() => {
        input.sample({ ...identity, ...point, timestamp: time(event) });
        return true;
      });
      if (accepted === true) told = false;
    }
    function leave(event: PointerEvent, reason: HoverLeaveReason): void {
      const identity = identify(event);
      if (identity !== undefined && input.state !== 'closed') logical(() => input.leave(identity.pointerId, reason));
    }
    function wheel(event: WheelEvent): void {
      const point = input.state === 'active' ? place(event) : undefined;
      let consumed = false;
      if (point !== undefined) {
        const unit = units[event.deltaMode];
        if (unit === undefined || !finite(event.deltaX) || !finite(event.deltaY) || !finite(event.deltaZ))
          throw new EgretError('HOVER_INPUT_EVENT_INVALID');
        const sample = {
          ...point,
          deltaX: event.deltaX,
          deltaY: event.deltaY,
          deltaZ: event.deltaZ,
          unit,
          timestamp: time(event),
          zoom: event.ctrlKey === true
        };
        const result = logical(() => input.wheel(sample));
        if (result !== undefined) told = false;
        consumed = result === true;
      }
      if ((wheelPage === 'never' || (wheelPage === 'unconsumed' && consumed)) && event.cancelable)
        event.preventDefault();
    }
    function listen(
      target: EventTarget,
      type: string,
      action: (event: Event) => void,
      settings: AddEventListenerOptions = {}
    ): void {
      const listener: EventListener = event =>
        guard(() => {
          if (event.type === type) action(event);
        });
      const pair: Pair = { target, type, listener, options: settings };
      pairs.push(pair);
      target.addEventListener(type, listener, settings);
    }
    listen(surface, 'pointermove', event => hover(event as PointerEvent));
    listen(surface, 'pointerup', event => hover(event as PointerEvent));
    listen(surface, 'pointerdown', event => leave(event as PointerEvent, 'contact'));
    listen(surface, 'pointerleave', event => leave(event as PointerEvent, 'outside'));
    listen(surface, 'pointercancel', event => leave(event as PointerEvent, 'pointercancel'));
    // A passive listener lets the page scroll without waiting for this one. It cannot hold the page.
    listen(surface, 'wheel', event => wheel(event as WheelEvent), { passive: wheelPage === 'always' });
    listen(win, 'blur', () => logical(() => input.leaveAll('blur')));
    listen(win, 'pagehide', () => logical(() => input.leaveAll('pagehide')));
    listen(page, 'visibilitychange', () => {
      if (page.visibilityState !== 'visible') logical(() => input.leaveAll('hidden'));
    });
    listen(win, 'resize', remap);
    listen(win, 'orientationchange', remap);
    listen(win, 'scroll', remap, { capture: true });
    const viewport = win.visualViewport;
    if (viewport !== null && viewport !== undefined) {
      listen(viewport, 'resize', remap);
      listen(viewport, 'scroll', remap);
    }
    // A lost context suspends the input, and the application resumes it once its host is ready. An adapter a browser
    // game has taken over holds itself instead, until the game has drawn on the restored context.
    gameHosts.set(
      input,
      Object.freeze({
        take() {
          gameHost = true;
        },
        release() {
          hostHeld = false;
        }
      })
    );
    listen(surface, 'webglcontextlost', () => {
      if (!gameHost) logical(() => input.setInteractive(false));
      else if (!hostHeld && input.state !== 'closed') {
        hostHeld = true;
        logical(() => input.leaveAll('viewport'));
      }
    });
    return input;
  } catch (cause) {
    cleanup();
    const cleanupErrors: unknown[] = [];
    try {
      input.dispose();
    } catch (secondary) {
      cleanupErrors.push(secondary);
    }
    if (cause instanceof EgretError && cause.code === 'HOVER_INPUT_SURFACE_BUSY' && cleanupErrors.length === 0)
      throw cause;
    throw new EgretError('HOVER_INPUT_SURFACE_INVALID', { cause, cleanupErrors });
  }
}
