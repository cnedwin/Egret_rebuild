// SPDX-License-Identifier: Apache-2.0
import { projectKey } from './workspace-manager.mjs';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { collectModularSrcFiles } from './memory-engine.mjs';
import { commitProjectSync, projectBytes, projectJson, readProject } from './project/commit.mjs';
import path from 'node:path';
import { projectFile, publicModule, resolveModule, validSegment } from './project-modules.mjs';
import { checkTypeScriptEdit, RetroError } from './retro-project.mjs';
import {
  bundleModularTsProject,
  ENGINE_DECLARATIONS,
  runtimeImports,
  upgradeProjectToModularTs,
  validateTypeScriptSyntax
} from './ts-modular.mjs';

const MiB = 1024 * 1024;
const own = Object.hasOwn;
const fail = (status, code, message, filePath) => {
  throw Object.assign(new RetroError(status, code, message), { filePath });
};
const invalid = file => fail(400, 'MODULE_PATH_INVALID', '请使用当前工程 src 下的 TypeScript 模块。', file);
const conflict = file => fail(409, 'MODULE_NAME_TAKEN', '模块名已使用，请另选名称。', file);

export { projectKey };

export function editorProject(workspace, id, key) {
  if (key !== undefined) {
    const current = workspace.resolveProject(id);
    if (!current || projectKey(current) !== key)
      fail(409, 'PROJECT_CHANGED', '当前工作区已变更，请先保留草稿，再打开原工程。');
  }
  return workspace.requireProject(id);
}

// This action always converts game.mjs, even if another file is open in the editor.
export async function upgradeEditorEntry(workspace, id, owner, body, busy) {
  const entry = 'game.mjs';
  if (!owner || body?.filePath !== entry || typeof body.baseContent !== 'string' || !body.baseContent.isWellFormed())
    fail(400, 'MODULE_BASE_REQUIRED', '请从原工程读取 game.mjs 后再拆分。', entry);
  const original = Buffer.from(body.baseContent);
  const check = (projectId, key) => {
    const project = editorProject(workspace, projectId, key);
    if (busy(projectId)) fail(409, 'PROJECT_BUSY', '请等待当前制作完成后再拆分。');
    if (!projectBytes(project.dir, entry)?.equals(original) || projectBytes(project.dir, 'src/main.ts') !== null)
      fail(409, 'MODULE_STALE', '工程入口已在其他地方更改，请先保留草稿并重新载入。', entry);
    return project;
  };
  const source = editorProject(workspace, id, owner);
  // Stage only the migration inputs. Keep the scaffold's handling of customized tooling files.
  const inputs = ['wing.project.json', 'tsconfig.json', 'types/egret7-wing.d.ts'];
  const prepare = dir => {
    using stage = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'wing-modular-'));
    const files = Object.create(null);
    fs.mkdirSync(path.join(stage.path, 'types'), { recursive: true });
    for (const name of [entry, ...inputs]) {
      const before = name === entry ? original : projectBytes(dir, name);
      if (before !== null) fs.writeFileSync(path.join(stage.path, name), before);
      files[name] = { before, after: before };
    }
    const result = upgradeProjectToModularTs(stage.path);
    const types = ENGINE_DECLARATIONS.map(file => 'types/egret/' + path.basename(file));
    for (const name of [entry, ...result.filesCreated, ...types]) {
      const before = own(files, name) ? files[name].before : projectBytes(dir, name);
      const after = projectBytes(stage.path, name);
      if (name.startsWith('src/')) {
        if (before !== null) conflict(name);
        const check = validateTypeScriptSyntax(name, after.toString('utf8'));
        if (!check.ok) fail(422, 'MODULE_SYNTAX', '拆分后无法编译 ' + name + '，请检查入口。' + check.errors[0], name);
      }
      files[name] = { before, after };
    }
    return { result, files };
  };
  const plan = readProject(source.dir, () => prepare(check(id, owner).dir));
  // The regular template copy already converts the entry. Keep it untouched until checked again.
  const target = await workspace.writableProject(id, undefined, { modular: false });
  const key = target.autoForked ? target.forkedProject.projectKey : owner;
  const verify = () => {
    if (target.autoForked) check(id, owner);
    if (!key || check(target.id, key).isTemplate) fail(409, 'PROJECT_CHANGED', '只能拆分个人工程。');
  };
  verify();
  const { result, files } = target.autoForked ? readProject(target.dir, () => prepare(target.dir)) : plan;
  commitProjectSync(target.dir, { kind: 'upgrade-modular', changes: files, verify });
  return { target, result };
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
  return { files: { [file]: content }, added: new Set(), bases: { [file]: baseContent } };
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
  const bases = Object.fromEntries([...edits, ...renames].map(item => [item.filePath, item.baseContent]));
  return { files, added, bases };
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

// Build the candidate from its own source bytes. A backup or compile failure must precede the first live rename.
function candidateCode(dir, sources, files) {
  if (!sources) return files['game.mjs'] ?? bundleModularTsProject(dir);
  if (!Object.keys(files).some(name => name.startsWith('src/'))) return bundleModularTsProject(dir);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-source-'));
  try {
    for (const [name, content] of Object.entries(sources)) {
      if (!name.startsWith('src/') || !name.split('/').every(validSegment)) invalid(name);
      const target = path.join(temp, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content, { flag: 'wx' });
    }
    return bundleModularTsProject(temp);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}

export function commitSources(target, { files, added, bases = {} }, workspace, memory, bundleFor) {
  const { dir, id } = target;
  const key = projectKey(target);
  const names = Object.keys(files);
  const summary = names.length === 1 ? '编辑模块 ' + names[0] : '更新 TypeScript 工程（' + names.length + ' 个文件）';
  const changes = readProject(dir, () => {
    const entries = Object.create(null);
    const metaBytes = projectBytes(dir, 'wing.project.json');
    const meta = JSON.parse(metaBytes);
    const revision = memory.nextRevision(id, meta.revision);
    const sources = collectModularSrcFiles(dir);
    for (const name of names) {
      const before = projectBytes(dir, name);
      if (added?.has(name) && before !== null) conflict(name);
      if (
        own(bases, name) &&
        !(target.autoForked && name === 'wing.project.json') &&
        (!before || !before.equals(Buffer.from(bases[name])))
      )
        fail(409, 'MODULE_STALE', '文件已在别处修改，请保留草稿。', name);
      if (name === 'wing.project.json') continue;
      entries[name] = { before, after: files[name] };
      if (sources && name.startsWith('src/')) {
        if (files[name] === null) delete sources[name];
        else sources[name] = files[name];
      }
    }
    const submitted = own(files, 'wing.project.json') ? JSON.parse(files['wing.project.json']) : meta;
    const next = { ...submitted, id, revision, updatedAt: new Date().toISOString() };
    if (target.autoForked)
      Object.assign(next, { forkedFrom: meta.forkedFrom, createdAt: meta.createdAt, isTemplate: false });
    const tuning = JSON.parse(files['tuning.json'] ?? projectBytes(dir, 'tuning.json'));
    const code = candidateCode(dir, sources, files);
    const { before, after } = memory.planRevisionSnapshot(id, {
      revision,
      summary,
      code,
      tuning,
      sourceFiles: sources
    });
    entries['.wing/revisions.json'] = { before, after };
    entries['wing.project.json'] = { before: metaBytes, after: projectJson(next) };
    return entries;
  });
  workspace.saveSnapshotBackup(id, summary);
  const { seq } = commitProjectSync(dir, { changes, kind: 'code', verify: () => editorProject(workspace, id, key) });
  const bundle = bundleFor(id);
  const projects = workspace.listCatalog().allProjects;
  return { ok: true, projectId: id, autoForked: target.autoForked, bundle, projects, seq };
}
