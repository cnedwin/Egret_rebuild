// SPDX-License-Identifier: Apache-2.0
import { parentPort, workerData } from 'node:worker_threads';
import * as silhouette from './bones-silhouette.mjs';
import { artworkPath } from './bones-artwork.mjs';
import { prepareNativeCharacter } from './bones-character.mjs';
import { widthProbes } from './motionforge/lib/forearm.mjs';
import { separateParts } from './motionforge/lib/parts.mjs';
import { decodePng, encodePng } from './motionforge/lib/png.mjs';
import { alphaBBox, thumbnail, createRaster, alphaComposite, resize } from './motionforge/lib/raster.mjs';
import { ATLAS_LIMIT, BORDER } from './motionforge/lib/rig.mjs';

function requireInput(ok, message = '请检查分层清单、切图计划和动作文件。') {
  if (!ok) throw new Error(message);
}

const reserved = name => name === 'prototype' || Object.hasOwn(Object.prototype, name);
function parse(bytes) {
  requireInput(bytes.length <= 2 * 1024 * 1024, '单个分层描述文件最大 2 MiB。');
  const json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  function validate(value, depth) {
    requireInput(depth <= 32);
    if (typeof value === 'number') requireInput(Number.isFinite(value) && Math.abs(value) <= 1e6);
    if (value && typeof value === 'object')
      for (const [key, v] of Object.entries(value)) {
        requireInput(!reserved(key));
        if (key === 'name') requireInput(typeof v === 'string' && v.trim() && v.length <= 80 && !reserved(v));
        if (key === 'pixels' || key === 'close') requireInput(Number.isInteger(v) && v >= 0 && v <= 128);
        validate(v, depth + 1);
      }
  }
  validate(json, 0);
  requireInput(json && typeof json === 'object' && !Array.isArray(json));
  return json;
}

function decodeInput(input, single) {
  const files = new Map();
  let pixels = 0;
  for (const [file, bytes] of input) {
    if (/\.json$/i.test(file)) {
      files.set(file, parse(bytes));
      continue;
    }
    requireInput(bytes.length >= 33, 'PNG 文件不完整。');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16),
      height = view.getUint32(20);
    pixels += width * height;
    // It is made to fit 2048 a side before it is cut (`ATLAS_LIMIT`), so more pixels than the engine once took would show
    // nothing more.
    if (single)
      requireInput(
        bytes.length <= 12 * 1024 * 1024 && pixels <= 2048 * 2048,
        '单张透明 PNG 不能超过 12 MiB 或 4194304 像素。'
      );
    requireInput(
      width <= 4096 && height <= 4096 && pixels <= 16 * 1024 * 1024,
      '图层边长不能超过 4096，所有图片合计最多 1600 万像素。'
    );
    files.set(file, decodePng(bytes));
  }
  return files;
}

// An overlap centroid can sit in air between a joint and a stray accessory.
// Keep authored and visible pivots. For a gap, a two-pass Manhattan distance
// transform locates the thickest shared contact, breaking ties near the centroid.
function refineContacts(parts, originals, images) {
  const corrections = [];
  const byName = new Map(parts.map(part => [part.name, part]));
  let depth = new Uint16Array(0);
  for (const [index, part] of parts.entries()) {
    if (originals[index].pivot || part.pivotSource !== 'alpha-overlap') continue;
    const parent = byName.get(part.parent);
    const a = images.get(part.file).data,
      b = images.get(parent.file).data;
    const shared = (x, y) =>
      a[4 * ((y - part.top) * part.width + x - part.left) + 3] >= 128 &&
      b[4 * ((y - parent.top) * parent.width + x - parent.left) + 3] >= 128;
    const [cx, cy] = part.pivot;
    if (shared(Math.floor(cx), Math.floor(cy))) continue;
    const left = Math.max(part.left, parent.left),
      top = Math.max(part.top, parent.top);
    const right = Math.min(part.left + part.width, parent.left + parent.width);
    const bottom = Math.min(part.top + part.height, parent.top + parent.height);
    const stride = right - left + 2,
      size = stride * (bottom - top + 2);
    if (depth.length < size) depth = new Uint16Array(size);
    else depth.fill(0, 0, size);
    for (let y = top; y < bottom; y++) {
      let i = (y - top + 1) * stride + 1;
      for (let x = left; x < right; x++, i++) {
        if (shared(x, y)) depth[i] = 1 + Math.min(depth[i - 1], depth[i - stride]);
      }
    }
    let best = 0,
      nearest = Infinity,
      pivot;
    for (let y = bottom - 1; y >= top; y--) {
      let i = (y - top + 2) * stride - 2;
      for (let x = right - 1; x >= left; x--, i--) {
        if (!depth[i]) continue;
        depth[i] = Math.min(depth[i], 1 + depth[i + 1], 1 + depth[i + stride]);
        if (depth[i] < best) continue;
        const distance = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2;
        if (depth[i] > best || distance < nearest) {
          best = depth[i];
          nearest = distance;
          pivot = [x + 0.5, y + 0.5];
        }
      }
    }
    requireInput(pivot, '找不到可见的关节重叠区，请为图层指定 pivot。');
    corrections.push({ name: part.name, reason: 'overlap-gap', from: part.pivot, to: pivot });
    part.pivot = pivot;
  }
  return corrections;
}

// New vector designs have individual PNG layers but no original illustration.
// Reconstruct once in straight RGBA in this bounded worker. Imported artwork
// still has to match its own original byte-for-byte at every visible pixel.
function composeDesign(files) {
  const key = 'parts/rig-design.json';
  const plan = files.get(key);
  if (!plan) return;
  const { width, height, parts } = plan;
  requireInput(
    Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0 && width <= 1280 && height <= 1024
  );
  requireInput(Array.isArray(parts) && parts.length >= 2 && parts.length <= 64);
  requireInput(files.size === parts.length + 2 && files.has('motion-brief.json'));
  const source = createRaster(width, height);
  for (const [index, part] of parts.entries()) {
    const { file, left, top } = part;
    requireInput(file === 'layer-' + index + '.png' && Number.isInteger(left) && Number.isInteger(top));
    const image = files.get('parts/' + file);
    requireInput(image && image.width === part.width && image.height === part.height);
    requireInput(left >= 0 && top >= 0 && left + image.width <= width && top + image.height <= height);
    alphaComposite(source, image, left, top);
  }
  files.delete(key);
  files.set('parts/manifest.json', plan);
  files.set('source/character.png', source);
}

function readArtwork(input, preview) {
  const single =
    input.has('source/character.png') && (input.size === 1 || (input.size === 2 && input.has('joints.json')));
  requireInput(!input.has('joints.json') || single, '关节点校正只能用于单张透明 PNG。');
  const layersOnly = preview === 'layers';
  requireInput(!preview || (single && input.size === (layersOnly ? 2 : 1)), '请选择单张透明 PNG。');
  const files = decodeInput(input, single);
  if (!preview && !single) composeDesign(files);
  const get = (name, suffix) => {
    requireInput(artworkPath(name).toLowerCase().endsWith(suffix) && files.has(name), '分层目录缺少文件：' + name);
    return files.get(name);
  };
  const job = files.get('job.json') ?? {};
  requireInput(
    (job.version === undefined || job.version === 2) && !(job.partsManifest && job.cutPlan),
    '请选择单个 MotionForge v2 项目。'
  );
  const fields = [
    'version',
    'name',
    'art',
    'partsManifest',
    'cutPlan',
    'motion',
    'idle',
    'scale',
    'spine',
    'forearmWidthChecks'
  ];
  requireInput(
    Object.keys(job).every(key => fields.includes(key)),
    'job.json 含暂不支持的字段。'
  );
  for (const ref of ['art', 'partsManifest', 'cutPlan', 'motion']) if (Object.hasOwn(job, ref)) artworkPath(job[ref]);
  const source = get(job.art ?? 'source/character.png', '.png');
  const box = alphaBBox(source);
  requireInput(box, '角色原画没有可见像素。');
  if (preview === true) return silhouette.estimateSilhouette(source);
  const auto = single ? silhouette.silhouettePlan(source, files.get('joints.json'), workerData.options.actions) : null;
  const file =
    job.partsManifest ?? job.cutPlan ?? (files.has('parts/manifest.json') ? 'parts/manifest.json' : 'cut-plan.json');
  const layers = auto?.plan ?? get(file, '.json');
  const cutting = job.cutPlan !== undefined || (job.partsManifest === undefined && file === 'cut-plan.json');
  const prefix = file.slice(0, file.lastIndexOf('/') + 1);
  requireInput(
    Array.isArray(layers.parts) && layers.parts.length && layers.parts.length <= 96,
    '请提供 1 到 96 个图层。'
  );
  const layerCount = layers.parts.reduce((n, part) => n + 1 + Object.keys(part.variants ?? {}).length, 0);
  requireInput(layerCount <= 96, '切图和变体合计最多 96 层。');
  if (cutting)
    requireInput(source.width * source.height * layers.parts.length <= 64 * 1024 * 1024, '原画较大，请减少切图数量。');
  else
    for (const part of layers.parts) {
      requireInput(
        [part.left, part.top, part.width, part.height].every(Number.isInteger) &&
          part.left >= 0 &&
          part.top >= 0 &&
          part.width > 0 &&
          part.height > 0 &&
          part.left + part.width <= source.width &&
          part.top + part.height <= source.height
      );
    }
  const { manifest, images } = separateParts(source, cutting ? { cutPlan: layers } : { manifest: layers }, name =>
    auto && name === 'ground.png'
      ? auto.groundPatch
      : (auto?.patches.get(name) ?? get(prefix + artworkPath(name), '.png'))
  );
  const parts = manifest.parts;
  if (layersOnly) {
    // separateParts has already checked exact visible reconstruction. The
    // thumbnails show the actual underlaps, not just the proposed polygons.
    const { repairedPixels, overlapPixels, joints } = auto.report(images);
    if (workerData.options.review) {
      const guides = files.get('joints.json')?.guides;
      requireInput(guides, '请先确认手臂分界线。');
      // Flatten fresh pixels only. Never forward the uploaded bytes or PNG metadata.
      const page = createRaster(1000, 720);
      for (let i = 0; i < page.data.length; i += 4) {
        page.data[i] = 28;
        page.data[i + 1] = 37;
        page.data[i + 2] = 50;
        page.data[i + 3] = 255;
      }
      function place(image, cx, span) {
        const scale = Math.min(span / image.width, 680 / image.height);
        const w = Math.max(1, Math.round(image.width * scale)),
          h = Math.max(1, Math.round(image.height * scale));
        const x = Math.round(cx - w / 2),
          y = Math.round(360 - h / 2);
        alphaComposite(page, resize(image, w, h), x, y);
        return { x, y, w, h };
      }
      const sourceRect = place(source, 250, 476);
      for (const [i, name] of ['arm_back', 'torso', 'arm_front'].entries()) {
        place(images.get(parts.find(p => p.name === name).file), 582 + 166 * i, 154);
      }
      return {
        rgba: page.data,
        png: Buffer.from(encodePng(page)).toString('base64'),
        sourceRect,
        width: source.width,
        height: source.height,
        guides,
        joints
      };
    }
    const layers = parts.map(({ name, file, width, height }) => ({
      name,
      width,
      height,
      png: Buffer.from(encodePng(thumbnail(images.get(file), 256))).toString('base64')
    }));
    return { layers, repairedPixels, overlapPixels };
  }
  let vertices = 0;
  for (const part of parts) {
    const grid = part.mesh_joint?.grid;
    if (grid !== undefined) {
      requireInput(Number.isInteger(grid) && grid > 0);
      vertices +=
        (Math.ceil(part.width / grid) + 2) *
        (Math.ceil(part.height / grid) + 2) *
        (1 + Object.keys(part.variants ?? {}).length);
    }
  }
  requireInput(vertices <= 65535, '关节网格过密，请增大 grid。');
  const brief = auto?.brief ?? (job.motion !== undefined ? get(job.motion, '.json') : files.get('motion-brief.json'));
  requireInput(
    !files.has('motion-plan.json') && !brief?.animations && !brief?.headYaw,
    '分层导入只支持 motion-brief.json 关键姿态。'
  );
  if (brief) {
    requireInput(Array.isArray(brief.clips) && brief.clips.length <= 64);
    for (const clip of brief.clips) requireInput((clip.duration ?? 1) <= 60 && (clip.keys?.length ?? 0) <= 1024);
  }
  const scale = job.scale ?? Math.min(1, (ATLAS_LIMIT - 2 * BORDER) / Math.max(source.width, source.height));
  requireInput(
    Number.isFinite(scale) && scale > 0 && Math.max(source.width, source.height) * scale <= ATLAS_LIMIT,
    '请减小图集缩放比例。'
  );
  // Reused files and scaling can produce far more atlas texels than the input PNGs contained.
  let texels = 0;
  for (const part of parts) {
    for (const variant of [part, ...Object.values(part.variants ?? {})]) {
      const width = variant.width ?? part.width,
        height = variant.height ?? part.height;
      texels += Math.ceil(width * scale) * Math.ceil(height * scale);
    }
  }
  requireInput(texels <= 16 * 1024 * 1024, '图集过大，请减小缩放比例或减少变体。');
  const pivotCorrections = cutting ? [] : refineContacts(parts, layers.parts, images);
  const bones = new Set(parts.flatMap(part => [part.name, part.mesh_joint?.name]));
  const roles = {};
  const aliases = {
    body: 'torso',
    head: 'head',
    arm: 'arm_front',
    wrist: 'front_hand',
    back_arm: 'arm_back',
    back_leg: 'leg_back',
    front_leg: 'leg_front',
    cape: 'cape',
    item: 'held'
  };
  for (const [role, alias] of Object.entries(aliases)) {
    if (bones.has(role)) roles[role] = role;
    else if (bones.has(alias)) roles[role] = alias;
  }
  roles.body ??= parts.find(part => !part.parent)?.name;
  requireInput(roles.body, '请指定根图层。');
  Object.assign(roles, brief?.roles);
  const arm = parts.find(part => part.name === roles.arm);
  const settings =
    job.forearmWidthChecks ??
    parts.filter(part => part.role === 'forearm').map(part => ({ part: part.name, maxRelativeChange: 0.08 }));
  return {
    manifest,
    images,
    source,
    roles,
    scale,
    idle: job.idle ?? 'idle',
    height: box[3] - box[1],
    facing: arm?.mesh_joint && arm.mesh_joint.pivot[0] < arm.pivot[0] ? -1 : 1,
    brief: brief?.clips?.length ? { ...brief, roles } : undefined,
    widthChecks: widthProbes(parts, name => images.get(name), settings),
    report: auto
      ? auto.report(images)
      : {
          input: cutting ? 'cut-plan' : 'layers',
          layers: parts.length,
          estimatedPivots: parts
            .filter((p, i) => !layers.parts[i]?.pivot && p.pivotSource === 'alpha-overlap')
            .map(p => p.name),
          ...(pivotCorrections.length ? { pivotCorrections } : {})
        }
  };
}

// Loading this module outside the worker is harmless for tooling that enumerates the server.
if (parentPort && workerData?.input instanceof Map)
  try {
    const preview = workerData.preview;
    const artwork = readArtwork(workerData.input, preview);
    const bundle = preview ? artwork : await prepareNativeCharacter(workerData.options, artwork);
    parentPort.postMessage({ bundle });
  } catch (error) {
    parentPort.postMessage({ error: '原画处理失败。' + String(error.message).slice(0, 300) });
  }
