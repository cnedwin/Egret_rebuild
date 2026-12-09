/** 自动试玩按与玩家相同的摇杆、羽闪、滑翔和选牌输入作战。 */
import { isBossKind, type Boss, type Content } from './content.ts';
import { bossGroundContains } from './bosses.ts';
import { walkable, waypoint } from './navigation.ts';
import type { Enemy, Point, Run, PilotPolicy as Policy } from './state.ts';
import type { MoveInput } from './rules.ts';
/** Both pilots can only tap a card from the current hand. */
export function pickArt(r: Run, c: Content, policy: Policy = 'strong'): string {
  if (!r.offers.length) return '';
  const fusion = r.offers.find(id => c.evolutions[id]);
  if (fusion) return fusion;
  const score = (id: string) => (c.weapons[id] ?? c.passives[id])[policy === 'strong' ? 'strongPriority' : 'casualPriority'] +
    (c.passives[id]?.effect === 'health' && r.hp < r.maxHp * .65 ? 18 : 0) +
    (policy === 'strong' && c.weapons[id] && !r.weapons[id] ? 20 : 0);
  return r.offers.reduce((best, id) => score(id) > score(best) ? id : best);
}
/** Predict the lines painted on the ground during a volley tell. */
function fanDanger(e: Enemy, row: Boss, at: Point): boolean {
  const dx = at.x - e.x, dz = at.z - e.z;
  const shots = row.fanShots ?? 0;
  for (let i = 0; i < shots; i++) {
    const offset = (i - (shots - 1) / 2) * (row.spread ?? 0);
    const x = Math.sin(e.facing + offset), z = Math.cos(e.facing + offset);
    const along = dx * x + dz * z;
    if (along >= 0 && along <= row.length && Math.abs(dx * z - dz * x) < (row.projectileRadius ?? 0) + .4) return true;
  }
  return false;
}
/** Evaluate two reachable positions while a stick direction is held. Only visible enemies and
 * already-armed attacks are observed; the director RNG is never queried by the pilot. */
function direction(r: Run, c: Content, policy: Policy): MoveInput {
  const boss = r.enemies.find(e => e.kind === c.boss.id) ?? r.enemies.find(e => isBossKind(c, e.kind));
  const casual = policy === 'casual';
  // A lone brush needs the widest escape lane against the desktop horde.
  // A second weapon opens enough space to run the inner bank and gather its drops.
  const outerLane = r.crowdTier === 'desktop' ? Object.keys(r.weapons).length === 1 : casual;
  const orbit = c.map.routes.find(row => row.orbit?.lane === (outerLane ? 'outer' : 'inner'))?.orbit;
  let tx = r.vx, tz = r.vz;
  if (orbit && !boss) {
    const rx = r.crowdTier === 'desktop' ? orbit.desktopRadius : orbit.mobileRadius;
    const rz = rx * orbit.depthScale;
    const angle = Math.atan2(r.z / rz, r.x / rx) + orbit.leadRadians;
    tx = rx * Math.cos(angle) - r.x;
    tz = rz * Math.sin(angle) - r.z;
  }
  if (boss) {
    // A moving circle keeps the player crossing the archer lines while striking.
    // A straight charge followed by abrupt reversals leaves both flanks exposed.
    const dx = r.x - boss.x, dz = r.z - boss.z;
    tx = -dz;
    tz = dx;
  }
  // The temple's gate and cloisters interrupt a circular run. Read the routes
  // printed on its chart and find the nearest forward segment of the gallery.
  const path = c.map.routes.find(row => row.id === c.map.pilotRoute)?.points;
  if (path?.length && !boss) {
    let closest = Infinity, aim = path[0];
    for (let i = 0; i < path.length; i++) {
      const a = path[i], b = path[(i + 1) % path.length];
      const dx = b.x - a.x, dz = b.z - a.z, span = Math.hypot(dx, dz);
      if (!span) continue;
      const u = Math.max(0, Math.min(1, ((r.x - a.x) * dx + (r.z - a.z) * dz) / (span * span)));
      const gap = Math.hypot(r.x - a.x - u * dx, r.z - a.z - u * dz);
      if (gap >= closest) continue;
      closest = gap;
      const next = Math.min(1, u + 5 / span);
      aim = u > .94 ? path[(i + 2) % path.length] : { x: a.x + dx * next, z: a.z + dz * next };
    }
    const goal = waypoint(c.map, r, aim, c.rules.heroRadius);
    tx = goal.x - r.x; tz = goal.z - r.z;
  }
  const pursuit = boss ? waypoint(c.map, r, boss, c.rules.heroRadius) : undefined;
  if (boss && pursuit && (pursuit.x !== boss.x || pursuit.z !== boss.z)) {
    tx = pursuit.x - r.x; tz = pursuit.z - r.z;
  }
  const length = Math.hypot(tx, tz) || 1;
  const local = r.enemies.filter(e => (e.x - r.x) ** 2 + (e.z - r.z) ** 2 < 144);
  const threats = boss ? local.flatMap(e => e.windup && isBossKind(c, e.kind) ? [{ e, row: c.bossByKind[e.kind] }] : []) : [];
  const hazards = r.hazards.filter(h => (h.x - r.x) ** 2 + (h.z - r.z) ** 2 < 100);
  // Ordinary waves keep coming during the first two duels. Carry that pack
  // around the outside of the boss instead of doubling back through its front.
  const surrounded = boss && boss.kind !== c.boss.id && local.filter(e =>
    !isBossKind(c, e.kind) && (e.x - r.x) ** 2 + (e.z - r.z) ** 2 < 36).length >= 4;
  // Use the rim of the cutting arc while surrounded and step back in during a recovery.
  const recovery = boss && !casual && boss.recoverUntil > r.tick;
  const duelDistance = recovery ? 1.5 : surrounded ? c.blade.range + .2 : boss?.windup ? 3.2 : 2.1;
  const orbitWeight = boss ? 8 : 3;
  const closingWeight = boss?.kind === c.boss.id ? 10 : 6;
  let feather: Run['feathers'][number] | undefined;
  let featherCost = Infinity;
  // The opening quills can land several strides away from the ranged hero.
  // Follow those first visible drops until the initial upgrade is paid for.
  const firstQuills = r.level === 1 && Object.keys(r.weapons).some(id => c.weapons[id].behavior === 'dart');
  // Cross the pickup line on a quiet shore. A dense pack takes priority over collecting.
  if (!boss && r.level < c.rules.maxLevel && local.length < (firstQuills ? 14 : 7)) {
    for (const f of r.feathers) {
      if (f.flying) continue;
      const d = Math.hypot(f.x - r.x, f.z - r.z);
      if (d > 15) continue;
      const cost = d / (casual ? 1 : Math.min(2, 1 + f.value * .12));
      if (cost < featherCost) { featherCost = cost; feather = f; }
    }
  }
  let best = -Infinity, choice = { x: tx / length, z: tz / length };
  const options = casual ? 8 : 16;
  const turningSpeed = c.characters[r.characterId].speed;
  const cutReach = c.blade.range + .2;
  // The novice who opened with quills circles the edge of a cut instead of closing for melee.
  const openingArt = c.weapons[c.characters[r.characterId].weapon];
  const preferredDistance = casual && openingArt.range > c.blade.range ? cutReach : 2.9;
  for (let i = 0; i < options; i++) {
    const heading = i * 2 * Math.PI / options;
    const x = Math.sin(heading), z = Math.cos(heading);
    let score = orbitWeight * (x * (tx / length) + z * (tz / length)) + .24 * (r.vx * x + r.vz * z);
    let cuts = 0;
    for (const t of [.23, .57]) {
      const px = r.x + r.vx * .05 + x * turningSpeed * (t - .05);
      const pz = r.z + r.vz * .05 + z * turningSpeed * (t - .05);
      if (!walkable(c.map, px, pz, .5)) {
        // A blocked sample cannot gain an advantage by skipping the distance
        // cost of a boss beyond the temple walls.
        score -= 80;
        if (pursuit)
          score -= Math.abs(Math.hypot(pursuit.x - px, pursuit.z - pz) - duelDistance) * closingWeight;
        continue;
      }
      let penalty = 0, nearest = 12;
      for (const e of local) {
        const s = c.species[e.kind], tell = e.windup / c.rules.ticksPerSecond;
        let ex = e.x, ez = e.z;
        const body = s.behavior === 'ant' || s.behavior === 'burst';
        if (e.rushSpeed) {
          const d = Math.min(Math.hypot(e.targetX - ex, e.targetZ - ez), Math.max(0, t - tell) * e.rushSpeed);
          ex += Math.sin(e.facing) * d;
          ez += Math.cos(e.facing) * d;
        } else if (!e.windup && e.recoverUntil <= r.tick && (body || s.behavior === 'hound')) {
          ex += Math.sin(e.facing) * s.speed * t;
          ez += Math.cos(e.facing) * s.speed * t;
        }
        const d = Math.hypot(ex - px, ez - pz);
        nearest = Math.min(nearest, d);
        if (t > .4 && d < cutReach) cuts++;
        if (body || e.rushSpeed) {
          penalty += Math.max(0, (s.behavior === 'ant' ? 1.45 : 1.6) - d) * 45;
        } else if (s.behavior === 'archer' && e.windup) {
          // A bow tracks the hero until release: avoid turning straight into its muzzle.
          penalty += Math.max(0, 3.5 - d) * 14;
        } else if (s.behavior === 'elite' && e.windup && Math.abs(t - tell) < .36) {
          const fx = Math.sin(e.facing), fz = Math.cos(e.facing);
          const forward = (px - e.x) * fx + (pz - e.z) * fz;
          const side = (px - e.x) * fz - (pz - e.z) * fx;
          if (forward >= 0 && forward < s.range! + .4 && Math.abs(side - s.offset!) < s.width! / 2 + .4) penalty += 50;
        } else if (s.behavior === 'guard' && e.windup && Math.abs(t - tell) < .33) {
          penalty += Math.max(0, s.range! + .3 - Math.hypot(e.targetX - px, e.targetZ - pz)) * 30;
        }
      }
      for (const {e, row} of threats) {
        const at = { x: px, z: pz };
        if (Math.abs(t - e.windup / c.rules.ticksPerSecond) > (casual ? .25 : .5)) continue;
        const volley = e.bossMove === 'tileFan' || e.bossMove === 'inkFan';
        if (volley ? fanDanger(e, row, at) : bossGroundContains(e, row, at)) penalty += 85;
      }
      for (const h of hazards) {
        if (h.kind === 'blast' && Math.abs((h.until - r.tick) / c.rules.ticksPerSecond - t) > .35) continue;
        const hx = h.x, hz = h.z;
        if (h.kind === 'shot') {
          const speed = h.speed ?? c.species[h.enemy ?? c.firstByBehavior.archer!.id].projectileSpeed!;
          // Sample the whole crossing, including shots that pass between our
          // two candidate positions before the stick direction is reconsidered.
          const dx = hx - r.x, dz = hz - r.z;
          const vx = Math.sin(h.angle) * speed - (px - r.x) / t;
          const vz = Math.cos(h.angle) * speed - (pz - r.z) / t;
          const eta = Math.max(0, Math.min(t, -(dx * vx + dz * vz) / (vx * vx + vz * vz || 1)));
          penalty += Math.max(0, h.radius + .45 - Math.hypot(dx + eta * vx, dz + eta * vz)) * 70;
          continue;
        }
        penalty += Math.max(0, h.radius + .45 - Math.hypot(hx - px, hz - pz)) * 55;
      }
      score -= penalty;
      if (feather) score -= Math.max(0, Math.hypot(feather.x - px, feather.z - pz) - c.rules.pickupRadius) * (firstQuills ? 3 : .65);
      if (pursuit) score -= Math.abs(Math.hypot(pursuit.x - px, pursuit.z - pz) - duelDistance) * closingWeight;
      else score -= Math.min(5, Math.abs(nearest - preferredDistance)) * .8;
    }
    score += Math.min(5, cuts) * .85;
    if (score > best) { best = score; choice = { x, z }; }
  }
  return choice;
}
/** Sample the visible field at human reaction intervals. The decision travels with a continued demo save. */
export function steer(r: Run, c: Content, policy: Policy = 'strong'): MoveInput {
  if (r.offers.length) return { x: 0, z: 0, pick: pickArt(r, c, policy) };
  // The opening uses the same stick and buttons as a player. Read the outrider's fixed line,
  // sidestep it, and turn north through the trailing file while holding the wings open.
  if (r.tick < 2.8 * c.rules.ticksPerSecond) {
    const second = r.tick / c.rules.ticksPerSecond;
    if (r.dashCount === 0 && second < .53) return { x: 0, z: 0 };
    if (r.dashCount === 0 || r.tick < r.dashUntil) {
      const opening = c.map.terrain === 'temple' ? { x: .8, z: -.6 } : { x: 1, z: 0 };
      return { ...opening, dash: r.dashCount === 0 };
    }
    const flank = second < 2.20;
    return { x: flank ? 0 : -1, z: flank ? -1 : 0, glide: flank, dash: !flank && r.dashCount === 1 };
  }
  const interval = Math.max(1, Math.round(c.rules.pilotReactionSeconds[policy] * c.rules.ticksPerSecond));
  if (!r.pilot || r.pilot.policy !== policy || r.tick >= r.pilot.next) {
    const input = direction(r, c, policy);
    r.pilot = { ...input, policy, next: r.tick + interval };
  }
  const reacting = r.pilot.next === r.tick + interval;
  // A visible high shot can still strike the wings. Estimate its closest approach over
  // the next reaction interval, then use the same charged dash button as the player.
  const dash = reacting && r.dashCharges > 0 && r.tick >= Math.max(r.dashUntil, r.immuneUntil) &&
    (r.hazards.some(h => {
      if (h.kind !== 'shot') return false;
      const speed = h.speed ?? c.species[h.enemy ?? c.firstByBehavior.archer!.id].projectileSpeed!;
      const dx = h.x - r.x, dz = h.z - r.z;
      const vx = Math.sin(h.angle) * speed - r.vx, vz = Math.cos(h.angle) * speed - r.vz;
      const t = Math.max(0, Math.min(.20, -(dx * vx + dz * vz) / (vx * vx + vz * vz || 1)));
      return (dx + t * vx) ** 2 + (dz + t * vz) ** 2 < .62 ** 2;
    }) || (!r.glideActive && r.altitude <= 0 && r.enemies.some(e => {
      const s = c.species[e.kind];
      if (s.behavior === 'ant' || s.behavior === 'burst' || (e.rushSpeed && !e.windup))
        return (e.x - r.x) ** 2 + (e.z - r.z) ** 2 < (s.reach! + c.rules.pilotDashMargin[policy]) ** 2;
      return isBossKind(c, e.kind) && e.windup > 0 && e.windup <= c.mobility.dashImmuneSeconds * c.rules.ticksPerSecond &&
        bossGroundContains(e, c.bossByKind[e.kind], r);
    })));
  // Keep the wing button down through lift and flight. A forced landing needs one
  // release edge before either the player or a pilot can hold for another flight.
  const glide = r.tick > 2.8 * c.rules.ticksPerSecond && !r.glideNeedsRelease;
  return { x: r.pilot.x, z: r.pilot.z, dash, glide };
}

const frequentPreviewCues = new Set(['hit', 'kill', 'pickup', 'vortexPulse', 'chainSplash', 'dartPierce']);
/** Several seconds of combat can resolve between preview frames. Space repeated
 * impact sounds and ink bursts in display time, preserving every named boss cue. */
export function previewActions<T extends { kind: string; bossKind?: string }>(
  events: T[], displayTime: number, nextPreview: Map<string, number>
): T[] {
  const counts = new Map<string, number>();
  const visible: T[] = [];
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    if (!event.bossKind && frequentPreviewCues.has(event.kind)) {
      if (displayTime < (nextPreview.get(event.kind) ?? 0)) continue;
      nextPreview.set(event.kind, displayTime + .09);
    }
    const count = counts.get(event.kind) ?? 0;
    if (!event.bossKind && count >= 2) continue;
    if (!event.bossKind) counts.set(event.kind, count + 1);
    visible.push(event);
  }
  return visible.reverse();
}

// Every stop invokes the action registered for the visible control. Screen rebuilds keep
// the tour cursor, while a fresh arrival on the title begins another visit.
const tour = [
  ['title', 'chart'], ['chart', 'arts'], ['arts', 'back'], ['chart', 'temple'], ['chart', 'enter'],
  ['end', 'scroll'], ['scroll', 'back'], ['end', 'case'], ['case', 'back']
] as const;
let tourIndex = 0;
export function menuPilot(scene: string, reachable: Record<string, () => unknown>): (dt: number) => void {
  if (scene === 'title') tourIndex = 0;
  let elapsed = 0, used = false;
  return dt => {
    elapsed += dt;
    const stop = tour[tourIndex];
    if (used || !stop || scene !== stop[0] || elapsed < (scene === 'title' ? .5 : scene === 'case' ? .30 : scene==='chart'||scene==='arts' ? .19 : .40)) return;
    if (scene === 'case' && reachable.buy) {
      // Each press uses the displayed price and the wallet from this actual run.
      // Once nothing affordable remains, let the player return to the same report.
      if (reachable.buy() === true) { elapsed = 0; return; }
    }
    const tap = reachable[stop[1]];
    if (tap) {
      tourIndex++;
      used = tour[tourIndex]?.[0] !== scene;
      elapsed = 0;
      tap();
    }
  };
}
