// SPDX-License-Identifier: Apache-2.0
// Reads DragonBones JSON (4.x, 5.0, 5.5, 5.6) and works out what the Egret 5 runtime shows at any moment of a clip.
// It is written from the published data format and from measurements of the running engine, not from its source.
// The converter samples it, and every number it gives was compared with the original engine.
//
// Conventions: positions in pixels, Y down, angles in radians, time in frames. A matrix is [a, b, c, d, tx, ty].

import { apply, invert, multiply, toMatrix, turnOf, wrapAngle } from './matrix.mjs';
import { follow, pointsOf, trail } from './path.mjs';
import { laidOn, sheetsOf, under } from './surface.mjs';

export { apply, invert, multiply, sheetsOf, toMatrix, under, wrapAngle };
const RAD = Math.PI / 180;
const TAU = Math.PI * 2;
/** What messages say, in the language of whoever reads them. */
export const words = { say: en => en };
const say = (en, zh) => words.say(en, zh);
/** Some exporters wrote numbers and yes or no as texts; the runtime took those too. */
export const num = (v, d) => {
  if (typeof v === 'string') v = v === 'NaN' ? NaN : Number(v) || 0;
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
};
export const yes = (v, d) =>
  v === undefined || v === null
    ? d
    : typeof v === 'string'
      ? !['', '0', 'false', 'NaN', 'null', 'undefined'].includes(v)
      : !!v;
export const readTransform = t => ({
  x: num(t?.x, 0),
  y: num(t?.y, 0),
  rotation: num(t?.skY, num(t?.rotate, 0)) * RAD,
  skew: t && ('skX' in t || 'skY' in t) ? (num(t.skX, 0) - num(t.skY, 0)) * RAD : num(t?.skew, 0) * RAD,
  sx: num(t?.scX, 1),
  sy: num(t?.scY, 1)
});
const readColor = c => [
  num(c?.aM, 100) / 100,
  num(c?.rM, 100) / 100,
  num(c?.gM, 100) / 100,
  num(c?.bM, 100) / 100,
  num(c?.aO, 0),
  num(c?.rO, 0),
  num(c?.gO, 0),
  num(c?.bO, 0)
];
export const PLAIN = Object.freeze([1, 1, 1, 1, 0, 0, 0, 0]);
const DISPLAYS = ['image', 'armature', 'mesh', 'boundingbox', 'path'],
  AREAS = ['rectangle', 'ellipse', 'polygon'],
  BONES = ['bone', 'surface'],
  GAPS = ['length', 'fixed', 'percent'],
  TURNS = ['tangent', 'chain', 'chainscale'];
/** Kinds were written as words, in any case, or as numbers. What nobody knows is of the first kind. */
const kindOf = (value, kinds) =>
  (typeof value === 'string' ? kinds.find(kind => kind === value.toLowerCase()) : kinds[num(value, 0)]) ?? kinds[0];

// ---- Easing -------------------------------------------------------------------------------------------------------

const bezier = (a, b, c, d, t) => {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
};
/**
 * The runtime does not follow a curve: it samples it once per frame of the tween and joins the samples with straight
 * lines. A curve of several pieces is also read in a way of its own: the first piece always ends at (1, 1) and the last
 * always starts at (0, 0). A game was tuned by eye against exactly this, so it is kept.
 */
function sampleCurve(curve, frames) {
  const count = Math.max(1, Math.round(frames)) + 1;
  const closed = curve.length % 3 === 1; // x1 y1 x2 y2 [x y x1 y1 x2 y2 ...]; the end points are not written
  const samples = [];
  let at = closed ? -2 : 0;
  for (let i = 0; i < count; i++) {
    const x = (i + 1) / (count + 1);
    while ((at + 6 < curve.length ? curve[at + 6] : 1) < x) at += 6;
    const inner = closed ? at >= 0 && at + 6 < curve.length : true;
    const p = inner ? curve.slice(at, at + 8) : [0, 0, ...curve.slice(at + 2, at + 6), 1, 1];
    let low = 0,
      high = 1,
      t = 0.5;
    while (high - low > 0.0001) {
      t = (low + high) / 2;
      if (bezier(p[0], p[2], p[4], p[6], t) < x) low = t;
      else high = t;
    }
    samples.push(Math.round(bezier(p[1], p[3], p[5], p[7], t) * 10000) / 10000);
  }
  return samples;
}
/** Straight lines from one sample to the next, evenly spread over a tween. */
const joined = all => p => {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const pieces = all.length - 1,
    i = Math.min(pieces - 1, Math.floor(p * pieces));
  return all[i] + (all[i + 1] - all[i]) * (p * pieces - i);
};
/** Returns null for a key that holds, or an easing `{ kind, at(p) }`. */
export function readEasing(key, frames) {
  // A binary skeleton has the samples themselves.
  if (key.samples) return { kind: 'samples', at: joined(key.samples) };
  if (Array.isArray(key.curve) && key.curve.length >= 4)
    return { kind: 'curve', curve: key.curve, at: joined([0, ...sampleCurve(key.curve, frames), 1]) };
  const e = key.tweenEasing;
  if (typeof e !== 'number' || !Number.isFinite(e) || e < -1 || e > 2) return null;
  if (e === 0) return { kind: 'linear', at: p => p };
  if (e < 0) return { kind: 'quadIn', at: p => p + (p * p - p) * -e };
  if (e <= 1) return { kind: 'quadOut', at: p => p + (1 - (1 - p) * (1 - p) - p) * e };
  return { kind: 'sineInOut', at: p => p + (0.5 * (1 - Math.cos(p * Math.PI)) - p) * (e - 1) };
}

// ---- Tracks -------------------------------------------------------------------------------------------------------

/**
 * Where the keys of a line stand in a clip of `total` frames. The runtime takes one of them a frame: one without a length
 * is seen for a frame, those behind it come later, and the last lasts to the end whatever its own length is. The keys of
 * a binary skeleton say themselves where they stand.
 */
function placed(frames, total) {
  const rows = [];
  let f = 0;
  for (const raw of frames ?? []) {
    f = raw.at ?? f;
    if (f > total || rows.at(-1)?.f === total) break;
    const n = rows.length === frames.length - 1 ? total - f : Math.max(0, num(raw.duration, 1));
    rows.push({ f, n, raw });
    f = Math.max(f + 1, Math.ceil(f + n));
  }
  // What no frame is left for is not there. The key before it stays as it is.
  if (rows.length && rows.length < frames.length) rows.at(-1).stays = true;
  return rows;
}
/** Keys become `{ f, n, v, ease }`: start frame, length, values, easing towards the next key. */
function track(frames, read, total) {
  const keys = placed(frames, total).map(({ f, n, raw, stays }, i) => ({
    f,
    n: i < frames.length - 1 ? Math.max(1, n) : n,
    v: read(raw),
    ease: n > 0 && !stays ? readEasing(raw, n) : null,
    raw
  }));
  return keys.length ? keys : null;
}
/** The stretch of an easing between two points of its length. */
function partOf(ease, from, to) {
  if (from === 0 && to === 1) return ease;
  const a = ease.at(from),
    b = ease.at(to);
  return { kind: 'part', at: p => (a === b ? p : (ease.at(from + (to - from) * p) - a) / (b - a)) };
}
/**
 * A line may keep a pace of its own: with `scale` 2 it takes twice as long, and `offset` lets it begin further on, told
 * in lengths of the clip. This gives the keys as they pass during one round of the clip. `turning` are the columns that
 * hold angles. The runtime kept both numbers as hundredths in 16 bits, so an offset below zero comes out as another.
 */
function paced(keys, row, { duration: total, playTimes }, turning = []) {
  const hundredths = v => (((Math.round(v * 100) % 65536) + 65536) % 65536) / 100,
    pace = hundredths(num(row.scale, 1)) || 1,
    offset = hundredths(num(row.offset, 0)) * total,
    loops = playTimes !== 1;
  if (!keys || keys.length < 2 || (pace === 1 && !offset)) return keys;
  const start = loops ? offset % total : offset,
    end = start + total / pace,
    out = [],
    put = (at, key, more) => out.push({ ...key, f: (at - start) * pace, ...more });
  let ran = keys[0].v.map(() => 0),
    last;
  for (let begin = 0; begin < end && (loops || !begin); begin += total)
    keys.forEach((key, i) => {
      const next = keys[i + 1] ?? (loops ? keys[0] : null),
        change = next && key.ease ? next.v.map((v, k) => v - key.v[k]) : null;
      if (change && !keys[i + 1] && !key.spins) for (const k of turning) change[k] = wrapAngle(change[k]);
      const at = begin + key.f,
        until = i + 1 < keys.length ? begin + next.f : begin + total,
        [a, b] = [Math.max(start, at), Math.min(end, until)],
        own = key.v.map((v, k) => v + ran[k]),
        value = p => (change ? own.map((v, k) => v + change[k] * key.ease.at(p)) : own);
      if (b > a) {
        const [from, to] = [(a - at) / (until - at), (b - at) / (until - at)];
        put(a, key, { n: (b - a) * pace, v: value(from), ease: change && partOf(key.ease, from, to) });
        last = value(to);
      }
      if (change && !keys[i + 1])
        ran = ran.map((v, k) => (turning.includes(k) ? v + key.v[k] + change[k] - next.v[k] : v));
    });
  // Once a clip that plays once has run out of a line, its last key stays.
  const left = !loops && Math.max(start, total);
  if (left && left < end) put(left, keys.at(-1), { n: (end - left) * pace, ease: null });
  else put(end, keys.at(-1), { n: 0, v: last, ease: null });
  return out;
}
/** Angles take the short way round unless a key asks for full turns. */
function unwind(keys, column, spins) {
  if (!keys) return keys;
  for (let i = 1; i < keys.length; i++) {
    if (keys[i].raw.whole) continue;
    const before = keys[i - 1].v[column];
    let turns = num(spins(keys[i - 1].raw), 0),
      now = keys[i].v[column];
    if (!turns) now = before + wrapAngle(now - before);
    else {
      if (turns > 0 ? now >= before : now <= before) turns += turns > 0 ? -1 : 1;
      now += TAU * turns;
    }
    keys[i].v[column] = now;
  }
  return keys;
}
/**
 * The values of a track at a frame. A looping clip whose last key has a length tweens back to the first key: angles take
 * the short way there, but the runtimes never did that for keys that hold place, angle and size in one (`spins`).
 */
export function sample(keys, frame, loop, angles = []) {
  let i = keys.length - 1;
  while (i > 0 && keys[i].f > frame) i--;
  const key = keys[i];
  if (!key.ease || !(key.n > 0)) return key.v;
  const next = keys[i + 1] ?? (loop && keys.length > 1 ? keys[0] : null);
  if (!next) return key.v;
  const e = key.ease.at((frame - key.f) / key.n);
  return key.v.map((v, k) => {
    let d = next.v[k] - v;
    if (!keys[i + 1] && !key.spins && angles.includes(k)) d = wrapAngle(d);
    return v + d * e;
  });
}

// ---- Reading ------------------------------------------------------------------------------------------------------

/** The orders of DragonBones by the names they were written with, in lower case: what they do, and what stands behind. */
const ORDERS = {
  play: ['play', 'times'],
  gotoandplay: ['play', 'from', 'times'],
  fadein: ['play', 'fade', 'times'],
  gotoandstop: ['hold', 'from'],
  stop: ['stop']
};
/**
 * An order to a figure, from any of the forms that the versions had: a name, `{ gotoAndPlay: name }`, `{ type, name }`
 * or `[type, name, ...numbers]`. Gives `{ order, name }` with the numbers that were said, times in seconds. `spelled`
 * marks the forms that the last runtimes of Egret 5 did not carry out any more.
 */
function readOrder(raw) {
  if (typeof raw === 'string') return { order: 'play', name: raw };
  const list = Array.isArray(raw),
    key = list ? null : Object.keys(raw).find(k => ORDERS[k.toLowerCase()] && typeof raw[k] !== 'object'),
    word = String(list ? raw[0] : (key ?? raw.type ?? 'play')).toLowerCase(),
    [order, ...fields] = ORDERS[word] ?? ORDERS.play,
    [name, ...numbers] = list ? raw.slice(1) : [key ? raw[key] : raw.name];
  const read = { order, name: typeof name === 'string' ? name : '' };
  if (list || (key && key !== 'gotoAndPlay')) read.spelled = list ? JSON.stringify(raw) : key;
  if (list && order === 'play' && !read.name) read.order = 'go';
  fields.forEach((field, i) => {
    const n = num(numbers[i], -1);
    if (n >= 0) read[field] = n;
  });
  return read;
}
/** What a key says, in the order in which the runtime says it: marks, sounds, and orders to play another clip. */
function saidBy(key, bone, slot) {
  const listOf = value =>
    typeof value === 'string' || ORDERS[String(value?.[0]).toLowerCase()] ? [value] : Array.isArray(value) ? value : [];
  const said = (value, kind) =>
    listOf(value).map(one => {
      const more = one && typeof one === 'object' && !Array.isArray(one) ? one : {},
        type = { 0: 'play', 10: 'frame', 11: 'sound' }[more.type] ?? String(more.type ?? '').toLowerCase(),
        is = type === 'frame' ? 'mark' : type === 'sound' ? 'sound' : 'gotoAndPlay' in more ? 'order' : kind,
        at = { bone: more.bone ?? bone, slot: more.slot ?? slot };
      if (is === 'order') return { kind: is, ...readOrder(one), ...at };
      const { ints, floats, strings } = more;
      return {
        kind: is,
        name: String(typeof one === 'string' ? one : (more.name ?? '')),
        ...at,
        ints,
        floats,
        strings
      };
    });
  return [
    ...said(key.event, 'mark'),
    ...said(key.sound, 'sound'),
    ...said(key.action, 'order'),
    ...said(key.events, 'mark'),
    ...said(key.actions, 'order')
  ].filter(one => one.name || one.order === 'stop' || one.order === 'go');
}
const ordersOf = actions => (actions ? saidBy({ actions }) : []);

/** Lines of the list `timeline` by their number: whose they are, what they change, and how a key says it. */
const LINES = {
  11: ['bone', 'move', k => [num(k.x, 0), num(k.y, 0)]],
  12: ['bone', 'turn', k => [num(k.x, 0) * RAD, num(k.y, 0) * RAD]],
  13: ['bone', 'size', k => [num(k.x, 1), num(k.y, 1)]],
  20: ['slot', 'show', k => [num(k.value, 0)]],
  21: ['slot', 'color', k => readColor(k.value ?? k.color)],
  23: ['slot', 'z', k => [num(k.value, 0)]],
  24: ['slot', 'alpha', k => [num(k.value, 1)]],
  60: ['bone', 'alpha', k => [num(k.value, 1)]]
};

function readClip(raw, armature, problems) {
  const duration = Math.max(1, Math.ceil(num(raw.duration, 1))),
    repeats = armature.runtime56 ? duration > 1 : num(raw.duration, 0) > 0;
  const clip = {
    name: raw.name || 'default',
    duration,
    // A clip without a length plays once, whatever the file says, and before DragonBones 5.7 one of a single frame did too.
    playTimes: repeats ? num(raw.playTimes, 1) : 1,
    fadeIn: num(raw.fadeInTime, 0),
    // A clip with scale 2 takes twice as long.
    stretch: num(raw.scale, 1) || 1,
    bones: new Map(),
    slots: new Map(),
    deforms: [],
    bends: new Map(),
    order: null,
    events: [],
    ik: new Map()
  };
  const total = clip.duration,
    boneOf = new Map(armature.bones.map((b, i) => [b.name, i]));
  const more = raw.timeline ?? [],
    shifted = [...['ffd', 'ik'].flatMap(k => raw[k] ?? []), ...more.filter(t => !LINES[t.type])].filter(
      t => num(t.scale, 1) !== 1 || num(t.offset, 0) !== 0
    );
  if (shifted.length)
    problems.push(
      say(
        `In the clip ${raw.name} the tracks of ${shifted.map(t => t.name).join(', ')} have a scale or an offset of their own, which was left out.`,
        `动画 ${raw.name} 里 ${shifted.map(t => t.name).join('、')} 的时间轴有自己的 scale 或 offset，没有照做`
      )
    );
  // What one round of the clip holds is what every round shows.
  const uneven = [...['bone', 'slot'].flatMap(k => raw[k] ?? []), ...more.filter(t => LINES[t.type])].filter(t => {
    const pace = num(t.scale, 1) || 1;
    return clip.playTimes > 1 ? pace !== 1 || num(t.offset, 0) : !clip.playTimes && !Number.isInteger(1 / pace);
  });
  if (uneven.length)
    problems.push(
      say(
        `In the clip ${raw.name} the tracks of ${uneven.map(t => t.name).join(', ')} have a scale or an offset of their own, with which each round of the clip was another. Every round shows the first now.`,
        `动画 ${raw.name} 里 ${uneven.map(t => t.name).join('、')} 的时间轴有自己的 scale 或 offset，原来每一遍都不一样，现在每一遍都和第一遍相同`
      )
    );
  for (const b of raw.bone ?? []) {
    if (!boneOf.has(b.name)) continue;
    const row = {};
    if (b.frame) {
      const all = unwind(
        track(
          b.frame,
          k => {
            const t = readTransform(k.transform);
            return [t.x, t.y, t.rotation, t.skew, t.sx, t.sy];
          },
          total
        ),
        2,
        k => k.tweenRotate
      );
      if (all) {
        const pick = columns => all.map(k => ({ ...k, v: columns.map(c => k.v[c]) }));
        row.move = pick([0, 1]);
        row.turn = pick([2, 3]).map(k => ({ ...k, spins: true }));
        row.size = pick([4, 5]);
      }
    }
    row.move ??= track(b.translateFrame, k => [num(k.x, 0), num(k.y, 0)], total);
    row.turn ??= unwind(
      track(b.rotateFrame, k => [num(k.rotate, 0) * RAD, num(k.skew, 0) * RAD], total),
      0,
      k => k.clockwise
    );
    row.size ??= track(b.scaleFrame, k => [num(k.x, 1), num(k.y, 1)], total);
    for (const [name, keys] of Object.entries(row)) row[name] = paced(keys, b, clip, name === 'turn' ? [0] : []);
    clip.bones.set(boneOf.get(b.name), row);
  }
  for (const s of raw.slot ?? []) {
    const slot = armature.slots.findIndex(x => x.name === s.name);
    if (slot < 0) continue;
    const row = {};
    if (s.frame) {
      row.show = track(s.frame, k => [num(k.displayIndex, 0)], total);
      row.color = track(s.frame, k => readColor(k.color), total);
    }
    if (s.displayFrame) row.show = track(s.displayFrame, k => [num(k.value, num(k.displayIndex, 0))], total);
    // Another picture comes at once, whatever easing its key has for the colour.
    row.show?.forEach(k => Object.assign(k, { ease: null, v: [Math.min(armature.slots[slot].last, k.v[0])] }));
    if (s.colorFrame) row.color = track(s.colorFrame, k => readColor(k.value ?? k.color), total);
    for (const [name, keys] of Object.entries(row)) row[name] = paced(keys, s, clip);
    clip.slots.set(slot, row);
  }
  for (const d of raw.ffd ?? []) {
    const slot = armature.slots.findIndex(x => x.name === d.slot);
    const keys = track(d.frame, bentBy, total);
    if (slot >= 0 && keys) clip.deforms.push({ slot, display: d.name, skin: d.skin ?? '', keys });
  }
  for (const c of raw.ik ?? []) {
    const keys = track(c.frame, k => [num(k.weight, 1), yes(k.bendPositive, true) ? 1 : 0], total);
    if (keys) clip.ik.set(c.name, keys);
  }
  // From 5.6 on a clip can have lines of further kinds. They stand together in one list, each with a number for its kind.
  for (const t of more) {
    const bone = boneOf.get(t.name) ?? -1,
      slot = armature.slots.findIndex(x => x.name === t.name),
      [whose, field, read] = LINES[t.type] ?? [];
    if (read) {
      const [at, rows] = whose === 'bone' ? [bone, clip.bones] : [slot, clip.slots],
        keys = at < 0 ? null : paced(track(t.frame, read, total), t, clip, field === 'turn' ? [0] : []);
      if (!keys) continue;
      if (field === 'show')
        keys.forEach(k => Object.assign(k, { ease: null, v: [Math.min(armature.slots[at].last, k.v[0])] }));
      if (!rows.has(at)) rows.set(at, {});
      rows.get(at)[field] = keys;
    } else if (t.type === 30) {
      const keys = track(t.frame, k => [num(k.y, 1), num(k.x, 1) > 0 ? 1 : 0], total);
      if (keys) clip.ik.set(t.name, keys);
    } else if (t.type === 22) {
      const keys = track(t.frame, bentBy, total);
      if (slot >= 0 && keys) clip.deforms.push({ slot, display: t.name, skin: '', keys });
    } else if (t.type === 50) {
      const count = armature.bones[bone]?.grid?.points.length,
        keys = count && track(t.frame, k => spread(bentBy(k), count / 2), total);
      if (keys) clip.bends.set(bone, keys);
    } else if (t.type >= 40 && t.type <= 42)
      problems.push(
        say(
          `The clip ${raw.name} drives the clip ${t.name}, which was left out.`,
          `动画 ${raw.name} 用时间轴带动另一个动画 ${t.name}，没有实现`
        )
      );
  }
  if (raw.zOrder?.frame?.length) clip.order = track(raw.zOrder.frame, k => k.zOrder ?? [], total);
  // What a clip says stands beside its figure, and on the keys of bones and slots. The runtime puts it all on one line.
  const speak = (rows, bone, slot) => {
    for (const { f, raw: key } of rows) clip.events.push(...saidBy(key, bone, slot).map(one => ({ frame: f, ...one })));
  };
  let f = 0;
  speak((raw.frame ?? []).map(key => ({ raw: key, f: (f += num(key.duration, 1)) - num(key.duration, 1) })));
  for (const b of raw.bone ?? [])
    if (boneOf.has(b.name))
      speak(placed(b.frame, total), b.name, armature.slots.some(s => s.name === b.name) ? b.name : undefined);
  for (const s of raw.slot ?? []) {
    const slot = armature.slots.find(x => x.name === s.name);
    if (slot) speak(placed(s.displayFrame ?? s.frame, total), armature.bones[slot.bone]?.name, s.name);
  }
  clip.events.sort((a, b) => a.frame - b.frame);
  return clip;
}

/** What a key adds to the points of a mesh or a surface: numbers from one place in the list on. */
const bentBy = key => ({ from: num(key.offset, 0), values: key.vertices ?? key.value ?? [] });

/**
 * Reads one `*_ske.json` of version 4 or later. `problems` collects what the data asks for and this reader leaves out.
 * `runtime56` says that the game ran on DragonBones 5.6 or before: the strength of IK, clips of one frame, and slants at
 * the end of a round went otherwise.
 */
export function readDragonBones(ske, { runtime56 = false } = {}) {
  if (!ske || !Array.isArray(ske.armature))
    throw new TypeError(
      say('This is no DragonBones skeleton: it has no armature.', '不是龙骨骨架 JSON（缺 armature）')
    );
  const armatures = ske.armature.map(a => {
    const problems = [];
    const bones = (a.bone ?? []).map(b => ({
      name: b.name,
      parentName: b.parent ?? null,
      bind: readTransform(b.transform),
      length: num(b.length, 0),
      moves: yes(b.inheritTranslation, true),
      turns: yes(b.inheritRotation, true),
      scales: yes(b.inheritScale, true),
      alpha: num(b.alpha, 1),
      grid: kindOf(b.type, BONES) === 'surface' ? gridOf(b) : null
    }));
    // Parents first, otherwise in the file's order.
    const sorted = [],
      left = [...bones];
    while (left.length) {
      const i = left.findIndex(b => !b.parentName || sorted.some(s => s.name === b.parentName));
      if (i < 0)
        throw new TypeError(
          say(
            `The bones of the armature ${a.name} hang on each other in a ring, or on one that is not there.`,
            `骨架 ${a.name} 的骨骼层级有环或缺父骨骼`
          )
        );
      sorted.push(...left.splice(i, 1));
    }
    for (const b of sorted) {
      b.parent = b.parentName ? sorted.findIndex(s => s.name === b.parentName) : -1;
      // The bone that a surface lies on, through any others between them.
      if (b.grid) b.base = sorted[b.parent]?.grid ? sorted[b.parent].base : b.parent;
    }
    const slots = (a.slot ?? []).map(s => ({
      name: s.name,
      bone: sorted.findIndex(b => b.name === s.parent),
      show: num(s.displayIndex, 0),
      blend: s.blendMode ?? 'normal',
      color: readColor(s.color),
      alpha: num(s.alpha, 1),
      z: num(s.zIndex, 0),
      orders: ordersOf(s.actions)
    }));
    const skins = (a.skin?.length ? a.skin : [{ name: '', slot: [] }]).map(sk => ({
      name: !sk.name || sk.name === 'default' ? 'default' : sk.name,
      displays: new Map(
        (sk.slot ?? []).map(s => [s.name, (s.display ?? []).map(d => readDisplay(d, sorted, a.bone ?? [], problems))])
      )
    }));
    // A number beyond the last display means that one.
    for (const s of slots) {
      s.last = Math.max(0, ...skins.map(k => k.displays.get(s.name)?.length ?? 0)) - 1;
      s.show = Math.min(s.last, s.show);
    }
    const ik = (a.ik ?? []).map(k => {
      const bone = sorted.findIndex(b => b.name === k.bone);
      return {
        name: k.name,
        bone,
        root: num(k.chain, 0) > 0 && bone >= 0 ? sorted[bone].parent : -1,
        target: sorted.findIndex(b => b.name === k.target),
        bend: yes(k.bendPositive, true),
        weight: num(k.weight, 1)
      };
    });
    const paths = (a.path ?? []).flatMap(p => {
      const slot = slots.findIndex(s => s.name === p.target),
        list = skins.find(k => k.name === 'default')?.displays.get(p.target) ?? [],
        path = list.find(d => d?.type === 'path' && d.name === (p.targetDisplay ?? p.target)),
        laid = (p.bones ?? []).map(name => sorted.findIndex(b => b.name === name)).filter(i => i >= 0);
      if (slot < 0 || !path || !laid.length) return [];
      return {
        name: p.name,
        slot,
        path,
        bones: laid,
        byShare: kindOf(p.positionMode, ['percent', 'fixed']) === 'percent',
        gaps: kindOf(p.spacingMode, GAPS),
        turn: kindOf(p.rotateMode, TURNS),
        position: num(p.position, 0),
        spacing: num(p.spacing, 0),
        offset: num(p.rotateOffset, 0),
        turns: num(p.rotateMix, 1),
        moves: num(p.translateMix, 1)
      };
    });
    // Each of them has its turn when the first bone that it moves has.
    const first = c => (c.path ? c.bones[0] : c.root < 0 ? c.bone : c.root),
      constraints = [...ik, ...paths].sort((x, y) => first(x) - first(y));
    const armature = {
      name: a.name,
      type: a.type,
      fps: num(a.frameRate, num(ske.frameRate, 24)) || 24,
      bones: sorted,
      slots,
      skins,
      ik,
      paths,
      constraints,
      problems,
      runtime56,
      aabb: a.aabb
    };
    armature.clips = (a.animation ?? []).map(n => readClip(n, armature, problems));
    // The clip that plays when none is named: of the default orders the last whose clip is there.
    armature.start =
      ordersOf(a.defaultActions)
        .filter(one => one.order === 'play' && armature.clips.some(c => c.name === one.name))
        .at(-1)?.name ?? null;
    return armature;
  });
  return { name: ske.name, version: ske.version, armatures };
}

/** The grid of a surface, unless the file has too few points for it. */
function gridOf(b) {
  const across = num(b.segmentX, 0),
    down = num(b.segmentY, 0),
    points = b.vertices ?? [];
  return across > 0 && down > 0 && points.length >= (across + 1) * (down + 1) * 2 ? { across, down, points } : null;
}

function readDisplay(d, bones, rawBones, problems) {
  if (!d) return null;
  const type = kindOf(d.type, DISPLAYS);
  const out = { type, name: d.name, path: d.path ?? d.name, matrix: toMatrix(readTransform(d.transform)) };
  // Without a pivot a picture hangs by its middle, and one that lacks a number has 0 there.
  if (type === 'image') {
    out.pivot = d.pivot ? [num(d.pivot.x, 0), num(d.pivot.y, 0)] : [0.5, 0.5];
    if (d.pin) out.pin = [d.pin.x, d.pin.y];
  }
  if (type === 'mesh' || type === 'path') {
    if (d.share) {
      out.share = d.share;
      return out;
    }
    out.vertices = d.vertices;
    if (type === 'mesh') Object.assign(out, { uvs: d.uvs, triangles: d.triangles });
    else Object.assign(out, { closed: yes(d.closed, false), even: yes(d.constantSpeed, false), lengths: d.lengths });
    if (d.weights?.length) {
      // weights: per vertex a count, then pairs of (bone index in the file's bone list, weight).
      const binds = new Map(),
        boneAt = i => bones.findIndex(b => b.name === rawBones[i].name);
      for (let i = 0; i + 6 < (d.bonePose?.length ?? 0); i += 7)
        binds.set(d.bonePose[i], { bone: boneAt(d.bonePose[i]), inverse: invert(d.bonePose.slice(i + 1, i + 7)) });
      // Without the poses of the bones, `vertices` has a point for each weight, which lies in the space of its bone.
      out.loose = !d.bonePose;
      for (const i of out.loose ? d.bones : []) binds.set(i, { bone: boneAt(i) });
      out.slotPose = d.slotPose;
      out.influences = [];
      for (let i = 0, pair = 0; i < d.weights.length; ) {
        const list = [];
        for (let left = d.weights[i++]; left > 0; left--, i += 2)
          list.push({ ...binds.get(d.weights[i]), weight: d.weights[i + 1], pair: pair++ });
        out.influences.push(list);
      }
      if (type === 'path') out.influences.forEach((list, i) => list.forEach(w => ([w.x, w.y] = localPoint(out, w, i))));
    }
  } else if (type === 'armature') out.orders = ordersOf(d.actions);
  else if (type === 'boundingbox') {
    out.shape = kindOf(d.subType, AREAS);
    if (out.shape === 'polygon') out.vertices = d.vertices ?? [];
    else Object.assign(out, { width: num(d.width, 0), height: num(d.height, 0) });
  }
  return out;
}

// ---- Posing -------------------------------------------------------------------------------------------------------

/** Where a point of a mesh lies on one of the bones that pull it, with the numbers that a clip adds to the points. */
export function localPoint(mesh, { pair, inverse }, i, offsets = null) {
  const at = k => [
    mesh.vertices[k * 2] + (offsets?.[k * 2] ?? 0),
    mesh.vertices[k * 2 + 1] + (offsets?.[k * 2 + 1] ?? 0)
  ];
  return mesh.loose ? at(pair) : apply(inverse, ...apply(mesh.slotPose, ...at(i)));
}

/** The local transform of every bone at a frame, before parents and constraints. */
export function localPose(armature, clip, frame, loop = clip?.playTimes === 0) {
  return armature.bones.map((b, i) => {
    const t = { ...b.bind },
      row = clip?.bones.get(i);
    if (row?.move) [t.x, t.y] = sample(row.move, frame, loop).map((v, k) => v + (k ? b.bind.y : b.bind.x));
    if (row?.turn) {
      const [r, s] = sample(row.turn, frame, loop, armature.runtime56 ? [0] : [0, 1]);
      t.rotation += r;
      t.skew += s;
    }
    if (row?.size) {
      const [x, y] = sample(row.size, frame, loop);
      t.sx *= x;
      t.sy *= y;
    }
    return t;
  });
}

/** Where the x axis of a bone points: a negative width turns it round. Without a width it points nowhere, and its own angle counts. */
const pointing = (m, angle) => (Math.abs(m[0]) + Math.abs(m[1]) > 1e-9 ? turnOf(m) : angle);

/**
 * World matrices from local transforms: how a bone inherits, then the constraints in their order. `weights` are the
 * strengths of the IK constraints, `bends` what the clip adds to the points of a surface, `shown` the display of each slot.
 */
export function worldPose(armature, locals, { weights = null, bends = null, shown = null } = {}) {
  const { bones, constraints } = armature;
  const world = [],
    turn = [],
    sheets = sheetsOf(bones, bends);
  /** How large a bone is, with the sign it was made with. */
  const sizeOf = i => {
    const m = world[i],
      { sx, sy } = bones[i].bind;
    return [
      Math.hypot(m[0], m[1]) * (sx < 0 ? Math.sign(m[0]) : 1),
      Math.hypot(m[2], m[3]) * (sy < 0 ? Math.sign(m[3]) : 1)
    ];
  };
  const place = i => {
    const b = bones[i],
      t = locals[i];
    if (b.grid) {
      world[i] = b.base < 0 ? sheets[i] : laidOn(world[b.base], sheets[i]);
      turn[i] = turnOf(world[i]);
      return;
    }
    if (b.parent < 0) {
      world[i] = toMatrix(t);
      turn[i] = pointing(world[i], t.rotation);
      return;
    }
    const surface = bones[b.parent].grid ? bones[b.parent] : null,
      p = under(world[b.parent], t.x, t.y);
    if (surface && b.scales && surface.base >= 0) {
      // On a surface it goes with the place it stands on, turns with the whole, and has the size of the bone below.
      const [sx, sy] = sizeOf(surface.base),
        [x, y] = apply(p, t.x, t.y);
      world[i] = toMatrix({
        ...t,
        x,
        y,
        rotation: t.rotation + (b.turns ? turn[b.parent] : 0),
        sx: t.sx * sx,
        sy: t.sy * sy
      });
      turn[i] = turnOf(world[i]);
      return;
    }
    const above = surface ? turn[b.parent] : pointing(p, turn[b.parent]);
    if (b.scales && !surface) {
      let undone = above;
      if (locals[b.parent].sx < 0) {
        // The runtime did not see that a negative width turns the parent round. Where it read the turn from a matrix, it is less than a quarter.
        const { parent, scales } = bones[b.parent];
        undone = parent < 0 || !scales ? above + Math.PI : Math.atan(p[1] / p[0]) || 0;
      }
      const own = b.turns ? t : { ...t, rotation: t.rotation - undone };
      world[i] = multiply(p, toMatrix(own));
      if (!b.moves) world[i] = [...world[i].slice(0, 4), t.x, t.y];
      turn[i] = turnOf(world[i]);
    } else {
      // Keeps its own size: only the place and, unless told otherwise, the turn of the parent count.
      const [x, y] = b.moves ? apply(p, t.x, t.y) : [t.x, t.y];
      const own = { ...t, x, y };
      if (b.turns) {
        const mirrored = p[0] * p[3] - p[1] * p[2] < 0;
        own.rotation = mirrored ? above - t.rotation : t.rotation + above;
        if (mirrored) own.skew += Math.PI;
      }
      world[i] = toMatrix(own);
      turn[i] = pointing(world[i], own.rotation);
    }
  };
  for (let i = 0; i < bones.length; i++) place(i);
  for (const c of constraints) {
    let solved;
    if (c.path) {
      // It works while the slot shows the path that it was made with.
      if (shown && shown[c.slot] !== c.path) continue;
      const home = armature.slots[c.slot].bone,
        path = trail(c.path, pointsOf(c.path, world, home)),
        m = world[home];
      if (!path) continue;
      follow(c, path, { bones, world, place, mirrored: m[0] * m[3] - m[1] * m[2] <= 0 });
      for (const i of c.bones) turn[i] = turnOf(world[i]);
      solved = new Set(c.bones);
    } else {
      if (c.bone < 0 || c.target < 0) continue;
      const weight = weights?.get(c.name)?.[0] ?? c.weight;
      const bend = weights?.has(c.name) ? !!weights.get(c.name)[1] : c.bend;
      solve(armature, world, turn, { ...c, weight, bend });
      solved = new Set([c.bone, c.root]);
    }
    // Everything below the turned bones follows, the turned bones themselves stay as solved.
    for (let i = 0; i < bones.length; i++) {
      let p = bones[i].parent;
      while (p >= 0 && !solved.has(p)) p = bones[p].parent;
      if (p >= 0 && !solved.has(i)) place(i);
    }
  }
  return world;
}

/** Turns a matrix so that its x axis points along `angle`; its scale and skew stay. */
function face(m, angle) {
  const d = angle - turnOf(m),
    c = Math.cos(d),
    s = Math.sin(d);
  return [c * m[0] - s * m[1], s * m[0] + c * m[1], c * m[2] - s * m[3], s * m[2] + c * m[3], m[4], m[5]];
}
function solve(armature, world, turn, c) {
  const tip = world[c.bone],
    goal = [world[c.target][4], world[c.target][5]];
  const length = Math.hypot(tip[0], tip[1]) * armature.bones[c.bone].length;
  if (c.root < 0) {
    const want = Math.atan2(goal[1] - tip[5], goal[0] - tip[4]);
    turn[c.bone] += wrapAngle(want - turn[c.bone]) * c.weight;
    world[c.bone] = face(tip, turn[c.bone]);
    return;
  }
  const root = world[c.root];
  const upper = Math.hypot(tip[4] - root[4], tip[5] - root[5]);
  const reach = Math.hypot(goal[0] - root[4], goal[1] - root[5]);
  const straight = Math.atan2(goal[1] - root[5], goal[0] - root[4]);
  let want = straight;
  if (upper + length > reach && reach + length > upper && reach + upper > length) {
    // The law of cosines gives the angle at the root; `bend` says on which side of the straight line the knee is.
    const corner = Math.acos(
      Math.max(-1, Math.min(1, (upper * upper + reach * reach - length * length) / (2 * upper * reach)))
    );
    const above = armature.bones[c.root].parent;
    const mirrored = above >= 0 && world[above][0] * world[above][3] - world[above][1] * world[above][2] < 0;
    want = straight + (c.bend === mirrored ? corner : -corner);
  } else if (upper + length > reach && upper < length) want = straight + Math.PI;
  const now = Math.atan2(tip[5] - root[5], tip[4] - root[4]);
  const whole = wrapAngle(want - now),
    swing = whole * c.weight;
  turn[c.root] += swing;
  world[c.root] = face(root, turn[c.root]);
  const knee = [root[4] + Math.cos(now + swing) * upper, root[5] + Math.sin(now + swing) * upper];
  const aim = Math.atan2(goal[1] - knee[1], goal[0] - knee[0]);
  // The lower bone turns with the upper one and bends on its own. Each takes its short way, which only shows below full strength.
  turn[c.bone] += (whole + wrapAngle(aim - whole - turn[c.bone])) * c.weight;
  world[c.bone] = face([...tip.slice(0, 4), ...knee], turn[c.bone]);
}

/**
 * How strong a constraint is while a clip has keys for it. Up to DragonBones 5.6 (`eases`) it passes from key to key as an
 * editor shows it. Measured in 5.7: only a key with an easing towards a next key sets the strength, at once and without a
 * transition, and until such a key comes the constraint is off. In a clip that runs in a loop the last key eases too,
 * towards the first.
 */
function strengthAt(keys, frame, loop, eases) {
  if (eases) return [sample(keys, frame, loop)[0], (keys.findLast(k => k.f <= frame) ?? keys[0]).v[1]];
  for (let i = keys.length - 1; i >= 0; i--) {
    const next = i < keys.length - 1 || (loop && i > 0);
    if (next && keys[i].ease && keys[i].f <= frame) return keys[i].v;
  }
  return [0, 1];
}

/** What a clip adds to the points of each surface at a frame. */
export const bendsAt = (clip, frame, loop = clip?.playTimes === 0) =>
  clip?.bends.size ? new Map([...clip.bends].map(([i, keys]) => [i, sample(keys, frame, loop)])) : null;

/** Which display a slot shows in a clip at a frame, and its colour with all that it hangs on. */
export function lookOf(
  armature,
  clip,
  frame,
  i,
  { loop = clip?.playTimes === 0, skin = 'default', displays = {} } = {}
) {
  const slot = armature.slots[i],
    row = clip?.slots.get(i),
    list = displaysOf(armature, skin, slot.name),
    show = Math.min(list.length - 1, displays[slot.name] ?? (row?.show ? sample(row.show, frame, loop)[0] : slot.show)),
    color = row?.color ? sample(row.color, frame, loop) : slot.color;
  /** How much of a bone or a slot can be seen, with all that it hangs on. */
  const seen = (rows, one, at) =>
      one ? (rows?.get(at)?.alpha ? sample(rows.get(at).alpha, frame, loop)[0] : one.alpha) * boneSeen(one.parent) : 1,
    boneSeen = at => seen(clip?.bones, armature.bones[at], at),
    alpha = seen(clip?.slots, { alpha: slot.alpha, parent: slot.bone }, i);
  return { show, display: list[show] ?? null, color: alpha === 1 ? color : [color[0] * alpha, ...color.slice(1)] };
}
/** Bones, slots and draw order of one clip at one frame. */
export function poseAt(armature, clip, frame, options = {}) {
  const { loop = clip?.playTimes === 0 } = options,
    locals = localPose(armature, clip, frame, loop);
  let weights = null;
  if (clip?.ik.size)
    weights = new Map([...clip.ik].map(([n, keys]) => [n, strengthAt(keys, frame, loop, armature.runtime56)]));
  const looks = armature.slots.map((_, i) => lookOf(armature, clip, frame, i, options)),
    shown = looks.map(look => look.display),
    world = worldPose(armature, locals, { weights, bends: bendsAt(clip, frame, loop), shown });
  const slots = armature.slots.map((s, i) => {
    const display = shown[i];
    return {
      name: s.name,
      bone: s.bone,
      ...looks[i],
      blend: s.blend,
      // On a surface a picture goes as one piece, with the place that it hangs by.
      matrix: display && display.type !== 'mesh' ? under(world[s.bone], ...display.matrix.slice(4)) : world[s.bone]
    };
  });
  return { locals, world, slots, order: orderAt(armature, clip, frame) };
}
export const displaysOf = (armature, skin, slot) =>
  armature.skins.find(k => k.name === skin)?.displays.get(slot) ??
  armature.skins.find(k => k.name === 'default')?.displays.get(slot) ??
  armature.skins[0]?.displays.get(slot) ??
  [];

/** Slot indices from back to front. A key lists moved slots as pairs of slot index and places moved. */
export function orderAt(armature, clip, frame) {
  let order = armature.slots.map((_, i) => i);
  if (clip?.order) {
    let i = clip.order.length - 1;
    while (i > 0 && clip.order[i].f > frame) i--;
    order = orderOf(armature, clip.order[i].v);
  }
  // A layer counts more than any place in the order.
  const layers = armature.slots.map((s, i) => {
    const z = clip?.slots.get(i)?.z;
    return z ? sample(z, frame)[0] : s.z;
  });
  return layers.some(Boolean)
    ? order
        .map((slot, at) => [layers[slot] * 1000 + at, slot])
        .sort((a, b) => a[0] - b[0])
        .map(([, slot]) => slot)
    : order;
}
export function orderOf(armature, pairs) {
  const count = armature.slots.length,
    result = new Array(count).fill(-1),
    moved = new Set();
  for (let k = 0; k + 1 < pairs.length; k += 2) {
    result[pairs[k] + pairs[k + 1]] = pairs[k];
    moved.add(pairs[k]);
  }
  let next = 0;
  for (let i = 0; i < count; i++) {
    if (moved.has(i)) continue;
    while (result[next] !== -1) next++;
    result[next] = i;
  }
  return result;
}

/** The offsets a deform track gives each vertex of a mesh at a frame, in the mesh's own space, or null. */
export function deformAt(clip, slot, display, frame, count, skin = 'default') {
  const rows = clip?.deforms.filter(x => x.slot === slot && x.display === display),
    d = rows?.find(x => (x.skin || 'default') === skin) ?? rows?.[0];
  if (!d) return null;
  const full = d.keys.map(k => ({ ...k, v: spread(k.v, count) }));
  return sample(full, frame, clip.playTimes === 0);
}
export const spread = (key, count) => {
  const v = new Array(count * 2).fill(0);
  for (let i = 0; i < key.values.length && key.from + i < v.length; i++) v[key.from + i] = key.values[i];
  return v;
};

/** Mesh vertices in armature space. */
export function meshPoints(mesh, world, slotMatrix, offsets) {
  const out = [];
  if (!mesh.influences) {
    // On a surface each point goes with its own place, and what the display says of itself does not count.
    const m = slotMatrix.on ? null : multiply(slotMatrix, mesh.matrix);
    for (let i = 0; i < mesh.vertices.length; i += 2) {
      const [x, y] = [mesh.vertices[i] + (offsets?.[i] ?? 0), mesh.vertices[i + 1] + (offsets?.[i + 1] ?? 0)];
      out.push(...apply(m ?? under(slotMatrix, x, y), x, y));
    }
    return out;
  }
  for (let i = 0; i < mesh.influences.length; i++) {
    let x = 0,
      y = 0;
    for (const w of mesh.influences[i]) {
      const q = apply(world[w.bone], ...localPoint(mesh, w, i, offsets));
      x += q[0] * w.weight;
      y += q[1] * w.weight;
    }
    out.push(x, y);
  }
  return out;
}
