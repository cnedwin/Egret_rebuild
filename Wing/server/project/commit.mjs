// SPDX-License-Identifier: Apache-2.0
// The database coordinates cooperating local processes. It never replaces the project's editable files.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Worker, workerData, parentPort, isMainThread } from 'node:worker_threads';
import { validSegment } from '../project-modules.mjs';

const digest = data => createHash('sha256').update(data).digest('hex');
const fail = (message, code = 'PROJECT_CONFLICT') => {
  throw Object.assign(new Error(message), { status: 409, code });
};
const changed = () => fail('工程内容已更改，请刷新后再提交。');
const blocked = () => fail('工程有未完成的写入，无法安全恢复。请先保留文件并检查冲突。', 'PROJECT_RECOVERY');
const readers = new Map();

function identity(root) {
  const { dev, ino } = fs.statSync(root, { bigint: true });
  return digest(JSON.stringify([root, String(dev), String(ino)]));
}

function transaction(db, mode, fn) {
  db.exec('BEGIN ' + mode);
  try {
    const result = fn();
    if (result?.then) throw new TypeError('Project transactions must be synchronous');
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * Wing's home, as the rest of Wing finds it: `EGRET_WING_HOME`, else `~/.egret-wing`. The commit records live there
 * with Wing's other records, so that a Wing given a home of its own writes nothing under the user's.
 */
function wingHome() {
  return process.env.EGRET_WING_HOME || path.join(os.homedir(), '.egret-wing');
}

function access(dir, run, writer = false) {
  const root = fs.realpathSync.native(dir);
  const key = identity(root);
  const folder = path.join(wingHome(), 'commits-v1');
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(folder, key + '.sqlite'), { timeout: isMainThread ? 60 : 1500 });
  try {
    if (db.prepare('PRAGMA journal_mode').get().journal_mode !== 'delete') blocked();
    db.exec('PRAGMA synchronous = EXTRA');
    db.exec(
      'CREATE TABLE IF NOT EXISTS operations (id TEXT PRIMARY KEY, hash TEXT, claim TEXT, state TEXT, seq INTEGER UNIQUE, kind TEXT, item TEXT, result TEXT, manifest TEXT);' +
        'CREATE TABLE IF NOT EXISTS originals (op TEXT, file TEXT, previous BLOB, candidate BLOB, mode INTEGER, PRIMARY KEY(op,file));' +
        "CREATE UNIQUE INDEX IF NOT EXISTS one_pending ON operations(state) WHERE state='prepared'"
    );
    // Keep an OS-backed ownership lock across BOTH transactions. A reader seeing the
    // durable intent may recover it only after the live writer has exited or finished.
    const guard = fn => {
      const ownership = new DatabaseSync(path.join(folder, key + '.guard'), { timeout: isMainThread ? 60 : 1500 });
      try {
        return transaction(ownership, 'EXCLUSIVE', fn);
      } finally {
        ownership.close();
      }
    };
    return writer ? guard(() => run(db, root, key)) : run(db, root, key, guard);
  } catch (error) {
    if (error.errcode === 5 || error.errcode === 6) fail('工程正在提交，请稍后重试。', 'PROJECT_BUSY');
    throw error;
  } finally {
    db.close();
  }
}

// Resolve each component, including the final path. A directory may not redirect a write to a sibling project.
function inspect(root, file) {
  let at = root;
  const parts = file.split('/');
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!validSegment(part) && !(i === 0 && part === '.wing')) changed();
    at = path.join(at, part);
    const entry = fs.lstatSync(at, { throwIfNoEntry: false });
    if (!entry) continue;
    if (entry.isSymbolicLink() || fs.realpathSync.native(at) !== at) changed();
    if (i + 1 < parts.length) {
      if (!entry.isDirectory()) changed();
    } else {
      if (!entry.isFile()) changed();
      return { path: at, mode: entry.mode & 0o777, bytes: fs.readFileSync(at) };
    }
  }
  return { path: at, mode: 0o600, bytes: null };
}

export function projectBytes(dir, file) {
  return inspect(fs.realpathSync.native(dir), file).bytes;
}
export const projectJson = value => JSON.stringify(value, null, 2) + '\n';

const bytes = value =>
  value === null ? null : typeof value === 'string' || value instanceof Uint8Array ? Buffer.from(value) : changed();
const equal = (a, b) => (a === null || b === null ? a === b : a.equals(b));
const hash = b => (b === null ? null : digest(b));
const manifest = rows => digest(JSON.stringify(rows.map(r => [r.file, hash(r.previous), hash(r.candidate), r.mode])));
const pending = db => db.prepare("SELECT * FROM operations WHERE state='prepared'").get();
const lookup = (db, id) => db.prepare('SELECT * FROM operations WHERE id=?').get(id);
function receipt(row, replayed = true) {
  if (!row) return null;
  if (row.state !== 'committed') return { state: 'pending' };
  return {
    state: 'committed',
    operationId: row.id,
    seq: row.seq,
    kind: row.kind,
    key: row.item,
    result: JSON.parse(row.result),
    replayed
  };
}

function replace(root, row, restore) {
  const from = restore ? row.candidate : row.previous;
  const to = restore ? row.previous : row.candidate;
  const current = inspect(root, row.file);
  if (restore && equal(current.bytes, to)) return;
  if (!equal(current.bytes, from)) changed();
  if (equal(from, to)) return;
  if (to === null) fs.unlinkSync(current.path);
  else {
    fs.mkdirSync(path.dirname(current.path), { recursive: true });
    const temp = path.join(path.dirname(current.path), '.wing-write-' + randomUUID() + '.tmp');
    try {
      fs.writeFileSync(temp, to, { flag: 'wx', mode: row.mode, flush: true });
      if (!equal(fs.readFileSync(temp), to) || !equal(inspect(root, row.file).bytes, from)) changed();
      fs.renameSync(temp, current.path);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }
  // POSIX requires syncing the containing directory as well as the replacement bytes.
  if (process.platform !== 'win32') {
    const handle = fs.openSync(path.dirname(current.path), 'r');
    try {
      fs.fsyncSync(handle);
    } finally {
      fs.closeSync(handle);
    }
  }
  if (!equal(inspect(root, row.file).bytes, to)) blocked();
}

// No database receipt means no commit. Never replace unknown bytes with an earlier version.
function recover(db, root, key) {
  const op = pending(db);
  if (!op) return;
  const rows = db
    .prepare('SELECT * FROM originals WHERE op=? ORDER BY rowid')
    .all(op.id)
    .map(row => ({ ...row, previous: bytes(row.previous), candidate: bytes(row.candidate) }));
  if (identity(root) !== key || !rows.length || manifest(rows) !== op.manifest) blocked();
  for (const row of rows) {
    const current = inspect(root, row.file).bytes;
    if (!equal(current, row.previous) && !equal(current, row.candidate)) blocked();
  }
  for (const row of rows.reverse()) replace(root, row, true);
  db.prepare("UPDATE operations SET state='interrupted' WHERE id=?").run(op.id);
  db.prepare('DELETE FROM originals WHERE op=?').run(op.id);
}

export function readLedger(dir, fn) {
  const real = fs.realpathSync.native(dir);
  if (readers.has(real)) return fn(readers.get(real));
  return access(real, (db, root, key, guard) => {
    const open = () => {
      if (identity(root) !== key) changed();
      readers.set(real, db);
      try {
        return fn(db);
      } finally {
        readers.delete(real);
      }
    };
    const retry = Symbol();
    const result = transaction(db, 'DEFERRED', () => (pending(db) ? retry : open()));
    if (result !== retry) return result;
    return guard(() =>
      transaction(db, 'EXCLUSIVE', () => {
        recover(db, root, key);
        return open();
      })
    );
  });
}

export const readProject = (dir, readSync) => readLedger(dir, () => readSync());
export const projectSequence = dir =>
  readLedger(
    dir,
    db => db.prepare("SELECT IFNULL(MAX(seq),0) AS seq FROM operations WHERE state='committed'").get().seq
  );
export async function projectReceipt(dir, id) {
  return readLedger(dir, db => receipt(lookup(db, id)));
}
export function latestProjectReceipts(dir, kind) {
  return readLedger(dir, db =>
    db
      .prepare(
        "SELECT * FROM operations WHERE seq IN (SELECT max(seq) FROM operations WHERE kind=? AND state='committed' GROUP BY item) ORDER BY seq"
      )
      .all(kind)
      .map(row => receipt(row))
  );
}

function reserve(dir, operationId, requestHash) {
  if (!operationId || !requestHash) changed();
  return access(
    dir,
    (db, root, key) =>
      transaction(db, 'EXCLUSIVE', () => {
        recover(db, root, key);
        const row = lookup(db, operationId);
        if (row) {
          if (row.hash !== requestHash) changed();
          return receipt(row);
        }
        const claim = randomUUID();
        db.prepare("INSERT INTO operations(id,hash,claim,state) VALUES(?,?,?,'reserved')").run(
          operationId,
          requestHash,
          claim
        );
        return { state: 'reserved', claim };
      }),
    true
  );
}

export function commitProjectSync(
  dir,
  { changes, operationId = randomUUID(), requestHash, claim, kind = '', key: item = '', result = null, verify, ledger }
) {
  const rows = Object.entries(changes).map(([file, c]) => ({
    file,
    previous: bytes(c.before),
    candidate: bytes(c.after)
  }));
  if (!rows.length || !operationId) changed();
  const names = new Set();
  for (const row of rows) {
    const name = row.file.normalize('NFC').toLowerCase();
    if (names.has(name)) changed();
    names.add(name);
  }
  const request = requestHash ?? digest(JSON.stringify([kind, item, manifest(rows), result]));
  return access(
    dir,
    (db, root, key) => {
      const prior = transaction(db, 'EXCLUSIVE', () => {
        recover(db, root, key);
        const row = lookup(db, operationId);
        if (row && row.hash !== request) changed();
        if (row?.state === 'committed') return receipt(row);
        if (row ? row.state !== 'reserved' || !claim || row.claim !== claim : claim !== undefined) changed();
        if (identity(root) !== key) changed();
        verify?.();
        const save = db.prepare('INSERT INTO originals VALUES(?,?,?,?,?)');
        for (const r of rows) {
          const actual = inspect(root, r.file);
          if (!equal(actual.bytes, r.previous)) changed();
          r.mode = actual.mode;
          save.run(operationId, r.file, r.previous, r.candidate, r.mode);
        }
        db.prepare(
          "INSERT OR REPLACE INTO operations(id,hash,state,kind,item,result,manifest) VALUES(?,?,'prepared',?,?,?,?)"
        ).run(operationId, request, kind, item, JSON.stringify(result), manifest(rows));
      });
      if (prior) return prior;
      try {
        return transaction(db, 'EXCLUSIVE', () => {
          const row = pending(db);
          if (row?.id !== operationId || row.manifest !== manifest(rows) || identity(root) !== key) changed();
          verify?.();
          ledger?.before(db, rows);
          for (const r of rows) replace(root, r, false);
          const seq = db.prepare('SELECT coalesce(max(seq),0)+1 AS seq FROM operations').get().seq;
          ledger?.after(db, seq);
          db.prepare("UPDATE operations SET state='committed',seq=? WHERE id=?").run(seq, operationId);
          db.prepare('DELETE FROM originals WHERE op=?').run(operationId);
          return receipt(lookup(db, operationId), false);
        });
      } catch (error) {
        transaction(db, 'EXCLUSIVE', () => recover(db, root, key));
        throw error;
      }
    },
    true
  );
}

// Keep at most one idle worker for the next claim or publication. Its SQLite connections
// and project locks have already closed. Concurrent callers still get independent workers.
let idle;
function checkout() {
  // A worker reads its environment when it starts: one started for another Wing home is not reused.
  const home = wingHome();
  if (idle) {
    const saved = idle;
    idle = undefined;
    clearTimeout(saved.timer);
    if (saved.home === home) {
      saved.thread.ref();
      return saved;
    }
    void saved.thread.terminate();
  }
  const thread = new Worker(new URL(import.meta.url), { workerData: { commitEntry: import.meta.url }, execArgv: [] });
  const slot = { thread, home };
  function lost(error) {
    if (idle === slot) idle = undefined;
    clearTimeout(slot.timer);
    slot.fail?.(error);
  }
  thread.once('error', lost);
  thread.once('exit', () => lost(new Error('工程提交进程已退出')));
  return slot;
}

function inWorker(dir, plan, reserveOnly) {
  return new Promise((resolve, reject) => {
    const slot = checkout();
    const { thread } = slot;
    const finish = () => {
      clearTimeout(slot.timer);
      slot.fail = undefined;
      thread.off('message', reply);
    };
    function reply({ result, error }) {
      finish();
      if (idle) void thread.terminate();
      else {
        idle = slot;
        thread.unref();
        slot.timer = setTimeout(() => {
          if (idle === slot) {
            idle = undefined;
            void thread.terminate();
          }
        }, 120_000).unref();
      }
      if (error) reject(Object.assign(new Error(error.message), error));
      else resolve(result);
    }
    slot.fail = error => {
      finish();
      reject(error);
    };
    slot.timer = setTimeout(() => {
      slot.fail(
        Object.assign(new Error('工程提交超时，请先查询操作结果。'), {
          status: 503,
          code: 'PROJECT_COMMIT_TIMEOUT',
          phase: reserveOnly ? 'reserve' : 'commit'
        })
      );
      void thread.terminate();
    }, 30000);
    thread.once('message', reply);
    try {
      thread.postMessage({ dir, plan, reserveOnly });
    } catch (error) {
      slot.fail(error);
      void thread.terminate();
    }
  });
}

export const commitProject = (dir, plan) => inWorker(dir, plan, false);
export const reserveProjectOperation = (dir, operationId, requestHash) =>
  inWorker(dir, { operationId, requestHash }, true);
if (workerData?.commitEntry === import.meta.url) {
  parentPort.on('message', ({ dir, plan, reserveOnly }) => {
    try {
      const result = reserveOnly ? reserve(dir, plan.operationId, plan.requestHash) : commitProjectSync(dir, plan);
      parentPort.postMessage({ result });
    } catch (error) {
      parentPort.postMessage({ error: { message: error.message, status: error.status, code: error.code } });
    }
  });
}
