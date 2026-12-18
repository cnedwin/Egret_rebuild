#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Usage: node tools/wechat/export-wechat.mjs --esbuild <installed esbuild module> --game <game folder> --out <new folder>
//          [--entry src/main.mjs] [--appid <AppID>] [--orientation portrait|landscape] [--name <project name>] [--no-minify]
//          [--playwright <installed Playwright index.mjs>]
//
// Turns a browser game made with the engine into a WeChat mini game project: the folder that WeChat DevTools opens
// and that is uploaded to the WeChat platform. The game's own page (index.html) gives its import map, which names
// where each module of the engine is, and the elements its code looks up by id. The tool:
//
//  - bundles the game's entry and every module it reaches into one script, following that import map, with each
//    module's import.meta.url naming its file under https://game.local/ so `new URL('../x.json', import.meta.url)`
//    still finds the file;
//  - writes game.js: tools/wechat/adapter.js first (a window, a document, fetch, images, storage, sound and pointer
//    events made from wx), then the game, run with those names bound to the adapter's objects and every other name a
//    page has bound to nothing, so the game cannot reach what a mini game does not have;
//  - copies the game's other files (pictures, sounds, levels) whose kinds WeChat accepts, and writes game.json and
//    project.config.json; with --playwright, WebP pictures are written again as JPEG (or PNG where a pixel is not
//    opaque) by a headless Chromium, since WeChat on some phones does not decode WebP, and the adapter finds them
//    under their new names. A data file at the root of the game or under src is copied when the code or the page names
//    it. Every file left out is in the report with its reason (code, pages, tool folders, names that begin with a dot,
//    data nothing names, kinds WeChat refuses), and no path of the package is written twice;
//  - reports the package's size against WeChat's limits (4 MB for the main package, 30 MB in all) and refuses files
//    WeChat will not upload.
//
// The result is checked in a headless browser with a stand-in for wx (tools/wechat/check-minigame.mjs). Uploading it
// needs the game's AppID and its upload key, from the WeChat platform: open the folder in WeChat DevTools and press
// Upload, or use miniprogram-ci with the key.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { physicalPathKey } from '../lib/file-identity.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ORIGIN = 'https://game.local/';
export const MAIN_PACKAGE_LIMIT = 4 * 1024 * 1024;
export const TOTAL_LIMIT = 30 * 1024 * 1024;
/** The kinds of file WeChat uploads in a mini game package, from its documentation's whitelist (the common ones). */
export const UPLOADABLE = new Set(
  'png jpg jpeg gif svg webp bmp ico tif tiff mp3 wav ogg m4a aac silk mp4 m3u8 json xml csv txt tsv ttf otf woff woff2 fnt atlas bin glb gltf obj fbx dae wasm br unityweb pvr astc ktx ktx2 etc pkm basis plist skel cconb md'.split(
    ' '
  )
);
/** The names a page has that a mini game does not, which the game sees as the adapter's or as nothing. */
export const PAGE_NAMES = [
  'window',
  'self',
  'globalThis',
  'document',
  'navigator',
  'location',
  'localStorage',
  'sessionStorage',
  'fetch',
  'Response',
  'Request',
  'Headers',
  'performance',
  'URL',
  'URLSearchParams',
  'TextEncoder',
  'TextDecoder',
  'Image',
  'HTMLImageElement',
  'HTMLCanvasElement',
  'Text',
  'Document',
  'HTMLDocument',
  'CSSStyleDeclaration',
  'DOMRectReadOnly',
  'HTMLElement',
  'Element',
  'Node',
  'Event',
  'EventTarget',
  'CustomEvent',
  'PointerEvent',
  'MouseEvent',
  'KeyboardEvent',
  'TouchEvent',
  'FocusEvent',
  'WheelEvent',
  'UIEvent',
  'InputEvent',
  'AbortController',
  'AbortSignal',
  'ResizeObserver',
  'MutationObserver',
  'IntersectionObserver',
  'matchMedia',
  'getComputedStyle',
  'devicePixelRatio',
  'addEventListener',
  'removeEventListener',
  'dispatchEvent',
  'AudioContext',
  'webkitAudioContext',
  'structuredClone',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'screen',
  'history',
  'alert',
  'confirm',
  'prompt',
  'open',
  'OffscreenCanvas',
  'ImageBitmap',
  'createImageBitmap',
  'ImageData',
  'DOMException',
  'Blob',
  'File',
  'FileReader',
  'FontFace',
  'Worker',
  'SharedWorker',
  'indexedDB',
  'caches',
  'XMLHttpRequest',
  'WebSocket',
  'Audio',
  'HTMLAudioElement',
  'HTMLVideoElement',
  'HTMLMediaElement',
  'VideoFrame',
  'MediaSource',
  'BroadcastChannel',
  'MessageChannel',
  'visualViewport',
  'customElements',
  'DOMParser',
  'XMLSerializer',
  'Path2D',
  'DOMMatrix',
  'DOMRect',
  'GPU',
  'WebGL2RenderingContext',
  'WebGLRenderingContext',
  'GPUCanvasContext',
  'crypto',
  'reportError',
  'speechSynthesis',
  'SpeechSynthesisUtterance',
  'Notification',
  'ServiceWorker',
  'EventSource',
  'Gamepad',
  'GamepadEvent',
  // A canvas's 2D drawing and WebAssembly are not names of a mini game's global: WeChat gives a 2D context from
  // wx.createCanvas() with no class to name, and WXWebAssembly in place of WebAssembly. Code that needs them asks the
  // canvas, as the engine's text does.
  'CanvasRenderingContext2D',
  'OffscreenCanvasRenderingContext2D',
  'ImageBitmapRenderingContext',
  'CanvasGradient',
  'CanvasPattern',
  'TextMetrics',
  'WebAssembly',
  'CSS',
  'FontFaceSet',
  'HTMLInputElement',
  'HTMLTextAreaElement',
  'getSelection',
  'requestIdleCallback',
  'cancelIdleCallback'
];

function refuse(message) {
  return Object.assign(new Error(message), { code: 'WECHAT_EXPORT' });
}

/**
 * The subpackages asked for, as `{ name, root }` with `root` a folder of the game, written with forward slashes and
 * no slash at either end. Names are letters, digits, `_` and `-`; no two share a name, and no folder holds another.
 */
export function readSubpackages(gameDir, subpackages) {
  if (!Array.isArray(subpackages)) throw refuse('subpackages is a list of { name, root }');
  const parts = subpackages.map(part => {
    if (part === null || typeof part !== 'object') throw refuse('A subpackage is { name, root }');
    const { name } = part;
    const root = String(part.root ?? '')
      .split(path.sep)
      .join('/')
      .replace(/^\.\/+/, '')
      .replace(/^\/+|\/+$/g, '');
    if (typeof name !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(name))
      throw refuse('A subpackage name is 1 to 64 letters, digits, _ or -: ' + name);
    if (!root || root.split('/').some(piece => piece === '' || piece === '.' || piece === '..'))
      throw refuse('The folder of subpackage ' + name + ' is not a folder of the game: ' + part.root);
    const full = path.join(gameDir, ...root.split('/'));
    if (!fs.existsSync(full) || !fs.statSync(full).isDirectory())
      throw refuse('The folder of subpackage ' + name + ' is not in the game: ' + root);
    if (/^src(\/|$)/.test(root))
      throw refuse('The code of the game is bundled into game.js; ' + root + ' cannot be a subpackage');
    return { name, root };
  });
  for (const [index, part] of parts.entries())
    for (const other of parts.slice(index + 1)) {
      if (part.name === other.name) throw refuse('Two subpackages are named ' + part.name);
      if ((part.root + '/').startsWith(other.root + '/') || (other.root + '/').startsWith(part.root + '/'))
        throw refuse('Subpackage folders ' + part.root + ' and ' + other.root + ' hold one another');
    }
  return parts;
}

/** The import map of a game's index.html (inline or vendored script), as absolute file paths by specifier. */
export function readImportMap(gameDir) {
  const root = path.resolve(gameDir);
  const htmlPath = path.join(gameDir, 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  const match = /<script\b[^>]*\btype=["']importmap["'][^>]*>\s*(\{[\s\S]*?\})\s*<\/script>/i.exec(html);
  if (match) {
    const imports = JSON.parse(match[1]).imports ?? {};
    return Object.fromEntries(Object.entries(imports).map(([spec, target]) => [spec, path.resolve(gameDir, target)]));
  }
  const external = /<script\b[^>]*\bsrc=["']([^"']*importmap\.js)["'][^>]*>\s*<\/script>/i.exec(html);
  if (external) {
    const scriptFile = path.resolve(root, external[1]);
    const rel = path.relative(root, scriptFile);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw refuse(external[1] + ' is outside the game folder');
    const jsonSibling = path.join(path.dirname(scriptFile), 'importmap.json');
    if (fs.existsSync(jsonSibling)) {
      const imports = JSON.parse(fs.readFileSync(jsonSibling, 'utf8')).imports ?? {};
      return Object.fromEntries(Object.entries(imports).map(([spec, target]) => [spec, path.resolve(root, target)]));
    }
    if (fs.existsSync(scriptFile)) {
      const scriptText = fs.readFileSync(scriptFile, 'utf8');
      const mapMatch = /\bconst\s+imports\s*=\s*(\{[\s\S]*?\});/.exec(scriptText);
      if (mapMatch) {
        const imports = JSON.parse(mapMatch[1]);
        const scriptDir = path.dirname(scriptFile);
        return Object.fromEntries(
          Object.entries(imports).map(([spec, target]) => [spec, path.resolve(scriptDir, target)])
        );
      }
    }
  }
  throw refuse(htmlPath + ' has no import map');
}

/**
 * The elements of the page's body that the game may look up: every element, with its tag, id, classes and text,
 * nested as in the page. Scripts, styles and noscript are left out.
 */
export function readPageSkeleton(gameDir) {
  const html = fs.readFileSync(path.join(gameDir, 'index.html'), 'utf8');
  const body = (/<body[^>]*>([\s\S]*)<\/body>/i.exec(html) ?? [])[1] ?? '';
  const cleaned = body.replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  const root = { children: [] },
    stack = [root];
  const VOID = new Set(['img', 'br', 'hr', 'input', 'meta', 'link', 'source', 'area', 'col', 'embed', 'wbr', 'track']);
  const token = /<\/?([a-zA-Z][\w-]*)([^>]*)>|([^<]+)/g;
  for (let m; (m = token.exec(cleaned)); ) {
    if (m[3] !== undefined) {
      const text = m[3].trim();
      if (text) stack[stack.length - 1].text = ((stack[stack.length - 1].text ?? '') + ' ' + text).trim();
      continue;
    }
    const tag = m[1].toLowerCase();
    if (m[0].startsWith('</')) {
      while (stack.length > 1 && stack.pop().tag !== tag);
      continue;
    }
    const attrs = m[2];
    const node = { tag, children: [] };
    const id = /\bid="([^"]*)"/.exec(attrs);
    const cls = /\bclass="([^"]*)"/.exec(attrs);
    if (id) node.id = id[1];
    if (cls) node.className = cls[1];
    stack[stack.length - 1].children.push(node);
    if (!VOID.has(tag) && !attrs.trim().endsWith('/')) stack.push(node);
  }
  const prune = node => ({
    tag: node.tag,
    ...(node.id ? { id: node.id } : {}),
    ...(node.className ? { className: node.className } : {}),
    ...(node.text ? { text: node.text } : {}),
    ...(node.children.length ? { children: node.children.map(prune) } : {})
  });
  return { body: root.children.map(prune) };
}

/**
 * The game bundled into one script with top-level awaits, following the page's import map. `inputs` are the files the
 * bundle holds, data the code imports among them, as absolute paths from esbuild's metafile; none when the bundler
 * gives no metafile. `references` is the code without the comment esbuild writes above each of those modules, a line
 * `// <path>` that names the module's file, and without the key of its wrapper, a line `"<path>"(exports, module) {`;
 * neither is a reference to the file.
 */
export async function bundleGame({ esbuild, gameDir, entry, importMap }) {
  const map = importMap ?? readImportMap(gameDir);
  // The metafile names each input relative to the working directory, and the bundle writes those names into its module
  // comments and wrapper keys. The game's own folder keeps game.js the same wherever the export runs from, and free of
  // the path segments above the game.
  // esbuild resolves links in the paths of its inputs, so the folder is given with its links resolved.
  const workingDir = fs.realpathSync(path.resolve(gameDir));
  const result = await esbuild.build({
    entryPoints: [path.resolve(gameDir, entry)],
    absWorkingDir: workingDir,
    metafile: true,
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    write: false,
    logLevel: 'silent',
    mainFields: ['module', 'main'],
    plugins: [
      {
        name: 'import-map',
        setup(build) {
          build.onResolve({ filter: /^[^./]/ }, args => {
            // The entry point comes as an absolute path, which on Windows begins with a drive letter: not a bare name.
            if (args.kind === 'entry-point') return undefined;
            if (map[args.path]) return { path: map[args.path] };
            throw refuse('The page has no import map entry for ' + args.path + ' (imported by ' + args.importer + ')');
          });
          build.onLoad({ filter: /\.(m?js)$/ }, args => {
            let text = fs.readFileSync(args.path, 'utf8');
            if (text.includes('import.meta.url')) {
              const name = ORIGIN + path.relative(gameDir, args.path).split(path.sep).join('/');
              text = text.replaceAll('import.meta.url', JSON.stringify(name));
            }
            return { contents: text, loader: 'js' };
          });
        }
      }
    ]
  });
  const code = result.outputFiles[0].text.replace(/^export\s*\{[^}]*\};?\s*$/gm, '');
  const names = Object.keys(result.metafile?.inputs ?? {});
  // A module's file is named by the comment above it and, for a data file or a CommonJS module, by the key of its
  // wrapper: `"src/data/lazy.json"(exports, module) {` or `"src/data/lazy.json"() {`. Neither is the game naming it.
  const comments = new Set(names.map(name => '// ' + name));
  const wrapperKeys = new Set(
    names.flatMap(name => [`${JSON.stringify(name)}(exports, module) {`, `${JSON.stringify(name)}() {`])
  );
  const references = code
    .split('\n')
    .filter(line => !comments.has(line.trim()) && !wrapperKeys.has(line.trim()))
    .join('\n');
  return { code, warnings: result.warnings, inputs: names.map(name => path.resolve(workingDir, name)), references };
}

/** game.js: the adapter, then the game run as an async function of the page's names. */
export function gameScript({ adapter, page, bundle }) {
  const names = PAGE_NAMES;
  return [
    '// Made by tools/wechat/export-wechat.mjs of the Egret engine: the adapter, then the game.',
    "var __G = typeof GameGlobal !== 'undefined' ? GameGlobal : globalThis;",
    adapter,
    `var __egret = installEgretWechatAdapter(__G, ${JSON.stringify(page)});`,
    `var __names = __egret.globals;`,
    `(async function (${names.join(', ')}) {`,
    bundle,
    `})(${names.map(name => `__names[${JSON.stringify(name)}]`).join(', ')}).catch(function (error) {`,
    "  console.error('The game stopped:', error && error.stack ? error.stack : error);",
    '  if (__G.__egretFailed) __G.__egretFailed(error);',
    '});',
    ''
  ].join('\n');
}

/** Top-level folders of code, tests and tools, left out whole: their code reaches the package through the bundle. */
export const TOOL_FOLDERS = Object.freeze(['vendor', 'test', 'tests', 'tools', 'node_modules', 'dist']);
const CODE = new Set(['mjs', 'js', 'ts']);
const PAGES = new Set(['html', 'css']);
/** Kinds of file at the root of the game that the package carries when the code or the page names them. */
const ROOT_DATA = new Set(['json', 'txt', 'md']);

/**
 * Why the export leaves an entry of the game out of the package. Every file it meets is carried as it is, written again
 * in another format (`transcoded`), or left out for one of these reasons.
 */
export const LEFT_REASONS = Object.freeze({
  'not-uploadable': 'WeChat does not upload a file of this kind',
  'not-named': 'a data file at the root of the game or under src whose name neither the code nor index.html contains',
  bundled:
    'a data file at the root of the game or under src that the code imports and names nowhere else: game.js has it',
  'not-a-file': 'neither a file nor a folder: a link to a folder or to nothing, or a device',
  hidden: 'its name begins with a dot',
  'tool-folder': 'a top-level folder of code, tests or tools, left out whole: ' + TOOL_FOLDERS.join(', '),
  code: 'code, which reaches the package bundled into game.js',
  page: 'a page or a style sheet, which a mini game does not show',
  'source-map': 'a source map'
});

/**
 * Whether a text names a file: the file's name stands in it with no letter, digit, `_`, `-` or `.` against either end,
 * so `fetch('./levels.json')` names levels.json and `old-levels.json` does not.
 */
export function namesFile(text, name) {
  for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1)) {
    const before = text.slice(Math.max(0, at - 2), at),
      after = text.slice(at + name.length, at + name.length + 2);
    if (!/[\p{L}\p{N}_.-]$/u.test(before) && !/^[\p{L}\p{N}_.-]/u.test(after)) return true;
  }
  return false;
}

/**
 * Every entry of the game folder and what the export does with it, in the order of a walk through folders sorted by
 * name. A file the package carries is `{ rel, path, full, ext, carry: true, uploadable: true, bytes }`, written again
 * when it is a WebP and a transcoder is given; an entry left out is `{ rel, path, full, reason }` with a reason of
 * LEFT_REASONS, and a folder left out whole is one entry with `folder: true`, not read. `rel` is the path in the
 * spelling of this system and `path` the same with forward slashes.
 *
 * Code, pages and source maps are left out, and so are the root's tool folders and names that begin with a dot. A data
 * file at the root or under src is carried when `named(fileName, fullPath)` says the game names it (the export asks the
 * bundled code and index.html), since the game then loads it at run time. One that `bundled(fullPath)` says the bundle
 * holds is otherwise left out, as game.js carries it. A subpackage's own game.js is carried. Every other file is
 * carried when WeChat uploads its kind.
 */
export function gameFiles(gameDir, { named = () => false, bundled = () => false, subpackages = [] } = {}) {
  const entries = new Set(subpackages.map(part => part.root + '/game.js'));
  const rows = [];
  const walk = dir => {
    const list = fs.readdirSync(dir, { withFileTypes: true });
    list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of list) {
      const full = path.join(dir, entry.name),
        rel = path.relative(gameDir, full),
        posix = rel.split(path.sep).join('/'),
        atRoot = !posix.includes('/');
      const leave = (reason, more = {}) => rows.push({ rel, path: posix, full, reason, ...more });
      if (entry.name.startsWith('.')) {
        leave('hidden', entry.isDirectory() ? { folder: true } : {});
        continue;
      }
      if (entry.isDirectory()) {
        if (atRoot && TOOL_FOLDERS.includes(entry.name)) leave('tool-folder', { folder: true });
        else walk(full);
        continue;
      }
      // A link is followed to a file, as before; one to a folder or to nothing, and anything else, is not a file.
      let stat;
      try {
        stat = fs.statSync(full);
      } catch {}
      if (!stat?.isFile()) {
        leave('not-a-file');
        continue;
      }
      const ext = path.extname(entry.name).slice(1).toLowerCase();
      const carry = () => rows.push({ rel, path: posix, full, ext, carry: true, uploadable: true, bytes: stat.size });
      const data = (atRoot && ROOT_DATA.has(ext)) || (posix.startsWith('src/') && UPLOADABLE.has(ext));
      if (entries.has(posix)) carry();
      else if (CODE.has(ext)) leave('code');
      else if (ext === 'map') leave('source-map');
      else if (PAGES.has(ext)) leave('page');
      else if (data && named(entry.name, full)) carry();
      else if (data && bundled(full)) leave('bundled');
      else if (data) leave('not-named');
      else if (!UPLOADABLE.has(ext)) leave('not-uploadable', { ext, uploadable: false, bytes: stat.size });
      else carry();
    }
  };
  walk(gameDir);
  return rows;
}

/** The files the package carries as they are, and those of a kind WeChat refuses (`uploadable: false`). */
export function assetFiles(gameDir) {
  return gameFiles(gameDir)
    .filter(row => row.carry || row.reason === 'not-uploadable')
    .map(({ rel, full, ext, uploadable, bytes }) => ({ rel, full, ext, uploadable, bytes }));
}

/**
 * The key of a file of the game for comparison with the bundle's inputs, which esbuild names with links resolved; none
 * for a path the comparison does not take.
 */
function fileKey(file) {
  let real = path.resolve(file);
  try {
    real = fs.realpathSync.native(real);
  } catch {}
  try {
    return physicalPathKey(real);
  } catch {
    return undefined;
  }
}

/** Formats written again by a transcoder: WebP is not decoded by every phone's WeChat. */
export const TRANSCODED = new Set(['webp']);

/**
 * The key of a path of the package. Names that differ only in case or in Unicode composition are one file on the
 * volumes of macOS and Windows, where WeChat DevTools opens the package, so they share a key.
 */
function packageKey(rel) {
  return rel.split(path.sep).join('/').normalize('NFC').toLowerCase();
}

/**
 * A transcoder that decodes each picture in a headless Chromium and writes it as JPEG (quality 0.9) where every pixel
 * is opaque and as PNG otherwise. Call close() when done.
 */
export async function chromiumTranscoder(chromium) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const transcode = async (bytes, ext) => {
    const result = await page.evaluate(
      async ({ data, type }) => {
        const binary = Uint8Array.from(atob(data), c => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([binary], { type }));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height),
          context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
        let opaque = true;
        for (let i = 3; i < pixels.length && opaque; i += 4) opaque = pixels[i] === 255;
        const blob = await canvas.convertToBlob(opaque ? { type: 'image/jpeg', quality: 0.9 } : { type: 'image/png' });
        const out = new Uint8Array(await blob.arrayBuffer());
        let text = '';
        for (let i = 0; i < out.length; i += 0x8000) text += String.fromCharCode(...out.subarray(i, i + 0x8000));
        return { data: btoa(text), ext: opaque ? 'jpg' : 'png' };
      },
      { data: Buffer.from(bytes).toString('base64'), type: 'image/' + ext }
    );
    return { bytes: Buffer.from(result.data, 'base64'), ext: result.ext };
  };
  return { transcode, close: () => browser.close() };
}

/** Writes the mini game project; returns what it wrote and how its size compares with WeChat's limits. */
export async function exportWechat({
  esbuild,
  gameDir,
  out,
  entry = 'src/main.mjs',
  appid = 'touristappid',
  orientation = 'portrait',
  name,
  minify = true,
  transcode,
  subpackages = []
}) {
  if (!fs.existsSync(path.join(gameDir, 'index.html'))) throw refuse('There is no index.html in ' + gameDir);
  const parts = readSubpackages(gameDir, subpackages);
  if (fs.existsSync(out) && fs.readdirSync(out).length > 0)
    throw refuse('The output folder must be new or empty: ' + out);
  if (!['portrait', 'landscape'].includes(orientation)) throw refuse('orientation must be portrait or landscape');
  const page = readPageSkeleton(gameDir);
  // The game is bundled first: a data file at the root of the game or under src is carried when the bundled code or
  // the page names it, as the game then loads it at run time. Every file is carried or left out with its reason.
  // A data file the bundle holds is in game.js already. It is copied only when the game names it elsewhere than in the
  // comment that opens its module in the bundle, as when it also fetches the file by name.
  const { code, warnings, inputs, references } = await bundleGame({ esbuild, gameDir, entry });
  const html = fs.readFileSync(path.join(gameDir, 'index.html'), 'utf8');
  const inBundle = new Set(inputs.map(fileKey).filter(key => key !== undefined));
  const rows = gameFiles(gameDir, {
    named: (file, full) => namesFile(inBundle.has(fileKey(full)) ? references : code, file) || namesFile(html, file),
    bundled: full => inBundle.has(fileKey(full)),
    subpackages: parts
  });
  const carried = rows.filter(row => row.carry),
    left = rows.filter(row => !row.carry);
  // Every path of the package is planned before the first is written, and written once: the files the export makes,
  // the game's files, the entries of subpackages that have none, then the pictures written again. A path taken twice
  // stops the export with both of its sources.
  const planned = new Map();
  const claim = (rel, from) => {
    const held = planned.get(packageKey(rel));
    if (held)
      throw refuse(from + ' and ' + held.from + ' would be one file of the package (' + rel + '); rename one of them');
    planned.set(packageKey(rel), { rel, from });
  };
  for (const file of ['game.js', 'game.json', 'project.config.json']) claim(file, 'the ' + file + ' the export writes');
  const written = transcode ? carried.filter(a => !TRANSCODED.has(a.ext)) : carried;
  for (const asset of written) claim(asset.rel, asset.rel);
  // A subpackage is a folder with an entry script of its own, which WeChat runs when wx.loadSubpackage({ name }) has
  // downloaded it. A folder of pictures and sounds has none, so it is given one that does nothing.
  const stubs = parts.filter(part => !planned.has(packageKey(part.root + '/game.js')));
  for (const part of stubs)
    claim(part.root + '/game.js', 'the entry the export writes for the subpackage ' + part.name);
  // Pictures in a format a phone's WeChat may not decode are written again in one it does, when a transcoder is given;
  // the adapter finds them under their new names. A new name another file holds becomes the picture's whole name with
  // the new extension after it: hero.webp is written as hero.webp.jpg beside a hero.jpg of the game.
  const converted = new Map();
  if (transcode)
    for (const asset of carried.filter(a => TRANSCODED.has(a.ext))) {
      const result = await transcode(fs.readFileSync(asset.full), asset.ext);
      if (typeof result?.ext !== 'string' || !/^[A-Za-z0-9]{1,16}$/.test(result.ext))
        throw refuse('The transcoder gave ' + asset.rel + ' an extension that is not letters and digits');
      const plain = asset.rel.slice(0, -asset.ext.length) + result.ext;
      const rel = planned.has(packageKey(plain)) ? asset.rel + '.' + result.ext : plain;
      claim(rel, asset.rel + ' written again as ' + rel);
      converted.set(asset.rel, { rel, bytes: result.bytes });
      (page.renamed ??= {})[asset.rel.split(path.sep).join('/')] = rel.split(path.sep).join('/');
    }
  const adapter = fs.readFileSync(path.join(here, 'adapter.js'), 'utf8');
  // One last pass for every WeChat: syntax down to ES2017, which every supported WeChat runs.
  const script = (
    await esbuild.transform(gameScript({ adapter, page, bundle: code }), {
      loader: 'js',
      target: 'es2017',
      minify,
      legalComments: 'inline',
      charset: 'utf8'
    })
  ).code;
  // Nothing is written over: the folder is new or empty and every path was planned once, so a file that is already
  // there is a fault of the plan, and stops the export rather than lose either file.
  const once = { flag: 'wx' };
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'game.js'), script, once);
  fs.writeFileSync(
    path.join(out, 'game.json'),
    JSON.stringify(
      {
        deviceOrientation: orientation,
        showStatusBar: false,
        // WebGL2 on iOS: high-performance mode runs the game in a WebKit with WebGL2. It must also be enabled for the
        // AppID on the WeChat platform.
        iOSHighPerformance: true,
        networkTimeout: { request: 10000, downloadFile: 10000 },
        ...(parts.length === 0 ? {} : { subpackages: parts.map(part => ({ name: part.name, root: part.root + '/' })) })
      },
      null,
      2
    ) + '\n',
    once
  );
  fs.writeFileSync(
    path.join(out, 'project.config.json'),
    JSON.stringify(
      {
        description: 'Exported from an Egret engine game by tools/wechat/export-wechat.mjs',
        compileType: 'game',
        appid,
        projectname: name ?? path.basename(path.resolve(gameDir)),
        setting: { es6: true, enhance: true, minified: true, postcss: false, urlCheck: true, minifyWXSS: true },
        packOptions: { ignore: [] }
      },
      null,
      2
    ) + '\n',
    once
  );
  const refused = left.filter(row => row.reason === 'not-uploadable').map(row => row.rel);
  for (const asset of carried) {
    const done = converted.get(asset.rel),
      target = path.join(out, done ? done.rel : asset.rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (done) fs.writeFileSync(target, done.bytes, once);
    else fs.copyFileSync(asset.full, target, fs.constants.COPYFILE_EXCL);
  }
  for (const part of stubs) {
    const entryScript = path.join(out, part.root, 'game.js');
    fs.mkdirSync(path.dirname(entryScript), { recursive: true });
    fs.writeFileSync(
      entryScript,
      '// The subpackage ' +
        part.name +
        ': its files, downloaded by wx.loadSubpackage({ name: ' +
        JSON.stringify(part.name) +
        ' }).\n',
      once
    );
  }
  const sizeOf = dir => {
    let bytes = 0;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      bytes += entry.isDirectory() ? sizeOf(full) : fs.statSync(full).size;
    }
    return bytes;
  };
  const total = sizeOf(out),
    parted = parts.map(part => ({ name: part.name, root: part.root, bytes: sizeOf(path.join(out, part.root)) })),
    main = total - parted.reduce((sum, part) => sum + part.bytes, 0);
  return {
    out,
    gameJsBytes: Buffer.byteLength(script),
    totalBytes: total,
    mainPackageBytes: main,
    subpackages: parted,
    mainPackageLimit: MAIN_PACKAGE_LIMIT,
    totalLimit: TOTAL_LIMIT,
    withinMainPackage: main <= MAIN_PACKAGE_LIMIT,
    withinTotal: total <= TOTAL_LIMIT,
    assets: carried.length,
    refused,
    transcoded: [...converted].map(([from, to]) => from + ' -> ' + to.rel),
    webp: transcode ? [] : carried.filter(a => a.ext === 'webp').map(a => a.rel),
    warnings: warnings.map(w => w.text),
    // Every entry left out, with its reason (LEFT_REASONS); a folder left out whole is one entry, with folder: true.
    left: left.map(row => ({ path: row.path, reason: row.reason, ...(row.folder ? { folder: true } : {}) })),
    leftCounts: left.reduce((counts, row) => ((counts[row.reason] = (counts[row.reason] ?? 0) + 1), counts), {})
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2),
    options = {};
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (key === '--no-minify') options.minify = false;
    else if (key === '--subpackage' && args[i + 1] !== undefined) {
      const [name, root] = args[++i].split('=');
      if (root === undefined) throw refuse('--subpackage takes name=folder');
      (options.subpackages ??= []).push({ name, root });
    } else if (
      ['--playwright', '--esbuild', '--game', '--out', '--entry', '--appid', '--orientation', '--name'].includes(key) &&
      args[i + 1] !== undefined
    )
      options[key.slice(2)] = args[++i];
    else throw refuse('Unknown or incomplete option ' + key);
  }
  if (!options.esbuild || !options.game || !options.out)
    throw refuse(
      'Usage: node tools/wechat/export-wechat.mjs --esbuild <esbuild> --game <game folder> --out <new folder> [--entry src/main.mjs] [--appid <AppID>] [--orientation portrait|landscape] [--playwright <Playwright index.mjs: writes .webp pictures as .jpg or .png>] [--subpackage <name>=<folder of the game> ...]'
    );
  const require = createRequire(import.meta.url);
  const esbuild = require(path.resolve(options.esbuild));
  const transcoder = options.playwright
    ? await chromiumTranscoder((await import(pathToFileURL(path.resolve(options.playwright)).href)).chromium)
    : undefined;
  const report = await exportWechat({
    esbuild,
    gameDir: path.resolve(options.game),
    out: path.resolve(options.out),
    entry: options.entry,
    appid: options.appid,
    orientation: options.orientation,
    name: options.name,
    minify: options.minify,
    transcode: transcoder?.transcode,
    subpackages: options.subpackages ?? []
  }).finally(() => transcoder?.close());
  console.log(JSON.stringify(report, null, 2));
  if (!report.withinMainPackage)
    console.error(
      "The main package is larger than WeChat's 4 MB: move assets to a subpackage (--subpackage name=folder) or load them from a CDN."
    );
  if (!report.withinTotal) console.error("The package with its subpackages is larger than WeChat's 30 MB.");
  if (report.webp.length)
    console.error(
      'WeChat on some phones does not decode WebP; give --playwright to write these as JPEG or PNG: ' +
        report.webp.join(', ')
    );
  if (report.refused.length) console.error('WeChat will not upload these files: ' + report.refused.join(', '));
  const unnamed = report.left.filter(row => row.reason === 'not-named').map(row => row.path);
  if (unnamed.length)
    console.error(
      'Left out, as neither the code nor index.html names them: ' +
        unnamed.join(', ') +
        '. A file the game loads by a name it builds is carried from a folder such as assets/.'
    );
  const notFiles = report.left.filter(row => row.reason === 'not-a-file').map(row => row.path);
  if (notFiles.length) console.error('Left out, as they are not files: ' + notFiles.join(', '));
  process.exit(report.withinTotal ? 0 : 1);
}
