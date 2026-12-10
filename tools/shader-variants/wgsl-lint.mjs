// SPDX-License-Identifier: Apache-2.0
// A headless lint for generated WGSL. It reads the text the engine's generators make and refuses what a WGSL
// implementation rejects at createShaderModule but a test without a GPU would not see: a reserved word anywhere in
// the module, a keyword or reserved spelling used as a name, a name declared twice in one scope, two resources on one
// group and binding, two inputs or outputs on one location, and unbalanced brackets. It is no WGSL compiler: what it
// passes still has to compile on a device, which the browser census does.
//
// The word lists are copied from the WebGPU Shading Language specification, W3C Candidate Recommendation Draft of
// 28 November 2026 (https://www.w3.org/TR/2026/CRD-WGSL-20261128/):
//   section 16.1 Keyword Summary  https://www.w3.org/TR/WGSL/#keyword-summary
//   section 16.2 Reserved Words   https://www.w3.org/TR/WGSL/#reserved-words
//   section 3.7 Identifiers       https://www.w3.org/TR/WGSL/#identifiers
// The reserved words are those of wgsl/wgsl.reserved.plain in the specification's source (gpuweb/gpuweb, last
// changed in commit b1882e76628ab6013fd8720b3f32391e913cb28f), from which section 16.2 is generated.

/** Section 16.1: the 26 keywords. A keyword is never a name. */
export const WGSL_KEYWORDS = Object.freeze([
  'alias',
  'break',
  'case',
  'const',
  'const_assert',
  'continue',
  'continuing',
  'default',
  'diagnostic',
  'discard',
  'else',
  'enable',
  'false',
  'fn',
  'for',
  'if',
  'let',
  'loop',
  'override',
  'requires',
  'return',
  'struct',
  'switch',
  'true',
  'var',
  'while'
]);

/** Section 16.2: the 146 reserved words. "A WGSL module must not contain a reserved word." */
export const WGSL_RESERVED_WORDS = Object.freeze(
  (
    'NULL Self abstract active alignas alignof as asm asm_fragment async attribute auto await become cast catch ' +
    'class co_await co_return co_yield coherent column_major common compile compile_fragment concept const_cast ' +
    'consteval constexpr constinit crate debugger decltype delete demote demote_to_helper do dynamic_cast enum ' +
    'explicit export extends extern external fallthrough filter final finally friend from fxgroup get goto ' +
    'groupshared highp impl implements import inline instanceof interface layout lowp macro macro_rules match ' +
    'mediump meta mod module move mut mutable namespace new nil noexcept noinline nointerpolation non_coherent ' +
    'noncoherent noperspective null nullptr of operator package packoffset partition pass patch pixelfragment ' +
    'precise precision premerge priv protected pub public readonly ref regardless register reinterpret_cast ' +
    'require resource restrict self set shared sizeof smooth snorm static static_assert static_cast std ' +
    'subroutine super target template this thread_local throw trait try type typedef typeid typename typeof ' +
    'union unless unorm unsafe unsized use using varying virtual volatile wgsl where with writeonly yield'
  ).split(' ')
);

const KEYWORDS = new Set(WGSL_KEYWORDS);
const RESERVED = new Set(WGSL_RESERVED_WORDS);
const IDENTIFIER = /(?:_|\p{XID_Start})\p{XID_Continue}*/uy;
const HEX = /0[xX](?:[0-9a-fA-F]+\.?[0-9a-fA-F]*|\.[0-9a-fA-F]+)(?:[pP][+-]?[0-9]+[fh]?)?[iu]?/y;
const DECIMAL = /(?:[0-9]+\.[0-9]*|\.[0-9]+|[0-9]+)(?:[eE][+-]?[0-9]+)?[fhiu]?/y;
// Blankspace (section 3.2): JavaScript's \s, which holds the line and paragraph separators, and the next-line and
// directional marks it lacks.
const BLANK = /[\s\x85\u200e\u200f]+/y;
const CLOSERS = { ')': '(', ']': '[', '}': '{' };

/** Splits WGSL into tokens with their line and column, dropping blankspace and nested comments. */
export function tokenizeWgsl(code) {
  const tokens = [],
    problems = [];
  let at = 0,
    line = 1,
    lineStart = 0;
  const advance = to => {
    for (let i = at; i < to; i++)
      if (code[i] === '\n') {
        line++;
        lineStart = i + 1;
      }
    at = to;
  };
  while (at < code.length) {
    const column = at - lineStart + 1;
    BLANK.lastIndex = at;
    if (BLANK.test(code)) {
      advance(BLANK.lastIndex);
      continue;
    }
    if (code.startsWith('//', at)) {
      const end = code.indexOf('\n', at);
      advance(end < 0 ? code.length : end);
      continue;
    }
    if (code.startsWith('/*', at)) {
      let depth = 0,
        i = at;
      while (i < code.length) {
        if (code.startsWith('/*', i)) {
          depth++;
          i += 2;
        } else if (code.startsWith('*/', i)) {
          depth--;
          i += 2;
          if (depth === 0) break;
        } else i++;
      }
      if (depth !== 0) problems.push({ rule: 'unterminated-comment', line, column, text: '/*' });
      advance(i);
      continue;
    }
    let match;
    for (const [kind, pattern] of [
      ['number', HEX],
      ['number', DECIMAL],
      ['word', IDENTIFIER]
    ]) {
      pattern.lastIndex = at;
      const found = pattern.exec(code);
      if (found) {
        match = { kind, text: found[0] };
        break;
      }
    }
    if (!match) match = { kind: 'symbol', text: code[at] };
    tokens.push({ ...match, line, column });
    advance(at + match.text.length);
  }
  return { tokens, problems };
}

const finding = (rule, token, message) => ({ rule, line: token.line, column: token.column, text: token.text, message });

/**
 * Lints one WGSL module. Returns the findings, each with its rule, place and text; an empty list is a pass.
 * Rules: reserved-word, keyword-as-name, invalid-name, duplicate-declaration, duplicate-binding,
 * duplicate-location, unbalanced-bracket, unterminated-comment.
 */
export function lintWgsl(code) {
  const { tokens, problems } = tokenizeWgsl(code);
  const findings = problems.map(problem => ({ ...problem, message: 'A block comment is not closed' }));
  // Every token with a reserved spelling is refused, wherever it stands: as a name, a member or a field.
  for (const token of tokens)
    if (token.kind === 'word' && RESERVED.has(token.text))
      findings.push(finding('reserved-word', token, '"' + token.text + '" is a reserved word in WGSL (section 16.2)'));

  // Brackets, and the scopes braces open. A for loop's header declares into a scope that its body closes.
  const brackets = [];
  const scopes = [{ kind: 'module', names: new Map() }];
  const declare = (token, place) => {
    const name = token.text;
    if (token.kind !== 'word') return;
    if (KEYWORDS.has(name))
      findings.push(finding('keyword-as-name', token, '"' + name + '" is a keyword and cannot name a ' + place));
    else if (name === '_' || name.startsWith('__'))
      findings.push(finding('invalid-name', token, '"' + name + '" is not a valid WGSL name (section 3.7)'));
    const scope = scopes[scopes.length - 1];
    const earlier = scope.names.get(name);
    if (earlier)
      findings.push(
        finding(
          'duplicate-declaration',
          token,
          '"' + name + '" is declared again in one scope; the first declaration is at line ' + earlier.line
        )
      );
    else scope.names.set(name, token);
  };
  // Struct bodies and parameter lists: their names, locations and builtins must not repeat.
  const lists = [];
  const moduleBindings = new Map();
  let pendingAttributes = [],
    pendingFor = false,
    pendingStruct = false,
    pendingParameters = false;
  // @name or @name(arguments): the arguments as written, enough to compare two of them, and the last token read.
  const readAttribute = index => {
    if (tokens[index + 2]?.text !== '(') return { value: undefined, end: index + 1 };
    let depth = 0,
      value = '',
      i = index + 2;
    for (; i < tokens.length; i++) {
      if (tokens[i].text === '(') depth++;
      else if (tokens[i].text === ')') depth--;
      if (depth === 0) break;
      if (i > index + 2) value += tokens[i].text;
    }
    return { value, end: i };
  };
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i],
      text = token.text,
      next = tokens[i + 1];
    if (token.kind === 'symbol' && text === '@' && next?.kind === 'word') {
      const { value, end } = readAttribute(i);
      pendingAttributes.push({ name: next.text, value, token: next });
      i = end;
      continue;
    }
    if (token.kind === 'symbol' && '([{'.includes(text)) {
      brackets.push(token);
      if (text === '{') {
        const struct = pendingStruct;
        pendingStruct = false;
        scopes.push({ kind: struct ? 'struct' : 'block', names: new Map() });
        if (struct)
          lists.push({
            depth: brackets.length,
            locations: new Map(),
            builtins: new Map(),
            members: new Map()
          });
      } else if (text === '(' && pendingFor) {
        pendingFor = false;
        scopes.push({ kind: 'for', names: new Map(), depth: brackets.length });
      } else if (text === '(' && pendingParameters) {
        pendingParameters = false;
        // Parameters belong to the function body; the body's own scope is opened by its brace.
        scopes.push({ kind: 'parameters', names: new Map(), depth: brackets.length });
        lists.push({
          depth: brackets.length,
          locations: new Map(),
          builtins: new Map(),
          members: new Map()
        });
      }
      continue;
    }
    if (token.kind === 'symbol' && ')]}'.includes(text)) {
      const open = brackets.pop();
      if (!open || open.text !== CLOSERS[text]) {
        findings.push(finding('unbalanced-bracket', token, '"' + text + '" does not close an open bracket'));
        if (open) brackets.push(open);
        continue;
      }
      if (lists.length && lists[lists.length - 1].depth === brackets.length + 1) lists.pop();
      if (text === '}') {
        scopes.pop();
        // The body of a for loop closes its header's scope; a function body closes its parameters'.
        const outer = scopes[scopes.length - 1];
        if (outer && (outer.kind === 'for' || outer.kind === 'parameters') && outer.depth === brackets.length + 1)
          scopes.pop();
      }
      // A parameter list's or a for header's scope stays open until the body that follows closes.
      pendingAttributes = [];
      continue;
    }
    if (token.kind !== 'word') {
      pendingAttributes = [];
      continue;
    }
    const list = lists[lists.length - 1];
    const memberPosition =
      list &&
      list.depth === brackets.length &&
      next?.text === ':' &&
      [',', '(', '{', ')'].includes(tokens[i - 1]?.text ?? '');
    if (memberPosition) {
      const place = brackets[brackets.length - 1].text === '(' ? 'parameter' : 'structure member';
      // A parameter is declared below, which checks its spelling; a member is checked here.
      if (place !== 'parameter' && KEYWORDS.has(text))
        findings.push(finding('keyword-as-name', token, '"' + text + '" is a keyword and cannot name a ' + place));
      else if (place !== 'parameter' && (text === '_' || text.startsWith('__')))
        findings.push(finding('invalid-name', token, '"' + text + '" is not a valid WGSL name (section 3.7)'));
      for (const attribute of pendingAttributes) {
        const table =
          attribute.name === 'location' ? list.locations : attribute.name === 'builtin' ? list.builtins : undefined;
        if (!table || attribute.value === undefined) continue;
        const earlier = table.get(attribute.value);
        if (earlier)
          findings.push(
            finding(
              'duplicate-location',
              token,
              '@' + attribute.name + '(' + attribute.value + ') is given twice; also "' + earlier.text + '"'
            )
          );
        else table.set(attribute.value, token);
      }
      if (place === 'parameter') declare(token, 'parameter');
      else {
        const earlier = list.members.get(text);
        if (earlier)
          findings.push(
            finding('duplicate-declaration', token, '"' + text + '" is a member twice; first at line ' + earlier.line)
          );
        else list.members.set(text, token);
      }
      pendingAttributes = [];
      continue;
    }
    if (text === 'struct' || text === 'fn' || text === 'alias') {
      if (next) declare(next, text === 'fn' ? 'function' : text === 'struct' ? 'structure' : 'type alias');
      if (text === 'struct') pendingStruct = true;
      if (text === 'fn') pendingParameters = true;
      i++;
      pendingAttributes = [];
      continue;
    }
    if (text === 'for') {
      pendingFor = true;
      continue;
    }
    if (text === 'let' || text === 'const' || text === 'override' || text === 'var') {
      let j = i + 1;
      // var<storage, read> name: skip the template list.
      if (text === 'var' && tokens[j]?.text === '<') {
        let depth = 0;
        for (; j < tokens.length; j++) {
          if (tokens[j].text === '<') depth++;
          else if (tokens[j].text === '>') depth--;
          if (depth === 0) break;
        }
        j++;
      }
      const name = tokens[j];
      if (name) {
        declare(name, 'value');
        // Two resources of the module on one group and binding.
        if (scopes.length === 1 && text === 'var') {
          const group = pendingAttributes.find(attribute => attribute.name === 'group')?.value,
            binding = pendingAttributes.find(attribute => attribute.name === 'binding')?.value;
          if (group !== undefined && binding !== undefined) {
            const key = group + '/' + binding,
              earlier = moduleBindings.get(key);
            if (earlier)
              findings.push(
                finding(
                  'duplicate-binding',
                  name,
                  '@group(' + group + ') @binding(' + binding + ') is also "' + earlier.text + '"'
                )
              );
            else moduleBindings.set(key, name);
          }
        }
      }
      pendingAttributes = [];
      i = j;
      continue;
    }
    pendingAttributes = [];
  }
  for (const open of brackets) findings.push(finding('unbalanced-bracket', open, '"' + open.text + '" is not closed'));
  return findings.sort((a, b) => a.line - b.line || a.column - b.column || a.rule.localeCompare(b.rule));
}
