// SPDX-License-Identifier: Apache-2.0
// What a 2D shader source is refused or warned for, as data: a stable code, the place in the author's own text and
// the words that fill the message. The sentences live in shaderDiagnosticText2D, so a caller that only needs the
// codes does not carry them.

/** The stage a source belongs to. */
export type ShaderStage2D = 'fragment' | 'vertex';

/** The stable codes of the shader language. New codes may be added; a code never changes its meaning. */
export type ShaderDiagnosticCode2D =
  | 'SOURCE_TOO_LONG'
  | 'TOO_COMPLEX'
  | 'CHARACTER'
  | 'NUMBER'
  | 'PREPROCESSOR'
  | 'MACRO'
  | 'UNEXPECTED'
  | 'UNSUPPORTED'
  | 'UNKNOWN_NAME'
  | 'UNKNOWN_FUNCTION'
  | 'REDEFINED'
  | 'TYPE_MISMATCH'
  | 'INT_FOR_FLOAT'
  | 'OPERATOR'
  | 'ARGUMENTS'
  | 'CONSTRUCTOR'
  | 'SWIZZLE'
  | 'INDEX'
  | 'NOT_ASSIGNABLE'
  | 'ASSIGN_IN_EXPRESSION'
  | 'CALL_POSITION'
  | 'NOT_CONSTANT'
  | 'NOT_FINITE'
  | 'MISSING_RETURN'
  | 'RECURSION'
  | 'SAMPLER_USE'
  | 'ARRAY_LENGTH'
  | 'LOOP_FOREVER'
  | 'LOOP_LIMIT'
  | 'LOOP_TOTAL'
  | 'LOOP_VARIABLE'
  | 'ENTRY'
  | 'DECLARE_PARAMETER'
  | 'STAGE'
  | 'LEGACY_VERTEX'
  | 'LEGACY_VARYING'
  | 'LEGACY_SAMPLER'
  | 'LEGACY_UNIFORM'
  | 'DERIVATIVE_BRANCH'
  | 'MANY_SAMPLES'
  | 'LOW_PRECISION';

/** One finding. `line` and `column` count from 1 in the author's source; `length` covers the token it points at. */
export interface ShaderDiagnostic2D {
  readonly code: ShaderDiagnosticCode2D;
  readonly severity: 'error' | 'warning';
  readonly stage: ShaderStage2D;
  readonly line: number;
  readonly column: number;
  readonly length: number;
  /** The words the message is filled with, in order. */
  readonly words: readonly string[];
  /** A replacement or rule for exactly this case, as a key of the fix table or as source text. */
  readonly hint?: string;
}

/** The codes that do not stop a shader. */
export const SHADER_WARNINGS_2D: ReadonlySet<ShaderDiagnosticCode2D> = new Set<ShaderDiagnosticCode2D>([
  'DERIVATIVE_BRANCH',
  'MANY_SAMPLES',
  'LOW_PRECISION'
]);

/** The limits of the language, one place for the checker, its messages and the documents. */
export const SHADER_LIMITS_2D = Object.freeze({
  /** Characters in one source. */
  source: 32768,
  /** Tokens after macros are expanded. */
  tokens: 16384,
  /** Expressions and blocks inside one another. */
  nesting: 48,
  /** Operations inside one another in one expression, brackets or not. */
  depth: 192,
  /** Functions in one source, including the copies made for each picture passed to a function. */
  functions: 128,
  /** Elements of one array. */
  array: 256,
  /** Rounds of one loop. A loop whose end is only known while drawing stops there. */
  loop: 256,
  /** Loop rounds of one pixel in the worst case, functions included. */
  rounds: 4096,
  /** Pictures read by one pixel in the worst case before a warning. */
  samples: 64,
  /** Parameter slots of four numbers. */
  slots: 16,
  /** Extra pictures. */
  textures: 4,
  /** Findings reported for one source. */
  diagnostics: 32
});
