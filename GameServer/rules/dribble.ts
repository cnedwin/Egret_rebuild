// SPDX-License-Identifier: Apache-2.0
import type { DribbleInput, GameRules, HumanSeat, MatchState, MatchView, Point, Transition } from "./GameRules.ts";
import { integer, isHumanSeat, isMatchState, isRecord, setController } from "./input.ts";

export interface DribbleState extends MatchState {
  readonly game: "dribble";
  readonly winner: "team" | null;
  readonly tick: number;
  readonly nextTickMs: number;
  readonly ball: Point;
  readonly directions: Readonly<Record<HumanSeat, Point>>;
}

export interface DribbleView extends MatchView {
  readonly game: "dribble";
  readonly winner: "team" | null;
  readonly tick: number;
  readonly ball: Point;
  readonly goal: Point;
  readonly radius: number;
}

const STEP_MS = 50;
const MAX_CATCH_UP = 8;
const GOAL = Object.freeze({ x: 900, y: 500 });
const RADIUS = 35;
const STOP = Object.freeze({ x: 0, y: 0 });

function point(value: unknown, min: number, max: number): value is Point {
  return isRecord(value) && Object.keys(value).length === 2 &&
    integer(value.x, min, max) && integer(value.y, min, max);
}

export function isDribbleState(value: unknown): value is DribbleState {
  return isRecord(value) && isMatchState(value) && value.game === "dribble" && value.bots.every(isHumanSeat) &&
    (value.winner === "team" || value.winner === null) &&
    integer(value.tick, 0, Number.MAX_SAFE_INTEGER - MAX_CATCH_UP) &&
    integer(value.nextTickMs, 0, Number.MAX_SAFE_INTEGER) && point(value.ball, 0, 1000) &&
    isRecord(value.directions) && point(value.directions.p1, -1, 1) && point(value.directions.p2, -1, 1);
}

function clamp(n: number): number {
  return Math.max(0, Math.min(n, 1000));
}

/** One fixed step in logical screen coordinates. The host has merged both directions. */
export function advanceBall(ball: Point, combined: Point): Point {
  return { x: clamp(ball.x + 8 * combined.x), y: clamp(ball.y + 8 * combined.y) };
}

function direction(state: DribbleState, seat: HumanSeat, ball: Point): Point {
  if (!state.bots.includes(seat)) return state.directions[seat];
  return { x: Math.sign(GOAL.x - ball.x), y: Math.sign(GOAL.y - ball.y) };
}

// Resolve elapsed ticks with the previous directions. A newly arrived input cannot steer the past.
function advance(state: DribbleState, nowMs: number): DribbleState {
  if (state.phase !== "playing" || nowMs < state.nextTickMs) return state;
  let { ball, nextTickMs, tick } = state;
  for (let i = 0; i < MAX_CATCH_UP && nextTickMs <= nowMs; i++) {
    const a = direction(state, "p1", ball);
    const b = direction(state, "p2", ball);
    ball = advanceBall(ball, { x: a.x + b.x, y: a.y + b.y });
    tick++;
    nextTickMs += STEP_MS;
    if ((ball.x - GOAL.x) ** 2 + (ball.y - GOAL.y) ** 2 <= RADIUS ** 2) {
      return { ...state, phase: "finished", nowMs, winner: "team", ball, tick, nextTickMs: 0 };
    }
  }
  // Pause simulation time over longer stalls rather than performing unbounded catch-up work.
  if (nextTickMs <= nowMs) nextTickMs = nowMs + STEP_MS;
  return { ...state, nowMs, ball, nextTickMs, tick };
}

export const dribbleRules: GameRules<DribbleState, DribbleInput, DribbleView> = {
  step(state, input, { nowMs }): Transition<DribbleState> {
    if (input.type === "init") {
      if (state !== null) return { error: "ALREADY_STARTED" };
      return {
        state: {
          game: "dribble", nowMs, phase: "waiting", winner: null, tick: 0, nextTickMs: 0,
          ball: { x: 100, y: 500 }, directions: { p1: STOP, p2: STOP }, bots: [],
        },
        events: [{ type: "init" }],
      };
    }
    if (!state) return { error: "NOT_STARTED" };
    if (nowMs < state.nowMs) return { error: "INVALID_CONTEXT" };
    if (state.phase === "finished") return { error: input.type === "tick" ? "IDLE" : "FINISHED" };
    if (isHumanSeat(input.seat) && state.bots.includes(input.seat)) return { error: "FORBIDDEN" };
    if (input.type === "start") {
      if (state.phase !== "waiting") return { error: "ALREADY_STARTED" };
      return {
        state: { ...state, phase: "playing", nowMs, nextTickMs: nowMs + STEP_MS },
        events: [{ type: "start", seat: input.seat }],
      };
    }
    const next = advance(state, nowMs);
    if (next.winner) {
      return { state: next, winner: next.winner, events: [{ type: "finish", tick: next.tick }] };
    }
    if (input.type === "tick") {
      return next === state ? { error: "IDLE" } : { state: next, events: [{ type: "tick", tick: next.tick }] };
    }
    if (input.type === "control") {
      const { seat, bot } = input.payload;
      if (next.bots.includes(seat) === bot) return { error: "IDLE" };
      return {
        state: {
          ...next, nowMs, bots: setController(next.bots, seat, bot),
          directions: { ...next.directions, [seat]: STOP },
        },
        events: [{ type: "control", seat, bot }],
      };
    }
    if (next.phase !== "playing") return { error: "NOT_STARTED" };
    return {
      state: { ...next, nowMs, directions: { ...next.directions, [input.seat]: { ...input.payload } } },
      events: [{ type: "move", seat: input.seat, tick: next.tick }],
    };
  },

  view(state, seat): DribbleView {
    const { game, nowMs, phase, winner, ball, bots, tick } = state;
    const actions: string[] = [];
    if (isHumanSeat(seat) && !bots.includes(seat)) {
      if (phase === "waiting" && seat === "p1") actions.push("start");
      if (phase === "playing") actions.push("move");
    }
    return {
      game, nowMs, phase, winner, seat, actions, bots: [...bots], tick,
      ball: { ...ball }, goal: { ...GOAL }, radius: RADIUS,
    };
  },
};
Object.freeze(dribbleRules);
