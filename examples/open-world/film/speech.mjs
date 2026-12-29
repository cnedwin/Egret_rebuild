// SPDX-License-Identifier: Apache-2.0
// Speech made in code for the film example and the lip-sync tests: a buzz at the pitch of the voice through a chain of
// resonators, after D. Klatt, "Software for a cascade/parallel formant synthesizer", JASA 67(3), 1980.

/** Average first three formants of American vowels: G. Peterson and H. Barney, JASA 24(2), 1952. */
export const PETERSON_BARNEY = {
  man: {
    pitch: 132,
    i: [270, 2290, 3010],
    ɪ: [390, 1990, 2550],
    ɛ: [530, 1840, 2480],
    ɑ: [730, 1090, 2440],
    ɔ: [570, 840, 2410],
    ʊ: [440, 1020, 2240],
    u: [300, 870, 2240]
  },
  woman: {
    pitch: 221,
    i: [310, 2790, 3310],
    ɪ: [430, 2480, 3070],
    ɛ: [610, 2330, 2990],
    ɑ: [850, 1220, 2810],
    ɔ: [590, 920, 2710],
    ʊ: [470, 1160, 2680],
    u: [370, 950, 2670]
  },
  child: {
    pitch: 266,
    i: [370, 3200, 3730],
    ɪ: [530, 2730, 3600],
    ɛ: [690, 2610, 3570],
    ɑ: [1030, 1370, 3170],
    ɔ: [680, 1060, 3180],
    ʊ: [560, 1410, 3310],
    u: [430, 1170, 3260]
  }
};
/** First two formants of the same vowels measured forty years later: J. Hillenbrand et al., JASA 97(5), 1995. */
export const HILLENBRAND = {
  man: {
    pitch: 131,
    i: [342, 2322],
    ɪ: [427, 2034],
    ɛ: [580, 1799],
    ɑ: [768, 1333],
    o: [497, 910],
    ʊ: [469, 1122],
    u: [378, 997]
  },
  woman: {
    pitch: 220,
    i: [437, 2761],
    ɪ: [483, 2365],
    ɛ: [731, 2058],
    ɑ: [936, 1551],
    o: [555, 1035],
    ʊ: [519, 1225],
    u: [459, 1105]
  }
};

/** A repeatable stand-in for Math.random. */
export function randomFrom(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * Sound for a list of segments: `{ seconds, formants }` for a vowel, with `gain` below 1 and `widths` for a hum, or
 * `{ seconds, hiss: true }`, or `{ seconds }` for silence. Formants glide into each other over 50 ms. `noise` is the
 * loudness of the room.
 */
export function synthesize(segments, { pitch = 130, rate = 16000, noise = 0.001, seed = 1 } = {}) {
  const random = randomFrom(seed),
    total = segments.reduce((sum, segment) => sum + segment.seconds, 0),
    out = new Float32Array(Math.round(total * rate)),
    above = pitch > 200 ? [3600, 4600] : [3400, 4300],
    memory = Array.from({ length: 5 }, () => [0, 0]);
  const starts = [];
  segments.reduce((at, segment) => (starts.push(at), at + segment.seconds), 0);
  const now = [500, 1500, 2500],
    widths = [70, 90, 130];
  let voice = 0,
    breath = 0,
    phase = 0,
    soft = 0,
    lastSoft = 0,
    index = 0;
  for (let i = 0; i < out.length; i++) {
    const time = i / rate;
    while (index + 1 < segments.length && time >= starts[index + 1]) index++;
    const segment = segments[index],
      glide = 1 / (0.0125 * rate);
    if (segment.formants) {
      const [first, second, third = Math.max(second + 500, 2500)] = segment.formants;
      [first, second, third].forEach((value, k) => {
        // After a silence the mouth is already in place.
        now[k] += (value - now[k]) * (voice < 0.02 ? 1 : glide);
        widths[k] += ((segment.widths?.[k] ?? [70, 90, 130][k]) - widths[k]) * glide;
      });
    }
    voice += ((segment.formants ? (segment.gain ?? 1) : 0) - voice) * (1 / (0.008 * rate));
    breath += ((segment.hiss ? 1 : 0) - breath) * (1 / (0.005 * rate));
    // A pitch that falls slowly and shakes a little, as voices do.
    phase += (pitch * (1.06 - (0.12 * time) / total) * (1 + 0.01 * Math.sin(time * 34))) / rate;
    let pulse = 0;
    if (phase >= 1) {
      phase -= 1;
      pulse = 1;
    }
    // Two soft low-pass steps turn clicks into the slope of a voice.
    const slope = Math.exp((-2 * Math.PI * 120) / rate);
    soft = soft * slope + pulse;
    lastSoft = lastSoft * slope + soft * (1 - slope);
    let sound = soft - lastSoft;
    [...now, ...above].forEach((frequency, k) => {
      const width = widths[k] ?? 200,
        c = -Math.exp((-2 * Math.PI * width) / rate),
        b = 2 * Math.exp((-Math.PI * width) / rate) * Math.cos((2 * Math.PI * Math.min(frequency, rate * 0.48)) / rate),
        state = memory[k],
        value = (1 - b - c) * sound + b * state[0] + c * state[1];
      state[1] = state[0];
      state[0] = value;
      sound = value;
    });
    out[i] = sound * voice * 0.5 + (random() - 0.5) * 2 * (breath * 0.08 + noise);
  }
  return out;
}
/** A hum with the lips shut: low, dull and quieter than the vowels about it. */
export const hum = (seconds, size = 1) => ({
  seconds,
  formants: [250 * size, 1050 * size, 2200 * size],
  widths: [90, 400, 400],
  gain: 0.3
});
