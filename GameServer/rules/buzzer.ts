// SPDX-License-Identifier: Apache-2.0
import type {
  BuzzerInput, BuzzerSeat, BuzzerTeam, BuzzerViewer, GameRules, MatchState, MatchView, StepContext, Transition,
} from "./GameRules.ts";
import { hasMatchFields, integer, isHumanSeat, isRecord, SEATS } from "./input.ts";

type BySeat<T> = Readonly<Partial<Record<BuzzerSeat, T>>>;
type BuzzerWinner = BuzzerSeat | BuzzerTeam;
const ALL: readonly BuzzerSeat[] = [...SEATS, "p5", "p6", "p7", "p8", "p9", "p10", "p11", "p12", "p13", "p14", "p15", "p16"];

export function buzzerSeats(count: number | undefined): readonly BuzzerSeat[] {
  return count === undefined ? SEATS : ALL.slice(0, count);
}

function bySeat<T>(seats: readonly BuzzerSeat[], value: T): BySeat<T> {
  return Object.fromEntries(seats.map(seat => [seat, value]));
}

interface BuzzerOptions {
  readonly targetScore: number;
  readonly questionMs: number;
  readonly lockOnWrong: boolean;
  readonly botDelayMs: number;
  readonly playerCount?: number;
  readonly minPlayers?: number;
  readonly teamCount?: 0 | 2;
}

export interface BuzzerState extends MatchState<BuzzerSeat, BuzzerWinner> {
  readonly game: "buzzer";
  readonly options: BuzzerOptions;
  readonly seed: number;
  readonly round: number;
  readonly deadlineMs: number;
  readonly botReadyMs: number;
  readonly holder: BuzzerSeat | null;
  readonly scores: BySeat<number>;
  readonly lastChoices: BySeat<number | null>;
}

export interface BuzzerView extends MatchView<BuzzerSeat, BuzzerWinner> {
  readonly game: "buzzer";
  readonly teams?: BySeat<BuzzerTeam>;
  readonly teamScores?: Readonly<Record<BuzzerTeam, number>>;
  readonly round: number;
  readonly deadlineMs: number;
  readonly targetScore: number;
  readonly holder: BuzzerSeat | null;
  readonly scores: BySeat<number>;
  readonly question: string;
  readonly choices: readonly number[];
  readonly lastChoice?: number | null;
}

function options(config: StepContext["config"]): BuzzerOptions | null {
  const { targetScore = 5, questionMs = 10_000, lockOnWrong = false } = config;
  if (!integer(targetScore, 1, 100) || !integer(questionMs, 100, 120_000) ||
      typeof lockOnWrong !== "boolean") return null;
  const { botDelayMs = Math.floor(questionMs * 0.4) } = config;
  if (!integer(botDelayMs, 0, questionMs - 1)) return null;
  const quiz = { targetScore, questionMs, lockOnWrong, botDelayMs };
  if (!Object.hasOwn(config, "playerCount")) {
    return Object.hasOwn(config, "minPlayers") || Object.hasOwn(config, "teamCount") ? null : quiz;
  }
  const { playerCount, minPlayers = playerCount, teamCount = 0 } = config;
  if (!integer(playerCount, 2, ALL.length) || !integer(minPlayers, 2, playerCount) ||
      !(teamCount === 0 || (teamCount === 2 && playerCount >= 4 && playerCount % 2 === 0))) return null;
  return { ...quiz, playerCount, minPlayers, teamCount };
}

function seatRecord<T>(
  seats: readonly BuzzerSeat[], value: unknown, valid: (field: unknown) => field is T,
): value is BySeat<T> {
  return isRecord(value) && Object.keys(value).length === seats.length &&
    seats.every(id => Object.hasOwn(value, id) && valid(value[id]));
}

// Derive the team projection from personal scores. No second score ledger is stored in the snapshot.
function standings(seats: readonly BuzzerSeat[], scores: BySeat<number>) {
  const teams: Partial<Record<BuzzerSeat, BuzzerTeam>> = {};
  const teamScores = { teamA: 0, teamB: 0 };
  for (const [index, id] of seats.entries()) {
    const team = index % 2 === 0 ? "teamA" : "teamB";
    teams[id] = team;
    teamScores[team] += scores[id]!;
  }
  return { teams, teamScores };
}

export function isBuzzerState(value: unknown, expected?: StepContext["config"]): value is BuzzerState {
  if (!isRecord(value) || value.game !== "buzzer" || !isRecord(value.options)) return false;
  const saved = value.options;
  const config = options(expected ?? saved);
  if (!config || Object.keys(config).length !== Object.keys(saved).length ||
      !Object.entries(config).every(([k, v]) => saved[k] === v)) return false;
  const seats = buzzerSeats(config.playerCount);
  if (!hasMatchFields(value, seats) || (config.playerCount === undefined &&
      (!value.bots.includes("p3") || !value.bots.includes("p4"))) ||
      !integer(value.seed, 0, Number.MAX_SAFE_INTEGER) || !integer(value.round, 0, Number.MAX_SAFE_INTEGER - 1) ||
      !integer(value.deadlineMs, 0, Number.MAX_SAFE_INTEGER) || !integer(value.botReadyMs, 0, Number.MAX_SAFE_INTEGER) ||
      !(value.holder === null || seats.some(id => id === value.holder)) ||
      !seatRecord(seats, value.scores, (x): x is number => integer(x, 0, config.targetScore)) ||
      !seatRecord(seats, value.lastChoices, (x): x is number | null => x === null || integer(x, 0, 3))) return false;
  const scores = config.teamCount === 2 ? standings(seats, value.scores).teamScores : value.scores;
  return Object.entries(scores).every(([id, score]) =>
    id === value.winner ? score === config.targetScore : score < config.targetScore) &&
    (value.winner === null || Object.hasOwn(scores, value.winner));
}

function nextQuestion(current: BuzzerState, nowMs: number): BuzzerState {
  return {
    ...current, phase: "playing", round: current.round + 1, nowMs, holder: null,
    deadlineMs: nowMs + current.options.questionMs, botReadyMs: nowMs + current.options.botDelayMs,
    lastChoices: bySeat(buzzerSeats(current.options.playerCount), null),
  };
}

// Derive a question directly from its round number so snapshot recovery never needs to rewind a generator.
function question(state: BuzzerState) {
  const seed = state.seed ^ Math.floor(state.seed / 4294967296);
  let word = Math.imul(seed ^ state.round, 0x9e3779b1) >>> 0;
  word = Math.imul(word ^ (word >>> 16), 0x85ebca6b) >>> 0;
  const left = 3 + word % 47;
  const right = 2 + (word >>> 8) % 29;
  const answer = word >>> 30;
  const choices = [0, 1, 2, 3].map(index => left + right + index - answer);
  return { question: `${left} + ${right} = ?`, choices, answer };
}

function locked(state: BuzzerState, seat: BuzzerSeat): boolean {
  return state.options.lockOnWrong && state.lastChoices[seat] !== null;
}

function available(state: BuzzerState, seat: BuzzerViewer): string[] {
  if (seat === "spectator" || state.phase === "finished") return [];
  if (state.phase === "waiting") return seat === "p1" && !state.bots.includes(seat) ? ["start"] : [];
  if (state.holder !== null) return state.holder === seat ? ["answer"] : [];
  return locked(state, seat) ? [] : ["buzz"];
}

function view(state: BuzzerState, seat: BuzzerViewer): BuzzerView {
  const { game, phase, nowMs, winner, bots, holder, scores, round, deadlineMs } = state;
  if (seat !== "spectator" && !Object.hasOwn(scores, seat)) throw new RangeError("Unknown buzzer seat");
  const item = phase === "playing" ? question(state) : { question: "", choices: [] };
  // Only the requesting player can see their last attempted answer. Never spread server state into this view.
  return {
    game, phase, nowMs, winner, bots: [...bots], holder, scores: { ...scores }, round, deadlineMs,
    seat, actions: available(state, seat), targetScore: state.options.targetScore,
    question: item.question, choices: item.choices,
    ...(state.options.teamCount === 2 ? standings(buzzerSeats(state.options.playerCount), scores) : {}),
    ...(seat === "spectator" ? {} : { lastChoice: state.lastChoices[seat] }),
  };
}

type PlayerAction = Extract<BuzzerInput, { type: "buzz" | "answer" }>;

/** A fallback bot can only use the same question and actions as a player. */
export function chooseBuzzerAction(snapshot: BuzzerView): PlayerAction | null {
  const { seat, actions } = snapshot;
  if (seat === "spectator") return null;
  if (actions.includes("buzz")) return { seat, type: "buzz" };
  if (!actions.includes("answer")) return null;
  const parts = /^(\d+) \+ (\d+) = \?$/.exec(snapshot.question);
  if (!parts) return null;
  const choice = snapshot.choices.indexOf(Number(parts[1]) + Number(parts[2]));
  return choice < 0 ? null : { seat, type: "answer", payload: { choice } };
}

function play(state: BuzzerState, input: PlayerAction, nowMs: number): Transition<BuzzerState> {
  const { seat } = input;
  const { round, options, holder } = state;
  if (input.type === "buzz") {
    if (holder !== null) return { error: "BUZZ_TAKEN" };
    if (locked(state, seat)) return { error: "LOCKED" };
    const botReadyMs = Math.min(state.deadlineMs - 1, nowMs + Math.min(300, options.botDelayMs));
    return {
      state: { ...state, nowMs, holder: seat, botReadyMs },
      events: [{ type: "buzz", seat, round }],
    };
  }
  if (holder !== seat) return { error: "NOT_HOLDER" };
  const { choice } = input.payload;
  if (choice !== question(state).answer) {
    const updated = {
      ...state, nowMs, holder: null, lastChoices: { ...state.lastChoices, [seat]: choice },
      botReadyMs: Math.min(state.deadlineMs - 1, nowMs + options.botDelayMs),
    };
    if (buzzerSeats(options.playerCount).every(id => locked(updated, id))) {
      return {
        state: nextQuestion(updated, nowMs),
        events: [{ type: "incorrect", seat, round }, { type: "question", round: round + 1 }],
      };
    }
    return { state: updated, events: [{ type: "incorrect", seat, round }] };
  }
  const scores = { ...state.scores, [seat]: state.scores[seat]! + 1 };
  const table = options.teamCount === 2 ? standings(buzzerSeats(options.playerCount), scores) : null;
  const team = table?.teams[seat];
  const total = team && table ? table.teamScores[team] : scores[seat];
  if (total === options.targetScore) {
    const winner = team ?? seat;
    return {
      state: { ...state, phase: "finished", winner, nowMs, holder: null, deadlineMs: 0, scores },
      events: [{ type: "score", seat, round }, { type: "finish", seat, round }],
      winner,
    };
  }
  return {
    state: nextQuestion({ ...state, scores }, nowMs),
    events: [{ type: "score", seat, round }, { type: "question", round: round + 1 }],
  };
}

function tick(state: BuzzerState, nowMs: number): Transition<BuzzerState> {
  if (state.phase !== "playing") return { error: "IDLE" };
  if (nowMs >= state.deadlineMs) {
    return {
      state: nextQuestion(state, nowMs),
      events: [{ type: "timeout", round: state.round }, { type: "question", round: state.round + 1 }],
    };
  }
  if (nowMs >= state.botReadyMs) {
    for (let offset = 0; offset < state.bots.length; offset++) {
      const seat = state.bots[(state.round + offset) % state.bots.length];
      if (seat === undefined) continue;
      const action = chooseBuzzerAction(view(state, seat));
      if (action) return play(state, action, nowMs);
    }
  }
  return { error: "IDLE" };
}

function step(state: BuzzerState | null, input: BuzzerInput, ctx: StepContext): Transition<BuzzerState> {
  const { nowMs, seed } = ctx;
  if (input.type === "init") {
    if (state !== null) return { error: "ALREADY_STARTED" };
    const config = options(ctx.config);
    if (!config) return { error: "INVALID_CONFIG" };
    const seats = buzzerSeats(config.playerCount);
    return {
      state: {
        game: "buzzer", options: config, seed, nowMs, phase: "waiting", winner: null,
        bots: config.playerCount === undefined ? ["p3", "p4"] : [],
        scores: bySeat(seats, 0), round: 0, deadlineMs: 0, botReadyMs: 0,
        holder: null, lastChoices: bySeat(seats, null),
      },
      events: [{ type: "init" }],
    };
  }
  if (!state) return { error: "NOT_STARTED" };
  if (nowMs < state.nowMs || seed !== state.seed) return { error: "INVALID_CONTEXT" };
  if (input.type === "tick") return tick(state, nowMs);
  if (state.phase === "finished") return { error: "FINISHED" };
  const seats = buzzerSeats(state.options.playerCount);
  const delegated = input.type === "control" || input.type === "bot" ? input.payload.seat : null;
  if (delegated && (!seats.includes(delegated) ||
      (state.options.playerCount === undefined && !isHumanSeat(delegated)))) return { error: "FORBIDDEN" };
  if (input.type === "control") {
    const { seat, bot } = input.payload;
    if (state.bots.includes(seat) === bot) return { error: "IDLE" };
    return {
      state: { ...state, nowMs, bots: seats.filter(id => id === seat ? bot : state.bots.includes(id)) },
      events: [{ type: "control", seat, bot }],
    };
  }
  if (input.type === "bot" && !state.bots.includes(input.payload.seat)) return { error: "FORBIDDEN" };
  if (input.seat !== "system" && (!seats.includes(input.seat) ||
      ((state.options.playerCount !== undefined || isHumanSeat(input.seat)) && state.bots.includes(input.seat)))) {
    return { error: "FORBIDDEN" };
  }
  if (input.type === "start") {
    if (state.phase !== "waiting") return { error: "ALREADY_STARTED" };
    return { state: nextQuestion(state, nowMs), events: [{ type: "question", round: 1 }] };
  }
  if (state.phase !== "playing") return { error: "NOT_STARTED" };
  if (nowMs >= state.deadlineMs) return { error: "EXPIRED" };
  if (input.type === "bot") {
    const action = input.payload;
    return play(state, action.type === "buzz" ? action :
      { seat: action.seat, type: "answer", payload: { choice: action.choice } }, nowMs);
  }
  return play(state, input, nowMs);
}

export const buzzerRules: GameRules<BuzzerState, BuzzerInput, BuzzerView, BuzzerViewer> = Object.freeze({ step, view });
