// SPDX-License-Identifier: Apache-2.0
/**
 * Finds every `egret.CustomFilter` that the sources of a classic game make: its two shaders with the lines of the
 * TypeScript behind them, the values it begins with, the places that change them, and what it is put on.
 *
 * It only reads. What a game puts together while it runs is said to be unknown here, with the piece that is, and the
 * run of the original tells it instead.
 */
import { createConstants } from './constants.mjs';

/** Members of a filter that the engine kept for itself. A game that touches them leans on how Egret 5 drew. */
const INNER = /^\$(?:vertexSrc|fragmentSrc|shaderKey|uniforms|obj|id|padding|toJson|filterScale)$/;
/** Words that tell that a step is measured in time and not in frames. */
const TIMED =
  /\b(?:dt|delta\w*|elapsed\w*|pass(?:ed)?Time|passed|getTimer|timeStamp|now|Date|timestamp|interval|advancedTime)\b/i;
const EVERY_FRAME = /\bENTER_FRAME\b|["'`](?:enterFrame|render)["'`]|\bstartTick\b|\brequestAnimationFrame\b/;

/** A plain value of what `constants` found: texts lose their places, and lists and objects stay as they are. */
export function plainValue(value) {
  if (value === null || typeof value !== 'object') return value;
  if (typeof value.text === 'string' && Array.isArray(value.marks)) return value.text;
  if (Array.isArray(value)) return value.map(plainValue);
  return Object.fromEntries(Object.entries(value).map(([name, one]) => [name, plainValue(one)]));
}

/**
 * @param sources the files of the game, and `fileOf(source)` their names from its folder.
 * @param read `(name) => { file, text }`: a file among the resources, by its name or address.
 * @returns the filters in the order in which they stand.
 */
export function findFilters({ ts, checker, sources, fileOf, read }) {
  const constants = createConstants({ ts, checker, sources, fileOf, read }),
    { bare, declarationOf, whereOf, settle, settleText } = constants,
    { SyntaxKind } = ts,
    own = new Set(sources),
    textOf = node => node.getText(node.getSourceFile()),
    walk = (node, look) => {
      look(node);
      ts.forEachChild(node, child => walk(child, look));
    };
  // Most games have none, and pay for one look at their words.
  if (!sources.some(source => source.text.includes('CustomFilter'))) return [];

  /** Whether an expression is the class of the engine, or one that a game made of it. */
  const bases = new Map();
  const isFilterClass = (node, depth = 0) => {
    const name = bare(node);
    if (depth > 8 || (!ts.isIdentifier(name) && !ts.isPropertyAccessExpression(name))) return false;
    const made = declarationOf(name);
    if (!made || !own.has(made.getSourceFile())) return /^(?:\w+\.)*CustomFilter$/.test(textOf(name));
    if (ts.isVariableDeclaration(made) || ts.isPropertyDeclaration(made) || ts.isPropertyAssignment(made))
      return Boolean(made.initializer) && isFilterClass(made.initializer, depth + 1);
    if (ts.isImportEqualsDeclaration(made)) return /(?:^|\.)CustomFilter$/.test(textOf(made.moduleReference));
    if (!ts.isClassLike(made)) return false;
    if (!bases.has(made)) {
      bases.set(made, false);
      const base = made.heritageClauses?.find(one => one.token === SyntaxKind.ExtendsKeyword)?.types[0];
      bases.set(made, Boolean(base) && isFilterClass(base.expression, depth + 1));
    }
    return bases.get(made);
  };
  const isEngines = node => {
    const made = declarationOf(bare(node));
    return !made || !own.has(made.getSourceFile()) || !ts.isClassLike(made);
  };

  const makers = [],
    calls = new Map();
  for (const source of sources)
    walk(source, node => {
      if (ts.isNewExpression(node) && isFilterClass(node.expression) && isEngines(node.expression)) makers.push(node);
      else if (ts.isCallExpression(node)) {
        const made = declarationOf(bare(node.expression));
        if (node.expression.kind === SyntaxKind.SuperKeyword) {
          let at = node;
          while (at && !ts.isClassLike(at)) at = at.parent;
          const base = at?.heritageClauses?.find(one => one.token === SyntaxKind.ExtendsKeyword)?.types[0];
          if (base && isFilterClass(base.expression) && isEngines(base.expression)) makers.push(node);
        } else if (made) calls.set(made, [...(calls.get(made) ?? []), node]);
      }
    });
  for (const source of sources)
    walk(source, node => {
      if (!ts.isNewExpression(node)) return;
      const made = declarationOf(bare(node.expression)),
        builder =
          made && ts.isClassLike(made) && made.members.find(one => ts.isConstructorDeclaration(one) && one.body);
      if (builder) calls.set(builder, [...(calls.get(builder) ?? []), node]);
    });

  const functionAround = node => {
    let at = node.parent;
    while (at && !ts.isFunctionLike(at)) at = at.parent;
    return at;
  };
  const nameOfFunction = at => {
    if (!at) return undefined;
    if (ts.isConstructorDeclaration(at)) return 'constructor';
    if (at.name) return textOf(at.name);
    const { parent } = at;
    return parent &&
      (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent))
      ? textOf(parent.name)
      : nameOfFunction(functionAround(at));
  };
  const classAround = node => {
    let at = node;
    while (at && !ts.isClassLike(at)) at = at.parent;
    return at?.name?.text;
  };
  /** The words that a function hands on to its filter, once for every call of it. */
  function variantsOf(node, given = new Map(), depth = 0) {
    const inside = functionAround(node);
    const named = new Set();
    if (inside?.parameters?.length)
      for (const one of node.arguments?.slice(0, 2) ?? [])
        walk(one, at => {
          if (!ts.isIdentifier(at)) return;
          const made = declarationOf(at);
          if (made && inside.parameters.includes(made) && !given.has(made)) named.add(made);
        });
    const callers = named.size && depth < 3 ? (calls.get(inside) ?? []) : [];
    if (!callers.length) return [{ given }];
    return callers.slice(0, 24).map(call => {
      const inner = new Map(given);
      inside.parameters.forEach((one, i) => {
        const argument = call.arguments?.[i] ?? one.initializer;
        if (argument) inner.set(one, { node: argument, given });
      });
      return { given: inner, call };
    });
  }

  /** Where a filter is kept: the variable, the field or the member of an object that gets it. */
  function holderOf(node) {
    let at = node;
    while (at.parent !== undefined && bare(at.parent) !== at.parent) at = at.parent;
    const { parent } = at;
    if (!parent) return undefined;
    if (
      (ts.isVariableDeclaration(parent) || ts.isPropertyDeclaration(parent) || ts.isPropertyAssignment(parent)) &&
      parent.initializer === at
    )
      return parent;
    if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === SyntaxKind.EqualsToken && parent.right === at)
      return declarationOf(bare(parent.left)) ?? undefined;
    return undefined;
  }

  const filters = makers.flatMap(node =>
    variantsOf(node).map(({ given, call }) => {
      const source = node.getSourceFile(),
        { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source)),
        [vertex, fragment, uniforms] = node.arguments ?? [],
        inside = functionAround(node),
        holder = holderOf(node);
      const shaderOf = given_ => {
        if (!given_) return { text: '', marks: [] };
        const told = settleText(given_, given);
        return (
          told.value ?? (told.why ? { why: told.why, where: told.where, code: told.code } : { text: '', marks: [] })
        );
      };
      const starts = {},
        startsAt = {};
      let shared;
      if (uniforms) {
        const literal = bare(uniforms),
          object = ts.isObjectLiteralExpression(literal)
            ? literal
            : (made =>
                made?.initializer && ts.isObjectLiteralExpression(bare(made.initializer)) && bare(made.initializer))(
                declarationOf(literal)
              );
        if (object && object !== literal) shared = textOf(literal);
        for (const one of object?.properties ?? []) {
          if (!one.name || ts.isComputedPropertyName(one.name)) continue;
          const told = ts.isPropertyAssignment(one)
            ? settle(one.initializer, given)
            : ts.isShorthandPropertyAssignment(one)
              ? settle(one.name, given)
              : { why: 'not-constant' };
          starts[one.name.text] = told.why ? null : plainValue(told.value);
          startsAt[one.name.text] = whereOf(one).line;
        }
        if (!object) shared = textOf(literal);
      }
      return {
        node,
        holder,
        about: {
          ...{ file: fileOf(source), line: line + 1, column: character + 1 },
          ...(call && { call: whereOf(call) }),
          ...{ class: classAround(node), method: nameOfFunction(inside), holder: holder?.name && textOf(holder.name) },
          ...(ts.isCallExpression(node) && { extended: classAround(node) }),
          ...{ vertex: shaderOf(vertex), fragment: shaderOf(fragment), uniforms: starts, startsAt },
          ...(shared && { shared }),
          ...{ padding: undefined, changes: [], worn: [], inner: [] }
        }
      };
    })
  );
  if (!filters.length) return [];

  // What is done with them. A filter is known by the place that keeps it, or else by the names of its uniforms.
  const isFilterTyped = node => {
    const type = checker.getTypeAtLocation(node);
    return Boolean(type.flags & ts.TypeFlags.Any) || /CustomFilter$/.test(checker.typeToString(type));
  };
  const filtersAt = (node, names) => {
    const target = bare(node),
      made = declarationOf(target),
      held = made ? filters.filter(one => one.holder === made) : [];
    if (held.length) return { found: held };
    // `const filter = this.wave`
    if (made?.initializer && made.initializer !== node && !ts.isParameter(made)) {
      const [first] = filters.filter(one => one.holder && one.holder === declarationOf(bare(made.initializer)));
      if (first) return { found: [first] };
    }
    const kept = filters.filter(
      one => one.about.extended && target.kind === SyntaxKind.ThisKeyword && classAround(node) === one.about.extended
    );
    if (kept.length) return { found: kept };
    if (!isFilterTyped(target)) return { found: [] };
    const fit = filters.filter(one => names.every(name => Object.hasOwn(one.about.uniforms, name))),
      near = fit.filter(one => one.about.file === fileOf(node.getSourceFile()));
    // The object literal that holds both the filter and the function that moves it.
    const siblings = near.filter(one => {
      let at = one.holder?.parent;
      while (at && !ts.isObjectLiteralExpression(at)) at = at.parent;
      return at && node.pos >= at.pos && node.end <= at.end;
    });
    return { found: siblings.length ? siblings : near.length ? near : fit, loose: !siblings.length };
  };
  /** `X.uniforms`, or a name that stands for one. */
  const uniformsAt = node => {
    const target = bare(node);
    if (ts.isPropertyAccessExpression(target) && target.name.text === 'uniforms') return target.expression;
    if (!ts.isIdentifier(target) && !ts.isPropertyAccessExpression(target)) return undefined;
    const made = declarationOf(target),
      from = made && !ts.isParameter(made) && made.initializer && bare(made.initializer);
    if (from && ts.isPropertyAccessExpression(from) && from.name.text === 'uniforms') return from.expression;
    // The object that was given to the filter, when it has a name.
    const holder =
      made &&
      filters.find(one => {
        const given = one.node.arguments?.[2];
        return given && !ts.isObjectLiteralExpression(bare(given)) && declarationOf(bare(given)) === made;
      });
    return holder ? { filters: [holder] } : undefined;
  };
  const isText = node => ts.isStringLiteralLike(node);
  /** `X.uniforms.center.x` as the filter and the names below it. */
  function parameterAt(node) {
    const names = [];
    let at = bare(node);
    for (let depth = 0; depth < 4; depth++) {
      const from = uniformsAt(at);
      if (from) return names.length ? { from, names } : undefined;
      if (ts.isPropertyAccessExpression(at)) names.unshift(at.name.text);
      else if (ts.isElementAccessExpression(at) && isText(at.argumentExpression))
        names.unshift(at.argumentExpression.text);
      else return undefined;
      at = bare(at.expression);
    }
    return undefined;
  }
  const resolve = ({ from, names }) => (from.filters ? { found: from.filters } : filtersAt(from, names.slice(0, 1)));

  /** How often a line runs, as far as its surroundings say. */
  function clockOf(node, amount) {
    if (amount && TIMED.test(textOf(amount))) return 'time';
    let at = functionAround(node);
    for (let depth = 0; at && depth < 6; depth++) {
      const name = nameOfFunction(at),
        given = ts.isCallExpression(at.parent) && at.parent.arguments.includes(at) ? at.parent : undefined;
      if (given) {
        const text = textOf(given.expression);
        if (EVERY_FRAME.test(textOf(given).slice(0, 200)) || /doFrame$|callLater$/.test(text)) return 'frame';
        if (/setInterval$|setTimeout$|doTimer$/.test(text)) return 'timer';
      }
      if (name) {
        const mentions = new RegExp(`\\b${name.replace(/\W/g, '')}\\b`);
        for (const source of sources) {
          if (!mentions.test(source.text)) continue;
          let clock;
          walk(source, one => {
            if (clock || !ts.isCallExpression(one) || !one.arguments.some(two => mentions.test(textOf(two)))) return;
            const text = textOf(one).slice(0, 300);
            if (EVERY_FRAME.test(text)) clock = 'frame';
            else if (/^[\w.]*(?:setInterval|doTimer)\(/.test(text) || /TimerEvent\.TIMER\b/.test(text)) clock = 'timer';
          });
          if (clock) return clock;
        }
      }
      at = functionAround(at);
    }
    return undefined;
  }
  const number = node => {
    const told = settle(node);
    return typeof told.value === 'number' ? told.value : undefined;
  };
  /** The limit at which a value that only grows begins again: `if (x > 1) x = 0` near the step. */
  function limitOf(node, name) {
    let block = node;
    while (block.parent && !ts.isBlock(block) && !ts.isSourceFile(block)) block = block.parent;
    let found;
    walk(block, one => {
      if (found || !ts.isIfStatement(one)) return;
      const test = bare(one.expression);
      if (!ts.isBinaryExpression(test) || parameterAt(test.left)?.names.join('.') !== name) return;
      const over = [SyntaxKind.GreaterThanToken, SyntaxKind.GreaterThanEqualsToken].includes(test.operatorToken.kind),
        under = [SyntaxKind.LessThanToken, SyntaxKind.LessThanEqualsToken].includes(test.operatorToken.kind),
        at = number(test.right);
      let to;
      walk(one.thenStatement, two => {
        if (
          ts.isBinaryExpression(two) &&
          two.operatorToken.kind === SyntaxKind.EqualsToken &&
          parameterAt(two.left)?.names.join('.') === name
        )
          to ??= number(two.right);
      });
      if ((over || under) && at !== undefined && to !== undefined) found = { [over ? 'above' : 'below']: at, to };
    });
    return found;
  }
  const STEPS = new Map([
    [SyntaxKind.PlusEqualsToken, '+='],
    [SyntaxKind.MinusEqualsToken, '-='],
    [SyntaxKind.AsteriskEqualsToken, '*='],
    [SyntaxKind.EqualsToken, '=']
  ]);
  const tell = (at, change) => {
    const { found, loose } = resolve(at);
    for (const { about } of found) {
      const [name, member] = at.names;
      about.changes.push({ name, ...(member && { member }), ...change, ...(loose && found.length > 1 && { loose }) });
    }
  };
  for (const source of sources)
    walk(source, node => {
      if (ts.isBinaryExpression(node) && STEPS.has(node.operatorToken.kind)) {
        const at = parameterAt(node.left),
          target = bare(node.left);
        if (at) {
          let how = STEPS.get(node.operatorToken.kind),
            amount = node.right;
          // `x = x + 0.01`
          const sum = bare(node.right);
          if (
            how === '=' &&
            ts.isBinaryExpression(sum) &&
            [SyntaxKind.PlusToken, SyntaxKind.MinusToken].includes(sum.operatorToken.kind) &&
            textOf(bare(sum.left)) === textOf(target)
          )
            [how, amount] = [sum.operatorToken.kind === SyntaxKind.PlusToken ? '+=' : '-=', sum.right];
          const name = at.names.join('.'),
            clock = clockOf(node, amount),
            limit = how === '=' ? undefined : limitOf(node, name),
            by = number(amount);
          tell(at, {
            ...{ how, ...(by === undefined ? { with: textOf(amount).slice(0, 120) } : { by }) },
            ...(clock && { clock }),
            ...(limit && { limit }),
            ...whereOf(node)
          });
        } else if (ts.isPropertyAccessExpression(target)) {
          const name = target.name.text;
          if (name === 'padding') {
            const made = declarationOf(bare(target.expression)),
              padded = filters.filter(one => one.holder && one.holder === made);
            const wide = number(node.right);
            for (const { about } of padded) about.padding = wide ?? textOf(node.right).slice(0, 80);
          } else if (name === 'filters') {
            const list = bare(node.right),
              names = ts.isArrayLiteralExpression(list) ? list.elements.map(bare) : [list];
            const wearers = names.map(one =>
              ts.isNewExpression(one) ? filters.filter(two => two.node === one) : filtersAt(one, ['\0']).found
            );
            for (const { about } of new Set(wearers.flat()))
              about.worn.push({
                on: textOf(target.expression),
                type: checker.typeToString(checker.getTypeAtLocation(target.expression)).slice(0, 60),
                ...(names.length > 1 && { among: names.length }),
                ...whereOf(node)
              });
          } else if (INNER.test(name)) noteInner(target);
        }
      } else if (ts.isPropertyAccessExpression(node) && INNER.test(node.name.text)) noteInner(node);
      else if (ts.isCallExpression(node) && /(?:^|\.)Tween\.get$/.test(textOf(node.expression)) && node.arguments[0]) {
        const at = uniformsAt(node.arguments[0])
          ? { from: uniformsAt(node.arguments[0]), names: [] }
          : parameterAt(node.arguments[0]);
        if (!at) return;
        let chain = node.parent;
        while (chain && (ts.isPropertyAccessExpression(chain) || ts.isCallExpression(chain))) {
          if (ts.isCallExpression(chain) && ts.isPropertyAccessExpression(chain.expression)) {
            const [to, duration] = chain.arguments;
            if (/^(?:to|set)$/.test(chain.expression.name.text) && to && ts.isObjectLiteralExpression(bare(to)))
              for (const one of bare(to).properties)
                if (one.name && !ts.isComputedPropertyName(one.name))
                  tell(
                    { from: at.from, names: [...at.names, one.name.text] },
                    {
                      ...{ how: 'tween', clock: 'time' },
                      ...(one.initializer && number(one.initializer) !== undefined && { by: number(one.initializer) }),
                      ...(duration && number(duration) !== undefined && { ms: number(duration) }),
                      ...whereOf(chain)
                    }
                  );
          }
          chain = chain.parent;
        }
      }
    });
  function noteInner(node) {
    const holder = bare(node.expression);
    // Every object of Egret 5 has such members. Only those of a filter count.
    const made = declarationOf(holder),
      touched = filters.filter(
        one =>
          (one.holder && one.holder === made) ||
          (one.about.extended && holder.kind === SyntaxKind.ThisKeyword && classAround(node) === one.about.extended)
      );
    for (const { about } of touched)
      if (!about.inner.some(one => one.name === node.name.text && one.line === whereOf(node).line))
        about.inner.push({ name: node.name.text, ...whereOf(node) });
  }
  return filters.map(one => one.about);
}
