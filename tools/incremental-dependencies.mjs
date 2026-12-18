// SPDX-License-Identifier: Apache-2.0
// Dependency selection computed from the repository at run time. The source side is the import graph of the packages'
// TypeScript sources: relative imports, and @egret/* and #imports specifiers mapped through each package.json to the
// source of the file they name. The test side is what each test file reaches through the specifiers and paths written
// as strings in it and in the first-party files it reaches. A test whose use of the packages cannot be seen this way is
// shared: it is selected for every package change. Local feedback only; the push hook and protected CI run every test.
import fs from 'node:fs';
import path from 'node:path';

const posix = path.posix;
// The files whose text is followed on the test side.
const READ = /\.(?:[cm]?js|[cm]?ts|json)$/;
// The files whose text is code, in which the reasons for sharing a test are looked for.
const CODE = /\.(?:[cm]?js|[cm]?ts)$/;
// A string literal on one line.
const STRING = /(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g;
// A path from the repository's root, ending in a module or data file.
const ROOTED = /^(?:[\w.@-]+\/)+[\w.@-]+\.(?:[cm]?js|[cm]?ts|json)$/;
const SPECIFIER = /^@egret\/[\w.-]+(?:\/[\w./-]+)?$/;
// A folder of the packages written as a string, to be completed at run time: `packages`, `packages/engine/dist/`.
const PACKAGE_FOLDER = /^(?:\.{1,2}\/)*(?:[\w.@-]+\/)*packages(?:\/[\w-]+){0,2}\/?$/;
const SUBPROCESS = 'runs Node in a subprocess or worker';
// The reasons a test is shared, as they read in the text of a file it runs.
const SHARED = [
  [
    'installs loader hooks',
    text =>
      (/\b(?:register|registerHooks)\s*\(/.test(text) && /['"](?:node:)?module['"]/.test(text)) ||
      /['"`]--(?:experimental-loader|loader|import)\b/.test(text)
  ],
  [
    'imports with a computed specifier',
    text =>
      /(?<![.\w$])import\s*\(\s*(?!(['"])[^'"\n]*\1\s*[,)]|`[^`$]*`\s*[,)])/.test(text) ||
      (/\bcreateRequire\b/.test(text) && /(?<![.\w$])require\s*\(\s*(?!(['"])[^'"\n]*\1\s*\))/.test(text))
  ],
  ['reads the packages through a computed path', text => /packages\/(?:[\w-]+\/)*\$\{/.test(text)],
  [
    SUBPROCESS,
    text =>
      /\bnew\s+Worker\s*\(/.test(text) ||
      (/['"](?:node:)?child_process['"]/.test(text) && /\bprocess\.execPath\b|['"`]node['"`]|\bfork\s*\(/.test(text))
  ]
];

/** Reads a JSON file that may hold comments, as tsconfig files may. */
function readJson(root, file) {
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  try {
    return JSON.parse(text);
  } catch {
    return JSON.parse(text.replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, string) => string ?? ''));
  }
}

/** Every package: its name, folder, export and import maps, and the source folder each tsconfig builds into its output. */
export function packageLayout(root) {
  const packages = [];
  if (!fs.existsSync(path.join(root, 'packages'))) return packages;
  for (const dir of fs.readdirSync(path.join(root, 'packages')).sort()) {
    const folder = 'packages/' + dir;
    if (!fs.existsSync(path.join(root, folder, 'package.json'))) continue;
    const manifest = readJson(root, folder + '/package.json');
    const builds = [];
    for (const name of fs.readdirSync(path.join(root, folder)).sort())
      if (/^tsconfig(?:\.[\w-]+)?\.json$/.test(name)) {
        const options = readJson(root, folder + '/' + name).compilerOptions ?? {};
        if (typeof options.rootDir === 'string' && typeof options.outDir === 'string')
          builds.push({ source: posix.join(folder, options.rootDir), output: posix.join(folder, options.outDir) });
      }
    packages.push({
      name: manifest.name,
      folder,
      exports: manifest.exports ?? {},
      imports: manifest.imports ?? {},
      builds
    });
  }
  return packages;
}

function walk(root, dir, found) {
  if (!fs.existsSync(path.join(root, dir))) return;
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const file = dir + '/' + entry.name;
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') walk(root, file, found);
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) found.add(file);
  }
}

// The module specifiers of a source: static imports and re-exports, side-effect imports and literal dynamic imports.
// Lines that are comments are left out, so a usage example in a comment is not an edge.
function moduleSpecifiers(text) {
  const code = text.replace(/^\s*\/\/[^\n]*/gm, '').replace(/^\s*\/\*[\s\S]*?\*\//gm, '');
  const found = [];
  for (const pattern of [
    /^\s*(?:import|export)\s+(?:[\w$*{},\s]|\bas\b)*?\bfrom\s*(['"])([^'"\n]+)\1/gm,
    /^\s*import\s*(['"])([^'"\n]+)\1/gm,
    /\bimport\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g
  ])
    for (const match of code.matchAll(pattern)) found.push(match[2]);
  return found;
}

/** The source graph of the packages, and the maps between sources, outputs and specifiers. */
export function sourceGraph(root, layout = packageLayout(root)) {
  const sources = new Set();
  for (const item of layout) for (const build of item.builds) walk(root, build.source, sources);
  const builds = layout
    .flatMap(item => item.builds.map(build => ({ ...build, item })))
    .sort((a, b) => b.output.length - a.output.length || b.source.length - a.source.length);
  // Whether a path is a TypeScript source of a package build, whether or not it is still there.
  const isSource = file =>
    file.endsWith('.ts') && !file.endsWith('.d.ts') && builds.some(build => file.startsWith(build.source + '/'));
  // The source of an output or source path, or null when it names no current source.
  function sourceOf(file) {
    for (const build of builds) {
      if (file.startsWith(build.source + '/') && sources.has(file)) return file;
      if (!file.startsWith(build.output + '/')) continue;
      const rest = file.slice(build.output.length + 1).replace(/\.(?:d\.ts\.map|js\.map|d\.ts|js)$/, '');
      const source = build.source + '/' + rest + '.ts';
      if (sources.has(source)) return source;
    }
    return null;
  }
  function target(item, map, key) {
    let value = map[key];
    while (value && typeof value === 'object') value = value.import ?? value.default ?? value.node ?? value.types;
    return typeof value === 'string' ? sourceOf(posix.join(item.folder, value)) : null;
  }
  const byName = new Map(layout.map(item => [item.name, item]));
  // The source a specifier names: undefined for a module outside the packages, null for one that names nothing.
  function resolveSpecifier(specifier, from) {
    if (specifier.startsWith('#')) return from ? target(from, from.imports, specifier) : null;
    const match = /^(@[^/]+\/[^/]+|[^@/][^/]*)(\/.*)?$/.exec(specifier);
    const item = match && byName.get(match[1]);
    return item ? target(item, item.exports, '.' + (match[2] ?? '')) : undefined;
  }
  const importers = new Map();
  const owner = file => builds.find(build => file.startsWith(build.source + '/'))?.item;
  for (const file of [...sources].sort()) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    for (const specifier of moduleSpecifiers(text)) {
      let found;
      if (specifier.startsWith('.')) {
        const base = posix.join(posix.dirname(file), specifier);
        found =
          [base.replace(/\.js$/, '.ts'), base + '.ts', base + '/index.ts'].find(candidate => sources.has(candidate)) ??
          (fs.existsSync(path.join(root, base)) ? base : null);
      } else found = resolveSpecifier(specifier, owner(file));
      if (found === undefined) continue;
      if (found === null) throw Error(`Cannot resolve ${specifier} from ${file}`);
      if (!importers.has(found)) importers.set(found, new Set());
      importers.get(found).add(file);
    }
  }
  // The public entries: each exported specifier and the source it names.
  const entries = new Map();
  for (const item of layout)
    for (const key of Object.keys(item.exports)) {
      const source = target(item, item.exports, key);
      if (source) entries.set(item.name + key.slice(1), source);
    }
  return { layout, sources, importers, entries, isSource, sourceOf, resolveSpecifier };
}

/** The changed sources and every source that imports one of them, directly or through others. */
export function affectedSources(graph, changed) {
  const affected = new Set(changed);
  const queue = [...changed];
  while (queue.length)
    for (const importer of graph.importers.get(queue.pop()) ?? [])
      if (!affected.has(importer)) {
        affected.add(importer);
        queue.push(importer);
      }
  return affected;
}

// A path written in a file, from the repository's root; null for a string that is no path into the repository.
function located(file, value) {
  const clean = value.replace(/[?#].*$/, '');
  const found = /^\.{1,2}\//.test(clean)
    ? posix.join(posix.dirname(file), clean)
    : ROOTED.test(clean)
      ? posix.normalize(clean)
      : null;
  return !found || found.startsWith('../') || found.split('/').includes('node_modules') ? null : found;
}

/** The first-party modules a module runs in its own process: what it imports, and what they import. */
export function importClosure(root, file) {
  const found = new Set([file]);
  const queue = [file];
  while (queue.length) {
    let text = '';
    const next = queue.pop();
    try {
      if (CODE.test(next)) text = fs.readFileSync(path.join(root, next), 'utf8');
    } catch {}
    for (const specifier of moduleSpecifiers(text)) {
      const target = located(next, specifier);
      if (target && !found.has(target)) {
        found.add(target);
        queue.push(target);
      }
    }
  }
  return found;
}

/**
 * What each test reaches. Its files are those it and they write as paths, and its sources are the package sources
 * that any of them names by specifier or by source or output path. A JSON file is data: the paths it lists are reached,
 * but not followed further, or a test that reaches a ledger would reach every file the ledger lists. A test is shared
 * when a file it runs (one it imports, or a file of the test folders that a test or helper names) installs loader
 * hooks, imports with a computed specifier or reads the packages through a computed path, or runs Node in a subprocess
 * while the test reaches the packages, by name or through a file that finds them at run time.
 */
export function testReach(root, tests, graph) {
  const inside = file =>
    graph.layout.some(
      item =>
        file === item.folder + '/package.json' ||
        /^tsconfig(?:\.[\w-]+)?\.json$/.test(posix.relative(item.folder, file)) ||
        item.builds.some(build => file.startsWith(build.source + '/') || file.startsWith(build.output + '/'))
    );
  const own = file => file.startsWith('tests/') || graph.layout.some(item => file.startsWith(item.folder + '/test/'));
  const scanned = new Map();
  function scan(file) {
    if (scanned.has(file)) return scanned.get(file);
    const result = { imports: [], targets: [], sources: [], shared: [] };
    scanned.set(file, result);
    let text = '';
    try {
      if (READ.test(file)) text = fs.readFileSync(path.join(root, file), 'utf8');
    } catch {}
    for (const [, , value] of text.matchAll(STRING)) {
      if (SPECIFIER.test(value)) {
        const source = graph.resolveSpecifier(value);
        if (source) result.sources.push(source);
        continue;
      }
      if (PACKAGE_FOLDER.test(value)) result.shared.push('reads the packages through a computed path');
      const found = located(file, value);
      if (!found) continue;
      if (inside(found)) {
        const source = graph.sourceOf(found);
        if (source) result.sources.push(source);
      } else result.targets.push(found);
    }
    for (const specifier of moduleSpecifiers(text)) {
      const found = located(file, specifier);
      if (found && !inside(found)) result.imports.push(found);
    }
    if (CODE.test(file)) for (const [reason, test] of SHARED) if (test(text)) result.shared.push(reason);
    return result;
  }
  const reach = new Map();
  for (const test of tests) {
    const files = new Set([test]);
    const followed = new Set([test]);
    const sources = new Set();
    let queue = [test];
    while (queue.length) {
      const file = queue.pop();
      const result = scan(file);
      for (const source of result.sources) sources.add(source);
      for (const next of result.targets) {
        files.add(next);
        // A file is followed when a test, a module or a script names it, whichever file named it first.
        if (!file.endsWith('.json') && !followed.has(next)) {
          followed.add(next);
          queue.push(next);
        }
      }
    }
    // The files the test runs: those it imports, and the files of the test folders that a file of those folders names,
    // such as a child script. A tool that lists tests names them as data.
    const runs = new Set([test]);
    queue = [test];
    while (queue.length) {
      const file = queue.pop();
      const result = scan(file);
      for (const next of [...result.imports, ...(own(file) ? result.targets.filter(own) : [])])
        if (!runs.has(next)) {
          runs.add(next);
          queue.push(next);
        }
    }
    // A subprocess may run any file the test reaches: it reaches the packages when the test names them, or when a
    // file the test reaches finds them at run time.
    const finds = [...files].some(file => scan(file).shared.some(reason => reason !== SUBPROCESS));
    const shared = new Map();
    for (const file of [...runs].sort())
      for (const reason of scan(file).shared)
        if (!shared.has(reason) && (reason !== SUBPROCESS || sources.size || finds)) shared.set(reason, file);
    reach.set(test, { files, sources, shared });
  }
  return reach;
}

/**
 * The tests a change to package sources selects: every shared test, and every test that reaches a changed source or a
 * source that imports one, by specifier or by path.
 */
export function dependencySelection(graph, reach, changed) {
  const affected = affectedSources(graph, changed);
  const name = file => graph.layout.find(item => file.startsWith(item.folder + '/'))?.folder.slice('packages/'.length);
  const selectedTests = [];
  const sharedTests = {};
  for (const [test, item] of [...reach].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (item.shared.size) {
      sharedTests[test] = [...item.shared].map(([reason, file]) => `${reason} (${file})`).join('; ');
      selectedTests.push(test);
    } else if ([...item.sources].some(source => affected.has(source))) selectedTests.push(test);
  }
  return {
    changedPackages: [...new Set(changed.map(name))].sort(),
    affectedPackages: [...new Set([...affected].map(name))].sort(),
    changedSources: [...changed].sort(),
    affectedSourceCount: affected.size,
    affectedEntries: [...graph.entries]
      .filter(([, source]) => affected.has(source))
      .map(([entry]) => entry)
      .sort(),
    selectedTests,
    sharedTests
  };
}
