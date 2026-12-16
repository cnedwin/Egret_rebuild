import test from 'node:test';
import assert from 'node:assert/strict';
import { takeFirstSign } from './fixture.ts';
import { content } from '../src/data.ts';
import { state } from '../src/state.ts';
import { drumBeat, drumShell, strikeDrum } from '../src/projectiles.ts';
import { corridorAimAngle, enterCorridor, fireShot, newRun, noteBounce, restoreGame,
  simulateShot, snapshotGame } from '../src/rules.ts';
import { salvoPose, signatureTiming } from '../src/signature-timing.ts';
import { flowerStops, landingTurn, paperImpact, railPetal, rhythm } from '../src/paper-beats.ts';

test('剪纸沿本弹的响数举槌，只有敲过鼓才锁定近门排；读档不重敲',()=>{
  newRun(1);
  fireShot(corridorAimAngle());
  simulateShot();
  takeFirstSign();
  const p=fireShot(corridorAimAngle())!.projectiles[0];
  assert.ok(enterCorridor(p));
  const current=()=>rhythm(drumShell(),state.enemies,false);
  for(let n=1;n<drumBeat();n++)noteBounce(p.id);
  assert.equal(current().row,-1);
  assert.ok(current().tension<1);
  noteBounce(p.id);
  assert.equal(current().tension,1);
  assert.equal(current().locked,false);
  assert.ok(strikeDrum());
  const saved=snapshotGame(),beat=current();
  assert.equal(beat.row,4);
  assert.equal(beat.locked,true);
  assert.equal(beat.tension,0);
  assert.deepEqual(snapshotGame(),saved);
  assert.ok(restoreGame(saved));
  assert.deepEqual(current(),beat);
  assert.equal(strikeDrum(),false);
});

test('两侧花叶按实响分段展开，满响后新一发不继承上发的亮度',()=>{
  newRun(1);
  const p=fireShot(corridorAimAngle())!.projectiles[0];
  const read=(count:number)=>Array.from({length:flowerStops},(_,i)=>railPetal(i,count,content.rules.maxBounces));
  assert.deepEqual(read(drumBeat()),[1,1,1,1,0,0,0,0]);
  assert.ok(read(rhythm(undefined,[],true).count).every(n=>n===1));
  p.bounces=22;
  assert.equal(rhythm(p,state.enemies,false).count,0);
  assert.equal(rhythm({...p,guided:true,generation:1},state.enemies,false).row,-1);
  assert.ok(read(rhythm(undefined,state.enemies,false).count).every(n=>!n));
  for(const max of [32,35]){
    for(let n=0;n<=max;n++){
      for(let i=0;i<flowerStops;i++){
        const v=railPetal(i,n,max);
        assert.ok(v>=0&&v<=1&&v>=railPetal(i,n-1,max));
      }
    }
  }
});

test('金线未抵达不压身，受击先伏再弹，停稳后无残余变形',()=>{
  assert.equal(paperImpact(-.01),0);
  assert.ok(paperImpact(0)>0);
  assert.equal(paperImpact(.054),1);
  assert.ok(paperImpact(.145)<0);
  assert.equal(paperImpact(.32),0);
  assert.equal(paperImpact(2),0);
});

test('留场纸偶按原时刻悬停，落地前收转，最后一帧不再横跳',()=>{
  const {apexUntil,fall,sweep}=signatureTiming();
  for(const arrival of [0,sweep]){
    const lean=(t:number)=>landingTurn(t,salvoPose(t,arrival).turn);
    assert.equal(lean(arrival),0);
    assert.equal(lean(apexUntil),salvoPose(apexUntil,arrival).turn);
    assert.ok(lean(apexUntil+fall*.5)<lean(apexUntil));
    assert.ok(lean(apexUntil+fall-1/60)*28<.25);
    assert.equal(lean(apexUntil+fall),0);
  }
});
