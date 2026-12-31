// SPDX-License-Identifier: Apache-2.0
/**
 * `egret-migrate auto`: takes a game of an older engine to Egret 7 from beginning to end. It gathers the tools, studies and
 * explores the original, begins the new project, has agents write it piece by piece, plays both games side by side
 * until they agree, and hands the project over with what is needed to go on working on it. Everything it knows stands
 * in one folder, so the same command goes on wherever the last one ended.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isFile, isFolder } from '../classic-project.mjs';
import { MIGRATE_VERSION, TARGET_ENGINE_VERSION } from '../compat/versions.mjs';
import { freeName, move, rm } from '../files.mjs';
import { noProject, ORIGINS, originIn, originOf } from '../origins/index.mjs';
import { framesIn } from '../rewrite/live.mjs';
import { findAgents } from './agents.mjs';
import { readJson, textIn } from './gates.mjs';
import { beginVersions, closeFolder, dropLocks, git, keep, readyGit, standStill } from './git.mjs';
import { describeFolder, handOver } from './handover.mjs';
import {
  afresh,
  gameFilesSince,
  isHiccup,
  isLate,
  isPiece,
  mindsShaders,
  noteKept,
  takeByHand,
  takeUp,
  waysTold,
  workThrough,
  writeParts
} from './jobs.mjs';
import { createClock, timeToGo, workToDo } from './pace.mjs';
import { planWork } from './plan.mjs';
import { linesOf, scoutText } from './prompts.mjs';
import { openState } from './state.mjs';
import { COMMAND, gatherTools } from './tools.mjs';
import { checkTold } from './told.mjs';
import { createTurns } from './turns.mjs';
import { copyWays, nameWays, plainName, pressedIn, wayIn, waysIn } from './ways.mjs';
import { startWing } from './wing.mjs';
import { refuseIn, speaksChinese, withHelp } from './say.mjs';
import { checkPlace, renewSite, writeSite } from './site.mjs';
import { placeOfWeb } from './web.mjs';
import { outcomeOf, versionOf } from './words.mjs';

/** The stages, in their order. */
export const STAGES = ['tools', 'study', 'scout', 'rewrite', 'write', 'hand-over'];
const EXPLORE_SECONDS = 900,
  /** So long one way may take when both games are played. A slow computer gets more once it needs that. */
  PLAY_SECONDS = 300,
  /** The original is studied once, so its ways get as long as they may need on any computer. */
  STUDY_SECONDS = 1800,
  WORKERS = 2,
  /** So many minutes the end of a migration waits for an agent that can work again. It can be handed over without one. */
  CHECK_WAITS = 10,
  /** An agent writes steps for what the exploration did not reach, so many times at most. */
  SCOUT_ROUNDS = 2,
  /** With so few things left there is no use in looking for more. */
  FEW = 0.03,
  /** Which options of a migration go to which command. */
  FOR_STUDY = ['old', 'turns', 'view', 'density', 'language', 'query', 'storage', 'seed'],
  FOR_REVIEW = ['old', 'density', 'language', 'query', 'storage', 'seed', 'backend'];

const posix = file => file.split(path.sep).join('/'),
  /** What a command does, as somebody in China would say it. */
  ACTS = { study: '研究原作时', rewrite: '建立新工程时', review: '两边对照时' };

/** One command of this tool as a process of its own, which ends with the migration. It answers with what it prints. */
export function runCommand(args, { signal, tell = () => {}, live, command = COMMAND }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [command, ...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '',
      told = '',
      last = '';
    // What the command shows of its games while it plays them.
    const watch =
        live &&
        setInterval(() => {
          try {
            const now = fs.readFileSync(path.join(live.folder, 'now.json'), 'utf8');
            if (now !== last) live.tell(JSON.parse((last = now)));
          } catch {
            // There is nothing to see yet.
          }
        }, 400),
      end = () => child.kill();
    process.on('exit', end);
    signal?.addEventListener('abort', end, { once: true });
    child.stdout.setEncoding('utf8').on('data', part => (out += part));
    child.stderr.setEncoding('utf8').on('data', part => {
      told = (told + part).slice(-8000);
      const line = part.trim().split('\n').at(-1);
      if (line) tell(line.trim());
    });
    const over = () => {
      clearInterval(watch);
      process.off('exit', end);
      signal?.removeEventListener('abort', end);
    };
    child.on('error', error => {
      over();
      reject(error);
    });
    child.on('close', () => {
      over();
      if (signal?.aborted) return reject(signal.reason);
      try {
        const answer = JSON.parse(out);
        if (answer && typeof answer === 'object') return resolve(answer);
      } catch {
        // It said why in words.
      }
      let why = told.trim().split('\n').slice(-12).join('\n') || out.trim().slice(-2000),
        because;
      try {
        ({ message: why, code: because } = JSON.parse(told.trim().split('\n').at(-1)).diagnostic);
      } catch {
        // The process ended without its last words.
      }
      const [english, chinese] = withHelp(why, because);
      reject(
        Object.assign(new Error(`${args[0]}: ${english}`), {
          ...{ code: 'AUTO_STEP', chinese: `${ACTS[args[0]] ?? args[0]}停下了。${chinese}` }
        })
      );
    });
  });
}

const flags = (options, names) =>
  names.flatMap(name => {
    const value = options[name];
    return value === undefined || value === false ? [] : [value].flat().flatMap(one => [`--${name}`, String(one)]);
  });

/**
 * The windows in which the game is played once more: a longer one, the screen of a phone, and last the first again. The
 * longer one is opened on its side and turned while somebody plays, and is the same as that of the phone otherwise. A
 * mini game and many phones draw with WebGL 2, and this computer with WebGPU, so one of the windows shows the other way.
 */
function windowsFor([width, height]) {
  const tall = height >= width,
    turn = (one, other) => (tall ? `${one}x${other}` : `${other}x${one}`);
  return [
    { id: 'window-long', view: turn(720, 1560), turned: true },
    { id: 'window-phone', view: turn(390, 844), density: 3, backend: 'webgl2' },
    { id: 'window-last', whole: true }
  ];
}

const nameOf = file => path.basename(file, '.mjs'),
  isSame = (one, other) => fs.readFileSync(one).equals(fs.readFileSync(other));
/** The ways that the original plays to their end. One that stops halfway can tell nothing about the new game. */
export function thatEnd(files, failures = []) {
  const name = file => path.basename(file),
    stopped = waysTold(
      files.map(name),
      failures.filter(one => !isLate(one) && !isHiccup(one))
    );
  return files.filter(file => !stopped.includes(name(file)));
}

/** Whether the original did anything at all while it was played. */
function whyNotPlayed(summary, ledger) {
  if (summary.stops?.length) {
    const [told, chinese] = [0, 1].map(n =>
      summary.stops.map(one => withHelp(one.message ?? String(one.code ?? one), one.code)[n]).join('\n')
    );
    return [told, `原作没有跑起来。${chinese}`];
  }
  const thrown = (ledger.play?.errors ?? []).filter(one => /exception: /.test(one));
  // Nothing is known where the files of the running original do not tell which of its code they hold.
  if (summary.does > 10 && summary.ran + summary.notRun > 0 && summary.ran / summary.does < 0.04)
    return [
      `Hardly anything of the original ran while it was played. ${thrown[0] ?? 'Give it what it waits for: `--query`, `--storage`, or `--steps`.'}`,
      `原作几乎没有运行起来。${thrown[0] ?? '它可能在等网址参数、存档或特别的操作，可以用 --query、--storage 或 --steps 给它。'}`
    ];
  return undefined;
}

/** Whether a folder is there and holds anything. */
const isThere = folder => fs.existsSync(folder) && (!isFolder(folder) || fs.readdirSync(folder).length > 0),
  isWithin = (folder, place) => {
    const way = path.relative(folder, place);
    return !way || (!way.startsWith('..') && !path.isAbsolute(way));
  };

/**
 * The options of a migration that goes on. What is given now counts from now on. The source, the project and the
 * language stay as they were, and how far to go is said anew each time.
 */
export function optionsNow({ until: _until, ...before }, given) {
  const { source: _source, out: _out, run: _run, language: _language, ...now } = given;
  return { ...before, ...Object.fromEntries(Object.entries(now).filter(([, value]) => value !== undefined)) };
}

/**
 * Runs a migration to its end, or on from where it stopped. `begun(state, wake)` is called once its folder is open, and
 * `wake` ends whatever it waits for. With `stay` the run waits at its end for what is asked on its page. `command` is
 * the file of this tool that studies, begins and compares.
 */
export async function autoMigrate(options, { signal, stay = false, begun = () => {}, ended = () => {}, command } = {}) {
  const out = path.resolve(options.out),
    folder = path.resolve(options.run ?? `${out}-migration`),
    known = isFile(path.join(folder, 'run.json'));
  if (!known) {
    if (!options.source) refuseIn('AUTO_ARGUMENTS', 'Name the old project with --source.', '用 --source 指出旧工程。');
    const id = originIn(options.source);
    if (!id) refuseIn('AUTO_ARGUMENTS', ...noProject(options.source));
    const trouble = ORIGINS[id].trouble?.(options);
    if (trouble) refuseIn('AUTO_ORIGINAL', ...trouble);
    // Both are folders of this run alone, which may clear them. The old project is only read.
    for (const [place, option] of [
      [out, '--out'],
      [folder, '--run']
    ]) {
      if (isThere(place))
        refuseIn(
          'AUTO_OUTPUT',
          `${place} is there already. Name a new folder with ${option}.`,
          `${place} 已经有东西了。用 ${option} 换一个新文件夹。`
        );
      if (isWithin(path.resolve(options.source), place))
        refuseIn(
          'AUTO_OUTPUT',
          `${place} lies in the old project. Name a folder outside with ${option}.`,
          `${place} 在旧工程里面。用 ${option} 换到旧工程外面。`
        );
    }
    if (isWithin(out, folder))
      refuseIn(
        'AUTO_OUTPUT',
        `${folder} lies in the new project. Name another one with --run.`,
        `${folder} 在新工程里面。用 --run 换一个地方。`
      );
  }
  const state = openState(folder, {
    ...{ tool: MIGRATE_VERSION, engine: TARGET_ENGINE_VERSION, status: 'running', paused: false },
    options: { ...options, source: options.source && path.resolve(options.source), out },
    stages: STAGES.map(id => ({ id, status: 'waiting' })),
    ...{ jobs: [], agents: [], usage: { turns: 0 } },
    ...{ notes: [], questions: [], decisions: [], unreachable: [] }
  });
  const { run } = state,
    isProject = place => isFile(path.join(place, 'wing.project.json'));
  if (!known) {
    const id = originIn(options.source);
    run.origin = { id, name: ORIGINS[id].name };
  }
  // Somebody may have moved the folders since, or have given them another name.
  if (run.options.out !== out && run.jobs.length && !fs.existsSync(run.options.out) && isProject(out)) {
    const work = path.join(folder, 'work'),
      folders = [
        path.join(folder, 'shown'),
        ...(isFolder(work) ? fs.readdirSync(work).map(one => path.join(work, one)) : [])
      ];
    // Git finds its folders by their full names.
    await git(out, ['worktree', 'repair', ...folders.filter(isFolder)], { quiet: true });
    run.options.out = out;
    if (options.source) run.options.source = path.resolve(options.source);
  }
  // Its stages may clear the project they write, so that has to be their own.
  if (run.options.out !== out) {
    state.close();
    refuseIn(
      'AUTO_ARGUMENTS',
      `${folder} is the migration to ${run.options.out}. Name that with --out, or another --run.`,
      `${folder} 里是迁移到 ${run.options.out} 的进度。用 --out 写那个文件夹，或者用 --run 换一个目录。`
    );
  }
  // What is written is written into the project, which nobody can begin anew from here.
  if (run.jobs.length && !isProject(out)) {
    state.close();
    refuseIn(
      'AUTO_OUTPUT',
      `The new project is not in ${out} any more. If you moved it, move it back and run the same command. To begin the whole migration anew, delete ${folder} as well: it holds what was done so far.`,
      `新工程不在 ${out} 了。如果是搬走或改了名，就搬回原处，再运行同一条命令。如果想从头迁移一遍，就把 ${folder} 也删掉，里面是这次迁移的进度。`
    );
  }
  // Every step is a version of this folder alone. In a larger repository it would take in all that is open there.
  if (run.jobs.length && (await git(out, ['rev-parse', '--show-prefix'], { quiet: true }))?.trim()) {
    const whole = (await git(out, ['rev-parse', '--show-toplevel'])).trim();
    state.close();
    refuseIn(
      'AUTO_GIT',
      `${out} belongs to the repository ${whole} by now. auto keeps each step as a version of the new project alone, and would take in everything else that is open there. Nothing was changed. Copy the project to a folder outside of that repository, run \`git init\` in it, and go on there; or have your own agent change the game. \`guard\` and \`web\` work where it is.`,
      `${out} 现在归上层的 Git 仓库 ${whole} 管。auto 每做一步都用 Git 记一个版本，在这里会把那个仓库里别的没写完的东西也一起提交，所以没有开始，什么都没改。要接着用 auto，就把新工程单独放在一个自己的 Git 仓库里；guard 和 web 在这里照样能用。`
    );
  }
  // What was cut off in the middle, as by a power cut, says so by this.
  const wasCut = run.jobs.length > 0 && run.status === 'running',
    // Whoever had left the scout out may want it after all, and the game may get another name.
    wantsScout = run.options.scout === false && options.scout,
    isRenamed = run.jobs.length > 0 && options.title && options.title !== run.options.title;
  run.options = optionsNow(run.options, options);
  if (isRenamed) run.title = run.renamed = options.title;
  // Whatever version began it, this one goes on, and the project will name it.
  if (run.status === 'finished') run.firstDone ??= run.ended;
  Object.assign(run, { ...{ tool: MIGRATE_VERSION, status: 'running', paused: false, leaving: false } });
  Object.assign(run, { failure: undefined, ended: undefined });
  delete run.waiting;
  // Whoever looks sees from the first moment on which game it is.
  run.title ??= run.options.title ?? originOf(run).title(run.options);
  for (const job of run.jobs) Object.assign(job, takeUp(job));

  /** Whatever rests now, by what ends it. */
  const resting = new Set();
  const wake = () => [...resting].forEach(end => end()),
    rest = minutes =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(end, minutes * 60_000);
        function end() {
          clearTimeout(timer);
          resting.delete(end);
          signal?.removeEventListener('abort', end);
          if (signal?.aborted) reject(signal.reason);
          else resolve();
        }
        resting.add(end);
        signal?.addEventListener('abort', end, { once: true });
      }),
    own = name => path.join(folder, name),
    stageOf = id => run.stages.find(one => one.id === id);

  /** Runs one stage, unless it is done. `false` from it says that there was nothing to do. */
  async function stage(id, work, { always = false, minutes } = {}) {
    const one = stageOf(id);
    if (!always && (one.status === 'done' || one.status === 'skipped')) return;
    while (run.paused) await rest(0.02);
    signal?.throwIfAborted();
    state.change(() => Object.assign(one, { status: 'running', began: Date.now(), ended: undefined }));
    state.save();
    state.note('stage', { stage: id, minutes });
    try {
      const worked = await work();
      state.change(() => Object.assign(one, { status: worked === false ? 'skipped' : 'done', ended: Date.now() }));
    } catch (error) {
      state.change(() => Object.assign(one, { status: signal?.aborted ? 'waiting' : 'failed', ended: Date.now() }));
      throw error;
    }
  }

  let tools, agents, wing;
  const given = run.options,
    { source } = given,
    live = stage => what => state.live({ stage, what }),
    common = () => [
      ...flags(tools, ['typescript', 'playwright', 'engine', 'esbuild']),
      ...flags(given, ['executable']),
      ...(given.online ? ['--online'] : [])
    ],
    toolFlags = drop => {
      const list = common();
      return list.filter((one, n) => !drop.includes(one.slice(2)) && !drop.includes(list[n - 1]?.slice(2)));
    };

  /** The folder in which a command shows its games, empty at first, and who hears of it. */
  const liveOf = detail => {
    const place = own('live');
    rm(place);
    return { folder: place, tell: now => state.live({ ...detail, ...now }) };
  };

  /** What none of these ways reaches in the original. One that was taken out may have been the only one that did. */
  const lostIn = (place, ways) =>
    readJson(path.join(own(place), 'ledger.json')).units.flatMap(unit =>
      unit.does
        .filter(one => one.ran === false || (one.by && !one.by.some(way => ways.includes(way))))
        .map(one => `- \`${unit.file}:${one.id}\` ${one.what}`)
    );

  /** Studies the original into a new folder below the run, with these steps. */
  async function study(name, more) {
    const place = own(name),
      show = liveOf({ stage: 'study', act: 'plays' });
    rm(place);
    const summary = await runCommand(
      [
        ...['study', '--source', source, '--out', place, '--live', show.folder, '--seconds', String(STUDY_SECONDS)],
        ...flags(given, [...FOR_STUDY, ...originOf(run).options]),
        ...common(),
        ...more
      ],
      { signal, command, live: show }
    );
    return { place: name, summary };
  }
  /** What is pressed on each way, for the names that people read. */
  const readWays = () =>
    nameWays(
      Object.fromEntries(waysIn(own('steps')).map(file => [nameOf(file), wayIn(fs.readFileSync(file, 'utf8'))]))
    );
  const takeStudy = ({ place, summary }) => {
    const { units, does, skins, skinsSeen = 0 } = summary,
      { page, play } = readJson(path.join(own(place), 'ledger.json')),
      seen = play?.scenes ?? [],
      view = windowOf(given, page),
      texts = new Map(waysIn(own('steps')).map(file => [nameOf(file), fs.readFileSync(file, 'utf8')])),
      ways = [...texts.keys()],
      ran = does - lostIn(place, ways).length;
    state.change(() => {
      run.study = { place, units, does, ran, skins, skinsSeen, view, frames: play?.frames ?? 0 };
      run.ways = readWays();
      // The album: every screen that was seen of the original. What becomes of it is put beside it.
      run.screens = Object.fromEntries(
        seen
          .filter(one => one.picture)
          .flatMap(({ name, picture }) => {
            // A single way does not name itself. A way that was taken out is never compared, so nothing comes of it.
            const way = ways.find(one => name.startsWith(`${one}: `)) ?? (name.includes(': ') ? undefined : ways[0]);
            if (!way) return [];
            const key = name.startsWith(`${way}: `) ? name : `${way}: ${name}`,
              after = pressedIn(texts.get(way))[key.slice(way.length + 2)];
            return [[key, { way, name: key, after, old: `${place}/${picture}`, status: 'old' }]];
          })
      );
    });
    state.note('studied', { does, ran, skins, skinsSeen });
  };

  /** Takes in steps that were given once the original was studied, or were changed since: they are compared too. */
  async function takeWays(files) {
    if (!files.length) return;
    for (const place of ['given', 'steps']) copyWays(files, own(place));
    const added = files.map(file => path.join(own('steps'), plainName(file)));
    state.note('steps-added', { names: added.map(nameOf) });
    if (!run.jobs.length) return;
    await takeByHand(state, out, speaksChinese(given.language));
    copyWays(files, path.join(out, 'design/steps'));
    await keep(out, versionOf('ways', speaksChinese(given.language)));
    await noteKept(state, out);
    const pieces = run.jobs.filter(isPiece),
      last = run.jobs.find(one => one.whole);
    state.change(() => {
      for (const file of added) {
        const job = walkFor(file, pieces),
          known = run.jobs.find(one => one.id === job.id);
        (run.ways ??= {})[nameOf(file)] = wayIn(fs.readFileSync(file, 'utf8'));
        if (known) Object.assign(known, afresh(known));
        else run.jobs.splice(last ? run.jobs.indexOf(last) : run.jobs.length, 0, job);
        if (!last) continue;
        last.all = [...new Set([...(last.all ?? last.steps), ...job.steps])];
        last.needs = [...new Set([...last.needs, job.id])];
      }
      nameWalks(run);
    });
  }

  // The owner may have switched engines. Wing removes engine when the default is chosen,
  // even if the original engineVersion is still present.
  const chosenEngine = () => readJson(path.join(out, 'wing.project.json')).engine ?? 'default';

  async function openWing() {
    if (wing && !wing.ended) return wing;
    if (wing) state.note('wing-again');
    wing = await startWing({ bin: tools.wing, home: own('wing'), signal });
    run.engine = chosenEngine();
    wing.project = await wing.open(out, run.engine);
    return wing;
  }

  // An earlier version of this tool may have begun the run. It called nearly all ways by the same first presses.
  if (run.study && !run.ways)
    state.change(() => {
      run.ways = readWays();
      nameWalks(run);
    });

  try {
    // A migration can resume under a newer CLI before it has even written a project.
    run.engine = run.jobs.length ? chosenEngine() : TARGET_ENGINE_VERSION;
    await begun(state, wake);
    describeFolder(state, speaksChinese(given.language));
    if (state.restored) state.note('restored');
    await stage(
      'tools',
      async () => {
        // Whoever has nobody who can write hears it before anything is fetched.
        const { found, missing } = await findAgents({
            ...{ agents: given.agent, models: given.models, sandbox: given['codex-sandbox'] }
          }),
          ready = found.filter(one => !one.signedOut);
        // One that cannot work yet takes part only when there is no other: its user has time until the first piece.
        agents = ready.length ? ready : found;
        state.change(() => {
          const known = [...run.agents, ...(run.earlier ?? [])];
          run.agents = agents.map(({ name, version, kind }) => ({
            ...{ name, version, kind },
            turns: known.find(one => one.name === name)?.turns ?? 0
          }));
          // The report tells of everybody who worked on the game, and not only of those who go on with it.
          run.earlier = known.filter(one => one.turns && !run.agents.some(other => other.name === one.name));
        });
        // One that is here and takes no part all the same is always told.
        for (const one of missing)
          if (!found.length || given.agent?.length || one.why === 'servers') state.note('no-agent', one);
        if (ready.length)
          state.note('writers', {
            agents: ready.map(one => one.name),
            own: ready.every(one => one.kind !== 'module'),
            // Once all of the game is written, only what its owner asks for is paid.
            ...(run.jobs.length &&
              run.jobs.every(one => one.asked || ['done', 'aside'].includes(one.status)) && { small: true }),
            // Whoever wants only one of them hears how to say so.
            ...(ready.length > 1 && !given.agent?.length && { kinds: ready.map(one => one.kind) })
          });
        for (const { name, remedies } of found.filter(one => one.signedOut))
          state.note('signed-out', { agent: name, remedy: remedies['signed-out'], others: ready.map(one => one.name) });
        if (!found.length)
          refuseIn(
            'AUTO_AGENT',
            'No AI on this computer can write the game. Install the command line of Claude Code, Codex or WorkBuddy, and run the same command again.',
            '这台电脑上没有能写代码的 AI。装好 Claude Code、Codex 或 WorkBuddy 的命令行，有一个就行，然后再运行同一条命令。'
          );
        tools = await gatherTools(given, {
          ...{ signal, tell: (code, detail) => state.note(code, detail) },
          live: detail => state.live({ stage: 'tools', ...detail })
        });
      },
      { always: true }
    );

    if (run.jobs.length) {
      if (wasCut) await dropLocks(out, rest);
      // Its owner may have begun the versions anew, or have cloned it.
      if (await readyGit(out)) await keep(out, versionOf('by-hand', speaksChinese(given.language)));
    }

    // The save that the game begins with may be gone by the next run.
    if (given.storage) {
      const copy = own('storage.json');
      if (isFile(given.storage) && given.storage !== copy) fs.copyFileSync(given.storage, copy);
      if (isFile(copy)) given.storage = copy;
    }
    const named = [given.steps ?? []].flat(),
      copyOf = file => path.join(own('given'), plainName(file)),
      copies = named.map(copyOf);
    // One that was taken in already may be gone by now: its copy counts.
    const isTaken = file => stageOf('study').status === 'done' && isFile(copyOf(file));
    for (const file of named)
      if (!isFile(file) && !isTaken(file))
        refuseIn('AUTO_ARGUMENTS', `There is no steps file ${file}.`, `找不到步骤脚本 ${file}。`);
    await stage(
      'study',
      async () => {
        // Copies of the steps that the user gave, with what they import: what is wrong with them is told right away.
        rm(own('given'));
        copyWays(named, own('given'));
        const found = await study('study', [
          ...copies.flatMap(one => ['--steps', one]),
          ...['--explore', String(given.explore ?? EXPLORE_SECONDS), '--confined']
        ]);
        const { doubt } = originOf(run),
          why =
            whyNotPlayed(found.summary, readJson(path.join(own('study'), 'ledger.json'))) ??
            doubt?.(given, found.summary);
        if (why) refuseIn('AUTO_ORIGINAL', ...why);
        if (doubt && found.summary.notes.length)
          state.note('other-sources', { names: found.summary.notes.map(one => one.path) });
        if (found.summary.isScrambled) state.note('scrambled');
        if (found.summary.absent?.length) state.note('files-absent', { names: found.summary.absent });
        rm(own('steps'));
        const all = [...waysIn(path.join(own('study'), 'steps')), ...copies],
          good = thatEnd(all, found.summary.failures),
          dropped = found.summary.explored?.dropped;
        if (dropped) state.note('ways-dropped', { count: dropped });
        if (good.length < all.length) {
          const bad = all.filter(one => !good.includes(one));
          state.note('stops-early', {
            names: bad.map(nameOf),
            given: bad.filter(one => copies.includes(one)).map(nameOf)
          });
        }
        copyWays(good, own('steps'));
        takeStudy(found);
      },
      { minutes: Math.ceil((given.explore ?? EXPLORE_SECONDS) / 60) }
    );
    await takeWays(named.filter(file => isFile(file) && (!isFile(copyOf(file)) || !isSame(file, copyOf(file)))));

    if (given.scout !== false && stageOf('scout').status === 'skipped') {
      if (!run.jobs.length) stageOf('scout').status = 'waiting';
      else if (wantsScout) state.note('scout-late');
    }
    await stage('scout', async () => {
      const lost = () => lostIn(run.study.place, waysIn(own('steps')).map(nameOf));
      if (given.scout === false || lost().length <= Math.max(2, run.study.does * FEW)) return false;
      const place = own('scout');
      rm(place);
      layOutScout(place, { source, study: own(run.study.place), steps: own('steps'), origin: originOf(run) });
      const { turn } = createTurns(state, { agents, rest, signal, effort: given.effort });
      const { play, explored } = readJson(path.join(own(run.study.place), 'ledger.json')),
        // What was seen and not pressed: once is enough, whatever becomes of it.
        left = (explored?.left ?? []).slice(0, 80);
      let agent,
        session,
        failures = play?.failures ?? [];
      for (let round = 1; round <= SCOUT_ROUNDS; round++) {
        const missing = lost(),
          answer = await turn({
            ...{ folder: place, agent, session },
            prompt: scoutText({
              ...{ missing: missing.slice(0, 300).join('\n'), failures, language: languageOf(given) },
              origin: originOf(run),
              ...(round === 1 && { left })
            }),
            tell: detail => state.live({ stage: 'scout', ...detail })
          });
        ({ agent, session } = answer);
        state.change(() => {
          for (const line of linesOf('UNREACHABLE', answer.text))
            if (!run.unreachable.includes(line)) run.unreachable.push(line);
        });
        // By the names that the commands give them. One that cannot be copied is for the agent to mend.
        const plain = own('scouted'),
          wrong = [];
        rm(plain);
        for (const way of waysIn(path.join(place, 'steps')))
          try {
            copyWays([way], plain);
          } catch ({ message }) {
            wrong.push(`${nameOf(way)}: ${message}`);
          }
        const all = waysIn(plain);
        if (all.length === waysIn(own('steps')).length) {
          if (!wrong.length) break;
          failures = wrong;
          continue;
        }
        // Never in the place of the one that counts so far: this may be stopped halfway.
        const number = Number(/-(\d+)$/.exec(run.study.place)?.[1] ?? 1) + 1,
          next = await study(`study-${number}`, [...all.flatMap(one => ['--steps', one]), '--confined']);
        failures = [...wrong, ...(next.summary.failures ?? [])];
        const good = thatEnd(all, failures),
          gained = next.summary.does - lostIn(next.place, good.map(nameOf)).length - run.study.ran;
        state.note('scouted', { gained, failures: failures.length });
        if (gained <= 0 && !failures.length) break;
        if (gained > 0) {
          rm(own('steps'));
          copyWays(good, own('steps'));
          takeStudy(next);
        }
        if (!failures.length && round === 1 && lost().length <= run.unreachable.length) break;
      }
      return undefined;
    });

    await stage('rewrite', async () => {
      if (isThere(out)) {
        if (!run.making)
          refuseIn(
            'AUTO_OUTPUT',
            `${out} holds something that this migration did not make. Move it away.`,
            `${out} 里有不是这次迁移写的东西。请先把它移走。`
          );
        // Its owner may have put something there by now, so nothing of it is deleted.
        const aside = freeName(`${out}-unfinished`);
        move(out, aside);
        state.note('moved-aside', { folder: aside });
      }
      // From here to the end of this stage the folder holds what this run wrote, and may be begun again.
      state.change(() => (run.making = true));
      state.save();
      const begunWith = await runCommand(
        [
          ...['rewrite', '--source', source, '--study', own(run.study.place), '--out', out],
          ...flags(given, ['id', 'title', 'language', 'old', 'open-data-context']),
          ...['--notes', speaksChinese(given.language) ? 'zh-CN' : 'en'],
          ...toolFlags(['engine', 'esbuild', 'online'])
        ],
        { signal, command, tell: live('rewrite') }
      );
      const project = readJson(path.join(out, 'wing.project.json'));
      state.change(() => (run.title = project.name ?? project.title ?? begunWith.id));
      fs.cpSync(own('steps'), path.join(out, 'design/steps'), { recursive: true });
      await openWing();
      const plan = readJson(path.join(out, 'design/plan.json')),
        ledger = readJson(path.join(own(run.study.place), 'ledger.json')),
        view = windowOf(given, ledger.page),
        pieces = planWork(plan, { ...given.size, textOf: textIn(out) });
      // The modules of rules that were kept, but whose types have to be mended.
      const loose = plan.kept.filter(file =>
        /^\s*\/\/ @ts-nocheck/.test(fs.readFileSync(path.join(out, file), 'utf8'))
      );
      if (pieces[0])
        Object.assign(pieces[0], { ...(loose.length && { mend: loose }), ...(plan.change && { change: plan.change }) });
      writeParts(out, pieces);
      await beginVersions(
        out,
        versionOf('begun', speaksChinese(given.language), { title: run.title, engine: run.engine })
      );
      await noteKept(state, out);
      state.change(() => {
        run.making = undefined;
        run.jobs = [
          ...pieces.map(piece => freshJob(piece, albumOf(piece, ledger, run.screens))),
          ...walksFor(waysIn(own('steps')), pieces, view, ledger)
        ];
        nameWalks(run);
      });
      state.note('planned', {
        ...{ pieces: pieces.length, walks: run.jobs.length - pieces.length },
        seconds: Math.round(timeToGo(run, given.workers ?? WORKERS) / 1000),
        work: Math.round(workToDo(run) / 1000)
      });
    });
    if (given.until === 'plan') {
      Object.assign(run, { status: 'planned' });
      ended(answerOf(state));
      return answerOf(state);
    }

    const blank = readJson(path.join(own(run.study.place), 'ledger.json'));
    let pages;
    const kit = {
      ...{ project: out, work: own('work'), blank, agents, signal, rest },
      ...{ typescript: tools.typescript, workers: given.workers ?? WORKERS, effort: given.effort },
      ...{ judge: given.judge !== false, language: languageOf(given) },
      screensOf: job => screensOf(job, blank),
      async play(job, steps, inProject) {
        const place = own('pages'),
          still = own('shown');
        await inProject(async () => {
          const head = await standStill(out, still);
          // The game is exported anew when anything of it changed.
          if (pages === head) return;
          await openWing();
          const files = await wing.site(wing.project);
          rm(place);
          writeSite(files, place);
          pages = head;
        });
        const show = liveOf({ job: job.id, act: 'plays' }),
          report = own(`reviews/${job.id}-${(job.plays ?? 0) + 1}`);
        rm(report);
        // The last ones are enough to see what changed, with those whose pictures the album still shows.
        const earlier = `reviews/${job.id}-${(job.plays ?? 0) - 2}`;
        if (!shownReports().has(earlier)) rm(own(earlier));
        await runCommand(
          [
            ...['review', '--study', own(run.study.place), '--game', place, '--project', still, '--out', report],
            ...steps.flatMap(one => ['--steps', path.join(still, 'design/steps', one)]),
            ...flags(
              { ...given, density: job.density ?? given.density, backend: given.backend ?? job.backend },
              FOR_REVIEW
            ),
            ...flags({ view: job.view ?? given.view }, ['view']),
            ...(job.turned ? ['--turned'] : []),
            // Compare shaders with the engine Wing exported unless the user requested a specific build.
            ...toolFlags(['typescript', 'esbuild', 'engine']),
            ...(given.engine || process.env.EGRET_MIGRATE_ENGINE ? flags(tools, ['engine']) : []),
            ...['--seconds', String(PLAY_SECONDS * (run.patience ?? 1)), '--confined', '--live', show.folder],
            ...(mindsShaders(job, run.jobs) ? [] : ['--no-shaders'])
          ],
          { signal, command, live: show }
        );
        return { ...readJson(path.join(report, 'review.json')), out: report, version: pages };
      }
    };
    /** The comparisons whose pictures the album shows. */
    const shownReports = () =>
      new Set(Object.values(run.screens ?? {}).flatMap(one => [one.report, one.elsewhere?.report]));
    /** Once all is done nobody looks at any other, and those of a large game take many gigabytes. */
    const tidyReports = () => {
      const shown = shownReports();
      for (const { id, plays = 0 } of run.jobs)
        for (let n = 1; n <= plays; n++) if (!shown.has(`reviews/${id}-${n}`)) rm(own(`reviews/${id}-${n}`));
    };
    /** The folder for a web server, beside the new project. A migration is no less done without it. */
    const forServers = async () => {
      try {
        const to = placeOfWeb(out);
        checkPlace(to);
        await openWing();
        const files = await wing.site(wing.project);
        // What is played by hand is the same game: its name may have changed since both were compared.
        rm(own('pages'));
        writeSite(files, own('pages'));
        return renewSite(files, to);
      } catch (error) {
        signal?.throwIfAborted();
        state.note('no-web', { message: error.message, chinese: error.chinese });
        return undefined;
      }
    };
    for (;;) {
      await stage(
        'write',
        async () => {
          await openWing();
          const left = createClock(run, kit.workers),
            tellLeft = () => run.paused || run.waiting || state.live({ stage: 'write', left: left() }),
            clock = setInterval(tellLeft, 10_000);
          tellLeft();
          try {
            await workThrough(state, kit);
          } finally {
            clearInterval(clock);
          }
        },
        { always: run.jobs.some(one => one.status !== 'done') }
      );
      await stage(
        'hand-over',
        async () => {
          let isOther = false;
          const chinese = speaksChinese(given.language),
            /** Takes in what its owner changed, and sees whether the game is otherwise than when it was handed over last. */
            look = async () => {
              await takeByHand(state, out, chinese);
              // A new name is written into the game further down, and nothing else is.
              isOther = Boolean(run.renamed || (await gameFilesSince(out, run.over))?.length);
              if (run.firstDone && isOther) state.change(() => (run.changedAt = new Date().toISOString()));
            },
            // The game is done by now, so nobody waits for hours until an allowance is there again.
            { turn } = createTurns(state, { agents, rest, signal, effort: given.effort, most: CHECK_WAITS }),
            read = prompt =>
              turn({
                ...{ folder: out, agent: agents.length > 1 ? 1 : 0, prompt, readOnly: true, tell: () => {} }
              }).catch(error => {
                signal?.throwIfAborted();
                return { failure: error.message };
              });
          await look();
          await handOver(state, {
            ...{ project: out, blank, language: given.language, web: forServers },
            async check(account) {
              if (given.judge === false) return undefined;
              const gone = await checkTold(state, { account, language: languageOf(given), project: out, turn: read });
              // The owner may have gone on with the game meanwhile, as all of it is written.
              await look();
              return gone;
            }
          });
          await keep(out, versionOf('hand-over', chinese));
          await noteKept(state, out);
          // Whoever asked for something may want to see what else is otherwise than when all of it was done last.
          Object.assign(run, { since: isOther ? run.over : undefined, over: run.keptAt });
        },
        { always: true }
      );
      const outcome = outcomeOf(run),
        { aside, blind } = outcome,
        isLeft = aside > 0 || blind;
      // Who asks for the same from now on wants more of it.
      Object.assign(run, {
        ...{ status: isLeft ? 'needs you' : 'finished', ended: new Date().toISOString() },
        given: undefined
      });
      if (!isLeft) run.firstDone ??= run.ended;
      state.note(isLeft ? 'needs-you' : 'finished', outcome);
      state.save();
      ended(answerOf(state));
      // Whoever watches may look through everything and ask for changes. The run ends when they are done, or end it.
      while (stay && !run.leaving && !run.jobs.some(one => one.status === 'waiting'))
        await rest(0.05).catch(() => (run.leaving = true));
      if (!run.jobs.some(one => one.status === 'waiting') || run.leaving) break;
      state.change(() => Object.assign(run, { status: 'running', ended: undefined }));
    }
    if (run.status === 'finished') {
      for (const { id } of [...run.jobs, { id: 'shown' }])
        await closeFolder(out, id === 'shown' ? own(id) : path.join(own('work'), id), { drop: id });
      tidyReports();
    }
    return answerOf(state);
  } catch (error) {
    if (signal?.aborted) {
      Object.assign(run, { status: 'stopped' });
      state.note('stopped');
      ended(answerOf(state));
      return answerOf(state);
    }
    const { code, message, chinese } = error;
    // Somebody who watches can have it try again on the page.
    Object.assign(run, { status: 'failed', failure: { code, message, chinese, ...(stay && { stays: true }) } });
    state.note('failed', { message, chinese });
    // Whoever listened knows it by now.
    throw Object.assign(error, { told: true });
  } finally {
    await wing?.stop();
    state.close();
  }
}

/** The language in which the agents talk to whoever has the game. */
const languageOf = ({ language }) => (speaksChinese(language) ? 'Chinese' : 'English');
const readView = view =>
  /^(\d+)x(\d+)$/
    .exec(view ?? '')
    ?.slice(1)
    .map(Number);
/** The window that was asked for, or else the one that the original was made for. */
const windowOf = ({ view }, { 'content-width': width = 720, 'content-height': height = 1280 } = {}) =>
  readView(view) ?? [Number(width), Number(height)];
const freshJob = (piece, screens) => ({ ...piece, screens, status: 'waiting', turns: 0, looks: 0, does: 0, done: 0 });
/** The screens of the album on which the interfaces of a piece were seen. */
function albumOf(piece, ledger, screens) {
  const pictures = new Set(screensOf(piece, ledger));
  return Object.entries(screens ?? {})
    .filter(([, one]) => pictures.has(path.basename(one.old, '.png')))
    .map(([key]) => key);
}

/**
 * The fewest ways that show every interface and run every file that any way runs. The place of things in another window
 * needs no more: what a way does was held against the original before. `frames` tells the length of a way.
 */
export function waysToSeeAll(ways, { units, skins }, frames = () => 1) {
  const shows = new Map(ways.map(way => [way, new Set()]));
  for (const { file, seen = [] } of skins) for (const name of seen) shows.get(name.split(': ')[0])?.add(`skin ${file}`);
  for (const { id, does } of units) for (const { by = [] } of does) for (const way of by) shows.get(way)?.add(id);
  const left = new Set([...shows.values()].flatMap(all => [...all])),
    taken = [];
  while (left.size) {
    const news = way => shows.get(way).intersection(left).size / frames(way),
      best = ways.reduce((one, other) => (news(other) > news(one) ? other : one));
    taken.push(best);
    for (const one of shows.get(best)) left.delete(one);
  }
  return ways.filter(way => taken.includes(way));
}

/** Every job that plays one way goes by the name of it. */
function nameWalks(run) {
  nameWays(run.ways ?? {});
  for (const job of run.jobs) {
    const way = !job.asked && job.id.startsWith('way-') && run.ways?.[job.names[0]];
    if (way) Object.assign(job, { about: way.about, taps: way.taps, marks: way.marks, nth: way.nth });
  }
}

/** The job that plays one way in both games. It waits for the pieces whose code runs on it, or else for all. */
function walkFor(file, pieces) {
  const name = nameOf(file),
    known = pieces.filter(one => one.steps.includes(name)),
    taking = known.length ? known : pieces;
  return {
    ...{ id: `way-${name}`, kind: 'walk', names: [name], title: name },
    ...{ needs: taking.map(one => one.id), units: taking.flatMap(one => one.units), steps: [path.basename(file)] },
    ...{ places: [], skins: [], files: [], free: true, status: 'waiting', turns: 0 }
  };
}

/** The jobs that play the ways through the game, one by one, and then once more in other windows. */
function walksFor(steps, pieces, view, ledger) {
  const walks = steps.map(file => walkFor(file, pieces));
  let before = walks.length ? walks.map(one => one.id) : pieces.map(one => one.id);
  const names = steps.map(nameOf),
    lengths = new Map(names.map((name, n) => [name, framesIn(fs.readFileSync(steps[n], 'utf8'))])),
    fewest = waysToSeeAll(names, ledger, name => lengths.get(name)).map(name => `${name}.mjs`);
  const windows = windowsFor(view).map(one => {
    const job = {
      ...{ kind: 'walk', names: [one.view ?? `${view.join('x')}`], title: one.view ?? view.join('x') },
      ...{ needs: before, units: pieces.flatMap(piece => piece.units) },
      steps: one.whole || !fewest.length ? steps.map(file => path.basename(file)) : fewest,
      ...{ places: [], skins: [], files: [], free: true, status: 'waiting', turns: 0 },
      ...one
    };
    before = [one.id];
    return job;
  });
  return walks.length ? [...walks, ...windows] : [];
}

/** The pictures of the original on which the interfaces of a piece were seen. */
function screensOf(piece, ledger) {
  const worn = new Set(ledger.units.filter(unit => piece.units.includes(unit.id)).flatMap(unit => unit.skins ?? [])),
    seen = new Set(ledger.skins.filter(skin => worn.has(skin.file)).flatMap(skin => skin.seen));
  return (ledger.play?.scenes ?? [])
    .filter(one => seen.has(one.name) && one.picture)
    .map(one => path.basename(one.picture, '.png'))
    .slice(0, 24);
}

/** What an agent needs to find ways through the original: its texts, what was seen of it, and the steps so far. */
function layOutScout(place, { source, study, steps, origin }) {
  const most = 2 * 1024 * 1024;
  fs.mkdirSync(place, { recursive: true });
  for (const entry of fs.readdirSync(source, { recursive: true, withFileTypes: true })) {
    const file = path.join(entry.parentPath, entry.name),
      key = posix(path.relative(source, file));
    if (!entry.isFile() || !origin.isRead(key)) continue;
    if (/(?:^|\/)node_modules\//.test(key) || fs.statSync(file).size > most || origin.isSecret?.(file)) continue;
    fs.mkdirSync(path.dirname(path.join(place, 'original', key)), { recursive: true });
    fs.copyFileSync(file, path.join(place, 'original', key));
  }
  if (isFolder(path.join(study, 'pictures')))
    fs.cpSync(path.join(study, 'pictures'), path.join(place, 'screens'), { recursive: true });
  fs.cpSync(steps, path.join(place, 'steps'), { recursive: true });
  fs.copyFileSync(path.join(path.dirname(COMMAND), 'skill', `${origin.guide}.md`), path.join(place, 'how.md'));
  // The files of some originals have their interfaces in a way that is not for reading.
  const skins = path.join(study, 'skins.json');
  if (origin.outline && isFile(skins))
    fs.writeFileSync(path.join(place, 'interfaces.txt'), origin.outline(readJson(skins)));
}

/** What the command prints at its end. */
export function answerOf({ run, folder }) {
  const pieces = run.jobs.filter(isPiece),
    walks = run.jobs.filter(one => !isPiece(one)),
    count = (jobs, status) => jobs.filter(one => one.status === status).length;
  return {
    ...{ status: run.status, project: run.options.out, run: folder, engine: run.engine },
    ...(run.web && { web: run.web.folder, ...(run.web.overwritten && { overwritten: run.web.overwritten }) }),
    ...(run.since && { since: run.since }),
    ...(run.study && { study: run.study }),
    pieces: { all: pieces.length, done: count(pieces, 'done'), aside: count(pieces, 'aside') },
    ways: { all: walks.length, done: count(walks, 'done'), aside: count(walks, 'aside') },
    aside: run.jobs.filter(one => one.status === 'aside').map(({ id, why }) => ({ id, why })),
    ...{ questions: run.questions, decisions: run.decisions, unreachable: run.unreachable, usage: run.usage }
  };
}
