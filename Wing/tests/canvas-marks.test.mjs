// SPDX-License-Identifier: Apache-2.0
// Marks drawn on the paused stage reach the AI with an edit. The request's marks are checked; the frame they were drawn
// on is handed to a local agent as a picture, with each picture the creator attached; the instruction says what each
// pin says and where it stands; and the pictures are removed once the edit is written. In a browser, the creator
// draws, pins, writes the notes and submits them, and the stage's pictures show the game rather than a blank canvas.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { encodeRgbaToPng } from '../server/atlas-baker.mjs';
import {
  MAX_MARK_PINS,
  checkAttachments,
  markedPrompt,
  prepareEditPictures,
  readCanvasMarks
} from '../server/canvas-marks.mjs';
import { createWingServer } from '../server/index.mjs';
import { PICTURES_LIMIT, readBodyJson } from '../server/workbench/http.mjs';
import { startWorkbenchServer } from './workbench-server.mjs';
import { retainedFrame, watchWorkbench } from './workbench-interaction.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');
// Early single-file Wing games, kept as fixtures of a project to work on and of a game an agent writes.
const fixtureGames = path.join(wingDir, 'tests', 'fixtures', 'games');
const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium';

const PNG = encodeRgbaToPng(2, 2, Buffer.alloc(16, 200));
const PNG_URL = 'data:image/png;base64,' + PNG.toString('base64');
const JPEG_URL =
  'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]).toString('base64');

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A Codex stand-in that answers an edit with the game of catch-the-moon and records what it was given. */
function fakeCodex(t) {
  const dir = tempDir(t, 'marks-agent');
  const script = path.join(wingDir, 'tests', 'fixtures', 'fake-agent.mjs');
  const log = path.join(dir, 'log.jsonl');
  const game = path.join(dir, 'game.json');
  fs.writeFileSync(
    game,
    JSON.stringify({
      summary: '按批注换了主角',
      gameMjs: fs.readFileSync(path.join(fixtureGames, 'catch-the-moon', 'game.mjs'), 'utf8')
    })
  );
  const env = { FAKE_AGENT_MODE: 'game', FAKE_AGENT_LOG: log, FAKE_AGENT_GAME: game };
  let bin;
  if (process.platform === 'win32') {
    bin = path.join(dir, 'codex.cmd');
    const sets = Object.entries(env).map(([key, value]) => `@set "${key}=${value}"\r\n`);
    fs.writeFileSync(bin, `${sets.join('')}@"${process.execPath}" "${script}" %*\r\n`);
  } else {
    bin = path.join(dir, 'codex');
    const exports = Object.entries(env).map(([key, value]) => `${key}='${value}'`);
    fs.writeFileSync(bin, `#!/bin/sh\nexport ${exports.join(' ')}\nexec "${process.execPath}" "${script}" "$@"\n`, {
      mode: 0o755
    });
  }
  const calls = () =>
    fs.existsSync(log)
      ? fs
          .readFileSync(log, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map(line => JSON.parse(line))
      : [];
  return { bin, calls };
}

/** A workbench with its own home and a copy of catch-the-moon, whose edits the Codex stand-in writes. */
async function startWing(t, agent, { browser = false } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-marks-home-'));
  const previousHome = process.env.EGRET_WING_HOME;
  let app;
  t.after(async () => {
    try {
      await app?.close();
    } finally {
      if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
      else process.env.EGRET_WING_HOME = previousHome;
      fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
    }
  });
  process.env.EGRET_WING_HOME = home;
  fs.writeFileSync(
    path.join(home, 'providers.local.json'),
    JSON.stringify({ preferredBrain: 'local-cli', preferredCli: 'codex', customCliPaths: { codex: agent.bin } })
  );
  const gamesRoot = path.join(home, 'games');
  fs.cpSync(path.join(fixtureGames, 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'), { recursive: true });
  app = browser
    ? await startWorkbenchServer({ gamesRoot, home, protectTemplates: false })
    : await createWingServer({ gamesRoot, port: 0 });
  const call = async (route, body) => {
    const res = await fetch(app.url + route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return { status: res.status, ...(await res.json()) };
  };
  return { app, call, projects: () => fs.readdirSync(gamesRoot).sort() };
}

test('marks are checked: a picture that is not what it says, too many pins or nothing drawn is refused', () => {
  assert.equal(readCanvasMarks(undefined), null);
  assert.equal(readCanvasMarks(null), null);
  const refused = (input, pattern) =>
    assert.throws(
      () => readCanvasMarks(input),
      error => error.code === 'MARKS_INVALID' && error.status === 400 && pattern.test(error.message)
    );
  refused('marks', /格式/);
  refused({ image: 'https://example.com/frame.png', strokes: 1 }, /PNG 或 JPEG/);
  refused({ image: 'data:image/svg+xml;base64,PHN2Zz4=', strokes: 1 }, /PNG 或 JPEG/);
  // A JPEG sent as a PNG, and the other way round.
  refused({ image: JPEG_URL.replace('jpeg', 'png'), strokes: 1 }, /不符/);
  refused({ image: PNG_URL.replace('png', 'jpeg'), strokes: 1 }, /不符/);
  refused({ image: PNG_URL, pins: {} }, /列表/);
  refused({ image: PNG_URL, pins: Array.from({ length: MAX_MARK_PINS + 1 }, () => ({})) }, /最多/);
  refused({ image: PNG_URL, pins: [], strokes: 0 }, /还没有/);

  const marks = readCanvasMarks({
    image: JPEG_URL,
    width: 960,
    height: 540,
    time: 12.345,
    strokes: 2.4,
    pins: [
      {
        x: 480.4,
        y: 400.6,
        note: '  海豹换成\n企鹅 ',
        entity: { id: 'seal-hero', label: '马戏团小海豹', source: 'game.mjs:1' }
      },
      { x: 'far', y: 30, note: 'x'.repeat(400), entity: { label: '' } }
    ]
  });
  assert.equal(marks.format, 'jpeg');
  assert.equal(marks.time, 12.3);
  assert.equal(marks.strokes, 2);
  assert.deepEqual(
    marks.pins.map(pin => [pin.n, pin.x, pin.y, pin.entity?.label ?? null]),
    [
      [1, 480, 401, '马戏团小海豹'],
      [2, 0, 30, null]
    ]
  );
  // A note is one line, and no longer than a pin may hold.
  assert.equal(marks.pins[0].note, '海豹换成 企鹅');
  assert.equal(marks.pins[1].note.length, 300);
});

test('the instruction says when the frame was marked, what each pin says, what it stands on, and the strokes', () => {
  const marks = readCanvasMarks({
    image: PNG_URL,
    width: 960,
    height: 540,
    time: 4.2,
    strokes: 1,
    pins: [
      { x: 480, y: 400, note: '海豹换成企鹅', entity: { label: '马戏团小海豹', source: 'game.mjs:12' } },
      { x: 700, y: 30 }
    ]
  });
  const said = markedPrompt(marks);
  assert.match(said, /暂停在第 4\.2 秒时/);
  assert.match(said, /（960×540）/);
  assert.match(said, /① 位置 \(480, 400\)，钉在「马戏团小海豹」（game\.mjs:12）上：海豹换成企鹅/);
  assert.match(said, /② 位置 \(700, 30\)：没有写说明/);
  assert.match(said, /另有 1 笔圈画/);
  assert.match(said, /不是游戏内容/);
  assert.equal(markedPrompt(null), '');
});

test('the pictures of an edit are files while it is written and are gone after', () => {
  const none = prepareEditPictures({
    attachments: [{ name: 'clip.mp4', mimeType: 'video/mp4', dataUrl: 'data:video/mp4;base64,AA==' }]
  });
  assert.deepEqual(none.images, []);
  assert.equal(none.attachments.length, 1);

  const marks = readCanvasMarks({ image: PNG_URL, strokes: 1 });
  const attached = { name: 'ref.png', mimeType: 'image/png', dataUrl: PNG_URL };
  const video = { name: 'clip.mp4', mimeType: 'video/mp4', dataUrl: 'data:video/mp4;base64,AA==' };
  const pictures = prepareEditPictures({ marks, attachments: [attached, video] });
  assert.deepEqual(
    pictures.images.map(file => path.basename(file)),
    ['marked-frame.png', 'attached-1.png']
  );
  for (const file of pictures.images) assert.deepEqual(fs.readFileSync(file), PNG);
  // A model sees the marked frame first, then what the creator attached.
  assert.deepEqual(
    pictures.attachments.map(item => item.name),
    ['marked-frame.png', 'ref.png', 'clip.mp4']
  );
  assert.equal(pictures.attachments[0].dataUrl, PNG_URL);
  const folder = path.dirname(pictures.images[0]);
  pictures.dispose();
  assert.equal(fs.existsSync(folder), false);
});

test('a picture is taken for what its data is, and what cannot be looked at is refused by its name', () => {
  // Saved from the web under another type's name, or sent with no type at all.
  const [named, bare] = checkAttachments([
    { name: '网上存的.jpg', mimeType: 'image/jpeg', dataUrl: PNG_URL.replace('image/png', 'image/jpeg'), use: 'style' },
    { name: '没写类型', dataUrl: PNG_URL }
  ]);
  assert.deepEqual(named, { name: '网上存的.jpg', mimeType: 'image/png', dataUrl: PNG_URL, use: 'style' });
  assert.equal(bare.mimeType, 'image/png');
  assert.deepEqual(checkAttachments(undefined), []);
  const refused = (item, said) =>
    assert.throws(() => checkAttachments([item]), { code: 'ATTACHMENT_UNSUPPORTED', status: 400, message: said });
  const data = Buffer.from('not a picture').toString('base64');
  refused(
    { name: '录像.mp4', mimeType: 'video/mp4', dataUrl: `data:video/mp4;base64,${data}` },
    /还不能看视频.*「录像\.mp4」/
  );
  refused(
    { name: '策划案.pdf', mimeType: 'application/pdf', dataUrl: `data:application/pdf;base64,${data}` },
    /只能附 PNG、JPEG 或 WebP 图片.*「策划案\.pdf」/
  );
  refused({ name: '坏图.png', mimeType: 'image/png', dataUrl: `data:image/png;base64,${data}` }, /「坏图\.png」打不开/);
  refused({ name: '空的.png', mimeType: 'image/png' }, /「空的\.png」打不开/);
});

test('a request that is too large says how much its route takes: of pictures, as they are on the computer', async () => {
  const sent = (megabytes, limit, options) =>
    readBodyJson(Readable.from(Array.from({ length: megabytes }, () => Buffer.alloc(1024 * 1024, 32))), limit, options);
  // Pictures are sent as text, a third longer than their files: 60 MB of it are 45 MB of pictures.
  await assert.rejects(sent(61, PICTURES_LIMIT), {
    status: 413,
    code: 'BODY_TOO_LARGE',
    message: /图片一次最多能发 45 MB/
  });
  await assert.rejects(sent(3, 2 * 1024 * 1024), { status: 413, message: '内容太大，没有保存：一次最多 2 MB。' });
  // So is a model or a piece of music put into a slot.
  await assert.rejects(sent(26, undefined, { file: true }), { message: '文件太大，没有传上去：一次最多 18 MB。' });
});

test('an edit with marks hands Codex the marked frame and says what the pins say', async t => {
  const agent = fakeCodex(t);
  const wing = await startWing(t, agent);
  const edit = await wing.call('/api/projects/catch-the-moon/iterate', {
    prompt: '整体节奏再快一点',
    attachments: [{ name: 'ref.png', mimeType: 'image/png', dataUrl: PNG_URL }],
    marks: {
      image: PNG_URL,
      width: 960,
      height: 540,
      time: 3.5,
      strokes: 1,
      pins: [
        {
          x: 480,
          y: 400,
          note: '海豹换成企鹅',
          entity: { id: 'seal-hero', label: '马戏团小海豹', source: 'game.mjs:1' }
        }
      ]
    }
  });
  assert.equal(edit.status, 200, edit.error);
  const [call] = agent.calls();
  assert.deepEqual(
    call.pictures.map(picture => [path.basename(picture.file), picture.bytes]),
    [
      ['marked-frame.png', PNG.length],
      ['attached-1.png', PNG.length]
    ]
  );
  assert.match(call.specification, /整体节奏再快一点/);
  assert.match(call.specification, /① 位置 \(480, 400\)，钉在「马戏团小海豹」（game\.mjs:1）上：海豹换成企鹅/);
  assert.match(call.specification, /另有 1 笔圈画/);
  // It cannot open the game's folder: which picture is the marked frame and which only shows a look, it is told.
  assert.match(
    call.specification,
    /Pictures with this request, in this order:\n1\. `marked-frame\.png`: the frame of the game the creator marked[^\n]*\n2\. `attached-1\.png`: a picture the creator gave/
  );
  // Written, the edit leaves no picture behind.
  assert.equal(fs.existsSync(path.dirname(call.pictures[0].file)), false);
});

test('an edit with only marks needs a note, and a refused edit makes nothing', async t => {
  const agent = fakeCodex(t);
  const wing = await startWing(t, agent);
  const before = wing.projects();

  const silent = await wing.call('/api/projects/catch-the-moon/iterate', { marks: { image: PNG_URL, strokes: 2 } });
  assert.equal(silent.status, 400);
  assert.equal(silent.code, 'PROMPT_EMPTY');
  const bad = await wing.call('/api/projects/catch-the-moon/iterate', {
    prompt: '改一下',
    marks: { image: 'data:image/gif;base64,R0lGOD', strokes: 1 }
  });
  assert.equal(bad.status, 400);
  assert.equal(bad.code, 'MARKS_INVALID');
  assert.deepEqual(wing.projects(), before);
  assert.equal(agent.calls().length, 0);

  // A note on a pin is enough to be asked.
  const noted = await wing.call('/api/projects/catch-the-moon/iterate', {
    marks: { image: PNG_URL, pins: [{ x: 10, y: 20, note: '这里加一颗流星' }] }
  });
  assert.equal(noted.status, 200, noted.error);
  assert.match(agent.calls()[0].specification, /① 位置 \(10, 20\)：这里加一颗流星/);
});

/**
 * How much of a picture, given as a data URL, differs from the stage's backdrop #0B141B. A canvas read between frames
 * is blank, and the picture of it is the backdrop with at most the marks on it.
 */
function drawnShare(page, dataUrl) {
  return page.evaluate(async source => {
    const picture = new Image();
    picture.src = source;
    await picture.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 54;
    const context = canvas.getContext('2d');
    context.drawImage(picture, 0, 0, 96, 54);
    const data = context.getImageData(0, 0, 96, 54).data;
    let drawn = 0;
    for (let at = 0; at < data.length; at += 4) {
      if (Math.abs(data[at] - 11) + Math.abs(data[at + 1] - 20) + Math.abs(data[at + 2] - 27) > 60) drawn++;
    }
    return drawn / (96 * 54);
  }, dataUrl);
}

test('the creator circles and pins on the paused stage, writes notes, and the marked frame goes with the edit', {
  skip
}, async t => {
  const { chromium } = await import('playwright-core');
  // Close the live client before the service waits for its sockets to drain.
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(() => browser.close());
  const agent = fakeCodex(t);
  const wing = await startWing(t, agent, { browser: true });
  const page = await browser.newPage({ viewport: { width: 1480, height: 900 } });
  const input = await watchWorkbench(t, page, wing.app);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  // The game is the creator's own, so Wing opens the workbench on it rather than the project hub.
  await page.goto(wing.app.url);
  const frame = page.frameLocator('[data-testid="main-stage-iframe"]');
  const stage = frame.locator('body');
  const content = await (await page.getByTestId('main-stage-iframe').elementHandle()).contentFrame();
  await content.waitForURL(
    url => url.origin === wing.app.previewOrigin && url.searchParams.get('project') === 'catch-the-moon'
  );
  await content.waitForFunction(() => !!window.__wingController?.runtime.rawGame);
  // The timeline's pictures show the game, not the blank canvas a WebGL or WebGPU page reads between frames. The game
  // fades in, so its first pictures are dark: one taken within a few seconds shows it.
  let shown = 0;
  for (let tries = 0; tries < 20 && shown <= 0.15; tries++) {
    await page.waitForTimeout(500);
    const thumb = await stage.evaluate(() => window.__wingController.runtime.snapshots.at(-1)?.dataUrl);
    if (thumb) shown = await drawnShare(page, thumb);
  }
  assert.ok(shown > 0.15, 'a timeline picture shows the game');

  // A tool reaches the stage by a message; the stage's hint says when it has.
  const hint = text => frame.locator('.edit-top-hint', { hasText: text }).waitFor();
  await page.getByTestId('btn-pause-resume').click();
  // Escape leaves the pen, from the workbench as from the stage.
  await page.getByTestId('btn-mark-pen').click();
  await hint('圈画：按住拖动');
  await page.keyboard.press('Escape');
  await page.waitForFunction(
    () => !document.querySelector('[data-testid="btn-mark-pen"]').classList.contains('btn-inspect-active')
  );
  await hint('舞台直编模式');

  await page.getByTestId('btn-mark-pen').click();
  await hint('圈画：按住拖动');
  const box = await page.getByTestId('main-stage-iframe').boundingBox();
  const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
  await page.mouse.move(...at(0.35, 0.4));
  await page.mouse.down();
  for (let angle = 0; angle <= 360; angle += 30) {
    const radians = (angle * Math.PI) / 180;
    await page.mouse.move(...at(0.4 + 0.06 * Math.cos(radians), 0.45 + 0.08 * Math.sin(radians)));
  }
  await page.mouse.up();
  await page.getByTestId('btn-mark-pin').click();
  await hint('钉批注：点一下');
  // The first pin stands on the seal, the second on the sky, and a third is undone.
  await page.mouse.click(...at(0.5, 0.74));
  await page.mouse.click(...at(0.75, 0.2));
  await page.mouse.click(...at(0.2, 0.2));
  const panel = page.getByTestId('marks-panel');
  await panel.getByText('圈画 1 笔 · 3 个钉').waitFor();
  await page.getByTestId('marks-undo').click();
  await panel.getByText('圈画 1 笔 · 2 个钉').waitFor();
  await panel.getByText('马戏团小海豹').waitFor();

  // With marks and no word yet, nothing can be submitted.
  const send = page.getByTestId('chat-send');
  assert.equal(await send.innerText(), '提交批注');
  assert.equal(await send.isDisabled(), true);
  await page.getByTestId('mark-note-1').fill('海豹换成企鹅');
  await page.getByTestId('mark-note-2').fill('这里加一颗流星');
  // Visiting the hub must not release the creator's pause or clear the marks.
  await page.getByTestId('open-project-hub').click();
  await content.waitForFunction(() => window.__wingController.runtime.hubVisible);
  await page.getByTestId('hub-back').click();
  await content.waitForFunction(() => !window.__wingController.runtime.hubVisible);
  assert.equal(await content.evaluate(() => window.__wingController.runtime.pausedByStudio), true);
  await retainedFrame(content);
  const { response } = await input.click(send, {
    label: 'Send marked frame',
    testId: 'chat-send',
    endpoint: '/api/projects/catch-the-moon/iterate'
  });
  assert.equal(response.status(), 200);
  const sent = response.request().postDataJSON();
  assert.match(sent.marks.image, /^data:image\/jpeg;base64,/);
  assert.equal(sent.marks.width, 960);
  assert.equal(sent.marks.height, 540);
  assert.equal(sent.marks.strokes, 1);
  assert.deepEqual(
    sent.marks.pins.map(pin => [pin.note, pin.entity?.label ?? null]),
    [
      ['海豹换成企鹅', '马戏团小海豹'],
      ['这里加一颗流星', null]
    ]
  );
  // The marked frame is the game with the marks in it, and is what Codex was handed.
  assert.ok((await drawnShare(page, sent.marks.image)) > 0.15, 'the marked frame shows the game');
  const [call] = agent.calls();
  assert.deepEqual(call.pictures, [
    {
      file: call.pictures[0].file,
      bytes: Buffer.from(sent.marks.image.split(',')[1], 'base64').length
    }
  ]);
  assert.equal(path.basename(call.pictures[0].file), 'marked-frame.jpg');
  assert.match(call.specification, /① 位置 \(\d+, \d+\)，钉在「马戏团小海豹」/);
  assert.match(call.specification, /② 位置 \(\d+, \d+\)：这里加一颗流星/);
  // The edited game opens with nothing drawn on it.
  await panel.waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});
