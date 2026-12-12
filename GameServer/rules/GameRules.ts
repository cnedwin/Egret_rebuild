// SPDX-License-Identifier: Apache-2.0

/** One trusted, ordered input produces a candidate. The room owner alone can commit it. */
export interface GameRules<State, Input, View, Audience extends string = Viewer> {
  readonly step: (state: Readonly<State> | null, input: Input, ctx: StepContext) => Transition<State>;
  readonly view: (state: Readonly<State>, seat: Audience) => View;
}

export type HumanSeat = "p1" | "p2";
export type PlayerSeat = HumanSeat | "p3" | "p4";
export type Viewer = PlayerSeat | "spectator";
export type BuzzerSeat = PlayerSeat | "p5" | "p6" | "p7" | "p8" | "p9" | "p10" |
  "p11" | "p12" | "p13" | "p14" | "p15" | "p16";
export type BuzzerTeam = "teamA" | "teamB";
export type BuzzerViewer = BuzzerSeat | "spectator";
export type Phase = "waiting" | "playing" | "finished";
export type Winner = PlayerSeat | "team";

export interface StepContext {
  readonly seq: string;
  readonly nowMs: number;
  readonly seed: number;
  readonly config: Readonly<Record<string, unknown>>;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export type ControlInput<S extends BuzzerSeat = HumanSeat> = {
  readonly seat: "system";
  readonly type: "control";
  readonly payload: { readonly seat: S; readonly bot: boolean };
};

export type RoomInput<S extends BuzzerSeat = HumanSeat> =
  | { readonly type: "init"; readonly seat: "system" }
  | { readonly type: "tick"; readonly seat: "system" }
  | { readonly type: "start"; readonly seat: "p1" }
  | ControlInput<S>;

export type BuzzerInput<S extends BuzzerSeat = BuzzerSeat> =
  | RoomInput<S>
  | { readonly seat: "system"; readonly type: "bot"; readonly payload:
      | { readonly seat: S; readonly type: "buzz" }
      | { readonly seat: S; readonly type: "answer"; readonly choice: number } }
  | { readonly type: "buzz"; readonly seat: BuzzerSeat }
  | { readonly type: "answer"; readonly seat: BuzzerSeat; readonly payload: { readonly choice: number } };

export type DribbleInput =
  | RoomInput
  | { readonly type: "move"; readonly seat: HumanSeat; readonly payload: Point };

export type FireflyInput =
  | RoomInput
  | { readonly type: "light"; readonly seat: HumanSeat; readonly payload: { readonly count: number } };

export interface MatchState<S extends string = PlayerSeat, W extends string = Winner> {
  readonly game: "buzzer" | "dribble" | "firefly" | "quest";
  readonly phase: Phase;
  readonly nowMs: number;
  readonly bots: readonly S[];
  readonly winner: W | null;
}

export interface MatchView<S extends string = PlayerSeat, W extends string = Winner> extends MatchState<S, W> {
  readonly seat: S | "spectator";
  readonly actions: readonly string[];
}

export type RuleError =
  | "INVALID_INPUT" | "INVALID_CONTEXT" | "INVALID_STATE" | "INVALID_CONFIG"
  | "FORBIDDEN" | "IDLE" | "NOT_STARTED" | "ALREADY_STARTED" | "FINISHED"
  | "EXPIRED" | "BUZZ_TAKEN" | "LOCKED" | "NOT_HOLDER"
  | "NOT_YOUR_TURN" | "INVALID_COUNT" | "REPEATED_COUNT";

export interface Rejection {
  readonly error: RuleError;
}

export interface MatchEvent<S extends string = PlayerSeat> {
  readonly type: string;
  readonly seat?: S;
  readonly round?: number;
  readonly tick?: number;
  readonly bot?: boolean;
}

export type Transition<State> = Rejection | {
  readonly state: State;
  readonly events: readonly MatchEvent<State extends MatchState<infer S, string> ? S : PlayerSeat>[];
  readonly winner?: State extends MatchState<string, infer W> ? W : Winner;
};
