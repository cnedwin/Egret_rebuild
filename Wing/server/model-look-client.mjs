// SPDX-License-Identifier: Apache-2.0
/**
 * Asks Wing for a look at a model of this game. Wing writes this file to `.wing/studio/look.mjs` in the folder of a game
 * an agent is building, and answers while the build runs:
 *
 *   node .wing/studio/look.mjs src/models/knight.ts --name knight --views front,left --draw clay
 *
 * It writes the request to a file beside it and waits for the file Wing answers with: no address and no port, so it works
 * in every sandbox that lets a program write in the game's folder. Plain Node, nothing to install. Wing's tool for
 * agents without a shell (`model-look-mcp.mjs`) asks through the same functions.
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Where the script lies in a game's folder, and the folder its requests and Wing's answers come into. */
export const LOOK_SCRIPT = '.wing/studio/look.mjs';
export const LOOK_FOLDER = '.wing/studio/look';
/** What a request's id may be: it is a part of file names. */
export const LOOK_ID = /^[a-z0-9-]{1,40}$/i;

export const LOOK_USAGE = `Usage: node ${LOOK_SCRIPT} <module> [options]

Shows a model this game makes in code: a picture, its numbers and what is wrong with it.
<module> is a module of the game, such as src/models/knight.ts. It exports what defineModel returns, an Object3D, a
Geometry3D, or a function that returns one.

  --name <name>       one of the module's exports or models (all of them otherwise, at most 6)
  --args <json>       the arguments of an exported function, as a JSON list
  --views <list>      up to 6 of front, back, left, right, top, three-quarter, back-left, or turn:rise in degrees:
                      90:0 is right (+x), 0:-30 the front from below
  --part <name>       come close to one part
  --zoom <number>     0.25 to 8: 2 is twice as large, 0.5 twice as far
  --at <x,y,z>        a point of the model to look at, in its own units
  --draw <mode>       lit, clay (the shape alone), parts (a colour for each part) or silhouette
  --time <seconds>    seconds into a clip, and --clip <name> for one of several
  --size <pixels>     the longer side of the picture, at most 960
  --export <file>     write the model to a .glb under assets/ and tell what the file does not hold

Lit by a lamp at your upper left, in a grey room for metal to reflect. The 12 newest pictures stay.`;

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/** How long an answer may take: a slow computer takes a minute for a look, and up to eight looks go one by one. */
export const ANSWER_MS = 600_000;

/**
 * Asks for one look at the game in `root` and resolves with Wing's answer, `{ ok, text, picture, width, height }`,
 * `picture` being the path of a JPEG in the game's folder or null. Gives up with `ok: false` when Wing does not take the
 * request within `takeMs` or does not answer within `answerMs`.
 */
export async function askForLook(root, request, { takeMs = 15_000, answerMs = ANSWER_MS, everyMs = 60 } = {}) {
  const folder = path.join(root, ...LOOK_FOLDER.split('/'));
  const id = randomUUID();
  const file = path.join(folder, `${id}.request.json`);
  const answer = path.join(folder, `${id}.answer.json`);
  const gone = {
    ok: false,
    text: 'Wing is not answering looks now: it does so while a build or an edit of this game runs. Go on without the picture.',
    picture: null
  };
  if (!fs.existsSync(folder)) return gone;
  try {
    // Written beside its place and moved into it, so that Wing never reads half a request.
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(request));
    fs.renameSync(`${file}.tmp`, file);
  } catch (error) {
    return { ok: false, text: `The request could not be written to ${LOOK_FOLDER}: ${error.message}`, picture: null };
  }
  const asked = Date.now();
  for (;;) {
    await wait(everyMs);
    if (fs.existsSync(answer)) {
      let said;
      try {
        said = JSON.parse(fs.readFileSync(answer, 'utf8'));
      } catch {
        // Windows may still hold the file for the program that wrote it.
        if (Date.now() - asked < answerMs) continue;
        return gone;
      }
      fs.rmSync(answer, { force: true });
      // The picture lies under the name asked with, whatever the answer calls it.
      const picture = said.picture ? `${LOOK_FOLDER}/${id}.jpg` : null;
      return { ok: said.ok === true, text: String(said.text ?? ''), picture, width: said.width, height: said.height };
    }
    // The folder goes when the build ends, and with it who answers.
    if (!fs.existsSync(folder)) return gone;
    const since = Date.now() - asked;
    if (since > takeMs && fs.existsSync(file)) {
      fs.rmSync(file, { force: true });
      return gone;
    }
    if (since > answerMs)
      return {
        ok: false,
        text: 'Wing took the request and did not answer. Ask again, or go on without the picture.',
        picture: null
      };
  }
}

/** The request a command line asks for; throws with what is wrong with it. */
export function requestFrom(args) {
  const request = {};
  const values = [...args];
  while (values.length) {
    const word = values.shift();
    if (!word.startsWith('--')) {
      if (request.model !== undefined) throw new Error(`One module at a time: ${word} is a second.`);
      request.model = word;
      continue;
    }
    const [, key, joined] = /^--([a-z]+)(?:=([^]*))?$/.exec(word) ?? [];
    if (!['name', 'args', 'views', 'part', 'zoom', 'at', 'draw', 'time', 'clip', 'size', 'export'].includes(key))
      throw new Error(`There is no option ${word}.`);
    const value = joined ?? values.shift();
    if (value === undefined) throw new Error(`--${key} needs a value.`);
    if (key === 'args')
      try {
        request.args = JSON.parse(value);
      } catch {
        throw new Error(`--args is a JSON list, such as '["red", 2]'.`);
      }
    else if (key === 'views')
      request.views = value
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(view => (/^-?[\d.]+:-?[\d.]+$/.test(view) ? view.split(':').map(Number) : view));
    else if (key === 'at') {
      request.at = value
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      if (request.at.length !== 3 || !request.at.every(Number.isFinite))
        throw new Error(`--at is a point x,y,z, and not ${JSON.stringify(value.slice(0, 40))}.`);
    } else if (['time', 'size', 'zoom'].includes(key)) {
      if (!value.trim() || !Number.isFinite(Number(value)))
        throw new Error(`--${key} is a number, and not ${JSON.stringify(value.slice(0, 40))}.`);
      request[key] = Number(value);
    } else request[key] = value;
  }
  if (request.model === undefined) throw new Error('Name the module that makes the model.');
  return request;
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.length || args.includes('--help') || args.includes('-h')) {
    console.log(LOOK_USAGE);
    return args.length ? 0 : 2;
  }
  let request;
  try {
    request = requestFrom(args);
  } catch (error) {
    console.error(`${error.message}\n\n${LOOK_USAGE}`);
    return 2;
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const answer = await askForLook(root, request);
  console.log(answer.text);
  if (answer.picture)
    console.log(`Picture, ${answer.width} by ${answer.height}: ${answer.picture} (open it to see the model)`);
  return answer.ok ? 0 : 1;
}

/** Whether the module at `url` is the program Node was started with, and not one that another module imported. */
export function isProgram(url) {
  try {
    return fs.realpathSync(process.argv[1]) === fileURLToPath(url);
  } catch {
    return false;
  }
}

// Run by itself it asks; Wing's own modules import the functions.
if (isProgram(import.meta.url)) process.exitCode = await main();
