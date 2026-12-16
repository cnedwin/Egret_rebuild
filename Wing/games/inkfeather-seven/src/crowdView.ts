import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { arenaQualityTier } from './arenaQuality.ts';
import { poseBoss } from './bossPose.ts';
import { isBossKind, type Content, type FoeKind } from './content.ts';
import type { CombatEvent } from './rules.ts';
import { slotField } from './slotField.ts';
import type { Run } from './state.ts';
import { makeFoe } from './world.ts';
import { foeSize, foeTone } from './brushRules.ts';
import { mobilePresentation } from './stage.ts';

const radians = Math.PI / 180;
type Field = ReturnType<typeof slotField>;

export function crowdView(g: Play3DGame, w: WingContext<Play3DGame>, c: Content, run: Run) {
  const fields = new Map<FoeKind, Field>();
  const owners = new Map<number, Field>();
  const hitUntil = new Map<number, number>(), attackUntil = new Map<number, number>();
  const falling = new Map<number, { field: Field; until: number; x: number; z: number; heading: number }>();
  let slots = w.slots;
  const phone = mobilePresentation();
  let lastPoseTime = -1, lastTick = -1;
  let instancedEnemies = 0, actorEnemies = 0, enemyBatches = 0;
  function fieldFor(kind: FoeKind) {
    let field = fields.get(kind);
    if (!field) {
      const species = c.species[kind];
      field = slotField(g, w, species.model, () => makeFoe(g, w, species), species.behavior === 'elite' || isBossKind(c, kind));
      fields.set(kind, field);
      field.begin(slots);
    }
    return field;
  }

  function event(e: CombatEvent, time: number) {
    const field = owners.get(e.id);
    if (e.kind === 'hit') {
      hitUntil.set(e.id, time + .14);
      field?.act(e.id, 'hit');
    } else if (e.kind === 'kill' || e.kind === 'bossKill') {
      field?.act(e.id, 'die');
      const actor = field?.actor(e.id);
      if (e.kind === 'bossKill' && actor && field) {
        falling.set(e.id, {field, until: time + .47, x: e.x, z: e.z, heading: actor.rotationY * radians});
      }
    } else if (e.kind === 'bossTell' || e.kind === 'bossStrike' || e.kind === 'rush' || e.kind === 'guardSlam' ||
        e.kind === 'eliteStrike' || e.kind === 'archerTell' || e.kind === 'guardTell' ||
        e.kind === 'eliteTell' || e.kind === 'houndTell' || e.kind === 'shot') {
      attackUntil.set(e.id, time + .21);
      field?.act(e.id, 'attack');
    }
  }

  function draw(time: number) {
    // A fast display can draw several views of the very same combat tick.
    // Keep its instance buffers until movement or a new pose is due.
    if (phone && run.tick === lastTick && time - lastPoseTime < 1 / 60 && !falling.size) return;
    lastPoseTime = time;
    lastTick = run.tick;
    instancedEnemies = actorEnemies = enemyBatches = 0;
    owners.clear();
    g.camera.node.updateViewMatrices();
    slots = w.slots;
    for (const field of fields.values()) field.begin(slots);
    const tier = arenaQualityTier(g, c).id;
    const dense = run.enemies.length >= c.rules.crowdSpacingFrom;
    for (const foe of run.enemies) {
      const field = fieldFor(foe.kind);
      if (!field.visible(foe.x, .1, foe.z, 1.25)) continue;
      const behavior = c.species[foe.kind].behavior;
      const hound = behavior === 'hound', guard = behavior === 'guard', ant = behavior === 'ant';
      const gait = ant ? 12 : hound ? 17 : guard ? 5 : 7;
      const gate = foe.seat === undefined ? 0 : c.formationSeats[foe.seat]?.direction ?? 0;
      // Close ranks step in waves from the same gate. A slight individual
      // phase offset keeps several overlapping legs from reading as one bar.
      const phase = dense ? gate * .71 + foe.id % 5 * .31 : foe.id;
      const walk = foe.windup || foe.recoverUntil > run.tick ? 0 : Math.sin(time * gait + phase);
      const recoil = Math.max(0, (hitUntil.get(foe.id) ?? 0) - time) / .14;
      const attack = Math.max(0, (attackUntil.get(foe.id) ?? 0) - time) / .21;
      const height = Math.abs(walk) * (hound ? .11 : ant ? .031 : .055) + recoil * .055;
      const lean = ant ? (foe.windup ? -12 : foe.rushSpeed ? 9 : walk*2.8) : hound ? (foe.windup ? -13 : foe.rushSpeed ? 10 : walk * 3) :
        guard ? (foe.windup ? -11 : foe.recoverUntil > run.tick ? 7 : 0) :
        behavior === 'archer' && foe.windup ? -7 : 0;
      const pitch = (lean + 8 * attack - 10 * recoil) * radians;
      const roll = walk * (ant ? 4 : guard ? 2.3 : 1.4) * radians;
      const scale = (hound && foe.windup ? .82 : guard && foe.windup ? .92 : 1) - .1 * recoil;
      const previousVisible = field.visibleCount;
      const minor = !isBossKind(c, foe.kind) && behavior !== 'elite';
      const size = minor ? foeSize(foe.id, dense) : 1;
      const tone = minor ? foeTone(foe.id, gate) + recoil * .58 : undefined;
      const body = field.place(foe.id, foe.x, height, foe.z, pitch, foe.facing, roll, size, size * scale, tone);
      if (!body) { instancedEnemies++; continue; }
      owners.set(foe.id, field);
      if (isBossKind(c, foe.kind)) poseBoss(body, foe, behavior, run.tick, time);
      actorEnemies += field.visibleCount - previousVisible;
    }
    for (const [id, death] of falling) {
      if (time >= death.until) { falling.delete(id); continue; }
      death.field.place(id, death.x, -.34 * (1 - (death.until - time) / .47), death.z, 0, death.heading, 0);
    }
    for (const [kind, field] of fields) {
      field.finish((tier === 'high' && !dense) || (tier !== 'low' && isBossKind(c, kind)));
      enemyBatches += field.batches;
    }
    for (const [id, until] of hitUntil) if (time >= until) hitUntil.delete(id);
    for (const [id, until] of attackUntil) if (time >= until) attackUntil.delete(id);
  }
  return { event, draw, metrics() {
    return {visibleEnemies: instancedEnemies + actorEnemies, instancedEnemies, actorEnemies, enemyBatches};
  }};
}
