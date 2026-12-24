// SPDX-License-Identifier: Apache-2.0
// Pictures that need no file: a normal map worked out from a picture, and a tuft of reeds painted leaf by leaf.

/** Numbers from 0 to 1 that are the same on every run. */
function numbers(seed) {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

function paper(width, height) {
  return new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
}

/** Blurs `values` with a box of 2 `reach` + 1 along both axes, three times, which is close to a Gauss curve. */
function soften(values, width, height, reach) {
  let from = values;
  for (let pass = 0; pass < 6; pass++) {
    const to = new Float32Array(from.length),
      [step, count, lines, next] = pass % 2 === 0 ? [1, width, height, width] : [width, height, width, 1];
    for (let line = 0; line < lines; line++) {
      let sum = 0;
      const at = index => line * next + Math.min(Math.max(index, 0), count - 1) * step;
      for (let index = -reach; index <= reach; index++) sum += from[at(index)];
      for (let index = 0; index < count; index++) {
        to[at(index)] = sum / (2 * reach + 1);
        sum += from[at(index + reach + 1)] - from[at(index - reach)];
      }
    }
    from = to;
  }
  return from;
}

/**
 * The normal map of a painted picture: bright paint stands out, dark lines lie deep, and the figure as a whole is round
 * towards its outline. A real one from the artist is better; this one needs no second file. Red is right, green is up.
 */
export function normalsOf(image, { relief = 2.4, round = 5 } = {}) {
  const { width, height } = image,
    context = paper(width, height);
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, width, height),
    count = width * height,
    light = new Float32Array(count),
    shape = new Float32Array(count);
  for (let index = 0; index < count; index++) {
    const alpha = data[4 * index + 3] / 255;
    shape[index] = alpha;
    light[index] =
      (alpha * (0.299 * data[4 * index] + 0.587 * data[4 * index + 1] + 0.114 * data[4 * index + 2])) / 255;
  }
  const fine = soften(light, width, height, 1),
    broad = soften(light, width, height, 4),
    body = soften(shape, width, height, Math.max(4, Math.round(Math.min(width, height) / 22)));
  const heights = fine.map((value, index) => relief * (value + 1.5 * broad[index]) + round * body[index] ** 2);
  const pixels = new Uint8Array(4 * count);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = (dx, dy) =>
          heights[Math.min(Math.max(y + dy, 0), height - 1) * width + Math.min(Math.max(x + dx, 0), width - 1)],
        nx = at(-1, 0) - at(1, 0),
        ny = at(0, 1) - at(0, -1),
        length = Math.hypot(nx, ny, 0.55);
      pixels.set(
        [127.5 + (127.5 * nx) / length, 127.5 + (127.5 * ny) / length, 127.5 + (127.5 * 0.55) / length, 255],
        4 * (y * width + x)
      );
    }
  return { width, height, pixels };
}

/** A tuft of reeds, 150 by 200, rooted in the middle of its bottom edge. Other seeds give other tufts. */
export function paintReeds(seed, tones = ['#16382f', '#2f6b45', '#7fae5a', '#e4d08a']) {
  const width = 150,
    height = 200,
    context = paper(width, height),
    next = numbers(seed);
  const blade = (foot, tip, lean, thick, dark, bright) => {
    const [x, y] = [foot + lean, tip],
      bend = [foot + lean * 0.12, tip + (height - tip) * 0.42],
      paint = context.createLinearGradient(0, height, 0, tip);
    paint.addColorStop(0, tones[0]);
    paint.addColorStop(0.45, dark);
    paint.addColorStop(1, bright);
    context.fillStyle = paint;
    context.beginPath();
    context.moveTo(foot - thick, height);
    context.quadraticCurveTo(bend[0] - thick * 0.8, bend[1], x, y);
    context.quadraticCurveTo(bend[0] + thick * 0.9, bend[1] + 4, foot + thick, height);
    context.fill();
    // The lit side of the leaf.
    context.strokeStyle = 'rgba(236,240,180,0.28)';
    context.lineWidth = 0.7;
    context.beginPath();
    context.moveTo(foot + thick * 0.5, height);
    context.quadraticCurveTo(bend[0] + thick * 0.55, bend[1] + 3, x, y);
    context.stroke();
  };
  const plume = (foot, tip, lean) => {
    blade(foot, tip, lean, 1.3, tones[1], tones[3]);
    const top = foot + lean;
    for (let index = 0; index < 110; index++) {
      const along = index / 110,
        side = index % 2 === 0 ? 1 : -1,
        x = top - lean * 0.2 * along,
        y = tip - 8 + along * 52,
        long = 3 + 8 * Math.sin(Math.PI * Math.min(0.15 + along, 1)) * (0.5 + 0.5 * next());
      context.strokeStyle = `hsl(${30 + 12 * next()} ${45 + 20 * next()}% ${38 + 34 * next()}% / 0.85)`;
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(x, y);
      context.quadraticCurveTo(x + side * long * 0.5, y - 3, x + side * long * 0.75, y + long * 1.25);
      context.stroke();
    }
  };
  for (let index = 0; index < 9; index++)
    blade(58 + 34 * next(), 70 + 70 * next(), (next() - 0.5) * 110, 2.6 + 1.6 * next(), tones[0], tones[1]);
  for (let index = 0; index < 3; index++) plume(62 + 26 * next(), 14 + 30 * next(), (next() - 0.5) * 60);
  for (let index = 0; index < 15; index++)
    blade(54 + 42 * next(), 60 + 100 * next(), (next() - 0.5) * 120, 2.2 + 1.8 * next(), tones[1], tones[2]);
  return context.canvas;
}
