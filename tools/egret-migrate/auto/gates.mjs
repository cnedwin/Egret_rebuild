// SPDX-License-Identifier: Apache-2.0
/**
 * What a piece of work has to pass before it becomes part of the game. None of this asks an agent for its opinion: the
 * types hold, the tests pass, every thing of the old game has its place, no file of someone else was touched, and
 * nothing imitates the old engine.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { json } from '../inspect.mjs';
import { ledgerNote } from '../rewrite/review-report.mjs';
import { checkLedger } from '../rewrite/review.mjs';
import { addedLines, baseOf, changedFiles, DESK, git, putBack, withMarks } from './git.mjs';

const TYPES_MS = 5 * 60_000,
  TESTS_MS = 3 * 60_000,
  /** An agent reads this much of one kind of trouble. The rest shows once that is mended. */
  MOST_TOLD = 40;

/** What only the tool writes. An agent adds steps, and nothing else in `design`. */
const PROTECTED =
  /^(?:design\/(?!steps\/)|design\.md$|src\/parts\/index\.ts$|types\/|wing\.(?:project|game)\.json$|tsconfig\.json$|\.git|AGENTS\.md$)/;

/** The ledger of the piece that is written in a folder. */
export const LEDGER = `${DESK}/ledger.json`;
export const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

/** Runs a program of Node and gives its answer. It never throws because the program found something. */
export const runNode = (args, { cwd, milliseconds, signal, env = process.env }) =>
  new Promise(resolve => {
    const child = spawn(process.execPath, args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '',
      late = false;
    const add = part => (text = (text + part).slice(-2_000_000)),
      end = () => child.kill('SIGKILL'),
      timer = setTimeout(() => {
        late = true;
        end();
      }, milliseconds);
    signal?.addEventListener('abort', end, { once: true });
    child.stdout.setEncoding('utf8').on('data', add);
    child.stderr.setEncoding('utf8').on('data', add);
    child.on('error', error => add(error.message));
    child.on('close', code => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', end);
      resolve({ code, text, late });
    });
  });

/** The type errors of the project in `folder`, as `file(line,column): error …`. */
export async function checkTypes(folder, { typescript, signal }) {
  const compiler = path.join(path.dirname(typescript), 'tsc.js'),
    { code, text, late } = await runNode([compiler, '-p', '.', '--noEmit', '--pretty', 'false'], {
      cwd: folder,
      milliseconds: TYPES_MS,
      signal
    });
  if (late) return ['The type check did not end within five minutes.'];
  const found = text.split(/\r?\n/).filter(line => /error TS\d+:/.test(line));
  return code && !found.length ? [text.trim().slice(-600) || `The type check ended with ${code}.`] : found;
}

/** The tests of the project that fail, each with its first lines. They may read the project and nothing else. */
export async function runTests(folder, { signal }) {
  const tests = path.join(folder, 'tests');
  const files = fs.existsSync(tests)
    ? fs.readdirSync(tests, { recursive: true }).filter(file => /\.test\.(?:ts|mts|js|mjs)$/.test(file))
    : [];
  if (!files.length) return [];
  const own = fs.realpathSync.native(folder),
    { code, text, late } = await runNode(
      [
        ...['--permission', `--allow-fs-read=${own}`, '--test', '--test-isolation=none', '--test-reporter=tap'],
        // By their full names they are not found: that would take a look at the folders above.
        ...files.sort().map(file => `tests/${file.split(path.sep).join('/')}`)
      ],
      { cwd: own, milliseconds: TESTS_MS, signal, env: { NODE_NO_WARNINGS: '1', SystemRoot: process.env.SystemRoot } }
    );
  if (late) return ['The tests did not end within three minutes.'];
  if (code === 0) return [];
  const failures = [],
    lines = text.split(/\r?\n/);
  lines.forEach((line, n) => {
    const name = /^\s*not ok \d+ - (.*)$/.exec(line)?.[1];
    if (!name) return;
    const told = lines
      .slice(n + 1, n + 30)
      .map(one => /^\s*(?:error|location|expected|actual): (.*)$/.exec(one)?.[0].trim())
      .filter(Boolean);
    failures.push(`${name}: ${told.join('; ')}`.replaceAll(own + path.sep, '').slice(0, 700));
  });
  return failures.length ? failures : [text.trim().slice(-900)];
}

/** Writes the ledger of one piece: its units, as the project has them now. One that was begun stays. */
export function writePart(project, folder, { units }) {
  const file = path.join(folder, LEDGER);
  if (fs.existsSync(file)) return file;
  const whole = readJson(path.join(project, 'design/ledger.json'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    json({
      about: whole.about,
      differences: {},
      units: Object.fromEntries(units.filter(one => whole.units[one]).map(one => [one, whole.units[one]]))
    })
  );
  return file;
}

/** Puts the ledger of a piece into the whole one that `folder` holds. */
export function joinPart(folder) {
  const file = path.join(folder, LEDGER);
  if (!fs.existsSync(file)) return;
  const own = path.join(folder, 'design/ledger.json'),
    whole = readJson(own),
    part = readJson(file);
  for (const [unit, entry] of Object.entries(part.units ?? {})) if (whole.units[unit]) whole.units[unit] = entry;
  whole.differences = { ...whole.differences, ...part.differences };
  fs.writeFileSync(own, json(whole));
}

export const textIn = folder => file => {
  const full = path.resolve(folder, file);
  if (!full.startsWith(path.resolve(folder) + path.sep)) return undefined;
  try {
    return fs.readFileSync(full, 'utf8');
  } catch {
    return undefined;
  }
};

/** What the ledger of a piece still lacks, and what it says was changed or left out on purpose. */
export function lookAtPart(folder, { units }, blank) {
  let part;
  try {
    part = readJson(path.join(folder, LEDGER));
  } catch (error) {
    return { open: [`${LEDGER} cannot be read: ${error.message}`], done: 0, does: 0, reasons: [] };
  }
  const own = blank.units.filter(unit => units.includes(unit.id)),
    account = checkLedger(own, part, textIn(folder));
  return {
    open: account.unfinished.map(one => ledgerNote(one)[0]),
    done: account.done + account.changed + account.dropped,
    does: account.units + account.does,
    reasons: account.reasons
  };
}

/** Text without its comments and strings, so that a word in either is no use of anything. */
const bare = text =>
  text
    .replace(/(['"`])(?:\\.|(?!\1)[^\\\n])*\1/g, '""')
    .replace(/\/\/.*$/, '')
    .replace(/\/\*.*?\*\//g, '');

const HABITS = [
  [/^\s*(?:\/\/|\/\*)\s*@ts-(?:nocheck|ignore|expect-error)/, 'switches the type check off'],
  [/(?<![\w.$])(?:egret|eui|RES|dragonBones)\.[A-Za-z_$]/, 'uses or imitates Egret 5', true],
  [/\bas\s+any\b|:\s*any\b(?!\w)|<any>/, 'takes `any` where the type is known or can be written', true],
  [/\bfrom\s+['"][^'"]*design\//, 'imports from `design`, which is there to be read alone']
];

/** Lines that a piece added in a way that the guide rules out. */
async function findHabits(folder, base, files) {
  const found = [];
  for (const file of files.filter(one => /^(?:src|tests)\/.*\.[mc]?ts$/.test(one)))
    for (const { line, text } of await addedLines(folder, base, file))
      for (const [pattern, why, code] of HABITS)
        if (pattern.test(code ? bare(text) : text)) found.push(`${file}:${line} ${why}: ${text.trim().slice(0, 120)}`);
  return found;
}

/** The files a piece may not touch: those of the tool, and those that other pieces write. */
export function notOwn(changed, piece, pieces) {
  const own = new Set([...piece.places, ...piece.skins]);
  const others = new Map(
    pieces
      .filter(one => one.id !== piece.id && one.kind === 'feature')
      .flatMap(one => [...one.places, ...one.skins, partPlace(one)].map(file => [file, one.id]))
  );
  return changed.filter(file => PROTECTED.test(file) || (!piece.free && others.has(file) && !own.has(file)));
}

/** The module in which a piece tells the game of its screens and windows. */
export const partPlace = ({ id }) => `src/parts/${id}.ts`;

/** The steps files that take fewer pictures than before. An agent may not get rid of a difference that way. */
async function shortened(folder, base, files) {
  const shots = text => new Set([...text.matchAll(/\.shot\(\s*(['"`])(.*?)\1/g)].map(([, , name]) => name)),
    found = [];
  for (const file of files.filter(one => /^design\/steps\/.*\.mjs$/.test(one))) {
    const before = await git(folder, ['show', `${base}:${file}`], { quiet: true }),
      now = textIn(folder)(file) ?? '';
    if (before !== undefined && [...shots(before)].some(name => !shots(now).has(name))) found.push(file);
  }
  return found;
}

/** Goes through everything, and says how much is left. `lines` is told to the agent that writes the piece. */
export async function checkPiece({ project, folder, piece, pieces, blank, typescript, signal }) {
  const changed = await changedFiles(project, folder),
    base = await baseOf(project, folder),
    foreign = [...notOwn(changed, piece, pieces), ...(await shortened(folder, base, changed))];
  if (foreign.length) await putBack(folder, base, foreign);
  const own = changed.filter(file => !foreign.includes(file)),
    marks = withMarks(folder, own),
    [types, tests] = marks.length
      ? [[], []]
      : [await checkTypes(folder, { typescript, signal }), await runTests(folder, { signal })],
    habits = await findHabits(folder, base, own),
    ledger = lookAtPart(folder, piece, blank);
  const troubles = [
    ['These files still hold both versions of the same lines. Settle them:', marks],
    ['Type errors:', types],
    ['Tests that fail:', tests],
    ['Against the rules of the guide:', habits],
    [`Open in ${LEDGER}:`, ledger.open],
    [
      'These files belong to the tool or to another piece, or are steps that lost a picture. They were put back:',
      foreign
    ]
  ];
  return {
    changed: own,
    counts: {
      marks: marks.length,
      types: types.length,
      tests: tests.length,
      habits: habits.length,
      ledger: ledger.open.length
    },
    ledger: { done: ledger.done, does: ledger.does, reasons: ledger.reasons },
    // What was put back is told, and is no work left to do.
    open: marks.length + types.length + tests.length + habits.length + ledger.open.length,
    lines: troubles.flatMap(([title, list]) =>
      list.length
        ? [
            title,
            ...list.slice(0, MOST_TOLD).map(one => `- ${one}`),
            ...(list.length > MOST_TOLD ? [`- … and ${list.length - MOST_TOLD} more`] : []),
            ''
          ]
        : []
    )
  };
}
