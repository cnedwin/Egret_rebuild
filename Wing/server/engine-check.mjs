// SPDX-License-Identifier: Apache-2.0
/**
 * Checks game code against Egret Engine 7's own declarations, as TypeScript 7 reads them, and keeps the problems that
 * concern the engine or Wing: a call the engine does not have, an option it does not read, an argument of the wrong
 * kind. A model that writes another engine's habits, such as fog as three.js describes it, is caught here before the
 * creator sees the game. Problems in a game's own data are left to the game.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureTsToolingFiles, upgradeProjectToModularTs } from './ts-modular.mjs';
import { shaderProblems } from './shader-check.mjs';

import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
// npm can hoist the compiler above Wing. A source install without it can still open the workbench.
function compilerPath() {
  try {
    return path.join(path.dirname(require.resolve('typescript/package.json')), 'bin', 'tsc');
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
    return null;
  }
}
const TSC = compilerPath();

/** How long one check may take before Wing gives up on it. */
const CHECK_TIMEOUT_MS = 60_000;

/** The declaration files whose names mark a problem as the engine's or Wing's. */
const DECLARATION_FILES = [
  'types/egret/egret2d.d.ts',
  'types/egret/egret2d.ambient.d.ts',
  'types/egret/egret3d.d.ts',
  'types/egret/egret3d.ambient.d.ts',
  'types/egret7-wing.d.ts'
];

/** Problems with a call's arguments: they concern the engine when the line calls it. */
const CALL_CODES = new Set([2345, 2554, 2555, 2556]);

/** Whether the TypeScript compiler Wing ships is here to check with. */
export function engineCheckAvailable() {
  return TSC !== null && fs.existsSync(TSC);
}

function runTsc(dir) {
  return new Promise(resolve => {
    let output = '';
    // The pretty report is read for what the plain one leaves out: where an expected type was declared.
    const child = spawn(process.execPath, [TSC, '-p', dir, '--noEmit', '--pretty', 'true'], {
      cwd: dir,
      windowsHide: true
    });
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      resolve(null);
    }, CHECK_TIMEOUT_MS);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => (output += chunk));
    child.stderr.on('data', chunk => (output += chunk));
    child.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.on('close', () => {
      clearTimeout(timer);
      resolve(output);
    });
  });
}

/** The names the engine's and Wing's declarations give, read from the project's own copies. */
function declaredNames(dir) {
  const names = new Set();
  for (const file of DECLARATION_FILES) {
    let text = '';
    try {
      text = fs.readFileSync(path.join(dir, file), 'utf8');
    } catch {
      continue;
    }
    for (const match of text.matchAll(
      /\b(?:interface|class|type|enum|function|const|namespace)\s+([A-Z][A-Za-z0-9_]*)/g
    )) {
      names.add(match[1]);
    }
  }
  return names;
}

/** Whether a type, as TypeScript writes it, names one of the engine's or Wing's. */
function typeNamesEngine(type, names) {
  for (const word of type.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) {
    if (names.has(word[0])) return true;
  }
  return false;
}

/**
 * Whether a TypeScript message is about the engine or Wing. A member missing from a type concerns the engine when that
 * type is the engine's or Wing's, not when it is the game's own object that happens to hold an engine thing.
 */
function namesEngine(message, names) {
  if (/@egret\//.test(message)) return true;
  const missingFrom = /(?:does not exist (?:on|in) type|in type) '([^']+)'/.exec(message);
  if (missingFrom) return !missingFrom[1].startsWith('{') && typeNamesEngine(missingFrom[1], names);
  for (const quoted of message.matchAll(/'([^']+)'/g)) {
    if (typeNamesEngine(quoted[1], names)) return true;
  }
  return false;
}

/**
 * The errors of a pretty report, each with the files its related notes point into: "The expected type comes from
 * property 'axis' which is declared here" names the declaration that refused the value.
 */
export function readReport(output) {
  const errors = [];
  for (const line of String(output)
    .replace(/\x1b\[[0-9;]*m/g, '')
    .split(/\r?\n/)) {
    const head = /^(\S.*?):(\d+):(\d+) - error TS(\d+): (.*)$/.exec(line);
    if (head) {
      const [, file, row, column, code, message] = head;
      errors.push({ file, row: Number(row), column: Number(column), code: Number(code), message, declaredIn: [] });
      continue;
    }
    const note = /^\s+(\S.*?):(\d+):(\d+) - /.exec(line);
    if (note && errors.length) errors.at(-1).declaredIn.push(note[1].split('\\').join('/'));
  }
  return errors;
}

/**
 * The problems TypeScript finds in a modular project that concern the engine or Wing, each with its file, line,
 * column, code, message and the source line. `checked` is false when the compiler is missing or did not answer.
 */
export async function checkProjectEngineUse(projectDir) {
  // A shader is read by the engine's own compiler, whether or not TypeScript's is here.
  const shaders = await shaderProblems(fs.realpathSync.native(projectDir));
  if (!engineCheckAvailable()) return { checked: shaders.length > 0, problems: shaders };
  // The compiler reports paths relative to its physical working directory. Pass that same spelling
  // to -p so declarations reached through a symlink still match the project's own types/ entries.
  const dir = fs.realpathSync.native(projectDir);
  ensureTsToolingFiles(dir);
  const output = await runTsc(dir);
  if (output === null) return { checked: shaders.length > 0, problems: shaders };
  const names = declaredNames(dir);
  const lines = new Map();
  const sourceLine = (file, row) => {
    if (!lines.has(file)) {
      let text = '';
      try {
        text = fs.readFileSync(path.resolve(dir, file), 'utf8');
      } catch {}
      lines.set(file, text.split(/\r?\n/));
    }
    return (lines.get(file)[row - 1] || '').trim();
  };
  const problems = [];
  for (const { file, row, column, code, message, declaredIn } of readReport(output)) {
    const relative = path.relative(dir, path.resolve(dir, file)).split(path.sep).join('/');
    if (relative.startsWith('types/')) continue;
    const source = sourceLine(file, row);
    const callsEngine = CALL_CODES.has(code) && /\b(?:game|wing|g|w)\.\w+/.test(source);
    // A value the engine's own declarations expect, as an option of any entry a game imports, is the engine's to
    // refuse even when the message names only the values: `axis: 'diagonal'` where a layout reads two axes.
    const engineExpects = declaredIn.some(place => DECLARATION_FILES.includes(place));
    if (!namesEngine(message, names) && !callsEngine && !engineExpects) continue;
    problems.push({ file: relative, line: row, column, code, message, source });
  }
  problems.push(...valueProblems(dir), ...shaders);
  return { checked: true, problems };
}

/** Every type error in a modular project's own files, whatever it concerns. `checked` says whether the compiler ran. */
export async function projectTypeErrors(projectDir) {
  if (!engineCheckAvailable()) return { checked: false, problems: [] };
  const dir = fs.realpathSync.native(projectDir);
  ensureTsToolingFiles(dir);
  const output = await runTsc(dir);
  if (output === null) return { checked: false, problems: [] };
  const problems = readReport(output).map(({ file, row, code, message }) => ({
    file: path.relative(dir, path.resolve(dir, file)).split(path.sep).join('/'),
    line: row,
    code: `TS${code}`,
    message
  }));
  return { checked: true, problems: problems.filter(one => !one.file.startsWith('types/')) };
}

/**
 * Values a type cannot refuse: a number where the engine wants one in a range. A 3D look's `fog` is how thick the air
 * is, 0 to about 0.06; a colour there, as three.js writes fog, hides the whole world.
 */
function valueProblems(dir) {
  const problems = [];
  const srcDir = path.join(dir, 'src');
  const files = fs.existsSync(srcDir) ? fs.readdirSync(srcDir, { recursive: true }).map(String) : [];
  for (const file of files.filter(name => /\.(?:ts|mts|js|mjs)$/.test(name))) {
    const lines = fs.readFileSync(path.join(srcDir, file), 'utf8').split(/\r?\n/);
    lines.forEach((text, index) => {
      const fog = /\.look\(\s*\{[^}]*?\bfog\s*:\s*(0x[0-9a-f]+|\d+(?:\.\d+)?)/i.exec(text);
      if (fog && Number(fog[1]) > 1) {
        problems.push({
          file: 'src/' + file.split(path.sep).join('/'),
          line: index + 1,
          column: fog.index + 1,
          code: 0,
          message: `look's fog is how thick the air is, 0 clear, 0.02 a haze, 0.06 a fog; ${fog[1]} hides the whole world. The fog takes the background colour.`,
          source: text.trim()
        });
      }
    });
  }
  return problems;
}

/** The engine problems of a game written as one `game.mjs`, checked in a modular copy Wing makes of it. */
export async function checkGameEngineUse(code, { title = 'engine-check', mode = '2d' } = {}) {
  if (!engineCheckAvailable()) return { checked: false, problems: [] };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-engine-check-'));
  try {
    const meta = { id: 'engine-check', title, mode };
    fs.writeFileSync(path.join(dir, 'game.mjs'), code);
    fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify(meta));
    upgradeProjectToModularTs(dir, meta);
    return await checkProjectEngineUse(dir);
  } catch {
    return { checked: false, problems: [] };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** The problems as lines a model can act on: where, the line itself and what TypeScript says. */
export function describeEngineProblems(problems) {
  return problems
    .map(
      problem =>
        `- ${problem.file}:${problem.line}  ${problem.source}\n  ${problem.shader ? `Shader ${problem.shader} ${problem.code}` : problem.code ? 'TS' + problem.code : 'Egret'}: ${problem.message}`
    )
    .join('\n');
}

/** A problem's identity across checks: what it says about which line, wherever the line has moved. */
export function engineProblemKey(problem) {
  return `${problem.code}|${problem.message}|${problem.source}`;
}
