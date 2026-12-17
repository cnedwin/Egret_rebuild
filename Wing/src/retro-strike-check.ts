// SPDX-License-Identifier: Apache-2.0
import type { Playback } from './retro-rig-view';

export type StrikeCheck = { at: number; note: string };

// A conservative rehearsal hint from the actual evaluated mesh. Texture
// padding can bring the bounds closer together. Crossing is not proof of
// contact. Compare in pose space, independent of zoom, DPI and atlas scale.
export function inspectStrike(player: Pick<Playback, 'animations' | 'pose'>): StrikeCheck | undefined {
  const action = player.animations.find(c => c.name === 'attack');
  if (!action?.duration) return;
  let closest = Infinity,
    at = 0;
  for (let i = 0; i <= 24; i++) {
    let foot = Infinity,
      edge = Infinity,
      top = -Infinity;
    for (const { slot, positions } of player.pose({ animation: action.name, time: (action.duration * i) / 24 }).draws) {
      const weapon = /claw|dactyl|palm|finger|hand|fist|hammer|mace|weapon|blade|axe/.test(slot ?? '');
      const support = !weapon && /leg|foot|feet|hoof|boot/.test(slot ?? '');
      for (let j = 1; j < positions.length; j += 2) {
        const y = positions[j];
        if (weapon) edge = Math.min(edge, y);
        if (support) foot = Math.min(foot, y);
        top = Math.max(top, y);
      }
    }
    if (!Number.isFinite(foot + edge + top) || top <= foot) continue;
    const gap = (edge - foot) / (top - foot);
    if (gap < closest) {
      closest = gap;
      at = i / 24;
    }
  }
  if (!Number.isFinite(closest)) return { at: 0.5, note: '请手动核对落点' };
  if (closest > 0.05) return { at, note: '可能悬空 · 查看最近落点' };
}
