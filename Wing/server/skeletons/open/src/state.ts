// The state of the whole game: everything its systems read and change. Scenes draw it; rules change it; it is saved
// as it is, as JSON, which keeps plain values, lists and objects, and no Map, Set or node.
// STAND-IN: `amount`, `goal` and `timeLeft` belong to the stand-in play, and the game's own fields take their place.
// `outcome` stays, as the result screen and Wing read it, and so does the record.

export interface GameState {
  /** How far the run has come, and how far wins it. */
  amount: number;
  goal: number;
  /** The seconds the run still has: at none it is lost. */
  timeLeft: number;
  outcome: 'playing' | 'won' | 'lost';
  /** The runs played and won, kept from one to the next and between visits. */
  record: { runs: number; wins: number };
}

export const state: GameState = {
  amount: 0,
  goal: 0,
  timeLeft: 0,
  outcome: 'playing',
  record: { runs: 0, wins: 0 }
};

/** What the game reports to Wing every frame: the numbers each system moves. */
export function report(): Record<string, unknown> {
  return {
    amount: state.amount,
    goal: state.goal,
    timeLeft: Math.ceil(state.timeLeft),
    runs: state.record.runs,
    wins: state.record.wins,
    outcome: state.outcome
  };
}
