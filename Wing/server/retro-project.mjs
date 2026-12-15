// SPDX-License-Identifier: Apache-2.0
// Retro edits the same layout and Spine files the stage and exporters read.
import { editRig } from './retro-rig-edit.mjs';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { generateAgentSpineCharacter, parseSpineAtlasText } from './asset-pipeline.mjs';
import { normalizeSlot, publicModule, validSegment } from './play-preview.mjs';
import { EGRET7_WING_DTS, projectIs3d, validateTypeScriptSyntax } from './ts-modular.mjs';
import { writeJsonAtomic } from './workspace-manager.mjs';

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
  for (const key of ['color', 'backgroundColor', 'accentColor']) {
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
  const ids = new Set();
  for (const widget of uiWidgets) {
    checkStyles(widget);
    if (
      typeof widget.id !== 'string' ||
      !widget.id.trim() ||
      ids.has(widget.id) ||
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
    ids.add(widget.id);
  }
  for (const widget of uiWidgets) {
    if (
      widget.popupId &&
      !uiWidgets.some(
        other =>
          other.id === widget.popupId &&
          other.kind === 'popup-panel' &&
          (!other.sceneId || other.sceneId === widget.sceneId)
      )
    )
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
function rigFor(project, slot) {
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
      invalid('请选择含本地 Spine 4.3 JSON、图集和 PNG 贴图的槽位。');
    const relative = ref[2];
    const bytes = readBytes(dir, relative, limit);
    hash.update(JSON.stringify([relative, bytes.length])).update(bytes);
    return { relative, bytes };
  }
  const { relative, bytes } = asset(slot.url, '.spine.json', 8 * MiB);
  const document = parse(bytes);
  const meta = document._wingSpineMeta;
  if (
    !/^4\.3\./.test(document.skeleton?.spine) ||
    !Array.isArray(document.bones) ||
    !record(document.animations) ||
    !record(meta)
  )
    invalid('当前编辑器支持 Wing 槽位中的 Spine 4.3 动作。');
  const atlasText = asset(meta.atlasUrl, '.atlas', MiB).bytes.toString('utf8');
  const names = parseSpineAtlasText(atlasText).pages;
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
    const area = png.readUInt32BE(16) * png.readUInt32BE(20);
    if (!area || area > pixels) invalid('图集贴图尺寸超出预览范围。');
    pixels -= area;
    remaining -= png.length;
    pages[name] = 'data:image/png;base64,' + png.toString('base64');
  }
  const result = { projectId: id, slotId: slot.id, document, atlasText, pages, version: hash.digest('hex') };
  return { relative, result };
}

export function readRetroRig(project, slotId) {
  return rigFor(project, slotOf(slotsOf(project.dir), slotId)).result;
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

async function createRig(workspace, source, body, busy) {
  const data = slotsOf(source.dir);
  const prior = Object.hasOwn(body, 'slotId') ? slotOf(data, body.slotId) : null;
  if (prior && (prior.url || prior.file || prior.previewUrl || prior.glbUrl || prior.taskId || prior.spineMeta))
    throw new RetroError(409, 'SLOT_OCCUPIED', '槽位已有资源，请选择空骨骼槽位或新建。');
  const slotId = prior?.id ?? 'retro-' + randomUUID().slice(0, 8);
  checkAssets(source.dir);
  // MotionForge runs offline in a private directory. A failed build or a concurrent
  // edit must not leave a copy of a template or replace somebody else's asset.
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-retro-'));
  try {
    const rig = await generateAgentSpineCharacter({
      projectId: 'retro-base',
      projectDir: scratch,
      slotId,
      prompt: prior?.prompt || prior?.label || '基础角色',
      byok: null
    });
    const current = workspace.requireProject(source.id);
    if (!isDeepStrictEqual(source, current) || busy()) stale();
    const latest = slotsOf(current.dir);
    const matches = latest.slots.filter(s => s?.id === slotId);
    if (prior ? !isDeepStrictEqual(matches, [prior]) : matches.length) stale();
    checkAssets(current.dir);
    const target = workspace.ensureWritableTarget(source.id);
    const assets = checkAssets(target.dir);
    const rebase = text =>
      text.replaceAll('/games-live/retro-base/', () => '/games-live/' + encodeURIComponent(target.id) + '/');
    const slot = matches[0] ?? { id: slotId, label: '基础角色', prompt: '' };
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
        generator: 'motionforge',
        runtime: rig.runtime,
        preview: rebase(rig.motionforgePreview)
      }
    });
    fs.mkdirSync(assets, { recursive: true });
    const created = [];
    try {
      for (const name of fs.readdirSync(path.join(scratch, 'assets'))) {
        const bytes = fs.readFileSync(path.join(scratch, 'assets', name));
        const dest = path.join(assets, name);
        fs.writeFileSync(dest, name.endsWith('.spine.json') ? rebase(bytes.toString('utf8')) : bytes, { flag: 'wx' });
        created.push(dest);
      }
      const { result } = rigFor(target, slot);
      writeJsonAtomic(path.join(target.dir, 'slots.json'), latest);
      return { ...result, autoForked: target.autoForked };
    } catch (error) {
      for (const file of created) fs.rmSync(file, { force: true });
      throw error;
    }
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

export async function saveRetroRig(workspace, id, body, busy) {
  const allowed = body?.create === true ? ['create', 'slotId'] : ['slotId', 'version', 'animations', 'commands'];
  if (!record(body) || Object.keys(body).some(key => !allowed.includes(key))) invalid('请检查骨骼编辑参数。');
  if (busy()) throw new RetroError(409, 'PROJECT_BUSY', '项目正在构建，请稍后再试。');
  const source = workspace.requireProject(id);
  if (body.create) return createRig(workspace, source, body, busy);
  if (typeof body.version !== 'string' || !body.version) invalid('缺少骨骼版本，请重新载入。');
  const { relative, result } = rigFor(source, slotOf(slotsOf(source.dir), body.slotId));
  if (result.version !== body.version) stale();
  let next = result.document;
  const commands = body.commands ?? [];
  if (!Array.isArray(commands) || commands.length > 128 || !portable(commands))
    invalid('单次最多修改 128 项骨架结构，请分批保存。');
  try {
    for (const command of commands) next = editRig(next, command, { inPlace: true });
  } catch (error) {
    invalid(error.message);
  }
  applyAnimations(next, body.animations);
  if (Buffer.byteLength(JSON.stringify(next, null, 2)) + 1 > 8 * MiB) invalid('骨骼文件过大，请减少关键帧。');
  const target = workspace.ensureWritableTarget(id);
  const slots = slotsOf(target.dir);
  const selected = slotOf(slots, body.slotId);
  const shared = slots.slots.some(
    slot =>
      slot !== selected &&
      typeof slot?.url === 'string' &&
      slot.url.replace(/^\/games-live\/[^/]+\//, '').split(/[?#]/)[0] === relative
  );
  if (shared) {
    // Copy only the writable animation document. The original rig, its read-only
    // textures and atlas remain valid for all the other actors that use them.
    const stem = 'rig-' + randomUUID();
    const file = path.join(checkAssets(target.dir), stem + '.spine.json');
    const base = '/games-live/' + encodeURIComponent(target.id) + '/';
    selected.url = base + 'assets/' + stem + '.spine.json';
    if (selected.spineMeta?.generator === 'motionforge') {
      selected.spineMeta.preview = base + 'motionforge/' + stem + '.html';
    }
    fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n', { flag: 'wx' });
    try {
      rigFor(target, selected);
      writeJsonAtomic(path.join(target.dir, 'slots.json'), slots);
    } catch (error) {
      fs.rmSync(file, { force: true });
      throw error;
    }
  } else writeJsonAtomic(path.join(target.dir, relative), next);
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
