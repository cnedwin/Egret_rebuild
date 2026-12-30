// SPDX-License-Identifier: Apache-2.0
// Copies the part of a built engine that a game loads into the game's own
// folder, and writes the import map and the Node loader that find it there.
//
//   node tools/vendor-game.mjs <game folder> <entry> [<entry> ...] [--types] [--no-agent-kit] [--dry-run] [--claim-legacy]
//   node tools/vendor-game.mjs ../MyGame @egret/engine @egret/engine/webgl2/world3d @egret/engine/kit
//
// Only the JavaScript files the named entries import, directly or through other
// files, are copied, with each package's licence. A page loads them through
// `vendor/importmap.json` (pasted into its import map, or read by
// `vendor/importmap.js`); rules and tests run them in Node through
// `node --import ./vendor/node-register.mjs`. `vendor/SOURCE.md` records the
// commit and the entries. Run it again to refresh: files of the copy that no entry
// needs any more are taken away.
//
// With --types, extend ./vendor/tsconfig.egret.json from the game's tsconfig.json. Repeat --types on each refresh.
// The game owns its configuration. A paths object there replaces the inherited one, so merge those paths explicitly.
//
// The copy also carries what a coding agent asks while it works in the game: the
// engine's guide and its command, under vendor/egret/, started by
// `node vendor/egret.mjs guide <question>` (see tools/egret.mjs). `--no-agent-kit`
// leaves them out.
//
// `vendor/egret-copy.json` records every file the tool wrote there, with the hash of
// the bytes it wrote (tools/lib/owned-files.mjs). A refresh replaces or removes only
// files that record lists, and removes a listed file only while its bytes are the
// recorded ones: a changed file that no entry needs is kept and named. Everything
// else in vendor/ is the game's and is not touched. A planned path that holds a file
// the tool never wrote, or a record that cannot be read, refuses the run before the
// first write. `--dry-run` prints what a run would do and writes nothing. A folder
// made before the record is recognised by its SOURCE.md; `--claim-legacy` claims one
// whose SOURCE.md was removed. Either way only the paths an earlier version could
// have written are claimed.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { exportsFromReference } from './egret-check.mjs';
import { collectErrorCodes } from './error-codes.mjs';
import { OwnedFilesError, applyOwned, planOwned, readOwned, refusalOf } from './lib/owned-files.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const PACKAGES = ['contracts', 'runtime', 'engine', 'spine', 'project'];
/** The entry that reads KTX2 pictures, and the Basis Universal files a page needs for it, which no entry imports. */
const KTX2_ENTRY = '@egret/engine/web/ktx2';
const BASIS_DIR = path.join(root, 'third-party', 'basis-universal-2.50');
const BASIS_FILES = ['basis_transcoder.js', 'basis_transcoder.wasm', 'LICENSE', 'NOTICE'];

/** The import target of an `exports` value under the `import` condition. */
function target(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') return target(value.import ?? value.default);
  return undefined;
}

/** Every bare specifier a workspace package answers, with the file it gives. */
function workspaceSpecifiers() {
  const map = new Map();
  for (const name of PACKAGES) {
    const dir = path.join(root, 'packages', name);
    const manifest = path.join(dir, 'package.json');
    if (!fs.existsSync(manifest)) continue;
    const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    for (const [subpath, value] of Object.entries(pkg.exports ?? {})) {
      const file = target(value);
      if (file)
        map.set(subpath === '.' ? pkg.name : pkg.name + subpath.slice(1), {
          pack: name,
          file: path.join(dir, file),
          types: value.types
        });
    }
    for (const [specifier, value] of Object.entries(pkg.imports ?? {})) {
      const file = target(value);
      if (file) map.set(specifier, { pack: name, file: path.join(dir, file), types: value.types, internal: true });
    }
  }
  return map;
}

/** A third-party package as the importing package's own `node_modules` gives it. */
function thirdParty(specifier, fromPack) {
  const parts = specifier.split('/');
  const name = specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
  const sub = parts.slice(specifier.startsWith('@') ? 2 : 1).join('/');
  for (const base of [path.join(root, 'packages', fromPack, 'node_modules'), path.join(root, 'node_modules')]) {
    const dir = path.join(base, name);
    if (!fs.existsSync(path.join(dir, 'package.json'))) continue;
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const key = sub ? './' + sub : '.';
    const file =
      target(
        typeof pkg.exports === 'string' || pkg.exports?.import
          ? key === '.'
            ? pkg.exports
            : undefined
          : pkg.exports?.[key]
      ) ?? (key === '.' ? (pkg.module ?? pkg.main ?? 'index.js') : sub);
    return { name, dir: fs.realpathSync(dir), file: path.join(fs.realpathSync(dir), file), license: pkg.license };
  }
  throw new Error(`cannot find ${specifier} for ${fromPack}`);
}

const IMPORTS =
  /^\s*(?:import|export)\s+(?:[^'";]*?\bfrom\s+)?['"]([^'"\r\n]+)['"]|\bimport\(\s*['"]([^'"\r\n]+)['"]\s*\)/gm;

/**
 * Plans the copy: which files go where, and what the import map says. Exported for tests; `vendorGame` writes it.
 */
export function planVendor(entries) {
  if (!Array.isArray(entries) || entries.length === 0) throw new TypeError('name at least one entry');
  const specifiers = workspaceSpecifiers();
  const files = new Map(); // source path -> path under vendor/
  const map = {}; // specifier -> path under vendor/
  const third = new Map();
  const rewrites = new Map(); // source path -> relative specifier as written -> the one that names a file
  const vendorPathOf = source => {
    for (const name of PACKAGES) {
      const dir = path.join(root, 'packages', name) + path.sep;
      if (source.startsWith(dir)) return path.posix.join(name, path.relative(dir, source).split(path.sep).join('/'));
    }
    for (const [, info] of third) {
      if (source.startsWith(info.dir + path.sep))
        return path.posix.join(info.name.replace('/', '__'), path.relative(info.dir, source).split(path.sep).join('/'));
    }
    throw new Error('outside the workspace: ' + source);
  };
  const visit = (source, pack, importer) => {
    if (files.has(source)) return;
    if (!fs.existsSync(source)) {
      const missing = path.relative(root, source);
      // A file of an engine package is missing when the package is not built. A file that a relative import names is
      // missing when its specifier has no extension this plan resolves (only .js and index.js are tried), which a
      // third-party package that imports an .mjs, .cjs or .json file without its extension can meet.
      throw new Error(
        importer === undefined
          ? `missing ${missing}; build the engine first`
          : `missing ${missing}, imported by ${path.relative(root, importer)}; the import names no .js file or index.js, and this plan does not resolve other extensions`
      );
    }
    files.set(source, vendorPathOf(source));
    const text = fs.readFileSync(source, 'utf8');
    for (const [, a, b] of text.matchAll(IMPORTS)) {
      const spec = a ?? b;
      if (spec.startsWith('.')) {
        // A browser and Node's loader take a relative import literally. A package built for a bundler writes
        // `./impl/format` for impl/format.js (jsonc-parser's ESM build does): name the file it means.
        const wanted = path.resolve(path.dirname(source), spec);
        const found = [wanted, wanted + '.js', path.join(wanted, 'index.js')].find(
          file => fs.existsSync(file) && fs.statSync(file).isFile()
        );
        if (found !== undefined && found !== wanted) {
          let relative = path.relative(path.dirname(source), found).split(path.sep).join('/');
          if (!relative.startsWith('.')) relative = './' + relative;
          if (!rewrites.has(source)) rewrites.set(source, new Map());
          rewrites.get(source).set(spec, relative);
        }
        visit(found ?? wanted, pack, source);
      } else resolve(spec, pack);
    }
  };
  const resolve = (spec, fromPack) => {
    const own = specifiers.get(spec);
    if (own) {
      visit(own.file, own.pack);
      map[spec] = files.get(own.file);
      return;
    }
    const info = thirdParty(spec, fromPack);
    third.set(info.name, info);
    visit(info.file, fromPack);
    map[spec] = files.get(info.file);
  };
  for (const entry of entries) {
    if (!specifiers.has(entry) || specifiers.get(entry).internal) throw new Error(`not a public entry: ${entry}`);
    resolve(entry, specifiers.get(entry).pack);
  }
  return { files, map, third: [...third.values()], rewrites };
}

/** Files of the agent kit: the command, the guide's tool and the guide's project index, areas and cards. */
export function agentKitFiles() {
  const files = [
    ['tools/egret.mjs', 'egret/tools/egret.mjs'],
    ['tools/egret-result.mjs', 'egret/tools/egret-result.mjs'],
    ['tools/egret-guide.mjs', 'egret/tools/egret-guide.mjs'],
    ['tools/egret-notes.mjs', 'egret/tools/egret-notes.mjs'],
    ['tools/egret-check.mjs', 'egret/tools/egret-check.mjs'],
    ['tools/verify-game.mjs', 'egret/tools/verify-game.mjs'],
    ['tools/verify-screens.mjs', 'egret/tools/verify-screens.mjs'],
    ['tools/egret-new.mjs', 'egret/tools/egret-new.mjs'],
    ['tools/lib/file-identity.mjs', 'egret/tools/lib/file-identity.mjs'],
    ['guide/index.txt', 'egret/guide/index.txt'],
    ['guide/cases.json', 'egret/guide/cases.json'],
    ['guide/resolved.json', 'egret/guide/resolved.json']
  ];
  for (const folder of ['areas', 'cards'])
    for (const entry of fs.readdirSync(path.join(root, 'guide', folder), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.txt')) continue;
      const relative = path.relative(path.join(root, 'guide'), path.join(entry.parentPath, entry.name));
      const posix = relative.split(path.sep).join('/');
      files.push(['guide/' + posix, 'egret/guide/' + posix]);
    }
  return files.sort((a, b) => (a[1] < b[1] ? -1 : 1));
}

/** The record of the copy, in vendor/; the manifest of tools/lib/owned-files.mjs. */
const COPY_RECORD = 'egret-copy.json';
/** The tool that owns the files the record lists. */
const TOOL = 'tools/vendor-game.mjs';
/** The names every version of the tool wrote at the top of vendor/. */
const FIXED = [
  'importmap.json',
  'importmap.js',
  'node-register.mjs',
  'node-resolve.mjs',
  'SOURCE.md',
  'LICENSE',
  'NOTICE'
];
const utf8 = text => Buffer.from(text, 'utf8');
/** The folder of a third-party package under vendor/, as planVendor names it. */
const thirdPartyFolder = name => name.replace('/', '__');

/**
 * The agent kit by its path under vendor/, with its bytes: the command and the guide under egret/, the error codes,
 * what each entry exports, pngjs, and egret.mjs to start it. A card the guide no longer has is not planned, so a refresh
 * takes it away. The error codes are listed, since the sentences come from the runtime in the copy.
 */
function agentKit() {
  const files = new Map();
  for (const [from, to] of agentKitFiles()) files.set(to, fs.readFileSync(path.join(root, ...from.split('/'))));
  files.set('egret/error-codes.json', utf8(JSON.stringify({ codes: collectErrorCodes() }) + '\n'));
  // verify-game reads its pictures with pngjs (MIT), which goes with it, licence and all, under third-party/: a games
  // repository ignores node_modules folders.
  const pngjs = path.dirname(createRequire(import.meta.url).resolve('pngjs/package.json'));
  for (const file of ['package.json', 'LICENSE'])
    files.set('egret/third-party/pngjs/' + file, fs.readFileSync(path.join(pngjs, file)));
  for (const entry of fs.readdirSync(path.join(pngjs, 'lib'), { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const full = path.join(entry.parentPath, entry.name);
    files.set('egret/third-party/pngjs/' + path.relative(pngjs, full).split(path.sep).join('/'), fs.readFileSync(full));
  }
  // What each entry exports, for `egret check`, from the API reference the build writes.
  const reference = fs.readFileSync(path.join(root, 'knowledge-base', 'en', 'docs', 'api-reference.md'), 'utf8');
  const entries = Object.fromEntries(
    [...exportsFromReference(reference)].map(([entry, names]) => [entry, [...names].sort()])
  );
  files.set('egret/exports.json', utf8(JSON.stringify({ entries }) + '\n'));
  files.set(
    'egret.mjs',
    utf8(
      '#!/usr/bin/env node\n' +
        "// The engine's command for an agent working in this game, copied by tools/vendor-game.mjs:\n" +
        '//   node vendor/egret.mjs guide <question>   the cards of the engine guide that answer\n' +
        '//   node vendor/egret.mjs guide --case <name>   find a game or template by its title or id\n' +
        '//   node vendor/egret.mjs card <id>          one card;  list [<area> | all]  the areas or an area\n' +
        '//   node vendor/egret.mjs explain <CODE>     an engine error in English and Chinese, with its cards\n' +
        "//   node vendor/egret.mjs notes [--check]    which of this game's ENGINE-NOTES the engine copy has fixed\n" +
        "//   node vendor/egret.mjs check [--strict]   this game's files read for common mistakes, with the cards\n" +
        '//   node vendor/egret.mjs verify             this game run in a headless browser (needs Playwright)\n' +
        '//   node vendor/egret.mjs new ../Another     a new game beside this one, with this engine copy\n' +
        "import { main } from './egret/tools/egret.mjs';\n" +
        'const { code, text } = await main(process.argv.slice(2));\n' +
        'process.stdout.write(text);\n' +
        'process.exitCode = code;\n'
    )
  );
  return files;
}

/**
 * Declarations have their own graph: a type-only import has no JavaScript edge, and a .js reference in a declaration
 * names its sibling .d.ts. Keep package-private imports in their own scope. Other bare references become relative so
 * that a game can only import the public names it chose, even when its compiler follows hundreds of dependencies.
 */
function addTypes(files, entries, plan) {
  const specifiers = workspaceSpecifiers();
  const packages = new Map(PACKAGES.map(pack => [pack, path.join(root, 'packages', pack)]));
  const json = value => utf8(JSON.stringify(value, null, 2) + '\n');
  const paths = {};
  const seen = new Set();
  function visit(pack, file) {
    const dest = path.posix.join('types', pack, file);
    if (!dest.startsWith('types/' + pack + '/') || !dest.endsWith('.d.ts'))
      throw new Error('invalid declaration path: ' + dest);
    if (seen.has(dest)) return dest;
    seen.add(dest);
    const source = path.join(packages.get(pack), file);
    if (!fs.existsSync(source)) throw new Error(`missing ${dest}; build the engine first`);
    const scope = 'types/' + pack + '/package.json';
    if (!files.has(scope)) {
      const aliases = [...specifiers].filter(([, one]) => one.pack === pack && one.internal);
      const imports = Object.fromEntries(aliases.map(([name, one]) => [name, one.types]));
      files.set(scope, json({ type: 'module', ...(aliases.length ? { imports } : {}) }));
      for (const [, one] of aliases) visit(pack, one.types);
    }
    const text = fs.readFileSync(source, 'utf8').replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n');
    const result = text.replace(IMPORTS, (match, a, b) => {
      const spec = a ?? b;
      if (spec.startsWith('.')) {
        visit(pack, path.posix.join(path.posix.dirname(file), spec.replace(/\.js$/, '.d.ts')));
        return match;
      }
      const target = specifiers.get(spec);
      if (!target?.types || (target.internal && target.pack !== pack))
        throw new Error(`no declaration for ${spec} in ${dest}`);
      if (target.internal) return match;
      const to = visit(target.pack, target.types);
      const relative = path.posix.relative(path.posix.dirname(dest), to).replace(/\.d\.ts$/, '.js');
      return match.replace(spec, relative.startsWith('.') ? relative : './' + relative);
    });
    files.set(dest, utf8(result));
    return dest;
  }
  for (const { name, dir } of plan.third) {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const types = pkg.types ?? pkg.typings;
    if (!types) continue;
    const pack = thirdPartyFolder(name);
    packages.set(pack, dir);
    specifiers.set(name, { pack, types });
  }
  for (const entry of entries) {
    const { pack, types } = specifiers.get(entry);
    if (!types) throw new Error('no declaration for ' + entry);
    paths[entry] = ['./' + visit(pack, types)];
  }
  files.set('tsconfig.egret.json', json({ compilerOptions: { paths } }));
}

/** Every file a copy of `plan` holds, by its path under vendor/, with the bytes to write. Nothing is written. */
function copyFiles(plan, entries, commit, withKit, types) {
  const files = new Map();
  // Copy, without the source-map comment. Relative imports without an extension are rewritten to name their file
  // (`plan.rewrites`); the rest of the code is unchanged.
  for (const [source, relative] of plan.files) {
    let text = fs.readFileSync(source, 'utf8').replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n');
    const renamed = plan.rewrites?.get(source);
    if (renamed)
      text = text.replace(IMPORTS, (match, a, b) => {
        const spec = a ?? b;
        return renamed.has(spec) ? match.replace(spec, renamed.get(spec)) : match;
      });
    files.set(relative, utf8(text));
  }
  if (types) addTypes(files, entries, plan);
  // Licences: the engine's and each third-party package's own.
  for (const name of ['LICENSE', 'NOTICE'])
    if (fs.existsSync(path.join(root, name))) files.set(name, fs.readFileSync(path.join(root, name)));
  for (const info of plan.third)
    for (const entry of fs.readdirSync(info.dir, { withFileTypes: true }))
      if (entry.isFile() && /^(licen[cs]e|notice|copying)/i.test(entry.name))
        files.set(
          path.posix.join(thirdPartyFolder(info.name), entry.name),
          fs.readFileSync(path.join(info.dir, entry.name))
        );
  // KTX2 pictures are transcoded by Basis Universal, which the engine does not bundle: the page loads the two files
  // by address. They and their licence go under basis/, byte for byte.
  const ktx2 = entries.includes(KTX2_ENTRY);
  if (ktx2) for (const name of BASIS_FILES) files.set('basis/' + name, fs.readFileSync(path.join(BASIS_DIR, name)));
  const imports = Object.fromEntries(
    Object.entries(plan.map).map(([spec, relative]) => [spec, './vendor/' + relative])
  );
  files.set('importmap.json', utf8(JSON.stringify({ imports }, null, 2) + '\n'));
  const relativeMap = Object.fromEntries(Object.entries(plan.map).map(([spec, relative]) => [spec, './' + relative]));
  files.set(
    'importmap.js',
    utf8(
      "// Adds the engine's import map to the page. Load it with a plain <script src> before any module script.\n" +
        `const imports = ${JSON.stringify(relativeMap, null, 2)};\n` +
        'const base = document.currentScript.src;\n' +
        'for (const name of Object.keys(imports)) imports[name] = new URL(imports[name], base).href;\n' +
        "const map = document.createElement('script');\n" +
        "map.type = 'importmap';\n" +
        'map.textContent = JSON.stringify({ imports });\n' +
        'document.currentScript.after(map);\n'
    )
  );
  files.set(
    'node-resolve.mjs',
    utf8(
      "// Lets Node find the engine copy in this folder under the names the page's import map uses,\n" +
        '// so rules and tests run unchanged outside a browser. Registered by node-register.mjs.\n' +
        `export const MAP = ${JSON.stringify(relativeMap, null, 2)};\n` +
        'export function resolve(specifier, context, next) {\n' +
        '  const file = MAP[specifier];\n' +
        '  return file ? { url: new URL(file, import.meta.url).href, shortCircuit: true } : next(specifier, context);\n' +
        '}\n'
    )
  );
  files.set(
    'node-register.mjs',
    utf8(
      '// node --import ./vendor/node-register.mjs your-script.mjs\n' +
        "import * as module from 'node:module';\n" +
        "import { resolve } from './node-resolve.mjs';\n" +
        '// registerHooks runs in this thread (Node 22.15 and later); register is the older, separate-thread form.\n' +
        "if (typeof module.registerHooks === 'function') module.registerHooks({ resolve });\n" +
        "else module.register('./node-resolve.mjs', import.meta.url);\n"
    )
  );
  files.set(
    'SOURCE.md',
    utf8(
      '# Vendored engine\n\n' +
        `- Egret Engine community rebuild, commit \`${commit}\`, copied by \`tools/vendor-game.mjs\`.\n` +
        `- Entries: ${entries.map(e => '`' + e + '`').join(', ')}. ` +
        (types
          ? 'Declarations from the same build are under `types/`. Extend `./vendor/tsconfig.egret.json` in your game and include `--types` on each refresh.\n'
          : 'Only the JavaScript files they import are kept; source maps and declarations are left out.\n') +
        (plan.third.length
          ? `- Third-party packages, copied with their own licences: ${plan.third.map(t => `\`${t.name}\` (${t.license ?? 'see its licence file'})`).join(', ')}.\n`
          : '') +
        (ktx2
          ? '- Basis Universal 2.50 transcoder (Apache-2.0, Binomial LLC) under `vendor/basis/`, with its `LICENSE` and `NOTICE`: a page that loads KTX2 pictures names `vendor/basis/basis_transcoder.js` and `vendor/basis/basis_transcoder.wasm` in the `ktx2` option.\n'
          : '') +
        '- First-party engine code: Apache-2.0, see `LICENSE` and `NOTICE`.\n' +
        '- In a page: add `vendor/importmap.json` to the import map, or load `vendor/importmap.js` first. In Node: `node --import ./vendor/node-register.mjs`.\n' +
        (withKit
          ? "- For a coding agent: `node vendor/egret.mjs guide <question>` asks the engine's guide, copied with its command under `vendor/egret/`; `node vendor/egret.mjs explain <ERROR_CODE>` gives an engine error in English and Chinese. `verify` runs the game in a headless browser with `pngjs` (MIT, `vendor/egret/third-party/pngjs`).\n"
          : '')
    )
  );
  if (withKit) for (const [file, bytes] of agentKit()) files.set(file, bytes);
  return files;
}

/**
 * The legacy claim of a folder that has no record: the paths an earlier version of this tool could have written. Its
 * versions wrote the names of FIXED, egret.mjs, everything under egret/, the .js and .mjs files under the dist folders
 * of the five packages, and the folders of the third-party packages that SOURCE.md names; each of them wrote SOURCE.md
 * with the header `# Vendored engine` and that list. The claim is taken when SOURCE.md has the header, or when the caller
 * says the tool made the folder (`--claim-legacy`). Inside it a refresh does what those versions did: a planned path is
 * replaced, and a script or a file of the agent kit that no entry needs is removed. Outside it nothing is replaced or
 * removed. Undefined when the folder is not known to be the tool's.
 */
function legacyClaim(vendor, requested) {
  let source;
  try {
    source = fs.readFileSync(path.join(vendor, 'SOURCE.md'), 'utf8');
  } catch {
    source = undefined;
  }
  const made = source !== undefined && source.split('\n', 1)[0].replace(/\r$/, '') === '# Vendored engine';
  if (!made && !requested) return undefined;
  const listed = source?.split('\n').find(line => line.startsWith('- Third-party packages')) ?? '';
  const third = [...listed.matchAll(/`((?:@[a-z0-9][\w.~-]*\/)?[a-z0-9][\w.~-]*)`/gi)]
    .map(([, name]) => thirdPartyFolder(name))
    .filter(folder => !PACKAGES.includes(folder) && folder !== 'egret');
  const script = file => /\.m?js$/.test(file);
  const dist = file => PACKAGES.some(name => file.startsWith(name + '/dist/'));
  const thirdParty = file => third.some(folder => file.startsWith(folder + '/'));
  const kit = file => file === 'egret.mjs' || file.startsWith('egret/');
  return {
    wrote: file => FIXED.includes(file) || kit(file) || (dist(file) && script(file)) || thirdParty(file),
    removed: file => kit(file) || ((dist(file) || thirdParty(file)) && script(file))
  };
}

/** The last line of a refusal: what to do about the paths it names. */
function refusalHint(decisions) {
  if (decisions.collisions.length === 0) return '';
  if (decisions.record === 'none')
    return (
      `This folder has neither ${COPY_RECORD} nor a SOURCE.md of this tool, so it is not known to be an engine copy: ` +
      'move these files out of the way, or, if tools/vendor-game.mjs made the folder and its SOURCE.md was removed, ' +
      'run again with --claim-legacy.'
    );
  if (decisions.record === 'legacy')
    return "No earlier version of this tool wrote these paths, so they are the game's: move them out of the way and run again.";
  return "The record of the copy does not list these files, so they are the game's: move them out of the way and run again.";
}

/**
 * Copies the plan into `<game>/vendor` and writes the import map, the Node loader, SOURCE.md and the record of the
 * copy, `vendor/egret-copy.json`. Returns the number of engine files, the import map, the commit, whether the agent kit
 * is in, and `decisions`: what was done to each path, as `planOwned` of tools/lib/owned-files.mjs sorts it.
 *
 * Throws an error with `code` OWNED_MANIFEST_UNREADABLE when the record cannot be read, and OWNED_FILES_REFUSED with
 * `decisions` when a planned path holds a file the tool never wrote or something that is not a regular file; nothing is
 * written then. `options.dryRun` returns the decisions and writes nothing. `options.claimLegacy` claims a folder without
 * a record whose SOURCE.md was removed. `options.agentKit` false leaves the agent kit out. `options.types` true adds
 * declarations and a TypeScript configuration to extend from the game.
 */
export function vendorGame(game, entries, options = {}) {
  const agentKit = options.agentKit ?? true;
  const dryRun = options.dryRun === true;
  const plan = planVendor(entries);
  const vendor = path.join(path.resolve(game), 'vendor');
  let commit = 'unknown';
  try {
    commit = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    /* not a checkout */
  }
  const types = options.types === true;
  const files = copyFiles(plan, entries, commit, agentKit, types);
  const manifest = readOwned(vendor, COPY_RECORD, { tool: TOOL });
  const legacy = manifest === null ? legacyClaim(vendor, options.claimLegacy === true) : undefined;
  const decisions = planOwned(vendor, manifest, files, { legacy });
  const refusal = refusalOf(decisions, refusalHint(decisions));
  if (refusal !== undefined) throw refusal;
  // The packages of a checkout stay at 0.0.0 until a release names a version, so the commit says what the copy is of.
  if (!dryRun)
    applyOwned(vendor, COPY_RECORD, decisions, {
      tool: TOOL,
      source: { commit },
      arguments: { entries: [...entries], agentKit, ...(types ? { types } : {}) }
    });
  return { files: plan.files.size, map: plan.map, commit, agentKit, decisions, dryRun };
}

const NOTES = {
  replaceChanged: 'changed since the tool wrote it',
  keepChanged: "changed since the tool wrote it; no entry needs it, so it is the game's now",
  unfinished: 'left by a run that stopped'
};

/** What the command prints for a result of vendorGame: the plan of a dry run, or what a run did. */
function describeCopy(result, vendor) {
  const d = result.decisions;
  const unfinished = new Set(d.unfinished);
  const list = (heading, files) => (files.length ? [heading, ...files.map(file => '    ' + file)] : []);
  const legacy =
    d.legacy === undefined
      ? []
      : [
          `${vendor} has no record of the copy, and was made by an earlier version of this tool: ` +
            `${d.legacy.claimed} files it could have written are the tool's.`,
          ...list('Left as they are, and not in the record:', d.legacy.untouched)
        ];
  const current = d.unchanged.length + d.adopt.length;
  if (result.dryRun) {
    const line = (action, file, note) => `${action.padEnd(7)} ${file}` + (note ? `  (${note})` : '');
    const changed = new Set(d.replaceChanged);
    const replaced = [...d.replace, ...d.replaceChanged].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const rows = [
      ...d.create.map(file => line('create', file)),
      ...replaced.map(file =>
        line('replace', file, changed.has(file) ? NOTES.replaceChanged : unfinished.has(file) && NOTES.unfinished)
      ),
      ...d.remove.map(file => line('remove', file, unfinished.has(file) && NOTES.unfinished)),
      ...d.keepChanged.map(file => line('keep', file, NOTES.keepChanged))
    ];
    return (
      [
        `Dry run: nothing is written. ${result.files} files from ${result.commit} would go into ${vendor}:`,
        ...rows,
        `${current} files are current and stay as they are.` +
          (d.dropped.length ? ` ${d.dropped.length} entries of the record name files that are gone.` : ''),
        ...legacy
      ].join('\n') + '\n'
    );
  }
  const written = d.create.length + d.replace.length + d.replaceChanged.length;
  return (
    [
      `${result.files} files from ${result.commit} into ${vendor}`,
      `Wrote ${written} files (${d.create.length} new) and removed ${d.remove.length} that no entry needs; ` +
        `${current} were current. The record of the copy is ${path.join(vendor, COPY_RECORD)}.`,
      ...list(
        'These files were replaced though changed since the tool wrote them; a refresh restores the copy:',
        d.replaceChanged
      ),
      ...list(
        "These files were kept because changed since the tool wrote them; no entry needs them, so they are the game's now:",
        d.keepChanged
      ),
      ...list('These files were left by a run that stopped, and were written again or removed:', d.unfinished),
      ...legacy
    ].join('\n') + '\n'
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const flags = ['--types', '--no-agent-kit', '--dry-run', '--claim-legacy'];
  const [game, ...entries] = args.filter(arg => !flags.includes(arg));
  if (!game || entries.length === 0) {
    console.error(
      'Usage: node tools/vendor-game.mjs <game folder> <entry> [<entry> ...] [--types] [--no-agent-kit] [--dry-run] [--claim-legacy]'
    );
    process.exit(2);
  }
  let result;
  try {
    result = vendorGame(game, entries, {
      types: args.includes('--types'),
      agentKit: !args.includes('--no-agent-kit'),
      dryRun: args.includes('--dry-run'),
      claimLegacy: args.includes('--claim-legacy')
    });
  } catch (error) {
    if (!(error instanceof OwnedFilesError)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
  if (result !== undefined) process.stdout.write(describeCopy(result, path.join(game, 'vendor')));
}
