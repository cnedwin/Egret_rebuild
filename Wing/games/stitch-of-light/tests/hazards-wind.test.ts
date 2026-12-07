import test from 'node:test';
import assert from 'node:assert/strict';
import './fixture.ts';
import { content, type TileQuery } from '../src/data.ts';
import { emptyState, restore, snapshot, startRun } from '../src/state.ts';
import { DT, step } from '../src/rules.ts';
import { inVent, ventAt, ventDrift } from '../src/wind.ts';

const level = content.levels.find(l => l.id === 'eaves')!;
const east = level.vents!.find(v => v.dir === 1)!;
const west = level.vents!.find(v => v.dir === -1)!;
const ground: TileQuery = (_, row) => row >= east.y / level.tileSize ? '#' : '.';
function besideVent(offset: number) {
  const s = startRun('anvil', emptyState(), level.id);
  s.foes = [];
  s.ticks = Math.round((1.55 - east.offset) / DT) - 1;
  s.elapsed = s.ticks * DT;
  Object.assign(s.player, {x: east.x + offset, y: east.y, grounded: true});
  return s;
}

test('风闸闭拢 1.10 秒，亮牙 0.45 秒，吹 0.80 秒，关内错峰循环', () => {
  const v = {...east, offset: 0};
  for (const [time, phase] of [[0,'closed'],[1.099,'closed'],[1.10,'warn'],[1.549,'warn'],
    [1.55,'blow'],[2.349,'blow'],[2.35,'closed']] as const) {
    assert.equal(ventAt(v,time).phase,phase);
    assert.equal(ventAt(v,time).cycle, time >= 2.35 ? 1 : 0);
  }
  assert.deepEqual(ventAt(east,1),ventAt(v,1+east.offset));
  assert.notDeepEqual(ventAt(east,.5),ventAt(west,.5));
});

test('风道内顺向平移 160 单位每秒，跳高、背风和闭闸时安全，风不能推人穿墙', () => {
  for (const v of [east,west]) {
    const foot = {x:v.x + v.dir * 44, y:v.y}, t = 1.7 - v.offset;
    assert.equal(ventDrift(level,foot,t),v.dir*160);
    assert.equal(inVent(v,foot,true),false);
    assert.equal(ventDrift(level,{...foot,y:v.y-65},t),0);
    assert.equal(ventDrift(level,{...foot,x:v.x-v.dir*24},t),0);
    assert.equal(ventDrift(level,foot,.02),0);
  }
  const s = besideVent(44), startX = s.player.x;
  for(let i=0;i<12;i++) step(s,{move:0},ground);
  assert.ok(Math.abs(s.player.x-startX-32)<1e-6);
  assert.equal(s.player.vx,0);
  assert.equal(s.damageTaken,0);
  const wallX = Math.ceil((startX + 12) / level.tileSize) * level.tileSize;
  const blocked = besideVent(wallX-east.x-content.rules.motion.width/2);
  for(let i=0;i<12;i++) step(blocked,{move:0},(col,row)=>
    col===wallX/level.tileSize ? '#' : ground(col,row));
  assert.equal(blocked.player.x,wallX-content.rules.motion.width/2);
});

test('同一阵风的牙齿只伤 12 一次，续演保留闸相和接触记录，下一阵重新生效', () => {
  const s = besideVent(0);
  const first = step(s,{move:0},ground);
  assert.equal(first.find(e=>e.type==='hurt')?.amount,12);
  const saved = snapshot(s), copy = emptyState();
  assert.equal(restore(saved,copy),true);
  assert.deepEqual(ventAt(east,copy.elapsed),ventAt(east,s.elapsed));
  for(const run of [s,copy]) {
    run.player.x=east.x;
    run.player.invulnerable=0;
    step(run,{move:0},ground);
    assert.equal(run.damageTaken,12);
    run.ticks+=Math.round(2.35/DT)-1;
    run.player.x=east.x;
    step(run,{move:0},ground);
    assert.equal(run.damageTaken,24);
  }
  assert.deepEqual(s,copy);
});

test('迎风闪避使用现有无敌窗；风道只横推，掠过牙顶不会掉血', () => {
  const dodging = besideVent(0);
  step(dodging,{move:1,dodge:true},ground);
  assert.equal(dodging.damageTaken,0);
  const jumper=besideVent(0);
  Object.assign(jumper.player,{y:east.y-42,grounded:false});
  step(jumper,{move:0},ground);
  assert.equal(jumper.damageTaken,0);
  assert.ok(jumper.player.x > east.x);
});
