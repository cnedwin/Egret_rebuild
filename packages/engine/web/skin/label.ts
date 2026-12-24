// SPDX-License-Identifier: Apache-2.0
// Words in a box: a size, an alignment, an outline, lines that break by themselves and stretches of another style.
import type { BrowserGameAtlasLabel } from '../game.js';
import { Sprite, createSharedMaterial2D } from '@egret/engine';
import { merge, SkinPart, type SkinPlace, type SkinPartOptions, type Shared, type SkinSize } from './part.js';
import { dropOf, fontOf, planText, widthOf, type Face, type Line, type Stretch, type SkinWordOptions } from './text.js';

/** What a label says, and how. */
export interface SkinLabelLook extends SkinWordOptions {
  /** Where lines stand in a box that is wider: `'left'` unless given. */
  readonly align?: 'left' | 'center' | 'right' | undefined;
  /** Where the words stand in a box that is higher: `'top'` unless given. */
  readonly verticalAlign?: 'top' | 'middle' | 'bottom' | undefined;
  /** How many lines are shown at most. */
  readonly maxLines?: number | undefined;
  /** A CSS font family list: that of the game unless given. */
  readonly fontFamily?: string | undefined;
  /** Called with the `link` of a stretch that is tapped. */
  readonly onLink?: ((link: string) => void) | undefined;
}
/** With what a label is made. */
export interface SkinLabelOptions extends SkinPartOptions, SkinLabelLook {}
const LOOK: readonly (keyof SkinLabelLook)[] = [
  ...(['text', 'size', 'color', 'bold', 'italic', 'stroke', 'strokeColor', 'underline'] as const),
  ...(['lineSpacing', 'wordWrap', 'align', 'verticalAlign', 'maxLines', 'fontFamily', 'onLink'] as const)
];
/** What a label says about its words, of options that also say where it stands. */
export const lookOf = (options: SkinLabelLook): SkinLabelLook => merge<SkinLabelLook>({}, options, LOOK);

/** Words that stand between two pixels, as while they move, are blended rather than jump. */
let smooth: ReturnType<typeof createSharedMaterial2D> | undefined;

type Plan = ReturnType<typeof planText>;
interface Placed {
  readonly part: Stretch;
  readonly x: number;
  readonly y: number;
  readonly line: Line;
  readonly font: string;
}
/** Words. They break into lines where something gives them a width. */
export class SkinLabel extends SkinPart {
  /** What it was told of its words. `set` changes it. */
  look: SkinLabelLook;
  /** Resolves when the words last given are drawn. */
  ready: Promise<void> = Promise.resolve();
  /** Its lines as they are written, and as a width breaks them. */
  #whole: Plan | undefined;
  #broken: { readonly room: number; readonly plan: Plan } | undefined;
  #shown: Placed[] = [];
  #drawn = '';
  #letters = Infinity;
  #drawing: Promise<void> = Promise.resolve();
  /** Whether a round is under way that looks for newer words before it ends. */
  #busy = false;
  #stale = false;
  readonly #made: BrowserGameAtlasLabel[] = [];
  readonly #zones: Sprite[] = [];

  constructor(shared: Shared, options: SkinLabelOptions) {
    super(shared);
    this.look = lookOf(options);
    this.sharedMaterial = smooth ??= createSharedMaterial2D({ filter: 'linear-srgb' });
    this.own(() => this.#made.forEach(one => one.dispose()));
    const again = (): void => this.show();
    shared.sharp.add(again);
    this.own(() => void shared.sharp.delete(again));
    this.begin(options);
  }
  protected override get isEmpty(): boolean {
    return this.text === '';
  }
  private get face(): Face {
    const { game, locale, measureText: measure, neverFirst } = this.shared;
    return { family: this.look.fontFamily ?? game.fontFamily, locale, measure, neverFirst };
  }
  /** The words. */
  get text(): SkinLabelLook['text'] {
    return this.look.text ?? '';
  }
  set text(text: SkinLabelLook['text']) {
    this.set({ text });
  }
  /** The colour of the words, as `0xRRGGBB`. Runs with a colour of their own keep it. */
  get color(): number {
    return this.look.color ?? 0xffffff;
  }
  set color(color: number) {
    this.set({ color });
  }
  /** The height of a line in stage units. Runs with a size of their own keep it. */
  get size(): number {
    return this.look.size ?? 30;
  }
  set size(size: number) {
    this.set({ size });
  }
  /** Changes words, look or place; what is left out stays. */
  set(changes: SkinLabelLook & SkinPlace): void {
    const before = this.look;
    this.look = merge(before, changes, LOOK);
    if (this.look !== before) this.#whole = this.#broken = undefined;
    this.renew(changes, this.look !== before);
  }
  /** Shows only so many characters, for words that appear one by one; without a number, all of them. */
  reveal(letters = Infinity): void {
    this.#letters = letters;
    this.limit();
  }

  /** The lines that are shown: in no room at all they are as they are written. */
  private planIn(room?: number): Plan {
    this.#whole ??= this.plan();
    if (!room || this.#whole.width <= room) return this.#whole;
    if (this.#broken?.room !== room) this.#broken = { room, plan: this.plan(room) };
    return this.#broken.plan;
  }
  private plan(room?: number): Plan {
    const plan = planText(this.look, this.face, room),
      lines = plan.lines.slice(0, this.look.maxLines),
      last = lines.at(-1);
    return last === undefined || lines.length === plan.lines.length
      ? plan
      : { lines, width: Math.max(...lines.map(line => line.width)), height: last.y + last.height };
  }
  protected override measure(room: number | undefined): SkinSize {
    const { width, height } = this.planIn(room);
    return { width, height };
  }
  protected override layOut(): void {
    const next = this.placed(),
      { family, locale } = this.face,
      key = JSON.stringify([next.map(({ part: { text, style } }) => [text, style]), family, locale]);
    if (key === this.#drawn && !this.#busy) {
      this.#shown = next;
      this.show();
      return;
    }
    this.#drawn = key;
    this.ready = this.redraw();
    this.ready.catch(error => this.shared.onError(error));
  }
  /** The stretches that the box holds, with where each begins. */
  private placed(): Placed[] {
    const plan = this.planIn(this.held ? this.area.width : undefined),
      { align, verticalAlign } = this.look,
      { width, height } = this.area,
      free = Math.max(0, height - plan.height),
      top = verticalAlign === 'middle' ? Math.round(free / 2) : verticalAlign === 'bottom' ? Math.round(free) : 0;
    return plan.lines.flatMap((line, index) => {
      if (index > 0 && line.y + line.height / 2 > height) return [];
      const gap = align === 'center' ? (width - line.width) / 2 : align === 'right' ? width - line.width : 0;
      return line.parts.map(part => ({
        part,
        x: Math.round(gap) + part.x,
        y: top + line.y,
        line,
        font: fontOf(part.style, this.face)
      }));
    });
  }
  private redraw(): Promise<void> {
    if (this.#busy) this.#stale = true;
    else this.#drawing = this.draw();
    return this.#drawing;
  }
  /** Draws the stretches one round at a time: words given meanwhile are drawn in the next round. */
  private async draw(): Promise<void> {
    this.#busy = true;
    try {
      do {
        this.#stale = false;
        await this.drawRound();
      } while (this.#stale && !this.isDisposed);
    } finally {
      // At once with the last look for newer words: some that came between the two would wait for ever.
      this.#busy = false;
    }
  }
  private async drawRound(): Promise<void> {
    const { browser } = this.shared.game,
      made = this.#made,
      next = this.placed(),
      { family: fontFamily, locale } = this.face;
    const drawn = await Promise.allSettled(
      next.map(async ({ part: { text, style } }, i) => {
        const look = {
          ...{
            text,
            fontFamily,
            locale,
            fontSize: style.size,
            fontWeight: style.bold ? 700 : 400,
            italic: style.italic
          },
          ...{ color: style.color, strokeWidth: style.stroke, strokeColor: style.strokeColor }
        };
        if (made[i]) made[i].set(look);
        else {
          const one = await browser.createAtlasLabel(look);
          if (this.isDisposed) return one.dispose();
          made[i] = one;
        }
        await made[i].ready;
      })
    );
    if (this.isDisposed) return;
    const failed = drawn.find(one => one.status === 'rejected');
    // What became of words that are not wanted any more does not matter.
    if (failed !== undefined && !this.#stale) throw failed.reason;
    if (failed !== undefined) return;
    // The box may have changed while the words were drawn.
    this.#shown = this.#stale ? next : this.placed();
    this.show();
  }
  /** Puts each drawn stretch where a canvas would have written it, on whole pixels of the screen. */
  private show(): void {
    const { game } = this.shared,
      { face } = this,
      made = this.#made;
    if (made.length < this.#shown.length) return;
    for (const extra of made.splice(this.#shown.length)) extra.dispose();
    for (const zone of this.#zones.splice(0)) zone.dispose();
    const { density } = this.shared;
    this.#shown.forEach(({ part: { text, style, width, at }, x, y, line, font }, i) => {
      const { display } = made[i]!,
        baseline = y + line.height - style.size / 2 + dropOf(font, face, style.size);
      display.x = Math.round(x * density) / density;
      display.y = (Math.round(baseline * density) - Math.round(style.size * density)) / density;
      if (display.parent !== this) this.addChild(display);
      if (style.link === undefined) return;
      const zone = this.addChild(new Sprite());
      zone.name = text;
      zone.hitArea = { x, y, width, height: line.height };
      zone.touchEnabled = true;
      zone.on(game.browser.pointer!.events.tap, () => {
        try {
          if (this.#letters > at) this.look.onLink?.(style.link!);
        } catch (error) {
          this.shared.onError(error);
        }
      });
      this.#zones.push(zone);
    });
    this.limit();
  }
  /** Hides what comes after the first letters, and underlines the rest. */
  private limit(): void {
    this.graphics.clear();
    this.#shown.forEach(({ part: { text, at, style, width }, x, y, line, font }, i) => {
      const display = this.#made[i]?.display;
      if (display === undefined) return;
      const { size } = style,
        whole = this.#letters >= at + text.length,
        reach = whole ? width : widthOf(text.slice(0, Math.max(0, this.#letters - at)), font, this.face);
      display.visible = reach > 0;
      display.clipRect = whole ? undefined : { x: -size, y: -size, width: size + reach, height: size * 4 };
      if (style.underline && reach > 0)
        this.graphics
          .beginFill(style.color)
          .drawRect(x, y + line.height - 1, reach, 2)
          .endFill();
    });
  }
}
