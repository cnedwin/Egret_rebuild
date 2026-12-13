// SPDX-License-Identifier: Apache-2.0
// Small straight-RGBA scratch surfaces for authored stamps and procedural
// materials. Frames themselves always go through the native Egret renderer.

const clamp = n => Math.max(0, Math.min(1, n));
function color(input) {
  if (typeof input === 'function') return input;
  if (input === 'transparent') return [0, 0, 0, 0];
  if (/^#[a-f\d]{3,8}$/i.test(input)) {
    const hex = input.length <= 5 ? [...input.slice(1)].map(c => c + c).join('') : input.slice(1);
    const raw = parseInt(hex.padEnd(8, 'f'), 16);
    return [raw >>> 24, (raw >>> 16) & 255, (raw >>> 8) & 255, (raw & 255) / 255];
  }
  const rgba = /^rgba?\(([^)]+)\)$/.exec(input);
  if (rgba) {
    const [r, g, b, a = 1] = rgba[1].split(',').map(Number);
    return [r, g, b, a];
  }
  if (input === 'white') return [255, 255, 255, 1];
  if (input === 'black') return [0, 0, 0, 1];
  throw new Error('Unsupported native paint: ' + input);
}
function gradient(sample) {
  const stops = [];
  const paint = (x, y) => {
    const t = clamp(sample(x, y));
    if (!stops.length) return [0, 0, 0, 0];
    if (t <= stops[0][0]) return stops[0][1];
    for (let i = 1; i < stops.length; i++)
      if (t <= stops[i][0]) {
        const [a, from] = stops[i - 1],
          [b, to] = stops[i],
          f = (t - a) / (b - a || 1);
        return from.map((v, j) => v + (to[j] - v) * f);
      }
    return stops[stops.length - 1][1];
  };
  paint.addColorStop = (at, style) => {
    stops.push([at, color(style)]);
    stops.sort((a, b) => a[0] - b[0]);
  };
  return paint;
}
function dimensions(w, h) {
  if (![w, h].every(n => Number.isInteger(n) && n >= 0 && n <= 4096) || w * h > 4194304)
    throw new RangeError('Wing surface exceeds 4 megapixels or 4096 per side');
}
// Three separable box passes approximate a soft glow on downscaled marks.
// Premultiply before filtering so transparent edges do not turn dark.
function blur(surface, radius) {
  const { width, height, data } = surface;
  const scratch = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i += 4)
    for (let c = 0; c < 3; c++) data[i + c] = Math.round((data[i + c] * data[i + 3]) / 255);
  function sweep(input, output, lines, length, advance, stride) {
    const size = radius * 2 + 1;
    for (let i = 0; i < lines; i++)
      for (let c = 0; c < 4; c++) {
        const first = i * advance + c;
        let total = 0;
        for (let t = -radius; t < length; t++) {
          if (t + radius < length) total += input[first + (t + radius) * stride];
          if (t > radius) total -= input[first + (t - radius - 1) * stride];
          if (t >= 0) output[first + t * stride] = Math.round(total / size);
        }
      }
  }
  for (let pass = 0; pass < 3; pass++) {
    sweep(data, scratch, height, width, width * 4, 4);
    sweep(scratch, data, width, height, 4, width * 4);
  }
  for (let i = 0; i < data.length; i += 4)
    for (let c = 0; c < 3; c++)
      data[i + c] = data[i + 3] ? Math.min(255, Math.round((data[i + c] * 255) / data[i + 3])) : 0;
}

export function createSurface(raster, width = 300, height = 150, copyImageData2DPixels) {
  dimensions(width, height);
  let bytes,
    points = [],
    matrix = [1, 0, 0, 1, 0, 0];
  const stack = [],
    subpaths = [];
  const canvas = {
    get width() {
      return width;
    },
    get height() {
      return height;
    },
    set width(w) {
      dimensions(w, height);
      width = w;
      reset();
    },
    set height(h) {
      dimensions(width, h);
      height = h;
      reset();
    },
    get data() {
      return (bytes ??= new Uint8Array(width * height * 4));
    },
    getContext(kind) {
      return kind === '2d' ? ctx : null;
    }
  };
  const defaults = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    globalAlpha: 1,
    lineWidth: 1,
    font: '10px sans-serif',
    textBaseline: 'alphabetic',
    filter: 'none',
    globalCompositeOperation: 'source-over'
  };
  function reset() {
    bytes = undefined;
    points = [];
    subpaths.length = 0;
    stack.length = 0;
    matrix = [1, 0, 0, 1, 0, 0];
    Object.assign(ctx, defaults);
  }
  const point = (x, y) => [x * matrix[0] + y * matrix[2] + matrix[4], x * matrix[1] + y * matrix[3] + matrix[5]];
  function pixel(x, y, paint) {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const data = canvas.data,
      at = (y * width + x) * 4;
    if (!paint) {
      data.fill(0, at, at + 4);
      return;
    }
    const col = typeof paint === 'function' ? paint(x, y) : paint;
    const previous = data[at + 3] / 255;
    let a = clamp(col[3] * ctx.globalAlpha),
      base = previous * (1 - a);
    if (ctx.globalCompositeOperation === 'destination-in') {
      base = previous * a;
      a = 0;
    }
    if (ctx.globalCompositeOperation === 'source-in') {
      a *= previous;
      base = 0;
    }
    if (ctx.globalCompositeOperation === 'destination-over') {
      base = previous;
      a *= 1 - previous;
    }
    const total = a + base;
    if (total > 0) for (let i = 0; i < 3; i++) data[at + i] = Math.round((data[at + i] * base + col[i] * a) / total);
    data[at + 3] = Math.round(total * 255);
    if (!data[at + 3]) data.fill(0, at, at + 3);
  }
  function fill(list, paint) {
    if (list.length < 3) return;
    if (typeof paint === 'function') {
      const [a, b, c, d, tx, ty] = matrix,
        det = a * d - b * c,
        sample = paint;
      if (!det) return;
      paint = (x, y) =>
        sample(((x + 0.5 - tx) * d - (y + 0.5 - ty) * c) / det, ((y + 0.5 - ty) * a - (x + 0.5 - tx) * b) / det);
    }
    let min = height,
      max = 0;
    for (const [, y] of list) {
      min = Math.min(y, min);
      max = Math.max(y, max);
    }
    for (let row = Math.max(0, Math.floor(min)); row < Math.min(max, height); row++) {
      const cuts = [],
        y = row + 0.5;
      let [a, b] = list[list.length - 1];
      for (const [x, v] of list) {
        if (v > y !== b > y) cuts.push(a + ((x - a) * (y - b)) / (v - b));
        a = x;
        b = v;
      }
      cuts.sort((a, b) => a - b);
      for (let i = 1; i < cuts.length; i += 2)
        for (let x = Math.max(0, Math.ceil(cuts[i - 1] - 0.5)); x < Math.min(width, cuts[i] - 0.5); x++)
          pixel(x, row, paint);
    }
  }
  function rect(x, y, w, h) {
    return [point(x, y), point(x + w, y), point(x + w, y + h), point(x, y + h), point(x, y)];
  }
  function stroke(list, paint) {
    for (let i = 1; i < list.length; i++) {
      const [x, y] = list[i - 1],
        [a, b] = list[i],
        dx = a - x,
        dy = b - y,
        len = Math.hypot(dx, dy);
      if (!len) continue;
      const r = (ctx.lineWidth * Math.sqrt(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]))) / 2;
      const nx = (dy * r) / len,
        ny = (-dx * r) / len;
      fill(
        [
          [x + nx, y + ny],
          [a + nx, b + ny],
          [a - nx, b - ny],
          [x - nx, y - ny]
        ],
        paint
      );
    }
  }
  function imageData(w, h) {
    dimensions(w, h);
    return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
  }
  function run(text) {
    const size = Math.max(1, Math.round(Number(/([\d.]+)px/.exec(ctx.font)?.[1] ?? 10)));
    return { text: String(text), size, weight: /bold|[6-9]00 /.test(ctx.font) ? 700 : 400 };
  }
  const ctx = {
    ...defaults,
    canvas,
    save() {
      stack.push([matrix.slice(), Object.fromEntries(Object.keys(defaults).map(k => [k, this[k]]))]);
    },
    restore() {
      if (stack.length) {
        const [m, style] = stack.pop();
        matrix = m;
        Object.assign(this, style);
      }
    },
    scale(x, y) {
      matrix[0] *= x;
      matrix[1] *= x;
      matrix[2] *= y;
      matrix[3] *= y;
    },
    translate(x, y) {
      [matrix[4], matrix[5]] = point(x, y);
    },
    rotate(theta) {
      const [a, b, c, d, x, y] = matrix,
        s = Math.sin(theta),
        k = Math.cos(theta);
      matrix = [a * k + c * s, b * k + d * s, c * k - a * s, d * k - b * s, x, y];
    },
    beginPath() {
      subpaths.length = 0;
      points = [];
    },
    closePath() {
      if (points.length) points.push(points[0]);
    },
    moveTo(x, y) {
      if (points.length > 1) subpaths.push(points);
      points = [point(x, y)];
    },
    lineTo(x, y) {
      points.push(point(x, y));
    },
    rect(x, y, w, h) {
      if (points.length > 1) subpaths.push(points);
      points = rect(x, y, w, h);
    },
    quadraticCurveTo(cx, cy, x, y) {
      const [a, b] = points.at(-1) ?? point(cx, cy),
        [p, q] = point(cx, cy),
        [u, v] = point(x, y);
      for (let i = 1; i <= 12; i++) {
        const t = i / 12,
          s = 1 - t;
        points.push([a * s * s + 2 * p * s * t + u * t * t, b * s * s + 2 * q * s * t + v * t * t]);
      }
    },
    bezierCurveTo(cx, cy, bx, by, x, y) {
      const [a, b] = points.at(-1) ?? point(cx, cy),
        [p, q] = point(cx, cy),
        [c, d] = point(bx, by),
        [u, v] = point(x, y);
      for (let i = 1; i <= 18; i++) {
        const t = i / 18,
          s = 1 - t;
        points.push([
          a * s ** 3 + 3 * p * s * s * t + 3 * c * s * t * t + u * t ** 3,
          b * s ** 3 + 3 * q * s * s * t + 3 * d * s * t * t + v * t ** 3
        ]);
      }
    },
    arc(x, y, r, start, end) {
      this.ellipse(x, y, r, r, 0, start, end);
    },
    ellipse(x, y, rx, ry, angle, start, end) {
      const n = Math.min(128, Math.max(12, Math.ceil((rx + ry) / 2))),
        s = Math.sin(angle),
        c = Math.cos(angle);
      for (let i = 0; i <= n; i++) {
        const a = start + ((end - start) * i) / n,
          dx = rx * Math.cos(a),
          dy = ry * Math.sin(a);
        this.lineTo(x + dx * c - dy * s, y + dy * c + dx * s);
      }
    },
    fill() {
      const paint = color(this.fillStyle);
      for (const subpath of subpaths) fill(subpath, paint);
      fill(points, paint);
    },
    stroke() {
      const paint = color(this.strokeStyle);
      for (const subpath of subpaths) stroke(subpath, paint);
      stroke(points, paint);
    },
    fillRect(x, y, w, h) {
      fill(rect(x, y, w, h), color(this.fillStyle));
    },
    strokeRect(x, y, w, h) {
      stroke(rect(x, y, w, h), color(this.strokeStyle));
    },
    clearRect(x, y, w, h) {
      fill(rect(x, y, w, h), null);
    },
    createLinearGradient(x, y, u, v) {
      const dx = u - x,
        dy = v - y;
      return gradient((a, b) => ((a - x) * dx + (b - y) * dy) / (dx * dx + dy * dy || 1));
    },
    createRadialGradient(x, y, r, u, v, s) {
      return gradient((a, b) => (Math.hypot(a - u, b - v) - r) / (s - r || 1));
    },
    createImageData: imageData,
    getImageData(x, y, w, h) {
      const image = imageData(w, h);
      for (let row = 0; row < h; row++) {
        const line = y + row;
        if (line < 0 || line >= height || x + w <= 0 || x >= width) continue;
        const start = (line * width + Math.max(0, x)) * 4,
          end = (line * width + Math.min(width, x + w)) * 4;
        image.data.set(canvas.data.subarray(start, end), (row * w + Math.max(0, -x)) * 4);
      }
      return image;
    },
    putImageData({ width: w, height: h, data }, x, y) {
      for (let row = 0; row < h; row++) {
        const line = y + row;
        if (line < 0 || line >= height || x + w <= 0 || x >= width) continue;
        const start = (row * w + Math.max(0, -x)) * 4,
          end = (row * w + Math.min(w, width - x)) * 4;
        canvas.data.set(data.subarray(start, end), (line * width + Math.max(0, x)) * 4);
      }
    },
    drawImage(src, ...args) {
      const { width: w, height: h } = src;
      const data = src === canvas ? canvas.data.slice() : src.data;
      if (!data) throw new Error('Wing scratch surfaces require decoded pixels');
      const [sx, sy, sw, sh, x, y, dw = w, dh = h] = args.length === 8 ? args : [0, 0, w, h, ...args];
      const radius = Number(/^blur\(([\d.]+)px\)$/.exec(this.filter)?.[1]);
      if (radius > 0) {
        const target = createSurface(raster, Math.ceil(Math.abs(dw)), Math.ceil(Math.abs(dh)), copyImageData2DPixels);
        target.getContext('2d').drawImage(src, sx, sy, sw, sh, 0, 0, target.width, target.height);
        blur(target, Math.max(1, Math.min(128, Math.round(radius))));
        const filter = this.filter;
        this.filter = 'none';
        try {
          return this.drawImage(target, x, y, dw, dh);
        } finally {
          this.filter = filter;
        }
      }
      const [a, b, c, d, tx, ty] = matrix,
        det = a * d - b * c;
      if (!det || !dw || !dh) return;
      const corners = rect(x, y, dw, dh),
        xs = corners.map(p => p[0]),
        ys = corners.map(p => p[1]);
      const left = Math.max(0, Math.floor(Math.min(...xs))),
        right = Math.min(width, Math.ceil(Math.max(...xs)));
      const top = Math.max(0, Math.floor(Math.min(...ys))),
        bottom = Math.min(height, Math.ceil(Math.max(...ys)));
      const sample = [0, 0, 0, 0];
      for (let j = top; j < bottom; j++)
        for (let i = left; i < right; i++) {
          const u = (((i + 0.5 - tx) * d - (j + 0.5 - ty) * c) / det - x) / dw,
            v = (((j + 0.5 - ty) * a - (i + 0.5 - tx) * b) / det - y) / dh;
          if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
          const px = Math.floor(sx + sw * u),
            py = Math.floor(sy + sh * v);
          if (px < 0 || py < 0 || px >= w || py >= h) continue;
          const index = (py * w + px) * 4;
          sample[0] = data[index];
          sample[1] = data[index + 1];
          sample[2] = data[index + 2];
          sample[3] = data[index + 3] / 255;
          pixel(i, j, sample);
        }
    },
    measureText(text) {
      return { width: raster.measureText([run(text)])[0] };
    },
    fillText(text, x, y) {
      const row = run(text),
        w = Math.ceil(this.measureText(text).width) + 4,
        h = Math.ceil(row.size * 1.5);
      if (!row.text) return;
      const pixels = raster.drawText(w, h, [{ ...row, x: 0, y: 0, maxWidth: w, color: this.fillStyle }]);
      this.drawImage(
        { width: w, height: h, data: copyImageData2DPixels(pixels) },
        x,
        this.textBaseline === 'middle' ? y - h / 2 : y - row.size
      );
    }
  };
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
