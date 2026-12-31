#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// The engine's command for a coding agent: ask the guide, read a card or an area, and explain an error code.
//
//   node tools/egret.mjs guide <words | API name | ERROR_CODE | hint-id> [--project <game-directory>] [--budget <tokens>]
//   node tools/egret.mjs card <id>
//   node tools/egret.mjs list [<area> | all]
//   node tools/egret.mjs explain <ERROR_CODE>
//   node tools/egret.mjs notes [<game folder>] [--check]
//   node tools/egret.mjs check [<game folder>] [--strict] [--rewritten-urls] [--json]
//   node tools/egret.mjs verify [<page>] [--playwright <index.mjs>] [--out <new folder>] [--play <script>] [--screens[=<names>] [--prepare <script>]]
//   node tools/egret.mjs new <folder> [--target web|mobile|wechat|steam] [--genre <kind>] [--title <name>]
//   node tools/egret.mjs api [@egret/engine[/entry]] <Name[.member]> [--project <game>] [--version <version>] [--json]
//   node tools/egret.mjs dev [<folder>] [--playwright <index.mjs>]   stdin/stdout JSONL
//   node tools/egret.mjs serve [--port <n>]
//   node tools/egret.mjs build
//   node tools/egret.mjs export <web|wechat|douyin|android|ios|harmonyos> [<folder>] --out <new path> [...]
//   node tools/egret.mjs doctor [--preinstall] [--strict]
//
// Every command takes --json and then prints one result object (tools/egret-result.mjs) instead of its text, each fact
// in it once; --detail adds `details`, such as the whole report of a verify run. The exit codes are 0 done, 1 failed,
// 2 usage and 3 not available. A checkout dev session follows the initial result with one JSON line per request.
//
// The same file runs in this repository and in a game's engine copy, where tools/vendor-game.mjs puts it under
// vendor/egret/tools/ with the guide beside it and vendor/egret.mjs to start it, so an agent working in the game's
// folder runs `node vendor/egret.mjs guide <question>`. It reads only the folder it is in: no network, no model, and
// the same guide answers in both places. api, dev, serve, build, export and doctor need a checkout. In an engine copy
// they answer "not available". The repository's package.json names
// this file as the `egret` bin, so a checkout linked or installed with npm or pnpm runs it as `egret`.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ownerRelativePath, samePhysicalPath } from './lib/file-identity.mjs';
import { GUIDE, ROOT, loadCards, render, run as runGuide, search } from './egret-guide.mjs';
import { checkReport } from './egret-check.mjs';
import { STARTER_ENTRIES, TARGETS, writeStarter } from './egret-new.mjs';
import { notesReport } from './egret-notes.mjs';
import {
  CODES,
  DETAIL_FLAG,
  EXIT,
  commandResult,
  compactResult,
  diagnostic,
  failureReason,
  printed,
  textResult
} from './egret-result.mjs';
import { SCREENS } from './verify-screens.mjs';
import { parseStartupTimeout, reportSummary } from './verify-game.mjs';

/** The engine copy of a game holds this file at vendor/egret/tools/egret.mjs, and the runtime at vendor/runtime. */
const VENDORED = fs.existsSync(path.join(ROOT, 'error-codes.json'));
/** How messages name this command where it runs. */
export const COMMAND = VENDORED ? 'node vendor/egret.mjs' : 'node tools/egret.mjs';
const CODE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;
/** The commands that hand their work to scripts of an engine checkout (tools/egret-commands.mjs). */
const CHECKOUT_COMMANDS = ['serve', 'build', 'export', 'doctor', 'dev', 'api'];

function usage() {
  return [
    'Usage:',
    `  ${COMMAND} guide <words | API name | ERROR_CODE | hint-id> [--budget <tokens>]   the cards that answer`,
    `  ${COMMAND} card <id>                                                           one card`,
    `  ${COMMAND} list [<area> | all]                                                 the areas, or an area's cards`,
    `  ${COMMAND} explain <ERROR_CODE>                                                an error in English and Chinese`,
    `  ${COMMAND} notes [<game folder>] [--check]                                     the game's engine notes the engine has fixed`,
    `  ${COMMAND} check [<game folder>] [--strict] [--rewritten-urls] [--json]        the game's files read for common mistakes`,
    '    --rewritten-urls skips only native module URL warnings for servers that rewrite module paths.',
    `  ${COMMAND} verify [<page>] [--playwright <index.mjs>] [--out <dir>] [--play <script>] [--startup-timeout <ms>]   the game run in a headless browser`,
    `  ${COMMAND} verify [<page>] --screens[=<name>,...] [--prepare <script>] [--play <script>] [--playwright <index.mjs>] [--out <dir>]   the game on phones, tablets and a desktop`,
    `  ${COMMAND} new <folder> [--target web|mobile|wechat|steam] [--genre <kind>] [--title <name>]   a game to start from`,
    ...(VENDORED
      ? [
          '  serve, build, export and doctor run from an engine checkout: node tools/egret.mjs help there.',
          '  api and dev also need the checkout. dev requires a local Playwright installation.'
        ]
      : [
          `  ${COMMAND} api [<module>] <Name[.member]> [--project <game>] [--version <version>] [--json]              built or installed signatures`,
          `  ${COMMAND} serve [--port <n>]                                                  this checkout's examples on 127.0.0.1 (tools/serve-example.mjs)`,
          `  ${COMMAND} build                                                               this checkout's engine packages (tools/build.mjs)`,
          `  ${COMMAND} export <web|wechat|douyin|android|ios|harmonyos> [<folder>] --out <new path> [--esbuild <module>]   a game for a platform, by the exporter its folder has`,
          `  ${COMMAND} doctor [--preinstall] [--strict]                                    this checkout's toolchain and installation (tools/doctor.mjs)`,
          `  ${COMMAND} dev [<folder>] [--playwright <index.mjs>]                            local game session over stdio JSONL`
        ]),
    '',
    'Every command takes --json and then prints one result object: command, ok, exitCode, outputs and diagnostics.',
    ...(VENDORED ? [] : ['A dev session always uses JSONL and follows its initial result with one reply per request.']),
    `With ${DETAIL_FLAG} as well it adds details, such as the whole report of a verify run.`,
    'Exit codes: 0 done, 1 failed, 2 usage error, 3 not available here.',
    ''
  ].join('\n');
}

/** The built runtime of this repository, which holds the sentences, and the code reference it writes them into. */
const RUNTIME_HELP = path.join(ROOT, 'packages', 'runtime', 'dist', 'errorHelp.js');
const REFERENCES = {
  en: path.join(ROOT, 'knowledge-base', 'en', 'docs', 'error-codes.md'),
  zh: path.join(ROOT, 'knowledge-base', 'Cns', 'docs', 'error-codes.md')
};

/**
 * The rows of an error code reference that tools/error-codes.mjs writes from the sources and the runtime's sentences:
 * each code with its sentence, empty where the runtime has none.
 */
export function errorCodeRows(text) {
  const rows = new Map();
  for (const match of String(text).matchAll(/^\| `([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)` \| (.*) \|\r?$/gm))
    rows.set(match[1], match[2] === '—' ? '' : match[2]);
  return rows;
}

/**
 * The engine's error codes: the list the engine copy carries, or the one the sources give in this repository. Where the
 * runtime is not built, as in the engine knowledge a packaged Egret Wing carries, the reference lists them.
 */
async function errorCodes() {
  if (VENDORED) return JSON.parse(fs.readFileSync(path.join(ROOT, 'error-codes.json'), 'utf8')).codes;
  if (!fs.existsSync(RUNTIME_HELP) && fs.existsSync(REFERENCES.en))
    return [...errorCodeRows(fs.readFileSync(REFERENCES.en, 'utf8')).keys()].sort();
  const { collectErrorCodes } = await import('./error-codes.mjs');
  return collectErrorCodes();
}

/**
 * The runtime's own sentences: from the built runtime here, or from the runtime in the engine copy. Where the runtime
 * is not built, the two references hold its sentences for every code they list.
 */
async function describer() {
  const file = VENDORED ? path.join(ROOT, '..', 'runtime', 'dist', 'errorHelp.js') : RUNTIME_HELP;
  if (fs.existsSync(file)) return (await import(pathToFileURL(file).href)).describeErrorCode;
  if (VENDORED || !fs.existsSync(REFERENCES.en) || !fs.existsSync(REFERENCES.zh)) return undefined;
  const rows = {
    en: errorCodeRows(fs.readFileSync(REFERENCES.en, 'utf8')),
    zh: errorCodeRows(fs.readFileSync(REFERENCES.zh, 'utf8'))
  };
  return (code, language) => rows[language === 'zh' ? 'zh' : 'en'].get(code) ?? '';
}

/**
 * An error code's sentence in both languages, then the cards whose triggers name it, or the cards nearest to it.
 * `options.card` says how to read a card by its id where this command's `card` is not the way, as in Wing's MCP server.
 */
export async function explain(code, cards = loadCards(), options = {}) {
  const readCard = options.card ?? (id => `${COMMAND} card ${id}`);
  if (typeof code !== 'string' || !CODE.test(code))
    return { code: 2, text: `An error code is written in capitals with underscores, such as ASSET_LEASE_RELEASED.\n` };
  const codes = await errorCodes(),
    known = codes.includes(code),
    describe = await describer();
  const lines = [`=== ${code}`];
  if (!known) lines.push(`${code} is not one of this engine's error codes; the nearest cards follow.`);
  else if (!describe) lines.push('The runtime that holds the sentences is not built here: run node tools/build.mjs.');
  else lines.push('', describe(code, 'en'), '', describe(code, 'zh'));
  const exact = cards.filter(card => card.triggers.map(String).includes(code));
  lines.push('');
  if (exact.length) {
    lines.push(`Cards for ${code}:`, '');
    for (const card of exact) lines.push(render(card));
  } else {
    const found = search(cards, code.toLowerCase().replace(/_/g, ' ')).slice(0, 3);
    lines.push(
      found.length
        ? `No card names ${code}. Nearest: ${found.map(result => result.card.id).join(', ')} (${readCard('<id>')}).`
        : `No card names ${code}. ${readCard('read-engine-errors')} says how to read any engine error.`,
      ''
    );
  }
  return { code: known ? 0 : 1, text: lines.join('\n') };
}

/** Playwright's index.mjs as Node finds it from the game's folder, or undefined. */
function findPlaywright(cwd) {
  try {
    return path.join(
      path.dirname(createRequire(path.join(cwd, 'package.json')).resolve('playwright/package.json')),
      'index.mjs'
    );
  } catch {
    return undefined;
  }
}

/**
 * What `verify` runs: tools/verify-game.mjs (beside this file, in the engine copy too) with Playwright's index.mjs, the
 * page (index.html of the folder it runs in unless named), a new output folder (one under the system's temporary folder
 * unless named) and the play script, if any. Playwright is the one named, or the one the game's folder can import.
 * With `--screens`, tools/verify-screens.mjs instead, on every screen it knows or on those named after `=`.
 * An optional local `--prepare` module navigates each fresh page to its starting scene; an optional
 * `--play` module then drives the route and checks intermediate screen states.
 */
export function verifyArgs(args, cwd = process.cwd(), find = findPlaywright) {
  const named = {},
    pages = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--screens' || arg.startsWith('--screens=')) {
      const list = arg === '--screens' ? Object.keys(SCREENS) : arg.slice(10).split(',').filter(Boolean);
      const unknown = list.filter(name => !Object.hasOwn(SCREENS, name));
      if (list.length === 0 || unknown.length)
        return {
          error: `The screens are ${Object.keys(SCREENS).join(', ')}${unknown.length ? `, not ${unknown.join(', ')}` : ''}.`
        };
      if (new Set(list).size !== list.length) return { error: 'Each screen must be named only once.' };
      named.screens = list;
    } else if (arg === '--startup-timeout') {
      try {
        named.startupTimeout = parseStartupTimeout(args[++i]);
      } catch (error) {
        return { error: error.message };
      }
    } else if (['--playwright', '--out', '--play', '--prepare'].includes(arg)) {
      if (args[i + 1] === undefined || args[i + 1].startsWith('--')) return { error: `${arg} takes a path.` };
      named[arg.slice(2)] = args[++i];
    } else if (arg.startsWith('--')) return { error: `Unknown option ${arg}.` };
    else pages.push(arg);
  }
  if (pages.length > 1) return { error: 'Name one page.' };
  const page = path.resolve(cwd, pages[0] ?? 'index.html');
  if (!fs.existsSync(page)) return { error: `There is no page at ${page}.` };
  const playwright = named.playwright ? path.resolve(cwd, named.playwright) : find(cwd);
  if (playwright === undefined)
    return {
      error:
        'Playwright is not installed where the game is: run npm install playwright there (or name one with --playwright <its index.mjs>), and npx playwright install chromium once.'
    };
  if (!fs.existsSync(playwright)) return { error: `There is no Playwright at ${playwright}.` };
  if (named.prepare && !named.screens) return { error: '--prepare requires --screens.' };
  if (named.startupTimeout !== undefined && named.screens)
    return { error: '--startup-timeout applies to ordinary verify, not --screens.' };
  const out = path.resolve(
    cwd,
    named.out ?? path.join(os.tmpdir(), `egret-${named.screens ? 'screens' : 'verify'}-${Date.now()}`)
  );
  if (fs.existsSync(out)) return { error: `The output folder must not exist yet: ${out}` };
  const play = named.play && path.resolve(cwd, named.play);
  if (play !== undefined && !fs.existsSync(play)) return { error: `There is no script at ${play}.` };
  const here = path.dirname(fileURLToPath(import.meta.url));
  if (named.screens) {
    const tool = path.join(here, 'verify-screens.mjs');
    const prepare = named.prepare && path.resolve(cwd, named.prepare);
    if (prepare !== undefined && !fs.statSync(prepare, { throwIfNoEntry: false })?.isFile())
      return { error: `There is no preparation script at ${prepare}.` };
    return {
      tool,
      args: [
        tool,
        playwright,
        page,
        out,
        named.screens.join(','),
        ...(prepare ? ['--prepare', prepare] : []),
        ...(play ? ['--play', play] : [])
      ],
      out,
      screens: named.screens
    };
  }
  const tool = path.join(here, 'verify-game.mjs');
  return {
    tool,
    args: [
      tool,
      playwright,
      page,
      out,
      ...(play ? [play] : []),
      ...(named.startupTimeout === undefined ? [] : ['--startup-timeout', String(named.startupTimeout)])
    ],
    out
  };
}

/**
 * The physical spelling of a path that may not exist yet: the nearest existing ancestor as the disk names it (case on a
 * case-insensitive disk, links resolved), then the parts below it as written.
 */
function physicalSpelling(target) {
  let existing = path.resolve(target);
  const rest = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(existing), ...rest);
    } catch (error) {
      const parent = path.dirname(existing);
      if (parent === existing || (error.code !== 'ENOENT' && error.code !== 'ENOTDIR')) throw error;
      rest.unshift(path.basename(existing));
      existing = parent;
    }
  }
}

/** Whether `folder` is `source` or below it, by physical identity and not by how the two paths are spelled. */
function insideCopy(source, folder) {
  const root = physicalSpelling(source);
  const target = physicalSpelling(folder);
  if (samePhysicalPath(root, target)) return true;
  try {
    ownerRelativePath(root, target);
    return true;
  } catch (error) {
    // A name the portable rules refuse (a trailing dot, a reserved device name) is below the copy all the same.
    return error instanceof TypeError;
  }
}

/**
 * A new game in `folder`: the starter of tools/egret-new.mjs, and an engine copy. From this repository the copy is made
 * by tools/vendor-game.mjs; from a game's engine copy, that copy is copied at its own pin: the files its record
 * (vendor/egret-copy.json) lists and the record, so the new game starts with none of the first game's own files. A copy
 * made before the record gives the paths an earlier vendor-game.mjs could have written, and the result says so.
 */
export async function newGame(args, cwd = process.cwd()) {
  const named = {},
    folders = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--target' || args[i] === '--title' || args[i] === '--genre') {
      if (args[i + 1] === undefined) return { code: 2, text: `${args[i]} takes a value.\n` };
      named[args[i].slice(2)] = args[++i];
    } else if (args[i].startsWith('--')) return { code: 2, text: `Unknown option ${args[i]}.\n` + usage() };
    else folders.push(args[i]);
  }
  if (folders.length !== 1) return { code: 2, text: 'Name the folder of the new game.\n' + usage() };
  const folder = path.resolve(cwd, folders[0]);
  const target = named.target ?? 'web';
  if (!TARGETS[target]) return { code: 2, text: `The target is one of ${Object.keys(TARGETS).join(', ')}.\n` };
  // A kind of game names a recipe of the guide: genre-<kind>.
  let recipe;
  if (named.genre !== undefined) {
    const kinds = loadCards().filter(card => card.id.startsWith('genre-'));
    const found = kinds.find(card => card.id === 'genre-' + named.genre || card.id === named.genre);
    if (!found)
      return { code: 2, text: `The kind of game is one of ${kinds.map(card => card.id.slice(6)).join(', ')}.\n` };
    recipe = { id: found.id, title: found.title };
  }
  const source = path.dirname(ROOT);
  if (VENDORED) {
    const map = JSON.parse(fs.readFileSync(path.join(source, 'importmap.json'), 'utf8')).imports;
    const missing = STARTER_ENTRIES.filter(entry => !(entry in map));
    if (missing.length)
      return {
        code: 1,
        text: `This engine copy has no ${missing.join(', ')}: make the game from an engine checkout.\n`
      };
    // Inside the copy is the copy itself or a path below it; a folder beside it whose name merely begins as the copy's
    // (vendor-tools/, vendored/) is outside.
    if (insideCopy(source, folder)) return { code: 2, text: 'The new game goes outside this engine copy.\n' };
  }
  // The files of this engine copy that the new game takes. This file goes into every engine copy, which carries a fixed
  // list of tools, so the rules of tools/lib/owned-files.mjs that this needs are written out here.
  let copy;
  if (VENDORED) {
    const RECORD = 'egret-copy.json';
    const below = [];
    for (const entry of fs.readdirSync(source, { recursive: true, withFileTypes: true }))
      if (entry.isFile())
        below.push(path.relative(source, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
    let text;
    try {
      text = fs.readFileSync(path.join(source, RECORD), 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT')
        return { code: 1, text: `${path.join(source, RECORD)} cannot be read (${error.code}). Nothing was written.\n` };
    }
    if (text !== undefined) {
      // A path below the folder: forward slashes, no empty, . or .. part, no drive and no leading slash.
      const portable = file =>
        !/[\\:\x00-\x1f\x7f]/.test(file) &&
        !file.startsWith('/') &&
        file.split('/').every(part => part !== '' && part !== '.' && part !== '..');
      let record;
      try {
        record = JSON.parse(text);
      } catch {
        record = undefined;
      }
      const listed = record?.files;
      if (
        record?.schema !== 'egret.owned-files/1' ||
        record.tool !== 'tools/vendor-game.mjs' ||
        !['writing', 'complete'].includes(record.state) ||
        listed === null ||
        typeof listed !== 'object' ||
        Array.isArray(listed) ||
        !Object.keys(listed).every(portable)
      )
        return {
          code: 1,
          text:
            `${path.join(source, RECORD)} is not a record of this engine copy that can be read. Nothing was written. ` +
            'Restore it from version control, or copy the engine into the new game from an engine checkout.\n'
        };
      if (record.state !== 'complete')
        return {
          code: 1,
          text:
            `A refresh of this engine copy stopped half way (${path.join(source, RECORD)} says "writing"). Nothing was ` +
            'written. Run tools/vendor-game.mjs for this game again, then make the new game.\n'
        };
      const held = new Set(below);
      copy = { files: [...Object.keys(listed).filter(file => held.has(file)), RECORD] };
    } else {
      // No record: the paths an earlier vendor-game.mjs could have written (its fixed names, egret.mjs and egret/, the
      // scripts of the five packages, and the folders of the third-party packages its SOURCE.md names).
      let about = '';
      try {
        about = fs.readFileSync(path.join(source, 'SOURCE.md'), 'utf8');
      } catch {
        /* no SOURCE.md: no third-party folders */
      }
      const third = [
        ...(about.split('\n').find(line => line.startsWith('- Third-party packages')) ?? '').matchAll(
          /`((?:@[a-z0-9][\w.~-]*\/)?[a-z0-9][\w.~-]*)`/gi
        )
      ].map(([, name]) => name.replace('/', '__') + '/');
      const fixed = [
        ...['importmap.json', 'importmap.js', 'node-register.mjs', 'node-resolve.mjs'],
        ...['SOURCE.md', 'LICENSE', 'NOTICE', 'egret.mjs']
      ];
      const wrote = file =>
        fixed.includes(file) ||
        file.startsWith('egret/') ||
        /^(?:contracts|runtime|engine|spine|project)\/dist\/.+\.m?js$/.test(file) ||
        third.some(folder => file.startsWith(folder));
      const left = below.filter(file => !wrote(file)).sort();
      copy = {
        files: below.filter(wrote),
        note:
          `The engine copy has no record of its files (vendor/${RECORD}), so the new game took the files an earlier ` +
          'tools/vendor-game.mjs could have written' +
          (left.length
            ? `, and left out ${left.length} of this game's own: ${left.slice(0, 20).join(', ')}` +
              (left.length > 20 ? ` and ${left.length - 20} more` : '')
            : '') +
          '.\n'
      };
    }
  }
  let files;
  try {
    files = writeStarter(folder, { title: named.title ?? path.basename(folder), target, recipe });
  } catch (error) {
    return { code: 2, text: error.message + '\n' };
  }
  if (VENDORED)
    for (const file of copy.files) {
      const to = path.join(folder, 'vendor', ...file.split('/'));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(path.join(source, ...file.split('/')), to);
    }
  else {
    const { vendorGame } = await import('./vendor-game.mjs');
    const entries = [...STARTER_ENTRIES];
    if (recipe?.id === 'genre-rhythm' && (target === 'web' || target === 'mobile'))
      entries.push('@egret/engine/web/audio');
    vendorGame(folder, entries);
  }
  return {
    code: 0,
    folder,
    text:
      `A game for ${TARGETS[target].name} in ${folder}: ${files.length} files and the engine copy.\n` +
      (copy?.note ?? '') +
      `Next: cd ${path.relative(cwd, folder) || '.'} && npm test && node vendor/egret.mjs check, then serve the folder and open index.html. AGENTS.md says the rest.\n`
  };
}

/**
 * The result object of `check --json` from the report `checkReport` gives with `json`: a diagnostic for each finding,
 * with its file, line and card, and the counts. Each finding is given once, and the counts are not said again in a
 * summary sentence.
 */
export function checkResult({ code, text }) {
  if (code === EXIT.USAGE) return textResult('check', { code, text });
  const report = JSON.parse(text);
  const errors = report.findings.filter(item => item.severity === 'error').length;
  return commandResult('check', {
    exitCode: code,
    coverage: report.coverage,
    details: { sources: report.sources },
    diagnostics: report.findings.map(item =>
      diagnostic(item.severity, item.rule, item.message, { file: item.file, line: item.line, card: item.card })
    ),
    counts: {
      errors,
      warnings: report.findings.length - errors,
      files: report.files,
      engineImports: report.engineImports
    }
  });
}

/**
 * The result object of `verify --json` from a browser run: the pass as `ok`, a diagnostic for each failed check (each
 * failed screen with --screens) with its first reason, the report and the pictures as outputs, and the counts, among
 * them how often the engine warned. The report itself is `details` with --detail. A run that wrote no report keeps the
 * end of what it wrote to stderr, which nothing else holds.
 */
export function verifyResult({ code, out, tool, report, stderr = '' }) {
  if (report === undefined) {
    const why = failureReason(stderr);
    return commandResult('verify', {
      exitCode: code === EXIT.OK ? EXIT.FAILED : code,
      outputs: fs.existsSync(out)
        ? [{ kind: 'folder', path: out, description: 'what the run wrote before it ended' }]
        : [],
      diagnostics: [
        diagnostic(
          'error',
          CODES.DELEGATE_FAILED,
          `${path.basename(tool)} exited with ${code} before it wrote report.json.${why ? ' ' + why : ''}`
        )
      ],
      details: { stderr }
    });
  }
  const summary = reportSummary(report);
  return commandResult('verify', {
    exitCode: code,
    outputs: [
      {
        kind: 'file',
        path: path.join(out, 'report.json'),
        description: 'the whole report: every check, what decided it and engineWarnings'
      },
      ...summary.pictures.map(picture => ({ kind: 'file', path: picture.path, description: 'picture' }))
    ],
    diagnostics: summary.failed.map(item =>
      diagnostic('error', CODES.VERIFY_CHECK, `${item.name}: ${item.reason}`, { [summary.kind]: item.name })
    ),
    counts: {
      [summary.kind === 'screen' ? 'screens' : 'checks']: summary.total,
      failed: summary.failed.length,
      engineWarnings: summary.engineWarnings
    },
    details: { report, ...(stderr ? { stderr } : {}) }
  });
}

/**
 * Runs the command line and returns what to print and the exit code, so tests need no child process. With --json
 * anywhere on it, what to print is one result object (tools/egret-result.mjs) in place of the command's text, and with
 * --detail as well that object keeps its `details`. `options.engine` replaces parts of the context of serve, build,
 * export and doctor (tools/egret-commands.mjs), as tests do with stand-in delegates, and `options.spawnSync` the
 * browser run of verify. A `serve` that listens also returns its `server`.
 */
export async function main(args, cards = loadCards(), options = {}) {
  const json = args.includes('--json'),
    detail = args.includes(DETAIL_FLAG);
  const [command, ...rest] = args.filter(arg => arg !== '--json' && arg !== DETAIL_FLAG);
  if (CHECKOUT_COMMANDS.includes(command)) return checkoutCommand(command, rest, json, detail, options.engine);
  if (json && ['help', '--help', '-h'].includes(command)) {
    const text = usage();
    if (VENDORED || !fs.existsSync(path.join(ROOT, 'tools', 'egret-commands.mjs'))) {
      const diagnosticItem = diagnostic(
        'error',
        CODES.CHECKOUT_REQUIRED,
        'Inspect checkout commands with node tools/egret.mjs help --json in an engine checkout.',
        { next: 'use-engine-checkout' }
      );
      return printed(
        commandResult('help', {
          text,
          tools: [],
          scope: 'checkout-route-only',
          ...(rest.length ? { exitCode: EXIT.UNAVAILABLE, diagnostics: [diagnosticItem] } : { checkoutRequired: true })
        }),
        true
      );
    }
    const commands = await loadCheckoutCommands();
    if (!commands) return unavailableCheckout('help', true);
    const result = commands.commandHelp(rest, commands.engineContext(options.engine));
    return printed(rest.length ? result : { ...result, text }, true);
  }
  const name = command === undefined || command === '--help' || command === '-h' ? 'help' : command;
  let done;
  try {
    done = await runCommand(command, rest, cards, json, options);
  } catch (error) {
    // stdout holds one result object also when a command stops on an error it did not expect. The text form keeps the
    // error and its stack.
    if (!json) throw error;
    return printed(stoppedResult(name, error), true);
  }
  if (!json) return done;
  if (command === 'check') return printed(compactResult(checkResult(done), detail), true);
  if (command === 'verify' && done.out !== undefined) return printed(compactResult(verifyResult(done), detail), true);
  const fields = {};
  if (command === 'new' && done.code === EXIT.OK)
    fields.outputs = [
      { kind: 'folder', path: done.folder, description: 'the new game, with its engine copy in vendor/' }
    ];
  return printed(textResult(name, done, fields), true);
}

/**
 * The result object of a command that threw. An error's message and stack can name private host paths, so the result
 * names only the kind of error: Node's code for it, such as ENOENT, or its name, such as TypeError.
 */
function stoppedResult(command, error) {
  const kind =
    typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]*$/.test(error.code)
      ? error.code
      : typeof error?.name === 'string' && /^[A-Za-z]+$/.test(error.name)
        ? error.name
        : 'Error';
  return commandResult(command, {
    exitCode: EXIT.FAILED,
    diagnostics: [
      diagnostic(
        'error',
        CODES.FAILED,
        `${command} stopped on an unexpected ${kind}. Run it again without --json to see where it stopped.`
      )
    ]
  });
}

// Keep module loading separate from execution so delegate failures retain their own diagnostics.
async function loadCheckoutCommands() {
  try {
    const commands = await import('./egret-commands.mjs');
    const required = ['commandHelp', 'engineContext', 'runEngineCommand', 'engineText'];
    if (required.every(name => typeof commands[name] === 'function')) return commands;
  } catch {
    // Import errors can include private host paths. Never print them on the CLI or JSONL stream.
  }
  return null;
}

function unavailableCheckout(command, json) {
  const result = commandResult(command, {
    exitCode: EXIT.UNAVAILABLE,
    diagnostics: [
      diagnostic('error', CODES.UNAVAILABLE, 'Restore tools/egret-commands.mjs and its dependencies.', {
        next: 'restore-checkout'
      })
    ],
    ...(command === 'help' ? { text: usage(), tools: [], scope: 'checkout-route-only' } : {})
  });
  if (command === 'dev') return { code: result.exitCode, text: JSON.stringify(result) + '\n' };
  return printed(result, json);
}

/** Checkout tools are loaded only after ruling out a game copy. */
async function checkoutCommand(command, rest, json, detail, engine = {}) {
  if (VENDORED)
    return printed(
      commandResult(command, {
        exitCode: EXIT.UNAVAILABLE,
        summary: `egret ${command} is not available in the engine copy of a game.`,
        diagnostics: [
          diagnostic(
            'error',
            CODES.CHECKOUT_REQUIRED,
            `${command} hands its work to scripts that only an engine checkout holds: run node tools/egret.mjs ${command} there. This copy runs guide, card, list, explain, notes, check, verify and new.`
          )
        ]
      }),
      json
    );
  const commands = await loadCheckoutCommands();
  if (!commands) return unavailableCheckout(command, json);
  const { result, server, session, apiOutput } = await commands.runEngineCommand(
    command,
    rest,
    commands.engineContext({ capture: json, ...engine })
  );
  if (command === 'api' && apiOutput !== undefined) return printed(compactResult(result, detail), json, apiOutput);
  if (command === 'dev') return { code: result.exitCode, text: JSON.stringify(result) + '\n', session };
  const text = commands.engineText(result) + (result.exitCode === EXIT.USAGE ? usage() : '');
  return { ...printed(json ? compactResult(result, detail) : result, json, text), ...(server ? { server } : {}) };
}

/**
 * The commands that print text, each as it always has. With `json` a browser run's own output stays off the terminal,
 * and verify returns what verifyResult reads instead of its text.
 */
async function runCommand(command, rest, cards, json, { spawnSync: runNode = spawnSync, inspectEngine } = {}) {
  const options = { guide: GUIDE, root: ROOT, command: COMMAND + ' guide' };
  switch (command) {
    case 'guide':
      return runGuide(rest, cards, options);
    case 'card':
      return rest.length === 1 ? runGuide(['--card', rest[0]], cards, options) : { code: 2, text: usage() };
    case 'list':
      return rest.length <= 1 ? runGuide(['--list', ...rest], cards, options) : { code: 2, text: usage() };
    case 'explain':
      return rest.length === 1 ? explain(rest[0], cards) : { code: 2, text: usage() };
    case 'notes': {
      const check = rest.includes('--check'),
        folders = rest.filter(arg => arg !== '--check');
      if (folders.length > 1 || folders.some(arg => arg.startsWith('--'))) return { code: 2, text: usage() };
      return notesReport(folders[0] ?? process.cwd(), GUIDE, { command: COMMAND, check, copy: VENDORED });
    }
    case 'new':
      return newGame(rest);
    case 'verify': {
      const plan = verifyArgs(rest);
      if (plan.error) return { code: 2, text: plan.error + '\n' + usage() };
      // The browser run prints its own report as it goes; its exit code is the pass. With --json what it prints is left
      // out, since report.json holds the same, so that stdout holds the one object; the end of its stderr is kept.
      const run = runNode(
        process.execPath,
        plan.args,
        json
          ? { stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
          : { stdio: 'inherit' }
      );
      const ending = plan.screens
        ? `The red bands of the pictures are what a notch or a home bar covers. ${COMMAND} card mobile-viewport says how a game keeps clear of them.\n`
        : `The report (report.json) and the pictures are in ${plan.out}. engineWarnings lists what the engine warned of.\n`;
      if (!json) return { code: run.status ?? 1, text: ending };
      let report;
      try {
        report = JSON.parse(fs.readFileSync(path.join(plan.out, 'report.json'), 'utf8'));
      } catch {}
      return {
        code: run.status ?? 1,
        text: ending,
        out: plan.out,
        tool: plan.tool,
        report,
        stderr: (run.stderr ?? '').slice(-16 * 1024)
      };
    }
    case 'check': {
      const flags = new Set(rest.filter(arg => arg.startsWith('--'))),
        folders = rest.filter(arg => !arg.startsWith('--'));
      if (
        folders.length > 1 ||
        [...flags].some(flag => flag !== '--strict' && flag !== '--json' && flag !== '--rewritten-urls')
      )
        return { code: 2, text: usage() };
      // The notes are read against the list of the engine copy, which is the game's pin; from this repository, the newest.
      return checkReport(folders[0] ?? process.cwd(), ROOT, {
        command: COMMAND,
        resolvedGuide: GUIDE,
        inspectEngine,
        json,
        strict: flags.has('--strict'),
        rewrittenUrls: flags.has('--rewritten-urls')
      });
    }
    case undefined:
    case 'help':
    case '--help':
    case '-h':
      return { code: command === undefined ? 2 : 0, text: usage() };
    default:
      return { code: 2, text: `Unknown command ${command}.\n` + usage() };
  }
}

/**
 * Whether Node runs this file as its main program, also through a symbolic link: npm and pnpm link a bin as one, and
 * Node then names the link in argv while this module's own URL names the file.
 */
function runAsProgram() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (runAsProgram()) {
  const { code, text, session } = await main(process.argv.slice(2));
  if (session) {
    const lost = () => process.stdin.destroy();
    process.stdout.on('error', lost);
    try {
      process.stdout.write(text);
      await session.run(process.stdin, process.stdout);
      process.exitCode = code;
    } catch {
      process.exitCode = 1;
    } finally {
      await session.close();
      process.stdout.off('error', lost);
    }
  } else {
    process.stdout.write(text);
    process.exitCode = code;
  }
}
