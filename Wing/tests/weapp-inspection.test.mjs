// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { inspectWechatExport } from '../server/weapp-inspection.mjs';

function sample(appid = 'touristappid', extra = {}) {
  return zipSync({
    'project.config.json': strToU8(JSON.stringify({ appid, compileType: 'game' })),
    'game.json': strToU8(
      JSON.stringify({
        deviceOrientation: 'landscape',
        subpackages: [{ root: 'subpackages/assets/' }]
      })
    ),
    'game.js': strToU8('start()'),
    'subpackages/assets/cover.png': new Uint8Array(512),
    'subpackages/assets-extra/a.bin': new Uint8Array(301),
    ...extra
  });
}

test('WeChat report separates raw file sizes from the ZIP and respects directory boundaries', () => {
  const zip = sample();
  const info = inspectWechatExport(zip);
  assert.equal(info.tourist, true);
  assert.equal(info.orientation, 'landscape');
  assert.equal(info.archiveBytes, zip.length);
  assert.equal(
    info.mainBytes,
    7 +
      301 +
      JSON.stringify({ appid: 'touristappid', compileType: 'game' }).length +
      JSON.stringify({ deviceOrientation: 'landscape', subpackages: [{ root: 'subpackages/assets/' }] }).length
  );
  assert.equal(info.assetBytes, 512);
  assert.equal(info.largestMain.path, 'subpackages/assets-extra/a.bin');
  assert.equal(info.largestAsset.path, 'subpackages/assets/cover.png');
  assert.equal(info.fileCount, 5);
  assert.equal(inspectWechatExport(zip).fingerprint, info.fingerprint);
  const own = inspectWechatExport(sample('wx0123456789abcdef'));
  assert.equal(own.tourist, false);
  assert.notEqual(own.fingerprint, info.fingerprint);
  assert(!JSON.stringify(own).includes('wx0123456789abcdef'));
});

test('invalid export metadata cannot appear as an empty, ready package', () => {
  assert.throws(() => inspectWechatExport(zipSync({})), /project.config.json/);
  assert.throws(() => inspectWechatExport(sample(undefined, { 'game.json': strToU8('bad') })), /game.json/);
});
