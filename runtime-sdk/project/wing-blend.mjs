// SPDX-License-Identifier: Apache-2.0
// A page mixes colours by their sRGB codes unless a game asks for linear light. A player mixes linear light. The two
// agree where something covers all of what is under it, or nothing. In between they do not: under a black veil of a
// half, a page keeps half of a colour's code, and a player nearly three quarters. So what covers a part gets the
// opacity here with which it looks in a player as it does in a page: nearly so over any background for a dark colour,
// and for others about as near as one opacity comes over all of them.
import {isImageData2D} from '@egret/engine';
import {LAST_PICTURE_PAGE} from './wing-assets.mjs';
import {finer, toCode, toLight, wingGlow} from './wing-glow.mjs';
import {brightnessOf} from './wing-ground.mjs';

/** The opacity in linear light of a colour whose three codes have this mean. A bright one has mostly dark under it. */
export function opacityInLight(mean, opacity) {
  const under = .6 - .3 * mean, from = toLight(under), to = toLight(mean);
  return Math.abs(to - from) < .001 ? opacity : (toLight(mean * opacity + under * (1 - opacity)) - from) / (to - from);
}

const meshes = new WeakMap();
/** A mesh of plain colours for linear light, with the opacity and the colour of the corner that covers most. */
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
    meshes.set(mesh, found = {mesh:copy === undefined ? mesh : {...cut, lightColors:copy}, most, main});
  }
  return found;
}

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
  // Pages of a world are mixed as light in a page too, and those of words are drawn by the player for its own mixing.
  if (page.slot > LAST_PICTURE_PAGE || page.worldColor === true || page.worldData === true) return page;
  let made = pages.get(page);
  if (made === undefined) pages.set(page, made = Object.freeze({...page, pixels:() => soften(page.pixels())}));
  return made;
}

/**
 * Makes the frames of a game look in a player as they do in a page that mixes colours by their codes. `pages` does so
 * for its pictures. Light that is added takes a player that draws tints, and more pictures and draws: `leave` does without
 * them in a frame that was refused, and tells whether there were any.
 */
export function wingBlend(hasTints) {
  // A command that stays the same from frame to frame is given again, so the encoder keeps what it made of it.
  const made = new WeakMap(), glow = hasTints ? wingGlow() : Object.assign(frame => frame, {leave:() => false});
  let last, result, lastPages, givenPages;
  function again(command, mesh, lookOf) {
    let kept = made.get(command);
    if (kept === undefined || kept.mesh !== mesh) made.set(command, kept = {mesh, next:{...command, ...lookOf()}});
    return kept.next;
  }
  function fill(frame) {
    if (frame === last) return result;
    last = frame;
    let {commands, geometries} = frame;
    frame.commands.forEach((command, i) => {
      const {kind, opacity, geometryIndex, regionIndex, materialIndex} = command;
      if (kind === 'barrier' || opacity === 0 || frame.materials[materialIndex].blend !== 'normal') return;
      let next = command;
      if (kind === 'rect') {
        const {fillColor, fillAlpha} = command;
        if (opacity * fillAlpha === 0 || opacity * fillAlpha === 1) return;
        const mean = ((fillColor >>> 16) + (fillColor >>> 8 & 255) + (fillColor & 255)) / 765;
        next = again(command, undefined, () => ({opacity:opacityInLight(mean, opacity * fillAlpha), fillAlpha:1}));
      } else {
        const {packed, pageIndex} = frame.regions[regionIndex], {source, builtin} = frame.pages[pageIndex];
        if (builtin === 'solid-white') {
          const shape = frame.geometries[geometryIndex], {mesh, most, main} = lit(shape);
          if (mesh !== shape) {
            if (geometries === frame.geometries) geometries = [...geometries];
            geometries[geometryIndex] = mesh;
          }
          if (opacity < 1 && most > 0)
            next = again(command, shape, () => ({opacity:opacityInLight(main, opacity * most) / opacityInLight(main, most)}));
        } else if (opacity < 1 && isImageData2D(source)) {
          const {light:[red, green, blue]} = frame.materials[materialIndex];
          next = again(command, source, () => ({opacity:opacityInLight(
            brightnessOf(source, packed) * toCode((red + green + blue) / 3), opacity)}));
        }
      }
      if (next === command) return;
      if (commands === frame.commands) commands = [...commands];
      commands[i] = next;
    });
    return result = commands === frame.commands && geometries === frame.geometries ? frame : {...frame, commands, geometries};
  }
  return Object.assign(frame => glow(fill(frame), frame), {leave:glow.leave, pages(all) {
    if (all !== lastPages) [lastPages, givenPages] = [all, Object.freeze(all.map(softened))];
    return givenPages;
  }});
}
