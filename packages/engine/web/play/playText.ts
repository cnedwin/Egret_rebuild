// SPDX-License-Identifier: Apache-2.0
// The texts of a play game: `game.text` makes a sprite whose words are drawn on pages shared with the game's other
// texts and given the words it was last told once they are drawn. Its size is measured in its font as it is made, so
// it is known before the words are drawn. A text hidden on the stage keeps its words drawn, within a budget, so that
// it shows them on the frame it is shown; one taken off the stage gives them back.
import { EgretError } from '@egret/runtime';
import { Sprite } from '@egret/engine';
import type { DisplayObject, Scope } from '@egret/engine';
import type { BrowserGame, BrowserGameAtlasLabel } from '../game.js';
import { cssFontFamilies, firstCssFontFamily } from '../text/cssFontFamilies.js';
import { verticalPlayWords } from './playWidgets.js';

const invalid = (why: string): EgretError => new EgretError('PLAY_OPTIONS_INVALID', { cause: new Error(why) });
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const colour = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffff;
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

/** Text to show: where, how large, its color and alignment, whether bold, its layer, baseline and locale. */
export interface PlayTextOptions {
  readonly x?: number;
  readonly y?: number;
  /** The height of the letters, in stage units. 24 unless given. */
  readonly size?: number;
  /** White unless given. */
  readonly color?: number;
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
/** A line of text: a sprite to place, fade, tween and remove like any other, with words that can be changed. */
export class PlayText extends Sprite {
  #text: string;
  #color: number;
  #size: number;
  #changed: (text: string) => void;
  #styled: (style: { readonly color?: number; readonly size?: number }) => void;
  #readReady: () => Promise<void>;
  #ended: () => void;
  public constructor(
    text: string,
    changed: (text: string) => void,
    color = 0xffffff,
    size = 24,
    styled: (style: { readonly color?: number; readonly size?: number }) => void = () => {},
    readReady: () => Promise<void> = () => Promise.resolve(),
    ended: () => void = () => {}
  ) {
    super();
    this.#text = text;
    this.#changed = changed;
    this.#color = color;
    this.#size = size;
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
  // A promise published before code that may change or end the text runs.
  function pending() {
    let resolve!: () => void, reject!: (cause: unknown) => void;
    const promise = new Promise<void>((done, fail) => {
      resolve = done;
      reject = fail;
    });
    return { promise, resolve, reject };
  }
  /** What a text's words take, as the text cache will draw them, measured as the text is made. */
  interface Measured {
    /** The box the words are laid out in: what `align` and `baseline` place. */
    readonly content: { readonly width: number; readonly height: number };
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
      // The plan of the text cache: the ink on the device's pixels, two clear pixels around it.
      const pixelLeft = Math.floor(left * playDensity) - 2,
        pixelTop = Math.floor(top * playDensity) - 2,
        pixelWidth = Math.ceil(right * playDensity) + 2 - pixelLeft,
        pixelHeight = Math.ceil(bottom * playDensity) + 2 - pixelTop;
      return {
        content: {
          width: Math.max(advance, right) - Math.min(0, left),
          height: Math.max(height, bottom) - Math.min(0, top)
        },
        picture: {
          x: pixelLeft / playDensity,
          y: pixelTop / playDensity,
          width: pixelWidth / playDensity,
          height: pixelHeight / playDensity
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
          : Math.ceil(bounds.width * playDensity) * Math.ceil(bounds.height * playDensity);
      },
      seen: looks
    };
    // The size of the words now, measured in their font: the box the text takes until a picture of them stands in it.
    const measureNow = (words: string, wordsSize: number): Measured | undefined =>
      measureWords(drawn(words), {
        family: fontFamily,
        size: wordsSize,
        weight: fontWeight,
        italic,
        lineHeight: wordsSize * (upright ? 1.1 : 1.25),
        locale
      });
    let measured = measureNow(String(given), size),
      box: Sprite | undefined,
      boxed: Measured['picture'];
    // Where the words are placed in the text: by `align` and `baseline`, from the box they are laid out in.
    const offset = (content: { readonly width: number; readonly height: number }) => ({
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
    const position = (made: BrowserGameAtlasLabel): void => {
      const at = offset(made.bounds);
      let x = at.x,
        y = at.y;
      if (alignRaster && made.display.numChildren > 0) {
        const picture = made.display.getChildAt(0);
        const lx = x + picture.x,
          ly = y + picture.y;
        const global = node.localToGlobal(lx, ly);
        const sx = Math.ceil(browser.frame.width * playDensity) / browser.frame.width;
        const sy = Math.ceil(browser.frame.height * playDensity) / browser.frame.height;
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
          measured = measureNow(next, node.size);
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
          if (style.size !== undefined) measured = measureNow(node.text, style.size);
          changeRevision();
          if (label === undefined) {
            fitBox();
            return;
          }
          hideLabel(label);
          label.set({
            // A retained text revision may still be queued when a strict style change supersedes it.
            ...(retainLastText && label.text !== drawn(node.text) ? { text: drawn(node.text) } : {}),
            ...(style.color === undefined ? {} : { color: style.color }),
            ...(style.size === undefined ? {} : { fontSize: style.size }),
            ...(style.size !== undefined && upright ? { lineHeight: style.size * 1.1 } : {})
          });
          if (rasterReleasedAfterFailure && rasterActive) {
            rasterReleasedAfterFailure = false;
            label.setRasterActive(true);
          }
          settle();
        },
        () => revision.promise,
        removeText
      )
    );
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
        axisAligned = true;
      for (let current: DisplayObject | undefined = node; current !== undefined; current = current.parent) {
        if (!current.visible || current.alpha === 0) shown = false;
        if (current === ui || current === glass || current === cover) inUi = true;
        if (
          axisAligned &&
          (current.rotation % 360 !== 0 ||
            current.skewX !== 0 ||
            current.skewY !== 0 ||
            current.scaleX === 0 ||
            current.scaleY === 0)
        )
          axisAligned = false;
        if (current === stage) {
          onStage = true;
          break;
        }
      }
      wasAligned = alignRaster;
      alignRaster = inUi && axisAligned;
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
      if (next && label !== undefined && label.display.visible && (alignRaster || wasAligned !== alignRaster))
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
        fontSize: size,
        // A column's characters stand one under another, as close as their size.
        ...(upright ? { lineHeight: size * 1.1 } : {}),
        color,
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
          if (node.color !== color || node.size !== size)
            made.set({
              ...(retainLastText && made.text !== drawn(node.text) ? { text: drawn(node.text) } : {}),
              color: node.color,
              fontSize: node.size,
              ...(upright ? { lineHeight: node.size * 1.1 } : {})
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
