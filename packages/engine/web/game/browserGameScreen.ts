// SPDX-License-Identifier: Apache-2.0
// How a browser game's canvas fills the element it is in: sized now and whenever the element changes size, centred,
// and, with the fits that follow the plan of the screen, given that plan with the page's safe-area insets. With those
// whose stage fills the element the canvas is as large as the element is, to the part of a pixel, so that no line of
// the page is seen beside it: what whole stage units leave of it, less than one, makes each that little larger. A game with
// an orientation may stand a quarter turned in it: the stage is then planned for the element turned, and the canvas is
// laid out upright and turned on the page.
import type { ScreenFit, ScreenInsets, ScreenPlan, ScreenSize } from '../screen.js';
import { canvasTurn, setCanvasTurn, tellCanvasTurn, turnEdges, turnTransform } from '../shared/canvasTurn.js';
import type { CanvasTurn } from '../shared/canvasTurn.js';
import { createGameOrientation } from './browserGameOrientation.js';
import type { GameStand } from './browserGameOrientation.js';

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
/**
 * The styles that only the canvas of a game out of its orientation is given, besides the size and margins that every fit
 * writes: those of its size, then those of a turned one, and those of one in a box beside a mouse that margins do not
 * bring to the middle.
 */
const STANDING = [
  'transition',
  'minWidth',
  'minHeight',
  'maxWidth',
  'maxHeight',
  'transform',
  'transformOrigin',
  'marginRight',
  'marginBottom',
  'position',
  'left',
  'top',
  'right',
  'bottom'
] as const;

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

/**
 * The size of an element inside its borders, or with them, in its own pixels and parts of one. `clientWidth` and its like
 * are whole numbers: in a phone's window that is 411.43 pixels wide they say 411, and a canvas of that size would leave a
 * line of the page beside it. The computed size has the part, and not the scale of a transform around the element,
 * which its rectangle on the page has.
 */
function sizeOf(element: HTMLElement, withBorders: boolean): ScreenSize {
  const view = (element.ownerDocument as Document | null | undefined)?.defaultView,
    style = typeof view?.getComputedStyle === 'function' ? view.getComputedStyle(element) : undefined,
    ratio = Number(view?.devicePixelRatio),
    read = (value: string | undefined): number => Number.parseFloat(value ?? '');
  const along = (whole: number, side: 'width' | 'height', from: 'Left' | 'Top', to: 'Right' | 'Bottom'): number => {
    const borders = (): number => read(style?.[`border${from}Width`]) + read(style?.[`border${to}Width`]),
      padding = (): number => read(style?.[`padding${from}`]) + read(style?.[`padding${to}`]),
      told = read(style?.[side]),
      exact =
        style?.boxSizing === 'border-box'
          ? told - (withBorders ? 0 : borders())
          : told + padding() + (withBorders ? borders() : 0);
    // One with a scroll bar, or whose size is not computed, as that of an inline element, is as large as it says.
    if (!(whole > 0) || !finite(exact) || exact === whole || Math.abs(exact - whole) >= 1) return whole;
    const pixels = exact * ratio;
    if (!(ratio > 0) || !finite(pixels)) return exact;
    // It is told to a few digits. An element that takes whole pixels of the screen, as a window does, takes just those.
    if (Math.abs(pixels - Math.round(pixels)) < 0.01) return Math.round(pixels) / ratio;
    // Any other is laid out in steps of a 64th of a pixel, and a size is taken down to one. By the digits alone a canvas
    // can be a step smaller than its element, and a line of what is behind it is seen where a pixel of the screen ends
    // between the two. Half a step more is the element's own size again.
    return exact + 1 / (128 * Math.max(1, ratio));
  };
  return {
    width: along(withBorders ? element.offsetWidth : element.clientWidth, 'width', 'Left', 'Right'),
    height: along(withBorders ? element.offsetHeight : element.clientHeight, 'height', 'Top', 'Bottom')
  };
}

/** The room that an element has for a canvas: its size inside its borders. */
export const sizeInside = (element: HTMLElement): ScreenSize => sizeOf(element, false);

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

/**
 * The plan of a stage that is shown over all of its room. Whole units leave less than one of it, and each is drawn that
 * little larger, as Egret 5 does: the stage begins in the corner, and what the insets cover of it is measured so.
 */
function shownOverAll(plan: ScreenPlan, room: ScreenSize, insets: ScreenInsets | undefined): ScreenPlan {
  const { width, height } = plan,
    across = width / room.width,
    down = height / room.height,
    x = (insets?.left ?? 0) * across,
    y = (insets?.top ?? 0) * down;
  return Object.freeze({
    ...plan,
    left: 0,
    top: 0,
    safe: Object.freeze({
      x,
      y,
      width: Math.max(0, width - (insets?.right ?? 0) * across - x),
      height: Math.max(0, height - (insets?.bottom ?? 0) * down - y)
    })
  });
}

/**
 * A side of a room that a stage of so many units is to take, or, where it is a hair short of one unit more, what that
 * takes. A size is laid out in parts of a pixel and told to a few digits: a stage of the room's own shape would miss a
 * unit by them.
 */
function sideFor(side: number, units: number, scale: number): number {
  const rest = side - units * scale;
  return rest > scale / 2 && scale - rest < 1 / 32 ? (units + 1) * scale : side;
}

/** Fits the canvas now and on every change of its element's size; the result ends the watching, and any turn. */
export function fitGameCanvas(input: GameCanvasFit): () => void {
  const { canvas, holder, fit, width, height, wholeScale, plan, current, follow, movedTo } = input,
    // Whether the stage fills the element, but for the bars that whole steps of its scale leave.
    fills = fit !== 'contain' && !wholeScale;
  let watcher: ResizeObserver | undefined, probe: HTMLElement | undefined;
  let unwatch = (): void => {};
  // What the page itself gave the canvas of those styles, while they are the engine's, to give it back.
  let given: { readonly [style in (typeof STANDING)[number]]?: string } | undefined;
  /** Shows the canvas upright, with the page's own styles, but for its transition. */
  const upright = (): void => {
    if (given === undefined) return;
    Object.assign(canvas.style, given, { transition: 'none' });
    if (canvasTurn(canvas) !== 0) canvas.style.marginLeft = '0px';
    setCanvasTurn(canvas, 0);
  };
  /** Gives that back too. Laid out before, the canvas is in its place now, and not once the transition has ended. */
  const settle = (): void => {
    if (given === undefined) return;
    canvas.getBoundingClientRect();
    canvas.style.transition = given.transition ?? '';
    given = undefined;
  };
  /** Lays the canvas out at this size, at once, whatever the page's rules for its canvases say of theirs. */
  const layOut = (wide: number, tall: number): void => {
    const style = canvas.style;
    given ??= Object.fromEntries(STANDING.map(name => [name, style[name]]));
    style.transition = 'none';
    style.minWidth = style.maxWidth = wide + 'px';
    style.minHeight = style.maxHeight = tall + 'px';
  };
  const setMargins = (left: number, top: number, right: number, bottom: number): void => {
    const style = canvas.style;
    style.marginLeft = left + 'px';
    style.marginTop = top + 'px';
    style.marginRight = right + 'px';
    style.marginBottom = bottom + 'px';
  };
  /** The middle of an element of `box` on the page, whose pixels there are `across` and `down` of its own. */
  const middleOf = (box: ScreenSize) => {
    const around = holder!.getBoundingClientRect(),
      own = sizeOf(holder!, true),
      across = around.width / (own.width || around.width),
      down = around.height / (own.height || around.height);
    return {
      x: around.left + ((holder!.clientLeft || 0) + box.width / 2) * across,
      y: around.top + ((holder!.clientTop || 0) + box.height / 2) * down,
      across,
      down
    };
  };
  /** Puts an upright canvas in the middle of its element, in a box of its own shape. */
  const placeInBox = (box: ScreenSize, left: number, top: number, wide: number, tall: number): void => {
    const { style } = canvas;
    layOut(wide, tall);
    /** How far the canvas is right of the middle, and below it, in the element's own pixels. */
    const off = (): readonly [number, number] => {
      const middle = middleOf(box),
        at = canvas.getBoundingClientRect();
      return [(at.left + at.width / 2 - middle.x) / middle.across, (at.top + at.height / 2 - middle.y) / middle.down];
    };
    const away = (): boolean => off().some(distance => Math.abs(distance) > 1);
    style.marginLeft = left + 'px';
    style.marginTop = top + 'px';
    if (!away()) return;
    // An element that centres what it holds has it in the middle without margins.
    style.marginLeft = style.marginTop = '0px';
    if (!away()) return;
    // The margin above it can move the element instead, which is then partly out of the window; and on a page that is
    // written from the right the one at its left moves nothing. The canvas is moved from its place in the page there.
    const { position = 'static' } = (canvas.ownerDocument as Document).defaultView?.getComputedStyle(canvas) ?? {};
    if (position === 'static') style.position = 'relative';
    style.left = style.top = '0px';
    style.right = style.bottom = 'auto';
    const [x, y] = off();
    style.left = -x + 'px';
    style.top = -y + 'px';
  };
  /**
   * Turns the canvas, laid out `wide` by `tall`, with its middle in the middle of an element of `box`. It is moved by
   * the transform and not by margins, which could move the element with it.
   */
  const turnOver = (box: ScreenSize, turn: Exclude<CanvasTurn, 0>, wide: number, tall: number): void => {
    const style = canvas.style,
      ratio = Number((canvas.ownerDocument as Document | null | undefined)?.defaultView?.devicePixelRatio),
      // A browser puts a box that it lays out on a pixel of the screen, and does not with one that is transformed: half
      // a pixel off, the squares of enlarged pixel art are not all of one size.
      onPixel = (value: number): number => (ratio > 0 && finite(ratio) ? Math.round(value * ratio) / ratio : value),
      // And it paints a transformed one as if it were laid out on a whole pixel: one of the screen or, where it stands in
      // for a phone, one of the page. Laid out between two, the canvas would be seen beside its own rectangle, and a
      // line of the page at the edge that it leaves.
      whole = (value: number): number => (Number.isInteger(ratio) ? Math.round(value) : onPixel(value));
    layOut(wide, tall);
    style.transformOrigin = '50% 50%';
    // Upright it is wider than its element, or higher, and an item of a flex container or a cell of a grid grows with
    // what it holds. With a margin of less than nothing it takes no more room than there is: at the left and below, as
    // the element is moved by one on the side where a page begins, which may be the right one.
    let across = Math.min(0, box.width - wide),
      below = Math.min(0, box.height - tall);
    const from = (left: number, top: number): void => setMargins(across + left, top, -left, below - top);
    from(0, 0);
    // Where the page itself puts the canvas is measured while it is shown as a point, its middle. Turned in another
    // place it could reach out of the window, and a phone's browser would show the whole page smaller for it.
    style.transform = 'scale(0, 0)';
    setCanvasTurn(canvas, turn);
    let middle = middleOf(box),
      point = canvas.getBoundingClientRect();
    const left = point.left / middle.across - wide / 2,
      top = point.top / middle.down - tall / 2,
      offX = whole(left) - left,
      offY = whole(top) - top;
    if (Math.abs(offX) >= 0.01 || Math.abs(offY) >= 0.01) {
      from(offX, offY);
      middle = middleOf(box);
      point = canvas.getBoundingClientRect();
    }
    /** How far a canvas whose middle is at `at`, `half` as long to each side, is to be moved to have it at `to`. */
    const by = (to: number, half: number, at: number): number => onPixel(to - half) + half - at;
    let x = by(middle.x, (tall / 2) * middle.across, point.left) / middle.across,
      y = by(middle.y, (wide / 2) * middle.down, point.top) / middle.down;
    if (!(finite(x) && finite(y))) {
      // An element that is shown as nothing now, as one that is about to grow into view, says nothing of its places.
      // The canvas is known to end at its right edge, and to begin at its top, with margins that fill it.
      across = box.width - wide;
      below = box.height - tall;
      const more = whole(across) - across;
      from(more, 0);
      x = by(box.width / 2, tall / 2, across + more + wide / 2);
      y = by(box.height / 2, wide / 2, tall / 2);
    }
    const fine = (value: number): number => Math.round(value * 1e6) / 1e6;
    style.transform = turnTransform(turn, fine(x), fine(y));
  };
  // The page's safe-area insets, read from an element that is padded by them and shows nothing, for an element at `box`.
  const pageInsets = (box: DOMRect): ScreenInsets | undefined => {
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
    const across = view.innerWidth,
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
    /**
     * The element's own place and size where it reaches out of the window: the canvas in it, as the page gave it or as
     * it was placed last, may hold it open. An item of a flex container and a cell of a grid are no smaller than what
     * they hold, and would stay as wide as the phone was before it was turned. An element that is only as high as what
     * it holds, with a line of text beside the canvas or without, has no such size and keeps the one its canvas gives it.
     */
    const freed = (at: DOMRect): { readonly box: ScreenSize; readonly at: DOMRect } | undefined => {
      const page = canvas.ownerDocument as Document | null | undefined,
        { clientWidth, clientHeight } = page?.documentElement ?? {};
      // Held open, it reaches out at the left on a page that is written from the right.
      if (!(at.left < -1 || at.right > Number(clientWidth) + 1 || at.bottom > Number(clientHeight) + 1))
        return undefined;
      // A page that is scrolled down, as one with a game in a long text, would lose its place while its canvas is away.
      if (page?.defaultView?.scrollY) return undefined;
      const { style } = canvas,
        { position, display } = style;
      style.position = 'absolute';
      const box = sizeInside(holder);
      style.position = position;
      if (!(box.width > 0 && box.height > 0)) return undefined;
      // It is the element's own if a canvas that fills it leaves the element so: one without the gap that a line of
      // text has below it, and shown as a point, as it may be turned still and reach out of the window.
      layOut(box.width, box.height);
      setMargins(0, 0, 0, 0);
      style.transform = 'scale(0, 0)';
      style.display = 'block';
      const own = holder.clientWidth <= box.width + 1 && holder.clientHeight <= box.height + 1,
        there = holder.getBoundingClientRect();
      style.display = display;
      return own ? { box, at: there } : undefined;
    };
    const place = (): void => {
      const projected = holder.getBoundingClientRect(),
        // CSS dimensions are set in the holder's layout space. A transformed bounding box is
        // measured in page space and would multiply the ancestor scale a second time.
        inside = sizeInside(holder),
        held = orientation === undefined ? undefined : freed(projected),
        box = held?.box ?? {
          width: inside.width || projected.width,
          height: inside.height || projected.height
        };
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
      // Where the page puts the canvas is measured below. One that the page hides now, as behind a menu of its own, or
      // has taken out, has no place there, and is placed again once it has.
      if (stand !== undefined && canvas.offsetWidth === 0) watcher?.observe(canvas);
      /** Puts the canvas in its place: turned, in its box beside a mouse, or as always. */
      const lay = (left: number, top: number, wide: number, tall: number): void => {
        if (turn !== 0) turnOver(box, turn, wide, tall);
        else if (stand !== undefined) placeInBox(box, left, top, wide, tall);
        else {
          style.marginLeft = left + 'px';
          style.marginTop = top + 'px';
          settle();
        }
      };
      if (fit === 'cover' || fit === 'stretch') {
        const wide = room.width / width,
          tall = room.height / height;
        const scaleX = fit === 'stretch' ? wide : Math.max(wide, tall),
          scaleY = fit === 'stretch' ? tall : scaleX;
        style.width = width * scaleX + 'px';
        style.height = height * scaleY + 'px';
        // Centred in its element; with "cover" what does not fit is outside it, for the element to cut off.
        lay((box.width - width * scaleX) / 2, (box.height - height * scaleY) / 2, width * scaleX, height * scaleY);
        // The stage is the design as before; what it is shown as is not.
        if (turned) movedTo(current());
        if (turned) tellCanvasTurn(canvas);
        return;
      }
      // The element is where it was measured: a canvas that was turned, and is not now, may hold it open for a moment.
      const insets = standInsets(pageInsets(held?.at ?? projected), stand);
      let next = plan({ width: room.width, height: room.height }, insets);
      if (fills) {
        const { width: across, height: down, scale } = next;
        next = plan({ width: sideFor(room.width, across, scale), height: sideFor(room.height, down, scale) }, insets);
        next = shownOverAll(next, room, insets);
      }
      const wide = fills ? room.width : next.width * next.scale,
        tall = fills ? room.height : next.height * next.scale;
      // Beside a mouse, the place of the stage is that of its box in the element, and its own in the box.
      if (stand !== undefined && turn === 0)
        next = Object.freeze({ ...next, left: stand.inX + next.left, top: stand.inY + next.top });
      const before = current();
      follow(next);
      style.width = wide + 'px';
      style.height = tall + 'px';
      // Whole steps are enlarged as they are, a canvas pixel to a square of the device's.
      if (wholeScale) style.imageRendering = 'pixelated';
      lay(next.left, next.top, wide, tall);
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
    const turned = canvasTurn(canvas) !== 0;
    upright();
    settle();
    if (turned) tellCanvasTurn(canvas);
  };
}
