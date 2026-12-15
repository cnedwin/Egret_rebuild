// SPDX-License-Identifier: Apache-2.0
// Read-only pose sampling for both the editor's unsaved timeline and the local API.
// Compare the same attachment with its setup winding. A change of skin or image
// must not be reported as an inversion of an unrelated mesh.
import { reviewClock, traceDirection } from './retro-motion-direction.mjs';
const round = x => Math.round(x * 1e6) / 1e6;
function area(p, t, i) {
  const a = 2 * t[i],
    b = 2 * t[i + 1],
    c = 2 * t[i + 2];
  return (p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[c] - p[a]) * (p[b + 1] - p[a + 1]);
}

export function sampleMotion(rig, animation, skin = rig.initialSkin ?? 'default', clip, focus) {
  const duration = rig.animations.find(a => a.name === animation)?.duration;
  if (!Number.isFinite(duration) || duration < 0) throw Error('找不到可检测的动作。');
  const rest = rig.pose({ skin });
  const bind = new Map(rest.draws.map(d => [d.slot, d]));
  const joints = new Map(rig.slots.map(s => [s.name, s.bone]));
  const issues = [],
    seen = new Set();
  function mark(kind, bone, time, slot) {
    const id = JSON.stringify([kind, bone, slot]);
    if (issues.length >= 12 || seen.has(id)) return;
    seen.add(id);
    issues.push({ kind, bone, time, ...(slot ? { slot } : {}) });
  }
  const fps = Math.min(60, Math.max(1, rig.skeleton.fps || 30));
  const clock = reviewClock(duration, fps, clip, focus);
  const trace = focus && traceDirection(rig, rest.bones, focus, clock);
  let lastTime = 0;
  let samples = 0,
    triangles = 0,
    previous,
    peakDegreesPerSecond = 0;
  for (const time of clock.times) {
    const dt = time - lastTime;
    lastTime = time;
    const { bones, draws } = rig.pose({ animation, skin, time });
    trace?.record(time, bones);
    samples++;
    for (const [index, b] of bones.entries()) {
      if (!Number.isFinite(b.worldX + b.worldY + b.a + b.b + b.c + b.d)) throw new RangeError('动作超出骨骼计算范围。');
      if (!previous || duration <= 0) continue;
      const speed = Math.abs(b.rotation - previous[index].rotation) / dt;
      peakDegreesPerSecond = Math.max(peakDegreesPerSecond, speed);
      if (speed > 900) mark('angular-speed', b.name, time);
      const travel = Math.hypot(b.worldX - previous[index].worldX, b.worldY - previous[index].worldY);
      if (rig.skeleton.height > 0 && travel > rig.skeleton.height * dt * 6) mark('joint-speed', b.name, time);
    }
    previous = bones;
    for (const d of draws) {
      if (!d.positions.every(Number.isFinite)) throw new RangeError('动作超出网格计算范围。');
      const r = bind.get(d.slot);
      if (!r || r.attachment !== d.attachment) continue;
      for (let i = 0; i < d.triangles.length; i += 3) {
        const original = area(r.positions, d.triangles, i);
        if (Math.abs(original) < 1e-7) continue;
        const ratio = area(d.positions, d.triangles, i) / original;
        triangles++;
        const kind = ratio < 0 ? 'inversion' : ratio < 0.04 ? 'collapse' : ratio > 6 ? 'stretch' : null;
        if (kind) mark(kind, joints.get(d.slot), time, d.slot);
      }
    }
    if (triangles >= 600000 || samples * bones.length >= 60000 || samples * draws.length >= 50000) break;
  }
  const complete = lastTime === Math.fround(duration);
  const direction = complete ? trace?.finish(issues.find(i => i.bone === focus)?.time) : undefined;
  return {
    ...(direction ? { direction } : {}),
    samples,
    skin: rig.skins?.includes(skin) ? skin : null,
    triangles,
    complete: complete && !clock.truncated,
    peakDegreesPerSecond: round(peakDegreesPerSecond),
    issues
  };
}
