// SPDX-License-Identifier: Apache-2.0
// Rulers for a picture that is put together from many frames. They read finished frames, RGBA with 8 bits each, next to
// a reference of the same moments: the average of many shifted pictures without any history. All results are in steps of
// brightness from 0 to 255, so 1 is about the smallest change a screen can show.

/** Brightness of each pixel, 0 to 255. */
export function brightness(pixels, out = new Float32Array(pixels.length / 4)) {
  for (let i = 0, at = 0; i < out.length; i++, at += 4)
    out[i] = pixels[at] * 0.2126 + pixels[at + 1] * 0.7152 + pixels[at + 2] * 0.0722;
  return out;
}

const share = (values, part) => {
  const sorted = Float32Array.from(values).sort();
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))] : 0;
};

/**
 * How much neighbouring frames differ beyond what the reference says they should. Call `add(frame, reference)` for each
 * frame in order; without a reference nothing should have changed, as under a still camera in a still scene. `mean` is
 * over every pixel and `worst` is the pixel at 99%, each pixel averaged over time. With `patch` above 1 the ruler looks
 * at the brightness of squares that many pixels wide: under a moving camera a soft picture then does not count as an
 * unsteady one, and only thin things that come and go do.
 */
export function createFlickerRuler(width, height, patch = 1) {
  const columns = Math.floor(width / patch),
    rows = Math.floor(height / patch),
    size = columns * rows,
    total = new Float32Array(size);
  const squares = pixels => {
    const all = brightness(pixels);
    if (patch === 1) return all;
    const out = new Float32Array(size);
    for (let y = 0; y < rows * patch; y++)
      for (let x = 0; x < columns * patch; x++)
        out[Math.floor(y / patch) * columns + Math.floor(x / patch)] += all[y * width + x] / (patch * patch);
    return out;
  };
  let last,
    lastReference,
    count = 0;
  return {
    add(pixels, reference) {
      const now = squares(pixels),
        should = reference && squares(reference);
      if (last) {
        for (let i = 0; i < size; i++)
          total[i] += Math.abs(now[i] - last[i] - (should && lastReference ? should[i] - lastReference[i] : 0));
        count++;
      }
      last = now;
      lastReference = should;
    },
    result() {
      const each = total.map(value => value / Math.max(1, count));
      return { mean: each.reduce((sum, value) => sum + value, 0) / size, worst: share(each, 0.99), pairs: count, each };
    }
  };
}

/**
 * What a moving thing leaves behind it. `background` is the scene without the thing, from the same still camera. A pixel
 * counts when the reference showed the thing there within the last `reach` frames and shows the bare background now;
 * `byAge[n]` is the mean error of pixels it left n + 1 frames ago, and `mean` the mean of them all.
 */
export function createTrailRuler(width, height, background, reach = 12) {
  const size = width * height,
    empty = brightness(background),
    age = new Uint8Array(size).fill(255),
    sums = new Float64Array(reach),
    counts = new Float64Array(reach);
  return {
    add(pixels, reference) {
      const now = brightness(pixels),
        should = brightness(reference);
      for (let i = 0; i < size; i++) {
        const off = Math.abs(should[i] - empty[i]);
        if (off > 6) age[i] = 0;
        else if (age[i] < 255) {
          age[i]++;
          // The soft rim of the thing itself is not its trail.
          if (off <= 1 && age[i] <= reach) {
            sums[age[i] - 1] += Math.abs(now[i] - should[i]);
            counts[age[i] - 1]++;
          }
        }
      }
    },
    result() {
      const all = counts.reduce((sum, value) => sum + value, 0);
      return {
        mean: all ? sums.reduce((sum, value) => sum + value, 0) / all : 0,
        byAge: Array.from(sums, (sum, i) => (counts[i] ? sum / counts[i] : 0)),
        pixels: all
      };
    }
  };
}

/**
 * How near one frame is to its reference: `error`, the root of the mean squared difference; `psnr` in decibels; and
 * `detail`, how much of the reference's local contrast is there, where 1 is all of it, less is blur and more is noise
 * or sharpening. `mask(x, y)` limits the comparison to some pixels.
 */
export function compareFrames(pixels, reference, width, height, mask) {
  const now = brightness(pixels),
    should = brightness(reference);
  let squares = 0,
    count = 0,
    along = 0,
    whole = 0;
  for (let y = 0; y < height - 1; y++)
    for (let x = 0; x < width - 1; x++) {
      if (mask && !mask(x, y)) continue;
      const at = y * width + x;
      squares += (now[at] - should[at]) ** 2;
      count++;
      for (const step of [1, width]) {
        const slope = should[at + step] - should[at];
        along += (now[at + step] - now[at]) * slope;
        whole += slope * slope;
      }
    }
  const error = Math.sqrt(squares / Math.max(1, count));
  return { error, psnr: 20 * Math.log10(255 / Math.max(error, 1e-6)), detail: whole ? along / whole : 1 };
}
