import test from 'node:test';
import assert from 'node:assert/strict';
import { launch,tick } from './fixtures.ts';
import { data } from '../src/data.ts';
import { followDischarge,voyagePlaybackSpeed } from '../src/autoplay.ts';

test('playback spends under one display second on three whole seconds of protection while showing the relit keeper',()=>{
  const r=launch(40);r.time=135;r.reviveUsed=true;
  let wall=0;
  for(let i=0;i<90;i++){r.reviveProtectionLeft=3-i*tick;wall+=tick/voyagePlaybackSpeed(r)}
  assert.ok(wall>=.45 && wall<1);
});
test('ordinary crossings and a full minute of whale combat leave time for the real evolution and discharge',()=>{
  const r=launch(40);r.time=315;
  assert.ok(400/voyagePlaybackSpeed(r)<1.25);
  r.evolved.wire='grid';r.evolutionScene={weapon:'wire',evolution:'grid',elapsed:.1,firstReleased:false};
  assert.equal(voyagePlaybackSpeed(r),1);
  r.evolutionScene=null;r.bossSpawned=true;r.time=545;r.bossHp=1900;
  assert.ok(55/voyagePlaybackSpeed(r)<1.1);
  assert.equal(data.rules.duration,600);
});
test('an undersized release leaves the next live 200-target sweep and its 1.4s return visible',()=>{
  launch(40);const shot={id:0,until:0,shown:false},at={x:0,y:0,castId:10};
  assert.ok(followDischarge(shot,{...at,type:'pulseWindup',value:242},1));
  assert.equal(followDischarge(shot,{...at,type:'pulseRelease',value:193},1.3),false);
  followDischarge(shot,{...at,type:'pulseEnd',value:191},1.65);
  assert.deepEqual(shot,{id:0,until:0,shown:false});
  const second={...at,castId:11};
  assert.ok(followDischarge(shot,{...second,type:'pulseRelease',value:234},3));
  assert.ok(shot.until>=3+data.rules.galaxySeconds);
  followDischarge(shot,{...second,type:'pulseEnd',value:231},3.35);
  assert.equal(shot.shown,true);assert.equal(followDischarge(shot,{...at,type:'pulseWindup',value:250},8),false);
});
