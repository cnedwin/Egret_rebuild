// SPDX-License-Identifier: Apache-2.0
// The model check after a playtest in a real page: which parts any side shows, how the sheet draws a model in its own
// materials, how a heavy model and one from a file are taken, and what is said where the page cannot draw.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { decodePngToRgba } from '../server/atlas-baker.mjs';
import { checkModels, inspectModels, modelLines } from '../server/model-check.mjs';
import { playtestGame } from '../server/playtest.mjs';

const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to look at models in Chromium';
const wingDir = path.resolve(import.meta.dirname, '..');
const PAGE = `<!doctype html><meta charset="utf-8">
<script type="importmap">{ "imports": { "@egret/3d": "/vendor/egret/egret3d.mjs" } }</script>
<script type="module">
  import * as E from '@egret/3d';
  import { defineModel } from '/kit.mjs';
  Object.assign(window, { E, defineModel });
  /** Puts things in slots of the page as a game does: { id: thing } or { id: [thing, count] }. */
  window.show = things => {
    const standIns = Object.entries(things).map(([slotId, given]) => {
      const [thing, count] = Array.isArray(given) ? given : [given, 1];
      return { slotId, thing, count };
    });
    window.__wingController = { ...window.__wingController, getStandIns: () => standIns };
  };
  /** A closed ball or an open bowl of two walls, as positions, normals, places on a picture and indices. */
  window.turned = (outline, sides = 32) => {
    const positions = [], uvs = [], indices = [];
    outline.forEach(([radius, height], i) => {
      for (let side = 0; side <= sides; side++) {
        const turn = (side / sides) * Math.PI * 2;
        positions.push(Math.cos(turn) * radius, height, Math.sin(turn) * radius);
        uvs.push(side / sides, i / (outline.length - 1));
      }
    });
    for (let i = 0; i + 1 < outline.length; i++)
      for (let side = 0; side < sides; side++) {
        const a = i * (sides + 1) + side, b = a + sides + 1;
        indices.push(a, b + 1, b, a, a + 1, b + 1);
      }
    return E.createGeometry3D({ positions, uvs, indices });
  };
  /** A plate on the front of a ball that arc and turned make, bent as the ball is, its corners in order or turned round. */
  window.plate = (centre, radius, round = false) => {
    const at = (u, v) => {
      const [turn, fall] = [(u - 0.5) * 0.6, 1 + v * 0.3];
      return [Math.sin(turn) * Math.sin(fall), Math.cos(fall), Math.cos(turn) * Math.sin(fall)].map(
        (value, k) => value * radius + (k === 1 ? centre : 0)
      );
    };
    const positions = [];
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 4; j++) {
        const [a, b, c, d] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([u, v]) => at(u / 6, v / 4));
        for (const three of [[a, d, c], [a, c, b]]) positions.push(...(round ? three.toReversed() : three).flat());
      }
    return E.createGeometry3D({ positions });
  };
  window.arc = (radius, from, to, steps = 24) =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const turn = from + ((to - from) * i) / steps;
      return [Math.sin(turn) * radius, Math.cos(turn) * radius + radius];
    });
  window.mesh = (name, geometry, material, [x, y, z] = [0, 0, 0]) => {
    const made = new E.Mesh3D(geometry, material);
    made.name = name;
    made.setPosition(x, y, z);
    return made;
  };
  window.group = (...children) => {
    const root = new E.Object3D();
    for (const child of children) root.addChild(child);
    return root;
  };
  window.ready = true;
</script>`;

let browser, server, origin, folder;
before(async () => {
  if (skip) return;
  const { chromium } = await import('playwright-core');
  const files = {
    '/': ['text/html', PAGE],
    '/kit.mjs': [
      'text/javascript',
      stripTypeScriptTypes(fs.readFileSync(path.join(wingDir, 'server', 'kits', 'model3d.ts'), 'utf8'))
    ],
    '/vendor/egret/egret3d.mjs': [
      'text/javascript',
      fs.readFileSync(path.join(wingDir, 'vendor', 'egret3d', 'egret3d.mjs'))
    ],
    '/ship.glb': ['model/gltf-binary', shipFile()]
  };
  server = http.createServer((request, response) => {
    const [type, body] = files[new URL(request.url, 'http://localhost').pathname] ?? ['text/plain', ''];
    response.writeHead(body ? 200 : 404, { 'content-type': type }).end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}/`;
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-model-look-'));
  browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
});
after(async () => {
  await browser?.close();
  server?.closeAllConnections();
  await new Promise(resolve => (server ? server.close(resolve) : resolve()));
  if (folder) fs.rmSync(folder, { recursive: true, force: true });
});

/** A GLB of a red box two wide, one high and one deep, standing on y = 0. */
function shipFile() {
  const corner = (x, y, z) => [x * 2 - 1, y, z - 0.5];
  // Each side by the axis it faces along, both ways, its four corners in turn.
  const positions = [0, 1, 2].flatMap(axis =>
    [0, 1].flatMap(far => {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      const ring = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1]
      ].map(([a, b]) => {
        const at = [0, 0, 0];
        at[axis] = far;
        at[u] = a;
        at[v] = b;
        return corner(...at);
      });
      const [a, b, c, d] = far ? ring : ring.toReversed();
      return [a, b, c, a, c, d].flat();
    })
  );
  const bin = Buffer.from(Float32Array.from(positions).buffer);
  const json = Buffer.from(
    JSON.stringify({
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0, name: 'hull' }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
      materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.6, 0.05, 0.03, 1], metallicFactor: 0 } }],
      accessors: [
        {
          bufferView: 0,
          componentType: 5126,
          count: positions.length / 3,
          type: 'VEC3',
          min: [-1, 0, -0.5],
          max: [1, 1, 0.5]
        }
      ],
      bufferViews: [{ buffer: 0, byteLength: bin.length }],
      buffers: [{ byteLength: bin.length }]
    })
  );
  const text = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, ' ')]);
  const words = (...values) => Buffer.from(Uint32Array.from(values).buffer);
  return Buffer.concat([
    words(0x46546c67, 2, 28 + text.length + bin.length),
    words(text.length, 0x4e4f534a),
    text,
    words(bin.length, 0x004e4942),
    bin
  ]);
}

/** Opens the page and runs `build` in it, which calls `show`. */
async function stage(t, build, given) {
  const page = await browser.newPage();
  t.after(() => page.close());
  page.problems = [];
  page.on('pageerror', error => page.problems.push(error.message));
  await page.goto(origin);
  await page.waitForFunction(() => window.ready);
  await page.evaluate(build, given);
  return page;
}
const outDir = name => {
  const dir = path.join(folder, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};
const hiddenIn = report => report.problems.filter(({ code }) => code === 'HIDDEN').flatMap(({ parts }) => parts);
/** The mean colour of a picture's middle, `share` of it across. */
function middle(file, share = 0.2) {
  const { width, height, rgba } = decodePngToRgba(fs.readFileSync(file));
  const sum = [0, 0, 0];
  let count = 0;
  for (let y = Math.floor((height * (1 - share)) / 2); y < (height * (1 + share)) / 2; y++)
    for (let x = Math.floor((width * (1 - share)) / 2); x < (width * (1 + share)) / 2; x++, count++)
      for (let k = 0; k < 3; k++) sum[k] += rgba[(y * width + x) * 4 + k];
  return sum.map(value => value / count);
}

test('a part is hidden when no side shows it, not when its box lies in the box of another', { skip }, async t => {
  const page = await stage(t, () => {
    const steel = E.createStandardMaterial3D({ color: 0x8899aa });
    const glass = E.createStandardMaterial3D({ color: 0xffffff, opacity: 0.3 });
    const red = E.createStandardMaterial3D({ color: 0xcc2222 });
    const ball = radius => turned(arc(radius, 0, Math.PI));
    const small = ball(0.06);
    // A closed ball with a stone in it, a bowl with a berry at its bottom, a glass ball with a ship in it, and a wide
    // plain with a pin in its middle, less than a pixel of the whole.
    const bowl = turned([
      ...arc(0.9, Math.PI, Math.PI / 2).map(([r, y]) => [r, y + 0.1]),
      ...arc(1, Math.PI / 2, Math.PI)
    ]);
    show({
      safe: group(mesh('shell', ball(1), steel), mesh('stone', small, red, [0, 0.9, 0])),
      bowl: group(mesh('bowl', bowl, steel), mesh('berry', small, red, [0, 0.1, 0])),
      globe: group(
        mesh('glass', ball(1), glass),
        mesh('ship', small, red, [0, 0.01, 0]),
        mesh('mist', ball(0.5), glass, [0, 0.5, 0])
      ),
      plain: group(
        mesh(
          'floor',
          turned([
            [0, 0],
            [60, 3],
            [60, -1],
            [0, -1]
          ]),
          steel
        ),
        mesh('pin', ball(0.03), red, [0, 0, 0])
      )
    });
  });
  const { models, omitted } = await checkModels(page);
  assert.equal(omitted, undefined);
  const byId = Object.fromEntries(models.map(model => [model.slotId, model]));
  assert.deepEqual(hiddenIn(byId.safe), ['stone']);
  assert.match(byId.safe.problems.find(({ code }) => code === 'HIDDEN').message, /no side shows it/);
  assert.deepEqual([hiddenIn(byId.bowl), byId.bowl.notes], [[], []], 'the berry shows from above');
  assert.deepEqual([hiddenIn(byId.globe), byId.globe.notes], [[], []], 'glass hides nothing');
  assert.deepEqual([hiddenIn(byId.plain), byId.plain.notes], [[], []], 'the pin shows close up');
  assert.deepEqual(page.problems, []);
});

test('a part sunk under an open shell or shut in by several is hidden, and one alike or that moves is not', {
  skip
}, async t => {
  const page = await stage(t, () => {
    const steel = E.createStandardMaterial3D({ color: 0x8899aa });
    const glass = E.createStandardMaterial3D({ color: 0xffffff, opacity: 0.3 });
    const red = E.createStandardMaterial3D({ color: 0xcc2222 });
    const box = (name, [width, height, depth], at, material = steel) =>
      mesh(name, E.createBoxGeometry3D({ width, height, depth }), material, at);
    // A breastplate of two walls, open at its neck and below, with its name plate on it or sunk under it, and a dome
    // open below, whose plate sank so deep that a look from there finds the edge of it.
    const shell = turned([...arc(1, 0.4, Math.PI / 2), ...arc(0.98, Math.PI / 2, 0.4).map(([r, y]) => [r, y + 0.02])]);
    const plates = radius => group(mesh('breastplate', shell, steel), mesh('name-plate', plate(1, radius), red));
    const walls = (lid = steel) => [
      box('floor', [1, 0.1, 1], [0, 0.05, 0]),
      box('left', [0.1, 0.8, 1], [-0.45, 0.5, 0]),
      box('right', [0.1, 0.8, 1], [0.45, 0.5, 0]),
      box('front', [0.8, 0.8, 0.1], [0, 0.5, 0.45]),
      box('back', [0.8, 0.8, 0.1], [0, 0.5, -0.45]),
      box('lid', [1, 0.1, 1], [0, 0.95, 0], lid)
    ];
    const gem = x => box('gem', [0.2, 0.2, 0.2], [x, 0.2, 0], red);
    // The lid on a hinge its game turns, and one that changes its shape.
    const hinged = group(...walls().slice(0, 5), gem(0), group(walls()[5]));
    const bending = walls()[5];
    bending.geometry.setMorphTargets([
      { name: 'open', position: new Float32Array(bending.geometry.getAttribute('position').count * 3) }
    ]);
    const chest = defineModel('test-chest', m => {
      m.box(1, 0.1, 1, 0x885533).ground().name('floor');
      for (const x of [-0.45, 0.45]) m.box(0.1, 0.8, 1, 0x885533).at(x, 0.5, 0).name('end');
      for (const z of [-0.45, 0.45]) m.box(0.8, 0.8, 0.1, 0x885533).at(0, 0.5, z).name('side');
      m.box(1, 0.1, 1, 0x885533).at(0, 0.95, 0).name('lid');
      m.box(0.2, 0.2, 0.2, 0xcc2222).at(0, 0.2, 0).name('gem');
      m.box(0.2, 0.2, 0.2, 0xcc2222).at(0.25, 0.2, 0).inside().name('heart');
    });
    const jointed = chest.object();
    const lid = jointed.children.at(-1);
    const hinge = new E.Object3D();
    jointed.addChild(hinge);
    hinge.addChild(lid);
    show({
      sunk: plates(0.96),
      deep: group(mesh('dome', turned(arc(1, 0, Math.PI / 2)), steel), mesh('name-plate', plate(1, 0.9), red)),
      worn: plates(1.01),
      chest: group(...walls(), gem(0)),
      vitrine: group(...walls(glass), gem(0)),
      row: group(...walls(), gem(0), gem(0.8)),
      bending: group(...walls().slice(0, 5), bending, gem(0)),
      kit: chest.object(),
      jointed,
      hinged
    });
  });
  const { models, omitted } = await checkModels(page);
  assert.equal(omitted, undefined);
  const byId = Object.fromEntries(models.map(model => [model.slotId, model]));
  const told = id => byId[id].problems.find(({ code }) => code === 'HIDDEN')?.message;
  assert.deepEqual([hiddenIn(byId.sunk), hiddenIn(byId.worn)], [['name-plate'], []]);
  assert.match(told('sunk'), /^`name-plate` lies inside `breastplate` where no side shows it, so its 48 triangles/);
  assert.match(told('deep'), /^`name-plate` lies inside `dome` where no side shows more of it than an edge from below/);
  assert.deepEqual(hiddenIn(byId.chest), ['gem']);
  assert.match(
    told('chest'),
    /^no side shows `gem`, as other parts cover it, so its 12 triangles are drawn for nothing$/
  );
  assert.deepEqual(hiddenIn(byId.kit), ['gem'], 'the heart is marked as meant to be there');
  assert.deepEqual(hiddenIn(byId.vitrine), [], 'glass hides nothing');
  assert.deepEqual(hiddenIn(byId.row), [], 'another gem of the row shows');
  for (const id of ['bending', 'jointed', 'hinged']) assert.deepEqual(hiddenIn(byId[id]), [], `${id}: the lid opens`);
  assert.deepEqual(page.problems, []);
});

test('a part whose triangles face inwards is told with the repair of that, and a lining is not', { skip }, async t => {
  const page = await stage(t, () => {
    const steel = E.createStandardMaterial3D({ color: 0x8899aa });
    const red = E.createStandardMaterial3D({ color: 0xcc2222 });
    const both = E.createStandardMaterial3D({ color: 0xcc2222, side: 'double' });
    const body = () => mesh('body', turned(arc(1, 0, Math.PI)), steel);
    const sheet = (z, round, wide = 1.2) => {
      const [a, b, c, d] = [
        [-wide / 2, 0, z],
        [wide / 2, 0, z],
        [wide / 2, 1.2, z],
        [-wide / 2, 1.2, z]
      ];
      return E.createGeometry3D({ positions: (round ? [c, b, a, d, c, a] : [a, b, c, a, c, d]).flat() });
    };
    const back = (name, round) => {
      const made = mesh(name, plate(1, 1.01, round), red);
      made.setRotation(0, Math.PI, 0);
      return made;
    };
    const slab = () => mesh('slab', E.createBoxGeometry3D({ width: 1, height: 1, depth: 0.1 }), steel, [0, 0.6, 0]);
    show({
      right: group(body(), mesh('plate', plate(1, 1.01), red)),
      wrong: group(body(), mesh('plate', plate(1, 1.01, true), red)),
      flat: group(slab(), mesh('notice', sheet(0.052, true, 0.6), red)),
      doubled: group(body(), mesh('plate', plate(1, 1.01, true), both)),
      // One of a pair, as an ear that was mirrored without its corners.
      pair: group(body(), mesh('ear', plate(1, 1.01), red), back('ear', true)),
      // A cloak behind a body, its outside and, in the same place, its lining, each drawn from its own side.
      cloak: group(slab(), mesh('cloth', sheet(-0.1, true), red), mesh('lining', sheet(-0.1, false), steel)),
      rug: group(mesh('poster', sheet(0, false), red))
    });
  });
  const { models } = await checkModels(page);
  const byId = Object.fromEntries(models.map(model => [model.slotId, model]));
  for (const [id, part] of [
    ['wrong', 'plate'],
    ['flat', 'notice'],
    ['pair', 'ear']
  ]) {
    assert.deepEqual(hiddenIn(byId[id]), [part], id);
    assert.match(
      byId[id].problems.find(({ code }) => code === 'HIDDEN').message,
      /^hardly anything of `\w+` shows, as the side of its triangles that is drawn faces inwards: turn the order/
    );
  }
  for (const id of ['right', 'doubled', 'cloak', 'rug']) assert.deepEqual(hiddenIn(byId[id]), [], id);
  assert.deepEqual(page.problems, []);
});

test('the kit says which part is meant to be inside another, and that one is not called hidden', { skip }, async t => {
  const page = await stage(t, () => {
    const lamp = defineModel('test-lamp', m => {
      m.box(1, 1, 1, 0x555555).ground().name('case');
      m.box(0.2, 0.2, 0.2, 0xffcc55).at(0, 0.5, 0).name('coil');
      m.box(0.2, 0.2, 0.2, 0xffcc55).at(0.3, 0.5, 0).name('flame');
    });
    show({ lamp: lamp.object() });
    // As a kit of version 5 keeps it, whichever this one is.
    const kept = globalThis.__wingModelKit.kinds.get('test-lamp');
    kept.version = 5;
    kept.notes = ['ball asked for detail 5 and was made with 4'];
    kept.parts.find(part => part.name === 'flame').inside = true;
  });
  const { models } = await checkModels(page);
  assert.deepEqual(hiddenIn(models[0]), ['coil']);
  assert.deepEqual(models[0].notes, ['ball asked for detail 5 and was made with 4']);
});

test('the sheet draws a model in its own metal, pictures and shader, and the main one large', { skip }, async t => {
  const page = await stage(t, () => {
    const ball = turned(arc(1, 0, Math.PI), 48);
    const plump = turned(arc(1, 0, Math.PI), 40);
    const copper = E.createStandardMaterial3D({ color: 0xb87333, metallic: 1, roughness: 0.3 });
    const picture = new E.Texture3D(
      { width: 1, height: 1, data: Uint8Array.of(20, 160, 40, 255) },
      { colorSpace: 'srgb' }
    );
    const painted = E.createStandardMaterial3D({ color: 0xffffff, map: picture, roughness: 0.8 });
    // One the game has let go of since: its arrays are still there to draw it by.
    const gone = E.createStandardMaterial3D({ color: 0x2233dd, roughness: 0.7 });
    const goneBall = turned(arc(1, 0, Math.PI), 24);
    show({
      helmet: mesh('helmet', ball, copper),
      leaf: mesh('leaf', plump, painted),
      orb: mesh('orb', goneBall, gone)
    });
    gone.dispose();
    goneBall.dispose();
  });
  const out = outDir('sheet');
  const seen = await inspectModels(page, { outDir: out, budgets: { helmet: 18000 } });
  assert.equal(seen.sheetError, undefined);
  assert.doesNotMatch(seen.shot.says, /could not be drawn/);
  assert.deepEqual(seen.large, { slotId: 'helmet', file: path.join(out, 'views', 'helmet-large.png') });
  assert.equal(decodePngToRgba(fs.readFileSync(seen.large.file)).width, 960);
  assert.deepEqual(seen.views.toSorted(), ['helmet', 'leaf', 'orb']);
  const [r, g, b] = middle(seen.large.file);
  assert.ok(r > g * 1.15 && g > b * 1.1 && r > 90, `copper is copper: ${[r, g, b].map(Math.round)}`);
  const leaf = middle(path.join(out, 'views', 'leaf-front.png'));
  assert.ok(leaf[1] > leaf[0] * 1.8 && leaf[1] > leaf[2] * 1.5, `the leaf's own picture: ${leaf.map(Math.round)}`);
  const orb = middle(path.join(out, 'views', 'orb-front.png'));
  assert.ok(orb[2] > orb[0] * 1.8, `what the game disposed of is still drawn: ${orb.map(Math.round)}`);
  const text = modelLines(seen).join('\n');
  assert.match(text, /`views\/helmet-large\.png` is `helmet` alone/);
  assert.deepEqual(page.problems, []);
});

test('a material that cannot be drawn is drawn by its corners, and the sheet says so', { skip }, async t => {
  const page = await stage(t, () => {
    const ball = sides => turned(arc(1, 0, Math.PI), sides);
    const broken = E.createStandardMaterial3D({ color: 0xdd3311, roughness: 0.8 });
    broken.shader = { glsl: 'void nothing( {', wgsl: 'fn nothing( {' };
    const picture = new E.Texture3D({ width: 1, height: 1, data: Uint8Array.of(9, 9, 200, 255) }, {});
    const lost = E.createStandardMaterial3D({ color: 0x22aa33, map: picture });
    show({
      vase: mesh('vase', ball(32), broken),
      poster: mesh('poster', ball(30), lost),
      crate: mesh('crate', ball(28), E.createStandardMaterial3D({}))
    });
    picture.dispose();
  });
  const out = outDir('plain');
  const seen = await inspectModels(page, { outDir: out });
  assert.equal(seen.sheetError, undefined);
  assert.match(seen.shot.says, /`poster`.*own materials could not be drawn here/);
  assert.match(seen.shot.says, /`vase`/);
  const vase = middle(path.join(out, 'views', 'vase-front.png'));
  assert.ok(vase[0] > vase[1] * 1.8, `drawn in its colour: ${vase.map(Math.round)}`);
});

test('a hero of a hundred thousand triangles is checked while Wing goes on answering', { skip }, async t => {
  const page = await stage(t, () => {
    const cloth = E.createStandardMaterial3D({ color: 0x884422 });
    // Twenty folds of 5,000 triangles, each dented, one set into the next, and a bead lost within the first.
    const folds = Array.from({ length: 20 }, (_, i) => {
      const made = turned(
        arc(1, 0, Math.PI, 50).map(([r, y], k) => [r * (1 + 0.03 * Math.sin(k)), y]),
        50
      );
      return mesh('fold-' + i, made, cloth, [Math.sin(i) * 0.5, i * 0.2, Math.cos(i) * 0.5]);
    });
    show({ hero: group(...folds, mesh('bead', turned(arc(0.05, 0, Math.PI, 6), 8), cloth, [0, 1.2, 0.5])) });
  });
  let longest = 0;
  let last = performance.now();
  const beat = setInterval(() => {
    longest = Math.max(longest, performance.now() - last);
    last = performance.now();
  }, 10);
  const { models, omitted } = await checkModels(page, { budgets: { hero: 120000 } }).finally(() => clearInterval(beat));
  assert.equal(omitted, undefined);
  assert.ok(models[0].triangles > 100000, String(models[0].triangles));
  assert.deepEqual([hiddenIn(models[0]), models[0].notes], [['bead'], []]);
  assert.deepEqual(
    models[0].problems.map(({ code }) => code),
    ['HIDDEN', 'MANY_MESHES']
  );
  t.diagnostic(`Wing stood still for ${Math.round(longest)} ms at most`);
  assert.ok(longest < 1000, `${Math.round(longest)} ms without an answer`);
});

test('a model from a file is told by its cost and drawn, and one still loading is named', { skip }, async t => {
  const page = await stage(t, async () => {
    const load = E.loadGltfFromUrl3D;
    window.__wingController = {
      getModelStatus: () => ({ ready: ['ship', 'lost'], pending: ['whale'] }),
      getSlotModels: () => [
        { slotId: 'ship', source: 'ship', count: 1 },
        { slotId: 'ship-red', source: 'ship', count: 2 }
      ],
      wing: { slots: { ship: '/ship.glb', lost: '/nowhere.glb', whale: '/whale.glb' } },
      runtime: { loadGltf: load }
    };
    show({ crate: mesh('crate', E.createBoxGeometry3D({}), E.createStandardMaterial3D({})) });
  });
  const seen = await inspectModels(page, { outDir: outDir('file'), budgets: { ship: 10 } });
  const ship = seen.models.find(model => model.slotId === 'ship');
  assert.deepEqual([ship.file, ship.triangles, ship.count, ship.meshes, ship.size], [true, 12, 3, 1, [2, 1, 1]]);
  assert.deepEqual(
    ship.problems.map(({ code }) => code),
    ['OVER_BUDGET']
  );
  assert.deepEqual(seen.omitted.toSorted(), ['lost', 'whale']);
  assert.match(seen.reasons.whale, /had not loaded/);
  assert.match(seen.reasons.lost, /could not be read/);
  const [r, g] = middle(path.join(folder, 'file', 'views', 'ship-front.png'));
  assert.ok(r > g * 1.5, 'the ship is drawn from its file');
  assert.match(modelLines(seen).join('\n'), /from files, so only their cost was checked: `ship`/);
});

test('what a game throws while its models are drawn is told, and what the browser says of the drawing is not', {
  skip
}, async t => {
  // A page with one leaf for a model. As the sheet asks for the engine, the game's own timer throws and the browser
  // complains.
  const game = `<!doctype html><canvas width="320" height="180"></canvas><script>
    const position = { data: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0), itemSize: 3, count: 3 };
    const thing = {
      matrixWorld: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      children: [],
      traverse() {},
      geometry: { topology: 'triangles', getAttribute: name => (name === 'position' ? position : undefined) },
      material: {}
    };
    window.__wingController = {
      runtime: { rawGame: {}, errors: [], latestState: {}, mode: '3d' },
      wing: {},
      getStandIns: () => [{ slotId: 'leaf', thing, count: 1 }]
    };
  </script>`;
  const engine = `console.error('a complaint of the drawing');
    setTimeout(() => { throw new Error('the game broke meanwhile'); });
    await new Promise(resolve => setTimeout(resolve, 100));`;
  const host = http.createServer((request, response) => {
    const script = request.url.startsWith('/vendor/egret/');
    response.writeHead(200, { 'content-type': script ? 'text/javascript' : 'text/html' }).end(script ? engine : game);
  });
  await new Promise(resolve => host.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    host.closeAllConnections();
    host.close();
  });
  const seen = await playtestGame({
    url: `http://127.0.0.1:${host.address().port}/`,
    outDir: outDir('thrown'),
    autoplaySeconds: 1,
    browserPath: process.env.WING_TEST_BROWSER_EXE,
    checkComposition: false,
    timeoutMs: 30000
  });
  assert.equal(seen.skipped, undefined);
  assert.equal(seen.autoplay.models.models[0].slotId, 'leaf');
  assert.deepEqual(seen.autoplay.errors, ['the game broke meanwhile']);
});

test('without WebGL nothing is said to be hidden that was not looked at', { skip }, async t => {
  const page = await stage(t, () => {
    const steel = E.createStandardMaterial3D({ color: 0x8899aa });
    const bowl = turned([
      ...arc(0.9, Math.PI, Math.PI / 2).map(([r, y]) => [r, y + 0.1]),
      ...arc(1, Math.PI / 2, Math.PI)
    ]);
    show({ bowl: group(mesh('bowl', bowl, steel), mesh('berry', turned(arc(0.06, 0, Math.PI)), steel, [0, 0.1, 0])) });
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  const seen = await inspectModels(page, { outDir: outDir('blind') });
  assert.deepEqual(hiddenIn(seen.models[0]), []);
  assert.match(seen.models[0].notes.join(), /not looked at from its sides.*`berry`/);
  assert.ok(seen.sheetError);
  const text = modelLines(seen).join('\n');
  assert.match(text, /3D four views unavailable/);
  assert.doesNotMatch(text, /no side shows|undefined/);
});
