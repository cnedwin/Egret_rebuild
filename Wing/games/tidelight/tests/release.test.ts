import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {paneSlot, type PaneArt} from '../src/assembly.ts';

const project=new URL('../',import.meta.url);
const read=(name:string)=>JSON.parse(readFileSync(new URL(name,project),'utf8'));

test('中英文发布页均有游戏名、简介与完整介绍，并登记发行徽记',()=>{
  const release=read('release.json');
  assert.equal(release.version,'1.0.0');
  for(const lang of ['zh','en']) {
    assert.ok(release.keywords[lang].length>=3);
    assert.ok(release.description[lang].split(/\n\s*\n/).length>=2);
  }
  for(const field of ['name','summary','description']) {
    assert.match(release[field].zh,/\p{Script=Han}/u);
    assert.match(release[field].en,/[A-Za-z]/);
    assert.notEqual(release[field].zh,release[field].en);
  }
  const manifest=read('wing.game.json');
  assert.equal(manifest.title,release.name.zh);
  const icon=manifest.slots.find(slot=>slot.id==='icon');
  assert.equal(icon?.kind,'sprite2d');
  assert.equal(icon.file,'assets/icon.png');
});

test('四个远景、四幅全画、六十块画片与无色刻纹均绑定到发行原画',()=>{
  const tables=read('tables.json');
  const declared=read('wing.game.json').slots;
  const art=new Map<string,string>(declared.filter(s=>s.kind==='sprite2d').map(s=>[s.id,s.file]));
  const panes=new Map<string,PaneArt>(tables.panels.rows.map(pane=>[pane.id,pane]));
  const expected=[
    ...tables.chapters.rows.flatMap(ch=>[ch.backdrop,ch.art]),
    ...tables.levels.rows.map(level=>{
      const pane=panes.get(level.panel);
      if(pane) return paneSlot(pane);
      const chapter=tables.chapters.rows.find(row=>row.id===level.chapter);
      assert.ok(chapter);
      return level.panelSlot || (art.has(level.panel) ? level.panel : chapter.art);
    }),
    ...tables.optics.rows.map(row=>row.slot),
    'mark-red','mark-green','mark-blue','shell-single','shell-double','album-frame',
    'floor-tile','beam-ribbon','beam-tip','glint','ui-move','ui-pause',
  ];
  for(const id of expected) {
    assert.match(art.get(id) ?? '',/^assets\/.+\.(?:png|jpg)$/i,id);
  }
});

test('七种光色各有唯一的刻纹组合、色音和中英文读名',()=>{
  const spectra=read('tables.json').spectra.rows;
  const symbols=['mark-red','mark-green','mark-blue'];
  assert.deepEqual(spectra.map(s=>s.mask).sort((a,b)=>a-b),[1,2,3,4,5,6,7]);
  for(const color of spectra) {
    assert.deepEqual(color.marks,symbols.filter((_symbol,index)=>color.mask & (1<<index)));
    assert.ok(color.zh && color.en && Number.isFinite(color.hz) && color.hz>0);
  }
  assert.equal(new Set(spectra.map(s=>s.hz)).size,7);
});

test('计划数量与实际各表相符，音效和章节乐谱均已登记',()=>{
  const tables=read('tables.json'),slots=read('wing.game.json').slots;
  assert.deepEqual(read('plan.json').scale.counts,Object.fromEntries(
    Object.entries(tables).map(([id,table])=>[id,(table as {rows:unknown[]}).rows.length])));
  assert.deepEqual(new Set(slots.filter(slot=>slot.kind==='audio_sfx').flatMap(slot=>slot.sounds)),
    new Set(tables.sounds.rows.map(row=>row.id)));
  for(const chapter of tables.chapters.rows) assert.ok(tables.music.rows.some(song=>song.id===chapter.music));
});
