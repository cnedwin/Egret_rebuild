import test from 'node:test';
import assert from 'node:assert/strict';
import { miss } from './fixture.ts';
import { content } from '../src/data.ts';
import { state } from '../src/state.ts';
import { nextSurface, reflected } from '../src/mechanisms.ts';
import { advanceRotor, corridorAimAngle, corridorCrossing, corridorReady, enterCorridor, fireShot, newRun, retireProjectile,
  settleShot, snapshotGame, restoreGame, strikeRotor, trajectoryInfo } from '../src/rules.ts';

test('机关四类由表配置；木桩保速、灯加速，转叶两种姿态给出不同反射', () => {
  newRun();
  assert.deepEqual(Object.keys(content.mechanisms).sort(),['arch','lantern','post','rotor']);
  const lamp=nextSurface({x:131,y:401},{x:0,y:-1},null,false,0)!;
  assert.equal(lamp.distance,10);
  assert.equal(lamp.speedScale,1.06);
  const post=nextSurface({x:280,y:562},{x:0,y:-1},null,false,0)!;
  assert.equal(post.distance,5);
  assert.equal(post.speedScale,1);
  const dir={x:0,y:-1};
  const hits=[0,30].map(angle=>nextSurface({x:226,y:510},dir,null,false,angle)!);
  assert.ok(hits.every(h=>h.kind==='rotor'));
  assert.deepEqual(reflected(dir,hits[0].normal),{x:0,y:1});
  assert.ok(reflected(dir,hits[1].normal).x < -.8);
  const lintel=content.arena.arch, a=lintel.angle*Math.PI/180;
  const normal={x:-Math.sin(a),y:Math.cos(a)};
  const impact=nextSurface({x:lintel.x+normal.x*50,y:lintel.y+normal.y*50},{x:-normal.x,y:-normal.y},null,false,0)!;
  assert.equal(impact.kind,'arch');
  assert.ok(Math.abs(impact.distance-(50-lintel.height/2-content.rules.radius))<.001);
});

test('转轴顺时针每秒48度，撞后加18度每秒，八成秒后回落；叶后瞄线标作不确定', () => {
  newRun();
  const preview=trajectoryInfo(0);
  assert.equal(preview.dynamicFrom,1);
  assert.equal(preview.dynamic,true);
  assert.equal(trajectoryInfo(corridorAimAngle()).dynamic,false);
  advanceRotor(.5);
  assert.ok(Math.abs(state.rotorAngle-24)<.001);
  strikeRotor();
  assert.equal(state.rotorBoost,18);
  advanceRotor(.4);
  assert.equal(state.rotorBoost,9);
  advanceRotor(.4);
  assert.equal(state.rotorBoost,0);
  assert.ok(Math.abs(state.rotorAngle-(24+48*.8+18*.8/2))<.001);
});

test('簧舌只收向上穿口的母弹；关闭三个回合，冷却时照常撞柱', () => {
  newRun();
  const c=content.arena.corridor;
  assert.equal(corridorCrossing({x:c.entryX,y:c.entryY+2},{x:c.entryX,y:c.entryY-1}),true);
  assert.equal(corridorCrossing({x:c.entryX,y:c.entryY-2},{x:c.entryX,y:c.entryY+1}),false);
  assert.equal(corridorCrossing({x:c.entryX+17,y:c.entryY+2},{x:c.entryX+17,y:c.entryY-1}),false);
  const p=fireShot(corridorAimAngle())!.projectiles[0];
  p.generation=1;
  assert.equal(enterCorridor(p),false);
  p.generation=0;
  assert.ok(enterCorridor(p));
  assert.equal(enterCorridor(p),false);
  assert.equal(state.corridorReadyTurn,4);
  assert.equal(corridorReady(),false);
  assert.equal(trajectoryInfo(corridorAimAngle()).entry,false);
  assert.equal(nextSurface(p,{x:1,y:0},null,false,0)!.kind,'arch');
  retireProjectile(p.id);settleShot();
  for(let i=1;i<9;i++) {assert.equal(corridorReady(),false);miss();}
  assert.equal(state.turn,4);
  assert.equal(corridorReady(),true);
});

test('读回廊内第十七响与风车增速；一期存档以开舌和初相位补齐，坏存档保持原局', () => {
  newRun();
  const p=fireShot()!.projectiles[0];
  enterCorridor(p);p.bounces=17;p.touchingSolids=['rail-left'];
  state.longestRicochet=17;strikeRotor();advanceRotor(.1);
  const save=snapshotGame();
  newRun();
  assert.equal(restoreGame(save),true);
  assert.deepEqual(snapshotGame(),save);
  assert.equal(restoreGame({...save,rotorBoost:999}),false);
  assert.deepEqual(snapshotGame(),save);
  const old:any=structuredClone(save);
  delete old.corridorReadyTurn;delete old.rotorAngle;delete old.rotorBoost;
  delete old.shot.projectiles[0].touchingSolids;delete old.shot.projectiles[0].guided;
  assert.ok(restoreGame(old));
  assert.equal(state.corridorReadyTurn,1);
  assert.equal(state.rotorBoost,0);
  assert.equal(state.rotorAngle,content.arena.rotor.initialAngle);
});
