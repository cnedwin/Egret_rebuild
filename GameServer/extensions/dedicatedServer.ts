// SPDX-License-Identifier: Apache-2.0
import { createClock, identity } from "./bounds.ts";

interface Allocation {
  readonly allocationId: string;
  readonly roomId: string;
  readonly seats: readonly string[];
}

interface Receipt {
  readonly allocationId: string;
  readonly winner: string | null;
}

function randomId(): string {
  const rng = (globalThis as { crypto?: { randomUUID(): string } }).crypto;
  if (!rng?.randomUUID) throw new Error("NO_SECURE_RANDOM");
  return rng.randomUUID();
}

/** One in-memory allocation. Keep both ports on the trusted side of the connection. */
export function createDedicatedServer({ now }: { now?: () => number } = {}) {
  const clock = createClock(now);
  const pending = new Map<string, { ticket: string; expiresAtMs: number }>();
  const admitted = new Set<string>();
  let allocation: Allocation | undefined;
  let ready = false;
  let result: Receipt | null = null;

  function lookup(id: string) {
    if (!allocation || allocation.allocationId !== id) throw new Error("UNKNOWN_ALLOCATION");
    return allocation;
  }

  function checkSeat(id: string, seat: string) {
    if (!lookup(id).seats.includes(seat)) throw new Error("UNKNOWN_SEAT");
    if (!ready) throw new Error("NOT_READY");
    if (result) throw new Error("FINISHED");
    if (admitted.has(seat)) throw new Error("ALREADY_ADMITTED");
  }

  const coordinator = Object.freeze({
    request(roomId: string, seats: readonly string[]) {
      if (allocation) throw new Error("ALREADY_REQUESTED");
      if (!Array.isArray(seats) || !seats.length || seats.length > 64) throw new Error("INVALID_ROSTER");
      const roster = Array.from(seats, identity);
      if (new Set(roster).size !== roster.length) throw new Error("INVALID_ROSTER");
      allocation = Object.freeze({
        roomId: identity(roomId), seats: Object.freeze(roster), allocationId: randomId(),
      });
      return allocation;
    },
    issueTicket(allocationId: string, seat: string) {
      checkSeat(allocationId, seat);
      const grant = Object.freeze({ allocationId, seat, ticket: randomId(), expiresAtMs: clock() + 30_000 });
      pending.set(seat, grant);
      return grant;
    },
    result(allocationId: string) {
      lookup(allocationId);
      return result;
    },
  });

  const server = Object.freeze({
    ready(allocationId: string) {
      lookup(allocationId);
      if (result) throw new Error("FINISHED");
      ready = true;
    },
    admit(allocationId: string, seat: string, ticket: string) {
      checkSeat(allocationId, seat);
      const grant = pending.get(seat);
      if (!grant || grant.ticket !== ticket) throw new Error("INVALID_TICKET");
      if (clock() >= grant.expiresAtMs) throw new Error("EXPIRED");
      pending.delete(seat);
      admitted.add(seat);
    },
    reportResult(allocationId: string, winner: string | null) {
      const { seats } = lookup(allocationId);
      if (admitted.size !== seats.length) throw new Error("INCOMPLETE");
      if (winner !== null && !admitted.has(winner)) throw new Error("INVALID_WINNER");
      if (result && result.winner !== winner) throw new Error("RESULT_CONFLICT");
      return result ??= Object.freeze({ allocationId, winner });
    },
  });

  return Object.freeze({ coordinator, server });
}
