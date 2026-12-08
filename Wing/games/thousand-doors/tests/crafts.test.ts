import test from 'node:test';
import assert from 'node:assert/strict';
import {firstStreet,takeFirstSign} from './fixture.ts';
import {content} from '../src/data.ts';
import {report,state} from '../src/state.ts';
import {applyUpgrade,slipDetails} from '../src/rewards.ts';
import {newRun,fireShot,simulateShot,restoreGame,snapshotGame,corridorAimAngle} from '../src/rules.ts';
import {aimLength,gateCapacity,baseDamageBonus,clearReward,nextPrice,purchase} from '../src/workshop.ts';

test('四门手艺各两档，旧价签重按或差一文都不扣款；换局再启用两级加成',()=>{
  newRun();state.wallet=311;
  const ids=['door','scale','rule','purse'];
  const prices=[[22,46],[32,68],[18,42],[28,55]];
  for(const [index,id] of ids.entries()) for(const rank of [0,1]) {
    const cost=prices[index][rank];
    assert.equal(nextPrice('craft',id),cost);
    const before=state.wallet;
    if(id==='purse' && rank===1) {
      state.wallet=cost-1;assert.equal(purchase('craft',id,rank),false);assert.equal(state.wallet,cost-1);
      state.wallet=before;
    }
    assert.ok(purchase('craft',id,rank));
    assert.equal(state.wallet,before-cost);
    assert.equal(purchase('craft',id,rank),false);
    assert.equal(state.wallet,before-cost);
  }
  assert.equal(state.wallet,0);
  assert.equal(nextPrice('craft','purse'),null);assert.equal(purchase('craft','purse',2),false);
  assert.equal(report().permanentRanks,8);
  assert.deepEqual([gateCapacity(),baseDamageBonus(),aimLength(),clearReward()],[6,0,360,3]);
  const save=snapshotGame();newRun();assert.ok(restoreGame(save));
  assert.deepEqual([state.hp,baseDamageBonus(),aimLength(),clearReward()],[6,0,360,3]);
  firstStreet(3);
  assert.deepEqual([state.hp,baseDamageBonus(),aimLength(),clearReward()],[8,2,500,5]);
  assert.ok(restoreGame(snapshotGame()));assert.equal(state.hp,8);
  state.hp=7;applyUpgrade(content.upgrades['charm-mend']);assert.equal(state.hp,8);
  const splitting=content.baseTubes.twin.childDamageScale!;
  assert.ok(slipDetails('level-twin','zh').includes(Math.ceil(5*splitting)+' → '+Math.ceil(6*splitting)));
  const shot=fireShot(corridorAimAngle())!;assert.equal(shot.projectiles[0].damage,5);
  simulateShot();takeFirstSign();assert.equal(state.wallet,11);assert.equal(state.earningsBanked,11);
  assert.ok(restoreGame(snapshotGame()));assert.equal(state.wallet,11);
});

test('一档分别给七门火、加一点基伤、四百三十瞄长和四文清波赏；局中旧弹读档保持原伤',()=>{
  newRun();state.wallet=100;
  const shell=fireShot(corridorAimAngle())!;assert.equal(shell.projectiles[0].damage,3);
  for(const id of ['door','scale','rule','purse']) assert.ok(purchase('craft',id,0));
  const save=snapshotGame();
  assert.equal(state.wallet,0);assert.ok(restoreGame(save));assert.equal(state.shot!.projectiles[0].damage,3);
  simulateShot();assert.equal(state.earnings,9);
  newRun();
  assert.deepEqual([gateCapacity(),baseDamageBonus(),aimLength(),clearReward()],[7,1,430,4]);
  const next=fireShot(corridorAimAngle())!;assert.equal(next.projectiles[0].damage,4);
  simulateShot();assert.equal(state.earnings,10);
});
