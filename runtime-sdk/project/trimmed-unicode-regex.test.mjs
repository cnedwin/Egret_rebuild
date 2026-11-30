// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {lowerTrimmedUnicodeRegexLiterals} from './trimmed-unicode-regex.mjs';

const run=(code,input)=>JSON.stringify(vm.runInNewContext(code,{input}));

test('lower the original Han word-break literal without changing Unicode results',()=>{
  const code=String.raw`input.match(/[\p{Script=Han}]|[^\s\p{Script=Han}]+|\s+/gu)`;
  const lowered=lowerTrimmedUnicodeRegexLiterals(code);
  assert.equal(lowered.rewritten,1);assert.notEqual(lowered.code,code);
  assert.ok(!lowered.code.includes(String.raw`\p{Script=Han}`));
  for(const text of ['青岚 A 𠀀🙂','一二三 abc\t漢字','日本語 𪚥','', 'hello'])
    assert.equal(run(lowered.code,text),run(code,text));
});

test('keep unicode flags, negated properties, astral characters and set notation',()=>{
  const code=String.raw`[/\P{Letter}+/gu, /\p{Emoji}/gu, /[\p{Script=Han}&&\p{Letter}]/gv].map(r=>Array.from(input.matchAll(r),m=>[m[0],m.index]))`;
  const lowered=lowerTrimmedUnicodeRegexLiterals(code);assert.equal(lowered.rewritten,3);
  assert.equal(run(lowered.code,'新🦢𠀀a 7'),run(code,'新🦢𠀀a 7'));
  assert.ok(!/\\[pP]\{/.test(lowered.code));
});

test('strings, comments, escaped non-property syntax and non-Unicode patterns remain byte-identical',()=>{
  const code=String.raw`(()=>{const text='\\p{Script=Han}'; /* \p{Script=Han} */ return [text,/\\p\{Script=Han\}/u.source,/\p{Script=Han}/.source,new RegExp(text,'u').source];})()`;
  const lowered=lowerTrimmedUnicodeRegexLiterals(code);assert.deepEqual(lowered,{code,rewritten:0});
});

test('leave runtime-created patterns and local RegExp bindings alone; only literals are lowered',()=>{
  const code=String.raw`(()=>{function RegExp(pattern,flags){return pattern+flags;}const x=new RegExp('\\p{Script=Han}','u');return [String(x),/\p{Script=Han}/u.test(input)];})()`;
  const lowered=lowerTrimmedUnicodeRegexLiterals(code);assert.equal(lowered.rewritten,1);assert.ok(lowered.code.includes(String.raw`new RegExp('\\p{Script=Han}','u')`));assert.equal(run(lowered.code,'青'),run(code,'青'));
});

test('refuse an oversized Unicode script before parsing it',()=>{
  const oversized='x'.repeat(16<<20)+String.raw`\p{Letter}`;
  assert.throws(()=>lowerTrimmedUnicodeRegexLiterals(oversized),/16 MiB/i);
});

test('bound generated property ranges even when the source still fits',()=>{
  const literal=String.raw`/\p{Letter}/u`;
  const input='/*'+'x'.repeat((16<<20)-Buffer.byteLength(literal)-14)+'*/'+literal;
  assert(Buffer.byteLength(input)<=(16<<20));
  assert.throws(()=>lowerTrimmedUnicodeRegexLiterals(input),/16 MiB after/i);
});
