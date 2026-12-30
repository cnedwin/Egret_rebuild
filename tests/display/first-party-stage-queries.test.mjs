// SPDX-License-Identifier: Apache-2.0
// First-party code that picks or measures on the stage does so with the budgets of what one frame draws, 65,536 nodes
// and 262,144 primitives, through the built public entries: a stage that can be drawn can be touched and measured by
// the engine's own helpers, while hitTest and getBounds keep their documented defaults for the caller.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEngine, DisplayObjectContainer, EgretError, Sprite } from '@egret/engine';
import { createPerspectiveCamera3D } from '@egret/engine/world3d';
import * as webgl2 from '@egret/engine/webgl2/world3d';
import { createPointerInput } from '@egret/engine/input';
import { semanticBoundsOf } from '@egret/engine/ui/semantics';
import { host } from '../helpers/engine.mjs';

const repository = fileURLToPath(new URL('../..', import.meta.url));
const coded = code => error => error instanceof EgretError && error.code === code;
const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
const close = (a, b) => Math.abs(a - b) < 1e-6;

async function withStage(run) {
  const engine = await createEngine({ host: host().adapter }),
    scope = engine.createScope();
  try {
    await run({ engine, scope });
  } finally {
    scope.dispose();
    await engine.dispose();
  }
}

/** Hidden sprites under one hidden group: nodes every stage query counts, and that nothing draws or picks. */
function crowd(scope, parent, count) {
  const group = parent.addChild(scope.use(new DisplayObjectContainer()));
  group.visible = false;
  for (let index = 0; index < count; index++) group.addChild(scope.use(new Sprite()));
  return group;
}

/** A layer of native World3D markers over an 800 by 400 stage, with a camera that puts [0, 0, -10] at its middle. */
function markers(engine, scope, game) {
  const camera = createPerspectiveCamera3D({ fov: 90, near: 0.1, far: 100 });
  camera.aspect = 2;
  const box = rect(36, 24, 800, 400);
  return webgl2.createNativeScreenMarkers3D({
    game: {
      stage: engine.stage,
      scope,
      screen: { width: 800, height: 400, safe: { x: 40, y: 20, width: 720, height: 360 } },
      ...game
    },
    canvas: { getBoundingClientRect: () => box },
    sceneCanvas: { getBoundingClientRect: () => box },
    camera
  });
}
const badge = scope => {
  const sprite = scope.use(new Sprite());
  sprite.graphics.beginFill(0x55ffaa).drawRect(-10, -5, 20, 10).endFill();
  return sprite;
};

test('SQ01 a native World3D action marker is tapped on a stage of more than 4,096 nodes and the input stays open', () =>
  withStage(({ engine, scope }) => {
    crowd(scope, engine.stage, 5000);
    const pointer = createPointerInput({ engine, scope, width: 800, height: 400 });
    const layer = markers(engine, scope, { pointer });
    let activations = 0;
    const marker = layer.add(badge(scope), {
      target: [0, 0, -10],
      interaction: { id: 'city', name: 'City', onActivate: () => activations++ }
    });
    layer.update();
    // A tap on the marker: the end listener of the marker asks the stage whether the release is still the marker's.
    const tap = id => {
      const contact = pointer.begin({
        pointerId: id,
        pointerType: 'touch',
        globalX: 400,
        globalY: 200,
        buttons: 1,
        timestamp: id * 20
      });
      pointer.end(contact, { globalX: 400, globalY: 200, buttons: 0, timestamp: id * 20 + 10 });
    };
    tap(1);
    assert.equal(activations, 1);
    assert.equal(pointer.state, 'active');
    tap(2);
    assert.equal(activations, 2);
    // The layer's own pick takes the same stage; the caller's query keeps its documented default of 4,096 nodes.
    assert.equal(layer.hitTest(400, 200), marker);
    assert.throws(() => engine.stage.hitTest(400, 200), coded('HIT_TEST_TREE_LIMIT'));
    layer.dispose();
  }));

test('SQ02 a native marker whose display holds more than 4,095 nodes is placed by the layer', () =>
  withStage(({ engine, scope }) => {
    const layer = markers(engine, scope, {});
    const display = scope.use(new DisplayObjectContainer());
    display.addChild(badge(scope));
    crowd(scope, display, 5000);
    const marker = layer.add(display, { target: [0, 0, -10] });
    layer.update();
    assert.equal(marker.visible, true);
    assert.ok(close(marker.point.x, 400) && close(marker.point.y, 200));
    assert.ok(close(display.localToGlobal(0, 0).x, 400) && close(display.localToGlobal(0, 0).y, 200));
    // The caller's own query keeps its documented default of 4,096 nodes.
    assert.throws(() => display.getBounds(), coded('BOUNDS_TREE_LIMIT'));
    layer.dispose();
  }));

test('SQ03 semanticBoundsOf measures a control of more than 4,095 nodes on the stage', () =>
  withStage(({ engine, scope }) => {
    const list = engine.stage.addChild(scope.use(new DisplayObjectContainer()));
    list.x = 10;
    list.y = 20;
    for (let row = 0; row < 5000; row++) {
      const item = list.addChild(scope.use(new Sprite()));
      item.graphics
        .beginFill(0x336699)
        .drawRect(0, row * 2, 50, 2)
        .endFill();
    }
    assert.deepEqual(semanticBoundsOf(list), { x: 10, y: 20, width: 50, height: 10000 });
    assert.throws(() => list.getBounds(), coded('BOUNDS_TREE_LIMIT'));
  }));

// A frame takes 65,536 nodes, the Stage and hidden ones included, and so do the engine's own picks and measures: they
// work on a stage of exactly that many nodes and refuse, with their own codes, the node more that the frame refuses.
test('SQ04 the engine picks and measures a stage of exactly the nodes one frame takes, and refuses one node more', () =>
  withStage(({ engine, scope }) => {
    const layer = markers(engine, scope, {});
    const add = parent => parent.addChild(scope.use(new Sprite()));
    const map = add(engine.stage);
    map.graphics.beginFill(1).drawRect(0, 0, 30, 20).endFill();
    // The Stage, the layer's root, the map, 255 hidden groups and the leaves under them make 65,536 nodes.
    let leaves = 65536 - 3 - 255;
    for (let group = 0; group < 255; group++) {
      const parent = add(map);
      parent.visible = false;
      for (let child = 0; child < 256 && leaves > 0; child++, leaves--) add(parent);
    }
    const frame = () => engine.captureSharedFrame({ width: 64, height: 48 });
    frame();
    assert.equal(layer.hitTest(15, 10), undefined);
    assert.deepEqual(semanticBoundsOf(engine.stage), { x: 0, y: 0, width: 30, height: 20 });
    const extra = add(map);
    assert.throws(() => frame(), coded('FRAME_BUDGET_EXCEEDED'));
    assert.throws(() => layer.hitTest(15, 10), coded('HIT_TEST_TREE_LIMIT'));
    assert.throws(() => semanticBoundsOf(engine.stage), coded('BOUNDS_TREE_LIMIT'));
    extra.dispose();
    frame();
    assert.equal(layer.hitTest(15, 10), undefined);
    layer.dispose();
  }));

// The source check. First-party engine, browser and Spine code picks and measures through hitTestStage and boundsOf,
// in packages/engine/src/internal/stageQueries.ts for the core and packages/engine/web/internal/stageQueries.ts for the
// browser layer, so that no call of the public queries falls back to their default budgets of 4,096 nodes.
const HELPERS = ['packages/engine/src/internal/stageQueries.ts', 'packages/engine/web/internal/stageQueries.ts'];
// Members of the same names on non-display objects, each by file and exact line.
const UNRELATED = [
  // The hit test of a paragraph's laid-out geometry, by text position.
  ['packages/engine/web/text/BrowserTextEditor.ts', 'const hit = presentation.geometry?.hitTest('],
  // Installs a pointer callback on the desktop host. The callback itself calls hitTestStage.
  ['packages/engine/web/play/BrowserPlay.ts', 'if (overlay) overlay.hitTest = hit;']
];
function sources(directory) {
  return readdirSync(path.join(repository, directory), { withFileTypes: true }).flatMap(entry => {
    const relative = directory + '/' + entry.name;
    if (entry.isDirectory()) return sources(relative);
    return entry.isFile() && relative.endsWith('.ts') && !relative.endsWith('.d.ts') ? [relative] : [];
  });
}
/** The lines of a text that read a member named hitTest or getBounds, other than to check that it is a function. */
function queryLines(text) {
  const found = [];
  text.split('\n').forEach((line, index) => {
    for (const match of line.matchAll(/\.\s*(?:hitTest|getBounds)\b|\[\s*(['"`])(?:hitTest|getBounds)\1\s*\]/g)) {
      const before = line.slice(0, match.index),
        after = line.slice(match.index + match[0].length);
      if (/\btypeof\b/.test(before) && /^\s*[!=]==\s*'function'/.test(after)) continue;
      found.push({ line: index + 1, text: line.trim() });
    }
  });
  return found;
}
const stageQueryUses = files =>
  files.flatMap(file => queryLines(readFileSync(path.join(repository, file), 'utf8')).map(use => ({ file, ...use })));
const ROOTS = ['packages/engine/src', 'packages/engine/web', 'packages/engine/rendering', 'packages/spine/src'];

test('SQ05 first-party code picks and measures on the stage only through the two stage query helpers', () => {
  const files = ROOTS.flatMap(sources);
  for (const root of ROOTS)
    assert.ok(
      files.some(file => file.startsWith(root + '/')),
      'nothing read in ' + root
    );
  for (const helper of HELPERS) assert.ok(files.includes(helper), 'missing helper ' + helper);
  const uses = stageQueryUses(files.filter(file => !HELPERS.includes(file)));
  const listed = use => UNRELATED.some(([file, text]) => use.file === file && use.text === text);
  const unrelated = uses.filter(listed);
  for (const [file] of UNRELATED)
    assert.equal(unrelated.filter(use => use.file === file).length, 1, 'expected one unrelated member in ' + file);
  // A call appended to the same line or a copy in another file is still a violation.
  const [file, setter] = UNRELATED[1];
  assert.equal(listed({ file, text: setter + ' stage.hitTest(x, y);' }), false);
  assert.equal(listed({ file: 'elsewhere.ts', text: setter }), false);
  assert.deepEqual(
    uses.filter(use => !unrelated.includes(use)),
    [],
    'call hitTestStage or boundsOf from internal/stageQueries.js instead of hitTest or getBounds'
  );
  // Both helpers pick with the node limit of one frame and measure with it and the most primitives getBounds admits.
  for (const helper of HELPERS) {
    const body = readFileSync(path.join(repository, helper), 'utf8');
    assert.match(body, /^const PICK = Object\.freeze\(\{ maxNodes: 65536 \}\);$/m);
    assert.match(body, /^const MEASURE = Object\.freeze\(\{ maxNodes: 65536, maxPrimitives: 262144 \}\);$/m);
    assert.match(body, /^  return stage\.hitTest\(x, y, PICK\);$/m);
    assert.match(body, /^  return node\.getBounds\(MEASURE\);$/m);
    assert.deepEqual(
      stageQueryUses([helper]).map(use => use.text),
      ['return stage.hitTest(x, y, PICK);', 'return node.getBounds(MEASURE);']
    );
  }
  // The scan finds what it refuses: a default-budget call, a call with options, a bound method and a computed name.
  const probe = [
    'const a = stage.hitTest(x, y);',
    'const b = node.getBounds({ maxNodes: 9 });',
    'const c = node.getBounds.call(other);',
    "const d = node['getBounds']();",
    "if (typeof node.getBounds !== 'function') throw invalid();"
  ];
  assert.deepEqual(
    queryLines(probe.join('\n')).map(use => use.line),
    [1, 2, 3, 4]
  );
});
