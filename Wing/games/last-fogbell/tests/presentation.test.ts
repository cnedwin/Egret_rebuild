import test from 'node:test';
import assert from 'node:assert/strict';
import {feel} from '../src/sim/catalog.ts';
import {landingCue,cargoCue,salvageMotion} from '../src/sim/presentation.ts';
import {content} from '../src/data.ts';
import {step} from '../src/rules.ts';
import {guideTarget} from '../src/sim/ferries.ts';
import {damagePlayer} from '../src/sim/strikes.ts';
import {game,advance} from './fixtures.ts';

test('只在成功登舱后起吊，减少动态效果直接交割',()=>{
  const half=feel('liftSeconds')/2;
  assert.equal(landingCue('playing',half,false).lift,0);
  assert.equal(landingCue('lost',half,false).speed,1);
  assert.deepEqual(landingCue('won',half,false),{lift:.5,speed:feel('liftSpeed'),finished:false});
  assert.equal(landingCue('won',2*half,false).finished,true);
  assert.deepEqual(landingCue('won',0,true),{lift:0,speed:1,finished:true});
});

test('第二件货等到落格间隔才出现，减少动态效果直接显示原格',()=>{
  const interval=feel('manifestInterval');
  assert.ok(cargoCue(1,interval/2,interval,false)<0);
  assert.equal(cargoCue(1,interval,interval,false),0);
  assert.equal(cargoCue(1,interval+.23,interval,false),1);
  assert.equal(cargoCue(6,0,interval,true),1);
});

function atDrawer(){
  const s=game(), motion=salvageMotion(), drawer=s.crates[0];
  s.guards=[];
  Object.assign(s.player,{x:drawer.x,z:drawer.z+1});
  const tick=(input:Parameters<typeof step>[1]={})=>{
    for(const event of step(s,input))motion.effect(s,event);
  };
  return {s,drawer,motion,tick};
}

test('Reach follows the actual search target and releases on interruption without taking cargo',()=>{
  const {s,drawer,motion,tick}=atDrawer();
  s.player.z=drawer.z+content.salvager.interactRange+.01;
  tick();
  assert.equal(motion.update(s,.1,false,false).target,undefined);
  s.player.z-=.02;
  tick();
  assert.equal(motion.update(s,.1,false,false).target,drawer);
  tick({interact:true});
  advance(s,.5);
  const probing=motion.update(s,.1,false,false);
  assert.ok(probing.search>.5 && probing.search<1);
  assert.equal(probing.search,s.searchProgress);
  assert.equal(probing.target,drawer);
  tick({moveX:1});
  const aborted=motion.update(s,.1,false,false);
  assert.equal(aborted.target,undefined);
  assert.equal(aborted.search,0);
  assert.equal(aborted.stow,1);
  assert.equal(s.carriedGrams,0);
});

test('One visible shoulder lift survives the pack page, then stays settled during withdrawal',()=>{
  const {s,drawer,motion,tick}=atDrawer();
  tick({interact:true});
  advance(s,1);
  assert.ok(drawer.opened);
  assert.equal(motion.update(s,.1,false,false).stow,1);
  tick({interact:true});
  assert.equal(s.carriedGrams,350);
  for(let i=0;i<60;i++)motion.update(s,.1,true,false);
  const first=motion.update(s,.1,false,false);
  assert.equal(first.target,drawer);
  assert.equal(first.stow,0);
  assert.equal(guideTarget(s).ferry?.id,'q1');
  tick({moveZ:-1});
  const turning=motion.update(s,.15,false,false);
  assert.ok(turning.stow>0 && turning.stow<1);
  for(let i=0;i<10;i++)motion.update(s,.1,false,false);
  assert.equal(motion.update(s,.1,false,false).stow,1);
  assert.equal(s.carriedGrams,350);
  assert.equal(salvageMotion().update(s,.1,false,false).stow,1);
});

test('Damage stops the search and reduced motion seats retained cargo without a delayed lift',()=>{
  const {s,drawer,motion,tick}=atDrawer();
  tick({interact:true});
  advance(s,.3);
  assert.ok(motion.update(s,.1,false,false).search>0);
  damagePlayer(s,1);
  assert.equal(motion.update(s,.1,false,false).search,0);
  assert.equal(drawer.opened,false);
  tick({interact:true});
  advance(s,1);
  tick({interact:true});
  assert.equal(s.carriedGrams,350);
  assert.equal(motion.update(s,.1,false,true).stow,1);
  assert.equal(motion.update(s,.1,false,false).stow,1);
});

test('Batch pickup settles once, even if the last piece is dropped before closing',()=>{
  const {s,drawer,motion,tick}=atDrawer();
  drawer.opened=true;
  tick({interact:true});
  tick({interact:true});
  motion.update(s,.1,true,false);
  tick({drop:true,itemId:s.bag[1].id});
  assert.equal(s.carriedGrams,350);
  assert.equal(motion.update(s,.1,false,false).stow,0);
  for(let i=0;i<10;i++)motion.update(s,.1,false,false);
  tick({insure:true,itemId:s.bag[0].id});
  assert.equal(motion.update(s,.1,false,false).stow,1);
});

for(const [side,dx,dz] of [['left',1,0],['right',-1,0],['behind',0,1]] as const){
  test(`Last ground pickup reaches back to the original bundle (${side})`,()=>{
    const {s,drawer,motion,tick}=atDrawer();
    drawer.opened=true;
    tick({interact:true});
    const itemId=s.bag[0].id;
    const {x,z}=content.map.spawn;
    Object.assign(s.player,{x,z});
    tick({drop:true,itemId});
    motion.update(s,.1,false,false);
    const bundle=s.crates.find(c=>c.kind==='groundBundle')!;
    Object.assign(s.player,{x:x+dx,z:z+dz});
    tick({interact:true,itemId,aimZ:1});
    assert.ok(!s.crates.includes(bundle));
    tick(); // Refresh the nearby selection while the notebook still covers the street.
    motion.update(s,.1,true,false);
    const first=motion.update(s,.1,false,false);
    assert.equal(first.stow,0);
    assert.deepEqual(first.target,{id:bundle.id,kind:'groundBundle',x,z,opened:true});
    assert.equal(first.nearby,undefined);
    assert.equal(s.bag[0].id,itemId);
    assert.equal(s.carriedGrams,350);
    assert.equal(guideTarget(s).ferry?.id,'q1');
    assert.equal(motion.update(s,1,false,false).target,undefined);
  });
}

test('Only retained takes lift the pack, including direct insurance and excluding denied or dropped items',()=>{
  const {s,drawer,motion,tick}=atDrawer();
  drawer.opened=true;
  const itemId=drawer.items[0].id;
  s.fieldGear.capacity=300;
  tick({interact:true,itemId});
  assert.equal(motion.update(s,.1,false,false).stow,1);
  s.fieldGear.capacity=8000;
  tick({interact:true,itemId,insure:true});
  assert.equal(s.insured?.id,itemId);
  motion.update(s,.1,true,false);
  tick({drop:true,itemId});
  assert.equal(motion.update(s,.1,false,false).stow,1);
  tick({interact:true,itemId,insure:true});
  const lift=motion.update(s,.1,false,false);
  assert.equal(lift.stow,0);
  assert.equal(lift.target?.kind,'groundBundle');
  tick({roll:true});
  assert.equal(motion.update(s,.1,false,false).stow,1);
  assert.equal(s.carriedGrams,350);
});
