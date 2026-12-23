// SPDX-License-Identifier: Apache-2.0
// What stands in a box: a sprite that knows how large it is and where it wants to be. The boxes around it place it, and
// place it again whenever it, or they, change size.
import type { PlayGame } from '../play/BrowserPlay.js';
import { DisplayObjectContainer, Sprite, Stage, type DisplayObject } from '@egret/engine';
import type { SkinMeasureText } from './text.js';
import type { Time } from './moves.js';

/** A length in stage units, or a share of the box around it such as `'50%'`. */
export type SkinLength = number | `${number}%`;
/** How large something is. */
export interface SkinSize {
  /** From its left edge to its right one. */
  readonly width: number;
  /** From its top to its bottom. */
  readonly height: number;
}

/** Where a part stands in its box, and how large it is. A size that nothing decides is that of its content. */
export interface SkinPlace {
  /** How far it stands from the left of its box: its corner, or the point that `anchor` says. */
  readonly x?: number | undefined;
  /** How far it stands from the top of its box. */
  readonly y?: number | undefined;
  /** How far its left edge stays from that of the box. With `right` as well it is stretched between them. */
  readonly left?: SkinLength | undefined;
  /** How far its right edge stays from that of the box. */
  readonly right?: SkinLength | undefined;
  /** How far its top stays from that of the box. With `bottom` as well it is stretched between them. */
  readonly top?: SkinLength | undefined;
  /** How far its bottom stays from that of the box. */
  readonly bottom?: SkinLength | undefined;
  /** How far its middle stands to the right of the middle of the box. */
  readonly centerX?: SkinLength | undefined;
  /** How far its middle stands below the middle of the box. */
  readonly centerY?: SkinLength | undefined;
  /** Its width before its scale: that of its content unless given. */
  readonly width?: SkinLength | undefined;
  /** Its height before its scale: that of its content unless given. */
  readonly height?: SkinLength | undefined;
  /** The least width it is given. */
  readonly minWidth?: number | undefined;
  /** The least height it is given. */
  readonly minHeight?: number | undefined;
  /** The most width it is given. Words break into lines there. */
  readonly maxWidth?: number | undefined;
  /** The most height it is given. */
  readonly maxHeight?: number | undefined;
  /** How large it is shown: one number, or one across and one down. Below 0 mirrors it. */
  readonly scale?: number | readonly [x: number, y: number] | undefined;
  /** The point of the part, from its corner, that `x` and `y` place and about which it turns and grows. */
  readonly anchor?: readonly [x: number, y: number] | undefined;
  /** How far it is turned, in degrees. */
  readonly rotation?: number | undefined;
  /** How far its two axes lean, in degrees: a half turn of one mirrors it, as a scale below 0 does. */
  readonly skew?: readonly [x: number, y: number] | undefined;
  /** From 0, not seen, to 1. */
  readonly alpha?: number | undefined;
  /** False hides it. It keeps its room unless `collapse` says otherwise. */
  readonly visible?: boolean | undefined;
  /** True: it takes no room among the others while it is hidden. `'empty'`: nor while it has no words, or no picture, to show. */
  readonly collapse?: boolean | 'empty' | undefined;
  /** Whether it stands where its own place says and takes no room, whatever the layout of its box. */
  readonly loose?: boolean | undefined;
  /** Whether all of it takes touches, as large as it is: none reaches what lies below it, and a tap anywhere on it is heard. */
  readonly solid?: boolean | undefined;
}

/** Where a part is put, and with what it begins. */
export interface SkinPartOptions extends SkinPlace {
  /** The box, or any sprite, that holds it. */
  readonly in: Sprite;
  /** Below which of the others in it: over all of them unless given. */
  readonly index?: number | undefined;
  /** Its name, to find it by. The parts that a skin returns are named after their place in it. */
  readonly name?: string | undefined;
}

/** What all parts of an interface share. */
export interface Shared {
  /** The game that the interface belongs to. */
  readonly game: PlayGame;
  /** What everything goes by that moves in it. */
  readonly time: Time;
  /** The language of its words. */
  readonly locale: string;
  /** Measures its words where there is no canvas to do so. */
  readonly measureText: SkinMeasureText | undefined;
  /** What never begins a line of them. */
  readonly neverFirst: RegExp | undefined;
  /** How many pixels of the canvas a unit takes. */
  readonly density: number;
  /** What is told when that changes, as words are, which stand on whole pixels. */
  readonly sharp: Set<() => void>;
  /** Told what could not be loaded or drawn. */
  onError(error: unknown): void;
}

/** A value kept between two others. */
export const within = (value: number, low = 0, high = Infinity): number => Math.max(low, Math.min(high, value));
/** A length against the room it is a share of. */
export function lengthIn(length: SkinLength, room: number): number;
export function lengthIn(length: SkinLength | undefined, room: number): number | undefined;
export function lengthIn(length: SkinLength | undefined, room: number): number | undefined {
  return typeof length === 'string' ? (room * Number.parseFloat(length)) / 100 : length;
}
/** The cosine and the sine of an angle in degrees: whole at right angles, where `Math` leaves a rest that counts when a size is rounded up. */
function turn(degrees: number): readonly [cos: number, sin: number] {
  const angle = (degrees * Math.PI) / 180,
    [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return degrees % 90 === 0 ? [Math.round(cos), Math.round(sin)] : [cos, sin];
}
/** What says where a part stands by the box around it. */
const EDGES: readonly (keyof SkinPlace)[] = ['left', 'right', 'top', 'bottom', 'centerX', 'centerY'];
const PLACE: readonly (keyof SkinPlace)[] = [
  ...([
    'x',
    'y',
    'left',
    'right',
    'top',
    'bottom',
    'centerX',
    'centerY',
    'width',
    'height',
    'minWidth',
    'minHeight',
    'maxWidth'
  ] as const),
  ...(['maxHeight', 'scale', 'anchor', 'rotation', 'skew', 'alpha', 'visible', 'collapse', 'loose', 'solid'] as const)
];
/** What options say of a place, among what else they say. */
export const placeOf = (options: SkinPlace): SkinPlace => merge<SkinPlace>({}, options, PLACE);
/** What is said now over what was said before, of some options alone; where nothing is new, what was said before itself. */
export function merge<Look extends object>(before: Look, changes: Look, keys: readonly (keyof Look)[]): Look {
  let look: Look | undefined;
  for (const key of keys)
    if (key in changes && (changes[key] !== before[key] || typeof changes[key] === 'object'))
      (look ??= { ...before })[key] = changes[key];
  return look ?? before;
}

/** Options without those that are given as `undefined`, which says as much as leaving them out. */
export const said = <Options extends object>(
  options: Options
): { [Key in keyof Options]: Exclude<Options[Key], undefined> } =>
  Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined)) as {
    [Key in keyof Options]: Exclude<Options[Key], undefined>;
  };

/**
 * Ends what a part holds that is no part. A sprite of `game.sprite` belongs to the scope of the game, so a container only
 * takes it out when it ends: what moved the sprite would go on, and reach for parts that are gone.
 */
export function endForeign(from: DisplayObjectContainer): void {
  for (let i = from.numChildren; i-- > 0; ) {
    const child: DisplayObject = from.getChildAt(i);
    if (child instanceof SkinPart) continue;
    if (child instanceof DisplayObjectContainer) endForeign(child);
    child.dispose();
  }
}

/** A sprite with a place in a box. Every piece of the interface is one, so it moves, fades and is tweened like any sprite. */
export abstract class SkinPart extends Sprite {
  /** Where it was asked to stand. */
  spot: SkinPlace = {};
  /** Its size in its own units, before its scale. */
  area: SkinSize = { width: 0, height: 0 };
  /** Whether something decides its width, so that words in it break into lines. */
  protected held = false;
  /** Whether it is to be laid out again though its size stays. */
  protected stale = true;
  /** What it shares with the other parts: the game, and who is told of errors. */
  readonly shared: Shared;
  /** The sizes that its content was said to need, by the width that it was held to. */
  readonly #told = new Map<number | undefined, SkinSize>();
  readonly #ends: (() => void)[] = [];
  readonly #sized: ((size: SkinSize) => void)[] = [];

  protected constructor(shared: Shared) {
    super();
    this.shared = shared;
  }
  /** The size of what it shows, held to a width if one is given. */
  protected abstract measure(room: number | undefined): SkinSize;
  /** Called with every new size, and whenever its content is to be placed again. */
  protected abstract layOut(): void;

  /** Puts it in its place for the first time. A subclass calls it at the end of its constructor. */
  protected begin(options: SkinPartOptions): this {
    if (options.in === undefined)
      throw new TypeError(
        'A part of an interface has to be put somewhere: `in` says which box holds it, such as ui.screen().'
      );
    this.place(options);
    this.#begun = true;
    if (options.name !== undefined) this.name = options.name;
    if (options.index === undefined) options.in.addChild(this);
    else options.in.addChildAt(this, options.index);
    // Any other sprite does not place what it holds.
    if (!(options.in instanceof SkinPart)) {
      const lost = EDGES.filter(key => options[key] !== undefined);
      if (lost.length > 0)
        this.shared.onError(
          new Error(
            `${lost.join(' and ')} of a part ${lost.length > 1 ? 'have' : 'has'} no effect in a plain sprite, only in a box. ui.screen() is a box as large as the window.`
          )
        );
      this.stand();
    }
    return this;
  }
  #begun = false;
  /** False while it is made: nothing in it is placed until it has its own place. */
  protected get hasBegun(): boolean {
    return this.#begun;
  }

  /** The size it takes on its parent. Setting one gives the part that size; it is not stretched. */
  override get width(): number {
    return this.area.width * Math.abs(this.scaleX);
  }
  override set width(value: number) {
    this.place({ width: value / (Math.abs(this.scaleX) || 1) });
  }
  override get height(): number {
    return this.area.height * Math.abs(this.scaleY);
  }
  override set height(value: number) {
    this.place({ height: value / (Math.abs(this.scaleY) || 1) });
  }
  /** Where it stands in its box. Setting it ends what held the part to an edge or to the middle; one that was stretched keeps its size. */
  override get x(): number {
    return super.x;
  }
  override set x(value: number) {
    super.x = value;
    const { left, right, centerX, ...spot } = this.spot;
    this.spot = { ...spot, ...(left !== undefined && right !== undefined && { width: this.area.width }), x: value };
  }
  override get y(): number {
    return super.y;
  }
  override set y(value: number) {
    super.y = value;
    const { top, bottom, centerY, ...spot } = this.spot;
    this.spot = { ...spot, ...(top !== undefined && bottom !== undefined && { height: this.area.height }), y: value };
  }
  /** How far its left edge stands from that of its box. Setting it ties the part to that edge, as `place` does; `undefined` lets go of it. */
  get left(): number {
    return this.gap('left');
  }
  set left(value: SkinLength | undefined) {
    this.place({ left: value });
  }
  /** How far its right edge stands from that of its box. */
  get right(): number {
    return this.gap('right');
  }
  set right(value: SkinLength | undefined) {
    this.place({ right: value });
  }
  /** How far its top stands from that of its box. */
  get top(): number {
    return this.gap('top');
  }
  set top(value: SkinLength | undefined) {
    this.place({ top: value });
  }
  /** How far its bottom stands from that of its box. */
  get bottom(): number {
    return this.gap('bottom');
  }
  set bottom(value: SkinLength | undefined) {
    this.place({ bottom: value });
  }
  /** How far its middle stands to the right of the middle of its box. */
  get centerX(): number {
    return this.gap('centerX');
  }
  set centerX(value: SkinLength | undefined) {
    this.place({ centerX: value });
  }
  /** How far its middle stands below the middle of its box. */
  get centerY(): number {
    return this.gap('centerY');
  }
  set centerY(value: SkinLength | undefined) {
    this.place({ centerY: value });
  }
  /** What was asked for between it and its box, else how far apart they came to stand. */
  private gap(edge: 'left' | 'right' | 'top' | 'bottom' | 'centerX' | 'centerY'): number {
    const { parent } = this,
      side = edge === 'left' || edge === 'right' || edge === 'centerX' ? 'width' : 'height',
      isMiddle = edge === 'centerX' || edge === 'centerY',
      room = parent instanceof SkinPart ? parent.area[side] : 0,
      asked = lengthIn(this.spot[edge], isMiddle ? room / 2 : room);
    if (asked !== undefined) return asked;
    const frame = this.frame(),
      before = side === 'width' ? super.x + frame.x : super.y + frame.y,
      after = room - before - frame[side];
    return isMiddle ? (before - after) / 2 : edge === 'left' || edge === 'top' ? before : after;
  }
  // Scaled or turned it takes other room, so the box around it places it again.
  override get scaleX(): number {
    return super.scaleX;
  }
  override set scaleX(value: number) {
    if (value === super.scaleX) return;
    super.scaleX = value;
    this.turned();
  }
  override get scaleY(): number {
    return super.scaleY;
  }
  override set scaleY(value: number) {
    if (value === super.scaleY) return;
    super.scaleY = value;
    this.turned();
  }
  override get rotation(): number {
    return super.rotation;
  }
  override set rotation(value: number) {
    if (value === super.rotation) return;
    super.rotation = value;
    this.turned();
  }
  private turned(): void {
    const { parent } = this;
    if (this.#begun && !this.#dressing && parent instanceof SkinPart) parent.childChanged(this);
  }
  #dressing = false;
  override get visible(): boolean {
    return super.visible;
  }
  override set visible(value: boolean) {
    if (value === super.visible) return;
    super.visible = value;
    if (this.spot.collapse) this.stand();
  }
  /** Whether it is on the stage, seen or not. */
  get isShown(): boolean {
    let top = this.parent;
    while (top?.parent !== undefined) top = top.parent;
    return top instanceof Stage;
  }
  /** Whether it has nothing to show. */
  protected get isEmpty(): boolean {
    return false;
  }
  /** Whether it has a place among the others. */
  get counts(): boolean {
    const { collapse = false } = this.spot;
    return !collapse || (this.visible && !(collapse === 'empty' && this.isEmpty));
  }

  /** Moves it to another place, or gives it another size. What is left out stays; `undefined` takes a rule away. */
  place(changes: SkinPlace): void {
    this.spot = said(merge(this.spot, changes, PLACE));
    this.#dressing = true;
    this.dress(changes);
    this.#dressing = false;
    // A grid that is given another width has other rows.
    if ('width' in changes || 'height' in changes) this.#told.clear();
    if (this.parent !== undefined) this.stand();
  }
  private dress(changes: SkinPlace): void {
    // One that is given as `undefined` goes back to what it is by itself.
    if ('anchor' in changes) [this.anchorOffsetX, this.anchorOffsetY] = changes.anchor ?? [0, 0];
    if ('scale' in changes) {
      const { scale = 1 } = changes;
      [this.scaleX, this.scaleY] = typeof scale === 'number' ? [scale, scale] : scale;
    }
    if ('rotation' in changes) this.rotation = changes.rotation ?? 0;
    if ('skew' in changes) [this.skewX, this.skewY] = changes.skew ?? [0, 0];
    if ('alpha' in changes) this.alpha = changes.alpha ?? 1;
    if ('visible' in changes) super.visible = changes.visible ?? true;
    if ('solid' in changes) this.solid = changes.solid === true;
  }
  /** Whether all of it takes touches, as large as it is, and not only what in it does. */
  get solid(): boolean {
    return this.#solid;
  }
  set solid(solid: boolean) {
    if (solid === this.#solid) return;
    this.#solid = this.touchEnabled = solid;
    const cover = ({ width, height }: SkinSize): void =>
      void (this.#solid && (this.hitArea = { x: 0, y: 0, width, height }));
    this.hitArea = undefined;
    cover(this.area);
    if (!this.#covers) this.onSize(cover);
    this.#covers = true;
  }
  #solid = false;
  /** Whether it follows its size with what takes the touches. */
  #covers = false;

  /** The size it would like: what its place says, else what its content needs. */
  wish(width = this.fixed('width'), height = this.fixed('height')): SkinSize {
    const { minWidth, maxWidth, minHeight, maxHeight } = this.spot;
    if (width === undefined || height === undefined) {
      let own = this.naturalSize(width === undefined ? undefined : within(width, minWidth, maxWidth));
      // What would be too wide is measured again as wide as it may be: words break into lines there.
      if (width === undefined && maxWidth !== undefined && own.width > maxWidth) own = this.naturalSize(maxWidth);
      width ??= own.width;
      height ??= own.height;
    }
    return { width: within(width, minWidth, maxWidth), height: within(height, minHeight, maxHeight) };
  }
  protected fixed(side: 'width' | 'height'): number | undefined {
    const value = this.spot[side];
    return typeof value === 'number' ? value : undefined;
  }
  protected naturalSize(room: number | undefined): SkinSize {
    let size = this.#told.get(room);
    if (size === undefined) {
      const { width, height } = this.measure(room);
      size = { width: Math.ceil(width), height: Math.ceil(height) };
    }
    // Those asked for last come last. The box around it asks for two or three before it places it.
    this.#told.delete(room);
    this.#told.set(room, size);
    if (this.#told.size > 4) this.#told.delete(this.#told.keys().next().value);
    return size;
  }
  /** Measures it again. Whether its content still needs what the box around it was told. */
  protected needsTheSame(): boolean {
    const told = [...this.#told];
    this.forget();
    return told.every(([room, { width, height }]) => {
      const now = this.naturalSize(room);
      return now.width === width && now.height === height;
    });
  }
  /** Gives it a size; a side without one is that of its content. */
  fit(width?: number, height?: number): void {
    const held = (width ?? this.fixed('width') ?? this.spot.maxWidth) !== undefined,
      { width: wide, height: high } = this.wish(width, height),
      changed = wide !== this.area.width || high !== this.area.height;
    this.#fitted = true;
    if (!changed && !this.stale && held === this.held) return;
    this.held = held;
    this.stale = false;
    if (changed) this.area = { width: wide, height: high };
    this.layOut();
    if (changed) for (const told of this.#sized) told(this.area);
  }
  /** Whether it is shown as it is, neither scaled nor turned. */
  get isPlain(): boolean {
    const { scaleX, scaleY, rotation, skewX, skewY } = this;
    return Math.abs(scaleX) === 1 && Math.abs(scaleY) === 1 && rotation === 0 && skewX === 0 && skewY === 0;
  }
  /**
   * The room it takes as it is scaled and turned, from its point. The point is that of `anchor`. An `anchorOffsetX` that
   * is written by itself moves the part aside for the time being, and no box goes by it: arranged again in the middle of
   * a motion, the part still ends where it belongs.
   */
  frame({ width, height }: SkinSize = this.area): { x: number; y: number; width: number; height: number } {
    const { scaleX, scaleY, rotation, skewX, skewY } = this,
      [across, down] = this.spot.anchor ?? [0, 0],
      left = -across * scaleX,
      top = -down * scaleY,
      wide = width * scaleX,
      high = height * scaleY;
    if (rotation === 0 && skewX === 0 && skewY === 0)
      return {
        x: Math.min(left, left + wide),
        y: Math.min(top, top + high),
        width: Math.abs(wide),
        height: Math.abs(high)
      };
    const [cosAcross, sinAcross] = turn(rotation + skewY),
      [cosDown, sinDown] = turn(rotation + skewX),
      xs = [left, left + wide].flatMap(x => [top, top + high].map(y => x * cosAcross - y * sinDown)),
      ys = [left, left + wide].flatMap(x => [top, top + high].map(y => x * sinAcross + y * cosDown)),
      x = Math.min(...xs),
      y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  }
  /** The size of its own with which it fills the room it is given, as it is scaled and turned. */
  private inside(
    width: number | undefined,
    height: number | undefined
  ): [width: number | undefined, height: number | undefined] {
    if (width === undefined && height === undefined) return [undefined, undefined];
    const { rotation, skewX, skewY } = this,
      [scaleX, scaleY] = [Math.abs(this.scaleX) || 1, Math.abs(this.scaleY) || 1];
    if (rotation === 0 && skewX === 0 && skewY === 0) return [width && width / scaleX, height && height / scaleY];
    // How far one unit of its width, and one of its height, reach across and down.
    const [wideAcross, wideDown] = turn(rotation + skewY).map(share => Math.abs(share) * scaleX) as [number, number],
      [highDown, highAcross] = turn(rotation + skewX).map(share => Math.abs(share) * scaleY) as [number, number];
    if (width !== undefined && height !== undefined) {
      const share = wideAcross * highDown - highAcross * wideDown,
        wide = (width * highDown - height * highAcross) / share,
        high = (height * wideAcross - width * wideDown) / share;
      if (wide >= 0 && high >= 0 && Number.isFinite(wide + high)) return [wide, high];
      return [width / Math.max(wideAcross, wideDown), height / Math.max(highAcross, highDown)];
    }
    // Of one side alone it follows with the side of its own that lies along it, as in Egret 5.
    const own = this.wish();
    if (width !== undefined)
      return [
        wideAcross >= highAcross ? Math.max(0, width - own.height * highAcross) / wideAcross : undefined,
        undefined
      ];
    return [undefined, highDown >= wideDown ? Math.max(0, height! - own.width * wideDown) / highDown : undefined];
  }
  /** `wish` in the units of the box around it. */
  wishIn(width?: number, height?: number): SkinSize {
    return this.wish(...this.inside(width, height));
  }
  /** `fit` in the units of the box around it. */
  fitIn(width?: number, height?: number): void {
    this.fit(...this.inside(width, height));
  }
  /** How far what it shows reaches from its corner: past its own size in a list that is scrolled. */
  get reach(): SkinSize {
    return this.area;
  }
  /** Whether it has been given a size. */
  get isPlaced(): boolean {
    return this.#fitted;
  }
  #fitted = false;
  /** Puts the corner of the room it takes at a point of the box around it. */
  moveTo(x: number, y: number): void {
    const frame = this.frame();
    super.x = x - frame.x;
    super.y = y - frame.y;
  }
  /** It stands elsewhere or shows something else now: it is placed once, and laid out again only for the latter. */
  protected renew(changes: SkinPlace, shows: boolean): void {
    if (shows) this.forget();
    if (PLACE.some(key => key in changes)) this.place(changes);
    else if (shows) this.stand();
  }
  /** What it shows has changed: measures it again, and has the boxes around it arranged where that changes them. */
  protected changed(): void {
    this.forget();
    this.stand();
  }
  /** Has it laid out again with all that it holds, as when the screen has other pixels. */
  layOutAgain(): void {
    this.forget();
  }
  /** Finds its size and its place again, with the box that holds it. */
  protected stand(): void {
    if (!this.#begun) return;
    const { parent } = this;
    if (parent instanceof SkinPart) parent.childChanged(this);
    else {
      this.fit();
      const { x = 0, y = 0 } = this.spot;
      super.x = x;
      super.y = y;
    }
  }
  /** Something in it wants another size or place. Parts that hold no parts have nothing to do. */
  protected childChanged(_child: SkinPart): void {}
  /** Forgets its size and how it was laid out. */
  protected forget(): void {
    this.#told.clear();
    this.stale = true;
  }

  /** Calls back whenever its size has changed. */
  onSize(callback: (size: SkinSize) => void): void {
    this.#sized.push(callback);
  }
  /** Keeps a clean-up until the part is disposed; the last one given is the first one called. */
  own(end: () => void): void {
    if (this.isDisposed) end();
    else this.#ends.push(end);
  }
  override dispose(): void {
    const { parent } = this;
    for (let end = this.#ends.pop(); end !== undefined; end = this.#ends.pop()) end();
    if (!this.isDisposed) endForeign(this);
    super.dispose();
    if (parent instanceof SkinPart && !parent.isDisposed) parent.childChanged(this);
  }
}
