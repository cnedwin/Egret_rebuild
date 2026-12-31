// SPDX-License-Identifier: Apache-2.0
// Convert timed phonemes or text to mouth poses. Timed sounds retain precedence over spelling heuristics.
import { readFileSync } from 'node:fs';
import { MOUTH_SHAPES, POSES } from './poses.mjs';

const ARPABET = {
  AA: ['open'],
  AE: ['open'],
  AH: ['mid'],
  AO: ['round'],
  AW: ['open', 'tight'],
  AY: ['open', 'wide'],
  EH: ['halfWide'],
  ER: ['mid'],
  EY: ['halfWide', 'wide'],
  IH: ['wide'],
  IY: ['wide'],
  OW: ['round', 'tight'],
  OY: ['round', 'wide'],
  UH: ['tight'],
  UW: ['tight'],
  AX: ['mid'],
  B: ['closed'],
  M: ['closed'],
  P: ['closed'],
  F: ['teeth'],
  V: ['teeth'],
  W: ['tight'],
  R: ['narrowRound'],
  SH: ['narrowRound'],
  ZH: ['narrowRound'],
  CH: ['narrowRound'],
  JH: ['narrowRound'],
  HH: ['mid']
};
for (const sound of ['D', 'DH', 'G', 'K', 'L', 'N', 'NG', 'S', 'T', 'TH', 'Y', 'Z']) ARPABET[sound] = ['narrow'];
const SILENCE = new Set(['', 'SIL', 'SP', 'SPN', 'PAU', 'H#', '<EPS>', '-', '_', '#']);
const IPA = {
  open: 'aɑæɐʌ',
  round: 'oɔɒɤ',
  tight: 'uʊwyʏɥ',
  wide: 'iɪɨ',
  halfWide: 'eɛøœ',
  mid: 'əɜɚɝh',
  closed: 'mbp',
  teeth: 'fvɱ',
  narrowRound: 'ʃʒɹɻʂʐɕʑ',
  narrow: 'nŋɲdtkgɡszlrjcxqθðɾʔɣ'
};
const ipaPose = new Map(Object.entries(IPA).flatMap(([pose, sounds]) => [...sounds].map(sound => [sound, pose])));

// Longest first, so that "sh" is not read as "s" and "h". A vowel counts twice as long as a consonant.
const LETTERS = [
  ['iao', ['wide', 'open', 'round']],
  ['uai', ['tight', 'open', 'wide']],
  ['iou', ['wide', 'round', 'tight']],
  ['sh', ['narrowRound']],
  ['ch', ['narrowRound']],
  ['zh', ['narrowRound']],
  ['th', ['narrow']],
  ['ph', ['teeth']],
  ['ng', ['narrow']],
  ['yu', ['tight']],
  ['ju', ['tight']],
  ['qu', ['tight']],
  ['xu', ['tight']],
  ['oo', ['tight']],
  ['ee', ['wide']],
  ['ea', ['wide']],
  ['ei', ['halfWide', 'wide']],
  ['ao', ['open', 'round']],
  ['ou', ['round', 'tight']],
  ['ow', ['round', 'tight']],
  ['ck', ['narrow']],
  ['a', ['open']],
  ['o', ['round']],
  ['e', ['mid']],
  ['i', ['wide']],
  ['u', ['tight']],
  ['ü', ['tight']],
  ['v', ['teeth']],
  ['y', ['wide']],
  ['w', ['tight']],
  ['b', ['closed']],
  ['p', ['closed']],
  ['m', ['closed']],
  ['f', ['teeth']],
  ['r', ['narrowRound']],
  ['j', ['narrow']],
  ['h', []]
];
const VOWELS = new Set(['open', 'mid', 'wide', 'halfWide', 'round', 'tight']);

// Load the offline, single-character readings only when we first meet Han text. Keep syllables separate:
// joining the e of 可 to the a of 爱 would be read as the one sound "ea" in English.
let readings;
function spellHan(letter) {
  if (!readings) {
    const table = readFileSync(new URL('./mandarin.txt', import.meta.url), 'utf8');
    readings = new Map();
    for (const line of table.split(/\r?\n/)) {
      if (!line || line.startsWith('#')) continue;
      const [reading, characters] = line.split(' ');
      for (const character of characters) readings.set(character, reading);
    }
  }
  const reading = readings.get(letter);
  return reading ? ' ' + reading + ' ' : letter;
}

/** Use Mandarin defaults for Han. Unknown letters still open and shut once. */
export function posesOfText(text) {
  if (!text.trim()) return ['rest'];
  const letters = text
      .replace(/\p{Script=Han}/gu, spellHan)
      .toLowerCase()
      .normalize('NFD')
      // Tone marks go, but the dots of ü stay.
      .replace(/[\u0300-\u0307\u0309-\u036f]/g, '')
      .normalize('NFC')
      // Only syllables written nv/lv or nu:/lu: use these aliases. Keep the v in "move" and "invest".
      .replace(/(?<![a-zü])([nl])(?:v|u:)(?=e?(?:[^a-zü]|$))/g, '$1ü'),
    poses = [];
  for (let at = 0; at < letters.length; ) {
    const found = LETTERS.find(([spelling]) => letters.startsWith(spelling, at));
    if (found) {
      poses.push(...found[1]);
      at += found[0].length;
      continue;
    }
    const letter = String.fromCodePoint(letters.codePointAt(at));
    at += letter.length;
    if (/[a-z]/.test(letter)) poses.push('narrow');
    else if (/\p{L}/u.test(letter)) poses.push('mid', 'narrow');
    else if (/[,.;:!?，。；：！？、…]/.test(letter)) poses.push('rest');
  }
  return poses;
}
/** The poses of one sound: ARPAbet with or without a stress digit, or IPA. Undefined for a name it does not know. */
export function posesOfSound(sound) {
  const plain = sound.trim(),
    upper = plain.toUpperCase();
  if (SILENCE.has(upper)) return ['rest'];
  const arpabet = ARPABET[upper.replace(/[0-2]$/, '')];
  // ARPAbet is written in capitals; a small letter is IPA.
  if (arpabet && (plain === upper || plain.length > 1)) return arpabet;
  const poses = [...plain.normalize('NFD')].flatMap(letter => ipaPose.get(letter) ?? []);
  return poses.length > 0 ? poses : undefined;
}

function entry(value, i) {
  const where = `entry ${i}`,
    { start, end, sound, text, pinyin } = value ?? {};
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start)
    throw new Error(`${where}: "start" and "end" must be seconds, with the end after the start`);
  if ((typeof sound === 'string') === (typeof text === 'string'))
    throw new Error(`${where}: give either "sound" (a phoneme) or "text" (a word or a line)`);
  if (
    pinyin !== undefined &&
    (typeof text !== 'string' ||
      typeof pinyin !== 'string' ||
      !/\p{Script=Latin}/u.test(pinyin) ||
      /[^\p{Script=Latin}\p{M}\p{P}\s0-5]/u.test(pinyin))
  )
    throw new Error(`${where}: "pinyin" needs "text" and a nonempty reading in Latin letters`);
  const poses = typeof sound === 'string' ? posesOfSound(sound) : posesOfText(pinyin ?? text);
  if (!poses) throw new Error(`${where}: "${sound}" is not a sound of ARPAbet or IPA`);
  return { start, end, poses };
}
/** Entries from JSON, `[{ start, end, sound | text }]`, or from lines of `start end label`, as Audacity exports. */
export function parseTiming(source, labels = 'sound') {
  if (/^\s*[[{]/.test(source)) {
    const value = JSON.parse(source);
    if (!Array.isArray(value)) throw new Error('the timing must be a list of entries');
    return value;
  }
  return source
    .split(/\r?\n/)
    .filter(line => line.trim() !== '')
    .map((line, i) => {
      const [, start, end, label] = /^\s*(\S+)\s+(\S+)\s*(.*?)\s*$/.exec(line) ?? [];
      if (!Number.isFinite(Number(start)) || !Number.isFinite(Number(end)))
        throw new Error(`line ${i + 1}: must be "start end label", with times in seconds`);
      return { start: Number(start), end: Number(end), [labels]: label };
    });
}

/** Frames of mouth poses for timed entries, in the form `mouthTrack` takes. */
export function timedFrames(entries, lead = 0.04) {
  if (entries.length === 0) throw new Error('the timing has no entries');
  const times = [0],
    frames = [[...POSES.rest]];
  const key = (time, name) => {
    const at = Math.max(0, time - lead),
      pose = [...POSES[name]];
    if (at <= times[times.length - 1] + 1e-4) {
      // Two keys at one time: lips that meet must be seen to meet.
      if (name === 'closed' || times.length === 1 || at === 0) frames[frames.length - 1] = pose;
    } else {
      times.push(at);
      frames.push(pose);
    }
  };
  let before = 0;
  entries.forEach((value, i) => {
    const { start, end, poses } = entry(value, i);
    if (start < before - 1e-6) throw new Error(`entry ${i}: starts at ${start}, before the entry ahead of it ends`);
    // The mouth rests in a gap long enough to notice.
    if (start - before > 0.15) {
      if (before > 0) key(before + 0.08, 'rest');
      key(start - 0.07, 'rest');
    }
    const shares = poses.map(name => (VOWELS.has(name) ? 2 : 1)),
      total = shares.reduce((sum, share) => sum + share, 0);
    let at = start;
    poses.forEach((name, k) => {
      const length = ((end - start) * shares[k]) / total,
        edge = Math.min(0.04, length * 0.3);
      key(at + edge, name);
      if (length > 0.08) key(at + length - edge, name);
      at += length;
    });
    before = end;
  });
  key(before + 0.08, 'rest');
  // The lead must not leave the mouth open at the end.
  times.push(times[times.length - 1] + 0.05);
  frames.push([...POSES.rest]);
  if (frames.some(frame => frame.length !== MOUTH_SHAPES.length)) throw new Error('internal: pose size');
  return { times, frames };
}
