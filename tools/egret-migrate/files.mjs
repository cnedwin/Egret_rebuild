// SPDX-License-Identifier: Apache-2.0
/**
 * Files on Windows, where a program that has just ended, a reader or a virus scanner may hold one for a moment. Node
 * gives up at once then, also with `maxRetries`, which does not count this refusal. These wait a moment and try again.
 */
import fs from 'node:fs';
import path from 'node:path';

const HELD = ['EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY'],
  TRIES = 20;

function patiently(act) {
  for (let turn = 1; ; turn++)
    try {
      return act();
    } catch (error) {
      if (turn > TRIES || !HELD.includes(error.code)) throw error;
      // About two seconds in all.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, turn * 10);
    }
}

/**
 * Removes a file, or a folder with all that is in it. One that is not there is no error. The name is one that
 * `tests/repository/tool-deletions.test.mjs` looks for, so that every call of it needs its reason there.
 */
export const rm = place => patiently(() => fs.rmSync(place, { recursive: true, force: true }));

/** Gives a file or a folder another name. */
export const move = (from, to) => patiently(() => fs.renameSync(from, to));

/** `place` with a number behind it, the first of which nothing is there. */
export function freeName(place) {
  let n = 1;
  while (fs.existsSync(`${place}-${n}`)) n++;
  return `${place}-${n}`;
}

/** Writes a file so that a reader, or a process that ends in the middle, finds the old text or the new one. */
export function writeWhole(file, text) {
  const beside = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Without the flush a power cut can leave the new name with nothing in it.
  fs.writeFileSync(beside, text, { flush: true });
  move(beside, file);
}
