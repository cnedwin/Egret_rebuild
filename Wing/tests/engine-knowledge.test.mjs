// SPDX-License-Identifier: Apache-2.0
// Wing's two views of the guide: files in a workspace and a bounded prompt for a model without file tools.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { loadCards, searchGenre } from '../../tools/egret-guide.mjs';
import {
  engineKnowledgeSection,
  genreRecipesFor,
  packEngineKnowledge,
  readEngineCards,
  writeEngineKnowledge
} from '../server/engine-knowledge.mjs';

function temporary(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-guide-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('Wing matches CLI triggers for every shared card in a checkout and a packaged copy', async t => {
  const cli = new Map(loadCards().map(card => [card.id, card.triggers]));
  const app = temporary(t);
  packEngineKnowledge(path.join(app, 'vendor', 'egret-knowledge'));
  fs.mkdirSync(path.join(app, 'server'));
  for (const name of ['engine-knowledge.mjs', 'mcp-server.mjs']) {
    fs.copyFileSync(path.resolve(import.meta.dirname, '../server', name), path.join(app, 'server', name));
  }
  const packed = await import(pathToFileURL(path.join(app, 'server', 'engine-knowledge.mjs')).href);
  const cards = readEngineCards();
  assert.ok(cards.length >= 50);
  assert.deepEqual(
    packed.readEngineCards().map(card => card.id),
    cards.map(card => card.id)
  );
  for (const card of [...cards, ...packed.readEngineCards()]) {
    assert.deepEqual(card.triggers, cli.get(card.id), card.id);
  }
  assert.equal(genreRecipesFor('塔防')[0].card.id, 'genre-tower-defence');
  assert.deepEqual(genreRecipesFor('npm test'), []);
  const genres = loadCards().filter(card => card.id.startsWith('genre-'));
  for (const brief of ['tower defense with waves', '音游', 'genre-action-3d', '一款经营放置游戏']) {
    const expected = searchGenre(genres, brief).map(row => row.card.id);
    assert.deepEqual(
      genreRecipesFor(brief).map(row => row.card.id),
      expected
    );
    assert.deepEqual(
      packed.genreRecipesFor(brief).map(row => row.card.id),
      expected
    );
  }
});

test('Wing rewrites the selected release guide to files supplied for each mode or to the release online', t => {
  const dir = temporary(t);
  for (const mode of ['2d', '3d']) {
    const workspace = path.join(dir, mode);
    const { written } = writeEngineKnowledge(workspace, { mode });
    const text = fs.readFileSync(path.join(workspace, 'llms.txt'), 'utf8');
    const links = [...text.matchAll(/\]\(([^)\s]+)\)/g)].map(match => match[1]);
    assert.ok(links.includes('docs/play.md'));
    assert.ok(links.includes('examples/platformer.mjs'));
    assert.ok(links.includes('guide/cards/game/first-playable-world.txt'));
    for (const link of links.filter(link => !link.startsWith('https:'))) {
      const [file] = link.split('#');
      assert.ok(written.includes(file), link);
      assert.ok(fs.statSync(path.join(workspace, file)).isFile(), link);
    }
    assert.ok(
      links.some(link =>
        /^https:\/\/github\.com\/cnedwin\/Egret_rebuild\/blob\/v\d+\.\d+\.\d+\/DOCUMENTATION.md$/.test(link)
      )
    );
  }
});

test('Wing keeps pinned online links, anchors and external links when only some documents are available', t => {
  const dir = temporary(t);
  const bundle = path.join(dir, 'egret2d');
  fs.mkdirSync(bundle);
  const base = 'https://github.com/cnedwin/Egret_rebuild/blob/' + 'a'.repeat(40) + '/';
  const remote = '[more](' + base + 'DOCUMENTATION.md#start) [site](https://example.org/page#start)';
  const text = '[play](' + base + 'knowledge-base/en/docs/play.md#start) ' + remote;
  fs.writeFileSync(path.join(bundle, 'llms.txt'), text);
  const workspace = path.join(dir, 'workspace');
  writeEngineKnowledge(workspace, { engineDir: dir });
  assert.equal(fs.readFileSync(path.join(workspace, 'llms.txt'), 'utf8'), '[play](docs/play.md#start) ' + remote);
  writeEngineKnowledge(workspace, { engineDir: dir, root: null });
  assert.equal(fs.readFileSync(path.join(workspace, 'llms.txt'), 'utf8'), text);
  assert.equal(fs.readFileSync(path.join(bundle, 'llms.txt'), 'utf8'), text);
});

test('Wing limits the whole section in characters and keeps a complete recipe before the long guide', () => {
  const brief = '一个塔防游戏';
  const small = engineKnowledgeSection({ brief, budget: 2500 });
  assert.ok(small.length <= 2500);
  assert.match(small, /<egret_engine_card id="genre-tower-defence">[\s\S]*Done means[\s\S]*<\/egret_engine_card>/);
  const full = engineKnowledgeSection({ brief });
  assert.match(full, /<egret_engine_guide>/);
  assert.ok(full.length <= 60000);
  assert.equal(engineKnowledgeSection({ brief, budget: full.length }), full);
  for (const budget of [0, 1, 120, 1000, 2500, 40000, full.length - 1]) {
    for (const request of [brief, '']) {
      const result = engineKnowledgeSection({ brief: request, budget });
      assert.ok(result.length <= budget, String(budget));
      for (const tag of ['guide', 'card']) {
        assert.equal(result.split('<egret_engine_' + tag).length, result.split('</egret_engine_' + tag + '>').length);
      }
      if (!result.includes('<egret_engine_card ')) assert.doesNotMatch(result, /CARDS OF THE ENGINE GUIDE/);
    }
  }
});
