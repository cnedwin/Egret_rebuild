// SPDX-License-Identifier: Apache-2.0
// How a browser game's canvas fills the element it is in: sized now and whenever the element changes size, centred,
// and, with the fits that follow the plan of the screen, given that plan with the page's safe-area insets. A game with
// an orientation may stand a quarter turned in it: the stage is then planned for the element turned, and the canvas is
// laid out upright and turned on the page.
import type { ScreenFit, ScreenInsets, ScreenPlan, ScreenSize } from '../screen.js';
import { canvasTurn, setCanvasTurn, tellCanvasTurn, turnEdges, turnTransform } from '../shared/canvasTurn.js';
import type { CanvasTurn } from '../shared/canvasTurn.js';
import { createGameOrientation } from './browserGameOrientation.js';
import type { GameStand } from './browserGameOrientation.js';

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * The safe-area insets a tool's `globalThis.__egretAgent.insets` gives, in the window's CSS pixels, to fit the game as
 * a phone with a notch would; undefined where a page has none, or none of 0 or more on each side.
 */
function agentInsets(): ScreenInsets | undefined {
  const agent = (globalThis as { readonly __egretAgent?: { readonly insets?: unknown } }).__egretAgent;
  const insets = agent?.insets as Partial<ScreenInsets> | undefined;
  if (insets === null || typeof insets !== 'object') return undefined;
  const sides = [insets.top, insets.right, insets.bottom, insets.left];
  if (!sides.every(side => typeof side === 'number' && Number.isFinite(side) && side >= 0)) return undefined;
  return { top: insets.top!, right: insets.right!, bottom: insets.bottom!, left: insets.left! };
}

/** What a game's canvas is fitted by. */
export interface GameCanvasFit {
  readonly canvas: HTMLCanvasElement;
  /** The element the canvas fills: the game's `fitTo`, or the canvas's parent. */
  readonly holder: HTMLElement | null;
  readonly fit: 'none' | 'cover' | 'stretch' | ScreenFit;
  /** The design size of the stage. */
  readonly width: number;
  readonly height: number;
  readonly wholeScale: boolean;
  /** The orientation the game is made for, `'any'` for the element's own, and the size of its design in it. */
  readonly orientation: 'any' | 'portrait' | 'landscape';
  readonly shape: ScreenSize;
  /** The insets the game was given; without them the page's own are read. */
  readonly insets: ScreenInsets | undefined;
  /** The plan of the screen for a box and insets. */
  readonly plan: (box: ScreenSize, insets?: ScreenInsets) => ScreenPlan;
  /** The plan the stage follows now. */
  readonly current: () => ScreenPlan;
  /** Makes the stage follow a new plan, before the canvas is placed by it. */
  readonly follow: (next: ScreenPlan) => void;
  /** Tells of a plan that moved the stage, after the canvas is placed by it. */
  readonly movedTo: (next: ScreenPlan) => void;
}

/** The insets of an element as those of the space the stage is planned for: turned with it, less what is beside it. */
function standInsets(insets: ScreenInsets | undefined, stand: GameStand | undefined): ScreenInsets | undefined {
  if (insets === undefined || stand === undefined) return insets;
  if (stand.turn !== 0) return turnEdges(insets, stand.turn);
  return {
    top: Math.max(0, insets.top - stand.inY),
    right: Math.max(0, insets.right - stand.inX),
    bottom: Math.max(0, insets.bottom - stand.inY),
    left: Math.max(0, insets.left - stand.inX)
  };
}

/** Fits the canvas now and on every change of its element's size; the result ends the watching, and any turn. */
export function fitGameCanvas(input: GameCanvasFit): () => void {
  const { canvas, holder, fit, width, height, wholeScale, plan, current, follow, movedTo } = input;
  let watcher: ResizeObserver | undefined, probe: HTMLElement | undefined;
  let unwatch = (): void => {};
  // What the page gave the canvas of the styles that only a turned one is given, to give them back.
  let given: { readonly transform: string; readonly minWidth: string; readonly minHeight: string } | undefined;
  const upright = (): void => {
    if (given === undefined) return;
    Object.assign(canvas.style, given);
    given = undefined;
    setCanvasTurn(canvas, 0);
  };
  /**
   * Turns the canvas, laid out `wide` by `tall`, with its middle in the middle of an element of `box`. It is moved by
   * the transform and not by margins, which could move the element with it. Where the page itself puts the canvas, as in
   * an element that centres what it holds, is measured, and the move made good.
   */
  const turnOver = (box: ScreenSize, turn: Exclude<CanvasTurn, 0>, wide: number, tall: number): void => {
    const style = canvas.style;
    given ??= { transform: style.transform, minWidth: style.minWidth, minHeight: style.minHeight };
    style.marginLeft = style.marginTop = '0px';
    // Laid out larger than its element on one side, the canvas is not to be shrunk to it by a page's `max-width`.
    style.minWidth = wide + 'px';
    style.minHeight = tall + 'px';
    const x = (box.width - wide) / 2,
      y = (box.height - tall) / 2;
    style.transform = turnTransform(turn, x, y);
    setCanvasTurn(canvas, turn);
    const shown = canvas.getBoundingClientRect(),
      around = holder!.getBoundingClientRect(),
      // The page's pixels in one of the element's own, where the page shows the element scaled.
      across = shown.width / tall,
      down = shown.height / wide;
    if (!(across > 0 && down > 0 && finite(across) && finite(down))) return;
    const offX = around.left + ((holder!.clientLeft || 0) + box.width / 2) * across - (shown.left + shown.width / 2),
      offY = around.top + ((holder!.clientTop || 0) + box.height / 2) * down - (shown.top + shown.height / 2);
    if (Math.abs(offX) < 0.01 && Math.abs(offY) < 0.01) return;
    const fine = (value: number): number => Math.round(value * 1000) / 1000;
    style.transform = turnTransform(turn, fine(x + offX / across), fine(y + offY / down));
  };
  // The page's safe-area insets, read from an element that is padded by them and shows nothing.
  const pageInsets = (): ScreenInsets | undefined => {
    if (input.insets !== undefined) return input.insets;
    const page = canvas.ownerDocument as Document | undefined,
      view = page?.defaultView;
    if (
      page === undefined ||
      page === null ||
      view === null ||
      view === undefined ||
      typeof view.getComputedStyle !== 'function' ||
      typeof page.createElement !== 'function' ||
      page.body === null ||
      page.body === undefined
    )
      return undefined;
    if (probe === undefined) {
      probe = page.createElement('div');
      probe.setAttribute('aria-hidden', 'true');
      probe.style.cssText =
        'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
        'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
      page.body.appendChild(probe);
    }
    const style = view.getComputedStyle(probe),
      read = (value: string): number => (Number.isFinite(parseFloat(value)) ? Math.max(0, parseFloat(value)) : 0);
    // A tool may stand in for a phone's notch and home bar, which a headless browser does not have.
    const standIn = agentInsets(),
      edges = standIn ?? {
        top: read(style.paddingTop),
        right: read(style.paddingRight),
        bottom: read(style.paddingBottom),
        left: read(style.paddingLeft)
      };
    // Insets are of the window; the element may be anywhere in it.
    const box = (holder ?? canvas).getBoundingClientRect(),
      across = view.innerWidth,
      down = view.innerHeight;
    return {
      top: Math.max(0, edges.top - box.top),
      left: Math.max(0, edges.left - box.left),
      right: Math.max(0, edges.right - (finite(across) ? across - box.right : 0)),
      bottom: Math.max(0, edges.bottom - (finite(down) ? down - box.bottom : 0))
    };
  };
  if (fit !== 'none' && holder !== null) {
    const orientation = createGameOrientation(canvas, input.orientation, input.shape);
    const place = (): void => {
      const projected = holder.getBoundingClientRect();
      // CSS dimensions are set in the holder's layout space. A transformed bounding box is
      // measured in page space and would multiply the ancestor scale a second time.
      const box = { width: holder.clientWidth || projected.width, height: holder.clientHeight || projected.height };
      // A holder that is hidden, or not laid out yet, has no size to fit to: the canvas stays as it was, for every fit,
      // until the holder has one again.
      if (!(box.width > 0 && box.height > 0 && finite(box.width) && finite(box.height))) return;
      const style = canvas.style;
      // How a game of the other orientation stands in the element, and the space its stage is planned for.
      const stand = orientation?.stand(box),
        turn = stand?.turn ?? 0,
        turned = turn !== canvasTurn(canvas),
        room = stand?.room ?? box;
      if (turn === 0) upright();
      if (fit === 'cover' || fit === 'stretch') {
        const wide = room.width / width,
          tall = room.height / height;
        const scaleX = fit === 'stretch' ? wide : Math.max(wide, tall),
          scaleY = fit === 'stretch' ? tall : scaleX;
        style.width = width * scaleX + 'px';
        style.height = height * scaleY + 'px';
        if (turn === 0) {
          // Centred in its element; with "cover" what does not fit is outside it, for the element to cut off.
          style.marginLeft = (box.width - width * scaleX) / 2 + 'px';
          style.marginTop = (box.height - height * scaleY) / 2 + 'px';
        } else turnOver(box, turn, width * scaleX, height * scaleY);
        // The stage is the design as before; what it is shown as is not.
        if (turned) movedTo(current());
        if (turned) tellCanvasTurn(canvas);
        return;
      }
      let next = plan({ width: room.width, height: room.height }, standInsets(pageInsets(), stand));
      // Beside a mouse, the place of the stage is that of its box in the element, and its own in the box.
      if (stand !== undefined && turn === 0)
        next = Object.freeze({ ...next, left: stand.inX + next.left, top: stand.inY + next.top });
      const before = current();
      follow(next);
      style.width = next.width * next.scale + 'px';
      style.height = next.height * next.scale + 'px';
      // Whole steps are enlarged as they are, a canvas pixel to a square of the device's.
      if (wholeScale) style.imageRendering = 'pixelated';
      if (turn === 0) {
        style.marginLeft = next.left + 'px';
        style.marginTop = next.top + 'px';
      } else turnOver(box, turn, next.width * next.scale, next.height * next.scale);
      const moved =
        turned ||
        next.width !== before.width ||
        next.height !== before.height ||
        next.scale !== before.scale ||
        next.orientation !== before.orientation ||
        (['x', 'y', 'width', 'height'] as const).some(key => next.safe[key] !== before.safe[key]);
      if (moved) movedTo(next);
      if (turned) tellCanvasTurn(canvas);
    };
    place();
    if (orientation !== undefined) unwatch = orientation.watch(place);
    // The canvas's own window watches its holder: the page's, or a frame's when the canvas is in one.
    const view = (canvas.ownerDocument as Document | null | undefined)?.defaultView as
      | { readonly ResizeObserver?: typeof ResizeObserver }
      | null
      | undefined;
    watcher = new (view?.ResizeObserver ?? ResizeObserver)(() => place());
    watcher.observe(holder);
  }
  return () => {
    watcher?.disconnect();
    unwatch();
    probe?.remove();
    // The page has its canvas back as it lays it out itself, and the next game on it begins with one that is upright.
    if (canvasTurn(canvas) === 0) return;
    upright();
    tellCanvasTurn(canvas);
  };
}
