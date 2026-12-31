// SPDX-License-Identifier: Apache-2.0
import { EgretError, Event, EventDispatcher, createEventType } from './engine.mjs';

// The RSDK bootstrap can run without the browser URL constructor.
function endpoint(url, protocol, path) {
  if (typeof url !== 'string' || url.length > 280) return false;
  const match = /^(wss|https):\/\/([a-z0-9.-]{1,253})(?::([1-9][0-9]{0,4}))?\/v1\/(socket|session)$/.exec(url);
  if (!match || match[1] !== protocol || match[4] !== path || Number(match[3] ?? 443) > 65535) return false;
  return match[2].split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}

export function isNativeGameEndpoint(url) {
  return endpoint(url, 'wss', 'socket');
}

// Only application configuration can add an ingress. Keep session grants and
// socket tickets on independently configured lists, even when their hosts match.
const ticketRoutes = new WeakMap();
const canonicalUrl = value => value.replace(/^(ws:\/\/[^/]+):80\//, '$1/')
  .replace(/^((?:wss|https):\/\/[^/]+):443\//, '$1/');

function trustedUrls(url, fallbacks, valid, code) {
  if (!Array.isArray(fallbacks) || fallbacks.length > 7) throw new EgretError(code);
  const urls = [url];
  for (let i = 0; i < fallbacks.length; i++) urls.push(fallbacks[i]);
  if (!urls.every(valid)) throw new EgretError(code);
  if (urls.length === 1) return urls;
  const keys = urls.map(canonicalUrl);
  if (new Set(keys).size !== urls.length) throw new EgretError(code);
  if (typeof URL === 'function') {
    for (const key of keys) {
      let parsed;
      try { parsed = new URL(key); } catch { throw new EgretError(code); }
      if (parsed.href !== key) throw new EgretError(code);
    }
  }
  return Object.freeze(keys);
}

function localSocket(url) {
  const match = typeof url === 'string' && /^ws:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::([1-9][0-9]{0,4}))?\/v1\/socket$/.exec(url);
  return !!match && Number(match[1] ?? 80) <= 65535;
}

export function socketRoutes(url, fallbacks, native = false) {
  const valid = !native && localSocket(url) ? localSocket : isNativeGameEndpoint;
  return trustedUrls(url, fallbacks, valid, 'INVALID_SERVER_URL');
}

export const RoomEvent = Object.freeze({
  CHANGE: createEventType('roomChange'),
  STATE_CHANGE: createEventType('roomStateChange'),
  RECEIPT: createEventType('roomReceipt'),
  ERROR: createEventType('roomError')
});

const VERSION = 1;
const ROOM_OWNER = Symbol('gameClient');
const MAX_PENDING = 32;
const MAX_INBOUND_BYTES = 64 * 1024;
const MAX_OUTBOUND_BYTES = 16 * 1024;
const MAX_BUFFER = 262144;
const COMMAND_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const DIRECTION_ID = /^~[a-f0-9]{32}-[1-9][0-9]{0,19}$/;
const ERROR_CODE = /^[A-Z][A-Z0-9_]{0,63}$/;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.length > 0;
const counter = value => typeof value === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(value)
  && BigInt(value) <= 18446744073709551615n;

function timeout(value) {
  if (!Number.isSafeInteger(value) || value < 1 || value > 60000) throw new EgretError('INVALID_TIMEOUT');
  return value;
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function commandId() {
  if (!globalThis.crypto?.getRandomValues) throw new EgretError('ROOM_COMMAND_ID_REQUIRED');
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

// Frames are parsed from JSON. A listener cannot rewrite a later listener's view or the next command's counters.
function freezeFrame(value) {
  const stack = [value];
  while (stack.length) {
    const item = stack.pop();
    Object.freeze(item);
    for (const child of Object.values(item)) if (child && typeof child === 'object') stack.push(child);
  }
  return value;
}

function tooLarge(data, limit) {
  if (data.length > limit) return true;
  if (data.length * 3 <= limit) return false;
  let size = 0;
  for (const char of data) {
    const code = char.codePointAt(0);
    size += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
    if (size > limit) return true;
  }
  return false;
}

function checkOutbound(data) {
  if (tooLarge(data, MAX_OUTBOUND_BYTES)) throw new EgretError('ROOM_FRAME_TOO_LARGE');
}

function validProjection({ seat, game, view }) {
  if (!object(view) || !text(seat) || !text(game)) return false;
  if (['buzzer', 'dribble', 'firefly', 'quest'].includes(game) && !ticketSeat(game, seat)) return false;
  if (view.seat !== undefined && seat !== view.seat) return false;
  if (view.game !== undefined && game !== view.game) return false;
  const turn = game === 'buzzer' ? view.round : game === 'dribble' ? view.tick : view.round ?? view.tick ?? 0;
  return Number.isSafeInteger(turn) && turn >= 0 && !(view.round !== undefined && view.tick !== undefined);
}

function decode(data) {
  if (typeof data !== 'string' || tooLarge(data, MAX_INBOUND_BYTES)) return;
  let frame;
  try { frame = JSON.parse(data); } catch { return; }
  if (!object(frame) || frame.version !== VERSION) return;
  if (frame.type === 'error') return text(frame.error) && ERROR_CODE.test(frame.error) ? frame : undefined;
  if (!counter(frame.epoch) || !counter(frame.seq)) return;
  if (frame.type === 'receipt' && text(frame.commandId) && (COMMAND_ID.test(frame.commandId) || DIRECTION_ID.test(frame.commandId))
      && typeof frame.accepted === 'boolean'
      && (frame.accepted || (text(frame.error) && ERROR_CODE.test(frame.error)))) return Object.freeze(frame);
  if (frame.serverNowMs !== undefined && (!Number.isSafeInteger(frame.serverNowMs) || frame.serverNowMs < 0)) return;
  if (frame.type === 'view' && text(frame.matchId) && validProjection(frame)) return freezeFrame(frame);
}

// Numbered seats above p2 are admitted only by configurable rooms.
// The server verifies that the seat is allocated and within that room's actual capacity.
function ticketSeat(game, seat) {
  return seat === 'spectator' || seat === 'p1' || seat === 'p2'
    || ((game === 'buzzer' || game === 'quest') && text(seat) && /^p(?:[3-9]|1[0-6])$/.test(seat));
}

const bearer = value => text(value) && /^[A-Za-z0-9._~+/-]{1,1024}={0,2}$/.test(value);

async function exchangeTicket(url, grant, signal) {
  const reply = await fetch(url, {
    method: 'POST', headers: { Authorization: 'Bearer ' + grant }, signal,
    redirect: 'manual', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer'
  });
  // A browser hides a manual redirect behind an opaque response. Neither it
  // nor a visible 3xx is a transient transport failure. Never read Location.
  if (reply.type === 'opaqueredirect' || reply.redirected) return { status: 0 };
  if (reply.status !== 200) return { status: reply.status };
  // A network interruption while reading the body is a transient failure.
  const body = await reply.text();
  if (body.length <= 4096) {
    try { return { status: 200, data: JSON.parse(body) }; } catch { /* Reject malformed sessions. */ }
  }
  return { status: 200 };
}

// Credentials stay inside the provider. Only the current seat ticket enters a join frame.
export function createGameTicketProvider({ url, fallbackUrls = [], roomId, game, seat, grant, request = exchangeTicket }) {
  if (!text(roomId) || !COMMAND_ID.test(roomId) || !text(game) || !COMMAND_ID.test(game)
      || !ticketSeat(game, seat) || !bearer(grant) || typeof request !== 'function') {
    throw new EgretError('INVALID_SESSION');
  }
  const urls = trustedUrls(url, fallbackUrls, path => endpoint(path, 'https', 'session'), 'INVALID_SESSION');
  const providers = urls.map(path => async signal => {
    if (signal.aborted) throw new EgretError('SESSION_CANCELLED');
    let reply;
    try { reply = await request(path, grant, signal); }
    catch { throw new EgretError(signal.aborted ? 'SESSION_CANCELLED' : 'SESSION_UNAVAILABLE'); }
    if (signal.aborted) throw new EgretError('SESSION_CANCELLED');
    const { status, data } = reply ?? {};
    if (status === 408 || status === 429 || status >= 500) throw new EgretError('SESSION_UNAVAILABLE');
    // Expiry uses the authority's clock. A device may have an unrelated local time.
    if (status !== 200 || !object(data) || Object.keys(data).length !== 5
        || data.roomId !== roomId || data.game !== game || data.seat !== seat
        || !Number.isSafeInteger(data.expiresAt) || data.expiresAt < 1 || !bearer(data.ticket)) {
      throw new EgretError('INVALID_TICKET');
    }
    return data.ticket;
  });
  ticketRoutes.set(providers[0], { providers, seat });
  return providers[0];
}

export function createGameClient(options) {
  return new GameClient(options);
}

// A scene creates a dedicated client for one room. Ordinary clients can own many.
const sceneScopes = new WeakMap();
export function createSceneClient(scope, options) {
  const client = scope.use(createGameClient(options));
  sceneScopes.set(client, scope);
  return client;
}

export class GameClient {
  #rooms = new Set();
  #options;
  #disposed = false;

  constructor({ url, fallbackUrls = [], createSocket = path => new WebSocket(path), commandTimeoutMs = 5000, reconnectTimeoutMs = 10000 }) {
    let endpoint;
    try {
      if (typeof URL === 'function') endpoint = new URL(url);
      else if (isNativeGameEndpoint(url)) {
        endpoint = { href: url, protocol: 'wss:' };
      } else throw new EgretError('INVALID_SERVER_URL');
    } catch { throw new EgretError('INVALID_SERVER_URL'); }
    if (!['ws:', 'wss:'].includes(endpoint.protocol) || endpoint.username || endpoint.password
        || endpoint.hash || endpoint.search || typeof createSocket !== 'function') {
      throw new EgretError('INVALID_SERVER_URL');
    }
    const urls = Array.isArray(fallbackUrls) && !fallbackUrls.length
      ? [endpoint.href] : socketRoutes(url, fallbackUrls);
    this.#options = {
      urls, createSocket,
      commandTimeoutMs: timeout(commandTimeoutMs), reconnectTimeoutMs: timeout(reconnectTimeoutMs)
    };
  }

  get isDisposed() { return this.#disposed; }

  async joinRoom({ roomId, game, ticket, getTicket }) {
    if (this.#disposed) throw new EgretError('GAME_CLIENT_DISPOSED');
    if (!text(roomId) || !COMMAND_ID.test(roomId) || !text(game)
        || (getTicket === undefined ? !text(ticket) : typeof getTicket !== 'function' || ticket !== undefined)) {
      throw new EgretError('INVALID_JOIN');
    }
    const join = { version: VERSION, type: 'join', roomId, game, ticket };
    checkOutbound(JSON.stringify(join));
    const room = new GameRoom(ROOM_OWNER, this.#options, join, getTicket, () => {
      this.#rooms.delete(room);
      if (sceneScopes.has(this)) this.dispose();
    });
    this.#rooms.add(room);
    try {
      await room.reconnect();
      assertRoomReady(room);
      return room;
    } catch (error) {
      room.dispose();
      throw error;
    }
  }

  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;
    const errors = [];
    for (const room of this.#rooms) {
      try { room.dispose(); } catch (cause) { errors.push(cause); }
    }
    const scope = sceneScopes.get(this);
    sceneScopes.delete(this);
    try { scope?.forget?.(this); } catch (cause) { errors.push(cause); }
    if (errors.length) throw new EgretError('ROOM_CLEANUP_FAILED', { cause: errors[0], cleanupErrors: errors.slice(1) });
  }
}

export function assertRoomReady(room) {
  room.assertUsable();
  if (room.state === 'paused') throw new EgretError('ROOM_PAUSED');
  if (room.state !== 'ready') throw new EgretError('ROOM_DISCONNECTED');
}

export class GameRoom extends EventDispatcher {
  #join;
  #tickets;
  #expectedSeat;
  #socketIndex = 0;
  #ticketIndex = 0;
  #slice;
  #options;
  #release;
  #socket;
  #connection;
  #deadline;
  #timer;
  #delay;
  #state = 'disconnected';
  #snapshot;
  #pending = new Map();
  #unconfirmed = new Map();

  constructor(owner, options, join, getTicket, release) {
    super();
    if (owner !== ROOM_OWNER) throw new EgretError('GAME_CLIENT_REQUIRED');
    this.#join = join;
    const route = ticketRoutes.get(getTicket);
    this.#tickets = route?.providers ?? (getTicket && [getTicket]);
    this.#expectedSeat = route?.seat;
    // Reserve time for each failing leg, including a silent provider or an
    // open socket that never delivers a view. The overall deadline stays fixed.
    const slots = options.urls.length + (this.#tickets?.length ?? 1) - 1;
    if (slots > 1) this.#slice = Math.max(1, Math.floor(options.reconnectTimeoutMs / slots));
    this.#options = options;
    this.#release = release;
  }

  get state() { return this.#state; }
  get snapshot() { return this.#snapshot; }

  assertUsable() {
    if (this.#state === 'disposed') throw new EgretError('ROOM_DISPOSED');
  }

  // Listener failures must not escape into the native transport's receive loop.
  #dispatch(type, payload, code) {
    try { this.dispatchEvent(new Event(type, payload)); }
    catch (cause) { return new EgretError(code, { cause }); }
  }

  #setState(state) {
    if (this.#state === state) return;
    this.#state = state;
    return this.#dispatch(RoomEvent.STATE_CHANGE, state, 'ROOM_STATE_CHANGE_FAILED');
  }

  #report(error) {
    if (!error || this.#state === 'disposed') return;
    // A failing error observer cannot replace the original connection outcome.
    try { this.dispatchEvent(new Event(RoomEvent.ERROR, error)); }
    catch (cause) { globalThis.reportError?.(cause); }
  }

  reconnect() {
    if (this.#state === 'disposed') return Promise.reject(new EgretError('ROOM_DISPOSED'));
    if (this.#state === 'paused') return Promise.reject(new EgretError('ROOM_PAUSED'));
    if (this.#state === 'ready') return Promise.resolve();
    if (this.#connection) return this.#connection.promise;
    return this.#begin(false);
  }

  #begin(retry) {
    const connection = deferred();
    // joinRoom checks the initial handoff. On reconnect, ready listeners and the
    // scene redraw can retire this socket before callers resume on the shared promise.
    if (this.#snapshot) {
      connection.promise = connection.promise.then(() => {
        assertRoomReady(this);
        if (this.#socket !== connection.socket) throw new EgretError('ROOM_DISCONNECTED');
      });
    }
    this.#connection = connection;
    this.#delay = 200;
    connection.failedRoutes = { ticket: 0, socket: 0 };
    connection.expiresAt = Date.now() + this.#options.reconnectTimeoutMs;
    this.#deadline = setTimeout(() => {
      if (this.#connection === connection) this.#stop('ROOM_CONNECT_TIMEOUT');
    }, this.#options.reconnectTimeoutMs);
    const failure = this.#setState(this.#snapshot ? 'reconnecting' : 'connecting');
    // A listener may already have paused, replaced or disposed this attempt.
    if (this.#connection === connection) {
      if (failure) {
        this.#state = 'disconnected';
        this.#endConnection(failure);
      } else if (retry) this.#later();
      else this.#connect(connection);
    }
    this.#report(failure);
    return connection.promise;
  }

  #later() {
    const connection = this.#connection;
    this.#timer = setTimeout(() => {
      if (this.#connection === connection) this.#connect(connection);
    }, this.#slice ? Math.min(this.#delay, Math.floor(this.#slice / 4)) : this.#delay);
    this.#delay = Math.min(2000, this.#delay * 2);
  }

  async #connect(connection) {
    const getTicket = this.#tickets?.[this.#ticketIndex];
    const attempt = {};
    connection.attempt = attempt;
    const current = () => this.#connection === connection && connection.attempt === attempt;
    // Time each stage separately. A sole provider has nowhere to fail over
    // to, so only the original overall deadline may abort that request.
    const watch = (count, session) => {
      clearTimeout(this.#timer);
      if (count === 1) return;
      // A fast rejection frees its share for the remaining routes. Give
      // the last one a longer attempt, still within the original deadline.
      const stage = session ? 'ticket' : 'socket';
      const left = Math.max(1, count - connection.failedRoutes[stage]);
      const remaining = connection.expiresAt - Date.now();
      const slice = left === 1 ? remaining : Math.min(this.#slice, remaining / left);
      this.#timer = setTimeout(() => {
        if (current()) this.#lost(session);
      }, Math.max(1, Math.floor(slice * 3 / 4)));
    };
    let ticket = this.#join.ticket;
    if (getTicket) {
      const request = new AbortController();
      attempt.request = request;
      watch(this.#tickets.length, true);
      try {
        ticket = await getTicket(request.signal);
      } catch (error) {
        if (!current()) return;
        attempt.request = undefined;
        if (this.#slice) {
          if (error?.code === 'SESSION_CANCELLED') return this.#stop('SESSION_CANCELLED');
          if (error?.code !== 'SESSION_UNAVAILABLE') return this.#stop('INVALID_TICKET');
        } else if (error instanceof EgretError && error.code === 'INVALID_TICKET') {
          return this.#stop('INVALID_TICKET');
        }
        this.#lost(true);
        return;
      }
      if (!current()) return;
      attempt.request = undefined;
      if (!text(ticket)) return this.#stop('INVALID_TICKET');
    }
    const frame = JSON.stringify({ ...this.#join, ticket });
    if (tooLarge(frame, MAX_OUTBOUND_BYTES)) return this.#stop('ROOM_FRAME_TOO_LARGE');
    watch(this.#options.urls.length, false);
    const url = this.#options.urls[this.#socketIndex];
    let socket;
    try {
      socket = this.#options.createSocket(url);
    } catch {
      if (current()) this.#lost();
      return;
    }
    // A custom transport can synchronously close the scene or replace this attempt.
    if (!current()) {
      try { socket.close(); } catch { /* The cancelled attempt already has its rejection. */ }
      return;
    }
    this.#socket = socket;
    socket.onopen = () => {
      if (this.#socket !== socket) return;
      socket.onopen = null;
      if (this.#slice) {
        const actual = socket.url;
        if (actual !== undefined && (!text(actual) || canonicalUrl(actual) !== canonicalUrl(url))) {
          return this.#stop('INVALID_SERVER_URL');
        }
      }
      try { socket.send(frame); } catch { if (this.#socket === socket) this.#lost(); }
    };
    socket.onmessage = event => {
      if (this.#socket !== socket) return;
      const frame = decode(event.data);
      if (!frame) return this.#stop('ROOM_INVALID_MESSAGE');
      if (frame.type === 'error') {
        if (frame.error === 'ROOM_UNAVAILABLE') this.#lost();
        else this.#stop(frame.error);
      } else if (frame.type === 'view') this.#view(frame);
      else if (this.#state === 'ready') this.#receipt(frame);
    };
    socket.onerror = () => {
      if (this.#socket === socket) this.#lost();
    };
    socket.onclose = event => {
      if (this.#socket !== socket) return;
      if (this.#slice && event?.code && ![1000, 1001, 1005, 1006, 1011, 1012, 1013, 1014].includes(event.code)) {
        this.#stop('ROOM_CLOSED');
      } else this.#lost();
    };
  }

  #view(frame) {
    const previous = this.#snapshot;
    if (frame.roomId !== this.#join.roomId || frame.game !== this.#join.game
        || (this.#expectedSeat !== undefined && frame.seat !== this.#expectedSeat)
        || (previous && (frame.matchId !== previous.matchId || frame.seat !== previous.seat))) {
      return this.#stop('ROOM_INVALID_MESSAGE');
    }
    // A new owner may restore a lower real-time sequence from its last complete snapshot.
    if (previous) {
      const stale = BigInt(frame.epoch) < BigInt(previous.epoch)
        || (frame.epoch === previous.epoch && BigInt(frame.seq) < BigInt(previous.seq));
      if (stale) {
        if (this.#connection) this.#stop('ROOM_STALE_SNAPSHOT');
        return;
      }
      if (!this.#connection && frame.epoch === previous.epoch && frame.seq === previous.seq) return;
    }
    this.#snapshot = frame;
    if (this.#connection) {
      this.#connection.socket = this.#socket;
      this.#endConnection();
      this.#report(this.#setState('ready'));
    }
    // A ready listener can synchronously replace the connection and deliver a newer view.
    if (this.#state === 'ready' && this.#snapshot === frame) {
      this.#report(this.#dispatch(RoomEvent.CHANGE, frame, 'ROOM_CHANGE_LISTENER_FAILED'));
    }
  }

  #receipt(frame) {
    const pending = this.#pending.get(frame.commandId);
    if (pending) {
      clearTimeout(pending.timer);
      this.#pending.delete(frame.commandId);
      pending.resolve(frame);
    } else if (!this.#unconfirmed.delete(frame.commandId)) return;
    this.#report(this.#dispatch(RoomEvent.RECEIPT, frame, 'ROOM_RECEIPT_LISTENER_FAILED'));
  }

  #detach() {
    const socket = this.#socket;
    this.#socket = undefined;
    if (!socket) return;
    socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
    socket.close();
  }

  #endConnection(error) {
    clearTimeout(this.#deadline);
    clearTimeout(this.#timer);
    const connection = this.#connection;
    this.#connection = undefined;
    if (error) connection?.reject(error);
    else connection?.resolve();
    return connection?.attempt?.request;
  }

  // A custom transport can throw on close. Finish settling the room before
  // notifying listeners. Explicit disposal still aggregates failures directly.
  #detachForTransition() {
    const state = this.#state;
    const connection = this.#connection;
    let cleanup;
    try { this.#detach(); }
    catch (cause) { cleanup = new EgretError('ROOM_CLEANUP_FAILED', { cause }); }
    // A replacement can reach ready before close returns, restoring both state
    // and connection. Any socket attached after #detach belongs to the replacement.
    const superseded = this.#socket !== undefined || this.#state !== state || this.#connection !== connection;
    return { superseded, cleanup };
  }

  #lost(session = false) {
    const { superseded, cleanup } = this.#detachForTransition();
    if (superseded || this.#state === 'disposed' || this.#state === 'paused') return;
    clearTimeout(this.#timer);
    const request = this.#connection?.attempt?.request;
    if (this.#connection) this.#connection.attempt = undefined;
    // A failed socket consumes no ticket-provider slot. Give a known
    // working provider the same chance when exchanging a fresh ticket.
    if (this.#connection) this.#connection.failedRoutes[session ? 'ticket' : 'socket']++;
    if (session) this.#ticketIndex = (this.#ticketIndex + 1) % this.#tickets.length;
    else this.#socketIndex = (this.#socketIndex + 1) % this.#options.urls.length;
    this.#cancelCommands('ROOM_DISCONNECTED');
    if (this.#connection) this.#later();
    else this.#begin(true).catch(() => {});
    request?.abort();
    this.#report(cleanup);
  }

  #stop(code) {
    const error = new EgretError(code);
    const { superseded, cleanup } = this.#detachForTransition();
    if (superseded || this.#state === 'disposed') return;
    const request = this.#endConnection(error);
    this.#cancelCommands(code);
    const failure = this.#setState(code === 'ROOM_PAUSED' ? 'paused' : 'disconnected');
    request?.abort();
    if (code !== 'ROOM_DISCONNECTED' && code !== 'ROOM_PAUSED' && this.#state === 'disconnected') {
      this.#report(error);
    }
    this.#report(failure);
    this.#report(cleanup);
  }

  #unresolved(id, code) {
    const pending = this.#pending.get(id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.#pending.delete(id);
    if (this.#unconfirmed.size === MAX_PENDING) this.#unconfirmed.delete(this.#unconfirmed.keys().next().value);
    this.#unconfirmed.set(id, pending.bytes);
    pending.reject(Object.assign(new EgretError(code), { commandId: id }));
  }

  #cancelCommands(code) {
    for (const id of this.#pending.keys()) this.#unresolved(id, code);
  }

  #serial = 0;

  // Directions are scoped to the current socket. Replaying a prior socket's
  // input must not move the player after resume or an ownership change.
  async setDirection(x, y) {
    this.assertUsable();
    const { roomId, matchId, epoch, game, connectionId, inputWindow, view } = this.#snapshot;
    if (game !== 'dribble' || ![-1, 0, 1].includes(x) || ![-1, 0, 1].includes(y)) {
      throw new EgretError('INVALID_DIRECTION');
    }
    if (!inputWindow || typeof connectionId !== 'string' || !/^[a-f0-9]{32}$/.test(connectionId)) {
      return this.sendCommand('move', { x, y });
    }
    const commandId = '~' + connectionId + '-' + (++this.#serial);
    return this.#write(commandId, JSON.stringify({
      version: VERSION, roomId, matchId, epoch, commandId, turnOrTick: String(view.tick),
      type: 'move', payload: { x, y }
    }));
  }

  async sendCommand(type, payload = {}, { commandId: id } = {}) {
    this.assertUsable();
    // Native isolates may have no Web Crypto. Connection IDs are random server-issued
    // prefixes for deduplication only. They never grant admission or identify a player.
    if (id === undefined) {
      const prefix = this.#snapshot.connectionId;
      id = typeof prefix === 'string' && /^[a-f0-9]{32}$/.test(prefix)
        ? prefix + '-' + (++this.#serial).toString(36) : commandId();
    }
    if (!text(type) || type === 'join' || !text(id) || !COMMAND_ID.test(id)) throw new EgretError('INVALID_COMMAND');
    if (this.#unconfirmed.has(id)) throw new EgretError('ROOM_COMMAND_UNCONFIRMED');
    const { roomId, matchId, epoch, view } = this.#snapshot;
    const bytes = JSON.stringify({
      version: VERSION, roomId, matchId, commandId: id, epoch,
      turnOrTick: String(view.round ?? view.tick ?? 0), type, payload
    });
    return this.#write(id, bytes);
  }

  // Only the original envelope is safe to retry when an acknowledgement might have been lost.
  async retryCommand(id) {
    this.assertUsable();
    const bytes = this.#unconfirmed.get(id);
    if (!bytes) throw new EgretError('ROOM_UNKNOWN_COMMAND');
    return this.#write(id, bytes);
  }

  #write(id, bytes) {
    const socket = this.#socket;
    if (this.#state !== 'ready' || !socket) throw new EgretError('ROOM_DISCONNECTED');
    if (this.#snapshot.seat === 'spectator') throw new EgretError('ROOM_READ_ONLY');
    if (this.#pending.has(id)) throw new EgretError('ROOM_COMMAND_PENDING');
    if (this.#pending.size >= MAX_PENDING || socket.bufferedAmount >= MAX_BUFFER) {
      throw new EgretError('ROOM_SEND_QUEUE_FULL');
    }
    if (this.#socket !== socket) throw new EgretError('ROOM_DISCONNECTED');
    checkOutbound(bytes);
    const pending = deferred();
    const timer = setTimeout(() => {
      if (this.#pending.get(id)?.timer !== timer) return;
      this.#unresolved(id, 'ROOM_RECEIPT_TIMEOUT');
      // A half-open connection can silently drop receipts. Retain the
      // original envelope for explicit retry, but retire this transport.
      if (this.#slice && this.#socket === socket && this.#state === 'ready') this.#lost();
    }, this.#options.commandTimeoutMs);
    this.#pending.set(id, { ...pending, timer, bytes });
    this.#unconfirmed.delete(id);
    try { socket.send(bytes); } catch { if (this.#socket === socket) this.#lost(); }
    return pending.promise;
  }

  pause() {
    if (this.#state !== 'disposed' && this.#state !== 'paused') this.#stop('ROOM_PAUSED');
  }

  resume() {
    return this.#state === 'paused' ? this.#begin(false) : this.reconnect();
  }

  disconnect() {
    if (this.#state !== 'disposed') this.#stop('ROOM_DISCONNECTED');
  }

  dispose() {
    if (this.#state === 'disposed') return;
    this.#state = 'disposed';
    const release = this.#release;
    this.#release = this.#join = this.#tickets = undefined;
    const request = this.#endConnection(new EgretError('ROOM_DISPOSED'));
    this.#cancelCommands('ROOM_DISPOSED');
    this.#unconfirmed.clear();
    // Cancellation, transport and listener cleanup can each throw. Always release ownership.
    try {
      try { request?.abort(); } finally { this.#detach(); }
    } finally {
      try { this.clearListeners(); } finally { release(); }
    }
  }
}
