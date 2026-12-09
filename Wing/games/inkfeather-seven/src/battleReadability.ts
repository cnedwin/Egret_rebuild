import type { Impact } from './content.ts';

export type NoticeKind = 'lesson' | 'evolution' | 'reward' | 'boss' | 'system';
const priority = {lesson: 0, evolution: 1, reward: 1, boss: 2, system: 3};

/** A new caption replaces the previous one atomically. Outdated tells never queue. */
export function noticeChannel() {
  let current: {words: string; kind: NoticeKind; remaining: number} | undefined;
  return {
    get current() { return current; },
    show(words: string, kind: NoticeKind, seconds: number) {
      if (current && priority[current.kind] > priority[kind]) return;
      current = {words, kind, remaining: seconds};
    },
    advance(dt: number) {
      if (current && (current.remaining -= dt) <= 0) current = undefined;
    }
  };
}

export function damageSize(damage: number, tiers: Impact[]) {
  let index = 0;
  for (let i=1; i<tiers.length; i++) if (damage >= tiers[i].damage) index = i;
  return tiers[index].fontSize;
}

type NumberBox = {x: number; y: number; half: number};
type Bounds = {x: number; y: number; width: number; height: number};
export function numberPosition(x: number, y: number, half: number, screen: Bounds,
  live: NumberBox[], limit: number): NumberBox | undefined {
  if (live.length >= limit) return;
  for (const dy of [0,-48,42]) for (const dx of [0,-30,30]) {
    const left = Math.max(screen.x+half+4, Math.min(screen.x+screen.width-half-4, x+dx));
    const baseline = Math.max(screen.y+145, Math.min(screen.y+screen.height-44, y+dy));
    // Include the full rise and largest glyph in the reserved area.
    if (live.every(n => Math.abs(n.x-left)>n.half+half+12 || Math.abs(n.y-baseline)>62))
      return {x:left,y:baseline,half};
  }
}
