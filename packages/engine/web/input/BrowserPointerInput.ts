import { EgretError } from '@egret/runtime';
import { bindPointerSurface, createPointerInput } from '#egret-pointer-input';
import { canvasTurn, isTurnTransform, stagePoint } from '../shared/canvasTurn.js';
import type { CanvasTurn } from '../shared/canvasTurn.js';
import type {
  PointerInput,
  PointerInputOptions,
  PointerCancelReason,
  PointerSession,
  PointerUpdate
} from '#egret-pointer-input';

const APPLY = Reflect.apply;
const ownedSurfaces = new WeakSet<object>();
const claimedDowns = new WeakSet<Event>();
type Operation = (...args: unknown[]) => unknown;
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
  readonly capture: boolean;
  adding: boolean;
  removed: boolean;
}
function getter(prototype: object | undefined, name: string): Operation {
  const operation = prototype === undefined ? undefined : Object.getOwnPropertyDescriptor(prototype, name)?.get;
  if (typeof operation !== 'function') throw new EgretError('POINTER_INPUT_SURFACE_INVALID');
  return operation;
}
function method(prototype: object | undefined, name: string): Operation {
  const operation = prototype === undefined ? undefined : Object.getOwnPropertyDescriptor(prototype, name)?.value;
  if (typeof operation !== 'function') throw new EgretError('POINTER_INPUT_SURFACE_INVALID');
  return operation as Operation;
}
function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
function sameRectangle(a: Rectangle, b: Rectangle): boolean {
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height && a.turn === b.turn;
}

/** Private Play control arbitration on the existing browser pointer surface. */
export function claimBrowserPointerBegin(
  input: PointerInput,
  callback: Parameters<ReturnType<typeof bindPointerSurface>['claimBegin']>[0]
): () => void {
  return bindPointerSurface(input).claimBegin(callback);
}
export function wasBrowserPointerDownClaimed(event: PointerEvent): boolean {
  return claimedDowns.has(event);
}
/**
 * Private host readiness for the browser game: a lost WebGL context suspends the input for its host, and the
 * game gives that suspension up once it has drawn a frame on the restored context. A suspension of the
 * application or of the page stays. A closed input is left as it is.
 */
export function releaseBrowserPointerHost(input: PointerInput): void {
  if (input.state !== 'closed') bindPointerSurface(input).release('host');
}
export type { PointerCancelReason, PointerSample, PointerSession } from '#egret-pointer-input';

/** Pointer Events adapter for the explicit connected Canvas profile, untransformed but for the engine's own turn. */
export function createBrowserPointerInput(options: PointerInputOptions): PointerInput {
  if (options === null || typeof options !== 'object' || Array.isArray(options))
    throw new EgretError('POINTER_INPUT_OPTIONS_INVALID');
  const configuration = { ...options };
  const { width, height, onContact, size } = configuration;
  if (onContact !== undefined && typeof onContact !== 'function') throw new EgretError('POINTER_INPUT_OPTIONS_INVALID');
  if (size !== undefined && typeof size !== 'function') throw new EgretError('POINTER_INPUT_OPTIONS_INVALID');
  // The stage's size now: what `size` says while it says a size above 0, the size given otherwise.
  const stageSize = (): { readonly width: number; readonly height: number } => {
    const now = size?.();
    return now !== undefined && finite(now.width) && finite(now.height) && now.width > 0 && now.height > 0
      ? now
      : { width, height };
  };
  const sessions = new Map<number, PointerSession>();
  const logicalMouse = new Set<PointerSession>();
  let ownedSurface: object | undefined;
  const pairs: Pair[] = [];
  let closed = false;
  let capturesInFlight = 0;
  let releaseNative = (_id: number): void => {};
  let removePair = (_pair: Pair): void => {};
  let restoreStyle = (): void => {};
  let removeClose = (): void => {};
  let report = (_cause: unknown): void => {};
  function finalizeCleanup(): void {
    if (!closed || capturesInFlight !== 0 || pairs.some(pair => pair.adding)) return;
    if (ownedSurface !== undefined) {
      ownedSurfaces.delete(ownedSurface);
      ownedSurface = undefined;
    }
    pairs.length = 0;
    releaseNative = () => {};
    removePair = () => {};
    restoreStyle = () => {};
    removeClose = () => {};
    report = () => {};
  }
  function cleanup(): void {
    if (closed) return;
    closed = true;
    const failures: unknown[] = [];
    for (const pair of pairs.slice().reverse())
      try {
        removePair(pair);
      } catch (cause) {
        failures.push(cause);
      }
    // Clear logical native ownership before release can synchronously emit lostcapture.
    const ids = [...sessions].filter(([, session]) => !logicalMouse.has(session)).map(([id]) => id);
    sessions.clear();
    logicalMouse.clear();
    for (const id of ids)
      try {
        releaseNative(id);
      } catch (cause) {
        failures.push(cause);
      }
    try {
      restoreStyle();
    } catch (cause) {
      failures.push(cause);
    }
    try {
      removeClose();
    } catch (cause) {
      failures.push(cause);
    }
    try {
      for (const cause of failures) report(cause);
    } finally {
      finalizeCleanup();
    }
  }
  const input = createPointerInput({
    ...configuration,
    onContact(notification): void {
      const failures: unknown[] = [];
      if (notification.kind === 'end' || notification.kind === 'cancel') {
        const { session } = notification.contact;
        if (sessions.get(session.pointerId) === session) {
          sessions.delete(session.pointerId);
          try {
            if (!logicalMouse.delete(session)) releaseNative(session.pointerId);
          } catch (cause) {
            failures.push(cause);
          }
        }
      }
      // Application terminal cleanup still runs if a native release operation fails.
      try {
        onContact?.(notification);
      } catch (cause) {
        failures.push(cause);
      }
      if (failures.length === 1) throw failures[0];
      if (failures.length > 1) throw new AggregateError(failures, 'Pointer notification failed');
    }
  });
  try {
    const bridge = bindPointerSurface(input);
    const diagnose = bridge.report;
    report = diagnose;
    removeClose = bridge.onClose(cleanup);
    const surface = bridge.surface;
    const win = globalThis.window,
      document = globalThis.document;
    if (win === undefined || document === undefined) throw new EgretError('POINTER_INPUT_SURFACE_INVALID');
    const canvasBrand = getter(globalThis.HTMLCanvasElement?.prototype, 'width');
    const ownerDocument = getter(globalThis.Node?.prototype, 'ownerDocument');
    const parentNode = getter(globalThis.Node?.prototype, 'parentNode');
    const nodeType = getter(globalThis.Node?.prototype, 'nodeType');
    const connected = getter(globalThis.Node?.prototype, 'isConnected');
    const defaultView = getter(globalThis.Document?.prototype, 'defaultView');
    const visibility = getter(globalThis.Document?.prototype, 'visibilityState');
    // Pointer Lock is optional on a browser host. If present, read the native getter once.
    const lockElement = Object.getOwnPropertyDescriptor(
      globalThis.Document?.prototype ?? {},
      'pointerLockElement'
    )?.get;
    const inlineStyle = getter(globalThis.HTMLElement?.prototype, 'style');
    const styleValue = method(globalThis.CSSStyleDeclaration?.prototype, 'getPropertyValue');
    const stylePriority = method(globalThis.CSSStyleDeclaration?.prototype, 'getPropertyPriority');
    const styleSet = method(globalThis.CSSStyleDeclaration?.prototype, 'setProperty');
    const styleRemove = method(globalThis.CSSStyleDeclaration?.prototype, 'removeProperty');
    const rectangle = method(globalThis.Element?.prototype, 'getBoundingClientRect');
    const rectLeft = getter(globalThis.DOMRectReadOnly?.prototype, 'left');
    const rectTop = getter(globalThis.DOMRectReadOnly?.prototype, 'top');
    const rectWidth = getter(globalThis.DOMRectReadOnly?.prototype, 'width');
    const rectHeight = getter(globalThis.DOMRectReadOnly?.prototype, 'height');
    const setCapture = method(globalThis.Element?.prototype, 'setPointerCapture');
    const hasCapture = method(globalThis.Element?.prototype, 'hasPointerCapture');
    const releaseCapture = method(globalThis.Element?.prototype, 'releasePointerCapture');
    const add = method(globalThis.EventTarget?.prototype, 'addEventListener');
    const remove = method(globalThis.EventTarget?.prototype, 'removeEventListener');
    const eventType = getter(globalThis.Event?.prototype, 'type');
    const timestamp = getter(globalThis.Event?.prototype, 'timeStamp');
    const pointerId = getter(globalThis.PointerEvent?.prototype, 'pointerId');
    const pointerType = getter(globalThis.PointerEvent?.prototype, 'pointerType');
    const pressure = getter(globalThis.PointerEvent?.prototype, 'pressure');
    const contactWidth = getter(globalThis.PointerEvent?.prototype, 'width');
    const contactHeight = getter(globalThis.PointerEvent?.prototype, 'height');
    const clientX = getter(globalThis.MouseEvent?.prototype, 'clientX');
    const clientY = getter(globalThis.MouseEvent?.prototype, 'clientY');
    const buttons = getter(globalThis.MouseEvent?.prototype, 'buttons');
    const computedStyle = win.getComputedStyle;
    if (typeof computedStyle !== 'function') throw new EgretError('POINTER_INPUT_SURFACE_INVALID');
    function assertOpen(): void {
      if (closed || input.state === 'closed') throw new EgretError('POINTER_INPUT_CLOSED');
    }
    function dom(operation: Operation, receiver: unknown, args: readonly unknown[] = []): unknown {
      assertOpen();
      const value = APPLY(operation, receiver, args);
      assertOpen();
      return value;
    }
    const lockedHere = (): boolean => lockElement !== undefined && dom(lockElement, document) === surface;
    let mouseLocked = lockedHere();
    function css(style: unknown, name: string): string {
      const value = dom(styleValue, style, [name]);
      if (typeof value !== 'string') throw new EgretError('POINTER_INPUT_SURFACE_INVALID');
      return value.trim();
    }
    // A refusal says which rule of the page's layout was broken, since the code alone cannot.
    const refused = (why: string, told = true): Unmapped => ({
      error: new EgretError('POINTER_INPUT_SURFACE_INVALID', { cause: new Error(why) }),
      told
    });
    /**
     * Whether a computed `transform` keeps the element an upright rectangle: none, or a matrix that only moves and
     * scales it by positive amounts. The bounding rectangle then still maps the pointer straight onto the canvas.
     */
    function upright(transform: string): boolean {
      if (transform === 'none') return true;
      const match = /^matrix\(([^)]*)\)$/.exec(transform);
      if (!match) return false;
      const m = match[1]!.split(',').map(Number);
      return m.length === 6 && m.every(Number.isFinite) && m[0]! > 0 && m[3]! > 0 && m[1] === 0 && m[2] === 0;
    }
    /** The rectangle of the canvas on the page, or why the page cannot be mapped now. */
    function profile(): Rectangle | Unmapped {
      dom(canvasBrand, surface);
      if (
        dom(ownerDocument, surface) !== document ||
        dom(defaultView, document) !== win ||
        dom(connected, surface) !== true
      )
        return refused('the canvas is not in this page: add it to the document before starting input', false);
      let current: unknown = surface;
      const seen = new Set<unknown>(),
        turn = canvasTurn(surface);
      if (turn !== 0) {
        // Of a canvas that the page hides a browser tells no transform: one the engine has turned is looked for first.
        const now = measure(turn);
        if (!mapped(now)) return now;
      }
      // Ordinary ancestors only: shadow roots and anything that turns, skews or mirrors the canvas are refused, but for
      // the quarter turn the engine itself gives the canvas.
      while (current !== document) {
        if (
          current === null ||
          current === undefined ||
          seen.has(current) ||
          seen.size >= 64 ||
          dom(nodeType, current) !== 1
        )
          return refused(
            'the canvas must be inside ordinary elements of the page, at most 64 deep and not in a shadow root'
          );
        seen.add(current);
        const style = dom(computedStyle as Operation, win, [current]);
        const where = current === surface ? 'the canvas' : 'an element around the canvas';
        const transform = css(style, 'transform');
        if (current === surface && turn !== 0 ? !isTurnTransform(transform, turn) : !upright(transform))
          return refused(
            where +
              ' has a CSS transform that rotates, skews or mirrors it; only moving and positive scaling are supported'
          );
        if (css(style, 'rotate') !== 'none') return refused(where + ' has a CSS rotate');
        if (css(style, 'perspective') !== 'none') return refused(where + ' has a CSS perspective');
        const scale = css(style, 'scale');
        if (scale !== 'none' && !scale.split(/\s+/).every(part => Number(part) > 0))
          return refused(where + ' has a CSS scale that is not positive');
        const zoom = css(style, 'zoom');
        if (zoom !== 'normal' && zoom !== '1') return refused(where + ' has a CSS zoom other than 1');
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
          if (css(style, 'object-fit') !== 'fill') return refused('the canvas has a CSS object-fit other than fill');
          if (
            edges.some(name => {
              const value = css(style, name);
              return value !== '0px' && value !== '0';
            })
          )
            return refused('the canvas has a CSS border or padding; put them on an element around it instead');
        }
        current = dom(parentNode, current);
      }
      return measure(turn);
    }
    /** The rectangle of the canvas, which the engine shows with this turn; one without a size is an ordinary state. */
    function measure(turn: CanvasTurn): Rectangle | Unmapped {
      const value = dom(rectangle, surface);
      const left = dom(rectLeft, value),
        top = dom(rectTop, value),
        width = dom(rectWidth, value),
        height = dom(rectHeight, value);
      if (!finite(left) || !finite(top) || !finite(width) || !finite(height) || width <= 0 || height <= 0)
        return refused(
          'the canvas has no size on the page: give it or the element around it a width and a height',
          false
        );
      return { left, top, width, height, turn };
    }
    const mapped = (value: Rectangle | Unmapped): value is Rectangle => !('error' in value);
    // Creation is strict: a page that cannot be mapped now is refused, with the rule it broke.
    const first = profile();
    if (!mapped(first)) throw first.error;
    let bounds = first;
    if (ownedSurfaces.has(surface)) throw new EgretError('POINTER_INPUT_SURFACE_BUSY');
    ownedSurfaces.add(surface);
    ownedSurface = surface;
    releaseNative = (id): void => {
      if (APPLY(hasCapture, surface, [id]) === true) APPLY(releaseCapture, surface, [id]);
    };
    removePair = pair => {
      if (pair.adding || pair.removed) return;
      pair.removed = true;
      APPLY(remove, pair.target, [pair.type, pair.listener, pair.capture]);
    };
    const style = dom(inlineStyle, surface);
    const previousValue = dom(styleValue, style, ['touch-action']);
    const previousPriority = dom(stylePriority, style, ['touch-action']);
    if (typeof previousValue !== 'string' || typeof previousPriority !== 'string')
      throw new EgretError('POINTER_INPUT_SURFACE_INVALID');
    let styleChanged = true;
    restoreStyle = (): void => {
      if (!styleChanged) return;
      styleChanged = false;
      if (previousValue === '') APPLY(styleRemove, style, ['touch-action']);
      else APPLY(styleSet, style, ['touch-action', previousValue, previousPriority]);
    };
    // Set before the first pointerdown: changing touch-action during a gesture is too late.
    dom(styleSet, style, ['touch-action', 'none', 'important']);
    function fail(cause: unknown): void {
      cleanup();
      try {
        if (input.state !== 'closed') input.cancelAll('error');
      } catch (secondary) {
        diagnose(secondary);
      } finally {
        try {
          input.dispose();
        } catch (secondary) {
          diagnose(secondary);
        }
      }
      diagnose(cause);
    }
    // A failure of the adapter's own native work, or of a logical call that closed the input, ends the adapter.
    function guard(action: () => void): void {
      if (closed) return;
      try {
        action();
      } catch (cause) {
        fail(cause);
      }
    }
    /**
     * One call into the logical input. When it throws and the input is still open, only that event was refused,
     * as a pointer too many or a pick over the node budget is: the cause is reported and the adapter goes on.
     * When the input has closed, the error goes on to `guard`, which lets go of the page. A refused call returns
     * nothing.
     */
    function logical<R>(operation: () => R): R | undefined {
      try {
        return operation();
      } catch (cause) {
        if (closed || input.state === 'closed') throw cause;
        diagnose(cause);
        return undefined;
      }
    }
    function cancel(reason: PointerCancelReason): void {
      logical(() => input.cancelAll(reason));
    }
    // While the page cannot be mapped, the surface holds the input suspended; CSS it cannot map is told once.
    let unmapped = false,
      toldUnmapped = false;
    /** The input is suspended until the page can be mapped again; its listeners and touch-action stay. */
    function suspend(reason: Unmapped): undefined {
      if (!unmapped) cancel('viewport');
      if (reason.told && !toldUnmapped) {
        toldUnmapped = true;
        diagnose(reason.error);
      }
      if (!unmapped) {
        unmapped = true;
        logical(() => bridge.hold('surface'));
      }
      return undefined;
    }
    /** The current mapping, measured anew; nothing while the page cannot be mapped. */
    function refresh(force: boolean): Rectangle | undefined {
      const next = profile();
      if (!mapped(next)) return suspend(next);
      if (unmapped || force || !sameRectangle(bounds, next)) {
        // Cancellation uses the old revision; only fresh downs use the new mapping.
        cancel('viewport');
        assertOpen();
        // A terminal observer may itself commit another CSS layout change.
        const committed = profile();
        if (!mapped(committed)) return suspend(committed);
        if (unmapped) {
          unmapped = false;
          toldUnmapped = false;
          logical(() => bridge.release('surface'));
        }
        logical(() => input.setViewportRevision(input.viewportRevision + 1));
        bounds = committed;
      }
      return bounds;
    }
    function identify(event: unknown): { id: number; type: 'mouse' | 'touch' | 'pen' } | undefined {
      let id: unknown;
      try {
        id = APPLY(pointerId, event, []);
      } catch {
        return undefined;
      }
      const type = APPLY(pointerType, event, []);
      if (
        !finite(id) ||
        !Number.isSafeInteger(id) ||
        id < -2147483648 ||
        id > 2147483647 ||
        id === -1 ||
        (type !== 'mouse' && type !== 'touch' && type !== 'pen')
      )
        return undefined;
      return { id, type };
    }
    let observed = 0;
    // The platform orders its events; a clock that steps back, even between two pointers, is not passed on as a
    // refused sample.
    const clock = (time: unknown): number => (observed = Math.max(observed, finite(time) && time > 0 ? time : 0));
    /** What one event says of its contact, or nothing when it carries a value that cannot be used: that is told. */
    function update(event: unknown, rect: Rectangle): PointerUpdate | undefined {
      const x = APPLY(clientX, event, []),
        y = APPLY(clientY, event, []);
      const heldButtons = APPLY(buttons, event, []),
        time = clock(APPLY(timestamp, event, []));
      const p = APPLY(pressure, event, []),
        w = APPLY(contactWidth, event, []),
        h = APPLY(contactHeight, event, []);
      if (!finite(x) || !finite(y) || !finite(heldButtons) || !finite(p) || !finite(w) || !finite(h)) {
        diagnose(new EgretError('POINTER_INPUT_EVENT_INVALID'));
        return undefined;
      }
      // Map CSS coordinates once. Device pixel ratio belongs to rendering only.
      const stage = stageSize(),
        point = stagePoint(rect, rect.turn, stage.width, stage.height, x, y);
      return {
        globalX: point.x,
        globalY: point.y,
        buttons: heldButtons,
        timestamp: time,
        pressure: p,
        // The contact is as wide on a turned stage as it is high on the page.
        width: rect.turn === 0 ? w : h,
        height: rect.turn === 0 ? h : w
      };
    }
    function acquireNative(id: number, session: PointerSession): void {
      capturesInFlight++;
      let failed = false,
        failure: unknown;
      try {
        dom(setCapture, surface, [id]);
      } catch (cause) {
        failed = true;
        failure = cause;
        throw cause;
      } finally {
        try {
          // A controlled native operation may close/cancel before completing capture.
          // Compensate after it returns, while retaining this surface's ownership.
          if (closed || sessions.get(id) !== session) {
            try {
              if (APPLY(hasCapture, surface, [id]) === true) APPLY(releaseCapture, surface, [id]);
            } catch (cause) {
              if (failed)
                throw new EgretError('POINTER_INPUT_NATIVE_FAILED', { cause: failure, cleanupErrors: [cause] });
              throw cause;
            }
          }
        } finally {
          capturesInFlight--;
          finalizeCleanup();
        }
      }
    }
    function pointer(event: Event, kind: 'down' | 'move' | 'up' | 'cancel' | 'lost'): void {
      const identity = identify(event);
      if (identity === undefined || (kind !== 'down' && !sessions.has(identity.id))) return;
      const rect = refresh(false);
      // A page that cannot be mapped drops the event; the contacts it held were cancelled with `viewport`.
      if (rect === undefined) return;
      if (kind === 'down') {
        if (sessions.has(identity.id) || input.state !== 'active' || dom(visibility, document) !== 'visible') return;
        const values = update(event, rect);
        const session =
          values === undefined
            ? undefined
            : logical(() =>
                bridge.begin({ pointerId: identity.id, pointerType: identity.type, ...values }, () =>
                  claimedDowns.add(event)
                )
              );
        // A begin observer may synchronously cancel, suspend or close the input.
        if (session === undefined || closed || !input.contacts.some(contact => contact.session === session)) return;
        sessions.set(identity.id, session);
        // Browsers reject setPointerCapture while this mouse is pointer-locked.
        // Window move/up delivery still maintains its logical contact.
        if (identity.type === 'mouse' && lockedHere()) logicalMouse.add(session);
        else acquireNative(identity.id, session);
        return;
      }
      const session = sessions.get(identity.id);
      if (session === undefined || session.pointerType !== identity.type) return;
      if (kind === 'move') {
        const values = update(event, rect);
        if (values !== undefined) logical(() => input.move(session, values));
      } else if (kind === 'up') {
        const values = update(event, rect);
        // A native up always ends its contact: when its sample is refused, the contact is cancelled with error.
        if (values === undefined || logical(() => input.end(session, values)) === undefined)
          logical(() => input.cancel(session, 'error'));
      } else if (kind !== 'lost' || !logicalMouse.has(session))
        logical(() => input.cancel(session, kind === 'cancel' ? 'pointercancel' : 'lostcapture'));
    }
    function listen(target: EventTarget, type: string, capture: boolean, action: (event: Event) => void): void {
      assertOpen();
      const listener: EventListener = event =>
        guard(() => {
          if (APPLY(eventType, event, []) === type) action(event);
        });
      const pair: Pair = { target, type, listener, capture, adding: true, removed: false };
      pairs.push(pair);
      let failed = false,
        failure: unknown;
      try {
        APPLY(add, target, [type, listener, capture]);
      } catch (cause) {
        failed = true;
        failure = cause;
        throw cause;
      } finally {
        pair.adding = false;
        if (closed) {
          try {
            removePair(pair);
          } catch (cause) {
            if (failed) throw new EgretError('POINTER_INPUT_NATIVE_FAILED', { cause: failure, cleanupErrors: [cause] });
            throw cause;
          } finally {
            finalizeCleanup();
          }
        }
      }
      assertOpen();
    }
    listen(surface as EventTarget, 'pointerdown', false, event => pointer(event, 'down'));
    listen(win, 'pointermove', true, event => pointer(event, 'move'));
    listen(win, 'pointerup', true, event => pointer(event, 'up'));
    listen(win, 'pointercancel', true, event => pointer(event, 'cancel'));
    listen(surface as EventTarget, 'lostpointercapture', false, event => pointer(event, 'lost'));
    if (lockElement !== undefined)
      listen(document, 'pointerlockchange', false, () => {
        const next = lockedHere();
        if (next === mouseLocked) return;
        mouseLocked = next;
        // A lock transition changes mouse ownership, not an independent touch.
        for (const session of [...sessions.values()])
          if (session.pointerType === 'mouse') logical(() => input.cancel(session, 'lostcapture'));
      });
    listen(win, 'blur', false, () => cancel('blur'));
    listen(win, 'pagehide', false, () => cancel('pagehide'));
    listen(document, 'visibilitychange', false, () => {
      if (dom(visibility, document) !== 'visible') cancel('hidden');
    });
    listen(win, 'resize', false, () => {
      refresh(true);
    });
    listen(win, 'orientationchange', false, () => {
      refresh(true);
    });
    listen(win, 'scroll', true, () => {
      refresh(true);
    });
    const viewport = win.visualViewport;
    if (viewport !== null && viewport !== undefined) {
      listen(viewport, 'resize', false, () => {
        refresh(true);
      });
      listen(viewport, 'scroll', false, () => {
        refresh(true);
      });
    }
    // A lost context suspends the input for its host. The application's `setInteractive(true)`, or the browser
    // game once it has drawn on the restored context, gives that up: host readiness must precede resume.
    listen(surface as EventTarget, 'webglcontextlost', false, () => logical(() => bridge.hold('host')));
    return input;
  } catch (cause) {
    cleanup();
    try {
      input.dispose();
    } catch (secondary) {
      report(secondary);
    }
    throw new EgretError('POINTER_INPUT_SURFACE_INVALID', { cause });
  }
}
