// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { revisionCoverage } from '../memory-engine.mjs';
import { validSegment } from '../project-modules.mjs';
import { projectKey, editorProject } from '../retro-sources.mjs';
import { commitProjectSync, projectBytes, projectJson, readProject } from './commit.mjs';
import { RetroError } from '../retro-project.mjs';

// A historical source list owns precisely its listed files. No snapshot authorizes clearing an entire src tree.
function checkedSnapshot(memory, project, revision, copy) {
  const rows = memory.getRevisions(project.id).filter((row) => row?.revision === revision);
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
    : modular &&
      Object.entries(files).every(
        ([name, text]) =>
          name.startsWith('src/') &&
          name.split('/').every(validSegment) &&
          typeof text === 'string' &&
          text.isWellFormed()
      );
  if (
    rows.length !== 1 ||
    !complete ||
    !Array.isArray(snap.tuning?.parameters) ||
    (snap.coverage !== undefined && snap.coverage !== revisionCoverage(snap))
  )
    throw new RetroError(409, 'REVISION_INVALID', '历史内容不完整或校验失败，未更改原工程。');
  if (!copy && (!snap.coverage || (!files && projectBytes(project.dir, 'src/main.ts') !== null)))
    throw new RetroError(409, 'REVISION_COPY_REQUIRED', '此历史版本只能在独立副本中查看。');
  return snap;
}

export async function restoreHistory(workspace, memory, id, owner, body) {
  const source = editorProject(workspace, id, owner);
  const sourceKey = projectKey(source);
  const revision = Number(body?.revision);
  const copy = source.isTemplate || body?.copy === true;
  const { snap, scope } = readProject(source.dir, () => {
    const snap = checkedSnapshot(memory, source, revision, copy);
    const removed = !snap.sourceFiles && projectBytes(source.dir, 'src/main.ts') !== null ? ['src/main.ts'] : [];
    const restored = [...Object.keys(snap.sourceFiles ?? {}), 'game.mjs', 'tuning.json', 'wing.project.json'];
    // Bind confirmation to the affected bytes. An unrelated new file never authorizes deleting it.
    const inputs = [...restored, ...removed].map((file) => {
      const bytes = projectBytes(source.dir, file);
      return [file, bytes === null ? null : createHash('sha256').update(bytes).digest('hex')];
    });
    const baseline = createHash('sha256')
      .update(JSON.stringify([sourceKey, revisionCoverage(snap), copy, inputs]))
      .digest('hex');
    if (body?.baseline !== undefined && body.baseline !== baseline)
      throw new RetroError(409, 'REVISION_CHANGED', '确认期间工程已更改，请重新核对还原范围。');
    return { snap, scope: { projectId: id, preview: true, requiresCopy: copy, revision, restored, removed, baseline } };
  });
  if (body?.preview === true) return scope;
  const fork = copy ? await workspace.duplicateProject({ sourceId: id, modular: false }) : null;
  const target = fork ? workspace.requireProject(fork.id) : source;
  const key = projectKey(target);
  const projectId = target.id;
  const dir = target.dir;
  const changes = readProject(dir, () => {
    const previous = projectBytes(dir, 'wing.project.json');
    const project = JSON.parse(previous);
    const entries = Object.create(null);
    const put = (file, after) => {
      entries[file] = { before: projectBytes(dir, file), after };
    };
    if (snap.sourceFiles) {
      for (const [name, content] of Object.entries(snap.sourceFiles)) put(name, content);
      put('game.mjs', "import './src/main.ts';\n");
    } else {
      if (projectBytes(dir, 'src/main.ts') !== null) {
        if (!copy) throw new RetroError(409, 'REVISION_COPY_REQUIRED', '请在副本中恢复旧入口。');
        put('src/main.ts', null);
      }
      put('game.mjs', snap.code);
    }
    put('tuning.json', projectJson(memory.enforcePinsOnTuning(projectId, snap.tuning).tuningDoc));
    entries['wing.project.json'] = {
      before: previous,
      after: projectJson({ ...project, revision, updatedAt: new Date().toISOString() })
    };
    return entries;
  });
  const restored = Object.keys(changes);
  const removed = restored.filter((name) => changes[name].after === null);
  if (!fork && !(await workspace.snapshotProject(projectId, '恢复历史前'))) throw new Error('无法备份当前工程');
  const receipt = commitProjectSync(dir, {
    kind: 'rollback',
    changes,
    verify: () => {
      editorProject(workspace, id, sourceKey);
      editorProject(workspace, projectId, key);
      if (revisionCoverage(checkedSnapshot(memory, source, revision, copy)) !== revisionCoverage(snap))
        throw new RetroError(409, 'REVISION_INVALID', '历史内容已更改。');
    }
  });
  return { projectId, revision, restored, removed, autoForked: !!fork, seq: receipt.seq };
}
