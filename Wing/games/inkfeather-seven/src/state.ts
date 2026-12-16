/** 战局与档案的数据模型、存档迁移、墨晶结算及战报记录。 */
import { passive } from './artStats.ts';
import type { BossKind, BossMove, Content, FoeKind } from './content.ts';
import { forExpedition } from './content.ts';
import { freshArts, type WeaponState } from './arts.ts';
import { packMark, unpackMark, type SavedMark } from './inkRecord.ts';
export type Outcome = 'playing' | 'won' | 'lost';
export interface Point {
  x: number;
  z: number;
}
export interface InkMark extends Point {
  radius: number;
  angle: number;
  brush: number;
}
interface Brushwork {
  route: Point[];
  marks: InkMark[];
  dashes: { from: Point; to: Point }[];
  bossFalls: (Point & { kind: BossKind })[];
}
export interface Feather extends Point {
  id: number;
  value: number;
  flying: boolean;
}
export interface GrowthState {
  level: number;
  xp: number;
  xpCollected: number;
  overflowCrystals: number;
  deckSeed: number;
  feathers: Feather[];
  offers: string[];
  weapons: Record<string, number>;
  passives: Record<string, number>;
  /** Base weapon IDs retain their wing slots and ranks after mastering a recipe. */
  evolutions: Record<string, string>;
  /** Most recently completed recipes get first claim on the next deal. */
  evolutionPriority: string[];
}
function freshGrowth(seed: number, startingWeapon: string): GrowthState {
  return { level: 1, xp: 0, xpCollected: 0, overflowCrystals: 0, deckSeed: (seed ^ 0x714ef1) >>> 0,
    feathers: [], offers: [], weapons: { [startingWeapon]: 1 }, passives: {}, evolutions: {}, evolutionPriority: [] };
}
export interface Enemy extends Point {
  /** Stable index into the formation table for this creature's entire life. */
  seat?: number;
  id: number;
  kind: FoeKind;
  hp: number;
  maxHp: number;
  facing: number;
  windup: number;
  targetX: number;
  targetZ: number;
  readyAt: number;
  recoverUntil: number;
  /** A west-shore outrider fixes its line once, then charges to this endpoint. */
  rushSpeed?: number;
  bossPhase?: 1 | 2;
  bossMove?: BossMove;
  bossCycles?: number;
  bossTellTicks?: number;
}
export interface Hazard extends Point {
  id: number;
  kind: 'shot' | 'blast';
  angle: number;
  radius: number;
  until: number;
  started: number;
  sourceId: number;
  enemy?: FoeKind;
  bossKind?: BossKind;
  speed?: number;
}
export interface MobilityState {
  dashCharges: number;
  dashRechargeAt: number;
  dashUntil: number;
  dashImmuneUntil: number;
  dashAngle: number;
  dashCount: number;
  riposteDash: number;
  ripostes: number;
  glideActive: boolean;
  glideStarted: number;
  glideHoldTicks: number;
  glideReadyAt: number;
  glideNeedsRelease: boolean;
  glideMeters: number;
  altitude: number;
  landingFrom: number;
  landingTick: number;
}
function restedWings(capacity: number): MobilityState {
  return { dashCharges: capacity, dashRechargeAt: 0, dashUntil: 0, dashImmuneUntil: 0, dashAngle: 0,
    dashCount: 0, riposteDash: 0, ripostes: 0, glideActive: false, glideStarted: 0, glideHoldTicks: 0, glideReadyAt: 0,
    glideNeedsRelease: false, glideMeters: 0, altitude: 0, landingFrom: 0, landingTick: 0 };
}
export type PilotPolicy = 'strong' | 'casual';
export interface Run extends Point, MobilityState, GrowthState, WeaponState, Brushwork {
  id: string;
  mapId: string;
  difficultyId: string;
  characterId: string;
  /** Permanent unlocks owned at departure. A purchase cannot change a saved battle. */
  unlocks: string[];
  seed: number;
  rng: number;
  tick: number;
  hp: number;
  maxHp: number;
  vx: number;
  vz: number;
  facing: number;
  travelMeters: number;
  weaponDamage: number;
  defeated: number;
  bossKills: number;
  eliteKills: number;
  incomingDamage: number;
  outcome: Outcome;
  immuneUntil: number;
  nextId: number;
  nextTide: number;
  spawnBudget: number;
  bossSpawnTicks: Partial<Record<BossKind, number>>;
  enemies: Enemy[];
  crowdTier: 'mobile' | 'desktop';
  hazards: Hazard[];
  lastEliteSecond: number;
  peakHordeSize: number;
  seatCursor: number;
  surround?: Point & { since: number; active: boolean };
  combo: number;
  comboTier: number;
  comboUntil: number;
  bestCombo: number;
  pressurePerMinute: number;
  pilot?: Point & {
    policy: PilotPolicy;
    next: number;
  };
  lastCause: '' | FoeKind;
}
export interface Receipt {
  id: string;
  mapId: string;
  difficultyId: string;
  outcome: 'won' | 'lost';
  reward: number;
  tick: number;
  defeated: number;
  bossKills: number;
}
export interface Painting extends Receipt, Brushwork, Pick<Run, 'seed' | 'characterId' | 'eliteKills' | 'level' |
  'xpCollected' | 'bestCombo' | 'travelMeters' | 'weapons' | 'passives' | 'evolutions' | 'lastCause' | 'bossSpawnTicks'> {
  finalPoint: Point;
}
export interface Profile {
  tutorialComplete: boolean;
  wallet: number;
  lifetimeCrystalsEarned: number;
  lifetimeCrystalsSpent: number;
  ownedUnlocks: string[];
  selectedCharacter: string;
  selectedMapId: string;
  selectedDifficultyId: string;
  receipts: Record<string, Receipt>;
  lastPainting: Painting | null;
}
type PackedDrawing = Omit<Brushwork, 'marks'> & { marks: SavedMark[] };
type SavedRun = Omit<Run, keyof Brushwork> & Partial<PackedDrawing>;
type SavedPainting = Omit<Painting, keyof Brushwork> & PackedDrawing;
export interface Save {
  run: SavedRun | null;
  profile: Omit<Profile, 'lastPainting'> & { lastPainting: SavedPainting | null };
}
export function newProfile(c?: Content): Profile {
  return { tutorialComplete:false, wallet: 0, lifetimeCrystalsEarned: 0, lifetimeCrystalsSpent: 0, ownedUnlocks: [],
    selectedCharacter: c?.hero.id ?? '', selectedMapId: c?.map.id ?? '', selectedDifficultyId: c?.normal.id ?? '', receipts: {}, lastPainting: null };
}
export type PurchaseResult = 'purchased' | 'owned' | 'insufficient' | 'unknown';
export function buyUnlock(profile: Profile, c: Content, id: string): PurchaseResult {
  const item = c.unlocks.find(row => row.id === id);
  if (!item || !Number.isSafeInteger(item.price) || item.price < 0) return 'unknown';
  if (profile.ownedUnlocks.includes(id)) return 'owned';
  if (profile.wallet < item.price) return 'insufficient';
  profile.wallet -= item.price;
  profile.lifetimeCrystalsSpent += item.price;
  profile.ownedUnlocks.push(id);
  return 'purchased';
}
export function canSelectCharacter(profile: Profile, c: Content, id: string): boolean {
  if (!Object.hasOwn(c.characters, id)) return false;
  const hero = c.characters[id];
  return !hero.unlock || profile.ownedUnlocks.includes(hero.unlock);
}
export function newRun(c: Content, seed: number, runId: string, crowdTier: Run['crowdTier'] = 'mobile',
    profile: Profile = newProfile(c)): Run {
  c = forExpedition(c, profile.selectedMapId, profile.selectedDifficultyId);
  const hero = canSelectCharacter(profile, c, profile.selectedCharacter) ? c.characters[profile.selectedCharacter] : c.hero;
  const growth = freshGrowth(seed, hero.weapon);
  for (const item of c.unlocks) {
    if (item.kind === 'passive' && profile.ownedUnlocks.includes(item.id)) growth.passives[item.target] = 1;
  }
  const hp = hero.hp + passive(growth,c,'health');
  return {
    ...restedWings(c.mobility.chargeCount),
    ...growth,
    ...freshArts(),
    id: runId, seed, mapId: c.map.id, difficultyId: c.normal.id, characterId: hero.id, unlocks: [...profile.ownedUnlocks],
    rng: seed >>> 0, tick: 0, hp, maxHp: hp,
    x: c.map.startX, z: c.map.startZ, vx: 0, vz: 0, facing: Math.PI, travelMeters: 0,
    weaponDamage: 0, defeated: 0, bossKills: 0, eliteKills: 0, incomingDamage: 0, outcome: 'playing',
    immuneUntil: 0, nextId: 1, nextTide: 0, spawnBudget: 0,
    bossSpawnTicks: {}, enemies: [], crowdTier, hazards: [], lastEliteSecond: -1, peakHordeSize: 0,
    pressurePerMinute: c.waves[0].rate * c.normal.spawn * 60,
    seatCursor: 0, combo: 0, comboTier: 0, comboUntil: -1, bestCombo: 0,
    route: [{ x: c.map.startX, z: c.map.startZ }], marks: [], dashes: [], bossFalls: [], lastCause: ''
  };
}
function crystalReward(run: Run, c: Content): number {
  c = forExpedition(c, run.mapId, run.difficultyId);
  const r = c.rules;
  const ordinary = run.defeated - run.bossKills - run.eliteKills;
  return Math.floor((Math.floor(ordinary / r.antsPerCrystal) + run.bossKills * r.bossCrystals +
    run.eliteKills * r.eliteCrystals + (run.outcome === 'won' ? r.victoryCrystals : 0)) * c.normal.reward) + run.overflowCrystals;
}
/** A receipt and its wallet update travel together in a single progress.save envelope. */
export function settle(run: Run, profile: Profile, c: Content): number {
  if (run.outcome === 'playing')
    return 0;
  const previous = Object.hasOwn(profile.receipts, run.id) && profile.receipts[run.id];
  if (previous)
    return previous.reward;
  const reward = crystalReward(run, c);
  const receipt = { id: run.id, mapId: run.mapId, difficultyId: run.difficultyId,
    outcome: run.outcome, reward, tick: run.tick, defeated: run.defeated, bossKills: run.bossKills };
  const { characterId, seed, eliteKills, level, xpCollected, bestCombo, travelMeters, weapons, passives, evolutions,
    lastCause, bossSpawnTicks, route, marks, dashes, bossFalls } = run;
  profile.lastPainting = clone({ ...receipt, characterId, seed, eliteKills, level, xpCollected, bestCombo, travelMeters,
    weapons, passives, evolutions, lastCause, bossSpawnTicks, route, marks, dashes, bossFalls,
    finalPoint: { x: run.x, z: run.z } });
  profile.receipts[run.id] = receipt;
  profile.wallet += reward;
  profile.lifetimeCrystalsEarned += reward;
  return reward;
}
function clone<T>(item: T): T { return JSON.parse(JSON.stringify(item)) as T; }
function packDrawing({ route, marks, dashes, bossFalls }: Brushwork): PackedDrawing {
  return { route, marks: marks.map(packMark), dashes, bossFalls };
}
export function snapshot(run: Run | null, profile: Profile): Save {
  const painting = profile.lastPainting;
  let savedRun: SavedRun | null = null;
  if (run) {
    const { route, marks, dashes, bossFalls, ...battle } = run;
    // A settled run draws from its signed scroll. A new expedition carries its own canvas.
    savedRun = run.outcome !== 'playing' && painting?.id === run.id ? battle :
      { ...battle, ...packDrawing({ route, marks, dashes, bossFalls }) };
  }
  return clone({ run: savedRun, profile: { ...profile,
    lastPainting: painting ? { ...painting, ...packDrawing(painting) } : null } });
}

const object = (v: unknown) => v !== null && typeof v === 'object' && !Array.isArray(v);
const count = (v: number) => Number.isSafeInteger(v) && v >= 0;
const point = (p: Point) => p && Number.isFinite(p.x) && Number.isFinite(p.z);
function validDrawing(drawing: Partial<PackedDrawing>): drawing is PackedDrawing {
  return Array.isArray(drawing.route) && drawing.route.length > 0 && drawing.route.every(point) &&
    Array.isArray(drawing.marks) && drawing.marks.every(mark =>
      Array.isArray(mark) && mark.length === 4 && mark.every(Number.isSafeInteger) && mark[3] >= 8) &&
    Array.isArray(drawing.dashes) && drawing.dashes.every(d => d && point(d.from) && point(d.to)) &&
    Array.isArray(drawing.bossFalls) && drawing.bossFalls.every(b => point(b) && typeof b.kind === 'string' && b.kind.length > 0);
}
function drawingFrom(saved: PackedDrawing): Brushwork {
  return { route: saved.route, marks: saved.marks.map(unpackMark), dashes: saved.dashes, bossFalls: saved.bossFalls };
}
function validReceipt(r: Receipt, id: string): boolean {
  return !!r && r.id === id && typeof r.mapId === 'string' && typeof r.difficultyId === 'string' &&
    (r.outcome === 'won' || r.outcome === 'lost') && [r.reward,r.tick,r.defeated,r.bossKills].every(count);
}
function readPainting(saved: SavedPainting | null, receipts: Profile['receipts']): Painting | null {
  if (!saved || !validReceipt(saved, saved.id) || !Object.hasOwn(receipts,saved.id) || !validDrawing(saved) ||
      !point(saved.finalPoint) || !object(saved.bossSpawnTicks) || !object(saved.weapons) ||
      !object(saved.passives) || !object(saved.evolutions) || typeof saved.characterId !== 'string' ||
      ![saved.bestCombo,saved.level,saved.xpCollected,saved.eliteKills].every(count) || !Number.isFinite(saved.travelMeters)) return null;
  return { ...saved, ...receipts[saved.id], ...drawingFrom(saved) };
}
function readRun(saved: SavedRun | null, painting: Painting | null): Run | null {
  if (!saved || typeof saved.id !== 'string' || !['playing','won','lost'].includes(saved.outcome) ||
      !['mobile','desktop'].includes(saved.crowdTier) || !point(saved) || !count(saved.tick) || !count(saved.nextTide) ||
      typeof saved.mapId !== 'string' || typeof saved.difficultyId !== 'string' || typeof saved.characterId !== 'string' ||
      ![saved.hp,saved.maxHp,saved.travelMeters,saved.rng,saved.vx,saved.vz,saved.nextId,saved.dashCharges,
        saved.dashUntil,saved.defeated,saved.seatCursor,saved.comboUntil,saved.level,saved.nextArtId].every(Number.isFinite) ||
      ![saved.enemies,saved.hazards,saved.offers,saved.feathers,saved.unlocks,saved.evolutionPriority,
        saved.darts,saved.vortices,saved.sevens,saved.returnSweeps].every(Array.isArray) ||
      ![saved.bossSpawnTicks,saved.weapons,saved.passives,saved.evolutions,saved.artReady].every(object) ||
      !saved.offers.every(id=>typeof id==='string') || !saved.enemies.every(point)) return null;
  const drawing = validDrawing(saved) ? drawingFrom(saved) :
    saved.outcome !== 'playing' && painting?.id === saved.id ? {
      route: painting.route, marks: painting.marks, dashes: painting.dashes, bossFalls: painting.bossFalls
    } : null;
  if (saved.overflowCrystals !== undefined && !count(saved.overflowCrystals)) return null;
  const { ripostes = 0, riposteDash = 0 } = saved;
  if (!count(ripostes) || !count(riposteDash) || ripostes > riposteDash || riposteDash > saved.dashCount ||
      (ripostes === 0) !== (riposteDash === 0)) return null;
  return drawing ? { ...saved, ripostes, riposteDash, overflowCrystals: saved.overflowCrystals ?? 0, ...drawing } : null;
}
function availableBuild(build: Run | Painting, c: Content): boolean {
  return Object.hasOwn(c.mapById,build.mapId) && Object.hasOwn(c.difficultyById,build.difficultyId) &&
    Object.hasOwn(c.characters,build.characterId) && (!build.lastCause || Object.hasOwn(c.species,build.lastCause)) &&
    build.bossFalls.every(b => Object.hasOwn(c.bossByKind,b.kind)) &&
    Object.entries(build.weapons).every(([id,n]) => Object.hasOwn(c.weapons,id) && c.weaponRanks.some(row=>row.rank===n)) &&
    Object.entries(build.passives).every(([id,n]) => Object.hasOwn(c.passives,id) && count(n) && n<=c.passives[id].maxRank) &&
    Object.entries(build.evolutions).every(([id,recipe]) => Object.hasOwn(c.evolutions,recipe) && c.evolutions[recipe].main===id);
}
/** Recover the account, last scroll and unfinished expedition independently. */
export function restore(raw: unknown, content?: Content): { run: Run | null; profile: Profile } {
  const save = raw as Save;
  const profile = newProfile(content), source = save?.profile;
  if (!source || !count(source.wallet) || !count(source.lifetimeCrystalsEarned))
    return { run: null, profile };
  profile.tutorialComplete = source.tutorialComplete === true;
  profile.wallet = source.wallet;
  profile.lifetimeCrystalsEarned = source.lifetimeCrystalsEarned;
  if (count(source.lifetimeCrystalsSpent)) profile.lifetimeCrystalsSpent = source.lifetimeCrystalsSpent;
  if (Array.isArray(source.ownedUnlocks)) profile.ownedUnlocks = source.ownedUnlocks.filter(id => typeof id === 'string');
  for (const key of ['selectedCharacter','selectedMapId','selectedDifficultyId'] as const)
    if (typeof source[key] === 'string') profile[key] = source[key];
  if (object(source.receipts)) profile.receipts = Object.fromEntries(
    Object.entries(source.receipts).filter(([id,r]) => validReceipt(r,id)));
  profile.lastPainting = readPainting(source.lastPainting, profile.receipts);
  let run = readRun(save.run, profile.lastPainting);
  if (content) {
    if (!canSelectCharacter(profile,content,profile.selectedCharacter)) profile.selectedCharacter = content.hero.id;
    if (!Object.hasOwn(content.mapById,profile.selectedMapId)) profile.selectedMapId = content.map.id;
    if (!Object.hasOwn(content.difficultyById,profile.selectedDifficultyId)) profile.selectedDifficultyId = content.normal.id;
    if (profile.lastPainting && !availableBuild(profile.lastPainting,content)) profile.lastPainting = null;
    if (run && (!availableBuild(run,content) || run.nextTide>=content.waves.length ||
        run.offers.some(id => ![content.weapons,content.passives,content.evolutions].some(table=>Object.hasOwn(table,id))) ||
        run.enemies.some(e => !Object.hasOwn(content.species,e.kind)) ||
        run.hazards.some(h => h.enemy !== undefined && !Object.hasOwn(content.species,h.enemy) ||
          h.bossKind !== undefined && !Object.hasOwn(content.bossByKind,h.bossKind)))) run = null;
  }
  return clone({ run, profile });
}
export function report(run: Run | null, profile: Profile): Record<string, unknown> {
  return { outcome: run?.outcome ?? 'playing', lastPaintingId: profile.lastPainting?.id ?? '',
    travelMeters: run?.travelMeters ?? 0, weaponDamage: run?.weaponDamage ?? 0,
    activeMapId: run?.mapId ?? '', activeDifficultyId: run?.difficultyId ?? '',
    selectedMapId: profile.selectedMapId, selectedDifficultyId: profile.selectedDifficultyId,
    ownedUnlocks: profile.ownedUnlocks.length, characterId: run?.characterId ?? profile.selectedCharacter,
    selectedCharacter: profile.selectedCharacter, lifetimeCrystalsSpent: profile.lifetimeCrystalsSpent,
    level: run?.level ?? 1, xp: run?.xp ?? 0, xpCollected: run?.xpCollected ?? 0, overflowCrystals: run?.overflowCrystals ?? 0,
    occupiedNodes: run ? Object.keys(run.weapons).length : 0, feathers: run?.feathers.length ?? 0,
    evolvedWeapons: run ? Object.keys(run.evolutions).length : 0,
    lifetimeCrystalsEarned: profile.lifetimeCrystalsEarned, wallet: profile.wallet, hp: run?.hp ?? 0,
    defeated: run?.defeated ?? 0, bossesDefeated: run?.bossKills ?? 0, battleTick: run?.tick ?? 0,
    combo: run?.combo ?? 0, comboTier: run?.comboTier ?? 0, bestCombo: run?.bestCombo ?? 0, inkMarks: run?.marks.length ?? 0,
    bossSpawnTicks: run?.bossSpawnTicks ?? {},
    tideNumber: run ? run.nextTide + 1 : 0, activeFoes: run?.enemies.length ?? 0,
    elitesDefeated: run?.eliteKills ?? 0, activeHazards: run?.hazards.length ?? 0,
    pressurePerMinute: run?.pressurePerMinute ?? 0, peakHordeSize: run?.peakHordeSize ?? 0, incomingDamage: run?.incomingDamage ?? 0,
    dashCharges: run?.dashCharges ?? 0, dashCount: run?.dashCount ?? 0, ripostes: run?.ripostes ?? 0,
    dashRechargeAt: run?.dashRechargeAt ?? 0,
    dashActive: !!run && run.tick < run.dashUntil, glideMeters: run?.glideMeters ?? 0,
    glideActive: run?.glideActive ?? false, altitude: run?.altitude ?? 0 };
}
