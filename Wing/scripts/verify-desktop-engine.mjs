// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const wing = path.resolve(import.meta.dirname, '..');
const legal = ['LICENSE', 'NOTICE', 'robust-predicates.LICENSE'];

/** Compare the files used by the editor, exports and built theater with the Studio build receipt. */
export function verifyDesktopEngine(root, version, installed = false) {
  const read = name => fs.readFileSync(path.join(root, name));
  const receipt = JSON.parse(fs.readFileSync(path.join(wing, 'vendor/studio-engine.json')));
  assert.equal(receipt.version, version);
  assert.equal(receipt.profile, 'studio');
  assert.match(receipt.sourceCommit, /^[0-9a-f]{40}$/);
  if (installed) assert.deepEqual(JSON.parse(read('vendor/studio-engine.json')), receipt);

  function check(relative, name) {
    const data = read(relative);
    assert.ok(data.length > 0, relative);
    assert.equal(createHash('sha256').update(data).digest('hex'), receipt.sha256[name], relative);
  }

  for (const base of ['egret2d', 'egret3d']) {
    const dir = 'vendor/' + base + '/';
    const pkg = JSON.parse(read(dir + 'package.json'));
    assert.equal(pkg.name, '@egret/' + base.slice(5));
    assert.equal(pkg.version, version);
    for (const ext of ['.js', '.mjs', '.d.ts', '.ambient.d.ts']) {
      const name = base + ext;
      check(dir + name, name);
      if (ext === '.js' || ext === '.mjs') {
        check('public/vendor/egret/' + name, name);
        if (installed) check('dist/vendor/egret/' + name, name);
      }
    }
    check(dir + 'llms.txt', 'llms.txt');
    if (installed) for (const name of legal) check(dir + name, name);
  }
  check('public/vendor/egret/llms.txt', 'llms.txt');
  // Vite emits the checkout's legal originals into dist; packaging makes the offline copies from that build.
  const built = installed || fs.existsSync(path.join(root, 'dist/index.html'));
  for (const name of legal) {
    if (!installed) {
      const original = name === 'robust-predicates.LICENSE' ? 'third-party/robust-predicates-3.0.3.LICENSE' : name;
      check('../' + original, name);
    }
    if (built) check('dist/vendor/egret/' + name, name);
    if (installed) check('public/vendor/egret/' + name, name);
  }
  if (built) {
    check('dist/vendor/egret/llms.txt', 'llms.txt');
    const spine = fs.readFileSync(path.join(wing, '../third-party/spine-core-4.3.13.LICENSE'));
    assert.ok(read('dist/vendor/spine/LICENSE').equals(spine), 'dist/vendor/spine/LICENSE');
    if (installed) assert.ok(read('public/vendor/spine/LICENSE').equals(spine), 'public/vendor/spine/LICENSE');
  }
  if (installed) {
    for (const name of ['server/project-types/egret7-wing.d.ts', 'public/runtime/wing-sdk.mjs']) {
      assert.ok(read(name).equals(fs.readFileSync(path.join(wing, name))), name);
    }
    assert.ok(read('dist/runtime/wing-sdk.mjs').equals(read('public/runtime/wing-sdk.mjs')));
  }
  return receipt.sourceCommit;
}

const repository = 'cnedwin/Egret_rebuild';
const api = 'https://api.github.com/repos/' + repository;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

async function githubJson(relative, optional = false) {
  // Use the job's token only on the GitHub API origin. Release asset requests can redirect to storage.
  const headers = { Accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_ACTIONS === 'true' && process.env.GH_TOKEN)
    headers.Authorization = 'Bearer ' + process.env.GH_TOKEN;
  const response = await fetch(api + relative, { headers });
  if (optional && response.status === 404) return null;
  assert.equal(response.status, 200, relative + ' HTTP ' + response.status);
  return response.json();
}

async function verifyTag(tag, commit) {
  assert.match(commit, /^[a-f0-9]{40}$/);
  const ref = await githubJson('/git/ref/tags/' + tag);
  assert.equal(ref.ref, 'refs/tags/' + tag);
  let object = ref.object;
  const seen = new Set();
  while (object.type === 'tag') {
    assert.match(object.sha, /^[a-f0-9]{40}$/);
    assert.ok(!seen.has(object.sha), 'Cyclic annotated tag');
    seen.add(object.sha);
    object = (await githubJson('/git/tags/' + object.sha)).object;
  }
  assert.equal(object.type, 'commit', tag);
  assert.equal(object.sha, commit, tag);
}

function releaseAsset(release, name) {
  assert.ok(!release.draft && !release.prerelease, release.tag_name);
  const matches = release.assets.filter(asset => asset.name === name);
  assert.equal(matches.length, 1, name);
  const [asset] = matches;
  assert.match(asset.digest, /^sha256:[0-9a-f]{64}$/, name);
  assert.equal(
    asset.browser_download_url,
    'https://github.com/' + repository + '/releases/download/' + release.tag_name + '/' + name
  );
  return asset;
}

async function download(asset) {
  const response = await fetch(asset.browser_download_url);
  assert.equal(response.status, 200, asset.name);
  const data = Buffer.from(await response.arrayBuffer());
  assert.equal(data.length, asset.size, asset.name);
  assert.equal('sha256:' + digest(data), asset.digest, asset.name);
  return data;
}

/** Only the release job goes online to authenticate the Studio receipt against the public engine tag and assets. */
export async function verifyEngineRelease(
  receipt = JSON.parse(fs.readFileSync(path.join(wing, 'vendor/studio-engine.json')))
) {
  assert.match(receipt.version, /^\d+\.\d+\.\d+$/);
  const tag = 'v' + receipt.version;
  await verifyTag(tag, receipt.sourceCommit);
  const release = await githubJson('/releases/tags/' + tag);
  assert.equal(release.tag_name, tag);
  const manifest = releaseAsset(release, 'release.json');
  assert.equal(manifest.digest, 'sha256:' + receipt.releaseJsonSha256, manifest.name);
  const record = JSON.parse(await download(manifest));
  assert.equal(record.version, receipt.version);
  assert.equal(record.sourceCommit, receipt.sourceCommit);
  const zip = releaseAsset(release, 'egret-browser.zip');
  assert.equal(zip.digest, 'sha256:' + receipt.browserZipSha256, zip.name);
  const zipRows = record.assets.filter(row => row.file === zip.name);
  assert.equal(zipRows.length, 1, zip.name);
  assert.equal(zipRows[0].sha256, receipt.browserZipSha256, zip.name);
  assert.equal(zipRows[0].bytes, zip.size, zip.name);
  const packages = ['contracts', 'engine', 'runtime'].map(name => '@egret/' + name);
  assert.deepEqual(Object.keys(receipt.packages).sort(), packages);
  for (const name of packages) {
    const rows = record.packages.filter(row => row.name === name);
    assert.equal(rows.length, 1, name);
    const [row] = rows;
    assert.equal(row.file, name.slice(1).replace('/', '-') + '-' + receipt.version + '.tgz');
    const asset = releaseAsset(release, row.file);
    assert.equal(row.sha256, receipt.packages[name], name);
    assert.equal(asset.digest, 'sha256:' + row.sha256, name);
    assert.equal(asset.size, row.bytes, name);
  }
}

/** On reruns, install the actual published EXE after checking its GitHub digest and companion checksum. */
export async function publishedInstaller(version, commit, directory) {
  assert.match(version, /^\d+\.\d+\.\d+$/);
  const tag = 'wing-v' + version;
  await verifyTag(tag, commit);
  const release = await githubJson('/releases/tags/' + tag, true);
  if (!release) return null;
  assert.equal(release.tag_name, tag);
  assert.equal(release.assets.length, 2, tag);
  const exe = releaseAsset(release, 'EgretWing-Setup-' + version + '-x64.exe');
  const checksum = releaseAsset(release, 'SHA256SUMS.txt');
  const recorded = (await download(checksum)).toString('ascii').trim();
  assert.equal(recorded, exe.digest.slice(7) + '  ' + exe.name, checksum.name);
  const data = await download(exe);
  const out = fs.mkdtempSync(path.join(directory, 'wing-published-'));
  const file = path.join(out, exe.name);
  fs.writeFileSync(file, data, { flag: 'wx' });
  assert.equal(digest(fs.readFileSync(file)), exe.digest.slice(7), exe.name);
  return file;
}
