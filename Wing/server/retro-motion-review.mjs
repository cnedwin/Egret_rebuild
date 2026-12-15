// SPDX-License-Identifier: Apache-2.0
// Evaluate exported motion with the same transform and mesh math as the player.
// A sample window can flag symptoms, never certify the quality of the whole clip.
import { sampleMotion } from './retro-motion-sample.mjs';
import { createBonesRig } from './motionforge/lib/pose.mjs';
import { TableAdviceError } from './table-advice.mjs';

const round = x => Math.round(x * 1e6) / 1e6;
const invalid = () => new TableAdviceError(400, 'MOTION_REFERENCE', '请使用已保存的 0.2 到 12 秒动作，并保持原时长。');
export function reviewMotion(source, animation, skin, focus) {
  const rig = createBonesRig(
    { ...source.document, animations: { draft: animation } },
    source.atlasText ?? { pages: [], regions: [] }
  );
  try {
    return sampleMotion(rig, 'draft', skin, animation, focus);
  } catch (error) {
    if (error instanceof RangeError) throw new TableAdviceError(400, 'MOTION_GEOMETRY', error.message);
    throw error;
  }
}

// Coalesce float32 times as the editor does, preferring authored anchors over
// the regular grid. Retain a sample only when linear playback would miss a
// measured angle by more than 0.025 degrees. Never reduce across an anchor.
function bakeRotation(duration, anchors, sample) {
  const times = [0];
  for (const t of anchors.map(k => Math.fround(k.time ?? 0)).sort((a, b) => a - b)) {
    if (t - times.at(-1) >= 1e-6 && duration - t >= 1e-6) times.push(t);
  }
  times.push(duration);
  const pinned = new Set(times);
  const frames = Math.ceil(round(duration) * 60);
  const all = [...times];
  let next = 1;
  for (let i = 1; i < frames; i++) {
    const t = Math.fround((duration * i) / frames);
    while (times[next] < t) next++;
    if (times[next] - t >= 1e-6 && t - times[next - 1] >= 1e-6) all.push(t);
  }
  const points = all.sort((a, b) => a - b).map(sample);
  const selected = points.map(k => pinned.has(k.time));
  const stack = [];
  let from = 0;
  for (let i = 1; i < points.length; i++)
    if (selected[i]) {
      stack.push([from, i]);
      from = i;
    }
  while (stack.length) {
    const [left, right] = stack.pop();
    const a = points[left],
      b = points[right];
    let worst = 0.025,
      split = 0;
    for (let i = left + 1; i < right; i++) {
      const p = points[i];
      const error = Math.abs(p.value - a.value - ((b.value - a.value) * (p.time - a.time)) / (b.time - a.time));
      if (error > worst) {
        worst = error;
        split = i;
      }
    }
    if (split) {
      selected[split] = true;
      stack.push([left, split], [split, right]);
    }
  }
  return points.filter((_, i) => selected[i]);
}

// Share local angles and anonymous measurements. Do not forward marker names or payloads.
// Corrections are deltas. On the copy only the chosen rotation is baked at 60 Hz.
export function correctionPlan(source, reference, bone, seconds, skin) {
  const doc = source.document;
  if (typeof reference !== 'string' || !Object.hasOwn(doc.animations, reference)) throw invalid();
  const original = doc.animations[reference];
  const rig = createBonesRig({ ...doc, animations: { original } }, source.atlasText);
  const duration = rig.animations[0].duration;
  if (!(duration >= 0.2 - 1e-6 && duration <= 12 && Math.abs(duration - seconds) < 1e-5)) throw invalid();
  const previous = original.bones?.[bone]?.rotate ?? [];
  // A nonzero first key after time zero jumps from setup. Baking through the
  // discontinuity would move the character before the intended cue.
  if (
    previous.length > 4096 ||
    previous.some(
      (k, i) =>
        k.curve === 'stepped' ||
        (i
          ? Math.fround(k.time ?? 0) - Math.fround(previous[i - 1].time ?? 0) < 1e-6
          : (k.time ?? 0) > 0 && (k.value ?? 0) !== 0)
    )
  )
    throw new TableAdviceError(400, 'MOTION_ROTATION', '请先简化阶梯、重叠或超长旋转轨道。延迟首帧需要从零偏转开始。');
  const build = rotate =>
    createBonesRig(
      {
        format: doc.format,
        skeleton: doc.skeleton,
        bones: [{ name: 'focus' }],
        animations: {
          original: { bones: { focus: { rotate: previous.length ? previous : [{}] } } },
          delta: { bones: { focus: { rotate } } }
        }
      },
      { pages: [], regions: [] }
    );
  const sample = (r, animation, time) => r.pose({ animation, time }).bones[0].rotation;
  const base = build([{}]);
  const rotation = Array.from({ length: 13 }, (_, i) => round(sample(base, 'original', (duration * i) / 12)));
  const report = reviewMotion(source, original, skin, bone);
  const direction = report.direction;
  const timing = direction && {
    marks: direction.marks,
    peakTime: direction.peakTime,
    excursionDegrees: direction.excursionDegrees,
    returnDegrees: direction.returnDegrees,
    pathPercent: direction.pathPercent,
    gapPercent: direction.gapPercent,
    followMs: direction.followMs,
    truncated: direction.truncated
  };
  const warnings = report.issues.filter(i => i.bone === bone).map(({ time, kind }) => ({ time, kind }));
  return {
    report,
    context: { rotation, warnings, direction: timing },
    apply(delta) {
      const keys = delta.bones[bone].rotate,
        combined = build(keys);
      const rotate = bakeRotation(duration, [...previous, ...keys], time => {
        const change = time === 0 || time === duration ? 0 : sample(combined, 'delta', time);
        const value = round(sample(combined, 'original', time) + change);
        if (!Number.isFinite(value) || Math.abs(value) > 100000) throw invalid();
        return { time, value };
      });
      const next = structuredClone(original);
      next.bones ??= {};
      next.bones[bone] = { ...next.bones[bone], rotate };
      return next;
    }
  };
}
