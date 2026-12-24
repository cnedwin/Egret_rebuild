// SPDX-License-Identifier: Apache-2.0
/**
 * The steps files of a rewrite, played without letting them into Wing or into Egret Migrate.
 *
 * A steps file plays the old game and the new one alike, for `egret-migrate review` to compare what both show. The tool
 * loads such a file into itself, which suits a file its caller wrote. The files here were written by an agent, and
 * nobody has read them. So the tool is given a file of Wing's in place of each: it runs the agent's file in a Node
 * process that may read a copy of the steps folder and nothing else, with no network, no process of its own and nothing
 * of Wing's environment, as Wing runs a game's tests (`game-tests.mjs`). The two talk over a channel. Each call of the
 * player comes here, is played by the tool, and its result goes back. A function handed to `state` or `evaluate` is sent
 * as its text and runs in the page of the game, which reaches no network either.
 *
 * Wing copies this file into the folder of a comparison, where it does three jobs: `gatherSteps` runs in Wing, `play` in
 * the tool, and the last part of the file in the process of an agent's file. It therefore imports nothing of Wing's.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Where the steps files of a game lie in its project. What several of them share lies in a folder below. */
export const STEPS_FOLDER = 'design/steps';
/** How long a file may load, and how long it may compute without asking for anything. */
const LOAD_MS = 15_000;
const SILENT_MS = 60_000;
/** More than this in the folder of the steps is no set of steps files. */
const MOST_FILES = 300;
const MOST_BYTES = 8 * 1024 * 1024;
const OWN = 'own';
const PLAYER = 'player.mjs';
const CHILD = '--play-the-steps-of';
/** What a steps file may ask of the player, but for `part`, which holds steps of its own. */
const CALLS = [
  ...['step', 'wait', 'shot', 'state', 'evaluate', 'targets', 'reload', 'resize'],
  ...['scene', 'shows', 'until', 'gone', 'find', 'tapOn', 'dragOn'],
  ...['tap', 'drag', 'press', 'down', 'move', 'up']
];
/** What of the page itself a player's hands do. The rest of it would let a file reach past the game. */
const HANDS = ['keyboard.type', 'keyboard.press', 'mouse.move', 'mouse.wheel'];
/** Which argument of a call is a function that runs in the page. */
const RUNS_IN_PAGE = { evaluate: 0, state: 1 };

const firstLine = error => String(error?.message ?? error).split('\n')[0];

/** The steps files of a project by name, in order: the modules right in the folder. */
export function stepsFiles(dir) {
  try {
    return fs
      .readdirSync(path.join(dir, STEPS_FOLDER), { withFileTypes: true })
      .filter(entry => entry.isFile() && /^[\w.-]+\.mjs$/.test(entry.name))
      .map(entry => entry.name)
      .sort();
  } catch {
    return [];
  }
}

/** Copies the regular files of a folder. A link may lead anywhere, so none is followed. */
function copyFiles(from, to) {
  let files = 0,
    bytes = 0;
  const walk = below => {
    for (const entry of fs.readdirSync(path.join(from, below), { withFileTypes: true })) {
      const name = path.join(below, entry.name);
      if (entry.isDirectory()) walk(name);
      if (!entry.isFile()) continue;
      const source = path.join(from, name);
      bytes += fs.statSync(source).size;
      if (++files > MOST_FILES || bytes > MOST_BYTES)
        throw new Error(`${STEPS_FOLDER} holds more than ${MOST_FILES} files or ${MOST_BYTES >> 20} MB.`);
      fs.mkdirSync(path.dirname(path.join(to, name)), { recursive: true });
      fs.copyFileSync(source, path.join(to, name));
    }
  };
  walk('');
}

/**
 * Puts what the tool plays into `folder`: a copy of the project's steps, and for each file one of Wing's that plays it.
 * Gives the files for `--steps`, and those that cannot be played with why. A module that only lends its exports to the
 * others is neither.
 */
export async function gatherSteps(dir, folder, { signal } = {}) {
  const names = stepsFiles(dir);
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(path.join(folder, OWN), { recursive: true });
  if (!names.length) return { files: [], broken: [] };
  // The permission of the process names the folder as the system knows it, such as below /private on a Mac.
  const real = fs.realpathSync.native(folder);
  try {
    copyFiles(path.join(dir, STEPS_FOLDER), path.join(real, OWN));
  } catch (error) {
    return { files: [], broken: [{ name: STEPS_FOLDER, message: firstLine(error) }] };
  }
  fs.copyFileSync(fileURLToPath(import.meta.url), path.join(real, PLAYER));
  const files = [],
    broken = [];
  for (const name of names) {
    if (signal?.aborted) break;
    try {
      const { plays, query, storage } = await exportsOf(path.join(real, OWN, name), signal),
        file = path.join(real, name);
      if (!plays) continue;
      fs.writeFileSync(
        file,
        [
          `import { play } from './${PLAYER}';`,
          `export const query = ${JSON.stringify(query)};`,
          `export const storage = ${JSON.stringify(storage)};`,
          `export default player => play(new URL('./${OWN}/${name}', import.meta.url), player);`,
          ''
        ].join('\n')
      );
      files.push(file);
    } catch (error) {
      broken.push({ name, message: firstLine(error) });
    }
  }
  return { files, broken };
}

/** Starts the process of a steps file, which may read the folder this file lies in. */
function start(file) {
  const player = path.join(path.dirname(path.dirname(file)), PLAYER);
  const child = spawn(
    process.execPath,
    ['--permission', `--allow-fs-read=${path.dirname(player)}`, '--max-old-space-size=512', player, CHILD, file],
    {
      cwd: path.dirname(player),
      // Wing's own environment holds keys. Inside Electron, the variable has its executable run this as Node.
      env: { ELECTRON_RUN_AS_NODE: '1', ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }) },
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      serialization: 'advanced',
      windowsHide: true
    }
  );
  // What the tool is told to stop, or stops by itself, ends with it.
  const end = () => child.kill('SIGKILL');
  process.on('exit', end);
  child.on('exit', () => process.off('exit', end));
  return child;
}

/**
 * Runs a steps file in its process until it ends. `begin(send)` tells it what to do, and `answer(message, send)` hears
 * each message; the promise resolves with what `answer` returns, when that is not undefined.
 */
function hold(file, { begin = () => {}, answer, silent, signal }) {
  return new Promise((resolve, reject) => {
    const child = start(file);
    let told = '',
      timer,
      open = true,
      waiting = 0;
    const finish = (settle, value) => {
      if (!open) return;
      open = false;
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      child.kill('SIGKILL');
      settle(value);
    };
    const stop = () => finish(reject, new Error('The steps were stopped.'));
    // A file that computes without end asks for nothing. While a call is played, the time is the tool's.
    const watch = () => {
      clearTimeout(timer);
      if (waiting || !open) return;
      timer = setTimeout(
        () => finish(reject, new Error(`It asked for nothing for ${Math.round(silent / 1000)} seconds.`)),
        silent
      );
    };
    const send = message => {
      if (open && child.connected) child.send(message, () => {});
    };
    child.stderr.setEncoding('utf8').on('data', text => (told = (told + text).slice(-2000)));
    child.on('error', error => finish(reject, new Error(`It did not start: ${firstLine(error)}`)));
    child.on('exit', code =>
      finish(
        reject,
        new Error(`It ended by itself (${code}). ${told.trim().split(/\r?\n/).slice(-3).join(' ')}`.trim())
      )
    );
    child.on('message', async message => {
      waiting++;
      clearTimeout(timer);
      try {
        const result = await answer(message, send);
        if (result !== undefined) finish(resolve, result);
      } catch (error) {
        finish(reject, error);
      } finally {
        waiting--;
        watch();
      }
    });
    if (signal?.aborted) return stop();
    signal?.addEventListener('abort', stop, { once: true });
    watch();
    begin(send);
  });
}

/** What a steps file exports beside its steps: the address and the storage both games are given. */
function exportsOf(file, signal) {
  return hold(file, {
    silent: LOAD_MS,
    signal,
    answer({ loaded, failed }) {
      if (failed !== undefined) throw new Error(failed);
      return loaded;
    }
  });
}

/** Plays the steps of `url` with the tool's own player. The tool imports a file of Wing's that calls this. */
export function play(url, player) {
  return hold(fileURLToPath(url), {
    silent: SILENT_MS,
    begin: send => send({ play: player.name }),
    async answer(message, send) {
      if (message.failed !== undefined) throw new Error(message.failed);
      if (message.done) return true;
      if (message.call === undefined) return undefined;
      const { id, call, args } = message;
      try {
        send({ id, value: await called(player, call, args) });
      } catch (error) {
        send({ id, error: firstLine(error) });
      }
      return undefined;
    }
  });
}

async function called(player, call, args) {
  // The steps of a part ran over there. What stopped them is noted here, where the tool looks for it.
  if (call === 'part')
    return void (await player.part(String(args[0]), async () => {
      throw new Error(String(args[1]));
    }));
  if (HANDS.includes(call)) {
    const [device, act] = call.split('.');
    return void (await player.page[device][act](...args.map(one => (typeof one === 'number' ? one : String(one)))));
  }
  if (!CALLS.includes(call)) throw new Error(`The player has no ${call}.`);
  const result = await player[call](...args);
  if (call !== 'find') return result;
  // A way from the place is as straight in the page as on the stage, so two of its points tell all others.
  return { place: result.place, right: result.away(1, 0), down: result.away(0, 1) };
}

/** A function as an expression that any page can run with an argument. */
function inPage(run, argument) {
  if (typeof run !== 'function') return String(run);
  let text = String(run);
  try {
    // This reads the text and does not run it: a method written `read() {}` is no expression by itself.
    new Function(`(${text})`);
  } catch {
    text = text.replace(/^(async\s+)?/, '$1function ');
  }
  return `(${text})(${argument === undefined ? '' : JSON.stringify(argument)})`;
}

/** The player a steps file sees: the tool's, by name and calls, with the keyboard and the mouse of its page. */
function farPlayer(name, ask) {
  const page = {};
  for (const call of HANDS) {
    const [device, act] = call.split('.');
    (page[device] ??= {})[act] = (...args) => ask(call, args);
  }
  const player = {
    ...{ name, page },
    async part(label, run) {
      try {
        await run();
      } catch (error) {
        await ask('part', [String(label), firstLine(error)]);
      }
    }
  };
  for (const call of CALLS)
    player[call] = (...args) => {
      const at = RUNS_IN_PAGE[call];
      if (at !== undefined) args = [...args.slice(0, at), inPage(args[at], args[at + 1])];
      if (call === 'press') args[0] = String(args[0]);
      const result = ask(call, args).then(value =>
        call !== 'find'
          ? value
          : {
              place: value.place,
              away: (x, y) =>
                [0, 1].map(
                  axis =>
                    value.place[axis] +
                    (value.right[axis] - value.place[axis]) * x +
                    (value.down[axis] - value.place[axis]) * y
                )
            }
      );
      // As in the tool: a call that nobody waits for does not end the process when it fails.
      result.catch(() => {});
      return result;
    };
  return player;
}

/** The process of a steps file. */
async function serve(file) {
  const open = new Map(),
    say = message => process.send(message);
  let last = 0;
  process.on('disconnect', () => process.exit());
  const loading = import(pathToFileURL(file).href);
  // Whoever awaits it hears of a failure.
  loading.catch(() => {});
  const ask = (call, args) =>
    new Promise((resolve, reject) => {
      open.set(++last, { resolve, reject });
      say({ id: last, call, args });
    });
  process.on('message', async ({ play: name, id, value, error }) => {
    if (id !== undefined) {
      const call = open.get(id);
      open.delete(id);
      return error === undefined ? call?.resolve(value) : call?.reject(new Error(error));
    }
    try {
      await (await loading).default(farPlayer(name, ask));
      say({ done: true });
    } catch (failure) {
      say({ failed: firstLine(failure) });
    }
  });
  try {
    const steps = await loading,
      plays = typeof steps.default === 'function';
    if (!plays && ('default' in steps || !Object.keys(steps).length))
      throw new Error('It exports no default function that takes a player.');
    // Only what can be written down reaches the tool.
    const plain = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
    say({ loaded: { plays, query: plain(steps.query), storage: plain(steps.storage) } });
  } catch (error) {
    say({ failed: firstLine(error) });
  }
}

if (process.argv[2] === CHILD && process.send) await serve(process.argv[3]);
