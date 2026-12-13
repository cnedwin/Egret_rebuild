// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import * as sdk from '@egret/engine';
import { createBitmapText, parseBitmapFont } from '@egret/engine/bitmapfont';
import { compatibilityReport } from '../../tools/egret-migrate/compatibility.mjs';
import { reviewSelectedApis } from '../../tools/egret-migrate/gap-report.mjs';
import { checkLegacyBindings } from '../../tools/egret-migrate/compat/coverage.mjs';
import { createLegacyBindings } from '../../tools/egret-migrate/legacy-web.mjs';

const theme = { skins: {}, exmls: [] };
const catalog = compatibilityReport().entries;
const declared = catalog
  .filter(row => row.binding === true && row.symbol.split('.').length === 2)
  .map(row => row.symbol);

async function bindings(t, options) {
  const engine = await sdk.createEngine({
    host: { surface: {}, start() {}, stop() {}, async close() {}, setTimeout: () => () => {} }
  });
  t.after(() => engine.dispose());
  const game = {
    scope: engine.createScope(),
    engine,
    stage: engine.stage,
    pointer: { events: { tap: sdk.createEventType('tap', { bubbles: true }) } }
  };
  return createLegacyBindings(
    { ...sdk, createBitmapText, parseBitmapFont },
    game,
    {
      width: 320,
      height: 180,
      projectId: 'p_compatibility',
      resources: { root: 'r/', configUrl: 'r/config.json', resources: [], groups: [] },
      ...options
    },
    { storage: () => ({}), now: () => 0 }
  ).api;
}

test('the compatibility catalog and all enabled first-level web bindings agree in both directions', async t => {
  const api = await bindings(t, { theme, nativeBones: true, particles: true });
  const actual = [];
  for (const [namespace, exports] of Object.entries(api)) {
    for (const member of Object.getOwnPropertyNames(exports)) {
      const symbol = namespace + '.' + member;
      assert.notEqual(Object.getOwnPropertyDescriptor(exports, member).value, undefined, symbol);
      actual.push(symbol);
    }
  }
  assert.equal(actual.length, 160);
  assert.deepEqual(declared.toSorted(), actual.sort());
});

test('theme, native bones and particles each enable only their own optional namespace', async t => {
  const switches = ['theme', 'bones', 'particle'];
  const uses = catalog
    .filter(row => row.binding)
    .map(({ symbol, requires }) => {
      const [namespace, ...members] = symbol.split('.');
      return { namespace, members, dynamic: false, requires };
    });
  for (const [options, enabled] of [
    [{}, undefined],
    [{ theme }, 'theme'],
    [{ nativeBones: true }, 'bones'],
    [{ particles: true }, 'particle']
  ]) {
    const api = await bindings(t, options);
    for (const { namespace, members, status, requires } of checkLegacyBindings(api, uses)) {
      // SDK features and host channels affect use of a binding after it has been installed.
      const live = requires.every(key => !switches.includes(key) || key === enabled);
      assert.equal(status, live ? 'present' : 'requires-binding', namespace + '.' + members[0]);
    }
  }
});

test('the 5.2.7 reference catalog identifies public assignments in the original SDK', {
  skip: !process.env.EGRET_MIGRATE_REFERENCE_527 && 'Supply the original Egret 5.2.7 build directory.'
}, () => {
  const sources = new Map();
  for (const [name, digest] of [
    ['egret', '032c11f385165b66b4a4bbcd4e199f0ae07aeeca359c0b5bb344067a4257c690'],
    ['game', 'd9091440c3c3528bb5515615b963cf2914618cdb39ae9d73b148ecb55470d408'],
    ['assetsmanager', '2cdeff8fda9589b0e73702cf1cdb3694025b1f67a52f84f50ee04a12dc85aa2a'],
    ['eui', '146f21be584e6fab092d8d1a031b29b4b5d03e4f07ad4e77ba9c2dfd5b9c0686']
  ]) {
    const bytes = fs.readFileSync(path.join(process.env.EGRET_MIGRATE_REFERENCE_527, name, name + '.js'));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), digest, name);
    sources.set(name, bytes.toString('utf8'));
  }
  const observed = catalog.filter(item => item.observedIn === '5.2.7');
  assert.equal(observed.length, 20);
  for (const { symbol } of observed) {
    const [ns, owner, key] = symbol.split('.');
    const source = sources.get(
      ns === 'RES' ? 'assetsmanager' : ['MainContext', 'MovieClipEvent'].includes(owner) ? 'game' : ns
    );
    const index = source.indexOf('\n        ' + owner + '.' + key + ' = ');
    assert.ok(index > 0, symbol);
    const doc = source.slice(source.lastIndexOf('/**', index), index);
    assert.match(doc, /@version Egret 2\.4/, symbol);
    assert.match(doc, /@platform Web,Native/, symbol);
    assert.doesNotMatch(doc, /@(?:internal|private)\b/, symbol);
  }
});

test('all 20 verified public Egret 5.2.7 members are bound and admitted by both scanners', async t => {
  const api = await bindings(t, { theme, nativeBones: true, particles: true });
  const symbols = [
    'egret.Event.ADDED',
    'egret.Event.REMOVED',
    'egret.Event.RENDER',
    'egret.Event.ENDED',
    'egret.Event.LEAVE_STAGE',
    'egret.Event.dispatchEvent',
    'egret.Event.create',
    'egret.Event.release',
    'egret.BitmapText.EMPTY_FACTOR',
    'egret.MovieClipEvent.dispatchMovieClipEvent',
    'egret.MainContext.DEVICE_PC',
    'egret.MainContext.DEVICE_MOBILE',
    'egret.HorizontalAlign.JUSTIFY',
    'egret.HorizontalAlign.CONTENT_JUSTIFY',
    'egret.VerticalAlign.JUSTIFY',
    'egret.VerticalAlign.CONTENT_JUSTIFY',
    'RES.ResourceEvent.CONFIG_LOAD_ERROR',
    'eui.CollectionEvent.dispatchCollectionEvent',
    'eui.ItemTapEvent.dispatchItemTapEvent',
    'eui.UIEvent.dispatchUIEvent'
  ];
  for (const symbol of symbols) {
    const [namespace, parent, member] = symbol.split('.');
    const [binding, actual] = checkLegacyBindings(api, [
      { namespace, members: [parent], dynamic: false },
      { namespace, members: [parent, member], dynamic: false }
    ]);
    assert.equal(binding.status, 'present', symbol);
    assert.equal(actual.status, 'present', symbol);
    const row = compatibilityReport({ symbol }).entries[0];
    const requires = namespace === 'eui' ? ['theme'] : parent === 'BitmapText' ? ['bitmapfont'] : [];
    assert.equal(row.binding, true, symbol);
    assert.equal(row.status, requires.length ? 'conditional' : 'binding', symbol);
    assert.deepEqual(row.requires, requires, symbol);
    assert.equal(row.observedIn, '5.2.7');
    assert.deepEqual(
      catalog.find(entry => entry.symbol === symbol),
      row
    );
  }
  const source = Buffer.from(symbols.join('; ') + ';');
  for (const typescript of new Set([undefined, process.env.EGRET_MIGRATE_TYPESCRIPT])) {
    const review = selection => reviewSelectedApis([{ path: 'src/Main.ts' }], () => source, { typescript, selection });
    const enabled = review({ theme });
    assert.deepEqual(enabled.issues, []);
    for (const name of symbols) assert.ok(enabled.supportedApisUsed.includes(name), name);
    const disabled = review({ modules: [] });
    assert.deepEqual(
      disabled.issues.map(item => item.symbol),
      symbols.filter(name => name.startsWith('eui.'))
    );
    assert.ok(disabled.issues.every(item => item.category === 'binding-disabled'));
  }
});
