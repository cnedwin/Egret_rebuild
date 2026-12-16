import { content, enemyOf, heroOf, ultimateOf, type Point, type StrikeKind } from './data.ts';
import { validBossSnapshot, type Boss, type WindShot } from './boss.ts';
import { bestStarsTotal, type ResultRating } from './ratings.ts';
import { eave, maxLiftTicks } from './silk-lift.ts';
import { talentStats, unlockedTalentCount } from './talents.ts';

export interface Body extends Point {
  vx: number;
  vy: number;
  facing: number;
  grounded: boolean;
  hp: number;
  maxHp: number;
  push: number;
}

export interface Swing {
  kind: StrikeKind;
  age: number;
  facing: number;
  victims: string[];
  combo: number;
}

export interface Player extends Body {
  jumpsRemaining: number;
  coyote: number;
  jumpBuffer: number;
  jumpHeld: boolean;
  dodgeHeld: boolean;
  dodgeTime: number;
  liftTick?: number;
  dodgeCooldown: number;
  dodgeDirection: number;
  airDodgeUsed: boolean;
  takeoffY: number;
  energy: number;
  attack: Swing | null;
  invulnerable: number;
  dropTime: number;
  safe: Point;
}
export type Intent = 'patrol' | 'chase' | 'return' | 'windup' | 'strike' | 'recover' | 'dead'
  | 'aim' | 'retreat' | 'approach' | 'guard' | 'broken'
  | 'perch' | 'sight' | 'dive' | 'roost' | 'roll' | 'fuse';

export interface SeedShot extends Point {
  id: string;
  ownerId: string;
  facing: number;
  remaining: number;
}

export interface Foe extends Body {
  id: string;
  kind: string;
  homeX: number;
  intent: Intent;
  clock: number;
  hitPlayer: boolean;
  guardBroken: number;
  flight?: { homeY: number; from: Point; to: Point };
}

export interface GameState {
  bestStars: Record<string, number>;
  wickBook: Record<string, string[]>;
  attempt: number;
  runStars: number;
  lastRating: ResultRating | null;
  boss: Boss | null;
  windShots: WindShot[];
  ultimate: (Point & {id: string; age: number; facing: number; nextHit: number}) | null;
  lastUltimateId: string;
  ultimateHeld: boolean;
  ridingMechanismId: string;
  ventHitCycles: Record<string, number>;
  secretRouteId: string;
  discoveredIds: string[];
  heroId: string;
  levelId: string;
  revision: number;
  player: Player;
  foes: Foe[];
  projectiles: SeedShot[];
  elapsed: number;
  ticks: number;
  pickedIds: string[];
  clearedIds: string[];
  savedAnchorId: string;
  damageTaken: number;
  farthestColumn: number;
  comboStep: number;
  comboTime: number;
  lastStrike: StrikeKind | null;
  outcome: 'playing' | 'won' | 'lost';
}

function newPlayer(): Player {
  return { jumpsRemaining: 2, coyote: 0, jumpBuffer: 0, jumpHeld: false, dodgeHeld: false,
    dodgeTime: 0, dodgeCooldown: 0, dodgeDirection: 1, airDodgeUsed: false,
    x: 0, y: 0, vx: 0, vy: 0, push: 0, facing: 1, grounded: false, hp: 0, maxHp: 0, takeoffY: 0, energy: 0, attack: null, invulnerable: 0, dropTime: 0, safe: { x: 0, y: 0 } };
}

export function emptyState(): GameState {
  return { bestStars: {}, wickBook: {}, attempt: 0, runStars: 0, lastRating: null, ventHitCycles: {},
    boss: null, windShots: [], ridingMechanismId: '', secretRouteId: '', discoveredIds: [], heroId: '', levelId: '', revision: 0, player: newPlayer(), foes: [], projectiles: [], elapsed: 0, ticks: 0, pickedIds: [], clearedIds: [], savedAnchorId: '',
    damageTaken: 0, farthestColumn: 0, comboStep: 0, comboTime: 0, lastStrike: null, ultimate: null, lastUltimateId: '', ultimateHeld: false, outcome: 'playing' };
}
export const state = emptyState();

export function selectHero(id: string) { if (heroOf(id))
  state.heroId = id; }

export function currentLevel(s: GameState = state) { return content.levels.find(level => level.id === s.levelId) ?? content.levels[0]; }

export function startRun(id = state.heroId, s: GameState = state, levelId = content.levels[0].id): GameState {
  const hero = heroOf(id) ?? content.heroes[0];
  const level = content.levels.find(l => l.id === levelId) ?? content.levels[0];
  const ledger = { clearedIds: s.clearedIds, discoveredIds: s.discoveredIds, bestStars: s.bestStars,
    wickBook: s.wickBook, attempt: s.attempt + 1, runStars: bestStarsTotal(s) };
  const hp = talentStats(hero.id, ledger.runStars).hp;
  Object.assign(s, emptyState(), ledger, { heroId: hero.id, levelId: level.id, revision: level.revision, savedAnchorId: level.id + '/start' });
  Object.assign(s.player, level.start, { grounded: true, hp, maxHp: hp, energy: content.rules.combat.openingEnergy, safe: { ...level.start } });
  s.farthestColumn = Math.floor(level.start.x / level.tileSize);
  s.foes = level.foes.map(spawn => {
    const def = enemyOf(spawn.kind);
    const flight = def.behavior === 'fly' ? {flight: {homeY: spawn.y,
      from: {x: spawn.x, y: spawn.y}, to: {x: spawn.x, y: spawn.y}}} : {};
    return { ...spawn, ...flight, homeX: spawn.x, vx: 0, vy: 0, push: 0, grounded: def.behavior !== 'fly', hp: def.hp, maxHp: def.hp,
      intent: def.behavior === 'shield' ? 'guard' : def.behavior === 'ranged' ? 'approach'
        : def.behavior === 'fly' ? 'perch' : def.behavior === 'burst' ? 'roll' : 'patrol', clock: 0, hitPlayer: false, guardBroken: 0 };
  });
  return s;
}

function copy<T>(obj: T): T { return JSON.parse(JSON.stringify(obj)); }

export function snapshot(s = state) { return { version: 1, run: copy(s) }; }

function validLedger(run: GameState) {
  if (!run.bestStars || typeof run.bestStars !== 'object' || Array.isArray(run.bestStars)
    || !run.wickBook || typeof run.wickBook !== 'object' || Array.isArray(run.wickBook)
    || !Number.isSafeInteger(run.attempt) || run.attempt < 1) return false;
  for (const [id, stars] of Object.entries(run.bestStars)) {
    if (!content.ratings.some(row => row.levelId === id) || !Number.isInteger(stars) || stars < 1 || stars > 3) return false;
  }
  for (const [id, wicks] of Object.entries(run.wickBook)) {
    const level = content.levels.find(row => row.id === id);
    if (!level || !Array.isArray(wicks) || new Set(wicks).size !== wicks.length
      || wicks.some(wick => !level.wicks.some(placed => placed.id === wick))) return false;
  }
  if (!Number.isInteger(run.runStars) || run.runStars < 0 || run.runStars > bestStarsTotal(run)) return false;
  const r = run.lastRating;
  return r === null || (r && run.outcome === 'won' && r.levelId === run.levelId && r.attempt === run.attempt
    && Number.isInteger(r.stars) && r.stars >= 1 && r.stars <= 3
    && Number.isInteger(r.previousBest) && r.previousBest >= 0 && r.previousBest <= 3
    && run.bestStars[r.levelId] === Math.max(r.stars, r.previousBest) && r.gained === Math.max(0, r.stars - r.previousBest)
    && Number.isFinite(r.seconds) && r.seconds >= 0 && Number.isFinite(r.damage) && r.damage >= 0
    && Number.isInteger(r.wicks) && r.wicks >= 0 && [r.timeMet, r.damageMet, r.wicksMet].every(value => typeof value === 'boolean'));
}

export function restore(input: unknown, s = state): boolean {
  const v = input as ReturnType<typeof snapshot>;
  if (v?.version !== 1 || !v.run || !heroOf(v.run.heroId))
    return false;
  const run = copy(v.run), level = content.levels.find(l => l.id === run.levelId);
  if (!level || !Array.isArray(run.clearedIds))
    return false;
  if (!validLedger(run)) return false;
  if (run.revision !== level.revision) {
    Object.assign(s, { bestStars: run.bestStars, wickBook: run.wickBook, attempt: run.attempt });
    s.clearedIds = run.clearedIds.filter(id => content.levels.some(l => l.id === id));
    s.discoveredIds = (run.discoveredIds ?? []).filter(id => content.secrets.some(secret => secret.id === id));
    startRun(run.heroId, s, level.id);
    return true;
  }
  if (!run.player || !Number.isFinite(run.player.x) || !Number.isFinite(run.player.y) || !Number.isFinite(run.player.hp)
    || !Number.isFinite(run.player.safe?.x) || !Number.isFinite(run.elapsed) || !['playing', 'won', 'lost'].includes(run.outcome)
    || !Array.isArray(run.pickedIds) || !Array.isArray(run.foes) || run.foes.some(f => !enemyOf(f.kind) ||
      (enemyOf(f.kind)?.behavior === 'fly' && ![f.flight?.homeY, f.flight?.from?.x, f.flight?.from?.y, f.flight?.to?.x, f.flight?.to?.y].every(Number.isFinite)))
    || !Array.isArray(run.projectiles) || run.projectiles.some(shot => !shot || typeof shot.id !== 'string'
      || !run.foes.some(f => f.id === shot.ownerId && enemyOf(f.kind)?.behavior === 'ranged') || !Number.isFinite(shot.x)
      || !Number.isFinite(shot.y) || ![-1, 1].includes(shot.facing) || !Number.isFinite(shot.remaining) || shot.remaining < 0))
    return false;
  const lift = run.player.liftTick;
  if (lift !== undefined && (!Number.isInteger(lift) || lift < 1 || lift >= maxLiftTicks || !eave(level) || run.ultimate)) return false;
  const cast = run.ultimate, art = ultimateOf(run.lastUltimateId);
  if (typeof run.ultimateHeld !== 'boolean' || typeof run.lastUltimateId !== 'string' || (run.lastUltimateId !== '' && art?.id !== heroOf(run.heroId).ultimateId)) return false;
  if (cast !== null && (!cast || !art || cast.id !== art.id || !Number.isFinite(cast.x) || !Number.isFinite(cast.y)
    || ![-1, 1].includes(cast.facing) || !Number.isFinite(cast.age) || cast.age < 0 || cast.age >= art.duration
    || cast.nextHit !== art.pulses.filter(pulse => pulse.at <= cast.age + 1e-9).length)) return false;
  if (!run.ventHitCycles || typeof run.ventHitCycles !== 'object' || Array.isArray(run.ventHitCycles)
    || Object.entries(run.ventHitCycles).some(([id, cycle]) =>
      !level.vents?.some(v => v.id === id) || !Number.isSafeInteger(cycle) || cycle < 0)) return false;
  if (!validBossSnapshot(run, level)) return false;
  Object.assign(s, run);
  return true;
}

export function report(s = state): Record<string, unknown> {
  const focus = s.foes.filter(f => f.hp > 0).sort((a, b) => Math.abs(a.x - s.player.x) - Math.abs(b.x - s.player.x))[0];
  const atFinalCurtain = s.levelId === content.levels.at(-1)?.id && content.levels.every(l => s.clearedIds.includes(l.id));
  const stars = bestStarsTotal(s);
  return { bestStarsTotal: stars, unlockedTalentCount: unlockedTalentCount(stars),
    heroId: s.heroId, level: Math.max(1, content.levels.findIndex(l => l.id === s.levelId) + 1), levelId: s.levelId,
    bossPhase: s.boss?.phase ?? 0, bossHp: s.boss?.hp ?? 0, bossIntent: s.boss?.intent ?? '',
    bossMoveId: s.boss?.moveId ?? '', bossPhaseAge: s.boss?.phaseAge ?? 0,
    hp: s.player.hp, maxHp: s.player.maxHp, energy: s.player.energy, lastUltimateId: s.lastUltimateId,
    ultimateAge: s.ultimate?.age ?? null, ultimatePulse:s.ultimate?.nextHit ?? 0, damageTaken: s.damageTaken, elapsed: s.elapsed,
    farthestColumn: s.farthestColumn, comboStep: s.comboStep, foeIntent: focus?.intent ?? '', wicksHeld: s.pickedIds.length,
    jumpsRemaining: s.player.jumpsRemaining, dodgeCooldown: s.player.dodgeCooldown, liftTick: s.player.liftTick ?? 0, ridingMechanismId: s.ridingMechanismId, secretRouteId: s.secretRouteId,
    clearedLevels: s.clearedIds.length, savedAnchorId: s.savedAnchorId, levelResult: s.outcome,
    outcome: s.outcome === 'won' && !atFinalCurtain ? 'playing' : s.outcome };
}
