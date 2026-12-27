// SPDX-License-Identifier: Apache-2.0
// Project sources have a wider reading surface than the TypeScript editor. Keep
// the code browser's additional formats out of bundles, exports and AI requests.
import fs from 'node:fs';
import path from 'node:path';
import { moduleExtension, projectFile, validSegment } from '../project-modules.mjs';

export const moduleLimit = 4 * 1024 * 1024;
export const historicalFormat = /\.(?:ts|tsx|mts|mjs|js|json)$/i;
export const codeName = /\.(?:[cm]?[jt]s|[jt]sx|wgsl|glsl|vert|frag)$/i;
export const editableModule = file =>
  typeof file === 'string' &&
  /^src\/.+\.ts$/.test(file) &&
  !/\.(?:d|test|spec)\.ts$/i.test(file) &&
  !/\/(?:__tests__|tests?|specs?)\//i.test(file);

const excluded = /^(?:private|secrets?|assets|backups?|node_modules)$/i;
const dependency = /^(?:vendor|third[-_]party)$/i;
export const localDependency = file => file.startsWith('src/') && file.split('/').some(part => dependency.test(part));
// Only output roots are reserved. A game can legitimately import modules
// such as src/target/score.ts, which must survive both snapshots and export.
const outputRoot = /^(?:types\/egret|dist|build|out|outputs?|target|exports?|coverage)(?:\/|$)/i;
const visible = (file, includeLocal = false) =>
  !outputRoot.test(file) &&
  file.split('/').every(part => validSegment(part) && !excluded.test(part) && (includeLocal || !dependency.test(part)));
// Extra modules are inputs to the revision, never targets of a rollback.
export const snapshotDependency = file =>
  typeof file === 'string' &&
  (!file.startsWith('src/') || localDependency(file) || /\.cjs$/i.test(file)) &&
  moduleExtension.test(file) &&
  !/\.d\.ts$/i.test(file) &&
  file !== 'game.mjs' &&
  visible(file, localDependency(file));

const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });
const nested = dir => !!stat(path.join(dir, 'wing.project.json'));

// A directory listing proves the authored spelling even on a case-insensitive
// filesystem. A missing path may only be used for a requested new module.
export function sourceLocation(dir, file, directoryNames, includeLocal = false) {
  if (typeof file !== 'string' || !visible(file, includeLocal && localDependency(file))) return null;
  let parent = fs.realpathSync.native(dir);
  const parts = file.split('/');
  for (const [i, part] of parts.entries()) {
    const next = path.join(parent, part);
    const info = stat(next);
    if (!info) return { missing: true };
    if (directoryNames && !directoryNames.has(parent)) directoryNames.set(parent, new Set(fs.readdirSync(parent)));
    if (directoryNames ? !directoryNames.get(parent).has(part) : !fs.readdirSync(parent).includes(part)) return null;
    if (i + 1 === parts.length) {
      if (!info.isFile() || info.nlink !== 1 || !projectFile(dir, file)) return null;
      return { absolute: next, info };
    }
    if (!info.isDirectory() || nested(next)) return null;
    parent = next;
  }
  return null;
}

// The tree inspects metadata only. Do not recurse into excluded or nested owners
// and do not expose a second name for a file linked from outside this project.
export function* sourceEntries(dir, pattern, srcOnly = false, libraries) {
  const root = fs.realpathSync.native(dir);
  const queue = [srcOnly ? 'src' : ''];
  while (queue.length) {
    const folder = queue.pop();
    const parent = path.join(root, folder);
    if (folder && (!stat(parent)?.isDirectory() || fs.realpathSync.native(parent) !== parent || nested(parent)))
      continue;
    for (const item of fs.readdirSync(parent, { withFileTypes: true })) {
      if (!validSegment(item.name)) continue;
      const file = folder ? folder + '/' + item.name : item.name;
      if (!visible(file)) {
        if (!libraries || !localDependency(file) || !visible(file, true)) continue;
        libraries.found = true;
        // Type-only imports vanish at runtime. Keep the project's library
        // declarations in source archives without exposing them in the editor.
        if (!libraries.declarations || !(item.isDirectory() || /\.d\.ts$/i.test(file))) continue;
      }
      if (item.isDirectory()) queue.push(file);
      else if (item.isFile() && pattern.test(file)) {
        const absolute = path.join(root, file);
        const info = stat(absolute);
        if (info?.isFile() && info.nlink === 1) yield { file, absolute, info };
      }
    }
  }
}

export function sourceKind(dir) {
  const main = sourceLocation(dir, 'src/main.ts');
  if (main?.missing) return 'single';
  return main?.info ? 'modular' : 'unavailable';
}

// Earlier source archives put the website's compiled snapshot at game.mjs.
// Recognize both generated documents, never just the presence of two entries:
// a hand-written game.mjs can legitimately run other startup code.
export function archivedWebEntry(dir) {
  const guide = sourceLocation(dir, 'AGENTS.md');
  if (!guide?.info || guide.info.size > moduleLimit) return false;
  if (!readSource(guide)?.includes('\n- Entry: `game.mjs`, built from the modules of `src/`; rule tests in `tests/`'))
    return false;
  const page = sourceLocation(dir, 'index.html');
  if (!page?.info || page.info.size > 32 * 1024 * 1024 || sourceKind(dir) !== 'modular') return false;
  const html = readSource(page);
  return Boolean(
    html?.includes('<meta name="generator" content="Egret Engine 7, Egret Wing" />') &&
      html.includes('window.__WING_STANDALONE_EGRET__ = true;') &&
      html.includes('<script type="module" src="./game.mjs"></script>')
  );
}

// An authored bridge can initialize the game before or after importing main.
// Generated sites from older Wing versions instead carry an obsolete bundle.
export function playableEntry(dir) {
  if (sourceKind(dir) !== 'modular') return 'game.mjs';
  const bridge = sourceLocation(dir, 'game.mjs');
  if (bridge?.missing || archivedWebEntry(dir)) return 'src/main.ts';
  if (!bridge?.info) throw Error('无法安全读取工程入口 game.mjs。');
  return 'game.mjs';
}

export function editReason(kind, file, info) {
  if (info.size > moduleLimit) return '文件超过 4 MiB，请在外部编辑器查看。';
  if (file === 'game.mjs') return kind === 'single' ? undefined : '请编辑 TypeScript 入口 src/main.ts。';
  if (kind === 'modular' && editableModule(file)) return;
  if (/\.d\.[cm]?ts$/i.test(file)) return '类型声明仅供查阅。';
  return '此文件仅供查阅，请在外部编辑器修改。';
}

// Check the opened object again and read at most the size we approved, even
// when another editor replaces, grows or truncates the file while it is open.
export function readSource({ absolute, info }) {
  let fd;
  try {
    fd = fs.openSync(absolute, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const same = () => {
      const now = fs.fstatSync(fd);
      return (
        now.isFile() &&
        now.nlink === 1 &&
        info.dev === now.dev &&
        info.ino === now.ino &&
        info.size === now.size &&
        info.mtimeMs === now.mtimeMs
      );
    };
    if (!same()) return null;
    const data = Buffer.alloc(info.size);
    for (let offset = 0; offset < data.length; ) {
      const n = fs.readSync(fd, data, offset, data.length - offset, offset);
      if (!n) return null;
      offset += n;
    }
    if (!same()) return null;
    const content = data.toString('utf8');
    return data.equals(Buffer.from(content)) ? content : null;
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'ELOOP', 'EISDIR'].includes(error.code)) return null;
    throw error;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
