// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { GENRES } from '../server/gameplay-genes.mjs';
import { GENE_EXAMPLES } from '../server/gene-examples.mjs';

// Keep each mechanic paired with its reviewed source even when the card copy changes.
const revision = 'https://github.com/cnedwin/PortedGamesEgret/blob/c278063ab478378f4cd9bcfd83439e41910195ec/';
const cases = [
  ['drift-release', 'driving', '《锦绣飞车》', 'Rally/src/sim.mjs#L675-L716'],
  ['district-focus', 'management', '《桃溪县令》', 'PeachCreek/src/sim/world.mjs#L254-L297'],
  ['merge-buffer', 'puzzle', '《沙画江山》', 'SandScroll/src/sim/unpaint.mjs#L160-L224'],
  ['lane-delay', 'strategy', '《漕河守闸》', 'CanalWatch/src/sim/world.mjs#L307-L344'],
  ['stress-preview', 'physics-puzzle', '《鲁班造桥》', 'LubanBridge/src/sim/truss.mjs#L178-L202'],
  ['partial-verdict', 'deduction', '《洗冤笔录》', 'InquestScrolls/src/sim/rules.mjs#L71-L110'],
  ['jump-grace', 'platformer', '《灯影·闹天宫》', 'LanternShadows/src/rules/hero.mjs#L105-L189'],
  ['narrow-escape', 'action', '《风雪山神庙》', 'SnowTemple/src/rules/game.mjs#L609-L619'],
  ['landing-wave', 'platformer', '《果冻熊猫》', 'jelly-pandas/src/sim.mjs#L1324-L1408'],
  ['zone-relay', 'exploration', '《断流行动》', 'FPS/src/sim.mjs#L953-L981'],
  ['pick-of-three', 'survivors', '《镇邪司》', 'NightWardens/src/sim/world.mjs#L175-L211']
];

test('examples preserve the reviewed order, titles and pinned source ranges', () => {
  assert.deepEqual(
    GENE_EXAMPLES.map(({ id, source, reference }) => [id, source, reference]),
    cases.map(([id, , title, path]) => [id, title, revision + path])
  );
});

test('each example fits its core genre and only distinct Wing genres', () => {
  const genres = new Set(GENRES.map(genre => genre.id));
  for (const [id, core] of cases) {
    const { fits } = GENE_EXAMPLES.find(example => example.id === id);
    assert.ok(Array.isArray(fits) && fits.includes(core), id);
    assert.equal(new Set(fits).size, fits.length, id);
    for (const genre of fits) assert.ok(genres.has(genre), `${id} / ${genre}`);
  }
});

test('examples serialize as single-line Chinese card fields and one English agent sentence', () => {
  const fields = ['action', 'check', 'name', 'tradeoff'];
  const keys = [...fields, 'id', 'fits', 'about', 'source', 'reference'].sort();
  assert.deepEqual(JSON.parse(JSON.stringify(GENE_EXAMPLES)), GENE_EXAMPLES);
  for (const example of GENE_EXAMPLES) {
    assert.deepEqual(Object.keys(example).sort(), keys, example.id);
    assert.match(example.about, /^[A-Z][A-Za-z ,'-]+\.$/, example.id);
    for (const field of fields) {
      const text = example[field];
      assert.match(text, /\p{Script=Han}/u, `${example.id} / ${field}`);
      assert.doesNotMatch(text, /[\r\n]/, example.id);
      assert.equal(text, text.trim(), example.id);
    }
  }
});
