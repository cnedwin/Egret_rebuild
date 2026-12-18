// SPDX-License-Identifier: Apache-2.0
/**
 * Wing's recycle bin: a folder for each deleted project, `<entry>/project` beside `<entry>/trash.json`.
 *
 * Every step that moves a project into the bin or out of it is recorded in `trash.json` before it is taken, so that a
 * process stopped at any point leaves one whole copy of the project and a record that names where it is:
 *
 * - Delete. The record is written in state `moving` (T1). The project's folder is renamed to a place beside it,
 *   `<folder>/.wing-trash-<hex>/project`, which the catalog does not list (T2): a rename within one folder, which a
 *   file another program holds refuses with nothing changed, and never a copy. The detached folder is renamed into the
 *   bin or, when the bin is on another volume, copied there in a worker thread under a name of that attempt alone
 *   (`project.partial-<hex>`), compared file by file, flushed, renamed and compared again (T3). The record then says
 *   `trashed`, and the detach place is removed (T4).
 * - Restore. The record says `restoring`, with a staging place beside the destination (U1). The project is renamed or
 *   copied there (U2), renamed to its place in the workspace (U3), and the entry is emptied (U4).
 *
 * One operation at a time. Every operation that changes an entry, a delete and its copy, a restore, a purge, a pass of
 * recovery or expiry, holds the entry's claim from its first step to its last, the copy in a worker included: a lock
 * (`<bin>/.locks/<entry>.lock`) that the operating system lets go when the process ends, however it ends. An entry
 * whose claim another operation holds is left to it; one whose operation died is free at once, whatever became of
 * that process's pid. A claim's file is taken and removed only under the bin's guard (`<bin>/.locks/guard`), so that
 * no two operations ever hold one entry through two files.
 *
 * `recover()` finishes or undoes what a stopped process left, from the records and the folders alone. It runs when the
 * server starts and before every operation of the bin, and may run twice or in two processes at once. A copy into the
 * bin that fails is tried again by recovery at the earliest a minute later, and after every further failure twice as
 * long later, up to a day; the record holds the failures and the last error meanwhile. Listing deletes nothing.
 * `expire()` empties an entry older than `TRASH_DAYS` days at the earliest a day after it first saw it expired, so a
 * clock that is wrong for less than a day destroys nothing.
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { readJsonChecked, takeFileLock, withFileLock, writeJsonDurable } from '../durable-file.mjs';

/** How long a deleted project waits in the recycle bin before it is emptied. */
export const TRASH_DAYS = 30;

const DAY = 24 * 60 * 60 * 1000;
const RECORD = 'trash.json';
/** An entry's folder: the time of the delete and the project's id. */
const ENTRY_NAME = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z--(.+)$/;
/** The detach and staging places in a workspace, and the ones being removed. */
const PLACE = /^\.wing-(?:trash|restore)-[0-9a-f]{8}$/;
const DISCARDED = /^\.wing-discard-[0-9a-f]{8}$/;
/** States an entry is in only while an operation works on it, or after one that stopped. */
const PASSING = new Set(['moving', 'restoring']);
/**
 * Fields of one operation in progress, dropped when it ends: `owner` only in records of earlier versions, which named
 * the process by its pid; the failures of a copy into the bin and when recovery tries it again.
 */
const TRANSIENT = ['owner', 'staging', 'restoreTo', 'stagedIdentity', 'copyFailures', 'copyError', 'retryAt'];
/** A detach place no record names is adopted only when it is older than this, never while another process fills it. */
const ADOPT_AFTER = 60 * 1000;
/** How long a restore or a purge waits for a short operation of another process on the same entry. */
const CLAIM_WAIT_MS = 1000;
/** A copy into the bin that failed is tried again after this, twice as long after every further failure, up to a day. */
const RETRY_AFTER = 60 * 1000;
const RETRY_MAX = DAY;
/** The folder of the claims, in the bin, and the guard under which a claim's file is taken and removed. */
const LOCKS = '.locks';
const GUARD = 'guard';
/** What a copy into a folder leaves while it runs: a name of each attempt, or the one name of earlier versions. */
const PARTIAL = /^project\.partial(?:-[0-9a-f]{8})?$/;
const HELD = new Set(['EPERM', 'EBUSY', 'EACCES']);

const isRecord = value => !!value && typeof value === 'object' && !Array.isArray(value);
const hex = () => randomBytes(4).toString('hex');
const exists = file => fs.lstatSync(file, { throwIfNoEntry: false }) !== undefined;
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** A folder's device and inode: the same after a rename on its volume, never the same after a copy. */
function identity(dir) {
  const stat = fs.statSync(dir, { bigint: true, throwIfNoEntry: false });
  return stat ? `${stat.dev}:${stat.ino}` : null;
}

/** Renames; a target another program holds open on Windows gets a few more tries. */
function renameHeld(from, to) {
  for (let attempt = 1; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      const held =
        error?.code === 'EBUSY' ||
        (process.platform === 'win32' && (error?.code === 'EPERM' || error?.code === 'EACCES'));
      if (!held || attempt >= 5) throw error;
      pause(300);
    }
  }
}

/** `job`, which lets `claim` go when it settles; its failure is the caller's to handle and never unhandled. */
function keepUntil(claim, job) {
  const kept = job.finally(() => claim.end());
  kept.catch(() => {});
  return kept;
}

/** Removes `dir` when it is empty; a folder that still holds something stays. */
function removeEmpty(dir) {
  try {
    fs.rmdirSync(dir);
  } catch {}
}

/** The manifest of the project in `dir`: `null` when there is none, `{}` when it cannot be read. */
function readManifest(dir) {
  let text;
  try {
    text = fs.readFileSync(path.join(dir, 'wing.project.json'), 'utf8');
  } catch {
    return null;
  }
  try {
    const value = JSON.parse(text);
    return isRecord(value) ? value : {};
  } catch {
    return {};
  }
}

/** `record` in `state`, without the fields of the operation that ended. */
function withState(record, state) {
  const next = { ...record, state };
  for (const field of TRANSIENT) delete next[field];
  return next;
}

function inUse(error, action) {
  return Object.assign(new Error(`项目里有文件正被其他程序使用，没有${action}。关闭使用它的程序后再试。`), {
    code: 'PROJECT_IN_USE',
    cause: error
  });
}

/** Copies `from` to `to` in a worker thread; `to` appears only when the copy is whole. */
function copyInWorker(from, to) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./recycle-copy.mjs', import.meta.url), {
      workerData: { from, to },
      execArgv: []
    });
    let copied = false;
    let failure;
    worker.once('message', () => {
      copied = true;
    });
    worker.once('error', error => {
      failure = error;
    });
    worker.once('exit', () => (copied ? resolve() : reject(failure ?? new Error('项目没有复制完'))));
  });
}

export class RecycleBin {
  /** Folders this process is removing. */
  #removing = new Set();
  #workspaceRoot;
  #occupied;
  #updateConfig;

  /**
   * @param {object} ports
   * @param {string} ports.root The bin's folder.
   * @param {() => string} ports.workspaceRoot The folder workspace projects are restored to.
   * @param {(id: string) => boolean} ports.occupied Whether the hub lists a project of this id now.
   * @param {(change: (cfg: object) => void) => void} ports.updateConfig Changes `workspace.json`.
   */
  constructor({ root, workspaceRoot, occupied, updateConfig }) {
    this.root = root;
    this.#workspaceRoot = workspaceRoot;
    this.#occupied = occupied;
    this.#updateConfig = updateConfig;
  }

  /**
   * Moves the workspace project in `dir` into the bin. Returns `{ entry, transfer }`: `transfer` is null when the
   * project was renamed into the bin, and otherwise the promise of the entry once its copy on the bin's volume is whole
   * (the project is put back where it was when the copy fails). Refused, with nothing changed, when a file of the
   * project is in use.
   */
  trashProject({ id, title, dir }) {
    this.recover();
    const { entryId, entryDir, deletedAt, claim } = this.#newEntry(id);
    let result = null;
    try {
      const place = path.join(path.dirname(dir), `.wing-trash-${hex()}`);
      const record = {
        schema: 2,
        entryId,
        id,
        title,
        deletedAt,
        external: false,
        path: dir,
        state: 'moving',
        detached: path.join(place, 'project'),
        identity: identity(dir)
      };
      try {
        this.#write(entryDir, record);
        fs.mkdirSync(place);
        renameHeld(dir, record.detached);
      } catch (error) {
        removeEmpty(place);
        fs.rmSync(entryDir, { recursive: true, force: true });
        throw HELD.has(error?.code) ? inUse(error, '删除') : error;
      }
      result = this.#transfer(entryDir, record, true);
      if (result.transfer) result.transfer = keepUntil(claim, result.transfer);
      return result;
    } finally {
      if (!result?.transfer) claim.end();
    }
  }

  /** Takes a project opened from elsewhere on disk off the list; its folder stays where it is. */
  trashExternal({ id, title, dir }) {
    this.recover();
    const { entryId, entryDir, deletedAt, claim } = this.#newEntry(id);
    try {
      const record = { schema: 2, entryId, id, title, deletedAt, external: true, path: dir, state: 'moving' };
      try {
        this.#write(entryDir, record);
        this.#forget(id);
      } catch (error) {
        fs.rmSync(entryDir, { recursive: true, force: true });
        throw error;
      }
      return { entry: this.#write(entryDir, withState(record, 'trashed')), transfer: null };
    } finally {
      claim.end();
    }
  }

  /** What the bin holds, newest first. An entry that holds a project but no readable record is listed again. */
  list() {
    this.recover();
    return this.#entries()
      .map(({ record }) => record)
      .sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));
  }

  /** The entry named `entryId`, as `{ entryDir, record }`, or an error the creator can read. */
  entry(entryId) {
    const entry =
      typeof entryId === 'string' && path.basename(entryId) === entryId && !entryId.startsWith('.')
        ? this.#load(entryId)
        : null;
    if (!entry) throw new Error('回收站里没有这一项');
    return entry;
  }

  /**
   * Puts a project back: a workspace project into the workspace under its id, a project opened from elsewhere back on
   * the list. Refused when a project of the same id is there now. Returns `{ entry, transfer }` as `trashProject` does.
   */
  restore(entryId) {
    this.recover();
    const { entryDir, record, claim } = this.#take(entryId);
    let transfer = null;
    try {
      if (record.state === 'lost') throw new Error(`这个项目的文件已经找不到了：${record.detached || record.path}`);
      if (this.#occupied(record.id)) throw new Error(`已经有一个叫「${record.id}」的项目，先把它改名或移走再恢复`);
      if (record.external) return { entry: this.#restoreExternal(entryDir, record), transfer: null };
      if (record.state === 'moving') {
        // A delete that could not be finished: the project is still whole beside where it was.
        if (!this.#putBack(entryDir, record)) throw new Error(`原来的位置已经有文件夹：${record.path}`);
        return { entry: withState(record, 'restored'), transfer: null };
      }
      if (record.state === 'restoring') throw new Error(`目标位置已经有文件夹：${record.restoreTo}`);
      const workspace = this.#workspaceRoot();
      const restoreTo = path.join(workspace, record.id);
      if (exists(restoreTo)) throw new Error(`目标位置已经有文件夹：${restoreTo}`);
      const place = path.join(workspace, `.wing-restore-${hex()}`);
      const intent = withState(record, 'restoring');
      Object.assign(intent, { staging: path.join(place, 'project'), restoreTo });
      this.#write(entryDir, intent);
      try {
        fs.mkdirSync(place);
        renameHeld(path.join(entryDir, 'project'), intent.staging);
      } catch (error) {
        if (error?.code === 'EXDEV') {
          transfer = keepUntil(claim, this.#stage(entryDir, intent));
          return { entry: intent, transfer };
        }
        removeEmpty(place);
        this.#write(entryDir, withState(record, 'trashed'));
        throw HELD.has(error?.code) ? inUse(error, '恢复') : error;
      }
      return { entry: this.#publish(entryDir, intent), transfer: null };
    } finally {
      if (!transfer) claim.end();
    }
  }

  /**
   * Empties one entry for good, and returns what the bin holds then. An entry no operation can finish, a delete whose
   * copy keeps failing or a restore whose place is taken, goes with the places its record names.
   */
  purge(entryId) {
    this.recover();
    const { entryDir, record, claim } = this.#take(entryId);
    try {
      if (PASSING.has(record.state) && !record.external) {
        for (const place of [record.detached, record.staging]) if (place) this.#discard(path.dirname(place));
      }
      this.#empty(entryDir);
    } finally {
      claim.end();
    }
    return this.list();
  }

  /** Empties the entries older than `TRASH_DAYS` days, each at the earliest a day after it was first seen expired. */
  expire() {
    this.recover();
    const now = Date.now();
    for (const { record } of this.#entries()) {
      if (PASSING.has(record.state) || this.#expiring(record, now) === null) continue;
      const claim = this.#claim(record.entryId);
      if (!claim) continue;
      try {
        // The entry as it is now that this pass holds it.
        const current = this.#load(record.entryId, true);
        if (!current || PASSING.has(current.record.state)) continue;
        const step = this.#expiring(current.record, now);
        if (step === 'empty') this.#empty(current.entryDir);
        else if (step) this.#write(current.entryDir, step);
      } finally {
        claim.end();
      }
    }
  }

  /**
   * What expiry does to the entry of `record` at `now`: `'empty'`, the record to write, or null when nothing. An entry
   * older than `TRASH_DAYS` days is marked when first seen so and emptied a day later; a mark the clock no longer
   * bears out goes.
   */
  #expiring(record, now) {
    if (!(now - Date.parse(record.deletedAt) > TRASH_DAYS * DAY)) {
      if (record.expiredSeenAt === undefined) return null;
      const { expiredSeenAt, ...kept } = record;
      return kept;
    }
    const seen = Date.parse(record.expiredSeenAt);
    if (!Number.isFinite(seen)) return { ...record, expiredSeenAt: new Date(now).toISOString() };
    return now - seen >= DAY ? 'empty' : null;
  }

  /**
   * Finishes or undoes what a stopped process left. It only renames, removes empty folders, removes copies proven
   * whole elsewhere and starts a pending copy; an entry whose claim another operation holds is left to it.
   */
  recover() {
    this.#sweepClaims();
    const named = new Set();
    let names = [];
    try {
      names = fs.readdirSync(this.root);
    } catch {}
    for (const name of names) {
      if (name.startsWith('.purging-')) this.#removeLater(path.join(this.root, name));
      if (name.startsWith('.')) continue;
      const entryDir = path.join(this.root, name);
      const { record } = this.#read(entryDir);
      if (!record || record.entryId !== name) continue;
      for (const place of [record.detached, record.staging]) if (place) named.add(path.dirname(place));
      if (!this.#unsettled({ state: 'trashed', ...record })) continue;
      let claim = null;
      let job = null;
      try {
        claim = this.#claim(name);
        // The record as it is now that recovery holds the entry: another operation may have finished it meanwhile.
        const current = claim && this.#read(entryDir).record;
        if (current?.entryId === name) job = this.#settle(entryDir, { state: 'trashed', ...current });
      } catch {
        // Left as it is for the next recovery: each step keeps a whole copy, so nothing is lost by waiting.
      } finally {
        if (job) keepUntil(claim, job);
        else claim?.end();
      }
    }
    let workspace;
    try {
      workspace = this.#workspaceRoot();
      names = fs.readdirSync(workspace);
    } catch {
      return;
    }
    for (const name of names) {
      const place = path.join(workspace, name);
      if (DISCARDED.test(name)) this.#removeLater(place);
      if (!PLACE.test(name) || named.has(place)) continue;
      const project = path.join(place, 'project');
      if (!exists(project)) removeEmpty(place);
      else if (readManifest(project) && Date.now() - fs.statSync(place).mtimeMs > ADOPT_AFTER) {
        let claim = null;
        try {
          // A place is adopted once: under its claim, and only while still no record names it.
          claim = this.#claim(name);
          if (claim && exists(project) && !this.#placesNamed().has(place)) this.#adopt(project);
        } catch {
        } finally {
          claim?.end();
        }
      }
    }
  }

  /** Whether recovery has anything to do for an entry: an operation that stopped, or a detach place left behind. */
  #unsettled(record) {
    if (PASSING.has(record.state)) return true;
    return !record.external && typeof record.detached === 'string' && exists(path.dirname(record.detached));
  }

  /** The detach and staging places the bin's records name now. */
  #placesNamed() {
    const named = new Set();
    let names = [];
    try {
      names = fs.readdirSync(this.root);
    } catch {}
    for (const name of names) {
      if (name.startsWith('.')) continue;
      const { record } = this.#read(path.join(this.root, name));
      for (const place of [record?.detached, record?.staging]) if (place) named.add(path.dirname(place));
    }
    return named;
  }

  // Claims.

  /**
   * Claims the entry or the place `name` for one operation of this process: returns `{ end }`, or null when another
   * operation, of this process or of another, still holds it after `wait` milliseconds. The claim lasts until `end()`,
   * or until the process ends, however it ends.
   */
  #claim(name, wait = 0) {
    const locks = path.join(this.root, LOCKS);
    const lock = path.join(locks, `${name}.lock`);
    const guard = path.join(locks, GUARD);
    const until = performance.now() + wait;
    for (;;) {
      let release = null;
      try {
        release = withFileLock(guard, () => takeFileLock(lock, { wait: 0 }));
      } catch (error) {
        if (error?.code !== 'FILE_BUSY') throw error;
        // This thread's own operation holds it: waiting would only hold up the thread that lets it go.
        if (error.here) return null;
      }
      if (release) {
        let ended = false;
        return {
          end: () => {
            if (ended) return;
            ended = true;
            try {
              // Under the guard, no operation has the file open but this one, which closes it before it goes.
              withFileLock(guard, () => {
                release();
                fs.rmSync(lock, { force: true });
              });
            } catch {
              release();
            }
          }
        };
      }
      if (performance.now() >= until) return null;
      pause(20);
    }
  }

  /** Removes the files of claims no operation holds: what a process that stopped while it held one left. */
  #sweepClaims() {
    let names = [];
    try {
      names = fs.readdirSync(path.join(this.root, LOCKS));
    } catch {
      return;
    }
    for (const name of names) {
      if (!name.endsWith('.lock')) continue;
      try {
        this.#claim(name.slice(0, -'.lock'.length))?.end();
      } catch {}
    }
  }

  /**
   * The entry named `entryId` (as `entry` gives it), claimed for one operation: `{ entryDir, record, claim }`. Refused
   * while another operation holds the entry. What a stopped operation left in it is finished or undone first.
   */
  #take(entryId) {
    this.entry(entryId);
    const claim = this.#claim(entryId, CLAIM_WAIT_MS);
    if (!claim) throw new Error('这一项还在移动，稍后再试');
    let job = null;
    try {
      let current = this.#load(entryId, true);
      if (current && PASSING.has(current.record.state)) {
        job = this.#settle(current.entryDir, current.record);
        if (job) throw new Error('这一项还在移动，稍后再试');
        current = this.#load(entryId, true);
      }
      if (!current) throw new Error('回收站里没有这一项');
      return { ...current, claim };
    } catch (error) {
      if (job) keepUntil(claim, job);
      else claim.end();
      throw error;
    }
  }

  // The steps of a delete and a restore.

  /**
   * T3 and T4 for an entry whose project is at its detach place. A copy across volumes that recovery starts (`putBack`
   * false) waits until the time its record gives after a copy that failed.
   */
  #transfer(entryDir, record, putBack) {
    try {
      renameHeld(record.detached, path.join(entryDir, 'project'));
    } catch (error) {
      if (error?.code === 'EXDEV') {
        if (!putBack && Date.parse(record.retryAt) > Date.now()) return { entry: record, transfer: null };
        return { entry: record, transfer: this.#copy(entryDir, record, putBack) };
      }
      if (putBack && this.#putBack(entryDir, record)) throw HELD.has(error?.code) ? inUse(error, '删除') : error;
      throw error;
    }
    try {
      return { entry: this.#commit(entryDir, record), transfer: null };
    } catch {
      // The project is in the bin and its record says it is on its way: the next recovery finishes the entry.
      return { entry: record, transfer: null };
    }
  }

  /**
   * T3 across volumes, in a worker; the entry is committed when its copy is whole. The caller holds the entry until the
   * job settles, so no other copy into it runs: what an earlier attempt left goes first.
   */
  #copy(entryDir, record, putBack) {
    this.#dropPartials(entryDir);
    const job = copyInWorker(record.detached, path.join(entryDir, 'project')).then(
      () => this.#commit(entryDir, record),
      error => {
        if (putBack && this.#putBack(entryDir, record)) {
          throw Object.assign(new Error(`项目没能复制到回收站，已放回原处：${error?.message || error}`), {
            code: 'PROJECT_DELETE_FAILED',
            cause: error
          });
        }
        this.#copyFailed(entryDir, record, error);
        throw error;
      }
    );
    job.catch(() => {});
    return job;
  }

  /**
   * A copy into the bin failed and the project stays at its detach place: the record holds the failures and the last
   * error, and recovery tries again after a minute, twice as long after every further failure, up to a day.
   */
  #copyFailed(entryDir, record, error) {
    const failures = (Number.isInteger(record.copyFailures) && record.copyFailures > 0 ? record.copyFailures : 0) + 1;
    const wait = Math.min(RETRY_AFTER * 2 ** Math.min(failures - 1, 30), RETRY_MAX);
    try {
      this.#write(entryDir, {
        ...record,
        copyFailures: failures,
        copyError: String(error?.message || error).slice(0, 500),
        retryAt: new Date(Date.now() + wait).toISOString()
      });
    } catch {
      // Without the record, recovery tries again at its next pass: the project is whole at its detach place.
    }
  }

  /** T4: the record says the project is in the bin; then the detach place goes, with the original if it was copied. */
  #commit(entryDir, record) {
    const done = this.#write(entryDir, withState(record, 'trashed'));
    this.#dropPartials(entryDir);
    try {
      this.#discard(path.dirname(record.detached));
    } catch {
      // The record still names the detach place: the next recovery removes the copy left there.
    }
    return done;
  }

  /** Removes what copies into `dir` that did not finish left: the caller holds the entry, so none of them runs now. */
  #dropPartials(dir) {
    let names = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) if (PARTIAL.test(name)) this.#removeLater(path.join(dir, name));
  }

  /** Puts a detached project back where it was and drops its entry; false when that place is taken or it cannot move. */
  #putBack(entryDir, record) {
    try {
      if (exists(record.path)) return false;
      renameHeld(record.detached, record.path);
    } catch {
      return false;
    }
    removeEmpty(path.dirname(record.detached));
    // The entry holds its record and at most a partial copy: the project is whole at its place again.
    fs.rmSync(entryDir, { recursive: true, force: true });
    return true;
  }

  /** U2 across volumes, in a worker; the project is published when its staged copy is whole. */
  #stage(entryDir, intent) {
    const job = copyInWorker(path.join(entryDir, 'project'), intent.staging).then(
      () => this.#publish(entryDir, intent),
      error => {
        try {
          // The partial copy goes first: while it is there, the record names it, and recovery removes it.
          this.#discard(path.dirname(intent.staging));
          this.#write(entryDir, withState(intent, 'trashed'));
        } catch {}
        throw error;
      }
    );
    job.catch(() => {});
    return job;
  }

  /** U3 and U4: the staged project takes its place in the workspace in one rename, then the entry is emptied. */
  #publish(entryDir, intent) {
    const staged = this.#write(entryDir, { ...intent, stagedIdentity: identity(intent.staging) });
    renameHeld(intent.staging, intent.restoreTo);
    removeEmpty(path.dirname(intent.staging));
    this.#empty(entryDir);
    return withState(staged, 'restored');
  }

  #restoreExternal(entryDir, record) {
    if (!fs.existsSync(path.join(record.path, 'wing.project.json'))) {
      throw new Error(`原来的文件夹已经不在了：${record.path}`);
    }
    this.#write(entryDir, withState(record, 'restoring'));
    this.#remember(record);
    this.#empty(entryDir);
    return withState(record, 'restored');
  }

  /**
   * Recovery of one entry, from its record and the folders it names, by an operation that holds the entry. Returns the
   * copy it started, which the caller holds the entry for until it settles, or null.
   */
  #settle(entryDir, record) {
    const project = path.join(entryDir, 'project');
    if (record.external) {
      if (record.state === 'moving') {
        this.#forget(record.id);
        this.#write(entryDir, withState(record, 'trashed'));
      } else if (record.state === 'restoring') {
        if (fs.existsSync(path.join(record.path, 'wing.project.json'))) {
          this.#remember(record);
          this.#empty(entryDir);
        } else this.#write(entryDir, withState(record, 'trashed'));
      }
    } else if (record.state === 'moving') {
      if (exists(project)) this.#commit(entryDir, record);
      else if (record.detached && exists(record.detached)) return this.#transfer(entryDir, record, false).transfer;
      else {
        if (record.detached) removeEmpty(path.dirname(record.detached));
        if (record.identity && identity(record.path) === record.identity) {
          // The delete never left the workspace: the entry holds nothing but its record.
          fs.rmSync(entryDir, { recursive: true, force: true });
        } else this.#write(entryDir, withState(record, 'lost'));
      }
    } else if (record.state === 'restoring') {
      if (record.stagedIdentity && identity(record.restoreTo) === record.stagedIdentity) {
        removeEmpty(path.dirname(record.staging));
        this.#empty(entryDir);
      } else if (record.staging && exists(record.staging)) {
        // Published when its place is free; while a project of the same name is there, it waits, listed as restoring.
        if (!exists(record.restoreTo)) this.#publish(entryDir, record);
      } else {
        // The restore never left the bin: a partial copy goes, and the entry is as it was.
        if (record.staging) this.#discard(path.dirname(record.staging));
        this.#write(entryDir, withState(record, exists(project) ? 'trashed' : 'lost'));
      }
    } else if (record.detached) {
      // T4 stopped before its detach place went: the place is empty, or holds the original of a copy now in the bin.
      const place = path.dirname(record.detached);
      if (exists(place) && (exists(project) || !exists(record.detached))) this.#discard(place);
    }
    return null;
  }

  /** Makes a detach or staging place that no record names, and that holds a project, an entry of the bin. */
  #adopt(project) {
    const manifest = readManifest(project);
    const place = path.dirname(project);
    const safe = typeof manifest.id === 'string' && path.basename(manifest.id) === manifest.id;
    const id = safe && !manifest.id.startsWith('.') ? manifest.id : path.basename(place);
    const { entryId, entryDir, deletedAt, claim } = this.#newEntry(id);
    let job = null;
    try {
      const record = {
        schema: 2,
        entryId,
        id,
        title: manifest.title || id,
        deletedAt,
        external: false,
        path: path.join(path.dirname(place), id),
        state: 'moving',
        detached: project,
        identity: identity(project),
        recovered: true
      };
      this.#write(entryDir, record);
      job = this.#settle(entryDir, record);
    } finally {
      if (job) keepUntil(claim, job);
      else claim.end();
    }
  }

  // Entries and records.

  /**
   * Makes the folder of a new entry, claimed for the operation that makes it: `{ entryId, entryDir, deletedAt, claim }`.
   * The claim comes first, so that no other operation takes the folder for one that lost its record; an exclusive
   * `mkdir` then settles the name.
   */
  #newEntry(id) {
    fs.mkdirSync(this.root, { recursive: true });
    for (let attempt = 0; ; attempt++) {
      const at = new Date(Date.now() + attempt);
      const entryId = `${at.toISOString().replace(/[:.]/g, '-')}--${id}`;
      const entryDir = path.join(this.root, entryId);
      const claim = this.#claim(entryId);
      try {
        if (claim) {
          fs.mkdirSync(entryDir);
          return { entryId, entryDir, deletedAt: at.toISOString(), claim };
        }
      } catch (error) {
        claim.end();
        if (error?.code !== 'EEXIST') throw error;
      }
      if (attempt >= 1000) throw new Error('回收站里没有空出的位置，稍后再试');
    }
  }

  /** The record of an entry: `{ record }`, `null` when there is none or it could not be parsed, or `{ error }`. */
  #read(entryDir) {
    try {
      return { record: readJsonChecked(path.join(entryDir, RECORD), { fallback: null, validate: isRecord }).value };
    } catch (error) {
      return { error };
    }
  }

  #write(entryDir, record) {
    writeJsonDurable(path.join(entryDir, RECORD), record);
    return record;
  }

  #entries() {
    let names = [];
    try {
      names = fs.readdirSync(this.root);
    } catch {
      return [];
    }
    return names.filter(name => !name.startsWith('.')).flatMap(name => this.#load(name) ?? []);
  }

  /**
   * The entry in folder `name`. Without a readable record, one that holds a project is listed again: its id and time
   * come from the folder's name and its title from the project, and its record is written. A folder that holds neither
   * a project nor anything but the remains of a record is removed; anything else is left as it is. Both are done only
   * by an operation that holds the entry (`claimed`, or a claim taken here): one another operation holds is not listed.
   */
  #load(name, claimed = false) {
    const entryDir = path.join(this.root, name);
    if (!fs.lstatSync(entryDir, { throwIfNoEntry: false })?.isDirectory()) return null;
    const { record, error } = this.#read(entryDir);
    if (error) return null;
    if (record) return record.entryId === name ? { entryDir, record: { state: 'trashed', ...record } } : null;
    if (!claimed) {
      const claim = this.#claim(name);
      if (!claim) return null;
      try {
        return this.#load(name, true);
      } finally {
        claim.end();
      }
    }
    const manifest = readManifest(path.join(entryDir, 'project'));
    if (!manifest) {
      const names = fs.readdirSync(entryDir);
      if (names.every(file => file.startsWith(RECORD) || file.startsWith(`.${RECORD}.`))) {
        fs.rmSync(entryDir, { recursive: true, force: true });
      }
      return null;
    }
    const match = ENTRY_NAME.exec(name);
    const id = match?.[6] || (typeof manifest.id === 'string' && manifest.id) || name;
    const adopted = {
      schema: 2,
      entryId: name,
      id,
      title: manifest.title || id,
      deletedAt: match
        ? `${match[1]}T${match[2]}:${match[3]}:${match[4]}.${match[5]}Z`
        : new Date(fs.statSync(entryDir).mtimeMs).toISOString(),
      external: false,
      path: path.join(this.#workspaceRoot(), id),
      state: 'trashed',
      recovered: true
    };
    try {
      this.#write(entryDir, adopted);
    } catch {}
    return { entryDir, record: adopted };
  }

  /** Empties an entry: it leaves the list in one rename, then its folder is removed. */
  #empty(entryDir) {
    const purging = path.join(this.root, `.purging-${path.basename(entryDir)}`);
    renameHeld(entryDir, purging);
    if (exists(path.join(purging, 'project'))) this.#removeLater(purging);
    else fs.rmSync(purging, { recursive: true, force: true });
  }

  /** Takes a detach or staging place out of every listing in one rename, then removes it off the server's thread. */
  #discard(place) {
    if (!exists(place)) return;
    if (fs.readdirSync(place).length === 0) {
      removeEmpty(place);
      return;
    }
    const gone = path.join(path.dirname(place), `.wing-discard-${hex()}`);
    renameHeld(place, gone);
    this.#removeLater(gone);
  }

  #removeLater(dir) {
    if (this.#removing.has(dir)) return;
    this.#removing.add(dir);
    fs.promises
      .rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
      .catch(() => {})
      .finally(() => this.#removing.delete(dir));
  }

  #forget(id) {
    this.#updateConfig(cfg => {
      cfg.externalProjects = cfg.externalProjects.filter(project => project.id !== id);
    });
  }

  #remember(record) {
    this.#updateConfig(cfg => {
      cfg.externalProjects = [
        ...cfg.externalProjects.filter(project => project.id !== record.id),
        { id: record.id, path: record.path, addedAt: new Date().toISOString() }
      ];
    });
  }
}
