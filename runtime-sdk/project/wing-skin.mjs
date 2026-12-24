// SPDX-License-Identifier: Apache-2.0
// The skin UI of a native game. The interface is the engine's own, and so is every option that the game gives. What it
// would ask a page for comes from the player: the room that words take, what they are typed into, and font files.
import {parseBitmapFont} from '@egret/engine/bitmapfont';
import {createSkinUi} from '@egret/native-play3d-session';

const FONT = /^(italic )?(bold |\d+ )?(\d*\.?\d+(?:e[-+]?\d+)?)px ([^]+)$/;
// Words up to this long are remembered: a line is broken by measuring its pieces again and again.
const SHORT = 64, KEPT = 8192;
// The sizes, in pixels of the raster, and the length that every player draws.
const LARGEST = 256, LONGEST = 4000;
// Where the middle of a canvas is in a font is written in the font: half of what its square has above the line of the
// letters less what it has below. A player tells the room of a line instead, which is another. The usual fonts are known
// by that room, and by the width of an H where several have the same.
const KNOWN = [
  // Roboto, Arial, Times New Roman, Verdana, Georgia, Courier New, Menlo, Helvetica, and Helvetica as Apple's fonts tell it.
  [.9277, .2441, .25], [.9053, .2119, .2757], [.8911, .2163, .2626], [1.0054, .21, .2873],
  [.917, .2192, .2772], [.8333, .3, .2648], [.9282, .2363, .2598], [.92, .23, .3153], [.77, .23, .3153],
  // Tahoma, Trebuchet MS, Impact, Comic Sans MS, Futura, Gill Sans and its bold, Chalkboard SE, Arial Rounded MT Bold,
  // Arial Unicode MS and Apple SD Gothic Neo.
  [1.0005, .2065, .2873], [.939, .2222, .2824], [1.0088, .2109, .3761], [1.1021, .2915, .2384], [1.0388, .2599, .2531],
  [.918, .2305, .2502], [.9229, .2349, .245], [1.1315, .2829, .276], [.9463, .2109, .2762], [1.0688, .271, .2762], [.9, .3, .25],
  // Courier New as Android has it.
  [.8286, .2725, .2526],
  // Wawati, Weibei, Hannotate and HanziPen, then PingFang, Yuanti, Songti, Kaiti and the other Chinese fonts of Apple,
  // the older of them, and Yuppy.
  [1.06, .34, .31, .647], [1.06, .34, .38, .679], [1.06, .34, .2077, .639], [1.06, .34, .1245, .643], [1.06, .34, .36],
  [.86, .14, .36], [.854, .216, .2981]
];
// The room of the fonts of Android, and the names under which it has one. A page there that is in Chinese takes the Chinese
// font of the phone for any other name, `sans-serif` too, and has the middle of that font, half of a square of .88 and .12.
const ANDROID = [.9277, .2441], SQUARE = .38;
const ON_ANDROID = new Set(['system-ui', 'arial', 'helvetica', 'tahoma', 'verdana', 'georgia', 'times', 'times new roman', 'palatino',
  'baskerville', 'goudy', 'monospace', 'courier', 'courier new', 'monaco']);
const ANY_FONT = new Set(['sans-serif', 'serif', 'cursive', 'fantasy']);
function namesFontOfAndroid(list) {
  for (const entry of list.split(',')) {
    const name = entry.trim().replace(/^(["'])(.*)\1$/, '$2').toLowerCase();
    if (ON_ANDROID.has(name) || ANY_FONT.has(name)) return ON_ANDROID.has(name);
  }
  return false;
}

/**
 * Measures words as a canvas would, with the raster that draws the player's labels and at their density, so that a line
 * breaks where it does in the drawn words. `language` is that of the page that the game would have.
 */
export function wingMeasureText(raster, density, language = 'zh') {
  const fonts = new Map(), widths = new Map(), middles = new Map();
  function faceOf(font) {
    let face = fonts.get(font);
    if (face === undefined) {
      const [, italic, weight = '', size, fontFamily] = FONT.exec(font) ?? [];
      if (!(size > 0)) throw TypeError('Expected a font such as bold 24px sans-serif');
      const scale = Math.max(1 / size, Math.min(density, LARGEST / size));
      face = {scale, size:Number(size), run:{fontFamily, size:size * scale, italic:italic !== undefined,
        weight:weight === 'bold ' ? 700 : Number(weight) || 400}};
      if (fonts.size >= 256) fonts.clear();
      fonts.set(font, face);
    }
    return face;
  }
  /** How far the middle of a canvas is above the line of the letters, in parts of the size. */
  function middleOf({run:{fontFamily, weight, italic}}) {
    const key = [fontFamily, weight, italic].join('\n');
    let middle = middles.get(key);
    if (middle !== undefined) return middle;
    const [letter, bar] = raster.measureTextInk(['H', '\uff5c'].map(text => ({text, fontFamily, weight, italic, size:LARGEST})));
    const {ascent, descent} = letter, near = (a, b) => Math.abs(a / LARGEST - b) < .002;
    // The upright bar of a Chinese font fills its square from the top to the bottom. One of another font, which has other
    // room for its line, says nothing of this one.
    const own = bar.ascent === ascent && bar.descent === descent && bar.bottom - bar.top > LARGEST / 2;
    const has = ([up, down]) => near(ascent, up) && near(descent, down);
    // HarmonyOS Sans has the room of Android's fonts, but capitals of .732, where Roboto has .711, and a square of .85 and .15.
    middle = has(ANDROID) && Math.abs(letter.top / LARGEST + .732) < .004 ? .35 :
      has(ANDROID) && language !== 'en' && !namesFontOfAndroid(fontFamily) ? SQUARE :
      KNOWN.find(font => has(font) && (font[3] === undefined || near(letter.width, font[3])))?.[2] ??
      (own ? -(bar.top + bar.bottom) / 2 / LARGEST : ascent + descent > 0 ? (ascent - descent) / (ascent + descent) / 2 : 0);
    middles.set(key, middle);
    return middle;
  }
  // Half of a pair, as where words are cut to appear one by one, is drawn as a mark of its own.
  const drawn = text => text.replace(/[\0\ud800-\udfff]/gu, '\ufffd');
  function widthOf(text, font) {
    if (text === '') return 0;
    const key = text.length <= SHORT ? font + '\n' + text : undefined;
    let width = widths.get(key);
    if (width !== undefined) return width;
    const {scale, run} = faceOf(font), runs = [], shown = drawn(text);
    for (let from = 0, to; from < shown.length; from = to) {
      to = Math.min(shown.length, from + LONGEST);
      if (to < shown.length && /[\ud800-\udbff]/.test(shown[to - 1])) to--;
      runs.push({...run, text:shown.slice(from, to)});
    }
    width = 0;
    for (let i = 0; i < runs.length; i += 8) for (const part of raster.measureText(runs.slice(i, i + 8))) width += part / scale;
    if (key !== undefined) {
      if (widths.size >= KEPT) widths.clear();
      widths.set(key, width);
    }
    return width;
  }
  return (text, font, _locale, baseline) => ({
    get width(){return widthOf(text, font);},
    get actualBoundingBoxAscent() {
      const face = faceOf(font), [{top}] = raster.measureTextInk([{...face.run, text:drawn(text).slice(0, LONGEST)}]);
      return -top / face.scale - (baseline === 'middle' ? face.size * middleOf(face) : 0);
    }
  });
}

function language() {
  try { return Intl.DateTimeFormat().resolvedOptions().locale || 'en'; }
  catch { return 'en'; }
}

/** `createSkinUi` for a game whose session gives what a page would: see `wingMeasureText` and `wingTextInputs`. */
export function wingSkinUi({measureText, textInput, readText, report}) {
  return function createNativeSkinUi(game, options = {}) {
    const urlOf = options.picture ?? (name => name), onError = options.onError ?? report;
    // Fonts that have been read stand before those of the game, and the pictures of their letters have names of their own.
    const fonts = Object.create(options.fonts ?? null), pages = new Map();
    const ui = createSkinUi(game, {
      ...options, fonts,
      picture:name => pages.get(name) ?? urlOf(name),
      locale:options.locale ?? language(),
      measureText:options.measureText ?? measureText,
      textInput:options.textInput ?? textInput({onError}),
      onError
    });
    const {pictures} = ui, load = pictures.loadFonts, reading = new Map();
    async function read(name) {
      const url = urlOf(name);
      // A name without an address is told by the interface itself.
      if (url === undefined) return;
      const data = await readText(url), picture = `font picture of ${name}`;
      pages.set(picture, url.replace(/[^/]*$/, parseBitmapFont(data).pages[0]));
      fonts[name] = {picture, data};
    }
    // A page fetches the file of a font. Here it is read from the package before the interface asks for it.
    pictures.loadFonts = async (names, came) => {
      const all = [...new Set(names)];
      await Promise.all(all.map(name => {
        if (fonts[name] !== undefined || pictures.glyphs(name) !== undefined) return undefined;
        if (!reading.has(name)) reading.set(name, read(name).finally(() => reading.delete(name)));
        return reading.get(name);
      }));
      return load.call(pictures, all, came);
    };
    return ui;
  };
}
