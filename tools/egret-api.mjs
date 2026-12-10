// SPDX-License-Identifier: Apache-2.0
// Look up a public export in built declarations. No entry point, game script or project configuration is loaded.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { API, SymbolFlags, TypeFlags } from 'typescript/unstable/sync';
import { SyntaxKind as K } from 'typescript/unstable/ast';
import { readEntries } from './check-api-compatibility.mjs';
import { CODES, EXIT, commandResult, diagnostic, resultText } from './egret-result.mjs';
import { RELEASE_VERSION } from './pack-release.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const USAGE = 'egret api [<module>] <Name[.member]> [--project <game>] [--version <version>] [--json] [--detail]';
const HELP = [
  USAGE,
  'Use the exact public entry, positionally or with --module. Omit it only for a unique export.',
  'Use this build or --project <game> for its installed @egret/engine. --version requires an exact match.',
  'egret api @egret/engine/webgl2 SharedWebGL2Host.whenReady',
  'egret api Engine.dispose --project ./game --version 7.2.0 --json'
].join('\n');

function parse(args) {
  const words = [];
  let entry, version, project;
  for (let i = 0; i < args.length; i++) {
    const word = args[i];
    if (word === '--module' && entry === undefined && args[i + 1]) entry = args[++i];
    else if (word === '--version' && version === undefined && args[i + 1]) version = args[++i];
    else if (word === '--project' && project === undefined && args[i + 1] && !args[i + 1].startsWith('-'))
      project = args[++i];
    else if (word.startsWith('-')) return;
    else words.push(word);
  }
  if (words.length === 2 && entry === undefined) entry = words.shift();
  if (entry !== undefined && !/^@[\w-]+\/[\w-]+(?:\/[\w-]+)*$/.test(entry)) return;
  if (version !== undefined && !RELEASE_VERSION.test(version)) return;
  if (words.length !== 1 || !/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?$/.test(words[0])) return;
  const [name, member] = words[0].split('.');
  return { entry, name, member, version, project };
}

function failure(exitCode, code, message, suggestions = []) {
  const hint = suggestions.length ? ' Try ' + suggestions.join(' or ') + '.' : '';
  return commandResult('api', {
    exitCode,
    diagnostics: [diagnostic('error', code, message + hint, { suggestions })]
  });
}

// Suggestions never select an answer. Prefer case corrections and then the longest shared prefix.
function nearby(query, names) {
  const key = query.toLowerCase();
  return [...new Set(names)]
    .sort()
    .map(name => {
      const lower = name.toLowerCase();
      let score = 0;
      while (score < key.length && lower[score] === key[score]) score++;
      return { name, score: lower === key ? Infinity : score };
    })
    .filter(row => row.score > 0)
    .sort((a, b) => b.score - a.score || a.name.length - b.name.length)
    .slice(0, 3)
    .map(row => row.name);
}

function visible(node) {
  // The emitter attaches a variable's JSDoc to the whole statement, before "export declare const".
  if (node.kind === K.VariableDeclaration) node = node.parent.parent;
  if (node.name?.kind === K.PrivateIdentifier || node.name?.kind === K.ComputedPropertyName) return false;
  if (node.modifiers?.some(m => m.kind === K.PrivateKeyword || m.kind === K.ProtectedKeyword)) return false;
  const file = node.getSourceFile();
  return !/@(?:internal|private)\b/.test(file.text.slice(node.pos, node.getStart(file)));
}

function declarations(symbol) {
  return (symbol.declarations ?? []).map(handle => handle.resolve()).filter(Boolean);
}

// Preserve overload order, parameter names, generics and literal types from the emitter. A class declaration
// includes private state in its .d.ts, so reconstruct its body from public members only.
function signature(node) {
  const file = node.getSourceFile();
  if (node.kind === K.VariableDeclaration) {
    const list = node.parent;
    const prefix = file.text.slice(list.parent.getStart(file), list.declarations[0].getStart(file));
    return prefix + node.getText(file) + ';';
  }
  if (node.kind !== K.ClassDeclaration && node.kind !== K.InterfaceDeclaration) return node.getText(file);
  const header = file.text.slice(node.getStart(file), node.members.pos).trimEnd();
  const body = [...node.members].filter(visible).map(item => '  ' + item.getText(file));
  return [header, ...body, '}'].join('\n');
}

function membersOf(checker, target) {
  const sides = [];
  if (target.flags & (SymbolFlags.Class | SymbolFlags.Interface | SymbolFlags.TypeAlias))
    sides.push(checker.getDeclaredTypeOfSymbol(target));
  if (target.flags & SymbolFlags.Value) sides.push(checker.getTypeOfSymbol(target));
  const members = new Map();
  for (const type of sides) {
    if (!type || !(type.flags & (TypeFlags.Object | TypeFlags.Intersection))) continue;
    for (const item of checker.getPropertiesOfType(type)) {
      if (item.name === 'prototype' || !/^[A-Za-z_$][\w$]*$/.test(item.name)) continue;
      const list = members.get(item.name) ?? [];
      list.push(item);
      members.set(item.name, list);
    }
  }
  return members;
}

function lookup(root, entries, request, { checker, program }) {
  const { entry, name, member } = request;
  const matches = [];
  const names = new Map();
  for (const row of entries) {
    const source = program.getSourceFile(row.file);
    const module = source && checker.getSymbolAtLocation(source);
    if (!module) throw Error('Cannot read ' + row.entry + '.');
    for (const symbol of checker.getExportsOfModule(module)) {
      if (!entry || row.entry === entry) names.set(symbol.name, symbol);
      if (symbol.name === name) matches.push({ entry: row.entry, symbol });
    }
  }
  const resolve = symbol => (symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol);
  const choices = matches.map(row => row.entry);
  if (!entry && choices.length > 1)
    return failure(EXIT.FAILED, 'EGRET_API_AMBIGUOUS', name + ' needs an explicit module.', choices);
  const match = matches.find(row => !entry || row.entry === entry);
  if (!match)
    return failure(
      EXIT.FAILED,
      'EGRET_API_NOT_FOUND',
      'No public export ' + name + (entry ? ' in ' + entry : '') + '. Check spelling and case.',
      choices.length
        ? choices
        : nearby(name, names.keys()).filter(key => declarations(resolve(names.get(key))).some(visible))
    );

  const symbol = match.symbol;
  const target = resolve(symbol);
  if (checker.isUnknownSymbol(target)) {
    const hint = request.project ? ' Only declarations inside the installed engine package are visible.' : '';
    throw Error('Unresolved declaration for ' + name + '.' + hint);
  }
  const typeOnly =
    !(target.flags & SymbolFlags.Value) ||
    declarations(symbol).some(node => node.isTypeOnly || node.parent?.parent?.isTypeOnly);
  const qualified = member ? name + '.' + member : name;
  const owned = node => {
    const file = path.relative(root, node.getSourceFile().fileName).replaceAll('\\', '/');
    const own = request.project
      ? file.startsWith('node_modules/@egret/engine/')
      : /^packages\/(engine|runtime|contracts)\/dist\/.+\.d\.ts$/.test(file);
    return own && visible(node);
  };
  let nodes = declarations(target).filter(owned);
  let selected = target;
  const definition = nodes.find(node => node.kind === K.ClassDeclaration);
  const constructors = definition?.members.filter(node => node.kind === K.Constructor) ?? [];
  const constructible = !typeOnly && !definition?.modifiers?.some(m => m.kind === K.AbstractKeyword);
  if (member === 'constructor' && definition) {
    nodes = constructible ? constructors.filter(visible) : [];
  } else if (member && nodes.length) {
    const members = membersOf(checker, target);
    const found = members.get(member) ?? [];
    nodes = found.flatMap(declarations).filter(owned);
    if (!nodes.length) {
      const publicNames = [...members].filter(([, group]) => group.some(s => declarations(s).some(owned)));
      const candidates = publicNames.map(([key]) => key);
      return failure(
        EXIT.FAILED,
        'EGRET_API_NOT_FOUND',
        'No public member ' + qualified + '.',
        nearby(member, candidates).map(key => name + '.' + key)
      );
    }
    selected = found[0];
  }
  if (!nodes.length)
    return failure(EXIT.FAILED, 'EGRET_API_NOT_FOUND', 'No public declaration for ' + qualified + '.');
  const deprecated = checker.getJsDocTagsOfSymbol(selected).find(tag => tag.name === 'deprecated');
  return commandResult('api', {
    module: match.entry,
    name: qualified,
    typeOnly,
    ...(name !== target.name ? { declaredAs: target.name } : {}),
    ...(!member && constructors.length ? { publicConstructor: constructible && constructors.some(visible) } : {}),
    signatures: nodes.map(signature),
    ...(deprecated ? { deprecated: deprecated.text || 'Deprecated' } : {}),
    details: {
      declarations: nodes.map(node => {
        const source = node.getSourceFile();
        return {
          file: path.relative(root, source.fileName).replaceAll('\\', '/'),
          line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
        };
      })
    }
  });
}

// An installed engine is data, never a working directory for the compiler. Its public types roots and
// local declaration imports appear under a virtual package. A miss must not fall back to the host filesystem.
function openInstallation(project) {
  if (/^[\\/]{2}/.test(project)) throw Error('A local game folder is required.');
  const game = fs.realpathSync.native(project);
  const modules = path.join(game, 'node_modules');
  if (fs.realpathSync.native(modules) !== modules) throw Error('Expected local node_modules.');
  const owner = fs.realpathSync.native(path.join(modules, '@egret/engine'));
  // A pnpm link into this installation is valid. A link out to another checkout is not.
  const relative = path.relative(modules, owner);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative))
    throw Error('Engine package leaves the installation.');

  const files = new Map();
  let bytes = 0;
  function read(local) {
    if (files.has(local)) return files.get(local);
    const parts = local.split('/');
    if (parts.some(part => !/^[\w@-][\w.@-]*$/.test(part) || part.endsWith('.'))) return null;
    let file = owner;
    for (const part of parts) {
      if (part.toLowerCase() === 'node_modules') return null;
      if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)) return null;
      file = path.join(file, part);
      const stat = fs.lstatSync(file, { throwIfNoEntry: false });
      if (!stat || stat.isSymbolicLink()) return null;
    }
    const stat = fs.statSync(file);
    if (!stat.isFile() || fs.realpathSync.native(file) !== file) return null;
    bytes += stat.size;
    if (bytes > 32 * 1024 * 1024 || files.size >= 4096) throw Error('Installed declaration limit exceeded.');
    const text = fs.readFileSync(file, 'utf8');
    files.set(local, text);
    return text;
  }

  return { manifest: JSON.parse(read('package.json') ?? 'null'), read };
}

function installedEngine({ manifest, read }) {
  const root = path.join(ROOT, '.egret-installed-api');
  const base = path.join(root, 'node_modules/@egret/engine');
  function declaration(value) {
    const target = typeof value === 'string' ? value : value?.types;
    if (typeof target !== 'string' || !target.endsWith('.d.ts')) throw Error('Expected a declared .d.ts entry.');
    const local = target.replace(/^\.\//, '');
    if (read(local) === null) throw Error('Missing or unsafe declaration entry.');
    return './' + local;
  }
  let map = manifest.exports;
  if (!map || typeof map === 'string' || Object.hasOwn(map, 'types'))
    map = { '.': map?.types ?? manifest.types ?? map };
  const entries = [];
  const exports = Object.create(null);
  for (const [key, value] of Object.entries(map)) {
    if (key === './package.json') continue;
    if (!/^\.(?:\/[\w-]+)*$/.test(key)) throw Error('Unsafe engine entry name.');
    const types = declaration(value);
    exports[key] = { types };
    entries.push({ entry: '@egret/engine' + key.slice(1), file: path.join(base, types) });
  }
  if (!entries.length) throw Error('No public declarations in @egret/engine.');
  const imports = Object.create(null);
  for (const [key, value] of Object.entries(manifest.imports ?? {})) {
    if (/^#[\w-]+$/.test(key) && value?.types) imports[key] = { types: declaration(value) };
  }
  const metadata = JSON.stringify({ name: manifest.name, type: 'module', exports, imports });
  let failure;
  function content(file) {
    const local = path.relative(base, file).replaceAll('\\', '/');
    if (local === 'package.json') return metadata;
    if (!local.endsWith('.d.ts') || path.isAbsolute(local) || local.startsWith('..')) return null;
    try {
      return read(local);
    } catch (error) {
      // Finish the compiler request before surfacing an I/O failure so the snapshot can be disposed.
      failure = error;
      return null;
    }
  }
  return {
    root,
    entries,
    content,
    check() {
      if (failure) throw failure;
    }
  };
}

function inspect(root, entries, request, installed) {
  const config = path.join(root, '.egret-query.tsconfig.json');
  const text = JSON.stringify({
    compilerOptions: {
      module: 'NodeNext',
      target: 'ES2022',
      types: [],
      strict: true,
      noEmit: true,
      skipLibCheck: true
    },
    files: entries.map(row => row.file)
  });
  const virtual = file => path.resolve(root, file) === config;
  const host = {
    readFile: file => (virtual(file) ? text : installed ? installed.content(file) : undefined),
    fileExists: file => (virtual(file) ? true : installed ? installed.content(file) !== null : undefined)
  };
  if (installed) {
    host.directoryExists = file => file === root || file.startsWith(root.replaceAll('\\', '/') + '/');
    host.getAccessibleEntries = () => ({ files: [], directories: [] });
    host.realpath = file => file;
  }
  const api = new API({ cwd: installed ? ROOT : root, fs: host });
  let snapshot;
  try {
    snapshot = api.updateSnapshot({ openProjects: [config] });
    const result = lookup(root, entries, request, snapshot.getProject(config));
    installed?.check();
    return result;
  } finally {
    try {
      snapshot?.dispose();
    } finally {
      api.close();
    }
  }
}

export function queryApi(args, root = ROOT) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return commandResult('api', { summary: HELP });
  const request = parse(args);
  if (!request) return failure(EXIT.USAGE, CODES.USAGE, USAGE);
  try {
    const installation = request.project ? openInstallation(request.project) : undefined;
    const source = installation ? 'installed' : 'workspace';
    const manifest = installation
      ? installation.manifest
      : JSON.parse(fs.readFileSync(path.join(root, 'packages/engine/package.json'), 'utf8'));
    const version = manifest?.version;
    if (manifest?.name !== '@egret/engine' || typeof version !== 'string' || !RELEASE_VERSION.test(version))
      throw Error('Expected an @egret/engine manifest with an exact version.');
    // Release packing replaces 0.0.0 outside this tree. Never infer a published version from notes or the caller.
    if (request.version && request.version !== version) {
      const message = `Requested ${request.version}, but the ${source} engine declares ${version}. Use a matching build.`;
      return { ...failure(EXIT.UNAVAILABLE, 'EGRET_API_VERSION', message), source, version };
    }
    const installed = installation && installedEngine(installation);
    const entries = installed?.entries ?? readEntries(root, ['engine']);
    const modules = entries.map(row => row.entry);
    if (request.entry && !modules.includes(request.entry))
      return failure(
        EXIT.FAILED,
        'EGRET_API_MODULE',
        'Unknown public module ' + request.entry + '.',
        nearby(request.entry, modules)
      );
    return { ...inspect(installed?.root ?? root, entries, request, installed), source, version };
  } catch (error) {
    if (request.project) {
      const message = 'Check the installed @egret/engine declarations. ' + error.message;
      return failure(EXIT.FAILED, CODES.PREREQUISITE, message);
    }
    return failure(
      EXIT.FAILED,
      CODES.PREREQUISITE,
      `Check dependencies and run node tools/build.mjs. ${error.message}`
    );
  }
}

export function apiText(result) {
  if (!result.signatures) return resultText(result);
  const pin = result.version === '0.0.0' ? ' (unreleased placeholder)' : '';
  return [
    `${result.module} · ${result.name} · ${result.source} ${result.version}${pin}`,
    ...(result.declaredAs ? ['Declared as ' + result.declaredAs + '.'] : []),
    ...(result.publicConstructor === false ? ['No public constructor.'] : []),
    ...(result.typeOnly ? ['Type-only export.'] : []),
    ...(result.deprecated ? ['Deprecated: ' + result.deprecated] : []),
    ...result.signatures,
    ''
  ].join('\n');
}
