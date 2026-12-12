// SPDX-License-Identifier: Apache-2.0
import type { FireflyInput } from "../GameRules.ts";
import type { FireflyView } from "../firefly.ts";
import { fireflyCounts } from "../fireflyCounts.ts";

export type FireflyStrategy = "lowest" | "highest" | "winning";
export const preference: FireflyStrategy = "highest";

type Action = Extract<FireflyInput, { type: "light" }>;

// The bot sees only its seat's choices and public rules. Cache at most 48 × 4
// positions for this decision. A fresh cache keeps rooms and variants independent.
function winningCount(view: FireflyView): number | undefined {
  const memo = new Map<number, boolean>();
  function canWin(remaining: number, last: number): boolean {
    if (remaining === 0) return view.misere;
    const key = remaining * (view.maxStep + 1) + last;
    const known = memo.get(key);
    if (known !== undefined) return known;
    const win = fireflyCounts(remaining, view.maxStep, view.noRepeat, last)
      .some(count => !canWin(remaining - count, count));
    memo.set(key, win);
    return win;
  }
  return view.choices.find(count => !canWin(view.length - view.lit - count, count));
}

export function chooseFireflyAction(view: FireflyView, prefer: FireflyStrategy = preference): Action | null {
  const { seat, choices } = view;
  if (seat !== view.turn || !view.actions.includes("light") || !choices.length) return null;
  const count = prefer === "lowest" ? choices[0] : prefer === "winning" ? winningCount(view) : undefined;
  return { seat, type: "light", payload: { count: count ?? choices[choices.length - 1] } };
}
