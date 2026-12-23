// SPDX-License-Identifier: Apache-2.0
/**
 * Runs one part of Wing's tests: `node scripts/test-shard.mjs 2/4`. CI runs the parts at once, each on a runner of its
 * own; within a part the test files run one at a time, as `npm test` runs them all. A part holds whole test files and,
 * from the studio's file, its long browser tests one by one, shared out by how long each took on CI runners so
 * that the parts end at about the same time. A test that none of the named ones matches runs with the rest of its file,
 * so that a renamed or new test still runs once.
 *
 * `--plan` prints every part as JSON and runs nothing.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const wing = path.resolve(import.meta.dirname, '..');
const STUDIO = 'game-studio.test.mjs';

/** Approximate Ubuntu seconds from PRs #702 and #824. Keep costly browser and template suites apart. */
const FILE_SECONDS = {
  'progress-and-cards.test.mjs': 29,
  'game-foundation.test.mjs': 22,
  'model-kit.test.mjs': 55,
  'model-look.test.mjs': 28,
  // Estimated from Windows runs with a graphics card, of 34 to 46, 23 to 32, 15 and 4 s: a runner draws in software.
  'model-look-bench-browser.test.mjs': 60,
  'model-look-studio.test.mjs': 45,
  'model-benchmark-browser.test.mjs': 25,
  'stand-in-clips-browser.test.mjs': 20,
  'model-check-browser.test.mjs': 15,
  'workbench-ui.test.mjs': 88,
  'weapp-devtools.test.mjs': 45,
  'weapp-official.test.mjs': 33,
  'build-film.test.mjs': 18,
  'data-driven-checks.test.mjs': 24,
  'build-queue.test.mjs': 21,
  'ui-design.test.mjs': 19,
  'templates.test.mjs': 205,
  // The sound slot journey also runs the template, its copy and two more games.
  'asset-slots.test.mjs': 82,
  // Estimates pending runner data. The asset list samples a live stage and switches games.
  // The download check holds two real three-second waits, even on a fast machine.
  'asset-window.test.mjs': 28,
  'work-progress.test.mjs': 16,
  // Budget in comparable units for software rendering. In #853 a replay took 212 s
  // on Windows, phone preview 142 s and signed updates 76 s. These estimates only
  // distribute work. They do not change deadlines, assertions or which tests run.
  'replay-workbench.test.mjs': 110,
  // The five Git workbench tests took 97 to 120 s on Windows in #940. Use the same scale as replay.
  'git-workbench.test.mjs': 56,
  'douyin-panel.test.mjs': 66,
  'wing-e2e.test.mjs': 72,
  'studio-texture.test.mjs': 35,
  // Estimated, not yet measured on the runner: two turns wait out the three seconds after their agent exits.
  'agent-processes.test.mjs': 11,
  // Estimated from a Windows run of 31 s: stand-in agents, engine checks, a JPEG decoded and two builds in the browser.
  'studio-reliability.test.mjs': 30,
  // Estimated from a Windows run of 80 s: modules in a browser, some of which run until they are stopped.
  'model-code.test.mjs': 80,
  // Estimated from a Windows run of 42 s, of which 15 s compare packers on built packages, which a runner has not:
  // stand-in releases downloaded and packed, a stage and three exports on one, and the engine menu in the browser.
  'engine-versions.test.mjs': 27
};
const OTHER_FILE_SECONDS = 4;
const RENDER_JOURNEYS = new Set([
  'replay-workbench.test.mjs',
  'douyin-panel.test.mjs',
  'wing-e2e.test.mjs',
  'asset-slots.test.mjs',
  'asset-window.test.mjs',
  'work-progress.test.mjs'
]);

const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The long browser tests of the studio's file, each with the seconds it takes, and what the rest of the file takes. */
function studioTests(total) {
  const skeletons = fs
    .readdirSync(path.join(wing, 'server', 'skeletons'), { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort();
  return [
    ...skeletons.map(name => ({
      name: `skeleton ${name}`,
      pattern: `^${escape(`a skeleton starts on the stage, plays itself and moves the values of its systems: ${name}`)}$`,
      // A 3D skeleton draws more: the Windows runner, which draws in software, showed it at 8 to 16 frames a second.
      seconds: name.endsWith('3d') ? 40 : 32
    })),
    // The Windows replay took 501 to 725 s on the same tree. At about 1.8 Windows seconds
    // per estimated second, budget 400 on the six-runner plan. Keep the Ubuntu estimate.
    {
      name: 'replays',
      pattern: '^a game real Codex wrote is replayed through the studio',
      seconds: total === 6 ? 400 : 96
    },
    { name: 'studio playtests', pattern: '^Wing plays the game an agent wrote, sends it the pictures', seconds: 80 },
    { name: 'edit playtest', pattern: '^Wing plays the changed copy of a game', seconds: 55 }
  ];
}
const STUDIO_REST_SECONDS = 129;

/** The parts, each a list of units: a whole file, or one or the rest of the studio's file. */
export function planParts(total, files = fs.readdirSync(path.join(wing, 'tests'))) {
  const units = [];
  for (const file of files.filter(file => file.endsWith('.test.mjs')).sort()) {
    if (file !== STUDIO) {
      units.push({ name: file, file, seconds: FILE_SECONDS[file] ?? OTHER_FILE_SECONDS });
      continue;
    }
    for (const one of studioTests(total)) units.push({ ...one, file });
    units.push({ name: `${file} (the rest)`, file, rest: true, seconds: STUDIO_REST_SECONDS });
  }
  // The longest first, each to the part that has the least so far.
  const parts = Array.from({ length: total }, () => ({ seconds: 0, units: [] }));
  const assigned = new Set();
  for (const unit of [...units].sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name))) {
    // Give each runner one interactive journey before starting the next round.
    if (assigned.size === total) assigned.clear();
    const separate = RENDER_JOURNEYS.has(unit.file);
    const eligible = separate ? parts.filter(part => !assigned.has(part)) : parts;
    const part = eligible.reduce((least, part) => (part.seconds < least.seconds ? part : least));
    if (separate) assigned.add(part);
    part.units.push(unit);
    part.seconds += unit.seconds;
  }
  return parts;
}

/** The `node --test` runs of a part: its whole files at once, then its share of the studio's file. */
export function partRuns(parts, index) {
  const own = parts[index].units;
  const runs = [];
  const whole = own.filter(unit => !unit.pattern && !unit.rest).map(unit => path.join('tests', unit.file));
  if (whole.length) runs.push(whole);
  const studio = path.join('tests', STUDIO);
  if (own.some(unit => unit.rest)) {
    // The rest of the file, and this part's long tests with it: the long tests of the other parts are left out.
    const elsewhere = parts.flatMap((part, at) => (at === index ? [] : part.units.filter(unit => unit.pattern)));
    runs.push([...elsewhere.map(unit => `--test-skip-pattern=${unit.pattern}`), studio]);
  } else {
    const long = own.filter(unit => unit.pattern);
    if (long.length) runs.push([...long.map(unit => `--test-name-pattern=${unit.pattern}`), studio]);
  }
  return runs;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const args = process.argv.slice(2);
  const [index, total] = (args.find(arg => /^\d+\/\d+$/.test(arg)) || '1/1').split('/').map(Number);
  if (!(total >= 1 && index >= 1 && index <= total)) {
    console.error('Usage: node scripts/test-shard.mjs <part>/<parts> [--plan]');
    process.exit(2);
  }
  const parts = planParts(total);
  if (args.includes('--plan')) {
    console.log(
      JSON.stringify(
        parts.map((part, at) => ({ ...part, runs: partRuns(parts, at) })),
        null,
        2
      )
    );
    process.exit(0);
  }
  const part = parts[index - 1];
  console.log(
    `Part ${index} of ${total}, estimated weight ${part.seconds}: ${part.units.map(unit => unit.name).join(', ')}`
  );
  let failed = false;
  for (const run of partRuns(parts, index - 1)) {
    const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...run], {
      cwd: wing,
      stdio: 'inherit'
    });
    if (result.status !== 0) failed = true;
  }
  process.exit(failed ? 1 : 0);
}
