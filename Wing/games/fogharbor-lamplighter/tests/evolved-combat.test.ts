import test from 'node:test';
import assert from 'node:assert/strict';
import { launch } from './fixtures.ts';
import { fire, releaseEvolvedFirst } from '../src/combat.ts';
import { evolutionFor } from '../src/data.ts';
import { buildIndex } from '../src/spatial.ts';
import { runStats } from '../src/stats.ts';
import type { CombatEvent } from '../src/rules.ts';
import type { Point } from '../src/state.ts';

function setup(weapon:string, coordinates:number[][]) {
  const r=launch(),evo=evolutionFor(weapon)!;
  r.owned={[weapon]:5};r.evolved={[weapon]:evo.id};r.evolutionQueue=[];
  r.foes=coordinates.map(([x,y],i)=>({id:i+1,x,y,hp:5000,telegraph:0,flash:0,facing:1}));
  r.nextId=r.foes.length+1;
  const events:CombatEvent[]=[],hits:{target:number;damage:number;origin:Point}[]=[];
  const strike:Parameters<typeof fire>[4]=(_run,f,damage,origin)=>{
    f.hp-=damage;hits.push({target:f.id,damage,origin:{x:origin.x,y:origin.y}});
  };
  const advance=(dt:number)=>{r.time+=dt;buildIndex(r);fire(r,dt,runStats(r),events,strike)};
  return {r,evo,hits,events,advance,first:()=>releaseEvolvedFirst(r,weapon,runStats(r),events,strike)};
}

test('Harbor Grid strikes at most twelve distinct links for 45, with a 0.62-second cooldown',()=>{
  const v=setup('wire',Array.from({length:15},(_,i)=>[20+i*40,0]));
  v.advance(0);
  assert.deepEqual(v.hits.map(h=>h.target),Array.from({length:12},(_,i)=>i+1));
  assert.ok(v.hits.every(h=>h.damage===45));
  assert.equal(v.r.cooldowns.wire,.62);
});

test('Harbor Echo strikes at radius 175 twice, with a 0.16-second interval',()=>{
  const v=setup('bell',[[174,0],[176,0]]);v.advance(0);
  assert.deepEqual(v.hits.map(h=>[h.target,h.damage]),[[1,48]]);
  v.advance(.15);assert.equal(v.hits.length,1);
  v.advance(.01);assert.deepEqual(v.hits.map(h=>[h.target,h.damage]),[[1,48],[1,48]]);
  assert.equal(v.events.filter(e=>e.type==='attack').length,2);
});

test('Twin Returning Sails strike both directions on departure and return, eight targets per leg',()=>{
  const v=setup('knife',[[65,0],[-65,0]]);v.first();
  assert.deepEqual(v.r.ordnance.map(o=>[Math.sign(Math.cos(o.angle)),o.remaining,o.pierce]),[[1,260,8],[-1,260,8]]);
  v.r.cooldowns.knife=10;
  for(let i=0;i<51;i++)v.advance(1/30);
  assert.deepEqual(v.hits.map(h=>[h.target,h.damage]),[[1,38],[2,38],[1,38],[2,38]]);
});

test('the four Ninefold Lantern lamps circle on two distinct tracks and share their 0.45-second contact timer',()=>{
  const v=setup('wick',[[70,0]]);v.advance(0);
  assert.deepEqual(v.r.ordnance.map(o=>[o.remaining,o.interval,o.damage]),[[70,.45,32],[105,.45,32],[70,.45,32],[105,.45,32]]);
  assert.equal(v.hits.length,1);v.advance(.01);assert.equal(v.hits.length,1);
});

test('Keel Spikes run in two parallel lanes, each piercing twelve at 52 damage',()=>{
  const v=setup('nail',Array.from({length:14},(_,i)=>[20+i*19,0]));v.advance(0);
  assert.deepEqual(v.r.ordnance.map(o=>[o.y,o.angle,o.remaining,o.pierce]),[[-8,0,360,12],[8,0,360,12]]);
  for(let i=0;i<24;i++)v.advance(1/30);
  assert.equal(v.hits.length,24);assert.ok(v.hits.every(h=>h.damage===52));
  assert.equal(new Set(v.hits.map(h=>h.target)).size,12);
});

test('Frostleaf Fan scatters nine independently piercing leaves across sixty degrees',()=>{
  const v=setup('fan',[[40,0],[80,0],[120,0],[160,0]]);v.advance(0);
  const leaves=v.r.ordnance;
  assert.equal(leaves.length,9);
  assert.ok(Math.abs(leaves[8].angle-leaves[0].angle-Math.PI/3)<1e-8);
  assert.ok(leaves.every(o=>o.pierce===3 && o.remaining===220 && o.damage===30));
  for(let i=0;i<23;i++)v.advance(1/30);
  assert.ok(v.hits.some(h=>h.target===3));
});

test('Starfall Dock hits the three densest distinct cells and uses only the available cells',()=>{
  const v=setup('plumb',[[40,0],[44,0],[80,0],[150,0],[225,0]]);v.advance(0);
  assert.deepEqual(v.r.ordnance.map(o=>[o.x,o.y,o.radius]),[[42,0,64],[80,0,64],[150,0,64]]);
  v.advance(.30);assert.ok(v.hits.length>=3 && v.hits.every(h=>h.damage===65));
  const single=setup('plumb',[[45,0],[49,0]]);single.advance(0);assert.equal(single.r.ordnance.length,1);
});

test('Silver Tide Nets lay two 76-radius patches fore and aft for three seconds, pulsing every 0.45',()=>{
  const v=setup('reel',[[80,0],[-80,0]]);v.advance(0);
  assert.deepEqual(v.r.ordnance.map(o=>[o.x,o.radius,o.duration,o.interval]),[[-76,76,3,.45],[76,76,3,.45]]);
  assert.deepEqual(v.hits.map(h=>[h.target,h.damage]),[[2,28],[1,28]]);
  v.advance(.44);assert.equal(v.hits.length,2);v.advance(.01);assert.equal(v.hits.length,4);
});
