// SPDX-License-Identifier: Apache-2.0
// What a canvas paints with, colours, gradients and pictures, and how each goes onto the pixels that are there already.
// Pixels are straight RGBA bytes. A paint is `[r, g, b, a]` with the alpha from 0 to 1, or a function that writes such
// colours for the pixels of a row, `paint(y, from, to, out)`, or gives the one colour that all of them have.
import { invert, multiply } from './native-path.mjs';

const failure = (name, message) => Object.assign(new Error(message), { name });
const hold = (value, most) => (value > 0 ? (value < most ? value : most) : 0);

const NAMES = new Map(
  (
    'aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 ' +
    'black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 ' +
    'chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff ' +
    'darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 ' +
    'darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 ' +
    'darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f ' +
    'darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 ' +
    'dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ' +
    'ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 ' +
    'honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa ' +
    'lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff ' +
    'lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 ' +
    'lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 ' +
    'lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 ' +
    'mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 ' +
    'mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 ' +
    'mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 ' +
    'olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 ' +
    'paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd ' +
    'powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 ' +
    'saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 ' +
    'skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 ' +
    'tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff ' +
    'whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32 currentcolor 000000 transparent 00000000'
  )
    .match(/\S+ \S+/g)
    .map(pair => pair.split(' '))
);

/** A colour as CSS writes it, or undefined for what is none. One that a page knows and this does not is an error. */
export function readColor(input) {
  const text = String(input).trim().toLowerCase(),
    digits = NAMES.get(text) ?? /^#((?:[\da-f]{3,4}){1,2})$/.exec(text)?.[1];
  if (digits) {
    const full = digits.length < 5 ? digits.replace(/./g, '$&$&') : digits,
      [r, g, b, a = 255] = full.match(/../g).map(pair => parseInt(pair, 16));
    return [r, g, b, a / 255];
  }
  const [, kind, inside] = /^(rgb|hsl)a?\(([^()]*)\)$/.exec(text) ?? [];
  if (!kind) {
    if (/^(?:color|color-mix|hwb|lab|lch|light-dark|oklab|oklch|var)\(/.test(text))
      throw failure('NotSupportedError', `Unsupported native paint: ${input}. Write it as #rrggbb, rgb() or hsl()`);
    return undefined;
  }
  const parts = inside.trim().split(/\s*[\s,/]\s*/);
  if (parts.length < 3 || parts.length > 4) return undefined;
  const values = parts.map(part => {
    const [, number, unit] = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|deg|rad|grad|turn)?$/.exec(part) ?? [];
    return part === 'none' ? [0] : [Number(number), unit];
  });
  if (values.some(([value]) => Number.isNaN(value))) return undefined;
  const [[x, unit], [y, second], [z], [a, share] = [1]] = values,
    alpha = hold(share === '%' ? a / 100 : a, 1);
  if (kind === 'rgb') {
    if (![undefined, '%'].includes(unit) || unit !== second) return undefined;
    return [...[x, y, z].map(value => Math.round(hold(unit ? value * 2.55 : value, 255))), alpha];
  }
  const turn = x / { rad: Math.PI * 2, grad: 400, turn: 1 }[unit ?? 'deg'] || x / 360,
    [s, l] = [hold(y, 100) / 100, hold(z, 100) / 100];
  return [
    ...[0, 8, 4].map(n => {
      const k = (((n + turn * 12) % 12) + 12) % 12;
      return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    }),
    alpha
  ];
}
/** A colour as a canvas tells it. */
export const writeColor = ([r, g, b, a]) =>
  a >= 1
    ? '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)
    : `rgba(${r}, ${g}, ${b}, ${Math.round(a * 1000) / 1000})`;

const STEPS = 1024;

/** A gradient between two points, between two circles or around a point. */
export class CanvasGradient {
  #kind;
  #values;
  #stops = [];
  #table;
  constructor(kind, values) {
    if (!values.every(Number.isFinite)) throw new TypeError('A gradient is given by finite numbers');
    if (kind === 'radial' && (values[2] < 0 || values[5] < 0))
      throw failure('IndexSizeError', 'The radius is negative');
    this.#kind = kind;
    this.#values = values;
  }
  addColorStop(offset, color) {
    const at = Number(offset);
    if (!(at >= 0 && at <= 1)) throw failure('IndexSizeError', 'A colour stop is from 0 to 1');
    const value = readColor(color);
    if (!value) throw failure('SyntaxError', `"${color}" is not a colour`);
    const after = this.#stops.findIndex(stop => stop.at > at);
    this.#stops.splice(after < 0 ? this.#stops.length : after, 0, { at, value });
    this.#table = undefined;
  }
  /** The colours of the whole way, straight and mixed as a canvas does it. */
  #colors() {
    if (this.#table) return this.#table;
    const table = (this.#table = new Float32Array(STEPS * 4)),
      stops = this.#stops;
    let next = 0;
    for (let i = 0; i < STEPS; i++) {
      const at = i / (STEPS - 1);
      while (next < stops.length && stops[next].at <= at) next++;
      const from = stops[next - 1] ?? stops[0],
        to = stops[next] ?? from,
        share = to.at > from.at ? (at - from.at) / (to.at - from.at) : 0;
      for (let c = 0; c < 4; c++) table[i * 4 + c] = from.value[c] + (to.value[c] - from.value[c]) * share;
    }
    return table;
  }
  /** Its paint where `matrix` puts it, or undefined where it paints nothing. */
  paint(matrix) {
    const back = invert(matrix);
    if (!back || this.#stops.length === 0) return undefined;
    const table = this.#colors();
    if (this.#kind === 'linear') return this.#straight(table, back);
    const way = this.#way();
    if (!way) return undefined;
    const [a, b, c, d, e, f] = back;
    return (y, from, to, out) => {
      let x = a * (from + 0.5) + c * (y + 0.5) + e,
        v = b * (from + 0.5) + d * (y + 0.5) + f;
      const count = to - from;
      for (let i = 0; i < count; i++, x += a, v += b) {
        const at = way(x, v),
          step = at >= 1 ? (STEPS - 1) * 4 : at > 0 ? ((at * (STEPS - 1) + 0.5) | 0) * 4 : 0,
          j = i * 4;
        if (at !== at) out[j + 3] = 0;
        else {
          out[j] = table[step];
          out[j + 1] = table[step + 1];
          out[j + 2] = table[step + 2];
          out[j + 3] = table[step + 3];
        }
      }
    };
  }
  /** The paint of a gradient between two points: along a row it goes on evenly, or not at all. */
  #straight(table, [a, b, c, d, e, f]) {
    const [x, y, u, v] = this.#values,
      length = (u - x) ** 2 + (v - y) ** 2;
    if (!(length > 0)) return undefined;
    const [dx, dy] = [(u - x) / length, (v - y) / length],
      [across, down, first] = [a * dx + b * dy, c * dx + d * dy, (e - x) * dx + (f - y) * dy];
    return (line, from, to, out) => {
      let at = across * (from + 0.5) + down * (line + 0.5) + first;
      const count = to - from,
        isEven = Math.abs(across) * count * STEPS < 0.5;
      for (let j = 0; j < count * 4; j += 4, at += across) {
        const step = at >= 1 ? (STEPS - 1) * 4 : at > 0 ? ((at * (STEPS - 1) + 0.5) | 0) * 4 : 0;
        if (isEven) return table.subarray(step, step + 4);
        out[j] = table[step];
        out[j + 1] = table[step + 1];
        out[j + 2] = table[step + 2];
        out[j + 3] = table[step + 3];
      }
      return undefined;
    };
  }
  /** How far along the gradient a point is: NaN for one that it does not reach. */
  #way() {
    const values = this.#values;
    if (this.#kind === 'conic') {
      const [start, x, y] = values;
      return (px, py) => {
        const turn = (Math.atan2(py - y, px - x) - start) / (Math.PI * 2);
        return turn - Math.floor(turn);
      };
    }
    const [x, y, r, u, v, s] = values,
      [dx, dy, dr] = [u - x, v - y, s - r];
    if (dx === 0 && dy === 0)
      return dr ? (px, py) => (Math.sqrt((px - x) * (px - x) + (py - y) * (py - y)) - r) / dr : undefined;
    // The circles lie side by side: the largest of those through the point that has a radius counts.
    const a = dx * dx + dy * dy - dr * dr;
    return (px, py) => {
      const [ex, ey] = [px - x, py - y],
        b = ex * dx + ey * dy + r * dr,
        c = ex * ex + ey * ey - r * r;
      if (Math.abs(a) < 1e-9) return r + (c / (2 * b)) * dr >= 0 ? c / (2 * b) : NaN;
      const root = Math.sqrt(b * b - a * c),
        [near, far] = [(b - root) / a, (b + root) / a].sort((m, n) => n - m);
      return r + near * dr >= 0 ? near : r + far * dr >= 0 ? far : NaN;
    };
  }
}

/** A part of a picture made smaller by whole steps, each pixel the mean of those that it stands for. */
function reduce({ data, width }, [left, top, right, bottom], across, down) {
  const w = Math.ceil((right - left) / across),
    h = Math.ceil((bottom - top) / down),
    result = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let [r, g, b, a, count] = [0, 0, 0, 0, 0];
      const endY = Math.min(bottom, top + (y + 1) * down),
        endX = Math.min(right, left + (x + 1) * across);
      for (let v = top + y * down; v < endY; v++)
        for (let u = left + x * across; u < endX; u++) {
          const at = (v * width + u) * 4,
            alpha = data[at + 3];
          r += data[at] * alpha;
          g += data[at + 1] * alpha;
          b += data[at + 2] * alpha;
          a += alpha;
          count++;
        }
      const to = (y * w + x) * 4;
      if (a > 0) {
        result[to] = r / a + 0.5;
        result[to + 1] = g / a + 0.5;
        result[to + 2] = b / a + 0.5;
        result[to + 3] = a / count + 0.5;
      }
    }
  return { data: result, width: w, height: h };
}

let between = new Float32Array(0);
/**
 * The paint of a picture that stands straight and is drawn larger, or a little smaller: two of its rows are mixed first,
 * and each pixel from two places of that. Colours count as much as they cover.
 */
function stretched({ data, width, height }, a, d, e, f) {
  return (y, from, to, out) => {
    const v = d * (y + 0.5) + f - 0.5,
      line = Math.floor(v),
      share = v - line,
      upper = Math.max(0, Math.min(height - 1, line)) * width,
      lower = Math.max(0, Math.min(height - 1, line + 1)) * width,
      start = a * (from + 0.5) + e - 0.5,
      end = a * (to - 0.5) + e - 0.5,
      first = Math.floor(Math.min(start, end)),
      count = Math.floor(Math.max(start, end)) + 3 - first;
    if (between.length < count * 4) between = new Float32Array(count * 4);
    let isWhole = true;
    for (let i = 0, j = 0; i < count; i++, j += 4) {
      const x = first + i < 0 ? 0 : first + i < width ? first + i : width - 1,
        p = (upper + x) * 4,
        q = (lower + x) * 4,
        m = data[p + 3],
        n = data[q + 3];
      if (m === 255 && n === 255) {
        between[j] = data[p] + (data[q] - data[p]) * share;
        between[j + 1] = data[p + 1] + (data[q + 1] - data[p + 1]) * share;
        between[j + 2] = data[p + 2] + (data[q + 2] - data[p + 2]) * share;
        between[j + 3] = 1;
      } else {
        const above = (m * (1 - share)) / 255,
          below = (n * share) / 255;
        between[j] = data[p] * above + data[q] * below;
        between[j + 1] = data[p + 1] * above + data[q + 1] * below;
        between[j + 2] = data[p + 2] * above + data[q + 2] * below;
        between[j + 3] = above + below;
        isWhole = false;
      }
    }
    for (let j = 0, u = start - first; j < (to - from) * 4; j += 4, u += a) {
      const x = u < 0 ? 0 : Math.floor(u),
        p = x * 4,
        part = u - x,
        r = between[p] + (between[p + 4] - between[p]) * part,
        g = between[p + 1] + (between[p + 5] - between[p + 1]) * part,
        b = between[p + 2] + (between[p + 6] - between[p + 2]) * part,
        sum = isWhole ? 1 : between[p + 3] + (between[p + 7] - between[p + 3]) * part,
        scale = sum > 0 ? 1 / sum : 0;
      out[j] = r * scale;
      out[j + 1] = g * scale;
      out[j + 2] = b * scale;
      out[j + 3] = sum;
    }
  };
}

/**
 * The paint of a picture `{ data, width, height }`. `matrix` puts its pixels where they are drawn, and its edge goes on
 * around it unless `wrap` repeats it across and down. `box` is the part of it that is drawn. A picture drawn much smaller
 * is mixed from all of its pixels where `fine` asks for that, and from the nearest four at each place otherwise. A paint
 * whose pixels are those of the picture gives them as they are: `words(y, from, to)`.
 */
export function pictureOf(picture, matrix, { box, smooth = true, fine = false, wrap } = {}) {
  let back = invert(matrix);
  if (!back) return undefined;
  let { data, width, height } = picture;
  const [left, top, right, bottom] = (box ?? [0, 0, width, height]).map(Math.round),
    across = Math.min(right - left, Math.floor(Math.max(Math.abs(back[0]), Math.abs(back[2])) + 0.001)),
    down = Math.min(bottom - top, Math.floor(Math.max(Math.abs(back[1]), Math.abs(back[3])) + 0.001));
  if (smooth && fine && !wrap && (across > 1 || down > 1)) {
    const steps = [Math.max(1, across), Math.max(1, down)];
    back = multiply([1 / steps[0], 0, 0, 1 / steps[1], -left / steps[0], -top / steps[1]], back);
    ({ data, width, height } = reduce(picture, [left, top, right, bottom], ...steps));
  }
  const [a, b, c, d, e, f] = back,
    [lastX, lastY] = [width - 1, height - 1],
    [repeatX = false, repeatY = false] = wrap ?? [],
    column = x => (repeatX ? ((x % width) + width) % width : x < 0 ? 0 : x > lastX ? lastX : x),
    line = y => (repeatY ? ((y % height) + height) % height : y < 0 ? 0 : y > lastY ? lastY : y),
    // Pixels that fall on pixels are taken as they are.
    isExact =
      a === 1 && b === 0 && c === 0 && d === 1 && Math.abs(e - Math.round(e)) + Math.abs(f - Math.round(f)) < 1e-6;
  if (smooth && !wrap && !isExact && b === 0 && c === 0 && Math.abs(a) <= 2)
    return stretched({ data, width, height }, a, d, e, f);
  const paint = (y, from, to, out) => {
    const count = to - from,
      [u0, v0] = [c * (y + 0.5) + e, d * (y + 0.5) + f];
    for (let i = 0; i < count; i++) {
      const j = i * 4,
        u = a * (from + i + 0.5) + u0,
        v = b * (from + i + 0.5) + v0;
      if (wrap && ((!repeatX && (u < 0 || u >= width)) || (!repeatY && (v < 0 || v >= height)))) {
        out[j + 3] = 0;
        continue;
      }
      if (!smooth || isExact) {
        // Between two pixels it is the first.
        const at = (line(Math.ceil(v - 1e-4) - 1) * width + column(Math.ceil(u - 1e-4) - 1)) * 4;
        out[j] = data[at];
        out[j + 1] = data[at + 1];
        out[j + 2] = data[at + 2];
        out[j + 3] = data[at + 3] / 255;
        continue;
      }
      const x = Math.floor(u - 0.5),
        z = Math.floor(v - 0.5),
        fx = u - 0.5 - x,
        fy = v - 0.5 - z,
        x0 = column(x) * 4,
        x1 = column(x + 1) * 4,
        y0 = line(z) * width * 4,
        y1 = line(z + 1) * width * 4,
        p = y0 + x0,
        q = y0 + x1,
        r = y1 + x0,
        k = y1 + x1,
        i0 = (1 - fx) * (1 - fy) * data[p + 3],
        i1 = fx * (1 - fy) * data[q + 3],
        i2 = (1 - fx) * fy * data[r + 3],
        i3 = fx * fy * data[k + 3],
        sum = i0 + i1 + i2 + i3;
      out[j + 3] = sum / 255;
      if (sum > 0)
        for (let n = 0; n < 3; n++)
          out[j + n] = (data[p + n] * i0 + data[q + n] * i1 + data[r + n] * i2 + data[k + n] * i3) / sum;
    }
  };
  if (isExact && !wrap && data.byteOffset % 4 === 0) {
    const [x, z] = [Math.round(e), Math.round(f)];
    paint.words = (y, from, to) => {
      const start = data.byteOffset + ((y + z) * width + from + x) * 4;
      return y + z < 0 || y + z >= height || from + x < 0 || to + x > width
        ? undefined
        : new Uint32Array(data.buffer, start, to - from);
    };
  }
  return paint;
}

// How much of the new colour and of the old is left: `[n, m, o, p]` for `n + m * old alpha` and `o + p * new alpha`.
const SHARES = {
  'source-over': [1, 0, 1, -1],
  'source-in': [0, 1, 0, 0],
  'source-out': [1, -1, 0, 0],
  'source-atop': [0, 1, 1, -1],
  'destination-over': [1, -1, 1, 0],
  'destination-in': [0, 0, 0, 1],
  'destination-out': [0, 0, 1, -1],
  'destination-atop': [1, -1, 0, 1],
  xor: [1, -1, 1, -1],
  copy: [1, 0, 0, 0],
  lighter: [1, 0, 1, 0]
};
const hardLight = (old, mix) => (mix <= 0.5 ? old * 2 * mix : old + (2 * mix - 1) - old * (2 * mix - 1));
// Two colours mixed where both are, each from 0 to 1. They cover each other as `source-over` does.
const MIXES = {
  multiply: (old, mix) => old * mix,
  screen: (old, mix) => old + mix - old * mix,
  overlay: (old, mix) => hardLight(mix, old),
  darken: Math.min,
  lighten: Math.max,
  'color-dodge': (old, mix) => (old === 0 ? 0 : mix >= 1 ? 1 : Math.min(1, old / (1 - mix))),
  'color-burn': (old, mix) => (old >= 1 ? 1 : mix <= 0 ? 0 : 1 - Math.min(1, (1 - old) / mix)),
  'hard-light': hardLight,
  'soft-light': (old, mix) =>
    mix <= 0.5
      ? old - (1 - 2 * mix) * old * (1 - old)
      : old + (2 * mix - 1) * ((old <= 0.25 ? ((16 * old - 12) * old + 4) * old : Math.sqrt(old)) - old),
  difference: (old, mix) => Math.abs(old - mix),
  exclusion: (old, mix) => old + mix - 2 * old * mix
};
export const OPERATIONS = new Set([...Object.keys(SHARES), ...Object.keys(MIXES)]);
/** Those that change every pixel of the canvas, the ones outside the shape too. */
export const EVERYWHERE = new Set(['source-in', 'source-out', 'destination-in', 'destination-atop', 'copy']);

let row = new Float32Array(0);

/**
 * Puts paint onto a row of `target`, a picture whose corner is at `left, top`. `cover` and `held` tell for each pixel
 * from `from` on how much of it the shape and the clip cover; without one it is all of it.
 */
export function paintRow(target, y, from, to, paint, options = {}) {
  const { alpha = 1, cover, held, operation = 'source-over', isSoft = false } = options,
    { data, width, left = 0, top = 0 } = target,
    count = to - from,
    start = ((y - top) * width + from - left) * 4;
  // The pixels of a picture that is drawn as it is are copied, but for the soft ones.
  if (paint.words && !isSoft && alpha === 1 && !cover && !held && operation === 'source-over') {
    const given = paint.words(y, from, to);
    if (given) {
      const words = new Uint32Array(data.buffer, data.byteOffset + start, count);
      for (let i = 0; i < count; i++) {
        const word = given[i];
        if (word >>> 24 === 255) words[i] = word;
        else if (word >>> 24 > 0) {
          const first = i;
          while (i + 1 < count && given[i + 1] >>> 24 > 0 && given[i + 1] >>> 24 < 255) i++;
          paintRow(target, y, from + first, from + i + 1, paint, { isSoft: true });
        }
      }
      return;
    }
  }
  let one = paint;
  if (typeof paint === 'function') {
    if (row.length < count * 4) row = new Float32Array(count * 4);
    one = paint(y, from, to, row);
  }
  const isSolid = one !== undefined;
  let [r, g, b, a] = one ?? [0, 0, 0, 0];
  if (operation === 'source-over') {
    const isEven = isSolid && cover === undefined && held === undefined,
      words = isEven ? new Uint32Array(data.buffer, data.byteOffset + start, count) : undefined;
    if (isEven && a * alpha < 0.002) return;
    if (isEven && a * alpha > 0.998) {
      const pixel = new Uint8Array([r + 0.5, g + 0.5, b + 0.5, 255]);
      words.fill(new Uint32Array(pixel.buffer)[0]);
      return;
    }
    // Pixels beside each other are often alike, and so is what becomes of them under one colour.
    let seen, made;
    for (let i = 0, at = start; i < count; i++, at += 4) {
      if (isEven) {
        const word = words[i];
        if (word === seen) {
          words[i] = made;
          continue;
        }
        seen = word;
      }
      if (!isSolid) a = row[i * 4 + 3];
      let share = a * alpha;
      if (cover !== undefined) share *= cover[i];
      if (held !== undefined) share *= held[i];
      if (share < 0.002) continue;
      if (!isSolid) {
        r = row[i * 4];
        g = row[i * 4 + 1];
        b = row[i * 4 + 2];
      }
      if (share > 0.998) {
        data[at] = r + 0.5;
        data[at + 1] = g + 0.5;
        data[at + 2] = b + 0.5;
        data[at + 3] = 255;
        continue;
      }
      const old = data[at + 3];
      if (old === 255) {
        data[at] += (r - data[at]) * share + 0.5;
        data[at + 1] += (g - data[at + 1]) * share + 0.5;
        data[at + 2] += (b - data[at + 2]) * share + 0.5;
      } else {
        const base = (old / 255) * (1 - share),
          total = share + base;
        data[at] = (r * share + data[at] * base) / total + 0.5;
        data[at + 1] = (g * share + data[at + 1] * base) / total + 0.5;
        data[at + 2] = (b * share + data[at + 2] * base) / total + 0.5;
        data[at + 3] = total * 255 + 0.5;
      }
      if (isEven) made = words[i];
    }
    return;
  }
  const mix = MIXES[operation],
    [n, m, o, p] = SHARES[operation] ?? SHARES['source-over'];
  for (let i = 0, at = start; i < count; i++, at += 4) {
    if (!isSolid) {
      r = row[i * 4];
      g = row[i * 4 + 1];
      b = row[i * 4 + 2];
      a = row[i * 4 + 3];
    }
    const share = a * alpha * (cover === undefined ? 1 : cover[i]),
      kept = held === undefined ? 1 : held[i],
      old = data[at + 3] / 255,
      mine = share * (n + m * old),
      theirs = old * (o + p * share),
      total = Math.min(1, mine + theirs) * kept + old * (1 - kept);
    if (total < 0.002) {
      data[at] = data[at + 1] = data[at + 2] = data[at + 3] = 0;
      continue;
    }
    const channel = (offset, value) => {
      const was = data[at + offset],
        color = mix ? value * (1 - old) + 255 * mix(was / 255, value / 255) * old : value,
        sum = Math.min(255, color * mine + was * theirs) * kept + was * old * (1 - kept);
      data[at + offset] = hold(sum / total + 0.5, 255);
    };
    channel(0, r);
    channel(1, g);
    channel(2, b);
    data[at + 3] = total * 255 + 0.5;
  }
}

/**
 * Softens one channel of a picture as `blur()` does, by a Gaussian curve or, for a wide one, by three means. Around the
 * picture there is nothing.
 */
export function soften(plane, width, height, sigma) {
  const passes = [];
  if (sigma < 3) {
    const reach = Math.ceil(sigma * 3),
      kernel = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma))),
      sum = kernel.reduce((total, share) => total + share, 0);
    passes.push(kernel.map(share => share / sum));
  } else {
    // Three means of these widths have the spread of the curve.
    const ideal = Math.sqrt(4 * sigma * sigma + 1),
      small = Math.floor(ideal) - (Math.floor(ideal) % 2 ? 0 : 1),
      count = Math.round((12 * sigma * sigma - 3 * small * small - 12 * small - 9) / (-4 * small - 4));
    for (let i = 0; i < 3; i++) passes.push(i < count ? small : small + 2);
  }
  const line = new Float32Array(Math.max(width, height) + Math.max(...passes.map(pass => pass.length ?? pass)));
  function sweep(lines, length, advance, stride, pass) {
    const isMean = typeof pass === 'number',
      size = isMean ? pass : pass.length,
      reach = (size - 1) / 2;
    for (let i = 0; i < lines; i++) {
      const start = i * advance;
      // The line with nothing before and after it. A pixel becomes what those from `t` on, `size` of them, make of it.
      line.fill(0);
      if (stride === 1) line.set(plane.subarray(start, start + length), reach);
      else for (let t = 0; t < length; t++) line[reach + t] = plane[start + t * stride];
      let sum = 0,
        // From here on, all up to the last one of them are alike. Where none is another, the pixel stays as it is.
        changed = 0;
      for (let t = 0; t < size - 1; t++) {
        sum += line[t];
        if (t > 0 && line[t] !== line[t - 1]) changed = t;
      }
      for (let t = 0, last = size - 1; t < length; t++, last++) {
        if (isMean) sum += line[last];
        if (last > 0 && line[last] !== line[last - 1]) changed = last;
        if (changed > t) {
          if (isMean) plane[start + t * stride] = sum / size;
          else {
            let mixed = 0;
            for (let k = 0; k < size; k++) mixed += line[t + k] * pass[k];
            plane[start + t * stride] = mixed;
          }
        }
        if (isMean) sum -= line[t];
      }
    }
  }
  for (const pass of passes) {
    sweep(height, width, width, 1, pass);
    sweep(width, height, 1, width, pass);
  }
}
/** Softens a picture in place. Its colours count as much as they cover, so that an edge does not turn dark. */
export function blur({ data, width, height }, sigma) {
  const planes = Array.from({ length: 4 }, () => new Float32Array(width * height));
  for (let i = 0; i < width * height; i++) {
    const alpha = data[i * 4 + 3];
    planes[3][i] = alpha;
    for (let c = 0; c < 3; c++) planes[c][i] = (data[i * 4 + c] * alpha) / 255;
  }
  for (const plane of planes) soften(plane, width, height, sigma);
  for (let i = 0; i < width * height; i++) {
    const alpha = planes[3][i];
    for (let c = 0; c < 3; c++) data[i * 4 + c] = alpha > 0.5 ? hold((planes[c][i] * 255) / alpha + 0.5, 255) : 0;
    data[i * 4 + 3] = alpha + 0.5;
  }
}
