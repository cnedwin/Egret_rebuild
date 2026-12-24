// SPDX-License-Identifier: Apache-2.0
/**
 * Unpacks a binary skeleton of DragonBones (`*_ske.dbbin`) into the form of its JSON, so that both take the same way
 * through eval.mjs. The file begins with `DBDT` and the length of a JSON header. After the header come seven lists of
 * numbers, and the header says where in them its meshes and timelines stand.
 *
 * A packed file is more exact than the JSON in three things, for which the keys get names of their own: `samples` are
 * the steps of an easing curve, `whole` says that angles already run on over half a turn, and a mesh that follows bones
 * has a point for each weight, in the space of that bone.
 */
import { words } from './eval.mjs';

const DEG = 180 / Math.PI;
/** Timelines of decimal numbers: the list of keys that each is in JSON, how many numbers a key has, and what they are. */
const PLAIN = {
  10: [
    'frame',
    6,
    ([x, y, turn, skew, scX, scY]) => ({
      whole: true,
      transform: { x, y, skX: (turn + skew) * DEG, skY: turn * DEG, scX, scY }
    })
  ],
  11: ['translateFrame', 2, ([x, y]) => ({ x, y })],
  12: ['rotateFrame', 2, ([turn, skew]) => ({ whole: true, rotate: turn * DEG, skew: skew * DEG })],
  13: ['scaleFrame', 2, ([x, y]) => ({ x, y })]
};
const COLOR = ['aM', 'rM', 'gM', 'bM', 'aO', 'rO', 'gO', 'bO'];

export const isPacked = bytes => bytes.length > 12 && String.fromCharCode(...bytes.subarray(0, 4)) === 'DBDT';

export function unpack(bytes) {
  try {
    return unpackAll(bytes);
  } catch (error) {
    if (!(error instanceof RangeError || error instanceof SyntaxError || error instanceof TypeError)) throw error;
    throw Error(
      words.say(
        'This binary skeleton is cut off, or something else than DragonBones wrote it.',
        '这份二进制骨架不完整，或者不是龙骨导出的'
      )
    );
  }
}

function unpackAll(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    start = 12 + view.getUint32(8, true),
    head = JSON.parse(new TextDecoder().decode(bytes.subarray(12, start)));
  const list = (at, width, read) =>
    Array.from({ length: (head.offset[at * 2 + 1] ?? 0) / width }, (_, i) =>
      view[read](start + head.offset[at * 2] + i * width, true)
    );
  const ints = list(0, 2, 'getInt16'),
    floats = list(1, 4, 'getFloat32'),
    keyInts = list(2, 2, 'getInt16'),
    keyFloats = list(3, 4, 'getFloat32'),
    keys = list(4, 2, 'getInt16'),
    lines = list(5, 2, 'getUint16'),
    colors = head.offset[13] ? list(6, 2, 'getInt16') : ints;
  // A place beyond 32767 comes out of these lists as a negative number.
  const place = v => (v < 0 ? v + 65536 : v);

  /** The points of a mesh, a path or a surface, with the bones that they follow. */
  const shapeOf = raw => {
    const at = raw.offset,
      count = ints[at],
      from = place(ints[at + 2]);
    const shape = {
      ...raw,
      vertices: floats.slice(from, from + count * 2),
      uvs: floats.slice(from + count * 2, from + count * 4),
      triangles: ints.slice(at + 4, at + 4 + ints[at + 1] * 3)
    };
    if (ints[at + 3] === -1) return shape;
    let i = place(ints[at + 3]),
      f = place(ints[i + 1]);
    const bones = ints.slice(i + 2, i + 2 + ints[i]),
      weights = [],
      vertices = [];
    i += 2 + bones.length;
    for (let k = 0; k < count; k++) {
      weights.push(ints[i]);
      for (let left = ints[i++]; left > 0; left--, f += 3) {
        weights.push(bones[ints[i++]], floats[f]);
        vertices.push(floats[f + 1], floats[f + 2]);
      }
    }
    return { ...shape, bones, weights, vertices };
  };

  const easeOf = row => {
    const amount = keys[row + 2] / 100;
    switch (keys[row + 1]) {
      case 1:
        return { tweenEasing: 0 };
      case 2: {
        // The ends are left out, unless the count is negative.
        const count = keys[row + 2],
          samples = keys.slice(row + 3, row + 3 + Math.abs(count)).map(v => v / 10000);
        return { samples: count > 0 ? [0, ...samples, 1] : samples };
      }
      case 3:
        return { tweenEasing: -amount };
      case 4:
        return { tweenEasing: amount };
      case 5:
        return { tweenEasing: 1 + amount };
      default:
        return {};
    }
  };

  const clipOf = (raw, armature) => {
    const [intsAt, floatsAt, keysAt] = raw.offset,
      { action, zOrder, bone = {}, slot = {}, constraint = {}, timeline = [], offset, ...clip } = raw,
      rows = { bone: new Map(), slot: new Map(), ik: new Map(), ffd: [], timeline: [] };
    /** Every key of a line with its place, its length and what `read` finds: the last one lasts as long as the clip. */
    const keysOf = (at, read) => {
      const own = lines.slice(at + 5, at + 5 + lines[at + 2]).map(v => keysAt + v),
        begins = own.map((row, i) => (i ? keys[row] : 0));
      return own.map((row, i) => ({
        at: begins[i],
        duration: (begins[i + 1] ?? raw.duration) - begins[i],
        ...read(i, row)
      }));
    };
    const rowOf = (kind, name, at) => {
      if (!rows[kind].has(name)) rows[kind].set(name, { name });
      const row = rows[kind].get(name);
      if (lines[at] !== 100) row.scale = lines[at] / 100;
      if (lines[at + 1]) row.offset = lines[at + 1] / 100;
      return row;
    };
    const intsOf = (at, i, count) => keyInts.slice(intsAt + lines[at + 4] + i * count).slice(0, count);
    /** What bends a mesh: one number after another, of which the first and the last may be the same in every key. */
    const bendsOf = (at, read) => {
      const about = intsAt + lines[at + 3],
        [shape, count, moving, from, same] = keyInts.slice(about, about + 5);
      return read(
        place(shape),
        keysOf(at, (i, row) => ({
          ...easeOf(row),
          vertices: Array.from({ length: count }, (_, k) =>
            k < from
              ? keyFloats[floatsAt + same + k]
              : k < from + moving
                ? keyFloats[floatsAt + lines[at + 4] + i * moving + k - from]
                : keyFloats[floatsAt + same + k - moving]
          )
        }))
      );
    };
    const take = (type, name, at) => {
      if (PLAIN[type]) {
        const [key, count, read] = PLAIN[type],
          from = floatsAt + lines[at + 4];
        rowOf('bone', name, at)[key] = keysOf(at, (i, row) => ({
          ...easeOf(row),
          ...read(keyFloats.slice(from + i * count, from + (i + 1) * count))
        }));
      } else if (type === 20) rowOf('slot', name, at).displayFrame = keysOf(at, (_, row) => ({ value: keys[row + 1] }));
      else if (type === 21)
        rowOf('slot', name, at).colorFrame = keysOf(at, (i, row) => {
          const from = place(intsOf(at, i, 1)[0]);
          return { ...easeOf(row), value: Object.fromEntries(COLOR.map((k, n) => [k, colors[from + n]])) };
        });
      else if (type === 22)
        bendsOf(at, (shape, frame) => {
          for (const skin of armature.skin ?? [])
            for (const one of skin.slot ?? []) {
              const mesh = one.name === name && one.display?.find(d => d?.offset === shape && !d.share);
              if (mesh) rows.ffd.push({ name: mesh.name, slot: name, skin: skin.name, frame });
            }
        });
      else if (type === 30)
        rowOf('ik', name, at).frame = keysOf(at, (i, row) => {
          const [bend, weight] = intsOf(at, i, 2);
          return { ...easeOf(row), bendPositive: bend > 0, weight: weight / 100 };
        });
      else if (type === 50) bendsOf(at, (_, frame) => rows.timeline.push({ type, name, frame }));
      else if (type === 23)
        rows.timeline.push({
          type,
          name,
          frame: keysOf(at, (i, row) => ({ ...easeOf(row), value: intsOf(at, i, 1)[0] }))
        });
      else if (type === 24 || type === 60)
        rows.timeline.push({
          type,
          name,
          frame: keysOf(at, (i, row) => ({ ...easeOf(row), value: intsOf(at, i, 1)[0] / 100 }))
        });
      else rows.timeline.push({ type, name, frame: [] });
    };
    for (const group of [bone, slot, constraint])
      for (const [name, list] of Object.entries(group))
        for (let i = 0; i + 1 < list.length; i += 2) take(list[i], name, list[i + 1]);
    for (const one of timeline) if (!(one.offset < 0)) take(one.type, one.name, one.offset ?? 0);
    const said =
      action === undefined
        ? []
        : keysOf(action, (_, row) => ({
            actions: keys.slice(row + 2, row + 2 + keys[row + 1]).map(k => armature.actions[k])
          }));
    return {
      ...clip,
      ...(said.length ? { frame: said } : {}),
      ...(zOrder === undefined
        ? {}
        : {
            zOrder: {
              frame: keysOf(zOrder, (_, row) => ({ zOrder: movedIn(keys.slice(row + 2, row + 2 + keys[row + 1])) }))
            }
          }),
      bone: [...rows.bone.values()],
      slot: [...rows.slot.values()],
      ik: [...rows.ik.values()],
      ffd: rows.ffd,
      timeline: rows.timeline
    };
  };
  const whole = one => (one && 'offset' in one && !one.share ? shapeOf(one) : one);
  const { offset, ...rest } = head;
  return {
    ...rest,
    armature: head.armature.map(({ actions, ...a }) => ({
      ...a,
      bone: a.bone?.map(whole),
      skin: a.skin?.map(skin => ({
        ...skin,
        slot: skin.slot?.map(one => ({ ...one, display: one.display?.map(whole) }))
      })),
      animation: a.animation?.map(clip => clipOf(clip, { ...a, actions }))
    }))
  };
}
/** A draw order as JSON has it: each slot that is not in its own place, and by how many places it moved. */
const movedIn = order =>
  order
    .flatMap((slot, at) => (slot === at ? [] : [[slot, at - slot]]))
    .sort((a, b) => a[0] - b[0])
    .flat();
