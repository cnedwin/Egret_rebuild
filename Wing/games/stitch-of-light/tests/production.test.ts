import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const file = (name: string) => readFileSync(new URL('../' + name, import.meta.url));
const json = (name: string) => JSON.parse(file(name).toString('utf8'));
// Wing's rule copy holds the sources, tests and root JSON without assets/ or store/; the whole project has the files too.
const whole = existsSync(new URL('../assets/', import.meta.url));
const present = (name: string) => !whole || existsSync(new URL('../' + name, import.meta.url));

for (const id of ['alley','dye','sky']) {
  test(id + ' 幕的三个关卡都能按幕名找到自己的瓦片原图', () => {
    const tables = json('tables.json');
    const act = tables.acts.rows.find(row => row.id === id);
    assert.equal(tables.levels.rows.filter(level => level.act === id).length, 3);
    assert.equal(act.tiles, id);
    for (const manifest of ['wing.game.json','slots.json']) {
      const atlas = json(manifest).slots.find(slot => slot.id === 'tiles-' + act.tiles);
      assert.equal(atlas?.kind, 'sprite2d', manifest);
      assert.equal(atlas.file, 'assets/tiles-' + id + '.png');
    }
  });
}

test('三幕戏箱的内容数与全剧规模相符，每项名称只指向一行', () => {
  const tables = json('tables.json');
  const counts = json('plan.json').scale.counts;
  assert.deepEqual(Object.keys(counts).sort(),Object.keys(tables).sort());
  for (const [id,count] of Object.entries(counts)) {
    const records = tables[id].rows;
    assert.equal(records.length,count,id);
    assert.equal(new Set(records.map((r:{id:string})=>r.id)).size,count,id);
  }
  for(const row of tables.strings.rows){
    assert.ok(row.zh.trim() && row.en.trim(),row.id);
    const fields=(s:string)=>(s.match(/\{\w+\}/g)??[]).sort();
    assert.deepEqual(fields(row.zh),fields(row.en),row.id);
  }
});

test('双语商店页使用台口剧名，图标取自图标槽，横幅和三张实玩剧照放在 store/，不随游戏下发', () => {
  const release=json('release.json'), title=json('tables.json').strings.rows.find((r:{id:string})=>r.id==='title');
  assert.equal(release.version,'1.0.0');
  for(const lang of ['zh','en']){
    assert.equal(release.name[lang],title[lang]);
    assert.ok(release.summary[lang].length && release.description[lang].length && release.keywords[lang].length);
  }
  const {icon,feature,screenshots}=release.artwork;
  assert.equal(new Set(screenshots).size,3);
  const manifest=json('wing.game.json').slots;
  assert.equal(manifest.find((s:{id:string})=>s.id==='icon')?.file,icon);
  for(const path of [feature,...screenshots]) {
    assert.match(path,/^store\//,path);
    assert.ok(!manifest.some((s:{file?:string})=>s.file===path),path);
  }
  for(const path of [icon,feature,...screenshots]) {
    assert.match(path,/\.png$/i);
    assert.ok(present(path),path);
  }
});

test('每个图片槽和配乐槽都指向存在的文件，每个声音配方都有对应的音效槽', () => {
  const slots=json('wing.game.json').slots, tables=json('tables.json');
  for (const slot of slots.filter(row=>row.kind==='sprite2d')) assert.ok(slot.file && present(slot.file),slot.id);
  for (const song of tables.music.rows)
    assert.ok(slots.some(slot=>slot.id===song.slot && slot.kind==='audio_bgm' && slot.file && present(slot.file)),song.id);
  for (const cue of tables.sounds.rows)
    assert.ok(slots.some(slot=>slot.kind==='audio_sfx' && slot.sounds.includes(cue.id)),cue.id);
});
