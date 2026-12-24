// SPDX-License-Identifier: Apache-2.0
/**
 * The borders that only the code of the original gives its pictures, as `panel.scale9Grid = new egret.Rectangle(20, 20,
 * 8, 8)`. The pictures are those that the code shows in the same variable or property, read from what stands there: names
 * in quotes, and what callers hand over. Whatever is put together while the game runs is left to a person.
 */
import { edgesOf } from './pictures.mjs';
import { eachNode } from './skins.mjs';

const SHOWS = /^(?:texture|source|bitmapData)$/,
  SIZES = ['width', 'height', 'percentWidth', 'percentHeight'],
  SIDES = [
    ['left', 'right'],
    ['top', 'bottom']
  ];

/** Whether a part of a skin has a size of its own in any state. One that has none is as large as its picture. */
const isSized = ({ props, states = {} }) =>
  [props, ...Object.values(states).map(one => ({ ...props, ...one }))].some(
    one =>
      SIZES.some(name => one[name] !== undefined) || SIDES.some(sides => sides.every(name => one[name] !== undefined))
  );
const picturesOn = ({ props, states = {} }) =>
  [props, ...Object.values(states)].map(one => one.source).filter(one => typeof one === 'string');

/**
 * Finds the borders in the sources `own`, puts those whose pictures are certain on `pictures` and on the parts of `skins`
 * that wear them, and answers with the pictures that got some, `taken`, and the `rest`, for a person to write: places that
 * are `open`, where the code does not say which pictures or which numbers, beside those that are `known`, and places whose
 * `pictures` have other borders elsewhere. `nameOf(file)` is what a source is called, and `wornBy(name)` are the skins of a
 * class.
 */
export function takeBorders({ ts, program, own, nameOf, pictures, skins, wornBy }) {
  const types = program.getTypeChecker(),
    { SyntaxKind } = ts,
    /** By the place where a variable, a property or a class is declared: what it is given, and the pictures that it shows. */
    given = new Map(),
    shown = new Map(),
    calls = new Map(),
    grids = [];
  const add = (map, key, value) => key && (map.has(key) ? map.get(key).push(value) : map.set(key, [value]));
  function bare(node) {
    while (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isTypeAssertionExpression(node) ||
      ts.isNonNullExpression(node)
    )
      node = node.expression;
    return node;
  }
  const isSetting = node => ts.isBinaryExpression(node) && node.operatorToken.kind === SyntaxKind.EqualsToken;
  /** `a.scale9Grid` and `a["scale9Grid"]`, as the object and the name. */
  const memberOf = node => {
    if (ts.isPropertyAccessExpression(node)) return [bare(node.expression), node.name.text];
    return ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)
      ? [bare(node.expression), node.argumentExpression.text]
      : [];
  };
  const around = (node, isWanted) => {
    let at = node.parent;
    while (at && !isWanted(at)) at = at.parent;
    return at;
  };
  /** Where that is declared which an expression names. `this` is declared where its class is. */
  function madeOf(node) {
    if (node.kind === SyntaxKind.ThisKeyword) return around(node, ts.isClassLike);
    const name = ts.isPropertyAccessExpression(node) ? node.name : node;
    if (!ts.isIdentifier(name)) return undefined;
    let symbol = types.getSymbolAtLocation(name);
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = types.getAliasedSymbol(symbol);
    return symbol?.declarations?.find(one => one.body) ?? symbol?.valueDeclaration ?? symbol?.declarations?.[0];
  }
  const baseOf = made =>
    made?.heritageClauses?.find(one => one.token === SyntaxKind.ExtendsKeyword)?.types[0].expression;
  /** What a call runs, by its declaration: a class for `new` and for `super()`. */
  const calledBy = node => {
    const called = bare(node.expression);
    if (called.kind !== SyntaxKind.SuperKeyword) return madeOf(called);
    const base = baseOf(around(node, ts.isClassLike));
    return base && madeOf(base);
  };

  for (const file of own)
    (function walk(node) {
      if (isSetting(node)) {
        const left = bare(node.left),
          [of, name] = memberOf(left);
        if (name === 'scale9Grid') grids.push({ node, of });
        else if (of && SHOWS.test(name)) add(shown, madeOf(of), node);
        add(given, madeOf(left), node);
      } else if ((ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) && node.initializer)
        add(given, node, node);
      else if (ts.isCallExpression(node) || ts.isNewExpression(node)) add(calls, calledBy(node), node);
      ts.forEachChild(node, walk);
    })(program.getSourceFile(file));
  const valueOf = node => bare(node.right ?? node.initializer),
    isNothing = node => node.kind === SyntaxKind.NullKeyword || (ts.isIdentifier(node) && node.text === 'undefined'),
    /** What a variable or a property holds one after the other. */
    held = made => (given.get(made) ?? []).filter(node => !isNothing(valueOf(node)));

  /** What callers give to a parameter, or nothing where nobody calls its function by name. */
  function handedTo(made) {
    const { parent } = made,
      called = ts.isConstructorDeclaration(parent)
        ? parent.parent
        : ts.isArrowFunction(parent) || ts.isFunctionExpression(parent)
          ? parent.parent
          : parent,
      at = parent.parameters.indexOf(made);
    return (calls.get(called) ?? []).map(node => node.arguments?.[at] ?? made.initializer).filter(Boolean);
  }
  /** Adds the pictures that a value stands for to `found`, whose `open` says that it may stand for others as well. */
  function read(value, found, seen) {
    const node = bare(value);
    if (ts.isStringLiteralLike(node)) {
      if (pictures.has(node.text)) found.names.add(node.text);
      else if (node.text) found.open = true;
    } else if (ts.isConditionalExpression(node))
      for (const one of [node.whenTrue, node.whenFalse]) read(one, found, seen);
    else if (ts.isBinaryExpression(node) && /^(?:=|\|\||\?\?)$/.test(node.operatorToken.getText())) {
      if (!isSetting(node)) read(node.left, found, seen);
      read(node.right, found, seen);
    } else if (ts.isCallExpression(node) || ts.isNewExpression(node)) readCall(node, found, seen);
    else if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
      if (isNothing(node)) return;
      const made = madeOf(node);
      if (!made || seen.has(made)) return;
      seen.add(made);
      const values = ts.isParameter(made)
        ? handedTo(made)
        : ts.isEnumMember(made)
          ? [made.initializer].filter(Boolean)
          : held(made).map(valueOf);
      if (!values.length && !shown.has(made)) found.open = true;
      for (const one of [...values, ...(shown.get(made) ?? []).map(valueOf)]) read(one, found, seen);
    } else if (node.kind !== SyntaxKind.NullKeyword) found.open = true;
  }
  /**
   * `RES.getRes('panel_png')`, `new eui.Image('panel_png')` and `createPicture('panel_png', 20, 40)` name their picture. One
   * that is made with nothing shows none yet.
   */
  function readCall(node, found, seen) {
    const given = (node.arguments ?? []).map(bare),
      named = given.filter(one => ts.isStringLiteralLike(one) && pictures.has(one.text)),
      asked = named.length
        ? named
        : given.filter(
            one =>
              ts.isCallExpression(one) ||
              ts.isNewExpression(one) ||
              ts.isConditionalExpression(one) ||
              types.getTypeAtLocation(one).flags & ts.TypeFlags.StringLike ||
              /^(?:egret\.)?(?:Texture|BitmapData)$/.test(types.typeToString(types.getTypeAtLocation(one)))
          );
    for (const one of asked) read(one, found, seen);
    if (!asked.length && (given.length || ts.isCallExpression(node))) found.open = true;
  }
  const functionAround = node =>
    around(node, one => ts.isFunctionLike(one) && !ts.isArrowFunction(one) && one.body) ?? node.getSourceFile();
  /** The pictures of the object that gets the borders of a line. */
  function picturesOf({ node, of }) {
    const found = { names: new Set(), open: false, parts: [] },
      seen = new Set();
    if (ts.isCallExpression(of) || ts.isNewExpression(of)) {
      read(of, found, seen);
      return found;
    }
    const made = madeOf(of);
    if (!made) return { ...found, open: true };
    seen.add(made);
    let looks = shown.get(made) ?? [],
      makes = held(made);
    if (ts.isClassLike(made)) {
      // `this.scale9Grid = …` in a class that is a picture itself.
      const supers = calls.get(baseOf(made) && madeOf(baseOf(made))) ?? [];
      for (const one of supers)
        if (one.expression.kind === SyntaxKind.SuperKeyword && around(one, ts.isClassLike) === made)
          readCall(one, found, seen);
    } else if (ts.isParameter(made)) for (const one of handedTo(made)) read(one, found, seen);
    else if (makes.length > 1) {
      // Another object has the name later on, or in another function: only what belongs to this one counts.
      const inside = functionAround(node),
        here = makes.filter(one => functionAround(one) === inside),
        before = here.filter(one => one.pos < node.pos).at(-1),
        after = here.find(one => one.pos > node.pos)?.pos ?? Infinity,
        isIts = one => functionAround(one) === inside && one.pos >= (before?.pos ?? 0) && one.pos < after;
      found.open = !before || looks.some(one => functionAround(one) !== inside);
      makes = [before].filter(Boolean);
      looks = looks.filter(isIts);
    }
    for (const one of [...makes, ...looks]) read(valueOf(one), found, seen);
    // A part of a skin shows what the skin says.
    const name = ts.isPropertyDeclaration(made) && made.parent.name && made.name.getText();
    if (name && !makes.length)
      for (const skin of wornBy(types.getFullyQualifiedName(types.getSymbolAtLocation(made.parent.name))))
        eachNode(skins.get(skin), part => {
          if (part.id !== name || part.kind !== 'Image' || part.props.scale9Grid !== undefined) return;
          found.parts.push(part);
          for (const one of picturesOn(part)) pictures.has(one) ? found.names.add(one) : (found.open = true);
        });
    if (!found.names.size) found.open = true;
    return found;
  }

  /** A number that is written there, or that a constant holds. */
  function numberOf(value) {
    const node = bare(value);
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (ts.isPrefixUnaryExpression(node) && node.operator === SyntaxKind.MinusToken) return -numberOf(node.operand);
    if (ts.isBinaryExpression(node)) {
      const [one, other] = [node.left, node.right].map(numberOf);
      return { '+': one + other, '-': one - other, '*': one * other, '/': one / other }[node.operatorToken.getText()];
    }
    const only = constantOf(node);
    return only && numberOf(only);
  }
  const constantOf = node => {
    const made = madeOf(node),
      values = made && !ts.isParameter(made) ? (given.get(made) ?? []) : [];
    return values.length === 1 ? valueOf(values[0]) : undefined;
  };
  /** The four numbers of `new egret.Rectangle(…)`. */
  function gridOf(value) {
    let node = bare(value);
    while (isSetting(node)) node = bare(node.right);
    if (ts.isNewExpression(node) && /(?:^|\.)Rectangle$/.test(node.expression.getText())) {
      const numbers = [0, 1, 2, 3].map(at => (node.arguments?.[at] ? numberOf(node.arguments[at]) : 0));
      return numbers.every(Number.isFinite) ? numbers : undefined;
    }
    const only = constantOf(node);
    return only && gridOf(only);
  }

  const places = grids
      .filter(({ node }) => !isNothing(bare(node.right)))
      .map(one => {
        const { names, open, parts } = picturesOf(one),
          source = one.node.getSourceFile(),
          grid = gridOf(one.node.right),
          { line } = source.getLineAndCharacterOfPosition(one.node.getStart());
        return {
          place: `${nameOf(source.fileName)}:${line + 1}`,
          says: one.node.right.getText().replace(/\s+/g, ' '),
          pictures: grid ? [...names].filter(name => pictures.get(name).width) : [...names],
          ...{ grid, open, parts }
        };
      }),
    asked = new Map();
  for (const { grid, pictures: names } of places)
    for (const name of grid ? names : []) {
      const one = pictures.get(name),
        slice = edgesOf(grid, one.width, one.height).join();
      asked.set(one, (asked.get(one) ?? new Set()).add(slice));
    }
  // Borders in the table hold wherever a picture is shown. One that has others elsewhere, or none, is no picture for it.
  for (const place of places) if (place.grid) for (const part of place.parts) part.props.scale9Grid = place.grid;
  for (const skin of skins.values())
    eachNode(skin, part => {
      if (part.kind !== 'Image' || !isSized(part) || /^(?:repeat|clip)$/.test(part.props.fillMode)) return;
      for (const one of picturesOn(part).map(name => pictures.get(name)))
        if (asked.has(one))
          asked
            .get(one)
            .add(part.props.scale9Grid ? edgesOf(part.props.scale9Grid, one.width, one.height).join() : 'none');
    });
  const taken = new Set();
  for (const [one, slices] of asked) {
    if (one.slice) slices.add(one.slice.join());
    if (slices.size > 1) continue;
    if (!one.slice) taken.add(one);
    one.slice = [...slices][0].split(',').map(Number);
  }
  const isPlaced = (name, grid) => {
    const one = pictures.get(name);
    return grid && one.slice?.join() === edgesOf(grid, one.width, one.height).join();
  };
  return {
    taken: [...taken],
    rest: places.flatMap(({ place, says, grid, pictures: names, open }) => {
      const [known, left] = [true, false].map(wanted => names.filter(name => Boolean(isPlaced(name, grid)) === wanted)),
        idOf = name => pictures.get(name).id;
      if (open || !grid) return [{ place, says, open: true, known: known.map(idOf) }];
      return left.length
        ? [
            {
              ...{ place, says },
              pictures: left.map(name => {
                const { width, height } = pictures.get(name);
                return { id: idOf(name), slice: edgesOf(grid, width, height) };
              })
            }
          ]
        : [];
    })
  };
}
