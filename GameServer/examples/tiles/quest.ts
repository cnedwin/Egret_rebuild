// SPDX-License-Identifier: Apache-2.0
// Starspan · 星桥. Only the ordered placements are needed to rebuild the board.
const seats = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"] as const;
const stars = Object.freeze([2, 1, 1, 2, 1, 2, 2, 1, 1, 2, 2, 1, 2, 1, 1, 2]);
type Seat = typeof seats[number];
type Phase = "waiting" | "playing" | "finished";
type Fields = Readonly<Record<string, unknown>>;
type Context = { readonly nowMs: number; readonly config: Fields; readonly seed?: number; readonly seq?: string };
type State = {
  game: "quest"; phase: Phase; round: number; turn: Seat; winner: Seat | null;
  nowMs: number; since: number; moves: readonly number[]; bots: readonly Seat[];
};

function record(value: unknown): value is Fields {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function member(value: unknown): value is Seat {
  return seats.some(seat => seat === value);
}
function cell(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < stars.length;
}
function validConfig(config: Fields) {
  const action = config.turnActionV1;
  return config.playerCount === 8 && config.minPlayers === 8 && config.teamCount === 0 &&
    config.fullRounds === true && config.turnLimit === 16 && record(action) &&
    Object.keys(action).length === 6 && action.name === "place" && action.field === "cell" &&
    action.minimum === 0 && action.maximum === 15 && action.counter === "round" && action.tickMs === 100;
}

// A bridge spans two rows and one column or one row and two columns.
function points(to: number, from?: number) {
  if (from === undefined) return stars[to];
  const dx = Math.abs(to % 4 - from % 4);
  const dy = Math.abs(Math.floor(to / 4) - Math.floor(from / 4));
  return stars[to] + (dx * dy === 2 ? 3 : 0);
}

function position(moves: readonly number[], started: boolean) {
  const board: (Seat | null)[] = Array(16).fill(null);
  const scores = Object.fromEntries(seats.map(id => [id, 0])) as Record<Seat, number>;
  moves.forEach((at, index) => {
    const owner = seats[index % seats.length];
    board[at] = owner;
    scores[owner] += points(at, moves[index - seats.length]);
  });
  const finished = moves.length === board.length;
  const phase: Phase = !started ? "waiting" : finished ? "finished" : "playing";
  const round = started ? Math.min(moves.length + 1, board.length) : 0;
  const turn = seats[Math.max(0, round - 1) % seats.length];
  const winner = finished ? seats.reduce((a, b) => scores[b] > scores[a] ? b : a) : null;
  return { board, scores, phase, round, turn, winner };
}

function valid(state: unknown, now: number): state is State {
  if (!record(state) || state.game !== "quest" ||
      typeof state.nowMs !== "number" || !Number.isSafeInteger(state.nowMs) || state.nowMs > now ||
      typeof state.since !== "number" || !Number.isSafeInteger(state.since) || state.since < 0 ||
      state.since > state.nowMs || !Array.isArray(state.bots) || !state.bots.every(member) ||
      new Set(state.bots).size !== state.bots.length || !Array.isArray(state.moves) ||
      state.moves.length > 16 || !state.moves.every(cell) || new Set(state.moves).size !== state.moves.length ||
      (state.phase === "waiting" && state.moves.length !== 0)) return false;
  const expected = position(state.moves, state.phase !== "waiting");
  return state.phase === expected.phase && state.round === expected.round &&
    state.turn === expected.turn && state.winner === expected.winner;
}

function options(moves: readonly number[]) {
  const first = moves[moves.length - seats.length];
  return stars.flatMap((_, choice) => moves.includes(choice) ? [] : [{
    choice, label: String.fromCharCode(65 + choice % 4) + (1 + Math.floor(choice / 4)),
    points: points(choice, first), energy: -1,
  }]);
}

function frame(nowMs: number, since: number, moves: readonly number[], bots: readonly Seat[],
               started: boolean, type: string, actor?: Seat) {
  const { board, scores, phase, round, turn, winner } = position(moves, started);
  const common = { game: "quest" as const, nowMs, bots, phase, round, turn, winner };
  const state: State = { ...common, since, moves };
  const scene = phase === "finished" ? "星图完成 · Complete" :
    round <= 8 ? "拾星 · Gather" : "连星 · Link";
  const views = Object.fromEntries([...seats, "spectator" as const].map(seat => {
    const active = phase === "playing" && turn === seat;
    const start = phase === "waiting" && seat === "p1";
    return [seat, { ...common, seat, board, stars, scores, scene, title: "星桥 · Starspan",
      targetScore: 7, turnLimit: 16,
      energy: seat === "spectator" ? null : 2 - board.filter(owner => owner === seat).length,
      actions: start ? ["start"] : active ? ["place"] : [], choices: active ? options(moves) : [] }] as const;
  }));
  return { state, views, events: [{ type, ...(actor && { seat: actor }) }], ...(winner && { winner }) };
}

export function evaluateQuest(previous: unknown, raw: unknown, ctx: Context) {
  if (!ctx || !record(ctx.config) || !validConfig(ctx.config)) return { error: "INVALID_CONFIG" };
  const now = ctx.nowMs;
  if (!Number.isSafeInteger(now) || now < 0) return { error: "INVALID_CONTEXT" };
  if (!record(raw) || Object.keys(raw).length !== 3) return { error: "INVALID_INPUT" };
  const { seat, type, payload } = raw;
  const system = type === "init" || type === "control" || type === "tick";
  if (system ? seat !== "system" : !member(seat)) return { error: "FORBIDDEN" };
  const empty = payload === null || (record(payload) && Object.keys(payload).length === 0);
  if (type === "init") {
    if (!empty) return { error: "INVALID_INPUT" };
    if (previous !== null) return { error: "INVALID_STATE" };
    return frame(now, now, [], [], false, "init");
  }
  if (!valid(previous, now)) return { error: "INVALID_STATE" };
  const { phase, moves, bots, turn, since } = previous;
  if (type === "control") {
    if (!record(payload) || Object.keys(payload).length !== 2 ||
        !member(payload.seat) || typeof payload.bot !== "boolean") return { error: "INVALID_INPUT" };
    const next = seats.filter(id => id === payload.seat ? payload.bot : bots.includes(id));
    const takeover = turn === payload.seat && payload.bot && !bots.includes(turn);
    return frame(now, takeover ? now : since, moves, next, phase !== "waiting", "control", payload.seat);
  }
  if (type === "start") {
    if (seat !== "p1" || bots.includes("p1")) return { error: "FORBIDDEN" };
    if (!empty) return { error: "INVALID_INPUT" };
    if (phase !== "waiting") return { error: "ALREADY_STARTED" };
    return frame(now, now, moves, bots, true, "start", "p1");
  }

  let at: number;
  if (type === "tick") {
    if (!empty) return { error: "INVALID_INPUT" };
    if (phase !== "playing" || !bots.includes(turn) || now - since < 100) return { error: "IDLE" };
    // A bot sees exactly its seat's options. Equal scores favor the lowest cell.
    at = options(moves).reduce((a, b) => b.points > a.points ? b : a).choice;
  } else {
    if (type !== "place") return { error: "INVALID_INPUT" };
    if (phase !== "playing") return { error: phase === "waiting" ? "NOT_STARTED" : "FINISHED" };
    if (seat !== turn || bots.includes(turn)) return { error: "NOT_YOUR_TURN" };
    if (!record(payload) || Object.keys(payload).length !== 1 ||
        !cell(payload.cell) || moves.includes(payload.cell)) return { error: "INVALID_INPUT" };
    at = payload.cell;
  }
  return frame(now, now, [...moves, at], bots, true, "place", turn);
}
