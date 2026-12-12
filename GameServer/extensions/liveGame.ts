// SPDX-License-Identifier: Apache-2.0
import { createClock, identity } from "./bounds.ts";

const seats = ["p1", "p2", "p3", "p4", "p5", "p6", "p7"] as const;
const maxVotes = 10_000;

export interface LiveGameOptions {
  readonly hostId: string;
  readonly playerIds: readonly string[];
  readonly now?: () => number;
}

interface Poll {
  round: number;
  deadlineMs: number;
  options: readonly string[];
  counts: number[];
  voters: Set<string>;
  replies: (string | null)[];
}

function text(value: string, limit: number): string {
  if (typeof value !== "string" || value.length > limit || !value.trim() || /[\x00-\x1f\x7f]/.test(value)) {
    throw new Error("INVALID_TEXT");
  }
  return value.trim();
}

/** Bind authenticated identities in a trusted adapter. Expose only the resulting seat or vote port. */
export function createLiveGame({ hostId, playerIds, now }: LiveGameOptions) {
  if (!Array.isArray(playerIds) || playerIds.length !== seats.length) throw new Error("INVALID_ROSTER");
  const tableIds = [hostId, ...playerIds].map(identity);
  if (new Set(tableIds).size !== seats.length + 1) throw new Error("INVALID_ROSTER");
  const clock = createClock(now);
  let message = "";
  let poll: Poll | undefined;

  function closed(current: Poll): boolean {
    if (clock() < current.deadlineMs) return false;
    current.voters.clear();
    return true;
  }

  function active(round: number): Poll {
    if (!poll || poll.round !== round) throw new Error("INVALID_ROUND");
    if (closed(poll)) throw new Error("POLL_CLOSED");
    return poll;
  }

  function view() {
    const current = poll && Object.freeze({
      round: poll.round, deadlineMs: poll.deadlineMs, options: poll.options,
      counts: closed(poll) ? Object.freeze([...poll.counts]) : null,
    });
    return Object.freeze({ message, poll: current ?? null });
  }

  function table(id: string) {
    const index = tableIds.indexOf(identity(id));
    if (index === 0) return Object.freeze({
      seat: "host" as const,
      view: () => Object.freeze({ ...view(), replies: Object.freeze([...(poll?.replies ?? [])]) }),
      announce(value: string) { message = text(value, 280); },
      startPoll(labels: readonly string[], durationMs: number) {
        if (poll && !closed(poll)) throw new Error("POLL_OPEN");
        if (!Array.isArray(labels) || labels.length < 2 || labels.length > 8 ||
            !Number.isSafeInteger(durationMs) || durationMs < 1 || durationMs > 60_000) {
          throw new Error("INVALID_POLL");
        }
        const options = Array.from(labels, label => text(label, 64));
        if (new Set(options).size !== options.length) throw new Error("INVALID_POLL");
        poll = {
          round: (poll?.round ?? 0) + 1, deadlineMs: clock() + durationMs,
          options: Object.freeze(options), counts: options.map(() => 0),
          voters: new Set(), replies: seats.map(() => null),
        };
        return poll.round;
      },
    });

    const seat = seats[index - 1];
    if (!seat) throw new Error("FORBIDDEN");
    return Object.freeze({
      seat,
      view: () => Object.freeze({ ...view(), reply: poll?.replies[index - 1] ?? null }),
      reply(round: number, value: string) {
        const current = active(round);
        if (current.replies[index - 1] !== null) throw new Error("ALREADY_REPLIED");
        current.replies[index - 1] = text(value, 280);
      },
    });
  }

  function votes(id: string) {
    if (tableIds.includes(identity(id))) throw new Error("FORBIDDEN");
    return Object.freeze({
      vote(round: number, choice: number) {
        const current = active(round);
        const count = Number.isInteger(choice) ? current.counts[choice] : undefined;
        if (count === undefined) throw new Error("INVALID_CHOICE");
        if (current.voters.has(id)) throw new Error("ALREADY_VOTED");
        if (current.voters.size >= maxVotes) throw new Error("POLL_FULL");
        current.voters.add(id);
        current.counts[choice] = count + 1;
      },
    });
  }

  return Object.freeze({ table, spectator: Object.freeze({ view }), votes });
}
