// SPDX-License-Identifier: Apache-2.0
/**
 * Runs one part of Wing's tests: `node scripts/test-shard.mjs 2/10 --runner windows-latest`. CI runs the parts at once,
 * each on a runner of its own; within a part the test files run one at a time, as `npm test` runs them all. A part holds
 * whole test files and, from the studio's file, its long browser tests one by one, shared out by how long each takes on
 * that kind of runner so that the parts end at about the same time. A test that none of the named ones matches runs with
 * the rest of its file, so that a renamed or new test still runs once.
 *
 * Without `--runner` the parts are those of this machine's system. `--plan` prints every part as JSON and runs nothing.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const wing = path.resolve(import.meta.dirname, '..');
/** Node's own report, and next to it why the process of a test file ended when none of its tests failed. */
export const REPORTERS = ['spec', new URL('./exit-reporter.mjs', import.meta.url).href].flatMap(reporter => [
  `--test-reporter=${reporter}`,
  '--test-reporter-destination=stdout'
]);
const STUDIO = 'game-studio.test.mjs';

/** The runners CI uses, in the order of the seconds below. */
export const RUNNERS = ['ubuntu-latest', 'windows-latest'];

/**
 * Seconds each test file takes on those runners, from the log times of eighteen runs of December 23 and 24, 2026: four
 * runs in five needed no more. The start of the file's process counts. One file can take as long on both or ten times
 * as long on Windows, so neither number can be worked out from the other. These only share out the work: they change no
 * deadline, no assertion and not which tests run. When parts usually take more than half of their job's limit, measure
 * the files again or add a part.
 */
const FILE_SECONDS = {
  'agent-browser.test.mjs': [2, 9],
  'agent-confinement.test.mjs': [2, 8],
  'agent-processes.test.mjs': [15, 10],
  'ai-generation.test.mjs': [39, 65],
  'asset-slots.test.mjs': [90, 127],
  'asset-window.test.mjs': [95, 166],
  'bones-artwork.test.mjs': [6, 7],
  'bones-character.test.mjs': [9, 9],
  'bones-control-browser.test.mjs': [5, 6],
  'bones-delivery.test.mjs': [23, 25],
  'bones-silhouette.test.mjs': [4, 4],
  'brief-routes.test.mjs': [15, 39],
  'build-film.test.mjs': [21, 30],
  'build-queue.test.mjs': [27, 30],
  'canvas-marks.test.mjs': [9, 18],
  'code-explorer-browser.test.mjs': [12, 24],
  'code-explorer.test.mjs': [4, 11],
  'data-driven-checks.test.mjs': [24, 26],
  'desktop-telemetry.test.mjs': [9, 11],
  'document-saves.test.mjs': [108, 142],
  'douyin-cli.test.mjs': [5, 7],
  'douyin-host.test.mjs': [16, 16],
  'douyin-panel.test.mjs': [6, 9],
  'durable-file.test.mjs': [4, 6],
  'editor-isolation.test.mjs': [48, 91],
  'engine-knowledge.test.mjs': [5, 8],
  'engine-versions.test.mjs': [27, 60],
  'export-module-scope.test.mjs': [9, 10],
  'game-brief.test.mjs': [2, 9],
  'game-foundation.test.mjs': [31, 34],
  'git-routes.test.mjs': [2, 10],
  'git-versions.test.mjs': [3, 33],
  'git-workbench.test.mjs': [42, 127],
  'going-back.test.mjs': [3, 7],
  'guided-creation.test.mjs': [2, 6],
  'lan-availability.test.mjs': [8, 10],
  'live-report.test.mjs': [3, 4],
  'mcp-workspace.test.mjs': [6, 10],
  'mobile-asset-packs.test.mjs': [5, 8],
  'mobile-cli.test.mjs': [3, 4],
  'mobile-desktop.test.mjs': [19, 62],
  'mobile-ios-release.test.mjs': [5, 8],
  'mobile-project.test.mjs': [10, 11],
  'mobile-rsdk.test.mjs': [6, 12],
  'model-benchmark-browser.test.mjs': [67, 102],
  'model-check-browser.test.mjs': [35, 37],
  'model-code.test.mjs': [114, 132],
  'model-design.test.mjs': [53, 99],
  'model-heroes.test.mjs': [24, 37],
  'model-kit.test.mjs': [80, 98],
  'model-look-bench-browser.test.mjs': [117, 127],
  'model-look-studio.test.mjs': [28, 59],
  'model-look.test.mjs': [38, 48],
  'native-project.test.mjs': [12, 14],
  'open-skeleton.test.mjs': [4, 5],
  'progress-and-cards.test.mjs': [69, 161],
  'project-commit.test.mjs': [2, 4],
  'project-types.test.mjs': [3, 4],
  'provider-apis.test.mjs': [7, 8],
  'recycle-bin.test.mjs': [13, 18],
  'release-highlights.test.mjs': [3, 5],
  'release-kit.test.mjs': [4, 5],
  'replay-workbench.test.mjs': [163, 222],
  'retro-api.test.mjs': [23, 34],
  'retro-bones-export.test.mjs': [4, 9],
  'retro-creation.test.mjs': [14, 31],
  'retro-edit.test.mjs': [4, 9],
  'retro-expression.test.mjs': [3, 5],
  'retro-language.test.mjs': [6, 8],
  'retro-motion-dense.test.mjs': [4, 4],
  'retro-motion-sheet.test.mjs': [9, 9],
  'retro-project.test.mjs': [4, 25],
  'retro-retarget-store.test.mjs': [6, 7],
  'retro-rig-store.test.mjs': [12, 11],
  'retro-stage.test.mjs': [43, 60],
  'retro-studio.test.mjs': [25, 32],
  'screen-life.test.mjs': [8, 11],
  'screen-pictures.test.mjs': [1, 5],
  'select-tests.test.mjs': [1, 5],
  'shaders.test.mjs': [8, 18],
  'settings-durability.test.mjs': [1, 4],
  'skeleton-choices.test.mjs': [5, 6],
  'skeleton-movement.test.mjs': [6, 7],
  'spine-character.test.mjs': [9, 10],
  'stage-places.test.mjs': [3, 4],
  'stand-in-clips-browser.test.mjs': [15, 15],
  'step-by-step.test.mjs': [10, 29],
  'step-outcomes.test.mjs': [12, 34],
  'studio-concurrent.test.mjs': [3, 15],
  'studio-reliability.test.mjs': [22, 47],
  'studio-texture.test.mjs': [18, 20],
  'table-runtime.test.mjs': [20, 25],
  'template-tables.test.mjs': [7, 10],
  // Twelve fresh stages and a sustained touch across a scene transition (December 27 CI).
  'templates-picking.test.mjs': [270, 443],
  'templates.test.mjs': [344, 381],
  'toolchain.test.mjs': [7, 17],
  'ui-design.test.mjs': [25, 29],
  'visual-review.test.mjs': [14, 17],
  'weapp-assets.test.mjs': [8, 9],
  'weapp-cli.test.mjs': [9, 9],
  'weapp-delivery.test.mjs': [13, 14],
  'weapp-devtools.test.mjs': [85, 86],
  'weapp-images.test.mjs': [2, 6],
  'weapp-layout.test.mjs': [22, 31],
  'weapp-official.test.mjs': [60, 58],
  'weapp-sandbox.test.mjs': [26, 30],
  'weapp-stages.test.mjs': [12, 12],
  'weapp-whole-window.test.mjs': [48, 66],
  'wing-e2e.test.mjs': [44, 102],
  'work-progress.test.mjs': [11, 16],
  'workbench-builds.test.mjs': [5, 10],
  'workbench-ui.test.mjs': [71, 132],
  'workspace-background.test.mjs': [4, 6],
  'workspace-delivery.test.mjs': [6, 9]
};
/** The files that take less than four seconds on either runner. */
const QUICK_FILES = new Set(
  `
  agent-models apple-release art-weight asset-latency bones-controls-types bones-curves bones-gpu bones-performance
  bones-pose-cache commercial-readiness commit-store-home compare-studio creator-requests douyin-devtools
  douyin-inspection dragonbones-import durable-writes edit-merge editor-preview-3d egret-bones-controls egret-bones
  egs-local export-notices external-folder first-look frame-report game-quality game-review game-tests
  gene-discovery gene-examples gene-lab git-copies guide-replays installer-experience lantern-motion live-insights
  loopback-origins mac-start mcp-engine-commands mcp-guide memory-habits mobile-android mobile-harmonyos mobile-ios
  mobile-rsdk-ios model-benchmark model-check model-cli model-delivery model-kit-upgrade model-lod model-look-bench
  model-studio-actions motion-games-score originality ota-registry-entry parametric-model pc-build pc-host
  picture-restart-browser preview-identity project-documents provider-apis-3d provider-apis-media
  provider-apis-mm-tripo provider-apis-text provider-keys public-registry replay-checkpoints reserved-workbench
  retro-bones-editor-portrait retro-bones-editor retro-context retro-layout retro-motion-height
  retro-motion-intent-ui retro-motion-intent retro-motion-review retro-motion retro-retarget-spring
  retro-rig-actions retro-rig-design retro-rig-model skeleton-restart slot-delivery sound-receipt stand-in-clips
  step-cards studio-replies table-advice table-model template-import test-shard weapp-cdn weapp-inspection
  workbench-boundaries workspace-budget
`
    .trim()
    .split(/\s+/)
    .map(name => `${name}.test.mjs`)
);
const QUICK_FILE_SECONDS = [1, 1];
/** A file that neither list has yet: what the 177 files added from December 8 to 24, 2026 take on average. */
const NEW_FILE_SECONDS = [9, 14];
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
function studioTests() {
  const skeletons = fs
    .readdirSync(path.join(wing, 'server', 'skeletons'), { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort();
  return [
    ...skeletons.map(name => ({
      name: `skeleton ${name}`,
      pattern: `^${escape(`a skeleton starts on the stage, plays itself and moves the values of its systems: ${name}`)}$`,
      // A 3D skeleton draws more, and the runners draw in software.
      seconds: name.endsWith('3d') ? [57, 81] : [40, 51]
    })),
    // On Windows the replay took 143 to 526 s in those runs, and 674 to 725 s in another one of December 23.
    { name: 'replays', pattern: '^a game real Codex wrote is replayed through the studio', seconds: [119, 476] },
    {
      name: 'studio playtests',
      pattern: '^Wing plays the game an agent wrote, sends it the pictures',
      seconds: [102, 123]
    },
    { name: 'edit playtest', pattern: '^Wing plays the changed copy of a game', seconds: [78, 89] }
  ];
}
const STUDIO_REST_SECONDS = [157, 283];

/** The parts, each a list of units: a whole file, or one or the rest of the studio's file. */
export function planParts(total, runner, files = fs.readdirSync(path.join(wing, 'tests'))) {
  const at = RUNNERS.indexOf(runner);
  if (at < 0) throw Error(`The test times are those of ${RUNNERS.join(' and ')}, not of ${runner}`);
  const units = [];
  for (const file of files.filter(file => file.endsWith('.test.mjs')).sort()) {
    if (file !== STUDIO) {
      const seconds = FILE_SECONDS[file] ?? (QUICK_FILES.has(file) ? QUICK_FILE_SECONDS : NEW_FILE_SECONDS);
      units.push({ name: file, file, seconds: seconds[at] });
      continue;
    }
    for (const one of studioTests()) units.push({ ...one, file, seconds: one.seconds[at] });
    units.push({ name: `${file} (the rest)`, file, rest: true, seconds: STUDIO_REST_SECONDS[at] });
  }
  // The replay alone can take half of a Windows part, so no other test of the studio's file joins it there.
  const crowds = (unit, part) =>
    runner === 'windows-latest' &&
    unit.file === STUDIO &&
    part.units.some(other => other.file === STUDIO && (unit.name === 'replays' || other.name === 'replays'));
  // The longest first, each to the part that has the least so far.
  const parts = Array.from({ length: total }, () => ({ seconds: 0, units: [] }));
  const assigned = new Set();
  for (const unit of [...units].sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name))) {
    // Give each runner one interactive journey before starting the next round.
    if (assigned.size === total) assigned.clear();
    const separate = RENDER_JOURNEYS.has(unit.file);
    const free = parts.filter(part => !(separate && assigned.has(part)) && !crowds(unit, part));
    const part = (free.length ? free : parts).reduce((least, part) => (part.seconds < least.seconds ? part : least));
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

/** What the command line asks for. Undefined when any of it is unknown, rather than the parts of another runner. */
function commandLine(args) {
  try {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { runner: { type: 'string' }, plan: { type: 'boolean' } }
    });
    const { runner = RUNNERS[process.platform === 'win32' ? 1 : 0], plan = false } = values;
    const [part = '1/1', ...others] = positionals;
    const [index, total] = /^\d+\/\d+$/.test(part) ? part.split('/').map(Number) : [];
    if (!others.length && index >= 1 && index <= total && RUNNERS.includes(runner))
      return { index, total, runner, plan };
  } catch {}
}

/** Prints the plan or runs the part, and returns the exit status: an exit here would cut a long plan off in a pipe. */
function main(args) {
  const asked = commandLine(args);
  if (!asked) {
    console.error(`Usage: node scripts/test-shard.mjs <part>/<parts> [--runner ${RUNNERS.join('|')}] [--plan]`);
    return 2;
  }
  const { index, total, runner } = asked;
  const parts = planParts(total, runner);
  if (asked.plan) {
    console.log(
      JSON.stringify(
        parts.map((part, at) => ({ ...part, runs: partRuns(parts, at) })),
        null,
        2
      )
    );
    return 0;
  }
  const part = parts[index - 1];
  console.log(
    `Part ${index} of ${total}, about ${part.seconds} s on ${runner}: ${part.units.map(unit => unit.name).join(', ')}`
  );
  let failed = false;
  for (const run of partRuns(parts, index - 1)) {
    const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...REPORTERS, ...run], {
      cwd: wing,
      stdio: 'inherit'
    });
    if (result.status !== 0) failed = true;
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename))
  process.exitCode = main(process.argv.slice(2));
