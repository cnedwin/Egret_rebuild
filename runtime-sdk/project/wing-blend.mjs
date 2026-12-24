// SPDX-License-Identifier: Apache-2.0
// A page mixes colours by their sRGB codes unless a game asks for linear light. A player mixes linear light. The two
// agree where something covers all of what is under it, or nothing. In between they do not: under a black veil of a
// half, a page keeps half of a colour's code, and a player nearly three quarters. So what covers a part gets the
// opacity here with which it looks in a player as it does in a page over the ground that it has there. A fill gets a
// colour of its own as well, so that each of its three codes is right, and a picture gets tints for the mean of its
// colours. Over a ground of many colours no one draw is right.
// There, what covers much of the stage, as the veil behind a window does, becomes two draws, with numbers for each code,
// and so do a few small fills, where one opacity is far from right for a code, as for a green that is half there.
import {isImageData2D} from '@egret/engine';
import {LAST_PICTURE_PAGE} from './wing-assets.mjs';
import {ADDS, finer, toCode, toLight, wingGlow} from './wing-glow.mjs';
import {colourOf, groundsOf, outlineOf} from './wing-ground.mjs';

/** The opacity in linear light of a colour whose three codes have this mean. A bright one has mostly dark `under` it. */
export function opacityInLight(mean, opacity, under = .6 - .3 * mean) {
  const from = toLight(under), to = toLight(mean);
  return Math.abs(to - from) < .001 ? opacity : (toLight(mean * opacity + under * (1 - opacity)) - from) / (to - from);
}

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
/** The colour and the opacity with which one draw looks over a ground of these codes as a fill does in a page. */
function overGround(codes, opacity, ground) {
  const under = ground.map(toLight), after = codes.map((code, i) => toLight(code * opacity + ground[i] * (1 - opacity)));
  // It covers at least as much as leaves room for the light of each code between none and all.
  const cover = Math.min(1, after.reduce((most, light, i) => Math.max(most, light < under[i] ? 1 - light / under[i] :
    light > under[i] ? (light - under[i]) / (1 - under[i]) : 0), opacityInLight(meanOf(codes), opacity, meanOf(ground))));
  return {opacity:cover, light:after.map((light, i) => within((light - (1 - cover) * under[i]) / cover))};
}
const within = value => Math.max(0, Math.min(1, value));
/** The opacity and the two tints with which a picture of this mean colour looks over a ground as one that is half there does in a page. */
function fadedOver(codes, opacity, ground) {
  const under = ground.map(toLight), own = codes.map(toLight), after = codes.map((code, i) => toLight(code * opacity + ground[i] * (1 - opacity)));
  const cover = Math.max(...own.map((light, i) => Math.abs(light - under[i]) < .001 ? opacity : (after[i] - under[i]) / (light - under[i])));
  const wanted = after.map((light, i) => within((light - (1 - cover) * under[i]) / cover));
  return {opacity:cover, light:wanted.map((light, i) => own[i] > light ? light / own[i] : 1),
    dark:wanted.map((light, i) => own[i] < light ? (light - own[i]) / (1 - own[i]) : 0)};
}
// How far the places under a fill may differ to be one ground, and how far a ground may change until the draws over it do.
const EVEN = .12, STEP = 1 / 32;
// The parts of the stage from which on a draw is looked at with the ground that it has, and from which on a fill gets two
// draws, and the light that nobody sees.
const LEAST = 1 / 1024, WIDE = 1 / 64, FAINT = 1 / 4096;
// How far a code of a smaller fill may be from that of a page, and how many of a frame get two draws where one is further.
const FAR = .08, FEW = 48;
/** Tells that one opacity leaves a code of a fill far from that of a page, over the grounds that most games have. */
function isFar({codes, opacity}) {
  const given = opacityInLight(meanOf(codes), opacity);
  return [.15, .5].some(ground => codes.some(code =>
    Math.abs(toCode(given * toLight(code) + (1 - given) * toLight(ground)) - code * opacity - ground * (1 - opacity)) > FAR));
}

const meshes = new WeakMap();
/**
 * A mesh of plain colours for linear light, with the opacity and the colour of the corner that covers most, and whether
 * it is seen how its opacity changes from corner to corner.
 */
function lit(mesh) {
  let found = meshes.get(mesh);
  if (found === undefined) {
    const cut = finer(mesh), {lightColors:colors, vertexCount} = cut;
    let copy, most = 0, main = 0, mean = 0, red, green, blue;
    for (let i = 0; i < 4 * vertexCount; i += 4) {
      const opacity = colors[i + 3];
      if (opacity === 0 || (opacity === 1 && most === 1)) continue;
      if (colors[i] !== red || colors[i + 1] !== green || colors[i + 2] !== blue) {
        [red, green, blue] = [colors[i], colors[i + 1], colors[i + 2]];
        mean = (toCode(red) + toCode(green) + toCode(blue)) / 3;
      }
      if (opacity > most) [most, main] = [opacity, mean];
      if (opacity < 1) (copy ??= colors.slice())[i + 3] = opacityInLight(mean, opacity);
    }
    meshes.set(mesh, found = {mesh:copy === undefined ? mesh : {...cut, lightColors:copy}, most, main, isGradient:cut !== mesh});
  }
  return found;
}

// What `of` makes of a mesh, once for each.
const once = of => {
  const made = new WeakMap();
  return mesh => {
    if (!made.has(mesh)) made.set(mesh, of(mesh));
    return made.get(mesh);
  };
};
const COLOURS = 4;
/**
 * The fills of a mesh from the lowest to the topmost, as of a shape and the line around it: each with the three codes and
 * the opacity of its colour, and the mesh of what it covers, all where it does, and nothing at the corners of its soft
 * edge. Undefined for a mesh of more colours, and for one of whose triangles the corners are not alike.
 */
const fillsOf = once(mesh => {
  const {lightColors:colors, darkColors, indices} = mesh, runs = [];
  const isSame = (a, b) => colors[a] === colors[b] && colors[a + 1] === colors[b + 1] && colors[a + 2] === colors[b + 2] && colors[a + 3] === colors[b + 3];
  if (darkColors?.some(value => value !== 0)) return undefined;
  for (let i = 0; i < indices.length; i += 3) {
    let main;
    for (let j = i; j < i + 3; j++) {
      const at = 4 * indices[j];
      if (colors[at + 3] === 0) continue;
      if (main === undefined) main = at;
      else if (!isSame(main, at)) return undefined;
    }
    if (main === undefined) continue;
    if (runs.length === 0 || !isSame(main, runs.at(-1).main)) runs.push({main, order:[]});
    if (runs.length > COLOURS) return undefined;
    runs.at(-1).order.push(indices[i], indices[i + 1], indices[i + 2]);
  }
  const lightColors = Float32Array.from(colors, (value, i) => i % 4 === 3 && value === 0 ? 0 : 1);
  return runs.map(({main, order}) => ({codes:[0, 1, 2].map(channel => toCode(colors[main + channel])), opacity:colors[main + 3],
    cover:{...mesh, lightColors, indices:Uint32Array.from(order), indexCount:order.length, triangleCount:order.length / 3}}));
});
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

const pages = new WeakMap();
let opacities;
/** The dots of a page of pictures, each with its opacity for linear light. */
function soften(dots) {
  // One of sixteen greys for the mean of the three codes, and all the opacities for each.
  opacities ??= Uint8Array.from({length:4096}, (_, i) => Math.round(255 * opacityInLight((i >> 8) / 15, (i & 255) / 255)));
  const words = new Uint32Array(dots.buffer, dots.byteOffset, dots.length / 4), isSoft = word => word >>> 24 > 0 && word >>> 24 < 255;
  // A large picture without a soft dot here and there has none, or a few at its edges.
  const step = words.length > 65536 ? 61 : 1;
  let first = 0;
  while (first < words.length && !isSoft(words[first])) first += step;
  if (first < words.length) for (let i = 0; i < words.length; i++) {
    const word = words[i], alpha = word >>> 24;
    if (alpha === 0 || alpha === 255) continue;
    const at = 4 * i, grey = Math.floor((dots[at] + dots[at + 1] + dots[at + 2] + 25) / 51);
    dots[at + 3] = opacities[grey << 8 | alpha];
  }
  return dots;
}
function softened(page) {
  // Pages of a world are mixed as light in a page too, and words are nearest to those of a page as they are.
  if (page.slot > LAST_PICTURE_PAGE || page.worldColor === true || page.worldData === true) return page;
  let made = pages.get(page);
  if (made === undefined) pages.set(page, made = Object.freeze({...page, pixels:() => soften(page.pixels())}));
  return made;
}

/**
 * Makes the frames of a game look in a player as they do in a page that mixes colours by their codes. `pages` does so
 * for its pictures. Light that is added and wide fills take a player that draws tints, and more pictures and draws:
 * `leave` does without them in a frame that was refused, and tells whether there were any.
 */
export function wingBlend(hasTints) {
  // A command that stays the same from frame to frame is given again, so the encoder keeps what it made of it.
  const made = new WeakMap(), glow = hasTints ? wingGlow() : Object.assign(frame => frame, {leave:() => false});
  // What the two draws of a fill are made from, by the one that does for them. `single` is a frame that has no room for two.
  const fills = new WeakMap();
  let last, result, halves, lastPages, givenPages, lastWhole, parted, single;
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
  const partsFill = (parts, under, isEven) => parts && {parts, ground:isEven ? under : undefined, isFar:parts.some(isFar), draws:undefined};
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
   * much, and all of the small ones that need it or none of them. None covers a place twice.
   */
  function pickerOf(frame) {
    const picked = new Set(), small = [];
    let count = 0;
    return {
      look(command) {
        const {materialIndex, matrix, rect} = command, fill = fills.get(command);
        if (fill === undefined || !isPlain(frame.materials[materialIndex])) return;
        const {parts, ground, isFar} = fill, isPicture = parts === undefined;
        const isSure = isPicture || ground !== undefined && parts.length === 1 || shareOf(frame, matrix, rect ?? outlineOf(parts[0].cover)) >= WIDE;
        if (!isSure && !isFar || !isPicture && rect === undefined && parts.some(({cover}) => isTwice(cover))) return;
        if (isSure) picked.add(command);
        else count += small.push(command) && parts.length;
      },
      all:() => count > FEW ? picked : new Set([...picked, ...small])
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
  /** The place under a draw whose look depends on the ground that it has there. */
  function placeOf(frame, command) {
    const {kind, opacity, fillAlpha, matrix, clips, geometryIndex, regionIndex, materialIndex} = command;
    if (kind === 'barrier' || opacity === 0) return undefined;
    const {blend} = frame.materials[materialIndex];
    if (blend !== 'normal') return hasTints && ADDS[blend] !== undefined ? command : undefined;
    const rect = command.rect ?? outlineOf(frame.geometries[geometryIndex]);
    if (shareOf(frame, matrix, rect) < LEAST) return undefined;
    if (kind === 'rect') return opacity * fillAlpha > 0 && opacity * fillAlpha < 1 ? command : undefined;
    const {source, builtin} = frame.pages[frame.regions[regionIndex].pageIndex], place = {kind:'rect', matrix, clips, rect};
    if (builtin !== 'solid-white') return opacity < 1 && isImageData2D(source) ? place : undefined;
    const shape = frame.geometries[geometryIndex], {mesh, most} = lit(shape);
    return most > 0 && (opacity * most < 1 || mesh !== shape) ? place : undefined;
  }
  function fill(frame, underOf) {
    if (frame === last) return result;
    last = frame;
    const picker = pickerOf(frame);
    let {commands, geometries} = frame, groups = 0;
    frame.commands.forEach((command, i) => {
      const {kind, reason, opacity, geometryIndex, regionIndex, materialIndex} = command;
      if (kind === 'barrier') groups += (reason === 'effect-enter') - (reason === 'effect-exit');
      if (kind === 'barrier' || opacity === 0 || frame.materials[materialIndex].blend !== 'normal') return;
      // In the group of an effect there is nothing under a draw yet.
      const ground = groups > 0 ? undefined : underOf(command);
      let next = command;
      if (kind === 'rect') {
        const {fillColor, fillAlpha} = command;
        if (opacity * fillAlpha === 0 || opacity * fillAlpha === 1) return;
        const codes = [fillColor >>> 16, fillColor >>> 8 & 255, fillColor & 255].map(code => code / 255);
        next = again(command, undefined, ground, (under, isEven) => {
          const over = isEven ? overGround(codes, opacity * fillAlpha, under) : {opacity:opacityInLight(meanOf(codes), opacity * fillAlpha, under && meanOf(under))};
          return {opacity:over.opacity, fillAlpha:1, ...(isEven && {fillColor:over.light.reduce((sum, light) => sum << 8 | Math.round(255 * toCode(light)), 0)})};
        }, (made, under, isEven) => isEven ? undefined : partsFill([{codes, opacity:opacity * fillAlpha}]));
      } else {
        const {packed, pageIndex} = frame.regions[regionIndex], {source, builtin} = frame.pages[pageIndex];
        if (builtin === 'solid-white') {
          const shape = frame.geometries[geometryIndex], {mesh, most, main, isGradient} = lit(shape);
          if (mesh !== shape) {
            if (geometries === frame.geometries) geometries = [...geometries];
            geometries[geometryIndex] = mesh;
          }
          if (most > 0 && (opacity * most < 1 || mesh !== shape)) next = again(command, shape, ground,
            under => ({opacity:Math.min(1, opacityInLight(main, opacity * most, under && meanOf(under)) / opacityInLight(main, most))}),
            (made, under, isEven) => isGradient ? undefined : partsFill(fillsOf(shape)?.map(part => ({...part, opacity:opacity * part.opacity})), under, isEven));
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
      if (groups === 0) picker.look(next);
      if (commands === frame.commands) commands = [...commands];
      commands[i] = next;
    });
    halves = picker.all();
    return result = commands === frame.commands && geometries === frame.geometries ? frame : {...frame, commands, geometries};
  }
  return Object.assign(frame => {
    // Under the stage of a game with a world is the world, which is not known here.
    const grounds = frame === last || frame.outputAlpha !== 'opaque' ? undefined : groundsOf(frame, command => placeOf(frame, command), toCode);
    const underOf = command => grounds?.get(command), whole = glow(fill(frame, underOf), underOf);
    return frame === single ? whole : part(whole);
  }, {
    leave(code) {
      const isLess = glow.leave(code);
      if (code !== 'FRAME_BUDGET_EXCEEDED' || single === last || parted === lastWhole) return isLess;
      single = last;
      return true;
    },
    pages(all) {
      if (all !== lastPages) [lastPages, givenPages] = [all, Object.freeze(all.map(softened))];
      return givenPages;
    }
  });
}
