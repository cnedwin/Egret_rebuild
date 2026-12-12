// SPDX-License-Identifier: Apache-2.0
import { EgretError } from './engine.mjs';

const WRITE_BYTES = 16384;
const REPLY_BYTES = 65536;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value);
// Login summaries omit the game name. The grant identifies its template.
const seatName = (seat, game) => seat === 'p1' || seat === 'p2' || seat === 'spectator'
  || ((game === undefined || game === 'buzzer') && typeof seat === 'string' && /^p(?:[3-9]|1[0-6])$/.test(seat));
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
function snapshot(value, budget) {
  const invalid = budget === WRITE_BYTES ? 'INVALID_SAVE' : 'INVALID_CLOUD_RESPONSE';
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

function failure(status) {
  if (status === 400) return 'INVALID_SAVE';
  if (status === 401) return 'CLOUD_UNAUTHORIZED';
  if (status === 403) return 'CLOUD_FORBIDDEN';
  if (status === 409) return 'SAVE_CONFLICT';
  if (status === 413) return 'SAVE_TOO_LARGE';
  if (status === 429) return 'CLOUD_BUSY';
  if (status === 404 || status === 408 || status >= 500) return 'CLOUD_UNAVAILABLE';
  return 'INVALID_CLOUD_RESPONSE';
}

export function createGameCloud(options) {
  const { url, timeoutMs = 5000, request = post } = options ?? {};
  if (!endpoint(url) || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000
      || typeof request !== 'function') throw new EgretError('INVALID_CLOUD_OPTIONS');

  const pending = new Set();
  let session, memberships, disposed = false, generation = 0;
  function check(current = generation) {
    if (disposed) throw new EgretError('CLOUD_DISPOSED');
    if (current !== generation) throw new EgretError('CLOUD_CANCELLED');
  }
  function retire() {
    const current = ++generation;
    session = memberships = undefined;
    for (const cancel of [...pending]) cancel(disposed ? 'CLOUD_DISPOSED' : 'CLOUD_CANCELLED');
    return current;
  }

  // Invalidate by generation even when an injected adapter ignores abort or returns a late success.
  async function call(action, key, body, current, accept) {
    check(current);
    if (!key) throw new EgretError('CLOUD_UNAUTHORIZED');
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
    const timer = setTimeout(() => cancel('CLOUD_TIMEOUT'), timeoutMs);
    try {
      const attempt = async () => {
        try {
          const { status, data } = await request(url + '/' + action, key, body, controller.signal);
          return status === 200 ? { data } : { error: failure(status) };
        } catch { return { error: 'CLOUD_UNAVAILABLE' }; }
      };
      const reply = await Promise.race([stopped, attempt()]);
      check(current);
      if (reply.error) {
        // Claim authenticates a one-time code independently of the current session.
        if (reply.error === 'CLOUD_UNAUTHORIZED' && action !== 'claimDevice') {
          pending.delete(cancel);
          retire();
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

  return Object.freeze({
    get isDisposed() { return disposed; },
    async login(credential) {
      check();
      if (typeof credential !== 'string' || !/^[a-fA-F0-9]{64}$/.test(credential)) throw new EgretError('INVALID_CREDENTIAL');
      return call('login', credential, {}, retire(), result => {
        const { playerId, expiresAt, rooms } = result;
        if (!identifier(playerId)
            || typeof result.session !== 'string' || !/^[a-f0-9]{32}$/.test(result.session)
            || playerId === credential || playerId === result.session
            || !expiry(expiresAt) || !Array.isArray(rooms) || rooms.length > 128) {
          throw new EgretError('INVALID_CLOUD_RESPONSE');
        }
        const seen = new Map();
        const summaries = rooms.map(room => {
          if (!object(room) || !identifier(room.roomId) || seen.has(room.roomId)
              || room.roomId === result.session || room.roomId === credential || !seatName(room.seat)
              || !['waiting', 'matched'].includes(room.status)) throw new EgretError('INVALID_CLOUD_RESPONSE');
          seen.set(room.roomId, room.seat);
          return { roomId: room.roomId, seat: room.seat, status: room.status };
        });
        // Keep the verified seats independent of any changes to the returned summaries.
        memberships = seen;
        session = result.session;
        return { playerId, expiresAt, rooms: summaries };
      });
    },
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
            || (memberships.has(roomId) && memberships.get(roomId) !== result.seat)
            || !identifier(result.game) || result.game === session || !expiry(result.expiresAt)
            || typeof result.grant !== 'string' || result.grant === session
            || !/^[A-Za-z0-9._~+/-]{1,1024}={0,2}$/.test(result.grant)) {
          throw new EgretError('INVALID_CLOUD_RESPONSE');
        }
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
