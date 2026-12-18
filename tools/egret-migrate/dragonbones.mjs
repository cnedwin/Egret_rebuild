// SPDX-License-Identifier: Apache-2.0
// Offline conversion to the migration module's own region-skeleton format. No DragonBones runtime is required.
// Format semantics reference: DragonBonesJS ObjectDataParser, Transform and Slot (MIT), not copied implementation.
// https://github.com/DragonBones/DragonBonesJS/tree/master/DragonBones/src/dragonBones

const MAX_BONES = 256;
const MAX_SLOTS = 256;
const MAX_KEYS = 65536;
const MAX_DURATION = 36000;

function failure(path, reason) {
  throw Object.assign(new Error(path + ': ' + reason), {
    code: 'MIGRATE_DRAGONBONES_UNSUPPORTED',
    details: { path, reason }
  });
}

function record(value, path, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) failure(path, 'expected an object');
  if (keys)
    for (const key of Object.keys(value)) if (!keys.includes(key)) failure(path + '.' + key, 'unsupported field');
  return value;
}

function list(value, path, limit) {
  if (!Array.isArray(value) || value.length > limit) failure(path, 'expected a bounded array');
  return value;
}

function name(value, path) {
  if (typeof value !== 'string' || !value || value.length > 255 || /[\u0000-\u001f]/.test(value))
    failure(path, 'expected a nonempty name with no control characters');
  return value;
}

function number(value, path, min = -1000000, max = 1000000) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    failure(path, 'expected a finite number within the admitted range');
  return value;
}

function integer(value, path, min, max) {
  if (!Number.isInteger(number(value, path, min, max))) failure(path, 'expected an integer');
  return value;
}

function empty(value, path) {
  if (value !== undefined && (!Array.isArray(value) || value.length > 0))
    failure(path, 'feature is outside the region profile');
}

function indexByName(values, path) {
  const result = new Map();
  for (const value of values) {
    if (result.has(value.name)) failure(path, 'duplicate name ' + value.name);
    result.set(value.name, value);
  }
  return result;
}

function transform(raw, path) {
  const value = record(raw ?? {}, path, ['x', 'y', 'rotate', 'skew', 'skX', 'skY', 'scX', 'scY']);
  const modern = value.rotate !== undefined || value.skew !== undefined;
  if (modern && (value.skX !== undefined || value.skY !== undefined)) failure(path, 'mixed angle conventions');
  const rotation = number((modern ? value.rotate : value.skY) ?? 0, path + '.rotation');
  const skew = modern ? number(value.skew ?? 0, path + '.skew') : number(value.skX ?? 0, path + '.skX') - rotation;
  return [
    number(value.x ?? 0, path + '.x'),
    number(value.y ?? 0, path + '.y'),
    rotation,
    skew,
    number(value.scX ?? 1, path + '.scX', -100, 100),
    number(value.scY ?? 1, path + '.scY', -100, 100)
  ];
}

function parseColor(raw, path) {
  const value = record(raw ?? {}, path, ['aM', 'rM', 'gM', 'bM', 'aO', 'rO', 'gO', 'bO']);
  const aM = number(value.aM ?? 100, path + '.aM', 0, 100) / 100;
  const rM = number(value.rM ?? 100, path + '.rM', 0, 100) / 100;
  const gM = number(value.gM ?? 100, path + '.gM', 0, 100) / 100;
  const bM = number(value.bM ?? 100, path + '.bM', 0, 100) / 100;
  const aO = number(value.aO ?? 0, path + '.aO', -255, 255);
  if (aO !== 0) failure(path + '.aO', 'alpha offset is unsupported');
  const rO = number(value.rO ?? 0, path + '.rO', 0, 255) / 255;
  const gO = number(value.gO ?? 0, path + '.gO', 0, 255) / 255;
  const bO = number(value.bO ?? 0, path + '.bO', 0, 255) / 255;
  const hasTint = rM !== 1 || gM !== 1 || bM !== 1 || rO !== 0 || gO !== 0 || bO !== 0;
  return { alpha: aM, tint: hasTint ? [rM, gM, bM, rO, gO, bO] : undefined };
}

function convertAtlas(raw) {
  const path = 'atlas';
  const atlas = record(raw, path, ['name', 'width', 'height', 'imagePath', 'scale', 'SubTexture']);
  if ((atlas.scale ?? 1) !== 1) failure(path + '.scale', 'only pixel-scale atlases are admitted');
  const width = integer(atlas.width, path + '.width', 1, 8192);
  const height = integer(atlas.height, path + '.height', 1, 8192);
  const regions = list(atlas.SubTexture, path + '.SubTexture', 8192).map((raw, i) => {
    const key = path + '.SubTexture[' + i + ']';
    const region = record(raw, key, [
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
    if (region.rotated !== undefined && typeof region.rotated !== 'boolean')
      failure(key + '.rotated', 'expected a boolean');
    const rotated = region.rotated === true;
    const x = integer(region.x, key + '.x', 0, width - 1);
    const y = integer(region.y, key + '.y', 0, height - 1);
    // In DragonBones atlas JSON, width/height are unrotated trim dimensions; rotated regions swap page axes.
    const w = integer(region.width, key + '.width', 1, rotated ? height - y : width - x);
    const h = integer(region.height, key + '.height', 1, rotated ? width - x : height - y);
    const frameWidth = integer(region.frameWidth ?? w, key + '.frameWidth', w, 8192);
    const frameHeight = integer(region.frameHeight ?? h, key + '.frameHeight', h, 8192);
    return {
      name: name(region.name, key + '.name'),
      rect: { x, y, width: w, height: h },
      ...(rotated ? { rotated: true } : {}),
      frameWidth,
      frameHeight,
      frameX: integer(region.frameX ?? 0, key + '.frameX', w - frameWidth, 0),
      frameY: integer(region.frameY ?? 0, key + '.frameY', h - frameHeight, 0)
    };
  });
  indexByName(regions, path + '.SubTexture');
  return { name: name(atlas.name, path + '.name'), width, height, regions };
}

function convertBones(raw, path) {
  const bones = list(raw, path, MAX_BONES).map((raw, i) => {
    const key = path + '[' + i + ']';
    const bone = record(raw, key, [
      'name',
      'parent',
      'type',
      'length',
      'transform',
      'alpha',
      'inheritTranslation',
      'inheritRotation',
      'inheritScale',
      'inheritReflection'
    ]);
    if (![undefined, 0, 'bone', 'Bone'].includes(bone.type)) failure(key + '.type', 'expected a rigid bone');
    for (const field of ['inheritTranslation', 'inheritRotation', 'inheritReflection'])
      if (bone[field] !== undefined && bone[field] !== true) failure(key + '.' + field, 'nonstandard inheritance');
    if (bone.inheritScale !== undefined && typeof bone.inheritScale !== 'boolean')
      failure(key + '.inheritScale', 'expected a boolean');
    return {
      ...(bone.inheritScale === false ? { inheritScale: false } : {}),
      name: name(bone.name, key + '.name'),
      parentName: bone.parent === undefined || bone.parent === '' ? null : name(bone.parent, key + '.parent'),
      bind: transform(bone.transform, key + '.transform'),
      alpha: number(bone.alpha ?? 1, key + '.alpha', 0, 1)
    };
  });
  if (!bones.length) failure(path, 'an armature needs bones');
  const byName = indexByName(bones, path);
  const sorted = [];
  const indices = new Map();
  const active = new Set();
  function add(bone) {
    if (indices.has(bone.name)) return;
    if (active.has(bone.name)) failure(path, 'cyclic bone ancestry');
    active.add(bone.name);
    if (bone.parentName !== null) {
      const parent = byName.get(bone.parentName);
      if (!parent) failure(path, 'missing parent ' + bone.parentName);
      add(parent);
    }
    indices.set(bone.name, sorted.length);
    const { parentName, ...value } = bone;
    sorted.push({ ...value, parent: parentName === null ? -1 : indices.get(parentName) });
    active.delete(bone.name);
  }
  for (const bone of bones) add(bone);
  return { bones: sorted, indices };
}

function convertSlots(armature, path, indices, regions) {
  const skins = list(armature.skin, path + '.skin', 1);
  if (skins.length !== 1) failure(path + '.skin', 'expected one default skin');
  const skin = record(skins[0], path + '.skin[0]', ['name', 'slot']);
  if (![undefined, '', 'default'].includes(skin.name)) failure(path + '.skin[0]', 'unsupported named skin');
  const skinSlots = list(skin.slot, path + '.skin[0].slot', MAX_SLOTS).map((value, i) => {
    const slot = record(value, path + '.skin[0].slot[' + i + ']', ['name', 'display']);
    return { name: name(slot.name, path + '.skin.slot.name'), display: slot.display };
  });
  const displays = indexByName(skinSlots, path + '.skin.slot');
  const slots = list(armature.slot, path + '.slot', MAX_SLOTS).map((raw, i) => {
    const key = path + '.slot[' + i + ']';
    const slot = record(raw, key, [
      'name',
      'parent',
      'displayIndex',
      'color',
      'blendMode',
      'alpha',
      'zIndex',
      'z',
      'actions'
    ]);
    empty(slot.actions, key + '.actions');
    const blendMap = {
      0: 'normal',
      normal: 'normal',
      1: 'add',
      add: 'add',
      2: 'erase',
      erase: 'erase',
      10: 'multiply',
      multiply: 'multiply',
      12: 'screen',
      screen: 'screen'
    };
    if (
      (slot.blendMode !== undefined && !Object.hasOwn(blendMap, slot.blendMode)) ||
      (slot.zIndex ?? 0) !== 0 ||
      (slot.z !== undefined && slot.z !== i)
    )
      failure(key, 'nonstandard blending or sort order');
    const resolvedBlend = slot.blendMode === undefined ? 'normal' : blendMap[slot.blendMode];
    const slotName = name(slot.name, key + '.name');
    const bone = indices.get(slot.parent);
    if (bone === undefined) failure(key, 'unknown parent bone');
    const attachments = list(displays.get(slotName)?.display ?? [], key + '.attachments', 128).map((raw, d) => {
      if (raw === null) return null;
      const displayPath = key + '.attachments[' + d + ']';
      const display = record(raw, displayPath, ['name', 'path', 'type', 'transform', 'pivot']);
      if (![undefined, 0, 'image'].includes(display.type))
        failure(displayPath, 'only image-region attachments are admitted');
      const region = regions.get(display.path || display.name);
      if (!region) failure(displayPath, 'missing atlas region');
      const pivot = record(display.pivot ?? {}, displayPath + '.pivot', ['x', 'y']);
      const defaultPivot = display.pivot === undefined ? 0.5 : 0;
      return {
        name: name(display.name, displayPath + '.name'),
        rect: region.rect,
        ...(region.rotated ? { rotated: true } : {}),
        bind: transform(display.transform, displayPath + '.transform'),
        anchor: [
          number(pivot.x ?? defaultPivot, displayPath + '.pivot.x', -10, 10) * region.frameWidth + region.frameX,
          number(pivot.y ?? defaultPivot, displayPath + '.pivot.y', -10, 10) * region.frameHeight + region.frameY
        ]
      };
    });
    displays.delete(slotName);
    const parsedColor = parseColor(slot.color, key + '.color');
    return {
      name: slotName,
      bone,
      ...(resolvedBlend !== 'normal' ? { blendMode: resolvedBlend } : {}),
      alpha: number(slot.alpha ?? 1, key + '.alpha', 0, 1),
      colorAlpha: parsedColor.alpha,
      ...(parsedColor.tint ? { colorTint: parsedColor.tint } : {}),
      displayIndex: integer(
        slot.displayIndex ?? (attachments.length ? 0 : -1),
        key + '.displayIndex',
        -1,
        attachments.length - 1
      ),
      attachments
    };
  });
  if (displays.size) failure(path + '.skin.slot', 'skin refers to an unknown slot');
  indexByName(slots, path + '.slot');
  return slots;
}

// A DragonBones 5 easing curve. Its first four numbers are the two control points of a cubic Bezier segment
// that starts at (0, 0). Each further six numbers add an anchor, where the previous segment ends and the next
// begins, and then the two control points of that next segment; the last segment ends at (1, 1). In every point
// x is a fraction of the key's time and y a fraction of its change. The anchors lie inside the key in time order,
// so that each time fraction belongs to one segment.
function curveOf(curve, path, clip, frame) {
  const where = ' (animation ' + JSON.stringify(String(clip.name).slice(0, 255)) + ', frame ' + frame + ')';
  if (
    !Array.isArray(curve) ||
    curve.length < 4 ||
    curve.length > 64 ||
    (curve.length - 4) % 6 !== 0 ||
    curve.some(n => typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 10)
  )
    failure(path, 'expected bounded cubic Bezier control coordinates, four and then six per further segment' + where);
  for (let anchor = 4, previous = 0; anchor < curve.length; previous = curve[anchor], anchor += 6)
    if (!(curve[anchor] > previous && curve[anchor] < 1))
      failure(path, 'expected Bezier anchors that progress in time inside the key' + where);
  return curve.slice();
}

function interpolation(raw, path, clip, frame) {
  if ((raw.tweenRotate !== undefined && raw.tweenRotate !== 0) || (raw.clockwise !== undefined && raw.clockwise !== 0))
    failure(path, 'explicit extra rotations are unsupported');
  if (raw.curve !== undefined) return { mode: 'bezier', curve: curveOf(raw.curve, path + '.curve', clip, frame) };
  const easing = raw.tweenEasing;
  if (easing === undefined || easing === null || easing === -2) return { mode: 'step' };
  if (easing === 0) return { mode: 'linear' };
  if (typeof easing === 'number' && Number.isFinite(easing) && easing >= -1 && easing <= 2)
    return { mode: 'ease', ease: easing };
  failure(path + '.tweenEasing', 'unsupported tweenEasing value');
}

// `clip` gives the clip's name and its duration in frames.
function timeline(raw, path, clip, budget, keys, valueOf, stepped = false) {
  const { duration } = clip;
  let start = 0;
  const frames = list(raw, path, Math.min(duration + 1, MAX_KEYS));
  if (!frames.length) failure(path, 'empty timeline');
  budget.count += frames.length;
  if (budget.count > MAX_KEYS) failure(path, 'skeleton keyframe budget exceeded');
  return frames.map((raw, i) => {
    const key = path + '[' + i + ']';
    const frame = record(raw, key, ['duration', 'tweenEasing', 'curve', 'tweenRotate', 'clockwise', ...keys]);
    if (start > duration) failure(key, 'key lies after the clip');
    const interp = stepped ? { mode: 'step' } : interpolation(frame, key, clip, start);
    const result = {
      frame: start,
      mode: interp.mode,
      ...(interp.curve ? { curve: interp.curve } : {}),
      ...(interp.ease !== undefined ? { ease: interp.ease } : {}),
      value: valueOf(frame, key)
    };
    const remaining = duration - start;
    const last = i === frames.length - 1;
    const count = integer(frame.duration ?? 1, key + '.duration', last ? 0 : 1, MAX_DURATION);
    // The final key covers the balance of the clip regardless of its declared length in a 5.x export.
    if (!last && count > remaining) failure(key, 'key lies after the clip');
    start += last ? remaining : count;
    return result;
  });
}

function convertFrameEvents(raw, path, duration) {
  if (raw === undefined) return undefined;
  const frames = list(raw, path, Math.min(duration + 1, 1024));
  if (!frames.length) return undefined;
  let start = 0;
  const out = [];
  for (let i = 0; i < frames.length; i++) {
    const key = path + '[' + i + ']';
    const item = record(frames[i], key, ['duration', 'event', 'sound', 'events', 'actions']);
    empty(item.actions, key + '.actions');
    if (start > duration) failure(key, 'event frame lies after the clip');
    if (item.event !== undefined) out.push({ frame: start, name: name(item.event, key + '.event') });
    if (item.sound !== undefined) out.push({ frame: start, name: name(item.sound, key + '.sound'), sound: true });
    for (const [eIdx, ev] of list(item.events ?? [], key + '.events', 32).entries()) {
      const evPath = key + '.events[' + eIdx + ']';
      const parsed = record(ev, evPath, ['name', 'ints', 'floats', 'strings']);
      out.push({
        frame: start,
        name: name(parsed.name, evPath + '.name'),
        ...(parsed.ints
          ? {
              ints: list(parsed.ints, evPath + '.ints', 16).map(n =>
                integer(n, evPath + '.ints', -2147483648, 2147483647)
              )
            }
          : {}),
        ...(parsed.floats
          ? { floats: list(parsed.floats, evPath + '.floats', 16).map(n => number(n, evPath + '.floats')) }
          : {}),
        ...(parsed.strings
          ? { strings: list(parsed.strings, evPath + '.strings', 16).map(s => String(s).slice(0, 256)) }
          : {})
      });
    }
    const last = i === frames.length - 1;
    const count = integer(item.duration ?? 1, key + '.duration', last ? 0 : 1, MAX_DURATION);
    if (!last && count > duration - start) failure(key, 'event key lies after the clip');
    start += last ? duration - start : count;
  }
  return out.length ? out : undefined;
}

function clipOf(raw, path, indices, slots, budget) {
  const clip = record(raw, path, [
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
  for (const key of ['ffd', 'ik', 'deform']) empty(clip[key], path + '.' + key);
  if (clip.zOrder !== undefined && JSON.stringify(clip.zOrder) !== JSON.stringify({ frame: [] }))
    failure(path + '.zOrder', 'animated slot order is unsupported');
  if ((clip.scale ?? 1) !== 1) failure(path + '.scale', 'clip time scaling is unsupported');
  const fadeInTime = number(clip.fadeInTime ?? 0, path + '.fadeInTime', 0, 60);
  // The 5.x exporter writes a zero duration for a single held pose. It occupies one source frame.
  const duration = Math.max(1, integer(clip.duration ?? 1, path + '.duration', 0, MAX_DURATION));
  const span = { name: clip.name, duration };
  const events = convertFrameEvents(clip.frame, path + '.frame', duration);
  const boneTracks = [];
  const usedBones = new Set();
  for (const raw of list(clip.bone ?? [], path + '.bone', MAX_BONES)) {
    const track = record(raw, path + '.bone', [
      'name',
      'frame',
      'translateFrame',
      'rotateFrame',
      'scaleFrame',
      'scale',
      'offset'
    ]);
    const bone = indices.get(track.name);
    if (bone === undefined || usedBones.has(bone)) failure(path + '.bone', 'unknown or duplicate bone track');
    usedBones.add(bone);
    const key = path + '.bone.' + track.name;
    if ((track.scale ?? 1) !== 1 || (track.offset ?? 0) !== 0) failure(key, 'nonstandard timeline timing');
    const result = { bone };
    if (track.frame !== undefined) {
      if (track.translateFrame !== undefined || track.rotateFrame !== undefined || track.scaleFrame !== undefined)
        failure(key, 'mixed combined and separate transform timelines');
      result.all = timeline(track.frame, key + '.frame', span, budget, ['transform'], (value, k) =>
        transform(value.transform, k)
      );
    }
    if (track.translateFrame !== undefined)
      result.translate = timeline(
        track.translateFrame,
        key + '.translateFrame',
        span,
        budget,
        ['x', 'y'],
        (value, k) => [number(value.x ?? 0, k + '.x'), number(value.y ?? 0, k + '.y')]
      );
    if (track.rotateFrame !== undefined)
      result.rotate = timeline(
        track.rotateFrame,
        key + '.rotateFrame',
        span,
        budget,
        ['rotate', 'skew'],
        (value, k) => [number(value.rotate ?? 0, k + '.rotate'), number(value.skew ?? 0, k + '.skew')]
      );
    if (track.scaleFrame !== undefined)
      result.scale = timeline(track.scaleFrame, key + '.scaleFrame', span, budget, ['x', 'y'], (value, k) => [
        number(value.x ?? 1, k + '.x', -100, 100),
        number(value.y ?? 1, k + '.y', -100, 100)
      ]);
    if (Object.keys(result).length === 1) failure(key, 'missing transform keys');
    boneTracks.push(result);
  }
  const slotTracks = [];
  const usedSlots = new Set();
  for (const raw of list(clip.slot ?? [], path + '.slot', MAX_SLOTS)) {
    const track = record(raw, path + '.slot', ['name', 'frame', 'displayFrame', 'colorFrame', 'scale', 'offset']);
    const slot = slots.findIndex(slot => slot.name === track.name);
    if (slot < 0 || usedSlots.has(slot)) failure(path + '.slot', 'unknown or duplicate slot track');
    usedSlots.add(slot);
    const key = path + '.slot.' + track.name;
    if ((track.scale ?? 1) !== 1 || (track.offset ?? 0) !== 0) failure(key, 'nonstandard timeline timing');
    const index = (value, k) => [
      integer(value.value ?? value.displayIndex ?? 0, k + '.displayIndex', -1, slots[slot].attachments.length - 1)
    ];
    const alphaOnly = (value, k) => [parseColor(value.value ?? value.color, k + '.color').alpha];
    const colorVector = (value, k) => {
      const c = parseColor(value.value ?? value.color, k + '.color');
      return c.tint ?? [1, 1, 1, 0, 0, 0];
    };
    const hasTintInFrames = frames =>
      Array.isArray(frames) && frames.some(f => parseColor(f?.value ?? f?.color, key + '.color').tint !== undefined);
    const result = { slot };
    if (track.frame !== undefined) {
      if (track.displayFrame !== undefined || track.colorFrame !== undefined) failure(key, 'mixed slot timelines');
      result.display = timeline(track.frame, key + '.frame', span, budget, ['displayIndex', 'color'], index, true);
      result.alpha = timeline(track.frame, key + '.frame', span, budget, ['displayIndex', 'color'], alphaOnly);
      if (hasTintInFrames(track.frame))
        result.color = timeline(track.frame, key + '.frame', span, budget, ['displayIndex', 'color'], colorVector);
    }
    if (track.displayFrame !== undefined)
      result.display = timeline(
        track.displayFrame,
        key + '.displayFrame',
        span,
        budget,
        ['value', 'displayIndex'],
        index,
        true
      );
    if (track.colorFrame !== undefined) {
      result.alpha = timeline(track.colorFrame, key + '.colorFrame', span, budget, ['value', 'color'], alphaOnly);
      if (hasTintInFrames(track.colorFrame))
        result.color = timeline(
          track.colorFrame,
          key + '.colorFrame',
          span,
          budget,
          ['value', 'color'],
          colorVector
        );
    }
    if (Object.keys(result).length === 1) failure(key, 'missing slot keys');
    slotTracks.push(result);
  }
  return {
    name: name(clip.name, path + '.name'),
    duration,
    playTimes: integer(clip.playTimes ?? 1, path + '.playTimes', 0, 10000),
    ...(fadeInTime > 0 ? { fadeInTime } : {}),
    ...(events ? { events } : {}),
    boneTracks,
    slotTracks
  };
}

const CLAMPED_TINT =
  'A slot colour multiplier plus offset passes full scale. Egret 5 clamps the result on each texel; the converted tint clamps the colour itself, so mid tones of this slot can differ from Egret 5 by up to about 90 of 255 codes.';

// A converted tint holds the classic multipliers and then the offsets of a colour as fractions. One finding per
// slot whose multiplier plus offset passes full scale on a channel, in its own colour or at any colour key,
// naming the clip and channel of the largest sum. Keys interpolate linearly, so no sum between keys is larger.
function clampedTints(armature, file) {
  const out = [];
  for (const [index, slot] of armature.slots.entries()) {
    // A sum that differs from 1 only by rounding the two fractions changes no code.
    let largest = 1 + 1e-9,
      at;
    const visit = (tint, animation) => {
      for (let channel = 0; tint && channel < 3; channel++)
        if (tint[channel] + tint[3 + channel] > largest) {
          largest = tint[channel] + tint[3 + channel];
          at = { animation, channel: 'rgb'[channel] };
        }
    };
    visit(slot.colorTint);
    for (const clip of armature.clips)
      for (const track of clip.slotTracks)
        if (track.slot === index) for (const key of track.color ?? []) visit(key.value, clip.name);
    if (at)
      out.push({
        code: 'MIGRATE_DRAGONBONES_TINT_CLAMPED',
        ...(file === undefined ? {} : { file }),
        armature: armature.name,
        slot: slot.name,
        ...(at.animation === undefined ? {} : { animation: at.animation }),
        channel: at.channel,
        multiplierPlusOffset: Math.round(largest * 10000) / 10000,
        message: CLAMPED_TINT
      });
  }
  return out;
}

/**
 * Convert bounded DragonBones 5.x JSON + atlas to editable Egret 7 region-skeleton data. Give `findings` an array
 * to receive what converts but is not drawn as the original drew it; `file` names the skeleton in each finding.
 * Findings go to the caller's report, never into the descriptor.
 */
export function convertDragonBones(skeleton, textureAtlas, { file, findings: sink } = {}) {
  const raw = record(skeleton, 'skeleton', [
    'name',
    'version',
    'compatibleVersion',
    'frameRate',
    'armature',
    'isGlobal'
  ]);
  if (!/^5\.[0-9]+(?:\.[0-9]+)?$/.test(raw.version ?? '') || ![undefined, false, 0].includes(raw.isGlobal))
    failure('skeleton.version', 'expected a local-transform DragonBones 5.x export');
  if (raw.compatibleVersion !== undefined && !/^5\.[0-9]+(?:\.[0-9]+)?$/.test(raw.compatibleVersion))
    failure('skeleton.compatibleVersion', 'unsupported compatible version');
  const atlas = convertAtlas(textureAtlas);
  const regions = indexByName(atlas.regions, 'atlas.regions');
  const budget = { count: 0 };
  const armatures = list(raw.armature, 'skeleton.armature', 32).map((value, i) => {
    const path = 'skeleton.armature[' + i + ']';
    const armature = record(value, path, [
      'name',
      'type',
      'frameRate',
      'aabb',
      'bone',
      'slot',
      'skin',
      'animation',
      'ik',
      'path',
      'defaultActions',
      'actions',
      'scale'
    ]);
    if (![undefined, 0, 'Armature', 'armature'].includes(armature.type) || (armature.scale ?? 1) !== 1)
      failure(path, 'expected an ordinary armature at unit scale');
    for (const field of ['ik', 'path', 'actions']) empty(armature[field], path + '.' + field);
    const { bones, indices } = convertBones(armature.bone, path + '.bone');
    const slots = convertSlots(armature, path, indices, regions);
    const clips = list(armature.animation ?? [], path + '.animation', 128).map((value, i) =>
      clipOf(value, path + '.animation[' + i + ']', indices, slots, budget)
    );
    const byClip = indexByName(clips, path + '.animation');
    let defaultClip = null;
    if (armature.defaultActions !== undefined) {
      const actions = list(armature.defaultActions, path + '.defaultActions', 1);
      if (actions.length) {
        const action = record(actions[0], path + '.defaultActions[0]', ['gotoAndPlay']);
        defaultClip = name(action.gotoAndPlay, path + '.defaultActions[0].gotoAndPlay');
        if (!byClip.has(defaultClip)) failure(path + '.defaultActions', 'unknown default clip');
      }
    }
    return {
      name: name(armature.name, path + '.name'),
      frameRate: integer(armature.frameRate ?? raw.frameRate ?? 24, path + '.frameRate', 1, 240),
      bones,
      slots,
      clips,
      defaultClip
    };
  });
  if (!armatures.length) failure('skeleton.armature', 'missing armature');
  indexByName(armatures, 'skeleton.armature');
  const descriptor = {
    schema: 'egret.migrate-bones/1',
    schemaVersion: 1,
    name: name(raw.name, 'skeleton.name'),
    sourceVersion: raw.version,
    atlas,
    armatures
  };
  if (JSON.stringify(descriptor).length > 8388608) failure('skeleton', 'native descriptor exceeds byte budget');
  // Only a skeleton that converted completely reports.
  sink?.push(...armatures.flatMap(armature => clampedTints(armature, file)));
  return descriptor;
}
