// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { adopt, arrange, copyBranches, translate } from '../src/retro-arrange.ts';
import {
  advance,
  canParent,
  newWidget,
  removeWidget,
  startHistory,
  brushFor,
  applyBrush
} from '../src/retro-layout.ts';

const area = { width: 640, height: 480 };
const frame = { designWidth: area.width, designHeight: area.height, boxes: [], currentScene: 'home' };
function widget(kind, id, opts) {
  return { ...newWidget(kind, area, 'home'), id, ...opts };
}
const skin = widget('skin', 'card', { scale: 2 });
const scroll = widget('scroll', 'news', { parentId: skin.id, x: 12, y: 18, scrollY: 40, scale: 0.5 });
const caption = widget('label', 'caption', { x: 364, y: 260, width: 80 });
test('legacy widgets inherit runtime sizes and reparent from the clamped position in a narrow viewport', () => {
  const old = { id: 'old', kind: 'label', text: 'Hello', x: 120, y: 180 };
  const parent = { ...skin, sceneId: null, scale: 1, x: 510, y: 180, width: 200, height: 100 };
  const view = { width: 360, height: 640 };
  const boxes = [
    { id: parent.id, props: { x: 254, y: 180 } },
    { id: 'old', props: { x: 120, y: 180 }, uiSpec: { width: 177, height: 37 } }
  ];
  const child = adopt([old, parent], old, parent, view, boxes);
  assert.deepEqual([child.x, child.y, child.width, child.height], [-134, 0, 177, 37]);
  const oldChild = { ...old, parentId: parent.id };
  const { copies } = copyBranches([parent, oldChild], ['old'], [parent, oldChild], view);
  assert.deepEqual([copies[0].width, copies[0].height], [180, 36]);
  assert.ok([copies[0].x, copies[0].y].every(Number.isFinite));
  const layout = { uiWidgets: [{ ...old, sceneId: 'home' }, caption] };
  const aligned = arrange(layout, ['old', 'caption'], { ...frame, boxes }, 'middle-y');
  assert.ok(aligned.uiWidgets.every(w => Number.isFinite(w.y)));
});
test('reparenting accounts for nested scales, scroll offset and live anchored roots', () => {
  const all = [caption, scroll, skin];
  const nested = adopt(all, caption, scroll, area, []);
  assert.deepEqual([nested.x, nested.y, nested.parentId], [20, 24, scroll.id]);
  const back = adopt([nested, scroll, skin], nested, undefined, area, []);
  assert.deepEqual([back.x, back.y, back.parentId], [364, 260, undefined]);
  const corner = { ...skin, anchor: 'top-left-safe' };
  const fromAnchor = adopt([caption, corner], caption, corner, area, [{ id: skin.id, props: { x: 200, y: 150 } }]);
  assert.deepEqual([fromAnchor.x, fromAnchor.y], [82, 55]);
});
test('reparenting rejects cross-scene nodes, modal nesting, cycles and over-deep subtrees', () => {
  assert.equal(canParent([skin, scroll], skin, scroll), false);
  assert.equal(canParent([skin, scroll], scroll, skin), true);
  assert.equal(canParent([skin], { ...caption, sceneId: 'end' }, skin), false);
  assert.equal(canParent([skin], widget('popup-panel', 'notice'), skin), false);
  assert.equal(canParent([caption], skin, caption), false);
  const levels = Array.from({ length: 7 }, (_, i) =>
    widget('skin', 'n' + i, { parentId: i ? 'n' + (i - 1) : undefined })
  );
  const tree = [...levels, skin, scroll];
  assert.equal(canParent(tree, skin, levels[5]), true);
  assert.equal(canParent(tree, skin, levels[6]), false);
  assert.equal(canParent(tree, caption, levels[6]), true);
});
test('subtree copy remaps internal popup links and parents in arbitrary file order, and deletion never leaves orphans', () => {
  const modal = widget('popup-panel', 'win');
  const open = widget('scale9-btn', 'open', { parentId: scroll.id, action: 'open-popup', popupId: modal.id });
  const all = [open, modal, scroll, skin];
  const { copies, roots } = copyBranches(all, [skin.id, modal.id], all, area, 'home');
  assert.equal(copies.length, 4);
  assert.equal(copies[0].popupId, roots[1]);
  assert.equal(copies[0].parentId, copies[2].id);
  assert.equal(copies[2].parentId, roots[0]);
  assert.deepEqual(removeWidget([...all, ...copies], roots), all);
  assert.deepEqual(removeWidget(all, skin.id), [modal]);
  const reuse = copyBranches(all, [scroll.id], [], area, 'shop', [], true).copies;
  assert.equal(reuse[1].parentId, undefined);
  assert.equal(reuse[0].action, 'none');
  assert.equal(reuse[0].parentId, reuse[1].id);
  assert.ok(reuse.every(w => w.sceneId === 'shop'));
});
test('distribute by painted edges and undo all siblings at once, even for different sizes and scales', () => {
  const items = [
    widget('panel', 'a', { width: 80, x: 80, y: 100 }),
    widget('label', 'b', { width: 40, x: 200, scale: 2, y: 180 }),
    widget('panel', 'c', { width: 100, x: 410, y: 310 })
  ];
  const layout = { uiWidgets: items, other: 'keep' };
  const ids = ['c', 'b', 'a'];
  const spaced = arrange(layout, ids, frame, 'space-x');
  assert.equal(spaced.uiWidgets[1].x, 240);
  const aligned = arrange(spaced, ids, frame, 'top');
  assert.deepEqual(
    aligned.uiWidgets.map(w => w.y - (w.height * (w.scale || 1)) / 2),
    [25, 25, 25]
  );
  assert.equal(aligned.other, 'keep');
  assert.equal(advance(advance(startHistory(spaced), aligned), 'undo').draft, spaced);
  assert.equal(arrange(layout, ['a', 'b'], frame, 'space-x'), layout);
  const mixed = { uiWidgets: [...items, { ...scroll, id: 'd' }] };
  assert.equal(arrange(mixed, ['a', 'd'], frame, 'top'), mixed);
});
test('a multi-drag stops at the first boundary and preserves sibling separations', () => {
  const layout = {
    uiWidgets: [widget('label', 'a', { width: 80, x: 80 }), widget('label', 'b', { width: 40, x: 250 })]
  };
  const moved = translate(layout, area, ['a', 'b'], [], { x: -200, y: 15 });
  assert.deepEqual(
    moved.uiWidgets.map(w => [w.x, w.y]),
    [
      [46, 255],
      [216, 255]
    ]
  );
  assert.deepEqual(
    layout.uiWidgets.map(w => w.x),
    [80, 250]
  );
  assert.equal(translate(moved, area, ['a', 'b'], [], { x: -1, y: 0 }), moved);
});
test('the style brush copies text effects without transferring layout, events or display policies', () => {
  const paint = brushFor({ ...caption, shadowX: 4, strokeWidth: 2, shadowColor: '#adcbaa', cacheAsBitmap: true });
  const patch = applyBrush(paint, caption);
  assert.equal(patch.shadowX, 4);
  assert.equal(patch.strokeWidth, 2);
  assert.equal(patch.cacheAsBitmap, undefined);
  assert.equal(patch.x, undefined);
  assert.equal(applyBrush(paint).shadowColor, undefined);
});
