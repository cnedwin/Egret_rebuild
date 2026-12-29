// SPDX-License-Identifier: Apache-2.0
/**
 * What a piece of work has to pass before it becomes part of the game. None of this asks an agent for its opinion: the
 * types hold, the tests pass, every thing of the old game has its place, no file of someone else was touched, and
 * nothing imitates the old engine.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { json } from '../inspect.mjs';
import { ledgerNote } from '../rewrite/review-report.mjs';
import { checkLedger } from '../rewrite/review.mjs';
import { addedLines, baseOf, changedFiles, DESK, git, putBack, unsettled, withMarks, writtenSince } from './git.mjs';

const TYPES_MS = 5 * 60_000,
  TESTS_MS = 3 * 60_000,
  /** An agent reads this much of one kind of trouble. The rest shows once that is mended. */
  MOST_TOLD = 40;

/** The loading screen of the template, which stands at the place of the old one. */
export const LOADING = 'src/scenes/loading.ts';

/** What only the tool writes. An agent adds steps, and nothing else in `design`. */
const PROTECTED =
  /^(?:design\/(?!steps\/)|design\.md$|src\/parts\/index\.ts$|types\/|wing\.(?:project|game)\.json$|tsconfig\.json$|\.git|AGENTS\.md$)/;

/** The list of all parts. The tool writes it once, and what the owner asks for may add a part. */
const PARTS = 'src/parts/index.ts';

/** The ledger of the piece that is written in a folder. */
export const LEDGER = `${DESK}/ledger.json`;
/** The same as it was before anyone wrote in it. */
const BEGUN = `${DESK}/ledger.begun.json`;
export const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

/**
 * Runs a program of Node and gives its answer. It never throws because the program found something, but does when
 * `signal` has ended all work. `by` is the signal that ended a program which did not end by itself.
 */
export const runNode = (args, { cwd, milliseconds, signal, env = process.env }) =>
  new Promise(resolve => {
    signal?.throwIfAborted();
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
    child.on('close', (code, by) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', end);
      resolve({ code, by, text, late });
    });
  });

/** The type errors of the project in `folder`, as `file(line,column): error …`. */
export async function checkTypes(folder, { typescript, signal }) {
  const compiler = path.join(path.dirname(typescript), 'tsc.js'),
    { code, by, text, late } = await runNode([compiler, '-p', '.', '--noEmit', '--pretty', 'false'], {
      cwd: folder,
      milliseconds: TYPES_MS,
      signal
    });
  if (late) return ['The type check did not end within five minutes.'];
  const found = text.split(/\r?\n/).filter(line => /error TS\d+:/.test(line));
  if (code === 0 || found.length) return found;
  return [[`The type check ended with ${by ?? code}.`, text.trim().slice(-600)].filter(Boolean).join(' ')];
}

/** The tests of the project that fail, each with its first lines. They may read the project and nothing else. */
export async function runTests(folder, { signal }) {
  const tests = path.join(folder, 'tests');
  const files = fs.existsSync(tests)
    ? fs.readdirSync(tests, { recursive: true }).filter(file => /\.test\.(?:ts|mts|js|mjs)$/.test(file))
    : [];
  if (!files.length) return [];
  const own = fs.realpathSync.native(folder),
    { code, by, text, late } = await runNode(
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
  if (failures.length) return failures;
  return [[`The tests ended with ${by ?? code}.`, text.trim().slice(-900)].filter(Boolean).join(' ')];
}

/** Writes the ledger of one piece: its units, as the project has them now. One that was begun stays. */
export function writePart(project, folder, { units }) {
  const file = path.join(folder, LEDGER);
  if (fs.existsSync(file)) return file;
  const whole = readJson(path.join(project, 'design/ledger.json'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const text = json({
    about: whole.about,
    differences: {},
    units: Object.fromEntries(units.filter(one => whole.units[one]).map(one => [one, whole.units[one]]))
  });
  fs.writeFileSync(path.join(folder, BEGUN), text);
  fs.writeFileSync(file, text);
  return file;
}

/** An object with what `mine` has otherwise than `begun`, and all else as it is in `whole`. An agent may leave out any. */
const withOwn = (whole = {}, mine = {}, begun = {}) => ({
  ...whole,
  ...Object.fromEntries(Object.entries(mine ?? {}).filter(([name, value]) => !isDeepStrictEqual(value, begun?.[name])))
});

/**
 * Puts the ledger of a piece into the whole one that `folder` holds. Several may have begun with the same entries, so
 * only what this one wrote goes in, and what others wrote meanwhile stays.
 */
export function joinPart(folder) {
  const file = path.join(folder, LEDGER);
  if (!fs.existsSync(file)) return;
  const own = path.join(folder, 'design/ledger.json'),
    begun = path.join(folder, BEGUN),
    whole = readJson(own),
    part = readJson(file),
    before = fs.existsSync(begun) ? readJson(begun) : {};
  for (const [unit, entry] of Object.entries(part.units ?? {})) {
    const known = whole.units[unit],
      first = before.units?.[unit];
    if (known)
      whole.units[unit] = { ...withOwn(known, entry, first), does: withOwn(known.does, entry?.does, first?.does) };
  }
  whole.differences = withOwn(whole.differences, part.differences, before.differences);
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

/** The files that an entry of the ledger names. */
export const filesAt = at =>
  [at ?? []]
    .flat()
    .flatMap(one => String(one).split(/[,，、]/))
    .map(one =>
      one
        .trim()
        .replace(/^\.\//, '')
        .replace(/[#:].*$/, '')
    );

/**
 * Entries that say something is there, and name nothing but files that hold none of it: what the tool made and nobody
 * wrote in since, or a file without any code. `made` tells whether the tool made a file. With `true` it also counts the
 * controls that it began: one that is like that is there, but nothing of what it does is.
 */
function hollow(folder, units, part, made) {
  const isEmpty = file => {
      const text = textIn(folder)(file);
      return /\.[mc]?ts$/.test(file) && text !== undefined && !bareText(text).replace(/export\s*\{\s*\}|[\s;]/g, '');
    },
    isHollow = ({ at, status }, isThing) => {
      if (status !== 'done' && status !== 'changed') return false;
      const files = filesAt(at).filter(file => textIn(folder)(file) !== undefined);
      return files.length > 0 && files.every(file => made(file, isThing) || isEmpty(file));
    };
  return units.flatMap(({ id, does }) => {
    const entry = part.units?.[id];
    if (!entry || entry.status === 'dropped') return [];
    return [[id, entry, false], ...does.map(one => [`${id} > ${one.id}`, entry.does?.[one.id], true])]
      .filter(([, one, isThing]) => isHollow(one ?? {}, isThing))
      .map(
        ([name, { at }]) => `${name}: nothing was written in ${[at].flat().join(', ')} yet. Name the code that does it.`
      );
  });
}

/**
 * What the ledger of a piece still lacks, and what it says was changed or left out on purpose. `made` tells whether a
 * file is still as the tool made it.
 */
export function lookAtPart(folder, { units }, blank, made = () => false) {
  let part;
  try {
    part = readJson(path.join(folder, LEDGER));
  } catch (error) {
    return { open: [`${LEDGER} cannot be read: ${error.message}`], done: 0, does: 0, reasons: [] };
  }
  const own = blank.units.filter(unit => units.includes(unit.id)),
    account = checkLedger(own, part, textIn(folder));
  return {
    open: [...account.unfinished.map(one => ledgerNote(one)[0]), ...hollow(folder, own, part, made)],
    done: account.done + account.changed + account.dropped,
    does: account.units + account.does,
    reasons: account.reasons
  };
}

/** One comment, string, piece of a template, or pattern at the place where a text is read. */
const COMMENT = /\/\/[^\n]*|\/\*[^]*?(?:\*\/|$)/y,
  STRING = /'(?:\\[^]|[^'\\\n])*'?|"(?:\\[^]|[^"\\\n])*"?/y,
  TEMPLATE = /(?:\\[^]|\$(?!\{)|[^\\`$])*(?:`|\$\{|$)/y,
  PATTERN = /\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\/[a-z]*/y,
  /** After these a slash begins a pattern. After anything else it divides. */
  BEFORE_PATTERN = /(?:^|[=(,:;&|?{}[+*%<>~^-]|(?<![\w$)\]])!|\b(?:return|typeof|case|of|in|void))\s*$/;

/**
 * Code without its comments and strings, so that a word in either is no use of anything. Lines and columns stay where
 * they are, and so does the code inside of a template.
 */
export function bareText(text) {
  let bare = '',
    at = 0;
  // How many brackets are open in each template that the place lies in.
  const open = [],
    take = pattern => {
      pattern.lastIndex = at;
      const [found] = pattern.exec(text) ?? [''];
      // Quotes stay: a slash after a string divides.
      bare += found.replace(pattern === COMMENT || pattern === PATTERN ? /[^\n]/g : /[^\n'"`]/g, ' ');
      at += found.length;
      return found;
    },
    template = () => {
      if (!take(TEMPLATE).endsWith('${')) return;
      bare = `${bare.slice(0, -1)}{`;
      open.push(0);
    };
  while (at < text.length) {
    const one = text[at];
    if (one === '/' && (take(COMMENT) || (BEFORE_PATTERN.test(bare.slice(-40)) && take(PATTERN)))) continue;
    if ((one === "'" || one === '"') && take(STRING)) continue;
    bare += one;
    at++;
    if (one === '`') template();
    else if (one === '{' && open.length) open[open.length - 1]++;
    else if (one === '}' && open.length && open[open.length - 1]-- === 0) {
      open.pop();
      template();
    }
  }
  return bare;
}

/** What new code must not do: a pattern, what to say of it, and whether only code counts and not a comment. */
const HABITS = [
  [/(?:\/\/|\/\*)\s*@ts-(?:nocheck|ignore|expect-error)/, 'switches the type check off'],
  [
    /(?:[:<|&=[(]|=>|\b(?:as|is|extends|readonly)\b)\s*any\b(?!\s*[(.:])|,\s*any\s*(?:\[\]\s*)*[>,\]]/,
    ...['takes `any` where the type is known or can be written', true]
  ],
  [/\bfrom\s+['"][^'"]*design\//, 'imports from `design`, which is there to be read alone']
];

/** Lines that a piece added in a way that the guide rules out. */
async function findHabits(folder, base, files, more) {
  const found = [];
  for (const file of files.filter(one => /^(?:src|tests)\/.*\.[mc]?ts$/.test(one))) {
    const bare = bareText(textIn(folder)(file) ?? '').split('\n');
    for (const { line, text } of await addedLines(folder, base, file))
      for (const [pattern, why, code] of [...HABITS, ...more])
        if (pattern.test(code ? bare[line - 1] : text))
          found.push(`${file}:${line} ${why}: ${text.trim().slice(0, 120)}`);
  }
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
  return changed.filter(
    file =>
      (PROTECTED.test(file) && !(piece.asked && file === PARTS)) || (!piece.free && others.has(file) && !own.has(file))
  );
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

/**
 * Goes through everything, and says how much is left. `lines` is told to the agent that writes the piece. `habits` are
 * those of the engine that the game comes from.
 */
export async function checkPiece({ project, folder, piece, pieces, blank, typescript, signal, habits: more }) {
  // Before anything else, as the next line makes Git forget them.
  const collided = await unsettled(folder),
    changed = await changedFiles(project, folder),
    base = await baseOf(project, folder),
    foreign = [...notOwn(changed, piece, pieces), ...(await shortened(folder, base, changed))];
  if (foreign.length) await putBack(folder, base, foreign);
  const own = changed.filter(file => !foreign.includes(file)),
    marks = withMarks(folder, own),
    // Pictures, and files that one deleted while another wrote in them, hold no marks.
    unmarked = collided.filter(file => !marks.includes(file) && !foreign.includes(file)),
    written = new Set(await writtenSince(folder)),
    places = new Set(pieces.flatMap(one => one.places)),
    // The loading screen of the template runs as it is. All else that the tool made waits for someone to go on with it.
    // Whoever mends what a comparison found did not promise to write any of them.
    made = (file, isThing) =>
      !piece.free &&
      !written.has(file) &&
      (/^src\/(?:parts|skins)\//.test(file) || (isThing && places.has(file) && file !== LOADING)),
    [types, tests] = marks.length
      ? [[], []]
      : [await checkTypes(folder, { typescript, signal }), await runTests(folder, { signal })],
    habits = await findHabits(folder, base, own, more),
    ledger = lookAtPart(folder, piece, blank, made);
  signal?.throwIfAborted();
  const troubles = [
    ['These files still hold both versions of the same lines. Settle them:', marks],
    [
      'Someone else changed or deleted these files at the same time. What lies there now is one version of the two. Make sure that it is the right one:',
      unmarked
    ],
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
    back: foreign,
    // With `marks` nobody knows how many types and tests fail, as files with both versions in them hide it.
    counts: {
      marks: marks.length + unmarked.length,
      types: types.length,
      tests: tests.length,
      habits: habits.length,
      ledger: ledger.open.length
    },
    ledger: { done: ledger.done, does: ledger.does, reasons: ledger.reasons },
    // What was put back is told, and is no work left to do.
    open: marks.length + unmarked.length + types.length + tests.length + habits.length + ledger.open.length,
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
