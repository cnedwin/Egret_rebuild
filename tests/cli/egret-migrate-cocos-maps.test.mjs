// SPDX-License-Identifier: Apache-2.0
// Maps of Tiled in a game from Cocos Creator 3.8: what `egret-migrate rewrite` makes of them, run on a genuine engine.
// tests/fixtures/migrate-cocos/maps.json has small maps and what Cocos 3.8.8 drew of them in a browser: which part of which
// picture, and where each corner of that lay, counted from the upper left of the map and downwards. No test here draws a
// pixel.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync, gzipSync } from 'node:zlib';
import * as egret from '@egret/engine';
import { createPointerInput } from '@egret/engine/input';
import { createSkinUi } from '@egret/engine/web/skin';
import { PNG } from 'pngjs';
import { readMap, sizesIn } from '../../tools/egret-migrate/rewrite/maps.mjs';
import {
  colour,
  fileOf,
  idOf,
  made,
  node,
  part,
  picture,
  prefabText,
  quat,
  ref,
  sceneText,
  short,
  size,
  vec2,
  vec3
} from '../fixtures/migrate-cocos/editor.mjs';
import { beginGame, compiles, complaintsOf, folder, knowsTheEngine } from '../fixtures/migrate-cocos/project.mjs';
import { flush, host } from '../helpers/engine.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)),
  { maps, older } = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/migrate-cocos/maps.json'), 'utf8'));

/* The games. */

const box = (width, height, across = 0.5, up = 0.5) =>
    part('cc.UITransform', { _contentSize: size(width, height), _anchorPoint: vec2(across, up) }),
  shown = file =>
    part('cc.Sprite', {
      ...{ _srcBlendFactor: 2, _dstBlendFactor: 4, _color: colour(255, 255, 255), _type: 0, _sizeMode: 1 },
      _spriteFrame: ref(`${idOf(file)}@f9941`, 'cc.SpriteFrame')
    }),
  dims = opacity => part('cc.UIOpacity', { _opacity: opacity }),
  turned = degrees => ({ _lrot: quat(degrees), _euler: vec3(0, 0, degrees) }),
  /** A picture in the project, all white. */
  white = (file, [width, height]) => {
    const png = new PNG({ width, height });
    png.data.fill(255);
    return { ...picture(file, { raw: [width, height] }), [file]: PNG.sync.write(png) };
  },
  slug = name => name.replaceAll(' ', '-'),
  /** A map with its pictures, in a folder of its own. */
  mapFiles = (folder, tmx, sizes) => ({
    ...fileOf(`${folder}/${path.posix.basename(folder)}.tmx`, 'tiled-map', tmx),
    ...Object.assign({}, ...Object.entries(sizes).map(([source, one]) => white(`${folder}/${source}`, one)))
  }),
  tiled = file => part('cc.TiledMap', { _tmxFile: ref(idOf(file), 'cc.TiledMapAsset'), _enableCulling: true }),
  layerPart = (tint = [255, 255, 255, 255]) =>
    part('cc.TiledLayer', { _srcBlendFactor: 2, _dstBlendFactor: 4, _color: colour(...tint) }),
  sceneOf = children => {
    const canvas = node('Canvas', {
      _lpos: vec3(360, 640),
      children: [
        node('Camera', { parts: [part('cc.Camera', { _projection: 0, _clearFlags: 7, _color: colour(0, 0, 0) })] }),
        ...children
      ],
      parts: [box(720, 1280), part('cc.Canvas', { _alignCanvasWithScreen: true })]
    });
    return canvas;
  };

/** The nodes of layers that were changed in the editor. The fixture has them as in the code that measured them. */
const savedLayers = ({ anchor, children = [], layers }) =>
  children.map(({ name, kind, x, y, scale = 1, scaleY = scale, rotation = 0, tint = '#ffffff' }) => {
    const [r, g, b, a = 255] = tint.match(/\w\w/g).map(one => Number.parseInt(one, 16)),
      [width, height] = layers.find(one => one.name === name).size;
    return node(name, {
      ...{ _lpos: vec3(x, y), _lscale: vec3(scale, scaleY, 1), ...turned(-rotation) },
      parts: [
        box(width, height, ...(kind === 'TiledLayer' ? anchor : [0.5, 0.5])),
        kind === 'Sprite'
          ? Object.assign(shown('assets/maps/kept/art/sky.png'), { _color: colour(r, g, b, a) })
          : part(`cc.${kind}`, kind === 'TiledLayer' ? { _color: colour(r, g, b, a) } : {})
      ]
    });
  });
/** A game that shows every map of the fixture, most of them as if nobody had opened them in the editor. */
function atlas(version) {
  const names = Object.keys(maps),
    fileOfMap = name => `assets/maps/${slug(name)}/${slug(name)}.tmx`;
  return {
    ...made(version, `atlas-${version.replaceAll('.', '')}`),
    ...fileOf(
      'assets/main.scene',
      'scene',
      sceneText([
        sceneOf(
          names.map(name =>
            node(name, {
              parts: [box(100, 100, ...(maps[name].anchor ?? [0.5, 0.5])), tiled(fileOfMap(name))],
              children: savedLayers(maps[name])
            })
          )
        )
      ])
    ),
    ...Object.assign({}, ...names.map(name => mapFiles(`assets/maps/${slug(name)}`, maps[name].tmx, maps[name].sizes)))
  };
}

const TILES =
    '<tileset firstgid="1" name="tiles" tilewidth="32" tileheight="32" tilecount="4" columns="4"><tile id="2" type="water"><properties><property name="deep" type="bool" value="true"/></properties></tile><image source="tiles.png" width="128" height="32"/></tileset>',
  layerText = (name, more = '', data = '1,2,3,0,0,4') =>
    `<layer id="1" name="${name}" width="3" height="2"${more}><data encoding="csv">${data}</data></layer>`,
  mapText = (inside, more = '') =>
    `<?xml version="1.0" encoding="UTF-8"?>\n<map version="1.10" orientation="orthogonal" renderorder="right-down" width="3" height="2" tilewidth="32" tileheight="32" infinite="0"${more}><properties><property name="weather" value="rain"/></properties>${inside}</map>`;

/** A game with one map that somebody worked on in the editor, and with others that cannot be shown. */
function yardGame() {
  const YARD = 'assets/art/yard.tmx',
    pin = (name, more = {}) => node(name, { parts: [box(20, 20), shown('assets/art/star.png')], ...more }),
    hero = pin('hero', { _lpos: vec3(10, 12) }),
    // The file shows this one, whatever was saved.
    ground = node('ground', { _active: false, _lpos: vec3(6, -4), parts: [box(96, 64, 0.25, 0), layerPart()] }),
    walls = node('walls', {
      _lpos: vec3(20, 10),
      _lscale: vec3(2, 0.5, 1),
      ...turned(30),
      // It has its point where the map has its own, also if that was moved after this was saved.
      parts: [box(96, 64), layerPart([255, 128, 0, 51]), dims(100)],
      children: [hero]
    }),
    things = node('things', {
      _lpos: vec3(500, 500),
      _lscale: vec3(1.5, 1.5, 1),
      parts: [box(96, 64), part('cc.TiledObjectGroup', {}), dims(51)],
      children: [pin('img1'), node('text2', { parts: [box(50, 20)] }), pin('flag', { _lpos: vec3(-8, 9) })]
    }),
    yard = node('yard', {
      _lpos: vec3(30, -20),
      _lscale: vec3(0.5, 0.5, 1),
      // Its layers are made even while the part is switched off.
      parts: [box(10, 10, 0.25, 0), Object.assign(tiled(YARD), { _enabled: false }), dims(204)],
      children: [
        node('sky', { parts: [box(1, 1), shown('assets/art/sky.png')] }),
        ...[ground, walls],
        // And it hides this one.
        node('shadow', { parts: [box(96, 64, 0.25, 0), layerPart()] }),
        // The file has none of these two any more.
        node('wood', { parts: [box(96, 64), layerPart()] }),
        node('gone', { parts: [box(96, 64), part('cc.TiledObjectGroup', {})], children: [pin('leaf')] }),
        ...[things, pin('tag', { _lpos: vec3(40, 30) })]
      ]
    }),
    canvas = sceneOf([
      yard,
      node('staggered', { parts: [box(60, 60), tiled('assets/art/staggered.tmx')] }),
      node('empty', { parts: [box(60, 60), part('cc.TiledMap', { _tmxFile: null })] })
    ]),
    script = 'assets/Yard.ts';
  canvas._components.push(part(short(idOf(script), 5), { ground: ground._components[1], hero }));
  canvas._components.at(-1).node = canvas;
  return {
    ...made('3.8.4', 'yard'),
    ...fileOf('assets/main.scene', 'scene', sceneText([canvas])),
    ...fileOf(
      script,
      'typescript',
      `import { _decorator, Component, Node, TiledLayer, TiledMap, TiledMapAsset, resources } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('Yard')
export class Yard extends Component {
  @property(TiledLayer) ground: TiledLayer = null;
  @property(Node) hero: Node = null;

  start() {
    const map = this.ground.node.parent.getComponent(TiledMap);
    this.ground.setTileGIDAt(3, 0, 1);
    map.getLayer('walls').addUserNode(this.hero);
    for (const { name, x, y } of map.getObjectGroup('things').getObjects()) console.log(name, x, y);
    resources.load('far/away', TiledMapAsset, (error, asset) => (map.tmxAsset = asset));
  }
}
`
    ),
    ...fileOf(
      YARD,
      'tiled-map',
      mapText(
        [
          TILES,
          '<imagelayer id="7" name="sky" offsetx="4"><image source="sky.png" width="1" height="1"/></imagelayer>',
          ...[layerText('ground', ' offsetx="3" offsety="5"'), layerText('walls'), layerText('shadow', ' visible="0"')],
          '<objectgroup id="5" name="things"><object id="1" name="chest" type="box" gid="4" x="8" y="40" width="32" height="32"/><object id="2" x="10" y="10" width="50" height="20"><text>A</text></object></objectgroup>',
          layerText('extra')
        ].join('')
      )
    ),
    ...fileOf(
      'assets/art/staggered.tmx',
      'tiled-map',
      mapText(TILES + layerText('ground')).replace('orthogonal', 'staggered')
    ),
    ...fileOf(
      'assets/resources/far/away.tmx',
      'tiled-map',
      mapText(TILES.replace('tiles.png', '../../art/tiles.png') + layerText('ground', ' opacity="0.5"'))
    ),
    ...white('assets/art/tiles.png', [128, 32]),
    ...white('assets/art/sky.png', [200, 100]),
    ...white('assets/art/star.png', [20, 20])
  };
}

const begun = new Map(),
  once = (name, files) => {
    if (!begun.has(name)) begun.set(name, beginGame(files()));
    return begun.get(name);
  },
  yard = () => once('yard', yardGame),
  allMaps = (version = '3.8.8') => once(version, () => atlas(version));

/** These stand in the text as they are. */
function has(text, ...pieces) {
  for (const piece of pieces) assert.ok(text.includes(piece), `${piece}\nis not in\n${text}`);
}

/* The project. */

test('maps come over with their pictures, and each of their layers is asked of its map', compiles, async () => {
  const { report, read, json } = await yard();
  assert.deepEqual(report.maps, [
    { id: 'yard', layers: ['sky', 'ground', 'walls', 'shadow', 'things', 'extra'] },
    { id: 'away', layers: ['ground'] }
  ]);
  assert.deepEqual(
    report.problems.map(one => one.replace('assets/main.scene: ', '')),
    [
      'assets/art/staggered.tmx was not turned into a map: Its cells are `staggered`.',
      'assets/resources/far/away.tmx: an opacity or a tint that Tiled has for these layers is left out, since Cocos Creator does not show it: `ground`. In the new game a layer has `alpha` and `tint` for that',
      'The game uses these, and nothing here takes them over. They have to be made anew: assets/art/staggered.tmx',
      'In Cocos a `UIOpacity` on a map or on one of its layers leaves the tiles as they are, and so it does here: `Canvas/yard`',
      'The file of the map has no layer of that name, so the original shows none either: `Canvas/yard/wood`, `Canvas/yard/gone`',
      'In Cocos nothing is seen of what lies in a layer of tiles until `addUserNode` is called for it, so it is hidden. Show it once it is in `among` of the layer: `Canvas/yard/walls/hero`',
      'A tiled map has to be made anew, and an empty box holds its place: `Canvas/staggered`, `Canvas/empty`'
    ]
  );
  has(
    read('src/skins/main.ts'),
    "import { mapOf } from '../app/maps.ts';\n",
    "import { tilemap } from '../kit/tilemap.ts';\n",
    `  const yard = tilemap(ui, frame, {
    in: root, pivot: [0.25, 1], centerX: 55, centerY: -5, scale: 0.5, map: mapOf('yard')
  });
  yard.layer('sky').set({ alpha: 204 / 255 });
  yard.layer('ground').set({ x: 56, y: 104 });
  yard.layer('walls').set({ x: 28.431, y: 114, scale: [2, 0.5], rotation: -30, alpha: 51 / 255 });
  yard.layer('walls').tint = 0xff8000;
  yard.layer('things').set({ scale: 1.5, alpha: 40.8 / 255 });
`,
    "  const hero = picture(ui, { in: yard.layer('walls'), centerX: -14, centerY: 20, picture: 'star', visible: false });\n",
    "  picture(ui, { in: yard.layer('things'), centerX: -8, centerY: -9, picture: 'star' });\n",
    "  return { ground: yard.layer('ground'), hero, yard, staggered, empty };\n"
  );
  assert.match(read('src/data/addresses.ts'), /ADDRESSES: .* = \{ 'far\/away': 'away' \};/);
  has(read('src/data/pictures.ts'), "    maps: [\n      'yard'\n    ],\n");
  has(read('src/scenes/loading.ts'), '{ pictures, fonts, maps, sounds } = GROUPS.first;', 'loadMaps(ui, wing, maps)');
  has(read('src/scenes/gallery.ts'), "async setup() {\n      await loadMaps(theUi(), wing, ['yard', 'away']);\n");
  has(read('design.md'), '| Maps of Tiled | 2 | `yard`, `away`, `src/kit/tilemap.ts` |');
  const { file } = json('wing.game.json').slots.find(one => one.id === 'yard'),
    map = json(file);
  assert.deepEqual(
    map.tilesets.map(({ image, properties }) => [image, properties]),
    [
      [
        'tiles.png',
        [
          { name: 'slot', type: 'string', value: 'tiles' },
          // Before 3.8.6, Cocos leaves off half a dot around each tile.
          { name: 'inset', type: 'float', value: 0.5 }
        ]
      ]
    ]
  );
});

test('what a script does with a map is told, so that nobody forgets it', compiles, async () => {
  const { json } = await yard(),
    { does } = json('design/ledger.json').units['assets/Yard.ts'];
  assert.deepEqual(
    Object.entries(does).map(([id, { what }]) => [id, what]),
    [
      ['11 map', 'this.ground.setTileGIDAt(3, 0, 1)'],
      ['12 map', "map.getLayer('walls').addUserNode(this.hero)"],
      ['13 map', "map.getObjectGroup('things').getObjects()"],
      ['14 map', 'map.tmxAsset = asset']
    ]
  );
});

test(
  'a prefab that is a map and cuts off what lies outside of it asks the map for its layers',
  knowsTheEngine,
  async () => {
    // Break caught: what cuts fills the box of the prefab, and the box was asked for the layers instead of the map in it.
    const PIT = 'assets/art/pit.tmx',
      pit = node('pit', {
        parts: [box(96, 64), tiled(PIT), part('cc.Mask', { _type: 0, _inverted: false }), part('cc.Graphics')],
        children: [node('ground', { _lpos: vec3(5, 5), parts: [box(96, 64), layerPart([255, 128, 0, 255])] })]
      }),
      { out, read, report } = await beginGame({
        ...made('3.8.8', 'pit'),
        ...fileOf('assets/main.scene', 'scene', sceneText([sceneOf([])])),
        ...fileOf('assets/resources/pit.prefab', 'prefab', prefabText(pit)),
        ...fileOf(PIT, 'tiled-map', mapText(TILES + layerText('ground'))),
        ...white('assets/art/tiles.png', [128, 32])
      });
    assert.deepEqual(report.problems, []);
    const text = read('src/skins/pit.ts');
    assert.match(text, /\n {2}const (\w+) = tilemap\(ui, [^]*\n {2}\1\.layer\('ground'\)\.\w+/);
    assert.doesNotMatch(text, /\broot\.layer\(/);
    assert.equal(complaintsOf(out, { strict: true, noUncheckedIndexedAccess: true }), '');
  }
);

test('a strict compiler has nothing to say about a game with maps', knowsTheEngine, async () => {
  const { out } = await yard();
  assert.equal(complaintsOf(out, { strict: true, noUncheckedIndexedAccess: true }), '');
});

/* On an engine without a screen. */

/** Stands in for the canvas on which words are measured and drawn: here a letter is half as wide as it is high. */
const PAGE = `const board = {
    font: '10px sans-serif',
    textBaseline: 'alphabetic',
    measureText(words) {
      const letters = Number.parseFloat(/([\\d.]+)px/.exec(board.font)[1]);
      return { width: (words.length * letters) / 2, actualBoundingBoxAscent: letters * (board.textBaseline === 'middle' ? 0.4 : 0.75) };
    },
    ...{ fillRect() {}, strokeText() {}, fillText() {} },
    getImageData: (x, y, width, height) => ({ data: new Uint8ClampedArray(width * height * 4) })
  };
export const document = { createElement: () => ({ getContext: () => board }) };
`;
/** The new project with all its maps loaded, and an interface to put them in. */
async function open(t, begun, screen = { x: 0, y: 0, width: 720, height: 1280 }) {
  const { out, json, report } = await begun,
    // What a project has loaded belongs to its engine, so each engine has a project of its own.
    own = folder(),
    at = name => path.join(own, name),
    entry = at('node_modules/@egret/2d');
  fs.cpSync(out, own, { recursive: true });
  fs.mkdirSync(entry, { recursive: true });
  fs.writeFileSync(path.join(entry, 'package.json'), '{ "type": "module", "exports": "./index.mjs" }');
  fs.writeFileSync(
    path.join(entry, 'index.mjs'),
    ['@egret/engine', '@egret/engine/bitmapfont', '@egret/engine/shader2d']
      .map(name => `export * from ${JSON.stringify(import.meta.resolve(name))};\n`)
      .join('')
  );
  fs.writeFileSync(at('src/kit/page.mjs'), PAGE);
  fs.writeFileSync(
    at('src/kit/label.ts'),
    `import { document } from './page.mjs';\n${fs.readFileSync(at('src/kit/label.ts'), 'utf8')}`
  );
  const load = name => import(pathToFileURL(at(`src/${name}`)).href),
    engine = await egret.createEngine({ host: host().adapter }),
    scope = engine.createScope(),
    layer = engine.stage.addChild(scope.use(new egret.Sprite())),
    type = egret.createAssetType('sheets', egret.isTexture),
    papers = egret.createAssetType('papers', egret.isTexture),
    { slots } = json('wing.game.json'),
    fileOfSlot = slot => at(slots.find(one => one.id === slot).file);
  t.after(() => engine.dispose());
  engine.assets.register(type, {
    async load({ id }) {
      const { width, height } = PNG.sync.read(fs.readFileSync(fileOfSlot(id.slice('files/'.length))));
      return egret.createTexture(
        egret.createImageData2D({ width, height, pixels: new Uint8Array(width * height * 4) })
      );
    },
    dispose: texture => texture.dispose()
  });
  engine.assets.register(papers, {
    load: async ({ id }) => egret.createWritableTexture(...id.split(' ').map(Number).slice(0, 2)),
    dispose: texture => texture.dispose()
  });
  let count = 0;
  const game = {
      ...{ engine, scope, ui: layer, fontFamily: 'Arial', canvas: screen, screen, safe: screen },
      toStage: (x, y) => layer.localToGlobal(x, y),
      browser: {
        ...{ pointer: createPointerInput({ engine, scope, width: 720, height: 1280 }), stage: engine.stage },
        ...{ frame: screen, unitsPerCssPixel: 1, onScreenChange: () => () => {} },
        loadTexture: name => engine.assets.acquire(egret.createAssetRef(type, `files/${name}`)),
        createWritableTexture: (width, height) =>
          engine.assets.acquire(egret.createAssetRef(papers, `${width} ${height} ${++count}`)),
        async createAtlasLabel() {
          const display = new egret.Sprite();
          return { display, ready: Promise.resolve(), set() {}, dispose: () => display.dispose() };
        }
      }
    },
    ui = createSkinUi(game, {
      onError: error => assert.fail(error.message),
      measureText: (words, font) => ({ width: (words.length * Number.parseFloat(/([\d.]+)px/.exec(font)[1])) / 2 })
    }),
    asset = slot => `data:application/json,${encodeURIComponent(fs.readFileSync(fileOfSlot(slot), 'utf8'))}`,
    [{ tilemap }, { Frame }, { loadMaps, mapOf }] = await Promise.all(
      ['kit/tilemap.ts', 'kit/frame.ts', 'app/maps.ts'].map(load)
    ),
    frame = new Frame([]);
  // As in the new game: what goes by a middle stands there to the part of a unit.
  (await load('app/window.ts')).keepFractions(ui);
  await loadMaps(
    ui,
    { asset },
    report.maps.map(one => one.id)
  );
  return {
    ...{ frame, layer, load, mapOf, ui },
    show: (id, options) => tilemap(ui, frame, { in: layer, x: 0, y: 0, map: mapOf(id), ...options })
  };
}

const childrenOf = node => Array.from({ length: node.numChildren ?? 0 }, (_, i) => node.getChildAt(i)),
  meshesIn = node => (node instanceof egret.Mesh2D ? [node] : childrenOf(node).flatMap(meshesIn)),
  near = (one, other) => Math.abs(one - other) < 0.002,
  /** Where a part has its upper left corner in a box. */
  placeIn = (box, part, { x, y } = { x: 0, y: 0 }) => {
    const on = part.localToGlobal(x, y),
      at = box.globalToLocal(on.x, on.y);
    return [at.x, at.y];
  };
/**
 * What a mesh draws in a map, as the fixture has it: the slot of the picture, the part of it, and where the corners of that
 * part lie in the map, from the upper left of the picture and with the clock.
 */
function quadsOf(box, { art }, mesh) {
  const { positions, uvs, indices } = mesh.geometry,
    { width, height } = mesh.textureLease.value,
    slot = Object.entries(art).find(([, one]) => one === mesh.textureLease)[0];
  return Array.from({ length: positions.length / 8 }, (_, i) => {
    assert.deepEqual(
      [...indices.slice(i * 6, i * 6 + 6)],
      [0, 1, 2, 0, 2, 3].map(one => one + i * 4)
    );
    const corners = [0, 1, 2, 3].map(corner => i * 8 + corner * 2),
      us = corners.map(one => uvs[one] * width),
      vs = corners.map(one => uvs[one + 1] * height),
      [left, right, top, bottom] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)],
      places = [
        [left, top],
        [right, top],
        [right, bottom],
        [left, bottom]
      ].flatMap(([u, v]) => {
        const corner = corners[us.findIndex((one, n) => near(one, u) && near(vs[n], v))];
        return placeIn(box, mesh, { x: positions[corner], y: positions[corner + 1] });
      });
    return [slot, left, top, right - left, bottom - top, ...places];
  });
}
/** All that a layer or an object draws. */
const drawnIn = (box, map, node) => meshesIn(node).flatMap(mesh => quadsOf(box, map, mesh));
/** Two rows are the same but for what a number loses on its way. */
function sameRows(found, wanted, about) {
  const text = rows =>
      rows.map(row => row.map(one => (typeof one === 'number' ? Number(one.toFixed(2)) : one)).join(' ')).join('\n'),
    isSame = (one, other) => (typeof one === 'number' ? near(one, other) : one === other);
  assert.ok(
    found.length === wanted.length &&
      wanted.every((row, i) => row.length === found[i].length && row.every((one, n) => isSame(one, found[i][n]))),
    `${about}:\n${text(found)}\nis not\n${text(wanted)}`
  );
}
/** Has the pictures of the fixture by the names of their slots. */
async function namesFor(begun, name) {
  const at = `assets/maps/${slug(name)}/`,
    slots = (await begun).json('wing.game.json').slots.filter(({ prompt }) => prompt.includes(at)),
    known = new Map(slots.map(({ id, prompt }) => [`${prompt.split(at)[1].split('.png')[0]}.png`, id]));
  return ([source, ...rest]) => [known.get(source) ?? assert.fail(source), ...rest];
}
/** Compares all that is seen of a map with what Cocos drew of it. */
async function sameAs(box, map, name) {
  const slotted = await namesFor(allMaps(), name),
    cornersOf = (part, [left, top, right, bottom]) =>
      [
        [left, top],
        [right, top],
        [right, bottom],
        [left, bottom]
      ].flatMap(([x, y]) => placeIn(box, part, { x, y }));
  assert.deepEqual(
    box.layers.map(one => [one.name, one.visible]),
    maps[name].layers.map(one => [one.name, one.visible]),
    name
  );
  for (const { name: layerName, kind, size: room, drawn } of maps[name].layers) {
    const layer = box.layer(layerName),
      about = `${name}, ${layerName}`;
    if (kind === 'tiles') sameRows(drawnIn(box, map, layer), drawn.map(slotted), about);
    else if (kind === 'picture') {
      const [slot, ...row] = slotted(drawn[0]);
      assert.ok(slot in map.art, about);
      sameRows([cornersOf(layer, [0, 0, ...room])], [row], about);
    } else {
      const seen = layer.objects.filter(({ view }) => view);
      assert.deepEqual(
        seen.map(({ id, view }) => [`${meshesIn(view).length ? 'img' : 'text'}${id}`, view.visible]),
        drawn.map(([id, isSeen]) => [id, isSeen]),
        about
      );
      for (const [i, { view }] of seen.entries()) {
        const [id, , ...row] = drawn[i];
        if (id.startsWith('img')) sameRows(drawnIn(box, map, view), [slotted(row)], `${about}, ${id}`);
        else sameRows([cornersOf(view, [0, 0, view.area.width, view.area.height])], [row], `${about}, ${id}`);
      }
    }
  }
}
/** The name that a part has in the code. */
const wordOf = name => name.replace(/[^a-z\d]+(\w)/gi, (_, letter) => letter.toUpperCase());

test('every tile, picture and object of a map lies where Cocos has it, and is drawn in its turn', compiles, async t => {
  const { layer, load, mapOf, ui } = await open(t, allMaps()),
    [{ mainSkin }, { frame }] = await Promise.all(['skins/main.ts', 'app/frame.ts'].map(load)),
    parts = ui.view(mainSkin, { in: layer, x: 0, y: 0 });
  frame.step(1 / 60);
  await flush();
  for (const [name, { size: whole }] of Object.entries(maps)) {
    const box = parts[wordOf(name)];
    // A box is a whole number of units large, and all in it goes by what the map would have.
    assert.deepEqual([box.area.width, box.area.height], whole.map(Math.round), name);
    await sameAs(box, mapOf(slug(name)), name);
    assert.deepEqual(
      sizesIn(mapOf(slug(name)).file),
      { map: whole, layers: maps[name].layers.map(one => one.size) },
      name
    );
  }
  assert.throws(() => mapOf('street'), /The map street is asked for before it was loaded\./);
  const { loadMaps } = await load('app/maps.ts');
  await assert.rejects(loadMaps(ui, { asset: () => undefined }, ['street']), /The game has no map called street\./);
});

test('objects tell what Tiled has of them, with their places counted from the upper left', compiles, async t => {
  const { show } = await open(t, allMaps());
  for (const [name, { layers }] of Object.entries(maps)) {
    const box = show(slug(name));
    for (const { name: layerName, size: room, told } of layers.filter(one => one.told)) {
      const { objects } = box.layer(layerName),
        about = `${name}, ${layerName}`;
      assert.deepEqual(
        objects.map(({ id, name, width, height, offset, rotation, points, properties }) => ({
          ...{ id, name, width, height, offset: [offset.x, offset.y], rotation, points, properties }
        })),
        told.map(({ x, y, points = [], properties = {}, ...rest }) => ({
          // Cocos counts the corners of a shape upwards.
          ...{ ...rest, points: points.map(({ x, y }) => ({ x, y: 0 - y })), properties }
        })),
        about
      );
      // And so it counts the places of the objects, from the foot of the layer.
      sameRows(
        objects.map(({ x, y }) => [x, room[1] - y]),
        told.map(({ x, y }) => [x, y]),
        about
      );
    }
    box.dispose();
  }
});

test(
  'before 3.8.6 half a dot is left off around the tiles of a layer, and none around those of objects',
  compiles,
  async t => {
    const { frame, mapOf, show } = await open(t, allMaps('3.8.0'));
    for (const [name, wanted] of Object.entries(older)) {
      const box = show(slug(name)),
        slotted = await namesFor(allMaps('3.8.0'), name);
      frame.step(1 / 60);
      for (const [i, layer] of box.layers.entries())
        sameRows(
          drawnIn(box, mapOf(slug(name)), layer),
          wanted[i].map(row => slotted(row[0].startsWith('img') ? row.slice(2) : row)),
          `${name}, ${layer.name}`
        );
    }
  }
);

test('tiles move as in Cocos, and those of objects a frame after those of layers', compiles, async t => {
  const { frame, mapOf, show } = await open(t, allMaps()),
    box = show('films'),
    shown = () => box.layers.map(layer => drawnIn(box, mapOf('films'), layer).map(([, x, y]) => [x, y])),
    told = [];
  let last = '';
  for (let i = 0; i < 150; i++) {
    frame.step(1 / 60);
    const now = shown().map(layer => layer.map(place => place.map(Math.round)));
    if (JSON.stringify(now) !== last) told.push([i, ...now]);
    last = JSON.stringify(now);
  }
  assert.deepEqual(
    told,
    maps.films.films.map(([i, , ...layers]) => [i, ...layers])
  );

  // A picture goes only once its time is over, and it is not over with a frame that ends when it does.
  const again = show('films'),
    first = () => drawnIn(again, mapOf('films'), again.layer('ground'))[0][1];
  frame.step(0.21);
  assert.equal(first(), 2);
  frame.step(0.01);
  assert.equal(first(), 38);
});

test('what stands among the tiles is drawn between those that Cocos has it between', compiles, async t => {
  const { frame, show, ui } = await open(t, allMaps());
  for (const [name, { among, size: whole }] of Object.entries(maps).filter(([, one]) => one.among)) {
    const box = show(slug(name)),
      [layer] = box.layers,
      walker = ui.box({ in: layer, width: 4, height: 4, anchor: [2, 2], x: 0, y: 0 }),
      /** How many tiles are drawn before it. */
      before = () => {
        const all = childrenOf(layer);
        return all
          .slice(0, all.indexOf(walker))
          .flatMap(meshesIn)
          .reduce((sum, mesh) => sum + mesh.geometry.positions.length / 8, 0);
      };
    frame.step(1 / 60);
    const [{ drawn }] = maps[name].layers;
    assert.equal(before(), drawn.length, `${name}: it lies over all tiles until it is put among them`);
    layer.among.add(walker);
    for (const [x, y, wanted] of among) {
      // Places are counted from the middle of the map in the fixture, and upwards.
      walker.set({ x: whole[0] / 2 + x, y: whole[1] / 2 - y });
      frame.step(1 / 60);
      assert.equal(before(), wanted, `${name}: ${x}, ${y}`);
    }
    layer.among.delete(walker);
    frame.step(1 / 60);
    walker.dispose();
    box.dispose();
  }
});

test('code asks for tiles and puts others in their place, and tints a layer', compiles, async t => {
  const { frame, mapOf, show } = await open(t, yard()),
    map = mapOf('yard'),
    box = show('yard'),
    ground = box.layer('ground'),
    /** The tiles that are seen, each with the cell that it is in. */
    seen = () => {
      frame.step(1 / 60);
      return drawnIn(ground, map, ground).map(([, x, , , , left, top]) =>
        [Math.floor(x / 32) + 1, (left - 3) / 32, (top - 5) / 32].join(' ')
      );
    },
    hues = () => new Set(meshesIn(ground).map(mesh => mesh.sharedMaterial));
  assert.deepEqual(seen(), ['1 0 0', '2 1 0', '3 2 0', '4 2 1']);
  assert.deepEqual(
    [
      [0, 0],
      [2, 1],
      [0, 1],
      [3, 0],
      [-1, 0]
    ].map(([column, row]) => ground.at(column, row)),
    [1, 4, 0, 0, 0]
  );
  ground.put(0, 1, 3);
  ground.put(1, 0, 0);
  // Nothing is drawn for a tile that no picture has, and there is no such cell.
  ground.put(2, 0, 99);
  ground.put(9, 9, 1);
  assert.deepEqual(seen(), ['1 0 0', '3 0 1', '4 2 1']);
  assert.deepEqual([ground.at(0, 1), ground.at(1, 0), ground.at(2, 0)], [3, 0, 0]);

  const plain = hues();
  assert.equal(ground.tint, 0xffffff);
  ground.tint = 0xff8000;
  seen();
  assert.equal(ground.tint, 0xff8000);
  assert.equal(
    [...hues()].some(one => plain.has(one)),
    false
  );

  assert.deepEqual(box.properties, { weather: 'rain' });
  assert.deepEqual(box.tileOf(3), { type: 'water', properties: { deep: true } });
  assert.deepEqual(box.tileOf(2), { type: '', properties: {} });
  assert.deepEqual(box.placeOf(2, 1), { x: 64, y: 32 });
  assert.throws(() => box.layer('grass'), /The map has no layer called grass\./);
});

test(
  'of a large map only what is near the screen is drawn, and nothing of a layer that is hidden',
  compiles,
  async t => {
    const { frame, mapOf, show } = await open(t, yard()),
      { file, art } = mapOf('yard'),
      [columns, rows] = [200, 100],
      layer = name => ({
        ...{ type: 'tilelayer', name, visible: true, opacity: 1, width: columns, height: rows },
        data: Array.from({ length: columns * rows }, (_, i) => 1 + (i % 4))
      }),
      large = { file: { ...file, width: columns, height: rows, layers: [layer('ground'), layer('over')] }, art },
      box = show('yard', { map: large, pivot: [0, 0] }),
      count = one => meshesIn(one).reduce((sum, mesh) => sum + mesh.geometry.positions.length / 8, 0),
      /** The cells that are drawn, of those that the screen shows. */
      onScreen = () =>
        new Set(
          drawnIn(box, large, box.layer('ground'))
            .map(row => [(box.x + row[5]) / 32, (box.y + row[6]) / 32])
            .filter(([x, y]) => x > -1 && y > -1 && x < 720 / 32 && y < 1280 / 32)
            .map(String)
        ).size;
    box.layer('over').visible = false;
    for (const [x, y, wanted] of [
      [0, 0, 23 * 40],
      [-3200, -640, 23 * 40],
      [-6000, 0, 13 * 40]
    ]) {
      box.set({ x, y });
      frame.step(1 / 60);
      assert.equal(onScreen(), wanted, `${x}, ${y}`);
      assert.ok(count(box.layer('ground')) < 6000, `${count(box.layer('ground'))} tiles are drawn`);
      // Nothing stands among them, and none lies on another: large blocks of them are drawn at once.
      assert.ok(
        meshesIn(box.layer('ground')).length < 30,
        `They are drawn in ${meshesIn(box.layer('ground')).length} parts`
      );
    }
    assert.equal(count(box.layer('over')), 0);
    box.layer('over').visible = true;
    frame.step(1 / 60);
    assert.equal(count(box.layer('over')), count(box.layer('ground')));
  }
);

/* The files. */

test('what Cocos reads of a file comes over, and all that it leaves out is told', () => {
  const packed = pack => Buffer.from(pack(Buffer.from(new Uint32Array([1, 2, 3, 0, 0, 4]).buffer))).toString('base64'),
    turn = (inside, change = text => text) =>
      readMap(change(mapText(TILES + inside)), {
        ...{ file: 'assets/art/yard.tmx', ofCocos: true, inset: 0, say: text => text, read: () => undefined },
        picture: file =>
          file.includes('gone') ? undefined : { slot: 'one', address: 'one.png', width: 200, height: 50 }
      }),
    /** The layers of a map: each with its name, its tiles or how many objects it has, its opacity and its size. */
    read = inside => {
      const { map, notes } = turn(inside),
        { map: whole, layers } = sizesIn(map);
      return {
        ...{ notes, whole },
        layers: map.layers
          .filter(({ type }) => type !== 'group')
          .map(({ name, data, objects, opacity }, i) => [
            name,
            String(data ?? objects?.length ?? ''),
            opacity,
            layers[i]
          ])
      };
    },
    refuses = (inside, reason, change) => assert.throws(() => turn(inside, change), { message: reason });
  // Cocos finds the node of a layer by its name, so the last one takes the place of those before it.
  assert.deepEqual(
    read(layerText('ground') + layerText('ground', '', '4,4,4,4,4,4') + '<objectgroup name="ground"/>'),
    {
      notes: [
        'several layers are called `ground`, and Cocos Creator shows only the last of them: the others are left out'
      ],
      whole: [96, 64],
      layers: [
        ['ground', '4,4,4,4,4,4', 1, [96, 64]],
        ['ground', '0', 1, [96, 64]]
      ]
    }
  );
  assert.deepEqual(read(layerText('low', ' opacity="0.5" tintcolor="#ff0000"') + layerText('high', ' opacity="0"')), {
    notes: [
      'an opacity or a tint that Tiled has for these layers is left out, since Cocos Creator does not show it: `low`, `high`. In the new game a layer has `alpha` and `tint` for that'
    ],
    whole: [96, 64],
    layers: [
      ['low', '1,2,3,0,0,4', 1, [96, 64]],
      ['high', '1,2,3,0,0,4', 1, [96, 64]]
    ]
  });
  // A picture is as large as its file, whatever the map says, and one that is not there leaves no layer.
  assert.deepEqual(
    read(
      ['gone', 'sky']
        .map(name => `<imagelayer name="${name}"><image source="${name}.png" width="1" height="1"/></imagelayer>`)
        .join('') + '<imagelayer name="clear" opacity="0"><image source="sky.png" width="1" height="1"/></imagelayer>'
    ).layers,
    [
      ['sky', '', 1, [200, 50]],
      ['clear', '', 0, [200, 50]]
    ]
  );
  assert.deepEqual(read(`<group name="all">${layerText('ground')}</group>`), {
    notes: [
      'the layers in the group `all` are left out, as in Cocos Creator: take them out of the group in Tiled to see them'
    ],
    ...{ whole: [0, 0], layers: [] }
  });
  assert.deepEqual(read(`<tileset firstgid="5" source="gone.tsx"/>${layerText('ground', '', '1,5,6,0,0,4')}`).notes, [
    'assets/art/gone.tsx is not there.'
  ]);
  // The margin is around the whole picture, so that a fourth tile has no room beside three of them.
  assert.deepEqual(
    turn(
      '<tileset firstgid="5" name="edged" tilewidth="32" tileheight="32" margin="2" tilecount="8" columns="4"><image source="edged.png" width="130" height="68"/></tileset>'
    ).map.tilesets.map(one => [one.columns, one.tilecount]),
    [
      [4, 4],
      [3, 6]
    ]
  );
  for (const [compression, pack] of [
    ['', one => one],
    [' compression="zlib"', deflateSync],
    [' compression="gzip"', gzipSync]
  ])
    assert.deepEqual(
      read(
        `<layer name="ground" width="3" height="2"><data encoding="base64"${compression}>${packed(pack)}</data></layer>`
      ).layers,
      [['ground', '1,2,3,0,0,4', 1, [96, 64]]],
      compression
    );
  refuses(
    '<layer name="ground" width="3" height="2"><data encoding="base64" compression="zstd">AAAA</data></layer>',
    'Its cells are packed with zstd.'
  );
  refuses(layerText('ground'), 'It has no end, which Cocos Creator does not read.', text =>
    text.replace('infinite="0"', 'infinite="1"')
  );
  refuses(layerText('ground'), 'Its cells are `staggered`.', text => text.replace('orthogonal', 'staggered'));
  refuses('', 'It is no map of Tiled.', () => '<html></html>');
});
