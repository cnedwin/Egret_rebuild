// SPDX-License-Identifier: Apache-2.0
// Materialize a committed game without switching branches, touching the index or borrowing
// today's assets. Only a completed restore is published in the workspace catalog.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { projectKey, writeJsonAtomic } from '../workspace-manager.mjs';
import { forkIntent } from '../workspace/ownership.mjs';
import { workspaceFiles, inputLimit } from '../workspace/budget.mjs';
import { workspaceRequest } from '../workbench/lifecycle.mjs';
import { startPreview, projectTables } from '../play-preview.mjs';
import { failure, changed, gamePath, unsafe } from './git-files.mjs';
import { gitVersionFiles } from './git-versions.mjs';

const clear = dir => fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 4 });
const invalid = () => failure('GIT_GAME_INVALID', '此版本的工程标识或内容不完整，无法打开。');

async function materialize(source, hash, dir, signal) {
  const files = await gitVersionFiles(source.dir, hash);
  let meta;
  try {
    meta = JSON.parse(files.get('wing.project.json').toString('utf8'));
    if (meta.id !== source.id || !(files.has('game.mjs') || files.has('src/main.ts'))) throw invalid();
    JSON.parse(files.get('tuning.json').toString('utf8'));
    for (const name of ['layout.json', 'slots.json']) if (files.has(name)) JSON.parse(files.get(name).toString('utf8'));
  } catch {
    throw invalid();
  }

  // A source-only modular project needs the same loader as the live stage.
  if (!files.has('game.mjs')) files.set('game.mjs', Buffer.from("import './src/main.ts';\n"));
  await fs.promises.mkdir(dir);
  const folders = new Set([dir]);
  for (const [file, bytes] of files) {
    signal?.throwIfAborted();
    if (!gamePath(file)) throw unsafe();
    const target = path.join(dir, file);
    const parent = path.dirname(target);
    if (!folders.has(parent)) {
      await fs.promises.mkdir(parent, { recursive: true });
      if ((await fs.promises.realpath(parent)) !== parent) throw unsafe();
      folders.add(parent);
    }
    await fs.promises.writeFile(target, bytes, { flag: 'wx', signal });
  }
  projectTables(dir);
  return meta;
}

export function createGitCopies({ workspace, previewOptions, frameAncestors }) {
  const sessions = new Map();
  const pending = new Set();
  let disposed = false;

  async function extract(source, hash, publish) {
    const { signal, operation } = workspaceRequest();
    const key = source.projectKey ?? projectKey(source);
    const root = fs.realpathSync.native(workspace.getUserWorkspaceRoot());
    const check = () => {
      signal?.throwIfAborted();
      if (
        disposed ||
        projectKey(workspace.requireProject(source.id)) !== key ||
        fs.realpathSync.native(workspace.getUserWorkspaceRoot()) !== root
      )
        throw changed();
    };
    const relative = path.relative(fs.realpathSync.native(source.dir), root);
    if (publish && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep))
      throw unsafe();
    // An archive can occupy the whole input budget. Release the reservation once it is on disk,
    // not when the player eventually closes the game.
    return workspaceFiles.run(
      source.dir,
      inputLimit,
      async () => {
        check();
        const intent = publish && forkIntent(workspace.homeDir, key, root, operation, 'git:' + hash);
        const previous = intent && intent.read();
        if (previous) {
          const prior = workspace.requireProject(previous.id);
          if (fs.realpathSync.native(prior.dir) !== path.join(root, previous.id)) throw changed();
          intent.registered();
          return workspace.decorateMeta(prior.dir, 'workspace', false);
        }
        const parent = publish ? root : fs.realpathSync.native(os.tmpdir());
        const scratch = await fs.promises.mkdtemp(path.join(parent, '.wing-git-'));
        let transferred = false;
        try {
          const dir = path.join(scratch, 'snapshot');
          const meta = await materialize(source, hash, dir, signal);
          check();
          if (!publish) {
            transferred = true;
            return { dir, scratch, check, key };
          }
          const id = 'git-' + hash.slice(0, 8) + '-' + randomUUID().slice(0, 8);
          const now = new Date().toISOString();
          const title = (meta.title || source.id) + ' · Git ' + hash.slice(0, 8);
          writeJsonAtomic(path.join(dir, 'wing.project.json'), {
            ...meta,
            id,
            title,
            forkedFrom: source.id,
            gitRevision: hash,
            revision: 1,
            createdAt: now,
            updatedAt: now,
            isTemplate: false
          });
          const dest = path.join(root, id);
          check();
          if (workspace.resolveProject(id) || fs.lstatSync(dest, { throwIfNoEntry: false })) throw changed();
          intent?.reserve(dir, id);
          fs.renameSync(dir, dest);
          intent?.registered();
          return workspace.decorateMeta(dest, 'workspace', false);
        } finally {
          if (!transferred) await clear(scratch);
        }
      },
      signal
    );
  }

  async function release(token) {
    const session = sessions.get(token);
    if (!session) return;
    sessions.delete(token);
    clearTimeout(session.timer);
    try {
      await session.server?.close();
    } finally {
      if (session.scratch) await clear(session.scratch);
    }
  }

  async function play(source, hash) {
    const slot = [0, 1].find(index => ![...sessions.values()].some(session => session.slot === index));
    if (slot === undefined) throw failure('GIT_TRIAL_LIMIT', '请先关闭其他历史试玩窗口。');
    const token = randomUUID();
    const session = { slot, id: source.id };
    sessions.set(token, session);
    try {
      const { dir, scratch, check, key } = await extract(source, hash, false);
      session.scratch = scratch;
      session.key = key;
      // Keep these two origins reserved just like the main preview. A future workbench
      // must never reuse a port on which game code has run. Do not attach live slot feeds.
      const { publicDir, workbenchPort, serveStaticFile, sendJson, stageEngine, engineFile } = previewOptions;
      session.server = await startPreview({
        hosts: ['127.0.0.1'],
        originFile: path.join(workspace.homeDir, 'preview-origins', 'git-trial-' + slot + '.json'),
        resolveProject: id => (id === source.id ? dir : null),
        fixedRevision: hash,
        frameAncestors,
        workbenchPort,
        publicDir,
        serveStaticFile,
        sendJson,
        stageEngine,
        engineFile
      });
      check();
      // If the browser disappears before the close request, don't retain its copy indefinitely.
      session.timer = setTimeout(() => void release(token).catch(() => {}), 30 * 60 * 1000);
      session.timer.unref();
      const url = new URL('/stage.html', session.server.url);
      url.searchParams.set('project', source.id);
      url.searchParams.set('rev', hash);
      return { url: url.href, token };
    } catch (error) {
      await release(token);
      throw error;
    }
  }

  function track(job) {
    pending.add(job);
    const done = () => pending.delete(job);
    job.then(done, done);
    return job;
  }

  return {
    play: (source, hash) => track(play(source, hash)),
    restore: (source, hash) => track(extract(source, hash, true)),
    async close(source, token) {
      const item = sessions.get(token);
      if (!item?.key || item.id !== source.id || item.key !== (source.projectKey ?? projectKey(source)))
        return { closed: false };
      await track(release(token));
      return { closed: true };
    },
    async dispose() {
      disposed = true;
      await Promise.allSettled([...pending]);
      await Promise.all([...sessions.keys()].map(release));
    }
  };
}
