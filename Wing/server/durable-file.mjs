// SPDX-License-Identifier: Apache-2.0
/**
 * Durable files: how Wing replaces a settings file or a record that has no other copy.
 *
 * What a call guarantees:
 * - Whole. A write leaves the file, at every moment and after a crash or a power loss at any step, holding exactly its
 *   previous bytes or exactly the new ones. It is absent afterwards only if it was absent before.
 * - Durable. When a write returns, the new bytes and the folder entry have been flushed as far as Node can flush them:
 *   the file on every platform, and its folder as well on POSIX.
 * - One generation back. With `keepPrevious`, `<file>.bak` holds what the file held before the last write that changed
 *   it, and it only ever receives bytes that could be read.
 * - Nothing unread is destroyed. A file is never opened for writing in place. The bytes of a file that does not parse
 *   or validate are kept under `<file>.corrupt-<time>-<random>` before anything else takes its name, and the listeners
 *   of `onStorageProblem` are told.
 * - Errors are errors. A read that fails for any reason but "absent" is retried a few times for the codes that are
 *   transient on Windows and under load, then thrown. It never reads as the defaults.
 *
 * - One change at a time. A compare-and-write (`expected`) and a whole `updateJsonDurable`, its read, its change and its
 *   write, run while this process holds the file's lock (`takeFileLock`), so two processes changing one file never
 *   write over each other's change. The operating system lets the lock go when its process ends, however it ends.
 *
 * A write: the new bytes go to an exclusive temporary file in the same folder (`.<name>.<uuid>.tmp`), flushed before
 * it is closed, which is then renamed over the file; on POSIX the folder is flushed after the rename. A rename that
 * Windows refuses because a scanner holds the fresh file is retried for about a second. A temporary file a crash left
 * behind is removed by the next write of the same file in a later hour. The lock of a file is `.<name>.lock` beside
 * it, made by its first compare-and-write and kept, empty.
 *
 * Every file call goes through the `fs` module object at the moment of the call, so a test can fail any one of them.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

/** Codes a read meets when another program holds the file for a moment, or when the process is short of handles. */
const TRANSIENT_READ = new Set(['EBUSY', 'EPERM', 'EACCES', 'EAGAIN', 'EMFILE', 'ENFILE']);
const READ_TRIES = 6;
const READ_PAUSE_MS = 20;
const RENAME_TRIES = 10;
const STALE_TEMPORARY_MS = 60 * 60 * 1000;
const TEMPORARY_TAIL = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/;
/** `<name>.corrupt-<ISO time with dashes>-<8 hex>`: bytes a read could not use, kept for the creator. */
export const ASIDE_NAME = /^(.+)\.corrupt-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[0-9a-f]{8}$/;
/** How long a change waits for another process that holds the same file's lock before it gives up (`FILE_BUSY`). */
export const LOCK_WAIT_MS = 5000;
/**
 * Turns at a lock. No queue stands behind it: a process that changes a file again and again lets the lock go for a
 * moment between two changes, and one that waits has to look in that moment. It looks every `LOCK_PAUSE_MS` (Windows
 * makes about 16 of it), and a thread that has kept taking one lock for `LOCK_TURN_MS` leaves it alone for
 * `LOCK_YIELD_MS`, long enough to be looked at.
 */
const LOCK_PAUSE_MS = 2;
const LOCK_TURN_MS = 200;
const LOCK_YIELD_MS = 40;
/** SQLite's answers when another connection holds the database: `SQLITE_BUSY` and `SQLITE_LOCKED`. */
const SQLITE_HELD = new Set([5, 6]);

const listeners = new Set();
const swept = new Set();
/** The locks this thread holds, by their file, each marked while a section of `withFileLock` runs inside it. */
const locksHeld = new Map();
/** The lock this thread let go last, when, and since when it had been taking that one without a break. */
let lastTurn = { key: '', at: 0, since: 0 };
const utf8 = new TextDecoder('utf-8', { fatal: true });

function pause(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function storageError(code, file, message, cause) {
  return Object.assign(new Error(message), { code, file }, cause === undefined ? {} : { cause });
}

function busy(file, cause, here = false) {
  const error = storageError('FILE_BUSY', file, `另一个程序正在修改这个文件，稍后再试：${file}`, cause);
  return here ? Object.assign(error, { here }) : error;
}

/**
 * Takes the lock `lockFile` for this process and returns the function that lets it go. The lock is an exclusive
 * transaction on an empty SQLite database, the primitive `project/commit.mjs` guards a commit with: the operating system
 * drops it when the process ends, however it ends, so no process that died leaves it held and no pid is consulted. The
 * file is made when it is absent and never removed here; it holds no data. Waits up to `wait` milliseconds while another
 * process holds the lock, then throws `FILE_BUSY` (naming `file`, by default the lock itself); while an operation of
 * this thread holds it, throws `FILE_BUSY` with `here: true` at once, as waiting would only block the thread that would
 * let it go. A thread that takes one lock again and again pauses now and then, so that another process gets its turn.
 * This process must not open the lock file in any other way: on POSIX, closing any handle of a file lets go of every
 * lock the process holds on it.
 */
export function takeFileLock(lockFile, { wait = LOCK_WAIT_MS, file = lockFile } = {}) {
  const key = path.resolve(lockFile);
  if (locksHeld.has(key)) throw busy(file, undefined, true);
  fs.mkdirSync(path.dirname(key), { recursive: true });
  const asked = performance.now();
  let since = lastTurn.key === key && asked - lastTurn.at < LOCK_YIELD_MS ? lastTurn.since : asked;
  if (wait > 0 && asked - since > LOCK_TURN_MS) {
    pause(LOCK_YIELD_MS);
    since = performance.now();
  }
  const until = performance.now() + wait;
  let db;
  try {
    db = new DatabaseSync(key, { timeout: 0 });
    for (;;) {
      try {
        db.exec('BEGIN EXCLUSIVE');
        break;
      } catch (error) {
        if (!SQLITE_HELD.has(error?.errcode) || performance.now() >= until) throw error;
        pause(LOCK_PAUSE_MS);
      }
    }
  } catch (error) {
    try {
      db?.close();
    } catch {}
    if (SQLITE_HELD.has(error?.errcode)) throw busy(file, error);
    throw error;
  }
  const hold = { inside: false };
  locksHeld.set(key, hold);
  return () => {
    if (locksHeld.get(key) !== hold) return;
    locksHeld.delete(key);
    try {
      db.exec('ROLLBACK');
    } catch {
      /* Closing the connection ends the transaction too. */
    }
    try {
      db.close();
    } catch {
      /* The lock goes with the process at the latest. */
    }
    lastTurn = { key, at: performance.now(), since };
  };
}

/**
 * Runs `run` while this process holds the lock `lockFile` (`takeFileLock`) and returns its result. `run` must finish
 * before it returns: a call it makes for the same lock runs inside the section, as it cannot wait for itself.
 */
export function withFileLock(lockFile, run, options) {
  const key = path.resolve(lockFile);
  if (locksHeld.get(key)?.inside) return run();
  const release = takeFileLock(lockFile, options);
  const hold = locksHeld.get(key);
  hold.inside = true;
  try {
    const result = run();
    if (typeof result?.then === 'function') throw new TypeError('A section under a file lock must be synchronous');
    return result;
  } finally {
    hold.inside = false;
    release();
  }
}

/** The lock of the changes of `file`: `.<name>.lock` beside it, held by every compare-and-write of `file`. */
export function lockOf(file) {
  return path.join(path.dirname(file), `.${path.basename(file)}.lock`);
}

function tell(problem) {
  for (const listener of [...listeners]) {
    try {
      listener(problem);
    } catch {
      /* A listener's failure never turns a kept file into a failed read. */
    }
  }
}

/**
 * Tells `listener` of every problem a read or a write met: `{ code, file, movedTo?, restoredFrom?, cause? }`, where
 * `code` is `RESTORED_FROM_PREVIOUS` (the file did not parse, its `.bak` did and took its place), `MOVED_ASIDE` (the
 * file did not parse and there was no usable `.bak`) or `UNREADABLE_REPLACED` (a write found bytes that did not parse
 * and kept them aside instead of as the `.bak`). Returns a function that stops the telling.
 */
export function onStorageProblem(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The bytes of `file`, or null when it is absent. Transient refusals are retried; any other failure is thrown. */
function readBytes(file) {
  for (let attempt = 1; ; attempt++) {
    try {
      return fs.readFileSync(file);
    } catch (error) {
      if (error?.code === 'ENOENT') return null;
      if (!TRANSIENT_READ.has(error?.code) || attempt >= READ_TRIES) throw error;
      pause(READ_PAUSE_MS);
    }
  }
}

function parses(bytes, validate) {
  try {
    const value = JSON.parse(utf8.decode(bytes).replace(/^\uFEFF/, ''));
    if (validate && !validate(value)) return { ok: false, cause: '内容不符合要求' };
    return { ok: true, value };
  } catch (error) {
    return { ok: false, cause: error?.message || String(error) };
  }
}

function sameBytes(expected, actual) {
  if (expected === null || actual === null) return expected === actual;
  return Buffer.from(expected).equals(actual);
}

/** Renames `from` to `to`, trying again for a moment while Windows reports the target held. */
export function renameRetrying(from, to) {
  for (let attempt = 1; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      // Windows answers a rename onto a file a scanner or an indexer still holds with one of these, briefly.
      const held =
        error?.code === 'EBUSY' || (process.platform === 'win32' && ['EPERM', 'EACCES'].includes(error?.code));
      if (!held || attempt >= RENAME_TRIES) throw error;
      pause(20 * attempt);
    }
  }
}

/** Flushes a folder's entries. Windows cannot open a folder for that; some file systems cannot flush one. */
function flushFolder(dir) {
  if (process.platform === 'win32') return;
  const handle = fs.openSync(dir, 'r');
  try {
    fs.fsyncSync(handle);
  } catch (error) {
    if (!['EINVAL', 'ENOTSUP'].includes(error?.code)) throw error;
  } finally {
    fs.closeSync(handle);
  }
}

/** Removes the temporary files a crash left beside `target`, once per process and only those an hour old. */
function sweepTemporaries(target) {
  if (swept.has(target)) return;
  swept.add(target);
  const dir = path.dirname(target);
  const prefix = '.' + path.basename(target) + '.';
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (!name.startsWith(prefix) || !TEMPORARY_TAIL.test(name.slice(prefix.length))) continue;
    try {
      const file = path.join(dir, name);
      if (Date.now() - fs.lstatSync(file).mtimeMs > STALE_TEMPORARY_MS) fs.rmSync(file, { force: true });
    } catch {
      /* Another writer may have taken it; it is swept again by a later process. */
    }
  }
}

/** Puts `bytes` under `target` whole: an exclusive flushed temporary file, a rename, a flush of the folder. */
function replace(target, bytes, { mode, flush = true } = {}) {
  sweepTemporaries(target);
  const dir = path.dirname(target);
  const temp = path.join(dir, `.${path.basename(target)}.${randomUUID()}.tmp`);
  try {
    fs.writeFileSync(temp, bytes, { flag: 'wx', flush, ...(mode === undefined ? {} : { mode }) });
    renameRetrying(temp, target);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  if (flush) flushFolder(dir);
}

function asideName(file) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return `${file}.corrupt-${stamp}-${randomBytes(4).toString('hex')}`;
}

/** Writes `bytes` under a new `.corrupt-` name beside `file`, flushed, without touching `file`. */
function copyAside(file, bytes, mode) {
  const aside = asideName(file);
  fs.writeFileSync(aside, bytes, { flag: 'wx', flush: true, ...(mode === undefined ? {} : { mode }) });
  flushFolder(path.dirname(file));
  return aside;
}

function modeOf(file) {
  const entry = fs.lstatSync(file, { throwIfNoEntry: false });
  return entry?.isFile() ? entry.mode & 0o777 : undefined;
}

function writeBytes(file, data, options, readable) {
  // A compare-and-write compares and replaces under the file's lock: no other process's change lands in between.
  if (options?.expected === undefined) return replaceBytes(file, data, options, readable);
  return withFileLock(lockOf(file), () => replaceBytes(file, data, options, readable), { wait: options.wait, file });
}

function replaceBytes(file, data, { mode, keepPrevious = true, expected, flush = true } = {}, readable) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const entry = fs.lstatSync(file, { throwIfNoEntry: false });
  if (entry && !entry.isFile()) throw storageError('FILE_NOT_REGULAR', file, `不是普通文件，不能替换：${file}`);
  const old = entry ? readBytes(file) : null;
  if (expected !== undefined && !sameBytes(expected, old)) {
    throw storageError('FILE_CHANGED', file, `文件在读取之后已被改动：${file}`);
  }
  if (old && old.equals(data)) return { changed: false };
  // A file keeps its own permissions unless the caller names them.
  const fileMode = mode ?? (entry ? entry.mode & 0o777 : undefined);
  if (keepPrevious && old) {
    if (!readable || readable(old)) replace(file + '.bak', old, { mode: fileMode, flush });
    else tell({ code: 'UNREADABLE_REPLACED', file, movedTo: copyAside(file, old, fileMode) });
  }
  replace(file, data, { mode: fileMode, flush });
  return { changed: true };
}

/**
 * Replaces `file` with `bytes` (a Buffer, a typed array or a string, written as UTF-8). Returns `{ changed }`: equal
 * bytes write nothing and leave `.bak` alone. `expected` asks for the file to still hold those bytes (`null`: to be
 * absent) and throws `FILE_CHANGED` otherwise; the comparison and the replacement then hold the file's lock, waiting up
 * to `wait` milliseconds (`LOCK_WAIT_MS`) for another process's change before `FILE_BUSY`. `mode` sets the permissions of
 * the file and of its `.bak`; `flush: false` keeps the write whole but skips the flushes, for a cache written many times
 * a minute.
 */
export function writeFileDurable(file, bytes, options = {}) {
  const data = typeof bytes === 'string' ? Buffer.from(bytes, 'utf8') : Buffer.from(bytes);
  return writeBytes(file, data, options, null);
}

/**
 * Writes `value` as `JSON.stringify(value, null, 2) + '\n'`. The text is parsed back and given to `validate` before
 * any disk write, so a value the next read would refuse is refused here (`INVALID_VALUE`). The previous bytes become
 * the `.bak` only when they parse and validate; otherwise they are kept under a `.corrupt-` name.
 */
export function writeJsonDurable(file, value, { validate, ...options } = {}) {
  const text = JSON.stringify(value, null, 2) + '\n';
  const data = Buffer.from(text, 'utf8');
  if (!parses(data, validate).ok) throw storageError('INVALID_VALUE', file, `要写入的内容无效：${file}`);
  return writeBytes(file, data, options, old => parses(old, validate).ok);
}

/**
 * Reads JSON. Returns `{ value, bytes, source, problem? }`, `source` being `file`, `previous` or `default`. An absent
 * file gives a copy of `fallback` and no problem; its `.bak` is not consulted, so a file removed on purpose stays
 * removed. A file that does not parse or validate is never written over before its bytes are safe under a `.corrupt-`
 * name: with a usable `.bak` the unreadable bytes are copied aside and the backup takes the file's place; without one
 * the file is renamed aside and the fallback returned. Either way the listeners are told. Failing to keep the bytes
 * aside throws.
 */
export function readJsonChecked(file, { fallback, validate, mode } = {}, attempt = 1) {
  const bytes = readBytes(file);
  if (bytes === null) return { value: structuredClone(fallback), bytes: null, source: 'default' };
  const current = parses(bytes, validate);
  if (current.ok) return { value: current.value, bytes, source: 'file' };
  const previousFile = file + '.bak';
  const previous = readBytes(previousFile);
  const restored = previous && parses(previous, validate);
  const fileMode = mode ?? modeOf(file);
  if (restored?.ok) {
    // The name is never absent: it holds the unreadable bytes until it holds the backup's.
    const movedTo = copyAside(file, bytes, fileMode);
    replace(file, previous, { mode: fileMode });
    const problem = { code: 'RESTORED_FROM_PREVIOUS', file, movedTo, restoredFrom: previousFile, cause: current.cause };
    tell(problem);
    return { value: restored.value, bytes: previous, source: 'previous', problem };
  }
  const movedTo = asideName(file);
  try {
    renameRetrying(file, movedTo);
  } catch (error) {
    // Another process moved the same file aside first: read what is there now.
    if (error?.code === 'ENOENT' && attempt < 3)
      return readJsonChecked(file, { fallback, validate, mode }, attempt + 1);
    throw error;
  }
  flushFolder(path.dirname(file));
  const problem = { code: 'MOVED_ASIDE', file, movedTo, cause: current.cause };
  tell(problem);
  return { value: structuredClone(fallback), bytes: null, source: 'default', problem };
}

/**
 * Reads, changes and writes JSON while this process holds the file's lock, so that another process's update waits for
 * this one and starts from its result: two processes changing one file keep both changes. The lock is waited for up to
 * `wait` milliseconds (`LOCK_WAIT_MS`), then the update throws `FILE_BUSY` with nothing written. The write still compares
 * the bytes read: when a writer that takes no lock changed the file in between, the read and `change` run again on its
 * result, up to three times, then `FILE_CHANGED`. `change` receives the value and returns the next one, or changes it in
 * place and returns nothing; it must not wait for anything. Returns `{ changed, value }`.
 */
export function updateJsonDurable(file, { fallback, validate, wait, ...options } = {}, change) {
  return withFileLock(
    lockOf(file),
    () => {
      for (let attempt = 1; ; attempt++) {
        const read = readJsonChecked(file, { fallback, validate, mode: options.mode });
        const next = change(read.value);
        const value = next === undefined ? read.value : next;
        try {
          return { ...writeJsonDurable(file, value, { ...options, validate, expected: read.bytes }), value };
        } catch (error) {
          if (error?.code !== 'FILE_CHANGED' || attempt >= 3) throw error;
        }
      }
    },
    { wait, file }
  );
}

/** Removes `file` and its `.bak`. Bytes kept under `.corrupt-` names stay. */
export function removeDurable(file) {
  for (const name of [file, file + '.bak']) fs.rmSync(name, { force: true });
  try {
    flushFolder(path.dirname(file));
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
}

/** The `.corrupt-` files directly in `dir`, by name, as `{ file, name }` with `name` the file they came from. */
export function filesKeptAside(dir) {
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .map(name => [name, ASIDE_NAME.exec(name)])
    .filter(([, match]) => match)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, match]) => ({ file: path.join(dir, name), name: match[1] }));
}

/** The value of `file`, or a copy of `fallback` when it is absent. Problems go to the listeners; errors are thrown. */
export function readJsonOr(file, fallback) {
  return readJsonChecked(file, { fallback }).value;
}

/** `writeJsonDurable` under the name of the old helpers. */
export function writeJson(file, value, options) {
  return writeJsonDurable(file, value, options);
}
