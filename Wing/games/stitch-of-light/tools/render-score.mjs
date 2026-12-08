// Rebuild the seven looping mono masters with: node tools/render-score.mjs
// Melody tokens carry scientific pitch and duration in beats. A dash is a rest.
// Percussion strings are sixteenth-note grids; 1..9 indicate the accent.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const sampleRate = 22050;
const tau = Math.PI * 2;
const semitones = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function frequency(name) {
  const note = /^([A-G])([#b]?)([2-7])$/.exec(name);
  if (!note) throw Error('Invalid score note ' + name);
  const alteration = note[2] === '#' ? 1 : note[2] === 'b' ? -1 : 0;
  return 440 * 2 ** (((Number(note[3]) + 1) * 12 + semitones[note[1]] + alteration - 69) / 12);
}

function strike(track, name, start, hz, seconds, strength) {
  const first = Math.round(start * sampleRate),
    count = Math.round(seconds * sampleRate);
  let random = 752357 + first,
    lastNoise = 0;
  const sin = Math.sin,
    exp = Math.exp;
  for (let i = 0; i < count; i++) {
    const t = i / sampleRate,
      phase = tau * hz * t;
    random = (Math.imul(1664525, random) + 1013904223) >>> 0;
    const noise = random / 2147483648 - 1;
    let value,
      attack = 0.004;
    switch (name) {
      case 'silk':
        value =
          (sin(phase) + 0.55 * exp(-6 * t) * sin(2.002 * phase) + 0.3 * exp(-9 * t) * sin(3.007 * phase)) *
          exp(-3.4 * t);
        break;
      case 'water':
        value =
          (sin(phase + 0.85 * exp(-8 * t) * sin(phase * 0.5)) + 0.4 * exp(-4 * t) * sin(phase * 2.01)) * exp(-3 * t);
        break;
      case 'flute':
        attack = 0.085;
        value =
          0.83 * sin(phase + 0.13 * sin(tau * 5 * t)) +
          0.15 * sin(phase * 2) +
          0.045 * (noise - lastNoise) * exp(-4 * t);
        break;
      case 'bow':
        attack = 0.09;
        value = 0.68 * sin(phase + 0.1 * sin(tau * 4.8 * t)) + 0.27 * sin(phase * 2.002) + 0.12 * sin(phase * 3.004);
        break;
      case 'gong':
        value = (0.6 * sin(phase) + 0.3 * sin(phase * 1.476) + 0.19 * sin(phase * 2.623)) * exp(-3.7 * t);
        break;
      case 'skin':
      case 'rim':
        value =
          (0.85 * sin(phase + 3.8 * (1 - exp(-34 * t))) + 0.23 * sin(phase * 1.49) + 0.27 * noise * exp(-60 * t)) *
          exp(-12 * t);
        break;
      case 'bamboo':
      case 'wood':
        value =
          (0.7 * sin(phase) + 0.32 * sin(phase * 2.73) + 0.21 * noise * exp(-35 * t)) *
          exp(-(name === 'wood' ? 22 : 38) * t);
        break;
      default:
        throw Error('Unknown instrument ' + name);
    }
    lastNoise = noise;
    const envelope = Math.min(1, t / attack, (seconds - t) / Math.min(0.085, seconds * 0.3));
    track[(first + i) % track.length] += value * envelope * strength;
  }
}

export function render(song) {
  const beat = 60 / song.play.tempo,
    total = song.play.bars * 4;
  const track = new Float32Array(Math.round(total * beat * sampleRate));
  for (const part of song.parts) {
    if (part.notes) {
      let position = 0;
      for (const token of part.notes.split(/\s+/)) {
        const [pitch, value] = token.split('/'),
          length = Number(value);
        if (!(length > 0)) throw Error('Invalid duration ' + token);
        if (pitch !== '-')
          strike(track, part.instrument, position * beat, frequency(pitch), length * beat * 0.95, part.gain);
        position += length;
      }
      if (position !== total)
        throw Error(song.id + ': expected ' + total + ' beats in ' + part.instrument + ', got ' + position);
    } else {
      for (let step = 0; step < total * 4; step++) {
        const accent = Number(part.pattern[step % part.pattern.length]) || 0;
        if (accent && step >= (part.restBeats || 0) * 4) {
          strike(track, part.instrument, (step * beat) / 4, part.hz, part.decay, (part.gain * accent) / 9);
        }
      }
    }
  }
  if (song.id === 'boss-second') {
    // Damp both drum heads at the barline. Even a rim tail from the previous loop
    // must leave this opening beat to the sound of the lamp striking its frame.
    track.fill(0, 0, Math.round(beat * sampleRate));
    const damper = Math.round(0.012 * sampleRate);
    for (let i = 0; i < damper; i++) track[track.length - damper + i] *= 1 - i / damper;
  }
  const wav = Buffer.alloc(44 + track.length * 2);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(track.length * 2, 40);
  for (let i = 0; i < track.length; i++) wav.writeInt16LE(Math.round(32767 * Math.tanh(track[i])), 44 + 2 * i);
  return wav;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const songs = JSON.parse(fs.readFileSync(new URL('../tables.json', import.meta.url), 'utf8')).music.rows;
  for (const song of songs) fs.writeFileSync(new URL('../assets/' + song.slot + '.wav', import.meta.url), render(song));
}
