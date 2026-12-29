// SPDX-License-Identifier: Apache-2.0
// The mouth shapes the lip-sync tool writes, and the reduction of many frames to the keys a cutscene needs.

/** The face shapes a mouth track uses: few, because a renderer blends only eight of one mesh at once. */
export const MOUTH_SHAPES = Object.freeze([
  'jawOpen',
  'mouthFunnel',
  'mouthPucker',
  'mouthStretchLeft',
  'mouthStretchRight',
  'mouthPressLeft',
  'mouthPressRight',
  'mouthRollLower'
]);
const pose = (jaw, funnel, pucker, stretch, press, roll = 0) =>
  Object.freeze([jaw, funnel, pucker, stretch, stretch, press, press, roll]);

/** The pose of each kind of sound, in the order of MOUTH_SHAPES. */
export const POSES = Object.freeze({
  rest: pose(0, 0, 0, 0, 0),
  /** a, as in "father" */
  open: pose(0.7, 0, 0, 0.05, 0),
  /** e in "taken", er */
  mid: pose(0.3, 0.05, 0, 0.05, 0),
  /** i, as in "see" */
  wide: pose(0.14, 0, 0, 0.5, 0),
  /** e, as in "bed" */
  halfWide: pose(0.36, 0, 0, 0.32, 0),
  /** o, as in "go" */
  round: pose(0.36, 0.7, 0.15, 0, 0),
  /** u, as in "blue" */
  tight: pose(0.1, 0.3, 0.8, 0, 0),
  /** m, b, p */
  closed: pose(0, 0, 0, 0, 0.4),
  /** f, v */
  teeth: pose(0.08, 0, 0, 0.1, 0, 0.6),
  /** s, t, k, n and other sounds made behind the lips */
  narrow: pose(0.1, 0, 0, 0.18, 0),
  /** sh, ch, zh */
  narrowRound: pose(0.12, 0.45, 0, 0, 0)
});

/**
 * Leaves out the keys that a straight line between the others replaces within `tolerance`. Each frame is a time and
 * one number for each shape.
 */
export function reduceFrames(times, frames, tolerance = 0.02) {
  const keep = new Uint8Array(times.length);
  keep[0] = keep[times.length - 1] = 1;
  const stretches = [[0, times.length - 1]];
  while (stretches.length > 0) {
    const [from, to] = stretches.pop();
    let worst = tolerance,
      at = -1;
    for (let i = from + 1; i < to; i++) {
      const t = (times[i] - times[from]) / (times[to] - times[from]);
      for (let shape = 0; shape < frames[i].length; shape++) {
        const off = Math.abs(frames[i][shape] - (frames[from][shape] + (frames[to][shape] - frames[from][shape]) * t));
        if (off > worst) {
          worst = off;
          at = i;
        }
      }
    }
    if (at < 0) continue;
    keep[at] = 1;
    stretches.push([from, at], [at, to]);
  }
  const kept = times.map((_, i) => i).filter(i => keep[i]);
  return { times: kept.map(i => times[i]), frames: kept.map(i => frames[i]) };
}

/** A face track of a cutscene from frames: shapes that never move are left out. */
export function mouthTrack(times, frames, { face, layer = 'mouth', at = 0, name } = {}) {
  const round = (value, places) => Number(value.toFixed(places)),
    // Milliseconds are fine enough, but two frames closer than that would become two keys at one time.
    placed = times.map(time => round(time + at, 3)),
    apart = placed.map((_, i) => i).filter(i => i === placed.length - 1 || placed[i] < placed[i + 1]),
    reduced = reduceFrames(
      apart.map(i => placed[i]),
      apart.map(i => frames[i])
    ),
    shapes = {};
  MOUTH_SHAPES.forEach((shape, i) => {
    const values = reduced.frames.map(frame => round(Math.min(1, Math.max(0, frame[i])), 3));
    if (values.some(value => value > 0)) shapes[shape] = values;
  });
  // A silent recording is still a track: a mouth that stays shut.
  if (Object.keys(shapes).length === 0) shapes.jawOpen = reduced.times.map(() => 0);
  return {
    type: 'face',
    ...(name ? { name } : {}),
    face,
    layer,
    curves: { times: reduced.times, shapes }
  };
}
