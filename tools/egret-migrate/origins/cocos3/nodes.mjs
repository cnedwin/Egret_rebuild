// SPDX-License-Identifier: Apache-2.0
/**
 * Reads a scene or a prefab of Cocos Creator 3.8 into a plain tree: what stands where, which parts each node has with
 * what was filled in for them, and who uses the node. Such a file is a list of objects that name each other by number.
 *
 * A prefab inside of another file is one empty node there, with a list of what is different from the prefab itself. It
 * is opened and changed in the order in which the engine does so: the tree is what a player gets.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

/** The small values of the engine, and the names of the numbers in all of them but colours. */
const SMALL = /^cc\.(?:Vec[234]|Quat|Size|Rect|Color)$/,
  NUMBERS = ['x', 'y', 'z', 'w', 'width', 'height'];
/** What the first editors of Cocos 3 called the place of a node where a prefab differs in it. */
const OLDER = { position: '_lpos', rotation: '_lrot', scale: '_lscale', eulerAngles: '_euler' };
/** What every part has, whatever it does. */
const COMMON = new Set(['_name', '_objFlags', 'node', '_enabled', '_id']);
const ENGINE = /^(?:cc|sp|dragonBones)\.(?!MissingScript$)/;

/** The line on which each object of a list begins. */
function linesOf(text) {
  const lines = [];
  for (let at = 0, line = 1, depth = 0; at < text.length; at++) {
    const mark = text[at];
    if (mark === '\n') line++;
    else if (mark === '"') {
      while (text[++at] !== '"') if (text[at] === '\\') at++;
    } else if (mark === '{' || mark === '[') {
      if (depth++ === 1) lines.push(line);
    } else if (mark === '}' || mark === ']') depth--;
  }
  return lines;
}

/** The scene, or the first node of a prefab. */
const topOf = ([asset]) => asset.scene ?? asset.data;

/** The objects of a file, which hold each other in place of the numbers. The first node of a prefab becomes `into`. */
function objectsOf(text, into) {
  const list = JSON.parse(text),
    top = topOf(list).__id__,
    follow = value => {
      if (!value || typeof value !== 'object') return value;
      if ('__id__' in value) return into && value.__id__ === top ? into : list[value.__id__];
      for (const name in value) value[name] = follow(value[name]);
      return value;
    };
  list.forEach(follow);
  if (into) list[top] = Object.assign(into, list[top]);
  return list;
}

/**
 * Everything in a node by the ids that a file around its prefab uses: those of the prefabs in between, then its own. A
 * node that stands for a prefab has nothing in it until that is opened.
 */
function idsIn(node, way = [], found = new Map()) {
  const note = (one, info) => info?.fileId && found.set([...way, info.fileId].join(), one);
  note(node, node._prefab);
  for (const part of node._components ?? []) note(part, part?.__prefab);
  for (const child of node._children ?? []) {
    const { instance } = child._prefab ?? {};
    idsIn(child, instance ? [...way, instance.fileId] : way, found);
  }
  return found;
}

/** What a file means by the ids that it gives for something in a prefab that stands in it. */
const within = (node, target) => node?._prefab?.instance?.ids.get(target?.localID.join());

/**
 * Changes something inside of an object. The way to it may say `string` for what the file keeps as `_string`. What is
 * given for a place behind the end of a list is left over from before, unless the list `grows` by it.
 */
function put(owner, way, value, grows) {
  const keyOf = (one, name) => [name, `_${name}`, OLDER[name]].find(key => one[key] !== undefined) ?? name,
    last = way.at(-1);
  let one = owner;
  for (const name of way.slice(0, -1)) one = one?.[keyOf(one, name)];
  if (!one || (!grows && Array.isArray(one) && Number(last) >= one.length)) return;
  const key = keyOf(one, last),
    old = one[key];
  one[key] = SMALL.test(old?.__type__) ? { ...old, ...value } : value;
}

/** The objects of a file, with every prefab opened in its place. `from` tells which one brought an object there. */
function openAll(text, root, assets) {
  const from = new Map();

  function open(json, into) {
    const list = objectsOf(json, into),
      { targetOverrides } = topOf(list)._prefab ?? {};
    for (const one of list) expand(one);
    for (const { source, sourceInfo, propertyPath, target, targetInfo } of targetOverrides ?? []) {
      const found = within(target, targetInfo);
      if (found) put(sourceInfo ? within(source, sourceInfo) : source, propertyPath, found, true);
    }
    return list;
  }

  /**
   * Puts a prefab where a node stands for it, with what is different there. Where one was hung into another, the engine
   * opens the prefabs inside of it a second time, and a part that was added to them may be there twice. That is not
   * followed.
   */
  function expand(node) {
    const { asset, instance } = node._prefab ?? {};
    if (!instance) return;
    const { mountedChildren, removedComponents, mountedComponents, propertyOverrides } = instance,
      prefab = asset && assets.at(asset.__uuid__);
    node._children ??= [];
    node._components ??= [];
    if (prefab?.kind === 'prefab') {
      const list = open(fs.readFileSync(path.join(root, prefab.file), 'utf8'), node);
      for (const one of list) if (!from.has(one)) from.set(one, prefab);
      node._prefab.instance = instance;
    }
    instance.ids = idsIn(node);
    for (const { targetInfo, nodes } of mountedChildren ?? []) within(node, targetInfo)?._children.push(...nodes);
    instance.ids = idsIn(node);
    for (const target of removedComponents ?? []) {
      const part = within(node, target);
      if (part?.node) part.node._components = part.node._components.filter(one => one !== part);
    }
    for (const { targetInfo, components } of mountedComponents ?? []) {
      const holder = within(node, targetInfo);
      if (holder) for (const one of components) holder._components.push(Object.assign(one, { node: holder }));
    }
    for (const { targetInfo, propertyPath, value } of propertyOverrides ?? [])
      put(within(node, targetInfo), propertyPath, value);
  }

  return { list: open(text), from };
}

/** Names that stand beside each other, each only once: the second `star` is `star#2`. */
function apart(names) {
  const count = new Map();
  return names.map(name => {
    count.set(name, (count.get(name) ?? 0) + 1);
    return count.get(name) > 1 ? `${name}#${count.get(name)}` : name;
  });
}

const numbersOf = (one, otherwise) => (one ? NUMBERS.filter(name => name in one).map(name => one[name]) : otherwise);
const colourOf = ({ r, g, b, a }) =>
  `#${(a === 255 ? [r, g, b] : [r, g, b, a]).map(value => value.toString(16).padStart(2, '0')).join('')}`;

/**
 * How far a node is turned, in degrees. The engine draws it by the quaternion. The degrees beside that are what somebody
 * typed, and the first editors left them as they were when they turned a prefab in its place.
 */
function turnOf({ _lrot, _euler }) {
  const typed = numbersOf(_euler, [0, 0, 0]);
  if (!_lrot || Math.hypot(_lrot.x, _lrot.y) > 1e-6) return typed;
  const drawn = (Math.atan2(_lrot.z, _lrot.w) * 360) / Math.PI,
    off = Math.abs(drawn - typed[2]) % 360;
  return Math.min(off, 360 - off) < 0.01 ? typed : [0, 0, drawn];
}

/** The nodes that a clip moves, as ways down from the one that plays it, which is `''`. */
function waysIn(text) {
  const ways = new Set(['']);
  JSON.parse(text, (_, value) => {
    if (value?.__type__ === 'cc.animation.HierarchyPath') ways.add(value.path);
    return value;
  });
  return ways;
}

/** Finds a node as the engine does for a clip: on each step the first one of that name. */
export const below = (node, way) =>
  way
    .split('/')
    .filter(Boolean)
    .reduce((one, name) => one?.children.find(child => child.name === name), node);

/**
 * `file` is a path in the project, and `assets` is what `readAssets` gives. Names that stand beside each other more than
 * once are numbered in a path: `star`, `star#2`. What comes from a prefab that stands in the file has the line of the
 * node that stands for it, and an id that begins with that of the node.
 */
export function readTree(file, { root }, assets) {
  const text = fs.readFileSync(path.join(root, file), 'utf8'),
    { list, from } = openAll(text, root, assets),
    lines = linesOf(text),
    own = new Map(list.map((one, id) => [one, { id, line: lines[id] }])),
    // The node that an object is, or that has it as a part.
    nodes = new Map(),
    parts = new Map(),
    problems = [],
    [scripts, clips, used, words, lost] = Array.from({ length: 5 }, () => new Set());
  const tell = (node, en, zh) => {
      const place = `${file}:${node.line}: \`${node.path}\``;
      problems.push([`${place} ${en}.`, `${place} ${zh}。`]);
    },
    use = (node, by) => node.usedBy.some(one => isDeepStrictEqual(one, by)) || node.usedBy.push(by);

  /** A node and all below it. What is filled in for the parts can only be told when every node has its path. */
  function nodeOf(one, name, above) {
    const components = one._components.filter(Boolean),
      partAt = type => components.find(part => part.__type__ === type),
      place = partAt('cc.UITransform'),
      fade = partAt('cc.UIOpacity'),
      prefab = from.get(one),
      node = {
        id: `${above?.id}/${name}`,
        line: above?.line,
        ...own.get(one),
        name: one._name,
        path: above?.path ? `${above.path}/${name}` : name,
        active: one._active ?? true,
        layer: one._layer ?? 2 ** 30,
        pos: numbersOf(one._lpos, [0, 0, 0]),
        scale: numbersOf(one._lscale, [1, 1, 1]),
        euler: turnOf(one),
        size: numbersOf(place?._contentSize, [0, 0]),
        anchor: numbersOf(place?._anchorPoint, [0.5, 0.5]),
        opacity: fade?._enabled ? fade._opacity : 255,
        ...(prefab && { prefab: prefab.file }),
        usedBy: []
      };
    const { asset, instance } = one._prefab ?? {};
    nodes.set(one, node);
    if (prefab) used.add(prefab.id);
    else if (instance)
      tell(
        node,
        `stands for a prefab that the project does not have: ${asset?.__uuid__ ?? 'it has no id'}`,
        `用到的预制体不在工程里：${asset?.__uuid__ ?? '没有写编号'}`
      );
    node.parts = partsOf(components, node);
    const names = apart(one._children.map(child => child._name));
    node.children = one._children.map((child, nth) => nodeOf(child, names[nth], node));
    return node;
  }

  function partsOf(components, node) {
    const kinds = components.map(({ __type__: type }) => {
        if (ENGINE.test(type)) return { type };
        const { id, ...script } = assets.script(type) ?? {};
        if (id) scripts.add(id);
        else tell(node, `has a part whose script is not in the project: ${type}`, `挂着的一个脚本不在工程里：${type}`);
        return id ? { type: script.class, script } : { type };
      }),
      names = apart(kinds.map(kind => kind.type));
    return components.map((one, nth) => {
      const name = names[nth],
        part = { id: `${node.id}/${name}`, line: node.line, ...own.get(one), ...kinds[nth], enabled: one._enabled };
      nodes.set(one, node);
      parts.set(one, { name, part });
      return part;
    });
  }

  /** What is filled in for a part, or for an object that a script made up. */
  function fieldsOf(one, by) {
    const isFilledIn = ([name, value]) =>
        !name.startsWith('__') && !(parts.has(one) && COMMON.has(name)) && value?.__type__ !== 'cc.CompPrefabInfo',
      fields = new Map(Object.entries(one).filter(isFilledIn));
    // An armature is played as often as `playTimes` says, whatever the engine keeps beside it.
    if (one.__type__ === 'dragonBones.ArmatureDisplay' && fields.has('playTimes')) fields.delete('_playTimes');
    // Of others that have both `_x` and `x`, the second is left over from an older version.
    return Object.fromEntries(
      [...fields.keys()]
        .filter(name => !fields.has(`_${name}`))
        .map(name => {
          const prop = name.replace(/^_/, '');
          return [prop, valueOf(fields.get(name), { prop, ...by })];
        })
    );
  }

  /** `by` says where the value is filled in: the node, the part and the name that it has there. */
  function valueOf(value, by) {
    if (!value || typeof value !== 'object') return value ?? null;
    if (Array.isArray(value)) return Array.from(value, one => valueOf(one, by));
    const { __type__: type, __uuid__: id } = value,
      node = nodes.get(value);
    if (id) return assetOf(id, by.node);
    if (type === 'cc.Color') return colourOf(value);
    if (SMALL.test(type)) return numbersOf(value);
    if (type === 'cc.ClickEvent') return eventOf(value, by.node);
    if (node) {
      if (by.part.script) use(node, { script: by.part.type, prop: by.prop });
      return { node: node.path, ...(parts.has(value) && { part: parts.get(value).name }) };
    }
    if (!('_objFlags' in value)) return fieldsOf(value, by);
    tell(
      by.node,
      `has something for \`${by.prop}\` of its \`${by.part.type}\` that is not there any more`,
      `的 \`${by.part.type}\` 里，\`${by.prop}\` 填的东西已经没有了`
    );
    return null;
  }

  function assetOf(id, node) {
    const asset = assets.at(id);
    if (asset) (asset.kind === 'clip' ? clips : used).add(asset.id);
    else if (!lost.has(id)) {
      lost.add(id);
      tell(node, `uses an asset that is not in the project: ${id}`, `用到的资源不在工程里：${id}`);
    }
    return { asset: asset?.id ?? id };
  }

  /** What a button or another control calls. Older files have the name of the class, newer ones the id of its script. */
  function eventOf({ target, component, _componentId: id = '', handler, customEventData: data }, by) {
    const node = nodes.get(target),
      part = assets.script(id)?.class ?? (id || component);
    if (node) use(node, { click: by.path });
    else
      tell(
        by,
        `has an event for \`${handler}\` of \`${part}\` that names no node`,
        `的事件要叫 \`${part}\` 的 \`${handler}\`，却没有指明节点，所以按了没有反应`
      );
    return { node: node?.path ?? null, part, method: handler, ...(data && { data }) };
  }

  /** Marks the nodes that an animation moves. */
  function markMoved(node, { clips: played, defaultClip }) {
    for (const id of new Set([...played, defaultClip].map(clip => clip?.asset))) {
      const clip = id && assets.at(id);
      if (clip?.kind !== 'clip') continue;
      for (const way of waysIn(fs.readFileSync(path.join(root, clip.file), 'utf8'))) {
        const moved = below(node, way);
        if (moved) use(moved, { clip: id });
        else
          tell(
            node,
            `plays \`${clip.file}\`, which moves \`${way}\`, and there is no such node`,
            `播放的 \`${clip.file}\` 会动 \`${way}\`，可是没有这个节点`
          );
      }
    }
  }

  const top = topOf(list),
    isScene = list[0].__type__ === 'cc.SceneAsset',
    tree = nodeOf(top, isScene ? '' : top._name);
  for (const [one, { part }] of parts) {
    const node = nodes.get(one),
      props = fieldsOf(one, { node, part });
    part.props = props;
    if (part.type === 'cc.Animation') markMoved(node, props);
    if (part.type === 'cc.RichText') words.add(props.string.replace(/<br\s*\/>/g, '\n').replace(/<[^>]*>/g, ''));
    if (part.type === 'cc.Label' || part.type === 'cc.EditBox') words.add(props.string);
  }
  words.delete('');
  return {
    ...{ file, kind: isScene ? 'scene' : 'prefab', root: tree },
    ...{ scripts: [...scripts], clips: [...clips], assets: [...used], words: [...words], problems }
  };
}
