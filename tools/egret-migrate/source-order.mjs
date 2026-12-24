// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { indexProject } from './intake.mjs';
import { createInventoryProgram, loadTypeScript } from './semantic-usage.mjs';

/**
 * Finds what a name in a script leads to. The checker ties a global name that a declaration file also has, such as the
 * browser's Animation or Lock, to that file. On the page the script of the game defines the name, so the game counts.
 */
export function nameResolver(ts, checker, files) {
  const own = new Map();
  function add(name, declaration) {
    // A class whose name got lost is an error that the compiler tells. No name leads to it.
    if (!name) return;
    if (ts.isIdentifier(name)) own.set(name.text, [...(own.get(name.text) ?? []), declaration]);
    else for (const element of name.elements ?? []) if (ts.isBindingElement(element)) add(element.name, element);
  }
  for (const source of files.values())
    for (const node of ts.isExternalModule(source) ? [] : source.statements) {
      if (ts.canHaveModifiers(node) && ts.getModifiers(node)?.some(m => m.kind === ts.SyntaxKind.DeclareKeyword))
        continue;
      if (ts.isVariableStatement(node)) for (const one of node.declarationList.declarations) add(one.name, one);
      else if (ts.isClassDeclaration(node) || ts.isEnumDeclaration(node) || ts.isModuleDeclaration(node))
        add(node.name, node);
      else if (ts.isFunctionDeclaration(node) && node.body) add(node.name, node);
    }
  function isDeclaredGlobal(node) {
    if (!node?.getSourceFile().isDeclarationFile) return false;
    while (!ts.isSourceFile(node) && !ts.isModuleDeclaration(node)) node = node.parent;
    return ts.isSourceFile(node);
  }
  return function resolve(node) {
    let symbol =
      ts.isIdentifier(node) && ts.isShorthandPropertyAssignment(node.parent)
        ? checker.getShorthandAssignmentValueSymbol(node.parent)
        : checker.getSymbolAtLocation(node);
    if (symbol?.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    const access = ts.isPropertyAccessExpression(node.parent) && node.parent.name === node ? node.parent : node;
    if (ts.isPropertyAccessExpression(access)) {
      const { expression: base, name } = access;
      if (symbol || !(ts.isIdentifier(base) || ts.isPropertyAccessExpression(base))) return symbol;
      return resolve(base)?.exports?.get(name.escapedText);
    }
    const declarations = ts.isIdentifier(node) ? own.get(node.text) : undefined;
    if (!declarations || !isDeclaredGlobal(symbol?.valueDeclaration)) return symbol;
    return {
      valueDeclaration: declarations.find(one => !ts.isModuleDeclaration(one)) ?? declarations[0],
      declarations,
      exports: new Map(declarations.flatMap(one => [...(checker.getSymbolAtLocation(one.name)?.exports ?? [])]))
    };
  };
}

/**
 * What each script needs from the others while it loads: `files` maps a name to its source file, and the result maps the
 * same names to the names they read. Code inside a method that nothing calls yet does not count.
 */
export function eagerReads(ts, checker, files) {
  const reads = new Map(),
    resolve = nameResolver(ts, checker, files);
  for (const [key, source] of files) {
    const refs = new Set();
    reads.set(key, refs);
    const invoked = new Set();
    const pending = [];
    // Follow direct initializers, including an immediately called function or
    // a named factory. Do not assume that a callback handed to another API runs.
    function invoke(callable) {
      if (!callable?.body || invoked.has(callable) || callable.asteriskToken) return;
      invoked.add(callable);
      for (const p of callable.parameters) if (p.initializer) pending.push(p.initializer);
      pending.push(callable.body);
    }
    function symbolAt(node) {
      if (!ts.isElementAccessExpression(node) || !ts.isStringLiteralLike(node.argumentExpression)) return resolve(node);
      const symbol = checker.getPropertyOfType(
        checker.getTypeAtLocation(node.expression),
        node.argumentExpression.text
      );
      return symbol?.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    }
    function readValue(symbol) {
      const decl = symbol?.valueDeclaration;
      if (!decl || ts.isModuleDeclaration(decl)) return;
      const target = decl.getSourceFile().fileName;
      if (target !== key && files.has(target)) refs.add(target);
      const getter = symbol.declarations?.find(d => ts.isGetAccessorDeclaration(d));
      if (getter) invoke(getter);
    }
    // Follow simple aliases without executing game code or looping on a cyclic assignment.
    function resolveValue(expression) {
      let target = ts.skipOuterExpressions(expression);
      const seen = new Set();
      while (!seen.has(target)) {
        seen.add(target);
        if (ts.isFunctionLike(target) || ts.isClassLike(target)) return target;
        const value = symbolAt(target)?.valueDeclaration;
        if (!value?.initializer) return value;
        target = ts.skipOuterExpressions(value.initializer);
      }
    }
    const constructed = new Set();
    function instantiate(expression) {
      const klass = resolveValue(expression);
      if (!klass || !ts.isClassLike(klass) || constructed.has(klass)) return;
      constructed.add(klass);
      for (const h of klass.heritageClauses ?? [])
        if (h.token === ts.SyntaxKind.ExtendsKeyword) for (const type of h.types) instantiate(type.expression);
      for (const member of klass.members) {
        if (
          ts.isPropertyDeclaration(member) &&
          member.initializer &&
          !ts.getModifiers(member)?.some(m => m.kind === ts.SyntaxKind.StaticKeyword)
        )
          eager(member.initializer);
        if (ts.isConstructorDeclaration(member)) invoke(member);
      }
    }
    function eager(node) {
      if (ts.isNewExpression(node)) instantiate(node.expression);
      if (ts.isCallExpression(node)) {
        const value = resolveValue(node.expression);
        if (value && ts.isFunctionLike(value)) invoke(value);
      }
      if (ts.isElementAccessExpression(node)) readValue(symbolAt(node));
      if (ts.isVariableDeclaration(node) && node.initializer && ts.isObjectBindingPattern(node.name)) {
        const receiver = checker.getTypeAtLocation(node.initializer);
        for (const binding of node.name.elements) {
          const key = binding.propertyName ?? binding.name;
          if (!binding.dotDotDotToken && (ts.isIdentifier(key) || ts.isStringLiteralLike(key)))
            readValue(checker.getPropertyOfType(receiver, key.text));
        }
      }
      if (
        ts.isTypeNode(node) ||
        ts.isInterfaceDeclaration(node) ||
        ts.isTypeAliasDeclaration(node) ||
        ts.isTypeOnlyImportOrExportDeclaration(node)
      )
        return;
      if (ts.canHaveModifiers(node) && ts.getModifiers(node)?.some(m => m.kind === ts.SyntaxKind.DeclareKeyword))
        return;
      if (ts.canHaveDecorators(node)) for (const decorator of ts.getDecorators(node) ?? []) eager(decorator.expression);
      if (ts.isClassLike(node)) {
        for (const h of node.heritageClauses ?? [])
          if (h.token === ts.SyntaxKind.ExtendsKeyword) for (const type of h.types) eager(type.expression);
        for (const member of node.members) eager(member);
        return;
      }
      if (ts.isFunctionLike(node) || ts.isPropertyDeclaration(node)) {
        if (node.name && ts.isComputedPropertyName(node.name)) eager(node.name.expression);
        if (
          ts.isPropertyDeclaration(node) &&
          node.initializer &&
          ts.getModifiers(node)?.some(m => m.kind === ts.SyntaxKind.StaticKeyword)
        )
          eager(node.initializer);
        return;
      }
      if (ts.isIdentifier(node)) {
        if (
          node.parent.name === node &&
          !ts.isPropertyAccessExpression(node.parent) &&
          !ts.isShorthandPropertyAssignment(node.parent)
        )
          return;
        readValue(symbolAt(node));
        return;
      }
      ts.forEachChild(node, eager);
    }
    ts.forEachChild(source, eager);
    while (pending.length) eager(pending.pop());
  }
  return reads;
}

// Reconstruct only a missing classic script list. Eager reads constrain the
// order, whereas references inside a method run later and can be cyclic.
export function inferSourceOrder(owner, read, limit, compiler) {
  const ts = loadTypeScript(compiler);
  function fail(code, message, details) {
    throw Object.assign(new Error(message), { code, details });
  }
  const names = [...indexProject(owner, { sourceOnly: true })]
    .filter(p => p.startsWith('src/') && p.endsWith('.ts') && !p.endsWith('.d.ts'))
    .sort();
  if (names.length > limit)
    fail('MIGRATE_SOURCE_LIMIT', 'The inferred program exceeds the source limit.', { count: names.length, limit });
  if (!names.length) fail('MIGRATE_SOURCE_ORDER', 'No executable scripts found under src/.');
  let total = 0;
  const sources = names.map(name => {
    const bytes = read(name).bytes;
    total += bytes.length;
    if (total > 64 * 1024 * 1024) fail('MIGRATE_INVENTORY_LIMIT', 'The inferred TypeScript program exceeds 64 MiB.');
    return { path: name, text: bytes.toString('utf8') };
  });
  const { program, files } = createInventoryProgram(ts, sources);
  const dependencies = new Map();
  for (const [key, source] of files) {
    const file = key.slice(1);
    const refs = new Set();
    dependencies.set(file, refs);
    if (program.getSyntacticDiagnostics(source).length)
      fail('MIGRATE_SOURCE_ORDER', 'Resolve syntax diagnostics before inferring script order.', { file });
    for (const ref of source.referencedFiles) {
      if (ref.fileName.endsWith('.d.ts')) continue;
      const resolved = path.posix.join(path.posix.dirname(file), ref.fileName);
      if (ref.fileName.includes('\\') || path.posix.isAbsolute(ref.fileName) || !files.has('/' + resolved))
        fail('MIGRATE_SOURCE_ORDER', 'Reference outside the admitted script set.', { file, reference: ref.fileName });
      refs.add(resolved);
    }
  }
  for (const [key, read] of eagerReads(ts, program.getTypeChecker(), files))
    for (const target of read) dependencies.get(key.slice(1)).add(target.slice(1));
  // Stable tie breaking is important for reproducible builds on all hosts.
  const ordered = [];
  const remaining = new Set(names);
  while (remaining.size) {
    let progress = false;
    for (const name of remaining) {
      if ([...dependencies.get(name)].some(n => remaining.has(n))) continue;
      remaining.delete(name);
      ordered.push(name);
      progress = true;
    }
    if (!progress) {
      const trace = [];
      let file = remaining.values().next().value;
      while (!trace.includes(file)) {
        trace.push(file);
        file = [...dependencies.get(file)].find(n => remaining.has(n));
      }
      fail('MIGRATE_SOURCE_ORDER_CYCLE', 'Review the eager dependencies and supply an explicit source order.', {
        cycle: [...trace.slice(trace.indexOf(file)), file]
      });
    }
  }
  return {
    mode: 'inferred',
    compiler: ts.version,
    ordered,
    edges: [...dependencies.values()].reduce((n, deps) => n + deps.size, 0)
  };
}
