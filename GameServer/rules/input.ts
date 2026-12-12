// SPDX-License-Identifier: Apache-2.0
import type { BuzzerInput, BuzzerSeat, DribbleInput, FireflyInput, HumanSeat, MatchState, PlayerSeat, Rejection, StepContext } from "./GameRules.ts";

export const SEATS: readonly PlayerSeat[] = Object.freeze(["p1", "p2", "p3", "p4"] as const);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}

export function isHumanSeat(seat: unknown): seat is HumanSeat {
  return seat === "p1" || seat === "p2";
}

export function isPlayerSeat(seat: unknown): seat is PlayerSeat {
  return isHumanSeat(seat) || seat === "p3" || seat === "p4";
}

export function isContext(ctx: unknown): ctx is StepContext {
  return isRecord(ctx) && integer(ctx.nowMs, 0, Number.MAX_SAFE_INTEGER - 120_000) &&
    integer(ctx.seed, 0, Number.MAX_SAFE_INTEGER) && isRecord(ctx.config) &&
    typeof ctx.seq === "string" && /^(0|[1-9][0-9]{0,19})$/.test(ctx.seq) &&
    (ctx.seq.length < 20 || ctx.seq <= "18446744073709551615");
}

export function hasMatchFields<S extends string>(
  value: Record<string, unknown>,
  seats: readonly S[],
): value is MatchState<S, string> & Record<string, unknown> {
  return (value.game === "buzzer" || value.game === "dribble" || value.game === "firefly" || value.game === "quest") &&
    (value.phase === "waiting" || value.phase === "playing" || value.phase === "finished") &&
    integer(value.nowMs, 0, Number.MAX_SAFE_INTEGER) &&
    Array.isArray(value.bots) && value.bots.length <= seats.length && value.bots.every(id => seats.includes(id)) &&
    new Set(value.bots).size === value.bots.length &&
    (value.phase === "finished" ? typeof value.winner === "string" : value.winner === null);
}

export function isMatchState(value: Record<string, unknown>): value is MatchState & Record<string, unknown> {
  return hasMatchFields(value, SEATS) &&
    (value.winner === null || isPlayerSeat(value.winner) || value.winner === "team");
}

export function setController(
  bots: readonly PlayerSeat[],
  seat: HumanSeat,
  bot: boolean,
): readonly PlayerSeat[] {
  // Stable ordering also makes equivalent controller histories comparable in replay.
  return SEATS.filter(id => id === seat ? bot : bots.includes(id));
}

export function parseInput(value: unknown): BuzzerInput<HumanSeat> | DribbleInput | FireflyInput | Rejection;
export function parseInput(value: unknown, seats: readonly BuzzerSeat[]): BuzzerInput | DribbleInput | FireflyInput | Rejection;
export function parseInput(
  value: unknown, seats?: readonly BuzzerSeat[],
): BuzzerInput | DribbleInput | FireflyInput | Rejection {
  if (!isRecord(value)) return { error: "INVALID_INPUT" };
  const { seat, type, payload } = value;
  const member = (id: unknown): id is BuzzerSeat => seats ? seats.some(s => s === id) : isPlayerSeat(id);
  const controllable = seats ? member : isHumanSeat;
  if (seat !== "system" && !member(seat)) return { error: "FORBIDDEN" };
  const empty = payload === null || (isRecord(payload) && Object.keys(payload).length === 0);
  switch (type) {
    case "init":
    case "tick":
      if (seat !== "system") return { error: "FORBIDDEN" };
      if (empty) return { type, seat };
      break;
    case "control":
      if (seat !== "system") return { error: "FORBIDDEN" };
      if (isRecord(payload) && Object.keys(payload).length === 2 &&
          controllable(payload.seat) && typeof payload.bot === "boolean") {
        return { type, seat, payload: { seat: payload.seat, bot: payload.bot } };
      }
      break;
    case "bot":
      if (seat !== "system") return { error: "FORBIDDEN" };
      if (!isRecord(payload) || !controllable(payload.seat)) break;
      if (payload.type === "buzz" && Object.keys(payload).length === 2) {
        return { type, seat, payload: { seat: payload.seat, type: "buzz" } };
      }
      if (payload.type === "answer" && Object.keys(payload).length === 3 && integer(payload.choice, 0, 3)) {
        return { type, seat, payload: { seat: payload.seat, type: "answer", choice: payload.choice } };
      }
      break;
    case "start":
      if (seat !== "p1") return { error: "FORBIDDEN" };
      if (empty) return { type, seat };
      break;
    case "buzz":
      if (seat === "system") return { error: "FORBIDDEN" };
      if (empty) return { type, seat };
      break;
    case "answer":
      if (seat === "system") return { error: "FORBIDDEN" };
      if (isRecord(payload) && Object.keys(payload).length === 1 && integer(payload.choice, 0, 3)) {
        return { type, seat, payload: { choice: payload.choice } };
      }
      break;
    case "light":
      if (!isHumanSeat(seat)) return { error: "FORBIDDEN" };
      if (isRecord(payload) && Object.keys(payload).length === 1 && integer(payload.count, 1, 4)) {
        return { type, seat, payload: { count: payload.count } };
      }
      break;
    case "move":
      if (!isHumanSeat(seat)) return { error: "FORBIDDEN" };
      if (isRecord(payload) && Object.keys(payload).length === 2 &&
          integer(payload.x, -1, 1) && integer(payload.y, -1, 1)) {
        return { type, seat, payload: { x: payload.x, y: payload.y } };
      }
      break;
  }
  return { error: "INVALID_INPUT" };
}
