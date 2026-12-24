// SPDX-License-Identifier: Apache-2.0
/**
 * Turns the maps of Tiled that a classic game reads (`.tmx`, and the `.tsx` beside them) into the JSON form of Tiled. What
 * has a picture tells its slot in a property. `src/kit/tilemap.ts` shows such a map.
 */
import path from 'node:path';
import zlib from 'node:zlib';
import { readXml } from './skins.mjs';

const PACKED = { zlib: zlib.inflateSync, gzip: zlib.gunzipSync, zstd: zlib.zstdDecompressSync };

/** The numbers and words of an element that it has, under the same names. */
const given = ({ attributes }, numbers, words = []) =>
  Object.fromEntries([
    ...numbers.filter(name => attributes[name] !== undefined).map(name => [name, Number(attributes[name])]),
    ...words.filter(name => attributes[name] !== undefined).map(name => [name, attributes[name]])
  ]);
const all = (node, name) => node.children.filter(one => one.name === name),
  first = (node, name) => all(node, name)[0];

function properties(node, slot) {
  const list = (first(node, 'properties')?.children ?? []).map(
    ({ attributes: { name, type = 'string', value, text = '' } }) => ({
      name,
      type,
      value: type === 'int' || type === 'float' ? Number(value) : type === 'bool' ? value === 'true' : (value ?? text)
    })
  );
  if (slot) list.push({ name: 'slot', type: 'string', value: slot });
  return list.length ? { properties: list } : {};
}
/** What a layer or an object is seen like. Tiled writes this only where it is not as usual. */
const looks = ({ attributes: { opacity = 1, visible = 1 } }) => ({
  opacity: Number(opacity),
  visible: Number(visible) !== 0
});

/** The tiles of a layer: an element for each, or numbers as text, or as packed bytes. */
function cells(data) {
  if (!data) return [];
  const { encoding, compression, text = '' } = data.attributes;
  if (encoding === undefined) return all(data, 'tile').map(one => Number(one.attributes.gid ?? 0));
  if (encoding === 'csv') return text.split(',').map(Number);
  const packed = Buffer.from(text.trim(), 'base64'),
    bytes = compression ? PACKED[compression](packed) : packed;
  return Array.from({ length: bytes.length >> 2 }, (_, i) => bytes.readUInt32LE(i * 4));
}
const corners = points =>
  points
    .trim()
    .split(/\s+/)
    .map(one => one.split(',').map(Number))
    .map(([x, y]) => ({ x, y }));

/**
 * `read(file)` gives the text of a file of the project. `picture(file, from)` gives a picture that `from` asks for: its
 * slot, and its address from where the new map stands; or nothing. `file` is where the map is. The notes are what the
 * game does not show of it.
 */
export function readMap(text, { file, read, picture, say }) {
  const notes = [],
    beside = (from, name) => path.posix.join(path.posix.dirname(from), name),
    // The reader leaves out the text between tags. Only these hold any, which becomes an attribute.
    parse = text =>
      readXml(
        text.replace(
          /<(data|property|text)\b((?:[^>]*[^/>])?)>([^<]*)<\/\1>/g,
          (_, name, rest, inside) => `<${name}${rest} text="${inside.replaceAll('"', '&quot;')}"/>`
        )
      );

  /** The picture of a tileset, a tile or a layer, and what else is said of that. */
  function pictured(node, from) {
    const { source, width, height } = first(node, 'image')?.attributes ?? {},
      { slot, address } = (source && picture(beside(from, source), from)) || {};
    return {
      ...(address && { image: address }),
      ...(width && { imagewidth: Number(width), imageheight: Number(height) }),
      ...properties(node, slot)
    };
  }
  function tileset(node, from) {
    const { firstgid, source } = node.attributes;
    if (source) {
      const other = beside(from, source),
        text = read(other);
      if (text === undefined) throw new Error(say(`${other} is not there.`, `${other} 不在工程里。`));
      const root = parse(text);
      root.attributes.firstgid = firstgid;
      return tileset(root, other);
    }
    const set = {
        ...given(node, ['firstgid'], ['name']),
        ...given(node, ['tilewidth', 'tileheight', 'spacing', 'margin', 'tilecount']),
        ...pictured(node, from)
      },
      offset = first(node, 'tileoffset'),
      tiles = all(node, 'tile').map(tile => ({
        ...given(tile, ['id']),
        type: tile.attributes.type ?? tile.attributes.class ?? '',
        ...pictured(tile, from),
        ...(first(tile, 'animation') && {
          animation: all(first(tile, 'animation'), 'frame').map(frame => given(frame, ['tileid', 'duration']))
        })
      }));
    const { margin = 0, spacing = 0, imagewidth = 0, tilewidth, name } = set;
    if (margin !== spacing && imagewidth > 0)
      notes.push(
        say(
          `the tiles of \`${name}\` are cut as Tiled cuts them, with a margin of ${margin} and a spacing of ${spacing}. Egret 5 took the one for the other and cut beside them`,
          `图块集 \`${name}\` 的边距是 ${margin}、间距是 ${spacing}，现在按 Tiled 的规则切图；白鹭 5 把两者用混了，会切偏`
        )
      );
    return {
      ...set,
      // Counted by the width that the file says, as Egret 5 does.
      columns: Math.max(0, Math.floor((imagewidth - margin + spacing) / (tilewidth + spacing))),
      ...(offset && { tileoffset: { x: 0, y: 0, ...given(offset, ['x', 'y']) } }),
      ...(tiles.length && { tiles })
    };
  }
  function object(node) {
    const shape = ['ellipse', 'point', 'polygon', 'polyline'].find(name => first(node, name)),
      points = shape && first(node, shape).attributes.points,
      words = first(node, 'text');
    return {
      ...given(node, ['id'], ['name']),
      type: node.attributes.type ?? node.attributes.class ?? '',
      ...{ x: 0, y: 0, width: 0, height: 0, rotation: 0 },
      ...given(node, ['x', 'y', 'width', 'height', 'rotation', 'gid']),
      visible: looks(node).visible,
      ...(shape && { [shape]: points === undefined ? true : corners(points) }),
      ...(words && { text: words.attributes }),
      ...properties(node)
    };
  }
  function layer(node) {
    const { name = '' } = node.attributes,
      told = { name, ...looks(node), ...given(node, ['offsetx', 'offsety', 'x', 'y']), ...properties(node) };
    if (node.name === 'layer') {
      const { compression } = first(node, 'data')?.attributes ?? {};
      if (compression && !PACKED[compression])
        throw new Error(say(`Its cells are packed with ${compression}.`, `它的格子是用 ${compression} 压缩的。`));
      return { type: 'tilelayer', ...told, ...given(node, ['width', 'height']), data: cells(first(node, 'data')) };
    }
    if (node.name === 'objectgroup')
      return {
        type: 'objectgroup',
        ...told,
        ...given(node, [], ['color', 'draworder']),
        objects: all(node, 'object').map(object)
      };
    if (node.name === 'imagelayer') {
      // The library of Egret 5 takes a picture for hidden unless the file says otherwise, which Tiled never writes.
      const visible = node.attributes.visible === '1';
      if (!visible)
        notes.push(
          say(
            `the picture of the layer \`${name}\` is hidden, as it was in Egret 5: \`map.layer('${name}').view.visible = true\` shows it`,
            `图层 \`${name}\` 的图片和白鹭 5 里一样没有显示，写 \`map.layer('${name}').view.visible = true\` 就会显示`
          )
        );
      return { type: 'imagelayer', ...told, visible, ...pictured(node, file) };
    }
    notes.push(
      say(
        `the layers in the group \`${name}\` are left out, as in Egret 5: take them out of the group in Tiled to see them`,
        `图层组 \`${name}\` 里的图层和白鹭 5 里一样不显示，要显示就在 Tiled 里把它们移到组外`
      )
    );
    return { type: 'group', ...told, layers: layers(node) };
  }
  const layers = node =>
    node.children.filter(one => ['layer', 'objectgroup', 'imagelayer', 'group'].includes(one.name)).map(layer);

  const root = parse(text),
    { orientation = 'orthogonal', infinite } = root.attributes;
  if (root.name !== 'map') throw new Error(say('It is no map of Tiled.', '它不是 Tiled 的地图。'));
  if (Number(infinite))
    throw new Error(say('It has no end, which Egret 5 did not read.', '它是没有边界的地图，白鹭 5 也读不了。'));
  if (!['orthogonal', 'isometric', 'hexagonal', 'staggered'].includes(orientation))
    throw new Error(say(`Its cells are \`${orientation}\`.`, `它的格子是 \`${orientation}\` 排列。`));
  return {
    map: {
      ...{ type: 'map', version: '1.10', orientation, infinite: false },
      ...given(root, ['width', 'height', 'tilewidth', 'tileheight']),
      ...given(root, ['hexsidelength'], ['renderorder', 'staggeraxis', 'staggerindex', 'backgroundcolor']),
      ...properties(root),
      tilesets: all(root, 'tileset').map(one => tileset(one, file)),
      layers: layers(root)
    },
    notes
  };
}

/** A map as JSON, with each row of a layer on a line of its own. */
export function mapText(map) {
  const rows = [],
    text = JSON.stringify(
      map,
      (name, value) => {
        if (name !== 'data' || !Array.isArray(value)) return value;
        const lines = Array.from({ length: Math.ceil(value.length / map.width) }, (_, row) =>
          value.slice(row * map.width, (row + 1) * map.width).join(',')
        );
        return `@${rows.push(`[\n${lines.join(',\n')}\n]`) - 1}`;
      },
      1
    );
  return text.replace(/"@(\d+)"/g, (_, i) => rows[i]) + '\n';
}
