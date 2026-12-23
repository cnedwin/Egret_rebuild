// SPDX-License-Identifier: Apache-2.0
// A page draws some 2D frames that the packet of a native player has no place for: pictures that repeat over a shape,
// pictures that the game made without the loader, and the filter of a browser's canvas. Here each becomes what the
// packet does hold and looks the same, so that the encoder stays strict and a game is written once.
import {EgretError, copyImageData2DPixels, createImageData2D} from '@egret/engine';

// What the player holds of pictures at once, in bytes.
const HELD = 64 * 1024 * 1024;
// A pattern that a shape shows more often than this is drawn from a page with many of it, of this size at most.
const COPIES = 32, PATTERN = 1024;
// The effects that it draws in a frame, and the clips around one of them.
const GROUPS = 8, CLIPS = 8;
// What its packet takes of a frame: draws, bytes of them, and different stacks of clips that are turned.
const DRAWS = 4096, BYTES = 24 + DRAWS * 88, TURNED = 128;
// What a frame holds too much of when the engine or the player refuses it, and what the engine takes of pictures.
const TOO_MUCH = {
  FRAME_IMAGE_BUDGET:'images than a frame may',
  FRAME_EFFECT_BUDGET:'effects than a frame may',
  FRAME_BUDGET_EXCEEDED:'shapes than a frame may (the cause tells which limit it was)'
};
const LIMITS = Object.freeze({pages:64, regions:4096, imageBytes:64 * 1024 * 1024});

/**
 * Along one side of a picture: which copies of it a stretch of texture coordinates touches, where a copy begins and
 * ends, and the place in the picture that a coordinate of a copy shows. Beyond an edge that is held, it is the edge.
 */
const ADDRESS = {
  'clamp-to-edge':{first:low => low < 0 ? -1 : 0, last:high => high > 1 ? 1 : 0,
    from:k => k < 0 ? -Infinity : k, to:k => k > 0 ? Infinity : k + 1, at:x => x},
  repeat:{first:Math.floor, last:high => Math.ceil(high) - 1, from:k => k, to:k => k + 1, at:(x, k) => x - k},
  'mirror-repeat':{first:Math.floor, last:high => Math.ceil(high) - 1, from:k => k, to:k => k + 1,
    at:(x, k) => k % 2 === 0 ? x - k : k + 1 - x}
};
const X = 0, U = 2, V = 3, LIGHT = 4, DARK = 8;
const within = value => Math.max(0, Math.min(1, value));

/** The part of a polygon on one side of an edge of its texture coordinates. */
function part(polygon, axis, edge, side) {
  const kept = [];
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length], before = side * (a[axis] - edge), after = side * (b[axis] - edge);
    if (before >= 0) kept.push(a);
    if (before * after < 0) kept.push(a.map((value, j) => value + (b[j] - value) * before / (before - after)));
  });
  return kept;
}

/** Cuts a mesh where one copy of its picture ends and the next begins, so that each piece shows one copy. */
function pieces({positions:p, uvs, lightColors:light, darkColors:dark, indices}, across, down) {
  const vertices = [], order = [];
  const vertex = i => [p[2*i], p[2*i+1], uvs[2*i], uvs[2*i+1], ...light.slice(4*i, 4*i+4), ...(dark ? dark.slice(3*i, 3*i+3) : [])];
  for (let i = 0; i < indices.length; i += 3) {
    const triangle = [vertex(indices[i]), vertex(indices[i+1]), vertex(indices[i+2])];
    const [u, v] = [U, V].map(axis => triangle.map(corner => corner[axis]));
    const right = Math.max(across.first(Math.min(...u)), across.last(Math.max(...u)));
    const bottom = Math.max(down.first(Math.min(...v)), down.last(Math.max(...v)));
    for (let k = across.first(Math.min(...u)); k <= right; k++) {
      const column = part(part(triangle, U, across.from(k), 1), U, across.to(k), -1);
      for (let l = down.first(Math.min(...v)); l <= bottom; l++) {
        const piece = part(part(column, V, down.from(l), 1), V, down.to(l), -1), first = vertices.length;
        if (piece.length < 3) continue;
        for (const corner of piece) {
          const placed = [...corner];
          placed[U] = within(across.at(corner[U], k));
          placed[V] = within(down.at(corner[V], l));
          vertices.push(placed);
        }
        for (let j = 2; j < piece.length; j++) order.push(first, first + j - 1, first + j);
      }
    }
  }
  const numbers = (from, count) => Float32Array.from({length:vertices.length * count}, (_, i) => vertices[Math.floor(i / count)][from + i % count]);
  return {vertexCount:vertices.length, indexCount:order.length, triangleCount:order.length / 3, positions:numbers(X, 2), uvs:numbers(U, 2),
    lightColors:numbers(LIGHT, 4), ...(dark && {darkColors:numbers(DARK, 3)}), indices:Uint32Array.from(order)};
}

// On a stage that is opaque, adding light with the alpha of it or without is one and the same, and what is erased from
// it is black.
const OPAQUE = {
  'add-preserve':() => ({blend:'add-accumulate'}),
  erase:({light}) => ({blend:'normal', light:Object.freeze([0, 0, 0, light[3]]), dark:Object.freeze([0, 0, 0])})
};
const plain = new WeakMap();
/** A material as the packet has it. What it says of the picture beyond its edges is done to the mesh instead. */
function packed(material) {
  const {filter, blend, addressU, addressV, mipmapFilter} = material;
  if (filter !== 'linear-srgb' && OPAQUE[blend] === undefined && addressU === 'clamp-to-edge' && addressV === addressU &&
      (mipmapFilter ?? 'none') === 'none') return material;
  let made = plain.get(material);
  if (made === undefined) {
    const smooth = filter === 'nearest' ? filter : 'linear';
    made = Object.freeze({...material, filter:smooth, minFilter:smooth, magFilter:smooth, mipmapFilter:'none',
      addressU:'clamp-to-edge', addressV:'clamp-to-edge', ...OPAQUE[blend]?.(material)});
    plain.set(material, made);
  }
  return made;
}

/** How much a picture loses without an effect: least without one that only sets its group apart, most without a mask. */
function weight({maskRect, colorMatrix, blurRadius, glow}) {
  return maskRect !== undefined ? 4 : colorMatrix !== undefined ? 3 : blurRadius > 0 ? 2 : glow !== undefined ? 1 : 0;
}
/**
 * The commands of a frame without the effects for which a player has no room, and undefined where there is room for all.
 * What they held is drawn as it is, inside the bounds of a mask.
 */
function roomFor(commands) {
  const groups = commands.filter(command => command.reason === 'effect-enter');
  if (groups.length <= GROUPS) return undefined;
  const least = [...groups].sort((a, b) => weight(a.effect) - weight(b.effect) || b.ordinal - a.ordinal);
  const out = new Set(least.slice(0, groups.length - GROUPS).map(group => group.boundaryId)), clips = [[]], kept = [];
  for (const command of commands) {
    const {reason, boundaryId, effect} = command, above = clips.at(-1), inside = list => above.length ? [...above, ...list].slice(-CLIPS) : list;
    if (reason === 'effect-enter') {
      const own = inside(effect.clips), left = out.has(boundaryId);
      clips.push(!left ? [] : effect.maskRect === undefined ? own : [...own, {matrix:effect.matrix, rect:effect.maskRect}]);
      if (!left) kept.push(own === effect.clips ? command : {...command, effect:{...effect, clips:own}});
    } else if (reason === 'effect-exit') {
      clips.pop();
      if (!out.has(boundaryId)) kept.push(command);
    } else kept.push(above.length && command.clips !== undefined ? {...command, clips:[...above, ...command.clips]} : command);
  }
  return kept;
}

const sizes = new WeakMap();
/** The bytes of the corners of a mesh in the packet. It has their colours where one of them is not plain. */
function cornersOf(mesh) {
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
/** What of a frame the packet has no room for, or undefined where all of it has. */
function excessOf({commands, materials, geometries, regions}) {
  const stacks = new Set(), tints = materials.map(({light, dark}) => light.some(value => value !== 1) || dark.some(value => value !== 0) ? 28 : 0);
  let draws = 0, bytes = 32;
  for (const {kind, reason, materialIndex, geometryIndex, regionIndex, clips} of commands) {
    if (kind === 'barrier') {
      if (reason === 'effect-enter') bytes += 188;
      continue;
    }
    const region = regions[regionIndex];
    draws++;
    bytes += tints[materialIndex] + (kind === 'mesh' ? 52 + cornersOf(geometries[geometryIndex]) : 68);
    if (region && (region.quarterTurn || region.trimX || region.trimY || region.logicalWidth !== region.packed.width ||
        region.logicalHeight !== region.packed.height)) bytes += 20;
    if (clips.length === 0) continue;
    const turned = clips.filter(({matrix:{a, b, c, d}}) => !(b === 0 && c === 0) && !(a === 0 && d === 0)).length;
    if (turned === 0) continue;
    if (!stacks.has(clips)) bytes += 4 + 40 * turned;
    stacks.add(clips);
    bytes += 4;
  }
  return draws > DRAWS || bytes > BYTES || stacks.size > TURNED ?
    `A native player takes ${DRAWS} draws of a frame, and ${BYTES} bytes of them. This one has ${draws}, and ${bytes} bytes` : undefined;
}
/** The frame as it is given to a player, or an error before anything of it is given. */
function measured(frame, isTintable) {
  let excess = excessOf(frame);
  if (excess !== undefined && isTintable) excess = excessOf(frame = tight(frame));
  if (excess !== undefined) throw new EgretError('FRAME_BUDGET_EXCEEDED', {cause:new RangeError(excess)});
  return frame;
}

/**
 * Makes frames that a native player can draw. `publish` puts an image in a page of the player, or gives nothing when
 * none is free, and `currentPages` tells what is there. `report` is told of what a player leaves out of a frame.
 */
export function wingFrames(services, {publish, currentPages, report}) {
  const own = new Map(), bounds = new WeakMap(), cuts = new WeakMap(), patterns = new WeakMap();
  let serial = 0, last, result, table, sources, bytes = 0;
  services.scope.use({dispose() {
    for (const {page} of own.values()) page.release();
    own.clear();
    last = result = table = sources = undefined;
  }});

  const sizeOf = ({width, height}) => 4 * width * height;
  function look() {
    const next = currentPages();
    if (next === table) return;
    table = next;
    sources = new Set(next.map(page => page.source));
    bytes = next.reduce((sum, page) => sum + sizeOf(page), 0);
  }
  const crowded = () => new EgretError('FRAME_IMAGE_BUDGET', {cause:new RangeError(
    'This frame shows more pictures than a native player holds: 64 MiB of them, in as many pages as it has. Load fewer at once, or smaller ones')});
  /** Gives the player the pictures of a frame that it does not have. Those not drawn for the longest time make room. */
  function supply(pages) {
    look();
    // A page of compressed blocks has no pixels to give. The encoder tells what to load instead.
    const wanted = pages.filter(({source, builtin}) => builtin === undefined && source !== undefined && (own.has(source) || !sources.has(source)))
      .map(page => page.source);
    let needed = bytes;
    for (const image of own.keys()) needed -= sizeOf(image);
    for (const image of new Set(wanted)) needed += sizeOf(image);
    // What the loaders gave stays, so this frame would have no room however much is taken away.
    if (needed > HELD) throw crowded();
    serial++;
    for (const image of wanted) if (own.has(image)) own.get(image).drawn = serial;
    for (const image of wanted) {
      if (own.has(image)) continue;
      let page;
      while ((page = bytes + sizeOf(image) <= HELD ? publish(image) : undefined) === undefined) {
        let oldest;
        for (const [other, entry] of own) if (entry.drawn < serial && !(own.get(oldest)?.drawn <= entry.drawn)) oldest = other;
        if (oldest === undefined) throw crowded();
        own.get(oldest).page.release();
        own.delete(oldest);
        look();
      }
      own.set(image, {page, drawn:serial});
      look();
    }
  }

  function boundsOf(mesh) {
    let found = bounds.get(mesh);
    if (found === undefined) {
      let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i < mesh.uvs.length; i += 2) {
        left = Math.min(left, mesh.uvs[i]);
        right = Math.max(right, mesh.uvs[i]);
        top = Math.min(top, mesh.uvs[i+1]);
        bottom = Math.max(bottom, mesh.uvs[i+1]);
      }
      bounds.set(mesh, found = {left, top, right, bottom});
    }
    return found;
  }
  /** A page with a part of an image on it many times. */
  function pattern(image, {x, y, width, height}, across, down) {
    const key = [x, y, width, height, across, down].join();
    if (!patterns.has(image)) patterns.set(image, new Map());
    const made = patterns.get(image);
    if (!made.has(key)) {
      const from = copyImageData2DPixels(image), line = 4 * width, stride = line * across, pixels = new Uint8Array(stride * height * down);
      for (let row = 0; row < height; row++) {
        const at = 4 * ((y + row) * image.width + x);
        for (let i = 0; i < across; i++) pixels.set(from.subarray(at, at + line), row * stride + i * line);
      }
      for (let i = 1; i < down; i++) pixels.copyWithin(i * height * stride, 0, height * stride);
      made.set(key, createImageData2D({width:width * across, height:height * down, pixels}));
    }
    return made.get(key);
  }
  /** What a mesh is drawn as when its picture ends before it does: pieces of it, and the page that they show. */
  function tiled(mesh, {addressU, addressV, samplingDomain}, region, image) {
    const {packed:rect, quarterTurn, trimX, trimY, logicalWidth, logicalHeight} = region, page = samplingDomain === 'page';
    const {x, y, width, height} = page ? {x:0, y:0, width:image.width, height:image.height} : rect;
    // Regions are told anew with every frame, so what a mesh was cut for is remembered by its values.
    const key = [addressU, addressV, x, y, width, height].join();
    const known = cuts.get(mesh);
    if (known?.image === image && known.key === key) return known;
    const {left, top, right, bottom} = boundsOf(mesh), wide = Math.ceil(right) - Math.floor(left), high = Math.ceil(bottom) - Math.floor(top);
    const made = {image, key, page:undefined, mesh};
    if (wide * high > COPIES && addressU === 'repeat' && addressV === 'repeat' && (page || (quarterTurn === 0 &&
        trimX === 0 && trimY === 0 && logicalWidth === width && logicalHeight === height))) {
      const across = Math.max(1, Math.min(wide, Math.floor(PATTERN / width))), down = Math.max(1, Math.min(high, Math.floor(PATTERN / height)));
      if (across * down > 1) {
        made.page = pattern(image, {x, y, width, height}, across, down);
        made.mesh = {...mesh, uvs:mesh.uvs.map((value, i) => value / (i % 2 === 0 ? across : down))};
      }
    }
    made.mesh = pieces(made.mesh, ADDRESS[addressU], ADDRESS[addressV]);
    cuts.set(mesh, made);
    return made;
  }

  function adapt(captured) {
    if (captured === last) return;
    let frame = captured;
    const fewer = roomFor(frame.commands);
    if (fewer !== undefined) {
      report('2d-effect-limit');
      frame = {...frame, commands:fewer};
    }
    let {materials, commands, geometries, regions, pages} = frame;
    frame.materials.forEach((material, i) => {
      const next = packed(material);
      if (next === material) return;
      if (materials === frame.materials) materials = [...materials];
      materials[i] = next;
    });
    let groups = 0;
    frame.commands.forEach((command, i) => {
      const material = frame.materials[command.materialIndex];
      let next = command;
      if (command.kind === 'barrier') groups += (command.reason === 'effect-enter') - (command.reason === 'effect-exit');
      else if (material.blend === 'erase' && (groups > 0 || frame.outputAlpha !== 'opaque')) {
        // It makes a hole in the group of an effect, or in what lies over a world. The packet has no such blend.
        report('2d-erase-not-drawn');
        next = undefined;
      } else if (command.kind === 'mesh') {
        const region = frame.regions[command.regionIndex], {source, builtin} = frame.pages[region.pageIndex], mesh = frame.geometries[command.geometryIndex];
        const {left, top, right, bottom} = builtin === undefined ? boundsOf(mesh) : {left:0, top:0, right:1, bottom:1};
        if (left < 0 || top < 0 || right > 1 || bottom > 1) {
          const made = tiled(mesh, material, region, source);
          if (geometries === frame.geometries) geometries = [...geometries];
          next = made.mesh.indexCount === 0 ? undefined : {...command, geometryIndex:geometries.push(made.mesh) - 1};
          if (next && made.page) {
            if (pages === frame.pages) [pages, regions] = [[...pages], [...regions]];
            const {width, height} = made.page;
            let pageIndex = pages.findIndex(page => page.source === made.page);
            if (pageIndex < 0) pageIndex = pages.push({source:made.page}) - 1;
            next.regionIndex = regions.push({pageIndex, packed:{x:0, y:0, width, height}, logicalWidth:width, logicalHeight:height,
              quarterTurn:0, trimX:0, trimY:0}) - 1;
          }
        }
      }
      if (next !== command && commands === frame.commands) commands = frame.commands.slice(0, i);
      if (next !== undefined && commands !== frame.commands) commands.push(next);
    });
    if (materials !== frame.materials || commands !== frame.commands) frame = {...frame, materials, commands, geometries, regions, pages};
    frame = measured(frame, services.sharedGameCapabilities?.includes('ui.spineTintScreen'));
    supply(pages);
    last = captured;
    result = frame;
  }
  const told = new Set();
  let refusedFrames = 0, shown;
  function usage() {
    const {pages = [], regions = []} = result ?? {};
    return Object.freeze({pages:pages.length, regions:regions.length, imageBytes:pages.reduce((sum, {source}) => sum + (source ? sizeOf(source) : 0), 0),
      limits:LIMITS, refusedFrames});
  }
  const frames = {
    /** What the game gave to be told of a frame that is left out. */
    onWarning:undefined,
    /** Makes the draws of a frame look as they do where the game mixes colours, with `pages` and with others to `leave`. */
    blend:Object.assign(frame => frame, {pages:all => all, leave:() => false}),
    usage,
    /** What is shown before the game has drawn anything: the empty stage. */
    begin(empty) { result = empty; },
    /**
     * The frame that `capture` gives for a tick, with the draws that `shade` makes of its own, made for the player. Where
     * it holds too much, the last one stays, as in a page.
     */
    draw(tick, capture, shade = frame => frame) {
      if (tick === shown && result !== undefined) return result;
      try {
        const captured = capture();
        try {
          adapt(shade(captured));
        } catch (cause) {
          if (!frames.blend.leave(cause?.code)) throw cause;
          adapt(shade(captured));
        }
        told.clear();
      } catch (cause) {
        const code = cause?.code;
        if (TOO_MUCH[code] === undefined) throw cause;
        look();
        const {width, height} = services.views.frame;
        // A frame of another stage, or that shows a picture which has gone since, leaves no more than its background.
        if (width !== result.width || height !== result.height || !result.pages.every(({source, builtin}) => builtin !== undefined || sources.has(source)))
          result = {...result, width, height, materials:[], commands:[], geometries:[], regions:[], pages:[]};
        refusedFrames++;
        if (!told.has(code)) {
          told.add(code);
          frames.onWarning?.({code, message:`A frame held more ${TOO_MUCH[code]}, and was not drawn; the last frame stays on the screen until one fits.`,
            usage:usage(), cause});
        }
      }
      shown = tick;
      return result;
    }
  };
  return frames;
}
