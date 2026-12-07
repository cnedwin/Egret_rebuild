import test from 'node:test';
import assert from 'node:assert/strict';
import './fixture.ts';
import { content } from '../src/data.ts';
import { steer } from '../src/autoplay.ts';
import { step } from '../src/rules.ts';
import { emptyState, report, restore, snapshot, startRun, type GameState } from '../src/state.ts';
import { bestStarsTotal } from '../src/ratings.ts';

function walk(s: GameState, hidden: boolean) {
  const types = new Set<string>(), rides = new Set<string>(), moves = new Set<string>();
  let checkpoint: ReturnType<typeof snapshot> | undefined;
  while (s.outcome === 'playing' && s.elapsed < 65) {
    const events = step(s, steer(s, 1, hidden));
    for (const e of events) {
      types.add(e.type);
      if (e.type === 'ride') rides.add(e.id!);
      if (e.type === 'bossStrike') moves.add(e.kind!);
      if (e.type === 'anchor') checkpoint = snapshot(s);
    }
  }
  assert.equal(s.outcome, 'won', s.levelId + '/' + s.heroId + ' at ' + Math.round(s.player.x));
  return {types, rides, moves, checkpoint};
}

test('三侠零天赋各走染楼三场的明暗路线；暗井梭实载过井，折染婆实败才解穗', t => {
  const results = [];
  for (const hero of content.heroes) for (const id of ['gallery','well','hall']) for (const hidden of [false,true]) {
    const s = startRun(hero.id, emptyState(), id);
    assert.equal(s.runStars, 0);
    const run = walk(s, hidden);
    assert.equal(s.pickedIds.length, hidden ? 3 : 2);
    assert.equal(!!s.secretRouteId, hidden);
    assert.equal(run.types.has('secret'), hidden);
    assert.ok(run.checkpoint);
    if (id === 'well') {
      assert.ok(run.rides.has('well-rim'));
      assert.equal(run.rides.has('well-niche'), hidden);
    }
    if (id === 'hall') {
      assert.ok(run.types.has('bossFlip') && run.types.has('bossDeath'));
      assert.ok(run.moves.has('dyer-register'));
      assert.equal(s.boss?.hp, 0);
    }
    // Compare the entire deterministic continuation, including remaining press time,
    // enemies, pickups, talents and the single result commit.
    const resumed = emptyState();
    assert.ok(restore(run.checkpoint, resumed));
    walk(resumed, hidden);
    assert.deepEqual(snapshot(resumed), snapshot(s));
    results.push({level:id, hero:hero.id, hidden, hp:s.player.hp, seconds:+s.elapsed.toFixed(1)});
  }
  t.diagnostic('dye routes ' + JSON.stringify(results));
});

test('从空簿连演六场，正常积星开启第二层天赋；重演三处染楼幕穗不重复入账', t => {
  const s = emptyState(), progression = [];
  const bill = ['drying','bridge','drum','gallery','well','hall'];
  for (const [index, id] of bill.entries()) {
    const priorStars = bestStarsTotal(s);
    startRun(content.heroes[index % 3].id, s, id);
    assert.equal(s.runStars, priorStars);
    walk(s, true);
    assert.deepEqual(s.clearedIds, bill.slice(0,index+1));
    assert.equal(report(s).outcome, index === content.levels.length - 1 ? 'won' : 'playing');
    assert.equal(s.wickBook[id].length, 3);
    progression.push(bestStarsTotal(s));
  }
  assert.ok(bestStarsTotal(s) >= 12);
  assert.equal(report(s).unlockedTalentCount, 6);
  const wicks = structuredClone(s.wickBook);
  for (const id of bill.slice(3)) {
    const best = s.bestStars[id], stars = bestStarsTotal(s);
    startRun('needle', s, id);
    assert.ok(s.runStars >= 12);
    walk(s, false);
    assert.deepEqual(s.clearedIds, bill);
    assert.deepEqual(s.wickBook, wicks);
    assert.equal(s.bestStars[id], Math.max(best, s.lastRating!.stars));
    assert.equal(bestStarsTotal(s), stars + s.lastRating!.gained);
  }
  t.diagnostic('six-stage stamps ' + JSON.stringify(progression));
});
