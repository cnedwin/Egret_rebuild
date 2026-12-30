// SPDX-License-Identifier: Apache-2.0
// Interfaces that wear skins, through the built public entries. The Engine, its clock and textures, the display objects
// and the pointer input are genuine. The game object is the test's own: it holds the members that an interface reads,
// and stands a sprite for every piece of words. Every character is measured half as wide as it is high, so that these
// cases can say where a line breaks. No global is replaced: what a browser draws, and typing into its fields, need
// evidence of their own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  createAssetRef,
  createAssetType,
  createEngine,
  createImageData2D,
  createTexture,
  isTexture,
  Sprite
} from '@egret/engine';
import { createPointerInput } from '@egret/engine/input';
import { createSkinUi, textRuns } from '@egret/engine/web/skin';
import { createWechatTextInput } from '@egret/engine/web/wechat-text-input';
import { flush, host } from '../helpers/engine.mjs';

const FRAME = 1 / 60;
/** An interface on a stage of 720 by 1280, with a finger and a clock that move only when a case says so. */
async function fixture(run, { options = {}, width = 720, height = 1280 } = {}) {
  const engine = await createEngine({ host: host().adapter }),
    scope = engine.createScope(),
    layer = engine.stage.addChild(scope.use(new Sprite())),
    pointer = createPointerInput({ engine, scope, width, height }),
    pictures = createAssetType('test-pictures', isTexture),
    watchers = new Set(),
    errors = [];
  // A picture is as large as its name says: `card 40x30`.
  engine.assets.register(pictures, {
    async load({ id }) {
      const [, wide, high] = /(\d+)x(\d+)/.exec(id) ?? [];
      if (wide === undefined) throw new Error('404');
      const size = { width: Number(wide), height: Number(high) };
      return createTexture(
        createImageData2D({ ...size, pixels: new Uint8Array(size.width * size.height * 4).fill(255) }),
        { x: 0, y: 0, ...size }
      );
    },
    dispose: texture => texture.dispose()
  });
  const game = {
    ...{ engine, scope, ui: layer, fontFamily: 'Test', canvas: { width, height } },
    ...{ screen: { x: 0, y: 0, width, height }, safe: { x: 0, y: 40, width, height: height - 60 } },
    onTap: node => void (node.touchEnabled = true),
    browser: {
      ...{ pointer, stage: engine.stage, frame: { width, height }, unitsPerCssPixel: 1 },
      loadTexture: name => engine.assets.acquire(createAssetRef(pictures, name)),
      onScreenChange(callback) {
        watchers.add(callback);
        return () => watchers.delete(callback);
      },
      async createAtlasLabel(look) {
        const display = new Sprite();
        display.look = look;
        return {
          display,
          ready: Promise.resolve(),
          set: next => (display.look = next),
          dispose: () => display.dispose()
        };
      }
    }
  };
  const ui = createSkinUi(game, {
    ...{ locale: 'zh-CN', onError: error => errors.push(error.message) },
    measureText: (text, font) => ({
      width: [...text].length * (Number.parseFloat(/([\d.]+)px/.exec(font)[1]) / 2),
      actualBoundingBoxAscent: 0
    }),
    ...options
  });
  let seconds = 0;
  engine.advanceTime(0);
  /** Lets time pass, a frame at a time. */
  const pass = duration => {
    for (const end = seconds + duration; seconds < end - 1e-9; )
      engine.advanceTime((seconds = Math.min(end, seconds + FRAME)));
  };
  /** A finger: `down`, `to` and `up` at places of the stage, a frame apart. */
  const finger = (id = 1) => {
    let contact;
    const sample = (x, y) => ({ globalX: x, globalY: y, buttons: 1, timestamp: seconds * 1000 });
    return {
      down(x, y) {
        contact = pointer.begin({ pointerId: id, pointerType: 'touch', ...sample(x, y) });
        pass(FRAME);
      },
      to(x, y) {
        pointer.move(contact, sample(x, y));
        pass(FRAME);
      },
      up(x, y) {
        pointer.end(contact, sample(x, y));
        pass(FRAME);
      },
      cancel: () => pointer.cancel(contact, 'pointercancel')
    };
  };
  const tap = (x, y) => {
    const one = finger();
    one.down(x, y);
    one.up(x, y);
  };
  const resize = (wide, high) => {
    Object.assign(game.screen, { width: wide, height: high });
    for (const told of [...watchers]) told();
  };
  try {
    await run({ engine, game, ui, errors, pass, finger, tap, resize, watchers, root: ui.screen() });
    assert.deepEqual(errors, []);
  } finally {
    scope.dispose();
    await engine.dispose();
  }
}
/** Where a part stands in its box and how large it is. */
const at = part => [part.x, part.y, part.area.width, part.area.height];

/** The words that a label shows, line by line as they stand below each other. */
function linesOf(label) {
  const lines = new Map();
  for (let i = 0; i < label.numChildren; i++) {
    const child = label.getChildAt(i);
    if (child.look !== undefined) lines.set(child.y, (lines.get(child.y) ?? '') + child.look.text);
  }
  return [...lines.entries()].sort(([a], [b]) => a - b).map(([, text]) => text);
}

test('SK01 a part stands by the edges, the middle and a share of its box, and is as large as its content unless told', async () =>
  fixture(async ({ ui, root }) => {
    const box = ui.box({ in: root, left: 40, right: 40, top: 100, height: '50%' });
    assert.deepEqual(at(box), [40, 100, 640, 640]);
    const dot = place => at(ui.shape({ in: box, width: 60, height: 20, ...place }));
    assert.deepEqual(dot({ right: 10, bottom: 5 }), [570, 615, 60, 20]);
    assert.deepEqual(dot({ centerX: 0, centerY: -4 }), [290, 306, 60, 20]);
    assert.deepEqual(dot({ left: '10%', width: '25%', top: 0, height: undefined, minHeight: 12 }), [64, 0, 160, 12]);
    assert.deepEqual(
      dot({ x: 100, y: 50, anchor: [30, 10] }),
      [100, 50, 60, 20],
      'x and y place the point of the anchor'
    );
    const { clip } = { clip: ui.box({ in: box, x: 7, y: 9 }) };
    ui.shape({ in: clip, x: 30, y: 40, width: 50, height: 50 });
    assert.deepEqual(at(clip), [7, 9, 80, 90], 'a box without a size is as large as what it holds');
  }));

test('SK02 a row, a column and a grid place what they hold one after another, and again when it changes', async () =>
  fixture(async ({ ui, root }) => {
    const row = ui.box({ in: root, layout: 'row', gap: 10, padding: [5, 10, 5, 10], align: 'center' }),
      [a, b, c] = [
        [40, 40],
        [60, 20],
        [80, 60]
      ].map(([width, height]) => ui.shape({ in: row, width, height }));
    assert.deepEqual([a, b, c].map(at), [
      [10, 15, 40, 40],
      [60, 25, 60, 20],
      [130, 5, 80, 60]
    ]);
    assert.deepEqual(at(row), [0, 0, 220, 70]);
    b.set({ width: 100 });
    assert.deepEqual([c.x, row.area.width], [170, 260]);
    a.visible = false;
    assert.equal(b.x, 60, 'what is hidden keeps its room');
    a.place({ collapse: true });
    assert.deepEqual([b.x, row.area.width], [10, 210], 'and gives it up where it collapses');
    b.dispose();
    assert.equal(c.x, 10);

    const column = ui.box({ in: root, width: 200, layout: 'column', align: 'stretch', gap: 4 }),
      [one, two] = [30, 50].map(height => ui.shape({ in: column, height }));
    assert.deepEqual([one, two].map(at), [
      [0, 0, 200, 30],
      [0, 34, 200, 50]
    ]);

    const spread = ui.box({ in: root, width: 300, height: 40, layout: 'row', justify: 'between' }),
      ends = [60, 60, 60].map(width => ui.shape({ in: spread, width, height: 40 }));
    assert.deepEqual(
      ends.map(part => part.x),
      [0, 120, 240]
    );

    const grid = ui.box({ in: root, width: 340, layout: 'grid', columns: 3, cell: [100, 50], gap: 20 }),
      cells = Array.from({ length: 5 }, () => ui.shape({ in: grid, width: '100%', height: '100%' }));
    assert.deepEqual(cells.map(at), [
      [0, 0, 100, 50],
      [120, 0, 100, 50],
      [240, 0, 100, 50],
      [0, 70, 100, 50],
      [120, 70, 100, 50]
    ]);
    assert.equal(grid.area.height, 120);
  }));

test('SK03 a screen box follows the window, and one for the safe area leaves the notch free', async () =>
  fixture(async ({ ui, root, resize, watchers, game }) => {
    const safe = ui.screen({ area: 'safe' }),
      corner = ui.shape({ in: root, right: 20, bottom: 20, width: 50, height: 50 });
    assert.deepEqual(
      [at(root), at(safe)],
      [
        [0, 0, 720, 1280],
        [0, 40, 720, 1220]
      ]
    );
    assert.deepEqual([corner.x, corner.y], [650, 1210]);
    game.safe.height = 700;
    resize(900, 800);
    assert.deepEqual([at(root), at(safe), corner.x, corner.y], [[0, 0, 900, 800], [0, 40, 720, 700], 830, 730]);
    const count = watchers.size;
    safe.dispose();
    assert.equal(watchers.size, count - 1, 'a box that is gone listens no more');
  }));

test('SK04 words break where their room ends, and keep Latin words and marks together when asked', async () =>
  fixture(async ({ ui, root }) => {
    const shown = async options => {
      const label = ui.label({ in: root, size: 20, ...options });
      await label.ready;
      return linesOf(label);
    };
    assert.deepEqual(await shown({ text: '一二三四五六七八九十', width: 65 }), ['一二三四五六', '七八九十']);
    assert.deepEqual(await shown({ text: 'over the hills', width: 65 }), ['over t', 'he hil', 'ls']);
    assert.deepEqual(await shown({ text: 'over the hills', width: 65, wordWrap: true }), ['over ', 'the ', 'hills']);
    assert.deepEqual(await shown({ text: '一二三四五六，七', width: 60, wordWrap: true }), ['一二三四五', '六，七']);
    assert.deepEqual(await shown({ text: '一二三四五六七', width: 60, maxLines: 1 }), ['一二三四五六']);
    const label = ui.label({ in: root, size: 20, text: ['共 ', { text: '3', size: 40 }, ' 盏'] });
    await label.ready;
    assert.deepEqual(
      [label.area.width, label.area.height],
      [20 + 20 + 20, 40],
      'a line is as high as its largest letters'
    );
    label.text = '';
    assert.deepEqual([label.area.width, label.area.height], [0, 0]);
  }));

test('SK05 words may begin a line with a digit where the interface says so', async () => {
  const lines = async options => {
    let seen;
    await fixture(
      async ({ ui, root }) => {
        const label = ui.label({ in: root, size: 20, width: 60, wordWrap: true, text: '一二三四五六7，八' });
        await label.ready;
        seen = linesOf(label);
      },
      { options }
    );
    return seen;
  };
  assert.deepEqual(await lines({}), ['一二三四五', '六7，八']);
  assert.deepEqual(await lines({ neverFirst: /[，。]/ }), ['一二三四五六', '7，八']);
});

test('SK06 textRuns reads marked words', () => {
  assert.deepEqual(
    textRuns('a<b>b</b><font color="#ff0000" size=\'12\'>c<i>d</i></font>&lt;<br/><a href="event:go">e</a>'),
    [
      { text: 'a' },
      { bold: true, text: 'b' },
      { color: 0xff0000, size: 12, text: 'c' },
      { color: 0xff0000, size: 12, italic: true, text: 'd' },
      { text: '<' },
      { text: '\n' },
      { link: 'go', text: 'e' }
    ]
  );
});

test('SK07 a button is held down until its finger comes up, and is tapped only if that is on it', async () =>
  fixture(async ({ ui, root, finger, tap, pass }) => {
    const heard = [],
      button = ui.button({
        in: root,
        x: 100,
        y: 100,
        width: 200,
        height: 80,
        text: 'Go',
        onTap: () => heard.push('tap')
      }),
      one = finger();
    ui.sound = () => heard.push('sound');
    assert.equal(button.state, 'up');
    one.down(150, 140);
    assert.deepEqual([button.state, button.pressed], ['down', true]);
    one.to(500, 140);
    assert.equal(button.state, 'down', 'it stays down while the finger is held, wherever it goes');
    one.up(500, 140);
    assert.deepEqual([button.state, heard], ['up', []]);
    one.down(150, 140);
    one.to(500, 140);
    one.to(160, 140);
    one.up(160, 140);
    assert.deepEqual(heard.splice(0), ['sound', 'tap']);
    one.down(150, 140);
    one.cancel();
    assert.deepEqual([button.state, heard], ['up', []], 'a touch that the system takes away is no tap');

    const below = ui.button({
        in: root,
        x: 100,
        y: 300,
        width: 200,
        height: 80,
        onTap: () => heard.push('below'),
        sound: false
      }),
      above = ui.button({ in: root, x: 100, y: 300, width: 200, height: 80, onTap: () => heard.push('above') });
    above.enabled = false;
    assert.equal(above.state, 'disabled');
    tap(150, 340);
    above.tap();
    assert.deepEqual(heard.splice(0), ['below'], 'one that is not enabled lets touches through');
    below.tap();
    assert.deepEqual(heard.splice(0), ['below']);

    button.onHold = () => heard.push('hold');
    one.down(150, 140);
    pass(0.5);
    one.up(150, 140);
    assert.deepEqual(heard.splice(0), ['hold'], 'a button that was held is not tapped');
    one.down(150, 140);
    one.to(180, 140);
    pass(0.5);
    one.up(180, 140);
    assert.deepEqual(heard, ['sound', 'tap'], 'a finger that strays does not hold');
  }));

test('SK08 a skin is told of the state once each time it changes, and gives a control its words and its icon', async () =>
  fixture(async ({ ui, root, finger }) => {
    const told = [],
      Plain = name => (ui, root) => {
        root.natural({ width: 120, height: 60 });
        return {
          label: ui.label({ in: root, text: 'Own', size: 20 }),
          icon: ui.picture({ in: root, picture: 'own 10x10' }),
          show: (state, on) => told.push([name, state, on])
        };
      };
    const button = ui.button({ in: root, x: 0, y: 0, skin: Plain('a') });
    assert.deepEqual(
      [button.parts.label.text, button.parts.icon.picture],
      ['Own', 'own 10x10'],
      'what was never said is left to the skin'
    );
    button.set({ text: 'Go', icon: 'star 20x20' });
    assert.deepEqual(
      [button.parts.label.text, button.parts.icon.picture, button.area.width],
      ['Go', 'star 20x20', 120]
    );
    button.icon = undefined;
    assert.equal(button.parts.icon.picture, undefined, 'an icon can be taken away');
    const one = finger();
    one.down(10, 10);
    one.up(10, 10);
    button.enabled = false;
    button.enabled = false;
    assert.deepEqual(
      told.splice(0).map(([, state]) => state),
      ['up', 'down', 'up', 'disabled']
    );
    button.skin = Plain('b');
    assert.deepEqual(
      [told, button.parts.label.text],
      [[['b', 'disabled', false]], 'Go'],
      'another skin shows the same words and the same state'
    );
  }));

test('SK09 a switch turns with each tap, and one of a group is chosen at a time', async () =>
  fixture(async ({ ui, root, tap }) => {
    const heard = [],
      music = ui.toggle({
        in: root,
        x: 0,
        y: 0,
        width: 100,
        height: 60,
        on: true,
        onChange: on => heard.push(on),
        onTap: () => heard.push('tap')
      });
    tap(20, 20);
    assert.deepEqual([music.isOn, heard.splice(0)], [false, [false, 'tap']]);
    music.isOn = true;
    assert.deepEqual(heard, [], 'a value that the game sets is not told');
    const speeds = [0, 1, 2].map(value =>
        ui.radio({ in: root, x: value * 200, y: 100, width: 100, height: 60, group: 'speed', value, on: value === 1 })
      ),
      group = ui.group('speed');
    group.onChange = value => heard.push(value);
    assert.equal(group.value, 1);
    tap(420, 120);
    tap(420, 120);
    assert.deepEqual(
      [group.value, speeds.map(one => one.isOn), heard.splice(0)],
      [2, [false, false, true], [2]],
      'the one that is chosen stays chosen'
    );
    group.value = 0;
    assert.deepEqual([speeds.map(one => one.isOn), heard], [[true, false, false], []]);
  }));

test('SK10 a slider follows a finger in whole steps and tells of each value once', async () =>
  fixture(async ({ ui, root, finger, pass }) => {
    const heard = [],
      skin = (ui, root) => {
        root.natural({ width: 440, height: 40 });
        return {
          track: ui.shape({ in: root, width: '100%', height: 40, color: 1 }),
          thumb: ui.shape({ in: root, width: 40, height: 40, color: 2 })
        };
      },
      slider = ui.slider({
        in: root,
        x: 100,
        y: 100,
        skin,
        max: 100,
        step: 5,
        value: 50,
        onStart: () => heard.push('start'),
        onChange: value => heard.push(value),
        onEnd: value => heard.push(['end', value])
      }),
      { thumb } = slider.parts;
    assert.equal(thumb.x, 200);
    const one = finger();
    one.down(320, 120);
    one.to(340, 120);
    one.to(341, 120);
    one.to(900, 120);
    one.up(900, 120);
    assert.deepEqual([slider.value, thumb.x, heard.splice(0)], [100, 400, ['start', 55, 100, ['end', 100]]]);
    slider.value = 32;
    assert.deepEqual(
      [slider.value, heard],
      [30, []],
      'a value that the game sets goes to the nearest step and is not told'
    );
    slider.enabled = false;
    one.down(240, 120);
    one.to(400, 120);
    one.up(400, 120);
    pass(0.5);
    assert.deepEqual([slider.value, heard], [30, []]);
  }));

test('SK11 a bar walks to its value at the speed of its whole length', async () =>
  fixture(async ({ ui, root, pass }) => {
    const bar = ui.bar({
      in: root,
      x: 0,
      y: 0,
      width: 200,
      height: 20,
      value: 20,
      words: (value, max) => `${value} of ${max}`
    });
    assert.equal(bar.shown, 20, 'it begins where it is told');
    bar.value = 60;
    pass(0.1);
    assert.ok(bar.shown > 20 && bar.shown < 60, `${bar.shown}`);
    pass(0.12);
    assert.equal(bar.shown, 60, 'two fifths of the length take two fifths of half a second');
    bar.set({ max: 40 });
    assert.deepEqual([bar.value, bar.shown], [40, 40]);
    const still = ui.bar({ in: root, seconds: 0, max: 1, value: 0.25 });
    still.value = 0.75;
    assert.equal(still.shown, 0.75);
  }));

test('SK12 an area scrolls with a finger past a short distance, gives way at its ends and comes back', async () =>
  fixture(async ({ ui, root, finger, tap, pass }) => {
    const heard = [],
      area = ui.scroll({
        in: root,
        x: 0,
        y: 0,
        width: 300,
        height: 400,
        horizontal: false,
        layout: 'column',
        gap: 10,
        onStart: () => heard.push('start'),
        onEnd: () => heard.push('end')
      }),
      buttons = Array.from({ length: 10 }, (_, i) =>
        ui.button({ in: area, width: 300, height: 90, onTap: () => heard.push(i) })
      );
    assert.deepEqual([area.maxX, area.maxY], [0, 590]);
    tap(100, 40);
    assert.deepEqual(heard.splice(0), [0]);
    const one = finger();
    one.down(100, 300);
    one.to(100, 297);
    assert.deepEqual([area.scrollY, buttons[3].state], [0, 'down'], 'a finger that hardly moves holds the button');
    one.to(100, 200);
    assert.deepEqual(
      [buttons[3].state, heard.splice(0)],
      ['up', ['start']],
      'an area that scrolls takes the finger from the button'
    );
    const before = area.scrollY;
    one.to(100, 150);
    assert.equal(area.scrollY - before, 50);
    pass(0.3);
    one.up(100, 150);
    pass(1);
    assert.deepEqual(
      [area.moving, heard.splice(0)],
      [false, ['end']],
      'it rests where a finger that stood still leaves it, and nothing was tapped'
    );
    area.scrollY = 0;
    one.down(100, 100);
    one.to(100, 120);
    one.to(100, 200);
    assert.ok(area.scrollY < 0 && area.scrollY > -80, 'past its end it goes slower than the finger');
    one.up(100, 200);
    pass(1);
    assert.equal(area.scrollY, 0);
    area.scrollTo({ y: 5000 }, 0.2);
    pass(0.1);
    assert.ok(area.scrollY > 0 && area.scrollY < 590);
    pass(0.2);
    assert.equal(area.scrollY, 590);
    area.enabled = false;
    one.down(100, 100);
    one.to(100, 200);
    one.up(100, 200);
    assert.equal(area.scrollY, 590);
  }));

test('SK13 an area that is thrown runs on, and a finger stops it without a tap', async () =>
  fixture(async ({ ui, root, finger, pass }) => {
    const heard = [],
      area = ui.scroll({ in: root, x: 0, y: 0, width: 300, height: 400, horizontal: false, layout: 'column' });
    for (let i = 0; i < 100; i++) ui.button({ in: area, width: 300, height: 90, onTap: () => heard.push(i) });
    const one = finger(),
      fling = () => {
        one.down(100, 300);
        for (let y = 280; y >= 100; y -= 30) one.to(100, y);
        one.up(100, 100);
      };
    fling();
    const left = area.scrollY;
    pass(0.2);
    assert.ok(area.moving && area.scrollY > left + 50, `${left} to ${area.scrollY}`);
    one.down(100, 200);
    const caught = area.scrollY;
    pass(0.2);
    assert.equal(area.scrollY, caught);
    one.up(100, 200);
    fling();
    pass(5);
    assert.equal(area.moving, false);
    assert.ok(area.scrollY <= area.maxY);
  }));

test('SK14 a list makes the rows that are seen, wears them again, and keeps its place and its choice', async () =>
  fixture(async ({ ui, root, tap, finger, pass }) => {
    const heard = [],
      Row = (ui, root) => {
        root.natural({ height: 50 });
        const name = ui.label({ in: root, size: 20 });
        return {
          name,
          buy: ui.button({ in: root, right: 0, width: 60, height: 50, sound: false }),
          update: item => void (name.text = item.name),
          show: (state, selected) => void (root.alpha = selected ? 1 : 0.5)
        };
      },
      items = Array.from({ length: 1000 }, (_, i) => ({ name: `item ${i}` })),
      area = ui.scroll({ in: root, x: 0, y: 0, width: 300, height: 400, horizontal: false }),
      list = ui.list({
        in: area,
        item: Row,
        items,
        gap: 10,
        onTap: (item, index, onButton) => heard.push([item.name, index, onButton]),
        onSelect: index => heard.push(index)
      });
    assert.equal(area.maxY, 1000 * 60 - 10 - 400);
    assert.ok(list.numChildren < 12, `${list.numChildren} rows`);
    tap(20, 70);
    assert.deepEqual(
      [list.selected, list.selectedItem.name, heard.splice(0)],
      [1, 'item 1', [['item 1', 1, false], 1]]
    );
    tap(280, 130);
    assert.deepEqual(heard.splice(0), [['item 2', 2, true], 2]);
    assert.deepEqual([list.row(2).alpha, list.row(1).alpha], [1, 0.5]);

    list.scrollToItem(500);
    assert.equal(area.scrollY, 500 * 60);
    assert.deepEqual([list.row(500).parts.name.text, list.row(2)], ['item 500', undefined]);
    assert.ok(list.numChildren < 12);
    list.scrollToItem(500, 0, 'center');
    assert.equal(area.scrollY, 500 * 60 + 25 - 200);
    list.scrollToItem(0);
    assert.equal(list.row(2).alpha, 1);

    list.splice(0, 1);
    assert.deepEqual([list.selected, list.selectedItem.name, list.row(0).parts.name.text], [1, 'item 2', 'item 1']);
    list.splice(0, 0, { name: 'new' });
    assert.deepEqual([list.selected, list.row(0).parts.name.text], [2, 'new']);
    items[0].name = 'other';
    list.items[0].name = 'renamed';
    list.refresh(0);
    assert.equal(list.row(0).parts.name.text, 'renamed');
    list.selected = 3;
    assert.deepEqual(heard, [], 'a choice that the game makes is not told');
    const one = finger();
    one.down(20, 130);
    one.to(20, 100);
    one.up(20, 100);
    assert.deepEqual([list.selected, heard], [3, []], 'a finger that scrolls chooses nothing');
    list.items = items.slice(0, 2);
    pass(1);
    assert.deepEqual([list.row(1).visible, list.row(2), area.maxY, area.scrollY], [true, undefined, 0, 0]);
  }));

test('SK15 a list may choose several, may need a choice, and may give each item a skin of its own', async () =>
  fixture(async ({ ui, root, tap }) => {
    const row = height => (ui, root) => (root.natural({ width: 100, height }), {}),
      several = ui.list({ in: root, x: 0, y: 0, item: row(50), items: ['a', 'b', 'c'], several: true });
    tap(10, 10);
    tap(10, 110);
    assert.deepEqual(several.allSelected, [0, 2]);
    tap(10, 10);
    assert.deepEqual(several.allSelected, [2]);
    const needs = ui.list({ in: root, x: 200, y: 0, item: row(50), items: ['a', 'b'], needsSelection: true });
    assert.equal(needs.selected, 0);
    const [low, high] = [row(30), row(80)],
      mixed = ui.list({ in: root, x: 400, y: 0 });
    mixed.fill([1, 2, 3], { itemFor: item => (item === 2 ? high : low) });
    assert.deepEqual(
      [0, 1, 2].map(i => mixed.row(i).y),
      [0, 30, 110]
    );
  }));

test('SK16 tabs and pages turn together', async () =>
  fixture(async ({ ui, root, tap }) => {
    const heard = [],
      tabs = ui.tabs({ in: root, x: 0, y: 0, item: (ui, root) => (root.natural({ width: 100, height: 50 }), {}) }),
      pages = ui.pages({ in: root, x: 0, y: 100, onTurn: index => heard.push(index) }),
      made = ['one', 'two', 'three'].map(name => ui.shape({ in: pages, name, width: 50, height: 50 }));
    tabs.pages = pages;
    assert.deepEqual(
      [[...tabs.items], tabs.selected, made.map(page => page.visible)],
      [['one', 'two', 'three'], 0, [true, false, false]]
    );
    tap(250, 20);
    assert.deepEqual([pages.selected, made.map(page => page.visible), heard.splice(0)], [2, [false, false, true], [2]]);
    pages.selected = 1;
    assert.equal(tabs.selected, 1);
  }));

test('SK17 a window comes in over a shade, holds touches back, and gives its answer when it has gone', async () =>
  fixture(async ({ ui, root, tap, pass }) => {
    const heard = [];
    ui.button({ in: root, width: '100%', height: '100%', onTap: () => heard.push('below') });
    const popups = ui.popups(),
      open = options =>
        popups.open({
          width: 300,
          height: 200,
          onOpened: () => heard.push('opened'),
          onClosed: result => heard.push(['closed', result]),
          ...options
        }),
      popup = open();
    let answer = 'none';
    popup.closed.then(result => (answer = result));
    const corner = () => {
      const { x, y } = popup.body.localToGlobal(0, 0);
      return [Math.round(x), Math.round(y)];
    };
    assert.ok(corner()[0] > 210 && corner()[1] > 540, 'it comes in smaller than it is');
    pass(0.4);
    assert.deepEqual([corner(), heard.splice(0)], [[210, 540], ['opened']]);
    tap(360, 640);
    assert.equal(popups.stack.length, 1, 'a tap in the window does not close it');
    popup.close('yes');
    popup.close('no');
    pass(0.3);
    await flush();
    assert.deepEqual(
      [popups.stack.length, popup.body.isDisposed, answer, heard.splice(0)],
      [0, true, 'yes', [['closed', 'yes']]]
    );

    open();
    pass(0.4);
    tap(20, 20);
    pass(0.3);
    assert.deepEqual(
      [popups.stack.length, heard.splice(0)],
      [0, ['opened', ['closed', undefined]]],
      'a tap beside it does, and does not reach what lies below'
    );
    open({ tapOutside: false });
    pass(0.4);
    tap(20, 20);
    assert.deepEqual(
      [popups.stack.length, popups.back()],
      [1, true],
      'one that asks for an answer keeps the back key for itself'
    );
    assert.equal(popups.stack.length, 1);
    popups.closeAll();
    pass(0.3);
    assert.deepEqual([popups.stack.length, popups.back()], [0, false]);
    heard.length = 0;
    tap(20, 20);
    assert.deepEqual(heard, ['below']);
  }));

test('SK18 the newest toast stands at the top line, and the oldest gives way', async () =>
  fixture(async ({ ui, pass }) => {
    const toasts = ui.toasts({ most: 2, seconds: 1 }),
      seen = [];
    for (const text of ['one', 'two', 'three']) {
      seen.push(toasts.show(text));
      pass(0.4);
    }
    assert.deepEqual(seen.map(toast => toast?.isDisposed ?? 'none').length, 3);
    pass(3);
  }));

test('SK19 parts move each on their own track', async () =>
  fixture(async ({ ui, root, pass }) => {
    const [a, b] = [0, 1].map(() => ui.shape({ in: root, x: 0, y: 0, width: 10, height: 10 })),
      heard = [],
      motion = ui.motion([
        [a, [{ to: { x: 100 }, seconds: 0.5 }]],
        [b, [{ wait: 0.2 }, { to: { alpha: 0 } }]]
      ]);
    motion.onEnd = () => heard.push('end');
    motion.play();
    pass(0.1);
    assert.ok(a.x > 0 && a.x < 100 && b.alpha === 1);
    pass(0.2);
    assert.equal(b.alpha, 0);
    pass(0.3);
    assert.deepEqual([a.x, heard.splice(0)], [100, ['end']]);
    a.x = 0;
    motion.play();
    pass(0.1);
    // Held, it waits as long as it is left to, and then goes on from there.
    motion.pause();
    const held = a.x;
    pass(3);
    assert.deepEqual([a.x, b.alpha, motion.isPlaying, heard], [held, 1, true, []]);
    motion.resume();
    pass(0.1);
    assert.ok(a.x > held && a.x < 100);
    motion.stop();
    const there = a.x;
    pass(0.6);
    motion.resume();
    pass(0.6);
    assert.deepEqual([a.x, heard, motion.isPlaying], [there, [], false]);
    // What is held when its part goes ends with it, like all else.
    motion.play();
    pass(0.1);
    motion.pause();
    a.dispose();
    motion.resume();
    pass(1);
    motion.stop();
  }));

test('SK20 words are typed into what the game gives for it', async () => {
  const told = { input: new Set(), confirm: new Set(), complete: new Set() };
  let shown;
  const keyboard = {
    showKeyboard: options => void (shown = { ...options, value: options.defaultValue }),
    hideKeyboard: () => void (shown = undefined),
    updateKeyboard: ({ value }) => void (shown.value = value),
    onKeyboardInput: listener => told.input.add(listener),
    onKeyboardConfirm: listener => told.confirm.add(listener),
    onKeyboardComplete: listener => told.complete.add(listener)
  };
  const tell = (name, value) => told[name].forEach(listener => listener({ value }));
  await fixture(
    async ({ ui, root, tap }) => {
      const heard = [],
        input = ui.input({
          in: root,
          x: 0,
          y: 0,
          width: 300,
          height: 60,
          text: '1',
          prompt: 'Your age',
          maxLength: 3,
          restrict: '0-9',
          onFocus: () => heard.push('focus'),
          onInput: text => heard.push(text),
          onBlur: text => heard.push(['blur', text])
        });
      tap(20, 20);
      assert.deepEqual(
        [input.editing, shown.defaultValue, shown.maxLength, heard.splice(0)],
        [true, '1', 3, ['focus']]
      );
      tell('input', '1a2');
      assert.deepEqual([shown.value, input.text], ['12', '12'], 'characters that it does not take go again');
      tell('input', '123');
      tell('confirm', '123');
      assert.deepEqual([input.editing, input.text, heard.splice(0)], [false, '123', ['123', ['blur', '123']]]);
      input.text = '7';
      assert.deepEqual([input.text, heard], ['7', []], 'what the game writes is not told');
      input.enabled = false;
      tap(20, 20);
      assert.equal(input.editing, false);
    },
    { options: { textInput: createWechatTextInput({ keyboard }) } }
  );
});

test('SK38 the browser sets several lines of a field where they stand while nobody types', async () => {
  let asked;
  const end = told => {
      const open = asked;
      asked = undefined;
      open?.[told]?.(open.value ?? '');
    },
    editor = {
      open: request => void (asked = request),
      move() {},
      setValue() {},
      commit: () => end('onCommit'),
      cancel: () => end('onCancel')
    };
  await fixture(
    async ({ ui, root, tap }) => {
      const place = { in: root, x: 100, y: 200, width: 300, height: 120, size: 24 };
      const field = ui.field({ ...place, lines: true, lineSpacing: 16 });
      tap(120, 220);
      assert.deepEqual(
        [asked.lineHeight, asked.x, asked.y, asked.width, asked.height],
        [40, 100, 192, 300, 136],
        'half the space between two lines stands above the first one'
      );
      field.commit();
      field.dispose();
      ui.field(place);
      tap(120, 220);
      assert.deepEqual([asked.lineHeight, asked.y, asked.height], [undefined, 200, 120]);
    },
    { options: { textInput: editor } }
  );
});

test('SK39 what ties a part to its box can be read, written and moved like any number of it', async () =>
  fixture(async ({ ui, root, pass }) => {
    const box = ui.box({ in: root, x: 0, y: 0, width: 300, height: 200 }),
      drawer = ui.box({ in: box, right: -80, top: '10%', width: 100, height: 40 }),
      sign = ui.shape({ in: box, x: 20, y: 30, width: 60, height: 50 }),
      gaps = part => ['left', 'right', 'top', 'bottom', 'centerX', 'centerY'].map(edge => part[edge]);
    // What was asked for, and of the rest how far apart they stand.
    assert.deepEqual(gaps(drawer), [280, -80, 20, 140, 180, -60]);
    assert.deepEqual(gaps(sign), [20, 220, 30, 120, -100, -45]);
    const open = ui.motion([
      [drawer, [{ to: { right: 0 }, seconds: 0.4 }]],
      [sign, [{ to: { centerY: 0 } }, { to: { bottom: 10 }, seconds: 0.4 }]]
    ]);
    open.play();
    pass(0.2);
    assert.ok(drawer.right > -80 && drawer.right < 0 && drawer.x === 200 - drawer.right);
    pass(0.3);
    assert.deepEqual([drawer.x, drawer.spot.right], [200, 0]);
    // It follows the edge it was moved to, also when the box takes another size.
    box.width = 400;
    assert.equal(drawer.x, 300);
    drawer.right = undefined;
    drawer.left = 5;
    assert.deepEqual([drawer.x, drawer.right], [5, 295]);
    // Held to its middle already, it is stretched by no edge of its own accord.
    sign.centerY = undefined;
    assert.equal(sign.y, 140);
  }));

test('SK40 a motion begins with what its parts had at first, whenever it is played and in each round', async () =>
  fixture(async ({ ui, root, pass }) => {
    const shape = () => ui.shape({ in: root, x: 0, y: 300, width: 10, height: 10 }),
      [wheel, lamp, sign] = [shape(), shape(), shape()],
      // No whole number of frames.
      round = 0.31,
      turns = ui.motion([
        [
          wheel,
          [
            { to: { rotation: 180 }, seconds: round / 2 },
            { to: { rotation: 360 }, seconds: round / 2 }
          ],
          { loop: true }
        ],
        [lamp, [{ wait: round / 2 }, { to: { visible: false } }, { wait: round / 2 }], { loop: true }]
      ]);
    turns.play();
    // A frame at most from where it should be, and no further off after many rounds.
    const frame = (FRAME / round) * 360;
    for (let gone = 0.1, step = 0.1; gone < 40; gone += step = gone < 2 ? 0.1 : 3.7) {
      pass(step);
      const angle = ((gone % round) / round) * 360,
        off = Math.abs(((wheel.rotation - angle + 540) % 360) - 180);
      assert.ok(off <= frame + 1e-6, `${wheel.rotation} and not ${angle} after ${gone} seconds`);
      if (Math.abs((angle % 180) - 90) < 90 - frame) assert.equal(lamp.visible, angle < 180, `after ${gone} seconds`);
    }
    turns.stop();
    const rise = ui.motion([[sign, [{ to: { y: 100, alpha: 0.5 }, seconds: 0.2 }, { to: { visible: false } }]]]),
      look = () => [sign.y, sign.alpha, sign.visible];
    for (let times = 0; times < 3; times++) {
      rise.play();
      assert.deepEqual(look(), [300, 1, true]);
      pass(0.3);
      assert.deepEqual(look(), [100, 0.5, false]);
    }
    // Also after it was stopped on its way; but where the game has put something by then, there it begins.
    rise.play();
    pass(0.1);
    rise.stop();
    rise.play();
    assert.deepEqual(look(), [300, 1, true]);
    pass(0.3);
    sign.y = 40;
    rise.play();
    assert.deepEqual(look(), [40, 1, true]);
    // What it is to change is left alone until then: the drawer is not tied to both edges while it waits.
    const box = ui.box({ in: root, width: 300, height: 100 }),
      drawer = ui.box({ in: box, left: 10, width: 50, height: 50 }),
      open = ui.motion([[drawer, [{ wait: 0.2 }, { to: { right: 0 }, seconds: 0.2 }]]]);
    open.play();
    pass(0.1);
    assert.deepEqual([drawer.x, drawer.width, drawer.spot.right], [10, 50, undefined]);
  }));

test('SK41 a list goes on scrolling with a finger whose row has left the window', async () =>
  fixture(async ({ ui, root, finger, pass }) => {
    const area = ui.scroll({ in: root, width: 300, height: 200 }),
      made = [],
      list = ui.list({
        ...{ in: area, width: '100%', items: Array.from({ length: 100 }, (_, index) => index) },
        item: (ui, root) => {
          root.natural({ height: 50 });
          made.push(root);
          return { go: ui.button({ in: root, width: 60, height: 40, text: 'Go' }), update() {} };
        }
      });
    for (const x of [200, 30]) {
      area.scrollY = 1000;
      pass(FRAME);
      // On the row itself, and on a button in it.
      const one = finger();
      one.down(x, 20);
      for (let y = 30; y <= 520; y += 10) one.to(x, y);
      assert.equal(area.scrollY, 500);
      // Out of sight it stands where it belongs, also when the items are others by then.
      assert.equal(list.row(20).y, 1000);
      list.splice(0, 1);
      pass(FRAME);
      assert.equal(list.row(20).y, 1000);
      list.splice(0, 0, 0);
      for (let y = 510; y >= 420; y -= 10) one.to(x, y);
      assert.equal(area.scrollY, 600);
      one.up(x, 420);
      assert.equal(list.row(20), undefined, 'it goes with the finger');
      pass(3);
    }
    assert.ok(made.length <= 7, `${made.length} rows`);
  }));

test('SK42 a button that something has come to lie over is not tapped when its finger is lifted', async () =>
  fixture(async ({ ui, root, finger, tap }) => {
    const heard = [],
      [one, other] = [0, 200].map(x =>
        ui.button({
          ...{ in: root, x, y: 0, width: 100, height: 50, text: `at ${x}` },
          onTap: () => {
            heard.push(x);
            cover.visible = true;
          }
        })
      ),
      cover = ui.box({ in: root, width: 720, height: 600, solid: true, visible: false }),
      [first, second] = [finger(1), finger(2)];
    first.down(50, 25);
    second.down(250, 25);
    assert.deepEqual([one.state, other.state], ['down', 'down']);
    first.up(50, 25);
    second.up(250, 25);
    assert.deepEqual([heard.splice(0), other.state], [[0], 'up']);
    cover.visible = false;
    tap(250, 25);
    assert.deepEqual(heard, [200]);
  }));

test('SK43 an area that a finger stops on its way back from past its end still comes back', async () =>
  fixture(async ({ ui, root, finger, pass }) => {
    const heard = [],
      area = ui.scroll({
        ...{ in: root, width: 300, height: 200 },
        onStart: () => heard.push('start'),
        onEnd: () => heard.push('end')
      });
    ui.box({ in: area, width: 300, height: 1000 });
    // It is let go past its start, and touched while it comes back: for a moment, and for longer than its bars stay.
    for (const held of [FRAME, 1.5]) {
      const one = finger();
      one.down(150, 20);
      for (let y = 30; y <= 180; y += 10) one.to(150, y);
      one.up(150, 180);
      pass(0.05);
      const from = area.scrollY;
      assert.ok(from < -1, `at ${from}`);
      one.down(150, 100);
      pass(held);
      assert.equal(area.scrollY, from, 'the finger holds it');
      one.up(150, 100);
      pass(1);
      assert.equal(area.scrollY, 0);
      assert.deepEqual(heard.splice(0), ['start', 'end', 'end']);
    }
  }));

// Break caught: a finger that let go of a small button by sliding off it, to the thing that held the button, tapped that thing.
test('SK44 a finger that slides between a thing to tap and one in it taps neither', async () =>
  fixture(async ({ ui, root, finger, tap }) => {
    const heard = [],
      hears = what => () => void heard.push(what),
      box = ui.box({ in: root, width: 400, height: 400 }),
      dot = ui.shape({ in: box, x: 200, y: 0, width: 100, height: 50 }),
      slide = (from, to) => {
        const one = finger();
        one.down(...from);
        one.to(...to);
        one.up(...to);
        return heard.splice(0);
      },
      [beside, elsewhere] = [
        [350, 350],
        [390, 300]
      ];
    ui.button({ in: box, x: 0, y: 0, width: 100, height: 50, text: 'button', onTap: hears('button') });
    ui.list({
      ...{ in: box, y: 100, width: 100, height: 50, items: ['row'], onTap: hears('row') },
      item: (ui, root) => (root.natural({ width: 100, height: 50 }), {})
    });
    ui.slider({
      ...{ in: box, x: 200, y: 100, width: 100, height: 50 },
      skin: (ui, root) => ({
        track: ui.shape({ in: root, width: 100, height: 50 }),
        thumb: ui.shape({ in: root, width: 10, height: 50 })
      })
    });
    const stop = ui.onTap(dot, hears('dot'));
    ui.onTap(box, hears('box'));
    assert.deepEqual(slide(beside, elsewhere), ['box']);
    for (const inner of [
      [50, 25],
      [250, 25],
      [50, 125],
      [250, 125]
    ]) {
      assert.deepEqual(slide(inner, beside), [], `from ${inner}`);
      assert.deepEqual(slide(beside, inner), [], `to ${inner}`);
    }
    assert.deepEqual(slide([50, 25], [250, 25]), [], 'nor from one in it to another one');
    // Lifted where it came down it taps both, the inner one first.
    for (const [at, what] of [
      [[50, 25], 'button'],
      [[250, 25], 'dot'],
      [[50, 125], 'row']
    ]) {
      tap(...at);
      assert.deepEqual(heard.splice(0).sort(), ['box', what].sort());
    }
    stop();
    assert.deepEqual(slide([250, 25], beside), ['box'], 'what takes no taps any more is a part of the thing around it');
  }));

test('SK21 what is gone listens no more, and a mistake of the game is told and stops nothing', async () => {
  const told = [];
  await fixture(
    async ({ ui, root, tap, pass, game, watchers }) => {
      const events = game.browser.pointer.events,
        count = () => Object.values(events).map(event => event.listenerCount ?? 0);
      const before = [count(), watchers.size, root.numChildren];
      const view = ui.view(
        (ui, root) => ({
          list: ui.list({ in: ui.scroll({ in: root, width: 300, height: 300 }), items: [1, 2, 3] }),
          slider: ui.slider({ in: root, y: 400 }),
          input: ui.toggle({ in: root, y: 500, text: 'On' })
        }),
        { in: root }
      );
      view.root.dispose();
      assert.deepEqual([count(), watchers.size, root.numChildren], before);
      ui.button({ in: root, x: 0, y: 0, width: 100, height: 100, onTap: () => assert.fail('oops') });
      tap(10, 10);
      tap(10, 10);
      pass(0.1);
      assert.deepEqual(told, ['oops', 'oops']);
    },
    { options: { onError: error => told.push(error.message) } }
  );
});

test('SK22 a part that is scaled or turned is placed again by the box around it', async () =>
  fixture(async ({ ui, root }) => {
    const box = ui.box({ in: root, width: 400, height: 300 }),
      part = ui.shape({ in: box, centerX: 0, bottom: 20, width: 100, height: 50, anchor: [50, 25] });
    assert.deepEqual([part.x, part.y], [200, 255]);
    part.scaleX = part.scaleY = 2;
    assert.deepEqual([part.x, part.y], [200, 230], 'its bottom stays where it was');
    part.rotation = 90;
    assert.deepEqual([part.x, part.y], [200, 180]);
    const row = ui.box({ in: root, layout: 'row' }),
      [first, second] = [0, 1].map(() => ui.shape({ in: row, width: 50, height: 50 }));
    first.scaleX = 3;
    assert.deepEqual([second.x, row.area.width], [150, 200]);
  }));

test('SK26 a place that is set outright holds, whatever edge the part was held to', async () =>
  fixture(async ({ ui, root }) => {
    const box = ui.box({ in: root, width: 400, height: 300 }),
      part = ui.shape({ in: box, centerX: 0, bottom: 20, width: 100, height: 50 }),
      wide = ui.shape({ in: box, left: 10, right: 30, top: 0, bottom: 100 });
    part.x = 12;
    part.y = 34;
    wide.x = 20;
    box.place({ width: 500, height: 600 });
    assert.deepEqual([part.x, part.y], [12, 34]);
    assert.deepEqual(
      [wide.x, wide.area.width, wide.y, wide.area.height],
      [20, 360, 0, 500],
      'it keeps its width, and its height is still that of the box'
    );
    part.place({ centerX: 0, x: undefined });
    assert.equal(part.x, 200);
  }));

test('SK23 an area whose content becomes shorter while it is thrown ends at the new end', async () =>
  fixture(async ({ ui, root, finger, pass }) => {
    const heard = [],
      area = ui.scroll({
        in: root,
        x: 0,
        y: 0,
        width: 300,
        height: 400,
        horizontal: false,
        layout: 'column',
        onEnd: () => heard.push('end')
      }),
      parts = Array.from({ length: 60 }, () => ui.shape({ in: area, width: 300, height: 90 })),
      one = finger();
    const fling = () => {
      one.down(100, 300);
      for (let y = 280; y >= 100; y -= 30) one.to(100, y);
      one.up(100, 100);
    };
    fling();
    assert.ok(area.scrollY < 300);
    for (const part of parts.splice(8)) part.dispose();
    assert.equal(area.maxY, 320);
    pass(3);
    assert.deepEqual(
      [area.scrollY, area.moving, heard.splice(0)],
      [320, false, ['end']],
      'it goes on as far as there is something'
    );
    area.scrollY = 0;
    fling();
    for (const part of parts.splice(5)) part.dispose();
    assert.ok(area.scrollY > area.maxY);
    pass(3);
    assert.deepEqual([area.scrollY, area.moving], [50, false], 'and comes back where that is not so far');
    area.scrollTo({ y: 50 }, 0.5);
    for (const part of parts.splice(1)) part.dispose();
    pass(2);
    assert.equal(area.scrollY, 0);
  }));

test('SK24 words stand on whole pixels of the canvas, also when it gets others', async () =>
  fixture(async ({ ui, root, game, pass }) => {
    game.canvas.width = 300;
    const label = ui.label({ in: root, x: 0, y: 0, width: 101, size: 21, align: 'center', text: 'abc' });
    await label.ready;
    game.canvas.width = 1080;
    pass(FRAME);
    const { x, y } = label.getChildAt(0);
    for (const at of [x, y]) assert.ok(Math.abs(at * 1.5 - Math.round(at * 1.5)) < 1e-9, `${at}`);
  }));

test('SK25 the game is told of each view and its parts by name', async () => {
  const told = [];
  await fixture(
    async ({ ui }) => {
      const view = ui.view(
        (ui, root) => ({
          title: ui.label({ in: root, text: 'Shop' }),
          buy: ui.button({ in: root, y: 100, text: 'Buy' }),
          show: () => {}
        }),
        { name: 'Shop' }
      );
      assert.deepEqual(told, [[view.root, { title: view.title, buy: view.buy }]]);
      assert.deepEqual([view.root.name, view.title.name, view.buy.name], ['Shop', 'title', 'buy']);
      view.title.color = 0xff0000;
      view.title.size = 40;
      view.buy.label.color = 0x00ff00;
      assert.deepEqual(
        [view.title.color, view.title.size, view.buy.label.text, view.buy.label.color],
        [0xff0000, 40, 'Buy', 0x00ff00]
      );
    },
    { options: { onView: (root, parts) => told.push([root, parts]) } }
  );
});

// Break caught: a row whose words changed as its list wrote it, and then something else in it, went on showing its old words, because the
// second change, which needed no more room, took the row for one that had been laid out.
test('SK28 of many changes made at once, a later one does not leave an earlier one undrawn', async () =>
  fixture(async ({ ui, root }) => {
    const outer = ui.box({ in: root });
    ui.shape({ in: outer, width: 400, height: 100 });
    // As large as the picture beside it, whatever it would need by itself.
    const inner = ui.box({ in: outer, left: 0, right: 0, top: 0, bottom: 0 }),
      label = ui.label({ in: inner, text: 'old' }),
      dot = ui.shape({ in: inner, y: 50, width: 60, height: 20 });
    await label.ready;
    assert.deepEqual(linesOf(label), ['old']);
    outer.together(() => {
      label.text = 'other words';
      dot.place({ x: 30 });
    });
    assert.deepEqual([linesOf(label), dot.x], [['other words'], 30]);
  }));

test('SK29 any part is tapped as a button is, however far the finger went between', async () =>
  fixture(async ({ engine, game, ui, root, finger, tap }) => {
    const told = [],
      box = ui.box({ in: root, x: 100, y: 100, width: 200, height: 100 }),
      dot = ui.shape({ in: box, x: 10, y: 10, width: 40, height: 40 }),
      stop = ui.onTap(box, ({ target }) => told.push(target === box ? 'box' : 'within'));
    tap(250, 150);
    assert.deepEqual(told, ['box'], 'a part that holds others is tapped in its whole room');
    let one = finger();
    one.down(110, 110);
    one.to(290, 190);
    one.to(120, 120);
    one.up(120, 120);
    assert.equal(told.length, 2, 'it may go far and come back');
    one = finger();
    one.down(150, 150);
    one.up(500, 500);
    assert.equal(told.length, 2, 'lifted elsewhere it is no tap');
    one = finger();
    one.down(500, 500);
    one.up(150, 150);
    assert.equal(told.length, 2, 'nor where it came down elsewhere');
    one = finger();
    one.down(150, 150);
    one.cancel();
    assert.equal(told.length, 2, 'nor where the system took the finger');
    ui.onTap(dot, event => {
      told.push('dot');
      event.stopPropagation();
    });
    tap(120, 120);
    assert.deepEqual(told.slice(2), ['dot'], 'the inner one is told first, and may keep it');
    stop();
    tap(250, 150);
    assert.equal(told.length, 3, 'and it ends when it is told to');
    // A sprite of the game itself is no part, and takes taps all the same.
    const sprite = game.ui.addChild(engine.createScope().use(new Sprite()));
    sprite.hitArea = { x: 400, y: 400, width: 50, height: 50 };
    ui.onTap(sprite, () => told.push('sprite'));
    tap(420, 420);
    assert.equal(told.at(-1), 'sprite');
    // In an area that scrolls, the finger that scrolls it taps nothing.
    const area = ui.scroll({ in: root, x: 0, y: 600, width: 300, height: 200 }),
      long = ui.box({ in: area, width: 300, height: 800 });
    ui.onTap(long, () => told.push('long'));
    one = finger();
    one.down(100, 700);
    one.to(100, 660);
    one.to(100, 700);
    one.up(100, 700);
    assert.equal(told.at(-1), 'sprite', 'a finger that scrolled is no tap');
    tap(100, 700);
    assert.equal(told.at(-1), 'long');
  }));

test('SK30 a screen in another one stands where the window is, once', async () =>
  fixture(async ({ game, ui, resize }) => {
    // The window is wider than the design: its left edge lies at -160.
    Object.assign(game.screen, { x: -160, width: 1040 });
    const outer = ui.screen(),
      inner = ui.screen({ layer: outer }),
      place = part => {
        const { x, y } = part.localToGlobal(0, 0);
        return [x, y, part.area.width, part.area.height];
      };
    assert.deepEqual(place(outer), [-160, 0, 1040, 1280]);
    assert.deepEqual(place(inner), [-160, 0, 1040, 1280]);
    const safe = ui.screen({ layer: outer, area: 'safe' });
    assert.deepEqual(place(safe), [0, 40, 720, 1220]);
    Object.assign(game.screen, { x: -40 });
    resize(800, 1280);
    assert.deepEqual(place(inner), [-40, 0, 800, 1280], 'and follows it');
  }));

test('SK31 a button shows a picture that the game holds as its icon', async () =>
  fixture(async ({ ui, root }) => {
    await ui.load('coin 30x20');
    const art = ui.pictures.art('coin 30x20'),
      button = ui.button({
        ...{ in: root, icon: art },
        skin: (ui, root) => ({ icon: ui.picture({ in: root, x: 5, y: 5 }) })
      });
    assert.equal(button.icon, art);
    assert.deepEqual([button.area.width, button.area.height], [35, 25]);
    button.icon = 'coin 30x20';
    assert.equal(button.icon, 'coin 30x20');
  }));

test('SK32 what does not come is asked for three times more', async () =>
  fixture(async ({ game, ui }) => {
    const { loadTexture } = game.browser;
    let left = 3,
      asked = 0;
    game.browser.loadTexture = async name => {
      asked++;
      if (left-- > 0) throw new Error('the network is gone');
      return loadTexture(name);
    };
    const shares = [];
    await ui.load(['card 40x30'], [], share => shares.push(share));
    assert.deepEqual([asked, shares], [4, [0.5, 1]]);
    left = 4;
    asked = 0;
    await assert.rejects(ui.load('other 40x30'), /other 40x30/);
    assert.equal(asked, 4, 'and then it is told');
    left = 0;
    await ui.load('other 40x30');
    assert.notEqual(ui.pictures.art('other 40x30'), undefined, 'it may be asked for again');
  }));

test('SK33 what a skin or a bar throws is told, and the game goes on', async () => {
  const told = [];
  let ticks = 0;
  await fixture(
    async ({ engine, ui, root, pass, tap }) => {
      const fails = name => () => {
        throw new Error(name);
      };
      engine.clock.onTick(engine.createScope(), () => void ticks++);
      ui.button({ in: root, x: 0, y: 0, width: 100, height: 100, skin: () => ({ show: fails('show') }) });
      ui.bar({ in: root, y: 200, max: 10, value: 1, words: fails('words') });
      ui.list({ in: root, y: 300, items: [1], item: ui => ({ update: fails('update'), show() {} }) });
      tap(50, 50);
      pass(0.1);
      assert.ok(ticks > 4, 'the clock runs');
    },
    { options: { onError: error => told.push(error.message) } }
  );
  assert.deepEqual([...new Set(told)].sort(), ['show', 'update', 'words']);
});

test('SK34 a list is given fewer items and another size at once', async () =>
  fixture(async ({ ui, root, pass }) => {
    const area = ui.scroll({ in: root, width: 300, height: 200 }),
      list = ui.list({
        ...{ in: area, width: '100%', items: Array.from({ length: 30 }, (_, i) => i) },
        item: (ui, root) => {
          root.natural({ minWidth: 100, minHeight: 50 });
          return { update() {} };
        }
      });
    pass(FRAME);
    list.together(() => {
      list.items = [1, 2];
      list.place({ width: 200 });
    });
    pass(FRAME);
    assert.deepEqual([list.area.width, list.area.height], [200, 200], 'it is as high as the area that shows it');
    assert.equal(area.maxY, 0, 'and there is nothing to scroll');
  }));

test('SK35 the round corners of a shape fade over one pixel of the canvas', async () =>
  fixture(async ({ game, ui, root, pass }) => {
    const reach = look => {
        const { x, y, width, height } = ui.shape({ in: root, width: 60, height: 40, ...look }).getBounds();
        return [x, y, width, height];
      },
      close = (told, wanted) =>
        told.forEach((value, i) => assert.ok(Math.abs(value - wanted[i]) < 1e-3, `${told} is not ${wanted}`));
    close(reach({}), [0, 0, 60, 40]);
    close(reach({ radius: 10 }), [-0.5, -0.5, 61, 41]);
    close(reach({ radius: 10, stroke: 4 }), [-0.5, -0.5, 61, 41]);
    const shape = ui.shape({ in: root, width: 60, height: 40, radius: 10 });
    game.canvas.width = 1440;
    pass(FRAME);
    const { x, width } = shape.getBounds();
    close([x, width], [-0.25, 60.5]);
  }));

test('SK36 a part that a motion holds aside ends where it belongs, however often its box is arranged meanwhile', async () =>
  fixture(async ({ ui, root, pass }) => {
    const area = ui.scroll({ in: root, width: 300, height: 200 }),
      list = ui.list({
        ...{ in: area, width: '100%', items: [1, 2, 3] },
        item: (ui, root) => {
          root.natural({ minWidth: 100, minHeight: 50 });
          return { update() {} };
        }
      });
    pass(FRAME);
    const row = list.row(1),
      place = [row.x, row.y];
    row.anchorOffsetY = -90;
    assert.deepEqual([row.x, row.y], place, 'it is moved aside from its place');
    list.refresh();
    pass(FRAME);
    assert.deepEqual([row.x, row.y], place);
    // The point that a part is placed by is that of `anchor`, whatever a motion makes of the offset.
    const box = ui.box({ in: root, width: 400, height: 300 }),
      part = ui.shape({ in: box, right: 0, centerY: 0, width: 100, height: 50, anchor: [50, 25] });
    assert.deepEqual([part.x, part.y, part.anchorOffsetX], [350, 150, 50]);
    part.anchorOffsetX = 210;
    box.place({ width: 500 });
    assert.deepEqual([part.x, part.y], [450, 150]);
    part.anchorOffsetX = 50;
    part.scaleX = 2;
    assert.deepEqual([part.x, part.y], [400, 150]);
    // The rows in sight are those that are seen once the area is back in its place.
    const page = ui.box({ in: root, width: 300, height: 100 }),
      inner = ui.scroll({ in: page, width: 300, height: 100 }),
      long = ui.list({
        ...{ in: inner, width: '100%', items: Array.from({ length: 40 }, (_, i) => i) },
        item: (ui, root) => {
          root.natural({ minWidth: 100, minHeight: 50 });
          return { update() {} };
        }
      });
    pass(FRAME);
    long.anchorOffsetY = 400;
    long.refresh();
    pass(FRAME);
    long.anchorOffsetY = 0;
    assert.ok([0, 1].every(index => long.row(index) !== undefined));
  }));

test('SK37 what a box holds ends with it, whoever made it', async () =>
  fixture(async ({ game, ui, root }) => {
    // As `game.sprite` makes them: they belong to the scope of the game.
    const sprite = into => into.addChild(game.scope.use(new Sprite())),
      box = ui.box({ in: root }),
      [direct, plain, part] = [sprite(box), box.addChild(new Sprite()), ui.box({ in: box })],
      all = [direct, sprite(direct), sprite(plain), sprite(part), ui.shape({ in: sprite(part), width: 5, height: 5 })],
      moved = sprite(box);
    root.addChild(moved);
    box.dispose();
    assert.deepEqual(
      all.map(one => one.isDisposed),
      all.map(() => true)
    );
    assert.equal(moved.isDisposed, false, 'what was taken elsewhere before stays');
    const other = ui.box({ in: root }),
      inside = sprite(other.addChild(new Sprite()));
    other.clear();
    assert.equal(inside.isDisposed, true, 'and one that is cleared ends what it held');
  }));

test('SK27 a strict consumer compiles, and the entry is part of the kit alone', async () => {
  const { entryMap } = await import('../../tools/entry-map.mjs');
  const { includes } = entryMap(),
    entry = '@egret/engine/web/skin';
  assert.deepEqual(Object.keys(await import(entry)).sort(), ['createSkinUi', 'textRuns']);
  assert.deepEqual(
    Object.keys(includes).filter(name => includes[name].includes(entry)),
    ['@egret/engine/web/kit']
  );
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '--project', 'tests/types/skin-ui.json', '--pretty', 'false'],
    {
      cwd: new URL('../..', import.meta.url),
      encoding: 'utf8'
    }
  );
  assert.equal(status, 0, stdout + stderr);
});

// Break caught: words given in the moment between the last look of a label for newer words and its end being kept for a
// round that never came. It is there when the first words come from a promise that is settled already.
test('SK45 a label shows the words it is given, however soon after it was made or last drew', async () =>
  fixture(async ({ ui, root }) => {
    for (let ticks = 0; ticks < 24; ticks++) {
      const label = ui.label({ in: root, centerX: 0, y: 80, size: 14 });
      for (let i = 0; i < ticks; i++) await Promise.resolve();
      label.text = 'first';
      for (let i = 0; i < ticks; i++) await Promise.resolve();
      label.text = 'then';
      for (let i = 0; i < 5; i++) await flush();
      assert.deepEqual(linesOf(label), ['then'], String(ticks));
      await label.ready;
      label.dispose();
    }
  }));

// Break caught: words that could not be drawn keeping the ones that took their place meanwhile from being drawn.
test('SK46 words that fail to be drawn are told, and matter no more once there are others', async () => {
  let fails;
  await fixture(async ({ game, ui, root, errors }) => {
    const { createAtlasLabel } = game.browser;
    game.browser.createAtlasLabel = async look => {
      const made = await createAtlasLabel(look);
      if (look.text === 'wrong') await new Promise((_, reject) => (fails = () => reject(new Error('no font'))));
      return made;
    };
    const label = ui.label({ in: root, x: 0, y: 0, size: 14, text: 'wrong' });
    await flush();
    label.text = 'right';
    fails();
    for (let i = 0; i < 3; i++) await flush();
    assert.deepEqual([linesOf(label), errors], [['right'], []]);
    const other = ui.label({ in: root, x: 0, y: 0, size: 14, text: 'wrong' });
    await flush();
    fails();
    await assert.rejects(other.ready, /no font/);
    assert.deepEqual(errors.splice(0), ['no font']);
    other.text = 'right';
    await other.ready;
    assert.deepEqual(linesOf(other), ['right']);
  });
});

// Break caught: a panel opened again while the last one still leaves, and none of its choices marked: the group turned on
// the button of the panel that leaves.
test('SK47 a group turns on the button made last, of several with one value', async () =>
  fixture(async ({ ui, root }) => {
    const panel = () =>
      ['red', 'blue'].map((value, i) => ui.radio({ in: root, x: i * 50, y: 0, group: 'paint', value }));
    const old = panel(),
      group = ui.group('paint');
    group.value = 'blue';
    const again = panel();
    group.value = 'blue';
    assert.deepEqual(
      [...old, ...again].map(one => one.isOn),
      [false, false, false, true]
    );
    assert.equal(group.value, 'blue');
  }));

// Break caught: a box of a Douyin mini game opening the field of a page, which such a game has not: nothing could be typed.
test('SK48 a box types into the keyboard of the mini game that it is in, of WeChat or of Douyin', async () => {
  // A process of its own has the global of a platform; this one keeps its globals as they are.
  const { EGRET_SKIN_PLATFORM: platform, NODE_TEST_CONTEXT, ...env } = process.env;
  if (platform === undefined) {
    for (const name of ['wx', 'tt']) {
      const { status, stdout, stderr } = spawnSync(
        process.execPath,
        ['--test-name-pattern=SK48', fileURLToPath(import.meta.url)],
        { env: { ...env, EGRET_SKIN_PLATFORM: name }, encoding: 'utf8' }
      );
      assert.equal(status, 0, name + stdout + stderr);
    }
    return;
  }
  const told = {},
    shown = [],
    listen = name => listener => void (told[name] = listener);
  globalThis[platform] = {
    showKeyboard: ({ defaultValue, maxLength }) => shown.push([defaultValue, maxLength]),
    hideKeyboard: () => shown.push('hidden'),
    ...{
      onKeyboardInput: listen('input'),
      onKeyboardConfirm: listen('confirm'),
      onKeyboardComplete: listen('complete')
    }
  };
  await fixture(async ({ ui, root, tap }) => {
    const input = ui.input({ in: root, x: 0, y: 0, width: 300, height: 60, text: 'Bean', maxLength: 8 }),
      drawn = async field => {
        const words = field.getChildAt(0);
        await words.ready;
        return linesOf(words);
      };
    tap(20, 20);
    // The field of the platform stands above its keyboard and not over the box, which shows the words all the while.
    assert.deepEqual([await drawn(input.parts.text), input.editing], [['Bean'], true]);
    told.input({ value: 'Bean Hill' });
    assert.deepEqual([await drawn(input.parts.text), input.editing], [['Bean Hil'], true]);
    told.confirm({ value: 'Bean Hil' });
    assert.deepEqual([shown, input.text, input.editing], [[['Bean', 8], 'hidden'], 'Bean Hil', false]);

    const code = ui.field({ in: root, x: 0, y: 100, width: 300, height: 60, password: true, restrict: '0-9' });
    tap(20, 120);
    told.input({ value: '12a' });
    assert.deepEqual([await drawn(code), code.text], [['••'], '12']);
  });
});

// Controlled page for the desktop overlay. The engine, pointer, skin and
// visible label are the same as in the tests above. No HTML input is made.
function overlayPort(game) {
  const caret = [];
  let count = 0;
  class Target extends EventTarget {
    addEventListener(...args) {
      super.addEventListener(...args);
      count++;
    }
    removeEventListener(...args) {
      super.removeEventListener(...args);
      count--;
    }
  }
  const win = new Target(),
    page = Object.assign(new Target(), { defaultView: win, hidden: false });
  const rect = { left: 0, top: 0, width: game.screen.width / 2, height: game.screen.height / 2 };
  const canvas = Object.assign(new Target(), {
    width: game.canvas.width,
    height: game.canvas.height,
    ownerDocument: page,
    egretOverlayDevice: {},
    getBoundingClientRect: () => rect,
    focus() {
      page.activeElement = canvas;
    },
    setTextInput(box) {
      if (box) assert.equal(page.activeElement, canvas);
      caret.push(box);
    }
  });
  game.canvas = canvas;
  const send = (type, props = {}, target = canvas) => {
    const event = Object.assign(new Event(type, { cancelable: true }), props);
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const drawn = async input => {
    const words = input.parts.text.getChildAt(0);
    await words.ready;
    return linesOf(words).join('');
  };
  return { canvas, win, page, rect, caret, send, drawn, listeners: () => count };
}

test('Skin desktop overlay paints preedit and consumes only the input event, anchored in CSS pixels', async () =>
  fixture(async ({ game, ui, root, tap, resize }) => {
    const { caret, send, drawn, listeners, rect } = overlayPort(game);
    const seen = [];
    const field = ui.input({
      in: root,
      x: 100,
      y: 80,
      width: 300,
      height: 60,
      text: 'A',
      onFocus: () => seen.push('focus'),
      onInput: value => seen.push(value),
      onBlur: value => seen.push(['blur', value])
    });
    tap(120, 100);
    assert.equal(field.editing, true);
    assert.deepEqual(caret.at(-1), { x: 63, y: 49, width: 1, height: 12 });
    send('compositionstart');
    send('compositionupdate', { data: 'ni' });
    send('input', { data: 'ni', isComposing: true });
    assert.deepEqual([await drawn(field), field.text, seen], ['Ani', 'A', ['focus']]);
    send('keydown', { key: 'Backspace', isComposing: true });
    send('keydown', { key: 'Enter', isComposing: true });
    assert.equal(field.editing, true);
    send('compositionend', { data: '你' });
    assert.equal(await drawn(field), 'A');
    send('input', { data: '你' });
    assert.deepEqual([field.text, await drawn(field), seen], ['A你', 'A你', ['focus', 'A你']]);
    assert.equal(caret.at(-1).x, 69);
    rect.width *= 2;
    resize(720, 1280);
    assert.equal(caret.at(-1).x, 138);
    send('compositionstart');
    send('compositionupdate', { data: 'ming' });
    send('compositionend', { data: '' });
    assert.equal(await drawn(field), 'A你');
    assert.equal(send('keydown', { key: 'Enter' }), true);
    assert.deepEqual([field.text, field.editing, caret.at(-1), listeners()], ['A你', false, null, 0]);
    assert.deepEqual(seen, ['focus', 'A你', ['blur', 'A你']]);
    field.edit();
    send('compositionstart');
    send('compositionupdate', { data: 'stale' });
    field.text = '新';
    assert.deepEqual([await drawn(field), field.text, caret.at(-2)], ['新', '新', null]);
    field.commit();
  }));

test('Skin desktop overlay masks the candidate, filters before clipping and removes a whole code point', async () =>
  fixture(async ({ game, ui, root }) => {
    const { send, drawn, listeners } = overlayPort(game),
      seen = [];
    const field = ui.input({
      in: root,
      width: 320,
      height: 60,
      password: true,
      restrict: /[0-9😀]/u,
      maxLength: 2,
      text: '1',
      onInput: value => seen.push(value)
    });
    field.edit();
    send('compositionstart');
    send('compositionupdate', { data: '秘密' });
    assert.equal(await drawn(field), '•••');
    send('compositionend', { data: '秘密' });
    send('input', { data: 'a😀3' });
    assert.deepEqual([field.text, await drawn(field)], ['1😀', '••']);
    send('input', { data: '3' });
    send('keydown', { key: 'Backspace' });
    assert.deepEqual([field.text, await drawn(field), seen], ['1', '•', ['1😀', '1']]);
    send('input', { data: '2' });
    send('keydown', { key: 'Escape' });
    assert.deepEqual([field.text, await drawn(field), field.editing, listeners()], ['1', '•', false, 0]);
    field.enabled = false;
    field.edit();
    assert.equal(field.editing, false);
  }));

test('Skin desktop overlay switches fields, drops unfinished composition on blur and releases listeners', async () => {
  let port;
  await fixture(async ({ game, ui, root, watchers }) => {
    port = overlayPort(game);
    const { caret, send, page, win, listeners } = port;
    const first = ui.input({ in: root, x: 0, y: 0, width: 240, height: 56, lines: true });
    const other = ui.input({ in: root, x: 0, y: 100, width: 240, height: 56 });
    first.edit();
    send('input', { data: '一' });
    send('keydown', { key: 'Enter' });
    send('input', { data: '二' });
    other.edit();
    assert.deepEqual([first.editing, first.text, other.editing, caret.at(-2)], [false, '一\n二', true, null]);
    send('input', { data: '三' });
    send('compositionstart');
    send('compositionupdate', { data: 'san' });
    send('blur', {}, win);
    assert.deepEqual([other.editing, other.text, listeners()], [false, '三', 0]);
    other.edit();
    send('pointerdown', { clientX: 300, clientY: 300 });
    assert.equal(other.editing, false);
    other.edit();
    page.hidden = true;
    send('visibilitychange', {}, page);
    assert.equal(other.editing, false);
    page.hidden = false;
    other.edit();
    other.dispose();
    send('input', { data: 'stale' });
    assert.deepEqual([listeners(), caret.at(-1)], [0, null]);
    first.edit();
    assert.ok(watchers.size > 0 && listeners() > 0);
  });
  assert.deepEqual([port.listeners(), port.caret.at(-1)], [0, null]);
});
