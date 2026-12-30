// SPDX-License-Identifier: Apache-2.0
// Reduce the eight speech channels emitted by tools/lip-sync.mjs to the three
// symmetric mouth controls of this portrait. Eyelids and gaze are independent.
const channels = [
  'jawOpen',
  'mouthFunnel',
  'mouthPucker',
  'mouthStretchLeft',
  'mouthStretchRight',
  'mouthPressLeft',
  'mouthPressRight',
  'mouthRollLower'
];

const rest = Object.freeze({ jaw: 0, round: 0, smile: 0 });

/**
 * Compile a JSON face track. Supply absolute cutscene seconds, including any
 * offset from --at. Sampling is stateless, also when seeking backwards.
 * Invalid tracks throw at load time. Outside the keys the mouth is at rest.
 */
export function createSpeech(track) {
  if (track?.type !== 'face') throw new TypeError('Expected a face track');
  const { times, shapes } = track.curves ?? {};
  if (!Array.isArray(times) || !times.length) throw new TypeError('Missing mouth keys');
  if (
    !shapes ||
    typeof shapes !== 'object' ||
    Array.isArray(shapes) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(shapes)) ||
    !Object.keys(shapes).length
  ) {
    throw new TypeError('Missing mouth channels');
  }
  const keys = times.slice();
  for (let i = 0; i < keys.length; i++) {
    if (!Number.isFinite(keys[i]) || keys[i] < 0 || (i > 0 && keys[i] <= keys[i - 1])) {
      throw new RangeError('Mouth keys must advance in seconds');
    }
  }
  for (const [name, values] of Object.entries(shapes)) {
    if (!channels.includes(name) || !Array.isArray(values) || values.length !== keys.length) {
      throw new TypeError('Invalid mouth channel ' + name);
    }
    for (const value of values) {
      if (!Number.isFinite(value) || value < 0 || value > 1) throw new RangeError('Invalid weight for ' + name);
    }
  }

  // The tool omits unused columns. Compile once so editing the caller's track
  // after loading cannot change a running line or its interpolation intervals.
  const weight = (name, i) => (Object.hasOwn(shapes, name) ? shapes[name][i] : 0);
  const poses = keys.map((_, i) => {
    const press = Math.max(weight('mouthPressLeft', i), weight('mouthPressRight', i));
    const visible = 1 - press;
    const roll = weight('mouthRollLower', i);
    const stretch = (weight('mouthStretchLeft', i) + weight('mouthStretchRight', i)) * 0.5;
    const round = Math.min(1, weight('mouthFunnel', i) + 0.85 * weight('mouthPucker', i));
    // A symmetric smile is the available approximation to horizontal stretch.
    // Limit it to keep speech from overriding the character's expression.
    return Object.freeze({
      jaw: visible * weight('jawOpen', i) * (1 - 0.42 * roll),
      round: visible * round,
      smile: visible * stretch * 0.54 * (1 - round) * (1 - roll)
    });
  });

  const start = keys[0],
    end = keys.at(-1);
  function sample(seconds) {
    if (!Number.isFinite(seconds)) throw new RangeError('Expected finite cutscene seconds');
    if (seconds < start || seconds > end) return rest;
    if (seconds === end) return poses.at(-1);
    let left = 0,
      right = keys.length - 1;
    while (right - left > 1) {
      const middle = Math.floor((left + right) / 2);
      if (keys[middle] <= seconds) left = middle;
      else right = middle;
    }
    if (keys[left] === seconds) return poses[left];
    const a = poses[left],
      b = poses[right],
      t = (seconds - keys[left]) / (keys[right] - keys[left]);
    return {
      jaw: a.jaw + (b.jaw - a.jaw) * t,
      round: a.round + (b.round - a.round) * t,
      smile: a.smile + (b.smile - a.smile) * t
    };
  }
  return Object.freeze(Object.assign(sample, { start, end, duration: end - start }));
}

// Generated offline with trackFromTiming. The test contains the source labels.
// No waveform, dictionary or text analysis is needed in the game.
export const sampleLine = {
  'type': 'face',
  'name': '风起，渡口见。',
  'face': 'actor',
  'layer': 'mouth',
  'curves': {
    'times': [
      0, 0.05, 0.148, 0.185, 0.253, 0.358, 0.425, 0.569, 0.643, 0.79, 0.87, 1.14, 1.212, 1.255, 1.327, 1.46, 1.52,
      1.608, 1.664, 1.744, 1.8, 1.861, 1.952, 2.015, 2.095, 2.158, 2.22, 2.35, 2.4
    ],
    'shapes': {
      'jawOpen': [
        0, 0, 0.08, 0.08, 0.3, 0.3, 0.1, 0.1, 0.14, 0.14, 0, 0, 0.1, 0.1, 0.1, 0.1, 0.1, 0.36, 0.36, 0.1, 0.1, 0.1,
        0.14, 0.14, 0.7, 0.7, 0.1, 0, 0
      ],
      'mouthFunnel': [
        0, 0, 0, 0, 0.05, 0.05, 0, 0, 0, 0, 0, 0, 0, 0, 0.3, 0.3, 0, 0.7, 0.7, 0.3, 0.3, 0, 0, 0, 0, 0, 0, 0, 0
      ],
      'mouthPucker': [
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.8, 0.8, 0, 0.15, 0.15, 0.8, 0.8, 0, 0, 0, 0, 0, 0, 0, 0
      ],
      'mouthStretchLeft': [
        0, 0, 0.1, 0.1, 0.05, 0.05, 0.18, 0.18, 0.5, 0.5, 0, 0, 0.18, 0.18, 0, 0, 0.18, 0, 0, 0, 0, 0.18, 0.5, 0.5,
        0.05, 0.05, 0.18, 0, 0
      ],
      'mouthStretchRight': [
        0, 0, 0.1, 0.1, 0.05, 0.05, 0.18, 0.18, 0.5, 0.5, 0, 0, 0.18, 0.18, 0, 0, 0.18, 0, 0, 0, 0, 0.18, 0.5, 0.5,
        0.05, 0.05, 0.18, 0, 0
      ],
      'mouthRollLower': [0, 0, 0.6, 0.6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
    }
  }
};
for (const column of Object.values(sampleLine.curves.shapes)) Object.freeze(column);
Object.freeze(sampleLine.curves.shapes);
Object.freeze(sampleLine.curves.times);
Object.freeze(sampleLine.curves);
Object.freeze(sampleLine);
