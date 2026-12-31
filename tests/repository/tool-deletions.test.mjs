// SPDX-License-Identifier: Apache-2.0
// Every call under tools/ that deletes a file or a folder, with the reason it may. A tool deletes only what it made
// itself, inside an output folder it requires to be new, through the record of tools/lib/owned-files.mjs, or inside
// this repository; a folder it shares with its user is touched only through that record. A new deletion without a row
// here fails the first test, and a row whose line is gone fails it too, so the table stays the list of today's sites.
//
// The scan reads every .mjs file under tools/ (not node_modules) line by line and counts the calls of rmSync,
// unlinkSync, rmdirSync, rm, unlink and rmdir, under any receiver (fs., fs.promises., an imported name). Lines that are
// comments are skipped. A deletion passed as a value, without a call on its line, is not seen.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const CALL = /\b(?:rmSync|unlinkSync|rmdirSync|rm|unlink|rmdir)\s*\(/g;

/** The four reasons a tool may delete. */
const REASONS = Object.freeze({
  temporary:
    'a temporary, staging or cache file or folder of the tool itself, or what a failed run created and takes back',
  'new-output': 'a folder inside an output folder that the tool requires to be new',
  'owned-files':
    'tools/lib/owned-files.mjs: a file its record lists, with the recorded bytes, and a folder that emptied',
  repository: 'a generated or folded file inside this repository'
});

const TYPE_FIXTURE = 'a type fixture or compiler configuration the same run wrote, removed in its finally block';
const MKDTEMP = 'a folder the same function made with mkdtempSync';

/** [file, text that names the line, reason, note, calls on the line (1 unless given)]. */
const SITES = [
  [
    'tools/agent-kit/create.mjs',
    'for (const file of added) fs.unlinkSync(file);',
    'temporary',
    'the files this run created with flag wx, after a failure'
  ],
  [
    'tools/agent-kit/create.mjs',
    'fs.rmdirSync(target)',
    'temporary',
    'the game folder this run created, only when it is still empty'
  ],
  [
    'tools/agent-kit/install.mjs',
    'for (const file of added) fs.unlinkSync(file);',
    'temporary',
    'the files this run created with flag wx, after a failure'
  ],
  ['tools/agent-kit/install.mjs', 'fs.rmSync(prepared, { recursive: true, force: true });', 'temporary', MKDTEMP],
  [
    'tools/changelog.mjs',
    'fs.rmSync(path.join(root, entry.file))',
    'repository',
    '--fold moves each changes/<name>.json into both changelogs, then removes the entry'
  ],
  [
    'tools/check-api-compatibility.mjs',
    'fs.rmSync(directory, { recursive: true, force: true });',
    'temporary',
    MKDTEMP
  ],
  ['tools/check-types.mjs', 'rmSync(invalid, { force: true });', 'temporary', TYPE_FIXTURE],
  ['tools/check-types.mjs', 'rmSync(invalidConfig, { force: true });', 'temporary', TYPE_FIXTURE],
  ['tools/check-types.mjs', 'rmSync(texturedImportInvalid, {force:true});', 'temporary', TYPE_FIXTURE],
  ['tools/check-types.mjs', 'rmSync(texturedImportConfig, {force:true});', 'temporary', TYPE_FIXTURE],
  [
    'tools/check-types.mjs',
    'rmSync(webInvalid,{force:true});rmSync(webConfig,{force:true});',
    'temporary',
    TYPE_FIXTURE,
    2
  ],
  [
    'tools/check-types.mjs',
    'rmSync(projectInvalid,{force:true});rmSync(projectInvalidConfig,{force:true});',
    'temporary',
    TYPE_FIXTURE,
    2
  ],
  ['tools/check-types.mjs', 'of textTypeConfigs)rmSync(config', 'temporary', TYPE_FIXTURE],
  ['tools/check-types.mjs', 'of fieldTypeConfigs)rmSync(config', 'temporary', TYPE_FIXTURE],
  ['tools/check-types.mjs', 'of byteReaderTypeConfigs) rmSync(config', 'temporary', TYPE_FIXTURE],
  ['tools/check-types.mjs', 'of canvasTextConfigs)rmSync(config', 'temporary', TYPE_FIXTURE],
  ['tools/check-types.mjs', 'of hitTestConfigs) rmSync(config', 'temporary', TYPE_FIXTURE],
  ['tools/check-types.mjs', 'of assetGroupTypeConfigs) rmSync(config', 'temporary', TYPE_FIXTURE],
  ['tools/check-types.mjs', 'of mouseTypeConfigs)rmSync(config', 'temporary', TYPE_FIXTURE],
  ['tools/check-types.mjs', 'of spineGeneratedConfigs)rmSync(file', 'temporary', TYPE_FIXTURE],
  ['tools/check-types.mjs', 'if (bwCreated) bwFs.rmSync(trial.physicalConfig);', 'temporary', TYPE_FIXTURE],
  [
    'tools/check-types.mjs',
    'nsFs.rmSync(trial.physicalConfig, { force: false, maxRetries: 0 })',
    'temporary',
    TYPE_FIXTURE
  ],
  ['tools/content/store.mjs', 'unlinkSync(own.absolute)', 'temporary', 'the temporary file this publication wrote'],
  [
    'tools/content/store.mjs',
    'unlinkSync(path.join(root,lockRelative))',
    'temporary',
    'its own lock file, checked by device and inode'
  ],
  [
    'tools/content/store.mjs',
    'unlinkSync(named.absolute)',
    'temporary',
    'its own lock file on close, checked by identity and bytes'
  ],
  ['tools/content/store.mjs', 'rmdirSync(named.absolute)', 'temporary', 'its own staging folder, only when empty'],
  ['tools/egret-migrate/auto/agents.mjs', 'rm(kept);', 'temporary', 'a mkdtemp folder for the answer of one turn'],
  [
    'tools/egret-migrate/auto/git.mjs',
    'rm(file);',
    'temporary',
    'the pointer of a worktree this run added, written again in the next line'
  ],
  [
    'tools/egret-migrate/auto/git.mjs',
    'rm(folder);',
    'temporary',
    'the worktree of a piece, a folder in the run folder of this migration',
    3
  ],
  [
    'tools/egret-migrate/auto/git.mjs',
    'rm(path.join(folder, file));',
    'temporary',
    'a file that an agent put into the worktree of its piece where it may not write'
  ],
  [
    'tools/egret-migrate/auto/command.mjs',
    'rm(placeOfPage(folder));',
    'temporary',
    'the address of the page of this run, which is written anew at once'
  ],
  ['tools/egret-migrate/auto/git.mjs', 'rm(place);', 'temporary', 'a mkdtemp folder with an index of Git'],
  [
    'tools/egret-migrate/auto/git.mjs',
    'else rm(lock);',
    'temporary',
    'the lock of a Git that was cut off with the run before, at least a minute old, in the project of the migration'
  ],
  ['tools/egret-migrate/auto/guard.mjs', 'rm(work);', 'temporary', 'a mkdtemp folder'],
  [
    'tools/egret-migrate/auto/jobs.mjs',
    'rm(desk);',
    'temporary',
    'the last report on the desk of a worktree, before the next one is laid there'
  ],
  [
    'tools/egret-migrate/auto/jobs.mjs',
    'rm(path.join(folder, LEDGER));',
    'temporary',
    'the ledger on the desk of a worktree, which is written anew'
  ],
  [
    'tools/egret-migrate/auto/jobs.mjs',
    'rm(path.join(folder, file));',
    'new-output',
    'the two gallery files that rewrite wrote into the new project, in a worktree of it, once nothing imports them'
  ],
  [
    'tools/egret-migrate/auto/run.mjs',
    'rm(place);',
    'new-output',
    'a folder in the run folder, which must be new when the migration begins',
    4
  ],
  [
    'tools/egret-migrate/auto/run.mjs',
    "rm(own('pages'));",
    'new-output',
    'the pages of the new game in the run folder, before those that go to a web server take their place'
  ],
  [
    'tools/egret-migrate/auto/run.mjs',
    'rm(plain);',
    'new-output',
    'copies of the steps that an agent wrote, in the run folder, before the next ones are laid there'
  ],
  [
    'tools/egret-migrate/auto/run.mjs',
    "rm(own('given'));",
    'new-output',
    'the copy of the steps that its user named, in the run folder, before it is made again'
  ],
  [
    'tools/egret-migrate/auto/run.mjs',
    "rm(own('steps'));",
    'new-output',
    'the steps in the run folder, before the ones of a better study take their place',
    2
  ],
  [
    'tools/egret-migrate/auto/run.mjs',
    'rm(report);',
    'new-output',
    'the report of a comparison that was interrupted, in the run folder'
  ],
  [
    'tools/egret-migrate/auto/run.mjs',
    'if (!shownReports().has(earlier)) rm(own(earlier));',
    'new-output',
    'an old report of a comparison, in the run folder, unless the album shows a picture of it'
  ],
  [
    'tools/egret-migrate/auto/run.mjs',
    'for (let n = 1; n <= plays; n++) if (!shown.has(`reviews/${id}-${n}`)) rm(own(`reviews/${id}-${n}`));',
    'new-output',
    'the reports of comparisons, in the run folder, that the album does not show once everything is done'
  ],
  ['tools/egret-migrate/auto/state.mjs', 'rm(lock);', 'temporary', 'its own lock file, when the run ends'],
  [
    'tools/egret-migrate/auto/tools.mjs',
    "rm(path.join(folder, 'node_modules'));",
    'temporary',
    'its own tools, when npm was stopped before they were whole'
  ],
  [
    'tools/egret-migrate/auto/tools.mjs',
    'else rm(markOf(folder));',
    'temporary',
    'its own note of the tools that are not all installed yet, once they are'
  ],
  [
    'tools/egret-migrate/files.mjs',
    'patiently(() => fs.rmSync(place, { recursive: true, force: true }))',
    'temporary',
    'the one call behind rm(), which tries again where Windows refuses for a moment; every caller has a row of its own'
  ],
  [
    'tools/egret-migrate/compile-classic.mjs',
    'fs.rmSync(temp, { recursive: true, force: true });',
    'temporary',
    MKDTEMP
  ],
  ['tools/egret-migrate/compile-theme.mjs', 'fs.rmSync(temp, { recursive: true, force: true });', 'temporary', MKDTEMP],
  [
    'tools/egret-migrate/pack.mjs',
    'fs.rmSync(stage, { recursive: true, force: true });',
    'temporary',
    MKDTEMP + ', checked by its name'
  ],
  [
    'tools/egret-migrate/port.mjs',
    'fs.rmSync(stage, { recursive: true, force: true });',
    'temporary',
    MKDTEMP + ' beside the output, after a failure; a finished port is renamed to the output'
  ],
  [
    'tools/egret-migrate/rewrite/project.mjs',
    'if (isMade) for (const name of fs.readdirSync(out)) rm(path.join(out, name));',
    'temporary',
    'the new project of a run that failed; the folder must be empty when the run begins'
  ],
  [
    'tools/egret-migrate/rewrite/project.mjs',
    'else rm(out);',
    'temporary',
    'the new project of a run that failed; nothing must be there when the run begins'
  ],
  [
    'tools/egret-migrate/rewrite/review.mjs',
    "rm(path.join(out, 'again'));",
    'new-output',
    'the pictures of the second run of the old game, once they have been compared'
  ],
  [
    'tools/egret-migrate/rewrite/review.mjs',
    'for (const { moments = [] } of [old, next]) for (const [, later] of moments.slice(1)) rm(later);',
    'new-output',
    'the pictures that came some frames later, once they have been compared and show no difference'
  ],
  [
    'tools/egret-migrate/rewrite/study.mjs',
    'rm(out);',
    'temporary',
    'the folder of a study or a review that failed; it must not exist when the run begins'
  ],
  [
    'tools/lib/api-table-history.mjs',
    'fs.rmSync(directory, { recursive: true, force: true });',
    'temporary',
    MKDTEMP
  ],
  [
    'tools/lib/owned-files.mjs',
    'fs.rmSync(temporary, { force: true });',
    'temporary',
    'the temporary manifest this call opened with flag wx'
  ],
  [
    'tools/lib/owned-files.mjs',
    'fs.unlinkSync(physical(root, file));',
    'owned-files',
    'a listed file whose bytes are the recorded ones'
  ],
  [
    'tools/lib/owned-files.mjs',
    'fs.rmdirSync(physical(root, emptied))',
    'owned-files',
    'a folder that held a removed file and is empty, never recursively'
  ],
  [
    'tools/motionforge/deliver.mjs',
    'fs.rmSync(videos, { recursive: true, force: true });',
    'new-output',
    'the recording folder under --output, which must not exist'
  ],
  [
    'tools/motionforge/lib/job.mjs',
    'fs.rmSync(stage, { recursive: true, force: true });',
    'temporary',
    MKDTEMP + ', after a failure',
    2
  ],
  [
    'tools/motionforge/sync-wing.mjs',
    'fs.rmSync(path.join(directory, name))',
    'repository',
    'the MotionForge and Spine Core copies that Wing carries; every file there is generated'
  ],
  ['tools/pack-browser-npm.mjs', 'fs.rmSync(work, { recursive: true, force: true });', 'temporary', MKDTEMP],
  ['tools/pack-migrate-release.mjs', 'fs.rmSync(work, { recursive: true, force: true });', 'temporary', MKDTEMP],
  [
    'tools/pack-release.mjs',
    'fs.unlinkSync(file);',
    'temporary',
    'the archive npm pack wrote into the staging folder, once copied out'
  ],
  ['tools/pack-release.mjs', 'fs.rmSync(stage, { recursive: true, force: true });', 'temporary', MKDTEMP],
  ['tools/pack-rsdk-release.mjs', 'fs.rmSync(work, { recursive: true, force: true });', 'temporary', MKDTEMP],
  ['tools/verify-release.mjs', 'fs.rmSync(work, { recursive: true, force: true });', 'temporary', MKDTEMP],
  [
    'tools/windows-pwsh.mjs',
    'await unlink(file);',
    'temporary',
    'its archive cache entry under RUNNER_TEMP, when it fails the pinned hash'
  ],
  ['tools/windows-pwsh.mjs', 'await unlink(temporary)', 'temporary', "this attempt's random .partial download"]
].map(([file, text, reason, note, calls = 1]) => ({ file, text, reason, note, calls }));

/**
 * Sites that delete what the tool cannot show it made. They are not fixed by the change that keeps this table, and are
 * reported by the second test until they are; a fixed one moves to SITES.
 */
const KNOWN_VIOLATIONS = [
  {
    file: 'tools/agent-bench.mjs',
    text: "const out = path.resolve(folder) + '.verify';\n  fs.rmSync(out, { recursive: true, force: true });",
    line: 'fs.rmSync(out, { recursive: true, force: true });',
    why: 'removes the folder <game>.verify beside a game the user names, whole, before each scoring, with no record that an earlier scoring made it',
    calls: 1
  }
];

/** Every line under tools/ that calls a deletion, with its file and the number of calls on it. */
function deletionLines() {
  const found = [];
  const visit = directory => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile() && entry.name.endsWith('.mjs')) {
        const file = path.relative(ROOT, full).split(path.sep).join('/');
        for (const line of fs.readFileSync(full, 'utf8').split('\n')) {
          const code = line.trim();
          if (code.startsWith('//') || code.startsWith('*') || code.startsWith('/*')) continue;
          const calls = [...code.matchAll(CALL)].length;
          if (calls > 0) found.push({ file, line: code, calls });
        }
      }
    }
  };
  visit(path.join(ROOT, 'tools'));
  return found;
}

// Break caught: a tool gaining a deletion that nobody weighed against the rule, or a row that no longer names a line.
test('TD01 every deletion call in tools/ has its row and one of the four reasons, and every row its line', () => {
  const lines = deletionLines();
  const rows = [...SITES, ...KNOWN_VIOLATIONS.map(row => ({ ...row, text: row.line }))];
  for (const row of SITES) assert.ok(row.reason in REASONS, `${row.file}: ${row.reason} is not one of the reasons`);
  const claimed = new Map();
  for (const row of rows) {
    const matched = lines.filter(site => site.file === row.file && site.line.includes(row.text));
    assert.ok(matched.length > 0, `${row.file}: no deletion on a line with ${row.text}; take the row away`);
    assert.equal(
      matched.reduce((sum, site) => sum + site.calls, 0),
      row.calls,
      `${row.file}: ${row.text} names another number of calls`
    );
    for (const site of matched) {
      assert.ok(!claimed.has(site), `${row.file}: ${site.line} is named by two rows`);
      claimed.set(site, row);
    }
  }
  const unweighed = lines.filter(site => !claimed.has(site)).map(site => `${site.file}: ${site.line}`);
  assert.deepEqual(unweighed, [], 'deletions without a row: give each one a reason in tests/repository/tool-deletions');
});

// Break caught: the vendoring tool deleting by itself again, outside the record of the files it wrote, or a known
// violation disappearing from the report without being fixed.
test('TD02 the vendoring tool deletes only through the owned-files record; known violations are reported', t => {
  const lines = deletionLines();
  assert.deepEqual(
    lines.filter(site => site.file === 'tools/vendor-game.mjs'),
    [],
    'tools/vendor-game.mjs removes files only through tools/lib/owned-files.mjs'
  );
  assert.ok(
    SITES.filter(row => row.reason === 'owned-files').every(row => row.file === 'tools/lib/owned-files.mjs'),
    'only the helper deletes by its record'
  );
  for (const row of KNOWN_VIOLATIONS) {
    const source = fs.readFileSync(path.join(ROOT, ...row.file.split('/')), 'utf8');
    assert.ok(source.includes(row.text), `${row.file}: the known violation changed; weigh it again`);
    t.diagnostic(`known violation, not fixed here: ${row.file}: ${row.line} ${row.why}`);
  }
});
