import test from 'node:test';
import assert from 'node:assert/strict';
import { takeFirstSign } from './fixture.ts';
import { content } from '../src/data.ts';
import { state } from '../src/state.ts';
import { drumBeat, strikeDrum } from '../src/projectiles.ts';
import { corridorAimAngle, enterCorridor, fireShot, newRun, noteBounce, resolveSalvo, restoreGame,
  simulateShot, snapshotGame } from '../src/rules.ts';

function secondWave() {
  newRun(1);
  fireShot(corridorAimAngle());
  simulateShot();
  takeFirstSign();
  assert.equal(state.wave,2);
  return fireShot(corridorAimAngle())!;
}

test('首发第16响起可敲一次，不能提前结算，单排不改奖钱和花签',t=>{
  newRun(1);
  const shot=fireShot(corridorAimAngle())!;
  const start=snapshotGame();
  const times:number[]=[];
  simulateShot(({bounce})=>{
    if([15,16,31,32].includes(bounce)) times.push(shot.age);
    assert.equal(strikeDrum(),bounce===16);
    assert.equal(strikeDrum(),false);
    assert.equal(state.kills,0);
    assert.equal(state.ammoSpent,1);
  });
  assert.equal(times.length,4);
  assert.equal(state.kills,6);
  assert.equal(state.earnings,9);
  assert.equal(strikeDrum(),false);
  const played=snapshotGame();
  assert.ok(restoreGame(start));
  simulateShot();
  assert.deepEqual(snapshotGame(),played);
  t.diagnostic('首发第 15 / 16 / 31 / 32 响的规则秒 '+times.map(v=>v.toFixed(3)).join(' / '));
});

test('第二波不敲掀后排四只，第16或31响敲鼓只掀近门两只，第32响已迟',()=>{
  secondWave();
  const start=snapshotGame();
  for(const beat of [32,16,31]){
    assert.ok(restoreGame(start));
    let attempts=0;
    simulateShot(({bounce})=>{
      if(bounce!==beat) return;
      attempts++;
      assert.equal(strikeDrum(),beat!==32);
      assert.equal(state.enemies.length,6);
    });
    assert.equal(attempts,1);
    assert.deepEqual(state.enemies.map(e=>e.row),beat===32?[4,4]:[3,3,3,3]);
    assert.equal(state.kills,beat===32?10:8);
    assert.equal(state.ammoSpent,2);
    assert.equal(state.ammo,2);
    assert.equal(state.corridorReadyTurn,4);
    assert.equal(state.phase,'aim');
  }
});

test('按本弹实响判窗，普通弹和子弹不能借用历史满响，鼓面跟随表中门槛',()=>{
  const p=secondWave().projectiles[0];
  assert.equal(state.longestRicochet,32);
  p.bounces=16;
  assert.equal(strikeDrum(),false);
  p.generation=1;
  p.guided=true;
  assert.equal(strikeDrum(),false);
  p.generation=0;
  const max=content.rules.maxBounces;
  try {
    content.rules.maxBounces=35;
    assert.equal(drumBeat(),18);
    p.bounces=17;
    assert.equal(strikeDrum(),false);
    p.bounces=18;
    assert.ok(strikeDrum());
    assert.equal(resolveSalvo(p),null);
  } finally {content.rules.maxBounces=max;}
});

test('鼓印随弹续局，只结一次原伤害；错排、错窗和非响廊存档均拒收',()=>{
  const p=secondWave().projectiles[0];
  assert.ok(enterCorridor(p));
  for(let i=0;i<16;i++) noteBounce(p.id);
  const before=snapshotGame();
  assert.ok(restoreGame(before));
  assert.ok(strikeDrum());
  const locked=snapshotGame();
  assert.equal(locked.shot!.projectiles[0].drumRow,4);
  for(const change of [{drumRow:3},{drumRow:null},{bounces:15},{bounces:32},{guided:false},{generation:1}]){
    const bad=structuredClone(locked);
    Object.assign(bad.shot!.projectiles[0],change);
    assert.equal(restoreGame(bad),false);
    assert.deepEqual(snapshotGame(),locked);
  }
  newRun();
  assert.ok(restoreGame(locked));
  assert.deepEqual(snapshotGame(),locked);
  assert.equal(strikeDrum(),false);
  const resumed=state.shot!.projectiles[0];
  const tank=state.enemies[0];
  tank.armor=4;tank.hp=tank.maxHp=20;
  resumed.y=content.rules.rowY+3*content.rules.rowPitch;
  resumed.bounces=31;
  assert.equal(resolveSalvo(resumed),null);
  noteBounce(resumed.id);
  const result=resolveSalvo(resumed)!;
  assert.equal(result.row,4);
  assert.equal(result.hits.length,2);
  assert.equal(tank.hp,9);
  assert.equal(tank.armor,0);
  assert.equal(resolveSalvo(resumed),null);
});
