// SPDX-License-Identifier: Apache-2.0
// Animate offsets from the setup pose. Values on single-axis scale tracks are factors.
export const channels = ['rotate', 'translatex', 'translatey', 'scalex', 'scaley'] as const;
export type Channel = (typeof channels)[number];
export type Key = { time?: number; value?: number; curve?: 'stepped' | number[] };
export type Tracks = Partial<Record<Channel | 'translate' | 'scale', Key[]>>;
export type Animations = Record<string, { bones?: Record<string, Tracks> }>;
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
  skeleton: { spine: string; fps?: number };
  bones: Bone[];
  animations: Animations;
};

// Check what the controls read before Spine starts loading the atlas asynchronously.
// Other timelines stay opaque and are round-tripped intact.
export function readableRig(doc: Document) {
  if (!Array.isArray(doc?.bones) || !doc.bones.length || !Object.keys(doc.animations ?? {}).length) return false;
  const names = new Set<string>();
  for (const bone of doc.bones) {
    if (typeof bone?.name !== 'string' || !bone.name || names.has(bone.name)) return false;
    names.add(bone.name);
  }
  for (const clip of Object.values(doc.animations)) {
    if (!clip || typeof clip !== 'object') return false;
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
  | { type: 'curve'; mode: 'linear' | 'stepped' | 'ease' };

// Spine stores absolute time/value handles. Split both axes at the same Bezier parameter,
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
  else if (edit.type === 'remove') keys.splice(i, 1);
  else if (edit.type === 'move') {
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
    if (edit.mode === 'stepped') keys[i].curve = 'stepped';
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
