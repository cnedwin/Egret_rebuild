// SPDX-License-Identifier: Apache-2.0
/**
 * The builds Wing runs for the creator: a new game, a change, a step of a guided creation, a repair. Each is known to
 * the server while it runs, so that the workbench can show where it is after a reload, how long it has taken and may
 * take, with which agent, model and effort, and so that the creator can stop it. A finished build is kept, with its
 * duration, so that the next one can be compared with it, and a build Wing was closed during is told as interrupted.
 *
 * The build a piece of work belongs to travels with it through its awaits (`AsyncLocalStorage`): the agent it starts,
 * the progress it reports and the checks between its turns find it with `currentBuild()` and stop with it.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const context = new AsyncLocalStorage();

/** Thrown where a stopped build would otherwise go on: the route answers that it was stopped. */
export class BuildStopped extends Error {
  constructor() {
    super('构建已停止');
    this.name = 'BuildStopped';
    this.code = 'BUILD_STOPPED';
  }
}

/** Refused: a build already works on the project. */
export class BuildBusy extends Error {
  constructor(job) {
    super(`这个项目正在构建（${job.title || '进行中'}），等它完成或先停止它`);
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
  done: 'finish'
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

const KINDS = { create: '新游戏', edit: '修改', guided: '分步创作', heal: '自愈修复' };
const RUNNING = new Set(['running', 'stopping']);
const KEEP_FINISHED = 30;
const NOTES = 8;

export class BuildJobs {
  /**
   * `file` keeps the builds between runs of Wing; `onChange(snapshot)` hears of every change of a build.
   */
  constructor({ file = null, onChange = () => {}, now = () => Date.now() } = {}) {
    this.file = file;
    this.onChange = onChange;
    this.now = now;
    this.jobs = new Map();
    this.load();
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
      const job = { ...entry, controller: new AbortController() };
      if (RUNNING.has(job.state)) {
        // Wing was closed while it worked: the build did not finish, and nothing of it was kept.
        job.state = 'interrupted';
        job.endedAt = job.updatedAt || job.startedAt;
        job.error = 'Wing 在构建时被关闭，这次构建没有完成';
        changed = true;
      }
      this.jobs.set(job.id, job);
    }
    if (changed) this.save();
  }

  save() {
    if (!this.file) return;
    const finished = [...this.jobs.values()]
      .filter(job => !RUNNING.has(job.state))
      .sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0))
      .slice(0, KEEP_FINISHED);
    const running = [...this.jobs.values()].filter(job => RUNNING.has(job.state));
    for (const job of this.jobs.values()) {
      if (!RUNNING.has(job.state) && !finished.includes(job)) this.jobs.delete(job.id);
    }
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify({ builds: [...running, ...finished].map(job => this.record(job)) }, null, 2)
      );
      fs.renameSync(tmp, this.file);
    } catch {}
  }

  /** What is saved of a build: everything but its controller, its agents and its pictures. */
  record(job) {
    const { controller, shots, ...kept } = job;
    return kept;
  }

  /**
   * Starts a build. `id` may come from the workbench, so that it knows its build before the first report. Refused
   * with `BuildBusy` when a build already works on the same project.
   */
  start({ id = '', kind = 'edit', projectId = null, title = '' } = {}) {
    if (projectId) {
      const busy = this.runningFor(projectId);
      if (busy) throw new BuildBusy(this.snapshot(busy));
    }
    const at = this.now();
    const job = {
      id: /^[\w-]{8,64}$/.test(String(id)) && !this.jobs.has(id) ? String(id) : crypto.randomUUID(),
      kind: KINDS[kind] ? kind : 'edit',
      projectId: projectId || null,
      title: plainLine(title).slice(0, 80),
      state: 'running',
      startedAt: at,
      updatedAt: at,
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
      shots: [],
      controller: new AbortController()
    };
    this.jobs.set(job.id, job);
    this.save();
    this.changed(job);
    return job;
  }

  /**
   * Runs `fn` as the work of `job` and finishes the build with what it resolved or threw. `describe(result)` may name
   * the project the build made or changed and its title.
   */
  run(job, fn, describe = () => ({})) {
    return context.run(job, async () => {
      try {
        const result = await fn();
        if (job.controller.signal.aborted) {
          this.finish(job, { state: 'stopped' });
        } else {
          this.finish(job, { state: 'done', ...(describe(result) || {}) });
        }
        return result;
      } catch (error) {
        const stopped = error instanceof BuildStopped || job.controller.signal.aborted;
        this.finish(job, {
          state: stopped ? 'stopped' : 'failed',
          error: stopped ? '' : plainLine(error?.message || String(error)).slice(0, 400)
        });
        throw stopped && !(error instanceof BuildStopped) ? new BuildStopped() : error;
      }
    });
  }

  finish(job, { state, error = '', projectId, title } = {}) {
    if (!RUNNING.has(job.state)) return;
    const at = this.now();
    job.state = state;
    job.endedAt = at;
    job.updatedAt = at;
    job.error = error;
    if (projectId) job.projectId = projectId;
    if (title) job.title = plainLine(title).slice(0, 80);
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
    let notable = false;
    if (phase === 'cli-activity') {
      if (Number.isFinite(event.chars)) job.chars = event.chars;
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
          currentAt: at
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

  /** Asks a running build to stop: its agents are ended, and its work stops at the next step. */
  stop(id) {
    const job = this.jobs.get(id);
    if (!job || !RUNNING.has(job.state)) return null;
    job.state = 'stopping';
    job.updatedAt = this.now();
    job.detail = '正在停止…';
    job.controller.abort();
    this.changed(job);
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
          titles: job.milestone.titles
        }
      : null;
    return {
      id: job.id,
      kind: job.kind,
      kindName: KINDS[job.kind] || job.kind,
      projectId: job.projectId,
      title: job.title,
      state: job.state,
      startedAt: job.startedAt,
      updatedAt: job.updatedAt,
      endedAt: job.endedAt,
      error: job.error,
      stage: job.stage,
      stageName: STAGE_NAMES[job.stage] || job.stage,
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
      shots: job.shots || []
    };
  }

  changed(job) {
    try {
      this.onChange(this.snapshot(job));
    } catch {}
  }
}
