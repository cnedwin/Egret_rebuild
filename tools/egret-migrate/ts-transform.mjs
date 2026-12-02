// SPDX-License-Identifier: Apache-2.0
// Pure-JS lexical TypeScript transformer for Egret 5 -> Egret 7 conversion:
// 1. Rewrites `declare const enum` / `const enum` -> `enum` outside strings/comments so multi-file scripts share enum values under esbuild.transform.
// 2. Tracks `namespace` / `module` scopes and non-`declare` `class` blocks with brace matching, injecting `egret.registerClass(...)` + interface `__types__` on the class closing line so original line numbers never shift.
// 3. Builds exact 1-based line lookup tables mapping concatenated `game.mjs` errors back to `src/*.ts:line:column`.

const SAFE_QNAME =
  /^[$A-Z_a-z\u3400-\u4dbf\u4e00-\u9fff][$\w\u3400-\u4dbf\u4e00-\u9fff]*(?:\.[$A-Z_a-z\u3400-\u4dbf\u4e00-\u9fff][$\w\u3400-\u4dbf\u4e00-\u9fff]*)*$/;
const ID_START = /[$A-Z_a-z\u3400-\u4dbf\u4e00-\u9fff]/;
const ID_CONT = /[$\w\u3400-\u4dbf\u4e00-\u9fff]/;

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Tokenize TypeScript into structural tokens (identifiers, `{`, `}`, `;`, `<`, `>`, `,`, `.`) while skipping comments, strings, templates, and regexes. */
function scanTokens(source) {
  const tokens = [];
  const len = source.length;
  let i = 0;

  while (i < len) {
    const ch = source[i];
    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++;
      continue;
    }
    // Line comment
    if (ch === '/' && source[i + 1] === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') i++;
      continue;
    }
    // Block comment
    if (ch === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    // Single or double quoted string
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      while (i < len && source[i] !== quote && source[i] !== '\n') {
        if (source[i] === '\\') i += 2;
        else i++;
      }
      if (i < len && source[i] === quote) i++;
      continue;
    }
    // Template literal (including nested ${...} expressions)
    if (ch === '`') {
      i++;
      let tplDepth = 0;
      while (i < len) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (tplDepth === 0 && source[i] === '`') {
          i++;
          break;
        }
        if (source[i] === '$' && source[i + 1] === '{') {
          tplDepth++;
          i += 2;
          continue;
        }
        if (tplDepth > 0 && source[i] === '{') {
          tplDepth++;
          i++;
          continue;
        }
        if (tplDepth > 0 && source[i] === '}') {
          tplDepth--;
          i++;
          continue;
        }
        i++;
      }
      continue;
    }
    // Identifier / keyword
    if (ID_START.test(ch)) {
      const start = i;
      i++;
      while (i < len && ID_CONT.test(source[i])) i++;
      tokens.push({ kind: 'id', text: source.slice(start, i), start, end: i });
      continue;
    }
    // Punctuation
    if ('{};<>.,=()'.includes(ch)) {
      tokens.push({ kind: ch, text: ch, start: i, end: i + 1 });
      i++;
      continue;
    }
    i++;
  }
  return tokens;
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
export function transformLegacyTypeScript(code) {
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
  let currentLine = 1;
  for (const { key, bytes } of sources) {
    const raw = bytes.toString('utf8');
    const transformed = transformLegacyTypeScript(raw);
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
