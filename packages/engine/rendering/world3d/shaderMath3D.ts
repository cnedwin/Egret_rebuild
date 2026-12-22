// SPDX-License-Identifier: Apache-2.0
// A small closed language for shader math the two World3D shading languages must agree on. A function is written once
// as typed expressions and becomes a GLSL ES 3.00 definition, a WGSL definition and a JavaScript evaluation that tests
// compare with the engine's CPU math. A function has parameters, named let bindings and one returned expression. There
// is no control flow, no texture or uniform access and no way for a caller to add operations; no public entry exports
// this module.

/** The value types of the language: scalars, vectors and column-major matrices. */
export type ShaderType3D = 'float' | 'vec3' | 'vec4' | 'mat3' | 'mat4';

type Node =
  | { readonly op: 'ref'; readonly name: string }
  | { readonly op: 'number'; readonly value: number }
  | { readonly op: 'column'; readonly of: ShaderExpr3D; readonly index: number }
  | { readonly op: 'xyz'; readonly of: ShaderExpr3D }
  | { readonly op: '+' | '-' | '*' | '/' | 'dot' | 'cross'; readonly a: ShaderExpr3D; readonly b: ShaderExpr3D }
  | { readonly op: 'mat3'; readonly columns: readonly ShaderExpr3D[] }
  | {
      readonly op: 'selectZero';
      readonly test: ShaderExpr3D;
      readonly zero: ShaderExpr3D;
      readonly other: ShaderExpr3D;
    };

/** A typed expression of the language. */
export interface ShaderExpr3D {
  readonly type: ShaderType3D;
  readonly node: Node;
}

/** A value as `evaluate` takes and gives it: a number for a scalar, else the components in column-major order. */
export type ShaderValue3D = number | readonly number[];

/** A function written once and stated in both shading languages. */
export interface ShaderFunction3D {
  readonly name: string;
  /** The GLSL ES 3.00 definition. */
  readonly glsl: string;
  /** The WGSL definition. */
  readonly wgsl: string;
  /** The function evaluated in double precision, for comparison with CPU math. */
  evaluate(...args: readonly ShaderValue3D[]): ShaderValue3D;
}

const SIZE: Readonly<Record<ShaderType3D, number>> = { float: 1, vec3: 3, vec4: 4, mat3: 9, mat4: 16 };
const GLSL: Readonly<Record<ShaderType3D, string>> = {
  float: 'float',
  vec3: 'vec3',
  vec4: 'vec4',
  mat3: 'mat3',
  mat4: 'mat4'
};
const WGSL: Readonly<Record<ShaderType3D, string>> = {
  float: 'f32',
  vec3: 'vec3f',
  vec4: 'vec4f',
  mat3: 'mat3x3f',
  mat4: 'mat4x4f'
};
const isMatrix = (type: ShaderType3D): boolean => type === 'mat3' || type === 'mat4';

function invalid(what: string): never {
  throw new Error('shader math: ' + what);
}
const expr = (type: ShaderType3D, node: Node): ShaderExpr3D => Object.freeze({ type, node });

/** A float literal. */
export function num(value: number): ShaderExpr3D {
  if (!Number.isFinite(value)) invalid('a literal must be finite');
  return expr('float', { op: 'number', value });
}
/** Column `index` of a matrix: a vec3 of a mat3, a vec4 of a mat4. */
export function column(of: ShaderExpr3D, index: number): ShaderExpr3D {
  const columns = of.type === 'mat3' ? 3 : of.type === 'mat4' ? 4 : invalid('column of ' + of.type);
  if (!Number.isInteger(index) || index < 0 || index >= columns) invalid('column ' + index + ' of ' + of.type);
  return expr(of.type === 'mat3' ? 'vec3' : 'vec4', { op: 'column', of, index });
}
/** The first three components of a vec4. */
export function xyz(of: ShaderExpr3D): ShaderExpr3D {
  if (of.type !== 'vec4') invalid('xyz of ' + of.type);
  return expr('vec3', { op: 'xyz', of });
}
function arithmetic(op: '+' | '-' | '*' | '/', a: ShaderExpr3D, b: ShaderExpr3D): ShaderExpr3D {
  let type: ShaderType3D | undefined;
  if (op === '+' || op === '-') type = a.type === b.type ? a.type : undefined;
  else if (op === '/') type = b.type === 'float' && !isMatrix(a.type) ? a.type : undefined;
  else if (a.type === b.type) type = isMatrix(a.type) ? undefined : a.type;
  else if (b.type === 'float') type = a.type;
  else if (a.type === 'float') type = b.type;
  if (type === undefined) invalid(a.type + ' ' + op + ' ' + b.type);
  return expr(type, { op, a, b });
}
/** Sum of two values of one type. */
export const add = (a: ShaderExpr3D, b: ShaderExpr3D): ShaderExpr3D => arithmetic('+', a, b);
/** Difference of two values of one type. */
export const sub = (a: ShaderExpr3D, b: ShaderExpr3D): ShaderExpr3D => arithmetic('-', a, b);
/** A value scaled by a float, or the componentwise product of two floats or vectors of one type. */
export const mul = (a: ShaderExpr3D, b: ShaderExpr3D): ShaderExpr3D => arithmetic('*', a, b);
/** A float or vector divided by a float. */
export const div = (a: ShaderExpr3D, b: ShaderExpr3D): ShaderExpr3D => arithmetic('/', a, b);
/** Dot product of two vec3. */
export function dot(a: ShaderExpr3D, b: ShaderExpr3D): ShaderExpr3D {
  if (a.type !== 'vec3' || b.type !== 'vec3') invalid('dot of ' + a.type + ' and ' + b.type);
  return expr('float', { op: 'dot', a, b });
}
/** Cross product of two vec3. */
export function cross(a: ShaderExpr3D, b: ShaderExpr3D): ShaderExpr3D {
  if (a.type !== 'vec3' || b.type !== 'vec3') invalid('cross of ' + a.type + ' and ' + b.type);
  return expr('vec3', { op: 'cross', a, b });
}
/** A mat3 made of three vec3 columns. */
export function mat3(c0: ShaderExpr3D, c1: ShaderExpr3D, c2: ShaderExpr3D): ShaderExpr3D {
  if (c0.type !== 'vec3' || c1.type !== 'vec3' || c2.type !== 'vec3') invalid('mat3 of non-vec3 columns');
  return expr('mat3', { op: 'mat3', columns: [c0, c1, c2] });
}
/** `zero` where the float `test` is zero, else `other`; both are evaluated, and neither may be a matrix. */
export function selectZero(test: ShaderExpr3D, zero: ShaderExpr3D, other: ShaderExpr3D): ShaderExpr3D {
  if (test.type !== 'float' || zero.type !== other.type || isMatrix(zero.type)) invalid('selectZero types');
  return expr(zero.type, { op: 'selectZero', test, zero, other });
}

function literal(value: number): string {
  const text = String(value);
  const written = /[.e]/.test(text) ? text : text + '.0';
  return value < 0 ? '(' + written + ')' : written;
}
function source(e: ShaderExpr3D, language: 'glsl' | 'wgsl'): string {
  const n = e.node,
    inner = (of: ShaderExpr3D): string => (of.node.op === 'ref' ? of.node.name : '(' + source(of, language) + ')');
  switch (n.op) {
    case 'ref':
      return n.name;
    case 'number':
      return literal(n.value);
    case 'column':
      return inner(n.of) + '[' + n.index + ']';
    case 'xyz':
      return inner(n.of) + '.xyz';
    case 'dot':
    case 'cross':
      return n.op + '(' + source(n.a, language) + ', ' + source(n.b, language) + ')';
    case 'mat3':
      return (language === 'glsl' ? 'mat3(' : 'mat3x3f(') + n.columns.map(c => source(c, language)).join(', ') + ')';
    case 'selectZero': {
      const test = source(n.test, language) + ' == 0.0',
        zero = source(n.zero, language),
        other = source(n.other, language);
      return language === 'glsl'
        ? '(' + test + ' ? ' + zero + ' : ' + other + ')'
        : 'select(' + other + ', ' + zero + ', ' + test + ')';
    }
    default:
      return '(' + source(n.a, language) + ' ' + n.op + ' ' + source(n.b, language) + ')';
  }
}

function value(e: ShaderExpr3D, scope: ReadonlyMap<string, ShaderValue3D>): ShaderValue3D {
  const n = e.node;
  const pair = (f: (x: number, y: number) => number, a: ShaderValue3D, b: ShaderValue3D): ShaderValue3D => {
    if (typeof a === 'number' && typeof b === 'number') return f(a, b);
    if (typeof a === 'number') return (b as readonly number[]).map(y => f(a, y));
    if (typeof b === 'number') return a.map(x => f(x, b));
    return a.map((x, i) => f(x, b[i]!));
  };
  switch (n.op) {
    case 'ref':
      return scope.get(n.name)!;
    case 'number':
      return n.value;
    case 'column': {
      const size = n.of.type === 'mat3' ? 3 : 4;
      return (value(n.of, scope) as readonly number[]).slice(n.index * size, n.index * size + size);
    }
    case 'xyz':
      return (value(n.of, scope) as readonly number[]).slice(0, 3);
    case 'dot': {
      const a = value(n.a, scope) as readonly number[],
        b = value(n.b, scope) as readonly number[];
      return a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
    }
    case 'cross': {
      const a = value(n.a, scope) as readonly number[],
        b = value(n.b, scope) as readonly number[];
      return [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
    }
    case 'mat3':
      return n.columns.flatMap(c => value(c, scope) as readonly number[]);
    case 'selectZero': {
      const zero = value(n.zero, scope),
        other = value(n.other, scope);
      return value(n.test, scope) === 0 ? zero : other;
    }
    case '+':
      return pair((x, y) => x + y, value(n.a, scope), value(n.b, scope));
    case '-':
      return pair((x, y) => x - y, value(n.a, scope), value(n.b, scope));
    case '*':
      return pair((x, y) => x * y, value(n.a, scope), value(n.b, scope));
    case '/':
      return pair((x, y) => x / y, value(n.a, scope), value(n.b, scope));
  }
}

const NAME = /^[a-z][A-Za-z0-9]*$/;

/**
 * Write a function once. `body` receives the parameters as expressions and `bind`, which names an intermediate value
 * so that both definitions compute it once; it returns the result. The function's name must begin with `egret`, the
 * engine's own prefix, so that no material hook can define the same name.
 */
export function shaderFunction3D(
  name: string,
  params: readonly (readonly [string, ShaderType3D])[],
  body: (
    args: Readonly<Record<string, ShaderExpr3D>>,
    bind: (name: string, value: ShaderExpr3D) => ShaderExpr3D
  ) => ShaderExpr3D
): ShaderFunction3D {
  if (!/^egret[A-Z][A-Za-z0-9]*$/.test(name)) invalid('function name ' + name);
  const names = new Set<string>();
  const declare = (local: string): void => {
    if (!NAME.test(local) || names.has(local)) invalid('name ' + local);
    names.add(local);
  };
  const args: Record<string, ShaderExpr3D> = {};
  for (const [param, type] of params) {
    declare(param);
    args[param] = expr(type, { op: 'ref', name: param });
  }
  const lets: { readonly name: string; readonly value: ShaderExpr3D }[] = [];
  const result = body(Object.freeze(args), (local, bound) => {
    declare(local);
    lets.push({ name: local, value: bound });
    return expr(bound.type, { op: 'ref', name: local });
  });
  const glsl =
    GLSL[result.type] +
    ' ' +
    name +
    '(' +
    params.map(([param, type]) => GLSL[type] + ' ' + param).join(', ') +
    ') {\n' +
    lets
      .map(item => '    ' + GLSL[item.value.type] + ' ' + item.name + ' = ' + source(item.value, 'glsl') + ';\n')
      .join('') +
    '    return ' +
    source(result, 'glsl') +
    ';\n}';
  const wgsl =
    'fn ' +
    name +
    '(' +
    params.map(([param, type]) => param + ': ' + WGSL[type]).join(', ') +
    ') -> ' +
    WGSL[result.type] +
    ' {\n' +
    lets.map(item => '    let ' + item.name + ' = ' + source(item.value, 'wgsl') + ';\n').join('') +
    '    return ' +
    source(result, 'wgsl') +
    ';\n}';
  return Object.freeze({
    name,
    glsl,
    wgsl,
    evaluate(...values: readonly ShaderValue3D[]): ShaderValue3D {
      if (values.length !== params.length) invalid(name + ' takes ' + params.length + ' arguments');
      const scope = new Map<string, ShaderValue3D>();
      params.forEach(([param, type], i) => {
        const given = values[i]!;
        if (
          (typeof given === 'number' ? 1 : given.length) !== SIZE[type] ||
          (type === 'float') !== (typeof given === 'number')
        )
          invalid(name + ' argument ' + param + ' is not a ' + type);
        scope.set(param, typeof given === 'number' ? given : [...given]);
      });
      for (const item of lets) scope.set(item.name, value(item.value, scope));
      return value(result, scope);
    }
  });
}

/**
 * The normal matrix of an instance: the inverse transpose of the upper 3x3 of the matrix that places it, its node's
 * included, which is that block's cofactor matrix divided by its determinant, and the cofactor matrix alone where the
 * determinant is zero, as `mat3NormalFromMat4` gives it on the CPU. So an instance carries normals as the same
 * transform drawn on its own would, non-uniform scale and mirroring included. The node's own normal matrix is not
 * multiplied in: where an instance undoes a very thin node, the product of the two loses what their matrices keep.
 */
export const INSTANCE_NORMAL_3D = shaderFunction3D('egretInstanceNormal', [['m', 'mat4']], ({ m }, bind) => {
  const c0 = bind('c0', xyz(column(m!, 0))),
    c1 = bind('c1', xyz(column(m!, 1))),
    c2 = bind('c2', xyz(column(m!, 2)));
  const across = bind('across', cross(c1, c2));
  const det = bind('det', dot(c0, across));
  const scale = bind('scale', selectZero(det, num(1), div(num(1), det)));
  return mat3(mul(across, scale), mul(cross(c2, c0), scale), mul(cross(c0, c1), scale));
});
