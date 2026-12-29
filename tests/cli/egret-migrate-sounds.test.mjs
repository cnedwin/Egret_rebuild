// SPDX-License-Identifier: Apache-2.0
/** Sounds that the code of a game makes itself, without a file: what is kept of them, and how two of them are compared. */
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';

import { hearSounds, playedSounds, printSounds } from '../../tools/egret-migrate/rewrite/game-page.mjs';
import {
  compareSounds,
  createEar,
  inChorus,
  madeGap,
  madeSounds
} from '../../tools/egret-migrate/rewrite/review-judge.mjs';

/** The classes of a browser that make sound, as far as a page is asked about them. Nothing sounds here. */
const AUDIO = `
  class AudioParam {
    #value;
    constructor(value) { this.#value = this.defaultValue = value; }
    get value() { return this.#value; }
    set value(next) { this.#value = next; }
    setValueAtTime() { return this; }
    linearRampToValueAtTime() { return this; }
    exponentialRampToValueAtTime() { return this; }
    setTargetAtTime() { return this; }
    setValueCurveAtTime() { return this; }
    cancelScheduledValues() { return this; }
  }
  class AudioNode extends EventTarget {
    constructor(context) { super(); this.context = context; }
    connect(to) { return to; }
    disconnect() {}
  }
  class GainNode extends AudioNode { gain = new AudioParam(1); }
  class AnalyserNode extends AudioNode {}
  class BiquadFilterNode extends AudioNode {
    type = 'lowpass';
    frequency = new AudioParam(350);
    detune = new AudioParam(0);
    Q = new AudioParam(1);
    gain = new AudioParam(0);
  }
  class OscillatorNode extends AudioNode {
    type = 'sine';
    frequency = new AudioParam(440);
    detune = new AudioParam(0);
    start(when) { this.row = begun(this, this.type + ' ' + this.frequency.value + ' Hz', true, when); }
    stop(when) { this.row[2] = false; this.row[4] = Math.round((when - this.from) * 1e3) / 1e3; }
  }
  class AudioBufferSourceNode extends AudioNode {
    buffer = null;
    loop = false;
    playbackRate = new AudioParam(1);
    start(when) { begun(this, this.buffer.duration * 1000 + ' ms', this.loop, when); }
    stop() {}
  }
  class BaseAudioContext extends EventTarget { async decodeAudioData() {} }
  class AudioContext extends BaseAudioContext {
    currentTime = 0;
    destination = new AudioNode(this);
    createMediaElementSource() {}
  }
  function begun(node, name, loop, when) {
    node.from = Math.max(when, node.context.currentTime);
    const row = [Math.round(node.from * 1000), name, loop, 1];
    __compare.sounds.push(row);
    return row;
  }`;

/** A page that hears what is played in it. `drawn` are the sounds that were drawn, as the page was told of them. */
function openPage() {
  const drawn = [],
    page = vm.createContext({ EventTarget, Event, URL: class {}, Blob, crypto, queueMicrotask });
  Object.assign(page, {
    addEventListener() {},
    __compare: { sounds: [] },
    performance: { now: () => page.now },
    now: 0,
    __drawSounds: async parts => {
      drawn.push(JSON.parse(JSON.stringify(parts.map(([sound]) => sound))));
      return { getChannelData: () => new Float32Array([drawn.length]) };
    },
    __printSound: async () => ({ seconds: 0.2, loud: [0.02, 0.05, 0.01], high: [0, 0, 0], tones: [440, 440, 440] })
  });
  vm.runInContext(
    `var window = this; ${AUDIO} Object.assign(window, { AudioParam, AudioNode, GainNode, AudioContext,
    BiquadFilterNode, AnalyserNode, OscillatorNode, AudioBufferSourceNode, BaseAudioContext }); (${hearSounds})()`,
    page
  );
  const ask = async known => JSON.parse(JSON.stringify(await vm.runInContext(`(${playedSounds})`, page)(known)));
  return { page, drawn, ask, run: code => vm.runInContext(code, page) };
}

test('what the code makes in one frame is one sound, with all that was told to its numbers', async () => {
  const { page, drawn, ask, run } = openPage();
  run(`var context = new AudioContext(), master = new GainNode(context);
    master.gain.value = 0.5;
    master.connect(context.destination);
    var blip = (type, pitch, seconds, volume, wait = 0) => {
      const from = context.currentTime + wait, wave = new OscillatorNode(context), gain = new GainNode(context);
      wave.type = type;
      wave.frequency.value = pitch;
      gain.gain.setValueAtTime(volume, from);
      gain.gain.exponentialRampToValueAtTime(0.0001, from + seconds);
      wave.connect(gain);
      gain.connect(master);
      wave.start(from);
      wave.stop(from + seconds);
      return wave;
    };`);
  Object.assign(page, { now: 2000 });
  run(`context.currentTime = 2; blip('square', 880, 0.07, 0.05); blip('square', 1320, 0.09, 0.05, 0.07);`);
  await null;
  Object.assign(page, { now: 3000 });
  run(`context.currentTime = 3; blip('sine', 520, 0.12, 0.04);`);
  await null;
  const { sounds, on } = await ask([]);
  assert.deepEqual(
    sounds.map(({ index, at, name, loop, volume, made }) => [index, at, name, loop, volume, made]),
    [
      [0, 2000, 'square 880 Hz + square 1320 Hz', false, 0.05, true],
      [1, 3000, 'sine 520 Hz', false, 0.05, true]
    ]
  );
  assert.notEqual(sounds[0].sha256, sounds[1].sha256);
  // Each number begins with what it was by then, and goes on from the moment in which the wave begins.
  const wayOut = (volume, seconds) => [
    {
      kind: 'GainNode',
      to: [{ kind: 'GainNode', to: [{}], numbers: { gain: 0.5 } }],
      numbers: { gain: [volume, [['exponentialRampToValueAtTime', 0.0001, seconds]]] }
    }
  ];
  assert.deepEqual(drawn, [
    [
      { wave: 'square', wait: 0, seconds: 0.07, numbers: { frequency: 880, detune: 0 }, to: wayOut(0.05, 0.07) },
      { wave: 'square', wait: 0.07, seconds: 0.09, numbers: { frequency: 1320, detune: 0 }, to: wayOut(0.05, 0.09) }
    ],
    [{ wave: 'sine', wait: 0, seconds: 0.12, numbers: { frequency: 520, detune: 0 }, to: wayOut(0.04, 0.12) }]
  ]);
  assert.deepEqual(on.length, 3);
  // The same again needs not be drawn again, and what was told is not told twice.
  Object.assign(page, { now: 4000 });
  run(`context.currentTime = 4; blip('sine', 520, 0.12, 0.04);`);
  await null;
  const later = (await ask([])).sounds;
  assert.deepEqual([later.length, later[0].index, later[0].sha256, drawn.length], [1, 2, sounds[1].sha256, 2]);
});

test('a sound has its length even where the game took its samples away when it was over', async () => {
  const { ask, run } = openPage();
  run(`var context = new AudioContext(), click = new AudioBufferSourceNode(context);
    click.buffer = { duration: 0.785 };
    click.start(0);
    click.buffer = null;`);
  await null;
  const { sounds } = await ask([]);
  assert.deepEqual([sounds[0].name, sounds[0].seconds, sounds[0].loop], ['785 ms', 0.785, false]);
});

test('a sound that goes on is as loud as the game turns it now, and what leads nowhere is left out', async () => {
  const { page, drawn, ask, run } = openPage();
  run(`var context = new AudioContext(), hum = new OscillatorNode(context), gain = new GainNode(context),
      filter = new BiquadFilterNode(context), look = new AnalyserNode(context);
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(900, 0.5);
    filter.frequency.linearRampToValueAtTime(100, 0.9);
    filter.frequency.setTargetAtTime(400, 5, 0.2);
    filter.frequency.cancelScheduledValues(4);
    filter.frequency.setValueCurveAtTime(new Float32Array([1, 2, 3]), 3, 1);
    gain.gain.value = 0.2;
    hum.connect(filter);
    filter.connect(gain);
    gain.connect(look);
    look.connect(context.destination);
    hum.connect(new GainNode(context));
    context.currentTime = 1;
    hum.start(0);`);
  await null;
  const { sounds, on } = await ask([]);
  assert.deepEqual([sounds[0].loop, on], [true, [{ index: 0, volume: 0.05 }]]);
  // Of what never ends a second is enough to know it. An analyser changes nothing of it.
  assert.deepEqual(drawn, [
    [
      {
        ...{ wave: 'sine', wait: 0, seconds: 1, numbers: { frequency: 440, detune: 0 } },
        to: [
          {
            ...{ kind: 'BiquadFilterNode', type: 'highpass' },
            to: [{ kind: 'GainNode', to: [{}], numbers: { gain: 0.2 } }],
            numbers: { frequency: [100, [['setValueCurveAtTime', [1, 2, 3], 2, 1]]], detune: 0, Q: 1, gain: 0 }
          }
        ]
      }
    ]
  ]);
  run('gain.gain.value = 0.1');
  assert.deepEqual((await ask([])).on, [{ index: 0, volume: 0.025 }]);
  Object.assign(page, { now: 2000 });
  run('hum.stop(1)');
  assert.deepEqual((await ask([])).on, []);
});

const RATE = 16000,
  listen = vm.createContext({ BaseAudioContext: class {} });
vm.runInContext(
  `var window = this;
   class AudioBuffer {
     constructor(samples) {
       Object.assign(this, { samples, length: samples.length, duration: samples.length / ${RATE}, numberOfChannels: 1 });
     }
     getChannelData() { return this.samples; }
   }
   (${printSounds})();
   var printOf = async samples => ({ ...(await __printSound(new AudioBuffer(samples))), made: true });`,
  listen
);
let seed = 7;
const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  /** Tones one after another, each with its seconds, its wave and its volume. Each of them dies away. */
  samplesOf = (...tones) =>
    tones.flatMap(([seconds, wave, volume = 0.1]) =>
      Array.from(
        { length: Math.round(seconds * RATE) },
        (_, i) => volume * wave(i / RATE) * Math.exp((-6 * i) / RATE / seconds)
      )
    ),
  soundOf = async (...tones) => listen.printOf(Float32Array.from(samplesOf(...tones))),
  sine = pitch => at => Math.sin(2 * Math.PI * pitch * at),
  square = pitch => at => ((pitch * at) % 1 < 0.5 ? 1 : -1),
  glide = (from, to, seconds) => at =>
    square(1)((from * seconds * ((to / from) ** (at / seconds) - 1)) / Math.log(to / from)),
  noise = () => 2 * chance() - 1;

test('a tone is told from noise, however low it is and however fast it glides', async () => {
  // The last waves are too few to tell.
  const tonesOf = async (...tone) => Array.from((await soundOf(tone)).tones, one => Math.round(one)).slice(0, -4);
  assert.deepEqual([...new Set(await tonesOf(0.4, sine(70)))], [70]);
  assert.ok((await tonesOf(0.2, square(880))).every(tone => Math.abs(tone - 880) < 9));
  const gliding = await tonesOf(0.2, glide(1200, 300, 0.2));
  // By the middle it is an octave down, and two at the end.
  assert.ok(Math.abs(gliding[0] - 1150) < 30 && Math.abs(gliding[8] - 570) < 30, String(gliding));
  assert.ok((await tonesOf(0.4, noise)).filter(Boolean).length < 2);
});

test('two sounds of code are one, whatever their volume, unless their tone, their length or their course is another', async () => {
  const isAnother = async (one, ...tones) => (madeGap(await soundOf(...tones), one) >= 4 ? 'another' : 'the same'),
    first = [0.07, square(880)],
    second = [0.09, square(1320)],
    coin = await soundOf(first, second);
  assert.equal(await isAnother(coin, [...first, 0.02], [...second, 0.02]), 'the same');
  // Half a tone lower.
  assert.equal(await isAnother(coin, first, [0.09, square(1246)]), 'another');
  assert.equal(await isAnother(coin, second, first), 'another');
  assert.equal(await isAnother(coin, first, [0.13, square(1320)]), 'another');
  const laser = await soundOf([0.2, glide(1200, 300, 0.2)]);
  assert.equal(await isAnother(laser, [0.2, glide(1200, 300, 0.2)]), 'the same');
  assert.equal(await isAnother(laser, [0.2, glide(300, 1200, 0.2)]), 'another');
  // Noise comes out otherwise each time, and that is no other sound. A tone of the same length is one.
  const hiss = await soundOf([0.3, noise]);
  assert.equal(await isAnother(hiss, [0.3, noise]), 'the same');
  assert.equal(await isAnother(hiss, [0.3, sine(3000)]), 'another');
  assert.equal(await isAnother(hiss, [0.3, at => noise() * Math.exp(20 * at) * 0.01]), 'another');
});

test('a sound of code is found among those of the original, and one that is nearly like it has to be heard', async () => {
  const made = async (name, sha256, ...tone) => ({ ...(await soundOf(tone)), name, sha256 }),
    cook = await made('sine 520 Hz, 120 ms', 'a', 0.12, sine(520)),
    tap = { ...(await made('tap_mp3', 'c', 0.5, square(300))), made: undefined },
    ear = createEar({
      originals: [cook, await made('square 180 Hz, 300 ms', 'b', 0.3, square(180)), tap]
    }),
    hear = async (...tone) => ear(await made('a sound of the new game', String(chance()), ...tone));
  assert.deepEqual(ear({ sha256: 'b', made: true }), { resource: 'square 180 Hz, 300 ms', by: 'bytes' });
  assert.deepEqual(await hear(0.12, sine(520), 0.03), { resource: 'sine 520 Hz, 120 ms', by: 'sound' });
  // The same tone of another wave.
  assert.deepEqual(await hear(0.12, square(520)), { resource: 'sine 520 Hz, 120 ms', by: 'sound', replaced: true });
  assert.deepEqual(await hear(0.3, square(190)), { asLong: 'square 180 Hz, 300 ms' });
  // Either game may as well play a file in which the other's sound was kept. Then the volume is told in another way.
  assert.deepEqual(ear({ ...cook, sha256: 'd', made: undefined }), {
    ...{ resource: 'sine 520 Hz, 120 ms', by: 'sound' },
    ...{ made: true, scale: Math.max(...cook.loud) }
  });
  assert.deepEqual(await hear(0.5, square(300), 0.4), {
    ...{ resource: 'tap_mp3', by: 'sound' },
    ...{ made: false, scale: 1 / Math.max(...tap.loud) }
  });
});

test('what the original makes in one frame is known where a new game plays a file for each', async () => {
  const [bell, coin] = [
      [[0.1, sine(700)]],
      [
        [0.07, square(880), 0.06],
        [0.09, square(1320), 0.06]
      ]
    ],
    /** A sound of the code, which may be made of others that begin in the same frame. */
    made = async (name, sha256, ...sounds) => {
      const all = sounds.map(tones => samplesOf(...tones)),
        [longest] = all.toSorted((one, other) => other.length - one.length),
        samples = longest.map((_, i) => all.reduce((sum, one) => sum + (one[i] ?? 0), 0));
      return { ...(await listen.printOf(Float32Array.from(samples))), name, sha256 };
    },
    [one, two] = [await made('sine 700 Hz', 'a', bell), await made('square 880 Hz', 'b', coin)],
    chord = await made('sine 700 Hz + square 880 Hz', 'c', bell, coin),
    twice = await made('sine 700 Hz + sine 700 Hz', 'd', bell, bell),
    originals = madeSounds([one, twice, two, chord, one]),
    file = (sound, at, volume = 1) => ({ ...sound, sha256: `${sound.sha256} as a file`, made: undefined, at, volume }),
    ear = createEar({ originals }),
    told = (...sounds) => inChorus(sounds, originals).map(one => one && ear(one).resource);
  // Two of the same at once are that one, only louder.
  assert.deepEqual(
    originals.map(one => one.name),
    ['sine 700 Hz, 100 ms', 'sine 700 Hz, 100 ms', 'square 880 Hz, 160 ms', 'sine 700 Hz + square 880 Hz, 160 ms']
  );
  assert.deepEqual(told(file(one, 0), file(two, 0)), ['sine 700 Hz + square 880 Hz, 160 ms', undefined]);
  // One may begin a frame later.
  assert.deepEqual(told(file(one, 0), file(two, 17)), ['sine 700 Hz + square 880 Hz, 160 ms', undefined]);
  assert.deepEqual(told(file(one, 0), file(two, 300)), ['sine 700 Hz, 100 ms', 'square 880 Hz, 160 ms']);
  // What the original never plays together stays apart.
  const hum = await made('sine 200 Hz', 'e', [[0.12, sine(200)]]);
  assert.equal(inChorus([file(one, 0), file(hum, 0)], originals)[1].name, 'sine 200 Hz');
  const [doubled, none] = inChorus([file(one, 0, 0.5), file(one, 0, 0.5)], originals);
  assert.equal(none, undefined);
  assert.ok(Math.abs(doubled.volume - Math.max(...one.loud)) < 1e-6, 'as loud as both');
});

test('a sound of code is softer than a file at the same number, and is heard all the same', () => {
  const played = (volume, more) => ({
      sounds: [{ name: 'cook', at: 0, press: 0, since: 0, seconds: 0.1, loop: false, volume, ...more }],
      ...{ presses: [], on: new Map() }
    }),
    judge = more =>
      compareSounds([{ name: 'first', old: played(0.004, more), new: played(0.0001, more) }]).notes.length;
  assert.deepEqual([judge({ made: true }), judge({})], [1, 0]);
});
