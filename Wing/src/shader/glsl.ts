// SPDX-License-Identifier: Apache-2.0
/** The words of a shader function, as `@egret/engine/shader2d` reads them: a subset of GLSL ES 3.00. */
const LANGUAGE =
  'void bool int uint float vec2 vec3 vec4 ivec2 ivec3 ivec4 uvec2 uvec3 uvec4 bvec2 bvec3 bvec4 mat2 mat3 mat4 sampler2D ' +
  'const in out inout uniform if else for while do switch case default break continue return discard struct true false ' +
  'highp mediump lowp precision';
const FUNCTIONS =
  'radians degrees sin cos tan asin acos atan sinh cosh tanh pow exp log exp2 log2 sqrt inversesqrt abs sign floor trunc ' +
  'round ceil fract mod min max clamp mix step smoothstep isnan isinf length distance dot cross normalize faceforward ' +
  'reflect refract lessThan lessThanEqual greaterThan greaterThanEqual equal notEqual any all not texture dFdx dFdy fwidth';
/** What the engine gives a shader without being asked. */
export const ENGINE_NAMES = [
  'source',
  'screen',
  'time',
  'pixelSize',
  'localPosition',
  'screenUv',
  'uv',
  'color',
  'position',
  'customFragment',
  'customVertex'
];
const kinds = new Map<string, string>([
  ...LANGUAGE.split(' ').map((word): [string, string] => [word, 'tok-word']),
  ...FUNCTIONS.split(' ').map((word): [string, string] => [word, 'tok-call']),
  ...ENGINE_NAMES.map((word): [string, string] => [word, 'tok-engine'])
]);

export type Token = { text: string; kind?: string };
const PARTS =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|\$\{[^}]*\}|\b\d+(?:\.\d*)?(?:[eE][+-]?\d+)?[fuFU]?\b|\.\d+(?:[eE][+-]?\d+)?|\b[A-Za-z_]\w*\b)/;
/** Splits a shader function for display. `own` names the parameters and pictures the file declares. */
export function glslTokens(code: string, own?: ReadonlySet<string>): Token[] {
  const tokens: Token[] = [];
  code.split(PARTS).forEach((text, i) => {
    if (!text) return;
    const kind =
      i % 2 === 0
        ? undefined
        : text.startsWith('/')
          ? 'tok-comment'
          : text.startsWith('$')
            ? 'tok-word'
            : /^[.\d]/.test(text)
              ? 'tok-number'
              : own?.has(text)
                ? 'tok-param'
                : kinds.get(text);
    const last = tokens[tokens.length - 1];
    if (last && last.kind === kind) last.text += text;
    else tokens.push(kind ? { text, kind } : { text });
  });
  return tokens;
}

/** The names a shader file declares under `uniforms` and `textures`, read well enough to colour them while typing. */
export function declaredNames(code: string): Set<string> {
  const names = new Set<string>();
  for (const block of code.matchAll(/\b(?:uniforms|textures)\s*:\s*\{/g)) {
    let depth = 1;
    let at = block.index + block[0].length;
    let word = '';
    for (; at < code.length && depth > 0; at++) {
      const c = code[at];
      if (c === "'" || c === '"' || c === '`') {
        const end = code.indexOf(c, at + 1);
        if (end < 0) break;
        at = end;
        word = '';
      } else if (c === '{' || c === '[' || c === '(') depth++;
      else if (c === '}' || c === ']' || c === ')') depth--;
      else if (depth === 1 && /\w/.test(c)) word += c;
      else if (depth === 1 && c === ':') {
        if (/^[A-Za-z_]/.test(word)) names.add(word);
        word = '';
      } else if (/[,\n]/.test(c)) word = '';
    }
  }
  return names;
}
