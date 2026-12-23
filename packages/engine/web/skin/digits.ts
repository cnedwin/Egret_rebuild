// SPDX-License-Identifier: Apache-2.0
// Words in a bitmap font, in a box.
import { createBitmapText } from '@egret/engine/bitmapfont';
import type { BitmapFont, BitmapText } from '@egret/engine/bitmapfont';
import { merge, SkinPart, type SkinPartOptions, type SkinPlace, type SkinSize } from './part.js';
import type { SkinUi } from './ui.js';
import { material } from './picture.js';

/** What digits show, and how. */
export interface SkinDigitsLook {
  /** What it shows, in the characters that the font has. */
  readonly text?: string | number | undefined;
  /** The name of the font. */
  readonly font?: string | undefined;
  /** How much farther characters stand apart. */
  readonly letterSpacing?: number | undefined;
  /** How much farther lines stand apart. */
  readonly lineSpacing?: number | undefined;
  /** Where lines stand in a box that is wider: `'left'` unless given. */
  readonly align?: 'left' | 'center' | 'right' | undefined;
  /** Where the words stand in a box that is higher: `'top'` unless given. */
  readonly verticalAlign?: 'top' | 'middle' | 'bottom' | undefined;
  /** A colour that the characters are multiplied by. */
  readonly tint?: number | undefined;
}
/** With what digits are made. */
export interface SkinDigitsOptions extends SkinPartOptions, SkinDigitsLook {}
const LOOK: readonly (keyof SkinDigitsLook)[] = [
  'text',
  'font',
  'letterSpacing',
  'lineSpacing',
  'align',
  'verticalAlign',
  'tint'
];

/** Words in a bitmap font, whose characters are pictures. */
export class SkinDigits extends SkinPart {
  /** What it was told to show. `set` changes it. */
  look: SkinDigitsLook = {};
  /** Resolves when the font last given is loaded. */
  ready: Promise<void> = Promise.resolve();
  #words: BitmapText | undefined;
  #glyphs: BitmapFont | undefined;
  #font: string | undefined;
  protected readonly ui: SkinUi;

  constructor(ui: SkinUi, options: SkinDigitsOptions) {
    super(ui);
    this.ui = ui;
    this.dressed(options);
    this.begin(options);
  }
  /** What it shows. */
  get text(): string | number {
    return this.look.text ?? '';
  }
  set text(text: string | number) {
    this.set({ text });
  }
  /** Changes what it shows, its look or its place; what is left out stays. */
  set(changes: SkinDigitsLook & SkinPlace): void {
    const before = this.look;
    this.dressed(changes);
    this.renew(changes, this.look !== before);
  }
  private dressed(changes: SkinDigitsLook): void {
    this.look = merge(this.look, changes, LOOK);
    const { font } = this.look;
    if (font === undefined || font === this.#font) return;
    const glyphs = this.ui.pictures.glyphs(font);
    if (glyphs !== undefined) {
      this.#words?.dispose();
      this.#font = font;
      this.#glyphs = glyphs.font;
      this.#words = createBitmapText({ font: glyphs.font, pages: [glyphs.art], text: '' });
      this.#words.display.sharedMaterial = material(this.look.tint);
      this.addChild(this.#words.display);
      return;
    }
    this.ready = this.ui.pictures.loadFonts([font]).then(() => {
      if (this.isDisposed || this.look.font !== font) return;
      this.dressed({});
      this.changed();
    });
    this.ready.catch(error => this.ui.onError(error));
  }
  private write(room: number | undefined): void {
    const { text = '', letterSpacing = 0, lineSpacing = 0, align = 'left' } = this.look,
      words = this.#words,
      next = { text: String(text), letterSpacing, lineSpacing, align, maxWidth: room };
    if (words === undefined) return;
    for (const key of Object.keys(next) as (keyof typeof next)[])
      if (words[key] !== next[key]) (words as unknown as Record<string, unknown>)[key] = next[key];
  }
  protected override measure(room: number | undefined): SkinSize {
    this.write(room);
    return { width: this.#words?.width ?? 0, height: this.tall };
  }
  /** A line in a font that says how high each of its characters stands is as high as the highest in it. */
  private get tall(): number {
    const words = this.#words;
    if (words === undefined) return 0;
    const { lines } = words.layout,
      highs = [...(lines.length === 1 ? lines[0]!.text : '')].map(
        one => this.#glyphs?.glyph(one.codePointAt(0)!)?.lineHeight ?? 0
      ),
      most = Math.max(0, ...highs);
    return most > 0 ? most : words.height;
  }
  protected override layOut(): void {
    const words = this.#words;
    if (words === undefined) return;
    const { align, verticalAlign, tint } = this.look,
      { width, height } = this.area;
    this.write(this.held ? width : undefined);
    words.display.sharedMaterial = material(tint);
    words.display.x =
      align === 'center'
        ? Math.round((width - words.width) / 2)
        : align === 'right'
          ? Math.round(width - words.width)
          : 0;
    words.display.y =
      verticalAlign === 'middle'
        ? Math.round((height - this.tall) / 2)
        : verticalAlign === 'bottom'
          ? Math.round(height - this.tall)
          : 0;
  }
}
