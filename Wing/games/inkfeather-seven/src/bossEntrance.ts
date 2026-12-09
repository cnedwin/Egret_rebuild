import type { Boss } from './content.ts';

export interface EntranceShot {
  seconds: number;
  focus: number;
  side: number;
  fov: number;
  ink: number;
}

export const shotFor = (boss: Boss): EntranceShot =>
  boss.shot ?? { seconds: 1.8, focus: .55, side: 0, fov: 0, ink: .65 };

export const presentationShot = (boss: Boss, preview: boolean): EntranceShot => {
  const shot = shotFor(boss);
  return preview ? { ...shot, seconds: shot.seconds / 3 } : shot;
};

const ease = (n: number) => {
  const t = Math.max(0, Math.min(1, n));
  return t * t * (3 - 2 * t);
};

/** Enter, hold, then dissolve into the normal follow shot without a cut.
 * The quiet setting preserves the title and the dark paper at the edges. */
export function entranceFrame(shot: EntranceShot, age: number, quiet: boolean) {
  const progress = Math.max(0, Math.min(1, age / shot.seconds));
  const envelope = ease(progress / .23) * ease((1 - progress) / .32);
  const movement = quiet ? 0 : envelope;
  return { focus: shot.focus * movement, side: shot.side * movement * (1 - .55 * progress),
    fov: shot.fov * movement, ink: shot.ink * envelope * (quiet ? .48 : 1) };
}
