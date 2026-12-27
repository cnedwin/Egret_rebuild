// SPDX-License-Identifier: Apache-2.0
/** The commands `auto` and `guard` as the terminal has them: their options, their signals, and what they print. */
import fs from 'node:fs';
import path from 'node:path';
import { isFile } from '../classic-project.mjs';
import { refuse } from '../inspect.mjs';
import { reviewSummary } from '../rewrite/review-report.mjs';
import { readJson } from './gates.mjs';
import { doAct } from './acts.mjs';
import { guardProject } from './guard.mjs';
import { autoMigrate } from './run.mjs';
import { serveRun, showPage } from './server.mjs';
import { openState } from './state.mjs';
import { wordsOf } from './words.mjs';

const wholeNumber = (values, name, least, most) => {
  if (values[name] === undefined) return undefined;
  const number = Number(values[name]);
  if (!Number.isInteger(number) || number < least || number > most)
    refuse('MIGRATE_ARGUMENTS', `--${name} is a whole number from ${least} to ${most}.`);
  return number;
};

/** What ends a migration in good order. The last one comes when somebody closes the window of the terminal. */
const ENDS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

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

export async function runAuto(given) {
  const values = fromHere(given);
  if (!values.run && !values.out)
    refuse('MIGRATE_ARGUMENTS', 'Name the new project with --out, or a migration that was begun with --run.');
  if (values.until !== undefined && values.until !== 'plan') refuse('MIGRATE_ARGUMENTS', '--until is plan.');
  if (values['codex-sandbox'] !== undefined && !/^(?:un)?elevated$/.test(values['codex-sandbox']))
    refuse('MIGRATE_ARGUMENTS', '--codex-sandbox is unelevated or elevated.');
  const options = optionsOf(values),
    folder = path.resolve(values.run ?? `${path.resolve(values.out)}-migration`),
    known = path.join(folder, 'run.json');
  if ((values.show || !values.out) && !isFile(known))
    refuse('MIGRATE_ARGUMENTS', `No migration was begun in ${folder}.`);
  // The folder of a run knows its project.
  options.out ??= readJson(known).options.out;
  const tell = line => process.stderr.write(`${line}\n`),
    stopping = new AbortController();
  let server,
    wake = () => {};
  const stop = () => {
    if (stopping.signal.aborted) process.exit(130);
    stopping.abort(new Error('stopped'));
    wake();
  };
  for (const signal of ENDS) process.on(signal, stop);
  // A window that is gone takes no more words, which is no reason to leave anything behind.
  process.stderr.on('error', () => {});

  const serve = async state => {
    server = await serveRun(state, {
      port: wholeNumber(values, 'port', 1024, 65_535),
      act: (what, body) => doAct(state, what, body, { wake: () => wake(), stop })
    });
    tell(server.url);
    if (!values['no-open'] && process.stderr.isTTY) showPage(server.url);
  };

  if (values.show) {
    // Only to look at. It ends when the terminal ends it.
    const state = openState(folder);
    await serve(state);
    await new Promise(resolve => stopping.signal.addEventListener('abort', resolve));
    server.close();
    state.close();
    return { status: state.run.status, run: state.folder };
  }
  try {
    return await autoMigrate(options, {
      signal: stopping.signal,
      // Somebody who watches may want to look through the finished game before the page goes.
      stay: values.stay === true || (process.stderr.isTTY === true && !values['no-open']),
      async begun(state, wakeUp) {
        wake = wakeUp;
        // The words follow the language of the game, or that of the computer.
        const chinese = /^zh/i.test(state.run.options.language ?? Intl.DateTimeFormat().resolvedOptions().locale);
        for (const text of values.note ?? []) state.run.notes.push({ at: new Date().toISOString(), text });
        state.listen(({ event }) => {
          if (event) tell(`${event.job ? `${event.job}: ` : ''}${wordsOf(event, chinese)}`);
        });
        await serve(state);
      }
    });
  } finally {
    server?.close();
    for (const signal of ENDS) process.off(signal, stop);
  }
}

export async function runGuard(values) {
  return reviewSummary(await guardProject(fromHere(values), { tell: line => process.stderr.write(`${line}\n`) }));
}
