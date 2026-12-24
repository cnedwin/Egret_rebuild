// SPDX-License-Identifier: Apache-2.0
/** What the run of the original says of its shaders: which numbers move, how fast, and by what clock. */

/** The single numbers of a set of uniforms, by names such as `center.x`. */
export function numbersOf(values) {
  const told = {};
  for (const [name, value] of Object.entries(values ?? {}))
    if (typeof value === 'number' || typeof value === 'boolean') told[name] = Number(value);
    else if (value && typeof value === 'object')
      for (const [member, one] of Object.entries(value))
        if (typeof one === 'number') told[Array.isArray(value) ? `${name}[${member}]` : `${name}.${member}`] = one;
  return told;
}

const middle = list => [...list].sort((a, b) => a - b)[list.length >> 1];
export const tidy = value => Number(value.toPrecision(6));

/**
 * How each number moves over `[{ at, values }]`, `at` in milliseconds. `clock` is `frame` where a longer frame moves it no
 * further, and `time` where it moves it so much further; it is left out where every frame was as long as the others.
 */
export function motionOf(samples) {
  const moves = {};
  for (const name of new Set(samples.flatMap(one => Object.keys(numbersOf(one.values))))) {
    const track = samples
      .map(({ at, values }) => ({ at, value: numbersOf(values)[name] }))
      .filter(one => one.value !== undefined);
    const steps = track
      .slice(1)
      .map((one, i) => ({ by: one.value - track[i].value, ms: one.at - track[i].at }))
      .filter(one => one.ms > 0 && one.ms < 200);
    const moved = steps.filter(one => one.by !== 0);
    if (!moved.length) continue;
    const up = moved.filter(one => one.by > 0).length * 2 >= moved.length,
      forward = moved.filter(one => one.by > 0 === up),
      values = track.map(one => one.value),
      move = {
        from: tidy(Math.min(...values)),
        to: tidy(Math.max(...values)),
        steps: moved.length
      };
    const short = forward.filter(one => one.ms <= 45),
      long = forward.filter(one => one.ms >= 55);
    if (short.length) {
      move.by = tidy(middle(short.map(one => one.by)));
      move.ms = tidy(middle(short.map(one => one.ms)));
    } else if (long.length) {
      move.by = tidy(middle(long.map(one => one.by)));
      move.ms = tidy(middle(long.map(one => one.ms)));
    }
    if (short.length > 3 && long.length > 3) {
      const [grew, waited] = ['by', 'ms'].map(
        key => middle(long.map(one => Math.abs(one[key]))) / middle(short.map(one => Math.abs(one[key])))
      );
      // Halfway between the two, by their ratio.
      move.clock = grew > Math.sqrt(waited) ? 'time' : 'frame';
    }
    // One long way back is where it begins again; many short ones are a way there and back.
    const back = moved.filter(one => one.by > 0 !== up),
      far = back.filter(one => Math.abs(one.by) > 4 * Math.abs(move.by ?? 0));
    if (far.length) move.again = far.length;
    if (back.length > far.length) move.turns = true;
    moves[name] = move;
  }
  return moves;
}

/** Moments to compare at: `count` samples whose moving numbers differ most from each other, in the order of time. */
export function momentsOf(samples, count = 5) {
  const tracks = samples.map(one => numbersOf(one.values)),
    names = Object.keys(motionOf(samples)),
    spans = names.map(name => {
      const values = tracks.map(one => one[name] ?? 0);
      return Math.max(...values) - Math.min(...values) || 1;
    }),
    apart = (i, j) =>
      Math.max(0, ...names.map((name, k) => Math.abs((tracks[i][name] ?? 0) - (tracks[j][name] ?? 0)) / spans[k]));
  if (!samples.length) return [];
  const picked = [0];
  while (picked.length < count) {
    let best = 0,
      at = -1;
    samples.forEach((_, i) => {
      const far = Math.min(...picked.map(j => apart(i, j)));
      if (far > best) [best, at] = [far, i];
    });
    // Nearer than this two moments show the same.
    if (at < 0 || best < 0.02) break;
    picked.push(at);
  }
  return picked.sort((a, b) => a - b).map(i => samples[i]);
}

const keyOf = ({ vertex, fragment }) => `${vertex}\0${fragment}`;

/** Puts together what several pages saw of the same two sources. Pictures go by the index of the filter in its page. */
export function gatherShaders(pages) {
  const all = new Map();
  for (const { steps, told, pictures } of pages)
    told.forEach((one, index) => {
      if (!all.has(keyOf(one)))
        all.set(keyOf(one), {
          ...{ vertex: one.vertex, fragment: one.fragment, filters: 0, samples: [], ways: {}, worn: [], steps: [] },
          ...{ padding: one.padding ?? 0, texture: one.texture }
        });
      const whole = all.get(keyOf(one));
      whole.filters++;
      // One filter tells how the numbers move. Two that move by themselves would look like jumps.
      if (one.samples.length > whole.samples.length) whole.samples = one.samples;
      if ((one.pace?.length ?? 0) > (whole.pace?.length ?? 0)) whole.pace = one.pace;
      for (const [way, times] of Object.entries(one.ways)) whole.ways[way] = (whole.ways[way] ?? 0) + times;
      whole.padding = Math.max(whole.padding, one.padding ?? 0);
      for (const wearer of one.worn)
        if (!whole.worn.some(two => two.class === wearer.class && two.name === wearer.name && two.way === wearer.way))
          whole.worn.push(wearer);
      if (steps !== undefined && !whole.steps.includes(steps)) whole.steps.push(steps);
      whole.png ??= pictures.find(two => two.index === index)?.png;
    });
  return [...all.values()];
}

/** The evidence as it is kept in `shaders.json`: the numbers of the moments to compare at, and not of every frame. */
export function evidenceOf({ samples, pace = [], ways, worn, padding, texture, filters, steps }) {
  const moves = motionOf(samples),
    clocks = motionOf(pace);
  for (const [name, move] of Object.entries(moves)) if (clocks[name]?.clock) move.clock = clocks[name].clock;
  return {
    ...{ filters, ways, padding, texture, worn },
    ...(steps.length && { steps }),
    begins: samples[0]?.values ?? {},
    moves,
    seen: samples.length,
    moments: momentsOf(samples).map(({ at, values }) => ({ at: Math.round(at * 100) / 100, uniforms: values }))
  };
}
