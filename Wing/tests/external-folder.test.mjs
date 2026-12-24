// SPDX-License-Identifier: Apache-2.0
// A game made outside Wing, opened as the folder it lies in.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWingServer } from '../server/index.mjs';

async function open(t, files) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-external-'));
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = path.join(home, 'wing');
  const dir = path.join(home, 'harbour');
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  const app = await createWingServer({ gamesRoot: path.join(home, 'games'), port: 0 });
  t.after(async () => {
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const post = (url, body) =>
    fetch(app.url + url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  const opened = await post('/api/projects/open-external', { folderPath: dir });
  return { app, dir, post, opened, body: await opened.json() };
}

const GAME = {
  'wing.project.json': JSON.stringify({ id: 'harbour', title: 'Harbour', mode: '2d', width: 720, height: 1280 }),
  'game.mjs': "import './src/main.ts';\n",
  'src/main.ts': 'export {};\n'
};

// Break caught: a folder of a Wing project without `tuning.json` was answered with an error of the file system.
test('a game without a table of values opens as one that has none, and takes values later', async t => {
  const { opened, body, dir, post } = await open(t, GAME);
  assert.equal(opened.status, 200, body.error);
  assert.deepEqual(body.bundle.tuning, { parameters: [] });
  fs.rmSync(path.join(dir, 'tuning.json'));
  assert.equal((await post('/api/projects/harbour/tuning', { values: { speed: 3 } })).status, 200);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'tuning.json'), 'utf8')), { parameters: [] });
});

// Break caught: the letters of a bitmap font and its words were missing on the stage, though every export has them.
test('the stage serves the fonts and texts that a game keeps among its assets, as the exports carry them', async t => {
  const texts = {
    'assets/score.fnt': 'info face="Score" size=32\n',
    'assets/words.txt': '港口\n',
    'assets/map.xml': '<map width="20"/>\n',
    'assets/boat.atlas': 'boat.png\n'
  };
  const { app } = await open(t, { ...GAME, ...texts, 'assets/notes.md': 'not for the stage' });
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  const read = name => fetch(`${previewOrigin}/games-live/harbour/${name}`);
  for (const [name, text] of Object.entries(texts)) {
    const answer = await read(name);
    assert.equal(answer.status, 200, name);
    assert.match(answer.headers.get('content-type'), /^(?:text\/plain|application\/xml); charset=utf-8$/, name);
    assert.equal(await answer.text(), text, name);
  }
  assert.equal((await read('assets/notes.md')).status, 404);
});

// Break caught: an error on the stage, as from an engine too old for the game, answered by writing one of Wing's own
// games over the entry of a game whose code lies under src/.
test('an error on the stage does not replace the entry of a game in modules', async t => {
  const { dir, post } = await open(t, GAME);
  const answer = await post('/api/projects/harbour/auto-heal', { errorMessage: 'no export named createSkinUi' });
  assert.equal(answer.status, 409);
  assert.match((await answer.json()).error, /src\//);
  for (const [name, text] of Object.entries(GAME))
    if (name !== 'wing.project.json') assert.equal(fs.readFileSync(path.join(dir, name), 'utf8'), text);
});
