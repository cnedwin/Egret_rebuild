import test from 'node:test';
import assert from 'node:assert/strict';
import './fixture.ts';
import { content } from '../src/data.ts';
import { previewPacing, steer } from '../src/autoplay.ts';
import { DT, step } from '../src/rules.ts';
import { emptyState, report, startRun } from '../src/state.ts';
import { lampMotion } from '../src/lamp-motion.ts';
import { bossOf, ultimateOf } from '../src/data.ts';

test('整剧连演轮换三侠，九关的状态采样覆盖十五项验收值', t => {
  const run = emptyState(), seen = new Set<string>();
  const samples = new Map<string,Set<unknown>>();
  const flips = new Set<string>();
  function sample() {
    for (const [key,value] of Object.entries(report(run))) {
      if (!samples.has(key)) samples.set(key,new Set());
      samples.get(key)!.add(value);
    }
  }
  sample();
  let frames = 0;
  let firstRide = 0, rideFrames = 0, longestRide = 0;
  for (const [index,level] of content.levels.entries()) {
    startRun(content.heroes[index % 3].id,run,level.id);
    const pace = previewPacing(seen,true);
    let debt = 0, speed = 84;
    while (run.outcome === 'playing' && frames++ < 60*90) {
      debt = Math.min(2,debt + DT*speed);
      while (debt + 1e-9 >= DT && run.outcome === 'playing') {
        debt -= DT;
        const events = step(run,steer(run));
        if (events.some(e => e.type === 'bossFlip')) flips.add(level.id);
        const next = pace(run,events);
        if (next < speed) { speed = next; debt = 0; break; }
        speed = next;
      }
      sample();
      if (index === 1 && run.ridingMechanismId === level.shuttles?.[0]?.id) {
        if (!firstRide) firstRide = frames;
        longestRide = Math.max(longestRide, ++rideFrames);
      } else rideFrames = 0;
    }
    assert.equal(run.outcome,'won',level.id);
  }
  assert.equal(report(run).outcome,'won');
  assert.equal(flips.size,3);
  assert.ok(firstRide > 0 && firstRide * DT < 30, '前 30 秒登上翻花桥梭台');
  assert.ok(longestRide * DT >= 2, '连续两秒的画面都能看到梭台承重');
  const expected = {
    heroId:content.heroes[2].id, farthestColumn:12, jumpsRemaining:0, comboStep:3,
    foeIntent:true, clearedLevels:9, savedAnchorId:true, dodgeCooldown:true,
    ridingMechanismId:true, secretRouteId:true, wicksHeld:3, lastUltimateId:true,
    bossPhase:2, bestStarsTotal:true, unlockedTalentCount:6
  };
  for (const [key,value] of Object.entries(expected)) {
    const observed = samples.get(key)!;
    assert.ok(observed.size > 1,key);
    if (key === 'farthestColumn') assert.ok(Math.max(...Array.from(observed, Number)) >= Number(value),key);
    else if (value === true) assert.ok([...observed].some(Boolean),key);
    else assert.ok(observed.has(value),key);
  }
  t.diagnostic(`九关通关，十五项状态均发生变化，三位首领均翻相；从首关开场 ${(firstRide * DT).toFixed(2)} 秒登上梭台，连续乘坐 ${(longestRide * DT).toFixed(2)} 秒`);
});

test('晾签巷暗檐的第二跳以常速展现，脚离地后真实耗尽两跳', () => {
  const s = startRun('needle', emptyState()), pace = previewPacing();
  let viewed = 0;
  while (s.outcome === 'playing' && s.elapsed < 32) {
    const events = step(s, steer(s));
    const speed = pace(s, events);
    if (!s.player.grounded && s.player.jumpsRemaining === 0 && speed === 1) viewed += DT;
  }
  assert.ok(viewed >= .25, String(viewed));
  assert.equal(s.outcome, 'won');
});

test('整剧排演首分钟：首关合剪入场至少三分之二秒并剪碎敌偶，鼓门灯摆超过正十二度和负九度', t=>{
  const s=emptyState(),seen=new Set<string>();
  let clock=0,castStart=-1,flipStart=-1,entrance=0,flipSeconds=0,shreds=0;
  const shadowAngles:number[]=[];
  for(const [index,level] of content.levels.slice(0,3).entries()){
    startRun(content.heroes[index%3].id,s,level.id);
    const pace=previewPacing(seen,true);
    while(s.outcome==='playing' && s.elapsed<90) {
      const ev=step(s,steer(s)), speed=pace(s,ev);
      if(castStart<0 && ev.some(e=>e.type==='ultimate')) castStart=clock;
      if(flipStart<0 && ev.some(e=>e.type==='bossFlip')) flipStart=clock;
      if(level.id==='drying' && s.ultimate && s.ultimate.age<=ultimateOf(s.ultimate.id).entryEnd) entrance+=DT/speed;
      if(level.id==='drying' && ev.some(e=>e.type==='trioShred')) shreds++;
      if(s.boss?.intent==='flip') {
        const def=bossOf(s.boss.id);
        shadowAngles.push(lampMotion(s.boss.phaseAge,def,false).angle);
        flipSeconds+=DT/speed;
      }
      clock+=DT/speed;
    }
    assert.equal(s.outcome,'won',level.id);
  }
  assert.ok(castStart>=0 && flipStart>castStart && clock<50);
  assert.ok(entrance>=4/6 && flipSeconds>1.5 && shreds>0);
  assert.ok(Math.max(...shadowAngles)>12 && Math.min(...shadowAngles)<-9);
  t.diagnostic('preview '+JSON.stringify({activeSeconds:clock,castStart,flipStart,entrance,flipSeconds,shreds}));
});

test('三位领演都可在首关正常蓄满并剪碎敌偶，常速镜头保留收招与落纸', () => {
  for (const hero of content.heroes) {
    const s = startRun(hero.id, emptyState());
    const pace = previewPacing();
    let castAt = -1, shredded = false;
    while (s.outcome === 'playing' && s.elapsed < 32) {
      const before = s.player.energy;
      const events = step(s, steer(s));
      const scale = pace(s, events);
      if (events.some(e => e.type === 'ultimate')) {
        assert.equal(before, 100);
        assert.equal(s.player.energy, 0);
        assert.equal(s.lastUltimateId, hero.ultimateId);
        castAt = s.elapsed;
      }
      if (events.some(e => e.type === 'trioShred')) shredded = true;
      if (castAt >= 0 && s.elapsed - castAt < 1.2 - DT / 2) assert.equal(scale, 1);
    }
    assert.equal(s.outcome, 'won', hero.id);
    assert.ok(castAt > 0 && shredded, hero.id);
  }
});

test('翻花桥的试玩能在常速下踩住梭台至少 1.2 秒，正常闪过来弹后破盾合剪', () => {
  const s = startRun('reed', emptyState(), 'bridge'), pace = previewPacing();
  let continuousRide = 0, longestRide = 0, dodged = false, openedShield = false, shredded = false;
  while (s.outcome === 'playing' && s.elapsed < 39) {
    const events = step(s, steer(s));
    const scale = pace(s, events);
    if (events.some(e => e.type === 'dodge') && !dodged) { assert.equal(scale, 1); dodged = true; }
    if (events.some(e => e.type === 'guardBreak')) openedShield = true;
    if (events.some(e => e.type === 'trioShred' && e.kind === 'fold')) shredded = openedShield;
    if (s.ridingMechanismId) {
      assert.equal(scale, 1);
      continuousRide += DT;
      longestRide = Math.max(longestRide, continuousRide);
    } else continuousRide = 0;
  }
  assert.ok(dodged && shredded && longestRide >= 1.2);
  assert.equal(s.outcome, 'won');
});
