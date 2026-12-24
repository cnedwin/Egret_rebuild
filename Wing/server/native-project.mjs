// SPDX-License-Identifier: Apache-2.0
// Compile the selected game, never run its code on the workstation. The native
// exporter bundles a single engine instance from the selected RSDK source kit.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { parse } from 'acorn';
import { transformSync } from 'esbuild';
import { referenceGuard } from './design-folder.mjs';
import { engineVersionOfDir } from './engine-versions.mjs';
import { prepareEffects } from './native-effects.mjs';
import { mobileSettings } from './mobile-project.mjs';
import { unlistedServers } from './release-kit.mjs';
import { bundlePlayableProject, playableProjectIs3d } from './playable-bundle.mjs';
import { metalShaders } from './shader-check.mjs';
import { allShadersTranslated } from './shader-compiler-part.mjs';
import { projectBoot, projectSlots, publicModule, validSegment } from './play-preview.mjs';
import { slotLevels } from './slot-lod.mjs';
import { projectUsesSpine } from './spine-runtime.mjs';

const json = value => Buffer.from(JSON.stringify(value) + '\n');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const portableName = value => value.split('/').every(part => validSegment(part) && /^[a-zA-Z0-9_][\w.-]*$/.test(part));

// Direct imports (music banks, custom mesh data) may be absent from slots.
// Package media and data files only. No links, editor backups or project code.
// `unpacked` is given the sounds of a kind that no package takes.
function packagedAssets(root, entries, unpacked) {
  const guard = referenceGuard(root);
  const names = new Set();
  const assets = Object.create(null);
  const read = (dir, depth) => {
    const source = path.join(root, dir);
    const stat = fs.lstatSync(source, { throwIfNoEntry: false });
    if (!stat) return;
    if (!stat.isDirectory() || depth > 12) throw new Error('请检查原生资源目录 ' + dir);
    for (const item of fs
      .readdirSync(source, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      if (item.name.startsWith('.')) continue;
      const file = dir + '/' + item.name;
      if (file.length > 1024 || !validSegment(item.name) || item.isSymbolicLink())
        throw new Error('不支持链接或无效资源名 ' + file);
      if (item.isDirectory()) {
        if (!/^(?:private|node_modules|backups)$/i.test(item.name)) read(file, depth + 1);
        continue;
      }
      const ext =
        /\.(png|jpg|jpeg|webp|wav|mp3|m4a|aac|ogg|glb|bin|bones\.json|sheet\.json|json|atlas|txt|fnt|skel|rgba)$/i.exec(
          file
        )?.[0];
      if (!ext && item.isFile() && /\.(?:opus|oga|weba|flac|aiff?|caf)$/i.test(file)) unpacked.push(file);
      if (!ext || !item.isFile()) continue;
      const key = portableName(file) && file.length <= 512 ? file : 'assets/' + sha(file) + ext;
      if (names.has(key.toLowerCase())) throw new Error('原生资源文件重名 ' + file);
      names.add(key.toLowerCase());
      entries[key] = fs.readFileSync(path.join(root, file));
      guard.check(file, entries[key]);
      assets[file] = key;
      assets[key] = key;
    }
  };
  read('assets', 0);
  return assets;
}

// What the audio of a player reads of one file.
const MAX_SOUND_BYTES = 16 * 1024 * 1024;

/** Why the player of a platform does not play a sound that a page plays, or nothing. */
function silence(target, file, bytes, packsOgg) {
  if (bytes.length > MAX_SOUND_BYTES) return '大于 16 MiB。请改用 MP3，或把它截短。';
  if (/\.wav$/i.test(file)) {
    const at = bytes.indexOf('fmt ', 12, 'latin1') + 8;
    const [format, channels, bits] = [0, 2, 14].map(offset =>
      at > 8 && at + 16 <= bytes.length ? bytes.readUInt16LE(at + offset) : 0
    );
    if (format !== 1 || bits !== 16 || channels < 1 || channels > 2) return '不是 16 位单声道或双声道的 PCM WAV。';
  }
  if (target === 'pc') {
    if (/\.(?:m4a|aac)$/i.test(file)) return 'PC 版不带 AAC 解码器。请改用 MP3、Ogg Vorbis 或 WAV。';
    if (/\.ogg$/i.test(file) && bytes.subarray(0, 4096).includes('OpusHead'))
      return 'PC 版不带 Opus 解码器。请改用 MP3、Ogg Vorbis 或 WAV。';
  }
  if (target === 'ios' && /\.ogg$/i.test(file) && !packsOgg())
    return 'iOS 不能播放 Ogg，这台电脑也不能把它转换成 AAC。请改用 MP3 或 M4A。';
}

/** The sounds of a game that its package would not play, each with why, for the author to hear of now. */
async function silentSounds(target, entries, assets, unpacked, dir, kit) {
  // The kit packs an Ogg file for iOS as AAC, where it knows how and this computer can read the file.
  const packing = path.join(kit, 'runtime-sdk/ios/packed-audio.mjs');
  const { readsOgg } = target === 'ios' && fs.existsSync(packing) ? await import(pathToFileURL(packing).href) : {};
  const files = new Map();
  for (const [file, key] of Object.entries(assets))
    if (!files.has(key) && /\.(?:wav|mp3|m4a|aac|ogg)$/i.test(key)) files.set(key, file);
  const silent = [...files].flatMap(([key, file]) => {
    const reason = silence(target, key, entries[key], () => readsOgg?.(path.join(dir, file)));
    return reason ? [{ file, reason }] : [];
  });
  const reason = '安装包不收这种格式。请改用 MP3、Ogg Vorbis 或 WAV。';
  return [...silent, ...unpacked.map(file => ({ file, reason }))];
}

export function validateMetadata(dir) {
  for (const name of [
    'wing.project.json',
    'wing.game.json',
    'release.json',
    'tables.json',
    'tuning.json',
    'layout.json',
    'slots.json'
  ]) {
    const full = path.join(dir, name);
    const stat = fs.lstatSync(full, { throwIfNoEntry: false });
    if (stat && (!stat.isFile() || !fs.readdirSync(dir).includes(name)))
      throw new Error('请在工程内使用普通文件 ' + name);
  }
}

async function portableBoot(dir, id, version, assets, entries, mode, slots) {
  const boot = projectBoot(dir, id);
  const prefix = '/games-live/' + encodeURIComponent(id) + '/';
  const resolve = value => {
    if (typeof value !== 'string') return undefined;
    const raw = value.split(/[?#]/, 1)[0];
    const name = raw.startsWith(prefix) ? raw.slice(prefix.length) : raw.replace(/^\.\//, '');
    if (Object.hasOwn(assets, name)) return assets[name];
    return assets[decodeURIComponent(name)];
  };
  for (const slot of slots) {
    if (!slot.id || (!boot.slots[slot.id] && !slot.file)) continue;
    const file = resolve(boot.slots[slot.id]) ?? resolve(slot.file);
    if (!file && /\.svg(?:[?#]|$)/i.test(boot.slots[slot.id] || slot.file))
      throw new Error(
        `「${slot.label || slot.id}」用的是 SVG 图，原生包放不进去。请在「美术与音效」里给它换一张 PNG。`
      );
    if (!file) throw new Error('原生资源必须随包提供，请检查资源槽 ' + slot.id);
    boot.slots[slot.id] = file;
    if (/\.bones\.json$/i.test(file)) {
      // Native hosts resolve local bundle entries only. Remove preview-only paths.
      const document = JSON.parse(entries[file]);
      const meta = document._wingBonesMeta;
      const bind = value => {
        const name = resolve(typeof value === 'string' ? value.replace(/^\/games-live\/[^/]+\//, '') : value);
        if (!name || !entries[name]) throw new Error('骨骼图集或贴图不在工程中 ' + slot.id);
        return name;
      };
      if (document.format !== 'egret.bones/1' || !meta?.atlasUrl) throw Error('骨骼文件格式无效 ' + slot.id);
      meta.atlasUrl = bind(meta.atlasUrl);
      if (meta.textureUrl) meta.textureUrl = bind(meta.textureUrl);
      if (meta.pageUrls) for (const name of Object.keys(meta.pageUrls)) meta.pageUrls[name] = bind(meta.pageUrls[name]);
      delete meta.previewUrl;
      entries[file] = Buffer.from(JSON.stringify(document));
    }
  }
  return {
    ...boot,
    assetBase: './',
    version,
    layout: JSON.parse(JSON.stringify(boot.layout), (_, value) =>
      typeof value === 'string' && value.startsWith(prefix) ? (resolve(value) ?? value) : value
    ),
    ...(mode === '3d' && (await slotLevels(boot.slots, (_, url) => entries[url])))
  };
}

// Native readText is bounded to 256 KiB per request. Preserve large tuning
// tables and prepared model levels without splitting a UTF-8 character.
function storeBoot(boot, entries) {
  const text = JSON.stringify(boot) + '\n';
  const limit = 256 * 1024;
  if (Buffer.byteLength(text) <= limit) {
    entries['wing-boot.json'] = Buffer.from(text);
    return ['wing-boot.json'];
  }
  return splitText(text, entries, 'wing-boot-');
}

function splitText(text, entries, prefix, first) {
  const limit = 256 * 1024;
  const names = [];
  let part = '',
    bytes = 0;
  function flush() {
    const name = !names.length && first ? first : prefix + names.length + '.txt';
    names.push(name);
    entries[name] = Buffer.from(part);
    part = '';
    bytes = 0;
  }
  for (const character of text) {
    const size = Buffer.byteLength(character);
    if (bytes + size > limit) flush();
    part += character;
    bytes += size;
  }
  if (bytes) flush();
  return names;
}

const portNames =
  'window, globalThis, document, navigator, localStorage, sessionStorage, location, Event, CustomEvent, EventTarget, URL, URLSearchParams, WebSocket, TextEncoder, TextDecoder, atob, btoa, Audio, HTMLAudioElement, Image, HTMLImageElement, ImageData, HTMLCanvasElement, Path2D, ResizeObserver, matchMedia, createImageBitmap, fetch, requestAnimationFrame, cancelAnimationFrame, setInterval, clearInterval, setTimeout, queueMicrotask, structuredClone, console';

// What a game has under these names comes from its `window` too, as in a page.
const windowNames =
  'self, addEventListener, removeEventListener, dispatchEvent, innerWidth, innerHeight, devicePixelRatio, DeviceOrientationEvent, DeviceMotionEvent, ondeviceorientation, ondevicemotion, GeolocationPositionError';
const languageNames = new Set(runInNewContext('Object.getOwnPropertyNames(globalThis)'));

function* nodesOf(source) {
  const pending = [parse(source, { sourceType: 'module', ecmaVersion: 'latest' })];
  while (pending.length) {
    const node = pending.pop();
    yield node;
    for (const value of Object.values(node))
      for (const child of Array.isArray(value) ? value : [value])
        if (typeof child?.type === 'string') pending.push(child);
  }
}
const nameOf = ({ computed, property, key = property }) => (computed ? key.value : (key.name ?? key.value));

// Whether a `fit` that fills its window is written in the game, as in the options of `wingPlay`.
function fillsWindow(source) {
  const fills = /(["'`])(?:expand|fixed(?:Width|Height|Narrow|Wide))\1/;
  for (const node of nodesOf(source))
    if (
      node.type === 'Property' &&
      nameOf(node) === 'fit' &&
      fills.test(source.slice(node.value.start, node.value.end))
    )
      return true;
  return false;
}

/**
 * What a game asks of its phone by the names of a page: its package asks the system for these, and for no other. Where
 * the game hands on the whole `navigator`, any property of such a name may be the one that is read from it. Where it
 * reads one by a name that it makes as it runs, any text that is such a name may be that one too.
 */
export function sensesOf(source) {
  const isNavigator = node =>
    node?.type === 'Identifier'
      ? node.name === 'navigator'
      : node?.type === 'MemberExpression' && nameOf(node) === 'navigator';
  const listens = name => /^(?:on)?device(?:orientation|motion)$/.test(name);
  const read = new Set(),
    names = new Set(),
    texts = new Set(),
    // The walk comes to a node before those that it holds: these are ones of which it knows by then what is read.
    known = new Set();
  let isWhole = false,
    hears = false;
  for (const node of nodesOf(source)) {
    if (isNavigator(node) && !known.has(node)) isWhole = true;
    if (node.type === 'Literal') {
      hears ||= listens(node.value);
      texts.add(node.value);
    } else if (node.type === 'TemplateElement') hears ||= listens(node.value.cooked);
    else if (node.type === 'Property') names.add(nameOf(node));
    else if (node.type === 'MemberExpression') {
      names.add(nameOf(node));
      hears ||= listens(nameOf(node));
      known.add(node.property);
      if (isNavigator(node.object)) {
        known.add(node.object);
        read.add(nameOf(node));
      }
    } else if (node.type === 'VariableDeclarator' && isNavigator(node.init) && node.id.type === 'ObjectPattern') {
      known.add(node.init);
      for (const entry of node.id.properties) if (entry.type === 'Property') read.add(nameOf(entry));
    } else if (node.type === 'BinaryExpression' && node.operator === 'in' && isNavigator(node.right)) {
      known.add(node.right);
      read.add(node.left.value);
    } else if (node.type === 'UnaryExpression' && node.operator === 'typeof') known.add(node.argument);
  }
  const isAny = read.has(undefined);
  const asks = name => read.has(name) || ((isWhole || isAny) && names.has(name)) || (isAny && texts.has(name));
  return Object.entries({ vibrate: asks('vibrate'), motion: hears, location: asks('geolocation') })
    .filter(([, isAsked]) => isAsked)
    .map(([name]) => name);
}

/**
 * The names of the engine that make custom 2D shaders. A native game carries the part of the engine that reads and
 * prints them only where one of its modules has such a name.
 */
const SHADER_NAMES =
  /\b(?:compileShader2D|createShader2D|createShaderFilter2D|createShaderMaterial2D|prepareShaders2D|CustomFilter)\b/;
const SHADER_MODULE = 'wing-shaders.mjs';

/**
 * In a page, what is on `window` is there under its bare name as well, what the game itself puts there included. Here
 * `window` is a value of the scope that the game runs in, so such a bare name is read from it.
 */
function readFromWindow(source) {
  const isWindow = node => node?.type === 'Identifier' && (node.name === 'window' || node.name === 'globalThis');
  const names = new Set(windowNames.split(', ')),
    used = new Set();
  for (const node of nodesOf(source)) {
    if (node.type === 'Identifier') used.add(node.name);
    else if (node.type === 'AssignmentExpression' && isWindow(node.left.object)) names.add(nameOf(node.left));
    else if (node.type === 'CallExpression' && node.callee.object?.name === 'Object' && isWindow(node.arguments[0])) {
      const [, what] = node.arguments;
      if (nameOf(node.callee) === 'defineProperty') names.add(what?.value);
      if (nameOf(node.callee) === 'assign')
        for (const { type, ...entry } of what?.properties ?? []) if (type === 'Property') names.add(nameOf(entry));
    }
  }
  const given = new Set([...portNames.split(', '), ...languageNames]);
  const bare = [...names].filter(name => used.has(name) && !given.has(name));
  if (bare.length === 0) return source;
  const define = Object.fromEntries(bare.map(name => [name, 'window.' + name]));
  return transformSync(source, { define, minify: true, legalComments: 'inline' }).code;
}

// Each open creates a fresh lexical scope. Nothing is installed on the JS VM's
// global object and all imported game modules share this one Wing controller.
function launchModule(source, settings, tuningSpec, bootFiles, hasShaders) {
  const result =
    [
      "import {openWingGame} from './wing-session.mjs';",
      "import {createWingPorts} from './wing-ports.mjs';",
      ...(tuningSpec ? ["import {startTuning} from './rsdk-tuning-runtime.mjs';"] : []),
      ...(hasShaders ? ["import * as shaders from './" + SHADER_MODULE + "';"] : []),
      'async function run({' + portNames + '}) {',
      source,
      '}',
      'export async function openGame(host, options) {',
      "  let text = '';",
      '  for (const part of ' + JSON.stringify(bootFiles) + ') text += await host.assets.readText(part,host.signal);',
      '  const boot = JSON.parse(text);',
      ...(tuningSpec ? ['  startTuning(host,' + JSON.stringify(tuningSpec) + ',boot.tuning);'] : []),
      '  const project = ' + JSON.stringify(settings) + ';',
      '  const start = async session => run(await createWingPorts(session, boot, project));',
      '  return openWingGame(host, { ...project, language: boot.language, start' +
        (hasShaders ? ', shaders' : '') +
        ' }, options);',
      '}'
    ].join('\n') + '\n';
  parse(result, { sourceType: 'module', ecmaVersion: 'latest' });
  return Buffer.from(result);
}

/** A module of the package, and each that it imports from beside it, read one after another. */
function withImports(entries, name, read) {
  if (Object.hasOwn(entries, name)) return;
  entries[name] = read(name);
  for (const [, next] of entries[name].toString().matchAll(/ from '\.\/([\w-]+\.mjs)';/g))
    withImports(entries, next, read);
}

export async function nativeProject({ projectDir, vendorDir, sdkPath, engineVersion, rsdkRoot, tuningSpec }, target) {
  if (!['ios', 'android', 'harmonyos', 'pc'].includes(target)) throw new Error('未知移动平台');
  const dir = fs.realpathSync.native(projectDir);
  const kit = rsdkRoot ?? path.resolve(import.meta.dirname, '../..');
  const runtime = path.join(kit, 'runtime-sdk/project');
  const entries = Object.create(null);
  // The session is that of the chosen build kit.
  const fromKit = file => {
    const full = path.join(runtime, file);
    if (!fs.lstatSync(full, { throwIfNoEntry: false })?.isFile() || !fs.readdirSync(runtime).includes(file))
      throw new Error('请安装含 Wing 原生运行时的 RSDK 构建套件。缺少 ' + file);
    return fs.readFileSync(full);
  };
  withImports(entries, 'wing-session.mjs', fromKit);
  validateMetadata(dir);
  const {
    surfacePlayers = [],
    sensePlayers = [],
    wingCapabilities
  } = await import(pathToFileURL(path.join(runtime, 'wing-profile.mjs')).href);
  const entry = publicModule(dir, 'src/main.ts') || publicModule(dir, 'game.mjs');
  if (!entry) throw new Error('原生打包需要 src/main.ts 或 game.mjs 游戏入口。');
  if (projectUsesSpine(dir)) throw new Error('含 Spine 插件的 Wing 项目请提供原生骨骼入口。');
  const {
    id,
    width,
    height,
    mode: declared,
    locationPurpose
  } = JSON.parse(fs.readFileSync(path.join(dir, 'wing.project.json'), 'utf8'));
  if (!id || typeof id !== 'string' || ![width, height].every(x => Number.isInteger(x) && x > 0 && x <= 4096))
    throw new Error('请在工程中提供游戏 ID 和 1 至 4096 的舞台宽高。');
  const mode = playableProjectIs3d(dir, declared) ? '3d' : '2d';
  const engineModulePath = path.join(vendorDir, 'egret' + mode, 'egret' + mode + '.mjs');
  const unpacked = [];
  const assets = packagedAssets(dir, entries, unpacked);
  const silent = await silentSounds(target, entries, assets, unpacked, dir, kit),
    unlisted = unlistedServers(dir);
  const { name, orientation, version } = mobileSettings(dir);
  const slots = projectSlots(dir, id).slots;
  const boot = await portableBoot(dir, id, version, assets, entries, mode, slots);
  // Read large skeletons lazily. Keep the first part at its original path so
  // slot lookup and the package's list of files still have the same identity.
  const boneChunks = [];
  for (const file of new Set(Object.values(assets))) {
    if (!/\.(?:bones\.json|atlas)$/i.test(file) || entries[file].length <= 256 * 1024) continue;
    const text = new TextDecoder('utf-8', { fatal: true }).decode(entries[file]);
    const names = splitText(text, entries, 'wing-bones-' + boneChunks.length + '-', file);
    (boot.bonesTextParts ??= {})[file] = names;
    boneChunks.push(...names.slice(1));
  }
  const bootFiles = storeBoot(boot, entries);
  const effects = await prepareEffects(boot.tables);
  entries[effects.path] = effects.bytes;
  const assetNames = [...new Set([...Object.values(assets), ...boneChunks, ...bootFiles, effects.path])].sort();
  const required = wingCapabilities(mode);
  // Prepared levels are authenticated against the original vertex streams.
  // Keep those bytes, and any loose binary assets outside the model slots.
  const nativeModels = [];
  if (target === 'ios' && mode === '3d') {
    const pinned = new Set((boot.modelLevels ?? []).map(([id]) => boot.slots[id]));
    const models = new Set();
    for (const { id, kind } of slots) {
      const file = boot.slots[id];
      if (kind !== 'model3d') pinned.add(file);
      else if (typeof file === 'string' && /\.glb$/i.test(file)) models.add(file);
    }
    nativeModels.push(...[...models].filter(file => !pinned.has(file)).sort());
  }
  // Each player reads one language: Metal on iOS, WGSL on computers, GLSL on Android and HarmonyOS.
  const shaderNotes = [];
  const shaderTarget = { ios: 'msl', android: 'glsl', harmonyos: 'glsl' }[target] ?? 'wgsl';
  let hasShaders = false;
  const code = readFromWindow(
    await bundlePlayableProject({
      projectDir: dir,
      engineModulePath,
      sdkPath,
      native: true,
      shaderTarget,
      shaderNotes,
      onSource: text => void (hasShaders ||= SHADER_NAMES.test(text))
    })
  );
  const shaders2D = target === 'ios' ? metalShaders(shaderNotes) : [];
  // A kit from before custom shaders has no such module.
  hasShaders &&= fs.existsSync(path.join(runtime, SHADER_MODULE));
  if (hasShaders) withImports(entries, SHADER_MODULE, fromKit);
  const requiredV8Features = ['Intl', 'WebAssembly'].filter(name => new RegExp('\\b' + name + '\\b').test(code));
  // Any other player shows the design, with bars where its surface has another shape.
  const dynamicViewport = surfacePlayers.includes(target) && fillsWindow(code);
  // A player without them, as one on a computer, leaves a game to what it does in a page without them.
  const nativeSenses = sensePlayers.includes(target) ? sensesOf(code) : [];
  entries['project.json'] = json({
    name,
    width,
    height,
    orientation,
    entry: 'main.mjs',
    script: 'main.mjs',
    portableEntry: 'game.mjs',
    ...(requiredV8Features.length && { requiredV8Features }),
    ...(dynamicViewport && { dynamicViewport }),
    ...(nativeSenses.length && { nativeSenses }),
    // The author's own words of why, which the system shows with its question. The kit has some for a game without.
    ...(nativeSenses.includes('location') && { locationPurpose }),
    pages: [],
    assets: assetNames,
    ...(target === 'ios' && mode === '3d' && { nativeModels }),
    // Xcode builds these with the app, so that none is built while the game runs.
    ...(shaders2D.length && { nativeMetal: { shaders2D } }),
    // Then the package goes without what translates one while the game runs.
    ...(hasShaders && allShadersTranslated(shaderNotes) && { shadersTranslated: true }),
    nativeCapabilities: { required }
  });
  entries['game.mjs'] = launchModule(
    code,
    { width, height, mode, assets, ranges: effects.ranges },
    tuningSpec,
    bootFiles,
    hasShaders
  );
  entries['main.mjs'] = Buffer.from(
    [
      "import {installAndroidPortableProject} from '@egret/android-player-portable';",
      "import {openGame} from './game.mjs';",
      'installAndroidPortableProject({width:' +
        width +
        ',height:' +
        height +
        (dynamicViewport ? ',dynamicViewport:true' : '') +
        ',openGame:host=>openGame(host,{state:value=>globalThis.EgretNativePlayer.state(JSON.stringify(value))})});',
      ''
    ].join('\n')
  );
  // The page that the game sees, which it has under another name in the package.
  withImports(entries, 'wing-ports.mjs', file =>
    fs.readFileSync(new URL(file === 'wing-ports.mjs' ? './native-ports.mjs' : './' + file, import.meta.url))
  );
  const inventory = Object.keys(entries)
    .sort()
    .map(file => [file, entries[file].length, sha(entries[file])]);
  return {
    entries,
    receipt: {
      schema: 1,
      target,
      runtime: 'native',
      engine: engineVersion || engineVersionOfDir(vendorDir),
      entry: 'game.mjs',
      mode,
      width,
      height,
      assets: assetNames.length,
      effectCues: effects.ranges.length,
      ...(silent.length && { silentSounds: silent }),
      ...(unlisted.length && { unlistedServers: unlisted }),
      sha256: sha(json(inventory)),
      bytes: inventory.reduce((n, row) => n + row[1], 0)
    }
  };
}
