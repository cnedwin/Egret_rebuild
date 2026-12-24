// SPDX-License-Identifier: Apache-2.0
// About which colour is under a draw, told at a few places from what a frame drew there before: from the topmost draw
// down to the one through which nothing shows. Pictures and meshes are told in parts, which is enough to tell night from
// day. The stage is told in cells, so that few draws are looked at for a place. A colour is three codes from 0 to 1
// here, and with how much it covers it is four numbers, the three times the fourth first.
import {copyImageData2DPixels, isImageData2D} from '@egret/engine';

const CELLS = 16, PARTS = 8, SAMPLES = 2 * PARTS, HIDDEN = .02;

const recent = new WeakMap();
/** The dots of an image, which are not copied again while the same frame needs them for its other parts. */
export function dotsOf(image) {
  let dots = recent.get(image)?.deref();
  if (dots === undefined) recent.set(image, new WeakRef(dots = copyImageData2DPixels(image)));
  return dots;
}

const pictures = new WeakMap();
/** The colours of the parts of a picture, and the one of all of it: `{parts, whole}`. */
function pictureOf(image, {x, y, width, height}) {
  let made = pictures.get(image);
  if (made === undefined) pictures.set(image, made = new Map());
  const key = [x, y, width, height].join();
  if (!made.has(key)) {
    const dots = dotsOf(image), parts = new Float32Array(4 * PARTS * PARTS), whole = [0, 0, 0, 0];
    for (let row = 0; row < SAMPLES; row++) for (let column = 0; column < SAMPLES; column++) {
      const at = 4 * ((y + Math.floor((row + .5) / SAMPLES * height)) * image.width + x + Math.floor((column + .5) / SAMPLES * width));
      const part = 4 * ((row >> 1) * PARTS + (column >> 1)), cover = dots[at + 3] / 255;
      for (let i = 0; i < 4; i++) {
        const value = i === 3 ? cover : dots[at + i] / 255 * cover;
        parts[part + i] += value / 4;
        whole[i] += value / SAMPLES ** 2;
      }
    }
    made.set(key, {parts, whole});
  }
  return made.get(key);
}
/** The mean colour of a part of a picture, where it is not empty. */
export function colourOf(image, rect) {
  const [red, green, blue, cover] = pictureOf(image, rect).whole;
  return cover === 0 ? [0, 0, 0] : [red / cover, green / cover, blue / cover];
}

/** The part of a picture that a mesh shows. */
export function shownBy({uvs}, {x, y, width, height}) {
  let left = 1, top = 1, right = 0, bottom = 0;
  for (let i = 0; i < uvs.length; i += 2) {
    left = Math.min(left, uvs[i]);
    top = Math.min(top, uvs[i + 1]);
    right = Math.max(right, uvs[i]);
    bottom = Math.max(bottom, uvs[i + 1]);
  }
  const column = Math.floor(Math.max(0, left) * (width - 1)), row = Math.floor(Math.max(0, top) * (height - 1));
  return {x:x + column, y:y + row, width:Math.ceil(Math.min(1, right) * (width - 1)) + 1 - column,
    height:Math.ceil(Math.min(1, bottom) * (height - 1)) + 1 - row};
}

const outlines = new WeakMap();
/** The rectangle around the corners of a mesh. */
export function outlineOf(mesh) {
  let found = outlines.get(mesh);
  if (found === undefined) {
    const {positions:p, vertexCount} = mesh;
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (let i = 0; i < 2 * vertexCount; i += 2) {
      if (p[i] < left) left = p[i];
      if (p[i] > right) right = p[i];
      if (p[i + 1] < top) top = p[i + 1];
      if (p[i + 1] > bottom) bottom = p[i + 1];
    }
    outlines.set(mesh, found = {x:left, y:top, width:right - left, height:bottom - top});
  }
  return found;
}

const partOf = (u, v) => PARTS * Math.max(0, Math.min(PARTS - 1, Math.floor(PARTS * v))) + Math.max(0, Math.min(PARTS - 1, Math.floor(PARTS * u)));
// Where a part is looked at. Off the diagonal, so that a place is in one of the two triangles of a square.
const MIDDLE = [.5, .47];
const shapes = new WeakMap();
/** What a mesh shows in each part of its outline: its colour there, and which part of its picture. */
function shapeOf(mesh, codeOf) {
  let made = shapes.get(mesh);
  if (made !== undefined) return made;
  const {positions, uvs, lightColors, indices} = mesh, {x, y, width, height} = outlineOf(mesh);
  const parts = new Float32Array(4 * PARTS * PARTS), places = new Uint8Array(PARTS * PARTS);
  const cornerOf = i => ({x:(positions[2 * i] - x) / width * PARTS - MIDDLE[0], y:(positions[2 * i + 1] - y) / height * PARTS - MIDDLE[1],
    opacity:lightColors[4 * i + 3], i});
  for (let i = 0; i < indices.length; i += 3) {
    const a = cornerOf(indices[i]), b = cornerOf(indices[i + 1]), c = cornerOf(indices[i + 2]);
    const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
    if (area === 0 || Math.max(a.opacity, b.opacity, c.opacity) === 0) continue;
    const left = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x))), right = Math.min(PARTS - 1, Math.floor(Math.max(a.x, b.x, c.x)));
    const top = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y))), bottom = Math.min(PARTS - 1, Math.floor(Math.max(a.y, b.y, c.y)));
    for (let row = top; row <= bottom; row++) for (let column = left; column <= right; column++) {
      const u = ((b.x - column) * (c.y - row) - (c.x - column) * (b.y - row)) / area;
      const v = ((c.x - column) * (a.y - row) - (a.x - column) * (c.y - row)) / area, w = 1 - u - v;
      if (u < 0 || v < 0 || w < 0) continue;
      const mix = (lane, count, j) => u * lane[count * a.i + j] + v * lane[count * b.i + j] + w * lane[count * c.i + j];
      const part = PARTS * row + column, opacity = mix(lightColors, 4, 3);
      for (let j = 0; j < 4; j++) parts[4 * part + j] = parts[4 * part + j] * (1 - opacity) + opacity * (j === 3 ? 1 : codeOf(mix(lightColors, 4, j)));
      places[part] = partOf(mix(uvs, 2, 0), mix(uvs, 2, 1));
    }
  }
  shapes.set(mesh, made = {parts, places});
  return made;
}

/** The box on the stage of a rectangle that a matrix places. */
export function boxOf({a, b, c, d, tx, ty}, {x, y, width, height}) {
  const p = x + width / 2, q = y + height / 2, middleX = a * p + c * q + tx, middleY = b * p + d * q + ty;
  const reachX = (Math.abs(a) * width + Math.abs(c) * height) / 2, reachY = (Math.abs(b) * width + Math.abs(d) * height) / 2;
  return {left:middleX - reachX, right:middleX + reachX, top:middleY - reachY, bottom:middleY + reachY};
}
/** The part of such a box that is within these clips. */
function shownOf(matrix, rect, clips) {
  const box = boxOf(matrix, rect);
  for (const clip of clips) {
    const edge = boxOf(clip.matrix, clip.rect);
    box.left = Math.max(box.left, edge.left);
    box.right = Math.min(box.right, edge.right);
    box.top = Math.max(box.top, edge.top);
    box.bottom = Math.min(box.bottom, edge.bottom);
  }
  return box;
}
// What is drawn into: the stage, or the group of an effect in it, which a matrix may give other colours once it is done.
const STAGE = {clips:[]};
/** The group of an effect in another one or in the stage. No more is seen of it than its clips and its mask show. */
const groupIn = (outer, {colorMatrix, matrix, maskRect, clips}) => ({outer, colorMatrix,
  clips:[...outer.clips, ...clips, ...(maskRect ? [{matrix, rect:maskRect}] : [])]});
/** A colour as the colour matrix of an effect makes it, whose offsets are levels of 255. */
export function graded(colour, matrix) {
  const cover = colour[3];
  if (cover === 0) return colour;
  const own = [colour[0] / cover, colour[1] / cover, colour[2] / cover, cover, 1 / 255];
  const [red, green, blue, alpha] = [0, 5, 10, 15].map(row =>
    Math.max(0, Math.min(1, own.reduce((sum, value, i) => sum + matrix[row + i] * value, 0))));
  return [red * alpha, green * alpha, blue * alpha, alpha];
}
const codesOf = colour => [colour >>> 16, colour >>> 8 & 255, colour & 255].map(value => value / 255);

const seen = new WeakSet();
/** The ground of a frame, which is told of its draws in their order. */
export function groundOf({width, height, clearColor, materials, regions, pages, geometries}, codeOf) {
  const size = Math.max(width, height) / CELLS, across = Math.ceil(width / size), down = Math.ceil(height / size), clear = codesOf(clearColor);
  const cells = Array.from({length:across * down}, () => []), cellOf = (place, count) => Math.max(0, Math.min(count - 1, Math.floor(place / size)));
  /** The colour of a draw at a place on the stage that is within its box. */
  function colourAt({command:{kind, matrix:{a, b, c, d, tx, ty}, opacity, materialIndex, regionIndex, geometryIndex, fillColor, fillAlpha}, rect}, x, y) {
    const area = a * d - b * c, {light} = materials[materialIndex];
    const u = ((d * (x - tx) - c * (y - ty)) / area - rect.x) / rect.width, v = ((a * (y - ty) - b * (x - tx)) / area - rect.y) / rect.height;
    if (!(u >= 0 && u < 1 && v >= 0 && v < 1)) return undefined;
    let colour = [1, 1, 1, 1], place = partOf(u, v);
    if (kind === 'rect') colour = [...codesOf(fillColor), 1].map(value => value * fillAlpha);
    else {
      const {packed, pageIndex, quarterTurn} = regions[regionIndex], {source, builtin} = pages[pageIndex];
      if (kind === 'mesh') {
        const {parts, places} = shapeOf(geometries[geometryIndex], codeOf);
        colour = colour.map((_, i) => parts[4 * place + i]);
        place = places[place];
      }
      if (builtin === undefined) {
        const {parts, whole} = pictureOf(source, packed);
        colour = colour.map((value, i) => value * (quarterTurn === 0 ? parts[4 * place + i] : whole[i]));
      }
    }
    return colour.map((value, i) => value * opacity * light[3] * (i === 3 ? 1 : codeOf(light[i])));
  }
  return {
    /** Tells of a draw, and of the group that it is in. */
    cover(command, group = STAGE) {
      const {kind, matrix, rect, clips, regionIndex, geometryIndex} = command, mesh = kind === 'mesh' ? geometries[geometryIndex] : undefined;
      // A mesh that moves by itself is a new one with every frame, so none is looked at until it comes again.
      if (mesh !== undefined && !seen.has(mesh)) return void seen.add(mesh);
      if (kind !== 'rect') {
        const {source, builtin} = pages[regions[regionIndex].pageIndex];
        if (builtin === undefined && !isImageData2D(source)) return;
      }
      const drawn = {command, rect:rect ?? outlineOf(mesh), box:undefined, group}, {left, right, top, bottom} = drawn.box = shownOf(matrix, drawn.rect, [...clips, ...group.clips]);
      if (!(left < right && top < bottom) || right <= 0 || bottom <= 0 || left >= width || top >= height) return;
      const first = cellOf(left, across), last = cellOf(right, across), lower = cellOf(bottom, down);
      for (let y = cellOf(top, down); y <= lower; y++) for (let x = first; x <= last; x++) cells[y * across + x].push(drawn);
    },
    /**
     * The colour under a draw, at its middle and around it, or at some corners of a mesh, and how far it differs between
     * these places: `{codes, spread, inside}`. In a group it is what was drawn there before, with what is under the group
     * where that shows through, and `inside` is the part of it that is in the group.
     */
    under({kind, matrix, rect, clips, geometryIndex}, group = STAGE) {
      const sum = [0, 0, 0], low = [1, 1, 1], high = [0, 0, 0], around = new Set();
      for (let each = group; each !== undefined; each = each.outer) around.add(each);
      let count = 0, inside = 1;
      function look(x, y) {
        const codes = [0, 0, 0], here = cells[cellOf(y, down) * across + cellOf(x, across)];
        let through = 1, beyond;
        for (let i = here.length - 1; i >= 0 && through > HIDDEN; i--) {
          const {left, right, top, bottom} = here[i].box;
          if (x < left || x >= right || y < top || y >= bottom) continue;
          let colour = colourAt(here[i], x, y), from = here[i].group;
          if (colour === undefined) continue;
          // A group that is done has the colours that its matrix makes, and one that is not has those that are drawn.
          for (; !around.has(from); from = from.outer) if (from.colorMatrix) colour = graded(colour, from.colorMatrix);
          if (from !== group) beyond ??= through;
          for (let j = 0; j < 3; j++) codes[j] += through * colour[j];
          through *= 1 - colour[3];
        }
        if (group !== STAGE) inside = Math.min(inside, 1 - (beyond ?? through));
        for (let i = 0; i < 3; i++) {
          const code = Math.min(1, codes[i] + through * clear[i]);
          sum[i] += code;
          low[i] = Math.min(low[i], code);
          high[i] = Math.max(high[i], code);
        }
        count++;
      }
      if (kind === 'mesh') {
        const {positions, vertexCount} = geometries[geometryIndex], {a, b, c, d, tx, ty} = matrix, step = Math.ceil(vertexCount / 8);
        // For a corner that is beside the stage, the nearest place of the stage is looked at.
        const near = (value, size) => Math.max(0, Math.min(size - .5, value));
        for (let i = 0; i < 2 * vertexCount; i += 2 * step)
          look(near(a * positions[i] + c * positions[i + 1] + tx, width), near(b * positions[i] + d * positions[i + 1] + ty, height));
      } else {
        const {left, right, top, bottom} = shownOf(matrix, rect, clips), wide = right - left, tall = bottom - top;
        look(left + .5 * wide, top + .5 * tall);
        // What is small has one place under it.
        if (Math.max(wide, tall) > size / 2) for (const [x, y] of [[.3, .3], [.7, .3], [.3, .7], [.7, .7]]) look(left + x * wide, top + y * tall);
      }
      return {codes:sum.map(value => value / count), spread:Math.max(...high.map((value, i) => value - low[i])), inside};
    }
  };
}

/** What `under` tells of the draws of a frame for which `placeOf` gives a place to look at, by their commands. */
export function groundsOf(frame, placeOf, codeOf) {
  const grounds = new Map(), groups = [STAGE], {commands, materials} = frame;
  let stage, next = 0;
  commands.forEach((command, i) => {
    const place = placeOf(command);
    if (place === undefined) return;
    stage ??= groundOf(frame, codeOf);
    for (; next < i; next++) {
      const {kind, reason, effect, materialIndex} = commands[next];
      if (kind !== 'barrier') {
        if (materials[materialIndex].blend === 'normal') stage.cover(commands[next], groups.at(-1));
      } else if (reason === 'effect-enter') groups.push(groupIn(groups.at(-1), effect));
      else if (reason === 'effect-exit') groups.pop();
    }
    grounds.set(command, stage.under(place, groups.at(-1)));
  });
  return grounds;
}
