// SPDX-License-Identifier: Apache-2.0
export const seconds = 6;
export const samples = [
  {},
  { blink: 1 },
  { smile: 0.91 },
  { roll: 5.2, nod: 5.6, eyesX: -0.87, eyesY: 1.48, smile: 0.44 },
  { jaw: 0.58, round: 0.82 }
];
const clamp = (t) => Math.max(0, Math.min(1, t));
const ease = (t) => clamp(t) ** 2 * (3 - 2 * clamp(t));
export function motion(id, t) {
  const wave = (t) => Math.sin((t * Math.PI) / 3);
  const a = t - [0.04, 0.16, -0.1, 0.31][id];
  const pulse = (center, off, on = off) => ease(1 - Math.abs(a - center) / (a < center ? on : off));
  const blink = Math.max(...[0.67, 2.76, 5.07].map((c) => ease((a - c + 0.11) / 0.089) * ease((c + 0.19 - a) / 0.15)));
  const smile = ease((a - 0.87) / 0.78) * ease((3.1 - a) / 0.91) * [1, 0.81, 0.89, 0.64][id];
  const jaw =
    0.52 * pulse(3.35, 0.31, 0.18) +
    0.61 * pulse(3.84, 0.26, 0.22) +
    0.37 * pulse(4.18, 0.21, 0.14) +
    0.52 * pulse(4.57, 0.32, 0.25);
  const round = 0.86 * pulse(3.77, 0.32, 0.23) + 0.35 * pulse(4.47, 0.19);
  const brow = (1 - blink) * (0.26 * pulse(1.45, 0.7) + 0.8 * pulse(3.29, 0.76, 0.36) + 0.41 * pulse(4.18, 0.42));
  const turn = (u) => [1, -1, -1, 1][id] * (4.18 * wave(u - 0.36) + 1.26 * wave(2 * u + 0.12));
  return {
    blink,
    smile,
    jaw,
    round,
    brow,
    turn: turn(a) * 2.34,
    eyesX:
      (id % 2 ? 1 : -1) *
      (1.43 * (ease((a - 0.61) / 0.12) - ease((a - 1.84) / 0.17)) -
        1.24 * (ease((a - 2.59) / 0.095) - ease((a - 4.12) / 0.19)) +
        0.44 * pulse(4.89, 0.21, 0.09)),
    eyesY: -0.24 - 0.42 * pulse(0.54, 0.29, 0.23) + 0.38 * pulse(2.98, 0.68, 0.13) - 0.18 * pulse(4.85, 0.25, 0.13),
    nod: 4.54 * wave(2 * a - 0.38) + 1.87 * pulse(2.76, 0.43) + 1.54 * pulse(4.51, 0.48),
    roll: (id % 2 ? -1 : 1) * (1.9 * wave(a - 0.78) + 0.61 * wave(2 * a)),
    sway: (turn(a - 0.2) - turn(a)) * (id === 3 ? 0.13 : 0.84),
    breath: 1.46 * wave(2 * a)
  };
}

// Mix into this frame's motion sample. Speech controls articulation, while
// expressions still affect the cheeks. Explicit lid and eye poses take priority.
export function mixExpression(s, { expression: e, speech: voice, gaze, speechWeight = 1 }, rest = 0) {
  const weight = voice ? clamp(speechWeight) : 0;
  const jaw = clamp(e?.jaw ?? 0),
    round = clamp(e?.round ?? 0),
    smile = clamp(e?.smile ?? s.smile * 0.24);
  s.jaw = jaw + weight * (clamp(voice?.jaw ?? jaw) - jaw);
  s.round = round + weight * (clamp(voice?.round ?? round) - round);
  const lift = clamp(voice?.smile ?? 0);
  // Keep lip closure readable on a smile, and attenuate stretch on rounded vowels.
  s.smile =
    voice?.smile == null
      ? smile
      : clamp(smile + weight * ((1 - smile) * lift - smile * (0.57 * s.round + 0.24 * s.jaw)));
  const closed = e?.blink ?? s.blink;
  s.blink = clamp(closed + weight * ((voice?.blink ?? closed) - closed));
  if (e?.blink == null && !(weight && voice?.blink != null)) s.blink += 0.178 * s.smile * (1 - s.blink);
  const stress = 0.32 * s.jaw + 0.16 * s.round;
  s.brow = clamp((e?.brow ?? s.brow ?? 0) + stress) * (1 - s.blink);
  const ex = e?.eyesX ?? s.eyesX,
    ey = e?.eyesY ?? s.eyesY + 0.28 * s.smile - 0.33 * stress;
  s.eyesX = ex + weight * ((voice?.eyesX ?? ex) - ex);
  s.eyesY = ey + weight * ((voice?.eyesY ?? ey) - ey);
  if (gaze) {
    s.eyesX = s.eyesX * 0.21 + gaze[0];
    s.eyesY = s.eyesY * 0.42 + gaze[1];
  }
  s.eyesX = Math.max(-3, Math.min(3, s.eyesX));
  s.eyesY = Math.max(-2, Math.min(2, s.eyesY));
  if (rest > 0 && !weight) {
    const t = clamp(rest);
    s.blink += (1 - s.blink) * t;
    s.smile += (0.085 - s.smile) * t;
    s.brow *= 1 - t;
  }
  return s;
}
