import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { content, loadTables } from '../src/data.ts';
import { prepareContent, rows, tune } from '../src/content.ts';
import { emptyState, startRun } from '../src/state.ts';
import { step } from '../src/rules.ts';
import type { WingContext } from '@egret/wing/runtime';

const read = (name: string) => JSON.parse(readFileSync(new URL('../'+name,import.meta.url),'utf8'));
const tables = read('tables.json');
const tuning = Object.fromEntries(read('tuning.json').parameters.map(row => [row.key,row.value]));

test('现场覆盖优先，零值与空表有效，缺值回到项目自带的同一份内容', async () => {
  const target = globalThis as typeof globalThis & {__WING_INLINE_BOOT__?: unknown};
  target.__WING_INLINE_BOOT__ = { tables,tuning };
  const wing = { table: (id: string, fallback: unknown[]) => id === 'talents' ? [] : fallback,
    tune: (key: string, fallback: number) => key === 'hitShake' ? 0 : fallback } as WingContext;
  try {
    await prepareContent(wing);
    assert.deepEqual(rows(wing,'levels'),tables.levels.rows);
    assert.deepEqual(rows(wing,'talents'),[]);
    assert.equal(tune(wing,'hitPause'),tuning.hitPause);
    assert.equal(tune(wing,'hitShake'),0);
  } finally { delete target.__WING_INLINE_BOOT__; }
});

test('新增一个敌偶行和一个幕景行即可演到幕穗、评星和记录新关', () => {
  const catalogue = structuredClone(tables);
  const base = catalogue.levels.rows[0], level = structuredClone(base);
  level.id = 'encore'; level.secret.id = 'encore-seam';
  const enemy = { ...catalogue.enemies.rows.find(row=>row.id===level.foes[0].kind), id:'encore-foe' };
  level.foes[0].kind = enemy.id;
  catalogue.enemies.rows.push(enemy);
  catalogue.levels.rows.push(level);
  try {
    loadTables(key=>catalogue[key].rows);
    const run = startRun(content.heroes[0].id,emptyState(),level.id);
    assert.equal(run.foes[0].hp,enemy.hp);
    Object.assign(run.player,level.goal);
    const events=step(run,{move:0});
    assert.ok(events.some(event=>event.type==='win'));
    assert.equal(run.lastRating?.levelId,level.id);
    assert.deepEqual(run.clearedIds,[level.id]);
  } finally { loadTables(key=>tables[key].rows); }
});
