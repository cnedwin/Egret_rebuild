// SPDX-License-Identifier: Apache-2.0
// A Git command takes one verified Wing game. Neither HTTP nor CLI callers supply Git arguments.
import fs from 'node:fs';
import path from 'node:path';
import { projectFile, validSegment } from '../project-modules.mjs';
import { OFFICIAL_TEMPLATE_IDS, projectKey } from '../workspace-manager.mjs';
import { projectSequence } from './commit.mjs';
import { listGitVersions, saveGitVersion } from './git-versions.mjs';

export function gitError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

export function commitTitle(value) {
  if (value === undefined) return;
  if (
    typeof value !== 'string' ||
    !value.isWellFormed() ||
    !value.trim() ||
    value.length > 240 ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw gitError(400, 'GIT_INVALID_MESSAGE', '版本说明应为不超过 240 个字符的单行文本。');
  return value.trim();
}

export function personalGame(dir, templatesRoot) {
  const changed = () => gitError(409, 'GIT_PROJECT_INVALID', '请指定包含工程清单和入口文件的白鹭游戏目录。');
  let id;
  try {
    dir = fs.realpathSync.native(dir);
    const manifest = projectFile(dir, 'wing.project.json');
    if (!manifest || fs.statSync(manifest).size > 4 * 1024 * 1024) throw changed();
    id = JSON.parse(fs.readFileSync(manifest, 'utf8')).id;
    if (!validSegment(id) || (!projectFile(dir, 'game.mjs') && !projectFile(dir, 'src/main.ts'))) throw changed();
  } catch {
    throw changed();
  }
  // The distributed template tree can live inside a much larger source repository. Never initialize or
  // commit it, including through a linked directory or a catalog alias. The UI makes its own copy first.
  const shipped = path.resolve(import.meta.dirname, '../../games');
  const fromTemplate = templateRoot => {
    if (!templateRoot || !fs.existsSync(templateRoot)) return false;
    const rel = path.relative(fs.realpathSync.native(templateRoot), dir);
    return !path.isAbsolute(rel) && OFFICIAL_TEMPLATE_IDS.includes(rel.split(path.sep)[0]);
  };
  if (OFFICIAL_TEMPLATE_IDS.includes(id) || fromTemplate(shipped) || fromTemplate(templatesRoot))
    throw gitError(409, 'GIT_TEMPLATE', '请在 Wing 中创建个人副本后，再保存该副本的 Git 版本。');
  const project = { id, dir };
  return { ...project, key: projectKey(project) };
}

export async function gameVersions(game, action, message, check = () => {}) {
  const verify = () => {
    check();
    if (projectKey(game) !== game.key) throw gitError(409, 'PROJECT_CHANGED', '工程所在的目录已更改，请重新打开。');
  };
  verify();
  if (action === 'history') {
    const history = await listGitVersions(game.dir);
    verify();
    return history;
  }
  if (action !== 'save') throw gitError(400, 'GIT_INVALID_ACTION', '仅支持本地保存与查看版本历史。');
  // A broken local configuration must not prevent opening a previously saved version.
  // Check the same required JSON as the historical game loader before Git can initialize a project.
  for (const name of ['tuning.json', 'layout.json', 'slots.json']) {
    const file = projectFile(game.dir, name);
    if (!file && name !== 'tuning.json' && !fs.existsSync(path.join(game.dir, name))) continue;
    try {
      if (!file || fs.statSync(file).size > 100 * 1024 * 1024) throw Error();
      JSON.parse(await fs.promises.readFile(file, 'utf8'));
    } catch {
      throw gitError(409, 'GIT_GAME_INVALID', '请先检查工程文件 ' + name + '，未创建版本。');
    }
  }
  // Recover interrupted document writes before collecting files. No journal lock spans Git or a signing prompt.
  const sequence = projectSequence(game.dir);
  return saveGitVersion(game.dir, {
    message: commitTitle(message),
    verify() {
      verify();
      if (projectSequence(game.dir) !== sequence)
        throw gitError(409, 'PROJECT_CHANGED', '保存版本期间工程内容有变化，请检查后重试。');
    }
  });
}
