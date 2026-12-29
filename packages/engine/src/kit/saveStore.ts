// SPDX-License-Identifier: Apache-2.0
// A game's save: settings, progress, unlocked tiers, best marks. It is plain
// data kept under one key, with a version number and the steps that bring an
// older save up to date, so a save from last month's build still loads. A save
// that cannot be read or written never stops the game: the store reports it
// and goes on with the data it has. The storage is given, so the same store
// works over browser storage, a file, or a test's map.
import { EgretError } from '@egret/runtime';

/** Where a save is kept: strings by key. Browser storage is one; `createMemorySaveStorage` is another. */
export interface SaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** A save to keep: its key and version, its defaults and migrations, its check and its storage. */
export interface SaveStoreOptions<T> {
  /** The key the save is kept under. */
  readonly key: string;
  /** The version this build writes; a whole number from 1. */
  readonly version: number;
  /** The data of a new game; also what a missing or unreadable save becomes. */
  readonly defaults: () => T;
  /**
   * Steps from an older version: `migrations[n]` turns data of version n into version n + 1. A save older than
   * the oldest step, or newer than this build, starts again from the defaults. Its original text must be kept
   * under `<key>.unread` before a replacement can be saved.
   */
  readonly migrations?: Readonly<Record<number, (data: unknown) => unknown>>;
  /** Checks loaded data; a save that fails it starts from the defaults. Defaults to accepting any object. */
  readonly validate?: (data: unknown) => data is T;
  readonly storage: SaveStorage;
  /** Told of every load or write that did not go as planned. */
  readonly onProblem?: (problem: SaveProblem) => void;
  /**
   * Protects what the storage already holds. The save this store loaded is kept once under `<key>.bak`, before the
   * first write of the session, and is loaded when the save cannot be read. The key is read again before each
   * write: a save that another page stored meanwhile, or a save of a newer version, is not written over. Data that
   * JSON would store as something other than itself is refused. Needs only `getItem` and `setItem`. Since 7.3.0.
   * Default false.
   */
  readonly guard?: boolean;
  /**
   * With `guard`: called when another page stored a save since this store last read the key. Returns the data to
   * keep, from theirs and mine, and it must pass `validate`. Without it such a write is refused and reported as
   * `write-failed` with the cause `SAVE_STORE_CONFLICT`. Since 7.3.0.
   */
  readonly merge?: (theirs: T, mine: T) => T;
}

/** What went wrong with a save: unreadable, invalid, too new or too old, or a migration or write that failed. */
export type SaveProblemKind = 'unreadable' | 'invalid' | 'too-new' | 'too-old' | 'migration-failed' | 'write-failed';
/** A problem with a save: what kind, which key, and its cause. */
export interface SaveProblem {
  readonly kind: SaveProblemKind;
  readonly key: string;
  readonly cause?: unknown;
}

/** A saved value: read it, change it and save it, reset or remove it, export or import it. */
export interface SaveStore<T> {
  /** The data now: loaded, migrated, or the defaults. */
  readonly data: T;
  /** The version the loaded save had before migration, or undefined for a new game. */
  readonly loadedVersion: number | undefined;
  /**
   * Replaces the data and writes it. Returns false when the storage refused, as when it is full, or when the new
   * data fails `validate`: then it is reported as `invalid` and the data stays as it was. Without an argument it
   * writes the data as it is; either way the text is read back first as the next launch would read it, and data
   * that JSON stores as something the check refuses (`NaN`, a `Set`) is reported as `invalid` and not written.
   */
  save(data?: T): boolean;
  /**
   * Changes the data with `change`, which may edit it in place or return new data, then writes it. What it returns,
   * other than `undefined`, replaces the data only if it passes `validate`, so `data => (data.coins = 5)`, which
   * returns 5, is reported as `invalid` and keeps the save; write such a change as a block, `data => { data.coins = 5; }`.
   * Data edited in place that no longer passes `validate` is reported and not written.
   *
   * `change` is given a copy of the data, and the copy becomes the data only once it passes: a refused change, or one
   * that throws, leaves `data` exactly as it was. So `save.data` is a new object after an update; read it again rather
   * than keeping the old one.
   */
  update(change: (data: T) => T | void): boolean;
  /** Back to the defaults, written. */
  reset(): boolean;
  /** Takes the save out of the storage. The data stays as it was in memory. */
  remove(): void;
  /** The save as a string, for an export button. */
  export(): string;
  /** Loads an exported string, migrating it like a stored save. Returns false and changes nothing when it cannot. */
  import(text: string): boolean;
}

interface Envelope {
  readonly version: number;
  readonly savedAt: string;
  readonly data: unknown;
}

const isObject = (value: unknown): boolean => typeof value === 'object' && value !== null;

/** Opens the save under `options.key`, migrating an older one. */
/** Where `value` and its stored form (`stored`, as JSON parsed it) differ, worded for a person; undefined when they do not. */
function firstLoss(value: unknown, stored: unknown, path = '', depth = 0): string | undefined {
  const where = path === '' ? 'the data' : path;
  if (depth > 64) return where + ' is nested deeper than 64 levels';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return where + ': ' + String(value) + ' is stored as null';
    return stored === value ? undefined : where + ' is not stored as it is';
  }
  if (value === null || typeof value === 'string' || typeof value === 'boolean')
    return stored === value ? undefined : where + ' is not stored as it is';
  if (typeof value === 'bigint') return where + ': a bigint cannot be stored';
  if (Array.isArray(value)) {
    if (!Array.isArray(stored) || stored.length !== value.length) return where + ' is stored as another list';
    for (let at = 0; at < value.length; at++) {
      const item: unknown = at in value ? value[at] : undefined;
      if (item === undefined || typeof item === 'function' || typeof item === 'symbol')
        return where + '[' + at + ']: ' + (at in value ? typeof item : 'a hole') + ' is stored as null';
      const loss = firstLoss(item, stored[at], where + '[' + at + ']', depth + 1);
      if (loss !== undefined) return loss;
    }
    return undefined;
  }
  if (typeof value === 'object') {
    const proto: unknown = Object.getPrototypeOf(value);
    if ((proto !== Object.prototype && proto !== null) || typeof (value as { toJSON?: unknown }).toJSON === 'function')
      return (
        where + ': ' + (Object.prototype.toString.call(value).slice(8, -1) || 'an object') + ' is stored as plain data'
      );
    if (!isObject(stored) || Array.isArray(stored)) return where + ' is stored as something other than a table';
    const table = value as Record<string, unknown>;
    const parsed = stored as Record<string, unknown>;
    for (const name of Object.keys(table)) {
      const item = table[name];
      if (item === undefined || typeof item === 'function' || typeof item === 'symbol') continue;
      if (!Object.prototype.hasOwnProperty.call(parsed, name)) return where + '.' + name + ' is not stored';
      const loss = firstLoss(item, parsed[name], where === 'the data' ? name : where + '.' + name, depth + 1);
      if (loss !== undefined) return loss;
    }
    return undefined;
  }
  return where + ': ' + typeof value + ' cannot be stored';
}

/** A deep copy: by `structuredClone` where the platform has it, else through JSON, as the save is stored. */
function copyOf<V>(value: V): V {
  const clone = (globalThis as { structuredClone?: <W>(value: W) => W }).structuredClone;
  return typeof clone === 'function' ? clone(value) : (JSON.parse(JSON.stringify(value)) as V);
}

export function createSaveStore<T>(options: SaveStoreOptions<T>): SaveStore<T> {
  if (!isObject(options)) throw new EgretError('SAVE_STORE_OPTIONS_INVALID');
  const { key, version, defaults, storage } = options;
  if (typeof key !== 'string' || key.length === 0 || key.length > 200)
    throw new EgretError('SAVE_STORE_OPTIONS_INVALID');
  if (!Number.isSafeInteger(version) || version < 1) throw new EgretError('SAVE_STORE_OPTIONS_INVALID');
  if (typeof defaults !== 'function') throw new EgretError('SAVE_STORE_OPTIONS_INVALID');
  if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function')
    throw new EgretError('SAVE_STORE_OPTIONS_INVALID');
  if (options.guard !== undefined && typeof options.guard !== 'boolean')
    throw new EgretError('SAVE_STORE_OPTIONS_INVALID');
  if (options.merge !== undefined && typeof options.merge !== 'function')
    throw new EgretError('SAVE_STORE_OPTIONS_INVALID');
  const guard = options.guard === true;
  const merge = options.merge;
  const migrations = options.migrations ?? {};
  const validate = options.validate ?? ((data: unknown): data is T => isObject(data));
  const report = (kind: SaveProblemKind, cause?: unknown): void => {
    try {
      options.onProblem?.({
        kind,
        key,
        ...(cause === undefined ? {} : { cause })
      });
    } catch {
      /* A failing listener must not break loading. */
    }
  };
  const keepAside = (original: string): void => {
    const aside = key + '.unread';
    if (storage.getItem(aside) !== original) storage.setItem(aside, original);
  };

  // Reads text into data of this version, or explains why not.
  const read = (text: string): { data: T; from: number } | { problem: SaveProblemKind; cause?: unknown } => {
    let envelope: Envelope;
    try {
      envelope = JSON.parse(text) as Envelope;
    } catch (cause) {
      return { problem: 'unreadable', cause };
    }
    if (!isObject(envelope) || !Number.isSafeInteger(envelope.version) || envelope.version < 1)
      return { problem: 'unreadable' };
    if (envelope.version > version) return { problem: 'too-new' };
    let data = envelope.data;
    for (let at = envelope.version; at < version; at++) {
      const step = migrations[at];
      if (typeof step !== 'function') return { problem: 'too-old' };
      try {
        data = step(data);
      } catch (cause) {
        return { problem: 'migration-failed', cause };
      }
    }
    if (!validate(data)) return { problem: 'invalid' };
    return { data: data as T, from: envelope.version };
  };

  let data: T = defaults();
  let loadedVersion: number | undefined;
  let text: string | null = null;
  // With `guard`: the text under `key` as this store last loaded or wrote it, or found unreadable or newer (a save of
  // another page that it refused to write over is not taken as seen); the text it loaded and has not yet backed up;
  // and whether the key holds a save of a newer version.
  let known: string | null = null;
  let good: string | null = null;
  let newer = false;
  // Until a successful write or explicit removal, recovery owns only the original text. A failed
  // getItem leaves known null, so a later write is safe only if the slot proves to be empty.
  let recovering = false;
  let writeMigration = true;
  try {
    text = storage.getItem(key);
  } catch (cause) {
    recovering = true;
    report('unreadable', cause);
  }
  known = text;
  if (text !== null) {
    const result = read(text);
    if ('data' in result) {
      data = result.data;
      loadedVersion = result.from;
      if (guard) good = text;
    } else {
      report(result.problem, result.cause);
      recovering = true;
      try {
        keepAside(text);
      } catch (cause) {
        // A full origin might allow a shorter replacement. Do not write a migrated backup
        // over the only copy of the primary save, or retry the failed copy during this open.
        writeMigration = false;
        report('write-failed', cause);
      }
      if (guard && result.problem === 'too-new') newer = true;
      else if (guard) {
        // The save of the session before is older by construction, but it reads.
        let backup: string | null = null;
        try {
          backup = storage.getItem(key + '.bak');
        } catch {
          /* No backup to load. */
        }
        const earlier = backup === null ? undefined : read(backup);
        if (earlier !== undefined && 'data' in earlier) {
          data = earlier.data;
          loadedVersion = earlier.from;
        }
      }
    }
  }

  // New data that fails the check is not kept or written: the save on disk stays the last good one.
  const refuse = (value: unknown): false => {
    report(
      'invalid',
      new TypeError(
        'The new save data fails validate' +
          (isObject(value) ? '' : ': it is ' + (value === null ? 'null' : typeof value) + ', not an object') +
          '. A change that edits in place returns nothing; write it as a block.'
      )
    );
    return false;
  };
  // The one place a save is stored. The text is built as it always was, and the function the next launch runs on it
  // runs now: a text this store writes under `key` is a text this store reads back without a problem. Nothing is
  // stored, and `data` is not replaced, when it would not be. A merged write alone may replace the
  // other page's text. Retain our own contribution separately for retries if the write fails.
  const commit = (next: T, replace: boolean, merged?: { text: string; mine: T }): boolean => {
    let text: string;
    try {
      text = JSON.stringify({
        version,
        savedAt: new Date().toISOString(),
        data: next
      } satisfies Envelope);
    } catch (cause) {
      report('write-failed', cause);
      return false;
    }
    if (!('data' in read(text))) {
      let loss: string | undefined;
      try {
        loss = firstLoss(next, (JSON.parse(text) as { data?: unknown }).data);
      } catch {
        /* The cause is worded without it. */
      }
      report(
        'invalid',
        new TypeError(
          loss === undefined
            ? 'The save data fails validate once it is stored, as the next launch would read it.'
            : 'The save data does not survive being stored, and the next launch would not read it: ' + loss + '.'
        )
      );
      return false;
    }
    if (guard) {
      let loss: string | undefined;
      try {
        loss = firstLoss(next, (JSON.parse(text) as { data?: unknown }).data);
      } catch {
        loss = 'the data cannot be compared with its stored form';
      }
      if (loss !== undefined) {
        report('invalid', new TypeError('The save data is not stored as it is: ' + loss + '.'));
        return false;
      }
    }
    if (guard || recovering) {
      let current: string | null;
      try {
        current = storage.getItem(key);
      } catch (cause) {
        report('write-failed', cause);
        return false;
      }
      if (recovering && current !== known) {
        report('write-failed', new EgretError('SAVE_STORE_CONFLICT'));
        return false;
      }
      if (newer) return false;
      if (current !== null && current !== (merged?.text ?? known)) {
        // Another page stored a save since this store last saw the key. It is never written over unseen. A write
        // refused here leaves `known` as it was, so every later write is refused too until the store is made again,
        // or merges again: only a merged save that is stored counts as having seen the other one.
        const theirs = read(current);
        if ('data' in theirs) {
          if (merge === undefined || merged !== undefined) {
            report('write-failed', new EgretError('SAVE_STORE_CONFLICT'));
            return false;
          }
          let combined: T;
          try {
            combined = merge(theirs.data, copyOf(next));
          } catch (cause) {
            report('write-failed', cause);
            return false;
          }
          if (!validate(combined)) return refuse(combined);
          return commit(combined, true, { text: current, mine: next });
        }
        if (theirs.problem === 'too-new') {
          newer = true;
          known = current;
          report('too-new');
          return false;
        }
        recovering = true;
        known = current;
      }
    }
    try {
      if (good !== null) {
        const backup = key + '.bak';
        try {
          storage.setItem(backup, good);
        } catch (cause) {
          // Another store may already have kept this exact generation.
          if (storage.getItem(backup) !== good) throw cause;
        }
        good = null;
      }
      if (recovering && known !== null) {
        // The copy may have failed at quota, or disappeared since opening. Keep checking on
        // retries, even after the copy succeeds, until the primary write also succeeds.
        keepAside(known);
        if (storage.getItem(key) !== known) {
          report('write-failed', new EgretError('SAVE_STORE_CONFLICT'));
          return false;
        }
      }
      if (replace) data = next;
      storage.setItem(key, text);
      recovering = false;
      known = text;
      return true;
    } catch (cause) {
      // Retrying save() must not merge the other page's reward into an already merged copy.
      if (replace) data = merged ? merged.mine : next;
      report('write-failed', cause);
      return false;
    }
  };
  // A migrated save is written back at once in its new form.
  if (writeMigration && loadedVersion !== undefined && loadedVersion < version) commit(data, false);

  const store: SaveStore<T> = {
    get data() {
      return data;
    },
    get loadedVersion() {
      return loadedVersion;
    },
    save(next?: T): boolean {
      if (next !== undefined && !validate(next)) return refuse(next);
      return commit(next === undefined ? data : next, next !== undefined);
    },
    update(change: (current: T) => T | void): boolean {
      if (typeof change !== 'function') throw new EgretError('SAVE_STORE_OPTIONS_INVALID');
      // A copy, so that a change refused, or one that throws halfway, does not reach the data.
      const draft = copyOf(data);
      const result = change(draft);
      const next = result === undefined ? draft : result;
      if (!validate(next)) return refuse(next);
      return commit(next, true);
    },
    reset(): boolean {
      data = defaults();
      return commit(data, false);
    },
    remove(): void {
      try {
        storage.removeItem(key);
        // The key holds nothing now, so no save of a newer version either: the next write is a first one.
        known = null;
        recovering = false;
        good = null;
        newer = false;
        if (guard) storage.removeItem(key + '.bak');
      } catch (cause) {
        report('write-failed', cause);
      }
    },
    export(): string {
      return JSON.stringify({
        version,
        savedAt: new Date().toISOString(),
        data
      });
    },
    import(imported: string): boolean {
      if (typeof imported !== 'string') return false;
      const result = read(imported);
      if (!('data' in result)) {
        report(result.problem, result.cause);
        return false;
      }
      return commit(result.data, true);
    }
  };
  return store;
}

/** Storage kept in memory: for tests, for a page without browser storage, or for a game played once. */
export function createMemorySaveStorage(initial: Readonly<Record<string, string>> = {}): SaveStorage & {
  readonly entries: ReadonlyMap<string, string>;
} {
  const entries = new Map(Object.entries(initial));
  return {
    entries,
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, String(value)),
    removeItem: key => void entries.delete(key)
  };
}
