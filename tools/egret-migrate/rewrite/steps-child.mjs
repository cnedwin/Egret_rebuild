// SPDX-License-Identifier: Apache-2.0
/**
 * The process of a steps file that nobody has read (`confined.mjs`). It loads the file, and passes each call of the
 * player on to the command that started it. Functions for the page go over as their text and run there. This file is
 * started by itself and imports nothing of the tool.
 */
import { syncBuiltinESMExports } from 'node:module';
import { pathToFileURL } from 'node:url';

const file = process.argv[2],
  { calls, hands, runs } = JSON.parse(process.argv[3]),
  open = new Map(),
  say = message => process.send(message),
  firstLine = error => String(error?.message ?? error).split('\n')[0],
  /** What went wrong, and the line of the steps that it happened in. */
  told = error => ({
    failed: firstLine(error),
    line: Number(
      String(error?.stack)
        .split('\n')
        .find(line => line.includes(pathToFileURL(file).href))
        ?.match(/:(\d+):\d+\)?$/)?.[1]
    )
  });
let last = 0;

process.on('disconnect', () => process.exit());
// The permission leaves signals alone. Steps have no process that they might send one to.
for (const name of ['kill', '_kill', '_debugProcess']) delete process[name];
syncBuiltinESMExports();
const loading = import(pathToFileURL(file).href);
// Whoever awaits it hears of a failure.
loading.catch(() => {});

const ask = (call, args) =>
  new Promise((resolve, reject) => {
    open.set(++last, { resolve, reject });
    say({ id: last, call, args });
  });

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

/** The player that the steps see: the tool's, by name and calls, with the keyboard and the mouse of its page. */
function farPlayer(name) {
  const page = {};
  for (const call of hands) {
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
  for (const call of calls)
    player[call] = (...args) => {
      const at = runs[call];
      if (at !== undefined) args = [...args.slice(0, at), inPage(args[at], args[at + 1])];
      if (call === 'press') args[0] = String(args[0]);
      // It knows the line of the steps, which an answer that comes later does not.
      const trouble = new Error();
      const result = ask(call, args).then(
        value => {
          if (call !== 'find') return value;
          // A way from the place is as straight in the page as on the stage, so two of its points tell all others.
          const { place, right, down } = value;
          return {
            place,
            away: (x, y) =>
              [0, 1].map(axis => place[axis] + (right[axis] - place[axis]) * x + (down[axis] - place[axis]) * y)
          };
        },
        error => {
          trouble.message = error.message;
          throw trouble;
        }
      );
      // As in the tool: a call that nobody waits for does not end the process when it fails.
      result.catch(() => {});
      return result;
    };
  return player;
}

process.on('message', async ({ play: name, id, value, error }) => {
  if (id !== undefined) {
    const call = open.get(id);
    open.delete(id);
    return error === undefined ? call?.resolve(value) : call?.reject(new Error(error));
  }
  try {
    await (await loading).default(farPlayer(name));
    say({ done: true });
  } catch (failure) {
    say(told(failure));
  }
});
try {
  const steps = await loading,
    // Only what can be written down reaches the tool.
    plain = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
  say({
    loaded: { plays: typeof steps.default === 'function', query: plain(steps.query), storage: plain(steps.storage) }
  });
} catch (error) {
  say(told(error));
}
