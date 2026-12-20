// SPDX-License-Identifier: Apache-2.0
// Optional map transport for WebSocket hosts. One call consumes one invitation.
// Only the authenticated game backend can issue a replacement after a disconnect.
export const openWorld = options => open(options, false);
export const openChat = options => open(options, true);

function decodeMotion(bytes) {
  const data = new DataView(bytes);
  const tick = data.getUint32(0, true) + data.getUint32(4, true) * 4294967296;
  const cell = [data.getUint32(8, true), data.getUint32(12, true)];
  const count = data.getUint8(16);
  if (count > 100 || !Number.isSafeInteger(tick)) throw new RangeError();
  let offset = 17;
  const read = () => {
    let value = 0;
    for (let shift = 0; shift <= 28; shift += 7) {
      const byte = data.getUint8(offset++);
      value += (byte & 127) * 2 ** shift;
      if (byte < 128 && value <= 0xffffffff) return value;
    }
    throw new RangeError();
  };
  const motion = [];
  for (let i = 0; i < count; i++) {
    const id = read(), x = read(), y = read(), dir = data.getUint8(offset++);
    if (id === 0 || x > 0x7fffffff || y > 0x7fffffff || dir > 8) throw new RangeError();
    motion.push([id, x, y, dir % 3 - 1, Math.floor(dir / 3) - 1]);
  }
  if (offset !== bytes.byteLength) throw new RangeError();
  return { type: 'delta', tick, cell, remove: [], upsert: [], ...(count && { motion }) };
}

function open({ endpoint, realm, ticket, signal, expectedPlayer, probeIntervalMs, compact = true, onEvent = () => {}, onClose = () => {} }, chatOnly) {
  if (signal?.aborted) throw new Error('CLOSED');
  const url = new URL(endpoint);
  if ((url.protocol !== 'wss:' && !(url.protocol === 'ws:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))
      || url.username || url.password || url.hash || url.search || !/^[a-f0-9]{64}$/.test(ticket)) {
    throw new Error('INVALID_WORLD_CONNECTION');
  }
  return new Promise((resolve, reject) => {
    const ws = compact && !chatOnly ? new WebSocket(url, 'egs-motion-v1') : new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    const actors = new Map();
    const lifetime = new AbortController();
    let media = new AbortController();
    let joined;
    let chat;
    const describe = rights => Object.freeze({
      ...rights, channels: Object.freeze([...rights.channels]),
      ...(rights.guilds && { guilds: Object.freeze([...rights.guilds]) }),
    });
    let tick = -1;
    let open = false;
    let stopped = false;
    let recent = true;
    let probing = false;
    let probe;
    const cancel = () => stop();
    const stop = (code = 'CLOSED') => {
      if (stopped) return;
      stopped = true;
      clearTimeout(timeout);
      signal?.removeEventListener('abort', cancel);
      clearInterval(probe);
      lifetime.abort();
      media.abort();
      ws.close();
      actors.clear();
      if (open) onClose(code);
      else reject(new Error(code));
    };
    const timeout = setTimeout(() => stop('JOIN_TIMEOUT'), 8000);
    signal?.addEventListener('abort', cancel, { once: true });
    // A silent mobile link can outlive the browser's TCP timeout. Probe
    // only after a quiet interval and never enqueue gameplay as a heartbeat.
    if (probeIntervalMs) probe = setInterval(() => {
      if (!open || stopped) return;
      if (recent) {
        recent = false;
        probing = false;
      } else if (probing || ws.readyState !== 1) {
        stop('LINK_TIMEOUT');
      } else {
        probing = true;
        ws.send('ping');
      }
    }, probeIntervalMs);
    ws.addEventListener('open', () => { if (!stopped) ws.send(ticket); });
    ws.addEventListener('close', () => stop('DISCONNECTED'));
    ws.addEventListener('error', () => stop('NETWORK_ERROR'));
    ws.addEventListener('message', ({ data }) => {
      if (stopped) return;
      recent = true;
      if (open && data === 'pong') return;
      let msg;
      try {
        if (typeof data === 'string') msg = JSON.parse(data);
        else if (ws.protocol === 'egs-motion-v1') msg = decodeMotion(data);
        if (!msg || typeof msg.type !== 'string') return stop('INVALID_FRAME');
      } catch { return stop('INVALID_FRAME'); }
      if (!open && msg.type === 'error') return stop(msg.code);
      if (msg.type === 'joined') {
        if (joined || msg.realm !== realm) return stop('WRONG_REALM');
        if (chatOnly !== (msg.map === null)) return stop('WRONG_SERVICE');
        if (expectedPlayer !== undefined && msg.player !== expectedPlayer) return stop('IDENTITY_CHANGED');
        joined = msg;
        chat = describe(msg.chat);
        if (chatOnly) {
          clearTimeout(timeout);
          open = true;
          resolve(Object.freeze({
            realm, player: joined.player, resumed: joined.resumed, signal: lifetime.signal,
            get chat() { return chat; },
            send(command) {
              if (stopped || ws.readyState !== 1) throw new Error('DISCONNECTED');
              ws.send(JSON.stringify(command));
            },
            close: cancel,
          }));
        }
        return;
      }
      if (!joined || (!open && msg.type !== 'snapshot')) return stop('INVALID_FRAME');
      if (msg.type === 'snapshot' || msg.type === 'delta') {
        if (msg.tick <= tick) return;
        tick = msg.tick;
        for (const id of msg.remove) actors.delete(id);
        for (const actor of msg.upsert) actors.set(actor.id, actor);
        // Poses replace coordinates and facing only. A new or re-entering actor
        // always arrives as a full record before its first compact movement.
        for (const [id, x, y, dx, dy] of msg.motion ?? []) {
          const previous = actors.get(id);
          if (!previous) return stop('MISSING_ACTOR');
          actors.set(id, { ...previous, pos: { x, y }, facing: { x: dx, y: dy } });
        }
        for (const [id, hp, guard, swing, readyAt] of msg.action ?? []) {
          const previous = actors.get(id);
          if (!previous) return stop('MISSING_ACTOR');
          actors.set(id, { ...previous, hp, guard, swing, readyAt });
        }
        if (!open) {
          clearTimeout(timeout);
          open = true;
          resolve(Object.freeze({
            realm, player: joined.player, resumed: joined.resumed, graceSeconds: joined.graceSeconds, autoGuard: joined.autoGuard,
            map: Object.freeze(joined.map), actors, signal: lifetime.signal,
            get chat() { return chat; },
            get mediaSignal() { return media.signal; },
            get tick() { return tick; },
            send(command) {
              if (stopped || ws.readyState !== 1) throw new Error('DISCONNECTED');
              ws.send(JSON.stringify(command));
            },
            mediaRequest(kind) {
              if (stopped) throw new Error('DISCONNECTED');
              return { kind, handle: joined.handle };
            },
            close: () => stop(),
          }));
        }
      }
      if (msg.type === 'membership') {
        // Tear down active publications before handing the new grants to the UI.
        chat = describe(msg.chat);
        const previous = media;
        media = new AbortController();
        previous.abort();
      }
      onEvent(msg, actors, data);
    });
  });
}

// Reacquire a single-use ticket for each attempt. No pending gameplay input
// crosses the session boundary. The caller must use the recovered snapshot.
export function maintainWorld({ authorize, onReady, onState = () => {}, onEvent,
  endpoint, realm, service = 'world', attempts = 6, authTimeoutMs = 3000, probeIntervalMs = 5000 }) {
  if (!['world', 'chat'].includes(service) || !Number.isInteger(attempts) || attempts < 1 || attempts > 16
      || !Number.isInteger(authTimeoutMs) || authTimeoutMs < 1 || authTimeoutMs > 30000
      || !Number.isInteger(probeIntervalMs) || probeIntervalMs < 1000 || probeIntervalMs > 60000
      || typeof authorize !== 'function' || typeof onReady !== 'function') {
    throw new Error('INVALID_RECONNECT_POLICY');
  }
  const connect = service === 'world' ? openWorld : openChat;
  const retryable = new Set(['LINK_TIMEOUT','DISCONNECTED','NETWORK_ERROR','JOIN_TIMEOUT','AUTH_TIMEOUT','ALREADY_ONLINE','TEMPORARY']);
  let active, timer, current, failures = 0, stopped = false, player;
  function close(code = 'CLOSED') {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    current = undefined;
    active?.abort();
    onState('closed', code);
  }
  function lost(code) {
    if (stopped) return;
    current = undefined;
    if (!retryable.has(code) || ++failures >= attempts) return close(code);
    // A half-open old socket can survive four server probes. Keep the
    // normal quick retry for a clean disconnect and wait for real eviction
    // only for duplicate seats, including after refreshing the page.
    // Four such waits cover the server's 20 s worst-case probe window.
    const delay = code === 'ALREADY_ONLINE'
      ? 5100 + Math.random() * 1500
      : Math.min(4000, 250 * 2 ** (failures - 1)) * (0.8 + Math.random() * 0.4);
    timer = setTimeout(start, delay);
    onState('retrying', code);
  }
  async function start() {
    if (stopped) return;
    active = new AbortController();
    const request = active;
    const deadline = setTimeout(() => request.abort(), authTimeoutMs);
    try {
      const ticket = await Promise.race([
        new Promise((_, reject) => request.signal.addEventListener('abort', () => reject(new Error('AUTH_TIMEOUT')), { once: true })),
        Promise.resolve().then(() => authorize({ realm, service, signal: request.signal })),
      ]);
      clearTimeout(deadline);
      if (stopped) return;
      const session = await connect({
        endpoint, realm, ticket, onEvent, signal: request.signal, onClose: lost,
        expectedPlayer: player, probeIntervalMs,
      });
      if (stopped || session.signal.aborted) return;
      const returning = player !== undefined;
      player = session.player;
      current = session;
      failures = 0;
      onReady(session, returning);
    } catch (error) {
      if (current) close('READY_HANDLER_FAILED');
      else lost(request.signal.aborted ? 'AUTH_TIMEOUT' : error?.message ?? 'AUTH_FAILED');
    } finally {
      clearTimeout(deadline);
    }
  }
  queueMicrotask(start);
  return Object.freeze({ get current() { return current; }, close: () => close() });
}
