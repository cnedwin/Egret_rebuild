// SPDX-License-Identifier: Apache-2.0
// DragonBones 5.x local transforms follow Egret Migrate's first-party region profile.
// Convert at import time so the game needs only Wing's ordinary bones player.
import { createBonesRig } from './motionforge/lib/pose.mjs';

function fail(path, message) {
  throw Object.assign(new Error('DragonBones ' + path + ': ' + message), { status: 400, code: 'DRAGONBONES_IMPORT' });
}

function record(input, path, keys) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(input))
  )
    fail(path, 'expected a JSON object');
  for (const key of Object.keys(input)) {
    if (!keys.includes(key)) fail(path + '.' + key.slice(0, 64), 'unsupported field');
    if (input[key] === null && key !== 'tweenEasing') fail(path + '.' + key, 'unexpected null');
  }
  return input;
}

function list(input, path, limit) {
  if (!Array.isArray(input) || input.length > limit) fail(path, 'expected an array with at most ' + limit + ' entries');
  return input;
}

function name(input) {
  if (
    typeof input !== 'string' ||
    input.length > 128 ||
    !input ||
    input !== input.trim() ||
    /[\x00-\x1f\x7f\u2028\u2029]/.test(input) ||
    ['__proto__', 'prototype', 'constructor'].includes(input)
  )
    fail('name', 'invalid or unsafe name');
  return input;
}

function num(input, path, min = -100000, max = 100000) {
  if (!Number.isFinite(input) || input < min || input > max)
    fail(path, 'expected a finite number in ' + min + '..' + max);
  return input;
}

function int(input, path, min, max) {
  if (!Number.isInteger(num(input, path, min, max))) fail(path, 'expected an integer');
  return input;
}

function unique(values, key, path) {
  if (values instanceof Map ? values.has(key) : Object.hasOwn(values, key)) fail(path, 'duplicate name ' + key);
}

function readAtlas(input, page) {
  if (
    typeof page !== 'string' ||
    page.length > 128 ||
    !/^[a-z0-9_-][a-z0-9_.-]*\.png$/i.test(page) ||
    /^(con|prn|aux|nul|com\d|lpt\d)\./i.test(page)
  )
    fail('page', 'expected a single safe PNG filename');
  const atlas = record(input, 'atlas', ['name', 'imagePath', 'width', 'height', 'SubTexture', 'scale']);
  if ((atlas.scale ?? 1) !== 1) fail('atlas.scale', 'expected a pixel-scale atlas');
  const width = int(atlas.width, 'atlas.width', 1, 8192),
    height = int(atlas.height, 'atlas.height', 1, 8192);
  // imagePath belongs to the original workstation. Only use the new local page.
  const text = [page, 'size: ' + width + ',' + height, 'filter: Linear,Linear'];
  const regions = new Map();
  for (const entry of list(atlas.SubTexture, 'atlas.SubTexture', 4096)) {
    const r = record(entry, 'region', [
      'name',
      'x',
      'y',
      'width',
      'height',
      'frameX',
      'frameY',
      'frameWidth',
      'frameHeight',
      'rotated'
    ]);
    const id = name(r.name);
    if (id.includes(':')) fail('region.name', 'atlas labels cannot contain a colon');
    unique(regions, id, 'region');
    if (r.rotated !== undefined && typeof r.rotated !== 'boolean') fail('rotated', 'expected a boolean');
    const x = int(r.x, 'region.x', 0, width - 1),
      y = int(r.y, 'region.y', 0, height - 1);
    const w = int(r.width, 'region.width', 1, r.rotated ? height - y : width - x);
    const h = int(r.height, 'region.height', 1, r.rotated ? width - x : height - y);
    const fw = int(r.frameWidth ?? w, 'frameWidth', w, 8192),
      fh = int(r.frameHeight ?? h, 'frameHeight', h, 8192);
    const left = -int(r.frameX ?? 0, 'frameX', w - fw, 0),
      top = -int(r.frameY ?? 0, 'frameY', h - fh, 0);
    regions.set(id, { width: fw, height: fh });
    text.push(id, 'bounds: ' + [x, y, w, h].join(','), 'offsets: ' + [left, fh - top - h, fw, fh].join(','));
    // Packed clockwise on a top-left PNG, written counter-clockwise in the atlas.
    if (r.rotated) text.push('rotate: 270');
  }
  return { regions, atlasText: text.join('\n') + '\n' };
}

// Reflect the source's y-down local axes into y-up bone space, including angles.
function transform(input = {}) {
  const t = record(input, 'transform', ['x', 'y', 'rotate', 'skew', 'scX', 'scY', 'skX', 'skY']);
  const old = t.skX !== undefined || t.skY !== undefined;
  if (old && (t.rotate !== undefined || t.skew !== undefined)) fail('transform', 'mixed angle conventions');
  const rotation = -num(t.skY ?? t.rotate ?? 0, 'rotation');
  return {
    x: num(t.x ?? 0, 'x'),
    y: -num(t.y ?? 0, 'y'),
    rotation,
    shearY: old ? -num(t.skX ?? 0, 'skX') - rotation : -num(t.skew ?? 0, 'skew'),
    scaleX: num(t.scX ?? 1, 'scaleX', -100, 100),
    scaleY: num(t.scY ?? 1, 'scaleY', -100, 100)
  };
}

function readBones(input) {
  const defs = new Map(),
    ordered = new Map(),
    active = new Set();
  for (const entry of list(input, 'bone', 256)) {
    const b = record(entry, 'bone', [
      'type',
      'name',
      'parent',
      'length',
      'transform',
      'inheritScale',
      'inheritTranslation',
      'inheritRotation',
      'inheritReflection',
      'alpha'
    ]);
    const id = name(b.name);
    unique(defs, id, 'bone');
    if (![undefined, 0, 'bone', 'Bone'].includes(b.type) || (b.alpha ?? 1) !== 1)
      fail('bone', 'expected a rigid opaque bone');
    for (const key of ['inheritScale', 'inheritTranslation', 'inheritRotation', 'inheritReflection'])
      if ((b[key] ?? true) !== true) fail('bone.' + key, 'requires standard inheritance');
    defs.set(id, {
      name: id,
      ...(b.parent !== undefined && b.parent !== '' ? { parent: name(b.parent) } : {}),
      length: num(b.length ?? 0, 'length', 0),
      ...transform(b.transform)
    });
  }
  function add(id) {
    if (ordered.has(id)) return;
    const b = defs.get(id);
    if (!b) fail('parent', 'missing bone ' + id);
    if (active.has(id)) fail('parent', 'cyclic bone hierarchy');
    active.add(id);
    if (b.parent) add(b.parent);
    else if (ordered.size) fail('bone', 'expected one root');
    ordered.set(id, b);
    active.delete(id);
  }
  for (const id of defs.keys()) add(id);
  if (!ordered.size) fail('bone', 'expected a root bone');
  return ordered;
}

function attachment(display, regions) {
  const d = record(display, 'display', ['name', 'type', 'path', 'transform', 'pivot']);
  if (![undefined, 0, 'image'].includes(d.type)) fail('display', 'expected an image, no mesh or nested armature');
  const path = name(d.path === '' || d.path === undefined ? d.name : d.path);
  const region = regions.get(path);
  if (!region) fail('display.path', 'missing atlas region ' + path);
  const { width, height } = region;
  const t = transform(d.transform);
  if (t.shearY) fail('display', 'skewed image attachments are unsupported');
  const pivot = record(d.pivot ?? {}, 'pivot', ['x', 'y']);
  const fallback = d.pivot === undefined ? 0.5 : 0;
  // The region is centered on the *untrimmed* image. Rotate and scale the
  // pivot compensation in local space before applying its parent bone.
  const dx = (0.5 - num(pivot.x ?? fallback, 'pivot.x', -10, 10)) * width * t.scaleX;
  const dy = (num(pivot.y ?? fallback, 'pivot.y', -10, 10) - 0.5) * height * t.scaleY;
  const angle = (t.rotation * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle);
  return {
    type: 'region',
    path,
    width,
    height,
    x: t.x + c * dx - s * dy,
    y: t.y + s * dx + c * dy,
    rotation: t.rotation,
    scaleX: t.scaleX,
    scaleY: t.scaleY
  };
}

function color(input = {}, alpha) {
  const c = record(input, 'color', ['aM', 'rM', 'gM', 'bM', 'aO', 'rO', 'gO', 'bO']);
  for (const k of ['aO', 'rO', 'gO', 'bO']) if ((c[k] ?? 0) !== 0) fail('color.' + k, 'offset tint is unsupported');
  return ['rM', 'gM', 'bM', 'aM'].map(
    k => Math.round((255 * num(c[k] ?? 100, k, 0, 100) * (k === 'aM' ? alpha : 1)) / 100) / 255
  );
}

const hex = channels =>
  channels
    .map(n =>
      Math.round(n * 255)
        .toString(16)
        .padStart(2, '0')
    )
    .join('');
const blends = new Map([
  [0, 'normal'],
  ['normal', 'normal'],
  [1, 'additive'],
  ['add', 'additive'],
  [10, 'multiply'],
  ['multiply', 'multiply'],
  [12, 'screen'],
  ['screen', 'screen']
]);

function readSlots(arm, bones, regions) {
  const skin = record(list(arm.skin, 'skin', 1)[0], 'skin', ['name', 'slot']);
  if (![undefined, '', 'default'].includes(skin.name)) fail('skin', 'expected the default skin');
  const bySlot = new Map(),
    refs = new Map(),
    slots = [],
    attachments = Object.create(null);
  let images = 0;
  for (const value of list(skin.slot, 'skin.slot', 256)) {
    const item = record(value, 'skin.slot', ['name', 'display']);
    const id = name(item.name);
    unique(bySlot, id, 'skin.slot');
    bySlot.set(id, list(item.display ?? [], 'display', 128));
  }
  for (const entry of list(arm.slot, 'slot', 256)) {
    const s = record(entry, 'slot', [
      'name',
      'parent',
      'displayIndex',
      'alpha',
      'blendMode',
      'zIndex',
      'z',
      'color',
      'actions'
    ]);
    list(s.actions ?? [], 'slot.actions', 0);
    const id = name(s.name),
      bone = name(s.parent),
      blend = blends.get(s.blendMode ?? 0);
    unique(refs, id, 'slot');
    if (!bones.has(bone)) fail('slot.parent', 'missing bone ' + bone);
    if (!blend || (s.zIndex ?? 0) !== 0 || (s.z ?? slots.length) !== slots.length)
      fail('slot', 'unsupported blending or draw order');
    const alpha = num(s.alpha ?? 1, 'slot.alpha', 0, 1);
    const entries = (attachments[id] = Object.create(null));
    const names = (bySlot.get(id) ?? []).map(item => {
      if (item === null) return null;
      if (++images > 4096) fail('display', 'image budget exceeded');
      const image = attachment(item, regions),
        key = name(item.name);
      unique(entries, key, 'display');
      entries[key] = image;
      return key;
    });
    const select = index => names[int(index, 'displayIndex', -1, names.length - 1)] ?? null;
    refs.set(id, { select, alpha });
    bySlot.delete(id);
    slots.push({
      name: id,
      bone,
      attachment: select(s.displayIndex ?? (names.length ? 0 : -1)),
      blend,
      color: hex(color(s.color, alpha))
    });
  }
  if (bySlot.size || !images) fail('skin.slot', 'unknown slot or no images');
  return { slots, skins: [{ name: 'default', attachments }], refs };
}

// One cursor per source timeline, in frames. Convert to seconds only on output.
function frames(input, fields, clip, read) {
  const rows = list(input, 'frames', Math.min(9999, clip.ticks + 1));
  if (!rows.length) fail('frames', 'empty timeline');
  let tick = 0;
  return rows.map((entry, i) => {
    const key = record(entry, 'frame', ['duration', ...fields]);
    if (tick > clip.ticks) fail('frame', 'key after clip duration');
    const time = tick / clip.fps;
    // DragonBones holds the final pose for the remaining clip duration.
    tick += int(key.duration ?? 1, 'frame.duration', i === rows.length - 1 ? 0 : 1, 36000);
    return { time, values: read(key), curve: fields.includes('tweenEasing') ? curveOf(key) : undefined };
  });
}

function curveOf(key) {
  if ((key.clockwise ?? 0) !== 0 || (key.tweenRotate ?? 0) !== 0) fail('rotate', 'extra turns are unsupported');
  if (key.curve !== undefined) {
    const curve = list(key.curve, 'curve', 4);
    if (curve.length !== 4) fail('curve', 'expected one cubic segment');
    const [x1, y1, x2, y2] = curve;
    num(x1, 'curve', 0, 1);
    num(x2, 'curve', x1, 1);
    num(y1, 'curve', -10, 10);
    num(y2, 'curve', -10, 10);
    return curve;
  }
  const easing = key.tweenEasing ?? -2;
  if (easing === -2) return 'stepped';
  if (easing === 0) return;
  num(easing, 'tweenEasing', -1, 1);
  // A blended quadratic t + easing * t * (1-t) expressed as a cubic.
  return [1 / 3, (1 + easing) / 3, 2 / 3, (2 + easing) / 3];
}

function interpolate(input, keys, clip, read) {
  const rows = frames(input, ['curve', 'tweenEasing', 'clockwise', 'tweenRotate', ...keys], clip, read);
  const last = rows.at(-1);
  if (last.time < clip.end) rows.push({ time: clip.end, values: clip.loop ? rows[0].values : last.values });
  return rows;
}

// The editor stores absolute time/value handles, DragonBones stores fractions.
// A colour key has one set of handles per channel.
function timeline(rows, channels, clip) {
  clip.spend(rows.length);
  const angles = channels[0] === 'rotate';
  const limit = channels[0].startsWith('scale') ? 100 : 100000;
  let angle;
  const keys = rows.map(({ time, values }) => {
    const valuesAtKey = channels.map(k => values[k]);
    if (angles) {
      const raw = valuesAtKey[0];
      angle = angle === undefined ? raw : angle - (((((angle - raw) % 360) + 540) % 360) - 180);
      valuesAtKey[0] = num(angle, 'rotation');
    }
    return { time, values: valuesAtKey };
  });
  return keys.map(({ time, values }, i) => {
    const item = channels.length === 1 ? { time, value: values[0] } : { time, color: hex(values) };
    const next = keys[i + 1],
      curve = rows[i].curve;
    if (!next || !curve) return item;
    if (curve === 'stepped') item.curve = curve;
    else
      item.curve = values.flatMap((v, j) => {
        const dt = next.time - time,
          dv = next.values[j] - v;
        return [
          time + curve[0] * dt,
          num(v + curve[1] * dv, 'curve', -limit, limit),
          time + curve[2] * dt,
          num(v + curve[3] * dv, 'curve', -limit, limit)
        ];
      });
    return item;
  });
}

function readTrack(value, fields, refs, out) {
  const track = record(value, 'track', ['name', 'offset', 'scale', 'frame', ...fields]);
  const id = name(track.name);
  if (!refs.has(id)) fail('track', 'unknown reference ' + id);
  unique(out, id, 'track');
  if ((track.offset ?? 0) !== 0 || (track.scale ?? 1) !== 1) fail('track', 'nonstandard timing');
  const split = fields.some(k => track[k] !== undefined);
  if ((track.frame !== undefined) === split) fail('track', 'expected either combined or split timelines');
  out[id] = {};
  return out[id];
}

function readBoneTracks(input, bones, clip) {
  const out = Object.create(null);
  const fields = {
    translateFrame: ['translatex', 'translatey'],
    rotateFrame: ['rotate', 'sheary'],
    scaleFrame: ['scalex', 'scaley']
  };
  for (const track of list(input, 'animation.bone', 256)) {
    const target = readTrack(track, Object.keys(fields), bones, out);
    const values = t => ({
      translatex: t.x,
      translatey: t.y,
      rotate: t.rotation,
      sheary: t.shearY,
      scalex: t.scaleX,
      scaley: t.scaleY
    });
    const add = (rows, channels) => {
      for (const k of channels) {
        if (k === 'sheary' && rows.every(r => r.values[k] === 0)) continue;
        target[k] = timeline(rows, [k], clip);
      }
    };
    if (track.frame !== undefined)
      add(
        interpolate(track.frame, ['transform'], clip, f => values(transform(f.transform))),
        Object.values(fields).flat()
      );
    if (track.translateFrame !== undefined)
      add(
        interpolate(track.translateFrame, ['x', 'y'], clip, f => values(transform({ x: f.x, y: f.y }))),
        fields.translateFrame
      );
    if (track.rotateFrame !== undefined)
      add(
        interpolate(track.rotateFrame, ['rotate', 'skew'], clip, f =>
          values(transform({ rotate: f.rotate, skew: f.skew }))
        ),
        fields.rotateFrame
      );
    if (track.scaleFrame !== undefined)
      add(
        interpolate(track.scaleFrame, ['x', 'y'], clip, f => values(transform({ scX: f.x, scY: f.y }))),
        fields.scaleFrame
      );
  }
  return out;
}

function readSlotTracks(input, slots, clip) {
  const out = Object.create(null);
  for (const track of list(input, 'animation.slot', 256)) {
    const target = readTrack(track, ['displayFrame', 'colorFrame'], slots, out);
    const { select, alpha } = slots.get(track.name);
    if (track.frame !== undefined || track.displayFrame !== undefined) {
      const rows = frames(
        track.frame ?? track.displayFrame,
        track.frame ? ['displayIndex', 'color', 'curve', 'tweenEasing'] : ['displayIndex', 'value'],
        clip,
        f => select(f.value ?? f.displayIndex ?? 0)
      );
      clip.spend(rows.length);
      target.attachment = rows.map(({ time, values }) => ({ time, name: values }));
    }
    if (track.frame !== undefined || track.colorFrame !== undefined) {
      const rows = interpolate(
        track.frame ?? track.colorFrame,
        track.frame ? ['displayIndex', 'color'] : ['value', 'color'],
        clip,
        f => color(f.value ?? f.color, alpha)
      );
      target.rgba = timeline(rows, ['0', '1', '2', '3'], clip);
    }
  }
  return out;
}

function readEvents(input, clip, definitions) {
  const events = [];
  if (!list(input, 'animation.frame', 9999).length) return events;
  for (const { time, values } of frames(input, ['event', 'events', 'actions'], clip, f => f)) {
    list(values.actions ?? [], 'frame.actions', 0);
    const add = (id, data = {}) => {
      clip.spend(1);
      definitions[id] = {};
      events.push({ time, name: id, ...data });
    };
    if (values.event !== undefined) add(name(values.event));
    for (const item of list(values.events ?? [], 'events', 32)) {
      const event = record(item, 'event', ['name', 'ints', 'floats', 'strings']);
      const data = {};
      for (const key of ['ints', 'floats', 'strings']) {
        const args = list(event[key] ?? [], key, 1);
        if (!args.length) continue;
        if (key === 'ints') data.int = int(args[0], key, -2147483648, 2147483647);
        else if (key === 'floats') data.float = num(args[0], key);
        else if (typeof args[0] === 'string' && args[0].length <= 256) data.string = args[0];
        else fail(key, 'expected one short string');
      }
      add(name(event.name), data);
    }
  }
  return events;
}

function readAnimations(arm, bones, slots, fps) {
  const animations = Object.create(null),
    events = Object.create(null);
  let budget = 65536;
  function spend(n) {
    if ((budget -= n) < 0) fail('animation', 'key budget exceeded');
  }
  const actions = list(arm.defaultActions ?? [], 'defaultActions', 1);
  const first = actions.length ? name(record(actions[0], 'defaultActions', ['gotoAndPlay']).gotoAndPlay) : undefined;
  for (const entry of list(arm.animation ?? [], 'animation', 128)) {
    const a = record(entry, 'animation', [
      'name',
      'duration',
      'playTimes',
      'bone',
      'slot',
      'frame',
      'zOrder',
      'ffd',
      'ik',
      'deform',
      'scale',
      'fadeInTime'
    ]);
    const id = name(a.name);
    unique(animations, id, 'animation');
    for (const k of ['ffd', 'ik', 'deform']) list(a[k] ?? [], k, 0);
    if (a.zOrder !== undefined) list(record(a.zOrder, 'zOrder', ['frame']).frame, 'zOrder.frame', 0);
    if ((a.scale ?? 1) !== 1 || (a.fadeInTime ?? 0) !== 0) fail('animation', 'custom scale or fade-in unsupported');
    const ticks = Math.max(1, int(a.duration ?? 1, 'duration', 0, Math.min(36000, 3600 * fps)));
    const clip = { ticks, fps, end: ticks / fps, loop: int(a.playTimes ?? 1, 'playTimes', 0, 1) === 0, spend };
    const tracks = readBoneTracks(a.bone ?? [], bones, clip);
    // Duration is inferred from the last key. A slot-only or static animation
    // needs a neutral end key to retain its held frames.
    if (!Object.keys(tracks).length) {
      spend(1);
      tracks[bones.keys().next().value] = { rotate: [{ time: clip.end, value: 0 }] };
    }
    animations[id] = {
      bones: tracks,
      slots: readSlotTracks(a.slot ?? [], slots, clip),
      events: readEvents(a.frame ?? [], clip, events)
    };
  }
  if (first !== undefined && !Object.hasOwn(animations, first)) fail('defaultActions', 'unknown animation');
  return { animations: first ? { [first]: animations[first], ...animations } : animations, events };
}

function setupBounds(aabb, rig) {
  const b = record(aabb ?? {}, 'aabb', ['x', 'y', 'width', 'height']);
  const width = num(b.width ?? 0, 'width', 0),
    height = num(b.height ?? 0, 'height', 0);
  const x = num(b.x ?? 0, 'x'),
    y = num(b.y ?? 0, 'y');
  let left = Infinity,
    bottom = Infinity,
    right = -Infinity,
    top = -Infinity;
  const setup = rig.pose();
  for (const bone of setup.bones) {
    for (const component of ['worldX', 'worldY', 'a', 'b', 'c', 'd'])
      num(bone[component], 'setup.' + component, -1e8, 1e8);
  }
  for (const draw of setup.draws) {
    const p = draw.positions;
    for (let i = 0; i < p.length; i += 2) {
      const dx = num(p[i], 'setup.x'),
        dy = num(p[i + 1], 'setup.y');
      left = Math.min(left, dx);
      right = Math.max(right, dx);
      bottom = Math.min(bottom, dy);
      top = Math.max(top, dy);
    }
  }
  if (width && height) return { x, y: -y - height, width, height };
  if (!Number.isFinite(left)) fail('aabb', 'no visible setup attachment and no bounds');
  return { x: left, y: bottom, width: Math.max(1, right - left), height: Math.max(1, top - bottom) };
}

export function importDragonBones(skeletonJson, atlasJson, options = {}) {
  const input = record(skeletonJson, 'skeleton', [
    'name',
    'version',
    'compatibleVersion',
    'isGlobal',
    'frameRate',
    'armature'
  ]);
  const version = v => typeof v === 'string' && v.length <= 32 && /^5\.\d+(?:\.\d+)?$/.test(v);
  if (
    !version(input.version) ||
    (input.compatibleVersion !== undefined && !version(input.compatibleVersion)) ||
    ![undefined, false, 0].includes(input.isGlobal)
  )
    fail('version', 'expected local-transform DragonBones 5.x JSON');
  const arm = record(list(input.armature, 'armature', 1)[0], 'armature', [
    'name',
    'type',
    'scale',
    'frameRate',
    'aabb',
    'bone',
    'slot',
    'skin',
    'animation',
    'ik',
    'path',
    'actions',
    'defaultActions'
  ]);
  if (![undefined, 0, 'Armature', 'armature'].includes(arm.type) || (arm.scale ?? 1) !== 1)
    fail('armature', 'expected one ordinary armature at unit scale');
  for (const k of ['ik', 'path', 'actions']) list(arm[k] ?? [], 'armature.' + k, 0);
  const fps = int(arm.frameRate ?? input.frameRate ?? 24, 'frameRate', 1, 240);
  const { page = 'page.png' } = record(options, 'options', ['page']);
  const { regions, atlasText } = readAtlas(atlasJson, page);
  const bones = readBones(arm.bone);
  const { slots, skins, refs } = readSlots(arm, bones, regions);
  const document = {
    format: 'egret.bones/1',
    skeleton: { width: 1, height: 1, fps },
    bones: [...bones.values()],
    slots,
    skins,
    ...readAnimations(arm, bones, refs, fps)
  };
  if (Buffer.byteLength(JSON.stringify(document)) > 8 * 1024 * 1024) fail('skeleton', 'converted rig exceeds 8 MiB');
  const rig = createBonesRig(document, atlasText);
  document.skeleton = { ...setupBounds(arm.aabb, rig), fps };
  return { document, atlasText };
}
