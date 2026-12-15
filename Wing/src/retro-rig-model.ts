// SPDX-License-Identifier: Apache-2.0
// Animate offsets from the setup pose. Values on single-axis scale tracks are factors.
export const channels = ['rotate', 'translatex', 'translatey', 'scalex', 'scaley'] as const;
export type Channel = (typeof channels)[number];
export type Key = { time?: number; value?: number; curve?: 'stepped' | number[] };
export type Tracks = Partial<Record<Channel | 'translate' | 'scale', Key[]>>;
export type Animations = Record<string, { bones?: Record<string, Tracks>; events?: { time?: number; name: string }[] }>;
export type Cursor = { clip: string; bone: string; channel: Channel; time: number };
export type Bone = {
  name: string;
  parent?: string;
  x?: number;
  y?: number;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
};
export type Document = {
  expressions?: Record<string, import('../server/retro-rig-edit.mjs').Expression>;
  _wingBonesMeta?: { profile?: string };
  format?: string;
  skeleton: { spine?: string; fps?: number };
  bones: Bone[];
  animations: Animations;
  events?: Record<string, unknown>;
  slots?: { name: string; bone: string; attachment?: string }[];
  skins?: { name: string; attachments?: Record<string, Record<string, unknown>> }[];
};

export const nativeRig = (document: Document) => document.format === 'egret.bones/1';

// Check what the controls read before loading the atlas asynchronously.
// Other timelines stay opaque and are round-tripped intact.
export function readableRig(doc: Document) {
  if (!Array.isArray(doc?.bones) || !doc.bones.length || !Object.keys(doc.animations ?? {}).length) return false;
  if (
    doc.slots !== undefined &&
    (!Array.isArray(doc.slots) ||
      doc.slots.some(
        slot =>
          typeof slot?.name !== 'string' ||
          typeof slot.bone !== 'string' ||
          (slot.attachment != null && typeof slot.attachment !== 'string')
      ))
  )
    return false;
  if (doc.skins !== undefined && (!Array.isArray(doc.skins) || doc.skins.some(skin => typeof skin?.name !== 'string')))
    return false;
  const names = new Set<string>();
  for (const bone of doc.bones) {
    if (typeof bone?.name !== 'string' || !bone.name || names.has(bone.name)) return false;
    names.add(bone.name);
  }
  for (const clip of Object.values(doc.animations)) {
    if (!clip || typeof clip !== 'object') return false;
    if (
      clip.events !== undefined &&
      (!Array.isArray(clip.events) ||
        clip.events.some(
          e =>
            !e ||
            typeof e !== 'object' ||
            (e.name !== undefined && typeof e.name !== 'string') ||
            !Number.isFinite(e.time ?? 0)
        ))
    )
      return false;
    for (const tracks of Object.values(clip.bones ?? {})) {
      if (!tracks || typeof tracks !== 'object') return false;
      for (const channel of channels) {
        const keys = tracks[channel];
        if (keys === undefined) continue;
        if (
          !Array.isArray(keys) ||
          keys.some(
            key =>
              !key || typeof key !== 'object' || !Number.isFinite(key.time ?? 0) || !Number.isFinite(key.value ?? 0)
          )
        )
          return false;
      }
    }
  }
  return true;
}

// Timeline times in both players are float32. Sample on that same clock,
// otherwise a first or stepped key at 0.1 s is evaluated one frame too early.
export const sampleTime = Math.fround;
export const at = (key: Key) => key.time ?? 0;
export const sameTime = (a: number, b: number) => Math.abs(a - b) < 1e-6;
export const tracksOf = (animations: Animations, { clip, bone }: Pick<Cursor, 'clip' | 'bone'>): Tracks => {
  const bones = animations[clip]?.bones;
  return bones && Object.hasOwn(bones, bone) ? bones[bone] : {};
};
export function locked(tracks: Tracks, channel: Channel) {
  return channel.startsWith('translate') ? !!tracks.translate : channel.startsWith('scale') && !!tracks.scale;
}

type Edit =
  | { type: 'set'; value: number }
  | { type: 'remove' }
  | { type: 'move'; time: number }
  | { type: 'curve'; mode: 'linear' | 'stepped' | 'ease' }
  | { type: 'handles'; curve: number[] };

// Keyframes store absolute time/value handles. Split both axes at the same Bezier parameter,
// so adding a key at the sampled pose preserves the tangents of the existing motion.
function splitSegment(keys: Key[], index: number, key: Key, fallback: number, limit: number) {
  const a = keys[index - 1],
    b = keys[index];
  if (!a?.curve || !b) return;
  if (a.curve === 'stepped') {
    key.curve = 'stepped';
    return;
  }
  if (!Array.isArray(a.curve)) return;
  const [x1, y1, x2, y2] = a.curve;
  function split(t: number, start: number, p: number, q: number, end: number) {
    const lerp = (a: number, b: number) => a + (b - a) * t;
    const left = lerp(start, p),
      mid = lerp(p, q),
      right = lerp(q, end);
    const l = lerp(left, mid),
      r = lerp(mid, right);
    return [left, l, lerp(l, r), r, right];
  }
  const x = (t: number) => split(t, at(a), x1, x2, at(b));
  let low = 0,
    high = 1;
  for (let i = 0; i < 36; i++) {
    const t = (low + high) / 2;
    if (x(t)[2] < at(key)) low = t;
    else high = t;
  }
  const t = (low + high) / 2;
  const [lx, mx, , nx, rx] = x(t);
  const [ly, my, sample, ny, ry] = split(t, a.value ?? fallback, y1, y2, b.value ?? fallback);
  const shift = (v: number) => Math.max(-limit, Math.min(limit, v + (key.value ?? fallback) - sample));
  keys[index - 1] = { ...a, curve: [Math.min(at(key), lx), ly, Math.min(at(key), mx), shift(my)] };
  key.curve = [Math.max(at(key), nx), shift(ny), Math.max(at(key), rx), ry];
}

// Invert the subdivision using the two tangents at the inserted key. Validate
// the reconstruction against both halves so unrelated hand-authored handles
// are never "restored" by guessing. This also works after a save and reload.
function joinSegment(keys: Key[], index: number, fallback: number, limit: number) {
  const a = keys[index - 1],
    middle = keys[index],
    b = keys[index + 1];
  if (!a || !b || !Array.isArray(a.curve) || !Array.isArray(middle.curve)) return;
  const left = a.curve,
    right = middle.curve;
  const t = (at(middle) - left[2]) / (right[0] - left[2]);
  if (!(t > 0 && t < 1)) return;
  const extend = (x: number, p: number, u: number) => x + (p - x) / u;
  const curve = [
    extend(at(a), left[0], t),
    extend(a.value ?? fallback, left[1], t),
    extend(at(b), right[2], 1 - t),
    extend(b.value ?? fallback, right[3], 1 - t)
  ];
  if (!curve.every((v, i) => Number.isFinite(v) && (i % 2 ? Math.abs(v) <= limit : v >= at(a) && v <= at(b)))) return;
  const probe = [{ ...a, curve }, b],
    key = { ...middle };
  splitSegment(probe, 1, key, fallback, limit);
  const same = (x: number[], y: number[]) => x.every((v, i) => Math.abs(v - y[i]) < 1e-6);
  if (same(probe[0].curve as number[], left) && same(key.curve as number[], right)) keys[index - 1] = { ...a, curve };
}

// Stretch the two neighbouring curves with their segments when a key slides within them.
function retime(key: Key, pivot: number, start: number, end: number): Key {
  if (!Array.isArray(key.curve)) return key;
  const [x1, y1, x2, y2] = key.curve;
  const stretch = (x: number) => pivot + ((x - pivot) * (end - pivot)) / (start - pivot);
  return { ...key, curve: [stretch(x1), y1, stretch(x2), y2] };
}

// Mutate only a copy of the affected track, so undo is cheap and unrelated JSON survives save.
export function editTrack(data: Animations, target: Cursor, edit: Edit): Animations {
  const { clip, bone, channel, time } = target;
  const animation = data[clip];
  const tracks = tracksOf(data, target);
  if (!animation || locked(tracks, channel) || !Number.isFinite(time) || time < 0 || time > 3600) return data;
  const keys = [...(tracks[channel] ?? [])];
  const i = keys.findIndex(k => sameTime(at(k), time));
  const scale = channel.startsWith('scale');
  const limit = scale ? 100 : 100000;
  const fallback = scale ? 1 : 0;
  if (edit.type === 'set') {
    if (!Number.isFinite(edit.value) || Math.abs(edit.value) > limit) return data;
    if (i === -1) {
      if (keys.length >= 10000) return data;
      const key = { time, value: edit.value };
      const index = keys.findIndex(k => at(k) > time);
      if (index > 0) splitSegment(keys, index, key, fallback, limit);
      keys.push(key);
    } else {
      if (keys[i].value === edit.value) return data;
      keys[i] = { ...keys[i], value: edit.value };
    }
  } else if (i < 0) return data;
  else if (edit.type === 'remove') {
    joinSegment(keys, i, fallback, limit);
    keys.splice(i, 1);
  } else if (edit.type === 'move') {
    if (!Number.isFinite(edit.time) || edit.time < 0 || edit.time > 3600 || keys.some(k => sameTime(at(k), edit.time)))
      return data;
    const prev = keys[i - 1],
      next = keys[i + 1];
    let moved = keys[i];
    if ((!prev || at(prev) < edit.time) && (!next || at(next) > edit.time)) {
      if (prev) keys[i - 1] = retime(prev, at(prev), at(moved), edit.time);
      if (next) moved = retime(moved, at(next), at(moved), edit.time);
    }
    keys[i] = { ...moved, time: edit.time };
  } else {
    if (i === keys.length - 1) return data;
    keys[i] = { ...keys[i] };
    if (edit.type === 'handles') {
      if (
        edit.curve.length !== 4 ||
        !edit.curve.every(
          (v, j) => Number.isFinite(v) && (j % 2 ? Math.abs(v) <= limit : v >= at(keys[i]) && v <= at(keys[i + 1]))
        )
      )
        return data;
      keys[i].curve = [...edit.curve];
    } else if (edit.mode === 'stepped') keys[i].curve = 'stepped';
    else if (edit.mode === 'ease') {
      const start = at(keys[i]),
        end = at(keys[i + 1]),
        offset = (end - start) * 0.4;
      keys[i].curve = [start + offset, keys[i].value ?? fallback, end - offset, keys[i + 1].value ?? fallback];
    } else delete keys[i].curve;
  }
  keys.sort((a, b) => at(a) - at(b));
  // Crossing another key may invalidate an absolute handle. Only that segment becomes linear.
  for (let j = 0; j < keys.length; j++) {
    const curve = keys[j].curve;
    if (!Array.isArray(curve)) continue;
    if (j + 1 === keys.length || [curve[0], curve[2]].some(t => t < at(keys[j]) || t > at(keys[j + 1]))) {
      keys[j] = { ...keys[j] };
      delete keys[j].curve;
    }
  }
  const next = { ...tracks };
  if (keys.length) next[channel] = keys;
  else delete next[channel];
  const bones = { ...animation.bones, [bone]: next };
  if (!Object.keys(next).length) delete bones[bone];
  return { ...data, [clip]: { ...animation, bones } };
}

// The assistant suggests absolute offsets from the setup pose, never document patches.
export function applyPose(data: Animations, target: Cursor, patch: Record<string, unknown>) {
  let next = data;
  for (const [key, channel] of [
    ['rotate', 'rotate'],
    ['x', 'translatex'],
    ['y', 'translatey']
  ] as const) {
    const value = patch[key];
    if (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 100000) {
      next = editTrack(next, { ...target, channel }, { type: 'set', value });
    }
  }
  return next;
}

export type Basis = { a: number; b: number; c: number; d: number };
export function localDelta(matrix: Basis | undefined, x: number, y: number) {
  if (!matrix) return { x, y };
  const { a, b, c, d } = matrix;
  const det = a * d - b * c;
  return Math.abs(det) < 1e-8 ? null : { x: (d * x - b * y) / det, y: (a * y - c * x) / det };
}
