/** 纯规则向画面、音效及战报发出的战斗事件。 */
import type { Point } from './state.ts';
import type { BossKind, BossMove } from './content.ts';

export type CombatKind = 'slash' | 'hit' | 'kill' | 'hurt' | 'boss'
  | 'dash' | 'riposte' | 'takeoff' | 'land' | 'rushTell' | 'rush' | 'wave' | 'elite' | 'eliteKill'
  | 'houndTell' | 'guardTell' | 'archerTell' | 'eliteTell' | 'shot' | 'blastTell' | 'blast' | 'guardSlam' | 'eliteStrike'
  | 'dart' | 'chain' | 'vortex' | 'vortexPulse' | 'gust' | 'seven' | 'sevenStroke' | 'pickup' | 'inkCrystal'
  | 'returnSlash' | 'dartPierce' | 'chainSplash'
  | 'bossPhase' | 'bossTell' | 'bossStrike' | 'bossRecover' | 'bossKill';
export interface CombatEvent extends Point {
  kind: CombatKind;
  id: number;
  amount: number;
  angle: number;
  radius?: number;
  arc?: number;
  width?: number;
  path?: [Point, Point, Point];
  to?: Point;
  hop?: number;
  combo?: number;
  comboTier?: number;
  evolution?: string;
  chargedArt?: string;
  enemy?: string;
  bossKind?: BossKind;
  bossMove?: BossMove;
}
export function makeEvent(kind: CombatKind, p: Point, id: number, amount = 0, angle = 0): CombatEvent {
  return { kind, x: p.x, z: p.z, id, amount, angle };
}
