// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing Workspace & Project Hub Manager (P0-1)
 * - Strictly separates Official Read-Only Templates (`gamesRoot`) from User Projects (`userWorkspaceRoot` + arbitrary external disk paths like `D:\MyGames\...`)
 * - Supports Forking templates (Copy-on-Write isolation), Opening any external folder on disk, Duplicating, Renaming, Deleting, and Automatic ZIP Snapshot Backups
 */
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { createHash, randomUUID } from 'node:crypto';
import { workspaceFiles, subscribe } from './workspace/budget.mjs';
import {
  archive,
  excluded,
  inputs,
  assertSame,
  digest,
  copyDirRecursiveSync,
  snapshotBytes
} from './workspace/input.mjs';
import { forkIntent, rememberBackup } from './workspace/ownership.mjs';
import { RecycleBin, TRASH_DAYS } from './workspace/recycle-bin.mjs';
import { workspaceRequest } from './workbench/lifecycle.mjs';
import { DESIGN_CHINESE_FILE, DESIGN_FILE } from './game-design.mjs';
import { getUserWingHome } from './memory-engine.mjs';
import { lockOf, readJsonChecked, withFileLock, writeJsonDurable, writeFileDurable } from './durable-file.mjs';
import { checkModularEntry, ModuleUpgradeError, upgradeProjectToModularTs } from './ts-modular.mjs';
import { projectBytes } from './project/commit.mjs';
import { sourceLocation } from './project/source-files.mjs';

/**
 * Wing's official templates: whole games built in its studio and polished to its template standard, each the
 * example of one of its skeletons, with a reading guide (`GUIDE.md`, `GUIDE.zh-CN.md`) and a picture of play.
 */
export const FEATURED_TEMPLATE_IDS = [
  'inkfeather-seven',
  'five-lanterns',
  'lantern-bay-market',
  'fogharbor-lamplighter',
  'tidelight',
  'cloudlight-watch',
  'thousand-doors',
  'lamplit-verse',
  'stitch-of-light',
  'echoes-beneath-ice',
  'last-fogbell',
  'kitewake'
];

/** Every official template, in the order the hub lists them. */
export const OFFICIAL_TEMPLATE_IDS = FEATURED_TEMPLATE_IDS;

/** Where a package of Wing keeps a picture of each template's play, as `<id>.png`. */
const COVERS = 'public/covers';

/**
 * The pictures of the templates' play that go into a package of Wing: each file with its name there, both from Wing's
 * own folder. They lie beside what Wing serves: a package holds nothing of a game's `.wing/`, and an installed Wing
 * refuses an update that does.
 */
export const templateCovers = () =>
  OFFICIAL_TEMPLATE_IDS.map(id => [`games/${id}/.wing/shots/2-playing.png`, `${COVERS}/${id}.png`]);

/** A picture of the template in `dir` being played: its last playtest's, or the one packaged with the templates. */
export function templatePlay(dir) {
  const own = path.join(dir, '.wing', 'shots', '2-playing.png');
  const packaged = path.resolve(dir, '..', '..', COVERS, `${path.basename(dir)}.png`);
  return [own, packaged].find(file => fs.existsSync(file)) ?? null;
}

/** The picture shown on a template's card: the first of the pictures its last playtest kept, else one of its play. */
export function templateCover(dir) {
  const shots = path.join(dir, '.wing', 'shots');
  try {
    const first = fs
      .readdirSync(shots)
      .filter(name => /\.png$/i.test(name))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))[0];
    if (first) return path.join(shots, first);
  } catch {}
  return templatePlay(dir);
}

/** A template's reading guide in each language, as Markdown; empty strings for a language it lacks. */
export function templateGuide(dir) {
  const read = name => {
    try {
      return fs.readFileSync(path.join(dir, name), 'utf8');
    } catch {
      return '';
    }
  };
  return { zh: read('GUIDE.zh-CN.md'), en: read('GUIDE.md') };
}

// Only registered external projects may leave their root. Check the directory itself before
// looking up the marker: lstat on a manifest alone follows a parent junction, even into a template.
function hasLocalManifest(dir, hasManifest) {
  const entry = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!entry) return false;
  if (
    entry.isSymbolicLink() ||
    (entry.isDirectory() && path.dirname(fs.realpathSync.native(dir)) !== fs.realpathSync.native(path.dirname(dir)))
  )
    throw Object.assign(new Error('Use a local project directory or register an external project.'), {
      code: 'WING_INVALID_PROJECT_MARKER'
    });
  return entry.isDirectory() && hasManifest(path.join(dir, 'wing.project.json'));
}

// Check the directory entry before any manifest read. Even a dangling link must not fall through to a template.
function regularManifest(file) {
  const entry = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!entry) return false;
  if (!entry.isFile())
    throw Object.assign(
      new Error('Use a regular wing.project.json file instead of a link, directory or special file.'),
      { code: 'WING_INVALID_PROJECT_MARKER' }
    );
  return true;
}

/**
 * Replaces a JSON file of a project (its manifest, slots, tuning) whole and flushed, through the durable-file helper.
 * No `.bak` is kept beside it: a project has its own snapshots and history, and a new file in a game's folder would
 * travel with its sources, snapshots and versions.
 */
export function writeJsonAtomic(filePath, data) {
  writeJsonDurable(filePath, data, { keepPrevious: false });
}

/** The id a project's manifest names, or null when there is none or it cannot be read. Never writes. */
function manifestId(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'wing.project.json'), 'utf8'))?.id ?? null;
  } catch {
    return null;
  }
}

const isRecord = value => !!value && typeof value === 'object' && !Array.isArray(value);

/** What `workspace.json` must be to be used: an object whose known fields have their types. */
function validConfig(value) {
  return (
    isRecord(value) &&
    (value.userWorkspaceRoot === undefined ||
      (typeof value.userWorkspaceRoot === 'string' && !!value.userWorkspaceRoot)) &&
    (value.externalProjects === undefined || Array.isArray(value.externalProjects)) &&
    (value.recentProjectIds === undefined || Array.isArray(value.recentProjectIds))
  );
}

/**
 * What a copy of a game leaves out, by its path in the game: the films of the game's builds (`build-film.mjs`), up to
 * several hundred megabytes of how the original was made, which a fork has no use for and would copy on the server's
 * thread.
 */
export const COPY_LEAVES_OUT = excluded;
export { copyDirRecursiveSync, snapshotBytes };

/** How long a deleted project waits in the recycle bin before it is emptied. */
export { TRASH_DAYS };

// A workspace or copy destination may not exist yet. Resolve its nearest existing
// ancestor before creating anything, including when a directory junction leads into a template.
function physicalDirectory(dir) {
  let ancestor = dir;
  while (!fs.existsSync(ancestor)) {
    const upper = path.dirname(ancestor);
    if (upper === ancestor) throw new Error('无法确认目录，请更换工作区。');
    ancestor = upper;
  }
  return path.resolve(fs.realpathSync.native(ancestor), path.relative(ancestor, dir));
}

function slugifyId(prefix = 'wing-proj') {
  const clean =
    String(prefix || 'wing-proj')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || 'wing-proj';
  return `${clean}-${Math.random().toString(36).slice(2, 6)}`;
}

export function runFileJob(workerData, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const phase = new Int32Array(new SharedArrayBuffer(4));
    const worker = new Worker(new URL('./workspace-worker.mjs', import.meta.url), {
      workerData: { ...workerData, phase },
      execArgv: []
    });
    const cancel = () => {
      // Only interrupt disposable computation. A process owner must reap its child and a project reader
      // may be repairing an interrupted commit. Both leave their protected section cooperatively.
      if (Atomics.exchange(phase, 0, 1) === 0) void worker.terminate();
      else worker.postMessage('stop');
    };
    signal?.addEventListener('abort', cancel, { once: true });
    let result, failure;
    worker.once('message', value => {
      result = value;
    });
    worker.once('error', error => {
      failure = error;
    });
    worker.once('exit', code => {
      signal?.removeEventListener('abort', cancel);
      if (signal?.aborted) reject(signal.reason);
      else if (failure) reject(failure);
      else if (code || result === undefined) reject(new Error('工作区后台任务未完成'));
      else resolve(result);
    });
  });
}

/** An editor follows one physical project across server restarts, never another folder with the same ID. */
export function projectKey(project) {
  const dir = fs.realpathSync.native(project.dir);
  const { dev, ino } = fs.statSync(dir, { bigint: true });
  return createHash('sha256')
    .update(JSON.stringify([project.id, dir, String(dev), String(ino)]))
    .digest('hex');
}

export class WorkspaceManager {
  #files = workspaceFiles;
  #pendingCopies = new Map();
  #bin;

  get busy() {
    return this.#files.busy || this.#pendingCopies.size > 0;
  }

  async #run(dir, signal, action) {
    const baseline = await this.#files.run(dir, 1, () => runFileJob({ op: 'measure', dir }, signal), signal);
    return this.#files.run(dir, baseline.bytes, () => action(baseline), signal);
  }

  #intent(project, options) {
    const parent = options.targetParentDir
      ? path.resolve(String(options.targetParentDir).trim())
      : this.getUserWorkspaceRoot();
    return forkIntent(this.homeDir, projectKey(project), parent, options.operation, options.newTitle);
  }

  #recover(intent) {
    const record = intent?.read();
    if (!record) return;
    const destDir = path.join(intent.root, record.id);
    const copy = this.resolveProject(record.id);
    if (!copy && !record.registered && intent.root !== this.getUserWorkspaceRoot()) {
      const nextMeta = JSON.parse(fs.readFileSync(path.join(destDir, 'wing.project.json'), 'utf8'));
      if (nextMeta.id !== record.id) throw new Error('原副本已更改。');
      const published = this.#registerFork({ parentRoot: intent.root, destDir, external: true, nextMeta });
      intent.registered();
      return published;
    }
    if (!copy || copy.isTemplate || fs.realpathSync(copy.dir) !== fs.realpathSync(destDir))
      throw new Error('副本已移动。');
    intent.registered();
    return this.decorateMeta(copy.dir, copy.storageSource, false);
  }

  operationTarget(id, operation) {
    const source = this.requireProject(id);
    if (!source.isTemplate) return source;
    const intent = this.#intent(source, { operation });
    const record = intent?.read();
    if (!record) return;
    const copy = this.requireProject(record.id);
    if (!copy.isTemplate && fs.realpathSync(copy.dir) === fs.realpathSync(path.join(intent.root, record.id)))
      return copy;
  }

  async writableProject(projectId, onFork, options = {}) {
    const { share = false, modular = true, session, signal, operation } = { ...workspaceRequest(), ...options };
    signal?.throwIfAborted();
    const project = this.requireProject(projectId);
    if (!project.isTemplate) return { id: project.id, dir: project.dir, autoForked: false, forkedProject: null };
    const intent = this.#intent(project, { session, operation });
    const earlier = this.#recover(intent);
    if (earlier) return { id: earlier.id, dir: earlier.diskPath, autoForked: true, forkedProject: earlier };
    const key = JSON.stringify([projectKey(project), this.getUserWorkspaceRoot(), modular, session ?? null]);
    const shared = share || !!session;
    let task = shared && this.#pendingCopies.get(key);
    if (!task || task.controller.signal.aborted) {
      const controller = new AbortController();
      const intents = new Map();
      task = { controller, users: 0, intents };
      task.promise = this.duplicateProject({ sourceId: projectId, modular, intents, signal: controller.signal })
        .then(forked => {
          this.onAutoFork?.(projectId, forked);
          onFork?.(projectId, forked);
          return { id: forked.id, dir: forked.diskPath, autoForked: true, forkedProject: forked };
        })
        .finally(() => {
          if (this.#pendingCopies.get(key) === task) this.#pendingCopies.delete(key);
        });
      if (shared) this.#pendingCopies.set(key, task);
    }
    if (intent) task.intents.set(operation, intent);
    return subscribe(task, signal);
  }

  constructor({ templatesRoot, protectTemplates = true, homeDir, onAutoFork }) {
    this.templatesRoot = path.resolve(templatesRoot);
    this.protectTemplates = protectTemplates;
    this.onAutoFork = onAutoFork;
    this.homeDir = getUserWingHome(homeDir);
    this.configFile = path.join(this.homeDir, 'workspace.json');

    // A file that cannot be read is kept aside, or replaced by its previous generation, and reported; it is never
    // overwritten with defaults. The defaults are written only when there is no usable file.
    const cfg = this.#updateConfig(current => current);
    fs.mkdirSync(cfg.userWorkspaceRoot, { recursive: true });
    this.#bin = new RecycleBin({
      root: path.join(this.homeDir, 'trash'),
      workspaceRoot: () => this.getUserWorkspaceRoot(),
      occupied: id => !!this.resolveProject(id) && !this.isOfficialTemplate(id),
      updateConfig: change => this.#updateConfig(change)
    });
  }

  #configDefaults() {
    return {
      schemaVersion: 1,
      userWorkspaceRoot: path.join(this.homeDir, 'projects'),
      externalProjects: [], // [{ id, path, addedAt }]
      recentProjectIds: []
    };
  }

  #complete(cfg) {
    if (!cfg.userWorkspaceRoot) cfg.userWorkspaceRoot = path.join(this.homeDir, 'projects');
    if (!Array.isArray(cfg.externalProjects)) cfg.externalProjects = [];
    if (!Array.isArray(cfg.recentProjectIds)) cfg.recentProjectIds = [];
    return cfg;
  }

  getConfig() {
    return this.#complete(
      readJsonChecked(this.configFile, { fallback: this.#configDefaults(), validate: validConfig }).value
    );
  }

  /**
   * Writes `workspace.json`; with `expected`, only while the file still holds those bytes (`FILE_CHANGED` if not),
   * comparing and writing under the file's lock.
   */
  saveConfig(next, { expected } = {}) {
    writeJsonDurable(this.configFile, next, { validate: validConfig, expected });
    return next;
  }

  /**
   * Changes `workspace.json` from what it holds now. When the server and the MCP process both change it, neither
   * change is lost: each reads, changes and writes the file while it holds the file's lock, so the second starts from
   * the first one's result. A write that still finds the file changed since its read, by a writer that takes no lock,
   * reads again and applies `change` anew. Refused with `FILE_BUSY`, nothing written, after `LOCK_WAIT_MS` of waiting.
   */
  #updateConfig(change) {
    return withFileLock(
      lockOf(this.configFile),
      () => {
        for (let attempt = 1; ; attempt++) {
          const read = readJsonChecked(this.configFile, { fallback: this.#configDefaults(), validate: validConfig });
          const cfg = this.#complete(read.value);
          const next = change(cfg) ?? cfg;
          try {
            return this.saveConfig(next, { expected: read.bytes });
          } catch (error) {
            if (error?.code !== 'FILE_CHANGED' || attempt >= 3) throw error;
          }
        }
      },
      { file: this.configFile }
    );
  }

  // A matching ID outside the installation is a personal copy. Check the physical
  // folder instead, including when a previously registered shortcut changes target.
  #protectedDirectory(realDir) {
    if (!this.protectTemplates || !fs.existsSync(this.templatesRoot)) return false;
    const relative = path.relative(fs.realpathSync.native(this.templatesRoot), realDir);
    return !relative || (!path.isAbsolute(relative) && OFFICIAL_TEMPLATE_IDS.includes(relative.split(path.sep)[0]));
  }

  #requirePersonalDirectory(realDir) {
    if (this.#protectedDirectory(realDir))
      throw new ModuleUpgradeError(
        'TEMPLATE_READ_ONLY',
        'wing.project.json',
        '官方模板目录只读。请从项目主页创建模板副本，并保存在模板目录之外。'
      );
  }

  getUserWorkspaceRoot() {
    const cfg = this.getConfig();
    fs.mkdirSync(cfg.userWorkspaceRoot, { recursive: true });
    return cfg.userWorkspaceRoot;
  }

  setUserWorkspaceRoot(targetDir) {
    const resolved = path.resolve(String(targetDir || '').trim());
    if (!resolved) throw new Error('工作区目录路径不能为空');
    this.#requirePersonalDirectory(physicalDirectory(resolved));
    fs.mkdirSync(resolved, { recursive: true });
    this.#updateConfig(cfg => {
      cfg.userWorkspaceRoot = resolved;
    });
    return {
      userWorkspaceRoot: resolved,
      catalog: this.listCatalog()
    };
  }

  isOfficialTemplate(projectId) {
    if (!OFFICIAL_TEMPLATE_IDS.includes(projectId)) return false;
    return this.resolveProject(projectId)?.storageSource === 'template';
  }

  resolveProject(projectId, hasManifest = fs.existsSync) {
    if (typeof projectId !== 'string' || !projectId) return null;
    const cfg = this.getConfig();

    // 1. Registered external project anywhere on disk (e.g. D:\MyGames\StarHero)
    const ext = cfg.externalProjects.find(e => e.id === projectId);
    if (
      ext &&
      hasManifest(path.join(ext.path, 'wing.project.json')) &&
      !this.#protectedDirectory(fs.realpathSync.native(ext.path))
    ) {
      return {
        id: projectId,
        dir: path.resolve(ext.path),
        storageSource: 'external',
        isTemplate: false
      };
    }

    // Only a single directory name can identify an unregistered project.
    if (
      projectId === '.' ||
      projectId === '..' ||
      path.win32.basename(projectId) !== projectId ||
      /[:\0]/.test(projectId)
    ) {
      return null;
    }

    // 2. User workspace directory (~/.egret-wing/projects/<id> or custom root)
    const wsDir = path.join(cfg.userWorkspaceRoot, projectId);
    if (hasLocalManifest(wsDir, hasManifest) && !this.#protectedDirectory(fs.realpathSync.native(wsDir))) {
      return {
        id: projectId,
        dir: path.resolve(wsDir),
        storageSource: 'workspace',
        isTemplate: false
      };
    }

    // 3. Templates / legacy gamesRoot directory
    const tplDir = path.join(this.templatesRoot, projectId);
    if (hasLocalManifest(tplDir, hasManifest)) {
      const isOfficial = OFFICIAL_TEMPLATE_IDS.includes(projectId);
      return {
        id: projectId,
        dir: path.resolve(tplDir),
        storageSource: isOfficial ? 'template' : 'workspace-legacy',
        isTemplate: isOfficial && this.protectTemplates
      };
    }

    return null;
  }

  requireProject(projectId) {
    // Match the manifest ID exactly even when the filesystem ignores case.
    const info = this.resolveProject(projectId, regularManifest);
    if (!info || manifestId(info.dir) !== projectId) {
      throw new Error(`未找到工程: ${projectId}`);
    }
    return info;
  }

  ensureWritableTarget(projectId, onFork, { preserveDesign = false } = {}) {
    const project = this.requireProject(projectId);
    if (!project.isTemplate) {
      return { id: project.id, dir: project.dir, autoForked: false, forkedProject: null };
    }
    const intent = this.#intent(project, workspaceRequest());
    const recovered = this.#recover(intent);
    const forked =
      recovered ??
      this.forkProject({
        sourceId: project.id,
        onScaffoldModular: upgradeProjectToModularTs,
        preserveDesign,
        intents: intent ? [intent] : []
      });
    if (!recovered) this.onAutoFork?.(project.id, forked);
    onFork?.(project.id, forked);
    return { id: forked.id, dir: forked.diskPath, autoForked: true, forkedProject: forked };
  }

  resolveProjectDir(projectId) {
    const resolved = this.resolveProject(projectId);
    return resolved ? resolved.dir : path.join(this.getUserWorkspaceRoot(), projectId);
  }

  decorateMeta(dir, storageSource, isTemplate) {
    const metaPath = path.join(dir, 'wing.project.json');
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const hasModularTs = fs.existsSync(path.join(dir, 'src', 'main.ts'));
    const backupsDir = path.join(dir, '.wing', 'backups');
    let backupCount = 0;
    if (fs.existsSync(backupsDir)) {
      backupCount = fs.readdirSync(backupsDir).filter(f => f.endsWith('.zip')).length;
    }
    const official = storageSource === 'template' && OFFICIAL_TEMPLATE_IDS.includes(meta.id);
    return {
      ...meta,
      isTemplate: Boolean(isTemplate),
      readOnly: Boolean(isTemplate),
      storageSource,
      diskPath: dir,
      projectKey: projectKey({ id: meta.id, dir }),
      isModularTs: hasModularTs,
      backupCount,
      // A copy of a template keeps its fields, but only the template itself is shown as one.
      ...(official
        ? {
            hasGuide: Boolean(templateGuide(dir).zh || templateGuide(dir).en),
            hasCover: Boolean(templateCover(dir))
          }
        : {})
    };
  }

  /**
   * The creator's projects and the official templates. A project whose `wing.project.json` cannot be read or parsed is
   * not hidden: it is listed in `damagedProjects` with its folder and the reason, for the creator to repair or restore.
   */
  listCatalog() {
    const cfg = this.getConfig();
    const seen = new Set();
    const userProjects = [];
    const templates = [];
    const damagedProjects = [];
    const damaged = (id, dir, storageSource, error) =>
      damagedProjects.push({
        id,
        diskPath: dir,
        storageSource,
        damaged: true,
        problem: String(error?.message || error)
      });
    // A folder Wing would list, as a project or as a damaged one; a link or a special file is still never listed.
    const listable = dir => {
      try {
        return hasLocalManifest(dir, regularManifest);
      } catch {
        return false;
      }
    };

    // 1. External projects on arbitrary disk drives
    for (const ext of cfg.externalProjects) {
      const metaPath = path.join(ext.path, 'wing.project.json');
      if (fs.existsSync(metaPath)) {
        try {
          if (this.#protectedDirectory(fs.realpathSync.native(ext.path))) continue;
          const item = this.decorateMeta(path.resolve(ext.path), 'external', false);
          if (!seen.has(item.id)) {
            seen.add(item.id);
            userProjects.push(item);
          }
        } catch (error) {
          damaged(ext.id, path.resolve(ext.path), 'external', error);
        }
      }
    }

    // 2. User workspace projects
    if (fs.existsSync(cfg.userWorkspaceRoot)) {
      for (const name of fs.readdirSync(cfg.userWorkspaceRoot)) {
        const dir = path.join(cfg.userWorkspaceRoot, name);
        if (!listable(dir)) continue;
        try {
          if (this.#protectedDirectory(fs.realpathSync.native(dir))) continue;
          const item = this.decorateMeta(path.resolve(dir), 'workspace', false);
          if (!seen.has(item.id)) {
            seen.add(item.id);
            userProjects.push(item);
          }
        } catch (error) {
          damaged(name, path.resolve(dir), 'workspace', error);
        }
      }
    }

    // 3. Built-in templates & any non-official projects in templatesRoot
    if (fs.existsSync(this.templatesRoot)) {
      for (const name of fs.readdirSync(this.templatesRoot)) {
        const dir = path.join(this.templatesRoot, name);
        if (!listable(dir)) continue;
        const isOfficial = OFFICIAL_TEMPLATE_IDS.includes(name);
        try {
          const item = this.decorateMeta(
            path.resolve(dir),
            isOfficial ? 'template' : 'workspace',
            isOfficial && this.protectTemplates
          );
          if (!seen.has(item.id)) {
            seen.add(item.id);
            if (isOfficial) templates.push(item);
            else userProjects.push(item);
          }
        } catch (error) {
          damaged(name, path.resolve(dir), isOfficial ? 'template' : 'workspace', error);
        }
      }
    }

    userProjects.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    templates.sort((a, b) => OFFICIAL_TEMPLATE_IDS.indexOf(a.id) - OFFICIAL_TEMPLATE_IDS.indexOf(b.id));

    return {
      userWorkspaceRoot: cfg.userWorkspaceRoot,
      userProjects,
      templates,
      allProjects: [...userProjects, ...templates],
      damagedProjects
    };
  }

  /**
   * Forks an official template (or existing project) into the user workspace or a custom parent folder on disk.
   */
  #planFork({ sourceId, newTitle = '', targetParentDir = '', preserveDesign = false }, unregistered) {
    const srcInfo = unregistered ?? this.requireProject(sourceId);
    const manifest = projectBytes(srcInfo.dir, 'wing.project.json');
    const srcMeta = unregistered?.meta ?? JSON.parse(manifest.toString('utf8'));
    const parentRoot = targetParentDir ? path.resolve(String(targetParentDir).trim()) : this.getUserWorkspaceRoot();
    const realParent = physicalDirectory(parentRoot);
    const relative = path.relative(fs.realpathSync.native(srcInfo.dir), realParent);
    if (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep)) {
      throw new Error('副本目录不能位于原作内部，请选择独立的工作区。');
    }
    this.#requirePersonalDirectory(realParent);
    fs.mkdirSync(parentRoot, { recursive: true });

    const newId = slugifyId(sourceId);
    const destDir = path.join(parentRoot, newId);
    if (fs.existsSync(destDir)) throw new Error('目标工程目录已存在，请重试。');
    const now = new Date().toISOString();
    const cleanBaseTitle = String(srcMeta.title || sourceId).replace(/\s*·\s*副本.*$/, '');
    const nextMeta = {
      ...srcMeta,
      id: newId,
      title: String(newTitle || '').trim() || `${cleanBaseTitle} · 我的副本`,
      forkedFrom: sourceId,
      isTemplate: false,
      revision: 1,
      createdAt: now,
      updatedAt: now
    };
    return {
      sourceId,
      manifest,
      unregistered,
      localizeDesign: srcInfo.isTemplate && !preserveDesign,
      srcDir: fs.realpathSync(srcInfo.dir),
      parentRoot,
      realParent,
      destDir,
      nextMeta,
      external: Boolean(targetParentDir),
      workspaceRoot: this.getUserWorkspaceRoot()
    };
  }

  #registerFork({ parentRoot, destDir, external, nextMeta }) {
    const newId = nextMeta.id;
    // If forked into an arbitrary external folder outside userWorkspaceRoot, register it!
    if (path.resolve(parentRoot) !== path.resolve(this.getUserWorkspaceRoot())) {
      this.#updateConfig(cfg => {
        cfg.externalProjects = [
          { id: newId, path: destDir, addedAt: nextMeta.createdAt },
          ...cfg.externalProjects.filter(e => e.id !== newId)
        ];
      });
    }

    return this.decorateMeta(destDir, external ? 'external' : 'workspace', false);
  }

  #checkFork({ srcDir, sourceId, manifest, unregistered, workspaceRoot, parentRoot, realParent, destDir, nextMeta }) {
    const current = projectBytes(srcDir, 'wing.project.json');
    if (
      workspaceRoot !== this.getUserWorkspaceRoot() ||
      fs.realpathSync(unregistered?.dir ?? this.requireProject(sourceId).dir) !== srcDir ||
      (manifest === null ? current !== null : !current?.equals(manifest)) ||
      fs.realpathSync.native(parentRoot) !== realParent ||
      this.resolveProject(nextMeta.id) ||
      fs.existsSync(destDir)
    )
      throw new Error('工作区或源项目已更改，请重试。');
  }

  #stageFork(plan) {
    this.#checkFork(plan);
    // The catalog scans direct children. Keep the manifest one level deeper until the backup is complete.
    const scratch = fs.mkdtempSync(path.join(plan.realParent, '.wing-copy-'));
    return { scratch, staging: path.join(scratch, plan.nextMeta.id) };
  }

  #publishFork(plan, staging, intents) {
    this.#checkFork(plan);
    const pending = [...intents];
    for (const intent of pending) intent.reserve(staging, plan.nextMeta.id);
    fs.renameSync(staging, plan.destDir);
    // Once visible, a project may already have other readers. Never move it back to disposable scratch.
    const fork = this.#registerFork(plan);
    for (const intent of pending) intent.registered();
    return fork;
  }

  forkProject(options) {
    return this.#copyProject(this.#planFork(options), options);
  }

  #copyProject(plan, options) {
    const { scratch, staging } = this.#stageFork(plan);
    try {
      const baseline = inputs(plan.srcDir);
      copyDirRecursiveSync(plan.srcDir, staging);
      assertSame(baseline, inputs(staging));
      assertSame(baseline, inputs(plan.srcDir));
      prepareCopy(staging, plan.nextMeta, options.onScaffoldModular, plan.localizeDesign);
      saveBackup(staging, plan.nextMeta.id, '初始克隆基线', this.homeDir);
      if (plan.unregistered) assertSame(baseline, inputs(plan.srcDir));
      return this.#publishFork(plan, staging, options.intents ?? []);
    } finally {
      fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
    }
  }

  async duplicateProject(options) {
    const { signal } = { ...workspaceRequest(), ...options };
    const intent = !options.intents
      ? this.#intent(this.requireProject(options.sourceId), { ...workspaceRequest(), ...options })
      : undefined;
    const earlier = this.#recover(intent);
    if (earlier) return earlier;
    const plan = this.#planFork(options);
    return this.#run(plan.srcDir, signal, async baseline => {
      const completed = this.#recover(intent);
      if (completed) return completed;
      const { scratch, staging } = this.#stageFork(plan);
      try {
        await runFileJob(
          {
            op: 'copy',
            srcDir: plan.srcDir,
            staging,
            baseline,
            home: this.homeDir,
            nextMeta: plan.nextMeta,
            localizeDesign: plan.localizeDesign,
            modular: options.modular
          },
          signal
        );
        signal?.throwIfAborted();
        return this.#publishFork(plan, staging, options.intents?.values() ?? (intent ? [intent] : []));
      } finally {
        await fs.promises.rm(scratch, { recursive: true, force: true, maxRetries: 3 });
      }
    });
  }

  renameProject({ projectId, newTitle }) {
    const info = this.resolveProject(projectId);
    if (!info) throw new Error(`未找到工程: ${projectId}`);
    if (info.isTemplate) throw new Error('官方内置模板为只读保护状态，请先克隆为我的项目后再重命名');
    const cleanTitle = String(newTitle || '').trim();
    if (!cleanTitle) throw new Error('新项目名称不能为空');

    const metaPath = path.join(info.dir, 'wing.project.json');
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    meta.title = cleanTitle;
    meta.updatedAt = new Date().toISOString();
    writeJsonAtomic(metaPath, meta);
    return this.decorateMeta(info.dir, info.storageSource, false);
  }

  /**
   * Takes a project out of the creator's list. Nothing is destroyed: a project in the workspace moves, with its
   * snapshots, to Wing's recycle bin (`<home>/trash`), from which it can be restored for `TRASH_DAYS` days; a project
   * opened from elsewhere on disk is only taken off the list, its folder left where it is. Returns the catalog and the
   * bin's entry. When the bin is on another volume, the project is copied there in a worker thread and the result
   * also holds `transfer`, the promise of the catalog and the entry once the copy is whole; until then the bin lists
   * the entry as `moving`. Refused with nothing changed when a file of the project is in use.
   */
  deleteUserProject(projectId) {
    if (OFFICIAL_TEMPLATE_IDS.includes(projectId) && this.isOfficialTemplate(projectId)) {
      throw new Error('官方模板是只读的，不能删除');
    }
    const info = this.resolveProject(projectId);
    if (!info || info.isTemplate) throw new Error(`未找到项目：${projectId}`);
    let title = projectId;
    try {
      title = JSON.parse(fs.readFileSync(path.join(info.dir, 'wing.project.json'), 'utf8')).title || projectId;
    } catch {}
    const project = { id: projectId, title, dir: info.dir };
    const external = this.getConfig().externalProjects.some(e => e.id === projectId);
    const { entry, transfer } = external ? this.#bin.trashExternal(project) : this.#bin.trashProject(project);
    const result = { catalog: this.listCatalog(), trashed: entry };
    if (transfer) {
      result.transfer = transfer.then(trashed => ({ catalog: this.listCatalog(), trashed }));
      result.transfer.catch(() => {});
    }
    return result;
  }

  trashRoot() {
    return path.join(this.homeDir, 'trash');
  }

  /**
   * What the recycle bin holds, newest first. Each entry has a `state`: `trashed`, `moving` or `restoring` while a
   * project is on its way, or `lost` when its files are gone. Listing removes nothing.
   */
  listTrash() {
    return this.#bin.list();
  }

  /** The entry of the bin named `entryId`, or an error the creator can read. */
  trashEntry(entryId) {
    return this.#bin.entry(entryId).record;
  }

  /**
   * Puts a project back where it was: a workspace project into the workspace under its own name, an external one back
   * on the list when its folder is still there. Refused when a project of the same name is there now. As with
   * `deleteUserProject`, a copy from another volume runs in a worker and the result holds its `transfer`.
   */
  restoreFromTrash(entryId) {
    const { entry, transfer } = this.#bin.restore(entryId);
    const result = { catalog: this.listCatalog(), restored: entry };
    if (transfer) {
      result.transfer = transfer.then(restored => ({ catalog: this.listCatalog(), restored }));
      result.transfer.catch(() => {});
    }
    return result;
  }

  /** Empties one entry of the bin for good. */
  purgeTrash(entryId) {
    return this.#bin.purge(entryId);
  }

  /** Finishes or undoes what a stopped process left in the recycle bin. */
  recoverTrash() {
    this.#bin.recover();
  }

  /** Empties the bin's entries older than `TRASH_DAYS` days, at the earliest a day after they were first seen so. */
  expireTrash() {
    this.#bin.expire();
  }

  /** Remembers the project the creator opened last, for Wing to open it again next time. */
  noteOpened(projectId) {
    if (!this.resolveProject(projectId)) return;
    this.#updateConfig(cfg => {
      cfg.recentProjectIds = [projectId, ...cfg.recentProjectIds.filter(id => id !== projectId)].slice(0, 10);
    });
  }

  /** The project opened last that is still there; null when none is. */
  lastOpened() {
    const cfg = this.getConfig();
    for (const id of Array.isArray(cfg.recentProjectIds) ? cfg.recentProjectIds : []) {
      if (this.resolveProject(id)) return id;
    }
    return null;
  }

  /**
   * Opens an existing project folder anywhere on disk (e.g. D:\MyGames\HeroQuest).
   * If the folder has `game.mjs` or `src/main.ts` without `wing.project.json`, initializes `wing.project.json` non-destructively.
   */
  openExternalFolder({ folderPath, onScaffoldModular = null, scaffoldEmpty = false }) {
    const request = String(folderPath || '').trim();
    const resolved = path.resolve(request);
    if (!request || !fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      throw new Error(`本地目录不存在或不可访问: ${folderPath}`);
    }

    this.#requirePersonalDirectory(fs.realpathSync.native(resolved));
    const metaPath = path.join(resolved, 'wing.project.json');
    const empty = !fs.readdirSync(resolved).length;
    const entry = sourceLocation(resolved, 'game.mjs');
    const main = sourceLocation(resolved, 'src/main.ts');
    if (!entry || !main) throw new ModuleUpgradeError('MODULE_IMPORT', 'game.mjs', '请使用当前工程中的普通入口文件。');
    if (main.info && entry.missing) checkModularEntry(resolved);
    if (!empty && main.missing && entry.missing && (scaffoldEmpty || onScaffoldModular))
      throw new ModuleUpgradeError(
        'MODULE_ENTRY_REQUIRED',
        'game.mjs',
        '此目录已有文件，请先提供 game.mjs 或 src/main.ts 入口。'
      );
    let meta;
    const existing = regularManifest(metaPath);
    if (existing) {
      meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    } else {
      const folderName = path.basename(resolved);
      const id = slugifyId(folderName);
      const now = new Date().toISOString();
      meta = {
        id,
        title: folderName,
        mode: '2d',
        aspect: '16:9',
        width: 960,
        height: 540,
        revision: 1,
        brief: `从本地目录 ${resolved} 打开的外部工程`,
        controlsHint: '方向键 / WASD 或鼠标触屏操作',
        createdAt: now,
        updatedAt: now
      };
    }
    const initialize = dir => {
      for (const [name, data] of [
        ['slots.json', { slots: [] }],
        ['tuning.json', { parameters: [] }]
      ]) {
        const file = path.join(dir, name);
        if (projectBytes(dir, name) === null) writeJsonDurable(file, data, { expected: null, keepPrevious: false });
      }
    };
    // Explicit migration works on an unpublished copy. In particular, do not initialize
    // an unregistered source or replace a template's id just to make the copy possible.
    if (onScaffoldModular && entry.info && main.missing) {
      const plan = this.#planFork({ sourceId: meta.id }, { dir: resolved, meta });
      return this.#copyProject(plan, {
        onScaffoldModular(dir, record) {
          initialize(dir);
          onScaffoldModular(dir, record);
        }
      });
    }

    if (!existing) writeJsonDurable(metaPath, meta, { expected: null, keepPrevious: false });
    else if (OFFICIAL_TEMPLATE_IDS.includes(meta.id)) {
      // The exported slots and stage layout still point to the template's asset namespace.
      meta.forkedFrom = meta.id;
      meta.id = slugifyId(meta.id);
      writeJsonAtomic(metaPath, meta);
    }
    initialize(resolved);
    if (entry.missing && (main.info || !existing)) {
      const code = main.info
        ? "import './src/main.ts';\n"
        : `import { wingPlay } from '/runtime/wing-sdk.mjs';\nawait wingPlay({ width: 960, height: 540, setup(game, wing) {\n  wing.juice.banner('✨ 本地工程已挂载', ${JSON.stringify(meta.title)}, '#65DCD1', 2.2);\n} });\n`;
      writeFileDurable(path.join(resolved, 'game.mjs'), code, { expected: null, keepPrevious: false });
    }
    if (empty && (scaffoldEmpty || onScaffoldModular)) upgradeProjectToModularTs(resolved, meta);

    this.#updateConfig(cfg => {
      cfg.externalProjects = [
        { id: meta.id, path: resolved, addedAt: new Date().toISOString() },
        ...cfg.externalProjects.filter(e => e.id !== meta.id && path.resolve(e.path) !== resolved)
      ];
    });
    return this.decorateMeta(resolved, 'external', false);
  }

  /**
   * Creates an automatic timestamped ZIP snapshot inside `<projectDir>/.wing/backups/` (retains latest 10).
   */
  saveSnapshotBackup(projectId, label = '自动快照') {
    const info = this.resolveProject(projectId);
    if (!info || info.isTemplate) return null;
    return saveBackup(info.dir, projectId, label, this.homeDir);
  }

  async snapshotProject(projectId, label = '自动快照', options = {}) {
    const info = this.resolveProject(projectId);
    if (!info || info.isTemplate) return null;
    return this.#archive(info, { op: 'snapshot', label }, options);
  }

  async exportBackup(projectId, options = {}) {
    return this.#archive(this.requireProject(projectId), { op: 'export' }, options);
  }

  #archive(info, job, { signal = workspaceRequest().signal, consume, manual = false }) {
    const dir = fs.realpathSync(info.dir);
    const current = () => {
      const project = this.requireProject(info.id);
      if (project.dir !== info.dir || project.isTemplate !== info.isTemplate || fs.realpathSync(project.dir) !== dir) {
        throw new Error('工作区已更改，请重试。');
      }
    };
    return this.#run(dir, signal, async baseline => {
      current();
      const result = await runFileJob({ ...job, dir, baseline, projectId: info.id }, signal);
      current();
      if (job.op === 'export') return consume ? consume(result) : result;
      // Only rotate the user's backups once this request still owns the project.
      const tmp = path.join(snapshotDirectory(dir), randomUUID() + '.tmp');
      try {
        await fs.promises.writeFile(tmp, result.bytes, { flag: 'wx' });
        current();
        signal?.throwIfAborted();
        const published = publishBackup(dir, tmp, result.bytes);
        if (!manual) {
          try {
            const backups = path.dirname(tmp);
            const { dev, ino } = fs.lstatSync(backups, { bigint: true });
            await runFileJob({
              op: 'rotate',
              home: this.homeDir,
              backups,
              dev,
              ino,
              file: published.fileName,
              sha256: result.sha256
            });
          } catch {
            /* A verified snapshot survives a failed optional rotation. */
          }
        }
        return published;
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    });
  }

  exportProjectBackupBuffer(projectId) {
    return Buffer.from(backupBytes(this.requireProject(projectId).dir));
  }
}

export function prepareCopy(dir, nextMeta, scaffold, localizeDesign = false) {
  const chineseDesign = path.join(dir, DESIGN_CHINESE_FILE);
  const design = path.join(dir, DESIGN_FILE);
  // Only official template copies adopt the Chinese design. A first edit of either
  // document must compare the original bytes, and a user's own translations stay separate.
  if (localizeDesign && fs.existsSync(chineseDesign)) fs.renameSync(chineseDesign, design);
  writeJsonAtomic(path.join(dir, 'wing.project.json'), nextMeta);
  if (scaffold) {
    try {
      scaffold(dir, nextMeta);
    } catch (error) {
      // Copy-on-write must still work for legacy projects Wing cannot split.
      // Only the automatic scaffold can fall back, and only on a preflight refusal.
      if (scaffold !== upgradeProjectToModularTs || !(error instanceof ModuleUpgradeError)) throw error;
    }
  }
}

export function backupBytes(dir) {
  return archive(dir);
}

function snapshotDirectory(dir) {
  const backupsDir = path.join(dir, '.wing', 'backups');
  for (const folder of [path.join(dir, '.wing'), backupsDir]) {
    const entry = fs.lstatSync(folder, { throwIfNoEntry: false });
    if (entry && !entry.isDirectory()) throw new Error('快照目录不可用。');
    if (!entry) fs.mkdirSync(folder);
  }

  return backupsDir;
}

export function saveBackup(dir, projectId, label, home) {
  const tmp = path.join(snapshotDirectory(dir), randomUUID() + '.tmp');
  const bytes = snapshotBytes(dir, projectId, label);
  try {
    fs.writeFileSync(tmp, bytes, { flag: 'wx' });
    return publishBackup(dir, tmp, bytes, home);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

function publishBackup(dir, tmp, bytes, home) {
  const backupsDir = snapshotDirectory(dir);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = 'snapshot-' + stamp + '-' + randomUUID() + '.zip';
  fs.renameSync(tmp, path.join(backupsDir, fileName));
  // Rotation is optional. A bad ledger must never undo a verified snapshot or delete unknown archives.
  try {
    if (home) rememberBackup(home, backupsDir, fileName, digest(bytes));
  } catch {}
  return { fileName, bytes: bytes.byteLength };
}
