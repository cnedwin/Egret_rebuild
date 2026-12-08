import test from 'node:test';
import assert from 'node:assert/strict';
import './fixture.ts';
import { content } from '../src/data.ts';
import { previewPacing, steer } from '../src/autoplay.ts';
import { DT, step } from '../src/rules.ts';
import { emptyState, report, startRun } from '../src/state.ts';

test('鼓腹门六条合法通路：三侠各走正路与暗线，看完双沿、合剪第二卒、击败守将才过门', t => {
  const routes = [];
  for (const hero of content.heroes) for (const secret of [false, true]) {
    const s = startRun(hero.id, emptyState(), 'drum'), pace = previewPacing();
    const sequence: string[] = [];
    let strikes = 0, realSeconds = 0, flipAt = -1;
    while (s.outcome === 'playing' && s.elapsed < 48) {
      const input = steer(s, 1, secret), energy = s.player.energy;
      if (input.ultimate) {
        assert.equal(energy, 100);
        assert.ok(s.boss?.moveId === 'drum-double' && s.boss.intent === 'recover' || s.boss?.moveId === 'drum-wind');
        assert.equal(strikes, 2);
      }
      const events = step(s, input), speed = pace(s, events);
      realSeconds += DT / speed;
      for (const e of events) {
        if (e.type === 'bossFlip') { flipAt = s.elapsed; sequence.push('flip'); }
        if (e.type === 'bossStrike' && e.kind === 'drum-double' && !s.lastUltimateId) strikes++;
        if (e.type === 'ultimate') sequence.push('cast');
        if (e.type === 'trioShred' && e.id === 'drum/peg-2') sequence.push('shred');
        if (e.type === 'bossDeath' || e.type === 'win') sequence.push(e.type);
      }
      if (flipAt >= 0 && s.elapsed < flipAt + 1.2) assert.equal(speed, 1);
    }
    assert.equal(s.outcome, 'won', hero.id + '/' + secret + ' at ' + Math.round(s.player.x));
    assert.deepEqual(sequence, ['flip', 'cast', 'shred', 'bossDeath', 'win']);
    assert.equal(s.boss?.hp, 0);
    assert.equal(!!s.secretRouteId, secret);
    assert.equal(s.pickedIds.length, secret ? 3 : 2);
    routes.push({hero:hero.id, secret, seconds:+s.elapsed.toFixed(2), preview:+realSeconds.toFixed(2), hp:s.player.hp});
  }
  t.diagnostic('drum routes ' + JSON.stringify(routes));
});

test('首幕巡演逐关轮换领演，三关共用通关簿，鼓门胜利才记首幕谢场', t => {
  const s = emptyState(), results = [], casts = new Set();
  let previewSeconds = 0;
  for (const [i, id] of ['drying','bridge','drum'].entries()) {
    const hero = content.heroes[i], pace = previewPacing();
    startRun(hero.id, s, id);
    while (s.outcome === 'playing' && s.elapsed < 48) {
      const events = step(s, steer(s));
      if (events.some(e => e.type === 'ultimate')) casts.add(s.lastUltimateId);
      previewSeconds += DT / pace(s, events);
    }
    assert.equal(s.outcome, 'won', id);
    assert.equal(report(s).outcome, 'playing');
    results.push(id);
    assert.deepEqual(s.clearedIds, results);
  }
  assert.equal(casts.size, 3);
  assert.ok(previewSeconds < 22, String(previewSeconds));
  t.diagnostic('act one ' + JSON.stringify({casts:[...casts], playSeconds:+previewSeconds.toFixed(2)}));
});
