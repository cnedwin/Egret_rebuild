// SPDX-License-Identifier: Apache-2.0
import type {
  BuzzerInput, GameRules, MatchState, MatchView, PlayerSeat, StepContext, Transition, Viewer,
} from "./GameRules.ts";
import { integer, isHumanSeat, isMatchState, isPlayerSeat, isRecord, SEATS, setController } from "./input.ts";

type BySeat<T> = Readonly<Record<PlayerSeat, T>>;

interface BuzzerOptions {
  readonly targetScore: number;
  readonly questionMs: number;
  readonly lockOnWrong: boolean;
  readonly botDelayMs: number;
}

export interface BuzzerState extends MatchState {
  readonly game: "buzzer";
  readonly winner: PlayerSeat | null;
  readonly options: BuzzerOptions;
  readonly seed: number;
  readonly round: number;
  readonly deadlineMs: number;
  readonly botReadyMs: number;
  readonly holder: PlayerSeat | null;
  readonly scores: BySeat<number>;
  readonly lastChoices: BySeat<number | null>;
}

export interface BuzzerView extends MatchView {
  readonly game: "buzzer";
  readonly winner: PlayerSeat | null;
  readonly round: number;
  readonly deadlineMs: number;
  readonly targetScore: number;
  readonly holder: PlayerSeat | null;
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
  return { targetScore, questionMs, lockOnWrong, botDelayMs };
}

function seatRecord(value: unknown, valid: (field: unknown) => boolean): boolean {
  return isRecord(value) && Object.keys(value).length === 4 && SEATS.every(id => valid(value[id]));
}

export function isBuzzerState(value: unknown): value is BuzzerState {
  if (!isRecord(value) || !isMatchState(value) || value.game !== "buzzer" ||
      !isRecord(value.options) || Object.keys(value.options).length !== 4) return false;
  const config = options(value.options);
  return config !== null && Object.keys(config).every(k => Object.hasOwn(value.options as object, k)) &&
    integer(value.seed, 0, Number.MAX_SAFE_INTEGER) && integer(value.round, 0, Number.MAX_SAFE_INTEGER - 1) &&
    integer(value.deadlineMs, 0, Number.MAX_SAFE_INTEGER) && integer(value.botReadyMs, 0, Number.MAX_SAFE_INTEGER) &&
    (value.holder === null || isPlayerSeat(value.holder)) && value.winner !== "team" &&
    value.bots.includes("p3") && value.bots.includes("p4") &&
    seatRecord(value.scores, x => integer(x, 0, config.targetScore)) &&
    seatRecord(value.lastChoices, x => x === null || integer(x, 0, 3));
}

function clearChoices(): BySeat<null> {
  return { p1: null, p2: null, p3: null, p4: null };
}

function nextQuestion(current: BuzzerState, nowMs: number): BuzzerState {
  return {
    ...current, phase: "playing", round: current.round + 1, nowMs, holder: null,
    deadlineMs: nowMs + current.options.questionMs, botReadyMs: nowMs + current.options.botDelayMs,
    lastChoices: clearChoices(),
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

function locked(state: BuzzerState, seat: PlayerSeat): boolean {
  return state.options.lockOnWrong && state.lastChoices[seat] !== null;
}

function available(state: BuzzerState, seat: Viewer): string[] {
  if (seat === "spectator" || state.phase === "finished") return [];
  if (state.phase === "waiting") return seat === "p1" && !state.bots.includes(seat) ? ["start"] : [];
  if (state.holder !== null) return state.holder === seat ? ["answer"] : [];
  return locked(state, seat) ? [] : ["buzz"];
}

function view(state: BuzzerState, seat: Viewer): BuzzerView {
  const { game, phase, nowMs, winner, bots, holder, scores, round, deadlineMs } = state;
  const item = phase === "playing" ? question(state) : { question: "", choices: [] };
  // Only the requesting player can see their last attempted answer. Never spread server state into this view.
  return {
    game, phase, nowMs, winner, bots: [...bots], holder, scores: { ...scores }, round, deadlineMs,
    seat, actions: available(state, seat), targetScore: state.options.targetScore,
    question: item.question, choices: item.choices,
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
    if (SEATS.every(id => locked(updated, id))) {
      return {
        state: nextQuestion(updated, nowMs),
        events: [{ type: "incorrect", seat, round }, { type: "question", round: round + 1 }],
      };
    }
    return { state: updated, events: [{ type: "incorrect", seat, round }] };
  }
  const scores = { ...state.scores, [seat]: state.scores[seat] + 1 };
  if (scores[seat] === options.targetScore) {
    return {
      state: { ...state, phase: "finished", winner: seat, nowMs, holder: null, deadlineMs: 0, scores },
      events: [{ type: "score", seat, round }, { type: "finish", seat, round }],
      winner: seat,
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
    return {
      state: {
        game: "buzzer", options: config, seed, nowMs, phase: "waiting", winner: null, bots: ["p3", "p4"],
        scores: { p1: 0, p2: 0, p3: 0, p4: 0 }, round: 0, deadlineMs: 0, botReadyMs: 0,
        holder: null, lastChoices: clearChoices(),
      },
      events: [{ type: "init" }],
    };
  }
  if (!state) return { error: "NOT_STARTED" };
  if (nowMs < state.nowMs || seed !== state.seed) return { error: "INVALID_CONTEXT" };
  if (input.type === "tick") return tick(state, nowMs);
  if (state.phase === "finished") return { error: "FINISHED" };
  if (input.type === "control") {
    const { seat, bot } = input.payload;
    if (state.bots.includes(seat) === bot) return { error: "IDLE" };
    return {
      state: { ...state, nowMs, bots: setController(state.bots, seat, bot) },
      events: [{ type: "control", seat, bot }],
    };
  }
  if (input.type === "bot" && !state.bots.includes(input.payload.seat)) return { error: "FORBIDDEN" };
  if (isHumanSeat(input.seat) && state.bots.includes(input.seat)) return { error: "FORBIDDEN" };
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

export const buzzerRules: GameRules<BuzzerState, BuzzerInput, BuzzerView> = Object.freeze({ step, view });
