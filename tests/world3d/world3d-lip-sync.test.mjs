// SPDX-License-Identifier: Apache-2.0
// The lip-sync tool, on speech made in code whose sounds are known. Recordings of people are not among the tests, so
// the shares below say how well it tells clean synthetic vowels apart and nothing about real speech.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { FACE_SHAPES_3D, parseCutscene3D } from '@egret/engine/world3d';
import { MOUTH_SHAPES, analyzeSpeech, readWav, trackFromTiming, trackFromWav } from '../../tools/lip-sync.mjs';
import { posesOfSound, posesOfText } from '../../tools/lip-sync/timing.mjs';
import { writeWav } from '../../tools/lip-sync/wav.mjs';
import { HILLENBRAND, PETERSON_BARNEY, hum, randomFrom, synthesize } from '../../examples/open-world/film/speech.mjs';

const TOOL = fileURLToPath(new URL('../../tools/lip-sync.mjs', import.meta.url));
const KIND = { i: 'wide', ɪ: 'wide', ɛ: 'wide', ɑ: 'open', ɔ: 'round', o: 'round', ʊ: 'round', u: 'round' };
const SIZE = { man: 1, woman: 1.17, child: 1.35 };

/** Speech of random vowels, hums, breaths and pauses, and the kind of each stretch of it. */
function speech(table, who, seed, noise) {
  const random = randomFrom(seed * 77),
    voices = table[who],
    vowels = Object.keys(KIND).filter(vowel => voices[vowel]),
    segments = [{ seconds: 0.3, kind: 'silence' }];
  for (let i = 0; i < 20; i++) random();
  for (let i = 0; i < 24; i++) {
    const vowel = vowels[Math.floor(random() * vowels.length)],
      next = random();
    segments.push({
      seconds: 0.1 + 0.1 * random(),
      formants: voices[vowel].map(formant => formant * (0.95 + 0.1 * random())),
      gain: 0.6 + 0.4 * random(),
      kind: KIND[vowel]
    });
    if (next < 0.2) segments.push({ ...hum(0.09, SIZE[who]), kind: 'closed' });
    else if (next < 0.35) segments.push({ seconds: 0.12, kind: 'silence' });
    else if (next < 0.45) segments.push({ seconds: 0.1, hiss: true, kind: 'breath' });
  }
  segments.push({ seconds: 0.3, kind: 'silence' });
  return { segments, samples: synthesize(segments, { pitch: voices.pitch * (0.9 + 0.2 * random()), noise, seed }) };
}

test('W3LIP01 open, rounded, spread and shut lips and silence are told apart in synthetic speech', () => {
  for (const [table, voices] of [
    [PETERSON_BARNEY, ['man', 'woman', 'child']],
    [HILLENBRAND, ['man', 'woman']]
  ])
    for (const who of voices) {
      const right = {},
        all = {};
      for (let seed = 1; seed <= 4; seed++) {
        const { segments, samples } = speech(table, who, seed, 0.01),
          frames = analyzeSpeech(samples, 16000);
        let start = 0;
        for (const { seconds, kind } of segments) {
          // The 25 ms on each side of a change belong to neither sound.
          for (const frame of frames) {
            if (frame.time <= start + 0.025 || frame.time >= start + seconds - 0.025) continue;
            all[kind] = (all[kind] ?? 0) + 1;
            right[kind] = (right[kind] ?? 0) + (frame.kind === kind ? 1 : 0);
          }
          start += seconds;
        }
      }
      const total = values => Object.values(values).reduce((sum, value) => sum + value, 0);
      assert.ok(total(right) / total(all) > 0.9, `${who}: ${total(right)} of ${total(all)}`);
      for (const kind of Object.keys(all))
        assert.ok(right[kind] / all[kind] > 0.7, `${who} ${kind}: ${right[kind]} of ${all[kind]}`);
    }
});

test('W3LIP02 a WAV file becomes a track a cutscene takes, a little ahead of the sound', () => {
  const { i, ɑ, u } = PETERSON_BARNEY.man,
    samples = synthesize([
      { seconds: 0.5 },
      { seconds: 0.4, formants: ɑ },
      { seconds: 0.4, formants: i },
      { seconds: 0.4, formants: u },
      { seconds: 0.5 }
    ]),
    track = trackFromWav(writeWav(samples, 16000), { face: 'hero', at: 2 });
  parseCutscene3D({ format: 'egret-cutscene', version: 1, duration: 5, tracks: [track] });
  const { times, shapes } = track.curves;
  for (const shape of Object.keys(shapes)) assert.ok(MOUTH_SHAPES.includes(shape) && FACE_SHAPES_3D.includes(shape));
  const value = (shape, time) => {
    if (!shapes[shape]) return 0;
    const next = times.findIndex(key => key >= time),
      [a, b] = [times[next - 1], times[next]],
      [from, to] = [shapes[shape][next - 1], shapes[shape][next]];
    return from + ((to - from) * (time - a)) / (b - a);
  };
  assert.ok(value('jawOpen', 2.4) < 0.02, 'shut before');
  assert.ok(value('jawOpen', 2.7) > 0.6, 'a');
  assert.ok(value('mouthStretchLeft', 3.1) > 0.4 && value('jawOpen', 3.1) < 0.3, 'i');
  assert.ok(value('mouthPucker', 3.5) > 0.6 && value('mouthStretchLeft', 3.5) < 0.05, 'u');
  assert.ok(value('jawOpen', 4.1) < 0.02, 'shut after');
  // Half open before the sound begins at 2.5.
  const opens = times[shapes.jawOpen.findIndex(jaw => jaw > 0.35)];
  assert.ok(opens > 2.42 && opens <= 2.51, 'opens at ' + opens);
  // Far fewer keys than the hundred frames a second they stand for, no more than eight shapes.
  assert.ok(times.length < 60, times.length + ' keys');
  assert.ok(Object.keys(shapes).length <= 8);
});

test('W3LIP03 every kind of WAV reads the same, and what is not one is refused', () => {
  const samples = Float32Array.from({ length: 1600 }, (_, i) => 0.5 * Math.sin(i / 7));
  const wav = (code, bits, channels, write) => {
    const wide = bits / 8,
      bytes = Buffer.alloc(56 + samples.length * wide * channels);
    bytes.write('RIFF', 0);
    bytes.write('WAVEfmt ', 8);
    bytes.writeUInt32LE(16, 16);
    bytes.writeUInt16LE(code, 20);
    bytes.writeUInt16LE(channels, 22);
    bytes.writeUInt32LE(16000, 24);
    bytes.writeUInt16LE(bits, 34);
    // A chunk of another program lies before the sound.
    bytes.write('LIST', 36);
    bytes.writeUInt32LE(4, 40);
    bytes.write('data', 48);
    bytes.writeUInt32LE(samples.length * wide * channels, 52);
    samples.forEach((value, i) => {
      for (let c = 0; c < channels; c++) write(bytes, 56 + (i * channels + c) * wide, value);
    });
    return bytes;
  };
  const kinds = [
    wav(1, 8, 1, (bytes, at, value) => bytes.writeUInt8(Math.round(value * 127) + 128, at)),
    wav(1, 16, 2, (bytes, at, value) => bytes.writeInt16LE(Math.round(value * 32767), at)),
    wav(1, 24, 1, (bytes, at, value) => bytes.writeIntLE(Math.round(value * 8388607), at, 3)),
    wav(1, 32, 1, (bytes, at, value) => bytes.writeInt32LE(Math.round(value * 2147483647), at)),
    wav(3, 32, 2, (bytes, at, value) => bytes.writeFloatLE(value, at))
  ];
  for (const bytes of kinds) {
    const read = readWav(bytes);
    assert.equal(read.rate, 16000);
    assert.equal(read.samples.length, samples.length);
    read.samples.forEach((value, i) => assert.ok(Math.abs(value - samples[i]) < 0.01));
  }
  assert.throws(
    () => readWav(Buffer.from('an mp3 file, or anything else that is not one and is long enough')),
    /not a WAV/
  );
  assert.throws(() => readWav(writeWav(samples, 8000)), /at 8000 Hz.*16000/);
});

test('W3LIP04 a table of sounds or words gives the shapes that sound alone cannot', () => {
  assert.deepEqual(posesOfSound('AA1'), ['open']);
  assert.deepEqual(posesOfSound('m'), ['closed']);
  assert.deepEqual(posesOfSound('aʊ'), ['open', 'tight']);
  assert.deepEqual(posesOfSound('sil'), ['rest']);
  assert.deepEqual(posesOfText('nǐ hǎo'), ['narrow', 'wide', 'open', 'round']);
  assert.deepEqual(posesOfText('ma3 fu2'), ['closed', 'open', 'teeth', 'tight']);
  assert.equal(posesOfText('你好').length, 4);
  const track = trackFromTiming(
    [
      { start: 0.2, end: 0.4, sound: 'AA1' },
      { start: 0.4, end: 0.5, sound: 'M' },
      { start: 0.5, end: 0.7, sound: 'UW' },
      { start: 1.5, end: 1.9, text: 'see' }
    ],
    { face: 'hero', lead: 0 }
  );
  parseCutscene3D({ format: 'egret-cutscene', version: 1, duration: 3, tracks: [track] });
  const { times, shapes } = track.curves,
    during = (from, to) => times.map((time, i) => i).filter(i => times[i] >= from && times[i] <= to);
  assert.ok(during(0.2, 0.4).some(i => shapes.jawOpen[i] > 0.6));
  assert.ok(
    during(0.4, 0.5).some(i => shapes.jawOpen[i] === 0 && shapes.mouthPressLeft[i] > 0.3),
    'lips shut on m'
  );
  assert.ok(during(0.5, 0.7).some(i => shapes.mouthPucker[i] > 0.7));
  assert.ok(
    during(0.75, 1.45).some(i => shapes.jawOpen[i] === 0 && shapes.mouthPucker[i] === 0),
    'rests in the gap'
  );
  assert.ok(during(1.5, 1.9).some(i => shapes.mouthStretchLeft[i] > 0.4));
  assert.equal(shapes.jawOpen.at(-1), 0);
  assert.throws(() => trackFromTiming([{ start: 0, end: 1, sound: '??' }], { face: 'a' }), /entry 0.*not a sound/);
  assert.throws(
    () =>
      trackFromTiming(
        [
          { start: 0, end: 1, sound: 'AA' },
          { start: 0.5, end: 2, sound: 'M' }
        ],
        { face: 'a' }
      ),
    /entry 1: starts at 0.5/
  );
});

test('W3LIP05 the command line writes a track, and says what is wrong', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'lip-'));
  try {
    const wav = path.join(folder, 'line.wav'),
      labels = path.join(folder, 'line.txt'),
      out = path.join(folder, 'line.json');
    fs.writeFileSync(
      wav,
      writeWav(synthesize([{ seconds: 0.2 }, { seconds: 0.3, formants: [730, 1090, 2440] }]), 16000)
    );
    fs.writeFileSync(labels, '0.0\t0.3\tni3\n0.3\t0.6\thao3\n');
    const run = (...values) => spawnSync(process.execPath, [TOOL, ...values], { encoding: 'utf8' });
    const track = JSON.parse(
      execFileSync(process.execPath, [TOOL, wav, '--face', 'hero', '--name', 'line'], { encoding: 'utf8' })
    );
    assert.equal(track.face, 'hero');
    assert.equal(track.name, 'line');
    assert.equal(run(labels, '--face', 'hero', '--text', '--at', '1', '--out', out).status, 0);
    assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).curves.times[0], 1);
    const lost = run(path.join(folder, 'none.wav'), '--face', 'a');
    assert.equal(lost.status, 1);
    assert.match(lost.stderr, /none\.wav/);
    const unsure = run(wav);
    assert.equal(unsure.status, 2);
    assert.match(unsure.stderr, /--face/);
  } finally {
    fs.rmSync(folder, { recursive: true });
  }
});

test('W3LIP06 sounds that follow closer than a millisecond still make a track a cutscene takes', () => {
  // As a careless table has them: sounds of a third of a millisecond, whose keys round to one time.
  const track = trackFromTiming(
      [
        { start: 0.1, end: 0.6, sound: 'AA1' },
        { start: 0.6, end: 0.6003, sound: 'T' },
        { start: 0.6003, end: 0.6006, sound: 'M' },
        { start: 0.6006, end: 0.8, sound: 'OW' }
      ],
      { face: 'hero', at: 1.00005 }
    ),
    { times, shapes } = track.curves;
  for (let i = 1; i < times.length; i++) assert.ok(times[i] > times[i - 1], times[i - 1] + ', ' + times[i]);
  for (const values of Object.values(shapes)) {
    assert.equal(values.length, times.length);
    assert.equal(values.at(-1), 0);
  }
  parseCutscene3D({ format: 'egret-cutscene', version: 1, duration: 5, tracks: [track] });
});
