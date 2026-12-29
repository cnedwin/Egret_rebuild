// SPDX-License-Identifier: Apache-2.0
// Files of a small project of Cocos Creator 3.8, in the shapes that its editor writes, for the tests that read such
// projects. All of it was written for these tests.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export const small = (type, values) => ({ __type__: `cc.${type}`, ...values }),
  vec2 = (x, y) => small('Vec2', { x, y }),
  vec3 = (x = 0, y = 0, z = 0) => small('Vec3', { x, y, z }),
  size = (width, height) => small('Size', { width, height }),
  colour = (r, g, b, a = 255) => small('Color', { r, g, b, a }),
  /** How a file of the editor names an asset. */
  ref = (id, type) => ({ __uuid__: id, __expectedType__: type }),
  /** A turn in the plane, as the engine keeps it. */
  quat = degrees =>
    small('Quat', { x: 0, y: 0, z: Math.sin((degrees * Math.PI) / 360), w: Math.cos((degrees * Math.PI) / 360) });

export const info = fileId => ({ __type__: 'cc.CompPrefabInfo', fileId });
export const part = (type, fields) => ({
    ...{ __type__: type, _name: '', _objFlags: 0, node: null, _enabled: true, __prefab: info(type) },
    ...fields,
    _id: ''
});

/** A node. The id that other files use for it is its name, and that of a part of it is like `text:Label`. */
export function node(name, { parts = [], children = [], ...more } = {}) {
  const made = {
    ...{ __type__: 'cc.Node', _name: name, _objFlags: 0, _parent: null, _children: children, _active: true },
    ...{ _components: parts, _prefab: { __type__: 'cc.PrefabInfo', root: null, asset: null, fileId: name } },
    ...{ _lpos: vec3(), _lrot: quat(0), _lscale: vec3(1, 1, 1), _layer: 1 << 25, _euler: vec3(), _id: '' },
    ...more
  };
  for (const one of parts)
    Object.assign(one, { node: made, __prefab: info(`${name}:${one.__type__.replace(/^\w+[.:]/, '')}`) });
  return made;
}

/** What is different in a prefab that stands in another file: something in it is named by a list of ids. */
export const target = localID => ({ __type__: 'cc.TargetInfo', localID }),
  about = (type, localID, more) => ({ __type__: type, targetInfo: target(localID), ...more }),
  change = (localID, propertyPath, value) => about('CCPropertyOverrideInfo', localID, { propertyPath, value }),
  hang = (localID, ...nodes) => about('cc.MountedChildrenInfo', localID, { nodes }),
  add = (localID, ...components) => about('cc.MountedComponentsInfo', localID, { components });

/** The node that stands for a prefab in another file. The id of the prefab is its name. */
export const nested = (prefab, id, changes) => ({
  ...{ __type__: 'cc.Node', _objFlags: 0, _parent: null },
  _prefab: {
    ...{ __type__: 'cc.PrefabInfo', root: null, asset: ref(prefab, 'cc.Prefab'), fileId: prefab },
    instance: { __type__: 'cc.PrefabInstance', fileId: id, prefabRootNode: null, ...changes }
  }
});

/** What a file is written as: a list, in which the objects name each other by number. */
export function listOf(top) {
  const numbers = new Map(),
    list = [],
    follow = value => {
      if (!value || typeof value !== 'object') return value;
      if (Array.isArray(value)) return value.map(follow);
      const isListed = value.__type__ && !/^cc\.(?:Vec\d|Quat|Size|Color)$/.test(value.__type__),
        copy = {};
      if (isListed && !numbers.has(value)) {
        numbers.set(value, list.push(copy) - 1);
        for (const name in value) copy[name] = follow(value[name]);
      } else if (!isListed) for (const name in value) copy[name] = follow(value[name]);
      return isListed ? { __id__: numbers.get(value) } : copy;
    };
  follow(top);
  return JSON.stringify(list, null, 2);
}

/** Fills in what follows from the place of a node, as the editor does: what holds it, and which nodes stand for prefabs. */
function settle(top) {
  const stubs = [];
  (function look(one) {
    const { instance } = one._prefab ?? {},
      added = instance?.mountedChildren?.flatMap(({ nodes }) => nodes) ?? [];
    if (instance) stubs.push(one);
    for (const child of [...(one._children ?? []), ...added]) {
      child._parent = one;
      look(child);
    }
  })(top);
  top._prefab.nestedPrefabInstanceRoots = stubs;
  return top;
}
export const prefabText = data => listOf({ __type__: 'cc.Prefab', _name: data._name, _objFlags: 0, data: settle(data) }),
  sceneText = children =>
    listOf({
      ...{ __type__: 'cc.SceneAsset', _name: 'main', _objFlags: 0 },
      scene: settle({
        ...{ __type__: 'cc.Scene', _name: 'main', _objFlags: 0, _parent: null, _children: children, _active: true },
        ...{ _components: [], _prefab: { __type__: 'cc.PrefabInfo', fileId: 'main', targetOverrides: [] } }
      })
    });

export const made = (version, name = 'small-game') => ({ 'package.json': { name, creator: { version } } });

/** What was told while a project was read, in English. All but the words of an error is there in Chinese as well. */
export const inEnglish = problems =>
  problems.map(one => {
    if (!Array.isArray(one)) return one;
    assert.equal(one.length, 2);
    assert.match(one[1], /[\u4e00-\u9fff]/);
    return one[0];
  });

/** The id of a file, always the same one. */
export const idOf = file =>
  createHash('md5')
    .update(file)
    .digest('hex')
    .replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');

/** An id in short, as the files of a game may have it: `kept` of its digits, and two letters for three of the others. */
export function short(id, kept) {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',
    digits = id.replaceAll('-', '');
  return (
    digits.slice(0, kept) +
    digits.slice(kept).replace(/.../g, three => {
      const value = Number.parseInt(three, 16);
      return letters[value >> 6] + letters[value & 63];
    })
  );
}

/** What the editor writes beside a file or a folder, and the file with it. */
export const metaOf = (file, importer, userData = {}, subMetas = {}) => ({
    [`${file}.meta`]: { ver: '1.0.0', importer, imported: true, uuid: idOf(file), files: [], subMetas, userData }
  }),
  fileOf = (file, importer, content = '') => ({ [file]: content, ...metaOf(file, importer) }),
  bundle = (at, userData = {}) => metaOf(at, 'directory', { isBundle: true, ...userData });

/** What the editor knows of a picture that is cut out of another. One that is not `packable` goes on no sheet. */
export const cut = (
  of,
  { raw = [10, 10], size = raw, at = [0, 0], offset = [0, 0], rotated, border = [0, 0, 0, 0], packable = true }
) => ({
  ...{
    trimType: 'auto',
    trimThreshold: 1,
    rotated,
    offsetX: offset[0],
    offsetY: offset[1],
    trimX: at[0],
    trimY: at[1]
  },
  ...{ width: size[0], height: size[1], rawWidth: raw[0], rawHeight: raw[1] },
  ...{ borderLeft: border[0], borderTop: border[1], borderRight: border[2], borderBottom: border[3] },
  ...{ packable, pixelsToUnit: 100, meshType: 0, isUuid: true, imageUuidOrDatabaseUri: `${idOf(of)}@6c48a` }
});
/** A picture as the editor keeps it. `texture` says how the graphics card reads it. */
export const picture = (file, measures = {}, texture = {}) => ({
  [file]: '',
  ...metaOf(
    file,
    'image',
    { type: 'sprite-frame' },
    {
      '6c48a': {
        importer: 'texture',
        uuid: `${idOf(file)}@6c48a`,
        name: 'texture',
        userData: { isUuid: true, ...texture }
      },
      f9941: {
        importer: 'sprite-frame',
        uuid: `${idOf(file)}@f9941`,
        name: 'spriteFrame',
        userData: cut(file, { rotated: false, ...measures })
      }
    }
  )
});

/** A build for the web as far as it is told by its files. */
export const build = (at, settings, name = 'settings.json', title = 'Cocos Creator | small-game') => ({
  [`${at}/index.html`]: `<html><head><title>${title}</title></head></html>`,
  [`${at}/cocos-js/cc.js`]: '',
  [`${at}/src/${name}`]: { CocosEngine: '3.8.8', ...settings }
});
