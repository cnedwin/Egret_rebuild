// SPDX-License-Identifier: Apache-2.0
import { projectKey } from './workspace-manager.mjs';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { collectModularSrcFiles } from './memory-engine.mjs';
import { commitProjectSync, projectBytes, projectJson, readProject } from './project/commit.mjs';
import path from 'node:path';
import { resolveModule, validSegment } from './project-modules.mjs';
import {
  moduleLimit,
  snapshotDependency,
  codeName,
  editReason,
  editableModule,
  playableEntry,
  sourceEntries,
  sourceKind,
  sourceLocation,
  readSource
} from './project/source-files.mjs';
import { checkTypeScriptEdit, RetroError } from './retro-project.mjs';
import { validTables } from './play-preview.mjs';
import { renameShaderFiles, SHADER_PARAMS_FILE } from './shader-check.mjs';
import {
  bundleModularTsProject,
  ENGINE_DECLARATIONS,
  runtimeDependencies,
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

// A listing never reads code bodies. Revalidate the owner and the exact file
// independently on each open, including after an external rename or old tab.
export function browseCode(workspace, id, key, route, params) {
  if (!key) fail(400, 'PROJECT_KEY_REQUIRED', '请先打开当前工程。');
  const { dir } = editorProject(workspace, id, key);
  const result = readProject(dir, () => {
    if (route === 'code-tree') {
      const kind = sourceKind(dir);
      const files = [];
      for (const { file, info } of sourceEntries(dir, codeName)) {
        const reason = editReason(kind, file, info);
        files.push({ path: file, editable: !reason, reason });
      }
      files.sort((a, b) => a.path.localeCompare(b.path));
      return { projectKey: key, files };
    }
    const file = params.get('path');
    const target = params.getAll('path').length === 1 && codeName.test(file) && sourceLocation(dir, file);
    if (!target?.info) fail(400, 'MODULE_PATH_INVALID', '请选择当前工程中的源文件。');
    if (target.info.size > moduleLimit) fail(413, 'MODULE_TOO_LARGE', '文件超过 4 MiB，请在外部编辑器查看。');
    const content = readSource(target);
    if (content === null) fail(409, 'MODULE_STALE', '文件已变化或不是有效的 UTF-8 源码，请重新读取。');
    return { projectKey: key, path: file, content };
  });
  editorProject(workspace, id, key);
  return result;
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
    const result = upgradeProjectToModularTs(stage.path, null, dir);
    const types = ENGINE_DECLARATIONS.map(file => 'types/egret/' + path.basename(file));
    for (const name of [entry, ...result.filesCreated, ...types]) {
      const before = own(files, name) ? files[name].before : projectBytes(dir, name);
      const after = projectBytes(stage.path, name);
      if (name.startsWith('src/') && before !== null) conflict(name);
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
  workspace.saveSnapshotBackup(target.id, '拆分为多模块 TypeScript 前');
  commitProjectSync(target.dir, { kind: 'upgrade-modular', changes: files, verify });
  return { target, result };
}

function safePath(dir, file) {
  const target = editableModule(file) && sourceLocation(dir, file);
  if (!target || target.info?.size > moduleLimit) invalid(file);
  return target.info;
}

function check(project, item, existing, saving) {
  const file = item?.filePath;
  if (existing) {
    if (!safePath(project.dir, file)) invalid(file);
    try {
      checkTypeScriptEdit(project, item, saving);
    } catch (error) {
      throw Object.assign(error, { filePath: file });
    }
  } else {
    if (safePath(project.dir, file)) conflict(file);
    if (typeof item.content !== 'string') fail(400, 'MODULE_CONTENT_INVALID', '请提供完整的模块内容。', file);
    if (Buffer.byteLength(item.content) > moduleLimit) fail(413, 'MODULE_TOO_LARGE', '单个模块不能超过 4 MiB。', file);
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
    const candidate = { ...files };
    // An authored startup bridge and its helpers are read-only callers too.
    if (playableEntry(dir) === 'game.mjs') {
      const bridge = sourceLocation(dir, 'game.mjs');
      const code = bridge?.info && readSource(bridge);
      if (typeof code !== 'string') fail(409, 'MODULE_STALE', '无法核对启动模块，请重新读取。', 'game.mjs');
      candidate['game.mjs'] = code;
      validate('game.mjs', code, true);
    }
    for (const { file, absolute } of sourceEntries(dir, /\.(?:[cm]?js|tsx?)$/i, true)) {
      if (own(files, file) || /\.d\.ts$/i.test(file)) continue;
      const content = fs.readFileSync(absolute, 'utf8');
      candidate[file] = content;
      validate(file, content, true);
    }
    for (const [file, content] of runtimeDependencies(dir, candidate)) validate(file, content, true);
  }
}

/** The professional file tree also includes configuration and documentation.
 * Restrict those saves to existing visible files and the exact revision read by the editor. */
export function planProfessionalFile(project, body) {
  const { filePath: file, content, baseContent } = body;
  if (typeof file !== 'string') invalid(file);
  if (editableModule(file)) return planSources(project, { edits: [body] });
  const target = sourceLocation(project.dir, file);
  if (
    !target?.info ||
    (!/\.(?:json|md)$/i.test(file) && (file !== 'game.mjs' || editReason(sourceKind(project.dir), file, target.info)))
  )
    fail(400, 'MODULE_PATH_INVALID', '请选择当前工程文件树中的可编辑文件。', file);
  if (typeof content !== 'string' || typeof baseContent !== 'string')
    fail(400, 'MODULE_CONTENT_INVALID', '请提供完整的文件内容。', file);
  if (file === 'game.mjs' && Buffer.byteLength(content) > moduleLimit)
    fail(413, 'MODULE_TOO_LARGE', '单个模块不能超过 4 MiB。', file);
  if (fs.readFileSync(target.absolute, 'utf8') !== baseContent)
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
    if (file === 'tables.json' && !validTables(parsed))
      fail(400, 'TABLES_INVALID', '请提交有效的配表，每张表需要一组数据行。大编号请用字符串。', file);
  }
  return { files: { [file]: content }, added: new Set(), bases: { [file]: baseContent } };
}

// Older clients supplied only a path and text. Apply the same permission
// checks and pin the observed bytes, including for an existing legacy entry.
export function planCompatibleFile(project, body) {
  const { filePath: file, content } = body;
  if (typeof file !== 'string' || typeof content !== 'string') invalid(file);
  const target = sourceLocation(project.dir, file);
  if (!target) invalid(file);
  if (target.missing) return planSources(project, { creates: [body] });
  if (!/\.(?:json|md)$/i.test(file) && editReason(sourceKind(project.dir), file, target.info)) invalid(file);
  return planProfessionalFile(project, { ...body, baseContent: fs.readFileSync(target.absolute, 'utf8') });
}

/** All preconditions are checked against the original names before a template can fork. */
export function planSources(project, body) {
  const { edits = [], creates = [], renames = [] } = body ?? {};
  const { dir } = project;
  if (
    ![edits, creates, renames].every(Array.isArray) ||
    (!edits.length && !creates.length && !renames.length) ||
    edits.length + creates.length + renames.length > 256 ||
    sourceKind(dir) !== 'modular'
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
  return { files, added, bases, moves: new Map(renames.map(move => [move.filePath, move.to])) };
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
    sourceKind(project.dir) !== 'modular'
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
export function candidateCode(dir, sources, files) {
  if (!sources) return files['game.mjs'] ?? bundleModularTsProject(dir);
  if (!Object.keys(files).some(name => name.startsWith('src/'))) return bundleModularTsProject(dir);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-source-'));
  try {
    for (const [name, content] of Object.entries(sources)) {
      if ((!name.startsWith('src/') && !snapshotDependency(name)) || !name.split('/').every(validSegment))
        invalid(name);
      const target = path.join(temp, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content, { flag: 'wx' });
    }
    return bundleModularTsProject(temp);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}

export function commitSources(target, { files, added, bases = {}, moves }, workspace, memory, bundleFor) {
  const { dir, id } = target;
  const key = target.autoForked ? target.forkedProject.projectKey : projectKey(target);
  const names = Object.keys(files);
  const kind = own(files, 'game.mjs') ? 'single' : names.some(editableModule) ? 'modular' : sourceKind(dir);
  // The byte baseline cannot see a new nested project or a switch of entry.
  // Check the actual destination before reading it and again inside both commit phases.
  const verify = () => {
    editorProject(workspace, id, key);
    if (kind === 'unavailable' || sourceKind(dir) !== kind)
      fail(409, 'MODULE_STALE', '工程入口已变化，请保留草稿后重新读取工程。', names[0]);
    const directoryNames = new Map();
    for (const name of names) {
      const location = sourceLocation(dir, name, directoryNames);
      if (!location || (location.missing && !added?.has(name)))
        fail(409, 'MODULE_STALE', '文件路径已变化或已属于其他工程，请保留草稿。', name);
      if (added?.has(name) && location.info) conflict(name);
    }
  };
  const summary = names.length === 1 ? '编辑模块 ' + names[0] : '更新 TypeScript 工程（' + names.length + ' 个文件）';
  const changes = readProject(dir, () => {
    verify();
    const entries = Object.create(null);
    const metaBytes = projectBytes(dir, 'wing.project.json');
    const meta = JSON.parse(metaBytes);
    const revision = memory.nextRevision(id, meta.revision);
    // What objects wear and the values of shaders name a shader by its file.
    const named = Object.create(null);
    for (const name of moves?.size ? [SHADER_PARAMS_FILE, 'layout.json'] : []) {
      const before = projectBytes(dir, name),
        after = before && renameShaderFiles(name, before.toString('utf8'), moves);
      if (after) [entries[name], named[name]] = [{ before, after }, after];
    }
    const { [SHADER_PARAMS_FILE]: values } = named;
    const sources = collectModularSrcFiles(dir, values ? { ...files, [SHADER_PARAMS_FILE]: values } : files);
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
      sourceFiles: sources,
      changes: entries,
      project: next
    });
    entries['.wing/revisions.json'] = { before, after };
    entries['wing.project.json'] = { before: metaBytes, after: projectJson(next) };
    return entries;
  });
  workspace.saveSnapshotBackup(id, summary);
  const { seq } = commitProjectSync(dir, { changes, kind: 'code', verify });
  const bundle = bundleFor(id);
  const projects = workspace.listCatalog().allProjects;
  return { ok: true, projectId: id, autoForked: target.autoForked, bundle, projects, seq };
}
