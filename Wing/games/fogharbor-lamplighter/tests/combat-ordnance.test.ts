import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../src/data.ts';
import { step } from '../src/rules.ts';
import { snapshot, restore } from '../src/state.ts';
import { idle, launch, tick } from './fixtures.ts';

function rangeTest(weapon:string, level:number, points:number[][]) {
  const r=launch(160);
  data.moth.speed=0;
  data.rules.knockback=0;
  data.waves[0].rate=0;
  r.owned={[weapon]:level};
  r.cooldowns={[weapon]:0};
  r.foes=points.map(([x,y],i)=>({id:i+1,x,y,hp:250,flash:0,facing:-1,telegraph:0}));
  r.nextId=r.foes.length+1;
  return r;
}

test('the rank II bell expands from 94 to 103.4 with a shell and strikes once inside the ring', () => {
  const r=rangeTest('bell',2,[[97,0],[0,103],[106,0]]);
  r.passives={shell:1,lens:1,dial:1};
  const events=step(tick,idle);
  assert.deepEqual(r.foes.map(f=>f.hp),[223,223,250]);
  assert.ok(Math.abs(events.find(e=>e.type==='attack')!.value!-103.4)<0.001);
  assert.ok(Math.abs(r.cooldowns.bell-1.9*.95)<0.001);
});

test('a first-milestone save picks up empty accessory and ordnance lists and retains facing', () => {
  const r=rangeTest('knife',1,[[-85,0]]);
  r.facing=-1;
  const legacy=JSON.parse(JSON.stringify(snapshot()));
  delete legacy.run.ordnance;
  delete legacy.run.passives;
  delete legacy.run.aimX;
  delete legacy.run.aimY;
  assert.ok(restore(legacy));
  const updated=snapshot().run!;
  assert.deepEqual(updated.passives,{});
  assert.deepEqual(updated.ordnance,[]);
  assert.deepEqual([updated.aimX,updated.aimY],[-1,0]);
  assert.ok(step(tick,idle).some(e=>e.type==='attack' && e.weapon==='knife' && e.x<0));
});

test('returning knife follows the last direction when stopped and hits once on both legs', () => {
  const r=rangeTest('knife',1,[[0,-80],[80,0]]);
  step(tick,{x:0,y:-1});
  r.cooldowns.knife=2;
  assert.equal(r.ordnance[0].kind,'returning');
  const back=step(1.5,idle).filter(e=>e.type==='return');
  assert.equal(back.length,1);
  assert.equal(back[0].weapon,'knife');
  assert.ok(back[0].y < -195);
  assert.deepEqual(r.foes.map(f=>f.hp),[230,250]);
  assert.equal(r.ordnance.length,0);
});

test('a flying nail is restored halfway, then pierces the nearest two aligned bodies', () => {
  const r=rangeTest('nail',1,[[40,0],[80,0],[120,0],[55,40]]);
  step(tick,idle);
  assert.ok(r.ordnance[0].x>0 && r.ordnance[0].x<40);
  const saved=snapshot();
  const events=step(.55,idle);
  assert.deepEqual(r.foes.map(f=>f.hp),[235,235,250,250]);
  const after=snapshot();
  assert.ok(restore(saved));
  assert.deepEqual(step(.55,idle),events);
  assert.deepEqual(snapshot(),after);
});

test('salt fan releases five independent shards at rank III with a sixty degree spread', () => {
  const r=rangeTest('fan',3,[[100,0],[115,66],[115,-66],[0,150]]);
  step(tick,idle);
  assert.equal(r.ordnance.length,5);
  const angles=r.ordnance.map(p=>p.angle).sort((a,b)=>a-b);
  assert.ok(Math.abs(angles[4]-angles[0]-Math.PI/3)<1e-6);
  step(.6,idle);
  assert.deepEqual(r.foes.map(f=>f.hp),[236,236,236,250]);
});

test('the densest cell receives a marked plumb impact after three tenths of a second', () => {
  const r=rangeTest('plumb',1,[[33,20],[155,10],[165,11],[165,24]]);
  step(tick,idle);
  assert.equal(r.ordnance[0].kind,'mark');
  assert.equal(r.ordnance[0].radius,38);
  assert.ok(r.ordnance[0].x>100);
  step(.20,idle);
  assert.ok(r.foes.every(f=>f.hp===250));
  step(.11,idle);
  assert.deepEqual(r.foes.map(f=>f.hp),[250,230,230,230]);
});

test('two rank III wick lights orbit and use one cooldown per enemy', () => {
  const r=rangeTest('wick',3,[[64,0],[-64,0]]);
  step(tick,idle);
  assert.equal(r.ordnance.filter(p=>p.kind==='orbit').length,2);
  assert.deepEqual(r.foes.map(f=>f.hp),[235,235]);
  const start={x:r.ordnance[0].x,y:r.ordnance[0].y};
  step(.1,idle);
  assert.ok(Math.hypot(start.x-r.ordnance[0].x,start.y-r.ordnance[0].y)>10);
  assert.deepEqual(r.foes.map(f=>f.hp),[235,235]);
});

test('the reel places actual nets behind the keeper and damages on separate half-second ticks', () => {
  const r=rangeTest('reel',3,[[-60,0]]);
  step(tick,idle);
  const nets=r.ordnance.filter(p=>p.kind==='net');
  assert.equal(nets.length,2);
  assert.ok(nets.every(p=>p.x<0 && p.duration===2));
  r.cooldowns.reel=5;
  r.foes[0].x=nets[0].x; r.foes[0].y=nets[0].y;
  step(.04,idle);
  const damaged=r.foes[0].hp;
  assert.equal(damaged,236);
  step(.4,idle);
  assert.equal(r.foes[0].hp,damaged);
  step(.15,idle);
  assert.equal(r.foes[0].hp,damaged-14);
  step(1.5,idle);
  assert.equal(r.ordnance.length,0);
});
