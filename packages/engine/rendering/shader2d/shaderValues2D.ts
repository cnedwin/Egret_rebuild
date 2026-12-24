// SPDX-License-Identifier: Apache-2.0
// Constant arithmetic of the 2D shader language, rounded to 32 bits after every step as a GPU does. Constants are
// folded here once, so each printed language gets the same digits instead of folding them by its own rules, and so a
// loop count, an array length or a division by zero is known before any driver sees the text.

import { SHADER_TYPES_2D, type ShaderExpression2D, type ShaderVariable2D } from './shaderTree2D.js';

type Binary = (a: number, b: number) => number | boolean;

/** The operators on plain numbers; integers are wrapped by the caller. */
export const SHADER_ARITHMETIC_2D: Readonly<Record<string, Binary>> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
  '%': (a, b) => a % b,
  '&': (a, b) => a & b,
  '|': (a, b) => a | b,
  '^': (a, b) => a ^ b,
  '<<': (a, b) => a << b,
  '>>': (a, b) => a >> b,
  '<': (a, b) => a < b,
  '>': (a, b) => a > b,
  '<=': (a, b) => a <= b,
  '>=': (a, b) => a >= b,
  '==': (a, b) => a === b,
  '!=': (a, b) => a !== b,
  '&&': (a, b) => !!(a && b),
  '||': (a, b) => !!(a || b),
  '^^': (a, b) => a !== b
};

const clamp = (x: number, low: number, high: number): number => Math.min(Math.max(x, low), high);
/** Built-in functions that work on each component alone. Others are left to the GPU. */
const COMPONENT: Readonly<Record<string, (...x: number[]) => number | boolean>> = {
  radians: x => (x * Math.PI) / 180,
  degrees: x => (x * 180) / Math.PI,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  atan2: Math.atan2,
  exp: Math.exp,
  log: Math.log,
  exp2: x => 2 ** x!,
  log2: Math.log2,
  pow: Math.pow,
  sqrt: Math.sqrt,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  asinh: Math.asinh,
  acosh: Math.acosh,
  atanh: Math.atanh,
  intBitsToFloat: x => new Float32Array(new Int32Array([x!]).buffer)[0]!,
  uintBitsToFloat: x => new Float32Array(new Int32Array([x!]).buffer)[0]!,
  inversesqrt: x => 1 / Math.sqrt(x!),
  abs: Math.abs,
  sign: Math.sign,
  floor: Math.floor,
  ceil: Math.ceil,
  trunc: Math.trunc,
  fract: x => x! - Math.floor(x!),
  mod: (x, y) => x! - y! * Math.floor(x! / y!),
  min: Math.min,
  max: Math.max,
  clamp: (x, low, high) => clamp(x!, low!, high!),
  mix: (a, b, t) => a! * (1 - t!) + b! * t!,
  step: (edge, x) => x! >= edge!,
  smoothstep: (a, b, x) => {
    const t = clamp((x! - a!) / (b! - a!), 0, 1);
    return t * t * (3 - 2 * t);
  }
};

/** Rounds a number to what the base type holds. */
export function wrapShaderNumber2D(base: string, value: number): number {
  return base === 'f' ? Math.fround(value) : base === 'i' ? value | 0 : base === 'u' ? value >>> 0 : value ? 1 : 0;
}

/**
 * The value of an expression, or undefined when it holds something only the GPU knows. `known` gives variables and
 * inputs values, which is how the default vertex shader of Egret 5 is recognised whatever way it is written.
 */
export function evaluateShader2D(
  expression: ShaderExpression2D,
  known?: (of: ShaderVariable2D | string) => readonly number[] | undefined
): readonly number[] | undefined {
  if (expression.kind === 'literal') return expression.value;
  if (expression.kind === 'variable') return known?.(expression.variable);
  if (expression.kind === 'input') return known?.(expression.name);
  if (expression.kind === 'call' || expression.kind === 'sample') return undefined;
  const { args } = expression;
  const [base, size, columns] = SHADER_TYPES_2D[expression.type] ?? ['v', 0, 0];
  if (base === 'v') return undefined;
  const values: (readonly number[])[] = [];
  for (const arg of args) {
    // The parts of an array are looked at one by one, by an index.
    const value: readonly number[] | undefined =
      arg.kind === 'construct' && arg.type.includes('[') ? [] : evaluateShader2D(arg, known);
    if (!value) return undefined;
    values.push(value);
  }
  const [a, b, c] = values;
  const count = size * columns;
  const each = (run: (...x: number[]) => number | boolean): number[] =>
    Array.from({ length: count }, (_, i) =>
      wrapShaderNumber2D(base, Number(run(...values.map(value => value[value.length === 1 ? 0 : i]!))))
    );
  switch (expression.kind) {
    case 'unary':
      return each(x => (expression.name === '-' ? -x! : expression.name === '!' ? !x : ~x!));
    case 'binary': {
      const { name } = expression;
      const inner = SHADER_TYPES_2D[args[0]!.type]!,
        other = SHADER_TYPES_2D[args[1]!.type]!;
      if ((name === '==' || name === '!=') && inner[1] > 1) {
        const same = a!.every((x, i) => x === b![i]);
        return [Number(same === (name === '=='))];
      }
      // A matrix product is not component by component.
      if (inner[2] + other[2] > 2 && name === '*' && a!.length > 1 && b!.length > 1) return undefined;
      if (inner[0] !== 'f' && (name === '/' || name === '%') && b!.includes(0)) return undefined;
      if (inner[0] !== 'f' && name === '*') return each((x, y) => Math.imul(x!, y!));
      if (inner[0] !== 'f' && name === '/') return each((x, y) => Math.trunc(x! / y!));
      if (inner[0] === 'u' && name === '>>') return each((x, y) => x! >>> y!);
      return each(SHADER_ARITHMETIC_2D[name]!);
    }
    case 'builtin': {
      const run = COMPONENT[expression.name];
      return run && args[0]!.type !== 'bool' ? each(run) : undefined;
    }
    case 'construct': {
      const parts = values.flat();
      return parts.length === count
        ? parts.map(value => wrapShaderNumber2D(base, value))
        : count && parts.length === 1
          ? each(x => x!)
          : undefined;
    }
    case 'swizzle':
      return [...expression.name].map(letter => a!['xyzw'.indexOf(letter)]!);
    case 'index': {
      const from = args[0]!;
      const at = b![0]!;
      if (from.kind === 'construct' && from.type.includes('['))
        return from.args[at] && evaluateShader2D(from.args[at], known);
      return a!.slice(at * count, (at + 1) * count);
    }
    case 'choose':
      return a![0] ? b : c;
  }
}
