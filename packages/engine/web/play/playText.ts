// SPDX-License-Identifier: Apache-2.0
// The texts of a play game: `game.text` makes a sprite whose words are drawn on pages shared with the game's other
// texts, hidden while it is not on the stage, and given the words it was last told once they are drawn.
import { EgretError } from '@egret/runtime';
import { Sprite } from '@egret/engine';
import type { DisplayObject, Scope } from '@egret/engine';
import type { BrowserGame, BrowserGameAtlasLabel } from '../game.js';
import { verticalPlayWords } from './playWidgets.js';

const invalid = (why: string): EgretError => new EgretError('PLAY_OPTIONS_INVALID', { cause: new Error(why) });
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const colour = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffff;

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
  /** One literal installed font family, as for BrowserGame labels. */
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
   * A superseded, hidden or removed pending revision rejects with AbortError; raster failures reject too.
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
  const labelVisibility = new Set<() => void>();
  let labelVisibilityQueued = false;
  const syncLabelVisibility = (): void => {
    for (const sync of labelVisibility) sync();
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
    const { fontFamily, fontWeight = bold ? 700 : 400, italic = false } = o;
    if (o.retainLastText !== undefined && typeof o.retainLastText !== 'boolean')
      throw invalid('retainLastText is a boolean');
    const retainLastText = o.retainLastText === true;
    if (fontFamily !== undefined && (typeof fontFamily !== 'string' || !fontFamily.trim() || fontFamily.length > 256))
      throw invalid('fontFamily is one nonempty family, at most 256 characters');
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
    // What the label draws: the words, or their rows when written vertically.
    const drawn = (words: string): string =>
      vertical === undefined || vertical === false
        ? words
        : verticalPlayWords(words, typeof vertical === 'object' ? (vertical.column ?? Infinity) : Infinity);
    // The words are drawn on pages shared with the game's other texts, so a screen of many short texts takes few of
    // the images a frame may hold.
    let label: BrowserGameAtlasLabel | undefined,
      rasterActive = true,
      gone = false,
      alignRaster = false,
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
    // The raster's logical origin is on its own texel grid. Middle baselines and centre alignment can move that
    // origin by half a physical pixel, producing inconsistent sampling (notably missing stems at density 1).
    // Snap only the atlas display, in device pixels, not the authored PlayText/layout position. Keep the transform
    // continuous in the world or under rotated/skewed parents. Reapply after scroll, layout or surface size changes.
    const position = (made: BrowserGameAtlasLabel): void => {
      const box = made.bounds;
      let x = align === 'center' ? -box.width / 2 : align === 'right' ? -box.width : 0;
      let y = o.baseline === 'middle' ? -box.height / 2 : 0;
      if (alignRaster && made.display.numChildren > 0) {
        const picture = made.display.getChildAt(0);
        const lx = x + picture.x,
          ly = y + picture.y;
        const at = node.localToGlobal(lx, ly);
        const sx = Math.ceil(browser.frame.width * playDensity) / browser.frame.width;
        const sy = Math.ceil(browser.frame.height * playDensity) / browser.frame.height;
        const ax = Math.round(at.x * sx) / sx,
          ay = Math.round(at.y * sy) / sy;
        if (Math.abs(ax - at.x) > 1e-8 || Math.abs(ay - at.y) > 1e-8) {
          const offset = node.globalToLocal(ax, ay);
          x += offset.x - lx;
          y += offset.y - ly;
        }
      }
      made.display.x = x;
      made.display.y = y;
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
          made.display.visible = false;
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
          syncVisibility();
          if (!rasterActive || pendingReady !== request) return;
          position(made);
          made.display.visible = true;
          pendingReady = undefined;
          if (!advanceQueued()) revision.resolve();
        }, failed)
        .catch(failed);
    };
    const removeText = (): void => {
      if (gone) return;
      gone = true;
      abortRevision('Text was removed');
      labelVisibility.delete(syncVisibility);
      label?.dispose();
    };
    const node = scope.use(
      new PlayText(
        String(given),
        next => {
          if (gone) return;
          const latest = drawn(next);
          const keep =
            retainLastText && rasterActive && label !== undefined && /\S/u.test(label.text) && /\S/u.test(latest);
          // Preserve the one underlying flight, but reject every superseded public revision as before.
          const defer = keep && pendingReady !== undefined;
          changeRevision(defer);
          if (label === undefined || defer) return;
          // Strict/action text, empty words, and style changes hide the old raster immediately.
          if (!keep) label.display.visible = false;
          label.text = latest;
          if (rasterReleasedAfterFailure && rasterActive) {
            rasterReleasedAfterFailure = false;
            label.setRasterActive(true);
          }
          settle();
        },
        color,
        size,
        style => {
          if (gone) return;
          changeRevision();
          if (label === undefined) return;
          label.display.visible = false;
          label.set({
            // A retained text revision may still be queued when a strict style change supersedes it.
            ...(retainLastText && label.text !== drawn(node.text) ? { text: drawn(node.text) } : {}),
            ...(style.color === undefined ? {} : { color: style.color }),
            ...(style.size === undefined ? {} : { fontSize: style.size }),
            ...(style.size !== undefined && vertical !== undefined && vertical !== false
              ? { lineHeight: style.size * 1.1 }
              : {})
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
    if (o.baseline !== undefined && o.baseline !== 'top' && o.baseline !== 'middle')
      throw invalid("baseline is 'top' or 'middle'");
    const into = o.layer === undefined || o.layer === 'ui' ? ui : o.layer === 'world' ? world : o.layer;
    if (!(into instanceof Sprite) || into.isDisposed) throw invalid("layer is 'ui', 'world' or a sprite");
    into.addChild(node);
    function syncVisibility(): void {
      if (node.isDisposed || generation() !== round) {
        removeText();
        return;
      }
      let next = false,
        inUi = false,
        axisAligned = true;
      for (let current: DisplayObject | undefined = node; current !== undefined; current = current.parent) {
        if (!current.visible || current.alpha === 0) break;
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
          next = true;
          break;
        }
      }
      const wasAligned = alignRaster;
      alignRaster = inUi && axisAligned;
      if (rasterActive !== next) {
        rasterActive = next;
        if (next) {
          changeRevision();
        } else {
          abortRevision('Text is hidden');
        }
        if (label !== undefined) {
          label.display.visible = false;
          label.setRasterActive(next);
          if (next) rasterReleasedAfterFailure = false;
          // Hiding ends the outstanding flight and releases the existing raster. Capture
          // any unsent latest words while inactive, ready for the next reveal.
          if (!next && retainLastText && label.text !== drawn(node.text)) label.text = drawn(node.text);
        }
        if (next) settle();
      }
      if (next && label !== undefined && label.display.visible && (alignRaster || wasAligned !== alignRaster))
        position(label);
    }
    const words = node.text;
    labelVisibility.add(syncVisibility);
    prepareLabelVisibility();
    browser
      .createAtlasLabel({
        text: drawn(words),
        fontSize: size,
        // A column's characters stand one under another, as close as their size.
        ...(vertical === undefined || vertical === false ? {} : { lineHeight: size * 1.1 }),
        color,
        ...(fontFamily === undefined ? {} : { fontFamily }),
        fontWeight,
        italic,
        locale: o.locale ?? (/[぀-ヿ㐀-鿿가-힯]/.test(words) ? 'zh' : 'en')
      })
      .then(
        made => {
          if (gone || node.isDisposed || generation() !== round) {
            made.dispose();
            removeText();
            return;
          }
          label = made;
          // Hidden until it has been measured, so centred words never show at the wrong place first.
          made.display.visible = false;
          node.addChild(made.display);
          made.setRasterActive(rasterActive);
          syncVisibility();
          if (node.text !== words && !(retainLastText && rasterActive && /\S/u.test(words) && /\S/u.test(node.text)))
            made.text = drawn(node.text);
          // What was set while the words were being made.
          if (node.color !== color || node.size !== size)
            made.set({
              ...(retainLastText && made.text !== drawn(node.text) ? { text: drawn(node.text) } : {}),
              color: node.color,
              fontSize: node.size,
              ...(vertical === undefined || vertical === false ? {} : { lineHeight: node.size * 1.1 })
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
