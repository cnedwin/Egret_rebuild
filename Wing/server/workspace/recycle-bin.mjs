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
 *   bin or, when the bin is on another volume, copied there in a worker thread under a `.partial` name, compared file
 *   by file, flushed and renamed (T3). The record then says `trashed`, and the detach place is removed (T4).
 * - Restore. The record says `restoring`, with a staging place beside the destination (U1). The project is renamed or
 *   copied there (U2), renamed to its place in the workspace (U3), and the entry is emptied (U4).
 *
 * `recover()` finishes or undoes what a stopped process left, from the records and the folders alone. It runs when the
 * server starts and before every operation of the bin, and may run twice or in two processes at once; an entry another
 * live process works on is left to it. Listing deletes nothing. `expire()` empties an entry older than `TRASH_DAYS`
 * days at the earliest a day after it first saw it expired, so a clock that is wrong for less than a day destroys
 * nothing.
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { readJsonChecked, writeJsonDurable } from '../durable-file.mjs';

/** How long a deleted project waits in the recycle bin before it is emptied. */
export const TRASH_DAYS = 30;

const DAY = 24 * 60 * 60 * 1000;
const RECORD = 'trash.json';
/** An entry's folder: the time of the delete and the project's id. */
const ENTRY_NAME = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z--(.+)$/;
/** The detach and staging places in a workspace, and the ones being removed. */
const PLACE = /^\.wing-(?:trash|restore)-[0-9a-f]{8}$/;
const DISCARDED = /^\.wing-discard-[0-9a-f]{8}$/;
/** States an entry is in only while a process works on it. */
const PASSING = new Set(['moving', 'restoring']);
/** Fields of one operation in progress, dropped when it ends. */
const TRANSIENT = ['owner', 'staging', 'restoreTo', 'stagedIdentity'];
/** A detach place no record names is adopted only when it is older than this, never while another process fills it. */
const ADOPT_AFTER = 60 * 1000;
const HELD = new Set(['EPERM', 'EBUSY', 'EACCES']);

const isRecord = value => !!value && typeof value === 'object' && !Array.isArray(value);
const hex = () => randomBytes(4).toString('hex');
const exists = file => fs.lstatSync(file, { throwIfNoEntry: false }) !== undefined;

/** A folder's device and inode: the same after a rename on its volume, never the same after a copy. */
function identity(dir) {
  const stat = fs.statSync(dir, { bigint: true, throwIfNoEntry: false });
  return stat ? `${stat.dev}:${stat.ino}` : null;
}

/** Whether another running process works on the operation `record` describes. */
function ownedElsewhere(record) {
  const pid = record.owner?.pid;
  if (!Number.isInteger(pid) || pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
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
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
    }
  }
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
  /** Copies this process runs in a worker, by entry. */
  #transfers = new Map();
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
    const { entryId, entryDir, deletedAt } = this.#newEntry(id);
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
      identity: identity(dir),
      owner: { pid: process.pid }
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
    return this.#transfer(entryDir, record, true);
  }

  /** Takes a project opened from elsewhere on disk off the list; its folder stays where it is. */
  trashExternal({ id, title, dir }) {
    this.recover();
    const { entryId, entryDir, deletedAt } = this.#newEntry(id);
    const record = {
      schema: 2,
      entryId,
      id,
      title,
      deletedAt,
      external: true,
      path: dir,
      state: 'moving',
      owner: { pid: process.pid }
    };
    try {
      this.#write(entryDir, record);
      this.#forget(id);
    } catch (error) {
      fs.rmSync(entryDir, { recursive: true, force: true });
      throw error;
    }
    return { entry: this.#write(entryDir, withState(record, 'trashed')), transfer: null };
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
    const { entryDir, record } = this.entry(entryId);
    this.#idle(record);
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
    const intent = {
      ...record,
      state: 'restoring',
      staging: path.join(place, 'project'),
      restoreTo,
      owner: { pid: process.pid }
    };
    this.#write(entryDir, intent);
    try {
      fs.mkdirSync(place);
      renameHeld(path.join(entryDir, 'project'), intent.staging);
    } catch (error) {
      if (error?.code === 'EXDEV') return { entry: intent, transfer: this.#stage(entryDir, intent) };
      removeEmpty(place);
      this.#write(entryDir, withState(record, 'trashed'));
      throw HELD.has(error?.code) ? inUse(error, '恢复') : error;
    }
    return { entry: this.#publish(entryDir, intent), transfer: null };
  }

  /** Empties one entry for good, and returns what the bin holds then. */
  purge(entryId) {
    this.recover();
    const { entryDir, record } = this.entry(entryId);
    this.#idle(record);
    if (PASSING.has(record.state)) throw new Error('这一项还在移动，稍后再试');
    this.#empty(entryDir);
    return this.list();
  }

  /** Empties the entries older than `TRASH_DAYS` days, each at the earliest a day after it was first seen expired. */
  expire() {
    this.recover();
    const now = Date.now();
    for (const { entryDir, record } of this.#entries()) {
      if (PASSING.has(record.state) || this.#transfers.has(record.entryId)) continue;
      if (!(now - Date.parse(record.deletedAt) > TRASH_DAYS * DAY)) {
        if (record.expiredSeenAt !== undefined) {
          const { expiredSeenAt, ...kept } = record;
          this.#write(entryDir, kept);
        }
        continue;
      }
      const seen = Date.parse(record.expiredSeenAt);
      if (!Number.isFinite(seen)) this.#write(entryDir, { ...record, expiredSeenAt: new Date(now).toISOString() });
      else if (now - seen >= DAY) this.#empty(entryDir);
    }
  }

  /**
   * Finishes or undoes what a stopped process left. It only renames, removes empty folders, removes copies proven
   * whole elsewhere and starts a pending copy; an entry another live process works on is left to it.
   */
  recover() {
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
      if (this.#transfers.has(name) || ownedElsewhere(record)) continue;
      try {
        this.#settle(entryDir, { state: 'trashed', ...record });
      } catch {
        // Left as it is for the next recovery: each step keeps a whole copy, so nothing is lost by waiting.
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
        try {
          this.#adopt(project);
        } catch {}
      }
    }
  }

  // The steps of a delete and a restore.

  /** T3 and T4 for an entry whose project is at its detach place. */
  #transfer(entryDir, record, putBack) {
    try {
      renameHeld(record.detached, path.join(entryDir, 'project'));
    } catch (error) {
      if (error?.code === 'EXDEV') return { entry: record, transfer: this.#copy(entryDir, record, putBack) };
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

  /** T3 across volumes, in a worker; the entry is committed when its copy is whole. */
  #copy(entryDir, record, putBack) {
    const target = path.join(entryDir, 'project');
    const job = copyInWorker(record.detached, target)
      .then(
        () => this.#commit(entryDir, record),
        error => {
          if (exists(target)) return this.#commit(entryDir, record);
          if (putBack && this.#putBack(entryDir, record)) {
            throw Object.assign(new Error(`项目没能复制到回收站，已放回原处：${error?.message || error}`), {
              code: 'PROJECT_DELETE_FAILED',
              cause: error
            });
          }
          throw error;
        }
      )
      .finally(() => this.#transfers.delete(record.entryId));
    job.catch(() => {});
    this.#transfers.set(record.entryId, job);
    return job;
  }

  /** T4: the record says the project is in the bin; then the detach place goes, with the original if it was copied. */
  #commit(entryDir, record) {
    const done = this.#write(entryDir, withState(record, 'trashed'));
    try {
      this.#discard(path.dirname(record.detached));
    } catch {
      // The record still names the detach place: the next recovery removes the copy left there.
    }
    return done;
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
    const job = copyInWorker(path.join(entryDir, 'project'), intent.staging)
      .then(
        () => this.#publish(entryDir, intent),
        error => {
          if (exists(intent.staging)) return this.#publish(entryDir, intent);
          try {
            // The partial copy goes first: while it is there, the record names it, and recovery removes it.
            this.#discard(path.dirname(intent.staging));
            this.#write(entryDir, withState(intent, 'trashed'));
          } catch {}
          throw error;
        }
      )
      .finally(() => this.#transfers.delete(intent.entryId));
    job.catch(() => {});
    this.#transfers.set(intent.entryId, job);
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
    this.#write(entryDir, { ...record, state: 'restoring', owner: { pid: process.pid } });
    this.#remember(record);
    this.#empty(entryDir);
    return withState(record, 'restored');
  }

  /** Recovery of one entry, from its record and the folders it names. */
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
      else if (record.detached && exists(record.detached)) this.#transfer(entryDir, record, false);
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
  }

  /** Makes a detach or staging place that no record names, and that holds a project, an entry of the bin. */
  #adopt(project) {
    const manifest = readManifest(project);
    const place = path.dirname(project);
    const safe = typeof manifest.id === 'string' && path.basename(manifest.id) === manifest.id;
    const id = safe && !manifest.id.startsWith('.') ? manifest.id : path.basename(place);
    const { entryId, entryDir, deletedAt } = this.#newEntry(id);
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
      owner: { pid: process.pid },
      recovered: true
    };
    this.#write(entryDir, record);
    this.#settle(entryDir, record);
  }

  // Entries and records.

  /** Makes the folder of a new entry; an exclusive `mkdir` settles its name. */
  #newEntry(id) {
    fs.mkdirSync(this.root, { recursive: true });
    for (let attempt = 0; ; attempt++) {
      const at = new Date(Date.now() + attempt);
      const entryId = `${at.toISOString().replace(/[:.]/g, '-')}--${id}`;
      const entryDir = path.join(this.root, entryId);
      try {
        fs.mkdirSync(entryDir);
        return { entryId, entryDir, deletedAt: at.toISOString() };
      } catch (error) {
        if (error?.code !== 'EEXIST' || attempt >= 1000) throw error;
      }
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
   * a project nor anything but the remains of a record is removed; anything else is left as it is.
   */
  #load(name) {
    const entryDir = path.join(this.root, name);
    if (!fs.lstatSync(entryDir, { throwIfNoEntry: false })?.isDirectory()) return null;
    const { record, error } = this.#read(entryDir);
    if (error) return null;
    if (record) return record.entryId === name ? { entryDir, record: { state: 'trashed', ...record } } : null;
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

  /** Refuses while a process moves the entry. */
  #idle(record) {
    if (this.#transfers.has(record.entryId) || (PASSING.has(record.state) && ownedElsewhere(record))) {
      throw new Error('这一项还在移动，稍后再试');
    }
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
    if (!exists(path.join(place, 'project')) && !exists(path.join(place, 'project.partial'))) {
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
