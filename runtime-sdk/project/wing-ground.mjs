// SPDX-License-Identifier: Apache-2.0
// About which colour is under a draw, told from what a frame drew there before. The stage is told in cells, each of
// the colour of what covers its middle, and a picture in parts. That is enough to tell night from day. A colour is
// three codes from 0 to 1 here, and with how much it covers it is four numbers, the three times the fourth first.
import {copyImageData2DPixels, isImageData2D} from '@egret/engine';

const CELLS = 16, PARTS = 8, SAMPLES = 2 * PARTS, WHOLE = 4 * PARTS * PARTS;

const recent = new WeakMap();
/** The dots of an image, which are not copied again while the same frame needs them for its other parts. */
export function dotsOf(image) {
  let dots = recent.get(image)?.deref();
  if (dots === undefined) recent.set(image, new WeakRef(dots = copyImageData2DPixels(image)));
  return dots;
}

const pictures = new WeakMap(), shapes = new WeakMap();
/** The colour of each part of a picture, and of all of it at the end. */
function partsOf(image, {x, y, width, height}) {
  let made = pictures.get(image);
  if (made === undefined) pictures.set(image, made = new Map());
  const key = [x, y, width, height].join();
  if (!made.has(key)) {
    const dots = dotsOf(image), parts = new Float32Array(WHOLE + 4);
    for (let row = 0; row < SAMPLES; row++) for (let column = 0; column < SAMPLES; column++) {
      const at = 4 * ((y + Math.floor((row + .5) / SAMPLES * height)) * image.width + x + Math.floor((column + .5) / SAMPLES * width));
      const part = 4 * ((row >> 1) * PARTS + (column >> 1)), cover = dots[at + 3] / 255;
      for (let i = 0; i < 4; i++) {
        const value = i === 3 ? cover : dots[at + i] / 255 * cover;
        parts[part + i] += value / 4;
        parts[WHOLE + i] += value / SAMPLES ** 2;
      }
    }
    made.set(key, parts);
  }
  return made.get(key);
}
/** The mean of the codes of a part of a picture, where it is not empty. */
export function brightnessOf(image, rect) {
  const [red, green, blue, cover] = partsOf(image, rect).subarray(WHOLE);
  return cover === 0 ? 0 : (red + green + blue) / 3 / cover;
}
/** How much of each code a part of a picture adds as light: the mean, in which more counts for more. */
export function strengthOf(image, rect) {
  const parts = partsOf(image, rect), sum = [0, 0, 0], squares = [0, 0, 0];
  for (let i = 0; i < WHOLE; i++) if (i % 4 < 3) {
    sum[i % 4] += parts[i];
    squares[i % 4] += parts[i] ** 2;
  }
  return squares.map((value, i) => value / sum[i]);
}
/**
 * The box of a mesh, and the mean of the colours in it. A mesh that moves by itself is a new one with every frame, so
 * none is looked at until it comes again.
 */
function shapeOf(mesh, codeOf) {
  const seen = shapes.get(mesh);
  if (seen !== null) {
    if (seen === undefined) shapes.set(mesh, null);
    return seen;
  }
  const {positions:p, indices, lightColors, vertexCount} = mesh, colour = new Float32Array(4);
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let i = 0; i < 2 * vertexCount; i += 2) {
    left = Math.min(left, p[i]);
    right = Math.max(right, p[i]);
    top = Math.min(top, p[i + 1]);
    bottom = Math.max(bottom, p[i + 1]);
  }
  for (let i = 0; i < indices.length; i += 3) {
    const corners = [indices[i], indices[i + 1], indices[i + 2]], [a, b, c] = corners.map(corner => 2 * corner);
    const area = Math.abs((p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[c] - p[a]) * (p[b + 1] - p[a + 1])) / 2;
    for (const corner of corners) {
      const at = 4 * corner, cover = area / 3 * lightColors[at + 3];
      for (let j = 0; j < 4; j++) colour[j] += j === 3 ? cover : cover * codeOf(lightColors[at + j]);
    }
  }
  const width = right - left, height = bottom - top, all = Math.max(width * height, colour[3]);
  const shape = {rect:{x:left, y:top, width, height}, colour:colour.map(value => value / all)};
  shapes.set(mesh, shape);
  return shape;
}

/** The box on the stage of a rectangle that a matrix places. */
function boxOf({a, b, c, d, tx, ty}, {x, y, width, height}) {
  const p = x + width / 2, q = y + height / 2, middleX = a * p + c * q + tx, middleY = b * p + d * q + ty;
  const reachX = (Math.abs(a) * width + Math.abs(c) * height) / 2, reachY = (Math.abs(b) * width + Math.abs(d) * height) / 2;
  return {left:middleX - reachX, right:middleX + reachX, top:middleY - reachY, bottom:middleY + reachY};
}
const codesOf = colour => [colour >>> 16, colour >>> 8 & 255, colour & 255].map(value => value / 255);

/** The ground of a frame, which is told of its draws in their order. */
export function groundOf({width, height, clearColor, materials, regions, pages, geometries}, codeOf) {
  const size = Math.max(width, height) / CELLS, across = Math.ceil(width / size), down = Math.ceil(height / size);
  const cells = new Float32Array(3 * across * down), clear = codesOf(clearColor);
  for (let i = 0; i < cells.length; i++) cells[i] = clear[i % 3];
  return {
    cover({kind, matrix, rect, opacity, clips, materialIndex, regionIndex, geometryIndex, fillColor, fillAlpha}) {
      const shape = kind === 'mesh' ? shapeOf(geometries[geometryIndex], codeOf) : {rect};
      if (shape == null) return;
      const box = boxOf(matrix, shape.rect);
      let {left, right, top, bottom} = box;
      for (const clip of clips) {
        const edge = boxOf(clip.matrix, clip.rect);
        left = Math.max(left, edge.left);
        right = Math.min(right, edge.right);
        top = Math.max(top, edge.top);
        bottom = Math.min(bottom, edge.bottom);
      }
      const first = Math.max(0, Math.ceil(left / size - .5)), last = Math.min(across - 1, Math.floor(right / size - .5));
      const upper = Math.max(0, Math.ceil(top / size - .5)), lower = Math.min(down - 1, Math.floor(bottom / size - .5));
      if (first > last || upper > lower) return;
      // The colour of a rectangle and of a shape is one, and that of a picture is told in parts.
      let {colour} = shape, parts;
      if (kind === 'rect') colour = [...codesOf(fillColor).map(code => code * fillAlpha), fillAlpha];
      else {
        const region = regions[regionIndex], {source, builtin} = pages[region.pageIndex];
        if (builtin === undefined) {
          if (!isImageData2D(source)) return;
          parts = partsOf(source, region.packed);
          if (kind === 'mesh' || region.quarterTurn !== 0) [colour, parts] = [parts.subarray(WHOLE).map((value, i) => value * (colour?.[i] ?? 1)), undefined];
        }
      }
      const {light} = materials[materialIndex], tint = [codeOf(light[0]), codeOf(light[1]), codeOf(light[2])], opaque = opacity * light[3];
      for (let y = upper; y <= lower; y++) for (let x = first; x <= last; x++) {
        const at = 3 * (y * across + x);
        let part = 0;
        if (parts !== undefined) {
          const column = Math.min(PARTS - 1, Math.floor(((x + .5) * size - box.left) / (box.right - box.left) * PARTS));
          const row = Math.min(PARTS - 1, Math.floor(((y + .5) * size - box.top) / (box.bottom - box.top) * PARTS));
          part = 4 * (row * PARTS + column);
        }
        const from = parts ?? colour, through = 1 - from[part + 3] * opaque;
        for (let i = 0; i < 3; i++) cells[at + i] = cells[at + i] * through + from[part + i] * tint[i] * opaque;
      }
    },
    /** The colour under a draw: at its middle and around it, or at some corners of a mesh. */
    under({kind, matrix:{a, b, c, d, tx, ty}, rect, geometryIndex}) {
      const sum = [0, 0, 0];
      let count = 0;
      function look(x, y) {
        const column = Math.max(0, Math.min(across - 1, Math.floor((a * x + c * y + tx) / size)));
        const row = Math.max(0, Math.min(down - 1, Math.floor((b * x + d * y + ty) / size)));
        for (let i = 0; i < 3; i++) sum[i] += cells[3 * (row * across + column) + i];
        count++;
      }
      if (kind === 'mesh') {
        const {positions, vertexCount} = geometries[geometryIndex], step = Math.ceil(vertexCount / 8);
        for (let i = 0; i < vertexCount; i += step) look(positions[2 * i], positions[2 * i + 1]);
      } else for (const [x, y] of [[.5, .5], [.3, .3], [.7, .3], [.3, .7], [.7, .7]]) look(rect.x + x * rect.width, rect.y + y * rect.height);
      return sum.map(value => value / count);
    }
  };
}
