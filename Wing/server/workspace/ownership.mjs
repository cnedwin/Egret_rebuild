// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { digest, fileDigest } from './input.mjs';

function identity(dir) {
  const s = fs.lstatSync(dir, { bigint: true });
  if (!s.isDirectory()) throw new Error('工程目录已变更。');
  return String(s.dev) + ':' + String(s.ino);
}
function privateDir(home, name) {
  const dir = path.join(home, name);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  identity(dir);
  return dir;
}

// Keep receipts outside the project. Record the staging identity before the same-volume rename.
// A crash between publication and catalog registration must not produce a second copy.
export function forkIntent(home, source, root, operation, title = '') {
  // A browser session identifies concurrent gestures. The operation alone survives a reload.
  if (!operation) return;
  const name = digest(operation);
  const file = path.join(privateDir(home, 'copy-receipts'), name + '.json');
  const request = digest(JSON.stringify([source, root, title]));
  function read() {
    if (!fs.existsSync(file)) return;
    const record = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (
      record.request !== request ||
      !/^[a-z0-9-]+$/.test(record.id) ||
      identity(path.join(root, record.id)) !== record.identity
    )
      throw Object.assign(new Error('原副本或工作区已更改，请先核对工程。'), { status: 409, code: 'PROJECT_CONFLICT' });
    return record;
  }
  return {
    read,
    root,
    registered() {
      const record = read();
      if (record.registered) return;
      const next = file + '.' + randomUUID() + '.tmp';
      fs.writeFileSync(next, JSON.stringify({ ...record, registered: true }), { mode: 0o600, flag: 'wx' });
      fs.renameSync(next, file);
    },
    reserve(staging, id) {
      fs.writeFileSync(file, JSON.stringify({ id, request, identity: identity(staging) }), { flag: 'wx', mode: 0o600 });
    }
  };
}

// Only a private record and the exact file the publisher installed authorize rotation.
// A missing or damaged ledger therefore retains more history, never less.
export function rememberBackup(home, dir, fileName, sha256) {
  if (!home) return;
  const key = digest(identity(dir));
  const file = path.join(privateDir(home, 'auto-snapshots'), key + '.json');
  let entries = [];
  if (fs.existsSync(file)) entries = JSON.parse(fs.readFileSync(file, 'utf8'));
  const stat = (name) => fs.lstatSync(path.join(dir, name), { bigint: true, throwIfNoEntry: false });
  const stamp = (item) => String(item.dev) + '/' + item.ino + '/' + item.size + '/' + item.mtimeNs;
  entries = entries.filter(
    (entry) => /^snapshot-[0-9TZ-]+-[a-f0-9-]{36}\.zip$/.test(entry.name) && stat(entry.name)?.isFile()
  );
  entries.push({ name: fileName, identity: stamp(stat(fileName)), sha256 });
  while (entries.length > 10) {
    const entry = entries.shift();
    const old = path.join(dir, entry.name);
    const info = stat(entry.name);
    if (!info?.isFile() || info.nlink !== 1n || stamp(info) !== entry.identity || fileDigest(old) !== entry.sha256)
      continue;
    const retired = path.join(dir, randomUUID() + '.retired');
    fs.renameSync(old, retired);
    const moved = fs.lstatSync(retired, { bigint: true });
    if (stamp(moved) === entry.identity) fs.unlinkSync(retired);
    else if (!fs.existsSync(old)) fs.renameSync(retired, old);
  }
  const temporary = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(entries), { mode: 0o600, flag: 'wx' });
  fs.renameSync(temporary, file);
}
