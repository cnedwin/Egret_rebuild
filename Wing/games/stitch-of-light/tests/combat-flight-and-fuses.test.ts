import test from 'node:test';
import assert from 'node:assert/strict';
import { content, enemyOf, type TileQuery } from '../src/data.ts';
import { emptyState, restore, snapshot } from '../src/state.ts';
import { step, type FrameEvent } from '../src/rules.ts';
import { fresh } from './fixture.ts';

const floor: TileQuery = (_x,y)=>y>=14?'#':'.';
function encounter(kind:'moth'|'tassel', dx:number, y=448) {
  const s=fresh(), f=s.foes[0], def=enemyOf(kind);
  s.foes=[f];
  Object.assign(f,{kind,id:'cloth-'+kind,x:480,y,homeX:480,hp:def.hp,maxHp:def.hp,
    intent:kind==='moth'?'perch':'roll',grounded:kind!=='moth'});
  if(kind==='moth') f.flight={homeY:y,from:{x:f.x,y},to:{x:f.x,y}};
  Object.assign(s.player,{x:f.x+dx,y:448,facing:-1});
  return s;
}
function frames(s:ReturnType<typeof fresh>,n:number) {
  const ev:FrameEvent[]=[];
  for(let i=0;i<n;i++)ev.push(...step(s,{move:0},floor));
  return ev;
}
test('六种敌偶有独立配置；缺口蛾在 190 外上下 30，锁定方向 0.48 秒，斜掠 118 后用 0.80 秒回栖',()=>{
  assert.equal(new Set(content.enemies.map(e=>e.id)).size,6);
  const s=encounter('moth',210,371), f=s.foes[0];
  frames(s,27);assert.equal(f.intent,'perch');assert.ok(Math.abs(f.y-401)<.001);
  s.player.x=f.x+120;
  assert.ok(frames(s,1).some(e=>e.type==='warning'));
  const route=structuredClone(f.flight!);
  assert.ok(Math.abs(Math.hypot(route.to.x-route.from.x,route.to.y-route.from.y)-118)<1e-8);
  s.player.x=f.x-220;
  frames(s,28);assert.equal(f.intent,'sight');
  assert.ok(frames(s,1).some(e=>e.type==='foeAttack'));
  assert.deepEqual(f.flight,route);
  frames(s,21);assert.equal(f.intent,'roost');assert.ok(Math.abs(f.x-route.to.x)<.001);
  frames(s,47);assert.equal(f.intent,'roost');frames(s,1);
  assert.equal(f.intent,'perch');assert.ok(Math.abs(f.x-f.homeX)+Math.abs(f.y-371)<.001);
  assert.equal(s.damageTaken,0);
});
test('斜掠只伤 8 一次；描线期间存档再演，伤害、位置和余时逐步一致',()=>{
  const s=encounter('moth',95,387);
  frames(s,12);
  const save=snapshot(s), other=emptyState();
  assert.ok(restore(save,other));assert.deepEqual(frames(other,47),frames(s,47));
  assert.deepEqual(other,s);assert.equal(s.damageTaken,8);
  delete save.run.foes[0].flight;
  assert.equal(restore(save,other),false);
});
test('爆穗在 160 内追赶，以 0.70 秒为引信；爆炸只伤半径 74 内的玩家一次',()=>{
  const s=encounter('tassel',162), f=s.foes[0];frames(s,1);
  assert.equal(f.vx,0);s.player.x=f.x+150;frames(s,1);assert.equal(f.vx,115);
  s.player.x=f.x+40;frames(s,1);
  assert.equal(f.intent,'fuse');
  const here=f.x;frames(s,41);assert.equal(f.x,here);assert.equal(s.damageTaken,0);
  const save=snapshot(s), other=emptyState();assert.ok(restore(save,other));
  assert.deepEqual(frames(other,1),frames(s,1));
  assert.equal(s.damageTaken,17);assert.equal(f.intent,'dead');
  assert.equal(frames(s,120).filter(e=>e.type==='detonate').length,0);
  const escaped=emptyState();assert.ok(restore(save,escaped));escaped.player.x=f.x+75;
  assert.ok(frames(escaped,1).some(e=>e.type==='detonate'));assert.equal(escaped.damageTaken,0);
});
test('引信中用穗针重击打散 20 血爆穗，碎纸后不再爆炸',()=>{
  const s=encounter('tassel',40);
  frames(s,1);assert.equal(s.foes[0].intent,'fuse');
  step(s,{move:0,heavy:true},floor);
  const ev=frames(s,90);
  assert.equal(s.foes[0].hp,0);assert.equal(s.damageTaken,0);
  assert.ok(ev.some(e=>e.type==='death'));assert.ok(!ev.some(e=>e.type==='detonate'));
});
