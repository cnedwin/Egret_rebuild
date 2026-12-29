// SPDX-License-Identifier: Apache-2.0
/**
 * Finds the scripts of a Cocos project in a build of it for the web, so that what a browser counted in the build tells
 * what ran in the sources. A build puts all scripts of a bundle into one file, mostly without a map. Its compiler wraps
 * code and moves it about, but it keeps the names of properties, the texts and the numbers. So both sides are read as
 * rows of such words, and the rows are laid side by side.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isFolder } from '../../classic-project.mjs';
import { readMappings } from '../../rewrite/coverage.mjs';
import { keysUnder } from '../../rewrite/resources.mjs';

/** Turns an offset in a text into a line and a column, counted from 0 as source maps do. */
function placesIn(text) {
  const starts = [0, ...[...text.matchAll(/\n/g)].map(one => one.index + 1)];
  return offset => {
    let [line, end] = [0, starts.length];
    while (end - line > 1) {
      const middle = (line + end) >> 1;
      if (starts[middle] <= offset) line = middle;
      else end = middle;
    }
    return [line, offset - starts[line]];
  };
}

/** What each script begins with in the file of its bundle. */
const SCRIPT = /System\.register\(["']chunks:\/\/\/_virtual\//g;

/** The scripts in the file of a bundle. Each registers itself and tells its id and its name. */
function sectionsOf(whole) {
  const starts = [...whole.matchAll(SCRIPT)].map(one => one.index);
  return starts.flatMap((start, n) => {
    const rest = whole.slice(start, starts[n + 1]),
      [, id, name] = /\._RF\.push\(\{\},\s*["']([^"']+)["'],\s*["']([^"']*)["']/.exec(rest) ?? [],
      text = id && /^[^]*\._RF\.pop\(\)[\s;)}]*/.exec(rest)?.[0].trimEnd();
    return text ? [{ id, name, start, end: start + text.length, text }] : [];
  });
}

/**
 * Cuts the bundles of a build into scripts, and leads each to its source by its id. `start` and `end` are where it stands
 * in the file of its bundle. One that was built with a map has its `mappings`, as `readMappings` gives them. `unknown`
 * are those that the project does not hold, and `scrambled` the bundles whose code was made unreadable afterwards.
 */
export function cutBundles(web, assets) {
  const scripts = [],
    unknown = [],
    scrambled = [],
    folders = ['assets', 'remote']
      .map(one => path.join(web, one))
      .filter(isFolder)
      .flatMap(place => fs.readdirSync(place).map(name => path.join(place, name)))
      // The engine brings scripts of its own in `internal`.
      .filter(folder => path.basename(folder) !== 'internal' && isFolder(folder));
  for (const folder of folders) {
    const files = fs.readdirSync(folder),
      [whole, map] = [/^index(?:\.\w+)?\.js$/, /^index(?:\.\w+)?\.js\.map$/]
        .map(pattern => files.find(one => pattern.test(one)))
        .map(name => name && fs.readFileSync(path.join(folder, name), 'utf8'));
    if (!whole) continue;
    const bundle = path.basename(folder),
      placeAt = placesIn(whole),
      mappings = map && readMappings(map);
    // A bundle without a script has some hundred characters.
    if (whole.length > 2000 && !whole.match(SCRIPT)) scrambled.push(bundle);
    for (const { id, name, start, end, text } of sectionsOf(whole)) {
      const source = assets.script(id);
      if (!source) {
        unknown.push({ bundle, name, start, end });
        continue;
      }
      const [first, column] = placeAt(start),
        [last, width] = placeAt(end),
        isInside = ([, , line, at]) =>
          (line > first || (line === first && at >= column)) && (line < last || (line === last && at < width)),
        moved = ([from, own, line, at]) => [from, own, line - first, line === first ? at - column : at];
      scripts.push({
        ...{ file: source.file, bundle, start, end, text },
        ...(mappings && { mappings: mappings.filter(isInside).map(moved) })
      });
    }
  }
  return { scripts, unknown, scrambled };
}

/** Names that a compiler writes or leaves out as it likes. */
const PLAIN = new Set(['undefined', 'arguments']);
/** Stands for a call of what the code names itself, which has no word. */
const CALL = '()';
/** What tells little, as calls are everywhere and a compiler adds such words. They do not make two functions alike. */
const FAINT = new Set([CALL, 'call', 'apply', 'concat', 'prototype', 'done', 'value']);

/** Whether a function is called right where it stands, as in `(function () {})()`. */
function isCalledAtOnce(ts, made, isDressed = () => false) {
  let at = made;
  while (ts.isParenthesizedExpression(at.parent) || isDressed(at.parent)) at = at.parent;
  return ts.isCallExpression(at.parent) && at.parent.expression === at;
}

/** Whether a node, or something in it that runs with it, passes a test. */
const holds = (ts, node, test) =>
  test(node) || (!ts.isFunctionLike(node) && ts.forEachChild(node, one => holds(ts, one, test))) || false;
/** Whether code waits for something before it goes on. */
const isWait = (ts, node) => ts.isAwaitExpression(node) || ts.isYieldExpression(node),
  waits = (ts, node) => holds(ts, node, one => isWait(ts, one));
/** Whether a statement leaves the code around it. */
const isJump = (ts, node) =>
  ts.isReturnStatement(node) || ts.isThrowStatement(node) || ts.isBreakOrContinueStatement(node);

/**
 * Whether a condition holds when the last thing that it looks at does not. To press code together, `if (!a) b(); else
 * c();` is turned into `a ? c() : b()`. This tells of both that `b` needs `a` to be false.
 */
function isOpposite(ts, node) {
  const { SyntaxKind } = ts;
  if (ts.isParenthesizedExpression(node)) return isOpposite(ts, node.expression);
  if (ts.isPrefixUnaryExpression(node))
    return node.operator === SyntaxKind.ExclamationToken && !isOpposite(ts, node.operand);
  const kind = node.operatorToken?.kind;
  if ([SyntaxKind.AmpersandAmpersandToken, SyntaxKind.BarBarToken, SyntaxKind.CommaToken].includes(kind))
    return isOpposite(ts, node.right);
  return kind === SyntaxKind.ExclamationEqualsToken || kind === SyntaxKind.ExclamationEqualsEqualsToken;
}

/**
 * Reads code as a row of words and functions, in the order in which the compiler of Cocos writes them. A word is what no
 * compiler changes: the name of a property or of something from elsewhere, a text, a number. A function holds a row of
 * its own. What is imported is declared in `home`, and `imports` leads from its names there to those that it was given
 * at first. In a compiled script `exports` is told what the script gives away, and `helpers` come from the compiler. Of
 * a source, `isStepped` tells that its functions that wait were cut into steps.
 */
function readCode(ts, root, { home = root, imports, exports, helpers = new Set(), isStepped = false }) {
  const { SyntaxKind } = ts,
    scopes = new Map(),
    bodies = new Map();
  let row = [],
    machine;

  const has = (node, kind) => ts.getModifiers(node)?.some(one => one.kind === kind) ?? false,
    isStatic = node => has(node, SyntaxKind.StaticKeyword),
    isIn = (node, outer) => outer.pos <= node.pos && node.end <= outer.end,
    isSet = node => ts.isBinaryExpression(node) && node.operatorToken.kind === SyntaxKind.EqualsToken;
  /** What is gone once code is compiled. */
  const isErased = node =>
    (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) ||
    ts.isTypeParameterDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isImportDeclaration(node) ||
    ts.isExportDeclaration(node) ||
    (ts.isHeritageClause(node) && node.token === SyntaxKind.ImplementsKeyword) ||
    (ts.isFunctionLike(node) && !node.body) ||
    has(node, SyntaxKind.DeclareKeyword);
  /** Whether a name is one that a build gives to all of a script, and not one that something in it uses again. */
  const isOfHome = name => scopeOf(name) === namesIn(home),
    isHelper = name => helpers.has(name.text) && isOfHome(name),
    isExports = name => exports !== undefined && name.text === exports && isOfHome(name);
  /** What a compiler puts around a function that waits. */
  const isDressed = node =>
    ts.isCallExpression(node) && (isHelper(node.expression) || node.expression.name?.text === 'mark');
  function functionIn(node) {
    if (!node || ts.isFunctionExpression(node)) return node;
    if (ts.isParenthesizedExpression(node)) return functionIn(node.expression);
    return isDressed(node) ? functionIn(node.arguments[0]) : undefined;
  }

  /** The names that a function, or all of the code, declares itself, each with the places where it stands. */
  function namesIn(scope) {
    if (scopes.has(scope)) return scopes.get(scope);
    const names = new Map(),
      add = name =>
        ts.isIdentifier(name) ? names.set(name.text, []) : name.elements.forEach(one => one.name && add(one.name));
    scopes.set(scope, names);
    (function look(node) {
      if (isErased(node)) return;
      const isNamed = node === scope ? ts.isFunctionExpression(node) : ts.isFunctionDeclaration(node);
      if (
        ts.isVariableDeclaration(node) ||
        ts.isParameter(node) ||
        (node.name && (isNamed || ts.isClassLike(node) || ts.isEnumDeclaration(node) || ts.isModuleDeclaration(node)))
      )
        add(node.name);
      if (node === scope || !ts.isFunctionLike(node)) ts.forEachChild(node, look);
    })(scope);
    return names;
  }
  /** The names among which one is declared, or nothing when it comes from elsewhere. */
  function scopeOf(name) {
    // The name of a function stands outside of it.
    const from = ts.isFunctionDeclaration(name.parent) ? name.parent.parent : name.parent,
      found = ts.findAncestor(
        from,
        one => (ts.isFunctionLike(one) || ts.isSourceFile(one)) && namesIn(one).has(name.text)
      );
    return found && namesIn(found);
  }
  (function look(node) {
    if (ts.isIdentifier(node)) scopeOf(node)?.get(node.text).push(node);
    ts.forEachChild(node, look);
  })(root);

  // Where functions in a loop keep what it goes through, all that it does becomes a function that it calls.
  for (const names of scopes.values())
    for (const [name, used, ...more] of names.values()) {
      const made = functionIn(name?.parent.initializer),
        call = used?.parent;
      if (!made || call?.expression !== used || more.length) continue;
      const loop = ts.findAncestor(call, one =>
        ts.isFunctionLike(one) ? 'quit' : ts.isIterationStatement(one, false)
      );
      if (loop && !isIn(made, loop.statement)) bodies.set(call, made);
    }

  const readAll = (...nodes) => nodes.forEach(one => one && read(one)),
    write = (node, word) =>
      word !== '' && !PLAIN.has(word) && row.push({ word, at: node.getStart(), size: FAINT.has(word) ? 0 : 1 }),
    readName = name => (ts.isComputedPropertyName(name) ? read(name.expression) : write(name, name.text));

  /** Whether a statement is cut into steps, which stand in the order of the source whatever it asks for. */
  function isCut(node) {
    const made = isStepped && ts.findAncestor(node, ts.isFunctionLike);
    return (
      made &&
      (has(made, SyntaxKind.AsyncKeyword) || made.asteriskToken !== undefined) &&
      holds(ts, node, one => isWait(ts, one) || isJump(ts, one))
    );
  }
  /** The condition of an `if` or a `?:`, what needs it to hold, and what needs it not to, see `isOpposite`. */
  function choiceOf(node) {
    const [asked, yes, no] = ts.isIfStatement(node)
      ? [node.expression, node.thenStatement, node.elseStatement]
      : [node.condition, node.whenTrue, node.whenFalse];
    return isOpposite(ts, asked) && !isCut(node) ? [asked, no, yes] : [asked, yes, no];
  }
  /** Reads statements. All that stands behind `if (!a) { b(); return; }` needs `a` as well, so it goes before `b`. */
  function readList(statements) {
    const last = [];
    for (const one of statements) {
      const [asked, yes, no] = ts.isIfStatement(one) && !isCut(one) ? choiceOf(one) : [one];
      readAll(asked, yes);
      if (no && isJump(ts, no.statements?.at(-1) ?? no)) last.unshift(no);
      else readAll(no);
    }
    readAll(...last);
  }
  /** Reads what a function holds into a row of its own. */
  function writeFunction(made, name, run) {
    const around = [row, machine];
    [row, machine] = [[], undefined];
    run();
    const own = row;
    [row, machine] = around;
    row.push({ made, at: made.getStart(), ...name, row: own, size: own.reduce((sum, one) => sum + one.size, 0) });
  }

  /** What a function is called, and whether everybody who calls it has to use that name. */
  function nameOf(made) {
    let at = made;
    while (ts.isParenthesizedExpression(at.parent)) at = at.parent;
    const { parent } = at,
      member =
        ts.isMethodDeclaration(made) || ts.isAccessor(made)
          ? made.name
          : parent.initializer === at && (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent))
            ? parent.name
            : parent.right === at && ts.isPropertyAccessExpression(parent.left)
              ? parent.left.name
              : undefined,
      // `exports('start', function () { … })`
      given = ts.isCallExpression(parent) && isExports(parent.expression) ? parent.arguments[0] : undefined,
      name = member ?? made.name ?? given ?? (parent.initializer === at ? parent.name : undefined);
    return { name: name?.text, isMember: member !== undefined && !/^(?:get|set|value|initializer)$/.test(member.text) };
  }
  function readFunction(made) {
    if (ts.isMethodDeclaration(made) || ts.isAccessor(made)) readName(made.name);
    // `function start() { return _start.apply(this, arguments); }`
    if (/^\{\s*return [\w$]+\.apply\(this, ?arguments\);?\s*\}$/.test(made.body.getText())) return;
    if ([...bodies.values()].includes(made)) return;
    const readOwn = () => readAll(...made.parameters, made.body),
      // `function _start() { _start = …; }`
      isReset =
        ts.isFunctionDeclaration(made) &&
        scopeOf(made.name)
          ?.get(made.name.text)
          .some(one => isSet(one.parent) && one.parent.left === one && isIn(one, made));
    if (isReset || isCalledAtOnce(ts, made, isDressed)) readOwn();
    else writeFunction(made, nameOf(made), readOwn);
  }

  /** Once it is compiled, a class has its fields in its constructor, and what decorators ask for around it. */
  function readClass(node) {
    const { members, heritageClauses = [] } = node,
      isDecorated = one => ts.getDecorators(one)?.length > 0,
      fields = members.filter(one => ts.isPropertyDeclaration(one) && !isErased(one)),
      own = fields.filter(one => !isStatic(one)),
      made = members.find(one => ts.isConstructorDeclaration(one) && one.body),
      parameters = made?.parameters ?? [],
      body = made?.body.statements ?? [],
      start = body.findIndex(one => one.expression?.expression?.kind === SyntaxKind.SuperKeyword) + 1;
    for (const one of [node, ...members]) readAll(...(ts.getDecorators(one) ?? []).map(({ expression }) => expression));
    if (made || own.length)
      writeFunction(made ?? node, { name: node.name?.text }, () => {
        readAll(...parameters, ...body.slice(0, start));
        for (const one of own) {
          readName(one.name);
          if (!isDecorated(one)) readAll(one.initializer);
        }
        for (const one of parameters) if (ts.getModifiers(one)?.length) readName(one.name);
        readList(body.slice(start));
      });
    readAll(...members.filter(ts.isMethodDeclaration), ...members.filter(ts.isAccessor), ...heritageClauses);
    for (const one of fields.filter(isStatic)) {
      readName(one.name);
      readAll(one.initializer);
    }
    for (const one of own.filter(isDecorated)) {
      readName(one.name);
      if (one.initializer) writeFunction(one, { name: 'initializer' }, () => read(one.initializer));
    }
  }

  /** The word that a node is by itself. Names that the code declares are none, for compilers change them. */
  function wordOf(node) {
    if (ts.isIdentifier(node)) {
      const names = scopeOf(node);
      if ((!names || names === namesIn(home)) && imports.has(node.text)) return imports.get(node.text) ?? '';
      return names ? '' : node.text;
    }
    if (ts.isLiteralExpression(node) || ts.isTemplateLiteralToken(node)) return node.text;
    if (node.kind === SyntaxKind.TrueKeyword) return 'true';
    if (node.kind === SyntaxKind.FalseKeyword) return 'false';
    // `!0` and `!1`
    if (ts.isPrefixUnaryExpression(node) && node.operator === SyntaxKind.ExclamationToken)
      if (ts.isNumericLiteral(node.operand)) return String(node.operand.text === '0');
    return undefined;
  }

  /** Whether a node is where a compiled function that waits keeps how far it is. */
  const isState = node => machine && ts.isPropertyAccessExpression(node) && node.expression.text === machine;

  function read(node) {
    if (isErased(node) || isState(node) || ts.isBreakOrContinueStatement(node)) return;
    const word = wordOf(node);
    if (word !== undefined) write(node, word);
    else if (ts.isFunctionLike(node)) readFunction(node);
    else if (ts.isClassLike(node)) readClass(node);
    else if (ts.isCallExpression(node) || ts.isNewExpression(node)) readCall(node);
    else if (ts.isPropertyAccessExpression(node)) {
      read(node.expression);
      readName(node.name);
    } else if (ts.isPropertyAssignment(node) || ts.isEnumMember(node)) {
      readName(node.name);
      readAll(node.initializer);
    } else if (ts.isShorthandPropertyAssignment(node)) {
      readName(node.name);
      read(node.name);
    } else if (ts.isBindingElement(node)) {
      if (ts.isObjectBindingPattern(node.parent) && !node.dotDotDotToken) readName(node.propertyName ?? node.name);
      readAll(node.name, node.initializer);
    } else if (ts.isVariableDeclaration(node)) readAll(node.initializer, node.name);
    else if (ts.isIfStatement(node) || ts.isConditionalExpression(node)) readAll(...choiceOf(node));
    else if (ts.isBlock(node)) readList(node.statements);
    else if (ts.isLabeledStatement(node)) read(node.statement);
    else if (isSet(node) && isState(node.left)) readAll(!ts.isNumericLiteral(node.right) && node.right);
    // What is waited for comes before what it is given to.
    else if (isSet(node) && waits(ts, node.right)) readAll(node.right, node.left);
    else if (ts.isSwitchStatement(node) && isSet(node.expression) && isState(node.expression.left))
      readAll(...node.caseBlock.clauses.flatMap(one => [...one.statements]));
    else if (
      !(ts.isVoidExpression(node) && ts.isNumericLiteral(node.expression)) &&
      // How a compiler gathers `(...all)`.
      !node.initializer?.declarations?.some(one => one.initializer?.getText() === 'arguments.length')
    )
      ts.forEachChild(node, read);
  }
  function readCall(node) {
    const { expression: callee, arguments: given = [] } = node;
    if (isState(callee)) readAll(given[callee.name.text === 'abrupt' ? 1 : 0]);
    else if (callee.expression?.name?.text === '_RF') return;
    else if (callee.name?.text === 'wrap' && functionIn(given[0])?.parameters.length) {
      const around = machine,
        { body, parameters } = functionIn(given[0]);
      machine = parameters[0].name.text;
      read(body);
      machine = around;
    } else if (isExports(callee)) {
      if (ts.isStringLiteral(given[0])) read(given[1]);
      else readAll(...given[0].properties.map(one => one.initializer).filter(one => one && !ts.isIdentifier(one)));
    } else {
      if (ts.isIdentifier(callee) && wordOf(callee) === '' && !isHelper(callee) && !bodies.has(node)) write(node, CALL);
      readAll(bodies.get(node)?.body);
      ts.forEachChild(node, read);
    }
  }
  ts.forEachChild(root, read);
  return row;
}

function readSource(ts, text, isStepped) {
  const file = ts.createSourceFile('script.ts', text, ts.ScriptTarget.Latest, true),
    imports = new Map();
  for (const { importClause } of file.statements.filter(ts.isImportDeclaration)) {
    const { name, namedBindings } = importClause ?? {};
    if (name) imports.set(name.text, 'default');
    if (namedBindings?.name) imports.set(namedBindings.name.text, undefined);
    for (const one of namedBindings?.elements ?? []) imports.set(one.name.text, (one.propertyName ?? one.name).text);
  }
  return { file, whole: partsOf(ts, file), row: readCode(ts, file, { imports, isStepped }) };
}

/** `System.register(name, [from, …], function (exports) { return { setters: […], execute: function () { … } }; })` */
function readCompiled(ts, text) {
  const file = ts.createSourceFile('script.js', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS),
    find = (node, test) => ts.forEachChild(node, one => (test(one) ? one : find(one, test))),
    home = find(file, ts.isFunctionExpression),
    [from, setters] = [file, find(home, one => one.name?.text === 'setters')].map(
      one => find(one, ts.isArrayLiteralExpression).elements
    ),
    body = find(
      find(home, one => one.name?.text === 'execute'),
      ts.isBlock
    ),
    imports = new Map(),
    helpers = new Set();
  setters.forEach((setter, n) => {
    const isHelper = /BabelHelpers/.test(from[n].text);
    (function look(node) {
      if (ts.isBinaryExpression(node) && ts.isIdentifier(node.left)) {
        if (isHelper) helpers.add(node.left.text);
        else imports.set(node.left.text, node.right.name?.text ?? node.right.argumentExpression?.text);
      }
      ts.forEachChild(node, look);
    })(setter);
  });
  return {
    ...{ file, run: body.parent, whole: partsOf(ts, file) },
    row: readCode(ts, body, { home, imports, exports: home.parameters[0]?.name.text, helpers })
  };
}

/** What it is worth that two and those before them are beside each other, and that they are so in one statement. */
const [CLOSE, CLOSER] = [0.25, 0.5];
/** Two rows are too long to lay each word of one beside each of the other when that makes more than this. */
const MOST = 2000 ** 2;
/** All that a word or a function holds, to see at once whether two are the same. */
const wholeOf = one => one?.word ?? (one && `(${one.row.map(wholeOf).join('\n')})`);

/**
 * Leads the words and the functions of a source to those of its compiled script. As much as can be stands beside the
 * same, in runs as long as can be. Methods go by their names, and other functions by what they hold.
 */
function pairUp(ts, sourceText, compiledText) {
  const isStepped = /\bswitch\s*\(([\w$]+)\.prev\s*=\s*\1\.next\)/.test(compiledText),
    source = readSource(ts, sourceText, isStepped),
    compiled = readCompiled(ts, compiledText),
    known = new Map(),
    words = new Map(),
    functions = new Map();
  for (const { row, whole } of [source, compiled])
    for (const one of allIn(row)) {
      const way = wayTo(whole, one.at, one.made);
      Object.assign(one, { part: way.at(-1), unit: way.findLast(({ isWith }) => !isWith) });
    }
  /** What needs a condition to hold is not what needs it not to. */
  const mayMeet = ({ unit: { side } }, { unit }) => (side ?? unit.side) === (unit.side ?? side);

  /** What two functions have in common, or nothing when they cannot be the same. */
  function compare(one, two) {
    if (!known.has(one)) known.set(one, new Map());
    const seen = known.get(one);
    if (!seen.has(two)) {
      const isSame = one.name !== undefined && one.name === two.name,
        hits = isSame || !one.isMember || !two.isMember ? hitsOf(align(one.row, two.row)) : undefined,
        isClose = isSame || 4 * hits >= one.size + two.size;
      seen.set(two, isClose ? { hits, worth: 0.5 + hits + (isSame ? 2 : 0) } : undefined);
    }
    return seen.get(two);
  }
  const hitsOf = pairs => pairs.reduce((sum, [a, b]) => sum + (a.row ? (compare(a, b)?.hits ?? 0) : a.size), 0);
  /** The pairs of what is the same in two rows. */
  function align(one, two) {
    const pairs = [],
      isLong = () => one.length * two.length > MOST;
    if (isLong()) {
      // Of a table all is the same up to a place, and from another on.
      const isSame = (a, b) => a && b && wholeOf(a) === wholeOf(b);
      let from = 0,
        [to, end] = [one.length, two.length];
      while (isSame(one[from], two[from])) pairs.push([one[from], two[from++]]);
      while (to > from && end > from && isSame(one[to - 1], two[end - 1])) pairs.push([one[--to], two[--end]]);
      [one, two] = [one.slice(from, to), two.slice(from, end)];
    }
    if (isLong()) [one, two] = [one, two].map(row => row.filter(item => item.row));
    if (isLong()) return pairs;
    const wide = two.length + 1,
      best = new Float32Array((one.length + 1) * wide),
      run = new Float32Array(best.length),
      close = (i, j) => (one[i].part === one[i + 1].part && two[j].part === two[j + 1].part ? CLOSER : CLOSE);
    for (let i = one.length - 1; i >= 0; i--)
      for (let j = two.length - 1; j >= 0; j--) {
        const at = i * wide + j,
          next = at + wide + 1,
          [a, b] = [one[i], two[j]],
          isSame = (a.row ? b.row : a.word === b.word) && mayMeet(a, b),
          worth = isSame && a.row ? compare(a, b)?.worth : isSame && (a.size || 0.5);
        if (worth) run[at] = worth + Math.max(best[next], run[next] && run[next] + close(i, j));
        best[at] = Math.max(run[at], best[at + wide], best[at + 1]);
      }
    for (let i = 0, j = 0, isRun = false; i < one.length && j < two.length; ) {
      const at = i * wide + j,
        next = at + wide + 1;
      if (run[at] && (isRun || run[at] === best[at])) {
        isRun = run[next] > 0 && run[next] + close(i, j) >= best[next];
        pairs.push([one[i++], two[j++]]);
      } else if (best[at] === best[at + wide]) i++;
      else j++;
    }
    // What a script gives away may be moved to where it does so, but it keeps its name.
    const met = new Set(pairs.flat()),
      isLeft = item => item.row && item.name !== undefined && !met.has(item);
    for (const a of one.filter(isLeft)) {
      const b = two.find(item => item.name === a.name && isLeft(item));
      if (!b || !compare(a, b)) continue;
      pairs.push([a, b]);
      met.add(b);
    }
    return pairs;
  }

  (function take(pairs) {
    for (const [one, two] of pairs)
      if (one.row) {
        functions.set(one.made, two.made);
        take(align(one.row, two.row));
      } else if (!words.has(one.at)) words.set(one.at, two);
  })(align(source.row, compiled.row));
  return { source, compiled, words, functions };
}

/** How a text begins, or what is behind a value in one. */
const TEXT = /["'`}]/;
/** Everything in a row and in the rows inside it. */
const allIn = row => row.flatMap(one => (one.row ? [one, ...allIn(one.row)] : [one]));

/**
 * The parts of a file, one inside the other, that a browser may count on their own. One that `isWith` runs whenever the
 * code around it does. One that `mayMiss` runs only if its `gate` lets it, which is the code around it, or for one that
 * `isLater` the statement before it, which may leave or wait.
 */
function partsOf(ts, file) {
  const { SyntaxKind } = ts,
    choices = new Set([
      ...[SyntaxKind.QuestionQuestionToken, SyntaxKind.QuestionQuestionEqualsToken],
      ...[SyntaxKind.AmpersandAmpersandEqualsToken, SyntaxKind.BarBarEqualsToken]
    ]);
  function open(around, from, to, how) {
    const part = { from, to, parts: [], words: [], gate: around, ...how };
    around?.parts.push(part);
    return part;
  }
  /** How a node runs, if that is not just as the code around it. */
  function apart(node) {
    const { parent } = node;
    if (ts.isFunctionLike(node)) return isCalledAtOnce(ts, node) ? { isWith: true } : { made: node };
    if (ts.isPropertyDeclaration(node) || ts.isDecorator(node) || isWait(ts, node)) return {};
    if (ts.isBlock(node) && ts.isFunctionLike(parent)) return undefined;
    if (parent.tryBlock === node || (ts.isLabeledStatement(parent) && parent.statement === node))
      return { isWith: true };
    const kind = parent.right === node ? parent.operatorToken?.kind : undefined,
      isYes = [parent.thenStatement, parent.whenTrue].includes(node) || kind === SyntaxKind.AmpersandAmpersandToken,
      isNo = [parent.elseStatement, parent.whenFalse].includes(node) || kind === SyntaxKind.BarBarToken;
    if (isYes || isNo)
      return { mayMiss: true, side: isYes !== isOpposite(ts, parent.left ?? parent.condition ?? parent.expression) };
    const isChoice =
      ts.isStatement(node) ||
      ts.isCaseOrDefaultClause(node) ||
      ts.isCatchClause(node) ||
      parent.incrementor === node ||
      choices.has(kind) ||
      (parent.initializer === node && (ts.isParameter(parent) || ts.isBindingElement(parent)));
    return isChoice ? { mayMiss: true } : undefined;
  }
  /** Whether a statement may keep those behind it from running. A loop keeps its own breaks to itself. */
  const leaves = (node, inLoop = false, inSwitch = false) =>
    ts.isReturnStatement(node) ||
    ts.isThrowStatement(node) ||
    (ts.isBreakStatement(node) && (node.label !== undefined || !(inLoop || inSwitch))) ||
    (ts.isContinueStatement(node) && (node.label !== undefined || !inLoop)) ||
    (!ts.isFunctionLike(node) &&
      ts.forEachChild(node, one =>
        leaves(one, inLoop || ts.isIterationStatement(node, false), inSwitch || ts.isSwitchStatement(node))
      )) ||
    false;
  const chainEnd = node =>
    ts.isOptionalChain(node.parent) && node.parent.expression === node ? chainEnd(node.parent) : node.end;
  /** `a, b, c`, into which statements are pressed together. */
  const isList = node => ts.isBinaryExpression(node) && node.operatorToken.kind === SyntaxKind.CommaToken,
    listOf = node => (isList(node) ? [...listOf(node.left), node.right] : [node]);

  /** Gives the part that the links of an optional chain behind this one belong to. */
  function walk(node, around, how = apart(node)) {
    let part = how ? open(around, node.getStart(), node.end, how) : around;
    if (isList(node) && waits(ts, node)) walkList(listOf(node), part);
    else if (node.statements) {
      if (node.expression) walk(node.expression, part);
      walkList(node.statements, part);
    } else
      ts.forEachChild(node, child => {
        if (child === node.questionDotToken) part = open(part, child.getStart(), chainEnd(node), { mayMiss: true });
        else {
          const behind = walk(child, part);
          if (child === node.expression && ts.isOptionalChain(node)) part = behind;
        }
      });
    return part;
  }
  /** Statements run with each other up to one that may leave them or that waits. */
  function walkList(statements, around) {
    let group,
      how = { isWith: true };
    for (const one of statements) {
      const isWaiting = waits(ts, one);
      group ??= open(around, one.getStart(), one.end, how);
      walk(one, group, ts.isFunctionLike(one) ? undefined : { isWith: !isWaiting });
      group.to = one.end;
      if (!isWaiting && !leaves(one)) continue;
      how = { mayMiss: true, isLater: true, gate: group.parts.at(-1) };
      group = undefined;
    }
  }
  const whole = open(undefined, 0, file.end, { made: file });
  walkList(file.statements, whole);
  return whole;
}

/** The parts that hold a place, from the outermost to the innermost, or those around the function that begins there. */
function wayTo(part, at, made) {
  const next = part.parts.find(one => one.from <= at && at < one.to && !(made && one.made === made));
  return next ? [part, ...wayTo(next, at, made)] : [part];
}

/**
 * Leads a source to its compiled script without a map. The rows are [source line, column, script line, column], as
 * `createRunCheck` reads them. It goes from a place to the next row behind it, so every part that may run on its own has
 * a row at its end. What cannot be placed with certainty leads to a line behind the last, of which no count speaks.
 */
export function mapScript(sourceText, compiledText, ts) {
  const { source, compiled, words, functions } = pairUp(ts, sourceText, compiledText),
    [sourceAt, compiledAt] = [sourceText, compiledText].map(placesIn),
    nowhere = [compiledText.split('\n').length, 0],
    places = new Map(),
    rows = [];
  functions.set(source.file, compiled.run);
  const all = allIn(source.row).flatMap(one => (one.row ? [] : [[one.at, one.part]]));
  for (const [at, part] of [...new Map(all)].sort(([one], [two]) => one - two)) {
    const { at: made, unit } = words.get(at) ?? {};
    // Behind a jump a browser counts rightly only up to the next choice, so what stands there goes by where it begins.
    part.words.push({ at, unit, place: unit?.isLater ? unit.from : made });
  }

  /**
   * The words of a part that were found, or nothing when that does not tell where it is: it takes most of them, or all of
   * its texts. Where branches do the same with something else, that is pressed together, and what they do stands in front
   * of the choice or behind it. There, among the `outer` parts, it tells nothing of a branch.
   */
  function foundIn(part, outer) {
    const own = part.words.filter(one => !outer.includes(one.unit)),
      found = own.filter(one => one.unit),
      texts = own.filter(one => TEXT.test(sourceText[one.at])),
      isThere = !own.length || 2 * found.length > own.length || (texts.length > 0 && texts.every(one => one.unit));
    return isThere ? found : undefined;
  }
  /** Where a part is in the script, by the words of what runs with it. */
  const placeOf = (part, outer) =>
    foundIn(part, outer)?.[0]?.place ??
    part.parts
      .filter(one => one.isWith)
      .map(one => placeOf(one, outer))
      .find(one => one !== undefined);
  const add = (at, place) => rows.push([...sourceAt(at), ...(place === undefined ? nowhere : compiledAt(place))]);
  (function write(part, around) {
    const gate = places.get(part.gate),
      outer = part.made ? [] : !part.mayMiss ? around : gate === undefined ? [] : wayTo(compiled.whole, gate),
      found = part.made ? [] : foundIn(part, outer),
      place = part.made
        ? functions.get(part.made)?.body.getStart()
        : found && (found[0]?.place ?? (part.isWith ? gate : undefined) ?? placeOf(part, outer));
    places.set(part, place);
    // How a function begins always runs with it, whatever became of its words.
    const { body } = part.made ?? {};
    if (body) add((body.statements?.[0] ?? body).getStart(), place);
    let { from } = part,
      last = place;
    for (const next of [...part.parts, undefined]) {
      const to = next?.from ?? part.to;
      for (const one of found ?? []) if (from <= one.at && one.at < to) add(one.at, (last = one.place));
      if (from < to) add(to - 1, last);
      if (!next) break;
      write(next, outer);
      from = next.to;
    }
  })(source.whole);
  return rows.sort((one, two) => one[0] - two[0] || one[1] - two[1] || one[2] - two[2] || one[3] - two[3]);
}

/** What people call a place in the code: the names of all that is around it. */
const titleOf = node => (node ? [titleOf(node.parent), node.name?.text].filter(Boolean).join('.') : '');

/** How many functions, texts and numbers a source has, and which of them its compiled script lacks. */
function lacksOf(ts, sourceText, compiledText) {
  const { source, compiled, words, functions } = pairUp(ts, sourceText, compiledText),
    used = new Set(words.values()),
    // A compiler may move words about, so that one is there as well when it is left over on both sides.
    free = Map.groupBy(
      allIn(compiled.row).filter(one => !one.row && !used.has(one)),
      one => one.word
    ),
    isThere = one => (one.row ? functions.has(one.made) : words.has(one.at) || free.get(one.word)?.pop() !== undefined);
  function told(isMeant) {
    const all = allIn(source.row).filter(isMeant),
      missing = all
        .filter(one => !isThere(one))
        .map(({ made, word, at }) => ({
          name: made ? titleOf(made) : word,
          line: source.file.getLineAndCharacterOfPosition(at).line + 1
        }));
    return { all: all.length, missing };
  }
  const startsWith = pattern => one => !one.row && pattern.test(sourceText[one.at]);
  return {
    functions: told(one => one.row),
    texts: told(startsWith(TEXT)),
    numbers: told(startsWith(/[\d.]/))
  };
}

/**
 * Tells how much of a project a build holds, for whoever has to know whether the sources were changed after it was made.
 * `missing` are the scripts that it does not have. Of each of the others it tells how many functions, texts and numbers
 * the source has, and which of them the build lacks. A build that was made from these sources lacks hardly any, and only
 * such as its compiler could leave out.
 */
export function staleOf({ scripts }, { root, roots }, ts) {
  const built = new Set(scripts.map(one => one.file));
  return {
    // A script that is new may not have been given an id so far, so they are looked for in the folders.
    missing: roots
      .flatMap(({ folder }) => keysUnder(path.join(root, folder)).map(key => `${folder}/${key}`))
      .filter(file => /(?<!\.d)\.ts$/.test(file) && !built.has(file)),
    scripts: scripts.map(({ file, text }) => ({
      file,
      ...lacksOf(ts, fs.readFileSync(path.join(root, file), 'utf8'), text)
    }))
  };
}
