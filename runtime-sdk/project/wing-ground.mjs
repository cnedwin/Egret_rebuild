// SPDX-License-Identifier: Apache-2.0
// About which colour is under a draw, told at a few places from what a frame drew there before: from the topmost draw
// down to the one through which nothing shows. Pictures and meshes are told in parts, which is enough to tell night from
// day. The stage is told in cells, so that few draws are looked at for a place. A colour is three codes from 0 to 1
// here, and with how much it covers it is four numbers, the three times the fourth first.
import {copyImageData2DPixels, isImageData2D} from '@egret/engine';

const CELLS = 16, PARTS = 8, SAMPLES = 2 * PARTS, HIDDEN = .02;
// Where a draw is looked at besides its middle.
const AROUND = [[.3, .3], [.7, .3], [.3, .7], [.7, .7]];
// Two boxes no further apart than this have nothing between them.
const JOINED = .01;

const recent = new WeakMap();
/** The dots of an image, which are not copied again while the same frame needs them for its other parts. */
export function dotsOf(image) {
  let dots = recent.get(image)?.deref();
  if (dots === undefined) recent.set(image, new WeakRef(dots = copyImageData2DPixels(image)));
  return dots;
}

const pictures = new WeakMap();
/** Tells that no dot along the edges of a part of an image is seen through. */
function hasSolidEdges(dots, stride, {x, y, width, height}) {
  const isSolid = (column, row) => dots[4 * ((y + row) * stride + x + column) + 3] === 255;
  for (let i = 0; i < width; i++) if (!isSolid(i, 0) || !isSolid(i, height - 1)) return false;
  for (let i = 0; i < height; i++) if (!isSolid(0, i) || !isSolid(width - 1, i)) return false;
  return true;
}
/** The colours of the parts of a picture, the one of all of it, and whether it hides what is under it: `{parts, whole, isSolid}`. */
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
    made.set(key, {parts:new Float64Array(parts), whole, isSolid:whole[3] === 1 && hasSolidEdges(dots, image.width, {x, y, width, height})});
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

/**
 * The numbers of a mesh for a loop over many of them. An iOS player runs this without a compiler, and there a float of 32
 * bits takes a call to read, and one of 64 does not. All of them are copied in one call.
 */
export const wideOf = lane => lane instanceof Float32Array ? new Float64Array(lane) : lane;

const outlines = new WeakMap();
/** The rectangle around the corners of a mesh. */
export function outlineOf(mesh) {
  let found = outlines.get(mesh);
  if (found === undefined) {
    const p = wideOf(mesh.positions), end = 2 * mesh.vertexCount;
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (let i = 0; i < end; i += 2) {
      const x = p[i], y = p[i + 1];
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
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
  shapes.set(mesh, made = {parts:new Float64Array(parts), places});
  return made;
}

const full = new WeakMap();
/** Tells that a mesh fills all of its outline, and is seen through at no corner. */
function isFull(mesh) {
  if (!full.has(mesh)) {
    const {indices, vertexCount} = mesh, {width, height} = outlineOf(mesh), p = wideOf(mesh.positions), lightColors = wideOf(mesh.lightColors);
    let area = 0, isSolid = true;
    for (let i = 0; i < vertexCount; i++) isSolid &&= lightColors[4 * i + 3] === 1;
    for (let i = 0; isSolid && i < indices.length; i += 3) {
      const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]];
      area += Math.abs((p[2 * b] - p[2 * a]) * (p[2 * c + 1] - p[2 * a + 1]) - (p[2 * c] - p[2 * a]) * (p[2 * b + 1] - p[2 * a + 1])) / 2;
    }
    full.set(mesh, isSolid && Math.abs(area - width * height) < .001 * width * height);
  }
  return full.get(mesh);
}

/** The box on the stage of a rectangle that a matrix places. */
export function boxOf({a, b, c, d, tx, ty}, {x, y, width, height}) {
  const p = x + width / 2, q = y + height / 2, middleX = a * p + c * q + tx, middleY = b * p + d * q + ty;
  const reachX = ((a < 0 ? -a : a) * width + (c < 0 ? -c : c) * height) / 2, reachY = ((b < 0 ? -b : b) * width + (d < 0 ? -d : d) * height) / 2;
  return {left:middleX - reachX, right:middleX + reachX, top:middleY - reachY, bottom:middleY + reachY};
}
/** The part of such a box that is within these clips. */
function shownOf(matrix, rect, clips) {
  const box = boxOf(matrix, rect);
  for (const clip of clips) {
    const edge = boxOf(clip.matrix, clip.rect);
    if (edge.left > box.left) box.left = edge.left;
    if (edge.right < box.right) box.right = edge.right;
    if (edge.top > box.top) box.top = edge.top;
    if (edge.bottom < box.bottom) box.bottom = edge.bottom;
  }
  return box;
}
/** The part of a box within another one, or undefined for none. */
function cutOf(box, place) {
  const [left, top] = ['left', 'top'].map(side => Math.max(box[side], place[side])), [right, bottom] = ['right', 'bottom'].map(side => Math.min(box[side], place[side]));
  return left < right && top < bottom ? {left, top, right, bottom} : undefined;
}
const SIDES = [['left', 'right', 'top', 'bottom'], ['top', 'bottom', 'left', 'right']];
/** The largest part of a place that one of these boxes hides, with what others hide beside it along all of its side. */
function hiddenOf(boxes, place) {
  const parts = boxes.map(box => cutOf(box, place)).filter(Boolean), sizeOf = ({left, top, right, bottom}) => (right - left) * (bottom - top);
  if (parts.length === 0) return undefined;
  const found = {...parts.reduce((most, part) => sizeOf(part) > sizeOf(most) ? part : most)};
  for (let isMore = true; isMore;) {
    isMore = false;
    for (const part of parts) for (const [from, to, start, end] of SIDES) {
      if (part[start] > found[start] + JOINED || part[end] < found[end] - JOINED || part[from] > found[to] + JOINED || part[to] < found[from] - JOINED ||
          (part[from] >= found[from] && part[to] <= found[to])) continue;
      found[from] = Math.min(found[from], part[from]);
      found[to] = Math.max(found[to], part[to]);
      isMore = true;
    }
  }
  return found;
}
/** The boxes that a place has around one within it. */
const aroundOf = ({left, top, right, bottom}, place) => [
  {...place, bottom:top}, {...place, top:bottom}, {left:place.left, right:left, top, bottom}, {left:right, right:place.right, top, bottom},
].filter(box => box.right - box.left > JOINED && box.bottom - box.top > JOINED);

/** What is left of these boxes around another one. */
const besideOf = (boxes, place) => boxes.flatMap(box => {
  const part = cutOf(box, place);
  return part === undefined ? [box] : aroundOf(part, box);
});

const isUpright = ({a, b, c, d}) => (b === 0 && c === 0) || (a === 0 && d === 0);
// What is drawn into: the stage, or the group of an effect in it, which a matrix may give other colours once it is done.
const STAGE = {outer:undefined, colorMatrix:undefined, clips:[], isDone:false}, NOTHING = Object.freeze([0, 0, 0, 0]);
/**
 * The group of an effect in another one or in the stage. No more is seen of it than its clips and its mask show. `solid`
 * are the boxes that are hidden in it.
 */
const groupIn = (outer, {colorMatrix, matrix, maskRect, clips}) => ({outer, colorMatrix, solid:[],
  clips:[...outer.clips, ...clips, ...(maskRect ? [{matrix, rect:maskRect}] : [])], isDone:false});
/** Whether a group is another one, or in it. The stage holds all. */
function isIn(inner, outer) {
  while (inner !== undefined && inner !== outer) inner = inner.outer;
  return inner === outer;
}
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
/** The ground of a frame, which is told of its draws in their order. `erases` tells that the player takes away from groups. */
export function groundOf({width, height, clearColor, outputAlpha, materials, regions, pages, geometries}, codeOf, erases = false) {
  const size = Math.max(width, height) / CELLS, across = Math.ceil(width / size), down = Math.ceil(height / size), clear = codesOf(clearColor);
  // The draws of each cell, and whether one of them is in the group of an effect.
  const cells = Array.from({length:across * down}, () => ({draws:[], hasGroups:false})), codes = [];
  function cellOf(place, count) {
    const cell = place / size;
    return cell < 0 ? 0 : cell >= count ? count - 1 : Math.floor(cell);
  }
  // What is drawn into now.
  let group = STAGE;
  /** The part of a box that is seen, of a draw with these clips in the group that is open. */
  const seenOf = (matrix, rect, clips) => shownOf(matrix, rect, group.clips.length > 0 ? [...clips, ...group.clips] : clips);
  /** The part of it that is on the stage. Beside the stage nothing is drawn, so nothing there tells what is under a draw. */
  function groundBoxOf(matrix, rect, clips) {
    const box = seenOf(matrix, rect, clips);
    if (box.left < 0) box.left = 0;
    if (box.top < 0) box.top = 0;
    if (box.right > width) box.right = width;
    if (box.bottom > height) box.bottom = height;
    return box;
  }
  /** What the colour of a draw is made of, which is the same at all of its places. */
  function lookOf({command:{kind, matrix, opacity, materialIndex, regionIndex, geometryIndex, fillColor, fillAlpha}, rect}) {
    const {light} = materials[materialIndex], tones = codes[materialIndex] ??= [codeOf(light[0]), codeOf(light[1]), codeOf(light[2]), 1];
    const look = {matrix, area:matrix.a * matrix.d - matrix.b * matrix.c, rect, opacity, alpha:light[3], tones, fill:undefined, shape:undefined, picture:undefined, isTurned:false};
    if (kind === 'rect') look.fill = [...codesOf(fillColor), 1].map((value, i) => value * fillAlpha * opacity * light[3] * tones[i]);
    else {
      const {packed, pageIndex, quarterTurn} = regions[regionIndex], {source, builtin} = pages[pageIndex];
      if (kind === 'mesh') look.shape = shapeOf(geometries[geometryIndex], codeOf);
      if (builtin === undefined) look.picture = pictureOf(source, packed);
      look.isTurned = quarterTurn !== 0;
    }
    return look;
  }
  const colour = [0, 0, 0, 0];
  /** The colour of a draw at a place on the stage that is within its box, which holds until the next one is asked for. */
  function colourAt(drawn, x, y) {
    const {matrix:{a, b, c, d, tx, ty}, area, rect, opacity, alpha, tones, fill, shape, picture, isTurned} = drawn.look ??= lookOf(drawn);
    const u = ((d * (x - tx) - c * (y - ty)) / area - rect.x) / rect.width, v = ((a * (y - ty) - b * (x - tx)) / area - rect.y) / rect.height;
    if (!(u >= 0 && u < 1 && v >= 0 && v < 1)) return undefined;
    if (fill !== undefined) return fill;
    let place = PARTS * Math.floor(PARTS * v) + Math.floor(PARTS * u);
    const own = shape?.parts, at = 4 * place;
    if (shape !== undefined) place = shape.places[place];
    const parts = picture === undefined ? undefined : isTurned ? picture.whole : picture.parts, from = isTurned ? 0 : 4 * place;
    for (let i = 0; i < 4; i++) {
      const value = own === undefined ? 1 : own[at + i];
      colour[i] = (parts === undefined ? value : value * parts[from + i]) * opacity * alpha * tones[i];
    }
    return colour;
  }
  /**
   * What is at a place, from the topmost draw down: its three codes times how much it covers, and that. `own` is the part
   * of it that the open group holds, which has the colours that are drawn. One that is done has those that its matrix
   * makes of all that is in it. What erases leaves less of what its group has got until then.
   */
  function shownAt(x, y) {
    const {draws:here, hasGroups} = cells[cellOf(y, down) * across + cellOf(x, across)], all = [0, 0, 0, 0];
    if (!hasGroups) {
      // Without groups there is one level, and what is left of it is what shows through.
      let through = 1, left = 1, cover = 0;
      for (let i = here.length - 1; i >= 0 && through * left > HIDDEN; i--) {
        const drawn = here[i], box = drawn.box;
        if (x < box.left || x >= box.right || y < box.top || y >= box.bottom) continue;
        const colour = colourAt(drawn, x, y);
        if (colour === undefined) continue;
        if (drawn.isErasing) {
          left *= 1 - colour[3];
          continue;
        }
        const part = through * left;
        all[0] += part * colour[0];
        all[1] += part * colour[1];
        all[2] += part * colour[2];
        cover += part * colour[3];
        through *= 1 - colour[3];
      }
      all[3] = cover;
      return {all, own:group === STAGE ? all : NOTHING};
    }
    // For each group around a draw: what it holds, how much is seen of it, what shows through its draws, and what is left
    // of those under one that erases.
    const levels = [{group:STAGE, got:all, seen:1, through:1, left:1}], [stage] = levels;
    let level = stage, own = group === STAGE ? all : NOTHING;
    function add(colour) {
      const {got} = level, part = level.through * level.left;
      got[0] += part * colour[0];
      got[1] += part * colour[1];
      got[2] += part * colour[2];
      got[3] += part * colour[3];
      level.through *= 1 - colour[3];
    }
    function close() {
      const {group:made, got} = levels.pop();
      level = levels.at(-1);
      if (made === group) own = got;
      add(made.isDone && made.colorMatrix !== undefined ? graded(got, made.colorMatrix) : got);
    }
    for (let i = here.length - 1; i >= 0 && stage.through * stage.left > HIDDEN; i--) {
      const {box:{left, right, top, bottom}, group:around, isErasing} = here[i];
      if (x < left || x >= right || y < top || y >= bottom) continue;
      if (around !== level.group) {
        while (!isIn(around, level.group)) close();
        const path = [];
        for (let next = around; next !== level.group; next = next.outer) path.push(next);
        for (const next of path.reverse()) levels.push(level = {group:next, got:[0, 0, 0, 0], seen:level.seen * level.through * level.left, through:1, left:1});
      }
      if (level.seen * level.through * level.left <= HIDDEN) continue;
      const colour = colourAt(here[i], x, y);
      if (colour === undefined) continue;
      if (isErasing) level.left *= 1 - colour[3];
      else add(colour);
    }
    while (levels.length > 1) close();
    return {all, own};
  }
  /** The middle of a box, and places around it, given to `look`. What is small has one place. */
  function lookAround({left, right, top, bottom}, look) {
    const wide = right - left, tall = bottom - top;
    look(left + .5 * wide, top + .5 * tall);
    if (Math.max(wide, tall) > size / 2) for (const [x, y] of AROUND) look(left + x * wide, top + y * tall);
  }
  /** A place in each square of a grid over a box, no two of them above or beside each other, so that no stripes are missed. */
  const gridOf = ({left, right, top, bottom}, count) => Array.from({length:count * count}, (_, i) => {
    const column = i % count, row = Math.floor(i / count);
    return [left + (column + (row + .5) / count) / count * (right - left), top + (row + (column + .5) / count) / count * (bottom - top)];
  });
  /** Tells that a draw in the open group hides what is under it in all of its box. */
  function hides({kind, matrix, opacity, clips, materialIndex, regionIndex, geometryIndex, fillAlpha}) {
    if (opacity * materials[materialIndex].light[3] * (kind === 'rect' ? fillAlpha : 1) !== 1 ||
        ![{matrix}, ...clips, ...group.clips].every(place => isUpright(place.matrix)) ||
        (kind === 'mesh' && !isFull(geometries[geometryIndex]))) return false;
    if (kind === 'rect') return true;
    const {packed, pageIndex, quarterTurn, logicalWidth, logicalHeight} = regions[regionIndex], {source, builtin} = pages[pageIndex];
    const [width, height] = quarterTurn % 2 === 0 ? [packed.width, packed.height] : [packed.height, packed.width];
    return builtin !== undefined || (width === logicalWidth && height === logicalHeight && pictureOf(source, packed).isSolid);
  }
  return {
    /** Tells of the group of an effect that begins or ends. */
    pass({reason, effect}) {
      if (reason === 'effect-enter') group = groupIn(group, effect);
      else if (reason === 'effect-exit' && group !== STAGE) {
        group.isDone = true;
        group = group.outer;
      }
    },
    /** Tells of a draw, which is in the group that is open. */
    cover(command) {
      const {kind, matrix, rect, clips, regionIndex, geometryIndex} = command, mesh = kind === 'mesh' ? geometries[geometryIndex] : undefined;
      const isErasing = materials[command.materialIndex].blend === 'erase';
      if (isErasing && group !== STAGE) {
        if (!erases) return;
        // Where something was erased nothing is hidden, also by a mesh that is not looked at yet.
        if (command.opacity > 0) group.solid = besideOf(group.solid, seenOf(matrix, rect ?? outlineOf(mesh), clips));
      }
      // A mesh that moves by itself is a new one with every frame, so none is looked at until it comes again.
      if (mesh !== undefined && !seen.has(mesh)) return void seen.add(mesh);
      if (kind !== 'rect') {
        const {source, builtin} = pages[regions[regionIndex].pageIndex];
        if (builtin === undefined && !isImageData2D(source)) return;
      }
      const drawn = {command, rect:rect ?? outlineOf(mesh), box:undefined, group, isErasing, look:undefined};
      const {left, right, top, bottom} = drawn.box = seenOf(matrix, drawn.rect, clips);
      if (!(left < right && top < bottom) || right <= 0 || bottom <= 0 || left >= width || top >= height) return;
      if (group !== STAGE && !isErasing && hides(command)) group.solid.push(drawn.box);
      const first = cellOf(left, across), last = cellOf(right, across), lower = cellOf(bottom, down);
      for (let y = cellOf(top, down); y <= lower; y++) for (let x = y * across + first, end = y * across + last; x <= end; x++) {
        const cell = cells[x];
        cell.draws.push(drawn);
        if (group !== STAGE) cell.hasGroups = true;
      }
    },
    /**
     * The colour under a draw, at its middle and around it, or at some corners of a mesh, and how far it differs between
     * these places: `{codes, spread, all}`, with what is at each of them in `all`. In a group it is what was drawn there
     * before, with what is under the group where that shows through. `grid` tells for how many places in a row and a column
     * of what is large. For light that is added in a group and has not all of it over what is hidden there, `solid` is the
     * box where that is so, if there is one, of which the colour is told then, and `open` are those around it.
     */
    under({kind, matrix, rect, clips, geometryIndex, materialIndex, grid}) {
      const sum = [0, 0, 0], low = [1, 1, 1], high = [0, 0, 0], all = [];
      let solid, open;
      function look(x, y) {
        const shown = shownAt(x, y).all, through = 1 - shown[3], codes = [0, 0, 0];
        for (let i = 0; i < 3; i++) {
          const mixed = shown[i] + through * clear[i], code = mixed > 1 ? 1 : mixed;
          codes[i] = code;
          sum[i] += code;
          if (code < low[i]) low[i] = code;
          if (code > high[i]) high[i] = code;
        }
        all.push(codes);
      }
      if (group !== STAGE && materialIndex !== undefined && materials[materialIndex].blend !== 'normal') {
        const place = cutOf(seenOf(matrix, rect ?? outlineOf(geometries[geometryIndex]), clips), {left:0, top:0, right:width, bottom:height});
        solid = place && hiddenOf(group.solid, place);
        open = place && (solid ? aroundOf(solid, place) : [place]);
      }
      if (solid !== undefined && open.length > 0) lookAround(solid, look);
      else if (kind === 'mesh') {
        const {positions, vertexCount} = geometries[geometryIndex], {a, b, c, d, tx, ty} = matrix, step = Math.ceil(vertexCount / 8);
        // For a corner that is beside the stage, the nearest place of the stage is looked at.
        const near = (value, size) => Math.max(0, Math.min(size - .5, value));
        for (let i = 0; i < 2 * vertexCount; i += 2 * step)
          look(near(a * positions[i] + c * positions[i + 1] + tx, width), near(b * positions[i] + d * positions[i + 1] + ty, height));
      } else if (grid) for (const [x, y] of gridOf(groundBoxOf(matrix, rect, clips), grid)) look(x, y);
      else lookAround(groundBoxOf(matrix, rect, clips), look);
      return {codes:sum.map(value => value / all.length), spread:Math.max(...high.map((value, i) => value - low[i])), all,
        ...(open?.length > 0 && {solid, open})};
    },
    /**
     * What a draw erases from: the colour that its group has there, how much that covers where it covers most, and the mean
     * code of what is under the group: `{codes, cover, under}`. Undefined where the group has nothing. Outside of all
     * groups it is what the stage has got. What is under that is not known, nor what is under a group that covers all.
     */
    held({matrix, rect, clips}) {
      const sum = [0, 0, 0, 0];
      let most = 0, beyond = 0, through = 0;
      lookAround(groundBoxOf(matrix, rect, clips), (x, y) => {
        const {all, own} = shownAt(x, y);
        for (let i = 0; i < 4; i++) sum[i] += own[i];
        for (let i = 0; i < 3; i++) beyond += (all[i] + (1 - all[3]) * clear[i] - own[i]) / 3;
        if (own[3] > most) most = own[3];
        through += 1 - own[3];
      });
      if (most <= HIDDEN) return undefined;
      return {codes:[0, 1, 2].map(i => Math.min(1, sum[i] / sum[3])), cover:Math.min(1, most),
        under:group === STAGE || outputAlpha !== 'opaque' || through <= HIDDEN ? undefined : Math.max(0, Math.min(1, beyond / through))};
    }
  };
}

/**
 * What `under` tells of the draws of a frame for which `placeOf` gives a place to look at, and of the groups for which it
 * does, by their commands, and `held` of those that erase.
 */
export function groundsOf(frame, placeOf, codeOf, erases) {
  const grounds = new Map(), {commands, materials} = frame;
  const blendOf = ({kind, materialIndex}) => kind === 'barrier' ? undefined : materials[materialIndex].blend;
  let stage, next = 0;
  commands.forEach((command, i) => {
    const place = placeOf(command);
    if (place === undefined) return;
    stage ??= groundOf(frame, codeOf, erases);
    for (; next < i; next++) {
      const before = commands[next], blend = blendOf(before);
      if (blend === undefined) stage.pass(before);
      else if (blend === 'normal' || blend === 'erase') stage.cover(before);
    }
    grounds.set(command, blendOf(command) === 'erase' ? stage.held(place) : stage.under(place));
  });
  return grounds;
}
