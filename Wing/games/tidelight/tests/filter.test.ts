import test from 'node:test';
import assert from 'node:assert/strict';
import {applyAction, initialBoard, legalActions, trace} from '../src/rules.ts';
import type {Level} from '../src/rules.ts';
import {initialize,perform,report,state,undo} from '../src/state.ts';
import {loadLevels} from '../src/data.ts';

const garden:Level={id:'petal',order:1,chapter:'garden',panel:'pane',tutorial:'filter',
  zh:'盐花窗',en:'Salt window',size:5,par:1,
  sources:[{cell:10,dir:1,color:7}],targets:[{cell:14,color:1}],mirrors:[],walls:[],sockets:[],
  filters:[{cell:12,color:1}]};

test('全部 49 种入色与通色组合逐位相交，透光才有出边，回流只保留被晶体接收的分量',()=>{
  for(let input=1;input<=7;input++) for(let mask=1;mask<=7;mask++){
    const out=input&mask;
    const level={...garden,sources:[{cell:10,dir:1,color:input}],filters:[{cell:12,color:mask}],
      targets:[{cell:14,color:out||7}]};
    const light=trace(level,[]);
    assert.equal(light.filterInput?.[12],input);
    assert.equal(light.filterOutput[12],out);
    assert.equal(light.filteredSpectrum,out);
    assert.equal(light.received[14],out);
    assert.equal(light.won,!!out);
    assert.equal(light.segments.find(edge=>edge.from===12)?.color ?? 0,out);
    assert.equal(light.segments.find(edge=>edge.to===12)?.color,input);
    for(const edge of light.winningSegments) {
      assert.equal(edge.returnColor,out);
      assert.deepEqual(edge.returnComponents,[out]);
    }
  }
});

test('串联两扇不同滤窗仅保共有成分，晶体不足或多色都不点亮',()=>{
  const level={...garden,filters:[{cell:11,color:3},{cell:13,color:5}]};
  const light=trace(level,[]);
  assert.ok(light.won);
  assert.deepEqual(light.filterInput,{11:7,13:3});
  assert.deepEqual(light.filterOutput,{11:3,13:1});
  assert.equal(light.filteredSpectrum,3);
  assert.ok(light.winningSegments.every(e=>e.returnColor===1));
  assert.equal(trace({...level,targets:[{cell:14,color:3}]},[]).won,false);
  assert.equal(trace({...garden,filters:[{cell:11,color:3}]},[]).won,false);
});

test('横竖在同一滤窗中交叉，各自透过可通色；来自两座灯的入色不串入另一方向',()=>{
  const level={...garden,sources:[{cell:10,dir:1,color:5},{cell:2,dir:2,color:6}],
    filters:[{cell:12,color:3}],targets:[{cell:14,color:1},{cell:22,color:2}]};
  const light=trace(level,[]);
  assert.ok(light.won);
  assert.equal(light.filterInput[12],7);
  assert.equal(light.filterOutput[12],3);
  assert.deepEqual(light.segments.find(e=>e.from===12 && e.dir===1)?.components,[1,0]);
  assert.deepEqual(light.segments.find(e=>e.from===12 && e.dir===2)?.components,[0,2]);
  assert.equal(light.mixedReceivers,0);
});

test('共边来光先合白再过黄窗，按灯保留所需红绿；过色或缺色均不判混色达标',()=>{
  const level:Level={...garden,sources:[{cell:10,dir:1,color:5},{cell:2,dir:2,color:2}],
    mirrors:[{cell:12,kind:'prism',slash:false,portable:false}],filters:[{cell:13,color:3}],
    targets:[{cell:14,color:3}]};
  const light=trace(level,initialBoard(level));
  assert.ok(light.won);
  assert.equal(light.mixedReceivers,1);
  const shared=light.segments.find(e=>e.from===12 && e.to===13)!;
  assert.deepEqual(shared.components,[5,2]);
  assert.deepEqual(shared.returnComponents,[1,2]);
  assert.equal(shared.returnColor,3);
  assert.equal(light.segments.find(e=>e.from===10)?.returnColor,1);
  for(const required of [1,7]){
    const other=trace({...level,targets:[{cell:14,color:required}]},initialBoard(level));
    assert.equal(other.won,false);
    assert.equal(other.mixedReceivers,0);
  }
});

test('分光环里无法通过终点滤窗的分量只正向发光，闭环回查不会把整圈误作红光来路',()=>{
  const level:Level={...garden,targets:[{cell:1,color:1}],filters:[{cell:6,color:1},{cell:12,color:2}],
    mirrors:[{cell:11,kind:'prism',slash:true,portable:false},{cell:13,slash:false,portable:false},
      {cell:23,slash:true,portable:false},{cell:21,slash:false,portable:false}]};
  const light=trace(level,initialBoard(level));
  assert.ok(light.won);
  assert.deepEqual(light.segments.find(e=>e.from===23)?.components,[2]);
  assert.ok(!light.winningSegments.some(e=>e.from===23));
  assert.ok(light.winningSegments.every(e=>e.returnColor===1));
  const passRing=trace({...level,filters:[{cell:6,color:1},{cell:12,color:1}]},initialBoard(level));
  assert.ok(passRing.winningSegments.some(e=>e.from===23 && e.returnColor===1));
  assert.ok(passRing.winningSegments.length<=passRing.segments.length);
});

test('滤片占用的位置不接受石或库存棋具；载入关卡复制滤片数据',()=>{
  const level:Level={...garden,stones:[11],rails:[[11,12]],sockets:[12],mirrors:[{cell:-1,portable:true,slash:true}]};
  const board=initialBoard(level);
  assert.deepEqual(legalActions(level,board),[]);
  assert.equal(applyAction(level,board,{kind:'move',piece:0,to:12}),null);
  assert.equal(applyAction(level,board,{kind:'push',piece:1,to:12}),null);
  const sourceFilter=level.filters![0];
  const [loaded]=loadLevels({table:(id:string)=>id==='levels'?[level]:[{id:'garden',order:3}]} as any);
  assert.notEqual(loaded.filters,level.filters);
  assert.notEqual(loaded.filters![0],sourceFilter);
  assert.deepEqual(loaded.filters,level.filters);
});

test('转镜更换滤窗后逐颗重算入色，撤销精确还原上一个晶体和窗前窗后的颜色',()=>{
  const level:Level={...garden,filters:[{cell:7,color:1},{cell:17,color:2}],targets:[{cell:14,color:7},{cell:2,color:1}],
    mirrors:[{cell:12,kind:'prism',slash:false,portable:false}]};
  initialize([level]);
  const before=structuredClone(state.trace);
  assert.equal(report().filteredSpectrum,2);
  assert.equal(state.trace.lit.length,1);
  assert.ok(perform({kind:'rotate',piece:0}));
  assert.equal(report().filteredSpectrum,1);
  assert.deepEqual(state.trace.received,{2:1,14:7});
  assert.ok(state.won);
  assert.ok(undo());
  assert.deepEqual(state.trace,before);
  assert.equal(report().filteredSpectrum,2);
});
