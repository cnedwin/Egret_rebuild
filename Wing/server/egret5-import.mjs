// SPDX-License-Identifier: Apache-2.0
/**
 * The way of an Egret 5 game into Wing, with Egret Migrate (`migrate-tool.mjs`).
 *
 * The tool reads the old project and plays the old game in a headless browser that reaches no network, keeping a
 * picture of each screen (`study`). From that it makes a project of Egret 7: pictures, sounds, skins, skeletons and
 * texts are converted, and `design/ledger.json` lists everything the old code does (`rewrite`). That project opens in
 * Wing and runs, but plays nothing of the game yet: its logic is written anew, thing by thing (`egret5-rewrite.mjs`),
 * and the new game is held against the old one screen by screen (`review`). Only when every entry of the ledger is
 * settled and the comparison finds nothing a player would notice is the game called finished.
 *
 * The old project is read and never written, its code runs in that browser alone, and nothing is sent anywhere. What an
 * import has done is kept in `<Wing home>/imports/<id>/`: `import.json` says how far it is, `study/` holds the pictures,
 * and each comparison its report. An import that was stopped, or that something was missing for, goes on from there.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { heartbeat, onBuildStop, watchBuildFolder } from './build-jobs.mjs';
import { readJsonOr, writeJsonDurable } from './durable-file.mjs';
import { ANY_PROJECT, checkEgret5, explained } from './egret5-check.mjs';
import { removeTree, renameWithRetry } from './engine-versions.mjs';
import { MigrateError, runMigrate, toolFlags } from './migrate-tool.mjs';
import { findBrowser } from './playtest.mjs';

const RECORD = 'import.json';
const SCHEMA = 1;
/** What an import does, in order, with the name the workbench gives each step. */
export const IMPORT_STEPS = Object.freeze([
  ['tools', '准备迁移工具'],
  ['study', '看原来的游戏'],
  ['project', '建白鹭 7 工程'],
  ['rewrite', '逐项重写'],
  ['review', '对照原作']
]);
/** How often the pictures of a game being played are counted. */
const LOOK_MS = 1500;
/** What the pages of Wing may read of an import: pictures and reports, and never a page or script of the old game. */
const SHOWN = /^(?:study(?:-\w+)?\/pictures\/[^/]+\.png|study\/drawn\/[^/]+\.png|review-\d+\/[^/]+\.(?:png|html|txt))$/;

/** A refusal whose message the workbench shows as it is. */
export class ImportError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = 'ImportError';
    this.status = status;
    this.code = code;
    Object.assign(this, extra);
  }
}

const now = () => new Date().toISOString();
/** How long a command and its browser may take to end. */
const END_MS = 12_000;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms).unref());
const readJson = file => readJsonOr(file, null);

/** A folder's name for a game: small letters, digits and hyphens, and a tail that no other game has. */
function newProjectId(record, taken) {
  const words = [record.title, path.basename(record.source)].map(text =>
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24)
      .replace(/-+$/, '')
  );
  const name = words.find(word => /[a-z]/.test(word) && !ANY_PROJECT.test(word)) ?? 'egret5-game';
  for (;;) {
    const id = `${name}-${crypto.randomBytes(2).toString('hex')}`;
    if (!taken(id)) return id;
  }
}

/** Folders of an old project that its own tools write. */
const BUILT = new Set(['bin-debug', 'bin-release', 'node_modules']);

/**
 * The files of an old project by their names, sizes and times, as one hash: pictures of the game stand as long as it is
 * the same. What its tools built of it does not count.
 */
function printOfSources(folder) {
  const all = crypto.createHash('sha256');
  (function look(at) {
    let entries = [];
    try {
      entries = fs.readdirSync(at, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((one, other) => (one.name < other.name ? -1 : 1))) {
      const file = path.join(at, entry.name);
      if (entry.name.startsWith('.') || BUILT.has(entry.name)) continue;
      if (entry.isDirectory()) look(file);
      const found = entry.isFile() && fs.statSync(file, { throwIfNoEntry: false });
      if (found) all.update(`${path.relative(folder, file)} ${found.size} ${found.mtimeMs}\n`);
    }
  })(folder);
  return all.digest('hex');
}

/** Removes the folders below `root` that commands wrote what is named `kind` into. */
function clearAway(root, kind) {
  const names = fs.existsSync(root) ? fs.readdirSync(root) : [];
  for (const name of names) if (name.startsWith(`${kind}-`)) removeTree(path.join(root, name));
}

/**
 * Has `fill` write into a folder below `root` that no command had before, and clears it away when it is done. A command
 * goes on by itself when Wing breaks off, and would write among what the next one makes, or remove it as it fails.
 */
async function inNewFolder(root, kind, fill) {
  clearAway(root, kind);
  try {
    return await fill(path.join(root, `${kind}-${crypto.randomUUID().slice(0, 8)}`));
  } finally {
    clearAway(root, kind);
  }
}

/** Waits for something shared that goes on by itself, and stops waiting when `signal` is aborted. */
function unlessStopped(promise, signal) {
  return new Promise((resolve, reject) => {
    const stop = () => reject(new MigrateError('MIGRATE_STOPPED', '已停止'));
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/**
 * How far a project's ledger is filled in: every file of the old game and every thing in it is an entry. They are
 * counted without judging what stands in them, which `review` does.
 */
export function ledgerOf(dir) {
  const ledger = readJson(path.join(dir, 'design/ledger.json'));
  if (!ledger?.units || typeof ledger.units !== 'object') return null;
  const counts = { entries: 0, done: 0, changed: 0, dropped: 0, open: 0 };
  const count = (entry, whole) => {
    const { status, note } = whole?.status === 'dropped' ? whole : (entry ?? {}),
      settled = status === 'done' || (['changed', 'dropped'].includes(status) && String(note ?? '').trim());
    counts.entries++;
    counts[settled ? status : 'open']++;
  };
  for (const unit of Object.values(ledger.units)) {
    count(unit);
    for (const thing of Object.values(unit?.does ?? {})) count(thing, unit);
  }
  return counts;
}

export class Egret5Imports {
  /**
   * `createRoot()` is the folder new games go to, `projectDir(id)` that of a game Wing has, or null. `adopt(made)` is
   * told of a project once it stands in its place. `onChange(snapshot)` hears of every change of an import. `rewriter`
   * is what writes the game anew and compares it (`egret5-rewrite.mjs`).
   */
  constructor({
    home,
    tools,
    jobs,
    createRoot,
    projectDir,
    adopt = async () => {},
    onChange = () => {},
    browser = findBrowser,
    run = runMigrate,
    rewriter = null
  }) {
    this.root = path.join(home, 'imports');
    Object.assign(this, { tools, jobs, createRoot, projectDir, adopt, onChange, browser, run, rewriter });
    this.running = new Map();
    this.records = new Map();
    this.closed = false;
    let names = [];
    try {
      names = fs.readdirSync(this.root);
    } catch {
      // No game was imported yet.
    }
    for (const name of names) {
      const record = readJson(path.join(this.root, name, RECORD));
      if (record?.id !== name || record.schemaVersion !== SCHEMA) continue;
      if (record.state === 'running') Object.assign(record, { state: 'stopped', detail: '', buildId: '' });
      this.records.set(name, record);
    }
  }

  folder(id) {
    return path.join(this.root, id);
  }

  #record(id) {
    const record = this.records.get(id);
    if (!record) throw new ImportError(404, 'IMPORT_UNKNOWN', '找不到这次导入，它可能已经从列表里去掉了。');
    return record;
  }

  save(record) {
    record.updatedAt = now();
    fs.mkdirSync(this.folder(record.id), { recursive: true });
    writeJsonDurable(path.join(this.folder(record.id), RECORD), record, { keepPrevious: false });
    this.tell(record);
  }

  tell(record) {
    if (!this.records.has(record.id)) return;
    try {
      this.onChange(this.snapshot(record));
    } catch {
      // Whoever watches an import does not end it.
    }
  }

  /** Says which step an import is at and what it does there, and that its build is alive. */
  at(record, step, detail) {
    const moved = record.step !== step;
    Object.assign(record, { step, detail });
    this.jobs.progress({ phase: 'import-' + step, detail });
    if (moved) this.save(record);
    else this.tell(record);
  }

  /**
   * What Wing can do with a folder the creator picked: what `checkEgret5` finds, whether a browser is here to play the
   * original in, and what must be downloaded first. Where the tool is here already, its own `doctor` is asked too.
   */
  async check({ source, classicEngine = '' }) {
    const found = checkEgret5(source, { classicEngine }),
      tools = this.tools.state();
    if (found.source && !this.browser())
      found.problems.push({
        code: 'NO_BROWSER',
        message: '这台电脑上没有找到 Edge、Chrome 或 Chromium，没法运行原来的游戏给它拍画面。',
        help: '装上其中一个，再检查一次；也可以先照源码建工程，以后再补拍画面。'
      });
    if (tools.missing.length && !tools.online)
      found.problems.push({
        code: 'MIGRATE_OFFLINE',
        message: `还缺 ${tools.missing.join('、')}，而这个 Wing 设成了不联网。`,
        help: '去掉 EGRET_WING_ENGINE_OFFLINE，连上网络再试；下载过一次以后，离线也能导入。',
        stops: true
      });
    else if (!tools.missing.length)
      try {
        await this.#doctor(await this.tools.prepare());
      } catch (error) {
        found.problems.push({ code: error.code, message: error.message, help: '', stops: true });
      }
    const stops = found.problems.some(problem => problem.stops);
    return {
      ...found,
      tools,
      ready: Boolean(found.source) && !stops,
      playable: Boolean(found.source) && !found.problems.length
    };
  }

  /** Asks the tool itself whether it has all that a study and a rewrite need. */
  async #doctor(tools, signal) {
    fs.mkdirSync(this.root, { recursive: true });
    const report = await this.run(tools, 'doctor', ['--cwd', this.root, '--engine', tools.engine], {
      cwd: this.root,
      signal
    });
    const needs = [...new Set(['study', 'rewrite'].flatMap(name => report.commands?.[name]?.needs ?? [name]))];
    if (needs.length)
      throw new MigrateError('MIGRATE_NOT_READY', `迁移工具还缺 ${needs.join('、')}。请重新安装或更新 Wing。`, {
        needs
      });
  }

  /** Begins the import of the project a check found. It goes on by itself; `onChange` tells how far it is. */
  async start({ source, title = '', classicEngine = '', withoutPlaying = false, buildId = '' }) {
    const found = await this.check({ source, classicEngine });
    if (found.candidates.length)
      throw new ImportError(400, 'IMPORT_CHOOSE', '这个文件夹里有好几个工程，请选其中一个。');
    const stop = found.problems.find(problem => problem.stops);
    if (stop) throw new ImportError(400, stop.code, `${stop.message}${stop.help}`);
    const busy = [...this.records.values()].find(one => one.source === found.source && this.running.has(one.id));
    if (busy) throw new ImportError(409, 'IMPORT_RUNNING', `这个工程正在导入（${busy.title}）。`);
    const record = {
      schemaVersion: SCHEMA,
      id: crypto.randomBytes(6).toString('hex'),
      title: (typeof title === 'string' && title.trim().slice(0, 40)) || found.title,
      source: found.source,
      engineVersion: found.engineVersion,
      classicEngine: found.classicEngine?.folder ?? '',
      withoutPlaying: withoutPlaying === true,
      createdAt: now(),
      state: 'running',
      step: 'tools',
      detail: '',
      problems: [],
      error: null,
      study: null,
      projectId: '',
      made: null,
      reviews: []
    };
    this.records.set(record.id, record);
    try {
      this.#go(record, { kind: 'import', buildId }, signal => this.#import(record, signal));
    } catch (error) {
      this.records.delete(record.id);
      throw error;
    }
    return this.snapshot(record);
  }

  /**
   * Goes on with an import that stopped or that something was missing for. `classicEngine` names a folder of the old
   * engine to play the original on; `withoutPlaying` makes the project though the original could not be played.
   */
  async resume(id, { classicEngine, withoutPlaying, playAgain = false, buildId = '' } = {}) {
    const record = this.#record(id);
    if (this.running.has(id)) throw new ImportError(409, 'IMPORT_RUNNING', '这次导入正在进行。');
    const found = checkEgret5(record.source, { classicEngine: classicEngine ?? record.classicEngine });
    const stop = found.problems.find(problem => problem.stops);
    if (stop) throw new ImportError(400, stop.code, `${stop.message}${stop.help}`);
    const engine = classicEngine === undefined ? record.classicEngine : (found.classicEngine?.folder ?? ''),
      skips = withoutPlaying === undefined ? record.withoutPlaying : withoutPlaying === true,
      // What could not be played is tried again, with another engine or a browser that is here now, unless the creator
      // goes on without it. What was played stays.
      tries = !record.study?.complete && (!skips || (withoutPlaying === undefined && engine !== record.classicEngine)),
      again = playAgain === true || tries || !this.#stands(record);
    this.#go(
      record,
      {
        kind: 'import',
        buildId,
        from: { classicEngine: engine, withoutPlaying: skips, ...(again && { study: null }) }
      },
      signal => this.#import(record, signal)
    );
    return this.snapshot(record);
  }

  /** Whether what is known of the old game still holds: its files are here, and the old project was not changed. */
  #stands({ id, source, sources, study }) {
    return Boolean(
      study && sources === printOfSources(source) && fs.existsSync(path.join(this.folder(id), 'study/ledger.json'))
    );
  }

  /**
   * Runs one piece of an import as a build of Wing's, which the workbench shows and the creator can stop. `from` is what
   * of the record changes with it, which stays as it was where no build can begin.
   */
  #go(record, { kind, buildId, from = {} }, work) {
    if (this.closed) throw new ImportError(503, 'IMPORT_CLOSED', 'Wing 正在关闭。');
    const job = this.jobs.start({ id: buildId, kind, title: record.title, projectId: record.projectId || null }),
      controller = new AbortController();
    let working;
    Object.assign(record, from, { state: 'running', buildId: job.id, error: null, problems: [], progress: null });
    this.save(record);
    const promise = this.jobs
      .run(
        job,
        async () => {
          const forget = onBuildStop(() => controller.abort());
          try {
            return await (working = work(controller.signal));
          } finally {
            forget();
          }
        },
        () => ({ projectId: record.projectId, title: record.title })
      )
      .catch(error => {
        this.#ended(record, error, controller.signal);
      })
      .finally(async () => {
        // A build that Wing itself ended is over before its work, which clears up behind it and would take away what
        // the next one made.
        await Promise.race([Promise.allSettled([working]), wait(END_MS)]);
        this.running.delete(record.id);
        Object.assign(record, { buildId: '', detail: '', progress: null });
        if (this.records.has(record.id)) this.save(record);
      });
    this.running.set(record.id, { buildId: job.id, controller, promise });
  }

  #ended(record, error, signal) {
    if (error.code === 'BUILD_STOPPED' || error.code === 'MIGRATE_STOPPED') record.state = 'stopped';
    // The rounds of a rewrite ended before the game was finished. What stands is a project like any other.
    else if (error.code === 'REWRITE_GOES_ON') record.state = 'made';
    else if (error.code === 'IMPORT_WAITS') Object.assign(record, { state: 'waiting', problems: error.problems });
    else {
      // A build that Wing itself ended has told its work to stop, too.
      if (signal.aborted && error.name !== 'BuildEnded') record.state = 'stopped';
      else {
        const { code, message, help, original } =
          error instanceof MigrateError ? explained(error) : { message: error.message };
        Object.assign(record, {
          state: 'failed',
          error: {
            code: code ?? error.code ?? 'IMPORT_FAILED',
            message,
            help: help ?? '',
            ...(original && { original })
          }
        });
      }
    }
  }

  /** The tools an import needs, once they are here. */
  async ready(record, signal) {
    this.at(record, 'tools', '核对迁移工具');
    const tools = await unlessStopped(
      this.tools.prepare(detail => record.step === 'tools' && detail && this.at(record, 'tools', detail)),
      signal
    );
    await this.#doctor(tools, signal);
    return tools;
  }

  async #import(record, signal) {
    const tools = await this.ready(record, signal);
    if (!record.study) await this.#study(record, tools, signal);
    if (!record.study.complete && !record.withoutPlaying)
      throw Object.assign(new Error(`还没拍到原来的画面：${record.study.stops[0]?.message ?? ''}`), {
        code: 'IMPORT_WAITS',
        problems: record.study.stops
      });
    const dir = record.projectId && this.projectDir(record.projectId);
    if (dir) await this.#bringScreens(record, { tools, dir, signal });
    else await this.#make(record, tools, signal);
    record.state = 'made';
  }

  /** Runs a command of the tool for an import, in the import's own folder. */
  async command(record, tools, name, args, options) {
    const cwd = this.folder(record.id),
      // Where Wing found no browser, the tool is named one that is not there, so that it does not look for its own.
      executable = this.browser() ?? path.join(cwd, 'no-browser'),
      // Comparing many screens takes minutes in which the tool says nothing. The files it writes show it at work.
      unwatch = watchBuildFolder(cwd);
    try {
      return await this.run(tools, name, [...args, ...toolFlags(name, tools, executable)], { cwd, ...options });
    } finally {
      unwatch();
    }
  }

  /**
   * Reads the old project and plays the old game, by itself or as `steps` files say, into `folder`. What keeps it from
   * being played does not keep it from being read.
   */
  async play(record, { tools, signal }, folder, { steps = [], detail = '正在断网运行原来的游戏' } = {}) {
    const pictures = path.join(folder, 'pictures');
    let seen = 0,
      playing = false;
    const timer = setInterval(() => {
      let files = [];
      try {
        files = fs.readdirSync(pictures).filter(name => name.endsWith('.png'));
      } catch {
        return;
      }
      if (files.length <= seen) return;
      seen = files.length;
      record.progress = {
        pictures: seen,
        latest: path
          .relative(this.folder(record.id), path.join(pictures, files.sort().at(-1)))
          .split(path.sep)
          .join('/')
      };
      this.at(record, record.step, `${detail}，已经拍下 ${seen} 张画面`);
    }, LOOK_MS);
    try {
      return await this.command(
        record,
        tools,
        'study',
        [
          '--source',
          record.source,
          '--out',
          folder,
          ...(record.classicEngine ? ['--classic-modules', record.classicEngine] : []),
          ...steps.flatMap(file => ['--steps', file])
        ],
        {
          signal,
          onLine: line => {
            heartbeat();
            if (!playing && line.startsWith('Playing ')) {
              playing = true;
              this.at(record, record.step, detail);
            }
          }
        }
      );
    } finally {
      clearInterval(timer);
    }
  }

  async #study(record, tools, signal) {
    this.at(record, 'study', '正在读源码，拼出能断网运行的旧游戏');
    const home = this.folder(record.id),
      study = path.join(home, 'study'),
      sources = printOfSources(record.source);
    // One that is half written does not pass for one that is whole.
    removeTree(study);
    const report = await inNewFolder(home, 'study', async folder => {
      const report = await this.play(record, { tools, signal }, folder);
      await renameWithRetry(folder, study);
      return report;
    });
    record.study = studied(study, report, { played: Boolean(this.browser()), engine: Boolean(record.classicEngine) });
    record.sources = sources;
    this.save(record);
  }

  /**
   * Has the tool make the project `id`, and gives it to `take`. Wing lists the folders that hold a project right below
   * the root of new games. One still being made lies deeper.
   */
  #convert(record, { tools, signal }, id, take) {
    return inNewFolder(this.createRoot(), `.egret5-${record.id}`, async folder => {
      fs.mkdirSync(folder, { recursive: true });
      const made = path.join(folder, 'project');
      const report = await this.command(
        record,
        tools,
        'rewrite',
        [
          ...['--source', record.source, '--study', path.join(this.folder(record.id), 'study')],
          // A name may begin with a hyphen, as a flag does.
          ...['--out', made, '--id', id, `--title=${record.title}`]
        ],
        { signal, onLine: () => heartbeat() }
      );
      await take(made, report);
    });
  }

  async #make(record, tools, signal) {
    this.at(record, 'project', '正在转换图片、界面、声音和数据');
    const root = this.createRoot(),
      id = newProjectId(record, name => fs.existsSync(path.join(root, name)) || this.projectDir(name));
    await this.#convert(record, { tools, signal }, id, async (made, report) => {
      this.at(record, 'project', '正在放进工作区');
      await renameWithRetry(made, path.join(root, id));
      record.projectId = id;
      record.made = {
        slots: report.slots,
        skins: report.skins,
        controls: report.controls,
        tables: report.tables,
        actors: report.actors?.length ?? 0,
        kept: report.modules?.kept?.length ?? 0,
        anew: report.modules?.anew?.length ?? 0,
        libraries: (report.libraries ?? []).map(one => one.name),
        problems: [...new Set([...(record.study.problems ?? []), ...(report.problems ?? [])])].slice(0, 60)
      };
      // What was written and compared before was another project, which is gone.
      Object.assign(record, { reviews: [], rewrite: null });
      this.save(record);
    });
    // It stands in the workspace now. A stop does not leave it there without its first version and words.
    await this.adopt({ projectId: id, dir: path.join(root, id), says: firstWords(record) });
  }

  /**
   * A project made while the original could not be played has none of its pictures, which whoever writes the game goes
   * by. Once it was played they are taken from a project the tool makes anew, and nothing else of that one.
   */
  async #bringScreens(record, { tools, dir, signal }) {
    const screens = 'design/original/screens';
    if (!record.study?.complete || fs.existsSync(path.join(dir, screens))) return;
    this.at(record, 'project', '把原来的画面放进工程');
    await this.#convert(record, { tools, signal }, record.projectId, async made => {
      if (fs.existsSync(path.join(made, screens)))
        fs.cpSync(path.join(made, screens), path.join(dir, screens), { recursive: true });
    });
  }

  /** Has the game written anew by the creator's agent, or goes on with that, or compares it as it stands. */
  async rewrite(id, { review = false, buildId = '', ...options } = {}) {
    const record = this.#record(id);
    if (this.running.has(id)) throw new ImportError(409, 'IMPORT_RUNNING', '这次导入正在进行。');
    const dir = record.projectId && this.projectDir(record.projectId);
    if (!dir) throw new ImportError(409, 'IMPORT_NO_PROJECT', '新工程还没有建好，或者已经不在工作区里。');
    await this.rewriter.admit(record, { dir, review });
    this.#go(record, { kind: review ? 'compare' : 'rewrite', buildId }, async signal => {
      const tools = await this.ready(record, signal);
      if (!review)
        await this.#bringScreens(record, { tools, dir, signal }).catch(error => {
          // An agent can do without them, such as where the old project is gone by now.
          if (signal.aborted) throw error;
        });
      await this.rewriter.run(record, { ...options, tools, dir, review, signal, imports: this });
      record.state = 'made';
    });
    return this.snapshot(record);
  }

  stop(id) {
    const running = this.running.get(this.#record(id).id);
    if (running) this.jobs.stop(running.buildId);
    return this.snapshot(this.#record(id));
  }

  /** Takes an import off the list with its pictures and reports. The game made of it, and the old project, stay. */
  remove(id) {
    const record = this.#record(id);
    if (this.running.has(id)) throw new ImportError(409, 'IMPORT_RUNNING', '这次导入正在进行，请先停止它。');
    this.records.delete(id);
    removeTree(this.folder(record.id));
    clearAway(this.createRoot(), `.egret5-${record.id}`);
  }

  get(id) {
    return this.snapshot(this.#record(id));
  }

  /** Whether an agent is here to rewrite a game, and in the workbench's words why not. */
  agent() {
    return this.rewriter?.agent() ?? null;
  }

  list() {
    return [...this.records.values()]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(record => this.snapshot(record));
  }

  /** A picture or a report of an import, as a file; null for anything else, a link that leads out of it included. */
  file(id, name) {
    if (!this.records.has(id) || !SHOWN.test(name)) return null;
    const file = path.join(this.folder(id), name);
    try {
      const real = fs.realpathSync(file),
        inside = path.relative(fs.realpathSync(this.folder(id)), real);
      return inside.startsWith('..') || path.isAbsolute(inside) || !fs.statSync(real).isFile() ? null : real;
    } catch {
      return null;
    }
  }

  /**
   * Whether the game is finished: every entry settled as the tool reads the ledger too, and compared since anything of
   * it was last changed, alike in every window it was seen in.
   */
  #finished(record, dir, ledger, review) {
    return Boolean(
      dir &&
        ledger &&
        !ledger.open &&
        record.study?.complete &&
        review?.passed &&
        review.whole &&
        review.settled &&
        !review.outdated
    );
  }

  /** What the workbench shows of an import. */
  snapshot(record) {
    const dir = (record.projectId && this.projectDir(record.projectId)) || null,
      ledger = dir && ledgerOf(dir),
      last = record.reviews.at(-1) ?? null,
      // While an agent writes, the game changes all the time, and every line it says asks for a snapshot.
      review = last && {
        ...last,
        outdated: Boolean(dir && record.state !== 'running' && this.rewriter?.outdated(last, dir))
      },
      complete = this.#finished(record, dir, ledger, review),
      { made, study } = record;
    return {
      id: record.id,
      title: record.title,
      source: record.source,
      engineVersion: record.engineVersion,
      classicEngine: record.classicEngine,
      withoutPlaying: record.withoutPlaying,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      // A finished game stays one when another comparison of it is stopped or fails.
      state: complete && record.state !== 'running' ? 'done' : record.state,
      step: record.step,
      detail: record.detail,
      buildId: record.buildId ?? '',
      progress: record.progress ?? null,
      problems: record.problems,
      error: record.error,
      steps: IMPORT_STEPS.map(([id, name]) => ({
        id,
        name,
        state: this.#stepState(record, id, { dir, ledger, review })
      })),
      study,
      project: record.projectId ? { id: record.projectId, exists: Boolean(dir), ...made } : null,
      ledger,
      rewrite: record.rewrite ?? null,
      review,
      complete,
      says: says(record, { dir, ledger, review, complete })
    };
  }

  #stepState(record, step, { dir, ledger, review }) {
    if (record.state === 'running' && record.step === step) return 'running';
    const done = {
      tools: record.step !== 'tools',
      study: record.study?.complete === true,
      project: Boolean(dir),
      rewrite: Boolean(ledger && !ledger.open && !refuses(review)),
      review: Boolean(review?.passed && review.whole && !review.outdated)
    }[step];
    if (done) return 'done';
    const trouble = record.step === step && ['failed', 'waiting', 'stopped'].includes(record.state);
    if (trouble || (step === 'study' && record.study)) return 'lacking';
    return (step === 'rewrite' && (record.rewrite || refuses(review))) || (step === 'review' && review)
      ? 'lacking'
      : 'todo';
  }

  /** Stops every import and waits for its browser to end. */
  async close() {
    this.closed = true;
    const all = [...this.running.values()];
    for (const { buildId, controller } of all) {
      this.jobs.stop(buildId);
      controller.abort();
    }
    await Promise.race([Promise.allSettled(all.map(one => one.promise)), wait(END_MS)]);
  }
}

/** What is kept of a study's report and of the pictures beside it. */
export function studied(folder, report, { played = true, engine = false } = {}) {
  const { scenes = [], errors = [] } = readJson(path.join(folder, 'ledger.json'))?.play ?? {};
  let stops = (report.stops ?? []).map(stop => explained(stop, engine));
  // The tool was given no browser on purpose, so it is not the browser that failed.
  if (!played)
    stops = [
      ...stops.filter(stop => stop.code !== 'COMPARE_BROWSER'),
      {
        code: 'NO_BROWSER',
        message: '这台电脑上没有找到 Edge、Chrome 或 Chromium，没法运行原来的游戏给它拍画面。',
        help: '装上其中一个，再接着做。'
      }
    ];
  return {
    complete: report.status === 'studied',
    at: now(),
    pictures: scenes
      .filter(scene => typeof scene.picture === 'string')
      .slice(0, 400)
      .map(({ name, picture }) => ({ name, file: `study/${picture}` })),
    units: report.units,
    does: report.does,
    ran: report.ran,
    notRun: report.notRun,
    skins: report.skins,
    resources: report.resources,
    outside: report.outside ?? [],
    stops,
    problems: (report.problems ?? []).slice(0, 20),
    notes: [...(report.notes ?? []).map(noted).filter(Boolean), ...troubleOf(errors)],
    failures: (report.failures ?? []).slice(0, 10)
  };
}

/** What went wrong in the old game while it was played, for a creator who wonders at the pictures of it. */
function troubleOf(errors) {
  const said = errors.flatMap(error => {
    const [, kind, text = ''] = /^(missing file|exception|logged exception): ([^|]+)/.exec(error) ?? [],
      words = text.trim();
    // An object that was thrown tells nothing of itself.
    if (!words || words === 'Object') return [];
    return [kind === 'missing file' ? `缺文件 ${words.replace(/^\//, '')}` : words];
  });
  if (!said.length) return [];
  const more = said.length > 3 ? `，一共 ${said.length} 处` : '';
  return [
    {
      code: 'STUDY_TROUBLE',
      message: `原来的游戏运行时出过错，画面可能不完整：${said.slice(0, 3).join('；')}${more}。`,
      original: errors.join('\n').slice(0, 2000)
    }
  ];
}

/** What the tool noted beside a study, where the creator should know it. */
function noted({ code, message }) {
  const says = {
    PORT_PAGE_CHOICE:
      '工程有两个启动网页，设置不一样。这里用的是 index.html；玩家玩到的是另一个时，速度和画面大小可能不同。',
    PORT_ENGINE_VERSION: '工程写的引擎版本和它带的引擎脚本不一样，以脚本为准。',
    PORT_MODULE_REPLACED: '工程用的 res 模块后来被 assetsmanager 取代了，这里用后者。',
    PORT_COMPILED_SCRIPTS: '用的是上次编译出来的脚本，之后改过的源码不在里面。'
  }[code];
  return says && { code, message: says, original: message };
}

/** What the game's conversation begins with: what stands, what does not, and where the rest is written down. */
function firstWords({ title, made, study, engineVersion }) {
  return [
    `《${title}》从白鹭 ${engineVersion || 5} 建成了白鹭 7 工程，能打开、运行和修改。游戏还没有重写：现在运行起来看到的是转换好的界面图廊。`,
    `已经转好：图片、声音等 ${made.slots} 个槽位，界面 ${made.skins} 个，数据表 ${made.tables} 张，原样保留的规则 ${made.kept} 个文件。`,
    `还要重写：${made.anew} 个文件，都列在 design/ledger.json 里；原来的代码在 design/original/src，怎样写在 design/how.md。`,
    study.complete
      ? `原来的画面拍了 ${study.pictures.length} 张，在 design/original/screens，重写以后用它们逐屏对照。`
      : `原来的画面还没有拍到（${study.stops[0]?.message ?? '旧游戏没有运行起来'}），拍到以前不能对照，也就不能算完成。`,
    '在“更多 → 导入白鹭 5 项目”里可以把重写交给 Agent，也可以自己照着写。'
  ].join('\n\n');
}

/** Whether the tool, asked since the last change, did not take every entry of the ledger as settled. */
const refuses = review => Boolean(review && !review.settled && !review.outdated);

/** How many entries of a ledger (`ledgerOf`) are open, or not settled as the tool reads them (`review`), in words. */
export function openEntries(ledger, review) {
  if (!ledger) return '台账 design/ledger.json 读不了，看不出写到哪里';
  if (ledger.open) return `台账 ${ledger.entries} 条里还有 ${ledger.open} 条没有着落`;
  return refuses(review) ? `台账都填了，但有 ${review.unsettled} 条不算数` : `台账 ${ledger.entries} 条都有着落`;
}

/** Why a look compared no screen (`lacks`), in the workbench's words. */
export const UNCOMPARED = {
  original: '没有拍到原来的画面',
  ledger: '台账读不了',
  export: '导不出网页版',
  broken: '步骤脚本都不能用',
  steps: '没有能同时玩两边的步骤脚本'
};

/** What a finished game is said to be: what was settled, and how many screens that rests on. */
export function finishedWords(ledger, { screens }) {
  const seen = screens.same + screens.close + screens.explained,
    meant = screens.explained ? `，除了有意不同的 ${screens.explained} 个` : '';
  return `重写完成：台账 ${ledger.entries} 条都有着落，和原作对照过 ${seen} 个画面${meant}，没有玩家看得见的差别。`;
}

/** One sentence of how far an import is, which never says more than was done and checked. */
function says(record, { dir, ledger, review, complete }) {
  const { state, step, projectId, study, error, problems } = record,
    name = Object.fromEntries(IMPORT_STEPS)[step];
  if (state === 'running') return record.detail || `正在${name}`;
  if (state === 'waiting') return `停在“${name}”：${problems[0]?.message ?? '还缺东西'}`;
  if (!projectId) {
    if (state === 'failed') return `没有做成，停在“${name}”：${error.message}`;
    return `停在“${name}”，做好的部分都留着，可以接着做。`;
  }
  if (!dir) return '新工程已经不在工作区里。原来游戏的资料还在，可以再建一个。';
  if (complete) return finishedWords(ledger, review);
  const parts = [
    ledger?.open === 0
      ? `${openEntries(ledger, review)}，${refuses(review) ? '' : '但'}还不能算完成`
      : `新工程能打开和修改，但游戏还没有重写完：${openEntries(ledger)}`
  ];
  if (!study?.complete) parts.push('没有拍到原来的画面，还不能对照');
  else if (!review) parts.push('还没有和原作对照过');
  else if (review.outdated) parts.push('上次对照以后工程又改过，要再对照一次');
  else if (!review.compared) parts.push(`还没有比过画面：${UNCOMPARED[review.lacks]}`);
  else if (!review.passed) parts.push(`上次对照还有 ${review.open} 处不同`);
  else if (!review.whole) parts.push('这一种屏幕上对照通过了，还要换两种屏幕再对照一次');
  const why =
    state === 'failed' ? `上次停在“${name}”：${error.message}` : state === 'stopped' ? `停在“${name}”，可以接着做` : '';
  return `${parts.join('；')}。${why}${why && !/[。！？]$/.test(why) ? '。' : ''}`;
}
