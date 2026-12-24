// SPDX-License-Identifier: Apache-2.0
// Lexer and preprocessor of the 2D shader language. Only identifiers, numbers and the operators of GLSL leave it, so
// nothing an author writes can reach a printed shader as raw text. A token made by a macro keeps the place where the
// macro was used, because that is the place an author can look at.

import { SHADER_ARITHMETIC_2D } from './shaderValues2D.js';
import { SHADER_LIMITS_2D, type ShaderDiagnosticCode2D } from './shaderDiagnostics2D.js';

export interface ShaderToken2D {
  /** `i` identifier, `n` number, `p` operator or bracket, `e` end of the source. */
  readonly kind: 'i' | 'n' | 'p' | 'e';
  readonly text: string;
  readonly line: number;
  readonly column: number;
  /** The logical line, which a backslash at the end of a line continues. */
  readonly row: number;
  /** Whether white space or a comment stands before it. */
  readonly spaced: boolean;
}

/** Leaves the reader with one finding; the caller that can go on catches it. */
export class ShaderFailure2D {
  public readonly words: readonly string[];
  public constructor(
    public readonly code: ShaderDiagnosticCode2D,
    public readonly token: ShaderToken2D,
    words: readonly string[] = [],
    public readonly hint?: string
  ) {
    this.words = words;
  }
}

// White space is taken first and whole. In one expression with the token, a refused character would send the search
// back into the comment before it.
const SPACE = /(?:\s|\\\r?\n|\/\/(?:\\\r?\n|[^\n])*|\/\*[^]*?\*\/)*/y;
const TOKEN =
  /([A-Za-z_]\w*)|((?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\w*)|<<=|>>=|\+\+|--|<<|>>|<=|>=|==|!=|&&|\|\||\^\^|##|[-+*/%&|^]=|[-+*/%<>=!&|^~?:;,.(){}[\]#]/y;

/** Splits a source into tokens; the last one has kind `e`. */
export function readShaderTokens2D(source: string): ShaderToken2D[] {
  const tokens: ShaderToken2D[] = [];
  let line = 1,
    lineStart = 0,
    row = 1,
    at = 0;
  for (;;) {
    SPACE.lastIndex = at;
    const space = SPACE.exec(source)![0];
    for (let i = at; i < at + space.length; i++)
      if (source[i] === '\n') {
        line++;
        lineStart = i + 1;
        if (!/\\\r?$/.test(source.slice(Math.max(0, i - 2), i))) row++;
      }
    const start = at + space.length;
    TOKEN.lastIndex = start;
    const match = TOKEN.exec(source);
    const point = source.codePointAt(start);
    const text = match?.[0] ?? (point === undefined ? '' : String.fromCodePoint(point));
    const token: ShaderToken2D = {
      kind: text === '' ? 'e' : match?.[1] ? 'i' : match?.[2] ? 'n' : 'p',
      text,
      line,
      column: start - lineStart + 1,
      row,
      spaced: space !== ''
    };
    if (text !== '' && !match) throw new ShaderFailure2D('CHARACTER', token, [text]);
    tokens.push(token);
    if (text === '') return tokens;
    at = start + text.length;
  }
}

interface Macro {
  readonly params?: readonly string[];
  readonly body: readonly ShaderToken2D[];
}

const PRECEDENCE: readonly (readonly string[])[] = [
  ['||'],
  ['&&'],
  ['|'],
  ['^'],
  ['&'],
  ['==', '!='],
  ['<', '>', '<=', '>='],
  ['<<', '>>'],
  ['+', '-'],
  ['*', '/', '%']
];

/** Runs the directives and expands the macros. `extensions` are the names `#extension` may ask for. */
export function preprocessShader2D(
  source: readonly ShaderToken2D[],
  version: number,
  extensions: readonly string[]
): ShaderToken2D[] {
  const macros = new Map<string, Macro>();
  const number = (text: string, at: ShaderToken2D): ShaderToken2D => ({ ...at, kind: 'n', text });
  const first = source[0]!;
  for (const name of ['GL_ES', 'GL_FRAGMENT_PRECISION_HIGH', ...extensions])
    macros.set(name, { body: [number('1', first)] });
  macros.set('__VERSION__', { body: [number(String(version), first)] });
  const out: ShaderToken2D[] = [];
  let work = 0,
    depth = 0;
  const deep = (token: ShaderToken2D): never => {
    throw new ShaderFailure2D('TOO_COMPLEX', token, [String(SHADER_LIMITS_2D.depth)], 'nesting');
  };

  function expand(list: readonly ShaderToken2D[], hidden: readonly string[], into: ShaderToken2D[]): void {
    if (++depth > SHADER_LIMITS_2D.depth) deep(list[0]!);
    // A macro may end with the name of another one, whose arguments then stand after it in this list.
    let left: ShaderToken2D | undefined;
    for (let i = 0; i < list.length; i++) {
      const token = left ?? list[i]!;
      left = undefined;
      // Counting every token looked at bounds macros that double themselves, not only the ones that remain.
      if (++work > SHADER_LIMITS_2D.tokens * 4 || into.length > SHADER_LIMITS_2D.tokens)
        throw new ShaderFailure2D('TOO_COMPLEX', token, [String(SHADER_LIMITS_2D.tokens)], 'tokens');
      const macro = token.kind === 'i' && !hidden.includes(token.text) ? macros.get(token.text) : undefined;
      if (!macro || (macro.params && list[i + 1]?.text !== '(')) {
        into.push(token);
        continue;
      }
      let body = macro.body;
      if (macro.params) {
        const args: ShaderToken2D[][] = [[]];
        let open = 0;
        for (i++; ; i++) {
          const next = list[i];
          if (!next || next.kind === 'e') throw new ShaderFailure2D('MACRO', token, [token.text]);
          if (next.text === '(' && open++ === 0) continue;
          if (next.text === ')' && --open === 0) break;
          if (next.text === ',' && open === 1) args.push([]);
          else args[args.length - 1]!.push(next);
        }
        const { params } = macro;
        if (args.length !== Math.max(1, params.length)) throw new ShaderFailure2D('MACRO', token, [token.text]);
        const ready = args.map(arg => {
          const done: ShaderToken2D[] = [];
          expand(arg, hidden, done);
          return done;
        });
        const filled: ShaderToken2D[] = [];
        for (const part of body) {
          const index = part.kind === 'i' ? params.indexOf(part.text) : -1;
          if (index < 0) filled.push(part);
          else for (const one of ready[index]!) filled.push(one);
          // Stops before the copies of a long argument fill the memory.
          if (filled.length > SHADER_LIMITS_2D.tokens)
            throw new ShaderFailure2D('TOO_COMPLEX', token, [String(SHADER_LIMITS_2D.tokens)], 'tokens');
        }
        body = filled;
      }
      const own = new Set(macro.body);
      expand(
        body.map(part => (own.has(part) ? { ...part, line: token.line, column: token.column, row: token.row } : part)),
        [...hidden, token.text],
        into
      );
      const last = body.length > 0 ? into[into.length - 1] : undefined;
      if (
        last?.kind === 'i' &&
        list[i + 1]?.text === '(' &&
        !hidden.includes(last.text) &&
        macros.get(last.text)?.params
      ) {
        left = into.pop();
        i--;
      }
    }
    depth--;
  }

  /** The value of an `#if` line. Names that are no macros are 0, as in C. */
  function condition(list: readonly ShaderToken2D[], directive: ShaderToken2D): boolean {
    const plain: ShaderToken2D[] = [];
    for (let i = 0; i < list.length; i++) {
      if (list[i]!.text !== 'defined') plain.push(list[i]!);
      else {
        const wrapped = list[i + 1]?.text === '(';
        const name = list[(i += wrapped ? 2 : 1)];
        if (name?.kind !== 'i' || (wrapped && list[++i]?.text !== ')'))
          throw new ShaderFailure2D('PREPROCESSOR', directive, ['defined']);
        plain.push(number(macros.has(name.text) ? '1' : '0', name));
      }
    }
    const tokens: ShaderToken2D[] = [];
    expand(plain, [], tokens);
    let i = 0,
      open = 0;
    const bad = (): never => {
      throw new ShaderFailure2D('PREPROCESSOR', tokens[i] ?? directive, [directive.text]);
    };
    const read = (level: number): number => {
      if (level === PRECEDENCE.length) {
        const token = tokens[i++];
        // Brackets and signs call this again, so their number is the depth; a line with this many values is no less odd.
        if (++open > SHADER_LIMITS_2D.depth) deep(token ?? directive);
        if (token?.kind === 'i') return 0;
        if (token?.kind === 'n' && /^(0[xX][\da-fA-F]+|\d+)$/.test(token.text)) return Number(token.text);
        if (token?.text === '!') return read(level) ? 0 : 1;
        if (token?.text === '-') return -read(level);
        if (token?.text === '+') return read(level);
        if (token?.text === '(') {
          const value = read(0);
          if (tokens[i++]?.text === ')') return value;
        }
        i--;
        return bad();
      }
      let a = read(level + 1);
      while (PRECEDENCE[level]!.includes(tokens[i]?.text ?? '')) {
        const op = tokens[i++]!.text,
          b = read(level + 1);
        if ((op === '/' || op === '%') && b === 0) return bad();
        a =
          Number(
            op === '&&' ? a !== 0 && b !== 0 : op === '||' ? a !== 0 || b !== 0 : SHADER_ARITHMETIC_2D[op]!(a, b)
          ) | 0;
      }
      return a;
    };
    const value = read(0);
    if (i < tokens.length) bad();
    return value !== 0;
  }

  // Each open #if holds whether its lines are read, whether a branch was already taken and whether #else was seen.
  const open: { on: boolean; taken: boolean; last: boolean; readonly outer: boolean; readonly at: ShaderToken2D }[] =
    [];
  let run: ShaderToken2D[] = [];
  let i = 0;
  while (source[i]!.kind !== 'e') {
    const token = source[i]!;
    const on = open.length === 0 || open[open.length - 1]!.on;
    if (token.text !== '#' || (i > 0 && source[i - 1]!.row === token.row)) {
      if (on) run.push(token);
      i++;
      continue;
    }
    expand(run, [], out);
    run = [];
    let end = i + 1;
    while (source[end]!.kind !== 'e' && source[end]!.row === token.row) end++;
    const directive = source[i + 1]!,
      rest = source.slice(i + 2, end),
      name = rest[0],
      top = open[open.length - 1];
    i = end;
    // A lone # is allowed and does nothing.
    if (directive.row !== token.row || directive.kind === 'e') continue;
    const bad = (): never => {
      throw new ShaderFailure2D('PREPROCESSOR', directive, [directive.text]);
    };
    switch (directive.text) {
      case 'if':
        open.push({ on: false, taken: false, last: false, outer: on, at: directive });
        if (on) open[open.length - 1]!.on = open[open.length - 1]!.taken = condition(rest, directive);
        break;
      case 'ifdef':
      case 'ifndef': {
        if (name?.kind !== 'i') bad();
        const yes = on && macros.has(name!.text) === (directive.text === 'ifdef');
        open.push({ on: yes, taken: yes, last: false, outer: on, at: directive });
        break;
      }
      case 'elif':
      case 'else':
        if (!top || top.last) bad();
        top!.last = directive.text === 'else';
        top!.on = top!.outer && !top!.taken && (top!.last || condition(rest, directive));
        top!.taken ||= top!.on;
        break;
      case 'endif':
        if (!open.pop()) bad();
        break;
      default:
        if (!on) break;
        switch (directive.text) {
          case 'define': {
            if (name?.kind !== 'i' || name.text === 'defined' || name.text.startsWith('GL_')) bad();
            let body = rest.slice(1),
              params: string[] | undefined;
            if (body[0]?.text === '(' && !body[0].spaced) {
              const close = body.findIndex(part => part.text === ')');
              if (close < 0) bad();
              params = body
                .slice(1, close)
                .filter((_, index) => index % 2 === 0)
                .map(part => (part.kind === 'i' ? part.text : bad()));
              if (body.slice(1, close).some((part, index) => index % 2 === 1 && part.text !== ',')) bad();
              body = body.slice(close + 1);
            }
            const joined = body.find(part => part.text === '#' || part.text === '##');
            if (joined) throw new ShaderFailure2D('UNSUPPORTED', joined, [joined.text], 'paste');
            macros.set(name!.text, params ? { params, body } : { body });
            break;
          }
          case 'undef':
            if (name?.kind !== 'i') bad();
            macros.delete(name!.text);
            break;
          case 'extension':
            if (!name || !extensions.includes(name.text))
              throw new ShaderFailure2D(
                'UNSUPPORTED',
                name ?? directive,
                [`#extension ${name?.text ?? ''}`],
                'extension'
              );
            break;
          case 'version':
            if (name?.text !== '300' && name?.text !== '100') bad();
            break;
          case 'pragma':
            break;
          default:
            bad();
        }
    }
  }
  if (open.length > 0)
    throw new ShaderFailure2D('PREPROCESSOR', open[open.length - 1]!.at, [open[open.length - 1]!.at.text], 'endif');
  expand(run, [], out);
  out.push(source[i]!);
  return out;
}
