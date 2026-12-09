// SPDX-License-Identifier: Apache-2.0
import { EgretError } from '@egret/runtime';
import type { DisplayObject } from '@egret/runtime';
import type { HoverInput, WheelPoint } from '../input/hoverInputTypes.js';
import type { PointerContact, PointerInput, PointerSession, PointerType } from '../input/pointerInputTypes.js';
import { screenControlFor, trackScreenControl } from '../internal/uiControlReportState.js';
import { claimContact } from './contactClaims.js';

/**
 * The scroll position of one axis of a clipped viewport an application draws itself.
 *
 * It owns the offset only. The wheel arrives from the hover input, a drag of the scrollbar thumb
 * and a pan of the content from the contact input, and keys through its methods. The application
 * moves its content and draws its thumb from what the control reports.
 */

export type ScrollAxis = 'x' | 'y';

/** How the wheel scrolls: the hover input, the target, and how far one line is. */
export interface ScrollWheelOptions {
  readonly hover: HoverInput;
  /** The viewport. A wheel over it or over a descendant scrolls. */
  readonly target: DisplayObject;
  /** Logical units of one wheel line. Defaults to 40. */
  readonly lineLength?: number;
  /**
   * Reads the other axis of the wheel when its own is still: an ordinary mouse wheel, which turns only up and down,
   * then scrolls a sideways list. Leave it off for a list inside a page that scrolls the other way, whose wheel should
   * scroll the page. Defaults to false.
   */
  readonly crossAxis?: boolean;
}

/** A scroll thumb to drag: its input and target, its track's length and its shortest length. */
export interface ScrollThumbOptions {
  readonly input: PointerInput;
  /** The thumb of the scrollbar. One contact drags it. */
  readonly target: DisplayObject;
  /** Length of the track the thumb moves along, in logical units. */
  readonly trackLength: number;
  /** The shortest the thumb is drawn. Defaults to 16, and is never more than the track. */
  readonly minimumLength?: number;
}

/**
 * Dragging the content itself: its input and viewport, the kinds of pointer that pan, and how far a contact moves
 * before it pans rather than presses what is under it.
 */
export interface ScrollPanOptions {
  readonly input: PointerInput;
  /**
   * The viewport. A contact that begins on it or on a display object inside it may pan, on empty space or on a row
   * alike. It stays where it is while its content scrolls: the clipped container, not the content. For a list of a
   * UI root, the `target` of the list's handle.
   */
  readonly target: DisplayObject;
  /** The kinds of pointer that pan. Defaults to touch alone; add `'mouse'` or `'pen'` to pan with them too. */
  readonly pointerTypes?: readonly PointerType[];
  /**
   * How far, in stage units, a contact moves before it pans. Shorter moves stay a press of what it began on, so that a
   * tap on a row still activates the row. Defaults to 12, the distance of a tap.
   */
  readonly slop?: number;
}

/** A scroll control to make: its axis, the lengths of its viewport and content, its wheel, thumb and pan, and what it calls. */
export interface ScrollControlOptions {
  /** The axis of the stage the offset moves along. Defaults to 'y'. */
  readonly axis?: ScrollAxis;
  /** Lengths of the viewport and of the content along the axis, in logical units. */
  readonly viewportLength: number;
  readonly contentLength: number;
  /** Where it starts. Defaults to 0 and is clamped to the range. */
  readonly offset?: number;
  readonly wheel?: ScrollWheelOptions;
  readonly thumb?: ScrollThumbOptions;
  readonly pan?: ScrollPanOptions;
  readonly onScroll?: (offset: number) => void;
  readonly onDragChange?: (dragging: boolean) => void;
  /** Told when a pan starts and when it ends. */
  readonly onPanChange?: (panning: boolean) => void;
}

/** Where the thumb is on its track and how long it is. */
export interface ScrollThumb {
  /** Where the thumb begins on its track, and how long it is, in logical units. */
  readonly start: number;
  readonly length: number;
}

/** Scrolling along one axis: the offset and its maximum, the thumb, and calls that scroll by lines, pages or to the ends. */
export interface ScrollControl {
  readonly axis: ScrollAxis;
  readonly offset: number;
  /** The largest offset: the content that does not fit, or zero. */
  readonly maximum: number;
  readonly viewportLength: number;
  readonly contentLength: number;
  /** Present when a thumb was given. A thumb as long as its track means nothing can scroll. */
  readonly thumb: ScrollThumb | undefined;
  readonly dragging: boolean;
  /** Whether a contact pans the content now. */
  readonly panning: boolean;
  readonly enabled: boolean;
  /** Each returns whether the offset changed. */
  scrollTo(offset: number): boolean;
  scrollBy(delta: number): boolean;
  /** One wheel line, or one viewport less one line, toward the end (1) or the start (-1). */
  line(direction: 1 | -1): boolean;
  page(direction: 1 | -1): boolean;
  toStart(): boolean;
  toEnd(): boolean;
  /** New lengths after a layout or a change of content. The offset is clamped to the new range. */
  setLengths(viewportLength: number, contentLength: number): void;
  setEnabled(enabled: boolean): void;
  dispose(): void;
}

function length(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function displayTarget(value: unknown): DisplayObject {
  if (value === null || typeof value !== 'object' || typeof (value as DisplayObject).on !== 'function')
    throw new EgretError('UI_CONTROL_OPTIONS');
  return value as DisplayObject;
}

/** Where a contact is from where it began: in stage units, and along and across the axis of one viewport. */
interface PanMeasure {
  readonly distance: number;
  readonly along: number;
  readonly cross: number;
}
/** One viewport that a contact began in, waiting to learn whether the contact pans it. */
interface PanCandidate {
  readonly slop: number;
  abandoned: boolean;
  readonly live: () => boolean;
  readonly measure: (contact: PointerContact) => PanMeasure | undefined;
  /** Whether the offset can move the way a finger that went `along` carries the content. */
  readonly canMove: (along: number) => boolean;
  readonly win: (contact: PointerContact) => void;
  readonly follow: (contact: PointerContact) => void;
  readonly end: () => void;
}
/** The viewports one contact began in, innermost first, and the one it pans once it has moved far enough. */
interface PanGesture {
  readonly input: PointerInput;
  readonly candidates: PanCandidate[];
  winner: PanCandidate | undefined;
  sequence: number;
}
const gestures = new WeakMap<PointerSession, PanGesture>();
/** The drags of other controls: a contact that begins on one of them is theirs, not a pan. */
const DRAGGED = new Set(['range', 'movement', 'scroll']);

/**
 * Moves one contact on. The first viewport, innermost first, whose contact has gone further than its slop along its own
 * axis pans; one it went across, or one already at its end when a viewport outside it could still move, leaves the
 * contact to the next. A viewport still within its slop holds back those outside it.
 */
function advancePan(gesture: PanGesture, contact: PointerContact): void {
  if (contact.sequence === gesture.sequence) return;
  gesture.sequence = contact.sequence;
  if (gesture.winner !== undefined) {
    gesture.winner.follow(contact);
    return;
  }
  const { candidates } = gesture;
  for (let index = 0; index < candidates.length; index++) {
    const candidate = candidates[index]!;
    if (candidate.abandoned) continue;
    const measured = candidate.live() ? candidate.measure(contact) : undefined;
    if (measured === undefined) {
      candidate.abandoned = true;
      continue;
    }
    if (measured.distance <= candidate.slop) return;
    if (
      Math.abs(measured.along) < Math.abs(measured.cross) ||
      (!candidate.canMove(measured.along) && candidates.some((other, at) => at > index && !other.abandoned))
    ) {
      candidate.abandoned = true;
      continue;
    }
    gesture.winner = candidate;
    try {
      candidate.win(contact);
    } finally {
      // Whatever the callback of the pan does, the press of what the contact began on ends here.
      claimContact(gesture.input, contact.session);
    }
    return;
  }
}
function endPan(session: PointerSession): void {
  const gesture = gestures.get(session);
  if (gesture === undefined) return;
  gestures.delete(session);
  gesture.winner?.end();
}

/** Scrolls content past a viewport along one axis, by wheel, by dragging a thumb, or by calls. */
export function createScrollControl(options: ScrollControlOptions): ScrollControl {
  if (options === null || typeof options !== 'object' || Array.isArray(options))
    throw new EgretError('UI_CONTROL_OPTIONS');
  const { axis = 'y', wheel, thumb, pan, onScroll, onDragChange, onPanChange } = options;
  let { viewportLength, contentLength } = options;
  const initial = options.offset ?? 0;
  if (
    (axis !== 'x' && axis !== 'y') ||
    !length(viewportLength) ||
    viewportLength <= 0 ||
    !length(contentLength) ||
    !length(initial) ||
    (onScroll !== undefined && typeof onScroll !== 'function') ||
    (onDragChange !== undefined && typeof onDragChange !== 'function') ||
    (onPanChange !== undefined && typeof onPanChange !== 'function')
  )
    throw new EgretError('UI_CONTROL_OPTIONS');
  let lineLength = 40,
    trackLength = 0,
    minimumLength = 16;
  if (wheel !== undefined) {
    if (
      wheel === null ||
      typeof wheel !== 'object' ||
      wheel.hover === null ||
      typeof wheel.hover !== 'object' ||
      wheel.hover.events === null ||
      typeof wheel.hover.events !== 'object'
    )
      throw new EgretError('UI_CONTROL_OPTIONS');
    displayTarget(wheel.target);
    lineLength = wheel.lineLength ?? 40;
    if (!length(lineLength) || lineLength <= 0) throw new EgretError('UI_CONTROL_OPTIONS');
    if (wheel.crossAxis !== undefined && typeof wheel.crossAxis !== 'boolean')
      throw new EgretError('UI_CONTROL_OPTIONS');
  }
  if (thumb !== undefined) {
    if (
      thumb === null ||
      typeof thumb !== 'object' ||
      thumb.input === null ||
      typeof thumb.input !== 'object' ||
      typeof thumb.input.observe !== 'function'
    )
      throw new EgretError('UI_CONTROL_OPTIONS');
    displayTarget(thumb.target);
    trackLength = thumb.trackLength;
    minimumLength = thumb.minimumLength ?? 16;
    if (!length(trackLength) || trackLength <= 0 || !length(minimumLength)) throw new EgretError('UI_CONTROL_OPTIONS');
  }
  let slop = 12;
  let panTypes: ReadonlySet<PointerType> = new Set(['touch']);
  if (pan !== undefined) {
    if (
      pan === null ||
      typeof pan !== 'object' ||
      pan.input === null ||
      typeof pan.input !== 'object' ||
      typeof pan.input.observe !== 'function' ||
      pan.input.events === null ||
      typeof pan.input.events !== 'object'
    )
      throw new EgretError('UI_CONTROL_OPTIONS');
    displayTarget(pan.target);
    slop = pan.slop ?? 12;
    if (!length(slop)) throw new EgretError('UI_CONTROL_OPTIONS');
    if (pan.pointerTypes !== undefined) {
      const kinds = pan.pointerTypes;
      if (
        !Array.isArray(kinds) ||
        kinds.length === 0 ||
        kinds.length > 3 ||
        kinds.some(kind => kind !== 'touch' && kind !== 'mouse' && kind !== 'pen') ||
        new Set(kinds).size !== kinds.length
      )
        throw new EgretError('UI_CONTROL_OPTIONS');
      panTypes = new Set(kinds);
    }
  }
  let closed = false,
    enabled = true;
  const range = (): number => Math.max(0, contentLength - viewportLength);
  let offset = Math.min(initial, range());
  let drag: { readonly session: PointerContact['session']; readonly origin: number; readonly from: number } | undefined;
  // The contact that pans the content, and where it was along the axis of the viewport when last seen.
  let panned: { readonly session: PointerSession; last: number } | undefined;

  function open(): void {
    if (closed) throw new EgretError('UI_CONTROL_CLOSED');
  }
  function move(next: number): boolean {
    const clamped = Math.min(range(), Math.max(0, next));
    if (clamped === offset) return false;
    offset = clamped;
    onScroll?.(clamped);
    return true;
  }
  function request(next: number): boolean {
    open();
    if (typeof next !== 'number' || !Number.isFinite(next)) throw new EgretError('UI_CONTROL_OPTIONS');
    return enabled ? move(next) : false;
  }
  /** The share of the content that shows, on the track; a content that fits fills it. */
  function thumbLength(): number {
    return Math.min(trackLength, Math.max(minimumLength, (trackLength * viewportLength) / contentLength));
  }
  function setDragging(next: typeof drag): void {
    const was = drag !== undefined;
    drag = next;
    if (was !== (next !== undefined)) onDragChange?.(next !== undefined);
  }
  function setPanning(next: typeof panned): void {
    const was = panned !== undefined;
    panned = next;
    if (was !== (next !== undefined)) onPanChange?.(next !== undefined);
  }
  const along = (contact: PointerContact): number => (axis === 'y' ? contact.globalY : contact.globalX);
  const subscriptions: (() => void)[] = [];
  if (wheel !== undefined) {
    subscriptions.push(
      wheel.target.on(wheel.hover.events.wheel, event => {
        // A viewport inside this one that could still move has already taken the wheel.
        if (closed || !enabled || event.defaultPrevented) return;
        const point: WheelPoint = event.payload;
        // The zoom gesture of the platform is not a scroll.
        if (point.zoom === true) return;
        const own = axis === 'y' ? point.deltaY : point.deltaX,
          other = axis === 'y' ? point.deltaX : point.deltaY;
        const delta = own === 0 && wheel.crossAxis === true ? other : own;
        const step =
          point.unit === 'pixel' ? delta : point.unit === 'line' ? delta * lineLength : delta * viewportLength;
        // At its end the viewport leaves the wheel to whatever is outside it.
        if (move(offset + step)) event.preventDefault();
      })
    );
  }
  if (thumb !== undefined) {
    const { input, target } = thumb;
    const owns = (contact: PointerContact): boolean => drag !== undefined && contact.session === drag.session;
    subscriptions.push(
      target.on(input.events.begin, event => {
        // One contact drags the thumb. A second is refused rather than taking over, as is one while the content pans.
        if (closed || !enabled || drag !== undefined || panned !== undefined) return;
        setDragging({ session: event.payload.session, origin: along(event.payload), from: offset });
      }),
      target.on(input.events.move, event => {
        if (closed || !owns(event.payload)) return;
        const travel = trackLength - thumbLength();
        // A thumb that fills its track has nowhere to go.
        if (travel > 0) move(drag!.from + ((along(event.payload) - drag!.origin) * range()) / travel);
      }),
      target.on(input.events.end, event => {
        if (!closed && owns(event.payload)) setDragging(undefined);
      }),
      target.on(input.events.cancel, event => {
        if (!closed && owns(event.payload)) setDragging(undefined);
      }),
      // A thumb that has left the stage receives no event; the stream of the input still ends the drag.
      input.observe(notification => {
        if (closed || !owns(notification.contact)) return;
        if (notification.kind === 'end' || notification.kind === 'cancel') setDragging(undefined);
      })
    );
  }

  if (pan !== undefined) {
    const { input, target } = pan;
    /** Where a contact is in the viewport, along and across its axis; undefined where the viewport cannot say. */
    const local = (contact: PointerContact): { along: number; cross: number } | undefined => {
      try {
        const point = target.globalToLocal(contact.globalX, contact.globalY);
        if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return undefined;
        return axis === 'y' ? { along: point.y, cross: point.x } : { along: point.x, cross: point.y };
      } catch {
        // A viewport that was disposed or cannot be inverted pans nothing.
        return undefined;
      }
    };
    /** Whether the contact began on another control that drags, such as a slider or a scrollbar inside the viewport. */
    const onDraggedControl = (from: unknown): boolean => {
      let node = from as DisplayObject | undefined;
      for (let steps = 0; node !== undefined && node !== target && steps < 4096; steps++, node = node.parent) {
        const control = screenControlFor(input, node);
        if (control?.enabled === true && DRAGGED.has(control.kind)) return true;
      }
      return false;
    };
    subscriptions.push(
      target.on(input.events.begin, event => {
        const contact = event.payload;
        // One contact pans at a time; content that fits its viewport has nothing to pan.
        if (
          closed ||
          !enabled ||
          drag !== undefined ||
          panned !== undefined ||
          range() <= 0 ||
          !panTypes.has(contact.session.pointerType) ||
          onDraggedControl(event.target)
        )
          return;
        const origin = local(contact);
        if (origin === undefined) return;
        let gesture = gestures.get(contact.session);
        if (gesture === undefined) {
          gesture = { input, candidates: [], winner: undefined, sequence: contact.sequence };
          gestures.set(contact.session, gesture);
        }
        // A viewport inside this one heard the begin first and stands before it.
        gesture.candidates.push({
          slop,
          abandoned: false,
          live: () => !closed && enabled && drag === undefined,
          measure: moved => {
            const now = local(moved);
            if (now === undefined) return undefined;
            return {
              distance: Math.hypot(moved.globalX - contact.globalX, moved.globalY - contact.globalY),
              along: now.along - origin.along,
              cross: now.cross - origin.cross
            };
          },
          // A finger that goes toward the end of the axis carries the content back toward its start.
          canMove: along => (along > 0 ? offset > 0 : offset < range()),
          win: moved => {
            // The content follows from where the contact is now: it does not jump by the slop.
            setPanning({ session: moved.session, last: local(moved)!.along });
          },
          follow: moved => {
            if (closed || !enabled || panned === undefined || panned.session !== moved.session) return;
            const now = local(moved);
            if (now === undefined) return;
            const delta = now.along - panned.last;
            panned.last = now.along;
            // At either end the content stays, and moves again at once when the finger turns back.
            move(offset - delta);
          },
          end: () => {
            if (panned?.session === contact.session) setPanning(undefined);
          }
        });
      }),
      // Moves and ends are followed wherever they are delivered: a pan keeps the contact on the target it began on.
      input.observe(notification => {
        const { session } = notification.contact;
        if (notification.kind === 'move') {
          const gesture = gestures.get(session);
          if (gesture !== undefined) advancePan(gesture, notification.contact);
        } else if (notification.kind === 'end' || notification.kind === 'cancel') endPan(session);
      })
    );
  }

  const untrack =
    thumb === undefined ? undefined : trackScreenControl(thumb.input, thumb.target, 'scroll', () => enabled && !closed);
  return Object.freeze({
    axis,
    get offset() {
      return offset;
    },
    get maximum() {
      return range();
    },
    get viewportLength() {
      return viewportLength;
    },
    get contentLength() {
      return contentLength;
    },
    get thumb() {
      if (thumb === undefined) return undefined;
      const size = thumbLength(),
        most = range();
      return Object.freeze({ start: most === 0 ? 0 : ((trackLength - size) * offset) / most, length: size });
    },
    get dragging() {
      return drag !== undefined;
    },
    get panning() {
      return panned !== undefined;
    },
    get enabled() {
      return enabled;
    },
    scrollTo(next: number) {
      return request(next);
    },
    scrollBy(delta: number) {
      return request(offset + delta);
    },
    line(direction: 1 | -1) {
      return request(offset + direction * lineLength);
    },
    page(direction: 1 | -1) {
      return request(offset + direction * Math.max(lineLength, viewportLength - lineLength));
    },
    toStart() {
      return request(0);
    },
    toEnd() {
      return request(range());
    },
    setLengths(nextViewport: number, nextContent: number) {
      open();
      if (!length(nextViewport) || nextViewport <= 0 || !length(nextContent))
        throw new EgretError('UI_CONTROL_OPTIONS');
      viewportLength = nextViewport;
      contentLength = nextContent;
      move(offset);
    },
    setEnabled(next: boolean) {
      open();
      if (typeof next !== 'boolean') throw new EgretError('UI_CONTROL_OPTIONS');
      if (enabled === next) return;
      enabled = next;
      // A disabled scrollbar does not keep a drag or a pan. The contact of a pan stays taken: it presses nothing.
      if (!enabled) {
        try {
          setDragging(undefined);
        } finally {
          setPanning(undefined);
        }
      }
    },
    dispose() {
      if (closed) return;
      closed = true;
      untrack?.();
      let failure: unknown;
      try {
        setDragging(undefined);
      } catch (cause) {
        failure = cause;
      }
      try {
        setPanning(undefined);
      } catch (cause) {
        failure ??= cause;
      }
      for (const unsubscribe of subscriptions)
        try {
          unsubscribe();
        } catch (cause) {
          failure ??= cause;
        }
      if (failure !== undefined) throw failure;
    }
  });
}
