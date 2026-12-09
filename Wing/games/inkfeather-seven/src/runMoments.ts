/** 从战斗状态提取教学达成条件与统计事件。 */
import type { Content } from './content.ts';
import type { Run } from './state.ts';

export function runMetrics(c: Content, r: Run | null, map = c.map.id, difficulty = c.normal.id) {
  const mapId = r?.mapId ?? map;
  return {
    level: c.maps.findIndex(row => row.id === mapId) + 1,
    map: mapId, run: r?.id ?? '', difficulty: r?.difficultyId ?? difficulty,
    seconds: (r?.tick ?? 0) / c.rules.ticksPerSecond, score: r?.defeated ?? 0,
    characterLevel: r?.level ?? 0
  };
}

export function learnedControls(r: Run, c: Content): boolean {
  const lesson = c.rules.tutorial;
  return r.travelMeters >= lesson.moveMeters && r.weaponDamage > 0 && r.dashCount > 0 &&
    r.glideMeters > lesson.glideMeters && r.tick / c.rules.ticksPerSecond > lesson.minimumSeconds;
}
