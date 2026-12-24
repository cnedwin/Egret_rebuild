// SPDX-License-Identifier: Apache-2.0
// The texts of a play game: `game.text` makes a sprite whose words are drawn on pages shared with the game's other
// texts and given the words it was last told once they are drawn. Its size is measured in its font as it is made, so
// it is known before the words are drawn. A text hidden on the stage keeps its words drawn, within a budget, so that
// it shows them on the frame it is shown; one taken off the stage gives them back.
import { EgretError } from '@egret/runtime';
import { Sprite } from '@egret/engine';
import type { DisplayObject, Scope } from '@egret/engine';
import type { BrowserGame, BrowserGameAtlasLabel, BrowserGameLabelOptions } from '../game.js';
import { textDensity } from '../game/browserGameDensity.js';
import { cssFontFamilies, firstCssFontFamily } from '../text/cssFontFamilies.js';
import { inkReach } from '../text/textInk.js';
import { verticalPlayWords } from './playWidgets.js';

type TextShadow = NonNullable<BrowserGameLabelOptions['shadow']>;
const invalid = (why: string): EgretError => new EgretError('PLAY_OPTIONS_INVALID', { cause: new Error(why) });
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const colour = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffff;
const within = (value: unknown, low: number, high: number): value is number =>
  finite(value) && value >= low && value <= high;
/** How far an outline may reach past the letters, as the text cache takes it. */
const strokeWidth = (value: unknown): value is number => within(value, 0, 512);
/** A shadow with every part of it, kept from later changes; undefined for what is not one. */
function textShadow(value: unknown): Required<TextShadow> | undefined {
  if (value === null || typeof value !== 'object') return undefined;
  const { color, alpha = 1, offsetX = 0, offsetY = 0, blur = 0 } = value as Partial<TextShadow>;
  return colour(color) &&
    within(alpha, 0, 1) &&
    within(offsetX, -512, 512) &&
    within(offsetY, -512, 512) &&
    within(blur, 0, 128)
    ? Object.freeze({ color, alpha, offsetX, offsetY, blur })
    : undefined;
}
/**
 * The device pixels of words that the texts hidden on the stage keep drawn, ready to show: those last shown are kept
 * first, and the rest give their words back until they are shown. Four MiB of pixels, a page of the shared pages.
 */
const HIDDEN_TEXT_PIXELS = 1 << 20;

/** A font family a game gives, as a CSS family list: refused unless it is words of at most 256 characters. */
export function playFontFamily(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 256 || /[\x00-\x1f\x7f]/.test(value))
    throw invalid("fontFamily is a CSS font family list of at most 256 characters, such as 'Georgia, serif'");
  return value;
}

/** Text to show: where, how large, its color, outline, shadow and alignment, whether bold, its layer and locale. */
export interface PlayTextOptions {
  readonly x?: number;
  readonly y?: number;
  /** The height of the letters, in stage units. 24 unless given. */
  readonly size?: number;
  /** White unless given. */
  readonly color?: number;
  /**
   * An outline around the letters: how far it reaches past them, from 0 to 512 stage units. None unless given. It and
   * the shadow are drawn around the letters, which stand where they stand without them.
   */
  readonly stroke?: number;
  /** The colour of the outline. Black unless given. */
  readonly strokeColor?: number;
  /**
   * A shadow under the letters and their outline: its `color`, its `alpha` from 0 to 1, how far right and down it
   * falls (`offsetX`, `offsetY`) and how soft it is (`blur`, 0 to 128), in stage units. None unless given.
   */
  readonly shadow?: BrowserGameLabelOptions['shadow'];
  /** Which part of the words `x` is: their left end (the default), their middle or their right end. */
  readonly align?: 'left' | 'center' | 'right';
  readonly bold?: boolean;
  /**
   * A CSS font family list, such as `'Georgia, "Times New Roman", serif'`: the first face the device has that draws a
   * character draws it, and a generic family such as `sans-serif` is the browser's own face. `game.fontFamily` unless
   * given.
   */
  readonly fontFamily?: string;
  /** An integer from 1 to 1000. Overrides bold when supplied. */
  readonly fontWeight?: number;
  readonly italic?: boolean;
  /**
   * Where the text goes. `'ui'` (the default) stays put over the game; `'world'` moves with `game.view` and the
   * shake; a sprite makes the text its child, so the two move, turn, fade and go together, and `x` and `y` are
   * then measured from the sprite's own origin.
   */
  readonly layer?: 'ui' | 'world' | Sprite;
  /** Which part of the words `y` is: their top (the default) or their middle. */
  readonly baseline?: 'top' | 'middle';
  /** The language of the words, as `'zh'` or `'en'`. Chosen from the words unless given. */
  readonly locale?: string;
  /** For non-actionable readouts only: keep the last committed raster until the next text is ready. Defaults to false. */
  readonly retainLastText?: boolean;
  /**
   * Top to bottom, in columns from right to left, one character under another: for titles and seals. Marks such as
   * `，。（）《》「」` turn to their upright forms. A `\n` starts a new column, and with `{ column }` that many
   * characters at most make one. `align` and `baseline` place the whole block. Characters of one width, as Chinese
   * and Japanese are, stand in straight columns.
   */
  readonly vertical?: boolean | { readonly column?: number };
}
/** What of a text's look can be set after it is made. */
type TextLook = Pick<PlayTextOptions, 'color' | 'size' | 'stroke' | 'strokeColor' | 'shadow'>;
/** A line of text: a sprite to place, fade, tween and remove like any other, with words that can be changed. */
export class PlayText extends Sprite {
  #text: string;
  #color: number;
  #size: number;
  #stroke: number;
  #strokeColor: number;
  #shadow: Required<TextShadow> | undefined;
  #changed: (text: string) => void;
  #styled: (style: TextLook) => void;
  #readReady: () => Promise<void>;
  #ended: () => void;
  public constructor(
    text: string,
    changed: (text: string) => void,
    color = 0xffffff,
    size = 24,
    styled: (style: TextLook) => void = () => {},
    readReady: () => Promise<void> = () => Promise.resolve(),
    ended: () => void = () => {},
    outline: Pick<TextLook, 'stroke' | 'strokeColor' | 'shadow'> = {}
  ) {
    super();
    this.#text = text;
    this.#changed = changed;
    this.#color = color;
    this.#size = size;
    this.#stroke = outline.stroke ?? 0;
    this.#strokeColor = outline.strokeColor ?? 0;
    this.#shadow = textShadow(outline.shadow);
    this.#styled = styled;
    this.#readReady = readReady;
    this.#ended = ended;
  }
  /** The current words/style are installed on the display when this resolves. Read again after a change.
   * A superseded or removed pending revision rejects with AbortError, as does one of a text that gives its words back
   * while it is off the stage, or hidden past the budget of hidden texts; raster failures reject too.
   * This is not a promise that the GPU has presented a frame.
   */
  public get ready(): Promise<void> {
    return this.#readReady();
  }
  public override dispose(): void {
    if (this.isDisposed) return;
    try {
      super.dispose();
    } finally {
      if (this.isDisposed) this.#ended();
    }
  }
  public get text(): string {
    return this.#text;
  }
  public set text(value: string | number) {
    const next = String(value);
    if (next === this.#text) return;
    this.#text = next;
    this.#changed(next);
  }
  /** The colour of the words, `0xRRGGBB`. What is not a colour is not taken. */
  public get color(): number {
    return this.#color;
  }
  public set color(value: number) {
    if (!Number.isInteger(value) || value < 0 || value > 0xffffff || value === this.#color) return;
    this.#color = value;
    this.#styled({ color: value });
  }
  /** The size of the words. What is not a size above 0 is not taken. */
  public get size(): number {
    return this.#size;
  }
  public set size(value: number) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value === this.#size) return;
    this.#size = value;
    this.#styled({ size: value });
  }
  /** How far the outline reaches past the letters; 0 is none. What is not from 0 to 512 is not taken. */
  public get stroke(): number {
    return this.#stroke;
  }
  public set stroke(value: number) {
    if (!strokeWidth(value) || value === this.#stroke) return;
    this.#stroke = value;
    this.#styled({ stroke: value });
  }
  /** The colour of the outline, `0xRRGGBB`, kept while there is none. What is not a colour is not taken. */
  public get strokeColor(): number {
    return this.#strokeColor;
  }
  public set strokeColor(value: number) {
    if (!colour(value) || value === this.#strokeColor) return;
    this.#strokeColor = value;
    if (this.#stroke > 0) this.#styled({ strokeColor: value });
  }
  /** The shadow under the letters and their outline; `undefined` takes it away. What is not a shadow is not taken. */
  public get shadow(): TextShadow | undefined {
    return this.#shadow;
  }
  public set shadow(value: TextShadow | undefined) {
    const next = textShadow(value),
      now = this.#shadow;
    if (value !== undefined && next === undefined) return;
    if (
      next?.color === now?.color &&
      next?.alpha === now?.alpha &&
      next?.offsetX === now?.offsetX &&
      next?.offsetY === now?.offsetY &&
      next?.blur === now?.blur
    )
      return;
    this.#shadow = next;
    this.#styled({ shadow: next });
  }
}

/** What a game's texts are made with. */
export interface PlayTextsContext {
  readonly browser: BrowserGame;
  /** The page whose canvas measures a text as it is made; without one a text's size is known once it is drawn. */
  readonly page: Document | undefined;
  /** A host that measures text in the same face and units as its own atlas. */
  readonly measureTextInk?: (
    lines: readonly string[],
    style: { readonly family: string; readonly size: number; readonly weight: number; readonly italic: boolean }
  ) => readonly Pick<
    TextMetrics,
    | 'width'
    | 'actualBoundingBoxLeft'
    | 'actualBoundingBoxRight'
    | 'actualBoundingBoxAscent'
    | 'actualBoundingBoxDescent'
  >[];
  /** The game's font family now, for a text that names none. */
  readonly fontFamily: () => string;
  /** The game's pixel ratio, to which a text in the UI is snapped. */
  readonly density: number;
  readonly scope: Scope;
  readonly stage: DisplayObject;
  readonly world: Sprite;
  readonly ui: Sprite;
  readonly glass: Sprite;
  readonly cover: Sprite;
  /** How `game.remove` ends a node it took off the stage. */
  readonly removers: WeakMap<object, () => void>;
  /** The round of the game: a text made in one round is ended when the game restarts. */
  readonly generation: () => number;
  readonly disposed: () => boolean;
  /** Notes that `update` made something, to warn of what it makes in every frame. */
  readonly made: (call: string) => void;
}

/** The texts of a game. */
export interface PlayTexts {
  text(given: string | number, options?: PlayTextOptions): PlayText;
  /** Shows the texts on the stage and hides the rest: at the end of each frame. */
  syncVisibility(): void;
}

/** Makes `game.text` for a game. */
export function createPlayTexts(context: PlayTextsContext): PlayTexts {
  const {
    browser,
    density: playDensity,
    scope,
    stage,
    world,
    ui,
    glass,
    cover,
    removers,
    generation,
    disposed,
    made
  } = context;
  // Pixels for a unit in the pictures of words, which the canvas may have more or fewer of.
  const rasterDensity = textDensity(playDensity);
  // A promise published before code that may change or end the text runs.
  function pending() {
    let resolve!: () => void, reject!: (cause: unknown) => void;
    const promise = new Promise<void>((done, fail) => {
      resolve = done;
      reject = fail;
    });
    return { promise, resolve, reject };
  }
  interface Size {
    readonly width: number;
    readonly height: number;
  }
  /** What a text's words take, as the text cache will draw them, measured as the text is made. */
  interface Measured {
    /** The box the letters are laid out in: what `align` and `baseline` place. An outline and a shadow reach past it. */
    readonly content: Size;
    /** The picture of the words in their own units, or undefined for words without ink. */
    readonly picture:
      | { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
      | undefined;
    /** The device pixels of the picture. */
    readonly pixels: number;
  }
  interface WordsStyle {
    readonly family: string;
    readonly size: number;
    readonly weight: number;
    readonly italic: boolean;
    readonly lineHeight: number;
    readonly locale: string;
    readonly stroke: number;
    readonly shadow: TextShadow | undefined;
  }
  // Match the atlas provider, placing each line's ink on the pixels of the game's density.
  let ruler: CanvasRenderingContext2D | null | undefined;
  const measureWords = (words: string, style: WordsStyle): Measured | undefined => {
    try {
      const lines = words.split(/\r\n|\r|\n/);
      const native = context.measureTextInk?.(lines, style);
      if (!native) {
        if (ruler === undefined) ruler = context.page?.createElement('canvas').getContext('2d') ?? null;
        const pen = ruler;
        if (pen === null) return undefined;
        const prefix = (style.italic ? 'italic' : 'normal') + ' ' + style.weight + ' ' + style.size + 'px ';
        pen.font = '0.5px serif';
        const sentinel = pen.font;
        pen.font = prefix + cssFontFamilies(style.family);
        const first = pen.font === sentinel ? firstCssFontFamily(style.family) : undefined;
        if (first !== undefined) pen.font = prefix + first;
        if (pen.font === sentinel) return undefined;
        const lang = pen as CanvasRenderingContext2D & { lang?: string };
        if ('lang' in lang) lang.lang = style.locale;
        else pen.canvas.lang = style.locale;
      }
      let advance = 0,
        ink = false,
        left = 0,
        top = 0,
        right = 0,
        bottom = 0;
      for (let index = 0; index < lines.length; index++) {
        const read = native ? native[index]! : ruler!.measureText(lines[index]!);
        advance = Math.max(advance, read.width);
        const l = -read.actualBoundingBoxLeft,
          t = -read.actualBoundingBoxAscent,
          r = read.actualBoundingBoxRight,
          b = read.actualBoundingBoxDescent;
        if (![l, t, r, b].every(Number.isFinite)) return undefined;
        if (!(l < r && t < b)) continue;
        const baseline = style.size + index * style.lineHeight;
        if (ink) {
          left = Math.min(left, l);
          top = Math.min(top, baseline + t);
          right = Math.max(right, r);
          bottom = Math.max(bottom, baseline + b);
        } else {
          left = l;
          top = baseline + t;
          right = r;
          bottom = baseline + b;
          ink = true;
        }
      }
      const height = lines.length * style.lineHeight;
      if (!ink) return { content: { width: advance, height }, picture: undefined, pixels: 0 };
      // The plan of the text cache: the ink, its outline and its shadow on the device's pixels, two clear pixels around
      // them. A host that measures for itself draws no shadow.
      const reach = inkReach(style.stroke, native ? undefined : style.shadow),
        pixelLeft = Math.floor((left - reach.left) * rasterDensity) - 2,
        pixelTop = Math.floor((top - reach.top) * rasterDensity) - 2,
        pixelWidth = Math.ceil((right + reach.right) * rasterDensity) + 2 - pixelLeft,
        pixelHeight = Math.ceil((bottom + reach.bottom) * rasterDensity) + 2 - pixelTop;
      return {
        content: {
          width: Math.max(advance, right) - Math.min(0, left),
          height: Math.max(height, bottom) - Math.min(0, top)
        },
        picture: {
          x: pixelLeft / rasterDensity,
          y: pixelTop / rasterDensity,
          width: pixelWidth / rasterDensity,
          height: pixelHeight / rasterDensity
        },
        pixels: pixelWidth * pixelHeight
      };
    } catch {
      return undefined;
    }
  };
  /** A text the end of each frame looks at: shown, hidden on the stage, off it, or ended. */
  interface Watched {
    look(): 'shown' | 'hidden' | 'off' | 'gone';
    /** Keeps its words drawn, or gives them back. */
    keep(active: boolean): void;
    /** The device pixels its words take. */
    pixels(): number;
    /** The look in which it was last shown, or made. */
    seen: number;
  }
  const watched = new Set<Watched>();
  let looks = 0;
  let labelVisibilityQueued = false;
  // Shown texts keep their words; texts off the stage give theirs back; hidden ones keep theirs while the budget lasts,
  // those last shown first, so that a panel hidden a moment ago shows its words on the frame it is shown again.
  const hidden: Watched[] = [];
  const syncLabelVisibility = (): void => {
    looks++;
    hidden.length = 0;
    // A text that has ended leaves the set as it is looked at, which a set allows while it is gone through.
    for (const one of watched) {
      const state = one.look();
      if (state === 'shown') {
        one.seen = looks;
        one.keep(true);
      } else if (state === 'off') one.keep(false);
      else if (state === 'hidden') hidden.push(one);
    }
    hidden.sort((a, b) => b.seen - a.seen);
    let kept = 0;
    for (const one of hidden) {
      const pixels = one.pixels(),
        keep = kept + pixels <= HIDDEN_TEXT_PIXELS;
      if (keep) kept += pixels;
      one.keep(keep);
    }
  };
  const prepareLabelVisibility = (): void => {
    if (labelVisibilityQueued) return;
    labelVisibilityQueued = true;
    // A page switch can hide a group and create its replacement in one event turn, before the next frame.
    queueMicrotask(() => {
      labelVisibilityQueued = false;
      if (!disposed()) syncLabelVisibility();
    });
  };
  const text = (given: string | number, o: PlayTextOptions = {}): PlayText => {
    made('game.text');
    if (o === null || typeof o !== 'object') throw invalid('the options of a text are an object');
    const { size = 24, color = 0xffffff, align = 'left', bold = false } = o;
    const { fontWeight = bold ? 700 : 400, italic = false } = o;
    if (o.retainLastText !== undefined && typeof o.retainLastText !== 'boolean')
      throw invalid('retainLastText is a boolean');
    const retainLastText = o.retainLastText === true;
    const fontFamily = o.fontFamily === undefined ? context.fontFamily() : playFontFamily(o.fontFamily);
    if (!Number.isInteger(fontWeight) || fontWeight < 1 || fontWeight > 1000 || typeof italic !== 'boolean')
      throw invalid('fontWeight is an integer from 1 to 1000, italic is true or false');
    if (!finite(size) || size <= 0 || !colour(color)) throw invalid('a text has a size above 0 and a colour');
    const { stroke = 0, strokeColor = 0 } = o;
    if (!strokeWidth(stroke) || !colour(strokeColor))
      throw invalid('stroke is a width from 0 to 512 and strokeColor a colour');
    const shadow = textShadow(o.shadow);
    if (o.shadow !== undefined && shadow === undefined)
      throw invalid(
        'shadow is { color } with an alpha from 0 to 1, offsetX and offsetY from -512 to 512, blur from 0 to 128'
      );
    if (align !== 'left' && align !== 'center' && align !== 'right')
      throw invalid("align is 'left', 'center' or 'right'");
    const vertical = o.vertical;
    if (
      vertical !== undefined &&
      typeof vertical !== 'boolean' &&
      (vertical === null ||
        typeof vertical !== 'object' ||
        (vertical.column !== undefined && !(Number.isInteger(vertical.column) && vertical.column >= 1)))
    )
      throw invalid('vertical is true or { column } with a whole number of characters');
    if (o.baseline !== undefined && o.baseline !== 'top' && o.baseline !== 'middle')
      throw invalid("baseline is 'top' or 'middle'");
    const into = o.layer === undefined || o.layer === 'ui' ? ui : o.layer === 'world' ? world : o.layer;
    if (!(into instanceof Sprite) || into.isDisposed) throw invalid("layer is 'ui', 'world' or a sprite");
    const upright = vertical !== undefined && vertical !== false;
    // What the label draws: the words, or their rows when written vertically.
    const drawn = (words: string): string =>
      upright
        ? verticalPlayWords(words, typeof vertical === 'object' ? (vertical.column ?? Infinity) : Infinity)
        : words;
    const locale = o.locale ?? (/[぀-ヿ㐀-鿿가-힯]/.test(String(given)) ? 'zh' : 'en');
    // The words are drawn on pages shared with the game's other texts, so a screen of many short texts takes few of
    // the images a frame may hold.
    let label: BrowserGameAtlasLabel | undefined,
      rasterActive = true,
      gone = false,
      alignRaster = false,
      wasAligned = false,
      onceOnStage = false,
      restyled = false,
      rasterReleasedAfterFailure = false;
    const round = generation();
    const newRevision = () => {
      const next = pending();
      // A label may be changed or closed without any caller waiting for the old words.
      void next.promise.catch(() => {});
      return next;
    };
    let revision = newRevision();
    let creationFailure: { readonly cause: unknown } | undefined;
    let pendingReady: { readonly ready: Promise<void>; readonly revision: typeof revision } | undefined;
    const abortRevision = (reason: string): void => {
      const cause = new DOMException(reason, 'AbortError');
      revision.reject(cause);
      revision = newRevision();
      revision.reject(cause);
      pendingReady = undefined;
    };
    const changeRevision = (keepFlight = false): void => {
      revision.reject(new DOMException('Text revision was superseded', 'AbortError'));
      revision = newRevision();
      if (!keepFlight) pendingReady = undefined;
      if (creationFailure !== undefined) revision.reject(creationFailure.cause);
      else if (!rasterActive) revision.reject(new DOMException('Text is hidden', 'AbortError'));
    };
    // The text as the end of each frame looks at it; its parts are defined below, once the text is made.
    const watch: Watched = {
      look: () => look(),
      keep: next => keep(next),
      pixels() {
        if (measured !== undefined) return measured.pixels;
        const bounds = label?.bounds;
        return bounds === undefined
          ? 0
          : Math.ceil(bounds.width * rasterDensity) * Math.ceil(bounds.height * rasterDensity);
      },
      seen: looks
    };
    // The size of drawn words in a look, measured in their font: the box the text takes until a picture of them stands
    // in it.
    const measureNow = (
      words: string,
      look: { readonly size: number; readonly stroke: number; readonly shadow: TextShadow | undefined }
    ): Measured | undefined =>
      measureWords(words, {
        family: fontFamily,
        size: look.size,
        weight: fontWeight,
        italic,
        lineHeight: look.size * (upright ? 1.1 : 1.25),
        locale,
        stroke: look.stroke,
        shadow: look.shadow
      });
    let measured = measureNow(drawn(String(given)), { size, stroke, shadow }),
      box: Sprite | undefined,
      boxed: Measured['picture'];
    // Where the words are placed in the text: by `align` and `baseline`, from the box they are laid out in.
    const offset = (content: Size) => ({
      x: align === 'center' ? -content.width / 2 : align === 'right' ? -content.width : 0,
      y: o.baseline === 'middle' ? -content.height / 2 : 0
    });
    // While the text shows no picture of words, a child that is never drawn stands first in it, where the picture of
    // its words will be, so that the text's width and height, and those of what holds it, are its words' from the
    // start. Out of the text while its words show, so that a text showing its words holds what it always held.
    const fitBox = (): void => {
      if (gone || node.isDisposed || box?.isDisposed) return;
      if (label !== undefined && label.display.visible && label.display.parent === node) {
        if (box?.parent === node) node.removeChild(box);
        return;
      }
      let wanted: Measured['picture'];
      if (measured?.picture !== undefined) {
        const at = offset(measured.content);
        wanted = { ...measured.picture, x: measured.picture.x + at.x, y: measured.picture.y + at.y };
      }
      if (box === undefined) {
        box = scope.use(new Sprite());
        box.visible = false;
      }
      // `boxed` is what the box holds: nothing when it is made.
      if (
        wanted !== boxed &&
        (wanted === undefined ||
          boxed === undefined ||
          wanted.x !== boxed.x ||
          wanted.y !== boxed.y ||
          wanted.width !== boxed.width ||
          wanted.height !== boxed.height)
      ) {
        boxed = wanted;
        box.graphics.clear();
        if (wanted !== undefined)
          box.graphics.beginFill(0).drawRect(wanted.x, wanted.y, wanted.width, wanted.height).endFill();
      }
      if (box.parent !== node) node.addChildAt(box, 0);
    };
    // The raster's logical origin is on its own texel grid. Middle baselines and centre alignment can move that
    // origin by half a physical pixel, producing inconsistent sampling (notably missing stems at density 1).
    // Snap only the atlas display, in device pixels, not the authored PlayText/layout position. Keep the transform
    // continuous in the world or under rotated/skewed parents. Reapply after scroll, layout or surface size changes.
    let laidOut: Size | undefined;
    // The scale of the text on the stage and the place of its origin there, while nothing on the way turns it.
    let scaleX = 1,
      scaleY = 1,
      originX = 0,
      originY = 0;
    // What the place of its picture was worked out from. While that is the same, so is the place.
    let placed:
      | {
          readonly bounds: BrowserGameAtlasLabel['bounds'];
          readonly scaleX: number;
          readonly scaleY: number;
          readonly originX: number;
          readonly originY: number;
          readonly width: number;
          readonly height: number;
        }
      | undefined;
    const isPlaced = (made: BrowserGameAtlasLabel): boolean =>
      placed !== undefined &&
      placed.originX === originX &&
      placed.originY === originY &&
      placed.scaleX === scaleX &&
      placed.scaleY === scaleY &&
      placed.bounds === made.bounds &&
      placed.width === browser.frame.width &&
      placed.height === browser.frame.height;
    const position = (made: BrowserGameAtlasLabel): void => {
      const { bounds } = made,
        { width, height } = browser.frame;
      placed = alignRaster ? { bounds, scaleX, scaleY, originX, originY, width, height } : undefined;
      const at = offset(laidOut ?? bounds);
      let x = at.x,
        y = at.y;
      if (alignRaster && made.display.numChildren > 0) {
        const picture = made.display.getChildAt(0);
        const lx = x + picture.x,
          ly = y + picture.y;
        const global = node.localToGlobal(lx, ly);
        const sx = Math.ceil(width * playDensity) / width;
        const sy = Math.ceil(height * playDensity) / height;
        const ax = Math.round(global.x * sx) / sx,
          ay = Math.round(global.y * sy) / sy;
        if (Math.abs(ax - global.x) > 1e-8 || Math.abs(ay - global.y) > 1e-8) {
          const local = node.globalToLocal(ax, ay);
          x += local.x - lx;
          y += local.y - ly;
        }
      }
      made.display.x = x;
      made.display.y = y;
    };
    // A picture of words that are not the text's now is taken out of it, so it neither shows nor counts in its size.
    const hideLabel = (made: BrowserGameAtlasLabel): void => {
      made.display.visible = false;
      if (made.display.parent === node) node.removeChild(made.display);
      fitBox();
    };
    const showLabel = (made: BrowserGameAtlasLabel): void => {
      if (made.display.parent !== node) node.addChildAt(made.display, 0);
      // The label's bounds take in an outline and a shadow, which must not move the letters: the letters' own box
      // places them. The label can be a step behind the words of a text that keeps its last ones.
      laidOut =
        node.stroke === 0 && node.shadow === undefined
          ? undefined
          : (made.text === drawn(node.text) ? measured : measureNow(made.text, node))?.content;
      position(made);
      made.display.visible = true;
      fitBox();
    };
    const settle = (): void => {
      if (label === undefined || gone || !rasterActive) return;
      const made = label;
      const ready = made.ready;
      if (ready === pendingReady?.ready && revision === pendingReady.revision) return;
      const request = { ready, revision };
      pendingReady = request;
      // The retained branch sends one snapshot at a time to the atlas. Setting new words
      // on every animation tick would supersede an in-progress raster indefinitely.
      const advanceQueued = (): boolean => {
        const latest = drawn(node.text);
        if (!retainLastText || latest === made.text) return false;
        made.text = latest;
        settle();
        return true;
      };
      const failed = (cause: unknown): void => {
        if (pendingReady !== request) return;
        pendingReady = undefined;
        if (retainLastText) {
          hideLabel(made);
          if (advanceQueued()) return;
          // A failed revision is not a license to keep outdated pixels or a hidden atlas borrow.
          made.setRasterActive(false);
          rasterReleasedAfterFailure = true;
        }
        revision.reject(cause);
      };
      void ready
        .then(() => {
          if (gone || pendingReady !== request) return;
          lookNow();
          if (!rasterActive || pendingReady !== request) return;
          showLabel(made);
          pendingReady = undefined;
          if (!advanceQueued()) revision.resolve();
        }, failed)
        .catch(failed);
    };
    const removeText = (): void => {
      if (gone) return;
      gone = true;
      abortRevision('Text was removed');
      watched.delete(watch);
      label?.dispose();
      if (box !== undefined && !box.isDisposed) box.dispose();
    };
    const node = scope.use(
      new PlayText(
        String(given),
        next => {
          if (gone) return;
          const latest = drawn(next);
          measured = measureNow(latest, node);
          const keep =
            retainLastText && rasterActive && label !== undefined && /\S/u.test(label.text) && /\S/u.test(latest);
          // Preserve the one underlying flight, but reject every superseded public revision as before.
          const defer = keep && pendingReady !== undefined;
          changeRevision(defer);
          if (label === undefined || defer) {
            fitBox();
            return;
          }
          // Strict/action text, empty words, and style changes take the old raster out at once.
          if (!keep) hideLabel(label);
          label.text = latest;
          if (rasterReleasedAfterFailure && rasterActive) {
            rasterReleasedAfterFailure = false;
            label.setRasterActive(true);
          }
          settle();
          fitBox();
        },
        color,
        size,
        style => {
          if (gone) return;
          // A colour takes no more room than another.
          if (style.color === undefined && style.strokeColor === undefined)
            measured = measureNow(drawn(node.text), node);
          changeRevision();
          if (label === undefined) {
            restyled = true;
            fitBox();
            return;
          }
          hideLabel(label);
          label.set({
            // A retained text revision may still be queued when a strict style change supersedes it.
            ...(retainLastText && label.text !== drawn(node.text) ? { text: drawn(node.text) } : {}),
            ...labelLook()
          });
          if (rasterReleasedAfterFailure && rasterActive) {
            rasterReleasedAfterFailure = false;
            label.setRasterActive(true);
          }
          settle();
        },
        () => revision.promise,
        removeText,
        { stroke, strokeColor, shadow }
      )
    );
    /** The look of the text now, as its label takes it. */
    const labelLook = () => ({
      fontSize: node.size,
      // A column's characters stand one under another, as close as their size.
      ...(upright ? { lineHeight: node.size * 1.1 } : {}),
      color: node.color,
      strokeWidth: node.stroke,
      strokeColor: node.strokeColor,
      shadow: node.shadow
    });
    node.x = finite(o.x) ? o.x : 0;
    node.y = finite(o.y) ? o.y : 0;
    into.addChild(node);
    fitBox();
    /** Where the text stands: shown on the stage, hidden on it, off it after it was on it, or ended. */
    const look = (): 'shown' | 'hidden' | 'off' | 'gone' => {
      if (node.isDisposed || generation() !== round) {
        removeText();
        return 'gone';
      }
      let shown = true,
        onStage = false,
        inUi = false,
        axisAligned = true,
        wide = 1,
        high = 1,
        x = 0,
        y = 0;
      for (let current: DisplayObject | undefined = node; current !== undefined; current = current.parent) {
        if (!current.visible || current.alpha === 0) shown = false;
        if (current === ui || current === glass || current === cover) inUi = true;
        if (axisAligned) {
          const { scaleX: across, scaleY: down } = current;
          if (current.rotation % 360 !== 0 || current.skewX !== 0 || current.skewY !== 0 || across === 0 || down === 0)
            axisAligned = false;
          else {
            x = (x - current.anchorOffsetX) * across + current.x;
            y = (y - current.anchorOffsetY) * down + current.y;
            wide *= across;
            high *= down;
          }
        }
        if (current === stage) {
          onStage = true;
          break;
        }
      }
      wasAligned = alignRaster;
      alignRaster = inUi && axisAligned;
      scaleX = wide;
      scaleY = high;
      originX = x;
      originY = y;
      if (onStage) onceOnStage = true;
      // A text made off the stage is being built to be put on it, and is drawn as a hidden one is.
      return onStage ? (shown ? 'shown' : 'hidden') : onceOnStage ? 'off' : 'hidden';
    };
    const keep = (next: boolean): void => {
      if (gone) return;
      if (rasterActive !== next) {
        rasterActive = next;
        if (next) {
          changeRevision();
        } else {
          abortRevision('Text is hidden');
        }
        if (label !== undefined) {
          hideLabel(label);
          label.setRasterActive(next);
          if (next) rasterReleasedAfterFailure = false;
          // Giving the words back ends the outstanding flight and releases the existing raster. Capture
          // any unsent latest words while inactive, ready for the next reveal.
          if (!next && retainLastText && label.text !== drawn(node.text)) label.text = drawn(node.text);
        }
        if (next) settle();
      }
      if (
        next &&
        label !== undefined &&
        label.display.visible &&
        (alignRaster ? !isPlaced(label) : wasAligned !== alignRaster)
      )
        position(label);
    };
    /** One text looked at alone: a hidden one keeps what the frame's last look decided for it. */
    const lookNow = (): void => {
      const state = look();
      if (state === 'shown') {
        watch.seen = looks;
        keep(true);
      } else if (state === 'off') keep(false);
    };
    const words = node.text;
    watched.add(watch);
    prepareLabelVisibility();
    browser
      .createAtlasLabel({
        text: drawn(words),
        ...labelLook(),
        fontFamily,
        fontWeight,
        italic,
        locale
      })
      .then(
        made => {
          if (gone || node.isDisposed || generation() !== round) {
            made.dispose();
            removeText();
            return;
          }
          label = made;
          // Out of the text until its words are drawn, so centred words never show at the wrong place first.
          made.display.visible = false;
          made.setRasterActive(rasterActive);
          lookNow();
          if (node.text !== words && !(retainLastText && rasterActive && /\S/u.test(words) && /\S/u.test(node.text)))
            made.text = drawn(node.text);
          // What was set while the words were being made.
          if (restyled)
            made.set({
              ...(retainLastText && made.text !== drawn(node.text) ? { text: drawn(node.text) } : {}),
              ...labelLook()
            });
          settle();
        },
        cause => {
          // No label exists to retry the request. Preserve the actual failure for later revisions as well.
          if (gone) return;
          creationFailure = { cause };
          revision.reject(cause);
        }
      );
    removers.set(node, removeText);
    return node;
  };
  return { text, syncVisibility: syncLabelVisibility };
}
