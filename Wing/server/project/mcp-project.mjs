// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { collectModularSrcFiles } from '../memory-engine.mjs';
import { resolveModule, staticImports } from '../project-modules.mjs';
import { candidateCode, editorProject, planSources, projectKey } from '../retro-sources.mjs';
import { agentChange, commitAgentEdit } from './agent-undo.mjs';
import { projectBytes, projectJson, readProject } from './commit.mjs';
import {
  archivedWebEntry,
  editableModule,
  localDependency,
  moduleLimit,
  readSource,
  sourceLocation
} from './source-files.mjs';

const main = 'src/main.ts';
const legacy = 'game.mjs';
const fail = (code, message) => {
  throw Object.assign(new Error(message), { code });
};
const conflict = () =>
  fail(
    'PROJECT_CONFLICT',
    'Read the project again with wing_get_project and pass its baseVersion. 请重新读取工程并带上当前版本。'
  );
const badPath = () => fail('MODULE_PATH_INVALID', 'Choose a file listed in editableFiles. 请选择可编辑的源文件。');

// The revision covers the editable project, even for a one-file read. A change to an imported module
// outside Wing may leave both the project metadata and the bridge unchanged.
function inputs(project, imports) {
  const { dir } = project;
  const meta = projectBytes(dir, 'wing.project.json');
  const tuningBytes = projectBytes(dir, 'tuning.json');
  const code = projectBytes(dir, legacy);
  const pins = projectBytes(dir, '.wing/pins.json');
  const modules = collectModularSrcFiles(dir, {}, imports);
  const files = modules ? Object.keys(modules).sort() : [];
  const digest = createHash('sha256');
  for (const data of [tuningBytes, code, pins]) {
    digest.update(String(data?.length ?? -1) + ':');
    if (data) digest.update(data);
  }
  for (const file of files) {
    const text = modules[file];
    digest.update(JSON.stringify([file, Buffer.byteLength(text)])).update(text);
  }
  const contentVersion = digest.digest('hex');
  const baseVersion = createHash('sha256')
    .update(projectKey(project))
    .update(contentVersion)
    .update(meta)
    .digest('hex');
  const editableFiles = modules
    ? files.filter(
        file => editableModule(file) && !localDependency(file) && Buffer.byteLength(modules[file]) <= moduleLimit
      )
    : [legacy];
  return {
    baseVersion,
    contentVersion,
    entry: modules ? main : legacy,
    editableFiles,
    modules,
    code,
    meta,
    tuningBytes,
    project: JSON.parse(meta),
    tuning: JSON.parse(tuningBytes)
  };
}

// Keep one MCP exchange within the same source budget as an interactive editor preview.
function checkSize(texts) {
  let remaining = 12 * 1024 * 1024;
  for (const text of texts) {
    if (typeof text === 'string' && (remaining -= Buffer.byteLength(text)) < 0)
      fail('MODULE_TOO_LARGE', 'Request fewer modules at a time (12 MiB). 请一次处理不超过 12 MiB 的模块。');
  }
}

function readSources(dir, base, paths = [base.entry]) {
  if (!Array.isArray(paths) || paths.length > 256 || paths.some(file => !base.editableFiles.includes(file))) badPath();
  if (!base.modules) return { gameMjs: base.code.toString('utf8') };
  // A captured revision can contain dependencies that are not editable. Recheck the
  // selected paths with the editor's ownership and exact-file read before sending code.
  const selected = [...new Set(paths)];
  checkSize(selected.map(file => base.modules[file]));
  const names = new Map();
  return {
    sourceFiles: Object.fromEntries(
      selected.map(file => {
        const target = sourceLocation(dir, file, names);
        if (!target?.info || target.info.size > moduleLimit || readSource(target) !== base.modules[file]) conflict();
        return [file, base.modules[file]];
      })
    )
  };
}

const invalidTuning = () =>
  fail('TUNING_INVALID', 'Check the keys, bounds and steps in tuning.parameters. 请核对参数名、取值范围和步长。');

function checkValue(parameter, value) {
  if (typeof parameter.value !== 'number') {
    if (typeof value !== typeof parameter.value) invalidTuning();
    return;
  }
  const { min, max, step } = parameter;
  if (
    !Number.isFinite(value) ||
    (min !== undefined && (!Number.isFinite(min) || value < min)) ||
    (max !== undefined && (!Number.isFinite(max) || value > max))
  )
    invalidTuning();
  if (step !== undefined) {
    if (!Number.isFinite(step) || step <= 0) invalidTuning();
    const offset = (value - (min ?? 0)) / step;
    if (!Number.isFinite(offset) || Math.abs(offset - Math.round(offset)) > 1e-7) invalidTuning();
  }
}

function tuningEdit(tuning, writing, args) {
  if (writing && args.tuning === undefined) return tuning;
  const parameters = tuning.parameters ?? [];
  const known = new Map(parameters.map(p => [p.key, p]));
  let next = args.tuning;
  if (!writing) {
    const { values } = args;
    if (!values || typeof values !== 'object' || Array.isArray(values) || !Object.keys(values).length) invalidTuning();
    if (Object.keys(values).some(key => !known.has(key))) invalidTuning();
    next = {
      ...tuning,
      parameters: parameters.map(p => (Object.hasOwn(values, p.key) ? { ...p, value: values[p.key] } : p))
    };
  }
  if (!Array.isArray(next?.parameters)) invalidTuning();
  const seen = new Set();
  for (const p of next.parameters) {
    if (typeof p?.key !== 'string' || !p.key || seen.has(p.key) || !Object.hasOwn(p, 'value')) invalidTuning();
    seen.add(p.key);
    const previous = known.get(p.key);
    // A pre-existing value may be a ratio computed before a slider step was chosen.
    const sameValue = previous && p.value === previous.value;
    if (sameValue && p.min === previous.min && p.max === previous.max && p.step === previous.step) continue;
    // Changing a number and its advertised limits together must not bypass the original range.
    if (previous && !sameValue) checkValue(previous, p.value);
    if (writing) checkValue(p, p.value);
  }
  return next;
}

function planCode(project, base, args) {
  if (!base.modules) {
    if (typeof args.gameMjs !== 'string' || args.sourceFiles !== undefined)
      fail('GAME_ENTRY_REQUIRED', 'Supply gameMjs for a single-file project. 单文件工程请传入 gameMjs。');
    return { [legacy]: args.gameMjs };
  }
  if (
    args.gameMjs !== undefined ||
    !args.sourceFiles ||
    typeof args.sourceFiles !== 'object' ||
    Array.isArray(args.sourceFiles)
  )
    fail(
      'MODULE_ENTRY_REQUIRED',
      'Read src/main.ts with wing_get_project and send sourceFiles with baseVersion. 请编辑 TypeScript 源文件，game.mjs 是启动桥接文件。'
    );
  // Earlier clients could overwrite the bridge with an unrelated game. Preserve that file and
  // keep the source readable for recovery, but do not claim a stage edit the player cannot load.
  const linked =
    base.code &&
    staticImports(base.code.toString('utf8')).some(
      spec => resolveModule(project.dir, legacy, spec, base.modules, true)?.file === main
    );
  if (!linked && !archivedWebEntry(project.dir))
    fail(
      'MODULE_BRIDGE_INVALID',
      "Back up game.mjs and restore its import of './src/main.ts' before editing. 请备份 game.mjs 并恢复它对 ./src/main.ts 的导入。"
    );
  checkSize(Object.values(args.sourceFiles));
  const edits = Object.entries(args.sourceFiles).map(([filePath, content]) => {
    if (!base.editableFiles.includes(filePath)) badPath();
    if (typeof content !== 'string' || !content.isWellFormed() || (filePath === main && !content.trim()))
      fail('MODULE_CONTENT_INVALID', 'Supply complete TypeScript source. 请提供完整的 TypeScript 源码。');
    return { filePath, content, baseContent: base.modules[filePath] };
  });
  return planSources(project, { edits }).files;
}

export async function projectTool(name, args, { workspace, memory, ensureWritableTarget, onProjectMutated }) {
  const source = workspace.requireProject(args.projectId);
  const sourceKey = projectKey(source);
  const imports = new Map();
  const initial = readProject(source.dir, () => {
    editorProject(workspace, source.id, sourceKey);
    const base = inputs(source, imports);
    if (name !== 'wing_get_project') return base;
    const { project, tuning, baseVersion, entry, editableFiles } = base;
    return {
      project,
      tuning,
      entry,
      editableFiles,
      baseVersion,
      ...readSources(source.dir, base, args.paths),
      memoryBrief: memory.buildAgentMemoryBrief(source.id)
    };
  });
  if (name === 'wing_get_project') return initial;
  const writing = name === 'wing_write_game';
  if (args.baseVersion !== undefined && args.baseVersion !== initial.baseVersion) conflict();
  // Reject bridge-only and invalid edits before making a copy. Keep legacy JS as JS even on hosts
  // where a normal copy would upgrade it to TypeScript while the request was in flight.
  const files = writing ? planCode(source, initial, args) : {};
  if (initial.modules && !args.baseVersion) conflict();
  const patch = tuningEdit(initial.tuning, writing, args);
  const { tuningDoc, protectedKeys } = memory.enforcePinsOnTuning(source.id, patch);
  // An older pin may restore only the value, leaving newly supplied limits in place.
  if (protectedKeys.length) tuningEdit(initial.tuning, true, { tuning: tuningDoc });
  const changedFiles = Object.keys(files).filter(
    file => files[file] !== (initial.modules ? initial.modules[file] : initial.code.toString('utf8'))
  );
  if (!changedFiles.length && JSON.stringify(tuningDoc) === JSON.stringify(initial.tuning)) {
    return {
      ok: true,
      unchanged: true,
      projectId: source.id,
      entry: initial.entry,
      autoForked: false,
      protectedKeys,
      changedFiles,
      ...(writing ? { revision: initial.project.revision } : { tuning: tuningDoc })
    };
  }
  // An edit can introduce new runtime dependencies. Check these before a template
  // copy, and require the same candidate graph when the write actually commits.
  const sourceFiles = writing && initial.modules ? collectModularSrcFiles(source.dir, files, imports) : null;
  const target = await ensureWritableTarget(args.projectId, initial.modules ? undefined : { modular: false });
  const { id: projectId, dir, autoForked } = target;
  const key = projectKey(target);
  const base = autoForked ? readProject(dir, () => inputs(target, imports)) : initial;
  if (base.contentVersion !== initial.contentVersion) conflict();
  const changes = { 'tuning.json': { before: base.tuningBytes, after: projectJson(tuningDoc) } };
  let revision;
  if (writing) {
    revision = memory.nextRevision(projectId, base.project.revision);
    const next = { ...base.project, revision, updatedAt: new Date().toISOString() };
    const code = candidateCode(dir, sourceFiles, files);
    const { before, after } = memory.planRevisionSnapshot(projectId, {
      revision,
      summary: args.summary || 'MCP 写入修订 r' + revision,
      code,
      sourceFiles,
      tuning: tuningDoc,
      project: next
    });
    for (const [file, content] of Object.entries(files))
      changes[file] = { before: base.modules ? base.modules[file] : base.code, after: content };
    changes['.wing/revisions.json'] = { before, after };
    changes['wing.project.json'] = { before: base.meta, after: projectJson(next) };
  }
  const receipt = commitAgentEdit(dir, {
    kind: writing ? 'code' : 'tuning',
    changes,
    verify: () => {
      const original = editorProject(workspace, source.id, sourceKey);
      const current = editorProject(workspace, projectId, key);
      if (
        inputs(current, imports).baseVersion !== base.baseVersion ||
        (autoForked && inputs(original, imports).baseVersion !== initial.baseVersion) ||
        (sourceFiles && !isDeepStrictEqual(sourceFiles, collectModularSrcFiles(dir, files, imports)))
      )
        conflict();
    }
  });
  if (writing) onProjectMutated?.(projectId, 'code-updated');
  else onProjectMutated?.(projectId, 'tuning-updated', tuningDoc);
  const undo = agentChange(dir);
  return {
    ok: true,
    projectId,
    autoForked,
    protectedKeys,
    seq: receipt.seq,
    entry: base.entry,
    agentChange: undo?.seq === receipt.seq ? undo : null,
    ...(writing ? { revision, changedFiles } : { tuning: tuningDoc })
  };
}
