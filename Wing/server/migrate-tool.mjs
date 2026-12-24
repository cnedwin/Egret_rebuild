// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Migrate as Wing runs it to make a project of Egret 7 from an Egret 5 game (`egret5-import.mjs`).
 *
 * A checkout of the engine's repository has the tool beside Wing, in `tools/egret-migrate/`. An installed Wing has not:
 * it downloads the one release it is made for from npm, checks it against the SHA-512 the registry gives, and keeps it
 * under `<Wing home>/tools/`, where every import uses it. The tool reads the sources of an Egret 5 game with the
 * TypeScript 5 compiler, while Wing itself carries TypeScript 7, so that compiler is kept there in the same way. Its
 * script must also be the very file the tool was made with.
 *
 * Every command runs in a process of its own. It is given each tool it needs by its path: left to look for them, it
 * would also look in the folder of the old game, and run what it finds there.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { agentJobHelper, endAgentProcess, endTurnProcesses, spawnAgent } from './agent-processes.mjs';
import { playwrightFolder } from './agent-browser.mjs';
import { writeJsonDurable } from './durable-file.mjs';
import {
  BUILTIN_ENGINE_DIR,
  EngineError,
  builtinEngineVersion,
  checkManifest,
  extractPackage,
  fetchNpmPackage,
  removeTree,
  renameWithRetry
} from './engine-versions.mjs';

const WING_DIR = path.resolve(import.meta.dirname, '..');
export const MIGRATE_PACKAGE = '@egret/migrate';
/** The release of Egret Migrate this Wing is made for. */
export const MIGRATE_VERSION = '1.5.0';
/** The engine the projects that release makes run on. */
export const MIGRATE_ENGINE = '7.5.0';
export const COMPILER_VERSION = '5.9.3';
/** The SHA-256 of `lib/typescript.js` in `typescript@5.9.3`. */
export const COMPILER_SHA256 = '3ae902c92cc44dace175c0e69e13a4b0899f6983c6121d76b9ab8dd5795e7675';
/** The tool in a checkout of the engine's repository. */
export const REPOSITORY_TOOL = path.resolve(WING_DIR, '../tools/egret-migrate/bin.mjs');
const RECORD = 'wing-tool.json';
/** Wing's own esbuild and Playwright, wherever its installation put them. */
const ESBUILD = createRequire(import.meta.url).resolve('esbuild');
const PLAYWRIGHT = playwrightFolder() ? path.join(playwrightFolder(), 'index.mjs') : '';
/** How long a command has to end by itself, with its browser, before its process is ended. */
const STOP_GRACE_MS = 8000;

/** What keeps the tool from running or from doing its work, in the words the workbench shows. */
export class MigrateError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'MigrateError';
    this.code = code;
    Object.assign(this, extra);
  }
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/** The parts of the tool one Wing home keeps. `sources` is where the engine's releases come from, or null for none. */
export class MigrateTools {
  constructor({
    root,
    sources = null,
    fetchImpl = globalThis.fetch,
    repository = REPOSITORY_TOOL,
    env = process.env,
    engines = null,
    compilerSha256 = COMPILER_SHA256
  }) {
    this.root = path.resolve(root);
    this.sources = sources;
    this.fetchImpl = fetchImpl;
    this.repository = repository;
    this.env = env;
    this.engines = engines;
    this.compilerSha256 = compilerSha256;
    this.checked = new Map();
    this.preparing = null;
    this.listeners = new Set();
    this.detail = '';
  }

  #folder(name, version) {
    return path.join(this.root, name.replace(/^@/, '').replace('/', '-'), version);
  }

  /** Where a package is kept, once it is whole. */
  #kept(name, version) {
    const folder = this.#folder(name, version),
      record = readJson(path.join(folder, RECORD));
    return record?.name === name && record.version === version && record.integrity ? folder : null;
  }

  /** The tool's command here, and whether it is the repository's own; null where it must be downloaded first. */
  tool() {
    // A checkout whose packages are not built yet cannot run its tool.
    if (
      this.repository &&
      fs.existsSync(this.repository) &&
      fs.existsSync(path.resolve(path.dirname(this.repository), '../../packages/project/dist'))
    )
      return { bin: this.repository, from: 'repository' };
    const folder = this.#kept(MIGRATE_PACKAGE, MIGRATE_VERSION);
    return folder ? { bin: path.join(folder, 'bin.mjs'), from: 'npm' } : null;
  }

  /** The TypeScript 5 compiler here, or null. `EGRET_MIGRATE_TYPESCRIPT` may name one, as it does for the tool. */
  compiler() {
    const folder = this.#kept('typescript', COMPILER_VERSION);
    for (const file of [this.env.EGRET_MIGRATE_TYPESCRIPT, folder && path.join(folder, 'lib/typescript.js')])
      if (file && this.#isCompiler(file)) return path.resolve(file);
    return null;
  }

  #isCompiler(file) {
    const { mtimeMs, size } = fs.statSync(file, { throwIfNoEntry: false }) ?? {};
    if (!size) return false;
    const key = [file, mtimeMs, size].join('\n');
    if (!this.checked.has(key)) this.checked.set(key, sha256(file) === this.compilerSha256);
    return this.checked.get(key);
  }

  /** The engine the made projects run on, as its one file: the one Wing ships, or the release this home keeps. */
  engineFile() {
    const folder =
      builtinEngineVersion() === MIGRATE_ENGINE
        ? BUILTIN_ENGINE_DIR
        : this.engines?.readyRecord(MIGRATE_ENGINE)
          ? this.engines.versionDir(MIGRATE_ENGINE)
          : null;
    return folder && path.join(folder, 'egret2d/egret2d.mjs');
  }

  /** What an import would still have to download, by name, and whether this Wing may download at all. */
  state() {
    const missing = [
      ...(this.tool() ? [] : [`${MIGRATE_PACKAGE} ${MIGRATE_VERSION}`]),
      ...(this.compiler() ? [] : [`TypeScript ${COMPILER_VERSION}`]),
      ...(this.engineFile() ? [] : [`Egret Engine ${MIGRATE_ENGINE}`])
    ];
    return { version: MIGRATE_VERSION, from: this.tool()?.from ?? null, missing, online: Boolean(this.sources?.npm) };
  }

  /**
   * Downloads what is missing, once however many ask, and gives the paths of all that a command needs. A download goes
   * on when the import that asked for it is stopped: the next one finds it here.
   */
  async prepare(onDetail = () => {}) {
    this.listeners.add(onDetail);
    try {
      this.preparing ??= this.#prepare().finally(() => {
        this.preparing = null;
      });
      onDetail(this.detail);
      return await this.preparing;
    } finally {
      this.listeners.delete(onDetail);
    }
  }

  #say(detail) {
    this.detail = detail;
    for (const listener of this.listeners) listener(detail);
  }

  async #prepare() {
    this.#say('核对迁移工具');
    const { missing, online } = this.state();
    if (missing.length && !online)
      throw new MigrateError(
        'MIGRATE_OFFLINE',
        `还缺 ${missing.join('、')}，而这个 Wing 设成了不联网。请去掉 EGRET_WING_ENGINE_OFFLINE 并连上网络再试一次；下载过一次以后，离线也能导入。`
      );
    if (!this.tool()) await this.#download(MIGRATE_PACKAGE, MIGRATE_VERSION);
    if (!this.compiler())
      await this.#download('typescript', COMPILER_VERSION, folder => {
        if (!this.#isCompiler(path.join(folder, 'lib/typescript.js')))
          throw new MigrateError(
            'MIGRATE_COMPILER',
            'npm 给的 TypeScript 5.9.3 与迁移工具核对过的那一份不同，已拒绝。'
          );
      });
    if (!this.engineFile()) {
      this.#say(`下载 Egret Engine ${MIGRATE_ENGINE}`);
      await this.#reach(`Egret Engine ${MIGRATE_ENGINE}`, () => this.engines.prepare(MIGRATE_ENGINE));
    }
    return { ...this.tool(), typescript: this.compiler(), engine: this.engineFile() };
  }

  /** Runs a download, and says of a failure what was being downloaded and what to do. */
  async #reach(what, run) {
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof EngineError)) throw error;
      const help =
        error.code === 'ENGINE_UNREACHABLE' || error.code === 'ENGINE_OFFLINE'
          ? '请检查网络后再试一次；下载过一次以后，离线也能导入。'
          : error.code === 'ENGINE_NOT_FOUND'
            ? '它可能还没有发布，或者这个 npm 镜像还没有同步到它。'
            : '';
      throw new MigrateError('MIGRATE_DOWNLOAD', `下载 ${what} 没有成功：${error.message}。${help}`, { cause: error });
    }
  }

  async #download(name, version, check = () => {}) {
    const what = `${name === 'typescript' ? 'TypeScript' : name} ${version}`;
    this.#say(`从 npm 下载 ${what}`);
    const { url, bytes, integrity } = await this.#reach(what, () =>
      fetchNpmPackage(this.sources.npm, name, version, { fetchImpl: this.fetchImpl })
    );
    this.#say(`解开并核对 ${what}`);
    fs.mkdirSync(this.root, { recursive: true });
    const work = fs.mkdtempSync(path.join(this.root, '.work-'));
    try {
      await this.#reach(what, () => {
        extractPackage(bytes, path.join(work, 'package'), name);
        checkManifest(path.join(work, 'package'), name, version);
      });
      check(path.join(work, 'package'));
      writeJsonDurable(
        path.join(work, 'package', RECORD),
        { schemaVersion: 1, name, version, url, integrity, downloadedAt: new Date().toISOString() },
        { keepPrevious: false }
      );
      const kept = this.#folder(name, version);
      // Another Wing on this home may have been faster.
      if (this.#kept(name, version)) return;
      fs.mkdirSync(path.dirname(kept), { recursive: true });
      removeTree(kept);
      await renameWithRetry(path.join(work, 'package'), kept);
    } finally {
      removeTree(work);
    }
  }
}

/** Wing's environment for a command: without what a test run or a debugger set, and with Wing's own tools named. */
function commandEnvironment(tools) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^(?:NODE_TEST|NODE_OPTIONS$|EGRET_MIGRATE_)/.test(name))
  );
  return {
    ...env,
    // Inside Electron the executable is Electron's; this runs it as Node.
    ELECTRON_RUN_AS_NODE: '1',
    EGRET_MIGRATE_ENGINE: tools.engine,
    EGRET_MIGRATE_TYPESCRIPT: tools.typescript,
    EGRET_MIGRATE_ESBUILD: ESBUILD,
    ...(PLAYWRIGHT && { EGRET_MIGRATE_PLAYWRIGHT: PLAYWRIGHT })
  };
}

/** The flags that name each tool of a command and the browser at `executable`, so that it looks for none by itself. */
export function toolFlags(command, tools, executable) {
  return [
    ...(command === 'review' ? [] : ['--typescript', tools.typescript]),
    ...(command === 'study' ? ['--engine', tools.engine, '--esbuild', ESBUILD] : []),
    ...['--playwright', PLAYWRIGHT, '--executable', executable]
  ];
}

/**
 * Runs a command of the tool and gives the report it prints. `onLine` hears each line of its progress. When `signal`
 * is aborted the command ends its browser and stops, and the call rejects with `MIGRATE_STOPPED`. A command that ends
 * with an error rejects with its code and message; one that did its work and found something lacking, such as a game
 * that could not be played, gives its report.
 */
export async function runMigrate(tools, command, args, { cwd, signal, onLine = () => {} }) {
  const stopped = () => new MigrateError('MIGRATE_STOPPED', '已停止');
  if (signal?.aborted) throw stopped();
  const child = spawnAgent(
    process.execPath,
    [tools.bin, command, ...args],
    { cwd, env: commandEnvironment(tools), stdio: ['ignore', 'pipe', 'pipe'] },
    await agentJobHelper()
  );
  return await new Promise((resolve, reject) => {
    let out = '',
      last = '',
      told = '',
      timer;
    const stop = () => {
      // The command answers a signal by closing its browser, which then removes its files. Windows has no such signal.
      if (process.platform === 'win32') return endAgentProcess(child);
      child.kill('SIGTERM');
      timer = setTimeout(() => endAgentProcess(child), STOP_GRACE_MS);
    };
    if (signal?.aborted) stop();
    else signal?.addEventListener('abort', stop, { once: true });
    child.stdout.setEncoding('utf8').on('data', text => (out += text));
    child.stderr.setEncoding('utf8').on('data', text => {
      const lines = (last + text).split(/\r?\n/);
      last = lines.pop();
      for (const line of lines) {
        told = (told + line + '\n').slice(-6000);
        if (!line.startsWith('{')) onLine(line);
      }
    });
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      endTurnProcesses(child);
    };
    child.on('error', error => {
      done();
      reject(new MigrateError('MIGRATE_START', `迁移工具没有启动：${error.message}`));
    });
    child.on('close', code => {
      done();
      if (signal?.aborted) return reject(stopped());
      let report;
      try {
        report = JSON.parse(out);
      } catch {
        // It ended with an error, which its last line names.
      }
      if (report && report.status !== 'failed') return resolve(report);
      const failure = lastJson(told + last);
      const said = failure?.diagnostic ?? report?.diagnostic;
      reject(
        new MigrateError(
          said?.code ?? 'MIGRATE_FAILED',
          said?.message ?? (lastWords(told + last) || `迁移工具意外结束（${code}）`),
          { details: said?.details }
        )
      );
    });
  });
}

/** What a program that broke off wrote last. Node puts the error above the lines that tell where it came from. */
function lastWords(text) {
  const lines = text.trim().split(/\r?\n/);
  return lines.findLast(line => /^\w*Error(?: \[\w+\])?: ./.test(line)) ?? lines.slice(-3).join(' ');
}

/** The last line of `text` that is a JSON object. */
function lastJson(text) {
  for (const line of text.trim().split('\n').reverse())
    if (line.startsWith('{'))
      try {
        return JSON.parse(line);
      } catch {
        // Not a report.
      }
  return null;
}
