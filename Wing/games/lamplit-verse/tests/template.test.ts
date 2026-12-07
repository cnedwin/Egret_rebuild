import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadData } from '../src/data.ts';
import { evaluateVerse } from '../src/verse.ts';
import { loadTestTables } from './catalog.ts';

const read = (name:string)=>JSON.parse(readFileSync(new URL('../'+name,import.meta.url),'utf8'));
const tables = read('tables.json');

test('every published table has the declared row count and unique row IDs', () => {
  const counts = Object.fromEntries(Object.entries(tables).map(([key,sheet]:[string,any])=>{
    assert.equal(new Set(sheet.rows.map(row=>row.id)).size,sheet.rows.length,key);
    return [key,sheet.rows.length];
  }));
  assert.deepEqual(read('plan.json').scale.counts,counts);
});

test('a new pattern row is recognised by the normal evaluator without a matching book', t => {
  t.after(() => loadTestTables());
  const source = structuredClone(tables);
  const original = source.patterns.rows[0];
  const pattern = {...original,id:'test-form',priority:Math.max(...source.patterns.rows.map(p=>p.priority))+1};
  source.patterns.rows.push(pattern);
  loadData({table:(key,fallback)=>source[key]?.rows ?? fallback});
  const result = evaluateVerse(pattern.exampleIds,[]);
  assert.equal(result?.patternId,pattern.id);
  assert.equal(result?.initialBase,pattern.base);
});
