// SPDX-License-Identifier: Apache-2.0
// One managed Quest table. The caller owns pacing, concurrency across tables and aggregation.
import { randomBytes, randomUUID } from 'node:crypto';
import { isDeepStrictEqual as equal } from 'node:util';

const seats = ['p1', 'p2', 'p3', 'p4'];
const decisions = 32;
const timeoutMs = 10000;
const maxBytes = 64 * 1024;
const liveMarkers = new Set();
const now = () => performance.now();

// Never attach a wire value, a URL, a native exception or an assertion diff to a failure.
class TableError extends Error {}
function check(ok, code) {
  if (!ok) throw new TableError(code);
}
function safe(error, code) {
  return error instanceof TableError ? error : new TableError(code);
}
function parse(text) {
  try { return JSON.parse(text); }
  catch { throw new TableError('INVALID_JSON'); }
}
const knownErrors = new Set([
  'ROOM_UNAVAILABLE', 'INVALID_TICKET', 'ROOM_FULL', 'SLOW_CLIENT', 'SESSION_REPLACED',
  'MATCH_CLOSED', 'COMMAND_LIMIT', 'COMMAND_CONFLICT', 'STALE_TURN', 'STALE_EPOCH',
  'NEED_PLAYERS', 'RULES_FAILED', 'NOT_YOUR_TURN', 'FORBIDDEN', 'EXPIRED', 'INVALID_COMMAND'
]);
function refusal(row, fallback) {
  return new TableError(knownErrors.has(row.error) ? row.error : fallback);
}

function checkExposure(text, allowed) {
  // A marker can be escaped or embedded in a longer hex string, including in a field name.
  if (text.includes('\\u')) {
    text = text.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  }
  let found = 0;
  for (const run of text.match(/[a-f0-9]{32,}/g) ?? []) {
    for (let i = 0; i <= run.length - 32; ++i) {
      const token = run.slice(i, i + 32);
      if (!liveMarkers.has(token)) continue;
      check(token === allowed && ++found === 1, 'MARKER_EXPOSED');
    }
  }
  check(found === (allowed == null ? 0 : 1), 'MARKER_MISSING');
}

function publicState(view) {
  const { phase, round, hand, turn, awaitingRuling, scores, winner, bots } = view;
  return { phase, round, hand, turn, awaitingRuling, scores, winner, bots };
}

export async function createTable({ url, admin, roomId, observe, previousGeneration }) {
  let base;
  try { base = new URL(url); }
  catch { throw new TableError('INVALID_ENDPOINT'); }
  check(['http:', 'https:'].includes(base.protocol) && !base.username && !base.password, 'INVALID_ENDPOINT');
  check(typeof admin === 'string' && admin.length && typeof observe === 'function', 'INVALID_DRIVER');
  const endpoint = base.origin;
  const socketUrl = endpoint.replace(/^http/, 'ws') + '/v1/socket';
  const players = new Map();
  const sockets = new Set();
  const markers = new Map();
  const marked = new Set();
  let match, epoch, board, acting, receipt, waiter, controller, failure;
  // observe(name, value, stage). The scheduler can label normal traffic by load phase.
  let stage = 'setup';
  const sample = (name, value) => observe(name, value, stage);
  // init = 1, start = 2. Each decision adds one intent and one ruling.
  let completed = 0, limit = 1, busy = false, closing = false, disposed = false;

  function healthy() {
    if (failure) throw failure;
    check(!disposed, 'TABLE_DISPOSED');
  }

  // Only one operation can wait on this table. A socket event can also precede the wait.
  function waitFor(ready, code) {
    healthy();
    if (ready()) return;
    check(!waiter, 'OVERLAPPING_WAIT');
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiter = undefined;
        reject(new TableError(code));
      }, timeoutMs);
      waiter = () => {
        if (!failure && !disposed && !ready()) return;
        clearTimeout(timer);
        waiter = undefined;
        if (failure || disposed) reject(failure ?? new TableError('TABLE_DISPOSED'));
        else resolve();
      };
    });
  }

  function release(peer) {
    const { ws } = peer;
    ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
    sockets.delete(peer);
    try { ws.close(); } catch { /* Already closing. */ }
  }
  function dispose() {
    disposed = true;
    controller?.abort();
    waiter?.();
    for (const peer of sockets) release(peer);
    for (const token of markers.values()) liveMarkers.delete(token);
    markers.clear();
    players.clear();
    receipt = board = undefined;
  }
  function fail(error, code) {
    failure ??= safe(error, code);
    dispose();
    return failure;
  }

  // Count UTF-8 application bodies only. Session exchange has an empty POST body.
  async function post(name, body, key = admin) {
    if (name !== 'close') healthy();
    const path = name === 'session' ? '/v1/session' : '/v1/admin/matches/' + name;
    const text = body === undefined ? undefined : JSON.stringify(body);
    sample('sendBytes', text ? Buffer.byteLength(text) : 0);
    controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const options = {
        method: 'POST', redirect: 'error', signal: controller.signal,
        headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
        body: text
      };
      const sent = now();
      const response = await fetch(endpoint + path, options);
      const chunks = [];
      let size = 0;
      if (response.body) for await (const chunk of response.body) {
        size += chunk.byteLength;
        check(size <= maxBytes, 'HTTP_BODY_LIMIT');
        chunks.push(chunk);
      }
      const at = now();
      sample('receiveBytes', size);
      const responseText = Buffer.concat(chunks, size).toString('utf8');
      // Only successful referee reads may carry markers, inside their individual views.
      if (response.status !== 200 || name !== 'referee' || body.action.op !== 'read') {
        checkExposure(responseText, null);
      }
      check(response.status === 200, 'HTTP_' + name + '_' + response.status);
      const data = parse(responseText);
      check(data?.roomId === roomId, 'HTTP_ROOM_MISMATCH');
      if (match && name !== 'session') check(data.generation === match.generation, 'HTTP_GENERATION_MISMATCH');
      return { data, sent, at };
    } catch (error) {
      throw safe(error, controller.signal.aborted ? 'HTTP_TIMEOUT' : 'HTTP_FAILED');
    } finally {
      clearTimeout(timer);
      controller = undefined;
    }
  }

  function inspect(view, seat, seq, text) {
    check(view?.seat === seat && view.game === 'quest', 'VIEW_IDENTITY');
    check(Array.isArray(view.bots) && !view.bots.length, 'UNEXPECTED_TAKEOVER');
    check(!('refereeV1' in view) && !('pending' in view), 'PRIVATE_STATE_EXPOSED');
    const token = view.private?.marker;
    const own = markers.get(seat);
    const pending = seq > 1 && seq % 2 === 1;
    const submitted = acting === seat && seq > 2;
    if (marked.has(seat) || (submitted && !pending)) check(token === own, 'MARKER_LOST');
    else check(token === null || (submitted && token === own), 'MARKER_MISMATCH');

    checkExposure(text ?? JSON.stringify(view), token);
    if (seq === 1) {
      check(view.phase === 'waiting', 'EXPECTED_WAITING');
      return;
    }
    const done = Math.floor((seq - 2) / 2);
    const round = Math.min(done + 1, decisions);
    const finished = done === decisions;
    check(view.round === round && view.hand === Math.ceil(round / seats.length), 'DECISION_ORDER');
    check(view.phase === (finished ? 'finished' : 'playing') && view.awaitingRuling === pending,
      'DECISION_PHASE');
    check(finished ? seats.includes(view.winner) : view.winner == null && seats.includes(view.turn),
      'DECISION_RESULT');
    check(seats.every(s => Number.isFinite(view.scores?.[s])), 'INVALID_SCORES');
    if (pending) check(view.turn === acting && equal(view.scores, board.scores), 'INTENT_CHANGED_RESULT');
  }

  function receive(peer, text) {
    const at = now();
    check(typeof text === 'string' && text.length <= maxBytes, 'INVALID_FRAME');
    const bytes = Buffer.byteLength(text);
    check(bytes <= maxBytes, 'FRAME_LIMIT');
    sample('receiveBytes', bytes);
    const row = parse(text);
    if (row?.type !== 'view') checkExposure(text, null);
    check(row?.version === 1, 'INVALID_VERSION');
    if (row.type === 'error') {
      if (peer.replacing && row.error === 'SESSION_REPLACED') peer.replaced = true;
      else if (closing && row.error === 'MATCH_CLOSED') peer.closed = true;
      else throw refusal(row, 'UNEXPECTED_SOCKET_ERROR');
    } else if (row.type === 'receipt') {
      check(receipt?.peer === peer && !receipt.row && row.commandId === receipt.id, 'UNEXPECTED_RECEIPT');
      if (row.accepted !== true) throw refusal(row, 'COMMAND_REFUSED');
      check(row.epoch === epoch, 'RECEIPT_EPOCH');
      receipt.row = row;
      receipt.at = at;
    } else {
      check(row.type === 'view' && row.roomId === roomId && row.matchId === match.generation &&
        row.seat === peer.seat && row.game === 'quest', 'SOCKET_IDENTITY');
      check(typeof row.connectionId === 'string' && row.connectionId.length > 0 &&
        (!peer.latest || peer.latest.connectionId === row.connectionId), 'CONNECTION_CHANGED');
      check(typeof row.epoch === 'string' && /^[1-9][0-9]*$/.test(row.epoch), 'INVALID_EPOCH');
      epoch ??= row.epoch;
      check(row.epoch === epoch, 'EPOCH_CHANGED');
      const next = peer.latest ? Number(peer.latest.seq) + 1 : peer.first;
      check(row.seq === String(next) && next <= limit, 'VIEW_SEQUENCE');
      inspect(row.view, peer.seat, next, text);
      peer.latest = row;
      peer.at = at;
    }
    waiter?.();
  }

  function send(peer, text) {
    const bytes = Buffer.byteLength(text);
    check(peer.ws.readyState === WebSocket.OPEN && peer.ws.bufferedAmount + bytes <= 16384,
      'SOCKET_BACKPRESSURE');
    const sent = now();
    peer.ws.send(text);
    sample('sendBytes', bytes);
    return sent;
  }

  // Socket callbacks never capture a previous connection or its last snapshot.
  function openSocket(seat, ticket) {
    const ws = new WebSocket(socketUrl);
    const peer = { seat, ws, first: limit };
    sockets.add(peer);
    ws.onopen = () => {
      ws.onopen = null;
      try {
        send(peer, JSON.stringify({ version: 1, type: 'join', roomId, game: 'quest', ticket }));
      } catch (error) { fail(error, 'JOIN_FAILED'); }
      finally { ticket = undefined; }
    };
    ws.onmessage = event => {
      try { receive(peer, event.data); }
      catch (error) { fail(error, 'INVALID_SOCKET_MESSAGE'); }
    };
    ws.onerror = () => fail(null, 'SOCKET_FAILED');
    ws.onclose = () => {
      if (!peer.replaced && !peer.closed && !closing) fail(null, 'UNEXPECTED_DISCONNECT');
    };
    return peer;
  }

  async function connect(seat, old) {
    const began = now();
    const { data: grant } = await post('grant', { ...match, seat });
    check(grant.game === 'quest' && grant.seat === seat && typeof grant.grant === 'string', 'INVALID_GRANT');
    const { data: session } = await post('session', undefined, grant.grant);
    check(session.game === 'quest' && session.seat === seat && typeof session.ticket === 'string', 'INVALID_SESSION');
    healthy();
    if (old) old.replacing = true;
    const peer = openSocket(seat, session.ticket);
    await waitFor(() => peer.latest && (!old || old.replaced), 'JOIN_TIMEOUT');
    healthy();
    if (old) {
      check(peer.latest.connectionId !== old.latest.connectionId && equal(peer.latest.view, old.latest.view),
        'REJOIN_SNAPSHOT_MISMATCH');
      release(old);
      sample('rejoin', peer.at - began);
    }
    players.set(seat, peer);
  }

  function command(peer, type, payload) {
    const id = randomUUID();
    const text = JSON.stringify({
      version: 1, roomId, matchId: match.generation, commandId: id, epoch,
      turnOrTick: String(peer.latest.view.round), type, payload
    });
    return { id, text };
  }
  async function submit(peer, { id, text }, expectedSeq = String(limit)) {
    const slot = { peer, id };
    receipt = slot;
    try {
      slot.sent = send(peer, text);
      await waitFor(() => slot.row, 'RECEIPT_TIMEOUT');
      healthy();
      check(slot.row.seq === expectedSeq, 'RECEIPT_SEQUENCE');
      return slot;
    } finally { receipt = undefined; }
  }
  async function converge() {
    const seq = String(limit);
    await waitFor(() => seats.every(s => players.get(s).latest.seq === seq), 'VIEW_TIMEOUT');
    healthy();
    const next = publicState(players.get('p1').latest.view);
    let last = 0;
    for (const peer of players.values()) {
      check(equal(publicState(peer.latest.view), next), 'DIVERGENT_VIEWS');
      last = Math.max(last, peer.at);
    }
    board = next;
    return last;
  }
  function verifyCounts(report) {
    check(report.seq === String(limit) && report.commandBudget?.used === completed + 1,
      'COMMIT_COUNT_MISMATCH');
  }
  async function status() {
    const { data } = await post('status', match);
    check(data.state === 'active', 'MATCH_INACTIVE');
    verifyCounts(data);
  }

  async function decide(duplicate) {
    const { turn, round, hand } = board;
    acting = turn;
    const player = players.get(turn);
    // A repeatable schedule exercises all four choices for each fixed turn position.
    const choice = (round + hand - 2) % 4;
    const move = command(player, 'choose', { choice, marker: markers.get(turn) });
    ++limit;
    const first = await submit(player, move);

    const referee = action => post('referee', { ...match, action });
    const { data: { views, ...read } } = await referee({ op: 'read' });
    checkExposure(JSON.stringify(read), null);
    const pending = read.referee?.pending;
    check(read.seq === first.row.seq && pending?.seat === turn && pending.choice === choice &&
      pending.intentSeq === read.seq, 'INTENT_MISMATCH');
    check(read.rulingBudget?.limit - read.rulingBudget?.remaining === completed, 'RULING_COUNT_MISMATCH');
    check(views && Object.keys(views).length === seats.length + 1, 'VIEW_ROSTER');
    for (const seat of seats) inspect(views[seat], seat, limit);
    check(views.spectator?.seat === 'spectator' && !('private' in views.spectator),
      'SPECTATOR_EXPOSURE');
    checkExposure(JSON.stringify(views.spectator), null);

    // Player and operator use separate idempotency ledgers. Share one opaque operation ID.
    const action = { op: 'resolve', requestId: first.id, expectedSeq: read.seq,
      intentSeq: pending.intentSeq, choice };
    ++limit;
    const result = await referee(action);
    const ack = result.data;
    check(ack.accepted === true && ack.requestId === first.id && ack.seq === String(limit),
      'RULING_MISMATCH');
    // Capture the original acting seat, even when the next turn belongs to another player.
    // Both socket timestamps can precede the operator's HTTP response.
    const last = await converge();
    const { latest, at: playerAt } = player;
    check(latest.seq === ack.seq && latest.view.awaitingRuling === false &&
      latest.view.private.marker === markers.get(turn) && latest.view.private.submitted === null,
      'PLAYER_CONFIRMATION_MISMATCH');
    check(first.sent <= first.at && first.at <= result.sent && result.sent <= playerAt &&
      playerAt <= last && result.sent <= result.at, 'INVALID_TIMING_ORDER');
    // Replay only after the first settlement. Neither retry extends the measured intervals.
    if (duplicate) {
      const retry = await submit(player, move, first.row.seq);
      check(equal(retry.row, first.row), 'COMMAND_RETRY_MISMATCH');
      check(equal((await referee(action)).data, ack), 'RULING_RETRY_MISMATCH');
    }
    marked.add(turn);
    acting = undefined;
    ++completed;
    const finished = completed === decisions;
    if (finished) check(marked.size === seats.length, 'INCOMPLETE_ROSTER');
    if (duplicate || finished) await status();
    healthy();
    // This gap includes the read and local checks. Actual external judge CPU time is unknown.
    sample('externalRoundTrip', result.sent - first.at);
    sample('ack', playerAt - first.sent);
    sample('refereeAck', result.at - first.sent);
    sample('all', last - first.sent);
    return { finished, seq: ack.seq, hand };
  }

  async function exclusive(group, operation) {
    healthy();
    check(!busy, 'TABLE_BUSY');
    stage = group;
    busy = true;
    try { return await operation(); }
    catch (error) { throw fail(error, 'TABLE_OPERATION_FAILED'); }
    finally { busy = false; stage = 'idle'; }
  }

  async function close(reason = 'settled') {
    check(!busy && !closing, 'TABLE_BUSY');
    check(reason === 'settled' || reason === 'dissolved', 'INVALID_CLOSE_REASON');
    if (reason === 'settled') healthy();
    closing = true;
    stage = 'close';
    try {
      const request = { ...match, reason };
      if (!disposed) request.expectedSeq = String(limit);
      const { data } = await post('close', request);
      check(data.state === 'closed' && data.reason === reason, 'CLOSE_MISMATCH');
      if (request.expectedSeq) verifyCounts(data);
    } catch (error) {
      throw safe(error, 'CLOSE_FAILED');
    } finally { dispose(); }
  }

  try {
    const request = { roomId, requestId: randomUUID() };
    if (previousGeneration != null) request.previousGeneration = previousGeneration;
    const { data: opened } = await post('open', request);
    check(opened.state === 'ready' && typeof opened.generation === 'string' &&
      opened.generation.length > 0 && opened.generation !== previousGeneration, 'INVALID_GENERATION');
    match = { roomId, generation: opened.generation };
    check(opened.room?.playerCount === seats.length, 'INVALID_ROSTER');
    for (const seat of seats) {
      const token = randomBytes(16).toString('hex');
      check(!liveMarkers.has(token), 'MARKER_COLLISION');
      liveMarkers.add(token);
      markers.set(seat, token);
      await connect(seat);
    }
    const owner = players.get('p1');
    ++limit;
    await submit(owner, command(owner, 'start', {}));
    await converge();
    await status();
    healthy();
    stage = 'idle';
  } catch (error) {
    const original = fail(error, 'TABLE_SETUP_FAILED');
    if (match) {
      try { await close('dissolved'); }
      catch { /* Preserve the initiating error. */ }
    }
    throw original;
  }

  return {
    generation: match.generation,
    async step({ duplicate = false, stage = 'normal' } = {}) {
      check(completed < decisions, 'MATCH_FINISHED');
      return exclusive(duplicate ? 'retry' : stage, () => decide(duplicate));
    },
    async rejoin(seat) {
      check(seats.includes(seat), 'INVALID_SEAT');
      return exclusive('rejoin', () => connect(seat, players.get(seat)));
    },
    close,
    dispose
  };
}
