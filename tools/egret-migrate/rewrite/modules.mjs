// SPDX-License-Identifier: Apache-2.0
/**
 * Turns the global scripts of a classic game into modules: every declaration is exported, and every use of one from
 * another file is imported. Namespaces go away, and what stood in them is imported by its name; a namespace of functions
 * that fills a file of its own is imported whole, so that `Rules.start()` still reads that way.
 * A variable that another file changes gets a function that does so. Nothing else in the text changes. What the sources
 * take from the classic engine is listed, place by place.
 */
import path from 'node:path';

const ENGINE = new Set(['egret', 'eui', 'RES', 'dragonBones', 'particle', 'tween', 'gui', 'tiled']);
const posix = file => file.split(path.sep).join('/');
/** Gives `thing` a name like `wanted` that `names` does not hold yet. */
const nameIn = (names, wanted, thing) => {
  let made = wanted;
  for (let i = 2; names.has(made); i++) made = wanted + i;
  names.set(made, thing);
  return made;
};

/**
 * `program` holds the sources and the declarations of the classic engine. `files` maps the name of each source to its
 * path in the new project, without the extension. `libraries` maps the declarations of a script library to the module
 * that the library is now, as `{ file, names }`, and what the page knew of it is imported from there. One that has no
 * module is the engine, or stands on it: what is taken from it is listed with the rest of the engine.
 */
export function toModules({ ts, program, files, libraries = new Map() }) {
  const checker = program.getTypeChecker(),
    sources = program.getSourceFiles().filter(source => files.has(path.resolve(source.fileName))),
    pathOf = source => files.get(path.resolve(source.fileName));
  const isBlock = node =>
      ts.isModuleDeclaration(node) && !(node.flags & ts.NodeFlags.GlobalAugmentation) && ts.isIdentifier(node.name),
    isAmbient = node => node.modifiers?.some(one => one.kind === ts.SyntaxKind.DeclareKeyword);

  /** The namespaces of the game: their members stand on their own now. Those in `whole` are imported as one, from a file. */
  const spaces = new Set(),
    whole = new Map();
  const bodyOf = node => {
    let body = node.body;
    while (body && ts.isModuleDeclaration(body)) body = body.body;
    return body;
  };
  for (const source of sources)
    (function gather(statements, alone) {
      for (const node of statements) {
        if (!isBlock(node) || isAmbient(node) || !node.body) continue;
        let last = node;
        spaces.add(checker.getSymbolAtLocation(node.name));
        while (ts.isModuleDeclaration(last.body))
          (last = last.body), spaces.add(checker.getSymbolAtLocation(last.name));
        const body = bodyOf(node),
          symbol = checker.getSymbolAtLocation(last.name),
          inner = body.statements.some(isBlock);
        const speaks = body.statements.some(
          one =>
            (ts.isFunctionDeclaration(one) || ts.isVariableStatement(one)) &&
            one.modifiers?.some(mark => mark.kind === ts.SyntaxKind.ExportKeyword)
        );
        if (
          alone &&
          !inner &&
          speaks &&
          symbol.declarations.length === 1 &&
          statements.filter(one => !ts.isImportEqualsDeclaration(one)).length === 1
        )
          whole.set(symbol, source);
        gather(body.statements, alone && statements.length === 1);
      }
    })(source.statements, true);
  const { Alias, Class, Enum, Function, Interface, TypeAlias, Variable } = ts.SymbolFlags,
    real = symbol => (symbol && symbol.flags & Alias ? checker.getAliasedSymbol(symbol) : symbol),
    symbolAt = node =>
      real(
        ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
          ? checker.getShorthandAssignmentValueSymbol(node.parent)
          : checker.getSymbolAtLocation(node)
      ),
    /** A class, an enum or a function may share its name with a namespace, and stays when that goes. */
    isThing = symbol => Boolean(symbol.flags & (Class | Enum | Function | Interface | TypeAlias));
  /** The source in which a name is declared at the outermost place that a module can export from, or nothing. */
  const homeOf = symbol => {
    // What adds to a name of the browser or of a library belongs to them.
    if (
      symbol?.declarations?.length &&
      symbol.declarations.every(one => ts.isInterfaceDeclaration(one) || !isOurs(one)) &&
      !symbol.declarations.every(isOurs)
    )
      return undefined;
    for (const declaration of [...(symbol?.declarations ?? [])].sort(
      (one, other) => ts.isModuleDeclaration(one) - ts.isModuleDeclaration(other)
    )) {
      const source = declaration.getSourceFile();
      if (!files.has(path.resolve(source.fileName))) continue;
      let node = ts.isVariableDeclaration(declaration) ? declaration.parent.parent : declaration;
      // What is only declared at the outermost place is known to the whole page.
      if (isAmbient(node) && ts.isSourceFile(node.parent)) continue;
      node = node.parent;
      while (
        node &&
        (ts.isModuleBlock(node) || (ts.isModuleDeclaration(node) && !(isAmbient(node) && ts.isSourceFile(node.parent))))
      )
        node = node.parent;
      if (node === source) return source;
    }
    return undefined;
  };
  /** The libraries by the names that they give to the page. */
  const givers = new Map([...libraries.values()].flatMap(home => [...(home.names ?? [])].map(name => [name, home])));
  /** The library that gave the page a name, or nothing. That name may be declared elsewhere than beside the library. */
  const libraryOf = symbol => {
    const [declaration] = symbol?.declarations ?? [],
      home =
        declaration &&
        (libraries.get(path.resolve(declaration.getSourceFile().fileName)) ??
          (isTold(declaration) || (isOurs(declaration) && !homeOf(symbol)) ? givers.get(symbol.name) : undefined));
    if (!home) return undefined;
    const outer = ts.isVariableDeclaration(declaration) ? declaration.parent.parent : declaration;
    // The declarations of a library may be a module: that itself stands in nothing.
    return outer.parent && ts.isSourceFile(outer.parent) && (home.names?.has(symbol.name) ?? true) ? home : undefined;
  };
  /** Whether the game itself wrote down what this is: in a source, or in declarations of its own. */
  const isOurs = one => files.has(path.resolve(one.getSourceFile().fileName)),
    isTold = one =>
      one.getSourceFile().isDeclarationFile &&
      !program.isSourceFileDefaultLibrary(one.getSourceFile()) &&
      !libraries.has(path.resolve(one.getSourceFile().fileName));

  /**
   * What the game hangs on `window` and then calls by its bare name. The window of a mini game is not where bare names are
   * looked for, so such a use asks `window` as well.
   */
  const hangs = new Set(),
    /** Whether the game only declares a variable: then it is one that the page has. */
    isOfPage = symbol =>
      Boolean(symbol?.declarations?.length) &&
      symbol.declarations.every(
        one =>
          ts.isVariableDeclaration(one) &&
          isAmbient(one.parent.parent) &&
          ts.isSourceFile(one.parent.parent.parent) &&
          (isOurs(one) || isTold(one))
      ),
    isHung = symbol => hangs.has(symbol?.name) && isOfPage(symbol);
  for (const source of sources)
    (function look(node) {
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        const { left } = node,
          name = ts.isPropertyAccessExpression(left)
            ? left.name
            : ts.isElementAccessExpression(left) && ts.isStringLiteral(left.argumentExpression)
              ? left.argumentExpression
              : undefined;
        let holder = left.expression;
        while (
          holder &&
          (ts.isParenthesizedExpression(holder) || ts.isAsExpression(holder) || ts.isTypeAssertionExpression(holder))
        )
          holder = holder.expression;
        if (
          name &&
          holder.getText(source) === 'window' &&
          !checker.getSymbolAtLocation(holder)?.declarations?.some(isOurs)
        )
          hangs.add(name.text);
        // A script sets a variable of the page by its bare name, which no module can.
        if (ts.isIdentifier(left) && isOfPage(checker.getSymbolAtLocation(left))) hangs.add(left.text);
      }
      ts.forEachChild(node, look);
    })(source);

  /** What `import Lamp = stall.Lamp` is another name for, if that is something of the game: its uses take the thing itself. */
  const otherName = node => {
    const target =
      ts.isImportEqualsDeclaration(node) && !ts.isExternalModuleReference(node.moduleReference)
        ? real(checker.getSymbolAtLocation(node.name))
        : undefined;
    return target && (spaces.has(target) || homeOf(target)) ? target : undefined;
  };
  /** What each file gives out, by name. Where two of its namespaces share a name, the later thing gets another one. */
  const given = new Map(),
    nameOf = new Map(),
    members = new Set();
  for (const source of sources) {
    const names = given.set(source, new Map()).get(source);
    (function own(statements, inside) {
      for (const node of statements) {
        if (otherName(node)) continue;
        if (isBlock(node) && !isAmbient(node) && node.body) own(bodyOf(node).statements, true);
        for (const name of ts.isVariableStatement(node)
          ? node.declarationList.declarations.map(one => one.name)
          : [node.name]) {
          const symbol = name && ts.isIdentifier(name) ? checker.getSymbolAtLocation(name) : undefined;
          if (!symbol || nameOf.has(symbol) || (spaces.has(symbol) && !isThing(symbol))) continue;
          nameOf.set(symbol, nameIn(names, name.text, symbol));
          if (inside) members.add(name.text);
        }
      }
    })(source.statements, false);
  }

  /** What `a = 1`, `a += 1` or `a++` changes: the variable where it stands, and what is done to it. */
  const changeOf = node => {
    const { FirstAssignment, LastAssignment, PlusPlusToken, MinusMinusToken } = ts.SyntaxKind,
      isSet =
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind >= FirstAssignment &&
        node.operatorToken.kind <= LastAssignment;
    if (
      !isSet &&
      !(
        (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
        [PlusPlusToken, MinusMinusToken].includes(node.operator)
      )
    )
      return undefined;
    const target = isSet ? node.left : node.operand,
      name = ts.isPropertyAccessExpression(target) ? target.name : target,
      symbol = ts.isIdentifier(name) ? real(checker.getSymbolAtLocation(name)) : undefined;
    return symbol && symbol.flags & Variable
      ? {
          symbol,
          target,
          right: isSet ? node.right : undefined,
          sign: isSet ? node.operatorToken.getText().slice(0, -1) : node.operator === PlusPlusToken ? '+' : '-'
        }
      : undefined;
  };
  /** A module lets no other one change its variables. Those that others change get a function for it. */
  const setters = new Map();
  for (const source of sources)
    (function look(node) {
      const symbol = changeOf(node)?.symbol,
        home = symbol && !setters.has(symbol) && homeOf(symbol);
      if (home && home !== source) {
        const setter = { variable: nameOf.get(symbol) };
        setters.set(symbol, setter);
        nameOf.set(
          setter,
          nameIn(
            given.get(home),
            setter.variable.replace(/^./, one => 'set' + one.toUpperCase()),
            setter
          )
        );
      }
      ts.forEachChild(node, look);
    })(source);

  const made = [];
  for (const source of sources) {
    // A source that is a module already, and says by itself what it takes from others, stays as it is.
    const asked = source.statements.flatMap(one => one.moduleSpecifier ?? []);
    if (asked.length) {
      const homes = asked.map(one => checker.getSymbolAtLocation(one)?.valueDeclaration);
      made.push({
        ...{ file: pathOf(source), from: source.fileName, text: source.text.replace(/\r\n?/g, '\n'), already: true },
        ...{ engine: [], told: [], hung: [], objects: [], needs: [], early: [], libraries: [] },
        uses: homes.filter(one => one && files.has(path.resolve(one.fileName))).map(pathOf)
      });
      continue;
    }
    const text = source.text,
      edits = [],
      imports = new Map(),
      // What this file declares itself keeps its name.
      taken = new Map(given.get(source)),
      engine = [];
    const replace = (start, end, words) => void edits.push({ start, end, words });
    /** The name by which a symbol of another file is known here. */
    const nameFor = (symbol, home) => {
      const list = imports.get(home) ?? imports.set(home, new Map()).get(home);
      return list.get(symbol) ?? list.set(symbol, nameIn(taken, nameOf.get(symbol), symbol)).get(symbol);
    };
    /** The names of what is declared further inside, and those that make way for an import. */
    const inner = new Set(),
      moved = new Map();
    (function look(node) {
      if (ts.isIdentifier(node)) {
        const { parent } = node;
        if (parent.name === node && !ts.isShorthandPropertyAssignment(parent) && !ts.isPropertyAccessExpression(parent))
          inner.add(node.text);
        // What the page has under a name stays what this file means by it.
        else if (members.has(node.text) && !taken.has(node.text)) {
          const symbol = symbolAt(node);
          if (
            symbol?.declarations?.length &&
            !symbol.declarations.some(isOurs) &&
            parent.name !== node &&
            parent.right !== node
          )
            taken.set(node.text, symbol);
        }
      }
      ts.forEachChild(node, look);
    })(source);
    /** `const config = own.config` is about to say `config` twice: the local one gets another name. */
    const clear = (node, known) => {
      if (!inner.has(known)) return known;
      const local = checker
        .getSymbolsInScope(node, Variable | Class | Enum | Function | Interface | TypeAlias)
        .find(one => one.name === known);
      if (!local || moved.has(local) || !local.declarations?.every(isOurs) || homeOf(local)) return known;
      let name = known;
      for (let i = 2; taken.has(name) || inner.has(name); i++) name = known + i;
      inner.add(name);
      moved.set(local, name);
      return known;
    };

    const isType = node => {
      for (let at = node; at; at = at.parent) {
        if (ts.isExpressionWithTypeArguments(at))
          return at.parent.token === ts.SyntaxKind.ImplementsKeyword || ts.isInterfaceDeclaration(at.parent.parent);
        if (ts.isTypeNode(at)) return true;
        if (ts.isStatement(at)) return false;
      }
      return false;
    };
    /** Whether a name is needed as soon as the file is loaded: outside of functions, and of what each object of a class begins with. */
    const isEarly = node => {
      for (let at = node; at && !ts.isSourceFile(at); at = at.parent)
        if (
          ts.isFunctionLike(at) ||
          (ts.isPropertyDeclaration(at) && !at.modifiers?.some(one => one.kind === ts.SyntaxKind.StaticKeyword))
        )
          return false;
      return true;
    };
    let decorated = false;
    const objects = [],
      early = new Set(),
      values = new Set(),
      wholes = new Map(),
      borrowed = new Map(),
      told = new Set(),
      hung = new Set(),
      lineOf = at => source.getLineAndCharacterOfPosition(at).line + 1;
    /** Notes what comes from a library, and whether it is more than a type here. */
    const borrow = (node, symbol) => {
      // A library that is a module says itself what the page calls it.
      const said = checker.getSymbolAtLocation(node),
        one = said?.declarations?.some(ts.isNamespaceExportDeclaration) ? said : symbol,
        name = one?.name ?? node.text,
        // What nobody declares is still what the page had under that name.
        home = one ? libraryOf(one) : givers.get(name);
      if (!home) return false;
      if (home.file === undefined) engine.push({ name, line: lineOf(node.getStart(source)) });
      else {
        const names = borrowed.get(home.file) ?? borrowed.set(home.file, new Map()).get(home.file);
        names.set(name, names.get(name) || !isType(node));
      }
      return true;
    };
    /** Notes a namespace that is used as an object, for there is none any more, and where its members stand. */
    const lose = (node, symbol) => {
      if (!spaces.has(symbol) || isType(node)) return false;
      objects.push({
        name: checker.getFullyQualifiedName(symbol),
        line: lineOf(node.getStart(source)),
        files: symbol.declarations.map(one => files.get(path.resolve(one.getSourceFile().fileName))).filter(Boolean)
      });
      return true;
    };
    /** Notes the declarations of the game's own in which a name is told. */
    const hear = symbol => {
      if (symbol?.declarations?.length && symbol.declarations.every(isTold))
        for (const one of symbol.declarations) told.add(one.getSourceFile().fileName);
    };
    /** The name by which a namespace that is imported whole is known here. */
    const wholeName = (symbol, node) =>
      clear(node, wholes.get(symbol) ?? wholes.set(symbol, nameIn(taken, symbol.name, symbol)).get(symbol));
    const elsewhere = symbol => whole.has(symbol) && whole.get(symbol) !== source;
    /** The whole name of something of a library that was reached from inside of its namespace. */
    const outer = (node, symbol) => {
      if (homeOf(symbol) || !symbol?.declarations?.length) return;
      const [declaration] = symbol.declarations;
      if (
        files.has(path.resolve(declaration.getSourceFile().fileName)) ||
        ts.isTypeParameterDeclaration(declaration) ||
        ts.isParameter(declaration)
      )
        return;
      let block = declaration.parent;
      while (block && !ts.isModuleDeclaration(block))
        block =
          ts.isSourceFile(block) ||
          ts.isClassLike(block) ||
          ts.isInterfaceDeclaration(block) ||
          ts.isTypeLiteralNode(block)
            ? undefined
            : block.parent;
      if (!block || !ts.isIdentifier(block.name) || block.flags & ts.NodeFlags.GlobalAugmentation) return;
      const whole = checker.getFullyQualifiedName(symbol);
      if (whole !== node.text && /^[\w$.]+$/.test(whole)) replace(node.getStart(source), node.getEnd(), whole);
    };
    /** Looks at one name, with the namespaces before it. */
    const use = (node, name) => {
      const symbol = symbolAt(name);
      if (!symbol) return false;
      const home = homeOf(symbol);
      if (!home || (spaces.has(symbol) && !isThing(symbol))) return false;
      const known = home === source ? nameOf.get(symbol) : nameFor(symbol, home);
      if (!isType(node)) {
        values.add(symbol);
        if (isEarly(node)) early.add(home);
      }
      if (node !== name) clear(node, known);
      if (node !== name || known !== name.text) {
        const short = ts.isShorthandPropertyAssignment(node.parent) && node === name;
        replace(node.getStart(source), node.getEnd(), short ? `${name.text}: ${known}` : known);
      }
      return true;
    };
    /** Has a variable of another file changed by the function that it has for that. */
    const change = (node, { symbol, target, right, sign }) => {
      const home = homeOf(symbol),
        setter = setters.get(symbol),
        space = ts.isPropertyAccessExpression(target)
          ? symbolAt(ts.isPropertyAccessExpression(target.expression) ? target.expression.name : target.expression)
          : undefined,
        before = space && elsewhere(space) ? `${wholeName(space, node)}.` : undefined,
        called = one => (before ? before + nameOf.get(one) : (values.add(one), clear(node, nameFor(one, home)))),
        isAlone =
          ts.isExpressionStatement(node.parent) || (ts.isForStatement(node.parent) && node.parent.incrementor === node);
      if (!right) {
        const made = `${called(setter)}(${called(symbol)} ${sign} 1)`;
        return void replace(
          node.getStart(source),
          node.getEnd(),
          ts.isPrefixUnaryExpression(node) || isAlone ? made : `(${made} ${sign === '+' ? '-' : '+'} 1)`
        );
      }
      const wraps = sign && (ts.isBinaryExpression(right) || ts.isConditionalExpression(right));
      replace(
        target.getStart(source),
        right.getStart(source),
        `${called(setter)}(${sign ? `${called(symbol)} ${sign} ` : ''}${wraps ? '(' : ''}`
      );
      visit(right);
      replace(right.getEnd(), right.getEnd(), wraps ? '))' : ')');
    };
    const visit = node => {
      const changed = changeOf(node);
      if (changed && setters.has(changed.symbol) && homeOf(changed.symbol) !== source) return change(node, changed);
      if (ts.isPropertyAccessExpression(node) || ts.isQualifiedName(node)) {
        // The longest chain of namespaces in front of a name goes away with them.
        const chain = [];
        let at = node;
        while (ts.isPropertyAccessExpression(at) || ts.isQualifiedName(at)) {
          chain.unshift(at);
          at = ts.isQualifiedName(at) ? at.left : at.expression;
        }
        for (const one of chain) hear(checker.getSymbolAtLocation(ts.isQualifiedName(one) ? one.right : one.name));
        if (ts.isIdentifier(at)) {
          const first = real(checker.getSymbolAtLocation(at));
          hear(first);
          if (first && elsewhere(first)) {
            const name = wholeName(first, at);
            if (name !== at.text) replace(at.getStart(source), at.getEnd(), name);
            return;
          }
          if (first && spaces.has(first)) {
            let thing = isThing(first) ? [at, at] : undefined,
              space = first;
            for (const one of chain) {
              const name = ts.isQualifiedName(one) ? one.right : one.name,
                symbol = real(checker.getSymbolAtLocation(name));
              if (symbol && elsewhere(symbol))
                return void replace(one.getStart(source), one.getEnd(), wholeName(symbol, one));
              if (symbol && spaces.has(symbol)) {
                thing = isThing(symbol) ? [one, name] : undefined;
                space = symbol;
                continue;
              }
              if (use(one, name)) return;
              space = undefined;
              break;
            }
            if ((thing && use(...thing)) || lose(node, space)) return;
          }
          if (ENGINE.has(at.text) && !(first?.declarations?.length && first.declarations.every(isOurs))) {
            const whole = chain.at(-1).getText(source).replace(/\s+/g, '');
            engine.push({ name: whole.split('.').slice(0, 3).join('.'), line: lineOf(at.getStart(source)) });
          } else if (!spaces.has(first) && !borrow(at, first)) outer(at, first);
        }
      } else if (ts.isIdentifier(node)) {
        const { parent } = node,
          symbol = symbolAt(node);
        hear(symbol);
        const isName =
          (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
          (ts.isQualifiedName(parent) && parent.right === node) ||
          ((ts.isPropertyAssignment(parent) ||
            ts.isMethodDeclaration(parent) ||
            ts.isPropertyDeclaration(parent) ||
            ts.isPropertySignature(parent) ||
            ts.isEnumMember(parent) ||
            ts.isAccessor(parent)) &&
            parent.name === node);
        const declares =
          parent.name === node && !ts.isShorthandPropertyAssignment(parent) && !ts.isPropertyAccessExpression(parent);
        if (declares && nameOf.has(symbol) && nameOf.get(symbol) !== node.text)
          replace(node.getStart(source), node.getEnd(), nameOf.get(symbol));
        if (isName || declares) return;
        if (isHung(symbol)) {
          hung.add(node.text);
          replace(
            node.getStart(source),
            node.getEnd(),
            `${ts.isShorthandPropertyAssignment(parent) ? `${node.text}: ` : ''}window.${node.text}`
          );
        } else if (symbol && elsewhere(symbol)) {
          const name = wholeName(symbol, node);
          if (name !== node.text) replace(node.getStart(source), node.getEnd(), name);
        } else if (!use(node, node) && !lose(node, symbol) && !borrow(node, symbol)) outer(node, symbol);
        return;
      }
      decorated ||= ts.isDecorator(node);
      ts.forEachChild(node, visit);
    };

    const exported = node => node.modifiers?.some(one => one.kind === ts.SyntaxKind.ExportKeyword);
    const unwrap = [];
    /** Whether the file does something as soon as it is loaded. */
    let acts = false;
    (function declare(statements, inside) {
      for (const node of statements) {
        if (isBlock(node) && !isAmbient(node) && node.body) {
          const body = bodyOf(node);
          unwrap.push({ from: node.getStart(source), to: body.statements.pos, end: body.end });
          declare(body.statements, true);
          continue;
        }
        if (otherName(node)) {
          replace(node.getFullStart(), node.getEnd(), '');
          continue;
        }
        const bare =
          ts.isVariableStatement(node) && isAmbient(node) ? node.declarationList.declarations.map(one => one.name) : [];
        if (bare.length && bare.every(name => isHung(checker.getSymbolAtLocation(name)))) {
          // Only `window` knows it from now on, so that nobody calls it by its bare name again.
          const { members } = checker.getSymbolsInScope(node, Interface).find(one => one.name === 'Window') ?? {};
          if (bare.every(name => members?.has(name.text))) replace(node.getFullStart(), node.getEnd(), '');
          else
            replace(node.getStart(source), bare[0].getStart(source), 'declare global {\n  interface Window {\n    '),
              replace(node.getEnd(), node.getEnd(), '\n  }\n}'),
              visit(node);
          continue;
        }
        // What the whole page knows stays known to all of it.
        const merges =
          ts.isInterfaceDeclaration(node) &&
          checker
            .getSymbolAtLocation(node.name)
            ?.declarations?.some(one => !files.has(path.resolve(one.getSourceFile().fileName)));
        if (!inside && (isAmbient(node) || merges) && !ts.isGlobalScopeAugmentation?.(node)) {
          const start = node.getStart(source),
            mark = node.modifiers?.find(one => one.kind === ts.SyntaxKind.DeclareKeyword);
          replace(start, mark ? mark.getEnd() + 1 : start, 'declare global {\n  ');
          replace(node.getEnd(), node.getEnd(), '\n}');
          visit(node);
          continue;
        }
        const names =
          ts.isClassDeclaration(node) ||
          ts.isFunctionDeclaration(node) ||
          ts.isInterfaceDeclaration(node) ||
          ts.isEnumDeclaration(node) ||
          ts.isTypeAliasDeclaration(node) ||
          ts.isVariableStatement(node);
        if (names && !exported(node) && !isAmbient(node))
          replace(node.getStart(source), node.getStart(source), 'export ');
        // What a namespace exports is its own, though it only says the type of it.
        if (ts.isVariableStatement(node) && exported(node) && isAmbient(node))
          replace(
            node.modifiers.find(one => one.kind === ts.SyntaxKind.DeclareKeyword).getStart(source),
            node.declarationList.declarations[0].getStart(source),
            'let '
          );
        acts ||=
          ts.isExpressionStatement(node) ||
          ts.isIfStatement(node) ||
          ts.isIterationStatement(node, false) ||
          ts.isTryStatement(node);
        visit(node);
      }
    })(source.statements, false);
    for (const { from, to, end } of unwrap) {
      replace(from, to, '');
      replace(end - 1, end, '');
    }
    const long = [];
    (function look(node) {
      if (ts.isIdentifier(node) && moved.size) {
        const name = moved.get(symbolAt(node)),
          { parent } = node,
          isShort =
            ts.isShorthandPropertyAssignment(parent) ||
            (ts.isBindingElement(parent) &&
              parent.name === node &&
              !parent.propertyName &&
              ts.isObjectBindingPattern(parent.parent));
        if (name) replace(node.getStart(source), node.getEnd(), isShort ? `${node.text}: ${name}` : name);
      }
      if (node.kind >= ts.SyntaxKind.FirstTemplateToken && node.kind <= ts.SyntaxKind.LastTemplateToken)
        long.push([node.getStart(source), node.getEnd()]);
      ts.forEachChild(node, look);
    })(source);
    // The lines of a namespace that is gone begin a step earlier, but for those inside of a text.
    if (unwrap.length === 1)
      for (const { index, 0: step } of text.slice(0, unwrap[0].end).matchAll(/^(?: {4}|\t)/gm))
        if (index >= unwrap[0].to && !long.some(([from, to]) => index > from && index < to))
          replace(index, index + step.length, '');
    for (const [name, setter] of given.get(source))
      if (setter.variable)
        replace(
          text.length,
          text.length,
          `\n/** Has other files change \`${setter.variable}\`. */\nexport const ${name} = (value: typeof ${setter.variable}) => (${setter.variable} = value);\n`
        );

    edits.sort((one, other) => one.start - other.start || one.end - other.end);
    let written = '',
      at = 0;
    for (const { start, end, words } of edits) {
      if (start < at) continue;
      written += text.slice(at, start) + words;
      at = end;
    }
    written += text.slice(at);
    const own = pathOf(source),
      toward = file => {
        const from = posix(path.relative(path.dirname(own), file));
        return from.startsWith('.') ? from : './' + from;
      },
      pathTo = home => toward(pathOf(home)) + '.ts',
      stars = [...wholes].map(([symbol, name]) => ({
        from: pathTo(whole.get(symbol)),
        words: `import * as ${name} from '${pathTo(whole.get(symbol))}';`
      })),
      lines = [...imports]
        .map(([home, names]) => {
          const from = pathTo(home);
          const list = [...names]
            .map(
              ([symbol, name]) =>
                `${values.has(symbol) ? '' : 'type '}${nameOf.get(symbol) === name ? name : `${nameOf.get(symbol)} as ${name}`}`
            )
            .sort((one, other) => (one.replace('type ', '') < other.replace('type ', '') ? -1 : 1));
          return { from, words: `import { ${list.join(', ')} } from '${from}';` };
        })
        .concat(stars)
        .concat(
          [...borrowed].map(([file, names]) => ({
            from: toward(file),
            words: `import { ${[...names]
              .map(([name, isValue]) => (isValue ? name : 'type ' + name))
              .sort()
              .join(', ')} } from '${toward(file)}';`
          }))
        )
        .sort((one, other) => (one.from < other.from ? -1 : 1))
        .map(one => one.words);
    // Notes at the top of a file, such as a licence, stay above its imports.
    const head = /^(?:\s*\/\*(?!\*)[\s\S]*?\*\/\s*|\s*\/\/[^\n]*\n)*/.exec(written.replace(/^\uFEFF/, ''))[0],
      rest = written.replace(/^\uFEFF/, '').slice(head.length);
    const licence = /copyright|licen[cs]e/i.test(head);
    const body = ((licence ? '' : head) + rest).trim().replace(/\r\n?/g, '\n'),
      isModule = lines.length > 0 || /^export /m.test(body);
    made.push({
      file: own,
      from: source.fileName,
      text:
        (licence ? head.trimEnd() + '\n' : '') +
        (lines.length ? lines.join('\n') + '\n\n' : '') +
        body +
        (isModule ? '' : '\nexport {};') +
        '\n',
      engine,
      told: [...told],
      hung: [...hung],
      objects,
      decorated,
      acts,
      uses: [...new Set([...imports.keys(), ...[...wholes.keys()].map(symbol => whole.get(symbol))])].map(pathOf),
      // Those of them that it does not only take types from, and those that have to be loaded before it.
      needs: [
        ...[...imports]
          .filter(([, names]) => [...names.keys()].some(symbol => values.has(symbol)))
          .map(([home]) => home),
        ...[...wholes.keys()].map(symbol => whole.get(symbol))
      ].map(pathOf),
      early: [...early].filter(home => home !== source).map(pathOf),
      libraries: [...borrowed.keys()]
    });
  }
  return made;
}

/**
 * A field that only said its type was nothing in the older scripts. In a module it is there and empty, and over what the
 * class before it put there. `declare` keeps such a field out of it.
 */
export function quietFields(ts, text) {
  const source = ts.createSourceFile('kept.ts', text, ts.ScriptTarget.Latest, true),
    { StaticKeyword, AbstractKeyword, DeclareKeyword } = ts.SyntaxKind,
    has = (node, ...kinds) => node.modifiers?.some(one => kinds.includes(one.kind)),
    edits = [];
  (function look(node) {
    // What is declared says nothing but types already.
    if (has(node, DeclareKeyword)) return;
    if (ts.isPropertyDeclaration(node) && !node.initializer && !has(node, StaticKeyword, AbstractKeyword)) {
      const { name, exclamationToken: mark } = node;
      edits.push([name.getStart(source), name.getStart(source), 'declare ']);
      // `!` promises what `declare` leaves open, and may not stand beside it.
      if (mark) edits.push([mark.getStart(source), mark.getEnd(), '']);
    }
    ts.forEachChild(node, look);
  })(source);
  return edits.reduceRight((made, [from, to, words]) => made.slice(0, from) + words + made.slice(to), text);
}
