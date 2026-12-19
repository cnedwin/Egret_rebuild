// SPDX-License-Identifier: Apache-2.0
// Moves the pictures of a game made with Egret Engine 7.x to KTX2 files (UASTC 4x4, Basis Universal), which a device
// keeps in a quarter of the memory of the same picture as PNG. The tool reads the game, decides picture by picture and,
// by default, only prints what it would do; `--write` does it.
//
//   node tools/migrate-ktx2.mjs <game folder> [--write] [--min-psnr <dB>] [--convert-manual]
//                               [--skip <path>]... [--json <file>]
//
// With --write:
// 1. Each PNG that can move is encoded to `<name>.ktx2` beside it (tools/content/ktx2.mjs). A picture moves when it
//    is within 4096 on a side and 4,194,304 pixels, it is not a font or pixel art, no Spine atlas or other data file
//    names it, every address of it in code is given straight to `loadTexture` or `image`, and it keeps at least
//    --min-psnr dB (34 by default). Its sides need not be multiples of 4: the encoder pads the last blocks and the
//    loader gives the game a texture of the picture's own size.
// 2. Those addresses change to the .ktx2 file. Pages and style sheets keep the PNG, since a browser cannot show KTX2.
// 3. The object given to `play()`, `createBrowserGame()`, `play3d()` or `play3dAttached()` gains the `ktx2` option,
//    which names the transcoder that the engine copy brings.
// 4. The engine copy is refreshed (tools/vendor-game.mjs) with the entries it has and `@egret/engine/web/ktx2`, which
//    brings the Basis Universal transcoder to vendor/basis/.
// What it cannot do by itself is listed with its file and line: addresses built at run time, pictures named in data
// files, a call given an options variable instead of an object, a material that asks for mipmaps.
// The tool deletes nothing of the game's: each moved PNG that no page or style sheet names is marked in the report,
// for its owner to delete once the moved game is checked. `--convert-manual` also writes the .ktx2
// file of a picture whose addresses are left to be changed by hand.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
export const KTX2_ENTRY = '@egret/engine/web/ktx2';
/** Where the engine copy keeps the transcoder, relative to the game folder. */
export const TRANSCODER_FILES = Object.freeze({
  script: 'vendor/basis/basis_transcoder.js',
  wasm: 'vendor/basis/basis_transcoder.wasm'
});
const MAX_EDGE = 4096,
  MAX_PIXELS = 4_194_304,
  MAX_PNG_BYTES = 64 * 1024 * 1024;
/** Folders that hold no picture of the game: copies, tests, documents and build output. */
const SKIPPED_FOLDERS = new Set([
  '.git',
  'node_modules',
  'vendor',
  'test',
  'tests',
  'docs',
  'licenses',
  'third-party',
  'coverage',
  'dist',
  'build',
  'bundle',
  'native',
  'evidence',
  'verification',
  'screenshots',
  'baseline',
  // A game's own tools make or check its pictures; they are not where the game loads them.
  'tools'
]);
const CODE = new Set(['.mjs', '.js', '.cjs', '.ts', '.mts', '.cts', '.tsx', '.jsx']);
const PAGES = new Set(['.html', '.htm', '.css']);
const DATA = new Set(['.json', '.atlas', '.fnt', '.txt', '.xml', '.plist', '.tmx', '.tmj', '.tsj', '.ldtk']);
const LARGEST_TEXT = 8 * 1024 * 1024;

const posix = file => file.split(path.sep).join('/');

/** Every file under `folder` that `keep` admits, as paths relative to `base`, skipping copies, tests and output. */
function walk(base, folder, keep, found = []) {
  let entries;
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_FOLDERS.has(entry.name.toLowerCase()) && !entry.name.startsWith('.')) walk(base, full, keep, found);
    } else if (entry.isFile() && keep(entry.name)) found.push(posix(path.relative(base, full)));
  }
  return found;
}

/** The engine copy of a game: its entries, the commit it was made from and whether it carries the agent kit. */
export function readEngineCopy(game) {
  const vendor = path.join(game, 'vendor');
  const record = path.join(vendor, 'egret-copy.json');
  if (fs.existsSync(record)) {
    try {
      const value = JSON.parse(fs.readFileSync(record, 'utf8'));
      const entries = value?.arguments?.entries;
      if (Array.isArray(entries) && entries.every(entry => typeof entry === 'string'))
        return {
          entries: [...entries],
          commit: typeof value?.source?.commit === 'string' ? value.source.commit : 'unknown',
          agentKit: value?.arguments?.agentKit !== false
        };
    } catch {
      /* fall through to SOURCE.md */
    }
  }
  const source = path.join(vendor, 'SOURCE.md');
  if (!fs.existsSync(source)) return undefined;
  const text = fs.readFileSync(source, 'utf8');
  const commit = /commit `([0-9a-f]{7,40})`/.exec(text)?.[1] ?? 'unknown';
  const line = /^- Entries: (.*)$/m.exec(text)?.[1] ?? '';
  const entries = [...line.matchAll(/`(@egret\/[^`]+)`/g)].map(match => match[1]);
  return entries.length ? { entries, commit, agentKit: text.includes('vendor/egret.mjs') } : undefined;
}

/** Whether the engine commit `commit` comes after the 7.3.0 release, or undefined when this checkout cannot tell. */
function after73(commit) {
  if (!/^[0-9a-f]{7,40}$/.test(commit)) return undefined;
  try {
    execFileSync('git', ['-C', root, 'merge-base', '--is-ancestor', 'v7.3.0', commit], { stdio: 'ignore' });
    return true;
  } catch (error) {
    // Status 1 means not an ancestor; anything else (unknown commit or tag) leaves the answer open.
    return error?.status === 1 ? false : undefined;
  }
}

/** The line and column of a character index in `text`. */
function lineOf(text, index) {
  let line = 1,
    start = 0;
  for (let i = text.indexOf('\n'); i !== -1 && i < index; i = text.indexOf('\n', i + 1)) {
    line++;
    start = i + 1;
  }
  return { line, column: index - start + 1 };
}

const LITERAL = /(['"`])((?:\\.|(?!\1)[^\\\n])*?\.png(?:\?[^'"`\n]*)?)\1/gi;
const PAGE_ADDRESS = /(?:(['"])([^'"\n]*?\.png(?:\?[^'"\n]*)?)\1|url\(\s*([^'")\s]*?\.png(?:\?[^)\s]*)?)\s*\))/gi;
const DATA_ADDRESS = /([^\s'"`<>()=,:;|[\]{}]*\.png)\b/gi;
/** A literal given straight to a loading call: `loadTexture('…')`, `game.image('…')`, `loadTexture(new URL('…', …))`. */
const LOADING_CALL = /(?:\bloadTexture|\.image|^image|[^\w$.]image)\s*\(\s*(?:new\s+URL\s*\(\s*)?$/;
/** A literal given to a World3D loader, which reads KTX2 through its own transcoder option. */
const WORLD3D_CALL = /\b(?:loadTexture3D|loadCubeTexture3D)\s*\(\s*(?:new\s+URL\s*\(\s*)?$/;
/** A helper of one parameter: `const art = name => …` or `function art(name) { return …`. */
const HELPER =
  /(?:(?:\b(?:const|let|var)\s+|,\s*)([\w$]+)\s*=\s*(?:async\s+)?(?:\(\s*([\w$]+)\s*\)|([\w$]+))\s*=>\s*|function\s+([\w$]+)\s*\(\s*([\w$]+)\s*\)\s*\{\s*return\s+)([^;\n]*)/g;

/** The helpers of `text` that build a picture's address from a fixed beginning and their one parameter. */
function addressHelpers(text) {
  const helpers = new Map();
  for (const match of text.matchAll(HELPER)) {
    const name = match[1] ?? match[4],
      parameter = match[2] ?? match[3] ?? match[5],
      body = match[6];
    const escaped = parameter.replace(/[$]/g, '\\$');
    const prefix =
      new RegExp(`(['"])([^'"\\n]*)\\1\\s*\\+\\s*${escaped}\\b`).exec(body)?.[2] ??
      new RegExp('`([^`$\\n]*)\\$\\{\\s*' + escaped + '\\s*\\}`').exec(body)?.[1];
    if (prefix === undefined) continue;
    const kind = /\b(?:loadTexture3D|loadCubeTexture3D)\s*\(/.test(body)
      ? 'world3d'
      : /(?:\bloadTexture|\.image)\s*\(/.test(body)
        ? 'loader'
        : 'url';
    helpers.set(name, { prefix, kind });
  }
  return helpers;
}

/** What a literal written in code is, from the text before it. */
function classifyLiteral(text, index, value, helpers) {
  const before = text.slice(Math.max(0, index - 200), index).replace(/\s+/g, ' ');
  const helperCall = /([\w$]+)\s*\(\s*$/.exec(before);
  const helper = helperCall ? helpers.get(helperCall[1]) : undefined;
  if (helper) {
    const address = helper.prefix + value;
    if (helper.kind === 'loader') return { kind: 'load', address };
    if (helper.kind === 'world3d') return { kind: 'world3d', address };
    const outer = before.slice(0, helperCall.index);
    return {
      kind: LOADING_CALL.test(outer) ? 'load' : WORLD3D_CALL.test(outer) ? 'world3d' : 'code',
      address
    };
  }
  if (/\+\s*$/.test(before)) {
    // Joined at run time: only the end is known, and the beginning when the join is the argument of a helper.
    const enclosing = /([\w$]+)\s*\(\s*[^()'"`]*\+\s*$/.exec(before);
    const prefix = enclosing ? helpers.get(enclosing[1])?.prefix : undefined;
    return { kind: 'built', address: (prefix ?? '') + '${}' + value };
  }
  if (LOADING_CALL.test(before)) return { kind: 'load', address: value };
  if (WORLD3D_CALL.test(before)) return { kind: 'world3d', address: value };
  const variable = /(?:const|let|var)\s+([\w$]+)\s*=\s*(?:new\s+URL\s*\(\s*)?$/.exec(before);
  if (variable) {
    // A name given the address once: it moves when every use of the name is a loading call.
    const name = variable[1].replace(/[$]/g, '\\$');
    const declared = text.slice(0, index).lastIndexOf(variable[1]);
    const others = [...text.matchAll(new RegExp(`(?<![\\w$.])${name}(?![\\w$])`, 'g'))].filter(
      use => use.index !== declared
    );
    const loading = others.every(use =>
      LOADING_CALL.test(text.slice(Math.max(0, use.index - 200), use.index).replace(/\s+/g, ' '))
    );
    return { kind: others.length && loading ? 'load' : 'code', address: value };
  }
  return { kind: 'code', address: value };
}

/** Every place in the text files of a game that names a `.png` file, with what kind of place it is. */
function collectAddresses(game, textFiles) {
  const found = [];
  for (const file of textFiles) {
    const full = path.join(game, file);
    let text;
    try {
      if (fs.statSync(full).size > LARGEST_TEXT) continue;
      text = fs.readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    if (!/\.png/i.test(text)) continue;
    const extension = path.extname(file).toLowerCase();
    if (CODE.has(extension)) {
      const helpers = addressHelpers(text);
      for (const match of text.matchAll(LITERAL)) {
        const value = match[2],
          quote = match[1],
          start = match.index + 1;
        const classified =
          quote === '`' && value.includes('${')
            ? { kind: 'built', address: value }
            : classifyLiteral(text, match.index, value, helpers);
        found.push({ file, index: start, length: value.length, value, ...classified, ...lineOf(text, match.index) });
      }
    } else if (PAGES.has(extension))
      for (const match of text.matchAll(PAGE_ADDRESS)) {
        const value = match[2] ?? match[3];
        const start = match.index + match[0].indexOf(value);
        found.push({
          file,
          index: start,
          length: value.length,
          value,
          address: value,
          kind: 'page',
          ...lineOf(text, start)
        });
      }
    else if (DATA.has(extension))
      for (const match of text.matchAll(DATA_ADDRESS)) {
        const kind =
          extension === '.atlas' || /(^|\/)spine[^/]*\//i.test(file) || /\.(skel|atlas)\.json$/i.test(file)
            ? 'atlas'
            : extension === '.fnt'
              ? 'font'
              : 'data';
        found.push({
          file,
          index: match.index,
          length: match[1].length,
          value: match[1],
          address: match[1],
          kind,
          ...lineOf(text, match.index)
        });
      }
  }
  return found;
}

/** The pictures of the game an address can name: resolved from the game folder and from the file it is written in. */
function resolveAddress(game, address, pictures) {
  const value = address.address.replace(/[?#].*$/, '');
  const names = relative => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(relative) || relative.startsWith('//')) return [];
    return [
      posix(path.normalize(relative.replace(/^\/+/, ''))),
      posix(path.relative(game, path.resolve(game, path.dirname(address.file), relative)))
    ];
  };
  if (address.kind === 'built') {
    // An address joined at run time names the pictures that start with its fixed beginning and end with its end.
    const first = value.indexOf('${'),
      last = value.lastIndexOf('}');
    const head = value.slice(0, first),
      tail = value.slice(last + 1);
    if (!head && (!tail || tail === '.png' || tail === '/')) return [];
    // A beginning that ends a folder keeps its slash through path.normalize only with a name after it.
    const heads = !head ? [''] : head.endsWith('/') ? names(head + 'x').map(name => name.slice(0, -1)) : names(head);
    return pictures.filter(
      picture =>
        picture.path.toLowerCase().endsWith(tail.toLowerCase()) && heads.some(start => picture.path.startsWith(start))
    );
  }
  const candidates = new Set(names(value));
  const exact = pictures.filter(picture => candidates.has(picture.path));
  if (exact.length || (address.kind !== 'data' && address.kind !== 'code' && address.kind !== 'atlas')) return exact;
  // Data files often name a picture by its folder-relative path or by its name alone.
  const tail = value.replace(/^(\.\/)+/, '');
  return pictures.filter(picture => picture.path === tail || picture.path.endsWith('/' + tail));
}

/** Why a picture keeps its PNG before anything is encoded, or undefined. */
function shapeReason(picture) {
  if (picture.error) return { reason: 'unreadable', detail: picture.error };
  const { width, height } = picture;
  if (width > MAX_EDGE || height > MAX_EDGE || Math.ceil(width / 4) * Math.ceil(height / 4) * 16 > MAX_PIXELS)
    return { reason: 'too-large', detail: `${width}x${height}` };
  if (/(^|[/_.-])(fonts?|glyphs?|bitmap-?font)([/_.-]|$)/i.test(picture.path)) return { reason: 'font' };
  if (/(^|[/_.-])(pixel|pixels|pixel-?art|8-?bit)([/_.-]|$)/i.test(picture.path)) return { reason: 'pixel-art' };
  return undefined;
}

/** The local names that `module` binds to `name` in the import statements of `text`. */
function importedNames(text, module, name) {
  const names = [];
  const statement = /import\s*\{([^}]*)\}\s*from\s*(['"])([^'"]+)\2/g;
  for (const match of text.matchAll(statement)) {
    if (match[3] !== module) continue;
    for (const part of match[1].split(',')) {
      const [imported, local] = part.trim().split(/\s+as\s+/);
      if (imported === name) names.push((local ?? imported).trim());
    }
  }
  return names;
}

/** Where the object given to a call ends: the index of its closing brace, skipping strings and comments. */
function objectEnd(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++;
    } else if (c === '/' && text[i + 1] === '/') i = text.indexOf('\n', i) === -1 ? text.length : text.indexOf('\n', i);
    else if (c === '/' && text[i + 1] === '*')
      i = text.indexOf('*/', i + 2) === -1 ? text.length : text.indexOf('*/', i + 2) + 1;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return -1;
}

/** The calls that start a game in `text`: `play({…})` and `createBrowserGame({…})`, found through their imports. */
function startupCalls(file, text) {
  const calls = [];
  const starters = [
    ...importedNames(text, '@egret/engine/play', 'play').map(local => ({ local, kind: 'play' })),
    ...importedNames(text, '@egret/engine/web/game', 'createBrowserGame').map(local => ({
      local,
      kind: 'createBrowserGame'
    })),
    ...['@egret/engine/webgl2/world3d', '@egret/engine/webgpu/world3d'].flatMap(module =>
      ['play3d', 'play3dAttached'].flatMap(name =>
        importedNames(text, module, name).map(local => ({ local, kind: name }))
      )
    )
  ];
  for (const { local, kind } of starters) {
    const call = new RegExp(`(?<![\\w$.])${local.replace(/[$]/g, '\\$')}\\s*\\(`, 'g');
    for (const match of text.matchAll(call)) {
      const after = match.index + match[0].length;
      const rest = /^\s*/.exec(text.slice(after))[0].length;
      const where = lineOf(text, match.index);
      // `play() {}` in an object literal defines a method of that name; it starts nothing.
      if (/^\s*\)\s*\{/.test(text.slice(after)) || /^\s*[\w$,\s]*\)\s*\{/.test(text.slice(after))) continue;
      if (text[after + rest] !== '{') {
        calls.push({ file, kind, ...where, status: 'manual', detail: 'options are not an object written in the call' });
        continue;
      }
      const open = after + rest,
        close = objectEnd(text, open);
      const body = close === -1 ? '' : text.slice(open, close);
      const present = /(^|[{,\s])ktx2\s*:/.test(body);
      calls.push({ file, kind, ...where, status: present ? 'present' : 'add', open });
    }
  }
  return calls;
}

/** The text of the `ktx2` option for a call in `file`, naming the transcoder through the module's own address. */
function ktx2OptionText(file) {
  const from = path.posix.dirname(file);
  const relative = target => {
    const value = path.posix.relative(from, target);
    return value.startsWith('.') ? value : './' + value;
  };
  return (
    `ktx2: { transcoderUrl: new URL('${relative(TRANSCODER_FILES.script)}', import.meta.url).href, ` +
    `wasmUrl: new URL('${relative(TRANSCODER_FILES.wasm)}', import.meta.url).href }`
  );
}

/** Inserts the `ktx2` option after the opening brace of each call, keeping the indentation of the first property. */
function insertOptions(text, file, calls) {
  let result = text;
  for (const call of [...calls].sort((a, b) => b.open - a.open)) {
    const open = call.open;
    const next = /^[ \t]*\n([ \t]*)/.exec(result.slice(open + 1));
    const option = ktx2OptionText(file);
    result = next
      ? result.slice(0, open + 1) + '\n' + next[1] + option + ',' + result.slice(open + 1)
      : result.slice(0, open + 1) + ' ' + option + ',' + result.slice(open + 1);
  }
  return result;
}

/** Reads a PNG's size and straight RGBA8 pixels with pngjs, which the repository already uses for its tools. */
async function readPng(bytes) {
  const { PNG } = await import('pngjs');
  const png = PNG.sync.read(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const pixels = new Uint8Array(png.width * png.height * 4);
  if (png.data.length !== pixels.length) throw new Error('not an 8-bit picture once read');
  pixels.set(png.data);
  return { width: png.width, height: png.height, pixels };
}

/** The encoder of tools/content/ktx2.mjs, loaded when the first picture needs it. */
async function defaultEncoder() {
  const module = await import(pathToFileURL(path.join(root, 'tools', 'content', 'ktx2.mjs')).href);
  return module.encodeKtx2Page;
}

/** The default engine copy refresh: tools/vendor-game.mjs with the entries the copy has and the KTX2 entry. */
async function defaultVendor(game, entries, agentKit) {
  const { vendorGame } = await import(pathToFileURL(path.join(root, 'tools', 'vendor-game.mjs')).href);
  return vendorGame(game, entries, { agentKit });
}

const REASONS = {
  unreadable: 'pngjs cannot read it',
  'too-large': 'larger than 4096 on a side or 4,194,304 pixels after padding to whole blocks',
  world3d: 'a World3D loader reads it: World3D takes KTX2 through its own transcoder option, so this tool leaves it',
  font: 'a font page: glyph edges show block artefacts',
  'pixel-art': 'pixel art: block artefacts show at hard edges',
  atlas: 'a Spine atlas names it: Spine pages stay PNG in this release',
  'font-data': 'a font description names it',
  quality: 'below the quality limit',
  unused: 'no address of it was found: it may be built at run time, so check how the game loads it',
  page: 'only pages and style sheets name it, and a browser cannot show KTX2',
  skipped: 'named by --skip'
};

/**
 * Reads a game and decides, picture by picture, what moving it to KTX2 takes; with `options.write` it does it.
 * `options.encode` and `options.vendor` replace the encoder and the engine copy refresh, for tests.
 */
export async function migrateKtx2(gameFolder, options = {}) {
  const game = path.resolve(gameFolder);
  if (!fs.existsSync(game) || !fs.statSync(game).isDirectory()) throw new Error(`not a folder: ${gameFolder}`);
  const write = options.write === true,
    minPsnr = options.minPsnr ?? 34,
    skip = new Set((options.skip ?? []).map(value => posix(path.normalize(value))));
  const log = options.log ?? (() => {});
  const copy = readEngineCopy(game);
  const report = {
    game,
    write,
    minPsnr,
    engine: copy
      ? {
          from: copy.commit,
          entries: copy.entries,
          adds: copy.entries.includes(KTX2_ENTRY) ? [] : [KTX2_ENTRY],
          after73: after73(copy.commit)
        }
      : undefined,
    pictures: [],
    startup: [],
    notes: [],
    totals: undefined
  };
  if (!copy)
    report.notes.push({
      kind: 'no-engine-copy',
      detail:
        'no vendor/egret-copy.json or vendor/SOURCE.md: install @egret/engine 7.4 or later, add @egret/engine/web/ktx2 ' +
        'and serve basis_transcoder.js and basis_transcoder.wasm beside the game, then pass their addresses as the ktx2 option'
    });
  else if (report.engine.after73 === false)
    report.notes.push({
      kind: 'engine-7.3-defaults',
      detail:
        `the engine copy (${copy.commit.slice(0, 12)}) is older than 7.3.0; the refresh brings 7.3's changed defaults ` +
        'as well. Read `node vendor/egret.mjs guide changed-in-7-3` after the refresh and check the screen stack.'
    });

  // The pictures, and every place that names one.
  const pngFiles = walk(game, game, name => /\.png$/i.test(name));
  const pictures = [];
  for (const file of pngFiles) {
    const full = path.join(game, file);
    const bytes = fs.statSync(full).size;
    const picture = { path: file, bytes, references: [], status: 'keep', reasons: [] };
    if (bytes > MAX_PNG_BYTES) picture.error = 'larger than 64 MiB';
    else
      try {
        const decoded = await readPng(new Uint8Array(fs.readFileSync(full)));
        picture.width = decoded.width;
        picture.height = decoded.height;
        picture.pixels = decoded.pixels;
      } catch (error) {
        picture.error = String(error?.message ?? error);
      }
    pictures.push(picture);
  }
  const textFiles = walk(game, game, name => {
    const extension = path.extname(name).toLowerCase();
    return CODE.has(extension) || PAGES.has(extension) || DATA.has(extension);
  });
  const addresses = collectAddresses(game, textFiles);
  for (const address of addresses)
    for (const picture of resolveAddress(game, address, pictures)) picture.references.push(address);

  // Decide each picture.
  for (const picture of pictures) {
    const kinds = new Set(picture.references.map(reference => reference.kind));
    const shape = shapeReason(picture);
    if (skip.has(picture.path)) picture.reasons.push({ reason: 'skipped' });
    else if (shape) picture.reasons.push(shape);
    else if (kinds.has('world3d')) picture.reasons.push({ reason: 'world3d' });
    else if (kinds.has('atlas')) picture.reasons.push({ reason: 'atlas' });
    else if (kinds.has('font')) picture.reasons.push({ reason: 'font-data' });
    else if (!picture.references.length) picture.reasons.push({ reason: 'unused' });
    else if ([...kinds].every(kind => kind === 'page')) picture.reasons.push({ reason: 'page' });
    if (picture.reasons.length) continue;
    picture.status =
      kinds.has('code') || kinds.has('built') || kinds.has('data') || !kinds.has('load') ? 'manual' : 'move';
  }

  // Encode what may move, to measure it.
  let encode;
  for (const picture of pictures) {
    if (picture.status === 'keep') continue;
    encode ??= options.encode ?? (await defaultEncoder());
    log(`encoding ${picture.path} (${picture.width}x${picture.height})`);
    const result = await encode({ width: picture.width, height: picture.height, pixels: picture.pixels });
    Object.assign(picture, {
      ktx2: result.bytes,
      ktx2Bytes: result.bytes.byteLength,
      hasAlpha: result.hasAlpha,
      psnr: result.psnr,
      alphaPsnr: result.alphaPsnr,
      worstBlockPsnr: result.worstBlockPsnr
    });
    const quality = Math.min(result.psnr, result.hasAlpha ? result.alphaPsnr : Infinity);
    if (!(quality >= minPsnr)) {
      picture.status = 'keep';
      picture.reasons.push({ reason: 'quality', detail: `${quality.toFixed(1)} dB < ${minPsnr} dB` });
    }
  }

  // Where the game starts, and the things to check by hand.
  const codeFiles = textFiles.filter(file => CODE.has(path.extname(file).toLowerCase()));
  for (const file of codeFiles) {
    const text = fs.readFileSync(path.join(game, file), 'utf8');
    report.startup.push(...startupCalls(file, text));
    for (const match of text.matchAll(/\bmipmapFilter\s*:/g))
      report.notes.push({
        kind: 'mipmap',
        file,
        ...lineOf(text, match.index),
        detail:
          'a material asks for mipmaps; a KTX2 page has one level, so a frame that samples one with this material is ' +
          'refused with *_FRAME_PROFILE_UNSUPPORTED. Keep the pictures it draws as PNG (--skip).'
      });
    if (/\bcreateBrowserImageTextureProvider\s*\(/.test(text))
      report.notes.push({
        kind: 'texture-provider',
        file,
        detail:
          "createBrowserImageTextureProvider loads pictures by id: give it the ktx2 option with the host's " +
          'compressedPageFormats and change the addresses it is given by hand.'
      });
    if (/from\s*['"]@egret\/spine/.test(text) && !report.notes.some(note => note.kind === 'spine'))
      report.notes.push({ kind: 'spine', file, detail: 'Spine atlas pages stay PNG in this release.' });
  }

  const moving = pictures.filter(picture => picture.status === 'move');
  // A scan cannot rule out dynamic URLs. Flag possible leftovers and let the game owner decide.
  for (const picture of moving) picture.pngLeftover = !picture.references.some(reference => reference.kind === 'page');
  const writing = pictures.filter(
    picture => picture.status === 'move' || (options.convertManual === true && picture.status === 'manual')
  );
  const additions = report.startup.filter(call => call.status === 'add');
  if (!moving.length && !writing.length) for (const call of additions) call.status = 'unchanged';

  // Write.
  if (write && writing.length) {
    // Check all destinations before changing the game. A matching file can be reused on retry,
    // but an existing name alone never gives the migration tool ownership of a game's assets.
    const outputs = writing.map(picture => {
      const target = path.join(game, picture.path.replace(/\.png$/i, '.ktx2'));
      const entry = fs.lstatSync(target, { throwIfNoEntry: false });
      if (entry && (!entry.isFile() || !fs.readFileSync(target).equals(picture.ktx2)))
        throw new Error(`Refusing to overwrite ${posix(path.relative(game, target))}`);
      return { picture, target, exists: Boolean(entry) };
    });
    // The vendor tool checks file ownership. Leave the game on its working PNG paths if it refuses.
    if (copy) {
      const entries = copy.entries.includes(KTX2_ENTRY) ? copy.entries : [...copy.entries, KTX2_ENTRY];
      await (options.vendor ?? defaultVendor)(game, entries, copy.agentKit);
      report.engine.refreshed = true;
    }
    for (const { picture, target, exists } of outputs) {
      if (!exists) fs.writeFileSync(target, picture.ktx2, { flag: 'wx' });
      picture.written = posix(path.relative(game, target));
    }
    // Change each address given straight to a loading call, last first so that earlier indexes stay put, and give
    // each call that starts the game the ktx2 option.
    const byFile = new Map();
    for (const picture of moving)
      for (const reference of picture.references)
        if (reference.kind === 'load') byFile.set(reference.file, [...(byFile.get(reference.file) ?? []), reference]);
    for (const file of new Set([...byFile.keys(), ...additions.map(call => call.file)])) {
      const full = path.join(game, file);
      const original = fs.readFileSync(full, 'utf8');
      let text = original;
      const references = [...new Map((byFile.get(file) ?? []).map(reference => [reference.index, reference])).values()];
      for (const reference of references.sort((a, b) => b.index - a.index)) {
        const value = text.slice(reference.index, reference.index + reference.length);
        text =
          text.slice(0, reference.index) +
          value.replace(/\.png(?=$|[?#])/i, '.ktx2') +
          text.slice(reference.index + reference.length);
      }
      const calls = additions.filter(call => call.file === file);
      if (calls.length) {
        // Find the calls again in the changed text: the addresses above may have moved them.
        text = insertOptions(
          text,
          file,
          startupCalls(file, text).filter(call => call.status === 'add')
        );
        for (const call of calls) call.status = 'added';
      }
      if (text !== original) fs.writeFileSync(full, text);
    }
  }

  const sum = (list, read) => list.reduce((total, item) => total + read(item), 0);
  report.totals = {
    pictures: pictures.length,
    move: moving.length,
    manual: pictures.filter(picture => picture.status === 'manual').length,
    keep: pictures.filter(picture => picture.status === 'keep').length,
    pngBytes: sum(moving, picture => picture.bytes),
    ktx2Bytes: sum(moving, picture => picture.ktx2Bytes),
    memoryBefore: sum(moving, picture => picture.width * picture.height * 4),
    memoryAfter: sum(moving, picture => Math.ceil(picture.width / 4) * Math.ceil(picture.height / 4) * 16)
  };
  for (const picture of pictures) {
    delete picture.pixels;
    delete picture.ktx2;
  }
  report.pictures = pictures;
  return report;
}

const kib = bytes => `${(bytes / 1024).toFixed(0)} KiB`;
const db = value => (value === undefined ? '' : Number.isFinite(value) ? `${value.toFixed(1)} dB` : 'lossless');

/** The report as lines for a terminal. */
export function describeMigration(report) {
  const lines = [];
  lines.push(`${report.write ? 'Moved' : 'Would move'} pictures of ${report.game} to KTX2.`);
  if (report.engine)
    lines.push(
      `Engine copy: ${report.engine.from.slice(0, 12)} with ${report.engine.entries.length} entries` +
        (report.engine.adds.length ? `; adds ${report.engine.adds.join(', ')}` : '') +
        (report.engine.refreshed ? '; refreshed from this checkout.' : '; refreshed from this checkout on --write.')
    );
  const t = report.totals;
  lines.push(
    `${t.pictures} PNG files: ${t.move} move, ${t.manual} need their addresses changed by hand, ${t.keep} stay PNG.`
  );
  if (t.move)
    lines.push(
      `Moving files: ${kib(t.pngBytes)} PNG -> ${kib(t.ktx2Bytes)} KTX2; texture memory ${kib(t.memoryBefore)} -> ${kib(t.memoryAfter)}.`
    );
  const leftover = report.pictures.filter(picture => picture.pngLeftover).length;
  if (leftover)
    lines.push(
      `${leftover} moved PNG file${leftover === 1 ? ' is' : 's are'} potentially unused. The tool keeps the files. ` +
        'Check dynamic references before removing them.'
    );
  const groups = [
    ['move', 'Move'],
    ['manual', 'Change by hand'],
    ['keep', 'Stay PNG']
  ];
  for (const [status, title] of groups) {
    const list = report.pictures.filter(picture => picture.status === status);
    if (!list.length) continue;
    lines.push('', `${title}:`);
    for (const picture of list) {
      const size = picture.width ? `${picture.width}x${picture.height}` : '';
      const measured =
        picture.ktx2Bytes === undefined
          ? ''
          : ` ${kib(picture.bytes)} -> ${kib(picture.ktx2Bytes)}, ${db(picture.psnr)}` +
            (picture.hasAlpha ? `, alpha ${db(picture.alphaPsnr)}` : '') +
            `, worst block ${db(picture.worstBlockPsnr)}`;
      const why = picture.reasons
        .map(reason => REASONS[reason.reason] + (reason.detail ? ` (${reason.detail})` : ''))
        .join('; ');
      lines.push(
        `  ${picture.path} ${size}${measured}${why ? ' - ' + why : ''}${picture.pngLeftover ? ' [check dynamic PNG references]' : ''}`
      );
      if (status === 'manual')
        for (const reference of picture.references.filter(
          reference => reference.kind !== 'load' && reference.kind !== 'page'
        ))
          lines.push(
            `    ${reference.file}:${reference.line} ${reference.kind === 'built' ? 'address built at run time' : reference.kind === 'code' ? 'address not given straight to loadTexture or image' : 'named in a data file'}`
          );
    }
  }
  if (report.startup.length) {
    lines.push('', 'Game start:');
    for (const call of report.startup)
      lines.push(
        `  ${call.file}:${call.line} ${call.kind}() - ` +
          ({
            add: 'gains the ktx2 option on --write',
            added: 'gained the ktx2 option',
            present: 'already has a ktx2 option',
            unchanged: 'nothing moves, left as it is',
            manual: 'add the ktx2 option by hand: ' + call.detail
          }[call.status] ?? call.status)
      );
  } else if (report.totals.move)
    lines.push(
      '',
      'Game start: no play() or createBrowserGame() call was found; pass the ktx2 option where the game starts.'
    );
  if (report.notes.length) {
    lines.push('', 'Check by hand:');
    for (const note of report.notes)
      lines.push(`  ${note.file ? `${note.file}${note.line ? ':' + note.line : ''} ` : ''}${note.detail}`);
  }
  return lines;
}

function parseArguments(argv) {
  const options = { skip: [] };
  let game;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--write') options.write = true;
    else if (arg === '--convert-manual') options.convertManual = true;
    else if (arg === '--min-psnr') options.minPsnr = Number(argv[++i]);
    else if (arg === '--skip') options.skip.push(argv[++i]);
    else if (arg === '--json') options.json = argv[++i];
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`);
    else if (game === undefined) game = arg;
    else throw new Error(`one game folder at a time: ${arg}`);
  }
  if (options.minPsnr !== undefined && !(options.minPsnr > 0)) throw new Error('--min-psnr takes a number of dB');
  return { game, options };
}

const USAGE =
  'node tools/migrate-ktx2.mjs <game folder> [--write] [--min-psnr <dB>] [--convert-manual] ' +
  '[--skip <path>]... [--json <file>]';

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let parsed;
  try {
    parsed = parseArguments(process.argv.slice(2));
  } catch (error) {
    console.error(String(error.message ?? error));
    console.error(USAGE);
    process.exit(2);
  }
  if (parsed.options.help || parsed.game === undefined) {
    console.log(USAGE);
    process.exit(parsed.options.help ? 0 : 2);
  }
  try {
    const report = await migrateKtx2(parsed.game, { ...parsed.options, log: line => console.error(line) });
    for (const line of describeMigration(report)) console.log(line);
    if (parsed.options.json) fs.writeFileSync(parsed.options.json, JSON.stringify(report, null, 2) + '\n');
    if (!report.write && report.totals.move) console.log('', 'Nothing was written. Run again with --write to do it.');
  } catch (error) {
    console.error(String(error?.stack ?? error));
    process.exit(1);
  }
}
