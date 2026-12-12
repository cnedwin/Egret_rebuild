// SPDX-License-Identifier: Apache-2.0
import type { GameRules, Rejection, Transition, Viewer } from "./GameRules.ts";
import { buzzerRules, isBuzzerState } from "./buzzer.ts";
import type { BuzzerState, BuzzerView } from "./buzzer.ts";
import { dribbleRules, isDribbleState } from "./dribble.ts";
import type { DribbleState, DribbleView } from "./dribble.ts";
import { fireflyRules, isFireflyState } from "./firefly.ts";
import type { FireflyState, FireflyView } from "./firefly.ts";
import { isContext, isRecord, parseInput } from "./input.ts";

export type { BuzzerState, BuzzerView, DribbleState, DribbleView, FireflyState, FireflyView };
export type {
  BuzzerInput, DribbleInput, FireflyInput, GameRules, MatchEvent, PlayerSeat, StepContext, Transition, Viewer,
} from "./GameRules.ts";
export { buzzerRules, chooseBuzzerAction } from "./buzzer.ts";
export { dribbleRules } from "./dribble.ts";
export { fireflyRules } from "./firefly.ts";
export { chooseFireflyAction } from "./agents/firefly.ts";

type Evaluation<State, View> = Rejection | (Exclude<Transition<State>, Rejection> & {
  readonly views: Readonly<Record<Viewer, View>>;
});

function project<State, Input, View>(
  rules: GameRules<State, Input, View>,
  result: Transition<State>,
): Evaluation<State, View> {
  if ("error" in result) return result;
  const read = (seat: Viewer): View => rules.view(result.state, seat);
  return {
    ...result,
    views: { p1: read("p1"), p2: read("p2"), p3: read("p3"), p4: read("p4"), spectator: read("spectator") },
  };
}

/** IPC adapter. Only a trusted host can supply the seat, state or clock. */
export function evaluate(request: unknown):
  Evaluation<BuzzerState, BuzzerView> | Evaluation<DribbleState, DribbleView> | Evaluation<FireflyState, FireflyView> {
  if (!isRecord(request)) return { error: "INVALID_INPUT" };
  const { game, state, ctx } = request;
  if (!isContext(ctx)) return { error: "INVALID_CONTEXT" };
  const input = parseInput(request.input);
  if ("error" in input) return input;
  switch (game) {
    case "buzzer":
      if (state !== null && !isBuzzerState(state)) return { error: "INVALID_STATE" };
      if (input.type === "move" || input.type === "light") return { error: "INVALID_INPUT" };
      return project(buzzerRules, buzzerRules.step(state, input, ctx));
    case "dribble":
      if (state !== null && !isDribbleState(state)) return { error: "INVALID_STATE" };
      if (input.type === "buzz" || input.type === "answer" || input.type === "bot" || input.type === "light") return { error: "INVALID_INPUT" };
      return project(dribbleRules, dribbleRules.step(state, input, ctx));
    case "firefly":
      if (state !== null && !isFireflyState(state)) return { error: "INVALID_STATE" };
      if (input.type === "buzz" || input.type === "answer" || input.type === "bot" || input.type === "move") return { error: "INVALID_INPUT" };
      return project(fireflyRules, fireflyRules.step(state, input, ctx));
    default:
      return { error: "INVALID_INPUT" };
  }
}
