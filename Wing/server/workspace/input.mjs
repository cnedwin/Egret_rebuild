// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { unzipSync, zipSync } from 'fflate';
import { inputLimit, capacity } from './budget.mjs';

// Match desktop/workspace-copy.rs. An authored assets/backups directory is ordinary project data.
export const excluded = new Set([
  '.wing/backups',
  '.wing/film',
  '.wing/studio',
  '.wing/scratch',
  '.git',
  'node_modules'
]);
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// Measuring and checking an old snapshot must not allocate a second file-sized buffer.
export function fileDigest(file, scratch = Buffer.allocUnsafe(128 * 1024), size = fs.lstatSync(file).size) {
  const hash = createHash('sha256');
  const fd = fs.openSync(file, 'r');
  let total = 0;
  try {
    while (true) {
      const n = fs.readSync(fd, scratch, 0, scratch.length, null);
      if (!n) break;
      total += n;
      if (total > size) throw new Error('源项目已更改。');
      hash.update(scratch.subarray(0, n));
    }
    if (total !== size) throw new Error('源项目已更改。');
    return hash.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

export function assertSame(before, after) {
  if (before.hash !== after.hash || before.bytes !== after.bytes) {
    throw Object.assign(new Error('源项目在处理期间发生更改。请重试。'), { code: 'INPUT_CHANGED', status: 409 });
  }
}

// Hash exact bytes and complete names in a stable order. Retain file buffers only for the actual ZIP.
export function inputs(dir, files, limit = inputLimit) {
  const hash = createHash('sha256');
  let bytes = 0;
  let count = 0;
  let needsPathFilter = false;
  const scratch = Buffer.allocUnsafe(128 * 1024);
  function walk(base) {
    for (const name of fs.readdirSync(path.join(dir, base)).sort()) {
      const rel = base ? base + '/' + name : name;
      if (name === 'backups' || excluded.has(rel)) needsPathFilter = true;
      if (excluded.has(rel)) continue;
      if (name.includes('\\') || ++count > 50000) throw capacity();
      const file = path.join(dir, rel);
      const stat = fs.lstatSync(file);
      if (stat.isDirectory()) walk(rel);
      else if (stat.isFile()) {
        bytes += stat.size + Buffer.byteLength(rel) + 256;
        if (bytes > limit) throw capacity();
        if (!files) {
          hash.update(JSON.stringify([rel, fileDigest(file, scratch, stat.size)]));
          continue;
        }
        const raw = fs.readFileSync(file);
        if (raw.length !== stat.size) throw new Error('源项目已更改。');
        hash.update(JSON.stringify([rel, digest(raw)]));
        if (files) {
          if (/\.(?:png|jpe?g|webp|avif|wav|ogg|mp[34]|m4a|webm|zip|gz|woff2)$/i.test(rel))
            files[rel] = [raw, { level: 0 }];
          else if (/\.glb$/i.test(rel)) files[rel] = [raw, { level: 1 }];
          else files[rel] = raw;
        }
      } else throw new Error('工程包含链接或特殊文件，请先将其替换为普通文件。');
    }
  }
  walk('');
  return { hash: hash.digest('hex'), bytes: Math.max(1, bytes), needsPathFilter };
}

export function archive(dir, meta, expected) {
  const files = Object.create(null);
  const measured = inputs(dir, files, expected?.bytes);
  if (expected) assertSame(expected, measured);
  if (meta) {
    if (Object.hasOwn(files, 'BACKUP_META.json')) throw new Error('工程已有同名 BACKUP_META.json 文件。');
    files['BACKUP_META.json'] = Buffer.from(JSON.stringify({ ...meta, sourceSha256: measured.hash }, null, 2));
  }
  const packed = zipSync(files, { level: 6 });
  const check = unzipSync(packed);
  if (Object.keys(check).length !== Object.keys(files).length) throw new Error('备份清单不完整。');
  for (const [key, input] of Object.entries(files)) {
    if (!Object.hasOwn(check, key) || !Buffer.from(Array.isArray(input) ? input[0] : input).equals(check[key]))
      throw new Error('备份内容校验失败。');
  }
  return packed;
}

/**
 * Copies the folder `src` into `dest`, but the folders named in `skipNames` wherever they lie and the paths of
 * `leaveOut`, from `src` with forward slashes.
 */
export function copyDirRecursiveSync(src, dest, skipNames = new Set(), leaveOut = excluded, at = '') {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const rel = at ? `${at}/${entry.name}` : entry.name;
    if (skipNames.has(entry.name) || leaveOut.has(rel)) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursiveSync(s, d, skipNames, leaveOut, rel);
    } else if (entry.isFile()) {
      fs.copyFileSync(s, d);
    }
  }
}

export function snapshotBytes(dir, projectId, label, baseline) {
  return archive(dir, { projectId, label, createdAt: new Date().toISOString() }, baseline);
}
