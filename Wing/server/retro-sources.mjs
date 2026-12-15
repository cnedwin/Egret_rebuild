// SPDX-License-Identifier: Apache-2.0
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { projectFile, publicModule, resolveModule, validSegment } from './project-modules.mjs';
import { checkTypeScriptEdit, RetroError } from './retro-project.mjs';
import { bundleModularTsProject, runtimeImports, validateTypeScriptSyntax } from './ts-modular.mjs';

const MiB = 1024 * 1024;
const own = Object.hasOwn;
const fail = (status, code, message, filePath) => {
  throw Object.assign(new RetroError(status, code, message), { filePath });
};
const invalid = file => fail(400, 'MODULE_PATH_INVALID', '请使用当前工程 src 下的 TypeScript 模块。', file);
const conflict = file => fail(409, 'MODULE_NAME_TAKEN', '模块名已使用，请另选名称。', file);

/** An editor follows one physical project across server restarts, never another folder with the same ID. */
export function projectKey(project) {
  const dir = fs.realpathSync.native(project.dir);
  const { dev, ino } = fs.statSync(dir, { bigint: true });
  return createHash('sha256')
    .update(JSON.stringify([project.id, dir, String(dev), String(ino)]))
    .digest('hex');
}

export function editorProject(workspace, id, key) {
  if (key !== undefined) {
    const current = workspace.resolveProject(id);
    if (!current || projectKey(current) !== key)
      fail(409, 'PROJECT_CHANGED', '当前工作区已变更，请先保留草稿，再打开原工程。');
  }
  return workspace.requireProject(id);
}

function safePath(dir, file) {
  const parts = typeof file === 'string' && file.split('/');
  if (
    !parts ||
    parts[0] !== 'src' ||
    !file.endsWith('.ts') ||
    /\.d\.ts$/i.test(file) ||
    parts.some(p => !validSegment(p) || /^(?:private|node_modules|backups|assets)$/i.test(p))
  )
    invalid(file);
  let parent = dir;
  for (const part of parts.slice(0, -1)) {
    parent = path.join(parent, part);
    const stat = fs.lstatSync(parent, { throwIfNoEntry: false });
    if (stat && (!stat.isDirectory() || fs.existsSync(path.join(parent, 'wing.project.json')))) invalid(file);
  }
  return fs.lstatSync(path.join(dir, file), { throwIfNoEntry: false });
}

function check(project, item, existing, saving) {
  const file = item?.filePath;
  if (existing) {
    try {
      checkTypeScriptEdit(project, item, saving);
    } catch (error) {
      throw Object.assign(error, { filePath: file });
    }
  } else {
    if (safePath(project.dir, file)) conflict(file);
    if (typeof item.content !== 'string') fail(400, 'MODULE_CONTENT_INVALID', '请提供完整的模块内容。', file);
    if (Buffer.byteLength(item.content) > 4 * MiB) fail(413, 'MODULE_TOO_LARGE', '单个模块不能超过 4 MiB。', file);
    const check = validateTypeScriptSyntax(file, item.content);
    if (!check.ok) fail(400, 'MODULE_SYNTAX', 'TypeScript 语法错误 ' + check.errors[0], file);
  }
}

function checkImports(dir, files) {
  const moves = Object.values(files).includes(null);
  const validate = (file, content, movedOnly = false) => {
    for (const spec of runtimeImports(file, content)) {
      if (!/^\.\.?\//.test(spec)) continue;
      // A short import must not silently fall back from ui.ts to ui/index.ts after a move.
      const old = moves && resolveModule(dir, file, spec);
      const lost = old && files[old.file] === null;
      if (lost || (!movedOnly && !resolveModule(dir, file, spec, files)))
        fail(400, 'MODULE_IMPORT', '无法解析模块 ' + file + ' 引用的 ' + spec + '，请检查文件或更新导入。', file);
    }
  };
  for (const [file, source] of Object.entries(files)) if (source !== null) validate(file, source);
  // A move also needs a consistent graph for callers outside the submitted patch.
  if (moves) {
    const src = path.join(dir, 'src');
    for (const item of fs.readdirSync(src, { recursive: true, withFileTypes: true })) {
      if (!item.isFile() || !/\.(?:[cm]?js|tsx?)$/.test(item.name)) continue;
      const file = path.relative(dir, path.join(item.parentPath, item.name)).split(path.sep).join('/');
      if (own(files, file)) continue;
      const target = publicModule(dir, file);
      if (target) validate(file, fs.readFileSync(target, 'utf8'), true);
    }
  }
}

/** The professional file tree also includes configuration and documentation.
 * Restrict those saves to existing visible files and the exact revision read by the editor. */
export function planProfessionalFile(project, body) {
  const { filePath: file, content, baseContent } = body;
  if (typeof file !== 'string') invalid(file);
  if (/^src\/.+\.ts$/.test(file) && !/\.d\.ts$/i.test(file)) return planSources(project, { edits: [body] });
  const segments = file.split('/');
  const existing =
    segments.every(p => validSegment(p) && !['node_modules', 'assets'].includes(p)) &&
    !file.startsWith('types/egret/') &&
    /\.(?:ts|mjs|js|json|md)$/i.test(file) &&
    projectFile(project.dir, file);
  if (!existing || fs.statSync(existing).nlink !== 1)
    fail(400, 'MODULE_PATH_INVALID', '请选择当前工程文件树中的文件。', file);
  if (typeof content !== 'string' || typeof baseContent !== 'string')
    fail(400, 'MODULE_CONTENT_INVALID', '请提供完整的文件内容。', file);
  if (fs.readFileSync(existing, 'utf8') !== baseContent)
    fail(409, 'MODULE_STALE', '文件已在别处修改。请保留草稿后重新读取该文件。', file);
  if (file.endsWith('.json') && file !== 'tsconfig.json') {
    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      fail(400, 'MODULE_CONTENT_INVALID', '请检查 JSON 语法。', file);
    }
    if (file === 'wing.project.json' && parsed?.id !== project.id)
      fail(400, 'MODULE_CONTENT_INVALID', '不能通过文件编辑更改工程标识。', file);
  }
  return { files: { [file]: content }, added: new Set() };
}

/** All preconditions are checked against the original names before a template can fork. */
export function planSources(project, body) {
  const { edits = [], creates = [], renames = [] } = body ?? {};
  const { dir } = project;
  if (
    ![edits, creates, renames].every(Array.isArray) ||
    (!edits.length && !creates.length && !renames.length) ||
    edits.length + creates.length + renames.length > 256 ||
    !publicModule(dir, 'src/main.ts')
  )
    invalid();
  const files = Object.create(null);
  const added = new Set();
  for (const edit of edits) {
    check(project, edit, true, true);
    if (own(files, edit.filePath)) conflict(edit.filePath);
    files[edit.filePath] = edit.content;
  }
  for (const move of renames) {
    const file = move?.filePath;
    if (file === 'src/main.ts' || files[file] === null) invalid(file);
    if (safePath(dir, move?.to)) conflict(move.to);
    check(project, { ...move, content: files[file] ?? move?.baseContent }, true, true);
    if (own(files, move.to)) conflict(move.to);
    files[move.to] = files[file] ?? move.baseContent;
    files[file] = null;
    added.add(move.to);
  }
  for (const item of creates) {
    check(project, item, false, true);
    if (own(files, item.filePath)) conflict(item.filePath);
    files[item.filePath] = item.content;
    added.add(item.filePath);
  }
  for (const file of added) {
    for (let p = path.posix.dirname(file); p !== '.'; p = path.posix.dirname(p)) if (added.has(p)) conflict(file);
  }
  checkImports(dir, files);
  return { files, added };
}

/** Preview overlays stay in memory. An editor with an explicit ID never loses
 * its active frame because another project was compiled several times. */
export function createDraft(drafts, project, body) {
  const { editorId, keepAlive, files: others = [], removed = [] } = body ?? {};
  if (
    !body ||
    !Array.isArray(others) ||
    !Array.isArray(removed) ||
    others.length + removed.length > 255 ||
    (editorId !== undefined && (typeof editorId !== 'string' || !editorId || editorId.length > 128)) ||
    !publicModule(project.dir, 'src/main.ts')
  )
    invalid();
  const files = Object.create(null);
  const breakpoints = Object.create(null);
  let size = 0;
  for (const row of [...others, body]) {
    const file = row?.filePath;
    if (own(files, file) && row === body && files[file] === row.content) continue;
    if (own(files, file)) conflict(file);
    const existing = safePath(project.dir, file);
    if (!existing && row === body && !body.create) invalid(file);
    check(project, row, Boolean(existing), false);
    if (row.breakpoints !== undefined) {
      const list = row.breakpoints;
      if (!Array.isArray(list) || list.length > 512 || list.some(n => !Number.isSafeInteger(n) || n <= 0))
        fail(400, 'BREAKPOINT_INVALID', '请指定有效的断点行号，每个模块最多 512 个。', file);
      breakpoints[file] = list;
    }
    files[file] = row.content;
    size += Buffer.byteLength(row.content);
  }
  for (const file of removed) {
    if (file === 'src/main.ts' || own(files, file) || !safePath(project.dir, file)?.isFile()) invalid(file);
    files[file] = null;
  }
  if (size > 12 * MiB) fail(413, 'MODULE_TOO_LARGE', '预览内容过大，请先保存部分模块。');
  checkImports(project.dir, files);
  const key = projectKey(project);
  const deleted = new Set();
  let bytes = size;
  const same = [];
  for (const [id, draft] of drafts) {
    bytes += draft.size;
    if (editorId && draft.editorId === editorId && draft.key === key) same.push(id);
  }
  // One active and one incoming frame per editor. Older clients use a shared FIFO.
  const evict = id => {
    deleted.add(id);
    bytes -= drafts.get(id).size;
  };
  // A candidate can compile but fail at startup. Only the editor knows which frame still plays.
  const active = same.includes(keepAlive) ? keepAlive : same.at(-1);
  for (const id of same) if (id !== active) evict(id);
  const full = () => drafts.size - deleted.size >= 8 || bytes > 32 * MiB;
  for (const [id, draft] of drafts) if (full() && !draft.editorId) evict(id);
  if (full() && active && active !== keepAlive) evict(active);
  if (full()) fail(429, 'PREVIEW_BUSY', '正在预览的工程过多，请关闭暂时不用的预览。');
  for (const id of deleted) drafts.delete(id);
  const alias = 'retro-ts-' + randomUUID();
  drafts.set(alias, {
    projectId: project.id,
    key,
    dir: fs.realpathSync.native(project.dir),
    files,
    size,
    editorId,
    breakpoints
  });
  return alias;
}

function replace(file, content, mode) {
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, content, { flag: 'wx', mode });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

/** All work here is synchronous: no other request can observe a partial group.
 * Keep exact originals until the saved revision, response bundle and backup exist. */
export function commitSources(target, { files, added }, workspace, memory, bundleFor) {
  const { dir, id } = target;
  const before = new Map();
  const made = [];
  function remember(file) {
    if (before.has(file)) return;
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (stat && !stat.isFile()) invalid(path.relative(dir, file));
    before.set(file, stat ? { bytes: fs.readFileSync(file), mode: stat.mode } : null);
  }
  const names = Object.keys(files);
  const summary = names.length === 1 ? '编辑模块 ' + names[0] : '更新 TypeScript 工程（' + names.length + ' 个文件）';
  try {
    const manifest = path.join(dir, 'wing.project.json');
    const wing = path.join(dir, '.wing');
    if (fs.lstatSync(wing, { throwIfNoEntry: false })?.isSymbolicLink()) invalid();
    remember(manifest);
    const meta = JSON.parse(before.get(manifest).bytes.toString('utf8'));
    const submitted = own(files, 'wing.project.json') ? JSON.parse(files['wing.project.json']) : meta;
    const revision = memory.nextRevision(id, meta.revision);
    for (const [name, content] of Object.entries(files)) {
      if (name === 'wing.project.json') continue;
      const file = path.join(dir, name);
      if (added.has(name) && fs.lstatSync(file, { throwIfNoEntry: false })) conflict(name);
      remember(file);
      if (content === null) fs.unlinkSync(file);
      else {
        // Walk the validated project-relative components once. A recursive
        // mkdir can return a Windows namespaced path. Walking up to that
        // spelling from an ordinary drive path would never leave the root.
        let parent = dir;
        for (const part of name.split('/').slice(0, -1)) {
          parent = path.join(parent, part);
          const stat = fs.lstatSync(parent, { throwIfNoEntry: false });
          if (stat) {
            if (!stat.isDirectory()) invalid(name);
            continue;
          }
          fs.mkdirSync(parent);
          made.push(parent);
        }
        replace(file, content, before.get(file)?.mode);
      }
    }
    const next = { ...submitted, id, revision, updatedAt: new Date().toISOString() };
    if (target.autoForked)
      Object.assign(next, { forkedFrom: meta.forkedFrom, createdAt: meta.createdAt, isTemplate: false });
    const tuning = JSON.parse(fs.readFileSync(path.join(dir, 'tuning.json'), 'utf8'));
    replace(manifest, JSON.stringify(next, null, 2) + '\n', before.get(manifest).mode);
    remember(path.join(wing, 'revisions.json'));
    memory.saveRevisionSnapshot(id, { revision, summary, code: bundleModularTsProject(dir), tuning });
    const bundle = bundleFor(id);
    workspace.saveSnapshotBackup(id, summary);
    const projects = workspace.listCatalog().allProjects;
    bundle.project.backupCount = projects.find(p => p.id === id)?.backupCount ?? bundle.project.backupCount;
    return { ok: true, projectId: id, autoForked: target.autoForked, bundle, projects };
  } catch (error) {
    if (target.autoForked) {
      // The fresh copy has never been handed to a client. The source remains untouched.
      fs.rmSync(dir, { recursive: true, force: true });
    } else {
      const failed = [];
      for (const [file, old] of [...before].reverse()) {
        try {
          if (old) replace(file, old.bytes, old.mode);
          else fs.rmSync(file, { force: true });
        } catch {
          failed.push(path.relative(dir, file));
        }
      }
      for (const directory of made.reverse()) {
        try {
          fs.rmdirSync(directory);
        } catch {}
      }
      if (failed.length) fail(500, 'MODULE_RECOVERY', '保存失败，以下文件需要核对：' + failed.join('、'));
    }
    throw error;
  }
}
