// SPDX-License-Identifier: Apache-2.0
// A small pure command language shared by the visual editor and the save endpoint.
// Never accept replacement bones, attachment geometry, URLs or event payloads.
import { compileExpressions } from './motionforge/lib/pose.mjs';

function check(ok, message = '无法应用骨架操作。') {
  if (!ok) throw new Error(message);
}
const nameOK = name =>
  typeof name === 'string' &&
  name.trim() === name &&
  name.length > 0 &&
  name.length <= 80 &&
  !/[\u0000-\u001f\u007f]/.test(name) &&
  !Object.hasOwn(Object.prototype, name);
const own = (object, name) => (object && Object.hasOwn(object, name) ? object[name] : undefined);
const defaultSkin = doc => doc.skins?.find(s => s.name === 'default');
const attachmentOf = (doc, slot, name) => own(own(defaultSkin(doc)?.attachments, slot), name);

export function weightedVertices(doc, slot, attachment) {
  return meshWeights(doc, attachmentOf(doc, slot, attachment));
}

function meshWeights(doc, mesh) {
  const { vertices, uvs } = mesh ?? {};
  if (mesh?.type !== 'mesh' || !Array.isArray(vertices) || !Array.isArray(uvs) || vertices.length === uvs.length)
    return [];
  const points = [];
  for (let i = 0; i < vertices.length; ) {
    const n = vertices[i++];
    if (!Number.isInteger(n) || n <= 0 || n > doc.bones.length || i + 4 * n > vertices.length) return [];
    const group = [];
    for (let j = 0; j < n; j++, i += 4) {
      const bone = vertices[i],
        weight = vertices[i + 3];
      if (!Number.isInteger(bone) || !doc.bones[bone] || !Number.isFinite(weight) || weight < 0 || weight > 1)
        return [];
      group.push({ bone, weight, offset: i + 3 });
    }
    points.push(group);
  }
  return points.length * 2 === uvs.length ? points : [];
}

// Generated clips have no slot timeline. Resolve the active setup attachments,
// including meshes influenced by a bone other than the slot's parent.
export function drivesArtwork(doc, bone, skin = '') {
  const parts = skin ? doc.skins?.find(s => s.name === skin)?.attachments : undefined;
  // The runtime requires parents before children.
  const linked = new Set([bone]);
  for (const child of doc.bones) if (linked.has(child.parent)) linked.add(child.name);
  return (doc.slots ?? []).some(slot => {
    if (!slot.attachment) return false;
    const item = own(own(parts, slot.name), slot.attachment) ?? attachmentOf(doc, slot.name, slot.attachment);
    if (!item) return false;
    const groups = meshWeights(doc, item);
    if (!groups.length) return linked.has(slot.bone);
    return groups.some(group => group.some(({ bone, weight }) => weight > 0 && linked.has(doc.bones[bone].name)));
  });
}

export function editRig(source, command, options = {}) {
  check(command && typeof command === 'object' && !Array.isArray(command));
  const { type, name, bone, parent, clip, slot, attachment } = command;
  const only = fields => check(Object.keys(command).every(k => k === 'type' || fields.includes(k)));
  // Retain immutable atlas and mesh payloads in the undo stack. Copy only
  // the branch being edited. The server already owns an isolated disk read.
  const doc = options.inPlace ? source : { ...source };
  if (!options.inPlace) {
    if (type === 'add') doc.bones = [...source.bones];
    if (type === 'rename') {
      doc.bones = source.bones.map(b => ({ ...b }));
      if (source.slots) doc.slots = source.slots.map(s => ({ ...s }));
      if (source.skins) doc.skins = source.skins.map(s => ({ ...s }));
      doc.animations = Object.fromEntries(Object.entries(source.animations).map(([key, value]) => [key, { ...value }]));
    }
    if (type === 'event' || type === 'removeEvent') {
      check(own(source.animations, clip));
      const action = source.animations[clip];
      doc.animations = { ...source.animations, [clip]: { ...action, events: [...(action.events ?? [])] } };
      if (doc.events) doc.events = { ...doc.events };
    }
    if (type === 'attachment') doc.slots = source.slots?.map(s => ({ ...s }));
    if (type === 'weight' || type === 'vertex' || type === 'bind') {
      const original = attachmentOf(source, slot, attachment);
      check(Array.isArray(original?.vertices));
      const mesh = { ...original, vertices: [...original.vertices] };
      doc.skins = source.skins.map(s =>
        s.name !== 'default'
          ? s
          : {
              ...s,
              attachments: {
                ...s.attachments,
                [slot]: { ...s.attachments[slot], [attachment]: mesh }
              }
            }
      );
    }
  }
  const exists = value => doc.bones.some(b => b.name === value);
  if (type === 'expression' || type === 'removeExpression') {
    check(doc.format === 'egret.bones/1' && nameOK(name), '请填写有效的表情名称。');
    const expressions = { ...doc.expressions };
    if (type === 'expression') {
      only(['name', 'expression']);
      check(command.expression && typeof command.expression === 'object');
      expressions[name] = command.expression;
      compileExpressions({ ...doc, expressions });
    } else {
      only(['name']);
      check(Object.hasOwn(expressions, name), '找不到这个表情。');
      delete expressions[name];
    }
    if (Object.keys(expressions).length) doc.expressions = expressions;
    else delete doc.expressions;
  } else if (type === 'clip') {
    only(['name', 'source']);
    check(
      nameOK(name) && !Object.hasOwn(doc.animations, name) && Object.keys(doc.animations).length < 256,
      '动作名称必须唯一且不超过 80 个字符，最多 256 个动作。'
    );
    const root = doc.bones[0].name;
    let action = {
      bones: {
        [root]: {
          rotate: [
            { time: 0, value: 0 },
            { time: 1, value: 0 }
          ]
        }
      }
    };
    if (command.source !== undefined) {
      check(nameOK(command.source) && own(doc.animations, command.source), '找不到要复制的动作。');
      action = structuredClone(doc.animations[command.source]);
    }
    doc.animations = { ...doc.animations, [name]: action };
  } else if (type === 'add' || type === 'rename') {
    check(nameOK(name) && !exists(name), '请输入不重复的骨骼名称，最多 80 个字符。');
    if (type === 'add') {
      only(['parent', 'name', 'x', 'y']);
      const { x, y } = command;
      check(
        exists(parent) && doc.bones.length < 1024 && [x, y].every(v => Number.isFinite(v) && Math.abs(v) <= 100000)
      );
      // Append only: weighted meshes refer to bones by position, not by name.
      doc.bones.push({ parent, name, x, y });
    } else {
      only(['bone', 'name']);
      check(exists(bone));
      check(
        !['ik', 'transform', 'path', 'physics', 'constraints'].some(k => Object.keys(doc[k] ?? {}).length),
        '带约束的骨架暂不支持重命名，以保护约束引用。'
      );
      for (const item of doc.bones) {
        if (item.name === bone) item.name = name;
        if (item.parent === bone) item.parent = name;
      }
      for (const item of doc.slots ?? []) if (item.bone === bone) item.bone = name;
      for (const skin of doc.skins ?? []) if (skin.bones) skin.bones = skin.bones.map(n => (n === bone ? name : n));
      if (doc.expressions) {
        doc.expressions = Object.fromEntries(
          Object.entries(doc.expressions).map(([id, expression]) => {
            if (!own(expression.bones, bone)) return [id, expression];
            const next = { ...expression.bones, [name]: expression.bones[bone] };
            delete next[bone];
            return [id, { ...expression, bones: next }];
          })
        );
      }
      for (const animation of Object.values(doc.animations)) {
        if (!own(animation.bones, bone)) continue;
        check(!Object.hasOwn(animation.bones, name));
        animation.bones = Object.fromEntries(
          Object.entries(animation.bones).map(([key, value]) => [key === bone ? name : key, value])
        );
      }
    }
  } else if (type === 'event' || type === 'removeEvent') {
    const animation = own(doc.animations, clip);
    check(animation);
    const events = (animation.events ??= []);
    if (type === 'event') {
      only(['clip', 'time', 'name']);
      const { time } = command;
      check(
        nameOK(name) && Number.isFinite(time) && time >= 0 && time <= 3600 && events.length < 10000,
        '请检查事件名称和时间。'
      );
      check(
        !events.some(e => e.name === name && Math.fround(e.time ?? 0) === Math.fround(time)),
        '这一帧已有同名事件。'
      );
      doc.events ??= {};
      if (!Object.hasOwn(doc.events, name)) doc.events[name] = {};
      events.push({ name, time });
      events.sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
    } else {
      only(['clip', 'index']);
      check(Number.isInteger(command.index) && events[command.index]);
      events.splice(command.index, 1);
      if (!events.length) delete animation.events;
    }
  } else if (type === 'attachment' || type === 'weight' || type === 'vertex' || type === 'bind') {
    const target = doc.slots?.find(s => s.name === slot);
    const item = attachmentOf(doc, slot, attachment);
    check(target && item && typeof attachment === 'string' && typeof slot === 'string', '请选择默认皮肤中已有的附件。');
    if (type === 'attachment') {
      only(['slot', 'attachment']);
      target.attachment = attachment;
    } else if (type === 'vertex') {
      only(['slot', 'attachment', 'vertex', 'offsets']);
      const { vertex, offsets } = command;
      check(item.type === 'mesh' && Array.isArray(item.vertices) && Array.isArray(item.uvs));
      check(Number.isInteger(vertex) && vertex >= 0 && vertex < item.uvs.length / 2);
      // Each influence stores coordinates in its own bone's local frame.
      const indices =
        item.vertices.length === item.uvs.length
          ? [vertex * 2]
          : weightedVertices(doc, slot, attachment)[vertex]?.map(part => part.offset - 2);
      check(indices?.length && Array.isArray(offsets) && offsets.length === indices.length);
      for (const [i, index] of indices.entries()) {
        const pair = offsets[i];
        check(
          pair &&
            Object.keys(pair).length === 2 &&
            [pair.x, pair.y].every(v => Number.isFinite(v) && Math.abs(v) <= 100000)
        );
        const x = item.vertices[index] + pair.x,
          y = item.vertices[index + 1] + pair.y;
        check([x, y].every(v => Number.isFinite(v) && Math.abs(v) <= 100000));
        item.vertices[index] = x;
        item.vertices[index + 1] = y;
      }
    } else if (type === 'bind') {
      only(['slot', 'attachment', 'child']);
      const childIndex = doc.bones.findIndex(b => b.name === command.child);
      const child = doc.bones[childIndex];
      check(
        child?.parent &&
          !child.rotation &&
          !child.shearX &&
          !child.shearY &&
          (child.scaleX ?? 1) === 1 &&
          (child.scaleY ?? 1) === 1 &&
          (!child.inherit || child.inherit === 'normal') &&
          !child.skin,
        '请选择平移绑定的子骨骼。'
      );
      const parentIndex = doc.bones.findIndex(b => b.name === child.parent);
      const groups = weightedVertices(doc, slot, attachment);
      check(
        groups.some(g => g.some(v => v.bone === parentIndex)) && !groups.some(g => g.some(v => v.bone === childIndex)),
        '此附件须包含父骨骼的权重，且尚未绑定所选子骨骼。'
      );
      // For a translation-only child, setup-space positions differ by exactly
      // the local offset. Keep influence counts and deform vertex order intact.
      for (const group of groups)
        for (const part of group) {
          if (part.bone !== parentIndex) continue;
          const i = part.offset;
          item.vertices[i - 3] = childIndex;
          item.vertices[i - 2] -= child.x ?? 0;
          item.vertices[i - 1] -= child.y ?? 0;
        }
    } else {
      only(['slot', 'attachment', 'vertex', 'influence', 'weight']);
      const { vertex, influence, weight } = command;
      check(
        Number.isInteger(vertex) && Number.isInteger(influence) && Number.isFinite(weight) && weight >= 0 && weight <= 1
      );
      const group = weightedVertices(doc, slot, attachment)[vertex];
      check(group?.length > 1 && group[influence], '请选择有多根骨骼影响的顶点。');
      const total = group.reduce((sum, item, i) => sum + (i === influence ? 0 : item.weight), 0);
      for (const [i, part] of group.entries()) {
        const ratio = total ? part.weight / total : 1 / (group.length - 1);
        item.vertices[part.offset] = i === influence ? weight : (1 - weight) * ratio;
      }
    }
  } else check(false);
  return doc;
}
