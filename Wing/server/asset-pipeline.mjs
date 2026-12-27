// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing Commercial Asset Pipeline (P0-3):
 *  1. Spine 4.x Skeletal Importer (`*.json` + `*.atlas` + `*.png`) — parses LibGDX/Spine `.atlas` regions + Spine skeleton JSON
 *  2. Agent-Native Spine 4.x Character Rig Synthesizer (`generateAgentSpineCharacter`) — generates standard `.spine.json` + `.atlas` + `.png` articulated multi-bone rigs (`idle`, `move`, `attack`, `hit`)!
 *  3. Local Drag-and-Drop Multi-Format Asset Importer (`.png`, `.webp`, numbered frame sequences, TexturePacker JSON+PNG atlases, `.mp3`/`.wav`/`.ogg` audio)
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { encodeRgbaToPng, decodePngToRgba, cropRgba } from './atlas-baker.mjs';
import { writeJsonDurable } from './durable-file.mjs';
import { AttachmentError } from './canvas-marks.mjs';
import { referenceGuard } from './design-folder.mjs';

function sanitizeFileStem(name) {
  return (
    String(name || 'asset')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36) || 'asset'
  );
}

/**
 * Parses both Spine 3.8 (`xy: x, y` / `size: w, h`) and Spine 4.x (`bounds: x, y, w, h`) `.atlas` files.
 */
export function parseSpineAtlasText(atlasText) {
  const lines = String(atlasText || '')
    .replace(/\r\n/g, '\n')
    .split('\n');
  const pages = [];
  let currentPage = null;
  let currentRegion = null;

  const pageHeaderKeys = new Set(['size', 'format', 'filter', 'repeat', 'pma', 'scale']);

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed) {
      currentPage = null;
      currentRegion = null;
      continue;
    }

    if (!currentPage) {
      currentPage = { pageFile: trimmed, width: 256, height: 256, regions: {} };
      pages.push(currentPage);
      continue;
    }

    const kvMatch = /^([a-zA-Z0-9_]+)\s*:\s*(.+)$/.exec(trimmed);
    if (kvMatch && (currentRegion || pageHeaderKeys.has(kvMatch[1]))) {
      const key = kvMatch[1];
      const val = kvMatch[2].trim();
      if (!currentRegion) {
        if (key === 'size') {
          const [w, h] = val.split(',').map(s => Number(s.trim()));
          currentPage.width = w || 256;
          currentPage.height = h || 256;
        }
      } else {
        if (key === 'bounds') {
          const [x, y, w, h] = val.split(',').map(s => Number(s.trim()));
          currentRegion.x = x;
          currentRegion.y = y;
          currentRegion.width = w;
          currentRegion.height = h;
        } else if (key === 'xy') {
          const [x, y] = val.split(',').map(s => Number(s.trim()));
          currentRegion.x = x;
          currentRegion.y = y;
        } else if (key === 'size') {
          const [w, h] = val.split(',').map(s => Number(s.trim()));
          currentRegion.width = w;
          currentRegion.height = h;
        } else if (key === 'rotate') {
          currentRegion.rotate = val === 'true' || val === '90' ? 90 : Number(val) || 0;
        }
      }
    } else {
      currentRegion = { name: trimmed, x: 0, y: 0, width: 32, height: 32, rotate: 0 };
      currentPage.regions[trimmed] = currentRegion;
    }
  }

  const mergedRegions = {};
  for (const p of pages) {
    for (const [rName, reg] of Object.entries(p.regions)) {
      mergedRegions[rName] = { ...reg, pageFile: p.pageFile };
    }
  }
  return {
    pageFile: pages[0]?.pageFile || '',
    pages: pages.map(p => p.pageFile),
    regions: mergedRegions
  };
}

function unrotateCw90Rgba(srcRgba, srcW, srcH) {
  // Reverses TexturePacker's 90-degree clockwise packing rotation back to upright (dstW = srcH, dstH = srcW).
  const dstW = srcH;
  const dstH = srcW;
  const out = Buffer.alloc(dstW * dstH * 4);
  for (let dy = 0; dy < dstH; dy++) {
    const sx = dstH - 1 - dy;
    for (let dx = 0; dx < dstW; dx++) {
      const sy = dx;
      const srcOff = (sy * srcW + sx) * 4;
      const dstOff = (dy * dstW + dx) * 4;
      out[dstOff] = srcRgba[srcOff];
      out[dstOff + 1] = srcRgba[srcOff + 1];
      out[dstOff + 2] = srcRgba[srcOff + 2];
      out[dstOff + 3] = srcRgba[srcOff + 3];
    }
  }
  return out;
}

// The hero a game asks to animate is rigged by MotionForge; see spine-character.mjs.
export { generateAgentSpineCharacter } from './spine-character.mjs';

function decodeIncomingFileBuffer(fileObj) {
  const b64 = String(fileObj.dataBase64 || fileObj.dataUrl || '').replace(/^data:[^;]+;base64,/, '');
  return Buffer.from(b64, 'base64');
}

const baseName = name => path.win32.basename(String(name));
const displayName = name => baseName(name).replace(/\.[^.]+$/, '');

/** Pair bundles before looking for runs. Never turn a numbered atlas page into a frame of another animation. */
function groupDroppedFiles(files, groupSequences) {
  const groups = [];
  const images = [];
  const atlases = [];
  const manifests = [];
  const audio = [];
  for (const file of files) {
    const name = file?.name;
    if (/\.(png|webp|jpg|jpeg|svg)$/i.test(name)) images.push(file);
    else if (/\.(mp3|wav|ogg|m4a)$/i.test(name)) audio.push(file);
    else if (/\.atlas$/i.test(name)) atlases.push(file);
    else if (/\.json$/i.test(name)) {
      try {
        const doc = JSON.parse(decodeIncomingFileBuffer(file).toString('utf8'));
        manifests.push({ name, doc });
      } catch {
        throw new AttachmentError('无法解析图集或骨骼文件「' + name + '」。');
      }
    } else throw new AttachmentError('无法导入「' + name + '」，请移除后再试。');
  }

  // Match the authored spelling first. A differently cased or renamed single page is unambiguous only on its own.
  function take(list, wanted, owner, allowRenamed = false) {
    const named = list.filter(item => baseName(item.name) === wanted);
    const matches = named.length
      ? named
      : list.filter(item => baseName(item.name).toLowerCase() === wanted.toLowerCase());
    if (matches.length === 1) return list.splice(list.indexOf(matches[0]), 1)[0];
    if (!matches.length && allowRenamed && list.length === 1) return list.pop();
    throw new AttachmentError('「' + owner + '」需要唯一的配套文件「' + wanted + '」，请核对文件名。');
  }

  for (const atlas of atlases) {
    const text = decodeIncomingFileBuffer(atlas).toString('utf8');
    const parsed = parseSpineAtlasText(text);
    const stem = displayName(atlas.name);
    const spine = manifests.filter(item => !item.doc?.frames);
    const wanted = spine.some(item => baseName(item.name) === stem + '.spine.json')
      ? stem + '.spine.json'
      : stem + '.json';
    const manifest = take(spine, wanted, atlas.name, atlases.length === 1);
    manifests.splice(manifests.indexOf(manifest), 1);
    const pages = parsed.pages.length ? parsed.pages : [stem + '.png'];
    const allowRenamed = pages.length === 1 && atlases.length === 1 && !manifests.length;
    const textures = pages.map(page => take(images, baseName(page), atlas.name, allowRenamed));
    groups.push({ type: 'spine', manifest, text, parsed, pages, textures });
  }
  for (const manifest of manifests) {
    const { doc, name } = manifest;
    if (!doc?.frames || typeof doc.frames !== 'object' || !Object.keys(doc.frames).length)
      throw new AttachmentError('「' + name + '」缺少图集帧数据。');
    const declared = doc.meta?.image || doc.file;
    const wanted = declared ? baseName(declared) : displayName(name) + '.png';
    const image = take(images, wanted, name, !declared && manifests.length === 1 && !atlases.length);
    groups.push({ type: 'atlas-sheet', manifest, image });
  }

  const numbered = new Map();
  for (const image of images) {
    const match = groupSequences && /^(.*?)(\d+)\.(png|webp|svg)$/i.exec(baseName(image.name));
    if (!match || !Number.isSafeInteger(Number(match[2]))) {
      groups.push({ type: 'image', image });
      continue;
    }
    const key = match[1] + '.' + match[3].toLowerCase();
    if (!numbered.has(key)) numbered.set(key, []);
    numbered.get(key).push({ image, index: Number(match[2]) });
  }
  for (const run of numbered.values()) {
    run.sort((a, b) => a.index - b.index);
    const ambiguous = run.some((item, i) => item.index === run[i - 1]?.index);
    for (let start = 0; start < run.length; ) {
      let end = start + 1;
      while (!ambiguous && end < run.length && run[end].index === run[end - 1].index + 1) end++;
      if (end === start + 1) groups.push({ type: 'image', image: run[start].image });
      else groups.push({ type: 'sequence', frames: run.slice(start, end).map(item => item.image) });
      start = end;
    }
  }
  for (const file of audio) groups.push({ type: 'audio', file });
  return groups;
}

function unpackAtlas({ manifest, image }, write) {
  const decoded = decodePngToRgba(decodeIncomingFileBuffer(image));
  return Object.values(manifest.doc.frames)
    .slice(0, 256)
    .map((f, idx) => {
      const rect = f.frame || f;
      const fw = Math.max(1, Number(rect.w || rect.width || 64));
      const fh = Math.max(1, Number(rect.h || rect.height || 64));
      const fx = Number(rect.x || 0);
      const fy = Number(rect.y || 0);
      const isRotated = f.rotated === true || f.rotated === 90 || rect.rotated === true || rect.rotated === 90;
      const packedW = isRotated ? fh : fw;
      const packedH = isRotated ? fw : fh;
      const rawSub = cropRgba(decoded.rgba, decoded.width, decoded.height, fx, fy, packedW, packedH);
      const subRgba = isRotated ? unrotateCw90Rgba(rawSub, packedW, packedH) : rawSub;
      return write(idx, encodeRgbaToPng(fw, fh, subRgba));
    });
}

/**
 * Multi-format Local Drag-and-Drop Asset Importer:
 * Handles Spine (`*.json` + `*.atlas` + `*.png`), TexturePacker (`*.json` + `*.png`),
 * numbered PNG frame sequences (`walk_01.png`, `walk_02.png`), single `.png`/`.webp`/`.svg`, and `.mp3`/`.wav`/`.ogg` audio!
 */
export function importLocalDroppedAssets({
  projectId,
  projectDir,
  files = [],
  groupSequences = true,
  targetSlotId = '',
  dropStagePos = null
}) {
  if (!Array.isArray(files) || !files.length) throw new AttachmentError('未检测到拖入的本地文件');
  const groups = groupDroppedFiles(files, groupSequences);
  if (targetSlotId && groups.length !== 1) throw new AttachmentError('一次只能用一项素材替换指定槽位，请分开导入。');

  const assetsDir = path.join(projectDir, 'assets');
  const slotsPath = path.join(projectDir, 'slots.json');
  const slotsDoc = fs.existsSync(slotsPath) ? JSON.parse(fs.readFileSync(slotsPath, 'utf8')) : { slots: [] };
  const slots = (slotsDoc.slots ??= []);
  const ids = new Set(slots.map(slot => slot.id));
  const target = targetSlotId && slots.find(slot => slot.id === targetSlotId);
  const importedItems = [];
  const guard = referenceGuard(projectDir);
  const layoutPath = path.join(projectDir, 'layout.json');
  let layout;
  fs.mkdirSync(assetsDir, { recursive: true });

  function save(file, bytes, picture = false) {
    fs.writeFileSync(path.join(assetsDir, file), bytes, { flag: 'wx' });
    if (picture) guard.approve(bytes);
    return `/games-live/${projectId}/assets/${file}`;
  }
  const saveJson = (name, doc) => save(name, JSON.stringify(doc, null, 2) + '\n');
  function addSlot({ id, label, kind, url, previewUrl, spineMeta }) {
    const base = id;
    for (let i = 2; !targetSlotId && ids.has(id); i++)
      id = kind === 'audio_bgm' ? base.slice(0, -4) + '-' + i + '-bgm' : base + '-' + i;
    if (targetSlotId) id = targetSlotId;
    ids.add(id);
    const slot = {
      ...(target || { id, label, prompt: '本地导入资产: ' + label }),
      kind,
      url,
      animated: Boolean(previewUrl),
      provider: '📂 本地文件直拖导入',
      updatedAt: new Date().toISOString()
    };
    for (const key of ['file', 'glbUrl', 'lastProvider', 'cutout', 'previewUrl', 'spineMeta']) delete slot[key];
    if (previewUrl) slot.previewUrl = previewUrl;
    if (spineMeta) slot.spineMeta = spineMeta;
    if (target) slots[slots.indexOf(target)] = slot;
    else slots.push(slot);
    return slot;
  }

  for (const group of groups) {
    const { type } = group;
    const first = group.manifest || group.image || group.file || group.frames[0];
    let name = displayName(first.name);
    if (type === 'sequence') name = name.replace(/[_-]?\d+$/, '') || name;
    if (type === 'spine') name = name.replace(/\.spine$/i, '');
    const stem = sanitizeFileStem(name);
    const stamp = randomBytes(8).toString('hex');
    const prefix = `${stem}-${stamp}`;

    if (type === 'spine') {
      const { manifest, text, parsed, pages, textures } = group;
      const pageUrls = {};
      let textureUrl;
      pages.forEach((page, index) => {
        const image = textures[index];
        const ext = path.extname(image.name).toLowerCase();
        const file = pages.length === 1 ? prefix + ext : `${prefix}-p${index}${ext}`;
        const url = save(file, decodeIncomingFileBuffer(image), true);
        textureUrl ??= url;
        pageUrls[page] = url;
        pageUrls[baseName(page)] = url;
      });
      const atlasUrl = save(prefix + '.atlas', text);
      const doc = manifest.doc;
      doc._wingSpineMeta = { textureUrl, pageUrls, atlasUrl, previewUrl: textureUrl, regions: parsed.regions };
      const animations = Object.keys(doc.animations || {});
      const slot = addSlot({
        id: 'spine-' + stem,
        label: '🦴 Spine 骨骼 · ' + name,
        kind: 'spine2d',
        url: saveJson(prefix + '.spine.json', doc),
        previewUrl: textureUrl,
        spineMeta: { animations, boneCount: (doc.bones || []).length }
      });
      importedItems.push({ type, slot, animations });
    } else if (type === 'audio') {
      const bytes = decodeIncomingFileBuffer(first);
      const audioKind = target?.kind?.startsWith('audio_') && target.kind;
      const isBgm = audioKind
        ? audioKind === 'audio_bgm'
        : /bgm|music|loop|theme|ost/i.test(name) || bytes.length > 180 * 1024;
      const slot = addSlot({
        id: isBgm ? stem + '-bgm' : 'sfx-' + stem,
        label: (isBgm ? '🎵 背景音乐' : '🔊 音效') + ' · ' + name,
        kind: audioKind || (isBgm ? 'audio_bgm' : 'audio_sfx'),
        url: save(prefix + path.extname(first.name).toLowerCase(), bytes)
      });
      importedItems.push({ type, slot });
    } else if (type === 'image') {
      const url = save(prefix + path.extname(first.name).toLowerCase(), decodeIncomingFileBuffer(first), true);
      const slot = addSlot({ id: 'sprite-' + stem, label: '🖼️ 贴图 · ' + name, kind: 'sprite2d', url });
      importedItems.push({ type, slot });
      if (Number.isFinite(dropStagePos?.x) && Number.isFinite(dropStagePos?.y)) {
        layout ??= fs.existsSync(layoutPath) ? JSON.parse(fs.readFileSync(layoutPath, 'utf8')) : { overrides: {} };
        (layout.props ??= []).push({
          id: 'custom-' + prefix,
          kind: 'custom-sprite',
          label: name,
          imageUrl: url,
          x: Math.round(dropStagePos.x),
          y: Math.round(dropStagePos.y),
          scale: 1
        });
      }
    } else {
      const atlas = type === 'atlas-sheet';
      const frames = atlas
        ? unpackAtlas(group, (index, bytes) => save(`${prefix}-f${index}.png`, bytes))
        : group.frames.map((frame, index) => {
            const ext = path.extname(frame.name).toLowerCase();
            return save(`${prefix}-seq${index}${ext}`, decodeIncomingFileBuffer(frame), true);
          });
      const slot = addSlot({
        id: (atlas ? 'atlas-' : 'seq-') + stem,
        label: (atlas ? '🎞️ 图集动画' : '🎞️ 序列帧') + ' · ' + name,
        kind: 'sprite2d',
        url: saveJson(prefix + '.sheet.json', { fps: 10, frames }),
        previewUrl: frames[0]
      });
      importedItems.push({ type, slot, frameCount: frames.length });
    }
  }

  if (layout) writeJsonDurable(layoutPath, layout, { keepPrevious: false });
  writeJsonDurable(slotsPath, slotsDoc, { keepPrevious: false });
  return { ok: true, importedCount: importedItems.length, importedItems, slots };
}
