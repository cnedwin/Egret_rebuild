// SPDX-License-Identifier: Apache-2.0
// `egret check`: reads a game's own files, not its engine copy, for the mistakes agents make most with this engine.
// Each finding names the file and line, says what to do, and names the card that explains it. An agent runs it after a
// change, before it runs the game, because a page that imports a name the engine does not have fails before it draws.
//
// The rules, from the guide's cards and the games' engine notes:
//
//   incomplete-check    warning  a missing source or declaration makes the scan incomplete
//   native-module-url   warning  a direct browser request only matches a source with a suffix or an index
//   unknown-entry       error    an unknown @egret/engine entry or Wing alias
//   unknown-name        error    a name the entry does not export (with the entry that does, or the nearest name)
//   entry-not-in-copy   error    an entry the engine copy was not made with (vendor/importmap.json)
//   entry-not-in-page   error    an entry the page's own import map leaves out
//   engine-internals    warning  a file of the engine copy imported by its path, or a private #egret- name
//   text-in-update      warning  text or a texture made in update, every frame, instead of once
//   stale-workaround    warning  a workaround for a fault the engine copy has resolved
//   bare-storage        warning  localStorage written without the save store's care for full or private storage
//   notes-resolved      warning  ENGINE-NOTES still marks open a fault the engine copy has resolved
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { ownerRelativePath, samePhysicalPath } from './lib/file-identity.mjs';
import { parseNotes, readNotesAgainst, readResolved } from './egret-notes.mjs';

const SKIP = new Set(['vendor', 'node_modules', '.git', 'dist', 'out', 'build', 'coverage']);
// Output names such as build and dist are ordinary modules under a Wing project's src tree.
// Keep the editor's project and dependency boundaries even inside those directories.
const WING_EXCLUDED = /^(?:private|secrets?|assets|backups?|node_modules|vendor|third[-_]party)$/i;
const wingMarker = folder =>
  ['wing.project.json', '.wing/studio/edit-engine.json'].find(name => fs.existsSync(path.join(folder, name)));
const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx|html)$/;
const TYPESCRIPT = /\.(?:[cm]?ts|tsx)$/;
const DECLARATION = /\.d\.[cm]?ts$/;
const MAX_BYTES = 2 * 1024 * 1024;
export const RULES = Object.freeze({
  'incomplete-check': { severity: 'warning', card: 'choose-entry' },
  'native-module-url': { severity: 'warning', card: 'choose-entry' },
  'unknown-entry': { severity: 'error', card: 'choose-entry' },
  'unknown-name': { severity: 'error', card: 'choose-entry' },
  'entry-not-in-copy': { severity: 'error', card: 'vendor-engine' },
  'entry-not-in-page': { severity: 'error', card: 'vendor-engine' },
  'engine-internals': { severity: 'warning', card: 'vendor-engine' },
  'text-in-update': { severity: 'warning', card: 'label-pages' },
  'stale-workaround': { severity: 'warning', card: 'play-page-controls' },
  'bare-storage': { severity: 'warning', card: 'save-data' },
  'notes-resolved': { severity: 'warning', card: 'engine-notes' }
});

/** Every name each public entry exports, from the engine copy's exports.json or this repository's API reference. */
export function readExports(root) {
  const kit = path.join(root, 'exports.json');
  if (fs.existsSync(kit))
    return new Map(Object.entries(JSON.parse(fs.readFileSync(kit, 'utf8')).entries).map(([k, v]) => [k, new Set(v)]));
  return exportsFromReference(
    fs.readFileSync(path.join(root, 'knowledge-base', 'en', 'docs', 'api-reference.md'), 'utf8')
  );
}

/** The entries and names of the generated API reference: a `## \`entry\`` heading, then a row per name. */
export function exportsFromReference(text) {
  const entries = new Map();
  let entry;
  for (const line of text.split('\n')) {
    const head = line.match(/^## `(@egret\/[^`]+)`/);
    if (head) entries.set((entry = head[1]), new Set());
    const row = line.match(/^\| `([^`]+)` \|/);
    if (row && entry) entries.get(entry).add(row[1]);
  }
  return entries;
}

/** The game's own scripts and pages. Record an incomplete scan before dropping oversized files or links. */
export function sourceFiles(folder, omitted = () => {}, wing = Boolean(wingMarker(folder)), extra) {
  const files = [];
  const walk = (dir, inSource = false) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (entry.name.startsWith('.')) continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (wing && (WING_EXCLUDED.test(entry.name) || fs.existsSync(path.join(file, 'wing.project.json')))) continue;
        if (!inSource && SKIP.has(process.platform === 'win32' ? entry.name.toLowerCase() : entry.name)) continue;
        walk(file, inSource || (wing && dir === folder && entry.name === 'src'));
      } else if (SOURCE.test(entry.name) && !DECLARATION.test(entry.name)) {
        // A broken link or a directory with a script extension isn't a source. Never follow a link into another game.
        if (!entry.isFile()) {
          if (entry.isSymbolicLink() && fs.statSync(file, { throwIfNoEntry: false })?.isFile())
            omitted(file, 'The source is a link. Check a regular file in this project.');
          continue;
        }
        if (fs.statSync(file).size > MAX_BYTES)
          omitted(file, 'This source exceeds the 2 MiB check limit. Split the file.');
        else files.push(file);
      } else if (extra && entry.isFile() && !path.extname(entry.name))
        extra.set(ownerRelativePath(path.resolve(folder), path.resolve(file)), file);
    }
  };
  walk(folder);
  return files;
}

// A Wing project follows its selected release. Elsewhere, keep the project's own declaration pin.
// Read bundles as data only. Never execute game code or resolve a tool from its node_modules.
const ALIASES = new Map([
  ['@egret/2d', ['types/egret/egret2d.d.ts', 'vendor/egret2d/egret2d.d.ts']],
  ['@egret/3d', ['types/egret/egret3d.d.ts', 'vendor/egret3d/egret3d.d.ts']],
  ['@egret/wing/runtime', ['types/egret7-wing.d.ts', 'server/project-types/egret7-wing.d.ts']]
]);

// The standalone kit has no installation. Only the checker's own checkout may supply executable tools.
function wingInstallation(root) {
  if (fs.existsSync(path.join(root, 'exports.json'))) return;
  const packaged = path.resolve(root, '../..', 'vendor', 'egret-knowledge');
  return samePhysicalPath(path.resolve(root), packaged) ? path.resolve(root, '../..') : path.join(root, 'Wing');
}

function readRegular(base, relative, max = MAX_BYTES) {
  if (!base || !fs.existsSync(base)) return;
  const file = path.join(fs.realpathSync.native(base), relative);
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat?.isFile() && stat.size <= max && samePhysicalPath(file, fs.realpathSync.native(file)))
    return fs.readFileSync(file, 'utf8');
}

function wingSelection(folder, root, sources, inspectEngine, file) {
  if (!file) return;
  try {
    const meta = JSON.parse(readRegular(folder, file));
    const mode =
      meta.mode === '3d' ||
      (meta.mode !== '2d' && sources.has('src/main.ts') && readRegular(folder, 'src/main.ts')?.includes('wingPlay3d'))
        ? '3d'
        : '2d';
    if (!inspectEngine) {
      const wing = wingInstallation(root);
      if (!wing || !samePhysicalPath(path.resolve(root, 'tools'), import.meta.dirname)) return {};
      const resolver = path.resolve(wing, 'server/engine-versions.mjs');
      if (!samePhysicalPath(resolver, fs.realpathSync.native(resolver))) return {};
      inspectEngine = createRequire(import.meta.url)(resolver).inspectEngine;
    }
    const engine = inspectEngine(meta);
    return { mode, dir: engine.dir, label: engine.builtin ? 'builtin' : engine.version };
  } catch {
    return {};
  }
}

// Both packers finish the browser module with a single named export list. Read it as data even for a local release.
// A missing or unfamiliar list cannot certify a successful check. The packed 3D engine exceeds the game source limit.
function runtimeNames(dir, mode) {
  const code = readRegular(dir, `egret${mode}/egret${mode}.mjs`, 16 * 1024 * 1024);
  const list = code?.match(/(?:^|[;}\n])\s*export\s*\{([^{}]*)\}\s*;?\s*$/);
  if (!list) return;
  const names = new Set();
  for (const item of list[1].split(',')) {
    const name = item
      .trim()
      .split(/\s+as\s+/)
      .at(-1);
    if (name) names.add(name);
  }
  if (names.size) return names;
}

function declarationNames(folder, root, spec, engine) {
  const [projectPath, wingPath] = ALIASES.get(spec);
  const candidates = engine
    ? [[engine.dir, wingPath.slice('vendor/'.length), 'Wing']]
    : [[folder, projectPath, 'project']];
  // The desktop copy of this command lives at Wing/vendor/egret-knowledge. A game's vendor/egret
  // contains no Wing installation, so it must use the project's own declarations.
  const wing = wingInstallation(root);
  if (!engine && wing) candidates.push([wing, wingPath, 'Wing']);
  for (const [base, relative, owner] of candidates) {
    if (!base || !fs.existsSync(base)) continue;
    if (!fs.existsSync(path.join(base, relative))) continue;
    const contents = readRegular(base, relative);
    if (contents === undefined) break;
    const text = maskLiterals(contents);
    // The generated bundles re-export lists, and the Wing SDK declares individual exports.
    const names = new Set();
    for (const match of text.matchAll(/^export (?:declare )?(?:interface|type|class|function|const|enum) (\w+)/gm))
      names.add(match[1]);
    for (const match of text.matchAll(/^export\s+(?:type\s+)?\{([^}]*)\}/gm))
      for (const item of match[1].split(',')) {
        const name = item.trim().split(/\s+/).at(-1);
        if (name) names.add(name);
      }
    if (names.size) return { names, source: { owner, file: relative } };
    break;
  }
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length;
// Preserve offsets across comments and literals, including multiline examples. The quotes mark the location
// of a literal specifier, which we read from the original bytes. The copied command needs no compiler.
const IMPORT =
  /\b(?:import|export)\s*(?:(type\b(?!\s+from\b)\s*)?(?:([$\p{ID_Continue}]+)\s*(?:,\s*)?)?(?:\*\s*(?:as\s+[$\p{ID_Continue}]+\s*)?|\{([^}]*)\}\s*)?from\s*|\(\s*)?(['"]_*['"])/dgu;

const blanks = token => token.replace(/[^\r\n]/g, ' ');

// Keep the command portable in the standalone kit. In a template literal only its expressions are code.
// A slash can open a regex where an expression starts, including a character class containing // or quotes.
function maskLiterals(text) {
  const token =
    /\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'|[\w$]+|\+\+|--|[^\s]/g;
  const regex = /\/(?:\\[^\r\n]|\[(?:\\[^\r\n]|[^\]\\\r\n])*\]|[^/\\[\r\n])+\/[a-z]*/y;
  const boundary = /\\[\s\S]|`|\$\{/g;
  const levels = [];
  const output = [];
  let cursor = 0,
    expression = true,
    match;
  function mask(start, end, value = blanks(text.slice(start, end))) {
    output.push(text.slice(cursor, start), value);
    cursor = token.lastIndex = end;
  }
  while ((match = token.exec(text))) {
    const [value] = match;
    if (value.startsWith('//') || value.startsWith('/*')) {
      mask(match.index, token.lastIndex);
      continue;
    }
    if (value === '`' || (value === '}' && levels.at(-1) === 0)) {
      if (value === '}') levels.pop();
      boundary.lastIndex = token.lastIndex;
      let next;
      do {
        next = boundary.exec(text);
      } while (next?.[0].startsWith('\\'));
      expression = next?.[0] === '${';
      if (expression) levels.push(0);
      if (value === '`' && next?.[0] === '`') {
        mask(match.index, boundary.lastIndex, "'" + '_'.repeat(boundary.lastIndex - match.index - 2) + "'");
      } else mask(match.index, next ? boundary.lastIndex : text.length);
      continue;
    }
    if (levels.length && (value === '{' || value === '}')) levels[levels.length - 1] += value === '{' ? 1 : -1;
    if (value.length >= 2 && (value[0] === "'" || value[0] === '"')) {
      mask(match.index, token.lastIndex, value[0] + '_'.repeat(value.length - 2) + value.at(-1));
      expression = false;
      continue;
    }
    regex.lastIndex = match.index;
    if (value === '/' && expression && regex.test(text)) {
      mask(match.index, regex.lastIndex);
      expression = false;
      continue;
    }
    expression = /^(?:[([{,;:=!?~+*/%&|^<>-]|return|throw|yield|await|case|typeof|void|delete|in|of|instanceof)$/.test(
      value
    );
  }
  return output.join('') + text.slice(cursor);
}

// A quote in the page or another script must never hide an import. Preserve offsets for diagnostics.
function pageCode(text, onScript, onBase) {
  const scripts =
    /<!--[\s\S]*?-->|<script(?=[\s>])((?:"[^"]*"|'[^']*'|[^>"'])*)>([\s\S]*?)(?:<\/script\s*>|$)|<base(?=[\s>])((?:"[^"]*"|'[^']*'|[^>"'])*)>/dgi;
  const parts = [];
  let end = 0;
  for (const script of text.matchAll(scripts)) {
    const attrs = script[1] ?? script[3];
    if (attrs === undefined) continue;
    // Consume complete attribute values, including quoted examples such as data-msg=" type='note'".
    const attributes = /\s+([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    let type, src;
    for (const [, name, double, single, bare] of attrs.matchAll(attributes)) {
      if (script[3] !== undefined && name.toLowerCase() === 'href') onBase?.(double ?? single ?? bare ?? '');
      if (name.toLowerCase() === 'src') src ??= double ?? single ?? bare ?? '';
      if (name.toLowerCase() === 'type') type ??= (double ?? single ?? bare ?? '').split(';', 1)[0].trim();
    }
    if (script[3] !== undefined) continue;
    onScript?.(type?.toLowerCase(), src, script[2], ...script.indices[2]);
    if (src !== undefined) continue;
    if (type && !/^(?:module|(?:application|text)\/(?:java|ecma|type)script)$/i.test(type)) continue;
    const [start, stop] = script.indices[2];
    parts.push(blanks(text.slice(end, start)), maskLiterals(script[2]));
    end = stop;
  }
  return parts.join('');
}

/** Read static imports, re-exports and literal dynamic imports. Keep original lines for multiline specifiers. */
export function importsOf(
  text,
  typeScript = false,
  html = !typeScript && /^\s*</.test(text) && /<script\b/i.test(text)
) {
  return readImports(text, typeScript, html ? pageCode(text) : maskLiterals(text));
}

// A bare colon can introduce a value in an object or a conditional expression. Require
// a declaration, parameter or type member before treating "typeof import(...)" as erased.
function moduleTypeQuery(before) {
  const query = /\b(?:keyof\s+)?typeof\s*$/.exec(before);
  if (!query) return false;
  const context = before.slice(0, query.index).trimEnd();
  if (/(?:\btype\s+[$\w]+(?:<[^;=]*>)?\s*=|\bas|\bsatisfies)$/.test(context)) return true;
  if (!context.endsWith(':')) return false;
  return (
    /\b(?:const|let|var)\s+[$\w]+\s*:$/.test(context) ||
    /\((?:[^(){};]*,)?\s*[$\w]+\??\s*:$/.test(context) ||
    /\b(?:interface\s+[$\w]+|type\s+[$\w]+\s*=)\s*\{[^{}]*:$/.test(context)
  );
}

function readImports(text, typeScript, masked, inline) {
  const found = [];
  const argumentEnd = /\s*[,)]/y;
  const typeQuery = /\s*\)\s*\.\s*([$\p{ID_Continue}]+)/uy;
  for (const match of masked.matchAll(IMPORT)) {
    const [start, end] = match.indices[4];
    const dynamic = match[0].includes('(');
    argumentEnd.lastIndex = end;
    if (dynamic && !argumentEnd.test(masked)) continue;
    const specifier = text.slice(start + 1, end - 1);
    // A direct member in import('...').Game is a type query. A promise method on a real dynamic import isn't.
    typeQuery.lastIndex = end;
    const member = typeScript && dynamic && typeQuery.exec(masked);
    if (member && !['then', 'catch', 'finally'].includes(member[1])) {
      found.push({
        specifier,
        names: [member[1]],
        lines: [lineOf(text, typeQuery.lastIndex)],
        isDefault: false,
        typeOnly: true,
        line: lineOf(text, match.index)
      });
      continue;
    }
    const typeOfModule = typeScript && dynamic && moduleTypeQuery(masked.slice(0, match.index));
    const names = match[3] === undefined ? undefined : [];
    const erased = [];
    const lines = [];
    let typeOnly = !!match[3] && !match[2];
    for (const binding of match[3]?.matchAll(/[^,\s][^,]*/g) ?? []) {
      const parts = binding[0].trim().split(/\s+/);
      const typed = parts[0] === 'type' && parts.length > 1 && parts[1] !== 'as';
      if (!typed) typeOnly = false;
      erased.push(typed);
      const offset = match.indices[3][0] + binding.index;
      const name = parts[typed ? 1 : 0];
      const position = offset + binding[0].indexOf(name, typed ? 4 : 0);
      names.push(/^['"]/.test(name) ? text.slice(position + 1, position + name.length - 1) : name);
      lines.push(lineOf(text, position));
    }
    found.push({
      ...(inline ? { inlineModule: inline.some(([start, stop]) => match.index >= start && match.index < stop) } : {}),
      specifier,
      names,
      lines,
      isDefault: !!match[2],
      erased,
      typeOnly: !!match[1] || typeOnly || typeOfModule,
      line: lineOf(text, match.index)
    });
  }
  return found;
}

// Match the relative forms Wing can load. Resolve only against the files actually scanned, never through a link.
function scannedModule(sources, importer, specifier, wingRuntime) {
  let relative;
  try {
    relative = decodeURIComponent(specifier.split(/[?#]/, 1)[0]);
  } catch {
    return false;
  }
  return sourceMatch(sources, path.posix.join(path.posix.dirname(importer), relative), wingRuntime);
}

// Only a suffix or directory fallback returns a candidate name. A TypeScript .js -> .ts correspondence stays valid.
function sourceMatch(sources, relative, wingRuntime) {
  const base = relative.replace(/\/$/, '');
  const ext = path.posix.extname(relative);
  if (ext && !relative.endsWith('/')) {
    if (DECLARATION.test(relative) || !SOURCE.test(relative)) return true;
    // Standalone TypeScript builds can emit score.js from score.ts. Wing serves the requested source directly.
    return sources.has(base) || (!wingRuntime && ext === '.js' && sources.has(base.slice(0, -3) + '.ts'));
  }
  if (!relative) return ['index.ts', 'index.mjs', 'index.js'].find(name => sources.has(name));
  const index = ['/index.ts', '/index.mjs', '/index.js'];
  const suffixes = relative.endsWith('/') ? index : ['.ts', '.mjs', '.js', ...index];
  const suffix = suffixes.find(suffix => sources.has(base + suffix));
  return suffix && base + suffix;
}

// A direct module page is evidence of browser URL resolution. A bundler input is not.
function bundled(folder) {
  if (fs.readdirSync(folder).some(name => /^(?:vite|webpack|rollup|rspack|esbuild)\.config\.[cm]?[jt]s$/.test(name)))
    return true;
  let scripts;
  try {
    scripts = JSON.parse(readRegular(folder, 'package.json') ?? '{}')?.scripts;
  } catch {
    return false;
  }
  return Object.entries(scripts ?? {}).some(
    ([name, command]) =>
      /^(?:start|serve|dev|build|bundle)(?:$|:)/.test(name) &&
      typeof command === 'string' &&
      /(?:^|[\s;&|])(?:vite|webpack|rollup|parcel|esbuild|rspack)(?:\s|$)/.test(command)
  );
}

const PAGE = new URL('https://game.invalid/index.html');
const URL_LIKE = /^(?:\.{0,2}\/|[a-z]+:)/i;
function localPath(url) {
  if (!url || url.origin !== PAGE.origin || /%2f|%5c/i.test(url.pathname)) return;
  try {
    return decodeURIComponent(url.pathname.slice(1));
  } catch {
    return;
  }
}

// Map keys resolve against the page, not against the importing file. A more specific scope or prefix wins.
function mappedURL(spec, importer, mappings) {
  const direct = URL_LIKE.test(spec) ? URL.parse(spec, importer) : null;
  const key = direct?.href ?? spec;
  for (const { scope, from, to } of mappings) {
    if (scope && importer !== scope && !(scope.endsWith('/') && importer.startsWith(scope))) continue;
    if (from === key) return to;
    if (from.endsWith('/') && key.startsWith(from) && to.href.endsWith('/'))
      return URL.parse(key.slice(from.length), to);
  }
  return direct;
}

function nativePage(text, sources, extra, add, rewritten) {
  let base;
  const modules = new Set(['index.html']);
  const inline = [],
    mappings = [];
  function register(entries, scope = '') {
    for (const [key, value] of Object.entries(entries ?? {})) {
      if (typeof value !== 'string' || !URL_LIKE.test(value)) continue;
      const to = URL.parse(value, base ?? PAGE);
      const from = URL_LIKE.test(key) ? URL.parse(key, base ?? PAGE)?.href : key;
      if (from && to) mappings.push({ scope, from, to });
    }
  }
  function visit(file) {
    if (!file) return;
    // Only admit exact extensionless modules found as regular files by the source walk.
    if (extra.has(file) && !sources.has(file)) {
      if (fs.statSync(extra.get(file)).size > MAX_BYTES) return;
      sources.add(file);
    }
    if (sources.has(file) && (extra.has(file) || /\.(?:mjs|js)$/.test(file))) modules.add(file);
  }
  const code = pageCode(
    text,
    (type, src, body, start, stop) => {
      if (type === 'module') {
        if (src === undefined) inline.push([start, stop]);
        else visit(localPath(URL.parse(src, base ?? PAGE)));
      } else if (type === 'importmap' && src === undefined) {
        let map;
        try {
          map = JSON.parse(body);
        } catch {
          return;
        }
        register(map?.imports);
        for (const [scope, entries] of Object.entries(map?.scopes ?? {})) {
          const url = URL.parse(scope, base ?? PAGE);
          if (url) register(entries, url.href);
        }
      }
    },
    href => {
      base ??= URL.parse(href, PAGE) ?? PAGE;
    }
  );
  mappings.sort((a, b) => b.scope.length - a.scope.length || b.from.length - a.from.length);

  function resolve(file, item) {
    if (!modules.has(file) || item.typeOnly || (file === 'index.html' && !item.inlineModule)) return;
    const importer =
      file === 'index.html'
        ? (base ?? PAGE).href
        : new URL('/' + file.split('/').map(encodeURIComponent).join('/'), PAGE).href;
    const url = mappedURL(item.specifier, importer, mappings);
    if (!url) return;
    const name = localPath(url);
    if (name === undefined) return url.origin !== PAGE.origin;
    visit(name);
    if (sources.has(name)) return true;
    if (extra.has(name)) return false;
    const scanned = sourceMatch(sources, name, false);
    if (!rewritten && typeof scanned === 'string')
      add(
        'native-module-url',
        file,
        item.line,
        `A browser requests ${url.pathname + url.search} for ${item.specifier}. The scan found ${scanned}. Use its explicit path on a static server, or pass --rewritten-urls if the server rewrites these URLs.`
      );
    return Boolean(scanned);
  }
  return { modules, code, inline, resolve };
}

// A Set visits modules added by earlier imports. Scan all other sources once, without assuming they run on the page.
function* scanOrder(sources, modules) {
  if (modules) yield* modules;
  for (const file of sources) if (!modules?.has(file)) yield file;
}

/** The edit distance of two names, for the nearest name an entry does export. */
function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const kept = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = kept;
    }
  }
  return row[b.length];
}

function nearest(name, names) {
  let best,
    score = Infinity;
  for (const candidate of names) {
    const d = distance(name.toLowerCase(), candidate.toLowerCase());
    if (d < score) [best, score] = [candidate, d];
  }
  return score <= Math.max(2, Math.floor(name.length / 4)) ? best : undefined;
}

/** The body of each `update` the file defines: a play option, a method or a function of that name. */
export function updateBodies(text) {
  const bodies = [];
  for (const match of text.matchAll(/\bupdate\s*(?::\s*(?:async\s*)?(?:function\s*)?)?\(([^)]*)\)\s*(?:=>\s*)?\{/g)) {
    let depth = 0,
      at = match.index + match[0].length - 1;
    const start = at;
    for (; at < text.length; at++) {
      const c = text[at];
      if (c === '{') depth++;
      else if (c === '}' && --depth === 0) break;
    }
    bodies.push({ start, end: at, text: text.slice(start, at) });
  }
  return bodies;
}

/** Findings for one game folder. `root` is the folder this command runs from: the repository, or vendor/egret. */
export function checkGame(folder, root, { resolvedGuide, inspectEngine, rewrittenUrls = false } = {}) {
  const findings = [];
  const add = (rule, file, line, message) =>
    findings.push({ rule, severity: RULES[rule].severity, card: RULES[rule].card, file, line, message });
  const exportsByEntry = readExports(root);
  const allNames = new Map();
  for (const [entry, names] of exportsByEntry)
    for (const name of names) allNames.set(name, [...(allNames.get(name) ?? []), entry]);
  const copyMapFile = path.join(folder, 'vendor', 'importmap.json');
  let copyMap;
  if (fs.existsSync(copyMapFile)) {
    let map;
    try {
      map = JSON.parse(fs.readFileSync(copyMapFile, 'utf8'));
    } catch {}
    const imports = map !== null && typeof map === 'object' ? map.imports : null;
    if (imports === undefined || (imports !== null && typeof imports === 'object')) copyMap = imports;
    else
      add(
        'entry-not-in-copy',
        'vendor/importmap.json',
        1,
        'vendor/importmap.json is not an import map, so the entries of the engine copy are unknown: copy the engine again (tools/vendor-game.mjs <game> ...).'
      );
  }
  const resolved =
    resolvedGuide && fs.existsSync(path.join(resolvedGuide, 'resolved.json')) ? readResolved(resolvedGuide) : [];
  const fixed = topic => resolved.some(entry => entry.topic === topic && entry.status === 'resolved');
  const relativeOf = file => ownerRelativePath(path.resolve(folder), path.resolve(file));
  const incomplete = (file, line, message) => add('incomplete-check', file, line, message);
  const marker = wingMarker(folder);
  const extra = new Map();
  const files = sourceFiles(
    folder,
    (file, message) => incomplete(relativeOf(file), 1, message),
    Boolean(marker),
    marker ? undefined : extra
  );
  const sources = new Set(files.map(relativeOf));
  if (sources.size === 0) incomplete('.', 1, 'No game sources were checked. Select the folder containing the game.');
  const entry = ['src/main.ts', 'game.mjs', 'src/main.mjs', 'src/main.js', 'index.html'].find(file =>
    sources.has(file)
  );
  const wing = wingSelection(folder, root, sources, inspectEngine, marker);
  const bundles = new Map();
  const bundleFor = (engine, mode) => {
    if (!bundles.has(mode))
      bundles.set(mode, {
        declarations: declarationNames(folder, root, '@egret/' + mode, engine),
        values: runtimeNames(engine.dir, mode)
      });
    return bundles.get(mode);
  };
  const aliases = new Map();
  const declarations = {};
  const typeScriptFiles = [...sources].filter(file => TYPESCRIPT.test(file)).length;
  // The page's own import map, unless it loads the engine copy's importmap.js, which holds every entry of the copy.
  const page = path.join(folder, 'index.html');
  const pageText = sources.has('index.html') ? fs.readFileSync(page, 'utf8') : '';
  let pageMap;
  if (!/vendor\/importmap\.js/.test(pageText)) {
    const inline = pageText.match(/<script type="importmap">([\s\S]*?)<\/script>/);
    if (inline)
      try {
        pageMap = JSON.parse(inline[1]).imports ?? {};
      } catch {
        add(
          'entry-not-in-page',
          'index.html',
          lineOf(pageText, inline.index),
          'The import map of the page is not JSON.'
        );
      }
  }
  const native =
    pageText && !marker && !bundled(folder) ? nativePage(pageText, sources, extra, add, rewrittenUrls) : undefined;
  let used = 0;
  for (const relative of scanOrder(sources, native?.modules)) {
    const pageSource = relative === 'index.html';
    const text = pageSource ? pageText : fs.readFileSync(path.join(folder, relative), 'utf8');
    const code = pageSource && native ? native.code : relative.endsWith('.html') ? pageCode(text) : maskLiterals(text);
    const imports = readImports(text, TYPESCRIPT.test(relative), code, pageSource ? native?.inline : undefined);
    for (const item of imports) {
      const spec = item.specifier;
      if (/(^|\/)vendor\/[^'"]*\/dist\//.test(spec) || spec.startsWith('#egret-')) {
        add(
          'engine-internals',
          relative,
          item.line,
          `${spec} is a file inside the engine copy, whose layout changes with every copy. Import the public entry it belongs to (an @egret/ name) instead.`
        );
        continue;
      }
      const matched = native?.resolve(relative, item);
      if (/^\.\.?\//.test(spec) && !(matched ?? scannedModule(sources, relative, spec, wing && !item.typeOnly)))
        incomplete(relative, item.line, `${spec} was not scanned. Check the source path.`);
      if (!spec.startsWith('@egret/')) continue;
      used++;
      let names = exportsByEntry.get(spec);
      const aliasMode = spec === '@egret/2d' || spec === '@egret/3d' ? spec.slice(-2) : undefined;
      const formal = names && /^@egret\/engine(?:\/|$)/.test(spec);
      const mode = aliasMode ?? wing?.mode;
      let engine = wing && (aliasMode || formal) ? wing : undefined;
      if (engine && !wing.dir) {
        incomplete(
          relative,
          item.line,
          `Cannot resolve the selected Wing engine for ${spec}. Check wing.project.json in Wing.`
        );
        continue;
      }
      if (!engine && !names && ALIASES.has(spec)) {
        if (!aliases.has(spec)) aliases.set(spec, declarationNames(folder, root, spec));
        const alias = aliases.get(spec);
        if (!alias) {
          incomplete(relative, item.line, `Cannot verify ${spec}. Restore ${ALIASES.get(spec)[0]} or check from Wing.`);
          continue;
        }
        declarations[spec] = alias.source;
        names = alias.names;
        if (aliasMode && alias.source.owner === 'Wing')
          engine = { dir: path.join(wingInstallation(root), 'vendor'), label: 'builtin', mode };
      }
      let bundle, exported;
      if (engine) {
        // The stage respects explicit 2D/3D aliases. The playable exporter maps both to the project's mode.
        bundle = bundleFor(engine, mode);
        exported = item.typeOnly ? undefined : bundleFor(engine, engine.mode);
        if (!bundle.declarations || (!item.typeOnly && (!bundle.values || !exported.values))) {
          incomplete(
            relative,
            item.line,
            `Cannot verify ${spec} in Wing ${engine.label}. Restore egret${mode} declarations and runtime.`
          );
          continue;
        }
        declarations[spec] = bundle.declarations.source;
        names ??= bundle.declarations.names;
      }
      // The engine's other packages (@egret/contracts, @egret/runtime) are copied when an entry needs them; their names
      // are not checked here.
      const wingEntry =
        /^@egret\/(?:wing\/(?!package\.json$)|\d+d(?:\/|$))/i.test(spec) &&
        !Object.hasOwn(copyMap ?? {}, spec) &&
        !Object.hasOwn(pageMap ?? {}, spec);
      if (!names && !spec.startsWith('@egret/engine') && !wingEntry) {
        if (!item.typeOnly && copyMap && !(spec in copyMap))
          add(
            'entry-not-in-copy',
            relative,
            item.line,
            `The engine copy has no ${spec}. Import an @egret/engine entry, or copy the engine again with ${spec} named.`
          );
        continue;
      }
      if (!names) {
        const near = nearest(spec, wingEntry ? ALIASES.keys() : exportsByEntry.keys());
        add(
          'unknown-entry',
          relative,
          item.line,
          `${spec} is not an entry of the engine.${near ? ` The nearest is ${near}.` : ''}`
        );
        continue;
      }
      if (!item.typeOnly && copyMap && !(spec in copyMap))
        add(
          'entry-not-in-copy',
          relative,
          item.line,
          `The engine copy was made without ${spec}: copy the engine again with that entry added (tools/vendor-game.mjs <game> ... ${spec}).`
        );
      if (!item.typeOnly && pageMap && !(spec in pageMap))
        add(
          'entry-not-in-page',
          relative,
          item.line,
          `index.html's import map has no ${spec}: paste vendor/importmap.json into it again, or load vendor/importmap.js.`
        );
      if (item.isDefault)
        add(
          'unknown-name',
          relative,
          item.line,
          `${spec} has no default export: import the names it exports, in braces.`
        );
      for (const [index, name] of (item.names ?? []).entries()) {
        if (names.has(name)) {
          if (bundle) {
            const erased = item.typeOnly || item.erased[index];
            const available = erased ? bundle.declarations.names : bundle.values;
            const missing = !available.has(name)
              ? mode
              : !erased && !exported.values.has(name)
                ? engine.mode
                : undefined;
            if (missing)
              add(
                'entry-not-in-copy',
                relative,
                item.lines[index],
                `${name} from ${spec} is missing in Wing ${engine.label} egret${missing}.${erased ? 'd.ts' : 'mjs'}. Choose an engine that includes it or use a supported import.`
              );
          }
          continue;
        }
        const elsewhere = allNames.get(name);
        const near = nearest(name, names);
        add(
          'unknown-name',
          relative,
          item.lines[index],
          `${name} is not exported by ${spec}.` +
            (elsewhere
              ? ` It is exported by ${elsewhere.join(', ')}.`
              : near
                ? ` Did you mean ${near}?`
                : ' Look it up with the guide, by what it should do.')
        );
      }
    }
    // Tests and tools drive the page from outside: the rules about the game's own frames and storage are for its code.
    const own = !/^(?:test|tests|tools)\//.test(relative);
    if (own)
      for (const body of updateBodies(code))
        for (const match of body.text.matchAll(
          /\b(game\.text|createLabel|createAtlasLabel|textureFromCanvas|textureFromPixels)\s*\(/g
        ))
          add(
            'text-in-update',
            relative,
            lineOf(text, body.start + match.index),
            `${match[1]}() in update makes new text or a new texture every frame. Make it once in setup and change it (label.text = …) when it changes.`
          );
    if (fixed('play-page-keys') && imports.some(item => item.specifier === '@egret/engine/play')) {
      const at = [
        ...code.matchAll(
          /addEventListener\(\s*['"]_{7}['"][\s\S]{0,400}?stopPropagation\(\)[\s\S]{0,200}?,\s*(?:true|\{\s*capture:\s*true)/g
        )
      ].find(match => /^addEventListener\(\s*['"]keydown['"]/.test(text.slice(match.index)))?.index;
      if (at !== undefined)
        add(
          'stale-workaround',
          relative,
          lineOf(text, at),
          'A capture-phase keydown listener that stops keys for play is no longer needed: an embedded play takes keys only while its canvas has the focus, and this listener now stops the game hearing them.'
        );
    }
    if (fixed('play-clear-holder')) {
      const at = [...code.matchAll(/canvas\.parentElement\.style\.background\s*=\s*['"]_{11}['"]/g)].find(match =>
        /['"]transparent['"]$/.test(text.slice(match.index, match.index + match[0].length))
      )?.index;
      if (at !== undefined)
        add(
          'stale-workaround',
          relative,
          lineOf(text, at),
          'play({ transparent: true }) already clears its holder; this line can go.'
        );
    }
    for (const match of own ? code.matchAll(/\blocalStorage\.setItem\s*\(/g) : []) {
      const before = code.slice(Math.max(0, match.index - 300), match.index);
      // A storage adapter (`setItem: (key, value) => localStorage.setItem(key, value)`) handed to the save store is fine.
      const line = code.slice(code.lastIndexOf('\n', match.index) + 1, match.index);
      if (!/\btry\s*\{[^}]*$/.test(before) && !/\bsetItem\s*:/.test(line))
        add(
          'bare-storage',
          relative,
          lineOf(text, match.index),
          'localStorage.setItem throws in a private window or when storage is full, and stops the game. Use createSaveStore of @egret/engine/kit, or catch it.'
        );
    }
  }
  if (resolved.length && fs.existsSync(path.join(folder, 'ENGINE-NOTES.md'))) {
    const notes = parseNotes(
      fs.readFileSync(path.join(folder, 'ENGINE-NOTES.md'), 'utf8'),
      path.basename(path.resolve(folder))
    );
    for (const { note, entry } of readNotesAgainst(notes, resolved).filter(item => item.stale))
      add(
        'notes-resolved',
        'ENGINE-NOTES.md',
        note.line,
        `${note.id} is marked ${note.status}, and the engine has it ${entry.status} (${entry.topic}): the notes command says what to take out.`
      );
  }
  findings.sort(
    (a, b) =>
      (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1) ||
      a.file.localeCompare(b.file) ||
      a.line - b.line
  );
  const complete = !findings.some(item => item.rule === 'incomplete-check');
  return {
    files: sources.size,
    engineImports: used,
    findings,
    coverage: { complete, entry, typeScriptFiles, declarations },
    sources: [...sources]
  };
}

/** The report of `egret check`: a line per finding, then the counts; exit 1 on an error, or on a warning with --strict. */
export function checkReport(
  folder,
  root,
  { command, resolvedGuide, inspectEngine, json = false, strict = false, rewrittenUrls = false } = {}
) {
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) return { code: 2, text: `No folder ${folder}.\n` };
  const result = checkGame(folder, root, { resolvedGuide, inspectEngine, rewrittenUrls });
  const errors = result.findings.filter(item => item.severity === 'error').length;
  const warnings = result.findings.length - errors;
  const code = errors > 0 || (strict && warnings > 0) ? 1 : 0;
  if (json) return { code, text: JSON.stringify(result, null, 2) + '\n' };
  const lines = result.findings.map(
    item =>
      `${item.severity.padEnd(7)} ${item.file}:${item.line}  ${item.rule}  ${item.message}  (${command} card ${item.card})`
  );
  if (result.coverage.typeScriptFiles)
    lines.push(
      `Checked imports in ${result.coverage.typeScriptFiles} TypeScript files.` +
        (result.coverage.entry ? ` Entry: ${result.coverage.entry}.` : '')
    );
  lines.push(
    `${errors} errors and ${warnings} warnings in ${result.files} files, ${result.engineImports} imports of the engine.` +
      (result.findings.length ? '' : ' Run the game next.')
  );
  return { code, text: lines.join('\n') + '\n' };
}
