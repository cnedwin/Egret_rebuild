/** Slow the tour for the first visible example of each major encounter or stroke. */
import type { Content } from './content.ts';
import type { CombatEvent } from './combat.ts';
import type { Run } from './state.ts';
import { presentationShot } from './bossEntrance.ts';

export function previewHold(run: Run, content: Content, batch: CombatEvent[], seenWarnings: Set<string>) {
  const bossMoment = batch.find(e => e.bossKind && (e.kind === 'boss' || e.kind === 'bossPhase' || e.kind === 'bossTell')
    && !seenWarnings.has(e.kind+e.bossKind));
  if (bossMoment) {
    seenWarnings.add(bossMoment.kind+bossMoment.bossKind);
    const duration = bossMoment.kind === 'boss' ? presentationShot(content.bossByKind[bossMoment.bossKind!], true).seconds :
      bossMoment.kind === 'bossTell' ? .16 : .08;
    return duration;
  }
  const minute = Math.floor(run.tick / content.rules.ticksPerSecond / 60);
  if ((minute === 5 || minute === 6) && batch.some(e => e.kind === 'inkCrystal') &&
      !seenWarnings.has('crystal' + minute)) {
    seenWarnings.add('crystal' + minute);
    return 1.3;
  }
  const newStroke=batch.find(e=>e.evolution&&!seenWarnings.has(e.evolution));
  if(newStroke?.evolution){
    seenWarnings.add(newStroke.evolution);
    return .32;
  }
  if (!seenWarnings.has('riposte') && batch.some(e => e.kind === 'riposte')) {
    seenWarnings.add('riposte');
    return .42;
  }
  const mark = batch.find(e => (e.kind === 'houndTell' || e.kind === 'eliteTell' || e.kind === 'seven' ||
    e.kind === 'dash' || e.kind === 'takeoff') && !seenWarnings.has(e.kind));
  if (mark) {
    // Give the first locked line a readable real-time window. Only the
    // presentation clock changes; every combat tick is still resolved.
    seenWarnings.add(mark.kind);
    return mark.kind === 'houndTell' ? .18 : .10;
  }
  if(run.bossSpawnTicks[content.boss.id] !== undefined && !seenWarnings.has('finalStrike')) {
    const abyss=run.enemies.find(e=>e.kind===content.boss.id && e.hp>0);
    if(abyss && abyss.hp<=abyss.maxHp*.13) {
      seenWarnings.add('finalStrike');
      return .22;
    }
  }
  return 0;
}
