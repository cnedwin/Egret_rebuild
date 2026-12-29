// SPDX-License-Identifier: Apache-2.0
/**
 * Brings the script libraries of a classic project along as modules. The text of a library stays as it is. Around it
 * stands what a page used to give it: `this` is the page, and what it declares for everybody is exported by name.
 */
import path from 'node:path';
import vm from 'node:vm';

/**
 * The names that a declaration file gives to the whole page, and the file with those names exported. Declarations that
 * are a module already stay as they are, and `gives` is what the page knows by the name: all of it, or its default.
 * `isPage(name)` tells an interface of the browser, which is added to where it stands.
 */
export function exportedTypes(ts, text, { file = 'library.d.ts', isPage = () => false } = {}) {
  const source = ts.createSourceFile(file, text.replace(/^\uFEFF/, ''), ts.ScriptTarget.Latest, true),
    names = new Set(),
    edits = [];
  let isModule = false;
  const called = source.statements.filter(ts.isNamespaceExportDeclaration).map(node => node.name.text);
  if (called.length)
    return {
      names: called,
      text: source.text,
      gives: source.statements.some(one => ts.isExportAssignment(one) && one.isExportEquals) ? 'default' : '*'
    };
  for (const node of source.statements) {
    if (ts.isExportAssignment(node) || ts.isExportDeclaration(node) || ts.isImportDeclaration(node)) {
      isModule = true;
      continue;
    }
    // Quoted modules and additions to the page keep their meaning only in a file that is no module.
    if (ts.isModuleDeclaration(node) && (ts.isStringLiteral(node.name) || node.name.text === 'global')) continue;
    const marks = node.modifiers ?? [],
      exported = marks.some(one => one.kind === ts.SyntaxKind.ExportKeyword);
    if (exported) isModule = true;
    const list = ts.isVariableStatement(node)
      ? node.declarationList.declarations.map(one => one.name)
      : node.name
        ? [node.name]
        : [];
    const isValue =
      ts.isVariableStatement(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isEnumDeclaration(node) ||
      (ts.isModuleDeclaration(node) && holdsValues(ts, node));
    if (isValue) for (const name of list) if (ts.isIdentifier(name)) names.add(name.text);
    if (ts.isInterfaceDeclaration(node) && isPage(node.name.text))
      edits.push([node.getStart(source), 'declare global {\n'], [node.getEnd(), '\n}']);
    else if (!exported && list.length) edits.push([node.getStart(source), 'export ']);
  }
  let made = source.text;
  if (!isModule && edits.some(([, words]) => words === 'export '))
    for (const [at, words] of edits.reverse()) made = made.slice(0, at) + words + made.slice(at);
  return { names: [...names], text: made };
}

function holdsValues(ts, node) {
  if (!node.body) return false;
  if (ts.isModuleDeclaration(node.body)) return holdsValues(ts, node.body);
  return node.body.statements.some(
    one =>
      !ts.isInterfaceDeclaration(one) &&
      !ts.isTypeAliasDeclaration(one) &&
      !(ts.isModuleDeclaration(one) && !holdsValues(ts, one))
  );
}

/** Names that a script declares at its outermost place, or sets on the page. `loose` takes those it sets undeclared. */
export function declaredNames(ts, text, loose = new Set()) {
  const source = ts.createSourceFile('library.js', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS),
    names = new Set();
  for (const node of source.statements) {
    for (
      let at = node.expression;
      at && ts.isBinaryExpression(at) && at.operatorToken.kind === ts.SyntaxKind.EqualsToken;
      at = at.right
    )
      if (ts.isIdentifier(at.left)) loose.add(at.left.text);
    if (ts.isVariableStatement(node))
      for (const one of node.declarationList.declarations) if (ts.isIdentifier(one.name)) names.add(one.name.text);
    if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) names.add(node.name.text);
  }
  for (const name of names) loose.delete(name);
  for (const name of loose) names.add(name);
  for (const [, , dotted, quoted] of text.matchAll(
    /\b(window|self|globalThis)(?:\.([A-Za-z_$][\w$]*)|\[\s*["']([A-Za-z_$][\w$]*)["']\s*\])\s*=(?!=)/g
  ))
    names.add(dotted ?? quoted);
  return names;
}

/** Whether a library is an addition to the classic engine: its work has to be made anew. */
export const needsClassicEngine = text =>
  /(?<![\w$."'])(?:egret|eui|RES|dragonBones)\s*\.\s*[A-Za-z_$]/.test(text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ''));

/**
 * `scripts` are the texts of a library in the order they are loaded, and `names` what it gives to the page. `before` are
 * the libraries it asks for, as addresses to import, and `shared` the names that a later one looks for on the page.
 * `loose` are the names that it sets without a declaration, which no module may do. `isPlugin` tells a script that Cocos
 * loads ahead of the game: it finds no loader of modules there, so that it gives itself to the page, and it finds the page
 * under all of its names.
 */
export function libraryModule({
  title,
  scripts,
  names,
  before = [],
  shared = new Set(),
  loose = [],
  isPlugin = false,
  say = en => en
}) {
  const text = scripts
      .map(one =>
        one
          .replace(/^\uFEFF/, '')
          .replace(/\r\n?/g, '\n')
          .trimEnd()
      )
      .join('\n;\n'),
    list = names.filter(name => /^[A-Za-z_$][\w$]*$/.test(name));
  let trouble;
  try {
    new vm.Script(`'use strict';(function () {\n${text}\n});`);
  } catch (error) {
    trouble = say(
      `${title} does not run as a module: ${error.message}`,
      `${title} 变成模块后不能运行：${error.message}`
    );
  }
  if (/\(\s*function\s*\(\s*\)\s*\{\s*return this;?\s*\}/.test(text))
    trouble ??= say(
      `${title} asks a function of its own for the page, as \`this\`, which a module does not give it. Say \`globalThis\` there.`,
      `${title} 用自己的函数取 \`this\` 当作整个页面，变成模块后取不到。请把那里改成 \`globalThis\`。`
    );
  // The names of this file itself must not hide those that the library looks for on the page.
  const made = [
    `// ${title}, as the original carried it. Its text between the marks is unchanged.`,
    ...before.map(from => `import '${from}';`),
    // A file may hold several libraries, and each of them hands itself over.
    'const _handed = [{}];',
    'const _module = { get exports() { return _handed[_handed.length - 1]; }, set exports(one) { _handed.push(one); } };',
    isPlugin
      ? 'const _own = (function (self, window, global, module, exports, require, define) { return function () {'
      : 'const _own = function (module, exports) {',
    ...(loose.length ? [`  var ${loose.join(', ')};`] : []),
    '  // ---- the library ----',
    text,
    '  // ---- the end of the library ----',
    `  return { ${list.map(name => `${name}: typeof ${name} === 'undefined' ? undefined : ${name}`).join(', ')} };`,
    isPlugin
      ? '}.call(this); }).call(globalThis, globalThis, globalThis, globalThis);'
      : '}.call(globalThis, _module, _module.exports);',
    `const _names = [${list.map(name => `'${name}'`).join(', ')}],`,
    '  _known = name => _own[name] ?? _handed.map(one => one?.[name]).filter(one => one !== undefined).pop() ?? globalThis[name],',
    // Many a library is itself what it gives to a loader of modules.
    '  _lost = _names.filter(name => _known(name) === undefined),',
    `  _whole = _lost.length === 1 ? _lost[0] : _lost.find(name => name.toLowerCase() === '${title.toLowerCase().replace(/[^\w.-]/g, '')}'),`,
    `  _given = [..._handed.slice(1), _handed[0]].filter(one => typeof one === 'function' || Object.keys(one ?? {}).length),`,
    '  _alone = _given.find(one => _names.every(name => _known(name) !== one)) ?? _given[0],',
    '  _find = name => _known(name) ?? _given.find(one => one.name === name) ?? (name === _whole ? _alone : undefined);',
    ...list.map(name => `const lib_${name} = _find('${name}');`),
    ...list.filter(name => shared.has(name)).map(name => `globalThis.${name} ??= lib_${name};`),
    `export { ${list.map(name => `lib_${name} as ${name}`).join(', ')} };`,
    ''
  ].join('\n');
  return { text: made, trouble };
}

export const libraryName = key =>
  path.posix
    .basename(key)
    .replace(/(?:\.min)?\.js$/, '')
    .replace(/[^\w.-]+/g, '-');
