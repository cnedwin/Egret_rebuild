// SPDX-License-Identifier: Apache-2.0
// Plays a short score an AI wrote as a looping piece of game music, so a creator can hear a music direction before any
// music model is connected. A score names its tempo, its length in bars and a few tracks of notes; this renders it to a
// 16-bit mono WAV with simple instruments: lead, pluck, bell, pad, strings, bass and three drums.

const SAMPLE_RATE = 22050;

/** The longest a rendered piece may run, in seconds, whatever its score asks. */
const LONGEST_SECONDS = 40;

const NOTE_STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** The instruments a score may name. Any other name plays as the lead. */
export const SCORE_INSTRUMENTS = ['lead', 'pluck', 'bell', 'pad', 'strings', 'bass', 'kick', 'snare', 'hat'];

const DRUMS = new Set(['kick', 'snare', 'hat']);

/** The frequency of a note named like C4, F#3 or Bb2, or given as a MIDI number; null for anything else. */
export function noteFrequency(note) {
  let midi;
  if (typeof note === 'number' && Number.isFinite(note)) midi = note;
  else {
    const match = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(String(note ?? '').trim());
    if (!match) return null;
    const accidental = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0;
    midi = (Number(match[3]) + 1) * 12 + NOTE_STEPS[match[1].toUpperCase()] + accidental;
  }
  if (midi < 24 || midi > 108) return null;
  return 440 * 2 ** ((midi - 69) / 12);
}

const clamp = (value, low, high, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(high, Math.max(low, number)) : fallback;
};

/**
 * A score as it will be played: tempo 50 to 200, 1 to 16 bars of four beats, at most 8 tracks of at most 512 notes,
 * every note inside the loop. A note is `[startBeat, lengthBeats, pitch, velocity?]` or `{ t, d, n, v }`; a drum hit
 * needs only its start. Returns null when nothing in it can be played.
 */
export function readScore(score) {
  if (!score || typeof score !== 'object') return null;
  const bpm = clamp(score.bpm, 50, 200, 110);
  const bars = Math.round(clamp(score.bars, 1, 16, 4));
  const beats = bars * 4;
  const tracks = [];
  for (const track of (Array.isArray(score.tracks) ? score.tracks : []).slice(0, 8)) {
    if (!track || typeof track !== 'object') continue;
    const instrument = SCORE_INSTRUMENTS.includes(track.instrument) ? track.instrument : 'lead';
    const drum = DRUMS.has(instrument);
    const notes = [];
    for (const raw of (Array.isArray(track.notes) ? track.notes : []).slice(0, 512)) {
      const note = Array.isArray(raw)
        ? { t: raw[0], d: raw[1], n: raw[2], v: raw[3] }
        : typeof raw === 'number'
          ? { t: raw }
          : raw && typeof raw === 'object'
            ? raw
            : null;
      if (!note) continue;
      const start = Number(note.t);
      if (!Number.isFinite(start) || start < 0 || start >= beats) continue;
      const frequency = drum ? 0 : noteFrequency(note.n);
      if (!drum && frequency === null) continue;
      notes.push({
        start,
        length: clamp(note.d, 0.05, 16, drum ? 0.25 : 1),
        frequency,
        velocity: clamp(note.v, 0, 1, 0.8)
      });
    }
    if (notes.length) tracks.push({ instrument, volume: clamp(track.volume, 0, 1, 0.6), notes });
  }
  return tracks.length ? { bpm, bars, tracks } : null;
}

function envelope(t, length, { attack, decay, sustain, release }) {
  if (t < 0) return 0;
  if (t < attack) return t / attack;
  if (t < attack + decay) return 1 - (1 - sustain) * ((t - attack) / decay);
  if (t < length) return sustain;
  const after = t - length;
  return after < release ? sustain * (1 - after / release) : 0;
}

const SHAPES = {
  lead: { attack: 0.01, decay: 0.12, sustain: 0.6, release: 0.08 },
  pluck: { attack: 0.003, decay: 0.35, sustain: 0, release: 0.05 },
  bell: { attack: 0.002, decay: 1.2, sustain: 0, release: 0.2 },
  pad: { attack: 0.35, decay: 0.3, sustain: 0.8, release: 0.45 },
  strings: { attack: 0.18, decay: 0.2, sustain: 0.85, release: 0.3 },
  bass: { attack: 0.005, decay: 0.1, sustain: 0.8, release: 0.05 }
};

const TAU = Math.PI * 2;
const saw = phase => 2 * (phase - Math.floor(phase + 0.5));
const square = phase => (phase - Math.floor(phase) < 0.5 ? 1 : -1);
const triangle = phase => 1 - 4 * Math.abs(phase - Math.floor(phase + 0.5));

/** One sample of a pitched instrument, `t` seconds into a note of frequency `f`. */
function voice(instrument, f, t) {
  switch (instrument) {
    case 'pluck':
      return triangle(f * t) * 0.8 + Math.sin(TAU * 2 * f * t) * 0.2 * Math.exp(-t * 8);
    case 'bell':
      return Math.sin(TAU * f * t + 2.2 * Math.exp(-t * 3) * Math.sin(TAU * 3.5 * f * t));
    case 'pad':
      return (saw(f * t) + saw(f * 1.004 * t) + saw(f * 0.996 * t)) / 3;
    case 'strings':
      return saw(f * (1 + 0.003 * Math.sin(TAU * 5.5 * t)) * t);
    case 'bass':
      return triangle(f * t) * 0.8 + square(f * t) * 0.2;
    default: {
      const vibrato = t > 0.15 ? 0.004 * Math.sin(TAU * 5 * t) : 0;
      return square(f * (1 + vibrato) * t) * 0.55 + saw(f * t) * 0.25;
    }
  }
}

/** Some instruments sound through a gentle low-pass filter; this is its coefficient, 1 for none. */
const SOFTENED = { pad: 0.12, strings: 0.2, bass: 0.3, lead: 0.45 };

function renderNote(out, from, instrument, note, beatSeconds, gain, random) {
  const length = note.length * beatSeconds;
  if (DRUMS.has(instrument)) {
    const span = instrument === 'kick' ? 0.35 : instrument === 'snare' ? 0.22 : 0.07;
    let last = 0;
    for (let i = 0; i < span * SAMPLE_RATE; i++) {
      const at = from + i;
      if (at >= out.length) break;
      const t = i / SAMPLE_RATE;
      let sample;
      if (instrument === 'kick') {
        const f = 45 + 110 * Math.exp(-t * 28);
        sample = Math.sin(TAU * f * t) * Math.exp(-t * 9);
      } else if (instrument === 'snare') {
        sample = (random() * 2 - 1) * Math.exp(-t * 18) * 0.7 + Math.sin(TAU * 185 * t) * Math.exp(-t * 30) * 0.4;
      } else {
        const noise = random() * 2 - 1;
        sample = (noise - last) * Math.exp(-t * 60) * 0.5;
        last = noise;
      }
      out[at] += sample * gain;
    }
    return;
  }
  const shape = SHAPES[instrument] || SHAPES.lead;
  const smooth = SOFTENED[instrument] ?? 1;
  let filtered = 0;
  const total = Math.ceil((length + shape.release) * SAMPLE_RATE);
  for (let i = 0; i < total; i++) {
    const at = from + i;
    if (at >= out.length) break;
    const t = i / SAMPLE_RATE;
    const level = envelope(t, length, shape);
    if (level <= 0 && t > shape.attack) continue;
    filtered += smooth * (voice(instrument, note.frequency, t) - filtered);
    out[at] += filtered * level * gain;
  }
}

/** A seeded noise source, so the same score always renders the same bytes. */
function noiseFrom(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

/**
 * Renders a score to a WAV file: the loop played `loops` times, with a short room echo, faded in and out and brought
 * to a steady level. Returns null when the score holds nothing to play.
 */
export function renderScoreWav(input, { loops = 2 } = {}) {
  const score = readScore(input);
  if (!score) return null;
  const beatSeconds = 60 / score.bpm;
  const loopSeconds = score.bars * 4 * beatSeconds;
  const times = Math.max(1, Math.min(loops, Math.floor(LONGEST_SECONDS / loopSeconds) || 1));
  const tail = 1.2;
  const out = new Float32Array(
    Math.ceil(Math.min(LONGEST_SECONDS, loopSeconds * times) * SAMPLE_RATE + tail * SAMPLE_RATE)
  );
  const random = noiseFrom(score.bpm * 7919 + score.bars);
  for (let pass = 0; pass < times; pass++) {
    for (const track of score.tracks) {
      for (const note of track.notes) {
        const from = Math.round((pass * loopSeconds + note.start * beatSeconds) * SAMPLE_RATE);
        renderNote(out, from, track.instrument, note, beatSeconds, track.volume * note.velocity * 0.5, random);
      }
    }
  }
  // A short room: two echoes that fade.
  for (const [seconds, feedback] of [
    [0.031, 0.32],
    [0.047, 0.27]
  ]) {
    const delay = Math.round(seconds * SAMPLE_RATE);
    for (let i = delay; i < out.length; i++) out[i] += out[i - delay] * feedback * 0.5;
  }
  let peak = 0;
  for (const sample of out) peak = Math.max(peak, Math.abs(sample));
  const scale = peak > 0 ? 0.89 / peak : 0;
  const fadeIn = Math.round(0.01 * SAMPLE_RATE);
  const fadeOut = Math.round(0.8 * SAMPLE_RATE);
  const pcm = Buffer.alloc(44 + out.length * 2);
  for (let i = 0; i < out.length; i++) {
    const edge = Math.min(1, i / fadeIn, (out.length - 1 - i) / fadeOut);
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, out[i] * scale * edge)) * 32767), 44 + i * 2);
  }
  pcm.write('RIFF', 0, 'ascii');
  pcm.writeUInt32LE(36 + out.length * 2, 4);
  pcm.write('WAVE', 8, 'ascii');
  pcm.write('fmt ', 12, 'ascii');
  pcm.writeUInt32LE(16, 16);
  pcm.writeUInt16LE(1, 20);
  pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(SAMPLE_RATE, 24);
  pcm.writeUInt32LE(SAMPLE_RATE * 2, 28);
  pcm.writeUInt16LE(2, 32);
  pcm.writeUInt16LE(16, 34);
  pcm.write('data', 36, 'ascii');
  pcm.writeUInt32LE(out.length * 2, 40);
  return pcm;
}
