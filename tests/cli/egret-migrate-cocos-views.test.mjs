// SPDX-License-Identifier: Apache-2.0
// The skins that `egret-migrate rewrite` writes for the scenes and prefabs of Cocos Creator 3.8. Each test makes small files
// of its own, written the way the editor writes them. The skins are run on a genuine engine with the kit that they use, and
// what they show has to stand where the nodes say; the last test has a compiler read all of them.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as egret from '@egret/engine';
import { createPointerInput } from '@egret/engine/input';
import { createSkinUi } from '@egret/engine/web/skin';
import { readTree } from '../../tools/egret-migrate/origins/cocos3/nodes.mjs';
import { clipText } from '../../tools/egret-migrate/origins/cocos3/clips.mjs';
import { createCocosViews } from '../../tools/egret-migrate/origins/cocos3/views.mjs';
import { SINGLE_FILE_ENTRIES, STUDIO_ENTRIES, workspaceModules } from '../../tools/pack-single-file.mjs';
import {
  add,
  change,
  colour,
  hang,
  nested,
  node,
  part,
  prefabText as prefab,
  quat,
  ref,
  sceneText as scene,
  size,
  small,
  target,
  vec2,
  vec3
} from '../fixtures/migrate-cocos/editor.mjs';
import { flush, host } from '../helpers/engine.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)),
  rewrite = path.join(root, 'tools/egret-migrate/rewrite');

/* Files as the editor writes them. */

const WHITE = colour(255, 255, 255),
  /** Every picture is as large as this says: without the clear edges that the editor cut off, and with them. */
  PICTURES = {
    ...{ star: { size: [40, 30] }, panel: { size: [60, 60], slice: [10, 12, 14, 16] }, bar: { size: [100, 20] } },
    leaf: { size: [20, 10], whole: [40, 40], offset: [2, 6] },
    // Of an atlas. The slot of one goes by another name, as something else has that already.
    ...{ 'icons@coin': { size: [20, 20], name: 'coin' }, 'icons@gem': { size: [20, 20], name: 'gem', slot: 'ui-gem' } }
  },
  /** Letters that are a picture: each is 60 wide and 32 high, in a line of 40. */
  DIGITS = {
    ...{ picture: 'star', size: 32 },
    data: [
      ...['info size=32', 'common lineHeight=40 base=30 scaleW=40 scaleH=30 pages=1', 'page id=0 file="star.png"'],
      ...[...'x1234'].map(
        one => `char id=${one.charCodeAt(0)} x=0 y=0 width=10 height=10 xoffset=0 yoffset=4 xadvance=60`
      )
    ].join('\n')
  },
  art = name => name && ref(name, 'cc.SpriteFrame'),
  at = (across, up, more) => ({ _lpos: vec3(across, up), ...more }),
  turned = degrees => ({ _lrot: quat(degrees), _euler: vec3(0, 0, degrees) }),
  rect = (width, height, across = 0.5, up = 0.5) =>
    part('cc.UITransform', { _contentSize: size(width, height), _anchorPoint: vec2(across, up) }),
  faint = opacity => part('cc.UIOpacity', { _opacity: opacity }),
  sprite = (picture, more) =>
    part('cc.Sprite', {
      ...{ _srcBlendFactor: 2, _dstBlendFactor: 4, _color: WHITE, _spriteFrame: art(picture), _type: 0, _fillType: 0 },
      ...{ _sizeMode: 1, _fillCenter: vec2(0, 0), _fillStart: 0, _fillRange: 0, _isTrimmedMode: true },
      ...{ _useGrayscale: false, _atlas: null, ...more }
    }),
  /** A picture as large as it is. */
  shown = (picture, more) => [rect(...PICTURES[picture].size), sprite(picture, more)],
  label = (text, more) =>
    part('cc.Label', {
      ...{ _srcBlendFactor: 2, _dstBlendFactor: 4, _color: WHITE, _string: text, _horizontalAlign: 1 },
      ...{ _verticalAlign: 1, _actualFontSize: 40, _fontSize: 40, _fontFamily: 'Arial', _lineHeight: 40, _overflow: 0 },
      ...{
        _enableWrapText: true,
        _font: null,
        _isSystemFontUsed: true,
        _spacingX: 0,
        _isItalic: false,
        _isBold: false
      },
      ...{ _isUnderline: false, _underlineHeight: 2, _cacheMode: 0, _enableOutline: false, _enableShadow: false },
      ...more
    }),
  /** Marks of a `Widget`: the edges and the middles that hold a node. */
  [TOP, MID, BOTTOM, LEFT, CENTER, RIGHT] = [1, 2, 4, 8, 16, 32],
  widget = (alignFlags, more) =>
    part('cc.Widget', {
      ...{ _alignFlags: alignFlags, _target: null, _left: 0, _right: 0, _top: 0, _bottom: 0, _horizontalCenter: 0 },
      ...{ _verticalCenter: 0, _isAbsLeft: true, _isAbsRight: true, _isAbsTop: true, _isAbsBottom: true },
      ...{ _isAbsHorizontalCenter: true, _isAbsVerticalCenter: true, _alignMode: 2, ...more }
    }),
  stretched = () => widget(TOP | BOTTOM | LEFT | RIGHT),
  layout = (type, more) =>
    part('cc.Layout', {
      ...{ _resizeMode: 0, _layoutType: type, _cellSize: size(40, 40), _startAxis: 0, _paddingLeft: 0, _spacingX: 0 },
      ...{ _paddingRight: 0, _paddingTop: 0, _paddingBottom: 0, _spacingY: 0, _verticalDirection: 1, _constraint: 0 },
      ...{ _horizontalDirection: 0, _constraintNum: 2, _affectedByScale: false, _isAlign: false, ...more }
    }),
  /** What a tap calls: `tap(node, 'Buy.onClose')`. */
  tap = (target, call, customEventData = '') => {
    const [name, handler] = call.split('.');
    return small('ClickEvent', { target, component: '', _componentId: `script:${name}`, handler, customEventData });
  },
  button = (transition = 0, more = {}) =>
    part('cc.Button', {
      ...{ clickEvents: [], _interactable: true, _transition: transition, _normalColor: WHITE, _pressedColor: WHITE },
      ...{ _hoverColor: colour(211, 211, 211), _disabledColor: colour(124, 124, 124), _normalSprite: null },
      ...{ _hoverSprite: null, _pressedSprite: null, _disabledSprite: null, _duration: 0.1, _zoomScale: 1.2 },
      ...{ _target: null, ...more }
    }),
  script = (name, fields) => part(`script:${name}`, fields),
  plays = (ids, playOnLoad = false, defaultClip = ids[0]) =>
    part('cc.Animation', {
      ...{ playOnLoad, _clips: ids.map(id => ref(id, 'cc.AnimationClip')) },
      _defaultClip: defaultClip && ref(defaultClip, 'cc.AnimationClip')
    });

/* A project in small. */

const project = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'cocos-views-'));
after(() => fs.rmSync(project, { recursive: true, force: true }));
const put = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
    fs.writeFileSync(path.join(project, name), text);
    return path.join(project, name);
  },
  load = name => import(pathToFileURL(path.join(project, name)).href);
put('package.json', '{ "type": "module" }');
put('node_modules/@egret/2d/package.json', '{ "name": "@egret/2d", "type": "module", "exports": "./index.mjs" }');
put(
  'node_modules/@egret/2d/index.mjs',
  ['@egret/engine', '@egret/engine/shader2d']
    .map(one => `export * from ${JSON.stringify(import.meta.resolve(one))};\n`)
    .join('')
);
put(
  'src/kit/page.mjs',
  `// The canvas of a page, as far as the kit goes: every character is half as wide as it is high.
const nothing = () => {},
  canvas = { width: 1, height: 1, getContext: () => pen },
  pen = {
    ...{ canvas, font: '', fillRect: nothing, fillText: nothing, strokeText: nothing },
    measureText: words => ({ width: (words.length * Number.parseFloat(/([\\d.]+)px/.exec(pen.font)[1])) / 2 }),
    getImageData: (x, y, width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) })
  };
export const document = { createElement: () => canvas };
export const window = new EventTarget();
`
);
const kit = path.join(rewrite, 'kit-cocos'),
  /** What a file of the kit takes from the page. */
  PAGE = { 'label.ts': 'document', 'mask.ts': 'window' };
for (const name of fs.readdirSync(kit)) {
  const text = fs.readFileSync(path.join(kit, name), 'utf8');
  put(`src/kit/${name}`, PAGE[name] ? `import { ${PAGE[name]} } from './page.mjs';\n${text}` : text);
}
put('src/stage.ts', "export const STAGE = { width: 720, height: 1280, fit: 'fixedWidth' };\n");
for (const name of fs.readdirSync(path.join(rewrite, 'template-cocos/src/app')))
  put(`src/app/${name}`, fs.readFileSync(path.join(rewrite, 'template-cocos/src/app', name), 'utf8'));

/** All that was written, but for what tells where its parts are. A compiler reads it at last. */
const written = new Map(),
  taken = new Set(),
  freePlace = file => {
    let place = file;
    for (let i = 2; taken.has(place); i++) place = `${file}${i}`;
    taken.add(place);
    return place;
  };
/**
 * Writes the skins for some files. In place of the ids of the editor stand names: `star` is a picture, `Card` the prefab in
 * `assets/Card.prefab`, `open` a clip, `digits` a font and `script:Card` a script. Skins are asked for by the names of their
 * files. The clips make the nodes that are `shaded` come and go by their colours. `particles` has the files of particle
 * systems, and `sought` the names of nodes that steps look for.
 */
function write(files, { clips = {}, shaded = [], particles = {}, trace, sought } = {}) {
  const owner = `game${taken.size}`,
    named = new Map(
      Object.keys(files).map(file => {
        const [, name, kind] = /([^/]+)\.(\w+)$/.exec(file);
        return [name, { id: name, name, file, kind }];
      })
    ),
    fileOf = clip => `assets/${clip}.anim`,
    assets = {
      at(id) {
        const kind = id in PICTURES ? 'frame' : id in clips ? 'clip' : 'other';
        return (
          named.get(id) ??
          (id === ''
            ? undefined
            : { id, name: PICTURES[id]?.name ?? id, kind, file: kind === 'clip' ? fileOf(id) : `assets/${id}` })
        );
      },
      script: type => {
        const name = /^script:(\w+)$/.exec(type)?.[1];
        return name && { file: `assets/${name}.ts`, class: name, id: name };
      }
    };
  for (const [file, text] of Object.entries(files)) put(`${owner}/${file}`, text);
  // Of a clip itself, only what it moves is read here.
  for (const [name, tracks] of Object.entries(clips))
    put(
      `${owner}/${fileOf(name)}`,
      JSON.stringify(Object.keys(tracks).map(way => ({ __type__: 'cc.animation.HierarchyPath', path: way })))
    );
  const trees = Object.keys(files).map(file => ({
      ...readTree(file, { root: path.join(project, owner) }, assets),
      name: /([^/]+)\.\w+$/.exec(file)[1]
    })),
    views = createCocosViews({
      ...{ trees, assets, say: en => en, freePlace, trace, sought, fonts: { digits: DIGITS } },
      ...{ faces: { round: 'round-font' }, sounds: new Map([['pop', 'pop-sound']]) },
      particles: new Map(Object.entries(particles)),
      pictures: new Map(
        Object.entries(PICTURES).map(
          ([
            id,
            {
              size: [width, height],
              whole,
              offset = [0, 0],
              slice,
              name = id,
              slot = name
            }
          ]) => [
            id,
            {
              ...{ id: slot, width, height, offset, slice },
              ...(whole && { whole: { id: `${id}-whole`, width: whole[0], height: whole[1] } })
            }
          ]
        )
      ),
      clips: new Map(
        Object.entries(clips).map(([name, tracks]) => {
          const clip = { rate: 60, frames: 60, tracks, shaded: new Set(shaded) },
            file = freePlace(`src/data/clips/${name}`);
          written.set(`${file}.ts`, clipText(name, clip, { from: fileOf(name) }));
          put(`${file}.ts`, written.get(`${file}.ts`));
          return [name, { ...clip, file }];
        })
      )
    });
  for (const { path: file, text } of views.files) {
    put(file, text);
    if (!trace) written.set(file, text);
  }
  const skin = name => views.files.find(one => one.skin.includes(`/${name}.`));
  return {
    ...views,
    skin,
    tree: name => trees.find(one => one.name === name),
    /** The code of a skin, without what stands above it. */
    code: name => skin(name).text.replace(/^[^]*?\n(?=export function)/, ''),
    told: views.problems.map(one => one.text)
  };
}

/** An interface on a stage. */
async function open(t) {
  const engine = await egret.createEngine({ host: host().adapter }),
    scope = engine.createScope(),
    layer = engine.stage.addChild(scope.use(new egret.Sprite())),
    pictures = egret.createAssetType('test-pictures', egret.isTexture),
    window = { x: 0, y: 0, width: 720, height: 1280 };
  t.after(() => engine.dispose());
  engine.assets.register(pictures, {
    async load({ id }) {
      const { size, whole } = PICTURES[id.replace(/^files\/|-whole$/g, '')],
        [width, height] = id.endsWith('-whole') ? whole : size;
      return egret.createTexture(
        egret.createImageData2D({ width, height, pixels: new Uint8Array(width * height * 4) })
      );
    },
    dispose: texture => texture.dispose()
  });
  const game = {
      ...{ engine, scope, ui: layer, fontFamily: 'Arial', canvas: window, screen: window, safe: window },
      browser: {
        ...{ pointer: createPointerInput({ engine, scope, width: 720, height: 1280 }), stage: engine.stage },
        ...{ frame: window, unitsPerCssPixel: 1, onScreenChange: () => () => {} },
        loadTexture: name => engine.assets.acquire(egret.createAssetRef(pictures, `files/${name}`)),
        // The words themselves are not drawn.
        createWritableTexture: () => new Promise(() => {}),
        async createAtlasLabel() {
          const display = new egret.Sprite();
          return { display, ready: Promise.resolve(), set() {}, dispose: () => display.dispose() };
        }
      }
    },
    ui = createSkinUi(game, {
      ...{ locale: 'zh-CN', slices: { panel: PICTURES.panel.slice }, fonts: { digits: DIGITS } },
      textInput: Object.fromEntries(['open', 'move', 'setValue', 'commit', 'cancel'].map(name => [name, () => {}])),
      onError: error => assert.fail(error.message),
      measureText: (words, font) => ({ width: (words.length * Number.parseFloat(/([\d.]+)px/.exec(font)[1])) / 2 })
    });
  // As in the new game: what goes by a middle stands there to the part of a unit.
  (await load('src/app/window.ts')).keepFractions(ui);
  await ui.pictures.load([...Object.keys(PICTURES).filter(name => !PICTURES[name].name), 'leaf-whole']);
  return { engine, layer, ui };
}
/** Shows a skin on a stage, or in a box of a size. There are `parts` by the paths of nodes if it was written with `trace`. */
async function show(t, { path: file, name }, room) {
  const { ui, layer, engine } = await open(t),
    parts = {},
    skin = (await load(file))[name];
  ui.trace = (part, key) => (parts[key] = part);
  const view = ui.view(skin, { in: layer, x: 0, y: 0, ...room });
  await flush();
  return { view, parts, engine };
}

/** Where the corners of a node are in its prefab, as its numbers say, with `y` downwards. */
function cornersOf({ root }, way) {
  const chain = [root];
  for (const part of way.split('/').slice(1))
    chain.push(chain.at(-1).children.find(one => one.path === `${chain.at(-1).path}/${part}`));
  const [width, height] = chain.at(-1).size,
    [across, up] = chain.at(-1).anchor;
  return [
    ...[
      [0, 1],
      [1, 1],
      [0, 0],
      [1, 0]
    ]
  ].map(([right, high]) => {
    let [x, y] = [(right - across) * width, (high - up) * height];
    for (const { pos, scale, euler } of chain.slice(1).reverse()) {
      const turn = (euler[2] * Math.PI) / 180,
        [a, b] = [x * scale[0], y * scale[1]];
      [x, y] = [pos[0] + a * Math.cos(turn) - b * Math.sin(turn), pos[1] + a * Math.sin(turn) + b * Math.cos(turn)];
    }
    return [root.anchor[0] * root.size[0] + x, (1 - root.anchor[1]) * root.size[1] - y];
  });
}
/** Where the corners of a part are in a view. */
const cornersIn = (view, part) => {
  const { width, height } = part.area;
  return [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height]
  ].map(([x, y]) => {
    const { x: across, y: down } = part.localToGlobal(x, y),
      own = view.root.globalToLocal(across, down);
    return [own.x, own.y];
  });
};
/** What `tell` says before a finger comes down on the middle of a part, while it is held there, and after that. */
async function underFinger(part, tell) {
  const { frame } = await load('src/app/frame.ts'),
    { pointer } = part.shared.game.browser,
    { x: globalX, y: globalY } = part.localToGlobal(part.area.width / 2, part.area.height / 2),
    sample = () => ({ globalX, globalY, buttons: 1, timestamp: performance.now() }),
    pass = () => {
      for (let i = 0; i < 12; i++) frame.step(1 / 60);
      return tell();
    },
    before = pass(),
    contact = pointer.begin({ pointerId: 1, pointerType: 'touch', ...sample() }),
    held = pass();
  pointer.end(contact, sample());
  return [before, held, pass()];
}
/** These stand in the code as they are. */
function has(code, ...pieces) {
  for (const piece of pieces) assert.ok(code.includes(piece), `${piece}\nis not in\n${code}`);
}
function assertNear(found, wanted, message) {
  const isNear = found.flat().every((one, i) => Math.abs(one - wanted.flat()[i]) < 0.01);
  assert.ok(isNear, `${message}: ${JSON.stringify(found)} is not ${JSON.stringify(wanted)}`);
}

/* The tests. */

test('a prefab becomes a function that reads as if somebody had written it', () => {
  const icon = node('icon', { ...at(10.5, 0), parts: shown('star') }),
    game = node('Buy'),
    close = node('close', {
      ...at(210, 260),
      parts: [rect(40, 30), sprite('star'), button(0, { clickEvents: [tap(game, 'Buy.onClose')] })]
    });
  Object.assign(game, {
    _components: [
      ...[rect(720, 1280), stretched()],
      script('Buy', { icon, coins: [art('star'), art('leaf')], prices: [100, 250], tone: colour(255, 128, 0) })
    ],
    _children: [
      node('mask', { parts: [rect(720, 1280), sprite('panel', { _color: colour(0, 0, 0, 150) }), stretched()] }),
      node('main', {
        parts: [rect(500, 600), sprite('panel', { _type: 1, _sizeMode: 0 }), part('cc.BlockInputEvents')],
        children: [node('title', { ...at(0, 250), parts: [rect(100, 50.4), label('Magic')] }), icon, close]
      })
    ]
  });
  const { skin, names, problems } = write({ 'assets/ui/Buy.prefab': prefab(game) }),
    { text, ...about } = skin('Buy');
  assert.deepEqual(problems, []);
  assert.deepEqual([...names], [['assets/ui/Buy.prefab', { name: 'buySkin', file: 'src/skins/ui/Buy' }]]);
  assert.deepEqual(about, {
    ...{ path: 'src/skins/ui/Buy.ts', name: 'buySkin', skin: 'assets/ui/Buy.prefab' },
    ...{ pictures: ['panel', 'star', 'leaf'], fonts: [], actors: [], maps: [] }
  });
  assert.equal(
    text,
    `// Made from assets/ui/Buy.prefab.
import type { SkinBox, SkinUi } from '@egret/2d';
import { face } from '../../kit/touch.ts';
import { label } from '../../kit/label.ts';
import { picture } from '../../kit/picture.ts';

/** What the editor has for Buy. */
export const BUY = { coins: ['star', 'leaf'], prices: [100, 250], tone: 0xff8000 } as const;

/**
 * Script: Buy, assets/Buy.ts.
 * It fills what it is put in.
 * Taps: close → Buy.onClose.
 */
export function buySkin(ui: SkinUi, root: SkinBox) {
  root.natural({ width: 720, height: 1280 });
  picture(ui, {
    in: root, width: '100%', height: '100%', picture: 'panel', slice: [0, 0, 0, 0], tint: 0x000000, alpha: 150 / 255
  });
  const main = picture(ui, {
    in: root, centerX: 0, centerY: 0, width: 500, height: 600, picture: 'panel', solid: true
  });
  label(ui, { in: main, centerX: 0, centerY: -250, text: 'Magic' });
  const icon = picture(ui, { in: main, centerX: 10.5, centerY: 0, picture: 'star' });
  const close = ui.button({ in: main, centerX: 210, centerY: -260, width: 40, height: 30, skin: face('star') });
  return { icon, close };
}
`
  );
});

/** Every node with a part stands where its numbers say. */
async function standsRight(t, made, name) {
  const { view, parts } = await show(t, made.skin(name)),
    // What is hidden in a row has no place there, by itself or in a box of its own.
    isGone = ({ visible, spot }) => !visible && spot?.collapse,
    ways = Object.keys(parts).filter(way => !way.includes('|') && ![parts[way], parts[way].parent].some(isGone));
  for (const way of ways) {
    const [found, wanted] = [cornersIn(view, parts[way]), cornersOf(made.tree(name), way)],
      middle = corners => [0, 1].map(i => corners.reduce((sum, corner) => sum + corner[i], 0) / 4);
    // A row that had no height is as high as what is in it.
    if (wanted[0][0] < wanted[1][0] && wanted[0][1] < wanted[2][1]) assertNear(found, wanted, way);
    assertNear(middle(found), middle(wanted), way);
  }
  return { view, parts, ways };
}

test('things stand where the nodes stood: by their points, turned, turned over and beside whole units', async t => {
  const wheel = node('wheel', {
      ...at(-120, 80, turned(30)),
      parts: shown('star'),
      children: [
        node('spoke', { ...at(11, -7, { _lscale: vec3(-1, 2, 1) }), parts: [rect(40, 30, 0.2, 1), sprite('star')] }),
        node('point', { ...at(5, 5, turned(-60)), children: [node('end', { ...at(0, 9), parts: shown('bar') })] })
      ]
    }),
    // A script has these, and may turn them or show another picture.
    door = node('door', { ...at(33.5, -20), parts: [rect(60, 60, 0, 0.5), sprite('panel')] }),
    knob = node('knob', { ...at(0.5, 41), parts: [rect(21, 10), button()] }),
    files = {
      'assets/Yard.prefab': prefab(
        node('Yard', {
          parts: [rect(301, 200, 0.5, 0), script('Yard', { door, knob })],
          children: [
            ...[wheel, door, knob],
            node('low', { ...at(-150.5, 0), parts: [rect(100, 20, 0, 0), sprite('bar')] }),
            node('box', { ...at(20, 30), parts: [rect(33, 11)], children: [node('in', { parts: shown('star') })] }),
            node('odd', { ...at(20, 130, { _lscale: vec3(1, -1, 1) }), parts: [rect(25, 15), sprite('leaf')] })
          ]
        })
      )
    };
  const { view, ways } = await standsRight(t, write(files, { trace: true }), 'Yard');
  assert.equal(ways.length, 10);
  has(
    write(files).code('Yard'),
    `  root.place({ anchor: [150.5, 200] });
  const wheel = picture(ui, { in: root, centerX: -120, centerY: 20, rotation: -30, picture: 'star' });
  picture(ui, { in: wheel, pivot: [0.2, 0], x: 31, y: 22, scale: [-1, 2], picture: 'star' });
`,
    "  const door = picture(ui, { in: root, pivot: [0, 0.5], x: 184, y: 220, picture: 'panel' });",
    '  const knob = ui.button({ in: root, centerX: 0.5, centerY: 59, width: 21, height: 10, skin: face() });',
    '  return { door, knob };'
  );
  // Its point stays where it is with another picture, and it turns around that.
  Object.assign(view.door, { picture: 'leaf', rotation: 90 });
  await flush();
  assertNear(
    cornersIn(view, view.door).slice(0, 2),
    [
      [189, 220],
      [189, 240]
    ],
    'the door'
  );
});

test('what leans does so as by the matrix of Cocos', async t => {
  const lean = _rotational => part('cc.UISkew', { _skew: vec2(10, 5), _rotational }),
    twice = { _lscale: vec3(2, 2, 1) },
    panel = (...point) => [rect(60, 40, ...point), sprite('panel', { _sizeMode: 0 })],
    star = (name, across, ...more) => node(name, { ...at(across, 0), parts: [...shown('star'), ...more] }),
    row = node('row', {
      ...at(0, -150),
      parts: [rect(140, 40), layout(1, { _resizeMode: 1, _spacingX: 10 })],
      children: [star('one', -50), star('two', 0, lean(false)), star('three', 50)]
    }),
    top = node('Yard', {
      parts: [rect(600, 400), script('Yard', { row })],
      children: [
        node('sheared', { ...at(-100, 0), ...twice, parts: [...panel(), lean(false)] }),
        node('turned', { ...at(100, 0), ...twice, parts: [...panel(0, 0), lean(true)] }),
        node('words', { ...at(100, 100), parts: [rect(160, 50.4, 0, 0.5), label('12345678'), lean(false)] }),
        row
      ]
    }),
    made = write({ 'assets/Yard.prefab': prefab(top) }, { trace: true });
  assert.deepEqual(made.told, []);
  has(made.code('Yard'), 'skew: [10, -5]');
  const { view, parts } = await show(t, made.skin('Yard')),
    [[tanX, sinX, cosX], [tanY, sinY, cosY]] = [10, 5].map(degrees =>
      ['tan', 'sin', 'cos'].map(name => Math[name]((degrees * Math.PI) / 180))
    ),
    [shear, turn] = [
      [1, tanY, tanX, 1],
      [cosY, sinY, sinX, cosX]
    ];
  // Where the corners come to from the point of a node, by what one to the right and one up are there.
  for (const [name, [left, bottom, width, height], [a, b, c, d], [across, down], scale] of [
    ['sheared', [-30, -20, 60, 40], shear, [200, 200], 2],
    ['turned', [0, 0, 60, 40], turn, [400, 200], 2],
    ['words', [0, -25.2, 160, 50.4], shear, [400, 100], 1]
  ])
    assertNear(
      cornersIn(view, parts[`Yard/${name}`]),
      [bottom + height, bottom].flatMap(y =>
        [left, left + width].map(x => [across + scale * (a * x + c * y), down - scale * (b * x + d * y)])
      ),
      name
    );
  // It pushes nothing aside.
  for (const [name, left] of [
    ['one', 230],
    ['three', 330]
  ])
    assertNear(cornersIn(view, parts[`Yard/row/${name}`]).slice(0, 1), [[left, 335]], name);
});

test('words stay on their point when they change, and what hangs on them goes by that', async t => {
  const words = (name, up, share, high = 50.4, more = {}, ...parts) =>
      node(name, {
        ...at(100, up),
        parts: [rect(160, high, share, 0.5), label('12345678', more), ...parts],
        children: [node('mark', { ...at(60, 0), parts: shown('leaf') })]
      }),
    all = [
      words('first', 100, 0),
      words('middle', 0, 0.5),
      words('last', -100, 1),
      // This one is two parts here, as its colour lets something through and the node may fade.
      words('faint', -200, 0, 63, { _lineHeight: 50, _color: colour(0, 0, 0, 102) }, faint(255))
    ],
    hud = node('Hud', {
      parts: [rect(600, 400), script('Hud', Object.fromEntries(all.map(one => [one._name, one._components[1]])))],
      children: all
    }),
    { view, parts } = await standsRight(t, write({ 'assets/Hud.prefab': prefab(hud) }, { trace: true }), 'Hud');
  for (const [i, { _name }] of all.entries()) {
    view[_name].text = '1';
    await flush();
    assertNear(cornersIn(view, parts[`Hud/${_name}/mark`]).slice(0, 1), [[450, 95 + 100 * i]], _name);
  }
});

test('what a clip of another file moves in a prefab stands by its point there', async t => {
  const lock = node('Lock', {
      parts: shown('panel'),
      children: [
        node('handle', { ...at(10, 10), parts: [rect(40, 30, 0, 0), sprite('star')] }),
        node('row', {
          parts: [rect(70, 40), layout(1, { _resizeMode: 1, _spacingX: 10 })],
          children: [
            node('wheel', { ...at(-15, 0), parts: shown('star') }),
            node('sign', { ...at(25, 0), parts: shown('leaf') })
          ]
        })
      ]
    }),
    door = node('Door', {
      parts: [rect(200, 300), plays(['open'])],
      children: [nested('Lock', 'one', { propertyOverrides: [change(['Lock'], ['_lpos'], vec3(50, 0))] })]
    }),
    rotation = [
      [0, 0],
      [60, 90]
    ],
    x = [
      [0, 10],
      [60, 40]
    ],
    made = write(
      { 'assets/Lock.prefab': prefab(lock), 'assets/Door.prefab': prefab(door) },
      { clips: { open: { 'Lock/handle': { x, rotation }, 'Lock/row/wheel': { rotation } } }, trace: true }
    );
  has(made.code('Lock'), 'pivot: [0, 1], x: 40, y: 20,');
  const { view, parts } = await show(t, made.skin('Door')),
    { frame } = await load('src/app/frame.ts');
  view.open();
  for (const seconds of [1 / 60, 1]) frame.step(seconds);
  // The lower left corner is 40 to the right of the middle of the lock, and what was above that is beside it now.
  assertNear(
    cornersIn(view, parts['Lock/handle']).filter((_, i) => i % 2 === 0),
    [
      [220, 140],
      [190, 140]
    ],
    'the handle'
  );
  // What turns in a row leaves the others in it where they are.
  assertNear(cornersIn(view, parts['Lock/row/sign']).slice(0, 1), [[165, 145]], 'the sign');
});

test('a row, a column and a grid place what they hold as in the original', async t => {
  const star = (name, x, y = 0, more = {}) => node(name, { ...at(x, y), parts: shown('star'), ...more }),
    hiddenStar = () => star('gone', 0, 0, { _active: false }),
    // With nothing in it, a row that is as wide as what it holds has less than no width.
    spare = node('spare', { ...at(0, -180), parts: [rect(-10, 60), layout(1, { _resizeMode: 1, _spacingX: 10 })] }),
    hidden = hiddenStar(),
    files = {
      'assets/Bag.prefab': prefab(
        node('Bag', {
          parts: [rect(400, 400), script('Bag', { spare, hidden })],
          children: [
            node('row', {
              ...at(0, 150),
              parts: [rect(150, 0), layout(1, { _resizeMode: 1, _spacingX: 10, _paddingLeft: 5, _paddingRight: 5 })],
              children: [star('a', -50), hidden, star('b', 0, 7), star('c', 50, -0.5)]
            }),
            node('column', {
              ...at(-150, 0),
              parts: [rect(60, 200), layout(2, { _spacingY: 4, _paddingTop: 20 })],
              children: [
                ...[star('d', 0, 65), star('e', 0, 31)],
                star('f', 3, -3, { parts: [...shown('star'), script('Star')] })
              ]
            }),
            node('grid', {
              ...at(60, 0),
              parts: [
                rect(130, 64, 0.5, 1),
                layout(3, { _resizeMode: 1, _spacingX: 5, _spacingY: 4, _constraint: 2, _constraintNum: 3 })
              ],
              children: [star('g', -45, -15), star('h', 0, -15), star('i', 45, -15), star('j', -45, -49), hiddenStar()]
            }),
            // Nothing in these comes or goes, so all of it can stay where it is.
            node('still', {
              ...at(0, -120),
              parts: [rect(90, 30), layout(1)],
              children: [star('k', -25), star('l', 25)]
            }),
            node('alone', { ...at(0, -150), parts: [rect(90, 30), layout(1)], children: [hiddenStar()] }),
            spare
          ]
        })
      )
    };
  await standsRight(t, write(files, { trace: true }), 'Bag');
  has(
    write(files).code('Bag'),
    `  const row = ui.box({
    in: root, centerX: 0, centerY: -150, height: 30, layout: 'row', align: 'center', gap: 10, padding: [0, 5, 0, 5]
  });
  picture(ui, { in: row, picture: 'star' });
  const hidden = picture(ui, { in: row, picture: 'star', visible: false, collapse: true });
  const b = picture(ui, { in: row, picture: 'star' });
  const c = picture(ui, { in: row, picture: 'star' });
  // A row or a column puts things in its middle, on whole units, and an edge may go by a share of its box. These stand beside that.
  b.anchorOffsetY = 7;
  c.anchorOffsetY = -0.5;
`,
    `  const f = picture(ui, { in: column, picture: 'star', collapse: true });
  f.anchorOffsetX = -3;
`,
    `  const grid = ui.box({ in: root, centerX: 60, y: 200, width: 130, layout: 'grid', gap: 5, rowGap: 4, columns: 3 });
  for (let i = 0; i < 4; i++) picture(ui, { in: grid, picture: 'star' });
`,
    '  const still = ui.box({ in: root, centerX: 0, centerY: 120, width: 90, height: 30 });',
    `  const spare = ui.box({ in: root, centerX: 0, centerY: 180, height: 60, layout: 'row', align: 'center', gap: 10 });
  return { spare, hidden, f };
`
  );
});

test('what no row or grid here can do stands where it stood, and is told', async t => {
  const star = (name, across, up = 0, more) => node(name, { ...at(across, up), parts: shown('star'), ...more }),
    // It comes at some time, so these would be rows if they could.
    hidden = () => star('hidden', 0, 0, { _active: false }),
    row = (name, up, look, ...children) =>
      node(name, { ...at(0, up), parts: [rect(150, 40), layout(1, look)], children: [...children, hidden()] }),
    files = {
      'assets/Rows.prefab': prefab(
        node('Rows', {
          parts: [rect(400, 400)],
          children: [
            row('back', 150, { _horizontalDirection: 1, _spacingX: 6 }, star('a', 55), star('b', 9)),
            row(
              'shared',
              100,
              { _resizeMode: 2 },
              node('c', { ...at(-37.5, 0), parts: [rect(75, 30), sprite('star', { _sizeMode: 0 })] })
            ),
            row('small', 50, {}, star('d', -55, 0, { _lscale: vec3(0.5, 0.5, 1) }), star('e', -15)),
            // These are as wide as they look.
            row('large', 0, { _affectedByScale: true }, star('f', -35, 0, { _lscale: vec3(2, 2, 1) }), star('g', 25)),
            node('cells', {
              ...at(0, -100),
              parts: [rect(130, 64), layout(3)],
              children: [star('h', -45, 17), node('i', { ...at(5, 22), parts: shown('panel') }), hidden()]
            }),
            row('moved', -160, {}, star('j', -55, 0, { parts: [...shown('star'), plays(['slide'])] }))
          ]
        })
      )
    },
    slide = {
      x: [
        [0, -55],
        [60, 55]
      ]
    },
    clips = { slide: { '': slide } },
    made = write(files, { clips });
  await standsRight(t, write(files, { clips, trace: true }), 'Rows');
  assert.deepEqual(made.told, [
    ...[
      ['begins at the right or at the bottom', 'a row with 6', 'back'],
      ['sizes what it holds', 'a row with 0', 'shared'],
      ['has cells of several sizes', 'a grid with 0 and 0', 'cells'],
      ['holds what an animation moves', 'a row with 0', 'moved']
    ].map(
      ([why, what, name]) =>
        `What a layout holds stands where it stood, as the layout ${why}. It was ${what} between, and code has to place what comes later: \`Rows/${name}\``
    )
  ]);
  has(
    made.code('Rows'),
    `  for (const [centerX, visible] of [[55, true], [9, true], [0, false]] as const)
    picture(ui, { in: back, centerX, centerY: 0, picture: 'star', visible });
`,
    "  const large = ui.box({ in: root, centerX: 0, centerY: 0, width: 150, height: 40, layout: 'row', align: 'center' });"
  );
});

test('what a row or a column can not turn, scale or hold by an edge has a box of its own in it', async t => {
  const star = (name, across, more = {}, ...parts) =>
      node(name, { ...at(across, 0), parts: [...shown('star'), ...parts], ...more }),
    row = (name, up, width, look, ...children) =>
      node(name, {
        ...at(0, up),
        parts: [rect(width, 40), layout(1, { _resizeMode: 1, _spacingX: 10, ...look })],
        children
      }),
    bent = star('bent', -75, turned(30)),
    half = { _lscale: vec3(0.5, 0.5, 1) },
    seeing = row(
      'seeing',
      -100,
      70,
      { _affectedByScale: true },
      star('tilted', -25, { ...half, ...turned(30) }),
      star('upright', 15)
    ),
    over = { _lscale: vec3(-1, 1, 1) },
    // The first is drawn to the left of the room that it is given.
    mirrored = row(
      ...['mirrored', -150, 90, {}],
      node('away', { ...at(-45, 0), ...over, parts: [rect(40, 40, 0, 0.5), sprite('star')] }),
      star('near', 25, over)
    ),
    tagged = row('tagged', 100, 110, {}, nested('Tag', 'tag', {}), star('last', 35)),
    [tag] = tagged._children,
    clip = property => ({
      '': {
        [property]: [
          [0, property === 'scaleX' ? 1 : 0],
          [60, 360]
        ]
      }
    }),
    clips = { spin: clip('rotation'), grow: clip('scaleX') },
    files = {
      'assets/Tag.prefab': prefab(node('Tag', { parts: shown('panel') })),
      'assets/Rows.prefab': ''
    };
  tag._prefab.instance.propertyOverrides = [
    change(['Tag'], ['_lpos'], vec3(-25, 0)),
    ...Object.entries(turned(30)).map(([name, value]) => change(['Tag'], [name], value))
  ];
  tag._prefab.instance.mountedChildren = [hang(['Tag'], node('note', { ...at(0, -20), parts: shown('leaf') }))];
  files['assets/Rows.prefab'] = prefab(
    node('Rows', {
      parts: [rect(400, 400), script('Rows', { bent, seeing, mirrored, tagged })],
      children: [
        row(
          ...['row', 0, 190, {}, bent, star('small', -25, half)],
          ...[star('wheel', 25, {}, plays(['spin'], true)), star('heart', 75, {}, plays(['grow'], true))],
          star('gone', 0, { _active: false, _lscale: vec3(2, 2, 1) })
        ),
        ...[seeing, mirrored, tagged]
      ]
    })
  );
  const made = write(files, { clips });
  assert.deepEqual(made.told, [
    'A box of its own holds it in its row, column or grid. What hides or shows it there is `visible` of that box, its `parent`: `Rows/row/bent`, `Rows/row/gone`'
  ]);
  has(
    made.code('Rows'),
    `  const row = ui.box({ in: root, centerX: 0, centerY: 0, height: 40, layout: 'row', align: 'center', gap: 10 });
  const bentCell = ui.box({ in: row, width: 40, height: '100%', collapse: true });
  const bent = picture(ui, { in: bentCell, centerX: 0, centerY: 0, rotation: -30, picture: 'star' });
`,
    // The box of what is hidden is hidden, and code shows that.
    `  const goneCell = ui.box({ in: row, width: 40, height: '100%', visible: false, collapse: true });
  picture(ui, { in: goneCell, centerX: 0, centerY: 0, scale: 2, picture: 'star' });
`,
    // This layout sees how its parts are scaled.
    "ui.box({ in: seeing, width: 20, height: '100%' });",
    // Around its middle a thing stays in its room.
    "picture(ui, { in: mirrored, scale: [-1, 1], picture: 'star' });"
  );
  const { view, parts } = await standsRight(t, write(files, { clips, trace: true }), 'Rows'),
    { frame } = await load('src/app/frame.ts'),
    small = () => cornersIn(view, parts['Rows/row/small']),
    before = small();
  // An eighth of the way round the wheel is broader, and the heart is far larger. Neither pushes anything aside.
  for (const seconds of [1 / 60, 1 / 8]) frame.step(seconds);
  assertNear(small(), before, 'beside the wheel');
});

test('a list goes with the edges of the screen, and so does what is held in its lines', async t => {
  const line = (name, down, width, hold, across = 0) =>
      node(name, {
        ...at(across, -down),
        parts: [rect(width, 60), sprite('bar', { _sizeMode: 0 }), ...hold],
        children: [node('end', { ...at(width / 2 - 10, 0), parts: [...shown('leaf'), widget(RIGHT)] })]
      }),
    free = node('free', { ...at(-140, -210), parts: [rect(200, 60, 0, 0.5), sprite('bar', { _sizeMode: 0 })] }),
    list = node('list', {
      ...at(0, 640),
      parts: [rect(720, 240, 0.5, 1), widget(TOP | LEFT | RIGHT), layout(2, { _resizeMode: 1 })],
      children: [
        line('full', 30, 720, [widget(LEFT | RIGHT)]),
        line('inset', 90, 660, [widget(LEFT | RIGHT, { _left: 20, _right: 40 })], -10),
        line('last', 150, 200, [widget(RIGHT, { _right: 5 })], 255),
        free
      ]
    }),
    // Nobody has this one, but another screen has a longer one, and its first thing begins where it does.
    strip = node('strip', {
      ...at(0, -100),
      parts: [rect(720, 40), widget(LEFT | RIGHT), layout(1, { _spacingX: 10 })],
      children: [
        node('dot', { ...at(-340, 0), parts: shown('star') }),
        node('dash', { ...at(-300, 0), parts: shown('leaf') })
      ]
    }),
    // What is scrolled stands by its point as well, and begins where that begins which shows a part of it.
    sheet = node('sheet', { ...at(0, 100), parts: [rect(720, 500, 0.5, 1)] }),
    roll = part('cc.ScrollView', {
      ...{ bounceDuration: 1, brake: 0.5, elastic: true, inertia: true, horizontal: false, vertical: true },
      ...{ cancelInnerEvents: true, scrollEvents: [], _content: sheet }
    }),
    shelf = node('shelf', {
      ...at(0, -300),
      parts: [rect(720, 200), widget(LEFT | RIGHT), roll],
      children: [node('view', { parts: [rect(720, 200), widget(LEFT | RIGHT), part('cc.Mask')], children: [sheet] })]
    }),
    page = node('Page', {
      parts: [rect(720, 1280), stretched(), script('Page', { list, free, sheet, roll })],
      children: [list, strip, shelf]
    }),
    made = write({ 'assets/Page.prefab': prefab(page) }, { trace: true });
  for (const more of [0, 240]) {
    const { view, parts } = await show(t, made.skin('Page'), { width: 720 + more, height: 1280 }),
      edgesOf = way => {
        const [[left], [right]] = cornersIn(view, parts[`Page/${way}`]);
        return [left, right];
      };
    for (const [way, ...edges] of [
      ['list/full', 0, 720 + more],
      ['list/full/end', 700 + more, 720 + more],
      ['list/inset', 20, 680 + more],
      ['list/inset/end', 660 + more, 680 + more],
      ['list/last', 515 + more, 715 + more],
      ['list/free', 220 + more / 2, 420 + more / 2],
      ['strip/dot', 0, 40],
      ['strip/dash', 50, 70],
      ['shelf/view/sheet', more / 2, 720 + more / 2]
    ])
      assertNear([edgesOf(way)], [edges], `${way} in ${720 + more}`);
    assertNear(cornersIn(view, view.free).slice(0, 1), [[220 + more / 2, 180]], 'its place in the list');
    assert.equal(view.roll.maxY, 300);
  }
});

test('the lines of a long column do not drift from where they stood, though none is as high as a whole unit', async t => {
  const line = (name, up) => node(name, { ...at(0, up), parts: [rect(160, 50.4), label('12345678')] }),
    low = (name, up) => node(name, { ...at(0, up), parts: [rect(60, 40), sprite('panel', { _sizeMode: 0 })] }),
    list = node('list', {
      parts: [rect(300, 644), layout(2, { _resizeMode: 1, _spacingY: 10 })],
      children: [...Array.from({ length: 10 }, (_, i) => line(`line${i}`, 296.8 - i * 60.4)), low('last', -302)]
    }),
    mixed = node('mixed', {
      ...at(0, -350),
      parts: [rect(300, 160.8), layout(2, { _resizeMode: 1, _spacingY: 10 })],
      children: [line('first', 55.2), low('second', 0), line('third', -55.2)]
    }),
    // This layout sees that these are half as high as they are.
    halves = node('halves', {
      ...at(0, 350),
      parts: [rect(300, 110.8), layout(2, { _resizeMode: 1, _spacingY: 10, _affectedByScale: true })],
      children: [30.2, -30.2].map((up, i) =>
        node(`half${i}`, {
          ...{ ...at(0, up), _lscale: vec3(0.5, 0.5, 1) },
          parts: [rect(60, 100.8), sprite('panel', { _sizeMode: 0 })]
        })
      )
    }),
    // Code puts more of these under the one that is there.
    model = node('model', {
      ...at(0, 420),
      parts: [rect(300, 50.4), layout(2, { _resizeMode: 1, _spacingY: 10 })],
      children: [line('only', 0)]
    }),
    columns = { list, mixed, halves, model },
    rules = node('Rules', { parts: [rect(400, 900), script('Rules', columns)], children: Object.values(columns) }),
    made = write({ 'assets/Rules.prefab': prefab(rules) }),
    { view } = await show(t, made.skin('Rules')),
    [first, last] = [0, 10].map(i => cornersIn(view, view.list.getChildAt(i))[0][1]);
  has(
    made.code('Rules'),
    "const list = ui.box({ in: root, centerX: 0, centerY: 0, width: 300, layout: 'column', align: 'center', gap: 9.4 });",
    // Where they are not alike, this can not make up for it.
    "in: root, centerX: 0, centerY: 350, width: 300, layout: 'column', align: 'center', gap: 10\n",
    "in: root, centerX: 0, centerY: -350, width: 300, layout: 'column', align: 'center', gap: 9.4\n",
    "in: root, centerX: 0, centerY: -420, width: 300, layout: 'column', align: 'center', gap: 9.4\n"
  );
  assert.ok(Math.abs(last - first - 10 * 60.4) < 1, `${last - first}`);
});

test('a file that makes a prefab in it larger moves what the edges of that hold', async t => {
  const frame = () =>
      node('Frame', {
        parts: [rect(400, 300), sprite('panel', { _type: 1, _sizeMode: 0 })],
        children: [
          node('close', { ...at(180, 135), parts: [...shown('star'), widget(TOP | RIGHT)] }),
          node('hole', { parts: [rect(50, 50), part('cc.Mask', { _type: 0, _inverted: false })] })
        ]
      }),
    larger = change(['Frame:UITransform'], ['_contentSize'], size(500, 600));
  // What else is different in the second has all of the prefab written out in the file.
  for (const [way, ...changes] of [['Frame/close'], ['Page/Frame/close', change(['hole:Mask'], ['_inverted'], true)]]) {
    const page = node('Page', {
        parts: [rect(600, 600)],
        children: [nested('Frame', 'one', { propertyOverrides: [larger, ...changes] })]
      }),
      files = { 'assets/Frame.prefab': prefab(frame()), 'assets/Page.prefab': prefab(page) },
      { view, parts } = await show(t, write(files, { trace: true }).skin('Page'));
    assertNear(cornersIn(view, parts[way]).slice(0, 1), [[510, 0]], way);
  }
});

test('a prefab with a point of its own stands by that where its box begins, and fills that as well', async t => {
  const tip = node('Tip', { parts: [rect(400, 400, 1, 0), sprite('panel', { _type: 1, _sizeMode: 0 })] }),
    /** One in the upper left corner of a square. */
    cornerOf = (long, name, [width, height]) =>
      nested('Tip', name, {
        propertyOverrides: [
          change(['Tip'], ['_name'], name),
          change(['Tip'], ['_lpos'], vec3(width - long / 2, long / 2 - height)),
          change(['Tip:UITransform'], ['_contentSize'], size(width, height))
        ]
      }),
    all = cornerOf(400, 'all', [400, 400]),
    page = node('Page', { parts: [rect(400, 400), stretched()], children: [cornerOf(400, 'corner', [100, 40]), all] }),
    // Here nothing goes with the edges of a window.
    still = node('Still', { parts: [rect(600, 600)], children: [cornerOf(600, 'corner', [400, 400])] }),
    // The button that is the top of a prefab fills its box as well, though code has it.
    key = button(0),
    sheet = node('Sheet', { parts: [rect(400, 400, 1, 0), key, script('Sheet', { key })] });
  all._prefab.instance.mountedComponents = [add(['Tip'], stretched())];
  const files = Object.fromEntries([tip, page, still, sheet].map(one => [`assets/${one._name}.prefab`, prefab(one)])),
    made = write(files, { trace: true });
  for (const [name, width, height, ...expected] of [
    ['Still', 600, 600, [0, 0, 400, 400]],
    ['Page', 400, 400, [0, 0, 100, 40], [0, 0, 400, 400]],
    // The first one stands by the middle of the window, as nothing holds it at an edge.
    ['Page', 500, 400, [50, 0, 150, 40], [0, 0, 500, 400]],
    ['Sheet', 500, 300, [0, 0, 500, 300]]
  ]) {
    const { view } = await show(t, made.skin(name), { width, height });
    for (const [i, [left, top, right, bottom]] of expected.entries()) {
      const [first, , , last] = cornersIn(view, view.root.getChildAt(i));
      assertNear(
        [first, last],
        [
          [left, top],
          [right, bottom]
        ],
        `${name} in ${width}`
      );
    }
  }
});

test('what the edges of the screen hold goes with them, and the rest stays by the middle', async t => {
  const logo = node('logo', {
      ...at(-300, 600),
      parts: [...shown('star'), widget(TOP | LEFT, { _top: 25, _left: 40 })]
    }),
    title = node('title', {
      ...at(0, -584.8),
      // The editor has put it there with the height that it had then.
      parts: [rect(80, 40), label('left'), widget(BOTTOM | CENTER, { _bottom: 35.2, _alignMode: 0 })]
    }),
    // It grows to the right from a point beside the middle of the screen.
    score = node('score', { ...at(100, 200), parts: [rect(80, 50.4, 0, 0.5), label('1234')] }),
    // Code makes these longer, and they begin where they began.
    gauge = node('gauge', { ...at(-200, 300), parts: [rect(100, 24, 0, 0.5), sprite('bar', { _sizeMode: 0 })] }),
    meter = node('meter', { ...at(-80, 40), parts: [rect(60, 20, 0, 0.5), sprite('bar', { _sizeMode: 0 })] }),
    made = write(
      {
        'assets/Home.prefab': prefab(
          node('Home', {
            parts: [rect(720, 1280), stretched(), script('Home', { score, gauge, meter })],
            children: [
              ...[logo, title, score, gauge],
              node('sun', { ...at(200, 384), parts: [...shown('star'), widget(TOP, { _top: 0.2, _isAbsTop: false })] }),
              node('bar', {
                ...at(0, -100),
                parts: [
                  rect(700, 20),
                  sprite('bar', { _sizeMode: 0 }),
                  widget(LEFT | RIGHT, { _left: 10, _right: 10 })
                ],
                children: [node('end', { ...at(340, 0), parts: [...shown('star'), widget(RIGHT, { _right: -10 })] })]
              }),
              node('half', {
                ...at(180, 90),
                parts: [
                  ...shown('star'),
                  widget(MID | CENTER, { _verticalCenter: 90, _horizontalCenter: 0.25, _isAbsHorizontalCenter: false })
                ]
              }),
              // What it goes by stood elsewhere, and is not known here.
              node('far', { ...at(5, 6), parts: [...shown('star'), widget(LEFT, { _target: logo, _left: 7 })] }),
              node('odd', { ...at(0, 0.5), parts: [rect(33, 20)] }),
              // A widget goes by a node as if that was not turned.
              node('ribbon', {
                ...at(320, 615),
                ...turned(-45),
                parts: [...shown('star'), widget(TOP | RIGHT, { _top: 10, _right: 20 })]
              }),
              node('rail', {
                ...at(360, 0),
                parts: [rect(720, 1280, 1, 0.5), stretched()],
                children: [node('flag', { ...at(-50, 0), _lscale: vec3(-1, 1, 1), parts: shown('star') }), meter]
              })
            ]
          })
        )
      },
      { trace: true }
    );
  const corners = async (room, text, changes) => {
    const { view, parts } = await show(t, made.skin('Home'), room);
    view.score.text = text;
    for (const part of [view.gauge, view.meter]) Object.assign(part, changes);
    await flush();
    return Object.fromEntries(
      Object.entries(parts)
        .filter(([way]) => !way.includes('|'))
        .map(([way, part]) => [way.replace(/^.*\//, ''), cornersIn(view, part)[0].map(one => +one.toFixed(2))])
    );
  };
  assert.deepEqual(await corners({ width: 720, height: 1280 }, '1234'), {
    ...{ logo: [40, 25], title: [320, 1199.6], sun: [540, 256], bar: [10, 730], end: [680, 725] },
    ...{ half: [520, 535], far: [345, 619], odd: [343.5, 629.5], score: [460, 414.8] },
    ...{ ribbon: [676.46, 0.25], rail: [0, 0], flag: [690, 625], gauge: [160, 328], meter: [640, 590] }
  });
  assert.deepEqual(await corners({ width: 900, height: 1560 }, '1234567', { width: 300, scaleX: 0.5 }), {
    ...{ logo: [40, 25], title: [410, 1479.6], sun: [630, 312], bar: [10, 870], end: [860, 865] },
    ...{ half: [655, 675], far: [435, 759], odd: [433.5, 769.5], score: [550, 554.8] },
    ...{ ribbon: [856.46, 0.25], rail: [0, 0], flag: [870, 765], gauge: [250, 468], meter: [820, 730] }
  });
});

test('a button does under a finger what it did, and stands on its picture', async t => {
  const face = node('face', { parts: shown('panel') }),
    files = {
      'assets/Keys.prefab': prefab(
        node('Keys', {
          parts: [rect(400, 400)],
          children: [
            node('plain', { ...at(0, 100), parts: [...shown('star'), button(0, { _interactable: false })] }),
            node('toned', {
              ...at(50, 100),
              parts: [
                ...shown('star'),
                button(1, {
                  ...{ _hoverColor: colour(0, 255, 0), _pressedColor: colour(255, 255, 255, 100) },
                  ...{ _disabledColor: colour(1, 2, 3), _duration: 0.3 }
                })
              ]
            }),
            node('usual', { ...at(80, 100), parts: [...shown('star'), button(1)] }),
            node('swapped', {
              ...at(100, 100),
              parts: [...shown('star'), button(2, { _normalSprite: art('star'), _pressedSprite: art('leaf') })]
            }),
            node('pushed', {
              ...at(0, 0),
              parts: [rect(60, 60), button(3, { _zoomScale: 0.8, _target: face })],
              children: [face]
            }),
            // A script of the game is built on the button of the engine. The words of this one are all that is seen of it.
            node('own', {
              ...at(0, -100),
              parts: [
                rect(80, 50.4),
                label('Play'),
                Object.assign(button(3), { __type__: 'script:Loud', sound: ref('pop', 'cc.AudioClip') })
              ]
            }),
            node('tinted', { ...at(0, -150), parts: [...shown('star', { _color: colour(255, 0, 0) }), button()] }),
            node('off', { ...at(0, -180), parts: [...shown('star'), Object.assign(button(3), { _enabled: false })] })
          ]
        })
      )
    };
  await standsRight(t, write(files, { trace: true }), 'Keys');
  const made = write(files);
  assert.deepEqual(made.told, ['What a button is tinted with has to be solid here: `Keys/toned`']);
  has(made.skin('Keys').text, "export const LOUD = { sound: 'pop-sound' } as const;");
  has(
    made.code('Keys'),
    `  const plain = ui.button({
    in: root, centerX: 0, centerY: -100, width: 40, height: 30, enabled: false, skin: face('star')
  });
`,
    '  press(frame, toned, { colors: { over: 0x00ff00, disabled: 0x010203 }, seconds: 0.3 });',
    '  press(frame, usual, { colors: {} });',
    "  press(frame, swapped, { pictures: { up: 'star', down: 'leaf' } });",
    `  const pushed = ui.button({ in: root, centerX: 0, centerY: 0, width: 60, height: 60, skin: face() });
  const face2 = picture(ui, { in: pushed, centerX: 0, centerY: 0, picture: 'panel' });
  press(frame, pushed, { scale: 0.8, target: face2 });
`,
    `  label(ui, { in: own, centerX: 0, centerY: 0, text: 'Play' });
  press(frame, own, { scale: 1.2 });
`,
    "skin: face('star', { tint: 0xff0000 })",
    // One that is switched off is a picture.
    "  picture(ui, { in: root, centerX: 0, centerY: 180, picture: 'star' });",
    '  return { plain, toned, usual, swapped, pushed, own, tinted };'
  );
});

test('a finger makes a button larger around its middle, and changes what the button shows', async t => {
  const key = (name, across, up, more) =>
      node(name, { ...at(across, up), parts: [...shown('star'), button(3)], ...more }),
    mark = node('mark', { parts: shown('leaf') }),
    pictures = { _normalSprite: art('star'), _pressedSprite: art('panel') },
    made = write({
      'assets/Tab.prefab': prefab(node('Tab', { parts: [rect(60, 60, 0.5, 0), sprite('panel'), button(3)] })),
      'assets/Dock.prefab': prefab(
        node('Dock', {
          parts: [rect(400, 400), stretched()],
          children: [
            node('odd', {
              ...at(100, 100.5),
              parts: [rect(33, 20), sprite('star', { _sizeMode: 0 }), button(3)]
            }),
            node('row', {
              parts: [rect(150, 40), layout(1, { _spacingX: 10 })],
              children: [
                key('left', -55, 0),
                key('high', -5, 12),
                key('low', 45, -3),
                key('gone', 0, 0, { _active: false })
              ]
            }),
            node('play', {
              ...at(0, 100),
              parts: [rect(80, 50.4), label('Play'), button(1, { _normalColor: colour(1, 2, 3), _pressedColor: WHITE })]
            }),
            node('sound', {
              ...at(0, -100),
              parts: [
                ...shown('star'),
                Object.assign(button(2, { ...pictures, _isChecked: true, _checkMark: mark._components[1] }), {
                  ...{ __type__: 'cc.Toggle', checkEvents: [] }
                })
              ],
              children: [mark]
            })
          ]
        })
      )
    });
  has(
    made.code('Dock'),
    "  const high = ui.button({ in: row, anchor: [20, 3], width: 40, height: 30, skin: face('star') });",
    '  for (const one of [high, low]) one.anchorOffsetY = 15;',
    `  const playLabel = label(ui, { in: play, centerX: 0, centerY: 0, text: 'Play' });
  press(frame, play, { colors: { up: 0x010203 }, target: playLabel });
`,
    "  press(frame, sound, { pictures: { up: 'star', down: 'panel' } });"
  );
  const { view } = await show(t, made.skin('Dock')),
    { odd, left, high, low, play, sound } = view,
    /** How far the edges of a button are from the point where the middle of its node stood. */
    reachOf = (part, x, y) => () => {
      const [[left, top], , , [right, bottom]] = cornersIn(view, part);
      return [x - left, y - top, right - x, bottom - y];
    };
  for (const [part, x, y, atRest] of [
    [odd, 300, 99.5, [16.5, 10, 16.5, 10]],
    [left, 145, 200, [20, 15, 20, 15]],
    [high, 195, 188, [20, 15, 20, 15]],
    [low, 245, 203, [20, 15, 20, 15]]
  ])
    assertNear(await underFinger(part, reachOf(part, x, y)), [atRest, atRest.map(one => one * 1.2), atRest], 'reach');
  const tab = (await show(t, made.skin('Tab'))).view.button,
    topOf = () => tab.localToGlobal(0, 0).y - tab.parent.localToGlobal(0, 0).y;
  // This one stands on its lower edge.
  assertNear([await underFinger(tab, topOf)], [[0, -12, 0]], 'top');
  const words = play.getChildAt(1);
  assert.deepEqual(await underFinger(play, () => words.color), [0x010203, 0xffffff, 0x010203]);
  assert.deepEqual(await underFinger(sound, () => [sound.parts.icon.picture, sound.isOn]), [
    ['star', true],
    ['panel', true],
    ['star', false]
  ]);
});

test('switches: one by itself, and several of which one is on', async t => {
  const mark = more => node('mark', { ...at(2, 0), parts: shown('leaf'), ...more }),
    toggle = (checkMark, more) =>
      Object.assign(button(0, { _isChecked: true, _checkMark: checkMark.component, checkEvents: [], ...more }), {
        __type__: 'cc.Toggle'
      }),
    one = (name, more, place, _name = 'mark') => {
      const inner = mark({ _name, ...(more?._isChecked === false && { _active: false }) });
      return node(name, {
        ...place,
        parts: [...shown('star'), toggle({ component: inner._components[1] }, more)],
        children: [inner, node('words', { ...at(50, 0), parts: [rect(40, 50.4), label('on')] })]
      });
    },
    sound = one('sound', {}, at(0, 100)),
    first = one('first', { _isChecked: false }, at(-60, 0)),
    second = one('second', {}, at(60, 0)),
    files = {
      'assets/Settings.prefab': prefab(
        node('Settings', {
          parts: [rect(400, 400), script('Settings', { sound: sound._components[2], marks: [mark] })],
          children: [
            sound,
            node('tabs', {
              ...at(0, 0),
              parts: [rect(300, 40), part('cc.ToggleContainer', { _allowSwitchOff: true, checkEvents: [] })],
              children: [first, second]
            })
          ]
        })
      )
    };
  await standsRight(t, write(files, { trace: true }), 'Settings');
  const made = write(files),
    { view } = await show(t, made.skin('Settings'));
  assert.deepEqual(made.told, [
    'All switches of a group can be off in the original, and one is always on here: `Settings/tabs/first`, `Settings/tabs/second`'
  ]);
  has(
    made.code('Settings'),
    `  const group = \`Settings/tabs \${++copies}\`;
  const sound = ui.toggle({
    in: root, centerX: 0, centerY: -100, width: 40, height: 30, on: true,
    skin: (ui, root) => {
      meetTouches(root);
      const soundSprite = picture(ui, { in: root, width: '100%', height: '100%', picture: 'star' });
      const mark = picture(ui, { in: root, centerX: 2, centerY: 0, picture: 'leaf' });
      return { icon: soundSprite, show: (_state, isOn = false) => void (mark.visible = isOn) };
    }
  });
  label(ui, { in: sound, centerX: 50, centerY: 0, text: 'on' });
`,
    "width: 40, height: 30, group, value: 'first',",
    "width: 40, height: 30, group, value: 'second', on: true,",
    '  return { sound, first, second };'
  );
  assert.deepEqual(
    [view.sound, view.first, view.second].map(one => one.isOn),
    [true, false, true]
  );

  // One of a group is on when it comes up, whatever its switches say.
  const groups = { none: [false, false], both: [true, true] },
    tabs = Object.entries(groups).map(([name, all]) =>
      node(name, {
        parts: [rect(300, 40), part('cc.ToggleContainer', { _allowSwitchOff: false, checkEvents: [] })],
        // The name that the skin has for it is taken by a node as well.
        children: all.map((_isChecked, i) => one(`${name}${i}`, { _isChecked }, at(100 * i, 0), 'isOn'))
      })
    ),
    switches = tabs.flatMap(tab => tab._children),
    given = Object.fromEntries(switches.map(one => [one._name, one._components[2]])),
    top = node('Tabs', { parts: [rect(400, 400), script('Tabs', given)], children: tabs }),
    tabbed = write({ 'assets/Tabs.prefab': prefab(top) }),
    { view: shownTabs } = await show(t, tabbed.skin('Tabs'));
  has(tabbed.code('Tabs'), '  const group = `Tabs/none ${++copies}`;\n  const group2 = `Tabs/both ${copies}`;\n');
  assert.deepEqual(
    switches.map(one => [one._name, shownTabs[one._name].isOn]),
    Object.entries({ none0: true, none1: false, both0: true, both1: false })
  );
});

test('what is chosen in one interface leaves another of the same kind alone', async t => {
  const answer = (i, _isChecked, _interactable = true) => {
      const mark = node('mark', { parts: shown('leaf') }),
        // The mark of the last one lies deeper.
        inner = i < 2 ? mark : node('frame', { parts: shown('panel'), children: [mark] }),
        toggle = Object.assign(button(0, { _isChecked, _interactable, _checkMark: mark._components[1] }), {
          ...{ __type__: 'cc.Toggle', checkEvents: [] }
        });
      return node(`answer${i}`, { ...at(i * 80 - 80, 0), parts: [...shown('star'), toggle], children: [inner] });
    },
    ask = node('Ask', {
      parts: [rect(300, 60), part('cc.ToggleContainer', { _allowSwitchOff: false, checkEvents: [] })],
      children: [answer(0, true), answer(1, false), answer(2, false, false)]
    }),
    named = (name, up) =>
      nested('Ask', name, {
        propertyOverrides: [change(['Ask'], ['_name'], name), change(['Ask'], ['_lpos'], vec3(0, up))]
      }),
    quiz = node('Quiz', { parts: [rect(400, 400)], children: [named('first', 50), named('second', -50)] }),
    made = write({ 'assets/Ask.prefab': prefab(ask), 'assets/Quiz.prefab': prefab(quiz) });
  assert.deepEqual(made.told, [
    'Its mark does not lie right in it, so code has to show and to hide that as the switch goes on and off: `Ask/answer2`'
  ]);
  has(
    made.skin('Ask').text,
    `/** How many of these were made. What is chosen in one leaves the others alone. */
let copies = 0;
`,
    '  const group = `Ask ${++copies}`;',
    '  return { answer0, answer1, answer2, mark };'
  );
  const { view } = await show(t, made.skin('Quiz')),
    answers = [view.first, view.second].flatMap(one => [one.answer0, one.answer1, one.answer2]);
  answers[1].isOn = true;
  assert.deepEqual(
    answers.map(one => one.isOn),
    [false, true, false, true, false, false]
  );
  // Switched off, one of Cocos still keeps a finger from what is under it, whatever skin it has.
  answers[1].enabled = false;
  assert.deepEqual(
    [1, 2].map(i => [answers[i].enabled, answers[i].touchEnabled]),
    [
      [false, true],
      [false, true]
    ]
  );
});

test('a slider, a progress bar and a field to type in', async t => {
  const handle = node('Handle', { ...at(-60, 0), parts: [...shown('star'), button(1)] }),
    upright = node('Handle', { ...at(5, 25), parts: shown('star') }),
    bar = node('Bar', { ...at(-100, 0), parts: [rect(50, 20, 0, 0.5), sprite('bar', { _type: 1, _sizeMode: 0 })] }),
    back = node('Bar', { ...at(100, 0), parts: [rect(50, 20, 1, 0.5), sprite('bar', { _type: 1, _sizeMode: 0 })] }),
    pie = node('Pie', {
      parts: [
        rect(60, 60),
        sprite('panel', { _type: 3, _fillType: 2, _fillCenter: vec2(0.5, 0.5), _fillStart: 0.25, _fillRange: -0.25 })
      ]
    }),
    sprited = one => one._components.find(part => part.__type__ === 'cc.Sprite'),
    slide = more =>
      part('cc.Slider', { slideEvents: [], _handle: sprited(handle), _direction: 0, _progress: 0.2, ...more }),
    progress = more =>
      part('cc.ProgressBar', {
        ...{ _barSprite: sprited(bar), _mode: 0, _totalLength: 200, _progress: 0.25, _reverse: false },
        ...more
      }),
    volume = node('volume', {
      ...at(0, 150),
      parts: [rect(200, 20), sprite('bar', { _sizeMode: 0 }), slide()],
      children: [handle]
    }),
    height = node('height', {
      ...at(180, 100),
      parts: [rect(20, 100), slide({ _handle: sprited(upright), _direction: 1, _progress: 0.75 })],
      children: [upright]
    }),
    health = node('health', {
      ...at(0, 50),
      parts: [rect(200, 20), sprite('bar', { _sizeMode: 0 }), progress()],
      children: [bar]
    }),
    mana = node('mana', {
      ...at(0, 0),
      parts: [rect(200, 20), progress({ _barSprite: sprited(back), _reverse: true })],
      children: [back]
    }),
    clock = node('clock', {
      ...at(0, -80),
      parts: [rect(60, 60), progress({ _barSprite: sprited(pie), _mode: 2, _totalLength: 1, _reverse: true })],
      children: [pie]
    }),
    /** A field, with the label of what is typed and that of what to type. */
    fieldOf = (name, y, words, more) => {
      const labels = Object.entries({ TEXT_LABEL: '', PLACEHOLDER_LABEL: words }).map(([one, text]) =>
        node(one, {
          ...at(-98, 20),
          _active: text !== '',
          parts: [
            rect(198, 40, 0, 1),
            label(text, {
              ...{ _fontSize: 20, _lineHeight: 25, _horizontalAlign: 0, _overflow: 1 },
              _color: text === '' ? colour(255, 255, 255) : colour(187, 187, 187)
            })
          ]
        })
      );
      return node(name, {
        ...at(0, y),
        parts: [
          rect(200, 40),
          sprite('panel', { _type: 1, _sizeMode: 0 }),
          part('cc.EditBox', {
            ...{ editingDidBegan: [], textChanged: [], editingDidEnded: [], editingReturn: [] },
            ...{ _textLabel: labels[0]._components[1], _placeholderLabel: labels[1]._components[1] },
            ...{ _returnType: 1, _useOriginalSize: true, _tabIndex: 0, _backgroundImage: art('panel'), ...more }
          })
        ],
        children: labels
      });
    },
    field = fieldOf('name', -150, 'Your name', { _string: 'Ann', _inputFlag: 0, _inputMode: 6, _maxLength: 8 }),
    notes = fieldOf('notes', 180, 'Notes', { _string: '', _inputFlag: 3, _inputMode: 0, _maxLength: -1 }),
    partIn = (one, type) => one._components.find(part => part.__type__ === `cc.${type}`),
    files = {
      'assets/Form.prefab': prefab(
        node('Form', {
          parts: [
            rect(400, 400),
            script('Form', {
              ...{ volume: partIn(volume, 'Slider'), health: partIn(health, 'ProgressBar') },
              ...{ mana: partIn(mana, 'ProgressBar'), clock: partIn(clock, 'ProgressBar') },
              ...{ field: partIn(field, 'EditBox') }
            })
          ],
          children: [volume, height, health, mana, clock, field, notes]
        })
      )
    };
  const made = write(files),
    { view, parts } = await standsRight(t, write(files, { trace: true }), 'Form');
  await show(t, made.skin('Form'));
  assert.deepEqual(made.told, [
    'The thumb of a slider looks the same under a finger: `Form/volume/Handle`',
    'What is typed here is not made capital by itself: `Form/notes`'
  ]);
  has(
    made.code('Form'),
    // The middle of the thumb goes from end to end, so the track is longer by half a thumb on both sides.
    `  const volume = ui.slider({
    in: root, centerX: 0, centerY: -150, width: 200, height: 20, max: 1, value: 0.2, seconds: 0,
    skin: (ui, root) => {
      picture(ui, { in: root, width: '100%', height: '100%', picture: 'bar' });
      const track = ui.box({ in: root, left: -20, right: -20, height: '100%' });
      const handle = picture(ui, { in: root, picture: 'star', centerY: 0 });
      return { track, thumb: handle };
    }
  });
`,
    'width: 20, height: 100, vertical: true, max: 1, value: 0.75, seconds: 0,',
    // This one stands a little beside its track.
    "const handle = picture(ui, { in: root, picture: 'star', centerX: 5 });",
    `  const field = ui.field({
    in: name, left: 2, right: 0, top: 0, bottom: 0, size: 20, verticalAlign: 'middle', text: 'Ann',
    prompt: 'Your name', promptColor: 0xbbbbbb, maxLength: 8, password: true, enterKeyHint: 'done'
  });
`,
    "size: 20, prompt: 'Notes', promptColor: 0xbbbbbb, lines: true,",
    `  return {
    volume,
    health: (share: number) => void (bar.set({ width: 200 * Math.max(0, Math.min(1, share)) })),
    mana: (share: number) => void (bar2.set({ width: 200 * Math.max(0, Math.min(1, share)) })),
    clock: (share: number) => void (pie.fillRange = -Math.max(0, Math.min(1, share))),
    field, height, notesField
  };
`
  );
  view.health(0.5);
  view.mana(2);
  view.clock(0.75);
  await flush();
  const edges = way => cornersIn(view, parts[`Form/${way}`]).map(([x]) => x);
  assert.deepEqual(edges('health/Bar'), [100, 200, 100, 200]);
  assert.deepEqual(edges('mana/Bar'), [100, 300, 100, 300]);
  assert.equal(parts['Form/clock/Pie'].fillRange, -0.75);
});

test('a progress bar begins as long as its progress says, however long it was saved', async t => {
  const barOf = (name, down, [width, height, ...point], [across, up], look, more) => {
      const fill = node('fill', { ...at(across, up), parts: [rect(width, height, ...point), sprite('bar', look)] });
      return node(name, {
        ...at(0, -down),
        parts: [
          rect(200, 20),
          part('cc.ProgressBar', {
            ...{ _barSprite: fill._components[1], _mode: 0, _totalLength: 200, _progress: 0.25, _reverse: false },
            ...more
          })
        ],
        children: [fill]
      });
    },
    filled = { _type: 3, _sizeMode: 0, _fillType: 0, _fillStart: 0, _fillRange: 1 },
    whole = { _progress: 1, _reverse: true },
    bars = [
      // The editor saves one with nothing done like this.
      barOf('empty', 0, [0, 20, 0, 0.5], [-100, 0], { _sizeMode: 0 }, { _progress: 0 }),
      barOf('full', 40, [200, 20], [0, 0], { _sizeMode: 1 }),
      barOf('back', 80, [100, 20, 1, 0.5], [100, 0], { _sizeMode: 0 }, { _reverse: true }),
      barOf('high', 120, [20, 200, 0.5, 0], [0, -100], { _sizeMode: 0 }, { _mode: 1 }),
      barOf('whole', 160, [200, 20], [0, 0], { _sizeMode: 0 }, whole),
      barOf('share', 200, [200, 20], [0, 0], filled, { _mode: 2, _totalLength: 1, _reverse: true }),
      // Cocos leaves this one alone: its picture is one that is filled by a share.
      barOf('odd', 240, [200, 20], [0, 0], filled)
    ],
    given = {
      ...Object.fromEntries(bars.map(one => [one._name, one._components[1]])),
      picture: bars[1]._children[0]._components[1]
    },
    files = {
      'assets/Bars.prefab': prefab(node('Bars', { parts: [rect(400, 400), script('Bars', given)], children: bars }))
    },
    { view, parts } = await show(t, write(files, { trace: true }).skin('Bars')),
    fills = bars.map(({ _name }) => parts[`Bars/${_name}/fill`]),
    look = () =>
      fills.map(fill => {
        const [first, , , last] = cornersIn(view, fill);
        return [...first, ...last, fill.picture, fill.fillRange];
      });
  assert.deepEqual(look(), [
    [100, 190, 100, 210, 'bar', undefined],
    [100, 230, 150, 250, 'bar', undefined],
    [250, 270, 300, 290, 'bar', undefined],
    [190, 370, 210, 420, 'bar', undefined],
    [100, 350, 300, 370, 'bar', undefined],
    [100, 390, 300, 410, 'bar', -0.25],
    [100, 430, 300, 450, 'bar', 1]
  ]);
  for (const { _name } of bars.slice(0, 6)) view[_name](0.5);
  await flush();
  assert.deepEqual(look().slice(0, 6), [
    [100, 190, 200, 210, 'bar', undefined],
    [100, 230, 200, 250, 'bar', undefined],
    [200, 270, 300, 290, 'bar', undefined],
    [190, 320, 210, 420, 'bar', undefined],
    [200, 350, 300, 370, 'bar', undefined],
    [100, 390, 300, 410, 'bar', -0.5]
  ]);
});

test('what scrolls holds what is in it, and what turns pages does as well', async t => {
  const item = (name, y) => node(name, { ...at(0, y), parts: shown('panel') }),
    content = node('content', {
      ...at(0, 100),
      parts: [rect(200, 384, 0.5, 1), layout(2, { _resizeMode: 1, _spacingY: 21 })],
      children: [item('one', -30), item('two', -111), item('three', -192), item('four', -273), item('five', -354)]
    }),
    scroller = part('cc.ScrollView', {
      ...{ bounceDuration: 0.5, brake: 0.75, elastic: true, inertia: true, horizontal: false, vertical: true },
      ...{ cancelInnerEvents: true, scrollEvents: [], _content: content, _horizontalScrollBar: null }
    }),
    handle = node('bar', { ...at(0, 40), parts: [rect(6, 80), sprite('bar', { _sizeMode: 0 })] }),
    list = node('list', {
      ...at(-100, 0),
      parts: [rect(200, 200), sprite('panel', { _type: 1, _sizeMode: 0 }), scroller],
      children: [
        node('scrollBar', {
          ...at(95, 0),
          parts: [
            rect(6, 200),
            part('cc.ScrollBar', {
              ...{ _scrollView: scroller, _handle: handle._components[1], _direction: 1, _enableAutoHide: true },
              _autoHideTime: 0.5
            })
          ],
          children: [handle]
        }),
        node('view', {
          parts: [
            rect(200, 200),
            part('cc.Mask', { _type: 0, _inverted: false, _segments: 64, _alphaThreshold: 0.1 }),
            part('cc.Graphics')
          ],
          children: [content]
        })
      ]
    }),
    pages = node('pages', { ...at(100, 0), parts: [rect(200, 200)] }),
    sheets = node('content', {
      ...at(-100, 0),
      parts: [rect(400, 200, 0, 0.5), layout(1, { _resizeMode: 1 })],
      children: [
        node('first', { ...at(100, 0), parts: [rect(200, 200)], children: [node('in', { parts: shown('star') })] }),
        node('second', { ...at(300, 0), parts: [rect(200, 200)] })
      ]
    });
  Object.assign(pages, {
    _children: [
      node('view', { parts: [rect(200, 200), part('cc.Mask', { _type: 0, _inverted: false })], children: [sheets] })
    ]
  });
  pages._components.push(
    Object.assign(
      part('cc.PageView', {
        ...{ bounceDuration: 1, brake: 0.3, elastic: false, inertia: true, horizontal: true, vertical: true },
        ...{ cancelInnerEvents: false, scrollEvents: [], _content: sheets },
        ...{ autoPageTurningThreshold: 100, pageTurningSpeed: 0.2, pageEvents: [], _sizeMode: 0, _direction: 0 },
        ...{ _scrollThreshold: 0.5, _pageTurningEventTiming: 0.1, _indicator: null }
      }),
      { node: pages }
    )
  );
  const files = {
    'assets/Shelf.prefab': prefab(
      node('Shelf', {
        parts: [rect(400, 200), script('Shelf', { list: scroller, content, pages: pages._components.at(-1) })],
        children: [list, pages]
      })
    )
  };
  const made = write(files);
  assert.deepEqual(made.told, []);
  await show(t, made.skin('Shelf'));
  const { view, parts } = await standsRight(t, write(files, { trace: true }), 'Shelf'),
    { frame } = await load('src/app/frame.ts');
  frame.step(1 / 60);
  view.list.scrollTo({ y: 92 });
  view.pages.turnTo(1, 0);
  await flush();
  assert.deepEqual([view.list.scrollY, view.list.maxY, view.pages.scrollX, view.pages.page], [92, 184, 200, 1]);
  // The handle is in the middle of its strip, and as much of that as can be seen of the list.
  const [[, top], , , [, bottom]] = cornersIn(view, parts['Shelf/list/scrollBar/bar']);
  assertNear([top, bottom], [100 - 200 / 3.84, 100 + 200 / 3.84], 'the ends of the handle');
  has(
    made.code('Shelf'),
    `  const view = scroll(ui, frame, {
    in: list, width: '100%', height: '100%', horizontal: false, brake: 0.75, bounceSeconds: 0.5
  });
  const content = ui.box({ in: view.content, centerX: 0, width: 200, layout: 'column', align: 'center', gap: 21 });
  for (let i = 0; i < 5; i++) picture(ui, { in: content, picture: 'panel' });
`,
    `  const view2 = pages(ui, frame, {
    in: pages2, width: '100%', height: '100%', brake: 0.3, seconds: 0.2, bounce: false, takes: false
  });
  const content2 = ui.box({ in: view2.content, centerY: 0, height: 200, layout: 'row', align: 'center' });
`,
    `  scrollBar(view, bar, { vertical: true, hideSeconds: 0.5 });
  return { list: view, content, pages: view2, second };
`
  );
});

test('pages that keep their own sizes stop in the middle one by one', async t => {
  for (const [side, layoutOf, padding, scroll] of [
    [0, layout(1, { _resizeMode: 1, _spacingX: 20 }), '[0, 50, 0, 50]', 'scrollX'],
    [1, layout(2, { _resizeMode: 1, _spacingY: 20 }), '[50, 0, 50, 0]', 'scrollY']
  ]) {
    const along = (far, near = 0) => (side ? [near, -far] : [far, near]),
      sheets = node('content', {
        ...at(...along(-150)),
        parts: [side ? rect(200, 860, 0.5, 1) : rect(860, 200, 0, 0.5), layoutOf],
        children: [0, 1, 2, 3].map(i => node(`sheet${i}`, { ...at(...along(100 + i * 220)), parts: [rect(200, 200)] }))
      }),
      album = node('Album', { parts: [side ? rect(200, 300) : rect(300, 200)], children: [sheets] });
    album._components.push(
      Object.assign(
        part('cc.PageView', {
          ...{ bounceDuration: 1, brake: 0.5, elastic: true, inertia: true, horizontal: !side, vertical: !!side },
          ...{ cancelInnerEvents: true, scrollEvents: [], _content: sheets, _sizeMode: 1, _direction: side },
          ...{ autoPageTurningThreshold: 100, pageTurningSpeed: 0.3, _scrollThreshold: 0.5, _indicator: null }
        }),
        { node: album }
      )
    );
    const made = write({ 'assets/Album.prefab': prefab(album) });
    has(made.code('Album'), 'free: true', `gap: 20, padding: ${padding}`);
    const { view } = await show(t, made.skin('Album')),
      { frame } = await load('src/app/frame.ts');
    for (const page of [1, 2, 3, 4]) {
      view.album.turnTo(page, 0);
      await flush();
      frame.step(1 / 60);
      // There is no fifth one.
      assert.deepEqual([view.album.page, view.album[scroll]], [Math.min(3, page), 220 * Math.min(3, page)]);
    }
  }
});

test('masks, particles and what has to be made anew', async t => {
  const cut = (name, x, more, parts = []) =>
      node(name, {
        ...at(x, 0),
        parts: [
          rect(60, 60),
          part('cc.Mask', { _type: 0, _inverted: false, _segments: 64, _alphaThreshold: 0.1, ...more }),
          ...parts
        ],
        children: [node('in', { parts: shown('star') })]
      }),
    glow = part('cc.ParticleSystem2D', {
      ...{ _custom: true, _spriteFrame: art('star'), _file: null, _srcBlendFactor: 2, _dstBlendFactor: 1 },
      ...{ duration: -1, emissionRate: 10, life: 2, lifeVar: 0 },
      ...{ _totalParticles: 150, _startColor: colour(255, 200, 0), _startColorVar: colour(0, 0, 0, 0) },
      ...{ posVar: vec2(30, 0), playOnLoad: true }
    }),
    files = {
      'assets/Yard.prefab': prefab(
        node('Yard', {
          parts: [rect(600, 600)],
          children: [
            cut('square', -200),
            cut('round', -100, { _type: 1, _segments: 32 }),
            cut('shaped', 0, { _type: 3, _alphaThreshold: 0.3, _inverted: true }, [sprite('star')]),
            cut('hole', 0, { _inverted: true }),
            cut('drawn', 100, { _type: 2 }, [part('cc.Graphics', { _lineWidth: 3 })]),
            node('path', {
              parts: [
                rect(60, 60),
                part('cc.Graphics', {
                  ...{ _lineWidth: 14, _strokeColor: colour(255, 120, 0, 51), _fillColor: colour(10, 200, 30) },
                  ...{ _lineJoin: 1, _lineCap: 1, _miterLimit: 10 }
                })
              ]
            }),
            node('usual', {
              parts: [
                rect(60, 60),
                part('cc.Graphics', {
                  ...{ _lineWidth: 1, _strokeColor: colour(0, 0, 0), _fillColor: WHITE },
                  ...{ _lineJoin: 2, _lineCap: 0, _miterLimit: 10 }
                })
              ]
            }),
            node('glow', { ...at(200, 0), parts: [rect(0, 0), glow] }),
            node('hero', {
              ...at(0, 200),
              parts: [
                rect(100, 200, 0.5, 0),
                part('sp.Skeleton', {
                  ...{ _skeletonData: ref('hero', 'sp.SkeletonData'), defaultSkin: 'red', defaultAnimation: 'walk' },
                  ...{ loop: true, _timeScale: 1 }
                })
              ]
            }),
            node('map', {
              ...at(0, -100),
              parts: [rect(300, 200), part('cc.TiledMap', { _tmxFile: ref('level', 'cc.TiledMapAsset') })]
            }),
            node('odd', { ...at(0, -200), parts: [rect(10, 10), part('cc.Billboard')] })
          ]
        })
      )
    },
    made = write(files);
  await show(t, made.skin('Yard'));
  await standsRight(t, write(files, { trace: true }), 'Yard');
  assert.deepEqual(made.told, [
    'The shape that cuts out what it holds has to be made anew: `Yard/drawn`',
    'The editor has set what scripts draw with there: `stroke(14, 0xff7800, 51 / 255)`, `fill(0x0ac81e)`, lines with round ends, round corners: `Yard/path`',
    'A Spine animation has to be made anew, and an empty box holds its place: `Yard/hero`',
    'A tiled map has to be made anew, and an empty box holds its place: `Yard/map`',
    'Nothing here does what a `cc.Billboard` does: `Yard/odd`'
  ]);
  has(
    made.skin('Yard').text,
    // What is filled in for those stands beside the function, for whoever makes them.
    `/** What the editor has for sp.Skeleton. */
export const SKELETON = {
  skeletonData: 'hero', defaultSkin: 'red', defaultAnimation: 'walk', loop: true, timeScale: 1
} as const;
`,
    '  const square = ui.box({ in: root, centerX: -200, centerY: 0, width: 60, height: 60, clip: true });',
    '  mask(round, { round: 32 });',
    // What the editor saves as the threshold has no effect in Cocos.
    "  mask(shaped, { picture: 'star', inverted: true });",
    '  mask(hole, { inverted: true });',
    `  particles(ui, frame, {
    in: root, centerX: 200, centerY: 0, picture: 'star', blend: 'add', life: 2, startColor: '#ffc800', posVar: [30, 0]
  });
  // A Spine animation stood here, and has to be made anew.
  const hero = ui.box({ in: root, centerX: 0, centerY: -300, width: 100, height: 200 });
`,
    '  return { path, usual, hero, map, odd };'
  );
});

// Break caught: a prefab that is itself a hole in what it holds has nothing else to say, and the hole was lost with its box.
test('the outermost node of a prefab cuts what it holds itself', async t => {
  const holed = inverted =>
    prefab(
      node('Hole', {
        parts: [
          rect(60, 60),
          part('cc.Mask', { _type: 0, _inverted: inverted, _segments: 64, _alphaThreshold: 0.1 }),
          part('cc.Graphics')
        ],
        children: [node('in', { parts: shown('star') })]
      })
    );
  for (const sought of [undefined, ['Hole']])
    for (const [inverted, clip, cuts] of [
      [true, '', '  mask(inside, { inverted: true });\n'],
      [false, ', clip: true', '']
    ]) {
      const made = write({ 'assets/Hole.prefab': holed(inverted) }, { sought });
      assert.deepEqual(made.told, []);
      await show(t, made.skin('Hole'));
      has(
        made.skin('Hole').text,
        `  const inside = ui.box({ in: root, width: '100%', height: '100%'${clip} });
  picture(ui, { in: inside, centerX: 0, centerY: 0, picture: 'star' });
${cuts}`
      );
    }
});

// Break caught: a system whose numbers are in a file went by those that the editor had left beside it, without a picture.
test('a particle system whose numbers are in a file has them from there', async t => {
  const system = (name, more) =>
      node(name, {
        parts: [
          rect(0, 0),
          part('cc.ParticleSystem2D', {
            ...{ _custom: false, _spriteFrame: art('star'), _file: ref(name), _srcBlendFactor: 2, _dstBlendFactor: 1 },
            ...{ life: 9, emissionRate: 3, playOnLoad: true, ...more }
          })
        ]
      }),
    plist = values =>
      `<plist><dict>${Object.entries(values)
        .map(([key, value]) => `<key>${key}</key><real>${value}</real>`)
        .join('')}</dict></plist>`,
    texts = {
      fire: plist({ particleLifespan: 2, maxParticles: 40 }),
      'rain-2': plist({ particleLifespan: 0.5, maxParticles: 7 })
    },
    files = {
      'assets/Yard.prefab': prefab(
        node('Yard', {
          parts: [rect(600, 600), script('Yard', { rain: ref('rain-2') })],
          children: [
            system('fire'),
            system('rain-2', { playOnLoad: false }),
            // Where `custom` is ticked the file counts for nothing.
            system('own', { _custom: true }),
            system('atom.plist')
          ]
        })
      )
    },
    named = { fire: { text: 'fire', picture: 'leaf' }, 'rain-2': { text: 'rain-2' }, own: { text: 'fire' } },
    data = `export const TEXTS: Readonly<Record<string, string>> = ${JSON.stringify(texts)};\n`;
  put('src/data/texts.ts', data);
  written.set('src/data/texts.ts', data);
  const made = write(files, { particles: named });
  has(
    made.skin('Yard').text,
    "import { TEXTS } from '../data/texts.ts';",
    "import { fromPlist, particles } from '../kit/particles.ts';",
    `  particles(ui, frame, { in: root, centerX: 0, centerY: 0, ...fromPlist(TEXTS.fire!), picture: 'leaf' });
  particles(ui, frame, { in: root, centerX: 0, centerY: 0, ...fromPlist(TEXTS['rain-2']!), playOnLoad: false });
  particles(ui, frame, { in: root, centerX: 0, centerY: 0, picture: 'star', blend: 'add', emissionRate: 3, life: 9 });
`
  );
  assert.deepEqual(made.told, [
    'The particles that assets/atom.plist describes have to be made anew: `Yard/atom.plist`'
  ]);
  const { parts } = await show(t, write(files, { particles: named, trace: true }).skin('Yard'));
  assert.deepEqual(
    ['fire', 'rain-2', 'own'].map(name => {
      const { life, totalParticles } = parts[`Yard/${name}`];
      return [life, totalParticles];
    }),
    [
      [2, 40],
      [0.5, 7],
      [9, 150]
    ]
  );
});

test('words look as they did: their rims, shadows, lines and marks', () => {
  const words = (name, y, text, more, [width, height] = [100, 50.4], others = []) =>
      node(name, { ...at(0, y), parts: [rect(width, height), label(text, more), ...others] }),
    rich = (name, y, text, more, [width, height]) =>
      node(name, {
        ...at(0, y),
        parts: [
          rect(width, height),
          part('cc.RichText', {
            ...{
              ...{ _lineHeight: 40, _string: text, _horizontalAlign: 0, _verticalAlign: 0, _fontSize: 40 },
              ...{ _fontColor: WHITE, _maxWidth: 0, _fontFamily: 'Arial', _font: null, _isSystemFontUsed: true },
              ...{ _userDefinedFont: null, _cacheMode: 0, _imageAtlas: null, _handleTouchEvent: true },
              ...more
            }
          })
        ]
      }),
    files = {
      'assets/Text.prefab': prefab(
        node('Text', {
          parts: [rect(600, 1000)],
          children: [
            words('plain', 400, "It's «50%» \\ off"),
            words('rim', 340, 'Rim', {
              _enableOutline: true,
              _outlineColor: colour(10, 20, 30, 128),
              _outlineWidth: 3
            }),
            words('old', 280, 'Old', { _isBold: true, _color: colour(255, 0, 0, 51) }, undefined, [
              part('cc.LabelOutline', { _color: colour(0, 0, 0), _width: 2 }),
              part('cc.LabelShadow', { _color: colour(0, 0, 0, 100), _offset: vec2(3, -4), _blur: 1 })
            ]),
            words(
              ...['two', 200, 'One\nand more'],
              { _horizontalAlign: 0, _verticalAlign: 2, _lineHeight: 0, _fontSize: 30 },
              [120, 67.8]
            ),
            words(
              'held',
              100,
              'Too much for it',
              { _overflow: 1, _enableWrapText: false, _verticalAlign: 0 },
              [100, 40]
            ),
            words('small', 50, 'Shrinks', { _overflow: 2 }, [100, 40]),
            words('long', 0, 'Goes on in the next line', { _overflow: 3, _horizontalAlign: 2 }, [200, 90.4]),
            words('letters', -100, 'abc', { _cacheMode: 2 }, [60, 40]),
            words('high', -150, 'def', { _cacheMode: 2, _verticalAlign: 0 }, [60, 40]),
            words('low', -150, 'ghi', { _cacheMode: 2, _verticalAlign: 2 }, [60, 40]),
            words('kept', -200, 'Own', { _font: ref('round', 'cc.TTFFont'), _isSystemFontUsed: false }),
            words('lost', -210, 'Lost', { _font: ref('serif', 'cc.TTFFont'), _isSystemFontUsed: false }),
            words('unsaid', -220, 'Any', { _fontFamily: '' }),
            rich('marks', -250, '<b>Bold</b> and <color=#ff0000>red', {}, [300, 50.4]),
            rich(
              'wide',
              -350,
              'It has<br/>two lines',
              { _maxWidth: 200, _horizontalAlign: 1, _fontSize: 30, _lineHeight: 36 },
              [200, 81.36]
            ),
            rich(
              'rules',
              -300,
              '<on click="onRule" param="7">Rules</on> <on click=\'onRule\'>of</on> <img src="gem"/>',
              {
                ...{ _font: ref('round', 'cc.TTFFont'), _userDefinedFont: ref('round', 'cc.TTFFont') },
                ...{ _isSystemFontUsed: false, _imageAtlas: ref('icons', 'cc.SpriteAtlas') }
              },
              [300, 50.4]
            ),
            words('none', -400, ''),
            words('lit', -440, 'Lit', { _srcBlendFactor: 1 }),
            words('glow', -470, 'Glow', { _dstBlendFactor: 1 })
          ]
        })
      )
    },
    made = write(files);
  assert.deepEqual(made.told, [
    'A tap on its words calls `onRule` in the scripts beside it. Here `onLink` hears of that: `Text/rules`',
    'The pictures that its words name have other names here: `gem` → `ui-gem`: `Text/rules`',
    'Nothing here mixes words by the factors 2 1: `Text/glow`'
  ]);
  has(
    made.code('Text'),
    "  label(ui, { in: root, centerX: 0, centerY: -400, text: 'It\\'s «50%» \\\\ off' });",
    "text: 'Lit', lit: true });",
    "text: 'Glow' });",
    "text: 'Rim', stroke: 3, strokeColor: 0x0a141e, strokeAlpha: 128 / 255",
    `text: 'Old', color: 0xff0000, bold: true, stroke: 2,
    shadow: { color: 0x000000, alpha: 100 / 255, x: 3, y: 4, blur: 1 }, alpha: 51 / 255`,
    "text: 'One\\nand more', size: 30, lineHeight: 0, align: 'left',\n    verticalAlign: 'bottom'\n  });",
    `width: 100, height: 40, text: 'Too much for it', verticalAlign: 'top',
    overflow: 'clamp', wrap: false`,
    "width: 100, height: 40, text: 'Shrinks', overflow: 'shrink' });",
    "width: 200, text: 'Goes on in the next line', align: 'right', overflow: 'grow'",
    // The node is lower where the engine keeps letters by themselves: they stand in its middle, begin with it, or end below it.
    "  label(ui, { in: root, centerX: 0, centerY: 100, text: 'abc' });",
    "  label(ui, { in: root, centerX: 0, centerY: 155.2, text: 'def', verticalAlign: 'top' });",
    "  label(ui, { in: root, centerX: 0, centerY: 149.8, text: 'ghi', verticalAlign: 'bottom' });",
    // A font that is a file is loaded under the name of its slot.
    "text: 'Own', fontFamily: 'round-font' });",
    "text: 'Lost' });",
    "text: 'Any' });",
    "  rich(ui, { in: root, centerX: 0, centerY: 250, text: '<b>Bold</b> and <color=#ff0000>red' });",
    `width: 200, text: 'It has<br/>two lines', size: 30, lineHeight: 36,
    align: 'center'`,
    `<img src="gem"/>',
    fontFamily: 'round-font'`
  );
});

test('what lets something through by its colour still does while the node fades', async t => {
  const fading = (name, ...looks) =>
      node(name, {
        parts: [rect(60, 60), ...looks, faint(255)],
        children: [node(`on-${name}`, { parts: shown('star') })]
      }),
    dark = { _color: colour(0, 0, 0, 102) },
    winOf = partsOf => {
      const children = [
        fading('cover', sprite('panel', dark)),
        fading('words', label('Wait', dark)),
        fading('key', sprite('panel', dark), button()),
        // Nothing stands on this one, and its picture is its skin.
        node('knob', { parts: [rect(60, 60), sprite('panel', dark), faint(255), button()] }),
        node('large', { parts: [rect(90, 90), sprite('panel', { ...dark, _sizeMode: 0 }), faint(255)] }),
        // As wide as it was made, and as high as its lines.
        node('high', {
          parts: [rect(100, 113), label('12345678', { ...dark, _overflow: 3, _lineHeight: 50 }), faint(255)]
        })
      ];
      return prefab(node('Win', { parts: [rect(400, 400), ...partsOf(children)], children }));
    },
    byScript = winOf(all => [script('Win', Object.fromEntries(all.map(one => [one._name, one])))]),
    byClip = winOf(() => [plays(['fade'])]),
    /** How much is seen of something, with all that it lies in. */
    seen = one => (one ? one.alpha * seen(one.parent) : 1),
    names = ['cover', 'words', 'key', 'knob', 'large', 'high'],
    see = parts =>
      names.flatMap(name => {
        const [sprite, words, holder, child] = ['|cc.Sprite', '|cc.Label', '', `/on-${name}`].map(
            way => parts[`Win/${name}${way}`]
          ),
          shows = sprite ?? words ?? holder.getChildAt(0);
        return [shows, child ?? shows].map(one => +seen(one).toFixed(3));
      }),
    { frame } = await load('src/app/frame.ts'),
    fade = {
      alpha: [
        [0, 1],
        [60, 0]
      ]
    },
    clips = { fade: Object.fromEntries(names.map(name => [name, fade])) },
    skinOf = (text, options) => write({ 'assets/Win.prefab': text }, options);
  for (const [text, change] of [
    [byScript, view => names.forEach(name => (view[name].alpha = 0.5))],
    [byClip, view => [view.fade(), ...[1 / 60, 1 / 2].map(seconds => frame.step(seconds))]]
  ]) {
    const { view, parts } = await show(t, skinOf(text, { clips, trace: true }).skin('Win'));
    // In Cocos the colour of a node goes on to what the node holds, as its opacity does.
    assert.deepEqual(see(parts), Array(12).fill(0.4));
    for (const [way, across, up] of [
      ['cover|cc.Sprite', 30, 30],
      ['large|cc.Sprite', 45, 45],
      ['high|cc.Label', 50, 56.5]
    ])
      assertNear(cornersIn(view, parts[`Win/${way}`]).slice(0, 1), [[200 - across, 200 - up]], way);
    change(view);
    assert.deepEqual(see(parts), Array(12).fill(0.2));
  }
  has(
    skinOf(byScript).code('Win'),
    '  return { cover, words, key, knob, large, high, coverSprite, wordsLabel, largeSprite, highLabel };'
  );
  // What comes and goes by its colour is one part, and so is what nobody changes.
  for (const made of [skinOf(byClip, { clips, shaded: names }), skinOf(winOf(() => []))]) {
    has(made.code('Win'), "picture: 'panel', tint: 0x000000, alpha: 102 / 255 });");
    assert.ok(!made.code('Win').includes('ui.box('), made.code('Win'));
  }
  // Code that has the words alone gets what fades as well.
  const words = fading('words', label('Wait', dark)),
    tip = node('Tip', { parts: [rect(400, 400), script('Tip', { words: words._components[1] })], children: [words] });
  has(write({ 'assets/Tip.prefab': prefab(tip) }).code('Tip'), '  return { words, wordsBox };');
  // What it holds can not go into another box where that places it, or where the letters hold nothing: these stay one part.
  const row = node('row', {
      parts: [rect(90, 40), sprite('panel', { ...dark, _sizeMode: 0 }), faint(255), layout(1, { _spacingX: 10 })],
      children: [-25, 25].map((x, i) => node(`dot${i}`, { ...at(x, 0), parts: shown('star') }))
    }),
    count = node('count', {
      ...at(0, 100),
      parts: [
        rect(90, 30),
        label('x12', { ...dark, _font: ref('digits', 'cc.BitmapFont'), _isSystemFontUsed: false }),
        faint(255)
      ],
      children: [node('mark', { ...at(60, 0), parts: shown('star') })]
    }),
    bag = node('Bag', { parts: [rect(400, 400), script('Bag', { row, count })], children: [row, count] });
  has(
    write({ 'assets/Bag.prefab': prefab(bag) }).code('Bag'),
    `alpha: 102 / 255
  });
  row.arrange({ layout: 'row', align: 'center', gap: 10 });
`,
    '  const count = ui.box({ in: root, centerX: 0, centerY: -100, width: 90, height: 30, alpha: 102 / 255 });',
    '  return { row, count };'
  );
});

test('letters of a bitmap font stand where the engine has them, however large they are and however they are held', async t => {
  const digits = (name, place, more, held = [90, 30], ...parts) =>
      node(name, {
        ...place,
        parts: [
          rect(...held),
          label('x12', {
            ...{ _font: ref('digits', 'cc.BitmapFont'), _isSystemFontUsed: false, _fontSize: 16, _lineHeight: 30 },
            ...more
          }),
          ...parts
        ]
      }),
    twice = { _lscale: vec3(2, 2, 1) },
    lines = digits('lines', at(0, -100), { _string: '1\n234', _horizontalAlign: 0 }, [90, 60]),
    score = node('Score', {
      parts: [rect(600, 400), plays(['hit']), script('Score', { lines: lines._components[1] })],
      children: [
        digits('middle', at(0, 0), { _spacingX: 3 }),
        digits('corner', at(-200, 50, twice), { _verticalAlign: 2 }, [90, 30, 0, 1]),
        digits('gain', at(200, 100, twice), { _verticalAlign: 0 }, [90, 30, 1, 1]),
        lines,
        digits('roll', at(200, 0), {}, [90, 30], script('Roll', {})),
        digits('sum', at(200, -100))
      ]
    }),
    // A script of another file has the last one.
    bill = script('Bill', { sum: null }),
    one = nested('Score', 'one', {}),
    total = node('Total', { parts: [rect(600, 400), bill], children: [one] }),
    files = { 'assets/Score.prefab': prefab(score) };
  total._prefab.targetOverrides = [
    {
      ...{ __type__: 'cc.TargetOverrideInfo', source: bill, sourceInfo: null, propertyPath: ['sum'], target: one },
      targetInfo: target(['sum'])
    }
  ];
  files['assets/Total.prefab'] = prefab(total);
  const clips = {
      hit: {
        gain: {
          scaleX: [
            [0, 2],
            [60, 1]
          ]
        }
      }
    },
    made = write(files, { clips });
  assert.deepEqual(made.told, []);
  assert.deepEqual(made.skin('Score').fonts, ['digits']);
  // These letters are drawn at half their size. In the middle, Cocos has the letters and not the line of the font: the
  // numbers are those of its engine 3.8.8.
  has(
    made.code('Score'),
    "ui.digits({ in: root, centerX: 0, centerY: 2, scale: 0.5, font: 'digits', text: 'x12', letterSpacing: 6 });",
    "ui.digits({ in: root, x: 100, centerY: -2, font: 'digits', text: 'x12' });",
    // What moves is scaled by a box around the letters, and these keep the scale that is their size.
    `  const gain = ui.box({ in: root, anchor: [90, 0], x: 500, y: 100, height: 30, scale: 2 });
  ui.digits({ in: gain, centerX: 0, centerY: -5, scale: 0.5, font: 'digits', text: 'x12' });
`,
    // So are those that a script has, unless it has only the words of them.
    `  const roll = ui.box({ in: root, centerX: 200, centerY: 0, height: 30 });
  const rollLabel = ui.digits({ in: roll,`,
    `  const sum = ui.box({ in: root, centerX: 200, centerY: 100, height: 30 });
  const sumLabel = ui.digits({ in: sum,`,
    "const lines = ui.digits({\n    in: root, centerX: 0, centerY: 102, scale: 0.5, font: 'digits', text: '1\\n234', lineSpacing: 20\n  });"
  );
  const { view, parts } = await show(t, write(files, { clips, trace: true }).skin('Score')),
    { frame } = await load('src/app/frame.ts'),
    letters = parts['Score/gain|cc.Label'],
    scales = [];
  view.hit();
  for (const seconds of [1 / 60, 1]) {
    frame.step(seconds);
    scales.push(letters.scaleX * letters.parent.scaleX);
  }
  assert.deepEqual(scales, [1, 0.5]);
});

test('pictures: with their clear edges or without, in nine parts, in tiles, in part, and in other colours', async t => {
  const one = (name, x, y, look, place = {}) => node(name, { ...at(x, y), parts: [rect(60, 60), look], ...place }),
    kept = node('kept', { ...at(0, 200), parts: [rect(0, 0), sprite()] }),
    files = {
      'assets/Art.prefab': prefab(
        node('Art', {
          parts: [rect(600, 600), script('Art', { kept })],
          children: [
            node('cut', { ...at(-200, 200), parts: shown('leaf') }),
            node('whole', {
              ...at(-100, 200),
              parts: [rect(40, 40), sprite('leaf', { _isTrimmedMode: false, _sizeMode: 2 })]
            }),
            kept,
            one('nine', -200, 100, sprite('panel', { _type: 1, _sizeMode: 0 }), { _lscale: vec3(2, 2, 1) }),
            node('large', { ...at(-100, 100), parts: [rect(90, 90), sprite('panel', { _type: 1, _sizeMode: 0 })] }),
            node('plain', { ...at(0, 100), parts: [rect(90, 90), sprite('panel', { _sizeMode: 0 })] }),
            node('tiles', { ...at(100, 100), parts: [rect(120, 90), sprite('star', { _type: 2, _sizeMode: 0 })] }),
            one('part', -200, 0, sprite('panel', { _type: 3, _fillType: 1, _fillStart: 0, _fillRange: 0.4 })),
            one('none', -100, 0, sprite('panel', { _type: 3, _fillType: 0 })),
            one('gray', 0, 0, sprite('panel', { _useGrayscale: true, _color: colour(0, 128, 255, 102) }), {}),
            one('light', 100, 0, sprite('panel', { _dstBlendFactor: 1 })),
            one('dark', 200, 0, sprite('panel', { _srcBlendFactor: 7, _dstBlendFactor: 0 })),
            one('odd', -200, -100, sprite('panel', { _srcBlendFactor: 9, _dstBlendFactor: 9 })),
            one('own', -100, -100, sprite('panel', { _customMaterial: ref('wave', 'cc.Material') })),
            one('lost', 0, -100, sprite()),
            one('off', 100, -100, Object.assign(sprite('panel'), { _enabled: false })),
            one('under', 200, -100, Object.assign(sprite('panel'), { _enabled: false }), {
              _children: [node('on', { parts: shown('star') })]
            }),
            one('faint', -200, -200, sprite('panel'), {
              _components: [rect(60, 60), sprite('panel', { _color: colour(255, 255, 255, 51) }), faint(127.5)]
            }),
            one('clear', -100, -200, sprite('panel'), { _components: [rect(60, 60), sprite('panel'), faint(0)] })
          ]
        })
      )
    },
    made = write(files);
  await standsRight(t, write(files, { trace: true }), 'Art');
  assert.deepEqual(made.told, [
    'Nothing here mixes colours by the factors 9 9: `Art/odd`',
    'The material `wave` has to be made anew: `Art/own`'
  ]);
  assert.deepEqual(made.skin('Art').pictures, ['leaf', 'leaf-whole', 'panel', 'star']);
  assert.equal(
    made.code('Art'),
    `export function artSkin(ui: SkinUi, root: SkinBox) {
  root.natural({ width: 600, height: 600 });
  picture(ui, { in: root, centerX: -200, centerY: -200, picture: 'leaf' });
  picture(ui, { in: root, centerX: -100, centerY: -200, picture: 'leaf-whole' });
  const kept = picture(ui, { in: root, centerX: 0, centerY: -200 });
  picture(ui, { in: root, centerX: -200, centerY: -100, scale: 2, picture: 'panel' });
  picture(ui, { in: root, centerX: -100, centerY: -100, width: 90, height: 90, picture: 'panel' });
  picture(ui, { in: root, centerX: 0, centerY: -100, width: 90, height: 90, picture: 'panel', slice: [0, 0, 0, 0] });
  picture(ui, { in: root, centerX: 100, centerY: -100, width: 120, height: 90, picture: 'star', fill: 'repeat' });
  picture(ui, { in: root, centerX: -200, centerY: 0, picture: 'panel', fill: 'up', fillRange: 0.4 });
  picture(ui, { in: root, centerX: -100, centerY: 0, picture: 'panel', fill: 'across', fillRange: 0 });
  picture(ui, { in: root, centerX: 0, centerY: 0, picture: 'panel', gray: true, tint: 0x0080ff, alpha: 102 / 255 });
  picture(ui, { in: root, centerX: 100, centerY: 0, picture: 'panel', blend: 'add' });
  picture(ui, { in: root, centerX: 200, centerY: 0, picture: 'panel', blend: 'multiply' });
  picture(ui, { in: root, centerX: -200, centerY: 100, picture: 'panel' });
  picture(ui, { in: root, centerX: -100, centerY: 100, picture: 'panel' });
  const lost = ui.box({ in: root, centerX: 0, centerY: 100, width: 60, height: 60 });
  picture(ui, { in: root, centerX: 100, centerY: 100, picture: 'panel', visible: false });
  const under = ui.box({ in: root, centerX: 200, centerY: 100, width: 60, height: 60 });
  picture(ui, { in: under, centerX: 0, centerY: 0, picture: 'star' });
  picture(ui, { in: root, centerX: -200, centerY: 200, picture: 'panel', alpha: 0.1 });
  picture(ui, { in: root, centerX: -100, centerY: 200, picture: 'panel', alpha: 0 });
  return { kept, lost };
}
`
  );
});

test('what is alike is written once, and lists come out in the order that the script has', async t => {
  const star = (i, more) => node(`star${i}`, { ...at(i * 50 - 150, 100), parts: shown('star'), ...more }),
    stars = [1, 2, 3, 4, 5].map(i => star(i)),
    prizes = [1, 2, 3].map(i => {
      const words = node('words', { ...at(0, -40), parts: [rect(40, 50.4), label(`x${i}`)] }),
        art = node('art', { ...at(0, 10), parts: [rect(60, 60), sprite('panel')] });
      return {
        art,
        words,
        all: node(`prize${i}`, {
          ...at(i * 90 - 180, -50 * i),
          parts: [rect(80, 100), button(3)],
          children: [art, words]
        })
      };
    }),
    // Of two that are alike, each is written out.
    pair = [1, 2].map(i => node(`pair${i}`, { ...at(i * 60, 200), parts: shown('leaf') })),
    single = node('single', { ...at(-200, 200), parts: shown('star') }),
    dots = [1, 2, 3].map(i => node(`dot${i}`, { ...at(i * 30, 250), parts: shown('leaf') })),
    files = {
      'assets/Prizes.prefab': prefab(
        node('Prizes', {
          parts: [
            rect(600, 600),
            script('Prizes', {
              ...{ stars: stars.toReversed(), labels: prizes.map(({ words }) => words._components[1]) },
              ...{ icons: prizes.map(({ art }) => art._components[1]), all: [single, ...prizes.map(one => one.all)] },
              // One of these has a use of its own.
              middle: dots[1]
            })
          ],
          children: [...stars, ...prizes.map(one => one.all), ...pair, single, ...dots]
        })
      )
    },
    made = write(files);
  await standsRight(t, write(files, { trace: true }), 'Prizes');
  assert.deepEqual(made.told, []);
  assert.equal(
    made.code('Prizes'),
    `export function prizesSkin(ui: SkinUi, root: SkinBox) {
  root.natural({ width: 600, height: 600 });
  const stars = ([-100, -50, 0, 50, 100] as const).map(centerX =>
    picture(ui, { in: root, centerX, centerY: -100, picture: 'star' })
  );
  const labels = ([[-90, 50, 'x1'], [0, 100, 'x2'], [90, 150, 'x3']] as const).map(([centerX, centerY, text]) => {
    const prize = ui.button({ in: root, centerX, centerY, width: 80, height: 100, skin: face() });
    const art = picture(ui, { in: prize, centerX: 0, centerY: -10, picture: 'panel' });
    const words = label(ui, { in: prize, centerX: 0, centerY: 40, text });
    press(frame, prize, { scale: 1.2 });
    return { prize, art, words };
  });
  picture(ui, { in: root, centerX: 60, centerY: -200, picture: 'leaf' });
  picture(ui, { in: root, centerX: 120, centerY: -200, picture: 'leaf' });
  const single = picture(ui, { in: root, centerX: -200, centerY: -200, picture: 'star' });
  picture(ui, { in: root, centerX: 30, centerY: -250, picture: 'leaf' });
  const middle = picture(ui, { in: root, centerX: 60, centerY: -250, picture: 'leaf' });
  picture(ui, { in: root, centerX: 90, centerY: -250, picture: 'leaf' });
  return {
    stars: [...stars].reverse(),
    labels: labels.map(one => one.words),
    icons: labels.map(one => one.art),
    all: [single, ...labels.map(one => one.prize)],
    middle
  };
}
`
  );
  const { view } = await show(t, made.skin('Prizes'));
  assert.deepEqual(
    view.stars.map(one => one.x),
    [380, 330, 280, 230, 180]
  );
  assert.deepEqual(
    view.labels.map(one => one.text),
    ['x1', 'x2', 'x3']
  );
  assert.deepEqual(
    view.all.slice(1),
    view.icons.map(one => one.parent)
  );
});

test('what was filled in for scripts stands beside the skin, under the names that they have for it', async t => {
  const fighter = (name, across, power) =>
      node(name, {
        ...at(across, 0),
        parts: [...shown('star'), script('Fighter', { power, tone: colour(1, 2, 3, 4) })]
      }),
    [hero, foe] = [fighter('hero', 0, 3), fighter('foe', 100, 5)],
    title = node('title', { ...at(0, 50), parts: [rect(100, 50.4), label('Hi')] }),
    gift = { loud: true, size: 2, icon: art('leaf'), foe: ref('Enemy', 'cc.Prefab') },
    slot = i => node(`slot${i}`, { ...at(i * 50, -50), parts: [rect(40, 40), script('Slot', gift)] }),
    files = {
      'assets/Field.prefab': prefab(
        node('Field', {
          parts: [
            rect(400, 400),
            script('Field', {
              ...{ hero, speed: 0.1 + 0.2, title: title._components[1], names: ['a', "b's"], empty: null, nothing: [] },
              ...{ self: true, root: title },
              ...{
                sound: ref('pop', 'cc.AudioClip'),
                enemy: ref('Enemy', 'cc.Prefab'),
                way: ref('walk', 'cc.AnimationClip')
              },
              ...{
                steps: [{ __type__: 'Step', at: vec2(1, 2), icon: art('leaf') }],
                fighter: hero._components[2],
                table: ref('table', 'cc.JsonAsset')
              }
            }),
            // What two scripts call the same is given back to each.
            script('Judge', { title: foe })
          ],
          children: [hero, foe, title, slot(1), slot(2), slot(3)]
        })
      ),
      'assets/Enemy.prefab': prefab(node('Enemy', { parts: shown('star') }))
    },
    made = write(files, {
      clips: {
        walk: {
          '': {
            x: [
              [0, 0],
              [60, 10]
            ]
          }
        }
      }
    });
  assert.deepEqual(made.told, [
    "All 3 parts of `Slot` have the same filled in, and the skins do not repeat it: { loud: true, size: 2, icon: 'leaf', foe: enemySkin }"
  ]);
  has(
    made.skin('Field').text,
    `import { enemySkin } from './Enemy.ts';
import { label } from '../kit/label.ts';
import { picture } from '../kit/picture.ts';
import { walk } from '../data/clips/walk.ts';

/** What the editor has for Field. */
export const FIELD = {
  speed: 0.3, names: ['a', 'b\\'s'], self: true, sound: 'pop-sound', enemy: enemySkin, way: walk,
  steps: [{ at: [1, 2], icon: 'leaf' }], table: 'table'
} as const;

/** What the editor has for Fighter. */
export const FIGHTER = { hero: { power: 3, tone: '#01020304' }, foe: { power: 5, tone: '#01020304' } } as const;

/**
 * Script: Field, assets/Field.ts.
 * Script: Judge, assets/Judge.ts.
 * Script: Fighter, assets/Fighter.ts.
 */
`,
    // What a view calls its `root` is its box.
    '  return { hero, title, root2: title, fighter: hero, title2, slot1, slot2, slot3 };'
  );
  const { view } = await show(t, made.skin('Field'));
  assert.equal(view.fighter, view.hero);
});

test('what plays animations has the parts for them, and says how to play each', async t => {
  const light = () => node('light', { ...at(0, 20), parts: shown('leaf') }),
    wing = (name, across) => node(name, { ...at(across, 0), parts: shown('leaf') }),
    lamp = (name, place, playOnLoad) =>
      node(name, { ...place, parts: [...shown('star'), plays(['spin'], playOnLoad)], children: [light()] }),
    [hall, ...others] = [lamp('hall', at(-100, 0), true), ...[1, 2, 3].map(i => lamp(`lamp${i}`, at(0, -50 * i)))],
    door = node('door', {
      ...at(100, 0),
      parts: [...shown('panel'), plays(['swing', 'close'])],
      children: [wing('left', -20), wing('right', 20)]
    }),
    files = {
      'assets/House.prefab': prefab(
        node('House', {
          parts: [rect(400, 400), script('House', { door: door._components[2], hall })],
          children: [hall, door, ...others]
        })
      ),
      'assets/Bell.prefab': prefab(node('Bell', { parts: [...shown('star'), plays(['ring'], true)] })),
      // By itself a clip begins only if it is the one that a node has for that.
      'assets/Cage.prefab': prefab(
        node('Cage', {
          children: [
            node('finch', { parts: [...shown('star'), plays(['fly', 'ring'], true)] }),
            node('perch', { parts: [...shown('star'), plays(['swing'], true, null)] }),
            node('leaf', { parts: [...shown('star'), plays(['spin'], true)] })
          ]
        })
      ),
      'assets/Bird.prefab': prefab(node('Bird', { parts: [...shown('star'), plays(['fly'])] })),
      'assets/Door.prefab': prefab(node('Door', { parts: [...shown('star'), button(), plays(['fly', 'ring'])] }))
    },
    clips = {
      spin: {
        '': {
          rotation: [
            [0, 0],
            [60, 360]
          ]
        },
        light: {
          alpha: [
            [0, 1],
            [60, 0]
          ]
        }
      },
      swing: {
        left: {
          x: [
            [0, -20],
            [60, -40]
          ]
        },
        right: {
          x: [
            [0, 20],
            [60, 40]
          ]
        }
      },
      close: {
        left: {
          x: [
            [0, -40],
            [60, -20]
          ]
        },
        'lost/one': {
          x: [
            [0, 40],
            [60, 20]
          ]
        }
      },
      ring: {
        '': {
          rotation: [
            [0, 0],
            [60, 20]
          ]
        }
      },
      fly: {
        '': {
          alpha: [[0, 0.5]],
          picture: [
            [0, 'star'],
            [30, 'leaf']
          ]
        }
      }
    },
    made = write(files, { clips });
  await standsRight(t, write(files, { clips, trace: true }), 'House');
  assert.deepEqual(made.told, []);
  has(
    made.code('House'),
    `  const hallParts = { '': hall, light };
  frame.add({ start: () => playClip(clips, spin, hallParts) }, hall);
  const doorParts = { '': door, left, right, 'lost/one': undefined };
  return {
    door: {
      swing: (options?: ClipOptions) => playClip(clips, swing, doorParts, options),
      close: (options?: ClipOptions) => playClip(clips, close, doorParts, options)
    },
    hall,
    spin: (options?: ClipOptions) => playClip(clips, spin, { '': lamps[0]!.lamp, light: lamps[0]?.light2 }, options),
`
  );
  // What plays when it is first seen is told by the box of a prefab as well: it may play again.
  has(
    made.code('Bell'),
    '  frame.add({ start: () => playClip(clips, ring, parts) }, root);',
    '  return { ring: (options?: ClipOptions) => playClip(clips, ring, parts, options) };'
  );
  // Of what begins by itself, code has a use for the other clips.
  assert.deepEqual(Object.keys((await show(t, made.skin('Cage'))).view), ['fly', 'ring', 'swing', 'root']);
  const { frame } = await load('src/app/frame.ts');
  // Where a clip changes the picture of something that is a box here, that is told apart from the box, which moves.
  for (const [name, look, ...code] of [
    [
      'Bird',
      'birdSprite',
      "  return { fly: (options?: ClipOptions) => playClip(clips, fly, { '': [root, birdSprite] }, options) };"
    ],
    [
      'Door',
      'doorSprite',
      "  const button = ui.button({ in: root, width: '100%', height: '100%', skin: face() });",
      "  const parts = { '': [root, doorSprite] } as const;"
    ]
  ]) {
    has(made.code(name), ...code);
    const { view: flying, parts } = await show(t, write(files, { clips, trace: true }).skin(name)),
      picture = parts[`${name}|cc.Sprite`];
    flying.fly();
    for (const seconds of [1 / 60, 1 / 2]) frame.step(seconds);
    assert.deepEqual(
      [picture.picture, picture.alpha, flying.root.alpha, look in flying],
      ['leaf', 1, 0.5, false],
      name
    );
  }

  const { view } = await show(t, made.skin('House')),
    lamps = [2, 3].map(i => view.root.getChildAt(i));
  view.spin2();
  for (const seconds of [1 / 60, 1 / 4]) frame.step(seconds);
  // The one in the hall and the second of the others play, each around its middle.
  assert.deepEqual(
    [view.hall, ...lamps].map(one => one.rotation),
    [90, 0, 90]
  );
  assert.deepEqual(
    [view.hall, lamps[1]].map(one => [one.x, one.y]),
    [
      [100, 200],
      [200, 300]
    ]
  );
});

test('a prefab in another file is shown by its own skin, and what is different there is changed after that', async t => {
  /** What a script of the file names in a prefab that stands in it. */
  const reach = (source, property, to, id) => ({
      ...{ __type__: 'cc.TargetOverrideInfo', source, sourceInfo: null, propertyPath: [property] },
      ...{ target: to, targetInfo: target(id) }
    }),
    card = () => {
      const icon = node('icon', { ...at(0, 20), parts: shown('star') }),
        name = node('name', { ...at(0, -30), parts: [rect(80, 50.4), label('Card')] }),
        buy = node('buy', { ...at(0, -60), parts: [...shown('bar'), button(3)] }),
        top = node('Card', {
          parts: [...shown('panel'), script('Card', { icon: icon._components[1], price: 3, page: null })],
          children: [icon, name, buy]
        });
      buy._components[2].clickEvents = [tap(top, 'Card.onBuy')];
      return top;
    },
    named = (id, name, x, ...changes) =>
      nested('Card', id, {
        propertyOverrides: [change(['Card'], ['_name'], name), change(['Card'], ['_lpos'], vec3(x, 0)), ...changes]
      }),
    plain = named('one', 'plain', -150),
    rare = named(
      ...['two', 'rare', 0],
      change(['Card'], ['_lrot'], quat(90)),
      change(['Card'], ['_euler'], vec3(0, 0, 90)),
      change(['icon:Sprite'], ['_spriteFrame'], art('leaf')),
      change(['icon:UITransform'], ['_contentSize'], size(20, 10)),
      change(['name:Label'], ['_string'], 'Rare'),
      change(['name'], ['_lpos'], vec3(5, -30)),
      change(['Card:Card'], ['price'], 30)
    ),
    shop = script('Shop', { best: null, title: null }),
    more = named('three', 'more', 150, change(['Card:Card'], ['page'], shop));
  more._prefab.instance.mountedChildren = [hang(['buy'], node('hint', { ...at(0, -20), parts: shown('leaf') }))];
  const page = node('Shop', { parts: [rect(600, 400), shop], children: [plain, rare, more] });
  page._prefab.targetOverrides = [
    reach(shop, 'best', rare, ['Card:Card']),
    reach(shop, 'title', plain, ['name:Label'])
  ];
  const files = { 'assets/Shop.prefab': prefab(page), 'assets/Card.prefab': prefab(card()) },
    made = write(files);
  assert.deepEqual(made.told, []);
  has(
    made.skin('Shop').text,
    // What is not said here is as in the prefab.
    'export const CARD = { rare: { price: 30 } } as const;',
    `  const plain = ui.view(cardSkin, { in: root, centerX: -150, centerY: 0 });
  const best = ui.view(cardSkin, { in: root, centerX: 0, centerY: 0, rotation: -90 });
  best.icon.set({ picture: 'leaf' });
  best.name.set({ centerX: 5, text: 'Rare' });
  const more = ui.view(cardSkin, { in: root, centerX: 150, centerY: 0 });
  picture(ui, { in: more.buy, centerX: 0, centerY: 20, picture: 'leaf' });
  return { best, title: plain.name, more: { node: more, page: root }, plain };
`
  );
  // The prefab gives back what others have a use for.
  has(made.code('Card'), '  return { icon, buy, name };');
  const { view } = await show(t, made.skin('Shop')),
    {
      plain: first,
      best,
      more: { node: last }
    } = view;
  for (const [part, way] of [
    [first.name, 'plain/name'],
    [best.icon, 'rare/icon'],
    [best.name, 'rare/name'],
    [last.buy, 'more/buy'],
    [last.buy.getChildAt(1), 'more/buy/hint']
  ])
    assertNear(cornersIn(view, part), cornersOf(made.tree('Shop'), `Shop/${way}`), way);
});

test('what steps look for by its name has that name, and what no node is called is told', async t => {
  const card = node('Card', {
      parts: shown('panel'),
      children: [
        node('icon', { ...at(0, 20), parts: shown('star') }),
        node('price', { ...at(0, -20), parts: [rect(40, 50.4), label('5')] })
      ]
    }),
    // A picture that fades by its own colour lies in a part of its own, below what the node holds.
    faded = node('faded', {
      ...{ ...at(0, 100), parts: [rect(60, 60), sprite('panel', { _color: colour(255, 255, 255, 99) })] },
      children: [node('mark', { parts: shown('leaf') })]
    }),
    stars = [1, 2, 3, 4].map(i => node(`star${i}`, { ...at(i * 50, 200), parts: shown('star') })),
    dots = [1, 2, 3].map(i => node(`dot${i}`, { ...at(i * 50, 250), parts: shown('leaf') })),
    page = node('Page', {
      parts: [rect(720, 1280)],
      children: [
        nested('Card', 'one', { propertyOverrides: [change(['Card'], ['_name'], 'rare')] }),
        ...[faded, ...stars, ...dots]
      ]
    }),
    files = { 'assets/Page.prefab': prefab(page), 'assets/Card.prefab': prefab(card) },
    made = write(files, { sought: ['Card', 'price', 'faded', 'star1', 'star2', 'star3', 'star4', 'dot2', 'bullet'] });
  assert.deepEqual([made.told, made.strangers], [[], ['bullet']]);
  has(made.code('Card'), "root.name ||= 'Card';", "name: 'price'", 'picture(ui, { in: root, centerX: 0, centerY: -20,');
  // Its name in the file that it stands in is not the one by which the prefab is known.
  has(made.code('Page'), "ui.view(cardSkin, { in: root, name: 'rare',", "name: 'dot2'");
  const { view } = await show(t, made.skin('Page')),
    /** How many things have each name, of those that have one. */
    namesIn = part =>
      [part.name, ...Array.from({ length: part.numChildren }, (_, i) => namesIn(part.getChildAt(i)))].flat(),
    all = namesIn(view.root).filter(Boolean);
  assert.deepEqual(all.sort(), ['dot2', 'faded', 'price', 'rare', 'star1', 'star2', 'star3', 'star4']);
  // Code that shows a prefab by itself finds it by its own name, unless it gives it another one.
  const { ui } = await open(t),
    cardSkin = (await load(made.skin('Card').path))[made.skin('Card').name];
  assert.deepEqual(
    [ui.view(cardSkin).root.name, ui.view(cardSkin, { name: 'mine' }).root.name, write(files).skin('Card').text],
    ['Card', 'mine', write(files, { sought: ['bullet'] }).skin('Card').text]
  );
});

test('a prefab in a prefab is reached through both, and one that has become another thing is written out', async t => {
  const card = node('Card', {
      ...{ _lscale: vec3(0.5, 0.5, 1) },
      parts: [rect(60, 60, 0, 0.5), sprite('panel'), faint(127.5)],
      children: [
        node('icon', { ...at(30, 10), parts: shown('star') }),
        node('words', { ...at(30, -10), parts: [rect(40, 50.4), label('No')] })
      ]
    }),
    named = (prefab, name, x, y, ...changes) =>
      nested(prefab, name, {
        propertyOverrides: [change([prefab], ['_name'], name), change([prefab], ['_lpos'], vec3(x, y)), ...changes]
      }),
    row = node('Row', {
      parts: [rect(200, 60), layout(1, { _spacingX: 10, _affectedByScale: true })],
      children: [
        node('first', { ...at(-80, 0), parts: shown('star') }),
        named('Card', 'card', -50, 0),
        node('last', { ...at(0, 0), _active: false, parts: shown('star') })
      ]
    }),
    [one, two, three] = [
      named('Row', 'one', 0, 100),
      named('Row', 'two', 0, 0, change(['Row:Layout'], ['_spacingX'], 40)),
      named(
        'Card',
        'three',
        0,
        -100,
        change(['Card'], ['_lscale'], vec3(1, 1, 1)),
        change(['Card:UIOpacity'], ['_opacity'], 255),
        change(['Card'], ['_active'], false)
      )
    ],
    page = script('Page', { icon: null }),
    top = node('Page', { parts: [rect(400, 400), page], children: [one, two, three] });
  top._prefab.targetOverrides = [
    {
      __type__: 'cc.TargetOverrideInfo',
      source: page,
      sourceInfo: null,
      propertyPath: ['icon'],
      target: one,
      targetInfo: target(['card', 'icon'])
    }
  ];
  const files = {
      'assets/Page.prefab': prefab(top),
      'assets/Row.prefab': prefab(row),
      'assets/Card.prefab': prefab(card)
    },
    made = write(files);
  assert.deepEqual(made.told, []);
  has(made.code('Row'), '  return { card, icon: card.icon };');
  has(
    made.code('Page'),
    `  const one2 = ui.view(rowSkin, { in: root, centerX: 0, centerY: -100 });
  const two = ui.box({
    in: root, centerX: 0, centerY: 0, width: 200, height: 60, layout: 'row', align: 'center', gap: 40
  });
  picture(ui, { in: two, picture: 'star' });
  const card = ui.view(cardSkin, { in: two });
  picture(ui, { in: two, picture: 'star', visible: false, collapse: true });
  const three = ui.view(cardSkin, { in: root, centerX: 30, centerY: 100, visible: false });
  three.root.set({ scale: 1, alpha: 1 });
  return { icon: one2.icon, one2, card, three };
`
  );
  const { view } = await show(t, made.skin('Page'));
  for (const [part, way] of [
    [view.icon, 'one/card/icon'],
    [view.three.icon, 'three/icon']
  ])
    assertNear(cornersIn(view, part), cornersOf(made.tree('Page'), `Page/${way}`), way);
});

// Break caught: what a skin of its own shows was moved and changed as if that were a part, and it is what the skin gives back.
test('the box of a prefab is moved and changed by its root', async t => {
  const card = node('Card', { parts: [rect(60, 60), faint(255)], children: [node('icon', { parts: shown('star') })] }),
    named = (prefab, name, x, ...changes) =>
      nested(prefab, name, {
        propertyOverrides: [change([prefab], ['_name'], name), change([prefab], ['_lpos'], vec3(x, 0)), ...changes]
      }),
    row = node('Row', {
      parts: [rect(200, 61), layout(1, { _spacingX: 10 }), script('Row', { length: 2 })],
      children: [named('Card', 'left', -70), named('Card', 'right', 0)]
    }),
    page = node('Page', {
      parts: [rect(400, 401)],
      children: [named('Row', 'row', 0, change(['left', 'Card:UIOpacity'], ['_opacity'], 51))]
    }),
    files = {
      'assets/Page.prefab': prefab(page),
      'assets/Row.prefab': prefab(row),
      'assets/Card.prefab': prefab(card)
    },
    made = write(files);
  assert.deepEqual(made.told, []);
  has(made.code('Row'), '  for (const one of [left.root, right.root]) one.anchorOffsetY = 0.5;');
  has(made.code('Page'), '  row.left.root.set({ alpha: 51 / 255 });');
  const { view } = await show(t, made.skin('Page'));
  assert.equal(view.row.left.root.alpha, 0.2);
  for (const [i, name] of ['left', 'right'].entries())
    assertNear(cornersIn(view, view.row.root.getChildAt(i)), cornersOf(made.tree('Page'), `Page/row/${name}`), name);
});

test('a scene is as large as its canvas, and what stands beside that goes by the lower left corner', async t => {
  const title = node('title', { ...at(0, 300), parts: [rect(200, 50.4), label('Hello'), widget(TOP, { _top: 100 })] }),
    canvas = node('Canvas', {
      ...at(360, 640),
      parts: [
        rect(720, 1280),
        part('cc.Canvas', { _cameraComponent: null, _alignCanvasWithScreen: true }),
        stretched(),
        script('Main', { title })
      ],
      children: [node('Camera', { ...at(0, 0, { _lpos: vec3(0, 0, 1000) }), parts: [part('cc.Camera')] }), title]
    }),
    files = {
      'assets/scenes/Main.scene': scene([
        canvas,
        node('Manager', { parts: [script('Manager', { level: 1 })] }),
        node('corner', { ...at(20, 30), parts: shown('star') })
      ])
    },
    made = write(files);
  assert.deepEqual(made.told, []);
  assert.deepEqual(Object.fromEntries(made.names), {
    'assets/scenes/Main.scene': { name: 'mainSkin', file: 'src/skins/scenes/Main' }
  });
  has(
    made.code('Main'),
    `  const title = label(ui, { in: root, centerX: 0, top: 100, text: 'Hello' });
  const manager = ui.box({ in: root, left: 0, bottom: 0, width: 0, height: 0 });
  picture(ui, { in: root, left: 0, bottom: 15, picture: 'star' });
`
  );
  const { view } = await show(t, made.skin('Main'), { width: 720, height: 1560 });
  assert.deepEqual([view.title.y, view.manager.y], [100, 1560]);
});

test('canvases stand in the middle of the screen, from the camera that draws first to the last', async t => {
  const [WORLD, UI, NOBODY] = [1, 2, 4],
    camera = (_priority, _visibility, more) =>
      part('cc.Camera', { _priority, _visibility, _targetTexture: null, ...more }),
    canvas = (name, layer, eye, children, more, parts = [stretched()]) =>
      node(name, {
        ...{ ...at(360, 640), _layer: layer },
        parts: [
          rect(720, 1280),
          part('cc.Canvas', { _cameraComponent: eye, _alignCanvasWithScreen: true, ...more }),
          ...parts
        ],
        children: [node('Camera', { parts: [eye] }), ...children]
      }),
    drawn = (name, _layer, more = {}) => node(name, { parts: shown('star'), _layer, ...more }),
    files = {
      // The interface comes first in the tree, and is drawn last. The canvases lie in something else.
      'assets/Battle.scene': scene([
        node('Main', {
          ...at(50, 60),
          children: [
            canvas('Hud', UI, camera(5, UI), [
              drawn('clock', UI),
              drawn('hint', NOBODY, { children: [drawn('deeper', NOBODY)] }),
              drawn('part', NOBODY, { children: [drawn('seen', UI)] })
            ]),
            canvas('World', WORLD, camera(0, WORLD), [drawn('ground', WORLD), drawn('label', UI)], {
              _alignCanvasWithScreen: false
            }),
            // It is as large as it was made, whatever the screen, and nothing is in it yet.
            canvas('Dialogs', UI, camera(9, UI), [], {}, []),
            // Neither of these is seen on the screen: what one draws goes into a picture, and the other is off.
            node('Film', { parts: [camera(2, NOBODY, { _targetTexture: ref('film', 'cc.RenderTexture') })] }),
            node('Off', {
              _active: false,
              children: [canvas('Old', UI, camera(1, NOBODY), [drawn('sign', UI)])]
            })
          ]
        }),
        drawn('Beside', UI, at(30, 20))
      ]),
      // A scene without a camera that shows something is shown by one that code brings.
      'assets/Dark.scene': scene([
        canvas('Canvas', UI, camera(0, UI, { _targetTexture: ref('film', 'cc.RenderTexture') }), [drawn('lamp', UI)])
      ])
    },
    made = write(files, { trace: true });
  assert.deepEqual(made.told, [
    'No camera that is on sees it, so it is hidden: `Main/Hud/hint`, `Main/Hud/part`',
    'Several cameras show what it holds, each of them some layers. Here all of it is drawn in the order of the tree: `Main/World`',
    'With `alignCanvasWithScreen` off its camera does not go to its middle, and here it stands in the middle of the screen: `Main/World`'
  ]);
  has(made.code('Battle'), 'root.natural({ width: 720, height: 1280 });');
  const { view, parts } = await show(t, made.skin('Battle'), { width: 900, height: 1280 }),
    partOf = way => parts[`Main/${way}`] ?? parts[way];
  assert.deepEqual(
    Array.from({ length: view.root.numChildren }, (_, i) =>
      Object.keys(parts).find(way => parts[way] === view.root.getChildAt(i))
    ),
    ['Main/World', 'Main/Hud', 'Main/Dialogs', 'Main/Off/Old', 'Main', 'Beside']
  );
  for (const [way, left, top, right, bottom] of [
    ...[
      ['World', 0, 0, 900, 1280],
      ['Hud', 0, 0, 900, 1280],
      ['Dialogs', 90, 0, 810, 1280]
    ],
    ...[
      ['World/ground', 430, 625, 470, 655],
      ['Beside', 10, 1245, 50, 1275]
    ]
  ]) {
    const [first, , , last] = cornersIn(view, partOf(way));
    assertNear(
      [first, last],
      [
        [left, top],
        [right, bottom]
      ],
      way
    );
  }
  assert.deepEqual(
    ['Hud/clock', 'Hud/hint', 'Hud/part', 'Hud/part/seen', 'Off/Old'].map(way => partOf(way).visible),
    [true, false, true, true, false]
  );
  assert.ok(!('picture' in partOf('Hud/part')));
  assert.equal((await show(t, made.skin('Dark'))).parts['Canvas/lamp'].visible, true);
});

test('what the top of a prefab is besides a box fills that box', async t => {
  // It begins 30 above the box.
  const content = node('content', {
      ...at(-20, 130),
      parts: [rect(160, 300, 0.5, 1)],
      children: [node('item', { ...at(0, -50), parts: shown('star') })]
    }),
    area = part('cc.ScrollView', {
      ...{ bounceDuration: 1, brake: 0.5, elastic: true, inertia: true, horizontal: false, vertical: true },
      ...{ cancelInnerEvents: true, scrollEvents: [], _content: content }
    }),
    key = node('Key', {
      parts: [...shown('panel'), button(3), script('Key', { word: null })],
      children: [node('star', { ...at(0, 5), parts: shown('star') })]
    });
  key._components[2].clickEvents = [tap(key, 'Key.onTap', 'enter')];
  const thumb = node('Handle', { ...at(-50, 0), parts: shown('star') }),
    typed = node('TEXT_LABEL', { parts: [rect(196, 40), label('')] });
  const files = {
      'assets/Key.prefab': prefab(key),
      'assets/List.prefab': prefab(
        node('List', { parts: [rect(200, 200), widget(TOP | BOTTOM | LEFT | RIGHT), area], children: [content] })
      ),
      'assets/Volume.prefab': prefab(
        node('Volume', {
          parts: [
            rect(100, 20),
            sprite('bar', { _sizeMode: 0 }),
            part('cc.Slider', {
              ...{ slideEvents: [tap(thumb, 'Volume.onSlide')], _handle: thumb._components[1], _direction: 0 },
              ...{ _progress: 0 }
            })
          ],
          children: [thumb]
        })
      ),
      'assets/Input.prefab': prefab(
        node('Input', {
          parts: [
            rect(200, 40),
            part('cc.EditBox', {
              ...{ _textLabel: typed._components[1], _placeholderLabel: null, _returnType: 0, _string: '' },
              ...{ _inputFlag: 5, _inputMode: 6, _maxLength: -1 }
            })
          ],
          children: [typed]
        })
      ),
      'assets/Hole.prefab': prefab(
        node('Hole', {
          ...at(10, -20),
          parts: [rect(100, 100), part('cc.Mask', { _type: 0, _inverted: false }), part('cc.Graphics')],
          children: [node('star', { ...at(40, 0), parts: shown('star') })]
        })
      ),
      'assets/Line.prefab': prefab(
        node('Line', {
          parts: [rect(100, 30, 0, 0.5), layout(1, { _resizeMode: 1 }), widget(TOP | RIGHT, { _top: 10, _right: 20 })],
          children: [
            node('one', { ...at(20, 0), parts: shown('star') }),
            node('two', { ...at(60, 0), _active: false, parts: shown('star') })
          ]
        })
      )
    },
    made = write(files);
  assert.deepEqual(made.told, []);
  for (const [name, notes, ...lines] of [
    [
      ...['Key', "Script: Key, assets/Key.ts.\n * Taps: button → Key.onTap('enter')."],
      "  const button = ui.button({ in: root, width: '100%', height: '100%', skin: face('panel') });",
      '  return { button };'
    ],
    [
      ...['List', 'It fills what it is put in.'],
      "  const list = scroll(ui, frame, { in: root, width: '100%', height: '100%', horizontal: false });",
      '  list.scrollY = 30;',
      '  const content = ui.box({ in: list.content, centerX: -20, width: 160, height: 300 });',
      '  return { list };'
    ],
    ['Volume', 'Taps: slider.slideEvents → Volume.onSlide.', '  const slider = ui.slider({', '  return { slider };'],
    ['Input', undefined, '  const inputField = ui.field({\n    in: root, left: 2,', '  return { inputField };'],
    [
      ...['Hole', 'Unless code puts it elsewhere it stands at 10, 20 from the middle.'],
      "  const inside = ui.box({ in: root, width: '100%', height: '100%', clip: true });"
    ],
    [
      ...['Line', 'It is held by the edges of its box: { right: 20, top: 10 }.'],
      "  root.natural({ height: 30 });\n  root.place({ anchor: [0, 15] });\n  root.arrange({ layout: 'row', align: 'center' });"
    ]
  ]) {
    await show(t, made.skin(name));
    has(made.skin(name).text, `${notes ? `/**\n * ${notes}\n */\n` : '\n'}export function`, ...lines);
  }
});

test('steps find a prefab that is a button once, and the box around it stands for the node', async t => {
  // Break caught: both the box and the button in it had the name, so `{ name: 'Key', nth: 1 }` meant the first key again.
  const files = {
      'assets/Key.prefab': prefab(node('Key', { parts: [...shown('panel'), button(3)] })),
      'assets/Hole.prefab': prefab(
        node('Hole', {
          parts: [rect(100, 100), part('cc.Mask', { _type: 0, _inverted: false }), part('cc.Graphics')],
          children: [node('star', { parts: shown('star') })]
        })
      ),
      'assets/Keys.prefab': prefab(
        node('Keys', {
          parts: [rect(720, 1280)],
          children: ['one', 'two', 'three'].map((id, i) => ({ ...nested('Key', id, {}), _lpos: vec3(i * 100, 0, 0) }))
        })
      )
    },
    made = write(files, { sought: ['Key', 'Hole'] });
  assert.deepEqual([made.told, made.strangers], [[], []]);
  has(made.code('Key'), "root.name ||= 'Key';", "ui.button({ in: root, width: '100%', height: '100%', skin:");
  has(made.code('Hole'), "ui.box({ in: root, width: '100%', height: '100%', clip: true })");
  const { view } = await show(t, made.skin('Keys')),
    keysIn = one =>
      Array.from({ length: one.numChildren }, (_, i) => keysIn(one.getChildAt(i))).reduce(
        (sum, count) => sum + count,
        one.name === 'Key' ? 1 : 0
      );
  assert.equal(keysIn(view.root), 3);
});

// Break caught: the box of the scene stands for the only canvas, and had no name. Steps that looked for that found nothing, and
// nobody was told.
test('steps find the only canvas of a scene by its name', async t => {
  const canvas = (name, ...parts) =>
      node(name, {
        ...{ ...at(360, 640), children: [node('star', { parts: shown('star') })] },
        parts: [rect(720, 1280), part('cc.Canvas', { _alignCanvasWithScreen: true }), ...parts]
      }),
    named = view =>
      [view.root, ...Array.from({ length: view.root.numChildren }, (_, i) => view.root.getChildAt(i))]
        .map(one => one.name)
        .filter(Boolean),
    hole = [part('cc.Mask', { _type: 0, _inverted: false }), part('cc.Graphics')];
  for (const [nodes, names] of [
    [[canvas('Canvas')], ['Canvas', 'star']],
    [[canvas('Canvas', ...hole)], ['Canvas']],
    [[canvas('Canvas'), canvas('Over')], ['Canvas']]
  ]) {
    const made = write({ 'assets/Main.scene': scene(nodes) }, { sought: ['Canvas', 'star'] });
    assert.deepEqual([made.told, made.strangers], [[], []]);
    assert.deepEqual(named((await show(t, made.skin('Main'))).view), names);
  }
  assert.ok(
    !write({ 'assets/Main.scene': scene([canvas('Canvas')]) })
      .code('Main')
      .includes('name')
  );
});

test('what has to be made anew is noted in the code of a prefab that scrolls as well', async t => {
  const content = node('content', { parts: [rect(160, 300)], children: [node('star', { parts: shown('star') })] }),
    list = node('List', {
      parts: [
        rect(200, 200),
        part('cc.ScrollView', {
          ...{ bounceDuration: 1, brake: 0.5, elastic: true, inertia: true, horizontal: false, vertical: true },
          ...{ cancelInnerEvents: true, scrollEvents: [], _content: content }
        }),
        part('cc.VideoPlayer', {})
      ],
      children: [content]
    }),
    made = write({ 'assets/List.prefab': prefab(list) });
  has(made.code('List'), '// A video stood here, and has to be made anew.', 'scroll(ui, frame, { in: ');
  assert.deepEqual(made.told, ['A video has to be made anew, and an empty box holds its place: `List`']);
  await show(t, made.skin('List'));
});

/** What makes a node a rectangle that cuts what it holds, or a hole in that. */
const cuts = _inverted => [part('cc.Mask', { _type: 0, _inverted }), part('cc.Graphics')];

// Break caught: it lay beside the button or the mask that fills the box of the prefab, so it did not grow under a finger, was
// not cut, and stood at the corner where the others had places in a row. Added to a prefab in a prefab, it stopped the game.
test('what another file adds to a prefab lies in what fills the box of that, as all else there does', async t => {
  const line = () => layout(1, { _spacingX: 5 }),
    withLeaf = (way, name, x) => ({ mountedChildren: [hang(way, node(name, { ...at(x, 0), parts: shown('leaf') }))] });
  for (const [name, inner, parts, x = 0, beside = 40] of [
    ['Key', 'button', [...shown('panel'), button(3)]],
    ['Hole', 'inside', [rect(60, 60), ...cuts(false)]],
    ['Dark', 'inside', [rect(60, 60), ...cuts(true)]],
    // The first in the row is 40 wide, and what is added is the second.
    ['Keys', 'button', [rect(300, 100), button(3), line()], -130, -95],
    ['Slit', 'inside', [rect(300, 100), ...cuts(false), line()], -130, -95],
    ['Card', 'root', shown('panel')]
  ]) {
    const first = nested(name, 'one', withLeaf([name], 'leaf', beside)),
      files = {
        [`assets/${name}.prefab`]: prefab(
          node(name, { parts, children: [node('star', { ...at(x, 0), parts: shown('star') })] })
        ),
        // Nothing is added to the second one. A script has the first.
        'assets/Page.prefab': prefab(
          node('Page', {
            parts: [rect(720, 1280), script('Page', { first })],
            children: [first, nested(name, 'two', { propertyOverrides: [change([name], ['_lpos'], vec3(0, 200, 0))] })]
          })
        ),
        'assets/Over.prefab': prefab(
          node('Over', {
            parts: [rect(720, 1280)],
            children: [nested('Page', 'page', withLeaf(['two', name], 'more', beside))]
          })
        )
      },
      made = write(files, { sought: [name, 'leaf'] });
    assert.deepEqual([made.told, made.strangers], [[], []]);
    has(made.code('Page'), `picture(ui, { in: first.${inner}, name: 'leaf', `);
    const traced = write(files, { trace: true }),
      { view, parts: all } = await show(t, traced.skin('Page')),
      leaf = all[`Page/${name}/leaf`],
      over = await show(t, traced.skin('Over')),
      more = over.parts[`Over/Page/${name}#2/more`];
    assert.equal(leaf.parent, view.first[inner]);
    assertNear(cornersIn(view, leaf), cornersOf(traced.tree('Page'), `Page/${name}/leaf`), name);
    // The second one gets its own in a file that has both of them in a prefab.
    assert.equal(more.parent.numChildren, leaf.parent.numChildren);
    assertNear(cornersIn(over.view, more), cornersOf(traced.tree('Over'), `Over/Page/${name}#2/more`), name);
    if (inner !== 'button') continue;
    const wide = part => () => {
      const [[left], [right]] = cornersIn(view, part);
      return Math.round(right - left);
    };
    assert.deepEqual(await underFinger(view.first.button, wide(leaf)), [20, 24, 20]);
  }
});

// Break caught: the button or the mask in the box was as long as that, and the box as long as it had been in the editor.
test('a layout that makes a button or a mask longer does so with the box of its prefab', async t => {
  for (const [name, own] of [
    ['Key', [button(3)]],
    ['Hole', cuts(false)],
    ['Dark', cuts(true)]
  ])
    for (const [type, length, across] of [
      [1, 'width', 'height'],
      [2, 'height', 'width']
    ]) {
      const kid = node('kid', { parts: [rect(40, 40)], children: [node('star', { parts: shown('star') })] }),
        top = node(name, {
          parts: [rect(40, 40), ...own, layout(type, { _resizeMode: 1 }), script(name, { kid })],
          children: [kid]
        }),
        files = { [`assets/${name}.prefab`]: prefab(top) };
      assert.deepEqual(write(files).told, []);
      const { view, parts } = await show(t, write(files, { trace: true }).skin(name)),
        inner = parts[`${name}|${name === 'Key' ? 'cc.Button' : 'inside'}`],
        areas = () => [view.root, inner].map(({ area }) => [area[length], area[across]]);
      assert.deepEqual(areas(), Array(2).fill([40, 40]));
      view.kid.set({ [length]: 400 });
      await flush();
      assert.deepEqual(areas(), Array(2).fill([400, 40]));
    }
});

// Break caught: the picture of a bubble stayed as long as it had been in the editor, whatever words came into that. And
// where only one thing was in there, nothing was left of the layout.
test('a picture that a layout makes longer goes with what it holds', async t => {
  for (const [type, length, across, isNested] of [
    [1, 'width', 'height', false],
    [2, 'height', 'width', false],
    [2, 'height', 'width', true]
  ]) {
    const kid = node('kid', { parts: [rect(60, 60)], children: [node('star', { parts: shown('star') })] }),
      list = node('list', { parts: [rect(60, 60), layout(type, { _resizeMode: 1 })], children: [kid] }),
      bubble = node('bubble', {
        ...{ ...at(100, 50), children: [isNested ? list : kid] },
        parts: [rect(60, 60), sprite('panel', { _type: 1, _sizeMode: 0 }), layout(type, { _resizeMode: 1 })]
      }),
      wrap = node('wrap', { parts: [rect(500, 500)], children: [bubble] }),
      made = write(
        {
          'assets/Page.prefab': prefab(
            node('Page', { parts: [rect(720, 1280), script('Page', { kid })], children: [wrap] })
          )
        },
        { trace: true }
      );
    assert.deepEqual(made.told, []);
    const { view, parts } = await show(t, made.skin('Page')),
      [box, picture] = ['', '|cc.Sprite'].map(part => parts[`Page/wrap/bubble${part}`]),
      areas = () => [box, picture].map(({ area }) => [area[length], area[across]]);
    assert.deepEqual(areas(), Array(2).fill([60, 60]));
    assertNear(cornersIn(view, picture), cornersOf(made.tree('Page'), 'Page/wrap/bubble'), length);
    view.kid.set({ [length]: 400 });
    await flush();
    assert.deepEqual(areas(), Array(2).fill([400, 60]));
  }
});

test('a sign that is no letter and no digit does not get into the name of a variable', async t => {
  // The compiler has a look at these below. `①` and `²` are numbers to Unicode, and nothing to a language.
  const signs = ['①', 'x²', '第①关', '½'].map((name, i) => node(name, { ...at(i * 50, 0), parts: shown('star') })),
    page = node('Signs', { parts: [rect(720, 1280), script('Signs', {})], children: signs });
  Object.assign(page._components.at(-1), Object.fromEntries(signs.map((one, i) => [`sign${i}`, one])));
  const made = write({ 'assets/Signs.prefab': prefab(page) });
  assert.deepEqual(made.told, []);
  assert.doesNotMatch(made.code('Signs').replace(/'[^']*'/g, ''), /[①²½]/);
  await show(t, made.skin('Signs'));
});

test('a strict compiler has nothing to say about any of these skins', {
  skip: !fs.existsSync(path.join(root, 'packages/engine/dist/web/skin.d.ts')) && 'the engine is not built'
}, () => {
  const sources = {
    ...Object.fromEntries(fs.readdirSync(kit).map(name => [name, fs.readFileSync(path.join(kit, name), 'utf8')]))
  };
  for (const [name, text] of Object.entries(sources)) put(`typed/src/kit/${name}`, text);
  for (const [file, text] of written) put(`typed/${file}`, text);
  put('typed/src/app/frame.ts', fs.readFileSync(path.join(project, 'src/app/frame.ts'), 'utf8'));
  put(
    'typed/egret2d.d.ts',
    [...SINGLE_FILE_ENTRIES, ...STUDIO_ENTRIES].map(one => `export * from '${one}';\n`).join('')
  );
  const compilerOptions = {
    ...{ target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', lib: ['ES2022', 'DOM', 'DOM.Iterable'] },
    ...{ allowImportingTsExtensions: true, noEmit: true, skipLibCheck: true, types: [] },
    ...{ strict: true, noUncheckedIndexedAccess: true, noUnusedLocals: true, noUnusedParameters: true },
    ...{ erasableSyntaxOnly: true, verbatimModuleSyntax: true },
    paths: {
      ...Object.fromEntries(
        [...workspaceModules(root)].map(([name, file]) => [name, [file.replace(/\.js$/, '.d.ts')]])
      ),
      '@egret/2d': ['./egret2d.d.ts']
    }
  };
  put('typed/tsconfig.json', JSON.stringify({ compilerOptions, include: ['src/skins/**/*'] }));
  const { stdout, stderr } = spawnSync(
    process.execPath,
    [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', path.join(project, 'typed'), '--pretty', 'false'],
    { encoding: 'utf8' }
  );
  assert.equal(stderr, '');
  // What it says about the kit is for the tests of the kit, but where it cannot read that, it says nothing about the rest.
  assert.deepEqual(
    stdout.split('\n').filter(line => /\/src\/(?:skins|data)\/|error TS1\d{3}:/.test(line)),
    []
  );
});
