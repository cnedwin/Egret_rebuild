// SPDX-License-Identifier: Apache-2.0
import { EgretError } from './engine.mjs';

const WRITE_BYTES = 16384;
const REPLY_BYTES = 65536;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value);
// Login summaries omit the game name. The grant identifies its template.
const seatName = (seat, game) => seat === 'p1' || seat === 'p2' || seat === 'spectator'
  || ((game === undefined || game === 'buzzer' || game === 'quest') && typeof seat === 'string' && /^p(?:[3-9]|1[0-6])$/.test(seat));
const deviceKey = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const deviceId = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
const expiry = value => Number.isSafeInteger(value) && value > 0;
const revision = value => typeof value === 'string' && /^(0|[1-9][0-9]{0,18})$/.test(value)
  && BigInt(value) <= 9223372036854775807n;

function endpoint(url) {
  if (typeof url !== 'string' || url.length > 280) return false;
  const match = /^https:\/\/([a-z0-9.-]{1,253})(?::([1-9][0-9]{0,4}))?\/lobby$/.exec(url);
  return match && Number(match[2] ?? 443) <= 65535
    && match[1].split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}

// Snapshot before invoking the transport. Reject values that JSON would silently drop or coerce.
// Count the serialized envelope even on native players without TextEncoder.
function snapshot(value, budget, invalid = budget === WRITE_BYTES ? 'INVALID_SAVE' : 'INVALID_CLOUD_RESPONSE') {
  let large = false;
  function spend(bytes) {
    budget -= bytes;
    if (budget < 0) {
      large = true;
      throw new RangeError();
    }
  }
  function scalar(item) {
    if (typeof item === 'string' && item.length > budget) spend(item.length);
    for (const char of JSON.stringify(item)) {
      const n = char.codePointAt(0);
      spend(n < 128 ? 1 : n < 2048 ? 2 : n < 65536 ? 3 : 4);
    }
  }
  function copy(item, depth) {
    if (item === null || typeof item === 'string' || typeof item === 'boolean' || Number.isFinite(item)) {
      scalar(item);
      return item;
    }
    if (typeof item !== 'object' || depth >= 128) throw new TypeError();
    const array = Array.isArray(item);
    if (!array && ![Object.prototype, null].includes(Object.getPrototypeOf(item))) throw new TypeError();
    const keys = Reflect.ownKeys(item).filter(key => !array || key !== 'length');
    if (array && keys.length !== item.length) throw new TypeError();
    spend(2 + Math.max(0, keys.length - 1));
    const values = keys.map((key, i) => {
      const descriptor = Object.getOwnPropertyDescriptor(item, key);
      if (typeof key !== 'string' || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) throw new TypeError();
      if (array) {
        if (key !== String(i)) throw new TypeError();
        return copy(descriptor.value, depth + 1);
      }
      scalar(key);
      spend(1);
      return [key, copy(descriptor.value, depth + 1)];
    });
    return array ? values : Object.fromEntries(values);
  }
  try { return copy(value, 0); }
  catch { throw new EgretError(large && invalid === 'INVALID_SAVE' ? 'SAVE_TOO_LARGE' : invalid); }
}

// Compare JSON values independently of map order. Keep an immutable expectation
// before supplying the write envelope to a caller-owned transport.
function contents(data) {
  return JSON.stringify(data, (_, value) => object(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
    : value);
}

async function post(url, token, body, signal) {
  const response = await fetch(url, {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal, cache: 'no-store', credentials: 'omit', redirect: 'error',
    referrerPolicy: 'no-referrer'
  });
  const { status } = response;
  if (status !== 200 || !response.body) return { status };
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0, text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size <= REPLY_BYTES) {
      try {
        text += decoder.decode(value, { stream: true });
        continue;
      } catch { /* Malformed UTF-8 is a bad reply. A failed network read propagates separately. */ }
    }
    await reader.cancel().catch(() => {});
    return { status };
  }
  try { return { status, data: JSON.parse(text + decoder.decode()) }; }
  catch { return { status }; }
}

// The optional lobby services share one session and transport. Keep both
// envelopes closed so a game cannot post a role or receive privileged fields.
const integer = (min, max) => value => Number.isSafeInteger(value) && min <= value && value <= max;
const exact = expected => value => value === expected;
const flag = value => typeof value === 'boolean';
const sequence = value => revision(value) && value !== '0';
const shape = (required, optional = {}) => value => object(value)
  && Object.keys(required).every(key => Object.hasOwn(value, key))
  && Object.keys(value).every(key => Object.hasOwn(required, key) ? required[key](value[key])
    : Object.hasOwn(optional, key) && optional[key](value[key]));
const shortText = limit => value => {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) return false;
  let remaining = limit;
  for (const char of value) {
    const n = char.codePointAt(0);
    if (n < 32 || (n >= 127 && n < 160) || (n >= 0xd800 && n <= 0xdfff)) return false;
    remaining -= n < 128 ? 1 : n < 2048 ? 2 : n < 65536 ? 3 : 4;
  }
  return remaining >= 0;
};

const pageLimit = integer(1, 50);
const cursor = { before: sequence, limit: pageLimit };
const channel = (required, optional) => {
  const validate = shape(required, { ...optional, playerId: identifier, guildId: sequence });
  return input => validate(input) && (Object.hasOwn(input, 'playerId') !== Object.hasOwn(input, 'guildId'));
};
const notification = item => {
  if (!object(item)) return false;
  const base = { id: sequence, senderId: identifier, kind: exact(item.kind) };
  switch (item.kind) {
    case 'friendRequest': case 'friendAccept': return shape(base)(item);
    case 'guildRemove': return shape({ ...base, guildId: sequence })(item);
    case 'message': return shape({ ...base, messageId: sequence })(item);
    case 'guildMessage': return shape({ ...base, guildId: sequence, messageId: sequence })(item);
    default: return false;
  }
};
const socialPage = validate => (result, input) => {
  const limit = input.limit ?? 20;
  if (!shape({ items: Array.isArray, next: n => n === null || sequence(n) })(result)
      || result.items.length > limit) return false;
  let previous = input.before;
  for (const row of result.items) {
    if (!validate(row) || (previous && BigInt(row.id) >= BigInt(previous))) return false;
    previous = row.id;
  }
  return result.next === null || (result.items.length === limit && result.next === previous);
};

const offset = { offset: integer(0, 9999), limit: pageLimit };
const seasonKey = { boardId: identifier, seasonId: identifier };
const population = integer(1, 10000);
const total = integer(0, 10000);
const timestamp = integer(0, 253402300799);
const tournament = shape({ joinFrom: timestamp, joinUntil: timestamp, capacity: population, maxAttempts: population });
const season = shape({ ...seasonKey, startsAt: timestamp, endsAt: timestamp, closed: flag,
  operator: op => op === 'best' || op === 'sum', tournament: cup => cup === null || tournament(cup), participants: total });
function seasonMatches(row, input) {
  return season(row) && row.boardId === input.boardId && (!input.seasonId || row.seasonId === input.seasonId)
    && row.startsAt < row.endsAt && (!row.tournament || (row.tournament.joinFrom < row.tournament.joinUntil
      && row.tournament.joinUntil <= row.endsAt && row.participants <= row.tournament.capacity));
}
const pageLength = (total, input) => Math.max(0, Math.min(input.limit ?? 20, total - (input.offset ?? 0)));
function seasons(result, input) {
  if (!shape({ seasons: Array.isArray, total })(result) || result.seasons.length !== pageLength(result.total, input)) return false;
  const seen = new Set();
  let previous;
  for (const row of result.seasons) {
    if (!seasonMatches(row, input) || seen.has(row.seasonId) || (previous && (row.startsAt > previous.startsAt
        || (row.startsAt === previous.startsAt && row.seasonId < previous.seasonId)))) return false;
    seen.add(row.seasonId);
    previous = row;
  }
  return true;
}

const rank = shape({ playerId: identifier, score: integer(0, 1e13), rank: population, attempts: population });
function leaderboard(result, input, owner) {
  if (!shape({ season, total, joined: flag, mine: value => value === null || rank(value), records: Array.isArray })(result)
      || !seasonMatches(result.season, input) || result.records.length !== pageLength(result.total, input)) return false;
  const { tournament, participants, operator } = result.season;
  const { records, mine, joined } = result;
  const valid = row => rank(row) && row.attempts <= (tournament?.maxAttempts ?? 10000)
    && row.score <= 1e9 * (operator === 'sum' ? row.attempts : 1);
  if (result.total > participants || (!tournament && (joined || participants !== result.total))
      || (joined && !participants) || (mine && (!valid(mine) || mine.rank > result.total
        || mine.playerId !== owner || (tournament && !joined)))) return false;
  const seen = new Set();
  let place = input.offset ?? 0;
  let prior;
  for (const row of records) {
    if (!valid(row) || row.rank !== ++place || seen.has(row.playerId)
        || (prior && (prior.score < row.score || (prior.score === row.score && prior.playerId >= row.playerId)))
        || ((row.playerId === owner || row.rank === mine?.rank) && contents(row) !== contents(mine))) return false;
    prior = row;
    seen.add(row.playerId);
  }
  return true;
}

const partyId = value => typeof value === 'string' && /^[a-fA-F0-9]{32}$/.test(value);
const partyCode = value => typeof value === 'string' && /^[a-fA-F0-9]{16}$/.test(value);
const label = value => identifier(value) && value.length <= 32;
const queue = { region: label, mode: label };
const partyChange = { requestId: identifier, partyId };
const partyFields = { partyId, leader: flag, size: integer(1, 8), expiresAt: expiry };
const endParty = status => (result, input) => shape({ status: exact(status), partyId: exact(input.partyId) })(result);
function party(result, input, owner, action) {
  const { status, leader, size, seat } = result;
  if (status === 'idle') return action === 'partyStatus' && !input.partyId && shape({ status: exact('idle') })(result);
  if (input.partyId && result.partyId !== input.partyId) return false;
  if (status === 'closed') return action !== 'partyStatus' && shape({ partyId, status: exact('closed') })(result);
  if (action !== 'partyStatus' && leader !== (action !== 'joinParty')) return false;
  const base = { ...partyFields, status: exact(status) };
  if (status === 'forming') return shape(leader ? { ...base, code: partyCode } : base)(result);
  if (!integer(2, 8)(size)) return false;
  if (status === 'queued') return shape(base, queue)(result);
  if (status !== 'matched') return false;
  const room = shape({ playerCount: exact(2 * size), minPlayers: exact(2 * size), teamCount: exact(2) });
  return shape({ ...base, seat: seatName, roomId: identifier, room })(result) && seat !== 'spectator'
    && Number(seat.slice(1)) <= 2 * size && leader === (seat === 'p1' || seat === 'p2');
}

const roomCode = value => typeof value === 'string' && /^[A-F0-9]{10}$/.test(value);
const roomSize = integer(2, 16);
const layoutOptions = { minPlayers: roomSize, teamCount: n => n === 0 || n === 2 };
const layoutRequest = shape({ playerCount: roomSize }, layoutOptions);
const layoutReply = shape({ playerCount: roomSize, ...layoutOptions });
function validLayout(room) {
  const { playerCount, minPlayers = playerCount, teamCount = 0 } = room;
  return minPlayers <= playerCount && (!teamCount || (playerCount >= 4 && playerCount % 2 === 0));
}
const roomIntent = shape({ requestId: identifier }, { room: value => layoutRequest(value) && validLayout(value) });
const invitation = shape({ requestId: identifier, code: roomCode });
const roomKey = shape({ roomId: identifier });
const member = { roomId: identifier, seat: seatName, status: s => ['waiting', 'matched', 'cancelled'].includes(s) };
const settings = { room: value => layoutReply(value) && validLayout(value) };
const fits = (seat, room) => !room || seat === 'spectator' || Number(seat.slice(1)) <= room.playerCount;
const receipt = shape(member, { ...settings, joinCode: roomCode, watchCode: roomCode, codeExpiresAt: expiry });

function admission(result, input, owner, action) {
  const { roomId, seat, status, room, joinCode, watchCode, codeExpiresAt } = result;
  if (!receipt(result) || !fits(seat, room) || (seat === 'spectator') !== (action === 'watch')) return false;
  if ((action === 'create' && seat !== 'p1') || (action === 'join' && seat === 'p1')) return false;
  if (status === 'cancelled' && action !== 'match' && action !== 'cancel') return false;
  if (action === 'cancel' && (roomId !== input.roomId || status !== 'cancelled' || room)) return false;

  // Withdrawn players retain their seat number but lose the layout. Expired
  // queues can still return it. With no explicit request the host sets defaults.
  if (input.room) {
    const { playerCount, minPlayers = playerCount, teamCount = 0 } = input.room;
    if (!fits(seat, input.room) || (!room && status !== 'cancelled')) return false;
    if (room && (room.playerCount !== playerCount || room.minPlayers !== minPlayers
        || room.teamCount !== teamCount)) return false;
  }
  // Replaying an admission after expiry or settlement returns no codes.
  if (!watchCode) return !joinCode && !codeExpiresAt;
  if (seat !== 'p1' || !codeExpiresAt) return false;
  if (status === 'matched') return !joinCode;
  return action === 'create' && status === 'waiting' && !!joinCode && joinCode !== watchCode;
}

const detail = shape({ ...member, admission: a => a === 'invitation' || a === 'queue',
  phase: p => ['queued', 'admitted', 'finished', 'cancelled'].includes(p),
  canRequestGrant: flag, canCancel: flag }, { ...settings, matchId: identifier });
function roomDetails(result, input) {
  const { roomId, seat, room, admission, status, phase, canRequestGrant, canCancel, matchId } = result;
  if (!detail(result) || roomId !== input.roomId || !fits(seat, room)
      || canRequestGrant !== (phase === 'admitted') || canCancel !== (phase === 'queued')
      || (matchId !== undefined) !== (phase === 'finished')) return false;
  if (phase === 'queued' || phase === 'cancelled') {
    return admission === 'queue' && seat !== 'spectator' && status === (phase === 'queued' ? 'waiting' : 'cancelled');
  }
  // An invitation can end with vacancies. Only a full queue admits members.
  return status === 'matched' || (admission === 'invitation' && status === 'waiting');
}

const roomSequence = value => typeof value === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(value)
  && BigInt(value) <= 18446744073709551615n;
const winner = value => (seatName(value) && value !== 'spectator') || ['team', 'teamA', 'teamB'].includes(value);
function roomResult(result, input) {
  const { phase } = result;
  return ['waiting', 'playing', 'finished'].includes(phase) && shape({
    roomId: exact(input.roomId), matchId: exact(input.matchId), seq: roomSequence,
    phase: exact(phase), winner: phase === 'finished' ? winner : exact(null)
  })(result);
}

const acknowledged = shape({ ok: exact(true) });
const contact = [shape({ playerId: identifier }), acknowledged];
const guild = [shape({ guildId: sequence }), acknowledged];
const services = {
  // The optional third field names the public method when it differs from the wire action.
  create: [roomIntent, admission, 'createRoom'],
  match: [roomIntent, admission, 'matchRoom'],
  join: [invitation, admission, 'joinRoomByCode'],
  watch: [invitation, admission, 'watchRoom'],
  cancel: [roomKey, admission, 'cancelMatch'],
  result: [shape({ roomId: identifier, matchId: identifier }), roomResult, 'getRoomResult'],
  roomDetails: [roomKey, roomDetails, 'getRoomDetails'],
  friendRequest: contact, friendAccept: contact, friendRemove: contact, blockPlayer: contact, unblockPlayer: contact,
  friends: [shape({}, cursor), socialPage(shape({ id: sequence, playerId: identifier,
    state: state => ['pending', 'received', 'friend', 'blocked'].includes(state) }))],
  createGuild: [shape({ name: shortText(48), requestId: identifier }), shape({ guildId: sequence })],
  joinGuild: guild, leaveGuild: guild,
  removeGuildMember: [shape({ guildId: sequence, playerId: identifier }), acknowledged],
  guilds: [shape({}, cursor), socialPage(shape({ id: sequence, guildId: sequence, name: shortText(48), ownerId: identifier }))],
  guildMembers: [shape({ guildId: sequence }, cursor), socialPage(shape({ id: sequence, playerId: identifier }))],
  sendMessage: [channel({ requestId: identifier, text: shortText(160) }), shape({ id: sequence })],
  messages: [channel({}, cursor), socialPage(shape({ id: sequence, senderId: identifier, text: shortText(160) }))],
  inbox: [shape({}, cursor), socialPage(notification)],
  readNotification: [shape({ id: sequence }), acknowledged],
  seasons: [shape({ boardId: identifier }, offset), seasons],
  leaderboard: [shape(seasonKey, offset), leaderboard],
  joinTournament: [shape(seasonKey), (reply, input) => shape({ ...seasonKey, joined: exact(true) })(reply)
    && reply.boardId === input.boardId && reply.seasonId === input.seasonId],
  createParty: [shape({ requestId: identifier }), party],
  joinParty: [shape({ requestId: identifier, code: partyCode }), party],
  partyStatus: [shape({}, { partyId }), party],
  matchParty: [shape(partyChange, queue), party],
  cancelParty: [shape(partyChange), party],
  leaveParty: [shape(partyChange), endParty('left')],
  disbandParty: [shape(partyChange), endParty('disbanded')]
};

function failure(status, action) {
  const save = action === 'readSave' || action === 'writeSave';
  if (status === 400) return save ? 'INVALID_SAVE' : 'INVALID_CLOUD_REQUEST';
  if (status === 401) return 'CLOUD_UNAUTHORIZED';
  if (status === 403) return 'CLOUD_FORBIDDEN';
  if (status === 404 && (Object.hasOwn(services, action) || action === 'claimLogin')) return 'CLOUD_NOT_FOUND';
  if (status === 409) return save ? 'SAVE_CONFLICT' : 'CLOUD_CONFLICT';
  if (status === 413) return save ? 'SAVE_TOO_LARGE' : 'INVALID_CLOUD_REQUEST';
  if (status === 429) return 'CLOUD_BUSY';
  if (status === 404 || status === 408 || status >= 500) return 'CLOUD_UNAVAILABLE';
  return 'INVALID_CLOUD_RESPONSE';
}

export function createGameCloud(options, bindApple) {
  const { url, timeoutMs = 5000, request = post, createSocket = address => new WebSocket(address) } = options ?? {};
  if (!endpoint(url) || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000
      || typeof request !== 'function' || typeof createSocket !== 'function') throw new EgretError('INVALID_CLOUD_OPTIONS');

  const pending = new Set();
  let stopWatch, owner, session, memberships, disposed = false, generation = 0;
  function check(current = generation) {
    if (disposed) throw new EgretError('CLOUD_DISPOSED');
    if (current !== generation) throw new EgretError('CLOUD_CANCELLED');
  }
  function retire(unauthorized = false) {
    const current = ++generation;
    owner = session = memberships = undefined;
    for (const cancel of [...pending]) cancel(disposed ? 'CLOUD_DISPOSED' : 'CLOUD_CANCELLED');
    stopWatch?.(unauthorized ? 'CLOUD_UNAUTHORIZED' : undefined);
    return current;
  }

  // Invalidate by generation even when an injected adapter ignores abort or returns a late success.
  async function call(action, key, body, current, accept, signal) {
    check(current);
    if (!key && !(key === null && ['apple/start', 'apple/finish'].includes(action)))
      throw new EgretError('CLOUD_UNAUTHORIZED');
    if (signal !== undefined && (typeof signal?.aborted !== 'boolean'
        || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) {
      throw new EgretError('INVALID_CLOUD_REQUEST');
    }
    if (signal?.aborted) throw new EgretError('CLOUD_CANCELLED');
    if (pending.size >= 16) throw new EgretError('CLOUD_BUSY');
    const controller = new AbortController();
    let cancel;
    const stopped = new Promise(resolve => {
      cancel = code => {
        if (!pending.delete(cancel)) return;
        resolve({ error: code });
        controller.abort();
      };
    });
    pending.add(cancel);
    const aborted = () => cancel('CLOUD_CANCELLED');
    const timer = setTimeout(() => cancel('CLOUD_TIMEOUT'), timeoutMs);
    try {
      signal?.addEventListener('abort', aborted, { once: true });
      const attempt = async () => {
        try {
          const { status, data } = await request(url + '/' + action, key, body, controller.signal);
          return status === 200 ? { data } : { error: failure(status, action) };
        } catch { return { error: 'CLOUD_UNAVAILABLE' }; }
      };
      const reply = await Promise.race([stopped, attempt()]);
      check(current);
      if (signal?.aborted) throw new EgretError('CLOUD_CANCELLED');
      if (reply.error) {
        // Claim authenticates a one-time code independently of the current session.
        if (reply.error === 'CLOUD_UNAUTHORIZED' && action !== 'claimDevice') {
          pending.delete(cancel);
          retire(true);
        }
        throw new EgretError(reply.error);
      }
      const result = snapshot(reply.data, REPLY_BYTES);
      check(current);
      if (!object(result)) throw new EgretError('INVALID_CLOUD_RESPONSE');
      return accept(result);
    } finally {
      pending.delete(cancel);
      clearTimeout(timer);
      signal?.removeEventListener('abort', aborted);
    }
  }

  async function save(write, slot, version, data) {
    const current = generation;
    check(current);
    if (!Number.isInteger(slot) || slot < 0 || slot > 7
        || (write && (!revision(version) || (data !== null && !object(data))))) throw new EgretError('INVALID_SAVE');
    const body = write ? snapshot({ slot, version, data }, WRITE_BYTES) : { slot };
    const expected = write ? contents(body.data) : undefined;
    return call(write ? 'writeSave' : 'readSave', session, body, current, result => {
      if (Object.keys(result).length !== 3 || result.slot !== slot || !revision(result.version)
          || (result.data !== null && !object(result.data)) || (result.version === '0' && result.data !== null)
          || (write && (BigInt(result.version) !== BigInt(version) + 1n || contents(result.data) !== expected))) {
        throw new EgretError('INVALID_CLOUD_RESPONSE');
      }
      return result;
    });
  }

  async function authenticate(action, credential, signal) {
    check();
    if (action === 'claimLogin') {
      if (!deviceKey(credential)) throw new EgretError('INVALID_LOGIN_CODE');
    } else if (typeof credential !== 'string' || !/^[a-fA-F0-9]{64}$/.test(credential)) {
      throw new EgretError('INVALID_CREDENTIAL');
    }
    return call(action, credential, {}, retire(), result => {
      const { playerId, expiresAt, rooms } = result;
      if (!identifier(playerId)
          || typeof result.session !== 'string' || !/^[a-f0-9]{32}$/.test(result.session)
          || playerId === credential || playerId.includes(result.session)
          || !expiry(expiresAt) || !Array.isArray(rooms) || rooms.length > 128) {
        throw new EgretError('INVALID_CLOUD_RESPONSE');
      }
      const seen = new Map();
      const summaries = rooms.map(room => {
        if (!object(room) || !identifier(room.roomId) || seen.has(room.roomId)
            || room.roomId.includes(result.session) || room.roomId === credential || !seatName(room.seat)
            || !['waiting', 'matched'].includes(room.status)) throw new EgretError('INVALID_CLOUD_RESPONSE');
        // Older services can omit the layout. Preserve their summary projection.
        const layout = room.room && settings.room(room.room) ? { ...room.room } : undefined;
        if (!fits(room.seat, layout)) throw new EgretError('INVALID_CLOUD_RESPONSE');
        seen.set(room.roomId, { seat: room.seat, layout });
        return { roomId: room.roomId, seat: room.seat, status: room.status };
      });
      // Keep the verified seats independent of any changes to the returned summaries.
      memberships = seen;
      session = result.session;
      owner = playerId;
      return { playerId, expiresAt, rooms: summaries };
    }, signal);
  }

  function rememberSeat({ roomId, seat, room }) {
    const prior = memberships.get(roomId);
    const layout = prior?.layout;
    if ((prior && prior.seat !== seat) || (layout && room && (layout.playerCount !== room.playerCount
        || layout.minPlayers !== room.minPlayers || layout.teamCount !== room.teamCount))) {
      throw new EgretError('INVALID_CLOUD_RESPONSE');
    }
    memberships.set(roomId, { seat, layout: layout ?? (room && { ...room }) });
  }

  async function service(action, input, signal) {
    const [validate, accept] = services[action];
    const current = generation;
    check(current);
    const expected = snapshot(input, 512, 'INVALID_CLOUD_REQUEST');
    if (!validate(expected) || (expected.playerId !== undefined && expected.playerId === owner)) {
      throw new EgretError('INVALID_CLOUD_REQUEST');
    }
    // Only the optional room settings are nested. Keep the checked values private.
    const body = expected.room ? { ...expected, room: { ...expected.room } } : { ...expected };
    return call(action, session, body, current, result => {
      if (!accept(result, expected, owner, action) || JSON.stringify(result).includes(session)) {
        throw new EgretError('INVALID_CLOUD_RESPONSE');
      }
      if (action === 'result' && result.phase === 'finished') {
        const layout = memberships.get(result.roomId)?.layout;
        if (layout && !(layout.teamCount === 2 ? ['teamA', 'teamB'].includes(result.winner)
          : seatName(result.winner) && fits(result.winner, layout))) {
          throw new EgretError('INVALID_CLOUD_RESPONSE');
        }
      }
      if (Object.hasOwn(result, 'seat')) rememberSeat(result);
      return result;
    }, signal);
  }

  function watchSocial(options) {
    check();
    if (!session) throw new EgretError('CLOUD_UNAUTHORIZED');
    if (stopWatch) throw new EgretError('CLOUD_BUSY');
    const callback = value => typeof value === 'function';
    if (!shape({ onChange: callback }, { onError: callback })(options)) {
      throw new EgretError('INVALID_CLOUD_REQUEST');
    }
    const { onChange, onError } = options;
    const current = generation;
    let active, retryTimer, closed = false, retryMs = 250;
    let watermark;
    function report(code) {
      try { onError?.(new EgretError(code)); } catch { /* No application error escapes a socket callback. */ }
    }
    function disconnect() {
      const previous = active;
      active = undefined;
      if (!previous) return;
      clearTimeout(previous.timer);
      previous.controller.abort();
      const ws = previous.socket;
      if (!ws) return;
      try {
        ws.onopen = ws.onclose = ws.onerror = ws.onmessage = null;
        ws.close();
      } catch { /* A retired connection cannot issue a callback. */ }
    }
    function stop(reason) {
      if (closed) return;
      closed = true;
      stopWatch = undefined;
      clearTimeout(retryTimer);
      disconnect();
      if (reason) report(reason);
    }
    function failed(link, code) {
      if (active !== link) return;
      if (code === 'CLOUD_UNAUTHORIZED') { retire(true); return; }
      if (['INVALID_CLOUD_RESPONSE', 'NATIVE_GAME_WSS_UNAVAILABLE', 'CLOUD_FORBIDDEN', 'CLOUD_NOT_FOUND'].includes(code)) {
        stop(code);
        return;
      }
      disconnect();
      if (closed) return;
      retryTimer = setTimeout(connect, retryMs);
      retryMs = Math.min(retryMs * 2, 8000);
      report(code);
    }

    // One reader per connection. A second invalidation sets one dirty bit.
    // Always reload after reconnect, even when no newer item exists: a block,
    // membership change or acknowledgement may have removed earlier results.
    async function refresh(link) {
      link.dirty = true;
      if (link.reading) return;
      link.reading = true;
      try {
        while (link.dirty && active === link) {
          link.dirty = false;
          const reason = link.reason;
          link.reason = 'changed';
          let before, newest;
          for (let page = 0; page < 4; ++page) {
            const query = before ? { before, limit: 50 } : { limit: 50 };
            const data = await service('inbox', query, link.controller.signal);
            if (active !== link || generation !== current) return;
            if (!before) newest = BigInt(data.items[0]?.id ?? '0');
            const next = data.next;
            try { onChange({ reason, ...data }); } catch { /* The next update is independent. */ }
            if (active !== link || !next || watermark === undefined || BigInt(next) <= watermark) break;
            before = next;
          }
          if (active !== link) return;
          if (watermark === undefined || newest > watermark) watermark = newest;
          retryMs = 250;
        }
      } catch (error) {
        failed(link, error instanceof EgretError ? error.code : 'CLOUD_UNAVAILABLE');
      } finally { link.reading = false; }
    }

    function connect() {
      if (closed || current !== generation) return;
      const link = { controller: new AbortController(), reason: watermark === undefined ? 'ready' : 'resumed' };
      active = link;
      const deadline = delay => {
        clearTimeout(link.timer);
        link.timer = setTimeout(() => failed(link, 'CLOUD_TIMEOUT'), delay);
      };
      try {
        const ws = createSocket('wss:' + url.slice(6) + '/live');
        if (active !== link) { ws.close(); return; }
        link.socket = ws;
        deadline(timeoutMs);
        ws.onopen = () => {
          if (active !== link || link.sent) return;
          link.sent = true;
          try { ws.send(JSON.stringify({ session })); }
          catch { failed(link, 'CLOUD_UNAVAILABLE'); }
        };
        ws.onerror = error => failed(link, error instanceof EgretError && error.code === 'NATIVE_GAME_WSS_UNAVAILABLE'
          ? error.code : 'CLOUD_UNAVAILABLE');
        ws.onclose = () => failed(link, 'CLOUD_UNAVAILABLE');
        ws.onmessage = ({ data }) => {
          if (active !== link) return;
          if (data === 'unauthorized') { failed(link, 'CLOUD_UNAUTHORIZED'); return; }
          if (!link.sent || (link.ready ? !['changed', 'ping'].includes(data) : data !== 'ready')) {
            failed(link, 'INVALID_CLOUD_RESPONSE');
            return;
          }
          link.ready = true;
          deadline(15000);
          if (data !== 'ping') void refresh(link);
        };
      } catch { failed(link, 'CLOUD_UNAVAILABLE'); }
    }

    stopWatch = stop;
    connect();
    return Object.freeze({ get isDisposed() { return closed; }, dispose() { stop(); } });
  }

  // A native Apple operation can span system UI and multiple HTTPS calls.
  // Scope all of them to the initiating session. Never hand the bearer to a game.
  const apple = typeof bindApple === 'function' && bindApple((anonymous, signal) => {
    const current = generation;
    function active() {
      check(current);
      if (signal?.aborted) throw new EgretError('CLOUD_CANCELLED');
    }
    active();
    if (anonymous && session) throw new EgretError('CLOUD_ALREADY_SIGNED_IN');
    if (!anonymous && !session) throw new EgretError('CLOUD_UNAUTHORIZED');
    return {
      active,
      request(action, body = {}) {
        active();
        if (!/^(?:apple\/(?:start|finish|account)|storekit\/(?:account|confirm|entitlements|consume|reconcile))$/.test(action))
          throw new EgretError('INVALID_CLOUD_ACTION');
        return call(action, anonymous ? null : session, body, current, result => result, signal);
      },
      claim(code) { active(); return authenticate('claimLogin', code, signal); },
      revoked() { if (current === generation) retire(); }
    };
  });

  const methods = Object.entries(services).map(([action, [, , method]]) => method
    ? [method, (input, signal) => service(action, input, signal)]
    : [action, input => service(action, input)]);
  return Object.freeze({
    get isDisposed() { return disposed; },
    ...Object.fromEntries(methods),
    ...(apple ? { apple } : {}),
    watchSocial,
    login: credential => authenticate('login', credential),
    claimLogin: loginCode => authenticate('claimLogin', loginCode),
    linkDevice() {
      return call('linkDevice', session, {}, generation, result => {
        if (Object.keys(result).length !== 2 || !deviceKey(result.linkCode) || !expiry(result.expiresAt)) {
          throw new EgretError('INVALID_CLOUD_RESPONSE');
        }
        return result;
      });
    },
    async claimDevice(linkCode) {
      check();
      if (!deviceKey(linkCode)) throw new EgretError('INVALID_LINK_CODE');
      return call('claimDevice', linkCode, {}, generation, result => {
        if (Object.keys(result).length !== 2 || !deviceKey(result.credential) || result.credential === linkCode
            || !deviceId(result.deviceId) || result.deviceId === session) throw new EgretError('INVALID_CLOUD_RESPONSE');
        return result;
      });
    },
    listDevices() {
      return call('devices', session, {}, generation, result => {
        const devices = result.devices;
        if (Object.keys(result).length !== 1 || !Array.isArray(devices) || devices.length > 7) {
          throw new EgretError('INVALID_CLOUD_RESPONSE');
        }
        const seen = new Set();
        for (const row of devices) {
          if (!object(row) || Object.keys(row).length !== 2 || !deviceId(row.deviceId)
              || row.deviceId === session || seen.has(row.deviceId) || !expiry(row.createdAt)) {
            throw new EgretError('INVALID_CLOUD_RESPONSE');
          }
          seen.add(row.deviceId);
        }
        return devices;
      });
    },
    async revokeDevice(id) {
      check();
      if (!deviceId(id)) throw new EgretError('INVALID_DEVICE_ID');
      return call('revokeDevice', session, { deviceId: id }, generation, result => {
        if (Object.keys(result).length !== 1 || result.ok !== true) throw new EgretError('INVALID_CLOUD_RESPONSE');
      });
    },
    async getRoomGrant(roomId) {
      check();
      if (!identifier(roomId)) throw new EgretError('INVALID_JOIN');
      return call('grant', session, { roomId }, generation, result => {
        if (Object.keys(result).length !== 5 || result.roomId !== roomId || !seatName(result.seat, result.game)
            || !identifier(result.game) || !expiry(result.expiresAt) || JSON.stringify(result).includes(session)
            || typeof result.grant !== 'string'
            || !/^[A-Za-z0-9._~+/-]{1,1024}={0,2}$/.test(result.grant)) {
          throw new EgretError('INVALID_CLOUD_RESPONSE');
        }
        rememberSeat(result);
        return result;
      });
    },
    readSave: slot => save(false, slot),
    async writeSave(slot, version, data) {
      if (data === null) throw new EgretError('INVALID_SAVE');
      return save(true, slot, version, data);
    },
    deleteSave: (slot, version) => save(true, slot, version, null),
    async logout() {
      check();
      const key = session;
      const current = retire();
      if (key) await call('logout', key, {}, current, reply => {
        if (reply.ok !== true) throw new EgretError('INVALID_CLOUD_RESPONSE');
      });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      retire();
    }
  });
}
