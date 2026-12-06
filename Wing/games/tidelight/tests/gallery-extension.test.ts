import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chapterPlates,chapterNumeral, fitPainting, gallerySpread, paneSlot} from '../src/assembly.ts';
import {loadLevels} from '../src/data.ts';
import {solve} from '../src/rules.ts';
import {chapterFinished, galleryReady, initialize, openLevel, perform, report, reportForScene, snapshot, state} from '../src/state.ts';

test('四章旧存档接上五道新题，三列两行的画框留一格空白，六十五关即可举办终展',()=>{
  const tables=JSON.parse(readFileSync(new URL('../tables.json',import.meta.url),'utf8'));
  const chapters=tables.chapters.rows;
  const originalLevels=tables.levels.rows,panels=tables.panels.rows;
  const wing={table:(id:string)=>tables[id].rows} as Parameters<typeof loadLevels>[0];
  initialize(loadLevels(wing));
  const originalCount=originalLevels.length;
  for(let index=0;index<originalLevels.length;index++) {
    assert.ok(openLevel(index));
    const route=solve(state.levels[index],state.board);
    assert.ok(route);
    for(const action of route) assert.ok(perform(action));
  }
  assert.ok(galleryReady(chapters));
  const previousSave=snapshot();
  const chapter={...chapters[0],id:'annex',order:5,cols:3,rows:2,backdrop:'glass-blank',art:'afterglow'};
  chapters.push(chapter);
  const fifth=originalLevels.slice(0,5).map((level,i)=>{
    const cell=[0,2,3,4,5][i],col=cell%chapter.cols,row=Math.floor(cell/chapter.cols);
    const pane={...panels[i],id:'annex-pane-'+i,level:'new-tide-'+i,chapter:chapter.id,slot:'tide-window-'+i,
      col,row,crop:{x:col/chapter.cols,y:row/chapter.rows,width:1/chapter.cols,height:1/chapter.rows}};
    panels.push(pane);
    assert.equal(paneSlot(pane),'tide-window-'+i);
    return {...level,id:pane.level,chapter:chapter.id,panel:pane.id,order:i+1};
  });
  originalLevels.unshift(...fifth.slice().reverse());
  initialize(loadLevels(wing),previousSave);
  assert.equal(report().albumTiles,originalCount);
  assert.equal(galleryReady(chapters),false);
  for(const [i,level] of fifth.entries()) {
    assert.equal(chapterFinished(chapter.id),false);
    assert.ok(openLevel(originalCount+i));
    assert.equal(state.levels[state.current].id,level.id);
    const route=solve(state.levels[state.current],state.board);
    assert.ok(route);
    for(const action of route) assert.ok(perform(action));
    assert.equal(reportForScene('end',chapters).outcome,i===4?'won':'playing');
  }
  assert.equal(chapterFinished(chapter.id),true);
  assert.equal(galleryReady(chapters),true);
  for (const scene of ['title','level','result','map','chapter']) {
    assert.equal(reportForScene(scene,chapters).outcome,'playing');
  }
  assert.equal(reportForScene('end',chapters).outcome,'won');
  assert.equal(report().albumTiles,originalCount+fifth.length);
  assert.equal(report().totalStars,(originalCount+fifth.length)*3);
  assert.equal(reportForScene('end',[...chapters,{id:'unfinished'}]).outcome,'playing');
  assert.ok(openLevel(0,true));
  assert.equal(state.won,false);
  assert.equal(reportForScene('level',chapters).outcome,'playing');
  assert.equal(reportForScene('end',chapters).outcome,'won');
});

test('展册每页至多四幅画，第五幅可选且横竖章画均按原比例装裱',()=>{
  assert.deepEqual(gallerySpread(4,3),{first:0,count:4,leaf:99.5,width:398,left:26});
  assert.deepEqual(gallerySpread(5,4),{first:4,count:1,leaf:398,width:398,left:26});
  assert.equal(gallerySpread(13,11).first,8);
  assert.deepEqual([1,2,3,4,5,19].map(chapterNumeral),['I','II','III','IV','V','XIX']);
  assert.deepEqual(fitPainting({rows:2,cols:5},390,385),{width:390,height:156,cell:78});
});

test('追加一行谜题即可进图、归片并解锁，画片位置按章内序号生成',()=>{
  const tables=JSON.parse(readFileSync(new URL('../tables.json',import.meta.url),'utf8'));
  const chapter=tables.chapters.rows.at(-1);
  const last=Math.max(chapter.cols*chapter.rows,...tables.levels.rows.filter(l=>l.chapter===chapter.id).map(l=>l.order));
  const puzzle={...tables.levels.rows[0],chapter:chapter.id,id:'extra-beacon',order:last+1};
  delete puzzle.panel;
  tables.levels.rows.push(puzzle);
  const levels=loadLevels({table:(id:string)=>tables[id].rows} as Parameters<typeof loadLevels>[0]);
  const extra=levels.at(-1)!;
  const plate=chapterPlates(chapter,levels,tables.panels.rows).find(p=>p.level===extra.id)!;
  assert.equal(plate.id,extra.id);
  assert.deepEqual([plate.col,plate.row],[last%chapter.cols,Math.floor(last/chapter.cols)]);
  initialize(levels);
  for(const [i,level] of levels.entries()) {
    assert.ok(openLevel(i));
    for(const action of solve(level,state.board)!) assert.ok(perform(action));
  }
  assert.equal(report().albumTiles,levels.length);
  assert.equal(reportForScene('end',tables.chapters.rows).outcome,'won');
});
