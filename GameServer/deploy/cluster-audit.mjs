// SPDX-License-Identifier: Apache-2.0
// Independent reader for disposable loopback process tests. Never print credentials,
// commands or private room contents. This is not part of a deployed EGS server.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual, promisify } from 'node:util';

const run = promisify(execFile);
function check(actual, expected, name) {
  assert.ok(isDeepStrictEqual(actual, expected), name);
}

// Rust uses ordered keys in serde_json::Value and field order in typed commands.
function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])]));
  }
  return value;
}

function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export async function readRoom(database, roomId) {
  assert.ok(/^[A-Za-z0-9_-]{1,64}$/.test(roomId), 'Invalid test room');
  let env;
  try {
    const url = new URL(database);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== '127.0.0.1'
        || url.search || url.hash || !/^\/[a-zA-Z0-9_-]+$/.test(url.pathname)) throw new Error();
    env = {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PGHOST: '127.0.0.1',
      PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password),
      PGDATABASE: url.pathname.slice(1), PGOPTIONS: '-c default_transaction_read_only=on -c statement_timeout=3000'
    };
  } catch { throw new Error('Supply a disposable PostgreSQL URL on 127.0.0.1 without query parameters'); }
  // One statement observes the log, receipts and award at the same MVCC snapshot.
  const sql = `SELECT json_build_object(
    'seq', r.seq, 'snapshot', r.snapshot, 'winner', r.winner,
    'epoch', r.epoch::text, 'expired', r.lease_until <= statement_timestamp(),
    'log', (SELECT json_agg(json_build_object('seq', e.seq, 'epoch', e.epoch, 'event', e.event)
              ORDER BY e.seq) FROM egs_events e WHERE e.room_id=r.room_id),
    'receipts', (SELECT coalesce(json_object_agg(a.command_key, a.receipt),'{}'::json)
                 FROM egs_receipts a WHERE a.room_id=r.room_id),
    'refusals', (SELECT json_object_agg(f.command_key, f.receipt) FROM egs_refusals f WHERE f.room_id=r.room_id),
    'awards', (SELECT json_agg(json_build_array(winner,points)) FROM egs_results WHERE room_id=r.room_id),
    'outbox', (SELECT count(*) FROM egs_outbox WHERE room_id=r.room_id)
  ) FROM egs_rooms r WHERE r.room_id='${roomId}'`;
  try {
    const { stdout } = await run('psql', ['-XAtqw', '-v', 'ON_ERROR_STOP=1', '-c', sql],
      { env, timeout: 6000, maxBuffer: 2 * 1024 * 1024 });
    return JSON.parse(stdout);
  } catch { throw new Error('Cannot audit the test room with the local psql client'); }
}

export function auditReceipts(saved, receipts, winner) {
  const { snapshot, log } = saved;
  assert.equal(log.length, saved.seq);
  for (const [i, row] of log.entries()) {
    assert.ok(row.seq === i + 1 && row.event.seq === String(row.seq), 'Non-contiguous log');
  }
  const seen = new Set();
  const denied = new Set();
  for (const [seat, command, ack] of receipts) {
    const { version, roomId, matchId, commandId, epoch, turnOrTick, type, payload } = command;
    const key = seat + ':' + commandId;
    const hash = digest({ version, roomId, matchId, commandId, epoch, turnOrTick, type, payload: ordered(payload) });
    assert.ok(commandId === ack.commandId && matchId === snapshot.matchId, 'Receipt identity differs');
    if (!ack.accepted) {
      denied.add(key);
      check(saved.refusals?.[key], [hash, ack], 'Missing durable refusal');
      continue;
    }
    seen.add(key);
    const index = Number(ack.seq);
    const row = log[index - 1];
    assert.ok(ack.epoch === epoch && String(row?.epoch) === epoch, 'Receipt epoch differs');
    check(saved.receipts[key], [hash, index, row.epoch], 'Missing durable receipt');
    check(row.event.input, { seat, type, payload }, 'Wrong committed command');
  }
  assert.equal(denied.size, Object.keys(saved.refusals ?? {}).length, 'Unaccounted refusal');
  assert.ok(!Object.hasOwn(snapshot, 'receipts'), 'Snapshot still contains command history');
  assert.equal(seen.size, Object.keys(saved.receipts).length, 'Unaccounted successful command');
  assert.equal(seen.size, snapshot.receiptCount, 'Receipt count differs');
  check(saved.winner, winner, 'Room winner differs');
  check(snapshot.frame.state.winner, winner, 'Rule winner differs');
  for (const view of Object.values(snapshot.frame.views)) check(view.winner, winner, 'Seat result differs');
  check(saved.awards, winner ? [[winner, 1]] : null, 'Award differs');
  assert.equal(saved.outbox, winner ? 1 : 0);
}

// SIGKILL is not a database barrier. A COMMIT sent before exit can become
// visible after the first read. Fix the boundary with a second read before
// reconnecting, never by scanning the final log for a convenient epoch.
export function auditTakeover(cut, expired, restored, saved) {
  assert.equal(expired.expired, true, 'Lease still live before takeover');
  assert.equal(cut.epoch, expired.epoch, 'Writer changed before takeover');
  assert.equal(saved.epoch, restored.epoch, 'Unexpected second takeover');
  assert.ok(BigInt(restored.epoch) > BigInt(cut.epoch), 'Epoch did not advance');
  assert.equal(expired.log.length, expired.seq);
  assert.ok(expired.seq >= cut.seq && expired.seq <= Number(restored.seq), 'Recovery skipped committed state');
  assert.ok(saved.seq > expired.seq, 'No post-recovery events');
  check(expired.log.slice(0, cut.seq), cut.log, 'Pre-crash log prefix changed');
  check(saved.log.slice(0, expired.seq), expired.log, 'Expired log prefix changed');
  for (const row of expired.log.slice(cut.seq - 1)) {
    assert.equal(String(row.epoch), cut.epoch, 'Unexpected writer before takeover');
  }
  for (const row of saved.log.slice(expired.seq)) {
    assert.equal(String(row.epoch), restored.epoch, 'Old writer after takeover');
  }
}

// Reconstruct the tail after an observed checkpoint independently of the live owner.
// The production owner checkpoints game state separately from its append-only receipts.
export function auditDribble(cut, saved, restored, evaluate, expired) {
  auditTakeover(cut, expired, restored, saved);
  let frame = cut.snapshot.frame;
  const before = cut.log.at(-1);
  assert.ok(frame.state.tick >= 8 && frame.state.phase === 'playing');
  assert.ok(BigInt(restored.epoch) > BigInt(before.epoch));
  check(digest(ordered(restored.view)), saved.log[Number(restored.seq) - 1].event.views.p1,
    'First restored view differs from its committed event');
  for (const { event } of saved.log.slice(cut.seq)) {
    const { seq, nowMs, input } = event;
    frame = evaluate({ game: 'dribble', input, state: frame.state, ctx: { seq, nowMs, seed: 42, config: {} } });
    assert.ok(!frame.error, 'Rejected replay input');
    if (Number(seq) === expired.seq) check(frame, expired.snapshot.frame, 'Projection mismatch at lease expiry');
    check(digest(ordered(frame.events)), event.eventsHash, 'Domain event mismatch');
    for (const [seat, view] of Object.entries(frame.views)) {
      check(digest(ordered(view)), event.views[seat], 'Projection mismatch');
    }
  }
  check(frame, saved.snapshot.frame, 'Final state differs from checkpoint plus committed tail');
  return { checkpoint: cut.seq, atExpiry: expired.seq, tick: cut.snapshot.frame.state.tick, replayed: saved.seq - cut.seq };
}
