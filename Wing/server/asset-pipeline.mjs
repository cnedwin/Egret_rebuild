// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing Commercial Asset Pipeline (P0-3):
 *  1. Spine 4.x Skeletal Importer (`*.json` + `*.atlas` + `*.png`) — parses LibGDX/Spine `.atlas` regions + Spine skeleton JSON
 *  2. Agent-Native Spine 4.x Character Rig Synthesizer (`generateAgentSpineCharacter`) — generates standard `.spine.json` + `.atlas` + `.png` articulated multi-bone rigs (`idle`, `move`, `attack`, `hit`)!
 *  3. Local Drag-and-Drop Multi-Format Asset Importer (`.png`, `.webp`, numbered frame sequences, TexturePacker JSON+PNG atlases, `.mp3`/`.wav`/`.ogg` audio)
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  encodeRgbaToPng,
  decodePngToRgba,
  cropRgba,
  blitRgba,
  parseCssColor,
  drawFilledRoundRect,
  drawFilledEllipse,
  drawFilledPolygon,
  drawCapsuleSegment
} from './atlas-baker.mjs';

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
    regions: mergedRegions
  };
}

/**
 * Agent-Native Spine 4.x Character Synthesizer:
 * Generates a real articulated 8-bone Spine 4.1 character (`root`, `hip`, `torso`, `cape`, `head`, `arm_l`, `arm_r`, `weapon`, `leg_l`, `leg_r`)
 * with genuine `.spine.json` + `.atlas` + `.png` part sheet and `idle` / `move` / `attack` / `hit` keyframe animations!
 */
export async function generateAgentSpineCharacter({ projectId, projectDir, slotId, prompt = '', byok = null }) {
  const assetsDir = path.join(projectDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });

  // Theme palette inferred from prompt (or refined via LLM if configured!)
  const p = String(prompt || slotId || '');
  let style = {
    armorHex: '#65DCD1',
    trimHex: '#FBBF24',
    capeHex: '#007F82',
    visorHex: '#FFFFFF',
    weaponHex: '#FDE047',
    weaponKind: /法杖|巫|魔|星|staff|mage/i.test(p) ? 'staff' : /盾|坦|卫|shield/i.test(p) ? 'shield' : 'blade'
  };

  if (/火|焰|红|赤|烈|fire|flame/i.test(p)) {
    style = { ...style, armorHex: '#FB7185', trimHex: '#FDE047', capeHex: '#9F1239', weaponHex: '#FDBA74' };
  } else if (/暗|影|紫|冥|shadow|void/i.test(p)) {
    style = { ...style, armorHex: '#A78BFA', trimHex: '#65DCD1', capeHex: '#3B0764', weaponHex: '#C4B5FD' };
  } else if (/金|圣|光|皇|paladin|gold/i.test(p)) {
    style = { ...style, armorHex: '#FDE047', trimHex: '#FFFFFF', capeHex: '#007F82', weaponHex: '#65DCD1' };
  }

  if (byok && typeof byok.pickAvailableLlm === 'function' && byok.pickAvailableLlm()) {
    try {
      const llmRes = await byok.generateMultimodalText({
        systemPrompt:
          'Output ONLY JSON: {"armorHex":"#RRGGBB","trimHex":"#RRGGBB","capeHex":"#RRGGBB","visorHex":"#RRGGBB","weaponHex":"#RRGGBB","weaponKind":"blade|staff|shield"}',
        userPrompt: `Design Spine 2D character color palette for: ${p}`
      });
      const match = /\{[\s\S]*\}/.exec(llmRes?.text || '');
      if (match) {
        const parsed = JSON.parse(match[0]);
        if (parsed.armorHex?.startsWith('#')) style = { ...style, ...parsed };
      }
    } catch {}
  }

  const cArmor = parseCssColor(style.armorHex);
  const cTrim = parseCssColor(style.trimHex);
  const cCape = parseCssColor(style.capeHex);
  const cVisor = parseCssColor(style.visorHex);
  const cWeapon = parseCssColor(style.weaponHex);
  const cDark = { r: 16, g: 24, b: 32, a: 255 };

  // Build 256x256 RGBA Spine Part-Sheet PNG with 7 clean articulated body parts!
  const sheetW = 256;
  const sheetH = 256;
  const sheetRgba = new Uint8Array(sheetW * sheetH * 4);

  const regions = {
    head: { x: 8, y: 8, width: 64, height: 64 },
    torso: { x: 80, y: 8, width: 64, height: 76 },
    cape: { x: 152, y: 8, width: 88, height: 96 },
    arm_l: { x: 8, y: 92, width: 36, height: 60 },
    arm_r: { x: 52, y: 92, width: 36, height: 60 },
    leg_l: { x: 96, y: 96, width: 36, height: 64 },
    leg_r: { x: 140, y: 96, width: 36, height: 64 },
    weapon: { x: 184, y: 112, width: 60, height: 128 }
  };

  // 1. Head (helmet/crown + expressive glowing eyes)
  drawFilledEllipse(sheetRgba, sheetW, sheetH, 8 + 32, 8 + 34, 25, 24, cArmor);
  drawFilledRoundRect(sheetRgba, sheetW, sheetH, 8 + 14, 8 + 26, 36, 14, 6, cDark);
  drawFilledEllipse(sheetRgba, sheetW, sheetH, 8 + 24, 8 + 33, 4.5, 4.5, cVisor);
  drawFilledEllipse(sheetRgba, sheetW, sheetH, 8 + 40, 8 + 33, 4.5, 4.5, cVisor);
  drawFilledPolygon(
    sheetRgba,
    sheetW,
    sheetH,
    [
      { x: 8 + 32, y: 8 + 3 },
      { x: 8 + 22, y: 8 + 16 },
      { x: 8 + 42, y: 8 + 16 }
    ],
    cTrim
  );

  // 2. Torso (armored chestplate + glowing neural core)
  drawFilledRoundRect(sheetRgba, sheetW, sheetH, 80 + 10, 8 + 8, 44, 60, 14, cArmor);
  drawFilledRoundRect(sheetRgba, sheetW, sheetH, 80 + 16, 8 + 18, 32, 34, 8, cDark);
  drawFilledEllipse(sheetRgba, sheetW, sheetH, 80 + 32, 8 + 34, 8, 8, cTrim);

  // 3. Cape (flowing heroic mantle)
  drawFilledPolygon(
    sheetRgba,
    sheetW,
    sheetH,
    [
      { x: 152 + 24, y: 8 + 6 },
      { x: 152 + 64, y: 8 + 6 },
      { x: 152 + 82, y: 8 + 88 },
      { x: 152 + 44, y: 8 + 76 },
      { x: 152 + 8, y: 8 + 90 }
    ],
    cCape
  );

  // 4. Arms & Legs
  drawFilledRoundRect(sheetRgba, sheetW, sheetH, 8 + 8, 92 + 6, 20, 48, 9, cArmor);
  drawFilledRoundRect(sheetRgba, sheetW, sheetH, 52 + 8, 92 + 6, 20, 48, 9, cArmor);
  drawFilledRoundRect(sheetRgba, sheetW, sheetH, 96 + 8, 96 + 6, 20, 52, 9, cDark);
  drawFilledRoundRect(sheetRgba, sheetW, sheetH, 96 + 8, 96 + 34, 20, 24, 7, cArmor);
  drawFilledRoundRect(sheetRgba, sheetW, sheetH, 140 + 8, 96 + 6, 20, 52, 9, cDark);
  drawFilledRoundRect(sheetRgba, sheetW, sheetH, 140 + 8, 96 + 34, 20, 24, 7, cArmor);

  // 5. Weapon (Blade / Staff / Shield)
  if (style.weaponKind === 'staff') {
    drawFilledRoundRect(sheetRgba, sheetW, sheetH, 184 + 26, 112 + 26, 8, 94, 4, cTrim);
    drawFilledEllipse(sheetRgba, sheetW, sheetH, 184 + 30, 112 + 20, 16, 16, cWeapon);
  } else if (style.weaponKind === 'shield') {
    drawFilledRoundRect(sheetRgba, sheetW, sheetH, 184 + 8, 112 + 24, 44, 72, 16, cWeapon);
    drawFilledRoundRect(sheetRgba, sheetW, sheetH, 184 + 16, 112 + 34, 28, 52, 10, cCape);
  } else {
    // Radiant energy blade
    drawFilledPolygon(
      sheetRgba,
      sheetW,
      sheetH,
      [
        { x: 184 + 30, y: 112 + 4 },
        { x: 184 + 43, y: 112 + 32 },
        { x: 184 + 39, y: 112 + 92 },
        { x: 184 + 21, y: 112 + 92 },
        { x: 184 + 17, y: 112 + 32 }
      ],
      cWeapon
    );
    drawFilledRoundRect(sheetRgba, sheetW, sheetH, 184 + 12, 112 + 90, 36, 9, 4, cTrim);
    drawFilledRoundRect(sheetRgba, sheetW, sheetH, 184 + 25, 112 + 98, 10, 22, 4, cDark);
  }

  const stamp = Date.now().toString(36);
  const baseName = `${sanitizeFileStem(slotId)}-${stamp}`;
  const pngFile = `${baseName}.png`;
  const atlasFile = `${baseName}.atlas`;
  const spineJsonFile = `${baseName}.spine.json`;
  const previewFile = `${baseName}-preview.png`;

  fs.writeFileSync(path.join(assetsDir, pngFile), encodeRgbaToPng(sheetW, sheetH, sheetRgba));

  // Build standard Spine 4.1 `.atlas` text file
  const atlasLines = [
    pngFile,
    `size: ${sheetW}, ${sheetH}`,
    'format: RGBA8888',
    'filter: Linear, Linear',
    'repeat: none'
  ];
  for (const [rName, r] of Object.entries(regions)) {
    atlasLines.push(rName);
    atlasLines.push(`  bounds: ${r.x}, ${r.y}, ${r.width}, ${r.height}`);
  }
  fs.writeFileSync(path.join(assetsDir, atlasFile), atlasLines.join('\n') + '\n', 'utf8');

  // Assemble a crisp character preview PNG for the Asset Dock card
  const prevW = 140;
  const prevH = 140;
  const prevRgba = new Uint8Array(prevW * prevH * 4);
  const blitPart = (name, dx, dy) => {
    const r = regions[name];
    const sub = cropRgba(sheetRgba, sheetW, sheetH, r.x, r.y, r.width, r.height);
    blitRgba(prevRgba, prevW, prevH, sub, r.width, r.height, dx, dy);
  };
  blitPart('cape', 26, 38);
  blitPart('leg_l', 42, 76);
  blitPart('leg_r', 66, 76);
  blitPart('arm_l', 24, 44);
  blitPart('torso', 38, 34);
  blitPart('head', 38, 2);
  blitPart('arm_r', 82, 44);
  blitPart('weapon', 84, 8);
  // Subtle bone joint indicators in preview corner
  drawCapsuleSegment(prevRgba, prevW, prevH, 70, 34, 70, 74, 2, cVisor);
  fs.writeFileSync(path.join(assetsDir, previewFile), encodeRgbaToPng(prevW, prevH, prevRgba));

  const texUrl = `/games-live/${projectId}/assets/${pngFile}`;
  const atlasUrl = `/games-live/${projectId}/assets/${atlasFile}`;
  const spineUrl = `/games-live/${projectId}/assets/${spineJsonFile}`;
  const previewUrl = `/games-live/${projectId}/assets/${previewFile}`;

  // Genuine Spine 4.1 JSON Skeleton with 4 full multi-bone keyframe animations!
  const spineDoc = {
    skeleton: {
      hash: `wing-spine-${stamp}`,
      spine: '4.1.24',
      x: -64,
      y: -72,
      width: 128,
      height: 144,
      images: './'
    },
    bones: [
      { name: 'root' },
      { name: 'hip', parent: 'root', x: 0, y: 12 },
      { name: 'cape', parent: 'hip', x: -4, y: -14 },
      { name: 'leg_l', parent: 'hip', x: -12, y: 12 },
      { name: 'leg_r', parent: 'hip', x: 12, y: 12 },
      { name: 'torso', parent: 'hip', x: 0, y: -8 },
      { name: 'head', parent: 'torso', x: 0, y: -34 },
      { name: 'arm_l', parent: 'torso', x: -22, y: -14 },
      { name: 'arm_r', parent: 'torso', x: 22, y: -14 },
      { name: 'weapon', parent: 'arm_r', x: 10, y: 8 }
    ],
    slots: [
      { name: 'cape', bone: 'cape', attachment: 'cape' },
      { name: 'leg_l', bone: 'leg_l', attachment: 'leg_l' },
      { name: 'leg_r', bone: 'leg_r', attachment: 'leg_r' },
      { name: 'arm_l', bone: 'arm_l', attachment: 'arm_l' },
      { name: 'torso', bone: 'torso', attachment: 'torso' },
      { name: 'head', bone: 'head', attachment: 'head' },
      { name: 'weapon', bone: 'weapon', attachment: 'weapon' },
      { name: 'arm_r', bone: 'arm_r', attachment: 'arm_r' }
    ],
    skins: [
      {
        name: 'default',
        attachments: {
          cape: { cape: { x: 0, y: 22, width: 58, height: 64 } },
          leg_l: { leg_l: { x: 0, y: 16, width: 22, height: 40 } },
          leg_r: { leg_r: { x: 0, y: 16, width: 22, height: 40 } },
          arm_l: { arm_l: { x: 0, y: 14, width: 20, height: 36 } },
          torso: { torso: { x: 0, y: 0, width: 42, height: 50 } },
          head: { head: { x: 0, y: -6, width: 44, height: 44 } },
          arm_r: { arm_r: { x: 0, y: 14, width: 20, height: 36 } },
          weapon: { weapon: { x: 6, y: -18, width: 34, height: 74 } }
        }
      }
    ],
    animations: {
      idle: {
        bones: {
          hip: {
            translate: [
              { time: 0, y: 0 },
              { time: 0.6, y: -3.5 },
              { time: 1.2, y: 0 }
            ]
          },
          head: {
            rotate: [
              { time: 0, value: -2 },
              { time: 0.6, value: 3 },
              { time: 1.2, value: -2 }
            ]
          },
          cape: {
            rotate: [
              { time: 0, value: -4 },
              { time: 0.6, value: 6 },
              { time: 1.2, value: -4 }
            ]
          },
          arm_l: {
            rotate: [
              { time: 0, value: 8 },
              { time: 0.6, value: -6 },
              { time: 1.2, value: 8 }
            ]
          },
          arm_r: {
            rotate: [
              { time: 0, value: -8 },
              { time: 0.6, value: 6 },
              { time: 1.2, value: -8 }
            ]
          }
        }
      },
      move: {
        bones: {
          hip: {
            translate: [
              { time: 0, y: 0 },
              { time: 0.15, y: -5 },
              { time: 0.3, y: 0 },
              { time: 0.45, y: -5 },
              { time: 0.6, y: 0 }
            ]
          },
          torso: {
            rotate: [
              { time: 0, value: 8 },
              { time: 0.3, value: 11 },
              { time: 0.6, value: 8 }
            ]
          },
          cape: {
            rotate: [
              { time: 0, value: -18 },
              { time: 0.3, value: -28 },
              { time: 0.6, value: -18 }
            ]
          },
          leg_l: {
            rotate: [
              { time: 0, value: 32 },
              { time: 0.3, value: -32 },
              { time: 0.6, value: 32 }
            ]
          },
          leg_r: {
            rotate: [
              { time: 0, value: -32 },
              { time: 0.3, value: 32 },
              { time: 0.6, value: -32 }
            ]
          },
          arm_l: {
            rotate: [
              { time: 0, value: -28 },
              { time: 0.3, value: 28 },
              { time: 0.6, value: -28 }
            ]
          },
          arm_r: {
            rotate: [
              { time: 0, value: 24 },
              { time: 0.3, value: -20 },
              { time: 0.6, value: 24 }
            ]
          }
        }
      },
      attack: {
        bones: {
          torso: {
            rotate: [
              { time: 0, value: -12 },
              { time: 0.12, value: 18 },
              { time: 0.36, value: 0 }
            ]
          },
          arm_r: {
            rotate: [
              { time: 0, value: -65 },
              { time: 0.12, value: 58 },
              { time: 0.36, value: -8 }
            ]
          },
          weapon: {
            rotate: [
              { time: 0, value: -30 },
              { time: 0.12, value: 42 },
              { time: 0.36, value: 0 }
            ]
          },
          cape: {
            rotate: [
              { time: 0, value: 12 },
              { time: 0.15, value: -32 },
              { time: 0.36, value: -4 }
            ]
          }
        }
      },
      hit: {
        bones: {
          hip: {
            translate: [
              { time: 0, x: 0 },
              { time: 0.08, x: -8 },
              { time: 0.25, x: 0 }
            ]
          },
          torso: {
            rotate: [
              { time: 0, value: 0 },
              { time: 0.08, value: -18 },
              { time: 0.25, value: 0 }
            ]
          }
        }
      }
    },
    _wingSpineMeta: {
      textureUrl: texUrl,
      atlasUrl,
      previewUrl,
      regions
    }
  };

  fs.writeFileSync(path.join(assetsDir, spineJsonFile), JSON.stringify(spineDoc, null, 2) + '\n', 'utf8');

  return {
    ok: true,
    format: 'spine-4.1',
    url: spineUrl,
    previewUrl,
    atlasUrl,
    textureUrl: texUrl,
    animations: ['idle', 'move', 'attack', 'hit'],
    boneCount: spineDoc.bones.length,
    provider: 'Wing Agent Spine 4.1 骨骼合成器'
  };
}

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

  function upsertSlot({ id, label, kind, url, previewUrl = null, spineMeta = null, animated = false }) {
    const existingIdx = (slotsDoc.slots || []).findIndex(s => s.id === id);
    const nextSlot = {
      ...(existingIdx >= 0 ? slotsDoc.slots[existingIdx] : { id, label, kind, prompt: `本地导入资产: ${label}` }),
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

  // CASE 1: Spine Skeletal Bundle (`*.atlas` + `*.json` + `*.png`)
  if (byExt.atlas.length > 0 && byExt.json.length > 0 && byExt.images.length > 0) {
    const atlasFileObj = byExt.atlas[0];
    const jsonFileObj = byExt.json[0];
    const imgFileObj = byExt.images[0];
    const stem = sanitizeFileStem(jsonFileObj.name.replace(/\.spine\.json$/i, ''));

    const savedPngName = `${stem}-${stamp}.png`;
    const savedAtlasName = `${stem}-${stamp}.atlas`;
    const savedSpineName = `${stem}-${stamp}.spine.json`;

    const imgBuf = decodeIncomingFileBuffer(imgFileObj);
    const atlasText = decodeIncomingFileBuffer(atlasFileObj).toString('utf8');
    const rawSpineJson = JSON.parse(decodeIncomingFileBuffer(jsonFileObj).toString('utf8'));
    const parsedAtlas = parseSpineAtlasText(atlasText);

    fs.writeFileSync(path.join(assetsDir, savedPngName), imgBuf);
    fs.writeFileSync(path.join(assetsDir, savedAtlasName), atlasText, 'utf8');

    const texUrl = `/games-live/${projectId}/assets/${savedPngName}`;
    const atlasUrl = `/games-live/${projectId}/assets/${savedAtlasName}`;
    const spineUrl = `/games-live/${projectId}/assets/${savedSpineName}`;

    rawSpineJson._wingSpineMeta = {
      textureUrl: texUrl,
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
      entries.slice(0, 12).forEach(([k, f], idx) => {
        const rect = f.frame || f;
        const fw = Number(rect.w || rect.width || 64);
        const fh = Number(rect.h || rect.height || 64);
        const fx = Number(rect.x || 0);
        const fy = Number(rect.y || 0);
        const subRgba = cropRgba(decoded.rgba, decoded.width, decoded.height, fx, fy, fw, fh);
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
      fs.writeFileSync(path.join(assetsDir, fname), decodeIncomingFileBuffer(f));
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
      fs.writeFileSync(path.join(assetsDir, fname), decodeIncomingFileBuffer(imgFile));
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
        fs.writeFileSync(layoutPath, JSON.stringify(layoutDoc, null, 2) + '\n', 'utf8');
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
      kind: 'audio',
      url: `/games-live/${projectId}/assets/${fname}`
    });
    importedItems.push({ type: 'audio', slot });
  }

  fs.writeFileSync(slotsPath, JSON.stringify(slotsDoc, null, 2) + '\n', 'utf8');
  return {
    ok: true,
    importedCount: importedItems.length,
    importedItems,
    slots: slotsDoc.slots
  };
}
