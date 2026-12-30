#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Usage: node tools/lip-sync.mjs <speech.wav> --face <name> [options]
//        node tools/lip-sync.mjs <timing.json | labels.txt> --face <name> [options]
// Makes the mouth of a speaking face, as a `face` track for the `tracks` of a cutscene (parseCutscene3D of
// @egret/engine/world3d). It runs ahead of time, in Node, and needs nothing but this folder.
//
//   --face <name>    the face the cutscene's player is given under this name
//   --at <seconds>   when the speech starts in the cutscene; default 0
//   --lead <seconds> how far the lips run ahead of the sound; default 0.04
//   --layer <name>   the layer of the face; default "mouth"
//   --name <name>    a name for the track
//   --text           the labels of a text file are words, not sounds
//   --out <file>     write there instead of to the screen
//
// From a WAV it finds, by signal processing, how far the mouth is open, whether the lips are rounded or spread, and
// when they are shut (tools/lip-sync/analyze.mjs). From a table of times it knows more: which sounds close the lips or
// touch the teeth. A table is JSON, [{ "start": 0, "end": 0.2, "sound": "AA1" }] or with "text" and words or pinyin
// in place of "sound", or lines of `start end label`. An empty text label rests. Han characters use one Mandarin
// reading apiece from the offline mandarin.txt table (Unicode 17.0.0 kMandarin). Unknown letters keep a neutral
// open-close motion. For a name or another reading, override the entire entry with space-separated syllables,
// e.g. { "start": 0, "end": 0.5, "text": "银行", "pinyin": "yin2 hang2" }. Use sound entries for precise timing.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { analyzeSpeech, mouthFrames } from './lip-sync/analyze.mjs';
import { mouthTrack } from './lip-sync/poses.mjs';
import { parseTiming, timedFrames } from './lip-sync/timing.mjs';
import { readWav } from './lip-sync/wav.mjs';

export { MOUTH_SHAPES } from './lip-sync/poses.mjs';
export { analyzeSpeech, mouthFrames, mouthTrack, parseTiming, readWav, timedFrames };

/** The face track for the bytes of a WAV file. */
export function trackFromWav(bytes, options = {}) {
  const { rate, samples } = readWav(bytes),
    { times, frames } = mouthFrames(analyzeSpeech(samples, rate), options.lead);
  return mouthTrack(times, frames, options);
}
/** The face track for timed sounds or words. */
export function trackFromTiming(entries, options = {}) {
  const { times, frames } = timedFrames(entries, options.lead);
  return mouthTrack(times, frames, options);
}

function parse(values) {
  const options = {};
  let input;
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (value === '--text') options.text = true;
    else if (['--face', '--at', '--lead', '--layer', '--name', '--out'].includes(value)) {
      const next = values[++i];
      if (next === undefined) throw new Error(value + ' needs a value');
      const number = value === '--at' || value === '--lead';
      if (number && !(next.trim() !== '' && Number(next) >= 0)) throw new Error(value + ' must be 0 or more seconds');
      options[value.slice(2)] = number ? Number(next) : next;
    } else if (value.startsWith('--')) throw new Error('there is no option ' + value);
    else if (input) throw new Error('give one input file');
    else input = value;
  }
  if (!input) throw new Error('name a WAV file or a table of times');
  if (!options.face) throw new Error('name the face with --face');
  return { input, options };
}

/** Run the command line; returns the exit code. */
export function main(values) {
  let request;
  try {
    request = parse(values);
  } catch (error) {
    console.error(
      error.message + '\nUsage: node tools/lip-sync.mjs <speech.wav | timing.json | labels.txt> --face <name>'
    );
    return 2;
  }
  const { input, options } = request;
  try {
    const bytes = fs.readFileSync(input),
      sound = /\.wav$/i.test(input) || bytes.toString('latin1', 0, 4) === 'RIFF',
      track = sound
        ? trackFromWav(bytes, options)
        : trackFromTiming(parseTiming(bytes.toString('utf8'), options.text ? 'text' : 'sound'), options),
      json = JSON.stringify(track) + '\n';
    if (options.out) {
      fs.writeFileSync(options.out, json);
      const { times } = track.curves;
      console.log(`Wrote ${times.length} keys from ${times[0]} to ${times[times.length - 1]} s to ${options.out}`);
    } else process.stdout.write(json);
    return 0;
  } catch (error) {
    console.error(input + ': ' + error.message);
    return 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = main(process.argv.slice(2));
