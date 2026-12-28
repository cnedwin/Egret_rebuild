// What scrolls, and pages that turn, as `ScrollView` and `PageView` of Cocos Creator 3.8 move them:
//
//   const list = scroll(ui, frame, { in: root, width: 600, height: 800, horizontal: false, brake: 0.75 });
//   for (const [i, level] of levels.entries()) row(ui, { in: list.content, y: i * 120, level });
//   scrollBar(list, handle, { vertical: true, hideSeconds: 1 });
//   list.onScroll = (_, y) => void (toTop.visible = y > 400);
//   list.scrollTo({ y: list.maxY }, 0.5);
//   const album = pages(ui, frame, { in: root, width: 600, height: 400, onTurn: page => light(dots[page]) });
//
// What a finger did is done in the next frame, and past an end by half. What is let go then goes on, slower and slower, for
// a time that its speed says, or goes back from past an end. The speed is that of the last five moves. As in the original,
// the time between those is told by the millisecond of the second, so that a throw over the turn of a second goes nowhere.
import {
  Event,
  type DisplayObject,
  type EventType,
  type PlayGame,
  type PointerContact,
  type SkinBox,
  type SkinBoxOptions,
  type SkinSlider,
  type SkinUi
} from '@egret/2d';
import { isShown, safely, type Frame } from './frame.ts';
import { Timers } from './timer.ts';
import { cover, fingerOf, partUnder, placeIn, watch, type Finger, type FingerEvent, type Spot } from './touch.ts';

/** How it scrolls. All of it can be changed later. */
export interface ScrollLook {
  /** Whether it goes to the left and right, and up and down: both unless given. */
  horizontal?: boolean;
  vertical?: boolean;
  /** Whether it goes on when it is thrown: yes unless given. */
  inertia?: boolean;
  /** How much of a throw is held back, of which 1 is all: 0.5 unless given. */
  brake?: number;
  /** Whether it goes past its ends, and back: yes unless given. */
  bounce?: boolean;
  /** How long it takes to go back: 1 unless given. */
  bounceSeconds?: number;
  /** How much of the way of a finger it goes past an end: 0.5 unless given. */
  give?: number;
  /** Whether a finger that goes further than 7 units is taken from the button that it came down on: yes unless given. */
  takes?: boolean;
}
export type Edge = 'left' | 'right' | 'top' | 'bottom';
/** What is called while it scrolls. */
export interface ScrollHears {
  /** A finger begins to move it. */
  onStart?: (() => void) | undefined;
  /** It has moved, with a finger or by itself. */
  onScroll?: ((x: number, y: number) => void) | undefined;
  /** It has come to rest, or was caught. */
  onEnd?: (() => void) | undefined;
  /** A finger has moved it to an end, or past it. */
  onEdge?: ((edge: Edge) => void) | undefined;
  /** It begins to go back from past an end. */
  onBounce?: ((edge: Edge) => void) | undefined;
  /** A finger is lifted from it. */
  onRelease?: (() => void) | undefined;
}
/** A box that shows a part of what is in its `content`. */
export interface Scroll extends SkinBox, Required<ScrollLook>, ScrollHears {
  /**
   * Holds what is scrolled, and is as large as that, in whole units unless it is given a size. Along a side that does not
   * scroll it is as large as the box.
   */
  readonly content: SkinBox;
  /** Whether fingers and the wheel move it: yes, until it is set. */
  enabled: boolean;
  /**
   * How far it is scrolled from the top left. Written, it is there at once, also past an end. While it goes by itself, what is
   * written does not last: `stop` it first.
   */
  scrollX: number;
  scrollY: number;
  /** How far it can be scrolled. Below 0, what is in it is so much smaller than the box. */
  readonly maxX: number;
  readonly maxY: number;
  /** Whether it goes on by itself. */
  readonly moving: boolean;
  /** Scrolls to a place, no further than its ends: at once, or in some seconds, slower and slower or else evenly. */
  scrollTo(place: Partial<Spot>, seconds?: number, eases?: boolean): void;
  /** Leaves it where it is, and tells nobody. */
  stop(): void;
}
export function scroll(ui: SkinUi, frame: Frame, options: ScrollLook & ScrollHears & SkinBoxOptions): Scroll {
  const area = areaOf(ui, options);
  listen(frame, area, new Roll(area));
  return area;
}

/** How pages turn. */
export interface PagesLook extends Omit<ScrollLook, 'horizontal' | 'inertia'> {
  /** Whether they lie one below the other: beside each other unless given. */
  vertical?: boolean;
  /** How long it takes to turn one: 0.3 unless given. */
  seconds?: number;
  /** How much of a page a finger has to go to turn it: 0.5 unless given. */
  threshold?: number;
  /** With what speed less is enough, in units a second and after the brake: 100 unless given. */
  flick?: number;
  /**
   * Whether each page keeps its own size, and has its middle in that of the box: each is as large as the box unless given.
   * For the first and the last to come there, there has to be room beside them.
   */
  free?: boolean;
}
export interface PagesHears extends ScrollHears {
  /** Another page is nearly there. */
  onTurn?: ((page: number) => void) | undefined;
}
/** A box that shows one page of its `content`. Everything in that is a page, or in the one box that lies there. */
export interface Pages
  extends Scroll,
    Pick<Required<PagesLook>, 'seconds' | 'threshold' | 'flick' | 'free'>,
    PagesHears {
  /** The page that is there, or that it goes to, from 0. */
  readonly page: number;
  /** Goes to a page, in 0.3 seconds unless given. */
  turnTo(page: number, seconds?: number): void;
}
export function pages(ui: SkinUi, frame: Frame, options: PagesLook & PagesHears & SkinBoxOptions): Pages {
  const { vertical = false, seconds = 0.3, threshold = 0.5, flick = 100, free = false, onTurn } = options,
    area = areaOf(ui, { ...options, horizontal: !vertical, vertical }) as Pages,
    turn = new Turn(area);
  Object.assign(area, { seconds, threshold, flick, free, onTurn });
  Object.defineProperties(area, {
    page: { get: () => turn.page },
    turnTo: { value: (page: number, seconds = 0.3) => turn.turnTo(page, seconds) }
  });
  listen(frame, area, turn);
  return area;
}
/** Makes the boxes. How it scrolls, and what is called, are properties of the outer one. */
function areaOf(ui: SkinUi, options: ScrollLook & ScrollHears & SkinBoxOptions): Scroll {
  const { horizontal = true, vertical = true, inertia = true, brake = 0.5, bounce = true, bounceSeconds = 1 } = options,
    { give = 0.5, takes = true, onStart, onScroll, onEnd, onEdge, onBounce, onRelease } = options,
    box = ui.box({ clip: true, ...options }),
    content = ui.box({ in: box, width: horizontal ? undefined : '100%', height: vertical ? undefined : '100%' });
  return Object.assign(box, {
    ...{ content, horizontal, vertical, inertia, brake, bounce, bounceSeconds, give, takes },
    ...{ onStart, onScroll, onEnd, onEdge, onBounce, onRelease }
  }) as unknown as Scroll;
}

export interface BarLook {
  /** Whether it stands beside what goes up and down. */
  readonly vertical: boolean;
  /** How long it takes to fade once nothing moves: it stays unless given. */
  readonly hideSeconds?: number;
}
/** Has the handle of a bar show where an area is scrolled to. It goes along the box that it lies in. */
export function scrollBar(area: Scroll, handle: SkinBox, { vertical, hideSeconds }: BarLook): void {
  const roll = rolls.get(area)!;
  roll.bars.push(new Bar(roll, handle, vertical ? 1 : 0, hideSeconds));
}

/** One number for the way to the right and one for the way down. What is scrolled itself goes the other way. */
type Pair = readonly [across: number, down: number];
type Side = 0 | 1;
const NONE: Pair = [0, 0],
  EDGES = [
    ['left', 'right'],
    ['top', 'bottom']
  ] as const,
  both = (of: (side: Side) => number): Pair => [of(0), of(1)],
  isNone = (pair: Pair): boolean => pair.every(one => Math.abs(one) <= 1e-4),
  /** Which millisecond of its second it is. */
  millisecond = (): number => Date.now() % 1000;

/** A way that an area goes by itself. */
interface Glide {
  readonly from: Pair;
  readonly way: Pair;
  readonly seconds: number;
  readonly eases: boolean;
  time: number;
  /** Where it went past an end. From there on it is held back. */
  heldFrom?: Pair;
}

/** What moves an area. */
class Roll<Area extends Scroll = Scroll> {
  /** Comes after the classes of a game, as in the original. */
  readonly order = 110;
  readonly bars: Bar[] = [];
  protected readonly area: Area;
  /** The ends that it came to since it began. */
  readonly #edges = new Set<Edge>();
  readonly #timers = new Timers();
  /** How long ago the wheel was turned, until it counts as let go. */
  #wheel: number | undefined;
  /** How far the finger and the wheel went since the last frame. */
  #waiting = NONE;
  /** The last moves, and how long each of them took. */
  #moves: { readonly way: Pair; readonly seconds: number }[] = [];
  #since = 0;
  #glide: Glide | undefined;
  #isOn = false;
  #isScrolling = false;
  #isBouncing = false;
  /** Whether it was past an end in the last frame that it went by itself, or when it began to. */
  #wasPast = false;
  /** How far it is past an end since it was moved last. A place that is written does not count until the next time. */
  #past = NONE;

  constructor(area: Area) {
    this.area = area;
    let { room } = this;
    area.onSize(() => {
      const before = room;
      room = this.room;
      if (!this.#isOn) return;
      // What is in its middle stays there.
      this.#move(both(i => (before[i] - room[i]) / 2));
      this.fit();
    });
    area.content.onSize(() => {
      if (this.#isOn) this.fit();
    });
    const roll = this,
      own: Pick<Scroll, 'enabled' | 'scrollX' | 'scrollY' | 'maxX' | 'maxY' | 'moving' | 'scrollTo' | 'stop'> = {
        get enabled() {
          return area.touchEnabled;
        },
        set enabled(enabled) {
          area.touchEnabled = enabled;
          if (!enabled) roll.#rest();
        },
        // No box goes by this, so that the content stays where it is scrolled to, whatever is arranged.
        get scrollX() {
          return area.content.anchorOffsetX;
        },
        set scrollX(x) {
          area.content.anchorOffsetX = x;
        },
        get scrollY() {
          return area.content.anchorOffsetY;
        },
        set scrollY(y) {
          area.content.anchorOffsetY = y;
        },
        get maxX() {
          return roll.most[0];
        },
        get maxY() {
          return roll.most[1];
        },
        get moving() {
          return roll.#glide !== undefined;
        },
        scrollTo: (place, seconds, eases) => roll.scrollTo(place, seconds, eases),
        stop: () => void (roll.#glide = undefined)
      };
    Object.defineProperties(area, Object.getOwnPropertyDescriptors(own));
  }

  /** How far it is scrolled. */
  get at(): Pair {
    return [this.area.scrollX, this.area.scrollY];
  }
  /** The size of the area. */
  get room(): Pair {
    const { width, height } = this.area.area;
    return [width, height];
  }
  /** How far it can be scrolled. */
  get most(): Pair {
    const { width, height } = this.area.content.area,
      { room } = this;
    return [width - room[0], height - room[1]];
  }
  /** How far it is past an end: below 0 at the left and at the top. */
  get past(): Pair {
    return this.#past;
  }
  /** How far it will be past an end after a way. */
  #pastAfter(way: Pair): Pair {
    const { at, most } = this;
    return both(i => (most[i] < 0 ? 0 : Math.min(at[i] + way[i], Math.max(0, at[i] + way[i] - most[i]))));
  }
  /** How fast the last moves were, in units a second and after the brake. */
  protected get speed(): Pair {
    const seconds = this.#moves.reduce((sum, move) => sum + move.seconds, 0),
      share = seconds > 0 && seconds < 0.5 ? (1 - this.area.brake) / seconds : 0;
    return both(i => this.#moves.reduce((sum, { way }) => sum + way[i], 0) * share);
  }
  /** What of a way it goes: nothing along a side that is off. */
  #along(way: Pair): Pair {
    const { horizontal, vertical } = this.area;
    return [horizontal ? way[0] : 0, vertical ? way[1] : 0];
  }
  protected tell(call: (area: Area) => void): void {
    safely(() => call(this.area));
  }
  /** Tells of ends: numbers below 0 stand for the left and the top, those above 0 for the right and the bottom. */
  #tellEdges(ends: Pair, call: (edge: Edge) => void): void {
    for (const i of [1, 0] as const) if (ends[i] !== 0) call(EDGES[i][ends[i] < 0 ? 0 : 1]);
  }

  update(seconds: number): void {
    const { area } = this,
      way = this.#waiting;
    if (!area.enabled || !isShown(area)) {
      if (this.#isOn) this.#rest();
      return;
    }
    if (!this.#isOn) {
      this.#isOn = true;
      this.fit();
    }
    this.#waiting = NONE;
    if (this.#glide !== undefined) this.#goOn(this.#glide, seconds);
    else if (way[0] !== 0 || way[1] !== 0) this.#drag(way);
    for (const bar of this.bars) bar.step(seconds);
  }
  lateUpdate(seconds: number): void {
    this.#timers.step(seconds);
  }
  /** It is hidden or switched off, and stays where it is. */
  #rest(): void {
    this.#isOn = false;
    this.#waiting = NONE;
    this.#glide = this.#wheel = undefined;
    this.#timers.stopAll();
    for (const bar of this.bars) bar.hide();
  }
  /** Goes to the start where there is nothing to scroll, and to an end from past it. */
  fit(): void {
    const { at, most } = this;
    for (const bar of this.bars) bar.show();
    this.#move(both(i => (most[i] < 0 ? -at[i] : 0)));
    this.#past = this.#pastAfter(NONE);
    if (!isNone(this.#past)) this.#move(both(i => -this.#past[i]));
  }

  /** A finger comes down at a place on the stage, or the wheel begins to turn. */
  press(_at?: Spot): void {
    if (this.#glide !== undefined) this.#end();
    this.#glide = undefined;
    this.#isBouncing = false;
    this.#moves = [];
    this.#since = millisecond();
    for (const bar of this.bars) bar.hold(true);
  }
  pull(way: Pair): void {
    this.#waiting = both(i => this.#waiting[i] + way[i]);
  }
  /** A finger is lifted, or lost, at a place on the stage: `last` is how far it went at last, which counts as a move. */
  letGo(last: Pair, _at: Spot): void {
    this.#note(last);
    this.#release();
    this.stay();
  }
  turnWheel(deltaY: number): void {
    const { horizontal, vertical } = this.area;
    this.pull(vertical ? [0, deltaY / 2] : [horizontal ? -deltaY / 2 : 0, 0]);
    if (this.#wheel === undefined) {
      this.press();
      this.#timers.every(this.#watchWheel, 1 / 60);
    }
    this.#wheel = 0;
  }
  readonly #watchWheel = (seconds: number): void => {
    const isPast = !isNone(this.#past);
    this.#wheel! += seconds;
    if (!isPast && this.#wheel! <= 0.1) return;
    this.#wheel = undefined;
    this.#timers.stopAll();
    if (isPast) this.#release();
    else for (const bar of this.bars) bar.hold(false);
    this.stay();
  };
  /** Goes back, or on as fast as it was. */
  #release(): void {
    if (!this.goBack()) this.#throw();
    for (const bar of this.bars) bar.hold(false);
  }
  /** Nothing holds it any more. */
  protected stay(): void {
    const wasScrolling = this.#isScrolling;
    this.#isScrolling = false;
    if (wasScrolling && this.#glide === undefined) this.#end();
  }
  #end(): void {
    this.#edges.clear();
    this.tell(area => area.onEnd?.());
  }

  /** Goes with a finger, or with the wheel. */
  #drag(pulled: Pair): void {
    const { area, at, most } = this,
      { bounce, give } = area,
      past = this.#past,
      wanted = both(i => (most[i] < 0 ? 0 : bounce && past[i] !== 0 ? pulled[i] * give : pulled[i])),
      over = bounce ? NONE : this.#pastAfter(wanted),
      way = this.#along(both(i => wanted[i] - over[i])),
      ends = both(i => (way[i] > 0 && at[i] + way[i] >= most[i] ? 1 : way[i] < 0 && at[i] + way[i] <= 0 ? -1 : 0));
    this.#move(way);
    if (way[0] !== 0 || way[1] !== 0) {
      if (!this.#isScrolling) this.tell(() => area.onStart?.());
      this.#isScrolling = true;
      this.#tellPlace();
    }
    this.#tellEdges(ends, edge => {
      if (this.#edges.has(edge)) return;
      this.#edges.add(edge);
      this.tell(() => area.onEdge?.(edge));
    });
    this.#note(way);
  }
  #tellPlace(): void {
    this.tell(area => area.onScroll?.(area.scrollX, area.scrollY));
  }
  #note(way: Pair): void {
    const { most } = this,
      now = millisecond(),
      seconds = (now - this.#since) / 1000;
    this.#moves = [...this.#moves.slice(-4), { way: both(i => (most[i] < 0 ? 0 : way[i])), seconds }];
    this.#since = now;
  }
  /** Moves what is scrolled, and the bars. */
  #move(way: Pair): void {
    const { area, at } = this,
      by = this.#along(way),
      to = both(i => Math.round((at[i] + by[i]) * 1e4) / 1e4);
    if (to.some((one, i) => Math.abs(one - at[i as Side]) >= 1e-4)) {
      [area.scrollX, area.scrollY] = to;
      this.#past = this.#pastAfter(NONE);
    }
    for (const bar of this.bars) bar.follow();
  }

  scrollTo({ x, y }: Partial<Spot>, seconds = 0, eases = true): void {
    this.fit();
    const { at, most } = this,
      way = both(i => {
        const to = i === 0 ? x : y;
        return to === undefined ? 0 : Math.min(Math.max(0, most[i]), Math.max(Math.min(0, most[i]), to)) - at[i];
      });
    if (seconds > 0) this.#go(way, seconds, eases);
    else this.#move(way);
  }
  /** Goes on as fast as the last moves were. */
  #throw(): void {
    const { area, most, speed } = this,
      { brake } = area;
    if (!area.inertia || brake >= 1 || isNone(speed)) return;
    const fast = Math.hypot(...speed),
      /** The longer the list, the further, but in a long one not as much. */
      further = both(i => {
        const held = brake > 0 ? 1 / (1 + 0.000014 * most[i] + 0.000000008 * most[i] ** 2) : 1;
        return (speed[i] / fast) * most[i] * (1 - brake) ** 2 * held;
      });
    let times = Math.hypot(...further) / (fast * 0.7),
      way = both(i => speed[i] * 0.7 + further[i]);
    if (brake > 0 && times > 7) {
      times = Math.sqrt(times);
      way = both(i => speed[i] * 0.7 * (1 + times));
    }
    const longer = brake > 0 ? (times > 3 ? 3 : 1) : Math.max(1, times);
    this.#go(way, (fast / 5) ** 0.25 * longer);
  }
  /** Goes back from past an end, if it is there. */
  protected goBack(): boolean {
    const { area } = this,
      past = this.#past;
    if (!area.bounce || isNone(past)) return false;
    this.#go(
      both(i => -past[i]),
      Math.max(0, area.bounceSeconds)
    );
    if (!this.#isBouncing) this.#tellEdges(past, edge => this.tell(() => area.onBounce?.(edge)));
    this.#isBouncing = true;
    return true;
  }
  #go(way: Pair, seconds: number, eases = true): void {
    this.#glide = { from: this.at, way: this.#along(way), seconds, eases, time: 0 };
    this.#wasPast ||= !isNone(this.#past);
  }
  #goOn(glide: Glide, seconds: number): void {
    const { area, at, most } = this;
    if (glide.heldFrom === undefined) {
      const isPast = !isNone(this.#past);
      if (isPast && !this.#wasPast) glide.heldFrom = at;
      this.#wasPast = isPast;
    }
    const { from, way, heldFrom } = glide;
    glide.time += heldFrom === undefined ? seconds : seconds * 20;
    const part = glide.seconds > 0 ? Math.min(1, glide.time / glide.seconds) : 1,
      share = glide.eases ? (part - 1) ** 5 + 1 : part;
    let isThere = 1 - share <= 1e-4,
      to = both(i => from[i] + way[i] * share);
    if (1 - share <= 0.1) this.nearly();
    if (area.bounce) {
      if (heldFrom !== undefined) to = both(i => heldFrom[i] + (to[i] - heldFrom[i]) * 0.05);
    } else {
      const over = this.#pastAfter(both(i => to[i] - at[i]));
      if (!isNone(over)) isThere = true;
      to = both(i => to[i] - over[i]);
    }
    if (isThere) this.#glide = undefined;
    this.#move(both(i => (most[i] < 0 ? 0 : to[i] - at[i])));
    if (isThere) this.goBack();
    this.#tellPlace();
    if (this.#glide !== undefined) return;
    this.#isBouncing = this.#isScrolling = false;
    this.#end();
  }
  /** It is nearly where it goes by itself. */
  protected nearly(): void {}
}

/** What moves pages. */
class Turn extends Roll<Pages> {
  page = 0;
  /** The page that was told of last. */
  #told = 0;
  /** Where the last finger came down. As in the original, others are counted from there as well. */
  #from: Spot = { x: 0, y: 0 };

  get #side(): Side {
    return this.area.vertical ? 1 : 0;
  }
  get #length(): number {
    return this.area.area[this.#side === 0 ? 'width' : 'height'];
  }
  /** Where each page is scrolled to: by whole boxes, also where the pages lie further apart, or with its middle in that of the box. */
  get #places(): number[] {
    const { content, free } = this.area,
      side = this.#side,
      length = this.#length,
      // A skin that was made from a scene has the pages in one box, as they were in one node.
      isOne = content.numChildren === 1 && this.most[side] > 0,
      holder = isOne ? (content.getChildAt(0) as SkinBox) : content,
      startOf = (part: SkinBox): number => (side === 0 ? part.x + part.frame().x : part.y + part.frame().y),
      start = isOne ? startOf(holder) : 0;
    return Array.from({ length: holder.numChildren }, (_, i) => {
      if (!free) return i * length;
      const page = holder.getChildAt(i) as SkinBox,
        { width, height } = page.frame();
      return start + startOf(page) + ((side === 0 ? width : height) - length) / 2;
    });
  }
  get #last(): number {
    return this.#places.length - 1;
  }
  turnTo(page: number, seconds: number): void {
    const to = this.#places[page];
    if (to === undefined) return;
    this.page = page;
    this.scrollTo(this.#side === 0 ? { x: to } : { y: to }, seconds);
  }
  override press(at?: Spot): void {
    if (at !== undefined) this.#from = at;
    super.press();
  }
  override letGo(_last: Pair, { x, y }: Spot): void {
    const { area, page } = this,
      side = this.#side,
      places = this.#places,
      way = side === 0 ? this.#from.x - x : this.#from.y - y,
      next = page + Math.sign(way),
      whole = area.free ? Math.abs(places[next]! - places[page]!) : this.#length,
      isEnough = Math.abs(way) >= whole * area.threshold || Math.abs(this.speed[side]) > area.flick;
    if (this.goBack()) this.page = this.past[side] > 0 ? places.length - 1 : 0;
    else this.turnTo(isEnough && next < places.length ? next : page, area.seconds * Math.abs(next - page));
    this.stay();
  }
  /** Another size may leave fewer pages. */
  override fit(): void {
    if (this.page > this.#last) this.page = this.#told = Math.max(0, this.#last);
    super.fit();
  }
  protected override nearly(): void {
    const { page } = this;
    if (page === this.#told) return;
    this.#told = page;
    this.tell(area => area.onTurn?.(page));
  }
  /** The wheel turns no pages. */
  override turnWheel(): void {}
}

/** What shows where an area is scrolled to. */
class Bar {
  readonly #roll: Roll;
  readonly #handle: SkinBox;
  /** The box that the handle goes along. */
  readonly #strip: SkinBox;
  readonly #side: Side;
  readonly #seconds: number;
  /** How long it is still to be seen, or 0 for one that stays. */
  #left = 0;
  #isHeld = false;

  constructor(roll: Roll, handle: SkinBox, side: Side, seconds = 0) {
    this.#roll = roll;
    this.#handle = handle;
    this.#strip = handle.parent as SkinBox;
    this.#side = side;
    this.#seconds = seconds;
  }
  /** Is all there where there is anything to scroll, and gone where there is not. */
  show(): void {
    if (this.#roll.most[this.#side] <= 1e-6) return this.hide();
    this.#left = this.#seconds;
    this.#fade(1);
  }
  hide(): void {
    this.#left = 0;
    this.#fade(0);
  }
  /** Goes to where the area is. It is shorter while that is past an end. */
  follow(): void {
    const { at, most } = this.#roll,
      side = this.#side,
      { width, height } = this.#strip.area,
      { area } = this.#handle,
      room = this.#roll.room[side];
    if (most[side] <= 0) return;
    this.show();
    const length = side === 0 ? width : height,
      size = (length * room) / (room + most[side] + Math.abs(this.#roll.past[side]) * 20),
      begin = (length - size) * Math.min(1, Math.max(0, at[side] / most[side]));
    this.#handle.place({
      ...{ left: undefined, right: undefined, top: undefined, bottom: undefined },
      ...{ centerX: undefined, centerY: undefined, anchor: undefined },
      ...(side === 0
        ? { x: begin, y: (height - area.height) / 2, width: size, height: area.height }
        : { x: (width - area.width) / 2, y: begin, width: area.width, height: size })
    });
  }
  /** Does not fade while a finger holds the area. */
  hold(isHeld: boolean): void {
    this.#isHeld = isHeld;
    if (!isHeld && this.#roll.most[this.#side] > 0) this.#left = this.#seconds;
  }
  step(seconds: number): void {
    if (this.#left <= 0 || this.#isHeld) return;
    this.#left = Math.max(0, this.#left - seconds);
    this.#fade(this.#left / this.#seconds);
  }
  #fade(share: number): void {
    const alpha = Math.round(share * 255) / 255;
    this.#handle.alpha = alpha;
    // A strip that is a picture fades as well, and the handle on it once more.
    if ('picture' in this.#strip) this.#strip.alpha = alpha;
  }
}

/** The areas, by their boxes. */
const rolls = new WeakMap<DisplayObject, Roll>(),
  wheels = new WeakSet<PlayGame>();
/** What moves the area that a part lies in, or is. One that is switched off leaves that to those around it. */
function rollAround(part: unknown): Roll | undefined {
  let one = part as DisplayObject | undefined;
  while (one !== undefined && !(rolls.has(one) && (one as Scroll).enabled)) one = one.parent;
  return one && rolls.get(one);
}
/** Has fingers, the wheel and the frames move an area. */
function listen(frame: Frame, area: Scroll, roll: Roll): void {
  const { game } = area.shared,
    { begin, move, end, cancel, tap } = watch(game),
    // The area hears of a finger before what is in it does.
    first = { capture: true },
    /** Goes by the fingers on what is in the area, and in no other that lies in it. */
    on = <Contact extends PointerContact>(
      type: EventType<Contact>,
      does: (finger: Finger, event: Event<Contact>) => void
    ): void =>
      void area.on(
        type,
        event => {
          const finger = fingerOf(event);
          if (finger !== undefined && rollAround(event.target) === roll) does(finger, event);
        },
        first
      ),
    /** How far a finger went at last, as the area lies. What it shows goes the other way. */
    wayOf = ({ before, at }: Finger): Pair => {
      const from = placeIn(area, before.x, before.y),
        to = placeIn(area, at.x, at.y);
      return [from.x - to.x, from.y - to.y];
    },
    /** As in the original, the last move of a finger that is lost counts twice. */
    letGo = (finger: Finger): void => roll.letGo(wayOf(finger), finger.at),
    /** What comes down on the area itself is told to nothing around it. */
    keep = (event: FingerEvent): void => {
      if (event.target === area) event.stopPropagation();
    };
  /** Whether what a finger came down on has lost it. As in the original, all fingers are one. */
  let isTaken = false;
  rolls.set(area, roll);
  cover(area);
  area.touchEnabled = true;
  area.own(frame.add(roll));

  on(begin, ({ at }) => {
    isTaken = false;
    roll.press(at);
  });
  on(move, (finger, event) => {
    const { target, from, at } = finger;
    roll.pull(wayOf(finger));
    if (!area.takes || target === area) return;
    if (!isTaken && Math.hypot(at.x - from.x, at.y - from.y) > 7) {
      isTaken = true;
      target.dispatchEvent(new Event(cancel, { ...event.payload, reason: 'owner' }));
    }
    // A slider of the engine would go on with a finger that it has lost.
    if (isTaken && (target as Partial<SkinSlider>).dragging === true) event.stopPropagation();
  });
  on(end, (finger, event) => {
    if (finger.isThere) safely(() => area.onRelease?.());
    letGo(finger);
    // One that is lifted elsewhere is lost, which is told to all.
    if (isTaken && finger.isThere) event.stopPropagation();
  });
  on(tap, (_, event) => {
    if (isTaken) event.stopPropagation();
  });
  on(cancel, (finger, { payload: { reason } }) => {
    // It has taken the finger itself.
    if (reason !== 'owner') letGo(finger);
  });
  for (const type of [begin, move, end]) area.on(type, keep);
  area.on(cancel, keep);

  if (wheels.has(game)) return;
  wheels.add(game);
  // Not every place where a game runs has a wheel.
  game.canvas.addEventListener?.('wheel', event => {
    const under = rollAround(partUnder(game, event));
    if (under === undefined) return;
    event.preventDefault();
    under.turnWheel(event.deltaY);
  });
}
