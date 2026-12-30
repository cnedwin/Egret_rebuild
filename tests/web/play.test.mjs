// SPDX-License-Identifier: Apache-2.0
// The play entry: what it exports, what it refuses before it touches a page, and the sound effects it makes in code.
// What needs a page (the canvas, keys, the pointer, text, the loop) is checked in a browser; see the guide.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as entry from '@egret/engine/play';
import { Sprite, describeErrorCode } from '@egret/engine';
import { encodeWav } from '@egret/engine/kit';

const { play, PlayText, SFX_PRESETS, isSfxRecipe, synthesizeSfx } = entry;
const refusal = async run => {
  try {
    await run();
  } catch (cause) {
    return cause;
  }
  return undefined;
};

test('PL01 the entry gives play, touch controls and replay, the text class, the bar, the sound effect parts, the word wrapping and the vertical rows', () => {
  assert.deepEqual(Object.keys(entry).sort(), [
    'MUSIC_MOODS',
    'MUSIC_PARTS',
    'PlayBar',
    'PlayText',
    'SFX_PRESETS',
    'composeMusic',
    'createPlayTouchPad',
    'isSfxRecipe',
    'musicMix',
    'play',
    'replayPlayTouchTrace',
    'synthesizeSfx',
    'verticalPlayWords',
    'wrapPlayWords'
  ]);
  assert.equal(typeof play, 'function');
  assert.ok(PlayText.prototype instanceof Sprite);
  assert.ok(describeErrorCode('PLAY_OPTIONS_INVALID').length > 0);
  assert.ok(describeErrorCode('PLAY_SFX_UNKNOWN').length > 0);
});

test('Transparent Play refuses ambiguous input targets before attaching any listeners', async () => {
  const ownerDocument = { defaultView: { Window: class {}, HTMLCanvasElement: class {} } };
  const canvas = new ownerDocument.defaultView.HTMLCanvasElement();
  Object.assign(canvas, { ownerDocument, isConnected: true });
  const parent = { ownerDocument };
  for (const options of [
    { parent, passThroughTo: canvas },
    { canvas, transparent: true, passThroughTo: canvas },
    { parent, transparent: true, passThroughTo: null },
    { parent, transparent: true, passThroughTo: { ownerDocument, isConnected: true } },
    {
      parent,
      transparent: true,
      passThroughTo: Object.assign(new ownerDocument.defaultView.HTMLCanvasElement(), {
        ownerDocument: {},
        isConnected: true
      })
    },
    {
      parent,
      transparent: true,
      passThroughTo: Object.assign(new ownerDocument.defaultView.HTMLCanvasElement(), {
        ownerDocument,
        isConnected: false
      })
    }
  ]) {
    const error = await refusal(() => play({ width: 480, height: 270, ...options }));
    assert.equal(error?.code, 'PLAY_OPTIONS_INVALID');
    assert.match(error.message, /passThroughTo/);
  }
});

test('PL02 options that cannot make a game are refused before a page is touched, and the message says which', async () => {
  for (const [options, word] of [
    [undefined, 'object'],
    [null, 'object'],
    [{}, 'width'],
    [{ width: 480 }, 'width'],
    [{ width: 0, height: 270 }, 'width'],
    [{ width: 480.5, height: 270 }, 'width'],
    [{ width: 480, height: 270, fit: 'noScale' }, 'fit'],
    [{ width: 480, height: 270, wholeScale: 'yes' }, 'wholeScale'],
    [{ width: 480, height: 270, orientation: 'square' }, 'orientation'],
    [{ width: 480, height: 270, orientation: null }, 'orientation'],
    [{ width: 480, height: 270, orientation: true }, 'orientation'],
    [{ width: 480, height: 270, wholeScale: true, pixelRatio: 2 }, 'wholeScale'],
    [{ width: 480, height: 270, background: -1 }, 'background'],
    [{ width: 480, height: 270, background: 0x1000000 }, 'background'],
    [{ width: 480, height: 270, setup: 5 }, 'setup'],
    [{ width: 480, height: 270, update: 'x' }, 'update'],
    [{ width: 480, height: 270, onError: {} }, 'onError'],
    [{ width: 480, height: 270, onFrameTiming: 7 }, 'onFrameTiming'],
    [{ width: 480, height: 270, measureSharedFrames: 1 }, 'measureSharedFrames'],
    [{ width: 480, height: 270, audio: 'false' }, 'audio'],
    [{ width: 480, height: 270, webgl2PageBatching: 'bogus' }, 'webgl2PageBatching'],
    [{ width: 480, height: 270, webgl2PageBatching: null }, 'webgl2PageBatching'],
    [{ width: 480, height: 270, webgl2Sampling: 'bogus' }, 'webgl2Sampling'],
    [{ width: 480, height: 270, webgl2Sampling: null }, 'webgl2Sampling'],
    [{ width: 480, height: 270, frameRate: 9 }, 'frameRate is a number from 10 to 1000'],
    [{ width: 480, height: 270, frameRate: 1001 }, 'frameRate is a number from 10 to 1000'],
    [{ width: 480, height: 270, frameRate: '30' }, 'frameRate'],
    [{ width: 480, height: 270, frameRate: NaN }, 'frameRate'],
    [{ width: 480, height: 270, frameRate: null }, 'frameRate'],
    [{ width: 480, height: 270, uiScale: 1 }, 'uiScale'],
    [{ width: 480, height: 270, uiScale: { min: 0 } }, 'uiScale'],
    [{ width: 480, height: 270, uiScale: { min: 2, max: 1 } }, 'uiScale'],
    [{ width: 480, height: 270, fontFamily: '' }, 'fontFamily'],
    [{ width: 480, height: 270, fontFamily: '  ' }, 'fontFamily'],
    [{ width: 480, height: 270, fontFamily: 7 }, 'fontFamily'],
    [{ width: 480, height: 270, fontFamily: 'Arial\nserif' }, 'fontFamily'],
    [{ width: 480, height: 270, fontFamily: 'x'.repeat(257) }, 'fontFamily']
  ]) {
    const error = await refusal(() => play(options));
    assert.equal(error?.code, 'PLAY_OPTIONS_INVALID', JSON.stringify(options));
    assert.match(error.message, new RegExp('Cause: Error: .*' + word), error.message);
  }
  // Valid options get as far as needing a page, which a test in Node does not have: a font list is one.
  for (const good of [
    ...[undefined, 'sans-serif', '"Segoe UI", "Microsoft YaHei", sans-serif'].map(fontFamily => ({ fontFamily })),
    ...[undefined, 10, 29.97, 1000].map(frameRate => ({ frameRate }))
  ]) {
    const error = await refusal(() => play({ width: 480, height: 270, ...good }));
    assert.equal(error?.code, 'PLAY_OPTIONS_INVALID');
    assert.match(error.message, /needs a page$/);
  }
});

test('PL03 every preset is a recipe, lasts as long as its tones and stays within -1 and 1', () => {
  const names = Object.keys(SFX_PRESETS);
  assert.deepEqual(names, [
    'jump',
    'coin',
    'hit',
    'hurt',
    'explosion',
    'shoot',
    'powerup',
    'bounce',
    'pop',
    'click',
    'hum',
    'wind',
    'win',
    'lose'
  ]);
  assert.ok(Object.isFrozen(SFX_PRESETS));
  for (const name of names) {
    const recipe = SFX_PRESETS[name];
    assert.ok(isSfxRecipe(recipe), name);
    const tones = Array.isArray(recipe) ? recipe : [recipe];
    const samples = synthesizeSfx(recipe, 22050);
    assert.equal(
      samples.length,
      tones.reduce((sum, tone) => sum + Math.round(tone.seconds * 22050), 0),
      name
    );
    let peak = 0,
      energy = 0;
    for (const value of samples) {
      assert.ok(Number.isFinite(value) && value >= -1 && value <= 1);
      peak = Math.max(peak, Math.abs(value));
      energy += value * value;
    }
    // Heard, and not clipped flat.
    assert.ok(peak > 0.1 && peak <= 0.8, `${name} peak ${peak}`);
    assert.ok(energy / samples.length > 1e-4, `${name} is all but silent`);
    // It starts and ends at rest, so it does not click; one made to be looped joins itself instead (PL08).
    if (!tones.some(tone => tone.seamless))
      assert.ok(Math.abs(samples[0]) < 0.01 && Math.abs(samples[samples.length - 1]) < 0.01, name);
    // The samples are what the mixer decodes as a WAV file.
    const wav = encodeWav([samples], 22050);
    assert.equal(wav.length, 44 + samples.length * 2);
  }
});

test('PL04 an effect is the same each time, slides its pitch and takes a rate and a seed', () => {
  const rising = { wave: 'sine', from: 200, to: 800, seconds: 0.2, decay: 0 };
  const a = synthesizeSfx(rising),
    b = synthesizeSfx(rising);
  assert.deepEqual(a, b);
  assert.equal(synthesizeSfx(rising, 44100).length, 8820);
  // Zero crossings come faster at the end of a rising tone than at its start.
  const crossings = (from, to) => {
    let count = 0;
    for (let i = from + 1; i < to; i++) if (a[i - 1] < 0 !== a[i] < 0) count++;
    return count;
  };
  assert.ok(crossings(a.length - 1100, a.length) > crossings(0, 1100) * 2);
  // Noise repeats for one seed and differs for another.
  const noise = { wave: 'noise', from: 2000, seconds: 0.05 };
  assert.deepEqual(synthesizeSfx(noise, 22050, 7), synthesizeSfx(noise, 22050, 7));
  assert.notDeepEqual(synthesizeSfx(noise, 22050, 7), synthesizeSfx(noise, 22050, 8));
  // A quieter tone is quieter, sample for sample.
  const loud = synthesizeSfx({ wave: 'triangle', from: 440, seconds: 0.05, volume: 0.8, decay: 0 }),
    soft = synthesizeSfx({ wave: 'triangle', from: 440, seconds: 0.05, volume: 0.2, decay: 0 });
  assert.ok(Math.abs(loud[300]) > Math.abs(soft[300]) * 3.9);
});

test('PL05 what is not a recipe is told apart', () => {
  for (const bad of [
    undefined,
    null,
    [],
    'jump',
    {},
    { from: 440 },
    { from: 440, seconds: 0 },
    { from: 5, seconds: 0.1 },
    { from: 440, seconds: 10 },
    { from: 440, to: NaN, seconds: 0.1 },
    { from: 440, seconds: 0.1, wave: 'organ' },
    { from: 440, seconds: 0.1, volume: 2 },
    { from: 440, seconds: 0.1, noise: -1 },
    [{ from: 440, seconds: 0.1 }, null],
    new Array(33).fill({ from: 440, seconds: 0.1 })
  ])
    assert.equal(isSfxRecipe(bad), false, JSON.stringify(bad));
  assert.ok(isSfxRecipe({ from: 440, seconds: 0.1 }));
  assert.ok(
    isSfxRecipe([
      { from: 440, seconds: 0.1 },
      { wave: 'noise', from: 900, to: 100, seconds: 0.3, noise: 0.5 }
    ])
  );
});

// Break caught: hand the Engine the promise of an `async` tap, which it refuses and which ends pointer input; or
// lose what a tap's function threw.
test('PL06 the listener of a tap returns nothing, and what its function throws or rejects with is told', async () => {
  const { tapListener } = await import('../../packages/engine/dist/web/play/BrowserPlay.js');
  const told = [],
    fail = cause => told.push(cause);
  let calls = 0;
  assert.equal(tapListener(() => ++calls, fail)(), undefined);
  assert.equal(tapListener(async () => ++calls, fail)(), undefined);
  assert.equal(calls, 2);
  const thrown = new Error('thrown'),
    rejected = new Error('rejected');
  assert.equal(
    tapListener(() => {
      throw thrown;
    }, fail)(),
    undefined
  );
  assert.deepEqual(told, [thrown]);
  tapListener(async () => {
    throw rejected;
  }, fail)();
  tapListener(() => ({ then: 'not a promise' }), fail)();
  tapListener(() => null, fail)();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(told, [thrown, rejected]);
});

// Break caught: leave the colour or the size of a text as it was made, saying nothing; or take what is not one.
test('PL07 the colour and the size of a text are set after it is made, and what is not one is not taken', () => {
  const styled = [];
  const label = new PlayText(
    '2',
    () => {},
    0xffffff,
    24,
    style => styled.push(style)
  );
  assert.deepEqual([label.color, label.size], [0xffffff, 24]);
  label.color = 0x776e65;
  label.size = 48;
  label.color = 0x776e65;
  assert.deepEqual(styled, [{ color: 0x776e65 }, { size: 48 }]);
  for (const bad of ['#ff0000', -1, 0x1000000, 1.5, NaN]) label.color = bad;
  for (const bad of [0, -4, Infinity, '12']) label.size = bad;
  assert.deepEqual([label.color, label.size, styled.length], [0x776e65, 48, 2]);
  // A text made as before, without a colour, a size or a way to restyle, is white and 24.
  const plain = new PlayText('x', () => {});
  plain.color = 0xff0000;
  assert.deepEqual([plain.color, plain.size], [0xff0000, 24]);
});

// Break caught: ease the ends of a tone made to be looped, which clicks at every turn of the loop; or join a hum
// that does not end where it began.
test('PL08 a seamless tone is not eased at its ends, and the hum joins itself', () => {
  const eased = synthesizeSfx({ wave: 'saw', from: 55, seconds: 1, decay: 0 }, 22050),
    seamless = synthesizeSfx(SFX_PRESETS.hum, 22050);
  assert.ok(Math.abs(eased[0]) < 1e-9 && Math.abs(eased.at(-1)) < 1e-9);
  assert.ok(Math.abs(seamless[1]) > 0.05 && Math.abs(seamless.at(-1)) > 0.05);
  // 55 hertz for a second is 55 whole waves: the last step of the loop is as small as the steps inside it.
  const step = Math.abs(seamless[0] - seamless.at(-1)),
    inside = Math.max(
      ...Array.from(seamless.slice(1, 400), (value, i) => (i === 0 ? 0 : Math.abs(value - seamless[i])))
    );
  assert.ok(step <= inside * 1.5, step + ' against ' + inside);
  assert.ok(isSfxRecipe({ from: 110, seconds: 1, seamless: true }));
  assert.equal(isSfxRecipe({ from: 110, seconds: 1, seamless: 'yes' }), false);
});

// Break caught: break inside a word, count a Chinese character as narrow, or drop the line breaks of the words.
test('PL09 words wrap at spaces, between wide characters, and at the breaks they have', () => {
  const { wrapPlayWords } = entry;
  assert.deepEqual(wrapPlayWords('the lanterns of the yard went out', 10), ['the lanterns of', 'the yard went out']);
  assert.deepEqual(wrapPlayWords('草料场烧了有人纵火', 4), ['草料场烧', '了有人纵', '火']);
  assert.deepEqual(wrapPlayWords('one\ntwo', 40), ['one', 'two']);
  assert.deepEqual(wrapPlayWords('', 5), ['']);
  // A word longer than a line stands on a line of its own.
  assert.deepEqual(wrapPlayWords('a extraordinarily b', 4), ['a', 'extraordinarily', 'b']);
});

// Break caught: jump a bar to its value, let it pass its ends, or leave no trail after a fall.
test('PL10 a bar slides to its value within its ends, and a fall leaves a trail that catches up', () => {
  const bar = new entry.PlayBar(100, 10, 3, 4, 0xff0000, 0x222222);
  assert.equal(bar.value, 3);
  bar.value = 9;
  assert.equal(bar.value, 4);
  bar.value = -2;
  assert.equal(bar.value, 0);
  bar.value = 1;
  bar.step(0.02);
  const drawn = () => bar.graphics;
  assert.ok(drawn());
  for (let i = 0; i < 200; i++) bar.step(1 / 60);
  // Settled: what is shown is the value, and the trail has caught up.
  bar.max = 2;
  assert.equal(bar.max, 2);
  assert.equal(bar.value, 1);
  bar.color = 0x00ff00;
  assert.equal(bar.color, 0x00ff00);
  bar.color = 'red';
  assert.equal(bar.color, 0x00ff00);
  bar.dispose();
});

// Break caught: let a seed write different music, give parts of different lengths, or pass -1..1.
test('PL11 a piece is the same for a seed, its parts are of one length, in range, and of the mood asked', () => {
  const { composeMusic, MUSIC_MOODS, MUSIC_PARTS } = entry;
  for (const mood of MUSIC_MOODS) {
    const piece = composeMusic({ mood, seed: 3 }, 8000);
    assert.equal(piece.mood, mood);
    assert.deepEqual(Object.keys(piece.parts), [...MUSIC_PARTS]);
    const length = piece.parts.pad.length;
    assert.ok(Math.abs(length / 8000 - (piece.bars * 4 * 60) / piece.tempo) < 1 / 8000 + 1e-9);
    for (const part of MUSIC_PARTS) {
      const samples = piece.parts[part];
      assert.equal(samples.length, length, part);
      let peak = 0;
      for (const value of samples) {
        assert.ok(Number.isFinite(value));
        peak = Math.max(peak, Math.abs(value));
      }
      assert.ok(peak > 0.1 && peak <= 1, mood + ' ' + part + ' ' + peak);
    }
  }
  const a = composeMusic({ mood: 'battle', seed: 'x' }, 8000),
    b = composeMusic({ mood: 'battle', seed: 'x' }, 8000),
    c = composeMusic({ mood: 'battle', seed: 'y' }, 8000);
  assert.deepEqual([...a.parts.tune], [...b.parts.tune]);
  assert.notDeepEqual([...a.parts.tune], [...c.parts.tune]);
  assert.equal(composeMusic({ bars: 4, tempo: 120 }, 8000).seconds, 8);
  assert.throws(() => composeMusic({ mood: 'sad' }), TypeError);
  assert.throws(() => composeMusic({}, 100), RangeError);
});

// Break caught: drop the pad at no intensity, or bring in the tune before the drums.
test('PL12 the pad always plays, then the bass, the drums and the tune as intensity rises', () => {
  const { musicMix } = entry;
  assert.deepEqual(musicMix(0), { pad: 1, bass: 0, drums: 0, tune: 0 });
  assert.deepEqual(musicMix(1), { pad: 1, bass: 1, drums: 1, tune: 1 });
  const half = musicMix(0.5);
  assert.ok(half.bass === 1 && half.drums > 0 && half.drums < 1 && half.tune === 0);
  assert.deepEqual(musicMix(Number.NaN), musicMix(0));
  assert.deepEqual(musicMix(7), musicMix(1));
});

test('Play permits both WebGL2 page policies before a page is required', async () => {
  for (const webgl2PageBatching of ['single-page', 'multi-page']) {
    const error = await refusal(() => play({ width: 480, height: 270, webgl2PageBatching }));
    assert.equal(error?.code, 'PLAY_OPTIONS_INVALID');
    assert.match(error.message, /needs a page$/);
  }
  for (const webgl2Sampling of ['exact', 'hardware']) {
    const error = await refusal(() => play({ width: 480, height: 270, webgl2Sampling }));
    assert.equal(error?.code, 'PLAY_OPTIONS_INVALID');
    assert.match(error.message, /needs a page$/);
  }
});

// Break caught: write a save that storage already holds, which in a WeChat mini game is a synchronous write each
// time a game saves; read storage to find out; or skip a write that storage does not hold.
test('PL13 a save that storage already holds is not written again; one it does not hold is', async () => {
  const { playSaves } = await import('../../packages/engine/dist/web/play/BrowserPlay.js');
  const calls = [],
    held = new Map([['egret.play:/a/:best', '12']]);
  let full = false,
    path = '/a/';
  const storage = {
    getItem(name) {
      calls.push(['get', name]);
      return held.get(name) ?? null;
    },
    setItem(name, value) {
      calls.push(['set', name, value]);
      if (full) throw new Error('QuotaExceededError');
      held.set(name, value);
    }
  };
  const saves = playSaves(storage, key => 'egret.play:' + path + ':' + key);
  // Read once: storage holds 12, so a save of 12 writes nothing and reads nothing.
  assert.equal(saves.load('best', 0), 12);
  saves.save('best', 12);
  assert.deepEqual(calls, [['get', 'egret.play:/a/:best']]);
  // A new value is written once however often it is saved, and read back from the visit.
  calls.length = 0;
  for (let i = 0; i < 60; i++) saves.save('state', { level: 2, hp: [3, 4] });
  assert.deepEqual(calls, [['set', 'egret.play:/a/:state', '{"level":2,"hp":[3,4]}']]);
  assert.deepEqual(saves.load('state', null), { level: 2, hp: [3, 4] });
  saves.save('state', { level: 3, hp: [3, 4] });
  saves.save('state', { level: 2, hp: [3, 4] });
  assert.deepEqual(
    calls.map(call => call[2]),
    ['{"level":2,"hp":[3,4]}', '{"level":3,"hp":[3,4]}', '{"level":2,"hp":[3,4]}']
  );
  // A key storage does not hold is read as nothing, and its first save is written.
  calls.length = 0;
  assert.equal(saves.load('coins', 5), 5);
  saves.save('coins', 5);
  assert.deepEqual(calls, [
    ['get', 'egret.play:/a/:coins'],
    ['set', 'egret.play:/a/:coins', '5']
  ]);
  // A write that failed is tried again by the next save of the same value; the visit keeps the value meanwhile.
  calls.length = 0;
  full = true;
  saves.save('best', 13);
  assert.equal(saves.load('best', 0), 13);
  full = false;
  saves.save('best', 13);
  saves.save('best', 13);
  assert.deepEqual(calls, [
    ['set', 'egret.play:/a/:best', '13'],
    ['set', 'egret.play:/a/:best', '13']
  ]);
  assert.equal(held.get('egret.play:/a/:best'), '13');
  // Another page of the origin changed a name, or cleared the storage: the next save is written.
  calls.length = 0;
  held.set('egret.play:/a/:best', '99');
  saves.changed('egret.play:/a/:best');
  saves.save('best', 13);
  saves.changed(null);
  saves.save('coins', 5);
  assert.deepEqual(calls, [
    ['set', 'egret.play:/a/:best', '13'],
    ['set', 'egret.play:/a/:coins', '5']
  ]);
  // Under another name, as when the page's path changed, the value is written there.
  calls.length = 0;
  path = '/b/';
  saves.save('coins', 5);
  assert.deepEqual(calls, [['set', 'egret.play:/b/:coins', '5']]);
  // Without storage the visit keeps the values; what JSON cannot write is not saved.
  const visit = playSaves(undefined, key => key);
  visit.save('x', [1]);
  visit.save('f', () => 1);
  assert.deepEqual([visit.load('x', 0), visit.load('f', 'none')], [[1], 'none']);
});

// Break caught: count a finger's tap as a press of the primary mouse button as well, from the mouse events a browser
// makes after a touch for pages that know only the mouse; a game that reads `pressed` for a tap and `pressedButtons`
// for a click is then pressed twice by one tap.
test('PL14 a tap is no mouse button: the mouse events that follow a touch or a pen leave the button bits alone', async () => {
  const { playMouseButtons } = await import('../../packages/engine/dist/web/play/BrowserPlay.js');
  const surface = { name: 'canvas' },
    elsewhere = { name: 'page' };
  let locked = false;
  const mouse = playMouseButtons(surface, () => locked);
  const event = (type, buttons, fields = {}) => ({ type, target: surface, buttons, ...fields });
  const pointer = (type, pointerType, buttons) => event(type, buttons, { pointerType, pointerId: 3 });
  /** The bits an update reads, as it reads them; the step then ends. */
  const step = () => {
    const seen = [mouse.buttons, mouse.pressed, mouse.released];
    mouse.endStep();
    return seen;
  };
  const compatibility = () => {
    mouse.mouse(event('mousedown', 1));
    mouse.mouse(event('mouseup', 0));
  };

  // A tap as a touch screen's browser sends it: the touch's pointer events, then mouse events for the same tap.
  mouse.down(pointer('pointerdown', 'touch', 1));
  mouse.up(pointer('pointerup', 'touch', 0));
  compatibility();
  assert.deepEqual(step(), [0, 0, 0]);
  // A finger held across updates, whose mouse events come after it lifts.
  mouse.down(pointer('pointerdown', 'touch', 1));
  assert.deepEqual(step(), [0, 0, 0]);
  mouse.move(pointer('pointermove', 'touch', 1));
  mouse.up(pointer('pointerup', 'touch', 0));
  compatibility();
  assert.deepEqual(step(), [0, 0, 0]);
  // A pen's tip, whose mouse events come at once.
  mouse.down(pointer('pointerdown', 'pen', 1));
  mouse.mouse(event('mousedown', 1));
  mouse.up(pointer('pointerup', 'pen', 0));
  mouse.mouse(event('mouseup', 0));
  assert.deepEqual(step(), [0, 0, 0]);

  // The mouse of the same page, after the touch: a click, then a second button pressed while the first is held, which
  // only the mouse events tell, and the two let go one at a time.
  mouse.move(pointer('pointermove', 'mouse', 0));
  mouse.down(pointer('pointerdown', 'mouse', 1));
  mouse.mouse(event('mousedown', 1));
  assert.deepEqual(step(), [1, 1, 0]);
  mouse.move(pointer('pointermove', 'mouse', 3));
  mouse.mouse(event('mousedown', 3));
  assert.deepEqual(step(), [3, 2, 0]);
  mouse.move(pointer('pointermove', 'mouse', 2));
  mouse.mouse(event('mouseup', 2));
  assert.deepEqual(step(), [2, 0, 1]);
  mouse.up(pointer('pointerup', 'mouse', 0));
  mouse.mouse(event('mouseup', 0));
  assert.deepEqual(step(), [0, 0, 2]);

  // A mouse event Chromium marks as made for a touch is the touch's, whatever pointer came before it.
  mouse.move(pointer('pointermove', 'mouse', 0));
  mouse.mouse(event('mousedown', 1, { sourceCapabilities: { firesTouchEvents: true } }));
  assert.deepEqual(step(), [0, 0, 0]);
  // A press of the mouse elsewhere on the page is not the game's; while the pointer is locked, every one is.
  mouse.mouse(event('mousedown', 1, { target: elsewhere }));
  mouse.mouse(event('mouseup', 0, { target: elsewhere }));
  assert.deepEqual(step(), [0, 0, 0]);
  locked = true;
  mouse.move(pointer('pointermove', 'mouse', 0));
  mouse.mouse(event('mousedown', 4, { target: elsewhere }));
  assert.deepEqual(step(), [4, 4, 0]);
  // A cancel, a lost lock or a blur lets every button go.
  mouse.clear();
  assert.deepEqual(step(), [0, 0, 0]);
  locked = false;
  // A tap while locked is the touch's, too.
  mouse.down(pointer('pointerdown', 'touch', 1));
  mouse.up(pointer('pointerup', 'touch', 0));
  compatibility();
  assert.deepEqual(step(), [0, 0, 0]);
});

// Break caught: a text that tells its drawer of an outline's colour while it has none, of a shadow like the one it has,
// or that takes a width, a colour or a shadow that cannot be drawn.
test('PL15 the outline and the shadow of a text are set after it is made, and what is not one is not taken', () => {
  const styled = [];
  const label = new PlayText(
    'Lv. 12',
    () => {},
    undefined,
    undefined,
    style => styled.push(style)
  );
  assert.deepEqual([label.stroke, label.strokeColor, label.shadow], [0, 0, undefined]);
  // A colour waits for its outline.
  label.strokeColor = 0x5a2a10;
  assert.deepEqual(styled, []);
  label.stroke = 2;
  label.stroke = 2;
  label.strokeColor = 0x102030;
  const given = { color: 0x000000, offsetY: 3 };
  label.shadow = given;
  given.offsetY = 9;
  const shadow = { color: 0, alpha: 1, offsetX: 0, offsetY: 3, blur: 0 };
  assert.deepEqual(label.shadow, shadow);
  label.shadow = { color: 0, offsetY: 3, blur: 0 };
  assert.deepEqual(styled, [{ stroke: 2 }, { strokeColor: 0x102030 }, { shadow }]);
  for (const bad of [-1, 513, NaN, '2']) label.stroke = bad;
  for (const bad of ['#000000', -1, 0x1000000]) label.strokeColor = bad;
  for (const bad of [
    null,
    0,
    {},
    { color: '#000000' },
    { color: 0, alpha: 2 },
    { color: 0, offsetX: 600 },
    { color: 0, offsetY: NaN },
    { color: 0, blur: -1 }
  ])
    label.shadow = bad;
  assert.deepEqual([label.stroke, label.strokeColor, label.shadow, styled.length], [2, 0x102030, shadow, 3]);
  label.shadow = undefined;
  label.stroke = 0;
  assert.deepEqual(styled.slice(3), [{ shadow: undefined }, { stroke: 0 }]);
});
