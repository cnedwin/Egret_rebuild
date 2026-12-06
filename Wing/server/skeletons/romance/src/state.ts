// The state of the whole game: everything its systems read and change. Scenes draw it; rules change it.
// A later system adds its own fields here (a wardrobe, more chapters and endings, jobs, an album) and reads the ones
// it needs.

/** How near the player stands in a talk: close, polite or quiet. Each person likes one of them best. */
export type Tone = 'close' | 'polite' | 'quiet';

export type Stat = 'study' | 'fitness' | 'charm';

/** A person the player may come to know: where she is at each part of the day, what she likes and values. */
export interface Person {
  id: string;
  name: string;
  color: number;
  /** The tone she likes best: a talk in it pleases her most. */
  likes: Tone;
  /** The kind of gift she likes. */
  gift: string;
  /** What she values in the player: it adds to what a talk with her gives. */
  values: Stat;
  /** Where she is at each part of the day, in order; empty where she cannot be found. */
  places: string[];
}

/** A chapter of a person's story: shown once her affection reaches `need`, with its lines and the choice it ends on. */
export interface Chapter {
  person: string;
  need: number;
  lines: string[];
  choices: { text: string; tone: Tone }[];
}

/** Something to do with a part of the day: what it raises, and the money it earns or costs. */
export interface Activity {
  id: string;
  name: string;
  stat: Stat | '';
  gain: number;
  money: number;
}

export interface Gift {
  id: string;
  name: string;
  kind: string;
  price: number;
}

/** Where a talk is: its lines one by one, its choice, and how she took it. */
export interface Talk {
  person: string;
  chapter: Chapter | null;
  line: number;
  step: 'lines' | 'choose' | 'react';
  reaction: string;
}

export const PARTS = ['上午', '下午', '傍晚', '夜里'];

export interface GameState {
  people: Person[];
  chapters: Chapter[];
  activities: Activity[];
  gifts: Gift[];
  day: number;
  days: number;
  part: number;
  stats: Record<Stat, number>;
  money: number;
  /** The gifts the player carries, by id. */
  bag: string[];
  affection: Record<string, number>;
  /** How many chapters of each person's story the player has seen. */
  seen: Record<string, number>;
  /** The affection a confession at the end needs. */
  confessNeed: number;
  talk: Talk | null;
  talks: number;
  gifted: number;
  actions: number;
  /** Who the player confessed to at the end, and whether she said yes. */
  ending: { person: string; yes: boolean } | null;
  record: { plays: number; endings: string[] };
  outcome: 'playing' | 'won' | 'lost';
  log: string[];
}

export const state: GameState = {
  people: [],
  chapters: [],
  activities: [],
  gifts: [],
  day: 1,
  days: 10,
  part: 0,
  stats: { study: 0, fitness: 0, charm: 0 },
  money: 0,
  bag: [],
  affection: {},
  seen: {},
  confessNeed: 60,
  talk: null,
  talks: 0,
  gifted: 0,
  actions: 0,
  ending: null,
  record: { plays: 0, endings: [] },
  outcome: 'playing',
  log: []
};

export function personOf(id: string): Person | undefined {
  return state.people.find(person => person.id === id);
}

export function giftOf(id: string): Gift | undefined {
  return state.gifts.find(gift => gift.id === id);
}

/** Where a person is now, or '' when she cannot be found at this part of the day. */
export function placeOf(person: Person): string {
  return person.places[state.part] ?? '';
}

export function note(line: string): void {
  state.log = [line, ...state.log].slice(0, 5);
}

/** What the game reports to Wing every frame: the numbers each system moves. */
export function report(): Record<string, unknown> {
  const affection = Object.values(state.affection);
  return {
    day: state.day,
    part: state.part,
    actions: state.actions,
    talks: state.talks,
    gifted: state.gifted,
    bestAffection: affection.length ? Math.max(...affection) : 0,
    chapters: Object.values(state.seen).reduce((sum, count) => sum + count, 0),
    study: state.stats.study,
    fitness: state.stats.fitness,
    charm: state.stats.charm,
    money: state.money,
    outcome: state.outcome
  };
}
