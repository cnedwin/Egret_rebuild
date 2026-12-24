// SPDX-License-Identifier: Apache-2.0
// A page draws some 2D frames that the packet of a native player has no place for: pictures that repeat over a shape,
// pictures that the game made without the loader, and the filter of a browser's canvas. Here each becomes what the
// packet does hold and looks the same, so that the encoder stays strict and a game is written once.
import {EgretError, copyImageData2DPixels, createImageData2D, createSharedGeometry2D} from '@egret/engine';
import {LAST_PICTURE_PAGE} from './wing-assets.mjs';
import {wingBakes} from './wing-bake.mjs';
import {depthOf, erasedFrom} from './wing-erase.mjs';
import {toLight} from './wing-glow.mjs';
import {wingPacket} from './wing-packet.mjs';
import {wingResidency} from './wing-residency.mjs';

// What a player from before holds of pictures at once, in bytes. One that tells how much it keeps has `wingResidency`.
const HELD = 64 * 1024 * 1024;
// A pattern that a shape shows more often than this is drawn from a page with many of it, of this size at most.
const COPIES = 32, PATTERN = 1024;
// The effects that it draws in a frame, how many of them one in the other, and the clips around one of them.
const GROUPS = 8, NESTED = 4, CLIPS = 8;
// How often the encoder copies what a frame has drawn so far, for the custom shaders that read it: its
// `SHADER_SCREEN_COPIES`. An exported game carries this module without the encoder, so that the number stands here too.
const SCREENS = 16;
// What a frame holds too much of when the engine or the player refuses it, and what the engine takes of pictures.
const TOO_MUCH = {
  FRAME_IMAGE_BUDGET:'images than a frame may',
  FRAME_EFFECT_BUDGET:'effects than a frame may',
  FRAME_BUDGET_EXCEEDED:'shapes than a frame may (the cause tells which limit it was)'
};
const LIMITS = Object.freeze({pages:64, regions:4096, imageBytes:HELD});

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
// The engine copies the numbers of a mesh for its own packages with this.
const copyNumbers = createSharedGeometry2D[Symbol.for('egret.contracts.sharedGeometry2D.copy')], numbers = new WeakMap();
// What was written to a picture whose pixels a game replaces: nothing for any other.
const changesOf = copyImageData2DPixels[Symbol.for('egret.contracts.imageData2D.changes')];
// The engine looks through this many whole numbers in one call.
const CALLED = 4096;
/** Tells that an array of floats has nothing but 0. One call to the engine tells it of many, where a step of a loop is dear. */
function isBlank(lane) {
  const bits = new Uint32Array(lane.buffer);
  for (let i = 0; i < bits.length; i += CALLED) if (Math.max.apply(null, bits.subarray(i, i + CALLED)) !== 0) return false;
  return true;
}
/**
 * A mesh with its numbers in typed arrays. The engine tells them in frozen lists, which JavaScriptCore is slow to make
 * and to read, most of all in an iOS app, where it compiles nothing. One that nothing tints has no dark colours.
 */
export function numbersOf(mesh) {
  let found = numbers.get(mesh);
  if (found === undefined) {
    const {vertexCount, indexCount, triangleCount} = mesh;
    found = {vertexCount, indexCount, triangleCount, positions:new Float32Array(2 * vertexCount), uvs:new Float32Array(2 * vertexCount),
      lightColors:new Float32Array(4 * vertexCount), darkColors:new Float32Array(3 * vertexCount), indices:new Uint16Array(indexCount)};
    if (copyNumbers?.(mesh, found) !== true) found = mesh;
    else if (isBlank(found.darkColors)) found.darkColors = undefined;
    numbers.set(mesh, found);
  }
  return found;
}
/** A frame of the engine in lists that are read often from here on. */
const opened = frame => ({...frame, commands:[...frame.commands], materials:[...frame.materials], geometries:frame.geometries.map(numbersOf),
  regions:[...frame.regions], pages:[...frame.pages]});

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

// On a stage that is opaque, adding light with the alpha of it or without is one and the same, and where it is erased
// its background shows, as behind the canvas of a page: a picture whose light and dark tints are alike is all of that colour.
const OPAQUE = {
  'add-preserve':() => ({blend:'add-accumulate'}),
  erase:({light}, clearColor) => {
    const under = Object.freeze([16, 8, 0].map(shift => toLight((clearColor >>> shift & 255) / 255)));
    return {blend:'normal', light:Object.freeze([...under, light[3]]), dark:under};
  }
};
const plain = new WeakMap(), erasers = new WeakMap();
/** A material with what the packet has of a picture. What it says of the picture beyond its edges is done to the mesh instead. */
function sampled(material, change) {
  const smooth = material.filter === 'nearest' ? material.filter : 'linear';
  return Object.freeze({...material, filter:smooth, minFilter:smooth, magFilter:smooth, mipmapFilter:'none',
    addressU:'clamp-to-edge', addressV:'clamp-to-edge',
    // A custom shader of the material gets its colours mixed as those of a page are.
    ...(material.filter === 'linear-srgb' && {codeFilter:true}), ...change});
}
/** A material as the packet has it for what is drawn on the stage. */
function packed(material, clearColor) {
  const {filter, blend, addressU, addressV, mipmapFilter} = material;
  if (filter !== 'linear-srgb' && OPAQUE[blend] === undefined && addressU === 'clamp-to-edge' && addressV === addressU &&
      (mipmapFilter ?? 'none') === 'none') return material;
  let made = plain.get(material);
  if (made === undefined || made.clearColor !== clearColor)
    plain.set(material, made = {clearColor, material:sampled(material, OPAQUE[blend]?.(material, clearColor))});
  return made.material;
}
const NO_LIGHT = Object.freeze([0, 0, 0]);
/** What takes away from the group that holds it. Its alpha does all of that, so its colours need no place in the packet. */
function eraserOf(material) {
  if (!erasers.has(material)) erasers.set(material, sampled(material, {light:Object.freeze([1, 1, 1, material.light[3]]), dark:NO_LIGHT}));
  return erasers.get(material);
}

// A group of all that is drawn over a world, up to the last thing that erases from it. Its number is one that no node has.
const [OPEN, CLOSE] = [{reason:'effect-enter', effect:Object.freeze({clips:Object.freeze([]), blurRadius:0})}, {reason:'effect-exit'}]
  .map(barrier => Object.freeze({kind:'barrier', boundaryId:Number.MAX_SAFE_INTEGER, ...barrier}));
/**
 * The commands of a frame over a world, with a group where something is erased from the stage itself: a player draws it
 * into the picture that has the world already, and a page into one of its own. Undefined where there is no room for it.
 */
function overWorld(commands, materials) {
  const end = erasedFrom(commands, materials), inside = commands.slice(0, end);
  if (end === 0) return commands;
  let depth = 0, deepest = 0;
  for (const command of inside) deepest = Math.max(deepest, depth += depthOf(command));
  return deepest < NESTED && commands.filter(({reason}) => reason === 'effect-enter').length < GROUPS ?
    [OPEN, ...inside, CLOSE, ...commands.slice(end)] : undefined;
}

/** Whether something with a custom shader erases from the stage itself. */
function cutsByShader(commands, materials) {
  let depth = 0;
  return commands.some(command => {
    depth += depthOf(command);
    return depth === 0 && command.kind !== 'barrier' && command.shader !== undefined && materials[command.materialIndex].blend === 'erase';
  });
}

/** How much a picture loses without an effect: least without one that only sets its group apart, most without a mask. */
function weight({maskRect, colorMatrix, blurRadius, glow, shaders}) {
  return maskRect !== undefined ? 4 : colorMatrix !== undefined ? 3 : blurRadius > 0 || shaders !== undefined ? 2 : glow !== undefined ? 1 : 0;
}
/**
 * The commands of a frame without the effects for which a player has no room, and undefined where there is room for all.
 * What they held is drawn as it is, inside the bounds of a mask. `isEraser` tells of a command whether it takes away from
 * its group, which without the group would take away from all that is under it, so it goes with the group.
 */
function roomFor(commands, isEraser) {
  const groups = commands.filter(command => command.reason === 'effect-enter');
  if (groups.length <= GROUPS) return undefined;
  const open = [], erased = new Set();
  for (const command of commands) {
    if (command.reason === 'effect-enter') open.push(command.boundaryId);
    else if (command.reason === 'effect-exit') open.pop();
    else if (open.length > 0 && isEraser(command)) erased.add(open.at(-1));
  }
  const loss = ({effect, boundaryId}) => erased.has(boundaryId) ? 4 : weight(effect);
  const least = [...groups].sort((a, b) => loss(a) - loss(b) || b.ordinal - a.ordinal);
  const out = new Set(least.slice(0, groups.length - GROUPS).map(group => group.boundaryId)), clips = [[]], kept = [];
  for (const command of commands) {
    const {reason, boundaryId, effect} = command, above = clips.at(-1), inside = list => above.length ? [...above, ...list].slice(-CLIPS) : list;
    if (reason === 'effect-enter') open.push(boundaryId);
    else if (reason === 'effect-exit') open.pop();
    else if (out.has(open.at(-1)) && isEraser(command)) continue;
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

/** A frame without the draws that show a picture of `missing`, and without those pictures. */
function withoutPictures(frame, missing) {
  const places = new Map(), pages = [], regions = [], regionAt = new Map();
  frame.pages.forEach((page, i) => { if (!missing.has(page.source)) places.set(i, pages.push(page) - 1); });
  frame.regions.forEach((region, i) => {
    if (places.has(region.pageIndex)) regionAt.set(i, regions.push({...region, pageIndex:places.get(region.pageIndex)}) - 1);
  });
  const commands = [];
  for (const command of frame.commands) {
    if (command.regionIndex === undefined || command.regionIndex < 0) commands.push(command);
    else if (regionAt.has(command.regionIndex)) commands.push({...command, regionIndex:regionAt.get(command.regionIndex)});
  }
  // The encoder draws without a shader what has no page for one of its extra pictures.
  const shaderUses = frame.shaderUses?.map(use => ({...use, pages:use.pages.map(page => places.get(page) ?? -1)}));
  return {...frame, commands, regions, pages, ...(shaderUses && {shaderUses})};
}

/**
 * Makes frames that a native player can draw. `publish` puts an image in a page of the player, or gives nothing when
 * none is free, and `currentPages` tells what is there. `report` is told of what a player leaves out of a frame, and
 * `density` is how many dots the player shows of a unit of the stage. `memory` is what the player says it keeps of
 * pictures, and `takePage` takes the page of a loaded one that has not been drawn for the longest time. `isReady` tells
 * whether the pixels of one are here.
 */
export function wingFrames(services, {publish, currentPages, report, density = 2, memory = {managed:false}, takePage = () => false, isReady}) {
  const own = new Map(), bounds = new WeakMap(), cuts = new WeakMap(), patterns = new WeakMap();
  // When each picture was drawn last, by the count of frames.
  const seen = new WeakMap();
  // The pictures that a game writes to, each as it was written last, and the pictures that it prepares.
  const written = new WeakMap(), wanted = new Set();
  // Whether the player takes away from a group what is erased from it.
  const erases = services.sharedGameCapabilities?.includes('ui.groupErase') === true;
  let serial = 0, last, result, table, sources, bytes = 0, given, drawing = [];
  const residency = memory.managed ? wingResidency(memory, page => sizeOf(page)) : undefined;
  // What stays with the player between frames, and what one frame may need. Of the pictures that are put in pages here, a
  // player that tells how much it keeps has a quarter of that besides those of the frame, in case one is shown again.
  const room = () => residency?.room ?? HELD, most = memory.managed ? memory.limit : HELD;
  // The shapes of a frame that has more of them than the packet takes. A frame without them shows less than it has, so they
  // may need as much as one frame may, also where the player keeps less than that between frames.
  const bakes = wingBakes({density, most:memory.managed ? 8 : 4,
    hasRoom:all => services.publishTransientPage !== undefined && taken(drawing) + all <= (memory.managed ? most : room()),
    publish(image) {
      try { return services.publishTransientPage(image); }
      // The words of the game have all of these pages.
      catch { return undefined; }
    }});
  const fit = wingPacket(bakes, services.sharedGameCapabilities?.includes('ui.spineTintScreen'), (count, whole) => leaveOut('2d-frame-size',
    `A frame has more shapes than a native player takes at once: ${whole.draws} draws, and ${whole.bytes} bytes of them and their corners. ${
      count} of them ${count === 1 ? 'is' : 'are'} not drawn. Show fewer at once, or make those with many corners a picture.`));
  /** Gives all pages back to the player that were filled here. */
  function giveBack() {
    for (const page of own.values()) page.release();
    own.clear();
    for (const {tell} of wanted) tell(false);
    wanted.clear();
    bakes.dispose();
  }
  services.scope.use({dispose() {
    giveBack();
    last = latest = result = table = sources = given = undefined;
    drawing = [];
  }});

  const sizeOf = ({width, height}) => 4 * width * height;
  function look() {
    const next = currentPages();
    if (next === table) return;
    table = next;
    sources = new Set(next.map(page => page.source));
    bytes = next.reduce((sum, page) => sum + sizeOf(page), 0);
  }
  /**
   * A picture that the game writes to as it is now, and any other as it is. Everything here knows a picture by its
   * identity, so one that was written to since is another one, and the player gets it whole.
   */
  function nowOf(source) {
    const now = changesOf?.(source, 0);
    if (now === undefined) return source;
    const copy = written.get(source);
    if (copy?.version === now.version) return copy.image;
    own.get(copy?.image)?.release();
    if (own.delete(copy?.image)) look();
    const {width, height} = source, image = createImageData2D({width, height, pixels:copyImageData2DPixels(source)});
    written.set(source, {version:now.version, image});
    return image;
  }
  /** A frame with each picture that the game writes to as it is now. */
  function settled(frame) {
    let {pages} = frame;
    frame.pages.forEach((page, i) => {
      const source = page.source === undefined ? undefined : nowOf(page.source);
      if (source === page.source) return;
      if (pages === frame.pages) pages = [...pages];
      pages[i] = {...page, source};
    });
    return pages === frame.pages ? frame : {...frame, pages};
  }
  /** Whether a page is of the world, which tells nothing here of what it draws. */
  const isOfWorld = page => page.worldColor === true || page.worldData === true;
  // A page of compressed blocks has no pixels to give. The encoder tells what to load instead.
  const imagesOf = pages => new Set(pages.filter(({source, builtin}) => builtin === undefined && source !== undefined).map(page => page.source));
  /** How much the player has to hold for a frame: its pictures and those of the world. The others may wait in the game. */
  function taken(pages) {
    look();
    const images = imagesOf(pages);
    let sum = 0;
    for (const page of table) if (isOfWorld(page)) {
      sum += sizeOf(page);
      images.delete(page.source);
    }
    for (const image of images) sum += sizeOf(image);
    return sum;
  }
  /** Whether pages have to be given back that were filled here, where `more` bytes come to them. */
  function isOver(more = 0) {
    if (residency === undefined) return bytes + more > HELD;
    let hidden = 0;
    for (const image of own.keys()) if (seen.get(image) < serial) hidden += sizeOf(image);
    return hidden > memory.budget / 4;
  }
  const crowded = () => new EgretError('FRAME_IMAGE_BUDGET', {cause:new RangeError(
    'This frame shows more pictures than a native player holds: 64 MiB of them, in as many pages as it has. Load fewer at once, or smaller ones')});
  /** Gives a page back that was filled here, of the picture not drawn for the longest time. Tells whether there was one that this frame does not draw. */
  function giveOne() {
    let oldest;
    for (const image of own.keys()) if (seen.get(image) < serial && !(seen.get(oldest) <= seen.get(image))) oldest = image;
    if (oldest === undefined) return false;
    own.get(oldest).release();
    own.delete(oldest);
    look();
    return true;
  }
  /**
   * Sees to it that all pictures of a frame are in pages. Those not drawn for the longest time make room for them. Gives
   * the pictures for which there is no page, where the player shows a frame without them.
   */
  function supply(pages) {
    if (taken(pages) > most) throw crowded();
    serial++;
    const images = imagesOf(pages), missing = new Set();
    for (const image of images) seen.set(image, serial);
    for (const image of images) if (!sources.has(image)) {
      while (isOver(sizeOf(image)) && giveOne());
      let page;
      while ((page = publish(image)) === undefined) if (!giveOne() && !takeOne()) break;
      if (page === undefined) {
        if (residency === undefined) throw crowded();
        missing.add(image);
        continue;
      }
      own.set(image, page);
      look();
    }
    while (isOver() && giveOne());
    return missing;
  }
  /** Takes a page from a loaded picture that this frame does not draw. */
  function takeOne() {
    if (!takePage(image => seen.get(image) === serial ? Infinity : seen.get(image) ?? 0)) return false;
    look();
    return true;
  }
  /**
   * A frame as this player can show it: without the pictures that its card refused, and without some where the frame has
   * more than it may need. Those that are there stay, and of the others the smaller ones come first.
   */
  function shownOf(frame) {
    if (residency === undefined) return frame;
    look();
    const images = [...imagesOf(frame.pages)], world = table.reduce((sum, page) => sum + (isOfWorld(page) ? sizeOf(page) : 0), 0);
    residency.admit(images, world);
    const missing = new Set(images.filter(residency.isRefused));
    let free = most - world;
    if (images.reduce((sum, image) => sum + sizeOf(image), 0) > free) {
      const isThere = new Map(images.map(image => [image, residency.has(image) ? 0 : 1]));
      for (const image of images.sort((a, b) => isThere.get(a) - isThere.get(b) || sizeOf(a) - sizeOf(b))) {
        if (missing.has(image)) continue;
        if (sizeOf(image) <= free) free -= sizeOf(image);
        else missing.add(image);
      }
    }
    return without(frame, missing);
  }
  function without(frame, missing) {
    if (missing.size === 0) return frame;
    leaveOut('2d-picture-memory', `A frame shows more pictures than the memory of this device has room for. ${missing.size} of them ${
      missing.size === 1 ? 'is' : 'are'} not drawn. Show fewer at once, or smaller ones.`);
    return withoutPictures(frame, missing);
  }
  /**
   * The pictures that a game prepares and this frame sends: as many as may go ahead of a frame, and one at least. Those
   * that are there already stay. One for which there is no room beside what the frame shows is not waited for.
   */
  function next(shown) {
    const early = new Set();
    let free = residency.room - [...shown].reduce((sum, image) => sum + sizeOf(image), 0), fresh = 0;
    for (const want of wanted) {
      const {images, tell} = want;
      let isThere = true;
      for (const image of images) {
        if (shown.has(image) || early.has(image)) continue;
        if (residency.isRefused(image) || sizeOf(image) > free || !sources.has(image)) {
          images.delete(image);
          want.isShort = true;
          continue;
        }
        if (!residency.has(image)) {
          isThere = false;
          if (fresh > 0 && fresh + sizeOf(image) > memory.upload) continue;
          fresh += sizeOf(image);
        }
        free -= sizeOf(image);
        early.add(image);
      }
      if (!isThere) continue;
      wanted.delete(want);
      tell(!want.isShort);
    }
    return early;
  }
  /** The pages that a player gets which tells how much it keeps. */
  function planned() {
    // The world may have more now than when the frame was made.
    if (taken(result.pages) > most) stay();
    if (given?.table === table && given.frame === result && given.turn === turn) return given.pages;
    const shown = imagesOf(result.pages), early = next(shown), kept = residency.plan(table, page => isOfWorld(page) || shown.has(page.source) || early.has(page.source));
    const before = given?.pages, isSame = before?.length === kept.size && before.every(page => kept.has(page));
    given = {table, frame:result, turn, pages:isSame ? before : Object.freeze(table.filter(page => kept.has(page)))};
    return given.pages;
  }
  /**
   * The pages that the player gets. It holds 64 MiB of them, and a game may have loaded more: those of the frame, and of the
   * others as many as there is room for, the ones drawn last first. The rest goes to it when a frame shows it again.
   */
  function hold() {
    look();
    if (residency !== undefined) return planned();
    if (bytes <= HELD) return table;
    if (taken(result.pages) > HELD) stay();
    if (given?.table === table && given.frame === result) return given.pages;
    const shown = imagesOf(result.pages), kept = new Set(), rank = page => isOfWorld(page) || shown.has(page.source) ? Infinity : seen.get(page.source) ?? 0;
    let room = HELD;
    for (const page of [...table].sort((a, b) => rank(a) === rank(b) ? 0 : rank(b) - rank(a))) {
      if (rank(page) < Infinity && sizeOf(page) > room) continue;
      kept.add(page);
      room -= sizeOf(page);
    }
    // The same pages are the same list, in which the player has nothing to look for.
    const before = given?.pages, isSame = before?.length === kept.size && before.every(page => kept.has(page));
    given = {table, frame:result, pages:isSame ? before : Object.freeze(table.filter(page => kept.has(page)))};
    return given.pages;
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
        made.mesh = {...mesh, uvs:Array.from(mesh.uvs, (value, i) => value / (i % 2 === 0 ? across : down))};
      }
    }
    made.mesh = pieces(made.mesh, ADDRESS[addressU], ADDRESS[addressV]);
    cuts.set(mesh, made);
    return made;
  }

  /** Shows the last frame again. The loaders may have given more pictures since. */
  function repeat() {
    look();
    if (isOver()) supply(result.pages);
    return true;
  }
  /** Tells once what a frame goes without. */
  function leaveOut(name, message) {
    if (left.has(name)) return;
    left.add(name);
    report(name);
    frames.onWarning?.({code:name, message, usage:usage()});
  }
  function adapt(captured) {
    if (captured === last) return repeat();
    let frame = captured;
    const tooMany = () => leaveOut('2d-effect-limit', `A frame has more than ${GROUPS} nodes with effects. Masks are kept first, then filters, and the others are drawn without.`);
    // The materials of what takes away from a group. The stage itself has nothing under it but its background, or a world.
    const isEraser = ({kind, materialIndex}) => kind !== 'barrier' && frame.materials[materialIndex].blend === 'erase', away = new Set();
    const isErasing = erases && frame.materials.some(({blend}) => blend === 'erase');
    if (frame.shaders !== undefined && services.sharedGameCapabilities?.includes('ui.customShader2D') !== true)
      leaveOut('2d-custom-shader', 'This native player builds no custom shaders. What has one is drawn without it.');
    const fewer = roomFor(frame.commands, isErasing ? isEraser : () => false);
    if (fewer !== undefined) {
      tooMany();
      frame = {...frame, commands:fewer};
    }
    if (isErasing) {
      // Over an opaque stage what erases is the shape of its picture in the colour of the background. Only the player has
      // the shape that a shader gives, so with one the stage is in a group as well.
      const isBackground = frame.outputAlpha === 'opaque' && !cutsByShader(frame.commands, frame.materials);
      const commands = isBackground ? frame.commands : overWorld(frame.commands, frame.materials);
      if (commands === undefined) tooMany();
      else if (commands !== frame.commands) frame = {...frame, commands};
      let depth = 0;
      for (const command of frame.commands) {
        depth += depthOf(command);
        if (depth > 0 && isEraser(command)) away.add(command.materialIndex);
      }
    }
    let {materials, commands, geometries, regions, pages} = frame;
    frame.materials.forEach((material, i) => {
      const next = away.has(i) ? eraserOf(material) : packed(material, frame.clearColor);
      if (next === material) return;
      if (materials === frame.materials) materials = [...materials];
      materials[i] = next;
    });
    const under = new Map();
    let groups = 0;
    frame.commands.forEach((command, i) => {
      const material = frame.materials[command.materialIndex];
      let next = command;
      if (command.kind === 'barrier') groups += depthOf(command);
      else if (material.blend === 'erase' && (groups > 0 ? !erases : frame.outputAlpha !== 'opaque')) {
        // A player from before has no such blend. One that has it draws no more than so many groups.
        if (!erases) leaveOut('2d-erase-not-drawn', 'What erases a part of a node with an effect, or of what lies over a world, is not drawn by this native player.');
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
      // There was no room for the group that it needs.
      if (next?.shader !== undefined && groups === 0 && material.blend === 'erase') next = {...next, shader:undefined};
      if (next !== undefined && groups === 0 && away.has(command.materialIndex)) {
        // On the stage it is the background, and in a group the same material takes away.
        const {materialIndex} = command;
        if (!under.has(materialIndex)) under.set(materialIndex, materials.push(packed(material, frame.clearColor)) - 1);
        // What is drawn there instead is the shape of the picture, which a shader has no part in.
        next = {...next, materialIndex:under.get(materialIndex), shader:undefined};
      }
      if (next !== command && commands === frame.commands) commands = frame.commands.slice(0, i);
      if (next !== undefined && commands !== frame.commands) commands.push(next);
    });
    if (materials !== frame.materials || commands !== frame.commands) frame = {...frame, materials, commands, geometries, regions, pages};
    drawing = frame.pages;
    let isAgain = false;
    frame = fit(frame, canStay(), () => isAgain = frames.blend.leave('FRAME_BUDGET_EXCEEDED'));
    if (frame === undefined) return isAgain ? undefined : false;
    frame = shownOf(frame);
    frame = without(frame, supply(frame.pages));
    last = captured;
    result = frame;
    bakes.settle(frame.pages);
    return true;
  }
  /** Whether the pictures of the last frame are still there, and the player can hold them. */
  const hasPictures = () => taken(result.pages) <= most && result.pages.every(({source, builtin}) => builtin !== undefined || sources.has(source));
  /** Whether the last frame is of this stage, and what it shows is still there. */
  function canStay() {
    const {width, height} = services.views.frame;
    return result !== undefined && width === result.width && height === result.height && hasPictures();
  }
  /** Goes on with the last frame. One of another stage, or that shows a picture which has gone since, leaves no more than its background. */
  function stay() {
    latest = undefined;
    if (canStay()) return;
    const {width, height} = services.views.frame;
    globalThis.EgretCost?.say(`EMPTY FRAME: another stage ${width !== result.width || height !== result.height}, taken ${taken(result.pages)} of ${most}, ` +
      `gone ${result.pages.filter(({source, builtin}) => builtin === undefined && !sources.has(source)).length} of ${result.pages.length} pages`);
    result = {...result, width, height, materials:[], commands:[], geometries:[], regions:[], pages:[]};
    last = undefined;
  }
  const told = new Set(), left = new Set();
  // The frame shown last, as the engine gave it.
  let refusedFrames = 0, shown, latest, turn = 0;
  function usage() {
    const {pages = [], regions = []} = result ?? {};
    return Object.freeze({pages:pages.length, regions:regions.length, imageBytes:pages.reduce((sum, {source}) => sum + (source ? sizeOf(source) : 0), 0),
      limits:residency === undefined ? LIMITS : Object.freeze({...LIMITS, pages:LAST_PICTURE_PAGE, imageBytes:most}), refusedFrames});
  }
  const frames = {
    /** What the game gave to be told of a frame that is left out, or of a part of one. */
    onWarning:undefined,
    /** Makes the draws of a frame look as they do where the game mixes colours, with `pages` and with others to `leave`. */
    blend:Object.assign(frame => frame, {pages:all => all, leave:() => false}),
    usage,
    /** The encoder draws something without its custom shader, for this reason. */
    unshaded(reason, name) {
      if (reason === 'copies') return leaveOut('2d-custom-shader-copies', `A frame copies what is drawn so far ${SCREENS} times at most, ` +
        `for the custom shaders that read \`screen\`. More of them have something else drawn between them, and ${name} reads the last copy. ` +
        'Draw what reads the screen one after another.');
      const why = {parameters:'their parameters take more than 4096 vectors of four numbers', programs:'a frame has 64 of them at most',
        corners:'the grids of their vertex functions have more than 65536 corners',
        picture:'one of its pictures has no page', surface:'this surface has none'}[reason];
      leaveOut('2d-custom-shader-' + reason, `Something is drawn without its custom shader ${name}: ${why}.`);
    },
    /** What is shown before the game has drawn anything: the empty stage. */
    begin(empty) { result = empty; },
    /** Whether the frame shown last can be shown again as it is, with all of its pictures. */
    canKeep:() => latest !== undefined && hasPictures(),
    hold,
    /** The card has no memory for a page that `hold` gave. True where this frame can be shown another way now. */
    refuse(page) {
      globalThis.EgretCost?.say(`REFUSED PAGE ${page.source?.width}x${page.source?.height}`);
      const shown = imagesOf(result.pages);
      if (isOfWorld(page) || residency?.refuse(page, other => isOfWorld(other) || shown.has(other.source), isOfWorld) !== true) return false;
      given = undefined;
      if (residency.isRefused(page.source)) result = shownOf(result);
      return true;
    },
    /** The system is short of memory. What this frame does not show goes with the next one. */
    trim(level) {
      globalThis.EgretCost?.say(`MEMORY ${level}`);
      residency?.pressure(level);
      given = undefined;
    },
    /** The card was lost, and a new one has nothing yet. */
    renew() {
      globalThis.EgretCost?.say('NEW CONTEXT');
      residency?.renew(isReady);
      given = undefined;
    },
    memory:() => residency?.report(),
    /** Sends pictures to the player before a frame shows them. Tells whether all of them are there then. */
    prepare(images) {
      look();
      const list = new Set(images.map(nowOf));
      for (const image of list) if (!sources.has(image)) {
        const page = publish(image);
        if (page === undefined) continue;
        seen.set(image, serial);
        own.set(image, page);
        look();
      }
      // A player from before keeps what fits, and has it as soon as it is loaded.
      if (residency === undefined || list.size === 0) return Promise.resolve([...list].every(image => sources.has(image)));
      return new Promise(tell => { wanted.add({images:list, tell, isShort:false}); });
    },
    /**
     * The frame that `capture` gives for a tick, with the draws that `shade` makes of its own, made for the player. Where
     * it holds too much, the last one stays, as in a page.
     */
    draw(tick, capture, shade = frame => frame) {
      if (tick === shown && result !== undefined) return result;
      turn++;
      // A picture that was left out for a while is tried again, so the frame is made anew.
      if (residency?.begin(result === undefined ? 0 : taken(result.pages))) {
        last = latest = undefined;
        left.delete('2d-picture-memory');
      }
      try {
        const next = capture();
        let isDrawn = next === latest ? repeat() : undefined;
        const frame = isDrawn === undefined ? opened(next) : undefined;
        while (isDrawn === undefined) try {
          isDrawn = (globalThis.EgretCost ?? {timed:(name, call) => call()}).timed('adapt', () => adapt(shade(settled(frame))));
        } catch (cause) {
          if (!frames.blend.leave(cause?.code)) throw cause;
        }
        globalThis.EgretCost?.holds('captured', next.commands.length);
        globalThis.EgretCost?.holds('drawn', result?.commands.length);
        globalThis.EgretCost?.holds('pages', result?.pages.length);
        globalThis.EgretCost?.holds('refused', refusedFrames);
        if (isDrawn) {
          told.clear();
          latest = next;
        } else stay();
      } catch (cause) {
        const code = cause?.code;
        if (TOO_MUCH[code] === undefined) throw cause;
        stay();
        refusedFrames++;
        if (!told.has(code)) {
          told.add(code);
          globalThis.EgretCost?.say(`REFUSED FRAME ${code} ${cause.message}`);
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
