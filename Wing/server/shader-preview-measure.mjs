// SPDX-License-Identifier: Apache-2.0
// What the preview and examples/shader-effects/verify.mjs ask of pictures. A picture is { width, height, data }, four bytes a pixel, as a canvas gives them.
// Everything here is arithmetic on pixels, so tests/tools/shader-2d-tool.test.mjs can hold it to known pictures.

/** The mean difference of red, green and blue, and the share of pixels where one of them differs by more than `far`. */
export function difference(one, two, { far = 12, inside } = {}) {
  let sum = 0,
    apart = 0,
    count = 0,
    worst = 0;
  for (let y = 0; y < one.height; y++)
    for (let x = 0; x < one.width; x++) {
      if (inside && !inside(x, y)) continue;
      const at = 4 * (y * one.width + x);
      let most = 0;
      for (let channel = 0; channel < 3; channel++) {
        const gap = Math.abs(one.data[at + channel] - two.data[at + channel]);
        sum += gap;
        most = Math.max(most, gap);
      }
      worst = Math.max(worst, most);
      if (most > far) apart++;
      count++;
    }
  return { mean: count ? sum / count / 3 : 0, apart: count ? apart / count : 0, worst, count };
}

/** How much of each pixel is covered, 0 to 255, from the same frame on black and on white. */
export function coverage(black, white) {
  const cover = new Float32Array(black.width * black.height);
  for (let index = 0; index < cover.length; index++) {
    let through = 0;
    for (let channel = 0; channel < 3; channel++)
      through += white.data[4 * index + channel] - black.data[4 * index + channel];
    cover[index] = Math.min(Math.max(255 - through / 3, 0), 255);
  }
  return cover;
}

/** The share of pixels empty in `before` that something is drawn on in `after`. */
export function leaked(before, after) {
  let empty = 0,
    drawn = 0;
  for (let index = 0; index < before.length; index++) {
    if (before[index] > 1) continue;
    empty++;
    if (after[index] > 4) drawn++;
  }
  return empty ? drawn / empty : 0;
}

/**
 * The share of the pixels empty in `before` that are drawn on in `after` although the object is not near: nothing of it
 * lies within `side` pixels to the left or right, `down` pixels below what it draws or `up` pixels above. A filter may
 * draw around its object, and this tells a flame or a glow from a tint of the whole rectangle or a speck far away.
 */
export function strayed(before, after, width, { side, up, down }) {
  const height = before.length / width,
    // How many pixels of the object lie above and to the left, so that any rectangle is counted in four reads.
    sums = new Uint32Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++)
    for (let x = 0, row = 0; x < width; x++) {
      if (before[y * width + x] > 1) row++;
      sums[(y + 1) * (width + 1) + x + 1] = sums[y * (width + 1) + x + 1] + row;
    }
  const near = (x, y) => {
    const left = Math.max(x - side, 0),
      right = Math.min(x + side + 1, width),
      top = Math.max(y - down, 0) * (width + 1),
      bottom = Math.min(y + up + 1, height) * (width + 1);
    return sums[bottom + right] - sums[bottom + left] - sums[top + right] + sums[top + left] > 0;
  };
  let empty = 0,
    stray = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      if (before[index] > 1) continue;
      empty++;
      if (after[index] > 4 && !near(x, y)) stray++;
    }
  return empty ? stray / empty : 0;
}

/**
 * The share of half covered pixels whose own color is much darker than every solid pixel within two of them: the dark
 * line around a picture whose alpha was multiplied twice, or not at all.
 */
export function darkEdges(black, cover) {
  const { width, height, data } = black;
  let edges = 0,
    dark = 0;
  const light = index =>
    (0.299 * data[4 * index] + 0.587 * data[4 * index + 1] + 0.114 * data[4 * index + 2]) / (cover[index] / 255);
  for (let y = 2; y < height - 2; y++)
    for (let x = 2; x < width - 2; x++) {
      const index = y * width + x;
      if (cover[index] < 50 || cover[index] > 200) continue;
      let least = Infinity;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const near = index + dy * width + dx;
          if (cover[near] > 235) least = Math.min(least, light(near));
        }
      if (least === Infinity) continue;
      edges++;
      if (light(index) < least - 30) dark++;
    }
  return { edges, share: edges ? dark / edges : 0 };
}
