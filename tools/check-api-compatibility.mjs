// SPDX-License-Identifier: Apache-2.0
// The public API of the published packages may grow. It may lose a name or a member only when the base of the change
// already marked that name or member @deprecated, and a waiting changelog entry announces the removal. A new
// deprecation starts its tag with the version and names its replacement, and is announced too. The rules are in
// knowledge-base/en/docs/version-and-deprecation-policy.md. A separately reviewed restoration can only
// withdraw optional table keys proven absent from every public package.
//
//   node tools/check-api-compatibility.mjs [--base <commit>]
//
// The base is --base, else EGRET_METADATA_BASE, else the merge base of HEAD and origin/main. The check builds the
// base's packages in a temporary directory with the installed compiler, then asks the compiler, for the base and for
// the working tree, what every entry of each package's exports map exports, and which public and protected members
// those names have. The working tree is read from its built declarations, so build first. Nothing is recorded and no
// bytes are compared: an edit that leaves the names and members alone passes, whatever it does to the files. When
// nothing under packages/ differs from the base, nothing is built.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { API, SymbolFlags, TypeFlags } from 'typescript/unstable/sync';
import { SyntaxKind } from 'typescript/unstable/ast';
import { apiName, readChanges } from './changelog.mjs';
import { isolatedGitEnvironment } from './contribution-metadata.mjs';
import { samePhysicalPath } from './lib/file-identity.mjs';
import { checkUpdates, reportUpdates } from './lib/agent-guidance.mjs';
import { matchesReview } from './lib/api-table-history.mjs';
import { RELEASE_PACKAGES } from './pack-release.mjs';

const repository = fileURLToPath(new URL('..', import.meta.url));
export const API_POLICY = 'knowledge-base/en/docs/version-and-deprecation-policy.md';
const COMPILER = path.join(repository, 'node_modules/typescript/bin/tsc');
// Variables that would load other code into the compiler process or change what it resolves.
const FOREIGN =
  /^(?:NODE_OPTIONS|NODE_PATH|NODE_V8_COVERAGE|NODE_COMPILE_CACHE|NODE_REPL_EXTERNAL_MODULE|NODE_TEST_CONTEXT|NODE_TEST_WORKER_ID)$/i;
// Symbols every consumer can name. A member keyed by a module's own unique symbol (a type brand) cannot be named
// outside that module, so it is not part of what a consumer uses.
const WELL_KNOWN = new Set([
  'asyncDispose',
  'asyncIterator',
  'dispose',
  'hasInstance',
  'isConcatSpreadable',
  'iterator',
  'match',
  'matchAll',
  'replace',
  'search',
  'species',
  'split',
  'toPrimitive',
  'toStringTag',
  'unscopables'
]);
const PACKAGE_NAME = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

function git(root, args, input) {
  const result = spawnSync('git', args, {
    cwd: root,
    env: isolatedGitEnvironment(),
    input,
    ...(input === undefined ? { encoding: 'utf8' } : {}),
    maxBuffer: 1024 * 1024 * 1024
  });
  if (result.error) throw result.error;
  return result;
}

/** The commit to compare with: the one named, else EGRET_METADATA_BASE, else the merge base of HEAD and origin/main. */
export function resolveBase(root, requested) {
  const named = requested ?? (process.env.EGRET_METADATA_BASE || undefined);
  if (named !== undefined) {
    if (typeof named !== 'string' || !named || named.startsWith('-') || /[\s\0]/.test(named))
      throw new Error('Not a base commit: ' + JSON.stringify(named));
    const found = git(root, ['rev-parse', '--verify', '--quiet', named + '^{commit}']);
    if (found.status !== 0)
      throw new Error('The base ' + named + ' is not a commit in this repository. Fetch it or name another one.');
    return { commit: found.stdout.trim(), named };
  }
  const merged = git(root, ['merge-base', 'HEAD', 'origin/main']);
  if (merged.status !== 0)
    throw new Error(
      'No base: origin/main is not available. Fetch it, set EGRET_METADATA_BASE or pass --base <commit>.'
    );
  return { commit: merged.stdout.trim(), named: 'the merge base of HEAD and origin/main' };
}

/** Whether anything under packages/, or the shared compiler configuration, differs from the base in the working tree. */
export function packagesChanged(root, commit) {
  const scope = ['packages', 'tsconfig.base.json'];
  const diff = git(root, ['diff', '--quiet', '--no-ext-diff', '--no-textconv', commit, '--', ...scope]);
  if (diff.status === 1) return true;
  if (diff.status !== 0) throw new Error('Cannot compare the packages with the base: ' + diff.stderr);
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard', '-z', '--', ...scope]);
  if (untracked.status !== 0) throw new Error('Cannot list new files: ' + untracked.stderr);
  return untracked.stdout !== '';
}

/** Stream regular Git blobs in a single batch. Neither the package build nor the guide check runs base code. */
function* baseFiles(root, commit, scope) {
  const listing = git(root, ['ls-tree', '-r', '-z', commit, '--', ...scope]);
  if (listing.status !== 0) throw new Error('Cannot list the base: ' + listing.stderr);
  const blobs = [];
  for (const record of listing.stdout.split('\0').filter(Boolean)) {
    const tab = record.indexOf('\t'),
      [mode, type, object] = record.slice(0, tab).split(' '),
      file = record.slice(tab + 1);
    // Links and submodules are not sources of a package; the compiler is given what is committed as files.
    if (type !== 'blob' || (mode !== '100644' && mode !== '100755')) continue;
    blobs.push({ object, file });
  }
  const batch = git(root, ['cat-file', '--batch'], blobs.map(blob => blob.object).join('\n') + '\n');
  if (batch.status !== 0) throw new Error('Cannot read the base: ' + batch.stderr.toString('utf8'));
  let at = 0;
  for (const blob of blobs) {
    const end = batch.stdout.indexOf(0x0a, at),
      header = batch.stdout.subarray(at, end).toString('utf8').split(' ');
    if (end < 0 || header[0] !== blob.object || header[1] !== 'blob') throw new Error('Cannot read ' + blob.object);
    const size = Number(header[2]);
    yield [blob.file, batch.stdout.subarray(end + 1, end + 1 + size)];
    at = end + 1 + size + 1;
  }
}

/** Writes the base's packages/ and tsconfig.base.json, byte for byte, into an empty directory. */
export function materializeTree(root, commit, target) {
  let count = 0;
  for (const [file, bytes] of baseFiles(root, commit, ['packages', 'tsconfig.base.json'])) {
    const destination = path.resolve(target, file);
    if (!destination.startsWith(path.resolve(target) + path.sep))
      throw new Error('A base path leaves its tree: ' + file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, bytes);
    count++;
  }
  return count;
}

/** Read the same base for declarations, topic bodies, entry links and pending or folded change notes. */
export function guideInputs(root, commit) {
  const scope = ['llms.txt', 'guide/cards', 'changes', 'knowledge-base/en/CHANGELOG.md'];
  const before = new Map();
  for (const [file, bytes] of baseFiles(root, commit, scope)) before.set(file, bytes.toString('utf8'));
  const paths = args => {
    const result = git(root, [...args, '--', 'packages']);
    if (result.status !== 0) throw new Error('Cannot list package changes: ' + result.stderr);
    return result.stdout.split('\0').filter(Boolean);
  };
  const sources = [
    ...paths(['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-only', '-z', commit]),
    ...paths(['ls-files', '--others', '--exclude-standard', '-z'])
  ].filter(file => /\.[cm]?[jt]sx?$/.test(file) && !/\/(?:tests?|__tests__|fixtures?)\/|\.(?:test|spec)\./.test(file));
  return { before, sources };
}

/**
 * Gives each materialized package what an install gives it: the other packages of the tree by their names, and every
 * other dependency as the working tree has it installed. A dependency that is not installed is left out; the compiler
 * then says what it cannot find.
 */
export function linkDependencies(root, target) {
  const packages = path.join(target, 'packages');
  const directories = fs.existsSync(packages)
    ? fs
        .readdirSync(packages, { withFileTypes: true })
        .filter(item => item.isDirectory() && fs.existsSync(path.join(packages, item.name, 'package.json')))
        .map(item => item.name)
        .sort()
    : [];
  const manifests = new Map(
    directories.map(name => [name, JSON.parse(fs.readFileSync(path.join(packages, name, 'package.json'), 'utf8'))])
  );
  const workspace = new Map([...manifests].map(([directory, manifest]) => [manifest.name, directory]));
  for (const [directory, manifest] of manifests) {
    const names = new Set(
      ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].flatMap(field =>
        Object.keys(manifest[field] ?? {})
      )
    );
    for (const name of [...names].sort()) {
      if (!PACKAGE_NAME.test(name)) throw new Error('Not a package name: ' + name);
      let source;
      if (workspace.has(name)) source = path.join(packages, workspace.get(name));
      else
        for (const candidate of [
          path.join(root, 'packages', directory, 'node_modules', name),
          path.join(root, 'node_modules', name)
        ])
          if (fs.existsSync(candidate)) {
            source = fs.realpathSync(candidate);
            break;
          }
      if (source === undefined) continue;
      const link = path.join(packages, directory, 'node_modules', name);
      fs.mkdirSync(path.dirname(link), { recursive: true });
      fs.symlinkSync(source, link, process.platform === 'win32' ? 'junction' : 'dir');
    }
  }
  return directories;
}

/** Builds every compiler project at the top of the named packages of a materialized tree. */
export function buildTree(directory, packages) {
  const configs = packages.flatMap(name => {
    const folder = path.join(directory, 'packages', name);
    return fs.existsSync(folder)
      ? fs
          .readdirSync(folder)
          .filter(file => /^tsconfig(?:\.[a-z0-9-]+)?\.json$/.test(file))
          .sort()
          .map(file => 'packages/' + name + '/' + file)
      : [];
  });
  if (configs.length === 0) return;
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (FOREIGN.test(key)) delete env[key];
  const result = spawnSync(process.execPath, [COMPILER, '--build', '--pretty', 'false', ...configs], {
    cwd: directory,
    env,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(
      'The base does not build with the installed compiler:\n' +
        (result.stdout + result.stderr).trim().split('\n').slice(0, 20).join('\n')
    );
}

/** The version a deprecation tag starts with, `Since 7.2.0.`, or null. */
export function deprecationVersion(text) {
  return /^Since (\d+\.\d+\.\d+)(?=[.,;:\s]|$)/.exec(text ?? '')?.[1] ?? null;
}
/** Whether a deprecation tag names its replacement in code, or says that there is none. */
export function namesReplacement(text) {
  return /`[^`\n]+`|\{@link(?:code|plain)?\s+[^}\s][^}]*\}|\bNo replacement\b/.test(text ?? '');
}

/** The name an announcement gives: the export's name, or `Name.member`. */
export { apiName };

function memberName(name) {
  if (name.startsWith('#') || /^__#\d+@#/.test(name)) return null;
  const symbol = /^__@(.+)@\d+$/.exec(name);
  if (symbol) return WELL_KNOWN.has(symbol[1]) ? '[Symbol.' + symbol[1] + ']' : null;
  return name;
}
// The declarations of a symbol, read from the source files the client already holds.
const declarationsOf = symbol => (symbol.declarations ?? []).map(handle => handle.resolve()).filter(Boolean);
function deprecationOf(checker, symbol, nodes) {
  // A tag is written in the file of its declaration: a file without the word needs no question to the compiler.
  if (nodes.length > 0 && !nodes.some(node => node.getSourceFile().text.includes('@deprecated'))) return null;
  const tag = checker.getJsDocTagsOfSymbol(symbol).find(item => item.name === 'deprecated');
  return tag === undefined ? null : (tag.text ?? '').trim();
}
function accessOf(nodes) {
  const has = (node, kind) => Array.from(node.modifiers ?? []).some(modifier => modifier.kind === kind);
  if (nodes.length > 0 && nodes.every(node => has(node, SyntaxKind.PrivateKeyword))) return 'private';
  return nodes.some(node => has(node, SyntaxKind.ProtectedKeyword)) ? 'protected' : 'public';
}
// One declaration, wherever it is exported or inherited: a removal or a deprecation is judged once for all its places.
const originOf = (symbol, fallback) => {
  const handle = symbol.declarations?.[0];
  return handle === undefined ? fallback : handle.path + '#' + handle.index;
};

/** The entries of the named packages, as their package.json files give them, with the declaration file of each. */
export function readEntries(root, packages) {
  const entries = [];
  for (const directory of packages) {
    const file = path.join(root, 'packages', directory, 'package.json');
    if (!fs.existsSync(file)) continue;
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const [key, value] of Object.entries(manifest.exports ?? {})) {
      if (key.endsWith('.json')) continue;
      const types = typeof value === 'string' ? value.replace(/\.m?js$/, '.d.ts') : value?.types;
      if (typeof types !== 'string' || !types.endsWith('.d.ts'))
        throw new Error(manifest.name + ' ' + key + ': an entry without declarations');
      const declaration = path.resolve(root, 'packages', directory, types);
      if (!fs.existsSync(declaration))
        throw new Error('Not built: packages/' + directory + '/' + types + '. Run node tools/build.mjs first.');
      entries.push({ entry: manifest.name + key.slice(1), file: declaration });
    }
  }
  return entries;
}

/**
 * What the published entries of a built tree present: every exported name and every public or protected member of
 * it, with the text of its @deprecated tag (null when it has none), keyed so that the same item in another tree has
 * the same key.
 */
export function readSurface(root, packages = RELEASE_PACKAGES) {
  const entries = readEntries(root, packages);
  const items = new Map();
  if (entries.length === 0) return { entries: 0, paths: [], exports: 0, members: 0, items };
  const config = path.join(root, '.egret-api-surface.tsconfig.json');
  const text = JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      lib: ['ES2022', 'DOM'],
      types: [],
      strict: true,
      noEmit: true,
      skipLibCheck: true
    },
    files: entries.map(row => path.relative(root, row.file).replaceAll('\\', '/'))
  });
  const isConfig = file => {
    try {
      return samePhysicalPath(path.resolve(root, file), config);
    } catch {
      return false;
    }
  };
  // The configuration exists only for the compiler; nothing is written into the tree.
  const api = new API({
    cwd: root,
    fs: {
      readFile: file => (isConfig(file) ? text : undefined),
      fileExists: file => (isConfig(file) ? true : undefined)
    }
  });
  // A member that the compiler's library or another installed package declares, such as a method of String on a
  // branded string, belongs to that declaration, not to these packages.
  const own = path.join(fs.realpathSync.native(root), 'packages');
  const ours = nodes =>
    nodes.length === 0 ||
    nodes.some(node => {
      const relative = path.relative(own, path.resolve(node.getSourceFile().fileName));
      return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
    });
  let snapshot,
    exports = 0,
    members = 0;
  try {
    snapshot = api.updateSnapshot({ openProjects: [config] });
    const project = snapshot.getProject(config);
    if (project === undefined) throw new Error('The compiler opened no project for ' + root);
    const { checker, program } = project;
    for (const { entry, file } of entries) {
      const source = program.getSourceFile(file),
        module = source === undefined ? undefined : checker.getSymbolAtLocation(source);
      if (source === undefined) throw new Error('The compiler did not read ' + file);
      // A declaration file that exports nothing has no module symbol.
      for (const symbol of module === undefined ? [] : checker.getExportsOfModule(module)) {
        const target = symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
        if (checker.isUnknownSymbol(target))
          throw new Error(entry + ': the export ' + symbol.name + ' does not resolve');
        const deprecated = deprecationOf(checker, target, declarationsOf(target)),
          origin = originOf(target, entry + '#' + symbol.name);
        items.set([entry, symbol.name, '', ''].join('|'), {
          key: [entry, symbol.name, '', ''].join('|'),
          entry,
          name: symbol.name,
          member: null,
          label: symbol.name,
          deprecated,
          parentDeprecated: false,
          origin
        });
        exports++;
        const sides = [];
        if (target.flags & (SymbolFlags.Class | SymbolFlags.Interface | SymbolFlags.TypeAlias))
          sides.push(['type', checker.getDeclaredTypeOfSymbol(target)]);
        if (target.flags & SymbolFlags.Value) sides.push(['value', checker.getTypeOfSymbol(target)]);
        const isClass = (target.flags & SymbolFlags.Class) !== 0;
        for (const [side, type] of sides) {
          if (!type || !(type.flags & (TypeFlags.Object | TypeFlags.Intersection))) continue;
          for (const property of checker.getPropertiesOfType(type)) {
            const member = memberName(property.name);
            if (member === null || (side === 'value' && isClass && member === 'prototype')) continue;
            const nodes = declarationsOf(property),
              access = accessOf(nodes);
            if (access === 'private' || !ours(nodes)) continue;
            const statics = side === 'value' && isClass,
              key = [entry, symbol.name, side, member].join('|');
            items.set(key, {
              key,
              entry,
              name: symbol.name,
              member,
              side,
              access,
              optional: (property.flags & SymbolFlags.Optional) !== 0,
              label:
                symbol.name +
                '.' +
                member +
                (statics ? ' (static)' : '') +
                (access === 'protected' ? ' (protected)' : ''),
              deprecated: deprecationOf(checker, property, nodes),
              parentDeprecated: deprecated !== null,
              origin: originOf(property, origin + '/' + side + '/' + member)
            });
            members++;
          }
        }
      }
    }
  } finally {
    try {
      snapshot?.dispose();
    } finally {
      api.close();
    }
  }
  return { entries: entries.length, paths: entries.map(row => row.entry), exports, members, items };
}

const byPlace = (a, b) =>
  a.entry === b.entry ? (a.label < b.label ? -1 : a.label > b.label ? 1 : 0) : a.entry < b.entry ? -1 : 1;

/**
 * What the working tree lost, gained and newly deprecated against the base. A member of an export that is gone goes
 * with its export.
 */
export function compareSurfaces(base, current) {
  const gone = new Set();
  for (const [key, item] of base.items)
    if (item.member === null && !current.items.has(key)) gone.add(item.entry + '|' + item.name);
  const removed = [...base.items.values()]
    .filter(item => !current.items.has(item.key) && (item.member === null || !gone.has(item.entry + '|' + item.name)))
    .sort(byPlace);
  const added = [...current.items.values()].filter(item => !base.items.has(item.key)).sort(byPlace);
  const deprecated = [...current.items.values()]
    .filter(item => item.deprecated !== null && (base.items.get(item.key)?.deprecated ?? null) === null)
    .sort(byPlace);
  return { removed, added, deprecated };
}

function groups(items) {
  const found = new Map();
  for (const item of items) found.set(item.origin, [...(found.get(item.origin) ?? []), item]);
  return [...found.values()].map(group => group.sort(byPlace)).sort((a, b) => byPlace(a[0], b[0]));
}
const quote = item => '{ "entry": "' + item.entry + '", "name": "' + apiName(item) + '", ... }';

/**
 * The refusals a comparison earns, given the waiting changelog entries: `{ reason, items, message }`, where the items
 * of one refusal are the places of one declaration.
 */
export function judgeCompatibility({ removed, deprecated }, changes) {
  const refusals = [];
  const notes = list => changes.flatMap(change => change[list] ?? []);
  const find = (list, items) =>
    notes(list).filter(note => items.some(item => note.entry === item.entry && note.name === apiName(item)));
  const refuse = (reason, items, message) => refusals.push({ reason, items, message });
  const allowed = item => item.deprecated !== null || item.parentDeprecated === true;
  for (const items of groups(removed.filter(item => !allowed(item))))
    refuse(
      'not-deprecated',
      items,
      'removed, but the base does not mark it @deprecated. Deprecate it first, in a change of its own, and remove ' +
        'it once the deprecation window of ' +
        API_POLICY +
        ' has passed.'
    );
  for (const items of groups(removed.filter(allowed))) {
    const found = find('removed', items),
      version = deprecationVersion(items[0].deprecated);
    if (found.length === 0)
      refuse(
        'removal-unannounced',
        items,
        'removed after its deprecation, but no waiting changes/*.json entry lists it under "removed": ' +
          quote(items[0])
      );
    else if (version !== null && found.some(note => note.since !== version))
      refuse(
        'removal-version',
        items,
        'announced as deprecated in ' + found.map(note => note.since).join(', ') + ', but its tag says ' + version + '.'
      );
  }
  for (const items of groups(deprecated)) {
    const text = items[0].deprecated,
      version = deprecationVersion(text),
      found = find('deprecated', items);
    if (version === null || !namesReplacement(text))
      refuse(
        'deprecation-tag',
        items,
        'its @deprecated tag starts with "Since X.Y.Z." and names the replacement in code, or says "No replacement": ' +
          JSON.stringify(text)
      );
    if (found.length === 0)
      refuse(
        'deprecation-unannounced',
        items,
        'newly @deprecated, but no waiting changes/*.json entry lists it under "deprecated": ' + quote(items[0])
      );
    else if (version !== null && found.some(note => note.since !== version))
      refuse(
        'deprecation-version',
        items,
        'announced as deprecated in ' + found.map(note => note.since).join(', ') + ', but its tag says ' + version + '.'
      );
  }
  return refusals;
}

// Only a prior review on the comparison base can request the extra check. Keep the complete
// comparison available to callers, including the guide check and the CLI report.
function verifyRestoration(root, commit, packages, removed) {
  if (!removed.length) return null;
  const file = 'tools/api-table-review.json';
  const [[, bytes] = []] = baseFiles(root, commit, [file]);
  const current = path.join(root, file);
  if (!bytes || !fs.existsSync(current)) return null;
  const review = JSON.parse(bytes);
  if (!matchesReview(review, JSON.parse(fs.readFileSync(current, 'utf8')), removed)) return null;

  const read = args => {
    const result = git(root, ['--no-replace-objects', ...args]);
    if (result.status !== 0) throw new Error('Cannot establish release history: ' + result.stderr);
    return result.stdout.trim();
  };
  if (read(['rev-parse', '--is-shallow-repository']) !== 'false') throw new Error('Fetch the full release history.');
  if (
    git(root, [
      'diff',
      '--quiet',
      '--no-ext-diff',
      '--no-textconv',
      commit,
      '--',
      'tools/check-api-compatibility.mjs',
      'tools/lib/api-table-history.mjs',
      'tools/verify-clean-consumer.mjs',
      'tools/lib/file-identity.mjs',
      'tools/contribution-metadata.mjs'
    ]).status !== 0
  )
    throw new Error('Review the history check separately from a restoration.');
  const tags = {};
  const refs = read(['for-each-ref', '--format=%(refname:strip=2) %(objectname) %(*objectname)', 'refs/tags/v[0-9]*']);
  for (const row of refs.split('\n').filter(Boolean)) {
    const [tag, object, peeled] = row.split(' ');
    const version = tag.slice(1);
    // All stable tags, plus registry prereleases. Older local-only preview tags do not describe stable versions.
    if (!version.includes('-') || Object.hasOwn(review.releases, version)) tags[version] = peeled || object;
  }
  if (!Object.keys(tags).length) throw new Error('No release tags. Fetch the full release history.');
  const declarations = readEntries(root, packages).filter(row => row.entry === review.entry);
  if (declarations.length !== 1) throw new Error('Expected one restored public entry.');
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (FOREIGN.test(key)) delete env[key];
  const history = fileURLToPath(new URL('./lib/api-table-history.mjs', import.meta.url));
  const proof = spawnSync(process.execPath, [history], {
    input: JSON.stringify({ review, tags, declaration: declarations[0].file }),
    encoding: 'utf8',
    windowsHide: true,
    cwd: root,
    env
  });
  if (proof.error) throw proof.error;
  if (proof.status !== 0 || !proof.stdout.trim()) throw new Error('No proof of unpublished keys: ' + proof.stderr);
  return { report: proof.stdout.trim(), keys: new Set(removed.map(item => item.key)) };
}

/**
 * The whole check for one tree. Builds the base in a temporary directory unless the packages are as the base has them;
 * reads the working tree from its built declarations.
 */
export function checkApiCompatibility({ root = repository, base, packages = RELEASE_PACKAGES, changes } = {}) {
  const resolved = resolveBase(root, base);
  const waiting = changes ?? readChanges(root);
  if (!packagesChanged(root, resolved.commit))
    return {
      base: resolved,
      unchanged: true,
      comparison: { removed: [], added: [], deprecated: [] },
      refusals: []
    };
  const directory = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'egret-api-base-')));
  let before;
  try {
    materializeTree(root, resolved.commit, directory);
    linkDependencies(root, directory);
    buildTree(directory, packages);
    before = readSurface(directory, packages);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
  const after = readSurface(root, packages);
  const comparison = compareSurfaces(before, after);
  const initial = judgeCompatibility(comparison, waiting);
  const restoration = verifyRestoration(root, resolved.commit, packages, comparison.removed);
  const count = surface => ({ entries: surface.entries, exports: surface.exports, members: surface.members });
  return {
    base: resolved,
    unchanged: false,
    addedEntries: after.paths.filter(entry => !before.paths.includes(entry)),
    before: count(before),
    current: count(after),
    comparison,
    restoration,
    initial,
    refusals: initial.filter(
      refusal => refusal.reason !== 'not-deprecated' || !refusal.items.every(item => restoration?.keys.has(item.key))
    )
  };
}

if (process.argv[1] && samePhysicalPath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  if (!(args.length === 0 || (args.length === 2 && args[0] === '--base' && args[1])))
    throw new TypeError('Usage: node tools/check-api-compatibility.mjs [--base <commit>]');
  const changes = readChanges(repository);
  const result = checkApiCompatibility({ base: args[1], changes });
  const against = result.base.commit.slice(0, 12) + ' (' + result.base.named + ')';
  if (result.unchanged) {
    console.log('API compatibility PASS: packages/ is as ' + against + ' has it; nothing to compare.');
  } else {
    const { removed, added, deprecated } = result.comparison;
    console.log(
      'API compatibility against ' +
        against +
        ': ' +
        result.current.entries +
        ' entries, ' +
        result.current.exports +
        ' exports and ' +
        result.current.members +
        ' members in the working tree; ' +
        removed.length +
        ' removed, ' +
        added.length +
        ' added, ' +
        deprecated.length +
        ' newly deprecated.'
    );
    for (const item of removed)
      console.log(
        '  removed      ' + item.entry + ' ' + item.label + (item.deprecated !== null ? ' (deprecated)' : '')
      );
    if (result.restoration) console.log('  restored     ' + result.restoration.report);
    for (const item of deprecated) console.log('  deprecated   ' + item.entry + ' ' + item.label);
    if (result.refusals.length) {
      for (const refusal of result.refusals) {
        const [first, ...rest] = refusal.items;
        console.error(
          'REFUSED ' +
            first.entry +
            ' ' +
            first.label +
            (rest.length ? ' (also ' + rest.map(item => item.entry + ' ' + item.label).join(', ') + ')' : '') +
            ': ' +
            refusal.message
        );
      }
      console.error('API compatibility FAILED: ' + result.refusals.length + ' refusal(s). See ' + API_POLICY + '.');
      process.exit(1);
    }
    console.log('API compatibility PASS.');
  }
  // Reuse the comparison in push, incremental feedback and the required merge gate.
  const guide = checkUpdates(repository, result, changes, guideInputs(repository, result.base.commit));
  if (!reportUpdates(guide)) process.exitCode = 1;
}
