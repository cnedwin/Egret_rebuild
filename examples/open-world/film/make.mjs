#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Usage: node examples/open-world/film/make.mjs
// Writes film.json: the script below, with the mouths of the speakers from the lip-sync tool.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { trackFromTiming, trackFromWav } from '../../../tools/lip-sync.mjs';
import { writeWav } from '../../../tools/lip-sync/wav.mjs';
import { LINES, segmentsOf } from './lines.mjs';
import { synthesize } from './speech.mjs';

const smooth = (...keys) => keys.map(([time, value]) => ({ time, value, ease: 'smooth' }));

/** When each line starts, who says it and what it says. */
const SPOKEN = [
  { line: 'arrived', time: 3.7, face: 'keeper', speaker: 'Keeper', text: '你终于来了。' },
  { line: 'rain', time: 6.5, face: 'messenger', speaker: 'Messenger', text: '路上下了一整夜的雨。' },
  { line: 'inside', time: 11.5, face: 'keeper', speaker: 'Keeper', text: '进来吧，灯还亮着。' }
];
const lengthOf = line => LINES[line].syllables.at(-1)[1] + 0.2;

const script = {
  format: 'egret-cutscene',
  version: 1,
  name: 'the-letter',
  duration: 15.5,
  poses: {
    smile: { mouthSmileLeft: 0.75, mouthSmileRight: 0.7, cheekSquintLeft: 0.5, cheekSquintRight: 0.5 },
    surprise: { browInnerUp: 0.8, browOuterUpLeft: 0.7, browOuterUpRight: 0.7, eyeWideLeft: 0.7, eyeWideRight: 0.7 },
    tired: { browInnerUp: 0.6, eyeBlinkLeft: 0.28, eyeBlinkRight: 0.28, mouthFrownLeft: 0.35, mouthFrownRight: 0.35 },
    lookDown: { eyeLookDownLeft: 0.8, eyeLookDownRight: 0.8, eyeBlinkLeft: 0.3, eyeBlinkRight: 0.3 }
  },
  tracks: [
    {
      type: 'camera',
      name: 'camera',
      blendOut: 0.8,
      shots: [
        {
          name: 'arrival',
          time: 0,
          position: smooth([0, [2.6, 1.75, 7.6]], [3.4, [1.5, 1.55, 4.6]]),
          lookAt: smooth([0, [-1.2, 1.2, 0]], [3.4, [-0.1, 1.3, 0]]),
          focalLength: 32,
          focus: 5,
          aperture: 8
        },
        {
          name: 'keeper',
          time: 3.4,
          position: smooth([3.4, [-1.3, 1.72, 0.52]], [6, [-1.12, 1.71, 0.48]]),
          lookAt: { object: 'keeperHead', offset: [0, 0.07, 0] },
          focalLength: 78,
          focus: { object: 'keeperHead' },
          aperture: 1.8,
          shake: { seed: 3, turn: 0.006, shift: 0.004 }
        },
        {
          name: 'messenger',
          time: 6.2,
          position: smooth([6.2, [0.5, 1.68, 0.62]], [9.2, [0.38, 1.67, 0.55]]),
          lookAt: { object: 'messengerHead', offset: [0, 0.07, 0] },
          focalLength: 66,
          focus: { object: 'messengerHead' },
          aperture: 1.8,
          shake: { seed: 8, turn: 0.007, shift: 0.005 }
        },
        {
          name: 'letter',
          time: 9.2,
          position: smooth([9.2, [0.1, 1.55, 2.7]], [11.4, [0.05, 1.5, 2.1]]),
          lookAt: [0, 1.36, 0],
          focalLength: 42,
          focus: { object: 'letter' },
          aperture: 2.8
        },
        {
          name: 'welcome',
          time: 11.4,
          position: smooth([11.4, [-0.42, 1.69, 0.66]], [13.4, [-0.32, 1.69, 0.6]]),
          lookAt: { object: 'keeperHead', offset: [0, 0.07, 0] },
          focalLength: 58,
          focus: { object: 'keeperHead' },
          aperture: 1.8,
          shake: { seed: 5, turn: 0.005, shift: 0.004 }
        },
        {
          name: 'leaving',
          time: 13.6,
          position: [
            { time: 13.6, value: [1.3, 1.6, 3.6], ease: 'spline' },
            { time: 14.6, value: [1.9, 2.4, 5.4], ease: 'spline' },
            { time: 15.5, value: [2.6, 3.4, 7.6], ease: 'spline' }
          ],
          lookAt: [0.1, 1.3, 0],
          focalLength: smooth([13.6, 40], [15.5, 30]),
          focus: 5,
          aperture: 8
        }
      ]
    },
    {
      type: 'animation',
      actor: 'messenger',
      clips: [
        { clip: 'stand', time: 0, duration: 15.5 },
        { clip: 'walk', time: 0, duration: 3.5, fadeOut: 0.5 },
        { clip: 'give', time: 9.3, duration: 1.9, fadeIn: 0.5, fadeOut: 0.6, loop: false }
      ]
    },
    {
      type: 'animation',
      actor: 'keeper',
      clips: [
        { clip: 'stand', time: 0, duration: 15.5, offset: 3 },
        { clip: 'give', time: 9.7, duration: 2.6, fadeIn: 0.5, fadeOut: 0.8, loop: false },
        { clip: 'nod', time: 11.7, duration: 1.2, fadeIn: 0.2, fadeOut: 0.3, loop: false }
      ]
    },
    {
      type: 'object',
      object: 'messenger',
      position: [
        { time: 0, value: [-4.7, 0, 0] },
        { time: 2.9, value: [-1.0, 0, 0], ease: 'out' },
        { time: 3.5, value: [-0.6, 0, 0] }
      ],
      keep: true
    },
    {
      type: 'object',
      object: 'letter',
      visible: [
        { time: 0, value: false },
        { time: 9.3, value: true },
        { time: 12.3, value: false }
      ],
      position: smooth(
        [9.3, [-0.35, 1.02, 0.14]],
        [9.9, [-0.12, 1.2, 0.16]],
        [10.5, [-0.1, 1.2, 0.16]],
        [11.2, [0.24, 1.18, 0.14]]
      ),
      rotation: smooth([9.3, [0, 0, 0.5]], [9.9, [0.2, 0.1, 0]], [11.2, [0.2, 0.1, -0.2]])
    },
    {
      type: 'object',
      object: 'flame',
      visible: [
        { time: 0, value: false },
        { time: 10.8, value: true }
      ],
      scale: smooth([10.8, [0.2, 0.2, 0.2]], [11.3, [1, 1, 1]]),
      keep: true
    },
    { type: 'effect', cues: [{ effect: 'sparks', time: 10.8, duration: 2 }] },
    { type: 'face', face: 'keeper', layer: 'idle', weight: 1 },
    { type: 'face', face: 'messenger', layer: 'idle', weight: 1 },
    {
      type: 'face',
      face: 'keeper',
      layer: 'expression',
      cues: [
        { pose: 'surprise', time: 3.3, duration: 1.7, fadeIn: 0.4, fadeOut: 0.6 },
        { pose: 'smile', time: 4.7, duration: 4.5, fadeIn: 0.6, fadeOut: 0.6, weight: 0.8 },
        { pose: 'lookDown', time: 9.6, duration: 1.6, fadeIn: 0.3, fadeOut: 0.3 },
        { pose: 'smile', time: 11.3, duration: 4.2, fadeIn: 0.5 }
      ]
    },
    {
      type: 'face',
      face: 'messenger',
      layer: 'expression',
      cues: [
        { pose: 'tired', time: 5.8, duration: 3.1, fadeIn: 0.3, fadeOut: 0.5 },
        { pose: 'smile', time: 8.5, duration: 7, fadeIn: 0.5 }
      ]
    },
    {
      type: 'subtitle',
      cues: SPOKEN.map(({ line, time, speaker, text }) => ({
        text,
        speaker,
        id: line,
        time,
        duration: Number((lengthOf(line) + 0.35).toFixed(3))
      }))
    },
    {
      type: 'sound',
      cues: SPOKEN.map(({ line, time }) => ({ sound: line, time, duration: Number(lengthOf(line).toFixed(3)) }))
    },
    {
      type: 'event',
      events: [
        { name: 'arrived', time: 3.5 },
        // The game must have the letter even when the film is skipped.
        { name: 'letter-given', time: 11.2, catchUp: true, data: { item: 'letter' } },
        { name: 'lamp-lit', time: 10.8, catchUp: true }
      ].sort((a, b) => a.time - b.time)
    }
  ]
};

/** The whole film. */
export function makeFilm() {
  const mouths = SPOKEN.map(({ line, time: at, face }) => {
    const { pitch, syllables, from } = LINES[line],
      options = { face, at, name: 'mouth ' + line };
    return from === 'sound'
      ? trackFromWav(writeWav(synthesize(segmentsOf(LINES[line]), { pitch }), 16000), options)
      : trackFromTiming(
          syllables.map(([start, end, text]) => ({ start, end, text })),
          options
        );
  });
  return { ...script, tracks: [...script.tracks, ...mouths] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  fs.writeFileSync(new URL('film.json', import.meta.url), JSON.stringify(makeFilm(), null, 1) + '\n');
}
