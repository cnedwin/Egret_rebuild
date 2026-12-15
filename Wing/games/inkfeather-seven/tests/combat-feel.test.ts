import test from 'node:test';
import assert from 'node:assert/strict';
import { flightResponse, hitResponse, heroGesture, turnMoyu, adaptiveTier, battleLayers, impactFor, strikeWindows } from '../src/combatFeel.ts';
import { makeEvent } from '../src/combat.ts';
import { content, start, ant } from './fixture.ts';
import { step } from '../src/rules.ts';

test('first contact fires this frame, numbers still accumulate per target for 100 ms', () => {
  const windows = strikeWindows(content.rules.hitWindowSeconds);
  const labels: number[][] = [], impacts: number[][] = [];
  const drain = (at: number) => windows.flush(at, e => labels.push([e.id, e.amount]),
    (amount, event) => impacts.push([event.id, amount]));
  const hit = (at: number, id: number, n: number) =>
    windows.hit(makeEvent('hit', { x: id, z: 0 }, id, n), at);
  drain(0);
  assert.deepEqual(impacts, []);
  hit(0, 1, 15); hit(0, 2, 22); drain(0);
  assert.deepEqual(impacts, [[2, 22]]);
  hit(.06, 1, 56); drain(.06);
  assert.deepEqual(labels, []);
  drain(.101);
  assert.deepEqual(labels, [[1, 71], [2, 22]]);
  assert.deepEqual(impacts, [[2, 22]]);
  hit(.11, 1, 7); drain(.11); drain(.22);
  assert.deepEqual(impacts, [[2, 22], [1, 7]]);
  assert.deepEqual(labels.at(-1), [1, 7]);
});

test('Moyu takes the short arc, turns consistently at 30/60 Hz and never delays a dash', () => {
  const start = Math.PI - .1, end = -Math.PI + .1;
  const half = turnMoyu(start, end, 1 / 60, false);
  assert.ok(half > start && half < start + .2);
  assert.ok(Math.abs(turnMoyu(half, end, 1 / 60, false) - turnMoyu(start, end, 1 / 30, false)) < 1e-6);
  assert.equal(turnMoyu(start, end, 0, true), end);
});

test('all three hit bands respect the reduced-motion ceiling', () => {
  for (const [i,row] of content.impacts.entries()) {
    const damage = content.impacts[i+1]?.damage ?? row.damage + 100;
    for (const n of [row.damage,damage-1]) {
      assert.deepEqual(impactFor(n,false,content),{shake:row.shake,freeze:row.freeze});
      assert.deepEqual(impactFor(n,true,content),{shake:0,freeze:content.rules.calmFreezeSeconds});
    }
  }
});

test('combat music responds independently to local horde and chain, holding the layer for two quiet seconds', () => {
  const {musicNearby, musicHoldSeconds} = content.rules, combo = content.rules.comboThresholds[1];
  const mix=battleLayers(content.rules);
  assert.equal(mix(.01,musicNearby-1,combo-1,combo),false);
  assert.equal(mix(.02,musicNearby,0,combo),true);
  assert.equal(mix(musicHoldSeconds-.01,0,0,combo),true);
  assert.equal(mix(.01,0,combo,combo),true);
  assert.equal(mix(musicHoldSeconds-.01,0,0,combo),true);
  assert.equal(mix(.02,0,0,combo),false);
});

test('continuous frame pressure lowers one quality tier at a time and healthy frames recover more slowly', () => {
  const tiers = content.qualityTiers, rules = content.rules;
  const highest=tiers.length-1, governor=adaptiveTier(highest,rules);
  assert.ok(highest >= 2 && rules.qualityDropMs > rules.qualityRiseMs && rules.qualityRiseSeconds > rules.qualityDropSeconds);
  for (const [i,tier] of tiers.entries()) {
    assert.ok(tier.pixelRatio>0 && tier.reflectionSize>0 && tier.reflectionInterval>0 && tier.particles>0 && tier.damageLabels>0);
    if (!i) continue;
    const prior=tiers[i-1];
    assert.ok(tier.pixelRatio>prior.pixelRatio && tier.reflectionSize>prior.reflectionSize);
    assert.ok(tier.reflectionInterval<prior.reflectionInterval && tier.particles>prior.particles && tier.damageLabels>prior.damageLabels);
  }
  const phone = adaptiveTier(0,rules,0);
  for (let i=0;i<rules.qualityRiseSeconds*100;i++) phone.update(10);
  assert.equal(phone.index,0);
  const slow=rules.qualityDropMs+1, fast=rules.qualityRiseMs-1, neutral=(rules.qualityDropMs+rules.qualityRiseMs)/2;
  const dropFrames=Math.ceil(rules.qualityDropSeconds*1000/slow), riseFrames=Math.ceil(rules.qualityRiseSeconds*1000/fast);
  const feed=(ms:number,count:number)=>{ for(let i=0;i<count;i++) governor.update(ms); };
  feed(slow,dropFrames-1); feed(neutral,1);
  for (let i=highest;i>0;i--) {
    feed(slow,dropFrames-1); assert.equal(governor.index,i);
    feed(slow,1); assert.equal(governor.index,i-1);
  }
  for(let i=0;i<highest;i++) {
    feed(neutral,riseFrames); assert.equal(governor.index,i);
    feed(fast,riseFrames-1); assert.equal(governor.index,i);
    feed(fast,1); assert.equal(governor.index,i+1);
  }
});

test('a flinch owns the first beat regardless of event order, without queuing stale attacks', () => {
  const p = { x: 0, z: 0 };
  const slash = makeEvent('slash', p, 1), hurt = makeEvent('hurt', p, 1);
  const dart = makeEvent('dart', p, 1), up = makeEvent('takeoff', p, 1);
  const choose = heroGesture(false);
  assert.equal(choose([makeEvent('dash', p, 1), dart], 0), undefined);
  assert.equal(heroGesture(true)([dart], 0), 'attack');
  assert.equal(choose([up, slash], .1), 'jump');
  assert.equal(choose([hurt, slash], .2), 'hit');
  assert.equal(choose([slash, hurt], .3), 'hit');
  assert.equal(choose([slash], .34), undefined);
  assert.equal(choose([], .5), undefined);
  assert.equal(choose([slash, makeEvent('returnSlash', p, 1)], .51), 'attack');
  assert.equal(heroGesture(false)([slash], 0), 'attack');
});

test('an attacker defeated on contact still determines which wing braces', () => {
  const run = start(2);
  for (let i = 0; i < 260 && !run.offers.length; i++) {
    const events = step(run, content, { x: i < 90 ? 1 : 0, z: 0 });
    const hurt = events.find(e => e.kind === 'hurt');
    if (!hurt || !events.some(e => e.kind === 'slash')) continue;
    assert.ok(events.some(e => e.kind === 'kill' && e.id === hurt.id));
    assert.ok(!run.enemies.some(e => e.id === hurt.id));
    const impact = hitResponse(), saved = structuredClone({ run, events });
    impact.begin(hurt, events, run.enemies, run.facing);
    const contact = impact.sample(1 / 60, false);
    assert.ok(contact.roll < -.5 && contact.left > contact.right);
    assert.equal(contact.brace, 1);
    assert.deepEqual({ run, events }, saved);
    return;
  }
  assert.fail('missing simultaneous strike and injury');
});

test('brace direction follows only the attacker, releases after the torso and clears for reduced motion', () => {
  const impact = hitResponse(), hit = makeEvent('hurt', { x: 0, z: 0 }, 3);
  const events = [makeEvent('kill', { x: -1, z: 0 }, 2), hit];
  impact.begin(hit, events, [], 0);
  const unknown = impact.sample(0, false);
  assert.equal(unknown.left, unknown.right);
  impact.begin(hit, events, [ant(3, 1, 0)], 0);
  const start = impact.sample(.08, false);
  assert.ok(start.right > start.left && start.roll > .9);
  assert.ok(impact.active);
  const release = impact.sample(.22, false);
  assert.ok(release.brace < 1 && release.brace > 0 && release.right > release.brace);
  assert.ok(!impact.active);
  const still = { brace: 0, roll: 0, left: 0, right: 0 };
  assert.deepEqual(impact.sample(0, false), still);
  impact.begin(hit, events, [ant(3, 1, 0)], Math.PI);
  assert.ok(impact.sample(0, false).roll < 0);
  assert.deepEqual(impact.sample(.01, true), still);
  assert.deepEqual(impact.sample(0, false), still);
});

test('fixed-step flight has a launch, recovery and damped touchdown while simulation stays untouched', () => {
  const run = start(), response = flightResponse(content), hz = content.rules.ticksPerSecond;
  const sample = (calm = false) => response(run, 1 / hz, calm);
  run.dashUntil = Math.ceil(content.mobility.dashSeconds * hz);
  const initial = structuredClone(run);
  const first = sample().pitch;
  assert.deepEqual(run, initial);
  assert.ok(first > 0 && first < 10);
  for (run.tick = 1; run.tick < run.dashUntil; run.tick++) sample();
  const end = sample().pitch;
  assert.ok(end > 10 && end < 24);
  for (let i = 0; i < 20; i++) sample();
  assert.ok(sample().pitch < .1);
  for (run.glideHoldTicks = 1; run.glideHoldTicks < content.mobility.holdSeconds * hz; run.glideHoldTicks++) sample();
  assert.ok(sample().load > .5);
  run.glideHoldTicks = 0;
  run.altitude = content.mobility.glideHeight;
  for (let i = 0; i < 15; i++) sample();
  assert.ok(sample().pitch > 12);
  run.altitude = 0;
  assert.ok(sample().landing > .4);
  for (let i = 0; i < 7; i++) sample();
  assert.ok(sample().landing < 0);
  for (let i = 0; i < 30; i++) sample();
  assert.equal(sample().landing, 0);
  run.altitude = content.mobility.glideHeight;
  sample();
  run.altitude = 0;
  assert.equal(sample(true).landing, 0);
  assert.equal(flightResponse(content)(run, .1, false).landing, 0);
});
