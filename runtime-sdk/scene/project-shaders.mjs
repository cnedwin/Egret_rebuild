// SPDX-License-Identifier: Apache-2.0
// EGR9: draws and filters with the author's own shaders. A frame of the engine names programs, rows of parameters and
// extra pictures. The packet has a suffix of twelve bytes at each draw that uses one, a list of filters at a group, and
// all rows at its end. The text of a program is not in it: the host has that under a number.
export const SHADER_MAGIC = 0x39524745, SHADER_DRAW = 8192, SHADER_EFFECT = 32;
export const SHADER_USE_BYTES = 12, SHADER_FILTER_BYTES = SHADER_USE_BYTES + 16;
/** Vectors of a frame, and those that a host binds at once. No row lies across the end of such a window. */
export const SHADER_VECTORS = 4096, SHADER_WINDOW = 1024;
/** The corners that the pictures of a frame have together that are divided into cells for a vertex function. */
export const SHADER_CORNERS = 65536;
const PROGRAMS = 64, FILTERS = 4, FOOTER = 16, PROGRAM = 8, LIMIT = 16777216;
/** How a draw or a filter reads and mixes: see `custom.wgsl` of the desktop host. */
export const SHADER_CODES = 1, SHADER_SOFT_PICTURE = 2, SHADER_SOFT_RESULT = 4;
/** What is drawn so far is copied before this draw or filter, for it and for what reads the screen after it. */
const SHADER_COPY = 8;
/** How often a frame makes such a copy, as in a page. What reads the screen after that has the last copy of its target. */
export const SHADER_SCREEN_COPIES = 16;
const LOCAL = 1, TIME = 2, SCREEN = 4, VERTEX = 8, OFFSCREEN = 16;
/** The blends of a draw in the numbers of a host, and what a filter does: it replaces a plane. */
export const SHADER_BLENDS = Object.freeze({normal:0, 'add-accumulate':1, 'multiply-factor':2, screen:3, erase:4, filter:5});

const coded = new WeakMap(), sheets = new WeakMap();
/** The four corners of a picture with their places in the whole image that it is cut from. */
function cornersInImage(command, {packed:{x, y, width, height}, quarterTurn}, image) {
  const key = [x, y, width, height, quarterTurn, image.width, image.height].join(), known = sheets.get(command);
  if (known?.key === key) return known.geometry;
  const {rect} = command, right = rect.x + rect.width, bottom = rect.y + rect.height, places = [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];
  const geometry = Object.freeze({vertexCount:4, indexCount:6, triangleCount:2, positions:Float32Array.of(rect.x, rect.y, right, rect.y, right, bottom, rect.x, bottom),
    uvs:Float32Array.from([0, 1, 2, 3].flatMap(corner => places[(corner + quarterTurn) % 4]), (value, i) => value / (i % 2 === 0 ? image.width : image.height)),
    lightColors:new Float32Array(16).fill(1), indices:Uint16Array.of(0, 1, 2, 0, 2, 3)});
  sheets.set(command, {key, geometry});
  return geometry;
}
/**
 * What the sources of Egret 5 draw as a packet can say it. Their coordinates run over the whole image that a picture is cut
 * from, and they read beyond the picture, but a quad has one box for its corners and for what may be read. So such a picture
 * is a mesh of its corners, whose page is all of the image. They get the codes of the image, mixed as they are: a packet has
 * a smooth picture, and `codeFilter` tells the shader. All this holds as well while a program is not ready yet.
 */
export function asEgret5Drew(frame) {
  if (!frame.shaders?.some(shader => shader.appliesTint)) return frame;
  let {commands, materials, geometries} = frame;
  frame.commands.forEach((command, i) => {
    if (command.kind === 'barrier' || !frame.shaders[frame.shaderUses?.[command.shader?.use]?.shaderIndex]?.appliesTint) return;
    const {materialIndex} = command, material = frame.materials[materialIndex], region = frame.regions[command.regionIndex];
    if (material.filter === 'linear-srgb' && materials[materialIndex] === material) {
      if (!coded.has(material)) coded.set(material, Object.freeze({...material, filter:'linear', minFilter:'linear', magFilter:'linear', codeFilter:true}));
      if (materials === frame.materials) materials = [...materials];
      materials[materialIndex] = coded.get(material);
    }
    if (command.kind !== 'image' || material.samplingDomain !== 'page') return;
    const image = frame.pages[region.pageIndex].source, {packed} = region;
    if (region.quarterTurn === 0 && region.trimX === 0 && region.trimY === 0 && packed.x === 0 && packed.y === 0 && packed.width === image.width &&
        packed.height === image.height && region.logicalWidth === image.width && region.logicalHeight === image.height) return;
    if (commands === frame.commands) [commands, geometries] = [[...commands], [...geometries ?? []]];
    commands[i] = {...command, kind:'mesh', geometryIndex:geometries.push(cornersInImage(command, region, image)) - 1};
  });
  return commands === frame.commands && materials === frame.materials ? frame : {...frame, commands, materials, geometries};
}

const boxes = new WeakMap();
/** The box of the positions of a mesh, which does not change. */
function boxOf(geometry) {
  let box = boxes.get(geometry);
  if (box === undefined) {
    const {positions, vertexCount} = geometry;
    box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < vertexCount; i++) for (let axis = 0; axis < 2; axis++) {
      const value = positions[2*i + axis];
      if (value < box[axis]) box[axis] = value;
      if (value > box[axis + 2]) box[axis + 2] = value;
    }
    boxes.set(geometry, box);
  }
  return box;
}
/** The box in frame coordinates around a rectangle of another space. */
function boxAt({a, b, c, d, tx, ty}, [left, top, right, bottom]) {
  const x = [left, right].flatMap(x => [a*x + c*top + tx, a*x + c*bottom + tx]);
  const y = [left, right].flatMap(x => [b*x + d*top + ty, b*x + d*bottom + ty]);
  return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)];
}
const edgesOf = ({x, y, width, height}) => [x, y, x + width, y + height];
/** The box in frame coordinates of what a command draws, as if no clip was there. */
const placeOf = (command, geometries) => boxAt(command.matrix, command.kind === 'mesh' ? boxOf(geometries[command.geometryIndex]) : edgesOf(command.rect));
/**
 * The box of what each group with a shader draws, in frame coordinates and as if no clip was there: the uv of a filter
 * runs over it, so that a pattern stays where it is while a part of the group leaves the stage. By the command that opens it.
 */
export function shaderBounds({commands, geometries}) {
  const found = new Map(), open = [];
  for (const command of commands) {
    if (command.reason === 'effect-enter') open.push({command, box:[Infinity, Infinity, -Infinity, -Infinity]});
    let next;
    if (command.reason === 'effect-exit') {
      const {command:enter, box} = open.pop();
      // What was left out of a frame before keeps the box that it had with it.
      next = enter.effect.shaderBounds ?? box;
      if (enter.effect.shaders?.length) found.set(enter, next);
    } else if (command.kind !== 'barrier' && open.length > 0) {
      next = placeOf(command, geometries);
    }
    const outer = open.at(-1)?.box;
    if (next === undefined || outer === undefined) continue;
    for (let axis = 0; axis < 2; axis++) {
      outer[axis] = Math.min(outer[axis], next[axis]);
      outer[axis + 2] = Math.max(outer[axis + 2], next[axis + 2]);
    }
  }
  return found;
}

/**
 * Where a frame copies what is drawn so far, for the shaders that read it. The rule is that of a page (`sharedScreenReads2D.ts`):
 * draws that read one after another share a copy and do not see each other, and it is made again once something else was drawn.
 * But a page has a copy for each target, and a player one for all of them, so that one is made again as well where it is of
 * another target.
 */
function screenCopies({width, height, geometries}) {
  // By its depth, 0 for that of the frame. `isMade`: it was copied since it was cleared. `isDirty`: something that does not
  // read was drawn since. `isDrawn`: there is something in it.
  const open = [{isShown:true}];
  let held, count = 0;
  const shows = ([left, top, right, bottom]) => open.at(-1).isShown && left < right && top < bottom;
  return {
    shows,
    /** Whether any of a draw is seen. What is not seen reads nothing and covers nothing. */
    sees(command, isMoved) {
      let box = [0, 0, width, height];
      const cut = other => { box = box.map((edge, i) => i < 2 ? Math.max(edge, other[i]) : Math.min(edge, other[i])); };
      // A vertex function may take a picture anywhere.
      if (!isMoved) cut(placeOf(command, geometries));
      for (const {matrix, rect} of command.clips) cut(boxAt(matrix, edgesOf(rect)));
      return shows(box);
    },
    enter({filters, compositionClip}) { open.push({filters, isShown:shows(compositionClip)}); },
    /** The filters of a group run where it ends, and what it shows is drawn into the target that it is in. */
    exit(read) {
      const {filters, isDrawn} = open.pop();
      for (const filter of filters) if (filter.shader.usesScreen) read(filter);
      if (isDrawn || filters.length > 0) Object.assign(open.at(-1), {isDrawn:true, isDirty:true});
    },
    drew(isReader) {
      const target = open.at(-1);
      target.isDrawn = true;
      if (!isReader) target.isDirty = true;
    },
    /** What is next reads the target that is open: 1 copies it first, 0 has the last copy, and -1 has that though it is old. */
    read() {
      const target = open.at(-1), isKept = target.isMade && held === target;
      if (isKept && !target.isDirty) return 0;
      if (isKept && count >= SHADER_SCREEN_COPIES) return -1;
      Object.assign(target, {isMade:true, isDirty:false});
      held = target;
      count++;
      return 1;
    }
  };
}

const same = (a, b) => a === b || (a !== undefined && b !== undefined && a.a === b.a && a.b === b.b && a.c === b.c && a.d === b.d && a.tx === b.tx && a.ty === b.ty);

/**
 * Gathers what the shaders of one frame need. `programs.number(shader, blend, isFilter)` gives the number of a program that
 * the host has ready for it, or 0: then the draw is a plain one. `programs.refused(shader, reason)` is told of a draw that
 * is plain because the frame has no room for its row or no page for its picture, and of one that reads an old copy of the
 * screen. It hears of all commands of the frame in their order: `draw`, `group` and `enter` where a group begins, and `exit`.
 */
export function planShaders(frame, slots, programs, table) {
  const {shaders, shaderUses, shaderRows} = frame, listed = [], places = new Map();
  const copies = shaders.some(shader => shader.usesScreen) ? screenCopies(frame) : undefined;
  let length = 0, corners = 0, bounds, last;
  /** The first vector of a row of parameters, or -1 where the frame has no room for it. The same row is written once. */
  function place(shader, index, row, local, width) {
    if (width === 0) return 0;
    if (last !== undefined && last.index === index && last.row === row && same(last.local, local)) return last.at;
    const key = row * 1024 + index, known = places.get(key), found = known?.find(entry => same(entry.local, local));
    if (found !== undefined) return (last = found).at;
    const at = length % SHADER_WINDOW + width > SHADER_WINDOW ? Math.ceil(length / SHADER_WINDOW) * SHADER_WINDOW : length;
    if (at + width > SHADER_VECTORS) return -1;
    const head = width - shader.rowVectors;
    table.fill(0, 4*length, 4*(at + head));
    if (head > 0) table.set([local.a, local.b, local.c, local.d, local.tx, local.ty], 4*at);
    table.set(shaderRows.subarray(4*row, 4*(row + shader.rowVectors)), 4*(at + head));
    length = at + width;
    last = {index, row, local, at};
    if (known === undefined) places.set(key, [last]);
    else known.push(last);
    return at;
  }
  /** What a draw or a filter writes, or nothing where it is drawn without its shader. */
  function use({use:useIndex, row, local}, blend, isFilter, isPicture) {
    const {shaderIndex, pages = []} = shaderUses?.[useIndex] ?? {}, shader = shaders[shaderIndex];
    if (shader === undefined || pages.length !== shader.textures.length) throw new RangeError('Invalid project shader use');
    const head = shader.usesLocal || shader.vertex ? 2 : 0, width = head + shader.rowVectors;
    if (!Number.isInteger(row) || row < 0 || !(shader.rowVectors >= 0 && shader.rowVectors <= 16) ||
        (shader.rowVectors > 0 && !(4*(row + shader.rowVectors) <= shaderRows?.length)) ||
        (head > 0 && (!local || ![local.a, local.b, local.c, local.d, local.tx, local.ty].every(Number.isFinite))))
      throw new RangeError('Invalid project shader parameters');
    const number = programs.number(shader, blend, isFilter);
    if (!number) return undefined;
    const textures = pages.map(page => slots[page]);
    if (!textures.every(slot => slot > 0)) return void programs.refused?.(shader, 'picture');
    let program = listed.find(entry => entry.number === number);
    if (program === undefined && listed.length === PROGRAMS) return void programs.refused?.(shader, 'programs');
    const [columns, rows] = shader.vertex ? shader.grid : [0, 0], more = isPicture && columns*rows > 1 ? (columns + 1)*(rows + 1) : 0;
    if (corners + more > SHADER_CORNERS) return void programs.refused?.(shader, 'corners');
    const at = place(shader, shaderIndex, row, head > 0 ? local : undefined, width);
    if (at < 0) return void programs.refused?.(shader, 'parameters');
    corners += more;
    if (program === undefined) listed.push(program = {number, width, columns, rows, textures:textures.length, flags:(head > 0 ? LOCAL : 0) |
      (shader.usesTime ? TIME : 0) | (shader.usesScreen ? SCREEN : 0) | (shader.vertex ? VERTEX : 0) | (isFilter ? OFFSCREEN : 0)});
    return {number, at, textures, softens:frame.softened === true};
  }
  function readScreen(reader, shader) {
    const copy = copies.read();
    if (copy < 0) programs.refused?.(shader, 'copies');
    reader.copies = copy > 0;
  }
  return {
    draw(command, blend) {
      const shader = command.shader && shaders[shaderUses?.[command.shader.use]?.shaderIndex], isSeen = copies?.sees(command, shader?.vertex);
      // What reads the screen and is not seen is a plain draw. So it costs no copy.
      const reader = command.shader && (isSeen || !shader?.usesScreen) ? use(command.shader, blend, false, command.kind !== 'mesh') : undefined;
      if (isSeen) {
        const isReader = reader !== undefined && shader.usesScreen;
        if (isReader) readScreen(reader, shader);
        copies.drew(isReader);
      }
      return reader;
    },
    enter(group) { copies?.enter(group); },
    exit() { copies?.exit(filter => readScreen(filter, filter.shader)); },
    /** The filters of a group in their order, each with the box of its uv: what is drawn, and the padding up to it. */
    group(command, clip) {
      bounds ??= shaderBounds(frame);
      const [left, top, right, bottom] = bounds.get(command) ?? [0, 0, 0, 0], filters = [];
      if (command.effect.shaders.length > FILTERS) throw new RangeError('Project shader filter limit exceeded');
      let padding = 0;
      if (left < right && top < bottom && copies?.shows(clip) !== false) for (const shader of command.effect.shaders) {
        if (!(shader.padding >= 0 && shader.padding <= 4096)) throw new RangeError('Invalid project shader padding');
        padding += shader.padding;
        const box = [left - padding, top - padding, right - left + 2*padding, bottom - top + 2*padding];
        if (!box.every(value => Math.abs(value) <= LIMIT)) throw new RangeError('Invalid project shader bounds');
        const filter = use(shader, SHADER_BLENDS.filter, true);
        if (filter !== undefined) filters.push({...filter, box, shader:shaders[shaderUses[shader.use].shaderIndex]});
      }
      return filters;
    },
    get isUsed() { return listed.length > 0; },
    get byteLength() { return listed.length > 0 ? 16*length + PROGRAM*listed.length + FOOTER : 0; },
    /** Writes the end of a packet. */
    write(view, at) {
      new Uint8Array(view.buffer, view.byteOffset + at, 16*length).set(new Uint8Array(table.buffer, 0, 16*length));
      let p = at + 16*length;
      for (const {number, width, flags, textures, columns, rows} of listed) {
        view.setUint16(p, number, true);
        view.setUint8(p + 2, width);
        view.setUint8(p + 3, flags);
        view.setUint8(p + 4, textures);
        view.setUint8(p + 5, columns);
        view.setUint8(p + 6, rows);
        p += PROGRAM;
      }
      view.setFloat32(p, frame.time ?? 0, true);
      view.setUint16(p + 4, length, true);
      view.setUint16(p + 6, listed.length, true);
      view.setUint32(p + 8, p + FOOTER - at, true);
    }
  };
}

export function writeShaderUse(view, at, {number, at:start, textures, copies}, flags = 0) {
  view.setUint16(at, number, true);
  view.setUint16(at + 2, start, true);
  for (let i = 0; i < 4; i++) view.setUint8(at + 4 + i, textures[i] ?? 0);
  view.setUint32(at + 8, copies ? flags | SHADER_COPY : flags, true);
}
export function writeShaderFilters(view, at, filters) {
  view.setUint32(at, filters.length, true);
  let p = at + 4;
  for (const filter of filters) {
    writeShaderUse(view, p, filter, filter.softens ? SHADER_SOFT_PICTURE | SHADER_SOFT_RESULT : 0);
    filter.box.forEach((value, i) => view.setFloat32(p + SHADER_USE_BYTES + 4*i, value, true));
    p += SHADER_FILTER_BYTES;
  }
  return p;
}
