// SPDX-License-Identifier: Apache-2.0
// Writes the JSON form of a DragonBones 5.5 or 5.6 skeleton as the binary file that DragonBones Pro exports beside it, for the
// tests of the reader in tools/egret-migrate/rewrite/bones/dbbin.mjs. The runtime of Egret 5.4.1 plays what this writes.
import { apply, invert, orderOf, readDragonBones, readEasing } from '../../tools/egret-migrate/rewrite/bones/eval.mjs';

const RAD = Math.PI / 180,
  ROUND = Math.PI * 2,
  COLOR = ['aM', 'rM', 'gM', 'bM', 'aO', 'rO', 'gO', 'bO'];
const near = angle => angle - ROUND * Math.round(angle / ROUND);

/** Angles in radians that run on from one key to the next, the short way or by as many turns as the key before says. */
function runOn(angles, turnsOf) {
  angles.forEach((_, i) => {
    if (!i) return;
    const before = angles[i - 1];
    let turns = turnsOf(i - 1) ?? 0;
    if (!turns) return void (angles[i] = before + near(angles[i] - before));
    if (turns > 0 ? angles[i] >= before : angles[i] <= before) turns -= Math.sign(turns);
    angles[i] += ROUND * turns;
  });
  return angles;
}

export function pack(skeleton) {
  const ints = [],
    floats = [],
    keyInts = [],
    keyFloats = [],
    keys = [],
    lines = [],
    colors = [];

  /** The points of a mesh, a path or a surface. Those of a path that has `bones` stand in the space of its bones already. */
  const shapeOf = ({ vertices, uvs = [], triangles = [], bones: own, weights, slotPose, bonePose, ...raw }) => {
    const at = ints.length;
    ints.push(vertices.length / 2, triangles.length / 3, floats.length, -1, ...triangles);
    floats.push(...vertices, ...uvs);
    if (weights) {
      const bones = own ?? bonePose.filter((_, i) => i % 7 === 0);
      ints[at + 3] = ints.length;
      ints.push(bones.length, floats.length, ...bones);
      let points = 0;
      for (let i = 0, k = 0; i < weights.length; points++) {
        const v = points * 2,
          point = own ? null : apply(slotPose, vertices[v], vertices[v + 1]);
        ints.push(weights[i]);
        for (let left = weights[i++]; left > 0; left--, i += 2, k += 2) {
          const n = bones.indexOf(weights[i]),
            place = own ? vertices.slice(k, k + 2) : apply(invert(bonePose.slice(n * 7 + 1, n * 7 + 7)), ...point);
          ints.push(n);
          floats.push(weights[i + 1], ...place);
        }
      }
      ints[at] = points;
    }
    return { ...raw, offset: at };
  };

  const clipOf = (clip, read, armature, shapes, actions) => {
    const offset = [keyInts.length, keyFloats.length, keys.length],
      made = { bone: {}, slot: {}, constraint: {} };
    const { frame, bone, slot, ik, ffd, zOrder, timeline, ...rest } = clip;
    /** One line: where its numbers begin, then its keys, each by its place and what `write` adds. */
    const line = (row, frames, values, start, write, about = 0) => {
      const at = lines.length,
        first = values ? values.length - start : 0;
      lines.push(Math.round((row.scale ?? 1) * 100), Math.round((row.offset ?? 0) * 100), frames.length, about, first);
      let f = 0;
      frames.forEach((key, i) => {
        lines.push(keys.length - offset[2]);
        keys.push(f);
        write(key, i + 1 < frames.length ? (key.duration ?? 1) : clip.duration - f, i);
        f += key.duration ?? 1;
      });
      return at;
    };
    const ease = (key, length) => {
      const e = length > 0 && readEasing(key, length),
        amount = key.tweenEasing;
      if (!e) keys.push(0);
      else if (key.curve) {
        const count = length + 1;
        keys.push(2, count, ...Array.from({ length: count }, (_, i) => Math.round(e.at((i + 1) / (count + 1)) * 1e4)));
      } else if (!amount) keys.push(1);
      else keys.push(...(amount < 0 ? [3, -amount * 100] : amount <= 1 ? [4, amount * 100] : [5, amount * 100 - 100]));
    };
    const plain = (row, frames, values) => {
      const all = frames.map(values);
      return line(row, frames, keyFloats, offset[1], (key, length, i) => (ease(key, length), keyFloats.push(...all[i])));
    };
    for (const row of bone ?? []) {
      const list = (made.bone[row.name] = []),
        turn = (frames, angle, turns) => runOn(frames.map(angle), i => turns(frames[i]));
      if (row.frame) {
        const angles = turn(
          row.frame,
          k => (k.transform?.skY ?? 0) * RAD,
          k => k.tweenRotate
        );
        list.push(
          10,
          plain(row, row.frame, ({ transform: t = {} }, i) => [
            ...[t.x ?? 0, t.y ?? 0, angles[i], ((t.skX ?? 0) - (t.skY ?? 0)) * RAD, t.scX ?? 1, t.scY ?? 1]
          ])
        );
      }
      if (row.translateFrame) list.push(11, plain(row, row.translateFrame, k => [k.x ?? 0, k.y ?? 0]));
      if (row.rotateFrame) {
        const angles = turn(
          row.rotateFrame,
          k => (k.rotate ?? 0) * RAD,
          k => k.clockwise
        );
        list.push(
          12,
          plain(row, row.rotateFrame, (k, i) => [angles[i], (k.skew ?? 0) * RAD])
        );
      }
      if (row.scaleFrame) list.push(13, plain(row, row.scaleFrame, k => [k.x ?? 1, k.y ?? 1]));
    }
    const whole = (row, frames, values) =>
        line(row, frames, keyInts, offset[0], (k, length) => (ease(k, length), keyInts.push(...values(k)))),
      showing = (row, frames) => line(row, frames, null, 0, k => keys.push(k.value ?? k.displayIndex ?? 0)),
      tinted = (row, frames) =>
        whole(row, frames, k => {
          colors.push(...COLOR.map((name, i) => (k.value ?? k.color)?.[name] ?? (i < 4 ? 100 : 0)));
          return [colors.length - COLOR.length];
        });
    for (const row of slot ?? []) {
      const list = (made.slot[row.name] = []),
        shows = row.displayFrame ?? row.frame,
        tints = row.colorFrame ?? row.frame;
      if (shows) list.push(20, showing(row, shows));
      if (tints) list.push(21, tinted(row, tints));
    }
    /** What bends the points at `at`, of which `values` gives all numbers. What is the same in all keys is written once. */
    const bending = (row, at, values) => {
      const bends = row.frame.map(values),
        moves = bends[0].map((_, i) => i).filter(i => bends.some(one => one[i] !== bends[0][i])),
        from = moves[0] ?? 0,
        to = moves.length ? moves.at(-1) + 1 : 0,
        about = keyInts.length - offset[0];
      keyInts.push(at, bends[0].length, to - from, from, keyFloats.length - offset[1]);
      keyFloats.push(...bends[0].slice(0, from), ...bends[0].slice(to));
      const write = (k, length, i) => (ease(k, length), keyFloats.push(...bends[i].slice(from, to)));
      return line(row, row.frame, keyFloats, offset[1], write, about);
    };
    const bendOf =
      count =>
      ({ offset: from = 0, value = [], vertices = value }) =>
        Array.from({ length: count }, (_, i) => vertices[i - from] ?? 0);
    const meshBending = (row, slot) => {
      const { at, mesh } = shapes.get([row.skin || 'default', slot, row.name].join()),
        bend = bendOf(mesh.vertices.length);
      return bending(row, at, k => (mesh.weights ? spreadOver(mesh, bend(k)) : bend(k)));
    };
    for (const row of ffd ?? []) (made.slot[row.slot] ??= []).push(22, meshBending(row, row.slot));
    for (const row of ik ?? [])
      made.constraint[row.name] = [
        30,
        whole(row, row.frame, k => [k.bendPositive === false ? 0 : 1, Math.round((k.weight ?? 1) * 100)])
      ];
    const lineOf = {
      11: row => plain(row, row.frame, k => [k.x ?? 0, k.y ?? 0]),
      12: row => plain(row, row.frame, k => [(k.x ?? 0) * RAD, (k.y ?? 0) * RAD]),
      13: row => plain(row, row.frame, k => [k.x ?? 1, k.y ?? 1]),
      20: row => showing(row, row.frame),
      21: row => tinted(row, row.frame),
      22: row => meshBending(row, row.name),
      23: row => whole(row, row.frame, k => [k.value ?? 0]),
      24: row => whole(row, row.frame, k => [Math.round((k.value ?? 1) * 100)]),
      30: row => whole(row, row.frame, k => [k.x ?? 0, Math.round((k.y ?? 0) * 100)]),
      50: row => bending(row, shapes.get(row.name).at, bendOf(shapes.get(row.name).count)),
      60: row => whole(row, row.frame, k => [Math.round((k.value ?? 1) * 100)])
    };
    if (timeline) made.timeline = timeline.map(row => ({ type: row.type, name: row.name, offset: lineOf[row.type](row) }));
    if (zOrder)
      made.zOrder = line(zOrder, zOrder.frame, null, 0, ({ zOrder: pairs = [] }) =>
        pairs.length ? keys.push(armature.slot.length, ...orderOf({ slots: armature.slot }, pairs)) : keys.push(0)
      );
    // Everything that is said at one moment stands in one key, and the first key stands at the first frame.
    const said = Map.groupBy(read.events, one => one.frame);
    if (said.size) {
      if (!said.has(0)) said.set(0, []);
      made.action = lines.length;
      lines.push(100, 0, said.size, 0, 0);
      for (const [frame, list] of [...said].sort((a, b) => a[0] - b[0])) {
        lines.push(keys.length - offset[2]);
        keys.push(frame, list.length, ...list.map((_, i) => actions.length + i));
        for (const { kind, name, bone, slot, ints, floats, strings } of list)
          actions.push({
            type: { mark: 'frame', sound: 'sound', order: 'play' }[kind],
            ...{ name, bone, slot, ints, floats, strings }
          });
      }
    }
    return { ...rest, ...made, offset };
  };

  const read = readDragonBones(skeleton).armatures,
    armature = skeleton.armature.map((a, n) => {
      const actions = [],
        shapes = new Map();
      const bone = a.bone.map(one => {
        if (!one.vertices) return one;
        const surface = shapeOf(one);
        shapes.set(one.name, { at: surface.offset, count: one.vertices.length });
        return surface;
      });
      const skin = a.skin?.map(one => ({
        ...one,
        slot: one.slot.map(row => ({
          ...row,
          display: row.display.map(d => {
            if (!d?.vertices || d.type === 'boundingBox') return d;
            const mesh = shapeOf(d);
            shapes.set([one.name || 'default', row.name, d.name].join(), { at: mesh.offset, mesh: d });
            return mesh;
          })
        }))
      }));
      const animation = a.animation?.map((clip, i) => clipOf(clip, read[n].clips[i], a, shapes, actions));
      return { ...a, bone, skin, animation, actions };
    });

  // Lists of short numbers get an even length, so that those behind them stand where a runtime can lay an array on them.
  const parts = [
      [ints, 2, 'setInt16'],
      [floats, 4, 'setFloat32'],
      [keyInts, 2, 'setInt16'],
      [keyFloats, 4, 'setFloat32'],
      [keys, 2, 'setInt16'],
      [lines, 2, 'setUint16'],
      [colors, 2, 'setInt16']
    ],
    offset = [];
  let size = 0;
  for (const [list, width] of parts) {
    if (width === 2 && list.length % 2) list.push(0);
    offset.push(size, list.length * width);
    size += list.length * width;
  }
  let head = Buffer.from(JSON.stringify({ ...skeleton, armature, offset }));
  head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, ' ')]);
  const body = new DataView(new ArrayBuffer(size));
  parts.forEach(([list, width, write], n) => list.forEach((v, i) => body[write](offset[n * 2] + i * width, v, true)));
  const length = Buffer.alloc(4);
  length.writeUInt32LE(head.length);
  return Buffer.concat([Buffer.from('DBDT\0\0\0\x02', 'latin1'), length, head, Buffer.from(body.buffer)]);
}
/** Bends of a mesh that follows bones, told in the space of each bone, one pair for each weight. */
function spreadOver({ weights, slotPose, bonePose }, values) {
  const turn = ([a, b, c, d], x, y) => [a * x + c * y, b * x + d * y],
    bones = bonePose.filter((_, i) => i % 7 === 0),
    out = [];
  for (let i = 0, v = 0; i < weights.length; v += 2)
    for (let left = weights[i++]; left > 0; left--, i += 2) {
      const n = bones.indexOf(weights[i]);
      out.push(
        ...turn(invert(bonePose.slice(n * 7 + 1, n * 7 + 7)), ...turn(slotPose, values[v], values[v + 1]))
      );
    }
  return out;
}
