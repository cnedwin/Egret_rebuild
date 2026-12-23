// SPDX-License-Identifier: Apache-2.0
/**
 * What only the code says of the parts of a skin: the skin that the rows of a list wear, which parts hear touches, and
 * which motions begin again at their end.
 * It is written into the skins as they were read, so that the interface that is made of them has it from the start.
 */
import { eachNode } from './skins.mjs';

const LISTS = new Set(['List', 'DataGroup', 'TabBar']);
/** The kinds that take touches over what they draw alone, unless they are told to take them everywhere. */
const PLAIN = new Set(['Image', 'Label', 'Rect', 'Group', 'Skin', 'BitmapLabel', 'Component']);
const TOUCH = /TouchEvent\.|^["'`]touch/;

/** The classes in the sources with their names in full, in the order in which they stand. */
function classesOf(ts, program, own) {
  const found = new Map();
  for (const file of own)
    (function look(node, inside) {
      if (ts.isModuleDeclaration(node)) inside = [...inside, node.name.text];
      if (ts.isClassDeclaration(node) && node.name) found.set([...inside, node.name.text].join('.'), node);
      else ts.forEachChild(node, child => look(child, inside));
    })(program.getSourceFile(file), []);
  return found;
}

/**
 * Marks the nodes of the skins. Returns how many lists got rows and how many parts hear touches, `wornBy(name)`, the skins
 * that a class of the game puts on itself, and `dressed`, the kind of control that the code puts a skin on, by skin.
 */
export function wireSkins({ ts, program, own, units, skins, nameOf }) {
  // Nodes know the text that they stand for once the program is bound.
  const types = program.getTypeChecker(),
    classes = classesOf(ts, program, own),
    parents = new Map(units.map(unit => [unit.class, unit.extends])),
    line = name => [name, ...(parents.get(name) ?? [])].filter(one => classes.has(one));
  const eachIn = (node, visit) => void ts.forEachChild(node, child => (visit(child), eachIn(child, visit)));
  const isThis = node =>
    node.kind === ts.SyntaxKind.ThisKeyword ||
    ((ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) &&
      isThis(node.expression));
  const isSet = (node, name) =>
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isPropertyAccessExpression(node.left) &&
    node.left.name.text === name;
  const last = value =>
    ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.EqualsToken ? last(value.right) : value;
  /** A name in the code, as `setting.MiniTab`, belongs to a class in this namespace or in one around it. */
  const classAt = (name, inside) => {
    for (let around = inside.split('.').slice(0, -1); ; around = around.slice(0, -1)) {
      const full = [...around, name].join('.');
      if (classes.has(full)) return full;
      if (!around.length) return undefined;
    }
  };

  /** A field by its name, and the parts that its class gathers in it: `this.lists = [this.a, this.b]`, `{ a: this.a }`. */
  function named(name) {
    const [field] = types.getSymbolAtLocation(name)?.declarations ?? [],
      owner = field && ts.isPropertyDeclaration(field) ? field.parent : undefined,
      made = [];
    if (owner && !gathering.has(field)) {
      gathering.add(field);
      if (field.initializer && holdsMany(field.initializer)) made.push(...partsOf(field.initializer));
      eachIn(owner, node => {
        if (isSet(node, name.text) && isThis(node.left.expression) && holdsMany(node.right))
          made.push(...partsOf(node.right));
        else if (
          ts.isCallExpression(node) &&
          ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === 'push' &&
          ts.isPropertyAccessExpression(node.expression.expression) &&
          isThis(node.expression.expression.expression) &&
          node.expression.expression.name.text === name.text
        )
          made.push(...node.arguments.flatMap(partsOf));
      });
      gathering.delete(field);
    }
    return [name.text, ...made];
  }
  const gathering = new Set(),
    holdsMany = value => ts.isArrayLiteralExpression(value) || ts.isObjectLiteralExpression(value);
  /**
   * The parts that an expression stands for: `this.btnGo` by its name, `this['lane' + i]` by how its names begin, and a
   * variable by what it was made of or goes through.
   */
  function partsOf(value) {
    if (isThis(value)) return ['this'];
    if (
      ts.isParenthesizedExpression(value) ||
      ts.isAsExpression(value) ||
      ts.isTypeAssertionExpression(value) ||
      ts.isNonNullExpression?.(value)
    )
      return partsOf(value.expression);
    if (ts.isArrayLiteralExpression(value)) return value.elements.flatMap(partsOf);
    if (ts.isObjectLiteralExpression(value))
      return value.properties.flatMap(one => (ts.isPropertyAssignment(one) ? partsOf(one.initializer) : []));
    if (ts.isPropertyAccessExpression(value)) return isThis(value.expression) ? named(value.name) : [];
    if (ts.isElementAccessExpression(value)) {
      if (!isThis(value.expression)) return partsOf(value.expression);
      if (!value.argumentExpression) return [];
      let first = value.argumentExpression;
      while (ts.isBinaryExpression(first)) first = first.left;
      if (ts.isStringLiteralLike(first))
        return [
          first === value.argumentExpression ? first.text : new RegExp(`^${first.text.replace(/[^\w]/g, '\\$&')}\\w+$`)
        ];
      return ts.isTemplateExpression(first) && first.head.text
        ? [new RegExp(`^${first.head.text.replace(/[^\w]/g, '\\$&')}\\w+$`)]
        : [];
    }
    if (!ts.isIdentifier(value)) return [];
    const [made] = types.getSymbolAtLocation(value)?.declarations ?? [];
    if (!made) return [];
    if (ts.isVariableDeclaration(made)) {
      if (made.initializer) return partsOf(made.initializer);
      const loop = made.parent.parent;
      return ts.isForOfStatement(loop) ? partsOf(loop.expression) : [];
    }
    // `[this.a, this.b].forEach(part => …)`
    const call = ts.isParameter(made) && made.parent.parameters[0] === made ? made.parent.parent : undefined;
    return call &&
      ts.isCallExpression(call) &&
      ts.isPropertyAccessExpression(call.expression) &&
      /^(?:forEach|map)$/.test(call.expression.name.text)
      ? partsOf(call.expression.expression)
      : [];
  }

  const skinAt = value => {
    if (!value) return undefined;
    const text = ts.isStringLiteralLike(value) ? value.text : value.getText();
    return skins.has(text) ? text : nameOf(text);
  };
  /** The skins that are set as `skinName`: `isWide ? 'WideSkin' : 'SlimSkin'` sets one of two. */
  const skinsIn = value => {
    if (ts.isParenthesizedExpression(value)) return skinsIn(value.expression);
    return ts.isConditionalExpression(value)
      ? [value.whenTrue, value.whenFalse].flatMap(skinsIn)
      : [skinAt(value)].filter(Boolean);
  };
  /** The class of EUI that a value is of, or goes back to. */
  const kindOf = value => {
    for (let type = types.getTypeAtLocation(value); type?.isClassOrInterface(); type = types.getBaseTypes(type)[0]) {
      const [, kind] = /^eui\.(\w+)$/.exec(types.getFullyQualifiedName(type.symbol)) ?? [];
      if (kind) return kind;
    }
    return undefined;
  };
  /** The skins that a class puts on itself, and those that it hands to the class it extends. */
  const worn = name => {
    const found = [];
    eachIn(classes.get(name), node => {
      if (isSet(node, 'skinName') && isThis(node.left.expression)) found.push(...skinsIn(last(node.right)));
      else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.SuperKeyword)
        found.push(...node.arguments.filter(one => ts.isStringLiteralLike(one)).map(skinAt));
    });
    return found.filter(Boolean);
  };
  const skinOf = name => line(name).flatMap(worn)[0];
  /** What a function that picks the class of a row for an item can answer, with the skin of each. */
  const choices = (value, name) => {
    const [method] =
        ts.isPropertyAccessExpression(value) && isThis(value.expression)
          ? line(name)
              .map(one => classes.get(one).members.find(member => member.name?.getText() === value.name.text))
              .filter(Boolean)
          : [value],
      found = new Map();
    if (method)
      eachIn(method, node => {
        const row = (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) && classAt(node.getText(), name),
          skin = row && skinOf(row);
        if (skin) found.set(row, skin);
      });
    return [...found].map(([row, skin]) => ({ row, skin }));
  };

  const count = { rows: 0, touched: 0 },
    dressed = new Map();
  const mark = (name, wanted, visit) =>
    line(name)
      .flatMap(worn)
      .forEach(skin => {
        if (wanted.includes('this')) visit(skins.get(skin));
        eachNode(skins.get(skin), node => {
          if (
            node.id !== undefined &&
            wanted.some(one => (typeof one === 'string' ? one === node.id : one.test(node.id)))
          )
            visit(node);
        });
      });
  const giveRow = given => node => {
    if (!LISTS.has(node.kind) || node.props.itemRendererSkinName || node.slots?.itemRendererSkinName || node.choices)
      return;
    if (given.skin) node.props.itemRendererSkinName = given.skin;
    else if (given.choices.length === 1) node.props.itemRendererSkinName = given.choices[0].skin;
    else if (given.choices.length) node.choices = given.choices;
    else return;
    count.rows++;
  };
  // A skin may name the class of its rows itself.
  for (const skin of skins.values())
    eachNode(skin, node => {
      const row =
        typeof node.props?.itemRenderer === 'string' &&
        classes.has(node.props.itemRenderer) &&
        skinOf(node.props.itemRenderer);
      if (row) giveRow({ skin: row })(node);
    });
  for (const [name, node] of classes)
    eachIn(node, one => {
      if (isSet(one, 'itemRenderer') || isSet(one, 'itemRendererSkinName') || isSet(one, 'itemRendererFunction')) {
        const value = last(one.right),
          what = one.left.name.text,
          row = what === 'itemRenderer' ? classAt(value.getText(), name) : undefined;
        const given =
          what === 'itemRendererFunction'
            ? { choices: choices(value, name) }
            : { skin: what === 'itemRenderer' ? row && skinOf(row) : skinAt(value) };
        if (given.skin || given.choices) mark(name, partsOf(one.left.expression), giveRow(given));
      } else if (isSet(one, 'skinName') && !isThis(one.left.expression)) {
        const kind = kindOf(one.left.expression);
        if (kind) for (const skin of skinsIn(last(one.right))) if (!dressed.has(skin)) dressed.set(skin, kind);
      } else if (
        ts.isCallExpression(one) &&
        ts.isPropertyAccessExpression(one.expression) &&
        /^(?:addEventListener|once)$/.test(one.expression.name.text) &&
        one.arguments[0] &&
        TOUCH.test(one.arguments[0].getText())
      )
        mark(name, partsOf(one.expression.expression), part => {
          if (part.solid || (part.kind !== undefined && !PLAIN.has(part.kind)) || part.custom) return;
          part.solid = true;
          count.touched++;
        });
      // `playAnimation(this.aniGo, true)`, as the editor of EUI taught it: the code has the motion loop, not the skin.
      else if (
        ts.isCallExpression(one) &&
        one.arguments[1]?.kind === ts.SyntaxKind.TrueKeyword &&
        /play\w*$/i.test(one.expression.getText())
      ) {
        const ids = partsOf(one.arguments[0]);
        for (const skin of line(name).flatMap(worn))
          for (const motion of skins.get(skin).motions ?? [])
            if (ids.includes(motion.id)) for (const item of motion.items) item.loop = true;
      }
    });
  return { ...count, dressed, wornBy: name => (classes.has(name) ? worn(name) : []) };
}
