// SPDX-License-Identifier: Apache-2.0
// Small, detached UI surfaces. The native text rasterizer and WebGPU both
// use straight RGBA8. The main canvas always belongs to WebGPU.
(() => {
  'use strict';
  const native = globalThis.EgretWebGPUHost, desktop = globalThis.EgretDesktop;
  if (!desktop.measureTextInkRuns || !desktop.drawTextRuns) return;
  const contexts = new WeakMap(), stores = new WeakMap();
  const missing = what => { throw new DOMException(what + ' is not supported on a desktop text canvas', 'NotSupportedError'); };
  // Keep allocations within text.rs draw_runs limits, including pixel readback.
  function check(w, h) {
    if (![w, h].every(n => Number.isInteger(n) && n >= 0 && n <= 4096) || w * h > 1024 * 1024)
      throw new RangeError('Text canvas allows sides up to 4096 and at most 1048576 pixels');
  }
  const names = {black: '#000', white: '#fff', red: '#f00', green: '#008000', blue: '#00f', transparent: '#0000'};
  function color(value) {
    const text = String(value).trim().toLowerCase(), hex = Object.hasOwn(names, text) ? names[text] : text;
    if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(hex)) {
      const pairs = hex.length <= 5 ? hex.slice(1).split('').map(n => n + n) : hex.slice(1).match(/../g);
      const [r, g, b, a = 255] = pairs.map(n => parseInt(n, 16));
      return [r, g, b, a / 255];
    }
    const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*(\d*\.?\d+))?\s*\)$/.exec(text);
    if (rgb) return [...rgb.slice(1, 4).map(n => Math.min(255, Number(n))), Math.min(1, Number(rgb[4] ?? 1))];
    missing('This fillStyle');
  }
  function font(value) {
    const match = /^((?:(?:normal|bold|italic|[1-9]\d{0,2}|1000)\s+)*)(\d*\.?\d+)px\s+(.+)$/i.exec(value.trim());
    if (!match || !(match[2] > 0) || match[2] > 512 || match[3].length > 256) missing('This font');
    const style = match[1].toLowerCase().split(/\s+/);
    return {fontFamily: match[3], size: Number(match[2]), weight: style.includes('bold') ? 700 : Number(style.find(s => /^\d+$/.test(s)) ?? 400),
      italic: style.includes('italic')};
  }
  // Font assignment accepts subpixel CSS sizes (the label provider probes
  // with one). Actual runs must still fit the host's 1..512 pixel range.
  const fonts = Object.freeze({
    check(value, text = ' ') {
      try {
        const face = font(String(value)), words = String(text);
        if (face.size < 1 || words.length > 4096 || words.includes('\0')) return false;
        // System faces and their fallbacks are synchronous. This checks
        // readiness only, not that the named font contains every glyph.
        const ask = JSON.stringify([{...face, text: words}]);
        const width = desktop.measureTextRuns ? desktop.measureTextRuns(ask)?.[0] : desktop.measureTextInkRuns(ask)?.[0]?.width;
        return Number.isFinite(width);
      } catch { return false; }
    }
  });
  const defaults = () => ({lang: 'inherit', scale: 1, tx: 0, ty: 0, font: '10px sans-serif', face: font('10px sans-serif'), textAlign: 'start', textBaseline: 'alphabetic',
    fillStyle: '#000000', rgba: [0, 0, 0, 1], globalAlpha: 1});
  function resize(canvas, width, height) {
    const ctx = contexts.get(canvas);
    if (!ctx) return;
    check(width, height);
    stores.set(ctx, {width, height, pixels: new Uint8Array(width * height * 4), state: defaults(), stack: []});
  }
  function context(canvas, options) {
    if (contexts.has(canvas)) return contexts.get(canvas);
    check(canvas.width, canvas.height);
    if (options?.alpha === false || (options?.colorSpace && options.colorSpace !== 'srgb')) missing('This 2D surface format');
    const ctx = new TextContext(canvas);
    contexts.set(canvas, ctx);
    resize(canvas, canvas.width, canvas.height);
    return ctx;
  }
  function rect(x, y, width, height) {
    if (![x, y, width, height].every(Number.isFinite)) throw TypeError('A finite pixel rectangle is required');
    return [Math.trunc(width < 0 ? x + width : x), Math.trunc(height < 0 ? y + height : y),
      Math.abs(Math.trunc(width)), Math.abs(Math.trunc(height))];
  }
  // Composite straight color. Multiplying only by coverage would lose the
  // existing color under translucent glyph edges.
  function over(dst, i, r, g, b, alpha) {
    if (!alpha) return;
    const behind = dst[i + 3] / 255 * (1 - alpha), total = alpha + behind;
    const coverage = Math.round(total * 255);
    if (!coverage) return; // Preserve transparent black when alpha rounds down to zero.
    dst[i] = Math.round((r * alpha + dst[i] * behind) / total);
    dst[i + 1] = Math.round((g * alpha + dst[i + 1] * behind) / total);
    dst[i + 2] = Math.round((b * alpha + dst[i + 2] * behind) / total);
    dst[i + 3] = coverage;
  }
  function paint(store, [x0, y0, w0, h0], clear) {
    const {pixels, width, height, state} = store, {scale, tx, ty} = state, [r, g, b, a] = state.rgba;
    const [x, y, w, h] = rect(x0 * scale + tx, y0 * scale + ty, w0 * scale, h0 * scale);
    const left = Math.max(0, x), right = Math.min(width, x + w);
    if (right <= left) return;
    for (let row = Math.max(y, 0); row < Math.min(height, y + h); row++) {
      const begin = 4 * (row * width + left), end = 4 * (row * width + right);
      if (clear) pixels.fill(0, begin, end);
      else for (let i = begin; i < end; i += 4) over(pixels, i, r, g, b, a * state.globalAlpha);
    }
  }
  function shape(state, value, scale = 1) {
    const text = String(value).replace(/[\t\n\f\r]/g, ' ');
    if (text.length > 4096 || text.includes('\0')) missing('This text run');
    const size = state.face.size * scale;
    if (size < 1 || size > 512) missing('This raster font size');
    const run = {...state.face, text, size};
    const box = desktop.measureTextInkRuns(JSON.stringify([run]))?.[0];
    if (!box) missing('Text measurement');
    const align = {left: 0, start: 0, center: 0.5, end: 1, right: 1}[state.textAlign];
    const base = {top: box.ascent, middle: (box.ascent - box.descent) / 2, alphabetic: 0, bottom: -box.descent}[state.textBaseline];
    return {run, box, align, base};
  }
  class TextContext {
    constructor(canvas) {
      Object.defineProperty(this, 'canvas', {value: canvas});
      Object.preventExtensions(this);
    }
    get lang() { return stores.get(this).state.lang; }
    set lang(value) { stores.get(this).state.lang = String(value); }
    get font() { return stores.get(this).state.font; }
    set font(value) { const text = String(value); Object.assign(stores.get(this).state, {font: text, face: font(text)}); }
    get fillStyle() { return stores.get(this).state.fillStyle; }
    set fillStyle(value) { const text = String(value); Object.assign(stores.get(this).state, {fillStyle: text, rgba: color(text)}); }
    get globalAlpha() { return stores.get(this).state.globalAlpha; }
    set globalAlpha(value) { if (value >= 0 && value <= 1) stores.get(this).state.globalAlpha = Number(value); }
    get textAlign() { return stores.get(this).state.textAlign; }
    set textAlign(value) {
      if (!['left', 'right', 'center', 'start', 'end'].includes(value)) missing('This textAlign');
      stores.get(this).state.textAlign = value;
    }
    get textBaseline() { return stores.get(this).state.textBaseline; }
    set textBaseline(value) {
      if (!['top', 'middle', 'alphabetic', 'bottom'].includes(value)) missing('This textBaseline');
      stores.get(this).state.textBaseline = value;
    }
    save() { const store = stores.get(this); store.stack.push({...store.state}); }
    restore() { const store = stores.get(this); if (store.stack.length) store.state = store.stack.pop(); }
    // The Play atlas maps logical baselines to a scaled, translated pixel
    // rectangle. Metrics and getImageData stay in their original units.
    setTransform(a, b, c, d, tx, ty) {
      if (![a, tx, ty].every(Number.isFinite) || a <= 0 || a !== d || b !== 0 || c !== 0) missing('This transform');
      Object.assign(stores.get(this).state, {scale: a, tx, ty});
    }
    clearRect(...area) { paint(stores.get(this), area, true); }
    fillRect(...area) { paint(stores.get(this), area, false); }
    getImageData(...area) {
      const [x, y, w, h] = rect(...area);
      check(w, h);
      if (!w || !h) throw new DOMException('Empty readback area', 'IndexSizeError');
      const {width, height, pixels} = stores.get(this), data = new Uint8ClampedArray(w * h * 4);
      const left = Math.max(0, x), right = Math.min(width, x + w);
      if (left < right) for (let row = Math.max(0, y); row < Math.min(height, y + h); row++) {
        data.set(pixels.subarray((row * width + left) * 4, (row * width + right) * 4), ((row - y) * w + left - x) * 4);
      }
      return {data, width: w, height: h, colorSpace: 'srgb'};
    }
    measureText(text) {
      const {box, align, base} = shape(stores.get(this).state, text), offset = box.width * align;
      return {width: box.width, actualBoundingBoxLeft: offset - box.left, actualBoundingBoxRight: box.right - offset,
        actualBoundingBoxAscent: -box.top - base, actualBoundingBoxDescent: box.bottom + base,
        fontBoundingBoxAscent: box.ascent - base, fontBoundingBoxDescent: box.descent + base};
    }
    fillText(text, x, y, maxWidth = Infinity) {
      const {state, width, height, pixels} = stores.get(this);
      if (!width || !height || !Number.isFinite(x) || !Number.isFinite(y) || !(maxWidth > 0)) return;
      const [r, g, b, a] = state.rgba, opacity = state.globalAlpha * a;
      if (!opacity) return;
      const {run, box, align, base} = shape(state, text, state.scale);
      if (!box.width) return;
      const fit = Math.min(box.width, maxWidth * state.scale), scale = fit / box.width;
      const pen = x * state.scale + state.tx - fit * align, baseline = y * state.scale + state.ty + base;
      // Rasterize the clipped ink box with room for rounding. Do not allocate
      // a canvas-sized bitmap for each label on a large, sparse HUD.
      const left = Math.max(0, Math.floor(pen + box.left * scale) - 2);
      const top = Math.max(0, Math.floor(baseline + box.top) - 2);
      const w = Math.min(width, Math.ceil(pen + box.right * scale) + 2) - left;
      const h = Math.min(height, Math.ceil(baseline + box.bottom) + 2) - top;
      if (w <= 0 || h <= 0) return;
      const argb = 0xff000000 + (r << 16) + (g << 8) + b;
      const label = {...run, x: pen - left, y: baseline - box.ascent - top, maxWidth: fit, color: argb, strokeWidth: 0, strokeColor: argb};
      const drawn = desktop.drawTextRuns(w, h, JSON.stringify([label]));
      if (!drawn || drawn.pixels.length !== w * h * 4) missing('Text rasterization');
      const src = drawn.pixels;
      for (let row = 0; row < h; row++) for (let col = 0; col < w; col++) {
        const at = (row * w + col) * 4;
        over(pixels, ((top + row) * width + left + col) * 4, src[at], src[at + 1], src[at + 2], opacity * src[at + 3] / 255);
      }
    }
  }

  // Only the defaults used for plain game labels are supported. Refuse
  // attempts to enable another composition mode, direction or shadow.
  for (const [key, initial] of Object.entries({direction: 'ltr', globalCompositeOperation: 'source-over',
    shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, shadowColor: 'rgba(0, 0, 0, 0)'})) {
    Object.defineProperty(TextContext.prototype, key, {
      get() { return initial; },
      set(value) { if (value !== initial) missing('This ' + key); }
    });
  }

  class OffscreenCanvas {
    #width;
    #height;
    constructor(width, height) { check(width, height); this.#width = width; this.#height = height; }
    get width() { return this.#width; }
    set width(w) { check(w, this.#height); resize(this, w, this.#height); this.#width = w; }
    get height() { return this.#height; }
    set height(h) { check(this.#width, h); resize(this, this.#width, h); this.#height = h; }
    getContext(kind, options) { return kind === '2d' ? context(this, options) : null; }
    transferToImageBitmap() {
      const store = stores.get(contexts.get(this));
      if (!store || !store.width || !store.height) throw new DOMException('No 2D image', 'InvalidStateError');
      const image = native.canvasBitmap(store.width, store.height, store.pixels);
      store.pixels = new Uint8Array(store.pixels.length);
      return image;
    }
  }
  native.canvas2d = {fonts, context, resize, pixels: canvas => stores.get(contexts.get(canvas))?.pixels};
  Object.defineProperty(globalThis, 'OffscreenCanvas', {value: OffscreenCanvas, configurable: true, writable: true});
})();
