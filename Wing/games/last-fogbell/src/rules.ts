import { FIXED_STEP } from './sim/time-step.ts';
import {bellSeconds,boardSeconds,atFareDesk,authorize,currentFerry,validateFare,canGrabCable,cableSpeed,type Ferry} from './sim/ferries.ts';
import {cargoWeight} from './sim/cargo.ts';
import {equipment,selectFieldKit} from './sim/workbench.ts';
import { content, enemyKind,useDistrictKit } from './data.ts';
import { createState, type GameState, type Input, type SimEvent, type Spot } from './state.ts';
import { angleDiff, angleTo, distance, slide, shotRay, visible } from './sim/geometry.ts';
import { guardStep, hear } from './sim/guards.ts';
import {approachingClasp,equipPendulum,releaseClasp,weightSource} from './sim/pendulum.ts';
import { interrupt, makeCrate, packing } from './sim/packing.ts';
import { settle } from './sim/settlement.ts';
export type { Input, SimEvent };
export { FIXED_STEP };
export function startRun(s: GameState, seed = 1) {
  if(s.active)return;
  if(!selectFieldKit(s,s.selectedDistrictId,s.selectedWeaponId))return;
  const fieldGear=equipment(s.installedUpgradeIds);
  useDistrictKit(s.selectedDistrictId,s.selectedWeaponId);
  const loadout=s.loadout.map(item=>({...item}));
  for(const item of loadout)s.warehouse[item.kind]--;
  const previous = {
    firstPickupComplete:s.firstPickupComplete,
    stockItems:s.stockItems.filter(it=>!loadout.some(item=>item.id===it.id)),
    lastNewGrams:s.lastNewGrams,lastNewCount:s.lastNewCount,
    installedUpgradeIds: s.installedUpgradeIds,
    unlockedDistrictIds: s.unlockedDistrictIds,
    districtWins: s.districtWins,
    heartInstalled: s.heartInstalled,
    totalRecoveredGrams:s.totalRecoveredGrams,
    warehouse: s.warehouse,
    record: s.record,
    lastManifest: s.lastManifest,
    lastReceipt:s.lastReceipt,
    lastRecoveredGrams: s.lastRecoveredGrams,
    runId: s.runId + 1
  };
  Object.assign(s, createState(), previous, {
    selectedDistrictId:content.map.id,selectedWeaponId:content.weapon.id,weaponId:content.weapon.id,fieldGear,
    currentDistrictId: content.map.id,
    seed,
    active: true,
    bag:loadout,carriedGrams:cargoWeight(loadout),
    remainingSeconds: content.map.seconds,
    magazineRounds: content.weapon.clip,
    reserveRounds: content.salvager.supply
  });
  Object.assign(s.player, content.map.spawn, { hp: content.salvager.hp });
  s.crates = content.map.crates.map(c => makeCrate(s, c.id, c.kind, c, c.guaranteed));
  s.guards = spawnGuards(seed);
  equipPendulum(s);
}
function spawnGuards(seed:number) {
  return content.map.patrols.map((p, i) => {
    const phase = (Math.imul(seed, (i + 1) * 17) >>> 0) % p.route.length;
    const start = p.route[phase], next = (phase + 1) % p.route.length;
    return {
      ...start,
      id: p.id,
      kind: p.kind,
      hp: enemyKind(p.kind).hp,
      mode: 'patrol',
      angle: angleTo(start, p.route[next]),
      windup: 0,
      cooldown: 0,
      lastCall: -content.streetRules.callInterval,
      lastSeen: -9,
      awareness: 0,
      memory: { ...start },
      route: p.route.map(n => ({ ...n })),
      waypoint: next,
      searchTime: 0
    };
  });
}
export function restoreSave(s: GameState, value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  // 仅接受本作完整快照。拒绝缺字段的档案，避免续玩时悄悄重掷货柜或巡逻队。
  const shape = createState();
  const saved = value as GameState;
  for (const key of Object.keys(shape) as (keyof GameState)[]) {
    const sample = shape[key], field = saved[key];
    // Version-one saves made before the winch have no line attached.
    if (key==='cableExitId' && !Object.hasOwn(saved,key))continue;
    if (!Object.hasOwn(saved, key)) return false;
    if (sample === null) {
      if (field !== null && (typeof field !== 'object' || Array.isArray(field))) return false;
    } else if (Array.isArray(sample)) {
      if (!Array.isArray(field)) return false;
    } else if (field === null || typeof field !== typeof sample ||
      (typeof sample === 'number' && !Number.isFinite(field)) || Array.isArray(field)) return false;
  }
  if (!Number.isFinite(saved.player.x) || !Number.isFinite(saved.player.z) ||
      !content.maps.some(map => map.id === saved.currentDistrictId) ||
      !content.weapons.some(gun => gun.id === saved.weaponId)) return false;
  Object.assign(s, {cableExitId:''}, structuredClone(saved));
  useDistrictKit(s.currentDistrictId, s.weaponId);
  return true;
}
function move(s: GameState, input: Input, dt: number, events: SimEvent[], exit?:Ferry) {
  const p = content.salvager, player = s.player;
  let dx = input.moveX ?? 0, dz = input.moveZ ?? 0;
  const len = Math.hypot(dx, dz);
  if (len > 1) {
    dx /= len;
    dz /= len;
  }
  const aimX = input.aimX ?? 0, aimZ = input.aimZ ?? 0;
  if (Math.hypot(aimX, aimZ) > .01)
    player.angle = Math.atan2(aimX, aimZ);
  else if (len > .01)
    player.angle = Math.atan2(dx, dz);
  if (input.crouch){
    s.crouched = !s.crouched;
    events.push({type:'stance',kind:s.crouched?'low':'up',...player});
  }
  s.rollCooldown = Math.max(0, s.rollCooldown - dt);
  if (input.roll && s.rollCooldown <= 0) {
    s.rollAge = 0;
    s.rollCooldown = p.rollCooldown;
    s.rollDir = len > .01 ? { x: dx / Math.min(1, len), z: dz / Math.min(1, len) } : { x: Math.sin(player.angle), z: Math.cos(player.angle) };
    s.reloadLeft = 0;
    interrupt(s);
    events.push({ type: 'roll', ...player });
    hear(s, player, p.rollNoise);
  }
  s.stance = s.rollAge < p.rollSeconds ? 'roll' : s.crouched ? 'crouch' : 'walk';
  if(s.stance!=='crouch')s.quietKeeperId='';
  const x = player.x, z = player.z;
  const towing=exit && (s.cableExitId===exit.id || input.cableExitId===exit.id) && canGrabCable(s,exit);
  if (!towing)s.cableExitId='';
  if (towing) {
    if (s.cableExitId!==exit.id) {
      s.cableExitId=exit.id;
      interrupt(s);
      events.push({type:'cable',id:exit.id,x,z});
    }
    s.vx=s.vz=0;
    const span=distance(player,exit),ratio=Math.min(1,cableSpeed(s)*dt/span);
    slide(player,(exit.x-x)*ratio,(exit.z-z)*ratio,p.radius);
    if(distance(player,exit)>=span-.0001)s.cableExitId='';
  }
  else if (s.stance === 'roll') {
    const t = Math.min(dt, p.rollSeconds - s.rollAge);
    slide(player, s.rollDir.x * p.roll / p.rollSeconds * t, s.rollDir.z * p.roll / p.rollSeconds * t);
    s.rollAge += dt;
    s.vx = 0;
    s.vz = 0;
  }
  else {
    const speed = s.crouched ? p.crouch : p.walk;
    const dvx = dx * speed - s.vx, dvz = dz * speed - s.vz, d = Math.hypot(dvx, dvz), gain = d ? Math.min(1, (len ? p.accel : p.brake) * dt / d) : 0;
    s.vx += dvx * gain;
    s.vz += dvz * gain;
    slide(player, s.vx * dt, s.vz * dt, p.radius);
  }
  const traveled = Math.hypot(player.x - x, player.z - z);
  if(s.stance!=='roll')s.stepDistance += traveled;
  if (s.stepDistance >= p.stepMeters) {
    s.stepDistance %= p.stepMeters;
    events.push({ type: s.crouched ? 'softstep' : 'step', ...player });
    hear(s, player, s.crouched ? p.crouchNoise : p.stepNoise);
  }
  return traveled > .001;
}
function fight(s: GameState, input: Input, dt: number, events: SimEvent[]) {
  const p = s.player, gun = content.weapon;
  s.litThreatId = '';
  let bestAngle = Infinity;
  for (const g of s.guards) {
    const diff = Math.abs(angleDiff(angleTo(p, g), p.angle));
    if (g.hp > 0 && diff <= content.salvager.lightAngle * Math.PI / 360 && diff < bestAngle && distance(p, g) <= content.salvager.lightRange && visible(p, g)) {
      s.litThreatId = g.id;
      bestAngle = diff;
    }
  }
  s.fireCooldown = Math.max(0, s.fireCooldown - dt);
  if (input.toggleAuto){
    s.autoFire = !s.autoFire;
    events.push({type:'selector',...p});
  }
  if (s.stance === 'roll')
    return;
  if (s.reloadLeft > 0) {
    s.reloadLeft = Math.max(0, s.reloadLeft - dt);
    if (s.reloadLeft <= .000001) {
      s.reloadLeft = 0;
      const n = Math.min(gun.clip - s.magazineRounds, s.reserveRounds);
      s.reserveRounds -= n;
      s.magazineRounds += n;
      events.push({ type: 'reload', kind: 'ready', ...p });
    }
    return;
  }
  if ((input.reload || s.magazineRounds === 0) && s.magazineRounds < gun.clip && s.reserveRounds > 0) {
    s.reloadLeft = gun.reload;
    events.push({ type: 'reload', kind: 'start', ...p });
    return;
  }
  if (input.fire && !s.magazineRounds && !s.reserveRounds && s.fireCooldown <= 0) {
    s.fireCooldown = content.streetRules.drySeconds;
    events.push({ type: 'dry', ...p });
  }
  if (!(input.fire || (s.autoFire && bestAngle <= (content.streetRules.triggerDegrees * Math.PI / 180))) || s.fireCooldown > 0 || !s.magazineRounds)
    return;
  const {dx,dz,reach,victim}=shotRay(s);
  // 自动扳机以这一次弹道的首个命中体为准，随后沿用同一落点。
  if(!input.fire && (!victim || Math.abs(angleDiff(angleTo(p,victim),p.angle))>(content.streetRules.triggerDegrees * Math.PI / 180) || !visible(p,victim)))return;
  if(!input.fire && victim && (victim.id===s.quietKeeperId ||
    (approachingClasp(s,victim) && weightSource(s)?.carrierId===victim.id)))return;
  s.fireCooldown = gun.interval;
  s.magazineRounds--;
  s.shots++;
  events.push({ type: 'shot', ...p, kind: gun.id, reach });
  hear(s, p, gun.noise);
  const at = { x: p.x + dx * reach, z: p.z + dz * reach };
  if (victim) {
    s.hits++;
    victim.hp = Math.max(0, victim.hp - gun.damage);
    const push=enemyKind(victim.kind).knockback;
    slide(victim, dx * push, dz * push, .34);
    events.push({ type: 'hit', ...at, id: victim.id });
    if (victim.hp <= 0) {
      s.kills++;
      if(s.litThreatId===victim.id)s.litThreatId='';
      victim.mode = 'fallen';
      victim.windup = 0;
      const corpse=makeCrate(s, 'husk-' + victim.id, 'fallen', victim, enemyKind(victim.kind).salvage??[],enemyKind(victim.kind).salvageCount);
      if(enemyKind(victim.kind).rearCargo)releaseClasp(s,victim,corpse);
      s.crates.push(corpse);
      events.push({ type: 'fall', id: victim.id, x: victim.x, z: victim.z });
    }
  }
  else if (reach < gun.range)
    events.push({ type: 'wall', ...at });
}
function tick(s: GameState, input: Input, dt: number, events: SimEvent[]) {
  s.elapsed = Math.round((s.elapsed + dt) * 30e6) / 30e6;
  s.remainingSeconds = Math.max(0, Math.ceil(content.map.seconds - s.elapsed - 1e-5));
  const exit = currentFerry(s);
  if ((exit?.id ?? '') !== s.openExitId) {
    s.openExitId = exit?.id ?? '';
    s.authorizedExitId='';
    if (exit)
      events.push({ type: 'dock', id: exit.id, x: exit.x, z: exit.z });
  }
  const left = exit ? exit.end - s.elapsed : Infinity;
  s.rallyExitId = exit && left <= bellSeconds()+.00001 ? exit.id : '';
  if (s.rallyExitId) {
    const phase = left <= 2.00001 ? '2' : left <= 6.00001 ? '6' : '10', key = s.rallyExitId + phase;
    if (key !== s.lastBell) {
      s.lastBell = key;
      const source = content.map.walls.find(wall => wall.kind === 'tower') ?? exit!;
      events.push({
        type: 'bell',
        kind: phase,
        id: exit!.id,
        x: source.x,
        z: source.z
      });
    }
  }
  const startOfTick = events.length;
  const moved = move(s, input, dt, events, exit);
  fight(s, input, dt, events);
  if(exit && input.fareExitId===exit.id && atFareDesk(s,exit)){
    const ok=authorize(s,exit);
    events.push({type:ok?'fare':'denied',kind:ok?exit.fee:'fare',id:exit.id,...s.player});
  }
  packing(s, dt, input, moved, events);
  const expiredFare=validateFare(s);
  if(exit?.fee && s.authorizedExitId!==exit.id)s.cableExitId='';
  if(expiredFare)events.push({type:'fareMissing',id:expiredFare.id,...s.player});
  for(let i=startOfTick;i<events.length;i++)if(events[i].type==='search'){
    hear(s,s.player,content.streetRules.searchNoise);
    break;
  }
  guardStep(s, dt, events);
  if (s.player.hp <= 0 || s.elapsed >= content.map.seconds - 1e-5) {
    settle(s, 'lost', s.player.hp <= 0 ? 'health' : 'timeout');
    events.push({ type: 'loss', ...s.player });
  }
  else if (exit && left <= boardSeconds()+.00001 && distance(s.player, exit) <= exit.radius) {
    if(settle(s,'won','escaped',exit))events.push({ type:'win', ...s.player });
  }
  if(!s.active)s.cableExitId='';
}
/** 固定规则步。输入按下沿只处理一次；大步长仍逐步检查钟响、伤害和渡口。 */
export function step(s: GameState, input: Input = {}, dt = FIXED_STEP): SimEvent[] {
  const events: SimEvent[] = [];
  if (!s.active || !Number.isFinite(dt) || dt <= 0)
    return events;
  if(content.map.id!==s.currentDistrictId || content.weapon.id!==s.weaponId)useDistrictKit(s.currentDistrictId,s.weaponId);
  s.secondsFraction += dt;
  // 高频显示帧之间也要保留按下沿，防止一次轻点在固定步到来前消失。
  if (s.secondsFraction + 1e-10 < FIXED_STEP) {
    for (const key of ['fire', 'roll', 'crouch', 'interact', 'insure', 'reload', 'toggleAuto', 'use','drop'] as const)
      if (input[key])
        s.pendingInput[key] = true;
    if(input.fareExitId)s.pendingInput.fareExitId=input.fareExitId;
    if(input.cableExitId)s.pendingInput.cableExitId=input.cableExitId;
    if(input.arrange)s.pendingInput.arrange=input.arrange;
    if (input.itemId)
      s.pendingInput.itemId = input.itemId;
    return events;
  }
  const firstInput = { ...input, ...s.pendingInput };
  s.pendingInput = {};
  let first = true;
  while (s.active && s.secondsFraction + 1e-10 >= FIXED_STEP) {
    s.secondsFraction = Math.max(0, s.secondsFraction - FIXED_STEP);
    const held = first ? firstInput : {
      moveX: input.moveX,
      moveZ: input.moveZ,
      aimX: input.aimX,
      aimZ: input.aimZ,
      fire: input.fire
    };
    tick(s, held, FIXED_STEP, events);
    first = false;
  }
  return events;
}
