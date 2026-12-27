// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { prepareLayout } from '../server/retro-project.mjs';

const baseLayout = { props: [{ id: 'prop' }], overrides: {}, other: { preserve: true } };
const skin = { id: 'skin', kind: 'skin', sceneId: null };
const label = { id: 'label', kind: 'label', parentId: skin.id, x: -10, y: 4, anchor: 'free' };
const list = { id: 'list', kind: 'list', items: ['One', 'Two'], action: 'emit-event', eventName: 'choose' };

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-retro-properties-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'layout.json'), JSON.stringify(baseLayout));
  const prepare = uiWidgets => prepareLayout(dir, { layout: { uiWidgets }, baseLayout });
  const reject = uiWidgets => assert.throws(() => prepare(uiWidgets), { status: 400, code: 'RETRO_INVALID' });
  return { dir, prepare, reject };
}

test('retro layout preserves nested widgets in document order, old layout fields and the existing replacement API', t => {
  const { dir, prepare } = fixture(t);
  const uiWidgets = [
    {
      ...list,
      parentId: 'view',
      rowHeight: 12,
      scrollY: 0,
      strokeColor: '#AABBcC',
      strokeWidth: 16,
      shadowColor: '#010203',
      shadowBlur: 64,
      shadowX: -128,
      shadowY: 128
    },
    label,
    { id: 'view', kind: 'scroll', contentHeight: 100000, scrollY: 100000, parentId: 'panel' },
    { id: 'panel', kind: 'panel', parentId: skin.id, observeDisplay: true, zIndex: -99999 },
    { ...skin, cacheAsBitmap: false, renderTexture: true, radius: 64 },
    { id: 'button', kind: 'scale9-btn', pixelHit: true, parentId: skin.id, zIndex: 99999 },
    { id: 'existing', kind: 'custom', metadata: { kept: true } }
  ];
  assert.deepEqual(prepare(uiWidgets), { ...baseLayout, uiWidgets });
  assert.deepEqual(prepareLayout(dir, { layout: {} }), { ...baseLayout, props: [], uiWidgets: [] });
  assert.throws(() => prepareLayout(dir, { layout: { uiWidgets }, baseLayout: {} }), { code: 'LAYOUT_CONFLICT' });
});

test('retro layout checks every ancestor, scene scope, popup placement and the eight-level limit', t => {
  const { prepare, reject } = fixture(t);
  for (const parentId of [null, false, 0, '', 'missing', label.id, [], {}]) reject([skin, { ...label, parentId }]);
  for (const kind of ['label', 'list', 'scale9-btn', 'popup-panel']) reject([{ ...skin, kind }, label]);
  reject([skin, { ...label, kind: 'popup-panel' }]);
  reject([skin, { ...label, anchor: 'center' }]);
  reject([skin, { ...label, sceneId: 'menu' }]);
  reject([{ ...skin, sceneId: 'menu' }, label]);
  reject([
    { ...skin, sceneId: 'menu' },
    { ...label, sceneId: 'game' }
  ]);
  reject([
    { ...skin, sceneId: 1 },
    { ...label, sceneId: 1 }
  ]);
  reject([
    { ...skin, parentId: 'nested' },
    { id: 'nested', kind: 'panel', parentId: skin.id }
  ]);
  const chain = Array.from({ length: 9 }, (_, i) => ({
    id: 'id' + i,
    kind: 'panel',
    sceneId: 'intro',
    ...(i ? { parentId: 'id' + (i - 1) } : {})
  })).reverse();
  assert.deepEqual(prepare(chain.slice(1)).uiWidgets, chain.slice(1));
  reject(chain);
});

test('retro layout bounds list rows, scroll offsets, text effects and display options before writing', t => {
  const { prepare, reject } = fixture(t);
  const longList = { ...list, items: Array(200).fill('字'.repeat(120)), rowHeight: 256 };
  assert.deepEqual(prepare([longList]).uiWidgets, [longList]);
  reject([{ ...list, action: 'open-popup' }]);
  for (const items of [null, {}, 'x', [0], ['a\nb'], ['a\rb'], ['x'.repeat(121)], Array(201).fill('')])
    reject([{ ...list, items }]);
  for (const key of ['cacheAsBitmap', 'pixelHit', 'observeDisplay', 'renderTexture']) {
    for (const value of [1, null, 'false']) reject([{ ...skin, [key]: value }]);
  }
  for (const key of ['strokeColor', 'shadowColor']) {
    for (const value of [null, 'red', '#fff', '#12345678', '#12345x']) reject([{ ...list, [key]: value }]);
  }
  const scroll = { id: 'view', kind: 'scroll' };
  for (const [item, key, min, max] of [
    [list, 'rowHeight', 12, 256],
    [list, 'scrollY', 0, 100000],
    [scroll, 'scrollY', 0, 100000],
    [scroll, 'contentHeight', 1, 100000],
    [list, 'strokeWidth', 0, 16],
    [list, 'shadowBlur', 0, 64],
    [list, 'shadowX', -128, 128],
    [list, 'shadowY', -128, 128],
    [list, 'zIndex', -99999, 99999]
  ]) {
    for (const value of [min - 1, max + 1, '1', null, true, NaN, Infinity]) reject([{ ...item, [key]: value }]);
  }
  reject([{ ...skin, zIndex: 0.5 }]);
});
