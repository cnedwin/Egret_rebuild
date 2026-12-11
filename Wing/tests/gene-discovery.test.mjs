// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { canUsePattern, discoverPatterns, patternById, patternEvidence } from '../server/gene-discovery.mjs';
import { listProjectSourceFiles } from '../server/ts-modular.mjs';

const sources = (content, path = 'src/rules.ts') => [{ path, content }];
const ids = files =>
  discoverPatterns(files)
    .map(card => card.id)
    .sort();
const dodge = 'pattern-dodge-energy';

test('a project supplies a line of evidence, only the finite id can leave it', () => {
  const local = sources(
    'type Pilot = { energy: number };\nexport function onPerfectDodge(privatePilot: Pilot) {\n  privatePilot.energy = Math.min(12, privatePilot.energy + 3);\n}',
    'src/privateLevel.ts'
  );
  const [found] = discoverPatterns(local);
  assert.equal(found.id, dodge);
  assert.match(found.reason, /src\/privateLevel\.ts:3/);
  const generic = patternById(found.id);
  assert.deepEqual(Object.keys(generic).sort(), [
    'action',
    'check',
    'id',
    'name',
    'prompt',
    'reason',
    'source',
    'tradeoff',
    'trigger'
  ]);
  assert.deepEqual({ ...found, reason: generic.reason }, generic);
  assert.equal(generic.trigger, 'dodge');
  for (const [key, value] of Object.entries(generic)) {
    if (key !== 'id' && key !== 'trigger') assert.match(value, /[\u4e00-\u9fff]/);
  }
  assert.doesNotMatch(JSON.stringify(generic), /private|Pilot|\.ts|12/);
  assert.match(generic.prompt, /验收/);
  assert.match(generic.prompt, /不改动其他系统/);
  generic.prompt = 'changed';
  assert.notEqual(patternById(dodge).prompt, generic.prompt);
  for (const id of [
    'pattern-order-boost',
    'pattern-dodge-constructor',
    'pattern-__proto__-energy',
    'pattern-dodge-energy\n',
    'pattern-dodge-energy/x',
    [],
    {},
    null
  ]) {
    assert.equal(patternById(id), null);
    assert.equal(canUsePattern(id, local), false);
  }
});

test('named handlers and positive conditions compose with actual increments, caps and timers', () => {
  const input = sources(
    [
      'class Racer { endDrift() { this.boostTime = 1.2; this.charge += 2; } }',
      'const playCard = () => { hero.combo++; hero.energy += 1; };',
      'function tick(s) { if (s.cleared.length > 0) { s.energy[s.color]++; } }',
      'function completeOrder(s, order) { s.coins = s.coins + order.reward; }'
    ].join('\n'),
    'game.mjs'
  );
  assert.deepEqual(ids(input), [
    'pattern-card-combo',
    'pattern-card-energy',
    'pattern-clear-energy',
    'pattern-drift-boost',
    'pattern-drift-energy',
    'pattern-order-resource'
  ]);
  const repeated = [...input, ...input, ...sources('function dodge(s){s.energy++}')];
  const cards = discoverPatterns(repeated);
  assert.equal(cards.length, 6);
  assert.equal(new Set(cards.map(x => x.id)).size, 6);
  assert.deepEqual(cards, discoverPatterns(repeated));
  assert.equal(canUsePattern(dodge, repeated), true);
  assert.ok(patternEvidence(repeated).cards.has(dodge));
  for (const card of cards) assert.equal(patternById(card.id).trigger, card.trigger);
});

test('no execution or signals from annotations, prose, tests, replays or broken input', () => {
  const body = 'function onDodge(s) { s.energy += 9; }';
  const files = [
    'tests/mod.ts',
    'src/test/fixture.ts',
    'src/player.spec.ts',
    'src/game.test.js',
    'src/autoplay.ts',
    'src/menu-autoplay.ts',
    'src/autoPlayAgent.ts',
    'src/replay.ts',
    'types/game.ts',
    'src/api.d.ts',
    'README.md',
    'wing.game.json',
    '../game.mjs'
  ].flatMap(file => sources(body, file));
  files.push(
    ...sources(
      [
        '// ' + body,
        '/* ' + body + ' */',
        'const text = ' + JSON.stringify(body) + ';',
        'const template = ' + String.fromCharCode(96) + body + String.fromCharCode(96) + ';',
        'const re = /function dodge\\(\\) { s.energy\\+\\+; }/;',
        'interface Rule { onDodge(): void; energy: number }',
        'declare function onDodge(): void;',
        'function autoplay(){ if (dodge) s.energy++; }',
        'test("step", () => { if(s.dodged) s.energy++; });'
      ].join('\n')
    ),
    ...sources('function dodge() { s.energy++;', 'src/broken.ts')
  );
  assert.deepEqual(discoverPatterns(files), []);
  assert.equal(canUsePattern(dodge, files), false);
  assert.deepEqual(ids(sources('throw Error("never run");\n' + body, 'game.mjs')), [dodge]);
});

test('a trigger cannot borrow an effect from a different branch, function, nested callback or receiver', () => {
  for (const statement of [
    'function dodge(s) { return s.energy > 0; } function regen(s) { s.energy++; }',
    'function step(s) { if(s.dodged) s.x++; else s.energy++; }',
    'function step(s) { if(s.dodged) s.x++; if(s.idle) s.energy++; }',
    'function step(s) { if (!s.dodged) s.energy++; if(s.dodgeFailed) s.energy++; }',
    'function step(s) { if (s.dodged || s.resting) s.energy++; }',
    'function step(s) { if (s.dodgeCooldown > 0) s.energy++; }',
    'function step(s) { if (s.dodged === false) s.energy++; }',
    'function dodge(s) { const other = () => s.energy++; setTimeout(() => s.energy++,10); }',
    'function dodge(s) { if(false) s.energy++; return; s.energy++; }',
    'function dodge(s) { s.energy = other.energy + 2; s.energy = Math.max(0,s.energy-1); }',
    'function dodge(s) { s.energy--; s.energy += -1; s.energy = 0; s.energy += 0; s.energy -= 3; }',
    'function dodge(s) { let energy=0; energy++; return energy; }',
    'function driftStep(s) { if(s.driftHeld) s.charge++; s.driftBoostS = Math.max(0,s.driftBoostS-1); }',
    'function playCard(s) { s.combo = 1; s.energySpent++; s.hand.pop(); }',
    'function previewDodge(s) { s.energy++; }'
  ])
    assert.deepEqual(ids(sources(statement)), [], statement);
});

test('reuse needs an active trigger in this project, independently of its current reward', () => {
  const target = sources('function step(s, input) { if (input.dodge && s.ready) s.invulnerable = 10; }');
  assert.equal(canUsePattern(dodge, target), true);
  assert.deepEqual(ids(target), []);
  assert.equal(canUsePattern('pattern-card-energy', target), false);
  target[0].content = 'function onDodge(s) { return s.energy; }';
  assert.equal(canUsePattern(dodge, target), false);
  target[0].content = 'function step(s) { if(!s.dodged) s.energy++; }';
  assert.equal(canUsePattern(dodge, target), false);
  assert.equal(canUsePattern(dodge, sources('function onDodge(){}')), false);
  assert.equal(canUsePattern(dodge, sources('function step(s) { if(s.dodged) s.energy++; }')), true);
});

test('an unnamed settlement must use the same actor and one uninterrupted block', () => {
  const example = 'function deliver(s,order) { s.gold+=order.gold; s.xp+=order.xp; s.deliveredOrders++; }';
  assert.deepEqual(ids(sources(example)), ['pattern-order-resource', 'pattern-order-xp']);
  assert.deepEqual(ids(sources(example.replace('s.deliveredOrders', 'other.deliveredOrders'))), []);
  assert.deepEqual(ids(sources(example.replace('s.deliveredOrders', 'if (confirmed) s.deliveredOrders'))), []);
  assert.deepEqual(ids(sources('function deliver(packet) { packet.gold++; }')), []);
  assert.deepEqual(ids(sources('function handle(s) { s.perfectParries++; recover(); s.energy++; }')), []);
});

test('release edges, discriminated actions and capped gains retain their own trigger', () => {
  const input = sources(
    [
      'function tick(s,i) { if(s.wasDrifting && !i.drift) s.boostTimer = Math.max(s.boostTimer, 0.8); }',
      'function handle(event, s) { if(event.type === "dodge") s.energy = Math.min(s.energy + 2, s.maxEnergy); }',
      'function settle(s) { if(s.cleared.length >= 3) s.combo++; }'
    ].join('\n')
  );
  assert.deepEqual(ids(input), ['pattern-clear-combo', 'pattern-dodge-energy', 'pattern-drift-boost']);
});

test('disabled, simulated and non-positive writes are not rewards', () => {
  for (const body of [
    'function step(s) { if(s.autoplay && s.dodged) s.energy++; }',
    'function step(s) { if(s.autoplay) { if(s.dodged) s.energy++; } }',
    'function step(s) { if(s.autoPlay.dodge) s.energy++; }',
    'function step(s) { const dodged=false; if(dodged) s.energy++; }',
    'function step(s) { if (s.driftHeld && !s.driftHeld) s.boost = 1; }',
    'function step(s) { if(s.dodged && !s.dodged) s.energy++; }',
    'function onDodge(s) { const gain=-2; s.energy+=gain; }',
    'function onDodge(s) { s.energy=Math.min(s.energy,s.energy+3); }',
    'function onDodge(s) { s.boostTime=s.boostTime; }',
    'function onDodge(s) { s.hud.energy++; }',
    'function onDodge(s) { const preview={energy:0}; preview.energy++; }',
    'function step(s) { if (s.dodged) { if (s.failed) s.energy++; } }'
  ])
    assert.deepEqual(ids(sources(body)), [], body);
  for (const path of ['src/testGame.ts', 'src/auto-play.ts', 'src/__mocks__/controls.ts']) {
    assert.deepEqual(ids(sources('function dodge(s){s.energy++}', path)), [], path);
  }
});

test('a different project can use a settlement without having its reward or a source project name', () => {
  const targets = [
    ['pattern-order-resource', 'function finish(s){ s.deliveredOrders++; }'],
    ['pattern-card-energy', 'function playCard(s) { s.hand.splice(0,1); }'],
    ['pattern-drift-boost', 'function finishDrift(s) { s.drifting=false; }']
  ];
  for (const [id, body] of targets) {
    assert.equal(canUsePattern(id, sources(body)), true, body);
    assert.deepEqual(ids(sources(body)), []);
  }
  for (const body of [
    'function onDodge(s){ s.energy=s.energy; }',
    'function onDodge(s){ s.energy+=0; }',
    'function onDodge(s){ s.energy===5; }',
    'function onDodge(s){ log(s.energy); }',
    'function onDodge(s){ s.events.push("dodge"); }',
    'function autoPilot(s){ if(s.dodged) s.energy++; }',
    'function play(s){ if(s.isTesting && s.dodged) s.energy++; }',
    'function play(s){ if(s.autopilot) { if(s.dodged) s.energy++; } }',
    'function play(s){ if(s.dodged && s.dodged === false) s.energy++; }',
    'function play(s){ if(s.dodged) { if(!s.dodged) s.energy++; } }',
    'const testControls={onDodge(s){s.energy++}};',
    'class AutoPlay { onDodge(s){s.energy++} }'
  ])
    assert.equal(canUsePattern(dodge, sources(body)), false, body);
});

test('only event dispatch cases can associate a literal with a state mutation', () => {
  const code =
    'function step(s,event){switch(event.kind){case "dodge": s.x++; break; case "playCard": s.combo++; break; default: s.energy++;}}';
  assert.deepEqual(ids(sources(code)), ['pattern-card-combo']);
  assert.equal(canUsePattern(dodge, sources(code)), true);
  assert.deepEqual(ids(sources(code.replace('event.kind', 'tooltip'))), []);
  assert.deepEqual(ids(sources('function step(s) {if (s.label==="dodge") s.energy++;}')), []);
});

test('oversized sources are skipped whole and do not crowd out a normal gameplay module', () => {
  const huge = 'function dodge(s) { s.energy++; }\n' + ' '.repeat(2_000_000);
  const files = [...sources(huge, 'src/bundle.ts'), ...sources('function onCardPlayed(s) { ++s.combo; }')];
  assert.deepEqual(ids(files), ['pattern-card-combo']);
  assert.deepEqual(discoverPatterns([null, {}, { path: 'src/rules.ts', content: 42 }]), []);
});

// Read the actual editable modules, including the tempting false positives in each autoplay driver.
test('the twelve shipping games distinguish settlement from spending, motion and presentation', () => {
  const expected = {
    'cloudlight-watch': ['wave-resource'],
    'echoes-beneath-ice': ['parry-energy'],
    'five-lanterns': ['clear-energy'],
    'fogharbor-lamplighter': ['pickup-resource', 'pickup-xp'],
    'inkfeather-seven': ['pickup-xp'],
    kitewake: ['drift-boost'],
    'lamplit-verse': ['goal-resource'],
    'lantern-bay-market': ['order-resource', 'order-xp'],
    'last-fogbell': [],
    'stitch-of-light': ['pickup-energy'],
    'thousand-doors': ['kill-resource'],
    tidelight: []
  };
  for (const [game, patterns] of Object.entries(expected)) {
    const files = listProjectSourceFiles(path.join(import.meta.dirname, '../games', game));
    assert.ok(
      files.some(file => file.path === 'src/main.ts'),
      game
    );
    assert.deepEqual(
      ids(files),
      patterns.map(id => 'pattern-' + id),
      game
    );
    if (game === 'five-lanterns') assert.ok(canUsePattern('pattern-card-combo', files));
    if (game === 'stitch-of-light') assert.ok(canUsePattern(dodge, files));
  }
});

test('gene-discovery AST traverses await callbacks and plain else blocks', () => {
  const ev = patternEvidence([
    {
      path: 'src/main.ts',
      content: `
        import { wingPlay } from '@egret/wing/runtime';
        await wingPlay({ width: 800, height: 600 }, async () => {
          function stepCombat(pilot: { energy: number; perfectDodge: boolean }, stunned: boolean) {
            if (stunned) {
              return;
            } else {
              if (pilot.perfectDodge) {
                pilot.energy = Math.min(12, pilot.energy + 3);
              }
            }
          }
          stepCombat({ energy: 0, perfectDodge: true }, false);
        });
      `
    }
  ]);
  assert.equal(ev.cards.has(dodge), true);
});
