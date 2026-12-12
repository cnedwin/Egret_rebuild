// SPDX-License-Identifier: Apache-2.0
import type { BuzzerViewer, GameRules, Rejection, Transition, Viewer } from "./GameRules.ts";
import { buzzerRules, buzzerSeats, isBuzzerState } from "./buzzer.ts";
import type { BuzzerState, BuzzerView } from "./buzzer.ts";
import { dribbleRules, isDribbleState } from "./dribble.ts";
import type { DribbleState, DribbleView } from "./dribble.ts";
import { fireflyRules, isFireflyState } from "./firefly.ts";
import type { FireflyState, FireflyView } from "./firefly.ts";
import { evaluateQuest } from "./quest.ts";
import { isContext, isRecord, parseInput } from "./input.ts";

export type { BuzzerState, BuzzerView, DribbleState, DribbleView, FireflyState, FireflyView };
export type {
  BuzzerInput, BuzzerSeat, BuzzerTeam, BuzzerViewer, DribbleInput, FireflyInput, GameRules, MatchEvent, PlayerSeat,
  StepContext, Transition, Viewer,
} from "./GameRules.ts";
export { buzzerRules, chooseBuzzerAction } from "./buzzer.ts";
export { dribbleRules } from "./dribble.ts";
export { fireflyRules } from "./firefly.ts";
export { chooseFireflyAction } from "./agents/firefly.ts";

type Evaluation<State, View> = Rejection | (Exclude<Transition<State>, Rejection> & {
  readonly views: State extends BuzzerState
    ? Readonly<Partial<Record<BuzzerViewer, View>>> : Readonly<Record<Viewer, View>>;
});

function project<State extends DribbleState | FireflyState, Input, View>(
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
  ReturnType<typeof evaluateQuest> | Evaluation<BuzzerState, BuzzerView> | Evaluation<DribbleState, DribbleView> | Evaluation<FireflyState, FireflyView> {
  if (!isRecord(request)) return { error: "INVALID_INPUT" };
  const { game, state, ctx } = request;
  if (!isContext(ctx)) return { error: "INVALID_CONTEXT" };
  if (game === "quest") return evaluateQuest(state, request.input, ctx);
  if (game === "buzzer") {
    if (state !== null && !isBuzzerState(state, ctx.config)) return { error: "INVALID_STATE" };
    const count = state?.options.playerCount;
    const input = count === undefined ? parseInput(request.input) : parseInput(request.input, buzzerSeats(count));
    if ("error" in input) return input;
    if (input.type === "move" || input.type === "light") return { error: "INVALID_INPUT" };
    const result = buzzerRules.step(state, input, ctx);
    if ("error" in result) return result;
    const views: Partial<Record<BuzzerViewer, BuzzerView>> = {};
    for (const seat of buzzerSeats(result.state.options.playerCount)) views[seat] = buzzerRules.view(result.state, seat);
    views.spectator = buzzerRules.view(result.state, "spectator");
    return { ...result, views };
  }
  const input = parseInput(request.input);
  if ("error" in input) return input;
  switch (game) {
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
