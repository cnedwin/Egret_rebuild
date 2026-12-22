// The state of the whole game: everything its systems read and change. Scenes draw it; rules change it.
// A later system adds its own fields here (documents read, wounds marked, notes, a verdict) and reads the ones it needs.

/** A thing in the scene of a case to examine, and the word it gives: a name, an object, a mark, a cause, a motive. */
export interface Clue {
  id: string;
  /** What it is, as shown in the scene. */
  label: string;
  /** Where it is in the scene, as fractions of the stage. */
  x: number;
  y: number;
  word: string;
  category: string;
  /** What the player reads on it, beside its word. */
  says?: string;
  /** The same for the game playing itself and rule tests, which cannot read it: the words it rules out, by blank. */
  rulesOut?: Record<string, string[]>;
}

/** A blank of the dossier: what it asks, the colour of the words it takes, and the right one. */
export interface Blank {
  id: string;
  prompt: string;
  category: string;
  answer: string;
  /** Where to look, which clue, and a question: the three levels of hint, none of them the answer. */
  hints: [string, string, string];
}

export interface Case {
  id: string;
  title: string;
  story: string;
  clues: Clue[];
  blanks: Blank[];
}

export interface Category {
  id: string;
  name: string;
  color: number;
}

export interface GameState {
  cases: Case[];
  categories: Category[];
  open: number;
  examined: string[];
  pouch: { word: string; category: string }[];
  filled: Record<string, string>;
  /** The pages of the open case that a check refused, and what it said of each. */
  refused: { page: Record<string, string>; said: 'near' | 'wrong' }[];
  checks: number;
  hintsUsed: number;
  /** The level of the next hint for each blank. */
  hintLevel: Record<string, number>;
  lastCheck: '' | 'sealed' | 'near' | 'wrong';
  closed: number;
  outcome: 'playing' | 'won' | 'lost';
  log: string[];
}

export const state: GameState = {
  cases: [],
  categories: [],
  open: 0,
  examined: [],
  pouch: [],
  filled: {},
  refused: [],
  checks: 0,
  hintsUsed: 0,
  hintLevel: {},
  lastCheck: '',
  closed: 0,
  outcome: 'playing',
  log: []
};

/** The case open now. */
export function current(): Case | undefined {
  return state.cases[state.open];
}

export function category(id: string): Category | undefined {
  return state.categories.find(entry => entry.id === id);
}

export function note(line: string): void {
  state.log = [line, ...state.log].slice(0, 5);
}

/** What the game reports to Wing every frame: the numbers each system moves. */
export function report(): Record<string, unknown> {
  return {
    case: state.open + 1,
    examined: state.examined.length,
    collected: state.pouch.length,
    filled: Object.values(state.filled).filter(Boolean).length,
    checks: state.checks,
    hints: state.hintsUsed,
    closed: state.closed,
    outcome: state.outcome
  };
}
