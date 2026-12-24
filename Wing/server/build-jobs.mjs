// SPDX-License-Identifier: Apache-2.0
/**
 * The builds Wing runs for the creator: a new game, a change, a step of a guided creation, a repair. Each is known to
 * the server while it runs, so that the workbench can show where it is after a reload, how long it has taken and may
 * take, with which agent, model and effort, and so that the creator can stop it. A finished build is kept, with its
 * duration, so that the next one can be compared with it, and a build Wing was closed during is told as interrupted.
 *
 * The build a piece of work belongs to travels with it through its awaits (`AsyncLocalStorage`): the agent it starts,
 * the progress it reports and the checks between its turns find it with `currentBuild()` and stop with it.
 *
 * A build runs for hours unattended, and nothing may keep it waiting unseen. Every progress report, every line its agent
 * writes and every change in its game's folder is a heartbeat (`heartbeat`, `watchBuildFolder`); a build without one
 * for the stall time (`watch`) has its agent's turn ended, and a build still without one is ended as stalled. An error
 * no code caught while the build worked ends the build with that error (`failCurrentBuild`). A build may pause until
 * the creator resumes it (`pauseBuild`), and records where its work lies (`noteCheckpoint`), so that one Wing was closed
 * during, or one that stalled, can be taken up again.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_STALL_MINUTES, stalledBuildMessage } from './agent-environment.mjs';
import { writeFileDurable } from './durable-file.mjs';

export { DEFAULT_STALL_MINUTES };

const context = new AsyncLocalStorage();

/** Thrown where a stopped build would otherwise go on: the route answers that it was stopped. */
export class BuildStopped extends Error {
  constructor() {
    super('构建已停止');
    this.name = 'BuildStopped';
    this.code = 'BUILD_STOPPED';
  }
}

/**
 * The build was ended by Wing while its work still ran: it stalled (`BUILD_STALLED`), or an error no code caught ended
 * it (`BUILD_FAILED`). The request that started it answers with this.
 */
export class BuildEnded extends Error {
  constructor(code, message, job = null) {
    super(message);
    this.name = 'BuildEnded';
    this.code = code;
    this.job = job;
  }
}

/** Refused: a build already works on the project. */
export class BuildBusy extends Error {
  constructor(job, message = `这个项目正在构建（${job.title || '进行中'}），等它完成或先停止它`) {
    super(message);
    this.name = 'BuildBusy';
    this.code = 'BUILD_RUNNING';
    this.job = job;
  }
}

/** The build the current piece of work belongs to; null outside one. */
export function currentBuild() {
  return context.getStore() ?? null;
}

/** Whether the current build was asked to stop. */
export function buildStopped() {
  return Boolean(context.getStore()?.controller.signal.aborted);
}

/** Throws `BuildStopped` when the current build was asked to stop. */
export function throwIfStopped() {
  if (buildStopped()) throw new BuildStopped();
}

/**
 * Runs `fn` when the current build is stopped (at once when it already is); returns what removes it. Outside a build
 * nothing is registered.
 */
export function onBuildStop(fn) {
  const signal = context.getStore()?.controller.signal;
  if (!signal) return () => {};
  if (signal.aborted) {
    fn();
    return () => {};
  }
  signal.addEventListener('abort', fn, { once: true });
  return () => signal.removeEventListener('abort', fn);
}

/**
 * Runs `fn({ minutes })` when the current build stalls while it is registered: an agent's turn registers to be ended.
 * Returns what removes it. Outside a build nothing is registered.
 */
export function onBuildStall(fn) {
  const job = context.getStore();
  if (!job?.stallListeners) return () => {};
  job.stallListeners.add(fn);
  return () => job.stallListeners.delete(fn);
}

/** Records that the build `job` (the current one by default) is alive: its agent wrote, or its folder changed. */
export function heartbeat(job = context.getStore()) {
  if (job) job.beatAt = job.owner ? job.owner.now() : Date.now();
}

/**
 * Watches the folder `dir` of the current build: every change in it is a heartbeat. Returns what ends the watch, which
 * is ended before the folder is moved or removed. Where the platform cannot watch a folder, nothing is watched.
 */
export function watchBuildFolder(dir) {
  const job = context.getStore();
  if (!job) return () => {};
  let watcher;
  try {
    // The folder's own long path: on Windows a path with an 8.3 short name in it (`RUNNER~1` in the temporary folder of
    // GitHub's Windows runners) is reported back by the system in its long form, and libuv's recursive watch then fails
    // an assertion (`fs-event.c`, `!_wcsnicmp(filename, dir, dirlen)`) that ends the whole process.
    watcher = fs.watch(fs.realpathSync.native(dir), { recursive: true }, () => heartbeat(job));
    watcher.on('error', () => {});
  } catch {
    return () => {};
  }
  return () => {
    try {
      watcher.close();
    } catch {}
  };
}

/**
 * Ends the current build with `error`, which no code caught while it worked (`uncaughtException`,
 * `unhandledRejection`): the build is failed with the error, its agent ended, and its request answers. A build being
 * stopped, or an error of a stop, is left to the stop. Returns the build, or null outside one.
 */
export function failCurrentBuild(error, kind = 'uncaughtException') {
  const job = context.getStore();
  if (!job?.owner || !RUNNING.has(job.state) || job.state === 'stopping') return null;
  if (error instanceof BuildStopped || error?.code === 'BUILD_STOPPED') return null;
  const what = kind === 'unhandledRejection' ? '未处理的 Promise 拒绝' : '未捕获的异常';
  const said = String(error?.message || error || '').split('\n')[0];
  job.owner.end(job, {
    state: 'failed',
    code: 'BUILD_FAILED',
    error: `Wing 内部出错（${what}），这次构建没能继续：${said}`
  });
  return job;
}

/**
 * Pauses the current build until the creator resumes it: `cause` and `message` say why and what to do. Resolves when
 * it is resumed; rejects with `BuildStopped` when it is stopped instead. Null outside a build, which cannot pause.
 */
export function pauseBuild({ cause = 'environment', message = '' } = {}) {
  const job = context.getStore();
  if (!job?.owner) return null;
  return job.owner.pause(job, { cause, message });
}

/**
 * Records where the current build's work lies (`dir`, the studio folder) and what a resume needs (the brief, the
 * choices, the milestones built), merged into what it recorded before. When an edit or cleanup depends on the
 * record, require it on disk first. An adoption updates the earlier checkpoint, not the new job doing the work.
 */
export function noteCheckpoint(patch, { required = false, earlier } = {}) {
  const current = context.getStore();
  if (!current?.owner || !patch) return;
  const job = earlier ? [...current.owner.jobs.values()].find(item => item.checkpoint === earlier) : current;
  if (!job) throw new Error('找不到要恢复的构建记录，请保留工作文件夹');
  const previous = job.checkpoint;
  job.checkpoint = { ...previous, ...patch };
  try {
    job.owner.save({ required: required ? job : null });
  } catch (cause) {
    // A later progress report must not save the failed transition.
    job.checkpoint = previous;
    throw Object.assign(new Error('无法保存构建记录，请检查磁盘空间或文件占用后重试', { cause }), {
      code: 'BUILD_CHECKPOINT_FAILED'
    });
  }
}

/** Names the project the current build now works on: a resumed build adopts its game, then builds on it. */
export function setBuildProject(projectId, title = '') {
  const job = context.getStore();
  if (!job?.owner || !projectId) return;
  job.projectId = projectId;
  if (title) job.title = plainLine(title).slice(0, 80);
  job.owner.save();
  job.owner.changed(job);
}

/** Whether the current build's working folder is to be kept: Wing ended it, and it may be resumed. */
export function buildKeepsWork() {
  return context.getStore()?.keepWork === true;
}

/** The stages a build goes through, in order, as the creator reads them. */
export const BUILD_STAGES = ['prepare', 'plan', 'build', 'check', 'playtest', 'review', 'finish'];
export const STAGE_NAMES = {
  prepare: '准备',
  plan: '规划',
  build: '搭建',
  check: '检查与测试',
  playtest: '试玩',
  review: '评审与打磨',
  finish: '完成'
};

const PHASE_STAGE = {
  analyze: 'prepare',
  context: 'prepare',
  memory: 'prepare',
  retrieve: 'prepare',
  plan: 'plan',
  milestone: 'build',
  synth: 'build',
  surgical: 'build',
  'auto-heal': 'build',
  check: 'check',
  playtest: 'playtest',
  review: 'review',
  animate: 'finish',
  apply: 'finish',
  mount: 'finish',
  guard: 'finish',
  done: 'finish',
  // An Egret 5 game on its way into Wing (`egret5-import.mjs`).
  'import-tools': 'prepare',
  'import-study': 'plan',
  'import-project': 'build',
  'import-rewrite': 'build',
  'import-review': 'review'
};

/**
 * The stage a progress phase belongs to. An agent's turn (`cli`, `llm`) belongs to the stage of its kind of turn: a
 * plan to planning, a build to building, a review to the review; a fix belongs to the stage that asked for it.
 */
export function stageOf(phase, { turn = '', current = 'prepare' } = {}) {
  if (phase === 'cli' || phase === 'llm') {
    if (turn === 'plan') return 'plan';
    if (turn === 'build') return 'build';
    if (turn === 'review') return 'review';
    return current === 'prepare' || current === 'finish' ? 'build' : current;
  }
  return PHASE_STAGE[phase] ?? current;
}

/** A line of progress as the creator reads it: no picture characters, no leading marks. */
export function plainLine(text) {
  return String(text ?? '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * How long the milestones still to build in this run may take, at the pace of those built: null before the second
 * begins. `through` is how many this run builds; `index` the one under way (1-based).
 */
export function remainingMinutes({ index, through, firstAt, currentAt }, now) {
  if (!through || !index || index < 2 || index > through || firstAt == null || currentAt == null) return null;
  const pace = (currentAt - firstAt) / (index - 1);
  const left = pace * (through - index + 1) - (now - currentAt);
  return Math.max(1, Math.round(left / 60000));
}

const KINDS = {
  create: '新游戏',
  edit: '修改',
  guided: '分步创作',
  brief: '开工说明',
  looks: '目标画面',
  heal: '自愈修复',
  import: '导入白鹭 5 项目',
  rewrite: '重写白鹭 5 游戏',
  compare: '和白鹭 5 原作对照'
};
/** What a stage does in builds of a kind whose work is another than that of making a game. */
const STAGES_OF = {
  import: { plan: '看原来的游戏', build: '建白鹭 7 工程' },
  rewrite: { build: '逐项重写', review: '对照原作' },
  compare: { review: '对照原作' }
};
/** The states of a build at work: it holds its project, and Wing keeps it running. */
const RUNNING = new Set(['running', 'stopping', 'paused']);
/** The states a new game's build may be resumed from, when its working folder is still there. */
const RESUMABLE = new Set(['interrupted', 'stalled', 'failed']);
const KEEP_FINISHED = 30;
const NOTES = 8;

/** What of a build is Wing's own while it runs and is never saved. */
const RUNTIME_FIELDS = ['controller', 'shots', 'owner', 'stallListeners', 'waiter', 'ended', 'keepWork'];

/** A studio folder of Wing's: `studio-<id>`, holding no project. */
function studioFolder(dir) {
  return (
    typeof dir === 'string' &&
    /^studio-[\w-]+$/.test(path.basename(dir)) &&
    !fs.existsSync(path.join(dir, 'wing.project.json'))
  );
}

export class BuildJobs {
  /**
   * `file` keeps the builds between runs of Wing; `onChange(snapshot)` hears of every change of a build. `stallMs()`
   * says how long a build may go without a heartbeat (0: no limit), read again at every look (`watch`). `extend(job)`
   * adds to what the workbench is told of a build what others keep of it: its film (`build-film.mjs`).
   */
  #executing = 0;

  get busy() {
    return this.#executing > 0 || [...this.jobs.values()].some(job => RUNNING.has(job.state));
  }

  constructor({
    accepting = () => true,
    file = null,
    onChange = () => {},
    now = () => Date.now(),
    stallMs = () => DEFAULT_STALL_MINUTES * 60_000,
    extend = () => ({})
  } = {}) {
    this.accepting = accepting;
    this.file = file;
    this.onChange = onChange;
    this.now = now;
    this.stallMs = stallMs;
    this.extend = extend;
    this.jobs = new Map();
    this.timer = null;
    this.load();
  }

  /** A build as Wing keeps it while it runs: the saved fields with those of its own. */
  revive(job) {
    Object.defineProperty(job, 'owner', { value: this, enumerable: false, configurable: true, writable: true });
    job.controller = new AbortController();
    job.stallListeners = new Set();
    return job;
  }

  load() {
    if (!this.file) return;
    let saved = [];
    try {
      saved = JSON.parse(fs.readFileSync(this.file, 'utf8')).builds || [];
    } catch {
      return;
    }
    let changed = false;
    for (const entry of saved) {
      if (!entry?.id) continue;
      const job = this.revive({ ...entry });
      if (RUNNING.has(job.state)) {
        // Wing was closed while it worked: the build did not finish. A new game's folder is kept to be resumed; the
        // copy an edit worked on is removed, and the game stays as it was.
        job.state = 'interrupted';
        job.endedAt = job.updatedAt || job.startedAt;
        job.pause = null;
        job.error = 'Wing 在构建时被关闭，这次构建没有完成';
        const copy = job.checkpoint?.kind !== 'create' ? job.checkpoint?.dir : null;
        if (copy && studioFolder(copy)) {
          try {
            fs.rmSync(copy, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
          } catch {}
          job.error = 'Wing 在修改时被关闭，这次修改没有完成，游戏保持修改前的样子；它的临时副本已清理';
        }
        changed = true;
      }
      this.jobs.set(job.id, job);
    }
    // A build taken up by one that was cut off before the folder became a game is there to be taken up again. It had
    // counted as carried on, and its folder, with every step built in it, was cleared away.
    for (const job of this.jobs.values()) {
      const by = this.jobs.get(job.resumedBy);
      if (by?.state === 'interrupted' && !by.projectId) {
        job.resumedBy = '';
        changed = true;
      }
    }
    if (changed) this.save();
  }

  /**
   * Whether a new game's build may be taken up again: it was interrupted, stalled or failed, and the folder its agent
   * worked in is still there with no project made of it, and with its plan, in the folder or as Wing last held it: an
   * agent writes the file anew by removing it first.
   */
  resumable(job) {
    const dir = job?.checkpoint?.kind === 'create' ? job.checkpoint.dir : null;
    return Boolean(
      job.kind === 'create' &&
        RESUMABLE.has(job.state) &&
        !job.resumedBy &&
        dir &&
        studioFolder(dir) &&
        (fs.existsSync(path.join(dir, 'plan.json')) || (job.checkpoint.plan && fs.existsSync(dir)))
    );
  }

  /** The studio folders resumable builds keep, which no clearing of left folders may take. */
  keptFolders() {
    return new Set(
      [...this.jobs.values()].filter(job => this.resumable(job)).map(job => path.basename(job.checkpoint.dir))
    );
  }

  save({ required } = {}) {
    if (!this.file) return;
    const finished = [...this.jobs.values()]
      .filter(job => !RUNNING.has(job.state))
      .sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0))
      .slice(0, KEEP_FINISHED);
    const running = [...this.jobs.values()].filter(job => RUNNING.has(job.state));
    const kept = [...running, ...finished];
    if (required && !kept.includes(required)) throw new Error('找不到要保存的构建记录');
    for (const job of this.jobs.values()) {
      if (!RUNNING.has(job.state) && !finished.includes(job)) this.jobs.delete(job.id);
    }
    try {
      const bytes = JSON.stringify({ builds: kept.map(job => this.record(job)) }, null, 2);
      if (required) {
        writeFileDurable(this.file, bytes, { keepPrevious: false });
        return;
      }
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, bytes);
      fs.renameSync(tmp, this.file);
    } catch (error) {
      if (required) throw error;
    }
  }

  /** What is saved of a build: everything but its controller, its agents, its waits and its pictures. */
  record(job) {
    const kept = { ...job };
    for (const field of RUNTIME_FIELDS) delete kept[field];
    return kept;
  }

  /**
   * Starts a build. `id` may come from the workbench, so that it knows its build before the first report. Refused
   * with `BuildBusy` when a build already works on the same project.
   */
  start({ id = '', kind = 'edit', projectId = null, title = '' } = {}) {
    if (!this.accepting()) throw Object.assign(new Error('正在核对重启条件。'), { code: 'WING_DRAINING' });
    if (projectId) {
      const busy = this.runningFor(projectId);
      if (busy) throw new BuildBusy(this.snapshot(busy));
    }
    const at = this.now();
    const job = this.revive({
      id: /^[\w-]{8,64}$/.test(String(id)) && !this.jobs.has(id) ? String(id) : crypto.randomUUID(),
      kind: KINDS[kind] ? kind : 'edit',
      projectId: projectId || null,
      title: plainLine(title).slice(0, 80),
      state: 'running',
      startedAt: at,
      updatedAt: at,
      beatAt: at,
      endedAt: null,
      error: '',
      stage: 'prepare',
      stages: { prepare: at },
      detail: '',
      milestone: null,
      agent: '',
      model: '',
      effort: '',
      turn: '',
      turns: 0,
      chars: 0,
      notes: [],
      plan: null,
      pause: null,
      stalls: 0,
      sessionBytes: 0,
      checkpoint: null,
      resumedBy: '',
      // The page of a game not begun yet that this build wrote (`game-brief.mjs`), for a creator who went elsewhere.
      briefId: '',
      shots: []
    });
    this.jobs.set(job.id, job);
    this.save();
    this.changed(job);
    return job;
  }

  /**
   * Runs `fn` as the work of `job` and finishes the build with what it resolved or threw. `describe(result)` may name
   * the project the build made or changed and its title. A build Wing ended while `fn` still ran (`end`) answers at
   * once with `BuildEnded`, whatever `fn` does after.
   */
  run(job, fn, describe = () => ({})) {
    const ended = new Promise((_, reject) => {
      job.ended = reject;
    });
    ended.catch(() => {});
    return context.run(job, async () => {
      try {
        // A stalled worker may outlive its HTTP result. Keep its lease until it actually exits.
        const execute = async () => {
          this.#executing++;
          try {
            return await fn();
          } finally {
            this.#executing--;
          }
        };
        const result = await Promise.race([execute(), ended]);
        if (job.controller.signal.aborted) {
          this.finish(job, { state: 'stopped' });
        } else {
          this.finish(job, { state: 'done', ...(describe(result) || {}) });
        }
        return result;
      } catch (error) {
        if (error instanceof BuildEnded) throw error;
        const stopped = error instanceof BuildStopped || job.controller.signal.aborted;
        this.finish(job, {
          state: stopped ? 'stopped' : 'failed',
          error: stopped ? '' : plainLine(error?.message || String(error)).slice(0, 400)
        });
        if (!stopped) throw error;
        throw Object.assign(error instanceof BuildStopped ? error : new BuildStopped(), { build: this.snapshot(job) });
      }
    });
  }

  /**
   * Ends `job` while its work may still run: as `state` (`stalled` or `failed`) with `error`. Its agent is ended, its
   * folder kept to be resumed, and its request answers with `BuildEnded` (`code`).
   */
  end(job, { state, code, error }) {
    if (!RUNNING.has(job.state)) return;
    job.keepWork = true;
    const waiter = job.waiter;
    job.waiter = null;
    this.finish(job, { state, error: plainLine(error).slice(0, 600) });
    job.controller.abort();
    waiter?.reject(new BuildEnded(code, error, this.snapshot(job)));
    job.ended?.(new BuildEnded(code, error, this.snapshot(job)));
  }

  /**
   * Pauses `job` until `resume`: it keeps its project and its place, and the watch passes it over. Resolves when it is
   * resumed; rejects with `BuildStopped` when it is stopped.
   */
  pause(job, { cause = 'environment', message = '' } = {}) {
    if (job.state !== 'running') return Promise.reject(new BuildStopped());
    const at = this.now();
    job.state = 'paused';
    job.pause = { cause, message: plainLine(message).slice(0, 600), at };
    job.detail = plainLine(message).slice(0, 300);
    job.updatedAt = at;
    const waiting = new Promise((resolve, reject) => {
      job.waiter = { resolve, reject };
    });
    this.save();
    this.changed(job);
    return waiting;
  }

  /** Resumes a paused build: its work goes on from where it paused. Null when the build is not paused. */
  resume(id) {
    const job = this.jobs.get(id);
    if (!job || job.state !== 'paused') return null;
    const at = this.now();
    const waiter = job.waiter;
    job.waiter = null;
    job.state = 'running';
    job.pause = null;
    job.beatAt = at;
    job.updatedAt = at;
    job.detail = '正在继续…';
    this.save();
    this.changed(job);
    waiter?.resolve();
    return this.snapshot(job);
  }

  /** Marks a resumable build as taken up by the build `by`, which carries its work on. */
  markResumed(id, by) {
    const job = this.jobs.get(id);
    if (!job) return;
    job.resumedBy = by;
    this.save();
    this.changed(job);
  }

  /**
   * Looks at the running builds every `everyMs` and stalls those without a heartbeat for `stallMs()` (`checkStalls`).
   * The timer does not keep Wing running; `close` ends it.
   */
  watch({ everyMs = 30_000 } = {}) {
    clearInterval(this.timer);
    this.timer = setInterval(() => this.checkStalls(), everyMs);
    this.timer.unref?.();
    return this;
  }

  close() {
    clearInterval(this.timer);
    this.timer = null;
  }

  /** Stalls each running build whose last heartbeat is older than the stall time; returns those it stalled. */
  checkStalls(now = this.now()) {
    const limit = Number(this.stallMs()) || 0;
    if (limit <= 0) return [];
    const stalled = [];
    for (const job of [...this.jobs.values()]) {
      if (job.state !== 'running' || now - (job.beatAt ?? job.updatedAt) < limit) continue;
      this.stall(job, limit);
      stalled.push(job.id);
    }
    return stalled;
  }

  /**
   * A build with no heartbeat for `limit` ms. An agent's turn under way is ended, and the build gets another `limit`
   * to move; a build with no turn under way (Wing's own work waits) is ended as stalled, its folder kept.
   */
  stall(job, limit) {
    const minutes = Math.max(1, Math.round(limit / 60_000));
    const at = this.now();
    job.stalls = (job.stalls || 0) + 1;
    const listeners = [...(job.stallListeners || [])];
    if (listeners.length) {
      job.beatAt = at;
      job.notes = [...job.notes, { at, text: `已经 ${minutes} 分钟没有任何动静，正在结束卡住的 AI 进程` }].slice(
        -NOTES
      );
      this.save();
      this.changed(job);
      for (const listener of listeners) {
        try {
          listener({ minutes });
        } catch {}
      }
      return 'turn';
    }
    this.end(job, { state: 'stalled', code: 'BUILD_STALLED', error: stalledBuildMessage(minutes) });
    return 'build';
  }

  finish(job, { state, error = '', projectId, title, briefId } = {}) {
    if (!RUNNING.has(job.state)) return;
    const at = this.now();
    job.state = state;
    job.endedAt = at;
    job.updatedAt = at;
    job.error = error;
    if (projectId) job.projectId = projectId;
    if (title) job.title = plainLine(title).slice(0, 80);
    if (briefId) job.briefId = briefId;
    if (state === 'done') {
      job.stage = 'finish';
      job.stages.finish ??= at;
    }
    this.save();
    this.changed(job);
  }

  /** The running build of a project, if one runs. */
  runningFor(projectId) {
    for (const job of this.jobs.values()) if (RUNNING.has(job.state) && job.projectId === projectId) return job;
    return null;
  }

  /**
   * Hears a progress report of the orchestrator and records it on its build: the build the report was made in, or
   * the running build of its project, or the one new game being made.
   */
  progress(event) {
    let job = currentBuild();
    if (!job && event?.projectId) job = this.runningFor(event.projectId);
    if (!job && !event?.projectId) {
      const making = [...this.jobs.values()].filter(entry => RUNNING.has(entry.state) && !entry.projectId);
      if (making.length === 1) job = making[0];
    }
    if (!job || !RUNNING.has(job.state)) return null;
    this.apply(job, event);
    return job;
  }

  apply(job, event) {
    const at = this.now();
    const phase = String(event.phase || '');
    job.updatedAt = at;
    job.beatAt = at;
    let notable = false;
    // A step built (`step-done`): what the agent said it added, in one line, for the step's clip in the growth replay.
    if (job.milestone && Number.isInteger(event.stepDone?.index) && event.stepDone.index > 0) {
      job.milestone.said = {
        ...(job.milestone.said || {}),
        [event.stepDone.index]: plainLine(event.stepDone.said).slice(0, 160)
      };
      notable = true;
    }
    if (phase === 'cli-activity') {
      if (Number.isFinite(event.chars)) job.chars = event.chars;
      // How large the log of the agent's session has grown, after its turn.
      if (Number.isFinite(event.sessionBytes)) {
        job.sessionBytes = event.sessionBytes;
        notable = true;
      }
      if (event.note) {
        job.notes = [...job.notes, { at, text: plainLine(event.note).slice(0, 200) }].slice(-NOTES);
        notable = true;
      }
      if (Array.isArray(event.plan)) {
        job.plan = event.plan.map(entry => ({
          text: plainLine(entry?.text).slice(0, 200),
          done: Boolean(entry?.done)
        }));
        notable = true;
      }
    } else {
      if (phase === 'cli' || phase === 'llm' || (phase === 'review' && event.turn === 'review')) {
        // Each turn of an agent: its name, the model and effort it works with, and the kind of turn.
        if (event.agent && event.agent !== job.agent) {
          job.chars = 0;
          job.plan = null;
        }
        job.agent = String(event.agent || (phase === 'llm' ? '主模型' : job.agent || ''));
        job.model = String(event.model || '');
        job.effort = String(event.effort || '');
        job.turn = String(event.turn || '');
        job.turns += 1;
      }
      const stage = stageOf(phase, { turn: event.turn, current: job.stage });
      if (stage !== job.stage) {
        job.stage = stage;
        job.stages[stage] ??= at;
        notable = true;
      }
      if (phase === 'milestone' && Number.isInteger(event.milestone)) {
        const titles = Array.isArray(event.milestones) ? event.milestones.map(title => plainLine(title)) : [];
        const previous = job.milestone;
        job.milestone = {
          index: event.milestone,
          total: titles.length || previous?.total || event.milestone,
          through: Number.isInteger(event.through) ? event.through : previous?.through || titles.length,
          titles: titles.length ? titles : previous?.titles || [],
          firstAt: previous?.firstAt ?? at,
          currentAt: at,
          // When each step began, for how long each took, and what each added once built.
          begun: { ...(previous?.begun || {}), [event.milestone]: previous?.begun?.[event.milestone] ?? at },
          said: previous?.said || {}
        };
        notable = true;
      } else if (phase === 'plan' && Array.isArray(event.milestones) && !job.milestone) {
        const titles = event.milestones.map(title => plainLine(title));
        job.milestone = {
          index: 0,
          total: titles.length,
          through: titles.length,
          titles,
          firstAt: null,
          currentAt: null
        };
        notable = true;
      }
      if (event.detail) job.detail = plainLine(event.detail).slice(0, 300);
      if (Array.isArray(event.shots) && event.shots.length) {
        job.shots = event.shots
          .map(shot => ({
            label: plainLine(shot?.label).slice(0, 200),
            picture: typeof shot?.picture === 'string' && shot.picture.startsWith('data:image/') ? shot.picture : null
          }))
          .slice(0, 8);
      }
      notable = true;
    }
    if (notable && phase !== 'cli-activity') this.save();
    this.changed(job);
  }

  /** Asks a running build to stop: its agents are ended, and its work stops at the next step. A paused one stops now. */
  stop(id) {
    const job = this.jobs.get(id);
    if (!job || !RUNNING.has(job.state)) return null;
    const waiter = job.waiter;
    job.waiter = null;
    job.state = 'stopping';
    job.pause = null;
    job.updatedAt = this.now();
    job.detail = '正在停止…';
    job.controller.abort();
    this.changed(job);
    waiter?.reject(new BuildStopped());
    return this.snapshot(job);
  }

  get(id) {
    const job = this.jobs.get(id);
    return job ? this.snapshot(job) : null;
  }

  /** The running builds, newest first, and the finished ones Wing remembers. */
  list() {
    const all = [...this.jobs.values()].sort((a, b) => b.startedAt - a.startedAt);
    return {
      running: all.filter(job => RUNNING.has(job.state)).map(job => this.snapshot(job)),
      recent: all.filter(job => !RUNNING.has(job.state)).map(job => this.snapshot(job))
    };
  }

  /** How long finished builds of a kind took on this machine: the average of the last five, in minutes. */
  typical(kind) {
    const done = [...this.jobs.values()]
      .filter(job => job.kind === kind && job.state === 'done' && job.endedAt && job.startedAt)
      .sort((a, b) => b.endedAt - a.endedAt)
      .slice(0, 5);
    if (!done.length) return null;
    const minutes = done.reduce((sum, job) => sum + (job.endedAt - job.startedAt), 0) / done.length / 60000;
    return { minutes: Math.max(1, Math.round(minutes)), count: done.length };
  }

  /** What the workbench is told of a build. */
  snapshot(job) {
    const now = this.now();
    const milestone = job.milestone
      ? {
          index: job.milestone.index,
          total: job.milestone.total,
          through: job.milestone.through,
          titles: job.milestone.titles,
          begun: job.milestone.begun || {},
          said: job.milestone.said || {}
        }
      : null;
    let extended = {};
    try {
      extended = this.extend(job) || {};
    } catch {}
    return {
      id: job.id,
      kind: job.kind,
      kindName: KINDS[job.kind] || job.kind,
      projectId: job.projectId,
      briefId: job.briefId || null,
      title: job.title,
      state: job.state,
      startedAt: job.startedAt,
      updatedAt: job.updatedAt,
      endedAt: job.endedAt,
      error: job.error,
      stage: job.stage,
      stageName: STAGES_OF[job.kind]?.[job.stage] || STAGE_NAMES[job.stage] || job.stage,
      stages: { ...job.stages },
      detail: job.detail,
      milestone,
      remainingMinutes: RUNNING.has(job.state) && job.milestone ? remainingMinutes(job.milestone, now) : null,
      typical: this.typical(job.kind),
      agent: job.agent,
      model: job.model,
      effort: job.effort,
      turn: job.turn,
      turns: job.turns,
      chars: job.chars,
      notes: job.notes,
      plan: job.plan,
      shots: job.shots || [],
      // Why a paused build waits and what to do; whether an ended one can be taken up again, and by which build.
      pause: job.pause || null,
      resumable: RUNNING.has(job.state) ? false : this.resumable(job),
      resumedBy: job.resumedBy || '',
      stalls: job.stalls || 0,
      sessionBytes: job.sessionBytes || 0,
      // The copy the build works in, as the stage plays it, and when its files changed; the build's pictures and clips.
      studioId: extended.studioId || '',
      // The stage size of a new game being made, for the stage to play its copy the way it is held.
      stageSize:
        job.checkpoint?.width > 0 && job.checkpoint?.height > 0
          ? { width: job.checkpoint.width, height: job.checkpoint.height }
          : null,
      draft: extended.draft || null,
      film: extended.film || null,
      firstPicture: extended.firstPicture ?? null
    };
  }

  changed(job) {
    try {
      this.onChange(this.snapshot(job));
    } catch {}
  }
}
