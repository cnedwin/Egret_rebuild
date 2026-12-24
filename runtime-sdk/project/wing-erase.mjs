// SPDX-License-Identifier: Apache-2.0
// What erases from the group of an effect. A page takes a part of what the group covers away, and lays the rest over the
// stage by the codes of its colours. A player does both with light, and what covers a part has another opacity there, so
// what erases a part takes away as much as leaves of that opacity the one that the rest has. Under the soft edge of a
// hole in a dark veil a player would go from dark to bright in fewer dots than a page otherwise.
import {createImageData2D, isImageData2D} from '@egret/engine';
import {finer, opacityInLight} from './wing-glow.mjs';
import {dotsOf, outlineOf} from './wing-ground.mjs';

/** How far a command goes into a group, or out of one. */
export const depthOf = ({reason}) => reason === 'effect-enter' ? 1 : reason === 'effect-exit' ? -1 : 0;
/**
 * How many commands there are up to the last one that erases from the stage itself. Over a world a player has all of them
 * in a group of their own, as the picture that it draws the stage into has the world already.
 */
export function erasedFrom(commands, materials) {
  let depth = 0, end = 0;
  commands.forEach((command, i) => {
    depth += depthOf(command);
    if (depth === 0 && command.kind !== 'barrier' && materials[command.materialIndex].blend === 'erase') end = i + 1;
  });
  return end;
}
/** The part that a player takes away, for a page that takes this part of a colour that covers so much of what is `under` it. */
export function erasedInLight(mean, cover, part, under) {
  const all = opacityInLight(mean, cover, under);
  return all > 0 ? Math.max(0, Math.min(1, 1 - opacityInLight(mean, cover * (1 - part), under) / all)) : part;
}

// How far apart the opacities of two corners may be, how finely a mesh is looked at for which of its parts are over
// which, and how many parts there may be for that.
const FAR = .25, GRID = 24, PARTS = 128;
/** The triangles of a mesh in parts that have no corner in common, in the order in which they are drawn. */
function partsOf({indices, vertexCount}) {
  const next = Uint32Array.from({length:vertexCount}, (_, i) => i), parts = new Map();
  const partOf = i => {
    while (next[i] !== i) i = next[i] = next[next[i]];
    return i;
  };
  for (let i = 0; i < indices.length; i += 3) for (let j = 1; j < 3; j++) next[partOf(indices[i + j])] = partOf(indices[i]);
  for (let i = 0; i < indices.length; i += 3) {
    const part = partOf(indices[i]);
    if (!parts.has(part)) parts.set(part, []);
    parts.get(part).push(indices[i], indices[i + 1], indices[i + 2]);
  }
  return [...parts.values()];
}
/**
 * A mesh that erases with the opacities at its corners for a colour that covers so much of what is `under` it. Where a
 * part of it is over another one, it takes away from what that one has left.
 */
function holeOf(mesh, mean, cover, under) {
  const cut = finer(mesh, FAR), {positions:p, lightColors} = cut, parts = partsOf(cut), colors = Float32Array.from(lightColors);
  const {x, y, width, height} = outlineOf(cut), left = new Float32Array(GRID * GRID).fill(1);
  const cornerOf = i => ({x:(p[2 * i] - x) / width * GRID - .5, y:(p[2 * i + 1] - y) / height * GRID - .47, part:lightColors[4 * i + 3]});
  for (const order of parts) {
    const places = [], taken = [];
    let largest = 0, middle = 0;
    if (parts.length > 1 && parts.length <= PARTS) for (let i = 0; i < order.length; i += 3) {
      const [a, b, c] = [cornerOf(order[i]), cornerOf(order[i + 1]), cornerOf(order[i + 2])];
      const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
      if (Math.abs(area) <= 0) continue;
      const within = value => Math.max(0, Math.min(GRID - 1, value));
      if (Math.abs(area) > largest) [largest, middle] = [Math.abs(area), GRID * within(Math.round((a.y + b.y + c.y) / 3)) + within(Math.round((a.x + b.x + c.x) / 3))];
      const right = within(Math.floor(Math.max(a.x, b.x, c.x))), bottom = within(Math.floor(Math.max(a.y, b.y, c.y)));
      for (let row = within(Math.ceil(Math.min(a.y, b.y, c.y))); row <= bottom; row++) for (let column = within(Math.ceil(Math.min(a.x, b.x, c.x))); column <= right; column++) {
        const u = ((b.x - column) * (c.y - row) - (c.x - column) * (b.y - row)) / area;
        const v = ((c.x - column) * (a.y - row) - (a.x - column) * (c.y - row)) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        places.push(GRID * row + column);
        taken.push(u * a.part + v * b.part + (1 - u - v) * c.part);
      }
    }
    // Most of it is over one other part, or over none.
    const over = (places.length > 0 ? places : [middle]).map(place => left[place]).sort((a, b) => a - b), rest = over[over.length >> 1];
    for (const corner of new Set(order)) colors[4 * corner + 3] = erasedInLight(mean, cover * rest, lightColors[4 * corner + 3], under);
    places.forEach((place, i) => { left[place] *= 1 - taken[i]; });
  }
  return {...cut, lightColors:colors};
}

const soft = new WeakMap();
/** Whether a mesh takes away less than all at one of its corners. */
function isSoft(mesh) {
  if (!soft.has(mesh)) soft.set(mesh, mesh.lightColors.some((value, i) => i % 4 === 3 && value !== 1));
  return soft.get(mesh);
}

// A larger picture erases as it is, as told in dots.
const LARGEST = 1024 * 1024;
const wipes = new WeakSet();
/** Whether a picture was made here. Its dots have the opacity for a player already. */
export const isWipe = image => wipes.has(image);
/** A part of a picture whose dots take away in a player what they do in a page. Only their opacity counts. */
function wipeOf(image, {x, y, width, height}, mean, cover, under) {
  const from = dotsOf(image), pixels = new Uint8Array(4 * width * height);
  const parts = Uint8Array.from({length:256}, (_, part) => Math.round(255 * erasedInLight(mean, cover, part / 255, under)));
  for (let row = 0, to = 3; row < height; row++)
    for (let i = 4 * ((y + row) * image.width + x) + 3, end = i + 4 * width; i < end; i += 4, to += 4) pixels[to] = parts[from[i]];
  const made = createImageData2D({width, height, pixels});
  wipes.add(made);
  return made;
}

// The steps in which it is told what an eraser is over, and larger ones for its pictures: from black to white, and from
// nothing to all. The largest are for the brightness of what is under its group too, which changes as a scene moves.
const STEPS = 32, GREYS = 8, COVERS = 4;
const rounded = (value, steps) => Math.round(value * steps) / steps;
/** What is not told is taken for a middle colour that covers all. */
const UNKNOWN = Object.freeze({codes:Object.freeze([.5, .5, .5]), cover:1});
/** What `make` gives for an object and a key. Only the last few keys are remembered, since what is erased from may change all the time. */
function once(all, object, key, make) {
  let kept = all.get(object);
  if (kept === undefined) all.set(object, kept = new Map());
  if (!kept.has(key)) {
    if (kept.size === 8) kept.delete(kept.keys().next().value);
    kept.set(key, make());
  }
  return kept.get(key);
}

/**
 * Makes what a frame erases from its groups look in a player as in a page. `heldOf` tells what the group of a draw has
 * where that erases, and what is under it where that is known: `{codes, cover, under}`. A stage that is not opaque is a
 * group like the others. On one that is, what erases shows the background, and stays as it is here.
 */
export function wingErase() {
  // What a command became, given again as long as it is over the same, so that the encoder keeps what it made of it.
  const made = new WeakMap(), holes = new WeakMap(), pictures = new WeakMap();
  let last, result;
  /** The draw of a command that erases from what is `held`. `place` puts an entry in a table of the frame, once for a key. */
  function erased(frame, command, held, place) {
    const {kind, opacity, fillAlpha, regionIndex, geometryIndex, materialIndex} = command, material = frame.materials[materialIndex];
    const now = (held.codes[0] + held.codes[1] + held.codes[2]) / 3, step = 1 / STEPS;
    let kept = made.get(command);
    // What is at the edge of a step does not go to and fro.
    if (kept === undefined || Math.abs(now - kept.mean) > step || Math.abs(held.cover - kept.cover) > step ||
        (held.under === undefined) !== (kept.under === undefined) || Math.abs(held.under - kept.under) > step)
      made.set(command, kept = {mean:rounded(now, STEPS), cover:Math.max(step, rounded(held.cover, STEPS)), under:held.under && rounded(held.under, STEPS), next:command});
    // How much of what its corners or its dots take away a faint one does, the alpha of its material with it.
    const {mean, cover, under} = kept, {light:{3:alpha}} = material, faded = part => alpha === 0 ? 0 : Math.min(1, erasedInLight(mean, cover, part * alpha, under) / alpha);
    const look = {opacity:faded(kind === 'rect' ? opacity * fillAlpha : opacity), ...(kind === 'rect' && {fillAlpha:1})};
    if (kind === 'mesh' && isSoft(frame.geometries[geometryIndex])) {
      const mesh = frame.geometries[geometryIndex], hole = once(holes, mesh, [mean, cover, under].join(), () => holeOf(mesh, mean, cover, under));
      look.geometryIndex = place('geometries', hole, hole);
    }
    const region = frame.regions[regionIndex], page = frame.pages[region?.pageIndex];
    if (page !== undefined && page.builtin === undefined && isImageData2D(page.source)) {
      const {source} = page, isPage = material.samplingDomain === 'page', box = isPage ? {x:0, y:0, width:source.width, height:source.height} : region.packed;
      if (box.width * box.height <= LARGEST) {
        const grey = rounded(mean, GREYS), part = Math.max(1 / COVERS, rounded(cover, COVERS)), ground = under && rounded(under, COVERS);
        const wipe = once(pictures, source, [box.x, box.y, box.width, box.height, grey, part, ground].join(), () => ({source:wipeOf(source, box, grey, part, ground)}));
        const pageIndex = place('pages', wipe, wipe);
        look.regionIndex = place('regions', regionIndex + ' ' + pageIndex, {...region, pageIndex,
          ...(!isPage && {packed:{x:0, y:0, width:box.width, height:box.height}})});
      }
    }
    if (Object.keys(look).some(key => kept.next[key] !== look[key])) kept.next = {...command, ...look};
    return kept.next;
  }
  return (frame, heldOf) => {
    if (frame === last) return result;
    last = result = frame;
    if (!frame.materials.some(({blend}) => blend === 'erase')) return frame;
    const next = {...frame, commands:[...frame.commands]}, places = new Map();
    function place(table, key, entry) {
      if (!places.has(key)) {
        if (next[table] === frame[table]) next[table] = [...frame[table]];
        places.set(key, next[table].push(entry) - 1);
      }
      return places.get(key);
    }
    let groups = 0, held = UNKNOWN;
    frame.commands.forEach((command, i) => {
      const {kind, opacity, materialIndex} = command;
      if (kind === 'barrier') {
        groups += depthOf(command);
        held = UNKNOWN;
      } else if (opacity > 0 && command.shader === undefined && frame.materials[materialIndex].blend === 'erase' && (groups > 0 || frame.outputAlpha !== 'opaque')) {
        held = heldOf(command) ?? held;
        next.commands[i] = erased(frame, command, held, place);
      }
    });
    return result = next;
  };
}
