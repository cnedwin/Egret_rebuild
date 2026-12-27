// SPDX-License-Identifier: Apache-2.0
/** The revision already owns its code and tuning. Bind the remaining play inputs without copying game assets. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const maxEntries = 4096;
const maxBytes = 128 * 1024 * 1024;
const maxDepth = 16;

function describe(info) {
  return info ? [info.dev, info.ino, info.mode, info.size, info.mtimeNs, info.ctimeNs].join(':') : 'absent';
}

function inspect(file) {
  return fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
}

/** Include parent directories to invalidate a cached reading when a new asset appears. Never use times as a digest. */
function unchanged(stamps) {
  for (const [file, stamp] of stamps) if (describe(inspect(file)) !== stamp) return false;
  return true;
}

function scan(dir, cache, changes = {}) {
  try {
    if (!inspect(dir)?.isDirectory()) return null;
    const root = fs.realpathSync.native(dir);
    if (cache?.root === root && unchanged(cache.stamps)) return cache.identity;
    const hash = createHash('sha256').update('wing-preview-v1\n');
    const stamps = new Map();
    const buffer = Buffer.allocUnsafe(64 * 1024);
    let remaining = maxBytes;
    let count = 0;
    function visit(relative, depth = 0) {
      const file = path.join(root, relative);
      const info = inspect(file);
      const stamp = describe(info);
      stamps.set(file, stamp);
      // A file save records this revision before installing its bytes. Hash the
      // exact replacement with the same framing as a fresh read after commit.
      if (depth === 0 && relative !== 'assets' && Object.hasOwn(changes, relative)) {
        const { after } = changes[relative];
        if (after === null) return;
        const bytes = Buffer.from(after);
        if ((remaining -= bytes.length) < 0) throw new Error('Invalid input');
        hash.update(JSON.stringify([relative, bytes.length]) + '\n').update(bytes);
        return;
      }
      if (!info && depth === 0) return;
      if (!info || depth > maxDepth || info.isSymbolicLink() || fs.realpathSync.native(file) !== file)
        throw new Error('Unsafe path');
      if (info.isDirectory() && (relative === 'assets' || depth)) {
        hash.update(JSON.stringify([relative, 'dir']) + '\n');
        const folder = fs.opendirSync(file);
        const names = [];
        try {
          for (let entry; (entry = folder.readSync()); ) {
            if (++count > maxEntries || entry.name.includes('\\')) throw new Error('Invalid inventory');
            names.push(entry.name);
          }
        } finally {
          folder.closeSync();
        }
        for (const name of names.sort()) visit(relative + '/' + name, depth + 1);
        return;
      }
      if (!info.isFile() || relative === 'assets' || info.size > remaining) throw new Error('Invalid input');
      remaining -= Number(info.size);
      hash.update(JSON.stringify([relative, Number(info.size)]) + '\n');
      const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
      try {
        if (describe(fs.fstatSync(fd, { bigint: true })) !== stamp) throw new Error('Changed input');
        for (let left = Number(info.size); left > 0; ) {
          const n = fs.readSync(fd, buffer, 0, Math.min(left, buffer.length), null);
          if (!n) throw new Error('Short input');
          hash.update(buffer.subarray(0, n));
          left -= n;
        }
      } finally {
        fs.closeSync(fd);
      }
    }
    for (const input of ['slots.json', 'layout.json', 'tables.json', 'assets']) visit(input);
    if (!unchanged(stamps)) return null;
    const identity = hash.digest('hex');
    if (cache) Object.assign(cache, { root, stamps, identity });
    return identity;
  } catch {
    // A changing, oversized or inaccessible project can still be saved. It has no verified comparison.
    return null;
  }
}

export function previewIdentity(dir, changes) {
  return scan(dir, undefined, changes);
}

/** Per preview server, retain one project's observations only. A fresh revision save always reads the bytes. */
export function previewReader() {
  const cache = {};
  return dir => scan(dir, cache);
}
