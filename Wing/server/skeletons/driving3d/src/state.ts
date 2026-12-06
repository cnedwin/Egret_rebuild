// The state of the whole game: everything its systems read and change. Scenes draw it; rules change it.
// A later system adds its own fields here (cargo, rivals, items, fuel, weather) and reads the ones it needs.

/** A point of the course on the ground: the gates are driven through in order. */
export interface Gate {
  x: number;
  z: number;
}

/** Something on the course that slows the car: a rock, a log, a ford. */
export interface Hazard {
  x: number;
  z: number;
  size: number;
}

export interface GameState {
  gates: Gate[];
  hazards: Hazard[];
  laps: number;
  lap: number;
  /** The gate to drive through next. */
  gate: number;
  gatesPassed: number;
  /** Seconds since the start, and the most a run may take. */
  time: number;
  timeLimit: number;
  speed: number;
  distance: number;
  hits: number;
  offRoad: number;
  record: { runs: number; finished: number; best: number };
  outcome: 'playing' | 'won' | 'lost';
}

export const state: GameState = {
  gates: [],
  hazards: [],
  laps: 2,
  lap: 1,
  gate: 0,
  gatesPassed: 0,
  time: 0,
  timeLimit: 120,
  speed: 0,
  distance: 0,
  hits: 0,
  offRoad: 0,
  record: { runs: 0, finished: 0, best: 0 },
  outcome: 'playing'
};

/** The gate to drive through next. */
export function nextGate(): Gate | undefined {
  return state.gates[state.gate];
}

/** What the game reports to Wing every frame: the numbers each system moves. */
export function report(): Record<string, unknown> {
  return {
    lap: state.lap,
    gate: state.gate,
    gatesPassed: state.gatesPassed,
    speed: Math.round(state.speed * 10) / 10,
    distance: Math.round(state.distance),
    time: Math.round(state.time * 10) / 10,
    hits: state.hits,
    outcome: state.outcome
  };
}
