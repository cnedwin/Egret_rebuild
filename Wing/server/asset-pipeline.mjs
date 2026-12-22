// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing Commercial Asset Pipeline (P0-3):
 *  1. Spine 4.x Skeletal Importer (`*.json` + `*.atlas` + `*.png`) — parses LibGDX/Spine `.atlas` regions + Spine skeleton JSON
 *  2. Agent-Native Spine 4.x Character Rig Synthesizer (`generateAgentSpineCharacter`) — generates standard `.spine.json` + `.atlas` + `.png` articulated multi-bone rigs (`idle`, `move`, `attack`, `hit`)!
 *  3. Local Drag-and-Drop Multi-Format Asset Importer (`.png`, `.webp`, numbered frame sequences, TexturePacker JSON+PNG atlases, `.mp3`/`.wav`/`.ogg` audio)
 */
import fs from 'node:fs';
import path from 'node:path';
import { encodeRgbaToPng, decodePngToRgba, cropRgba } from './atlas-baker.mjs';
import { writeJsonDurable } from './durable-file.mjs';
import { referenceGuard } from './design-folder.mjs';

function sanitizeFileStem(name) {
  return (
    String(name || 'asset')
      .replace(/\.[^.]+$/, '')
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

/**
 * Multi-format Local Drag-and-Drop Asset Importer:
 * Handles Spine (`*.json` + `*.atlas` + `*.png`), TexturePacker (`*.json` + `*.png`),
 * numbered PNG frame sequences (`walk_01.png`, `walk_02.png`), single `.png`/`.webp`/`.svg`, and `.mp3`/`.wav`/`.ogg` audio!
 */
export function importLocalDroppedAssets({
  projectId,
  projectDir,
  files = [],
  targetSlotId = '',
  dropStagePos = null
}) {
  if (!Array.isArray(files) || !files.length) {
    throw new Error('未检测到拖入的本地文件');
  }

  const assetsDir = path.join(projectDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  const slotsPath = path.join(projectDir, 'slots.json');
  const slotsDoc = fs.existsSync(slotsPath) ? JSON.parse(fs.readFileSync(slotsPath, 'utf8')) : { slots: [] };

  const stamp = Date.now().toString(36);
  const byExt = {
    atlas: files.filter(f => /\.atlas$/i.test(f.name)),
    json: files.filter(f => /\.json$/i.test(f.name)),
    images: files.filter(f => /\.(png|webp|jpg|jpeg|svg)$/i.test(f.name)),
    audio: files.filter(f => /\.(mp3|wav|ogg|m4a)$/i.test(f.name))
  };

  const importedItems = [];
  const guard = referenceGuard(projectDir);
  function importImage(file, item) {
    const bytes = decodeIncomingFileBuffer(item);
    fs.writeFileSync(path.join(assetsDir, file), bytes);
    guard.approve(bytes);
  }

  function upsertSlot({ id, label, kind, url, previewUrl = null, spineMeta = null, animated = false }) {
    const existingIdx = (slotsDoc.slots || []).findIndex(s => s.id === id);
    const prev = existingIdx >= 0 ? slotsDoc.slots[existingIdx] : null;
    const nextSlot = {
      ...(prev ? prev : { id, label, kind, prompt: `本地导入资产: ${label}` }),
      ...(kind ? { kind } : {}),
      url,
      previewUrl: previewUrl || url,
      animated: Boolean(animated),
      spineMeta: spineMeta || null,
      provider: '📂 本地文件直拖导入',
      updatedAt: new Date().toISOString()
    };
    if (existingIdx >= 0) {
      slotsDoc.slots[existingIdx] = nextSlot;
    } else {
      slotsDoc.slots.push(nextSlot);
    }
    return nextSlot;
  }

  // CASE 1: Spine Skeletal Bundle (`*.atlas` + `*.json` + `*.png` [single or multi-page])
  if (byExt.atlas.length > 0 && byExt.json.length > 0 && byExt.images.length > 0) {
    const atlasFileObj = byExt.atlas[0];
    const jsonFileObj = byExt.json[0];
    const stem = sanitizeFileStem(jsonFileObj.name.replace(/\.spine\.json$/i, ''));

    const savedAtlasName = `${stem}-${stamp}.atlas`;
    const savedSpineName = `${stem}-${stamp}.spine.json`;

    const atlasText = decodeIncomingFileBuffer(atlasFileObj).toString('utf8');
    const rawSpineJson = JSON.parse(decodeIncomingFileBuffer(jsonFileObj).toString('utf8'));
    const parsedAtlas = parseSpineAtlasText(atlasText);

    const declaredPages = parsedAtlas.pages?.length ? parsedAtlas.pages : [byExt.images[0].name];
    const unusedImages = [...byExt.images];
    const pageUrls = {};
    let primaryTexUrl = '';

    declaredPages.forEach((rawPageName, pageIdx) => {
      const wantBase = path.basename(String(rawPageName)).toLowerCase();
      let matchIdx = unusedImages.findIndex(img => path.basename(img.name).toLowerCase() === wantBase);
      if (matchIdx < 0 && unusedImages.length > 0) matchIdx = 0;
      const imgObj = matchIdx >= 0 ? unusedImages.splice(matchIdx, 1)[0] : byExt.images[0];
      const ext = path.extname(imgObj.name).toLowerCase() || '.png';
      const savedPageName =
        declaredPages.length === 1 && ext === '.png' ? `${stem}-${stamp}.png` : `${stem}-p${pageIdx}-${stamp}${ext}`;
      importImage(savedPageName, imgObj);
      const pageUrl = `/games-live/${projectId}/assets/${savedPageName}`;
      if (!primaryTexUrl) primaryTexUrl = pageUrl;
      pageUrls[rawPageName] = pageUrl;
      pageUrls[path.basename(String(rawPageName))] = pageUrl;
    });

    // Save any extra images dropped alongside the atlas so nothing is lost.
    unusedImages.forEach((imgObj, extraIdx) => {
      const ext = path.extname(imgObj.name).toLowerCase() || '.png';
      const savedExtraName = `${stem}-extra${extraIdx}-${stamp}${ext}`;
      importImage(savedExtraName, imgObj);
      const extraUrl = `/games-live/${projectId}/assets/${savedExtraName}`;
      pageUrls[imgObj.name] = extraUrl;
      pageUrls[path.basename(imgObj.name)] = extraUrl;
    });

    fs.writeFileSync(path.join(assetsDir, savedAtlasName), atlasText, 'utf8');

    const texUrl = primaryTexUrl;
    const atlasUrl = `/games-live/${projectId}/assets/${savedAtlasName}`;
    const spineUrl = `/games-live/${projectId}/assets/${savedSpineName}`;

    rawSpineJson._wingSpineMeta = {
      textureUrl: texUrl,
      pageUrls,
      atlasUrl,
      previewUrl: texUrl,
      regions: parsedAtlas.regions
    };
    fs.writeFileSync(path.join(assetsDir, savedSpineName), JSON.stringify(rawSpineJson, null, 2) + '\n', 'utf8');

    const slotId =
      targetSlotId ||
      (slotsDoc.slots || []).find(s => s.kind === 'sprite2d' || s.kind === 'spine2d')?.id ||
      `spine-${stem}`;
    const animNames = Object.keys(rawSpineJson.animations || {});
    const slot = upsertSlot({
      id: slotId,
      label: `🦴 Spine 骨骼 · ${stem}`,
      kind: 'spine2d',
      url: spineUrl,
      previewUrl: texUrl,
      animated: true,
      spineMeta: { animations: animNames, boneCount: (rawSpineJson.bones || []).length }
    });
    importedItems.push({ type: 'spine', slot, animations: animNames });
  }
  // CASE 2: TexturePacker / Egret SpriteSheet Atlas (`*.json` + `*.png` without `.atlas`)
  else if (byExt.json.length > 0 && byExt.images.length > 0) {
    const jsonObj = JSON.parse(decodeIncomingFileBuffer(byExt.json[0]).toString('utf8'));
    const imgBuf = decodeIncomingFileBuffer(byExt.images[0]);
    const stem = sanitizeFileStem(byExt.json[0].name);
    const framesDict = jsonObj.frames;
    if (framesDict && typeof framesDict === 'object') {
      const decoded = decodePngToRgba(imgBuf);
      const frameUrls = [];
      const entries = Array.isArray(framesDict)
        ? framesDict.map((f, idx) => [`f${idx}`, f])
        : Object.entries(framesDict);
      entries.slice(0, 256).forEach(([_k, f], idx) => {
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
        const subName = `${stem}-f${idx}-${stamp}.png`;
        fs.writeFileSync(path.join(assetsDir, subName), encodeRgbaToPng(fw, fh, subRgba));
        frameUrls.push(`/games-live/${projectId}/assets/${subName}`);
      });
      const sheetName = `${stem}-${stamp}.sheet.json`;
      fs.writeFileSync(
        path.join(assetsDir, sheetName),
        JSON.stringify({ fps: 10, frames: frameUrls }, null, 2) + '\n',
        'utf8'
      );
      const slotId = targetSlotId || (slotsDoc.slots || []).find(s => s.kind === 'sprite2d')?.id || `atlas-${stem}`;
      const slot = upsertSlot({
        id: slotId,
        label: `🎞️ 图集动画 · ${stem}`,
        kind: 'sprite2d',
        url: `/games-live/${projectId}/assets/${sheetName}`,
        previewUrl: frameUrls[0],
        animated: true
      });
      importedItems.push({ type: 'atlas-sheet', slot, frameCount: frameUrls.length });
    }
  }
  // CASE 3: Multi-PNG Frame Sequence (`run_01.png`, `run_02.png`...) vs Single Sprite Images
  else if (byExt.images.length >= 2 && byExt.images.every(f => /\d+\.(png|webp|svg)$/i.test(f.name))) {
    const sorted = [...byExt.images].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const stem = sanitizeFileStem(sorted[0].name.replace(/[_-]?\d+\.[^.]+$/, ''));
    const frameUrls = [];
    sorted.forEach((f, idx) => {
      const ext = path.extname(f.name).toLowerCase() || '.png';
      const fname = `${stem}-seq${idx}-${stamp}${ext}`;
      importImage(fname, f);
      frameUrls.push(`/games-live/${projectId}/assets/${fname}`);
    });
    const sheetName = `${stem}-${stamp}.sheet.json`;
    fs.writeFileSync(
      path.join(assetsDir, sheetName),
      JSON.stringify({ fps: 10, frames: frameUrls }, null, 2) + '\n',
      'utf8'
    );
    const slotId = targetSlotId || (slotsDoc.slots || []).find(s => s.kind === 'sprite2d')?.id || `seq-${stem}`;
    const slot = upsertSlot({
      id: slotId,
      label: `🎞️ 序列帧 · ${stem}`,
      kind: 'sprite2d',
      url: `/games-live/${projectId}/assets/${sheetName}`,
      previewUrl: frameUrls[0],
      animated: true
    });
    importedItems.push({ type: 'sequence', slot, frameCount: frameUrls.length });
  } else if (byExt.images.length > 0) {
    for (const imgFile of byExt.images) {
      const ext = path.extname(imgFile.name).toLowerCase() || '.png';
      const stem = sanitizeFileStem(imgFile.name);
      const fname = `${stem}-${stamp}${ext}`;
      importImage(fname, imgFile);
      const assetUrl = `/games-live/${projectId}/assets/${fname}`;
      const fallbackHeroSlot = !dropStagePos
        ? (slotsDoc.slots || []).find(s => s.kind === 'sprite2d' && !s.url)?.id
        : null;
      const slotId = targetSlotId || fallbackHeroSlot || `sprite-${stem}-${stamp.slice(-3)}`;
      const slot = upsertSlot({
        id: slotId,
        label: `🖼️ 贴图 · ${stem}`,
        kind: 'sprite2d',
        url: assetUrl,
        previewUrl: assetUrl
      });
      importedItems.push({ type: 'image', slot });

      // If dragged directly onto the stage canvas `(x, y)`, also spawn it immediately into `layout.json`!
      if (dropStagePos && typeof dropStagePos.x === 'number' && typeof dropStagePos.y === 'number') {
        const layoutPath = path.join(projectDir, 'layout.json');
        const layoutDoc = fs.existsSync(layoutPath)
          ? JSON.parse(fs.readFileSync(layoutPath, 'utf8'))
          : { overrides: {}, props: [] };
        layoutDoc.props = layoutDoc.props || [];
        layoutDoc.props.push({
          id: `custom-${stem}-${Date.now().toString(36)}`,
          kind: 'custom-sprite',
          label: stem,
          imageUrl: assetUrl,
          x: Math.round(dropStagePos.x),
          y: Math.round(dropStagePos.y),
          scale: 1
        });
        writeJsonDurable(layoutPath, layoutDoc, { keepPrevious: false });
      }
    }
  }

  // CASE 4: Audio files (`.mp3`, `.wav`, `.ogg`, `.m4a`)
  for (const audFile of byExt.audio) {
    const ext = path.extname(audFile.name).toLowerCase() || '.mp3';
    const stem = sanitizeFileStem(audFile.name);
    const fname = `${stem}-${stamp}${ext}`;
    const buf = decodeIncomingFileBuffer(audFile);
    fs.writeFileSync(path.join(assetsDir, fname), buf);
    const isBgm = /bgm|music|loop|theme|ost/i.test(audFile.name) || buf.length > 180 * 1024;
    const slotId = targetSlotId || (isBgm ? `${stem}-bgm` : `sfx-${stem}`);
    const slot = upsertSlot({
      id: slotId,
      label: `${isBgm ? '🎵 背景音乐' : '🔊 音效'} · ${stem}`,
      kind: isBgm ? 'audio_bgm' : 'audio_sfx',
      url: `/games-live/${projectId}/assets/${fname}`
    });
    importedItems.push({ type: 'audio', slot });
  }

  writeJsonDurable(slotsPath, slotsDoc, { keepPrevious: false });
  return {
    ok: true,
    importedCount: importedItems.length,
    importedItems,
    slots: slotsDoc.slots
  };
}
