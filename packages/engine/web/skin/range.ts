// SPDX-License-Identifier: Apache-2.0
// A bar that shows how much there is, and a slider that is dragged.
import type { PointerContact, PointerSession } from '@egret/engine/input';
import { SkinBox, type SkinBoxOptions } from './box.js';
import type { Skin } from './button.js';
import type { SkinLayout } from './layout.js';
import { run, type Move } from './moves.js';
import { merge, type SkinPart, type SkinPlace } from './part.js';
import { keep, takesTaps } from './touch.js';
import type { SkinUi } from './ui.js';

/** The numbers of a bar or a slider. */
export interface SkinRangeLook {
  /** The least it can be: 0 unless given. */
  readonly min?: number | undefined;
  /** The most it can be: 100 for a bar and 10 for a slider unless given. */
  readonly max?: number | undefined;
  /** What it is: the least unless given. It is kept between the two, on a step. */
  readonly value?: number | undefined;
  /** How far apart its values are, or 0 for any value at all: 1 unless given, and 0 in a range that is no longer than that. */
  readonly step?: number | undefined;
}
/** The value of a step that is nearest to one. The last step is shorter where the range does not divide into steps. */
function near(value: number, min: number, max: number, step = max - min > 1 ? 1 : 0): number {
  const inside = Math.min(max, Math.max(min, value));
  if (step <= 0) return inside;
  const low = Math.floor((inside - min) / step + 1e-9) * step,
    high = Math.min(max - min, low + step),
    digits = Math.max(...[step, min, max].map(one => (String(one).split('.')[1] ?? '').length));
  return Number((min + (inside - min - low >= (high - low) / 2 ? high : low)).toFixed(digits));
}

/** What a skin gives a bar. */
export interface SkinBarParts {
  /** What is seen as far as the bar is full. */
  readonly fill?: SkinPart | undefined;
  /** Shows the value in words. */
  readonly label?: (SkinPart & { set(changes: { text: string | number }): void }) | undefined;
}
/** How a bar shows its value. */
export interface SkinBarLook extends SkinRangeLook {
  /** The end that is full first: `'left'` unless given. */
  readonly from?: 'left' | 'right' | 'top' | 'bottom' | undefined;
  /** How long it takes to run from one end to the other: 0.5 unless given, 0 to jump. */
  readonly seconds?: number | undefined;
  /** What its skin shows as `label`: the value and the most, as `30 / 100`, unless given. */
  readonly words?: ((value: number, max: number) => string) | undefined;
}
/** With what a bar is made. */
export interface SkinBarOptions extends SkinBoxOptions, SkinBarLook {
  /** How it looks: as the `skins` of the interface say unless given. */
  readonly skin?: Skin<SkinBarParts> | undefined;
}
const BAR: readonly (keyof SkinBarLook)[] = ['min', 'max', 'value', 'step', 'from', 'seconds', 'words'];

/** Shows how much there is of something. */
export class SkinBar extends SkinBox {
  /** The parts that its skin gave, by their names. */
  parts: SkinBarParts = {};
  protected readonly ui: SkinUi;
  #look: SkinBarLook = {};
  #value = 0;
  #shown = 0;
  #run: Move | undefined;

  constructor(ui: SkinUi, options: SkinBarOptions) {
    super(ui, options, false);
    this.ui = ui;
    this.#look = merge(this.#look, options, BAR);
    this.#value = this.#shown = this.near(options.value ?? this.min);
    this.parts = ui.dress(this, options.skin ?? ui.skins.bar);
    this.parts.fill?.onSize(() => this.draw());
    this.draw();
    this.begin(options);
  }
  private near(value: number): number {
    return near(value, this.min, this.max, this.#look.step);
  }
  /** The least it can be. */
  get min(): number {
    return this.#look.min ?? 0;
  }
  /** The most it can be. */
  get max(): number {
    return this.#look.max ?? 100;
  }
  /** What it is. It runs to another value from what it shows. */
  get value(): number {
    return this.#value;
  }
  set value(value: number) {
    this.set({ value });
  }
  /** What it shows while it runs to its value. */
  get shown(): number {
    return this.#shown;
  }
  /** What it says of its value, if it was told. */
  get words(): SkinBarLook['words'] {
    return this.#look.words;
  }
  /** Changes its value, how it shows it, or its place; what is left out stays. */
  override set(changes: SkinBarLook & SkinPlace & SkinLayout): void {
    super.set(changes);
    this.#look = merge(this.#look, changes, BAR);
    const value = this.near(changes.value ?? this.#value),
      { min, max } = this,
      { seconds = 0.5 } = this.#look;
    this.#shown = this.near(this.#shown);
    if (value !== this.#value || this.#run === undefined) {
      this.#run?.stop();
      this.#run = undefined;
      this.#value = value;
      const from = this.#shown,
        time = max > min ? (seconds * Math.abs(value - from)) / (max - min) : 0;
      if (time > 0 && this.isShown)
        this.#run = run(
          this,
          time,
          'sineInOut',
          share => {
            this.#shown = this.near(from + (value - from) * share);
            this.draw();
          },
          () => void (this.#run = undefined)
        );
      else this.#shown = value;
    }
    this.draw();
  }
  private draw(): void {
    const { fill, label } = this.parts,
      { from = 'left', words = (value, max) => `${value} / ${max}` } = this.#look;
    if (fill !== undefined) {
      const { width, height } = fill.area,
        share = this.max > 0 ? Math.max(0, this.#shown / this.max) : 0,
        wide = Math.round(share * width),
        high = Math.round(share * height);
      fill.clipRect =
        from === 'left'
          ? { x: 0, y: 0, width: wide, height }
          : from === 'right'
            ? { x: width - wide, y: 0, width: wide, height }
            : from === 'top'
              ? { x: 0, y: 0, width, height: high }
              : { x: 0, y: height - high, width, height: high };
    }
    if (label === undefined) return;
    const text = this.ui.call(words, this.#shown, this.max);
    if (text !== undefined) label.set({ text });
  }
}

/** What a skin gives a slider. */
export interface SkinSliderParts {
  /** What the thumb runs along; the thumb slides to where it is pressed. */
  readonly track?: SkinPart | undefined;
  /** What a finger drags. */
  readonly thumb?: SkinPart | undefined;
  /** What is seen between the start and the thumb. */
  readonly fill?: SkinPart | undefined;
}
/** The numbers of a slider and whether it can be dragged. */
export interface SkinSliderLook extends SkinRangeLook {
  /** Whether it can be dragged. True unless given. */
  readonly enabled?: boolean | undefined;
  /** How long the thumb takes from one end to the other when the track is pressed: 0.3 unless given, 0 to jump. */
  readonly seconds?: number | undefined;
}
/** With what a slider is made. */
export interface SkinSliderOptions extends SkinBoxOptions, SkinSliderLook {
  /** How it looks: as the `skins` of the interface say unless given. */
  readonly skin?: Skin<SkinSliderParts> | undefined;
  /** Whether it stands. Its value then grows upwards. */
  readonly vertical?: boolean | undefined;
  /** Called when a finger takes the thumb, or presses the track. */
  readonly onStart?: (() => void) | undefined;
  /** Called with each value while the thumb is dragged, and once it has slid to where the track was pressed. */
  readonly onChange?: ((value: number) => void) | undefined;
  /** Called when the finger is lifted, or the thumb has slid to where the track was pressed. */
  readonly onEnd?: ((value: number) => void) | undefined;
}
const SLIDER: readonly (keyof SkinSliderLook)[] = ['min', 'max', 'value', 'step', 'enabled', 'seconds'];

/** Sets a number with a thumb that is dragged. */
export class SkinSlider extends SkinBox {
  /** Called when a finger takes the thumb, or presses the track. */
  onStart: (() => void) | undefined;
  /** Called with each value while the thumb is dragged, and once it has slid to where the track was pressed. */
  onChange: ((value: number) => void) | undefined;
  /** Called when the finger is lifted, or the thumb has slid to where the track was pressed. */
  onEnd: ((value: number) => void) | undefined;
  /** The parts that its skin gave, by their names. */
  parts: SkinSliderParts = {};
  /** Whether it stands. Its value then grows upwards. */
  readonly vertical: boolean;
  protected readonly ui: SkinUi;
  #look: SkinSliderLook = {};
  #value = 0;
  /** Where the thumb is shown, from 0 to 1. */
  #share = 0;
  #finger: PointerSession | undefined;
  #run: Move | undefined;

  constructor(ui: SkinUi, options: SkinSliderOptions) {
    super(ui, options, false);
    this.ui = ui;
    this.vertical = options.vertical === true;
    this.onStart = options.onStart;
    this.onChange = options.onChange;
    this.onEnd = options.onEnd;
    this.#look = merge(this.#look, options, SLIDER);
    this.#value = this.near(options.value ?? this.min);
    this.#share = this.shareOf(this.#value);
    this.parts = ui.dress(this, options.skin ?? ui.skins.slider);
    this.parts.track?.onSize(() => this.draw());
    this.parts.thumb?.onSize(() => this.draw());
    this.onSize(() => this.draw());
    this.listen();
    this.draw();
    this.begin(options);
  }
  private near(value: number): number {
    return near(value, this.min, this.max, this.#look.step);
  }
  private shareOf(value: number): number {
    return this.max > this.min ? (value - this.min) / (this.max - this.min) : 0;
  }
  /** The least it can be. */
  get min(): number {
    return this.#look.min ?? 0;
  }
  /** The most it can be. */
  get max(): number {
    return this.#look.max ?? 10;
  }
  /** What it is. Setting it calls nothing back. */
  get value(): number {
    return this.#value;
  }
  set value(value: number) {
    this.set({ value });
  }
  /** Whether it can be dragged. */
  get enabled(): boolean {
    return this.#look.enabled !== false;
  }
  set enabled(enabled: boolean) {
    this.set({ enabled });
  }
  /** Whether a finger drags the thumb. */
  get dragging(): boolean {
    return this.#finger !== undefined;
  }
  /** Changes its numbers, whether it can be dragged, or its place; what is left out stays. */
  override set(changes: SkinSliderLook & SkinPlace & SkinLayout): void {
    super.set(changes);
    this.#look = merge(this.#look, changes, SLIDER);
    this.#run?.stop();
    this.#run = undefined;
    this.#value = this.near(changes.value ?? this.#value);
    this.#share = this.shareOf(this.#value);
    this.draw();
  }
  /** Where the thumb begins and how far it goes, along the slider. */
  private rail(): { readonly start: number; readonly way: number; readonly size: number } {
    const { track, thumb } = this.parts,
      key = this.vertical ? 'height' : 'width',
      size = thumb?.area[key] ?? 0;
    return track === undefined
      ? { start: 0, way: Math.max(0, this.area[key] - size), size }
      : { start: this.vertical ? track.y : track.x, way: Math.max(0, track.area[key] - size), size };
  }
  private listen(): void {
    const input = this.ui.game.browser.pointer!,
      along = (at: PointerContact): number => this.globalToLocal(at.globalX, at.globalY)[this.vertical ? 'y' : 'x'],
      on = (part: SkinPart, at: PointerContact): boolean => {
        const { x, y } = part.globalToLocal(at.globalX, at.globalY);
        return x >= 0 && y >= 0 && x < part.area.width && y < part.area.height;
      },
      // The value whose thumb begins at a place.
      valueAt = (at: number): number => {
        const { start, way } = this.rail(),
          share = way > 0 ? Math.min(1, Math.max(0, (at - start) / way)) : 0;
        return this.near(this.min + (this.vertical ? 1 - share : share) * (this.max - this.min));
      };
    let beside = 0;
    this.touchChildren = false;
    this.touchEnabled = true;
    takesTaps(this);
    this.on(input.events.begin, ({ payload }) => {
      const { track, thumb } = this.parts;
      if (!this.enabled || thumb === undefined || this.#finger !== undefined) return;
      const onThumb = on(thumb, payload);
      if (!onThumb && (track === undefined || !on(track, payload))) return;
      // An area that scrolls leaves it this touch.
      keep(payload.session);
      this.arrive();
      const at = along(payload);
      if (onThumb) {
        beside = at - (this.vertical ? thumb.y : thumb.x);
        this.#finger = payload.session;
        input.capture(payload.session, this);
        this.ui.call(this.onStart);
      } else this.slide(valueAt(at - this.rail().size / 2));
    });
    this.on(input.events.move, ({ payload }) => {
      if (this.#finger === payload.session) this.tell(valueAt(along(payload) - beside));
    });
    this.own(
      input.observe(({ kind, contact }) => {
        if ((kind !== 'end' && kind !== 'cancel') || this.#finger !== contact.session) return;
        this.#finger = undefined;
        this.ui.call(this.onEnd, this.#value);
      })
    );
  }
  /** Takes a value that a finger gave. */
  private tell(value: number): void {
    if (value === this.#value) return;
    this.#value = value;
    this.#share = this.shareOf(value);
    this.draw();
    this.ui.call(this.onChange, value);
  }
  /** Moves the thumb to a value, which the slider has once the thumb is there. */
  private slide(value: number): void {
    if (value === this.#value) return;
    const { seconds = 0.3 } = this.#look,
      from = this.#share,
      to = this.shareOf(value),
      time = seconds * Math.abs(to - from);
    this.ui.call(this.onStart);
    if (time <= 0) {
      this.tell(value);
      return this.ui.call(this.onEnd, value);
    }
    this.#run = run(
      this,
      time,
      'sineInOut',
      share => {
        this.#share = from + (to - from) * share;
        this.draw();
      },
      () => this.arrive()
    );
  }
  /** The thumb has slid to its value, or is stopped on the way: the slider has the value where it is. */
  private arrive(): void {
    if (this.#run === undefined) return;
    this.#run.stop();
    this.#run = undefined;
    this.tell(this.near(this.min + this.#share * (this.max - this.min)));
    this.#share = this.shareOf(this.#value);
    this.draw();
    this.ui.call(this.onEnd, this.#value);
  }
  private draw(): void {
    const { thumb, fill } = this.parts,
      { width, height } = this.area;
    if (thumb === undefined) return;
    const { start, way, size } = this.rail();
    if (this.vertical) {
      const at = Math.round((1 - this.#share) * way);
      thumb.place({ y: start + at });
      fill?.place({ y: start + at + size, height: Math.round(this.#share * way) });
      this.hitArea = {
        x: Math.min(0, thumb.x),
        y: Math.min(0, start),
        width: Math.max(width, thumb.area.width),
        height: Math.max(height, way + size)
      };
    } else {
      const at = Math.round(this.#share * way);
      thumb.place({ x: start + at });
      fill?.place({ x: start, width: at });
      this.hitArea = {
        x: Math.min(0, start),
        y: Math.min(0, thumb.y),
        width: Math.max(width, way + size),
        height: Math.max(height, thumb.area.height)
      };
    }
  }
}
