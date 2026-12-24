// SPDX-License-Identifier: Apache-2.0
// The parts of the comparison of finished games that need no browser: the game is answered with the engine of a side
// and with nothing of the engine it was published with, and the table says what the runs say.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { engineOf, serveGame, sizeOf } from './games.mjs';
import { gamesMarkdown, summarizeGame } from './games-report.mjs';
import { MiB } from './report.mjs';

const put = (folder, files) => {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
  }
};

test('a game is served with the engine of the side, its own names for it, and none of its old engine', async context => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-games-'));
  context.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const game = path.join(folder, 'game'),
    engine = path.join(folder, 'engine');
  put(game, {
    'index.html': '<script type="importmap">{"old":1}</script><p>game</p>',
    'vendor/egret-copy.json': JSON.stringify({ arguments: { entries: ['@egret/engine'] } }),
    'vendor/old.js': 'old',
    'assets/a b.png': '0123456789'
  });
  put(engine, { 'importmap.json': '{"new":"$1"}', 'index.js': 'engine' });
  assert.equal(engineOf(game).kind, 'folder');
  const replaced = new Map(['importmap.json', 'index.js'].map(name => ['vendor/' + name, path.join(engine, name)])),
    server = await serveGame(replaced)(game);
  try {
    const ask = async (name, headers) => {
      const answer = await fetch(server.url + name, { headers });
      return [answer.status, await answer.text()];
    };
    assert.deepEqual(await ask(''), [200, '<script type="importmap">{"new":"$1"}</script><p>game</p>']);
    assert.deepEqual(await ask('vendor/index.js'), [200, 'engine']);
    assert.equal((await ask('vendor/old.js'))[0], 404);
    assert.equal((await ask('..%2Fengine%2Findex.js'))[0], 404);
    assert.deepEqual(await ask('assets/a%20b.png', { range: 'bytes=2-4' }), [206, '234']);
  } finally {
    server.close();
  }
  const size = sizeOf(game, replaced);
  assert.deepEqual([size.files, size.engineBytes], [2, 6]);
  assert.throws(() => engineOf(engine), /No engine of Wing/);
});

test('waits for files are kept apart from slow frames, and the table names pictures that differ', () => {
  const row = (at, more) => ({
      ...{ at, cpu: 2, outcome: 'submitted', draws: 3, pages: 4, writtenBytes: 0, writtenTextures: 0, bufferBytes: 0 },
      ...{ programs: 0, waited: 0 },
      ...more
    }),
    rows = [row(0, { fresh: true }), row(16), row(32, { waited: 80, cpu: 20 }), row(140, { fresh: true }), row(156)],
    run = summarizeGame(rows);
  assert.deepEqual([run.stutters, run.waits, run.waitedMs, run.slowCpu, run.fps], [0, 1, 80, 1, 62.5]);
  const side = {
      still: {
        ...{ failures: [], errors: ['exception: broken'], shots: {}, run },
        end: { textures: { pageBytes: MiB, targetBytes: 0, peakBytes: 2 * MiB }, programs: { made: 8, live: 7 } }
      },
      paced: [{ failures: [], errors: [], shots: {}, run, memory: { after: 5 * MiB } }],
      starts: [{ firstDrawMs: 120, loadedMs: 300, fetchedBytes: MiB, programs: { waitedMs: 12, blockedMs: 1 } }]
    },
    text = gamesMarkdown({
      name: 'A game',
      date: 'today',
      view: { width: 720, height: 1280 },
      machine: { system: 's', processor: 'p', browser: 'b', busy: true },
      sizes: { before: { gameBytes: MiB, engineBytes: 1024, engineGzip: 512, bytes: MiB } },
      backends: {
        webgl2: {
          sides: { before: side, after: side },
          pictures: [
            { label: 'title', same: true },
            { label: 'battle', same: false, pixels: 7, most: 3 }
          ]
        }
      }
    });
  for (const part of ['比了 2 张，1 张逐像素相同', 'battle（7 个像素，最多差 3）', '8（活着 7）', 'broken', '不能当结论', '120（120–120） / 300（300–300）'])
    assert.ok(text.includes(part), part);
});
