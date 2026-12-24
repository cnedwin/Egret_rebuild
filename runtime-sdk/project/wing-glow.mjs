// SPDX-License-Identifier: Apache-2.0
// Light that is added. A page that mixes colours by their codes adds the code of a glow to the code that is there, and
// a player adds light to light. So a glow that fades out softly over a dark ground in a page is a wide haze in a
// player, and one over a bright ground is fainter there. What a page adds is, within a few levels of 255, a part of
// two pictures together: one of the light that the codes stand for, which is all of it over black, and one whose light
// is as strong as the codes are, of which there is more the brighter the ground. So a player gets these two for every
// glow, each with its part as a tint. The parts are different for the three codes, as the ground is.
import {createImageData2D, isImageData2D} from '@egret/engine';
import {colourOf, dotsOf, shownBy, wideOf} from './wing-ground.mjs';

export const toLight = code => code <= .04045 ? code / 12.92 : ((code + .055) / 1.055) ** 2.4;
export const toCode = light => light <= .0031308 ? 12.92 * light : 1.055 * light ** (1 / 2.4) - .055;
/**
 * The opacity in linear light of a colour whose three codes have this mean. A bright one has mostly dark `under` it. The
 * end of a fade, as of one that takes a tenth away at a time, is a little beside nothing or all, and stays within them.
 */
export function opacityInLight(mean, opacity, under = .6 - .3 * mean) {
  const from = toLight(under), to = toLight(mean);
  return Math.abs(to - from) < .001 ? opacity : Math.max(0, Math.min(1, (toLight(mean * opacity + under * (1 - opacity)) - from) / (to - from)));
}
/** The light that a page adds with a code over a ground of another, all from 0 to 1. */
export const lightAdded = (code, ground) => Math.min(1, toLight(ground + code) - toLight(ground));

// What adds light, and how much of its codes a page adds over a ground.
export const ADDS = {'add-accumulate':() => 1, 'add-preserve':() => 1, screen:ground => 1 - ground};
// Over a brighter ground a page has hardly more to add. Which ground there is, is told too roughly to add nothing.
const BRIGHTEST = .75;
// A larger picture is added as it is, as told in dots.
const LARGEST = 1024 * 1024;
// A tint below this shows nothing.
const FAINT = 1 / 1024;

const NONE = Object.freeze([0, 0, 0]), parts = [];
/** How much of a glow's light, and how much of light as strong as its codes, a page adds with a part of the codes. */
function partsOf(part, ground) {
  const key = Math.round(255 * part) << 6 | Math.round(64 * ground);
  let made = parts[key];
  if (made === undefined) {
    // Up to the code with which a page reaches white, and at half of it, the two are what the page adds.
    const under = (key & 63) / 64, opacity = (key >> 6) / 255, most = Math.min(1, (1 - under) / opacity), half = most / 2;
    const all = lightAdded(opacity * most, under), some = lightAdded(opacity * half, under);
    const light = Math.max(0, Math.min(1, (some - all / 2) / (toLight(half) - toLight(most) / 2)));
    parts[key] = made = [light, Math.max(0, (some - light * toLight(half)) / half)];
  }
  return made;
}

const steps = valueOf => Float32Array.from({length:1024}, (_, i) => valueOf(i / 1023));
const CODES = steps(toCode), LIGHTS = steps(toLight), at = (table, value) => table[Math.round(1023 * value)];
// The codes of the dots of the two pictures, by the product of a colour and its alpha over 16.
const dots = [value => value, toCode].map(codeOf =>
  Uint8Array.from({length:(255 * 255 >> 4) + 1}, (_, i) => Math.round(255 * codeOf(16 * i / (255 * 255)))));

/**
 * What a page adds of a picture with two tints, of which `dark` is for where it is not white: a code for the picture, and
 * one for all that it covers, whatever its colours are. The two are right for white, and for the mean code of the picture.
 */
function partsOfTints(mean, light, dark) {
  const all = toCode(light);
  if (dark === 0 || mean > .99) return [all, 0];
  const own = Math.min(.9, mean), share = toLight(own), wanted = toCode(share * light + (1 - share) * dark);
  if (light <= dark) return [0, wanted];
  const cover = Math.max(0, (wanted - own * all) / (1 - own));
  return [all - cover, cover];
}

/** What `make` gives for an object and a key, once. */
function once(all, object, key, make) {
  let made = all.get(object);
  if (made === undefined) all.set(object, made = new Map());
  if (!made.has(key)) made.set(key, make());
  return made.get(key);
}
const pictures = new WeakMap(), meshes = new WeakMap(), halves = new WeakMap();
/** A part of a picture, or of what it covers as if it were white, as one of the two, over black, since nothing is seen through light. */
function pictureOf(image, {x, y, width, height}, which, isCover) {
  return once(pictures, image, [which, isCover, x, y, width, height].join(), () => {
    const from = dotsOf(image), pixels = new Uint8Array(4 * width * height), codes = dots[which];
    for (let row = 0, to = 0; row < height; row++) {
      for (let i = 4 * ((y + row) * image.width + x), end = i + 4 * width; i < end; i += 4, to += 4) {
        const alpha = from[i + 3];
        if (alpha === 0) continue;
        for (let j = 0; j < 3; j++) pixels[to + j] = codes[(isCover ? 255 : from[i + j]) * alpha >> 4];
        pixels[to + 3] = 255;
      }
    }
    return createImageData2D({width, height, pixels});
  });
}
/**
 * The two parts of a mesh with two tints at its corners, for a picture of these codes, and the greatest codes with which
 * the first one adds the picture. One of which nothing is seen is undefined.
 */
function halvesOf(mesh, codes) {
  return once(halves, mesh, codes.join(), () => {
    const {lightColors:lights, darkColors:darks, vertexCount} = mesh, made = [0, 1].map(() => Float32Array.from(lights)), most = [NONE, NONE].map(codes => [...codes]);
    for (let i = 0; i < vertexCount; i++) for (let j = 0; j < 3; j++) {
      partsOfTints(codes[j], lights[4 * i + j], darks[3 * i + j]).forEach((code, half) => {
        made[half][4 * i + j] = toLight(code);
        most[half][j] = Math.max(most[half][j], code * lights[4 * i + 3]);
      });
    }
    return {most:most[0], shapes:made.map((lightColors, half) => most[half].some(code => code > 0) ? {...mesh, darkColors:undefined, lightColors} : undefined)};
  });
}
/** A mesh whose corners add the light of one of the two. */
function meshOf(mesh, which) {
  if (mesh.lightColors.every(value => value === 1)) return mesh;
  return once(meshes, mesh, which, () => {
    const cut = finer(mesh), {lightColors:colors} = cut, lightColors = new Float32Array(colors.length).fill(1);
    for (let i = 0; i < colors.length; i++) if (i % 4 < 3) {
      const code = at(CODES, colors[i]) * colors[i - i % 4 + 3];
      lightColors[i] = which === 0 ? at(LIGHTS, code) : code;
    }
    return {...cut, lightColors};
  });
}

// How far apart the opacities of two corners may be, and the way in units along which a change is seen as it goes. Over
// a shorter one, as at the soft edge of a shape, only its two ends are.
const APART = .125, SEEN = 4;
const edge = (a, b) => Math.min(a, b) * 2 ** 26 + Math.max(a, b);
/**
 * A mesh with more corners between those whose opacities are `far` apart. A player draws a line between two corners, and
 * what looks there as it does in a page is a curve. An edge is cut the same way in both triangles that have it.
 */
export function finer(mesh, far = APART) {
  const {uvs, lightColors, darkColors, indices} = mesh, p = wideOf(mesh.positions), opacities = wideOf(lightColors);
  // For each triangle whether its opacities are alike, or far apart along a way that is too short to be seen, or along one that is.
  const kinds = new Uint8Array(indices.length / 3);
  /** Whether a change along the side between two corners is not seen. No way along the change itself is longer than that. */
  const isShort = (a, b) => (p[2 * a] - p[2 * b]) ** 2 + (p[2 * a + 1] - p[2 * b + 1]) ** 2 < .99 * SEEN ** 2;
  let isCut = false;
  for (let i = 0, at = 0; i < indices.length; i += 3, at++) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2], from = opacities[4 * a + 3];
    const u = opacities[4 * b + 3] - from, v = opacities[4 * c + 3] - from;
    if (u === 0 && v === 0) continue;
    const change = Math.max(Math.abs(u), Math.abs(v), Math.abs(u - v));
    if (change <= far) continue;
    kinds[at] = 1;
    if ((change === Math.abs(v) && isShort(a, c)) || (change === Math.abs(u) && isShort(a, b)) || (change === Math.abs(u - v) && isShort(b, c))) continue;
    const x = p[2 * b] - p[2 * a], y = p[2 * b + 1] - p[2 * a + 1], s = p[2 * c] - p[2 * a], t = p[2 * c + 1] - p[2 * a + 1];
    if (change * Math.abs(x * t - s * y) >= SEEN * Math.hypot(u * t - v * y, v * x - u * s)) [kinds[at], isCut] = [2, true];
  }
  if (!isCut) return mesh;
  const soft = [], seen = [];
  kinds.forEach((kind, i) => { if (kind > 0) (kind === 1 ? soft : seen).push(3 * i); });
  // What lies along a change that is seen is cut with it, also where a soft edge begins there.
  const whole = new Set();
  for (const i of soft) for (let j = 0; j < 3; j++) whole.add(edge(indices[i + j], indices[i + (j + 1) % 3]));
  for (const i of seen) for (let j = 0; j < 3; j++) whole.delete(edge(indices[i + j], indices[i + (j + 1) % 3]));
  const lanes = [[p, 2], [uvs, 2], [lightColors, 4], ...(darkColors ? [[darkColors, 3]] : [])].map(([from, count]) => ({all:[...from], count}));
  const light = lanes[2].all, middles = new Map(), order = [];
  const apart = (a, b) => whole.has(edge(a, b)) ? 0 : Math.abs(light[4 * a + 3] - light[4 * b + 3]);
  let vertexCount = mesh.vertexCount;
  function middle(a, b) {
    const key = edge(a, b);
    if (!middles.has(key)) {
      for (const {all, count} of lanes) for (let i = 0; i < count; i++) all.push((all[a * count + i] + all[b * count + i]) / 2);
      middles.set(key, vertexCount++);
    }
    return middles.get(key);
  }
  function cut(a, b, c, isSoft) {
    const most = Math.max(apart(a, b), apart(b, c), apart(c, a));
    if (most <= far) order.push(a, b, c);
    else if (apart(a, b) < most) cut(b, c, a, isSoft);
    else {
      const between = middle(a, b);
      // Nothing is cut across a soft edge. Two of its corners are always far apart, so that would never end.
      if (isSoft) whole.add(edge(between, c));
      cut(a, between, c, isSoft);
      cut(between, b, c, isSoft);
    }
  }
  const softOnes = new Set(soft);
  for (let i = 0; i < indices.length; i += 3) cut(indices[i], indices[i + 1], indices[i + 2], softOnes.has(i));
  const [positions, textures, lights, darks] = lanes.map(({all}) => Float32Array.from(all));
  return {...mesh, vertexCount, indexCount:order.length, triangleCount:order.length / 3, positions, uvs:textures, lightColors:lights,
    ...(darks && {darkColors:darks}), indices:Uint32Array.from(order)};
}

const STAGE = Object.freeze({a:1, b:0, c:0, d:1, tx:0, ty:0});
/** These clips, and a box of the stage. */
const within = (clips, {left, top, right, bottom}) => [...clips, {matrix:STAGE, rect:{x:left, y:top, width:right - left, height:bottom - top}}];

/**
 * Makes the light that a frame adds look in a player as it does in a page that mixes colours by their codes. `underOf`
 * tells which ground a page shows under a draw: `{codes}`, with `{solid, open}` for one that is partly over nothing.
 */
export function wingGlow() {
  // A command that stays the same from frame to frame is given again, so the encoder keeps what it made of it.
  const made = new WeakMap();
  let last, result, hasRoom = true;
  function glow(frame, underOf) {
    if (frame === last) return result;
    last = result = frame;
    const adds = ({materialIndex}) => materialIndex !== undefined && ADDS[frame.materials[materialIndex].blend] !== undefined;
    const final = hasRoom && frame.outputAlpha === 'opaque' && frame.materials.some(({blend}) => ADDS[blend] !== undefined)
      ? frame.commands.findLastIndex(adds) : -1;
    if (final < 0) return frame;
    const next = {...frame, commands:[]}, places = new Map();
    /** Where an entry is in a table of this frame. What was not captured with the frame is put at the end. */
    function place(table, key, entry) {
      if (!places.has(key)) {
        if (next[table] === frame[table]) next[table] = [...frame[table]];
        places.set(key, next[table].push(entry) - 1);
      }
      return places.get(key);
    }
    /** One of the draws that a glow becomes, with this tint. */
    function drawn(command, index, material, light, look) {
      const all = made.get(command) ?? [], kept = all[index];
      made.set(command, all);
      const same = kept !== undefined && kept.source === material && kept.material.light.every((value, channel) => value === light[channel]);
      const tinted = same ? kept.material : Object.freeze({...material, blend:'add-accumulate', light:Object.freeze(light), dark:NONE});
      look = {...look, opacity:1, materialIndex:place('materials', tinted, tinted)};
      if (!same || Object.keys(look).some(key => kept.command[key] !== look[key]))
        all[index] = {source:material, material:tinted, command:{...command, ...look}};
      return all[index].command;
    }
    // The second pictures of glows that follow each other come after the first ones, so that draws of one picture stay together.
    let second = [];
    frame.commands.forEach((command, i) => {
      const {kind, opacity, materialIndex, regionIndex, geometryIndex} = command, material = frame.materials[materialIndex];
      const part = kind === 'barrier' ? undefined : ADDS[material.blend];
      if (part === undefined || i > final || command.shader !== undefined) {
        next.commands.push(...second, command);
        second = [];
        return;
      }
      const {samplingDomain, light, dark} = material, region = frame.regions[regionIndex], page = frame.pages[region?.pageIndex];
      const box = samplingDomain === 'page' ? {x:0, y:0, width:page?.source.width, height:page?.source.height} : region?.packed;
      const isPicture = region !== undefined && page.builtin === undefined, isTinted = colors => colors?.some(value => value !== 0);
      const {codes:shown, solid, open} = underOf(command);
      if (opacity === 0 || (open !== undefined && solid === undefined) || (isTinted(dark) && !(isPicture && kind === 'image')) ||
          (isPicture && (!isImageData2D(page.source) || box.width * box.height > LARGEST))) {
        next.commands.push(command);
        return;
      }
      // Where the group of an effect has nothing under a glow yet, it covers like any picture.
      open?.forEach(box => next.commands.push({...command, clips:within(command.clips, box)}));
      const mesh = frame.geometries[geometryIndex], ground = shown.map(code => Math.min(BRIGHTEST, code));
      const clips = open === undefined ? command.clips : within(command.clips, solid);
      const opacitiesOf = tones => ground.map((under, channel) => opacity * light[3] * tones[channel] * part(under));
      let codes = light.slice(0, 3).map(toCode), covers = NONE, shapes = [mesh], over = ground;
      if (isPicture && isTinted(kind === 'mesh' ? mesh.darkColors : dark)) {
        const own = colourOf(page.source, kind === 'mesh' ? shownBy(mesh, region.packed) : region.packed);
        let most;
        if (kind === 'mesh') {
          ({shapes, most} = halvesOf(mesh, own));
          covers = codes;
        } else {
          [codes, covers] = [0, 1].map(half => own.map((mean, channel) => partsOfTints(mean, light[channel], dark[channel])[half]));
          most = codes;
        }
        // What is added to all that is covered comes over the picture, which has added something between none and all of it.
        over = opacitiesOf(most).map((opacity, channel) => Math.min(BRIGHTEST, ground[channel] + opacity * own[channel] / 2));
      }
      if (kind === 'rect') {
        const {fillColor, fillAlpha} = command, code = channel => (fillColor >>> 16 - 8 * channel & 255) / 255 * fillAlpha, opacities = opacitiesOf(codes);
        const color = ground.reduce((sum, under, channel) => sum << 8 | Math.round(255 * toCode(lightAdded(code(channel) * opacities[channel], under))), 0);
        next.commands.push(drawn(command, 0, material, [1, 1, 1, 1], {clips, fillColor:color, fillAlpha:1}));
        return;
      }
      let index = 0;
      [codes, covers].forEach((tones, half) => {
        const shape = shapes[half], shares = opacitiesOf(tones).map((opacity, channel) => partsOf(opacity, (half === 0 ? ground : over)[channel]));
        if (kind === 'mesh' && shape === undefined) return;
        for (const which of [0, 1]) {
          const tints = shares.map(share => share[which]), most = Math.max(...tints);
          if (most < FAINT) continue;
          const look = {clips, regionIndex};
          if (isPicture) {
            const picture = pictureOf(page.source, box, which, half === 1), pageIndex = place('pages', picture, {source:picture});
            look.regionIndex = place('regions', [regionIndex, which, half, samplingDomain].join(),
              {...region, pageIndex, ...(samplingDomain !== 'page' && {packed:{x:0, y:0, width:box.width, height:box.height}})});
          }
          if (kind === 'mesh') {
            const lit = meshOf(shape, which);
            look.geometryIndex = lit === mesh ? geometryIndex : place('geometries', lit, lit);
          }
          // A tint goes up to all of a picture. More of it is drawn twice.
          const times = Math.ceil(most);
          for (let i = 0; i < times; i++) (which === 0 ? next.commands : second).push(
            drawn(command, index++, material, [...tints.map(tint => tint / times), 1], look));
        }
      });
    });
    next.commands.push(...second);
    return result = next;
  }
  /**
   * Adds the light of the last frame as it is, and of every other where there is no room for its pictures. Tells whether
   * a frame that was refused with this code holds less without.
   */
  glow.leave = code => {
    if (result === last || (code !== 'FRAME_IMAGE_BUDGET' && code !== 'FRAME_BUDGET_EXCEEDED')) return false;
    if (code === 'FRAME_IMAGE_BUDGET') hasRoom = false;
    result = last;
    return true;
  };
  return glow;
}
