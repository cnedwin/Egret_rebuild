// SPDX-License-Identifier: Apache-2.0
// A project's copy to another volume for the recycle bin, run in a worker thread so that the server keeps answering.
// Every folder, file and link is copied, nothing left out, under `<to>.partial-<hex>`, a name of this attempt alone;
// the two trees are compared by name, kind, size and SHA-256; the copy is flushed, renamed to `<to>` and compared
// again there, so that `<to>` holds a whole copy or does not exist. The original is not touched: the caller removes it
// only after this worker reports success. A copy that fails removes what it made.
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';

const { from, to } = workerData;
const partial = `${to}.partial-${randomBytes(4).toString('hex')}`;

function copy(source, target) {
  fs.mkdirSync(target);
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const into = path.join(target, entry.name);
    if (entry.isDirectory()) copy(from, into);
    else if (entry.isFile()) fs.copyFileSync(from, into, fs.constants.COPYFILE_EXCL);
    else if (entry.isSymbolicLink()) {
      const type = fs.statSync(from, { throwIfNoEntry: false })?.isDirectory() ? 'dir' : 'file';
      fs.symlinkSync(fs.readlinkSync(from), into, type);
    } else throw new Error(`回收站无法复制这个文件：${from}`);
  }
}

function digest(file) {
  const hash = createHash('sha256');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  const fd = fs.openSync(file, 'r');
  try {
    for (let read; (read = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0; )
      hash.update(buffer.subarray(0, read));
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

/** One line for each entry of the tree under `root`, in name order: its kind, its path and what it holds. */
function describe(root, at = '', lines = []) {
  const entries = fs
    .readdirSync(path.join(root, at), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const rel = at ? `${at}/${entry.name}` : entry.name;
    const file = path.join(root, rel);
    if (entry.isDirectory()) {
      lines.push(`d ${rel}`);
      describe(root, rel, lines);
    } else if (entry.isSymbolicLink()) lines.push(`l ${rel} ${fs.readlinkSync(file)}`);
    else if (entry.isFile()) lines.push(`f ${rel} ${fs.statSync(file).size} ${digest(file)}`);
    else lines.push(`? ${rel}`);
  }
  return lines;
}

function flushFolder(dir) {
  if (process.platform === 'win32') return;
  const fd = fs.openSync(dir, 'r');
  try {
    fs.fsyncSync(fd);
  } catch (error) {
    if (error?.code !== 'EINVAL' && error?.code !== 'ENOTSUP') throw error;
  } finally {
    fs.closeSync(fd);
  }
}

function flush(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) flush(file);
    else if (entry.isFile()) {
      // Windows flushes a file only through a handle that may write; a file marked read-only has none.
      let fd;
      try {
        fd = fs.openSync(file, process.platform === 'win32' ? 'r+' : 'r');
      } catch (error) {
        if (process.platform === 'win32' && (error?.code === 'EPERM' || error?.code === 'EACCES')) continue;
        throw error;
      }
      try {
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    }
  }
  flushFolder(dir);
}

const same = (a, b) => a.length === b.length && a.every((line, index) => line === b[index]);
const unlike = () => new Error('复制到回收站的项目和原项目不一致');

/** Removes this attempt's partial copy; what cannot be removed now is left to the caller's next attempt. */
function drop(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {}
}

let before;
try {
  copy(from, partial);
  before = describe(from);
  if (!same(before, describe(partial))) throw unlike();
  flush(partial);
  fs.renameSync(partial, to);
} catch (error) {
  drop(partial);
  throw error;
}
// Only this attempt's copy, whole, is reported: what the rename put at `<to>` is compared again, and goes otherwise.
if (!same(before, describe(to))) {
  fs.renameSync(to, partial);
  drop(partial);
  throw unlike();
}
flushFolder(path.dirname(to));
parentPort.postMessage(true);
