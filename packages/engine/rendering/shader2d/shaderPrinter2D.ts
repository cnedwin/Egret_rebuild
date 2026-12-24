// SPDX-License-Identifier: Apache-2.0
// The part of printing that GLSL ES 3.00, WGSL and Metal share. A printed stage holds the author's functions and
// nothing else: entry points, bindings, colour conversion and the bridge functions belong to the template of a
// renderer. The template calls `s2d_fragment(color, uv)` or `s2d_vertex(position, uv)`, defines the functions listed
// in `bridge`, and keeps every other name of its own away from `x1`, `y1`, `s2d_` and their like.
//
// The bridge, in GLSL words. All coordinates start at the top left and grow to the right and down:
//   vec4 s2d_param(int slot)        four floats of the row of parameters that belongs to the object
//   vec4 s2d_source(vec2 uv)        the object's own picture, 0 to 1 over its logical area, transparent outside
//   vec4 s2d_screen(vec2 uv)        what is already drawn, 0 to 1 over the canvas
//   vec4 s2d_texture0(vec2 uv)      an extra picture in the order of its declaration, up to s2d_texture3
//   float s2d_time()                seconds of the engine clock
//   vec2 s2d_pixelSize()            size of one texel of the source in its uv
//   vec2 s2d_localPosition()        logical pixels from the origin of the node that has the material
//   vec2 s2d_screenUv()             place of the pixel, 0 to 1 over the canvas
//   vec4 s2d_tint()                 Egret 5 sources only: tint times alpha, premultiplied
// Pictures are read at mip level 0 and give the colours of the shader's alpha convention. `s2d_fragment` returns the
// same convention. An Egret 5 source works on premultiplied sRGB values; for it `s2d_source` leaves tint and alpha
// out, the colour argument is unused and the template applies neither, because the source does so with `vColor`.
//
// GLSL output starts with prototypes of its bridge, so the template may stand before or after it. Metal output is
// the inside of a struct whose other members are the bridge functions and what they read, because Metal has no
// variables of its own at program scope. The struct must allow calls that change it, for sources with globals.

import type { ShaderLayout2D } from './shaderParameters2D.js';
import {
  arrayLength2D,
  elementType2D,
  SHADER_TYPES_2D,
  type ShaderExpression2D,
  type ShaderFunction2D,
  type ShaderModule2D,
  type ShaderStatement2D,
  type ShaderVariable2D,
  zeroValue2D
} from './shaderTree2D.js';

export interface PrintedShader2D {
  readonly text: string;
  /** For each printed line, from 0: the line of the author's source it came from, or 0. */
  readonly lines: readonly number[];
  /** Names of the bridge functions the template has to define. */
  readonly bridge: readonly string[];
}

/** What tells one printed language from another. */
export interface ShaderWords2D {
  readonly language: 'glsl' | 'wgsl' | 'msl';
  /** Endings of float, int and uint numbers. */
  readonly suffix: Readonly<Record<'f' | 'i' | 'u', string>>;
  /** Built-in functions with another name. */
  readonly names: Readonly<Record<string, string>>;
  type(type: string): string;
  array(type: string, parts: string): string;
  /** `name = value` as a declaration without its semicolon. */
  local(name: string, type: string, value: string): string;
  global(of: ShaderVariable2D, value: string | undefined): string;
  head(of: ShaderFunction2D, params: readonly (readonly [name: string, of: ShaderVariable2D])[]): string;
  readonly discard: string;
  /** How a call receives a variable it writes and how the function reads it; GLSL does both by itself. */
  readonly reference?: { give(name: string): string; read(name: string): string };
}

const COMPARE: Readonly<Record<string, string>> = {
  lessThan: '<',
  lessThanEqual: '<=',
  greaterThan: '>',
  greaterThanEqual: '>=',
  equal: '==',
  notEqual: '!='
};

/** The shortest decimal that a compiler rounds back to this 32-bit float. */
function decimal(value: number): string {
  let text = String(value);
  for (let digits = 1; digits < 10; digits++) {
    const short = Number(value.toPrecision(digits));
    if (Math.fround(short) === value) {
      text = String(short);
      break;
    }
  }
  if (Object.is(value, -0)) text = '-0';
  return (/[.e]/.test(text) ? text : `${text}.0`).replace('e+', 'e');
}

const level = (e: ShaderExpression2D): number => {
  if (e.kind === 'unary') return 6;
  if (e.kind === 'choose') return 0;
  if (e.kind !== 'binary') return 9;
  return e.name === '*' || e.name === '/'
    ? 5
    : e.name === '+' || e.name === '-'
      ? 4
      : /^[&|^]{2}$/.test(e.name)
        ? 2
        : 1;
};

/** Prints one stage. */
export function printShader2D(module: ShaderModule2D, layout: ShaderLayout2D, words: ShaderWords2D): PrintedShader2D {
  let out: { text: string; line: number }[] = [];
  let indent = '',
    temporaries = 0;
  const wgsl = words.language === 'wgsl',
    glsl = words.language === 'glsl';
  const put = (line: number, text: string): void => void out.push({ text: indent + text, line });
  const inside = (run: () => void): void => {
    const outer = indent;
    indent += '  ';
    run();
    indent = outer;
  };
  /** The lines that `run` prints, taken out of the text. */
  function captured(run: () => void): { text: string; line: number }[] {
    const outer = out;
    out = [];
    run();
    const own = out;
    out = outer;
    return own;
  }
  const temporary = (): string => `${module.stage === 'vertex' ? 'y' : 'x'}0_${++temporaries}`;
  const named = (of: ShaderVariable2D): string =>
    words.reference && (of.mode === 'out' || of.mode === 'inout') ? words.reference.read(of.name) : of.name;

  function number(base: string, value: number): string {
    if (base === 'b') return value ? 'true' : 'false';
    if (base === 'f') return decimal(value) + words.suffix.f;
    // The least int has no positive counterpart to put a minus in front of.
    if (value === -2147483648) return `(-2147483647${words.suffix.i} - 1${words.suffix.i})`;
    return value + words.suffix[base as 'i' | 'u'];
  }
  function constant(type: string, value: readonly number[]): string {
    const [base, size, columns] = SHADER_TYPES_2D[type]!;
    if (value.length === 1) return number(base, value[0]!);
    if (columns > 1) {
      const column = Array.from({ length: columns }, (_, c) =>
        constant(`vec${size}`, value.slice(c * size, (c + 1) * size))
      );
      return `${words.type(type)}(${column.join(', ')})`;
    }
    const all = value.every(x => Object.is(x, value[0])) ? value.slice(0, 1) : value;
    return `${words.type(type)}(${all.map(x => number(base, x)).join(', ')})`;
  }
  /** A parameter, put together from the floats of its slots. */
  function parameter(name: string): string {
    const { type, offset, size, columns } = layout.places.get(name)!;
    const part = (at: number, count: number): string =>
      `s2d_param(${at >> 2})${count === 4 ? '' : `.${'xyzw'.slice(at & 3, (at & 3) + count)}`}`;
    if (columns > 1) {
      const stride = size === 2 ? 2 : 4;
      return `${words.type(type)}(${Array.from({ length: columns }, (_, c) => part(offset + c * stride, size)).join(', ')})`;
    }
    const floats = part(offset, size);
    return type === 'color' || SHADER_TYPES_2D[type]![0] === 'f' ? floats : `${words.type(type)}(${floats})`;
  }

  const wrap = (e: ShaderExpression2D, bare: boolean): string => {
    const text = expression(e);
    return bare && !text.startsWith('-') ? text : `(${text})`;
  };
  /** WGSL would read `f(a < b, c > d)` as a type list. */
  const argument = (e: ShaderExpression2D): string => {
    const text = expression(e);
    return wgsl && e.kind === 'binary' && /^[<>]/.test(e.name) ? `(${text})` : text;
  };
  function builtin(e: ShaderExpression2D & { readonly kind: 'builtin' }): string {
    const { name } = e;
    const args = e.args.map(argument);
    if (!glsl) {
      const compare = COMPARE[name];
      if (compare)
        return `(${wrap(e.args[0]!, level(e.args[0]!) > 3)} ${compare} ${wrap(e.args[1]!, level(e.args[1]!) > 3)})`;
      if (name === 'not') return `(!${wrap(e.args[0]!, level(e.args[0]!) > 8)})`;
    }
    const other = words.names[name] ?? name;
    return `${other.replace('<T>', `<${words.type(e.type)}>`)}(${args.join(', ')})${other.startsWith('(') ? ')' : ''}`;
  }
  function binary(e: ShaderExpression2D & { readonly kind: 'binary' }): string {
    const { name } = e;
    const [a, b] = e.args as readonly [ShaderExpression2D, ShaderExpression2D];
    const own = level(e),
      left = level(a),
      right = level(b);
    let first: string, second: string;
    if (own > 2) {
      first = wrap(a, left >= own);
      second = wrap(b, right > own);
    } else if (own === 2) {
      // `a ^^ b ^^ c` may stand without brackets in GLSL only, because the others write it with `!=`.
      first = wrap(a, left > 5 || (left === 2 && a.kind === 'binary' && a.name === name && (glsl || name !== '^^')));
      second = wrap(b, right > 5);
    } else {
      const compare = /^[<>=!]=?$/.test(name);
      first = wrap(a, left > (compare ? 3 : 8));
      second = wrap(b, right > (compare ? 3 : 8));
    }
    if (wgsl && (name === '<<' || name === '>>')) {
      const [, size] = SHADER_TYPES_2D[b.type]!;
      second = `${words.type(size === 1 ? 'uint' : `uvec${size}`)}(${expression(b)})`;
    }
    const text = `${first} ${name === '^^' && !glsl ? '!=' : name} ${second}`;
    const vector = SHADER_TYPES_2D[a.type]![1] > 1;
    return !glsl && vector && (name === '==' || name === '!=') ? `${name === '==' ? 'all' : 'any'}(${text})` : text;
  }
  /** Whether WGSL must not evaluate both sides, or cannot choose between values of this type. */
  function heavy(e: ShaderExpression2D): boolean {
    return e.kind === 'sample' || e.kind === 'call' || ('args' in e && e.args.some(heavy));
  }
  function choose(e: ShaderExpression2D & { readonly kind: 'choose' }): string {
    const [test, a, b] = e.args as readonly [ShaderExpression2D, ShaderExpression2D, ShaderExpression2D];
    if (!wgsl) return `${wrap(test, level(test) > 5)} ? ${wrap(a, level(a) > 3)} : ${wrap(b, level(b) > 3)}`;
    if (!heavy(a) && !heavy(b) && SHADER_TYPES_2D[e.type]?.[2] === 1)
      return `select(${argument(b)}, ${argument(a)}, ${argument(test)})`;
    const name = temporary();
    const condition = expression(test);
    put(e.line, `var ${name}: ${words.type(e.type)};`);
    put(e.line, `if (${condition}) {`);
    inside(() => put(e.line, `${name} = ${expression(a)};`));
    put(e.line, '} else {');
    inside(() => put(e.line, `${name} = ${expression(b)};`));
    put(e.line, '}');
    return name;
  }
  function expression(e: ShaderExpression2D): string {
    switch (e.kind) {
      case 'literal':
        return constant(e.type, e.value);
      case 'variable':
        return named(e.variable);
      case 'input':
        return e.name.startsWith('$') ? `s2d_${e.name.slice(1)}()` : parameter(e.name);
      case 'unary':
        return e.name + wrap(e.args[0]!, level(e.args[0]!) > 8);
      case 'binary':
        return binary(e);
      case 'builtin':
        return builtin(e);
      case 'call':
        return `${e.callee.name}(${e.args.map(argument).join(', ')})`;
      case 'construct': {
        const parts = e.args.map(argument).join(', ');
        return arrayLength2D(e.type) ? words.array(e.type, parts) : `${words.type(e.type)}(${parts})`;
      }
      case 'swizzle':
        return `${wrap(e.args[0]!, level(e.args[0]!) > 8)}.${e.name}`;
      case 'index':
        return `${wrap(e.args[0]!, level(e.args[0]!) > 8)}[${expression(e.args[1]!)}]`;
      case 'choose':
        return choose(e);
      case 'sample':
        return `s2d_${e.name}(${expression(e.args[0]!)})`;
    }
  }

  function assign(to: ShaderExpression2D, value: string, line: number): void {
    if (!wgsl || to.kind !== 'swizzle' || to.name.length === 1) return put(line, `${expression(to)} = ${value};`);
    // WGSL writes one component at a time. The value is complete before the first of them changes.
    const name = temporary(),
      base = expression(to.args[0]!);
    put(line, `let ${name} = ${value};`);
    [...to.name].forEach((letter, i) => put(line, `${base}.${letter} = ${name}.${'xyzw'[i]};`));
  }
  /**
   * The same place with its indexes kept in variables. `f(i, a[i])` writes the element that `i` named before the call,
   * even when the call changes `i`, and results are written back one after the other here.
   */
  function fixed(e: ShaderExpression2D): ShaderExpression2D {
    if (e.kind !== 'swizzle' && e.kind !== 'index') return e;
    const args = [fixed(e.args[0]!), ...e.args.slice(1)];
    const place = args[1];
    if (place && place.kind !== 'literal') {
      const { type, line } = place;
      const variable: ShaderVariable2D = {
        name: temporary(),
        type,
        mode: '',
        global: false,
        read: true,
        written: false
      };
      put(line, `${words.local(variable.name, type, expression(place))};`);
      args[1] = { kind: 'variable', type, variable, line };
    }
    return { ...e, args };
  }
  /** The value of a statement. A call that writes its arguments goes through variables where GLSL's rule is missing. */
  function valueOf(e: ShaderExpression2D): string {
    if (e.kind !== 'call' || !words.reference) return expression(e);
    const back: (() => void)[] = [];
    const { reference } = words;
    const params = e.callee.params;
    const several = params.filter(of => of.mode === 'out' || of.mode === 'inout').length > 1;
    const args = e.args.map((given, i) => {
      const { mode } = params[i]!;
      if (mode !== 'out' && mode !== 'inout') return argument(given);
      const arg = several ? fixed(given) : given;
      const name = temporary();
      put(e.line, `${words.local(name, arg.type, expression(mode === 'out' ? zeroValue2D(arg.type, e.line) : arg))};`);
      back.push(() => assign(arg, name, e.line));
      return reference.give(name);
    });
    const text = `${e.callee.name}(${args.join(', ')})`;
    if (back.length === 0) return text;
    let result = '';
    if (e.type === 'void') put(e.line, `${text};`);
    else {
      result = temporary();
      put(e.line, `${words.local(result, e.type, text)};`);
    }
    for (const run of back) run();
    return result;
  }

  let returned = 'void';
  function statement(one: ShaderStatement2D): void {
    const { line } = one;
    switch (one.kind) {
      case 'declare':
        put(line, `${words.local(one.variable.name, one.variable.type, valueOf(one.value))};`);
        break;
      case 'assign':
        assign(one.target, valueOf(one.value), line);
        break;
      case 'call': {
        const text = valueOf(one.value);
        // A result nobody takes would be an error in WGSL only for built-in functions.
        if (text.endsWith(')')) put(line, `${text};`);
        break;
      }
      case 'return':
        put(line, one.value ? `return ${valueOf(one.value)};` : 'return;');
        break;
      case 'block':
        put(line, '{');
        inside(() => one.body.forEach(statement));
        put(line, '}');
        break;
      case 'break':
      case 'continue':
        put(line, `${one.kind};`);
        break;
      case 'discard':
        put(line, `${words.discard};`);
        // WGSL and Metal go on after a discard; GLSL does not.
        if (!glsl) put(line, returned === 'void' ? 'return;' : `return ${expression(zeroValue2D(returned, line))};`);
        break;
      case 'if': {
        put(line, `if (${expression(one.condition)}) {`);
        inside(() => one.then.forEach(statement));
        let rest = one.otherwise;
        while (rest.length === 1 && rest[0]!.kind === 'if') {
          const other = rest[0]!;
          let test = '';
          // Lines the condition needs first cannot stand between two branches.
          if (captured(() => (test = expression(other.condition))).length > 0) break;
          put(other.line, `} else if (${test}) {`);
          inside(() => other.then.forEach(statement));
          rest = other.otherwise;
        }
        if (rest.length > 0) {
          put(line, '} else {');
          inside(() => rest.forEach(statement));
        }
        put(line, '}');
        break;
      }
      case 'loop':
        loop(one);
    }
  }
  function loop(one: ShaderStatement2D & { readonly kind: 'loop' }): void {
    const { line } = one;
    const outer = indent;
    indent = '';
    const start = captured(() => one.start.forEach(statement)).map(part => part.text);
    let test = '';
    const before = captured(() => (test = expression(one.condition)));
    const step = captured(() => one.step.forEach(statement)).map(part => part.text.slice(0, -1));
    indent = outer;
    const general = before.length > 0 || (wgsl && step.length > 1);
    const own = start.length > (general ? 0 : 1);
    if (own) {
      put(line, '{');
      indent += '  ';
      for (const text of start) put(line, text);
    }
    if (general) {
      put(line, 'loop {');
      inside(() => {
        put(line, `if (!(${expression(one.condition)})) { break; }`);
        one.body.forEach(statement);
        if (step.length > 0) {
          put(line, 'continuing {');
          inside(() => one.step.forEach(statement));
          put(line, '}');
        }
      });
    } else {
      put(line, `for (${own ? ';' : (start[0] ?? ';')} ${test}; ${step.join(', ')}) {`);
      inside(() => one.body.forEach(statement));
    }
    put(line, '}');
    if (own) {
      indent = outer;
      put(line, '}');
    }
  }

  const bridge = new Set<string>();
  for (const name of module.inputs) bridge.add(name.startsWith('$') ? `s2d_${name.slice(1)}` : 's2d_param');
  const names = [...bridge].sort();
  if (glsl)
    for (const name of names) {
      const picture = /^s2d_(source|screen|texture\d)$/.test(name);
      const result =
        picture || name === 's2d_param' || name === 's2d_tint' ? 'vec4' : name === 's2d_time' ? 'float' : 'vec2';
      put(0, `${result} ${name}(${picture ? 'vec2 uv' : name === 's2d_param' ? 'int slot' : ''});`);
    }
  for (const of of module.globals) put(0, `${words.global(of, of.value && expression(of.value))};`);
  for (const one of module.functions) {
    // WGSL parameters cannot be written.
    const copied = (of: ShaderVariable2D): boolean => wgsl && of.mode === 'in' && of.written;
    put(
      one.line,
      `${words.head(
        one,
        one.params.map(of => [copied(of) ? `${of.name}_` : of.name, of])
      )} {`
    );
    returned = one.type;
    inside(() => {
      for (const of of one.params) if (copied(of)) put(one.line, `${words.local(of.name, of.type, `${of.name}_`)};`);
      one.body.forEach(statement);
    });
    put(one.line, '}');
  }
  return { text: `${out.map(part => part.text).join('\n')}\n`, lines: out.map(part => part.line), bridge: names };
}

/** The author's line behind a line a driver reports, counting printed lines from 1. */
export function shaderSourceLine2D(printed: PrintedShader2D, line: number): number {
  for (let i = Math.min(line, printed.lines.length) - 1; i >= 0; i--)
    if (printed.lines[i]! > 0) return printed.lines[i]!;
  return 0;
}
/** The element type and length of an array type in the words of a language. */
export function arrayParts2D(
  type: string,
  words: Pick<ShaderWords2D, 'type'>
): readonly [element: string, length: number] {
  return [words.type(elementType2D(type)), arrayLength2D(type)];
}
