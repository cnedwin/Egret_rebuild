import test from 'node:test';
import assert from 'node:assert/strict';
import './fixture.ts';
import { content } from '../src/data.ts';
import { emptyState, startRun, report } from '../src/state.ts';
import { shuttleAt } from '../src/movement.ts';
import { step } from '../src/rules.ts';
import { steer } from '../src/autoplay.ts';

test('两关正路与暗线：三侠零天赋以相同玩家动作过关，明路两芯、暗线三芯', t => {
  let clears=0, rides=0, returns=0;
  for (const id of ['drying','bridge']) for (const hidden of [false,true]) for (const hero of content.heroes) {
    const s=startRun(hero.id,emptyState(),id);
    if (id==='bridge') s.clearedIds.push('drying');
    const events=new Set<string>();
    let rideFrames=0;
    while(s.outcome==='playing' && s.elapsed<40) {
      for(const e of step(s,steer(s,1,hidden))) events.add(e.type);
      if (s.ridingMechanismId) rideFrames++;
    }
    assert.equal(s.outcome,'won',hero.id+'/'+id);
    assert.equal(report(s).outcome, 'playing');
    assert.equal(s.pickedIds.length,hidden?3:2);
    assert.equal(!!s.secretRouteId,hidden);
    assert.equal(s.discoveredIds.length,hidden?1:0);
    assert.equal(events.has('secret'),hidden);
    assert.ok(s.player.grounded && s.player.y===448);
    if (id==='bridge') {
      for(const e of ['ride','dodge','guardBreak','warning','shot']) assert.ok(events.has(e),e);
      assert.ok(rideFrames>=12,'The shuttle physically carries the player');
      assert.equal(s.ridingMechanismId,'');
      rides++;
    }
    if (hidden) returns++;
    clears++;
  }
  t.diagnostic('routes '+JSON.stringify({clears, rides, hiddenReturns:returns}));
});

test('梭台两端停 0.25 秒，1.20 秒横移 96，往返周期 2.90 秒', () => {
  const deck=content.levels.find(l=>l.id==='bridge')!.shuttles![0];
  for (const [time,dx] of [[0,0],[.25,0],[.85,48],[1.45,96],[1.7,96],[2.3,48],[2.9,0]]) {
    assert.ok(Math.abs(shuttleAt(deck,time).x-deck.x-dx)<1e-7);
  }
});

test('未掀帘不能从暗芯背面领取；重演保留发现记录且须重新穿过入口', () => {
  for (const route of content.secrets) {
    const s=startRun('needle',emptyState(),route.levelId), level=content.levels.find(l=>l.id===route.levelId)!;
    const wick=level.wicks.find(w=>w.id===route.wickId)!;
    for(let attempt=0;attempt<2;attempt++) {
      s.foes=[];
      Object.assign(s.player,{x:wick.x+8,y:wick.y+24});
      step(s,{move:0});
      assert.ok(!s.pickedIds.includes(wick.id));
      Object.assign(s.player,{x:route.entry.x+3,y:route.entry.y+4});
      assert.ok(step(s,{move:0}).some(e=>e.type==='secret'));
      Object.assign(s.player,{x:wick.x,y:wick.y+24});
      assert.ok(step(s,{move:0}).some(e=>e.type==='wick'&&e.id===wick.id));
      startRun(s.heroId,s,route.levelId);
      assert.deepEqual(s.discoveredIds,[route.id]);
      assert.equal(s.secretRouteId,'');
    }
  }
});
