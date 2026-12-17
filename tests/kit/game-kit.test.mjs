// SPDX-License-Identifier: Apache-2.0
// The DOM-free game kit: named input actions with rebinding, versioned saves
// with migrations, and repeatable random numbers.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createInputActions,
  createMemorySaveStorage,
  createRandom,
  createSaveStore,
  describeInputBinding,
  hashSeed
} from '@egret/engine/kit';

const MAP = {
  jump: { bindings: ['Key:Space', 'Pad:a'] },
  fire: { bindings: ['Mouse:0', 'Pad:rightTrigger'] },
  steer: { kind: 'axis', negative: ['Key:KeyA'], positive: ['Key:KeyD', 'Pad:leftStickX+'] },
  move: {
    kind: 'vector',
    up: ['Key:KeyW', 'Key:ArrowUp'],
    down: ['Key:KeyS'],
    left: ['Key:KeyA'],
    right: ['Key:KeyD'],
    sticks: ['Pad:leftStick', 'Touch:stick']
  }
};
const close = (a, b) => Math.abs(a - b) < 1e-9;

test('GK01 buttons are pressed, just pressed and just released by any of their controls', () => {
  const input = createInputActions(MAP);
  const seen = [];
  input.subscribe((action, down) => seen.push(`${action} ${down}`));
  input.press('Key:Space');
  assert.equal(input.pressed('jump'), true);
  assert.equal(input.justPressed('jump'), true);
  input.press('Pad:a');
  input.release('Key:Space');
  assert.equal(input.pressed('jump'), true, 'still held by the pad');
  input.endFrame();
  assert.equal(input.justPressed('jump'), false);
  input.release('Pad:a');
  assert.equal(input.justReleased('jump'), true);
  assert.deepEqual(seen, ['jump true', 'jump false']);
  // A trigger counts as pressed past half way.
  input.press('Pad:rightTrigger', 0.3);
  assert.equal(input.pressed('fire'), false);
  input.press('Pad:rightTrigger', 0.8);
  assert.equal(input.pressed('fire'), true);
  input.releaseAll();
  assert.equal(input.pressed('fire'), false);
});

test('GK02 axes and vectors combine keys and sticks, with the dead zone taken out', () => {
  const input = createInputActions(MAP);
  input.press('Key:KeyD');
  assert.equal(input.value('steer'), 1);
  input.press('Key:KeyA');
  assert.equal(input.value('steer'), 0, 'opposite keys cancel');
  input.releaseAll();
  input.press('Key:KeyW');
  input.press('Key:KeyD');
  const diagonal = input.vector('move');
  assert.ok(close(Math.hypot(diagonal.x, diagonal.y), 1), 'a diagonal is no faster than a straight move');
  assert.ok(diagonal.x > 0 && diagonal.y < 0);
  input.releaseAll();
  input.setStick('Pad:leftStick', 0.1, 0);
  assert.deepEqual(input.vector('move'), { x: 0, y: 0 }, 'inside the dead zone');
  input.setStick('Pad:leftStick', 0.6, 0);
  const half = input.vector('move');
  assert.ok(close(half.x, 0.5) && half.y === 0, 'stretched from the dead zone');
  assert.ok(input.value('steer') > 0, 'a stick half drives an axis');
  input.setStick('Touch:stick', 0, 3);
  assert.ok(close(input.vector('move').y, 1), 'the strongest source wins, clamped to 1');
  assert.equal(input.pressed('move'), true);
});

test('GK03 rebinding moves a control from one action to another and survives a save', () => {
  const input = createInputActions(MAP);
  input.rebind('fire', 'Key:KeyF');
  assert.deepEqual(input.bindingsOf('fire'), ['Key:KeyF', 'Pad:rightTrigger']);
  input.rebind('jump', 'Key:KeyA', { index: 2 });
  assert.deepEqual(input.bindingsOf('jump'), ['Key:Space', 'Pad:a', 'Key:KeyA']);
  assert.deepEqual(input.bindingsOf('steer', 'negative'), [], 'taken off where it was');
  assert.deepEqual(input.bindingsOf('move', 'left'), []);
  const saved = JSON.parse(JSON.stringify(input.saveBindings()));
  assert.deepEqual(Object.keys(saved.actions).sort(), ['fire', 'jump', 'move', 'steer']);
  const again = createInputActions(MAP);
  again.loadBindings(saved);
  assert.deepEqual(again.bindingsOf('fire'), ['Key:KeyF', 'Pad:rightTrigger']);
  assert.deepEqual(again.bindingsOf('move', 'left'), []);
  again.loadBindings({
    version: 1,
    actions: { nothing: {}, jump: { bindings: ['bad binding'] }, fire: { up: ['Key:KeyQ'] } }
  });
  assert.deepEqual(again.bindingsOf('jump'), ['Key:Space', 'Pad:a', 'Key:KeyA'], 'malformed entries are skipped');
  again.loadBindings('not a save');
  again.resetBindings();
  assert.deepEqual(again.bindingsOf('fire'), ['Mouse:0', 'Pad:rightTrigger']);
  assert.deepEqual(again.saveBindings().actions, {});
});

// Break caught: a control moved within its own slot written one place too far, because its old place was closed
// before the place it was given was counted: the control at `index` stayed bound and the one after it was lost, or
// the moved control was appended instead of put in place.
test('GK03b rebinding within one slot replaces the control at the index given, wherever the control was before', () => {
  const start = ['Key:KeyA', 'Key:KeyB', 'Key:KeyC', 'Key:KeyD'];
  const letters = list => list.map(binding => binding.slice(-1)).join('');
  // Each of four controls moved to each place of its own slot. The control at `index` gives its place to the moved
  // one, whose old place closes; the slot's length appends; a control's own place changes nothing.
  const moved = {
    A: ['ABCD', 'ACD', 'BAD', 'BCA', 'BCDA'],
    B: ['BCD', 'ABCD', 'ABD', 'ACB', 'ACDB'],
    C: ['CBD', 'ACD', 'ABCD', 'ABC', 'ABDC'],
    D: ['DBC', 'ADC', 'ABD', 'ABCD', 'ABCD']
  };
  for (const binding of start)
    for (let index = 0; index <= start.length; index++) {
      const input = createInputActions({ jump: { bindings: start }, fire: { bindings: ['Mouse:0'] } });
      input.rebind('jump', binding, { index });
      const letter = binding.slice(-1);
      assert.equal(letters(input.bindingsOf('jump')), moved[letter][index], `${letter} to index ${index}`);
      assert.deepEqual(input.bindingsOf('fire'), ['Mouse:0'], 'another action is left alone');
      // The same answer from the rule itself: write at the place given, then close the old place.
      const rule = [...start];
      if (index !== start.indexOf(binding)) {
        if (index < rule.length) rule[index] = binding;
        else rule.push(binding);
        rule.splice(start.indexOf(binding), 1);
      }
      assert.deepEqual(input.bindingsOf('jump'), rule, `${letter} to index ${index}, by the rule`);
    }

  // "Set the second control of jump to Space" on a rebinding screen, with Space the first control now.
  const screen = createInputActions({ jump: { bindings: ['Key:Space', 'Key:KeyW', 'Key:ArrowUp'] } });
  screen.press('Key:KeyW');
  screen.endFrame();
  assert.equal(screen.pressed('jump'), true);
  screen.rebind('jump', 'Key:Space', { index: 1 });
  assert.deepEqual(screen.bindingsOf('jump'), ['Key:Space', 'Key:ArrowUp'], 'KeyW was replaced, ArrowUp kept');
  assert.equal(screen.pressed('jump'), false, 'the replaced control no longer holds the action');
  assert.equal(screen.justReleased('jump'), true);
  assert.deepEqual(screen.saveBindings().actions, { jump: { bindings: ['Key:Space', 'Key:ArrowUp'] } });

  // The slots of an axis and of a vector move the same way, and a move from one slot to another is as before.
  const axis = createInputActions({
    steer: { kind: 'axis', negative: ['Key:KeyA', 'Key:KeyQ'], positive: ['Key:KeyD', 'Key:KeyE', 'Key:KeyR'] },
    move: { kind: 'vector', sticks: ['Pad:leftStick', 'Touch:stick', 'Pad:rightStick'] }
  });
  axis.rebind('steer', 'Key:KeyD', { slot: 'positive', index: 2 });
  assert.deepEqual(axis.bindingsOf('steer', 'positive'), ['Key:KeyE', 'Key:KeyD']);
  axis.rebind('move', 'Pad:leftStick', { index: 1 });
  assert.deepEqual(axis.bindingsOf('move'), ['Pad:leftStick', 'Pad:rightStick']);
  axis.rebind('steer', 'Key:KeyA', { slot: 'positive', index: 1 });
  assert.deepEqual(axis.bindingsOf('steer', 'negative'), ['Key:KeyQ']);
  assert.deepEqual(axis.bindingsOf('steer', 'positive'), ['Key:KeyE', 'Key:KeyA']);

  // A place past the end of the slot is refused before anything moves.
  const refused = createInputActions({ jump: { bindings: start } });
  assert.throws(() => refused.rebind('jump', 'Key:KeyA', { index: 5 }), { code: 'INPUT_ACTIONS_INVALID' });
  assert.deepEqual(refused.bindingsOf('jump'), start);

  // A control that loaded bindings list twice in one slot is left once, at the place given.
  const twice = createInputActions({ jump: { bindings: start } });
  twice.loadBindings({ version: 1, actions: { jump: { bindings: ['Key:KeyA', 'Key:KeyB', 'Key:KeyA', 'Key:KeyC'] } } });
  twice.rebind('jump', 'Key:KeyA', { index: 1 });
  assert.deepEqual(twice.bindingsOf('jump'), ['Key:KeyA', 'Key:KeyC']);
});

test('GK04 the last control pressed is offered to a rebinding screen; bad input is refused', () => {
  const input = createInputActions(MAP);
  input.press('Key:KeyQ');
  assert.equal(input.lastPressed, 'Key:KeyQ');
  input.endFrame();
  assert.equal(input.lastPressed, undefined);
  assert.equal(describeInputBinding('Key:KeyW'), 'W');
  assert.equal(describeInputBinding('Key:Digit3'), '3');
  assert.equal(describeInputBinding('Key:ShiftLeft'), 'Shift');
  assert.equal(describeInputBinding('Mouse:2'), 'Right button');
  assert.equal(describeInputBinding('Pad:a'), 'Pad a');
  for (const bad of [
    () => createInputActions({}),
    () => createInputActions({ 'bad name': {} }),
    () => createInputActions({ a: { kind: 'twist' } }),
    () => createInputActions({ a: { up: ['Key:KeyW'] } }),
    () => input.press('Space'),
    () => input.pressed('nothing'),
    () => input.press('Key:KeyW', 2)
  ])
    assert.throws(bad, { code: 'INPUT_ACTIONS_INVALID' });
});

test('GK05 a save starts from the defaults, is written, and loads again', () => {
  const storage = createMemorySaveStorage();
  const options = { key: 'game.save', version: 1, defaults: () => ({ tier: 1, best: {} }), storage };
  const store = createSaveStore(options);
  assert.equal(store.loadedVersion, undefined);
  assert.deepEqual(store.data, { tier: 1, best: {} });
  assert.equal(
    store.update(data => void (data.tier = 3)),
    true
  );
  const again = createSaveStore(options);
  assert.equal(again.loadedVersion, 1);
  assert.equal(again.data.tier, 3);
  const exported = again.export();
  again.reset();
  assert.equal(again.data.tier, 1);
  assert.equal(again.import(exported), true);
  assert.equal(again.data.tier, 3);
  assert.equal(again.import('{"broken"'), false);
  again.remove();
  assert.equal(storage.getItem('game.save'), null);
});

// Break caught: let a change that returns what it assigned, `data => (data.tier = 3)`, replace the whole save with 3,
// as a game's save once became a summary object, or write data that fails the check.
test('GK05b a returned or edited save that fails validate is reported, not kept and not written; the save in memory is as it was', () => {
  const storage = createMemorySaveStorage(),
    problems = [];
  const options = {
    key: 'game.save',
    version: 1,
    defaults: () => ({ tier: 1 }),
    validate: data => typeof data === 'object' && data !== null && Number.isInteger(data.tier),
    storage,
    onProblem: problem => problems.push(problem.kind)
  };
  const store = createSaveStore(options);
  assert.equal(
    store.update(data => (data.tier = 3)),
    false
  );
  assert.deepEqual(store.data, { tier: 1 }, 'the change was made on a copy: the save in memory is as it was');
  assert.equal(storage.getItem('game.save'), null, 'nothing was written');
  assert.equal(
    store.update(() => ({ summary: 'won' })),
    false
  );
  assert.equal(store.save({ tier: 'x' }), false);
  // An edit in place that fails, and a change that throws halfway, leave it too.
  assert.equal(
    store.update(data => {
      data.tier = 'two';
    }),
    false
  );
  assert.throws(() =>
    store.update(data => {
      data.tier = 9;
      throw new Error('halfway');
    })
  );
  assert.deepEqual(problems, ['invalid', 'invalid', 'invalid', 'invalid']);
  assert.deepEqual(store.data, { tier: 1 });
  const before = store.data;
  assert.equal(
    store.update(data => {
      data.tier = 4;
    }),
    true
  );
  assert.equal(createSaveStore(options).data.tier, 4);
  assert.equal(store.data.tier, 4);
  assert.equal(before.tier, 1, 'the data is a new object after an update; the old one is left as it was');
  // Without a check of its own, a save is any object: a number returned is still refused.
  const plain = createSaveStore({ key: 'plain', version: 1, defaults: () => ({ n: 0 }), storage });
  assert.equal(
    plain.update(data => (data.n = 1)),
    false
  );
  assert.deepEqual(plain.data, { n: 0 });
});

test('GK06 older saves are migrated and written back; unusable ones are kept aside', () => {
  const v1 = JSON.stringify({ version: 1, savedAt: 'x', data: { level: 4 } });
  const storage = createMemorySaveStorage({ 'game.save': v1 });
  const problems = [];
  const options = {
    key: 'game.save',
    version: 3,
    defaults: () => ({ stage: 1, keys: {} }),
    migrations: { 1: data => ({ stage: data.level }), 2: data => ({ ...data, keys: {} }) },
    validate: data => typeof data?.stage === 'number',
    storage,
    onProblem: problem => problems.push(problem.kind)
  };
  const store = createSaveStore(options);
  assert.equal(store.loadedVersion, 1);
  assert.deepEqual(store.data, { stage: 4, keys: {} });
  assert.equal(JSON.parse(storage.getItem('game.save')).version, 3, 'written back in the new form');

  for (const [text, kind] of [
    ['not json', 'unreadable'],
    [JSON.stringify({ version: 9, data: {} }), 'too-new'],
    [JSON.stringify({ version: 1, data: { level: 'x' } }), 'invalid']
  ]) {
    storage.setItem('game.save', text);
    const fresh = createSaveStore(options);
    assert.deepEqual(fresh.data, { stage: 1, keys: {} });
    assert.equal(problems.at(-1), kind);
    assert.equal(storage.getItem('game.save.unread'), text);
  }
  const noOld = createSaveStore({
    ...options,
    migrations: { 2: options.migrations[2] },
    storage: createMemorySaveStorage({ 'game.save': v1 })
  });
  assert.equal(noOld.loadedVersion, undefined);
  assert.equal(problems.at(-1), 'too-old');
});

test('GK07 a full storage is reported, never thrown', () => {
  const problems = [];
  const full = {
    getItem: () => null,
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
    removeItem: () => {}
  };
  const store = createSaveStore({
    key: 'k',
    version: 1,
    defaults: () => ({ a: 1 }),
    storage: full,
    onProblem: p => problems.push(p.kind)
  });
  assert.equal(store.save(), false);
  assert.deepEqual(problems, ['write-failed']);
  assert.equal(store.data.a, 1);
  assert.throws(() => createSaveStore({ key: '', version: 1, defaults: () => ({}), storage: full }), {
    code: 'SAVE_STORE_OPTIONS_INVALID'
  });
  assert.throws(() => createSaveStore({ key: 'k', version: 0, defaults: () => ({}), storage: full }), {
    code: 'SAVE_STORE_OPTIONS_INVALID'
  });
});

test('GK08 the same seed gives the same numbers; forks and saved states repeat too', () => {
  const a = createRandom(42),
    b = createRandom(42),
    c = createRandom('42');
  const run = random => Array.from({ length: 5 }, () => random.next());
  const first = run(a);
  assert.deepEqual(run(b), first);
  assert.deepEqual(run(c), first, 'a number and its text give the same seed');
  assert.notDeepEqual(run(createRandom(43)), first);
  assert.ok(first.every(value => value >= 0 && value < 1));
  const saved = a.state();
  const next = run(a);
  assert.deepEqual(run(createRandom(saved)), next);
  const forkA = createRandom(7).fork(),
    forkB = createRandom(7).fork();
  assert.deepEqual(run(forkA), run(forkB));
  assert.equal(hashSeed('abc'), hashSeed('abc'));

  // Break caught: a generator that kept the second value of a pair of normal values outside its state, so that one
  // made again from a state saved between the two gave other numbers than the one that went on.
  for (const drawn of [1, 3]) {
    const original = createRandom('seed-42');
    for (let i = 0; i < drawn; i++) original.normal();
    // The state as a save keeps it: through JSON.
    const kept = JSON.parse(JSON.stringify(original.state()));
    assert.equal(kept.length, 4);
    const restored = createRandom(kept);
    assert.deepEqual(
      [restored.normal(), restored.next(), restored.int(1, 6), restored.normal(10, 2)],
      [original.normal(), original.next(), original.int(1, 6), original.normal(10, 2)],
      `a state saved after ${drawn} normal value(s) continues as the generator it was read from`
    );
    assert.deepEqual(restored.state(), original.state());
  }
  // Each normal value is drawn whole from the numbers that follow, and nothing of it is left for the next call:
  // the same values, and the same state after them, as the polar method worked by hand over next().
  const polar = (random, mean = 0, deviation = 1) => {
    let u = 0,
      v = 0,
      s = 0;
    do {
      u = random.next() * 2 - 1;
      v = random.next() * 2 - 1;
      s = u * u + v * v;
    } while (s >= 1 || s === 0);
    return mean + deviation * u * Math.sqrt((-2 * Math.log(s)) / s);
  };
  const built = createRandom(9),
    byHand = createRandom(9);
  for (let i = 0; i < 64; i++) {
    assert.equal(built.normal(3, 0.5), polar(byHand, 3, 0.5), `normal value ${i}`);
    assert.deepEqual(built.state(), byHand.state(), `state after normal value ${i}`);
  }
});

test('GK09 helpers stay in range and are fair enough', () => {
  const random = createRandom(1);
  const counts = [0, 0, 0];
  for (let i = 0; i < 30000; i++) counts[random.int(0, 2)]++;
  assert.ok(
    counts.every(count => count > 9500 && count < 10500),
    String(counts)
  );
  for (let i = 0; i < 1000; i++) {
    const value = random.range(-2, 3);
    assert.ok(value >= -2 && value < 3);
  }
  const heavy = { a: 0, b: 0 };
  for (let i = 0; i < 10000; i++) heavy[random.weighted(['a', 'b'], [9, 1])]++;
  assert.ok(heavy.a > 8700 && heavy.a < 9300, JSON.stringify(heavy));
  const shuffled = random.shuffle([1, 2, 3, 4, 5]);
  assert.deepEqual([...shuffled].sort(), [1, 2, 3, 4, 5]);
  let sum = 0,
    squares = 0,
    near = 0;
  for (let i = 0; i < 20000; i++) {
    const value = random.normal(10, 2);
    sum += value;
    squares += (value - 10) ** 2;
    if (Math.abs(value - 10) < 2) near++;
  }
  assert.ok(Math.abs(sum / 20000 - 10) < 0.1);
  // Its spread is the deviation asked for, and about 68 in 100 fall within one deviation of the mean.
  assert.ok(Math.abs(Math.sqrt(squares / 20000) - 2) < 0.1, String(Math.sqrt(squares / 20000)));
  assert.ok(Math.abs(near / 20000 - 0.6827) < 0.02, String(near / 20000));
  assert.ok(['x', 'y'].includes(random.pick(['x', 'y'])));
  for (const bad of [
    () => random.int(3, 1),
    () => random.pick([]),
    () => random.chance(2),
    () => random.weighted(['a'], [0]),
    () => createRandom(NaN),
    () => createRandom([1, 2])
  ])
    assert.throws(bad, error => /^RANDOM_/.test(error.code));
});

import { createAudioCues, encodeWav } from '@egret/engine/kit';

// A mixer stand-in that records what it is asked to play.
function recordingMixer() {
  const played = [];
  return {
    played,
    play(sound, options) {
      const voice = {
        sound,
        options,
        state: 'playing',
        stop(o) {
          voice.state = 'ended';
          voice.stopped = o;
        }
      };
      played.push(voice);
      return voice;
    }
  };
}

test('GK10 cues never repeat a take back to back, vary pitch, cool down and cap their voices', () => {
  const mixer = recordingMixer();
  let t = 0,
    r = 0;
  const rolls = [0.1, 0.1, 0.1, 0.9, 0.5];
  const cues = createAudioCues(
    mixer,
    { step: { sounds: ['a', 'b', 'c'], rate: [0.9, 1.1], volume: 0.5, cooldown: 0.05, maxVoices: 2, bus: 'effects' } },
    { now: () => t, random: () => rolls[r++ % rolls.length] }
  );
  const takes = [];
  for (let i = 0; i < 6; i++) {
    t += 0.1;
    takes.push(cues.play('step', { pan: 3 })?.sound);
  }
  for (let i = 1; i < takes.length; i++) assert.notEqual(takes[i], takes[i - 1]);
  assert.ok(mixer.played.every(voice => voice.options.rate >= 0.9 && voice.options.rate <= 1.1));
  assert.ok(
    mixer.played.every(
      voice => voice.options.volume === 0.5 && voice.options.pan === 1 && voice.options.bus === 'effects'
    )
  );
  t += 0.01;
  assert.equal(cues.play('step'), undefined, 'inside the cooldown');
  assert.equal(mixer.played.filter(voice => voice.state === 'playing').length, 2, 'the oldest voices gave their place');
  cues.stop('step');
  assert.equal(mixer.played.filter(voice => voice.state === 'playing').length, 0);
  assert.throws(() => cues.play('nothing'), { code: 'AUDIO_CUES_INVALID' });
  assert.throws(() => createAudioCues(mixer, { x: { sounds: [] } }), { code: 'AUDIO_CUES_INVALID' });
  assert.throws(() => createAudioCues(mixer, { x: { sounds: ['a'], rate: [2, 1] } }), { code: 'AUDIO_CUES_INVALID' });
});

test('GK11 synthesised samples become a WAV file a mixer can decode', () => {
  const left = new Float32Array([0, 1, -1, 0.5]),
    right = new Float32Array([0, -1, 2, NaN]);
  const bytes = encodeWav([left, right], 22050);
  const view = new DataView(bytes.buffer);
  const text = (at, n) => String.fromCharCode(...bytes.slice(at, at + n));
  assert.equal(text(0, 4), 'RIFF');
  assert.equal(text(8, 4), 'WAVE');
  assert.equal(view.getUint16(22, true), 2);
  assert.equal(view.getUint32(24, true), 22050);
  assert.equal(view.getUint32(40, true), 16);
  assert.equal(bytes.length, 44 + 16);
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6, 7].map(i => view.getInt16(44 + i * 2, true)),
    [0, 0, 32767, -32768, -32768, 32767, 16384, 0]
  );
  assert.throws(() => encodeWav([left, new Float32Array(3)], 22050), { code: 'AUDIO_WAV_INVALID' });
  assert.throws(() => encodeWav([left], 100), { code: 'AUDIO_WAV_INVALID' });
});
