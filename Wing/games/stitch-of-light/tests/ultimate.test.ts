import { content, heroOf, ultimateOf } from '../src/data.ts';
import { DT } from '../src/movement.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh } from './fixture.ts';
import { hurt, step } from '../src/rules.ts';
import { emptyState, report, restore, snapshot } from '../src/state.ts';
import { advanceUltimate, startUltimate, trioMotion } from '../src/ultimate.ts';
import type { FrameEvent } from '../src/rules.ts';

test('不足百点不能发动；持续按住不会偷用刚充满的灯；发动只支付一次', () => {
  const s = fresh();
  s.player.energy = content.rules.combat.maxEnergy - 1;
  assert.equal(step(s, {move:0, ultimate:true}).length, 0);
  assert.equal(s.lastUltimateId, '');
  s.player.energy = content.rules.combat.maxEnergy;
  step(s, {move:0, ultimate:true});
  assert.equal(s.player.energy, content.rules.combat.maxEnergy);
  step(s, {move:0});
  const events = step(s, {move:-1, ultimate:true, heavy:true});
  assert.deepEqual(events.map(e => e.type), ['ultimate']);
  assert.equal(s.player.energy, 0);
  assert.equal(s.player.attack, null);
  assert.equal(s.ultimate?.facing, -1);
  assert.equal(report(s).lastUltimateId, heroOf(s.heroId).ultimateId);
});

for (const lead of content.heroes) {
  const hero = lead.id;
  const art = content.ultimates.find(row => row.id === lead.ultimateId)!;
  const {id:name, front, back, height, pulses} = art;
  const paid = pulses.map(hit => hit.damage);
  test(name + '：三拍在第 17/30/42 帧命中，盾后、空中和背面严格按剪纹判定', () => {
    const s = fresh(hero), log: FrameEvent[] = [], source = s.foes[0];
    s.player.energy = content.rules.combat.maxEnergy;
    s.player.x = 700;
    s.player.y = 400;
    const base = {...source, kind: 'fold', intent:'guard' as const, hp:400, maxHp:400};
    s.foes = [
      {...base,id:'near',x:700-front,y:400-height,facing:1},
      {...base,id:'too-far',x:700-front-50,y:400},
      {...base,id:'too-high',x:700,y:400-height-1},
      {...base,id:'too-low',x:700,y:500},
      {...base,id:'rear',x:700+back+50,y:400},
      {...base,id:'scrap',x:680,y:400,hp:1}
    ];
    if (back) s.foes.push({...base,id:'behind',x:700+back,y:400});
    startUltimate(s, -1, log);
    assert.equal(s.ultimate?.id, name);
    const frames: number[] = [];
    for (let frame = 1; frame <= Math.ceil(art.duration / DT); frame++) {
      const tick: FrameEvent[] = [];
      advanceUltimate(s, tick);
      if (tick.some(e => e.type === 'trioHit' && e.id === 'near')) frames.push(frame);
      log.push(...tick);
    }
    assert.deepEqual(frames, pulses.map(hit => Math.ceil(hit.at / DT)));
    assert.deepEqual(log.filter(e => e.type === 'trioHit' && e.id === 'near').map(e => e.amount), paid);
    if (back) assert.equal(log.filter(e => e.type === 'trioHit' && e.id === 'behind').length, 3);
    assert.deepEqual(s.foes.slice(1,5).map(f => f.hp), [400,400,400,400]);
    assert.equal(log.filter(e => e.type === 'trioShred').length, 1);
    assert.equal(s.foes[5].intent, 'dead');
    assert.equal(s.player.energy, 0);
    assert.equal(s.ultimate, null);
  });
}

test('原位受护 0.72 秒，之后可以受击；1.10 秒还杆，敌人和时钟一直推进', () => {
  const s = fresh(), startX = s.player.x, startY = s.player.y, enemyX = s.foes[0].x;
  s.player.energy = content.rules.combat.maxEnergy;
  for (let i=0; i<43; i++) step(s, {move:1, ultimate:i===0, jump:true, light:true});
  hurt(s, 9, -1);
  assert.equal(s.player.hp, s.player.maxHp);
  step(s, {move:1});
  hurt(s, 9, -1);
  assert.equal(s.player.hp, s.player.maxHp - 9);
  for (let i=44; i<66; i++) step(s, {move:1});
  assert.equal(s.ultimate, null);
  assert.equal(s.ticks, 66);
  assert.notEqual(enemyX, s.foes[0].x);
  assert.deepEqual([s.player.x,s.player.y], [startX,startY]);
  step(s, {move:1});
  assert.notEqual(s.player.x, startX);
});

test('两拍之间续演不会再次扣能或重复命中', () => {
  const s = fresh();
  s.foes[0].x = s.foes[0].homeX = s.player.x+35;
  s.foes[0].hp = 120;
  s.player.energy = content.rules.combat.maxEnergy;
  for (let i=0; i<20; i++) step(s, {move:0, ultimate:i===0});
  assert.equal(s.ultimate?.nextHit, 1);
  const saved = snapshot(s), resumed = emptyState();
  assert.ok(restore(saved, resumed));
  for (let i=20; i<66; i++) assert.deepEqual(step(s,{move:0}),step(resumed,{move:0}));
  assert.deepEqual(s, resumed);
});

test('减少动态效果时，三影改为定点剪影，落纸数量减少', () => {
  const full = trioMotion(false), calm = trioMotion(true);
  assert.ok(full.travel && !calm.travel);
  assert.ok(calm.chips > 0 && calm.chips < full.chips);
});
