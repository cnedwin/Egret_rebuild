import type { ItemRow } from './item-data.ts';
/** Editable content defaults. Runtime tables and deterministic rule tests share this schema. */
export interface DriverRow {
  id: string; art:string; zh: string; en: string;
  top: number; accel: number; turn: number; mass: number;
}
export interface RivalRow {
  id:string; lane:number; braking:number; takeShortcut:boolean;
}
export interface Stats {top:number; accel:number; turn:number; mass:number}
export interface EquipmentRow extends Stats {id:string; art:string; zh:string; en:string}
export interface DifficultyRow {
  id:string; zh:string; en:string; aim:number; cornerPace:number; aimErrorM:number;
  itemIntervalS:number; catchupMax:number;
}
export interface TrackRow {
  cupId?:string;
  id: string; art:string; zh: string; en: string; lengthM: number; widthM: number;
  laps: number; timeLimitS: number; gates: number[]; wetZones: number[][];
  /** X, elevation, Z. Horizontal dimensions normalize to lengthM; elevation is already in metres. */
  anchors: number[][];
  theme:'lake'|'hill'|'town';
  tempo:number;
  gateModel?:string;
  shortcutName?:{zh:string;en:string};
  shortcutRisk?:{zh:string;en:string};
  wetBranch?:[number,number,number,number];
  branchSurface?:'brick'|'gravel'|'sand';
  barrierKinds:[string,string,string];
  /** Fraction of lap at entrance/exit, then metres saved on the inside line. */
  branch:[number,number,number];
  /** Two breakable barriers: fraction along the shortcut and lateral offset in metres. */
  branchBarriers:[number,number][];
  /** Fraction of lap at takeoff, water crossing in metres. */
  ramp:[number,number];
  lakeReachM:number;
  /** Bank ramp: lateral fraction, width, approach length and lip height in metres. */
  bankRamp:[number,number,number,number];
}
export interface CupRow {id:string; crest:string; zh:string; en:string; tracks:string[]}
export interface PlacingRow {id:string; rank:number; points:number}
export interface RewardRow {id:string; art:string; condition:string; cupId:string; zh:string; en:string; maxRank:number; rounds:number; minFinishes:number; color:string}
export interface DriftTier {id:string; tier:number; thresholdS:number; color:string; durationS:number; topFactor:number; extraAccel:number}
export type RaceRules = typeof import('../tables.json').raceRules.rows[number];
type SoundNote=Parameters<import('@egret/3d').Play3DGame['sfx']['define']>[1];
type Note=Exclude<SoundNote,readonly unknown[]>;
export interface RaceData {
  sounds:{id:string;notes:Note[]}[];
  menuMusic:{id:string;mood:'calm'|'triumph'|'mystery';seed:number;tempo:number;intensity:number;bars:4|8}[];
  driftTiers:DriftTier[]; items:ItemRow[]; drivers:DriverRow[]; rivals:RivalRow[];
  tracks:TrackRow[]; raceRules:RaceRules[]; vehicles:EquipmentRow[]; parts:EquipmentRow[];
  difficulties:DifficultyRow[]; cups:CupRow[]; placingPoints:PlacingRow[]; cupRewards:RewardRow[];
  shoreScenery:typeof import('../tables.json').shoreScenery.rows;
  banks:typeof import('../tables.json').banks.rows;
  duskSites:typeof import('../tables.json').duskSites.rows;
  groves:typeof import('../tables.json').groves.rows;
}
