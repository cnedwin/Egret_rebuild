// SPDX-License-Identifier: Apache-2.0
// The checked form of a 2D shader between the reader and the printers. Every implicit rule of GLSL is already spelled
// out here: conversions are nodes, scalars are widened, compound assignments are written in full, every local has a
// value, every variable index is inside its bounds and every loop ends. A printer only chooses words.

import type { ShaderStage2D } from './shaderDiagnostics2D.js';

/** Base, components and columns of each value type; arrays are written `vec2[4]`. */
export const SHADER_TYPES_2D: Readonly<Record<string, readonly [base: ShaderBase2D, size: number, columns: number]>> =
  Object.freeze({
    void: ['v', 0, 0],
    float: ['f', 1, 1],
    vec2: ['f', 2, 1],
    vec3: ['f', 3, 1],
    vec4: ['f', 4, 1],
    int: ['i', 1, 1],
    ivec2: ['i', 2, 1],
    ivec3: ['i', 3, 1],
    ivec4: ['i', 4, 1],
    uint: ['u', 1, 1],
    uvec2: ['u', 2, 1],
    uvec3: ['u', 3, 1],
    uvec4: ['u', 4, 1],
    bool: ['b', 1, 1],
    bvec2: ['b', 2, 1],
    bvec3: ['b', 3, 1],
    bvec4: ['b', 4, 1],
    mat2: ['f', 2, 2],
    mat3: ['f', 3, 3],
    mat4: ['f', 4, 4],
    sampler2D: ['s', 0, 0]
  });
export type ShaderBase2D = 'v' | 'f' | 'i' | 'u' | 'b' | 's';

const SCALARS = { f: 'float', i: 'int', u: 'uint', b: 'bool', v: 'void', s: 'sampler2D' } as const;
const VECTORS = { f: 'vec', i: 'ivec', u: 'uvec', b: 'bvec', v: '', s: '' } as const;

/** The scalar or vector type with this base and size. */
export function vectorType2D(base: ShaderBase2D, size: number): string {
  return size === 1 ? SCALARS[base] : VECTORS[base] + size;
}
/** The element type of an array type, or the type itself. */
export function elementType2D(type: string): string {
  return type.split('[')[0]!;
}
/** The number of elements of an array type, or 0. */
export function arrayLength2D(type: string): number {
  return Number(/\[(\d+)\]/.exec(type)?.[1] ?? 0);
}

/** A variable, a function parameter or a global. */
export interface ShaderVariable2D {
  /** The printed name, which holds a number no other name has. */
  readonly name: string;
  readonly type: string;
  readonly mode: '' | 'const' | 'in' | 'out' | 'inout';
  readonly global: boolean;
  /** Whether the source names it after its declaration. */
  read: boolean;
  /** Whether the source assigns it after its declaration. */
  written: boolean;
  /** The values a counting loop gives it, so that indexes made from it need no clamp. */
  range?: readonly [number, number] | undefined;
  /** For a constant array: its elements. */
  value?: ShaderExpression2D;
}

export type ShaderExpression2D = {
  readonly type: string;
  readonly line: number;
} /** A constant scalar, vector or matrix (by columns). Booleans are 0 and 1. */ & (
  | { readonly kind: 'literal'; readonly value: readonly number[] }
  | { readonly kind: 'variable'; readonly variable: ShaderVariable2D }
  /** A value the engine provides: a parameter by name or a built-in input. */
  | { readonly kind: 'input'; readonly name: string }
  /** `-`, `!` or `~`. */
  | { readonly kind: 'unary'; readonly name: string; readonly args: readonly ShaderExpression2D[] }
  | { readonly kind: 'binary'; readonly name: string; readonly args: readonly ShaderExpression2D[] }
  /** Built-in function under its GLSL name; comparisons of vectors keep `lessThan` and its kin. */
  | { readonly kind: 'builtin'; readonly name: string; readonly args: readonly ShaderExpression2D[] }
  | { readonly kind: 'call'; readonly callee: ShaderFunction2D; readonly args: readonly ShaderExpression2D[] }
  /** Conversion of the same size, or a vector, matrix or array from its parts. */
  | { readonly kind: 'construct'; readonly args: readonly ShaderExpression2D[] }
  | { readonly kind: 'swizzle'; readonly name: string; readonly args: readonly ShaderExpression2D[] }
  | { readonly kind: 'index'; readonly args: readonly ShaderExpression2D[] }
  | { readonly kind: 'choose'; readonly args: readonly ShaderExpression2D[] }
  /** A picture read at mip level 0: `source`, `screen` or `texture0` and up. */
  | { readonly kind: 'sample'; readonly name: string; readonly args: readonly ShaderExpression2D[] }
);

export type ShaderStatement2D = { readonly line: number } & (
  | { readonly kind: 'declare'; readonly variable: ShaderVariable2D; readonly value: ShaderExpression2D }
  | { readonly kind: 'assign'; readonly target: ShaderExpression2D; readonly value: ShaderExpression2D }
  | { readonly kind: 'call'; readonly value: ShaderExpression2D }
  | {
      readonly kind: 'if';
      readonly condition: ShaderExpression2D;
      readonly then: readonly ShaderStatement2D[];
      readonly otherwise: readonly ShaderStatement2D[];
    }
  | {
      readonly kind: 'loop';
      readonly start: readonly ShaderStatement2D[];
      readonly condition: ShaderExpression2D;
      readonly step: readonly ShaderStatement2D[];
      readonly body: readonly ShaderStatement2D[];
    }
  | { readonly kind: 'return'; readonly value?: ShaderExpression2D }
  | { readonly kind: 'block'; readonly body: readonly ShaderStatement2D[] }
  | { readonly kind: 'break' | 'continue' | 'discard' }
);

export interface ShaderFunction2D {
  readonly name: string;
  readonly type: string;
  readonly params: readonly ShaderVariable2D[];
  readonly line: number;
  body: readonly ShaderStatement2D[];
  /** Whether a call does more than give a value: it writes a parameter or a global, or it discards. */
  effects: boolean;
  /** Whether it, or a function it calls, takes a derivative. */
  derivatives: boolean;
  /** Loop rounds and picture reads of one call in the worst case. */
  rounds: number;
  samples: number;
  readonly calls: Set<ShaderFunction2D>;
  readonly globals: Set<ShaderVariable2D>;
  /** Names of the inputs and pictures it reads itself. */
  readonly inputs: Set<string>;
}

/** One stage, ready to print: functions stand after everything they call. */
export interface ShaderModule2D {
  readonly stage: ShaderStage2D;
  readonly functions: readonly ShaderFunction2D[];
  readonly globals: readonly ShaderVariable2D[];
  /** Parameters by name and engine inputs with a leading `$`, such as `$time` or `$source`. */
  readonly inputs: ReadonlySet<string>;
  /** Whether the author's fragment function uses its colour, which costs a picture read. */
  readonly readsColor: boolean;
  readonly rounds: number;
  readonly samples: number;
}

/** The function names a template calls. */
export const SHADER_ENTRY_2D = Object.freeze({ fragment: 's2d_fragment', vertex: 's2d_vertex' });

/** The value with every component 0. */
export function zeroValue2D(type: string, line: number): ShaderExpression2D {
  const count = arrayLength2D(type),
    element = elementType2D(type);
  if (count > 0) return { kind: 'construct', type, line, args: new Array(count).fill(zeroValue2D(element, line)) };
  const [, size, columns] = SHADER_TYPES_2D[element]!;
  return { kind: 'literal', type, line, value: new Array(size * columns).fill(0) };
}
