// SPDX-License-Identifier: Apache-2.0
import type { Document, Animations, Key } from './retro-rig-model';
type World = { worldX: number; worldY: number; a: number; b: number; c: number; d: number; rotation: number };
type Player = (
  doc: unknown,
  atlas: string
) => {
  animations: { name: string; duration: number }[];
  pose: (args: { animation: string; time: number }) => { bones: World[] };
};
export type SpringOptions = { frequency: number; damping: number; strength: number; limit: number };
const round = (v: number) => Math.round(v * 1e6) / 1e6;
const clamp = (x: number, max: number) => Math.max(-max, Math.min(max, x));

// Sample once using the game's own Bézier evaluator. Exclude draw data when stepping the
// ancestral chain; artwork, deforms and unrelated clips must not multiply sampling cost.
export function prepareSpring(
  doc: Document,
  animations: Animations,
  clip: string,
  bone: string,
  atlasText: string,
  load: Player
) {
  const item = doc.bones.find(b => b.name === bone);
  const action = animations[clip];
  if (!item?.parent || !action || doc.format !== 'egret.bones/1') throw Error('请选择有父级的白鹭龙骨骨骼。');
  const full = load({ ...doc, animations: { [clip]: action } }, atlasText);
  const duration = Number(full.animations.find(a => a.name === clip)?.duration);
  if (!Number.isFinite(duration) || duration < 0.05 || duration > 30) throw Error('请使用 0.05 至 30 秒的动作。');
  const names = new Set([bone]);
  let parent: string | undefined = item.parent;
  const byName = new Map(doc.bones.map(b => [b.name, b]));
  while (parent) {
    if (names.has(parent) || !byName.has(parent) || names.size >= 128) throw Error('骨骼层级过深或无效。');
    names.add(parent);
    parent = byName.get(parent)?.parent;
  }
  const bones = doc.bones.filter(b => names.has(b.name));
  const tracks = Object.fromEntries(Object.entries(action.bones ?? {}).filter(([name]) => names.has(name)));
  const rig = load(
    {
      format: doc.format,
      skeleton: doc.skeleton,
      bones,
      slots: [],
      skins: [],
      animations: { [clip]: { bones: tracks } }
    },
    atlasText
  );
  const index = bones.findIndex(b => b.name === bone),
    driver = bones.findIndex(b => b.name === item.parent);
  const height = Number((doc.skeleton as { height?: number }).height);
  if (!(height > 0)) throw Error('角色缺少有效的高度。');
  // Sample and write the same float32 instants as the player. A duration such as
  // 0.7 rounds down, so interpolating it in double precision misses the 0.5 s key.
  const frames = Math.ceil(duration * 60 - 1e-4);
  const onGrid = Math.fround(frames / 60) === duration;
  const jumps = new Set<number>();
  const rotation = tracks[bone]?.rotate ?? [];
  for (const [i, key] of rotation.entries()) {
    if (i === 0 || rotation[i - 1].curve === 'stepped') jumps.add(Math.fround(key.time ?? 0));
  }
  // Keep discontinuities even between regular samples, without a linear ramp
  // into the new pose. The last key always lands at the original clip end.
  const clock = new Set([0, duration, ...jumps]);
  for (let i = 1; i < frames; i++) clock.add(Math.fround(onGrid ? i / 60 : (duration * i) / frames));
  // A decimal key such as 0.033333 already occupies the 1/30 s editor tick.
  // Prefer the authored boundary over a second key within selection tolerance.
  const times = [...clock]
    .sort((a, b) => a - b)
    .filter(
      (t, i, all) => t === 0 || t === duration || jumps.has(t) || (t - all[i - 1] >= 1e-6 && all[i + 1] - t >= 1e-6)
    );
  if (times.length > 10000) throw Error('跟随结果超出旋转关键帧数量限制。');
  const steps = times.length - 1;
  const input = [0],
    base: number[] = [];
  let previous: World | undefined;
  for (let i = 0; i <= steps; i++) {
    const joints = rig.pose({ animation: clip, time: times[i] }).bones;
    const p = joints[driver];
    base.push(joints[index].rotation - (item.rotation ?? 0));
    if (previous) {
      const dx = p.worldX - previous.worldX,
        dy = p.worldY - previous.worldY;
      const rx = p.a * (item.x ?? 0) + p.b * (item.y ?? 0);
      const ry = p.c * (item.x ?? 0) + p.d * (item.y ?? 0);
      const arm = Math.hypot(rx, ry);
      const norm = Math.hypot(p.a, p.c);
      const turn =
        (Math.atan2(previous.a * p.c - previous.c * p.a, previous.a * p.a + previous.c * p.c) * 180) / Math.PI;
      // Project travel onto the tangent of the resting lever. A bone at
      // its parent's pivot has no lever, so use the parent's local X axis.
      const sign = p.a * p.d - p.b * p.c < 0 ? -1 : 1;
      const travel =
        arm > 1e-6 ? (dy * rx - dx * ry) / (arm * height) : norm > 1e-6 ? (dx * p.a + dy * p.c) / (norm * height) : 0;
      input.push(input[i - 1] + sign * (turn + travel * 180));
    }
    previous = p;
  }
  return { animations, clip, bone, input, base, duration, steps, times, jumps };
}

export function bakeSpring(sample: ReturnType<typeof prepareSpring>, options: SpringOptions) {
  const { animations, clip, bone, input, base, duration, steps, times, jumps } = sample;
  const { frequency, damping, strength, limit } = options;
  if (
    !(
      [frequency, damping, strength, limit].every(Number.isFinite) &&
      frequency >= 0.5 &&
      frequency <= 8 &&
      damping >= 0.1 &&
      damping <= 2 &&
      strength >= 0 &&
      strength <= 2 &&
      limit >= 1 &&
      limit <= 90
    )
  )
    throw Error('弹簧参数超出允许范围。');
  // Four substeps per interval keep the semi-implicit update stable.
  const omega = 2 * Math.PI * frequency;
  let angle = 0,
    velocity = 0;
  const lag = [0];
  for (let i = 1; i <= steps; i++) {
    const dt = (times[i] - times[i - 1]) / 4;
    for (let j = 1; j <= 4; j++) {
      const target = input[i - 1] + ((input[i] - input[i - 1]) * j) / 4;
      velocity += (omega * omega * (target - angle) - 2 * damping * omega * velocity) * dt;
      angle += velocity * dt;
    }
    lag.push((angle - input[i]) * strength);
  }
  let peak = 0;
  const keys: Key[] = base.map((v, i) => {
    // Fade residual velocity out before the seam without changing the authored endpoints.
    const u = Math.min(1, (duration - times[i]) / (duration * 0.22));
    const delta = clamp(lag[i] * u * u * (3 - 2 * u), limit);
    peak = Math.max(peak, Math.abs(delta));
    const value = i === 0 || i === steps ? v : round(v + delta);
    if (!Number.isFinite(value) || Math.abs(value) > 100000) throw Error('旋转角度异常，请检查角色。');
    const key: Key = { time: times[i], value };
    if (jumps.has(times[i + 1])) key.curve = 'stepped';
    return key;
  });
  const a = animations[clip];
  const next = { ...animations, [clip]: { ...a, bones: { ...a.bones, [bone]: { ...a.bones?.[bone], rotate: keys } } } };
  return { animations: next, keys, peak };
}
