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
