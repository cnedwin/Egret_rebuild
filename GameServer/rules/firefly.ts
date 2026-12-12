// SPDX-License-Identifier: Apache-2.0
import type {
  FireflyInput, GameRules, HumanSeat, MatchState, MatchView, StepContext, Transition, Viewer,
} from "./GameRules.ts";
import { chooseFireflyAction } from "./agents/firefly.ts";
import { fireflyCounts } from "./fireflyCounts.ts";
import { integer, isHumanSeat, isMatchState, isRecord, setController } from "./input.ts";

interface FireflyOptions {
  readonly length: number;
  readonly maxStep: number;
  readonly noRepeat: boolean;
  readonly misere: boolean;
}

interface Progress {
  readonly game: "firefly";
  readonly winner: HumanSeat | null;
  readonly round: number;
  readonly lit: number;
  readonly lastCount: number | null;
}

export type FireflyState = MatchState & Progress & { readonly options: FireflyOptions };
export type FireflyView = MatchView & Progress & FireflyOptions & {
  readonly turn: HumanSeat | null;
  readonly choices: readonly number[];
};

function options(config: StepContext["config"]): FireflyOptions | null {
  const { length = 7, maxStep = 3, noRepeat = false, misere = false } = config;
  if (!integer(length, 5, 48) || !integer(maxStep, 2, 4) ||
      typeof noRepeat !== "boolean" || typeof misere !== "boolean" ||
      Object.keys(config).some(key => !["length", "maxStep", "noRepeat", "misere"].includes(key))) return null;
  return { length, maxStep, noRepeat, misere };
}

function player(round: number): HumanSeat {
  return round % 2 === 1 ? "p1" : "p2";
}

export function isFireflyState(value: unknown): value is FireflyState {
  if (!isRecord(value) || !isMatchState(value) || value.game !== "firefly" ||
      !value.bots.every(isHumanSeat) || !isRecord(value.options) || Object.keys(value.options).length !== 4) return false;
  const config = options(value.options);
  if (!config || !integer(value.lit, 0, config.length) || !integer(value.round, 0, config.length + 1)) return false;
  const { lit, round, lastCount } = value;
  if (value.phase === "waiting") return round === 0 && lit === 0 && lastCount === null;
  if (value.phase === "finished") {
    if (lit !== config.length || value.winner !== player(config.misere ? round : round - 1)) return false;
  } else if (lit === config.length) return false;
  if (round === 1) return lit === 0 && lastCount === null;
  if (round < 2 || !integer(lastCount, 1, config.maxStep)) return false;
  const previous = lit - lastCount;
  return previous >= round - 2 && previous <= (round - 2) * config.maxStep;
}

// The active controller gets legal moves. A returning human must regain control
// before their projection can offer those moves again.
function project(state: FireflyState, seat: Viewer, bot: boolean): FireflyView {
  const { game, phase, nowMs, bots, winner, round, lit, lastCount, options } = state;
  const { length, maxStep, noRepeat, misere } = options;
  const turn = phase === "playing" ? player(round) : null;
  const active = isHumanSeat(seat) && bots.includes(seat) === bot;
  const choices = active && turn === seat ? fireflyCounts(length - lit, maxStep, noRepeat, lastCount) : [];
  const start = active && phase === "waiting" && seat === "p1";
  return {
    game, phase, nowMs, bots: [...bots], winner, round, lit, lastCount, length, maxStep, noRepeat, misere,
    seat, turn, choices, actions: start ? ["start"] : choices.length ? ["light"] : [],
  };
}

function light(state: FireflyState, seat: HumanSeat, count: number, nowMs: number): Transition<FireflyState> {
  const { length, maxStep, noRepeat, misere } = state.options;
  if (seat !== player(state.round)) return { error: "NOT_YOUR_TURN" };
  if (!integer(count, 1, Math.min(length - state.lit, maxStep))) return { error: "INVALID_COUNT" };
  if (!fireflyCounts(length - state.lit, maxStep, noRepeat, state.lastCount).includes(count)) {
    return { error: "REPEATED_COUNT" };
  }
  const next = { ...state, nowMs, round: state.round + 1, lit: state.lit + count, lastCount: count };
  const event = { type: "light", seat, round: state.round };
  if (next.lit < length) return { state: next, events: [event] };
  const winner = misere ? player(next.round) : seat;
  return {
    state: { ...next, phase: "finished", winner },
    events: [event, { type: "finish", seat: winner, round: state.round }],
    winner,
  };
}

function step(state: FireflyState | null, input: FireflyInput, ctx: StepContext): Transition<FireflyState> {
  const { nowMs } = ctx;
  if (input.type === "init") {
    if (state) return { error: "ALREADY_STARTED" };
    const config = options(ctx.config);
    if (!config) return { error: "INVALID_CONFIG" };
    return {
      state: {
        game: "firefly", phase: "waiting", nowMs, bots: [], winner: null, options: config,
        round: 0, lit: 0, lastCount: null,
      },
      events: [{ type: "init" }],
    };
  }
  if (!state) return { error: "NOT_STARTED" };
  if (nowMs < state.nowMs) return { error: "INVALID_CONTEXT" };
  if (input.type === "tick") {
    const seat = player(state.round);
    if (state.phase !== "playing" || !state.bots.includes(seat)) return { error: "IDLE" };
    const action = chooseFireflyAction(project(state, seat, true));
    return action ? light(state, seat, action.payload.count, nowMs) : { error: "IDLE" };
  }
  if (state.phase === "finished") return { error: "FINISHED" };
  if (input.type === "control") {
    const { seat, bot } = input.payload;
    if (state.bots.includes(seat) === bot) return { error: "IDLE" };
    return {
      state: { ...state, nowMs, bots: setController(state.bots, seat, bot) },
      events: [{ type: "control", seat, bot }],
    };
  }
  if (state.bots.includes(input.seat)) return { error: "FORBIDDEN" };
  if (input.type === "start") {
    if (state.phase !== "waiting") return { error: "ALREADY_STARTED" };
    return {
      state: { ...state, nowMs, phase: "playing", round: 1 },
      events: [{ type: "start", seat: input.seat }],
    };
  }
  if (state.phase !== "playing") return { error: "NOT_STARTED" };
  return light(state, input.seat, input.payload.count, nowMs);
}

export const fireflyRules: GameRules<FireflyState, FireflyInput, FireflyView> = Object.freeze({
  step,
  view: (state: FireflyState, seat: Viewer) => project(state, seat, false),
});
