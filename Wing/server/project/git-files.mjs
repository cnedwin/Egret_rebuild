// SPDX-License-Identifier: Apache-2.0
// Git paths remain relative to the game. Never turn a display label, revision expression
// or filename from an archive into a command line option or a working-directory choice.
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { accessSync, constants } from 'node:fs';
import path from 'node:path';
import { inputLimit } from '../workspace/budget.mjs';
import { onlyToGoBy, referenceGuard } from '../design-folder.mjs';
import { validSegment } from '../project-modules.mjs';

export const failure = (code, message, status = 409) => Object.assign(new Error(message), { code, status });
export const unsafe = () =>
  failure('GIT_FILE_UNSAFE', '游戏中有链接、嵌套工程、特殊文件或不安全路径，请先检查工程文件。');
export const changed = () => failure('GIT_CHANGED', '工程、分支或暂存区已变化，请核对后重新保存。');
export const unavailable = () => failure('GIT_VERSION_UNKNOWN', '请选择此游戏当前分支上的版本。', 404);
export const decode = raw => {
  const value = raw.toString('utf8');
  if (!raw.equals(Buffer.from(value))) throw unsafe();
  return value;
};
export function fields(raw) {
  if (!raw.length) return [];
  if (raw.at(-1) !== 0) throw unsafe();
  return decode(raw.subarray(0, -1)).split('\0');
}

const env = () => {
  const result = { ...process.env };
  // The desktop service may be started from a hook or another checkout.
  for (const key of Object.keys(result)) {
    if (
      /^GIT_(?:DIR|COMMON_DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|PREFIX|GLOB_PATHSPECS|NOGLOB_PATHSPECS|ICASE_PATHSPECS|NAMESPACE|CEILING_DIRECTORIES|EXTERNAL_DIFF|QUARANTINE_PATH)$/i.test(
        key
      )
    )
      delete result[key];
  }
  return {
    ...result,
    GIT_TERMINAL_PROMPT: '0',
    GIT_NO_LAZY_FETCH: '1',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_LITERAL_PATHSPECS: '1'
  };
};

// In particular, do not let the Windows executable search find a git.exe in the game.
function gitProgram() {
  const exe = process.platform === 'win32' ? 'git.exe' : 'git';
  for (const base of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!path.isAbsolute(base)) continue;
    const full = path.join(base, exe);
    try {
      accessSync(full, constants.X_OK);
      return full;
    } catch {
      /* Not an installed executable. */
    }
  }
  throw failure('GIT_NOT_FOUND', '未找到 Git。请先安装 Git 并重新启动 Wing。', 503);
}

// No shell, no implicit repository from the launching process, and no raw stderr (it can
// include private configuration). An explicit commit still runs Git's signing and hooks.
export function git(
  cwd,
  args,
  { input, index, privateDir, objects, hooks, optional = false, limit = 16 * 1024 ** 2 } = {}
) {
  const environment = env();
  if (index) environment.GIT_INDEX_FILE = index;
  if (privateDir) {
    environment.GIT_DIR = privateDir;
    environment.GIT_WORK_TREE = cwd;
    environment.GIT_OBJECT_DIRECTORY = objects;
  }
  return new Promise((resolve, reject) => {
    const child = execFile(
      gitProgram(),
      hooks ? ['-c', 'core.hooksPath=' + hooks, ...args] : args,
      { cwd, env: environment, encoding: 'buffer', maxBuffer: limit, timeout: 120000, windowsHide: true },
      (error, out, err) => {
        if (!error) return resolve(out);
        if (optional && error.code === 1) return resolve(null);
        if (error.code === 'ENOENT')
          return reject(failure('GIT_NOT_FOUND', '未找到 Git。请先安装 Git 并重新启动 Wing。', 503));
        if (args[0] === 'commit') {
          const identity = /author identity unknown|empty ident|auto-detect email|user\.name/i.test(err.toString());
          return reject(
            failure(
              'GIT_COMMIT_FAILED',
              identity
                ? '请先在 Git 中配置提交姓名和邮箱，再保存版本。'
                : '提交未确认。请核对本机 Git 签名、钩子和版本历史。'
            )
          );
        }
        reject(failure('GIT_FAILED', '本机 Git 无法完成操作，请核对仓库状态、文件权限与 Git 版本。'));
      }
    );
    child.stdin.on('error', () => {}); // An early Git exit closes the pipe. Use the process result above.
    child.stdin.end(input);
  });
}

export async function maybeStat(file) {
  try {
    return await fs.lstat(file);
  } catch (error) {
    if (error.code !== 'ENOENT') throw unsafe();
  }
}

export async function repository(dir, create = false) {
  const cwd = await fs.realpath(dir);
  if (!(await maybeStat(path.join(cwd, 'wing.project.json')))?.isFile()) throw unsafe();
  let root = cwd;
  while (true) {
    const stat = await maybeStat(path.join(root, '.git'));
    if (stat) {
      if (!stat.isFile() && !stat.isDirectory()) throw unsafe();
      break;
    }
    const parent = path.dirname(root);
    if (parent === root) {
      if (!create) return null;
      await git(cwd, ['init', '--quiet']);
      root = cwd;
      break;
    }
    root = parent;
  }
  const [top, meta, prefix] = decode(
    await git(cwd, ['rev-parse', '--show-toplevel', '--absolute-git-dir', '--show-prefix'])
  ).split('\n');
  const relative = path.relative(root, cwd).split(path.sep).join('/');
  if (!top || !meta || (await fs.realpath(top)) !== root || prefix !== (relative ? relative + '/' : '')) throw unsafe();
  const gitDir = await fs.realpath(meta);
  const marker = path.join(root, '.git');
  if (gitDir !== marker) {
    // A linked checkout must point back to this exact marker. A copied .git file
    // referring to somebody else's repository cannot authorize an index update.
    const back = path.join(gitDir, 'gitdir');
    const info = await maybeStat(back);
    if (!info?.isFile() || info.size > 8192) throw unsafe();
    const target = (await fs.readFile(back, 'utf8')).trimEnd();
    if ((await fs.realpath(path.resolve(gitDir, target))) !== marker) throw unsafe();
  }
  return { cwd, root, meta: gitDir, prefix };
}

const ignoreFolder = /^(?:node_modules|private|secrets?|credentials|__pycache__)$/i;
const outputRoot =
  /^(?:dist|build|out|outputs?|exports?|backups?|coverage|cache|logs|tmp|temp|recordings?|target|artifacts)$/i;
const generated =
  /\.(?:env|apk|aab|aar|ipa|hap|app|xcarchive|dmg|exe|msi|tsbuildinfo|log|tmp|bak|keystore|jks|key|pem|p12|pfx|p8|mobileprovision|cer|crt|der|sqlite3?|db|db-wal|db-shm)$/i;
const local =
  /^(?:project\.private\.config\.json|(?:client[-_]?secret|service[-_]?account[-_]?key)(?:[-_.].*)?\.json|id_(?:rsa|ed25519|dsa)|(?:.*[.-])?(?:secret|secrets|credentials|auth|service[-_]?account|password|token|signing|local|local[-_]?config|private)\.(?:json|ya?ml|toml|ini|properties)|key\.properties)$/i;
export function gamePath(file) {
  if (['.wing/bible.md', '.gitignore', '.gitattributes'].includes(file)) return true;
  // A repository is often pushed where others see it: the creator's own pictures stay on their computer.
  if (onlyToGoBy(file)) return false;
  if (!file.startsWith('assets/') && /\.(?:zip|tar|tgz|tgz\.gz|tar\.gz|7z|rar)$/i.test(file)) return false;
  const parts = file.split('/');
  if (
    outputRoot.test(parts[0]) ||
    parts.some(s => s.startsWith('.') || ignoreFolder.test(s) || generated.test(s) || local.test(s))
  )
    return false;
  if (parts.length > 1 && parts.at(-1) === 'wing.project.json') throw unsafe();
  if (!parts.every(validSegment)) throw unsafe();
  return true;
}

export const capacity = () =>
  failure('GIT_CAPACITY', '工程版本超出本机容量，或单个文件达到 100 MiB。请检查大型文件。', 413);
export function measure() {
  let total = 0,
    count = 0;
  const seen = new Set();
  return (file, size) => {
    const key = file.normalize('NFC').toLowerCase();
    if (seen.has(key)) throw unsafe();
    seen.add(key);
    total += size + Buffer.byteLength(file) + 256;
    if (!Number.isSafeInteger(size) || size < 0 || size >= 100 * 1024 ** 2 || total > inputLimit || ++count > 50000)
      throw capacity();
  };
}

// Read blobs directly, never checkout, smudge, unpack an archive or execute files from a historical tree.
export async function treeFiles(cwd, tree, read = true) {
  const rows = [];
  const check = measure();
  let limit = 1;
  for (const record of fields(await git(cwd, ['ls-tree', '-rlz', tree, '--', '.']))) {
    const tab = record.indexOf('\t');
    if (tab < 0) throw unsafe();
    const name = record.slice(tab + 1);
    if (!gamePath(name)) continue;
    const [mode, type, id, size] = record.slice(0, tab).split(/ +/);
    if (!/^100(?:644|755)$/.test(mode) || type !== 'blob' || !hexId(id)) throw unsafe();
    const bytes = Number(size);
    check(name, bytes);
    rows.push({ name, id, bytes });
    limit += bytes + id.length + 32;
  }
  if (!rows.some(entry => entry.name === 'wing.project.json')) throw unavailable();
  // A filter or an edit during staging may have changed the bytes. Check the actual candidate blobs,
  // without applying today's permissions to historical restores.
  const guard = read ? null : referenceGuard(cwd);
  const selected = read ? rows : rows.filter(row => guard.sizes.has(row.bytes));
  if (!selected.length) return;
  const input = selected.map(row => row.id + '\n').join('');
  const data = await git(cwd, ['cat-file', '--batch'], { input, limit });
  const outputs = new Map();
  let offset = 0;
  for (const { name, id, bytes } of selected) {
    const header = id + ' blob ' + bytes + '\n';
    if (data.toString('ascii', offset, offset + header.length) !== header) throw unsafe();
    offset += header.length;
    const blob = data.subarray(offset, offset + bytes);
    offset += bytes;
    if (blob.length !== bytes || data[offset++] !== 10) throw unsafe();
    if (!read) {
      guard.check(name, blob);
      continue;
    }
    if (blob.subarray(0, 43).toString('ascii').startsWith('version https://git-lfs.github.com/spec/v1'))
      throw failure('GIT_LFS', '此版本含 Git LFS 指针，无法直接从本地提交打开完整游戏。');
    outputs.set(name, blob);
  }
  if (offset !== data.length) throw unsafe();
  if (read) return outputs;
}

export const hexId = value => typeof value === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value);
