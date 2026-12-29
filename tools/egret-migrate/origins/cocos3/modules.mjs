// SPDX-License-Identifier: Apache-2.0
/**
 * Brings the scripts of a game of Cocos along. They are modules already: one that takes nothing from the engine goes on
 * where it stood, and the others are put down to be read. Node runs the sources of the new project by leaving their types
 * out, so what TypeScript itself adds to a program, as an enum, is written as the JavaScript that it stands for.
 */
import fs from 'node:fs';
import { isBuiltin } from 'node:module';
import path from 'node:path';
import { isFile, isFolder } from '../../classic-project.mjs';
import { declaredNames, exportedTypes, libraryModule, libraryName } from '../../rewrite/libraries.mjs';
import { keysUnder } from '../../rewrite/resources.mjs';
import { valueText } from '../../rewrite/tables.mjs';
import { secretsIn } from './assets.mjs';
import { readCocosProject, readJson } from './project.mjs';
import { COCOS3_WORDS } from './vocabulary.mjs';

const posix = file => file.split(path.sep).join('/'),
  plain = text => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'),
  isEngine = address => /^cc(?:\/|$)/.test(address),
  /** What the engine puts on the page, for scripts that import nothing. */
  isEngineName = name => /^(?:cc|sp|jsb|dragonBones)$/.test(name);

const isJavaScript = file => /\.[cm]?js$/.test(file);
/** Where a script of the original stands in the new project, without its ending. */
const inSource = file => `src/${file.replace(/^assets\//, '').replace(/\.[cm]?[jt]s$/, '')}`;

/**
 * What a script may ask for that no page of the original has to give it: what the platforms call their own, a loader of
 * modules, Node, the engine and its editor, and older browsers.
 */
const ELSEWHERE =
  /^(?:wx|tt|qq|ks|swan|my|qg|hbs|bl|GameGlobal|WeixinJSBridge|require|module|exports|define|System|global|process|Buffer|Editor\w*|cce|legacyCC|CocosEngine|_?CC_?[A-Z]\w*|__\w+|ActiveXObject|(?:webkit|moz|ms)(?:[A-Z]\w*)?)$/;

/** What a script may ask of the page or of a platform by itself, and what the new project has for it. */
const BETTER = [
  [
    /^(?:local|session)Storage$/,
    'These keep what they save in `localStorage` themselves. Let `wing.save` do that, and read an old save once',
    '这些文件自己读写 `localStorage`。请改用 `wing.save` 保存，并读一次老存档'
  ],
  [
    /^(?:wx|tt|qq|ks|swan|my|qg|hbs|bl)$/,
    'These call a platform, such as `wx`. The calls stay as they are, but write `globalThis.wx` for the bare name, which a page does not have',
    '这些文件调用平台的接口，例如 `wx`。调用不用改，只是直接写 `wx` 的地方要改成 `globalThis.wx`，因为网页里没有它'
  ],
  [
    /^(?:webkit)?AudioContext$/,
    'These make sounds with an `AudioContext` of their own. Let `drawSound` in `src/kit/tone.ts` make them, and they go quiet with the rest of the game',
    '这些文件自己开 `AudioContext` 合成声音。请改用 `src/kit/tone.ts` 的 `drawSound`，静音和切到后台时才会跟着游戏一起停'
  ]
];

/** The names that an import gives to its file. */
const namesIn = ({ importClause: { name, namedBindings: named } = {} }) =>
  [name, ...(named?.elements ?? [named]).map(one => one?.name)].filter(Boolean);

/** What the names in a program stand for. */
function createNames(ts, program) {
  const checker = program.getTypeChecker(),
    { Alias, Enum, Value } = ts.SymbolFlags,
    isBrowsers = one => program.isSourceFileDefaultLibrary(one.getSourceFile()),
    /** What is only told of, with `declare` or in declarations. Nothing of it is there when the program runs. */
    isTold = node => Boolean(node.flags & ts.NodeFlags.Ambient),
    /** Where something was declared that a file imports. */
    real = symbol => (symbol && symbol.flags & Alias ? checker.getAliasedSymbol(symbol) : symbol);
  return {
    ...{ checker, isTold, real },
    /** What a name stands for in its own file, also in `{ name }` and in `export { name }`. */
    symbolAt: node =>
      ts.isShorthandPropertyAssignment(node.parent)
        ? checker.getShorthandAssignmentValueSymbol(node.parent)
        : ts.isExportSpecifier(node.parent)
          ? checker.getExportSpecifierLocalTargetSymbol(node.parent)
          : checker.getSymbolAtLocation(node),
    hasValue: symbol => Boolean(real(symbol)?.flags & Value),
    /** Whether the game does not say what this is, so that the page has to have it. */
    isPages: symbol => !symbol || Boolean(symbol.declarations?.length && symbol.declarations.every(isTold)),
    isEnum: symbol => Boolean(symbol?.flags & Enum) && !isTold(symbol.declarations[0]),
    /** Whether a name stands in a type, and is gone when the program runs. */
    isType(node) {
      const at = ts.findAncestor(node, one => ts.isTypeNode(one) || ts.isStatement(one) || ts.isSourceFile(one)),
        isBase = at.parent?.token === ts.SyntaxKind.ExtendsKeyword && ts.isClassLike(at.parent.parent);
      return isTold(node) || (ts.isTypeNode(at) && !isBase);
    },
    /** Whether every browser has something by a name. */
    inBrowsers: (name, meaning = Value) =>
      Boolean(checker.resolveName(name, undefined, meaning, false)?.declarations?.some(isBrowsers))
  };
}

/**
 * What TypeScript itself adds to a program, as the JavaScript that it stands for. Each gives what changes in the text of
 * its file, as `[from, to, words]`.
 */
function createSpelling(ts, checker) {
  const indentOf = node => {
    const { text } = node.getSourceFile();
    return /^[^\S\n]*/.exec(text.slice(text.lastIndexOf('\n', node.getStart() - 1) + 1))[0];
  };
  return {
    /** An enum as an object, with a type of the same name. One that is `whole` tells what each number is called as well. */
    enumAs(node, isWhole) {
      const { name, members } = node,
        mark = node.modifiers?.some(one => one.kind === ts.SyntaxKind.ExportKeyword) ? 'export ' : '',
        gap = members.length && node.getText().includes('\n') ? `\n${indentOf(members[0])}` : ' ',
        numbers = new Map(),
        edits = members.map(one => {
          const value = checker.getConstantValue(one),
            said = one.initializer?.getText(),
            isPlain = !said || said === String(value) || ts.isLiteralExpression(one.initializer);
          if (isWhole && typeof value === 'number') numbers.set(value, one.name.text);
          return [one.name.end, one.end, `: ${valueText(value)}${isPlain ? '' : ` /* ${said} */`}`];
        }),
        called = [...numbers].map(([value, one]) => `${gap}${value < 0 ? `[${value}]` : value}: ${valueText(one)},`),
        keys = `keyof typeof ${name.text}`,
        type = `(typeof ${name.text})[${numbers.size ? `Exclude<${keys}, number>` : keys}]`;
      return [
        [node.getStart(), name.end, `${mark}const ${name.text} =`],
        [members.pos, members.pos, called.join('')],
        ...edits,
        [node.end, node.end, ` as const;\n${indentOf(node)}${mark}type ${name.text} = ${type};`]
      ];
    },

    /** Parameters that are fields as well, as the fields and the lines that fill them. */
    fieldsOf(node) {
      const given = node.parameters.filter(one => ts.isParameterPropertyDeclaration(one, node));
      if (!given.length) return [];
      const { text } = node.getSourceFile(),
        indent = indentOf(node),
        step = indent.repeat(2) || '  ',
        above = node.parent.members.find(ts.isConstructorDeclaration).getStart(undefined, true),
        fields = given.map(one => {
          const type = one.type?.getText() ?? checker.typeToString(checker.getTypeAtLocation(one), one);
          return `${text.slice(one.getStart(), one.name.end)}${one.questionToken ? '?' : ''}: ${type};\n${indent}`;
        }),
        begun = node.body.statements.find(
          one => ts.isExpressionStatement(one) && one.expression.expression?.kind === ts.SyntaxKind.SuperKeyword
        ),
        at = begun?.end ?? node.body.getStart() + 1,
        [blank] = /^[^\S\n]*/.exec(text.slice(at)),
        next = text[at + blank.length],
        lines = given.map(({ name }) => `\n${step}this.${name.text} = ${name.text};`);
      return [
        [above, above, fields.join('')],
        ...given.map(one => [one.getStart(), one.name.getStart(), '']),
        [at, at + blank.length, lines.join('') + (next === '\n' ? '' : `\n${next === '}' ? indent : step}`)]
      ];
    },

    /** `<any>window` as `(window as any)`. */
    assertionOf(node) {
      const [open, close] = ts.isParenthesizedExpression(node.parent) ? ['', ''] : ['(', ')'];
      return [
        [node.getStart(), node.expression.getStart(), open],
        [node.end, node.end, ` as ${node.type.getText()}${close}`]
      ];
    }
  };
}

/**
 * The names under which a script has the address of a server or a key to one. What is given to a call right away goes by
 * the name of that, as in `connect()`.
 */
function secretsOf(ts, source) {
  const found = [],
    nameOf = node => {
      const isCall = ts.isCallExpression(node) || ts.isNewExpression(node),
        isSet = ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken,
        at = isCall ? node.expression : isSet ? node.left : node,
        name = (ts.isIdentifier(at) ? at : at.name)?.text;
      return name && isCall ? `${name}()` : name;
    };
  (function look(node) {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node)) {
      const at = ts.findAncestor(node.parent, nameOf);
      found.push(...secretsIn(node.text, at && nameOf(at)));
    }
    ts.forEachChild(node, look);
  })(source);
  return [...new Set(found)];
}

/**
 * The names that scripts look for on the page and that nobody puts there, each with these scripts: no browser, no plugin,
 * whose texts are `plugins`, and no other script.
 */
function lostNames({ scripts, plugins, inBrowsers }) {
  const texts = scripts.map(one => one.source.text),
    /** Whether a call gets a name in quotes, as `Object.defineProperty(window, 'GameData', …)` does. */
    isPassedIn = (text, name) => new RegExp(`[(,]\\s*["'\`]${RegExp.escape(name)}["'\`]`).test(text),
    isGiven = name =>
      inBrowsers(name) ||
      isEngineName(name) ||
      ELSEWHERE.test(name) ||
      // It may put the name on the page in its own way.
      plugins.some(text => isIn(text, name)) ||
      texts.some(text => isSetIn(text, name) || isPassedIn(text, name)),
    lost = new Map();
  // What a library in JavaScript asks for, it mostly asks for only where that is.
  for (const one of scripts.filter(({ file }) => !isJavaScript(file)))
    for (const name of one.wants.keys()) if (!isGiven(name)) lost.set(name, [...(lost.get(name) ?? []), one]);
  return lost;
}

/** The pages and scripts in `build-templates`, after which the editor makes the web page of the game. */
function pageFiles(owner) {
  const folder = path.join(owner, 'build-templates');
  return (isFolder(folder) ? keysUnder(folder) : [])
    .filter(key => /^(?:common|web-\w+)\/.*\.(?:ejs|html?|js)$/.test(key))
    .map(key => ({ file: `build-templates/${key}`, text: fs.readFileSync(path.join(folder, key), 'utf8') }));
}

/** What declares a library lies beside it: `some.d.ts`, also for `some.min.js`. */
const beside = file => file.replace(/(?:\.min)?\.js$/, '.d.ts');

/** Whether a script speaks of a name at all. */
const isIn = (text, name) => new RegExp(`(?<![\\w$])${RegExp.escape(name)}(?![\\w$])`).test(text),
  /** Whether a library sets a name on the page, also where it calls the page otherwise. */
  isSetIn = (text, name) =>
    new RegExp(`\\.${RegExp.escape(name)}\\s*=(?!=)|\\[["']${RegExp.escape(name)}["']\\]\\s*=(?!=)`).test(text),
  /** Whether a script that is no module declares a name, and so puts it on the page as well. */
  isDeclaredIn = (text, name) =>
    new RegExp(`\\b(?:var|let|const|function|class)\\s+${RegExp.escape(name)}(?![\\w$])`).test(text);

/**
 * The plugins that Cocos loads on the web, in its order: by the names of their files, wherever these lie, and then each that
 * the project wants ahead of another is put right before that, from the last one on.
 */
function loadedPlugins(owner, plugins, wanted) {
  const made = plugins
    .map(file => ({ file, name: path.posix.basename(file), meta: readJson(path.join(owner, `${file}.meta`)) }))
    .filter(one => one.meta.userData.loadPluginInWeb !== false)
    .sort((one, two) => one.name.localeCompare(two.name));
  let next = made.length;
  for (const id of wanted.toReversed()) {
    const at = made.findIndex(one => one.meta.uuid === id);
    if (at > next) made.splice(next, 0, ...made.splice(at, 1));
    else if (at >= 0) next = at;
  }
  return made.map(one => one.file);
}

/**
 * The scripts that give themselves to the whole page, as modules in `src/sdk`. `wanted` are the names that the game looks
 * for there, and `isPage(name)` tells an interface of the browser. Gives each library with the names that it has.
 */
function takePlugins({ ts, owner, plugins, wanted, isPage, problems, write, freePlace, say }) {
  const pages = ts.createProgram(
      plugins.map(file => path.join(owner, file)),
      { allowJs: true, noLib: true, noResolve: true, types: [] }
    ),
    checker = pages.getTypeChecker(),
    /** Whether something in a script asks the engine for a member, as `cc.game` does. */
    asksEngine = node =>
      (ts.isPropertyAccessExpression(node) &&
        isEngineName(node.expression.text) &&
        !checker.getSymbolAtLocation(node.expression)) ||
      Boolean(ts.forEachChild(node, asksEngine)),
    before = [];
  return plugins.map(from => {
    const source = pages.getSourceFile(path.join(owner, from)),
      name = libraryName(from);
    if (asksEngine(source)) {
      problems.push(
        say(
          `The library ${name} stands on the engine of Cocos. What the game uses of it has to be written anew.`,
          `扩展库 ${name} 是接在 Cocos 引擎上的，游戏用到它的地方要重新写。`
        )
      );
      return { name, from, anew: true };
    }
    const told = path.join(owner, beside(from)),
      types = isFile(told) ? exportedTypes(ts, plain(fs.readFileSync(told, 'utf8')), { isPage }) : undefined,
      loose = new Set(),
      declared = declaredNames(ts, source.text, loose),
      set = wanted.filter(one => isSetIn(source.text, one)),
      names = [...new Set([...(types?.names.length ? types.names : declared), ...set])],
      place = freePlace(`src/sdk/${name}`),
      { text, trouble } = libraryModule({
        ...{ title: name, scripts: [source.text], names, before: before.map(one => `./${one}.js`) },
        ...{ shared: new Set(names), loose: [...loose], isPlugin: true, say }
      }),
      id = path.posix.basename(place);
    if (trouble) problems.push(trouble);
    write(`${place}.js`, text);
    if (types?.gives) {
      // Declarations that are a module stand beside, and are handed on by the name that the page had for them.
      const [one] = types.names;
      write(`${place}-types.d.ts`, types.text);
      write(
        `${place}.d.ts`,
        `export ${types.gives === '*' ? `* as ${one}` : `{ default as ${one} }`} from './${id}-types.js';`
      );
    } else if (types) write(`${place}.d.ts`, types.text);
    before.push(id);
    return { name, from, file: `${place}.js`, names };
  });
}

/**
 * `scripts` and `plugins` are files of the project in `owner`: its modules, and what gives itself to the whole page.
 * `write(file, text)` puts a file into the new project, and `freePlace(file, true)` tells where a source may stand there.
 * The `plugins` that come back are modules, in their order. Cocos runs all of them before any other script of the game,
 * whether that asks for them or not.
 */
export function takeCocosSources({ ts, owner, scripts, plugins, write, freePlace, say }) {
  const { roots, pluginOrder } = readCocosProject(owner),
    loaded = loadedPlugins(owner, plugins, pluginOrder),
    { files, options } = COCOS3_WORDS.filesOf(ts, { owner, roots, scripts }),
    program = ts.createProgram(files, { ...options, allowJs: true, noEmit: true, skipLibCheck: true, types: [] }),
    { checker, isTold, real, symbolAt, hasValue, isPages, isEnum, isType, inBrowsers } = createNames(ts, program),
    spelling = createSpelling(ts, checker),
    // What declares a library goes with it.
    gone = loaded.map(beside),
    own = scripts.filter(file => !gone.includes(file)),
    homes = new Map(own.map(file => [file, freePlace(inSource(file), true) + (isJavaScript(file) ? '.js' : '.ts')])),
    toward = (from, to) => {
      const way = path.posix.relative(path.posix.dirname(from), to);
      return way.startsWith('.') ? way : `./${way}`;
    },
    symbolOf = name => checker.getSymbolAtLocation(name),
    /** The enums that some script reads by a number, or as a whole. */
    whole = new Set(),
    /** What is imported by its name from each script in JavaScript. */
    asked = new Map(),
    problems = [];

  /** The script that an address leads to. What declares a library leads to that itself. */
  function targetOf(address, { fileName }) {
    const found = ts.resolveModuleName(address, fileName, options, ts.sys).resolvedModule,
      file = found && posix(path.relative(owner, found.resolvedFileName));
    return [file?.replace(/\.d\.ts$/, '.js'), file].find(one => homes.has(one));
  }

  /** What a script takes from elsewhere, and what changes in its text for Node to run it in its new place. */
  function read(file) {
    const source = program.getSourceFile(path.join(owner, file)),
      { text } = source,
      imports = source.statements.filter(ts.isImportDeclaration),
      bound = new Set(imports.flatMap(namesIn).map(symbolOf)),
      /** The imported names that it speaks of, each with whether it needs them when it runs. JavaScript needs all. */
      needed = new Map(isJavaScript(file) ? [...bound].map(one => [one, true]) : []),
      /** The names that it looks for on the page, each with whether it says them bare, and not only as `window.wx`. */
      wants = new Map(),
      /** Those of them that it does not count on, as in `typeof FBInstant`, since only some pages have them. */
      doubts = new Set(),
      /** What marks a class for the editor of the engine, and does nothing in the game: `ccclass`, `property`. */
      marks = new Set(
        imports
          .filter(one => one.moduleSpecifier.text === 'cc')
          .flatMap(namesIn)
          .filter(name => (name.parent.propertyName ?? name).text === '_decorator')
          .map(symbolOf)
      ),
      [uses, engine, lacks, odd] = Array.from({ length: 4 }, () => new Set()),
      enums = [],
      edits = [];
    const replace = (from, to, words) => void edits.push([from, to, words]),
      insert = (at, words) => replace(at, at, words),
      drop = node => replace(node.getStart(), node.end + /^\s*/.exec(text.slice(node.end))[0].length, ''),
      /** Goes after an address, and has it lead to the same file from the new place. */
      follow = at => {
        const to = targetOf(at.text, source),
          quote = text[at.getStart()];
        if (isEngine(at.text)) engine.add(at.text);
        else if (!to) lacks.add(at.text);
        else uses.add(to), replace(at.getStart(), at.end, quote + toward(homes.get(file), homes.get(to)) + quote);
        return to;
      },
      /** Whether something is the page, as `window` and `(window as any)` are, and no name of the script itself. */
      isWindow = node =>
        ts.isParenthesizedExpression(node) ||
        ts.isAsExpression(node) ||
        ts.isTypeAssertionExpression(node) ||
        ts.isNonNullExpression(node)
          ? isWindow(node.expression)
          : node.text === 'globalThis' || (/^(?:window|self)$/.test(node.text) && isPages(symbolOf(node))),
      /** Whether something has to be there, since a member of it is asked for, or it is called. */
      isGoneInto = node =>
        node.parent.expression === node &&
        !node.parent.questionDotToken &&
        (ts.isPropertyAccessExpression(node.parent) ||
          ts.isElementAccessExpression(node.parent) ||
          ts.isCallExpression(node.parent) ||
          ts.isNewExpression(node.parent)),
      /** `require('./words')`, but not in a file that was packed before and brings a `require` of its own. */
      isRequire = node =>
        ts.isCallExpression(node) &&
        node.expression.text === 'require' &&
        (symbolOf(node.expression)?.declarations ?? []).every(isTold) &&
        node.arguments.length === 1 &&
        ts.isStringLiteralLike(node.arguments[0]),
      /** `const { ccclass, property } = _decorator;` */
      isMarks = node =>
        ts.isVariableStatement(node) &&
        node.declarationList.declarations.every(
          one => ts.isObjectBindingPattern(one.name) && one.initializer && marks.has(symbolOf(one.initializer))
        );

    /** Looks at a name, and at the one in `window['wx']`. */
    function hear(node) {
      const { parent } = node,
        symbol = symbolAt(node),
        isRead = !isType(node),
        isMember = !ts.isIdentifier(node) || (ts.isPropertyAccessExpression(parent) && parent.name === node),
        isBare =
          ts.isIdentifier(node) &&
          (ts.isShorthandPropertyAssignment(parent) ||
            ![parent.name, parent.propertyName, parent.label].includes(node)),
        isAsked = isMember ? isWindow(parent.expression) : isBare;
      if (bound.has(symbol)) needed.set(symbol, needed.get(symbol) || isRead);
      if (marks.has(symbol)) engine.add('_decorator');
      if (isRead && isAsked && isPages(symbol)) {
        wants.set(node.text, wants.get(node.text) || isBare);
        // `window.pay` is only empty where nobody gives it. `pay`, `window.pay()` and `window.pay.now` stop the script.
        if (isBare ? ts.isTypeOfExpression(parent) : !isGoneInto(parent)) doubts.add(node.text);
        if (isBare && isEngineName(node.text)) engine.add(node.text);
        // Node has no `window`, and a mini game has the same under both names.
        if (node.text === 'window' && parent.name !== node && !ts.isTypeOfExpression(parent))
          replace(node.getStart(), node.end, 'globalThis');
      }
      if (isRead && isEnum(real(symbol)) && !ts.isEnumDeclaration(parent) && !ts.isExportSpecifier(parent)) {
        const at = isMember ? parent : node,
          { expression, name, argumentExpression } = at.parent;
        // `State.Idle` and `State['Idle']` ask for a member. All else may ask for what a number is called.
        if (expression !== at || !(name || (argumentExpression && ts.isStringLiteralLike(argumentExpression))))
          whole.add(real(symbol));
      }
    }
    (function look(node) {
      if (ts.isImportDeclaration(node)) return;
      if (isMarks(node)) {
        for (const { name } of node.declarationList.declarations)
          for (const one of name.elements) marks.add(symbolOf(one.name));
        return void drop(node);
      }
      if (ts.isDecorator(node)) {
        let mark = node.expression;
        while (ts.isCallExpression(mark) || ts.isPropertyAccessExpression(mark)) mark = mark.expression;
        if (marks.has(symbolOf(mark))) return void drop(node);
        odd.add(`@${mark.getText()}`);
      }
      if (ts.isIdentifier(node) || (ts.isStringLiteralLike(node) && node.parent.argumentExpression === node))
        hear(node);
      if (ts.isConstructorDeclaration(node) && node.body) edits.push(...spelling.fieldsOf(node));
      if (ts.isTypeAssertionExpression(node)) edits.push(...spelling.assertionOf(node));
      if (ts.isEnumDeclaration(node) && !isTold(node)) {
        enums.push(node);
        const isKnown = node.members.every(one => checker.getConstantValue(one) !== undefined);
        if (!isKnown || symbolOf(node.name).declarations.length > 1) odd.add('enum');
      }
      if (ts.isQualifiedName(node) && ts.isTypeReferenceNode(node.parent) && isEnum(real(symbolOf(node.left))))
        insert(node.getStart(), 'typeof ');
      if (ts.isModuleDeclaration(node)) {
        const isValue = symbolOf(node.name).flags & ts.SymbolFlags.ValueModule;
        if (isEngine(node.name.text)) engine.add(node.name.text);
        // Node takes a namespace of types, but not by its older name, `module`.
        else if (!isTold(node) && (isValue || !(node.flags & ts.NodeFlags.Namespace))) odd.add('namespace');
      }
      if (ts.isImportEqualsDeclaration(node)) odd.add('import =');
      if (node.isExportEquals) odd.add('export =');
      if (ts.isImportTypeNode(node)) follow(node.argument.literal);
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        if (ts.isStringLiteralLike(node.arguments[0])) follow(node.arguments[0]);
        else odd.add('import()');
      }
      if (isRequire(node)) {
        const [{ text: address }] = node.arguments,
          to = targetOf(address, source);
        if (isEngine(address)) engine.add(address);
        else if (to) uses.add(to), odd.add('require');
        // What belongs to Node is on no page, so that a library only asks for it where no game gets to.
        else if (!isBuiltin(address)) lacks.add(address);
      }
      ts.forEachChild(node, look);
    })(source);

    for (const node of imports) {
      const { importClause: clause, moduleSpecifier: at } = node,
        names = namesIn(node),
        told = names.filter(one => needed.has(symbolOf(one))),
        types = names.filter(one => !needed.get(symbolOf(one)) || !hasValue(symbolOf(one))),
        isAll = types.length === names.length;
      // What is imported and never spoken of is not there when a TypeScript program runs.
      if (!told.length && (names.length || isEngine(at.text))) {
        drop(node);
        continue;
      }
      if (isEngine(at.text)) {
        for (const one of told) engine.add((one.parent.propertyName ?? one).text);
        continue;
      }
      const to = follow(at);
      if (to && isJavaScript(to))
        for (const { parent } of names.filter(one => ts.isImportSpecifier(one.parent)))
          asked.set(to, (asked.get(to) ?? new Set()).add((parent.propertyName ?? parent.name).text));
      if (!types.length || clause.isTypeOnly) continue;
      if (clause.namedBindings?.elements) {
        const list = names.map(one => {
          const said = one.parent === clause ? `default as ${one.text}` : one.parent.getText().replace(/^type\s+/, '');
          return !isAll && types.includes(one) ? `type ${said}` : said;
        });
        replace(clause.getStart(), clause.end, `${isAll ? 'type ' : ''}{ ${list.join(', ')} }`);
      } else if (isAll) insert(clause.getStart(), 'type ');
    }
    for (const { moduleSpecifier: at, exportClause, isTypeOnly } of source.statements.filter(ts.isExportDeclaration)) {
      if (at) follow(at);
      for (const one of (!isTypeOnly && exportClause?.elements) || [])
        if (!one.isTypeOnly && !hasValue(symbolOf(one.name))) insert(one.getStart(), 'type ');
    }
    // `export default Shape;` is left with nothing to say when the program runs, where that is a type.
    for (const node of source.statements.filter(one => ts.isExportAssignment(one) && !one.isExportEquals)) {
      const { expression: one } = node,
        symbol = ts.isIdentifier(one) && symbolOf(one);
      if (symbol && !hasValue(symbol)) replace(node.getStart(), node.end, `export type { ${one.text} as default };`);
    }
    // Nothing of a file that only declares ever runs.
    if (source.isDeclarationFile) odd.clear();
    return { file, home: homes.get(file), source, edits, enums, uses, engine, lacks, odd, wants, doubts };
  }
  const all = new Map(own.map(file => [file, read(file)])),
    pure = new Map([...all].filter(([, one]) => !one.engine.size && !one.lacks.size && !one.odd.size));
  // What stands on another goes where that goes.
  for (let before; before !== pure.size; ) {
    before = pure.size;
    for (const [file, { uses }] of pure) if (![...uses].every(one => pure.has(one))) pure.delete(file);
  }

  const wanted = new Set([...all.values()].flatMap(one => [...one.wants.keys()])),
    libraries = takePlugins({
      ...{ ts, owner, plugins: loaded, problems, write, freePlace, say },
      wanted: [...wanted].filter(name => !inBrowsers(name)),
      isPage: name => inBrowsers(name, ts.SymbolFlags.Interface)
    }),
    /** The module in which each name stands now that the page had from a library. */
    givers = new Map(
      libraries.flatMap(({ names = [], file }) => names.filter(name => !inBrowsers(name)).map(name => [name, file]))
    );

  /** The text of a script in its new place. */
  function textOf({ file, home, source, edits, enums, wants }) {
    const given = Map.groupBy(
      [...wants.keys()].filter(name => givers.has(name)),
      name => toward(home, givers.get(name))
    );
    if (isJavaScript(file) && !ts.isExternalModule(source)) {
      const { text, trouble } = libraryModule({
          ...{ title: file, scripts: [source.text], names: [], before: [...given.keys()], say }
        }),
        names = [...(asked.get(file) ?? [])].filter(name => name !== 'default');
      if (trouble) problems.push(trouble);
      // Whoever imports it gets what `module.exports` is in the end.
      return `${text}export default _module.exports;\n${names.length ? `export const { ${names.join(', ')} } = _module.exports;` : ''}`;
    }
    const lines = [...given].map(([from, names]) => {
        const bare = names.filter(name => wants.get(name));
        return `import ${bare.length ? `{ ${bare.join(', ')} } from ` : ''}'${from}';\n`;
      }),
      // What is imported is not declared as well.
      told = source.statements.filter(
        one => isTold(one) && (one.declarationList?.declarations ?? [one]).every(({ name }) => givers.has(name?.text))
      ),
      changes = [
        ...edits,
        ...enums.flatMap(one => spelling.enumAs(one, whole.has(symbolOf(one.name)))),
        ...told.map(one => [one.getStart(), one.end, ''])
      ];
    // From the end on. What is put in where something goes stands before that.
    changes.sort(([from, to], [start, end]) => start - from || end - to);
    const made = changes.reduce((made, [from, to, words]) => made.slice(0, from) + words + made.slice(to), source.text);
    return plain(lines.join('') + made);
  }

  const kept = [],
    modules = [];
  for (const one of all.values()) {
    const { file, home, source, uses, engine } = one,
      isDeclared = file.endsWith('.d.ts');
    if (pure.has(file)) {
      write(home, textOf(one));
      if (isJavaScript(file))
        libraries.push({ name: libraryName(file), from: file, file: home, names: [...(asked.get(file) ?? [])] });
      else if (!isDeclared) kept.push(home);
      continue;
    }
    const place = home.slice(0, -'.ts'.length);
    write(`design/original/${place}.ts`, plain(source.text));
    if (!isDeclared) modules.push({ file: place, from: file, uses: [...uses], engine: [...engine] });
  }

  const isLoaded = file => loaded.includes(file),
    packed = plugins.map(file => {
      const text = fs.readFileSync(path.join(owner, file), 'utf8');
      return { file, source: ts.createSourceFile(file, text, options.target, true) };
    }),
    lost = lostNames({
      ...{ scripts: [...all.values()], plugins: packed.map(one => one.source.text), inBrowsers }
    });

  /** What somebody has to change in the files that came along, as it is told to whoever writes the new code. */
  const change = [],
    tell = (list, en, zh, isKept = false) => {
      if (!list.length) return;
      problems.push(say(`${en}: ${list.join(', ')}`, `${zh}：${list.join('、')}`));
      if (isKept) change.push(`${en}: ${list.join(', ')}`);
    },
    here = [...pure.values()],
    /** Whether a statement does something as soon as its file is loaded, and does not only say what there is. */
    isAct = node =>
      ts.isExpressionStatement(node) ||
      ts.isIfStatement(node) ||
      ts.isTryStatement(node) ||
      ts.isIterationStatement(node, false),
    quoted = list => list.map(one => `\`${one}\``).join(', '),
    placeOf = ({ home }) => quoted([home]),
    /** What stands in the way of a script that never asks the engine for anything. */
    halted = what =>
      [...all.values()]
        .filter(one => !one.engine.size && one[what].size)
        .map(one => `\`${one.file}\` (${quoted([...one[what]])})`);
  for (const [names, en, zh] of BETTER)
    tell(here.filter(({ wants }) => [...wants.keys()].some(name => names.test(name))).map(placeOf), en, zh, true);
  tell(
    here
      .filter(({ file, source }) => source.statements.some(isAct) && ![...all.values()].some(one => one.uses.has(file)))
      .map(placeOf),
    'Cocos runs every script of a game. These do something as soon as they are loaded, and no other asks for them: import them where that is needed',
    'Cocos 会把游戏的每个脚本都运行一遍。这些文件一载入就会做事，又没有别的文件导入它们，请在需要的地方导入',
    true
  );
  tell(
    halted('lacks'),
    'These never touch the engine, but import what the new project does not have. They are in `design/original`',
    '这些文件没有用到引擎，但引用了新工程里没有的东西，先放在 `design/original` 里'
  );
  tell(
    halted('odd'),
    'These never touch the engine, but are written in a way that Node does not run. They are in `design/original`, and can go to `src` once that is written otherwise',
    '这些文件没有用到引擎，但用了 Node 不能直接运行的写法，先放在 `design/original` 里，改掉这些写法就能搬进 `src`'
  );
  const pages = pageFiles(owner),
    giverOf = name => pages.find(({ text }) => isSetIn(text, name) || isDeclaredIn(text, name))?.file,
    isDoubted = name => [...all.values()].some(one => one.doubts.has(name)),
    // The original may well lack a name that its scripts only use where it is.
    missed = [...lost.keys()].filter(name => giverOf(name) || !isDoubted(name)),
    loads = /<script\b[^>]*?\ssrc\s*=\s*["']?((?:https?:)?\/\/[^"'<>\s]+)/gi,
    // What may give the names that nobody is seen to give: a script from elsewhere, or one that speaks of them at least.
    others = quoted([
      ...new Set(pages.flatMap(({ text }) => Array.from(text.matchAll(loads), ([, at]) => at))),
      ...pages
        .filter(({ file, text }) => isJavaScript(file) && missed.some(name => !giverOf(name) && isIn(text, name)))
        .map(one => one.file)
    ]);
  for (const [giver, names] of Map.groupBy(missed, giverOf))
    for (const isKept of [true, false])
      tell(
        names.flatMap(name => {
          const list = lost.get(name).filter(one => pure.has(one.file) === isKept);
          return list.length ? [`\`${name}\` (${quoted(list.map(one => (isKept ? one.home : one.file)))})`] : [];
        }),
        giver
          ? `The page of the original has these names from \`${giver}\`, which did not come along. Bring along what the game needs of it, or write that anew`
          : `These names are looked for on the page, and nothing was found that puts them there. ${others ? `The page of the original loads ${others} as well, which may do so.` : 'The page of the original may load another script for them, or the game never gets to these lines.'} Bring that script along, or write what the game needs of it`,
        giver
          ? `这些全局名字，原作是在网页模板 \`${giver}\` 里给的，它没有带来。请把要用的部分接过来，或者自己写`
          : `这些全局名字，脚本要用，但没找到是谁给的。${others ? `原作的网页另外载入了 ${others}，多半是从那里来的。请把它也带来` : '可能是原作的网页另外载入了别的脚本，也可能原作从来跑不到用它们的那几行。是前一种，就把那个脚本也带来'}，或者自己写出要用的部分`,
        isKept
      );
  tell(
    plugins.filter(file => !isLoaded(file)).map(file => quoted([file])),
    'The project does not load these plugins on the web, so they were left behind',
    '这些插件在工程里设成了不在网页平台加载，所以没有带来'
  );
  tell(
    [...all.values(), ...packed.filter(one => isLoaded(one.file))].flatMap(({ file, source }) => {
      const names = secretsOf(ts, source),
        known = names.filter(Boolean);
      return names.length ? [quoted([file]) + (known.length ? ` (${quoted(known)})` : '')] : [];
    }),
    'These scripts hold the address of a server or a key to one. They came along as they are, and whoever writes the new code reads them. Put your own there, and take out what has to stay secret',
    '这些脚本里写着服务器的地址或密钥。它们照原样带来了，写代码的 AI 也会看到。请换成自己的，要保密的先删掉'
  );
  return {
    ...{ kept, change, homes: new Map(here.map(({ file, home }) => [file, home])), modules, libraries, problems },
    plugins: libraries.filter(one => isLoaded(one.from) && one.file).map(one => one.file)
  };
}
