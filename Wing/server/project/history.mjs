// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { bibleWith, revisionCoverage, withAbout } from '../memory-engine.mjs';
import { roadmapBack } from '../step-cards.mjs';
import {
  historicalFormat,
  localDependency,
  readSource,
  snapshotDependency,
  sourceKind,
  sourceLocation
} from './source-files.mjs';
import { projectKey, editorProject } from '../retro-sources.mjs';
import { commitProjectSync, projectBytes, projectJson, readProject } from './commit.mjs';
import { filesBack as keptFilesBack } from './revision-files.mjs';
import { RetroError } from '../retro-project.mjs';

// A former module directory may now belong to a different game. Check the
// live owner before reading the rollback scope, and again after any backup.
function checkSourceTargets(dir, files) {
  const directoryNames = new Map();
  // Libraries and other read-only dependencies must still match. Never replace them on rollback.
  const matches = name => {
    const dependency = snapshotDependency(name);
    if (!dependency && (!name.startsWith('src/') || !(historicalFormat.test(name) || /\.md$/i.test(name))))
      return false;
    const readOnly = dependency || localDependency(name);
    const location = sourceLocation(dir, name, directoryNames, readOnly);
    return readOnly ? location?.info && readSource(location) === files[name] : location;
  };
  if (sourceKind(dir) === 'unavailable' || !Object.keys(files ?? {}).every(matches))
    throw new RetroError(409, 'REVISION_INVALID', '历史源码路径不可用或已属于其他工程，未更改文件。');
}

// A historical source list owns precisely its listed files. No snapshot authorizes clearing an entire src tree.
function checkedSnapshot(memory, project, revision, copy) {
  const rows = memory.getRevisions(project.id).filter(row => row?.revision === revision);
  if (!rows.length) throw new RetroError(404, 'REVISION_NOT_FOUND', '未找到指定历史修订快照');
  const snap = rows[0];
  const files = snap.sourceFiles;
  const modular =
    !!files &&
    typeof files === 'object' &&
    !Array.isArray(files) &&
    typeof files['src/main.ts'] === 'string' &&
    files['src/main.ts'].trim();
  const complete = !files
    ? typeof snap.code === 'string' && snap.code.trim()
    : modular && Object.values(files).every(text => typeof text === 'string' && text.isWellFormed());
  if (
    rows.length !== 1 ||
    !complete ||
    !Array.isArray(snap.tuning?.parameters) ||
    (snap.coverage !== undefined && snap.coverage !== revisionCoverage(snap)) ||
    (snap.kept !== undefined && !memory.revisionFiles(project.id, snap))
  )
    throw new RetroError(409, 'REVISION_INVALID', '历史内容不完整或校验失败，未更改原工程。');
  checkSourceTargets(project.dir, files);
  if (!copy && (!snap.coverage || (!files && projectBytes(project.dir, 'src/main.ts') !== null)))
    throw new RetroError(409, 'REVISION_COPY_REQUIRED', '此历史版本只能在独立副本中查看。');
  return snap;
}

/**
 * What going back to `snap`, a revision of `source`, changes of the game in `target`, the source itself or its copy:
 * `files`, each name with its text then, or null for one to remove, and `record`, what the project's record says of it.
 * Only what the history knows of is removed: the modules, tests and documents another revision brought. `told` is for
 * the creator beforehand: what the revision did not keep and stays as it is, and the steps of theirs that stay.
 */
function filesBack(memory, source, target, snap, copy) {
  const { dir, id } = target;
  const rows = memory.getRevisions(source.id);
  const text = name => projectBytes(dir, name)?.toString('utf8') ?? null;
  const record = JSON.parse(text('wing.project.json'));
  const files = new Map();
  let modules = [];
  if (snap.sourceFiles) {
    for (const [name, content] of Object.entries(snap.sourceFiles))
      if (!localDependency(name) && !snapshotDependency(name)) files.set(name, content);
    files.set('game.mjs', "import './src/main.ts';\n");
    const known = new Set(rows.flatMap(row => Object.keys(row.sourceFiles ?? {})));
    modules = [...known].filter(
      name =>
        name.startsWith('src/') &&
        !Object.hasOwn(snap.sourceFiles, name) &&
        !localDependency(name) &&
        !snapshotDependency(name) &&
        sourceLocation(dir, name)?.info
    );
    for (const name of modules) files.set(name, null);
  } else {
    if (text('src/main.ts') !== null) {
      if (!copy) throw new RetroError(409, 'REVISION_COPY_REQUIRED', '请在副本中恢复旧入口。');
      files.set('src/main.ts', null);
    }
    files.set('game.mjs', snap.code);
  }
  files.set('tuning.json', projectJson(memory.enforcePinsOnTuning(id, snap.tuning).tuningDoc));
  const planned = text('plan.json');
  const remade = Boolean(snap.about) && snap.about.remadeAt !== record.remadeAt;
  // A snapshot with "about" records the generation it belongs to, including a game made without a roadmap.
  // Older snapshots have neither field and can't tell us to remove the current plan.
  const then = snap.roadmap ?? (remade ? { file: null, plan: null } : null);
  const roadmap = then && roadmapBack(then, { file: planned, plan: record.plan }, { remade });
  if (roadmap && (roadmap.file !== null || planned !== null)) files.set('plan.json', roadmap.file);
  const kept = memory.revisionFiles(source.id, snap);
  if (kept) {
    const known = new Set(rows.flatMap(row => Object.keys(row.kept ?? {})));
    for (const [name, content] of keptFilesBack(dir, kept, known, { remade })) files.set(name, content);
  }
  const bible = text('.wing/bible.md');
  if (snap.facts && bible !== null) {
    const next = bibleWith(bible, snap.facts);
    if (next !== bible) files.set('.wing/bible.md', next);
  }
  return {
    files,
    modules,
    // What is built and what is to come: `undefined` leaves the plan out of the record.
    record: { ...withAbout(record, snap.about), ...(roadmap ? { plan: roadmap.plan ?? undefined } : {}) },
    told: {
      // A revision saved by an earlier Wing leaves the game's roadmap, or its other files, as they are.
      ...(!roadmap && planned !== null ? { roadmapStays: true } : {}),
      ...(!kept ? { filesStay: true } : {}),
      ...(roadmap?.added.length ? { stepsAdded: roadmap.added } : {}),
      ...(roadmap?.aside.length ? { stepsAside: roadmap.aside } : {})
    }
  };
}

const named = (files, removed) => [...files.keys()].filter(name => (files.get(name) === null) === removed);

export async function restoreHistory(workspace, memory, id, owner, body) {
  const source = editorProject(workspace, id, owner);
  const sourceKey = projectKey(source);
  const revision = Number(body?.revision);
  const copy = source.isTemplate || body?.copy === true;
  const { snap, scope } = readProject(source.dir, () => {
    const snap = checkedSnapshot(memory, source, revision, copy);
    const { files, told } = filesBack(memory, source, source, snap, true);
    const removed = named(files, true);
    const restored = [...named(files, false), 'wing.project.json'];
    // Bind confirmation to the affected bytes. An unrelated new file never authorizes deleting it.
    const inputs = [...restored, ...removed].map(file => {
      const bytes = projectBytes(source.dir, file);
      return [file, bytes === null ? null : createHash('sha256').update(bytes).digest('hex')];
    });
    const baseline = createHash('sha256')
      .update(JSON.stringify([sourceKey, revisionCoverage(snap), copy, inputs]))
      .digest('hex');
    if (body?.baseline !== undefined && body.baseline !== baseline)
      throw new RetroError(409, 'REVISION_CHANGED', '确认期间工程已更改，请重新核对还原范围。');
    return {
      snap,
      scope: { projectId: id, preview: true, requiresCopy: copy, revision, restored, removed, ...told, baseline }
    };
  });
  if (body?.preview === true) return scope;
  const fork = copy ? await workspace.duplicateProject({ sourceId: id, modular: false }) : null;
  const target = fork ? workspace.requireProject(fork.id) : source;
  const key = projectKey(target);
  const projectId = target.id;
  const dir = target.dir;
  const { changes, modules } = readProject(dir, () => {
    if (fork) checkSourceTargets(dir, snap.sourceFiles);
    const { files, record, modules } = filesBack(memory, source, target, snap, copy);
    const changes = Object.create(null);
    for (const [name, after] of files) changes[name] = { before: projectBytes(dir, name), after };
    changes['wing.project.json'] = {
      before: projectBytes(dir, 'wing.project.json'),
      after: projectJson({ ...record, revision, updatedAt: new Date().toISOString() })
    };
    return { changes, modules };
  });
  const restored = Object.keys(changes);
  const removed = restored.filter(name => changes[name].after === null);
  if (!fork && !(await workspace.snapshotProject(projectId, '恢复历史前'))) throw new Error('无法备份当前工程');
  const receipt = commitProjectSync(dir, {
    kind: 'rollback',
    changes,
    verify: () => {
      editorProject(workspace, id, sourceKey);
      editorProject(workspace, projectId, key);
      if (fork) checkSourceTargets(dir, snap.sourceFiles);
      if (
        revisionCoverage(checkedSnapshot(memory, source, revision, copy)) !== revisionCoverage(snap) ||
        modules.some(name => !sourceLocation(dir, name)?.info)
      )
        throw new RetroError(409, 'REVISION_INVALID', '历史内容已更改。');
    }
  });
  return { projectId, revision, restored, removed, autoForked: !!fork, seq: receipt.seq };
}
