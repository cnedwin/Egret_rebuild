// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing Multi-Target Commercial Exporter
 * 1. Standalone Single-File Playable HTML (embeds Egret 7.0.6 + full Wing SDK + tables + layout + MRAID/Playable CTA hooks)
 * 2. WeChat / Douyin Mini-Game Subpackaged Bundle (`project.config.json` + `<4MB` main pkg + `wx.createRewardedVideoAd` bridge)
 * 3. Clean Standard Egret 7 Source ZIP (Web + Mini-Game + AGENTS.md + llms.txt)
 */
import fs from 'node:fs';
import path from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { bundleModularTsProject, ENGINE_DECLARATIONS, listProjectSourceFiles } from './ts-modular.mjs';
import { bakeProjectTextureAtlas } from './atlas-baker.mjs';
import { bootMeta, gameSlotKinds, normalizeSlots, slotSoundMap, slotStageUrl } from './play-preview.mjs';
import { generateEgret7WeappAdapterJs } from './weapp-adapter.mjs';

import { engineNotices } from './engine-notices.mjs';

function readJsonIfExists(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {}
  return fallback;
}

/** A project's slots as Wing reads them, whatever an AI called their parts. */
function readSlots(projectDir, mode) {
  const doc = readJsonIfExists(path.join(projectDir, 'slots.json'), { slots: [] });
  return { ...doc, slots: normalizeSlots(doc.slots, mode) };
}

export function exportPlayableHtml({ projectDir, vendorDir, sdkPath }) {
  const project = JSON.parse(fs.readFileSync(path.join(projectDir, 'wing.project.json'), 'utf8'));
  const tuningDoc = readJsonIfExists(path.join(projectDir, 'tuning.json'), { parameters: [] });
  const tablesDoc = readJsonIfExists(path.join(projectDir, 'tables.json'), {});
  const layoutDoc = readJsonIfExists(path.join(projectDir, 'layout.json'), { overrides: {}, props: [] });
  const slotsDoc = readSlots(projectDir, project.mode);
  const rawCode = bundleModularTsProject(projectDir);

  const tuningMap = {};
  for (const p of tuningDoc.parameters || []) tuningMap[p.key] = p.value;

  // Each slot's file travels inside the page, with the type the runtime reads it by: a picture, a sound or a model.
  const inlineMime = {
    '.svg': 'image/svg+xml',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.wav': 'audio/wav',
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.m4a': 'audio/mp4',
    '.glb': 'model/gltf-binary'
  };
  const inlineSlots = {};
  for (const s of slotsDoc.slots || []) {
    const url = slotStageUrl(s);
    if (url && url.startsWith('/games-live/') && !url.endsWith('.sheet.json')) {
      const rel = url.split('/assets/')[1];
      const diskFile = rel ? path.join(projectDir, 'assets', rel) : null;
      if (diskFile && fs.existsSync(diskFile)) {
        const mime = inlineMime[path.extname(diskFile).toLowerCase()] || 'image/png';
        inlineSlots[s.id] = `data:${mime};base64,${fs.readFileSync(diskFile).toString('base64')}`;
      }
    }
  }

  const is3D = project.mode === '3d' || rawCode.includes('wingPlay3d');
  const engineJs = fs
    .readFileSync(path.join(vendorDir, is3D ? 'egret3d/egret3d.js' : 'egret2d/egret2d.js'), 'utf8')
    .replace(/<\/script>/gi, '<\\/script>');

  const rawSdk =
    sdkPath && fs.existsSync(sdkPath)
      ? fs
          .readFileSync(sdkPath, 'utf8')
          .replace(/^export\s+async\s+function\s+wingPlay/m, 'async function wingPlay')
          .replace(/^export\s+async\s+function\s+wingPlay3d/m, 'async function wingPlay3d')
          .replace(/<\/script>/gi, '<\\/script>')
      : '';

  const standaloneGameCode = rawCode
    .replace(/import\s*\{[^}]+\}\s*from\s*['"]\/runtime\/wing-sdk\.mjs['"];?/g, '')
    .replace(/<\/script>/gi, '<\\/script>');

  const inlineBoot = {
    projectId: project.id,
    seed: `wing-${project.id}`,
    tuning: tuningMap,
    slots: inlineSlots,
    kinds: gameSlotKinds(projectDir),
    sounds: slotSoundMap(slotsDoc.slots),
    tables: tablesDoc,
    layout: layoutDoc,
    ...bootMeta(projectDir, slotsDoc.slots)
  };

  const brandSvgDir = path.resolve(path.dirname(sdkPath), '..', 'brand', 'svg');
  const faviconSvgPath = path.join(brandSvgDir, 'egret7-favicon.svg');
  const faviconDataUri = fs.existsSync(faviconSvgPath)
    ? `data:image/svg+xml;base64,${fs.readFileSync(faviconSvgPath).toString('base64')}`
    : '';

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover" />
  ${faviconDataUri ? `<link rel="icon" type="image/svg+xml" href="${faviconDataUri}" />` : ''}
  <title>${project.title} · 基于白鹭引擎 7 制作 (Built with Egret 7)</title>
  <style>
    html { margin: 0; padding: 0; width: 100%; height: 100%; background: #0B141B; }
    body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: transparent; }
  </style>
</head>
<body>
  <script type="application/json" id="egret-engine-notices">${JSON.stringify(
    Object.fromEntries(Object.entries(engineNotices()).map(([name, data]) => [name, data.toString('utf8')]))
  ).replaceAll('<', '\\u003c')}</script>
  <script>${engineJs}</script>
  <script type="module">
    window.__WING_STANDALONE_EGRET__ = true;
    window.__WING_INLINE_BOOT__ = ${JSON.stringify(inlineBoot).replace(/<\/script>/gi, '<\\/script>')};
    window.triggerPlayableCta = function(url = 'https://github.com/cnedwin/Egret_rebuild') {
      if (window.mraid?.open) window.mraid.open(url);
      else if (window.FbPlayableAd?.onCTAClick) window.FbPlayableAd.onCTAClick();
      else if (window.ExitApi?.exit) window.ExitApi.exit();
      else if (window.playableSDK?.openAppStore) window.playableSDK.openAppStore();
      else window.open(url, '_blank');
    };
    ${rawSdk}
    ${standaloneGameCode}
  </script>
</body>
</html>`;
}

export function exportWechatMiniGameZip({ projectDir, vendorDir, sdkPath }) {
  const project = JSON.parse(fs.readFileSync(path.join(projectDir, 'wing.project.json'), 'utf8'));
  const tuningDoc = readJsonIfExists(path.join(projectDir, 'tuning.json'), { parameters: [] });
  const tablesDoc = readJsonIfExists(path.join(projectDir, 'tables.json'), {});
  const layoutDoc = readJsonIfExists(path.join(projectDir, 'layout.json'), { overrides: {}, props: [] });
  const is3D = project.mode === '3d';
  const files = engineNotices();

  files['project.config.json'] = strToU8(
    JSON.stringify(
      {
        description: `${project.title} · Egret Engine 7.0.6 微信小游戏工程`,
        packOptions: { ignore: [] },
        setting: {
          urlCheck: false,
          es6: true,
          enhance: true,
          minified: true
        },
        compileType: 'game',
        libVersion: '3.5.0',
        appid: 'touristappid',
        projectname: project.id
      },
      null,
      2
    )
  );

  files['game.json'] = strToU8(
    JSON.stringify(
      {
        deviceOrientation: project.aspect === '9:16' ? 'portrait' : 'landscape',
        showStatusBar: false,
        networkTimeout: { request: 10000, downloadFile: 10000 },
        subpackages: [{ name: 'assets_subpkg', root: 'subpackages/assets/' }]
      },
      null,
      2
    )
  );

  files['weapp-commercial-bridge.js'] = strToU8(`// Egret Wing 微信/抖音小游戏商业化与存储自动桥接层
(function() {
  const g = typeof GameGlobal !== 'undefined' ? GameGlobal : window;
  const hostApi = typeof wx !== 'undefined' ? wx : (typeof tt !== 'undefined' ? tt : null);
  if (!hostApi) return;

  // 1. 持久化存档桥接至 wx.getStorageSync / wx.setStorageSync
  if (typeof g.localStorage === 'undefined') {
    g.localStorage = {
      getItem: (k) => { try { return hostApi.getStorageSync(k) || null; } catch { return null; } },
      setItem: (k, v) => { try { hostApi.setStorageSync(k, String(v)); } catch {} },
      removeItem: (k) => { try { hostApi.removeStorageSync(k); } catch {} }
    };
  }

  // 2. 激励视频广告自动桥接 (填入真实 adUnitId 即可上线变现)
  const AD_UNIT_ID = 'adunit-replace-with-your-wechat-slot-id';
  g.__WING_WEAPP_REWARDED_AD__ = function({ placement, onReward, onSkip }) {
    if (!hostApi.createRewardedVideoAd) { if (onReward) onReward(); return; }
    const videoAd = hostApi.createRewardedVideoAd({ adUnitId: AD_UNIT_ID });
    const handleClose = (res) => {
      videoAd.offClose(handleClose);
      if (res && res.isEnded || res === undefined) { if (onReward) onReward(); }
      else { if (onSkip) onSkip(); }
    };
    videoAd.onClose(handleClose);
    videoAd.show().catch(() => {
      videoAd.load().then(() => videoAd.show()).catch(() => { if (onSkip) onSkip(); });
    });
  };
})();
`);

  // Pre-bake all `.svg` & loose sprites into standard `atlas-0.png` + `.baked.png` (100% WeChat/Douyin JSVM DOM-free!)
  const bakedAtlas = bakeProjectTextureAtlas(projectDir, project.id);
  const slotsDoc = readSlots(projectDir, project.mode);
  const weappSlotMap = {};
  for (const s of slotsDoc.slots || []) {
    const url = slotStageUrl(s);
    if (typeof url === 'string' && url.includes('/assets/')) {
      let rel = url.split('/assets/')[1];
      if (bakedAtlas.bakedSvgMap?.[rel]) rel = bakedAtlas.bakedSvgMap[rel];
      weappSlotMap[s.id] = `subpackages/assets/${rel}`;
    }
  }

  // 1. Official Egret 7.0.6 WeChat / Douyin JSVM Adapter (Primary Canvas Reservation + Fonts + ImageBitmap + Capsule Safe-Area + Touch->Pointer)
  files['egret7-weapp-adapter.js'] = strToU8(generateEgret7WeappAdapterJs());

  // 2. Engine UMD Bundle with explicit globalThis.Egret & CommonJS exports binding
  const engineUmdRaw = fs.readFileSync(
    path.join(vendorDir, is3D ? 'egret3d/egret3d.js' : 'egret2d/egret2d.js'),
    'utf8'
  );
  files['vendor/egret.js'] = strToU8(
    `${engineUmdRaw}\nglobalThis.Egret = Egret;\nif (typeof window !== 'undefined') window.Egret = Egret;\nif (typeof module !== 'undefined') module.exports = Egret;\n`
  );

  // 3. Self-contained CommonJS-compatible Wing SDK + Modular Game Bundle (`wing-bundle.js`)
  const rawSdk =
    sdkPath && fs.existsSync(sdkPath)
      ? fs
          .readFileSync(sdkPath, 'utf8')
          .replace(/^export\s+async\s+function\s+wingPlay/m, 'async function wingPlay')
          .replace(/^export\s+async\s+function\s+wingPlay3d/m, 'async function wingPlay3d')
      : '';
  const bundledGameCode = bundleModularTsProject(projectDir).replace(
    /import\s*\{[^}]+\}\s*from\s*['"]\/runtime\/wing-sdk\.mjs['"];?/g,
    ''
  );

  files['wing-bundle.js'] = strToU8(
    `// Auto-compiled CommonJS Mini-Game Runtime & Stage Bundle (Zero ESM Dynamic Import Required)\n` +
      `globalThis.__WING_STANDALONE_EGRET__ = true;\n` +
      `if (typeof window !== 'undefined') window.__WING_STANDALONE_EGRET__ = true;\n` +
      `${rawSdk}\n` +
      `(async () => {\n${bundledGameCode}\n})().catch(err => console.error('[Egret7 MiniGame Boot Error]', err));\n`
  );

  // 4. Pure CommonJS `game.js` Entry Point (100% WeChat DevTools & Douyin IDE Compatible)
  const tuningMap = Object.fromEntries((tuningDoc.parameters || []).map(p => [p.key, p.value]));
  files['game.js'] = strToU8(`// 微信/抖音小游戏真机启动入口 (Egret Engine 7.0.6 + egret7-weapp-adapter)
require('./egret7-weapp-adapter.js');
require('./weapp-commercial-bridge.js');
require('./vendor/egret.js');

const g = typeof GameGlobal !== 'undefined' ? GameGlobal : globalThis;
g.__WING_INLINE_BOOT__ = ${JSON.stringify(
    {
      projectId: project.id,
      seed: `wing-${project.id}`,
      tuning: tuningMap,
      slots: weappSlotMap,
      kinds: gameSlotKinds(projectDir),
      sounds: slotSoundMap(slotsDoc.slots),
      tables: tablesDoc,
      layout: layoutDoc,
      ...bootMeta(projectDir, slotsDoc.slots)
    },
    null,
    2
  )};
if (typeof window !== 'undefined') window.__WING_INLINE_BOOT__ = g.__WING_INLINE_BOOT__;

const hostApi = typeof wx !== 'undefined' ? wx : (typeof tt !== 'undefined' ? tt : null);
if (hostApi && typeof hostApi.loadSubpackage === 'function') {
  hostApi.loadSubpackage({
    name: 'assets_subpkg',
    complete: function() { require('./wing-bundle.js'); }
  });
} else {
  require('./wing-bundle.js');
}
`);

  files['tables.json'] = strToU8(JSON.stringify(tablesDoc, null, 2));
  files['layout.json'] = strToU8(JSON.stringify(layoutDoc, null, 2));
  files['tuning.json'] = strToU8(JSON.stringify(tuningDoc, null, 2));
  files['slots.weapp.json'] = strToU8(
    JSON.stringify({ slots: weappSlotMap, atlas: 'subpackages/assets/atlas-0.json' }, null, 2)
  );

  // Place pre-baked PNG atlas & audio assets into `subpackages/assets/` (<4MB main package + ZERO raw .svg files!)
  const assetsDir = path.join(projectDir, 'assets');
  files['subpackages/assets/manifest.json'] = strToU8(
    JSON.stringify(
      {
        subpackage: 'assets_subpkg',
        engine: '7.0.6',
        atlas: 'atlas-0.png',
        spriteCount: bakedAtlas.spriteCount,
        drawCallsAfter: 1
      },
      null,
      2
    )
  );
  if (fs.existsSync(assetsDir)) {
    for (const f of fs.readdirSync(assetsDir)) {
      if (f.endsWith('.svg')) continue; // Never ship raw DOM-dependent .svg into WeChat/Douyin JSVM!
      const full = path.join(assetsDir, f);
      if (fs.statSync(full).isFile()) {
        files[`subpackages/assets/${f}`] = fs.readFileSync(full);
      }
    }
  }

  files['README-WECHAT.md'] = strToU8(
    `# 《${project.title}》微信 / 抖音小游戏商业发布包\n\n` +
      `1. 打开 **微信开发者工具** 或 **抖音开发者工具**，点击「导入项目」并选择本解压目录；\n` +
      `2. 首包已自动剥离重型美术音视频至 \`subpackages/assets/\`（严守首包 \`<4MB\` 规范）；\n` +
      `3. 打开 \`weapp-commercial-bridge.js\` 将 \`AD_UNIT_ID\` 替换为你的真实流量主激励视频单元 ID 即可正式商业变现！\n`
  );

  return Buffer.from(zipSync(files, { level: 6 }));
}

export function exportProjectSourceZip({ projectDir, vendorDir, sdkPath }) {
  const project = JSON.parse(fs.readFileSync(path.join(projectDir, 'wing.project.json'), 'utf8'));
  const tuningDoc = readJsonIfExists(path.join(projectDir, 'tuning.json'), { parameters: [] });
  const tablesDoc = readJsonIfExists(path.join(projectDir, 'tables.json'), {});
  const layoutDoc = readJsonIfExists(path.join(projectDir, 'layout.json'), { overrides: {}, props: [] });
  const is3D = project.mode === '3d';
  const files = engineNotices();

  files['wing.project.json'] = fs.readFileSync(path.join(projectDir, 'wing.project.json'));
  files['tuning.json'] = strToU8(JSON.stringify(tuningDoc, null, 2));
  files['tables.json'] = strToU8(JSON.stringify(tablesDoc, null, 2));
  files['layout.json'] = strToU8(JSON.stringify(layoutDoc, null, 2));
  files['game.mjs'] = strToU8(bundleModularTsProject(projectDir));
  for (const sf of listProjectSourceFiles(projectDir)) {
    if (sf.path.startsWith('src/') || sf.path.startsWith('types/') || sf.path === 'tsconfig.json') {
      files[sf.path] = strToU8(sf.content);
    }
  }
  // A modular project's types read the engine's declarations, so they travel with its source.
  if (fs.existsSync(path.join(projectDir, 'src', 'main.ts'))) {
    for (const file of ENGINE_DECLARATIONS) {
      files['types/egret/' + path.basename(file)] = fs.readFileSync(path.join(vendorDir, file));
    }
  }
  files['runtime/wing-sdk.mjs'] = fs.readFileSync(sdkPath);
  files['vendor/egret/llms.txt'] = fs.readFileSync(path.join(vendorDir, 'egret2d/llms.txt'));
  files[is3D ? 'vendor/egret/egret3d.mjs' : 'vendor/egret/egret2d.mjs'] = fs.readFileSync(
    path.join(vendorDir, is3D ? 'egret3d/egret3d.mjs' : 'egret2d/egret2d.mjs')
  );

  const biblePath = path.join(projectDir, '.wing', 'bible.md');
  if (fs.existsSync(biblePath)) files['DESIGN.md'] = fs.readFileSync(biblePath);

  files['AGENTS.md'] = strToU8(
    `# ${project.title} (Egret Engine 7.0.6 Commercial Project)\n\n` +
      `- Entry & Scene Router: \`game.mjs\`\n` +
      `- Data Tables (Monsters/Upgrades/Waves): \`tables.json\`\n` +
      `- Visual Level Layout & Placed Props: \`layout.json\`\n` +
      `- Live Feel Parameters: \`tuning.json\`\n` +
      `- Engine API Reference: \`vendor/egret/llms.txt\`\n`
  );

  files['wechat-minigame/game.json'] = strToU8(
    JSON.stringify(
      {
        deviceOrientation: project.aspect === '9:16' ? 'portrait' : 'landscape',
        showStatusBar: false
      },
      null,
      2
    )
  );

  const brandDir = path.resolve(path.dirname(sdkPath), '..', 'brand');
  const favPath = path.join(brandDir, 'svg', 'egret7-favicon.svg');
  const compactRevPath = path.join(brandDir, 'svg', 'egret7-compact-mark-reverse.svg');
  const horizZhRevPath = path.join(brandDir, 'svg', 'egret7-horizontal-zh-reverse.svg');
  const horizEnRevPath = path.join(brandDir, 'svg', 'egret7-horizontal-en-reverse.svg');
  if (fs.existsSync(favPath)) files['brand/egret7-favicon.svg'] = fs.readFileSync(favPath);
  if (fs.existsSync(compactRevPath)) files['brand/egret7-compact-mark-reverse.svg'] = fs.readFileSync(compactRevPath);
  if (fs.existsSync(horizZhRevPath)) files['brand/egret7-horizontal-zh-reverse.svg'] = fs.readFileSync(horizZhRevPath);
  if (fs.existsSync(horizEnRevPath)) files['brand/egret7-horizontal-en-reverse.svg'] = fs.readFileSync(horizEnRevPath);

  const tuningMap = Object.fromEntries((tuningDoc.parameters || []).map(p => [p.key, p.value]));
  files['index.html'] = strToU8(`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<link rel="icon" type="image/svg+xml" href="./brand/egret7-favicon.svg" />
<title>${project.title} · 基于白鹭引擎 7 制作</title>
</head>
<body style="margin:0;background:#0B141B;overflow:hidden;font-family:Inter,'Noto Sans SC','Microsoft YaHei UI',sans-serif">
<script>
  window.__WING_INLINE_BOOT__ = ${JSON.stringify({
    projectId: project.id,
    tuning: tuningMap,
    slots: {},
    tables: tablesDoc,
    layout: layoutDoc,
    ...bootMeta(projectDir)
  })};
</script>
<script type="module" src="./game.mjs"></script>
<footer style="position:fixed;left:0;right:0;bottom:0;z-index:20;padding:4px 12px;background:rgba(11,20,27,0.88);border-top:1px solid rgba(242,247,247,0.14);display:flex;align-items:center;justify-content:center;gap:8px;pointer-events:none">
  <img src="./brand/egret7-compact-mark-reverse.svg" alt="白鹭引擎 7" style="width:24px;height:24px;object-fit:contain" />
  <span style="font-size:11px;color:#F2F7F7;letter-spacing:0.04em">基于白鹭引擎 7 制作 · Built with Egret 7</span>
</footer>
</body>
</html>\n`);

  return Buffer.from(zipSync(files, { level: 6 }));
}
