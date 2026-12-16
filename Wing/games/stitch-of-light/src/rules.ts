import { bossOf, content, enemyOf, gridQuery, strikeOf, ultimateOf, type Level, type Point, type StrikeKind, type TileQuery } from './data.ts';
import { talentStats } from './talents.ts';
import { advanceBoss, damageBoss, enterArena } from './boss.ts';
import { advanceUltimate, startUltimate } from './ultimate.ts';
import { DT, floorAhead, moveBody, movePlayer } from './movement.ts';
import { pressAt } from './press.ts';
import { inVent, ventAt } from './wind.ts';
import { recordVictory } from './ratings.ts';
import { currentLevel, type Foe, type GameState } from './state.ts';
import { advanceProjectiles, foldTactics, meetsShield, mothTactics, seedTactics, tasselTactics } from './opponents.ts';
export { DT } from './movement.ts';

export interface Input {
  move: number;
  jump?: boolean;
  down?: boolean;
  light?: boolean;
  heavy?: boolean;
  dodge?: boolean;
  ultimate?: boolean;
}

export interface FrameEvent extends Point {
  type: 'jump' | 'land' | 'attack' | 'miss' | 'hit' | 'hurt' | 'death' | 'foeAttack' | 'wick' | 'anchor' | 'win' | 'lose'
    | 'warning' | 'shot' | 'shotBreak' | 'block' | 'guardBreak' | 'dodge' | 'taut' | 'unhook' | 'ride' | 'secret' | 'detonate'
    | 'ultimate' | 'trioHit' | 'trioShred' | 'bossEntry' | 'bossFlip' | 'bossWarning' | 'bossStrike' | 'bossDeath';
  id?: string;
  kind?: string;
  amount?: number;
  combo?: number;
}
type Events = FrameEvent[];

function event(log: Events, type: FrameEvent['type'], at: Point, extra: Partial<FrameEvent> = {}) {
  log.push({ type, x: at.x, y: at.y, ...extra });
}

export function hurt(s: GameState, damage: number, direction: number, events: Events = [], source = 'enemy') {
  const p = s.player, combat = content.rules.combat;
  const guarded = p.dodgeCooldown > talentStats(s.heroId, s.runStars).dodgeCooldown - content.rules.dodge.dodgeGuard;
  const trioGuard = s.ultimate && s.ultimate.age < ultimateOf(s.ultimate.id).guardEnd;
  if (s.outcome !== 'playing' || ((p.invulnerable > 0 || guarded || trioGuard) && source !== 'fall'))
    return;
  const actual = Math.min(p.hp, damage);
  p.hp -= actual;
  s.damageTaken += actual;
  p.invulnerable = combat.invulnerable;
  delete p.liftTick;
  p.attack = null;
  s.comboStep = 0;
  s.comboTime = 0;
  s.lastStrike = null;
  p.push = direction * combat.hurtPush;
  event(events, 'hurt', p, { id: 'player', kind: source, amount: actual });
  if (p.hp === 0) {
    s.outcome = 'lost';
    event(events, 'lose', p);
  }
}

function collect(s: GameState, level: Level, events: Events) {
  const secret = content.secrets.find(route => route.levelId === level.id);
  if (secret && !s.secretRouteId) {
    const entry = secret.entry, p = s.player;
    if (p.x >= entry.x && p.x <= entry.x + entry.width && p.y >= entry.y && p.y <= entry.y + entry.height) {
      s.secretRouteId = secret.id;
      if (!s.discoveredIds.includes(secret.id)) s.discoveredIds.push(secret.id);
      event(events, 'secret', p, {id: secret.id});
    }
  }
  for (const w of level.wicks) {
    if (w.id === secret?.wickId && s.secretRouteId !== secret.id) continue;
    if (s.pickedIds.includes(w.id))
      continue;
    if (Math.hypot(s.player.x - w.x, s.player.y - content.rules.motion.height / 2 - w.y) > content.wick.radius)
      continue;
    s.pickedIds.push(w.id);
    const gained = Math.min(content.rules.combat.maxEnergy - s.player.energy, content.wick.energy);
    s.player.energy += gained;
    event(events, 'wick', w, { id: w.id, amount: gained });
  }
}

function advancePress(s: GameState, level: Level, events: Events) {
  const {width, height} = content.rules.motion, p = s.player;
  for (const press of level.presses ?? []) {
    const plate = pressAt(press, s.elapsed);
    if (plate.phase !== 'drop' && plate.phase !== 'hold') continue;
    if (Math.abs(p.x - press.x) >= (plate.width + width) / 2) continue;
    if (p.y <= plate.bottom - plate.height || p.y - height >= plate.bottom) continue;
    hurt(s, content.hazards[press.kind].damage, Math.sign(p.x - press.x) || -p.facing, events, press.kind);
  }
}

function advanceVentTeeth(s: GameState, level: Level, events: Events) {
  for (const vent of level.vents ?? []) {
    const {phase, cycle} = ventAt(vent, s.elapsed);
    if (phase !== 'blow' || s.ventHitCycles[vent.id] === cycle || !inVent(vent, s.player, true)) continue;
    const before = s.player.hp;
    hurt(s, content.hazards[vent.kind].damage, 0, events, vent.kind);
    if (s.player.hp < before) s.ventHitCycles[vent.id] = cycle;
  }
}

function advanceAttack(s: GameState, events: Events) {
  const p = s.player, swing = p.attack;
  if (!swing)
    return;
  const spec = strikeOf(swing.kind), combat = content.rules.combat;
  swing.age += DT;
  if (swing.age >= spec.windup && swing.age < spec.windup + spec.active) {
    const stats = talentStats(s.heroId, s.runStars);
    const targets = s.boss && s.boss.intent !== 'flip' ? [...s.foes, s.boss] : s.foes;
    for (const foe of targets) {
      if (foe.hp === 0 || swing.victims.includes(foe.id))
        continue;
      const def = 'kind' in foe ? enemyOf(foe.kind) : bossOf(foe.id), dist = (foe.x - p.x) * swing.facing;
      const overlaps = foe.y > p.y - (content.rules.motion.height + spec.height) / 2 && foe.y - def.height < p.y + (spec.height - content.rules.motion.height) / 2;
      if (dist < -def.width / 2 || dist > spec.reach + def.width / 2 || !overlaps)
        continue;
      swing.victims.push(foe.id);
      if ('kind' in foe && meetsShield(foe, p.x, swing.kind, events))
        continue;
      if (swing.combo === 0) {
        swing.combo = s.comboTime > 0 && s.lastStrike !== swing.kind && s.comboStep < combat.comboLimit ? s.comboStep + 1 : 1;
        s.comboStep = swing.combo;
        s.lastStrike = swing.kind;
        s.comboTime = combat.comboWindow;
        const gain = swing.kind === 'heavy' ? stats.heavyEnergy : spec.energy;
        p.energy = Math.min(combat.maxEnergy, p.energy + gain);
      }
      const damage = Math.max(1, Math.round(stats[swing.kind] * (swing.combo === combat.comboLimit ? combat.finisherScale : 1)));
      const push = swing.facing * (swing.combo === combat.comboLimit ? combat.finisherPush : spec.push);
      if (!('kind' in foe)) {
        const actual = damageBoss(s, damage, push, events);
        if (actual) event(events,'hit',foe,{id:foe.id,kind:swing.kind,amount:actual,combo:swing.combo});
        continue;
      }
      const actual = Math.min(foe.hp, damage);
      foe.hp -= actual;
      foe.push = push;
      event(events, 'hit', foe, { id: foe.id, kind: swing.kind, amount: actual, combo: swing.combo });
      if (foe.hp === 0) {
        foe.intent = 'dead';
        event(events, 'death', foe, { id: foe.id, kind: foe.kind });
      }
      else if (foe.intent === 'windup' || foe.intent === 'aim') {
        foe.intent = 'recover';
        foe.clock = combat.knockTime;
      }
    }
  }
  if (swing.age >= spec.windup + spec.active + spec.recovery) {
    if (!swing.victims.length)
      event(events, 'miss', p, { kind: swing.kind });
    p.attack = null;
  }
}

function advanceFoe(s: GameState, f: Foe, level: Level, tile: TileQuery, events: Events) {
  if (f.hp <= 0)
    return;
  const d = enemyOf(f.kind), target = s.player, dx = target.x - f.x;
  const facing = Math.sign(dx) || f.facing, dy = Math.abs(f.y - target.y);
  const phase = f.intent;
  f.clock = Math.max(0, f.clock - DT);
  f.vx = 0;
  if (d.behavior === 'fly') {
    mothTactics(s, f, d, level, tile, events, hurt);
    return;
  }
  if (d.behavior === 'burst') {
    tasselTactics(s, f, d, level, tile, events, hurt);
    if (f.hp === 0) return;
  }
  else if (d.behavior === 'ranged') {
    seedTactics(s, f, d, level, tile, events);
  }
  else if (d.behavior === 'shield') {
    foldTactics(s, f, d, level, tile, events);
  }
  else if (phase === 'windup') {
    if (f.clock <= 0) {
      f.intent = 'strike';
      f.clock = content.rules.combat.enemyActive;
      f.hitPlayer = false;
      event(events, 'foeAttack', f, { id: f.id, kind: f.kind });
    }
  }
  else if (phase === 'strike') {
    if (f.clock <= 0) {
      f.intent = 'recover';
      f.clock = d.recovery;
    }
  }
  else if (phase === 'recover') {
    if (f.clock <= 0)
      f.intent = d.behavior === 'patrol' ? 'patrol' : 'chase';
  }
  else if (Math.abs(dx) <= d.range && dy < content.rules.combat.contactHeight) {
    f.intent = 'windup';
    f.facing = facing;
    f.clock = d.windup;
  }
  else if (d.behavior === 'patrol') {
    f.intent = 'patrol';
    if (f.x <= f.homeX - d.patrol)
      f.facing = 1;
    if (f.x >= f.homeX + d.patrol)
      f.facing = -1;
    if (f.grounded && !floorAhead(f, f.facing, d.width, level, tile))
      f.facing = -f.facing;
    f.vx = f.facing * d.speed;
  }
  else {
    const tracking = Math.abs(dx) <= d.alert || (phase === 'chase' && Math.abs(dx) <= d.leash);
    f.intent = tracking ? 'chase' : 'return';
    const dest = tracking ? target.x : f.homeX;
    if (Math.abs(dest - f.x) > 2) {
      f.facing = Math.sign(dest - f.x);
      f.vx = f.facing * d.speed;
    }
  }
  if (f.intent === 'strike' && d.lunge > 0)
    f.vx = f.facing * d.lunge / content.rules.combat.enemyActive;
  moveBody(f, d.width, d.height, level, tile);
  if (f.vy === 0 && f.vx === 0 && f.intent === 'patrol')
    f.facing = -f.facing;
  if (f.intent === 'strike' && !f.hitPlayer) {
    const ahead = (target.x - f.x) * f.facing;
    if (ahead >= -d.width / 2 && ahead <= d.reach && Math.abs(target.y - f.y) < content.rules.combat.contactHeight) {
      f.hitPlayer = true;
      hurt(s, d.damage, f.facing, events, f.id);
    }
  }
  if (f.y > level.map.length * level.tileSize + d.height) {
    f.hp = 0;
    f.intent = 'dead';
    event(events, 'death', f, { id: f.id, kind: f.kind });
  }
}

export function step(s: GameState, input: Input, query?: TileQuery): FrameEvent[] {
  const events: Events = [];
  if (s.outcome !== 'playing' || !s.levelId)
    return events;
  const level = currentLevel(s), tile = query ?? gridQuery(level), m = content.rules.motion, p = s.player, size = level.tileSize;
  s.ticks++;
  s.elapsed = s.ticks * DT;
  p.invulnerable = Math.max(0, p.invulnerable - DT);
  p.dropTime = Math.max(0, p.dropTime - DT);
  s.comboTime = Math.max(0, s.comboTime - DT);
  if (!s.comboTime) {
    s.comboStep = 0;
    s.lastStrike = null;
  }
  if (input.ultimate && !s.ultimateHeld) startUltimate(s, input.move, events);
  s.ultimateHeld = !!input.ultimate;
  if (s.ultimate) {
    p.jumpHeld = !!input.jump;
    p.dodgeHeld = !!input.dodge;
    p.dodgeCooldown = Math.max(0, p.dodgeCooldown - DT);
  } else movePlayer(s, level, tile, input, events);
  if (!s.ultimate && !p.attack && (input.light || input.heavy)) {
    const kind: StrikeKind = input.heavy ? 'heavy' : 'light';
    p.attack = { kind, age: 0, facing: p.facing, victims: [], combo: 0 };
    event(events, 'attack', p, { id: 'player', kind });
  }
  const footRow = Math.floor((p.y + .01) / size);
  if (p.grounded && [-1, 1].every(dir => tile(Math.floor((p.x + dir * content.rules.stage.safeInset) / size), footRow) === '#'))
    p.safe = { x: p.x, y: p.y };
  if (p.y > level.map.length * size + m.height) {
    hurt(s, content.rules.combat.fallDamage, 0, events, 'fall');
    Object.assign(p, p.safe, { vx: 0, vy: 0, push: 0, grounded: true });
    if (p.hp === 0)
      return events;
  }
  s.farthestColumn = Math.max(s.farthestColumn, Math.floor(p.x / size));
  enterArena(s, level, events);
  advanceAttack(s, events);
  advanceUltimate(s, events);
  for (const f of s.foes) {
    advanceFoe(s, f, level, tile, events);
    if (s.player.hp === 0)
      return events;
  }
  advanceProjectiles(s, level, tile, events, hurt);
  if (s.player.hp > 0) advanceBoss(s, level, tile, events, hurt);
  if (s.player.hp === 0)
    return events;
  advancePress(s, level, events);
  advanceVentTeeth(s, level, events);
  if (!p.hp) return events;
  collect(s, level, events);
  if (s.savedAnchorId === level.id + '/start' && p.x >= level.anchor.x) {
    s.savedAnchorId = level.id + '/anchor';
    event(events, 'anchor', level.anchor, { id: s.savedAnchorId });
  }
  if ((!level.arena || s.boss?.intent === 'dead') && !s.ultimate && Math.abs(p.x - level.goal.x) <= content.rules.stage.goalRadius && Math.abs(p.y - level.goal.y) <= m.height) {
    if (!s.clearedIds.includes(level.id))
      s.clearedIds.push(level.id);
    s.outcome = 'won';
    recordVictory(s, level);
    event(events, 'win', p, { amount: s.lastRating.stars });
  }
  return events;
}
