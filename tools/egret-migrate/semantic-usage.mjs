// SPDX-License-Identifier: Apache-2.0
import { logicalPath } from '../lib/file-identity.mjs';
import { namespaces } from './compatibility.mjs';

const globals = new Set(['window', 'globalThis']);

// A reference directive or an import may resolve only to another supplied source.
// Never delegate missing files, project options, plugins or libraries to ts.sys.
function createInventoryProgram(ts, sources) {
  const files = new Map();
  for (const { path, text } of sources) {
    const name = '/' + logicalPath(path);
    if (files.has(name)) throw new TypeError('Duplicate semantic source: ' + path);
    files.set(name, ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true));
  }
  const options = {
    noLib: true,
    noEmit: true,
    types: [],
    typeRoots: [],
    target: ts.ScriptTarget.Latest,
    moduleResolution: ts.ModuleResolutionKind.Node10
  };
  const host = {
    getCurrentDirectory: () => '/',
    getDefaultLibFileName: () => 'lib.d.ts',
    getCanonicalFileName: name => name,
    getNewLine: () => '\n',
    useCaseSensitiveFileNames: () => true,
    getSourceFile: name => files.get(name),
    fileExists: name => files.has(name),
    readFile: name => files.get(name)?.text,
    writeFile() {
      throw new Error('Semantic inventory cannot emit files.');
    }
  };
  return { program: ts.createProgram([...files.keys()], options, host), files };
}

function position(source, offset) {
  const pos = source.getLineAndCharacterOfPosition(offset);
  return { file: source.fileName.slice(1), line: pos.line + 1, column: pos.character + 1 };
}

/** Inspect runtime references in the selected source snapshot, without executing game code. */
export function collectSemanticUses(ts, sources) {
  if (
    !/^5\.9\./.test(ts?.version) ||
    typeof ts.createProgram !== 'function' ||
    typeof ts.createSourceFile !== 'function'
  ) {
    throw new TypeError('Semantic inventory requires the TypeScript 5.9.3 compiler API.');
  }
  const { program, files } = createInventoryProgram(ts, sources);
  const checker = program.getTypeChecker();
  const uses = [],
    diagnostics = [];
  const aliases = new Map(),
    strings = new Map();

  function declaration(symbol) {
    if (!symbol) return;
    if (symbol.flags & ts.SymbolFlags.Alias) {
      const alias = symbol.declarations?.[0];
      if (alias && ts.isTypeOnlyImportOrExportDeclaration(alias)) return;
      if (alias && ts.isImportEqualsDeclaration(alias)) return alias;
      symbol = checker.getAliasedSymbol(symbol);
    }
    return symbol.valueDeclaration;
  }

  // Fold a bounded subset of string expressions. Memoize misses as well, including
  // recursive declarations. Never evaluate a call or trust an asserted literal type.
  function constant(expression, depth = 0) {
    if (!expression || depth > 48) return;
    const node = ts.skipOuterExpressions(expression);
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isIdentifier(node)) {
      const d = declaration(checker.getSymbolAtLocation(node));
      if (!d || !ts.isVariableDeclaration(d) || !(d.parent.flags & ts.NodeFlags.Const)) return;
      if (!strings.has(d)) {
        strings.set(d, undefined);
        strings.set(d, constant(d.initializer, depth + 1));
      }
      return strings.get(d);
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const left = constant(node.left, depth + 1),
        right = constant(node.right, depth + 1);
      if (left !== undefined && right !== undefined && left.length + right.length <= 1024) return left + right;
    }
    if (ts.isTemplateExpression(node)) {
      let text = node.head.text;
      for (const part of node.templateSpans) {
        const value = constant(part.expression, depth + 1);
        if (value === undefined || text.length + value.length + part.literal.text.length > 1024) return;
        text += value + part.literal.text;
      }
      return text;
    }
  }

  const access = node => ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node);
  const key = node => (ts.isPropertyAccessExpression(node) ? node.name.text : constant(node.argumentExpression));
  const bindingKey = node => (ts.isComputedPropertyName(node) ? constant(node.expression) : node.text);

  // A mutable name is reliable only if the entire snapshot has no other writes.
  // Bind by declaration identity so a write in an unrelated scope is harmless.
  const reassigned = new Set();
  const qualifiedImports = new Set();
  function index(node) {
    if (ts.isIdentifier(node) && ts.isAssignmentTarget(node)) {
      const d = declaration(checker.getSymbolAtLocation(node));
      if (d) reassigned.add(d);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isQualifiedName(node.moduleReference)) {
      qualifiedImports.add(node.name.text);
    }
    ts.forEachChild(node, index);
  }
  for (const file of files.values()) if (!file.isDeclarationFile) index(file);

  // Keep namespace aliases and first-member aliases separate. Treating arbitrary
  // receivers as namespaces would count egret.Event.ADDED a second time.
  function property(base, name) {
    if (globals.has(base) && namespaces.has(name)) return name;
    if (namespaces.has(base)) return { ns: base, member: name };
  }

  function owner(expression) {
    if (!expression) return;
    let node = ts.skipOuterExpressions(expression);
    if (access(node)) {
      const ns = key(node);
      if (namespaces.has(ns) && globals.has(owner(node.expression))) return ns;
      return;
    }
    if (!ts.isIdentifier(node)) return;
    // Follow simple aliases iteratively. Cache a provisional miss to break cycles,
    // then propagate the final binding (or a conservative miss) back up the chain.
    const chain = [];
    let ref;
    while (ts.isIdentifier(node)) {
      const symbol = checker.getSymbolAtLocation(node);
      if (
        (namespaces.has(node.text) || globals.has(node.text)) &&
        (!symbol?.declarations?.length || symbol.valueDeclaration?.flags & ts.NodeFlags.Ambient)
      ) {
        ref = node.text;
        break;
      }
      const d = declaration(symbol);
      if (!d || aliases.has(d)) {
        ref = aliases.get(d);
        break;
      }
      aliases.set(d, undefined);
      chain.push(d);
      if (ts.isBindingElement(d) && ts.isObjectBindingPattern(d.parent) && !d.dotDotDotToken) {
        ref = property(owner(d.parent.parent.initializer), bindingKey(d.propertyName ?? d.name));
        break;
      }
      const value = ts.isVariableDeclaration(d)
        ? d.initializer
        : ts.isImportEqualsDeclaration(d)
          ? d.moduleReference
          : undefined;
      if (!value) break;
      node = ts.skipOuterExpressions(value);
      if (ts.isQualifiedName(node)) ref = property(owner(node.left), node.right.text);
      else if (access(node)) ref = property(owner(node.expression), key(node));
    }
    for (const d of chain.reverse()) {
      const ns = ref?.ns ?? ref;
      if (reassigned.has(d) && namespaces.has(ns)) ref = { ns, member: undefined };
      aliases.set(d, ref);
    }
    return ref;
  }

  // Look ahead only within the same access chain. A call changes the receiver.
  function record(origin, node, { ns, member }, requireStandalone = false) {
    const file = origin.getSourceFile();
    const start = origin.getStart(file) + (ts.isStringLiteralLike(origin) ? 1 : 0);
    const use = { ns, member, ...position(file, start) };
    if (member !== undefined) {
      const parts = [];
      while (node.parent?.expression === node) {
        node = node.parent;
        if (ts.isOuterExpression(node)) continue;
        if (!access(node)) break;
        if (requireStandalone) return;
        const part = key(node);
        if (part === undefined) {
          if (!parts.length) use.dynamicSuffix = true;
          break;
        }
        parts.push(part);
      }
      if (parts.length) use.suffix = parts;
    }
    uses.push(use);
  }

  // A binding reads its source key, not the local variable receiving it. A
  // destructured class member stands for the entire access (e.g. Event.ADDED).
  const destructured = new WeakSet();
  function recordBindings(pattern, ref) {
    const file = pattern.getSourceFile();
    for (const item of pattern.elements) {
      const prop = item.propertyName ?? item.name;
      const name = item.dotDotDotToken ? undefined : bindingKey(prop);
      const where = position(file, prop.getStart(file));
      if (ref.ns) {
        uses.push({ ...ref, ...where, ...(name === undefined ? { dynamicSuffix: true } : { suffix: [name] }) });
      } else if (name !== undefined && ts.isObjectBindingPattern(item.name) && item.name.elements.length) {
        recordBindings(item.name, { ns: ref, member: name });
      } else {
        uses.push({ ns: ref, member: name, ...where });
      }
    }
  }

  function visit(node) {
    if (node.flags & ts.NodeFlags.Ambient || (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node))) return;
    if (ts.isHeritageClause(node) && (node.token !== ts.SyntaxKind.ExtendsKeyword || !ts.isClassLike(node.parent)))
      return;
    if (destructured.has(node)) {
      // Keep independent expressions inside computed keys visible.
      ts.forEachChild(node, visit);
      return;
    }
    if (access(node)) {
      const root = ts.skipOuterExpressions(node.expression);
      const ref = owner(root);
      if (namespaces.has(ref)) {
        const origin = ts.isPropertyAccessExpression(root)
          ? root.name
          : ts.isElementAccessExpression(root)
            ? root.argumentExpression
            : root;
        record(origin, node, { ns: ref, member: key(node) });
      } else if (ref?.ns) {
        record(root, root, ref);
      }
    } else if (ts.isIdentifier(node) && qualifiedImports.has(node.text) && ts.isInExpressionContext(node)) {
      const d = declaration(checker.getSymbolAtLocation(node));
      if (d && ts.isImportEqualsDeclaration(d)) {
        // A qualified import used solely in annotations is erased.
        const ref = owner(node);
        if (ref?.ns) record(node, node, ref, true);
      }
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isObjectBindingPattern(node.name) &&
      node.initializer &&
      node.name.elements.length
    ) {
      const value = ts.skipOuterExpressions(node.initializer);
      const ref = owner(value) ?? (access(value) ? property(owner(value.expression), key(value)) : undefined);
      if (namespaces.has(ref) || ref?.member !== undefined) {
        recordBindings(node.name, ref);
        destructured.add(value);
      } else if (ref?.ns && ts.isIdentifier(value)) {
        record(value, value, ref);
        destructured.add(value);
      }
    }
    ts.forEachChild(node, visit);
  }

  // Dependency order can differ from project order, especially for ES imports.
  for (const file of files.values()) {
    for (const diagnostic of program.getSyntacticDiagnostics(file)) {
      diagnostics.push({
        ...position(file, diagnostic.start ?? 0),
        code: 'TS' + diagnostic.code,
        message: ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')
      });
    }
    if (!file.isDeclarationFile) visit(file);
  }
  return { uses, diagnostics };
}
