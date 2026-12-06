import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, boardKey, initialBoard, legalActions, solve, trace } from '../src/rules.ts';
import type { Action, Level } from '../src/rules.ts';
import { initialize, openLevel, perform, report, restart, snapshot, state, undo } from '../src/state.ts';

const quay: Level = {
  id:'quay',chapter:'harbor',order:6,zh:'石槽',en:'Track',size:5,
  sources:[{cell:10,dir:1,color:3}],targets:[{cell:14,color:3}],mirrors:[],
  sockets:[],walls:[],stones:[12],rails:[[12,7],[7,8]],par:1,panel:'quay-panel',tutorial:'push'
};
const push = (piece: number,to: number): Action => ({kind:'push',piece,to});

test('盐石在格内截光，沿一段相邻石槽推开恰好一步，选择的轨道也可逆行', () => {
  const initial=initialBoard(quay);
  assert.deepEqual(initial,[{cell:12,kind:'stone',slash:false,portable:false}]);
  const light=trace(quay,initial);
  assert.equal(light.won,false);
  assert.deepEqual(light.segments.map(edge=>edge.to),[11,12]);
  assert.deepEqual(legalActions(quay,initial),[push(0,7)]);
  assert.deepEqual(solve(quay,initial),[push(0,7)]);
  const moved=applyAction(quay,initial,push(0,7))!;
  assert.notEqual(boardKey(moved),boardKey(initial));
  assert.ok(trace(quay,moved).won);
  assert.deepEqual(legalActions(quay,moved),[push(0,12),push(0,8)]);
  assert.deepEqual(applyAction(quay,moved,push(0,12)),initial);
  assert.equal(applyAction(quay,initial,push(0,8)),null);
  assert.equal(applyAction(quay,initial,{kind:'rotate',piece:0}),null);
  assert.equal(applyAction(quay,initial,{kind:'move',piece:0,to:-1}),null);
});

test('石槽目的地必须空，不能连推、跨边绕行、斜推或跳格', () => {
  const blocked: Level={...quay,stones:[12,7],walls:[17],
    mirrors:[{cell:11,slash:true,portable:false}],
    rails:[[7,12],[12,17],[12,11],[12,6],[12,2],[12,14],[12,10],[12,99]]};
  const board=initialBoard(blocked);
  assert.deepEqual(legalActions(blocked,board).filter(a=>a.kind==='push'),[]);
  for(const cell of [7,17,11,6,2,14,10,99,-1]) assert.equal(applyAction(blocked,board,push(1,cell)),null);
  const wrap: Level={...quay,stones:[4],rails:[[4,5],[4,-1]]};
  assert.deepEqual(legalActions(wrap,initialBoard(wrap)),[]);
  assert.equal(applyAction(wrap,initialBoard(wrap),push(0,5)),null);
});

test('铆死的银镜按原有斜面折光，拒绝旋转和移位', () => {
  const level:Level={...quay,stones:[],rails:[],sockets:[7],targets:[{cell:2,color:3}],
    mirrors:[{cell:12,slash:true,portable:false,fixed:true}]};
  const board=initialBoard(level);
  assert.ok(trace(level,board).won);
  assert.deepEqual(legalActions(level,board),[]);
  assert.equal(applyAction(level,board,{kind:'rotate',piece:0}),null);
  assert.equal(applyAction(level,board,{kind:'move',piece:0,to:7}),null);
});

test('每关草稿恢复盐石位置、镜面和撤销栈，重试不动已得画片', () => {
  const next:Level={...quay,id:'turning',panel:'second-panel',order:7,par:2,
    targets:[{cell:3,color:3}],mirrors:[{cell:13,slash:false,portable:false}]};
  const chapter=[quay,next];
  initialize(chapter);
  assert.equal(report().firstStoneCell,12);
  assert.ok(perform(push(0,7)));
  assert.equal(state.won,true);
  assert.ok(openLevel(1));
  assert.ok(perform(push(1,7)));
  assert.equal(state.won,false);
  const halfBoard=structuredClone(state.board),half=structuredClone(state.trace);
  assert.ok(openLevel(0,true));
  initialize(chapter,JSON.parse(JSON.stringify(snapshot())));
  assert.ok(openLevel(1));
  assert.deepEqual(state.board,halfBoard);
  assert.deepEqual(state.trace,half);
  assert.equal(report().firstStoneCell,7);
  assert.equal(report().forwardSlashMirrors,0);
  assert.equal(state.moves,1);
  assert.ok(undo());
  assert.deepEqual(state.board,initialBoard(next));
  assert.equal(state.moves,0);
  assert.equal(report().firstStoneCell,12);
  assert.ok(perform(push(1,7)));
  assert.ok(perform({kind:'rotate',piece:0}));
  assert.equal(report().albumTiles,2);
  restart();
  assert.equal(report().albumTiles,2);
  assert.deepEqual(state.board,initialBoard(next));
});
