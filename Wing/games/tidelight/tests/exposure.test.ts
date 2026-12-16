import test from 'node:test';
import assert from 'node:assert/strict';
import type { PlayGame, Sprite } from '@egret/2d';
import { harborLight } from '../src/scenes/harbor.ts';
import { mirrorGlass, saltGlass, silverBath, waterContact, lampGlass } from '../src/scenes/tide-glass.ts';
import { campaign } from './studio-data.ts';
import { applyAction, initialBoard, trace, type Level } from '../src/rules.ts';
import { sampleOptic, indexExposure, facePhase } from '../src/scenes/exposure.ts';

const level:Level=campaign.levels.rows[0];
const start=initialBoard(level);
const trial=applyAction(level,start,{kind:'rotate',piece:0})!;
const live=trace(level,start), proposed=trace(level,trial);

test('镜港试光沿实际入射方向抵达，撤回没有残留，已亮与试亮的回流分开',()=>{
  const snap=structuredClone(live);
  const a=indexExposure(live),b=indexExposure(proposed);
  assert.equal(a.has(7),false);
  assert.equal(b.get(7)?.dir,0);
  assert.equal(b.get(7)?.mask,3);
  assert.equal(b.get(17)?.dir,1);
  assert.equal(b.get(17)?.depth,2);
  assert.equal(sampleOptic(b.get(17),2,-1,false),1);
  assert.equal(sampleOptic(b.get(17),2.8,-1,false),0);
  assert.equal(sampleOptic(a.get(7),4,-1,false),0);
  assert.equal(sampleOptic(b.get(7),4,0,false),1);
  assert.deepEqual(live,snap);
});

test('各关只采样物理光段，反向仅采样胜利线路，减少动态时不产生移动波峰',()=>{
  for(const l of campaign.levels.rows){
    const view=trace(l,initialBoard(l)), copy=structuredClone(view);
    for(const [cell,exposure] of indexExposure(view)){
      const physical=view.segments.filter(e=>e.to===cell && e.kind!=='portal');
      assert.ok(physical.some(e=>e.dir===exposure.dir && e.sourceDepth+1===exposure.depth));
      assert.equal(exposure.mask,physical.reduce((mask,s)=>mask|s.color,0));
      assert.equal(sampleOptic(exposure,exposure.depth,-1,true),0);
      if(exposure.back===undefined)assert.equal(sampleOptic(exposure,exposure.depth,0,false),0);
      else assert.ok(physical.some(e=>e.returnDepth===exposure.back));
    }
    assert.deepEqual(view,copy);
  }
});

test('试转归零，正式点亮才有镜翼回弹，减弱动态和已显影恢复不播冲光',()=>{
  assert.equal(facePhase(false,false,.05,false),0);
  assert.ok(facePhase(true,true,.08,false)>0);
  assert.ok(facePhase(true,false,.08,false)>facePhase(true,true,.08,false));
  assert.equal(facePhase(true,false,Infinity,false),1);
  assert.equal(facePhase(true,false,.03,true),1);
});

// Record geometry submissions and local transforms. No browser or pixel readback.
function recorder(){
  const nodes=[];
  let draws=0;
  function sprite(draw?){
    const graphics=new Proxy({}, {get:()=> (...args)=>{
      assert.ok(!args.some(a=>typeof a==='number' && !Number.isFinite(a)));
      draws++;return graphics;
    }});
    draw?.(graphics);
    const node={x:0,y:0,alpha:1,rotation:0,scaleX:1,scaleY:1,visible:true,graphics};
    nodes.push(node);
    return node;
  }
  return {nodes,draws:()=>draws,game:{sprite,reducedMotion:false} as unknown as PlayGame};
}

test('试光不抢照，实解才扫向晶体，已显影存档与减弱动态没有扫光',()=>{
  const {game,nodes,draws}=recorder();
  const run=harborLight(game,{} as Sprite,true,{x:225,y:242});
  const fan=nodes.find(n=>n.x===45 && n.y===177);
  const initial=draws();
  run(.35,false,false,-1);
  const angle=fan.rotation;
  run(.35,true,true,-1);
  assert.equal(fan.rotation,angle);
  run(.35,false,true,.4);
  assert.ok(Math.abs(fan.rotation-Math.atan2(65,180)*180/Math.PI)<.001);
  run(.35,false,true,Infinity);
  assert.equal(fan.rotation,angle);
  Object.assign(game,{reducedMotion:true});
  run(.5,false,true,.4);
  const still=nodes.map(n=>[n.x,n.y,n.rotation,n.alpha,n.scaleX,n.scaleY]);
  run(7,false,true,1.5);
  assert.deepEqual(nodes.map(n=>[n.x,n.y,n.rotation,n.alpha,n.scaleX,n.scaleY]),still);
  assert.equal(draws(),initial);
});

test('试亮接续、滑出复位和显影结束；稳定光路下连续 240 帧不新增图形或重画切面',()=>{
  const {game,nodes,draws}=recorder();
  const layer={} as Sprite, p={x:225,y:242}, gold=0xffc15e;
  const salt=saltGlass(game,layer,p,76.8,gold);
  const facet=nodes.find(n=>n.x===14 && n.y===14);
  const hit=indexExposure(proposed).get(7);
  salt(undefined,0,0,false,false,0,0,-1,false);
  const shut=facet.rotation;
  salt(hit,3,gold,true,true,.38,4,-1,false);
  const held=facet.rotation;
  assert.ok(held>shut);
  salt(undefined,0,0,false,false,0,0,-1,false);
  assert.equal(facet.rotation,shut);
  salt(hit,3,gold,true,true,.38,4,-1,false);
  salt(hit,3,gold,true,false,0,4,-1,false);
  assert.equal(facet.rotation,held);
  const swivel=mirrorGlass(game,layer,62,false);
  const shine=waterContact(game,layer,p,76.8,gold,true)!;
  const lamp=lampGlass(game,layer,p,62,1,gold);
  const plate=silverBath(game,layer,33,127,384);
  const count=nodes.length, start=draws();
  for(let frame=0;frame<240;frame++){
    const t=frame/60;
    const a=salt(hit,3,gold,true,false,t,t*2,-1,false);
    swivel(a,true,false,t/.14,false);
    lamp(a); shine(t,a); plate(Math.min(1,t));
    for(const node of nodes)assert.ok([node.alpha,node.x,node.y,node.scaleX,node.scaleY,node.rotation].every(Number.isFinite));
  }
  assert.ok(facet.rotation>held);
  assert.equal(nodes.length,count);
  assert.equal(draws(),start);
  assert.equal(nodes[count-2].visible,false);
});
