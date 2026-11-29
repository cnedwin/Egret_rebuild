// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {Object3D} from '@egret/engine/world3d';
import {createPoseFoley} from './full-view-foley.mjs';

test('one contact edge uses each posed world-space foot and its ground surface',()=>{
  const events=[];
  const foley=createPoseFoley(event=>events.push(event),x=>x>0,0.54);
  const parent=new Object3D().setPosition(5,0,12);
  const figure={joints:{footL:parent.addChild(new Object3D().setPosition(-8,0,-2)),
    footR:parent.addChild(new Object3D().setPosition(2,0,-4))}};
  const game={hero:{state:'free',x:5,z:12},deadFor:0};
  for(const strength of [0,0.54,0.55,1]) foley.hero(figure,{contactL:strength},game);
  foley.hero(figure,{contactL:0.3,contactR:0.8},game);
  foley.hero(figure,{contactL:0.6,contactR:0.9},game);
  assert.deepEqual(events,[
    {type:'footstep',x:-3,z:10,surface:'snow'},
    {type:'footstep',x:7,z:8,surface:'stone'},
    {type:'footstep',x:-3,z:10,surface:'snow'}
  ]);
  foley.reset();
  foley.hero(figure,{contactL:1},game,false);
  foley.hero(figure,{contactL:1},game);
  assert.equal(events.length,3);
});

test('hero and enemies land once per fall and a restored pose primes silently',()=>{
  const events=[];
  const foley=createPoseFoley(event=>events.push(event),x=>x>0,0.54);
  const hero={},foeA={},foeB={};
  const game={hero:{state:'dead',x:-2,z:4},deadFor:0.53};
  foley.hero(hero,{},game);
  game.deadFor=0.54; foley.hero(hero,{},game);foley.hero(hero,{},game);
  const enemy={state:'dead',t:0.7,x:3,z:4};
  foley.foe(foeA,enemy,false);
  foley.foe(foeA,enemy);foley.foe(foeB,enemy);foley.foe(foeB,enemy);
  game.hero.state='free';foley.hero(hero,{},game);
  game.hero.state='dead';foley.hero(hero,{},game);
  assert.deepEqual(events,[
    {type:'bodyLand',x:-2,z:4,surface:'snow'},
    {type:'bodyLand',x:3,z:4,surface:'stone'},
    {type:'bodyLand',x:-2,z:4,surface:'snow'}
  ]);
});
