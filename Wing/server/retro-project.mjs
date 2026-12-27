// SPDX-License-Identifier: Apache-2.0
// Only first-party rigs are writable. Legacy exports remain available for playback.
import { createBonesRig } from './motionforge/lib/pose.mjs';
import { adaptRetarget, planRetarget } from './retro-retarget.mjs';
import { generateAgentBonesCharacter, retargetBonesAnimation } from './bones-character.mjs';
import { generateArtworkCharacter } from './bones-artwork.mjs';
import { readBonesZip, writeBonesZip } from './retro-bones-export.mjs';
import { importDragonBones } from './dragonbones-import.mjs';
import { decodePng } from './motionforge/lib/png.mjs';
import { editRig } from './retro-rig-edit.mjs';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parseSpineAtlasText } from './asset-pipeline.mjs';
import { normalizeSlot, publicModule, validSegment } from './play-preview.mjs';
import { EGRET7_WING_DTS, projectIs3d, validateTypeScriptSyntax } from './ts-modular.mjs';
import { projectKey } from './workspace-manager.mjs';
import { commitProjectSync, projectBytes, projectJson, readProject } from './project/commit.mjs';

export class RetroError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const invalid = message => {
  throw new RetroError(400, 'RETRO_INVALID', message);
};
const stale = () => {
  throw new RetroError(409, 'RIG_CONFLICT', '骨骼或槽位已更改，请重新载入再编辑。');
};
const record = value => !!value && typeof value === 'object' && !Array.isArray(value);
const portable = (value, depth = 0) => {
  if (typeof value === 'number')
    return Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value));
  if (!value || typeof value !== 'object') return true;
  return depth < 64 && !Object.hasOwn(value, '__proto__') && Object.values(value).every(v => portable(v, depth + 1));
};

const MiB = 1024 * 1024;
function readBytes(dir, relative, limit, optional = false) {
  const root = fs.realpathSync.native(dir);
  const file = path.join(root, relative);
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat && optional) return null;
  if (!stat?.isFile() || stat.nlink !== 1 || fs.realpathSync.native(file) !== file)
    invalid('只能读取本工程内的普通文件，请检查资源路径和链接。');
  if (stat.size > limit) invalid('文件过大，无法在复古编辑器中载入。');
  return fs.readFileSync(file);
}

function parse(bytes) {
  let data;
  try {
    data = JSON.parse(bytes.toString('utf8'));
  } catch {
    invalid('工程文件不是有效的 JSON。');
  }
  if (!record(data) || !portable(data)) invalid('工程文件格式错误或包含无法安全保存的数值。');
  return data;
}

function checkRange(entry, key, min, max, label) {
  const value = entry[key];
  if (Object.hasOwn(entry, key) && (!Number.isFinite(value) || value < min || value > max))
    invalid(`${label}需要在 ${min} 到 ${max} 之间。`);
}

function checkStyles(entry) {
  if (!record(entry)) invalid('请检查组件数据。');
  for (const key of ['x', 'y', 'width', 'height', 'scale', 'scaleX', 'scaleY', 'fontSize']) {
    if (!Object.hasOwn(entry, key)) continue;
    if (!Number.isFinite(entry[key]) || (key !== 'x' && key !== 'y' && entry[key] <= 0))
      invalid('请检查组件的位置、尺寸、字号和缩放。');
  }
  if (entry.radius !== undefined && (!Number.isFinite(entry.radius) || entry.radius < 0 || entry.radius > 64))
    invalid('圆角需要在 0 到 64 之间。');
  if (entry.fontSize > 256) invalid('字号不能大于 256。');
  checkRange(entry, 'strokeWidth', 0, 16, '描边宽度');
  checkRange(entry, 'shadowBlur', 0, 64, '阴影模糊半径');
  checkRange(entry, 'shadowX', -128, 128, '阴影水平偏移');
  checkRange(entry, 'shadowY', -128, 128, '阴影垂直偏移');
  for (const key of ['color', 'backgroundColor', 'accentColor', 'strokeColor', 'shadowColor']) {
    if (Object.hasOwn(entry, key) && (typeof entry[key] !== 'string' || !/^#[a-f\d]{6}$/i.test(entry[key])))
      invalid('颜色必须使用 #RRGGBB 格式。');
  }
  for (const key of ['text', 'bodyText', 'buttonText', 'action']) {
    if (Object.hasOwn(entry, key) && typeof entry[key] !== 'string') invalid('组件文字和操作必须为字符串。');
  }
  if (Object.hasOwn(entry, 'initialHidden') && typeof entry.initialHidden !== 'boolean')
    invalid('请检查组件初始显示状态。');
  if (Object.hasOwn(entry, 'signature') && (typeof entry.signature !== 'string' || entry.signature.length > 300))
    invalid('请检查组件标识。');
}

function checkWidgetOptions(widget) {
  for (const key of ['cacheAsBitmap', 'pixelHit', 'observeDisplay', 'renderTexture']) {
    if (Object.hasOwn(widget, key) && typeof widget[key] !== 'boolean') invalid('请检查控件显示选项。');
  }
  if (Object.hasOwn(widget, 'zIndex') && (!Number.isInteger(widget.zIndex) || Math.abs(widget.zIndex) > 99999))
    invalid('显示深度需要是 -99999 到 99999 之间的整数。');
  if (widget.kind === 'scroll' || widget.kind === 'list') checkRange(widget, 'scrollY', 0, 100000, '滚动偏移');
  if (widget.kind === 'scroll') checkRange(widget, 'contentHeight', 1, 100000, '内容高度');
  if (widget.kind === 'list') {
    checkRange(widget, 'rowHeight', 12, 256, '行高');
    if (
      Object.hasOwn(widget, 'items') &&
      (!Array.isArray(widget.items) ||
        widget.items.length > 200 ||
        widget.items.some(item => typeof item !== 'string' || item.length > 120 || /[\r\n]/.test(item)))
    )
      invalid('列表最多 200 行，每行最多 120 个字符。');
    if (widget.action && !['none', 'emit-event'].includes(widget.action)) invalid('列表点击仅支持发送 UI 事件。');
  }
}

function checkWidgetParent(widget, byId) {
  if (widget.parentId === undefined) return;
  if (widget.kind === 'popup-panel') invalid('弹窗只能放在根层。');
  if (widget.anchor !== undefined && widget.anchor !== 'free') invalid('容器内的控件只能使用自由定位。');
  const scene = widget.sceneId ?? null;
  if (scene !== null && (typeof scene !== 'string' || !scene.trim())) invalid('请检查控件所属场景。');
  // Resolve after indexing all widgets. The depth bound also stops cycles in malformed documents.
  let current = widget;
  for (let depth = 1; current.parentId !== undefined; depth++) {
    const parent = byId.get(current.parentId);
    if (!parent || !['skin', 'panel', 'scroll'].includes(parent.kind)) invalid('请选择有效的父容器。');
    if ((parent.sceneId ?? null) !== scene) invalid('控件与父容器必须属于同一场景。');
    if (parent === widget || depth >= 8) invalid('控件不能循环嵌套，层级最多为 8 层。');
    current = parent;
  }
}

export function prepareLayout(dir, body) {
  const layout = body?.layout;
  if (!record(layout) || !portable(layout)) invalid('请提交有效的界面布局。');
  const bytes = readBytes(dir, 'layout.json', 25 * MiB, true);
  const base = bytes ? parse(bytes) : { overrides: {}, props: [] };
  // Keep the stage's existing full-replacement API. The visual editor additionally
  // submits its starting point and leaves unrelated fields intact.
  if (!Object.hasOwn(body, 'baseLayout')) {
    return {
      ...base,
      overrides: layout.overrides || {},
      props: Array.isArray(layout.props) ? layout.props : [],
      uiWidgets: Array.isArray(layout.uiWidgets) ? layout.uiWidgets : []
    };
  }
  if (!record(body.baseLayout) || !portable(body.baseLayout)) invalid('请提交原始布局。');
  if (!isDeepStrictEqual(base, body.baseLayout))
    throw new RetroError(409, 'LAYOUT_CONFLICT', '布局已在其他地方更改，请重新载入再编辑。');
  const { overrides = {}, props = [], uiWidgets = [] } = { ...base, ...layout };
  if (!record(overrides) || !Array.isArray(props) || !Array.isArray(uiWidgets))
    invalid('请检查布局中的组件和场景元素。');
  for (const value of Object.values(overrides)) checkStyles(value);
  const byId = new Map();
  for (const widget of uiWidgets) {
    checkStyles(widget);
    if (
      typeof widget.id !== 'string' ||
      !widget.id.trim() ||
      byId.has(widget.id) ||
      typeof widget.kind !== 'string' ||
      !widget.kind.trim()
    )
      invalid('界面组件需要类型和唯一标识。');
    for (const key of ['popupId', 'dataKey', 'eventName', 'sceneTarget']) {
      const value = widget[key];
      if (
        value != null &&
        (typeof value !== 'string' || value.length > 300 || ['__proto__', 'prototype', 'constructor'].includes(value))
      )
        invalid('控件绑定无效。');
    }
    if (widget.dataSource && !['save', 'state', 'tuning'].includes(widget.dataSource)) invalid('请检查数据源。');
    checkWidgetOptions(widget);
    byId.set(widget.id, widget);
  }
  for (const widget of uiWidgets) {
    checkWidgetParent(widget, byId);
    const popup = byId.get(widget.popupId);
    if (widget.popupId && (popup?.kind !== 'popup-panel' || (popup.sceneId && popup.sceneId !== widget.sceneId)))
      invalid('目标弹窗已移除或不在当前场景，请重新选择。');
    if (widget.action === 'goto-scene' && !widget.sceneTarget?.trim()) invalid('请选择目标场景。');
    if (widget.action === 'emit-event' && !widget.eventName?.trim()) invalid('请填写事件名称。');
  }
  return { ...base, overrides, props, uiWidgets };
}

function slotsOf(dir) {
  const bytes = readBytes(dir, 'slots.json', 8 * MiB, true);
  if (!bytes) return { slots: [] };
  const data = parse(bytes);
  if (!Array.isArray(data.slots) || !data.slots.every(record)) invalid('请检查 slots.json 中的槽位列表。');
  return data;
}

function slotOf(data, id) {
  if (!validSegment(id)) invalid('请选择骨骼槽位。');
  const matches = data.slots.filter(slot => slot?.id === id);
  if (matches.length !== 1 || normalizeSlot(matches[0]).kind !== 'spine2d') invalid('请选择工程中的二维骨骼槽位。');
  return matches[0];
}

// Copies can still refer to their template's URL. Like the stage, resolve all of
// their assets locally, never by following the old project or fetching a URL.
function rigFor(project, slot, includePages = true) {
  const { dir, id } = project;
  const fork = parse(readBytes(dir, 'wing.project.json', 4 * MiB)).forkedFrom;
  const hash = createHash('sha256').update(JSON.stringify(slot));
  function asset(url, ext, limit) {
    const ref = typeof url === 'string' && /^\/games-live\/([^/]+)\/(assets\/.+)$/.exec(url);
    if (
      !ref ||
      (!fork && ref[1] !== id && ref[1] !== encodeURIComponent(id)) ||
      !ref[2].split('/').every(validSegment) ||
      !ref[2].endsWith(ext)
    )
      invalid('请选择含本地骨骼文件、图集和 PNG 贴图的槽位。');
    const relative = ref[2];
    const bytes = readBytes(dir, relative, limit);
    hash.update(JSON.stringify([relative, bytes.length])).update(bytes);
    return { relative, bytes };
  }
  const native = typeof slot.url === 'string' && slot.url.endsWith('.bones.json');
  const { relative, bytes } = asset(slot.url, native ? '.bones.json' : '.spine.json', 8 * MiB);
  const document = parse(bytes);
  const meta = native ? document._wingBonesMeta : document._wingSpineMeta;
  if (
    (native ? document.format !== 'egret.bones/1' : !/^4\.3\./.test(document.skeleton?.spine)) ||
    !Array.isArray(document.bones) ||
    !record(document.animations) ||
    !record(meta)
  )
    invalid('请选择白鹭龙骨角色或只读的 Spine 4.3 角色。');
  const atlasText = asset(meta.atlasUrl, '.atlas', MiB).bytes.toString('utf8');
  const rig = native ? validateBones(document, atlasText) : null;
  const names = rig ? rig.pages.map(p => p.name) : parseSpineAtlasText(atlasText).pages;
  if (!names.length || names.length > 32 || new Set(names).size !== names.length)
    invalid('图集需包含 1 到 32 张名称唯一的贴图。');
  const pages = Object.create(null);
  let remaining = 16 * MiB;
  let pixels = 32 * 1024 * 1024;
  for (const name of names) {
    const url = meta.pageUrls?.[name] ?? (names.length === 1 && meta.textureUrl);
    const png = asset(url, '.png', remaining).bytes;
    if (
      png.length < 33 ||
      png.readUInt32BE(0) !== 0x89504e47 ||
      png.readUInt32BE(4) !== 0x0d0a1a0a ||
      png.readUInt32BE(8) !== 13 ||
      png.toString('ascii', 12, 16) !== 'IHDR'
    )
      invalid('图集贴图必须是 PNG。');
    const page = rig?.pages.find(p => p.name === name);
    if (page && (page.width !== png.readUInt32BE(16) || page.height !== png.readUInt32BE(20)))
      invalid('图集尺寸与贴图不符。');
    const area = png.readUInt32BE(16) * png.readUInt32BE(20);
    if (!area || area > pixels) invalid('图集贴图尺寸超出预览范围。');
    pixels -= area;
    remaining -= png.length;
    if (includePages) pages[name] = 'data:image/png;base64,' + png.toString('base64');
  }
  const result = {
    projectId: id,
    slotId: slot.id,
    document,
    atlasText,
    ...(includePages ? { pages } : { validatedRig: rig }),
    version: hash.digest('hex')
  };
  return { relative, result };
}

export function readRetroRig(project, slotId) {
  return readProject(project.dir, () => rigFor(project, slotOf(slotsOf(project.dir), slotId)).result);
}

// Motion tools need identical asset validation and versioning, but no encoded textures.
// Keep the evaluated rig local to the server and reuse it for brief character cards.
export function readRetroMotionSource(project, slotId) {
  return rigFor(project, slotOf(slotsOf(project.dir), slotId), false).result;
}

export function exportBonesZip(project, slotId, version) {
  if (!/^[0-9a-f]{64}$/.test(version)) invalid('请提供已保存的骨骼版本。');
  const saved = readRetroRig(project, slotId);
  if (saved.version !== version) stale();
  if (saved.document.format !== 'egret.bones/1' || saved.document.skeleton?.spine || !saved.document._wingBonesMeta)
    invalid('独立角色包仅支持白鹭龙骨。');
  try {
    return writeBonesZip(saved);
  } catch (error) {
    invalid(error.message);
  }
}

const channels = new Set(['rotate', 'translatex', 'translatey', 'scalex', 'scaley']);
const bounded = (value, limit) => Number.isFinite(value) && Math.abs(value) <= limit;
function checkKeys(keys, channel) {
  if (!Array.isArray(keys) || !keys.length || keys.length > 10000) invalid('请检查轨道的关键帧数量。');
  const limit = channel.startsWith('scale') ? 100 : 100000;
  let last = -1;
  for (const [i, key] of keys.entries()) {
    if (!record(key) || Object.keys(key).some(k => !['time', 'value', 'curve'].includes(k)))
      invalid('关键帧格式错误。');
    const { time = 0, value = 0, curve } = key;
    if (!bounded(time, 3600) || time < 0 || time <= last || !bounded(value, limit))
      invalid('关键帧时间必须递增，且时间和值均须在范围内。');
    last = time;
    if (curve === undefined || curve === 'stepped') continue;
    const end = keys[i + 1]?.time;
    if (
      !Array.isArray(curve) ||
      curve.length !== 4 ||
      !Number.isFinite(end) ||
      !curve.every((v, j) => (j % 2 ? bounded(v, limit) : Number.isFinite(v) && v >= time && v <= end))
    )
      invalid('请检查关键帧之间的贝塞尔曲线。');
  }
}

// Non-bone timelines (events, slots, draw order, etc.) and unsupported bone
// channels must survive a round trip unchanged. Deleting a track deletes its key.
function applyAnimations(doc, animations) {
  const bad = () => invalid('只能编辑原有动作和骨骼的旋转、平移、缩放轨道。');
  if (
    !record(animations) ||
    !portable(animations) ||
    !isDeepStrictEqual(Object.keys(animations).sort(), Object.keys(doc.animations).sort())
  )
    bad();
  const names = new Set(doc.bones.map(bone => bone?.name));
  for (const [name, old] of Object.entries(doc.animations)) {
    const next = animations[name];
    if (!record(old) || !record(next)) bad();
    const { bones: before = {}, ...rest } = old;
    const { bones: after = {}, ...other } = next;
    if (!record(before) || !record(after) || !isDeepStrictEqual(rest, other)) bad();
    for (const bone of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const a = Object.hasOwn(before, bone) ? before[bone] : {};
      const b = Object.hasOwn(after, bone) ? after[bone] : {};
      if (!names.has(bone) || !record(a) || !record(b)) bad();
      if (isDeepStrictEqual(a, b)) continue;
      const tracks = { ...a };
      for (const channel of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (isDeepStrictEqual(a[channel], b[channel])) continue;
        if (
          !channels.has(channel) ||
          (channel.startsWith('translate') && a.translate) ||
          (channel.startsWith('scale') && a.scale)
        )
          bad();
        if (Object.hasOwn(b, channel)) {
          checkKeys(b[channel], channel);
          tracks[channel] = b[channel];
        } else delete tracks[channel];
      }
      // Patch the disk document to preserve clip order and every other timeline.
      old.bones ??= {};
      if (Object.keys(tracks).length) old.bones[bone] = tracks;
      else delete old.bones[bone];
    }
  }
}

function checkAssets(dir) {
  const assets = path.join(dir, 'assets');
  const stat = fs.lstatSync(assets, { throwIfNoEntry: false });
  if (stat && !stat.isDirectory()) invalid('请检查项目的 assets 目录。');
  return assets;
}

function validateBones(document, atlasText) {
  try {
    return createBonesRig(document, atlasText);
  } catch (error) {
    invalid(error.message);
  }
}

// Parse uploaded bytes only. A file name inside the legacy export is never a path to read.
function importLegacy(input, scratch) {
  if (
    !record(input) ||
    !portable(input) ||
    !record(input.skeleton) ||
    !record(input.atlas) ||
    Buffer.byteLength(JSON.stringify(input.skeleton)) > 4 * MiB ||
    Buffer.byteLength(JSON.stringify(input.atlas)) > MiB ||
    typeof input.png !== 'string' ||
    input.png.length > 16 * MiB + 22 ||
    !/^data:image\/png;base64,[a-zA-Z0-9+/]+={0,2}$/.test(input.png)
  )
    invalid('请提供龙骨 5.x 的骨架 JSON、图集 JSON 和一张 PNG。');
  const png = Buffer.from(input.png.slice(22), 'base64');
  const stem = 'dragon-' + randomUUID(),
    page = stem + '.png';
  let imported;
  try {
    if (png.length < 33 || png.readUInt32BE(16) * png.readUInt32BE(20) > 16 * 1024 * 1024) invalid('图片过大。');
    const image = decodePng(png);
    if (image.width !== input.atlas.width || image.height !== input.atlas.height) invalid('图集和 PNG 尺寸不一致。');
    imported = importDragonBones(input.skeleton, input.atlas, { page });
  } catch (error) {
    invalid(error.message);
  }
  const { document, atlasText } = imported;
  const dir = path.join(scratch, 'assets'),
    base = '/games-live/retro-base/assets/' + stem,
    previewUrl = base + '.png';
  document._wingBonesMeta = {
    generator: 'dragonbones',
    atlasUrl: base + '.atlas',
    pageUrls: { [page]: previewUrl },
    textureUrl: previewUrl,
    previewUrl
  };
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, page), png);
  fs.writeFileSync(path.join(dir, stem + '.atlas'), atlasText);
  fs.writeFileSync(path.join(dir, stem + '.bones.json'), JSON.stringify(document, null, 2) + '\n');
  return {
    url: base + '.bones.json',
    previewUrl,
    animations: Object.keys(document.animations),
    boneCount: document.bones.length,
    provider: 'DragonBones 5.x',
    runtime: 'Egret Bones 1'
  };
}

// Only the validated rig, atlas text and page bytes enter the scratch directory.
// Allocate new physical names here, keeping the original atlas lookup keys.
function importArchive(input, scratch) {
  const { document, atlasText, pages } = readBonesZip(input, parse);
  const assets = path.join(scratch, 'assets');
  const stem = 'bones-' + randomUUID();
  const base = '/games-live/retro-base/assets/' + stem;
  const pageUrls = {};
  const previewUrl = base + '-0.png';
  fs.mkdirSync(assets);
  let index = 0;
  for (const [name, data] of pages) {
    const suffix = '-' + index++ + '.png';
    fs.writeFileSync(path.join(assets, stem + suffix), data, { flag: 'wx' });
    pageUrls[name] = base + suffix;
  }
  const animations = Object.keys(document.animations);
  document._wingBonesMeta = {
    ...document._wingBonesMeta,
    generator: 'archive',
    atlasUrl: base + '.atlas',
    pageUrls,
    textureUrl: previewUrl,
    previewUrl
  };
  const text = JSON.stringify(document) + '\n';
  if (Buffer.byteLength(text) > 8 * MiB) invalid('导入后的骨架超过 8 MiB。');
  fs.writeFileSync(path.join(assets, stem + '.atlas'), atlasText, { flag: 'wx' });
  fs.writeFileSync(path.join(assets, stem + '.bones.json'), text, { flag: 'wx' });
  return {
    url: base + '.bones.json',
    previewUrl,
    animations,
    boneCount: document.bones.length,
    provider: 'Egret Bones ZIP',
    runtime: 'Egret Bones 1'
  };
}

function retarget(project, result, command) {
  if (
    !record(command) ||
    !validSegment(command.sourceSlotId) ||
    command.sourceSlotId === result.slotId ||
    typeof command.name !== 'string' ||
    !command.name.trim() ||
    command.name.length > 80 ||
    typeof command.sourceClip !== 'string' ||
    result.document.format !== 'egret.bones/1'
  )
    invalid('请选择另一位白鹭龙骨角色和有效的动作名称。');
  const source = readRetroRig(project, command.sourceSlotId);
  if (source.document.format !== 'egret.bones/1') invalid('只能重定向白鹭龙骨动作。');
  if (command.sourceVersion !== undefined && source.version !== command.sourceVersion) stale();
  if (
    !Object.hasOwn(source.document.animations, command.sourceClip) ||
    Object.keys(result.document.animations).length >= 256
  )
    invalid('请选择来源动作，目标角色最多支持 256 个动作。');
  try {
    const plan = planRetarget(source.document, result.document, command.sourceClip, command.boneMap);
    const { document } = retargetBonesAnimation({
      source: adaptRetarget(source.document, result.document, command.sourceClip, plan),
      target: result.document,
      animation: command.sourceClip,
      name: command.name,
      atlasText: result.atlasText
    });
    return {
      document,
      warnings: plan.warnings,
      command: {
        type: 'retarget',
        boneMap: plan.boneMap,
        sourceSlotId: source.slotId,
        sourceVersion: source.version,
        sourceClip: command.sourceClip,
        name: command.name
      }
    };
  } catch (error) {
    invalid(error.message);
  }
}

export function previewRetarget(project, body) {
  if (!record(body)) invalid('缺少重定向参数。');
  const result = readRetroRig(project, body.slotId);
  if (body.version !== result.version) stale();
  const { document, command, warnings } = retarget(project, result, body);
  return { command, animations: document.animations, events: document.events, warnings };
}

async function createRig(workspace, source, body, busy) {
  if (body.prompt !== undefined && (typeof body.prompt !== 'string' || body.prompt.length > 1000))
    invalid('角色描述最多 1000 字。');
  const importing = [body.bonesArchive, body.dragonBones, body.artwork].some(input => input !== undefined);
  if (body.baseRig !== undefined && (body.baseRig !== 'human' || importing)) invalid('请选择一种创建方式。');
  if (!importing && body.prompt?.trim() && body.baseRig !== 'human')
    invalid('请先确认角色结构，再创建骨架。旧版页面请刷新后重试。');
  const sourceKey = projectKey(source);
  const data = readProject(source.dir, () => slotsOf(source.dir));
  const prior = Object.hasOwn(body, 'slotId') ? slotOf(data, body.slotId) : null;
  if (
    prior &&
    (prior.url || prior.file || prior.previewUrl || prior.glbUrl || prior.taskId || prior.spineMeta || prior.bonesMeta)
  )
    throw new RetroError(409, 'SLOT_OCCUPIED', '槽位已有资源，请选择空骨骼槽位或新建。');
  const slotId = prior?.id ?? 'retro-' + randomUUID().slice(0, 8);
  checkAssets(source.dir);
  // MotionForge runs offline in a private directory. A failed build or a concurrent
  // edit must not leave a copy of a template or replace somebody else's asset.
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-retro-'));
  try {
    const options = {
      projectId: 'retro-base',
      projectDir: scratch,
      slotId,
      prompt: body.prompt?.trim() || prior?.prompt || prior?.label || '基础角色',
      byok: null
    };
    if ([body.bonesArchive, body.dragonBones, body.artwork].filter(input => input !== undefined).length > 1)
      invalid('请选择一种导入方式。');
    let rig;
    try {
      if (body.bonesArchive !== undefined) rig = importArchive(body.bonesArchive, scratch);
      else if (body.dragonBones !== undefined) rig = importLegacy(body.dragonBones, scratch);
      else if (body.artwork !== undefined) rig = await generateArtworkCharacter(options, body.artwork);
      else rig = await generateAgentBonesCharacter(options);
    } catch (error) {
      invalid(error.message);
    }
    const current = workspace.requireProject(source.id);
    if (!isDeepStrictEqual(source, current) || projectKey(current) !== sourceKey || busy()) stale();
    const target = workspace.ensureWritableTarget(source.id);
    const targetKey = projectKey(target);
    const slotBytes = projectBytes(target.dir, 'slots.json');
    const latest = slotsOf(target.dir);
    const matches = latest.slots.filter(s => s?.id === slotId);
    if (prior ? !isDeepStrictEqual(matches, [prior]) : matches.length) stale();
    checkAssets(current.dir);
    checkAssets(target.dir);
    const rebase = text =>
      text.replaceAll('/games-live/retro-base/', () => '/games-live/' + encodeURIComponent(target.id) + '/');
    const slot = matches[0] ?? {
      id: slotId,
      label:
        body.prompt?.trim().replace(/\s+/g, ' ').slice(0, 32) ||
        (body.bonesArchive ? '独立角色' : body.dragonBones ? '龙骨角色' : body.artwork ? '原画角色' : '基础角色'),
      prompt: body.prompt?.trim() || ''
    };
    if (!prior) latest.slots.push(slot);
    Object.assign(slot, {
      kind: 'spine2d',
      url: rebase(rig.url),
      previewUrl: rebase(rig.previewUrl),
      animated: true,
      lastProvider: rig.provider,
      spineMeta: {
        animations: rig.animations,
        boneCount: rig.boneCount,
        generator: body.bonesArchive ? 'archive' : body.dragonBones ? 'dragonbones' : 'motionforge',
        runtime: rig.runtime,
        ...(rig.motionforgePreview ? { preview: rebase(rig.motionforgePreview) } : {})
      }
    });
    if (Buffer.byteLength(JSON.stringify(latest, null, 2)) + 1 > 8 * MiB) invalid('槽位文件过大。');
    // Rebase and validate every reference in the private build before installing the asset set.
    const checked = fs.mkdtempSync(path.join(scratch, 'checked-'));
    fs.mkdirSync(path.join(checked, 'assets'));
    fs.writeFileSync(path.join(checked, 'wing.project.json'), projectBytes(target.dir, 'wing.project.json'));
    const changes = Object.create(null);
    for (const name of fs.readdirSync(path.join(scratch, 'assets'))) {
      const bytes = fs.readFileSync(path.join(scratch, 'assets', name));
      const dest = path.join(checked, 'assets', name);
      let output = bytes;
      if (name.endsWith('.bones.json')) {
        if (body.bonesArchive) {
          // User-authored labels and event text are never workspace references.
          const doc = parse(bytes);
          const meta = doc._wingBonesMeta;
          for (const key of ['atlasUrl', 'textureUrl', 'previewUrl']) meta[key] = rebase(meta[key]);
          for (const key of Object.keys(meta.pageUrls)) meta.pageUrls[key] = rebase(meta.pageUrls[key]);
          output = JSON.stringify(doc) + '\n';
        } else output = rebase(bytes.toString('utf8'));
      }
      fs.writeFileSync(dest, output, { flag: 'wx' });
      changes['assets/' + name] = { before: null, after: output };
    }
    const { result } = rigFor({ ...target, dir: checked }, slot);
    changes['slots.json'] = { before: slotBytes, after: projectJson(latest) };
    commitProjectSync(target.dir, {
      kind: 'rig',
      key: slotId,
      changes,
      verify: () => {
        if (
          busy() ||
          projectKey(workspace.requireProject(source.id)) !== sourceKey ||
          projectKey(workspace.requireProject(target.id)) !== targetKey
        )
          stale();
      }
    });
    return { ...result, autoForked: target.autoForked };
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

export async function saveRetroRig(workspace, id, body, busy) {
  const allowed =
    body?.create === true
      ? ['create', 'slotId', 'prompt', 'baseRig', 'dragonBones', 'artwork', 'bonesArchive']
      : ['slotId', 'version', 'animations', 'commands'];
  if (!record(body) || Object.keys(body).some(key => !allowed.includes(key))) invalid('请检查骨骼编辑参数。');
  if (busy()) throw new RetroError(409, 'PROJECT_BUSY', '项目正在构建，请稍后再试。');
  const source = workspace.requireProject(id);
  if (body.create === true) return createRig(workspace, source, body, busy);
  if (typeof body.version !== 'string' || !body.version) invalid('缺少骨骼版本，请重新载入。');
  const sourceKey = projectKey(source);
  const { relative, result } = readProject(source.dir, () => rigFor(source, slotOf(slotsOf(source.dir), body.slotId)));
  if (result.version !== body.version) stale();
  if (!relative.endsWith('.bones.json')) invalid('Spine 资源只读，请在原编辑器中修改后重新导入。');
  let next = result.document;
  const commands = body.commands ?? [];
  if (!Array.isArray(commands) || commands.length > 128 || !portable(commands))
    invalid('单次最多修改 128 项骨架结构，请分批保存。');
  try {
    for (const [index, command] of commands.entries()) {
      if (command?.type === 'retarget') {
        if (index !== 0 || !command.sourceVersion) invalid('请先保存角色再重定向。');
        next = retarget(source, result, command).document;
      } else {
        if (command?.type === 'clip' && index !== 0) invalid('请先保存已有修改再添加动作。');
        next = editRig(next, command, { inPlace: true });
      }
    }
  } catch (error) {
    if (error instanceof RetroError) throw error;
    invalid(error.message);
  }
  applyAnimations(next, body.animations);
  if (['motionforge', 'archive'].includes(next._wingBonesMeta?.generator))
    next._wingBonesMeta.clips = Object.keys(next.animations);
  validateBones(next, result.atlasText);
  if (Buffer.byteLength(JSON.stringify(next, null, 2)) + 1 > 8 * MiB) invalid('骨骼文件过大，请减少关键帧。');
  const target = workspace.ensureWritableTarget(id);
  const targetKey = projectKey(target);
  const slotBytes = projectBytes(target.dir, 'slots.json');
  const slots = slotsOf(target.dir);
  const selected = slotOf(slots, body.slotId);
  const meta = record(selected.spineMeta) ? selected.spineMeta : {};
  const summary = {
    ...meta,
    animations: Object.keys(next.animations),
    boneCount: next.bones.length,
    runtime: meta.runtime ?? 'Egret Bones 1',
    ...(next._wingBonesMeta.generator ? { generator: next._wingBonesMeta.generator } : {})
  };
  const changed = !isDeepStrictEqual(summary, meta) || selected.animated !== true;
  selected.spineMeta = summary;
  selected.animated = true;
  const shared = slots.slots.some(
    slot =>
      slot !== selected &&
      typeof slot?.url === 'string' &&
      slot.url.replace(/^\/games-live\/[^/]+\//, '').split(/[?#]/)[0] === relative
  );
  const changes = Object.create(null);
  if (shared) {
    // Copy only the writable animation document. The original rig, its read-only
    // textures and atlas remain valid for all the other actors that use them.
    const stem = 'rig-' + randomUUID();
    checkAssets(target.dir);
    const base = '/games-live/' + encodeURIComponent(target.id) + '/';
    selected.url = base + 'assets/' + stem + '.bones.json';
    if (selected.spineMeta?.generator === 'motionforge') {
      selected.spineMeta.preview = base + 'motionforge/' + stem + '.html';
    }
    changes['assets/' + stem + '.bones.json'] = { before: null, after: projectJson(next) };
  } else changes[relative] = { before: projectBytes(target.dir, relative), after: projectJson(next) };
  if (shared || changed) {
    if (Buffer.byteLength(projectJson(slots)) > 8 * MiB) invalid('槽位文件过大。');
    changes['slots.json'] = { before: slotBytes, after: projectJson(slots) };
  }
  commitProjectSync(target.dir, {
    kind: 'rig',
    key: body.slotId,
    changes,
    verify: () => {
      if (
        busy() ||
        projectKey(workspace.requireProject(source.id)) !== sourceKey ||
        projectKey(workspace.requireProject(target.id)) !== targetKey
      )
        stale();
      if (rigFor(target, slotOf(slotsOf(target.dir), body.slotId), false).result.version !== body.version) stale();
    }
  });
  return { ...readRetroRig(target, body.slotId), autoForked: target.autoForked };
}

// The save and preview endpoints accept the very same existing public TypeScript
// module. Preview has no write path. A save must also match the original text.
export function checkTypeScriptEdit(project, body, saving) {
  const { filePath, content, baseContent } = body ?? {};
  const existing =
    typeof filePath === 'string' &&
    /^src\/.+\.ts$/.test(filePath) &&
    publicModule(project.dir, 'src/main.ts') &&
    publicModule(project.dir, filePath);
  if (!existing || fs.statSync(existing).nlink !== 1)
    throw new RetroError(400, 'MODULE_PATH_INVALID', '请选择当前工程 src 下已有的 TypeScript 模块。');
  if (typeof content !== 'string' || (saving && typeof baseContent !== 'string'))
    throw new RetroError(400, 'MODULE_CONTENT_INVALID', '请提供完整的 TypeScript 源码。');
  if (Buffer.byteLength(content) > 4 * MiB) throw new RetroError(413, 'MODULE_TOO_LARGE', '单个模块不能超过 4 MiB。');
  if (saving && fs.readFileSync(existing, 'utf8') !== baseContent)
    throw new RetroError(409, 'MODULE_STALE', '文件已在别处修改。请保留草稿后重新读取该文件。');
  const check = validateTypeScriptSyntax(filePath, content);
  if (!check.ok) throw new RetroError(400, 'MODULE_SYNTAX', 'TypeScript 语法错误 ' + check.errors[0]);
}

// Read the two declaration files Wing ships with a project. Member indentation
// distinguishes the public names from fields of inline options and callbacks.
export function typeScriptMembers(projectDir, engineDir) {
  const three = projectIs3d(projectDir);
  const entry = three ? 'egret3d' : 'egret2d';
  const engine = readBytes(engineDir, entry + '/' + entry + '.ambient.d.ts', 8 * MiB).toString('utf8');
  const types = new Map();
  for (const source of [engine, EGRET7_WING_DTS]) {
    for (const [, name, header, body] of source.matchAll(/^export interface (\w+)\b(.*)\{\r?\n([\s\S]*?)^\}/gm)) {
      types.set(name, { header, body });
    }
  }
  const members = [];
  function collect(owner, body, omitted = new Set()) {
    if (!body) return;
    const clean = body.replace(/\/\*[\s\S]*?\*\//g, '');
    const indent = /^([ \t]+)\w/m.exec(clean)?.[1];
    if (!indent) return;
    for (const part of clean.split(new RegExp('^' + indent + '(?=\\w)', 'm'))) {
      const name = /^(?:readonly )?(\w+)\??(?=[:(<])/.exec(part)?.[1];
      if (!name || omitted.has(name)) continue;
      const signature = part.trim().replace(/;$/, '').replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')');
      members.push({ owner, name, signature });
      // Follow one level of controls, not the whole engine type graph.
      if (owner.includes('.')) continue;
      const child = /^readonly \w+\??: (\w+|\{)/.exec(part)?.[1];
      if (child === '{') collect(owner + '.' + name, part.slice(part.indexOf('\n') + 1, part.lastIndexOf('}')));
      else if (child && /^(Play|Wing|Random$|Badges$)/.test(child)) collect(owner + '.' + name, types.get(child)?.body);
    }
  }
  const extra = three && types.get('Play3DGame');
  const excluded = /Omit<PlayGame,\s*([^>]+)>/.exec(extra?.header)?.[1] || '';
  collect('game', types.get('PlayGame')?.body, new Set(Array.from(excluded.matchAll(/['"](\w+)['"]/g), m => m[1])));
  if (extra) collect('game', extra.body);
  collect('wing', types.get('WingContext')?.body);
  return members;
}
