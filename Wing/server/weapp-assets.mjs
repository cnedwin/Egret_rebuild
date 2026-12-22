// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { strToU8 } from 'fflate';
import { referenceGuard } from './design-folder.mjs';
import { pictureSize, projectOnly, shippedAssets } from './art-weight.mjs';
import { decodePngToRgba, encodeRgbaToPng, packRgbaSpritesToAtlas, rasterizeSvgToRgba } from './atlas-baker.mjs';
import { assignWechatStages } from './weapp-loading.mjs';
import { slotStageUrl, validSegment } from './play-preview.mjs';

// A raw-byte planning target, not a WeChat package limit. Keep each resource intact.
const target = 10 * 1024 * 1024;
const firstRoot = 'subpackages/assets/';

function affinity(name) {
  const type = /\.(?:mp3|ogg|wav|m4a|aac)$/i.test(name) ? 'audio' : /\.(?:glb|gltf|bin)$/i.test(name) ? 'model' : 'art';
  const prefix = path.posix.basename(name).split(/[-_.\d]/, 1)[0];
  return path.posix.dirname(name) + '/' + type + '/' + prefix;
}

function partition(records, stage, offset) {
  const groups = new Map();
  for (const item of records) {
    const key = item.family ?? affinity(item.name);
    const group = groups.get(key) ?? { bytes: 0, items: [] };
    group.items.push(item);
    group.bytes += item.bytes.length;
    groups.set(key, group);
  }
  // First fit, largest families first. Ties retain the sorted source order, independent of the file system.
  const parts = [];
  function place(items, bytes) {
    let part = parts.find(p => p.bytes + bytes <= target);
    if (!part) {
      const suffix = offset + parts.length ? '_' + (offset + parts.length + 1) : '';
      part = { stage, name: 'assets_subpkg' + suffix, root: 'subpackages/assets' + suffix + '/', bytes: 0 };
      parts.push(part);
    }
    part.bytes += bytes;
    for (const item of items) item.path = part.root + item.name;
  }
  for (const { items, bytes } of [...groups.values()].sort((a, b) => b.bytes - a.bytes)) {
    if (bytes <= target || items[0].family) place(items, bytes);
    else for (const item of items) place([item], item.bytes.length);
  }
  if (!parts.length) place([], 0);
  return parts;
}

function relative(value) {
  if (typeof value !== 'string') return null;
  const name = /^(?:\.?\/)?(?:games-live\/[^/]+\/)?assets\/([^?#]+)/.exec(value)?.[1];
  return name && name.split('/').every(validSegment) ? name : null;
}

// Conversion and packing must follow exactly the same references.
export function wechatDocument(source, bytes, shipped, refs) {
  const doc = JSON.parse(bytes.toString('utf8'));
  function link(object, key) {
    const name = relative(object[key]);
    if (!name) throw new Error('Invalid WeChat asset reference in ' + source);
    shipped.add(name);
    refs?.push({ object, key, name });
  }
  if (/\.sheet\.json$/i.test(source)) {
    doc.frames.forEach((_, index) => link(doc.frames, index));
    delete doc.previewUrl;
  } else {
    const meta = doc._wingBonesMeta ?? doc._wingSpineMeta;
    for (const key of ['atlasUrl', 'textureUrl', 'previewUrl']) {
      if (meta?.[key]) link(meta, key);
    }
    for (const page of Object.keys(meta?.pageUrls ?? {})) link(meta.pageUrls, page);
  }
  return doc;
}

// Native model loaders resolve URIs relative to the document. Keep those paths
// intact and pack the whole connected set together, even above the soft target.
function modelFiles(source, bytes) {
  let data = bytes;
  if (/\.glb$/i.test(source)) {
    if (bytes.length < 20 || bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(16) !== 0x4e4f534a) return [];
    data = bytes.subarray(20, 20 + bytes.readUInt32LE(12));
  }
  const doc = JSON.parse(data.toString('utf8'));
  const names = [];
  for (const { uri } of [...(doc.images ?? []), ...(doc.buffers ?? [])]) {
    if (uri === undefined || /^data:/i.test(uri)) continue;
    const file = decodeURIComponent(uri.split(/[?#]/)[0]);
    const name = path.posix.join(path.posix.dirname(source), file);
    if (!file || file.startsWith('/') || /[\\:\0]/.test(file) || !name.split('/').every(validSegment))
      throw Error('Invalid local model dependency in ' + source);
    names.push(name);
  }
  return names;
}

// Bake only the files that ship. No changes to the project, even when it is an installed template.
export function wechatAssets(projectDir, slots, files, layout, convertedImages, available, loading) {
  const guard = referenceGuard(projectDir);
  const shipped = shippedAssets(projectDir);
  const slotMap = Object.create(null);
  const refs = [];
  const links = [];
  const siblings = new Set();
  // Record exact reference sites, then patch them once every physical destination is known.
  function bind(object, key, name, owner) {
    if (!name) throw new Error('Invalid WeChat asset reference in ' + owner);
    shipped.add(name);
    refs.push({ object, key, name });
  }
  for (const slot of slots) {
    const url = slotStageUrl(slot);
    if (url || slot.file) bind(slotMap, slot.id, relative(url) || relative(slot.file), slot.id);
  }
  for (const prop of layout.props ?? []) {
    if (prop.kind === 'custom-sprite' && prop.imageUrl) bind(prop, 'imageUrl', relative(prop.imageUrl), 'layout.json');
  }

  const items = new Map();
  // Set iteration visits dependencies added by sheet and Spine documents as well.
  for (const source of shipped) {
    if (!available.has('assets/' + source) || projectOnly(source) || /^atlas-0\.(png|json)$/.test(source)) continue;
    let name = source;
    let bytes = fs.readFileSync(path.join(projectDir, 'assets', source));
    guard.check('assets/' + source, bytes);
    let doc;
    if (/\.svg$/i.test(source)) {
      const sprite = rasterizeSvgToRgba(bytes.toString('utf8'), 128, 128);
      name = source.slice(0, -4) + '.baked.png';
      bytes = encodeRgbaToPng(sprite.width, sprite.height, sprite.rgba);
    } else if (/\.webp$/i.test(source) && convertedImages?.has(source)) {
      name += '.png';
      bytes = Buffer.from(convertedImages.get(source));
      if (pictureSize(bytes)?.format !== 'png') throw new Error('Invalid converted PNG: ' + source);
    } else if (/\.(?:sheet|spine|bones)\.json$/i.test(source)) {
      const start = refs.length;
      doc = wechatDocument(source, bytes, shipped, refs);
      for (const ref of refs.slice(start)) links.push([source, ref.name]);
    }
    if (/\.(?:gltf|glb)$/i.test(source)) {
      for (const dep of modelFiles(source, bytes)) {
        shipped.add(dep);
        siblings.add(dep);
        links.push([source, dep, true]);
      }
    }
    items.set(source, { name, bytes, doc });
  }

  const physical = new Map();
  const identical = new Map();
  for (const source of [...items.keys()].sort()) {
    const item = items.get(source);
    if (['game.js', 'manifest.json'].includes(item.name) || physical.has(item.name)) {
      throw new Error('Conflicting WeChat asset path: ' + item.name);
    }
    // Only standalone media of the same format can share bytes. A document or model may resolve siblings.
    if (!siblings.has(source) && source === item.name && /\.(?:png|jpe?g|gif|wav|mp3|ogg|m4a|aac)$/i.test(source)) {
      const key = path.posix.extname(source) + createHash('sha256').update(item.bytes).digest('hex');
      if (identical.has(key)) {
        identical.get(key).alias = true;
        items.set(source, identical.get(key));
        continue;
      }
      identical.set(key, item);
    }
    physical.set(item.name, item);
  }
  const dependencies = new Map();
  const edges = new Map();
  function connect(graph, a, b) {
    if (!graph.has(a)) graph.set(a, new Set());
    graph.get(a).add(b);
  }
  for (const [source, name, model] of links) {
    const parent = items.get(source),
      child = items.get(name);
    if (!child) throw Error('Missing WeChat dependency: ' + name);
    child.child = true;
    connect(dependencies, parent, child);
    if (model) {
      if (child.name !== name) throw Error('Model dependency requires its original format: ' + name);
      connect(edges, parent, child);
      connect(edges, child, parent);
      connect(dependencies, child, parent);
    }
  }
  for (const item of edges.keys()) {
    if (item.family) continue;
    const family = Symbol();
    const group = new Set([item]);
    for (const node of group) {
      node.family = family;
      for (const neighbor of edges.get(node)) group.add(neighbor);
    }
  }
  const slotNames = new Map(refs.filter(r => r.object === slotMap).map(r => [r.key, r.name]));
  const pinned = refs.filter(r => r.key === 'imageUrl').map(r => r.name);
  assignWechatStages(loading, items, slotNames, pinned, dependencies);
  const byStage = new Map([['startup', []]]);
  for (const item of physical.values()) {
    if (!byStage.has(item.stage)) byStage.set(item.stage, []);
    byStage.get(item.stage).push(item);
  }
  const parts = [];
  for (const [stage, records] of byStage) parts.push(...partition(records, stage, parts.length));

  const assetPaths = Object.create(null);
  for (const [source, item] of items) {
    if (item.path !== firstRoot + source) assetPaths[source] = item.path;
  }
  for (const { object, key, name } of refs) {
    object[key] = items.get(name)?.path ?? firstRoot + name;
  }
  for (const item of physical.values()) {
    files[item.path] = item.doc ? strToU8(JSON.stringify(item.doc)) : item.bytes;
  }
  const subpackages = parts.map(({ name, root }) => ({ name, root }));
  for (const { root } of parts) files[root + 'game.js'] = strToU8('// Wing game resources.\n');

  // The SDK loads standalone textures. Keep the legacy optional atlas on small builds only.
  let spriteCount = 0;
  let atlas = null;
  if (parts.length === 1 && parts[0].bytes <= target) {
    const sprites = [];
    for (const { name, bytes } of physical.values()) {
      if (!/\.png$/i.test(name)) continue;
      const size = pictureSize(bytes);
      if (size?.width <= 512 && size.height <= 512) {
        try {
          sprites.push({ key: name.replace(/(?:\.baked)?\.png$/i, ''), ...decodePngToRgba(bytes) });
        } catch {
          // The host can still load a PNG outside the optional atlas decoder's subset.
        }
      }
    }
    const packed = packRgbaSpritesToAtlas(sprites);
    if (parts[0].bytes + packed.pngBuffer.length <= target) {
      files[firstRoot + 'atlas-0.png'] = packed.pngBuffer;
      files[firstRoot + 'atlas-0.json'] = strToU8(JSON.stringify(packed.atlasJson));
      atlas = 'atlas-0.png';
      spriteCount = sprites.length;
    }
  }
  const delivery = {
    version: 1,
    parts: parts.map(({ name, stage, root }) => ({ name, stage, root })),
    cdnBaseUrl: loading.config.cdnBaseUrl
  };
  files['wing-loading.json'] = strToU8(JSON.stringify(delivery));
  return {
    slotMap,
    assetPaths,
    subpackages,
    atlas,
    spriteCount,
    parts: parts.map(({ name, stage, root }) => ({ name, stage, root }))
  };
}
