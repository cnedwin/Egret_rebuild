import type { Content } from './content.ts';
import type { CombatEvent } from './combat.ts';

/** Presentation windows use wall time, independently of battle ticks and slow motion. */
export function impactFor(damage: number, calm: boolean, c: Content) {
  if (calm) return {shake:0, freeze:c.rules.calmFreezeSeconds};
  let tier = c.impacts[0];
  for (const row of c.impacts) if (damage >= row.damage) tier = row;
  return {shake:tier.shake, freeze:tier.freeze};
}

export function strikeWindows(seconds: number) {
  let strongest = 0, impactAt = Infinity;
  const targets = new Map<number, { until: number; last: CombatEvent }>();
  return {
    hit(e: CombatEvent, time: number) {
      if (!strongest) impactAt = time + seconds;
      strongest = Math.max(strongest, e.amount);
      if (e.kind !== 'hit') return;
      const group = targets.get(e.id);
      if (group) {
        group.last.amount += e.amount;
        group.last.x = e.x;
        group.last.z = e.z;
      } else targets.set(e.id, { until: time + seconds, last: { ...e } });
    },
    flush(time: number, onNumber: (e: CombatEvent) => void, onImpact: (amount: number) => void) {
      if (time >= impactAt) {
        onImpact(strongest);
        strongest = 0;
        impactAt = Infinity;
      }
      for (const [id, group] of targets) {
        if (time < group.until) continue;
        onNumber(group.last);
        targets.delete(id);
      }
    }
  };
}

export function battleLayers(rules: Content['rules']) {
  let high = false, quiet = 0;
  return (dt: number, nearby: number, combo: number, comboThreshold: number) => {
    if (nearby >= rules.musicNearby || combo >= comboThreshold) {
      high = true;
      quiet = 0;
    } else if (high) {
      quiet += dt;
      if (quiet >= rules.musicHoldSeconds) high = false;
    }
    return high;
  };
}

export interface FramePolicy {
  qualityDropMs: number; qualityRiseMs: number; qualityDropSeconds: number; qualityRiseSeconds: number;
}
export function adaptiveTier(index: number, policy: FramePolicy, ceiling = 2) {
  let slow = 0, fast = 0;
  return {
    get index() { return index; },
    update(ms: number) {
      if (!Number.isFinite(ms) || ms <= 0) return index;
      const seconds = ms / 1000;
      slow = ms > policy.qualityDropMs ? slow + seconds : 0;
      fast = ms < policy.qualityRiseMs ? fast + seconds : 0;
      if (slow >= policy.qualityDropSeconds || fast >= policy.qualityRiseSeconds) {
        index = Math.max(0, Math.min(ceiling, index + (slow ? -1 : 1)));
        slow = fast = 0;
      }
      return index;
    }
  };
}
