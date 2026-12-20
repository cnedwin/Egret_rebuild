// SPDX-License-Identifier: Apache-2.0
// Tide Lamps · 潮灯. Each player tunes one lamp. Only the business referee
// can certify a channel, override it, or ring the bell after the deadline.
const seats = ["p1", "p2", "p3", "p4"] as const;
type Seat = typeof seats[number];
type Fields = Readonly<Record<string, unknown>>;
type Context = { nowMs: number; seq: string; seed: number; config: Fields };
type Intent = { seat: Seat; intentSeq: string; choice: number };
type Timer = { timerId: string; dueMs: number; expiresAction: "choose" };
type State = {
  nowMs: number; seq: string; bots: Seat[]; tones: number[];
  settled: (number | null)[];
  notice?: { channel: number; tokens: string[] };
  refereeV1: { pending: Intent | null; timer: Timer | null };
};

function record(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function member(value: unknown): value is Seat {
  return seats.some(s => s === value);
}
function channel(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < 4;
}
function id(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}
function sequence(value: unknown): value is string {
  return typeof value === "string" && /^[1-9][0-9]{0,19}$/.test(value);
}
function valid(s: unknown, ctx: Context): s is State {
  if (!record(s) || !sequence(s.seq) || BigInt(s.seq) + 1n !== BigInt(ctx.seq) ||
      typeof s.nowMs !== "number" || !Number.isSafeInteger(s.nowMs) || s.nowMs < 0 || s.nowMs > ctx.nowMs ||
      !Array.isArray(s.tones) || s.tones.length !== 4 || !s.tones.every(channel) ||
      !Array.isArray(s.bots) || !s.bots.every(member) || s.bots.length !== new Set(s.bots).size ||
      !Array.isArray(s.settled) || s.settled.length > 4 || !s.settled.every(n => n === null || channel(n)) ||
      !record(s.refereeV1)) return false;
  const { pending, timer } = s.refereeV1;
  if (timer === null) return pending === null && (s.settled.length === 0 || s.settled.length === 4);
  return s.settled.length < 4 && record(timer) && id(timer.timerId) && timer.expiresAction === "choose" &&
    typeof timer.dueMs === "number" && Number.isSafeInteger(timer.dueMs) && timer.dueMs >= 0 &&
    (pending === null || (record(pending) && pending.seat === seats[s.settled.length] &&
      channel(pending.choice) && sequence(pending.intentSeq) && BigInt(pending.intentSeq) <= BigInt(s.seq)));
}

function frame(state: State, type: string) {
  const { nowMs, bots, tones, settled, refereeV1: { pending, timer } } = state;
  const phase = settled.length === 4 ? "finished" : timer ? "playing" : "waiting";
  const turn = seats[Math.min(3, settled.length)];
  // Matching your tone earns two extra points. Reusing a lit channel forfeits
  // the one-point fresh-channel bonus. Ties go to the earlier seat.
  const scores = Object.fromEntries(seats.map((seat, i) => {
    const c = settled[i];
    return [seat, c == null ? 0 : 1 + (c === tones[i] ? 2 : 0) + Number(settled.indexOf(c) === i)];
  }));
  const winner = phase === "finished" ? seats.reduce((a, b) => scores[b] > scores[a] ? b : a) : null;
  const board = { ...(state.notice && { channel: state.notice.channel }), game: "quest", phase, nowMs, bots, winner, scores, turn, round: timer ? settled.length + 1 : settled.length,
    lit: [...new Set(settled.filter(channel))], awaitingRuling: pending !== null, dueMs: timer?.dueMs ?? null };
  const views = Object.fromEntries([...seats, "spectator" as const].map(seat => {
    const active = timer && nowMs < timer.dueMs && !pending && seat === turn && !bots.includes(turn);
    const actions = phase === "waiting" && seat === "p1" ? ["start"] : active ? ["choose"] : [];
    const personal = seat === "spectator" ? {} : { private: {
      ...(state.notice && { token: state.notice.tokens[seats.indexOf(seat)] }),
      tone: tones[seats.indexOf(seat)], submitted: pending?.seat === seat ? pending.choice : null,
      certified: settled[seats.indexOf(seat)] ?? null,
    } };
    return [seat, { ...board, seat, ...personal, actions, choices: active ? [0, 1, 2, 3].map(choice => ({ choice })) : [] }];
  }));
  return { state, views, events: [{ type }], ...(winner && { winner }) };
}

export function evaluateQuest(previous: unknown, input: unknown, ctx: Context) {
  const { nowMs, seq, config } = ctx;
  const { playerCount, minPlayers, teamCount, turnLimit, lampMs = 8000 } = config;
  if (playerCount !== 4 || minPlayers !== 4 || teamCount !== 0 || turnLimit !== 4 ||
      typeof lampMs !== "number" || !Number.isInteger(lampMs) || lampMs < 100 || lampMs > 60000)
    return { error: "INVALID_CONFIG" };
  if (!sequence(seq) || !Number.isSafeInteger(nowMs) || nowMs < 0 || !Number.isSafeInteger(nowMs + lampMs))
    return { error: "INVALID_CONTEXT" };
  if (!record(input) || Object.keys(input).length !== 3) return { error: "INVALID_INPUT" };
  const { type, seat, payload } = input;
  if (type === "choose" || type === "start" ? !member(seat) : seat !== "system") return { error: "FORBIDDEN" };
  const empty = payload === null || (record(payload) && Object.keys(payload).length === 0);
  if (type === "init") {
    if (previous !== null || !empty || seq !== "1") return { error: "INVALID_STATE" };
    const tones = seats.map((_, i) => (ctx.seed >>> (2 * i)) & 3);
    return frame({ nowMs, seq, bots: [], tones, settled: [], refereeV1: { pending: null, timer: null } }, "init");
  }
  if (!valid(previous, ctx)) return { error: "INVALID_STATE" };
  const { bots, settled, refereeV1: { pending, timer } } = previous;
  const state = { ...previous, nowMs, seq };
  const nextTurn = () => ({ pending: null, timer: { timerId: "bell_" + seq, dueMs: nowMs + lampMs, expiresAction: "choose" as const } });
  if (type === "tick") return { error: "IDLE" };
  if (type === "control") {
    if (!record(payload) || Object.keys(payload).length !== 2 || !member(payload.seat) ||
        typeof payload.bot !== "boolean") return { error: "INVALID_INPUT" };
    return frame({ ...state, bots: seats.filter(s => s === payload.seat ? payload.bot : bots.includes(s)) }, "control");
  }
  if (type === "start") {
    if (seat !== "p1" || bots.includes(seat)) return { error: "FORBIDDEN" };
    if (!empty) return { error: "INVALID_INPUT" };
    if (timer || settled.length) return { error: "ALREADY_STARTED" };
    return frame({ ...state, refereeV1: nextTurn() }, "start");
  }
  if (!timer) return { error: settled.length ? "FINISHED" : "NOT_STARTED" };
  const actor = seats[settled.length];
  if (type === "choose") {
    if (seat !== actor || bots.includes(actor)) return { error: "NOT_YOUR_TURN" };
    if (!record(payload) || Object.keys(payload).length !== 1 || !channel(payload.choice)) return { error: "INVALID_INPUT" };
    if (nowMs >= timer.dueMs) return { error: "EXPIRED" };
    if (pending) return { error: "LOCKED" };
    const intent = { seat: actor, intentSeq: seq, choice: payload.choice };
    return frame({ ...state, refereeV1: { pending: intent, timer } }, "intent");
  }
  if (type !== "referee" || !record(payload) || !id(payload.requestId)) return { error: "INVALID_INPUT" };
  if (payload.expectedSeq !== previous.seq) return { error: "STALE_SEQ" };
  let certified: number | null;
  // A publication belongs to one completed ruling, not to all later turns.
  delete state.notice;
  if (payload.op === "resolve") {
    if (Object.keys(payload).length !== 5 || !channel(payload.choice)) return { error: "INVALID_INPUT" };
    if (!pending || payload.intentSeq !== pending.intentSeq) return { error: "STALE_INTENT" };
    if (nowMs >= timer.dueMs) return { error: "EXPIRED" };
    certified = payload.choice;
  } else if (payload.op === "publish") {
    if (!pending || payload.intentSeq !== pending.intentSeq) return { error: "STALE_INTENT" };
    if (nowMs >= timer.dueMs) return { error: "EXPIRED" };
    if (!record(payload.public) || !channel(payload.public.channel) || !record(payload.private))
      return { error: "INVALID_INPUT" };
    certified = payload.public.channel;
    const tokens: string[] = [];
    for (const recipient of seats) {
      const data = payload.private[recipient];
      if (!record(data) || typeof data.token !== "string" || !id(data.token))
        return { error: "INVALID_INPUT" };
      tokens.push(data.token);
    }
    state.notice = { channel: certified, tokens };
  } else if (payload.op === "timer") {
    if (Object.keys(payload).length !== 4 || payload.timerId !== timer.timerId) return { error: "STALE_TIMER" };
    if (nowMs < timer.dueMs) return { error: "TOO_EARLY" };
    certified = pending?.choice ?? null;
  } else return { error: "INVALID_INPUT" };
  const refereeV1 = settled.length === 3 ? { pending: null, timer: null } : nextTurn();
  return frame({ ...state, settled: [...settled, certified], refereeV1 }, payload.op);
}
