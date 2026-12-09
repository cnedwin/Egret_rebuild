import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceArts } from '../src/arts.ts';
import { step } from '../src/rules.ts';
import { newProfile, restore, snapshot, report } from '../src/state.ts';
import { ant, content as c, start, still } from './fixture.ts';

test('同一步的真实击杀逐笔过 8、24、64 连斩；108 步含边界，109 步断，停表不减', () => {
  const r = start();
  r.tick = 100;
  const thresholds = c.rules.comboThresholds, highest = thresholds.at(-1)!;
  const expiry = r.tick + Math.round(c.rules.comboSeconds*c.rules.ticksPerSecond);
  const targets = Array.from({length:highest}, (_, i) => ({...ant(i+1,r.x+1,r.z),hp:1}));
  r.enemies = targets;
  const events: import('../src/combat.ts').CombatEvent[] = [];
  advanceArts(r,c,events);
  const kills = events.filter(e => e.kind === 'kill');
  assert.equal(kills.length,highest);
  for (const [tier,threshold] of thresholds.entries()) {
    assert.deepEqual([kills[threshold-2].combo,kills[threshold-2].comboTier],[threshold-1,tier]);
    assert.deepEqual([kills[threshold-1].combo,kills[threshold-1].comboTier],[threshold,tier+1]);
  }
  assert.equal(r.marks.length,r.defeated);
  assert.equal(r.marks[0].radius,c.rules.ordinaryInkRadius);
  assert.equal(r.comboUntil,expiry);
  r.tick = expiry;
  r.enemies = [{...ant(80,r.x+1,r.z),kind:'elite',hp:1}]; r.artReady.brush=0;
  advanceArts(r,c,[]);
  assert.deepEqual([r.combo,r.comboTier,r.marks.at(-1)!.radius],[highest+1,thresholds.length,c.rules.eliteInkRadius]);
  r.offers=['brush'];
  step(r,c,still);
  assert.equal(r.tick,expiry);
  r.offers=[];
  r.tick=r.comboUntil;
  step(r,c,still);
  assert.deepEqual([r.combo,r.comboTier,r.bestCombo],[0,0,highest+1]);
  r.enemies=[{...ant(81,r.x+1,r.z),kind:c.boss.id,hp:1}]; r.artReady.brush=0;
  advanceArts(r,c,[]);
  assert.deepEqual([r.combo,r.bestCombo,r.marks.at(-1)!.radius,r.outcome],[1,highest+1,c.rules.bossInkRadius,'won']);
  assert.equal(report(r,newProfile(c)).inkMarks,r.defeated);
  const saved=snapshot(r,newProfile(c));
  assert.ok(saved.run!.marks.every(m=>Array.isArray(m) && m.length===4 && m.every(Number.isInteger)));
  assert.deepEqual(restore(saved).run,r);
});

test('续战的两笔墨花留在各自落点，连斩继续累计', () => {
  const r=start();
  r.tick=100;
  r.enemies=[{...ant(4,r.x+1,r.z),hp:1}];
  advanceArts(r,c,[]);
  const first = {...r.marks[0]};
  const copy=restore(snapshot(r,newProfile(c))).run!;
  copy.tick+=48;
  copy.enemies=[{...ant(5,r.x+2,r.z),hp:1}];
  advanceArts(copy,c,[]);
  assert.equal(copy.defeated,2);
  assert.equal(copy.bestCombo,2);
  assert.deepEqual(copy.marks[0],first);
  assert.equal(copy.marks[1].x,r.x+2);
});
