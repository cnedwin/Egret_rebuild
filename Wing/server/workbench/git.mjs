// SPDX-License-Identifier: Apache-2.0
import { editorProject } from '../retro-sources.mjs';
import { workspaceRequest } from './lifecycle.mjs';
import { readBodyJson, sendJson } from './http.mjs';
import { commitTitle, gameVersions, gitError, personalGame } from '../project/git-project.mjs';

function invalid() {
  throw gitError(400, 'GIT_BAD_REQUEST', '请指定当前工程和有效的版本操作。');
}

async function argumentsFor(req, action) {
  if (req.method !== (action === 'history' ? 'GET' : 'POST')) throw gitError(405, 'GIT_METHOD', '请求方法不正确。');
  if (action === 'history') return {};
  // The workbench already verifies loopback, Host, Fetch Metadata and any supplied Origin.
  // Git writes additionally require a positive same-origin browser request. No form posts.
  if (req.headers.origin !== 'http://' + req.headers.host.toLowerCase())
    throw gitError(403, 'GIT_ORIGIN', '请在本机工作台保存版本。');
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) invalid();
  const body = await readBodyJson(req, 4096).catch(invalid);
  const field = action === 'save' ? 'message' : action === 'close' ? 'token' : 'hash';
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => key !== field))
    invalid();
  if (field === 'message') return { message: commitTitle(body.message) };
  if (typeof body[field] !== 'string') invalid();
  if (
    field === 'token' ? !/^[A-Za-z0-9_-]{1,128}$/.test(body.token) : !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(body.hash)
  )
    invalid();
  return body;
}

export function createGitRoutes({ workspace, previewOptions, frameAncestors, jobs, loadProjectBundle, broadcast }) {
  let copies;
  const temporary = () =>
    (copies ??= import('../project/git-copies.mjs').then(({ createGitCopies }) =>
      createGitCopies({ workspace, previewOptions, frameAncestors })
    ));
  const pending = new Set();

  // A successful save must still identify the copy if opening it fails. A failed commit must identify
  // the same copy too, so fixing Git configuration and retrying does not duplicate the template.
  function follow(project) {
    const result = { autoForked: true, projectId: project.id, projectKey: project.projectKey, project };
    broadcast('project-created', { projectId: project.id });
    try {
      editorProject(workspace, project.id, project.projectKey);
      const catalog = workspace.listCatalog();
      result.workspace = catalog;
      result.projects = catalog.allProjects;
      const bundle = loadProjectBundle(project.id);
      if (bundle?.project?.projectKey === project.projectKey) result.bundle = bundle;
    } catch {
      result.openError = '副本已创建，请从项目列表核对副本。';
    }
    return result;
  }

  async function handle(req, res, id, action, owner) {
    res.setHeader('Cache-Control', 'no-store');
    let acquired = false;
    let copy;
    try {
      if (!owner) throw gitError(400, 'PROJECT_KEY_REQUIRED', '请先打开当前工程。');
      const { hash, token, message } = await argumentsFor(req, action);
      if (action === 'close') {
        // The user may already have closed, moved or unmounted the original project.
        sendJson(res, 200, await (await temporary()).close({ id, projectKey: owner }, token));
        return;
      }
      const source = { ...editorProject(workspace, id, owner), projectKey: owner };
      const assertReady = () => {
        editorProject(workspace, id, owner);
        if (jobs.runningFor(id) || (copy && jobs.runningFor(copy.id)))
          throw gitError(409, 'PROJECT_BUSY', '工程正在构建，请稍后再试。');
      };
      if (action === 'history' && source.isTemplate) {
        sendJson(res, 200, { projectId: id, projectKey: owner, versions: [], template: true });
        return;
      }
      if (action !== 'history') {
        assertReady();
        if (pending.has(owner)) throw gitError(409, 'GIT_BUSY', '当前工程已有版本操作正在进行。');
        pending.add(owner);
        acquired = true;
      }
      if (source.isTemplate && action !== 'save') throw gitError(409, 'GIT_TEMPLATE', '请先保存一个个人版本。');
      if (source.isTemplate) {
        const target = await workspace.writableProject(id, undefined, { modular: false });
        if (!target.autoForked) throw gitError(409, 'PROJECT_CHANGED', '模板已更改，请重新打开。');
        copy = target.forkedProject;
        assertReady();
      }
      const target = copy ? editorProject(workspace, copy.id, copy.projectKey) : source;
      const game = personalGame(target.dir, workspace.templatesRoot);
      const key = copy?.projectKey ?? owner;
      if (game.id !== target.id || game.key !== key) throw gitError(409, 'PROJECT_CHANGED', '目录已更改，请重新打开。');
      if (action === 'play') {
        const active = await temporary();
        const preview = await active.play(source, hash);
        try {
          editorProject(workspace, id, owner);
          workspaceRequest().signal?.throwIfAborted();
          sendJson(res, 200, preview);
        } catch (error) {
          await active.close({ id, projectKey: owner }, preview.token);
          throw error;
        }
        return;
      }
      if (action === 'restore') {
        copy = await (await temporary()).restore(source, hash);
        sendJson(res, 200, follow(copy));
        return;
      }
      const result = await gameVersions(game, action, message, () => {
        workspaceRequest().signal?.throwIfAborted();
        if (action === 'save') assertReady();
        editorProject(workspace, target.id, key);
      });
      sendJson(res, 200, { ...result, ...(copy ? follow(copy) : { projectId: id, projectKey: key }) });
    } catch (error) {
      const known =
        Number.isInteger(error?.status) && error.status >= 400 && error.status < 600 && typeof error.code === 'string';
      const status = known ? error.status : 500;
      const failure = known
        ? { code: error.code, error: error.message }
        : { code: 'GIT_FAILED', error: '无法完成版本操作，请检查工程目录和本机 Git。' };
      sendJson(res, status, { ...failure, ...(copy ? follow(copy) : {}) });
    } finally {
      if (acquired) pending.delete(owner);
    }
  }
  return { handle, dispose: async () => (await copies)?.dispose() };
}
