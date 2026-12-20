// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from 'node:crypto';

function check(ok, code) {
  if (!ok) throw new Error(code);
}

// One trusted writer per room. Actor IDs come from the lobby's authenticated sessions.
export class Table {
  #roomId;
  #owner;
  #seats;
  #admin;
  #pending = new Map();
  #bookings = [];
  #next = 1;
  #previous;
  #closed = new Set();
  #opening;
  #active;
  #closing;
  #busy = false;

  constructor({ roomId, owner, players = 2, admin }) {
    check(typeof roomId === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(roomId), 'INVALID_ROOM');
    check(typeof owner === 'string' && owner && Number.isInteger(players) && players >= 2 && players <= 16,
      'INVALID_TABLE');
    this.#roomId = roomId;
    this.#owner = owner;
    this.#seats = Array.from({ length: players }, (_, i) => 'p' + (i + 1));
    this.#admin = admin;
  }

  #boundary() {
    check(!this.#active && !this.#opening, 'ROSTER_LOCKED');
  }

  request(player, { seat, first, last = first, substitute = false }) {
    this.#boundary();
    check(typeof player === 'string' && player && player !== this.#owner, 'INVALID_PLAYER');
    check(this.#seats.includes(seat) && seat !== 'p1', 'INVALID_SEAT');
    check(Number.isSafeInteger(first) && Number.isSafeInteger(last) && first >= this.#next && last >= first,
      'INVALID_RANGE');
    check(typeof substitute === 'boolean' && (!substitute || first === last), 'ONE_GAME_ONLY');
    const repeated = [...this.#pending.values()].find(r => r.player === player && r.seat === seat &&
      r.first === first && r.last === last && r.substitute === substitute);
    if (repeated) return repeated;
    const request = Object.freeze({ id: randomUUID(), player, seat, first, last, substitute });
    check(this.#pending.size < 128, 'APPLICATION_QUEUE_FULL');
    this.#pending.set(request.id, request);
    return request;
  }

  dismiss(actor, id) {
    this.#boundary();
    const request = this.#pending.get(id);
    check(request, 'STALE_REQUEST');
    check(actor === this.#owner || actor === request.player, 'NOT_AUTHORIZED');
    this.#pending.delete(id);
  }

  approve(actor, id) {
    check(actor === this.#owner, 'OWNER_ONLY');
    this.#boundary();
    const r = this.#pending.get(id);
    check(r, 'STALE_REQUEST');
    const overlap = this.#bookings.filter(b => b.first <= r.last && r.first <= b.last);
    check(!overlap.some(b => b.player === r.player), 'PLAYER_BUSY');
    const held = overlap.filter(b => b.seat === r.seat);
    if (r.substitute) {
      check(held.some(b => !b.substitute), 'NO_RESERVATION');
      check(!held.some(b => b.substitute), 'SEAT_BUSY');
    } else {
      check(!held.length, 'SEAT_BUSY');
    }
    check(this.#bookings.length < 256, 'BOOKING_LIMIT');
    this.#bookings.push(r);
    this.#pending.delete(id);
  }

  async open(actor, number) {
    check(actor === this.#owner, 'OWNER_ONLY');
    check(number === this.#next && !this.#active && !this.#busy, 'NOT_NEXT');
    if (!this.#opening) {
      const roster = new Map([['p1', this.#owner]]);
      for (const b of this.#bookings) {
        // A substitute always follows its underlying reservation in approval order.
        if (b.first <= number && number <= b.last) roster.set(b.seat, b.player);
      }
      check(roster.size === this.#seats.length, 'MISSING_PLAYER');
      this.#pending.clear();
      const body = { roomId: this.#roomId, requestId: randomUUID(),
        room: { playerCount: roster.size, minPlayers: roster.size } };
      if (this.#previous) body.previousGeneration = this.#previous;
      this.#opening = { roster, body };
    }
    // A lost reply must not allow a different roster or requestId on retry.
    this.#busy = true;
    try {
      const { roster, body } = this.#opening;
      const { roomId, generation } = await this.#admin('open', body);
      check(roomId === this.#roomId && typeof generation === 'string' && generation &&
        !this.#closed.has(generation), 'INVALID_GENERATION');
      const match = Object.freeze({ generation, number });
      this.#active = { roomId, match, roster };
      this.#opening = undefined;
      return match;
    } finally {
      this.#busy = false;
    }
  }

  #current(match) {
    check(this.#active && this.#active.match === match && !this.#closing, 'STALE_MATCH');
    return this.#active;
  }

  #seat(player, match) {
    const { roster } = this.#current(match);
    const seat = this.#seats.find(s => roster.get(s) === player);
    check(seat, 'NOT_SEATED');
    return seat;
  }

  async grant(player, match) {
    const seat = this.#seat(player, match);
    const roomId = this.#roomId;
    const { generation } = match;
    const { grant } = await this.#admin('grant', { roomId, generation, seat });
    this.#current(match); // A delayed reply may arrive after close.
    check(typeof grant === 'string' && grant, 'INVALID_GRANT');
    return { roomId, generation, seat, grant };
  }

  async status(match) {
    this.#current(match);
    const result = await this.#admin('status', { roomId: this.#roomId, generation: match.generation });
    this.#current(match);
    return result;
  }

  // Display only. EGS decides when control changes. Absence never releases a seat.
  control(player, match, online, snapshot) {
    const seat = this.#seat(player, match);
    check(snapshot.roomId === this.#roomId && snapshot.matchId === match.generation, 'STALE_VIEW');
    if (snapshot.view.bots.includes(seat)) return 'egs';
    return online ? 'player' : 'grace';
  }

  async close(actor, match, reason, expectedSeq) {
    check(actor === this.#owner, 'OWNER_ONLY');
    check(this.#active && this.#active.match === match, 'STALE_MATCH');
    check(reason === 'settled' || reason === 'dissolved', 'INVALID_REASON');
    check(!this.#busy && (!this.#closing || this.#closing.reason === reason && this.#closing.expectedSeq === expectedSeq), 'CLOSING');
    const { generation } = match;
    this.#closing = { reason, expectedSeq };
    this.#busy = true;
    try {
      await this.#admin('close', { roomId: this.#roomId, generation, reason,
        ...(expectedSeq === undefined ? {} : { expectedSeq }) });
      // The host owns the authoritative generation check. Keep only recent
      // responses here as a local sanity check, never the entire table history.
      this.#closed.add(generation);
      if (this.#closed.size > 64) this.#closed.delete(this.#closed.values().next().value);
      this.#previous = generation;
      this.#next++;
      this.#bookings = this.#bookings.filter(b => b.last >= this.#next);
      this.#active = this.#closing = undefined;
    } catch (error) {
      // Explicit rejections permit a fresh status read. A lost response may have
      // committed the close, so keep the roster locked for an identical retry.
      if ([400, 409, 422].includes(error.status)) this.#closing = undefined;
      throw error;
    } finally {
      this.#busy = false;
    }
  }
}
