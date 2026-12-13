// SPDX-License-Identifier: Apache-2.0
// Change one numeric cell through the editor, then exercise the template's loaders and rules with a fresh game.
// The packaged defaults stay unchanged. Only wing.table can supply the edit.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { projectBoot } from '../server/play-preview.mjs';
import { FEATURED_TEMPLATE_IDS } from '../server/workspace-manager.mjs';
import { cellKey, fields, materialize, rowsOf } from '../src/table-model.ts';

const games = new URL('../games/', import.meta.url);
function edit(table, column, value, play, { row = 0, expected } = {}) {
  return { table, column, value, play, row, expected };
}
const checks = {
  'cloudlight-watch': edit('levels', 'sand', 171, ({ wing, data }) => {
    data.loadData(wing);
    return data.battleMetrics().sand;
  }),
  'echoes-beneath-ice': edit('playerStats', 'hp', 127, ({ wing, data, model }) => {
    data.loadData(wing);
    return model.reset().playerHp;
  }),
  'five-lanterns': edit('foes', 'hp', 31, ({ wing, data, rules, model }) => {
    data.loadData(wing);
    rules.startRun(1);
    return model.state.foe.hp;
  }),
  'fogharbor-lamplighter': edit('runRules', 'hp', 132, ({ wing, data, rules, boot }) => {
    data.loadData(wing, boot);
    return rules.createVoyage(1, 1).hp;
  }),
  'inkfeather-seven': edit(
    'characters',
    'hp',
    119,
    ({ wing, data, model }) => model.newRun(data.loadContent(wing), 1, 'test').hp
  ),
  kitewake: edit(
    'tracks',
    'laps',
    5,
    ({ wing, data, model, boot }) => model.createRace(data.loadData(wing, boot.tables)).lapGoal
  ),
  'lamplit-verse': edit(
    'patterns',
    'base',
    21,
    ({ wing, data, rules }) => {
      data.loadData(wing);
      rules.beginRun(1);
      for (const id of ['spring2', 'summer3', 'autumn4']) assert.ok(rules.toggleCard(id));
      return rules.submitSelected().total;
    },
    { row: 3, expected: [200, 240] }
  ),
  'lantern-bay-market': edit(
    'economy',
    'initialEnergy',
    28,
    ({ wing, data, model }) => model.createState(data.loadData(wing)).energy
  ),
  'last-fogbell': edit('maps', 'seconds', 570, ({ wing, data, rules, model }) => {
    data.loadData(wing);
    const run = model.createState();
    rules.startRun(run);
    assert.ok(run.active);
    return run.remainingSeconds;
  }),
  'stitch-of-light': edit('heroes', 'hp', 109, ({ wing, data, model }) => {
    data.loadData(wing);
    return model.startRun('needle', model.emptyState()).player.hp;
  }),
  'thousand-doors': edit('runRules', 'gateHp', 9, async ({ wing, data, rules, model }) => {
    await data.loadData(wing);
    rules.newRun(1);
    return model.state.hp;
  }),
  tidelight: edit(
    'levels',
    'par',
    1,
    ({ wing, data, rules, model }) => {
      model.initialize(data.loadLevels(wing));
      for (let i = 0; i < 2; i++) {
        assert.ok(model.openLevel(i));
        for (const action of rules.solve(model.currentLevel(), model.state.board)) assert.ok(model.perform(action));
        assert.ok(model.state.won);
      }
      return model.state.records['02'].stars;
    },
    { row: 1, expected: [3, 2] }
  )
};

test('template column help describes real fields whose defaults the editor can preserve', () => {
  for (const id of FEATURED_TEMPLATE_IDS) {
    const { tables } = projectBoot(fileURLToPath(new URL(id + '/', games)), id);
    let described = 0;
    for (const [name, t] of Object.entries(tables)) {
      if (!t.columns) continue;
      const rows = rowsOf(t);
      for (const [key, col] of Object.entries(t.columns)) {
        assert.ok(col.label && col.description, id + ' ' + key);
        let seen = 0;
        for (const [index, row] of rows.entries()) {
          if (!Object.hasOwn(row, key)) continue;
          const field = fields(row, t).find(f => f.path.length === 1 && f.path[0] === key);
          assert.ok(field, id + ' ' + name + ' ' + key);
          const edit = { [cellKey(name, index, [key])]: String(row[key]) };
          if (field.locked) assert.throws(() => materialize(tables, edit), /只读/);
          else if (typeof row[key] === 'number') {
            const result = materialize(tables, edit);
            assert.deepEqual(result.errors, [], id + ' ' + name + ' ' + key);
            assert.deepEqual(result.changes, []);
            described++;
          }
          seen++;
        }
        assert.ok(seen, id + ' ' + name + ' ' + key);
      }
    }
    assert.ok(described > 0, id);
  }
});

for (const id of FEATURED_TEMPLATE_IDS) {
  test(`${id} uses an edited number in play`, async () => {
    const { table, column, value, play, row, expected } = checks[id];
    const dir = new URL(id + '/', games);
    const boot = projectBoot(fileURLToPath(dir), id);
    const before = rowsOf(boot.tables[table])[row][column];
    assert.equal(typeof before, 'number');
    const result = materialize(boot.tables, { [cellKey(table, row, [column])]: String(value) });
    assert.deepEqual(result.errors, []);
    assert.equal(result.changes.length, 1);
    const data = await import(new URL('src/data.ts', dir));
    const rules = await import(new URL('src/rules.ts', dir));
    const model = await import(new URL('src/state.ts', dir));

    async function observe(source) {
      const sheets = structuredClone(source);
      const reads = new Set();
      const wing = {
        table(name, fallback = []) {
          reads.add(name);
          return sheets[name] ? rowsOf(sheets[name]) : fallback;
        },
        tune: (name, fallback) => boot.tuning[name] ?? fallback,
        progress: { configure() {}, load: () => null }
      };
      const outcome = await play({ wing, boot, data, rules, model });
      assert.ok(reads.has(table), `${id} did not read ${table}`);
      return outcome;
    }
    const [original, changed] = expected ?? [before, value];
    assert.equal(await observe(boot.tables), original);
    assert.equal(await observe(result.tables), changed);
    assert.equal(await observe(boot.tables), original);
  });
}

const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play the stage in Chromium';
test('Fogharbor responds to live speed and health edits without switching the keeper or map', { skip }, async t => {
  const { createWingServer } = await import('../server/index.mjs');
  const { chromium } = await import('playwright-core');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-harbor-'));
  const previous = process.env.EGRET_WING_HOME;
  let app;
  t.after(async () => {
    try {
      await app?.close();
    } finally {
      if (previous === undefined) delete process.env.EGRET_WING_HOME;
      else process.env.EGRET_WING_HOME = previous;
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
  process.env.EGRET_WING_HOME = home;
  app = await createWingServer({ port: 0 });
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  const browser = await chromium.launch({ headless: true, executablePath: process.env.WING_TEST_BROWSER_EXE });
  try {
    const page = await browser.newPage();
    const modules = {};
    // Use the exact URLs the stage loaded, including the version query, to observe its existing module instances.
    page.on('request', req => {
      const match = new URL(req.url()).pathname.match(
        /^\/games-live\/fogharbor-lamplighter\/src\/(data|rules|stats)\.ts$/
      );
      if (match) modules[match[1]] = req.url();
    });
    await page.goto(previewOrigin + '/stage.html?project=fogharbor-lamplighter');
    await page.waitForFunction(() => window.__wingController?.runtime.latestState?.scene === 'title');
    const seen = await page.evaluate(async urls => {
      const { data, bindVoyage } = await import(urls.data);
      const { createVoyage } = await import(urls.rules);
      const { runStats } = await import(urls.stats);
      const ctrl = window.__wingController;
      const run = createVoyage(1, 1);
      bindVoyage(data.characters[1].id, data.maps[1].id);
      const snapshot = () => [runStats(run).walkSpeed, runStats(run).hp, data.character.id, data.map.id];
      const before = snapshot();
      ctrl.patchTuning({ walkSpeed: 200 });
      const tuned = snapshot();
      const rows = structuredClone(ctrl.wing.table('runRules'));
      rows[0].hp = 132;
      ctrl.patchTables({ runRules: { rows } });
      return [before, tuned, snapshot(), createVoyage(1, 2).hp];
    }, modules);
    assert.deepEqual(seen, [[175, 100, 'qi', 'dock'], [200, 100, 'qi', 'dock'], [200, 132, 'qi', 'dock'], 132]);
  } finally {
    await browser.close();
  }
});
