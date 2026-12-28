// Words as the `Label` and the `RichText` of Cocos Creator 3.8 show them, in the boxes of the skins:
//
//   label(ui, { in: frame, centerX: 0, centerY: -40, text: 'Level 3', size: 32, lineHeight: 40, color: 0x5a4632 });
//   label(ui, { in: frame, x: 20, y: 20, width: 300, height: 90, text: story, overflow: 'shrink', align: 'left' });
//
// Lines break where Cocos breaks them, stand where it puts them, and their box is as large as there. `ui.label` draws the
// letters. What it does not have, a canvas draws with the same steps as Cocos, down to its odd ones, and the picture of that
// is laid over the box: a shadow, a line under the words, an outline that is seen through, words that are cut off, and lit
// ones.
import type {
  AssetLease,
  SkinBox,
  SkinLabel,
  SkinLabelLook,
  SkinPartOptions,
  SkinPlace,
  SkinSize,
  SkinUi,
  WritableTexture
} from '@egret/2d';
import { dressed, picture, showIn, type Art, type Dressed, type Picture, type Standing } from './picture.ts';

/**
 * What a label says, and how. What is not given, or is `undefined` or `null`, is as in a new `Label` of Cocos, but for the
 * words, which are none.
 */
export interface LabelLook {
  readonly text?: string | number;
  /** The height of the letters: 40 unless given. */
  readonly size?: number;
  /** How far one line stands below the one before it: 40 unless given, whatever the size. With 0 it is the size. */
  readonly lineHeight?: number;
  readonly color?: number;
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly underline?: boolean;
  /** How far an outline reaches around the letters. */
  readonly stroke?: number;
  readonly strokeColor?: number;
  /** How much of the outline is seen: 1, which is all of it, unless given. */
  readonly strokeAlpha?: number;
  readonly shadow?: Shadow | undefined;
  /** Where lines stand in their box: `'center'` unless given. */
  readonly align?: 'left' | 'center' | 'right';
  /** Where the words stand in a box that is higher: `'middle'` unless given. */
  readonly verticalAlign?: 'top' | 'middle' | 'bottom';
  /**
   * What happens where there is no room. `'none'`, unless given: the box is as large as its words. `'grow'`: lines break in the
   * width of the box, and it is as high as they are. `'clamp'` cuts off what reaches over the box, and `'shrink'` makes the
   * letters smaller until they fit in it. A box that clamps or shrinks is given both its width and its height, for without one
   * of them it has no room, and one that grows is given its width alone.
   */
  readonly overflow?: 'none' | 'clamp' | 'shrink' | 'grow';
  /** Whether `'clamp'` and `'shrink'` break lines: they do unless this is false. */
  readonly wrap?: boolean;
  readonly fontFamily?: string;
  /**
   * Lays the words on with the factors `ONE` and `ONE_MINUS_SRC_ALPHA`, as many games do that were begun in an older Cocos:
   * the rim of the letters is brighter, and the whole box lights up in red, green and blue, whichever the colour has.
   */
  readonly lit?: boolean;
}
/** A shadow, so far to the right and down, and how soft it is. */
export interface Shadow {
  readonly color: number;
  readonly alpha?: number;
  readonly x: number;
  readonly y: number;
  readonly blur: number;
}
const PLAIN = {
  ...{ text: '', size: 40, lineHeight: 40, color: 0xffffff, bold: false, italic: false, underline: false },
  ...{ stroke: 0, strokeColor: 0, strokeAlpha: 1, shadow: undefined, align: 'center', verticalAlign: 'middle' },
  ...{ overflow: 'none', wrap: true, fontFamily: 'Arial', lit: false }
} as const satisfies LabelLook;
type Style = Required<Omit<LabelLook, 'shadow'>> & Pick<LabelLook, 'shadow'>;
const LOOK = Object.keys(PLAIN) as (keyof LabelLook)[];

export type Label = Dressed<LabelLook>;
/** Words in a box, which may hold other parts over them. Words that take another room are there a frame later. */
export function label(ui: SkinUi, options: LabelLook & Standing & SkinPartOptions): Label {
  return dressed<LabelLook>(ui, options, LOOK, (box, look) => {
    const shows = [showIn(ui, box), showIn(ui, box, 1)] as const,
      hide = (from: 0 | 1 = 0): void => shows.slice(from).forEach(show => show(undefined, [], []));
    let pages: readonly AssetLease<WritableTexture>[] = [],
      letters: SkinLabel | undefined,
      asked = 0;
    const draw = (): void => {
      // Where the room of words is that of their box, that has to have some first.
      if ((look.overflow ?? 'none') !== 'none' && !box.isPlaced) return;
      const style: Style = { ...PLAIN, ...look },
        made = plan(style, box.area, ui.density, widthOf),
        { width, height } = made.size,
        isThere = (): boolean => box.area.width === width && box.area.height === height;
      if (!isThere()) {
        // A width that lines break in stays as it was told, so that it still goes with what is around the box.
        box.place({ ...(style.overflow === 'none' && { width }), height });
        // A box of another size has had its words drawn by now, and one that has no place yet has them drawn there.
        if (isThere() || !box.isPlaced) return;
      }
      const turn = ++asked,
        { overflow, underline, shadow, strokeAlpha } = style,
        region = { x: 0, y: 0, width: Math.floor(made.paper.width), height: Math.floor(made.paper.height) },
        // Without words a box has no width, though there is paper for their shadow, and letters may shrink to nothing.
        isSeen = width > 0 && height > 0 && Math.min(region.width, region.height, made.letters) >= 1,
        size = made.letters / made.scale;
      if (
        isSeen &&
        overflow !== 'clamp' &&
        !underline &&
        shadow === undefined &&
        strokeAlpha === 1 &&
        !style.lit &&
        size >= SIZES.least &&
        size <= SIZES.most &&
        !SMALL_PICTURES.test(String(style.text))
      ) {
        const words = wordsOf(style, made);
        // Below what may be in the box already, but for papers, which stay side by side.
        if (letters === undefined)
          box.addChildAt((letters = ui.label({ in: box, loose: true, ...words })), pages.length);
        else letters.set({ ...words, visible: true });
        return hide();
      }
      letters?.set({ visible: false });
      if (!isSeen) return hide();
      const { data } = paint(style, made),
        sheets = style.lit ? [data, lightOf(data)] : [data],
        put = (papers: typeof pages): void => {
          for (const [i, sheet] of sheets.entries()) {
            papers[i]!.value.write(region, sheet);
            const art = papers[i] as unknown as Art;
            shows[i]!(art, [[0, width, 0, 1]], [[0, height, 0, 1]], { exact: true, blend: i === 0 ? 'normal' : 'add' });
          }
          if (!style.lit) hide(1);
        },
        release = (papers: typeof pages): void => papers.forEach(paper => paper.release());
      if (
        pages.length >= sheets.length &&
        pages.every(({ value }) => value.width === region.width && value.height === region.height)
      )
        return put(pages);
      Promise.all(sheets.map(() => ui.game.browser.createWritableTexture(region.width, region.height)))
        .then(papers => {
          if (box.isDisposed || turn !== asked) return release(papers);
          put(papers);
          release(pages);
          pages = papers;
        })
        .catch(ui.onError);
    };
    box.own(() => pages.forEach(paper => paper.release()));
    return draw;
  });
}

/** Little pictures among letters. They take another share of the room in each size, and `ui.label` measures words in units. */
const SMALL_PICTURES = /\p{Extended_Pictographic}/u;
/** How high the letters are that `ui.label` draws, in units. */
const SIZES = { least: 1, most: 512 } as const;
/**
 * A line without the signs that `ui.label` does not take. Those that a canvas shows as wide as a space are one, and half of a
 * sign is the mark for what cannot be read. Those that say which way words go, and all that steer a machine, are left out.
 */
const clean = (line: string): string =>
  line
    .replace(/[\t\v\f\r\u2028\u2029]/g, ' ')
    .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '')
    .replace(/\p{Cs}/gu, '\ufffd');

/**
 * The canvas that all words are measured and drawn with, one after another. It is not told that it will be read often: a browser
 * then draws the rim of letters in another way.
 */
let board: CanvasRenderingContext2D | undefined;
const pen = (): CanvasRenderingContext2D => (board ??= document.createElement('canvas').getContext('2d')!);
/** How wide words are in a font, in pixels. */
type WidthOf = (font: string, words: string) => number;
const widthOf: WidthOf = (font, words) => {
  const board = pen();
  board.font = font;
  return board.measureText(words).width;
};

/** What a label shows, in pixels of its paper, of which `scale` make a unit. */
interface Plan {
  readonly scale: number;
  readonly lines: readonly string[];
  readonly font: string;
  /** The height of the letters, and how far one line stands below the one before it. */
  readonly letters: number;
  readonly step: number;
  readonly paper: SkinSize;
  /** Where the first line begins, has its middle or ends, and where its letters stand. */
  readonly x: number;
  readonly y: number;
  /** The size of the box, in units. */
  readonly size: SkinSize;
}
/** What a box has that is as large as its words. */
const NO_ROOM: SkinSize = { width: 0, height: 0 };
/** The longest side of a paper. */
const LARGEST = 2048;
/** What lies above and below a line, of its height, and how far above its end letters stand in the lowest line, of theirs. */
const SPARE = 0.26;
/** Finds how words fill a box. */
function plan(style: Style, room: SkinSize, density: number, widthOf: WidthOf): Plan {
  const { size, lineHeight, stroke, shadow, overflow, align, verticalAlign } = style,
    paragraphs = String(style.text).split('\n').map(clean),
    isBroken = overflow === 'grow' || (overflow !== 'none' && style.wrap),
    // How much more room what reaches out of the letters needs: on the paper, and in the box, which has none for a shadow.
    lean = style.italic ? size * Math.tan(Math.PI / 15) : 0,
    beyond = (offset: number): number =>
      shadow === undefined ? stroke : Math.max(stroke, offset + shadow.blur + stroke),
    [left, top] = [beyond(-(shadow?.x ?? 0)), beyond(-(shadow?.y ?? 0))],
    [across, down] = [left + beyond(shadow?.x ?? 0) + lean, top + beyond(shadow?.y ?? 0)],
    fontOf = (letters: number): string =>
      `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}${letters}px ${style.fontFamily}`,
    // Letters without a height have lines without one.
    stepOf = (letters: number): number => (lineHeight === 0 || size === 0 ? letters : (lineHeight * letters) / size),
    // `held` is the box, or the paper that was too large: letters that shrink go by that one then, as if it were in units.
    attempt = (scale: number, held: SkinSize): Plan => {
      const [wide, high] = [room.width * scale, room.height * scale],
        measured = (letters: number) => (words: string) => widthOf(fontOf(letters), words),
        linesOf = (letters: number): string[] =>
          isBroken ? paragraphs.flatMap(one => broken(one, wide, measured(letters))) : paragraphs;
      let letters = size * scale;
      if (overflow === 'shrink' && isBroken) {
        let [fits, most] = [0, Math.floor(letters + 1)];
        while (fits < most) {
          const middle = (fits + most + 1) >> 1;
          if (linesOf(middle).length * stepOf(middle) <= high) fits = middle;
          else most = middle - 1;
        }
        letters = Math.max(1, fits);
      } else if (overflow === 'shrink') {
        const longest = Math.max(...paragraphs.map(measured(letters))),
          tall = paragraphs.length * stepOf(letters);
        letters = Math.floor(
          letters * Math.min(1, ((held.width - across) * scale) / longest, (held.height * scale) / tall)
        );
      }
      const lines = linesOf(letters),
        step = stepOf(letters),
        longest = overflow === 'none' ? Math.max(...lines.map(measured(letters))) : 0,
        tall = (lines.length + SPARE) * step,
        isHeld = overflow === 'clamp' || overflow === 'shrink',
        paper = {
          width: overflow === 'none' ? longest + across * scale : wide,
          height: isHeld ? high : tall + down * scale
        },
        // The paper has no more pixels than that, and what is over is cut off.
        [last, end] = [Math.min(LARGEST, paper.width) - across, Math.min(LARGEST, paper.height) - down],
        free = end - letters - step * (lines.length - 1);
      return {
        ...{ scale, lines, font: fontOf(letters), letters, step, paper },
        x: left + { left: 0, center: last / 2, right: last }[align],
        y:
          top +
          letters * (1 - SPARE / 2) +
          { top: 0, middle: free / 2, bottom: free - (letters * SPARE) / 2 }[verticalAlign],
        size: {
          width: overflow === 'none' ? longest / scale + 2 * stroke + lean : room.width,
          height: isHeld ? room.height : tall / scale + 2 * stroke
        }
      };
    };
  // Letters are drawn as large as they are seen, but no larger than 100 pixels unless they are asked for.
  let made = attempt(Math.max(1, density * size > 100 && size < 100 ? 100 / size : density), room);
  for (let tries = 1; tries <= 4; tries++) {
    const most = Math.max(made.paper.width, made.paper.height);
    if (most <= LARGEST) break;
    made = attempt(tries === 4 ? 1 : Math.max(1, (made.scale * LARGEST) / most), made.paper);
  }
  const { width, height } = made.paper;
  return { ...made, paper: { width: Math.min(LARGEST, width), height: Math.min(LARGEST, height) } };
}

const drops = new Map<string, number>();
/** How far the line that letters stand on lies below the middle of their font, where `ui.label` puts the middle of a line. */
function dropOf(font: string, letters: number): number {
  const known = drops.get(font);
  if (known !== undefined) return known;
  const board = pen(),
    [middle, foot] = (['middle', 'alphabetic'] as const).map(line => {
      [board.font, board.textBaseline] = [font, line];
      return board.measureText('H').actualBoundingBoxAscent;
    }) as [number, number],
    // Some canvases do not tell. `ui.label` takes the same then.
    drop = Number.isFinite(foot - middle) ? foot - middle : letters * 0.36;
  drops.set(font, drop);
  return drop;
}
/** The same words for `ui.label`: lines that are broken already, and where they begin, have their middle or end. */
function wordsOf(style: Style, { scale, lines, font, letters, step, x, y, size }: Plan): SkinLabelLook & SkinPlace {
  const { color, bold, italic, stroke, strokeColor, align, fontFamily } = style,
    across = x / scale;
  return {
    ...{ text: lines.join('\n'), size: letters / scale, lineSpacing: (step - letters) / scale },
    ...{ color, bold, italic, stroke, strokeColor, align, fontFamily },
    y: (y - letters / 2 - dropOf(font, letters)) / scale,
    x: align === 'left' ? across : undefined,
    centerX: align === 'center' ? across - size.width / 2 : undefined,
    right: align === 'right' ? size.width - across : undefined
  };
}

// One step of Cocos knows fewer letters than the others, which leave some out as well: a line may end inside of a word.
const WORD = /[0-9A-Za-zÄÖÜßàâäç-êîôöùûüЁА-яё]+|\S/,
  LETTER = '[0-9A-Za-zÀ-ÄÆÈ-ÊÌÍÑ-ÖÙÚÜÝß-äæ-êì-ïñ-öù-ýĂ-яёẠ-ỹ]',
  LAST_WORD = new RegExp(`(?:${LETTER}+|\\S)$`),
  LAST_LETTERS = new RegExp(`${LETTER}*$`),
  IS_LETTER = new RegExp(`^${LETTER}`),
  NEVER_FIRST = /^[!,.:;'}\]%?>、‘“》？。，！]/;
/** Breaks a line that is too long. The first one keeps the spaces at its ends. */
function broken(text: string, room: number, widthOf: (words: string) => number): string[] {
  const lines: string[] = [];
  let rest = text;
  for (let all = widthOf(rest); all > room && rest.length > 1; all = widthOf(rest)) {
    const at = cut(rest, all, room, widthOf);
    lines.push(rest.slice(0, at));
    rest = rest.slice(at);
  }
  return [...lines, rest].map((line, i) => (i === 0 ? line : line.trim())).filter((line, i) => i === 0 || line !== '');
}
/**
 * How much of a text goes into a line. It looks from where the line would end if all letters were as wide, goes on word by
 * word, and takes the width of a line for what is lost with it. So it is told the same places as Cocos is.
 */
function cut(text: string, all: number, room: number, widthOf: (words: string) => number): number {
  const from = (at: number): string => text.slice(whole(text, at)),
    before = (at: number): number => all - widthOf(from(at));
  let at = Math.floor((text.length * room) / all),
    width = before(at);
  for (let i = 0; i < 100 && width > room; i++) width = before((at = Math.floor((at * room) / width)));
  for (let i = 0, next = at; i < 100 && width <= room && from(next) !== ''; i++) {
    at = next;
    next += WORD.exec(from(next))?.[0].length ?? 1;
    width = before(next);
  }
  at = whole(text, Math.max(1, at));
  // Some signs begin no line, so the word before them goes along.
  if (NEVER_FIRST.test(from(at)))
    at = whole(text, Math.max(1, at - (LAST_WORD.exec(text.slice(0, at))?.[0].length ?? 0)));
  const [half] = LAST_LETTERS.exec(text.slice(0, at))!;
  return IS_LETTER.test(from(at)) && half.length < at ? at - half.length : at;
}
/** A place in a text, or the end of the sign that it lies in: some are made of several letters. */
function whole(text: string, at: number): number {
  let end = at;
  while (end < text.length && (/[\udc00-\udfff\u200d]/.test(text[end]!) || text[end - 1] === '\u200d')) end++;
  return end;
}

const css = (color: number, alpha = 1): string =>
  `rgba(${color >> 16}, ${(color >> 8) & 255}, ${color & 255}, ${alpha})`;
/** Draws words on the board, and reads them from there. */
function paint(style: Style, { scale, lines, font, letters, step, paper, x, y }: Plan): ImageData {
  const board = pen(),
    { color, stroke, strokeColor, strokeAlpha, shadow, align } = style,
    write = (words: string, below: number): void => {
      if (shadow !== undefined) {
        board.shadowColor = css(shadow.color, shadow.alpha);
        [board.shadowOffsetX, board.shadowOffsetY, board.shadowBlur] = [
          shadow.x * scale,
          shadow.y * scale,
          shadow.blur * scale
        ];
        board.fillText(words, x, below);
      }
      if (stroke > 0) {
        board.shadowOffsetX = board.shadowOffsetY = board.shadowBlur = 0;
        board.strokeText(words, x, below);
      }
      if (shadow === undefined || stroke > 0) board.fillText(words, x, below);
    };
  // This makes it empty, and takes back all that was set.
  [board.canvas.width, board.canvas.height] = [paper.width, paper.height];
  const { width, height } = board.canvas;
  Object.assign(board, {
    font,
    textAlign: align,
    lineJoin: 'round',
    lineWidth: 2 * stroke * scale,
    strokeStyle: css(strokeColor, strokeAlpha)
  });
  // What is clear has a colour all the same, which the rim of a letter fades to.
  board.fillStyle = css(stroke > 0 ? strokeColor : color, 0.004);
  board.fillRect(0, 0, width, height);
  board.fillStyle = css(color);
  for (const [i, words] of lines.entries()) {
    // Several lines with a shadow are drawn twice, so that none lies on the letters of another.
    if (shadow !== undefined && lines.length > 1) write(words, y + i * step);
    if (!style.underline) continue;
    const long = board.measureText(words).width;
    board.fillRect(x - long * { left: 0, center: 0.5, right: 1 }[align], y + i * step + letters / 8, long, 2 * scale);
  }
  for (const [i, words] of lines.entries()) write(words, y + i * step);
  return board.getImageData(0, 0, width, height);
}

/**
 * What lit words give beside their picture, which lets through what lies under them. A dot of theirs gives all of its colour,
 * however clear it is, and the paper has a trace of the colour all over.
 */
export function lightOf(data: Uint8ClampedArray): Uint8ClampedArray {
  const light = data.slice();
  for (let i = 3; i < light.length; i += 4) {
    const clear = 1 - light[i]! / 255;
    for (let channel = i - 3; channel < i; channel++) light[channel]! *= clear;
    light[i] = 255;
  }
  return light;
}

/** Words of one look. Several of them are `text` for `ui.label` as well. */
export interface RichWords
  extends Pick<
    LabelLook,
    'size' | 'color' | 'bold' | 'italic' | 'underline' | 'stroke' | 'strokeColor' | 'strokeAlpha'
  > {
  readonly text: string;
  readonly alpha?: number;
  readonly link?: string;
}
/** A picture among words. Of its size, a side that is not given goes with the other one, or with the height of a line. */
export interface RichPicture {
  readonly picture: string;
  readonly width?: number;
  readonly height?: number;
  /** Where it stands in its line: at the bottom unless given. */
  readonly align?: 'top' | 'center' | 'bottom';
  /** How far it is moved from there: to the right and up. */
  readonly offset?: readonly [x: number, y: number];
  readonly link?: string;
}
type Run = RichWords | RichPicture;

const COLORS: Readonly<Record<string, string>> = {
    ...{ white: 'ffffff', gray: '7f7f7f', black: '000000', red: 'ff0000', green: '00ff00', blue: '0000ff' },
    ...{ cyan: '00ffff', magenta: 'ff00ff', yellow: 'ffff00', transparent: '00000000' }
  },
  SIGNS: Readonly<Record<string, string>> = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&apos;': "'" };
/** A colour by its name or its digits, of which there are three to eight. What is no colour is not seen. */
function shadeOf(name: string): { readonly color: number; readonly alpha: number } {
  const digits = COLORS[name.toLowerCase()] ?? name.replace(/^#/, ''),
    whole = /^.{3,4}$/.test(digits) ? digits.replace(/./g, '$&$&') : digits,
    value = Number(`0x${whole}${whole.length === 6 ? 'ff' : ''}`);
  return { color: value >>> 8, alpha: (value & 255) / 255 };
}
/**
 * Reads the marks of a `RichText`: `color`, `size`, `outline`, `b`, `i`, `u`, `on`, `br` and `img`. A `link` is the name that
 * `click` gives, and after a space its `param`.
 */
export function richRuns(markup: string): Run[] {
  const runs: Run[] = [],
    open: Omit<RichWords, 'text'>[] = [{}],
    say = (words: string): void => {
      if (words !== '')
        runs.push({ ...open.at(-1)!, text: words.replace(/&(?:lt|gt|amp|quot|apos);/g, sign => SIGNS[sign]!) });
    };
  let from = 0;
  for (const { index, 0: whole, 1: mark } of markup.matchAll(/<([^<>]*)>/g)) {
    say(markup.slice(from, mark === '' ? index + whole.length : index));
    from = index + whole.length;
    const [, name = '', more = ''] =
        /^\s*(\/|br\s*\/|img|outline|(?:color|size)\s*=|on|[bui])\s*(.*)$/s.exec(mark!) ?? [],
      // What `color=` and `size=` are given stands before what else is said.
      value = /^\S*/.exec(more)![0],
      given = new Map([...more.matchAll(/(\w+)\s*=\s*("[^"]*"|'[^']*'|[^\s/]+)/g)].map(one => [one[1]!, one[2]!])),
      word = (key: string): string | undefined => given.get(key)?.replace(/^["']|["']$/g, ''),
      // In quotes it is none.
      number = (key: string): number | undefined => Number.parseInt(given.get(key) ?? '') || undefined,
      [click, param] = [word('click'), word('param')],
      link = click !== undefined && { link: param === undefined ? click : `${click} ${param}` };
    if (name === '/') {
      if (open.length > 1) open.pop();
      continue;
    }
    if (name.startsWith('br')) {
      runs.push({ text: '\n' });
      continue;
    }
    if (name === 'img') {
      const [src, width, height] = [word('src'), number('width'), number('height')],
        align = word('align')?.toLowerCase(),
        offset = given
          .get('offset')
          ?.split(',')
          .map(one => Number.parseFloat(one) || 0);
      if (src !== undefined)
        runs.push({
          picture: src,
          ...(width && { width }),
          ...(height && { height }),
          ...((align === 'top' || align === 'center') && { align }),
          ...(offset && { offset: offset.length > 1 ? [offset[0]!, offset[1]!] : [0, offset[0]!] }),
          ...link
        });
      // It opens a mark that nothing closes, so what is around it goes on for one mark longer.
      open.push(open.at(-1)!);
      continue;
    }
    const letters = Number.parseInt(value),
      rim = name === 'outline' && shadeOf(given.get('color') ?? 'white');
    open.push({
      ...open.at(-1)!,
      ...(name.startsWith('color') && value !== '' && shadeOf(value)),
      ...(name.startsWith('size') && letters > 0 && { size: letters }),
      ...(rim && { stroke: number('width') ?? 1, strokeColor: rim.color, strokeAlpha: rim.alpha }),
      ...(name === 'b' && { bold: true }),
      ...(name === 'i' && { italic: true }),
      ...(name === 'u' && { underline: true }),
      ...link
    });
  }
  // What follows the last mark is outside the one that is still open.
  if (open.length > 1) open.pop();
  say(markup.slice(from));
  return runs;
}

/** What stands in a line, each so far from where it begins, and how wide the line is. */
interface Row {
  width: number;
  readonly parts: { readonly run: Run; readonly x: number }[];
}
const ALONE =
    '\\s\\u1100-\\u11ff\\u2190-\\u2195\\u2605\\u2606\\u203b\\u3000-\\u30ff\\u3130-\\u318f\\u3400-\\u9fff\\ua960-\\ua97f\\uac00-\\ud7ff\\uff00-\\uffef',
  WORDS = new RegExp(`[${ALONE}]|[^${ALONE}]+`, 'g');
/** Sets out words and pictures in lines, which are no longer than the room unless that is 0. */
function rowsOf(runs: readonly Run[], room: number, widthOf: (run: Run) => number): Row[] {
  const rows: Row[] = [{ width: 0, parts: [] }],
    turn = (): void => void rows.push({ width: 0, parts: [] }),
    put = (run: Run): void => {
      const row = rows.at(-1)!;
      row.parts.push({ run, x: row.width });
      row.width += widthOf(run);
    },
    isOver = (width: number): boolean => room > 0 && width > room;
  for (const run of runs) {
    if ('picture' in run) {
      if (isOver(rows.at(-1)!.width + widthOf(run))) turn();
      put(run);
      continue;
    }
    const wide = (text: string): number => widthOf({ ...run, text }),
      pieces = run.text
        .split('\n')
        .flatMap(one => (wide(one) < LARGEST ? one : cutLong(one, room || LARGEST - 0.1, wide)));
    for (const [i, piece] of pieces.entries()) {
      if (i > 0) turn();
      if (piece === '') continue;
      const row = rows.at(-1)!;
      let rest = piece;
      if (row.width > 0 && !isOver(row.width) && isOver(row.width + wide(rest))) {
        // As many of its words as still go there, each measured by itself.
        let [width, taken] = [row.width, ''];
        for (const word of rest.match(WORDS)!) {
          const next = width + wide(word);
          if (isOver(next)) break;
          [width, taken] = [next, taken + word];
        }
        if (taken !== '') put({ ...run, text: taken });
        // Cocos goes by what it has measured: an outline, or letters that lean, add their part to each word.
        row.width = width;
        rest = rest.slice(taken.length);
        turn();
      }
      for (const [k, line] of (isOver(wide(rest)) ? broken(rest, room, wide) : [rest]).entries()) {
        if (k > 0) turn();
        put({ ...run, text: line });
      }
    }
  }
  return rows;
}
/** Breaks a line of a rich text that is longer than the longest paper. Its end is left for `broken`, which goes by other rules. */
function cutLong(text: string, room: number, widthOf: (words: string) => number): string[] {
  const lines: string[] = [];
  let [from, to] = [0, text.length / 2];
  const line = (): string => text.slice(from, to);
  while (to >= 2 && widthOf(line()) > room) to /= 2;
  for (;;) {
    while (widthOf(line()) < room) to++;
    while (line().length > 1 && widthOf(line()) > room) to--;
    const [half] = LAST_LETTERS.exec(line())!;
    if (half.length < line().length) to -= half.length;
    lines.push(line());
    [from, to] = [to, to + line().length];
    if (widthOf(text.slice(to)) < LARGEST && widthOf(line()) < room)
      return [...lines, line(), text.slice(to)].filter(one => one !== '');
  }
}

/**
 * What a rich text says, and how. What is not given, or is `undefined` or `null`, is as in a new `RichText` of Cocos, but for
 * the words, which are none.
 */
export interface RichLook {
  /** Words with marks, see `richRuns`. */
  readonly text?: string;
  /** The height of the letters: 40 unless given. */
  readonly size?: number;
  /** How far one line stands below the one before it: 40 unless given. */
  readonly lineHeight?: number;
  readonly color?: number;
  /** Where lines stand in their box: `'left'` unless given. */
  readonly align?: 'left' | 'center' | 'right';
  /** Where letters stand in a line that is higher: `'top'` unless given. */
  readonly verticalAlign?: 'top' | 'middle' | 'bottom';
  readonly fontFamily?: string;
  /** Called with the `link` of the words or the picture that is tapped. */
  readonly onLink?: ((link: string) => void) | undefined;
}
const RICH = ['text', 'size', 'lineHeight', 'color', 'align', 'verticalAlign', 'fontFamily', 'onLink'] as const;
export type Rich = Dressed<RichLook>;
/** Words of several looks, and pictures between them. Lines break in a box that is given a width. */
export function rich(ui: SkinUi, options: RichLook & Standing & SkinPartOptions): Rich {
  return dressed<RichLook>(ui, options, RICH, (box, look, ask) => {
    const words: Label[] = [],
      pictures: Picture[] = [],
      links = new Map<SkinBox, string>();
    let own: number | undefined,
      isHeard = false;
    const next = <Look extends object>(
      all: Dressed<Look>[],
      at: number,
      make: (ui: SkinUi, options: Look & SkinPartOptions) => Dressed<Look>,
      look: Look & SkinPlace
    ): Dressed<Look> => {
      // One that is there keeps its words until the others are drawn.
      if (all[at] === undefined) all.push(make(ui, { in: box, ...look }));
      else all[at].set(look);
      return all[at]!;
    };
    const draw = (): void => {
      const { width: held } = box.spot,
        isHeld = held !== undefined && held !== own;
      if (isHeld && !box.isPlaced) return;
      const { text = '', align = 'left', onLink, ...given } = look,
        style = { ...PLAIN, verticalAlign: 'top', ...given, align: 'left' } as const,
        { lineHeight } = style,
        room = isHeld ? box.area.width : 0,
        runs = richRuns(text),
        sizeOf = ({ picture, width, height = lineHeight }: RichPicture): SkinSize => {
          const art = ui.pictures.art(picture)?.value;
          return { width: width ?? (art === undefined ? 0 : (art.width * height) / art.height), height };
        },
        rows = rowsOf(runs, room, run =>
          'picture' in run ? sizeOf(run).width : plan({ ...style, ...run }, NO_ROOM, ui.density, widthOf).size.width
        ),
        wide = room || Math.max(...rows.map(row => row.width));
      ask(runs.flatMap(run => ('picture' in run ? run.picture : [])));
      let [i, k] = [0, 0];
      links.clear();
      box.together(() => {
        for (const [n, row] of rows.entries())
          for (const { run, x } of row.parts) {
            const from = x + (wide - row.width) * { left: 0, center: 0.5, right: 1 }[align],
              top = n * lineHeight;
            let part: SkinBox;
            if ('picture' in run) {
              const { width, height } = sizeOf(run),
                // It is told of one that is there, for it would ask for another by itself.
                name = ui.pictures.art(run.picture) && run.picture,
                [right, up] = run.offset ?? [0, 0],
                // The room for the letters, which ends as far below a line as it begins above it.
                y =
                  top +
                  (lineHeight * SPARE) / 2 +
                  (lineHeight - height) * { top: 0, center: 0.5, bottom: 1 }[run.align ?? 'bottom'];
              part = next(pictures, k++, picture, { picture: name, width, height, x: from + right, y: y - up });
            } else {
              const { alpha = 1, link: _, ...one } = run,
                shown = { ...style, ...one };
              part = next(words, i++, label, { ...shown, alpha, x: from, y: top - shown.stroke });
            }
            if (run.link !== undefined) links.set(part, run.link);
          }
        for (const extra of [...words.splice(i), ...pictures.splice(k)]) extra.dispose();
      });
      if (room === 0) own = wide;
      box.place({ ...(room === 0 && { width: wide }), height: (rows.length + SPARE) * lineHeight });
      if (isHeard || onLink === undefined || links.size === 0) return;
      isHeard = true;
      ui.onTap(box, ({ payload: { globalX, globalY } }) => {
        const touched = [...links].filter(([part]) => {
          const { x, y } = part.globalToLocal(globalX, globalY);
          return x >= 0 && y >= 0 && x <= part.area.width && y <= part.area.height;
        });
        // What is called may write other words, or take the box away.
        for (const [, link] of touched) if (!box.isDisposed) look.onLink?.(link);
      });
    };
    return draw;
  });
}
