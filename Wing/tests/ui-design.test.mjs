// SPDX-License-Identifier: Apache-2.0
// How a game's screens lead their player. A screen of a game Wing made looked finished and still left the player to
// guess: the button to press next no brighter than the one that goes back, words a phone showed at nine pixels.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readiness } from '../server/commercial-readiness.mjs';
import { createWingServer } from '../server/index.mjs';
import { journeyLines, playtestGame } from '../server/playtest.mjs';
import { journeyLine } from '../server/studio-replies.mjs';
import { phoneScale, UI_PATTERNS, uiFindings, uiLines, uiPart } from '../server/ui-design.mjs';

const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play the stage in Chromium';

const portrait = { width: 450, height: 800 };
const control = (name, x, y, width, height, role = null) => ({ name, role, x, y, width, height });
const kinds = report => uiFindings(report).map(finding => finding.kind);

test('a walk reports the direct checks it recorded and the registered screens it missed', () => {
  const scenes = Array.from({ length: 13 }, (_, i) => 'room-' + (i + 1));
  const screens = scenes.slice(0, 12).map(id => ({ id }));
  const partial = journeyLines({ scenes, screens }).join('\n');
  assert.match(partial, /directly checked 12 of 13 registered screens/);
  assert.match(partial, /Unchecked: room-13\./);
  assert.doesNotMatch(partial, /opened each/);
  assert.equal(journeyLines({ scenes: scenes.map(id => ({ id })), screens }).join('\n'), partial);
  assert.match(journeyLines({ scenes, screens: [] }).join('\n'), /directly checked 0 of 13/);
  assert.doesNotMatch(journeyLines({ scenes: scenes.slice(0, 12), screens }).join('\n'), /Unchecked/);
});

test('a screen leads with one action to take, readable and pressable on a phone', () => {
  // On a phone 390 wide, a stage 450 wide shows a unit at 0.87 CSS pixels.
  assert.equal(Math.round(phoneScale(portrait, { width: 390, height: 844 }) * 100) / 100, 0.87);
  // Two buttons of one size and no role: the player cannot tell which to press.
  assert.deepEqual(
    kinds({
      stage: portrait,
      controls: [control('交给舟伯', 60, 730, 160, 56), control('回到案板', 240, 730, 160, 56)]
    }),
    ['equal-weight']
  );
  // One clearly larger in the lower half leads: nothing to say.
  assert.deepEqual(
    kinds({ stage: portrait, controls: [control('下一关', 85, 680, 280, 72), control('重试', 165, 745, 120, 52)] }),
    []
  );
  // Roles say which leads: a secondary beside no primary leaves the player to guess, two primaries compete.
  assert.deepEqual(
    kinds({
      stage: portrait,
      controls: [control('交单', 85, 700, 280, 64, 'secondary'), control('返回', 85, 770, 280, 52, 'secondary')]
    }),
    ['no-primary']
  );
  assert.deepEqual(
    kinds({
      stage: portrait,
      controls: [control('购买', 85, 700, 280, 64, 'primary'), control('出售', 85, 600, 280, 64, 'primary')]
    }),
    ['many-primaries']
  );
  // The primary action at the top of a phone held upright is out of a thumb's reach; held across, nowhere is.
  assert.deepEqual(
    kinds({
      stage: portrait,
      controls: [control('出发', 85, 80, 280, 64, 'primary'), control('返回', 10, 10, 60, 60)]
    }),
    ['primary-reach']
  );
  assert.deepEqual(
    kinds({
      stage: { width: 960, height: 540 },
      controls: [control('出发', 600, 40, 280, 64, 'primary'), control('返回', 20, 20, 80, 64)]
    }),
    []
  );
  // Controls under 44 CSS pixels and words under 12, measured on the phone; Wing's own pause button is no control of
  // the game's hierarchy, but a control laid over it is.
  const crowded = uiFindings({
    stage: portrait,
    controls: [
      control('出发', 85, 700, 280, 64, 'primary'),
      control('×', 400, 20, 30, 30),
      { ...control('II', 400, 20, 48, 48), own: true }
    ],
    texts: [
      { text: '体力', size: 22 },
      { text: '第 1 章 · 渡口', size: 11 }
    ]
  });
  assert.deepEqual(
    crowded.map(finding => finding.kind),
    ['small-target', 'small-text', 'overlap']
  );
  assert.match(crowded[0].zh, /「×」 26 像素/);
  assert.match(crowded[1].en, /「第 1 章 · 渡口」 10 px/);
  assert.match(crowded[2].zh, /「×」与「II」/);
  // A grid of many alike controls is a list, alike by design.
  assert.deepEqual(
    kinds({
      stage: portrait,
      controls: Array.from({ length: 12 }, (_, at) =>
        control(`第 ${at + 1} 关`, 40 + (at % 4) * 95, 200 + Math.floor(at / 4) * 95, 80, 80)
      )
    }),
    []
  );
});

test('what the walk measured reaches the agent, the creator and readiness', () => {
  const screens = [
    {
      scene: 'order',
      findings: uiFindings({
        stage: portrait,
        controls: [control('交单', 60, 730, 160, 56), control('返回', 240, 730, 160, 56)]
      })
    },
    { scene: 'board', findings: [] }
  ];
  const told = uiLines(screens);
  assert.match(told[0], /^How each screen leads the player, measured on a phone \(see Interface in AGENTS\.md\):/);
  assert.match(
    told[1],
    /^- `order`: 2 controls weigh the same \(「交单」, 「返回」\): make the action the player should take next the primary one/
  );
  assert.equal(
    uiPart(screens),
    '1/2 个画面的界面层次有问题（「order」：2 个按钮一样醒目（「交单」、「返回」），看不出该按哪个）'
  );
  assert.equal(uiPart([{ scene: 'board', findings: [] }]), '1 个画面的界面层次清楚');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-ui-'));
  try {
    const item = readiness(dir, { shell: { ui: screens } }).items.find(entry => entry.id === 'ui');
    assert.equal(item.ok, false);
    assert.equal(item.saw, "1 of 2 screens leave the player to guess: 'order' (equal-weight)");
    assert.match(item.fix, /wing\.ui\.button` of role 'primary'/);
    assert.equal(
      readiness(dir, {}).items.some(entry => entry.id === 'ui'),
      false
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  // The guide the agent reads names the screens most games have and what Wing measures.
  for (const heading of [
    '## Hierarchy',
    '## Tokens',
    '## The feel of an interface',
    '## Screens most games have',
    '## What Wing measures'
  ]) {
    assert.ok(UI_PATTERNS.includes(heading), heading);
  }
  // A readout made without the option is empty for a frame at every change.
  assert.match(UI_PATTERNS, /A readout that changes during play[^.]*`retainLastText: true`/);
});

const KIT = `import { wingPlay } from '/runtime/wing-sdk.mjs';
await wingPlay({
  width: 450,
  height: 800,
  async setup(game, wing) {
    wing.ui.theme({ palette: { primary: 0xe2683c, onPrimary: 0x1c0b04 }, radius: 18 });
    wing.scenes.register('title', {
      pause: false,
      front: true,
      setup(g, w) { g.text('夜市', { x: 225, y: 200, size: 44, align: 'center' }); }
    });
    wing.scenes.register('order', {
      setup(g, w) {
        g.text('船头早饭', { x: 225, y: 200, size: 30, align: 'center' });
        g.button('交给舟伯', { x: 130, y: 740, width: 170, height: 56 }, () => {});
        g.button('回到案板', { x: 320, y: 740, width: 170, height: 56 }, () => {});
      }
    });
    wing.scenes.register('result', {
      setup(g, w) {
        g.text('收摊啦', { x: 225, y: 200, size: 44, align: 'center' });
        globalThis.__next = wing.ui.button('明天再来', { x: 225, y: 690, role: 'primary' }, () => { globalThis.__went = (globalThis.__went || 0) + 1; });
        globalThis.__back = wing.ui.button('回到标题', { x: 225, y: 770, role: 'text' }, () => {});
        globalThis.__locked = wing.ui.button('翻倍领取', { x: 225, y: 600, role: 'secondary', disabled: true, why: '看完广告才能领取' }, () => { globalThis.__doubled = true; });
      }
    });
    await wing.scenes.start('title', game);
  }
});
`;

test('the kit draws a screen that leads, and the walk tells it from one that does not', { skip }, async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-ui-kit-'));
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  const gamesRoot = path.join(home, 'games');
  const dir = path.join(gamesRoot, 'market');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id: 'market', title: '夜市', mode: '2d', aspect: '9:16', width: 450, height: 800 })
  );
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
  fs.writeFileSync(path.join(dir, 'tables.json'), JSON.stringify({ strings: { rows: [] } }));
  fs.writeFileSync(path.join(dir, 'game.mjs'), KIT);
  const app = await createWingServer({ gamesRoot, port: 0 });
  t.after(async () => {
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const { previewOrigin } = await (await fetch(`${app.url}/api/bootstrap`)).json();
  const seen = await playtestGame({
    url: `${previewOrigin}/stage.html?project=market`,
    outDir: path.join(home, 'shots'),
    width: 450,
    height: 800,
    autoplaySeconds: 2
  });
  assert.equal(seen.bootError, '');
  const screens = Object.fromEntries(seen.journey.screens.map(screen => [screen.id, screen.ui ?? []]));
  // Two engine buttons of one size leave the player to guess; the kit's primary and text button do not.
  assert.deepEqual(
    screens.order.map(finding => finding.kind),
    ['equal-weight']
  );
  assert.deepEqual(screens.result, []);
  assert.ok(journeyLines(seen.journey).some(line => /`order`: 2 controls weigh the same/.test(line)));
  assert.match(journeyLine(seen), /1\/3 个画面的界面层次有问题（「order」/);
});

// Break caught: leave Wing's own words and a game's that name no font in the browser's default face, a serif on
// Windows; or give a game no way to set its own; or let an empty or a numeric family through to the engine.
test("Wing's own words and a game's that name no font are in Wing's sans list, and a game can set its own", async t => {
  const previous = {
    window: globalThis.window,
    standalone: globalThis.__WING_STANDALONE_EGRET__,
    egret: globalThis.Egret
  };
  t.after(() => {
    globalThis.window = previous.window;
    globalThis.__WING_STANDALONE_EGRET__ = previous.standalone;
    globalThis.Egret = previous.egret;
  });
  const asked = [];
  const made = () => {
    let fontFamily;
    return {
      keys: { down: () => false, pressed: () => false, released: () => false, axis: () => ({ x: 0, y: 0 }) },
      pointer: { x: 0, y: 0, down: false },
      sfx: { play: () => {} },
      time: 0,
      sprite: () => ({ x: 0, y: 0, visible: true }),
      remove: () => {},
      get fontFamily() {
        return fontFamily;
      },
      set fontFamily(value) {
        fontFamily = value;
      }
    };
  };
  globalThis.window = {
    location: { search: '' },
    addEventListener: () => {},
    parent: { postMessage: () => {} },
    __WING_INLINE_BOOT__: { tuning: {}, slots: {}, tables: {}, layout: {} }
  };
  globalThis.__WING_STANDALONE_EGRET__ = true;
  globalThis.Egret = {
    async play(options) {
      const game = made();
      game.fontFamily = options.fontFamily;
      asked.push(options.fontFamily);
      await options.setup(game);
      return game;
    }
  };
  const { wingPlay } = await import('../public/runtime/wing-sdk.mjs');
  let seen;
  const first = await wingPlay({
    setup(game, wing) {
      seen = { game: game.fontFamily, tokens: wing.ui.tokens.fontFamily };
      // A theme sets the game's font as well as its own; what is not a family list is not taken.
      wing.ui.theme({ fontFamily: '' });
      wing.ui.theme({ fontFamily: 5 });
      wing.ui.theme({ fontFamily: 'Arial\nserif' });
      seen.kept = wing.ui.tokens.fontFamily;
      seen.themed = wing.ui.theme({ fontFamily: 'Georgia, "Times New Roman", serif' }).fontFamily;
    }
  });
  const wingFont = '"Segoe UI", system-ui, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
  assert.deepEqual(asked, [wingFont]);
  assert.deepEqual(seen, {
    game: wingFont,
    tokens: wingFont,
    kept: wingFont,
    themed: 'Georgia, "Times New Roman", serif'
  });
  assert.equal(first.fontFamily, 'Georgia, "Times New Roman", serif');
  // A game may name its font as it starts: the engine and Wing's own screens take it.
  let tokens;
  await wingPlay({
    fontFamily: '"Noto Serif SC", serif',
    setup(game, wing) {
      tokens = wing.ui.tokens.fontFamily;
    }
  });
  assert.deepEqual(asked, [wingFont, '"Noto Serif SC", serif']);
  assert.equal(tokens, '"Noto Serif SC", serif');
});

const SIZES = `import { wingPlay } from '/runtime/wing-sdk.mjs';
await wingPlay({
  width: 450,
  height: 800,
  setup(game, wing) {
    const button = wing.ui.button('Settings', { x: 225, y: 400, role: 'primary' }, () => {});
    const label = button.sprite.label;
    const panel = game.sprite();
    panel.visible = false;
    const later = game.text('Shown later', { x: 40, y: 600, size: 24, color: 0xffffff, layer: panel });
    const outcome = text => text.ready.then(() => 'drawn', cause => cause.name);
    globalThis.__sizes = {
      family: game.fontFamily,
      made: label.width,
      size: label.size,
      drawn: outcome(label).then(() => label.width),
      hidden: outcome(later)
    };
  }
});
`;

// Break caught: a text with no width until it is drawn, so that fitting it divides by 0; a hidden text not drawn, so
// that a panel shows empty when it is shown; or Wing's button drawn in another face than Wing's own.
test("Wing's button words are its font's and measured as they are made; a hidden text is drawn", { skip }, async t => {
  const { chromium } = await import('playwright-core');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-ui-sizes-'));
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  const gamesRoot = path.join(home, 'games');
  const dir = path.join(gamesRoot, 'sizes');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id: 'sizes', title: 'Sizes', mode: '2d', aspect: '9:16', width: 450, height: 800 })
  );
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
  fs.writeFileSync(path.join(dir, 'tables.json'), JSON.stringify({ strings: { rows: [] } }));
  fs.writeFileSync(path.join(dir, 'game.mjs'), SIZES);
  const app = await createWingServer({ gamesRoot, port: 0 });
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(async () => {
    await browser.close();
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const { previewOrigin } = await (await fetch(`${app.url}/api/bootstrap`)).json();
  const page = await browser.newPage();
  await page.goto(`${previewOrigin}/stage.html?project=sizes`);
  await page.waitForFunction(() => globalThis.__sizes);
  const seen = await page.evaluate(async () => {
    const sizes = globalThis.__sizes;
    const [drawn, hidden] = await Promise.all([sizes.drawn, sizes.hidden]);
    // What the words of the label are wide in Wing's font, from the page's own canvas: their ink on the device's
    // pixels and two clear pixels each side, as the engine plans a picture of them.
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const ruler = document.createElement('canvas').getContext('2d');
    if ('lang' in ruler) ruler.lang = 'en';
    else ruler.canvas.lang = 'en';
    const width = font => {
      ruler.font = font;
      const read = ruler.measureText('Settings');
      return (
        (Math.ceil(read.actualBoundingBoxRight * ratio) + 2 - (Math.floor(-read.actualBoundingBoxLeft * ratio) - 2)) /
        ratio
      );
    };
    return {
      family: sizes.family,
      made: sizes.made,
      drawn,
      hidden,
      ratio,
      wing: width('normal 700 ' + sizes.size + 'px ' + sizes.family)
    };
  });
  assert.equal(seen.family, '"Segoe UI", system-ui, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif');
  assert.ok(seen.made > 0, 'a label has its width as it is made');
  assert.ok(Math.abs(seen.made - seen.drawn) <= 1 / seen.ratio + 1e-6, JSON.stringify(seen));
  assert.ok(Math.abs(seen.drawn - seen.wing) <= 1 / seen.ratio + 1e-6, JSON.stringify(seen));
  assert.equal(seen.hidden, 'drawn');
});

const FIT = `import { wingPlay } from '/runtime/wing-sdk.mjs';
const views = (globalThis.__views = []);
await wingPlay({
  width: 450,
  height: 800,
  async setup(game, wing) {
    const show = game.show;
    game.show = (view, options) => {
      const handle = show(view, options);
      views.push({ view, handle });
      return handle;
    };
    wing.scenes.register('title', { pause: false, setup(g) { g.text('title', { x: 225, y: 200 }); } });
    wing.scenes.register('field', {
      setup(g, w) {
        w.pause.items([
          { text: 'Save the voyage and return to the harbour', leave: true, tap() {} },
          // Too long for one line on any face at the smallest size: it goes on more.
          { text: 'Write the voyage, the lanterns lit and the charts drawn into the harbour master’s ledger', tap() {} }
        ]);
      }
    });
    await wing.scenes.start('title', game);
  },
  update(seconds, game, wing) {
    wing.scenes.step(seconds, game);
  }
});
`;

/**
 * Where the words of each named part of the view shown last run past their part, or a part past the card: the words
 * as the engine drew them, a switch's words before the switch, and the card on the screen.
 */
/** How the words of the view part `name` were drawn, and how the game and a canvas of the page measure them. */
async function measuredAndDrawn(page, name) {
  return page.evaluate(async name => {
    const { handle } = globalThis.__views.at(-1);
    const node = handle.get(name);
    let words = null;
    for (let at = 0; at < node.numChildren; at++) {
      const child = node.getChildAt(at);
      if (typeof child.text === 'string' && typeof child.size === 'number') words = child;
    }
    const g = window.__wingController.runtime.rawGame;
    const probe = g.text(words.text, { size: words.size, bold: true });
    const atMade = probe.width;
    await new Promise(resolve => setTimeout(resolve, 600));
    const later = probe.width;
    g.remove?.(probe);
    const pen = document.createElement('canvas').getContext('2d');
    pen.font = `normal 700 ${words.size}px ${g.fontFamily}`;
    const listFont = pen.font;
    const listWidth = pen.measureText(words.text).width;
    pen.font = `normal 700 ${words.size}px sans-serif`;
    const sansWidth = pen.measureText(words.text).width;
    return {
      text: words.text,
      size: words.size,
      drawn: words.width,
      atMade,
      later,
      family: g.fontFamily,
      listFont,
      listWidth,
      sansWidth,
      density: [g.uiScale, devicePixelRatio],
      platform: navigator.userAgent
    };
  }, name);
}

async function overflowsOf(page) {
  return page.evaluate(async () => {
    const { view, handle } = globalThis.__views.at(-1);
    const named = [];
    const walk = part => {
      if (part.name && ['text', 'button', 'toggle'].includes(part.type)) named.push(part);
      for (const child of part.children ?? []) walk(child);
    };
    walk(view.root);
    const card = handle.rect('card');
    const screen = window.__wingController.runtime.rawGame.screen;
    const found = [];
    if (card.x < 0 || card.x + card.width > screen.width / (window.__wingController.runtime.rawGame.uiScale || 1))
      found.push(`card ${card.x}+${card.width}`);
    for (const part of named) {
      await handle.textReady(part.name)?.catch(() => {});
      const node = handle.get(part.name);
      let words = null;
      for (let at = 0; at < node.numChildren; at++) {
        const child = node.getChildAt(at);
        if (typeof child.text === 'string' && typeof child.size === 'number') words = child;
      }
      const rect = handle.rect(part.name);
      const room = part.type === 'toggle' ? rect.width - Math.min(rect.height * 0.7, 30) * 1.8 - 4 : rect.width;
      if (words && words.width > room + 1) found.push(`${part.name} "${words.text}" ${words.width} > ${room}`);
      if (words && words.height > rect.height + 1)
        found.push(`${part.name} "${words.text}" ${words.height} high > ${rect.height}`);
      if (rect.x < card.x - 0.5 || rect.x + rect.width > card.x + card.width + 0.5)
        found.push(`${part.name} past the card`);
    }
    return { found, names: named.map(part => part.name) };
  });
}

// Break caught: a label column of 110 that "Sound effects" runs past into the volume's minus button, a credits line
// of a role and its name past the card, a card wider than a narrow screen, or a long item of the game's own past its
// button in the pause menu.
test("Wing's settings, credits and pause menu fit their words in English on a narrow stage", { skip }, async t => {
  const { chromium } = await import('playwright-core');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-ui-fit-'));
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  const gamesRoot = path.join(home, 'games');
  const dir = path.join(gamesRoot, 'fit');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id: 'fit', title: '灯下', mode: '2d', aspect: '9:16', width: 450, height: 800 })
  );
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
  fs.writeFileSync(
    path.join(dir, 'tables.json'),
    JSON.stringify({
      strings: { rows: [{ id: 'title', zh: '灯下', en: 'Under the Lamp' }] },
      credits: {
        rows: [
          { role: 'Game design and programming', name: 'Egret Wing Studio AI (OpenAI Codex)' },
          { role: 'Composition and sound design', name: 'Egret Wing Studio AI (OpenAI Codex)' },
          { role: 'Playtesting', name: 'The lamplighters of the harbour town, every one of them' }
        ]
      }
    })
  );
  fs.writeFileSync(path.join(dir, 'game.mjs'), FIT);
  const app = await createWingServer({ gamesRoot, port: 0 });
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(async () => {
    await browser.close();
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const { previewOrigin } = await (await fetch(`${app.url}/api/bootstrap`)).json();
  const page = await browser.newPage({ viewport: { width: 450, height: 800 } });
  const errors = [];
  page.on('pageerror', error => errors.push(String(error?.message || error)));
  await page.goto(`${previewOrigin}/stage.html?project=fit&lang=en`);
  await page.waitForFunction(
    () => window.__wingController?.runtime?.rawGame && window.__wingController.wing.scenes.current
  );
  const closed = () => page.waitForFunction(() => !window.__wingController.shell.blocking);

  await page.evaluate(() => window.__wingController.wing.settings.open());
  const settings = await overflowsOf(page);
  assert.deepEqual(settings.found, [], JSON.stringify(settings));
  assert.ok(settings.names.includes('sfxLabel') && settings.names.includes('lang_en'), JSON.stringify(settings));
  await page.keyboard.press('Escape');
  await closed();

  await page.evaluate(() => window.__wingController.wing.credits());
  const credits = await overflowsOf(page);
  assert.deepEqual(credits.found, [], JSON.stringify(credits));
  // Each role is set over its name, and a name too long for a line goes on to the next.
  const lines = await page.evaluate(() =>
    globalThis.__views
      .at(-1)
      .view.root.children[0].children.filter(part => part.name?.startsWith('line'))
      .map(part => part.text)
  );
  assert.equal(lines[0], 'Game design and programming');
  assert.equal(lines[1], 'Egret Wing Studio AI (OpenAI Codex)');
  assert.ok(lines.length >= 8, JSON.stringify(lines));
  await page.keyboard.press('Escape');
  await closed();

  await page.evaluate(() => window.__wingController.wing.scenes.goto('field'));
  await page.waitForFunction(() => window.__wingController.wing.scenes.current === 'field');
  await page.waitForTimeout(200);
  await page.evaluate(() => window.__wingController.wing.pause.open());
  const pause = await overflowsOf(page);
  // Words that overflow say how they were measured and drawn, as a face Linux falls back to may differ from Windows'.
  const how = pause.found.length ? await measuredAndDrawn(page, pause.found[0].split(' ')[0]) : null;
  assert.deepEqual(pause.found, [], JSON.stringify({ pause, how }));
  assert.ok(pause.names.includes('item0') && !pause.names.includes('title'), JSON.stringify(pause));
  const long = await page.evaluate(() =>
    globalThis.__views.at(-1).view.root.children[0].children.find(part => part.name === 'item1')
  );
  // Two lines in Windows' face, three in the wider one of Linux; every line fits, as the check above found.
  assert.ok(long.text.split('\n').length >= 2, JSON.stringify(long));
  assert.ok(long.height > 44, JSON.stringify(long));
  assert.deepEqual(errors, []);
});
