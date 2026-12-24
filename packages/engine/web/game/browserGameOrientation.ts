// SPDX-License-Identifier: Apache-2.0
// How a browser game made for one orientation is shown in an element of the other. A device that is held in the hand
// shows it a quarter turned, and the player turns the device; beside a mouse, whose screen stays as it is, it is shown
// upright in the largest box of its own shape. A page that turns no element, as a mini-game's stand-in for a page, is
// left alone: its host turns the screen itself.
import { isTurnTransform, turnTransform } from '../shared/canvasTurn.js';
import type { CanvasTurn } from '../shared/canvasTurn.js';
import type { ScreenSize } from '../screen.js';

/** How the canvas is shown in an element of the other orientation. */
export interface GameStand {
  readonly turn: CanvasTurn;
  /** The space the stage is planned for: the element's, turned with the canvas, or a box in the element's middle. */
  readonly room: ScreenSize;
  /** How far that box is in from the element's sides, and from its top and bottom. */
  readonly inX: number;
  readonly inY: number;
}
/** The orientation of a game, asked at each placing of its canvas. */
export interface GameOrientation {
  /** How the game is shown in an element of this size; undefined when it is as always, upright in all of it. */
  stand(box: ScreenSize): GameStand | undefined;
  /** Calls `again` when the element may be another, or be answered otherwise, than before. Returns the removal. */
  watch(again: () => void): () => void;
}

/** The kinds of `<input>` that are pressed or picked from: one that has the focus opens no keyboard. */
const PRESSED: readonly unknown[] = [
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit'
];
/** Whether an element of the page, or nothing, is one that text is typed in. */
function takesText(element: unknown): boolean {
  if (element === null || typeof element !== 'object') return false;
  const { tagName, type, isContentEditable } = element as Partial<HTMLInputElement>,
    tag = String(tagName).toLowerCase();
  return isContentEditable === true || tag === 'textarea' || (tag === 'input' && !PRESSED.includes(type));
}

/** Follows the orientation a game is made for, whose design has `shape` in it; none for `'any'`. */
export function createGameOrientation(
  canvas: HTMLCanvasElement,
  orientation: 'any' | 'portrait' | 'landscape',
  shape: ScreenSize
): GameOrientation | undefined {
  if (orientation === 'any') return undefined;
  const page = canvas.ownerDocument as Document | null | undefined,
    // The canvas's own window: the page's, or a frame's when the canvas is in one.
    view = (page?.defaultView ?? globalThis) as Partial<Window & typeof globalThis>;
  const typed = (): boolean => {
    let focused = page?.activeElement;
    while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
    return takesText(focused);
  };
  /** Whether the device is held in the hand: its main pointer is a finger. */
  const inHand = (): boolean => {
    const pointer = view.matchMedia?.('(pointer: coarse)');
    return pointer ? pointer.matches === true : Number(view.navigator?.maxTouchPoints) > 0;
  };
  let turns: boolean | undefined;
  /** Whether the page turns an element that asks for it, tried once on an element that shows nothing. */
  const pageTurns = (): boolean => {
    if (turns !== undefined) return turns;
    turns = false;
    try {
      const trial = page!.createElement('div');
      trial.style.cssText =
        'position:fixed;left:0;top:0;width:1px;height:1px;visibility:hidden;pointer-events:none;transform:' +
        turnTransform(90);
      page!.body.appendChild(trial);
      turns = isTurnTransform(view.getComputedStyle!(trial).transform, 90);
      trial.remove();
    } catch {
      /* A stand-in for a page without these has one screen, which is not the game's to turn. */
    }
    return turns;
  };
  // What was decided last, and for which size, while nothing was typed.
  let decided: { readonly turned: boolean; readonly width: number; readonly height: number } | undefined,
    covered = false;
  let decideAgain = (): void => {},
    waiting: number | undefined;
  /**
   * Decides again once nothing is typed. A field that is taken out of the page while it has the focus sends no event
   * that the page would hear, so this looks a few times a second.
   */
  const onceTyped = (): void => {
    waiting ??= view.setTimeout!(() => {
      waiting = undefined;
      if (typed()) onceTyped();
      else decideAgain();
    }, 250);
  };
  return {
    stand(box) {
      const wrong = orientation === 'portrait' ? box.width > box.height : box.height > box.width,
        turned = wrong && pageTurns() && inHand(),
        typing = typed();
      // The keyboard of some phones takes half the window's height, which leaves an upright phone a wide window. While
      // text is typed, and then until the window has its height again, the game stays turned, or not turned, as it was.
      covered =
        typing || (covered && decided !== undefined && box.width === decided.width && box.height < decided.height);
      if (!covered || decided === undefined) decided = { turned, width: box.width, height: box.height };
      if (typing && turned !== decided.turned) onceTyped();
      if (decided.turned)
        return {
          turn: orientation === 'landscape' ? 90 : -90,
          room: { width: box.height, height: box.width },
          inX: 0,
          inY: 0
        };
      if (!wrong || !pageTurns() || inHand()) return undefined;
      const room =
        orientation === 'portrait'
          ? { width: Math.min(box.width, (box.height * shape.width) / shape.height), height: box.height }
          : { width: box.width, height: Math.min(box.height, (box.width * shape.height) / shape.width) };
      return { turn: 0, room, inX: (box.width - room.width) / 2, inY: (box.height - room.height) / 2 };
    },
    watch(again) {
      // The main pointer is another when a tablet gets a mouse, or a developer's tools begin to stand in for a phone.
      const pointer = view.matchMedia?.('(pointer: coarse)');
      decideAgain = () => again();
      pointer?.addEventListener?.('change', decideAgain);
      // Of a window of another size no observer tells while the canvas holds its element open, as in a flex container.
      // What lies over the canvas is placed again on this event too, and is to find it in its new place.
      view.addEventListener?.('resize', decideAgain);
      return () => {
        pointer?.removeEventListener?.('change', decideAgain);
        view.removeEventListener?.('resize', decideAgain);
        if (waiting !== undefined) view.clearTimeout!(waiting);
      };
    }
  };
}
