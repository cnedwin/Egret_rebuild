// SPDX-License-Identifier: Apache-2.0
// The MCP server's guide, explain and check tools are the engine command's `guide`, `explain` and `check`: they call
// tools/egret-guide.mjs and tools/egret.mjs of the engine knowledge a packaged Wing carries, or else of the checkout
// this Wing sits in. These cases hold that each answers as the command does, that a question no card answers is told
// so, that a packaged Wing answers with no checkout and no built engine beside it, and that every tool is described in
// English. Only the dispatcher is loaded: no Wing server, workspace or AI runs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GUIDE_TOOLS, packEngineKnowledge } from '../server/engine-knowledge.mjs';
import { WING_MCP_TOOLS, createMcpDispatcher, engineGuideDir, loadEngineGuide } from '../server/mcp-server.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The commit records and engine versions these tests write go to a Wing home of their own, removed at the end.
isolateWingHome();

const SERVER = fileURLToPath(new URL('../server/mcp-server.mjs', import.meta.url));
const CHECKOUT = path.resolve(path.dirname(SERVER), '..', '..');
const guide = await import(pathToFileURL(path.join(CHECKOUT, 'tools', 'egret-guide.mjs')).href);
const egret = await import(pathToFileURL(path.join(CHECKOUT, 'tools', 'egret.mjs')).href);
const cards = guide.loadCards();

const call = (mcp, name, args = {}) =>
  mcp.handleRpc({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name, arguments: args } });
const textOf = reply => reply.result.content[0].text;
/** The ids of the cards a text prints, in order. */
const printedIds = text => [...text.matchAll(/^=== ([a-z0-9-]+) · /gm)].map(match => match[1]);
/** An answer without its last line, which says where to find the cards that matched less well. */
const withoutFooter = text => text.replace(/\(\d+ more cards matched less well; [^\n]*\)\n$/, '');
/** The sentence of a code in one of the two error code references, which hold the runtime's own. */
const referenceSentence = (language, code) =>
  fs
    .readFileSync(path.join(CHECKOUT, 'knowledge-base', language, 'docs', 'error-codes.md'), 'utf8')
    .match(new RegExp('^\\| `' + code + '` \\| (.*) \\|$', 'm'))[1];

/** Game projects in a folder of their own: one that imports a name the engine lacks, one that only warns. */
function games() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-mcp-guide-'));
  const write = (id, code) => {
    fs.mkdirSync(path.join(root, id));
    fs.writeFileSync(path.join(root, id, 'wing.project.json'), JSON.stringify({ id }));
    fs.writeFileSync(path.join(root, id, 'game.mjs'), code);
  };
  write('lantern', "import { plays } from '@egret/engine/play';\n");
  write('saver', "import { play } from '@egret/engine/play';\nlocalStorage.setItem('best', '3');\n");
  return root;
}

/** A dispatcher whose workspace knows each project under `root`, with the guide given. */
function dispatcher(root, loadEngineGuide) {
  return createMcpDispatcher({
    workspace: {
      requireProject: id => {
        const dir = path.join(root, id);
        if (!fs.existsSync(dir)) throw Object.assign(new Error('no project ' + id), { code: 'PROJECT_NOT_FOUND' });
        return { id, dir };
      }
    },
    ensureWritableTarget: () => {
      throw new Error('not written here');
    },
    memory: {},
    orchestrator: {},
    ...(loadEngineGuide ? { loadEngineGuide } : {})
  });
}

// Break caught: a description in Chinese only, which a client that reads English cannot choose by, or the explain and
// check tools missing from the list.
test('MG01 every tool is described in English first, and the explain and check tools are listed', () => {
  for (const tool of WING_MCP_TOOLS) {
    const english = tool.description.split(/[㐀-鿿]/)[0];
    assert.match(english, /^[A-Z][\s\S]*\.\s*$/, tool.name);
    assert.ok(english.trim().length >= 60, tool.name);
  }
  const byName = new Map(WING_MCP_TOOLS.map(tool => [tool.name, tool]));
  const search = byName.get('wing_search_egret_guide').inputSchema;
  assert.deepEqual(Object.keys(search.properties), ['query', 'projectId', 'case', 'phase', 'genre']);
  assert.deepEqual(search.properties.phase.enum, ['prototype', 'content', 'delivery']);
  assert.equal(search.minProperties, 1);
  assert.equal(search.additionalProperties, false);
  assert.equal(search.required, undefined);
  assert.deepEqual(byName.get('wing_explain_error').inputSchema.required, ['code']);
  assert.deepEqual(Object.keys(byName.get('wing_check_project').inputSchema.properties), [
    'projectId',
    'folder',
    'strict'
  ]);
});

// Break caught: the search answering from sections of llms.txt that merely contain the words, its first sections when
// none does, or cards other than those `egret guide` ranks first.
test('MG02 the guide search answers with the cards egret guide ranks first, and says when no card matches', async () => {
  const mcp = dispatcher(os.tmpdir());
  for (const query of [
    'save data private window',
    'touch buttons on a phone',
    'ASSET_LEASE_RELEASED',
    'game.touchButton',
    'camera clipping offscreen sprite budget',
    'WEBGL2_GEOMETRY_RANGE'
  ]) {
    const expected = guide.answer(cards, query);
    assert.ok(expected.ok, query);
    const reply = await call(mcp, 'wing_search_egret_guide', { query });
    assert.equal(reply.result.isError, undefined);
    const text = textOf(reply);
    assert.deepEqual(printedIds(text), expected.ids, query);
    assert.equal(withoutFooter(text), withoutFooter(expected.text), query);
    assert.ok(guide.estimateTokens(text) <= guide.DEFAULT_BUDGET + 50, query);
  }
  const missed = textOf(await call(mcp, 'wing_search_egret_guide', { query: 'zzqv xyzzy' }));
  assert.match(missed, /^No card matches "zzqv xyzzy"\./);
  assert.deepEqual(printedIds(missed), []);
  assert.doesNotMatch(missed, /^## /m);
  const empty = await call(mcp, 'wing_search_egret_guide', { query: '  ' });
  assert.match(empty.error.message, /query/);
});

/** Check both a Wing template and a gallery game, and one request shape for each phase. */
async function checkGuideModes(mcp) {
  for (const [args, options, first] of [
    [{ case: 'Cloudlight Watch' }, ['--case', 'Cloudlight Watch'], '云灯守望'],
    [{ case: '《山海夺天》' }, ['--case', '《山海夺天》'], '山海·夺天'],
    [
      { phase: 'prototype', query: '只靠颜色区分' },
      ['--phase', 'prototype', '只靠颜色区分'],
      '=== polish-color-signals '
    ],
    [{ phase: 'content', genre: 'tower-defence' }, ['--phase', 'content', '--genre', 'tower-defence'], '=== polish-'],
    [
      { phase: 'delivery', genre: 'story-sim', query: 'fast forward misses dialogue' },
      ['--phase', 'delivery', '--genre', 'story-sim', 'fast forward misses dialogue'],
      '=== polish-dialogue-skip '
    ]
  ]) {
    const expected = guide.run(options, cards);
    assert.equal(expected.code, 0);
    const reply = await call(mcp, 'wing_search_egret_guide', args);
    assert.equal(reply.result.isError, undefined);
    const text = textOf(reply);
    assert.equal(text, expected.text);
    assert.ok(text.startsWith(first), first);
    assert.ok(guide.estimateTokens(text) <= guide.DEFAULT_BUDGET);
  }
}

test('MG06 case and phase searches agree with egret guide, including misses', async () => {
  const mcp = dispatcher(os.tmpdir());
  await checkGuideModes(mcp);
  for (const [args, options] of [
    [{ case: 'unknown sample' }, ['--case', 'unknown sample']],
    [{ phase: 'delivery', query: 'zzqv xyzzy' }, ['--phase', 'delivery', 'zzqv xyzzy']]
  ]) {
    const expected = guide.run(options, cards);
    assert.equal(expected.code, 1);
    const reply = await call(mcp, 'wing_search_egret_guide', args);
    assert.equal(reply.result.isError, undefined);
    assert.equal(textOf(reply), expected.text);
  }
});

test('MG07 reject mixed modes, incomplete requests and CLI flags in structured searches', async () => {
  const mcp = dispatcher(os.tmpdir());
  for (const args of [
    {},
    { case: ' ' },
    { case: ['云灯守望'] },
    { case: '云灯守望', query: 'save' },
    { case: '云灯守望', phase: 'delivery', genre: 'tower-defence' },
    { phase: 'delivery' },
    { phase: 'release', genre: 'rhythm' },
    { genre: 'rhythm', query: 'save' },
    { phase: 'prototype', genre: 42 },
    { phase: 'content', query: ' --full' },
    { phase: 'prototype', query: '-h' },
    { query: 'save', projectId: '../' },
    { query: 'save', projectId: 'lantern', case: 'x' },
    { query: 'save', out: 'file' }
  ]) {
    const reply = await call(mcp, 'wing_search_egret_guide', args);
    assert.equal(reply.error?.data?.code, 'EGRET_CLI_USAGE', JSON.stringify(args));
  }
});

// Break caught: an explanation without the runtime's sentence in either language, without the code's cards, an
// unknown code passing as known, or a malformed one answered as if it were a code.
test("MG03 explain gives the runtime's sentence in English and Chinese and the cards that name the code", async () => {
  const mcp = dispatcher(os.tmpdir());
  const code = 'ASSET_LEASE_RELEASED';
  const text = textOf(await call(mcp, 'wing_explain_error', { code }));
  assert.ok(text.startsWith(`=== ${code}\n`));
  assert.ok(text.includes(referenceSentence('en', code)));
  assert.ok(text.includes(referenceSentence('Cns', code)));
  const named = cards.filter(card => card.triggers.map(String).includes(code)).map(card => card.id);
  for (const id of named) assert.match(text, new RegExp(`^=== ${id} · `, 'm'));
  assert.equal(text, (await egret.explain(code, cards, { card: id => `wing_search_egret_guide "${id}"` })).text);
  const unknown = await call(mcp, 'wing_explain_error', { code: 'NO_SUCH_ENGINE_CODE' });
  assert.equal(unknown.result.isError, undefined);
  assert.match(textOf(unknown), /is not one of this engine's error codes/);
  assert.match(textOf(unknown), /wing_search_egret_guide "/);
  const malformed = await call(mcp, 'wing_explain_error', { code: 'lower_case' });
  assert.equal(malformed.error.data.code, 'EGRET_CLI_USAGE');
});

// Break caught: a check other than the command's, findings given twice, a failed check reaching the client as a
// success, or a folder the server would resolve against its own.
test('MG04 check returns the result object of egret check --json for a project or a game folder', async () => {
  const root = games();
  try {
    const mcp = dispatcher(root);
    const lantern = path.join(root, 'lantern');
    const reply = await call(mcp, 'wing_check_project', { projectId: 'lantern' });
    assert.equal(reply.result.isError, true);
    const result = JSON.parse(textOf(reply));
    assert.deepEqual(result, JSON.parse((await egret.main(['check', lantern, '--json'], cards)).text));
    assert.equal(result.schemaVersion, 2);
    assert.equal(result.findings, undefined);
    assert.deepEqual(
      result.diagnostics.map(item => [item.severity, item.code, item.file, item.line, item.card]),
      [['error', 'unknown-name', 'game.mjs', 1, 'choose-entry']]
    );
    assert.deepEqual(result.counts, { errors: 1, warnings: 0, files: 1, engineImports: 1 });
    assert.deepEqual(JSON.parse(textOf(await call(mcp, 'wing_check_project', { folder: lantern }))), result);
    // A warning fails the check only when strict asks it to.
    const saver = path.join(root, 'saver');
    assert.equal(JSON.parse(textOf(await call(mcp, 'wing_check_project', { folder: saver }))).ok, true);
    const strict = await call(mcp, 'wing_check_project', { folder: saver, strict: true });
    assert.equal(strict.result.isError, true);
    assert.equal(JSON.parse(textOf(strict)).diagnostics[0].code, 'bare-storage');
    for (const args of [{ folder: 'lantern' }, {}, { projectId: 'lantern', folder: lantern }])
      assert.ok((await call(mcp, 'wing_check_project', args)).error, JSON.stringify(args));
    assert.equal((await call(mcp, 'wing_check_project', { projectId: 'nobody' })).error.data.code, 'PROJECT_NOT_FOUND');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// Break caught: a packaged Wing that carries cards but not the tools that search them, a tool importing a module the
// package leaves out, or an explanation that needs the engine built in a checkout that the package does not have.
test('MG05 a packaged Wing answers from the guide it carries, with no checkout and no built engine', async () => {
  const root = games();
  try {
    const app = path.join(root, 'EgretWing');
    const packed = path.join(app, 'vendor', 'egret-knowledge');
    packEngineKnowledge(packed, CHECKOUT);
    for (const name of GUIDE_TOOLS) assert.ok(fs.existsSync(path.join(packed, 'tools', name)), name);
    assert.equal(fs.existsSync(path.join(packed, 'packages')), false, 'no engine is built in the package');
    // The package holds its server directly in its own folder (scripts/build-desktop.mjs), with the knowledge beside.
    const server = path.join(app, 'server', 'mcp-server.mjs');
    fs.mkdirSync(path.dirname(server), { recursive: true });
    fs.copyFileSync(SERVER, server);
    assert.equal(engineGuideDir(server), packed);
    const bare = path.join(root, 'bare', 'server', 'mcp-server.mjs');
    fs.mkdirSync(path.dirname(bare), { recursive: true });
    fs.copyFileSync(SERVER, bare);
    assert.equal(engineGuideDir(bare), undefined);
    const none = await call(
      dispatcher(root, async () => null),
      'wing_search_egret_guide',
      { query: 'save data' }
    );
    assert.equal(none.error.data.code, 'EGRET_CLI_UNAVAILABLE');

    const kit = await loadEngineGuide(packed);
    // The module loader resolves aliases such as macOS /var to the physical package directory.
    assert.equal(fs.realpathSync.native(kit.guide.ROOT), fs.realpathSync.native(packed));
    const mcp = dispatcher(root, () => loadEngineGuide(packed));
    await checkGuideModes(mcp);
    const selected = await call(mcp, 'wing_search_egret_guide', { query: 'app.qualityStats', projectId: 'lantern' });
    assert.match(textOf(selected), /^=== automatic-quality .*\nProject: .*Wing runtime=/);
    for (const [query, expected] of [
      ['Wing 原生打包 Android APK', 'wing-mobile-runtime'],
      ['renderer.info.textureResidency', 'texture-residency'],
      ['玩法基因', 'wing-gameplay-genes']
    ]) {
      assert.equal(printedIds(textOf(await call(mcp, 'wing_search_egret_guide', { query })))[0], expected);
    }
    const query = 'save data private window';
    assert.deepEqual(
      printedIds(textOf(await call(mcp, 'wing_search_egret_guide', { query }))),
      guide.answer(cards, query).ids
    );
    const code = 'ASSET_LEASE_RELEASED';
    const explained = textOf(await call(mcp, 'wing_explain_error', { code }));
    assert.ok(explained.includes(referenceSentence('en', code)));
    assert.ok(explained.includes(referenceSentence('Cns', code)));
    const checked = JSON.parse(textOf(await call(mcp, 'wing_check_project', { projectId: 'lantern' })));
    const here = JSON.parse(textOf(await call(dispatcher(root), 'wing_check_project', { projectId: 'lantern' })));
    assert.deepEqual(checked, here);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('MG08 strict checks follow the selected release without running its code or maintaining the cache', async t => {
  const root = games();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const project = path.join(root, 'lantern');
  const version = '7.99.0';
  const engines = path.join(process.env.EGRET_WING_HOME, 'engines');
  const release = path.join(engines, version);
  const stale = path.join(engines, '.work-check');
  fs.mkdirSync(stale, { recursive: true });
  fs.utimesSync(stale, 1, 1);
  const pkg = path.join(release, 'egret2d');
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(release, 'engine.json'), JSON.stringify({ version, verified: true }));
  fs.writeFileSync(path.join(pkg, 'egret2d.d.ts'), "export { setZIndex, Sprite } from 'engine';");
  const module = path.join(pkg, 'egret2d.mjs');
  fs.writeFileSync(module, 'throw Error("never run"); const a = 1; export { a as setZIndex };');
  fs.writeFileSync(
    path.join(project, 'game.mjs'),
    "import { setZIndex } from '@egret/engine/display'; console.log(setZIndex);"
  );
  const mcp = dispatcher(root);
  async function check(engine) {
    fs.writeFileSync(path.join(project, 'wing.project.json'), JSON.stringify({ id: 'lantern', engine, mode: '2d' }));
    return JSON.parse(textOf(await call(mcp, 'wing_check_project', { projectId: 'lantern', strict: true })));
  }
  const builtin = await check('builtin');
  assert.equal(builtin.ok, false);
  assert.match(builtin.diagnostics[0].message, /setZIndex.*builtin/);
  assert.equal((await check(version)).ok, true);
  assert.equal((await check('default')).ok, true);
  fs.writeFileSync(module, 'const b = 2; export { b as Sprite };');
  const mismatch = await check(version);
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.diagnostics[0].message, /setZIndex.*7\.99\.0/);
  fs.unlinkSync(module);
  assert.equal((await check(version)).coverage.complete, false);
  fs.writeFileSync(module, 'const a = 1; export { a as setZIndex };');
  fs.unlinkSync(path.join(pkg, 'egret2d.d.ts'));
  assert.equal((await check(version)).coverage.complete, false);
  assert.ok(fs.existsSync(stale));
});
