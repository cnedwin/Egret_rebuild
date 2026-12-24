// SPDX-License-Identifier: Apache-2.0
// A window onto content larger than itself. A finger drags the content, throws it and pulls it past its ends.
import { createBrowserHoverInput } from '../hover.js';
import type { PlayGame } from '../play/BrowserPlay.js';
import type { HoverInput } from '@egret/engine/input/hover';
import type { PointerContact, PointerSession } from '@egret/engine/input';
import type { DisplayObject, Engine, MotionEasing } from '@egret/engine';
import { SkinBox, layoutOf, type SkinBoxOptions } from './box.js';
import type { Skin } from './button.js';
import type { SkinLayout } from './layout.js';
import { run, type Move } from './moves.js';
import { merge, type SkinPart, type SkinPlace, type SkinSize } from './part.js';
import { isKept, take } from './touch.js';
import type { SkinUi } from './ui.js';

// How a list of Egret 5 moves, measured frame by frame on 5.4.1. Speeds are in units a millisecond.
const START = 5, // How far a finger goes before it scrolls and no longer taps.
  INSIDE = 0.998, // What is left of the speed of a throw after a millisecond,
  OUTSIDE = 0.998 * 0.95, // and once it is past an end.
  STILL = 0.02, // A throw this slow is over.
  BACK = 0.3, // Seconds to spring back to an end.
  SAMPLE = 0.01, // Speeds are taken from frame to frame, but not over less time than this.
  WEIGHTS = [0, 1, 2.33, 3.99, 5.99], // What the oldest of so many speeds counts, against 2.33 for the newest.
  STAYS = 0.2; // Seconds a bar stays after the content has come to rest, and a wheel is still until the content has.

/** One direction of a scroll area. */
class Axis {
  /** How far the content is scrolled: below 0, or above `most`, while it is past an end. */
  at = 0;
  most = 0;
  run: { readonly from: number; readonly way: number; readonly seconds: number; time: number } | undefined;
  #finger = 0;
  #seen = 0;
  #since = 0;
  #speeds: number[] = [];
  clamp(at: number): number {
    return Math.min(this.most, Math.max(0, at));
  }
  /** The content reaches to another end. What runs past a nearer one goes no farther, or springs back. */
  reach(most: number): void {
    const { run } = this,
      nearer = most < this.most;
    this.most = most;
    if (!nearer || run === undefined || run.from + run.way <= most) return;
    if (this.at >= most) this.settle();
    else this.run = { from: this.at, way: most - this.at, seconds: run.seconds - run.time, time: 0 };
  }
  /** A finger comes down: the content stops where it is. */
  hold(): void {
    this.run = undefined;
    this.#finger = this.#seen = this.#since = 0;
    this.#speeds = [];
  }
  /** The finger is `way` from where it came down. Past an end the content goes half as far as the finger. */
  drag(way: number, bounce: boolean): void {
    const step = way - this.#finger,
      at = this.at + step;
    this.#finger = way;
    this.at = at === this.clamp(at) ? at : bounce ? at - step / 2 : this.clamp(at);
  }
  sample(seconds: number): void {
    this.#since += seconds;
    if (this.#since <= SAMPLE) return;
    this.#speeds.push((this.#finger - this.#seen) / (this.#since * 1000));
    if (this.#speeds.length > 4) this.#speeds.shift();
    this.#seen = this.#finger;
    this.#since = 0;
  }
  /** The finger is lifted: the content goes on at its speed. */
  release(bounce: boolean, throwSpeed: number): void {
    const speeds = this.#speeds,
      weight = WEIGHTS[speeds.length]!,
      speed = speeds.length === 0 ? 0 : (2.33 * speeds[speeds.length - 1]! + weight * speeds[0]!) / (2.33 + weight);
    if (Math.abs(speed) > STILL && throwSpeed > 0) this.#throw(speed, bounce, throwSpeed);
    else this.settle();
  }
  #throw(speed: number, bounce: boolean, throwSpeed: number): void {
    let to = this.at - (2 * (speed + STILL) * throwSpeed) / Math.log(INSIDE),
      ms = Math.log(STILL / Math.abs(speed)) / Math.log(INSIDE);
    if (to !== this.clamp(to)) {
      // An end is in the way: the content stops short of it, or runs past it and is held back harder there.
      for ([to, ms] = [this.at, 0]; Math.abs(speed) > STILL; ms++) {
        to += speed;
        speed *= to === this.clamp(to) ? INSIDE : OUTSIDE;
      }
      if (!bounce) to = this.clamp(to);
    }
    this.run = { from: this.at, way: to - this.at, seconds: ms / 1000, time: 0 };
  }
  /** Springs back to the end the content is past. */
  settle(): void {
    const way = this.clamp(this.at) - this.at;
    this.run = way === 0 ? undefined : { from: this.at, way, seconds: BACK, time: 0 };
  }
  tick(seconds: number): void {
    const { run } = this;
    if (run === undefined) return;
    run.time += seconds;
    const left = Math.max(0, 1 - run.time / run.seconds);
    this.at = run.from + run.way * (1 - left ** 3);
    if (left === 0) this.settle();
  }
}

/** Whether an area scrolls across, or down: an area inside another leaves it a drag that goes only the other's way. */
const areas = new WeakMap<DisplayObject, (across: boolean) => boolean>();
const hovers = new WeakMap<Engine, HoverInput>();
/** The wheel of a mouse over the display objects of a game: that of the game, where it has one, or one of the page. */
function hoverOf({ engine, scope, canvas, browser }: PlayGame): HoverInput | undefined {
  let input = browser.hover ?? hovers.get(engine);
  if (input === undefined && globalThis.window !== undefined) {
    const size = (): SkinSize => ({ width: browser.frame.width, height: browser.frame.height });
    input = createBrowserHoverInput({ engine, scope, canvas, ...size(), size, wheelPage: 'always' });
    hovers.set(engine, input);
  }
  return input;
}

/** What is scrolled: a box as large as the window. What is put in it may reach over its edges, and is scrolled to. */
class Content extends SkinBox {
  #reach: SkinSize = { width: 0, height: 0 };
  readonly #told: () => void;
  constructor(ui: SkinUi, scroll: SkinScroll, layout: SkinLayout, told: () => void) {
    super(ui, { ...layout, in: scroll }, false);
    this.#told = told;
    this.begin({ in: scroll });
  }
  override get reach(): SkinSize {
    return this.#reach;
  }
  protected override placeAll(): void {
    super.placeAll();
    this.reckon();
  }
  protected override placeOne(part: SkinPart): void {
    super.placeOne(part);
    this.reckon();
  }
  private reckon(): void {
    this.#reach = this.extent();
    this.#told();
  }
}

/** What a skin gives a scroll bar. */
export interface SkinScrollBarParts {
  /** What moves along the bar as the content is scrolled. */
  readonly thumb?: SkinPart | undefined;
}
/** With what a scroll bar is made. */
export interface SkinScrollBarOptions extends SkinBoxOptions {
  /** How it looks: as the `skins` of the interface say unless given. */
  readonly skin?: Skin<SkinScrollBarParts> | undefined;
  /** Whether it stands, for an area that scrolls down. */
  readonly vertical?: boolean | undefined;
  /** Whether it is always seen, and not only while the content moves. */
  readonly stays?: boolean | undefined;
}
/** The bar of a scroll area: its thumb shows where the content is. A finger does not drag it. */
export class SkinScrollBar extends SkinBox {
  /** Whether it stands, for an area that scrolls down. */
  readonly vertical: boolean;
  /** Whether it is always seen, and not only while the content moves. */
  readonly stays: boolean;
  /** The parts that its skin gave, by their names. */
  parts: SkinScrollBarParts = {};
  constructor(ui: SkinUi, options: SkinScrollBarOptions) {
    super(ui, options, false);
    this.vertical = options.vertical === true;
    this.stays = options.stays === true;
    this.touchChildren = false;
    this.parts = ui.dress(this, options.skin ?? ui.skins.scrollBar);
    this.begin(options);
    this.visible = this.stays;
  }
  /** Shows a place of the content; past an end the thumb gives way. */
  follow(at: number, most: number, room: number): void {
    const { thumb } = this.parts;
    if (thumb === undefined) return;
    const own = this.vertical ? thumb.wish().height : thumb.wish().width,
      length = this.vertical ? this.area.height : this.area.width,
      over = Math.max(0, -at, at - most),
      size = over > 0 ? Math.max(5, Math.round(own * (1 - over / (room / 2)))) : own,
      place = at <= 0 ? 0 : at >= most ? length - size : ((length - own) * at) / most;
    if (this.vertical) {
      thumb.fit(undefined, size);
      thumb.moveTo(thumb.x + thumb.frame().x, place);
    } else {
      thumb.fit(size);
      thumb.moveTo(place, thumb.y + thumb.frame().y);
    }
  }
}

/** What a skin gives a scroll area. */
export interface SkinScrollParts {
  /** The bar for scrolling across. */
  readonly barX?: SkinScrollBar | undefined;
  /** The bar for scrolling down. */
  readonly barY?: SkinScrollBar | undefined;
}
/** How a finger scrolls an area. */
export interface SkinScrollLook {
  /** Whether it scrolls across, where its content is wider than it. True unless given. */
  readonly horizontal?: boolean | undefined;
  /** Whether it scrolls down, where its content is higher than it. True unless given. */
  readonly vertical?: boolean | undefined;
  /** Whether the content can be pulled past its ends, and springs back. True unless given. */
  readonly bounce?: boolean | undefined;
  /** How far a throw goes against what is usual: 1 unless given, 0 for none. */
  readonly throwSpeed?: number | undefined;
  /** False keeps the content where it is, whatever a finger does; what lies on it still takes taps. */
  readonly enabled?: boolean | undefined;
}
/** With what a scroll area is made. */
export interface SkinScrollOptions extends SkinBoxOptions, SkinScrollLook {
  /** Gives it bars: that of the interface unless given, which has none by itself. */
  readonly skin?: Skin<SkinScrollParts> | undefined;
  /** Called with every new place of the content, whoever moved it. */
  readonly onScroll?: ((x: number, y: number) => void) | undefined;
  /** Called when a finger begins to scroll. */
  readonly onStart?: (() => void) | undefined;
  /** Called when the content has come to rest after it was scrolled. */
  readonly onEnd?: (() => void) | undefined;
}
const LOOK: readonly (keyof SkinScrollLook)[] = ['horizontal', 'vertical', 'bounce', 'throwSpeed', 'enabled'];

/** A window onto something larger: what is put in it is scrolled by a finger or a wheel. */
export class SkinScroll extends SkinBox {
  /** The box of what is scrolled. Parts that are put in the area itself go there, too. */
  readonly content: SkinBox;
  /** The parts that its skin gave, by their names. */
  parts: SkinScrollParts = {};
  /** Called with every new place of the content, whoever moved it. */
  onScroll: ((x: number, y: number) => void) | undefined;
  /** Called when a finger begins to scroll. */
  onStart: (() => void) | undefined;
  /** Called when the content has come to rest after it was scrolled. */
  onEnd: (() => void) | undefined;
  /** Told of every change of place, before `onScroll`: a list makes its rows there. */
  readonly watchers = new Set<() => void>();
  protected readonly ui: SkinUi;
  #look: SkinScrollLook = {};
  readonly #x = new Axis();
  readonly #y = new Axis();
  #finger: { readonly session: PointerSession; readonly x: number; readonly y: number; scrolls: boolean } | undefined;
  /** A way that `scrollTo` goes. */
  #move: Move | undefined;
  /** For how long a wheel may still turn on. */
  #wheel = 0;
  #moving = false;
  #steps: Move | undefined;
  /** For how long the bars are still seen. */
  #left = 0;
  /** Once its skin has put the bars in, all that comes is content. */
  #dressed = false;

  constructor(ui: SkinUi, options: SkinScrollOptions) {
    super(ui, { in: options.in, clip: true }, false);
    this.ui = ui;
    this.onScroll = options.onScroll;
    this.onStart = options.onStart;
    this.onEnd = options.onEnd;
    this.#look = merge(this.#look, options, LOOK);
    this.content = new Content(ui, this, layoutOf(options), () => this.measureEnds());
    const skin = options.skin ?? ui.skins.scroll;
    if (skin !== undefined) this.parts = ui.dress(this, skin);
    this.#dressed = true;
    this.listen();
    this.touchEnabled = true;
    this.own(() => this.#steps?.stop());
    this.begin(options);
  }
  override addChild<T extends DisplayObject>(child: T): T {
    return this.#dressed ? this.content.addChild(child) : super.addChild(child);
  }
  override addChildAt<T extends DisplayObject>(child: T, index: number): T {
    return this.#dressed ? this.content.addChildAt(child, index) : super.addChildAt(child, index);
  }
  /** Changes how it scrolls, how its content stands, or its place; what is left out stays. */
  override set(changes: SkinScrollLook & SkinPlace & SkinLayout): void {
    this.#look = merge(this.#look, changes, LOOK);
    this.renew(changes, false);
    this.content.set(layoutOf(changes));
    this.measureEnds();
  }
  /** Changes how its content stands, or places it again. */
  override arrange(changes: SkinLayout = {}): void {
    this.content.arrange(changes);
  }
  /** How far the content is scrolled across. Setting it stops the content there. */
  get scrollX(): number {
    return this.#x.at;
  }
  set scrollX(at: number) {
    this.stop();
    this.#x.at = this.#x.clamp(at);
    this.show();
  }
  /** How far the content is scrolled down. Setting it stops the content there. */
  get scrollY(): number {
    return this.#y.at;
  }
  set scrollY(at: number) {
    this.stop();
    this.#y.at = this.#y.clamp(at);
    this.show();
  }
  /** The farthest that it scrolls across. */
  get maxX(): number {
    return this.#x.most;
  }
  /** The farthest that it scrolls down. */
  get maxY(): number {
    return this.#y.most;
  }
  /** False keeps the content where it is, whatever a finger does. */
  get enabled(): boolean {
    return this.#look.enabled !== false;
  }
  set enabled(enabled: boolean) {
    this.set({ enabled });
  }
  /** Whether a finger scrolls it, or it goes on by itself. */
  get moving(): boolean {
    return this.#moving;
  }
  /** Stops a throw, or a `scrollTo`, where it is. */
  stop(): void {
    this.halt();
    this.#left = 0;
    this.showBars();
    this.rest();
  }
  /** Scrolls to a place, kept inside the content: at once, or over some seconds. */
  scrollTo(
    to: { readonly x?: number | undefined; readonly y?: number | undefined },
    seconds = 0,
    easing: MotionEasing = 'quadOut'
  ): void {
    const [x, y] = [this.#x, this.#y],
      [fromX, fromY] = [x.at, y.at],
      [toX, toY] = [x.clamp(to.x ?? fromX), y.clamp(to.y ?? fromY)],
      show = (share: number): void => {
        x.at = fromX + (toX - fromX) * share;
        y.at = fromY + (toY - fromY) * share;
        this.show();
      };
    this.halt();
    if (seconds <= 0) {
      this.rest();
      return show(1);
    }
    this.#moving = true;
    this.#move = run(this, seconds, easing, show, () => {
      this.#move = undefined;
      // The content may have become shorter on the way.
      for (const way of [x, y]) way.settle();
      this.rest();
    });
    this.wake();
  }

  protected override contentSize(room: number | undefined): SkinSize {
    return this.content.wish(room);
  }
  protected override placeAll(): void {
    const { width, height } = this.area;
    this.clipRect = this.hitArea = { x: 0, y: 0, width, height };
    for (const part of [...this.placed, ...this.loose]) if (part !== this.content) this.freely(part);
    this.content.fit(width, height);
  }
  protected override placeOne(part: SkinPart): void {
    if (part === this.content) part.fit(this.area.width, this.area.height);
    else super.placeOne(part);
  }
  /** Finds how far it scrolls. */
  private measureEnds(): void {
    const { horizontal = true, vertical = true } = this.#look,
      { reach } = this.content;
    this.#x.reach(horizontal ? Math.max(0, reach.width - this.area.width) : 0);
    this.#y.reach(vertical ? Math.max(0, reach.height - this.area.height) : 0);
    if (this.#finger === undefined && this.#move === undefined)
      for (const way of [this.#x, this.#y]) if (way.run === undefined) way.at = way.clamp(way.at);
    this.show(true);
  }
  private show(always = false): void {
    const { content } = this,
      [x, y] = [this.#x, this.#y],
      moved = content.x !== 0 - x.at || content.y !== 0 - y.at;
    if (!moved && !always) return;
    content.moveTo(0 - x.at, 0 - y.at);
    for (const told of this.watchers) told();
    this.parts.barX?.follow(x.at, x.most, this.area.width);
    this.parts.barY?.follow(y.at, y.most, this.area.height);
    if (moved) this.ui.call(this.onScroll, x.at, y.at);
  }
  private showBars(): void {
    const { barX, barY } = this.parts;
    if (barX !== undefined) barX.visible = barX.stays || (this.#left > 0 && this.#x.most > 0);
    if (barY !== undefined) barY.visible = barY.stays || (this.#left > 0 && this.#y.most > 0);
  }
  private halt(): void {
    this.#move?.stop();
    this.#move = this.#x.run = this.#y.run = undefined;
    this.#wheel = 0;
  }
  private rest(): void {
    if (
      !this.#moving ||
      this.#finger?.scrolls === true ||
      this.#move !== undefined ||
      this.#x.run !== undefined ||
      this.#y.run !== undefined ||
      this.#wheel > 0
    )
      return;
    this.#moving = false;
    this.ui.call(this.onEnd);
  }
  /** Follows the time while something moves, or a bar is to go. */
  private wake(): void {
    this.#steps ??= this.shared.time.follow(seconds => {
      for (const way of [this.#x, this.#y])
        if (this.#finger !== undefined) way.sample(seconds);
        else way.tick(seconds);
      this.#wheel -= seconds;
      this.show();
      this.rest();
      this.#left = this.#moving ? STAYS : this.#left - seconds;
      this.showBars();
      if (this.#finger !== undefined || this.#moving || this.#left > 0) return;
      this.#steps?.stop();
      this.#steps = undefined;
    });
  }
  private listen(): void {
    const { game } = this.ui,
      input = game.browser.pointer!,
      [x, y] = [this.#x, this.#y],
      scrolls = (across: boolean): boolean => this.enabled && (across ? x : y).most > 0,
      local = (at: PointerContact): { readonly x: number; readonly y: number } =>
        this.globalToLocal(at.globalX, at.globalY);
    areas.set(this, scrolls);
    this.on(input.events.begin, ({ payload }) => {
      if (this.#finger !== undefined || isKept(payload.session)) return;
      const at = local(payload);
      this.stop();
      this.#finger = { session: payload.session, x: at.x, y: at.y, scrolls: false };
      x.hold();
      y.hold();
      this.wake();
    });
    this.on(input.events.move, event => {
      const finger = this.#finger;
      if (finger?.session !== event.payload.session || finger === undefined) return;
      const at = local(event.payload),
        dx = finger.x - at.x,
        dy = finger.y - at.y,
        across = Math.abs(dx) > Math.abs(dy);
      if (!finger.scrolls) {
        const { horizontal = true, vertical = true } = this.#look;
        if (!(Math.abs(dx) >= START && horizontal) && !(Math.abs(dy) >= START && vertical)) return;
        if (!scrolls(true) && !scrolls(false)) return;
        if (!scrolls(across))
          for (let around = this.parent; around !== undefined; around = around.parent)
            if (areas.get(around)?.(across) === true) return;
        finger.scrolls = this.#moving = true;
        // From here on the touch is the area's: what it came down on lets go of it.
        take(finger.session);
        input.capture(finger.session, this);
        this.#left = STAYS;
        this.showBars();
        this.ui.call(this.onStart);
      }
      event.stopPropagation();
      const { bounce = true } = this.#look;
      if (x.most > 0) x.drag(dx, bounce);
      if (y.most > 0) y.drag(dy, bounce);
      this.show();
    });
    const lift = (contact: PointerContact, over: boolean): void => {
      if (this.#finger?.session !== contact.session) return;
      this.#finger = undefined;
      const { bounce = true, throwSpeed = 1 } = this.#look;
      for (const way of [x, y])
        if (over) way.release(bounce, throwSpeed);
        else way.settle();
      // A finger that only stopped it past an end lets it come back.
      if (x.run !== undefined || y.run !== undefined) this.#moving = true;
      this.rest();
    };
    this.on(input.events.end, ({ payload }) => lift(payload, true), { capture: true });
    this.own(
      input.observe(({ kind, contact }) => void ((kind === 'end' || kind === 'cancel') && lift(contact, false)))
    );
    const wheel = hoverOf(game)?.events.wheel;
    if (wheel === undefined) return;
    this.on(wheel, event => {
      if (!this.enabled || this.#finger !== undefined) return;
      const { deltaX, deltaY, unit } = event.payload,
        step = unit === 'pixel' ? game.browser.unitsPerCssPixel : unit === 'line' ? 40 : this.area.height,
        [toX, toY] = [x.clamp(x.at + deltaX * step), y.clamp(y.at + deltaY * step)];
      // At its end it lets an area around it have the wheel.
      if (toX === x.at && toY === y.at) return;
      event.stopPropagation();
      this.halt();
      [x.at, y.at] = [toX, toY];
      this.#moving = true;
      this.#wheel = this.#left = STAYS;
      this.show();
      this.wake();
    });
  }
}
