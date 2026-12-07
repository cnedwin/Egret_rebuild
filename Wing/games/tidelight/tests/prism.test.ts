import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, initialBoard, legalActions, trace } from '../src/rules.ts';
import type { Level } from '../src/rules.ts';
import { initialize, report } from '../src/state.ts';

const crossing:Level = {
  id:'prism',zh:'分光',en:'Split',chapter:'dock',order:1,size:5,panel:'piece',tutorial:'split',
  sources:[{cell:10,dir:1,color:1},{cell:2,dir:2,color:2}],targets:[{cell:14,color:3}],
  mirrors:[{cell:12,kind:'prism',slash:false,portable:false}],sockets:[],walls:[],par:1
};

test('棱镜的两个斜面及四种入射方向都生成两个保色出口', () => {
  const entrances=[17,11,7,13];
  // For N/E/S/W on slash and backslash, respectively.
  const reflections=[[1,0,3,2],[3,2,1,0]];
  for(const slash of [true,false]) for(let dir=0;dir<4;dir++) {
    const level={...crossing,sources:[{cell:entrances[dir],dir,color:5}],targets:[],
      mirrors:[{cell:12,kind:'prism' as const,slash,portable:false}]};
    const light=trace(level,initialBoard(level));
    const branches=light.segments.filter(edge=>edge.from===12);
    assert.deepEqual(branches.map(s=>s.dir).sort(),[dir,reflections[slash?0:1][dir]].sort());
    assert.ok(branches.every(s=>s.color===5));
    assert.equal(light.activeForks,1);
    assert.deepEqual(light.forkCells,[12]);
  }
});

test('红绿共用出边合金黄，回流只逆行实际供光的两条入支与共边', () => {
  const light=trace(crossing,initialBoard(crossing));
  assert.equal(light.won,true);
  assert.equal(light.mixedReceivers,1);
  assert.deepEqual(light.mixedCells,[14]);
  const shared=light.segments.find(s=>s.from===12 && s.to===13)!;
  assert.deepEqual(shared.components,[1,2]);
  assert.equal(shared.color,3);
  assert.equal(shared.returnColor,3);
  assert.equal(shared.sourceDepth,2);
  assert.equal(shared.returnDepth,1);
  assert.equal(light.winningSegments[0].to,14);
  assert.ok(light.winningSegments.some(s=>s.from===10 && s.returnColor===1));
  assert.ok(light.winningSegments.some(s=>s.from===2 && s.returnColor===2));
  assert.ok(!light.winningSegments.some(s=>s.from===12 && s.dir===2));
  initialize([crossing]);
  assert.equal(report().mixedReceivers,1);
  assert.equal(report().activeForks,1);
});

test('两面入射可配紫；同色叠加、单座复色灯、缺色、过色不会冒充精确合色', () => {
  for(const [a,b,required,won,mixed] of [
    [1,4,5,true,1],[1,1,1,true,0],[3,1,3,true,0],[1,1,3,false,0],[1,4,1,false,0]
  ] as const) {
    const level={...crossing,mirrors:[],sources:[{cell:10,dir:1,color:a},{cell:2,dir:2,color:b}],
      targets:[{cell:12,color:required}]};
    const result=trace(level,[]);
    assert.equal(result.won,won);
    assert.equal(result.mixedReceivers,mixed);
  }
  const single={...crossing,mirrors:[],sources:[{cell:10,dir:1,color:3}]};
  assert.equal(trace(single,[]).mixedReceivers,0);
});

test('短臂先到棱镜等待，长臂归齐才分回红绿两盏灯', () => {
  const level:Level={...crossing,targets:[{cell:13,color:3},{cell:22,color:3}]};
  const light=trace(level,initialBoard(level));
  assert.ok(light.won);
  const edge=(from:number,to:number)=>light.winningSegments.find(e=>e.from===from && e.to===to)!;
  assert.equal(edge(12,13).returnDepth,0);
  assert.equal(edge(17,22).returnDepth,0);
  assert.equal(edge(12,17).returnDepth,1);
  for (const [from,mask] of [[11,1],[7,2]]) {
    const stem=edge(from,12);
    assert.equal(stem.returnDepth,2);
    assert.equal(stem.returnColor,mask);
  }
  assert.equal(edge(10,11).returnDepth,3);
  assert.equal(edge(2,7).returnDepth,3);
  assert.equal(edge(12,17).returnColor,3);
});

test('直行支路可接第二棱镜；带出口的镜环去重终止，回流包含真实闭环供光边', () => {
  const cascade:Level={...crossing,sources:[{cell:10,dir:1,color:1}],targets:[{cell:14,color:1}],
    mirrors:[{cell:11,kind:'prism',slash:true,portable:false},{cell:13,kind:'prism',slash:false,portable:false}]};
  assert.equal(trace(cascade,initialBoard(cascade)).activeForks,2);
  const loop:Level={...crossing,sources:[{cell:5,dir:1,color:1}],targets:[{cell:1,color:1}],
    mirrors:[{cell:6,kind:'prism',slash:true,portable:false},{cell:8,slash:false,portable:false},
      {cell:18,slash:true,portable:false},{cell:16,slash:false,portable:false}]};
  const light=trace(loop,initialBoard(loop));
  assert.ok(light.won);
  assert.equal(light.segments.length,new Set(light.segments.map(s=>s.from*4+s.dir)).size);
  assert.ok(light.segments.length<20);
  assert.ok(light.winningSegments.some(s=>s.from===18 && s.to===17));
});

test('三角镜位只装棱镜，双耳镜位只装银镜；移位和收回保持朝向', () => {
  const level:Level={...crossing,sockets:[11],prismSockets:[12,13],mirrors:[
    {cell:-1,kind:'prism',slash:false,portable:true},{cell:-1,slash:true,portable:true}
  ]};
  const board=initialBoard(level);
  assert.equal(applyAction(level,board,{kind:'move',piece:0,to:11}),null);
  assert.equal(applyAction(level,board,{kind:'move',piece:1,to:12}),null);
  assert.deepEqual(legalActions(level,board),[
    {kind:'move',piece:0,to:12},{kind:'move',piece:0,to:13},{kind:'move',piece:1,to:11}
  ]);
  const placed=applyAction(level,board,{kind:'move',piece:0,to:12})!;
  const moved=applyAction(level,placed,{kind:'move',piece:0,to:13})!;
  assert.deepEqual(moved[0],{cell:13,kind:'prism',slash:false,portable:true});
  assert.deepEqual(applyAction(level,moved,{kind:'move',piece:0,to:-1}),board);
});
