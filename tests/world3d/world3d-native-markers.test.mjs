// SPDX-License-Identifier: Apache-2.0
// Native World3D marker layout over genuine engine display trees. The canvas
// rectangles are a controlled browser port; the paired browser fixture checks the actual DOM/SDK.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine, DisplayObjectContainer, Sprite } from '@egret/engine';
import { createPerspectiveCamera3D, Object3D, projectToViewport3D } from '@egret/engine/world3d';
import * as webgl2 from '@egret/engine/webgl2/world3d';
import * as webgpu from '@egret/engine/webgpu/world3d';
import { host } from '../helpers/engine.mjs';
import { createPointerInput, createKeyboardInput } from '@egret/engine/input';
import { createUiSemantics } from '@egret/engine/ui/semantics';

const close = (a, b, e = 1e-6) => Math.abs(a - b) < e;
const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
async function fixture(t) {
  const engine = await createEngine({ host: host().adapter }),
    scope = engine.createScope();
  t.after(() => engine.dispose());
  const camera = createPerspectiveCamera3D({ fov: 90, near: 0.1, far: 100 });
  camera.aspect = 2;
  let sceneRect = rect(36, 24, 800, 400),
    overlayRect = sceneRect;
  let screen = { width: 800, height: 400, safe: { x: 40, y: 20, width: 720, height: 360 } };
  const sceneCanvas = { getBoundingClientRect: () => sceneRect };
  const overlay = {
    canvas: { getBoundingClientRect: () => overlayRect },
    game: {
      stage: engine.stage,
      scope,
      get screen() {
        return screen;
      }
    }
  };
  const resize = (scene, next, s) => {
    sceneRect = scene;
    overlayRect = next;
    screen = s;
    camera.aspect = scene.width / scene.height;
  };
  const make = (x = -10, y = -5, w = 20, h = 10) => {
    const s = scope.use(new Sprite());
    s.graphics.beginFill(0x55ffaa).drawRect(x, y, w, h).endFill();
    return s;
  };
  const layer = webgl2.createOverlayScreenMarkers3D({ overlay, sceneCanvas, camera });
  return { engine, scope, sceneCanvas, overlay, camera, resize, make, layer };
}

test('NM01 native marker factory and type-compatible entry are shared by the two browser backends', () => {
  assert.equal(typeof webgl2.createOverlayScreenMarkers3D, 'function');
  assert.equal(webgpu.createOverlayScreenMarkers3D, webgl2.createOverlayScreenMarkers3D);
});

test('NM02 a borrowed native display follows the same projection and never steals input, even with interactive children', async t => {
  const { engine, scope, camera, make, layer } = await fixture(t);
  const under = make(0, 0, 30, 30);
  under.x = 385;
  under.y = 185;
  under.touchEnabled = true;
  under.hitArea = { x: 0, y: 0, width: 30, height: 30 };
  engine.stage.addChild(under);
  const display = scope.use(new DisplayObjectContainer()),
    child = make(-10, -5, 20, 10);
  child.touchEnabled = true;
  child.hitArea = { x: -10, y: -5, width: 20, height: 10 };
  display.addChild(child);
  display.touchEnabled = true;
  display.x = 7;
  display.y = 9;
  const hero = new Object3D();
  hero.setPosition(0, 0, -10);
  const marker = layer.add(display, { target: hero, offset: [0, 0, 0] });
  layer.update();
  const expected = projectToViewport3D(camera, [0, 0, -10], 800, 400);
  assert.ok(marker.visible && close(marker.point.x, expected.x) && close(marker.point.y, expected.y));
  const a = child.localToGlobal(-10, -5),
    b = child.localToGlobal(10, 5);
  assert.ok(
    close((a.x + b.x) / 2, expected.x) && close((a.y + b.y) / 2, expected.y),
    'the measured extent is centered, not the display origin'
  );
  assert.equal(
    engine.stage.hitTest(400, 200),
    under,
    'native marker root admits no pointer, even when descendants were interactive'
  );
  assert.equal(display.x, 7);
  assert.equal(display.y, 9);
  assert.equal(child.touchEnabled, true);
  marker.dispose();
  assert.equal(display.parent, undefined);
  assert.equal(display.isDisposed, false);
  assert.equal(layer.markers.length, 0);
  assert.equal(display.x, 7);
  assert.equal(display.y, 9);
  layer.dispose();
});

test('NM03 asymmetric safe margins, extent and anchor keep every marker footprint in the live safe rectangle', async t => {
  const { make, layer } = await fixture(t);
  const m = layer.add(make(), {
    target: [50, 0, -10],
    clampToEdge: true,
    area: 'safe',
    margin: { left: 4, top: 12, right: 30, bottom: 8 },
    extent: { width: 60, height: 20 }
  });
  layer.update();
  assert.equal(m.onEdge, true);
  assert.ok(m.visible);
  assert.ok(close(m.point.x, 700), 'safe right 760 - right margin30 - half extent30');
  assert.ok(close(m.point.y, 200));
  m.retarget([0, 0, 10]);
  layer.update();
  assert.ok(close(m.point.y, 362), 'straight behind clamps down, respecting bottom margin and footprint');
  const screenMarker = layer.add(make(), {
    target: [50, 0, -10],
    clampToEdge: true,
    area: 'screen',
    anchor: { x: 1, y: 0.5 }
  });
  layer.update();
  assert.ok(close(screenMarker.point.x, 800), 'right edge anchored to the full screen');
  const clipped = layer.add(make(), { target: [17.95, 0, -10], area: 'safe' });
  layer.update();
  assert.equal(clipped.visible, false, 'an otherwise on-screen point may not put its label under the safe edge');
  const huge = layer.add(make(), { target: [0, 0, -10], extent: { width: 2000, height: 20 }, clampToEdge: true });
  layer.update();
  assert.equal(huge.visible, false, 'no feasible anchor, not an inverted clamp');
});

test('NM04 live containment/cropping and different axis ratios map scene CSS projection into stage units', async t => {
  const { resize, make, layer } = await fixture(t);
  resize(rect(36, 24, 800, 400), rect(236, 24, 400, 400), {
    width: 200,
    height: 400,
    safe: { x: 0, y: 0, width: 200, height: 400 }
  });
  const marker = layer.add(make(), { target: [5, 0, -10], area: 'screen' });
  layer.update();
  // Scene x = 500, overlay left is 200 CSS px within that scene, and X scale is 2px/unit.
  assert.ok(close(marker.point.x, 150) && close(marker.point.y, 200));
  resize(rect(36, 24, 400, 800), rect(36, -176, 400, 1200), {
    width: 400,
    height: 600,
    safe: { x: 0, y: 0, width: 400, height: 600 }
  });
  marker.retarget([0, 0, -10]);
  layer.update();
  assert.ok(close(marker.point.x, 200) && close(marker.point.y, 300));
  const edge = layer.add(make(), { target: [0, 100, -10], area: 'screen', margin: { top: 20 }, clampToEdge: true });
  layer.update();
  // The overlay extends beyond the scene. Its visible top is logical Y=100,
  // 20 CSS px converts to 10 units, then the height of the marker adds 5.
  assert.ok(close(edge.point.y, 115));
});

test('NM05 pooled marker retargeting, enable/hide and overlay scope cancellation leave borrowed display ownership intact', async t => {
  const { engine, scope, make, layer } = await fixture(t);
  const pool = Array.from({ length: 44 }, (_, i) => layer.add(make(), { target: [i % 5, 0, -10] }));
  layer.update();
  assert.equal(layer.markers.length, 44);
  const first = pool[0],
    display = first.display,
    holder = display.parent;
  first.setVisible(false);
  layer.update();
  assert.equal(first.visible, false);
  first.retarget([0, 2, -10]);
  first.setVisible(true);
  layer.update();
  assert.ok(first.visible && first.point.y < 200);
  assert.equal(first.display.parent, holder);
  first.retarget([0, 0, -90]);
  const far = layer.add(make(), { target: [0, 0, -90], maxDistance: 50 });
  const behind = layer.add(make(), { target: [0, 0, 10] });
  layer.update();
  assert.equal(far.visible, false);
  assert.equal(behind.visible, false);
  // A marker layer borrows its displays: manual removal retires the holder, not the display.
  first.dispose();
  assert.equal(display.isDisposed, false);
  assert.equal(display.parent, undefined);
  const scope2 = engine.createScope(),
    borrowed = scope2.use(new Sprite());
  borrowed.graphics.beginFill(0xffffff).drawRect(0, 0, 12, 12).endFill();
  const keep = layer.add(borrowed, { target: [0, 0, -10] });
  scope.dispose();
  assert.equal(layer.markers.length, 0);
  assert.equal(borrowed.isDisposed, false);
  assert.equal(borrowed.parent, undefined);
  keep.dispose();
  layer.dispose();
  layer.update();
  assert.throws(() => layer.add(borrowed, { target: [0, 0, -10] }), { code: 'WORLD3D_INPUT_INVALID' });
  scope2.dispose();
});

test('NM06 invalid options, duplicate/attached displays, foreign engine ownership and explicit retirement are safe', async t => {
  const { engine, make, layer } = await fixture(t),
    node = make();
  assert.throws(() => layer.add(node, { target: [0, 0, -10], margin: { right: -1 } }), {
    code: 'WORLD3D_INPUT_INVALID'
  });
  assert.throws(() => layer.add(node, { target: [0, 0, -10], anchor: { x: 2, y: 0 } }), {
    code: 'WORLD3D_INPUT_INVALID'
  });
  assert.throws(() => layer.add(node, { target: [NaN, 0, -1] }), { code: 'WORLD3D_INPUT_INVALID' });
  assert.equal(node.parent, undefined);
  const m = layer.add(node, { target: [0, 0, -10] });
  assert.throws(() => layer.add(node, { target: [0, 0, -10] }), { code: 'WORLD3D_INPUT_INVALID' });
  const other = make();
  engine.stage.addChild(other);
  assert.throws(() => layer.add(other, { target: [0, 0, -10] }), { code: 'WORLD3D_INPUT_INVALID' });
  const foreign = await createEngine({ host: host().adapter });
  t.after(() => foreign.dispose());
  const bad = foreign.createScope().use(new Sprite());
  assert.throws(() => layer.add(bad, { target: [0, 0, -10] }));
  assert.equal(bad.parent, undefined);
  assert.equal(bad.isDisposed, false);
  const external = make();
  engine.stage.addChild(external);
  const parent = new DisplayObjectContainer();
  engine.stage.addChild(parent);
  parent.addChild(node); // The caller owns this now; the marker retires on the next update.
  layer.update();
  assert.equal(layer.markers.length, 0);
  assert.equal(node.parent, parent);
  m.dispose();
  assert.equal(node.isDisposed, false);
});

test('NM07 direct Engine close leaves Stage/Scope cleanup authoritative without a closed-engine detach failure', async t => {
  const { engine, make, layer } = await fixture(t);
  const borrowed = make();
  const marker = layer.add(borrowed, { target: [0, 0, -10] });
  layer.update();
  assert.equal(marker.visible, true);
  await engine.dispose();
  assert.equal(layer.markers.length, 0);
  assert.equal(borrowed.isDisposed, true);
  assert.equal(borrowed.parent, undefined);
  marker.dispose();
  layer.dispose();
  layer.update();
});

test('NM08 public native layer accepts the existing BrowserGame host and projects pooled logical targets before displays exist', async t => {
  const { engine, scope, camera, make, sceneCanvas, overlay, resize } = await fixture(t);
  assert.equal(webgpu.createNativeScreenMarkers3D, webgl2.createNativeScreenMarkers3D);
  const native = webgl2.createNativeScreenMarkers3D({
    game: overlay.game,
    canvas: overlay.canvas,
    sceneCanvas,
    camera
  });
  const frame = native.projectFrame();
  assert.deepEqual(frame.safe, { x: 40, y: 20, width: 720, height: 360 });
  assert.deepEqual(frame.unitsPerCssPixel, { x: 1, y: 1 });
  const a = frame.project([0, 0, -10]);
  assert.ok(a.onScreen && a.inFront && close(a.x, 400) && close(a.y, 200) && close(a.distance, 10));
  const out = { x: 0, y: 0, depth: 0, onScreen: false, inFront: false, distance: 0 };
  assert.equal(frame.project([0, 0, -10], [0, 2, 0], out), out);
  assert.ok(out.y < 200 && out.distance > 10);
  const marker = native.add(make(), { target: [0, 0, -10] });
  native.update((candidates, f) => {
    assert.equal(candidates.length, 1);
    assert.equal(candidates[0].marker, marker);
    assert.deepEqual(f.safe, frame.safe);
    assert.ok(close(candidates[0].rawPoint.x, 400));
    assert.ok(candidates[0].place(470, 240));
    assert.equal(candidates[0].place(0, 0), false);
  });
  assert.ok(marker.visible && close(marker.point.x, 470) && close(marker.point.y, 240));
  native.update(candidates => candidates[0].hide());
  assert.equal(marker.visible, false);
  native.update();
  assert.ok(marker.visible && close(marker.point.x, 400));
  resize(rect(0, 0, 400, 800), rect(0, 0, 400, 800), {
    width: 800,
    height: 400,
    safe: { x: 0, y: 50, width: 800, height: 300 }
  });
  const rotated = native.projectFrame();
  assert.deepEqual(rotated.unitsPerCssPixel, { x: 2, y: 0.5 });
  native.dispose();
  assert.equal(scope.state, 'open');
});

test('NM09 native action marker has real pointer, keyboard and semantic activation, safe physical hit area, and no stale action on hiding/retargeting', async t => {
  const { engine, scope, camera, make, sceneCanvas, overlay } = await fixture(t);
  const pointer = createPointerInput({ engine, scope, width: 800, height: 400 }),
    keyboard = createKeyboardInput({ engine, scope });
  const semantics = createUiSemantics();
  t.after(() => semantics.dispose());
  const native = webgl2.createNativeScreenMarkers3D({
    game: { ...overlay.game, pointer, keyboard },
    canvas: overlay.canvas,
    sceneCanvas,
    camera,
    semantics
  });
  const log = [];
  let name = 'City';
  const a = native.add(make(), {
    target: [0, 0, -10],
    interaction: { id: 'city', name: () => name, onActivate: () => log.push('city') }
  });
  const b = native.add(make(), {
    target: [0, 0, -10],
    interaction: { id: 'army', name: 'Army', onActivate: () => log.push('army') }
  });
  const passive = native.add(make(), { target: [0, 0, -10] });
  native.update();
  let timestamp = 0;
  const begin = (id, x, y) =>
    pointer.begin({
      pointerId: id,
      pointerType: 'touch',
      globalX: x,
      globalY: y,
      buttons: 1,
      timestamp: ++timestamp * 10
    });
  const end = (session, x, y) =>
    pointer.end(session, { globalX: x, globalY: y, buttons: 0, timestamp: ++timestamp * 10 });
  end(begin(1, 400, 200), 400, 200);
  assert.deepEqual(log, ['army'], 'top interactive marker wins under a later passive marker');
  b.setInteractive(false);
  native.update();
  end(begin(2, 420, 200), 420, 200);
  assert.deepEqual(log, ['army', 'city'], '44 CSS pixel hit area independent of drawing');
  semantics.publish();
  const city = semantics.snapshot.nodes.find(n => n.id === 'city');
  assert.equal(city.name, 'City');
  assert.deepEqual(city.bounds, { x: 378, y: 178, width: 44, height: 44 });
  assert.equal(semantics.perform('city', 'focus'), true);
  keyboard.keyDown({ code: 'Enter', key: 'Enter' });
  keyboard.keyUp({ code: 'Enter', key: 'Enter' });
  assert.equal(log.at(-1), 'city');
  assert.equal(log.length, 3);
  assert.equal(semantics.perform('city', 'activate'), true);
  assert.equal(log.length, 4);
  const old = begin(3, 400, 200);
  a.retarget([0, 0, -10]);
  name = 'New city';
  semantics.publish();
  assert.equal(
    semantics.perform('city', 'activate'),
    false,
    'slot cannot activate at its old position before placement'
  );
  native.update();
  end(old, 400, 200);
  assert.equal(log.length, 4, 'a retained physical contact may not activate a different target');
  semantics.publish();
  assert.equal(semantics.snapshot.nodes.find(n => n.id === 'city').name, 'New city');
  a.setVisible(false);
  semantics.publish();
  assert.equal(semantics.perform('city', 'activate'), false);
  a.dispose();
  b.dispose();
  passive.dispose();
  native.dispose();
  semantics.publish();
  assert.equal(semantics.size, 0);
  assert.equal(keyboard.getSnapshot().targetCount, 0);
  assert.equal(a.display.isDisposed, false);
});

test('NM10 translated Play-style parent preserves authored layer order, stage geometry and typed world vectors', async t => {
  const { engine, scope, make, overlay, sceneCanvas, camera } = await fixture(t);
  const ui = scope.use(new DisplayObjectContainer());
  ui.x = 50;
  ui.y = 25;
  engine.stage.addChild(ui);
  const pointer = createPointerInput({ engine, scope, width: 800, height: 400 });
  const markers = webgl2.createNativeScreenMarkers3D({
    game: { ...overlay.game, pointer },
    canvas: overlay.canvas,
    sceneCanvas,
    camera,
    parent: ui
  });
  let count = 0;
  const m = markers.add(make(), {
    target: new Float32Array([0, 0, -10]),
    interaction: { id: 'native', name: 'Native', onActivate: () => count++ }
  });
  markers.update();
  assert.ok(close(m.point.x, 400) && close(m.point.y, 200));
  assert.ok(close(m.display.localToGlobal(0, 0).x, 400));
  assert.ok(close(markers.projectFrame().project(new Float32Array([0, 0, -10])).x, 400));
  const modal = make(0, 0, 60, 60);
  modal.x = 370 - ui.x;
  modal.y = 170 - ui.y;
  modal.hitArea = { x: 0, y: 0, width: 60, height: 60 };
  modal.touchEnabled = true;
  ui.addChild(modal);
  markers.update(c => c[0].toFront());
  assert.equal(
    engine.stage.hitTest(400, 200),
    modal,
    'raising a marker may not raise its layer above a later HUD/modal'
  );
  assert.equal(markers.hitTest(400, 200), undefined);
  modal.visible = false;
  ui.x = -80;
  ui.y = 30;
  markers.update();
  assert.ok(close(m.display.localToGlobal(0, 0).x, 400));
  assert.notEqual(engine.stage.hitTest(400, 200), modal);
  assert.ok(engine.stage.hitTest(400, 200));
  assert.equal(markers.hitTest(400, 200), m);
  ui.scaleX = 2;
  markers.update();
  assert.equal(m.visible, false, 'unsupported parent transform hides rather than placing an invalid hit area');
  markers.dispose();
  assert.equal(m.display.parent, undefined);
  assert.equal(m.display.isDisposed, false);
  assert.equal(count, 0);
});

test('NM11 closing an actual native action host retires registrations and semantics without a queued action escaping', async t => {
  const { engine, scope, make, overlay, sceneCanvas, camera } = await fixture(t);
  const pointer = createPointerInput({ engine, scope, width: 800, height: 400 });
  const keyboard = createKeyboardInput({ engine, scope });
  const semantics = createUiSemantics();
  t.after(() => semantics.dispose());
  const marks = webgl2.createNativeScreenMarkers3D({
    game: { ...overlay.game, pointer, keyboard },
    canvas: overlay.canvas,
    sceneCanvas,
    camera,
    semantics
  });
  let activations = 0;
  const marker = marks.add(make(), {
    target: [0, 0, -10],
    interaction: { id: 'close', name: 'Close', onActivate: () => activations++ }
  });
  marks.update();
  semantics.publish();
  keyboard.focus('close');
  keyboard.keyDown({ code: 'Enter', key: 'Enter' });
  pointer.begin({ pointerId: 1, pointerType: 'touch', globalX: 400, globalY: 200, buttons: 1, timestamp: 10 });
  await engine.dispose();
  semantics.publish();
  assert.equal(semantics.size, 0);
  assert.equal(activations, 0);
  assert.equal(marks.markers.length, 0);
  assert.equal(marks.hitTest(400, 200), undefined);
  marker.dispose();
  marks.dispose();
});

test('NM12 a native UI opened during a held contact owns the release; the underlying marker must not activate', async t => {
  const { engine, scope, make, overlay, sceneCanvas, camera } = await fixture(t);
  const pointer = createPointerInput({ engine, scope, width: 800, height: 400 });
  const marks = webgl2.createNativeScreenMarkers3D({
    game: { ...overlay.game, pointer },
    canvas: overlay.canvas,
    sceneCanvas,
    camera
  });
  let activations = 0;
  const marker = marks.add(make(), {
    target: [0, 0, -10],
    interaction: { id: 'held', name: 'Held', onActivate: () => activations++ }
  });
  marks.update();
  const contact = pointer.begin({
    pointerId: 1,
    pointerType: 'touch',
    globalX: 400,
    globalY: 200,
    buttons: 1,
    timestamp: 10
  });
  const front = make(0, 0, 80, 80);
  front.x = 360;
  front.y = 160;
  front.hitArea = { x: 0, y: 0, width: 80, height: 80 };
  front.touchEnabled = true;
  engine.stage.addChild(front);
  assert.equal(marks.hitTest(400, 200), undefined);
  pointer.end(contact, { globalX: 400, globalY: 200, buttons: 0, timestamp: 20 });
  assert.equal(activations, 0, 'a captured release cannot activate underneath new foreground UI');
  front.visible = false;
  const next = pointer.begin({
    pointerId: 2,
    pointerType: 'touch',
    globalX: 400,
    globalY: 200,
    buttons: 1,
    timestamp: 30
  });
  pointer.end(next, { globalX: 400, globalY: 200, buttons: 0, timestamp: 40 });
  assert.equal(activations, 1);
  marker.dispose();
  marks.dispose();
});

test('NM13 deferred placement retains the native display revision for the same redirected final anchor', async t => {
  const { engine, scope, make, layer } = await fixture(t);
  const marker = layer.add(make(), { target: [0, 0, -10] });
  const watch = engine.watchDisplayRevision(scope);
  const redirect = candidates => {
    assert.equal(candidates.length, 1);
    assert.ok(close(candidates[0].rawPoint.x, 400));
    assert.ok(candidates[0].place(470, 240));
  };
  layer.update(redirect);
  const immediate = watch.revision;
  layer.update(redirect);
  assert.ok(watch.revision > immediate, 'the original immediate route changes raw then resolved position');
  layer.update(redirect, { deferredPlacement: true });
  const revision = watch.revision;
  layer.update(redirect, { deferredPlacement: true });
  assert.equal(watch.revision, revision, 'same final placement must not dirty the on-demand stage');
  assert.ok(marker.visible && close(marker.point.x, 470) && close(marker.point.y, 240));
  assert.ok(close(marker.display.localToGlobal(0, 0).x, 470));
});

test('NM14 deferred placement commits native action, hidden state and final order once, without transient writes', async t => {
  const { engine, scope, make, overlay, sceneCanvas, camera } = await fixture(t);
  const pointer = createPointerInput({ engine, scope, width: 800, height: 400 }),
    semantics = createUiSemantics();
  t.after(() => semantics.dispose());
  const marks = webgl2.createNativeScreenMarkers3D({
    game: { ...overlay.game, pointer },
    canvas: overlay.canvas,
    sceneCanvas,
    camera,
    semantics
  });
  const log = [];
  const a = marks.add(make(), {
    target: [0, 0, -10],
    interaction: { id: 'a', name: 'A', onActivate: () => log.push('a') }
  });
  const b = marks.add(make(), {
    target: [0, 0, -10],
    interaction: { id: 'b', name: 'B', onActivate: () => log.push('b') }
  });
  const options = { deferredPlacement: true },
    watch = engine.watchDisplayRevision(scope);
  let calls = 0;
  const redirect = candidates => {
    calls++;
    assert.ok(candidates[0].place(470, 240));
    assert.ok(candidates[1].place(470, 240));
    candidates[0].toFront();
    candidates[1].toFront();
    candidates[0].hide();
  };
  marks.update(redirect, options);
  assert.equal(a.visible, false);
  assert.equal(marks.hitTest(470, 240), b);
  const revision = watch.revision;
  marks.update(redirect, options);
  assert.equal(calls, 2);
  assert.equal(watch.revision, revision, 'same final hidden state, order, hit area and position are retained');
  semantics.publish();
  assert.deepEqual(semantics.snapshot.nodes.find(n => n.id === 'b').bounds, { x: 448, y: 218, width: 44, height: 44 });
  assert.equal(semantics.perform('a', 'activate'), false);
  const contact = pointer.begin({
    pointerId: 1,
    pointerType: 'touch',
    globalX: 470,
    globalY: 240,
    buttons: 1,
    timestamp: 10
  });
  pointer.end(contact, { globalX: 470, globalY: 240, buttons: 0, timestamp: 20 });
  assert.deepEqual(log, ['b']);
});

test('NM15 deferred candidate decisions are frame-local, infeasible plans are unchanged, and a throwing resolver does not commit', async t => {
  const { engine, scope, make, overlay, sceneCanvas, camera } = await fixture(t);
  const pointer = createPointerInput({ engine, scope, width: 800, height: 400 });
  const marks = webgl2.createNativeScreenMarkers3D({
    game: { ...overlay.game, pointer },
    canvas: overlay.canvas,
    sceneCanvas,
    camera
  });
  const marker = marks.add(make(), { target: [0, 0, -10], interaction: { id: 'plan', name: 'Plan', onActivate() {} } });
  const options = { deferredPlacement: true },
    watch = engine.watchDisplayRevision(scope);
  marks.update();
  let escaped;
  marks.update(candidates => {
    const c = (escaped = candidates[0]);
    assert.deepEqual(c.rect, { x: 378, y: 178, width: 44, height: 44 });
    assert.ok(c.place(470, 240));
    assert.deepEqual(c.rect, { x: 448, y: 218, width: 44, height: 44 });
    assert.equal(c.place(0, 0), false);
    assert.deepEqual(c.rect, { x: 448, y: 218, width: 44, height: 44 });
    c.hide();
    assert.ok(c.place(480, 250), 'a feasible final placement can follow a planned hide');
    assert.equal(marker.point.x, 400, 'published marker remains the previous committed view inside the resolver');
    assert.equal(marks.hitTest(400, 200), marker);
    assert.equal(marks.hitTest(480, 250), undefined);
  }, options);
  assert.ok(marker.visible && close(marker.point.x, 480));
  assert.equal(marks.hitTest(480, 250), marker);
  assert.equal(escaped.place(500, 250), false);
  escaped.hide();
  escaped.toFront();
  const revision = watch.revision;
  assert.throws(
    () =>
      marks.update(c => {
        c[0].place(520, 260);
        c[0].hide();
        c[0].toFront();
        throw Error('resolver');
      }, options),
    /resolver/
  );
  assert.equal(watch.revision, revision);
  assert.ok(marker.visible && close(marker.point.x, 480));
  assert.equal(marks.hitTest(480, 250), marker);
  assert.throws(() => marks.update(() => {}, { deferredPlacement: 'yes' }), { code: 'WORLD3D_INPUT_INVALID' });
  assert.throws(() => marks.update(() => marks.update(undefined, options), options), { code: 'WORLD3D_INPUT_INVALID' });
  assert.equal(watch.revision, revision);
});

test('NM16 explicit marker retirement, retargeting and visibility changes invalidate a deferred plan; foreground retains pointer ownership', async t => {
  const { engine, scope, make, overlay, sceneCanvas, camera } = await fixture(t);
  const pointer = createPointerInput({ engine, scope, width: 800, height: 400 }),
    semantics = createUiSemantics();
  t.after(() => semantics.dispose());
  const marks = webgl2.createNativeScreenMarkers3D({
    game: { ...overlay.game, pointer },
    canvas: overlay.canvas,
    sceneCanvas,
    camera,
    semantics
  });
  const options = { deferredPlacement: true };
  let hits = 0;
  const marker = marks.add(make(), {
    target: [0, 0, -10],
    interaction: { id: 'target', name: 'Target', onActivate: () => hits++ }
  });
  marks.update();
  const held = pointer.begin({
    pointerId: 1,
    pointerType: 'touch',
    globalX: 400,
    globalY: 200,
    buttons: 1,
    timestamp: 10
  });
  marks.update(c => {
    assert.ok(c[0].place(470, 240));
    marker.retarget([0, 1, -10]);
    assert.equal(c[0].place(500, 240), false, 'old projection cannot place a newly retargeted marker');
  }, options);
  semantics.publish();
  assert.equal(semantics.perform('target', 'activate'), false);
  pointer.end(held, { globalX: 400, globalY: 200, buttons: 0, timestamp: 20 });
  assert.equal(hits, 0);
  marks.update(undefined, options);
  assert.ok(marker.visible && marker.point.y < 200);
  marks.update(c => {
    assert.ok(c[0].place(470, 240));
    marker.setVisible(false);
    marker.setVisible(true);
  }, options);
  assert.equal(marker.visible, false, 'visibility re-enable requests the following update, not a stale plan');
  marks.update(c => c[0].place(470, 240), options);
  const contact = pointer.begin({
    pointerId: 2,
    pointerType: 'touch',
    globalX: 470,
    globalY: 240,
    buttons: 1,
    timestamp: 30
  });
  const front = make(0, 0, 80, 80);
  front.x = 430;
  front.y = 200;
  front.hitArea = { x: 0, y: 0, width: 80, height: 80 };
  front.touchEnabled = true;
  engine.stage.addChild(front);
  marks.update(c => {
    c[0].place(470, 240);
    c[0].toFront();
  }, options);
  assert.equal(marks.hitTest(470, 240), undefined);
  pointer.end(contact, { globalX: 470, globalY: 240, buttons: 0, timestamp: 40 });
  assert.equal(hits, 0);
  front.visible = false;
  const b = marks.add(make(), { target: [0, 0, -10] });
  marks.update(c => {
    c[1].toFront();
    b.dispose();
    c[0].place(470, 240);
  }, options);
  assert.equal(b.display.parent, undefined);
  assert.equal(b.display.isDisposed, false);
  assert.equal(marks.hitTest(470, 240), marker);
  marks.dispose();
  assert.equal(marker.display.isDisposed, false);
});

test('NM17 deferred dynamic action names are validated before any final native placement is committed', async t => {
  const { engine, scope, make, overlay, sceneCanvas, camera } = await fixture(t);
  const pointer = createPointerInput({ engine, scope, width: 800, height: 400 });
  const marks = webgl2.createNativeScreenMarkers3D({
    game: { ...overlay.game, pointer },
    canvas: overlay.canvas,
    sceneCanvas,
    camera
  });
  let name = 'Second';
  const a = marks.add(make(), { target: [0, 0, -10], interaction: { id: 'first', name: 'First', onActivate() {} } });
  const b = marks.add(make(), {
    target: [2, 0, -10],
    interaction: { id: 'second', name: () => name, onActivate() {} }
  });
  const watch = engine.watchDisplayRevision(scope),
    options = { deferredPlacement: true };
  marks.update();
  const previous = [a.point.x, b.point.x, watch.revision];
  assert.throws(
    () =>
      marks.update(c => {
        c[0].place(470, 240);
        c[1].place(550, 240);
        name = '';
      }, options),
    { code: 'WORLD3D_INPUT_INVALID' }
  );
  assert.deepEqual([a.point.x, b.point.x, watch.revision], previous);
  name = 'Ready';
  marks.update(c => {
    c[0].place(470, 240);
    c[1].place(550, 240);
  }, options);
  assert.equal(marks.hitTest(470, 240), a);
  assert.equal(marks.hitTest(550, 240), b);
});
