// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import * as sdk from '@egret/engine';
import { createBitmapText, parseBitmapFont, layoutBitmapText } from '@egret/engine/bitmapfont';
import { createLegacyBindings } from '../../tools/egret-migrate/legacy-web.mjs';
import { bitmapFontResources } from '../../tools/egret-migrate/compat/bitmap-label.mjs';

import { compileExml } from '../../tools/egret-migrate/exml.mjs';

const fonts = { createBitmapText, parseBitmapFont, layoutBitmapText };
async function migrated(t, isMobile = false, exmls = []) {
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
    { ...sdk, ...fonts },
    game,
    {
      width: 320,
      height: 180,
      projectId: 'p_classic_members',
      theme: { skins: {}, exmls },
      resources: { root: 'r/', configUrl: 'r/config.json', resources: [], groups: [] }
    },
    { storage: () => ({}), now: () => 0, environment: { isMobile } }
  ).api;
}

test('editor locks stay out of runtime skins, skew and tile alignment retain their authored values', () => {
  const source =
    '<e:Skin xmlns:e="http://ns.egret.com/eui" class="Demo">' +
    '<e:Group locked="true"><e:layout><e:TileLayout orientation="rows" horizontalAlign="left" verticalAlign="middle" rowAlign="top"/></e:layout>' +
    '<e:Image locked="false"/><e:Button skewY="180" skewX="-30"/></e:Group></e:Skin>';
  const tile = compileExml(source).root.children[0];
  assert.deepEqual(tile.properties, {});
  assert.deepEqual(tile.children[0].properties, {});
  assert.deepEqual(tile.children[1].properties, { skewY: 180, skewX: -30 });
  assert.deepEqual(tile.layout.properties, {
    orientation: 'rows',
    horizontalAlign: 'left',
    verticalAlign: 'middle',
    rowAlign: 'top'
  });
  for (const invalid of [
    source.replace('locked="true"', 'locked="maybe"'),
    source.replace('middle', 'left'),
    source.replace('180', 'NaN')
  ])
    assert.throws(() => compileExml(invalid), { code: 'MIGRATE_EXML_UNSUPPORTED' });
});

test('classic tile rows position, justify and reflow items within each cell', async t => {
  const { egret, eui } = await migrated(t);
  const tiles = new eui.Group();
  tiles.width = 90;
  tiles.height = 50;
  const layout = new eui.TileLayout();
  layout.orientation = eui.TileOrientation.ROWS;
  layout.rowAlign = eui.RowAlign.TOP;
  layout.columnAlign = eui.ColumnAlign.LEFT;
  layout.columnWidth = 40;
  layout.rowHeight = 20;
  layout.horizontalGap = layout.verticalGap = 4;
  layout.horizontalAlign = egret.HorizontalAlign.LEFT;
  layout.verticalAlign = egret.VerticalAlign.MIDDLE;
  tiles.layout = layout;
  for (let i = 0; i < 3; i++) {
    const item = new eui.Group();
    item.width = 10;
    item.height = 8;
    tiles.addChild(item);
  }
  egret.MainContext.instance.stage.addChild(tiles);
  const coords = () => tiles.elementsContent.map(item => [item.x, item.y, item.width, item.height]);
  assert.deepEqual(coords(), [
    [0, 6, 10, 8],
    [44, 6, 10, 8],
    [0, 30, 10, 8]
  ]);
  layout.horizontalAlign = egret.HorizontalAlign.CENTER;
  layout.verticalAlign = egret.VerticalAlign.JUSTIFY;
  layout.columnAlign = eui.ColumnAlign.JUSTIFY_USING_GAP;
  layout.rowAlign = eui.RowAlign.JUSTIFY_USING_HEIGHT;
  assert.deepEqual(coords(), [
    [15, 0, 10, 23],
    [65, 0, 10, 23],
    [15, 27, 10, 23]
  ]);
  layout.horizontalAlign = egret.HorizontalAlign.RIGHT;
  layout.verticalAlign = egret.VerticalAlign.BOTTOM;
  assert.deepEqual(coords(), [
    [80, 42, 10, 8],
    [30, 42, 10, 8],
    [80, 15, 10, 8]
  ]);
  assert.throws(
    () => {
      layout.orientation = eui.TileOrientation.COLUMNS;
    },
    { code: 'LEGACY_EUI_UNSUPPORTED' }
  );
});

test('custom EUI image subclasses can run their creation callbacks and keep skew transforms', async t => {
  const { egret, eui } = await migrated(t);
  const log = [];
  class Icon extends eui.Image {
    createChildren() {
      super.createChildren();
      log.push('creating');
    }
    childrenCreated() {
      super.childrenCreated();
      log.push('created');
    }
  }
  eui.registerCustomComponent('ui.Icon', Icon);
  const icon = new Icon();
  icon.skewY = 180;
  egret.MainContext.instance.stage.addChild(icon);
  assert.deepEqual(log, ['creating', 'created']);
  assert.equal(icon.skewY, 180);
  assert.throws(() => eui.registerCustomComponent('ui.Icon', class extends eui.Image {}), {
    code: 'LEGACY_EUI_UNSUPPORTED'
  });
  assert.throws(() => eui.registerCustomComponent('ui.Other', class {}), { code: 'LEGACY_EUI_UNSUPPORTED' });
});

test('declared tween groups animate only local skin parts and detach with their skin', async t => {
  const xml =
    '<e:Skin class="Menu" xmlns:e="http://ns.egret.com/eui" xmlns:w="http://ns.egret.com/wing" xmlns:t="egret.tween.*">' +
    '<w:Declarations><t:TweenGroup id="entry"><t:TweenItem target="{logo}"><t:Set/><t:Wait duration="10"/><t:To duration="40" ease="bounceOut"><t:props><e:Object x="{40}" alpha="{1}"/></t:props></t:To></t:TweenItem></t:TweenGroup></w:Declarations>' +
    '<e:Image id="logo"/></e:Skin>';
  const skin = compileExml(xml);
  for (const value of [
    xml.replace('x="{40}"', 'x="{host.value}"'),
    xml.replace('x="{40}"', 'other="{40}"'),
    xml.replace('bounceOut', 'constructor'),
    xml.replace('{logo}', '{random}'),
    xml.replace('{logo}', '{root.part}')
  ])
    assert.throws(() => compileExml(value), { code: 'MIGRATE_EXML_UNSUPPORTED' });
  const { egret, eui } = await migrated(t, false, [
    skin,
    compileExml('<e:Skin class="Empty" xmlns:e="http://ns.egret.com/eui"/>')
  ]);
  const view = new eui.Component();
  view.skinName = 'Menu';
  const logo = view.logo;
  view.entry.play(0);
  assert.equal(egret.Tween.hasActiveTweens(logo), true);
  view.entry.pause();
  assert.equal(egret.Tween.hasActiveTweens(logo), false);
  view.entry.play();
  assert.equal(egret.Tween.hasActiveTweens(logo), true);
  view.skinName = 'Empty';
  assert.equal(egret.Tween.hasActiveTweens(logo), false);
  assert.equal(view.entry, null);
});

function constants({ egret, eui }) {
  return [
    egret.HorizontalAlign.JUSTIFY,
    egret.VerticalAlign.JUSTIFY,
    egret.HorizontalAlign.CONTENT_JUSTIFY,
    egret.VerticalAlign.CONTENT_JUSTIFY,
    egret.MainContext.DEVICE_PC,
    egret.MainContext.DEVICE_MOBILE,
    egret.MainContext.deviceType,
    egret.BitmapText.EMPTY_FACTOR,
    eui.TileOrientation.ROWS,
    eui.TileOrientation.COLUMNS,
    eui.RowAlign.TOP,
    eui.RowAlign.JUSTIFY_USING_HEIGHT,
    eui.RowAlign.JUSTIFY_USING_GAP,
    eui.ColumnAlign.LEFT,
    eui.ColumnAlign.JUSTIFY_USING_WIDTH,
    eui.ColumnAlign.JUSTIFY_USING_GAP
  ];
}

test('classic web and mobile environments expose distinct device values and both layout alignments', async t => {
  for (const mobile of [false, true]) {
    const api = await migrated(t, mobile);
    assert.deepEqual(constants(api), [
      'justify',
      'justify',
      'contentJustify',
      'contentJustify',
      'web',
      'native',
      mobile ? 'native' : 'web',
      0.33,
      'rows',
      'columns',
      'top',
      'justifyUsingHeight',
      'justifyUsingGap',
      'left',
      'justifyUsingWidth',
      'justifyUsingGap'
    ]);
    const layout = new api.eui.VerticalLayout();
    layout.horizontalAlign = api.egret.HorizontalAlign.CONTENT_JUSTIFY;
    layout.verticalAlign = api.egret.VerticalAlign.JUSTIFY;
    assert.deepEqual([layout.horizontalAlign, layout.verticalAlign], ['contentJustify', 'justify']);
  }
});

test('a missing space uses the first nonempty classic frame, preserving authored space advances and source data', async t => {
  const { egret } = await migrated(t);
  const resources = bitmapFontResources(fonts);
  const base = { A: { x: 0, y: 0, w: 3, h: 4, offY: 2 }, B: { x: 3, y: 0, w: 6, h: 8, sourceH: 13 } };
  for (const [space, width] of [
    [undefined, Math.ceil((4 + 2) * egret.BitmapText.EMPTY_FACTOR)],
    [{ x: 0, y: 0, w: 0, h: 0, sourceW: 7 }, 7]
  ]) {
    const source = { file: 'page.png', frames: { ...base, ...(space ? { ' ': space } : {}) } };
    const saved = structuredClone(source);
    const resource = await resources.load(source, 'page.png', async () => ({ release() {} }));
    try {
      const layout = resources.measure(resource.value, 'A B');
      assert.equal(layout.width, 3 + width + 6);
      assert.equal(layout.height, 13);
      assert.deepEqual(source, saved);
    } finally {
      resource.dispose();
    }
  }
});

function watch({ egret, eui }) {
  const dispatcher = new egret.EventDispatcher();
  const seen = [];
  const row = { data: { id: 'leaf' }, itemIndex: 17 };
  const entries = [row.data],
    previously = [{}];
  function listen(klass, type, read) {
    dispatcher.addEventListener(
      type,
      e => {
        seen.push([
          type,
          e instanceof klass,
          e instanceof egret.Event,
          e.target === dispatcher,
          e.currentTarget === dispatcher,
          e.bubbles,
          e.cancelable,
          ...read(e)
        ]);
        if (e.cancelable) e.preventDefault();
      },
      null
    );
  }
  const { UIEvent, ItemTapEvent, CollectionEvent } = eui;
  const { MovieClipEvent } = egret;
  listen(CollectionEvent, 'col', e => [
    e.kind,
    e.location,
    e.oldLocation,
    e.items === entries,
    e.oldItems === previously,
    e.items.length,
    e.oldItems.length
  ]);
  listen(ItemTapEvent, 'tap', e => [e.itemIndex, e.item === row.data, e.itemRenderer === row]);
  listen(MovieClipEvent, 'clip', e => [e.frameLabel]);
  listen(UIEvent, 'close', () => []);
  const results = [
    CollectionEvent.dispatchCollectionEvent(dispatcher, 'col', 'replace', '3.9', -4.9, entries, previously),
    CollectionEvent.dispatchCollectionEvent(dispatcher, 'col', 'refresh'),
    ItemTapEvent.dispatchItemTapEvent(dispatcher, 'tap', row),
    MovieClipEvent.dispatchMovieClipEvent(dispatcher, 'clip', 'hit'),
    MovieClipEvent.dispatchMovieClipEvent(dispatcher, 'clip'),
    UIEvent.dispatchUIEvent(dispatcher, 'close', true, true),
    UIEvent.dispatchUIEvent(dispatcher, 'close'),
    ItemTapEvent.dispatchItemTapEvent(dispatcher, 'missing', null)
  ];
  return { results, seen };
}
test('typed event helpers dispatch classic payloads and return the cancellation result without leaking previous values', async t => {
  const { results, seen } = watch(await migrated(t));
  assert.deepEqual(results, [true, true, true, true, true, false, true, true]);
  const base = (type, bubbles = false, cancelable = false) => [type, true, true, true, true, bubbles, cancelable];
  assert.deepEqual(seen, [
    [...base('col'), 'replace', 3, -4, true, true, 1, 1],
    [...base('col'), 'refresh', 0, 0, false, false, 0, 0],
    [...base('tap'), 17, true, true],
    [...base('clip'), 'hit'],
    [...base('clip'), null],
    base('close', true, true),
    base('close')
  ]);
});

test('event constructors, live collection changes and nested dispatch preserve their concrete types', async t => {
  const { egret, eui } = await migrated(t);
  const direct = new egret.MovieClipEvent('frame', true, false, 'intro');
  assert.deepEqual([direct.type, direct.bubbles, direct.frameLabel], ['frame', true, 'intro']);
  const defaults = new eui.ItemTapEvent('tap');
  assert.deepEqual([defaults.item, defaults.itemIndex, defaults.itemRenderer], [null, -1, null]);
  const collection = new eui.ArrayCollection([]);
  const seen = [];
  collection.addEventListener(
    eui.CollectionEvent.COLLECTION_CHANGE,
    e => {
      seen.push([e instanceof eui.CollectionEvent, e.kind, e.location, e.items[0]]);
      if (e.location === 0) collection.addItem('nested');
      seen.push([e.location, e.items[0]]);
    },
    null
  );
  collection.addItem('outer');
  assert.deepEqual(seen, [
    [true, 'add', 0, 'outer'],
    [true, 'add', 1, 'nested'],
    [1, 'nested'],
    [0, 'outer']
  ]);
});

test('a closing panel honors cancellation and bubbles UIEvent to its parent', async t => {
  const { egret, eui } = await migrated(t);
  const parent = new eui.Group(),
    panel = new eui.Panel(),
    button = new eui.Button();
  parent.addChild(panel);
  panel.addChild(button);
  panel.partAdded('closeButton', button);
  const seen = [];
  panel.addEventListener(
    eui.UIEvent.CLOSING,
    e => {
      seen.push(['closing', e instanceof eui.UIEvent, e.cancelable]);
      if (seen.length === 1) e.preventDefault();
    },
    panel
  );
  parent.addEventListener(
    eui.UIEvent.CLOSING,
    e => seen.push(['parent', e.target === panel, e.isDefaultPrevented()]),
    parent
  );
  const click = () => egret.TouchEvent.dispatchTouchEvent(button, egret.TouchEvent.TOUCH_TAP, true, false);
  click();
  assert.equal(panel.parent, parent);
  click();
  assert.equal(panel.parent, undefined);
  assert.deepEqual(seen, [
    ['closing', true, true],
    ['parent', true, true],
    ['closing', true, true],
    ['parent', true, false]
  ]);
});

test('no-listener short circuit, return propagation and exception cleanup follow the classic helpers', async t => {
  const { egret, eui } = await migrated(t);
  let calls = 0;
  const idle = {
    hasEventListener: () => false,
    dispatchEvent: () => {
      calls++;
      return false;
    }
  };
  assert.equal(eui.UIEvent.dispatchUIEvent(idle, 'close', true, true), true);
  assert.equal(eui.ItemTapEvent.dispatchItemTapEvent(idle, 'tap', null), true);
  assert.equal(eui.CollectionEvent.dispatchCollectionEvent(idle, 'col', 'add'), true);
  assert.equal(calls, 0);
  assert.equal(egret.MovieClipEvent.dispatchMovieClipEvent(idle, 'frame'), false);
  assert.equal(calls, 1);
  const thrown = new Error('consumer failed');
  let retained;
  const target = {
    hasEventListener: () => true,
    dispatchEvent: event => {
      retained = event;
      throw thrown;
    }
  };
  assert.throws(
    () => eui.ItemTapEvent.dispatchItemTapEvent(target, 'tap', { data: {}, itemIndex: 5 }),
    err => err === thrown
  );
  assert.deepEqual([retained.item, retained.itemRenderer], [null, null]);
  assert.throws(
    () => eui.CollectionEvent.dispatchCollectionEvent(target, 'add', 'add', 1, 2, [1], [2]),
    err => err === thrown
  );
  assert.deepEqual([retained.items, retained.oldItems], [null, null]);
});

test('supplied Egret 5.2.7 modules and migrated web bindings agree on constants, payloads and return values', {
  skip: !process.env.EGRET_MIGRATE_REFERENCE_527 && 'Supply the original Egret 5.2.7 build directory.'
}, async t => {
  const modules = [];
  for (const [name, digest] of [
    ['egret', '032c11f385165b66b4a4bbcd4e199f0ae07aeeca359c0b5bb344067a4257c690'],
    ['game', 'd9091440c3c3528bb5515615b963cf2914618cdb39ae9d73b148ecb55470d408'],
    ['eui', '146f21be584e6fab092d8d1a031b29b4b5d03e4f07ad4e77ba9c2dfd5b9c0686']
  ]) {
    const bytes = fs.readFileSync(path.join(process.env.EGRET_MIGRATE_REFERENCE_527, name, name + '.js'));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), digest);
    modules.push(new vm.Script(bytes.toString('utf8'), { filename: name + '.js' }));
  }
  for (const mobile of [false, true]) {
    const context = vm.createContext({ console, navigator: { userAgent: mobile ? 'Mobile' : 'Mac' } });
    vm.runInContext('window=this;self=this;', context);
    for (const module of modules) module.runInContext(context);
    const api = await migrated(t, mobile);
    assert.deepEqual(constants(api), constants(context));
    assert.deepEqual(watch(api), watch(context));
    const descriptor = {
      file: 'page.png',
      frames: { A: { x: 0, y: 0, w: 3, h: 4, offY: 2 }, B: { x: 3, y: 0, w: 6, h: 8, sourceH: 13 } }
    };
    const label = new context.egret.BitmapText();
    label.font = new context.egret.BitmapFont(new context.egret.Texture(), descriptor);
    label.text = 'A B';
    const resources = bitmapFontResources(fonts);
    const ref = await resources.load(descriptor, 'page.png', async () => ({ release() {} }));
    try {
      const measured = resources.measure(ref.value, 'A B');
      assert.deepEqual([measured.width, measured.height], [label.textWidth, label.textHeight]);
    } finally {
      ref.dispose();
    }
  }
});
