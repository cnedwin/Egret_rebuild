// SPDX-License-Identifier: Apache-2.0
// Only the host decides what a level can change. No clock, device names or native objects cross this boundary.
import type { World3DQuality } from './app3D.js';

type Profile = 'desktop' | 'mobile' | 'android' | 'ios';
const levels = ['low', 'medium', 'high'] as const;

// The frame time of one compile, load or GC must not switch an entire scene. Count complete one-second
// intervals, including missed frames. Native hosts can deliberately pace a game at 30 Hz.
export function createAdaptiveQuality3D(
  profile: Profile,
  initial: World3DQuality = 'high',
  ceiling: World3DQuality = 'high'
) {
  const native = profile === 'android' || profile === 'ios';
  const upSeconds = profile === 'desktop' ? 8 : 10;
  const downSeconds = profile === 'desktop' ? 3 : 2;
  const maximum = levels.indexOf(ceiling);
  let index = Math.min(maximum, levels.indexOf(initial));
  let elapsed = 0,
    frames = 0,
    paced = 0,
    slow = 0,
    fast = 0,
    sinceUpgrade = Infinity,
    cooldown = 0;

  function reset(): void {
    elapsed = frames = paced = slow = fast = 0;
  }
  function update(seconds: number, canPromote = true): World3DQuality {
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 0.5) {
      reset();
      return levels[index]!;
    }
    elapsed += seconds;
    frames++;
    if (native && Math.abs(seconds - 1 / 30) < 0.003) paced++;
    if (elapsed >= 1 - 1e-6) {
      const fps = frames / elapsed;
      sinceUpgrade++;
      if (cooldown > 0) cooldown--;
      const intentionalPacing = native && paced >= frames * 0.9 && fps >= 28;
      slow = fps < 45 && !intentionalPacing ? slow + 1 : 0;
      fast = fps >= 57 && canPromote && !cooldown ? fast + 1 : 0;
      frames = elapsed = paced = 0;
      if (index > 0 && slow >= downSeconds) {
        // A failed probe should not repeat as soon as the cheaper scene becomes smooth again.
        if (sinceUpgrade <= 6) cooldown = 30;
        index--;
        reset();
      } else if (index < maximum && fast >= upSeconds) {
        index++;
        sinceUpgrade = 0;
        reset();
      }
    }
    return levels[index]!;
  }
  return {
    get level(): World3DQuality {
      return levels[index]!;
    },
    update,
    reset
  };
}
