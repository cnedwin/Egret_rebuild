import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, initialBoard, legalActions, trace } from '../src/rules.ts';
import type { Level } from '../src/rules.ts';
import { loadLevels } from '../src/data.ts';
import { initialize, perform, report, state, undo } from '../src/state.ts';

const quay:Level={id:'pair',zh:'贝门',en:'Shell gates',size:7,order:1,chapter:'station',par:1,
  panel:'gate',tutorial:'portal',sources:[{cell:14,dir:1,color:7}],targets:[{cell:39,color:7}],
  walls:[],mirrors:[],sockets:[],portals:[[16,37]]};

test('贝门两端都接受四向入光，每个跃迁保向保色，出门先走相邻一格',()=>{
  const steps=[-7,1,7,-1];
  for(const [entry,exit] of [[16,32],[32,16]]) for(let dir=0;dir<4;dir++){
    const start=entry-steps[dir],target=exit+steps[dir];
    const level:Level={...quay,portals:[[16,32]],sources:[{cell:start,dir,color:5}],targets:[{cell:target,color:5}]};
    const light=trace(level,[]);
    assert.ok(light.won);
    assert.deepEqual(light.activePortalPairs,[0]);
    assert.equal(light.litPortalPairs,1);
    assert.deepEqual(light.segments.map(s=>[s.from,s.to,s.dir,s.color,s.kind ?? 'normal']),[
      [start,entry,dir,5,'normal'],[entry,exit,dir,5,'portal'],[exit,target,dir,5,'normal']]);
    const jump=light.segments[1];
    assert.equal(jump.portalIndex,0);
    assert.equal(jump.sourceDepth,1);
    assert.equal(jump.returnDepth,1);
    assert.deepEqual(jump.returnComponents,[5]);
  }
});

test('两个相邻异号门能连跳，回波按第二对、第一对的真实路径返回',()=>{
  const level:Level={...quay,portals:[[15,30],[31,12]],targets:[{cell:13,color:7}]};
  const light=trace(level,[]);
  assert.ok(light.won);
  assert.deepEqual(light.activePortalPairs,[0,1]);
  assert.deepEqual(light.segments.map(e=>[e.from,e.to]),[[14,15],[15,30],[30,31],[31,12],[12,13]]);
  assert.deepEqual(light.winningSegments.map(e=>[e.to,e.from]),[[13,12],[12,31],[31,30],[30,15],[15,14]]);
  assert.deepEqual(light.winningSegments.filter(e=>e.kind==='portal').map(e=>e.portalIndex),[1,0]);
  assert.deepEqual(light.winningSegments.map(e=>e.returnDepth),[0,1,2,3,4]);
});

test('出门邻格的墙、石和边界截光，已传送的贝门仍有入射和出射记录',()=>{
  for(const obstacle of [{walls:[38]},{stones:[38]},{portals:[[16,13]] as [number,number][]}]){
    const level={...quay,...obstacle};
    const light=trace(level,initialBoard(level));
    assert.equal(light.won,false);
    assert.equal(light.litPortalPairs,1);
    assert.equal(light.segments.filter(e=>e.kind==='portal').length,1);
    assert.equal(light.segments.at(-1)?.to,obstacle.portals ? -1 : 38);
  }
});

test('门环只处理一次每条有向边，环内可经棱镜分出通往晶体的支路',()=>{
  const level:Level={...quay,sources:[{cell:30,dir:0,color:6}],targets:[{cell:16,color:6}],
    mirrors:[{cell:23,kind:'prism',slash:true,portable:false}],portals:[[24,22]]};
  const light=trace(level,initialBoard(level));
  assert.ok(light.won);
  assert.equal(light.litPortalPairs,1);
  assert.equal(light.segments.length,5);
  assert.ok(light.winningSegments.some(e=>e.kind==='portal' && e.returnColor===6));
  assert.equal(new Set(light.winningSegments).size,light.winningSegments.length);
  assert.ok(light.winningSegments.every(e=>e.returnDepth!<light.segments.length));
});

test('门前黄窗与门后紫窗串接，跃迁前向为黄，逆向只带回参与红晶供光的红色',()=>{
  const level:Level={...quay,filters:[{cell:15,color:3},{cell:38,color:5}],targets:[{cell:39,color:1}]};
  const light=trace(level,[]);
  assert.ok(light.won);
  const jump=light.segments.find(e=>e.kind==='portal')!;
  assert.equal(jump.color,3);
  assert.equal(jump.returnColor,1);
  assert.deepEqual(jump.components,[3]);
  assert.deepEqual(jump.returnComponents,[1]);
  assert.deepEqual(light.filterOutput,{15:3,38:1});
  assert.ok(light.winningSegments.every(e=>e.returnColor===1));
});

test('转镜接通潮门，撤销恢复原来未激活的门对和光路',()=>{
  const level:Level={...quay,targets:[{cell:37,color:7}],mirrors:[{cell:15,slash:true,portable:false}],portals:[[22,30]]};
  initialize([level]);
  const before=structuredClone(state.trace);
  assert.equal(report().litPortalPairs,0);
  assert.ok(perform({kind:'rotate',piece:0}));
  assert.equal(report().litPortalPairs,1);
  assert.ok(state.won);
  assert.ok(undo());
  assert.equal(report().litPortalPairs,0);
  assert.deepEqual(state.trace,before);
});

test('两个固定门位拒绝镜子和盐石；表加载器检查配对、边界、唯一占位并复制数据',()=>{
  const invalidPlacement:Level={...quay,stones:[17],rails:[[17,16]],sockets:[37],
    mirrors:[{cell:-1,slash:false,portable:true}]};
  const board=initialBoard(invalidPlacement);
  assert.deepEqual(legalActions(invalidPlacement,board),[]);
  assert.equal(applyAction(invalidPlacement,board,{kind:'move',piece:0,to:37}),null);
  assert.equal(applyAction(invalidPlacement,board,{kind:'push',piece:1,to:16}),null);
  const load=(level:Level)=>loadLevels({table:(name:string)=>name==='levels'?[level]:[{id:'station',order:4}]} as any);
  const [copy]=load(quay);
  assert.deepEqual(copy.portals,quay.portals);
  assert.notEqual(copy.portals,quay.portals);
  assert.notEqual(copy.portals![0],quay.portals![0]);
  for(const malformed of [[[15]],[[15,16,17]],[[15,15]],[[15,16],[16,17]],[[15,49]],[[15,-1]],[[15,3.5]],[[15,16],[17,18],[19,20]],[[14,37]],[[16,39]]]){
    assert.throws(()=>load({...quay,portals:malformed as [number,number][]}));
  }
  assert.throws(()=>load({...quay,walls:[16]}));
  assert.throws(()=>load({...quay,filters:[{cell:37,color:1}]}));
});
