// SPDX-License-Identifier: Apache-2.0
import { parse } from 'acorn';
import rewritePattern from 'regexpu-core';

const MAX_SCRIPT_BYTES=16<<20;

function hasPropertyEscape(pattern) {
  for (let index = 0; index < pattern.length; index++) {
    if (pattern[index] !== '\\') continue;
    const escape = pattern[++index];
    if ((escape === 'p' || escape === 'P') && pattern[index + 1] === '{') return true;
  }
  return false;
}

/** Lower only actual Unicode regex literals in the bundled script, not user strings or dynamic constructors. */
export function lowerTrimmedUnicodeRegexLiterals(code) {
  if(typeof code!=='string')throw new TypeError('Expected bundled script text');
  let outputBytes=Buffer.byteLength(code,'utf8');
  if(outputBytes>MAX_SCRIPT_BYTES)throw new RangeError('V8 script exceeds 16 MiB before Unicode literal preparation');
  if (!code.includes('\\p{') && !code.includes('\\P{')) return { code, rewritten: 0 };

  const tree = parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowHashBang: true });
  const edits = [];
  const pending = [tree];
  while (pending.length) {
    const node = pending.pop();
    if (node.type === 'Literal' && node.regex) {
      const { pattern, flags } = node.regex;
      if (!/[uv]/.test(flags) || !hasPropertyEscape(pattern)) continue;
      const sets = flags.includes('v');
      const lowered = rewritePattern(pattern, flags, {
        unicodePropertyEscapes: 'transform',
        ...(sets ? { unicodeSetsFlag: 'transform' } : {}),
      });
      const resultFlags = sets ? flags.replace('v', 'u') : flags;
      // Serialize as a literal: emitting a constructor could change behavior when RegExp is shadowed.
      const source = new RegExp(lowered, resultFlags).source;
      if (hasPropertyEscape(source)) throw new Error('Unicode property escape was not lowered');
      const value=`/${source}/${resultFlags}`;
      // Bound queued expansions before collecting further large replacements.
      outputBytes+=Buffer.byteLength(value,'utf8')-Buffer.byteLength(code.slice(node.start,node.end),'utf8');
      if(outputBytes>MAX_SCRIPT_BYTES)throw new RangeError('V8 script exceeds 16 MiB after Unicode literal preparation');
      edits.push({ start: node.start, end: node.end, value });
      continue;
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) if (child && typeof child.type === 'string') pending.push(child);
      } else if (value && typeof value.type === 'string') pending.push(value);
    }
  }

  if (!edits.length) return { code, rewritten: 0 };
  edits.sort((a, b) => a.start - b.start);
  const parts = [];
  let cursor = 0;
  for (const edit of edits) {
    parts.push(code.slice(cursor, edit.start), edit.value);
    cursor = edit.end;
  }
  parts.push(code.slice(cursor));
  const output=parts.join('');
  if(Buffer.byteLength(output,'utf8')>MAX_SCRIPT_BYTES)throw new RangeError('V8 script exceeds 16 MiB after Unicode literal preparation');
  return { code: output, rewritten: edits.length };
}
