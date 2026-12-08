import test from 'node:test';
import assert from 'node:assert/strict';
import { miss } from './fixture.ts';
import { state } from '../src/state.ts';
import { initializeFront, newRun, fireShot, impactEnemy, retireProjectile, settleShot, snapshotGame, restoreGame } from '../src/rules.ts';
import { unfinishedSave } from '../src/persistence.ts';
import type { WingContext } from '@egret/wing/runtime';

test('散瓣途中保存重进能接回该发，末发收束只推进一格', () => {
  newRun(4);
  miss(); miss();
  const shot = fireShot()!;
  impactEnemy(shot.projectiles[0].id,state.enemies[0].id);
  shot.age=.32;
  shot.projectiles[0].x=146.25;
  const save = snapshotGame();
  newRun();
  assert.equal(restoreGame(save),true);
  assert.deepEqual(snapshotGame(),save);
  assert.equal(state.ammo,0);
  for (const p of [...state.shot!.projectiles]) retireProjectile(p.id);
  settleShot(); settleShot();
  assert.equal(state.turn,2);
  assert.equal(state.ammo,3);
  assert.ok(state.enemies.every(e=>e.row===4));
});
test('已结账局冒充进行中或越出已开放波数的存档均拒收，活动局保持原状', () => {
  newRun(7);
  const initial=snapshotGame();
  assert.equal(restoreGame({...initial,lastSettledRun:initial.runId}),false);
  assert.equal(restoreGame({...initial,wave:2}),false);
  assert.equal(restoreGame({...initial,enemies:[initial.enemies[0],initial.enemies[0]]}),false);
  assert.deepEqual(snapshotGame(),initial);
});
test('标题只把未打完的一局当作可继续：失守和天明账单从头开街，待谢幕的成品仍可继续', () => {
  const holding=(game:unknown)=>({autoplay:false,progress:{load:()=>game===null?null:{game,screen:'level'}}}) as unknown as WingContext;
  newRun(3);
  assert.equal(unfinishedSave(holding(snapshotGame())),true);
  while(state.outcome==='playing') miss();
  assert.equal(state.outcome,'lost');
  assert.equal(unfinishedSave(holding(snapshotGame())),false);
  const dawn={...snapshotGame(),outcome:'won',phase:'cleared',pendingIgnitionIds:[] as string[]};
  assert.equal(unfinishedSave(holding(dawn)),false);
  assert.equal(unfinishedSave(holding({...dawn,pendingIgnitionIds:[dawn.selectedTube]})),true);
  assert.equal(unfinishedSave(holding({...dawn,phase:'encore'})),true);
  initializeFront();
  assert.equal(unfinishedSave(holding(snapshotGame())),false);
  assert.equal(unfinishedSave(holding(null)),false);
});
