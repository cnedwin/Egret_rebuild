// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { exportPlayableHtml, exportProjectSourceZip, exportWechatMiniGameZip } from '../server/exporter.mjs';

const wing = fileURLToPath(new URL('../', import.meta.url));
const originals = {
  LICENSE: 'LICENSE',
  NOTICE: 'NOTICE',
  'robust-predicates.LICENSE': 'third-party/robust-predicates-3.0.3.LICENSE'
};

// A 2D and a 3D game: early single-file Wing games, kept as fixtures.
for (const project of ['catch-the-moon', 'snow-shrine-3d']) {
  test(project + ' carries original engine notices in every export', async t => {
    const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-export-notices-'));
    t.after(() => fs.rmSync(stage, { recursive: true, force: true }));
    const projectDir = path.join(stage, project);
    fs.cpSync(path.join(wing, 'tests', 'fixtures', 'games', project), projectDir, { recursive: true });
    const options = {
      projectDir,
      vendorDir: path.join(wing, 'vendor'),
      sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs')
    };
    const html = await exportPlayableHtml(options);
    const embedded = JSON.parse(/id="egret-engine-notices">([^<]*)<\/script>/.exec(html)[1]);
    const archives = [await exportProjectSourceZip(options), exportWechatMiniGameZip(options)].map(data =>
      unzipSync(data)
    );
    for (const [name, original] of Object.entries(originals)) {
      const bytes = fs.readFileSync(path.resolve(wing, '..', original));
      const key = 'vendor/egret/' + name;
      assert.equal(embedded[key], bytes.toString('utf8'));
      for (const archive of archives) assert.deepEqual(Buffer.from(archive[key]), bytes);
    }
  });
}
