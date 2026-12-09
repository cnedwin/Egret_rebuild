// SPDX-License-Identifier: Apache-2.0
// The review page that plays a built rig with the official Spine runtime it was checked with.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { officialViewer, viewerFiles } from '../../tools/motionforge/lib/official-viewer.mjs';
import { loadOfficialRuntime } from '../../tools/motionforge/lib/official.mjs';

const core = path.join(path.dirname(createRequire(import.meta.url).resolve('@esotericsoftware/spine-core')), '..');

test('Spine Core 4.3 is drawn from its browser build, with its licence', async () => {
  const runtime = await loadOfficialRuntime({ target: '4.3', runtime: core });
  assert.equal(runtime.kind, 'package');
  const viewer = viewerFiles(runtime);
  assert.equal(viewer.kind, 'core');
  assert.equal(viewer.script, path.join(core, 'dist/iife/spine-core.min.js'));
  assert.equal(viewer.license, path.join(core, 'LICENSE'));
  const files = officialViewer({
    title: 'a<b',
    version: '4.3.13',
    skeleton: { skeleton: { spine: '4.3.13' }, note: '</script>' },
    atlas: 'page.png\nsize: 1,1\n',
    pages: new Map([['page.png', new Uint8Array([1, 2, 3])]]),
    viewer
  });
  assert.deepEqual([...files.keys()].sort(), [
    'official.html',
    'official/SPINE-LICENSE.txt',
    'official/spine-core-4.3.13.min.js'
  ]);
  const html = files.get('official.html');
  // The rig is embedded so the page opens from disk; nothing in it can close the script.
  assert.doesNotMatch(html.slice(html.indexOf('const DATA')), /<\/script>[\s\S]*<\/script>[\s\S]*<\/script>/);
  assert.match(html, /a&lt;b/);
  assert.match(html, /data:image\/png;base64,AQID/);
});

test('a Spine Web Player script plays the rig as it is, with its stylesheet and licence', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'motionforge-viewer-'));
  try {
    const script = path.join(folder, 'spine-player-4.1.56.min.js');
    fs.writeFileSync(script, '/* player */');
    fs.writeFileSync(path.join(folder, 'spine-player-4.1.56.min.css'), '/* css */');
    fs.writeFileSync(path.join(folder, 'SPINE-LICENSE.txt'), 'Spine Runtimes License Agreement');
    const viewer = viewerFiles({ kind: 'script', file: script, version: '4.1.56', spine: { SpinePlayer() {} } });
    assert.equal(viewer.kind, 'player');
    const files = officialViewer({
      title: 'hero',
      version: '4.1.56',
      skeleton: {},
      atlas: '',
      pages: new Map(),
      viewer
    });
    assert.deepEqual([...files.keys()].sort(), [
      'official.html',
      'official/SPINE-LICENSE.txt',
      'official/spine-player-4.1.56.min.css',
      'official/spine-player-4.1.56.min.js'
    ]);
    assert.match(files.get('official.html'), /new spine\.SpinePlayer/);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('a runtime a page cannot load says why', () => {
  assert.match(viewerFiles({ kind: 'module', file: 'x.mjs', spine: {} }).missing, /ES module/);
  assert.match(
    viewerFiles({ kind: 'script', file: 'spine-core-4.1.0.js', version: '4.1.0', spine: {} }).missing,
    /neither plays nor draws/
  );
});
