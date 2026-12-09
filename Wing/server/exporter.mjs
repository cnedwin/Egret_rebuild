// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing Multi-Target Commercial Exporter
 * 1. Standalone Single-File Playable HTML (embeds the game's Egret engine + full Wing SDK + tables + layout + MRAID/Playable CTA hooks)
 * 2. WeChat / Douyin Mini-Game Subpackaged Bundle (`project.config.json` + `<4MB` main pkg + `wx.createRewardedVideoAd` bridge)
 * 3. Clean Standard Egret 7 Source ZIP (Web + Mini-Game + AGENTS.md + llms.txt)
 */
import fs from 'node:fs';
import path from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { bundlePlayableProject, playableProjectIs3d } from './playable-bundle.mjs';
import { bundleModularTsProject, ENGINE_DECLARATIONS, listProjectSourceFiles } from './ts-modular.mjs';
import { projectOnly, shippedAssets } from './art-weight.mjs';
import { bakeProjectTextureAtlas } from './atlas-baker.mjs';
import {
  bootMeta,
  gamePlaysMusic,
  gameSlotKinds,
  normalizeSlots,
  slotSoundMap,
  slotStageUrl,
  validSegment
} from './play-preview.mjs';
import { generateEgret7WeappAdapterJs } from './weapp-adapter.mjs';

import { engineNotices } from './engine-notices.mjs';
import { SPINE_LICENSE_FILE, projectUsesSpine, spineRuntimeFiles } from './spine-runtime.mjs';
import { engineVersionOfDir } from './engine-versions.mjs';
import {
  codeFacts,
  gameIcon,
  readRelease,
  releaseBoot,
  releaseProblems,
  storeKit,
  webManifest
} from './release-kit.mjs';

/** Text set into a page's HTML, where it reads as text whatever it holds. */
function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]
  );
}

/** The game's name, summary and page language as its first language gives them, for the head of an exported page. */
function pageMeta(release, language, fallbackTitle) {
  const en = language === 'en';
  return {
    lang: en ? 'en' : 'zh-CN',
    title: (en ? release.name.en : release.name.zh) || release.name.zh || release.name.en || fallbackTitle,
    summary: (en ? release.summary.en : release.summary.zh) || release.summary.zh || ''
  };
}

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

/** Resolve a slot to an owned asset, preferring the file currently used on the stage. */
function browserSlotFile(slot, files) {
  const url = slotStageUrl(slot);
  const stageFile = typeof url === 'string' ? /^\.?\/(?:games-live\/[^/]+\/)?(assets\/[^?#]+)$/.exec(url)?.[1] : null;
  return [stageFile, slot.file].find(
    file =>
      typeof file === 'string' && file.startsWith('assets/') && file.split('/').every(validSegment) && files.has(file)
  );
}

export async function exportPlayableHtml({ projectDir, vendorDir, sdkPath }) {
  const project = JSON.parse(fs.readFileSync(path.join(projectDir, 'wing.project.json'), 'utf8'));
  const tuningDoc = readJsonIfExists(path.join(projectDir, 'tuning.json'), { parameters: [] });
  const tablesDoc = readJsonIfExists(path.join(projectDir, 'tables.json'), {});
  const layoutDoc = readJsonIfExists(path.join(projectDir, 'layout.json'), { overrides: {}, props: [] });
  const slotsDoc = readSlots(projectDir, project.mode);
  const modular = fs.existsSync(path.join(projectDir, 'src', 'main.ts'));
  const rawCode = modular ? '' : bundleModularTsProject(projectDir);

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
  const assetFiles = new Set(filesBelow(projectDir, 'assets'));
  for (const slot of slotsDoc.slots || []) {
    const file = browserSlotFile(slot, assetFiles);
    if (!file || file.endsWith('.sheet.json')) continue;
    const mime = inlineMime[path.extname(file).toLowerCase()] || 'image/png';
    inlineSlots[slot.id] = `data:${mime};base64,${fs.readFileSync(path.join(projectDir, file)).toString('base64')}`;
  }

  const is3D = modular
    ? playableProjectIs3d(projectDir, project.mode)
    : project.mode === '3d' || rawCode.includes('wingPlay3d');
  const engineFile = path.join(vendorDir, is3D ? 'egret3d/egret3d' : 'egret2d/egret2d');
  const engineJs = fs.readFileSync(engineFile + '.js', 'utf8').replace(/<\/script>/gi, '<\\/script>');

  const rawSdk =
    !modular && sdkPath && fs.existsSync(sdkPath)
      ? fs
          .readFileSync(sdkPath, 'utf8')
          .replace(/^export\s+async\s+function\s+wingPlay/m, 'async function wingPlay')
          .replace(/^export\s+async\s+function\s+wingPlay3d/m, 'async function wingPlay3d')
          .replace(/<\/script>/gi, '<\\/script>')
      : '';

  const standaloneGameCode = (
    modular
      ? await bundlePlayableProject({ projectDir, engineModulePath: engineFile + '.mjs', sdkPath })
      : rawCode.replace(/import\s*\{[^}]+\}\s*from\s*['"]\/runtime\/wing-sdk\.mjs['"];?/g, '')
  ).replace(/<\/script>/gi, '<\\/script>');

  // The page is the game's: its name, its summary, its icon and the link of its store, not the engine's.
  const release = readRelease(projectDir);
  const inlineBoot = {
    projectId: project.id,
    seed: `wing-${project.id}`,
    tuning: tuningMap,
    slots: inlineSlots,
    kinds: gameSlotKinds(projectDir),
    gameMusic: gamePlaysMusic(projectDir),
    sounds: slotSoundMap(slotsDoc.slots),
    tables: tablesDoc,
    layout: layoutDoc,
    ...bootMeta(projectDir, slotsDoc.slots),
    ...releaseBoot(release)
  };

  const icon = gameIcon(projectDir, release);
  const meta = pageMeta(release, inlineBoot.language, project.title);

  return `<!doctype html>
<html lang="${meta.lang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover" />
  <link rel="icon" type="${icon.mime}" href="data:${icon.mime};base64,${icon.bytes.toString('base64')}" />
  <title>${escapeHtml(meta.title)}</title>
  ${meta.summary ? `<meta name="description" content="${escapeHtml(meta.summary)}" />` : ''}
  <meta name="generator" content="Egret Engine 7, Egret Wing" />
  <style>
    html { margin: 0; padding: 0; width: 100%; height: 100%; background: #0B141B; }
    body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: transparent; }
  </style>
</head>
<body>
  <script type="application/json" id="egret-engine-notices">${JSON.stringify(
    Object.fromEntries(
      Object.entries({
        ...engineNotices(vendorDir),
        // The bundle of a modular game with a Spine character holds the official Spine runtime.
        ...(modular && sdkPath && projectUsesSpine(projectDir)
          ? { [SPINE_LICENSE_FILE]: spineRuntimeFiles(path.join(path.dirname(sdkPath), '..'))[SPINE_LICENSE_FILE] }
          : {})
      }).map(([name, data]) => [name, data.toString('utf8')])
    )
  ).replaceAll('<', '\\u003c')}</script>
  <script>${engineJs}</script>
  <script type="module">
    window.__WING_STANDALONE_EGRET__ = true;
    window.__WING_INLINE_BOOT__ = ${JSON.stringify(inlineBoot).replace(/<\/script>/gi, '<\\/script>')};
    window.triggerPlayableCta = function(url = ${JSON.stringify(release.storeUrl).replaceAll('<', '\\u003c')}) {
      if (window.mraid?.open && url) window.mraid.open(url);
      else if (window.FbPlayableAd?.onCTAClick) window.FbPlayableAd.onCTAClick();
      else if (window.ExitApi?.exit) window.ExitApi.exit();
      else if (window.playableSDK?.openAppStore) window.playableSDK.openAppStore();
      else if (url) window.open(url, '_blank');
    };
    ${rawSdk}
    ${standaloneGameCode}
  </script>
</body>
</html>`;
}

/**
 * The game as a WeChat or Douyin mini-game (`platform`), with the app id and rewarded-video unit the creator gave
 * for that platform in `release.json`; without an app id, the tourist id that only the platform's tools preview.
 */
export function exportWechatMiniGameZip({ projectDir, vendorDir, sdkPath, platform = 'wechat' }) {
  const project = JSON.parse(fs.readFileSync(path.join(projectDir, 'wing.project.json'), 'utf8'));
  const release = readRelease(projectDir);
  const ids = release[platform === 'douyin' ? 'douyin' : 'wechat'];
  const tuningDoc = readJsonIfExists(path.join(projectDir, 'tuning.json'), { parameters: [] });
  const tablesDoc = readJsonIfExists(path.join(projectDir, 'tables.json'), {});
  const layoutDoc = readJsonIfExists(path.join(projectDir, 'layout.json'), { overrides: {}, props: [] });
  const is3D = project.mode === '3d';
  const files = engineNotices(vendorDir);
  const engineVersion = engineVersionOfDir(vendorDir);

  files['project.config.json'] = strToU8(
    JSON.stringify(
      {
        description: release.summary.zh || release.name.zh || project.title,
        packOptions: { ignore: [] },
        setting: {
          urlCheck: false,
          es6: true,
          enhance: true,
          minified: true
        },
        compileType: 'game',
        libVersion: '3.5.0',
        appid: ids.appId || 'touristappid',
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

  // 2. 激励视频广告：广告单元 ID 来自 Wing 发布面板（release.json）；没有填写时不放广告，奖励直接发放
  const AD_UNIT_ID = ${JSON.stringify(ids.rewardedAdUnit)};
  g.__WING_WEAPP_REWARDED_AD__ = function({ placement, onReward, onSkip }) {
    if (!AD_UNIT_ID || !hostApi.createRewardedVideoAd) { if (onReward) onReward(); return; }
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
  files['game.js'] = strToU8(`// 微信/抖音小游戏真机启动入口 (Egret Engine ${engineVersion} + egret7-weapp-adapter)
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
      gameMusic: gamePlaysMusic(projectDir),
      sounds: slotSoundMap(slotsDoc.slots),
      tables: tablesDoc,
      layout: layoutDoc,
      ...bootMeta(projectDir, slotsDoc.slots),
      ...releaseBoot(release)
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
        engine: engineVersion,
        atlas: 'atlas-0.png',
        spriteCount: bakedAtlas.spriteCount,
        drawCallsAfter: 1
      },
      null,
      2
    )
  );
  if (fs.existsSync(assetsDir)) {
    // A player gets what the game uses: what its slots, code and tables name, and the atlas baked above. The style
    // picture and the art drawn to work from stay in the project.
    const shipped = shippedAssets(projectDir);
    for (const f of fs.readdirSync(assetsDir)) {
      if (f.endsWith('.svg')) continue; // Never ship raw DOM-dependent .svg into WeChat/Douyin JSVM!
      if (projectOnly(f) || (!shipped.has(f) && !/^atlas-0\.|\.baked\.png$/.test(f))) continue;
      const full = path.join(assetsDir, f);
      if (fs.statSync(full).isFile()) {
        files[`subpackages/assets/${f}`] = fs.readFileSync(full);
      }
    }
  }

  // What the creator still has to give before the package can be uploaded, for this platform and for every one.
  const label = platform === 'douyin' ? '抖音' : '微信';
  const missing = releaseProblems(release, gameIcon(projectDir, release), codeFacts(bundledGameCode)).filter(
    problem => problem.target === 'all' || problem.target === (platform === 'douyin' ? 'douyin' : 'wechat')
  );
  files['README-WECHAT.md'] = strToU8(
    [
      `# 《${release.name.zh || project.title}》${label}小游戏发布包 ${release.version}`,
      '',
      `1. 打开${label}开发者工具，点击「导入项目」，选择本目录。`,
      '2. 美术与音效在分包 `subpackages/assets/`，首包保持在 4MB 以内。',
      `3. AppID：${ids.appId || 'touristappid（只能在开发者工具里预览；上传前请在 Wing 的发布面板填写）'}。`,
      `4. 激励视频广告单元：${ids.rewardedAdUnit || '未填写（不放广告，奖励直接发放）'}。`,
      '5. 商店介绍、隐私说明和截图在源码包的 `store/` 目录。',
      ...(release.analyticsUrl
        ? [
            `6. 游戏会把匿名的游玩记录发到 ${release.analyticsUrl}：请把 ${new URL(release.analyticsUrl).host} 加入小游戏后台的 request 合法域名。`
          ]
        : []),
      ...(missing.length ? ['', '## 上传前还差', '', ...missing.map(problem => `- ${problem.text}`)] : [])
    ].join('\n') + '\n'
  );

  return Buffer.from(zipSync(files, { level: 6 }));
}

/** Every file under `dir/sub`, as paths from `dir` with forward slashes; links are not followed. */
function filesBelow(dir, sub) {
  if (!fs.lstatSync(path.join(dir, sub), { throwIfNoEntry: false })?.isDirectory()) return [];
  const found = [];
  const walk = (rel, depth) => {
    let entries = [];
    try {
      entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const name = rel + '/' + entry.name;
      if (entry.isDirectory() && depth < 8) walk(name, depth + 1);
      else if (entry.isFile()) found.push(name);
    }
  };
  walk(sub, 0);
  return found.sort();
}

/**
 * The game as a project of its own: its source, tests, tables, design and release, its art and sound under
 * `assets/` with each slot pointing at its file, the engine and Wing's runtime, a page that installs on a phone's
 * home screen with the game's own name and icon, and the store kit under `store/`. Served from the root of a site,
 * `index.html` plays the game as Wing's stage does.
 */
export async function exportProjectSourceZip({ projectDir, vendorDir, sdkPath }) {
  const project = JSON.parse(fs.readFileSync(path.join(projectDir, 'wing.project.json'), 'utf8'));
  const tuningDoc = readJsonIfExists(path.join(projectDir, 'tuning.json'), { parameters: [] });
  const tablesDoc = readJsonIfExists(path.join(projectDir, 'tables.json'), {});
  const layoutDoc = readJsonIfExists(path.join(projectDir, 'layout.json'), { overrides: {}, props: [] });
  const slotsDoc = readSlots(projectDir, project.mode);
  const modular = fs.existsSync(path.join(projectDir, 'src', 'main.ts'));
  const is3D = modular ? playableProjectIs3d(projectDir, project.mode) : project.mode === '3d';
  const engineMode = is3D ? 'egret3d' : 'egret2d';
  const engineModulePath = path.join(vendorDir, engineMode, engineMode + '.mjs');
  const engineArchivePath = 'vendor/egret/' + engineMode + '.mjs';
  const landscape = project.aspect !== '9:16';
  const files = engineNotices(vendorDir);
  const gameCode = modular
    ? await bundlePlayableProject({
        projectDir,
        engineModulePath,
        sdkPath,
        externalEngineUrl: './' + engineArchivePath
      })
    : bundleModularTsProject(projectDir);

  files['wing.project.json'] = fs.readFileSync(path.join(projectDir, 'wing.project.json'));
  files['tuning.json'] = strToU8(JSON.stringify(tuningDoc, null, 2));
  files['tables.json'] = strToU8(JSON.stringify(tablesDoc, null, 2));
  files['layout.json'] = strToU8(JSON.stringify(layoutDoc, null, 2));
  files['game.mjs'] = strToU8(gameCode);
  for (const sf of listProjectSourceFiles(projectDir)) {
    if (sf.path.startsWith('src/') || sf.path.startsWith('types/') || sf.path === 'tsconfig.json') {
      files[sf.path] = strToU8(sf.content);
    }
  }
  // The game's rule tests, its design, its plan, its slots and its release travel with its source.
  for (const name of filesBelow(projectDir, 'tests')) files[name] = fs.readFileSync(path.join(projectDir, name));
  for (const name of ['design.md', 'plan.json', 'wing.game.json', 'slots.json', 'release.json']) {
    const file = path.join(projectDir, name);
    if (fs.existsSync(file)) files[name] = fs.readFileSync(file);
  }
  // Its art and sound: a sprite sheet names its frames by the stage's addresses, which here are the page's own.
  const stageAssets = /\/games-live\/[^/"]+\/assets\//g;
  const assetFiles = new Set(filesBelow(projectDir, 'assets'));
  for (const name of assetFiles) {
    const bytes = fs.readFileSync(path.join(projectDir, name));
    files[name] = name.endsWith('.sheet.json')
      ? strToU8(bytes.toString('utf8').replace(stageAssets, './assets/'))
      : bytes;
  }
  // A modular project's types read the engine's declarations, so they travel with its source.
  if (modular) {
    for (const file of ENGINE_DECLARATIONS) {
      files['types/egret/' + path.basename(file)] = fs.readFileSync(path.join(vendorDir, file));
    }
  }
  files['runtime/wing-sdk.mjs'] = fs.readFileSync(sdkPath);
  // A Spine 4.3 character plays with the official Spine runtime, which the game then carries with its licence.
  if (projectUsesSpine(projectDir)) Object.assign(files, spineRuntimeFiles(path.join(path.dirname(sdkPath), '..')));
  files['vendor/egret/llms.txt'] = fs.readFileSync(path.join(vendorDir, 'egret2d/llms.txt'));
  files[engineArchivePath] = fs.readFileSync(engineModulePath);

  const biblePath = path.join(projectDir, '.wing', 'bible.md');
  if (fs.existsSync(biblePath)) files['DESIGN.md'] = fs.readFileSync(biblePath);

  files['AGENTS.md'] = strToU8(
    `# ${project.title} (Egret Engine 7)\n\n` +
      `- Entry: \`game.mjs\`, built from the modules of \`src/\`; rule tests in \`tests/\`\n` +
      `- Design: \`design.md\`; plan: \`plan.json\`\n` +
      `- Data tables: \`tables.json\`; feel parameters: \`tuning.json\`; level layout: \`layout.json\`\n` +
      `- Art and sound: \`assets/\`, each named by a slot of \`slots.json\`\n` +
      `- Store page, privacy note, icon and screenshots: \`store/\`; their source: \`release.json\`\n` +
      `- Engine API reference: \`vendor/egret/llms.txt\`\n`
  );

  files['wechat-minigame/game.json'] = strToU8(
    JSON.stringify(
      {
        deviceOrientation: landscape ? 'landscape' : 'portrait',
        showStatusBar: false
      },
      null,
      2
    )
  );

  // The page is the game's own: its name and icon, installable on a phone's home screen. The engine is credited in
  // the game's credits and in its notices, not over its picture.
  const release = readRelease(projectDir);
  const icon = gameIcon(projectDir, release);
  const boot = bootMeta(projectDir, slotsDoc.slots);
  const meta = pageMeta(release, boot.language, project.title);
  files[icon.name] = icon.bytes;
  files['manifest.webmanifest'] = strToU8(
    JSON.stringify(webManifest(release, icon, { landscape, lang: boot.language }), null, 2) + '\n'
  );
  Object.assign(files, storeKit(projectDir, { release, icon, facts: codeFacts(gameCode), landscape }));
  // For the person who unpacks it: how to play the game, put it on a site, and what goes to a store.
  files['README.md'] = strToU8(
    [
      `# ${release.name.zh || project.title}${release.name.en ? ` · ${release.name.en}` : ''} ${release.version}`,
      '',
      '## 中文',
      '',
      '- 试玩：在本目录运行一个静态网站服务（例如 `npx serve .`），用浏览器打开它的根地址。请通过 HTTP 打开 `index.html`。',
      '- 上线：把本目录的全部文件放到网站的根目录。手机浏览器可以把游戏添加到主屏幕（`manifest.webmanifest`）。',
      '- 小游戏：在 Egret Wing 的发布面板导出微信或抖音小游戏包。',
      '- 上架：`store/` 里有中英文商店介绍、隐私说明、图标和截图；它们来自 `release.json`。',
      '- 修改：源码在 `src/`，规则测试在 `tests/`，设计在 `design.md`，数值在 `tables.json` 和 `tuning.json`，美术与音效在 `assets/`。',
      '',
      '## English',
      '',
      '- Play: serve this folder as a static site (such as `npx serve .`) and open its root in a browser. Open `index.html` over HTTP.',
      '- Publish: put every file of this folder at the root of a site. A phone can add the game to its home screen (`manifest.webmanifest`).',
      '- Mini-games: export a WeChat or Douyin package from the publish panel of Egret Wing.',
      '- Stores: `store/` holds the store page and privacy note in Chinese and English, the icon and screenshots, written from `release.json`.',
      '- Change: the source is in `src/`, the rule tests in `tests/`, the design in `design.md`, the numbers in `tables.json` and `tuning.json`, the art and sound in `assets/`.',
      ''
    ].join('\n')
  );

  const pageSlots = {};
  for (const slot of slotsDoc.slots || []) {
    const file = browserSlotFile(slot, assetFiles);
    if (file) pageSlots[slot.id] = './' + file.split('/').map(encodeURIComponent).join('/');
  }
  const tuningMap = Object.fromEntries((tuningDoc.parameters || []).map(p => [p.key, p.value]));
  const pageBoot = {
    projectId: project.id,
    assetBase: './',
    seed: `wing-${project.id}`,
    tuning: tuningMap,
    slots: pageSlots,
    kinds: gameSlotKinds(projectDir),
    gameMusic: gamePlaysMusic(projectDir),
    sounds: slotSoundMap(slotsDoc.slots),
    tables: tablesDoc,
    layout: layoutDoc,
    ...boot,
    ...releaseBoot(release)
  };
  files['index.html'] = strToU8(`<!doctype html>
<html lang="${meta.lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
<title>${escapeHtml(meta.title)}</title>
${meta.summary ? `<meta name="description" content="${escapeHtml(meta.summary)}" />\n` : ''}<meta name="generator" content="Egret Engine 7, Egret Wing" />
<meta name="theme-color" content="#0B141B" />
<link rel="icon" type="${icon.mime}" href="./${icon.name}" />
${icon.mime === 'image/svg+xml' ? '' : `<link rel="apple-touch-icon" href="./${icon.name}" />\n`}<link rel="manifest" href="./manifest.webmanifest" />
</head>
<body style="margin:0;background:#0B141B;overflow:hidden;font-family:Inter,'Noto Sans SC','Microsoft YaHei UI',sans-serif">
<script>
  window.__WING_STANDALONE_EGRET__ = true;
  window.__WING_INLINE_BOOT__ = ${JSON.stringify(pageBoot).replace(/<\/script>/gi, '<\\/script>')};
</script>
<script type="module" src="./game.mjs"></script>
</body>
</html>\n`);

  return Buffer.from(zipSync(files, { level: 6 }));
}
