// SPDX-License-Identifier: Apache-2.0
/**
 * Turns the turns Wing recorded of a real agent (`WING_STUDIO_RECORD`, `--record` in `studio-benchmark.mjs`) into a
 * replay that the tests' stand-in agent plays back (`FAKE_AGENT_REPLAY`):
 *
 *   node scripts/studio-replay-fixture.mjs --create <record>/<studio-id> [--grow <record>/<studio-id>]
 *                                          --brief <text> [--choices <json>] --into tests/fixtures/replays/<name>
 *
 * A new game keeps two turns: the plan as the agent wrote it, then every file it wrote after that, as it last wrote
 * it, with the milestone's answer. The checks, repairs and playtests ran on the real game, so their turns are folded
 * into the second, and the replay ends with the game the agent ended with. A step built later (`--grow`) keeps one
 * turn, folded the same way. Text is kept as the repository keeps it; which files had a byte order mark or CRLF line
 * ends is noted, and the stand-in writes them so again.
 */
import fs from 'node:fs';
import path from 'node:path';

function option(name) {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : undefined;
}

/** The recorded turns in `folder` that succeeded, in order, each with the folder of its files. */
function readTurns(folder) {
  return fs
    .readdirSync(folder)
    .map(name => /^turn-(\d+)\.json$/.exec(name))
    .filter(Boolean)
    .map(match => Number(match[1]))
    .sort((a, b) => a - b)
    .map(index => ({
      ...JSON.parse(fs.readFileSync(path.join(folder, `turn-${index}.json`), 'utf8')),
      files: path.join(folder, `turn-${index}`)
    }))
    .filter(turn => turn.ok);
}

/** The turns as one: each file as it was last written, what was removed and not written again, every picture. */
function fold(turns) {
  const files = new Map();
  const removed = new Set();
  const bom = new Set();
  const crlf = new Set();
  const pictures = new Map();
  for (const turn of turns) {
    for (const name of turn.written) {
      let text = fs.readFileSync(path.join(turn.files, name), 'utf8');
      const marked = (turn.bom || []).includes(name) || text.startsWith('﻿');
      const windows = (turn.crlf || []).includes(name) || text.includes('\r\n');
      text = text
        .replace(/^﻿/, '')
        .replace(/\r\n?/g, '\n')
        .replace(/\s*$/, '\n');
      files.set(name, text);
      removed.delete(name);
      if (marked) bom.add(name);
      else bom.delete(name);
      if (windows) crlf.add(name);
      else crlf.delete(name);
    }
    for (const name of turn.removed || []) {
      files.delete(name);
      removed.add(name);
    }
    for (const picture of turn.pictures || []) pictures.set(picture.name, picture);
  }
  return { files, removed: [...removed], bom: [...bom], crlf: [...crlf], pictures: [...pictures.values()] };
}

/** Writes `turn` as turn `index` of the replay's `part`. */
function writeTurn(into, part, index, asked, answer, folded) {
  const root = path.join(into, part);
  for (const [name, text] of folded.files) {
    const file = path.join(root, `turn-${index}`, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  const written = [...folded.files.keys()].sort();
  fs.writeFileSync(
    path.join(root, `turn-${index}.json`),
    JSON.stringify(
      {
        asked,
        ok: true,
        answer,
        written,
        removed: folded.removed.sort(),
        bom: folded.bom.sort(),
        crlf: folded.crlf.sort(),
        pictures: folded.pictures.sort((a, b) => a.name.localeCompare(b.name))
      },
      null,
      2
    ) + '\n'
  );
}

const create = option('create');
const grow = option('grow');
const brief = option('brief');
const into = option('into');
if (!create || !brief || !into) {
  throw new TypeError('Usage: node scripts/studio-replay-fixture.mjs --create <folder> --brief <text> --into <folder>');
}
fs.rmSync(into, { recursive: true, force: true });

const made = readTurns(create);
if (made.length < 2) throw new Error('A new game needs the plan and at least one turn after it.');
writeTurn(into, 'create', 1, made[0].asked, made[0].answer, fold([made[0]]));
writeTurn(into, 'create', 2, made[1].asked, made[1].answer, fold(made.slice(1)));
const grown = grow ? readTurns(grow) : [];
if (grown.length) writeTurn(into, 'grow', 1, grown[0].asked, grown[0].answer, fold(grown));

const choices = option('choices');
fs.writeFileSync(
  path.join(into, 'replay.json'),
  JSON.stringify(
    {
      brief,
      ...(choices ? { choices: JSON.parse(choices) } : {}),
      agent: 'codex',
      turns: { create: made.length, grow: grown.length }
    },
    null,
    2
  ) + '\n'
);
console.log(`${into}: create ${made.length} turns, grow ${grown.length}`);
