import test from 'node:test';
import assert from 'node:assert/strict';
import { compileContent } from '../src/content.ts';
import { tables } from './fixture.ts';

test('行为配置缺列时在开局前指出表、行和列', () => {
  for (const [table,id,column] of [
    ['weapons','vortex','ticks'], ['weapons','dart','shots'], ['weapons','seven','path'],
    ['enemies','archer','projectileRadius'], ['bosses','abyss','fanTell']
  ]) {
    const rows = structuredClone(tables);
    const row = rows[table].rows.find((r:{id:string}) => r.id===id);
    delete row[column];
    assert.throws(() => compileContent(name => rows[name].rows), Error('Invalid Wing table column '+[table,id,column].join('/')));
  }
  const rows = structuredClone(tables);
  const evolution = rows.evolutions.rows.find((r:{main:string})=>r.main==='brush');
  delete evolution.params.returnFactor;
  assert.throws(() => compileContent(name => rows[name].rows), Error('Invalid Wing table column evolutions/'+evolution.id+'/params.returnFactor'));
});
