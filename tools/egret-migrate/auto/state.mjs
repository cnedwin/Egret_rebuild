// SPDX-License-Identifier: Apache-2.0
/**
 * What a migration has done so far, kept in its folder so that it can go on after anything: `run.json` is how it stands
 * and `events.jsonl` what happened, a line each. The page that shows the migration reads both.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { refuseIn } from './say.mjs';

const SCHEMA = 1,
  /** How many events a page gets when it opens. All of them stay in the file. */
  RECENT = 400,
  /** How often the state is laid aside as a second copy. */
  SPARE_MS = 60_000;

/** Writes a file so that a reader, or a process that ends in the middle, finds the old text or the new one. */
export function writeWhole(file, text) {
  const beside = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Without the flush a power cut can leave the new name with nothing in it.
  fs.writeFileSync(beside, text, { flush: true });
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

/** What a file holds. Nothing when it is not there or was cut off. Any other trouble is told, as the file may be good. */
const read = file => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error instanceof SyntaxError || error.code === 'ENOENT') return undefined;
    throw error;
  }
};

const spareOf = folder => path.join(folder, 'run.before.json');
/** How the migration in `folder` stands, for whoever only looks. After a power cut it may be the copy of a moment before. */
export const readRun = folder => read(path.join(folder, 'run.json')) ?? read(spareOf(folder));

/** The process that works on a migration. After a restart of the computer its number belongs to someone else. */
function holderOf(lock) {
  const pid = Number(read(lock)?.pid),
    begun = Date.now() - os.uptime() * 1000;
  return pid && pid !== process.pid && fs.statSync(lock).mtimeMs >= begun && isAlive(pid) ? pid : undefined;
}

/** Opens the state of the migration in `folder`, or begins one with `first`. */
export function openState(folder, first) {
  const file = path.join(folder, 'run.json'),
    log = path.join(folder, 'events.jsonl'),
    spare = spareOf(folder),
    lock = path.join(folder, 'running.json'),
    listeners = new Set();
  fs.mkdirSync(folder, { recursive: true });
  const holder = holderOf(lock);
  if (holder)
    refuseIn(
      'AUTO_RUNNING',
      `This migration is running already, as process ${holder}. Its folder is ${folder}. If that process is something else, delete ${lock}.`,
      `这次迁移已经在进行了（进程 ${holder}），进度在 ${folder}。如果那个进程其实是别的程序，删掉 ${lock} 就行。`
    );
  writeWhole(lock, JSON.stringify({ pid: process.pid }));

  let run,
    restored = false;
  if (fs.existsSync(file)) {
    run = readRun(folder);
    restored = !read(file);
    if (!run)
      refuseIn(
        'AUTO_STATE',
        `${file} cannot be read, and neither can ${spare}. Begin in a new folder.`,
        `${file} 和它的备份 ${spare} 都读不出来了。请换一个新文件夹重新开始。`
      );
    if (run.schemaVersion !== SCHEMA)
      refuseIn(
        'AUTO_STATE',
        `${file} was written by another version of Egret Migrate. Begin in a new folder.`,
        `${file} 是别的版本的 Egret Migrate 写的。请用那个版本接着做，或者换一个新文件夹重新开始。`
      );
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
    spared = 0,
    late;
  const tell = message => {
      for (const listener of listeners) listener(message);
    },
    save = () => {
      clearTimeout(late);
      late = undefined;
      // What lies there was written whole, but for the first time after it could not be read.
      if (!restored && Date.now() - spared > SPARE_MS && fs.existsSync(file)) {
        fs.copyFileSync(file, spare);
        spared = Date.now();
      }
      restored = false;
      writeWhole(file, `${JSON.stringify(run, null, 1)}\n`);
      tell({ run });
    };

  return {
    ...{ folder, run },
    /** Whether `run.json` could not be read, so that this goes on from the copy of a moment before. */
    restored,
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
