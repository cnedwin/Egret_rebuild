import {campaign as tables, values} from './studio-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, boardKey, initialBoard, legalActions, solve, trace } from '../src/rules.ts';
import type { Board, Level, Trace } from '../src/rules.ts';
import { highestOpenLevel, initialize, openLevel, perform, report, reportForScene, snapshot, state, undo } from '../src/state.ts';
import * as progression from '../src/state.ts';


const allLevels: Level[] = [...tables.levels.rows].sort((a,b)=>tables.chapters.rows.find(ch=>ch.id===a.chapter).order-tables.chapters.rows.find(ch=>ch.id===b.chapter).order || a.order-b.order);
// The original edition is also a fixture for save migration and the authored lesson checks.
const levels=allLevels.filter(l=>/^(0[1-9]|[1-5][0-9]|60)$/.test(l.id));
const chapters = tables.chapters.rows as {id:string; art:string}[];

test('除单件入门外，顺着棋盘把每件器材转一遍不能拿三星；纯转向关必须保留参与供光的正确角度', () => {
  // Each of these introduces one adjustable piece: first reflection, a riveted
  // guide, the splitter, the filter and the gate respectively.
  const singleOpticLessons = new Set(['01','04','16','31','46']);
  for (const level of levels) {
    const start = initialBoard(level);
    const turns = legalActions(level,start).filter(action => action.kind === 'rotate')
      .sort((a,b) => start[a.piece].cell - start[b.piece].cell);
    if (singleOpticLessons.has(level.id)) {
      assert.equal(turns.length,1,level.id);
      assert.equal(level.par,1,level.id);
      continue;
    }
    let sweep = start;
    for (const [index,action] of turns.entries()) {
      sweep = applyAction(level,sweep,action)!;
      if (trace(level,sweep).won) assert.ok(index + 1 > level.par,level.id);
    }
    const path = solve(level,start)!;
    if (!path.every(action => action.kind === 'rotate')) continue;
    const solved = path.reduce((board,action) => applyAction(level,board,action)!,start);
    const active = new Set(trace(level,solved).winningSegments.map(edge => edge.from));
    const preserved = turns.filter(turn => active.has(start[turn.piece].cell)
      && !path.some(action => action.piece === turn.piece)
      && !trace(level,applyAction(level,solved,turn)!).won);
    assert.ok(preserved.length > 0,level.id + ' 至少有一件已对准且决定胜负的可转器件');
    assert.equal(trace(level,sweep).won,false,level.id);
  }
});

test('改版保留旧盘实得的步数、星与解锁，只重置布局已变的动作日志', () => {
  const oldGold = levels.find(level => level.id === '19')!;
  const cross = levels.find(level => level.id === '21')!;
  const unchanged = levels[0];
  const shelf = [oldGold,cross,unchanged];
  const turn = (piece:number) => ({kind:'rotate' as const,piece});
  initialize(shelf,{
    version:1,currentId:'19',
    records:{'19':{best:1,stars:3},'21':{best:5,stars:2}},
    drafts:{'19':{history:[turn(0)]},'21':{history:[turn(1)]},'01':{history:[turn(0)]}}
  });
  assert.deepEqual(state.records['19'],{bestByRevision:{1:1},stars:3});
  assert.deepEqual(state.records['21'],{bestByRevision:{1:5},stars:2});
  assert.equal(highestOpenLevel(),3);
  assert.equal(state.moves,0);
  assert.deepEqual(state.board,initialBoard(oldGold));
  assert.ok(perform(turn(0)));
  const active = snapshot();
  assert.equal(active.boardRevisions?.['19'],2);
  initialize(shelf,active);
  assert.equal(state.moves,1);
  assert.ok(undo());
  assert.deepEqual(state.board,initialBoard(oldGold));
  for (const action of solve(oldGold,state.board)!) assert.ok(perform(action));
  assert.deepEqual(state.records['19'],{bestByRevision:{1:1,2:2},stars:3});
  assert.ok(openLevel(1));
  assert.equal(state.moves,0);
  assert.deepEqual(state.board,initialBoard(cross));
  // Two legal back-and-forths make a one-star run on the revised crossing.
  for (const action of [turn(0),turn(0),turn(0),turn(0),...solve(cross,state.board)!]) assert.ok(perform(action));
  assert.equal(state.moves,6);
  assert.deepEqual(state.records['21'],{bestByRevision:{1:5,2:6},stars:2});
  initialize(shelf,snapshot());
  assert.deepEqual(state.records['21'],{bestByRevision:{1:5,2:6},stars:2});
  assert.ok(openLevel(1,true));
  for (const action of solve(cross,state.board)!) assert.ok(perform(action));
  assert.deepEqual(state.records['21'],{bestByRevision:{1:5,2:2},stars:3});
  assert.ok(openLevel(2));
  assert.equal(state.moves,1);
  assert.ok(state.won);
});

test('旧混版存档在后台重放已完成的新版并线，保留无法归属的历史步数和所有实得航星', () => {
  const gold = levels.find(level => level.id === '19')!;
  const crossing = levels.find(level => level.id === '21')!;
  const turn = (piece:number) => ({kind:'rotate' as const,piece});
  const full = [turn(1),turn(1),...solve(gold,initialBoard(gold))!];
  const records = Object.fromEntries(levels.slice(0,21).map(level =>
    [level.id,{best:level.previousPars?.[0] ?? level.par,stars:3}]));
  records['21'] = {best:4,stars:2};
  const boardRevisions = Object.fromEntries(levels.filter(level => level.previousPars?.length)
    .map(level => [level.id,2]));
  // This build wrote a revision-2 stamp for every revised level, even when the
  // minimum came from a winning revision-1 run. It also kept the latest journal.
  initialize(levels,{
    version:1,currentId:'01',boardRevisions,records,
    drafts:{'19':{history:full},'21':{history:[turn(0)]}}
  });
  assert.deepEqual(state.records['19'],{bestByRevision:{1:1,2:4},stars:3});
  assert.deepEqual(state.records['21'],{unattributedBest:4,bestByRevision:{},stars:2});
  assert.equal(report().albumTiles,21);
  assert.equal(report().totalStars,62);
  assert.equal(highestOpenLevel(),22);
  const save = snapshot();
  // Start directly in the completed current-edition journal, as Continue does.
  initialize(levels,{...save,currentId:'19'});
  assert.ok(state.won);
  assert.equal(state.moves,4);
  assert.equal(state.records['19'].bestByRevision[progression.layoutRevision(gold)],4);
  assert.ok(openLevel(18,true));
  for (const action of solve(gold,state.board)!) assert.ok(perform(action));
  assert.deepEqual(state.records['19'],{bestByRevision:{1:1,2:2},stars:3});
  assert.ok(openLevel(20,true));
  for (const action of solve(crossing,state.board)!) assert.ok(perform(action));
  assert.deepEqual(state.records['21'],{unattributedBest:4,bestByRevision:{2:2},stars:3});
  initialize(levels,snapshot());
  assert.deepEqual(state.records['21'],{unattributedBest:4,bestByRevision:{2:2},stars:3});
  assert.equal(report().totalStars,63);
});

test('每关对应本章独立的一块三列五行画片', () => {
  assert.equal(levels.length,60);
  assert.ok(chapters.length>=4);
  assert.equal(new Set(levels.map(level => level.id)).size, levels.length);
  const panels = tables.panels.rows.filter(p=>levels.some(l=>l.panel===p.id)).map(p=>{
    const ch=tables.chapters.rows.find(ch=>ch.id===p.chapter);
    return {...p,art:ch.art,crop:{x:p.col/ch.cols,y:p.row/ch.rows,width:1/ch.cols,height:1/ch.rows}};
  });
  assert.equal(panels.length,levels.length);
  assert.equal(new Set(panels.map(p => p.id)).size,levels.length);
  assert.equal(new Set(panels.map(p => [p.chapter,p.col,p.row].join(':'))).size,levels.length);
  const chapterIds = new Set(chapters.map(ch => ch.id));
  assert.equal(chapterIds.size,chapters.length);
  const layouts = new Set<string>();
  for (const level of levels) {
    assert.ok([5,6,7].includes(level.size));
    assert.ok(level.sources.length>=1 && level.sources.length<=3);
    assert.ok(level.targets.length>=1 && level.targets.length<=4);
    for (const light of [...level.sources,...level.targets]) {
      assert.ok(Number.isInteger(light.color) && light.color>=1 && light.color<=7);
    }
    assert.ok(level.sources.every(l=>Number.isInteger(l.dir) && l.dir>=0 && l.dir<4));
    const {size,sources,targets,mirrors,sockets:mirrorSockets,prismSockets,walls,stones,rails,filters,portals}=level;
    layouts.add(JSON.stringify([size,sources,targets,mirrors,mirrorSockets,prismSockets??[],walls,stones??[],rails??[],filters??[],portals??[]]));
    const panel = panels.find(p => p.id === level.panel);
    assert.ok(panel);
    assert.ok(chapterIds.has(level.chapter));
    assert.equal(panel.chapter,level.chapter);
    assert.equal(panel.level,level.id);
    assert.equal(panel.col, (level.order-1) % 3);
    assert.equal(panel.row, Math.floor((level.order-1)/3));
    assert.deepEqual(panel.crop,{x:panel.col/3,y:panel.row/5,width:1/3,height:1/5});
    assert.ok(panel.crop.y + panel.crop.height <= 1);
    assert.ok(tables.strings.rows.some(s => s.id === level.tutorial && s.zh && s.en));
    const gates = level.portals ?? [];
    assert.ok(gates.length <= 2 && gates.every(pair => pair.length === 2), level.id);
    const gateCells = gates.flat();
    const cells = [...level.sources,...level.targets,...level.mirrors.filter(m => m.cell >= 0)].map(x => x.cell)
      .concat(level.walls,level.stones ?? [],(level.filters ?? []).map(filter => filter.cell), gateCells);
    assert.equal(new Set(cells).size,cells.length);
    const sockets=level.sockets.concat(level.prismSockets ?? []);
    assert.equal(new Set(sockets).size,sockets.length,level.id);
    assert.ok(gateCells.every(cell => !sockets.includes(cell)), level.id);
    assert.ok(cells.concat(sockets).every(cell => Number.isInteger(cell) && cell >= 0 && cell < level.size ** 2));
    for (const filter of level.filters ?? []) {
      assert.ok(Number.isInteger(filter.color) && filter.color >= 1 && filter.color <= 7);
      assert.ok(!sockets.includes(filter.cell));
    }
    for (const [a,b] of level.rails ?? []) {
      assert.ok([a,b].every(cell => Number.isInteger(cell) && cell >= 0 && cell < level.size ** 2));
      const gap = Math.abs(a%level.size-b%level.size)+Math.abs(Math.floor(a/level.size)-Math.floor(b/level.size));
      assert.equal(gap,1,level.id);
    }
  }
  assert.equal(layouts.size,60);
  const harbor=levels.filter(l=>l.chapter==='harbor');
  assert.deepEqual(harbor.map(l=>l.order),Array.from({length:15},(_,i)=>i+1));
  const area=panels.filter(p=>p.chapter==='harbor').reduce((sum,p)=>sum+p.crop.width*p.crop.height,0);
  assert.ok(Math.abs(area-1)<1e-12);
  assert.equal(harbor.find(l=>l.stones?.length)?.order,6);
  assert.equal(harbor.find(l=>l.mirrors.some(m=>m.fixed))?.order,4);
  assert.ok(harbor[14].par>=4 && harbor[14].par<=6);
  const dock = levels.filter(level => level.chapter === 'dock');
  assert.deepEqual(dock.map(level => level.order), Array.from({length: 15}, (_, i) => i + 1));
  const sail = panels.filter(panel => panel.chapter === 'dock');
  assert.equal(sail.length, 15);
  assert.ok(sail.every(panel => panel.art === 'plate-sail'));
  assert.ok(Math.abs(sail.reduce((sum, panel) => sum + panel.crop.width * panel.crop.height, 0) - 1) < 1e-12);
  assert.ok(dock[14].par >= 5 && dock[14].par <= 7);
  const garden = levels.filter(level => level.chapter === 'garden');
  assert.deepEqual(garden.map(level => level.order), Array.from({length: 15}, (_, i) => i + 1));
  const bloom = panels.filter(panel => panel.chapter === 'garden');
  assert.equal(bloom.length, 15);
  assert.ok(bloom.every(panel => panel.art === 'plate-bloom'));
  assert.ok(Math.abs(bloom.reduce((area, p) => area + p.crop.width * p.crop.height, 0) - 1) < 1e-12);
  assert.ok(garden.every(level => level.filters?.length && level.tutorialZh && level.tutorialEn));
  assert.ok(garden[14].par >= 6 && garden[14].par <= 8);
  const crossing = levels.slice(45,60);
  assert.deepEqual(crossing.map(level => [level.chapter,level.order]),
    Array.from({length:15}, (_, i) => ['station',i+1]));
  const panes = panels.filter(panel => crossing.some(level => panel.id === level.panel));
  assert.equal(panes.length, 15);
  assert.ok(panes.every(panel => panel.art === 'plate-return'));
  assert.ok(crossing.every(level => level.portals?.length && level.tutorialZh && level.tutorialEn));
  assert.ok(Math.abs(panes.reduce((sum,p)=>sum+p.crop.width*p.crop.height,0)-1)<1e-12);
  assert.ok(crossing[14].par>=7 && crossing[14].par<=10);
  assert.equal(crossing[14].targets.length,4);
});

test('旧档逐段续开第十六、二十三、三十一、四十六及五十四关，完篇后可补星', () => {
  const oldLevels=levels.slice(0,15),current=levels.slice(0,22);
  initialize(oldLevels);
  oldLevels.forEach((level,i)=>{
    assert.ok(openLevel(i));
    for (const action of solve(level,state.board)!) assert.ok(perform(action));
  });
  initialize(current,JSON.parse(JSON.stringify(snapshot())));
  assert.equal(highestOpenLevel(),16);
  assert.equal(report().albumTiles,15);
  assert.equal(reportForScene('result',chapters).outcome,'playing');
  assert.ok(progression.chapterFinished('harbor',15));
  assert.equal(progression.campaignFinished(),false);
  for(let i=15; i<22; i++) {
    assert.ok(openLevel(i));
    const path=solve(current[i],state.board)!;
    for(const action of path) assert.ok(perform(action));
    assert.equal(reportForScene('result',chapters).outcome,'playing');
  }
  initialize(current,JSON.parse(JSON.stringify(snapshot())));
  assert.equal(report().albumTiles,22);
  assert.equal(report().totalStars,66);
  assert.ok(progression.campaignFinished());
  assert.equal(progression.chapterFinished('dock',15),false);
  assert.equal(report().activeForks,2);
  const oldSave = JSON.parse(JSON.stringify(snapshot()));
  const full = levels.slice(0,30);
  initialize(full, oldSave);
  assert.deepEqual(snapshot().records, oldSave.records);
  assert.equal(report().albumTiles, 22);
  assert.equal(highestOpenLevel(), 23);
  assert.equal(reportForScene('result',chapters).outcome, 'playing');
  assert.ok(state.won);
  for (let i = 22; i < 30; i++) {
    assert.ok(openLevel(i));
    for (const action of solve(full[i], state.board)!) assert.ok(perform(action));
    assert.equal(progression.chapterFinished('dock',15), i === 29);
  }
  initialize(full, JSON.parse(JSON.stringify(snapshot())));
  assert.ok(progression.campaignFinished());
  assert.ok(progression.chapterFinished('harbor', 15));
  assert.ok(progression.chapterFinished('dock', 15));
  assert.equal(report().albumTiles, 30);
  assert.equal(report().totalStars, 90);
  assert.equal(reportForScene('result',chapters).outcome, 'playing');
  const restored = snapshot();
  const threeChapters = levels.slice(0,45);
  initialize(threeChapters, restored);
  assert.equal(highestOpenLevel(), 31);
  assert.deepEqual(snapshot().records, restored.records);
  assert.deepEqual(snapshot().drafts, restored.drafts);
  assert.equal(report().albumTiles, 30);
  assert.equal(reportForScene('result',chapters).outcome, 'playing');
  for (let i = 30; i < threeChapters.length; i++) {
    assert.ok(openLevel(i));
    for (const action of solve(threeChapters[i], state.board)!) assert.ok(perform(action));
    assert.equal(progression.chapterFinished('garden', 15), i === 44);
  }
  initialize(threeChapters, JSON.parse(JSON.stringify(snapshot())));
  assert.ok(progression.campaignFinished());
  assert.equal(report().albumTiles, 45);
  assert.equal(report().totalStars, 135);
  assert.equal(reportForScene('result',chapters).outcome, 'playing');
  const glasshouseSave = snapshot();
  const acrossTheGates = levels.slice(0,53);
  initialize(acrossTheGates, glasshouseSave);
  assert.equal(highestOpenLevel(), 46);
  assert.equal(report().albumTiles, 45);
  assert.equal(reportForScene('result',chapters).outcome, 'playing');
  assert.deepEqual(snapshot().records, glasshouseSave.records);
  assert.deepEqual(snapshot().drafts, glasshouseSave.drafts);
  for (let i = 45; i < acrossTheGates.length; i++) {
    assert.ok(openLevel(i));
    for (const action of solve(acrossTheGates[i], state.board)!) assert.ok(perform(action));
    assert.equal(progression.chapterFinished('station', 15), false);
  }
  initialize(acrossTheGates, JSON.parse(JSON.stringify(snapshot())));
  assert.ok(progression.campaignFinished());
  assert.equal(progression.chapterFinished('station',15), false);
  assert.equal(report().albumTiles, 53);
  assert.equal(report().totalStars, 159);
  assert.equal(reportForScene('result',chapters).outcome, 'playing');
  const gatesSave=JSON.parse(JSON.stringify(snapshot()));

  // Also migrate an active replay. Its prior completion keeps level 54 open,
  // while the saved move and its undo history survive the version expansion.
  assert.ok(openLevel(52,true));
  const oldFinal=acrossTheGates[52];
  assert.ok(perform(solve(oldFinal,state.board)![0]));
  assert.equal(state.won,false);
  const inProgress=JSON.parse(JSON.stringify(snapshot())),oldBoard=structuredClone(state.board);
  initialize(levels,inProgress);
  assert.equal(highestOpenLevel(),54);
  assert.deepEqual(state.board,oldBoard);
  assert.deepEqual(state.trace,trace(oldFinal,oldBoard));
  assert.ok(undo());
  assert.deepEqual(state.board,initialBoard(oldFinal));
  assert.deepEqual(snapshot().records,gatesSave.records);

  initialize(levels,gatesSave);
  assert.equal(highestOpenLevel(),54);
  assert.equal(state.current,52);
  assert.ok(state.won);
  assert.equal(reportForScene('result',chapters).outcome,'playing');
  assert.equal(progression.campaignFinished(),false);
  assert.deepEqual(snapshot().records,gatesSave.records);
  assert.deepEqual(snapshot().drafts,gatesSave.drafts);
  for(let i=53;i<59;i++) {
    assert.ok(openLevel(i));
    for(const action of solve(levels[i],state.board)!) assert.ok(perform(action));
    assert.equal(reportForScene('result',chapters).outcome,'playing');
    assert.equal(progression.chapterFinished('station',15),false);
  }

  // Make one reversible two-action detour on the last plate, then improve it after the finale.
  assert.ok(openLevel(59));
  const last=levels[59], start=initialBoard(last), shortest=solve(last,start)!;
  const trial=legalActions(last,start).find(a=>{
    const moved=applyAction(last,start,a)!;
    return !trace(last,moved).won && legalActions(last,moved).some(b=>boardKey(applyAction(last,moved,b)!)===boardKey(start));
  });
  assert.ok(trial);
  assert.ok(perform(trial));
  const back=legalActions(last,state.board).find(a=>boardKey(applyAction(last,state.board,a)!)===boardKey(start));
  assert.ok(back);
  assert.ok(perform(back));
  for(const a of shortest) assert.ok(perform(a));
  assert.equal(reportForScene('result',chapters).outcome,'playing');
  assert.ok(progression.campaignFinished());
  assert.ok(levels.every(l=>progression.chapterFinished(l.chapter,15)));
  assert.equal(report().albumTiles,60);
  assert.equal(report().totalStars,179);
  assert.deepEqual(state.records[last.id],{bestByRevision:{1:last.par+2},stars:2});
  initialize(levels,JSON.parse(JSON.stringify(snapshot())));
  assert.equal(reportForScene('result',chapters).outcome,'playing');
  assert.ok(openLevel(59,true));
  for(const a of shortest) assert.ok(perform(a));
  assert.equal(report().totalStars,180);
  assert.deepEqual(state.records[last.id],{bestByRevision:{1:last.par},stars:3});
  assert.ok(openLevel(59,true));
  for(const a of [trial,back,...shortest]) assert.ok(perform(a));
  assert.deepEqual(state.records[last.id],{bestByRevision:{1:last.par},stars:3});
  assert.equal(report().albumTiles,60);
  assert.equal(report().totalStars,180);
});

test('旧版三片存档移入六十关画册：完整保留结算、成绩和当前关，第四关可立即进入', () => {
  const oldLevels=levels.slice(0,3);
  initialize(oldLevels);
  oldLevels.forEach((level,i)=>{
    assert.ok(openLevel(i));
    for(const action of solve(level,state.board)!) assert.ok(perform(action));
  });
  const old=JSON.parse(JSON.stringify(snapshot()));
  initialize(levels,old);
  assert.equal(highestOpenLevel(),4);
  assert.equal(report().albumTiles,3);
  assert.equal(report().totalStars,9);
  assert.equal(progression.chapterFinished('harbor',15),false);
  assert.equal(progression.campaignFinished(),false);
  assert.equal(report().levelSolved,1);
  assert.equal(reportForScene('result',chapters).outcome,'playing');
  assert.equal(report().canUndo,0); // The restored winning move is locked during development.
  assert.ok(state.won);
  assert.equal(state.current,2);
  assert.ok(openLevel(3));
  assert.equal(report().moves,0);
  assert.equal(report().firstStoneCell,-1);
});

test('章画需十五片全部归档，关段须全部有记录且至少一关', () => {
  assert.equal(typeof progression.campaignFinished,'function');
  initialize([]);
  assert.equal(progression.campaignFinished(),false);
  assert.equal(progression.chapterFinished('harbor',15),false);
  const harbor=levels.filter(l=>l.chapter==='harbor');
  initialize(harbor);
  for (let i=0;i<15;i++) {
    assert.ok(openLevel(i));
    const path=solve(harbor[i],state.board);
    assert.ok(path);
    for(const action of path) assert.ok(perform(action));
    assert.equal(progression.chapterFinished('harbor',15),i===14);
    assert.equal(progression.campaignFinished(),i===14);
    assert.equal(reportForScene('result',chapters).outcome,'playing');
    assert.equal(report().levelSolved,1);
  }
  assert.equal(progression.chapterFinished('dock',15),false);
});

test('第六关沿槽让出金光，载入胜局可以撤销到石块遮光的一步之前', () => {
  const level=levels.find(l=>l.chapter==='harbor' && l.order===6);
  assert.ok(level);
  initialize([level]);
  const first=report().firstStoneCell, path=solve(level,state.board);
  assert.ok(path);
  assert.equal(path.length,1);
  assert.equal(path[0].kind,'push');
  assert.ok(perform(path[0]));
  assert.notEqual(report().firstStoneCell,first);
  assert.ok(state.won);
  initialize([level],JSON.parse(JSON.stringify(snapshot())));
  assert.ok(undo());
  assert.equal(report().firstStoneCell,first);
  assert.equal(report().moves,0);
  assert.deepEqual(state.board,initialBoard(level));
  assert.equal(state.won,false);
});

interface Proof {
  minimum:number;
  examined:number;
  reachable:number;
  toGoal:Map<string,number>;
}
const proofs=new Map<string,Proof>();

/** Exhaust the arrangement graph independently of the production solver's first-goal exit. */
function verifyBounds(level:Level):Proof {
  const cached=proofs.get(level.id);
  if(cached) return cached;
  const start=initialBoard(level);
  const boards:{board:Board; depth:number; key:string}[]=[{board:start,depth:0,key:boardKey(start)}];
  const predecessors=new Map<string,Set<string>>([[boards[0].key,new Set()]]);
  const winningKeys:string[]=[];
  let minimum=Infinity,examined=0;
  for(let i=0;i<boards.length;i++) {
    const {board,depth,key}=boards[i];
    if(trace(level,board).won) {
      winningKeys.push(key);
      if(minimum===Infinity) {minimum=depth;examined=i+1;}
    }
    for(const action of legalActions(level,board)) {
      const next=applyAction(level,board,action);
      assert.ok(next);
      const nextKey=boardKey(next);
      let parents=predecessors.get(nextKey);
      if(!parents) {
        parents=new Set();
        predecessors.set(nextKey,parents);
        assert.ok(predecessors.size<=values.searchLimit,level.id);
        boards.push({board:next,depth:depth+1,key:nextKey});
      }
      parents.add(key);
    }
  }
  // Distance to the closest solution for every legal mid-board, including after mistakes.
  const queue=[...winningKeys],toGoal=new Map(winningKeys.map(key=>[key,0]));
  for(let i=0;i<queue.length;i++) {
    const child=queue[i],nextDistance=toGoal.get(child)!+1;
    for(const parent of predecessors.get(child)!) {
      if(toGoal.has(parent)) continue;
      toGoal.set(parent,nextDistance);
      queue.push(parent);
    }
  }
  assert.equal(toGoal.size,predecessors.size,'不可恢复的中盘 '+level.id);
  assert.equal(toGoal.get(boards[0].key),minimum);
  const proof={minimum,examined,reachable:predecessors.size,toGoal};
  proofs.set(level.id,proof);
  return proof;
}

function checkWinningLight(level:Level,board:Board,light:Trace) {
  const masks=(values:number[])=>values.reduce((merged,mask)=>merged|mask,0);
  const keys=light.segments.map(e=>[e.kind ?? 'edge',e.from,e.dir].join('/'));
  assert.equal(new Set(keys).size,light.segments.length,'重复传播边 '+level.id);
  assert.equal(new Set(light.winningSegments).size,light.winningSegments.length,'重复回流边 '+level.id);
  assert.ok(light.winningSegments.length>0);
  for(const edge of light.segments) {
    assert.equal(masks(edge.components),edge.color);
    assert.ok(edge.color>0 && edge.color<=7);
    assert.equal(edge.components.length,level.sources.length);
    if(edge.kind==='portal') {
      const pair=level.portals![edge.portalIndex!];
      assert.ok(pair.includes(edge.from) && pair.includes(edge.to) && edge.from!==edge.to);
    } else {
      const x=edge.from%level.size+[0,1,0,-1][edge.dir];
      const y=Math.floor(edge.from/level.size)+[-1,0,1,0][edge.dir];
      const next=x<0 || y<0 || x>=level.size || y>=level.size ? -1 : y*level.size+x;
      assert.equal(edge.to,next);
    }
  }
  for (const edge of light.winningSegments) {
    assert.ok(light.segments.includes(edge));
    assert.ok(edge.returnDepth!>=0 && edge.returnDepth!<light.winningSegments.length);
    assert.equal(masks(edge.returnComponents!),edge.returnColor);
    edge.returnComponents!.forEach((mask,lamp)=>assert.equal(mask&edge.components[lamp],mask));
  }
  for(const target of level.targets) {
    const incoming=light.winningSegments.filter(s=>s.kind!=='portal' && s.to===target.cell);
    assert.equal(masks(incoming.map(s=>s.returnColor!)),target.color);
    assert.ok(incoming.every(s=>s.returnDepth===0));
  }
  // Optical colors, phase and convergence must not depend on which lantern the
  // simulator enumerates first, even when the painted layout includes a loop.
  if(level.sources.length>1) {
    const other=trace({...level,sources:[...level.sources].reverse()},board);
    const key=(e:Trace['segments'][number])=>[e.kind ?? 'edge',e.from,e.dir].join('/');
    const edges=new Map(other.segments.map(e=>[key(e),e]));
    assert.equal(edges.size,light.segments.length);
    assert.deepEqual(other.received,light.received);
    for(const edge of light.segments) {
      const reversed=edges.get(key(edge))!;
      assert.deepEqual([...reversed.components].reverse(),edge.components);
      assert.deepEqual(reversed.returnComponents && [...reversed.returnComponents].reverse(),edge.returnComponents);
      assert.deepEqual([reversed.color,reversed.returnColor,reversed.sourceDepth,reversed.returnDepth],
        [edge.color,edge.returnColor,edge.sourceDepth,edge.returnDepth]);
    }
  }
}

for (const level of allLevels) {
  test('最短解证书 ' + level.id + ' ' + level.zh,t=>{
    const {minimum,examined,reachable}=verifyBounds(level);
    assert.equal(minimum,level.par);
    let board=initialBoard(level);
    assert.equal(trace(level,board).won,false);
    const path=solve(level,board);
    assert.ok(path);
    assert.equal(path.length,minimum);
    for(const action of path) {
      assert.equal(trace(level,board).won,false);
      const next=applyAction(level,board,action);
      assert.ok(next);
      board=next;
    }
    const final=trace(level,board);
    assert.ok(final.won);
    checkWinningLight(level,board,final);
    if(level===levels[0]) {
      assert.equal(level.mirrors[path[0].piece].cell,17);
      assert.deepEqual(path,[{kind:'rotate',piece:0}]);
    }
    t.diagnostic('certificate '+JSON.stringify({id:level.id,minimum,examined,reachable,path}));
  });
}

function runCampaign(seed:number, exploratory:boolean) {
  const levels=allLevels;
  let random=seed,actions=0,previousStars=0;
  const sample=(count:number)=>{
    random=(Math.imul(random,1664525)+1013904223)>>>0;
    return Math.floor(random/4294967296*count);
  };
  initialize(levels);
  const chapterStars:Record<string,number>={};
  for(let i=0;i<levels.length;i++) {
    const level=levels[i];
    assert.ok(openLevel(i));
    const trials=exploratory?sample(3):0;
    for(let n=0;n<trials && !state.won;n++) {
      const choices=legalActions(level,state.board);
      assert.ok(perform(choices[sample(choices.length)]));
      actions++;
    }
    // Seeds also vary equally short opening choices. Then the real game solver
    // finishes the exact position left by the trials, through the player's action entry point.
    if(!state.won) {
      const distances=verifyBounds(level).toGoal;
      const remaining=distances.get(boardKey(state.board))!;
      const choices=legalActions(level,state.board).filter(a=>{
        const next=applyAction(level,state.board,a)!;
        return distances.get(boardKey(next))===remaining-1;
      });
      assert.ok(choices.length,level.id);
      assert.ok(perform(choices[sample(choices.length)]));
      actions++;
    }
    const route=solve(level,state.board);
    assert.ok(route);
    for(const a of route) {assert.ok(perform(a));actions++;}
    assert.ok(state.won);
    if(!exploratory) assert.equal(state.moves,level.par);
    const status=reportForScene('result',chapters);
    assert.equal(status.outcome,'playing');
    assert.equal(status.albumTiles,i+1);
    assert.ok(Number(status.totalStars)>=previousStars);
    previousStars=Number(status.totalStars);
    if(levels[i+1]?.chapter!==level.chapter) {
      const records=levels.filter(l=>l.chapter===level.chapter).map(l=>state.records[l.id]);
      assert.equal(records.filter(Boolean).length,records.length);
      const sum=records.reduce((v,rec)=>v+rec.stars,0);
      assert.ok(sum>=records.length && sum<=records.length*3);
      assert.ok(progression.chapterFinished(level.chapter,records.length));
      chapterStars[level.chapter]=sum;
    }
  }
  const status=reportForScene('end',chapters);
  assert.ok(progression.campaignFinished());
  assert.equal(status.outcome,'won');
  assert.equal(status.albumTiles,levels.length);
  const stars=Number(status.totalStars);
  assert.equal(chapters.reduce((sum,ch)=>sum+chapterStars[ch.id],0),stars);
  assert.ok(stars>=levels.length*2 && stars<=levels.length*3);
  if(!exploratory) assert.equal(stars,levels.length*3);
  const seconds=levels.length*(8+2.2)+actions*4;
  if(exploratory) assert.ok(seconds>=18*levels.length && seconds<=55*levels.length);
  return {won:status.outcome==='won',actions,tiles:Number(status.albumTiles),stars,chapterStars,seconds};
}

test('十二组完整六十关：最短与试错均抵达晨船，记录四章星数和折算用时',t=>{
  const runs=[];
  for(let seed=1;seed<=12;seed++) {
    const optimal=runCampaign(seed,false),trial=runCampaign(seed,true);
    runs.push({seed,optimal,trial});
    t.diagnostic('balanceRun '+JSON.stringify({seed,optimal,trial}));
  }
  const minutes=runs.map(r=>r.trial.seconds/60).sort((a,b)=>a-b);
  const middle=minutes.length/2;
  const optimalWins=runs.filter(r=>r.optimal.won).length;
  const trialWins=runs.filter(r=>r.trial.won).length;
  const winRate=trialWins/runs.length;
  assert.equal(optimalWins,12);
  assert.equal(trialWins,12);
  assert.equal(winRate,1);
  const round=(value:number)=>Number(value.toFixed(2));
  t.diagnostic('balance '+JSON.stringify({
    runs:runs.length, levels:allLevels.length, winRate, optimalWins, trialWins,
    modeledMinutes:{min:round(minutes[0]),median:round((minutes[middle-1]+minutes[middle])/2),max:round(minutes.at(-1)!)},
    trialActions:{min:Math.min(...runs.map(r=>r.trial.actions)),max:Math.max(...runs.map(r=>r.trial.actions))},
    trialStars:{min:Math.min(...runs.map(r=>r.trial.stars)),max:Math.max(...runs.map(r=>r.trial.stars))}
  }));
});
