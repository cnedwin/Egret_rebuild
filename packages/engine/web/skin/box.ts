// SPDX-License-Identifier: Apache-2.0
// A box places what is in it: by its edges and its middle, in a row, a column or a grid. A box that is given no size is
// as large as what it holds.
import type { DisplayObject, Sprite } from '@egret/engine';
import { edgesOf, measureLayout, placeLayout, type SkinLayout, type Things } from './layout.js';
import {
  endForeign,
  lengthIn,
  merge,
  SkinPart,
  said,
  within,
  type SkinLength,
  type SkinPartOptions,
  type SkinPlace,
  type Shared,
  type SkinSize
} from './part.js';

/** The size that a skin gives a box whose own place says none: in all, at least, or at most. */
export interface SkinNatural {
  /** Its width, whatever it holds. */
  readonly width?: number | undefined;
  /** Its height, whatever it holds. */
  readonly height?: number | undefined;
  /** The least width that what it holds may give it. */
  readonly minWidth?: number | undefined;
  /** The least height that what it holds may give it. */
  readonly minHeight?: number | undefined;
  /** The most width that what it holds may give it. */
  readonly maxWidth?: number | undefined;
  /** The most height that what it holds may give it. */
  readonly maxHeight?: number | undefined;
}
/** With what a box is made. */
export interface SkinBoxOptions extends SkinPartOptions, SkinLayout {
  /** Hides what reaches over its edges. */
  readonly clip?: boolean | undefined;
}
const LAYOUT: readonly (keyof SkinLayout)[] = [
    'layout',
    'gap',
    'rowGap',
    'padding',
    'align',
    'justify',
    'columns',
    'rows',
    'down',
    'cell',
    'spread',
    'spreadRows'
  ],
  shareOf = (length: unknown): number | undefined =>
    typeof length === 'string' ? Number.parseFloat(length) : undefined,
  number = (value: unknown): number => (typeof value === 'number' ? value : 0);
/** The length that a part gets in the room of its box: between two edges, or a share. None where it has its own. */
function givenBy(
  near: SkinLength | undefined,
  far: SkinLength | undefined,
  length: SkinLength | undefined,
  room: number
): number | undefined {
  if (near !== undefined && far !== undefined) return Math.max(0, room - lengthIn(near, room) - lengthIn(far, room));
  const asked = shareOf(length);
  return asked === undefined ? undefined : Math.round((room * Math.min(100, asked)) / 100);
}

/** What options say of a layout, among what else they say. */
export const layoutOf = (options: SkinLayout): SkinLayout => merge<SkinLayout>({}, options, LAYOUT);

/** A part that holds others and places them. */
export class SkinBox extends SkinPart {
  /** How it places what it holds, as it was told. */
  layout: SkinLayout = {};
  /** Whether what reaches over its edges is hidden. */
  readonly clip: boolean;
  /** While many changes are made in it, and while it is laid out. */
  #holding = 0;
  #laying = false;
  #natural: SkinNatural = {};

  /** A control passes false and calls `begin` when it wears its skin, so that everything is placed once. */
  constructor(shared: Shared, options: SkinBoxOptions, begins = true) {
    super(shared);
    this.clip = options.clip === true;
    this.layout = layoutOf(options);
    if (begins) this.begin(options);
  }
  private holds(loose: boolean): readonly SkinPart[] {
    const parts: SkinPart[] = [];
    for (let i = 0; i < this.numChildren; i++) {
      const child = this.getChildAt(i);
      if (child instanceof SkinPart && child.counts && (child.spot.loose === true) === loose) parts.push(child);
    }
    return parts;
  }
  /** What it holds that takes room, in its order. */
  protected get placed(): readonly SkinPart[] {
    return this.holds(false);
  }
  /** Those that stand where they are put, whatever its layout. */
  protected get loose(): readonly SkinPart[] {
    return this.holds(true);
  }
  /** Says how large the box is where its place does not. A skin does this for the control that wears it. */
  natural(size: SkinNatural, afresh = false): void {
    this.#natural = afresh ? size : { ...this.#natural, ...size };
    this.changed();
  }
  /** What it says of its size by itself, whatever it holds. */
  get ownSize(): Partial<SkinSize> {
    const { width = this.fixed('width'), height = this.fixed('height') } = this.#natural;
    return said({ width, height });
  }
  /** Changes its place, or how it places what it holds; what is left out stays. */
  set(changes: SkinPlace & SkinLayout): void {
    const before = this.layout;
    this.layout = merge(before, changes, LAYOUT);
    this.renew(changes, this.layout !== before);
  }
  /** Changes how it places what it holds, or places it again. */
  arrange(changes: SkinLayout = {}): void {
    this.layout = merge(this.layout, changes, LAYOUT);
    this.changed();
  }
  /** Makes many changes and places everything once, at the end. */
  together<T>(work: () => T): T {
    this.#holding++;
    try {
      return work();
    } finally {
      if (--this.#holding === 0 && !this.isDisposed) this.changed();
    }
  }
  /** Ends everything in it. */
  clear(): void {
    this.together(() => {
      endForeign(this);
      for (let i = this.numChildren - 1; i >= 0; i--) this.getChildAt(i).dispose();
    });
  }
  override addChild<T extends DisplayObject>(child: T): T {
    const before = child.parent;
    super.addChild(child);
    this.moved(child, before);
    return child;
  }
  override addChildAt<T extends DisplayObject>(child: T, index: number): T {
    const before = child.parent;
    super.addChildAt(child, index);
    this.moved(child, before);
    return child;
  }
  override removeChild<T extends DisplayObject>(child: T): T {
    super.removeChild(child);
    this.moved(child, undefined);
    return child;
  }
  override removeChildren(): void {
    super.removeChildren();
    this.changed();
  }
  override setChildIndex(child: DisplayObject, index: number): void {
    super.setChildIndex(child, index);
    this.moved(child, undefined);
  }
  private moved(child: DisplayObject, before: DisplayObject | undefined): void {
    if (!(child instanceof SkinPart)) return;
    this.childChanged(child);
    if (before instanceof SkinBox && before !== this) before.childChanged(child);
  }
  /** One that waits for the box around it goes on waiting: a small change later on does not say that all is laid out. */
  protected override needsTheSame(): boolean {
    const waits = this.stale && !this.#laying;
    return super.needsTheSame() && !waits;
  }
  protected override childChanged(child: SkinPart): void {
    if (this.#holding > 0 || !this.hasBegun) return this.forget();
    // It may be waiting for the box around it, which makes many changes at once and then has all of them laid out.
    const waits = this.stale;
    // Where its own size stays, nothing around it changes, and what stands by itself does not move the others.
    if (!this.needsTheSame() || !this.isPlaced) this.stand();
    else if (!this.#laying && !waits) {
      this.stale = false;
      if (this.layout.layout === undefined) this.placeOne(child);
      else this.layOut();
    }
  }
  /** Places a part that changed, or was put in or taken out, while the others stay. */
  protected placeOne(part: SkinPart): void {
    if (part.parent === this && part.counts) this.freely(part);
  }
  override layOutAgain(): void {
    super.layOutAgain();
    // What is hidden now may be shown later.
    for (let i = 0; i < this.numChildren; i++) {
      const child = this.getChildAt(i);
      if (child instanceof SkinPart) child.layOutAgain();
    }
  }

  /** The things that it places, as numbers. */
  private get things(): Things {
    const parts = this.placed;
    return {
      count: parts.length,
      size: (index, width, height) => {
        const part = parts[index]!;
        return part.frame(part.wishIn(width, height));
      },
      share: index => {
        const { width, height } = parts[index]!.spot;
        return { width: shareOf(width), height: shareOf(height) };
      }
    };
  }
  protected override measure(room: number | undefined): SkinSize {
    const { width, height, minWidth = 0, minHeight = 0, maxWidth = Infinity, maxHeight = Infinity } = this.#natural;
    if (width !== undefined && height !== undefined) return { width, height };
    const held = room ?? width;
    let own = this.contentSize(held);
    if (held === undefined && own.width > maxWidth) own = this.contentSize(maxWidth);
    return {
      width: width ?? within(own.width, minWidth, maxWidth),
      height: height ?? within(own.height, minHeight, maxHeight)
    };
  }
  /** The size that what it holds needs: in a width, the height that it needs there. */
  protected contentSize(room: number | undefined): SkinSize {
    if (this.layout.layout !== undefined)
      return measureLayout(this.layout, this.things, { width: room, height: this.fixed('height') });
    let width = 0,
      height = 0;
    const reach = (near: unknown, far: unknown, middle: unknown, at: number): number => {
      if (near !== undefined && far !== undefined) return number(near) + number(far);
      if (middle !== undefined) return Math.abs(number(middle)) * 2;
      return near !== undefined || far !== undefined ? number(near) + number(far) : at;
    };
    for (const part of this.placed) {
      const { spot } = part,
        frame = part.frame(
          part.wishIn(room === undefined ? undefined : givenBy(spot.left, spot.right, spot.width, room))
        );
      width = Math.max(
        width,
        Math.ceil(reach(spot.left, spot.right, spot.centerX, (spot.x ?? 0) + frame.x) + frame.width)
      );
      height = Math.max(
        height,
        Math.ceil(reach(spot.top, spot.bottom, spot.centerY, (spot.y ?? 0) + frame.y) + frame.height)
      );
    }
    return { width: room ?? width, height };
  }
  /** How far the parts in it reach, with the space after them. */
  protected extent(): SkinSize {
    const { right, bottom } = edgesOf(this.layout);
    let width = 0,
      height = 0;
    for (const part of this.placed) {
      const frame = part.frame(part.reach);
      width = Math.max(width, part.x + frame.x + frame.width);
      height = Math.max(height, part.y + frame.y + frame.height);
    }
    return this.placed.length === 0
      ? { width: 0, height: 0 }
      : { width: Math.ceil(width + right), height: Math.ceil(height + bottom) };
  }
  protected override layOut(): void {
    // While changes are made in it, or a layout is on, it waits until that is over.
    if (this.#holding > 0 || this.#laying) {
      this.stale = true;
      return;
    }
    this.#laying = true;
    try {
      // What is placed may want another size then, as a row does whose item says so, and that moves what stood already.
      for (let round = 0; round === 0 || (this.stale && round < 4); round++) {
        this.stale = false;
        this.placeAll();
      }
      this.stale = false;
    } finally {
      this.#laying = false;
    }
  }
  protected placeAll(): void {
    const { width, height } = this.area;
    if (this.clip) this.clipRect = { x: 0, y: 0, width, height };
    for (const part of this.loose) this.freely(part);
    const parts = this.placed;
    if (this.layout.layout === undefined) for (const part of parts) this.freely(part);
    else
      placeLayout(this.layout, this.things, this.area).forEach((spot, index) => {
        const part = parts[index]!;
        part.fitIn(spot.wide, spot.high);
        part.moveTo(spot.x, spot.y);
      });
  }
  /** Places a part by its own edges, its middle or its point. */
  protected freely(part: SkinPart): void {
    const { spot } = part,
      { width, height } = this.area,
      left = lengthIn(spot.left, width),
      right = lengthIn(spot.right, width),
      top = lengthIn(spot.top, height),
      bottom = lengthIn(spot.bottom, height),
      centerX = lengthIn(spot.centerX, width / 2),
      centerY = lengthIn(spot.centerY, height / 2);
    part.fitIn(givenBy(spot.left, spot.right, spot.width, width), givenBy(spot.top, spot.bottom, spot.height, height));
    const frame = part.frame(),
      // Words are sharp on whole units. What is scaled or turned has no use for them, and would tremble as it grows or spins.
      whole = part.isPlain ? Math.round : (value: number): number => value,
      at = (
        near: number | undefined,
        far: number | undefined,
        middle: number | undefined,
        own: number,
        extent: number,
        room: number
      ): number =>
        middle !== undefined
          ? whole((room - extent) / 2 + middle)
          : (near ?? (far === undefined ? own : room - extent - far));
    part.moveTo(
      at(left, right, centerX, (spot.x ?? 0) + frame.x, frame.width, width),
      at(top, bottom, centerY, (spot.y ?? 0) + frame.y, frame.height, height)
    );
  }
}

/** With what a box as large as the window is made. */
export interface SkinScreenOptions extends Partial<SkinBoxOptions> {
  /** The layer it is put on: `game.ui` unless given. */
  readonly layer?: Sprite | undefined;
  /** What it covers: all of the window unless given, or `'safe'` for the part that no notch or home bar covers. */
  readonly area?: 'screen' | 'safe' | undefined;
}
/** A box that is as large as the window and changes with it. */
export function windowBox(shared: Shared, layer: Sprite, options: SkinScreenOptions = {}): SkinBox {
  const { game } = shared,
    fill = () => {
      const { x, y, width, height } = game[options.area ?? 'screen'];
      if (layer === game.ui) return { x, y, width, height };
      // The layer may stand elsewhere, as a box does that is as large as the window itself.
      const at = (right: number, below: number) => {
          const { x, y } = game.ui.localToGlobal(right, below);
          return layer.globalToLocal(x, y);
        },
        from = at(x, y),
        to = at(x + width, y + height);
      return { ...from, width: to.x - from.x, height: to.y - from.y };
    },
    made = new SkinBox(shared, { ...options, in: layer, ...fill() });
  made.own(
    game.browser.onScreenChange(() => {
      // Words stand on whole pixels of the screen, which may be others now.
      made.layOutAgain();
      made.place(fill());
    })
  );
  return made;
}
