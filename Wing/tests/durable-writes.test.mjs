// SPDX-License-Identifier: Apache-2.0
// Wing replaces its settings, its records and the documents of a project through `server/durable-file.mjs`, whole and
// flushed, never over bytes it could not read. A new direct write under `server/` fails here: send it through the
// helper, or, when the file it writes needs no such care, add it below with the reason.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const server = path.resolve(import.meta.dirname, '..', 'server');
const RAW_WRITE = /\b(?:writeFileSync|appendFileSync|writeFile)\s*\(/g;

/** The modules that still write files directly, the most calls each may hold, and why those files need no helper. */
const ALLOWED = {
  'agent-browser.mjs': [1, 'The lending record of the browser Wing lends an agent, rewritten at every lending.'],
  'agent-orchestrator.mjs': [
    4,
    "Pictures under new names, design documents copied into a game before it is listed, and an exclusive create; the game's JSON and code go through the helper."
  ],
  'agent-processes.mjs': [
    1,
    "The source of Wing's Windows job helper, written from a constant into Wing's own folder."
  ],
  'art-weight.mjs': [4, "Picture bytes of a game's assets, re-encoded or put back after a check."],
  'asset-pipeline.mjs': [
    10,
    'Imported asset bytes under new, stamped names; the layout and slots go through the helper.'
  ],
  'atlas-baker.mjs': [3, "Baked atlas pictures and their data, generated again from the game's sources."],
  'build-film.mjs': [
    4,
    "A build film's frames and thumbnails under new names, and its own temporary file renamed into place."
  ],
  'build-jobs.mjs': [
    1,
    'The list of builds, through its own temporary file and rename; it holds the history of finished builds.'
  ],
  'canvas-marks.mjs': [2, 'Pictures of the marks a creator drew, under new names.'],
  'desktop-runtime.mjs': [
    6,
    'Files of an update slot inside its staging folder before the one rename that publishes it, the rollback archive and the appended crash log; the update state goes through the helper.'
  ],
  'durable-file.mjs': [2, "The helper's own exclusive, flushed temporary and kept-aside files."],
  'egret5-rewrite.mjs': [1, 'The export of a game that a comparison plays, unpacked again for every comparison.'],
  'egret5-steps.mjs': [1, "Files that play a rewrite's steps, written again for every comparison."],
  'engine-check.mjs': [2, 'A scratch game in a temporary folder, for the engine check.'],
  'engine-knowledge.mjs': [3, "Generated guides for an agent's working folder, and a module it may copy from there."],
  'engine-packer.mjs': [2, "Packed engine files and the packer's report in its output folder."],
  'engine-versions.mjs': [
    2,
    'Downloaded release files inside a `.work-` folder renamed into place when complete, and a request file for a worker; engine records go through the helper.'
  ],
  'game-studio.mjs': [
    35,
    'The studio folder an agent works in: its task, journal, guides, files Wing writes for the agent and what the creator changed meanwhile, joined with its own; removed with the folder.'
  ],
  'game-tests.mjs': [1, "A game's test sources copied into a temporary run folder."],
  'guided-creation.mjs': [
    4,
    "A guided creation's draft and its generated pictures and sounds, rewritten at each step."
  ],
  'index.mjs': [1, 'An uploaded asset under a new name; manifests, slots and tuning go through the helper.'],
  'live-insights.mjs': [2, "Players' live data, appended line by line and trimmed when it grows."],
  'local-agents.mjs': [1, "A picture handed to an agent, in the agent's own folder."],
  'mobile-build.mjs': [4, 'Outputs and receipts of a phone build in its output folder.'],
  'mobile/harmonyos.mjs': [3, 'Signing profile files of a HarmonyOS build in its build folder.'],
  'mobile/ios-asset-packs.mjs': [1, 'An exclusive create (mode 600) of a packed asset.'],
  'mobile/ios.mjs': [2, 'Signed grants and build files of an iOS build, created exclusively.'],
  'model-check.mjs': [7, "Pictures of a model check in the check's output folder."],
  'model-cli.mjs': [1, "A turned picture written back into a game's assets."],
  'model-code.mjs': [2, 'A module and the script that opens its model, in a temporary folder removed with them.'],
  'model-design.mjs': [2, "Exclusive creates of a design's pictures and its drafted model."],
  'model-heroes.mjs': [
    2,
    "Pictures of a hero's versions and the mark of an open round, in the studio's own folder of a build."
  ],
  'model-kit.mjs': [2, "The generated model kit source of a 3D game, written only when it is Wing's own earlier text."],
  'model-look-client.mjs': [
    1,
    'A request for a look at a model, through its own temporary file and rename, read once.'
  ],
  'model-look.mjs': [
    1,
    'Pictures, answers and exported models of a look, each through its own temporary file and rename.'
  ],
  'model-studio.mjs': [2, "A model agent's file actions within its working copy."],
  'motionforge-character.mjs': [1, 'Bytes written through a file it created exclusively.'],
  'motionforge/lib/job.mjs': [
    8,
    "A MotionForge job's stage and output folders; the module is kept equal to tools/motionforge."
  ],
  'multimodal-byok.mjs': [
    18,
    "Generated pictures, sounds and models under new names in a game's assets; the key file goes through the helper."
  ],
  'pc-build.mjs': [
    3,
    'The frozen copy of the portable project and its network profile, created exclusively in a temporary folder, and the receipt of a PC build, created exclusively in its new output folder.'
  ],
  'pc-host.mjs': [
    1,
    'Downloaded host files, created exclusively in a `.work-` folder that is renamed into place once checked; the record goes through the helper.'
  ],
  'play-preview.mjs': [1, "The preview's address record, an exclusive flushed temporary file renamed into place."],
  'playtest.mjs': [5, 'Pictures a playtest takes, under new names.'],
  'project/commit.mjs': [
    1,
    "The commit protocol's own exclusive, flushed temporary file under its SQLite intent; the module may import nothing else."
  ],
  'project/git-copies.mjs': [1, 'Exclusive creates of files in a staged Git copy.'],
  'project/git-versions.mjs': [2, "Exclusive creates of a new repository's packed-refs and HEAD."],
  'release-kit.mjs': [
    1,
    "A game's store release record, rewritten from what the creator entered; to move to the helper."
  ],
  'retro-language.mjs': [1, 'An exclusive create of a new file.'],
  'retro-project.mjs': [
    8,
    'Retro pictures and atlases: exclusive creates, and files of a staging folder that is checked.'
  ],
  'retro-sources.mjs': [
    2,
    "A staging folder's files and an exclusive create; the sources go through the commit protocol."
  ],
  'rsdk-build.mjs': [2, 'Native libraries and their manifest in a build folder.'],
  'studio-pictures.mjs': [1, "A fitted picture for an agent's folder."],
  'studio-texture.mjs': [1, 'An exclusive create of a texture.'],
  'ts-modular.mjs': [10, "A game's TypeScript scaffolding, written when missing or different from Wing's."],
  'weapp-devtools.mjs': [1, 'An exclusive create in a WeChat delivery folder.'],
  'workspace-manager.mjs': [2, 'Exclusive creates of snapshot archives, renamed into place when complete.'],
  'workspace/ownership.mjs': [3, 'Ownership records: exclusive creates with mode 600, renamed into place.']
};

function modules(dir = server, at = '') {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap(entry =>
      entry.isDirectory()
        ? modules(path.join(dir, entry.name), at + entry.name + '/')
        : entry.name.endsWith('.mjs')
          ? [at + entry.name]
          : []
    );
}

test('no module under server/ writes a file directly beyond its stated allowance', () => {
  const found = Object.fromEntries(
    modules()
      .map(file => [file, (fs.readFileSync(path.join(server, file), 'utf8').match(RAW_WRITE) ?? []).length])
      .filter(([, count]) => count > 0)
  );
  const beyond = Object.entries(found)
    .filter(([file, count]) => count > (ALLOWED[file]?.[0] ?? 0))
    .map(([file, count]) => `${file}: ${count} direct writes, ${ALLOWED[file]?.[0] ?? 0} allowed`);
  assert.deepEqual(
    beyond,
    [],
    'Write settings, records and project documents through server/durable-file.mjs (writeJsonDurable, ' +
      'writeFileDurable, updateJsonDurable); add an allowance above only for a file that needs no such care.'
  );
  for (const [file, [count, reason]] of Object.entries(ALLOWED)) {
    assert.ok(fs.existsSync(path.join(server, file)), `${file} is gone: remove its allowance`);
    assert.ok(Number.isInteger(count) && count > 0 && reason.length > 20, file);
  }
});

test('the settings files and the documents of a project are written through the helper', () => {
  // The writers of the files that have no other copy, named in the audit of Wing's writes.
  const helped = {
    'workspace-manager.mjs': ['workspace.json', 'wing.project.json', 'tuning.json', 'slots.json'],
    'memory-engine.mjs': ['pins.json', 'chat.json', 'genes.json', 'sparks.json'],
    'multimodal-byok.mjs': ['providers.local.json'],
    'desktop-runtime.mjs': ['ota-state.json'],
    'game-health.mjs': ['HEALTH_FILE']
  };
  for (const [file, names] of Object.entries(helped)) {
    const text = fs.readFileSync(path.join(server, file), 'utf8');
    assert.match(text, /from '\.\/durable-file\.mjs'/, file);
    for (const name of names) assert.ok(text.includes(name), `${file} still names ${name}`);
  }
  for (const file of ['memory-engine.mjs', 'game-health.mjs']) {
    assert.equal(
      (fs.readFileSync(path.join(server, file), 'utf8').match(RAW_WRITE) ?? []).length,
      0,
      `${file} writes nothing directly`
    );
  }
});
