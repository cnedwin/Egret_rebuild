import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('首版换皮画槽和店铺图标均声明本地 PNG 或 JPEG 资源', () => {
  const manifest = JSON.parse(read('wing.game.json'));
  const art = manifest.slots.filter((row: {kind: string}) => row.kind === 'sprite2d');
  for (const id of ['icon', 'hero-he', 'imp-j', 'bg-alley', 'tube-twin', 'dawn-gates', 'torn-gates']) {
    assert.ok(art.some((row: {id: string}) => row.id === id), id);
  }
  for (const row of art) assert.match(row.file, new RegExp('^assets/' + row.id + '\\.(?:png|jpg)$'));
});

test('界面字纸有中英文，六首场景曲齐备，三项制作分工均有署名', () => {
  const tables = JSON.parse(read('tables.json'));
  const strings = new Map(tables.strings.rows.map((r: {id:string}) => [r.id, r]));
  assert.equal(strings.size, tables.strings.rows.length);
  for (const r of tables.strings.rows) assert.ok(r.zh?.trim() && r.en?.trim(), r.id);
  for (const id of ['title','workshop','win','loss','salute','leaveSaved']) assert.ok(strings.has(id), id);
  for (const id of ['front','lane','boss','stall','mist','dawn']) assert.ok(tables.music.rows.some((r:{id:string})=>r.id===id));
  for (const effect of tables.sounds.rows) {
    assert.ok(['sine','square','saw','triangle','noise'].includes(effect.recipe.wave), effect.id);
    assert.ok(effect.recipe.from >= 20 && effect.recipe.from <= 12000 && effect.recipe.seconds > 0, effect.id);
  }
  const credits=tables.credits.rows;
  assert.equal(credits.length,3);
  assert.equal(new Set(credits.map((row:{role:string})=>row.role)).size,3);
  for(const row of credits) {
    assert.ok(row.name?.trim() && row.roleZh?.trim() && row.roleEn?.trim(),row.id);
    assert.equal(row.role,row.roleZh);
  }
});
