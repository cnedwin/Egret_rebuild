// SPDX-License-Identifier: Apache-2.0
// Usage: node tools/pack-single-file.mjs --esbuild <installed esbuild module> --out <new directory> [--version <version>] [--with camera,display,tilemap,...|studio] [--source-commit <sha>]
// Writes the engine as one file, and report.json saying what is in each file and how large it is, with llms.txt and the
// licences beside them:
//   egret2d.js    for <script src>; everything is on the global `Egret`, so a game is `Egret.play({ ... })`
//   egret2d.mjs   the same engine as a module, for `import { play } from './egret2d.mjs'`
//   egret3d.js    the same with World3D and `play3d` as well, for a 3D game; a page loads one of the two
//   egret3d.mjs
// Each holds the entries named in SINGLE_FILE_ENTRIES, or SINGLE_FILE_ENTRIES_3D, and everything those load, the
// WebGL2 and the WebGPU host included, so a page needs no import map and no other file. The bundler is not a
// dependency of the repository: the person packing names an installed copy, as the browser checks name an installed
// Playwright. Build first.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fingerprintFile } from './lib/file-identity.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
/** The entries one file holds, in the order their names are taken. */
export const SINGLE_FILE_ENTRIES = Object.freeze([
  '@egret/engine/play',
  '@egret/engine',
  '@egret/engine/kit',
  '@egret/engine/web/game',
  // Custom 2D shaders, and Egret 5's CustomFilter for the games Egret Migrate converts.
  '@egret/engine/shader2d'
]);
/** The entries of the file for a 3D game: those of the other, and World3D with its WebGL2 renderer and `play3d`. */
export const SINGLE_FILE_ENTRIES_3D = Object.freeze([
  ...SINGLE_FILE_ENTRIES,
  '@egret/engine/webgl2/world3d',
  '@egret/engine/world3d'
]);
/**
 * The shared Wing preset. Add display separately for an opt-in 7.6 build.
 * The WebGPU entries, the WeChat text field and the UI testing kit stay out.
 */
export const STUDIO_ENTRIES = Object.freeze([
  '@egret/engine/animation',
  '@egret/engine/audio',
  '@egret/engine/bitmapfont',
  '@egret/engine/camera',
  '@egret/engine/input',
  '@egret/engine/input/gamepad',
  '@egret/engine/input/hover',
  '@egret/engine/layout',
  '@egret/engine/paragraph',
  '@egret/engine/particles',
  '@egret/engine/physics2d',
  '@egret/engine/resources',
  '@egret/engine/shader2d',
  '@egret/engine/text',
  '@egret/engine/tilemap',
  '@egret/engine/ui',
  '@egret/engine/ui/editing',
  '@egret/engine/ui/semantics',
  '@egret/engine/ui/view',
  '@egret/engine/ui/view-session',
  '@egret/engine/video',
  '@egret/engine/web/audio',
  '@egret/engine/web/background',
  '@egret/engine/web/editing',
  '@egret/engine/web/gamepad',
  '@egret/engine/web/gestures',
  '@egret/engine/web/hover',
  '@egret/engine/web/image',
  '@egret/engine/web/input',
  '@egret/engine/web/keyboard',
  '@egret/engine/web/kit',
  '@egret/engine/web/loop',
  '@egret/engine/web/paragraph',
  '@egret/engine/web/pointer',
  '@egret/engine/web/resources',
  '@egret/engine/web/screen',
  '@egret/engine/web/semantics',
  '@egret/engine/web/skin',
  '@egret/engine/web/text',
  '@egret/engine/web/text-input',
  '@egret/engine/web/video',
  '@egret/engine/web/view',
  '@egret/engine/webgl2'
]);
/** The packages whose entries and private imports the files are made from. */
const PACKAGES = Object.freeze(['contracts', 'runtime', 'engine']);
const refuse = (code, message) => Object.assign(new Error(code + ': ' + message), { code });

/**
 * The translator of custom 2D shaders as a part of its own at the head of a file, between two comments, which the engine
 * calls when a game first makes a shader. A game whose shaders were translated when it was built needs none of it:
 * Wing's exports take the part out (`Wing/server/shader-compiler-part.mjs`). Null for an engine without such shaders.
 */
async function shaderCompilerPart(esbuild, modules, resolve) {
  const entry = modules.get('@egret/engine/shader2d');
  if (!entry) return null;
  const web = path.dirname(entry),
    parts = [
      path.join(web, 'shader2d', 'shaderCompiler.js'),
      path.join(web, '..', 'rendering', 'shader2d', 'shaderMsl2D.js'),
      path.join(web, '..', 'rendering', 'shader2d', 'shaderDiagnosticText2D.js')
    ];
  if (!parts.every(file => fs.existsSync(file))) return null;
  const made = await esbuild.build({
    stdin: {
      contents: parts.map(file => `export * from ${JSON.stringify(file.split(path.sep).join('/'))};`).join('\n'),
      resolveDir: web,
      sourcefile: 'shader-compiler.js'
    },
    bundle: true,
    minify: true,
    write: false,
    target: 'es2022',
    platform: 'browser',
    legalComments: 'none',
    logLevel: 'silent',
    plugins: [resolve],
    format: 'iife',
    globalName: 'made'
  });
  return {
    text:
      '/*egret:shader2d-compiler{*/function egretShader2DCompiler(){' +
      made.outputFiles[0].text.trim() +
      'return egretShader2DCompiler=()=>made,made}/*}egret:shader2d-compiler*/',
    plugin: {
      name: 'egret-shader-compiler',
      setup(build) {
        build.onResolve({ filter: /shader(?:Compiler|Msl2D|DiagnosticText2D)\.js$/ }, wanted =>
          wanted.kind === 'dynamic-import' && parts.includes(path.resolve(wanted.resolveDir, wanted.path))
            ? { path: 'shader-compiler', namespace: 'egret-shader-compiler' }
            : undefined
        );
        build.onLoad({ filter: /.*/, namespace: 'egret-shader-compiler' }, () => ({
          contents: 'module.exports = egretShader2DCompiler();',
          loader: 'js'
        }));
      }
    }
  };
}

/** Where each import of a package of the workspace is, from the manifests: `@egret/engine/play` to its built file. */
export function workspaceModules(from = root) {
  const modules = new Map();
  for (const name of PACKAGES) {
    const directory = path.join(from, 'packages', name),
      manifest = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
    for (const [table, prefix] of [
      [manifest.exports, manifest.name],
      [manifest.imports, '']
    ])
      for (const [key, value] of Object.entries(table ?? {})) {
        const file = typeof value === 'string' ? value : value?.import;
        if (typeof file !== 'string') continue;
        modules.set(prefix === '' ? key : prefix + key.slice(1), path.join(directory, file));
      }
  }
  return modules;
}

/**
 * The names of the file and the entry each comes from. A name two entries give must be the same thing in both; two
 * different things under one name is refused, because the file could hold only one of them.
 */
export function singleFileNames(namespaces) {
  const names = new Map();
  for (const [entry, namespace] of namespaces)
    for (const name of Object.keys(namespace)) {
      if (name === 'default')
        throw refuse('SINGLE_FILE_NAME', entry + ' has a default export, which the file has no name for.');
      const taken = names.get(name);
      if (taken === undefined) names.set(name, { entry, value: namespace[name] });
      else if (taken.value !== namespace[name])
        throw refuse(
          'SINGLE_FILE_NAME',
          '`' + name + '` is one thing in ' + taken.entry + ' and another in ' + entry + '.'
        );
    }
  return new Map([...names].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([name, { entry }]) => [name, entry]));
}

/** The module the bundler starts from: every name, taken from the entry that gives it. */
export function singleFileSource(names) {
  const byEntry = new Map();
  for (const [name, entry] of names) byEntry.set(entry, [...(byEntry.get(entry) ?? []), name]);
  return [...byEntry].map(([entry, list]) => 'export { ' + list.join(', ') + " } from '" + entry + "';\n").join('');
}

function stripCommentsForExports(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
}

/**
 * Builds self-contained TypeScript declarations (`<base>.d.ts` + `<base>.ambient.d.ts`) for a standalone bundle
 * so external TypeScript consumers need no `@egret/engine` installation.
 */
export function singleFileTypes(entries, base, from = root) {
  const jsModules = workspaceModules(from);
  const dtsModules = new Map();
  for (const [spec, jsFile] of jsModules) {
    const dtsFile = jsFile.replace(/\.js$/, '.d.ts');
    if (fs.existsSync(dtsFile)) dtsModules.set(spec, path.resolve(dtsFile));
  }
  const scopePrefix = '__egret_types_' + base + '__';
  const moduleId = file => scopePrefix + '/' + path.relative(from, file).split(path.sep).join('/');
  const resolveDts = (fromFile, spec) => {
    if (spec.startsWith('.')) {
      const target = path.resolve(path.dirname(fromFile), spec.replace(/\.js$/, '.d.ts'));
      if (!fs.existsSync(target))
        throw refuse('SINGLE_FILE_TYPES', 'Missing declaration ' + spec + ' from ' + fromFile);
      return target;
    }
    const mapped = dtsModules.get(spec);
    if (!mapped) throw refuse('SINGLE_FILE_TYPES', 'No workspace declaration gives ' + spec + ' from ' + fromFile);
    return mapped;
  };
  const visited = new Map();
  function walk(file) {
    if (visited.has(file)) return;
    visited.set(file, '');
    const raw = fs
      .readFileSync(file, 'utf8')
      .replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n')
      .replace(/^(\s*)declare\s+/gm, '$1')
      .replace(/^(\s*export\s+)declare\s+/gm, '$1');
    const rewritten = raw
      .replace(/((?:\bfrom|\bimport)\s*['"])([^'"]+)(['"])/g, (_, pre, spec, post) => {
        const target = resolveDts(file, spec);
        walk(target);
        return pre + moduleId(target) + post;
      })
      .replace(/(\bimport\s*\(\s*['"])([^'"]+)(['"]\s*\))/g, (_, pre, spec, post) => {
        const target = resolveDts(file, spec);
        walk(target);
        return pre + moduleId(target) + post;
      });
    visited.set(file, "declare module '" + moduleId(file) + "' {\n" + rewritten.trimEnd() + '\n}\n');
  }
  function exportedNames(file, memo) {
    if (memo.has(file)) return memo.get(file);
    const found = new Set();
    memo.set(file, found);
    const clean = stripCommentsForExports(fs.readFileSync(file, 'utf8'));
    for (const m of clean.matchAll(/\bexport\s+(?:type\s+)?\{([^}]*)\}/g)) {
      for (const part of m[1].split(',')) {
        const token = part.trim().replace(/^type\s+/, '');
        if (!token) continue;
        const alias = /\bas\s+([A-Za-z_$][\w$]*)$/.exec(token);
        found.add(alias ? alias[1] : token);
      }
    }
    for (const m of clean.matchAll(
      /\bexport\s+(?:declare\s+)?(?:const|let|var|function|class|interface|type|enum|namespace)\s+([A-Za-z_$][\w$]*)/g
    )) {
      found.add(m[1]);
    }
    for (const m of clean.matchAll(/\bexport\s+\*\s+from\s+['"]([^'"]+)['"]/g)) {
      for (const name of exportedNames(resolveDts(file, m[1]), memo)) found.add(name);
    }
    for (const m of clean.matchAll(/\bexport\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+['"]([^'"]+)['"]/g)) {
      found.add(m[1]);
    }
    return found;
  }
  for (const entry of entries) {
    const file = dtsModules.get(entry);
    if (!file) throw refuse('SINGLE_FILE_NOT_BUILT', entry + ' declarations are not built. Run the build first.');
    walk(file);
  }
  const memo = new Map(),
    claimed = new Set(),
    reexports = [];
  for (const entry of entries) {
    const file = dtsModules.get(entry);
    const own = [...exportedNames(file, memo)].filter(name => !claimed.has(name)).sort();
    for (const name of own) claimed.add(name);
    if (own.length) reexports.push('export { ' + own.join(', ') + " } from '" + moduleId(file) + "';");
  }
  const ambientFile = base + '.ambient.d.ts',
    entryFile = base + '.d.ts';
  return {
    entryFile,
    entryBytes: Buffer.from(['/// <reference path="./' + ambientFile + '" />', ...reexports].join('\n') + '\n', 'utf8'),
    ambientFile,
    ambientBytes: Buffer.from([...visited.values()].join(''), 'utf8'),
    exportedNames: [...claimed].sort()
  };
}

/** Keep the complete reference offline. The browser ZIP and all three registry packages share its pinned links. */
export function singleFileGuide(from = root, sourceCommit) {
  if (fs.existsSync(path.join(from, '.git'))) {
    const head = execFileSync('git', ['rev-parse', '--verify', 'HEAD^{commit}'], {
      cwd: from,
      encoding: 'utf8'
    }).trim();
    if (sourceCommit !== undefined && sourceCommit !== head)
      throw refuse('SINGLE_FILE_GUIDE', 'The guide source commit must match the checkout.');
    sourceCommit = head;
  }
  if (!/^[0-9a-f]{40}$/.test(sourceCommit))
    throw refuse('SINGLE_FILE_GUIDE', 'Outside a Git checkout, supply --source-commit with the full source SHA.');

  const repo = 'https://github.com/cnedwin/Egret_rebuild/blob/';
  const base = repo + sourceCommit + '/';
  fingerprintFile(from, 'llms.txt');
  const page = fs.readFileSync(path.join(from, 'llms.txt'), 'utf8');
  const pinned = page.replaceAll(repo + 'main/', base).replace(/\]\(([^)\n]+)\)/g, (link, target) => {
    if (/^https?:\/\/|^#/.test(target)) return link;
    // A URL can resolve a misspelling or an escape differently from this filesystem. Check every component.
    const file = decodeURIComponent(target.split('#', 1)[0]);
    fingerprintFile(from, file);
    return '](' + base + target + ')';
  });
  return { sourceCommit, bytes: Buffer.from(pinned) };
}

/** The sizes of a file: as written, and as a server sends it. */
export function fileSizes(bytes) {
  return {
    bytes: bytes.length,
    gzip: zlib.gzipSync(bytes, { level: 9 }).length,
    brotli: zlib.brotliCompressSync(bytes).length,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex')
  };
}

const GROUPS = Object.freeze([
  ['WebGPU host', /\/web\/(WebGPU|webgpu)/],
  ['WebGL2 host', /\/web\/(WebGL2|webgl2)/],
  ['Sentences of errors', /\/errorHelp/],
  ['Text', /\/text\/|[Tt]ext[A-Z]|BrowserText/],
  ['Play', /\/web\/(BrowserPlay|play)/],
  ['Sound', /[Aa]udio/],
  ['Preparing a frame', /\/rendering\/|sharedFrame|SharedFrame/],
  ['Runtime', /\/runtime\//],
  ['Third party', /node_modules/]
]);
/** Which part of the engine a module belongs to, for the table of the report. */
export function groupOf(file) {
  const normal = file.split(path.sep).join('/');
  for (const [name, pattern] of GROUPS) if (pattern.test(normal)) return name;
  return 'Engine';
}

/** Extra public entries selected by a comma-separated --with argument. */
export function singleFileExtras(selection) {
  const optional = new Map([
    ['background', ['@egret/engine/web/background']],
    ['bitmapfont', ['@egret/engine/bitmapfont']],
    ['text-input', ['@egret/engine/web/text-input']],
    ['particles', ['@egret/engine/particles']],
    ['display', ['@egret/engine/display']],
    ['camera', ['@egret/engine/camera']],
    ['tilemap', ['@egret/engine/tilemap']],
    ['physics2d', ['@egret/engine/physics2d']],
    ['gestures', ['@egret/engine/web/gestures']],
    ['semantics', ['@egret/engine/ui/semantics', '@egret/engine/web/semantics']],
    ['skin', ['@egret/engine/web/skin']],
    [
      'migrate-full',
      [
        '@egret/engine/bitmapfont',
        '@egret/engine/web/text-input',
        '@egret/engine/particles',
        '@egret/engine/web/gestures',
        '@egret/engine/ui/semantics',
        '@egret/engine/web/semantics'
      ]
    ],
    // Keep Wing's preset stable. Standalone builds can select studio,display together.
    ['studio', STUDIO_ENTRIES]
  ]);
  const selected = selection === undefined ? [] : selection.split(',');
  if (new Set(selected).size !== selected.length || selected.some(name => !optional.has(name)))
    throw new TypeError(
      '--with accepts a comma-separated selection of background, bitmapfont, text-input, particles, display, camera, tilemap, physics2d, gestures, semantics, skin, migrate-full, or studio.'
    );
  return [...new Set(selected.flatMap(name => optional.get(name)))];
}

async function main(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    if (
      !['--esbuild', '--out', '--version', '--with', '--source-commit'].includes(args[i]) ||
      args[i + 1] === undefined
    )
      throw new TypeError(
        'Usage: node tools/pack-single-file.mjs --esbuild <installed esbuild module> --out <new directory> [--version <version>] [--with bitmapfont,text-input] [--source-commit <sha>]'
      );
    options[args[i].slice(2)] = args[i + 1];
  }
  if (!options.esbuild || !options.out) throw new TypeError('--esbuild and --out are required');
  const extraEntries = singleFileExtras(options.with);
  const out = path.resolve(options.out);
  if (fs.existsSync(out)) throw refuse('SINGLE_FILE_OUT', 'The output directory must not exist yet: ' + out);
  const version = options.version ?? '0.0.0';
  if (!/^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/.test(version))
    throw refuse('SINGLE_FILE_VERSION', 'Not a version: ' + version);
  const require = createRequire(import.meta.url),
    esbuild = require(path.resolve(options.esbuild));
  if (typeof esbuild?.build !== 'function' || typeof esbuild.version !== 'string')
    throw refuse('SINGLE_FILE_BUNDLER', 'Not an esbuild module: ' + options.esbuild);

  const modules = workspaceModules();
  for (const entry of [...SINGLE_FILE_ENTRIES_3D, ...extraEntries])
    if (!fs.existsSync(modules.get(entry) ?? ''))
      throw refuse('SINGLE_FILE_NOT_BUILT', entry + ' is not built. Run the build first.');
  // The manifest of the third-party package is beside its entry; its own exports do not name it.
  const thirdParty = createRequire(path.join(root, 'packages', 'engine', 'package.json'));
  let beside = path.dirname(thirdParty.resolve('robust-predicates'));
  while (!fs.existsSync(path.join(beside, 'package.json'))) beside = path.dirname(beside);
  const predicates = JSON.parse(fs.readFileSync(path.join(beside, 'package.json'), 'utf8'));
  const bannerOf = what =>
    '/*! Egret engine ' +
    version +
    ', ' +
    what +
    ' in one file. https://github.com/cnedwin/Egret_rebuild | Apache-2.0. Includes robust-predicates ' +
    predicates.version +
    ' (Unlicense). */';
  // An import of the workspace is found from the manifests, as Node finds it; anything else is found the usual way.
  const resolve = {
    name: 'egret-workspace',
    setup(build) {
      // A private module can be reached by both a # alias and a relative import. If one goes through
      // esbuild's default resolver, scan order decides whether tsconfig adds a strict-mode directive.
      const privateFiles = new Set();
      for (const [name, file] of modules) if (name.startsWith('#')) privateFiles.add(file);
      build.onResolve({ filter: /^\.\.?\//, namespace: 'file' }, wanted => {
        const file = path.resolve(wanted.resolveDir, wanted.path);
        if (privateFiles.has(file)) return { path: file };
      });
      build.onResolve({ filter: /^(@egret\/|#)/ }, wanted => {
        const file = modules.get(wanted.path);
        if (file === undefined) throw refuse('SINGLE_FILE_IMPORT', 'No package of the workspace gives ' + wanted.path);
        return { path: file };
      });
    }
  };
  const report = { version, bundler: 'esbuild ' + esbuild.version, sets: {}, files: {}, types: {} };
  const guide = singleFileGuide(root, options['source-commit']);
  report.guide = { sourceCommit: guide.sourceCommit, ...fileSizes(guide.bytes) };
  const files = [['llms.txt', guide.bytes]],
    made = [];
  for (const [base, entries, what, works] of [
    ['egret2d', [...new Set([...SINGLE_FILE_ENTRIES, ...extraEntries])], 'the 2D engine', 'play'],
    ['egret3d', [...new Set([...SINGLE_FILE_ENTRIES_3D, ...extraEntries])], 'the 2D and the 3D engine', 'play3d']
  ]) {
    const namespaces = [];
    for (const entry of entries) namespaces.push([entry, await import(pathToFileURL(modules.get(entry)).href)]);
    const translator = entries.includes('@egret/engine/shader2d')
      ? await shaderCompilerPart(esbuild, modules, resolve)
      : null;
    const names = singleFileNames(namespaces),
      source = singleFileSource(names),
      declarations = singleFileTypes(entries, base),
      banner = bannerOf(what);
    report.sets[base] = { entries: [...entries], names: [...names.keys()] };
    files.push(
      [declarations.entryFile, declarations.entryBytes],
      [declarations.ambientFile, declarations.ambientBytes]
    );
    report.types[declarations.entryFile] = fileSizes(declarations.entryBytes);
    report.types[declarations.ambientFile] = fileSizes(declarations.ambientBytes);
    made.push([base, names, works]);
    for (const [file, format] of [
      [base + '.js', { format: 'iife', globalName: 'Egret' }],
      [base + '.mjs', { format: 'esm' }]
    ]) {
      const result = await esbuild.build({
        stdin: { contents: source, resolveDir: path.join(root, 'packages', 'engine'), sourcefile: 'single-file.js' },
        bundle: true,
        minify: true,
        write: false,
        target: 'es2022',
        platform: 'browser',
        legalComments: 'none',
        banner: { js: banner + (translator ? '\n' + translator.text : '') },
        metafile: true,
        logLevel: 'silent',
        plugins: translator ? [translator.plugin, resolve] : [resolve],
        ...format
      });
      if (result.outputFiles.length !== 1) throw refuse('SINGLE_FILE_SPLIT', file + ' came out as more than one file.');
      const bytes = Buffer.from(result.outputFiles[0].contents);
      files.push([file, bytes]);
      const groups = {};
      let count = 0;
      for (const [input, { bytesInOutput }] of Object.entries(Object.values(result.metafile.outputs)[0].inputs)) {
        if (bytesInOutput === 0) continue;
        count++;
        const group = groupOf(path.resolve(root, 'packages', 'engine', input));
        groups[group] = (groups[group] ?? 0) + bytesInOutput;
      }
      report.files[file] = {
        ...fileSizes(bytes),
        modules: count,
        parts: Object.fromEntries(Object.entries(groups).sort(([, a], [, b]) => b - a))
      };
    }
  }
  fs.mkdirSync(out, { recursive: true });
  for (const [file, bytes] of files) fs.writeFileSync(path.join(out, file), bytes);

  // Every file is loaded here before it is called written: each must give every name of its set, and work.
  for (const [base, names, works] of made) {
    const scope = new Function(fs.readFileSync(path.join(out, base + '.js'), 'utf8') + '\nreturn Egret;')();
    const module = await import(pathToFileURL(path.join(out, base + '.mjs')).href);
    for (const [label, given] of [
      [base + '.js', scope],
      [base + '.mjs', module]
    ]) {
      const got = Object.keys(given).sort(),
        wanted = report.sets[base].names;
      if (got.length !== names.size || got.some((name, index) => name !== wanted[index]))
        throw refuse('SINGLE_FILE_CHECK', label + ' does not give the names it was made from.');
      if (typeof given[works] !== 'function' || !(given.synthesizeSfx(given.SFX_PRESETS.coin) instanceof Float32Array))
        throw refuse('SINGLE_FILE_CHECK', label + ' does not work when loaded.');
    }
  }
  // What a release hands over with the files: the page an agent reads, and the licences of what is in them.
  const handed = [
    ['LICENSE', 'LICENSE'],
    ['NOTICE', 'NOTICE'],
    ['third-party/robust-predicates-' + predicates.version + '.LICENSE', 'robust-predicates.LICENSE']
  ];
  for (const [from, to] of handed) fs.copyFileSync(path.join(root, from), path.join(out, to));
  report.alongside = ['llms.txt', ...handed.map(([, to]) => to)];
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  const kib = bytes => (bytes / 1024).toFixed(1) + ' KiB';
  for (const [file, sizes] of Object.entries(report.files))
    console.log(file + ': ' + kib(sizes.bytes) + ', gzip ' + kib(sizes.gzip) + ', brotli ' + kib(sizes.brotli));
  for (const [base, names] of made) console.log(base + ': ' + names.size + ' names');
  console.log('in ' + out);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message ?? error);
    process.exit(1);
  });
