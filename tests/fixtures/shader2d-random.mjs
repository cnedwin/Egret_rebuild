// SPDX-License-Identifier: Apache-2.0
// Random programs of the 2D shader language, each with the same program as JavaScript. The text is written with as
// few brackets as GLSL allows and without regard for spacing, so precedence, conversions, swizzles, shadowed names,
// branches and loops are all put to the test; the JavaScript half rounds to 32 bits after every step and gives the
// value a pixel must have. Values are kept small and even, so a GPU may round differently without changing a branch
// for more than a few pixels.

const TYPES = {
  float: ['f', 1],
  vec2: ['f', 2],
  vec3: ['f', 3],
  vec4: ['f', 4],
  int: ['i', 1],
  ivec2: ['i', 2],
  ivec3: ['i', 3],
  uint: ['u', 1],
  uvec2: ['u', 2],
  bool: ['b', 1],
  bvec2: ['b', 2],
  bvec3: ['b', 3]
};
const typeOf = (base, size) =>
  size === 1 ? { f: 'float', i: 'int', u: 'uint', b: 'bool' }[base] : { f: 'vec', i: 'ivec', u: 'uvec', b: 'bvec' }[base] + size;
const round = (base, x) => (base === 'f' ? Math.fround(x) : base === 'i' ? x | 0 : base === 'u' ? x >>> 0 : !!x);
const PRECEDENCE = Object.fromEntries(
  ['||', '^^', '&&', '|', '^', '&', '== !=', '< > <= >=', '<< >>', '+ -', '* / %'].flatMap((row, i) =>
    row.split(' ').map(name => [name, i + 1])
  )
);
const SIGN = 15,
  WHOLE = 20;
const RUN = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '%': (a, b) => a % b,
  '&': (a, b) => a & b,
  '|': (a, b) => a | b,
  '^': (a, b) => a ^ b,
  '<<': (a, b) => a << b,
  '<': (a, b) => a < b,
  '>': (a, b) => a > b,
  '<=': (a, b) => a <= b,
  '>=': (a, b) => a >= b,
  '==': (a, b) => a === b,
  '!=': (a, b) => a !== b,
  '&&': (a, b) => a && b,
  '||': (a, b) => a || b,
  '^^': (a, b) => a !== b
};
const range = count => Array.from({ length: count }, (_, i) => i);
const part = (value, i) => value[value.length === 1 ? 0 : i];

/** The program with this number: its source and `run(uv, color)`, which gives the four floats of a pixel. */
export function randomShader2D(number) {
  let state = Math.imul(number + 1, 0x9e3779b1);
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const below = count => Math.floor(random() * count);
  const pick = list => list[below(list.length)];
  const chance = of => random() < of;

  // An expression is its type, the precedence of its outermost operator, its text and its value in an environment.
  const bracketed = (e, least) => (e.level < least || chance(0.05) ? `(${e.text})` : e.text);
  function binary(name, a, b, type) {
    const level = PRECEDENCE[name],
      [base, size] = TYPES[type],
      [inner] = TYPES[a.type];
    const run = (x, y) => {
      if (name === '*') return round(inner, inner === 'f' ? x * y : Math.imul(x, y));
      if (name === '/') return round(inner, inner === 'f' ? x / y : Math.trunc(x / y));
      if (name === '>>') return inner === 'u' ? x >>> y : x >> y;
      return round(base, RUN[name](x, y));
    };
    // `a - -b` and `a & &b` need the space that the others may go without.
    const space = /^[-+&|<>]/.test(b.text) ? ' ' : pick(['', ' ']);
    return {
      type,
      level,
      text: `${bracketed(a, level)}${pick(['', ' '])}${name}${space}${bracketed(b, level + 1)}`,
      value: at => {
        const x = a.value(at),
          y = b.value(at);
        return range(size).map(i => run(part(x, i), part(y, i)));
      }
    };
  }
  const call = (name, type, args, run) => ({
    type,
    level: WHOLE,
    text: `${name}(${args.map(arg => arg.text).join(pick([',', ', ']))})`,
    value: at => {
      const values = args.map(arg => arg.value(at));
      return range(TYPES[type][1]).map(i => round(TYPES[type][0], run(...values.map(value => part(value, i)))));
    }
  });
  const convert = (type, e, run) => ({ type, level: WHOLE, text: `${type}(${e.text})`, value: at => e.value(at).map(run) });
  const sign = (name, e, run) => ({
    type: e.type,
    level: SIGN,
    text: `${name}${e.text.startsWith('-') ? `(${e.text})` : bracketed(e, SIGN)}`,
    value: at => e.value(at).map(run)
  });
  function literal(type, value) {
    let text = String(value);
    if (type === 'float') text = pick([value.toFixed(2), text.includes('.') ? text.replace(/^0(?=\.)/, '') : `${text}.`]);
    if (type === 'uint') text = pick([`${text}u`, `0x${value.toString(16)}u`]);
    const exact = type === 'float' ? Math.fround(parseFloat(text)) : value;
    return { type, level: WHOLE, text, value: () => [exact] };
  }
  function leaf(type, scope) {
    const [base, size] = TYPES[type];
    const same = scope.filter(one => one.type === type);
    if (same.length > 0 && chance(0.75)) {
      const { name, id } = pick(same);
      return { type, level: WHOLE, text: name, value: at => at[id] };
    }
    if (size === 1)
      return literal(type, base === 'f' ? below(40) / 16 : base === 'b' ? chance(0.5) : below(9) + (base === 'u' ? 1 : 0));
    const wide = scope.filter(one => TYPES[one.type][0] === base && TYPES[one.type][1] > 1);
    if (wide.length > 0 && chance(0.7)) return swizzle(pick(wide), size);
    const parts = size > 2 && chance(0.5) ? [2, ...range(size - 2).fill(1)] : range(size).fill(1);
    if (chance(0.5)) parts.reverse();
    const args = parts.map(count => leaf(typeOf(base, count), scope));
    return {
      type,
      level: WHOLE,
      text: `${type}(${args.map(arg => arg.text).join(',')})`,
      value: at => args.flatMap(arg => arg.value(at))
    };
  }
  function swizzle({ type, name, id }, size) {
    const [base, own] = TYPES[type],
      letters = pick(['xyzw', 'rgba', 'stpq']);
    const places = range(size).map(() => below(own));
    return {
      type: typeOf(base, size),
      level: WHOLE,
      text: `${name}.${places.map(place => letters[place]).join('')}`,
      value: at => places.map(place => at[id][place])
    };
  }
  function expression(type, depth, scope) {
    const [base, size] = TYPES[type];
    if (depth <= 0 || chance(0.08)) return leaf(type, scope);
    const make = of => expression(of, depth - 1 - (chance(0.3) ? 1 : 0), scope);
    if (chance(0.1)) {
      const test = make('bool'),
        a = make(type),
        b = make(type);
      return {
        type,
        level: 0,
        text: `${bracketed(test, 1)} ? ${a.text} : ${b.text}`,
        value: at => (test.value(at)[0] ? a : b).value(at)
      };
    }
    if (base === 'b') {
      if (size > 1) {
        if (chance(0.2)) return call('not', type, [make(type)], x => !x);
        const of = `${pick(['vec', 'ivec'])}${size}`;
        const [name, run] = pick([
          ['lessThan', '<'],
          ['greaterThan', '>'],
          ['lessThanEqual', '<='],
          ['notEqual', '!='],
          ['equal', '==']
        ]);
        return call(name, type, [make(of), make(of)], RUN[run]);
      }
      switch (below(6)) {
        case 0:
        case 1:
          return binary(pick(['&&', '||', '^^']), make('bool'), make('bool'), type);
        case 2:
          return sign('!', make('bool'), x => !x);
        case 3: {
          const every = chance(0.5),
            e = make(pick(['bvec2', 'bvec3']));
          const value = at => [every ? e.value(at).every(Boolean) : e.value(at).some(Boolean)];
          return { type, level: WHOLE, text: `${every ? 'all' : 'any'}(${e.text})`, value };
        }
        case 4: {
          const of = pick(['ivec2', 'ivec3', 'bvec2', 'bool']),
            name = pick(['==', '!=']),
            a = make(of),
            b = make(of);
          const value = at => {
            const y = b.value(at);
            return [a.value(at).every((x, i) => x === y[i]) === (name === '==')];
          };
          return { type, level: PRECEDENCE[name], text: `${bracketed(a, 7)} ${name} ${bracketed(b, 8)}`, value };
        }
        default: {
          const of = pick(['float', 'float', 'int', 'uint']);
          return binary(pick(['<', '>', '<=', '>=']), make(of), make(of), type);
        }
      }
    }
    const single = typeOf(base, 1);
    /** Two operands of this size, or one of them a single number. */
    const pair = () => (size > 1 && chance(0.35) ? (chance(0.5) ? [type, single] : [single, type]) : [type, type]);
    if (base === 'f') {
      const whole = typeOf('i', size);
      switch (below(12)) {
        case 0:
          return binary('/', make(type), literal('float', pick([2, 4, 3, 0.5])), type);
        case 1:
          return sign('-', make(type), x => -x);
        case 2:
          if (TYPES[whole]) return convert(type, make(whole), Math.fround);
          return call('sin', type, [make(type)], Math.sin);
        case 3:
          return call(...pick([['min', type, [make(type), make(single)], Math.min], ['max', type, [make(type), make(type)], Math.max]]));
        case 4:
          return call('mix', type, [make(type), make(type), make(pick([single, type]))], (a, b, t) => a * (1 - t) + b * t);
        case 5:
          return call('clamp', type, [make(type), literal('float', 0.25), literal('float', 2)], (x, low, high) =>
            Math.min(Math.max(x, low), high)
          );
        case 6:
          return call('step', type, [make(pick([single, type])), make(type)], (edge, x) => (x < edge ? 0 : 1));
        case 7:
          return call('mod', type, [make(type), literal('float', pick([1.5, 2, 3]))], (x, y) => x - y * Math.floor(Math.fround(x / y)));
        default: {
          const [a, b] = pair();
          return binary(pick(['+', '-', '*', '*']), make(a), make(b), type);
        }
      }
    }
    switch (below(8)) {
      case 0:
        // The rest of a negative division is undefined in GLSL.
        return binary(base === 'u' ? pick(['/', '%']) : '/', make(type), literal(single, pick([3, 4, 7])), type);
      case 1:
        return binary(pick(['<<', '>>']), make(type), literal(pick(['int', 'uint']), pick([1, 2, 3])), type);
      case 2:
        return chance(0.5) ? sign('-', make(type), x => round(base, -x)) : sign('~', make(type), x => round(base, ~x));
      case 3: {
        const other = typeOf(base === 'i' ? 'u' : 'i', size);
        return TYPES[other] ? convert(type, make(other), x => round(base, x)) : leaf(type, scope);
      }
      case 4:
        return call(...pick([['min', type, [make(type), make(single)], Math.min], ['max', type, [make(type), make(type)], Math.max]]));
      default: {
        const [a, b] = pair();
        return binary(pick(['+', '-', '*', '&', '|', '^']), make(a), make(b), type);
      }
    }
  }
  /** Keeps a value small, so that it survives later steps. */
  function small(e) {
    const [base] = TYPES[e.type];
    if (base === 'b') return e;
    if (base === 'f')
      return { ...e, text: `mod(${e.text}, 4.0)`, value: at => e.value(at).map(x => Math.fround(x - 4 * Math.floor(Math.fround(x / 4)))) };
    return { ...e, text: `(${e.text}) & 255${base === 'u' ? 'u' : ''}`, value: at => e.value(at).map(x => (x & 255) >>> 0) };
  }

  let names = 0,
    ids = 2;
  const lines = [];
  /** Writes statements into `lines` and gives what they do; `false` from a step leaves the round of a loop. */
  function block(scope, depth, count) {
    const steps = [],
      own = new Set();
    const put = text => lines.push(`${'  '.repeat(depth + 1)}${text}`);
    let seen = scope;
    for (let n = 0; n < count; n++) {
      const writable = seen.filter(one => one.writable);
      const kind = writable.length === 0 ? 0 : below(depth < 2 ? 5 : 3);
      if (kind < 2) {
        const type = pick(Object.keys(TYPES));
        const e = small(expression(type, 4, seen));
        const hidden = writable.filter(one => !own.has(one.name));
        const name = hidden.length > 0 && chance(0.2) ? pick(hidden).name : `${pick(['a', 'col', 'p', 'x'])}${++names}`;
        const id = ids++;
        put(`${type} ${name} = ${e.text};`);
        steps.push(at => void (at[id] = e.value(at)));
        own.add(name);
        seen = [...seen.filter(one => one.name !== name), { name, type, id, writable: true }];
      } else if (kind === 2) {
        const { name, type, id } = pick(writable);
        const [base, size] = TYPES[type];
        const order = range(size)
          .map(place => [random(), place])
          .sort(([a], [b]) => a - b)
          .map(([, place]) => place)
          .slice(0, 1 + below(size));
        const e = small(expression(typeOf(base, order.length), 3, seen));
        put(`${name}${size > 1 ? `.${order.map(place => 'rgba'[place]).join('')}` : ''} = ${e.text};`);
        steps.push(at => {
          const value = e.value(at),
            next = [...at[id]];
          order.forEach((place, i) => (next[place] = value[i]));
          at[id] = next;
        });
      } else if (kind === 3) {
        const test = expression('bool', 3, seen);
        put(`if (${test.text}) {`);
        const then = block(seen, depth + 1, 2);
        put('} else {');
        const otherwise = block(seen, depth + 1, 2);
        put('}');
        steps.push(at => (test.value(at)[0] ? then : otherwise)(at));
      } else {
        const name = `i${++names}`,
          id = ids++,
          rounds = 2 + below(4),
          leave = pick(['break', 'continue']);
        const inner = [...seen, { name, type: 'int', id, writable: false }];
        const test = expression('bool', 2, inner);
        put(`for (int ${name} = 0; ${name} < ${rounds}; ${pick([`${name}++`, `++${name}`, `${name} += 1`])}) {`);
        put(`  if (${test.text}) ${leave};`);
        const run = block(inner, depth + 1, 2);
        put('}');
        steps.push(at => {
          for (let i = 0; i < rounds; i++) {
            at[id] = [i];
            if (!test.value(at)[0]) run(at);
            else if (leave === 'break') break;
          }
        });
      }
    }
    return Object.assign(at => steps.forEach(step => step(at)), { seen });
  }
  const run = block(
    [
      { name: 'uv', type: 'vec2', id: 0, writable: false },
      { name: 'color', type: 'vec4', id: 1, writable: false }
    ],
    0,
    9
  );
  const result = small(expression('vec4', 4, run.seen));
  return {
    name: `random-${number}`,
    fragment: `vec4 customFragment(vec4 color, vec2 uv) {\n${lines.join('\n')}\n  return ${result.text};\n}`,
    run: (uv, color) => {
      const at = [uv, color];
      run(at);
      return result.value(at);
    }
  };
}
