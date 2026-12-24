// SPDX-License-Identifier: Apache-2.0
// The canvas that a native game paints pictures on. It has the calls of a 2D canvas in a page and draws the same with
// them, on straight RGBA pixels, one shape after another. Frames themselves always go through the native Egret renderer.
import { base64Of } from './native-codec.mjs';
import { boundsOf, holds, IDENTITY, invert, multiply, Outline, Path2D, scan, strokeOf } from './native-path.mjs';
import {
  blur,
  CanvasGradient,
  EVERYWHERE,
  OPERATIONS,
  paintRow,
  pictureOf,
  readColor,
  shadowOf,
  writeColor
} from './native-paint.mjs';
import { encodePng } from './native-png.mjs';

export { Path2D };

const failure = (name, message) => Object.assign(new Error(message), { name });
function dimensions(w, h) {
  if (![w, h].every(n => Number.isInteger(n) && n >= 0 && n <= 4096) || w * h > 4194304)
    throw new RangeError('Wing surface exceeds 4 megapixels or 4096 per side');
}
const isEmpty = ([left, top, right, bottom]) => left >= right || top >= bottom;
const meet = ([a, b, c, d], [e, f, g, h]) => [Math.max(a, e), Math.max(b, f), Math.min(c, g), Math.min(d, h)];
const grown = ([left, top, right, bottom], by) => [left - by, top - by, right + by, bottom + by];

// A shape tells the pixels that it touches, `box`, and how much of each it covers, `rows`: see `scan`.
const polygons = (lines, isEvenOdd = false) => ({
  box: boundsOf(lines),
  rows: (box, row, all) => scan(lines, isEvenOdd, box, row, all)
});
/** A box that lies straight. Its edges may be anywhere between the pixels. */
function straight(left, top, right, bottom) {
  if (left > right) [left, right] = [right, left];
  if (top > bottom) [top, bottom] = [bottom, top];
  // Sums of parts of a unit end a little beside a whole pixel.
  [left, top, right, bottom] = [left, top, right, bottom].map(at =>
    Math.abs(at - Math.round(at)) < 1e-5 ? Math.round(at) : at
  );
  const box = [Math.floor(left), Math.floor(top), Math.ceil(right), Math.ceil(bottom)],
    share = (from, to, at) => Math.max(0, Math.min(to, at + 1) - Math.max(from, at));
  return {
    box,
    rows(within, row, all) {
      const [x, y, u, v] = all ? within : meet(within, box);
      if (x >= u) return;
      const across = Float32Array.from({ length: u - x }, (_, i) => share(left, right, x + i)),
        isWhole = across.every(value => value === 1);
      for (let line = y; line < v; line++) {
        const down = share(top, bottom, line);
        row(line, x, u, down === 1 ? (isWhole ? undefined : across) : across.map(value => value * down));
      }
    }
  };
}
/** What covers as much as the alpha of a picture tells, such as words. */
const stencil = ({ data, width, height, left, top }) => ({
  box: [left, top, left + width, top + height],
  rows(within, row, all) {
    const [x, y, u, v] = all ? within : meet(within, this.box),
      cover = new Float32Array(Math.max(0, u - x));
    for (let line = y; line < v; line++) {
      for (let i = 0; i < cover.length; i++) {
        const [px, py] = [x + i - left, line - top];
        cover[i] = px < 0 || py < 0 || px >= width || py >= height ? 0 : data[(py * width + px) * 4 + 3] / 255;
      }
      row(line, x, u, cover);
    }
  }
});

const FONT =
  /^\s*((?:(?:normal|italic|oblique|small-caps|bold|bolder|lighter|\d{1,4})\s+)*)(\d*\.?\d+)(px|pt)(?:\s*\/\s*\S+)?\s+(\S[^]*?)\s*$/i;
function readFont(text) {
  const [, looks, size, unit, family] = FONT.exec(text) ?? [];
  if (!(size > 0)) return undefined;
  const given = /\b(bolder|bold|lighter|\d{1,4})\b/i.exec(looks)?.[1].toLowerCase(),
    weight = given === undefined ? 400 : ({ bold: 700, bolder: 700, lighter: 300 }[given] ?? Number(given));
  if (!(weight >= 1 && weight <= 1000)) return undefined;
  return { text, size: size * (unit === 'px' ? 1 : 4 / 3), weight, italic: /italic|oblique/i.test(looks), family };
}

// What a canvas may be told, how it is first, and what a value is taken as. One that is none of its kind changes nothing.
const oneOf =
  (...names) =>
  value =>
    names.includes(value) ? value : undefined;
const above = low => value => (Number(value) > low && Number.isFinite(Number(value)) ? Number(value) : undefined);
const finite = value => (Number.isFinite(Number(value)) ? Number(value) : undefined);
const style = value => (typeof value?.paint === 'function' ? value : readColor(value));
const STATE = {
  fillStyle: [[0, 0, 0, 1], style],
  strokeStyle: [[0, 0, 0, 1], style],
  globalAlpha: [1, value => (value >= 0 && value <= 1 ? Number(value) : undefined)],
  globalCompositeOperation: [
    'source-over',
    value => {
      if (['hue', 'saturation', 'color', 'luminosity'].includes(value))
        throw failure('NotSupportedError', `A native canvas does not mix colours by "${value}"`);
      return OPERATIONS.has(value) ? value : undefined;
    }
  ],
  lineWidth: [1, above(0)],
  lineCap: ['butt', oneOf('butt', 'round', 'square')],
  lineJoin: ['miter', oneOf('miter', 'round', 'bevel')],
  miterLimit: [10, above(0)],
  lineDashOffset: [0, finite],
  font: [readFont('10px sans-serif'), readFont],
  textAlign: ['start', oneOf('start', 'end', 'left', 'right', 'center')],
  textBaseline: ['alphabetic', oneOf('alphabetic', 'top', 'hanging', 'middle', 'ideographic', 'bottom')],
  direction: ['ltr', oneOf('ltr', 'inherit')],
  filter: ['none', value => String(value)],
  shadowColor: [[0, 0, 0, 0], readColor],
  shadowBlur: [0, value => (value >= 0 && Number.isFinite(Number(value)) ? Number(value) : undefined)],
  shadowOffsetX: [0, finite],
  shadowOffsetY: [0, finite],
  imageSmoothingEnabled: [true, Boolean],
  imageSmoothingQuality: ['low', oneOf('low', 'medium', 'high')]
};
const fresh = (width, height) => ({
  ...Object.fromEntries(Object.entries(STATE).map(([name, [first]]) => [name, first])),
  matrix: IDENTITY,
  lineDash: [],
  clip: { box: [0, 0, width, height] }
});
/** What a state holds, as a game reads it back. */
const told = value => (Array.isArray(value) ? writeColor(value) : (value?.text ?? value));

const pixelsOf = (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
const wholes = values =>
  values.map(value => {
    if (!Number.isFinite(Number(value))) throw new TypeError('Pixels are read and written at whole numbers');
    return Math.trunc(value);
  });

/** `raster` draws words, and `measureText(text, font, locale, baseline)` tells their room as the labels of the game have it. */
export function createSurface(raster, width = 300, height = 150, copyImageData2DPixels, measureText) {
  dimensions(width, height);
  let bytes, state, path;
  const stack = [];
  function reset() {
    bytes = undefined;
    stack.length = 0;
    state = fresh(width, height);
    path = new Outline();
  }
  reset();
  const size = (value, first) => (value < 0 ? first : Math.trunc(value) || 0);
  const canvas = {
    get width() {
      return width;
    },
    get height() {
      return height;
    },
    set width(w) {
      w = size(w, 300);
      dimensions(w, height);
      width = w;
      reset();
    },
    set height(h) {
      h = size(h, 150);
      dimensions(width, h);
      height = h;
      reset();
    },
    get data() {
      return (bytes ??= new Uint8Array(width * height * 4));
    },
    getContext(kind) {
      return kind === '2d' ? ctx : null;
    },
    /** A PNG, whatever is asked for: a page too gives one for a kind that it cannot write. */
    toDataURL: () =>
      width && height ? 'data:image/png;base64,' + base64Of(encodePng({ data: canvas.data, width, height })) : 'data:,',
    toBlob() {
      throw failure('NotSupportedError', 'A native game has no Blob: canvas.toDataURL() gives the PNG as a text');
    }
  };

  /** Puts a shape on a picture in a paint, as far as `clip` lets it. */
  function put(target, clip, shape, paint, alpha, operation) {
    const all = EVERYWHERE.has(operation),
      box = all ? clip.box : meet(clip.box, shape.box);
    if (isEmpty(box) || (paint === undefined && !all)) return;
    const {
      mask,
      box: [left, top, right]
    } = clip;
    shape.rows(
      box,
      (y, from, to, cover) => {
        const at = (y - top) * (right - left) + from - left;
        paintRow(target, y, from, to, paint ?? [0, 0, 0, 0], {
          alpha,
          cover,
          operation,
          held: mask?.subarray(at, at + to - from)
        });
      },
      all
    );
  }
  /** Puts a shape on the canvas with all that the canvas is told of it: its alpha, its filter, its shadow and the clip. */
  function draw(shape, paint, own = 1) {
    const { clip, globalAlpha, globalCompositeOperation: operation, shadowColor, shadowBlur } = state,
      { shadowOffsetX: x, shadowOffsetY: y, filter } = state,
      target = { data: canvas.data, width },
      alpha = globalAlpha * own,
      soft = Number(/^\s*blur\(\s*([\d.]+)(?:px)?\s*\)\s*$/.exec(filter)?.[1] ?? 0),
      isShaded = shadowColor[3] > 0 && (shadowBlur > 0 || x !== 0 || y !== 0);
    if (!soft && !isShaded) {
      put(target, clip, shape, paint, alpha, operation);
      return;
    }
    // The shape is painted by itself first, as large as what of it can reach the canvas.
    const spread = Math.ceil(soft * 3),
      shade = isShaded ? Math.ceil(shadowBlur * 1.5) : 0,
      reach = spread + shade + (isShaded ? Math.ceil(Math.max(Math.abs(x), Math.abs(y))) : 0),
      [left, top, right, bottom] = meet(grown(shape.box, spread + shade), grown([0, 0, width, height], reach));
    if (left >= right || top >= bottom || paint === undefined) return;
    const layer = { left, top, width: right - left, height: bottom - top };
    layer.data = new Uint8Array(layer.width * layer.height * 4);
    put(layer, { box: [left, top, right, bottom] }, shape, paint, 1, 'source-over');
    // One colour stays as it is: only how much of it there is becomes soft.
    if (soft && Array.isArray(paint)) layer.data = shadowOf(layer, soft, [...paint.slice(0, 3), 1]);
    else if (soft) blur(layer, soft);
    const place = (picture, dx, dy) =>
      put(
        target,
        clip,
        straight(left + dx, top + dy, right + dx, bottom + dy),
        pictureOf(picture, [1, 0, 0, 1, left + dx, top + dy]),
        alpha,
        operation
      );
    if (isShaded) place({ ...layer, data: shadowOf(layer, shadowBlur / 2, shadowColor) }, x, y);
    place(layer, 0, 0);
  }

  const paintOf = value => (Array.isArray(value) ? value : value.paint(state.matrix, state.imageSmoothingEnabled));
  /** The lines that a call means: those of the path given, or the ones drawn so far. */
  function linesOf(given) {
    if (!(given instanceof Path2D)) return path.lines;
    const outline = new Outline();
    outline.matrix = state.matrix;
    given.trace(outline);
    return outline.lines;
  }
  const ruleOf = (first, second) => (first instanceof Path2D ? second : first) === 'evenodd';
  const strokedLines = given => strokeOf(linesOf(given), state, state.matrix);
  /**
   * The box of a call, straight or, on a canvas that is turned, by its corners. A `hard` one that is straight has whole
   * pixels only, those whose middle it holds.
   */
  function boxOf(x, y, w, h, isHard) {
    const [a, b, c, d, e, f] = state.matrix;
    if (b === 0 && c === 0) {
      const sides = [a * x + e, d * y + f, a * (x + w) + e, d * (y + h) + f];
      return straight(...(isHard ? sides.map(Math.round) : sides));
    }
    const outline = new Outline();
    outline.matrix = state.matrix;
    outline.rect(x, y, w, h);
    return polygons(outline.lines);
  }

  // ---- Words ----

  // The names of a font, a mark that cannot be drawn and a break of a line are what they are to the labels of the game.
  const drawn = text =>
    String(text)
      .replace(/[\t\n\f\r]/g, ' ')
      .replace(/[\0\ud800-\udfff]/gu, '\ufffd');
  const runOf = (text, scale) => {
    const { font } = state;
    return { text, size: font.size * scale, weight: font.weight, italic: font.italic, fontFamily: font.family };
  };
  const inkOf = (text, scale = Math.max(1, 64 / state.font.size)) => {
    const [ink] = raster.measureTextInk([runOf(text, Math.min(scale, 256 / state.font.size))]);
    return { ink, scale: Math.min(scale, 256 / state.font.size) };
  };
  const fontText = () => {
    const { italic, weight, size, family } = state.font;
    return `${italic ? 'italic ' : ''}${weight === 700 ? 'bold ' : weight === 400 ? '' : weight + ' '}${size}px ${family}`;
  };
  function widthOf(text) {
    if (text === '') return 0;
    if (measureText) return measureText(text, fontText()).width;
    const { scale } = inkOf(' ');
    return raster.measureText([runOf(text, scale)])[0] / scale;
  }
  /** How far the line of the letters is below the height that a call names. */
  function lineBelow() {
    const { textBaseline: baseline, font } = state;
    if (baseline === 'alphabetic') return 0;
    if (baseline === 'middle' && measureText) {
      const above = name => measureText('H', fontText(), undefined, name).actualBoundingBoxAscent;
      return above('alphabetic') - above('middle');
    }
    const { ink, scale } = inkOf('H'),
      [ascent, descent] = [ink.ascent / scale, ink.descent / scale];
    if (baseline === 'middle') return (font.size * (ascent - descent)) / (ascent + descent) / 2;
    return baseline === 'top' ? ascent : baseline === 'hanging' ? ascent * 0.8 : -descent;
  }
  const alignOf = room => room * ({ center: 0.5, right: 1, end: 1 }[state.textAlign] ?? 0);

  function writeText(input, x, y, maxWidth, outline) {
    const text = drawn(input);
    if (text === '' || !Number.isFinite(x + y) || !(maxWidth > 0)) return;
    if (!raster) throw failure('NotSupportedError', 'This player draws no words');
    const [a, b, c, d] = state.matrix,
      room = widthOf(text),
      squeeze = Math.min(1, maxWidth / room),
      // Words that stand straight are drawn at the size that they are seen in. Others are drawn upright and turned.
      isStraight = b === 0 && c === 0 && a > 0 && Math.abs(a - d) < 1e-6 * a,
      wanted = isStraight ? a : Math.sqrt(Math.abs(a * d - b * c)),
      scale = Math.min(256 / state.font.size, Math.max(1 / state.font.size, wanted));
    if (!(scale > 0)) return;
    const run = runOf(text, scale),
      [ink] = raster.measureTextInk([run]),
      wide = outline ? (state.lineWidth * scale) / 2 : 0,
      at = [x - alignOf(room * squeeze), y + lineBelow()],
      isDirect = isStraight && scale === wanted,
      [originX, originY] = isDirect ? [a * at[0] + state.matrix[4], d * at[1] + state.matrix[5]] : [0, 0];
    if (ink.right <= ink.left || ink.bottom <= ink.top) return;
    // Only as much is drawn as can be seen.
    const inside = isDirect ? grown([0, 0, width, height], 256) : [-4096, -4096, 4096, 4096],
      [left, top, right, bottom] = meet(
        [
          Math.floor(originX + Math.min(0, ink.left) - wide) - 1,
          Math.floor(originY + ink.top - wide) - 1,
          Math.ceil(originX + Math.max(ink.width, ink.right) + wide) + 1,
          Math.ceil(originY + ink.bottom + wide) + 1
        ],
        inside
      ),
      [w, h] = [Math.min(4096, right - left), Math.min(4096, bottom - top)];
    if (w <= 0 || h <= 0) return;
    const value = outline ? state.strokeStyle : state.fillStyle,
      color = Array.isArray(value) ? value : [255, 255, 255, 1],
      name = writeColor([...color.slice(0, 3), 1]),
      image = raster.drawText(w, h, [
        {
          ...run,
          x: originX - left,
          y: originY - top - ink.ascent,
          maxWidth: Math.min(4096, Math.max(1, Math.ceil(ink.width * squeeze) + (squeeze < 1 ? 0 : 1))),
          color: name,
          ...(outline && { strokeWidth: wide, strokeColor: name })
        }
      ]),
      picture = { width: w, height: h, left, top, data: copyImageData2DPixels(image) },
      { data } = picture;
    // A small picture among the letters has colours of its own. Letters are a stencil for whatever the paint is.
    let isColored = false;
    for (let i = 0; i < data.length && !isColored; i += 4)
      isColored =
        data[i + 3] > 128 &&
        Math.abs(data[i] - color[0]) + Math.abs(data[i + 1] - color[1]) + Math.abs(data[i + 2] - color[2]) > 24;
    if (isDirect) {
      if (isColored)
        draw(straight(left, top, left + w, top + h), pictureOf(picture, [1, 0, 0, 1, left, top]), color[3]);
      else draw(stencil(picture), paintOf(value));
      return;
    }
    // Turned or stretched words are a picture that the canvas turns.
    const place = multiply(state.matrix, [1 / scale, 0, 0, 1 / scale, at[0] + left / scale, at[1] + top / scale]),
      outlineOf = new Outline();
    outlineOf.matrix = place;
    outlineOf.rect(0, 0, w, h);
    draw(polygons(outlineOf.lines), pictureOf(picture, place), Array.isArray(value) ? color[3] : 1);
  }

  const ctx = {
    canvas,
    save() {
      stack.push({ ...state });
    },
    restore() {
      if (stack.length) {
        state = stack.pop();
        path.matrix = state.matrix;
      }
    },
    reset,
    getTransform() {
      const [a, b, c, d, e, f] = state.matrix;
      return { a, b, c, d, e, f };
    },
    setTransform(a, b, c, d, e, f) {
      const given =
        typeof a === 'object' && a ? [a.a ?? 1, a.b ?? 0, a.c ?? 0, a.d ?? 1, a.e ?? 0, a.f ?? 0] : [a, b, c, d, e, f];
      if (a === undefined) path.matrix = state.matrix = IDENTITY;
      else if (given.every(Number.isFinite)) path.matrix = state.matrix = given;
    },
    resetTransform() {
      path.matrix = state.matrix = IDENTITY;
    },
    transform(...values) {
      if (values.length === 6 && values.every(Number.isFinite))
        path.matrix = state.matrix = multiply(state.matrix, values);
    },
    scale(x, y) {
      ctx.transform(x, 0, 0, y, 0, 0);
    },
    translate(x, y) {
      ctx.transform(1, 0, 0, 1, x, y);
    },
    rotate(angle) {
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      ctx.transform(cos, sin, -sin, cos, 0, 0);
    },
    beginPath() {
      path = new Outline();
      path.matrix = state.matrix;
    },
    fill(given, rule) {
      draw(polygons(linesOf(given), ruleOf(given, rule)), paintOf(state.fillStyle));
    },
    stroke(given) {
      draw(polygons(strokedLines(given)), paintOf(state.strokeStyle));
    },
    clip(given, rule) {
      const lines = linesOf(given),
        { clip } = state,
        box = meet(clip.box, boundsOf(lines));
      if (isEmpty(box)) {
        state.clip = { box: [0, 0, 0, 0] };
        return;
      }
      const [left, top, right, bottom] = box,
        mask = new Float32Array((right - left) * (bottom - top));
      scan(lines, ruleOf(given, rule), box, (y, from, to, cover) => {
        const at = (y - top) * (right - left) + from - left,
          old = (y - clip.box[1]) * (clip.box[2] - clip.box[0]) + from - clip.box[0];
        for (let i = 0; i < to - from; i++) mask[at + i] = cover[i] * (clip.mask ? clip.mask[old + i] : 1);
      });
      state.clip = { box, ...(mask.some(value => value !== 1) && { mask }) };
    },
    isPointInPath(...values) {
      const [x, y, rule] = values[0] instanceof Path2D ? values.slice(1) : values;
      return holds(linesOf(values[0]), rule === 'evenodd', x, y);
    },
    isPointInStroke(...values) {
      const [x, y] = values[0] instanceof Path2D ? values.slice(1) : values;
      return holds(strokedLines(values[0]), false, x, y);
    },
    fillRect(x, y, w, h) {
      if (Number.isFinite(x + y + w + h)) draw(boxOf(x, y, w, h), paintOf(state.fillStyle));
    },
    strokeRect(x, y, w, h) {
      const outline = new Outline();
      outline.matrix = state.matrix;
      outline.rect(x, y, w, h);
      draw(polygons(strokeOf(outline.lines, state, state.matrix)), paintOf(state.strokeStyle));
    },
    clearRect(x, y, w, h) {
      if (Number.isFinite(x + y + w + h))
        put({ data: canvas.data, width }, state.clip, boxOf(x, y, w, h, true), [0, 0, 0, 1], 1, 'destination-out');
    },
    setLineDash(lengths) {
      const dash = Array.from(lengths, Number);
      if (dash.every(length => length >= 0 && Number.isFinite(length)))
        state.lineDash = dash.length % 2 ? [...dash, ...dash] : dash;
    },
    getLineDash: () => [...state.lineDash],
    createLinearGradient: (...values) => new CanvasGradient('linear', values.slice(0, 4).map(Number)),
    createRadialGradient: (...values) => new CanvasGradient('radial', values.slice(0, 6).map(Number)),
    createConicGradient: (...values) => new CanvasGradient('conic', values.slice(0, 3).map(Number)),
    createPattern(picture, repetition) {
      const kinds = {
          repeat: [true, true],
          'repeat-x': [true, false],
          'repeat-y': [false, true],
          'no-repeat': [false, false]
        },
        wrap = kinds[repetition || 'repeat'];
      if (!wrap) throw failure('SyntaxError', `"${repetition}" is no way to repeat a picture`);
      const held = { width: picture.width, height: picture.height, data: picture.data?.slice() };
      if (!held.data) throw failure('InvalidStateError', 'A pattern needs a picture that is there');
      let own = IDENTITY;
      return {
        setTransform({ a = 1, b = 0, c = 0, d = 1, e = 0, f = 0 } = {}) {
          own = [a, b, c, d, e, f];
        },
        paint: (matrix, smooth) => pictureOf(held, multiply(matrix, own), { wrap, smooth })
      };
    },
    createImageData(w, h) {
      [w, h] = typeof w === 'object' ? [w.width, w.height] : wholes([w, h]).map(Math.abs);
      dimensions(w, h);
      return pixelsOf(w, h);
    },
    getImageData(...values) {
      let [x, y, w, h] = wholes(values.slice(0, 4));
      if (w < 0) [x, w] = [x + w, -w];
      if (h < 0) [y, h] = [y + h, -h];
      if (!w || !h) throw failure('IndexSizeError', 'There are no pixels in a box without area');
      dimensions(w, h);
      const image = pixelsOf(w, h),
        [left, right] = [Math.max(0, x), Math.min(width, x + w)];
      if (right > left)
        for (let line = Math.max(0, y); line < Math.min(height, y + h); line++)
          image.data.set(
            canvas.data.subarray((line * width + left) * 4, (line * width + right) * 4),
            ((line - y) * w + left - x) * 4
          );
      return image;
    },
    putImageData(image, ...values) {
      const [x, y, fromX = 0, fromY = 0, w = image.width, h = image.height] = wholes(values),
        // The part that is written, in pixels of the picture and then of the canvas.
        part = meet(
          [
            Math.min(fromX, fromX + w),
            Math.min(fromY, fromY + h),
            Math.max(fromX, fromX + w),
            Math.max(fromY, fromY + h)
          ],
          [0, 0, image.width, image.height]
        ),
        [left, top, right, bottom] = meet([part[0] + x, part[1] + y, part[2] + x, part[3] + y], [0, 0, width, height]);
      if (left < right)
        for (let line = top; line < bottom; line++) {
          const from = ((line - y) * image.width + left - x) * 4;
          canvas.data.set(image.data.subarray(from, from + (right - left) * 4), (line * width + left) * 4);
        }
    },
    drawImage(picture, ...values) {
      const w = picture.naturalWidth || picture.width,
        h = picture.naturalHeight || picture.height;
      // A page draws nothing of a picture that has not come yet.
      if (!picture.data && 'naturalWidth' in picture) return;
      if (!picture.data) throw failure('InvalidStateError', 'Wing scratch surfaces require decoded pixels');
      const given = values.length >= 8 ? values : [0, 0, w, h, ...values],
        [, , , , x, y, dw = w, dh = h] = given;
      let [sx, sy, sw, sh] = given;
      if (![sx, sy, sw, sh, x, y, dw, dh].every(Number.isFinite) || !sw || !sh || !dw || !dh) return;
      // A part that is wider than the picture shows only what there is, in its place.
      if (sw < 0) [sx, sw] = [sx + sw, -sw];
      if (sh < 0) [sy, sh] = [sy + sh, -sh];
      const [left, top, right, bottom] = meet([sx, sy, sx + sw, sy + sh], [0, 0, w, h]);
      if (left >= right || top >= bottom) return;
      const [kx, ky] = [dw / sw, dh / sh],
        data = picture === canvas ? canvas.data.slice() : picture.data,
        paint = pictureOf(
          { data, width: w, height: h },
          multiply(state.matrix, [kx, 0, 0, ky, x - sx * kx, y - sy * ky]),
          {
            box: [left, top, right, bottom],
            smooth: state.imageSmoothingEnabled,
            fine: state.imageSmoothingQuality !== 'low'
          }
        );
      if (paint)
        draw(boxOf(x + (left - sx) * kx, y + (top - sy) * ky, (right - left) * kx, (bottom - top) * ky, true), paint);
    },
    measureText(input) {
      const text = drawn(input),
        room = widthOf(text);
      let held;
      const ink = () => {
        if (held) return held;
        const found =
          text === ''
            ? { ink: { left: 0, right: 0, top: 0, bottom: 0, ascent: 0, descent: 0 }, scale: 1 }
            : inkOf(text);
        held = Object.fromEntries(Object.entries(found.ink).map(([name, value]) => [name, value / found.scale]));
        return held;
      };
      const [shift, below] = [alignOf(room), text === '' ? 0 : undefined],
        low = () => below ?? lineBelow();
      return {
        width: room,
        get actualBoundingBoxLeft() {
          return shift - ink().left;
        },
        get actualBoundingBoxRight() {
          return ink().right - shift;
        },
        get actualBoundingBoxAscent() {
          return -ink().top - low();
        },
        get actualBoundingBoxDescent() {
          return ink().bottom + low();
        },
        get fontBoundingBoxAscent() {
          return ink().ascent - low();
        },
        get fontBoundingBoxDescent() {
          return ink().descent + low();
        }
      };
    },
    fillText(text, x, y, maxWidth = Infinity) {
      writeText(text, x, y, maxWidth, false);
    },
    /** The line lies around the letters. Their inside is painted too, for the fill that usually comes over it. */
    strokeText(text, x, y, maxWidth = Infinity) {
      writeText(text, x, y, maxWidth, true);
    }
  };
  for (const name of [
    'moveTo',
    'lineTo',
    'closePath',
    'quadraticCurveTo',
    'bezierCurveTo',
    'arc',
    'arcTo',
    'ellipse',
    'rect',
    'roundRect'
  ])
    ctx[name] = (...values) => path[name](...values);
  for (const [name, [, read]] of Object.entries(STATE))
    Object.defineProperty(ctx, name, {
      enumerable: true,
      get: () => told(state[name]),
      set(value) {
        state[name] = read(value) ?? state[name];
      }
    });
  return canvas;
}

// Native input and scratch canvases have one owner. Report their actual
// logical extents on the game clock, including the first observation.
export function canvasObservers(screen, signal) {
  const surfaces = new WeakSet();
  const observers = new Set();
  class HTMLCanvasElement {
    constructor() {
      throw new TypeError('Use document.createElement("canvas")');
    }
    static [Symbol.hasInstance](target) {
      return target === screen || surfaces.has(target);
    }
  }
  class ResizeObserver {
    #targets = new Map();
    #notify;
    constructor(notify) {
      if (typeof notify !== 'function') throw new TypeError('ResizeObserver needs a callback');
      this.#notify = notify;
    }
    observe(target) {
      signal.throwIfAborted();
      if (!(target instanceof HTMLCanvasElement)) throw new TypeError('Expected a Wing canvas');
      if (!this.#targets.has(target)) this.#targets.set(target, null);
      observers.add(this);
    }
    unobserve(target) {
      this.#targets.delete(target);
      if (!this.#targets.size) observers.delete(this);
    }
    disconnect() {
      this.#targets.clear();
      observers.delete(this);
    }
    flush() {
      const entries = [];
      for (const [target, previous] of this.#targets) {
        const width = target.clientWidth ?? target.width;
        const height = target.clientHeight ?? target.height;
        if (previous?.width === width && previous?.height === height) continue;
        this.#targets.set(target, { width, height });
        const contentRect = { width, height, top: 0, left: 0, x: 0, y: 0, right: width, bottom: height };
        entries.push({ target, contentRect });
      }
      if (entries.length) this.#notify(entries, this);
    }
  }
  signal.addEventListener(
    'abort',
    () => {
      for (const observer of observers) observer.disconnect();
    },
    { once: true }
  );
  return {
    HTMLCanvasElement,
    ResizeObserver,
    track(surface) {
      surfaces.add(surface);
      return surface;
    },
    flush() {
      if (observers.size) for (const observer of [...observers]) observer.flush();
    }
  };
}
