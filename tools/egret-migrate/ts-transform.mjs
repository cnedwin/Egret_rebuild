// SPDX-License-Identifier: Apache-2.0
// Pure-JS lexical TypeScript transformer for Egret 5 -> Egret 7 conversion:
// 1. Rewrites `declare const enum` / `const enum` -> `enum` outside strings/comments so multi-file scripts share enum values under esbuild.transform.
// 2. Tracks `namespace` / `module` scopes and non-`declare` `class` blocks with brace matching, injecting `egret.registerClass(...)` + interface `__types__` on the class closing line so original line numbers never shift.
// 3. Builds exact 1-based line lookup tables mapping concatenated `game.mjs` errors back to `src/*.ts:line:column`.

const SAFE_QNAME =
  /^[$A-Z_a-z\u3400-\u4dbf\u4e00-\u9fff][$\w\u3400-\u4dbf\u4e00-\u9fff]*(?:\.[$A-Z_a-z\u3400-\u4dbf\u4e00-\u9fff][$\w\u3400-\u4dbf\u4e00-\u9fff]*)*$/;
const ID_START = /[$A-Z_a-z\u3400-\u4dbf\u4e00-\u9fff]/;
const expressionStarts = new Set([
  'return',
  'throw',
  'case',
  'typeof',
  'void',
  'delete',
  'new',
  'in',
  'of',
  'yield',
  'await',
  'instanceof',
  'else',
  'do'
]);
const controlHeads = new Set(['if', 'while', 'with', 'for', 'switch', 'catch']);

// Keep UTF-16 offsets into the unmodified source. Template text and regexp bodies are data.
// Interpolation expressions are scanned in the same pass, including nested templates.
export function* sourceTokens(source) {
  const substitutions = [];
  const parentheses = [];
  const word = /[$_\p{ID_Start}][$_\u200c\u200d\p{ID_Continue}]*/uy;
  const regexp =
    /\/(?:\\[^\r\n\u2028\u2029]|\[(?:\\[^\r\n\u2028\u2029]|[^\]\\\r\n\u2028\u2029])*\]|[^/\\[\r\n\u2028\u2029])+\/[a-z]*/iy;
  const trivia = /(?:\s+|\/\/[^\n\r\u2028\u2029]*|\/\*[\s\S]*?(?:\*\/|$))/y;
  let depth = 0;
  let operand = true;
  let previous;
  for (let i = 0; i < source.length; ) {
    trivia.lastIndex = i;
    if (trivia.test(source)) {
      i = trivia.lastIndex;
      continue;
    }
    const start = i;
    const ch = source[i++];
    const resume = ch === '}' && depth === substitutions.at(-1);
    const grouping = ch === '(' && operand;
    word.lastIndex = regexp.lastIndex = start;
    if (ch === '"' || ch === "'" || ch === '`' || resume) {
      if (resume) substitutions.pop();
      const delimiter = resume ? '`' : ch;
      operand = false;
      while (i < source.length) {
        const c = source[i++];
        if (c === delimiter) break;
        if (c === '\\') i++;
        if (delimiter === '`' && c === '$' && source[i] === '{') {
          substitutions.push(depth);
          i++;
          operand = true;
          break;
        }
      }
    } else if (ch === '/' && operand && regexp.test(source)) {
      i = regexp.lastIndex;
      operand = false;
    } else if (word.test(source)) {
      i = word.lastIndex;
      operand = expressionStarts.has(source.slice(start, i));
    } else {
      if (ch === '{') depth++;
      if (ch === '}') depth--;
      if (ch === '(') parentheses.push(controlHeads.has(previous));
      if ((ch === '?' && source[i] === '.') || ((ch === '+' || ch === '-') && source[i] === ch)) i++;
      operand = ch === ')' ? parentheses.pop() : i === start + 1 && !/[\d.\]}]/.test(ch);
    }
    previous = source.slice(start, i);
    yield { text: previous, start, grouping };
  }
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Share the scanner with gap-report. Keep literal tokens as separators so
// their contents cannot be confused with identifiers or adjacent operators.
function scanTokens(source) {
  return Array.from(sourceTokens(source), ({ text, start }) => ({
    kind: ID_START.test(text[0]) ? 'id' : text === '?.' ? '.' : text,
    text,
    start,
    end: start + text.length
  }));
}

function methodNamedImport(tokens, start) {
  if (tokens[start + 1]?.kind !== '(') return false;
  let depth = 1;
  for (let i = start + 2; i < tokens.length; i++) {
    if (tokens[i].kind === '(') depth++;
    if (tokens[i].kind === ')' && --depth === 0) return tokens[i + 1]?.kind === '{';
  }
  return false;
}

function skipAngleBrackets(tokens, idx) {
  if (tokens[idx]?.kind !== '<') return idx;
  let depth = 0;
  while (idx < tokens.length) {
    if (tokens[idx].kind === '<') depth++;
    else if (tokens[idx].kind === '>') {
      depth--;
      if (depth === 0) return idx + 1;
    } else if (tokens[idx].kind === '{' || tokens[idx].kind === ';') {
      break;
    }
    idx++;
  }
  return idx;
}

function readDottedName(tokens, idx) {
  if (tokens[idx]?.kind !== 'id') return null;
  let name = tokens[idx].text;
  let next = idx + 1;
  while (tokens[next]?.kind === '.' && tokens[next + 1]?.kind === 'id') {
    name += '.' + tokens[next + 1].text;
    next += 2;
  }
  return { name, next };
}

/** Transform one classic Egret 5 TypeScript file, preserving exact original line numbers. */
export function transformLegacyTypeScript(code, features = {}) {
  const tokens = scanTokens(code);
  const edits = [];
  const braceStack = [];
  const nsStack = [];

  for (let t = 0; t < tokens.length; t++) {
    const tok = tokens[t];

    if (tok.kind === '{') {
      braceStack.push({ kind: 'plain' });
      continue;
    }
    if (tok.kind === '}') {
      const top = braceStack.pop();
      if (top?.kind === 'namespace') {
        nsStack.length = top.prevNsLen;
      } else if (top?.kind === 'class') {
        edits.push({ start: tok.end, end: tok.end, replacement: top.injection });
      }
      continue;
    }

    // The generated host takes classic scripts only. A TypeScript alias to
    // an existing namespace stays local. An import from a module does not.
    if (tok.kind === 'id' && (tok.text === 'import' || tok.text === 'export') && tokens[t - 1]?.kind !== '.') {
      const alias = tokens[t + 1]?.kind === 'id' && tokens[t + 2]?.kind === '=';
      const externalAlias = alias && tokens[t + 3]?.text === 'require' && tokens[t + 4]?.kind === '(';
      const moduleImport =
        tok.text === 'import' &&
        ((!alias && (!braceStack.length || (tokens[t + 1]?.kind === '(' && !methodNamedImport(tokens, t)))) ||
          externalAlias);
      if (moduleImport || (tok.text === 'export' && !braceStack.length)) features.moduleOffset ??= tok.start;
    }

    // Rewrite `[declare] [export] const enum` -> `[export] enum`
    if (tok.kind === 'id' && tok.text === 'const' && tokens[t + 1]?.kind === 'id' && tokens[t + 1].text === 'enum') {
      const prev = tokens[t - 1];
      const prev2 = tokens[t - 2];
      if (prev?.kind === 'id' && prev.text === 'declare') {
        edits.push({ start: prev.start, end: tok.end, replacement: ' '.repeat(tok.end - prev.start) });
      } else if (prev?.kind === 'id' && prev.text === 'export' && prev2?.kind === 'id' && prev2.text === 'declare') {
        edits.push({ start: prev2.start, end: prev2.end, replacement: ' '.repeat(prev2.end - prev2.start) });
        edits.push({ start: tok.start, end: tok.end, replacement: ' '.repeat(tok.end - tok.start) });
      } else {
        edits.push({ start: tok.start, end: tok.end, replacement: ' '.repeat(tok.end - tok.start) });
      }
      continue;
    }

    // Track `namespace a.b {` / `module a.b {` (non-declare)
    if (tok.kind === 'id' && (tok.text === 'namespace' || tok.text === 'module')) {
      const prev = tokens[t - 1];
      const prev2 = tokens[t - 2];
      const isDeclare =
        (prev?.kind === 'id' && prev.text === 'declare') ||
        (prev?.kind === 'id' && prev.text === 'export' && prev2?.kind === 'id' && prev2.text === 'declare');
      const dotted = readDottedName(tokens, t + 1);
      if (!isDeclare && dotted && tokens[dotted.next]?.kind === '{') {
        features.hasNamespace = true;
        const prevNsLen = nsStack.length;
        for (const part of dotted.name.split('.')) nsStack.push(part);
        braceStack.push({ kind: 'namespace', prevNsLen });
        t = dotted.next;
        continue;
      }
    }

    // Track `[export] [abstract] class Name [<T>] [extends Base] [implements I1, I2] {`
    if (tok.kind === 'id' && tok.text === 'class') {
      // Check statement modifiers immediately preceding `class`
      let isDeclare = false;
      for (let back = t - 1; back >= 0 && t - back <= 4; back--) {
        const prev = tokens[back];
        if (prev.kind !== 'id' || !['export', 'default', 'abstract', 'declare'].includes(prev.text)) break;
        if (prev.text === 'declare') isDeclare = true;
      }
      // Make sure `class` is a statement declaration, not an expression (`const C = class Foo {}`)
      const beforeMods = (() => {
        let b = t - 1;
        while (
          b >= 0 &&
          tokens[b].kind === 'id' &&
          ['export', 'default', 'abstract', 'declare'].includes(tokens[b].text)
        )
          b--;
        return tokens[b];
      })();
      const isExpression = beforeMods && ['=', '(', ','].includes(beforeMods.kind);

      if (!isDeclare && !isExpression && tokens[t + 1]?.kind === 'id') {
        const className = tokens[t + 1].text;
        let cur = skipAngleBrackets(tokens, t + 2);
        // Optional `extends ...`
        if (tokens[cur]?.kind === 'id' && tokens[cur].text === 'extends') {
          cur++;
          while (
            cur < tokens.length &&
            tokens[cur].kind !== '{' &&
            !(tokens[cur].kind === 'id' && tokens[cur].text === 'implements')
          ) {
            if (tokens[cur].kind === '<') cur = skipAngleBrackets(tokens, cur);
            else cur++;
          }
        }
        // Optional `implements I1, I2`
        const interfaces = [];
        if (tokens[cur]?.kind === 'id' && tokens[cur].text === 'implements') {
          cur++;
          while (cur < tokens.length && tokens[cur].kind !== '{') {
            const iface = readDottedName(tokens, cur);
            if (iface) {
              if (SAFE_QNAME.test(iface.name)) {
                interfaces.push(
                  !iface.name.includes('.') && nsStack.length ? nsStack.join('.') + '.' + iface.name : iface.name
                );
              }
              cur = skipAngleBrackets(tokens, iface.next);
              if (tokens[cur]?.kind === ',') cur++;
            } else {
              cur++;
            }
          }
        }
        if (tokens[cur]?.kind === '{') {
          const qualifiedName = nsStack.length ? nsStack.join('.') + '.' + className : className;
          const alreadyRegistered = new RegExp(`\\bregisterClass\\s*\\(\\s*${escapeRegExp(className)}\\b`).test(code);
          if (SAFE_QNAME.test(qualifiedName) && !alreadyRegistered) {
            const ifaceArg = interfaces.length ? `, ${JSON.stringify(interfaces)}` : '';
            braceStack.push({
              kind: 'class',
              injection: `; egret.registerClass(${className}, ${JSON.stringify(qualifiedName)}${ifaceArg});`
            });
          } else {
            braceStack.push({ kind: 'plain' });
          }
          t = cur;
          continue;
        }
      }
    }
  }

  if (!edits.length) return code;
  edits.sort((a, b) => b.start - a.start);
  let out = code;
  for (const edit of edits) {
    out = out.slice(0, edit.start) + edit.replacement + out.slice(edit.end);
  }
  return out;
}

/** Build concatenated game.mjs TypeScript source AND a 1-based line lookup table mapping generated lines back to original `src/*.ts` files. */
export function buildMappedSources(sources) {
  const segments = [];
  const lineRanges = [];
  const features = { hasNamespace: false };
  let externalModule;
  let currentLine = 1;
  for (const { key, bytes } of sources) {
    const raw = bytes.toString('utf8');
    const transformed = transformLegacyTypeScript(raw, features);
    if (!externalModule && features.moduleOffset !== undefined) {
      const lines = raw.slice(0, features.moduleOffset).split('\n');
      externalModule = { file: key, line: lines.length, column: lines.at(-1).length };
    }
    const header = '// ' + key;
    const chunk = header + '\n' + transformed;
    const lineCount = transformed.split('\n').length;
    lineRanges.push({
      file: key,
      generatedStartLine: currentLine + 1,
      generatedEndLine: currentLine + lineCount
    });
    segments.push(chunk);
    currentLine += 1 + lineCount;
  }
  return {
    concatenated: segments.join('\n'),
    hasNamespace: features.hasNamespace,
    externalModule,
    lineRanges
  };
}

/** Resolve a generated-file 1-based line number (offset by prefixLines before concatenated sources) back to `{ file, line }`. */
export function mapGeneratedLine(lineRanges, prefixLines, generatedLine) {
  if (!Number.isInteger(generatedLine)) return undefined;
  const relLine = generatedLine - prefixLines;
  for (const range of lineRanges) {
    if (relLine >= range.generatedStartLine && relLine <= range.generatedEndLine) {
      return {
        file: range.file,
        line: relLine - range.generatedStartLine + 1
      };
    }
  }
  return undefined;
}
