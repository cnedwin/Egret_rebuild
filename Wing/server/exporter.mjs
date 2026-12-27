// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing Multi-Target Commercial Exporter
 * 1. Standalone Single-File Playable HTML (embeds the game's Egret engine + full Wing SDK + tables + layout + MRAID/Playable CTA hooks)
 * 2. WeChat / Douyin Mini-Game Subpackaged Bundle (`project.config.json` + asset subpackage + `wx.createRewardedVideoAd` bridge)
 * 3. Clean Standard Egret 7 Source ZIP (Web + Mini-Game + AGENTS.md + llms.txt)
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { buildSync, transformSync } from 'esbuild';
import { zipSync, strToU8 } from 'fflate';
import { tokenizer } from 'acorn';
import { gameTextureBytes } from './studio-texture.mjs';
import { createHash } from 'node:crypto';
import { bundlePlayableProject, playableProjectIs3d } from './playable-bundle.mjs';
import { maxModelBytes } from './model-lod.mjs';
import { slotLevels } from './slot-lod.mjs';
import { allShadersTranslated, makesShadersItself, withoutShaderCompiler } from './shader-compiler-part.mjs';
import { mentionsShaders } from './shader-source.mjs';
import { bundleModularTsProject, ENGINE_DECLARATIONS, listProjectSourceFiles } from './ts-modular.mjs';
import { connectWechatPlatform } from './weapp-platform.mjs';
import { createWechatPacks, readWechatLoading } from './weapp-loading.mjs';
import { wechatAssets } from './weapp-assets.mjs';
import { OPEN_DATA_ROOT, OPEN_DATA_SOURCE, openDataFiles, openDataNames } from './weapp-open-data.mjs';
import {
  bootMeta,
  gamePlaysMusic,
  gameSlotKinds,
  normalizeSlots,
  projectTables,
  slotSoundMap,
  slotStageUrl,
  validSegment
} from './play-preview.mjs';
import { generateEgret7WeappAdapterJs } from './weapp-adapter.mjs';

import { engineNotices } from './engine-notices.mjs';
import { bonesModules, projectUsesBones } from './playable-bundle.mjs';
import { SPINE_LICENSE_FILE, projectUsesSpine, spineLicense, spineRuntimeFiles } from './spine-runtime.mjs';
import { engineVersionOfDir } from './engine-versions.mjs';
import { projectFile } from './project-modules.mjs';
import { sensesOf } from './native-project.mjs';
import { referenceGuard, withoutPictures } from './design-folder.mjs';
import {
  codeFacts,
  gameIcon,
  namedServers,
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

// Match the SDK's case-insensitive role suffix without changing the path on disk.
const roleKind = file => /\.(spine|bones)\.json$/i.exec(file)?.[1].toLowerCase();

/** Resolve a slot to an owned asset, preferring the file currently used on the stage. */
function browserSlotFile(slot, files) {
  const url = slotStageUrl(slot);
  const stageFile =
    typeof url === 'string' ? /^(?:\/games-live\/[^/]+\/|\.?\/)?(assets\/[^?#]+)(?:[?#].*)?$/.exec(url)?.[1] : null;
  return [stageFile, slot.file].find(
    file =>
      typeof file === 'string' && file.startsWith('assets/') && file.split('/').every(validSegment) && files.has(file)
  );
}

// Dropping a picture on the canvas records its URL on the prop, separately from the slot.
function browserLayout(layout, files, publish) {
  if (!Array.isArray(layout?.props)) return layout;
  return {
    ...layout,
    props: layout.props.map(prop => {
      if (prop?.kind !== 'custom-sprite') return prop;
      const file = browserSlotFile({ url: prop.imageUrl }, files);
      return file ? { ...prop, imageUrl: publish(file) } : prop;
    })
  };
}

// Resolve only complete project-local PNG literals in the built game. Scanning tokens keeps
// comments from pulling unused pictures into the standalone page.
function directPngFiles(code, owner, files) {
  const result = new Set(),
    root = '/games-live/' + encodeURIComponent(owner) + '/';
  for (const token of tokenizer(code, { ecmaVersion: 'latest', sourceType: 'module' })) {
    if (!['string', 'template'].includes(token.type.label) || typeof token.value !== 'string') continue;
    // Acorn also emits a template token for each fragment of an interpolated URI.
    if (token.type.label === 'template' && (code[token.start - 1] !== '`' || code[token.end] !== '`')) continue;
    const value = token.value;
    const file = (value.startsWith(root) ? value.slice(root.length) : value.replace(/^\.\//, '')).split(/[?#]/, 1)[0];
    if (!/^assets\/.+\.png$/i.test(file)) continue;
    let name;
    try {
      name = decodeURIComponent(file);
    } catch {
      continue;
    }
    if (name.split('/').every(validSegment) && files.has(name)) result.add(name);
  }
  return result;
}

// Project aspect ratios take precedence over legacy stage dimensions.
export function exportOrientation(project) {
  const ratio =
    typeof project.aspect === 'string' && /^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*$/.exec(project.aspect);
  if (ratio) {
    const width = Number(ratio[1]),
      height = Number(ratio[2]);
    if (Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0)
      return height > width ? 'portrait' : 'landscape';
  }
  return Number(project.height) > Number(project.width) ? 'portrait' : 'landscape';
}

export async function exportPlayableHtml({ projectDir, vendorDir, sdkPath, offlineApp = false }) {
  const project = JSON.parse(fs.readFileSync(path.join(projectDir, 'wing.project.json'), 'utf8'));
  const tuningDoc = readJsonIfExists(path.join(projectDir, 'tuning.json'), { parameters: [] });
  const tablesDoc = projectTables(projectDir);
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
  const guard = referenceGuard(projectDir);
  const inlineSlots = {};
  const assetFiles = new Set(filesBelow(projectDir, 'assets'));
  const fileDataUrl = relFile => {
    const ext = path.extname(relFile).toLowerCase();
    const mime = inlineMime[ext] || (ext === '.json' ? 'application/json' : 'image/png');
    const original = fs.readFileSync(path.join(projectDir, relFile));
    guard.check(relFile, original);
    const bytes = ext === '.png' ? gameTextureBytes(original) : original;
    return `data:${mime};base64,${bytes.toString('base64')}`;
  };
  const inlineStageAssetRefs = jsonText =>
    jsonText.replace(/(?:\/games-live\/[^/"]+\/|\.?\/)?(assets\/[^"'\s?#]+)/g, (full, rel) =>
      assetFiles.has(rel) ? fileDataUrl(rel) : full
    );
  for (const slot of slotsDoc.slots || []) {
    const file = browserSlotFile(slot, assetFiles);
    if (!file) continue;
    const kind = roleKind(file);
    if (kind || /\.sheet\.json$/i.test(file)) {
      try {
        const rawJson = fs.readFileSync(path.join(projectDir, file), 'utf8');
        const hydrated = inlineStageAssetRefs(rawJson);
        inlineSlots[slot.id] =
          `data:application/json;base64,${Buffer.from(hydrated, 'utf8').toString('base64')}` +
          (kind ? `#role.${kind}.json` : '#sprite.sheet.json');
      } catch (error) {
        if (error?.code === 'REFERENCE_COPY') throw error;
      }
      continue;
    }
    inlineSlots[slot.id] = fileDataUrl(file);
  }

  const is3D = modular
    ? playableProjectIs3d(projectDir, project.mode)
    : project.mode === '3d' || rawCode.includes('wingPlay3d');
  const engineFile = path.join(vendorDir, is3D ? 'egret3d/egret3d' : 'egret2d/egret2d');

  let rawSdk =
    !modular && sdkPath && fs.existsSync(sdkPath)
      ? fs
          .readFileSync(sdkPath, 'utf8')
          .replace(/^export\s+async\s+function\s+wingPlay/m, 'async function wingPlay')
          .replace(/^export\s+async\s+function\s+wingPlay3d/m, 'async function wingPlay3d')
          .replace(/<\/script>/gi, '<\\/script>')
      : '';

  if (rawSdk) {
    rawSdk = embedBones(rawSdk, sdkPath, projectDir);
    if (projectUsesSpine(projectDir)) {
      const player = buildSync({
        entryPoints: [path.join(path.dirname(sdkPath), 'spine-player.mjs')],
        bundle: true,
        write: false,
        format: 'iife',
        globalName: 'wingSpinePlayer',
        legalComments: 'inline'
      }).outputFiles[0].text;
      rawSdk = player + rawSdk.replace("import('./spine-player.mjs')", 'Promise.resolve(wingSpinePlayer)');
    }
    rawSdk = rawSdk.replace(/<\/script>/gi, '<\\/script>');
  }
  const shaderNotes = [];
  const standaloneGameCode = (
    modular
      ? await bundlePlayableProject({ projectDir, engineModulePath: engineFile + '.mjs', sdkPath, shaderNotes })
      : rawCode.replace(/import\s*\{[^}]+\}\s*from\s*['"]\/runtime\/wing-sdk\.mjs['"];?/g, '')
  ).replace(/<\/script>/gi, '<\\/script>');

  // The translator of custom shaders stays behind when the build translated all there are.
  const isTranslated = modular
    ? allShadersTranslated(shaderNotes)
    : !mentionsShaders(rawCode) && !makesShadersItself(rawCode);
  const engineSource = fs.readFileSync(engineFile + '.js', 'utf8');
  const engineJs = (isTranslated ? withoutShaderCompiler(engineSource) : engineSource).replace(
    /<\/script>/gi,
    '<\\/script>'
  );

  // The page is the game's: its name, its summary, its icon and the link of its store, not the engine's.
  const release = readRelease(projectDir);
  if (offlineApp && release.egs) throw new Error('离线应用不能访问 EGS，请使用支持网络的发布目标。');
  const direct = directPngFiles(standaloneGameCode, project.id, assetFiles);
  const inlineBoot = {
    projectId: project.id,
    ...(direct.size ? { textureFiles: Object.fromEntries([...direct].map(file => [file, fileDataUrl(file)])) } : {}),
    seed: `wing-${project.id}`,
    tuning: tuningMap,
    slots: inlineSlots,
    ...(is3D &&
      (await slotLevels(inlineSlots, (_id, url) => {
        const prefix = 'data:model/gltf-binary;base64,';
        if (!url.startsWith(prefix) || url.length > prefix.length + 4 * Math.ceil(maxModelBytes / 3)) return null;
        return Buffer.from(url.slice(prefix.length), 'base64');
      }))),
    kinds: gameSlotKinds(projectDir),
    gameMusic: gamePlaysMusic(projectDir),
    sounds: slotSoundMap(slotsDoc.slots),
    tables: tablesDoc,
    layout: browserLayout(layoutDoc, assetFiles, fileDataUrl),
    ...bootMeta(projectDir, slotsDoc.slots),
    ...(offlineApp ? { version: release.version } : releaseBoot(release))
  };

  const icon = gameIcon(projectDir, release);
  guard.check(icon.name, icon.bytes);
  const meta = pageMeta(release, inlineBoot.language, project.title);

  return `<!doctype html>
<html lang="${meta.lang}">
<head>
  <meta charset="utf-8" />${offlineApp ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data: blob:; worker-src blob:; connect-src data: blob:">` : ''}
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover" />
  <link rel="icon" type="${icon.mime}" href="data:${icon.mime};base64,${icon.bytes.toString('base64')}" />
  <title>${escapeHtml(meta.title)}</title>
  ${meta.summary ? `<meta name="description" content="${escapeHtml(meta.summary)}" />` : ''}
  <meta name="generator" content="Egret Engine 7, Egret Wing" />
  <style>
    html { margin: 0; padding: 0; width: 100%; height: 100%; background: #0B141B; }
    canvas { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
    body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: transparent; }
  </style>
</head>
<body>
  <script type="application/json" id="egret-engine-notices">${JSON.stringify(
    Object.fromEntries(
      Object.entries({
        ...engineNotices(vendorDir),
        // The bundle of a modular game with a Spine character holds the official Spine runtime.
        ...(sdkPath && projectUsesSpine(projectDir)
          ? { [SPINE_LICENSE_FILE]: spineRuntimeFiles(path.join(path.dirname(sdkPath), '..'))[SPINE_LICENSE_FILE] }
          : {})
      }).map(([name, data]) => [name, data.toString('utf8')])
    )
  ).replaceAll('<', '\\u003c')}</script>
  <script>${engineJs}</script>
  <script type="module">
    window.__WING_STANDALONE_EGRET__ = true;
    window.__WING_INLINE_BOOT__ = ${JSON.stringify(inlineBoot).replaceAll('<', '\\u003c')};
    ${
      offlineApp
        ? 'window.triggerPlayableCta = () => {};'
        : `window.triggerPlayableCta = function(url = ${JSON.stringify(release.storeUrl).replaceAll('<', '\\u003c')}) {
      if (window.mraid?.open && url) window.mraid.open(url);
      else if (window.FbPlayableAd?.onCTAClick) window.FbPlayableAd.onCTAClick();
      else if (window.ExitApi?.exit) window.ExitApi.exit();
      else if (window.playableSDK?.openAppStore) window.playableSDK.openAppStore();
      else if (url) window.open(url, '_blank');
    };`
    }
    ${rawSdk}
    ${standaloneGameCode}
  </script>
</body>
</html>`;
}

// Keep the public ZIP API synchronous. The existing async esbuild plugin restricts module reads to
// public project files, resolves SDK/engine imports and preserves module scope and top-level await.
function embedBones(sdk, sdkPath, projectDir) {
  const spec = "import('./bones-player.mjs')";
  if (!sdk.includes(spec)) return sdk;
  if (!projectUsesBones(projectDir)) return sdk.replace(spec, "Promise.reject(Error('Missing bones player'))");
  const player = buildSync({
    entryPoints: [path.join(path.dirname(sdkPath), 'bones-player.mjs')],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'wingBonesPlayer',
    legalComments: 'inline'
  }).outputFiles[0].text;
  return player + sdk.replace(spec, 'Promise.resolve(wingBonesPlayer)');
}

function wechatModules(projectDir, engineModulePath, sdkPath) {
  const entry = new URL('./playable-bundle.mjs', import.meta.url);
  const script = [
    "import { readFileSync } from 'node:fs';",
    'import { bundlePlayableProject } from ' + JSON.stringify(entry.href) + ';',
    'const shaderNotes = [];',
    "const code = await bundlePlayableProject({ ...JSON.parse(readFileSync(0, 'utf8')), shaderNotes });",
    'process.stdout.write(JSON.stringify({ code, isTranslated: shaderNotes.every(one => one.isTranslated) }));'
  ].join('\n');
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    // The game is run in an async function: a mini-game has no modules.
    input: JSON.stringify({ projectDir, engineModulePath, sdkPath, start: true, shaderTarget: 'glsl' }),
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
    maxBuffer: 32 * 1024 * 1024
  });
  if (child.error) throw child.error;
  if (child.status !== 0) throw new Error(child.stderr || 'Wing mini-game module build failed');
  return JSON.parse(child.stdout);
}

// Serialized into the WeChat adapter. Keep these functions independent of Node and of the editor.
// The shared adapter installs a DOM prototype. Preserve native methods inherited from the host canvas
// before that happens, without changing wx or reserving an extra screen canvas.
function assetPath(value) {
  if (typeof value !== 'string') return value;
  let local = value
    .replace(/^https?:\/\/localhost(?::\d+)?\//, '')
    .replace(/^\.?\//, '')
    .split(/[?#]/)[0];
  if (local.includes('%')) {
    try {
      const decoded = decodeURIComponent(local);
      if (!decoded.includes('\\') && !decoded.split('/').includes('..')) local = decoded;
    } catch {
      // A literal percent sign in a file name is valid.
    }
  }
  const name = /^(?:(?:games-live\/[^/]+|subpackages)\/)?assets\/(.+)$/.exec(local)?.[1];
  if (!name) return local.startsWith('subpackages/') ? local : value;
  const paths = globalThis.__WING_INLINE_BOOT__?.assetPaths;
  return paths?.[name] ?? 'subpackages/assets/' + name;
}

// Preserve native image objects for WebGL and drawImage. Route the URL at assignment time.
function mappedImage(api, resolve) {
  const image = api.createImage();
  let owner = image;
  let src;
  while (owner && !src) {
    src = Object.getOwnPropertyDescriptor(owner, 'src');
    owner = Object.getPrototypeOf(owner);
  }
  if (src?.set && (!Object.prototype.hasOwnProperty.call(image, 'src') || src.configurable)) {
    let revision = 0;
    // While a new source waits for its package, suppress events for the
    // previous native request, including handlers registered after assignment.
    let resume = () => {};
    function deferEvents() {
      const restore = [];
      for (const key of ['onload', 'onerror']) {
        const descriptor = Object.getOwnPropertyDescriptor(image, key);
        let fn = image[key];
        image[key] = null;
        if (descriptor && !descriptor.configurable) {
          restore.push(() => {
            if (image[key] == null) image[key] = fn;
          });
          continue;
        }
        Object.defineProperty(image, key, {
          configurable: true,
          get: () => null,
          set: value => {
            fn = value;
          }
        });
        restore.push(() => {
          if (descriptor) Object.defineProperty(image, key, descriptor);
          else delete image[key];
          image[key] = fn;
        });
      }
      resume = () => {
        resume = () => {};
        for (const release of restore) release();
      };
    }
    Object.defineProperty(image, 'src', {
      configurable: true,
      get: src.get,
      set(value) {
        const rev = ++revision;
        const url = resolve(value);
        const waiting = globalThis.__WING_WECHAT_PACKS__?.wait(url);
        resume();
        if (!waiting) return src.set.call(image, url);
        deferEvents();
        waiting
          .then(() => {
            if (revision !== rev) return;
            resume();
            src.set.call(image, url);
          })
          .catch(error => {
            if (revision !== rev) return;
            resume();
            image.onerror?.(error);
          });
      }
    });
  }
  return image;
}

// Wing templates use the browser Audio surface for their own packaged clips.
function installAudio(api, resolve) {
  if (typeof globalThis.Audio === 'function' || typeof api.createInnerAudioContext !== 'function') return;
  globalThis.Audio = window.Audio = class Audio {
    constructor(url) {
      this.listeners = new Map();
      this.volume = 1;
      this.muted = false;
      this.loop = false;
      this.playbackRate = 1;
      if (url) this.src = url;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    set src(value) {
      this.clip?.destroy();
      this.clip = null;
      this.url = resolve(value);
      this.pending = null;
      this.playToken = null;
      if (!this.url) return;
      const waiting = globalThis.__WING_WECHAT_PACKS__?.wait(this.url);
      if (!waiting) return this.open();
      const ready = waiting.then(() => {
        if (this.pending === ready) this.open();
      });
      this.pending = ready;
      ready.then(
        () => {
          if (this.pending === ready) this.pending = null;
        },
        error => {
          if (this.pending !== ready) return;
          this.pending = null;
          this.clip?.destroy();
          this.clip = null;
          const event = { type: 'error', target: this, error };
          this.onerror?.(event);
          for (const fn of this.listeners.get('error') ?? []) fn.call(this, event);
        }
      );
    }
    open() {
      const clip = (this.clip = api.createInnerAudioContext());
      for (const [method, type] of [
        ['Play', 'playing'],
        ['Pause', 'pause'],
        ['Waiting', 'waiting'],
        ['Ended', 'ended'],
        ['Error', 'error'],
        ['Canplay', 'canplay']
      ]) {
        clip['on' + method]?.(() => {
          if (clip !== this.clip) return;
          const event = { type, target: this };
          this['on' + type]?.(event);
          for (const fn of this.listeners.get(type) ?? []) fn.call(this, event);
          if ((type === 'ended' || type === 'error') && clip === this.clip && clip.paused) {
            clip.destroy();
            this.clip = null;
          }
        });
      }
      clip.loop = this.loop;
      clip.volume = this.muted ? 0 : this.volume;
      clip.playbackRate = this.playbackRate;
      clip.src = this.url;
    }
    get src() {
      return this.url || '';
    }
    get paused() {
      return this.clip?.paused ?? true;
    }
    get currentTime() {
      return this.clip?.currentTime ?? 0;
    }
    set currentTime(time) {
      this.clip?.seek(time);
    }
    get volume() {
      return this.level;
    }
    set volume(level) {
      this.level = level;
      if (this.clip) this.clip.volume = this.muted ? 0 : level;
    }
    get muted() {
      return this.silent;
    }
    set muted(value) {
      this.silent = value;
      this.volume = this.level;
    }
    get loop() {
      return this.repeat;
    }
    set loop(value) {
      this.repeat = value;
      if (this.clip) this.clip.loop = value;
    }
    get playbackRate() {
      return this.rate;
    }
    set playbackRate(value) {
      this.rate = value;
      if (this.clip) this.clip.playbackRate = value;
    }
    async play() {
      if (!this.clip && !this.pending) this.src = this.src;
      if (this.pending) {
        const token = (this.playToken = {});
        await this.pending;
        if (this.playToken !== token) return;
      }
      this.clip?.play();
    }
    pause() {
      this.playToken = null;
      this.clip?.pause();
    }
    removeAttribute(name) {
      if (name === 'src') this.src = '';
    }
    load() {}
  };
}

// The IDE has real, read-only Window accessors. Keep the emulated DOM inside the
// exported game, without patching the simulator, the native wx object or other targets.
function wechatRealm(root, api, key) {
  const host = { [key]: api };
  for (const key of [
    'TextEncoder',
    'TextDecoder',
    'WebAssembly',
    'crypto',
    'console',
    'Promise',
    'ArrayBuffer',
    'Uint8Array',
    'Date',
    'Math',
    'JSON',
    'performance'
  ]) {
    if (root[key] !== undefined) host[key] = root[key];
  }
  for (const key of [
    'setTimeout',
    'clearTimeout',
    'setInterval',
    'clearInterval',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'atob',
    'btoa',
    'queueMicrotask'
  ]) {
    if (typeof root[key] === 'function') host[key] = root[key].bind(root);
  }
  if (key === 'tt') {
    // The simulator exposes a Window-only queueMicrotask through its game global.
    host.queueMicrotask = callback => Promise.resolve().then(callback);
    host.__WING_NATIVE_CANVASES__ = new WeakMap();
  }
  host.globalThis = host;
  return host;
}

/** A platform shows up to 30 characters of why a game asks for the location. */
function locationReason({ locationPurpose }) {
  const isShort = typeof locationPurpose === 'string' && locationPurpose && [...locationPurpose].length <= 30;
  return isShort ? locationPurpose : '只在需要位置的玩法里读取您的位置';
}

/** What a game asks of its phone by the names of a page. The vibration is part of every mini-game. */
const miniGameSenses = code =>
  /device(?:orientation|motion)|geolocation/.test(code) ? sensesOf(code).filter(name => name !== 'vibrate') : [];

/** What a page has and a mini-game on a phone does not. A game brings along what it uses of it. */
const PAGE_NAMES = ['Path2D', 'ImageData', 'HTMLAudioElement', 'TextEncoder', 'TextDecoder', 'atob', 'btoa'];
const pageNamesOf = code => PAGE_NAMES.filter(name => new RegExp(`(?<![.\\w$])${name}\\b`).test(code));

function connectNames(names) {
  if (!names.length) return '';
  const { text } = buildSync({
    entryPoints: [path.join(import.meta.dirname, 'weapp-names.mjs')],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'wingNames'
  }).outputFiles[0];
  return `\n(function() {\n${text}wingNames.connectNames(globalThis, ${JSON.stringify(names)});\n})();`;
}

function connectSenses(names, api) {
  if (!names.length) return '';
  const { text } = buildSync({
    entryPoints: [path.join(import.meta.dirname, 'weapp-senses.mjs')],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'wingSenses',
    // These are the ones of the adapter: a mini-game has none, or another.
    define: { AbortController: 'globalThis.AbortController', performance: 'globalThis.performance' }
  }).outputFiles[0];
  return `\n(function() {\n${text}wingSenses.connectSenses(${api}, globalThis, ${JSON.stringify(names)});\n})();`;
}

function scopedWechatScript(source, scope, platform, senses = [], pageNames = []) {
  // The IDE's ambient OffscreenCanvas rejects host ImageBitmaps.
  // Out-of-realm raster work must use the game document's tt-backed canvas.
  const names =
    (senses.length ? 'DeviceOrientationEvent DeviceMotionEvent GeolocationPositionError ' : '') +
    pageNames.map(name => name + ' ').join('') +
    (platform === 'douyin' ? 'OffscreenCanvas ' : '') +
    'window self document navigator performance location localStorage requestAnimationFrame cancelAnimationFrame matchMedia getComputedStyle fetch Headers WebSocket Image Element HTMLElement HTMLCanvasElement CanvasRenderingContext2D Document Node EventTarget Event PointerEvent MouseEvent KeyboardEvent DOMRectReadOnly CSSStyleDeclaration ResizeObserver Audio AudioContext URL URLSearchParams Blob ImageBitmap createImageBitmap AbortController AbortSignal DOMException queueMicrotask';
  return `(function(globalThis) {\nconst {${names.split(' ').join(',')}} = globalThis;\n(function(){\n${source}\n}).call(globalThis);\n})(${scope} || globalThis);\n`;
}

function wechatCanvasHost(api, resolve, image, host) {
  // The adapter makes an element of a page of each canvas, which hides what the platform gives it by its prototype.
  const calls = ['requestAnimationFrame', 'cancelAnimationFrame', 'toDataURL', 'toTempFilePath', 'toTempFilePathSync'];
  // Douyin's native canvas keeps its context cache on its prototype. Its
  // simulator also checks the original receiver and canvas identity on draw.
  // Decorate a separate surface, leaving the host object and its GL context intact.
  function douyinSurface(native) {
    const surface = Object.create({
      get width() {
        return native.width;
      },
      set width(value) {
        native.width = value;
      },
      get height() {
        return native.height;
      },
      set height(value) {
        native.height = value;
      }
    });
    host.__WING_NATIVE_CANVASES__.set(surface, native);
    for (const key of calls) {
      if (typeof native[key] === 'function') surface[key] = native[key].bind(native);
    }
    const contexts = new WeakMap();
    surface.getContext = (type, attrs) => {
      const context = native.getContext(type, attrs);
      if (!context) return context;
      if (contexts.has(context)) return contexts.get(context);
      // Keep only adapter overrides and bound methods on the facade. Native
      // accessors (e.g. drawingBufferWidth) still see the live host context.
      const view = new Proxy(
        { canvas: surface },
        {
          get(local, key) {
            if (Object.prototype.hasOwnProperty.call(local, key)) return local[key];
            const value = context[key];
            if (typeof value !== 'function') return value;
            return (local[key] = value.bind(context));
          },
          set(local, key, value) {
            if (key === 'canvas' || typeof value === 'function') local[key] = value;
            else context[key] = value;
            return true;
          },
          has(local, key) {
            return key in local || key in context;
          }
        }
      );
      contexts.set(context, view);
      return view;
    };
    return surface;
  }
  function createCanvas() {
    const canvas = api.createCanvas();
    if (host.__WING_NATIVE_CANVASES__) return douyinSurface(canvas);
    for (const key of ['getContext', ...calls]) {
      if (!Object.prototype.hasOwnProperty.call(canvas, key) && typeof canvas[key] === 'function') {
        Object.defineProperty(canvas, key, { value: canvas[key].bind(canvas), writable: true, configurable: true });
      }
    }
    return canvas;
  }
  return new Proxy(
    {},
    {
      get(_, key) {
        if (key === 'createCanvas') return createCanvas;
        if (key === 'createImage') return () => image(api, resolve);
        const value = api[key];
        return typeof value === 'function' ? value.bind(api) : value;
      }
    }
  );
}

function installWechatHost(is3d, resolve, landscape) {
  const host = globalThis;
  // Game UI may distinguish a Wing stage from a packaged game by its path. Never impersonate the editor.
  if (!window.location) window.location = { pathname: '/game.js', search: '', hash: '' };
  host.queueMicrotask ??= callback => Promise.resolve().then(callback);
  const read = host.fetch;
  host.fetch = window.fetch = async (input, options) => {
    const url = resolve(String(input?.url ?? input));
    const signal = options?.signal ?? input?.signal;
    const stopped = () => signal.reason ?? Error('Aborted');
    if (signal?.aborted) throw stopped();
    const waiting = host.__WING_WECHAT_PACKS__?.wait(url);
    // A reader can leave at any stage without cancelling the shared download.
    async function abortable(task) {
      if (!signal?.addEventListener) return task;
      let abort;
      try {
        return await new Promise((resolve, reject) => {
          abort = () => reject(stopped());
          signal.addEventListener('abort', abort, { once: true });
          if (signal.aborted) abort();
          Promise.resolve(task).then(resolve, reject);
        });
      } finally {
        signal.removeEventListener?.('abort', abort);
      }
    }
    if (waiting) await abortable(waiting);
    if (signal?.aborted) throw stopped();
    const res = await abortable(read(url, options));
    if (signal?.aborted) throw stopped();
    if (!res.ok || res.body?.getReader) return res;
    // Egret reads images through a bounded response stream even for a single local buffer.
    const bytes = new Uint8Array(await abortable(res.arrayBuffer()));
    if (signal?.aborted) throw stopped();
    res.blob ??= async () => new Blob([bytes.buffer]);
    let consumed = false;
    // Of what has come, not of what was sent, which can have been packed.
    res.headers ??= new host.Headers();
    res.headers.set('content-length', bytes.length);
    res.body = {
      getReader: () => ({
        async read() {
          if (signal?.aborted) throw stopped();
          if (consumed) return { done: true };
          consumed = true;
          return { done: false, value: bytes };
        },
        async cancel() {
          consumed = true;
        },
        releaseLock() {}
      })
    };
    return res;
  };

  // Fresh raster surfaces are detached and the image provider retires them by setting both dimensions to zero.
  const create = document.createElement.bind(document);
  document.createElement = tag => {
    const element = create(tag);
    element.isConnected = false;
    return element.tagName === 'CANVAS' ? adaptCanvas(element) : element;
  };
  function adaptCanvas(element) {
    if (typeof element.getContext !== 'function') return element;
    const getContext = element.getContext.bind(element);
    let drawing;
    element.getContext = (type, attrs) => {
      const ctx = getContext(type, attrs);
      if (ctx && (type === 'webgl2' || type === 'webgl') && ctx !== drawing) {
        drawing = ctx;
        // WebGL accepts the native image, never the adapter's ImageBitmap holder.
        // Leave typed arrays, PBO offsets, null allocations and DOM images alone.
        for (const [name, arity] of [
          ['texImage2D', 6],
          ['texSubImage2D', 7]
        ]) {
          if (typeof ctx[name] !== 'function') continue;
          const upload = ctx[name].bind(ctx);
          ctx[name] = (...args) => {
            const last = args.length - 1;
            if ((args.length === arity || args.length === 9) && args[last] instanceof host.ImageBitmap) {
              if (!args[last]._img) throw Error('Closed WeChat ImageBitmap');
              args[last] = args[last]._img;
            }
            if (args.length === arity || args.length === 9) {
              args[last] = host.__WING_NATIVE_CANVASES__?.get(args[last]) ?? args[last];
            }
            return upload(...args);
          };
        }
      }
      if (type === '2d' && ctx && ctx !== drawing) {
        drawing = ctx;
        host.__WING_TAKE_PATHS__?.(ctx);
        // DevTools can return ImageData from a different JS realm. Normalize only
        // genuine clamped byte views. Leave size, format and color checks to Egret.
        if (typeof ctx.getImageData === 'function') {
          const readPixels = ctx.getImageData.bind(ctx);
          ctx.getImageData = (...args) => {
            const pixels = readPixels(...args);
            const data = pixels.data;
            if (
              !ArrayBuffer.isView(data) ||
              (data instanceof Uint8ClampedArray && data.buffer instanceof ArrayBuffer) ||
              Object.prototype.toString.call(data) !== '[object Uint8ClampedArray]'
            )
              return pixels;
            return {
              width: pixels.width,
              height: pixels.height,
              colorSpace: pixels.colorSpace,
              data: new Uint8ClampedArray(data)
            };
          };
        }
        if (typeof ctx.drawImage !== 'function') return ctx;
        const draw = ctx.drawImage.bind(ctx);
        ctx.drawImage = (image, ...args) => {
          const source = image instanceof host.ImageBitmap ? image._img : image;
          return draw(host.__WING_NATIVE_CANVASES__?.get(source) ?? source, ...args);
        };
        ctx.getContextAttributes ??= () => ({});
      }
      return ctx;
    };
    return element;
  }
  for (const key of ['width', 'height']) {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, key);
    Object.defineProperty(HTMLCanvasElement.prototype, key, {
      ...descriptor,
      set(value) {
        if (value !== 0) return descriptor.set.call(this, value);
        this[key === 'width' ? '_rawWidthSetter' : '_rawHeightSetter']?.(0);
        this['_' + key] = 0;
      }
    });
  }

  const screen = adaptCanvas(host.__WING_WEAPP_MAIN_CANVAS__);
  let width, height, below, beside;
  // What to leave free at the edges for the notch, the home bar and the platform's button: the window below that
  // button, or in a wide window the part beside it, which leaves as much free on the other side.
  function measure() {
    const safe = host.__WING_SAFE_INSETS__;
    const capsule = host.__WING_WEAPP_CAPSULE__;
    width = screen.clientWidth;
    height = screen.clientHeight;
    const reserved = Math.max(safe.top, Number(capsule?.bottom) || 0);
    below = { ...safe, top: reserved + safe.bottom < height ? reserved : 0 };
    beside = undefined;
    if (width > height && Number.isFinite(capsule?.left)) {
      const side = Math.max(safe.left, safe.right, width - capsule.left);
      beside = { ...safe, left: side, right: side };
    }
  }
  measure();

  let layers;
  function fit(hud) {
    const scale = Math.min(
      Math.max(1, width - below.left - below.right) / hud.width,
      Math.max(1, height - below.top - below.bottom) / hud.height
    );
    // For a wide Douyin viewport, fitting beside the menu can preserve
    // more game area than reserving the full band above the playfield.
    if (host.__WING_NATIVE_CANVASES__ && beside) {
      const { top, bottom, left } = beside;
      const wider = Math.min((width - 2 * left) / hud.width, (height - top - bottom) / hud.height);
      if (wider > scale) {
        const w = hud.width * wider,
          h = hud.height * wider;
        return new host.DOMRectReadOnly((width - w) / 2, top + (height - top - bottom - h) / 2, w, h);
      }
    }
    const w = hud.width * scale,
      h = hud.height * scale;
    return new host.DOMRectReadOnly(
      below.left + (width - below.right - below.left - w) / 2,
      below.top + (height - below.top - below.bottom - h) / 2,
      w,
      h
    );
  }

  // A 2D game that fills the whole window makes its canvas in `frame` and places it there by its own `fit`. `area` is
  // where that element is in the window.
  let frame, area;
  function canvasIn(element) {
    if (element.tagName === 'CANVAS') return element;
    for (const child of element.children ?? []) {
      const canvas = canvasIn(child);
      if (canvas) return canvas;
    }
  }
  // Where such a game placed its canvas. One with as many pixels as it covers is shown pixel for pixel, as a picture
  // stretched by a pixel is blurred all over. The canvas and the screen are rounded each on their own, and where a pixel
  // ratio is no whole number the two sides of the screen are not quite as dense: that comes to three pixels at most. A
  // stage that fills the window reaches its edges, whatever its whole units leave of it: a picture of a few pixels more
  // is cut there, and one of fewer is stretched, so that no line of the window is left black.
  function placed(canvas) {
    const { style } = canvas;
    const filled = fills();
    const along = (start, length, pixels, density) => {
      const covered = length * density;
      const more = pixels - covered;
      const exact = filled ? more >= -0.5 && more <= 3 + covered / 100 : Math.abs(more) <= 3;
      const size = exact ? pixels : Math.round(covered);
      return [Math.round((start + length / 2) * density - size / 2) / density, size / density];
    };
    const own = (value, otherwise) => (filled ? otherwise : parseFloat(value) || otherwise);
    const [x, w] = along(
      area.x + own(style.marginLeft, 0),
      own(style.width, area.width),
      canvas.width,
      screen.width / width
    );
    const [y, h] = along(
      area.y + own(style.marginTop, 0),
      own(style.height, area.height),
      canvas.height,
      screen.height / height
    );
    return new host.DOMRectReadOnly(x, y, w, h);
  }

  // The canvases to show on the only visible one. The last of them takes the touches.
  function shown() {
    const own = frame && canvasIn(frame);
    return own ? [own] : layers;
  }
  const place = canvas => (layers?.includes(canvas) ? fit(layers[layers.length - 1]) : placed(canvas));
  // Egret captures this intrinsic before installing pointer listeners. An
  // instance-only override would leave hit testing on the full window.
  const rectangle = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function () {
    if (shown()?.includes(this)) return place(this);
    // What such a game makes around its canvas is as large as the element it is in.
    for (let at = frame && this; at; at = at.parentNode) if (at === frame) return area;
    return rectangle.call(this);
  };
  // The bundled modules keep this function from before a game can ask for the whole window.
  const request = host.requestAnimationFrame;
  let schedule = request;
  host.requestAnimationFrame = window.requestAnimationFrame = callback => schedule(callback);

  // Only the first wx canvas is visible. Compose the 3D world and HUD there,
  // or fit a fixed 2D game below the capsule without editing the creator's UI.
  let composite;
  function compose() {
    composite = screen.getContext('2d');
    if (!composite?.drawImage) {
      composite = undefined;
      return false;
    }
    Object.defineProperty(Element.prototype, 'parentElement', {
      get() {
        return this.parentNode;
      }
    });
    Element.prototype.scrollLeft = Element.prototype.scrollTop = 0;
    Element.prototype.insertBefore = function (child, next) {
      this.appendChild(child);
      if (next) {
        for (const list of [this.children, this.childNodes]) {
          list.pop();
          list.splice(list.indexOf(next), 0, child);
        }
        if (is3d && child.tagName === 'CANVAS' && next.tagName === 'CANVAS') {
          layers = [child, next];
        }
      }
      return child;
    };
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
      screen.addEventListener(type, event => {
        const canvases = shown();
        if (canvases) {
          // Pointer coordinates are prototype getters. Object spread alone
          // would deliver (0,0) to the game while the window sees the real up.
          const pointer = new PointerEvent(type, {
            pointerId: event.pointerId,
            pointerType: event.pointerType,
            clientX: event.clientX,
            clientY: event.clientY,
            buttons: event.buttons,
            pressure: event.pressure,
            isPrimary: event.isPrimary,
            timeStamp: event.timeStamp
          });
          const hud = canvases[canvases.length - 1];
          pointer.target = hud;
          hud.dispatchEvent(pointer);
        }
      });
    }
    let frameQueue = [];
    let frameRequested = false;
    schedule = callback => {
      const id = frameQueue.push(callback);
      if (!frameRequested) {
        frameRequested = true;
        request(time => {
          const pending = frameQueue;
          frameQueue = [];
          frameRequested = false;
          let firstErr = null;
          let hasErr = false;
          for (const fn of pending) {
            if (typeof fn !== 'function') continue;
            try {
              fn(time);
            } catch (err) {
              if (!hasErr) {
                hasErr = true;
                firstErr = err;
              }
            }
          }
          const canvases = shown();
          if (canvases && canvases.every(layer => layer.parentNode)) {
            const hud = canvases[canvases.length - 1];
            const own = canvases !== layers;
            const box = place(hud);
            const sx = screen.width / width,
              sy = screen.height / height;
            // The game's own place is in whole pixels of the screen. Dividing by the density and back can lose that.
            const pixel = value => (own ? Math.round(value) : value);
            if (composite.fillRect) {
              // Black, as the page is around a game that leaves bars of its own.
              composite.fillStyle = own ? '#000' : '#101820';
              composite.fillRect(0, 0, screen.width, screen.height);
            }
            if (own) composite.imageSmoothingEnabled = hud.style.imageRendering !== 'pixelated';
            for (const layer of canvases)
              composite.drawImage(
                layer,
                pixel(box.x * sx),
                pixel(box.y * sy),
                pixel(box.width * sx),
                pixel(box.height * sy)
              );
          }
          if (hasErr) throw firstErr;
        });
      }
      return id;
    };
    return true;
  }

  if (is3d) {
    if (!compose()) throw Error('WeChat display canvas unavailable');
    return;
  }
  if ((below.top || below.left || below.right || below.bottom) && compose()) {
    const hud = document.createElement('canvas');
    document.body.appendChild(hud);
    host.__WING_WEAPP_PLAY_CANVAS__ = hud;
    layers = [hud];
  }

  // Asked by `wingPlay` for a game that fills the whole window itself (`wholeWindow`), with what `planScreen` of the
  // engine takes but the window, and the pixels a unit where the game chose them. Gives the element to make its canvas
  // in, what covers the edges of that element, kept up to date there, and how many pixels to draw a unit with.
  const insets = {};
  // A canvas passes neither the textures of the plainest phone on a side, nor what leaves the engine room for an effect
  // over all of it.
  const longest = 4096;
  const largest = 5.58e6;
  let stage, pixelRatio, look;
  // Whether the stage takes all of its element, as the engine decides it.
  const fills = () => !stage.wholeScale && (stage.fit ?? 'contain') !== 'contain';
  // The game has the window, or the middle of it where its canvas would grow too large, which ends a game: the canvas
  // keeps the pixels a unit it started with, whatever becomes of the window. A game that chose them is left to it.
  function follow() {
    measure();
    let [w, h] = [width, height];
    // Twice, as the middle of a tall window can be a wide one, which is for the other design of a game that gives two.
    for (let looks = 2; pixelRatio && looks > 0; looks--) {
      try {
        const plan = host.Egret.planScreen({ ...stage, box: { width: w, height: h } });
        const most = side => Math.floor(Math.min(longest, largest / (side * pixelRatio)) / pixelRatio + 1e-9);
        // The stage is fitted by one side of the design, and the other follows the window. It has whole units: a window
        // of a part of one more is still filled.
        if (plan.scale === w / plan.design.width) {
          if (plan.height > most(plan.width)) h = plan.scale * most(plan.width);
        } else if (plan.width > most(plan.height)) w = plan.scale * most(plan.height);
      } catch {}
    }
    area = new host.DOMRectReadOnly((width - w) / 2, (height - h) / 2, w, h);
    [frame.clientWidth, frame.clientHeight] = [w, h];
    const free = ({ top, right, bottom, left }) =>
      Math.max(0, width - left - right) * Math.max(0, height - top - bottom);
    const edges = beside && free(beside) > free(below) ? beside : below;
    insets.top = Math.max(0, edges.top - area.top);
    insets.right = Math.max(0, edges.right - (width - area.right));
    insets.bottom = Math.max(0, edges.bottom - (height - area.bottom));
    insets.left = Math.max(0, edges.left - area.left);
  }
  host.__WING_WEAPP_WHOLE_WINDOW__ = async asked => {
    if (!composite && !compose()) return;
    stage = asked;
    pixelRatio = undefined;
    if (!frame) {
      frame = document.createElement('div');
      document.body.appendChild(frame);
      follow();
      look = host.__WING_WEAPP_FOLLOW_WINDOW__(follow);
    } else look();
    // A phone can start a game before it has turned the way the package says it is held. Give it a second to, so that
    // the game is set up for the window it will have. The nearly square window of an unfolded phone is as it should be.
    const turning = () => width > height !== landscape && Math.max(width, height) > 1.25 * Math.min(width, height);
    for (let looks = 10; looks > 0 && turning(); looks--) {
      await new Promise(done => setTimeout(done, 100));
      look();
    }
    // Art drawn at whole steps keeps a pixel a unit. What has no plan is refused by the engine in its own words.
    if (asked.pixelRatio === undefined && !asked.wholeScale) {
      try {
        const { design, portrait, fit } = asked;
        const turned = turning();
        const box = turned ? { width: height, height: width } : { width, height };
        const [across, down] = turned ? [screen.height, screen.width] : [screen.width, screen.height];
        const plan = host.Egret.planScreen({ ...asked, box });
        // As many pixels as the picture covers. Whole units leave less than one of them of a window that they fill, so
        // there it is as many as reach the edges both ways.
        const covers = fills() ? Math.max(across / plan.width, down / plan.height) : plan.scale * (across / box.width);
        // The engine draws words at half a pixel to four pixels a unit. The bounds hold for other windows too, where the
        // stage takes a side of either design that the fit goes by, and with the three fits that never show less than
        // the design all of either.
        const fitted = ({ width, height }) =>
          fit === 'fixedWidth' ? [width] : fit === 'fixedHeight' ? [height] : [width, height];
        const sizes = portrait && !/^fixed[WH]/.test(fit) ? [plan, design, portrait] : [plan];
        const most = Math.min(
          4,
          longest / Math.max(plan.width, plan.height, ...fitted(design), ...fitted(portrait ?? design)),
          ...sizes.map(size => Math.sqrt(largest / (size.width * size.height)))
        );
        pixelRatio = Math.max(0.5, Math.min(covers * (1 - 1e-9), most));
      } catch {}
    }
    follow();
    return { parent: frame, insets, pixelRatio };
  };
}

/**
 * The game as a WeChat or Douyin mini-game (`platform`), with the app id and rewarded-video unit the creator gave
 * for that platform in `release.json`; without an app id, the tourist id that only the platform's tools preview.
 */
export function exportWechatMiniGameZip({ projectDir, vendorDir, sdkPath, platform = 'wechat', convertedImages }) {
  const project = JSON.parse(fs.readFileSync(path.join(projectDir, 'wing.project.json'), 'utf8'));
  const release = readRelease(projectDir);
  if (!['wechat', 'douyin'].includes(platform)) throw Error('Unsupported mini-game platform');
  const ids = release[platform];
  // The program that draws the ranking of friends, which the platform runs beside the game.
  const openData = openDataFiles(projectDir, platform);
  const api = platform === 'wechat' ? 'wx' : 'tt';
  const hooks = platform === 'wechat' ? 'WingWeChat' : 'WingDouyin';
  const scope =
    "(typeof GameGlobal !== 'undefined' ? GameGlobal : globalThis)." +
    (platform === 'wechat' ? '__WING_WECHAT_HOST__' : '__WING_DOUYIN_HOST__');
  const tuningDoc = readJsonIfExists(path.join(projectDir, 'tuning.json'), { parameters: [] });
  const tablesDoc = projectTables(projectDir);
  const layoutDoc = readJsonIfExists(path.join(projectDir, 'layout.json'), { overrides: {}, props: [] });
  const wechat = platform !== 'douyin';
  const modular = fs.existsSync(path.join(projectDir, 'src', 'main.ts'));
  const is3D = modular ? playableProjectIs3d(projectDir, project.mode) : project.mode === '3d';
  const files = engineNotices(vendorDir);
  const engineVersion = engineVersionOfDir(vendorDir);

  files['project.config.json'] = strToU8(
    JSON.stringify(
      {
        description: release.summary.zh || release.name.zh || project.title,
        ...(wechat ? { packOptions: { ignore: [] }, libVersion: '3.5.0' } : {}),
        setting: {
          es6: true,
          ...(wechat
            ? { urlCheck: Boolean(ids.appId && ids.appId !== 'touristappid'), enhance: true, minified: true }
            : {})
        },
        compileType: 'game',
        appid: ids.appId || (wechat ? 'touristappid' : 'testappid'),
        projectname: project.id
      },
      null,
      2
    )
  );

  const slotsDoc = readSlots(projectDir, project.mode);
  const built = modular
    ? wechatModules(projectDir, path.join(vendorDir, is3D ? 'egret3d/egret3d.mjs' : 'egret2d/egret2d.mjs'), sdkPath)
    : {
        code: bundleModularTsProject(projectDir).replace(
          /import\s*\{[^}]+\}\s*from\s*['"]\/runtime\/wing-sdk\.mjs['"];?/g,
          ''
        )
      };
  const bundledGameCode = built.code;
  const isTranslated =
    built.isTranslated ?? (!mentionsShaders(bundledGameCode) && !makesShadersItself(bundledGameCode));

  const bakedAtlas = wechatAssets(
    projectDir,
    slotsDoc.slots,
    files,
    layoutDoc,
    convertedImages,
    new Set(filesBelow(projectDir, 'assets').filter(name => name.split('/').every(validSegment))),
    { code: bundledGameCode, tables: tablesDoc, platform, config: readWechatLoading(projectDir, platform) }
  );
  const senses = miniGameSenses(bundledGameCode);
  const pageNames = pageNamesOf(bundledGameCode);
  files['game.json'] = strToU8(
    JSON.stringify(
      {
        deviceOrientation: exportOrientation(project),
        ...(senses.includes('location') && {
          permission: { 'scope.userLocation': { desc: locationReason(project) } },
          ...(wechat && { requiredPrivateInfos: ['getLocation'] })
        }),
        ...(wechat ? { showStatusBar: false } : {}),
        networkTimeout: { request: 10000, downloadFile: 10000, connectSocket: 10000 },
        [wechat ? 'subpackages' : 'subPackages']: bakedAtlas.subpackages,
        ...(openData && { openDataContext: OPEN_DATA_ROOT })
      },
      null,
      2
    )
  );
  Object.assign(files, openData);

  files['weapp-commercial-bridge.js'] = strToU8(`// Egret Wing 微信/抖音小游戏商业化与存储自动桥接层
(function() {
  const g=globalThis;
  const hostApi=typeof ${api} !== 'undefined'?${api}:null;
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
      videoAd.load().then(() => videoAd.show()).catch(() => {
        videoAd.offClose(handleClose);
        if (onSkip) onSkip();
      });
    });
  };
})();
`);

  const weappSlotMap = bakedAtlas.slotMap ?? {};
  const adapter = generateEgret7WeappAdapterJs(platform);
  files['egret7-weapp-adapter.js'] = strToU8(
    `(function(globalThis) {\n(function(resolve) {\n(function(${api}) {\n${adapter}\n})((${wechatCanvasHost.toString()})(${api}, resolve, ${mappedImage.toString()}, globalThis));\n(function(window, document, HTMLCanvasElement, Element, PointerEvent, Blob) {\n(${installWechatHost.toString()})(${is3D}, resolve, ${exportOrientation(project) === 'landscape'});\n(${installAudio.toString()})(${api}, resolve);\n(${connectWechatPlatform.toString()})(${api},globalThis,${JSON.stringify(release.name.zh || project.title)});${connectSenses(senses, api)}${connectNames(pageNames)}\n})(globalThis,globalThis.document,globalThis.HTMLCanvasElement,globalThis.Element,globalThis.PointerEvent,globalThis.Blob);\n})(${assetPath.toString()});\n})(${scope} = (${wechatRealm.toString()})(globalThis, ${api}, '${api}'));\n`
  );

  // 2. Engine UMD Bundle with explicit globalThis.Egret & CommonJS exports binding
  const engineUmd = fs.readFileSync(path.join(vendorDir, is3D ? 'egret3d/egret3d.js' : 'egret2d/egret2d.js'), 'utf8');
  const engineUmdRaw = isTranslated ? withoutShaderCompiler(engineUmd) : engineUmd;
  files['vendor/egret.js'] = strToU8(
    `${engineUmdRaw}\nglobalThis.Egret = Egret;\nif (typeof window !== 'undefined') window.Egret = Egret;\nif (typeof module !== 'undefined') module.exports = Egret;\n`
  );

  // 3. Self-contained CommonJS-compatible Wing SDK + Modular Game Bundle (`wing-bundle.js`)
  let rawSdk =
    !modular && sdkPath && fs.existsSync(sdkPath)
      ? fs
          .readFileSync(sdkPath, 'utf8')
          .replace(/^export\s+async\s+function\s+wingPlay/m, 'async function wingPlay')
          .replace(/^export\s+async\s+function\s+wingPlay3d/m, 'async function wingPlay3d')
      : '';
  const standalone =
    'globalThis.__WING_STANDALONE_EGRET__ = true;\n' +
    "if (typeof window !== 'undefined') window.__WING_STANDALONE_EGRET__ = true;\n";
  {
    const spine = projectUsesSpine(projectDir);
    if (spine) files[SPINE_LICENSE_FILE] = spineLicense();
    if (!modular) {
      rawSdk = embedBones(rawSdk, sdkPath, projectDir);
      // The single-file SDK still contains browser-only import fallbacks. Keep unavailable .mjs
      // dependencies out of the DevTools CommonJS graph, including the optional Spine player.
      rawSdk = rawSdk.replace(/import\('\/vendor\/egret\/egret[23]d\.mjs'\)/g, 'Promise.resolve(globalThis.Egret)');
      if (spine) {
        const player = buildSync({
          entryPoints: [path.join(path.dirname(sdkPath), 'spine-player.mjs')],
          bundle: true,
          write: false,
          format: 'iife',
          globalName: 'wingSpinePlayer',
          legalComments: 'inline'
        }).outputFiles[0].text;
        rawSdk = player + rawSdk.replace("import('./spine-player.mjs')", 'Promise.resolve(wingSpinePlayer)');
      } else {
        rawSdk = rawSdk.replace("import('./spine-player.mjs')", "Promise.reject(Error('Missing Spine player'))");
      }
    }
    files['wing-bundle.js'] = strToU8(
      `${standalone}${rawSdk}\nmodule.exports = (async () => {\n${bundledGameCode}\n})();`
    );
  }

  // 4. CommonJS entry. Only a successful asset load may start the WeChat bundle.
  const tuningMap = Object.fromEntries((tuningDoc.parameters || []).map(p => [p.key, p.value]));
  files['game.js'] = strToU8(`// 微信/抖音小游戏真机启动入口 (Egret Engine ${engineVersion} + egret7-weapp-adapter)
require('./egret7-weapp-adapter.js');
require('./weapp-commercial-bridge.js');
require('./vendor/egret.js');

const g = typeof GameGlobal !== 'undefined' ? GameGlobal : globalThis;
g.__WING_INLINE_BOOT__ = ${JSON.stringify(
    {
      projectId: project.id,
      assetBase: './',
      assetPaths: bakedAtlas.assetPaths,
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

const hostApi=typeof ${api} !== 'undefined'?${api}:null;
globalThis.__WING_INLINE_BOOT__ = g.__WING_INLINE_BOOT__;
const boot = globalThis.__WING_WEAPP_BOOT__ = g.__WING_WEAPP_BOOT__ = { phase: 'loading' };
function fail(error) {
  boot.phase = 'failed';
  boot.error = error?.errMsg || error?.message || String(error);
  console.error('[Egret7 MiniGame Boot Error]', boot.error);
  // The engine draws with WebGL 2 alone, custom shaders or not. Say so instead of leaving the screen black.
  if (/WEBGL2_|WebGL2/.test(boot.error))
    hostApi?.showModal?.({
      title: '画面打不开',
      content: '这台手机上的${wechat ? '微信' : '抖音'}没有这个游戏要用的 WebGL 2。请更新${wechat ? '微信' : '抖音'}和系统，或换一台手机再试。',
      showCancel: false
    });
}
try {
  if (!hostApi || typeof hostApi.loadSubpackage !== 'function') throw Error('loadSubpackage unavailable');
  const parts = ${JSON.stringify(bakedAtlas.parts)};
  boot.parts=parts;
  const packs = globalThis.__WING_WECHAT_PACKS__ = (${createWechatPacks.toString()})(hostApi,parts);
  g.${hooks} = globalThis.${hooks} = { preloadStage: id => packs.preload(id) };
  packs.load('startup', error => {
    if(error) return fail(error);
    boot.phase='starting';
    try {
      Promise.resolve(require('./wing-bundle.js')).then(() => { globalThis.__WING_WECHAT_READY__?.(); boot.phase='ready'; }, fail);
    } catch (error) { fail(error); }
  });
} catch (error) { fail(error); }
`);

  {
    const scripts = ['vendor/egret.js', 'weapp-commercial-bridge.js', 'wing-bundle.js'];
    for (const name of scripts) {
      const source = Buffer.from(files[name]).toString('utf8');
      // Keep the selected engine's version and license first. Only the comment can precede the isolated host.
      const banner = name === 'vendor/egret.js' ? (source.match(/^\/\*! Egret engine [\s\S]*?\*\/\s*/)?.[0] ?? '') : '';
      files[name] = strToU8(
        banner + scopedWechatScript(source.slice(banner.length), scope, platform, senses, pageNames)
      );
    }
    const entry = Buffer.from(files['game.js']).toString('utf8');
    const start = entry.indexOf("require('./weapp-commercial-bridge.js')");
    // Preserve the explicit adapter require and version header before generated helpers.
    files['game.js'] = strToU8(scopedWechatScript(entry.slice(start), scope, platform));

    // DevTools can compile an unmodified browser UMD yet the preview service
    // rejects its class fields. Lower the exported copies after all shims are in
    // place, keeping the original version and license above esbuild helpers.
    for (const name of [...scripts, 'game.js', 'egret7-weapp-adapter.js']) {
      const source = Buffer.from(files[name]).toString('utf8');
      const banner = name === 'vendor/egret.js' ? (source.match(/^\/\*! Egret engine [\s\S]*?\*\/\s*/)?.[0] ?? '') : '';
      const result = transformSync(source.slice(banner.length), {
        target: 'es2018',
        legalComments: 'inline',
        minifyWhitespace: name !== 'weapp-commercial-bridge.js',
        supported: { 'dynamic-import': false },
        define: { 'import.meta.url': '"subpackages/src/main.ts"' }
      });
      files[name] = strToU8((name === 'game.js' ? entry.slice(0, start) : banner) + result.code);
    }
  }

  files['tables.json'] = strToU8(JSON.stringify(tablesDoc, null, 2));
  files['layout.json'] = strToU8(JSON.stringify(layoutDoc, null, 2));
  files['tuning.json'] = strToU8(JSON.stringify(tuningDoc, null, 2));
  files['slots.weapp.json'] = strToU8(
    JSON.stringify(
      { slots: weappSlotMap, atlas: !bakedAtlas.atlas ? null : 'subpackages/assets/atlas-0.json' },
      null,
      2
    )
  );

  // The asset manifest describes the files in the subpackage.
  files['subpackages/assets/manifest.json'] = strToU8(
    JSON.stringify(
      {
        subpackage: 'assets_subpkg',
        engine: engineVersion,
        atlas: bakedAtlas.atlas,
        spriteCount: bakedAtlas.spriteCount,
        ...(bakedAtlas.atlas ? { drawCallsAfter: 1 } : {})
      },
      null,
      2
    )
  );
  // What the creator still has to give before the package can be uploaded, for this platform and for every one.
  const label = platform === 'douyin' ? '抖音' : '微信';
  const missing = releaseProblems(release, gameIcon(projectDir, release), codeFacts(bundledGameCode)).filter(
    problem => problem.target === 'all' || problem.target === (platform === 'douyin' ? 'douyin' : 'wechat')
  );
  const servers = [...new Set([...release.servers, ...namedServers(projectDir)])].filter(origin =>
    /^(?:https|wss):/.test(origin)
  );
  files['README-WECHAT.md'] = strToU8(
    [
      `# 《${release.name.zh || project.title}》${label}小游戏发布包 ${release.version}`,
      '',
      `1. 打开${label}开发者工具，点击「导入项目」，选择本目录。`,
      `2. 首屏就绪后，后续分包按资源访问加载。全部资源目录（${bakedAtlas.subpackages.map(part => part.root).join('、')}），请在开发者工具中核对实际包体大小。`,
      wechat && (!ids.appId || ids.appId === 'touristappid')
        ? '3. touristappid 仅为本地预检占位符。请先在 Wing 发布面板填写小游戏测试 AppID 或正式 AppID，再导入微信开发者工具。'
        : `3. AppID：${ids.appId || 'testappid（在抖音开发者工具的小游戏窗口预览或调试，不能上传版本）'}。`,
      `4. 激励视频广告单元：${ids.rewardedAdUnit || '未填写（不放广告，奖励直接发放）'}。`,
      '5. 商店介绍、隐私说明和截图在源码包的 `store/` 目录。',
      ...(release.analyticsUrl
        ? [
            `6. 游戏会把匿名的游玩记录发到 ${release.analyticsUrl}：请把 ${new URL(release.analyticsUrl).host} 加入小游戏后台的 request 合法域名。`
          ]
        : []),
      ...(servers.length
        ? [
            `${release.analyticsUrl ? 7 : 6}. 游戏会连接下面的服务器，请在小游戏后台登记：https 开头的加入 request 合法域名，wss 开头的加入 socket 合法域名。`,
            ...servers.map(origin => '   - ' + origin)
          ]
        : []),
      ...(openData
        ? [
            `${6 + (release.analyticsUrl ? 1 : 0) + (servers.length ? 1 : 0)}. 好友排行由 \`${OPEN_DATA_ROOT}/\` 里的程序绘制，${label}单独运行它，game.json 的 openDataContext 已经指向这个目录。读取好友数据要按${label}当前的要求取得玩家授权，并写进隐私说明。`
          ]
        : []),
      ...(missing.length ? ['', '## 上传前还差', '', ...missing.map(problem => `- ${problem.text}`)] : [])
    ].join('\n') + '\n'
  );

  // Keep the original notice paths for import kits and carry them through WeChat's upload file filter as text.
  if (!wechat) files['README-DOUYIN.md'] = files['README-WECHAT.md'];
  {
    const notices = Object.keys(files).filter(name => /^vendor\/(egret|spine)\/(NOTICE|(?:.*\.)?LICENSE)$/.test(name));
    files['vendor/THIRD-PARTY-NOTICES.txt'] = strToU8(
      notices.map(name => name + '\n' + Buffer.from(files[name]).toString('utf8')).join('\n\n')
    );
  }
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
  const tablesDoc = projectTables(projectDir);
  const layoutDoc = readJsonIfExists(path.join(projectDir, 'layout.json'), { overrides: {}, props: [] });
  const slotsDoc = readSlots(projectDir, project.mode);
  const modular = fs.existsSync(path.join(projectDir, 'src', 'main.ts'));
  const is3D = modular ? playableProjectIs3d(projectDir, project.mode) : project.mode === '3d';
  const engineMode = is3D ? 'egret3d' : 'egret2d';
  const engineModulePath = path.join(vendorDir, engineMode, engineMode + '.mjs');
  const engineArchivePath = 'vendor/egret/' + engineMode + '.mjs';
  const landscape = exportOrientation(project) === 'landscape';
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
  // The browser consumes a compiled snapshot. Wing must keep following
  // src/main.ts after the archive is unpacked and its sources are edited.
  const webEntry = modular ? 'wing-web.mjs' : 'game.mjs';
  const dependencies = [];
  for (const sf of listProjectSourceFiles(projectDir, Infinity, true)) {
    if (sf.dependency) {
      dependencies.push(sf);
      continue;
    }
    if (
      (modular && sf.path === 'game.mjs') ||
      sf.path.startsWith('src/') ||
      sf.path.startsWith('types/') ||
      sf.path === 'tsconfig.json'
    ) {
      files[sf.path] = strToU8(sf.content);
    }
  }
  if (modular) files['game.mjs'] ??= strToU8("import './src/main.ts';\n");
  files[webEntry] = strToU8(gameCode);
  // The game's rule tests, its design, its plan, its slots and its release travel with its source.
  for (const name of filesBelow(projectDir, 'tests')) files[name] = fs.readFileSync(path.join(projectDir, name));
  for (const name of openDataNames(projectDir).map(name => `${OPEN_DATA_SOURCE}/${name}`))
    files[name] = fs.readFileSync(path.join(projectDir, name));
  for (const platform of ['wechat', 'douyin']) {
    const config = platform + '.loading.json';
    if (fs.lstatSync(path.join(projectDir, config), { throwIfNoEntry: false })?.isFile())
      files[config] = strToU8(JSON.stringify(readWechatLoading(projectDir, platform), null, 2));
  }
  for (const name of ['design.md', 'plan.json', 'wing.game.json', 'slots.json', 'release.json']) {
    const file = projectFile(projectDir, name);
    if (file) {
      files[name] = fs.readFileSync(file);
      if (name === 'release.json') {
        const doc = JSON.parse(files[name].toString('utf8').replace(/^\uFEFF/, ''));
        // An imported file may contain private fields not accepted by the release editor.
        if (doc?.egs) {
          doc.egs = readRelease(projectDir).egs;
          files[name] = strToU8(JSON.stringify(doc, null, 2));
        }
      }
    }
  }
  // Its art and sound: a sprite sheet names its frames by the stage's addresses, which here are the page's own.
  const stageAssets = /\/games-live\/[^/"]+\/assets\//g;
  const assetFiles = new Set(filesBelow(projectDir, 'assets'));
  const textureFiles = Object.create(null);
  for (const name of assetFiles) {
    const bytes = fs.readFileSync(path.join(projectDir, name));
    if (/\.png$/i.test(name)) {
      const display = gameTextureBytes(bytes);
      if (display !== bytes) {
        const copy = 'assets/wing-display-' + createHash('sha256').update(display).digest('hex') + '.png';
        if (assetFiles.has(copy) && !fs.readFileSync(path.join(projectDir, copy)).equals(display))
          throw Error('Conflicting display texture ' + copy);
        files[copy] = display;
        textureFiles[name] = './' + copy;
      } else {
        textureFiles[name] = './' + name.split('/').map(encodeURIComponent).join('/');
      }
    }
    files[name] =
      roleKind(name) || name.endsWith('.sheet.json')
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
  if (projectUsesBones(projectDir))
    for (const file of bonesModules) files['runtime/' + file] = fs.readFileSync(path.join(path.dirname(sdkPath), file));
  // A Spine 4.3 character plays with the official Spine runtime, which the game then carries with its licence.
  if (projectUsesSpine(projectDir)) Object.assign(files, spineRuntimeFiles(path.join(path.dirname(sdkPath), '..')));
  files['vendor/egret/llms.txt'] = fs.readFileSync(path.join(vendorDir, 'egret2d/llms.txt'));
  files[engineArchivePath] = fs.readFileSync(engineModulePath);

  const biblePath = projectFile(projectDir, '.wing/bible.md');
  // It had been `DESIGN.md`, and unpacked over `design.md` on a Mac or Windows, where the two are one name.
  if (biblePath) {
    files['BIBLE.md'] = strToU8(withoutPictures(fs.readFileSync(biblePath, 'utf8')) + '\n');
  }

  files['AGENTS.md'] = strToU8(
    `# ${project.title} (Egret Engine 7)\n\n` +
      `- Entry: \`${modular ? 'src/main.ts' : 'game.mjs'}\`. Web build: \`${webEntry}\`. Rule tests: \`tests/\`\n` +
      `- Design: \`design.md\`; plan: \`plan.json\`${files['BIBLE.md'] ? '; what the creator settled: \`BIBLE.md\`' : ''}\n` +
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
    ...(Object.keys(textureFiles).length ? { textureFiles } : {}),
    kinds: gameSlotKinds(projectDir),
    gameMusic: gamePlaysMusic(projectDir),
    sounds: slotSoundMap(slotsDoc.slots),
    tables: tablesDoc,
    layout: browserLayout(layoutDoc, assetFiles, file => './' + file.split('/').map(encodeURIComponent).join('/')),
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
<style>canvas { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }</style>
<link rel="icon" type="${icon.mime}" href="./${icon.name}" />
${icon.mime === 'image/svg+xml' ? '' : `<link rel="apple-touch-icon" href="./${icon.name}" />\n`}<link rel="manifest" href="./manifest.webmanifest" />
</head>
<body style="margin:0;background:#0B141B;overflow:hidden;font-family:Inter,'Noto Sans SC','Microsoft YaHei UI',sans-serif">
<script>
  window.__WING_STANDALONE_EGRET__ = true;
  window.__WING_INLINE_BOOT__ = ${JSON.stringify(pageBoot).replaceAll('<', '\\u003c')};
</script>
<script type="module" src="./${webEntry}"></script>
</body>
</html>\n`);

  // A custom startup module can have the same name as a generated runtime file.
  // Check after assembling the whole site, including on case-insensitive filesystems.
  const portable = name => name.normalize('NFC').toLowerCase();
  const occupied = new Map(Object.keys(files).map(name => [portable(name), name]));
  for (const { path: name, content } of dependencies) {
    const key = portable(name);
    const existing = occupied.get(key);
    const bytes = Buffer.from(content);
    if (existing && (existing !== name || !bytes.equals(files[existing])))
      throw Error('Conflicting source archive entry ' + name + '，请重命名项目依赖并更新导入后再导出。');
    files[name] = bytes;
    occupied.set(key, name);
  }
  const guard = referenceGuard(projectDir);
  for (const [file, bytes] of Object.entries(files)) guard.check(file, bytes);
  return Buffer.from(zipSync(files, { level: 6 }));
}
