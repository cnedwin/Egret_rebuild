import test from 'node:test';
import assert from 'node:assert/strict';
import './fixture.ts';
import { content } from '../src/data.ts';
import { emptyState, report, restore, snapshot, startRun, type GameState } from '../src/state.ts';
import { step } from '../src/rules.ts';
import { steer } from '../src/autoplay.ts';

function perform(s: GameState, hidden: boolean, seed = 1) {
  const events = new Set<string>(), rides = new Set<string>();
  let anchor: ReturnType<typeof snapshot> | undefined;
  while (s.outcome === 'playing' && s.elapsed < 80) {
    const input = steer(s, seed, hidden);
    for (const e of step(s, input)) {
      events.add(e.type);
      if (e.type === 'ride') rides.add(e.id!);
      if (e.type === 'anchor') anchor = snapshot(s);
    }
  }
  const label = s.heroId + '/' + s.levelId + '/' + (hidden ? '暗' : '明');
  assert.equal(s.outcome, 'won', label + ' x=' + Math.round(s.player.x) + ' y=' + Math.round(s.player.y));
  assert.equal(s.pickedIds.length, hidden ? 3 : 2, label);
  return {events, rides, anchor};
}

test('三位零天赋领演各走九关的明暗两线，终场实败三个首领', t => {
  assert.equal(content.levels.length, 9);
  let routes = 0;
  for (const hero of content.heroes) for (const level of content.levels) for (const hidden of [false,true]) {
    const s = startRun(hero.id, emptyState(), level.id);
    assert.equal(s.runStars, 0);
    const run = perform(s, hidden);
    assert.equal(!!s.secretRouteId, hidden, level.id);
    if (level.arena) {
      assert.ok(run.events.has('bossFlip') && run.events.has('bossDeath'), level.id);
      assert.equal(s.boss?.hp, 0);
    }
    if (level.act === 'sky') {
      assert.ok(run.anchor);
      const resumed = emptyState();
      assert.ok(restore(run.anchor, resumed));
      perform(resumed, hidden);
      assert.deepEqual(snapshot(resumed), snapshot(s));
    }
    if (level.id === 'walk') {
      assert.ok(run.rides.has('walk-warp'));
      assert.equal(run.rides.has('walk-bobbin'), hidden);
    }
    routes++;
  }
  t.diagnostic('routes ' + JSON.stringify({heroes:3, stages:9, routes}));
});

test('三幕连演以二十七枚不同灯芯谢幕，重演明路保留原星与芯簿', () => {
  const s = emptyState();
  for (const [i, level] of content.levels.entries()) {
    startRun(content.heroes[i % 3].id, s, level.id);
    perform(s, true);
    assert.equal(report(s).outcome, i === 8 ? 'won' : 'playing');
    assert.deepEqual(s.clearedIds, content.levels.slice(0,i+1).map(l => l.id));
  }
  const book = structuredClone(s.wickBook), marks = {...s.bestStars};
  assert.equal(new Set(Object.values(book).flat()).size, 27);
  for (const level of content.levels) {
    startRun('needle', s, level.id);
    perform(s, false);
    assert.equal(s.bestStars[level.id], Math.max(marks[level.id], s.lastRating!.stars));
  }
  assert.deepEqual(s.wickBook, book);
  assert.equal(s.clearedIds.length, 9);
});

test('换角补星后九场可各得三星，读回满星幕表仍是二十七星、六项天赋', () => {
  const s = emptyState();
  for (const level of content.levels) {
    for (const hero of content.heroes) {
      startRun(hero.id, s, level.id);
      perform(s, true, 0);
      if (s.bestStars[level.id] === 3) break;
    }
    assert.equal(s.bestStars[level.id], 3, level.id);
  }
  const loaded = emptyState();
  assert.ok(restore(snapshot(s), loaded));
  assert.deepEqual(loaded.bestStars, s.bestStars);
  assert.equal(report(loaded).bestStarsTotal, 27);
  assert.equal(report(loaded).unlockedTalentCount, 6);
});
