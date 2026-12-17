// SPDX-License-Identifier: Apache-2.0
import { weightedVertices, type RigCommand } from '../server/retro-rig-edit.mjs';
import { at, channels, editTrack, localDelta, locked, sameTime, tracksOf } from './retro-rig-model.ts';
import type { Animations, Channel, Cursor, Document, Key } from './retro-rig-model.ts';
import type { Joint, Mesh, Point } from './retro-rig-view.ts';

export const slotSnippet = (slot: string, skin = '', withEvents = false, stage?: { width: number; height: number }) => {
  const placement = stage
    ? {
        x: Math.round(stage.width * 0.5),
        y: Math.round(stage.height * 0.5),
        width: Math.max(1, Math.round(stage.width * 0.68)),
        height: Math.max(1, Math.round(stage.height * 0.54)),
        fitRig: 'contain',
        role: 'hero'
      }
    : { x: 160, y: 240, width: 110, height: 160, role: 'hero' };
  const variable = 'actor_' + slot.replace(/[^a-zA-Z0-9_]/g, '_');
  const lines = [
    'const ' + variable + ' = wing.slot2d(' + JSON.stringify(slot) + ', ' + JSON.stringify(placement) + ');'
  ];
  if (skin && skin !== 'default') lines.push('wing.setSkin(' + variable + ', ' + JSON.stringify(skin) + ');');
  if (withEvents)
    lines.push(
      'wing.onAnimationEvent(' + variable + ', (event: { name: string; clip: string | null }) => {',
      '  console.debug(event.clip, event.name);',
      '});'
    );
  return lines.join('\n    ');
};

export function poseContext(doc: Document, data: Animations, cursor: Cursor) {
  const parents = new Map(doc.bones.map(b => [b.name, b.parent]));
  const chain: string[] = [];
  let name: string | undefined = cursor.bone;
  while (name && chain.length < 12 && !chain.includes(name)) {
    chain.unshift(name);
    name = parents.get(name);
  }
  const tracks = tracksOf(data, cursor);
  const nearby = channels.flatMap(channel => {
    const keys = tracks[channel] ?? [];
    const left = [...keys].reverse().find(k => at(k) < cursor.time - 1e-6);
    const right = keys.find(k => at(k) > cursor.time + 1e-6);
    return [left, right].flatMap(k =>
      k ? [{ channel, time: at(k), value: k.value ?? (channel.startsWith('scale') ? 1 : 0) }] : []
    );
  });
  return { chain, nearby };
}

export type KeyGroup = { channel: Channel; key: Key }[];
export function copyKeys(data: Animations, target: Cursor, from?: number): KeyGroup {
  const tracks = tracksOf(data, target);
  const lo = Math.min(from ?? target.time, target.time),
    hi = Math.max(from ?? target.time, target.time);
  return channels.flatMap(channel => {
    if (locked(tracks, channel) || (from === undefined && channel !== target.channel)) return [];
    return (tracks[channel] ?? []).filter(k => at(k) >= lo - 1e-6 && at(k) <= hi + 1e-6).map(key => ({ channel, key }));
  });
}

// Shift as a unit and never partially overwrite the destination. Preserve handles
// only on segments whose two keys were copied, including the outgoing tangent.
export function pasteKeys(data: Animations, target: Cursor, group: KeyGroup) {
  if (!group.length || group.length > 1024) return data;
  const tracks = tracksOf(data, target);
  const delta = target.time - Math.min(...group.map(item => at(item.key)));
  const shift = (time: number) => Math.round((time + delta) * 1e6) / 1e6;
  let next = data;
  for (const { channel, key } of group) {
    const time = shift(at(key));
    if (locked(tracks, channel) || (tracks[channel] ?? []).some(k => sameTime(at(k), time))) return data;
    const updated = editTrack(
      next,
      { ...target, channel, time },
      { type: 'set', value: key.value ?? (channel.startsWith('scale') ? 1 : 0) }
    );
    if (updated === next) return data;
    next = updated;
  }
  for (const [index, { channel, key }] of group.entries()) {
    if (group[index + 1]?.channel !== channel) continue;
    const time = shift(at(key));
    const keys = tracksOf(next, target)[channel]!;
    const after = keys.find(k => at(k) > time);
    if (!after || !sameTime(at(after), shift(at(group[index + 1].key)))) continue;
    const curve = key.curve;
    next = editTrack(
      next,
      { ...target, channel, time },
      Array.isArray(curve)
        ? { type: 'handles', curve: [shift(curve[0]), curve[1], shift(curve[2]), curve[3]] }
        : { type: 'curve', mode: curve ?? 'linear' }
    );
  }
  return next;
}

// An interactive two-segment solve baked to ordinary rotation keys. The endpoint
// follows a screen-space drag; lengths and elbow orientation come from this pose.
export function solveIK(joints: Joint[], end: Joint, delta: Point, flip = false) {
  const middle = joints.find(j => j.name === end.parent);
  const root = middle && joints.find(j => j.name === middle.parent);
  if (!root || !middle) return null;
  const parent = joints.find(j => j.name === root.parent);
  const local = (p: Point) => localDelta(parent?.basis, p.x - root.x, root.y - p.y);
  const elbow = local(middle),
    tip = local(end),
    target = local({ x: end.x + delta.x, y: end.y + delta.y });
  if (!elbow || !tip || !target) return null;
  const { a, b, c, d } = root.basis;
  const xAxis = localDelta(parent?.basis, a, c),
    yAxis = localDelta(parent?.basis, b, d);
  if (!xAxis || !yAxis) return null;
  const scale = Math.hypot(xAxis.x, xAxis.y);
  if (
    scale < 1e-6 ||
    Math.abs(scale - Math.hypot(yAxis.x, yAxis.y)) > scale * 0.001 ||
    Math.abs(xAxis.x * yAxis.x + xAxis.y * yAxis.y) > scale * scale * 0.001
  )
    return null;
  const u = Math.hypot(elbow.x, elbow.y),
    v = Math.hypot(tip.x - elbow.x, tip.y - elbow.y);
  const dist = Math.hypot(target.x, target.y);
  if (Math.min(u, v, dist) < 1e-4) return null;
  const sign = (elbow.x * tip.y - elbow.y * tip.x < 0 ? -1 : 1) * (flip ? -1 : 1);
  const hinge = sign * Math.acos(Math.max(-1, Math.min(1, (dist * dist - u * u - v * v) / (2 * u * v))));
  const heading = Math.atan2(target.y, target.x) - Math.atan2(v * Math.sin(hinge), u + v * Math.cos(hinge));
  const start = Math.atan2(elbow.y, elbow.x);
  const child = Math.atan2(tip.y - elbow.y, tip.x - elbow.x) - start;
  const diff = (radians: number) => (Math.atan2(Math.sin(radians), Math.cos(radians)) * 180) / Math.PI;
  const parity = xAxis.x * yAxis.y - xAxis.y * yAxis.x < 0 ? -1 : 1;
  return [
    { bone: root.name, value: root.values.rotate + diff(heading - start) },
    { bone: middle.name, value: middle.values.rotate + parity * diff(hinge - child) }
  ];
}

// A mesh drag is one undoable change in setup space. For a weighted point,
// invert each influencing bone independently so the rendered displacement
// matches the pointer even if the bones have different rotations and scales.
export function moveVertex(doc: Document, mesh: Mesh, vertex: number, joints: Joint[], delta: Point): RigCommand {
  const { slot, attachment } = mesh;
  const group = weightedVertices(doc, slot, attachment)[vertex];
  const host = doc.slots?.find(s => s.name === slot)?.bone;
  const influences = group ?? [{ bone: doc.bones.findIndex(b => b.name === host), weight: 1 }];
  const total = influences.reduce((v, part) => v + part.weight, 0);
  if (!(total > 0)) throw Error('此顶点的权重为零。');
  const offsets = influences.map(({ bone }) => {
    const joint = joints[bone];
    const offset = joint && localDelta(joint.basis, delta.x / total, delta.y / total);
    if (!offset) throw Error('此帧骨骼缩放为零，请切换到其他帧。');
    return offset;
  });
  return { type: 'vertex', slot, attachment, vertex, offsets };
}

// Bake the mixed pose only into channels used by either action. Preserve
// event markers, attachment keys, unrelated bones and the original mix source.
export function bakeMix(data: Animations, cursor: Cursor, other: string, joints: Joint[]) {
  if (other === cursor.clip || !Object.hasOwn(data, other)) throw Error('请选择另一个动作。');
  let next = data;
  for (const joint of joints) {
    const target = { ...cursor, bone: joint.name };
    const first = tracksOf(data, target),
      second = tracksOf(data, { ...target, clip: other });
    for (const channel of channels) {
      if (!first[channel]?.length && !second[channel]?.length && !locked(second, channel) && !locked(first, channel))
        continue;
      if (locked(first, channel)) throw Error('当前动作含合并轴轨道，可预览混合，暂不能写入。');
      const value = Math.round(joint.values[channel] * 1e6) / 1e6;
      const changed = editTrack(next, { ...target, channel }, { type: 'set', value });
      if (changed === next && !first[channel]?.some(k => sameTime(at(k), cursor.time) && k.value === value)) {
        throw Error('混合结果超出轨道范围，未写入。');
      }
      next = changed;
    }
  }
  return next;
}
