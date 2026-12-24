// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Script } from 'node:vm';
import { hash } from './inspect.mjs';
import { eagerReads, nameResolver } from './source-order.mjs';

/** Folders of a classic project that hold tools and output, whatever its tsconfig.json includes. */
const notSources = /^(?:bin-debug|bin-release|node_modules|scripts|template)\//;
/** A path that leads out of the project, or to another drive. */
const isOutside = key => /^(?:\.\.\/|[a-z]:)/i.test(key);
const reflectHelper = `var __reflect = (this && this.__reflect) || function (type, name, interfaces) {
    type.__class__ = name;
    interfaces = (interfaces || []).concat(name);
    type.__types__ = type.__types__ ? interfaces.concat(type.__types__) : interfaces;
};
`;

const posix = file => file.split(path.sep).join('/');
const lines = text => text.split('\n').length;

/** The TypeScript package that compiles the sources: any 5.x release, which still writes ES5 scripts. */
export function loadClassicTypeScript(file) {
  const bytes = fs.readFileSync(file);
  const ts = createRequire(import.meta.url)(file);
  if (typeof ts.createProgram !== 'function' || typeof ts.version !== 'string') return null;
  return { ts, directory: path.dirname(file), version: ts.version, sha256: hash(bytes) };
}

function interfacesOf(ts, checker, declaration, found = new Set()) {
  const clauses = declaration.heritageClauses ?? [];
  const named = ts.isClassLike(declaration)
    ? clauses.filter(clause => clause.token === ts.SyntaxKind.ImplementsKeyword)
    : clauses;
  for (const { expression } of named.flatMap(clause => clause.types)) {
    const symbol = checker.getSymbolAtLocation(expression);
    const target = symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    const parent = target?.declarations?.find(ts.isInterfaceDeclaration);
    if (!parent) continue;
    interfacesOf(ts, checker, parent, found);
    found.add(checker.getFullyQualifiedName(target));
  }
  return found;
}

/**
 * What the classic compiler added to every class: its name and its interfaces, which `egret.is`, `egret.getDefinitionByName`
 * and the skin parser read. `DEBUG` and `RELEASE` become the constants of the chosen build.
 */
function classicSyntax(ts, checker, release) {
  const constants = new Map([
    ['DEBUG', !release],
    ['RELEASE', release]
  ]);
  return context => source => {
    const { factory } = context;
    const literal = name => (constants.get(name) ? factory.createTrue() : factory.createFalse());
    function isConstant(node) {
      if (!ts.isIdentifier(node) || !constants.has(node.text)) return false;
      const { parent } = node;
      if (
        ts.isTypeNode(parent) ||
        ts.isQualifiedName(parent) ||
        (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
        (parent.name === node && !ts.isShorthandPropertyAssignment(parent))
      )
        return false;
      const symbol = ts.isShorthandPropertyAssignment(parent)
        ? checker.getShorthandAssignmentValueSymbol(parent)
        : checker.getSymbolAtLocation(node);
      return (symbol?.declarations ?? []).every(declaration => declaration.getSourceFile().isDeclarationFile);
    }
    function reflect(node) {
      const symbol = checker.getSymbolAtLocation(node.name);
      const args = [
        factory.createPropertyAccessExpression(factory.createIdentifier(node.name.text), 'prototype'),
        factory.createStringLiteral(symbol ? checker.getFullyQualifiedName(symbol) : node.name.text)
      ];
      const interfaces = [...interfacesOf(ts, checker, node)];
      if (interfaces.length)
        args.push(factory.createArrayLiteralExpression(interfaces.map(name => factory.createStringLiteral(name))));
      return factory.createExpressionStatement(
        factory.createCallExpression(factory.createIdentifier('__reflect'), undefined, args)
      );
    }
    function visit(node) {
      if (ts.isShorthandPropertyAssignment(node) && isConstant(node.name))
        return factory.createPropertyAssignment(node.name.text, literal(node.name.text));
      if (isConstant(node)) return literal(node.text);
      const next = ts.visitEachChild(node, visit, context);
      if (
        ts.isClassDeclaration(node) &&
        node.name &&
        !node.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.DeclareKeyword)
      )
        return [next, reflect(node)];
      return next;
    }
    const next = ts.visitEachChild(source, visit, context);
    return next;
  };
}

/** The classic compiler left the accessors of a class enumerable, and the skin parser lists them with Object.keys. */
function enumerableAccessors(ts) {
  return context => source => {
    const { factory } = context;
    function visit(node) {
      const next = ts.visitEachChild(node, visit, context);
      return ts.isPropertyAssignment(next) &&
        next.pos < 0 &&
        next.name.text === 'enumerable' &&
        next.initializer.kind === ts.SyntaxKind.FalseKeyword
        ? factory.updatePropertyAssignment(next, next.name, factory.createTrue())
        : next;
    }
    return ts.visitNode(source, visit);
  };
}

function compilerOptions(ts, configured) {
  const target = configured.target ?? ts.ScriptTarget.ES5;
  return {
    target: target < ts.ScriptTarget.ES5 ? ts.ScriptTarget.ES5 : target,
    lib: configured.lib,
    module: ts.ModuleKind.None,
    experimentalDecorators: true,
    emitDecoratorMetadata: configured.emitDecoratorMetadata,
    downlevelIteration: configured.downlevelIteration,
    allowJs: configured.allowJs,
    preserveConstEnums: configured.preserveConstEnums,
    removeComments: configured.removeComments,
    useDefineForClassFields: false,
    strict: false,
    alwaysStrict: false,
    skipLibCheck: true,
    skipDefaultLibCheck: true,
    ignoreDeprecations: '5.0',
    newLine: ts.NewLineKind.LineFeed,
    types: [],
    noEmitOnError: false,
    outDir: '/bin-debug'
  };
}

/** Puts `names` in an order that satisfies `needs`, staying as close to the given order as it can. */
function arrange(names, extended, read) {
  const left = new Set(names),
    ordered = [],
    cycles = [];
  const ready = (name, needs) => ![...needs.get(name)].some(other => other !== name && left.has(other));
  while (left.size) {
    const rest = [...left];
    let next = rest.find(name => ready(name, extended) && ready(name, read));
    if (!next) {
      // Initializers that read each other: only the parent classes are certain to be needed first.
      next = rest.find(name => ready(name, extended));
      if (!next) {
        cycles.push(rest);
        break;
      }
    }
    left.delete(next);
    ordered.push(next);
  }
  return { ordered, cycles };
}

/**
 * The place of each source's script in bin-debug. One from outside the project goes to a folder of its own there, and
 * never takes the place of one from inside.
 */
function scriptPlaces(keys) {
  const inside = keys.filter(key => !isOutside(key)),
    root = inside.every(key => key.startsWith('src/')) ? 'src/' : '',
    places = new Map(),
    used = new Set();
  for (const key of new Set([...inside, ...keys])) {
    const way = isOutside(key)
      ? 'outside/' + key.replace(/^(?:\.\.\/|([a-z]):)/i, '$1').replaceAll('../', 'up/')
      : key.slice(root.length);
    const name = 'bin-debug/' + way.replace(/\.[jt]sx?$/, '');
    let place = name;
    for (let n = 2; used.has(place.toLowerCase()); n++) place = name + '-' + n;
    used.add(place.toLowerCase());
    places.set(key, place + '.js');
  }
  return places;
}

/**
 * The sources that the last classic build listed, in its order. It named the scripts below src, below the project or,
 * with sources from outside, below the folder that all of them share.
 */
function listedSources(files, listed) {
  const named = new Map(),
    folders = [...files.values()].map(file => file.fileName.split('/').slice(0, -1));
  let shared = 0;
  while (shared < folders[0].length && folders.every(steps => steps[shared] === folders[0][shared])) shared++;
  const names = [
    key => key.replace(/^src\//, ''),
    key => key,
    (_key, file) => file.fileName.split('/').slice(shared).join('/')
  ];
  for (const name of names)
    for (const [key, file] of files) {
      const script = name(key, file).replace(/\.[jt]sx?$/, '');
      if (!named.has(script)) named.set(script, key);
    }
  return [...new Set(listed.map(script => named.get(script)).filter(key => key !== undefined))];
}

/**
 * Compiles a classic project's TypeScript into one plain script for each source, in the order the page loads them.
 * `listed` is the order its manifest.json gives, as names in bin-debug. `loaded` are scripts that the page loads itself,
 * which a project that compiles JavaScript along must not get twice. Types are not judged: the project compiled before.
 * With `maps`, every script also brings the source map that leads back to its source.
 */
export function compileClassicSources({
  compiler,
  owner,
  declarations = [],
  loaded = [],
  listed = [],
  release = false,
  maps = false
}) {
  const { ts, directory } = compiler,
    problems = [],
    notes = [];
  const configFile = path.join(owner, 'tsconfig.json');
  const read = fs.existsSync(configFile)
    ? ts.parseConfigFileTextToJson('tsconfig.json', ts.sys.readFile(configFile))
    : { config: { compilerOptions: { target: 'es5' }, include: ['src', 'libs'] } };
  if (read.error)
    problems.push({
      code: 'PORT_TSCONFIG',
      path: 'tsconfig.json',
      message: ts.flattenDiagnosticMessageText(read.error.messageText, ' ')
    });
  const parsed = ts.parseJsonConfigFileContent(read.config ?? {}, ts.sys, owner);
  const keyOf = file => posix(path.relative(owner, path.resolve(file)));
  const placed = new Set(loaded.map(file => path.resolve(file)));
  const roots = parsed.fileNames.filter(file => {
    const key = keyOf(file);
    if (notSources.test(key) || !/\.[jt]sx?$/.test(key)) return false;
    return !/\.jsx?$/.test(key) || !(key.startsWith('libs/modules/') || placed.has(path.resolve(file)));
  });
  for (const file of declarations) if (!roots.some(root => path.resolve(root) === path.resolve(file))) roots.push(file);

  const options = compilerOptions(ts, parsed.options);
  if (maps) options.sourceMap = true;
  const host = ts.createCompilerHost(options);
  host.getDefaultLibLocation = () => directory;
  host.getDefaultLibFileName = choice => path.join(directory, ts.getDefaultLibFileName(choice));
  host.getCurrentDirectory = () => owner;
  const program = ts.createProgram(roots, options, host);
  const checker = program.getTypeChecker();
  const sources = program
    .getSourceFiles()
    .filter(file => !file.isDeclarationFile && !/(?:^|\/)node_modules\//.test(keyOf(file.fileName)));
  if (!sources.length) {
    problems.push({ code: 'PORT_SOURCES', path: 'src', message: 'tsconfig.json includes no TypeScript source.' });
    return { scripts: [], problems, notes };
  }
  const files = new Map(sources.map(file => [keyOf(file.fileName), file])),
    places = scriptPlaces([...files.keys()]);

  for (const [key, file] of files) {
    if (ts.isExternalModule(file))
      problems.push({
        code: 'PORT_SOURCE_MODULE',
        path: key,
        message: 'An import or export statement makes this source a module, which a classic page cannot load.'
      });
    const broken = program.getSyntacticDiagnostics(file);
    if (broken.length)
      notes.push({
        code: 'PORT_SOURCE_SYNTAX',
        path: key + ':' + (file.getLineAndCharacterOfPosition(broken[0].start).line + 1),
        message: ts.flattenDiagnosticMessageText(broken[0].messageText, ' ')
      });
  }

  // The order of the last classic build stands while it still names every source and defines each parent class first.
  const extended = new Map([...files.keys()].map(key => [key, new Set()])),
    resolve = nameResolver(ts, checker, files);
  for (const [key, file] of files) {
    (function scan(node) {
      if (ts.isClassDeclaration(node))
        for (const clause of node.heritageClauses ?? [])
          if (clause.token === ts.SyntaxKind.ExtendsKeyword)
            for (const { expression } of clause.types) {
              const parent = resolve(expression)?.valueDeclaration?.getSourceFile();
              if (parent && parent !== file && files.has(keyOf(parent.fileName)))
                extended.get(key).add(keyOf(parent.fileName));
            }
      if (ts.isSourceFile(node) || ts.isModuleDeclaration(node) || ts.isModuleBlock(node)) ts.forEachChild(node, scan);
    })(file);
  }
  const known = listedSources(files, listed),
    fresh = [...files.keys()].filter(key => !known.includes(key)).sort();
  const at = new Map(known.map((key, index) => [key, index]));
  let order = known,
    ordering = 'manifest';
  if (fresh.length || known.some(key => [...extended.get(key)].some(parent => at.get(parent) > at.get(key)))) {
    const eager = eagerReads(ts, checker, new Map(sources.map(file => [file.fileName, file])));
    const reads = new Map([...eager].map(([name, targets]) => [keyOf(name), new Set([...targets].map(keyOf))]));
    const { ordered, cycles } = arrange([...known, ...fresh], extended, reads);
    ordering = 'dependencies';
    order = ordered;
    for (const cycle of cycles)
      problems.push({
        code: 'PORT_SOURCE_CYCLE',
        path: cycle[0],
        message: 'These sources extend classes of each other, so no order can load them.',
        files: cycle.slice(0, 20)
      });
    if (known.length && fresh.length)
      notes.push({
        code: 'PORT_MANIFEST_STALE',
        path: 'manifest.json',
        message: `${fresh.length} of ${files.size} sources are missing from the script list, so the order was worked out again.`
      });
  }

  const written = new Map(),
    mapped = new Map();
  program.emit(
    undefined,
    (name, text, _bom, _error, from) => {
      if (from?.length !== 1) return;
      if (name.endsWith('.js.map')) mapped.set(keyOf(from[0].fileName), text);
      else if (name.endsWith('.js'))
        written.set(keyOf(from[0].fileName), maps ? text.replace(/\/\/# sourceMappingURL=.*\s*$/, '') : text);
    },
    undefined,
    false,
    { before: [classicSyntax(ts, checker, release)], after: [enumerableAccessors(ts)] }
  );
  const scripts = [];
  for (const key of order) {
    let text = written.get(key) ?? '';
    if (/^\s*__reflect\(/m.test(text)) text = reflectHelper + text;
    try {
      new Script(text, { filename: key });
    } catch (error) {
      problems.push({ code: 'PORT_SOURCE_SYNTAX', path: key, message: error.message });
    }
    scripts.push({ source: key, key: places.get(key), text, ...(maps && { map: mapped.get(key) }) });
  }
  const errors = sources.flatMap(file => program.getSemanticDiagnostics(file).map(error => ({ ...error, file })));
  // A port travels with its record, so the folders of this computer stay out of it.
  const portable = file => {
    const key = keyOf(file);
    return files.has(key) || !isOutside(key) ? key : path.basename(file);
  };
  const told = ({ file, start = 0, code, messageText }) =>
    `${portable(file.fileName)}:${file.getLineAndCharacterOfPosition(start).line + 1} TS${code}: ` +
    ts
      .flattenDiagnosticMessageText(messageText, ' ')
      .replace(/\s+/g, ' ')
      .replace(/(\bimport\("|')((?:[a-z]:)?\/[^'"]+)/gi, (_all, before, at) => before + portable(at));
  return {
    scripts,
    problems,
    notes,
    compiled: {
      typescript: compiler.version,
      sha256: compiler.sha256,
      target: ts.ScriptTarget[options.target],
      sources: files.size,
      lines: sources.reduce((count, file) => count + lines(file.text), 0),
      order: ordering,
      typeErrors: errors.length,
      ...(errors.length && { firstTypeErrors: errors.slice(0, 20).map(told) })
    }
  };
}
