// SPDX-License-Identifier: Apache-2.0
/**
 * Raster operations for MotionForge: cutting a character illustration into parts by pixel ownership, rebuilding
 * the rest pose, scaling parts for the atlas and growing or trimming masks.
 *
 * Image shapes, all row-major with a top-left origin:
 * - raster: `{ width, height, data }` where `data` is a Uint8Array of straight (not premultiplied) RGBA8;
 * - mask: the same shape with one byte a pixel holding 0 or 1 (readers treat any non-zero byte as 1);
 * - grey image: one byte a pixel holding 0–255.
 *
 * Every side is an integer from 1 to MAX_SIDE. Positional arguments (crop edges, offsets, polygon points) lie within
 * ±MAX_COORDINATE. Functions validate their inputs and throw TypeError or RangeError naming the argument; loops are
 * bounded by the image sizes and the declared argument counts. The same input always gives the same bytes.
 */

/** Largest accepted width or height. */
export const MAX_SIDE = 16384;
/** Largest accepted magnitude of a crop edge, an offset or a polygon coordinate. */
export const MAX_COORDINATE = 16777216;
/** Largest accepted number of polygon points. */
export const MAX_POLYGON_POINTS = 262144;

/**
 * @typedef {{ width: number, height: number, data: Uint8Array }} Raster straight RGBA8, 4 bytes a pixel
 * @typedef {{ width: number, height: number, data: Uint8Array }} Mask one byte a pixel, 0 or 1
 * @typedef {{ width: number, height: number, data: Uint8Array }} Grey one byte a pixel, 0–255
 * @typedef {[number, number, number, number]} Box `[left, top, right, bottom]`, right and bottom exclusive
 */

function checkInteger(value, name, min, max) {
  if (typeof value !== 'number') throw new TypeError(`${name} must be a number, got ${typeof value}`);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer from ${min} to ${max}, got ${value}`);
  }
}

function checkCoordinate(value, name) {
  if (typeof value !== 'number') throw new TypeError(`${name} must be a number, got ${typeof value}`);
  if (!Number.isFinite(value) || Math.abs(value) > MAX_COORDINATE) {
    throw new RangeError(`${name} must be a finite number within ±${MAX_COORDINATE}, got ${value}`);
  }
  return value;
}

function imageChannels(image, name) {
  if (image === null || typeof image !== 'object') {
    throw new TypeError(`${name} must be an image object { width, height, data }`);
  }
  checkInteger(image.width, `${name}.width`, 1, MAX_SIDE);
  checkInteger(image.height, `${name}.height`, 1, MAX_SIDE);
  if (!(image.data instanceof Uint8Array)) throw new TypeError(`${name}.data must be a Uint8Array`);
  const pixels = image.width * image.height;
  if (image.data.length === pixels * 4) return 4;
  if (image.data.length === pixels) return 1;
  throw new RangeError(`${name}.data holds ${image.data.length} bytes; expected ${pixels} or ${pixels * 4}`);
}

/**
 * Checks that `raster` is a well-formed RGBA8 raster.
 * @param {unknown} raster
 * @param {string} [name] argument name used in error messages
 */
export function assertRaster(raster, name = 'raster') {
  if (imageChannels(raster, name) !== 4) throw new RangeError(`${name}.data must hold width × height × 4 bytes`);
}

/**
 * Checks that `mask` is a well-formed one-byte-a-pixel image (a mask or a grey image).
 * @param {unknown} mask
 * @param {string} [name] argument name used in error messages
 */
export function assertMask(mask, name = 'mask') {
  if (imageChannels(mask, name) !== 1) throw new RangeError(`${name}.data must hold width × height bytes`);
}

function checkSameSize(a, b, nameA, nameB) {
  if (a.width !== b.width || a.height !== b.height) {
    throw new RangeError(`${nameA} is ${a.width}×${a.height} but ${nameB} is ${b.width}×${b.height}`);
  }
}

/**
 * Creates a fully transparent raster.
 * @param {number} width
 * @param {number} height
 * @returns {Raster}
 */
export function createRaster(width, height) {
  checkInteger(width, 'width', 1, MAX_SIDE);
  checkInteger(height, 'height', 1, MAX_SIDE);
  return { width, height, data: new Uint8Array(width * height * 4) };
}

/**
 * Creates an all-zero mask (also usable as a black grey image).
 * @param {number} width
 * @param {number} height
 * @returns {Mask}
 */
export function createMask(width, height) {
  checkInteger(width, 'width', 1, MAX_SIDE);
  checkInteger(height, 'height', 1, MAX_SIDE);
  return { width, height, data: new Uint8Array(width * height) };
}

/**
 * Copies a raster; masks and grey images are copied the same way.
 * @template {Raster | Mask | Grey} T
 * @param {T} image
 * @returns {T}
 */
export function cloneRaster(image) {
  imageChannels(image, 'image');
  return /** @type {T} */ ({ width: image.width, height: image.height, data: new Uint8Array(image.data) });
}

/**
 * Cuts the box `[left, right) × [top, bottom)` out of a raster (or a mask or grey image). The box may extend past
 * the source; the area outside it comes back as zero bytes, i.e. transparent for a raster.
 * @template {Raster | Mask | Grey} T
 * @param {T} image
 * @param {number} left
 * @param {number} top
 * @param {number} right exclusive
 * @param {number} bottom exclusive
 * @returns {T}
 */
export function crop(image, left, top, right, bottom) {
  const channels = imageChannels(image, 'image');
  checkInteger(left, 'left', -MAX_COORDINATE, MAX_COORDINATE);
  checkInteger(top, 'top', -MAX_COORDINATE, MAX_COORDINATE);
  checkInteger(right, 'right', -MAX_COORDINATE, MAX_COORDINATE);
  checkInteger(bottom, 'bottom', -MAX_COORDINATE, MAX_COORDINATE);
  const width = right - left;
  const height = bottom - top;
  checkInteger(width, 'crop width (right - left)', 1, MAX_SIDE);
  checkInteger(height, 'crop height (bottom - top)', 1, MAX_SIDE);
  const data = new Uint8Array(width * height * channels);
  const x0 = Math.max(left, 0);
  const x1 = Math.min(right, image.width);
  const y0 = Math.max(top, 0);
  const y1 = Math.min(bottom, image.height);
  if (x0 < x1) {
    for (let y = y0; y < y1; y++) {
      const from = (y * image.width + x0) * channels;
      data.set(image.data.subarray(from, from + (x1 - x0) * channels), ((y - top) * width + (x0 - left)) * channels);
    }
  }
  return /** @type {T} */ ({ width, height, data });
}

/**
 * Builds the mask of pixels whose alpha is at least `threshold`.
 * @param {Raster} raster
 * @param {number} [threshold] integer 0–256; the default 1 selects every pixel that is not fully transparent
 * @returns {Mask}
 */
export function alphaMask(raster, threshold = 1) {
  assertRaster(raster);
  checkInteger(threshold, 'threshold', 0, 256);
  const { width, height, data } = raster;
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = data[i * 4 + 3] >= threshold ? 1 : 0;
  return { width, height, data: out };
}

function boundingBox(data, width, height, stride, offset) {
  let left = width;
  let right = -1;
  let top = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    let k = y * width * stride + offset;
    let first = -1;
    let last = -1;
    for (let x = 0; x < width; x++, k += stride) {
      if (data[k] !== 0) {
        if (first < 0) first = x;
        last = x;
      }
    }
    if (first < 0) continue;
    if (top < 0) top = y;
    bottom = y;
    if (first < left) left = first;
    if (last > right) right = last;
  }
  return top < 0 ? null : [left, top, right + 1, bottom + 1];
}

/**
 * Finds the bounding box of the pixels with alpha above 0.
 * @param {Raster} raster
 * @returns {Box | null} `[left, top, right, bottom]` with right and bottom exclusive, or null when fully transparent
 */
export function alphaBBox(raster) {
  assertRaster(raster);
  return boundingBox(raster.data, raster.width, raster.height, 4, 3);
}

/**
 * Finds the bounding box of the set (non-zero) pixels of a mask.
 * @param {Mask} mask
 * @returns {Box | null} `[left, top, right, bottom]` with right and bottom exclusive, or null when empty
 */
export function maskBBox(mask) {
  assertMask(mask);
  return boundingBox(mask.data, mask.width, mask.height, 1, 0);
}

/**
 * Composes `src` over `dst` in place (source-over, straight alpha), with the top-left of `src` at `(x, y)` in `dst`;
 * the part of `src` outside `dst` is ignored.
 *
 * With alphas as fractions, out_a = sa + da(1 − sa) and out_rgb = (s·sa + d·da(1 − sa)) / out_a. Both are evaluated
 * exactly in integers and rounded to the nearest level, ties rounding up (away from zero). Consequences relied upon:
 * a source pixel of alpha 0 leaves the destination unchanged (this takes precedence), a source pixel of alpha 255
 * replaces the destination exactly, and a source pixel over a fully transparent destination is copied unchanged.
 * Partial-alpha results may differ by one level from implementations that approximate the division.
 * @param {Raster} dst modified
 * @param {Raster} src
 * @param {number} [x] integer column of `src`'s left edge in `dst`
 * @param {number} [y] integer row of `src`'s top edge in `dst`
 * @returns {Raster} `dst`
 */
export function alphaComposite(dst, src, x = 0, y = 0) {
  assertRaster(dst, 'dst');
  assertRaster(src, 'src');
  checkInteger(x, 'x', -MAX_COORDINATE, MAX_COORDINATE);
  checkInteger(y, 'y', -MAX_COORDINATE, MAX_COORDINATE);
  const d = dst.data;
  const s = src.data;
  const x0 = Math.max(0, x);
  const x1 = Math.min(dst.width, x + src.width);
  const y0 = Math.max(0, y);
  const y1 = Math.min(dst.height, y + src.height);
  for (let py = y0; py < y1; py++) {
    let di = (py * dst.width + x0) * 4;
    let si = ((py - y) * src.width + (x0 - x)) * 4;
    for (let px = x0; px < x1; px++, di += 4, si += 4) {
      const sa = s[si + 3];
      if (sa === 0) continue;
      const da = d[di + 3];
      if (sa === 255 || da === 0) {
        d[di] = s[si];
        d[di + 1] = s[si + 1];
        d[di + 2] = s[si + 2];
        d[di + 3] = sa;
        continue;
      }
      // Weights in units of 1/65025: the source contributes sa·255, the destination da·(255 − sa).
      const ws = sa * 255;
      const wd = da * (255 - sa);
      const total = ws + wd;
      const twice = total * 2;
      d[di] = Math.floor((2 * (s[si] * ws + d[di] * wd) + total) / twice);
      d[di + 1] = Math.floor((2 * (s[si + 1] * ws + d[di + 1] * wd) + total) / twice);
      d[di + 2] = Math.floor((2 * (s[si + 2] * ws + d[di + 2] * wd) + total) / twice);
      d[di + 3] = Math.floor((twice + 255) / 510);
    }
  }
  return dst;
}

// ---------------------------------------------------------------------------------------------------------------
// Resampling

let premultiplyLookup = null;

/** c·a/255 indexed by (a << 8) | c. */
function premultiplyTable() {
  if (premultiplyLookup === null) {
    premultiplyLookup = new Float64Array(65536);
    for (let a = 0; a < 256; a++) {
      for (let c = 0; c < 256; c++) premultiplyLookup[(a << 8) | c] = (c * a) / 255;
    }
  }
  return premultiplyLookup;
}

function lanczos3(x) {
  if (x === 0) return 1;
  if (x <= -3 || x >= 3 || Number.isInteger(x)) return 0;
  const p = Math.PI * x;
  return (3 * Math.sin(p) * Math.sin(p / 3)) / (p * p);
}

/**
 * Per output sample: the first input index, the tap count and normalised weights. Output sample i covers the input
 * interval centred on (i + 0.5)·in/out; when shrinking, the kernel is stretched by in/out so it also filters.
 */
function weightTable(inSize, outSize) {
  const stretch = inSize > outSize ? inSize / outSize : 1;
  const support = 3 * stretch;
  const span = Math.ceil(support) * 2 + 2;
  const first = new Int32Array(outSize);
  const count = new Int32Array(outSize);
  const weights = new Float64Array(outSize * span);
  for (let i = 0; i < outSize; i++) {
    const center = ((2 * i + 1) * inSize) / (2 * outSize);
    const lo = Math.max(0, Math.floor(center - support));
    const hi = Math.min(inSize - 1, Math.ceil(center + support));
    const base = i * span;
    let sum = 0;
    for (let j = lo; j <= hi; j++) {
      const w = lanczos3((j + 0.5 - center) / stretch);
      weights[base + j - lo] = w;
      sum += w;
    }
    for (let j = lo; j <= hi; j++) weights[base + j - lo] /= sum;
    first[i] = lo;
    count[i] = hi - lo + 1;
  }
  return { first, count, weights, span };
}

/** Premultiplied row `y` as floats: converted from bytes into `scratch`, or a view of a float buffer. */
function loadRow(source, fromBytes, width, y, scratch) {
  const start = y * width * 4;
  if (!fromBytes) return source.subarray(start, start + width * 4);
  const table = premultiplyTable();
  for (let k = 0; k < width * 4; k += 4) {
    const a = source[start + k + 3];
    const base = a << 8;
    scratch[k] = table[base | source[start + k]];
    scratch[k + 1] = table[base | source[start + k + 1]];
    scratch[k + 2] = table[base | source[start + k + 2]];
    scratch[k + 3] = a;
  }
  return scratch;
}

function horizontalPass(source, fromBytes, inWidth, height, outWidth) {
  const { first, count, weights, span } = weightTable(inWidth, outWidth);
  const out = new Float32Array(outWidth * height * 4);
  const scratch = new Float64Array(inWidth * 4);
  for (let y = 0; y < height; y++) {
    const line = loadRow(source, fromBytes, inWidth, y, scratch);
    let o = y * outWidth * 4;
    for (let i = 0; i < outWidth; i++, o += 4) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let k = first[i] * 4;
      const base = i * span;
      for (let t = 0; t < count[i]; t++, k += 4) {
        const w = weights[base + t];
        r += w * line[k];
        g += w * line[k + 1];
        b += w * line[k + 2];
        a += w * line[k + 3];
      }
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = a;
    }
  }
  return out;
}

function verticalPass(source, fromBytes, width, inHeight, outHeight) {
  const { first, count, weights, span } = weightTable(inHeight, outHeight);
  const rowLength = width * 4;
  const out = new Float32Array(rowLength * outHeight);
  const scratch = new Float64Array(rowLength);
  const sum = new Float64Array(rowLength);
  for (let i = 0; i < outHeight; i++) {
    sum.fill(0);
    const base = i * span;
    for (let t = 0; t < count[i]; t++) {
      const line = loadRow(source, fromBytes, width, first[i] + t, scratch);
      const w = weights[base + t];
      for (let k = 0; k < rowLength; k++) sum[k] += w * line[k];
    }
    out.set(sum, i * rowLength);
  }
  return out;
}

function unpremultiply(buffer, width, height) {
  const out = createRaster(width, height);
  const data = out.data;
  for (let k = 0; k < buffer.length; k += 4) {
    let a = buffer[k + 3];
    if (!(a >= 0.5)) continue;
    if (a > 255) a = 255;
    data[k + 3] = Math.round(a);
    for (let c = k; c < k + 3; c++) {
      let v = buffer[c];
      if (v < 0) v = 0;
      else if (v > a) v = a;
      data[c] = Math.round((v * 255) / a);
    }
  }
  return out;
}

/**
 * Resamples a raster with a separable Lanczos-3 filter. When shrinking, the kernel support widens by the scale
 * factor so the result is antialiased. Filtering runs on premultiplied colour, so transparent pixels never bleed
 * their colour into visible ones; afterwards alpha is clamped to 0–255, colour to 0–alpha, and both are
 * un-premultiplied and rounded half up. Taps beyond the edge are dropped and the remaining weights renormalised, so a
 * constant image stays constant. A side that keeps its size is not filtered; the pass order depends only on the
 * sizes. Deterministic for a given Node release (weights use Math.sin).
 * @param {Raster} raster
 * @param {number} width
 * @param {number} height
 * @returns {Raster}
 */
export function resize(raster, width, height) {
  assertRaster(raster);
  checkInteger(width, 'width', 1, MAX_SIDE);
  checkInteger(height, 'height', 1, MAX_SIDE);
  const { width: inWidth, height: inHeight, data } = raster;
  if (width === inWidth && height === inHeight) return cloneRaster(raster);
  let buffer;
  if (width === inWidth) buffer = verticalPass(data, true, inWidth, inHeight, height);
  else if (height === inHeight) buffer = horizontalPass(data, true, inWidth, inHeight, width);
  else if (width * inHeight <= inWidth * height) {
    buffer = verticalPass(horizontalPass(data, true, inWidth, inHeight, width), false, width, inHeight, height);
  } else {
    buffer = horizontalPass(verticalPass(data, true, inWidth, inHeight, height), false, inWidth, height, width);
  }
  return unpremultiply(buffer, width, height);
}

/**
 * Shrinks a raster so its longer side is `maxSide`, keeping the aspect ratio (the shorter side is rounded to the
 * nearest pixel, at least 1). A raster that already fits is copied, never enlarged.
 * @param {Raster} raster
 * @param {number} maxSide
 * @returns {Raster}
 */
export function thumbnail(raster, maxSide) {
  assertRaster(raster);
  checkInteger(maxSide, 'maxSide', 1, MAX_SIDE);
  const longer = Math.max(raster.width, raster.height);
  if (longer <= maxSide) return cloneRaster(raster);
  const fit = side => Math.max(1, Math.floor((2 * side * maxSide + longer) / (2 * longer)));
  return resize(raster, fit(raster.width), fit(raster.height));
}

// ---------------------------------------------------------------------------------------------------------------
// Mask morphology

function morph(mask, size, grow) {
  assertMask(mask);
  checkInteger(size, 'size', 1, 2 * MAX_SIDE + 1);
  if (size % 2 === 0) throw new RangeError(`size must be odd, got ${size}`);
  const { width, height, data } = mask;
  const radius = (size - 1) / 2;
  // Horizontal pass: the count of set pixels in [x − radius, x + radius] slides along each row.
  const across = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let count = 0;
    for (let x = 0; x <= radius && x < width; x++) if (data[row + x] !== 0) count++;
    for (let x = 0; x < width; x++) {
      across[row + x] = (grow ? count > 0 : count === size) ? 1 : 0;
      const enter = x + radius + 1;
      if (enter < width && data[row + enter] !== 0) count++;
      const leave = x - radius;
      if (leave >= 0 && data[row + leave] !== 0) count--;
    }
  }
  // Vertical pass over the horizontal result, one running count per column.
  const out = new Uint8Array(width * height);
  const counts = new Int32Array(width);
  for (let y = 0; y <= radius && y < height; y++) {
    for (let x = 0; x < width; x++) counts[x] += across[y * width + x];
  }
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) out[row + x] = (grow ? counts[x] > 0 : counts[x] === size) ? 1 : 0;
    const enter = y + radius + 1;
    if (enter < height) {
      for (let x = 0; x < width; x++) counts[x] += across[enter * width + x];
    }
    const leave = y - radius;
    if (leave >= 0) {
      for (let x = 0; x < width; x++) counts[x] -= across[leave * width + x];
    }
  }
  return { width, height, data: out };
}

/**
 * Grows a mask: a pixel is set when any pixel in the `size`×`size` square centred on it is set. Pixels outside the
 * image count as 0.
 * @param {Mask} mask
 * @param {number} size odd window side (1, 3, 5 …); 1 copies the mask
 * @returns {Mask}
 */
export function dilate(mask, size) {
  return morph(mask, size, true);
}

/**
 * Trims a mask: a pixel stays set only when every pixel in the `size`×`size` square centred on it is set. Pixels
 * outside the image also count as 0, so the outer (size − 1) / 2 pixels of the image always come back clear.
 * @param {Mask} mask
 * @param {number} size odd window side (1, 3, 5 …); 1 copies the mask
 * @returns {Mask}
 */
export function erode(mask, size) {
  return morph(mask, size, false);
}

// ---------------------------------------------------------------------------------------------------------------
// Filling

/**
 * Fills, in place, the 4-connected region of pixels equal to the seed pixel's value. Iterative, with a work stack
 * bounded by the pixel count.
 * @param {Grey | Mask} grey modified
 * @param {number} x seed column
 * @param {number} y seed row
 * @param {number} value integer 0–255
 * @returns {number} the number of pixels changed (0 when the seed already holds `value`)
 */
export function floodFill(grey, x, y, value) {
  assertMask(grey, 'grey');
  const { width, height, data } = grey;
  checkInteger(x, 'x', 0, width - 1);
  checkInteger(y, 'y', 0, height - 1);
  checkInteger(value, 'value', 0, 255);
  const seed = y * width + x;
  const target = data[seed];
  if (target === value) return 0;
  const limit = width * height;
  let stack = new Int32Array(Math.min(limit, 1024));
  let top = 0;
  let filled = 0;
  // Pixels are written as they are pushed, so each one enters the stack at most once.
  const push = index => {
    data[index] = value;
    filled++;
    if (top === stack.length) {
      const grown = new Int32Array(Math.min(limit, stack.length * 2));
      grown.set(stack);
      stack = grown;
    }
    stack[top++] = index;
  };
  push(seed);
  while (top > 0) {
    const index = stack[--top];
    const px = index % width;
    if (px > 0 && data[index - 1] === target) push(index - 1);
    if (px < width - 1 && data[index + 1] === target) push(index + 1);
    if (index >= width && data[index - width] === target) push(index - width);
    if (index + width < limit && data[index + width] === target) push(index + width);
  }
  return filled;
}

/**
 * Sets the pixels of `[left, right) × [top, bottom)` in place; the box is clipped to the image and an empty box
 * changes nothing.
 * @param {Mask | Grey} mask modified
 * @param {number} left
 * @param {number} top
 * @param {number} right exclusive
 * @param {number} bottom exclusive
 * @param {number} [value] integer 0–255
 * @returns {Mask | Grey} `mask`
 */
export function fillRect(mask, left, top, right, bottom, value = 1) {
  assertMask(mask);
  checkInteger(left, 'left', -MAX_COORDINATE, MAX_COORDINATE);
  checkInteger(top, 'top', -MAX_COORDINATE, MAX_COORDINATE);
  checkInteger(right, 'right', -MAX_COORDINATE, MAX_COORDINATE);
  checkInteger(bottom, 'bottom', -MAX_COORDINATE, MAX_COORDINATE);
  checkInteger(value, 'value', 0, 255);
  const { width, height, data } = mask;
  const x0 = Math.max(0, left);
  const x1 = Math.min(width, right);
  if (x0 >= x1) return mask;
  for (let y = Math.max(0, top); y < Math.min(height, bottom); y++) data.fill(value, y * width + x0, y * width + x1);
  return mask;
}

function roundHalfUp(v) {
  return Math.floor(v + 0.5);
}

function fillSpan(data, row, width, from, to, value) {
  const start = Math.max(0, Math.ceil(from));
  const end = Math.min(width - 1, Math.floor(to));
  if (start <= end) data.fill(value, row + start, row + end + 1);
}

/** Sets every pixel whose centre lies inside the polygon by the non-zero rule, or on a non-horizontal edge. */
function fillInterior(mask, xs, ys, value) {
  const { width, height, data } = mask;
  const n = xs.length;
  const edges = [];
  let lastRow = -1;
  for (let i = 0; i < n; i++) {
    const j = i + 1 === n ? 0 : i + 1;
    if (ys[i] === ys[j]) continue;
    const down = ys[j] > ys[i];
    const x0 = down ? xs[i] : xs[j];
    const y0 = down ? ys[i] : ys[j];
    const x1 = down ? xs[j] : xs[i];
    const y1 = down ? ys[j] : ys[i];
    // Half-open in y: the edge owns the rows from its top end up to, but not including, its bottom end.
    const firstRow = Math.max(0, Math.ceil(y0));
    const endRow = Math.min(height - 1, Math.ceil(y1) - 1);
    if (firstRow > endRow) continue;
    edges.push({ x0, y0, dx: x1 - x0, dy: y1 - y0, dir: down ? 1 : -1, firstRow, endRow });
    if (endRow > lastRow) lastRow = endRow;
  }
  if (edges.length === 0) return;
  edges.sort((a, b) => a.firstRow - b.firstRow);
  let active = [];
  let next = 0;
  for (let py = edges[0].firstRow; py <= lastRow; py++) {
    while (next < edges.length && edges[next].firstRow <= py) active.push(edges[next++]);
    active = active.filter(edge => edge.endRow >= py);
    const crossings = active.map(edge => ({ x: edge.x0 + ((py - edge.y0) * edge.dx) / edge.dy, dir: edge.dir }));
    crossings.sort((a, b) => a.x - b.x || a.dir - b.dir);
    let winding = 0;
    let start = 0;
    for (const crossing of crossings) {
      const before = winding;
      winding += crossing.dir;
      if (before === 0) start = crossing.x;
      else if (winding === 0) fillSpan(data, py * width, width, start, crossing.x, value);
    }
  }
}

/**
 * Draws a one-pixel segment: along the major axis every pixel column (or row) between the endpoints, rounded half
 * up, gets the pixel nearest the exact line, ties rounding up. Endpoints are put in a fixed order first, so the
 * result does not depend on the drawing direction. Only the in-image part of the major axis is walked.
 */
function drawSegment(mask, ax, ay, bx, by, value) {
  const { width, height, data } = mask;
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0 && dy === 0) {
    const px = roundHalfUp(ax);
    const py = roundHalfUp(ay);
    if (px >= 0 && px < width && py >= 0 && py < height) data[py * width + px] = value;
    return;
  }
  if (Math.abs(dx) >= Math.abs(dy)) {
    const [x0, y0, x1, y1] = ax <= bx ? [ax, ay, bx, by] : [bx, by, ax, ay];
    const last = Math.min(width - 1, roundHalfUp(x1));
    for (let px = Math.max(0, roundHalfUp(x0)); px <= last; px++) {
      const t = px < x0 ? x0 : px > x1 ? x1 : px;
      const py = roundHalfUp(y0 + ((t - x0) * (y1 - y0)) / (x1 - x0));
      if (py >= 0 && py < height) data[py * width + px] = value;
    }
  } else {
    const [x0, y0, x1, y1] = ay <= by ? [ax, ay, bx, by] : [bx, by, ax, ay];
    const last = Math.min(height - 1, roundHalfUp(y1));
    for (let py = Math.max(0, roundHalfUp(y0)); py <= last; py++) {
      const t = py < y0 ? y0 : py > y1 ? y1 : py;
      const px = roundHalfUp(x0 + ((t - y0) * (x1 - x0)) / (y1 - y0));
      if (px >= 0 && px < width) data[py * width + px] = value;
    }
  }
}

/**
 * Fills a polygon in place, including its boundary, the way an image editor fills a polygon and strokes its outline.
 * Point `[x, y]` is the centre of pixel (x, y), so a polygon with corners `[l, t]`, `[r, t]`, `[r, b]`, `[l, b]`
 * covers the same pixels as `fillRect(mask, l, t, r + 1, b + 1)`.
 *
 * A pixel is set when its centre lies inside the polygon by the non-zero winding rule (self-intersecting polygons
 * included; a region wound twice is still inside) or on its boundary, or when the one-pixel outline of an edge
 * passes through it (see the segment rule: each pixel along the major axis takes the pixel nearest the line, ties
 * rounding up). The polygon closes from the last point back to the first. One point sets one pixel, two draw a
 * segment. Coordinates may be fractional and may lie outside the image.
 * @param {Mask | Grey} mask modified
 * @param {ReadonlyArray<readonly [number, number]>} points
 * @param {number} [value] integer 0–255
 * @returns {Mask | Grey} `mask`
 */
export function fillPolygon(mask, points, value = 1) {
  assertMask(mask);
  checkInteger(value, 'value', 0, 255);
  if (!Array.isArray(points)) throw new TypeError('points must be an array of [x, y] pairs');
  const n = points.length;
  if (n > MAX_POLYGON_POINTS) throw new RangeError(`points holds ${n} entries; at most ${MAX_POLYGON_POINTS}`);
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const point = points[i];
    if (!Array.isArray(point) || point.length !== 2) throw new TypeError(`points[${i}] must be an [x, y] pair`);
    xs[i] = checkCoordinate(point[0], `points[${i}][0]`);
    ys[i] = checkCoordinate(point[1], `points[${i}][1]`);
  }
  if (n >= 3) fillInterior(mask, xs, ys, value);
  for (let i = 0; i < n; i++) {
    const j = i + 1 === n ? 0 : i + 1;
    drawSegment(mask, xs[i], ys[i], xs[j], ys[j], value);
  }
  return mask;
}

// ---------------------------------------------------------------------------------------------------------------
// Mask algebra and pixel copies

/**
 * @param {Mask} a
 * @param {Mask} b same size
 * @returns {Mask} 1 where both are set
 */
export function maskAnd(a, b) {
  assertMask(a, 'a');
  assertMask(b, 'b');
  checkSameSize(a, b, 'a', 'b');
  const out = new Uint8Array(a.data.length);
  for (let i = 0; i < out.length; i++) out[i] = a.data[i] !== 0 && b.data[i] !== 0 ? 1 : 0;
  return { width: a.width, height: a.height, data: out };
}

/**
 * @param {Mask} a
 * @param {Mask} b same size
 * @returns {Mask} 1 where either is set
 */
export function maskOr(a, b) {
  assertMask(a, 'a');
  assertMask(b, 'b');
  checkSameSize(a, b, 'a', 'b');
  const out = new Uint8Array(a.data.length);
  for (let i = 0; i < out.length; i++) out[i] = a.data[i] !== 0 || b.data[i] !== 0 ? 1 : 0;
  return { width: a.width, height: a.height, data: out };
}

/**
 * @param {Mask} mask
 * @returns {Mask} 1 where `mask` is clear
 */
export function maskNot(mask) {
  assertMask(mask);
  const out = new Uint8Array(mask.data.length);
  for (let i = 0; i < out.length; i++) out[i] = mask.data[i] === 0 ? 1 : 0;
  return { width: mask.width, height: mask.height, data: out };
}

/**
 * @param {Mask} mask
 * @returns {number} the number of set (non-zero) pixels
 */
export function countMask(mask) {
  assertMask(mask);
  let count = 0;
  for (let i = 0; i < mask.data.length; i++) if (mask.data[i] !== 0) count++;
  return count;
}

/**
 * Copies, in place, the RGBA of `src` into `dst` wherever `mask` is set. All three have the same size.
 * @param {Raster} dst modified
 * @param {Raster} src
 * @param {Mask} mask
 * @returns {Raster} `dst`
 */
export function pasteMasked(dst, src, mask) {
  assertRaster(dst, 'dst');
  assertRaster(src, 'src');
  assertMask(mask);
  checkSameSize(dst, src, 'dst', 'src');
  checkSameSize(dst, mask, 'dst', 'mask');
  for (let i = 0; i < mask.data.length; i++) {
    if (mask.data[i] === 0) continue;
    const k = i * 4;
    dst.data[k] = src.data[k];
    dst.data[k + 1] = src.data[k + 1];
    dst.data[k + 2] = src.data[k + 2];
    dst.data[k + 3] = src.data[k + 3];
  }
  return dst;
}

/**
 * Compares what two rasters show: true when they have the same size, their alpha channels are equal everywhere and
 * their RGB is equal wherever alpha is above 0. Colour under fully transparent pixels is ignored.
 * @param {Raster} a
 * @param {Raster} b
 * @returns {boolean}
 */
export function equalVisible(a, b) {
  assertRaster(a, 'a');
  assertRaster(b, 'b');
  if (a.width !== b.width || a.height !== b.height) return false;
  const p = a.data;
  const q = b.data;
  for (let k = 0; k < p.length; k += 4) {
    if (p[k + 3] !== q[k + 3]) return false;
    if (p[k + 3] !== 0 && (p[k] !== q[k] || p[k + 1] !== q[k + 1] || p[k + 2] !== q[k + 2])) return false;
  }
  return true;
}
