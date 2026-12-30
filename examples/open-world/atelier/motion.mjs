// SPDX-License-Identifier: Apache-2.0
export const seconds = 6;
export const samples = [
  {},
  { blink: 1 },
  { smile: 0.91 },
  { roll: 5.2, nod: 5.6, eyesX: -0.87, eyesY: 1.48, smile: 0.44 },
  { jaw: 0.58, round: 0.82 }
];
const clamp = t => Math.max(0, Math.min(1, t));
const ease = t => clamp(t) ** 2 * (3 - 2 * clamp(t));
export function motion(id, t) {
  const wave = t => Math.sin((t * Math.PI) / 3);
  const a = t - [0.04, 0.16, -0.1, 0.31][id];
  const pulse = (center, off, on = off) => ease(1 - Math.abs(a - center) / (a < center ? on : off));
  const blink = Math.max(...[0.67, 2.76, 5.07].map(c => ease((a - c + 0.11) / 0.089) * ease((c + 0.19 - a) / 0.15)));
  const smile = ease((a - 0.87) / 0.78) * ease((3.1 - a) / 0.91) * [1, 0.81, 0.89, 0.64][id];
  const jaw =
    0.52 * pulse(3.35, 0.31, 0.18) +
    0.61 * pulse(3.84, 0.26, 0.22) +
    0.37 * pulse(4.18, 0.21, 0.14) +
    0.52 * pulse(4.57, 0.32, 0.25);
  const round = 0.86 * pulse(3.77, 0.32, 0.23) + 0.35 * pulse(4.47, 0.19);
  const brow = (1 - blink) * (0.26 * pulse(1.45, 0.7) + 0.8 * pulse(3.29, 0.76, 0.36) + 0.41 * pulse(4.18, 0.42));
  const turn = u => [1, -1, -1, 1][id] * (4.18 * wave(u - 0.36) + 1.26 * wave(2 * u + 0.12));
  return {
    blink,
    smile,
    jaw,
    round,
    brow,
    turn: turn(a) * 2.34,
    eyesX: -2.52 * wave(a + 0.02),
    eyesY: 0.79 + 0.79 * wave(2 * a + 0.16),
    nod: 4.54 * wave(2 * a - 0.38) + 1.87 * pulse(2.76, 0.43) + 1.54 * pulse(4.51, 0.48),
    roll: (id % 2 ? -1 : 1) * (1.9 * wave(a - 0.78) + 0.61 * wave(2 * a)),
    sway: (turn(a - 0.2) - turn(a)) * (id === 3 ? 0.13 : 0.84),
    breath: 1.46 * wave(2 * a)
  };
}
