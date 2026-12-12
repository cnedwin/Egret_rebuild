// SPDX-License-Identifier: Apache-2.0
import type { BuzzerView } from "../rules/index.ts";
import { createClock } from "./bounds.ts";

type Cue = "opening" | "question" | "winner";
type Tone = "plain" | "upbeat";
type ToneSignal = typeof globalThis extends { AbortController: new () => { signal: infer S } }
  ? S : { readonly aborted: boolean };

export interface GameHostOptions {
  /** Replace the current line of plain text. */
  readonly announce: (line: string) => void;
  readonly language?: "en" | "zh-CN";
  readonly chooseTone?: (cue: Cue, signal: ToneSignal) => Tone | Promise<Tone>;
  readonly timeoutMs?: number;
}

function describe(view: BuzzerView, zh: boolean): [Cue, string] {
  const { game, seat, phase, round, question, winner, targetScore } = view;
  if (game !== "buzzer" || seat !== "spectator" || !Number.isSafeInteger(round) || round < 0) {
    throw new Error("INVALID_SPECTATOR_VIEW");
  }
  if (phase === "waiting" && round === 0 && Number.isInteger(targetScore) && targetScore >= 1 && targetScore <= 100) {
    return ["opening", zh ? `抢答准备，先得 ${targetScore} 分者获胜。` : `First to ${targetScore} wins.`];
  }
  if (phase === "playing" && round > 0 && typeof question === "string" && /^\d{1,2} \+ \d{1,2} = \?$/.test(question)) {
    const start = round === 1 ? (zh ? "抢答开始！" : "Game on! ") : "";
    return ["question", start + (zh ? `第 ${round} 题，${question}` : `Question ${round}. ${question}`)];
  }
  if (phase === "finished" && round > 0 && typeof winner === "string" && /^(?:p(?:[1-9]|1[0-6])|team[AB])$/.test(winner)) {
    return ["winner", zh ? `${winner} 获胜！` : `${winner} wins!`];
  }
  throw new Error("INVALID_SPECTATOR_VIEW");
}

/** Create once per match. The model gets an event category, never a view or the announcement. */
export function createGameHost({ announce, language, chooseTone, timeoutMs = 250 }: GameHostOptions) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2000) throw new Error("INVALID_TIMEOUT");
  const zh = language === "zh-CN";
  const upbeat = zh ? { opening: "准备好了吗？", question: "开动脑筋！", winner: "精彩！" }
    : { opening: "Ready? ", question: "Think fast! ", winner: "Well played! " };
  const { AbortController, setTimeout, clearTimeout } = globalThis as {
    AbortController?: new () => { signal: ToneSignal; abort(): void };
    setTimeout?: (callback: () => void, ms: number) => unknown;
    clearTimeout?: (id: unknown) => void;
  };
  const clock = createClock();
  type Announcement = { round: number; cue: Cue; cancel?: () => void };
  let current: Announcement | null | undefined;

  async function update(view: BuzzerView) {
    const prior = current;
    if (prior === null || prior?.cue === "winner") return;
    const [cue, line] = describe(view, zh);
    if (prior && (view.round < prior.round || (view.round === prior.round && cue === prior.cue))) return;
    const next: Announcement = { round: view.round, cue };
    current = next;
    prior?.cancel?.();
    if (current !== next) return;
    announce(line);
    if (current !== next || !chooseTone || !AbortController || !setTimeout || !clearTimeout) return;

    const controller = new AbortController();
    const deadline = clock() + timeoutMs;
    let timer: unknown;
    const stop = new Promise<null>(resolve => {
      next.cancel = () => { resolve(null); controller.abort(); };
      timer = setTimeout(next.cancel, timeoutMs);
    });
    let tone;
    try {
      tone = await Promise.race([stop, chooseTone(cue, controller.signal)]);
    } catch {
      return;
    } finally {
      clearTimeout(timer);
      delete next.cancel;
    }
    if (current === next && tone === "upbeat" && clock() < deadline) announce(upbeat[cue] + line);
  }

  function dispose() {
    const prior = current;
    current = null;
    prior?.cancel?.();
  }

  return Object.freeze({ update, dispose });
}
