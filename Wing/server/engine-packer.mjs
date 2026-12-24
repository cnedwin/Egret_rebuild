// SPDX-License-Identifier: Apache-2.0
/**
 * Packs the engine a game runs on from a release's packages: `@egret/contracts`, `@egret/runtime` and
 * `@egret/engine` as npm or a GitHub release gives them, each unpacked in `packages/<name>/` as the repository holds it,
 * with the third-party packages they import in `packages/node_modules/` and a `packages/tsconfig.json` that gives the
 * strict mode the repository's packages are built in (esbuild reads it, and reads none inside `node_modules`). It
 * writes what Wing serves for a game, as `tools/pack-single-file.mjs --with studio` writes Wing's own engine from the
 * repository's built packages:
 *
 *   egret2d/egret2d.js, egret2d.mjs, egret2d.d.ts, egret2d.ambient.d.ts, llms.txt
 *   egret3d/egret3d.js, egret3d.mjs, egret3d.d.ts, egret3d.ambient.d.ts, llms.txt
 *
 * Each file holds every entry of the engine a browser game may import. The entries, the way names are taken and the
 * declarations follow the repository's packer, so that a release packed here gives the files that packer gives for
 * the same sources. An entry the engine does not have is left out and named in the report, as is any name Wing's
 * runtime reads that a file does not give: Wing then calls the engine incompatible.
 *
 * Wing runs this in a process of its own (`node engine-packer.mjs <request.json>`): the engine's modules are loaded to
 * read their names, and they stay out of Wing's own process. The bundler is the exactly pinned `esbuild` of Wing.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import module from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The entries one file holds, in the order their names are taken: those of `tools/pack-single-file.mjs`. */
export const SINGLE_FILE_ENTRIES = Object.freeze([
  '@egret/engine/play',
  '@egret/engine',
  '@egret/engine/kit',
  '@egret/engine/web/game',
  '@egret/engine/shader2d'
]);
/** The entries of the file for a 3D game: those of the other, and World3D with its WebGL2 renderer and `play3d`. */
export const SINGLE_FILE_ENTRIES_3D = Object.freeze([
  ...SINGLE_FILE_ENTRIES,
  '@egret/engine/webgl2/world3d',
  '@egret/engine/world3d'
]);
/**
 * The entries `--with studio` adds: every entry of the engine a browser game may import, beyond those of the file.
 * The same list as the repository's packer; a test holds the two equal.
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

/** Those that engines which run in Wing may lack: `background` came with 7.4.0, `skin` and `shader2d` with 7.5.0. */
const LATER_ENTRIES = new Set(['@egret/engine/shader2d', '@egret/engine/web/background', '@egret/engine/web/skin']);
/** The packages the files are made from, as `tools/pack-single-file.mjs` makes them. */
export const PACKED_PACKAGES = Object.freeze(['contracts', 'runtime', 'engine']);

/**
 * The names Wing's runtime (`public/runtime/wing-sdk.mjs`) and its stage read of each file. An engine whose file
 * lacks one of them cannot run Wing's games.
 */
export const WING_ENGINE_EXPORTS = Object.freeze({
  egret2d: Object.freeze([
    'Sprite',
    'browserSaveStorage',
    'createBrowserSemantics',
    'createMemorySaveStorage',
    'createSaveStore',
    'createUiSemantics',
    'play'
  ]),
  egret3d: Object.freeze([
    'AnimationMixer3D',
    'Skeleton3D',
    'Sprite',
    'browserSaveStorage',
    'createBrowserSemantics',
    'createMemorySaveStorage',
    'createSaveStore',
    'createUiSemantics',
    'createWebGL2Renderer3D',
    'loadGltfFromUrl3D',
    'play',
    'play3d',
    'projectToViewport3D'
  ])
});

const refuse = (code, message) => Object.assign(new Error(code + ': ' + message), { code });

/**
 * The compiler settings of the repository's packages that esbuild reads (`tsconfig.base.json`): strict mode, which
 * keeps `"use strict"` in the modules a file holds, and the target. Wing writes them beside a release's packages.
 */
export const PACKAGES_TSCONFIG = Object.freeze({ compilerOptions: Object.freeze({ target: 'ES2022', strict: true }) });

/** The directory of a release's package `@egret/<name>`, or of a third-party package, under `packagesDir`. */
const packageDir = (packagesDir, name) =>
  name.startsWith('@egret/')
    ? path.join(packagesDir, name.slice('@egret/'.length))
    : path.join(packagesDir, 'node_modules', ...name.split('/'));

/**
 * Where each import of the packed packages is, from their manifests: `@egret/engine/play` to its file, and the
 * packages' own `#…` imports. Each file is also given the name it has in the repository (`packages/engine/dist/…`),
 * which the declarations are named by.
 */
export function installedModules(packagesDir) {
  const modules = new Map();
  for (const name of PACKED_PACKAGES) {
    const directory = packageDir(packagesDir, '@egret/' + name);
    const manifestFile = path.join(directory, 'package.json');
    if (!fs.existsSync(manifestFile)) throw refuse('ENGINE_PACK_PACKAGE', '@egret/' + name + ' is not installed');
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    if (manifest.name !== '@egret/' + name) throw refuse('ENGINE_PACK_PACKAGE', manifestFile + ' is ' + manifest.name);
    for (const [table, prefix] of [
      [manifest.exports, manifest.name],
      [manifest.imports, '']
    ])
      for (const [key, value] of Object.entries(table ?? {})) {
        const file = typeof value === 'string' ? value : value?.import;
        if (typeof file !== 'string') continue;
        const resolved = path.resolve(directory, file);
        if (!resolved.startsWith(directory + path.sep)) continue;
        modules.set(prefix === '' ? key : prefix + key.slice(1), resolved);
      }
  }
  return modules;
}

/** A packed package's file under the name it has in the repository, `packages/<name>/…`, with `/` between parts. */
function repositoryName(packagesDir, file) {
  return ['packages', ...path.relative(packagesDir, file).split(path.sep)].join('/');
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
        throw refuse('ENGINE_PACK_NAME', entry + ' has a default export, which the file has no name for.');
      const taken = names.get(name);
      if (taken === undefined) names.set(name, { entry, value: namespace[name] });
      else if (taken.value !== namespace[name])
        throw refuse(
          'ENGINE_PACK_NAME',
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
 * Self-contained declarations for a file (`<base>.d.ts` and `<base>.ambient.d.ts`), as the repository's packer
 * writes them: every declaration the entries reach, each as a module named after its place in the repository.
 */
export function singleFileTypes(entries, base, packagesDir) {
  const dtsModules = new Map();
  for (const [spec, jsFile] of installedModules(packagesDir)) {
    const dtsFile = jsFile.replace(/\.js$/, '.d.ts');
    if (fs.existsSync(dtsFile)) dtsModules.set(spec, path.resolve(dtsFile));
  }
  const scopePrefix = '__egret_types_' + base + '__';
  const moduleId = file => scopePrefix + '/' + repositoryName(packagesDir, file);
  const resolveDts = (fromFile, spec) => {
    if (spec.startsWith('.')) {
      const target = path.resolve(path.dirname(fromFile), spec.replace(/\.js$/, '.d.ts'));
      if (!fs.existsSync(target))
        throw refuse('ENGINE_PACK_TYPES', 'Missing declaration ' + spec + ' from ' + fromFile);
      return target;
    }
    const mapped = dtsModules.get(spec);
    if (!mapped)
      throw refuse('ENGINE_PACK_TYPES', 'No package gives the declarations of ' + spec + ' from ' + fromFile);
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
    if (!file) throw refuse('ENGINE_PACK_TYPES', entry + ' has no declarations.');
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
    ambientBytes: Buffer.from([...visited.values()].join(''), 'utf8')
  };
}

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

/** The third-party packages the packed packages import, each with the version their manifests ask for. */
export function thirdPartyDependencies(packagesDir) {
  const wanted = new Map();
  for (const name of PACKED_PACKAGES) {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(packageDir(packagesDir, '@egret/' + name), 'package.json'), 'utf8')
    );
    for (const [dependency, range] of Object.entries(manifest.dependencies ?? {}))
      if (!dependency.startsWith('@egret/')) wanted.set(dependency, String(range));
  }
  return wanted;
}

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

/**
 * Packs the engine whose packages are in `packagesDir` into `out/egret2d` and `out/egret3d`, which must not exist yet.
 * `version` is the release's; `llms` is the guide to put beside each file. Returns the report: the files with their
 * sizes and digests, the entries the engine lacks and, for each file, the names Wing's runtime reads that it does not
 * give.
 */
export async function packStudioEngine({ packagesDir, out, version, llms, esbuild }) {
  for (const base of ['egret2d', 'egret3d'])
    if (fs.existsSync(path.join(out, base)))
      throw refuse('ENGINE_PACK_OUT', 'The output must not exist yet: ' + path.join(out, base));
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw refuse('ENGINE_PACK_VERSION', 'Not a release: ' + version);
  if (typeof esbuild?.build !== 'function' || typeof esbuild.version !== 'string')
    throw refuse('ENGINE_PACK_BUNDLER', 'esbuild is not installed with Wing.');
  const modules = installedModules(packagesDir);
  resolvePackages(packagesDir);
  const present = entry => fs.existsSync(modules.get(entry) ?? '');
  // Older engines do not declare the entries that came later. If a release does declare one, a missing file still makes
  // that release incomplete.
  const lacks = entry => !present(entry) && (!LATER_ENTRIES.has(entry) || modules.has(entry));
  for (const entry of SINGLE_FILE_ENTRIES_3D)
    if (lacks(entry)) throw refuse('ENGINE_PACK_ENTRY', entry + ' is not in the engine ' + version);
  const studio = STUDIO_ENTRIES.filter(present);
  const missingEntries = STUDIO_ENTRIES.filter(lacks);

  // The banner names each third-party package the files hold, as the repository's packer names robust-predicates.
  const thirdParty = [...thirdPartyDependencies(packagesDir).keys()].sort().map(name => {
    const manifest = JSON.parse(fs.readFileSync(path.join(packageDir(packagesDir, name), 'package.json'), 'utf8'));
    return { name, version: String(manifest.version), license: String(manifest.license || '') };
  });
  const bannerOf = what =>
    '/*! Egret engine ' +
    version +
    ', ' +
    what +
    ' in one file. https://github.com/cnedwin/Egret_rebuild | Apache-2.0.' +
    (thirdParty.length
      ? ' Includes ' +
        thirdParty
          .map(item => item.name + ' ' + item.version + (item.license ? ' (' + item.license + ')' : ''))
          .join(', ') +
        '.'
      : '') +
    ' */';
  // An import of the packed packages is found from their manifests, as Node finds it; anything else the usual way,
  // from `packages/node_modules`.
  const resolve = {
    name: 'egret-installed',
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
        if (file === undefined) throw refuse('ENGINE_PACK_IMPORT', 'No package of the engine gives ' + wanted.path);
        return { path: file };
      });
    }
  };
  const engineDir = packageDir(packagesDir, '@egret/engine');
  const report = { version, bundler: 'esbuild ' + esbuild.version, missingEntries, missingExports: {}, files: {} };
  const written = [];
  for (const [base, entries, what, works] of [
    ['egret2d', [...new Set([...SINGLE_FILE_ENTRIES.filter(present), ...studio])], 'the 2D engine', 'play'],
    [
      'egret3d',
      [...new Set([...SINGLE_FILE_ENTRIES_3D.filter(present), ...studio])],
      'the 2D and the 3D engine',
      'play3d'
    ]
  ]) {
    const namespaces = [];
    for (const entry of entries) namespaces.push([entry, await import(pathToFileURL(modules.get(entry)).href)]);
    const names = singleFileNames(namespaces);
    const source = singleFileSource(names);
    const translator = entries.includes('@egret/engine/shader2d')
      ? await shaderCompilerPart(esbuild, modules, resolve)
      : null;
    const declarations = singleFileTypes(entries, base, packagesDir);
    const banner = bannerOf(what);
    const files = [
      [declarations.entryFile, declarations.entryBytes],
      [declarations.ambientFile, declarations.ambientBytes]
    ];
    for (const [file, format] of [
      [base + '.js', { format: 'iife', globalName: 'Egret' }],
      [base + '.mjs', { format: 'esm' }]
    ]) {
      const result = await esbuild.build({
        stdin: { contents: source, resolveDir: engineDir, sourcefile: 'single-file.js' },
        bundle: true,
        minify: true,
        write: false,
        target: 'es2022',
        platform: 'browser',
        legalComments: 'none',
        banner: { js: banner + (translator ? '\n' + translator.text : '') },
        logLevel: 'silent',
        plugins: translator ? [translator.plugin, resolve] : [resolve],
        ...format
      });
      if (result.outputFiles.length !== 1) throw refuse('ENGINE_PACK_SPLIT', file + ' came out as more than one file.');
      files.push([file, Buffer.from(result.outputFiles[0].contents)]);
    }
    written.push({ base, names, works, files });
  }
  fs.mkdirSync(out, { recursive: true });
  const guide = llms && fs.existsSync(llms) ? fs.readFileSync(llms) : null;
  for (const { base, files } of written) {
    fs.mkdirSync(path.join(out, base), { recursive: true });
    if (guide) files.push(['llms.txt', guide]);
    for (const [file, bytes] of files) {
      fs.writeFileSync(path.join(out, base, file), bytes);
      report.files[base + '/' + file] = { bytes: bytes.length, sha256: sha256(bytes) };
    }
  }

  // Every file is loaded here before it is called made: each must give the names it was made from and its `play`,
  // and the names Wing's runtime reads are looked for.
  for (const { base, names, works } of written) {
    const scope = new Function(fs.readFileSync(path.join(out, base, base + '.js'), 'utf8') + '\nreturn Egret;')();
    const module = await import(pathToFileURL(path.join(out, base, base + '.mjs')).href);
    const wanted = [...names.keys()];
    for (const [label, given] of [
      [base + '.js', scope],
      [base + '.mjs', module]
    ]) {
      const got = Object.keys(given).sort();
      if (got.length !== wanted.length || got.some((name, index) => name !== wanted[index]))
        throw refuse('ENGINE_PACK_CHECK', label + ' does not give the names it was made from.');
      if (typeof given[works] !== 'function') throw refuse('ENGINE_PACK_CHECK', label + ' has no ' + works + '.');
    }
    report.missingExports[base] = WING_ENGINE_EXPORTS[base].filter(name => !names.has(name));
    report[base] = { names: names.size };
  }
  report.thirdParty = thirdParty;
  return report;
}

/**
 * Node finds a package's bare name in a `node_modules`, and the release's packages are in `packages/`: their names
 * are given to Node as the manifests give them, so that their modules load here as they load in a game.
 */
const resolving = new Set();
function resolvePackages(packagesDir) {
  if (resolving.has(path.resolve(packagesDir))) return;
  if (typeof module.registerHooks !== 'function')
    throw refuse('ENGINE_PACK_NODE', 'This Node has no module.registerHooks (Node 22.15 or later has it).');
  resolving.add(path.resolve(packagesDir));
  const modules = installedModules(packagesDir);
  module.registerHooks({
    resolve(specifier, context, nextResolve) {
      const file = specifier.startsWith('@egret/') ? modules.get(specifier) : undefined;
      return file ? { url: pathToFileURL(file).href, shortCircuit: true } : nextResolve(specifier, context);
    }
  });
}

/** Run as a process of its own: `node engine-packer.mjs <request.json>`, which names packagesDir, out, version, llms. */
async function main(requestFile) {
  const request = JSON.parse(fs.readFileSync(requestFile, 'utf8'));
  let esbuild;
  try {
    esbuild = await import('esbuild');
    esbuild = esbuild.default ?? esbuild;
  } catch (error) {
    throw refuse('ENGINE_PACK_BUNDLER', 'esbuild is not installed with Wing: ' + (error?.message || error));
  }
  try {
    const report = await packStudioEngine({ ...request, esbuild });
    fs.writeFileSync(request.report, JSON.stringify(report, null, 2) + '\n');
  } finally {
    try {
      await esbuild.stop?.();
    } catch {}
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv[2]).then(
    () => process.exit(0),
    error => {
      process.stderr.write(String(error?.message ?? error).slice(0, 2000) + '\n');
      process.exit(1);
    }
  );
