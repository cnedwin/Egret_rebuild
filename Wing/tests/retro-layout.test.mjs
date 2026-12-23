// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advance,
  fitWidget,
  moveBy,
  newWidget,
  patchLayout,
  sceneKey,
  startHistory,
  withEdit
} from '../src/retro-layout.ts';

const size = { width: 640, height: 360 };
const title = { id: 'title', editable: true, kind: 'text', props: { x: 12, y: 18 } };

test('a scene override starts from the global default and keeps other screens and game-authored fields intact', () => {
  const base = {
    overrides: { title: { x: 24, fontSize: 20 }, 'win:title': { text: 'Win' } },
    props: [{ id: 'star', kind: 'coin', score: 5 }],
    extension: { theme: 'forest' }
  };
  const original = structuredClone(base);
  const first = patchLayout(base, size, 'intro', 'title', { x: 37, text: 'Start' }, title);
  const second = patchLayout(first, size, 'intro', 'title', { color: '#001122' }, title);
  assert.deepEqual(base, original);
  assert.equal(first.overrides['intro:title'].color, undefined);
  assert.deepEqual(second, {
    ...original,
    overrides: { ...original.overrides, 'intro:title': { x: 37, fontSize: 20, text: 'Start', color: '#001122' } }
  });
  assert.equal(sceneKey('intro', 'title'), 'intro:title');
  assert.equal(sceneKey(undefined, 'title'), 'title');
  const global = patchLayout(second, size, undefined, 'title', { x: 17 }, title);
  assert.deepEqual(global.overrides.title, { x: 17, fontSize: 20 });
  assert.equal(global.overrides['intro:title'].x, 37);
});

test('an automatic control cannot inherit edits made for a different button in the same position', () => {
  const id = 'wing_ui_2';
  const base = { overrides: { [id]: { signature: 'old', text: 'Continue', x: 120 } } };
  const control = { ...title, id, kind: 'button', signature: 'new' };
  const first = patchLayout(base, size, undefined, id, { x: 32 }, control);
  assert.deepEqual(first.overrides[id], { signature: 'new', x: 32 });
  const second = patchLayout(first, size, undefined, id, { text: 'Play' }, control);
  assert.deepEqual(second.overrides[id], { signature: 'new', text: 'Play', x: 32 });
  for (const box of [
    undefined,
    title,
    { ...control, editable: false },
    { ...control, isSpawnedProp: true },
    { ...control, isUiWidget: true }
  ]) {
    assert.equal(patchLayout(base, size, undefined, id, { text: 'No' }, box), base);
  }
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    assert.equal(patchLayout(base, size, undefined, key, { x: 1 }, { ...title, id: key }), base);
  }
});

test('old safe-area widgets keep their behavior until moved, and a free widget stays inside the scaled edges', () => {
  const old = {
    id: 'gift',
    kind: 'scale9-btn',
    anchor: 'top-right-capsule-safe',
    badge: 'Free',
    action: 'open-popup',
    vendor: 'keep'
  };
  const other = { id: 'market-label', kind: 'label', sceneId: 'market', text: 'Shop' };
  const base = { uiWidgets: [old, other] };
  const styled = patchLayout(base, size, 'intro', old.id, { color: '#ffffff' });
  assert.deepEqual(styled.uiWidgets[0], { ...old, color: '#ffffff' });
  assert.equal(patchLayout(base, size, 'intro', other.id, { text: 'Wrong room' }), base);
  assert.equal(styled.uiWidgets[1], other);
  const moved = patchLayout(styled, size, 'intro', old.id, { x: -100, y: 990, width: 100, height: 40, scale: 2 });
  assert.deepEqual(moved.uiWidgets[0], {
    ...old,
    color: '#ffffff',
    x: 106,
    y: 314,
    width: 100,
    height: 40,
    scale: 2,
    anchor: 'free'
  });
  assert.equal(old.color, undefined);
  assert.equal(old.anchor, 'top-right-capsule-safe');
  const narrow = fitWidget({ ...old, width: 400, height: 300, scale: 2 }, { width: 120, height: 100 });
  assert.deepEqual([narrow.width, narrow.height, narrow.x, narrow.y], [100, 80, 60, 50]);
  // Break caught: a widget of a page that shows more of the design's height held inside the design.
  const taller = { x: 0, y: -140, width: 720, height: 1560 };
  const low = patchLayout(moved, taller, 'intro', old.id, { x: 360, y: 1380 });
  assert.deepEqual([low.uiWidgets[0].x, low.uiWidgets[0].y], [360, 1374]);
  assert.equal(patchLayout(moved, taller, 'intro', old.id, { y: -999 }).uiWidgets[0].y, -94);
  const inMiddle = fitWidget({ ...old, x: undefined, y: undefined }, taller);
  assert.deepEqual([inMiddle.x, inMiddle.y], [360, 640]);
  const popup = newWidget('popup-panel', size, 'intro');
  assert.equal(popup.sceneId, 'intro');
  assert.equal(popup.action, 'close-popup');
  assert.ok(popup.buttonText && popup.bodyText);
  assert.notEqual(popup.id, newWidget('popup-panel', size, 'intro').id);
});

test('drag deltas are in canvas CSS pixels and undo nested scale before snapping to the design grid', () => {
  const frame = { designWidth: 640, designHeight: 360, rect: { left: 34, top: 90, width: 320, height: 120 } };
  const box = { ...title, props: { x: 12, y: 18, parentScaleX: 2, parentScaleY: 1.5 } };
  assert.deepEqual(moveBy(box, frame, 10, 4, false), { x: 22, y: 26 });
  assert.deepEqual(moveBy(box, frame, 10, 4, true), { x: 24, y: 24 });
  const mirrored = { ...title, props: { x: 12, y: 18, parentScaleX: -2 } };
  assert.deepEqual(moveBy(mirrored, frame, 10, 4, false), { x: 2, y: 30 });
});

// Break caught: the page's height taken for the design's where a game that fits its width shows more of its height.
test('drag deltas count in what the page shows, which is more than the design in a page of another shape', () => {
  const screen = { x: 0, y: -140, width: 720, height: 1560 };
  const frame = { designWidth: 720, designHeight: 1280, screen, rect: { left: 0, top: 0, width: 360, height: 780 } };
  assert.deepEqual(moveBy(title, frame, 10, 10, false), { x: 32, y: 38 });
});

test('an edit of a part of a panel holds in every scene, unless the scene has an edit of its own', () => {
  const part = { ...title, id: 'Settings-title', shared: true };
  const first = patchLayout({}, size, 'home', part.id, { text: 'Lamp' }, part);
  assert.deepEqual(first.overrides, { 'Settings-title': { text: 'Lamp' } });
  const own = patchLayout({ overrides: { 'home:Settings-title': { x: 5 } } }, size, 'home', part.id, { y: 6 }, part);
  assert.deepEqual(own.overrides, { 'home:Settings-title': { x: 5, y: 6 } });
});

test('a part of a skin keeps what its box had left beside it, and shows where the stage has it in another page', () => {
  const room = { width: 400, height: 1176 };
  const part = { ...title, props: { x: 100, y: 1057, room } };
  const moved = patchLayout({}, size, 'home', 'title', { x: 60, y: 940 }, part);
  assert.deepEqual(moved.overrides['home:title'], { x: 60, y: 940, room });
  const patch = patchLayout(moved, size, 'home', 'title', { color: '#66ffcc' }, part).overrides['home:title'];
  assert.deepEqual(patch, { x: 60, y: 940, room, color: '#66ffcc' });
  assert.deepEqual(withEdit(part, patch).props, patch);
  const taller = { ...part, props: { x: 60, y: 1218, room: { width: 400, height: 1454 } } };
  assert.deepEqual(withEdit(taller, patch).props, { ...taller.props, color: '#66ffcc' });
});

test('undo and redo restore exact drafts, skip identical snapshots, and bound retained edits', () => {
  const empty = startHistory({});
  assert.equal(advance(empty, 'undo'), empty);
  assert.equal(advance(empty, 'redo'), empty);
  const first = advance(empty, { overrides: { title: { x: 1 } } });
  const second = advance(first, { overrides: { title: { x: 2 } } });
  const undo = advance(second, 'undo');
  assert.equal(undo.draft, first.draft);
  assert.equal(advance(undo, structuredClone(first.draft)), undo);
  assert.equal(advance(undo, 'redo').draft, second.draft);
  const branch = advance(undo, { overrides: { title: { x: 3 } } });
  assert.equal(advance(branch, 'redo'), branch);
  let current = empty;
  for (let x = 1; x <= 70; x++) current = advance(current, { overrides: { title: { x } } });
  assert.equal(current.past.length, 60);
  for (let i = 0; i < 61; i++) current = advance(current, 'undo');
  assert.equal(current.draft.overrides.title.x, 10);
  assert.equal(current.future.length, 60);
});

test('alignment undoes the parent transform and copied controls never redirect a missing popup', async () => {
  const { alignBox, placeCopy, removeWidget, sourceLink, assistantContext } = await import('../src/retro-layout.ts');
  const frame = { designWidth: 640, designHeight: 360, rect: { width: 320, height: 180 } };
  const box = { ...title, left: 40, top: 10, width: 40, height: 20, props: { ...title.props, parentScaleX: 2 } };
  assert.deepEqual(alignBox(box, frame, 'middle-x'), { x: 112, y: 18 });
  assert.deepEqual(alignBox(box, frame, 'bottom'), { x: 12, y: 318 });
  const popup = { kind: 'popup-panel', id: 'inbox', sceneId: 'menu' };
  const open = {
    kind: 'scale9-btn',
    id: 'read',
    popupId: 'inbox',
    action: 'open-popup',
    sceneId: 'menu',
    width: 80,
    height: 44,
    x: 80,
    y: 28
  };
  const moved = placeCopy(open, [popup], size, 'intro');
  assert.equal(moved.action, 'none');
  assert.equal(moved.popupId, undefined);
  assert.equal(moved.sceneId, 'intro');
  assert.notEqual(moved.id, open.id);
  const cloned = placeCopy(open, [popup], size, 'menu');
  assert.equal(cloned.popupId, 'inbox');
  assert.equal(removeWidget([open, popup], 'inbox')[0].action, 'none');
  assert.equal(removeWidget([open, popup], 'read')[0], popup);
  const files = [
    { path: 'src/main.ts', content: 'await wingPlay({\n async setup(g, wing) {\n  wing.state({score:0});\n }\n});' }
  ];
  const event = sourceLink(files, { ...open, action: 'emit-event', eventName: 'see' });
  assert.equal(event.path, 'src/main.ts');
  assert.equal(event.line, 2);
  assert.match(event.code, /wing\.onUiEvent\("see"/);
  const link = sourceLink(files, undefined, { ...box, source: 'src/main.ts:3' });
  assert.equal(link.line, 3);
  const context = assistantContext(
    { ...frame, boxes: [{ ...box, props: { ...box.props, text: 'Private text', color: '#ffddee' } }] },
    box,
    []
  );
  assert.ok(!JSON.stringify(context).includes('Private text'));
  assert.match(context.style, /#ffddee/);
});
