// SPDX-License-Identifier: Apache-2.0
// A page mixes colours by their sRGB codes unless a game asks for linear light. A player mixes linear light. The two
// agree where something covers all of what is under it, or nothing. In between they do not: under a black veil of a
// half, a page keeps half of a colour's code, and a player nearly three quarters. So what covers a part gets the
// opacity here with which it looks in a player as it does in a page over the ground that it has there. A fill gets a
// colour of its own as well, so that each of its three codes is right, and a picture gets tints for the mean of its
// colours. Over a ground of many colours no one draw is right.
// There, what covers much of the stage, as the veil behind a window does, becomes two draws, with numbers for each code,
// and so do a few small fills, where one opacity is far from right for a code, as for a green that is half there.
// In the group of an effect there is only one draw for it, which comes as near as one does.
import {isImageData2D} from '@egret/engine';
import {LAST_PICTURE_PAGE} from './wing-assets.mjs';
import {depthOf, erasedFrom, isWipe, wingErase} from './wing-erase.mjs';
import {ADDS, finer, opacityInLight, toCode, toLight, wingGlow} from './wing-glow.mjs';
import {boxOf, colourOf, graded, groundsOf, outlineOf, shownBy, wideOf} from './wing-ground.mjs';
import {BYTES, cornersOf, sizeOf} from './wing-packet.mjs';

// The grounds, one dim and one bright, over which two draws come out as in a page. Over others they come near. The dim one
// is darker for a dark colour, so that what is black stays black under black.
const DIM = .2, BRIGHT = .85;
/**
 * What becomes of the light under a colour of this code that covers a part of it in a page: the share that stays, and
 * what comes to it.
 */
function shareOfLight(code, opacity) {
  const after = ground => toLight(ground + (code - ground) * opacity), dim = Math.min(DIM, 1.5 * code);
  const share = Math.min(1, (after(BRIGHT) - after(dim)) / (toLight(BRIGHT) - toLight(dim)));
  return [share, Math.max(0, after(BRIGHT) - share * toLight(BRIGHT))];
}
const meanOf = ([red, green, blue]) => (red + green + blue) / 3;
/** The opacity of a draw that covers `wanted` where its corners cover `all`. Where these cover nothing, no opacity shows them. */
const opacityOfPart = (wanted, all) => all > 0 ? Math.min(1, wanted / all) : 0;
/** The colour and the opacity with which one draw looks over a ground of these codes as a fill does in a page. */
function overGround(codes, opacity, ground) {
  const under = ground.map(toLight), after = codes.map((code, i) => toLight(code * opacity + ground[i] * (1 - opacity)));
  // It covers at least as much as leaves room for the light of each code between none and all.
  const cover = Math.min(1, after.reduce((most, light, i) => Math.max(most, light < under[i] ? 1 - light / under[i] :
    light > under[i] ? (light - under[i]) / (1 - under[i]) : 0), opacityInLight(meanOf(codes), opacity, meanOf(ground))));
  // The end of a fade may leave an opacity too small to change the ground. No colour follows from that.
  if (cover === 0) return {opacity:0, light:codes.map(toLight)};
  return {opacity:cover, light:after.map((light, i) => within((light - (1 - cover) * under[i]) / cover))};
}
const within = value => Math.max(0, Math.min(1, value));
/**
 * The colour and the opacity with which one draw is nearest to a fill of a page over all of these grounds. It leaves a
 * share of the light that is there and adds to that of each code, as the least squares of the codes tell.
 */
function overAll(codes, opacity, grounds) {
  const lanes = codes.map((code, i) => {
    const places = grounds.map(ground => {
      const under = toLight(ground[i]), after = toLight(code * opacity + ground[i] * (1 - opacity));
      // The darker it is, the more a little light changes the code.
      return {under, after, weight:Math.max(.01, after) ** (2 / 2.4 - 2)};
    });
    const all = places.reduce((sum, {weight}) => sum + weight, 0), meanOf = value => places.reduce((sum, place) => sum + place.weight * place[value], 0) / all;
    // What does not change with the share: the mean of the places, or black or full light, beyond which no draw has a
    // colour. Under black what is black stays black.
    return code === 0 ? {places, pivot:{under:0, after:0}, light:0} : {places, pivot:{under:meanOf('under'), after:meanOf('after')}, light:undefined};
  });
  for (;;) {
    let above = 0, below = 0;
    for (const {places, pivot} of lanes) for (const {under, after, weight} of places) {
      above += weight * (after - pivot.after) * (under - pivot.under);
      below += weight * (under - pivot.under) ** 2;
    }
    const share = within(above / below), cover = 1 - share;
    const lights = lanes.map(({pivot, light}) => light ?? (pivot.after - share * pivot.under) / cover);
    const beyond = lights.findIndex(light => !(light >= 0 && light <= 1));
    if (beyond < 0) return {opacity:cover, light:lights};
    const light = lights[beyond] > 1 ? 1 : 0;
    lanes[beyond] = {...lanes[beyond], pivot:{under:light, after:light}, light};
  }
}
/** Tells that a group is laid over the stage as it is: what is in it looks as if it was drawn there. */
const isBare = ({blurRadius, colorMatrix, glow, maskRect, shaders}) => shaders === undefined && !(blurRadius > 0) && glow === undefined && maskRect === undefined &&
  (colorMatrix === undefined || colorMatrix.every((value, i) => value === (i % 6 === 0 ? 1 : 0)));
/** The opacity and the two tints with which a picture of this mean colour looks over a ground as one that is half there does in a page. */
function fadedOver(codes, opacity, ground) {
  const under = ground.map(toLight), own = codes.map(toLight), after = codes.map((code, i) => toLight(code * opacity + ground[i] * (1 - opacity)));
  const cover = Math.max(0, ...own.map((light, i) => Math.abs(light - under[i]) < .001 ? opacity : (after[i] - under[i]) / (light - under[i])));
  const wanted = after.map((light, i) => within((light - (1 - cover) * under[i]) / cover));
  return {opacity:cover, light:wanted.map((light, i) => own[i] > light ? light / own[i] : 1),
    dark:wanted.map((light, i) => own[i] < light ? (light - own[i]) / (1 - own[i]) : 0)};
}
// How far the places under a fill may differ to be one ground, and how far a ground may change until the draws over it do.
const EVEN = .12, STEP = 1 / 32;
// The parts of the stage from which on a draw is looked at with the ground that it has in every frame, and from which on a
// fill gets two draws, and the light that nobody sees.
const LEAST = 1 / 1024, WIDE = 1 / 64, FAINT = 1 / 4096;
// After how many frames the ground of a smaller draw is looked at again. Only one that stays has it looked at, as there
// may be hundreds that move, such as rain and sparks.
const AGAIN = 32;
// How many of what erases from groups are looked at in a frame, for what they erase from.
const ERASERS = 64;
// In how many places in a row and in a column it is looked at what is under a wide fill in a group.
const LOOKS = 6;
// How far a code of a smaller fill may be from that of a page, and how many of a frame get two draws where one is further.
const FAR = .08, FEW = 48;
// What two draws of shapes may take of the packet of a frame: this much of any, and more of one that has room up to here.
const SPARE = BYTES / 10, FULL = .85 * BYTES;
// After a frame that had no room for them, the first one that is so much smaller has two draws again.
const SMALLER = .95;
/** Tells that one opacity leaves a code of a fill far from that of a page, over the grounds that most games have. */
function isFar({codes, opacity}) {
  const given = opacityInLight(meanOf(codes), opacity);
  return [.15, .5].some(ground => codes.some(code =>
    Math.abs(toCode(given * toLight(code) + (1 - given) * toLight(ground)) - code * opacity - ground * (1 - opacity)) > FAR));
}

const meshes = new WeakMap();
/**
 * What is known of a mesh of plain colours: the opacity and the mean code of the corner that covers most, the mesh with
 * all the corners that show how its opacity changes, whether it has more of them, and whether it is half there at some.
 */
function lit(mesh) {
  let found = meshes.get(mesh);
  if (found === undefined) {
    const cut = finer(mesh), {lightColors, vertexCount} = cut, colors = wideOf(lightColors), end = 4 * vertexCount;
    let most = 0, main = 0, isSoft = false;
    for (let i = 0; i < end; i += 4) {
      const opacity = colors[i + 3];
      if (opacity > most) [most, main] = [opacity, i];
      if (opacity > 0 && opacity < 1) isSoft = true;
    }
    meshes.set(mesh, found = {most, main:meanOf(codesAt(colors, main)), cut, isGradient:cut !== mesh, isSoft, given:undefined, level:undefined});
  }
  return found;
}
/** Such a mesh with the opacities of its corners for linear light, over a ground of this mean code. */
function litOver(mesh, level) {
  const found = lit(mesh);
  if (!found.isSoft) return mesh;
  if (found.given === undefined || found.level !== level) {
    const {lightColors:lane, vertexCount} = found.cut, colors = wideOf(lane), end = 4 * vertexCount, lightColors = lane.slice();
    let mean = 0, red, green, blue;
    for (let i = 0; i < end; i += 4) {
      const opacity = colors[i + 3];
      if (opacity === 0 || opacity === 1) continue;
      if (colors[i] !== red || colors[i + 1] !== green || colors[i + 2] !== blue) {
        [red, green, blue] = [colors[i], colors[i + 1], colors[i + 2]];
        mean = meanOf(codesAt(colors, i));
      }
      lightColors[i + 3] = opacityInLight(mean, opacity, level);
    }
    Object.assign(found, {level, given:{...found.cut, lightColors}});
  }
  return found.given;
}
// A shape that covers no place twice is made for a ground in steps of this, a little brighter than the brightest that it
// is over. The opacity of a draw takes the rest, and can only take from what the shape covers. It is made again when that
// ground has changed by more than these steps, as another one may have to be painted into a page.
const LEVEL = 1 / 8, NEAR = 2.5;
/** The ground for which a mesh is made that has one of this mean code as the brightest under it. */
function levelOf(mesh, ground) {
  const {given, level} = lit(mesh);
  return given !== undefined && level !== undefined && ground <= level && ground > level - NEAR * LEVEL ? level : Math.min(1, LEVEL * Math.ceil(ground / LEVEL));
}

// What `of` makes of a mesh, once for each.
const once = of => {
  const made = new WeakMap();
  return mesh => {
    if (!made.has(mesh)) made.set(mesh, of(mesh));
    return made.get(mesh);
  };
};
/**
 * The fills of a mesh from the lowest to the topmost: each with a corner that has its colour, and the corners of its
 * triangles. The corners of a gradient are not alike, but for those of a soft edge, and such a fill is `isMixed`.
 */
const runsOf = once(({lightColors:colors, darkColors, indices}) => {
  const runs = [];
  const isSame = (a, b) => colors[a] === colors[b] && colors[a + 1] === colors[b + 1] && colors[a + 2] === colors[b + 2] && colors[a + 3] === colors[b + 3];
  if (darkColors?.some(value => value !== 0)) return undefined;
  for (let i = 0; i < indices.length; i += 3) {
    let main, isMixed = false;
    for (let j = i; j < i + 3; j++) {
      const at = 4 * indices[j];
      if (colors[at + 3] === 0) continue;
      if (main === undefined) main = at;
      else if (!isSame(main, at)) isMixed = true;
    }
    if (main === undefined) continue;
    const last = runs.at(-1);
    if (last?.isMixed !== isMixed || (!isMixed && !isSame(main, last.main))) runs.push({main, isMixed, order:[]});
    runs.at(-1).order.push(indices[i], indices[i + 1], indices[i + 2]);
  }
  return runs;
});
/** Tells that a mesh has fills that may be over each other, and is not one colour that fades, as a glow is. */
const isSeveral = once(mesh => {
  const runs = runsOf(mesh), {lightColors:colors, indices} = mesh;
  if (!(runs?.length > 1)) return false;
  const [{main}] = runs, isOther = corner => colors[4 * corner + 3] > 0 && [0, 1, 2].some(channel => colors[4 * corner + channel] !== colors[main + channel]);
  return !runs.some(({isMixed}) => isMixed) || indices.some(isOther);
});
/** Tells that a mesh is half there at some of its corners. */
const isFaded = once(({lightColors}) => lightColors.some((value, i) => i % 4 === 3 && value > 0 && value < 1));
const codesAt = (colors, at) => [0, 1, 2].map(channel => toCode(colors[at + channel]));
const COLOURS = 4;
/**
 * The fills of a mesh of few colours, as of a shape and the line around it: each with the three codes and the opacity of
 * its colour, and the mesh of what it covers, all where it does, and nothing at the corners of its soft edge.
 */
const fillsOf = once(mesh => {
  const {lightColors:colors, positions, uvs} = mesh, runs = runsOf(mesh);
  if (runs === undefined || runs.length > COLOURS || runs.some(({isMixed}) => isMixed)) return undefined;
  return runs.map(({main, order}) => {
    const corners = [...new Set(order)], places = new Map(corners.map((corner, i) => [corner, i])), vertexCount = corners.length;
    const take = (from, count) => Float32Array.from({length:count * vertexCount}, (_, i) => from[count * corners[Math.floor(i / count)] + i % count]);
    return {codes:codesAt(colors, main), opacity:colors[main + 3], cover:{vertexCount, indexCount:order.length, triangleCount:order.length / 3,
      positions:take(positions, 2), uvs:take(uvs, 2), lightColors:take(colors, 4).map((value, i) => i % 4 === 3 && value === 0 ? 0 : 1),
      indices:Uint32Array.from(order, corner => places.get(corner))}};
  });
});
// How finely a shape is looked at for which of its fills are over which.
const GRID = 24;
/**
 * A shape as it looks in a page over a ground of these codes, each of its fills with the colour and the opacity for what
 * is under it: the ground, or what the shape itself drew there before.
 */
function shapeOver(mesh, opacity, ground) {
  const {positions:p, lightColors:colors} = mesh, {x, y, width, height} = outlineOf(mesh), lightColors = Float32Array.from(colors);
  const cornerOf = i => ({x:(p[2 * i] - x) / width * GRID - .5, y:(p[2 * i + 1] - y) / height * GRID - .47, look:[...codesAt(colors, 4 * i), opacity * colors[4 * i + 3]]});
  /** How much of a place each corner of a triangle has, where all of them have some. */
  function sharesAt({a, b, c, area}, column, row) {
    const u = ((b.x - column) * (c.y - row) - (c.x - column) * (b.y - row)) / area, v = ((c.x - column) * (a.y - row) - (a.x - column) * (c.y - row)) / area;
    return u >= 0 && v >= 0 && u + v <= 1 ? [u, v, 1 - u - v] : undefined;
  }
  // What each cell shows, with the fill that covers its middle and what was there before.
  const cells = Array(GRID * GRID).fill({codes:ground});
  for (const {main, order, isMixed} of runsOf(mesh)) {
    const codes = codesAt(colors, main), part = opacity * colors[main + 3], covered = new Map(), triangles = [];
    let largest;
    for (let i = 0; i < order.length; i += 3) {
      if (colors[4 * order[i] + 3] * colors[4 * order[i + 1] + 3] * colors[4 * order[i + 2] + 3] === 0) continue;
      const a = cornerOf(order[i]), b = cornerOf(order[i + 1]), c = cornerOf(order[i + 2]);
      const triangle = {a, b, c, area:(b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)};
      if (!(Math.abs(triangle.area) > 0)) continue;
      triangles.push(triangle);
      if (!(Math.abs(triangle.area) <= Math.abs(largest?.area ?? 0))) largest = triangle;
      const left = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x))), right = Math.min(GRID - 1, Math.floor(Math.max(a.x, b.x, c.x)));
      const top = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y))), bottom = Math.min(GRID - 1, Math.floor(Math.max(a.y, b.y, c.y)));
      for (let row = top; row <= bottom; row++) for (let column = left; column <= right; column++) {
        const shares = sharesAt(triangle, column, row);
        if (shares) covered.set(GRID * row + column, isMixed ? a.look.map((_, j) => shares[0] * a.look[j] + shares[1] * b.look[j] + shares[2] * c.look[j]) : a.look);
      }
    }
    if (isMixed || part < 1) {
      let under = [...covered.keys()].map(place => cells[place].codes);
      if (under.length === 0 && largest !== undefined) {
        // What is too narrow to cover the middle of a cell is over what is under the middle of its largest triangle.
        const [column, row] = ['x', 'y'].map(axis => (largest.a[axis] + largest.b[axis] + largest.c[axis]) / 3);
        const at = value => Math.max(0, Math.min(GRID - 1, Math.round(value)));
        let cell = cells[GRID * at(row) + at(column)];
        while (cell.triangles !== undefined && !cell.triangles.some(triangle => sharesAt(triangle, column, row))) cell = cell.before;
        under = [cell.codes];
      }
      // Most of it may be over one ground, and some of it over another.
      const most = [0, 1, 2].map(channel => under.map(code => code[channel]).sort((a, b) => a - b)[under.length >> 1]);
      const like = under.filter(code => code.every((value, channel) => Math.abs(value - most[channel]) <= EVEN / 2)).length, mean = under.length > 0 ? meanOf(most) : undefined;
      const {light, opacity:cover} = !isMixed && under.length > 0 && like >= .75 * under.length ? overGround(codes, part, most) :
        {light:codes.map(toLight), opacity:opacityInLight(meanOf(codes), part, mean)};
      for (const corner of order) {
        const at = 4 * corner, own = opacity * colors[at + 3];
        if (isMixed) lightColors[at + 3] = own === 0 || own === 1 ? own : opacityInLight(meanOf(codesAt(colors, at)), own, mean);
        else lightColors.set([...light, colors[at + 3] === 0 ? 0 : cover], at);
      }
    }
    for (const [place, look] of covered) {
      const before = cells[place];
      cells[place] = {before, triangles, codes:before.codes.map((code, channel) => code + (look[channel] - code) * look[3])};
    }
  }
  return {...mesh, lightColors};
}
const PARTS = 128;
/**
 * Tells that a mesh may cover a place twice: two of its parts that do not touch are in each other's bounds. What the
 * first one adds there has to be under the second one, and not beside it.
 */
const isTwice = once(({positions:p, indices, vertexCount}) => {
  const places = new Map(), first = new Uint32Array(vertexCount), boxes = new Map();
  const partOf = i => {
    while (first[i] !== i) i = first[i];
    return i;
  };
  for (let i = 0; i < vertexCount; i++) {
    const place = `${p[2 * i]},${p[2 * i + 1]}`;
    if (!places.has(place)) places.set(place, i);
    first[i] = places.get(place);
  }
  for (let i = 0; i < indices.length; i += 3) for (let j = 1; j < 3; j++) first[partOf(indices[i + j])] = partOf(indices[i]);
  for (const i of new Set(indices)) {
    const part = partOf(i), x = p[2 * i], y = p[2 * i + 1], {left, top, right, bottom} = boxes.get(part) ?? {left:x, top:y, right:x, bottom:y};
    boxes.set(part, {left:Math.min(left, x), top:Math.min(top, y), right:Math.max(right, x), bottom:Math.max(bottom, y)});
  }
  const all = [...boxes.values()];
  return all.length > PARTS || all.some((a, i) => all.slice(0, i).some(b =>
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom));
});

/** Tells that all of a mesh is over what is under the shape, as one colour or one gradient is. */
const isSingle = once(mesh => !isSeveral(mesh) || (runsOf(mesh).some(({isMixed}) => isMixed) && !isTwice(mesh)));

/** The mean colour of a mesh of plain colours. */
const meanOfMesh = once(({lightColors}) => {
  const colors = wideOf(lightColors), sum = [0, 0, 0];
  let all = 0;
  for (let i = 0; i < colors.length; i += 4) {
    codesAt(colors, i).forEach((code, channel) => sum[channel] += code * colors[i + 3]);
    all += colors[i + 3];
  }
  return all === 0 ? undefined : sum.map(value => value / all);
});
/** The opacity that the colour matrix of an effect gives to all that is drawn in it. */
const opacityOf = matrix => matrix !== undefined && [15, 16, 17, 19].every(i => matrix[i] === 0) && matrix[18] > 0 && matrix[18] < 1 ? matrix[18] : undefined;
const ALL = Object.freeze({a:1, b:0, c:0, d:1, tx:0, ty:0});
/**
 * The groups of a frame that an effect makes half there, by the command that enters each: the opacity, the mean colour of
 * what is in it as the effect makes it, and the place that it has on the stage.
 */
function fadingOf({commands, materials, regions, pages, geometries, width, height}) {
  const found = new Map(), open = [];
  if (!commands.some(({effect}) => opacityOf(effect?.colorMatrix) !== undefined)) return found;
  for (const command of commands) {
    const {kind, reason, effect, matrix, opacity, materialIndex, regionIndex, geometryIndex, fillColor, fillAlpha} = command;
    if (reason === 'effect-enter') open.push({command, sum:[0, 0, 0], all:0, box:{left:width, top:height, right:0, bottom:0}});
    else if (reason === 'effect-exit') {
      const {command:enter, sum, all, box:{left, top, right, bottom}} = open.pop(), {colorMatrix, clips} = enter.effect, opacity = opacityOf(colorMatrix);
      if (opacity === undefined || all === 0 || left >= right || top >= bottom) continue;
      found.set(enter, {opacity, mean:meanOf(graded([...sum.map(value => value / all), 1], colorMatrix)) / opacity,
        place:{kind:'rect', matrix:ALL, clips, rect:{x:left, y:top, width:right - left, height:bottom - top}}});
    } else if (kind !== 'barrier' && open.length > 0 && materials[materialIndex].blend === 'normal') {
      const mesh = geometries[geometryIndex], {packed, pageIndex} = regions[regionIndex] ?? {}, {source, builtin} = pages[pageIndex] ?? {}, {light} = materials[materialIndex];
      const codes = kind === 'rect' ? [fillColor >>> 16, fillColor >>> 8 & 255, fillColor & 255].map(code => code / 255) :
        builtin !== undefined ? meanOfMesh(mesh) : isImageData2D(source) ? colourOf(source, mesh === undefined ? packed : shownBy(mesh, packed)) : undefined;
      if (codes === undefined) continue;
      const {left, top, right, bottom} = boxOf(matrix, command.rect ?? outlineOf(mesh)), share = (right - left) * (bottom - top) * opacity * (fillAlpha ?? 1);
      for (const group of open) {
        codes.forEach((code, channel) => group.sum[channel] += share * code * toCode(light[channel]));
        group.all += share;
        group.box = {left:Math.min(group.box.left, Math.max(0, left)), top:Math.min(group.box.top, Math.max(0, top)),
          right:Math.max(group.box.right, Math.min(width, right)), bottom:Math.max(group.box.bottom, Math.min(height, bottom))};
      }
    }
  }
  return found;
}

const pages = new WeakMap();
// The extra pictures of custom shaders, which get their dots as they are.
const extras = new WeakSet();
let opacities, greys;
/** The dots of a page of pictures, each with its opacity for linear light. */
function soften(dots) {
  // One of sixteen greys for the mean of the three codes, and all the opacities for each.
  opacities ??= Uint8Array.from({length:4096}, (_, i) => Math.round(255 * opacityInLight((i >> 8) / 15, (i & 255) / 255)));
  greys ??= Uint16Array.from({length:766}, (_, sum) => Math.floor((sum + 25) / 51) << 8);
  // As signed words the clear and the solid dots are one range around zero. Two comparisons tell them where scripts are
  // not compiled, and most dots of a picture are of these.
  const words = new Int32Array(dots.buffer, dots.byteOffset, dots.length / 4), {length} = words;
  // A large picture without a soft dot here and there has none, or a few at its edges.
  const step = length > 65536 ? 61 : 1;
  let first = 0;
  while (first < length && words[first] >= -0x1000000 && words[first] < 0x1000000) first += step;
  if (first < length) for (let i = step === 1 ? first : 0; i < length; i++) {
    const word = words[i];
    if (word >= -0x1000000 && word < 0x1000000) continue;
    dots[4 * i + 3] = opacities[greys[(word & 255) + (word >> 8 & 255) + (word >> 16 & 255)] | word >>> 24];
  }
  return dots;
}
function softened(page) {
  // Pages of a world are mixed as light in a page too, and words are nearest to those of a page as they are.
  if (page.slot > LAST_PICTURE_PAGE || page.worldColor === true || page.worldData === true || isWipe(page.source) || extras.has(page.source)) return page;
  let made = pages.get(page);
  if (made === undefined) pages.set(page, made = Object.freeze({...page, softened:true, pixels:() => soften(page.pixels())}));
  return made;
}

/**
 * Makes the frames of a game look in a player as they do in a page that mixes colours by their codes. `pages` does so
 * for its pictures. Light that is added and wide fills take a player that draws tints, and more pictures and draws:
 * `leave` does without them in a frame that was refused, and tells whether there were any. `erases` tells that the player
 * takes away from a group what is erased from it.
 */
export function wingBlend(hasTints, erases = false) {
  // A command that stays the same from frame to frame is given again, so the encoder keeps what it made of it.
  const made = new WeakMap(), glow = hasTints ? wingGlow() : Object.assign(frame => frame, {leave:() => false});
  const erase = erases ? wingErase() : frame => frame;
  // What the two draws of a fill are made from, by the one that does for them. `held` is about how much of the packet a
  // frame takes without them, and `refused` the size without them of a frame that had no room for them.
  const fills = new WeakMap();
  // The shapes of several colours that stay as they are over one ground, and the small draws that stay, with the ground of
  // each and the frame that looks at it next.
  const settled = new WeakMap(), small = new WeakMap();
  // The meshes of pictures that are half there at their corners, each as it was made last.
  const faded = new WeakMap();
  let soft, given, last, result, halves, lastPages, givenPages, lastWhole, parted, held = 0, refused, serial = 0, turn = 0, erasers = 0, inside = 0;
  let fading = new Map();
  // What the grounds of a frame leave for the next one.
  const memory = {};
  /** A command with the look that `lookOf` gives it over a ground, made anew only for another mesh or ground. */
  function again(command, mesh, ground, lookOf, fillOf) {
    let kept = made.get(command);
    const under = ground?.codes, isEven = ground !== undefined && ground.spread <= EVEN;
    if (kept === undefined || kept.mesh !== mesh || kept.isEven !== isEven || (kept.under === undefined) !== (under === undefined) ||
        under?.some((code, i) => Math.abs(code - kept.under[i]) > STEP)) {
      const next = {...command, ...lookOf(under, isEven)}, fill = hasTints ? fillOf(next, under, isEven) : undefined;
      made.set(command, kept = {mesh, under, isEven, next});
      if (fill !== undefined) fills.set(next, fill);
    }
    return kept.next;
  }
  /** A shape of several colours over one ground, once it has stayed as it is for a frame, so that none is made in vain. */
  function settle(shape, cut, opacity, ground) {
    if (ground === undefined || ground.spread > EVEN) return undefined;
    let kept = settled.get(shape);
    if (kept !== undefined && !isSeveral(cut)) return undefined;
    if (kept === undefined || kept.opacity !== opacity || kept.under.some((code, i) => Math.abs(code - ground.codes[i]) > STEP)) {
      // One that was there for some frames is made at once for a ground that changes, or it would flicker.
      const isAtRest = kept?.mesh !== undefined && kept.opacity === opacity && kept.since < serial - 1;
      settled.set(shape, kept = {opacity, under:ground.codes, since:serial, mesh:isAtRest ? shapeOver(cut, opacity, ground.codes) : undefined});
    }
    if (kept.since !== serial) kept.mesh ??= shapeOver(cut, opacity, kept.under);
    return kept.mesh;
  }
  /** A mesh of a picture of this mean code with the opacities of its corners for linear light, and that of its draw in them. */
  function fade(shape, opacity, mean, under) {
    let kept = faded.get(shape);
    if (kept === undefined || kept.opacity !== opacity || kept.mean !== mean || (kept.under === undefined) !== (under === undefined) || Math.abs(kept.under - under) > STEP) {
      const lightColors = shape.lightColors.map((value, i) => i % 4 === 3 ? opacityInLight(mean, opacity * value, under) : value);
      faded.set(shape, kept = {opacity, mean, under, mesh:{...shape, lightColors}});
    }
    return kept.mesh;
  }
  /** What the draws of the fills of a shape are made from, and the bytes that they take more than the shape. */
  function partsFill(parts, under, isEven, shape) {
    if (parts === undefined) return undefined;
    const isOne = ({opacity}, i) => opacity === 1 || (i === 0 && isEven);
    return {parts, ground:isEven ? under : undefined, isFar:parts.some(isFar), draws:undefined,
      bytes:shape === undefined ? 0 : parts.reduce((sum, part, i) => sum + (isOne(part, i) ? 1 : 2) * cornersOf(part.cover), -cornersOf(shape))};
  }
  /**
   * The draws of a fill. Over one ground it is one. Over others there are two, of which one leaves a share of the light
   * that is there, and one adds to it, or one where it covers all.
   */
  function drawsOf(command, {codes, opacity, cover}, material, ground) {
    const over = ground && overGround(codes, opacity, ground), shares = codes.map(code => shareOfLight(code, opacity));
    const looks = opacity === 1 ? [['normal', codes.map(toLight)]] : over ? [['normal', over.light]] :
      ['multiply-factor', 'add-accumulate'].map((blend, i) => [blend, shares.map(share => share[i])]);
    return looks.filter(([blend, light]) => blend !== 'add-accumulate' || Math.max(...light) >= FAINT).map(([blend, light]) => ({cover,
      command:{...command, ...(command.kind === 'rect' && {fillColor:0xffffff, fillAlpha:1}), opacity:over?.opacity ?? 1},
      material:Object.freeze({...material, blend, light:Object.freeze([...light, 1])})}));
  }
  /** The part of the stage that a rectangle covers. */
  const shareOf = (frame, {a, b, c, d}, {width, height}) => width * height * Math.abs(a * d - b * c) / (frame.width * frame.height);
  const isPlain = ({light, dark}) => light.every(value => value === 1) && dark.every(value => value === 0);
  /**
   * Picks the commands of which each fill gets draws of its own: those over one ground, and of the others those that cover
   * much, and all of the small ones that need it or none of them. None covers a place twice. Where the packet has no room
   * for all, those come first that cover most of the stage for their bytes.
   */
  function pickerOf(frame) {
    const wide = [], small = {commands:[], bytes:0, share:0};
    let count = 0;
    return {
      look(command) {
        const {materialIndex, matrix, rect} = command, fill = fills.get(command);
        if (fill === undefined || !isPlain(frame.materials[materialIndex])) return;
        const {parts, ground, isFar, bytes = 0} = fill, isPicture = parts === undefined;
        const share = isPicture ? 1 : shareOf(frame, matrix, rect ?? outlineOf(parts[0].cover));
        const isSure = isPicture || ground !== undefined && parts.length === 1 || share >= WIDE;
        if (!isSure && !isFar || !isPicture && rect === undefined && parts.some(({cover}) => isTwice(cover))) return;
        if (isSure) wide.push({commands:[command], bytes, share});
        else {
          small.commands.push(command);
          small.bytes += bytes;
          small.share += share;
          count += parts.length;
        }
      },
      all(whole) {
        const wanted = count > FEW ? wide : [...wide, small], sum = wanted.reduce((sum, {bytes}) => sum + bytes, 0);
        let room = SPARE;
        if (sum > SPARE) {
          // A frame that takes a little more or less than the last one has the same draws.
          const {bytes} = sizeOf(whole);
          if (Math.abs(bytes - held) > SPARE / 2) held = bytes;
          room = Math.max(SPARE, FULL - held);
          wanted.sort((a, b) => b.share * (100 + a.bytes) - a.share * (100 + b.bytes));
        }
        return new Set(wanted.flatMap(({commands, bytes}) => {
          if (bytes > room) return [];
          room -= bytes;
          return commands;
        }));
      }
    };
  }
  /** A frame in which the fills that were picked have draws of their own. */
  function part(frame) {
    if (frame === lastWhole) return parted;
    lastWhole = frame;
    const commands = [], materials = [...frame.materials], geometries = [...frame.geometries];
    for (const command of frame.commands) {
      const {materialIndex} = command, fill = fills.get(command);
      if (!halves.has(command)) commands.push(command);
      // Under the line around a shape there is the shape as well.
      else for (const draw of fill.draws ??= fill.parts.flatMap((part, i) => drawsOf(command, part, frame.materials[materialIndex], i === 0 ? fill.ground : undefined))) {
        const at = {materialIndex:materials.push(draw.material) - 1, ...(draw.cover && {geometryIndex:geometries.push(draw.cover) - 1})};
        if (Object.keys(at).some(key => draw.command[key] !== at[key])) draw.command = {...draw.command, ...at};
        commands.push(draw.command);
      }
    }
    return parted = materials.length === frame.materials.length ? frame : {...frame, commands, materials, geometries};
  }
  /** The command that enters the group of an effect which makes it half there, with the opacity for its ground. */
  function fadedGroup(command, ground) {
    const {opacity, mean} = fading.get(command), cover = opacityInLight(mean, opacity, ground && meanOf(ground.codes));
    return {...command, effect:{...command.effect, colorMatrix:command.effect.colorMatrix.map((value, i) => i === 18 ? cover : value)}};
  }
  /** The place under a draw whose look depends on the ground that it has there. */
  function placeOf(frame, command) {
    const {kind, opacity, fillAlpha, matrix, clips, geometryIndex, regionIndex, materialIndex} = command;
    if (kind === 'barrier') inside += depthOf(command);
    if (opacity === 0 || command.shader !== undefined) return undefined;
    const blend = kind === 'barrier' ? undefined : frame.materials[materialIndex].blend;
    if (blend === 'erase') return erases && ++erasers <= ERASERS ?
      {kind:'rect', matrix, clips, rect:command.rect ?? outlineOf(frame.geometries[geometryIndex])} : undefined;
    // Under the stage of a game with a world is the world, which is not known here.
    if (frame.outputAlpha !== 'opaque') return undefined;
    if (kind === 'barrier') return fading.get(command)?.place;
    if (blend !== 'normal') return hasTints && ADDS[blend] !== undefined ? command : undefined;
    const rect = command.rect ?? outlineOf(frame.geometries[geometryIndex]);
    if (shareOf(frame, matrix, rect) < LEAST) {
      // One that was not in the last frame may be gone in the next one.
      if (!made.has(command) || small.get(command)?.next > serial) return undefined;
      // Not all of them are looked at in one frame.
      small.set(command, {ground:small.get(command)?.ground, next:serial + AGAIN + (turn = (turn + 5) % AGAIN)});
    }
    if (kind === 'rect') return !(opacity * fillAlpha > 0 && opacity * fillAlpha < 1) ? undefined :
      inside > 0 && shareOf(frame, matrix, rect) >= WIDE ? {kind, matrix, clips, rect, grid:LOOKS} : command;
    const {source, builtin} = frame.pages[frame.regions[regionIndex].pageIndex], place = {kind:'rect', matrix, clips, rect};
    if (builtin !== 'solid-white') return (opacity < 1 || kind === 'mesh' && isFaded(frame.geometries[geometryIndex])) && isImageData2D(source) ? place : undefined;
    const {most, isSoft} = lit(frame.geometries[geometryIndex]);
    return most > 0 && (opacity * most < 1 || isSoft) ? place : undefined;
  }
  function fill(frame, underOf) {
    if (frame === last) return result;
    last = frame;
    const picker = pickerOf(frame), alone = erases && frame.outputAlpha !== 'opaque' ? erasedFrom(frame.commands, frame.materials) : 0;
    // Whether each group that is open is laid over the stage as it is.
    const groups = [];
    let {commands, geometries} = frame;
    // The brightest ground under the draws of each shape that covers no place twice.
    const brightest = new Map();
    for (const command of frame.commands) {
      const ground = command.kind === 'mesh' && frame.materials[command.materialIndex].blend === 'normal' ? underOf(command) : undefined;
      if (ground === undefined || frame.pages[frame.regions[command.regionIndex].pageIndex].builtin !== 'solid-white') continue;
      const shape = frame.geometries[command.geometryIndex], {isSoft, cut} = lit(shape);
      if (isSoft && isSingle(cut)) brightest.set(shape, Math.max(brightest.get(shape) ?? 0, meanOf(ground.codes)));
    }
    frame.commands.forEach((command, i) => {
      const {kind, reason, opacity, geometryIndex, regionIndex, materialIndex} = command;
      if (fading.has(command)) {
        if (commands === frame.commands) commands = [...commands];
        commands[i] = fadedGroup(command, underOf(command));
      }
      if (reason === 'effect-enter') groups.push(isBare(command.effect));
      else if (reason === 'effect-exit') groups.pop();
      // The player does this for the colours that a custom shader gives.
      if (kind === 'barrier' || opacity === 0 || command.shader !== undefined || frame.materials[materialIndex].blend !== 'normal') return;
      const ground = underOf(command);
      let next = command;
      if (kind === 'rect') {
        const {fillColor, fillAlpha} = command;
        if (opacity * fillAlpha === 0 || opacity * fillAlpha === 1) return;
        const codes = [fillColor >>> 16, fillColor >>> 8 & 255, fillColor & 255].map(code => code / 255);
        next = again(command, undefined, ground, (under, isEven) => {
          // A blur, a glow, a mask or other colours make something else of a group than what its draws were fitted to.
          const part = opacity * fillAlpha, isFitted = groups.length > 0 && groups.every(Boolean) && ground?.all.length > 1;
          const over = isEven ? overGround(codes, part, under) : isFitted ? overAll(codes, part, ground.all) :
            {opacity:opacityInLight(meanOf(codes), part, under && meanOf(under))};
          return {opacity:over.opacity, fillAlpha:1, ...(over.light && {fillColor:over.light.reduce((sum, light) => sum << 8 | Math.round(255 * toCode(light)), 0)})};
        }, (made, under, isEven) => isEven ? undefined : partsFill([{codes, opacity:opacity * fillAlpha}]));
      } else {
        const {packed, pageIndex} = frame.regions[regionIndex], {source, builtin} = frame.pages[pageIndex];
        if (builtin === 'solid-white') {
          const shape = frame.geometries[geometryIndex], {most, main, cut, isGradient, isSoft} = lit(shape), whole = settle(shape, cut, opacity, ground);
          const level = brightest.has(shape) ? levelOf(shape, brightest.get(shape)) : undefined, mesh = whole === undefined ? litOver(shape, level) : shape;
          if (whole !== undefined) {
            if (geometries === frame.geometries) geometries = [...geometries];
            next = {...command, opacity:1, geometryIndex:geometries.push(whole) - 1};
          } else if (isSoft) {
            if (geometries === frame.geometries) geometries = [...geometries];
            geometries[geometryIndex] = mesh;
          }
          if (whole === undefined && most > 0 && (opacity * most < 1 || isSoft)) next = again(command, mesh, ground,
            under => ({opacity:opacityOfPart(opacityInLight(main, opacity * most, under ? meanOf(under) : level), opacityInLight(main, most, level))}),
            (made, under, isEven) => isGradient ? undefined :
              partsFill(fillsOf(shape)?.map(part => ({...part, opacity:opacity * part.opacity})), under, isEven, shape));
        } else if (kind === 'mesh' && isFaded(frame.geometries[geometryIndex]) && isImageData2D(source)) {
          const shape = frame.geometries[geometryIndex], {light} = frame.materials[materialIndex];
          const mean = meanOf(colourOf(source, shownBy(shape, packed))) * toCode(meanOf(light.slice(0, 3)));
          if (geometries === frame.geometries) geometries = [...geometries];
          next = {...command, opacity:1, geometryIndex:geometries.push(fade(shape, opacity, mean, ground && meanOf(ground.codes))) - 1};
        } else if (opacity < 1 && isImageData2D(source)) {
          const material = frame.materials[materialIndex], codes = colourOf(source, packed);
          next = again(command, source, ground, under => ({opacity:opacityInLight(
            meanOf(codes) * toCode(meanOf(material.light)), opacity, under && meanOf(under))}), (made, under, isEven) => {
            if (!isEven) return undefined;
            const {opacity:cover, light, dark} = fadedOver(codes, opacity, under);
            return {draws:[{command:{...made, opacity:cover}, material:Object.freeze({...material, light:Object.freeze([...light, 1]), dark:Object.freeze(dark)})}]};
          });
        }
      }
      if (next === command) return;
      if (groups.length === 0 && i >= alone) picker.look(next);
      if (commands === frame.commands) commands = [...commands];
      commands[i] = next;
    });
    result = commands === frame.commands && geometries === frame.geometries ? frame : {...frame, commands, geometries};
    halves = picker.all(result);
    return result;
  }
  return Object.assign(frame => {
    const isNew = frame !== given;
    given = frame;
    if (isNew) {
      for (const use of frame.shaderUses ?? []) for (const index of use.pages) {
        const {source} = frame.pages[index];
        if (source !== undefined && !extras.has(source)) {
          extras.add(source);
          lastPages = undefined;
        }
      }
      serial++;
      fading = fadingOf(frame);
    }
    erasers = inside = 0;
    const isLooked = isNew && (frame.outputAlpha === 'opaque' || erases && frame.materials.some(({blend}) => blend === 'erase'));
    const grounds = isLooked ? groundsOf(frame, command => placeOf(frame, command), toCode, erases, memory) : undefined;
    const underOf = command => {
      const ground = grounds?.get(command), kept = small.get(command);
      return kept === undefined ? ground : kept.ground = ground ?? kept.ground;
    };
    const whole = glow(fill(erase(frame, command => grounds?.get(command)), underOf), underOf);
    if (isNew && refused !== undefined) {
      const {draws, bytes} = sizeOf(whole);
      if (draws < SMALLER * refused.draws || bytes < SMALLER * refused.bytes) refused = undefined;
    }
    const next = refused === undefined ? part(whole) : whole;
    // Tells that opacities are those for linear light, which a custom shader has to undo and to do.
    if (next.shaders === undefined || next.softened) return next;
    if (soft?.from !== next) soft = {from:next, frame:{...next, softened:true}};
    return soft.frame;
  }, {
    leave(code) {
      const isLess = glow.leave(code);
      if (code !== 'FRAME_BUDGET_EXCEEDED' || refused !== undefined || parted === lastWhole) return isLess;
      refused = sizeOf(lastWhole);
      return true;
    },
    pages(all) {
      if (all !== lastPages) [lastPages, givenPages] = [all, Object.freeze(all.map(softened))];
      return givenPages;
    }
  });
}
