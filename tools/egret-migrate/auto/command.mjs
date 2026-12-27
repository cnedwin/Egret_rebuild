// SPDX-License-Identifier: Apache-2.0
/** The commands `auto` and `guard` as the terminal has them: their options, their signals, and what they print. */
import fs from 'node:fs';
import path from 'node:path';
import { isFile } from '../classic-project.mjs';
import { rm } from '../files.mjs';
import { reviewSummary } from '../rewrite/review-report.mjs';
import { readJson } from './gates.mjs';
import { doAct } from './acts.mjs';
import { guardProject } from './guard.mjs';
import { autoMigrate } from './run.mjs';
import { endOf, refuseIn, speaksChinese } from './say.mjs';
import { serveRun, showPage } from './server.mjs';
import { openState } from './state.mjs';
import { wordsOf } from './words.mjs';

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

/** How often the time that the work took so far is written down. */
const CLOCK_MS = 20_000;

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

/** One event as the terminal tells it. */
const lineOf = (event, chinese) => `${event.job ? `${event.job}: ` : ''}${wordsOf(event, chinese)}`;

/**
 * The last words of a command: for somebody at the terminal where everything is, and with `stay` that the page is open
 * still. A program reads the report instead.
 */
export function lastLines(command, report, { chinese, stay, isPerson = process.stderr.isTTY }) {
  const more = isPerson ? endOf(command, report, chinese) : '',
    isOver = ['finished', 'needs you'].includes(report.status);
  return [...(more ? [more] : []), ...(stay && isOver ? [STAYS[chinese ? 1 : 0]] : [])];
}

const tell = line => process.stderr.write(`${line}\n`);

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

/**
 * The migration that somebody means who names no folder: they are in the old project, whose new one goes beside it, or
 * in the new one.
 */
export function placeOf({ source, out, run, show }, here = process.cwd()) {
  // A migration that was begun knows its old project, and to look at one takes none.
  if (run || (out && (source || show || isBegun(out)))) return {};
  const old = source ?? here,
    isOld = isFile(path.join(old, 'egretProperties.json'));
  if (isOld) return { source: old, out: out ?? `${old}-egret7` };
  if (!source && !out && isBegun(here)) return { out: here };
  if (!source && !out && isFile(path.join(here, 'run.json'))) return { run: here };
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

/**
 * Adds up in `run.worked` how long pieces were really worked on, so that the page can tell how much longer it takes. A
 * night in which the migration was stopped, or the computer asleep, is no part of it.
 */
export function keepClock({ run, change }, every = CLOCK_MS) {
  let last = Date.now();
  const clock = setInterval(() => {
    const spent = Math.min(Date.now() - last, 2 * every),
      isWriting = run.stages.some(one => one.id === 'write' && one.status === 'running'),
      isAtWork = run.jobs.some(one => !['waiting', 'done', 'aside'].includes(one.status));
    last = Date.now();
    if (run.status !== 'running' || run.waiting || !isWriting || !isAtWork) return;
    // Nobody counted for a migration that an earlier version began.
    if (run.worked === undefined && run.jobs.some(one => one.ended)) return;
    change(() => (run.worked = (run.worked ?? 0) + spent));
  }, every);
  clock.unref();
  return () => clearInterval(clock);
}

/** Where the address of the page stands while a migration runs. It holds the key, so nobody else may read it. */
const placeOfPage = folder => path.join(folder, 'page.json');
function keepAddress(folder, url) {
  rm(placeOfPage(folder));
  fs.writeFileSync(placeOfPage(folder), JSON.stringify({ url }), { mode: 0o600 });
}
function addressOf(folder) {
  try {
    return readJson(placeOfPage(folder)).url;
  } catch {
    return undefined;
  }
}

/** Shows a migration that nothing works on now. When one does, its own page is the one to see. */
async function showOnly(folder, { serve, open, stop, stopping }) {
  let state;
  try {
    state = openState(folder);
  } catch (error) {
    const url = error.code === 'AUTO_RUNNING' && addressOf(folder);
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
  tell(
    inChinese(state.run)
      ? '这里只能看。要接着做，运行同一条命令，不带 --show。看完了按 Ctrl+C，或在网页上点“收工”。'
      : 'This only shows it. To go on, run the same command without --show. Ctrl+C ends this, or “That is all” on the page.'
  );
  if (!stopping.aborted) await new Promise(resolve => stopping.addEventListener('abort', resolve, { once: true }));
  server.close();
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
    stopClock = () => {},
    wake = () => {};
  const stop = () => {
      if (stopping.signal.aborted) process.exit(130);
      stopping.abort(new Error('stopped'));
      wake();
    },
    done = onEnds(stop),
    open = url => !values['no-open'] && process.stderr.isTTY && showPage(url),
    serve = async (state, more) => {
      const one = await serveRun(state, { port, ...more });
      if (one.moved)
        tell(
          inChinese(state.run)
            ? `端口 ${port} 被别的程序占用了，网页换到了另一个端口：`
            : `Another program has port ${port}, so the page is at another one:`
        );
      tell(`${inChinese(state.run) ? '工作台，在浏览器里看：' : 'The workbench, to watch in a browser: '}${one.url}`);
      open(one.url);
      return one;
    };

  try {
    if (values.show) return await showOnly(folder, { serve, open, stop, stopping: stopping.signal });
    let chinese;
    return await autoMigrate(options, {
      ...{ signal: stopping.signal, stay, command },
      ended: report => lastLines('auto', report, { chinese, stay }).forEach(tell),
      async begun(state, wakeUp) {
        wake = wakeUp;
        chinese = inChinese(state.run);
        const act = (what, body) => doAct(state, what, body, { wake: () => wake(), stop });
        state.listen(({ event }) => {
          if (event) tell(lineOf(event, chinese));
        });
        // As if it were said on the page: once nobody works any more, it takes somebody to do it.
        for (const text of values.note ?? []) if (text.trim()) act('note', { text });
        server = await serve(state, { act });
        keepAddress(state.folder, server.url);
        stopClock = keepClock(state);
      }
    });
  } catch (error) {
    const url = error.code === 'AUTO_RUNNING' && addressOf(folder);
    if (url) {
      error.message += ` Its page is ${url}`;
      error.chinese += `它的网页在 ${url}`;
    }
    throw error;
  } finally {
    stopClock();
    if (server) rm(placeOfPage(folder));
    server?.close();
    done();
  }
}

export async function runGuard(given) {
  const values = fromHere({ project: '.', ...given }),
    chinese = speaksChinese(values.language),
    stopping = new AbortController();
  if (values.backend !== undefined && !['webgpu', 'webgl2'].includes(values.backend))
    refuseIn('MIGRATE_ARGUMENTS', '--backend is webgpu or webgl2.', '--backend 要写 webgpu 或 webgl2。');
  if (values.view !== undefined && !/^\d+x\d+$/.test(values.view))
    refuseIn('MIGRATE_ARGUMENTS', '--view is a size like 720x1280.', '--view 要写成 720x1280 这样。');
  const options = {
      ...values,
      density: numberIn(values, 'density', 0.5, 4),
      seconds: numberIn(values, 'seconds', 5, 3600)
    },
    done = onEnds(() => {
      if (stopping.signal.aborted) process.exit(130);
      stopping.abort(new Error('stopped'));
    });
  try {
    const report = reviewSummary(
      await guardProject(options, { signal: stopping.signal, tell: (en, zh) => tell(chinese && zh ? zh : en) })
    );
    lastLines('guard', report, { chinese }).forEach(tell);
    return report;
  } catch (error) {
    if (!stopping.signal.aborted) throw error;
    tell(chinese ? '已停下，工程和原来一样。' : 'Stopped. The project is as it was.');
    return process.exit(130);
  } finally {
    done();
  }
}
