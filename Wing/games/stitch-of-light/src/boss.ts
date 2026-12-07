import { bossOf, bossMoveOf, content, enemyOf, type Level, type Point, type TileQuery } from './data.ts';
import { DT, moveBody } from './movement.ts';
import type { FrameEvent } from './rules.ts';
import type { Body, GameState } from './state.ts';

export interface Boss extends Body {
  id: string; phase: 1 | 2; phaseAge: number; flipTick: number;
  intent: 'windup' | 'active' | 'recover' | 'flip' | 'dead';
  moveId: string; moveIndex: number; strikeIndex: number; clock: number;
  hitPlayer: boolean; travelLeft: number;
  // Once a silk marker is lit, movement never drags it along behind the player.
  marks?: number[];
}
export interface WindShot extends Point {
  id: string; moveId: string; facing: number; remaining: number;
  leg?: 'out' | 'back'; touched?: boolean;
}
type Hurt = (s: GameState, damage: number, direction: number, events: FrameEvent[], source: string) => void;

function signal(events: FrameEvent[], type: FrameEvent['type'], b: Boss) {
  events.push({type, id:b.id, kind:b.moveId, x:b.x, y:b.y});
}

function dropPeg(s: GameState, b: Boss, position: Point, number: number) {
  const kind = bossOf(b.id).minionKind, def = enemyOf(kind);
  s.foes.push({id: b.id + '/peg-' + number, kind, ...position, homeX: position.x,
    hp:def.hp, maxHp:def.hp, facing: Math.sign(s.player.x - position.x) || -1, grounded:true,
    vx:0, vy:0, push:0, intent:'patrol', clock:0, hitPlayer:false, guardBroken:0});
}

function warn(s: GameState, b: Boss, events: FrameEvent[]) {
  const sequence = bossOf(b.id).phases[b.phase - 1].moves;
  b.moveId = sequence[b.moveIndex];
  b.clock = bossMoveOf(b.moveId).windup;
  b.intent = 'windup';
  b.facing = Math.sign(s.player.x - b.x) || b.facing;
  b.strikeIndex = 0;
  b.hitPlayer = false;
  const spec = bossMoveOf(b.moveId);
  delete b.marks;
  if (spec.kind === 'drop' || spec.kind === 'register') {
    const level = content.levels.find(row => row.id === s.levelId)!;
    const left = level.arena!.entryX + spec.reach, right = level.goal.x - spec.reach;
    const center = Math.max(left, Math.min(right, s.player.x));
    b.marks = [center];
    if (spec.kind === 'register') {
      let offset = b.facing * spec.distance;
      if (center + offset < left || center + offset > right) offset = -offset;
      b.marks.push(Math.max(left, Math.min(right, center + offset)));
    }
  }
  if (spec.kind === 'pins' || spec.kind === 'close') {
    const level = content.levels.find(row => row.id === s.levelId)!;
    const padding = spec.reach + (spec.kind === 'pins' ? spec.distance : 0);
    const center = Math.max(level.arena!.entryX + padding, Math.min(level.goal.x - padding, s.player.x));
    b.marks = spec.kind === 'pins' ? [center - spec.distance, center, center + spec.distance] : [center];
  }
  signal(events, 'bossWarning', b);
}

export function enterArena(s: GameState, level: Level, events: FrameEvent[]) {
  const arena = level.arena;
  if (!arena || s.boss || s.player.x < arena.entryX) return;
  const def = bossOf(arena.bossId);
  const b: Boss = {id:def.id, ...arena.spawn, vx:0, vy:0, push:0, facing:-1, grounded:true,
    hp:def.hp, maxHp:def.hp, phase:1, phaseAge:0, flipTick:-1, intent:'windup', moveId:'',
    moveIndex:0, strikeIndex:0, clock:0, hitPlayer:false, travelLeft:0};
  s.boss = b;
  dropPeg(s, b, arena.firstPeg, 1);
  signal(events, 'bossEntry', b);
  warn(s, b, events);
}

// Melee and every individual trio pulse enter through the same half-health latch.
export function damageBoss(s: GameState, damage: number, impulse: number, events: FrameEvent[]): number {
  const b = s.boss;
  if (!b || b.hp <= 0 || b.intent === 'flip' || damage <= 0) return 0;
  const def = bossOf(b.id), threshold = Math.ceil(def.hp * def.threshold);
  const amount = Math.min(damage, b.phase === 1 ? b.hp - threshold : b.hp);
  b.hp -= amount;
  b.push = impulse * def.pushScale;
  if (b.phase === 1 && b.hp === threshold) {
    b.phase = 2;
    b.phaseAge = 0;
    b.flipTick = s.ticks;
    b.intent = 'flip';
    b.clock = def.flipTime;
    b.moveIndex = b.strikeIndex = 0;
    b.moveId = '';
    delete b.marks;
    b.hitPlayer = false;
    b.vx = b.travelLeft = 0;
    s.projectiles = [];
    s.windShots = [];
    const arena = content.levels.find(level => level.id === s.levelId)!.arena!;
    const side = Math.sign(s.player.x - b.x) || b.facing;
    dropPeg(s, b, {x:b.x + side * Math.abs(arena.secondPegOffset), y:b.y}, 2);
    signal(events, 'bossFlip', b);
  } else if (!b.hp) {
    delete b.marks;
    b.intent = 'dead';
    b.clock = b.vx = b.travelLeft = 0;
    s.windShots = [];
    signal(events, 'bossDeath', b);
  }
  return amount;
}

function recover(b: Boss) {
  b.intent = 'recover';
  b.clock = bossOf(b.id).phases[b.phase - 1].recovery;
}

function advanceWind(s: GameState, level: Level, tile: TileQuery, events: FrameEvent[], hurt: Hurt) {
  const p = s.player, m = content.rules.motion;
  s.windShots = s.windShots.filter(shot => {
    const spec = bossMoveOf(shot.moveId), travel = Math.min(shot.remaining, spec.speed * DT);
    const end = shot.x + shot.facing * travel;
    if (tile(Math.floor((end + shot.facing * spec.reach) / level.tileSize), Math.floor((shot.y - 1) / level.tileSize)) === '#') return false;
    const overlapsX = p.x + m.width/2 >= Math.min(end,shot.x)-spec.reach && p.x-m.width/2 <= Math.max(end,shot.x)+spec.reach;
    shot.x = end;
    shot.remaining -= travel;
    if (!shot.touched && overlapsX && p.y > shot.y - spec.height && p.y-m.height < shot.y) {
      hurt(s, spec.damage, shot.facing, events, shot.moveId);
      if (spec.kind !== 'ribbon') return false;
      shot.touched = true;
    }
    if (spec.kind === 'ribbon' && shot.leg === 'out' && shot.remaining <= 1e-8) {
      shot.leg = 'back';
      shot.facing = -shot.facing;
      shot.remaining = spec.distance;
      shot.touched = false;
      return true;
    }
    return shot.remaining > 1e-8;
  });
}

export function advanceBoss(s: GameState, level: Level, tile: TileQuery, events: FrameEvent[], hurt: Hurt) {
  const b = s.boss;
  if (!b || b.flipTick === s.ticks) return;
  b.phaseAge += DT;
  if (b.intent === 'dead') return;
  const previousClock = b.clock;
  b.clock = Math.max(0, b.clock - DT);
  b.vx = 0;
  const def = bossOf(b.id);
  if (b.intent === 'flip') {
    if (b.clock <= 1e-8) warn(s, b, events);
  } else if (b.intent === 'recover') {
    if (b.clock <= 1e-8) {
      b.moveIndex = (b.moveIndex + 1) % def.phases[b.phase-1].moves.length;
      warn(s, b, events);
    }
  } else {
    const spec = bossMoveOf(b.moveId);
    if (spec.kind === 'register' && b.intent === 'windup' && b.strikeIndex === 0
      && previousClock > spec.windup - spec.gap && b.clock <= spec.windup - spec.gap) {
      events.push({type:'bossWarning', id:b.id, kind:spec.id, x:b.marks![1], y:b.y});
    }
    if (b.intent === 'windup' && b.clock <= 1e-8) {
      b.intent = 'active';
      b.clock = spec.active;
      b.hitPlayer = false;
      b.travelLeft = spec.kind === 'roll' || spec.kind === 'measure' ? spec.distance : 0;
      if (spec.kind === 'wind') s.windShots.push({id:b.id+'/'+s.ticks, moveId:b.moveId,
        x:b.x, y:b.y, facing:b.facing, remaining:spec.distance});
      if (spec.kind === 'ribbon') s.windShots.push({id:b.id+'/'+s.ticks, moveId:b.moveId,
        x:b.x, y:b.y, facing:b.facing, remaining:spec.distance, leg:'out', touched:false});
      events.push({type:'bossStrike',id:b.id,kind:spec.id,x:b.marks?.[b.strikeIndex] ?? b.x,y:b.y});
    }
    if (b.intent === 'active') {
      if (spec.kind === 'roll' || spec.kind === 'measure') {
        const distance = Math.min(b.travelLeft,spec.speed*DT);
        b.vx = b.facing * distance / DT;
        b.travelLeft -= distance;
      }
      const dx = (s.player.x-b.x)*b.facing, half = content.rules.motion.width/2;
      const mark = b.marks?.[b.strikeIndex];
      let near = mark !== undefined ? Math.abs(s.player.x-mark) <= spec.reach+half
        : spec.kind === 'double' || spec.kind === 'roll' || spec.kind === 'measure' ? Math.abs(dx) <= spec.reach+half
        : dx >= -half && dx <= spec.reach+half;
      let strikeY = b.y;
      if (spec.kind === 'pins') near = b.marks!.some(x => Math.abs(s.player.x-x) <= spec.reach+half);
      if (spec.kind === 'close') near = Math.abs(s.player.x-mark!) + half > spec.reach;
      if (spec.kind === 'weft') {
        // Test the full strip traversed since the previous tick, on only this line's height.
        const tip = spec.distance * (1 - b.clock/spec.active);
        near = dx >= tip - spec.distance * DT/spec.active - half - spec.reach && dx <= tip + half + spec.reach;
        strikeY -= b.strikeIndex === 1 ? spec.highLine! : 0;
      }
      if (!b.hitPlayer && spec.kind !== 'wind' && spec.kind !== 'ribbon' && near && s.player.y > strikeY-spec.height && s.player.y-content.rules.motion.height < strikeY) {
        b.hitPlayer = true;
        hurt(s,spec.damage,Math.sign(s.player.x-b.x)||b.facing,events,spec.id);
      }
      if (b.clock <= 1e-8 && b.travelLeft <= 1e-8) {
        if ((spec.kind === 'double' || spec.kind === 'register' || spec.kind === 'weft') && b.strikeIndex === 0) {
          b.intent = 'windup';
          b.strikeIndex = 1;
          // Active contact lasts ceil(active / DT) steps. The second downbeat
          // starts exactly gap seconds after the first, including those steps.
          b.clock = spec.gap - Math.ceil(spec.active/DT)*DT;
          if (spec.kind === 'double' || spec.kind === 'weft') signal(events,'bossWarning',b);
        } else recover(b);
      }
    }
  }
  moveBody(b, def.width, def.height, level, tile);
  b.x = Math.max(level.arena!.entryX+def.width/2, Math.min(level.goal.x-def.width/2,b.x));
  if (s.windShots.length) advanceWind(s, level, tile, events, hurt);
}

export function validBossSnapshot(s: GameState, level: Level): boolean {
  const b = s.boss;
  if (!Array.isArray(s.windShots)) return false;
  if (b === null) return !s.windShots.length && !(level.arena && s.outcome === 'won');
  if (!b || level.arena?.bossId !== b.id || ![1,2].includes(b.phase)) return false;
  const def = bossOf(b.id), threshold = Math.ceil(def.hp * def.threshold);
  if (![b.hp,b.x,b.y,b.push,b.vx,b.vy,b.clock,b.phaseAge,b.travelLeft].every(Number.isFinite)
    || b.clock < 0 || b.phaseAge < 0 || b.travelLeft < 0 || b.maxHp !== def.hp || ![-1,1].includes(b.facing)
    || !Number.isInteger(b.hp) || b.hp < 0 || b.hp > def.hp || !Number.isInteger(b.flipTick)
    || b.flipTick > s.ticks || ![0,1].includes(b.strikeIndex) || typeof b.hitPlayer !== 'boolean'
    || !['flip','dead','windup','active','recover'].includes(b.intent)
    || (b.phase === 1 ? b.hp <= threshold || b.flipTick !== -1 : b.hp > threshold || b.flipTick < 0)
    || (b.hp === 0) !== (b.intent === 'dead') || (b.hp > 0 && s.outcome === 'won')) return false;
  if (b.intent === 'flip') {
    if (b.phase !== 2 || b.hp !== threshold || b.moveId !== '' || b.clock > def.flipTime) return false;
  } else if (b.moveId !== def.phases[b.phase-1].moves[b.moveIndex] || !bossMoveOf(b.moveId)) return false;
  for (let index = 1; index <= 2; index++) {
    const pegs = s.foes.filter(f => f.id === b.id+'/peg-'+index && f.kind === def.minionKind);
    if (pegs.length !== (index <= b.phase ? 1 : 0)) return false;
  }
  const move = bossMoveOf(b.moveId);
  if (move && ['drop','register','pins','close'].includes(move.kind) && b.intent !== 'dead') {
    const count = move.kind === 'pins' ? 3 : move.kind === 'register' ? 2 : 1;
    if (!Array.isArray(b.marks) || b.marks.length !== count
      || !b.marks.every(x => Number.isFinite(x) && x >= level.arena!.entryX && x <= level.goal.x)) return false;
  } else if (b.marks !== undefined) return false;
  return s.windShots.every(shot => {
    const spec = shot && bossMoveOf(shot.moveId);
    if (!spec || !def.phases[1].moves.includes(spec.id) || typeof shot.id !== 'string'
      || b.phase !== 2 || b.intent === 'flip' || b.intent === 'dead' || ![-1,1].includes(shot.facing)
      || ![shot.x,shot.y,shot.remaining].every(Number.isFinite) || shot.remaining <= 0
      || shot.remaining > spec.distance) return false;
    return spec.kind === 'wind' || (spec.kind === 'ribbon' && ['out','back'].includes(shot.leg!)
      && typeof shot.touched === 'boolean');
  });
}
