// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs/promises';
import path from 'node:path';
import { referenceGuard } from '../design-folder.mjs';
import {
  changed,
  decode,
  failure,
  fields,
  gamePath,
  git,
  hexId,
  maybeStat,
  measure,
  repository,
  treeFiles,
  unavailable,
  unsafe
} from './git-files.mjs';

const historyLimit = 200;
const gitText = async (cwd, args, options) => {
  const value = await git(cwd, args, options);
  return value === null ? null : decode(value).trimEnd();
};
const currentHead = cwd => gitText(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD'], { optional: true });

async function history(cwd, limit) {
  if (!(await currentHead(cwd))) return [];
  const raw = await git(cwd, [
    'log',
    '--no-show-signature',
    '--no-notes',
    '--no-patch',
    '--first-parent',
    '-z',
    '--max-count=' + limit,
    '--format=%H%x00%cI%x00%s',
    'HEAD',
    '--',
    '.'
  ]);
  const values = fields(raw);
  const versions = [];
  for (let i = 0; i < values.length; i += 3) {
    const [hash, date, summary] = values.slice(i, i + 3);
    if (!hexId(hash) || !date || typeof summary !== 'string') throw unsafe();
    versions.push({ hash, date, summary: summary.slice(0, 240) });
  }
  return versions;
}

export async function listGitVersions(dir, { limit = 50 } = {}) {
  const repo = await repository(dir);
  const count = Number.isInteger(limit) ? Math.min(historyLimit, Math.max(1, limit)) : 50;
  return { versions: repo ? await history(repo.cwd, count) : [] };
}

export async function gitVersionFiles(dir, hash) {
  if (!hexId(hash)) throw unavailable();
  const repo = await repository(dir);
  if (!repo || !(await history(repo.cwd, historyLimit)).some(version => version.hash === hash)) throw unavailable();
  return treeFiles(repo.cwd, hash);
}

// Derive the label from the committed trees, never from the mutable editor or a later disk read.
// Projects can define their own tuning schema. A missing or opaque table still gets a general label.
async function tuningSummary(repo, before, after) {
  try {
    const read = async tree => {
      const data = await git(repo.root, ['cat-file', 'blob', tree + ':' + repo.prefix + 'tuning.json'], {
        limit: 1024 * 1024
      });
      return JSON.parse(decode(data)).parameters;
    };
    const [old, next] = await Promise.all([read(before), read(after)]);
    const previous = new Map(old.map(row => [row.key, row.value]));
    const edits = next.filter(
      row => Number.isFinite(row.value) && Number.isFinite(previous.get(row.key)) && previous.get(row.key) !== row.value
    );
    if (!edits.length) return;
    const labels = edits.slice(0, 2).map(({ key, label, value }) => {
      const name = String(label || key)
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .trim()
        .slice(0, 26);
      return name + ' ' + previous.get(key) + ' → ' + value;
    });
    return '数值 · ' + labels.join('，') + (edits.length > 2 ? ' 等 ' + edits.length + ' 项' : '');
  } catch {
    return;
  }
}

function title(files, message) {
  if (message !== undefined && (typeof message !== 'string' || message.length > 240 || /[\r\n\0]/.test(message)))
    throw failure('GIT_MESSAGE', '版本说明请使用不超过 240 字的一行文字。', 400);
  if (message?.trim()) return message.trim();
  const tags = new Set();
  for (const file of files) {
    if (/^(tuning|tables)\.json$/.test(file)) tags.add('数值');
    else if (file.startsWith('assets/') || file === 'slots.json') tags.add('素材');
    else if (file === 'layout.json') tags.add('界面');
    else if (file.startsWith('src/') || file === 'game.mjs') tags.add('代码');
    else if (file === '.wing/bible.md') tags.add('设定集');
    else tags.add('工程');
  }
  return '更新' + [...tags].join('、') + '（' + files.length + ' 个文件）';
}

// Wait for sibling readers to release their files before cleaning up a failed
// candidate. In particular, an open Git handle can prevent removal on Windows.
async function readTogether(reads) {
  const results = await Promise.allSettled(reads);
  const failed = results.find(result => result.status === 'rejected');
  if (failed) throw failed.reason;
  return results.map(result => result.value);
}

async function state({ root, meta }) {
  const markers = [
    'MERGE_HEAD',
    'CHERRY_PICK_HEAD',
    'REVERT_HEAD',
    'rebase-merge',
    'rebase-apply',
    'sequencer',
    'BISECT_START'
  ];
  const [branch, conflicts, head, index, ...active] = await readTogether([
    gitText(root, ['symbolic-ref', '-q', 'HEAD'], { optional: true }),
    git(root, ['ls-files', '-u', '-z']),
    currentHead(root),
    maybeStat(path.join(meta, 'index')),
    ...markers.map(name => maybeStat(path.join(meta, name)))
  ]);
  if (!branch?.startsWith('refs/heads/') || active.some(Boolean) || conflicts.length)
    throw failure('GIT_CONFLICT', '请先切回分支并处理已有的合并、变基或冲突。');
  if (index && (!index.isFile() || index.nlink !== 1)) throw unsafe();
  return {
    branch,
    head,
    stamp: index && [index.ino, index.mtimeMs, index.ctimeMs, index.size].join('/')
  };
}

async function paths({ cwd, prefix }) {
  const guard = referenceGuard(cwd);
  const seen = new Set();
  const check = measure();
  const selected = [];
  const batch = [];
  async function inspectBatch() {
    const sizes = await readTogether(
      batch.map(async ({ file, xy }) => {
        const target = path.join(cwd, file);
        const info = await maybeStat(target);
        if (info) {
          if (!info.isFile() || info.nlink !== 1 || (await fs.realpath(target)) !== target) throw unsafe();
          if (guard.sizes.has(info.size)) guard.check(file, await fs.readFile(target));
        } else if (!xy.includes('D')) throw changed();
        return info?.size ?? 0;
      })
    );
    for (const [i, { file }] of batch.entries()) {
      check(file, sizes[i]);
      selected.push(file);
    }
    batch.length = 0;
  }
  const status = await git(cwd, [
    'status',
    '--porcelain=v1',
    '--no-renames',
    '--untracked-files=all',
    '--ignored=matching',
    '-z',
    '--',
    '.'
  ]);
  for (const line of fields(status)) {
    const name = line.slice(3);
    if (!name.startsWith(prefix)) throw unsafe();
    const local = name.slice(prefix.length);
    const file = local.endsWith('/') ? local.slice(0, -1) : local;
    if (file === '.wing' && line.startsWith('!!') && (await maybeStat(path.join(cwd, '.wing', 'bible.md'))))
      throw failure('GIT_IGNORED', '设定集被 Git 忽略，请先检查 .wing/bible.md 的忽略规则。');
    if (!gamePath(file)) continue;
    const xy = line.slice(0, 2);
    if (xy === '!!') {
      if (/^(?:src|assets)(?:\/|$)|^(?:.*\.(?:m?js|ts|json)|\.wing\/bible\.md)$/.test(file))
        throw failure('GIT_IGNORED', 'Git 忽略了游戏所需的源码、素材或配置，请先检查忽略规则。');
      continue;
    }
    if (seen.has(file) || (xy !== '??' && !xy.includes(' ')))
      throw failure('GIT_PARTIAL', '同一文件已有部分暂存的修改。请先在 Git 中处理，再保存版本。');
    seen.add(file);
    batch.push({ file, xy });
    if (batch.length === 16) await inspectBatch();
  }
  if (batch.length) await inspectBatch();
  return selected;
}

// Work from HEAD, not the user's index. Apply just the game's resulting index
// entries to a copy of the real index, preserving even unrelated partially staged changes.
async function projectPatch({ root, prefix }, index, selected) {
  const raw = fields(
    await git(root, ['diff', '--cached', '--no-ext-diff', '--raw', '--no-renames', '--no-abbrev', '-z'], { index })
  );
  const owned = new Set(selected.map(file => prefix + file));
  const patch = [];
  for (let i = 0; i < raw.length; i += 2) {
    const [, mode, , id, change] = raw[i].split(' ');
    const full = raw[i + 1];
    if (
      !owned.has(full) ||
      !hexId(id) ||
      !/^(?:100644|100755|000000)$/.test(mode) ||
      !['A', 'M', 'D', 'T'].includes(change)
    )
      throw unsafe();
    patch.push(mode + ' ' + id + '\t' + full + '\0');
  }
  return patch.join('');
}

async function unchanged(repo, expected) {
  const { branch, head, stamp } = await state(repo);
  if (branch !== expected.branch || head !== expected.head || stamp !== expected.stamp) throw changed();
}

// Keep the real branch name for branch-sensitive hooks but give Git a private
// copy of the refs. A hook changing the candidate cannot advance the real branch.
// Share the object store and use the repository's own hooks and signing settings.
async function candidate({ root, meta }, initial, dir, index, message, tree) {
  const [commonPath, refs] = await readTogether([
    gitText(root, ['rev-parse', '--git-common-dir']),
    git(root, ['for-each-ref', '--format=%(objectname) %(refname)'])
  ]);
  const common = path.resolve(root, commonPath);
  for (const [base, name] of [
    [common, 'config'],
    [meta, 'config.worktree']
  ]) {
    const config = path.join(base, name);
    const info = await maybeStat(config);
    if (!info) continue;
    if (!info.isFile() || info.size > 1024 * 1024) throw unsafe();
    await fs.copyFile(config, path.join(dir, name));
  }
  await fs.mkdir(path.join(dir, 'refs'));
  await fs.writeFile(path.join(dir, 'packed-refs'), refs, { flag: 'wx' });
  await fs.writeFile(path.join(dir, 'HEAD'), 'ref: ' + initial.branch + '\n', { flag: 'wx' });
  const options = { index, privateDir: dir, objects: path.join(common, 'objects') };
  const configArgs = ['config', '--list', '--null', '--includes'];
  const [original, effective, branch, head, configured] = await readTogether([
    git(root, configArgs),
    git(root, configArgs, options),
    gitText(root, ['symbolic-ref', 'HEAD'], options),
    gitText(root, ['rev-parse', '--verify', '--quiet', 'HEAD'], { ...options, optional: true }),
    gitText(root, ['config', '--get', 'core.hooksPath'], { optional: true })
  ]);
  // Relative includes and gitdir conditions might resolve differently. Never
  // silently drop a signing or hook policy in that case.
  if (!original.equals(effective))
    throw failure('GIT_CONFIG_CHANGED', '当前分支使用独立 Git 配置。为保留签名和钩子，请使用终端提交。');
  if (branch !== initial.branch || head !== initial.head) throw changed();
  const hooks = configured === null ? path.join(common, 'hooks').split(path.sep).join('/') : undefined;
  await git(root, ['commit', '--quiet', '--no-status', '-m', message], { ...options, hooks });
  const [hash, actual, ...parents] = (
    await gitText(root, ['log', '-1', '--no-notes', '--no-show-signature', '--format=%H %T %P'], options)
  ).split(' ');
  if (!hexId(hash) || actual !== tree || parents.join(' ') !== (initial.head ?? ''))
    throw failure('GIT_HOOK_CHANGED', 'Git 钩子更改了提交范围。未更新分支，请检查仓库钩子。');
  return hash;
}

async function commit(repo, initial, options, files) {
  const { cwd, root, meta } = repo;
  const tmp = await fs.mkdtemp(path.join(meta, 'wing-save-'));
  const index = path.join(tmp, 'snapshot');
  const next = path.join(tmp, 'merged-index');
  const real = path.join(meta, 'index');
  const lock = real + '.lock';
  let locked = false;
  let committed = false;
  try {
    let message = title(files, options.message);
    await git(root, ['read-tree', initial.head ?? '--empty'], { index });
    await git(cwd, ['add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], {
      index,
      input: files.join('\0') + '\0'
    });
    const patch = await projectPatch(repo, index, files);
    if (!patch) return null;
    const tree = await gitText(root, ['write-tree'], { index });
    if (!hexId(tree)) throw unsafe();
    await treeFiles(cwd, tree, false);
    if (!options.message?.trim()) {
      if (!initial.head) message = '初版 · ' + files.length + ' 个工程文件';
      else if (
        files.includes('tuning.json') &&
        files.every(name => ['tuning.json', 'wing.project.json'].includes(name))
      )
        message = (await tuningSummary(repo, initial.head, tree)) ?? message;
    }
    // Use Git's normal index exclusion convention. Never remove a lock owned by a different writer.
    const handle = await fs.open(lock, 'wx').catch(() => {
      throw failure('GIT_BUSY', 'Git 正在处理其他任务，请稍后再保存。');
    });
    locked = true;
    await handle.close();
    if (initial.stamp) await fs.copyFile(real, next);
    await git(root, ['update-index', '-z', '--index-info'], { index: next, input: patch });
    await fs.copyFile(next, lock);
    // Freeze the candidate before signing. Edits during the hook or signature remain unstaged.
    await options.verify?.();
    await unchanged(repo, initial);
    const dirty = await git(cwd, ['diff', '--relative', '--name-only', '-z', '--no-ext-diff', '--', '.'], { index });
    if (fields(dirty).some(gamePath)) throw changed();
    const hash = await candidate(repo, initial, tmp, index, message, tree);
    await options.verify?.();
    await unchanged(repo, initial);
    // Compare and swap the original branch, never whichever HEAD another writer might switch to.
    await git(root, [
      'update-ref',
      '--no-deref',
      '-m',
      'commit: ' + message,
      initial.branch,
      hash,
      initial.head ?? '0'.repeat(hash.length)
    ]);
    committed = true;
    await fs.rename(lock, real);
    locked = false;
    const version = (await history(cwd, 1))[0];
    if (!version || version.hash !== hash) throw changed();
    return version;
  } catch (error) {
    if (committed)
      throw failure('GIT_REVIEW', 'Git 已执行提交，但版本或索引未能核实。请先查看 Git 历史和暂存区，避免重复提交。');
    throw error;
  } finally {
    if (locked) await fs.rm(lock, { force: true });
    await fs.rm(tmp, { recursive: true, force: true, maxRetries: 3 });
  }
}

const saving = new Set();

export async function saveGitVersion(dir, options = {}) {
  await options.verify?.();
  const repo = await repository(dir, true);
  if (saving.has(repo.meta)) throw failure('GIT_BUSY', '正在保存版本，请稍后再试。');
  saving.add(repo.meta);
  try {
    const initial = await state(repo);
    const files = await paths(repo);
    const version = files.length ? await commit(repo, initial, options, files) : null;
    if (version) return { created: true, version };
    await unchanged(repo, initial);
    const prior = (await history(repo.cwd, 1))[0];
    await options.verify?.();
    if (!prior) throw failure('GIT_EMPTY', '没有可保存的游戏文件，请核对忽略规则。');
    return { created: false, version: prior };
  } finally {
    saving.delete(repo.meta);
  }
}
