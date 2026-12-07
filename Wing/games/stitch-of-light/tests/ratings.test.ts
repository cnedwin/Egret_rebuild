import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh, run } from './fixture.ts';
import { content } from '../src/data.ts';
import { recordVictory } from '../src/ratings.ts';
import { currentLevel, emptyState, report, restore, snapshot, startRun, type GameState } from '../src/state.ts';
import { hurt, step } from '../src/rules.ts';
import { steer } from '../src/autoplay.ts';

// Advance the real finish trigger at a chosen boundary tick, retaining just this run's collected IDs.
function finish(s: GameState, ticks: number, damage: number, picked: string[]) {
  s.ticks = ticks - 1;
  s.damageTaken = damage;
  s.pickedIds = picked;
  Object.assign(s.player, currentLevel(s).goal);
  assert.equal(step(s, { move: 0 }).filter(e => e.type === 'win').length, 1);
  return s.lastRating!;
}

test('从明路的二星灯签重演晾签巷，掀帘拿第三芯，只补一印且续演不重穿线', () => {
  const s = fresh();
  for (const secret of [false, true]) {
    if (secret) startRun('needle', s, 'drying');
    while (s.outcome === 'playing' && s.elapsed < 32) step(s, steer(s, 1, secret));
    assert.equal(s.outcome, 'won');
    assert.equal(s.lastRating?.stars, secret ? 3 : 2);
    assert.equal(s.lastRating?.gained, secret ? 1 : 2);
    const saved = snapshot(s);
    assert.ok(restore(saved, s));
    assert.equal(report(s).unlockedTalentCount, 3);
    assert.equal(report(s).bestStarsTotal, secret ? 3 : 2);
    assert.equal(s.wickBook.drying.length, secret ? 3 : 2);
  }
});

test('三个达标条件的八种组合：到穗一星，任意两项二星，三项三星，恰好到线也算', () => {
  for (let bits = 0; bits < 8; bits++) {
    const s = fresh(), level = currentLevel(s);
    const rule = content.ratings.find(r => r.levelId === level.id)!;
    const timeMet = !!(bits & 1), damageMet = !!(bits & 2), wicksMet = !!(bits & 4);
    const ticks = rule.seconds * 60 + Number(!timeMet), damage = rule.damage + Number(!damageMet);
    const picked = level.wicks.slice(0, wicksMet ? 3 : 2).map(w => w.id);
    const r = finish(s, ticks, damage, picked);
    const count = Number(timeMet) + Number(damageMet) + Number(wicksMet);
    assert.deepEqual([r.timeMet, r.damageMet, r.wicksMet], [timeMet, damageMet, wicksMet]);
    assert.equal(r.stars, [1, 1, 2, 3][count]);
    assert.equal(r.seconds, s.elapsed);
    assert.equal(r.damage, damage);
    assert.equal(r.wicks, picked.length);
    assert.equal(r.gained, r.stars);
    assert.equal(report(s).bestStarsTotal, r.stars);
  }
});

test('重演新高只记差额，重读结算及较低评价均不发星；暗芯在永久芯册独立累积', () => {
  const s = fresh(), level = currentLevel(s), wicks = level.wicks.map(w => w.id);
  const rule = content.ratings.find(row => row.levelId === level.id)!;
  const late = rule.seconds * 60 + 1, hurtMore = rule.damage + 1;
  assert.equal(finish(s, late, hurtMore, [wicks[0], wicks[2]]).stars, 1);
  startRun('anvil', s, level.id);
  assert.equal(s.lastRating, null);
  assert.equal(finish(s, 60, 0, [wicks[1]]).stars, 2);
  assert.equal(s.lastRating!.gained, 1);
  assert.equal(s.lastRating!.wicksMet, false);
  assert.deepEqual(s.wickBook[level.id], wicks);
  startRun('reed', s, level.id);
  assert.equal(finish(s, 60, 0, wicks).gained, 1);
  const saved = snapshot(s), resumed = emptyState();
  assert.ok(restore(saved, resumed));
  assert.deepEqual(resumed, s);
  recordVictory(resumed, level);
  assert.deepEqual(step(resumed, { move: 0 }), []);
  assert.deepEqual(snapshot(resumed), saved);
  for (const [damage, expected] of [[0, 3], [hurtMore, 1]]) {
    startRun('needle', resumed, level.id);
    const earned = finish(resumed, damage ? late : 60, damage, damage ? [] : wicks);
    assert.equal(earned.previousBest, 3);
    assert.equal(earned.stars, expected);
    assert.equal(earned.gained, 0);
    assert.equal(resumed.bestStars[level.id], 3);
    assert.deepEqual(resumed.wickBook[level.id], wicks);
  }
});

test('实际游入暗帘取芯后通关才装订；失手及中场续演不会提前结算', () => {
  const victory = run('needle', 0).s, level = currentLevel(victory);
  const route = content.secrets.find(r => r.levelId === level.id)!;
  assert.equal(victory.outcome, 'won');
  assert.equal(victory.secretRouteId, route.id);
  assert.ok(victory.wickBook[level.id].includes(route.wickId));
  const s = fresh(), resumed = emptyState();
  s.pickedIds = [route.wickId];
  assert.ok(restore(snapshot(s), resumed));
  recordVictory(resumed, level);
  assert.deepEqual(resumed.wickBook, {});
  hurt(resumed, resumed.player.hp, 0);
  assert.equal(resumed.outcome, 'lost');
  recordVictory(resumed, level);
  assert.equal(resumed.lastRating, null);
  assert.equal(report(resumed).bestStarsTotal, 0);
  startRun('reed', resumed, level.id);
  assert.deepEqual(resumed.pickedIds, []);
  assert.deepEqual(resumed.wickBook, {});
});

test('布景 revision 变化时从关头恢复并保留已得星印和灯芯', () => {
  const s = fresh(), level = currentLevel(s);
  finish(s, 60, 0, level.wicks.map(w => w.id));
  const changed = snapshot(s);
  changed.run.revision--;
  const other = emptyState();
  assert.ok(restore(changed, other));
  assert.equal(other.outcome, 'playing');
  assert.equal(other.player.x, level.start.x);
  assert.equal(other.runStars, 3);
  assert.deepEqual(other.bestStars, s.bestStars);
  assert.deepEqual(other.wickBook, s.wickBook);
  assert.equal(other.lastRating, null);
});
