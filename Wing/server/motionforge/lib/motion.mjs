// SPDX-License-Identifier: Apache-2.0
// Compiles a motion brief — the clips a game needs, written as key poses — into Spine animation timelines.
// No clip is built in: names, counts, timing and poses all come from the brief. Presets are data a brief may start from.
import { readFileSync, readdirSync } from 'node:fs';

const NAME = /^[a-z][a-z0-9_]*$/;
const EASES = new Set(['smooth', 'linear', 'stepped', 'in', 'out', 'sharp']);
const PRESETS = new URL('../presets/', import.meta.url);
// Each channel of a pose is its own Spine timeline, so a key that moves only x leaves y to its own keys.
const TIMELINES = {
  rotate: ['rotate'],
  x: ['translatex'],
  y: ['translatey'],
  scale: ['scalex', 'scaley'],
  scaleX: ['scalex'],
  scaleY: ['scaley']
};

function fail(message) {
  throw new Error('Motion brief: ' + message);
}
function finite(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(label + ' must be a finite number');
  return value;
}
function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(label + ' must be an object');
  return value;
}
const round = value => Math.round(value * 1e7) / 1e7 || 0;

/** The presets shipped beside the compiler, by name. They are examples to start from, not a list of what can be made. */
export function listPresets() {
  return readdirSync(PRESETS)
    .filter(file => file.endsWith('.json'))
    .map(file => file.slice(0, -5))
    .sort();
}
export function readPreset(name) {
  if (typeof name !== 'string' || !NAME.test(name) || !listPresets().includes(name)) fail('unknown preset ' + name);
  return JSON.parse(readFileSync(new URL(name + '.json', PRESETS), 'utf8'));
}

/**
 * Tangents that keep a track smooth through passing keys and flat where it turns back, so no key overshoots: the
 * slope at a key is the smaller of its two neighbouring slopes when they agree in sign, and zero otherwise.
 */
function slopes(times, values, loop) {
  const n = values.length,
    gaps = [];
  for (let i = 0; i + 1 < n; i++) gaps.push((values[i + 1] - values[i]) / (times[i + 1] - times[i]));
  const at = (before, after) =>
    before * after > 0 ? Math.sign(before) * Math.min(Math.abs(before), Math.abs(after)) : 0;
  const result = [0];
  for (let i = 1; i + 1 < n; i++) result.push(at(gaps[i - 1], gaps[i]));
  result.push(0);
  // A loop's two ends are one key: give both the slope through the seam.
  if (loop && n > 2) result[0] = result[n - 1] = at(gaps[n - 2], gaps[0]);
  return result;
}
/** One Spine 4.x curve segment: absolute times and values of the two handles. */
function bezier(t0, v0, s0, t1, v1, s1, ease) {
  const third = (t1 - t0) / 3;
  if (ease === 'in') return [t0 + third * 1.5, v0, t1 - third * 0.3, v1];
  if (ease === 'out') return [t0 + third * 0.3, v0 + (v1 - v0) * 0.6, t1 - third * 1.5, v1];
  if (ease === 'sharp') return [t0 + third * 0.15, v0 + (v1 - v0) * 0.85, t1 - third * 0.6, v1];
  return [t0 + third, v0 + s0 * third, t1 - third, v1 - s1 * third];
}

/**
 * The keys of one timeline through a clip. A timeline takes keys only where the brief gives a value. It starts at rest
 * unless its first key says otherwise, and ends at rest (`settle`), at its first value (a loop), or where it was last
 * put (`settle: false`).
 */
function track(points, duration, loop, settle, rest) {
  const keys = new Map();
  for (const point of points) keys.set(point.time, point);
  if (!keys.has(0)) keys.set(0, { time: 0, value: rest, ease: 'smooth' });
  const ordered = [...keys.values()].sort((a, b) => a.time - b.time);
  const last = ordered.at(-1);
  if (last.time < duration) {
    ordered.push({ time: duration, value: loop ? ordered[0].value : settle ? rest : last.value, ease: 'smooth' });
  } else if (loop && Math.abs(last.value - ordered[0].value) > 1e-9) {
    fail('a looping clip must end where it starts; leave its last key out or match its first');
  }
  return ordered;
}
/** Single-value Spine timeline frames; the ease of a key shapes the way into it from the key before. */
function frames(keys, loop) {
  const times = keys.map(key => key.time),
    values = keys.map(key => key.value);
  const tangent = slopes(times, values, loop);
  return keys.map((key, i) => {
    const frame = { time: round(key.time), value: round(values[i]) };
    if (i + 1 < keys.length) {
      const ease = keys[i + 1].ease ?? 'smooth';
      if (ease === 'stepped') frame.curve = 'stepped';
      else if (ease !== 'linear')
        frame.curve = bezier(times[i], values[i], tangent[i], times[i + 1], values[i + 1], tangent[i + 1], ease).map(
          round
        );
    }
    return frame;
  });
}

/**
 * Compiles a brief into `{events?, animations}` for the rig builder.
 * @param {object} brief - `{roles?, facing?, height?, events?, clips: [...]}`; see the Skill's motion reference.
 * @param {{bones: string[], slots: Record<string, string[]>, height?: number, facing?: number}} rig - what the
 *   timelines may name: bone names and each slot's attachments, with the character's world height and facing.
 */
export function compileMotion(brief, rig) {
  object(brief, 'the brief');
  const roles = brief.roles === undefined ? {} : object(brief.roles, 'roles');
  for (const [role, bone] of Object.entries(roles))
    if (!NAME.test(role) || !rig.bones.includes(bone)) fail('role ' + role + ' must name a bone of the rig');
  const facing = brief.facing ?? rig.facing ?? 1;
  if (facing !== 1 && facing !== -1) fail('facing must be 1 or -1');
  const height = finite(brief.height ?? rig.height ?? 1, 'height');
  if (height <= 0) fail('height must be positive');
  const events = {};
  for (const [name, definition] of Object.entries(brief.events === undefined ? {} : object(brief.events, 'events'))) {
    if (!name.trim() || name.length > 64) fail('event names must be 1–64 characters');
    events[name] = object(definition, 'event ' + name);
  }
  if (!Array.isArray(brief.clips) || brief.clips.length === 0 || brief.clips.length > 256)
    fail('clips must list the 1–256 clips the game needs');
  const animations = {};
  for (const [index, raw] of brief.clips.entries()) {
    const clip = object(raw, 'clip ' + index);
    const preset = clip.preset === undefined ? undefined : readPreset(clip.preset);
    const name = clip.name;
    if (typeof name !== 'string' || !name || name !== name.trim() || name.length > 64 || name in animations)
      fail('clip ' + index + ' needs a unique name of 1–64 characters');
    const duration = finite(clip.duration ?? preset?.duration ?? 1, name + ' duration');
    if (duration < 0.05 || duration > 600) fail(name + ' duration must be 0.05–600 seconds');
    const loop = clip.loop ?? preset?.loop ?? false,
      settle = clip.settle ?? true;
    if (typeof loop !== 'boolean' || typeof settle !== 'boolean') fail(name + ' loop and settle are booleans');
    const intensity = finite(clip.intensity ?? 1, name + ' intensity');
    if (intensity <= 0 || intensity > 4) fail(name + ' intensity must be above 0 and at most 4');
    const units = clip.units ?? 'height';
    if (units !== 'height' && units !== 'world') fail(name + ' units are height or world');
    if (clip.keys !== undefined && !Array.isArray(clip.keys)) fail(name + ' keys must be a list');
    const presetKeys = preset?.keys ?? [];
    const keys = [...presetKeys, ...(clip.keys ?? [])];
    if (keys.length === 0) fail(name + ' needs keys or a preset');
    const channels = new Map(),
      clipEvents = [];
    for (const [k, rawKey] of keys.entries()) {
      const key = object(rawKey, name + ' key ' + k);
      const time =
        key.time !== undefined ? finite(key.time, name + ' key time') : finite(key.at, name + ' key at') * duration;
      if (time < 0 || time > duration + 1e-9) fail(name + ' key ' + k + ' lies outside the clip');
      const ease = key.ease ?? 'smooth';
      if (!EASES.has(ease)) fail(name + ' key ' + k + ' has an unknown ease ' + ease);
      for (const [target, pose] of Object.entries(key.pose === undefined ? {} : object(key.pose, 'pose'))) {
        const bone = roles[target] ?? target;
        if (!rig.bones.includes(bone)) {
          // A preset is written for many rigs: a role of it that this rig does not map is left out.
          if (k < presetKeys.length && !(target in roles)) continue;
          fail(name + ' poses ' + target + ', which is neither a role nor a bone');
        }
        for (const [channel, value] of Object.entries(object(pose, 'pose of ' + target))) {
          if (!(channel in TIMELINES))
            fail(name + ' uses unknown channel ' + channel + '; use ' + Object.keys(TIMELINES).join(', '));
          finite(value, name + ' ' + target + '.' + channel);
          // Rotation and x mirror with the facing; lengths are fractions of the character's height unless in world units.
          const length = units === 'height' ? height : 1;
          const amount =
            channel === 'rotate'
              ? value * intensity * facing
              : channel === 'x'
                ? value * intensity * length * facing
                : channel === 'y'
                  ? value * intensity * length
                  : 1 + value * intensity;
          for (const timeline of TIMELINES[channel]) {
            const id = bone + '\u0000' + timeline;
            if (!channels.has(id)) channels.set(id, { bone, timeline, points: new Map() });
            channels.get(id).points.set(time, { time, ease, value: amount });
          }
        }
      }
      if (key.events !== undefined && !Array.isArray(key.events))
        fail(name + ' key ' + k + ' events are a list of names');
      for (const event of key.events ?? []) {
        if (typeof event !== 'string' || !event.trim()) fail(name + ' key ' + k + ' events are names');
        events[event] ??= {};
        clipEvents.push({ time: round(time), name: event });
      }
    }
    const animation = {};
    for (const { bone, timeline, points } of channels.values()) {
      const rest = timeline.startsWith('scale') ? 1 : 0;
      const list = track([...points.values()], duration, loop, settle, rest);
      animation.bones ??= {};
      animation.bones[bone] ??= {};
      animation.bones[bone][timeline] = frames(list, loop);
    }
    for (const [slot, raw] of Object.entries(clip.slots ?? {})) {
      if (!(slot in rig.slots)) fail(name + ' switches unknown slot ' + slot);
      if (!Array.isArray(raw)) fail(name + ' slot ' + slot + ' lists switches');
      const switches = raw.map(change => {
        const time = change.time ?? finite(change.at, name + ' ' + slot + ' at') * duration;
        if (!(time >= 0 && time <= duration))
          fail(name + ' switches slot ' + slot + ' at ' + time + ' s, outside the clip (0–' + duration + ' s)');
        const attachment = change.attachment ?? null;
        if (attachment !== null && !rig.slots[slot].includes(attachment))
          fail(name + ' shows ' + attachment + ', which slot ' + slot + ' does not have');
        return { time: round(time), name: attachment };
      });
      switches.sort((a, b) => a.time - b.time);
      animation.slots ??= {};
      animation.slots[slot] = { attachment: switches };
    }
    if (clipEvents.length) animation.events = clipEvents.sort((a, b) => a.time - b.time);
    // A clip lasts until its last key: one with no pose of its own, only rest or attachment switches, gets a still key
    // at its end so that it keeps the length the brief gives it.
    if (!animation.bones) {
      animation.bones = {
        [rig.bones[0]]: {
          rotate: [
            { time: 0, value: 0 },
            { time: round(duration), value: 0 }
          ]
        }
      };
    }
    animations[name] = animation;
  }
  return { ...(Object.keys(events).length ? { events } : {}), animations };
}

/** Key statistics per timeline, flagging dense, curve-less, evenly spaced tracks: baked motion that is hard to edit. */
export function auditKeyframes(motion) {
  const tracks = [];
  const visit = (value, path, clip) => {
    if (Array.isArray(value)) {
      if (!value.length || !value.every(key => key && typeof key === 'object' && !Array.isArray(key))) return;
      const times = value.map(key => key.time ?? 0);
      if (times.some(time => typeof time !== 'number' || !Number.isFinite(time) || time < 0))
        throw new Error('Invalid key time on ' + clip + '/' + path.join('/'));
      if (times.some((time, i) => i > 0 && times[i - 1] > time))
        throw new Error('Unordered key times on ' + clip + '/' + path.join('/'));
      const gaps = times.slice(1).map((time, i) => time - times[i]),
        span = times.at(-1) - times[0];
      const cadence = span > 0 ? gaps.length / span : 0;
      const curved = value.slice(0, -1).filter(key => Array.isArray(key.curve)).length;
      const regular = cadence > 0 && gaps.every(gap => Math.abs(gap * cadence - 1) <= 0.07);
      tracks.push({
        clip,
        channel: path.join('/'),
        keys: times.length,
        curved,
        stepped: value.slice(0, -1).filter(key => key.curve === 'stepped').length,
        keysPerSecond: Math.round(cadence * 100) / 100,
        dense: times.length >= 12 && curved === 0 && cadence >= 20 && regular
      });
      return;
    }
    if (value && typeof value === 'object')
      for (const [key, child] of Object.entries(value)) visit(child, [...path, key], clip);
  };
  for (const [name, clip] of Object.entries(motion.animations ?? {})) visit(clip, [], name);
  return { tracks, denseTracks: tracks.filter(track => track.dense).length };
}
