// SPDX-License-Identifier: Apache-2.0
// Standalone replacement for rules/quest.ts in the four-seat density fixture.
// A match has eight hands. Only a matching system resolution advances play.
const seats = ["p1", "p2", "p3", "p4"] as const;
const decisions = 8 * seats.length;
type Seat = typeof seats[number];
type Fields = Readonly<Record<string, unknown>>;
type Context = { nowMs: number; seq: string; seed: number; config: Fields };
type Intent = { seat: Seat; choice: number; intentSeq: string };
type State = {
  seq: string;
  nowMs: number;
  seed: number;
  started: boolean;
  bots: Seat[];
  markers: (string | null)[];
  rulings: { choice: number; requestId: string }[];
  refereeV1: { pending: Intent | null; timer: null };
};

function record(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function member(value: unknown): value is Seat {
  return seats.some(seat => seat === value);
}
function natural(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function choice(value: unknown): value is number {
  return natural(value) && value < 4;
}
function marker(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{32}$/.test(value);
}
function requestId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}
function sequence(value: unknown): value is string {
  return typeof value === "string" && /^[1-9][0-9]{0,19}$/.test(value) &&
    (value.length < 20 || value <= "18446744073709551615");
}

function valid(s: unknown, ctx: Context): s is State {
  if (!record(s) || !sequence(s.seq) || BigInt(s.seq) + 1n !== BigInt(ctx.seq) ||
      !natural(s.nowMs) || s.nowMs > ctx.nowMs || s.seed !== ctx.seed || typeof s.started !== "boolean" ||
      !Array.isArray(s.bots) || !s.bots.every(member) || new Set(s.bots).size !== s.bots.length ||
      !Array.isArray(s.markers) || s.markers.length !== seats.length ||
      !Array.isArray(s.rulings) || s.rulings.length > decisions ||
      !record(s.refereeV1) || s.refereeV1.timer !== null) return false;
  const ids = new Set<string>();
  for (const r of s.rulings) {
    if (!record(r) || !choice(r.choice) || !requestId(r.requestId) || ids.has(r.requestId)) return false;
    ids.add(r.requestId);
  }
  const count = s.rulings.length;
  const { pending } = s.refereeV1;
  if (!s.started && (count !== 0 || pending !== null)) return false;
  if (pending !== null && (count === decisions || !record(pending) || Object.keys(pending).length !== 3 ||
      pending.seat !== seats[count % seats.length] || !choice(pending.choice) ||
      !sequence(pending.intentSeq) || BigInt(pending.intentSeq) > BigInt(s.seq) ||
      BigInt(pending.intentSeq) < BigInt(3 + 2 * count))) return false;
  if (BigInt(s.seq) < BigInt(1 + Number(s.started) + 2 * count + Number(pending !== null))) return false;
  const submitted = count + Number(pending !== null);
  const seen = new Set<string>();
  for (let i = 0; i < seats.length; i++) {
    const value: unknown = s.markers[i];
    if (i >= submitted) {
      if (value !== null) return false;
    } else {
      if (!marker(value) || seen.has(value)) return false;
      seen.add(value);
    }
  }
  return true;
}

// Rebuild the same 128-card permutation from the initial seed on every call.
// Four consecutive cards per decision, with no shared worker or room state.
function deal(seed: number) {
  const deck = Array.from({ length: decisions * 4 }, (_, i) => i);
  let word = (seed ^ Math.imul(Math.floor(seed / 0x100000000), 0x9e3779b9)) >>> 0;
  for (let i = deck.length - 1; i > 0; --i) {
    word = (Math.imul(word, 1664525) + 1013904223) >>> 0;
    const j = Math.floor(word * (i + 1) / 0x100000000);
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  return deck;
}

function frame(state: State, type: string) {
  const { nowMs, bots, markers, rulings, refereeV1: { pending } } = state;
  const phase = !state.started ? "waiting" : rulings.length === decisions ? "finished" : "playing";
  const round = Math.min(rulings.length + 1, decisions);
  const turn = seats[(round - 1) % seats.length]!;
  const hand = Math.ceil(round / seats.length);
  const deck = deal(state.seed);
  const scores = { p1: 0, p2: 0, p3: 0, p4: 0 };
  // Card IDs are private. The selected card earns its rank (1..8).
  rulings.forEach((r, i) => {
    scores[seats[i % seats.length]!] += 1 + deck[4 * i + r.choice]! % 8;
  });
  const winner = phase === "finished" ? seats.reduce((a, b) => scores[b] > scores[a] ? b : a) : null;
  const board = { game: "quest", phase, nowMs, bots: [...bots], scores, winner, round, hand, turn,
    awaitingRuling: pending !== null, dueMs: null };
  const views = Object.fromEntries([...seats, "spectator" as const].map((seat, i) => {
    const active = phase === "playing" && !pending && seat === turn && !bots.includes(turn);
    const start = phase === "waiting" && seat === "p1" && !bots.includes(seat);
    const offset = ((hand - 1) * seats.length + i) * 4;
    const personal = seat === "spectator" ? {} : { private: {
      hand: deck.slice(offset, offset + 4), marker: markers[i],
      submitted: pending?.seat === seat ? pending.choice : null,
    } };
    return [seat, { ...board, seat, ...personal, actions: start ? ["start"] : active ? ["choose"] : [],
      choices: active ? [0, 1, 2, 3].map(choice => ({ choice })) : [] }];
  }));
  return { state, views, events: [{ type }], ...(winner && { winner }) };
}

export function evaluateQuest(previous: unknown, input: unknown, ctx: Context) {
  const { nowMs, seq, seed, config } = ctx;
  if (!record(config) || config.playerCount !== 4 || config.minPlayers !== 4 || config.teamCount !== 0 ||
      config.fullRounds !== true || config.turnLimit !== decisions || config.lampMs !== 8000)
    return { error: "INVALID_CONFIG" };
  if (!sequence(seq) || !natural(nowMs) || !natural(seed)) return { error: "INVALID_CONTEXT" };
  if (!record(input) || Object.keys(input).length !== 3) return { error: "INVALID_INPUT" };
  const { type, seat, payload } = input;
  if (type === "choose" || type === "start" ? !member(seat) : seat !== "system") return { error: "FORBIDDEN" };
  const empty = payload === null || (record(payload) && !Object.keys(payload).length);
  if (type === "init") {
    if (previous !== null || !empty || seq !== "1") return { error: "INVALID_STATE" };
    return frame({ seq, nowMs, seed, started: false, bots: [], markers: seats.map(() => null),
      rulings: [], refereeV1: { pending: null, timer: null } }, "init");
  }
  if (!valid(previous, ctx)) return { error: "INVALID_STATE" };
  const { bots, markers, rulings, refereeV1: { pending } } = previous;
  const state = { ...previous, seq, nowMs };
  if (type === "tick") return { error: "IDLE" };
  if (type === "control") {
    if (!record(payload) || Object.keys(payload).length !== 2 || !member(payload.seat) ||
        typeof payload.bot !== "boolean") return { error: "INVALID_INPUT" };
    return frame({ ...state, bots: seats.filter(s => s === payload.seat ? payload.bot : bots.includes(s)) }, "control");
  }
  if (type === "start") {
    if (seat !== "p1" || bots.includes(seat)) return { error: "FORBIDDEN" };
    if (!empty) return { error: "INVALID_INPUT" };
    if (previous.started) return { error: "ALREADY_STARTED" };
    return frame({ ...state, started: true }, "start");
  }
  if (!previous.started) return { error: "NOT_STARTED" };
  if (rulings.length === decisions) return { error: "FINISHED" };
  if (type === "choose") {
    const index = rulings.length % seats.length;
    const actor = seats[index]!;
    if (seat !== actor || bots.includes(actor)) return { error: "NOT_YOUR_TURN" };
    if (pending) return { error: "LOCKED" };
    if (!record(payload) || Object.keys(payload).length !== 2 ||
        !choice(payload.choice) || !marker(payload.marker)) return { error: "INVALID_INPUT" };
    const bound = markers[index];
    if (bound === null ? markers.includes(payload.marker) : bound !== payload.marker)
      return { error: "INVALID_INPUT" };
    const next = [...markers];
    next[index] = payload.marker;
    const intent = { seat: actor, choice: payload.choice, intentSeq: seq };
    return frame({ ...state, markers: next, refereeV1: { pending: intent, timer: null } }, "intent");
  }
  if (type !== "referee" || !record(payload) || payload.op !== "resolve" ||
      Object.keys(payload).length !== 5 || !requestId(payload.requestId) || !choice(payload.choice))
    return { error: "INVALID_INPUT" };
  if (payload.expectedSeq !== previous.seq) return { error: "STALE_SEQ" };
  if (!pending || payload.intentSeq !== pending.intentSeq) return { error: "STALE_INTENT" };
  if (payload.choice !== pending.choice) return { error: "INVALID_INPUT" };
  if (rulings.some(r => r.requestId === payload.requestId)) return { error: "REQUEST_CONFLICT" };
  const ruling = { choice: pending.choice, requestId: payload.requestId };
  return frame({ ...state, rulings: [...rulings, ruling], refereeV1: { pending: null, timer: null } }, "resolve");
}
