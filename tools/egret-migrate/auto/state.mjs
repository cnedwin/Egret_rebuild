// SPDX-License-Identifier: Apache-2.0
/**
 * What a migration has done so far, kept in its folder so that it can go on after anything: `run.json` is how it stands
 * and `events.jsonl` what happened, a line each. The page that shows the migration reads both.
 */
import fs from 'node:fs';
import path from 'node:path';
import { refuse } from '../inspect.mjs';

const SCHEMA = 1,
  /** How many events a page gets when it opens. All of them stay in the file. */
  RECENT = 400;

/** Writes a file so that a reader, or a process that ends in the middle, finds the old text or the new one. */
export function writeWhole(file, text) {
  const beside = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(beside, text);
  for (let turn = 0; ; turn++)
    try {
      return fs.renameSync(beside, file);
    } catch (error) {
      // On Windows a reader holds the file for a moment.
      if (turn === 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/** Opens the state of the migration in `folder`, or begins one with `first`. */
export function openState(folder, first) {
  const file = path.join(folder, 'run.json'),
    log = path.join(folder, 'events.jsonl'),
    lock = path.join(folder, 'running.json'),
    listeners = new Set();
  fs.mkdirSync(folder, { recursive: true });
  const holder = fs.existsSync(lock) && Number(JSON.parse(fs.readFileSync(lock, 'utf8')).pid);
  if (holder && holder !== process.pid && isAlive(holder))
    refuse('AUTO_RUNNING', `This migration is running already, as process ${holder}. Its folder is ${folder}.`);
  writeWhole(lock, JSON.stringify({ pid: process.pid }));

  let run;
  if (fs.existsSync(file)) {
    run = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (run.schemaVersion !== SCHEMA)
      refuse('AUTO_STATE', `${file} was written by another version of Egret Migrate. Begin in a new folder.`);
  } else run = { schemaVersion: SCHEMA, began: new Date().toISOString(), ...first };

  const recent = fs.existsSync(log)
    ? fs
        .readFileSync(log, 'utf8')
        .split('\n')
        .slice(-RECENT - 1)
        .flatMap(line => {
          try {
            return [JSON.parse(line)];
          } catch {
            // The last line of a process that ended while it wrote.
            return [];
          }
        })
    : [];
  const now = new Map();
  let number = recent.at(-1)?.n ?? 0,
    late;
  const tell = message => {
      for (const listener of listeners) listener(message);
    },
    save = () => {
      clearTimeout(late);
      late = undefined;
      writeWhole(file, `${JSON.stringify(run, null, 1)}\n`);
      tell({ run });
    };

  return {
    ...{ folder, run },
    recent: () => recent,
    /** Changes the state. Many changes in one moment are written once. */
    change(edit) {
      const result = edit(run);
      late ??= setTimeout(save, 60);
      return result;
    },
    save,
    /** Notes that something happened: `code` with what belongs to it. The words are in `words.mjs`. */
    note(code, detail = {}) {
      const event = { n: ++number, at: new Date().toISOString(), code, ...detail };
      recent.push(event);
      if (recent.length > RECENT) recent.shift();
      fs.appendFileSync(log, `${JSON.stringify(event)}\n`);
      tell({ event });
      return event;
    },
    /** Tells what someone does at this moment. Only the last of each is known, and none of it is kept. */
    live(detail) {
      now.set(detail.job ?? detail.stage, detail);
      tell({ live: detail });
    },
    now: () => [...now.values()],
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      save();
      fs.rmSync(lock, { force: true });
    }
  };
}
