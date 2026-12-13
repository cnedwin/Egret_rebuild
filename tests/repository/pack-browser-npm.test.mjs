// SPDX-License-Identifier: Apache-2.0
// Keep the bytes and notices tied to the authenticated browser archive, even when two releases use identical names.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { packBrowserNpm } from '../../tools/pack-browser-npm.mjs';
import { singleFileGuide } from '../../tools/pack-single-file.mjs';
import { releaseBaseUrl } from '../../tools/pack-release.mjs';
import { archiveManifest, checkBrowserRelease } from '../../tools/publish-registry.mjs';
import { archiveFiles } from '../../tools/verify-release.mjs';

const sha = content => createHash('sha256').update(content).digest('hex');
const row = (file, content) => ({ file, bytes: Buffer.byteLength(content), sha256: sha(content) });

test('a guide from exported sources requires a full revision and exact local link targets', t => {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'egret-guide-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const revision = 'ba'.repeat(20);
  const entry = path.join(dir, 'llms.txt');
  fs.writeFileSync(path.join(dir, 'Guide.md'), '# Start\n');
  fs.writeFileSync(entry, '[Open](Guide.md#start) [Outside](https://example.org/)\n');
  for (const invalid of [undefined, 'main', revision.slice(0, 7), '../' + revision])
    assert.throws(() => singleFileGuide(dir, invalid), { code: 'SINGLE_FILE_GUIDE' });
  const guide = singleFileGuide(dir, revision);
  assert.equal(guide.sourceCommit, revision);
  assert.equal(
    guide.bytes.toString(),
    '[Open](https://github.com/cnedwin/Egret_rebuild/blob/' +
      revision +
      '/Guide.md#start) [Outside](https://example.org/)\n'
  );
  for (const invalid of ['guide.md', 'missing.md', '../Guide.md', '%2E%2E/Guide.md', '/Guide.md']) {
    fs.writeFileSync(entry, '[Open](' + invalid + ')\n');
    assert.throws(() => singleFileGuide(dir, revision), TypeError);
  }
});

test('browser npm packages contain their own scripts and the notices from the verified release ZIP', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'egret browser pack '));
  try {
    const release = path.join(root, 'release');
    const input = path.join(root, 'input');
    const out = path.join(root, 'out');
    fs.mkdirSync(input);
    fs.mkdirSync(release);
    const version = '7.0.2';
    const checkout = fs.existsSync(new URL('../../.git', import.meta.url));
    const { sourceCommit, bytes: guide } = singleFileGuide(undefined, checkout ? undefined : 'ba'.repeat(20));
    if (checkout) {
      const head = spawnSync('git', ['rev-parse', 'HEAD'], {
        cwd: new URL('../../', import.meta.url),
        encoding: 'utf8'
      });
      assert.equal(sourceCommit, head.stdout.trim());
      assert.throws(() => singleFileGuide(undefined, '0'.repeat(40)), { code: 'SINGLE_FILE_GUIDE' });
    }
    const base = 'https://github.com/cnedwin/Egret_rebuild/blob/' + sourceCommit + '/';
    const entry = fs.readFileSync(new URL('../../llms.txt', import.meta.url), 'utf8');
    const links = text => [...text.matchAll(/\]\(([^)]+)\)/g)].map(match => match[1]);
    const expectedLinks = links(entry).map(link => base + link);
    assert.ok(expectedLinks.length > 0);
    assert.deepEqual(links(guide.toString()), expectedLinks);
    assert.ok(guide.includes(base + 'llms.txt'));
    assert.ok(!guide.includes('/blob/main/'));
    assert.ok(guide.includes('https://cnedwin.github.io/PortedGamesEgret/'));
    const scripts = ['egret2d.js', 'egret2d.mjs', 'egret3d.js', 'egret3d.mjs'];
    const declarations = ['egret2d.d.ts', 'egret2d.ambient.d.ts', 'egret3d.d.ts', 'egret3d.ambient.d.ts'];
    const extras = ['llms.txt', 'LICENSE', 'NOTICE', 'robust-predicates.LICENSE'];
    const members = Object.fromEntries(scripts.map(s => [s, '/*! Egret engine ' + version + ', ' + s + ' */\n']));
    for (const dts of declarations) members[dts] = '// declarations ' + dts + '\n';
    for (const file of extras) members[file] = 'Original release ' + file + '\n';
    members['llms.txt'] = guide;
    const report = {
      version,
      guide: { sourceCommit, ...row('llms.txt', guide) },
      files: Object.fromEntries(scripts.map(s => [s, row(s, members[s])])),
      types: Object.fromEntries(declarations.map(d => [d, row(d, members[d])]))
    };
    const zip = path.join(release, 'egret-browser.zip');
    const index = path.join(release, 'release.json');
    function writeInputs() {
      members['report.json'] = JSON.stringify(report);
      for (const [name, bytes] of Object.entries(members)) fs.writeFileSync(path.join(input, name), bytes);
      const names = Object.keys(members);
      fs.rmSync(zip, { force: true });
      const zipped =
        process.platform === 'win32'
          ? spawnSync('tar.exe', ['-acf', zip, ...names], { cwd: input })
          : spawnSync('zip', ['-q', zip, ...names], { cwd: input });
      assert.equal(zipped.status, 0, zipped.stderr?.toString() ?? String(zipped.error));
      const manifest = {
        version,
        baseUrl: releaseBaseUrl(version),
        sourceCommit,
        assets: [...scripts.map(s => row(s, members[s])), row('egret-browser.zip', fs.readFileSync(zip))]
      };
      fs.writeFileSync(index, JSON.stringify(manifest));
      return sha(fs.readFileSync(index));
    }
    const digest = writeInputs();
    // A loose file and an alternate directory must never replace the authenticated copy of a licence.
    fs.writeFileSync(path.join(release, 'NOTICE'), 'other release');
    assert.throws(() => packBrowserNpm({ release, out, manifestSha256: '0'.repeat(64) }), /release.json SHA-256/);
    const original = fs.readFileSync(zip);
    fs.appendFileSync(zip, 'stale');
    assert.throws(() => packBrowserNpm({ release, out, manifestSha256: digest }), /egret-browser.zip size/);
    assert(!fs.existsSync(out));
    fs.writeFileSync(zip, original);

    const result = packBrowserNpm({ release, out, manifestSha256: 'sha256:' + digest });
    assert.equal(result.sourceCommit, sourceCommit);
    assert.equal(result.manifestSha256, digest);
    assert.equal(result.browserZipSha256, sha(original));
    assert.deepEqual(
      result.packages.map(p => p.name),
      ['@egret/2d', '@egret/3d']
    );
    for (const product of result.packages) {
      const bundle = product.name.replace('@egret/', 'egret');
      const classic = bundle + '.js';
      const module = bundle + '.mjs';
      const types = bundle + '.d.ts';
      const ambient = bundle + '.ambient.d.ts';
      const file = path.join(out, product.file);
      assert.equal(product.sha256, sha(fs.readFileSync(file)));
      assert.equal(product.integrity, 'sha512-' + createHash('sha512').update(fs.readFileSync(file)).digest('base64'));
      const manifest = archiveManifest(file);
      assert.equal(manifest.name, product.name);
      assert.equal(manifest.version, version);
      assert.equal(manifest.types, './' + types);
      assert.deepEqual(manifest.exports['.'], { types: './' + types, import: './' + module });
      assert.deepEqual(manifest.exports['./' + module], { types: './' + types, import: './' + module });
      assert.equal(manifest.exports['./' + classic], './' + classic);
      assert.equal(manifest.unpkg, './' + classic);
      assert.equal(manifest.jsdelivr, './' + classic);
      assert.equal(manifest.dependencies, undefined);
      const files = archiveFiles(file);
      const expected = [classic, module, types, ambient, ...extras, 'README.md', 'README.zh-CN.md', 'package.json']
        .map(s => 'package/' + s)
        .sort();
      assert.deepEqual([...files.keys()].sort(), expected);
      for (const member of [classic, module, types, ambient, ...extras])
        assert.equal(files.get('package/' + member), sha(members[member]));
    }
    // What publishes them holds each package to browser-npm.json, and that to the release it was made from.
    assert.deepEqual(
      checkBrowserRelease(release, out).map(item => item.name + '@' + item.version + ' ' + item.tag),
      ['@egret/2d@' + version + ' latest', '@egret/3d@' + version + ' latest']
    );
    const flat = path.join(out, result.packages[0].file);
    const packed = fs.readFileSync(flat);
    fs.appendFileSync(flat, 'changed');
    assert.throws(() => checkBrowserRelease(release, out), { code: 'BROWSER_DIGEST' });
    fs.writeFileSync(flat, packed);
    checkBrowserRelease(release, out);
    assert.throws(() => packBrowserNpm({ release, out, manifestSha256: digest }), /already exists/);
    const collectionDir = path.join(root, 'github');
    const collection = packBrowserNpm({ release, out: collectionDir, manifestSha256: digest, target: 'github' });
    assert.deepEqual(
      collection.packages.map(p => p.name),
      ['@cnedwin/egret-browser']
    );
    assert.equal(collection.sourceCommit, result.sourceCommit);
    // The GitHub collection is not one of the npm packages.
    assert.throws(() => checkBrowserRelease(release, collectionDir), { code: 'BROWSER_PACKAGES' });
    assert.equal(collection.browserZipSha256, result.browserZipSha256);
    const item = collection.packages[0];
    assert.equal(item.file, 'cnedwin-egret-browser-' + version + '.tgz');
    const tgz = path.join(collectionDir, item.file);
    const all = archiveManifest(tgz);
    assert.equal(all.version, version);
    assert.equal(all.name, '@cnedwin/egret-browser');
    assert.equal(all.publishConfig.registry, 'https://npm.pkg.github.com');
    assert.equal(all.repository.url, 'git+https://github.com/cnedwin/Egret_rebuild.git');
    assert.equal(all.dependencies, undefined);
    assert.equal(all.types, './egret2d.d.ts');
    assert.deepEqual(all.exports['.'], { types: './egret2d.d.ts', import: './egret2d.mjs' });
    assert.deepEqual(all.exports['./2d'], all.exports['.']);
    assert.deepEqual(all.exports['./3d'], { types: './egret3d.d.ts', import: './egret3d.mjs' });
    assert.deepEqual(all.exports['./egret2d.mjs'], { types: './egret2d.d.ts', import: './egret2d.mjs' });
    assert.deepEqual(all.exports['./egret3d.mjs'], { types: './egret3d.d.ts', import: './egret3d.mjs' });
    assert.equal(all.exports['./egret2d.js'], './egret2d.js');
    assert.equal(all.exports['./egret3d.js'], './egret3d.js');
    assert.equal(all.unpkg, undefined);
    assert.equal(all.jsdelivr, undefined);
    const collectionFiles = archiveFiles(tgz);
    const expectedCollection = [...scripts, ...declarations, ...extras, 'README.md', 'README.zh-CN.md', 'package.json'];
    assert.deepEqual([...collectionFiles.keys()].sort(), expectedCollection.map(n => 'package/' + n).sort());
    for (const f of [...scripts, ...declarations, ...extras])
      assert.equal(collectionFiles.get('package/' + f), sha(members[f]));
    for (const doc of ['README.md', 'README.zh-CN.md']) {
      assert.equal(
        collectionFiles.get('package/' + doc),
        sha(fs.readFileSync(new URL('../../tools/github-browser-distribution/' + doc, import.meta.url)))
      );
    }
    assert.throws(
      () => packBrowserNpm({ release, out: collectionDir, manifestSha256: digest, target: 'wrong' }),
      /Unknown package target/
    );
    // Matching ZIP and manifest digests cannot compensate for a guide from a different build.
    const badOut = path.join(root, 'failed');
    report.guide.sourceCommit = '0'.repeat(40);
    assert.throws(() => packBrowserNpm({ release, out: badOut, manifestSha256: writeInputs() }), /llms.txt source/);
    report.guide.sourceCommit = sourceCommit;
    members['llms.txt'] = Buffer.from(guide);
    members['llms.txt'][0] ^= 1;
    assert.throws(() => packBrowserNpm({ release, out: badOut, manifestSha256: writeInputs() }), /llms.txt SHA-256/);
    assert(!fs.existsSync(badOut));

    // Older authenticated ZIPs have no guide record. Keep their original bytes even if they contain relative links.
    delete report.guide;
    members['llms.txt'] = 'Original [documentation](DOCUMENTATION.md)\n';
    const legacy = path.join(root, 'legacy');
    const old = packBrowserNpm({ release, out: legacy, manifestSha256: writeInputs(), target: 'github' });
    const oldFiles = archiveFiles(path.join(legacy, old.packages[0].file));
    assert.equal(oldFiles.get('package/llms.txt'), sha(members['llms.txt']));

    report.files['egret3d.js'].sha256 = '0'.repeat(64);
    assert.throws(() => packBrowserNpm({ release, out: badOut, manifestSha256: writeInputs() }), /egret3d.js SHA-256/);
    assert(!fs.existsSync(badOut));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
