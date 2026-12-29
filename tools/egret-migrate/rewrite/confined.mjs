// SPDX-License-Identifier: Apache-2.0
/**
 * Plays steps files that an agent wrote and nobody has read. Such a file does not come into this process: it runs in one
 * of its own that may read the folder it lies in and nothing else, with no network, no process of its own and nothing of
 * the environment here. The two talk over a channel. Each call of the player comes here and its result goes back.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BESIDE = path.dirname(fileURLToPath(import.meta.url)),
  // The published commands are one file, with the process of the steps in `rewrite`.
  CHILD = [BESIDE, path.join(BESIDE, 'rewrite')]
    .map(folder => path.join(folder, 'steps-child.mjs'))
    .find(file => fs.existsSync(file)),
  /** How long a file may load, and how long it may compute without asking for anything. */
  LOAD_MS = 15_000,
  SILENT_MS = 60_000,
  /** What a steps file may ask of the player, but for `part`, which holds steps of its own. */
  CALLS = [
    ...['step', 'wait', 'shot', 'state', 'evaluate', 'targets', 'reload', 'resize'],
    ...['scene', 'shows', 'until', 'gone', 'find', 'tapOn', 'dragOn'],
    ...['tap', 'drag', 'press', 'down', 'move', 'up']
  ],
  /** What of the page itself a player's hands do. The rest of it would let a file reach past the game. */
  HANDS = ['keyboard.type', 'keyboard.press', 'mouse.move', 'mouse.wheel'],
  /** Which argument of a call is a function that runs in the page. */
  RUNS = { evaluate: 0, state: 1 };

const firstLine = error => String(error?.message ?? error).split('\n')[0];

/** The processes that run now. They end with this one, and share what sees to it, since many may run at a time. */
const alive = new Set(),
  endAlive = () => {
    for (const child of alive) child.kill('SIGKILL');
  };

function start(file) {
  // The permission names files as the system knows them, such as below /private on a Mac.
  const [own, child] = [file, CHILD].map(one => fs.realpathSync.native(one)),
    folder = path.dirname(own);
  const running = spawn(
    process.execPath,
    [
      ...['--permission', `--allow-fs-read=${folder}`, `--allow-fs-read=${child}`, '--max-old-space-size=512'],
      ...[child, own, JSON.stringify({ calls: CALLS, hands: HANDS, runs: RUNS })]
    ],
    {
      cwd: folder,
      env: { ELECTRON_RUN_AS_NODE: '1', ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }) },
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      serialization: 'advanced',
      windowsHide: true
    }
  );
  if (!alive.size) process.on('exit', endAlive);
  alive.add(running);
  running.on('close', () => {
    alive.delete(running);
    if (!alive.size) process.off('exit', endAlive);
  });
  return running;
}

/**
 * Runs a steps file in its process until it ends. `begin(send)` tells it what to do, and `answer(message, send)` hears
 * each message. The promise resolves with what `answer` returns, when that is not undefined.
 */
function hold(file, { begin = () => {}, answer, silent }) {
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
      // Windows does not let go of the folder of a process before it has ended, and its user may clear that next.
      const isOver = child.pid === undefined || child.exitCode !== null || child.signalCode !== null;
      if (isOver) return void settle(value);
      child.once('exit', () => settle(value));
      child.kill('SIGKILL');
    };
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
    watch();
    begin(send);
  });
}

async function called(player, call, args) {
  // The steps of a part ran over there. What stopped them is noted here, where the report looks for it.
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
  return call === 'find' ? { place: result.place, right: result.away(1, 0), down: result.away(0, 1) } : result;
}

/** What went wrong over there, as an error whose first place is the line in the steps. */
function errorOf(file, { failed, line }) {
  const error = new Error(failed);
  error.stack = `Error: ${failed}${line ? `\n    at ${path.basename(file)}:${line}` : ''}`;
  return error;
}

/** What a steps file exports: whether it plays, and the address and the storage that it asks for. */
export const exportsOf = file =>
  hold(file, {
    silent: LOAD_MS,
    answer(message) {
      if (message.failed !== undefined) throw errorOf(file, message);
      return message.loaded;
    }
  });

/** Plays a steps file with the tool's own player. */
export const playConfined = (file, player) =>
  hold(file, {
    silent: SILENT_MS,
    begin: send => send({ play: player.name }),
    async answer(message, send) {
      const { failed, done, id, call, args } = message;
      if (failed !== undefined) throw errorOf(file, message);
      if (done) return true;
      if (call === undefined) return undefined;
      try {
        send({ id, value: await called(player, call, args) });
      } catch (error) {
        send({ id, error: firstLine(error) });
      }
      return undefined;
    }
  });
