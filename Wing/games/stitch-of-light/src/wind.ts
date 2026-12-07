import { content, type Level, type Point, type Vent } from './data.ts';

/** Both rendering and collision follow the saved simulation clock, including
 * the authored offset that staggers consecutive vents along the walkway. */
export function ventAt(vent: Vent, seconds: number) {
  const rule = content.hazards[vent.kind], period = rule.closed + rule.warn + rule.blow;
  const clock = Math.max(0, seconds) + vent.offset + 1e-9;
  const cycle = Math.floor(clock / period), t = clock - cycle * period;
  if (t < rule.closed) return {cycle, phase: 'closed' as const, progress: t / rule.closed};
  if (t < rule.closed + rule.warn)
    return {cycle, phase: 'warn' as const, progress: (t - rule.closed) / rule.warn};
  return {cycle, phase: 'blow' as const, progress: (t - rule.closed - rule.warn) / rule.blow};
}

export function inVent(vent: Vent, foot: Point, teeth: boolean) {
  const rule = content.hazards[vent.kind], body = content.rules.motion;
  const along = (foot.x - vent.x) * vent.dir;
  return along > -body.width / 2 && along < (teeth ? rule.toothDepth : rule.length) + body.width / 2
    && foot.y > vent.y - (teeth ? rule.toothHeight : rule.height) && foot.y - body.height < vent.y;
}

export function ventDrift(level: Level, foot: Point, seconds: number) {
  let speed = 0;
  for (const vent of level.vents ?? []) {
    if (ventAt(vent, seconds).phase === 'blow' && inVent(vent, foot, false))
      speed += vent.dir * content.hazards[vent.kind].speed;
  }
  return speed;
}
