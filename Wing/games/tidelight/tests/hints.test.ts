import {campaign as tables} from './studio-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as session from '../src/state.ts';
import { applyAction, boardKey, initialBoard, legalActions, solve, trace } from '../src/rules.ts';
import type { Level } from '../src/rules.ts';


const levels:Level[]=tables.levels.rows;
const {initialize,perform,undo,restart,openLevel,snapshot,state}=session;
const rotate=(piece:number)=>({kind:'rotate' as const,piece});
const invitation=()=>{
  assert.equal(typeof session.beginHint,'function');
  const token=session.beginHint();
  assert.ok(token!==null);
  return token;
};

test('领奖前不可见，成功只高亮当前最短路一步；玩家亲手走后剩余距离恰少一', () => {
  initialize([levels[1]]);
  assert.ok(perform(rotate(0)));
  const before=snapshot(),board=state.board,light=state.trace,distance=solve(levels[1],board)!.length;
  const token=invitation();
  assert.equal(session.report().hintCell,-1);
  assert.equal(state.hintAction,null);
  assert.ok(session.grantHint(token));
  assert.equal(session.grantHint(token),false);
  assert.equal(session.cancelHint(token),false);
  assert.deepEqual(state.hintAction,rotate(1));
  assert.equal(session.report().hintCell,7);
  assert.equal(session.beginHint(),null);
  assert.deepEqual(snapshot(),before);
  assert.equal(state.board,board);
  assert.equal(state.trace,light);
  assert.equal(perform(rotate(999)),false);
  assert.equal(state.hintCell,7);
  assert.ok(perform(state.hintAction!));
  assert.equal(solve(levels[1],state.board)!.length,distance-1);
  assert.equal(state.hintAction,null);
  assert.equal(state.hintCell,-1);
  assert.equal(session.beginHint(),null);
});

test('取消、重复取消、旧邀请回调与新邀请互不干扰', () => {
  initialize([levels[0]]);
  const before=snapshot(),skipped=invitation();
  assert.ok(session.cancelHint(skipped));
  assert.equal(session.cancelHint(skipped),false);
  assert.equal(session.grantHint(skipped),false);
  assert.equal(state.hintCell,-1);
  const replaced=invitation(),fresh=invitation();
  assert.notEqual(replaced,fresh);
  assert.equal(session.cancelHint(replaced),false);
  assert.equal(session.grantHint(replaced),false);
  assert.ok(session.grantHint(fresh));
  assert.deepEqual(snapshot(),before);
});

test('盘面变动后，即使撤销或转两次回到同一棋形，旧回调也不能发奖', () => {
  initialize([levels[1]]);
  const old=invitation(),original=structuredClone(state.board);
  assert.ok(perform(rotate(0)));
  assert.ok(undo());
  assert.deepEqual(state.board,original);
  assert.equal(session.grantHint(old),false);
  const oldAgain=invitation();
  assert.ok(perform(rotate(1)));
  assert.ok(perform(rotate(1)));
  assert.deepEqual(state.board,original);
  assert.equal(session.grantHint(oldAgain),false);
  const beforeUndo=invitation();
  assert.ok(undo());
  assert.equal(session.grantHint(beforeUndo),false);
  assert.equal(state.hintCell,-1);
});

test('重来、重开同一关、退出、换关与读档均使邀请失效；从不保存奖励或邀请', () => {
  initialize(levels);
  assert.ok(perform(rotate(0)));
  assert.ok(openLevel(1));
  for(const leave of [restart,()=>openLevel(1),()=>openLevel(1,true),()=>session.invalidateHint(),
    ()=>initialize(levels,snapshot()),()=>openLevel(0,true)]) {
    const token=invitation();
    leave();
    assert.equal(session.grantHint(token),false);
    assert.equal(session.report().hintCell,-1);
    assert.equal(state.hintAction,null);
  }
  const token=invitation();
  assert.ok(session.grantHint(token));
  const saved=snapshot();
  initialize(levels,saved);
  assert.equal(state.hintAction,null);
  assert.equal(state.hintCell,-1);
  assert.equal(session.grantHint(token),false);
});

test('摆放银镜、装入棱镜与推石都标出可执行落点，观看本身零步零星', () => {
  for(const [levelIndex,kind] of [[2,'move'],[17,'move'],[5,'push']] as const) {
    const level=levels[levelIndex];
    initialize([level]);
    const shortest=solve(level,state.board)!;
    assert.equal(shortest[0].kind,kind);
    const token=invitation();
    assert.ok(session.grantHint(token));
    assert.deepEqual(state.hintAction,shortest[0]);
    assert.equal(state.hintCell,shortest[0].to);
    assert.equal(session.report().moves,0);
    assert.equal(session.report().totalStars,0);
    assert.ok(perform(state.hintAction!));
    assert.equal(solve(level,state.board)!.length,shortest.length-1);
  }
});

test('没有可玩的关卡或当前棋形无解时不发邀请', () => {
  initialize([]);
  assert.equal(session.beginHint(),null);
  initialize([{...levels[0],walls:[16]}]);
  assert.equal(session.beginHint(),null);
  assert.equal(session.report().hintCell,-1);
});

test('开帆混色关的偏航中盘：奖励指向从该盘面出发的最短下一手', () => {
  const level=levels.find(l=>l.id==='30')!;
  // Derive distances backwards from all winning layouts, independently of solve().
  const boards=[initialBoard(level)];
  const seen=new Set([boardKey(boards[0])]);
  const parents=new Map<string,string[]>();
  const goals:string[]=[];
  for(const board of boards) {
    const key=boardKey(board);
    if(trace(level,board).won) goals.push(key);
    for(const action of legalActions(level,board)) {
      const next=applyAction(level,board,action)!;
      const nextKey=boardKey(next);
      if(!parents.has(nextKey)) parents.set(nextKey,[]);
      parents.get(nextKey)!.push(key);
      if(!seen.has(nextKey)) {seen.add(nextKey);boards.push(next);}
    }
  }
  const distance=new Map(goals.map(k=>[k,0]));
  for(const key of goals) for(const parent of parents.get(key) ?? []) {
    if(distance.has(parent)) continue;
    distance.set(parent,distance.get(key)!+1);
    goals.push(parent);
  }
  assert.equal(distance.get(boardKey(boards[0])),level.par);
  initialize([level]);
  // Put the portable mirror back in the tray before asking for help.
  const portable=state.board.findIndex(p=>p.portable && p.cell>=0);
  assert.ok(perform({kind:'move',piece:portable,to:-1}));
  while(!state.won) {
    const remaining=distance.get(boardKey(state.board))!;
    assert.ok(remaining>0);
    const before=snapshot();
    assert.ok(session.grantHint(invitation()));
    assert.deepEqual(snapshot(),before);
    assert.ok(perform(state.hintAction!));
    assert.equal(distance.get(boardKey(state.board)),remaining-1);
  }
  assert.equal(state.trace.mixedReceivers,2);
});
