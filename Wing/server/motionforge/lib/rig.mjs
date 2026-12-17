// SPDX-License-Identifier: Apache-2.0
// Builds a Spine-format skeleton from separated parts and compiled motion: bones from the part hierarchy, a weighted
// mesh per part, packed atlas pages, and the motion's timelines. Spine 4.3 by default; 4.1 for runtimes that need it.
import { encodePng } from './png.mjs';
import { createRaster, resize } from './raster.mjs';

export const ATLAS_LIMIT = 2048;
export const BORDER = 2;
const IDENTIFIER = /^[a-z][a-z0-9_]*$/;
/** The version header written for each target: the Spine Core release the output is checked against. */
export const SPINE_HEADERS = { '4.3': '4.3.13', 4.1: '4.1.24' };

function fail(message) {
  throw new Error('Rig: ' + message);
}
const round = (value, places = 5) => {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale || 0;
};
const finite = value => typeof value === 'number' && Number.isFinite(value);
const smoothstep = progress => {
  const t = Math.max(0, Math.min(1, progress));
  return t * t * (3 - 2 * t);
};
/** From image pixels (y down) to Spine units (y up) relative to an origin. */
const delta = (point, origin, scale) => [round((point[0] - origin[0]) * scale), round((origin[1] - point[1]) * scale)];

/** Parts with parents first. A part may hang from another part's end bone (its `mesh_joint`), e.g. a held item. */
function orderBones(parts) {
  const pending = new Map(parts.map(part => [part.name, part]));
  if (pending.size !== parts.length || pending.has('root')) fail('part names must be unique and not root');
  const ordered = [],
    available = new Set([null]);
  while (pending.size) {
    const ready = [...pending.values()].filter(part => available.has(part.parent ?? null));
    if (!ready.length) fail('parts have a missing parent or a cycle: ' + [...pending.keys()].join(', '));
    for (const part of ready) {
      ordered.push(part);
      available.add(part.name);
      if (part.mesh_joint) available.add(part.mesh_joint.name);
      pending.delete(part.name);
    }
  }
  return ordered;
}
function coordinates(length, pivot, radius) {
  const sections = Math.max(4, Math.min(16, Math.ceil(length / 110)));
  const values = new Set();
  for (let i = 0; i <= sections; i++) values.add(round(i / sections, 6));
  for (const step of [-1, 0, 1]) {
    const value = (pivot + step * radius * 0.6) / length;
    if (value >= 0 && value <= 1) values.add(round(value, 6));
  }
  return [...values].sort((a, b) => a - b);
}
function sharedCoordinates(start, span, step) {
  const result = [0];
  for (let p = (Math.floor(start / step) + 1) * step; p < start + span; p += step)
    result.push(round((p - start) / span, 7));
  result.push(1);
  return result;
}
function meshJoint(part, boneIds) {
  const joint = part.mesh_joint;
  const { name, pivot, towards, transition, grid } = joint;
  if (!IDENTIFIER.test(name) || boneIds.has(name)) fail('mesh joint name is invalid or repeated: ' + name);
  if (
    ![...pivot, ...towards, transition].every(finite) ||
    (pivot[0] === towards[0] && pivot[1] === towards[1]) ||
    transition <= 0 ||
    !Number.isInteger(grid) ||
    grid <= 0
  )
    fail('mesh joint needs distinct finite points, a positive transition and a positive integer grid: ' + name);
  const mask = joint.maskTransition;
  if (
    mask !== undefined &&
    (!['x', 'y'].includes(mask.axis) || !finite(mask.start) || !finite(mask.end) || mask.start === mask.end)
  )
    fail('mesh joint mask needs an axis and two different ends: ' + name);
  return joint;
}
/** Whether any pixel of the area, clamped to the image, is not fully transparent. */
function anyAlpha(image, left, top, right, bottom) {
  const x0 = Math.max(0, left),
    y0 = Math.max(0, top),
    x1 = Math.min(image.width, right),
    y1 = Math.min(image.height, bottom);
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) if (image.data[(y * image.width + x) * 4 + 3]) return true;
  return false;
}

/** One part's mesh: a grid over its crop, weighted between its bone, an optional end bone and its parent. */
function makeMesh(spec, sprite, part, pivots, boneIds, scale, sharedGrid) {
  const { name, parent = null } = part;
  const groundPin = part.ground_pin,
    anchor = part.joint_anchor,
    joint = part.mesh_joint,
    binding = part.binding ?? 'weighted';
  const [px, py] = pivots.get(name);
  const { left, top, width, height } = spec;
  const radius = part.joint_radius ?? 115;
  if (!(radius > 0)) fail('joint radius must be positive: ' + name);
  // A sliding tip follows its part and distal bone. Blending its root back
  // into the parent would pin vertices during extension and fold the mesh.
  if (binding === 'sliding' && (!joint || !parent || anchor || groundPin || sharedGrid))
    fail('a sliding part requires a parent and its own tip joint: ' + name);
  if (binding !== 'weighted' && binding !== 'rigid' && binding !== 'sliding')
    fail('unknown binding ' + binding + ' on ' + name);
  if (binding === 'rigid' && (groundPin || anchor || joint || sharedGrid))
    fail('a rigid part cannot also deform, pin to the ground or blend a joint: ' + name);
  let ax, ay, dx, dy, lengthSquared, fixed, free;
  if (anchor) {
    [ax, ay] = anchor.start;
    const [bx, by] = anchor.end;
    [fixed, free] = anchor.fade;
    dx = bx - ax;
    dy = by - ay;
    lengthSquared = dx * dx + dy * dy;
    if (
      parent === null ||
      ![ax, ay, bx, by, fixed, free].every(finite) ||
      lengthSquared === 0 ||
      !(fixed >= 0 && fixed < free)
    )
      fail('a joint anchor needs a parent, a segment and increasing fade distances: ' + name);
  }
  let jx,
    jy,
    ux,
    uy,
    transition,
    mask,
    maskAxis,
    maskStart,
    maskSpan,
    grid = sharedGrid;
  if (joint) {
    [jx, jy] = pivots.get(joint.name);
    const [tx, ty] = joint.towards;
    const length = Math.hypot(tx - jx, ty - jy);
    ux = (tx - jx) / length;
    uy = (ty - jy) / length;
    transition = joint.transition;
    grid ||= joint.grid;
    mask = joint.maskTransition;
    if (mask) {
      maskAxis = mask.axis === 'y' ? 1 : 0;
      maskStart = mask.start;
      maskSpan = mask.end - mask.start;
    }
  }
  let xs, ys;
  if (binding === 'rigid') xs = ys = [0, 1];
  else if (grid) {
    xs = sharedCoordinates(left, width, grid);
    ys = sharedCoordinates(top, height, grid);
  } else {
    xs = coordinates(width, px - left, radius);
    ys = coordinates(height, py - top, radius);
  }
  if (groundPin) {
    const [start, end] = groundPin;
    if (parent !== null || !(top <= start && start < end && end <= top + height))
      fail('a ground pin must lie within the height of a root part: ' + name);
    ys = [...new Set([...ys, round((start - top) / height, 6), round((end - top) / height, 6)])].sort((a, b) => a - b);
  }
  const columns = xs.length,
    rows = ys.length;
  const hull = [];
  for (let c = 0; c < columns; c++) hull.push([c, 0]);
  for (let r = 1; r < rows; r++) hull.push([columns - 1, r]);
  for (let c = columns - 2; c >= 0; c--) hull.push([c, rows - 1]);
  for (let r = rows - 2; r > 0; r--) hull.push([0, r]);
  const grid2 = [...hull];
  for (let r = 1; r < rows - 1; r++) for (let c = 1; c < columns - 1; c++) grid2.push([c, r]);
  const index = new Map(grid2.map(([c, r], i) => [c + ',' + r, i]));
  const vertices = [],
    uvs = [];
  for (const [c, r] of grid2) {
    const u = xs[c],
      v = ys[r];
    const point = [left + width * u, top + height * v];
    uvs.push(u, v);
    let weight = 1;
    if (anchor) {
      const rx = point[0] - ax,
        ry = point[1] - ay;
      const projection = Math.max(0, Math.min(1, (rx * dx + ry * dy) / lengthSquared));
      const distance = Math.hypot(rx - projection * dx, ry - projection * dy);
      weight = smoothstep((distance - fixed) / (free - fixed));
    } else if (parent !== null && binding === 'weighted') {
      weight = 0.1 + 0.9 * smoothstep(Math.hypot(point[0] - px, point[1] - py) / radius);
    } else if (groundPin) {
      weight = 1 - smoothstep((point[1] - groundPin[0]) / (groundPin[1] - groundPin[0]));
    }
    weight = round(weight);
    const influences = [];
    let distal = 0;
    if (joint) {
      const projection = (point[0] - jx) * ux + (point[1] - jy) * uy;
      let fraction = smoothstep(projection / transition + 0.5);
      if (mask) fraction *= smoothstep((point[maskAxis] - maskStart) / maskSpan);
      distal = round(weight * fraction);
      if (distal) influences.push(boneIds.get(joint.name), ...delta(point, pivots.get(joint.name), scale), distal);
    }
    if (weight > distal)
      influences.push(boneIds.get(name), ...delta(point, pivots.get(name), scale), round(weight - distal));
    if (weight < 1) {
      const holder = parent ?? 'root';
      influences.push(boneIds.get(holder), ...delta(point, pivots.get(holder), scale), round(1 - weight));
    }
    vertices.push(influences.length / 4, ...influences);
  }
  const triangles = [];
  // Cells that stay fully transparent beyond the filtering margin are left out of a jointed mesh.
  const prune = joint && anyAlpha(sprite, 0, 0, sprite.width, sprite.height);
  for (let r = 0; r + 1 < rows; r++)
    for (let c = 0; c + 1 < columns; c++) {
      if (
        prune &&
        !anyAlpha(
          sprite,
          Math.floor(xs[c] * sprite.width) - BORDER,
          Math.floor(ys[r] * sprite.height) - BORDER,
          Math.ceil(xs[c + 1] * sprite.width) + BORDER,
          Math.ceil(ys[r + 1] * sprite.height) + BORDER
        )
      )
        continue;
      const tl = index.get(c + ',' + r),
        tr = index.get(c + 1 + ',' + r),
        bl = index.get(c + ',' + (r + 1)),
        br = index.get(c + 1 + ',' + (r + 1));
      triangles.push(tl, bl, tr, tr, bl, br);
    }
  return { type: 'mesh', uvs, triangles, vertices, hull: hull.length, width: sprite.width, height: sprite.height };
}

/** Projects the head's pixels onto a shallow surface to turn it a few degrees without new art. */
function surfaceDepth(x, y, surface) {
  const [cx, cy] = surface.center,
    [rx, ry] = surface.radii;
  return surface.depth * Math.exp(-0.5 * (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2));
}
function project(x, y, angle, profile, scale) {
  const [cx, cy] = profile.center,
    [start, end] = profile.neckFade;
  if (y >= end) return [0, 0];
  const offsetX = x - cx,
    offsetY = y - cy;
  const z = surfaceDepth(x, y, profile) + surfaceDepth(x, y, profile.nose);
  const sine = Math.sin(angle),
    cosine = Math.cos(angle);
  const turnedX = offsetX * cosine + z * sine,
    turnedZ = z * cosine - offsetX * sine;
  if (profile.focalLength <= Math.max(z, turnedZ)) fail('head turn depth exceeds the perspective');
  const perspective = (profile.focalLength - z) / (profile.focalLength - turnedZ);
  const fade = Math.min(1, (end - y) / (end - start));
  const factor = fade * fade * (3 - 2 * fade) * scale;
  return [round((turnedX * perspective - offsetX) * factor), round((offsetY - offsetY * perspective) * factor)];
}
function yawTimelines(keys, meshes, profile, scale) {
  if (
    keys.length < 2 ||
    keys[0][0] !== 0 ||
    keys[0][1] !== 0 ||
    keys.at(-1)[1] !== 0 ||
    !keys.flat().every(finite) ||
    keys.some((key, i) => i > 0 && key[0] <= keys[i - 1][0])
  )
    fail('head turn keys must start and end at zero with increasing times');
  const result = {};
  for (const [slot, attachments] of Object.entries(meshes)) {
    result[slot] = {};
    for (const [attachment, { mesh, bounds }] of Object.entries(attachments)) {
      const frames = keys.map(([time, degrees], i) => {
        const frame = { time };
        if (degrees !== 0) {
          const values = [];
          let cursor = 0;
          for (let v = 0; v < mesh.uvs.length; v += 2) {
            const count = mesh.vertices[cursor];
            // Weighted deform keys hold one local offset per influence.
            const offset = project(
              bounds.left + mesh.uvs[v] * bounds.width,
              bounds.top + mesh.uvs[v + 1] * bounds.height,
              (degrees * Math.PI) / 180,
              profile,
              scale
            );
            for (let k = 0; k < count; k++) values.push(...offset);
            cursor += 1 + count * 4;
          }
          frame.vertices = values;
        }
        if (i + 1 < keys.length) {
          const step = keys[i + 1][0] - time;
          frame.curve = [round(time + 0.3 * step), 0, round(time + 0.7 * step), 1];
        }
        return frame;
      });
      result[slot][attachment] = { deform: frames };
    }
  }
  return { default: result };
}

/**
 * Builds the skeleton and its atlas in memory.
 * @param {object} manifest - `{width, height, parts}` of separated parts, back to front (see the art reference).
 * @param {(file: string) => {width:number,height:number,data:Uint8Array}} readPart - a part's RGBA image.
 * @param {{events?: object, animations: object, headYaw?: object}} motion - compiled motion.
 * @param {{scale: number, stem: string, spine?: '4.3'|'4.1', native?: boolean}} options
 * @returns {{skeleton: object, files: Map<string, Uint8Array|string>, bones: number, clips: number}}
 */
export function buildRig(manifest, readPart, motion, { scale, stem, spine = '4.3', native = false }) {
  if (!finite(scale) || scale <= 0) fail('scale must be positive');
  if (!/^[a-z][a-z0-9_-]{0,63}$/.test(stem)) fail('the name uses lowercase ASCII letters, digits, - and _');
  if (!native && !(spine in SPINE_HEADERS)) fail('Spine target must be 4.3 or 4.1');
  const parts = manifest.parts;
  if (!Array.isArray(parts) || !parts.length) fail('the part manifest is empty');
  const ordered = orderBones(parts);
  const origin = [manifest.width / 2, manifest.height];
  const pivots = new Map([['root', origin]]);
  const boneIds = new Map([['root', 0]]);
  const bones = [{ name: 'root' }];
  // Each part's bone, then its end bone if it has one, so a part hung from an end bone finds its parent placed.
  for (const part of ordered) {
    if (!IDENTIFIER.test(part.name)) fail('invalid part name ' + part.name);
    if (!Array.isArray(part.pivot) || part.pivot.length !== 2 || !part.pivot.every(finite))
      fail('part needs a pivot: ' + part.name);
    const parent = part.parent ?? 'root';
    pivots.set(part.name, part.pivot);
    boneIds.set(part.name, bones.length);
    const [x, y] = delta(part.pivot, pivots.get(parent), scale);
    bones.push({ name: part.name, parent, x, y });
    if (part.mesh_joint) {
      const joint = meshJoint(part, boneIds);
      if (parts.some(other => other.name === joint.name)) fail('an end bone takes the name of a part: ' + joint.name);
      pivots.set(joint.name, joint.pivot);
      boneIds.set(joint.name, bones.length);
      const [jx, jy] = delta(joint.pivot, part.pivot, scale);
      bones.push({ name: joint.name, parent: part.name, x: jx, y: jy });
    }
  }
  const profile = motion.headYaw;
  const yawSlots = new Set(profile ? profile.slots : []);
  const slots = [],
    textures = new Map(),
    attachments = {},
    yawMeshes = {};
  for (const part of parts) {
    const { name } = part;
    slots.push({ name, bone: name, attachment: name });
    const slotAttachments = {};
    const variants = part.variants ?? {};
    if (name in variants) fail('a variant replaces the default attachment of ' + name);
    for (const [key, spec] of [[name, part], ...Object.entries(variants).map(([k, v]) => [k, { ...part, ...v }])]) {
      if (!IDENTIFIER.test(key)) fail('invalid attachment name ' + key);
      const texture = key === name ? name : name + '__' + key;
      if (textures.has(texture)) fail('repeated texture name ' + texture);
      const source = readPart(spec.file);
      if (source.width !== spec.width || source.height !== spec.height)
        fail('part image size differs from the manifest: ' + spec.file);
      const width = Math.max(1, Math.round(spec.width * scale)),
        height = Math.max(1, Math.round(spec.height * scale));
      const image = width === source.width && height === source.height ? source : resize(source, width, height);
      const mesh = makeMesh(spec, image, part, pivots, boneIds, scale, yawSlots.has(name) ? profile.grid : undefined);
      if (key !== name) mesh.path = texture;
      textures.set(texture, image);
      slotAttachments[key] = mesh;
      if (yawSlots.has(name)) (yawMeshes[name] ??= {})[key] = { mesh, bounds: spec };
    }
    attachments[name] = slotAttachments;
  }
  const animations = structuredClone(motion.animations);
  const events = structuredClone(motion.events ?? {});
  for (const [action, timelines] of Object.entries(animations)) {
    for (const bone of Object.keys(timelines.bones ?? {}))
      if (!boneIds.has(bone)) fail(action + ' names a bone the rig does not have: ' + bone);
    for (const frame of timelines.events ?? [])
      if (!(frame.name in events)) fail(action + ' names an undefined event: ' + frame.name);
    for (const [slot, data] of Object.entries(timelines.slots ?? {})) {
      if (!(slot in attachments)) fail(action + ' names a slot the rig does not have: ' + slot);
      for (const frame of data.attachment ?? [])
        if (frame.name !== null && frame.name !== undefined && !(frame.name in attachments[slot]))
          fail(action + ' shows an attachment the slot does not have: ' + slot + '/' + frame.name);
    }
  }
  let inspection;
  if (profile) {
    const [start, end] = profile.neckFade;
    if (!(start < end) || !(profile.grid > 0) || [...profile.radii, ...profile.nose.radii].some(r => !(r > 0)))
      fail('head turn grid, radii and neck fade are invalid');
    for (const [name, keys] of Object.entries(profile.angles)) {
      if (!(name in animations)) fail('head turn names a clip the motion does not have: ' + name);
      // A clip lasts until its last key, so a turn that ran past it would lengthen it.
      let length = 0;
      const visit = value => {
        if (Array.isArray(value)) value.forEach(visit);
        else if (value && typeof value === 'object') {
          if (typeof value.time === 'number') length = Math.max(length, value.time);
          Object.values(value).forEach(visit);
        }
      };
      visit(animations[name]);
      if (keys.length && keys.at(-1)[0] > length + 1e-6)
        fail('head turn keys of ' + name + ' run to ' + keys.at(-1)[0] + ' s, past the clip (' + length + ' s)');
      const timelines = yawTimelines(keys, yawMeshes, profile, scale).default;
      const target = ((animations[name].attachments ??= {}).default ??= {});
      for (const [slot, entries] of Object.entries(timelines))
        for (const [attachment, value] of Object.entries(entries))
          Object.assign(((target[slot] ??= {})[attachment] ??= {}), value);
    }
    const angle = profile.inspectionAngle;
    inspection = {
      turn_preview: {
        attachments: yawTimelines(
          [
            [0, 0],
            [1, -angle],
            [2, 0],
            [3, angle],
            [4, 0]
          ],
          yawMeshes,
          profile,
          scale
        )
      }
    };
  }
  const left = Math.min(...parts.map(p => p.left)),
    right = Math.max(...parts.map(p => p.left + p.width));
  const top = Math.min(...parts.map(p => p.top)),
    bottom = Math.max(...parts.map(p => p.top + p.height));
  const [x, y] = delta([left, bottom], origin, scale);
  const skeleton = {
    ...(native ? { format: 'egret.bones/1' } : {}),
    skeleton: {
      ...(native ? {} : { spine: SPINE_HEADERS[spine], images: './images/' }),
      fps: 30,
      x,
      y,
      width: round((right - left) * scale),
      height: round((bottom - top) * scale)
    },
    bones,
    slots,
    skins: [{ name: 'default', attachments }],
    ...(Object.keys(events).length ? { events } : {}),
    animations
  };
  const files = new Map();
  for (const [file, bytes] of packTextures(textures, stem)) files.set('runtime/' + file, bytes);
  // Native projects publish the document with Wing metadata after playback QA. They only need the atlas pages.
  if (native) return { skeleton, files, bones: bones.length, clips: Object.keys(animations).length };
  const text = JSON.stringify(skeleton, null, 2) + '\n';
  files.set('runtime/' + stem + '.json', text);
  files.set('editor/' + stem + '.json', text);
  for (const [name, image] of textures) files.set('editor/images/' + name + '.png', encodePng(image));
  if (inspection)
    files.set('runtime/' + stem + '-turn.json', JSON.stringify({ ...skeleton, animations: inspection }) + '\n');
  return { skeleton, files, bones: bones.length, clips: Object.keys(animations).length };
}

/**
 * A copy of a part whose fully transparent pixels take the colour of the nearest visible pixel, alpha unchanged. The
 * pages are not premultiplied, so linear filtering at an edge mixes in the colour of the transparent texels beside it:
 * black there would draw a dark fringe around every part.
 */
function spreadColour(image) {
  const out = { width: image.width, height: image.height, data: Uint8Array.from(image.data) };
  const count = image.width * image.height;
  const queue = new Int32Array(count);
  const filled = new Uint8Array(count);
  let head = 0,
    tail = 0;
  for (let i = 0; i < count; i++)
    if (out.data[i * 4 + 3] > 0) {
      filled[i] = 1;
      queue[tail++] = i;
    }
  if (!tail) return out;
  while (head < tail) {
    const i = queue[head++],
      x = i % image.width,
      y = (i - x) / image.width;
    for (const j of [
      x > 0 ? i - 1 : -1,
      x + 1 < image.width ? i + 1 : -1,
      y > 0 ? i - image.width : -1,
      y + 1 < image.height ? i + image.width : -1
    ]) {
      if (j < 0 || filled[j]) continue;
      filled[j] = 1;
      out.data[j * 4] = out.data[i * 4];
      out.data[j * 4 + 1] = out.data[i * 4 + 1];
      out.data[j * 4 + 2] = out.data[i * 4 + 2];
      queue[tail++] = j;
    }
  }
  return out;
}

/** A part with its edge pixels repeated outward, so linear filtering at its border samples its own colour. */
function bleed(image) {
  const width = image.width + 2 * BORDER,
    height = image.height + 2 * BORDER;
  const out = createRaster(width, height);
  for (let y = 0; y < height; y++) {
    const sy = Math.min(image.height - 1, Math.max(0, y - BORDER));
    for (let x = 0; x < width; x++) {
      const sx = Math.min(image.width - 1, Math.max(0, x - BORDER));
      const from = (sy * image.width + sx) * 4,
        to = (y * width + x) * 4;
      out.data[to] = image.data[from];
      out.data[to + 1] = image.data[from + 1];
      out.data[to + 2] = image.data[from + 2];
      out.data[to + 3] = image.data[from + 3];
    }
  }
  return out;
}
/** Shelf packing, tallest first, into pages of at most ATLAS_LIMIT pixels; Spine 4.x atlas text beside the pages. */
export function packTextures(textures, stem) {
  const pages = [];
  let page = [],
    x = 0,
    y = 0,
    row = 0;
  const sorted = [...textures].sort((a, b) => b[1].height - a[1].height || (a[0] < b[0] ? -1 : 1));
  for (const [name, image] of sorted) {
    const padded = bleed(spreadColour(image));
    if (Math.max(padded.width, padded.height) > ATLAS_LIMIT)
      fail('part is larger than an atlas page: ' + name + '; use a smaller scale');
    if (x + padded.width > ATLAS_LIMIT) {
      x = 0;
      y += row;
      row = 0;
    }
    if (y + padded.height > ATLAS_LIMIT) {
      pages.push(page);
      page = [];
      x = y = row = 0;
    }
    page.push({ name, x, y, padded, image });
    x += padded.width;
    row = Math.max(row, padded.height);
  }
  pages.push(page);
  const files = new Map(),
    blocks = [];
  pages.forEach((placements, index) => {
    const file = stem + (index ? '-' + (index + 1) : '') + '.png';
    const width = Math.max(...placements.map(p => p.x + p.padded.width)),
      height = Math.max(...placements.map(p => p.y + p.padded.height));
    const sheet = createRaster(width, height);
    const lines = [file, 'size:' + width + ',' + height, 'filter:Linear,Linear', 'pma:false'];
    for (const { name, x: px, y: py, padded, image } of placements) {
      for (let row2 = 0; row2 < padded.height; row2++)
        sheet.data.set(
          padded.data.subarray(row2 * padded.width * 4, (row2 + 1) * padded.width * 4),
          ((py + row2) * width + px) * 4
        );
      lines.push(name, 'bounds:' + (px + BORDER) + ',' + (py + BORDER) + ',' + image.width + ',' + image.height);
    }
    files.set(file, encodePng(sheet));
    blocks.push(lines.join('\n'));
  });
  files.set(stem + '.atlas', blocks.join('\n\n') + '\n');
  return files;
}
