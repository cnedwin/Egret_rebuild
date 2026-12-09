/** The same editor rows feed the live arena, restored runs and the headless balance test. */
import { validateBehaviorColumns } from './behaviorColumns.ts';
export interface Character {
  zh: string;
  en: string;
  id: string;
  hp: number;
  speed: number;
  accelSeconds: number;
  brakeSeconds: number;
  weapon: string;
  model: string;
  portrait: string;
  unlock?: string;
}
export interface MapPoint { x: number; z: number }
export interface Landmark extends MapPoint { id: string; scenery: string; map: string; zh: string; en: string }
export interface Wall extends MapPoint { id: string; halfWidth: number; halfDepth: number }
export interface Island {
  terrain: 'lake' | 'temple';
  pilotRoute?: string;
  zh: string;
  en: string;
  id: string;
  halfWidth: number;
  halfDepth: number;
  waterX: number;
  waterZ: number;
  startX: number;
  startZ: number;
  chart: string;
  firstAnt: MapPoint;
  entrances: MapPoint[];
  obstacles: Wall[];
  routes: {id: string; points: MapPoint[]; orbit?: {
    lane: 'inner' | 'outer'; desktopRadius: number; mobileRadius: number; depthScale: number; leadRadians: number;
  }}[];
  landmarks: Landmark[];
}
export interface ArtCard {
  id: string;
  zh: string;
  en: string;
  icon: string;
  descriptionZh: string;
  descriptionEn: string;
}
export interface Weapon extends ArtCard {
  behavior: 'brush' | 'gust' | 'dart' | 'chain' | 'vortex' | 'seven';
  strongPriority: number;
  casualPriority: number;
  damage: number;
  range: number;
  arc: number;
  cooldown: number;
  minLevel: number;
  unlock?: string;
  jumps?: number;
  jumpRange?: number;
  retention?: number;
  shots?: number;
  speed?: number;
  lifetime?: number;
  radius?: number;
  interval?: number;
  ticks?: number;
  knockback?: number;
  segmentSeconds?: number;
  strokeWidth?: number;
  path?: {x:number; z:number}[];
}
export interface Evolution extends ArtCard {
  detailZh: string;
  detailEn: string;
  main: string;
  support: string;
  passive: string;
  params: {
    arc?: number;
    returnDelay?: number;
    returnFactor?: number;
    shots?: number;
    pierces?: number;
    pierceFactor?: number;
    radiusFactor?: number;
    ticks?: number;
    pull?: number;
    jumps?: number;
    retention?: number;
    splashRadius?: number;
    splashFactor?: number;
  };
}
export interface Unlock extends ArtCard {
  price: number;
  kind: 'weapon' | 'passive' | 'character';
  target: string;
}
export interface Passive extends ArtCard {
  effect: 'damage' | 'cooldown' | 'area' | 'range' | 'speed' | 'pickup' | 'health' | 'recharge';
  strongPriority: number;
  casualPriority: number;
  amount: number;
  maxRank: number;
  unit: 'meters' | 'seconds' | 'hp' | 'percent';
}
export interface WingNode {
  id: string;
  order: number;
  x: number;
  y: number;
  z: number;
  hudX: number;
  hudY: number;
}
export interface WeaponRank {
  rank: number;
  multiplier: number;
}
export type BossKind = string;
export type FoeBehavior = 'ant' | 'hound' | 'guard' | 'archer' | 'burst' | 'elite' | 'reed' | 'eave' | 'abyss';
export type BossMove = 'reedLine' | 'reedBack' | 'tileFan' | 'eaveDrop' | 'shoreWave' | 'inkstone' | 'inkFan';
export type FoeKind = string;
export function isBossKind(c: Content, kind: FoeKind): boolean {
  return Object.hasOwn(c.bossByKind, kind);
}
export interface Species {
  defeatLine?: {zh:string; en:string};
  id: FoeKind;
  behavior: FoeBehavior;
  zh: string;
  en: string;
  model: string;
  hp: number;
  speed: number;
  damage: number;
  reach?: number;
  projectileRadius?: number;
  xp: number;
  pushFactor?: number;
  castRange?: number;
  keepAway?: number;
  tell?: number;
  range?: number;
  rushSpeed?: number;
  recovery?: number;
  attackEvery?: number;
  armor?: number;
  rearArc?: number;
  projectileSpeed?: number;
  width?: number;
  offset?: number;
}
export interface Boss {
  shot?: import('./bossEntrance.ts').EntranceShot;
  arrival: {zh: string; en: string};
  change: {zh: string; en: string};
  score: {intensity: number; phaseIntensity: number; mood: 'mystery'|'tense'|'battle'; seed: number; tempo: number; bars: 4|8};
  id: BossKind;
  enemy: FoeKind;
  final?: boolean;
  phaseAt: number;
  second: number;
  tell: number;
  attackEvery: number;
  recovery: number;
  radius?: number;
  castRange: number;
  length: number;
  width?: number;
  gap?: number;
  spread?: number;
  fanShots?: number;
  secondaryTell?: number;
  fanTell?: number;
  projectileSpeed?: number;
  projectileRadius?: number;
}
export interface Tide {
  zh: string;
  en: string;
  second: number;
  rate: number;
  cap: number;
  desktopCap: number;
  weights: Partial<Record<FoeBehavior, number>>;
  elites: {second: number; enemy: FoeKind}[];
  introSecond?: number;
  introEnemy?: FoeKind;
  openingEnemy?: FoeKind;
}
export interface Difficulty {
  id: string;
  zh: string;
  en: string;
  hp: number;
  damage: number;
  spawn: number;
  reward: number;
}
export interface Ruleset {
  checkpointSeconds: number;
  calmChoiceMinimum: number;
  calmKillMinimum: number;
  calmKillDuration: number;
  homeMap: string;
  homeDifficulty: string;
  homeCharacter: string;
  comboSounds: string[];
  pickupMusic: {ladder:number[]; chord:number[]; reset:number; window:number};
  finale: import('./finaleRules.ts').FinaleTiming;
  tutorial: {moveMeters:number; glideMeters:number; minimumSeconds:number; hintSeconds:number};
  hitWindowSeconds: number;
  calmFreezeSeconds: number;
  musicNearby: number;
  musicRadius: number;
  musicHoldSeconds: number;
  routeSpacing: number;
  comboSeconds: number;
  comboThresholds: number[];
  ordinaryInkRadius: number;
  eliteInkRadius: number;
  bossInkRadius: number;
  qualityDropMs: number;
  qualityRiseMs: number;
  qualityDropSeconds: number;
  qualityRiseSeconds: number;
  crowdSpacingFrom: number;
  crowdSpacingTicks: number;
  crowdCellPressure: number;
  crowdSpacingStep: number;
  surroundCount: number;
  surroundRadius: number;
  surroundSeconds: number;
  attackSeats: number;
  attackRelaySeconds: number;
  ticksPerSecond: number;
  pilotDashMargin: Record<'strong' | 'casual', number>;
  pilotReactionSeconds: Record<'strong' | 'casual', number>;
  protection: number;
  antsPerCrystal: number;
  eliteCrystals: number;
  bossCrystals: number;
  victoryCrystals: number;
  spawnInner: number;
  spawnOuter: number;
  formationSeconds: number;
  formationTurn: number;
  formationSpread: number;
  spawnClearance: number;
  heroRadius: number;
  xpBase: number;
  xpStep: number;
  maxLevel: number;
  overflowXpPerCrystal: number;
  overflowChargeSeconds: number;
  pickCount: number;
  pickupRadius: number;
  pickupSpeed: number;
  bundleThreshold: number;
  bundleCell: number;
}
export interface WingMotion {
  chargeCount: number;
  dashSeconds: number;
  dashImmuneSeconds: number;
  dashMeters: number;
  rechargeSeconds: number;
  holdSeconds: number;
  glideSeconds: number;
  glideHeight: number;
  glideSpeed: number;
  landingCooldown: number;
  liftSeconds: number;
  settleSeconds: number;
}
export interface OpeningAnt {
  enemy: FoeKind;
  id: string;
  offsetX: number;
  offsetZ: number;
  rush?: boolean;
  tellSeconds?: number;
  reach?: number;
  speed?: number;
}
export interface FormationSeat {
  id: string;
  direction: number;
  entryX: number;
  entryZ: number;
  denseX: number;
  denseZ: number;
}
export interface QualityTier {
  phone?: { reflectionInterval: number; particles: number; damageLabels: number };
  id: 'low' | 'mid' | 'high';
  pixelRatio: number;
  reflectionSize: number;
  reflectionInterval: number;
  particles: number;
  damageLabels: number;
  shadow: 'contact' | 'heroBoss' | 'near';
}
export interface Impact { fontSize:number; id:string; damage:number; shake:number; freeze:number }
type AudioGame = import('./data.ts').Game;
export interface Score {
  id: string;
  intensity: number;
  highIntensity?: number;
  choiceIntensity?: number;
  mood: 'calm' | 'battle' | 'triumph' | 'mystery';
  seed: number;
  tempo: number;
  bars: 4 | 8;
}
export interface Content {
  impacts: Impact[];
  sounds: {id:string; patch:Parameters<AudioGame['sfx']['define']>[1]}[];
  music: Record<string,Score>;
  passiveEffects: Partial<Record<Passive['effect'],Passive[]>>;

  formationSeats: FormationSeat[];
  qualityTiers: QualityTier[];
  hero: Character;
  characters: Record<string, Character>;
  unlocks: Unlock[];
  map: Island;
  maps: Island[];
  mapById: Record<string, Island>;
  difficulties: Difficulty[];
  difficultyById: Record<string, Difficulty>;
  blade: Weapon;
  weapons: Record<string, Weapon>;
  evolutions: Record<string, Evolution>;
  passives: Record<string, Passive>;
  wingNodes: WingNode[];
  weaponRanks: WeaponRank[];
  ant: Species;
  abyss: Species;
  species: Record<FoeKind, Species>;
  eliteSeconds: number[];
  boss: Boss;
  bosses: Boss[];
  bossByKind: Record<BossKind, Boss>;
  bossMoves: Record<BossMove, {id:BossMove; zh: string; en: string}>;
  waves: Tide[];
  wavePools: { entries: {enemy: FoeKind; weight: number}[]; total: number }[];
  firstByBehavior: Partial<Record<FoeBehavior, Species>>;
  normal: Difficulty;
  rules: Ruleset;
  mobility: WingMotion;
  opening: OpeningAnt[];
}
/** Descriptions use the same quantities as combat; compilation leaves the editable rows intact. */
function describeCard<T extends ArtCard>(card: T, values: Record<string, number>): T {
  const fill = (template: string) => template.replace(/\{(\w+)(%)?\}/g, (_, key: string, percent?: string) => {
    const value = values[key];
    if (!Number.isFinite(value)) throw Error('Missing description value ' + card.id + '/' + key);
    return percent ? Math.round(Math.abs(value) * 100) + '%' : String(Math.abs(value));
  });
  return { ...card, descriptionZh: fill(card.descriptionZh), descriptionEn: fill(card.descriptionEn) };
}

export function compileContent(read: (id: string) => readonly unknown[]): Content {
  function row<T>(table: string, id: string): T {
    const value = read(table).find(entry => (entry as {
      id: string;
    }).id === id);
    if (!value)
      throw Error('Missing Wing table row ' + table + '/' + id);
    return value as T;
  }
  const unlocks = read('unlocks') as Unlock[];
  function withUnlock<T extends Character | Weapon>(item: T, kind: Unlock['kind']) {
    return {...item, unlock: unlocks.find(u => u.kind === kind && u.target === item.id)?.id};
  }
  const rules = row<Ruleset>('rulesets', 'island');
  const characters = (read('characters') as Character[]).map(item => withUnlock(item,'character'));
  const weapons = (read('weapons') as Weapon[]).map(item => withUnlock(item,'weapon'));
  const passives = (read('passives') as Passive[]).map(row => describeCard(row, { amount: row.amount }));
  const passiveEffects: Content['passiveEffects'] = {};
  for (const p of passives) (passiveEffects[p.effect] ??= []).push(p);
  const waves = (read('waves').slice() as Tide[]).sort((a, b) => a.second - b.second);
  const bosses = (read('bosses').slice() as Boss[]).sort((a, b) => a.second - b.second);
  const bossByKind = Object.fromEntries(bosses.map(b => [b.id, b])) as Record<BossKind, Boss>;
  const enemies = read('enemies') as Species[];
  const evolutions = read('evolutions') as Evolution[];
  validateBehaviorColumns(weapons, enemies, bosses, evolutions);
  if (!Number.isSafeInteger(rules.overflowXpPerCrystal) || rules.overflowXpPerCrystal <= 0)
    throw Error('Invalid Wing table column rulesets/island/overflowXpPerCrystal');
  if (!Number.isFinite(rules.overflowChargeSeconds) || rules.overflowChargeSeconds <= 0)
    throw Error('Invalid Wing table column rulesets/island/overflowChargeSeconds');
  const species = Object.fromEntries(enemies.map(e => [e.id, e]));
  const firstByBehavior: Content['firstByBehavior'] = {};
  for (const enemy of enemies) firstByBehavior[enemy.behavior] ??= enemy;
  // A new encounter can reuse an existing species, including its model and moves.
  for (const encounter of bosses) {
    const base = species[encounter.enemy];
    if (!base) throw Error('Missing boss species ' + encounter.enemy);
    if (encounter.id !== encounter.enemy) species[encounter.id] = {...base, id: encounter.id};
  }
  const boss = bosses.find(row => row.final);
  if (!boss) throw Error('Missing final boss encounter');
  // Split the family's existing quota between its variants, preserving pool order
  // and consuming exactly one random draw per scheduled spawn.
  const wavePools = waves.map(wave => {
    const entries = Object.entries(wave.weights).flatMap(([behavior, weight]) => {
      const members = enemies.filter(row => row.behavior === behavior);
      return members.map(row => ({enemy: row.id, weight: weight / members.length}));
    });
    return {entries, total: entries.reduce((sum, row) => sum + row.weight, 0)};
  });
  const landmarks = read('landmarks') as Landmark[];
  const maps = (read('maps') as Island[]).map(map => ({...map, landmarks: landmarks.filter(l => l.map === map.id)}));
  const mapById = Object.fromEntries(maps.map(m => [m.id, m]));
  const difficulties = read('difficulties').slice() as Difficulty[];
  const difficultyById = Object.fromEntries(difficulties.map(d => [d.id, d]));
  return {
    formationSeats: read('formationSeats').slice() as FormationSeat[],
    qualityTiers: (read('qualityTiers').slice() as QualityTier[]).sort((a,b) => a.pixelRatio-b.pixelRatio),
    hero: characters.find(h=>h.id===rules.homeCharacter)!, map: mapById[rules.homeMap], maps, mapById, difficulties, difficultyById, blade: weapons.find(w => w.behavior === 'brush')!,
    characters: Object.fromEntries(characters.map(hero => [hero.id, hero])),
    unlocks: unlocks.map(unlock => {
      const character = characters.find(row => row.id === unlock.target);
      const passive = passives.find(row => row.id === unlock.target);
      const values: Record<string, number> = {};
      if (character && unlock.kind === 'character') Object.assign(values, { hp: character.hp, speed: character.speed });
      if (passive && unlock.kind === 'passive') values.amount = passive.amount;
      return describeCard(unlock, values);
    }), passiveEffects,
    impacts: (read('impacts').slice() as Impact[]).sort((a,b) => a.damage-b.damage),
    sounds: read('sounds') as Content['sounds'],
    music: Object.fromEntries((read('music') as Score[]).map(score => [score.id,score])),
    weapons: Object.fromEntries(weapons.map(w => [w.id, w])),
    evolutions: Object.fromEntries(evolutions.map(recipe => [recipe.id, recipe])),
    passives: Object.fromEntries(passives.map(p => [p.id, p])),
    wingNodes: (read('wingNodes').slice() as WingNode[]).sort((a, b) => a.order - b.order),
    weaponRanks: (read('weaponRanks').slice() as WeaponRank[]).sort((a, b) => a.rank - b.rank),
    ant: species[waves[0].openingEnemy!], abyss: species[boss.id], boss, bosses, bossByKind,
    bossMoves: Object.fromEntries((read('bossMoves') as {id:BossMove;zh:string;en:string}[]).map(move => [move.id,move])) as Content['bossMoves'],
    waves, wavePools, species, firstByBehavior, eliteSeconds: waves.flatMap(w => w.elites.map(e => e.second)),
    normal: difficultyById[rules.homeDifficulty], rules,
    mobility: row('mobility', 'wing'),
    opening: read('openingRush').slice() as OpeningAnt[]
  };
}

const expeditions = new WeakMap<Content, Map<string, Content>>();
/** Keep editor tables shared while binding one run's map and four difficulty multipliers. */
export function forExpedition(c: Content, mapId: string, difficultyId: string): Content {
  const map = Object.hasOwn(c.mapById, mapId) ? c.mapById[mapId] : c.mapById[c.rules.homeMap];
  const normal = Object.hasOwn(c.difficultyById, difficultyId) ? c.difficultyById[difficultyId] : c.difficultyById[c.rules.homeDifficulty];
  if (c.map.id === map.id && c.normal.id === normal.id) return c;
  let views = expeditions.get(c);
  if (!views) { views = new Map(); expeditions.set(c, views); }
  const key = map.id + '/' + normal.id;
  let view = views.get(key);
  if (!view) { view = { ...c, map, normal }; views.set(key, view); }
  return view;
}
