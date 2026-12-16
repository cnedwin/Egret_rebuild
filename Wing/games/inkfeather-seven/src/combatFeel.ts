import type { Enemy, Run } from './state.ts';
import type { Content } from './content.ts';
import type { CombatEvent } from './combat.ts';

/** Presentation windows use wall time, independently of battle ticks and slow motion. */
export function impactFor(damage: number, calm: boolean, c: Content) {
  if (calm) return {shake:0, freeze:c.rules.calmFreezeSeconds};
  let tier = c.impacts[0];
  for (const row of c.impacts) if (damage >= row.damage) tier = row;
  return {shake:tier.shake, freeze:tier.freeze};
}

/** Steering only affects the pose. A dash always shows its locked heading immediately. */
export function turnMoyu(current: number, target: number, dt: number, dash: boolean): number {
  if (dash) return target;
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + delta * (1 - Math.exp(-26 * dt));
}

/** One upper-body clip per frame. A dash is a wing fold, never a weapon swing. */
export function heroGesture(primaryDart: boolean) {
  let braceUntil = 0;
  return (events: readonly CombatEvent[], time: number) => {
    let jump = false, strike = false;
    for (const { kind } of events) {
      if (kind === 'hurt') {
        braceUntil = time + .14;
        return 'hit';
      }
      if (kind === 'takeoff') jump = true;
      if (kind === 'riposte' || kind === 'slash' || kind === 'returnSlash' || (primaryDart && kind === 'dart')) strike = true;
    }
    if (time < braceUntil) return;
    if (jump) return 'jump';
    if (strike) return 'attack';
  };
}

/** The near wing snaps out first. The other wing follows as the torso
 * unwinds. Sample absolute display time so a skipped frame cannot prolong it. */
export function riposteResponse() {
  const pose = { twist: 0, left: 0, right: 0 };
  let start = -Infinity, side = 1;
  function open(t: number) {
    if (t <= 0 || t >= .28) return 0;
    return Math.sin(Math.PI * (t / .28) ** .62) ** 2;
  }
  return {
    begin(time: number, angle: number, heading: number) {
      start = time;
      side = Math.sin(angle - heading) < 0 ? -1 : 1;
    },
    sample(time: number, suppressed: boolean) {
      if (suppressed) start = -Infinity;
      const age = time - start;
      if (age >= .328) {
        pose.twist = pose.left = pose.right = 0;
        return pose;
      }
      const lead = open(age + .035), follow = open(age - .048);
      pose.twist = side * (.64 * lead - .39 * follow);
      pose.left = side < 0 ? -.79 * lead : -.48 * follow;
      pose.right = side > 0 ? -.79 * lead : -.48 * follow;
      return pose;
    }
  };
}

/** Resolve the incoming side before the next render, even when the same
 * simulation step already removed the attacker. No damage is applied here. */
export function hitResponse() {
  const pose = { brace: 0, roll: 0, left: 0, right: 0 };
  const rest = { ...pose };
  let age = Infinity, side = 0;
  function weight(seconds: number) {
    const t = Math.max(0, Math.min(1, (seconds - .033) / .107));
    return 1 - t * t * (3 - 2 * t);
  }
  return {
    begin(hurt: CombatEvent, batch: readonly CombatEvent[], enemies: readonly Enemy[], yaw: number) {
      const attacker = enemies.find(e => e.id === hurt.id) ?? batch.find(e => e.kind === 'kill' && e.id === hurt.id);
      const dx = attacker ? attacker.x - hurt.x : 0, dz = attacker ? attacker.z - hurt.z : 0;
      side = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / Math.max(.01, Math.hypot(dx, dz));
      age = 0;
    },
    get active() { return age < .14; },
    sample(dt: number, calm: boolean) {
      if (calm) age = Infinity;
      if (age >= .23) return rest;
      // Briefly brace the chest. The struck wing closes, the other completes
      // the cut and the tips open a beat later to regain balance.
      pose.brace = weight(age);
      pose.roll = side * pose.brace;
      const guard = weight(age - .033);
      const release = .22 * Math.sin(Math.PI * age / .23) ** 2;
      pose.left = (.46 - .54 * side) * guard - release;
      pose.right = (.46 + .54 * side) * guard - release;
      age += dt;
      return pose;
    }
  };
}

/** Reuse one pose per actor. Sample in movement time so a render with several steps
 * leaves the same wing trails as separate frames. No offsets enter the hit box. */
export function flightResponse(c: Content) {
  const pose = { pitch: 0, load: 0, landing: 0, dive: 0 };
  const hold = Math.max(1, c.mobility.holdSeconds * c.rules.ticksPerSecond);
  let aloft = false, sinceContact = Infinity;
  return (r: Readonly<Run>, dt: number, calm: boolean) => {
    const lift = Math.min(1, r.altitude / c.mobility.glideHeight);
    const dash = r.tick < r.dashUntil;
    const blend = 1 - Math.exp(-26 * dt);
    pose.dive += ((dash ? 1 : 0) - pose.dive) * blend;
    pose.load += (Math.min(1, r.glideHoldTicks / hold) - pose.load) * blend;
    if (aloft && !lift) sinceContact = 0;
    aloft = lift > 0;
    sinceContact = calm || dash || aloft ? Infinity : sinceContact + dt;
    pose.landing = sinceContact < .38 ? 1.75 * Math.sin(28 * sinceContact) * Math.exp(-14 * sinceContact) : 0;
    pose.pitch = (25 * pose.dive + (1 - pose.dive) * (15 * lift + 8 * pose.load) + 8 * pose.landing)
      * (calm ? .45 : 1);
    return pose;
  };
}

export function strikeWindows(seconds: number) {
  let strongest: CombatEvent | undefined, nextImpact = 0;
  const targets = new Map<number, { until: number; last: CombatEvent }>();
  return {
    hit(e: CombatEvent, time: number) {
      // Select one contact in this frame. Later hits still contribute to their
      // target's number, but cannot queue another stop inside the quiet period.
      // One deliberate counter replaces the ordinary stop, including in a dense combo.
      if (e.kind === 'riposte' || (strongest?.kind !== 'riposte' &&
          time >= nextImpact && e.amount > (strongest?.amount ?? 0))) strongest = e;
      if (e.kind !== 'hit') return;
      const group = targets.get(e.id);
      if (group) {
        group.last.amount += e.amount;
        group.last.x = e.x;
        group.last.z = e.z;
      } else targets.set(e.id, { until: time + seconds, last: { ...e } });
    },
    flush(time: number, onNumber: (e: CombatEvent) => void, onImpact: (amount: number, event: CombatEvent) => void) {
      if (strongest) {
        onImpact(strongest.amount, strongest);
        strongest = undefined;
        nextImpact = time + seconds;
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
