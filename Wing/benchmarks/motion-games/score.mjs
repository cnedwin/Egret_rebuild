// SPDX-License-Identifier: Apache-2.0
// Score the single draft Wing actually returned. Diagnosis uses only observed
// sample times. The clean animation is reserved for post-inference checks.
import assert from 'node:assert/strict';
import { isDeepStrictEqual as same } from 'node:util';
import { createBonesRig } from '../../server/motionforge/lib/pose.mjs';

export const limits = Object.freeze({ hz: 120, degrees: 3, relativePosition: 0.01, secondsEpsilon: 1e-6 });
const inWindow = (time, f) =>
  Number.isFinite(time) && time >= f.start - limits.secondsEpsilon && time <= f.end + limits.secondsEpsilon;
const matches = (item, f) => item.kind === f.kind && item.bone === f.bone && inWindow(item.time, f);

// A repaired offset of zero can be implicit. No other key, curve, attachment
// or event is exempt from structural equality, even if visually occluded.
function editsInScope(clean, draft, truth) {
  const copy = structuredClone(draft);
  let exact = true;
  for (const { bone, channel, key } of truth) {
    const src = clean.bones[bone][channel];
    assert.ok(Number.isInteger(key) && key > 0 && key < src.length - 1);
    const t = copy.bones?.[bone]?.[channel];
    const k = t?.[key];
    if (
      !Array.isArray(t) ||
      !k ||
      typeof k !== 'object' ||
      ('value' in k && !Number.isFinite(k.value)) ||
      !Number.isFinite(k.time) ||
      k.time <= (src[key - 1].time ?? 0) ||
      k.time >= src[key + 1].time
    )
      return { scope: false, exact: false };
    const expected = src[key];
    if (!same({ ...k, value: k.value ?? 0 }, { ...expected, value: expected.value ?? 0 })) exact = false;
    if ('value' in expected) k.value = expected.value;
    else delete k.value;
    k.time = expected.time;
  }
  const scope = same(copy, clean);
  return { scope, exact: scope && exact };
}

function sampleTimes(c, draft) {
  const duration = c.request.duration;
  // Use the actual duration. A four-second clip needs at least 481 poses.
  const count = Math.ceil(duration * limits.hz);
  const times = new Set(Array.from({ length: count + 1 }, (_, i) => (duration * i) / count));
  for (const { start, peak, end } of c.truth) for (const time of [start, peak, end]) times.add(time);
  for (const clip of [c.original, c.clean, c.source.document.animations.take, draft]) {
    for (const event of clip.events ?? []) times.add(event.time ?? 0);
    for (const channels of Object.values(clip.bones)) {
      for (const keys of Object.values(channels)) for (const key of keys) times.add(key.time ?? 0);
    }
  }
  return times;
}

function measure(rig, label, times, skin) {
  let maxPosition = 0,
    maxDegrees = 0;
  for (const time of times) {
    const get = animation => rig.pose({ animation, time, skin });
    const ref = get('original'),
      pose = get(label);
    assert.equal(pose.bones.length, ref.bones.length);
    assert.equal(pose.draws.length, ref.draws.length);
    for (const [i, b] of pose.bones.entries()) {
      const a = ref.bones[i];
      maxPosition = Math.max(maxPosition, Math.hypot(b.worldX - a.worldX, b.worldY - a.worldY));
      maxDegrees = Math.max(maxDegrees, Math.abs(b.rotation - a.rotation));
    }
    for (const [i, draw] of pose.draws.entries()) {
      const other = ref.draws[i];
      assert.equal(draw.slot, other.slot);
      assert.equal(draw.attachment, other.attachment);
      const a = other.positions,
        b = draw.positions;
      assert.equal(a.length, b.length);
      for (let j = 0; j < b.length; j += 2)
        maxPosition = Math.max(maxPosition, Math.hypot(b[j] - a[j], b[j + 1] - a[j + 1]));
    }
  }
  assert.ok(Number.isFinite(maxPosition + maxDegrees));
  return { maxPosition, maxDegrees };
}

function validate(c, draft) {
  const failed = { scope: false, sameDuration: false, exact: false, restored: false, probes: 0 };
  if (!draft || !c.truth.length) return failed;
  const { scope, exact } = editsInScope(c.clean, draft, c.truth);
  if (!scope) return failed;
  const { document, atlasText } = c.source;
  const animations = { original: c.original, clean: c.clean, input: document.animations.take, draft };
  const rig = createBonesRig({ ...document, animations }, atlasText);
  const { duration, skin } = c.request;
  const sameDuration = rig.animations.every(a => Math.abs(a.duration - duration) <= limits.secondsEpsilon);
  const times = sampleTimes(c, draft);
  // A probe channel added to an otherwise static axis must be neutral before
  // injection. Compare against the game's own motion, including skinned meshes.
  if (!same(c.original, c.clean)) {
    assert.deepEqual(c.original.events, c.clean.events);
    assert.deepEqual(measure(rig, 'clean', times, skin), { maxPosition: 0, maxDegrees: 0 });
  }
  const before = measure(rig, 'input', times, skin);
  const after = measure(rig, 'draft', times, skin);
  const restored =
    sameDuration &&
    after.maxDegrees <= limits.degrees &&
    after.maxPosition <= c.height * limits.relativePosition &&
    after.maxPosition < before.maxPosition;
  return { scope, sameDuration, exact, restored, probes: times.size, before, after };
}

export function score(c, line) {
  if (line.id !== undefined) assert.equal(line.id, c.id);
  const { id, role, clip, truth } = c;
  const positive = truth.length > 0;
  const invalid = !!line.error;
  const findings = invalid ? [] : (line.findings ?? []);
  const times = line.times ?? [];
  const draft = invalid ? undefined : line.animation;
  const faults = truth.map((f, i) => {
    for (const g of truth.slice(i + 1)) {
      assert.ok(
        f.kind !== g.kind || f.bone !== g.bone || f.end < g.start || g.end < f.start,
        'Ambiguous fault windows'
      );
    }
    const reports = findings.filter(item => {
      if (!matches(item, f)) return false;
      const sampled = item.frame === undefined ? times : [times[item.frame - 1]];
      return sampled.some(t => inWindow(t, f) && Math.abs(t - item.time) <= limits.secondsEpsilon);
    });
    return {
      kind: f.kind,
      bone: f.bone,
      key: f.key,
      channel: f.channel,
      covered: times.some(time => inWindow(time, f)),
      detected: reports.length > 0,
      linked: reports.some(item => item.edits?.some(e => e.channel === f.channel && e.key === f.key))
    };
  });
  const geometry = validate(c, draft);
  return {
    id,
    role,
    clip,
    positive,
    invalid,
    covered: positive && faults.every(f => f.covered),
    detected: positive && faults.every(f => f.detected),
    edited: !!draft && !same(draft, c.source.document.animations.take),
    alert: findings.length > 0,
    linked: geometry.restored && faults.every(f => f.linked),
    faults,
    ...geometry,
    usage: line.usage ?? null,
    wallMs: line.wallMs ?? null
  };
}
