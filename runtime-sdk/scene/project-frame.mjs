// SPDX-License-Identifier: Apache-2.0
// EGR2 uses a 24-byte little-endian header and 64-byte records. Page 0 is white.
// Each record contains page:u8, straight RGB:u8x3, opacity:f32, three affine
// corners, two UV corners and the intersected logical clip (left,top,right,bottom).
import {EFFECT_MAGIC, EFFECT_EXIT, MAX_EFFECT_GROUPS, MAX_EFFECT_DEPTH, prepareProjectEffect, writeEffectEnter} from './project-effects.mjs';
import {AFFINE_MAGIC, AFFINE_DRAW, createProjectClipTable, nonAxisClip} from './project-clips.mjs';
import {asEgret5Drew, SHADER_BLENDS, SHADER_CODES, SHADER_DRAW, SHADER_MAGIC, SHADER_SOFT_PICTURE, SHADER_SOFT_RESULT, SHADER_USE_BYTES, SHADER_VECTORS,
  planShaders, writeShaderUse} from './project-shaders.mjs';

export const PROJECT_FRAME_MAGIC = 0x32524745;
const ATLAS_FRAME_MAGIC = 0x33524745;
const INDEXED_FRAME_MAGIC = 0x34524745;
const MATERIAL_FRAME_MAGIC = 0x35524745;
// The low two bits retain the EGR4 record kind. EGR5 adds only the fields an
// actual draw uses, leaving earlier neutral packets byte-for-byte unchanged.
const MULTIPLY = 4, ADD = 8, LINEAR = 16, VERTEX_LIGHT = 32, SOLID_PAGE = 64;
export const SPINE_TINT_MAGIC=0x38524745;
// EGR8 extends typed draw records only; the original flags and payload remain untouched.
const SCREEN=512, VERTEX_DARK=1024, MATERIAL_TINT=2048;
// Tint version 2: the alpha of the draw takes that share of what its effect group holds away.
const ERASE=4096, TINT_FLAGS=SCREEN|VERTEX_DARK|MATERIAL_TINT|ERASE;
const BLENDS=new Map([['normal',0],['multiply-factor',MULTIPLY],['add-accumulate',ADD],['screen',SCREEN],['erase',ERASE]]);
const advancedFormats = new Set([ATLAS_FRAME_MAGIC, INDEXED_FRAME_MAGIC, MATERIAL_FRAME_MAGIC, EFFECT_MAGIC, AFFINE_MAGIC, SPINE_TINT_MAGIC, SHADER_MAGIC]);
export const isAdvancedProjectFrame = magic => advancedFormats.has(magic);
const HEADER = 24, QUAD = 64, MAX_QUADS = 4096;
const MAX_FRAME_BYTES = HEADER + MAX_QUADS * (QUAD + 24);
const INDEXED_HEADER = 52, INDEXED_VERTEX = 16, INLINE_MAPPING = 20;
const MAX_LOGICAL_SIZE = 1 << 20;
const barriers = new Set(['clip-enter', 'clip-exit', 'explicit-enter', 'explicit-exit', 'empty']);

function unit(value) {
  if (!Number.isFinite(value) || value < 0 || value > 1) throw new RangeError('Invalid project alpha');
  return value;
}

function rgb(value) {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffff) throw new RangeError('Invalid project color');
  return value;
}

function corners({a, b, c, d, tx, ty}, {x, y, width, height}) {
  const left = a*x + c*y + tx, top = b*x + d*y + ty;
  const values = [left, top, left + a*width, top + b*width, left + c*height, top + d*height];
  if (values.some(v => !Number.isFinite(v) || Math.abs(v) > 16777216)) throw new RangeError('Invalid project corner');
  return values;
}

function clipBounds(clips, width, height) {
  let left = 0, top = 0, right = width, bottom = height;
  for (const {matrix, rect} of clips) {
    if (!(matrix.b === 0 && matrix.c === 0) && !(matrix.a === 0 && matrix.d === 0))
      throw new Error('Unsupported non-axis-aligned project clip');
    const [x, y, u, v, s, t] = corners(matrix, rect);
    left = Math.max(left, Math.min(x, u, s));
    right = Math.min(right, Math.max(x, u, s));
    top = Math.max(top, Math.min(y, v, t));
    bottom = Math.min(bottom, Math.max(y, v, t));
  }
  left = Math.min(left, width);
  top = Math.min(top, height);
  return [left, top, Math.max(left, right), Math.max(top, bottom)];
}

function materialFlags(material, spineTintScreen, groupErase) {
  const blend=BLENDS.get(material?.blend);
  if (!material || material.light?.length!==4 || material.dark?.length!==3 ||
      !material.light.every(v=>Number.isFinite(v)&&v>=0&&v<=1) ||
      !material.dark.every(v=>Number.isFinite(v)&&v>=0&&v<=1) ||
      blend===undefined || (blend===SCREEN&&!spineTintScreen) || (blend===ERASE&&!groupErase) ||
      !['linear', 'nearest'].includes(material.filter)
      || material.magFilter !== material.filter || material.minFilter !== material.filter
      || material.addressU !== 'clamp-to-edge' || material.addressV !== 'clamp-to-edge'
      || (material.mipmapFilter != null && material.mipmapFilter !== 'none')
      || material.mipLevel !== 0 || material.maxAnisotropy !== 1)
    throw new Error('Unsupported project material');
  const exact=spineTintScreen?Math.fround:v=>v;
  const tinted=!material.light.every(v=>exact(v)===1)||!material.dark.every(v=>exact(v)===0);
  if(tinted&&!spineTintScreen)throw new Error('Unsupported project material');
  let flags = (material.filter === 'linear' ? LINEAR : 0) | blend;
  if(tinted)flags|=MATERIAL_TINT;
  return flags;
}

function needsAtlasMapping(region, page) {
  const {packed, logicalWidth, logicalHeight, trimX, trimY, quarterTurn} = region;
  if (!packed || !Number.isSafeInteger(packed.x) || !Number.isSafeInteger(packed.y) ||
    !Number.isSafeInteger(packed.width) || !Number.isSafeInteger(packed.height) ||
    packed.x < 0 || packed.y < 0 || packed.width < 1 || packed.height < 1 ||
    packed.x + packed.width > page.width || packed.y + packed.height > page.height ||
    logicalWidth > MAX_LOGICAL_SIZE || logicalHeight > MAX_LOGICAL_SIZE)
    throw new RangeError('Invalid project atlas bounds');
  if (quarterTurn === 0 && trimX === 0 && trimY === 0 &&
      logicalWidth === packed.width && logicalHeight === packed.height) return false;
  if (!Number.isSafeInteger(logicalWidth) || !Number.isSafeInteger(logicalHeight) ||
    !Number.isSafeInteger(trimX) || !Number.isSafeInteger(trimY) || !Number.isSafeInteger(quarterTurn) ||
    logicalWidth < 1 || logicalHeight < 1 ||
    trimX < 0 || trimY < 0 || quarterTurn < 0 || quarterTurn > 3)
    throw new RangeError('Invalid project atlas mapping');
  const oddTurn = quarterTurn === 1 || quarterTurn === 3;
  if (trimX + (oddTurn ? packed.height : packed.width) > logicalWidth ||
      trimY + (oddTurn ? packed.width : packed.height) > logicalHeight)
    throw new RangeError('Invalid project atlas footprint');
  return true;
}

// EGR3 keeps EGR2 geometry and packed UVs. Only transformed atlas draws get a
// suffix entry, keyed by drawable ordinal so barriers do not affect the lookup.
function appendAtlasMapping(words, ordinal, region) {
  words ??= [];
  words.push(ordinal, region.logicalWidth, region.logicalHeight, region.trimX, region.trimY, region.quarterTurn);
  return words;
}

function writeMapping(view, at, region) {
  view.setUint32(at, region.logicalWidth, true);
  view.setUint32(at + 4, region.logicalHeight, true);
  view.setUint32(at + 8, region.trimX, true);
  view.setUint32(at + 12, region.trimY, true);
  view.setUint32(at + 16, region.quarterTurn, true);
}

function textureBinding(frame, cmd, material, slots) {
  const region = frame.regions[cmd.regionIndex];
  if (!region || !Number.isSafeInteger(region.pageIndex) || region.pageIndex < 0)
    throw new RangeError('Invalid project atlas page');
  const page = frame.pages[region.pageIndex]?.source;
  if (!page) throw new Error('Invalid project image page');
  const r = region.packed;
  const mapped = needsAtlasMapping(region, page);
  const slot = slots[region.pageIndex];
  if (material.samplingDomain === 'page') {
    // A mesh authors page-domain UVs directly. Image corners, by contrast, refer to its view.
    if (cmd.kind === 'mesh') return {region, page, slot, mapped: false, uv: [0, 0, 1, 1]};
    if (mapped || r.x !== 0 || r.y !== 0 || r.width !== page.width || r.height !== page.height)
      throw new Error('Unsupported page sampling outside a project atlas crop');
  }
  return {region, page, slot, mapped,
    uv: [r.x/page.width, r.y/page.height, (r.x+r.width)/page.width, (r.y+r.height)/page.height]};
}

// Meshes take most of a packet, and an iOS player runs this without a compiler: a step of a loop is dear there, and
// what the engine itself does with a whole array is not. So numbers in typed arrays are looked at and copied as a whole
// where that is possible. A call takes no more than so many of them.
const CALLED = 4096, ONE = 0x3f800000;
/** The largest of the whole numbers from 0 in a typed array. */
function largest(lane) {
  if (lane.length <= CALLED) return Math.max.apply(null, lane);
  let found = 0;
  for (let i = 0; i < lane.length; i += CALLED) found = Math.max(found, Math.max.apply(null, lane.subarray(i, i + CALLED)));
  return found;
}
/** Tells that a typed array has floats from 0 to 1 only. Their bits, as whole numbers, grow with them, and a sign or no number has more. */
const isUnit = lane => lane instanceof Float32Array && largest(new Uint32Array(lane.buffer, lane.byteOffset, lane.length)) <= ONE;

/**
 * The meshes that the last frame drew, and what they took of its packet. A captured mesh does not change, so one that is
 * drawn at the same place again takes the same bytes. No more of them are kept than a packet holds.
 */
function createMeshRecords() {
  let last = new Map(), now = new Map();
  return {
    begin() { [last, now] = [now, new Map()]; },
    /** What is known of a mesh: which colours it has at its corners, and its draws, of which `used` are of this frame. */
    of(geometry) {
      let found = now.get(geometry);
      if (found === undefined) {
        found = last.get(geometry) ?? {colours: undefined, draws: [], used: 0};
        found.draws.length = Math.min(found.draws.length, found.used);
        found.used = 0;
        now.set(geometry, found);
      }
      return found;
    },
    clear() { last.clear(); now.clear(); }
  };
}
/** Which colours a mesh has at its corners. Where each light is 1, or each dark 0, the packet has none of them. */
function coloursOf({lightColors, darkColors}, spineTintScreen) {
  // Non-neutral particle colors are straight linear RGBA. Preserve them as
  // floats through interpolation; neutral meshes need no color payload.
  const light = lightColors.some(value => value !== 1) ? VERTEX_LIGHT : 0;
  if (!darkColors?.some(value => (spineTintScreen ? Math.fround(value) : value) !== 0)) return light;
  if (!spineTintScreen) throw new Error('Unsupported project mesh vertex tint');
  return light | VERTEX_DARK;
}

// EGR4 interleaves typed draws in capture order. Work out the exact allocation
// and enforce the same bridge ceiling as EGR3 before touching any vertex data.
function indexedLayout(frame, slots, flags, clipPlans, spineTintScreen, meshes, uses) {
  let extended = false,tinted=false;
  let size = HEADER;
  const draws = [];
  for (const cmd of frame.commands) {
    if (cmd.kind === 'barrier') continue;
    const material = frame.materials[cmd.materialIndex];
    let policy = flags[cmd.materialIndex];
    const texture = cmd.kind === 'rect' ? undefined : textureBinding(frame, cmd, material, slots);
    const mappingBytes = texture?.mapped ? INLINE_MAPPING : 0;
    let kind = texture?.mapped ? 1 : 0;
    let length = 4 + QUAD + mappingBytes;
    let geometry, known;
    if (cmd.kind === 'mesh') {
      geometry = frame.geometries?.[cmd.geometryIndex];
      if (!Number.isSafeInteger(cmd.geometryIndex) || cmd.geometryIndex < 0 || !geometry)
        throw new RangeError('Invalid project mesh geometry');
      const {vertexCount, indexCount, positions, uvs, lightColors, darkColors, indices} = geometry;
      if (!Number.isSafeInteger(vertexCount) || vertexCount < 3 ||
          !Number.isSafeInteger(indexCount) || indexCount < 3 || indexCount % 3 !== 0 ||
          geometry.triangleCount !== indexCount / 3 || positions?.length !== vertexCount*2 ||
          uvs?.length !== vertexCount*2 || lightColors?.length !== vertexCount*4 ||
          (darkColors !== undefined && darkColors?.length !== vertexCount*3) || indices?.length !== indexCount)
        throw new RangeError('Invalid project mesh shape');
      kind += 2;
      if (texture.slot === 0) policy |= SOLID_PAGE;
      known = meshes?.of(geometry);
      const colours = known?.colours ?? coloursOf(geometry, spineTintScreen);
      if (known) known.colours = colours;
      policy |= colours;
      length = INDEXED_HEADER + mappingBytes + (INDEXED_VERTEX + (policy & VERTEX_LIGHT ? 16 : 0) + (policy & VERTEX_DARK ? 12 : 0)) * vertexCount + 4 * indexCount;
    }
    const clipId=clipPlans?.get(cmd)?.id??0;
    if(clipId)length+=4;
    if(policy&MATERIAL_TINT)length+=28;
    tinted ||= (policy&TINT_FLAGS)!==0;
    size += length;
    if (size > MAX_FRAME_BYTES) throw new RangeError('Project frame byte limit exceeded');
    extended ||= policy !== 0;
    // The suffix of a shader is room of its own, so no draw is refused because it has one.
    const shader = uses?.get(cmd);
    draws.push({shader, kind: kind | policy | (clipId?AFFINE_DRAW:0) | (shader ? SHADER_DRAW : 0), length: length + (shader ? SHADER_USE_BYTES : 0), geometry, known, texture, clipId});
  }
  return {size, draws, extended,tinted};
}

const samePlace = (kept, {a, b, c, d, tx, ty}, uv, mapped) => {
  const {matrix, uv: before} = kept;
  return kept.mapped === mapped && matrix.a === a && matrix.b === b && matrix.c === c && matrix.d === d && matrix.tx === tx && matrix.ty === ty &&
    before[0] === uv[0] && before[1] === uv[1] && before[2] === uv[2] && before[3] === uv[3];
};
function writeMesh(view, bytes, at, cmd, draw, frame, clipPlan) {
  const {geometry, known, texture} = draw, {vertexCount, indexCount} = geometry, {mapped, region, uv, slot} = texture;
  view.setUint32(at + 4, slot, true);
  view.setFloat32(at + 8, unit(cmd.opacity), true);
  const clip = clipPlan?.clip??clipBounds(cmd.clips, frame.width, frame.height);
  for (let i = 0; i < 4; i++) {
    view.setFloat32(at + 12 + i*4, clip[i], true);
    view.setFloat32(at + 28 + i*4, uv[i], true);
  }
  view.setUint32(at + 44, vertexCount, true);
  view.setUint32(at + 48, indexCount, true);
  let cursor = at + INDEXED_HEADER;
  if (mapped) {
    writeMapping(view, cursor, region);
    cursor += INLINE_MAPPING;
  }
  // The corners of a mesh that stays at its place are the same bytes. Like a quad it gets a copy of them once it is
  // drawn there for the second time.
  const kept = known?.draws[known.used], isKept = kept !== undefined && samePlace(kept, cmd.matrix, uv, mapped);
  if (isKept && kept.bytes !== undefined) bytes.set(kept.bytes, cursor);
  else {
    const withLight = (draw.kind & VERTEX_LIGHT) !== 0, withDark = (draw.kind & VERTEX_DARK) !== 0;
    const stride = INDEXED_VERTEX + (withLight ? 16 : 0) + (withDark ? 12 : 0);
    if (!writeLanes(view, cursor, stride, geometry, cmd.matrix, uv, mapped, withLight, withDark))
      writeCorners(view, cursor, stride, geometry, cmd.matrix, uv, mapped, withLight, withDark);
    if (known) known.draws[known.used] = {matrix: cmd.matrix, uv, mapped, bytes: isKept ?
      bytes.slice(cursor, cursor + stride*vertexCount + 4*indexCount) : undefined};
  }
  if (known) known.used++;
}
/**
 * Writes the corners and the triangles of a mesh whose numbers are in typed arrays and in range. Tells of any other that
 * it is not, for `writeCorners` to say what is wrong with it.
 */
function writeLanes(view, at, stride, {vertexCount, positions, uvs, lightColors, darkColors, indices}, {a, b, c, d, tx, ty}, uv, mapped, withLight, withDark) {
  if (!(indices instanceof Uint16Array || indices instanceof Uint32Array) || !(positions instanceof Float32Array) || largest(indices) >= vertexCount ||
      !isUnit(uvs) || (withLight && !isUnit(lightColors)) || (withDark && !isUnit(darkColors))) return false;
  // Every machine that a player runs on has its numbers in the order of the packet.
  const floats = new Float32Array(view.buffer), step = stride / 4;
  // Reading a float of 32 bits calls the engine there, and reading one of 64 does not.
  const place = new Float64Array(positions), part = new Float64Array(uvs), light = withLight ? new Float64Array(lightColors) : undefined;
  const dark = withDark ? new Float64Array(darkColors) : undefined, darkAt = withLight ? 8 : 4;
  // Trimmed margins and quarter-turns must be resolved after interpolation
  // in the shader. A plain crop can be expressed directly in page UVs.
  const left = mapped ? 0 : uv[0], top = mapped ? 0 : uv[1], wide = mapped ? 1 : uv[2]-uv[0], high = mapped ? 1 : uv[3]-uv[1];
  let to = at / 4;
  for (let i = 0; i < vertexCount; i++, to += step) {
    const j = i*2, x = place[j], y = place[j + 1], px = a*x + c*y + tx, py = b*x + d*y + ty;
    if (!(px >= -16777216 && px <= 16777216 && py >= -16777216 && py <= 16777216)) return false;
    floats[to] = px;
    floats[to + 1] = py;
    floats[to + 2] = left + part[j]*wide;
    floats[to + 3] = top + part[j + 1]*high;
    if (withLight) {
      const k = i*4;
      floats[to + 4] = light[k];
      floats[to + 5] = light[k + 1];
      floats[to + 6] = light[k + 2];
      floats[to + 7] = light[k + 3];
    }
    if (withDark) for (let channel = 0; channel < 3; channel++) floats[to + darkAt + channel] = dark[i*3 + channel];
  }
  new Uint32Array(view.buffer).set(indices, to);
  return true;
}
/** Writes the corners and the triangles of any mesh number by number, and refuses one that has a number out of range. */
function writeCorners(view, cursor, stride, geometry, {a, b, c, d, tx, ty}, uv, mapped, withLight, withDark) {
  const {vertexCount, indexCount, positions, uvs, lightColors, darkColors, indices} = geometry;
  for (let i = 0; i < vertexCount; i++, cursor += stride) {
    const x = positions[i*2], y = positions[i*2 + 1];
    const px = a*x + c*y + tx, py = b*x + d*y + ty;
    const u = uvs[i*2], v = uvs[i*2 + 1];
    if (!(px >= -16777216 && px <= 16777216 && py >= -16777216 && py <= 16777216 && u >= 0 && u <= 1 && v >= 0 && v <= 1))
      throw new RangeError('Invalid project mesh coordinates');
    if (withLight) for (let channel = 0; channel < 4; channel++) {
      const light = lightColors[i*4 + channel];
      if (!(light >= 0 && light <= 1))throw new Error('Unsupported project mesh vertex tint');
      view.setFloat32(cursor + INDEXED_VERTEX + 4*channel, light, true);
    }
    if (withDark) for (let channel = 0; channel < 3; channel++) {
      const dark=darkColors[i*3+channel];
      if(!(dark>=0&&dark<=1))throw new Error('Unsupported project mesh vertex tint');
      view.setFloat32(cursor+INDEXED_VERTEX+(withLight?16:0)+4*channel,dark,true);
    }
    view.setFloat32(cursor, px, true);
    view.setFloat32(cursor + 4, py, true);
    view.setFloat32(cursor + 8, mapped ? u : uv[0] + u*(uv[2]-uv[0]), true);
    view.setFloat32(cursor + 12, mapped ? v : uv[1] + v*(uv[3]-uv[1]), true);
  }
  for (let i = 0; i < indexCount; i++, cursor += 4) {
    const index = indices[i];
    if (!Number.isInteger(index) || index < 0 || index >= vertexCount) throw new RangeError('Invalid project mesh index');
    view.setUint32(cursor, index, true);
  }
}

// Captured region table entries can be recreated on every frame. The encoded UVs
// depend on their values, the source dimensions and the current resident slot.
function sameRegion(a, b) {
  return a === b || (a && b && a.quarterTurn === b.quarterTurn &&
    a.trimX === b.trimX && a.trimY === b.trimY &&
    a.logicalWidth === b.logicalWidth && a.logicalHeight === b.logicalHeight &&
    Object.is(a.packed.x, b.packed.x) && Object.is(a.packed.y, b.packed.y) &&
    Object.is(a.packed.width, b.packed.width) && Object.is(a.packed.height, b.packed.height));
}

function canReuse(saved, cmd, material, frame, slots) {
  if (saved.command !== cmd || saved.material !== material ||
      saved.width !== frame.width || saved.height !== frame.height) return false;
  if (cmd.kind === 'rect') return true;
  const region = frame.regions[cmd.regionIndex];
  if (!sameRegion(saved.region, region)) return false;
  const page = frame.pages[region.pageIndex]?.source;
  return page && saved.slot === slots[region.pageIndex] &&
    saved.pageWidth === page.width && saved.pageHeight === page.height;
}

// Only the project player feeds this encoder immutable Engine captures. A command
// can keep its identity while its material, atlas entry or page binding changes.
export function createCapturedProjectEncoder({subtreeEffects = true, alphaMask = false, affineClip = false, spineTintScreen=false, groupErase=false, shaders} = {}) {
  let table;
  const records = [], meshes = createMeshRecords();
  const clear = () => { records.length = 0; meshes.clear(); };
  return {
    encode(frame, frameId, pageIds) {
      meshes.begin();
      try { return encode(frame, frameId, pageIds, records, subtreeEffects, alphaMask, affineClip, spineTintScreen===true, groupErase===true, meshes, shaders, frame.shaders && shaders ? table ??= new Float32Array(4*SHADER_VECTORS) : undefined); }
      catch (error) { clear(); throw error; }
    },
    clear
  };
}

// pageIds is the project's Map from the original ImageData2D object to the
// resident slot uploaded by its native host. Capture-local page order can vary.
export function encodeProjectFrame(frame, frameId, pageIds, {alphaMask = false, affineClip = false, spineTintScreen=false, groupErase=false, shaders} = {}) {
  return encode(frame, frameId, pageIds, undefined, true, alphaMask, affineClip, spineTintScreen===true, groupErase===true, undefined, shaders, frame.shaders && shaders ? new Float32Array(4*SHADER_VECTORS) : undefined);
}

function encode(frame, frameId, pageIds, records, subtreeEffects = true, alphaMask = false, affineClip = false, spineTintScreen=false, groupErase=false, meshes, shaders, table) {
  if (frame.profile !== 'egret.shared-frame2d/1' || frame.colorRecipe !== 'egret.linear-srgb-pma/1' ||
      frame.targetRepresentation !== 'egret.srgb-pma8-target/1' ||
      !(frame.outputAlpha === 'premultiplied' || (frame.outputAlpha === 'opaque' && frame.clearAlpha === 1)))
    throw new Error('Unsupported project frame profile');
  if (!Number.isInteger(frameId) || frameId < 0 || frameId > 0xffffffff ||
      [frame.width, frame.height].some(v => !Number.isInteger(v) || v < 1 || v > 16384))
    throw new RangeError('Invalid project frame header');
  frame = asEgret5Drew(frame);
  // A picture that a shader reads as data is a page of its own for an engine and the same one for a player.
  const used = new Set(), shared = new Set(frame.pages.filter(page => page.encoding === 'data').map(page => page.source));
  const slots = frame.pages.map(page => {
    // Native players upload and sample RGBA pages only. A page of compressed blocks, a KTX2 picture the browser
    // transcoded for its GPU, has no pixels for them: the frame is refused, naming what to change.
    if (page.compressedSource !== undefined)
      throw new Error('Unsupported compressed project page: native players replay RGBA pages only; load PNG pictures, ' +
        'or KTX2 pictures with no compressed formats (ktx2 formats: []), for a native player');
    const {source, builtin} = page;
    // A normal 1×1 white texture is still owned by the game. Only the vector
    // capture's dedicated page is supplied by the native renderer at slot zero.
    if (builtin === 'solid-white' && source.width === 1 && source.height === 1) return 0;
    const slot = pageIds.get(source);
    if (!Number.isInteger(slot) || slot < 1 || slot > 255 || (used.has(slot) && !shared.has(source))) throw new Error('Invalid or missing project page');
    if (!Number.isSafeInteger(source.width) || !Number.isSafeInteger(source.height) ||
        source.width < 1 || source.height < 1) throw new RangeError('Invalid project page size');
    used.add(slot);
    return slot;
  });
  const flags = [];
  // Without programs the host draws no shader, and every draw is a plain one.
  const shaderPlan = table && planShaders(frame, slots, shaders, table), uses = shaderPlan && new Map();
  let clipTable,clipPlans;
  const affinePlan=clips=>{
    if(affineClip!==true||!clips.some(nonAxisClip))return undefined;
    clipTable??=createProjectClipTable();
    return clipTable.plan(clips,clipBounds(clips.filter(clip=>!nonAxisClip(clip)),frame.width,frame.height));
  };
  let count = 0, needsTypedDraws = false;
  let groups, stack, groupCount = 0, markerBytes = 0, markerCount = 0, shaderBytes = 0;
  for (const command of frame.commands) {
    if (command.kind === 'barrier') {
      if (command.effect !== undefined && command.reason !== 'effect-enter')
        throw new Error('Unsupported project effect metadata on barrier: ' + command.reason);
      if (command.reason === 'effect-enter') {
        if (!subtreeEffects) throw new Error('Subtree effects require an EGR6-capable Android player');
        const effect = command.effect;
        if (!effect || !Array.isArray(effect.clips) || effect.clips.length > 8 ||
            !Number.isSafeInteger(command.boundaryId) || command.boundaryId < 0)
          throw new Error('Unsupported project effect boundary');
        groups ??= new Map();
        stack ??= [];
        if (++groupCount > MAX_EFFECT_GROUPS || stack.length >= MAX_EFFECT_DEPTH)
          throw new RangeError('Project effect group limit exceeded');
        const plan=affinePlan(effect.clips), clip=plan?.clip??clipBounds(effect.clips, frame.width, frame.height);
        const group = prepareProjectEffect(effect, clip, slots, alphaMask, plan?.id, shaderPlan && effect.shaders?.length ? shaderPlan.group(command, clip) : undefined);
        shaderPlan?.enter(group);
        stack.push(command.boundaryId);
        groups.set(command, group);
        markerBytes += group.length;
        shaderBytes += group.extra;
        markerCount++;
        needsTypedDraws = true;
      } else if (command.reason === 'effect-exit') {
        if (!stack?.length || stack.pop() !== command.boundaryId) throw new Error('Unbalanced project effect boundary');
        shaderPlan?.exit();
        markerBytes += 4;
        markerCount++;
      } else if (!barriers.has(command.reason)) throw new Error('Unsupported project barrier: ' + command.reason);
    } else if (command.kind === 'rect' || command.kind === 'image' || command.kind === 'mesh') {
      if (++count > MAX_QUADS) throw new RangeError('Project draw limit exceeded');
      const index = command.materialIndex;
      const policy = flags[index] ??= materialFlags(frame.materials[index],spineTintScreen,groupErase);
      // Outside a group it would cut through the stage, or the world under it.
      if ((policy & ERASE) && !stack?.length) throw new Error('Unsupported project eraser outside an effect group');
      const use = shaderPlan?.draw(command, SHADER_BLENDS[frame.materials[index].blend]);
      if (use) {
        uses.set(command, use);
        shaderBytes += SHADER_USE_BYTES;
        needsTypedDraws = true;
      }
      const plan=affinePlan(command.clips);
      if(plan){clipPlans??=new Map();clipPlans.set(command,plan);}
      if (command.kind === 'mesh' || policy !== 0) needsTypedDraws = true;
    } else throw new Error('Unsupported project draw: ' + command.kind);
  }
  if (stack?.length) throw new Error('Unclosed project effect boundary');
  const hasAffine=Boolean(clipTable?.length);
  const indexed = needsTypedDraws||hasAffine ? indexedLayout(frame, slots, flags, clipPlans,spineTintScreen,meshes,uses) : undefined;
  const hasShader = shaderPlan?.isUsed === true;
  const hasTint=Boolean(indexed?.tinted)||hasShader;
  const size = (indexed?.size ?? (HEADER + QUAD * count)) + markerBytes + (hasAffine?clipTable.byteLength:hasTint?8:0);
  if (size > MAX_FRAME_BYTES) throw new RangeError('Project frame byte limit exceeded');
  const buffer = new ArrayBuffer(size + shaderBytes + (shaderPlan?.byteLength ?? 0));
  const view = new DataView(buffer);
  const clear = rgb(frame.clearColor)*256 + Math.round(unit(frame.clearAlpha)*255);
  [hasShader ? SHADER_MAGIC : hasTint ? SPINE_TINT_MAGIC : hasAffine ? AFFINE_MAGIC : groups ? EFFECT_MAGIC : indexed?.extended ? MATERIAL_FRAME_MAGIC : indexed ? INDEXED_FRAME_MAGIC : PROJECT_FRAME_MAGIC, frameId, frame.width, frame.height, clear, count + markerCount]
    .forEach((value, i) => view.setUint32(i*4, value, true));
  const bytes = new Uint8Array(buffer);
  if (records) records.length = count;
  let base = HEADER, index = 0;
  if(hasAffine)base=clipTable.write(view,base);
  else if(hasTint){view.setUint32(base,0,true);view.setUint32(base+4,8,true);base+=8;}
  let atlasWords;
  for (const cmd of frame.commands) {
    if (cmd.kind === 'barrier') {
      if (cmd.reason === 'effect-enter') {
        const group = groups.get(cmd);
        writeEffectEnter(view, base, group);
        base += group.length + group.extra;
      } else if (cmd.reason === 'effect-exit') {
        view.setUint32(base, EFFECT_EXIT, true);
        base += 4;
      }
      continue;
    }
    const material = frame.materials[cmd.materialIndex];
    const saved = records?.[index];
    const draw = indexed?.draws[index];
    const clipPlan=clipPlans?.get(cmd);
    index++;
    if (draw) {
      view.setUint32(base, draw.kind, true);
      let tail=base+draw.length;
      if (draw.shader) writeShaderUse(view, tail -= SHADER_USE_BYTES, draw.shader, (material.codeFilter === true && (draw.kind & LINEAR) ? SHADER_CODES : 0) |
        (draw.shader.softens && draw.texture?.slot > 0 && shaders.softened?.(draw.texture.slot) ? SHADER_SOFT_PICTURE : 0) |
        (draw.shader.softens && material.blend === 'normal' ? SHADER_SOFT_RESULT : 0));
      if(draw.kind&MATERIAL_TINT){tail-=28;[...material.light,...material.dark].forEach((v,i)=>view.setFloat32(tail+4*i,v,true));}
      if(draw.clipId)view.setUint32(tail-4,draw.clipId,true);
      if (draw.geometry) {
        // Mesh deformation may replace the geometry table entry on each frame.
        // What is kept of a mesh is kept by its geometry, and not by its ordinal as a quad is.
        writeMesh(view, bytes, base, cmd, draw, frame, clipPlan);
        if (records) records[index - 1] = undefined;
        base += draw.length;
        continue;
      }
      base += 4;
      if (draw.texture?.mapped) writeMapping(view, base + QUAD, draw.texture.region);
    }
    if (saved && canReuse(saved, cmd, material, frame, slots)) {
      bytes.set(saved.bytes, base);
      if (saved.mapped && !indexed) atlasWords = appendAtlasMapping(atlasWords, index - 1, saved.region);
      base += draw ? draw.length - 4 : QUAD;
      continue;
    }
    let region, page, mapped = false;
    let slot = 0, color = 0xffffff, opacity = unit(cmd.opacity), uv = [0, 0, 1, 1];
    if (cmd.kind === 'rect') {
      color = rgb(cmd.fillColor);
      opacity *= unit(cmd.fillAlpha);
    } else {
      ({region, page, mapped, uv, slot} = draw?.texture ?? textureBinding(frame, cmd, material, slots));
      if (mapped && !indexed) atlasWords = appendAtlasMapping(atlasWords, index - 1, region);
    }
    view.setUint8(base, slot);
    view.setUint8(base+1, color >>> 16);
    view.setUint8(base+2, color >>> 8);
    view.setUint8(base+3, color);
    const floats = [opacity, ...corners(cmd.matrix, cmd.rect), ...uv, ...(clipPlan?.clip??clipBounds(cmd.clips, frame.width, frame.height))];
    floats.forEach((v, i) => view.setFloat32(base+4+i*4, v, true));
    if (records) {
      // A changing ordinal keeps only its command identity. Pay for a private
      // byte copy once the same immutable command recurs at that ordinal.
      if (saved === cmd || saved?.command === cmd) {
        const recordBytes = saved === cmd ? new Uint8Array(QUAD) : saved.bytes;
        recordBytes.set(bytes.subarray(base, base + QUAD));
        records[index - 1] = {command: cmd, material, region, mapped, width: frame.width, height: frame.height,
          slot, pageWidth: page?.width, pageHeight: page?.height, bytes: recordBytes};
      } else records[index - 1] = cmd;
    }
    base += draw ? draw.length - 4 : QUAD;
  }
  if (hasShader) shaderPlan.write(view, base);
  if (!atlasWords) return bytes;
  const packet = new Uint8Array(bytes.length + atlasWords.length * 4);
  packet.set(bytes);
  const output = new DataView(packet.buffer);
  output.setUint32(0, ATLAS_FRAME_MAGIC, true);
  for (let i = 0; i < atlasWords.length; i++) output.setUint32(bytes.length + 4*i, atlasWords[i], true);
  return packet;
}
