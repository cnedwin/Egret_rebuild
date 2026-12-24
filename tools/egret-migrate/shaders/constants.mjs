// SPDX-License-Identifier: Apache-2.0
/**
 * Works out what an expression of a classic game always stands for, as far as that needs no running: words put together
 * with plus signs, templates, joined lists, constants, members of static objects and files among the resources. Games
 * keep the sources of their shaders in all of these. Every text remembers where in the sources each of its lines stands,
 * so that a finding in a shader leads back to the TypeScript that holds it.
 *
 * Nothing here runs code of the game.
 */

/** A text and where it comes from: from the character `at` on, its lines count from `line` of `file`. */
const plain = (text, where) => ({ text, marks: text ? [{ at: 0, ...where }] : [] });

/** Puts texts together, with the places of each. */
export function joinTexts(parts) {
  let text = '';
  const marks = [];
  for (const part of parts) {
    for (const mark of part.marks) marks.push({ ...mark, at: mark.at + text.length });
    text += part.text;
  }
  return { text, marks };
}

/** Where in the sources a line of a text stands, counted from 1. */
export function placeOfLine({ text, marks }, line) {
  let at = 0;
  for (let left = line - 1; left > 0; left--) {
    const next = text.indexOf('\n', at);
    if (next < 0) break;
    at = next + 1;
  }
  // What makes a line begins with its first sign: an empty piece before it tells nothing.
  while (at < text.length && /[ \t]/.test(text[at])) at++;
  let found = marks[0];
  for (const mark of marks) if (mark.at <= at) found = mark;
  return found && { file: found.file, line: found.line };
}

/** Why an expression has no constant value. */
class Unknown extends Error {}

/**
 * @param read `(name) => text`: what a file among the resources holds, by its name or address, or nothing.
 */
export function createConstants({ ts, checker, sources, fileOf, read = () => undefined }) {
  const { SyntaxKind } = ts;
  const whereOf = node => {
    const source = node.getSourceFile();
    return { file: fileOf(source), line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1 };
  };
  const fail = (node, why) => {
    throw Object.assign(new Unknown(why), { why, where: whereOf(node), code: node.getText().slice(0, 120) });
  };
  const bare = node => {
    while (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isTypeAssertionExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isSatisfiesExpression?.(node)
    )
      node = node.expression;
    return node;
  };
  const symbolOf = node => {
    const name = ts.isPropertyAccessExpression(node) ? node.name : node;
    const symbol =
      name.parent && ts.isShorthandPropertyAssignment(name.parent)
        ? checker.getShorthandAssignmentValueSymbol(name.parent)
        : checker.getSymbolAtLocation(name);
    return symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  };
  const declarationOf = node => {
    const symbol = symbolOf(node);
    return symbol?.valueDeclaration ?? symbol?.declarations?.[0];
  };

  /** Every place that gives a variable or a property a value after it was made, by its declaration. */
  let writes;
  const writesOf = declaration => {
    if (!writes) {
      writes = new Map();
      const note = (target, how) => {
        const made = declarationOf(bare(target));
        if (made) writes.set(made, [...(writes.get(made) ?? []), how]);
      };
      const look = node => {
        if (
          ts.isBinaryExpression(node) &&
          node.operatorToken.kind >= SyntaxKind.FirstAssignment &&
          node.operatorToken.kind <= SyntaxKind.LastAssignment
        )
          note(node.left, node);
        else if (
          (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
          (node.operator === SyntaxKind.PlusPlusToken || node.operator === SyntaxKind.MinusMinusToken)
        )
          note(node.operand, node);
        ts.forEachChild(node, look);
      };
      sources.forEach(look);
    }
    return writes.get(declaration) ?? [];
  };

  /** The words of a template or a literal, with a place for each of its lines. */
  function literalText(node, text) {
    const source = node.getSourceFile(),
      raw = node.getText(source),
      where = whereOf(node),
      marks = text ? [{ at: 0, ...where }] : [];
    // A line of the source ends in the text only where the literal goes over several lines; `\n` stays on its own.
    let line = where.line,
      from = 0;
    for (const [sign] of raw.matchAll(/\\(?:\r\n|[^])|\r\n|\n/g)) {
      const isEscaped = sign[0] === '\\';
      if (isEscaped && sign !== '\\n') {
        if (/[\r\n]/.test(sign.slice(1))) line++;
        continue;
      }
      if (!isEscaped) line++;
      const end = text.indexOf('\n', from);
      if (end < 0) break;
      from = end + 1;
      if (from < text.length) marks.push({ at: from, file: where.file, line });
    }
    return { text, marks };
  }

  const isText = value =>
    value !== null && typeof value === 'object' && typeof value.text === 'string' && 'marks' in value;
  const asText = (value, node) => {
    if (isText(value)) return value;
    if (typeof value === 'number' || typeof value === 'boolean') return plain(String(value), whereOf(node));
    return fail(node, 'not-text');
  };

  /** What a call gives whose function says it at once: one `return`, and nothing before it. */
  function returnedBy(node, made, given) {
    const { body } = made;
    if (!body || !made.parameters) return undefined;
    let result = body;
    if (ts.isBlock(body)) {
      const [only] = body.statements;
      if (body.statements.length !== 1 || !ts.isReturnStatement(only) || !only.expression) return undefined;
      result = only.expression;
    }
    const inner = new Map(given);
    made.parameters.forEach((one, i) => {
      if (!ts.isIdentifier(one.name)) return;
      const value = node.arguments[i] ?? one.initializer;
      if (value) inner.set(one, { node: value, given });
    });
    return { result, inner };
  }

  /** The name of a file that a call of the resource manager asks for. */
  const askedFor = (call, given, depth) => {
    const name = ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : '';
    if (!/^(?:getRes|getResAsync|getResByUrl)$/.test(name) || !/\bRES\b/.test(call.expression.expression.getText()))
      return undefined;
    return call.arguments[0] && asText(value(call.arguments[0], given, depth), call).text;
  };
  const fileText = (node, name) => {
    const found = read(name);
    if (found === undefined) return fail(node, 'no-resource');
    const text = found.text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n'),
      marks = [];
    // A table of shaders: each of its texts stands on one line of the file.
    if (/\.json$/i.test(found.file)) {
      const lines = text.split('\n'),
        placed = one => {
          if (Array.isArray(one)) return one.map(placed);
          if (one !== null && typeof one === 'object')
            return Object.fromEntries(Object.entries(one).map(([key, inner]) => [key, placed(inner)]));
          if (typeof one !== 'string') return one;
          const line = lines.findIndex(row => row.includes(JSON.stringify(one))) + 1;
          return plain(one, { file: found.file, line: line || 1 });
        };
      try {
        return placed(JSON.parse(text));
      } catch {
        return fail(node, 'no-resource');
      }
    }
    for (let at = 0, line = 1; at < text.length; line++) {
      marks.push({ at, file: found.file, line });
      const end = text.indexOf('\n', at);
      if (end < 0) break;
      at = end + 1;
    }
    return { text, marks };
  };

  /** What a variable or a property holds that is made once. Pieces added right after it count as well. */
  function heldBy(node, made, given, depth) {
    if (ts.isEnumMember(made)) {
      const constant = checker.getConstantValue(made);
      return typeof constant === 'number' ? constant : plain(String(constant), whereOf(made));
    }
    if (ts.isShorthandPropertyAssignment(made))
      return heldBy(node, declarationOf(made.name) ?? fail(node, 'unknown-name'), given, depth);
    if (ts.isParameter(made)) {
      if (given.has(made)) {
        const { node: argument, given: outer } = given.get(made);
        return value(argument, outer, depth);
      }
      // `RES.getResAsync("wave_glsl", text => …)`
      const call = made.parent.parent;
      if (ts.isCallExpression(call) && made.parent.parameters[0] === made) {
        const name = askedFor(call, given, depth);
        if (name !== undefined) return fileText(node, name);
      }
      return fail(node, 'parameter');
    }
    const isHeld = ts.isVariableDeclaration(made) || ts.isPropertyDeclaration(made) || ts.isPropertyAssignment(made);
    if (!isHeld) return fail(node, 'unknown-name');
    const later = writesOf(made).filter(one => one.getStart() !== made.getStart()),
      sets = later.filter(
        one => !(ts.isBinaryExpression(one) && one.operatorToken.kind === SyntaxKind.PlusEqualsToken)
      ),
      adds = later.filter(one => !sets.includes(one));
    // One value, given where it is made or in one place later.
    const first = made.initializer ?? (sets.length === 1 && ts.isBinaryExpression(sets[0]) ? sets[0].right : undefined);
    if (!first || sets.length > (made.initializer ? 0 : 1)) return fail(node, first ? 'changes' : 'no-value');
    const begun = value(first, given, depth);
    if (!adds.length) return begun;
    const block = adds[0].parent.parent;
    if (!adds.every(one => ts.isExpressionStatement(one.parent) && one.parent.parent === block))
      return fail(node, 'changes');
    return joinTexts([
      asText(begun, node),
      ...adds
        .filter(one => one.getEnd() < node.getStart() || one.getSourceFile() !== node.getSourceFile())
        .map(one => asText(value(one.right, given, depth), one))
    ]);
  }

  function value(given_, given = new Map(), depth = 0) {
    const node = bare(given_);
    if (depth > 40) return fail(node, 'too-deep');
    const next = child => value(child, given, depth + 1);
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return literalText(node, node.text);
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (node.kind === SyntaxKind.TrueKeyword) return true;
    if (node.kind === SyntaxKind.FalseKeyword) return false;
    if (node.kind === SyntaxKind.NullKeyword || (ts.isIdentifier(node) && node.text === 'undefined')) return null;
    if (ts.isTemplateExpression(node))
      return joinTexts([
        literalText(node.head, node.head.text),
        ...node.templateSpans.flatMap(span => [
          asText(next(span.expression), span.expression),
          literalText(span.literal, span.literal.text)
        ])
      ]);
    if (ts.isPrefixUnaryExpression(node)) {
      const inner = next(node.operand);
      if (typeof inner !== 'number') return fail(node, 'not-constant');
      return node.operator === SyntaxKind.MinusToken
        ? -inner
        : node.operator === SyntaxKind.PlusToken
          ? inner
          : fail(node, 'not-constant');
    }
    if (ts.isBinaryExpression(node)) {
      const [one, other] = [next(node.left), next(node.right)],
        sign = node.operatorToken.kind;
      if (typeof one === 'number' && typeof other === 'number') {
        if (sign === SyntaxKind.PlusToken) return one + other;
        if (sign === SyntaxKind.MinusToken) return one - other;
        if (sign === SyntaxKind.AsteriskToken) return one * other;
        if (sign === SyntaxKind.SlashToken) return one / other;
      } else if (sign === SyntaxKind.PlusToken) return joinTexts([asText(one, node.left), asText(other, node.right)]);
      return fail(node, 'not-constant');
    }
    if (ts.isArrayLiteralExpression(node)) return node.elements.map(next);
    if (ts.isObjectLiteralExpression(node)) {
      const fields = {};
      for (const one of node.properties) {
        if (ts.isPropertyAssignment(one) && !ts.isComputedPropertyName(one.name))
          fields[one.name.text] = next(one.initializer);
        else if (ts.isShorthandPropertyAssignment(one)) fields[one.name.text] = heldBy(node, one, given, depth + 1);
        else return fail(one, 'not-constant');
      }
      return fields;
    }
    if (ts.isCallExpression(node)) {
      const name = askedFor(node, given, depth + 1);
      if (name !== undefined) return fileText(node, name);
      const { expression } = node;
      if (ts.isPropertyAccessExpression(expression)) {
        const method = expression.name.text,
          [first, second] = node.arguments;
        if (method === 'join') {
          const list = next(expression.expression);
          if (!Array.isArray(list)) return fail(node, 'not-constant');
          const between = first ? asText(next(first), first).text : ',';
          return joinTexts(list.flatMap((one, i) => [...(i ? [{ text: between, marks: [] }] : []), asText(one, node)]));
        }
        if (method === 'concat') {
          const begun = next(expression.expression);
          return Array.isArray(begun)
            ? begun.concat(...node.arguments.map(next))
            : joinTexts([asText(begun, node), ...node.arguments.map(one => asText(next(one), one))]);
        }
        if (method === 'toString' && !first) return asText(next(expression.expression), node);
        if (method === 'toFixed') {
          const number = next(expression.expression);
          if (typeof number === 'number') return plain(number.toFixed(first ? next(first) : 0), whereOf(node));
        }
        if (method === 'trim' && !first) {
          const { text, marks } = asText(next(expression.expression), node),
            from = text.length - text.trimStart().length,
            kept = marks.filter((one, i) => (marks[i + 1]?.at ?? Infinity) > from);
          return { text: text.trim(), marks: kept.map(one => ({ ...one, at: Math.max(0, one.at - from) })) };
        }
        if (method === 'replace' && second && !ts.isRegularExpressionLiteral(first)) {
          const whole = asText(next(expression.expression), node),
            [from, to] = [asText(next(first), first).text, asText(next(second), second)],
            at = whole.text.indexOf(from);
          if (at < 0) return whole;
          const shift = to.text.length - from.length;
          return {
            text: whole.text.slice(0, at) + to.text + whole.text.slice(at + from.length),
            marks: whole.marks.map(one => (one.at > at ? { ...one, at: Math.max(at, one.at + shift) } : one))
          };
        }
      }
      const made = declarationOf(expression),
        told =
          made &&
          returnedBy(node, made.initializer && ts.isArrowFunction(made.initializer) ? made.initializer : made, given);
      return told ? value(told.result, told.inner, depth + 1) : fail(node, 'call');
    }
    if (ts.isElementAccessExpression(node)) {
      const [object, name] = [next(node.expression), next(node.argumentExpression)],
        found = object?.[isText(name) ? name.text : name];
      return found === undefined ? fail(node, 'unknown-name') : found;
    }
    if (ts.isPropertyAccessExpression(node) && /^Math\.(?:PI|E|SQRT2)$/.test(node.getText()))
      return Math[node.name.text];
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
      const made = declarationOf(node);
      if (made) return heldBy(node, made, given, depth + 1);
      // Without declarations a member is still known by the object it is read from.
      if (ts.isPropertyAccessExpression(node)) {
        const found = next(node.expression)?.[node.name.text];
        if (found !== undefined) return found;
      }
      return fail(node, 'unknown-name');
    }
    return fail(node, 'not-constant');
  }

  /** `{ value }`, or `{ why, where, code }` of the piece that only the running game knows. */
  function settle(node, given) {
    try {
      return { value: value(node, given) };
    } catch (error) {
      if (!(error instanceof Unknown)) throw error;
      return { why: error.why, where: error.where, code: error.code };
    }
  }
  return {
    ...{ bare, declarationOf, whereOf, isText },
    /** What an expression stands for: a text as `{ text, marks }`, a number, a truth, a list or an object of these. */
    settle,
    settleText(node, given) {
      const told = settle(node, given);
      if (told.value === undefined || told.value === null || isText(told.value)) return told;
      return { why: 'not-text', where: whereOf(node), code: node.getText().slice(0, 120) };
    }
  };
}
