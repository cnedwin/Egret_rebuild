// SPDX-License-Identifier: Apache-2.0
/** The commands `auto`, `guard` and `web` as the terminal has them: their options, their signals, and what they print. */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isFile } from '../classic-project.mjs';
import { rm } from '../files.mjs';
import { notesOf } from '../rewrite/review.mjs';
import { reviewSummary } from '../rewrite/review-report.mjs';
import { readJson } from './gates.mjs';
import { doAct } from './acts.mjs';
import { guardProject, keepProject, languageOf } from './guard.mjs';
import { answerOf, autoMigrate } from './run.mjs';
import { endOf, quotedPlace, refuseIn, speaksChinese } from './say.mjs';
import { serveRun, showPage } from './server.mjs';
import { openState } from './state.mjs';
import { createTerminal, nowWords } from './terminal.mjs';
import { webProject } from './web.mjs';
import { isNews, nameOfJob, wordsOf } from './words.mjs';

const numberIn = (values, name, least, most, whole = false) => {
    if (values[name] === undefined) return undefined;
    const number = Number(values[name]);
    if (!(number >= least && number <= most) || (whole && !Number.isInteger(number)))
      refuseIn(
        'MIGRATE_ARGUMENTS',
        `--${name} is a ${whole ? 'whole ' : ''}number from ${least} to ${most}.`,
        `--${name} 要写 ${least} 到 ${most} 之间的${whole ? '整数' : '数'}。`
      );
    return number;
  },
  wholeNumber = (values, name, least, most) => numberIn(values, name, least, most, true);

/** What ends a migration in good order. The last one comes when somebody closes the window of the terminal. */
const ENDS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

/** How often the terminal says how far it is. */
const TICK_MS = 1000,
  /** So long an open page may take to notice that its migration goes on. */
  BACK_MS = 5000;

/** Options that name a file or a folder, as seen from where the command runs. */
const PLACES = ['source', 'out', 'run', 'steps', 'storage', 'old', 'open-data-context', 'classic-modules'].concat([
  'engine',
  'wing',
  'typescript',
  'esbuild',
  'playwright',
  'executable',
  'project'
]);
const fromHere = values =>
  Object.fromEntries(
    Object.entries(values).map(([name, value]) => [
      name,
      // A tool may also be named as a package.
      !PLACES.includes(name)
        ? value
        : Array.isArray(value)
          ? value.map(one => path.resolve(one))
          : fs.existsSync(path.resolve(value)) || ['source', 'out', 'run', 'project'].includes(name)
            ? path.resolve(value)
            : value
    ])
  );

/** What the terminal gives, with numbers as numbers. What was not given stays away, so that an earlier choice counts. */
function optionsOf(values) {
  const {
      'no-judge': noJudge,
      'no-scout': noScout,
      'no-open': _open,
      stay: _stay,
      port: _port,
      show: _show,
      note: _note,
      model,
      ...rest
    } = values,
    agent = values.agent?.map(one => (/\.m?js$/.test(one) ? path.resolve(one) : one)),
    models = Object.fromEntries((model ?? []).map(one => (one.includes('=') ? one.split('=', 2) : ['claude', one])));
  return {
    ...rest,
    agent,
    workers: wholeNumber(values, 'workers', 1, 8),
    explore: wholeNumber(values, 'explore', 10, 3600),
    ...(noJudge && { judge: false }),
    ...(noScout && { scout: false }),
    ...(model && { models })
  };
}

/** What the terminal says at the end while the page is still open. */
const STAYS = [
  'This run is over and its page is still open. Press Ctrl+C, or “That is all” on the page, to end the command.',
  '这次运行结束了，网页还开着。按 Ctrl+C，或在网页上点“收工”，就退出。'
];

/** What the terminal says once somebody has ended it there or on the page. */
const OVER = {
  auto: [
    'That is all. To change something later, run it again with --note "What you want".',
    '收工了。以后想接着改，加上 --note "想改什么" 再运行一次。'
  ],
  show: ['The page is closed.', '网页已经关上了。']
};

/** What the terminal says when something is in the way that somebody can settle. */
const SETTLE = [
  'Once that is settled, press Enter here or “Try again” on the page, and it goes on from where it stopped. Ctrl+C ends it.',
  '解决以后，在这里按回车，或者在网页上点“再试一次”，就从停下的地方接着做。不做了就按 Ctrl+C。'
];

/** One event as the terminal tells it, with the name that people have for the job that it is about. */
function lineOf(event, jobs, chinese) {
  const job = jobs.find(one => one.id === event.job);
  return `${job ? `${nameOfJob(job, chinese, 2)}${chinese ? '：' : ': '}` : ''}${wordsOf(event, chinese)}`;
}

/**
 * The last words of a command: for somebody at the terminal where everything is, and with `stay` that the page is open
 * still. A program reads the report instead.
 */
export function lastLines(command, report, { chinese, stay, isPerson = process.stderr.isTTY }) {
  const more = isPerson ? endOf(command, report, chinese) : '',
    isOver = ['finished', 'needs you'].includes(report.status);
  return [...(more ? [more] : []), ...(stay && isOver ? [STAYS[chinese ? 1 : 0]] : [])];
}

const terminal = createTerminal(process.stderr),
  tell = line => terminal.line(line);

/** Has `end` called for each signal that ends a command, until the function that this gives back is called. */
export function onEnds(end) {
  let isGone = false;
  // A shell whose window closes says so twice, a moment apart. Only a second Ctrl+C means that nobody wants to wait.
  const heard = signal => {
    if (signal === 'SIGHUP' && isGone) return;
    isGone ||= signal === 'SIGHUP';
    end();
  };
  for (const signal of ENDS) process.on(signal, heard);
  // A window that is gone takes no more words, which is no reason to leave anything behind. Node 26 does not end when
  // the output is first asked for after that, so it is asked for here.
  for (const stream of [process.stdout, process.stderr]) stream.on('error', () => {});
  return () => {
    for (const signal of ENDS) process.off(signal, heard);
  };
}

/** The words follow the language of the game, or that of the computer. */
const inChinese = run => speaksChinese(run.options.language);

/** Whether a migration was begun to `out`. */
const isBegun = out => isFile(path.join(`${out}-migration`, 'run.json'));

/** Where the migration of a new project lies, as the project itself says. */
function runOf(project) {
  const { migration } = notesOf(project),
    run = migration && path.resolve(project, migration);
  return run && isFile(path.join(run, 'run.json')) ? run : undefined;
}

/** The new project is there, and what it was made with is gone, or never came along: whoever cloned it hears so. */
function refuseWithout(project) {
  const { migration } = notesOf(project);
  if (!migration) return;
  const was = path.resolve(project, migration);
  refuseIn(
    'MIGRATE_ARGUMENTS',
    `The folder of this migration is not there any more: ${was}. Without it this command cannot go on with the game in ${project}. Tell the AI in Egret Wing what you want, or have an agent of your own go by its AGENTS.md, and run \`guard\` afterwards. If the folder was only moved, name it with --run.`,
    `这次迁移的文件夹不在了：${was}。没有它，这条命令没法接着改 ${project} 里的游戏。可以在 Egret Wing 里跟 AI 说想改什么，或者让你自己的 Agent 照工程里的 AGENTS.md 改，改完运行 guard 查一遍。如果那个文件夹只是挪了地方，就用 --run 指出它。`
  );
}

/** The migrations of an old project that were begun to other folders beside it. */
function begunFrom(old) {
  const beside = path.dirname(old);
  return fs
    .readdirSync(beside, { withFileTypes: true })
    .filter(one => one.isDirectory() && isFile(path.join(beside, one.name, 'run.json')))
    .flatMap(one => {
      try {
        const run = path.join(beside, one.name),
          { options } = readJson(path.join(run, 'run.json'));
        return options?.source && path.resolve(options.source) === path.resolve(old) ? [{ out: options.out, run }] : [];
      } catch {
        return [];
      }
    });
}

/**
 * The migration that somebody means who names no folder: they are in the old project, whose new one goes beside it, or
 * in the new one.
 */
export function placeOf({ source, out, run, show, note }, here = process.cwd()) {
  // A migration that was begun knows its old project, and to look at one takes none.
  if (run || (out && (source || show || isBegun(out)))) return {};
  const old = source ?? here,
    isOld = isFile(path.join(old, 'egretProperties.json'));
  if (isOld) {
    if (out || isBegun(`${old}-egret7`)) return { source: old, out: out ?? `${old}-egret7` };
    const known = [
      ...begunFrom(old),
      ...(runOf(`${old}-egret7`) ? [{ out: `${old}-egret7`, run: runOf(`${old}-egret7`) }] : [])
    ];
    if (known.length > 1)
      refuseIn(
        'MIGRATE_ARGUMENTS',
        `Several migrations of this project were begun. Say which one to go on with: ${known.map(one => `--out ${quotedPlace(one.out)}`).join(', or ')}`,
        `这个工程做过几次迁移。请说明接着做哪一次：${known.map(one => `--out ${quotedPlace(one.out)}`).join('，或者 ')}`
      );
    // Whoever says something to a migration means one that was begun. A new one would take hours.
    if (!known.length && note?.length) {
      refuseWithout(`${old}-egret7`);
      refuseIn(
        'MIGRATE_ARGUMENTS',
        `No migration of this project was begun beside it. If its new project is elsewhere, run this in the folder of that one. To begin one now with these words, add --out ${quotedPlace(`${old}-egret7`)}.`,
        `这个旧工程旁边还没有做过迁移。如果新工程放在别处，就到那个新工程的文件夹里运行这条命令。想现在从头做一次，并带上这句话，就加上 --out ${quotedPlace(`${old}-egret7`)}。`
      );
    }
    return known.length ? { source: old, ...known[0] } : { source: old, out: `${old}-egret7` };
  }
  if (!source && !out && isBegun(here)) return { out: here };
  // The project knows where its migration lies, also when `--run` had it elsewhere.
  if (!source && !out && runOf(here)) return { out: here, run: runOf(here) };
  if (!source && !out && isFile(path.join(here, 'run.json'))) return { run: here };
  if (!source && !out) refuseWithout(here);
  // Somebody may be one folder above it.
  const near = fs
      .readdirSync(old, { withFileTypes: true })
      .filter(one => one.isDirectory() && isFile(path.join(old, one.name, 'egretProperties.json')))
      .map(one => (/[^\w.\u4e00-\u9fff-]/.test(one.name) ? `"${one.name}"` : one.name)),
    [first] = near;
  return refuseIn(
    'MIGRATE_ARGUMENTS',
    [
      source
        ? `There is no egretProperties.json in ${source}, so it is no Egret 5 project.`
        : 'This folder holds no Egret 5 project: there is no egretProperties.json. Run this in the folder of the old project, or name it with --source.',
      ...(near.length === 1
        ? [`${first} in it is one${source ? '.' : `: run cd ${first}, and then the same command.`}`]
        : []),
      ...(near.length > 1 ? [`In it are ${near.slice(0, 5).join(', ')}.`] : [])
    ].join(' '),
    [
      source
        ? `${source} 里没有 egretProperties.json，它不是白鹭 5 的工程。`
        : '这个文件夹里没有白鹭 5 的工程（没有 egretProperties.json）。请在旧工程的文件夹里运行，或者用 --source 指出它。',
      ...(near.length === 1
        ? [`它下面的 ${first} 就是一个${source ? '。' : `：先运行 cd ${first}，再运行同一条命令。`}`]
        : []),
      ...(near.length > 1 ? [`它下面有这几个：${near.slice(0, 5).join('、')}。`] : [])
    ].join('')
  );
}

/** Where the address of the page stands while a migration runs. It holds the key, so nobody else may read it. */
const placeOfPage = folder => path.join(folder, 'page.json');
function keepAddress(folder, address) {
  rm(placeOfPage(folder));
  fs.writeFileSync(placeOfPage(folder), JSON.stringify(address), { mode: 0o600 });
}
/** `url` is there as long as the page answers. `port` and `key` are those of the last time. */
function addressOf(folder) {
  try {
    return readJson(placeOfPage(folder));
  } catch {
    return {};
  }
}

/** Shows a migration that nothing works on now. When one does, its own page is the one to see. */
async function showOnly(folder, { serve, open, stop, stopping }) {
  let state;
  try {
    state = openState(folder);
  } catch (error) {
    const url = error.code === 'AUTO_RUNNING' && addressOf(folder).url;
    if (!url) throw error;
    const run = readJson(path.join(folder, 'run.json'));
    tell(inChinese(run) ? `这次迁移正在进行，它的网页在：${url}` : `This migration is running. Its page is ${url}`);
    open(url);
    return { status: run.status, run: folder, page: url };
  }
  // Nothing is changed here, so the same command may go on with the migration while this page is open.
  state.close();
  const server = await serve(state, {
    look: true,
    act(what) {
      if (what !== 'leave') throw new Error('This page only shows the migration. Run it without --show to go on.');
      stop();
    }
  });
  // The terminal in which it was made is closed by now, and with it went where everything is.
  if (['finished', 'needs you'].includes(state.run.status))
    lastLines('auto', answerOf(state), { chinese: inChinese(state.run) }).forEach(tell);
  tell(
    inChinese(state.run)
      ? '这里只能看。想接着改，运行同一条命令，不带 --show。看完了按 Ctrl+C，或在网页上点“收工”。'
      : 'This only shows it. To go on or to change something, run the same command without --show. Ctrl+C ends this, or “That is all” on the page.'
  );
  if (!stopping.aborted) await new Promise(resolve => stopping.addEventListener('abort', resolve, { once: true }));
  server.close();
  tell(OVER.show[inChinese(state.run) ? 1 : 0]);
  return { status: state.run.status, run: state.folder };
}

export async function runAuto(given, { command } = {}) {
  const values = fromHere(given);
  if (values.until !== undefined && values.until !== 'plan')
    refuseIn('MIGRATE_ARGUMENTS', '--until is plan.', '--until 只能写 plan。');
  if (values['codex-sandbox'] !== undefined && !/^(?:un)?elevated$/.test(values['codex-sandbox']))
    refuseIn(
      'MIGRATE_ARGUMENTS',
      '--codex-sandbox is unelevated or elevated.',
      '--codex-sandbox 要写 unelevated 或 elevated。'
    );
  Object.assign(values, placeOf(values));
  const options = optionsOf(values),
    port = wholeNumber(values, 'port', 1024, 65_535),
    folder = path.resolve(values.run ?? `${path.resolve(values.out)}-migration`),
    known = path.join(folder, 'run.json');
  if ((values.show || !values.out) && !isFile(known))
    refuseIn('MIGRATE_ARGUMENTS', `No migration was begun in ${folder}.`, `${folder} 里没有做过迁移。`);
  // The folder of a run knows its project.
  options.out ??= readJson(known).options.out;
  const stopping = new AbortController(),
    // Somebody who watches may want to look through the finished game before the page goes.
    stay = values.stay === true || (process.stderr.isTTY === true && !values['no-open']);
  let server,
    chinese,
    /** Does what the page asks for. */
    act,
    hasBegun = false,
    endClocks = () => {},
    wake = () => {};
  const stop = () => {
      if (stopping.signal.aborted) process.exit(130);
      stopping.abort(new Error('stopped'));
      wake();
    },
    done = onEnds(stop),
    open = url => !values['no-open'] && process.stderr.isTTY && showPage(url),
    serve = async (state, more) => {
      const last = addressOf(state.folder),
        one = await serveRun(state, { port: port ?? last.port, key: last.key, ...more });
      if (one.moved && port)
        tell(
          inChinese(state.run)
            ? `端口 ${port} 被别的程序占用了，网页换到了另一个端口：`
            : `Another program has port ${port}, so the page is at another one:`
        );
      tell(`${inChinese(state.run) ? '工作台，在浏览器里看：' : 'The workbench, to watch in a browser: '}${one.url}`);
      // A page that is still open from the last time finds its way back within some seconds.
      if (!last.key) open(one.url);
      else setTimeout(() => one.isWatched() || open(one.url), BACK_MS).unref();
      return one;
    };

  const notes = (values.note ?? []).filter(text => text.trim()),
    attempt = () =>
      autoMigrate(options, {
        ...{ signal: stopping.signal, stay, command },
        ended(report) {
          lastLines('auto', report, { chinese, stay }).forEach(tell);
          terminal.ring();
        },
        async begun(state, wakeUp) {
          hasBegun = true;
          wake = wakeUp;
          chinese = inChinese(state.run);
          act = (what, body) => doAct(state, what, body, { wake: () => wake(), stop });
          state.listen(({ event }) => {
            if (event && isNews(event)) tell(lineOf(event, state.run.jobs, chinese));
          });
          // As if it were said on the page: once nobody works any more, it takes somebody to do it.
          for (const text of notes.splice(0)) act('note', { text, given: true });
          if (server) server.follow(state);
          else {
            server = await serve(state, { act: (what, body) => act(what, body) });
            keepAddress(state.folder, { url: server.url, port: server.port, key: server.key });
          }
          const ticking = setInterval(
            () => terminal.below(nowWords({ run: state.run, now: state.now() }, chinese)),
            TICK_MS
          );
          ticking.unref();
          endClocks = () => {
            clearInterval(ticking);
            terminal.below();
          };
        }
      }),
    /** Waits until somebody says that what was in the way is settled. `false` when they end it instead. */
    isSettled = () =>
      new Promise(resolve => {
        const { stdin } = process,
          isAsked = stdin.isTTY === true,
          answer = isOver => {
            if (isAsked) stdin.off('data', enter).pause();
            resolve(!isOver);
          },
          enter = () => answer(false);
        act = what => {
          if (!['retry', 'leave', 'stop'].includes(what)) throw new Error('Nobody works on it at this moment.');
          answer(what !== 'retry');
        };
        if (isAsked) stdin.on('data', enter).resume();
        stopping.signal.addEventListener('abort', () => answer(true), { once: true });
      });

  try {
    if (values.show) return await showOnly(folder, { serve, open, stop, stopping: stopping.signal });
    for (;;)
      try {
        hasBegun = false;
        const report = await attempt();
        // What was stopped halfway has its own words.
        if (stay && ['finished', 'needs you'].includes(report.status)) tell(OVER.auto[chinese ? 1 : 0]);
        return report;
      } catch (error) {
        endClocks();
        if (!stay || !hasBegun || stopping.signal.aborted) throw error;
        tell(SETTLE[chinese ? 1 : 0]);
        terminal.ring();
        if (!(await isSettled())) throw error;
      }
  } catch (error) {
    const url = error.code === 'AUTO_RUNNING' && addressOf(folder).url;
    if (url) {
      error.message += ` Its page is ${url}`;
      error.chinese += `它的网页在 ${url}`;
    }
    throw error;
  } finally {
    endClocks();
    if (server) keepAddress(folder, { port: server.port, key: server.key });
    server?.close();
    done();
  }
}

export async function runGuard(given) {
  const { 'no-open': noOpen, ...values } = fromHere({ project: '.', ...given }),
    chinese = speaksChinese(languageOf(values)),
    say = (en, zh) => tell(chinese && zh ? zh : en),
    /** What the next command has to name as well. */
    at = given.project === undefined ? undefined : values.project,
    stopping = new AbortController();
  if (values.backend !== undefined && !['webgpu', 'webgl2'].includes(values.backend))
    refuseIn('MIGRATE_ARGUMENTS', '--backend is webgpu or webgl2.', '--backend 要写 webgpu 或 webgl2。');
  if (values.view !== undefined && !/^\d+x\d+$/.test(values.view))
    refuseIn('MIGRATE_ARGUMENTS', '--view is a size like 720x1280.', '--view 要写成 720x1280 这样。');
  const options = {
      ...values,
      density: numberIn(values, 'density', 0.5, 4),
      seconds: numberIn(values, 'seconds', 5, 3600),
      seed: wholeNumber(values, 'seed', 0, 4294967295)
    },
    done = onEnds(() => {
      if (stopping.signal.aborted) process.exit(130);
      stopping.abort(new Error('stopped'));
    });
  try {
    if (values.keep) {
      const kept = await keepProject(options, { signal: stopping.signal, tell: say });
      lastLines('guard', { ...kept, at }, { chinese }).forEach(tell);
      return kept;
    }
    const {
        review,
        page,
        renamed: _renamed,
        ...told
      } = await guardProject(options, {
        ...{ signal: stopping.signal, tell: say }
      }),
      { report: details, ...summary } = reviewSummary(review),
      report = { ...summary, report: page, details, ...told };
    lastLines('guard', { ...report, at }, { chinese }).forEach(tell);
    // Somebody at a terminal sees what has changed right away. Where nothing has, there is nothing to see.
    if (
      !noOpen &&
      process.stdout.isTTY &&
      process.stderr.isTTY &&
      (!['same', 'close'].includes(report.status) || told.small)
    )
      showPage(pathToFileURL(page).href);
    return report;
  } catch (error) {
    if (!stopping.signal.aborted) throw error;
    tell(chinese ? '已停下，工程和原来一样。' : 'Stopped. The project is as it was.');
    return process.exit(130);
  } finally {
    done();
  }
}

export async function runWeb(given) {
  const values = fromHere({ project: '.', ...given }),
    chinese = speaksChinese(languageOf(values)),
    stopping = new AbortController(),
    done = onEnds(() => {
      if (stopping.signal.aborted) process.exit(130);
      stopping.abort(new Error('stopped'));
    });
  try {
    const report = await webProject(values, { signal: stopping.signal, tell: (en, zh) => tell(chinese ? zh : en) });
    lastLines('web', report, { chinese }).forEach(tell);
    return report;
  } catch (error) {
    if (!stopping.signal.aborted) throw error;
    tell(chinese ? '已停下，工程和原来一样。' : 'Stopped. The project is as it was.');
    return process.exit(130);
  } finally {
    done();
  }
}
