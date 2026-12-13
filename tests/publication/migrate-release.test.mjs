// SPDX-License-Identifier: Apache-2.0
// Verify source-bound Egret Migrate archives, portable Agent skill ZIP, CLI skill export and subpath imports.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { MIGRATE_VERSION } from '../../tools/egret-migrate/pack.mjs';
import { packMigrateRelease } from '../../tools/pack-migrate-release.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function resolveEsbuildModule() {
  if (process.env.EGRET_MIGRATE_ESBUILD) return path.resolve(process.env.EGRET_MIGRATE_ESBUILD);
  const candidates = [path.join(root, 'integrations/node_modules/esbuild'), path.join(root, 'node_modules/esbuild')];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

test('source-bound Egret Migrate packages carry unified CLI, Agent skill and subpath bridges', async t => {
  const esbuild = resolveEsbuildModule();
  if (!esbuild) {
    t.skip('esbuild module not preinstalled in local checkout; CI supplies EGRET_MIGRATE_ESBUILD');
    return;
  }
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-migrate-release-test-'));
  const commit = 'c'.repeat(40);
  try {
    const out = path.join(temp, 'out');
    const manifest = await packMigrateRelease({
      esbuild,
      version: MIGRATE_VERSION,
      sourceCommit: commit,
      out
    });
    assert.equal(manifest.version, '1.1.0');
    assert.equal(manifest.sourceCommit, commit);
    assert.equal(manifest.skillArchive.file, 'egret-migrate-skill-1.1.0.zip');
    assert.equal(sha(fs.readFileSync(path.join(out, manifest.skillArchive.file))), manifest.skillArchive.sha256);
    assert.deepEqual(
      manifest.packages.map(p => p.name),
      ['@egret/migrate', '@cnedwin/egret-migrate']
    );

    const tar = process.platform === 'win32' ? 'tar.exe' : 'tar';
    const zipBytes = fs.readFileSync(path.join(out, manifest.skillArchive.file));
    assert.equal(zipBytes.readUInt32LE(0), 0x04034b50);
    const eocdOffset = zipBytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    assert.ok(eocdOffset > 0);
    const cdCount = zipBytes.readUInt16LE(eocdOffset + 10);
    let cdOffset = zipBytes.readUInt32LE(eocdOffset + 16);
    const zipEntries = [];
    for (let i = 0; i < cdCount; i++) {
      assert.equal(zipBytes.readUInt32LE(cdOffset), 0x02014b50);
      const nameLen = zipBytes.readUInt16LE(cdOffset + 28);
      const extraLen = zipBytes.readUInt16LE(cdOffset + 30);
      const commentLen = zipBytes.readUInt16LE(cdOffset + 32);
      zipEntries.push(zipBytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen).toString('utf8'));
      cdOffset += 46 + nameLen + extraLen + commentLen;
    }
    assert.deepEqual(zipEntries, [
      'egret-migrate/LICENSE',
      'egret-migrate/NOTICE',
      'egret-migrate/README.md',
      'egret-migrate/README.zh-CN.md',
      'egret-migrate/SKILL.md',
      'egret-migrate/SKILL.zh-CN.md'
    ]);

    for (const pkg of manifest.packages) {
      assert.equal(sha(fs.readFileSync(path.join(out, pkg.file))), pkg.sha256);
      const extracted = path.join(temp, 'unpacked-' + pkg.registry, 'node_modules', ...pkg.name.split('/'));
      fs.mkdirSync(extracted, { recursive: true });
      const unpack = spawnSync(tar, ['-xf', path.join(out, pkg.file), '--strip-components', '1', '-C', extracted]);
      assert.equal(unpack.status, 0);

      const packageJson = JSON.parse(fs.readFileSync(path.join(extracted, 'package.json'), 'utf8'));
      assert.equal(packageJson.name, pkg.name);
      assert.equal(packageJson.version, '1.1.0');
      assert.equal(packageJson.dependencies, undefined);
      if (pkg.registry === 'github') {
        assert.equal(packageJson.publishConfig?.registry, 'https://npm.pkg.github.com');
      } else {
        assert.equal(packageJson.publishConfig, undefined);
      }
      // Every exported subpath names a file the archive carries.
      for (const [subpath, target] of Object.entries(packageJson.exports))
        for (const file of typeof target === 'string' ? [target] : Object.values(target))
          assert.ok(fs.existsSync(path.join(extracted, file)), subpath + ' exports missing ' + file);
      const coverage = await import(pathToFileURL(path.join(extracted, 'compat/coverage.mjs')).href);
      assert.equal(typeof coverage.checkLegacyBindings, 'function');

      // Verify CLI --version and one-command Agent skill export in the isolated package.
      const bin = path.join(extracted, 'bin.mjs');
      const ver = spawnSync(process.execPath, [bin, '--version'], { encoding: 'utf8' });
      assert.equal(ver.status, 0, ver.stderr);
      assert.equal(ver.stdout.trim(), '1.1.0');

      const lookup = spawnSync(
        process.execPath,
        [bin, 'compatibility', '--source-version', '5.2.7', '--symbol', 'eui.TextInput'],
        { encoding: 'utf8' }
      );
      assert.equal(lookup.status, 0, lookup.stderr);
      const { target, entries } = JSON.parse(lookup.stdout);
      assert.equal(target, '7.2.4');
      assert.deepEqual(entries[0].requires, ['theme', 'textInput']);
      for (const edition of ['README.md', 'README.zh-CN.md']) {
        const guide = fs.readFileSync(path.join(extracted, edition), 'utf8');
        assert.match(guide, /egret-migrate compatibility/);
        assert.match(guide, /--typescript/);
      }

      const skillsOut = path.join(temp, 'skills-' + pkg.registry);
      const exportSkill = spawnSync(process.execPath, [bin, 'skill', '--out', skillsOut], { encoding: 'utf8' });
      assert.equal(exportSkill.status, 0, exportSkill.stderr);
      assert.ok(fs.existsSync(path.join(skillsOut, 'egret-migrate/SKILL.md')));
      assert.ok(fs.existsSync(path.join(skillsOut, 'egret-migrate/SKILL.zh-CN.md')));

      // Refuses overwriting an existing skill directory.
      const duplicate = spawnSync(process.execPath, [bin, 'skill', '--out', skillsOut], { encoding: 'utf8' });
      assert.notEqual(duplicate.status, 0);

      // Verify runtime compatibility subpath modules resolve cleanly.
      const protocolMod = await import(pathToFileURL(path.join(extracted, 'compat/protocol.mjs')).href);
      const themeMod = await import(pathToFileURL(path.join(extracted, 'compat/theme-factories.mjs')).href);
      assert.equal(typeof protocolMod, 'object');
      assert.equal(typeof themeMod.registerLegacyThemeFactories, 'function');
    }

    await assert.rejects(
      () => packMigrateRelease({ esbuild, version: MIGRATE_VERSION, sourceCommit: commit, out }),
      /exists/
    );
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
