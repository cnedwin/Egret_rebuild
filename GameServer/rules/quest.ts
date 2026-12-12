// SPDX-License-Identifier: Apache-2.0
import type { BuzzerSeat as Seat, BuzzerViewer as Viewer, MatchState, MatchView, Rejection, StepContext } from "./GameRules.ts";
import { buzzerSeats } from "./buzzer.ts";
import { hasMatchFields, integer, isRecord, parseInput } from "./input.ts";
import { questDesign as design } from "./questDesign.ts";
import { chooseQuestAction, type Choice } from "./agents/quest.ts";

type Values = Readonly<Partial<Record<Seat, number>>>;
interface State extends MatchState<Seat, Seat> {
  readonly game: "quest";
  readonly round: number;
  readonly scores: Values;
  readonly energy: Values;
  readonly scene: number;
  readonly turn: Seat;
  readonly since: number;
}
interface View extends MatchView<Seat, Seat> {
  readonly title: string;
  readonly scene: string;
  readonly round: number;
  readonly scores: Values;
  readonly energy: number | null;
  readonly choices: readonly Choice[];
  readonly turn: Seat;
  readonly targetScore: number;
  readonly turnLimit: number;
}
interface Frame {
  readonly state: State;
  readonly views: Partial<Record<Viewer, View>>;
  readonly events: readonly { type: string; seat?: Seat }[];
  readonly winner?: Seat;
}

function valid(state: unknown, seats: readonly Seat[], limit: number, target: number): state is State {
  if (!isRecord(state) || !hasMatchFields(state, seats) || state.game !== "quest" ||
      !integer(state.round, 0, limit) || !integer(state.since, 0, state.nowMs) ||
      !integer(state.scene, 0, design.scenes.length - 1) ||
      !seats.some(id => id === state.turn) || (state.winner !== null && !seats.some(id => id === state.winner)) ||
      !isRecord(state.scores) || !isRecord(state.energy)) return false;
  const { scores, energy } = state;
  if (Object.keys(scores).length !== seats.length || Object.keys(energy).length !== seats.length ||
      !seats.every(id => integer(scores[id], 0, limit * 9) && integer(energy[id], 0, 9))) return false;
  if (state.phase === "waiting") {
    return state.round === 0 && state.turn === seats[0] && state.scene === 0 &&
      seats.every(id => scores[id] === 0 && energy[id] === design.energy);
  }
  const actor = seats[(state.round - 1) % seats.length];
  if (!state.round || state.turn !== actor) return false;
  const leader = seats.reduce((best, id) => Number(scores[id]) > Number(scores[best]) ? id : best);
  if (state.phase === "playing") return Number(scores[leader]) < target;
  return state.winner === leader && (state.round === limit || Number(scores[actor]) >= target);
}

function legal(state: State): Choice[] {
  const energy = state.energy[state.turn]!;
  return design.scenes[state.scene].moves.flatMap(({ label, points, energy: delta }, choice) =>
    energy + delta < 0 ? [] : [{ choice, label, points, energy: delta }]);
}

/** Each move advances one shared scene. Seat inventories and bot decisions stay on the server. */
export function evaluateQuest(previous: unknown, raw: unknown, ctx: StepContext): Frame | Rejection {
  const { playerCount, minPlayers = playerCount, teamCount = 0, targetScore = 7, turnLimit = 12 } = ctx.config;
  if (teamCount !== 0 || !integer(targetScore, 1, 100) || !integer(turnLimit, 2, 128) ||
      (playerCount !== undefined && !integer(playerCount, 2, 16)) ||
      (playerCount === undefined ? minPlayers !== undefined : !integer(minPlayers, 2, playerCount))) return { error: "INVALID_CONFIG" };
  const seats = buzzerSeats(playerCount ?? 2);
  const nowMs = ctx.nowMs;
  const frame = (state: State, type: string, actor?: Seat): Frame => {
    const views: Frame["views"] = {};
    for (const seat of [...buzzerSeats(playerCount), "spectator" as const]) {
      const playing = state.phase === "playing" && seat === state.turn;
      const start = state.phase === "waiting" && seat === "p1";
      views[seat] = { game: "quest", seat, nowMs, phase: state.phase, bots: state.bots, winner: state.winner,
        title: design.title, scene: design.scenes[state.scene].name, round: state.round, turn: state.turn,
        scores: state.scores, targetScore, turnLimit, energy: seat === "spectator" ? null : state.energy[seat] ?? null,
        choices: playing ? legal(state) : [], actions: start ? ["start"] : playing ? ["choose"] : [] };
    }
    return { state, views, events: [{ type, ...(actor ? { seat: actor } : {}) }],
      ...(state.winner ? { winner: state.winner } : {}) };
  };
  if (!isRecord(raw)) return { error: "INVALID_INPUT" };
  if (raw.type !== "choose") {
    const input = parseInput(raw, seats);
    if ("error" in input) return input;
    if (input.type === "init") {
      if (previous !== null) return { error: "INVALID_STATE" };
      const values = (n: number) => Object.fromEntries(seats.map(id => [id, n]));
      return frame({ game: "quest", phase: "waiting", round: 0, scores: values(0), energy: values(design.energy),
        scene: 0, turn: "p1", winner: null, bots: [], nowMs, since: nowMs }, "init");
    }
    if (input.type !== "control" && input.type !== "start" && input.type !== "tick") return { error: "INVALID_INPUT" };
    if (!valid(previous, seats, turnLimit, targetScore) || previous.nowMs > nowMs) return { error: "INVALID_STATE" };
    if (input.type === "control") {
      const bots = seats.filter(id => input.payload.seat === id ? input.payload.bot : previous.bots.includes(id));
      return frame({ ...previous, nowMs, bots }, "control", input.payload.seat);
    }
    if (input.type === "start") {
      if (previous.phase !== "waiting") return { error: "ALREADY_STARTED" };
      return frame({ ...previous, nowMs, since: nowMs, phase: "playing", round: 1 }, "start", "p1");
    }
    if (previous.phase !== "playing" || !previous.bots.includes(previous.turn) ||
        nowMs - previous.since < 500) return { error: "IDLE" };
  }
  if (!valid(previous, seats, turnLimit, targetScore) || previous.nowMs > nowMs) return { error: "INVALID_STATE" };
  if (previous.phase !== "playing") return { error: previous.winner ? "FINISHED" : "NOT_STARTED" };
  const actor = previous.turn;
  const options = legal(previous);
  const available = previous.energy[actor]!;
  let move: Choice | undefined;
  if (raw.type === "choose") {
    if (raw.seat !== actor || previous.bots.includes(actor)) return { error: "NOT_YOUR_TURN" };
    const payload = raw.payload;
    if (!isRecord(payload) || Object.keys(payload).length !== 1 || !integer(payload.choice, 0, 3)) return { error: "INVALID_INPUT" };
    move = options.find(m => m.choice === payload.choice);
  } else if (options.length) {
    move = chooseQuestAction(options, available);
  }
  if (!move) return { error: "INVALID_INPUT" };
  const scores = { ...previous.scores, [actor]: previous.scores[actor]! + move.points };
  const energy = { ...previous.energy, [actor]: Math.min(9, available + move.energy) };
  const finished = scores[actor]! >= targetScore || previous.round >= turnLimit;
  const winner = finished ? seats.reduce((best, id) => scores[id]! > scores[best]! ? id : best) : null;
  return frame({ ...previous, nowMs, since: nowMs, energy, scores, winner, phase: finished ? "finished" : "playing",
    scene: design.scenes[previous.scene].moves[move.choice].next,
    turn: finished ? actor : seats[(seats.indexOf(actor) + 1) % seats.length],
    round: previous.round + (finished ? 0 : 1) }, "choose", actor);
}
