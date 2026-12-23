// SPDX-License-Identifier: Apache-2.0
// Light that is added. A page that mixes colours by their codes adds the code of a glow to the code that is there, and
// a player adds light to light. So a glow that fades out softly over a dark ground in a page is a wide haze in a
// player, and one over a bright ground is fainter there. Which light does what a page does depends on the ground. So
// a glow gets a picture of the light that does it on a ground much like the one under it, and what is left between the
// two is made up by a tint.
import {createImageData2D, isImageData2D} from '@egret/engine';
import {dotsOf, groundOf, strengthOf} from './wing-ground.mjs';

export const toLight = code => code <= .04045 ? code / 12.92 : ((code + .055) / 1.055) ** 2.4;
export const toCode = light => light <= .0031308 ? 12.92 * light : 1.055 * light ** (1 / 2.4) - .055;

const add = (code, ground) => Math.min(1, toLight(ground + code) - toLight(ground));
const ADDED = {'add-accumulate':add, 'add-preserve':add,
  screen:(code, ground) => (toLight(ground + code * (1 - ground)) - toLight(ground)) / (1 - toLight(ground))};
/** The light that a player adds for a code that a page adds over a ground of a code, all from 0 to 1. */
export const lightAdded = (blend, code, ground) => ADDED[blend](code, ground);

// The grounds for which pictures are made. A brighter one is as good as the last: there a page has no more to add.
const GROUNDS = [0, .15, .3, .5, .75], BRIGHTEST = GROUNDS.at(-1);
// A larger picture is added as it is, as told in dots.
const LARGEST = 1024 * 1024;
const tables = new Map();
/** The same function in steps, for what has many colours. `dots` takes the product of a colour and its alpha, over 16. */
function tablesOf(blend, ground) {
  const key = [blend, ground].join();
  let made = tables.get(key);
  if (made === undefined) {
    const steps = (count, valueOf) => Float32Array.from({length:count + 1}, (_, i) => valueOf(i / count));
    const added = code => ADDED[blend](code, ground), part = code => added(code / 2) / added(.5);
    const dots = Uint8Array.from(steps(255 * 255 >> 4, value => 255 * toCode(added(value))), Math.round);
    // What is left of the light when a page adds a part of its code, and a part of a colour.
    tables.set(key, made = {dots, code:steps(1023, toCode), light:steps(1023, added), part:steps(1023, part), tint:steps(1023, value => part(toCode(value)))});
  }
  return made;
}
const at = (table, value) => table[Math.round(value * 1023)];

/** What `make` gives for an object and a key, once. */
function once(all, object, key, make) {
  let made = all.get(object);
  if (made === undefined) all.set(object, made = new Map());
  if (!made.has(key)) made.set(key, make());
  return made.get(key);
}

const pictures = new WeakMap(), meshes = new WeakMap();
/** A part of a picture with the light that it adds over black, since nothing is seen through light. */
function pictureOf(image, {x, y, width, height}, blend, ground) {
  return once(pictures, image, [blend, ground, x, y, width, height].join(), () => {
    const from = dotsOf(image), pixels = new Uint8Array(4 * width * height), {dots} = tablesOf(blend, ground);
    for (let row = 0, to = 0; row < height; row++) {
      for (let i = 4 * ((y + row) * image.width + x), end = i + 4 * width; i < end; i += 4, to += 4) {
        const alpha = from[i + 3];
        if (alpha === 0) continue;
        pixels[to] = dots[from[i] * alpha >> 4];
        pixels[to + 1] = dots[from[i + 1] * alpha >> 4];
        pixels[to + 2] = dots[from[i + 2] * alpha >> 4];
        pixels[to + 3] = 255;
      }
    }
    return createImageData2D({width, height, pixels});
  });
}
/** A mesh whose corners tell how much light of a picture they add. */
function tintedMesh(mesh, blend, ground) {
  const {lightColors:colors} = mesh;
  if (colors.every(value => value === 1)) return mesh;
  return once(meshes, mesh, [blend, ground].join(), () => {
    const {tint, part} = tablesOf(blend, ground);
    return {...mesh, lightColors:Float32Array.from(colors, (value, i) => at(i % 4 === 3 ? part : tint, value))};
  });
}
/** A mesh whose corners tell how much light their own colours add, and how much of each code that is, as `strengthOf`. */
function plainMesh(mesh, blend, ground) {
  return once(meshes, mesh, ['plain', blend, ground].join(), () => {
    const {lightColors:colors} = mesh, lightColors = new Float32Array(colors.length).fill(1), {code, light} = tablesOf(blend, ground);
    const sum = [0, 0, 0], squares = [0, 0, 0];
    for (let i = 0; i < colors.length; i++) {
      const channel = i % 4;
      if (channel === 3) continue;
      const added = at(code, colors[i]) * colors[i - channel + 3];
      lightColors[i] = at(light, added);
      sum[channel] += added;
      squares[channel] += added ** 2;
    }
    return {mesh:{...mesh, lightColors}, strength:squares.map((value, i) => value / sum[i])};
  });
}

/**
 * Makes the light that a frame adds look in a player as it does in a page that mixes colours by their codes. `authored`
 * is the frame before anything else was done to it for the same end: it has the ground as a page shows it.
 */
export function wingGlow() {
  // A command that stays the same from frame to frame is given again, so the encoder keeps what it made of it.
  const made = new WeakMap();
  let last, result, hasRoom = true;
  function glow(frame, authored = frame) {
    if (frame === last) return result;
    last = result = frame;
    const adds = ({materialIndex}) => materialIndex !== undefined && ADDED[frame.materials[materialIndex].blend] !== undefined;
    const final = hasRoom && frame.outputAlpha === 'opaque' && frame.materials.some(({blend}) => ADDED[blend] !== undefined)
      ? frame.commands.findLastIndex(adds) : -1;
    if (final < 0) return frame;
    const next = {...frame}, places = new Map(), stage = groundOf(authored, toCode);
    /** Where an entry is in a table of this frame. What was not captured with the frame is put at the end. */
    function place(table, key, entry) {
      if (!places.has(key)) {
        if (next[table] === frame[table]) next[table] = [...frame[table]];
        places.set(key, next[table].push(entry) - 1);
      }
      return places.get(key);
    }
    let groups = 0;
    next.commands = frame.commands.map((command, i) => {
      if (i > final) return command;
      const {kind, reason, opacity, materialIndex, regionIndex, geometryIndex} = command;
      if (kind === 'barrier') {
        groups += (reason === 'effect-enter') - (reason === 'effect-exit');
        return command;
      }
      const material = frame.materials[materialIndex], {blend, samplingDomain, dark} = material;
      if (blend === 'normal') stage.cover(authored.commands[i]);
      // In the group of an effect there is nothing under a glow yet. It covers like any picture.
      if (groups > 0 || opacity === 0 || ADDED[blend] === undefined || dark.some(value => value !== 0)) return command;
      const ground = stage.under(command).map(code => Math.min(BRIGHTEST, code)), brightest = Math.max(...ground);
      const like = GROUNDS.find(code => code >= brightest - .01), {tint, part} = tablesOf(blend, like);
      const look = {opacity:1};
      let {light} = material, mesh, strength;
      if (kind === 'rect') {
        const {fillColor, fillAlpha} = command;
        look.fillAlpha = 1;
        look.fillColor = [16, 8, 0].reduce((sum, shift, channel) => sum +
          (Math.round(255 * toCode(ADDED[blend]((fillColor >>> shift & 255) / 255 * fillAlpha * opacity, ground[channel]))) << shift), 0);
      } else {
        const region = frame.regions[regionIndex], {source, builtin} = frame.pages[region.pageIndex];
        if (builtin === undefined) {
          if (!isImageData2D(source)) return command;
          const isWhole = samplingDomain === 'page', box = isWhole ? {x:0, y:0, width:source.width, height:source.height} : region.packed;
          if (box.width * box.height > LARGEST) return command;
          const picture = pictureOf(source, box, blend, like), pageIndex = place('pages', picture, {source:picture});
          look.regionIndex = place('regions', [regionIndex, blend, like, isWhole].join(),
            {...region, pageIndex, ...(!isWhole && {packed:{x:0, y:0, width:box.width, height:box.height}})});
          strength = strengthOf(source, box);
        }
        if (kind === 'mesh') {
          const authoredMesh = frame.geometries[geometryIndex];
          if (builtin === undefined) mesh = tintedMesh(authoredMesh, blend, like);
          else ({mesh, strength} = plainMesh(authoredMesh, blend, like));
          if (mesh !== authoredMesh) look.geometryIndex = place('geometries', mesh, mesh);
        }
        light = light.map((value, channel) => {
          if (channel === 3) return at(part, value);
          // Of a code that it does not add, nothing is to be made up.
          const code = strength[channel] || .5;
          return at(tint, value) * Math.min(1, ADDED[blend](code * opacity, ground[channel]) / ADDED[blend](code, like));
        });
      }
      let kept = made.get(command);
      const same = kept !== undefined && kept.source === material && kept.material.light.every((value, channel) => value === light[channel]);
      const tinted = same ? kept.material : light === material.light ? material : Object.freeze({...material, light:Object.freeze(light)});
      look.materialIndex = tinted === material ? materialIndex : place('materials', tinted, tinted);
      if (!same || kept.mesh !== mesh || Object.keys(look).some(key => kept.command[key] !== look[key]))
        made.set(command, kept = {source:material, material:tinted, mesh, command:{...command, ...look}});
      return kept.command;
    });
    return result = next;
  }
  /** From now on a glow is added as it is. Tells whether that needs fewer pictures than before. */
  glow.leave = () => {
    const had = hasRoom;
    hasRoom = false;
    last = undefined;
    return had;
  };
  return glow;
}
