// SPDX-License-Identifier: Apache-2.0
// What `egret-migrate` asks a running game of Cocos Creator 3.8: what stands where, what a finger reaches, what was
// painted and how long each text has been there. The engine here is a small stand-in with the names and the measures of
// the real one, and the functions run in a page of their own as they do in a browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {
  centerInCocos,
  cocosSettings,
  coversInCocos,
  describeCocos,
  findPressableInCocos,
  keepCocosAges,
  stateOfCocos,
  versionOfCocos,
  watchCocos
} from '../../tools/egret-migrate/origins/cocos3/page.mjs';

/**
 * The stand-in, which runs in the page. The canvas is 440 wide and 800 high there with two pixels for each unit, and the
 * stage of 400 by 800 stands in its middle. A place of the world is 0,0 at the lower left corner of the stage.
 */
function makeEngine() {
  const kinds = new Map(),
    kind = (name, own = {}) => {
      const made = class {
        constructor(node, values) {
          Object.assign(this, { node, enabled: true }, values);
        }
      };
      Object.defineProperties(made.prototype, Object.getOwnPropertyDescriptors(own));
      made.called = name;
      kinds.set(name, made);
      return made;
    };
  class Vec {
    constructor(x = 0, y = 0, z = 0) {
      Object.assign(this, { x, y, z });
    }
  }
  const port = { x: 40, y: 0, width: 800, height: 1600 },
    canvas = {
      width: 880,
      height: 1600,
      getBoundingClientRect: () => ({ left: 10, top: 20, width: 440, height: 800 })
    };
  kind('cc.UITransform', {
    hitTest({ x, y }) {
      const { m00: a, m01: b, m04: c, m05: d, m12: e, m13: f } = this.node.worldMatrix,
        [across, up] = [(x - port.x) / 2 - e, (y - port.y) / 2 - f],
        size = a * d - b * c,
        at = [(across * d - up * c) / size, (up * a - across * b) / size],
        { width, height } = this.contentSize,
        { x: anchorX, y: anchorY } = this.anchorPoint,
        [left, low] = [at[0] + anchorX * width, at[1] + anchorY * height];
      return left >= 0 && low >= 0 && left <= width && low <= height;
    }
  });
  kind('cc.Camera', {
    get enabledInHierarchy() {
      return this.enabled;
    },
    worldToScreen: ({ x, y }) => new Vec(x * 2 + port.x, y * 2 + port.y)
  });
  for (const name of ['Sprite', 'Label', 'RichText', 'UIOpacity', 'BlockInputEvents', 'Button', 'ProgressBar', 'Mask'])
    kind(`cc.${name}`);
  kind('cc.ScrollView', { getScrollOffset: () => new Vec(0, 30) });
  const Graphics = kind('cc.Graphics', {
    ...Object.fromEntries(
      ['rect', 'circle', 'moveTo', 'lineTo', 'fill', 'stroke', 'clear'].map(one => [one, () => {}])
    ),
    /** One call of the engine that is made of others. */
    fillRect(...given) {
      this.rect(...given);
      this.fill();
    }
  });

  /** A node from its place in what holds it, its size and its parts: `{ Label: { string: 'Day 1' } }`. */
  function make({ name, x = 0, y = 0, scale = 1, turned = 0, size = [0, 0], anchor = [0.5, 0.5], ...more }, parent) {
    const { active = true, hears = [], parts = {}, prefab, children = [] } = more,
      node = { name, active, parent, isValid: true, layer: 1, _prefab: prefab && { asset: { _uuid: prefab } } };
    if (prefab) node._prefab.root = node;
    node.eventProcessor = {
      shouldHandleEventTouch: hears.length > 0,
      bubblingTarget: { hasEventListener: event => hears.includes(event) }
    };
    const turn = (turned * Math.PI) / 180,
      up = parent?.worldMatrix ?? { m00: 1, m01: 0, m04: 0, m05: 1, m12: 0, m13: 0 },
      own = [Math.cos(turn), Math.sin(turn), -Math.sin(turn), Math.cos(turn)].map(value => value * scale),
      mix = (a, b) => [up.m00 * a + up.m04 * b, up.m01 * a + up.m05 * b],
      [[m00, m01], [m04, m05], [m12, m13]] = [mix(own[0], own[1]), mix(own[2], own[3]), mix(x, y)];
    node.worldMatrix = { m00, m01, m02: 0, m04, m05, m06: 0, m12: m12 + up.m12, m13: m13 + up.m13, m14: 0 };
    const shape = { contentSize: { width: size[0], height: size[1] }, anchorPoint: { x: anchor[0], y: anchor[1] } },
      all = Object.entries({ UITransform: shape, ...parts });
    node.components = all.map(([one, values]) => {
      const Kind = kinds.get(`cc.${one}`) ?? kinds.get(one) ?? kind(one);
      return new Kind(node, values);
    });
    node.getComponent = type => node.components.find(one => one instanceof type) ?? null;
    node.getComponentsInChildren = type => [
      ...node.components.filter(one => one instanceof type),
      ...node.children.flatMap(one => one.getComponentsInChildren(type))
    ];
    node.children = children.map(one => make(one, node));
    return node;
  }
  let scene = null;
  return {
    ...{ VERSION: '3.8.8', Vec2: Vec, Vec3: Vec, Graphics },
    js: { getClassByName: name => kinds.get(name), getClassName: one => one.constructor.called },
    director: { getScene: () => scene },
    view: {
      ...{ getScaleX: () => 2, getScaleY: () => 2, getViewportRect: () => port },
      ...{
        getVisibleSize: () => ({ width: 400, height: 800 }),
        getDesignResolutionSize: () => ({ width: 400, height: 800 })
      },
      getResolutionPolicy: () => ({ _contentStrategy: { strategy: 2 } })
    },
    game: { canvas, frameRate: 60, init: given => given },
    show(spec) {
      const camera = { name: 'Camera', parts: { Camera: { priority: 1, visibility: 1, projection: 0 } } };
      scene = make({ name: 'main', children: [{ ...spec, children: [camera, ...spec.children] }] });
      scene.uuid = 'scene-id';
      return scene;
    }
  };
}

/** A page with the engine in it, which its loader gave to the game. `ask` runs one of the functions there. */
async function open(spec) {
  const pen = { measureText: text => ({ width: text.length * 10 }) },
    page = vm.createContext({
      ...{ performance: { now: () => 500 }, console },
      document: { addEventListener() {}, createElement: () => ({ getContext: () => pen }) }
    });
  vm.runInContext('globalThis.window = globalThis', page);
  const ask = (given, ...args) =>
    vm.runInContext(`(${given})(${args.map(one => JSON.stringify(one)).join()})`, page, { timeout: 5000 });
  ask(watchCocos);
  vm.runInContext(
    `const cc = (${makeEngine})(); window.System = { import: async name => (name === 'cc' ? cc : {}) }`,
    page
  );
  await vm.runInContext("System.import('cc')", page);
  if (spec) vm.runInContext(`cc.show(${JSON.stringify(spec)})`, page);
  return { ask, run: text => vm.runInContext(text, page), plain: value => JSON.parse(JSON.stringify(value ?? null)) };
}
const colour = (r, g, b, a = 255) => ({ r, g, b, a }),
  WHITE = colour(255, 255, 255);

/** Every object of a tree by its name. */
function named({ tree }) {
  const found = {};
  (function look({ children = [], ...one }) {
    if (one.name) found[one.name] = one;
    children.forEach(look);
  })(tree);
  return found;
}

test('a scene of Cocos is told as a tree, with places that count from the upper left', async () => {
  const words = (string, more) => ({
      string,
      fontSize: 20,
      lineHeight: 24,
      fontFamily: 'Arial',
      color: WHITE,
      ...more
    }),
    page = await open({
      ...{ name: 'Canvas', x: 200, y: 400, size: [400, 800] },
      children: [
        {
          ...{ name: 'Board', y: 100, size: [200, 100] },
          parts: {
            UIOpacity: { opacity: 51 },
            Sprite: {
              ...{ type: 1, color: colour(255, 128, 0) },
              spriteFrame: { uuid: 'board-id@f9941', insetLeft: 4, insetTop: 5, insetRight: 6, insetBottom: 7 }
            }
          }
        },
        {
          ...{ name: 'Day', x: 0, y: 300, size: [100, 40], anchor: [0, 1] },
          parts: { Label: words('Day 1', { isBold: true, horizontalAlign: 0, verticalAlign: 1 }) }
        },
        {
          ...{ name: 'Shop', x: 100, y: -200, scale: 0.5, turned: 90, size: [80, 40], prefab: 'shop-id' },
          ...{ hears: ['touch-start', 'touch-end'], parts: { Button: { interactable: true }, ShopPanel: {} } }
        },
        { name: 'Gone', active: false, parts: { Label: words('never seen') } },
        {
          ...{
            name: 'Note',
            y: -300,
            size: [120, 48],
            parts: { RichText: { string: '<b>Hi</b><br/>there', fontSize: 18 } }
          },
          children: [{ name: 'RICHTEXT_CHILD', parts: { Label: words('Hi') } }]
        },
        { name: 'Bar', parts: { ProgressBar: { progress: 0.256 } } }
      ]
    }),
    told = page.plain(page.ask(describeCocos, { 'board-id@f9941': 'board', 'shop-id': 'Shop', 'scene-id': 'first' })),
    { Canvas, Board, Day, Shop, Gone, Note, Bar } = named(told);
  assert.deepEqual([told.stage, told.view, told.scene], [[400, 800], [30, 20, 400, 800], 'main']);
  assert.deepEqual([told.tree.class, told.tree.skin], ['cc.Scene', 'first']);
  assert.deepEqual(Canvas.at, [0, 0, 400, 800]);
  assert.deepEqual([Board.class, Board.at, Board.picture], ['cc.Sprite', [100, 250, 200, 100], 'board']);
  assert.deepEqual([Board.alpha, Board.tint, Board.grid], [0.2, '#ff8000', [4, 5, 6, 7]]);
  // Its box is wider than its words, which stand at the left and in the middle of the height.
  assert.deepEqual([Day.text, Day.at, Day.ink], ['Day 1', [200, 100, 100, 40], [200, 104.88, 50, 30.24]]);
  assert.deepEqual(Day.font, { size: 20, color: '#ffffff', family: 'Arial', bold: true, valign: 'middle' });
  // The script of the game says more of a node than a part of the engine does. Its corner has gone round with it.
  assert.deepEqual([Shop.class, Shop.skin, Shop.hears], ['ShopPanel', 'Shop', ['touch-start', 'touch-end']]);
  assert.deepEqual([Shop.at, Shop.scale, Shop.turned], [[290, 620, 80, 40], [0.5, 0.5], -90]);
  assert.equal(Gone, undefined);
  // The engine keeps the words of a rich text in nodes of its own.
  assert.deepEqual([Note.text, Note.children, named(told).RICHTEXT_CHILD], ['Hi\nthere', undefined, undefined]);
  assert.equal(Bar.value, 0.26);
  assert.deepEqual([page.ask(versionOfCocos), page.plain(page.ask(cocosSettings))['scale-mode']], ['3.8.8', 'showAll']);
});

test('a finger reaches whoever the engine asks first', async () => {
  const button = (name, y, more = {}) => ({
      ...{ name, y, size: [100, 40], hears: ['touch-end'], parts: { Button: { interactable: true } } },
      ...more
    }),
    page = await open({
      ...{ name: 'Canvas', x: 200, y: 400, size: [400, 800] },
      children: [
        button('Play', 300),
        button('Off', 200, { parts: { Button: { interactable: false } } }),
        button('Below', -100),
        // It reaches out of the shade by half.
        button('Half', 0, { size: [100, 80] }),
        {
          ...{ name: 'Row', y: 100, size: [300, 60], hears: ['touch-start'], parts: { RowTouch: {} } },
          children: [{ name: 'Icon', size: [40, 40], hears: ['touch-start'], parts: { IconTouch: {} } }]
        },
        {
          ...{ name: 'Shade', y: -200, size: [400, 400], hears: ['touch-start'], parts: { BlockInputEvents: {} } },
          children: [
            {
              ...{ name: 'List', size: [200, 200], hears: ['touch-move'] },
              parts: { ScrollView: { vertical: true, horizontal: false } },
              children: [{ name: 'content', size: [200, 600] }]
            }
          ]
        }
      ]
    });
  // The list keeps its content as a node, which no text can say.
  page.run(`{
    const [canvas] = cc.director.getScene().children, shade = canvas.children.find(one => one.name === 'Shade'), [list] = shade.children;
    list.getComponent(cc.js.getClassByName('cc.ScrollView')).content = list.children[0];
  }`);
  const { tree } = page.plain(page.ask(describeCocos)),
    names = new Map(),
    pressable = page.plain(page.ask(findPressableInCocos));
  (function look(one) {
    names.set(one.n, one.name);
    names.set(one.name, one.n);
    (one.children ?? []).forEach(look);
  })(tree);
  assert.deepEqual(
    pressable.map(({ n, ...one }) => [names.get(n), one]),
    [
      ['Play', { kind: 'tap', x: 200, y: 100 }],
      // Its middle lies right on the edge of the shade.
      ['Half', { kind: 'tap', x: 200, y: 380 }],
      ['Row', { kind: 'tap', x: 200, y: 300 }],
      ['Icon', { kind: 'tap', x: 200, y: 300 }],
      ['List', { kind: 'drag', by: [0, -140], x: 200, y: 600 }]
    ]
  );
  const covers = (name, x, y) => page.ask(coversInCocos, { n: names.get(name), x, y });
  assert.equal(covers('Play', 200, 100), null);
  assert.equal(covers('Below', 160, 490), 'Canvas > Shade');
  assert.equal(covers('Below', 200, 510), 'Canvas > Shade > List');
  assert.equal(covers('Play', 390, 10), 'nothing that hears a press');
  // The row hears of a press on what stands in it, unless that keeps it.
  assert.equal(covers('Row', 200, 300), null);

  const center = page.plain(page.ask(centerInCocos, '() => window.__studyNodes[3]')),
    third = page.run('window.__studyNodes[3].name');
  assert.deepEqual([third, center], ['Play', { x: 230, y: 120 }]);
  assert.throws(() => page.ask(centerInCocos, '() => undefined'), /No node in the scene to press/);
});

test('what a game paints is told once, whatever the engine makes of a call', async () => {
  const page = await open({
    ...{ name: 'Canvas', x: 200, y: 400, size: [400, 800] },
    children: [{ name: 'Paper', size: [100, 100], parts: { Graphics: {} } }]
  });
  page.run(`{
    const paper = cc.director.getScene().children[0].children.find(one => one.name === 'Paper').getComponent(cc.Graphics);
    Object.assign(paper, { lineWidth: 3, fillColor: { r: 255, g: 0, b: 0, a: 255 }, strokeColor: { r: 0, g: 0, b: 255, a: 51 } });
    paper.rect(0, 0, 9, 9);
    paper.fill();
    paper.clear();
    paper.fillRect(-50, -50, 60, 30);
    paper.fill();
    paper.stroke();
  }`);
  const { Paper } = named(page.plain(page.ask(describeCocos)));
  // What was cleared is gone. The stand-in fills and paints a border in the one call that it is asked for.
  assert.deepEqual(Paper.drawn, ['fill #ff0000', 'line 3 #0000ff 0.2']);
  assert.equal(Paper.class, 'cc.Graphics');
});

test('the game fills the window and begins with its own first scene', async () => {
  const page = await open(),
    given = page.plain(
      page.run('cc.game.init({ debugMode: 1, overrideSettings: { screen: { a: 1 }, assets: { b: 2 } } })')
    );
  assert.deepEqual(given, {
    debugMode: 1,
    overrideSettings: {
      ...{ screen: { a: 1, exactFitScreen: true }, assets: { b: 2 } },
      ...{ profiling: { showFPS: false }, splashScreen: { totalTime: 0 } }
    }
  });
  assert.deepEqual(page.plain(page.run('cc.game.init()')).overrideSettings.splashScreen, { totalTime: 0 });
  // Nothing is there to be asked before the first scene.
  assert.deepEqual([page.ask(describeCocos), page.ask(stateOfCocos)], [null, 'none']);
  assert.deepEqual(page.plain(page.ask(findPressableInCocos)), []);
});

test('a scene is empty until something in it can be seen', async () => {
  const stateOf = async (parts, more) =>
    (await open({ name: 'Canvas', children: [{ name: 'One', parts, ...more }] })).ask(stateOfCocos);
  assert.equal(await stateOf({}), 'empty');
  assert.equal(await stateOf({ Sprite: {} }), 'draws');
  assert.equal(await stateOf({ Sprite: { enabled: false } }), 'empty');
  assert.equal(await stateOf({ Sprite: {} }, { active: false }), 'empty');
  assert.equal(
    await stateOf({ UIOpacity: { opacity: 0 } }, { children: [{ name: 'In', parts: { Label: {} } }] }),
    'empty'
  );
});

test('each text has an age, which begins again when it comes back', async () => {
  const page = await open({
    name: 'Canvas',
    children: [
      { name: 'Old', parts: { Label: { string: 'Day 1' } } },
      { name: 'New', active: false, parts: { Label: { string: 12 } } },
      {
        name: 'Rich',
        parts: { RichText: { string: '<b>Hi</b>' } },
        children: [{ name: 'X', parts: { Label: { string: 'Hi' } } }]
      }
    ]
  });
  page.run('window.__compare = { after: [], rest: 0, random: 1, day: 2 }');
  page.ask(keepCocosAges);
  const frame = () => page.run('window.__compare.after.forEach(one => one())'),
    show = is => page.run(`cc.director.getScene().children[0].children.find(one => one.name === 'New').active = ${is}`),
    ages = () => Object.fromEntries(page.plain(page.run('window.__moment().ages')));
  frame();
  frame();
  show(true);
  frame();
  frame();
  assert.deepEqual(ages(), { '12': 1, 'Day 1': 3, '<b>Hi</b>': 3 });
  show(false);
  frame();
  show(true);
  frame();
  assert.deepEqual(ages(), { '12': 0, 'Day 1': 5, '<b>Hi</b>': 5 });
  const moment = page.plain(page.run('window.__moment()'));
  assert.deepEqual([moment.now, moment.frame.view, moment.random, moment.day], [500, [30, 20, 400, 800], 1, 2]);
});
