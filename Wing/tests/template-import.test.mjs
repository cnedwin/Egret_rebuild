// SPDX-License-Identifier: Apache-2.0
// The importer of official templates (`scripts/templates/import-template.mjs`), run on a small staged game into a
// folder that stands in for the repository: a dry run that writes nothing, an import that writes the template's text
// through the canonical writer with its Chinese and English designs, its guide, its new id and its declarations, an
// import again that replaces the first, and a game that names the machine it was made on refused.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const wingDir = path.resolve(import.meta.dirname, '..');
const repoRoot = path.resolve(wingDir, '..');
const importer = path.join(wingDir, 'scripts', 'templates', 'import-template.mjs');
const ID = 'test-lanterns';

function tempDir(t, name) {
  // The canonical writer refuses a root whose path is not its own physical path, as a temporary folder may be.
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  return dir;
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

/** Every file under `dir` with the hash of its bytes, to tell whether anything was written. */
function snapshotOf(dir) {
  const found = {};
  const walk = rel => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const name = path.posix.join(rel, entry.name);
      if (entry.isDirectory()) walk(name);
      else
        found[name] = crypto
          .createHash('sha256')
          .update(fs.readFileSync(path.join(dir, name)))
          .digest('hex');
    }
  };
  walk('');
  return found;
}

/**
 * A folder standing in for the repository: the canonical writer, a skeleton, a contributions file that declares a
 * file of another template and a file the template had before, and that earlier file.
 */
function standInRepo(t) {
  const repo = tempDir(t, 'template-repo');
  for (const file of ['tools/write-repository-text.mjs', 'tools/lib/file-identity.mjs']) {
    write(path.join(repo, file), fs.readFileSync(path.join(repoRoot, file)));
  }
  fs.mkdirSync(path.join(repo, 'Wing', 'server', 'skeletons', 'cardbattle'), { recursive: true });
  write(path.join(repo, 'Wing', 'games', ID, 'src', 'stale.ts'), 'export const stale = true;\n');
  write(
    path.join(repo, 'contributions', 'egret-wing.json'),
    `${JSON.stringify(
      {
        schemaVersion: 1,
        files: [
          { path: '.github/workflows/wing.yml', originRole: 'workflow' },
          { path: 'Wing/games/other/wing.project.json', originRole: 'another template' },
          { path: `Wing/games/${ID}/src/stale.ts`, originRole: 'the template before' },
          { path: 'Wing/server/index.mjs', originRole: 'server' }
        ],
        documents: [
          { en: 'Wing/README.md', zh: 'Wing/README.zh-CN.md' },
          { en: `Wing/games/${ID}/GUIDE.md`, zh: `Wing/games/${ID}/GUIDE.zh-CN.md` }
        ]
      },
      null,
      2
    )}\n`
  );
  return repo;
}

/** A game as Wing's studio left it, staged with its guides and a config beside it. */
function stagedGame(t, { personal = false, englishDesign = true } = {}) {
  const work = tempDir(t, 'template-work');
  const stage = path.join(work, 'stage');
  // As an agent writes on Windows: a byte order mark and CRLF line ends.
  write(
    path.join(stage, 'wing.project.json'),
    `\uFEFF${JSON.stringify({
      id: 'studio-ab12',
      title: '灯下试炼',
      mode: '2d',
      skeleton: 'cardbattle',
      forkedFrom: 'studio-ab12',
      isTemplate: false,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-02T10:00:00.000Z',
      revision: 4
    })}`
  );
  write(path.join(stage, 'design.md'), '# 灯下试炼\r\n\r\n## 玩法\r\n\r\n点灯出牌。\r\n');
  write(path.join(stage, 'tables.json'), '{ "cards": [{ "id": "lamp", "zh": "灯", "en": "Lamp" }] }');
  write(
    path.join(stage, 'slots.json'),
    JSON.stringify({ slots: [{ id: 'hero', url: '/games-live/studio-ab12/assets/hero.png' }] })
  );
  const where = personal ? ['C:', 'Users', 'someone', 'games'].join('\\') : 'assets';
  write(path.join(stage, 'src', 'main.ts'), `export const where = ${JSON.stringify(where)};\n`);
  write(path.join(stage, 'tests', 'rules.test.ts'), "import test from 'node:test';\n");
  // Bytes that are not text are copied as they are, CR and LF included.
  write(path.join(stage, 'assets', 'hero.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]));
  write(path.join(stage, '.wing', 'shots', '1-opening.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 9]));
  write(path.join(stage, '.wing', 'shots', '2-playing.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 8]));
  // What Wing kept of its builds, the pictures and clips taken while they ran, and what the agent installed, stay
  // behind.
  write(path.join(stage, '.wing', 'health.json'), '{}');
  write(path.join(stage, '.wing', 'film', 'build-0001-made', 'p', '0001.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  write(path.join(stage, '.wing', 'film', 'build-0001-made', 'c', 'step-1.webm'), Buffer.from([0x1a, 0x45, 0xdf]));
  write(path.join(stage, 'node_modules', 'left', 'index.js'), 'module.exports = 1;\n');
  const guides = path.join(work, 'guides', ID);
  if (englishDesign)
    write(path.join(guides, 'design.md'), '# Trial Under the Lamp\n\n## Play\n\nLight a lamp to play a card.\n');
  write(path.join(guides, 'GUIDE.md'), '# Test Lanterns\n\nA guide.\n');
  write(path.join(guides, 'GUIDE.zh-CN.md'), '# 测试灯笼\n\n导读。\n');
  const config = path.join(work, 'config.json');
  write(
    config,
    JSON.stringify({
      source: 'stage',
      id: ID,
      name: 'Test Lanterns',
      exampleOf: 'cardbattle',
      date: '2026-12-08T00:00:00.000Z',
      wow: { zh: '五盏灯一起亮起。', en: 'Five lamps light at once.' },
      shots: ['1-opening.png', '2-playing.png', '7-language.png'],
      omit: ['skeleton'],
      role: 'A test template game.',
      guideRole: 'A test guide.',
      designRole: 'A test translation.'
    })
  );
  return { work, stage, config };
}

function runImporter(args) {
  const result = spawnSync(process.execPath, [importer, ...args], { encoding: 'utf8' });
  return { status: result.status, out: result.stdout, err: result.stderr };
}

test('a dry run of the importer says what it would write and writes nothing', t => {
  const repo = standInRepo(t);
  const { config } = stagedGame(t);
  const before = snapshotOf(repo);
  const run = runImporter(['--config', config, '--repo', repo, '--dry-run']);
  assert.equal(run.status, 0, run.err);
  assert.match(run.out, /would import 12 files into Wing\/games\/test-lanterns \(replacing the template there\)/);
  assert.match(run.out, /warning: the picture \.wing\/shots\/7-language\.png is not in the staged game/);
  assert.match(run.out, /1 declared before, 12 after/);
  assert.match(run.out, / text Wing\/games\/test-lanterns\/design\.zh-CN\.md/);
  assert.match(run.out, / copy Wing\/games\/test-lanterns\/assets\/hero\.png/);
  assert.doesNotMatch(run.out, /health\.json|node_modules|\.wing\/film/);
  assert.deepEqual(snapshotOf(repo), before);
});

test('the importer writes the template through the canonical writer and declares it; again, it replaces it', t => {
  const repo = standInRepo(t);
  const { stage, config } = stagedGame(t);
  const run = runImporter(['--config', config, '--repo', repo]);
  assert.equal(run.status, 0, run.err);
  const dir = path.join(repo, 'Wing', 'games', ID);
  const read = name => fs.readFileSync(path.join(dir, name), 'utf8');

  // The studio's Chinese design is the Chinese edition; the English one is the design.md.
  assert.equal(read('design.zh-CN.md'), '# 灯下试炼\n\n## 玩法\n\n点灯出牌。\n');
  assert.equal(read('design.md'), '# Trial Under the Lamp\n\n## Play\n\nLight a lamp to play a card.\n');
  assert.equal(read('GUIDE.zh-CN.md'), '# 测试灯笼\n\n导读。\n');
  // Its description: the template's id, kind and wow moment, without the history of its build.
  const metaText = read('wing.project.json');
  assert.doesNotMatch(metaText, /^\uFEFF|\r/);
  const meta = JSON.parse(metaText);
  assert.equal(meta.id, ID);
  assert.equal(meta.exampleOf, 'cardbattle');
  assert.deepEqual(meta.wow, { zh: '五盏灯一起亮起。', en: 'Five lamps light at once.' });
  assert.equal(meta.createdAt, '2026-12-08T00:00:00.000Z');
  assert.equal(meta.updatedAt, '2026-12-08T00:00:00.000Z');
  assert.equal(meta.revision, 4);
  for (const gone of ['forkedFrom', 'isTemplate', 'skeleton']) assert.equal(gone in meta, false, gone);
  // Its files are reached at its new id; its pictures are copied byte for byte; text ends with one newline.
  assert.equal(JSON.parse(read('slots.json')).slots[0].url, `/games-live/${ID}/assets/hero.png`);
  assert.ok(read('tables.json').endsWith('}\n'));
  assert.deepEqual(
    fs.readFileSync(path.join(dir, 'assets', 'hero.png')),
    fs.readFileSync(path.join(stage, 'assets', 'hero.png'))
  );
  assert.ok(fs.existsSync(path.join(dir, '.wing', 'shots', '2-playing.png')));
  for (const left of ['.wing/health.json', '.wing/film', 'node_modules', 'src/stale.ts']) {
    assert.equal(fs.existsSync(path.join(dir, left)), false, left);
  }

  // Every file declared once, in order, with its role; its two reading documents as pairs.
  const doc = JSON.parse(fs.readFileSync(path.join(repo, 'contributions', 'egret-wing.json'), 'utf8'));
  const paths = doc.files.map(entry => entry.path);
  assert.deepEqual(paths, [...paths].sort());
  const own = doc.files.filter(entry => entry.path.startsWith(`Wing/games/${ID}/`));
  assert.deepEqual(
    own.map(entry => entry.path.slice(`Wing/games/${ID}/`.length)),
    [
      '.wing/shots/1-opening.png',
      '.wing/shots/2-playing.png',
      'GUIDE.md',
      'GUIDE.zh-CN.md',
      'assets/hero.png',
      'design.md',
      'design.zh-CN.md',
      'slots.json',
      'src/main.ts',
      'tables.json',
      'tests/rules.test.ts',
      'wing.project.json'
    ].sort()
  );
  const role = name => own.find(entry => entry.path.endsWith(`/${name}`)).originRole;
  assert.equal(role('GUIDE.md'), 'A test guide.');
  assert.equal(role('design.md'), 'A test translation.');
  assert.equal(role('design.zh-CN.md'), 'A test template game.');
  assert.ok(paths.includes('Wing/games/other/wing.project.json'));
  assert.deepEqual(
    doc.documents.filter(pair => pair.en.startsWith(`Wing/games/${ID}/`)),
    [
      { en: `Wing/games/${ID}/GUIDE.md`, zh: `Wing/games/${ID}/GUIDE.zh-CN.md` },
      { en: `Wing/games/${ID}/design.md`, zh: `Wing/games/${ID}/design.zh-CN.md` }
    ]
  );

  // Imported again, the template and its declarations come out the same.
  const first = snapshotOf(repo);
  assert.equal(runImporter(['--config', config, '--repo', repo]).status, 0);
  assert.deepEqual(snapshotOf(repo), first);
});

test('a game that names the machine it was made on, or has no English design, is refused and nothing is written', t => {
  const repo = standInRepo(t);
  const { config } = stagedGame(t, { personal: true, englishDesign: false });
  const before = snapshotOf(repo);
  const run = runImporter(['--config', config, '--repo', repo]);
  assert.equal(run.status, 1);
  assert.match(run.err, /src\/main\.ts names a path of the machine it was made on/);
  assert.match(run.err, /design\.md is not in /);
  assert.deepEqual(snapshotOf(repo), before);
  // A config without what a template needs is refused before anything is read.
  fs.writeFileSync(config, JSON.stringify({ id: 'Not A Slug', source: 'stage' }));
  const bad = runImporter(['--config', config, '--repo', repo, '--dry-run']);
  assert.equal(bad.status, 1);
  assert.match(bad.err, /id must be a lowercase slug.*name is missing.*wow needs both zh and en/);
});
