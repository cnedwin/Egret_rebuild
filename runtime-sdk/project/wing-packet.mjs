// SPDX-License-Identifier: Apache-2.0
// What the packet of a native player has room for. A page has no limit of bytes for the shapes of a frame, and a player
// has one: it gets all their corners in every frame. A frame that is larger is made smaller here in ways that nobody
// sees: without what is beside the stage, with colours told once for many corners, and with shapes painted into pages.
// Where all of that is not enough it goes without some of its shapes, as a game that shows nothing cannot be played.
import {boxOf, outlineOf} from './wing-ground.mjs';

// What a packet takes of a frame: draws, bytes of them, and different stacks of clips that are turned.
const DRAWS = 4096, TURNED = 128;
export const BYTES = 24 + DRAWS * 88;
// How large a frame is once shapes were painted for it, so that not every next one has to paint some more.
const ROOMY = .75 * BYTES;
// How many frames that fit follow the last one that did not until the shapes are given as they are again.
const REST = 120;

const sizes = new WeakMap();
/** The bytes of the corners of a mesh in the packet. It has their colours where one of them is not plain. */
export function cornersOf(mesh) {
  let bytes = sizes.get(mesh);
  if (bytes === undefined) {
    const {vertexCount, indexCount, lightColors, darkColors} = mesh;
    const corner = 16 + (lightColors.some(value => value !== 1) ? 16 : 0) + (darkColors?.some(value => value !== 0) ? 12 : 0);
    sizes.set(mesh, bytes = corner * vertexCount + 4 * indexCount);
  }
  return bytes;
}
const split = new WeakMap();
/**
 * A mesh in pieces that look the same and take fewer bytes, or undefined where there are none. Triangles that follow each
 * other in one colour have it once, in the material of their piece, and not at each of their corners.
 */
function piecesOf(mesh) {
  if (split.has(mesh)) return split.get(mesh);
  const {indices, positions, uvs, lightColors:light, darkColors} = mesh, runs = [];
  const alike = (a, b) => light[4*a] === light[4*b] && light[4*a+1] === light[4*b+1] && light[4*a+2] === light[4*b+2] && light[4*a+3] === light[4*b+3];
  const add = run => {
    const before = runs.at(-1);
    if (before === undefined || before.color !== undefined || run.color !== undefined) runs.push(run);
    else {
      before.order.push(...run.order);
      for (const corner of run.corners) before.corners.add(corner);
    }
  };
  let run;
  // A piece of its own costs a draw, which a few corners do not make up for.
  const end = () => { if (run) add(run.corners.size > 6 ? run : {...run, color:undefined}); };
  if (!darkColors?.some(value => value !== 0)) for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i], indices[i+1], indices[i+2]], color = alike(a, b) && alike(a, c) ? a : undefined;
    if (run === undefined || (color === undefined) !== (run.color === undefined) || (color !== undefined && !alike(color, run.color))) {
      end();
      run = {color, order:[], corners:new Set()};
    }
    run.order.push(a, b, c);
    run.corners.add(a).add(b).add(c);
  }
  end();
  const made = !runs.some(({color}) => color !== undefined) ? undefined : runs.map(({color, order, corners}) => {
    const kept = [...corners], place = new Map(kept.map((corner, i) => [corner, i]));
    const take = (from, count) => Float32Array.from({length:kept.length * count}, (_, i) => from[kept[Math.floor(i / count)] * count + i % count]);
    return {light:color === undefined ? undefined : [...light.slice(4*color, 4*color + 4)], mesh:{
      vertexCount:kept.length, indexCount:order.length, triangleCount:order.length / 3, positions:take(positions, 2), uvs:take(uvs, 2),
      lightColors:color === undefined ? take(light, 4) : new Float32Array(4 * kept.length).fill(1),
      indices:Uint32Array.from(order, corner => place.get(corner))}};
  });
  split.set(mesh, made);
  return made;
}
/** A frame with its meshes in such pieces. */
function tight(frame) {
  const materials = [...frame.materials], geometries = [...frame.geometries], commands = [], tints = new Map(), places = new Map();
  for (const command of frame.commands) {
    const found = command.kind === 'mesh' ? piecesOf(frame.geometries[command.geometryIndex]) : undefined;
    if (found === undefined) commands.push(command);
    else for (const {mesh, light} of found) {
      let {materialIndex} = command;
      if (light !== undefined) {
        const key = [materialIndex, ...light].join();
        if (!tints.has(key)) {
          const {[materialIndex]:material} = materials;
          tints.set(key, materials.push(Object.freeze({...material, light:Object.freeze(light.map((value, i) => value * material.light[i]))})) - 1);
        }
        materialIndex = tints.get(key);
      }
      if (!places.has(mesh)) places.set(mesh, geometries.push(mesh) - 1);
      commands.push({...command, materialIndex, geometryIndex:places.get(mesh)});
    }
  }
  return {...frame, materials, geometries, commands};
}
const isTurned = ({matrix:{a, b, c, d}}) => !(b === 0 && c === 0) && !(a === 0 && d === 0);
/** Tells the bytes that a draw of a frame takes in the packet, besides the stack of its turned clips. */
function costsOf({materials, geometries, regions}) {
  const tints = materials.map(({light, dark}) => light.some(value => value !== 1) || dark.some(value => value !== 0) ? 28 : 0);
  return ({kind, materialIndex, geometryIndex, regionIndex}) => {
    const region = regions[regionIndex];
    return tints[materialIndex] + (kind === 'mesh' ? 52 + cornersOf(geometries[geometryIndex]) : 68) +
      (region && (region.quarterTurn || region.trimX || region.trimY || region.logicalWidth !== region.packed.width ||
        region.logicalHeight !== region.packed.height) ? 20 : 0);
  };
}
/** What the packet needs for a frame: draws, bytes, and stacks of clips that are turned. */
export function sizeOf(frame) {
  const stacks = new Set(), costOf = costsOf(frame);
  let draws = 0, bytes = 32;
  for (const command of frame.commands) {
    const {kind, reason, clips} = command;
    if (kind === 'barrier') {
      if (reason === 'effect-enter') bytes += 188;
      continue;
    }
    draws++;
    bytes += costOf(command);
    if (clips.length === 0) continue;
    const turned = clips.filter(isTurned).length;
    if (turned === 0) continue;
    if (!stacks.has(clips)) bytes += 4 + 40 * turned;
    stacks.add(clips);
    bytes += 4;
  }
  return {draws, bytes, turned:stacks.size};
}
const fits = ({draws, bytes, turned}) => draws <= DRAWS && bytes <= BYTES && turned <= TURNED;

/** A frame without the draws that are beside its stage, or that their clips leave nothing of. */
function cropped(frame) {
  const {width, height, geometries} = frame, groups = [];
  let spreads = 0;
  const moves = ({use}) => frame.shaders[frame.shaderUses[use].shaderIndex].vertex;
  const commands = frame.commands.filter(({kind, reason, effect, matrix, rect, clips, geometryIndex, shader}) => {
    if (kind === 'barrier') {
      // What is beside the stage may still blur into it, or glow there.
      if (reason === 'effect-enter') {
        const isSpread = effect.blurRadius > 0 || effect.glow !== undefined || effect.shaders !== undefined;
        groups.push(isSpread);
        if (isSpread) spreads++;
      } else if (reason === 'effect-exit' && groups.pop()) spreads--;
      return true;
    }
    if (spreads > 0 || (shader !== undefined && moves(shader))) return true;
    const box = boxOf(matrix, kind === 'mesh' ? outlineOf(geometries[geometryIndex]) : rect);
    let left = Math.max(0, box.left), top = Math.max(0, box.top), right = Math.min(width, box.right), bottom = Math.min(height, box.bottom);
    for (const clip of clips) {
      const edge = boxOf(clip.matrix, clip.rect);
      left = Math.max(left, edge.left);
      top = Math.max(top, edge.top);
      right = Math.min(right, edge.right);
      bottom = Math.min(bottom, edge.bottom);
    }
    return left < right && top < bottom;
  });
  return commands.length === frame.commands.length ? frame : {...frame, commands};
}

/**
 * A frame with as many of its draws as there is room for, and how many it goes without: those of the stacks of turned
 * clips that the fewest draws have, then the smallest on the stage, and then the shapes with most corners, as the fewest
 * of these make room for all others. The same frame always goes without the same ones.
 */
function lighter(frame) {
  const left = new Set(), costOf = costsOf(frame), isKept = command => command.kind === 'barrier' || !left.has(command);
  const kept = () => ({...frame, commands:frame.commands.filter(isKept)}), draws = () => kept().commands.filter(({kind}) => kind !== 'barrier');
  if (sizeOf(frame).turned > TURNED) {
    const stacks = new Map();
    for (const command of draws()) if (command.clips.some(isTurned)) stacks.set(command.clips, [...stacks.get(command.clips) ?? [], command]);
    for (const [, all] of [...stacks].sort(([, a], [, b]) => b.length - a.length).slice(TURNED)) for (const command of all) left.add(command);
  }
  const areas = new Map(draws().map(command => {
    const {left, top, right, bottom} = boxOf(command.matrix, command.kind === 'mesh' ? outlineOf(frame.geometries[command.geometryIndex]) : command.rect);
    return [command, (right - left) * (bottom - top)];
  }));
  const bySize = (a, b) => areas.get(a) - areas.get(b), over = areas.size - DRAWS;
  if (over > 0) for (const command of [...areas.keys()].sort(bySize).slice(0, over)) left.add(command);
  let {bytes} = sizeOf(kept());
  if (bytes > BYTES) {
    const all = draws(), shapes = all.filter(({kind}) => kind === 'mesh').sort((a, b) => costOf(b) - costOf(a));
    // Only pictures that are tinted and cut out of others, thousands of them, are more than a packet without any shape.
    for (const command of [...shapes, ...all.filter(({kind}) => kind !== 'mesh').sort(bySize)]) {
      if (bytes <= BYTES) break;
      left.add(command);
      bytes -= costOf(command);
    }
  }
  return {frame:kept(), without:left.size};
}

/**
 * Makes frames fit in the packet. `bakes` paints shapes into pages, `hasTints` tells that the player draws tints, and
 * `onLess` is told how many draws a frame goes without, and what all of it would have taken. Gives nothing for a frame
 * that waits for the next one, which tells what of its shapes stays, and for one that is made with less now, as `leave`
 * tells. A frame that has nothing to show in its place cannot wait.
 */
export function wingPacket(bakes, hasTints, onLess) {
  /** A frame that fits: this one, or this one with its colours told once. */
  function made(frame) {
    if (fits(sizeOf(frame))) return frame;
    const cut = hasTints ? tight(frame) : frame;
    return cut !== frame && fits(sizeOf(cut)) ? cut : undefined;
  }
  let rest = 0, hasWaited = false;
  return (frame, canWait = true, leave = () => false) => {
    const whole = sizeOf(frame);
    if (!fits(whole)) rest = REST;
    else if (rest === 0 || --rest === 0) {
      bakes.clear();
      return frame;
    }
    bakes.look(frame);
    const seen = cropped(frame), shapes = bakes.shapesOf(seen, cornersOf, !canWait);
    bakes.refresh(shapes);
    const drawn = bakes.drawn(seen);
    let next = made(drawn);
    if (next === undefined && bakes.paint(shapes, sizeOf(drawn).bytes - ROOMY)) next = made(bakes.drawn(seen));
    if (next !== undefined) {
      hasWaited = false;
      return next;
    }
    // Where the frame after it was too large as well, no other one waits until one fits: a game goes on with less.
    if (canWait && shapes.isNew && !hasWaited) {
      hasWaited = true;
      return undefined;
    }
    // What makes draws look finer goes before any draw does.
    if (leave()) return undefined;
    // Some of its shapes may be pictures by now, though not enough of them.
    const shown = bakes.drawn(seen), less = lighter(hasTints ? tight(shown) : shown);
    onLess?.(less.without, whole);
    return less.frame;
  };
}
