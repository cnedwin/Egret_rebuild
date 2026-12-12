// SPDX-License-Identifier: Apache-2.0

/** One trusted, ordered input produces a candidate. The room owner alone can commit it. */
export interface GameRules<State, Input, View> {
  readonly step: (state: Readonly<State> | null, input: Input, ctx: StepContext) => Transition<State>;
  readonly view: (state: Readonly<State>, seat: Viewer) => View;
}

export type HumanSeat = "p1" | "p2";
export type PlayerSeat = HumanSeat | "p3" | "p4";
export type Viewer = PlayerSeat | "spectator";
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

export type ControlInput = {
  readonly seat: "system";
  readonly type: "control";
  readonly payload: { readonly seat: HumanSeat; readonly bot: boolean };
};

export type RoomInput =
  | { readonly type: "init"; readonly seat: "system" }
  | { readonly type: "tick"; readonly seat: "system" }
  | { readonly type: "start"; readonly seat: "p1" }
  | ControlInput;

export type BuzzerInput =
  | RoomInput
  | { readonly seat: "system"; readonly type: "bot"; readonly payload:
      | { readonly seat: HumanSeat; readonly type: "buzz" }
      | { readonly seat: HumanSeat; readonly type: "answer"; readonly choice: number } }
  | { readonly type: "buzz"; readonly seat: PlayerSeat }
  | { readonly type: "answer"; readonly seat: PlayerSeat; readonly payload: { readonly choice: number } };

export type DribbleInput =
  | RoomInput
  | { readonly type: "move"; readonly seat: HumanSeat; readonly payload: Point };

export type FireflyInput =
  | RoomInput
  | { readonly type: "light"; readonly seat: HumanSeat; readonly payload: { readonly count: number } };

export interface MatchState {
  readonly game: "buzzer" | "dribble" | "firefly";
  readonly phase: Phase;
  readonly nowMs: number;
  readonly bots: readonly PlayerSeat[];
  readonly winner: Winner | null;
}

export interface MatchView extends MatchState {
  readonly seat: Viewer;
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

export interface MatchEvent {
  readonly type: string;
  readonly seat?: PlayerSeat;
  readonly round?: number;
  readonly tick?: number;
  readonly bot?: boolean;
}

export type Transition<State> = Rejection | {
  readonly state: State;
  readonly events: readonly MatchEvent[];
  readonly winner?: Winner;
};
