// The game's content, as tables the creator can edit in Wing. These rows stand in until the game has its own.
import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { type Gate, type Hazard, state } from './state.ts';

/** A loop of gates around a valley, in order. */
const GATES: Gate[] = [
  { x: 0, z: -30 },
  { x: 28, z: -34 },
  { x: 46, z: -14 },
  { x: 40, z: 14 },
  { x: 16, z: 28 },
  { x: -14, z: 30 },
  { x: -40, z: 16 },
  { x: -44, z: -12 },
  { x: -24, z: -30 }
];

const HAZARDS: Hazard[] = [
  { x: 14, z: -33, size: 1.4 },
  { x: 44, z: 0, size: 1.6 },
  { x: 2, z: 30, size: 1.2 },
  { x: -42, z: 2, size: 1.5 }
];

/** Fills the state from the tables, as a new run starts; the record is kept across runs. */
export function loadData(wing: WingContext<Play3DGame>): void {
  state.gates = wing.table<Gate>('gates', GATES).map(row => ({ ...row }));
  state.hazards = wing.table<Hazard>('hazards', HAZARDS).map(row => ({ ...row }));
  state.laps = wing.tune('laps', 2);
  state.timeLimit = wing.tune('timeLimit', 120);
  state.lap = 1;
  state.gate = 0;
  state.gatesPassed = 0;
  state.time = 0;
  state.speed = 0;
  state.distance = 0;
  state.hits = 0;
  state.offRoad = 0;
  state.outcome = 'playing';
}
