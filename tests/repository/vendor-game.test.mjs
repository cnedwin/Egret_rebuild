// SPDX-License-Identifier: Apache-2.0
// tools/vendor-game.mjs: the import closure of named entries copied into a
// game folder, with an import map, a Node loader and a record of its source.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { newGame } from '../../tools/egret.mjs';
import { planVendor, vendorGame } from '../../tools/vendor-game.mjs';

const temporary = () => fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'egret-vendor-'));

test('VG01 the plan follows imports from the named entries and maps every bare name it meets', () => {
  const plan = planVendor(['@egret/engine/kit']);
  assert.equal(plan.map['@egret/engine/kit'], 'engine/dist/kit.js');
  assert.equal(plan.map['@egret/runtime'], 'runtime/dist/index.js');
  assert.ok([...plan.files.values()].every(file => /^(contracts|runtime|engine)\/dist\//.test(file)));
  assert.ok(![...plan.files.values()].some(file => file.includes('/web/')), 'nothing of the browser half');
  assert.throws(() => planVendor(['@egret/engine/nothing']), /not a public entry/);
  assert.throws(() => planVendor([]), /at least one entry/);
});

test('VG02 a game folder gets the files, an import map, a Node loader and SOURCE.md; a rerun takes away what is not needed', () => {
  const game = temporary();
  try {
    const first = vendorGame(game, ['@egret/engine', '@egret/engine/kit', '@egret/engine/web/kit']);
    const vendor = path.join(game, 'vendor');
    const map = JSON.parse(fs.readFileSync(path.join(vendor, 'importmap.json'), 'utf8'));
    assert.equal(map.imports['@egret/engine/web/kit'], './vendor/engine/dist/web/kit.js');
    for (const file of Object.values(map.imports)) assert.ok(fs.existsSync(path.join(game, file)), file);
    assert.ok(fs.existsSync(path.join(vendor, 'LICENSE')));
    const cases = path.join(vendor, 'egret', 'guide', 'cases.json');
    const source = fs.readFileSync(new URL('../../guide/cases.json', import.meta.url));
    assert.deepEqual(fs.readFileSync(cases), source);
    assert.match(
      fs.readFileSync(path.join(vendor, 'SOURCE.md'), 'utf8'),
      /Entries: `@egret\/engine`, `@egret\/engine\/kit`/
    );
    assert.ok(!fs.readFileSync(path.join(vendor, 'engine/dist/kit.js'), 'utf8').includes('sourceMappingURL'));
    fs.writeFileSync(
      path.join(game, 'rules.mjs'),
      "import { createRandom } from '@egret/engine/kit';\nconsole.log(createRandom('seed').int(1, 1000));\n"
    );
    const run = spawnSync(process.execPath, ['--import', './vendor/node-register.mjs', 'rules.mjs'], {
      cwd: game,
      encoding: 'utf8'
    });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout.trim(), /^\d+$/);
    fs.writeFileSync(cases, '{}\n');
    const second = vendorGame(game, ['@egret/engine/kit']);
    assert.deepEqual(fs.readFileSync(cases), source, 'refresh restores the case index');
    assert.ok(second.files < first.files);
    assert.equal(fs.existsSync(path.join(vendor, 'engine/dist/web/kit.js')), false, 'the browser half is taken away');
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

// The cases below hold the tool to the files it wrote. tools/lib/owned-files.mjs keeps their record in
// vendor/egret-copy.json; everything else under vendor/ is the game's.
const TOOL = fileURLToPath(new URL('../../tools/vendor-game.mjs', import.meta.url));
const RECORD = 'egret-copy.json';
const WIDE = ['@egret/engine', '@egret/engine/kit', '@egret/engine/web/kit'];
const NARROW = ['@egret/engine/kit'];
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const under = (vendor, file) => path.join(vendor, ...file.split('/'));
const readRecord = vendor => JSON.parse(fs.readFileSync(path.join(vendor, RECORD), 'utf8'));
/** Files a game keeps beside the engine copy: two libraries and a note. */
const OWN = Object.freeze({
  'howler.min.js': '/* a sound library the game ships */\n',
  'libs/matter.mjs': 'export const own = 1;\n',
  'notes.txt': 'kept\n'
});
function writeOwn(vendor) {
  for (const [file, text] of Object.entries(OWN)) {
    fs.mkdirSync(path.dirname(under(vendor, file)), { recursive: true });
    fs.writeFileSync(under(vendor, file), text);
  }
}
function assertOwn(vendor, when = '') {
  for (const [file, text] of Object.entries(OWN)) {
    assert.ok(fs.existsSync(under(vendor, file)), `${file} of the game was deleted${when}`);
    assert.equal(fs.readFileSync(under(vendor, file), 'utf8'), text, file + when);
  }
}
/** Every entry below a folder with its bytes and the time it was written: equal digests mean nothing was written. */
function digest(folder) {
  const hash = createHash('sha256');
  const visit = directory => {
    const entries = fs.readdirSync(directory, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = path.join(directory, entry.name);
      hash.update(JSON.stringify([path.relative(folder, full), entry.isDirectory(), fs.lstatSync(full).mtimeMs]));
      if (entry.isDirectory()) visit(full);
      else hash.update(fs.readFileSync(full));
    }
  };
  visit(folder);
  return hash.digest('hex');
}
/** Every file below a folder, as paths with forward slashes, sorted. */
function listing(folder) {
  return fs
    .readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter(entry => !entry.isDirectory())
    .map(entry => path.relative(folder, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();
}
/** The record is complete and agrees with the folder: sorted, without itself, each file holding the recorded bytes. */
function assertRecorded(vendor) {
  const record = readRecord(vendor);
  assert.equal(record.schema, 'egret.owned-files/1');
  assert.equal(record.tool, 'tools/vendor-game.mjs');
  assert.equal(record.state, 'complete');
  const files = Object.keys(record.files);
  assert.deepEqual(files, [...files].sort(), 'the paths are sorted');
  assert.ok(!files.includes(RECORD), 'the record does not list itself');
  for (const [file, row] of Object.entries(record.files)) {
    const bytes = fs.readFileSync(under(vendor, file));
    assert.equal(row.sha256, sha256(bytes), file);
    assert.equal(row.bytes, bytes.length, file);
  }
  return record;
}
const refused = (code, check) => error => {
  assert.equal(error.code, code, error.stack);
  check?.(error);
  return true;
};

// Break caught: a refresh deleting a script the game keeps under vendor/, in a folder that has the record of the copy
// and in a folder an earlier version of the tool made without one.
test('VG03 files of the game beside the copy survive a refresh, with the record and in a folder made before it', () => {
  for (const made of ['with the record', 'before the record']) {
    const game = temporary();
    try {
      const vendor = path.join(game, 'vendor');
      vendorGame(game, WIDE);
      writeOwn(vendor);
      // Two files nobody planned inside the copy's own folders: a card under vendor/egret/ and a note beside the code.
      const card = 'egret/guide/cards/perf/not-the-tools.txt';
      const note = 'engine/dist/patch-notes.txt';
      fs.writeFileSync(under(vendor, card), '---\nid: not-the-tools\n---\n');
      fs.writeFileSync(under(vendor, note), 'why the game pins this build\n');
      // A folder made by an earlier version of the tool is this one without the record.
      if (made === 'before the record') fs.rmSync(path.join(vendor, RECORD));
      const held = listing(vendor);
      const result = vendorGame(game, NARROW);
      assertOwn(vendor, ' ' + made);
      assert.equal(fs.existsSync(under(vendor, 'engine/dist/web/kit.js')), false, 'a file of the copy still goes');
      const record = assertRecorded(vendor);
      for (const file of [...Object.keys(OWN), card, note]) assert.ok(!(file in record.files), file);
      assert.ok(fs.existsSync(under(vendor, note)), "a file that is not a script was never the tool's to remove");
      if (made === 'before the record') {
        // Inside what the earlier tool wrote it behaves as that tool did: vendor/egret/ was replaced whole.
        assert.equal(result.decisions.record, 'legacy');
        assert.equal(fs.existsSync(under(vendor, card)), false);
        // Every file the folder held was either claimed or left alone, and the files left alone are named.
        assert.deepEqual(result.decisions.legacy.untouched, [note, ...Object.keys(OWN)].sort());
        assert.equal(result.decisions.legacy.claimed, held.length - result.decisions.legacy.untouched.length);
      } else {
        // With the record a file the tool did not write stays wherever it is.
        assert.equal(result.decisions.record, 'complete');
        assert.equal(result.decisions.legacy, undefined);
        assert.ok(fs.existsSync(under(vendor, card)));
      }
      // The legacy rule is used once: the folder has its record now.
      assert.equal(vendorGame(game, NARROW).decisions.record, 'complete');
      assertOwn(vendor, ' after the second refresh');
    } finally {
      fs.rmSync(game, { recursive: true, force: true });
    }
  }
});

// Break caught: a file of the copy that no entry needs staying behind, or one the user changed going with the rest.
test('VG04 a file no entry needs is removed with its emptied folders; changed by hand it is kept, listed and released', () => {
  const game = temporary();
  try {
    const vendor = path.join(game, 'vendor');
    vendorGame(game, WIDE);
    const needed = new Set(planVendor(NARROW).files.values());
    const stale = [...planVendor(WIDE).files.values()].filter(file => !needed.has(file)).sort();
    const changed = stale.find(file => file.startsWith('engine/dist/web/platform/'));
    assert.ok(changed && stale.length > 2, 'the wider copy has files of its own');
    fs.appendFileSync(under(vendor, changed), '\n// changed by hand\n');
    const kept = fs.readFileSync(under(vendor, changed));
    const result = vendorGame(game, NARROW);
    assert.deepEqual(result.decisions.keepChanged, [changed]);
    assert.deepEqual(
      result.decisions.remove,
      stale.filter(file => file !== changed)
    );
    assert.deepEqual(fs.readFileSync(under(vendor, changed)), kept, 'the changed file is as the user left it');
    for (const file of result.decisions.remove) assert.equal(fs.existsSync(under(vendor, file)), false, file);
    const record = assertRecorded(vendor);
    assert.ok(!(changed in record.files), "released: the file is the game's now");
    // A folder that held only removed files is gone; one that still holds a file stays.
    const left = [...Object.keys(record.files), changed];
    let emptied = 0;
    for (const file of result.decisions.remove)
      for (let folder = path.posix.dirname(file); folder !== '.'; folder = path.posix.dirname(folder)) {
        const holds = left.some(other => other.startsWith(folder + '/'));
        assert.equal(fs.existsSync(under(vendor, folder)), holds, folder);
        if (!holds) emptied++;
      }
    assert.ok(emptied > 0, 'some folder was emptied');
    // Released means the tool never looks at it again, and refuses to write over it.
    const again = vendorGame(game, NARROW);
    assert.deepEqual([again.decisions.keepChanged, again.decisions.remove], [[], []]);
    assert.deepEqual(fs.readFileSync(under(vendor, changed)), kept);
    const before = digest(game);
    assert.throws(
      () => vendorGame(game, WIDE),
      refused('OWNED_FILES_REFUSED', error => assert.deepEqual(error.decisions.collisions, [changed]))
    );
    assert.equal(digest(game), before);
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

// Break caught: a change the user made to a file the game still loads being lost without a word, or surviving a
// refresh, which the guide says restores the copy.
test('VG05 a needed file changed by hand is replaced and listed, and named beforehand by a dry run', () => {
  const game = temporary();
  try {
    const vendor = path.join(game, 'vendor');
    vendorGame(game, NARROW);
    const file = 'engine/dist/kit.js';
    const original = fs.readFileSync(under(vendor, file));
    fs.appendFileSync(under(vendor, file), '\n// changed by hand\n');
    const before = digest(game);
    const dry = vendorGame(game, NARROW, { dryRun: true });
    assert.deepEqual(dry.decisions.replaceChanged, [file]);
    assert.equal(digest(game), before);
    const result = vendorGame(game, NARROW);
    assert.deepEqual(result.decisions.replaceChanged, [file]);
    assert.deepEqual(fs.readFileSync(under(vendor, file)), original);
    assertRecorded(vendor);
    const again = vendorGame(game, NARROW);
    assert.deepEqual([again.decisions.replaceChanged, again.decisions.replace, again.decisions.create], [[], [], []]);
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

// Break caught: the tool writing over a file of a vendor/ folder it never made, or deleting in one.
test('VG06 a folder the tool did not make is refused where a file is in the way, and nothing is written', () => {
  const game = temporary();
  try {
    const vendor = path.join(game, 'vendor');
    fs.mkdirSync(path.join(vendor, 'three'), { recursive: true });
    fs.writeFileSync(
      path.join(vendor, 'importmap.json'),
      '{ "imports": { "three": "./vendor/three/three.module.js" } }\n'
    );
    fs.writeFileSync(path.join(vendor, 'three', 'three.module.js'), 'export const REVISION = "999";\n');
    writeOwn(vendor);
    let before = digest(game);
    assert.throws(
      () => vendorGame(game, NARROW),
      refused('OWNED_FILES_REFUSED', error => {
        assert.deepEqual(error.decisions.collisions, ['importmap.json']);
        assert.match(error.message, /nothing was written/i);
        assert.match(error.message, /^ {2}importmap\.json$/m);
      })
    );
    assert.equal(digest(game), before);
    assert.throws(() => vendorGame(game, NARROW, { dryRun: true }), refused('OWNED_FILES_REFUSED'));
    assert.equal(digest(game), before);
    // The command says the same and ends with 1.
    const run = spawnSync(process.execPath, [TOOL, game, ...NARROW], { encoding: 'utf8' });
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /^ {2}importmap\.json$/m);
    assert.doesNotMatch(run.stderr, /\n\s+at /, 'a refusal is a message, not a stack');
    assert.equal(digest(game), before);
    // A folder where a file should be is refused too.
    fs.renameSync(path.join(vendor, 'importmap.json'), path.join(vendor, 'three', 'importmap.json'));
    fs.mkdirSync(path.join(vendor, 'importmap.js'));
    before = digest(game);
    assert.throws(
      () => vendorGame(game, NARROW),
      refused('OWNED_FILES_REFUSED', error =>
        assert.deepEqual(
          error.decisions.irregular.map(row => row.path),
          ['importmap.js']
        )
      )
    );
    assert.equal(digest(game), before);
    // With nothing in the way the copy is made beside the game's files, which stay as they were.
    fs.rmdirSync(path.join(vendor, 'importmap.js'));
    const result = vendorGame(game, NARROW);
    assert.equal(result.decisions.record, 'none');
    assertRecorded(vendor);
    assertOwn(vendor);
    assert.match(fs.readFileSync(path.join(vendor, 'three', 'three.module.js'), 'utf8'), /999/);
    assert.match(fs.readFileSync(path.join(vendor, 'three', 'importmap.json'), 'utf8'), /three\.module/);
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
  // A folder the tool did make, whose SOURCE.md was removed and which has no record, is not known to be the tool's.
  const made = temporary();
  try {
    const vendor = path.join(made, 'vendor');
    vendorGame(made, WIDE);
    writeOwn(vendor);
    fs.rmSync(path.join(vendor, RECORD));
    fs.rmSync(path.join(vendor, 'SOURCE.md'));
    const before = digest(made);
    assert.throws(
      () => vendorGame(made, NARROW),
      refused('OWNED_FILES_REFUSED', error => {
        assert.ok(error.decisions.collisions.includes('importmap.json'));
        assert.match(error.message, /--claim-legacy/);
      })
    );
    assert.equal(digest(made), before);
    // --claim-legacy says the tool made it.
    const run = spawnSync(process.execPath, [TOOL, made, ...NARROW, '--claim-legacy'], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /howler\.min\.js/);
    assertOwn(vendor, ' with --claim-legacy');
    assert.equal(fs.existsSync(under(vendor, 'engine/dist/web/kit.js')), false);
    assertRecorded(vendor);
  } finally {
    fs.rmSync(made, { recursive: true, force: true });
  }
});

// Break caught: a damaged record being taken for no record, after which the tool would treat its own files as the
// game's, or the game's as its own.
test('VG07 a record that cannot be read stops the tool before it writes anything', () => {
  const game = temporary();
  try {
    const vendor = path.join(game, 'vendor');
    vendorGame(game, WIDE);
    writeOwn(vendor);
    const good = readRecord(vendor);
    const first = 'importmap.json';
    const damaged = [
      ['cut short', JSON.stringify(good).slice(0, 400)],
      ['not an object', '[]\n'],
      ['another schema', JSON.stringify({ ...good, schema: 'egret.owned-files/2' })],
      ['another tool', JSON.stringify({ ...good, tool: 'tools/other.mjs' })],
      ['no state', JSON.stringify({ ...good, state: 'done' })],
      ['no files', JSON.stringify({ ...good, files: [] })],
      [
        'a path that leaves the folder',
        JSON.stringify({ ...good, files: { ...good.files, '../index.html': good.files[first] } })
      ],
      [
        'a path with a backslash',
        JSON.stringify({ ...good, files: { ...good.files, 'libs\\matter.mjs': good.files[first] } })
      ],
      [
        'two paths that differ only in case',
        JSON.stringify({ ...good, files: { ...good.files, [first.toUpperCase()]: good.files[first] } })
      ],
      [
        'a hash that is not one',
        JSON.stringify({ ...good, files: { ...good.files, [first]: { sha256: 'abc', bytes: 3 } } })
      ],
      [
        'an unconfirmed file in a complete record',
        JSON.stringify({ ...good, files: { ...good.files, [first]: { sha256: null, bytes: null } } })
      ],
      ['itself listed', JSON.stringify({ ...good, files: { ...good.files, [RECORD]: good.files[first] } })]
    ];
    for (const [why, text] of damaged) {
      fs.writeFileSync(path.join(vendor, RECORD), text);
      const before = digest(game);
      assert.throws(
        () => vendorGame(game, NARROW),
        refused('OWNED_MANIFEST_UNREADABLE', error => assert.match(error.message, /egret-copy\.json/)),
        why
      );
      assert.equal(digest(game), before, why);
    }
    fs.rmSync(path.join(vendor, RECORD));
    fs.mkdirSync(path.join(vendor, RECORD));
    const before = digest(game);
    assert.throws(() => vendorGame(game, NARROW), refused('OWNED_MANIFEST_UNREADABLE'), 'a folder of that name');
    const run = spawnSync(process.execPath, [TOOL, game, ...NARROW], { encoding: 'utf8' });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /egret-copy\.json/);
    assert.equal(digest(game), before);
    assertOwn(vendor);
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

// Break caught: a run that died half way leaving files the next run takes for the user's (and so never repairs or
// removes), or the next run deleting what the user keeps there.
test('VG08 a run stopped after some files leaves the record writing; the next run completes it', async () => {
  const { applyOwned } = await import('../../tools/lib/owned-files.mjs');
  const stop = after => {
    let steps = 0;
    return () => {
      if (++steps > after) throw new Error('stopped by the test');
    };
  };
  const meta = { tool: 'tools/vendor-game.mjs', source: { commit: 'unknown' }, arguments: { entries: WIDE } };
  for (const next of ['the same entries', 'fewer entries']) {
    const game = temporary();
    const whole = temporary();
    try {
      const vendor = path.join(game, 'vendor');
      vendorGame(game, NARROW);
      writeOwn(vendor);
      // The wider copy is planned as the command plans it, and carried out until the test stops it.
      const planned = vendorGame(game, WIDE, { dryRun: true });
      const coming = planned.decisions.create;
      assert.ok(coming.length > 20);
      assert.throws(
        () => applyOwned(vendor, RECORD, planned.decisions, meta, { before: stop(12) }),
        /stopped by the test/
      );
      const stopped = readRecord(vendor);
      assert.equal(stopped.state, 'writing');
      const written = coming.filter(file => fs.existsSync(under(vendor, file)));
      assert.ok(written.length > 0 && written.length < coming.length, `${written.length} of ${coming.length} written`);
      // The claim was written first: every path the run could touch is in the record, its bytes not yet confirmed.
      for (const file of coming) assert.deepEqual(stopped.files[file], { sha256: null, bytes: null }, file);
      for (const file of Object.keys(OWN)) assert.ok(!(file in stopped.files));
      // The last file it reached is cut short, as a write that never finished leaves it.
      const torn = written.at(-1);
      fs.writeFileSync(under(vendor, torn), fs.readFileSync(under(vendor, torn)).subarray(0, 10));
      const finished = vendorGame(game, next === 'the same entries' ? WIDE : NARROW);
      assert.equal(finished.decisions.record, 'writing');
      assert.deepEqual(finished.decisions.unfinished.includes(torn), true, "the cut file is the tool's, not a change");
      assert.deepEqual([finished.decisions.replaceChanged, finished.decisions.keepChanged], [[], []]);
      assertOwn(vendor, ' after an interrupted run and ' + next);
      const record = assertRecorded(vendor);
      // The folder is the one a single run makes, with the game's files beside it.
      vendorGame(whole, next === 'the same entries' ? WIDE : NARROW);
      assert.deepEqual(listing(vendor), [...listing(path.join(whole, 'vendor')), ...Object.keys(OWN)].sort());
      assert.deepEqual(record.files, readRecord(path.join(whole, 'vendor')).files);
    } finally {
      fs.rmSync(game, { recursive: true, force: true });
      fs.rmSync(whole, { recursive: true, force: true });
    }
  }
});

// Break caught: --dry-run creating, changing or removing something, or printing another plan than the run carries out.
test('VG09 --dry-run writes nothing and prints the plan the run then carries out', () => {
  const game = temporary();
  try {
    const vendor = path.join(game, 'vendor');
    const cli = (...flags) => spawnSync(process.execPath, [TOOL, game, ...NARROW, ...flags], { encoding: 'utf8' });
    // In a game that has no vendor/ yet, not even the folder is made.
    const empty = cli('--dry-run');
    assert.equal(empty.status, 0, empty.stderr);
    assert.deepEqual(fs.readdirSync(game), []);
    assert.match(empty.stdout, /nothing is written/i);
    assert.match(empty.stdout, /^create {2}SOURCE\.md$/m);
    vendorGame(game, WIDE);
    writeOwn(vendor);
    fs.appendFileSync(under(vendor, 'engine/dist/kit.js'), '\n// changed by hand\n');
    fs.appendFileSync(under(vendor, 'engine/dist/web/kit.js'), '\n// changed by hand\n');
    const before = digest(game);
    const dry = cli('--dry-run');
    assert.equal(dry.status, 0, dry.stderr);
    assert.equal(digest(game), before);
    const plan = vendorGame(game, NARROW, { dryRun: true });
    assert.equal(plan.dryRun, true);
    assert.equal(digest(game), before);
    assert.deepEqual(plan.decisions.replaceChanged, ['engine/dist/kit.js']);
    assert.deepEqual(plan.decisions.keepChanged, ['engine/dist/web/kit.js']);
    assert.ok(plan.decisions.remove.length > 10 && plan.decisions.replace.includes('importmap.json'));
    // Every path the plan acts on is a line of the dry run, under its action.
    const printed = new Set(dry.stdout.split('\n'));
    const actions = {
      create: 'create',
      replace: 'replace',
      replaceChanged: 'replace',
      remove: 'remove',
      keepChanged: 'keep'
    };
    for (const [list, action] of Object.entries(actions))
      for (const file of plan.decisions[list])
        assert.ok(
          [...printed].some(
            line => line === `${action.padEnd(7)} ${file}` || line.startsWith(`${action.padEnd(7)} ${file}  (`)
          ),
          `${action} ${file}`
        );
    assert.match(dry.stdout, /^replace engine\/dist\/kit\.js {2}\(changed since the tool wrote it\)$/m);
    for (const file of Object.keys(OWN)) assert.ok(!dry.stdout.includes(file), file + ' is not part of any plan');
    // The run carries out that plan and says what it did to the changed files.
    const run = cli();
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^\d+ files from (unknown|[a-f0-9]{40}) into /, 'the line the command always printed');
    assert.match(run.stdout, /replaced though changed[^\n]*\n {4}engine\/dist\/kit\.js\n/);
    assert.match(run.stdout, /kept because changed[^\n]*\n {4}engine\/dist\/web\/kit\.js\n/);
    for (const file of plan.decisions.remove) assert.equal(fs.existsSync(under(vendor, file)), false, file);
    for (const file of [...plan.decisions.replace, ...plan.decisions.replaceChanged, ...plan.decisions.create])
      assert.equal(sha256(fs.readFileSync(under(vendor, file))), readRecord(vendor).files[file].sha256, file);
    assert.ok(fs.existsSync(under(vendor, 'engine/dist/web/kit.js')));
    assertOwn(vendor);
    assertRecorded(vendor);
    // Carried out, the same plan has nothing left to do.
    const after = vendorGame(game, NARROW, { dryRun: true }).decisions;
    assert.deepEqual(
      [after.create, after.replace, after.replaceChanged, after.remove, after.keepChanged],
      [[], [], [], [], []]
    );
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

// Break caught: a second game made from the first one's engine copy starting with the first game's own libraries.
test("VG10 a game made from an engine copy has that copy and none of the first game's own files", async () => {
  const root = temporary();
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const egret = (game, ...args) =>
    spawnSync(process.execPath, ['vendor/egret.mjs', ...args], { cwd: path.join(root, game), env, encoding: 'utf8' });
  try {
    assert.equal((await newGame(['First'], root)).code, 0);
    const first = path.join(root, 'First', 'vendor');
    writeOwn(first);
    fs.writeFileSync(under(first, 'egret/guide/cards/perf/not-the-tools.txt'), '---\nid: not-the-tools\n---\n');
    const record = assertRecorded(first);
    // With the record: the files it lists, and the record.
    const made = egret('First', 'new', '../Second');
    assert.equal(made.status, 0, made.stdout + made.stderr);
    const second = path.join(root, 'Second', 'vendor');
    assert.deepEqual(listing(second), [...Object.keys(record.files), RECORD].sort());
    assert.deepEqual(fs.readFileSync(path.join(second, RECORD)), fs.readFileSync(path.join(first, RECORD)));
    assertRecorded(second);
    assert.equal(egret('Second', 'check').status, 0);
    // From a copy made before the record: the paths the earlier tool wrote, and a sentence that says so.
    fs.rmSync(path.join(first, RECORD));
    const old = egret('First', 'new', '../Third');
    assert.equal(old.status, 0, old.stdout + old.stderr);
    assert.match(old.stdout, /no record/);
    assert.match(old.stdout, /howler\.min\.js/);
    const third = path.join(root, 'Third', 'vendor');
    assert.deepEqual(listing(third), [...Object.keys(record.files), 'egret/guide/cards/perf/not-the-tools.txt'].sort());
    assert.equal(egret('Third', 'check').status, 0);
    // A record that cannot be read stops the command before the new folder is made.
    fs.writeFileSync(path.join(first, RECORD), '{ "schema": "egret.owned-files/1", "state": "wri');
    const stopped = egret('First', 'new', '../Fourth');
    assert.equal(stopped.status, 1, stopped.stdout + stopped.stderr);
    assert.match(stopped.stdout, /egret-copy\.json/);
    assert.equal(fs.existsSync(path.join(root, 'Fourth')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// Break caught: the first refresh of a copy made before the record refusing the files of a third-party package that
// an engine update changed, or missing the header of a SOURCE.md that a Windows checkout turned to CRLF; or a refresh
// with fewer entries leaving the package's scripts behind.
test('VG11 a copy made before the record replaces a third-party package it named, and removes its scripts when none needs it', () => {
  const game = temporary();
  try {
    const vendor = path.join(game, 'vendor');
    const WORLD = ['@egret/engine', '@egret/engine/webgl2/world3d', '@egret/engine/kit'];
    vendorGame(game, WORLD);
    const third = listing(vendor).filter(file => file.startsWith('robust-predicates/'));
    assert.ok(
      third.includes('robust-predicates/LICENSE') && third.some(file => file.endsWith('.js')),
      'a package of its own'
    );
    writeOwn(vendor);
    // An older copy: no record, a SOURCE.md with CRLF line ends, and other bytes in an engine and a package script.
    fs.rmSync(path.join(vendor, RECORD));
    const source = path.join(vendor, 'SOURCE.md');
    fs.writeFileSync(source, fs.readFileSync(source, 'utf8').replaceAll('\n', '\r\n'));
    const older = ['engine/dist/index.js', third.find(file => file.endsWith('.js'))];
    for (const file of older) fs.appendFileSync(under(vendor, file), '\n// an older build\n');
    const refreshed = vendorGame(game, WORLD);
    assert.equal(refreshed.decisions.record, 'legacy');
    assert.deepEqual(refreshed.decisions.collisions, []);
    for (const file of [...older, 'SOURCE.md']) assert.ok(refreshed.decisions.replace.includes(file), file);
    assert.deepEqual(refreshed.decisions.legacy.untouched, Object.keys(OWN).sort());
    assertRecorded(vendor);
    assertOwn(vendor);
    // Made before the record again, and refreshed with an entry that needs no package: its scripts go, and its licence,
    // which no earlier version took away, stays outside the record.
    fs.rmSync(path.join(vendor, RECORD));
    const narrowed = vendorGame(game, NARROW);
    for (const file of third.filter(file => file.endsWith('.js')))
      assert.equal(fs.existsSync(under(vendor, file)), false, file);
    assert.deepEqual(narrowed.decisions.legacy.untouched, [...Object.keys(OWN), 'robust-predicates/LICENSE'].sort());
    assert.ok(!('robust-predicates/LICENSE' in assertRecorded(vendor).files));
    assertOwn(vendor);
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

test('VG-ext a third-party package that imports files without an extension is copied with the names of the files', () => {
  const plan = planVendor(['@egret/project']);
  assert.ok(plan.files.size > 0);
  const format = [...plan.files.values()].find(file => file.endsWith('jsonc-parser/lib/esm/impl/format.js'));
  assert.ok(format, 'impl/format.js is in the plan');
  const game = temporary();
  try {
    vendorGame(game, ['@egret/project']);
    const main = fs.readFileSync(path.join(game, 'vendor', 'jsonc-parser', 'lib', 'esm', 'main.js'), 'utf8');
    assert.match(main, /from ['"]\.\/impl\/format\.js['"]/);
    assert.doesNotMatch(main, /from ['"]\.\/impl\/format['"]/);
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

// Compile in a new game outside the checkout. Only the compiler comes from here, never a game dependency.
const compiler = fileURLToPath(new URL('../../node_modules/typescript/bin/tsc', import.meta.url));
function checkGame(game, source, errors = []) {
  fs.writeFileSync(path.join(game, 'game.mts'), source);
  const run = spawnSync(process.execPath, [compiler, '--project', '.', '--pretty', 'false'], {
    cwd: game,
    encoding: 'utf8'
  });
  const report = run.stdout + run.stderr;
  assert.equal(run.status === 0, !errors.length, report);
  assert.deepEqual(
    [...report.matchAll(/error TS(\d+)/g)].map(match => Number(match[1])),
    errors,
    report
  );
}

test('VG12 --types follows the selected build offline, in NodeNext and Bundler, and refreshes with it', t => {
  const game = temporary();
  t.after(() => fs.rmSync(game, { recursive: true, force: true }));
  const vendor = path.join(game, 'vendor');
  const config = path.join(game, 'tsconfig.json');
  const generated = 'tsconfig.egret.json';
  const writeConfig = (module, moduleResolution) => {
    const text = JSON.stringify({
      extends: './vendor/' + generated,
      compilerOptions: {
        module,
        moduleResolution,
        target: 'ES2022',
        strict: true,
        skipLibCheck: false,
        types: [],
        noEmit: true,
        noUncheckedIndexedAccess: true,
        exactOptionalPropertyTypes: true
      },
      files: ['game.mts']
    });
    fs.writeFileSync(config, text);
    return text;
  };
  const flat = ['@egret/engine/play', '@egret/engine/display'];
  const original = writeConfig('NodeNext', 'NodeNext');
  const cli = spawnSync(process.execPath, [TOOL, game, ...flat, '--types', '--no-agent-kit'], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(fs.readFileSync(config, 'utf8'), original);
  const record = assertRecorded(vendor);
  assert.equal(record.arguments.types, true);
  const read = name => JSON.parse(fs.readFileSync(under(vendor, name), 'utf8'));
  const paths = () => read(generated).compilerOptions.paths;
  assert.deepEqual(Object.keys(paths()), flat);
  const local = read('types/engine/package.json').imports;
  const { imports } = JSON.parse(fs.readFileSync(new URL('../../packages/engine/package.json', import.meta.url)));
  assert.deepEqual(Object.keys(local), Object.keys(imports));
  for (const [name, target] of Object.entries(imports)) {
    assert.equal(local[name], target.types);
    assert.ok(fs.existsSync(path.join(vendor, 'types/engine', target.types)), name);
  }
  for (const pack of ['engine', 'runtime', 'contracts'])
    assert.ok(
      Object.keys(record.files).some(file => file.startsWith('types/' + pack + '/dist/')),
      pack
    );
  const runtime = 'engine/dist/web/play.js';
  const declaration = paths()[flat[0]][0].slice(2);
  assert.equal(declaration, 'types/engine/dist/web/play.d.ts');
  for (const file of [runtime, declaration]) fs.appendFileSync(under(vendor, file), '\n// stale build\n');
  const restored = vendorGame(game, flat, { types: true, agentKit: false });
  assert.deepEqual(restored.decisions.replaceChanged, [runtime, declaration]);
  assert.deepEqual(assertRecorded(vendor), record, 'one refresh restores the same build of code and declarations');
  assert.match(fs.readFileSync(under(vendor, 'SOURCE.md'), 'utf8'), /tsconfig\.egret\.json/);
  const source = `import { play } from '@egret/engine/play';
import type * as Display from '@egret/engine/display';
const game = await play({ width: 360, height: 640 });
game.rect(0, 0, 20, 20, 0xabcdef);
`;
  checkGame(game, source);
  checkGame(
    game,
    source +
      `import * as privateName from '${Object.keys(local)[0]}';
import * as other from '@egret/engine/webgl2/world3d';
game.rect('wrong', 0, 20, 20, 0);
`,
    [2307, 2307, 2345]
  );

  const next = writeConfig('ESNext', 'Bundler');
  const world = ['@egret/engine/webgl2/world3d'];
  const refreshed = vendorGame(game, world, { agentKit: false, types: true });
  assert.equal(assertRecorded(vendor).source.commit, refreshed.commit);
  assert.deepEqual(Object.keys(paths()), world);
  assert.equal(fs.readFileSync(config, 'utf8'), next);
  checkGame(
    game,
    `import { play3d } from '@egret/engine/webgl2/world3d';
const world = await play3d({ width: 800, height: 600 });
world.box(2, 2, 2, 0x123456);
`
  );
  assert.equal(fs.existsSync(path.join(game, 'node_modules')), false);
  const plain = vendorGame(game, world, { agentKit: false });
  assert.ok(plain.decisions.remove.includes(generated));
  assert.equal(fs.existsSync(path.join(vendor, 'types')), false);
  assert.equal(fs.readFileSync(config, 'utf8'), next);
  assert.ok(!listing(vendor).some(file => file.endsWith('.d.ts')));
});

test('VG13 --types respects game files and the dry run before it claims any path', t => {
  const game = temporary();
  t.after(() => fs.rmSync(game, { recursive: true, force: true }));
  const vendor = path.join(game, 'vendor');
  const options = { types: true, agentKit: false };
  const plan = vendorGame(game, NARROW, { ...options, dryRun: true });
  assert.ok(plan.decisions.create.includes('tsconfig.egret.json'));
  assert.equal(fs.existsSync(vendor), false);
  fs.mkdirSync(vendor);
  fs.writeFileSync(path.join(vendor, 'tsconfig.egret.json'), '{"compilerOptions":{}}');
  const before = digest(game);
  assert.throws(() => vendorGame(game, NARROW, options), refused('OWNED_FILES_REFUSED'));
  assert.deepEqual(digest(game), before);
});
