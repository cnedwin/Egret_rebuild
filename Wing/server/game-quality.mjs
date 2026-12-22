// SPDX-License-Identifier: Apache-2.0
/**
 * Quality gates of a game an agent made, so that it comes out consistent, clean and original without a human reviewer.
 *
 * Six official templates built and polished in December 2026 each passed every check Wing ran, and an independent
 * reader still found ten to twelve real problems in each: a design that said a windmill had four blades where its
 * collider had two and a demo ran at "8–12×" where the code ran 24×, test titles that claimed what their assertions
 * did not check, plan counts that disagreed with the tables, columns, strings and pictures nothing used, numbers written
 * twice, six generations of save migrations in a game never released, test helpers named after milestones, and the
 * word "mult" of another game. Here:
 *
 * - **Static facts** (`consistencyFacts`): tables, columns and strings no module under `src/` names; plan counts that
 *   are not the tables' rows; assets no slot names; slots no code shows and slots whose file is missing; tuning no
 *   code reads.
 * - **Development leftovers** (`leftoverFindings`): save migrations in a game never released, legacy fields kept beside
 *   their replacements, files and test helpers named after milestones, exports only tests use, TODO and FIXME.
 * - **A consistency review** (`consistencyRound`): once a whole game is built, a reviewer that did not build it reads
 *   design.md, plan.json, the tables, tuning, the slots, release.json, the tests and the strings against the code,
 *   starting from those facts, and lists the fixes with file and line; the builder makes them in one turn. One review
 *   and one fix at most, and no fix when the list is empty.
 * - **Advice for readiness** (`adviceItems`): originality and leftovers, shown to the creator, not counted in the score
 *   and never asked of a readiness turn.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { throwIfStopped } from './build-jobs.mjs';
import { originalityHits, originalityLines } from './originality.mjs';
import { reconcileSlots } from './play-preview.mjs';
import { readRelease } from './release-kit.mjs';

/** How a consistency review runs, as AI Center sets `studioConsistencyReview`. */
export const CONSISTENCY_REVIEW_MODES = ['whole', 'all', 'off'];

/** After a whole build only, unless AI Center says otherwise. */
export const CONSISTENCY_REVIEW_DEFAULT = 'whole';

/** At most this many fixes of a reviewer's list are taken. */
const MAX_FIXES = 20;

/** At most this many facts of each kind are given to the reviewer. */
const MAX_FACTS = 30;

/** The tables Wing reads itself: the strings `wing.text` shows and the credits `wing.credits` lists. */
const WING_TABLES = new Set(['strings', 'credits']);

/** A string Wing reads itself: the game's title, for its store page (`readRelease`). */
const WING_STRING = /^(?:game[._-]?)?title$/i;

/** A column holding a language of a row's words, read as `row[language]`. */
const LANGUAGE_COLUMN =
  /^(?:zh|en|ja|ko|fr|de|es|pt|ru|it)(?:[-_][A-Za-z]+)?$|[-_](?:zh|en|ja|ko)$|[a-z](?:Zh|En|Ja|Ko)$/;

/** The setting as it is kept, or the default for anything else. */
export function consistencyMode(value) {
  return CONSISTENCY_REVIEW_MODES.includes(value) ? value : CONSISTENCY_REVIEW_DEFAULT;
}

/**
 * Whether a run reviews its game for consistency: a new game whose every milestone is built (`whole`), and with `all`
 * also an edit that builds the plan's last milestone (`complete` is what `runStudio` reads of each).
 */
export function consistencyWanted(mode, { edit = false, complete = false } = {}) {
  const read = consistencyMode(mode);
  if (read === 'off' || !complete) return false;
  return !edit || read === 'all';
}

function readJson(file) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return undefined;
  }
}

const rowsOf = table => (Array.isArray(table) ? table : Array.isArray(table?.rows) ? table.rows : []);
const escapeRegExp = text => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The files under `sub` of `dir`, as paths from `dir` with forward slashes. */
function filesUnder(dir, sub) {
  const root = path.join(dir, sub);
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry =>
      path
        .relative(dir, path.join(entry.parentPath ?? entry.path, entry.name))
        .split(path.sep)
        .join('/')
    )
    .filter(name => !name.split('/').includes('node_modules'))
    .sort();
}

/**
 * A module's text twice: `plain` without its comments, and `code` without its comments and the insides of its
 * strings, at the same length, so that a position in either is a position in the text. A regular expression is read
 * as code; one holding a quote may blank the rest of its line.
 */
export function splitCode(text) {
  let code = '';
  let plain = '';
  let at = 0;
  const end = text.length;
  while (at < end) {
    const char = text[at];
    const next = text[at + 1];
    if (char === '/' && (next === '/' || next === '*')) {
      const close = next === '/' ? text.indexOf('\n', at) : text.indexOf('*/', at + 2);
      const stop = close < 0 ? end : next === '/' ? close : close + 2;
      const blank = text.slice(at, stop).replace(/[^\n]/g, ' ');
      code += blank;
      plain += blank;
      at = stop;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      let close = at + 1;
      while (close < end && text[close] !== char && (char === '`' || text[close] !== '\n')) {
        close += text[close] === '\\' ? 2 : 1;
      }
      const stop = Math.min(end, close + 1);
      const quoted = text.slice(at, stop);
      code += char + quoted.slice(1, -1).replace(/[^\n]/g, ' ') + (quoted.length > 1 ? quoted.at(-1) : '');
      plain += quoted;
      at = stop;
      continue;
    }
    code += char;
    plain += char;
    at++;
  }
  return { code, plain };
}

/** The modules and tests of the game, each `{ file, text, code, plain }` (see `splitCode`). */
function gameSources(dir) {
  return ['src', 'tests'].flatMap(sub =>
    filesUnder(dir, sub)
      .filter(file => /\.(?:ts|mts|tsx|js|mjs|cjs)$/.test(file) && !/\.d\.ts$/.test(file))
      .map(file => {
        const text = fs.readFileSync(path.join(dir, file), 'utf8');
        return { file, text, ...splitCode(text) };
      })
  );
}

/** The line of `text` at `index`, counted from 1. */
const lineAt = (text, index) => text.slice(0, index).split('\n').length;

/**
 * Whether the name at `index` of `text`, `length` long, is defined there: a key of an object or a field of a type,
 * followed by `:` after `{`, `,`, `;` or `(`. After `?` it is the value of a condition, after `.` a property read.
 */
function definedAt(text, index, length) {
  if (!/^\s*\??\s*:(?!:)/.test(text.slice(index + length, index + length + 4))) return false;
  const last = text
    .slice(Math.max(0, index - 40), index)
    .trimEnd()
    .at(-1);
  if (last !== undefined && !'{,;('.includes(last)) return false;
  // A pattern that takes the value apart, `const { width: w } = picture`, reads it.
  const close = text.indexOf('}', index);
  return close < 0 || close - index > 300 || !/^\s*=(?![=>])/.test(text.slice(close + 1, close + 6));
}

/**
 * Whether modules name `name` other than where it is defined (`definedAt`): as a word of their code, or in quotes
 * other than a row's `id` or a JSON `"key"` of a module that bundles the game's data.
 */
function namesOutsideDefinitions(sources, name) {
  const word = new RegExp(`(?<![\\w$])${escapeRegExp(name)}(?![\\w$])`, 'g');
  const quoted = new RegExp(`(['"\`])${escapeRegExp(name)}\\1`, 'g');
  for (const source of sources) {
    for (const match of source.code.matchAll(word)) {
      if (!definedAt(source.code, match.index, match[0].length)) return true;
    }
    for (const match of source.plain.matchAll(quoted)) {
      const before = source.plain.slice(Math.max(0, match.index - 12), match.index);
      if (/(?:(?<![\w$])id['"]?|['"]key['"])\s*:\s*$/.test(before)) continue;
      if (definedAt(source.plain, match.index, match[0].length)) continue;
      return true;
    }
  }
  return false;
}

/**
 * Whether modules build `id` from a start and a value, as `'tip-' + n`, `` `tip${n}` `` or `'level.' + id`: a start of
 * it up to a `.`, `-`, `_` or `:`, or before its last digits, in quotes followed by `+` or `${`.
 */
function buildsName(sources, id) {
  const starts = new Set();
  for (let at = 0; at < id.length - 1; at++) if ('.-_:'.includes(id[at])) starts.add(id.slice(0, at + 1));
  const bare = id.replace(/\d+$/, '');
  if (bare && bare !== id) starts.add(bare);
  return [...starts].some(start => {
    const built = new RegExp(`['"\`]${escapeRegExp(start)}(?:['"\`]\\s*\\+|\\$\\{)`);
    return sources.some(source => built.test(source.plain));
  });
}

/** Every string the cells of a game's tables hold, the strings table's aside. */
function cellWords(tables) {
  const words = new Set();
  const visit = value => {
    if (typeof value === 'string') words.add(value);
    else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') Object.values(value).forEach(visit);
  };
  for (const [id, table] of Object.entries(tables || {})) if (id !== 'strings') visit(rowsOf(table));
  return words;
}

/** The files of `assets/` a slot names by its file or address, and the pages of the atlases among them. */
function slottedFiles(dir, slots) {
  const named = new Set();
  for (const slot of slots) {
    if (!slot || typeof slot !== 'object') continue;
    for (const value of Object.values(slot)) {
      if (typeof value !== 'string') continue;
      const at = value
        .split(/[?#]/)[0]
        .replace(/\\/g, '/')
        .search(/(?:^|\/)assets\//);
      if (at >= 0) named.add(value.split(/[?#]/)[0].replace(/\\/g, '/').slice(at).replace(/^\//, ''));
    }
  }
  for (const file of [...named].filter(name => /\.atlas$/i.test(name))) {
    try {
      for (const line of fs.readFileSync(path.join(dir, file), 'utf8').split(/\r?\n/)) {
        if (/^\S.*\.(?:png|jpe?g|webp)$/i.test(line.trim()))
          named.add(path.posix.join(path.posix.dirname(file), line.trim()));
      }
    } catch {}
  }
  return named;
}

/** The game's slots: those `wing.game.json` declares and those `slots.json` keeps. */
function gameSlots(dir) {
  const declared = rowsOf(readJson(path.join(dir, 'wing.game.json'))?.slots);
  const kept = rowsOf(readJson(path.join(dir, 'slots.json'))?.slots);
  return { declared: declared.filter(slot => slot && typeof slot.id === 'string'), kept };
}

/** Whether the game in `dir` is 3D. */
function modeOf(dir, code) {
  const project = readJson(path.join(dir, 'wing.project.json'));
  if (project?.mode === '3d' || project?.mode === '2d') return project.mode;
  return /\bwingPlay3d\s*\(/.test(code) ? '3d' : '2d';
}

/**
 * What Wing can tell without reading the design: each a sentence that begins with where it is, for the reviewer to
 * confirm against the files. Tables, columns and strings no module under `src/` names (the strings and credits Wing
 * reads itself aside, and columns of a language); the counts of `plan.json`'s scale that are not the tables' rows;
 * files of `assets/` no slot names (the style sheet and the creator's references aside); slots no code shows or plays
 * and slots whose file is missing; tuning no code reads.
 */
export function consistencyFacts(dir) {
  const sources = gameSources(dir).filter(source => source.file.startsWith('src/'));
  const facts = [];
  const tables = readJson(path.join(dir, 'tables.json'));
  const tableIds = tables && typeof tables === 'object' && !Array.isArray(tables) ? Object.keys(tables) : [];
  const unreadColumns = [];
  for (const id of tableIds) {
    if (WING_TABLES.has(id)) continue;
    const rows = rowsOf(tables[id]);
    if (!namesOutsideDefinitions(sources, id)) {
      facts.push(`tables.json \`${id}\` (${rows.length} rows): no module under src/ names this table.`);
      continue;
    }
    const columns = new Set();
    for (const row of rows) if (row && typeof row === 'object') for (const key of Object.keys(row)) columns.add(key);
    const unread = [...columns].filter(
      key => key !== 'id' && !LANGUAGE_COLUMN.test(key) && !namesOutsideDefinitions(sources, key)
    );
    if (unread.length)
      unreadColumns.push(`\`${id}\`: ${unread.slice(0, 8).join(', ')}${unread.length > 8 ? ' …' : ''}`);
  }
  if (unreadColumns.length) {
    facts.push(
      `tables.json columns no module under src/ reads: ${unreadColumns.slice(0, MAX_FACTS).join('; ')}. Read them or take them out.`
    );
  }
  // The strings no module names, nor builds from a start and a value, nor another table names.
  const strings = rowsOf(tables?.strings).filter(row => row && row.id !== undefined);
  if (strings.length) {
    const named = cellWords(tables);
    const unread = strings
      .map(row => String(row.id))
      .filter(
        id =>
          !WING_STRING.test(id) && !named.has(id) && !namesOutsideDefinitions(sources, id) && !buildsName(sources, id)
      );
    if (unread.length) {
      facts.push(
        `tables.json \`strings\`: ${unread.length} of ${strings.length} rows no module names: ${unread.slice(0, 15).join(', ')}${unread.length > 15 ? ' …' : ''}.`
      );
    }
  }
  // The counts of the plan's scale, against the rows the tables hold.
  const plan = readJson(path.join(dir, 'plan.json'));
  const counts = plan?.scale && typeof plan.scale === 'object' ? plan.scale.counts : null;
  for (const [id, count] of Object.entries(counts && typeof counts === 'object' ? counts : {})) {
    const wanted = Math.floor(Number(count));
    if (!Number.isFinite(wanted)) continue;
    if (!tableIds.includes(id))
      facts.push(`plan.json scale.counts.${id} is ${wanted}, and tables.json has no table \`${id}\`.`);
    else if (rowsOf(tables[id]).length !== wanted) {
      facts.push(
        `plan.json scale.counts.${id} is ${wanted}, and tables.json \`${id}\` holds ${rowsOf(tables[id]).length} rows.`
      );
    }
  }
  // Assets and slots.
  const { declared, kept } = gameSlots(dir);
  const slotted = slottedFiles(dir, [...declared, ...kept]);
  const plainCode = sources.map(source => source.plain).join('\n');
  const loose = [];
  for (const file of filesUnder(dir, 'assets')) {
    // The style sheet, the creator's reference pictures and a drawn icon, which Wing reads by their names.
    if (slotted.has(file) || /^assets\/(?:style|ref-\d+|(?:(?:app|game)[-_]?)?icon)\.\w+$/i.test(file)) continue;
    if (!/\.(?:png|jpe?g|webp|svg|gif|wav|mp3|ogg|m4a|glb|gltf|atlas|json)$/i.test(file)) continue;
    // A skeleton or atlas a Spine slot names beside its picture is the slot's.
    const stem = file.replace(/\.[^./]+$/, '');
    if ([...slotted].some(name => name.replace(/\.[^./]+$/, '') === stem)) continue;
    loose.push(plainCode.includes(path.posix.basename(file)) ? `${file} (the code loads it by its path)` : file);
  }
  if (loose.length) {
    facts.push(
      `Assets no slot of wing.game.json names, so the creator cannot replace them: ${loose.slice(0, MAX_FACTS).join(', ')}${loose.length > MAX_FACTS ? ' …' : ''}.`
    );
  }
  const code = sources.map(source => source.text).join('\n');
  if (declared.length && sources.length) {
    const shown = new Set(reconcileSlots(declared, code, modeOf(dir, code), tables || null).map(slot => slot.id));
    const unused = declared.filter(slot => !shown.has(slot.id)).map(slot => slot.id);
    if (unused.length) {
      facts.push(
        `wing.game.json slots no code shows or plays: ${unused.slice(0, MAX_FACTS).join(', ')}${unused.length > MAX_FACTS ? ' …' : ''}.`
      );
    }
  }
  const missing = declared
    .filter(slot => typeof slot.file === 'string' && slot.file && !fs.existsSync(path.join(dir, slot.file)))
    .map(slot => `\`${slot.id}\` (${slot.file})`);
  if (missing.length)
    facts.push(`wing.game.json slots whose file is not in the folder: ${missing.slice(0, MAX_FACTS).join(', ')}.`);
  // Tuning no code reads.
  const tuning = readJson(path.join(dir, 'tuning.json'));
  const unreadTuning = rowsOf(tuning?.parameters)
    .map(parameter => parameter?.key)
    .filter(key => typeof key === 'string' && key && !namesOutsideDefinitions(sources, key));
  if (unreadTuning.length) {
    facts.push(
      `tuning.json parameters no module reads with wing.tune: ${unreadTuning.slice(0, MAX_FACTS).join(', ')}.`
    );
  }
  return facts;
}

/** Whether the game in `dir` has reached players: a store link or a platform's id given, or a version past 1.0.0. */
export function hasShipped(dir) {
  try {
    const release = readRelease(dir);
    const [major, minor, patch] = release.version.split('.').map(Number);
    return Boolean(
      release.storeUrl ||
        release.wechat.appId ||
        release.douyin.appId ||
        major > 1 ||
        (major === 1 && minor + patch > 0)
    );
  } catch {
    return false;
  }
}

/** Names of save migrations: `migrateV1`, `migrate_v2`, `migrateFromV3`, `upgradeV4`, `v1ToV2`. */
const MIGRATION =
  /(?<![\w$])(?:(?:migrate|upgrade|convert)_?(?:[vV]|[Ff]rom_?[vV]?|[Tt]o_?[vV]?)\d+[\w$]*|[vV]\d+_?[tT]o_?[vV]?\d+)(?![\w$])/g;

/** A comparison of a save's version with a number: `version < 3`, `save.contentVersion === 4`. */
const VERSION_STEP = /(?<![\w$])[\w$]*[vV]ersion\s*(?:<=?|===?|>=?)\s*(\d+)/g;

/** Names that say a field is kept from before: `legacyCoins`, `coinsDeprecated`, `coins_legacy`, `oldCoins`. */
const KEPT_FROM_BEFORE =
  /(?<![\w$])(?:(?:legacy|old|deprecated|obsolete)(?:[A-Z][\w$]*|_[\w$]+)|[a-z][\w$]*?(?:Legacy|Old|Deprecated|Obsolete)|[a-z][\w$]*?_(?:legacy|old|deprecated|obsolete))(?![\w$])/g;

/** The field a kept name stands beside: `coins` for `legacyCoins`. */
function replacementOf(name) {
  const base = name
    .replace(/^(?:legacy|old|deprecated|obsolete)_?/i, '')
    .replace(/_?(?:legacy|old|deprecated|obsolete)$/i, '');
  return base ? base[0].toLowerCase() + base.slice(1) : '';
}

/** A name a milestone, step or phase of the build gave: `m3`, `milestone2`, `step4`, `buildM2`, `setupStep3World`. */
const MILESTONE_NAME = /^(?:m\d+|milestone\d*|step\d+)(?:[A-Z_$]|$)|[a-z0-9](?:M\d+|Milestone\d*|Step\d+)(?:[A-Z_$]|$)/;
const MILESTONE_FILE = /(?:^|[-_.])(?:m\d+|milestone[-_]?\d*|step[-_]?\d+)(?=[-_.]|$)/i;
const MILESTONE_TITLE = /^\s*(?:M\d+|milestone\s*\d*|step\s*\d+)\b|(?<![\w$])M\d+(?![\w$])|里程碑/i;

/**
 * What a developer copying the game would trip over, each `{ kind, where, text }`: save migrations and ladders of
 * save versions in a game never released (`migration`); legacy, old or deprecated fields kept beside their
 * replacements, and `@deprecated` (`legacy`); files, test helpers and test titles named after milestones or steps
 * (`milestone`); exports of `src/` only tests use (`tests-only`); and TODO and FIXME in comments (`todo`).
 */
export function leftoverFindings(dir) {
  const sources = gameSources(dir);
  const src = sources.filter(source => source.file.startsWith('src/'));
  const tests = sources.filter(source => source.file.startsWith('tests/'));
  const found = [];
  const add = (kind, file, index, text, source) =>
    found.push({ kind, where: index === null ? file : `${file}:${lineAt(source, index)}`, text });

  if (!hasShipped(dir)) {
    for (const source of src) {
      const names = new Map();
      for (const match of source.code.matchAll(MIGRATION)) if (!names.has(match[0])) names.set(match[0], match.index);
      const steps = new Map();
      for (const match of source.code.matchAll(VERSION_STEP))
        if (!steps.has(match[1])) steps.set(match[1], match.index);
      if (names.size) {
        add(
          'migration',
          source.file,
          [...names.values()][0],
          `save migrations ${[...names.keys()].slice(0, 8).join(', ')} in a game never released: a first release has one save format`,
          source.code
        );
      } else if (steps.size >= 2) {
        add(
          'migration',
          source.file,
          [...steps.values()][0],
          `a ladder of save versions (${[...steps.keys()].map(step => `version ${step}`).join(', ')}) in a game never released`,
          source.code
        );
      }
    }
  }

  const srcCode = src.map(source => source.code).join('\n');
  const defines = (code, name) => new RegExp(`(?<![\\w$])${escapeRegExp(name)}\\s*\\??\\s*:(?!:)`).test(code);
  const seen = new Set();
  for (const source of src) {
    for (const match of source.code.matchAll(KEPT_FROM_BEFORE)) {
      const name = match[0];
      if (seen.has(name)) continue;
      const after = source.code.slice(match.index + name.length, match.index + name.length + 4);
      const field = source.code[match.index - 1] === '.' || /^\s*\??\s*:(?!:)/.test(after);
      const base = replacementOf(name);
      if (!field || base.length < 2) continue;
      // `old` names a value before a change as often as a field kept from before: it counts only as a field defined
      // beside its replacement in the same module, as two fields of one save or state.
      if (/^old|Old$|_old$/.test(name)) {
        if (base.length < 3 || !defines(source.code, name) || !defines(source.code, base)) continue;
      } else if (!new RegExp(`(?<![\\w$])${escapeRegExp(base)}(?![\\w$])`).test(srcCode)) continue;
      seen.add(name);
      add('legacy', source.file, match.index, `\`${name}\` kept beside \`${base}\``, source.code);
    }
    for (const match of source.text.matchAll(/@deprecated\b/g)) {
      add('legacy', source.file, match.index, '`@deprecated` code kept beside what replaced it', source.text);
    }
  }
  const tables = readJson(path.join(dir, 'tables.json'));
  for (const [id, table] of Object.entries(tables && typeof tables === 'object' ? tables : {})) {
    const columns = new Set(rowsOf(table).flatMap(row => (row && typeof row === 'object' ? Object.keys(row) : [])));
    for (const column of columns) {
      const base = column.match(KEPT_FROM_BEFORE) ? replacementOf(column) : '';
      if (base && base !== column && columns.has(base)) {
        add('legacy', `tables.json \`${id}\``, null, `column \`${column}\` kept beside \`${base}\``);
      }
    }
  }

  for (const source of sources) {
    const name = path.posix.basename(source.file).replace(/\.[^.]+$/, '');
    if (MILESTONE_FILE.test(name)) add('milestone', source.file, null, 'a file named after a step of the build');
  }
  for (const source of tests) {
    for (const match of source.code.matchAll(
      /(?:\bfunction\s*\*?\s+|\b(?:const|let|var)\s+)([A-Za-z_$][\w$]*)(\s*=\s*(?:async\s*)?(?:\(|function\b|[\w$]+\s*=>))?/g
    )) {
      const declaredFunction = match[0].includes('function ') || match[2];
      if (declaredFunction && MILESTONE_NAME.test(match[1])) {
        add(
          'milestone',
          source.file,
          match.index,
          `test helper \`${match[1]}\` named after a step of the build`,
          source.code
        );
      }
    }
    for (const match of source.plain.matchAll(
      /\b(?:test|it|describe)(?:\.\w+)?\(\s*(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g
    )) {
      if (MILESTONE_TITLE.test(match[2])) {
        add(
          'milestone',
          source.file,
          match.index,
          `test "${match[2].slice(0, 60)}" named after a step of the build`,
          source.plain
        );
      }
    }
  }

  // The game's own tools, as the scripts a template keeps under `tools/`, use its modules as the game does.
  const tooling = ['tools', 'checks', 'scripts'].flatMap(sub =>
    filesUnder(dir, sub)
      .filter(file => /\.(?:ts|mts|js|mjs|cjs)$/.test(file))
      .map(file => splitCode(fs.readFileSync(path.join(dir, file), 'utf8')))
  );
  for (const source of src) {
    const names = new Set();
    for (const match of source.code.matchAll(
      /\bexport\s+(?:declare\s+)?(?:async\s+)?(?:abstract\s+)?(?:function\s*\*?|class|const|let|var|enum)\s+([A-Za-z_$][\w$]*)/g
    )) {
      names.add(match[1]);
    }
    for (const match of source.code.matchAll(/\bexport\s*\{([^}]*)\}(?!\s*from)/g)) {
      for (const part of match[1].split(',')) {
        const local = part.trim().split(/\s+as\s+/)[0];
        if (/^[A-Za-z_$][\w$]*$/.test(local) && local !== 'default') names.add(local);
      }
    }
    // Modules that import this one whole, as `import * as m from './models.ts'`, read its exports as `m.lamp`.
    const stem = escapeRegExp(path.posix.basename(source.file).replace(/\.[^.]+$/, ''));
    const spaces = src
      .filter(other => other !== source)
      .flatMap(other =>
        [
          ...other.plain.matchAll(
            new RegExp(
              `import\\s*\\*\\s*as\\s+([A-Za-z_$][\\w$]*)\\s+from\\s*['"][^'"]*\\/${stem}(?:\\.[cm]?[jt]s)?['"]`,
              'g'
            )
          )
        ].map(match => ({ other, space: match[1] }))
      );
    for (const name of names) {
      const word = new RegExp(`(?<![\\w$.])${escapeRegExp(name)}(?![\\w$])`, 'g');
      if ([...src, ...tooling].some(other => other !== source && other.code.search(word) >= 0)) continue;
      if (
        spaces.some(({ other, space }) =>
          new RegExp(`(?<![\\w$.])${space}\\.${escapeRegExp(name)}(?![\\w$])`).test(other.code)
        )
      )
        continue;
      const own = [...source.code.matchAll(word)].length;
      const defined = [
        ...source.code.matchAll(
          new RegExp(
            `\\b(?:function\\s*\\*?|class|const|let|var|enum)\\s+${escapeRegExp(name)}(?![\\w$])|\\bexport\\s*\\{[^}]*(?<![\\w$.])${escapeRegExp(name)}(?![\\w$])[^}]*\\}`,
            'g'
          )
        )
      ].length;
      if (own > defined) continue;
      if (!tests.some(test => test.code.search(word) >= 0)) continue;
      const at = source.code.search(new RegExp(`\\bexport\\b[^\\n]*(?<![\\w$.])${escapeRegExp(name)}(?![\\w$])`));
      add('tests-only', source.file, Math.max(0, at), `export \`${name}\` that only tests use`, source.code);
    }
  }

  for (const source of sources) {
    source.text.split('\n').forEach((line, at) => {
      if (/(?:\/\/|\/\*|^\s*\*).*\b(?:TODO|FIXME)\b/.test(line)) {
        found.push({ kind: 'todo', where: `${source.file}:${at + 1}`, text: line.trim().slice(0, 100) });
      }
    });
  }
  return found;
}

/** The findings as lines, at most `most` of each kind. */
export function leftoverLines(findings, most = 8) {
  const kinds = [...new Set(findings.map(finding => finding.kind))];
  return kinds.flatMap(kind => {
    const own = findings.filter(finding => finding.kind === kind);
    return [
      ...own.slice(0, most).map(finding => `${finding.where}: ${finding.text}`),
      ...(own.length > most ? [`… and ${own.length - most} more of this kind`] : [])
    ];
  });
}

/** What the last milestone and the reviewer ask to take out: what a developer copying the game would trip over. */
export const LEFTOVERS_RULE =
  "Leave nothing a developer copying this game would trip over: no save migrations or ladders of save versions (`migrateV1`…, `version < 3`) in a game never released, no legacy, old or deprecated field beside its replacement, no file, test helper or test title named after a milestone or step (`m3`, `step2`, `milestone4`), no export only tests use, no TODO or FIXME, and no scratch file outside `.wing/scratch/`. Make design.md, tables.json, tuning.json, wing.game.json, release.json and each test's title say what the code does.";

/** What the readiness item of leftovers asks for. */
const LEFTOVERS_FIX =
  'Take out what the build left: one save format in a game never released, no legacy or deprecated field beside its replacement, names of what things do rather than of the milestone that made them, exports only for the game, and no TODO or FIXME.';

/** What the readiness item of originality asks for. */
const ORIGINALITY_FIX =
  "Rename each of these after the game's own world in the strings, tables, design.md, plan.json, release.json, wing.game.json and the names of files: take no title, character, place or signature word of another game. History, legend and the public domain are free to use.";

/** The readiness items that are advice: shown with the others, never counted in the score nor asked of a turn. */
export const ADVICE_ITEMS = [
  { id: 'originality', label: '原创性' },
  { id: 'leftovers', label: '开发遗留清理' }
];

/** A stamp of what the advice of the game in `dir` reads: each file's size and time. */
function adviceStamp(dir) {
  const hash = crypto.createHash('sha256');
  for (const name of [
    'tables.json',
    'release.json',
    'plan.json',
    'wing.game.json',
    'tuning.json',
    'design.md',
    'design.zh-CN.md'
  ]) {
    try {
      const stat = fs.statSync(path.join(dir, name));
      hash.update(`${name}:${stat.size}:${stat.mtimeMs}\n`);
    } catch {}
  }
  for (const sub of ['src', 'tests', 'assets', 'tools', 'checks', 'scripts']) {
    for (const name of filesUnder(dir, sub)) {
      try {
        const stat = fs.statSync(path.join(dir, name));
        hash.update(`${name}:${stat.size}:${stat.mtimeMs}\n`);
      } catch {}
    }
  }
  return hash.digest('hex');
}

const adviceCache = new Map();

/**
 * The readiness items that are advice, `{ id, label, ok, saw, fix }`: whether the game carries the names and words of
 * other games (`原创性`), and what of its development it left (`开发遗留清理`). Kept for each folder until a file they
 * read changes, as the hub reads every game's readiness.
 */
export function adviceItems(dir) {
  const stamp = adviceStamp(dir);
  const cached = adviceCache.get(dir);
  if (cached?.stamp === stamp) return cached.items;
  const hits = originalityHits(dir);
  const leftovers = leftoverFindings(dir);
  const counts = Object.entries(
    leftovers.reduce((all, finding) => ({ ...all, [finding.kind]: (all[finding.kind] ?? 0) + 1 }), {})
  ).map(([kind, count]) => `${count} ${kind}`);
  const items = [
    {
      id: 'originality',
      label: '原创性',
      ok: !hits.length,
      saw: hits.length
        ? originalityLines(hits).join(' | ').slice(0, 700)
        : 'no title, character or signature word of a well-known game found',
      fix: ORIGINALITY_FIX
    },
    {
      id: 'leftovers',
      label: '开发遗留清理',
      ok: !leftovers.length,
      saw: leftovers.length
        ? `${counts.join(', ')}: ${leftoverLines(leftovers, 2).join('; ')}`.slice(0, 700)
        : 'no migrations, legacy fields, milestone names, test-only exports or TODOs found',
      fix: LEFTOVERS_FIX
    }
  ];
  adviceCache.set(dir, { stamp, items });
  if (adviceCache.size > 200) adviceCache.delete(adviceCache.keys().next().value);
  return items;
}

/**
 * What Wing found before the reviewer reads: the static facts, the leftovers and the names of other games, as lines
 * for its prompt, and how many there are.
 */
export function qualityFacts(dir) {
  const facts = consistencyFacts(dir);
  const leftovers = leftoverFindings(dir);
  const hits = originalityHits(dir);
  return {
    count: facts.length + leftovers.length + hits.length,
    lines: [
      ...facts,
      ...leftoverLines(leftovers).map(line => `Leftover: ${line}`),
      ...originalityLines(hits).map(line => `Another game's words: ${line}`)
    ]
  };
}

/** What the consistency reviewer is asked: what to read against the code, what Wing found, and the answer's form. */
export function consistencyPrompt({ facts = [] } = {}) {
  return [
    'You are the technical editor of a game studio. This build is finished, and other developers will read it and copy it: every document, table, test and string must say what the code does. You did not build it. Read what you need of this folder against the code under src/, and change nothing.',
    '',
    'Check each of these against the code and against each other:',
    '- design.md: every number, count, size, speed, rule, screen, picture and sound it states. A windmill said to have four blades whose collider has two, a demo speed of "8–12×" where the code runs 24×, a bitmap font said to draw words it does not draw: each is a fix.',
    '- plan.json: its systems and the counts of its scale, against tables.json and the code. Its milestones are the record of what was built, and stay as they are.',
    '- tables.json: every table, column and string row is read by the code; one that is not is dead weight, or a feature the design promises and the code lacks.',
    '- tuning.json: each parameter is read with wing.tune, and no number it holds is written again by hand in the code.',
    '- wing.game.json and its slots: each slot is shown or played by the code and has its file; each file of assets/ has a slot.',
    '- release.json: the store page claims only what the game has.',
    "- tests/: each test's title says what its assertions check, no more and no less.",
    '- The strings the player reads say what the game does.',
    `- ${LEFTOVERS_RULE}`,
    '- No title, character, place or signature word of another game, as Balatro\'s "mult".',
    '',
    facts.length
      ? [
          'Wing found these before you; confirm each against the files and list those that hold:',
          ...facts.map(fact => `- ${fact}`)
        ].join('\n')
      : 'Wing found nothing by itself; read the files.',
    '',
    'Answer with a numbered list of concrete fixes and nothing else, the most important first, at most 20. Each fix is one line: `N. <path>:<line> — what is wrong — what to change`, as `1. design.md:42 — says the windmill has four blades; src/world/windmill.ts:18 builds two colliders — say two blades, or give it four`. Where the code is right, the document, table or test changes; where the design is right, the code does. If nothing needs fixing, answer NONE.'
  ].join('\n');
}

/** A file named in a reviewer's fix: a path with an extension, and a line after it. */
const FILE_REF =
  /`?((?:\.\/)?(?:[\w@.-]+\/)*[\w@-][\w@.-]*\.(?:md|json|ts|mts|tsx|js|mjs|png|jpe?g|webp|svg|wav|mp3|ogg|m4a|atlas|glb|gltf))(?::(\d+))?`?/;

/** The reviewer's answer, read: `{ fixes: [{ file, line, text }] }`, empty for NONE, null when it gave neither. */
export function readConsistency(text) {
  const source = String(text ?? '');
  const fixes = [];
  for (const line of source.split(/\r?\n/)) {
    const item = /^\s*(?:\d+[.)]|[-*•])\s+(.*\S)\s*$/
      .exec(line)?.[1]
      ?.replace(/^\*\*|\*\*$/g, '')
      .trim();
    const named = item ? FILE_REF.exec(item) : null;
    if (!named) continue;
    fixes.push({
      file: named[1].replace(/^\.\//, ''),
      ...(named[2] ? { line: Number(named[2]) } : {}),
      text: item.slice(0, 500)
    });
    if (fixes.length >= MAX_FIXES) break;
  }
  if (fixes.length) return { fixes };
  return /(?:^|\n)\s*\**NONE\b/.test(source) ? { fixes: [] } : null;
}

/** What the builder is asked to fix after the review. */
export function consistencyFixPrompt(fixes) {
  return [
    'An editor who did not build the game read its documents, data and tests against its code and listed these fixes. Make each one in the files, the way the game is built: where the code is right, change the document, table or test; where the design is right, change the code. A fix you find already made, or wrong, you leave.',
    ...fixes.map((fix, at) => `${at + 1}. ${fix.text.replace(/^\d+[.)]\s*/, '')}`),
    'Keep the game working and its tests passing, and keep design.md, the systems and the scale of plan.json, and tables.json in step; the milestones of plan.json record what was built, and stay as they are. Reply with one line in Chinese saying what you changed.'
  ].join('\n');
}

/** What lies in a game's folder while it is built and is no part of the game. */
const NOT_THE_GAME = new Set(['.wing', 'node_modules', 'types', 'AGENTS.md', 'CLAUDE.md']);

/**
 * A fingerprint of the game's files outside Wing's records: their names and what they hold. Wing writes the slots anew
 * after every turn: told by their times, a turn that changed nothing had changed the game.
 */
function gameFingerprint(dir) {
  const hash = crypto.createHash('sha256');
  const visit = sub => {
    let entries = [];
    try {
      entries = fs.readdirSync(path.join(dir, sub), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const name = path.join(sub, entry.name);
      if (!sub && NOT_THE_GAME.has(entry.name)) continue;
      if (entry.isDirectory()) visit(name);
      else {
        try {
          hash.update(`${name}\0`).update(fs.readFileSync(path.join(dir, name)));
        } catch {}
      }
    }
  };
  visit('');
  return hash.digest('hex');
}

/** A copy of the game in `dir` outside Wing's records: `putBack()` has the folder hold it again, `drop()` ends it. */
export function keepGame(dir) {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-kept-game-'));
  const copied = { recursive: true, verbatimSymlinks: true };
  // Windows may hold a file a moment after the program that wrote it has ended.
  const gone = { recursive: true, force: true, maxRetries: 5, retryDelay: 200 };
  const parts = () => fs.readdirSync(dir).filter(name => !NOT_THE_GAME.has(name));
  const kept = parts();
  for (const name of kept) fs.cpSync(path.join(dir, name), path.join(copy, name), copied);
  return {
    putBack() {
      for (const name of parts()) fs.rmSync(path.join(dir, name), gone);
      for (const name of kept) fs.cpSync(path.join(copy, name), path.join(dir, name), copied);
    },
    drop: () => fs.rmSync(copy, gone)
  };
}

/** The first line of an agent's answer, as the creator reads it. */
function firstLine(text) {
  return (
    String(text ?? '')
      .split('\n')
      .map(line => line.replace(/^#+\s*|\*\*|__|`/g, '').trim())
      .find(Boolean) || ''
  ).slice(0, 300);
}

/**
 * One consistency review of the game in `dir` and one fix: `review(prompt, options)` is the reviewer that did not build
 * the game (a fresh session that only reads), `fix(prompt)` a turn of the builder (`refused` when Wing put back what it
 * changed of the plan), `unreadable()` why the game cannot be read any more, and `after()` what Wing checks once the
 * builder changed the game. A fix that broke off halfway, or broke a file of the game, is taken back: the game had been
 * tested without it.
 * Resolves with `{ facts, found, fixed, said, left }`: the count of what Wing found before, the reviewer's fixes,
 * whether the builder changed the game, its line and what Wing finds after; `failed` when the builder gave no answer,
 * `takenBack` with a fix that broke off, `unread` when the reviewer gave no list; null when the reviewer could not run.
 */
export async function consistencyRound({
  dir,
  review,
  fix,
  report = () => {},
  after = async () => {},
  unreadable = () => ''
}) {
  const before = qualityFacts(dir);
  report('review', '📐 正在请一位没有参与制作的评审对照代码，核对设计文档、计划、数据表、测试与商店页…');
  const asked = await review(consistencyPrompt({ facts: before.lines }), {
    images: [],
    label: '📐 正在由独立评审对照代码核对设计文档、计划、数据表、测试与商店页…'
  });
  throwIfStopped();
  if (!asked?.ok) return null;
  const read = readConsistency(asked.text);
  if (!read) return { facts: before.count, found: [], unread: true, left: before.count };
  if (!read.fixes.length) return { facts: before.count, found: [], left: before.count };
  report('review', `🛠️ 一致性评审列出 ${read.fixes.length} 处要改的地方，正在请 AI 逐条修正…`);
  const start = gameFingerprint(dir);
  const kept = keepGame(dir);
  try {
    const answer = await fix(consistencyFixPrompt(read.fixes));
    const fixed = gameFingerprint(dir) !== start;
    if (fixed && (!answer?.ok || unreadable())) {
      kept.putBack();
      return { facts: before.count, found: read.fixes, fixed: false, takenBack: true, left: before.count };
    }
    if (fixed) await after();
    return {
      facts: before.count,
      found: read.fixes,
      fixed,
      ...(answer?.ok ? {} : { failed: true }),
      said: answer?.ok && !answer.refused && !/^\s*DONE\b/i.test(answer.text) ? firstLine(answer.text) : '',
      left: fixed ? qualityFacts(dir).count : before.count
    };
  } finally {
    kept.drop();
  }
}

/** Where a fix lies, as the creator reads it: its folder for code, tests and assets, else its file. */
function fixGroup(file) {
  const top = file.split('/')[0];
  return ['src', 'tests', 'assets'].includes(top) && file.includes('/') ? `${top}/` : file;
}

/** The creator's line: what the consistency review found and what the builder fixed. Empty when none ran. */
export function consistencyLine(result) {
  if (!result) return '';
  const tail = result.left ? `；Wing 的静态检查还有 ${result.left} 处提示` : '';
  if (result.unread) return `- **一致性检查**：评审没有给出可读的修改清单${tail}`;
  if (!result.found.length) {
    return `- **一致性检查**：独立评审对照代码核对了设计文档、计划、数据表、测试和商店页，没有要改的地方${tail}`;
  }
  const groups = new Map();
  for (const fix of result.found) groups.set(fixGroup(fix.file), (groups.get(fixGroup(fix.file)) ?? 0) + 1);
  const where = [...groups.entries()].map(([group, count]) => `${group} ${count}`).join(' · ');
  const said = result.said ? `：${result.said}` : '';
  const done = result.takenBack
    ? 'AI 没有改成，已放回修改前的样子'
    : result.fixed
      ? `AI 已按清单修改${said}`
      : result.failed
        ? 'AI 没有改成，游戏还是修改前的样子'
        : `AI 看过后没有改动文件${said}`;
  return `- **一致性检查**：独立评审对照代码发现 ${result.found.length} 处不一致（${where}），${done}${tail}`;
}
