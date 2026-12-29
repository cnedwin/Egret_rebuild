// SPDX-License-Identifier: Apache-2.0
// Finds mouth shapes in recorded speech by signal processing alone: loudness and pitch tell speech from silence and
// voice from breath, and the first two resonances of the mouth (formants) tell how far it is open and whether the
// lips are spread or rounded. There is no trained model: it knows vowels, not words.
//
// Linear prediction by the autocorrelation method: J. Makhoul, "Linear Prediction: A Tutorial Review", Proc. IEEE
// 63(4), 1975. The typical formants of vowels it is scaled to: G. Peterson and H. Barney, "Control Methods Used in a
// Study of the Vowels", JASA 24(2), 1952.
import { MOUTH_SHAPES, POSES } from './poses.mjs';

/** Seconds between two looks at the sound, and the length of sound each looks at. */
export const HOP = 0.01;
const WINDOW = 0.032;
/** Formants of interest lie below 4 kHz. */
const RATE = 10000;

const clamp = value => (value > 0 ? (value < 1 ? value : 1) : 0);
const ramp = (value, from, to) => clamp((value - from) / (to - from));

/** The sound at a lower rate, with what the lower rate cannot hold taken out first. */
export function resample(samples, from, to) {
  if (from === to) return samples;
  const zeros = 12,
    steps = 256,
    cut = Math.min(1, to / from),
    table = new Float64Array(zeros * steps + 2);
  for (let i = 0; i < table.length; i++) {
    const x = i / steps,
      window = x < zeros ? 0.5 + 0.5 * Math.cos((Math.PI * x) / zeros) : 0;
    table[i] = window * (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
  }
  const out = new Float32Array(Math.floor((samples.length * to) / from)),
    reach = zeros / cut;
  for (let i = 0; i < out.length; i++) {
    const at = (i * from) / to,
      first = Math.max(0, Math.ceil(at - reach)),
      last = Math.min(samples.length - 1, Math.floor(at + reach));
    let sum = 0;
    for (let k = first; k <= last; k++) {
      const x = Math.abs(k - at) * cut * steps,
        cell = Math.floor(x);
      sum += samples[k] * (table[cell] + (table[cell + 1] - table[cell]) * (x - cell));
    }
    out[i] = sum * cut;
  }
  return out;
}

/** How alike the sound is to itself one pitch period later (0 to 1), and that pitch in Hz. */
function pitchOf(samples, start, rate) {
  const shortest = Math.floor(rate / 420),
    longest = Math.ceil(rate / 65),
    length = Math.round(rate * 0.03);
  if (start < 0 || start + length + longest >= samples.length) return { voiced: 0, pitch: 0 };
  let mean = 0;
  for (let i = 0; i < length + longest; i++) mean += samples[start + i];
  mean /= length + longest;
  let own = 0;
  for (let i = 0; i < length; i++) own += (samples[start + i] - mean) ** 2;
  const likeness = new Float64Array(longest + 1);
  let later = 0;
  for (let i = 0; i < length; i++) later += (samples[start + shortest + i] - mean) ** 2;
  let best = 0;
  for (let lag = shortest; lag <= longest; lag++) {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += (samples[start + i] - mean) * (samples[start + lag + i] - mean);
    likeness[lag] = own > 0 && later > 0 ? sum / Math.sqrt(own * later) : 0;
    best = Math.max(best, likeness[lag]);
    later += (samples[start + lag + length] - mean) ** 2 - (samples[start + lag] - mean) ** 2;
  }
  // The first period nearly as alike as the best one: two periods are always alike too.
  for (let lag = shortest + 1; lag < longest; lag++)
    if (likeness[lag] > best * 0.9 && likeness[lag] >= likeness[lag - 1] && likeness[lag] >= likeness[lag + 1])
      return { voiced: best, pitch: rate / lag };
  return { voiced: best, pitch: 0 };
}

/** Coefficients of the all-pole filter that shapes the sound, by Levinson and Durbin's recursion. */
function predictor(samples, start, length, order) {
  const windowed = new Float64Array(length);
  for (let i = 0; i < length; i++) {
    const now = samples[start + i] ?? 0,
      before = samples[start + i - 1] ?? 0;
    windowed[i] = (now - 0.97 * before) * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (length - 1)));
  }
  const likeness = new Float64Array(order + 1);
  for (let lag = 0; lag <= order; lag++)
    for (let i = lag; i < length; i++) likeness[lag] += windowed[i] * windowed[i - lag];
  if (likeness[0] <= 0) return undefined;
  const a = new Float64Array(order + 1);
  a[0] = 1;
  let error = likeness[0] * (1 + 1e-6);
  for (let i = 1; i <= order; i++) {
    let sum = likeness[i];
    for (let k = 1; k < i; k++) sum += a[k] * likeness[i - k];
    const reflection = -sum / error,
      previous = a.slice();
    for (let k = 1; k < i; k++) a[k] = previous[k] + reflection * previous[i - k];
    a[i] = reflection;
    error *= 1 - reflection * reflection;
    if (!(error > 0)) return undefined;
  }
  return a;
}
/** Every root of the polynomial with these coefficients, highest power first, by Durand and Kerner's iteration. */
function roots(a) {
  const n = a.length - 1,
    re = new Float64Array(n),
    im = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    re[i] = 0.9 * Math.cos((2 * Math.PI * i) / n + 0.4);
    im[i] = 0.9 * Math.sin((2 * Math.PI * i) / n + 0.4);
  }
  for (let round = 0; round < 60; round++) {
    let moved = 0;
    for (let i = 0; i < n; i++) {
      let pr = a[0],
        pi = 0,
        qr = 1,
        qi = 0;
      for (let k = 1; k <= n; k++) [pr, pi] = [pr * re[i] - pi * im[i] + a[k], pr * im[i] + pi * re[i]];
      for (let k = 0; k < n; k++) {
        if (k === i) continue;
        const dr = re[i] - re[k],
          di = im[i] - im[k];
        [qr, qi] = [qr * dr - qi * di, qr * di + qi * dr];
      }
      const size = qr * qr + qi * qi || 1e-30,
        sr = (pr * qr + pi * qi) / size,
        si = (pi * qr - pr * qi) / size;
      re[i] -= sr;
      im[i] -= si;
      moved = Math.max(moved, Math.abs(sr) + Math.abs(si));
    }
    if (moved < 1e-7) break;
  }
  return { re, im };
}
/** The two lowest resonances of the mouth in Hz, or undefined when there are not two. */
function formantsOf(samples, start, length, rate, order) {
  const a = predictor(samples, start, length, order);
  if (!a) return undefined;
  const { re, im } = roots(a),
    found = [];
  for (let i = 0; i < re.length; i++) {
    if (im[i] <= 0) continue;
    const frequency = (Math.atan2(im[i], re[i]) * rate) / (2 * Math.PI),
      width = (-Math.log(Math.hypot(re[i], im[i])) * rate) / Math.PI;
    if (frequency > 180 && frequency < 4200 && width < 600) found.push(frequency);
  }
  found.sort((x, y) => x - y);
  return found.length >= 2 ? [found[0], found[1]] : undefined;
}

const middle = values => {
  const sorted = [...values].sort((x, y) => x - y);
  return sorted.length === 0 ? 0 : sorted[sorted.length >> 1];
};
const portion = (values, share) =>
  [...values].sort((x, y) => x - y)[Math.min(values.length - 1, Math.floor(values.length * share))];

/**
 * Listen to speech. The answer has one entry every `HOP` seconds: its time, its `kind` (`silence`, `closed`, `open`,
 * `round`, `wide`, `mid` or `breath`) and its pose, one number for each of MOUTH_SHAPES.
 */
export function analyzeSpeech(samples, rate) {
  const slow = resample(samples, rate, Math.min(RATE, rate)),
    slowRate = Math.min(RATE, rate),
    count = Math.max(1, Math.ceil(samples.length / rate / HOP)),
    length = Math.round(WINDOW * slowRate);
  // What lies above 700 Hz: a hum through the nose has almost nothing there.
  const upper = new Float32Array(slow.length),
    damp = Math.exp((-2 * Math.PI * 700) / slowRate);
  for (let i = 1, one = 0, two = 0; i < slow.length; i++) {
    const before = one;
    one = damp * (one + slow[i] - slow[i - 1]);
    two = damp * (two + one - before);
    upper[i] = two;
  }
  const decibels = (values, start) => {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += (values[start + i] ?? 0) ** 2;
    return 10 * Math.log10(sum / length + 1e-10);
  };
  const frames = [];
  for (let i = 0; i < count; i++) {
    const time = i * HOP,
      start = Math.round(time * slowRate) - (length >> 1),
      level = decibels(slow, start);
    frames.push({ time, start, level, above: decibels(upper, start) - level, kind: 'silence', first: 0, second: 0 });
  }

  // Loud enough to be speech: well over the room, and not far under the loud parts.
  const levels = frames.map(frame => frame.level),
    loud = portion(levels, 0.95),
    quiet = portion(levels, 0.1),
    threshold = Math.max(loud - 35, Math.min(quiet + 10, loud - 20), -65);
  for (const frame of frames) {
    if (frame.level < threshold) continue;
    const { voiced, pitch } = pitchOf(slow, frame.start, slowRate);
    frame.kind = voiced > 0.5 ? 'voice' : 'breath';
    frame.pitch = pitch;
  }

  // A higher voice comes from a shorter mouth, whose resonances are higher all together.
  const pitch = middle(frames.filter(frame => frame.kind === 'voice' && frame.pitch > 0).map(frame => frame.pitch)),
    size = pitch > 0 ? Math.min(1.35, Math.max(0.95, 1 + (pitch - 130) * 0.0019)) : 1,
    order = size > 1.1 ? 10 : 12;
  for (const frame of frames) {
    if (frame.kind !== 'voice') continue;
    const found = formantsOf(slow, frame.start, length, slowRate, order);
    if (found) [frame.first, frame.second] = [found[0] / size, found[1] / size];
  }
  // One frame that took the wrong resonance is outvoted by the frames around it.
  const steady = frames.map((frame, i) => {
    if (frame.kind !== 'voice') return [0, 0];
    const near = frames.slice(Math.max(0, i - 3), i + 4).filter(other => other.kind === 'voice' && other.first > 0);
    return [middle(near.map(other => other.first)), middle(near.map(other => other.second))];
  });

  // Lips shut on a hum: much quieter than the vowels about it, dull, and short. A longer stretch is a dull vowel.
  const hums = frames.map((frame, i) => {
    if (frame.kind !== 'voice' || frame.above >= -14) return false;
    let around = loud - 3;
    for (let k = Math.max(0, i - 20); k < Math.min(frames.length, i + 21); k++)
      around = Math.max(around, frames[k].level);
    return frame.level < around - 8;
  });
  for (let i = 0; i < hums.length; ) {
    let end = i;
    while (end < hums.length && hums[end]) end++;
    if ((end - i) * HOP > 0.14) hums.fill(false, i, end);
    i = end + 1;
  }

  frames.forEach((frame, i) => {
    const [first, second] = steady[i];
    if (frame.kind === 'silence') frame.pose = POSES.rest;
    else if (frame.kind === 'breath') frame.pose = POSES.narrow;
    else if (hums[i]) {
      frame.kind = 'closed';
      frame.pose = POSES.closed;
    } else if (first === 0) {
      frame.kind = 'mid';
      frame.pose = POSES.mid;
    } else vowel(frame, first, second);
  });
  return frames;
}

/** The pose of a vowel from its two resonances, scaled to a man's: smooth, so that glides between vowels glide. */
function vowel(frame, first, second) {
  const open = ramp(first, 300, 720),
    round = ramp(second, 1280, 1000) * ramp(first, 700, 600),
    wide = ramp(second, 1450, 1950) * ramp(first, 760, 560);
  frame.kind = round > 0.5 ? 'round' : wide > 0.5 ? 'wide' : open > 0.6 ? 'open' : 'mid';
  const loose = Math.max(0, 1 - round - wide),
    lips = (a, b, t, i) => a[i] + (b[i] - a[i]) * t;
  frame.pose = MOUTH_SHAPES.map(
    (_, i) =>
      loose * lips(POSES.mid, POSES.open, ramp(open, 0.45, 1), i) +
      round * lips(POSES.tight, POSES.round, ramp(open, 0.1, 0.6), i) +
      wide * lips(POSES.wide, POSES.halfWide, ramp(open, 0.1, 0.6), i)
  );
}

/**
 * The frames as the mouth moves: softened over about 60 ms, which is as fast as lips go, and `lead` seconds early,
 * because lips take their place before the sound comes.
 */
export function mouthFrames(frames, lead = 0.04) {
  const soften = [1, 2, 3, 4, 3, 2, 1],
    times = [],
    poses = [];
  frames.forEach((frame, i) => {
    const pose = new Array(MOUTH_SHAPES.length).fill(0);
    soften.forEach((share, k) => {
      const from = frames[Math.min(frames.length - 1, Math.max(0, i + k - 3))].pose;
      for (let shape = 0; shape < pose.length; shape++) pose[shape] += (from[shape] * share) / 16;
    });
    const time = Math.max(0, frame.time - lead);
    // The frames the lead would put before the start are the sound's own beginning.
    if (times.length > 0 && time <= times[times.length - 1]) poses[poses.length - 1] = pose;
    else {
      times.push(time);
      poses.push(pose);
    }
  });
  times.push(frames[frames.length - 1].time + HOP);
  poses.push([...POSES.rest]);
  return { times, frames: poses };
}
