// SPDX-License-Identifier: Apache-2.0
// Usage: node tools/verify-release.mjs --version <version> [--archives <directory>] [--source-commit <sha>]
// Packs the release with the archives naming each other by file address, installs the engine, the project tools and
// the Spine package into a new project outside this checkout with npm, and imports them there. It then installs the
// five registry archives together into a second project, where each finds the others by version, and imports them
// again. With --archives it also checks that the archives in that directory, packed for publishing, hold the same files
// with the same contents: all that may differ is how one names another. It needs the network for the third-party
// dependencies.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { singleFileGuide } from './pack-single-file.mjs';
import { loadCards, caseGuide } from './egret-guide.mjs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  packRelease,
  registryArchiveName,
  registryTag,
  releaseBaseUrl,
  releaseManifest,
  RELEASE_PACKAGES
} from './pack-release.mjs';

/** The files of an archive: path to the SHA-256 of its bytes. Names longer than a header holds come as extended records. */
export function archiveFiles(file) {
  const tar = zlib.gunzipSync(fs.readFileSync(file)),
    out = new Map();
  let long;
  for (let at = 0; at + 512 <= tar.length; ) {
    const header = tar.subarray(at, at + 512);
    if (header.every(byte => byte === 0)) break;
    const text = (from, length) => {
      const part = header.subarray(from, from + length),
        end = part.indexOf(0);
      return part.subarray(0, end < 0 ? length : end).toString('utf8');
    };
    const size = parseInt(text(124, 12).trim() || '0', 8),
      type = String.fromCharCode(header[156] || 48),
      body = tar.subarray(at + 512, at + 512 + size);
    if (type === 'x') {
      const match = /\d+ path=([^\n]*)\n/.exec(body.toString('utf8'));
      if (match) long = match[1];
    } else if (type === 'L') long = body.toString('utf8').replace(/\0+$/, '');
    else {
      const prefix = text(345, 155),
        name = long ?? (prefix ? prefix + '/' : '') + text(0, 100);
      long = undefined;
      if (type === '0') out.set(name, crypto.createHash('sha256').update(body).digest('hex'));
    }
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}
const fail = message => {
  throw new Error('RELEASE_VERIFY: ' + message);
};

/** The SHA-256 of a file's bytes. */
const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/**
 * Installs `wanted` into a new project in `consumer` with npm, checks every package of the release came in at the
 * version, and imports them there.
 */
function installAndLoad(consumer, wanted, version, npm) {
  fs.mkdirSync(consumer);
  fs.writeFileSync(
    path.join(consumer, 'package.json'),
    JSON.stringify({ name: 'egret-release-consumer', version: '0.0.0', private: true, type: 'module' }) + '\n'
  );
  const install = spawnSync(npm, ['install', '--ignore-scripts', '--no-audit', '--no-fund', ...wanted], {
    cwd: consumer,
    encoding: 'utf8',
    shell: process.platform === 'win32'
  });
  if (install.status !== 0) fail('npm install failed: ' + String(install.stderr || install.error).slice(-600));
  for (const directory of RELEASE_PACKAGES) {
    const name = '@egret/' + directory;
    const installed = JSON.parse(fs.readFileSync(path.join(consumer, 'node_modules', name, 'package.json'), 'utf8'));
    const entry = path.join(consumer, 'node_modules', name, 'llms.txt');
    if (!fs.existsSync(entry)) fail('Missing guide in ' + name);
    if (installed.version !== version || 'private' in installed) fail(name + ' was installed as ' + installed.version);
  }
  fs.writeFileSync(
    path.join(consumer, 'check.mjs'),
    [
      "import * as egret from '@egret/engine';",
      "import { createBrowserGame } from '@egret/engine/web/game';",
      "import * as project from '@egret/project';",
      "import * as spine from '@egret/spine';",
      'const sprite = new egret.Sprite(); sprite.graphics.beginFill(0xff0000).drawCircle(0, 0, 10);',
      'const bounds = sprite.getBounds();',
      "if (typeof egret.createEngine !== 'function' || typeof createBrowserGame !== 'function' || bounds.width !== 20) throw new Error('the engine did not load as expected');",
      "if (Object.keys(project).length === 0 || Object.keys(spine).length === 0) throw new Error('a package exports nothing');",
      "console.log('loaded ' + Object.keys(egret).length + ' engine exports');"
    ].join('\n') + '\n'
  );
  const check = spawnSync(process.execPath, ['check.mjs'], { cwd: consumer, encoding: 'utf8' });
  if (check.status !== 0) fail('the installed packages did not load: ' + String(check.stderr).slice(-600));
  return check.stdout.trim();
}

/** Compare the installed copy with every reviewed card. Never execute a game's project files. */
function verifyAgentTools(consumer, version, commit) {
  const tools = path.join(consumer, 'node_modules');
  const guide = path.join(tools, '@egret/guide');
  const entry = digest(path.join(guide, 'llms.txt'));
  const installed = fs.readFileSync(path.join(guide, 'llms.txt'), 'utf8');
  assert.equal(installed, singleFileGuide(undefined, commit).bytes.toString('utf8'));
  const source = fs.readFileSync(new URL('../llms.txt', import.meta.url), 'utf8');
  for (const [, target] of source.matchAll(/\]\((guide\/cards\/[^)\n]+)\)/g))
    assert.ok(
      installed.includes('](https://github.com/cnedwin/Egret_rebuild/blob/' + commit + '/' + target + ')'),
      target
    );
  assert.deepEqual(loadCards(path.join(tools, 'create-egret/guide')), loadCards());
  for (const name of [...RELEASE_PACKAGES.map(dir => '@egret/' + dir), 'create-egret'])
    assert.equal(digest(path.join(tools, name, 'llms.txt')), entry, name);
  const check = (cwd, script, ...args) => {
    const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return result.stdout.trim();
  };
  const cli = path.join(guide, 'tools/guide-cli.mjs');
  assert.equal(check(consumer, cli, '--version'), version);
  const engine = path.join(tools, '@egret/engine');
  assert.deepEqual(loadCards(path.join(engine, 'guide')), loadCards());
  assert.match(check(consumer, path.join(engine, 'tools/guide-cli.mjs'), '触屏按钮'), /play-touch-button/);
  assert.deepEqual(loadCards(path.join(guide, 'guide')), loadCards());
  assert.equal(check(consumer, cli, '--case', 'cloudlight-watch'), caseGuide('cloudlight-watch').trim());
  for (const kind of ['2d', '3d']) {
    check(consumer, path.join(tools, 'create-egret/tools/create.mjs'), kind, ...(kind === '3d' ? ['--3d'] : []));
    const game = path.join(consumer, kind);
    const local = '.egret/tools/guide-cli.mjs';
    assert.equal(digest(path.join(game, 'llms.txt')), entry);
    assert.equal(digest(path.join(game, '.egret/llms.txt')), entry);
    assert.deepEqual(loadCards(path.join(game, '.egret/guide')), loadCards());
    assert.match(check(game, local, 'game.touchButton'), /play-touch-button/);
    assert.match(check(game, local, '首次操作'), /first-playable-world/);
  }
}

export function verifyRelease({ version, archives, sourceCommit, npm = 'npm' }) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-release-check-')),
    local = path.join(work, 'archives');
  try {
    const record = packRelease({ version, sourceCommit, out: local, baseUrl: pathToFileURL(local).href + '/', npm });
    if (record.packages.length !== RELEASE_PACKAGES.length || record.registry.length !== RELEASE_PACKAGES.length)
      fail('expected ' + RELEASE_PACKAGES.length + ' archives of each kind');
    if (archives !== undefined) {
      const published = JSON.parse(fs.readFileSync(path.join(archives, 'release.json'), 'utf8'));
      if (published.version !== version || published.baseUrl !== releaseBaseUrl(version))
        fail('release.json is for ' + published.version + ' at ' + published.baseUrl);
      assert.equal(published.guideCommit, record.guideCommit);
      assert.deepEqual(
        published.agentTools.map(row => row.name),
        record.agentTools.map(row => row.name)
      );
      for (const item of record.agentTools) {
        const row = published.agentTools.find(other => other.name === item.name);
        assert.equal(row.file, item.file);
        assert.equal(row.tag, item.tag);
        assert.equal(row.sha256, digest(path.join(archives, item.file)));
        assert.deepEqual(archiveFiles(path.join(archives, item.file)), archiveFiles(path.join(local, item.file)));
      }
      const names = new Set(record.packages.map(item => item.name));
      for (const [kind, baseUrl] of [
        ['packages', published.baseUrl],
        ['registry', null]
      ])
        for (const item of record.packages) {
          const file = kind === 'packages' ? item.file : registryArchiveName(item.name, version);
          const mine = archiveFiles(path.join(local, item.file)),
            theirs = archiveFiles(path.join(archives, file));
          // The installed rehearsal uses file: dependencies. Check the actual publication manifest before comparing the rest.
          const directory = item.name.slice('@egret/'.length);
          const source = JSON.parse(
            fs.readFileSync(new URL('../packages/' + directory + '/package.json', import.meta.url), 'utf8')
          );
          const manifest = releaseManifest(source, version, baseUrl, names);
          const expected = crypto
            .createHash('sha256')
            .update(JSON.stringify(manifest, null, 2) + '\n')
            .digest('hex');
          if (theirs.get('package/package.json') !== expected) fail(file + ' has the wrong publication manifest');
          mine.delete('package/package.json');
          theirs.delete('package/package.json');
          if (JSON.stringify([...mine]) !== JSON.stringify([...theirs]))
            fail(file + ' differs from the archive that was installed, beyond its manifest');
          const row = (published[kind] ?? []).find(entry => entry.name === item.name);
          if (!row || row.file !== file || row.sha256 !== digest(path.join(archives, file)))
            fail('release.json does not record ' + file + ' as it is');
          if (kind === 'registry' && row.tag !== registryTag(version)) fail(file + ' is recorded for the wrong tag');
        }
    }
    const loaded = installAndLoad(
      path.join(work, 'consumer'),
      ['@egret/engine', '@egret/project', '@egret/spine'].map(
        name => record.packages.find(item => item.name === name).install
      ),
      version,
      npm
    );
    // The registry archives name each other by version alone: installed together, each finds the others among them.
    installAndLoad(
      path.join(work, 'registry-consumer'),
      [...record.registry, ...record.agentTools].map(item => path.join(local, item.file)),
      version,
      npm
    );
    verifyAgentTools(path.join(work, 'registry-consumer'), version, record.guideCommit);
    return { version, packages: [...record.packages, ...record.agentTools].map(item => item.name), loaded };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = {},
    args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 2) {
    const key = { '--version': 'version', '--archives': 'archives', '--source-commit': 'sourceCommit' }[args[i]];
    if (key === undefined || args[i + 1] === undefined || key in options)
      throw new TypeError(
        'Usage: node tools/verify-release.mjs --version <version> [--archives <directory>] [--source-commit <sha>]'
      );
    options[key] = args[i + 1];
  }
  if (options.version === undefined)
    throw new TypeError(
      'Usage: node tools/verify-release.mjs --version <version> [--archives <directory>] [--source-commit <sha>]'
    );
  if (options.archives !== undefined) options.archives = path.resolve(options.archives);
  const result = verifyRelease(options);
  console.log(
    'Release ' + result.version + ' installs and loads: ' + result.packages.join(', ') + '; ' + result.loaded + '.'
  );
}
