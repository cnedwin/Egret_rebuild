// Content is loaded once before the title. Node tests inject the same published table rows.
import { rows } from './content.ts';
import type { WingContext } from '@egret/wing/runtime';

export interface Rating {
  id: string; levelId: string; seconds: number; damage: number; wicks: number; twoGoals: number; threeGoals: number;
}
export type TalentStat = 'light' | 'heavyEnergy' | 'hp' | 'heavy' | 'speed' | 'dodgeCooldown';
export interface Talent {
  slot: string;
  id: string; heroId: string; nameZh: string; nameEn: string; statZh: string; statEn: string;
  stat: TalentStat; stars: number; from: number; to: number;
}
export interface Point {
  x: number;
  y: number;
}

export interface Hero {
  id: string;
  nameZh: string;
  nameEn: string;
  slot: string;
  hp: number;
  speed: number;
  light: number;
  heavy: number;
  ultimateId: string;
  shadowWidth?: number;
}
export interface Ultimate {
  id: string;
  nameZh: string;
  nameEn: string;
  front: number;
  back: number;
  height: number;
  entryEnd: number;
  guardEnd: number;
  duration: number;
  cost: number;
  pulses: {at: number; damage: number}[];
  entries: string[];
  trail: string;
  confetti: string;
  weave: {size:[number,number]; tilt:number; passes:[number,number][][]};
}
export type StrikeKind = 'light' | 'heavy';

export interface Strike {
  id: StrikeKind;
  windup: number;
  active: number;
  recovery: number;
  reach: number;
  height: number;
  push: number;
  energy: number;
}

export interface Enemy {
  nameZh: string; nameEn: string;
  hintZh?:string; hintEn?:string;
  behavior: 'patrol' | 'chase' | 'ranged' | 'shield' | 'fly' | 'burst';
  paperInk: number;
  id: string;
  slot: string;
  hp: number;
  speed: number;
  range: number;
  reach: number;
  windup: number;
  recovery: number;
  damage: number;
  patrol: number;
  alert: number;
  leash: number;
  width: number;
  height: number;
  lunge: number;
  retreatRange?: number;
  shotSpeed?: number;
  shotHeight?: number;
  shotRadius?: number;
  shotSlot?: string;
  guardBreak?: number;
  hoverAmplitude?: number;
  hoverPeriod?: number;
  diveTime?: number;
}

export interface Level {
  showOpening?: boolean; showDodge?: boolean;
  rating: Omit<Rating, 'id' | 'levelId' | 'wicks'>;
  secret: Omit<Secret, 'levelId'>;
  clearZh: string; clearEn: string; lossZh: string; lossEn: string;
  arena?: {bossId: string; entryX: number; spawn: Point; firstPeg: Point; secondPegOffset: number};
  id: string;
  act: string;
  nameZh: string;
  nameEn: string;
  revision: number;
  tileSize: number;
  place: string;
  map: string[];
  start: Point;
  anchor: Point;
  goal: Point;
  shuttles?: Shuttle[];
  presses?: Press[];
  vents?: Vent[];
  wicks: (Point & {
    id: string;
  })[];
  foes: (Point & {
    id: string;
    kind: string;
    facing: number;
  })[];
}
export interface Shuttle extends Point { id: string; kind: string; direction: number }
export interface Press extends Point { id: string; kind: string; offset: number }
export interface Vent extends Point { id: string; kind: string; offset: number; dir: 1 | -1 }
export interface BossDef {
  id: string; slot: string; hp: number; threshold: number; flipTime: number;
  width: number; height: number; pushScale: number; minionKind: string;
  phases: { moves: string[]; recovery: number }[];
  lamp: { peak: number; stretch: number; tilt: number; residual: number };
}
export interface BossMove {
  hintZh:string;hintEn:string;
  id: string; kind: 'tap' | 'roll' | 'double' | 'wind' | 'drop' | 'twist' | 'register' | 'ribbon' | 'measure' | 'pins' | 'weft' | 'close';
  slot?: string;
  windup: number; active: number; damage: number; reach: number; height: number;
  speed: number; distance: number; gap: number; highLine?: number;
}
export interface Secret {
  slot?:string; hintZh?:string; hintEn?:string;
  id: string; levelId: string; wickId: string;
  exit: Point;
  entry: Point & { width: number; height: number };

}
export const content = {
  acts: [] as {id:string;tagZh:string;tagEn:string;music:string;tiles:string}[],
  ratings: [] as Rating[], talents: [] as Talent[],
  bosses: [] as BossDef[], bossMoves: [] as BossMove[],
  heroes: [] as Hero[], levels: [] as Level[], enemies: [] as Enemy[], strikes: [] as Strike[], ultimates: [] as Ultimate[],
  rules: {} as Record<string, Record<string, number>>, jumpSpeed: 0, airJumpSpeed: 0,
  hazards: {} as Record<string, Record<string, number>>, secrets: [] as Secret[], wick: {} as { nameZh: string; nameEn: string; radius: number; energy: number }
};

export function loadTables(read: (key: string) => any[]): void {
  content.acts = read('acts');

  content.talents = read('talents');
  content.bosses = read('bosses');
  content.bossMoves = read('bossMoves');
  content.heroes = read('heroes');
  content.ultimates = read('ultimates');
  content.levels = read('levels');
  content.enemies = read('enemies');
  content.strikes = read('strikes');
  content.rules = Object.fromEntries(read('ruleSets').map(row => [row.id, row]));

  content.jumpSpeed = read('jumps').find(row => row.id === 'ground').speed;
  content.airJumpSpeed = read('jumps').find(row => row.id === 'air').speed;
  content.hazards = Object.fromEntries(read('hazards').map(row => [row.id, row]));
  content.ratings = content.levels.map(level => ({
    ...level.rating, id: level.id, levelId: level.id, wicks: level.wicks.length
  }));
  content.secrets = content.levels.map(level => ({ ...level.secret, levelId: level.id }));
  content.wick = read('pickups').find(row => row.id === 'wick');
  for (const boss of content.bosses) {
    if (!enemyOf(boss.minionKind) || boss.hp <= 0 || boss.threshold <= 0 || boss.threshold >= 1
      || boss.flipTime <= 0 || boss.phases.length !== 2 || boss.phases.some(phase =>
        phase.recovery <= 0 || !phase.moves.length || phase.moves.some(id => !bossMoveOf(id))))
      throw Error('Invalid boss choreography for ' + boss.id);
  }
  for (const hero of content.heroes) {
    const art = ultimateOf(hero.ultimateId);
    if (!art || art.cost !== content.rules.combat.maxEnergy
      || art.pulses.length !== 3 || art.entryEnd <= 0 || art.guardEnd <= art.entryEnd || art.duration <= art.guardEnd
      || art.pulses.some((hit, i) => hit.at < art.entryEnd || hit.at > art.guardEnd || hit.damage <= 0 || (i > 0 && hit.at <= art.pulses[i-1].at)))
      throw Error('Invalid ultimate for ' + hero.id);
  }
  for (const level of content.levels) {
    const act = actOf(level);
    if (!act?.tiles || !act.music) throw Error('Missing act scenery or score for ' + level.id);
    const grades = content.ratings.filter(row => row.levelId === level.id);
    if (grades.length !== 1 || !Number.isFinite(grades[0].seconds) || grades[0].seconds <= 0 || !Number.isFinite(grades[0].damage) || grades[0].damage < 0 || !Number.isInteger(grades[0].twoGoals) || !Number.isInteger(grades[0].threeGoals) || grades[0].twoGoals < 1 || grades[0].threeGoals <= grades[0].twoGoals || grades[0].threeGoals > 3 || grades[0].wicks !== level.wicks.length)
      throw Error('Invalid rating targets for ' + level.id);
    if (level.arena && !bossOf(level.arena.bossId)) throw Error('Unknown boss in ' + level.id);
    if (!level.map.length || !level.map[0].length || level.map.some(row => row.length !== level.map[0].length || /[^#.=]/.test(row)))
      throw Error('Invalid grid: ' + level.id);
    if (level.foes.some(foe => !content.enemies.some(def => def.id === foe.kind)))
      throw Error('Unknown enemy in ' + level.id);
    if (new Set(level.wicks.map(w => w.id)).size !== level.wicks.length)
      throw Error('Duplicate wick in ' + level.id);
    const secret = content.secrets.find(row => row.levelId === level.id);
    if (!secret?.entry || !secret.exit || !level.wicks.some(w => w.id === secret.wickId)
      || [...level.shuttles ?? [], ...level.presses ?? [], ...level.vents ?? []].some(spawn => !content.hazards[spawn.kind])
      || level.vents?.some(v => ![-1,1].includes(v.dir) || !Number.isFinite(v.offset) || v.offset < 0))
      throw Error('Invalid route in ' + level.id);
  }
}

export function loadData(wing: WingContext): void { loadTables(key => rows<any>(wing, key)); }

export function actOf(level: Level) { return content.acts.find(act => act.id === level.act)!; }
export function actLabel(level: Level, language: string) {
  const act = actOf(level);
  return language === 'en' ? act.tagEn : act.tagZh;
}

export function heroOf(id: string) { return content.heroes.find(hero => hero.id === id)!; }
export function bossOf(id: string) { return content.bosses.find(boss => boss.id === id)!; }
export function bossMoveOf(id: string) { return content.bossMoves.find(move => move.id === id)!; }

export function ultimateOf(id: string) { return content.ultimates.find(art => art.id === id)!; }

export function enemyOf(id: string) { return content.enemies.find(enemy => enemy.id === id)!; }

export function strikeOf(id: StrikeKind) { return content.strikes.find(strike => strike.id === id)!; }
export type Tile = '#' | '=' | '.';
export type TileQuery = (col: number, row: number) => Tile;

export function gridQuery(level: Level): TileQuery {
  return (col, row) => (level.map[row]?.[col] as Tile) ?? '.';
}
