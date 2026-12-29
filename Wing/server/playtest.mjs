// SPDX-License-Identifier: Apache-2.0
/**
 * Plays a game on the stage in a headless browser as a new player would, and keeps pictures of it: one before any
 * input, one while keys are held and the stage is tapped, and one a few seconds later. What the page reported (errors,
 * frames per second, what the game told `wing.state` and its events) and how much the picture changed come with them.
 *
 * An AI that wrote the game sees it through these pictures. The browser is Microsoft Edge or Google Chrome as
 * installed, or the one `WING_BROWSER_EXE` names.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decodePngToRgba, encodeRgbaToPng } from './atlas-baker.mjs';
import { graphicsInfo, graphicsLine } from './graphics-info.mjs';
import { collectModels, compositionLines, inspectModels, modelLines } from './model-check.mjs';
import { uiFindings, uiLines } from './ui-design.mjs';
import { readFrame, reviewShot } from './visual-review.mjs';
import { actionStudy } from './action-study.mjs';
export { linkVisualRetest } from './visual-review.mjs';

/**
 * A playtest picture made small for the creator to see while the agent works: a PNG data address `width` wide, each
 * of its pixels the average of the picture's under it. Null when the picture cannot be read.
 */
export function thumbnailOf(file, width = 240) {
  try {
    const source = decodePngToRgba(fs.readFileSync(file));
    const height = Math.max(1, Math.round((source.height * width) / source.width));
    const out = Buffer.alloc(width * height * 4);
    const sx = source.width / width;
    const sy = source.height / height;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const sum = [0, 0, 0, 0];
        let count = 0;
        for (let v = Math.floor(y * sy); v < Math.min(source.height, Math.floor((y + 1) * sy)); v += 2) {
          for (let u = Math.floor(x * sx); u < Math.min(source.width, Math.floor((x + 1) * sx)); u += 2) {
            const at = (v * source.width + u) * 4;
            for (let c = 0; c < 4; c++) sum[c] += source.rgba[at + c];
            count++;
          }
        }
        const at = (y * width + x) * 4;
        for (let c = 0; c < 4; c++) out[at + c] = count ? Math.round(sum[c] / count) : 0;
      }
    }
    return 'data:image/png;base64,' + encodeRgbaToPng(width, height, out).toString('base64');
  } catch {
    return null;
  }
}

/** Where Edge or Chrome is installed on this machine; null when neither is found. */
export function findBrowser(env = process.env, platform = process.platform) {
  const named = env.WING_BROWSER_EXE || env.WING_TEST_BROWSER_EXE;
  if (named && fs.existsSync(named)) return named;
  const candidates =
    platform === 'win32'
      ? [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA]
          .filter(Boolean)
          .flatMap(root => [
            path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
            path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe')
          ])
      : platform === 'darwin'
        ? [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            '/Applications/Chromium.app/Contents/MacOS/Chromium'
          ]
        : (env.PATH || '')
            .split(path.delimiter)
            .flatMap(dir =>
              ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].map(name =>
                path.join(dir, name)
              )
            );
  return candidates.find(file => fs.existsSync(file)) || null;
}

/** The moments a playtest keeps a picture of, with what a reader is told each shows. */
export const PLAYTEST_SHOTS = [
  { name: '1-opening.png', label: '开场', says: 'after about 1 second, before any input' },
  {
    name: '2-playing.png',
    label: '操作中',
    says: 'after about 4 seconds of input: arrow keys and WASD, space, a tap and a drag'
  },
  {
    name: '3-later.png',
    label: '几秒后',
    says: 'after about 8 seconds: more keys, Enter, and the buttons on the screen pressed one by one'
  }
];

/** How many buttons a playtest presses, one after another, on the screens they lead to. */
const PRESSED_BUTTONS = 4;

/**
 * The words of a button that changes a setting or leaves the game rather than plays it: its settings, its language,
 * its sound, a save, quitting, resetting, the full screen, in Simplified or Traditional Chinese or in English. A
 * playtest passes over them: one pressed a game's language button, and the agent saw its Chinese game in English from
 * then on; another pressed a Traditional-Chinese mahjong game's 聲音, 儲存 and 設定 instead of playing it.
 */
const SETTING_BUTTON =
  /中文|英文|English|\bEN\b|\bZH\b|语言|語言|繁中|简中|簡中|繁体|繁體|简体|簡體|Language|音效|音乐|音樂|声音|聲音|静音|靜音|Sound|Music|Mute|Audio|保存|儲存|存档|存檔|读档|讀檔|删除|刪除|Save|Load|Delete|退出|Quit|Exit|重置|重設|清空|Reset|全屏|全螢幕|Fullscreen|设置|設置|设定|設定|选项|選項|Settings|Options/i;

/** Whether a button's words name a setting or a way out of the game (`SETTING_BUTTON`), which a playtest passes over. */
export function settingButton(words) {
  return SETTING_BUTTON.test(String(words || ''));
}

/** How many screens of a game playing itself keep a picture, the first time each shows. */
const SCENE_SHOTS = 3;

/** A page that draws fewer frames than this in a second is slow (`holdSlowGame`). */
const SLOW_FRAMES = 20;

/** Executed in the page from its start: when it drew its last frames, up to as many as tell a slow page. */
function noteFrames(count) {
  const drawn = (window.__wingDrawn = []);
  const note = () => {
    drawn.push(performance.now());
    if (drawn.length > count) drawn.shift();
    requestAnimationFrame(note);
  };
  requestAnimationFrame(note);
}

/**
 * Executed in the page: stops a game that draws fewer than `count` frames a second, once it shows something newer than
 * when this was asked, or stands still, and the stage's start screen is gone, `patience` milliseconds at most. Resolves
 * with whether it did. A page whose frames nobody notes (`noteFrames`), and a faster one, are left alone.
 *
 * The world of a 3D game has a loop of its own and is held as well: drawing on, it kept the browser from the picture as
 * before, while the game itself stood still and lost the time it had to play.
 */
export async function holdSlowGame({ count, patience }) {
  const { app, browser } = window.__wingController?.runtime?.rawGame ?? {};
  const loop = browser?.loop;
  const drawn = window.__wingDrawn;
  if (!drawn || loop?.state !== 'running') return false;
  const now = performance.now();
  if (drawn.length >= count && now - drawn[0] <= 1000) return false;
  const world = app?.view && !app.view.paused ? app.renderer.info : null;
  let before = loop.snapshot();
  let seen = world?.frame;
  const shown = () => {
    const at = loop.snapshot();
    // The first step after a stop takes no time. What it draws is what the picture before this one showed: four moments
    // of a fight were one picture four times.
    if (at.seconds === before.seconds) {
      before = at;
      seen = world?.frame;
    }
    // A world sits out each frame that comes late, so it is not waited for without end.
    if (world && world.frame === seen && at.steps < before.steps + 8) return false;
    return at.frames > before.frames || (at.steps > before.steps + 1 && at.skipped === before.skipped);
  };
  while (
    loop.state === 'running' &&
    performance.now() - now < patience &&
    !(shown() && !document.getElementById('egret-boot-splash'))
  )
    await new Promise(resolve => requestAnimationFrame(resolve));
  if (loop.state !== 'running') return false;
  loop.stop();
  const view = app?.view;
  if (view && !view.paused) {
    view.paused = true;
    window.__wingHeldView = view;
  }
  return true;
}

/** Executed in the page: lets a game that `holdSlowGame` stopped go on. Its frames are counted anew. */
export function releaseGame() {
  const loop = window.__wingController?.runtime?.rawGame?.browser?.loop;
  if (window.__wingHeldView) window.__wingHeldView.paused = false;
  delete window.__wingHeldView;
  if (window.__wingDrawn) window.__wingDrawn.length = 0;
  if (loop?.state === 'idle') loop.start();
}

/**
 * A picture of the page (`page.screenshot`), for which a slow game stands still. Without a graphics card the processor
 * draws, and a game that draws one frame after another leaves a browser no time for the picture: of a game at one frame
 * a second it took six seconds, on a Windows runner more than the thirty a step may take, and the playtest ended there.
 * Of the same game standing still it took a quarter of a second.
 */
export async function takePicture(page, options) {
  const held = await page.evaluate(holdSlowGame, { count: SLOW_FRAMES, patience: 10000 }).catch(() => false);
  const from = Date.now();
  try {
    return await page.screenshot(options);
  } finally {
    if (held) {
      await page.evaluate(releaseGame).catch(() => {});
      stoodStill.set(page, stoodStillFor(page) + Date.now() - from);
    }
  }
}

const stoodStill = new WeakMap();
/** How many milliseconds the game of `page` has stood still for its pictures so far. */
export function stoodStillFor(page) {
  return stoodStill.get(page) ?? 0;
}

/**
 * Presses Enter, then the buttons a player can press now (`getButtonTargets`), one by one, each on the screen the one
 * before led to. Resolves with each button's words and whether the game answered: what it reported with `wing.state`,
 * what it shows, or its picture changed. A page that goes away under a press ends the pressing, with what was seen.
 */
async function pressButtons(page) {
  const look = async () => ({
    ...(await page.evaluate(() => {
      const controller = window.__wingController;
      return {
        state: JSON.stringify(controller?.runtime?.latestState || {}),
        shown: (controller?.getEntityScreenBoxes?.() || []).map(box => box.label).join('|'),
        buttons: controller?.getButtonTargets?.() || []
      };
    })),
    picture: await takePicture(page, { scale: 'css', type: 'png' })
  });
  const pressed = [];
  try {
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    for (let count = 0; count < PRESSED_BUTTONS; count++) {
      const before = await look();
      const button = before.buttons.find(
        found => !settingButton(found.words) && !pressed.some(done => done.words === found.words)
      );
      if (!button) break;
      await page.mouse.click(Math.round(button.x), Math.round(button.y));
      // A panel may slide in over half a second or so.
      await page.waitForTimeout(700);
      const after = await look();
      pressed.push({
        words: button.words,
        answered: after.state !== before.state || after.shown !== before.shown || !after.picture.equals(before.picture)
      });
    }
  } catch {
    // The page reloaded or went away: what was pressed before stands.
  }
  return pressed;
}

/** Launches the same browser for playtests and a fresh look at a game after its models have changed. */
async function openBrowser(browserPath) {
  if (!browserPath) return { skipped: '没有找到 Microsoft Edge 或 Google Chrome，无法试玩截图' };
  let chromium;
  try {
    ({ chromium } = await import('playwright-core'));
  } catch {
    return { skipped: '缺少 playwright-core，无法试玩截图' };
  }
  try {
    return { browser: await chromium.launch({ executablePath: browserPath, headless: true }) };
  } catch (error) {
    return { skipped: '浏览器无法启动：' + (error?.message || error).toString().split('\n')[0] };
  }
}

/** A separate review of the deployed stage, with the browser closed even on missing assets or a failed start. */
export async function reviewComposition({ browserPath = findBrowser(), ...options }) {
  const opened = await openBrowser(browserPath);
  if (!opened.browser) return opened;
  try {
    return await captureComposition(opened.browser, options);
  } finally {
    await opened.browser.close().catch(() => {});
  }
}

/** Observe on either side of an existing picture. Missing optional editor data must not lose the picture. */
async function reviewPicture(page, shot, targets = []) {
  const observe = () => page.evaluate(readFrame, { targets }).catch(() => null);
  const before = await observe();
  const png = await takePicture(page, { path: shot.file });
  return reviewShot(shot, png, before, await observe());
}

/** Only the isolated camera review may hold a frame. Leave the ordinary playthrough and timing samples alone. */
function holdComposition(expectedSlots) {
  const controller = window.__wingController;
  const runtime = controller?.runtime;
  const state = runtime?.latestState || {};
  if (runtime?.mode !== '3d' || runtime.errors?.length) return true;
  if (
    !(runtime.frameCount >= 72) ||
    !(runtime.rawGame?.app?.renderer?.info?.triangles > 0) ||
    /^(?:loading|title|menu|intro)$/i.test(state.phase || state.scene || '')
  )
    return false;
  // For automatic reviews, prefer a registered screen of play over a loadout or a gallery. A requested
  // replacement may intentionally be shown only in one of those other rooms.
  if (!expectedSlots.length) {
    const screens = controller.sceneMeta?.() ?? [];
    const here = screens.find(s => s.id === (controller.wing?.scenes?.current || state.scene));
    if (here?.front || (here?.pause === false && screens.some(s => s.pause && !s.front))) return false;
  }
  const { ready = [], pending = [] } = controller.getModelStatus?.() || {};
  if (pending.length || (expectedSlots.length && !ready.some(id => expectedSlots.includes(id)))) return false;
  controller.setPaused?.(true);
  // Let the renderer apply the held camera before taking the first witness.
  return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))));
}

/**
 * One extra picture, after all timing samples, in a new context: no device overrides, storage or events leak back
 * to the ordinary playthrough. When the caller names replacement slots, require at least one of those models to
 * remain loaded across the capture. This records the models on stage, not which of them are visible to the camera.
 */
export async function captureComposition(
  browser,
  { url, outDir, width = 960, height = 540, timeoutMs = 30000, expectedSlots = [], figures = [] }
) {
  let page;
  const errors = [];
  try {
    const target = new URL(url);
    target.searchParams.set('quality', 'high');
    target.searchParams.set('autoplay', '1');
    page = await browser.newPage({ viewport: { width, height } });
    page.setDefaultTimeout(timeoutMs);
    page.on('pageerror', error => errors.push(String(error?.message || error)));
    const { booted, bootError } = await openStage(page, target.href, { timeoutMs, errors });
    if (!booted || bootError) return { skipped: bootError || '高画质舞台未启动' };
    const wanted = ready => !expectedSlots.length || ready.some(id => expectedSlots.includes(id));
    const waiting = frame =>
      !frame.drawn ||
      frame.pending.length ||
      !wanted(frame.ready) ||
      /^(?:loading|title|menu|intro)$/i.test(frame.state.phase || frame.state.scene || '');
    const deadline = Date.now() + Math.min(timeoutMs, 8000);
    // Allow autoplay to leave the opening screen and async assets to appear. A late load is an explicit gap.
    // Aim for the same tick on later reviews. A slow stage can continue to settle on the existing deadline.
    await page
      .waitForFunction(holdComposition, expectedSlots, { timeout: Math.max(1, Math.min(4200, timeoutMs)) })
      .catch(() => {});
    const targets = expectedSlots.concat(figures);
    let state = await page.evaluate(readFrame, { targets });
    while (
      state.mode === '3d' &&
      state.quality === 'high' &&
      !state.error &&
      !errors.length &&
      waiting(state) &&
      Date.now() < deadline
    ) {
      await page.waitForTimeout(250);
      state = await page.evaluate(readFrame, { targets });
    }
    function problem(frame) {
      if (frame.error || errors.length) return String(frame.error || errors[0]).split('\n')[0];
      if (frame.mode !== '3d' || frame.quality !== 'high') return '舞台未使用 3D 高画质';
      if (!frame.drawn) return '未检测到 3D 模型绘制';
      if (frame.pending.length) return '模型尚未载入：' + frame.pending.slice(0, 8).join('、');
      if (!wanted(frame.ready)) return '尚未看到指定的模型上场';
      if (waiting(frame) || resultsPhase(frame.state) || endedState(frame.state)) return '尚未截到实际游玩场景';
      return '';
    }
    const beforeIssue = problem(state);
    if (beforeIssue) return { skipped: beforeIssue, pending: state.pending };
    const png = await page.screenshot({ type: 'png' });
    const after = await page.evaluate(readFrame, { targets });
    const ready = state.ready.filter(id => after.ready.includes(id));
    const afterIssue = problem(after);
    if (afterIssue || !wanted(ready)) return { skipped: afterIssue || '模型在截图时已离场', pending: after.pending };
    const name = '10-composition.png';
    const file = path.join(outDir, name);
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(file, png);
    const shot = reviewShot(
      {
        name,
        file,
        label: '3D 高画质构图',
        says: '3D composition at high quality on a separate autoplay run, outside the performance sample'
      },
      png,
      state,
      after
    );
    return { ready, pending: [], projected: shot.visual.projected, shot };
  } catch (error) {
    return { skipped: String(error?.message || error).split('\n')[0] };
  } finally {
    await page?.close().catch(() => {});
  }
}

/**
 * Plays the stage at `url` in a `width` by `height` window and writes its pictures into `outDir`. Resolves with what
 * was seen: `shots` (the files and what each shows), `errors`, `fps`, `state` (the last `wing.state`), `events`,
 * `changed` (the share of the picture that differed between the first shot and the one under input, before any button
 * was pressed), `buttons` (those pressed, and whether the game answered), `names` (the names it used, `mergeNames`) and
 * `bootError`. With no browser, or when the browser cannot run, it resolves with `skipped` and why.
 */
export async function playtestGame({
  url,
  outDir,
  width = 960,
  height = 540,
  browserPath = findBrowser(),
  timeoutMs = 30000,
  autoplaySeconds = 0,
  // Intermediate milestones can skip the dedicated high-quality pass until the final review.
  checkComposition = true,
  // The game's style picture, which its 3D world is set beside after it plays itself.
  style = null,
  // The 3D slots that are figures, whose pose is drawn for their model sheets, and the triangles its 3D slots may have,
  // by their ids (`server/model-check.mjs`).
  figures = [],
  budgets = {},
  // Where to record a clip of the game playing itself after the playtest (`recordClip`): `{ file, poster, seconds }`.
  clip = null
}) {
  const opened = await openBrowser(browserPath);
  if (!opened.browser) return opened;
  const { browser } = opened;
  const errors = [];
  try {
    fs.mkdirSync(outDir, { recursive: true });
    const page = await browser.newPage({ viewport: { width, height } });
    page.setDefaultTimeout(timeoutMs);
    await page.addInitScript(noteFrames, SLOW_FRAMES);
    page.on('pageerror', error => errors.push(String(error?.message || error)));
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text());
    });
    const { booted, bootError, retried } = await openStage(page, url, { timeoutMs, errors });
    if (!booted || bootError) {
      const file = path.join(outDir, PLAYTEST_SHOTS[0].name);
      await takePicture(page, { path: file });
      return {
        shots: [{ ...PLAYTEST_SHOTS[0], file }],
        errors,
        bootError: bootError || `游戏在 ${Math.round(timeoutMs / 1000)} 秒内没有启动`,
        ...(retried ? { graphicsRetried: retried } : {}),
        fps: 0,
        state: {},
        events: [],
        changed: 0
      };
    }
    const shots = [];
    const overlaps = new Map();
    const promised = new Map();
    const art = new Map();
    const shoot = async index => {
      const file = path.join(outDir, PLAYTEST_SHOTS[index].name);
      shots.push(await reviewPicture(page, { ...PLAYTEST_SHOTS[index], file }, figures));
      await readWords(page, { overlaps, promised, art }, PLAYTEST_SHOTS[index].name);
    };
    const hold = async (key, ms) => {
      await page.keyboard.down(key);
      await page.waitForTimeout(ms);
      await page.keyboard.up(key);
    };
    const at = (fx, fy) => [Math.round(width * fx), Math.round(height * fy)];
    await page.waitForTimeout(1000);
    await shoot(0);
    await hold('ArrowRight', 700);
    await hold('ArrowUp', 400);
    await page.keyboard.press('Space');
    await hold('KeyA', 600);
    await hold('KeyW', 300);
    await page.mouse.click(...at(0.5, 0.55));
    await page.mouse.move(...at(0.45, 0.6));
    await page.mouse.down();
    await page.mouse.move(...at(0.6, 0.6), { steps: 8 });
    await page.mouse.up();
    await hold('Space', 500);
    await shoot(1);
    await hold('ArrowDown', 500);
    await hold('ArrowLeft', 800);
    await page.keyboard.press('Space');
    await page.mouse.click(...at(0.7, 0.4));
    await hold('KeyD', 900);
    await page.keyboard.press('Space');
    // A game played through menus answers Enter and its buttons rather than arrows and a tap in the middle.
    const buttons = await pressButtons(page);
    await page.waitForTimeout(400);
    await shoot(2);
    const seen = await page.evaluate(() => {
      const runtime = window.__wingController?.runtime || {};
      return {
        mode: runtime.mode,
        fps: Number(runtime.fps) || 0,
        state: runtime.latestState || {},
        events: (runtime.events || []).slice(-12).map(event => `${event.time}s ${event.kind} ${event.label}`),
        errors: (runtime.errors || []).map(String)
      };
    });
    const pictures = shots.map(shot => 'data:image/png;base64,' + fs.readFileSync(shot.file).toString('base64'));
    const changed = await page.evaluate(
      async ([first, last]) => {
        const read = async source => {
          const picture = new Image();
          picture.src = source;
          await picture.decode();
          const canvas = document.createElement('canvas');
          canvas.width = 96;
          canvas.height = 54;
          const context = canvas.getContext('2d');
          context.drawImage(picture, 0, 0, 96, 54);
          return context.getImageData(0, 0, 96, 54).data;
        };
        const [a, b] = [await read(first), await read(last)];
        let differing = 0;
        for (let at = 0; at < a.length; at += 4) {
          if (Math.abs(a[at] - b[at]) + Math.abs(a[at + 1] - b[at + 1]) + Math.abs(a[at + 2] - b[at + 2]) > 48)
            differing++;
        }
        return differing / (a.length / 4);
      },
      [pictures[0], pictures[1]]
    );
    const named = await usedNames(page);
    await page.close();
    const autoplay =
      autoplaySeconds > 0
        ? await selfPlay(browser, {
            url,
            width,
            height,
            outDir,
            seconds: autoplaySeconds,
            followActors: seen.mode === '3d',
            timeoutMs,
            art,
            style,
            figures,
            budgets
          })
        : null;
    for (const pair of autoplay?.overlaps || [])
      if (!overlaps.has(pair.a + '|' + pair.b)) overlaps.set(pair.a + '|' + pair.b, pair);
    for (const seen of autoplay?.promised || []) if (!promised.has(seen.words)) promised.set(seen.words, seen);
    // The walk's pictures the agent has not seen: screens the self-play never reached, and the game in its other language.
    const walked = autoplay?.journey && !autoplay.journey.skipped ? autoplay.journey : null;
    const reached = new Set(autoplay?.scenes || []);
    const walkShots = walked
      ? [
          ...walked.screens
            .filter(screen => !reached.has(screen.id))
            .slice(0, 4)
            .map(screen => ({
              name: screen.name,
              label: screen.id,
              says: `the screen \`${screen.id}\`, which the self-play never reached, opened with wing.scenes.goto`,
              file: screen.file
            })),
          ...(walked.language?.file
            ? [
                {
                  name: walked.language.name,
                  label: walked.language.to,
                  says: `the screen \`${walked.language.on}\` with the game's language set to ${walked.language.to === 'en' ? 'English' : 'Chinese'}`,
                  file: walked.language.file
                }
              ]
            : []),
          ...(walked.phone?.picture ? [walked.phone.picture] : [])
        ]
      : [];
    // A few seconds of the game playing itself, for the creator to watch the build grow (`build-film.mjs`).
    const recorded = clip
      ? await recordClip(browser, { url, width, height, timeoutMs, ...clip }).catch(error => ({
          skipped: String(error?.message || error).split('\n')[0]
        }))
      : null;
    const composition =
      checkComposition && seen.mode === '3d'
        ? await captureComposition(browser, { url, outDir, width, height, timeoutMs, figures })
        : null;
    return {
      ...(composition ? { composition } : {}),
      ...(recorded ? { clip: recorded } : {}),
      shots: [
        ...shots,
        ...(composition?.shot ? [composition.shot] : []),
        ...(autoplay?.sceneShots || []),
        ...(autoplay?.shot ? [autoplay.shot] : []),
        ...(autoplay?.motionShot ? [autoplay.motionShot] : []),
        ...(autoplay?.actionShot ? [autoplay.actionShot] : []),
        ...(autoplay?.models?.style?.shot ? [autoplay.models.style.shot] : []),
        ...(autoplay?.models?.shot ? [autoplay.models.shot] : []),
        ...(autoplay?.models?.sheets?.shot ? [autoplay.models.sheets.shot] : []),
        ...walkShots
      ],
      ...(walked ? { journey: walked, shell: walked.shell } : {}),
      errors: [...new Set([...errors, ...seen.errors])].slice(0, 12),
      bootError: '',
      // The browser's graphics refused the first start, which was tried again: kept for the record, not the game's.
      ...(retried ? { graphicsRetried: retried } : {}),
      fps: seen.fps,
      state: seen.state,
      events: seen.events,
      changed: Math.round(changed * 100) / 100,
      buttons,
      overlaps: [...overlaps.values()].slice(0, 8),
      promised: [...promised.values()].slice(0, 8),
      art: artOf(art),
      // The names the game used while Wing played it and while it played itself, however its code wrote them.
      names: mergeNames(named, autoplay?.names),
      ...(autoplay ? { autoplay } : {})
    };
  } catch (error) {
    return { skipped: '试玩没有完成：' + String(error?.message || error).split('\n')[0], errors };
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * Whether each system of a plan was seen at work while the game played itself: the value its `check` names in
 * `wing.state` moved as the check says (`increases`, `decreases`, or by default `changes`). The value may be one the
 * game reports inside a part of its state (`nested`): by its path, `resources.gold`, or by its own name when one path
 * alone ends in it. A system without a check is not judged, nor one named in `later`, whose milestone is not built
 * yet: it comes back `later`. Each comes back with what was seen of its value.
 */
export function checkSystems(systems = [], autoplay = null, { later = [] } = {}) {
  return systems
    .filter(system => system?.check?.key)
    .map(system => {
      const { key, expect = 'changes' } = system.check;
      if (later.includes(system.name)) {
        return { name: system.name, key, expect, ok: false, later: true, saw: 'comes with a later milestone' };
      }
      const found = reportedValue(autoplay, key);
      if (!found) return { name: system.name, key, expect, ok: false, saw: `${key} was not reported` };
      const { seen } = found;
      const numeric = typeof seen.first === 'number';
      const ok =
        expect === 'increases'
          ? numeric && seen.max > seen.first
          : expect === 'decreases'
            ? numeric && seen.min < seen.first
            : seen.changes > 0;
      return { name: system.name, key, expect, ok, saw: `${found.path} ${seen.first} → ${seen.last}` };
    });
}

/**
 * How the value named `key` moved over a self-play, with the path it was found at: a part of `wing.state` itself, or a
 * value inside one (`nested`), by its path or by its own name when one path alone ends in it: a game that keeps its
 * state by the rows of its tables reports `{ resources: { gold: 5 } }`, and a check of `gold` reads it there. Null when
 * the game reported no such value.
 */
function reportedValue(autoplay, key) {
  const series = autoplay?.series?.[key];
  if (series) return { path: key, seen: series };
  const nested = autoplay?.nested || {};
  if (nested[key]) return { path: key, seen: nested[key] };
  const ending = Object.keys(nested).filter(path => path.endsWith('.' + key));
  return ending.length === 1 ? { path: ending[0], seen: nested[ending[0]] } : null;
}

/**
 * The values a game reported inside the parts of its `wing.state`, each by its path: `resources.gold` of
 * `{ resources: { gold: 5 } }`, three levels deep and two hundred values at most. Lists are left as they are.
 */
export function nestedState(state) {
  const out = {};
  let count = 0;
  const visit = (value, prefix, level) => {
    for (const [key, inner] of Object.entries(value)) {
      if (count >= 200) return;
      const at = `${prefix}.${key}`;
      if (inner && typeof inner === 'object') {
        if (!Array.isArray(inner) && level < 3) visit(inner, at, level + 1);
      } else if (['number', 'string', 'boolean'].includes(typeof inner)) {
        out[at] = inner;
        count++;
      }
    }
  };
  for (const [key, value] of Object.entries(state || {})) {
    if (value && typeof value === 'object' && !Array.isArray(value)) visit(value, key, 1);
  }
  return out;
}

/**
 * Whether what a game reported says it shows the results of a run that has ended, where the player may still act:
 * `phase` 'results', as the task asks a game to report on such a screen. A roguelite bought its lasting upgrades there,
 * after its outcome, and a self-play that stopped at the outcome never saw them change.
 */
export function resultsPhase(state = {}) {
  return String(state?.phase ?? '').toLowerCase() === 'results';
}

/** How long a self-play is still watched once it reports an end, so that what acts on the end screen is seen. */
export const AFTER_END_MS = 4000;

/** How long at most a self-play is watched after its end while it reports its results (`resultsPhase`). */
export const RESULTS_MS = 10000;

/** The names the game on `page` used since it opened (`getUsedNames` of the runtime); null when it cannot tell. */
async function usedNames(page) {
  return page.evaluate(() => window.__wingController?.getUsedNames?.() ?? null).catch(() => null);
}

/**
 * The names two pages of a game used, together: the moments it noted, with how many times each, the sounds it played,
 * the lines it said, the screens it registers and those registered as its front. Null when neither could tell.
 */
export function mergeNames(...reports) {
  const given = reports.filter(report => report && typeof report === 'object');
  if (!given.length) return null;
  const moments = {};
  for (const report of given) {
    for (const [name, count] of Object.entries(report.moments || {})) {
      moments[name] = (moments[name] || 0) + (Number(count) || 0);
    }
  }
  const union = key => [...new Set(given.flatMap(report => (Array.isArray(report[key]) ? report[key] : [])))];
  return {
    moments,
    sounds: union('sounds'),
    voices: union('voices'),
    scenes: union('scenes'),
    fronts: union('fronts')
  };
}

/** Whether what a game reported says it has ended: an outcome, a winner, or the end scene. */
export function endedState(state = {}) {
  return (
    ['won', 'lost', 'win', 'lose', 'over', 'ended'].includes(String(state.outcome || '').toLowerCase()) ||
    Boolean(state.winner) ||
    state.gameOver === true ||
    state.scene === 'end'
  );
}

/**
 * How each value a game reported moved over a run, from samples of its `wing.state`: a number by its first and last
 * values, its least and greatest and how often it changed; anything else by its first and last values and how many
 * it took.
 */
export function stateSeries(samples) {
  const series = {};
  for (const key of new Set(samples.flatMap(sample => Object.keys(sample)))) {
    const values = samples.map(sample => sample[key]).filter(value => value !== undefined);
    if (!values.length) continue;
    const changes = values.filter(
      (value, index) => index > 0 && JSON.stringify(value) !== JSON.stringify(values[index - 1])
    ).length;
    if (values.every(value => typeof value === 'number')) {
      series[key] = {
        first: values[0],
        last: values.at(-1),
        min: Math.min(...values),
        max: Math.max(...values),
        changes
      };
    } else {
      const text = values.map(value => (typeof value === 'string' ? value : JSON.stringify(value)).slice(0, 40));
      series[key] = { first: text[0], last: text.at(-1), distinct: new Set(text).size, changes };
    }
  }
  return series;
}

/**
 * Words that tell the player of work still to come: a stand-in screen's "this opens in a later stage". All three games
 * a benchmark made showed such words while they were built (将於第五階段加入, 将在后续开放, 后续卷 · 待展), as the
 * stand-ins of later milestones are asked to say what will come there.
 */
const PROMISED_LATER = new RegExp(
  [
    '(?:将|將|会|會)(?:在|于|於)?[^。，,.!！]{0,8}(?:后续|後續|阶段|階段|版本|里程碑|之后|之後|以后|以後)[^。，,.!！]{0,4}(?:加入|开放|開放|展开|展開|推出|上线|上線|实装|實裝|实现|實現|提供|解锁|解鎖)',
    '敬请期待|敬請期待|即将(?:开放|推出|上线)|即將(?:開放|推出|上線)|(?:尚未|暂未|暫未)(?:开放|開放|实现|實現)',
    '(?:^|[·・|\\s])待(?:展|开放|開放|实现|實現)(?:$|[·・|\\s])',
    'coming soon|(?:will be|to be) (?:added|built|unlocked|available) (?:in|with) (?:a |the )?(?:later|next|future)',
    'in a (?:later|future) (?:milestone|stage|phase|version|update)'
  ].join('|'),
  'i'
);

/** Whether words on a game's screen tell the player of work still to come. */
export function promisesLater(words) {
  return PROMISED_LATER.test(String(words));
}

/** The slots a playtest saw, and those it saw only as their stand-ins. */
function artOf(art) {
  return { shown: art.size, standIns: [...art].filter(([, pictured]) => !pictured).map(([id]) => id) };
}

/**
 * Adds what the game shows now to `seen`, each once, with where it was seen: the words it draws over other words
 * (`getTextOverlaps` of the runtime) to `overlaps`, and its words that tell of work still to come to `promised`.
 * `art` keeps each slot shown, and whether it was ever seen with its picture or model (`getSlotArt`).
 */
async function readWords(page, { overlaps, promised, art = new Map() }, where) {
  const shown = await page
    .evaluate(() => ({
      pairs: window.__wingController?.getTextOverlaps?.() || [],
      words: window.__wingController?.getShownWords?.() || [],
      slots: window.__wingController?.getSlotArt?.() || { shown: [], standIns: [] }
    }))
    .catch(() => ({ pairs: [], words: [], slots: { shown: [], standIns: [] } }));
  for (const id of shown.slots.shown) art.set(id, art.get(id) === true || !shown.slots.standIns.includes(id));
  for (const pair of shown.pairs) {
    const key = pair.a + '|' + pair.b;
    if (!overlaps.has(key)) overlaps.set(key, { a: pair.a, b: pair.b, where });
  }
  for (const words of shown.words) {
    const said = String(words).slice(0, 40);
    if (!promised.has(said) && promisesLater(words)) promised.set(said, { words: said, where });
  }
}

/**
 * Waits until two pictures of the page a fifth of a second apart are the same, or `ms` have passed: a screen that just
 * opened may still flash or fade in, and one that moves for ever is pictured as it is when the time is up.
 */
async function settle(page, ms = 1500) {
  const until = Date.now() + ms;
  let last = await takePicture(page);
  while (Date.now() < until) {
    await page.waitForTimeout(200);
    const now = await takePicture(page);
    if (now.equals(last)) return;
    last = now;
  }
}

/**
 * Opens the game again with `autoplay=1`, so that it plays itself (`wing.autoplay`), and samples what it reports
 * twice a second for up to `seconds`, or until it reports an end and `AFTER_END_MS` after it, longer while it shows its
 * results (`resultsPhase`, up to `RESULTS_MS`). Keeps a picture of where it got to.
 */
/** Words of Chinese, as a screen shown in English should not hold. */
const HAN = /\p{Script=Han}/u;

/**
 * A player's walk through the game after its self-play, on the same page, so that what the self-play saved is there:
 * the front as a returning player finds it, then up to twelve registered screens with a picture of each, Escape on a
 * screen of play, and the game shown in its other language. Returns what was seen, with Wing's report of the
 * foundation (`getShellReport`). A game whose foundation is missing walks the same, and the gaps are what it shows.
 */
async function walkThrough(page, { url, outDir, timeoutMs, overlaps, promised, art }) {
  const controller = fn => page.evaluate(fn).catch(() => null);
  const { booted } = await openStage(page, url, { timeoutMs });
  if (!booted) return { skipped: 'the game did not start again after its self-play' };
  await page.waitForTimeout(900);
  const back = (await controller(() => window.__wingController?.getShellReport?.() ?? null)) || {};
  const front = { items: back.frontItems ?? [], slots: back.slots ?? [] };
  const scenes = (await controller(() => window.__wingController?.sceneMeta?.() ?? [])) || [];
  const goto = id => page.evaluate(id => window.__wingController.wing.scenes.goto(id), id).catch(() => null);
  const screens = [];
  for (const scene of scenes.slice(0, 12)) {
    const before = (await controller(() => window.__wingController.runtime.errors.length)) ?? 0;
    await goto(scene.id);
    await page.waitForTimeout(700);
    const name = `6-screen-${screens.length + 1}.png`;
    const file = path.join(outDir, name);
    await takePicture(page, { path: file });
    await readWords(page, { overlaps, promised, art }, name);
    const errors =
      (await page
        .evaluate(from => window.__wingController.runtime.errors.slice(from).map(String), before)
        .catch(() => [])) || [];
    // What a screen reader reaches of it: the controls of its semantic tree, and those without a name.
    const reach = await controller(() => window.__wingController.getSemanticsReport?.() ?? null);
    // How the screen leads the player: one action to take, read, reached and pressed on a phone (`ui-design.mjs`).
    const layout = await controller(() => window.__wingController.getUiReport?.() ?? null);
    screens.push({
      id: scene.id,
      name,
      file,
      errors: errors.slice(0, 3),
      ...(reach ? { reach: { controls: reach.controls, unnamed: reach.unnamed } } : {}),
      ...(layout ? { ui: uiFindings(layout) } : {})
    });
  }
  // Escape on the first screen that may be paused, or on the game itself when it registers none.
  const pause = { tried: false, opened: false, held: false };
  const candidates = scenes.length ? scenes.filter(scene => scene.pause && !scene.front) : [{ id: null }];
  for (const scene of candidates.slice(0, 3)) {
    if (scene.id) await goto(scene.id);
    await page.waitForTimeout(400);
    pause.tried = true;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const state = await controller(() => ({
      opened: window.__wingController.wing.pause?.paused === true,
      held: window.__wingController.runtime.rawGame?.paused === true
    }));
    if (state?.opened) {
      Object.assign(pause, state, { on: scene.id });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
      break;
    }
  }
  // The other language: words a screen still shows in Chinese once the game is set to English.
  const language = await page
    .evaluate(async () => {
      const w = window.__wingController.wing;
      const from = w.language;
      if (!w.settings?.set) return { from: null };
      const to = from === 'zh' ? 'en' : 'zh';
      w.settings.set({ language: to });
      if (w.scenes.current) await w.scenes.goto(w.scenes.current);
      return { from, to, on: w.scenes.current };
    })
    .catch(() => ({ from: null }));
  if (language.to) {
    await page.waitForTimeout(700);
    const name = '7-language.png';
    const file = path.join(outDir, name);
    await takePicture(page, { path: file });
    language.name = name;
    language.file = file;
    const words = (await controller(() => window.__wingController.getShownWords?.() ?? [])) || [];
    language.left = language.to === 'en' ? words.filter(words => HAN.test(words)).slice(0, 8) : [];
    await page
      .evaluate(from => window.__wingController.wing.settings.set({ language: from }), language.from)
      .catch(() => {});
  }
  const shell = (await controller(() => window.__wingController?.getShellReport?.() ?? null)) || null;
  const phone = await onAPhone(page, { outDir, scenes, goto }).catch(error => ({
    skipped: String(error?.message || error).split('\n')[0]
  }));
  return { front, scenes: scenes.map(scene => scene.id), screens, pause, language, shell, phone };
}

/** A phone's screen, held across or upright, in CSS pixels. */
const PHONE = { landscape: { width: 844, height: 390 }, portrait: { width: 390, height: 844 } };

/** How much slower a low-end phone's processor is taken to be than the machine the playtest runs on. */
const LOW_END_SLOWDOWN = 4;

/**
 * The game on a phone: its first screen of play at a phone's size, held as the game is held, pictured; then its frames
 * a second with the processor slowed as a low-end phone's is. The page goes back to its own size and speed after.
 */
async function onAPhone(page, { outDir, scenes, goto }) {
  const own = page.viewportSize();
  const design = await page.evaluate(() => ({
    width: window.__wingController?.runtime?.designWidth || 960,
    height: window.__wingController?.runtime?.designHeight || 540
  }));
  const held = design.width >= design.height ? 'landscape' : 'portrait';
  const play = scenes.find(scene => scene.pause && !scene.front) ?? scenes.find(scene => !scene.front);
  if (play) await goto(play.id);
  await page.setViewportSize(PHONE[held]);
  await page.waitForTimeout(900);
  const name = '9-phone.png';
  const file = path.join(outDir, name);
  const picture = await reviewPicture(page, {
    name,
    file,
    label: '手机',
    says: `the screen \`${play?.id ?? null}\` on a phone held ${held === 'landscape' ? 'across' : 'upright'}, ${PHONE[held].width}×${PHONE[held].height} CSS pixels`
  });
  let fps = null;
  let session = null;
  try {
    session = await page.context().newCDPSession(page);
    await session.send('Emulation.setCPUThrottlingRate', { rate: LOW_END_SLOWDOWN });
    await page.waitForTimeout(400);
    const before = await page.evaluate(() => Number(window.__wingPlaytestFrames) || 0);
    const started = Date.now();
    await page.waitForTimeout(2000);
    const after = await page.evaluate(() => Number(window.__wingPlaytestFrames) || 0);
    // A headless page draws as fast as it can; a phone shows at most 60 frames a second.
    fps = Math.min(60, Math.round(((after - before) * 1000) / Math.max(1, Date.now() - started)));
  } finally {
    await session?.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {});
    if (own) await page.setViewportSize(own).catch(() => {});
  }
  return { picture, held, size: PHONE[held], on: play?.id ?? null, name, file, fps, slowdown: LOW_END_SLOWDOWN };
}

async function selfPlay(
  browser,
  {
    url,
    width,
    height,
    outDir,
    seconds,
    timeoutMs,
    art = new Map(),
    walk = true,
    style = null,
    figures = [],
    budgets = {},
    followActors = false
  }
) {
  const errors = [];
  const overlaps = new Map();
  const promised = new Map();
  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(timeoutMs);
  await page.addInitScript(noteFrames, SLOW_FRAMES);
  // While Wing draws the game's models in its page.
  let drawing = false;
  page.on('pageerror', error => errors.push(String(error?.message || error)));
  page.on('console', message => {
    if (message.type() === 'error' && !drawing) errors.push(message.text());
  });
  try {
    // The page's own frames, counted against the clock: the game's frame rate runs on its scaled time, three times as
    // fast while it plays itself. Each frame also notes the screen of `wing.scenes` it shows, from the first, so that
    // a screen gone through in a moment, as a title the self-play leaves at once, is seen.
    // It also notes the first value the game reports of each part of its state: a deduction game's self-play had
    // gathered its five clues within half a second, before the first sample, which then read the value already moved.
    await page.addInitScript(() => {
      window.__wingPlaytestFrames = 0;
      window.__wingPlaytestScenes = new Set();
      window.__wingPlaytestFirstState = {};
      const count = () => {
        window.__wingPlaytestFrames++;
        const current = window.__wingController?.wing?.scenes?.current;
        if (current !== null && current !== undefined) window.__wingPlaytestScenes.add(String(current));
        const state = window.__wingController?.runtime?.latestState;
        if (state && typeof state === 'object')
          for (const [key, value] of Object.entries(state))
            if (!(key in window.__wingPlaytestFirstState)) window.__wingPlaytestFirstState[key] = value;
        requestAnimationFrame(count);
      };
      requestAnimationFrame(count);
    });
    const { booted } = await openStage(page, url + (url.includes('?') ? '&' : '?') + 'autoplay=1', {
      timeoutMs,
      errors
    });
    if (!booted) return { seconds: 0, samples: 0, series: {}, ended: false, final: {}, errors, bootError: '没有启动' };
    const samples = [];
    const started = Date.now();
    // How long it has played. Where the processor draws, the first picture of a world may wait many seconds for it, and
    // the game stands still meanwhile: a shooter never fired in the time that was left of its 25 seconds.
    const played = () => Date.now() - started - stoodStillFor(page);
    let ended = false;
    // Once the self-play reports an end, it is watched for a few seconds more, and as long as it shows its results:
    // a roguelite bought its lasting upgrades on its results screen, and a self-play that stopped at the outcome never
    // saw them change. Its end is pictured as it first shows, and the last report of an end is its outcome.
    let endedAt = 0;
    let endedAfter = 0;
    let finalState = null;
    let endPicture = null;
    let endMoments = null;
    const watching = () => {
      if (!ended) return played() < seconds * 1000;
      const since = Date.now() - endedAt;
      return since < AFTER_END_MS || (since < RESULTS_MS && resultsPhase(samples.at(-1)));
    };
    // Each screen the game shows while it plays itself, by the scene it reports or the one `wing.scenes` holds, and a
    // picture of the first few the first time each shows.
    const scenes = [];
    const sceneShots = [];
    // The ids of `wing.scenes` it reached, apart from the names the game reports, to tell the registered screens never
    // shown.
    const reached = new Set();
    let lowestFps = 0;
    let modelsKept = 0;
    // The world when the most things of its 3D models stood on its stage, set beside the style picture: the end screen
    // of a tower defence covered it with a panel.
    let world = null;
    let worldMost = 0;
    let modelView = null;
    let last = { frames: await page.evaluate(() => Number(window.__wingPlaytestFrames) || 0), at: Date.now() };
    // A picture holds the page up for a moment: the frame rate is read once a second has gone by since the last.
    let settledAt = started + 1500;
    // Four moments of play, taken while the game plays rather than once it has ended: a card game's self-play reached
    // its end screen, and four pictures of a still screen read as a game in which nothing moves.
    let moments = null;
    const tracking = [];
    const motionAfter = Math.min(MOTION_AFTER_MS, seconds * 1000 * 0.4);
    while (watching()) {
      await page.waitForTimeout(500);
      const now = await page.evaluate(() => {
        const controller = window.__wingController;
        const current = controller?.wing?.scenes?.current;
        return {
          state: { ...(controller?.runtime?.latestState || {}) },
          scene: current === null || current === undefined ? null : String(current),
          frames: Number(window.__wingPlaytestFrames) || 0
        };
      });
      const { state } = now;
      samples.push(state);
      if (ended) {
        // After its end the game is only watched: what it reports and the screens it shows.
        if (now.scene) reached.add(now.scene);
        const scene = typeof state.scene === 'string' && state.scene ? state.scene : now.scene;
        if (scene && !scenes.includes(scene)) scenes.push(scene);
        if (endedState(state)) finalState = state;
        continue;
      }
      // The models of the screens it goes through, read as they come: its end screen may show none of them.
      if (samples.length % 4 === 1) {
        const kept = await collectModels(page);
        if (kept > modelsKept) settledAt = Date.now() + 1000;
        modelsKept = kept;
        // Reuse the sampling cadence. A GLB-only game has no stand-ins but still needs binding evidence.
        const view = endedState(state) ? null : await page.evaluate(sampleModelView).catch(() => null);
        if (
          view &&
          (!modelView ||
            view.ready.length > modelView.ready.length ||
            (view.ready.length === modelView.ready.length && view.count >= modelView.count))
        ) {
          modelView = { ...view, sample: samples.length };
        }
        const onStage = style ? view?.count || 0 : 0;
        if (onStage > worldMost) {
          worldMost = onStage;
          world = (await takePicture(page).catch(() => null)) || world;
          settledAt = Date.now() + 1000;
        }
      }
      const at = Date.now();
      const fps = at > last.at ? Math.round(((now.frames - last.frames) * 1000) / (at - last.at)) : 0;
      last = { frames: now.frames, at };
      if (now.scene) reached.add(now.scene);
      const scene = typeof state.scene === 'string' && state.scene ? state.scene : now.scene;
      if (scene && !scenes.includes(scene)) {
        scenes.push(scene);
        if (sceneShots.length < SCENE_SHOTS && !endedState(state)) {
          const name = `5-scene-${sceneShots.length + 1}.png`;
          const file = path.join(outDir, name);
          await takePicture(page, { path: file });
          await readWords(page, { overlaps, promised, art }, name);
          modelsKept = await collectModels(page);
          settledAt = Date.now() + 1000;
          sceneShots.push({
            name,
            label: `自动试玩：${scene}`,
            says: `while the game played itself, the first time it showed the screen "${scene}"`,
            file
          });
          continue;
        }
      }
      if (at > settledAt && fps > 0) lowestFps = lowestFps ? Math.min(lowestFps, fps) : fps;
      if (endedState(state)) {
        ended = true;
        endedAfter = played();
        finalState = state;
        // An end screen may flash or fade in as it opens: a mahjong game's last picture was taken under its flash,
        // dimmed all over, as the end is read the moment it is reported.
        await settle(page);
        endPicture = await takePicture(page);
        await readWords(page, { overlaps, promised, art }, '4-autoplay.png');
        if (!moments) endMoments = await fourMoments(page);
        endedAt = Date.now();
        continue;
      }
      if (!moments && played() >= motionAfter) {
        moments = await fourMoments(page, followActors ? tracking : null, figures);
        settledAt = Date.now() + 1000;
      }
    }
    // A self-play that ended, or ran out, before a reading away from its pictures has its frame rate read once more,
    // after the last picture settles: a run on a slow machine may show its screens and end within a few seconds.
    if (!lowestFps) {
      const frames = () => page.evaluate(() => Number(window.__wingPlaytestFrames) || 0);
      await page.waitForTimeout(Math.max(0, settledAt - Date.now()));
      const from = { frames: await frames(), at: Date.now() };
      await page.waitForTimeout(500);
      const to = { frames: await frames(), at: Date.now() };
      if (to.at > from.at) lowestFps = Math.max(0, Math.round(((to.frames - from.frames) * 1000) / (to.at - from.at)));
    }
    const registered = await page.evaluate(() =>
      (window.__wingController?.wing?.scenes?.list?.() || []).map(scene => String(scene.id))
    );
    for (const id of await page.evaluate(() => [...(window.__wingPlaytestScenes || [])])) reached.add(id);
    // Four moments of the self-play a sixth of a second apart, in one picture: stills hide what moves, and a game whose
    // characters stand frozen looked as finished as one that lives. A self-play that ended before they were taken
    // shows its end, whose movement is not judged. Then what the game did to answer its player.
    const playing = Boolean(moments);
    const motion = motionSheet(
      moments ?? endMoments ?? (await fourMoments(page)),
      path.join(outDir, '8-motion.png'),
      tracking
    );
    const answered = await page.evaluate(() => window.__wingController?.getFeelReport?.() ?? null).catch(() => null);
    const feel = answered ? feelOf(answered, playing ? motion.moved : null) : null;
    // The end as it first showed, or where the self-play got to when its time was up.
    const file = path.join(outDir, '4-autoplay.png');
    if (endPicture) fs.writeFileSync(file, endPicture);
    else {
      await takePicture(page, { path: file });
      await readWords(page, { overlaps, promised, art }, '4-autoplay.png');
    }
    const pictured = Math.round((endPicture ? endedAfter : played()) / 1000);
    const names = await usedNames(page);
    // The models the game builds in code, checked and drawn from four sides, and the game as it played beside its
    // style picture (`server/model-check.mjs`).
    // What the browser says as Wing draws the models is not the game's, as a material that asks for more than the
    // picture gives; what the game throws meanwhile is, and is kept.
    drawing = true;
    const models = await inspectModels(page, { outDir, style, played: world || file, figures, budgets }).catch(
      error => ({ skipped: String(error?.message || error).split('\n')[0] })
    );
    drawing = false;
    const firstState = await page.evaluate(() => ({ ...(window.__wingPlaytestFirstState || {}) })).catch(() => ({}));
    const runtimeErrors = await page.evaluate(() => (window.__wingController?.runtime?.errors || []).map(String));
    const elapsed = Math.round((Date.now() - started) / 1000);
    // The self-play's own errors, before the walk opens screens out of their order on the same page: the walk reports
    // what it met by screen.
    const ownErrors = [...new Set([...errors, ...runtimeErrors])].slice(0, 12);
    // Then a player's walk through it, on the same page and its saves.
    const journey = walk
      ? await walkThrough(page, { url, outDir, timeoutMs, overlaps, promised, art }).catch(error => ({
          skipped: String(error?.message || error).split('\n')[0]
        }))
      : null;
    const nested = stateSeries([firstState, ...samples].map(nestedState));
    return {
      ...(journey ? { journey } : {}),
      seconds: elapsed,
      samples: samples.length,
      // From the first value the game reported of each part of its state: one moved before the first sample counts.
      series: stateSeries([firstState, ...samples]),
      // The values inside the parts of its state, by their paths (`nestedState`).
      ...(Object.keys(nested).length ? { nested } : {}),
      ended,
      final: finalState || samples.at(-1) || {},
      ...(names ? { names } : {}),
      errors: ownErrors,
      scenes: [...new Set([...scenes, ...reached])].slice(0, 16),
      unseen: registered.filter(id => !reached.has(id) && !scenes.includes(id)),
      lowestFps,
      overlaps: [...overlaps.values()],
      promised: [...promised.values()],
      sceneShots,
      ...(feel ? { feel } : {}),
      ...(motion.file
        ? {
            motionShot: {
              name: '8-motion.png',
              label: '动态',
              says: playing
                ? 'four moments during play, with 160 ms waits between captures, left to right then top to bottom. What moves between them?'
                : 'four moments on the screen the self-play ended on, with 160 ms waits between captures, left to right then top to bottom',
              file: motion.file
            }
          }
        : {}),
      ...(models ? { models } : {}),
      ...(modelView ? { modelView } : {}),
      ...(motion.actionShot ? { actionShot: motion.actionShot } : {}),
      ...(followActors && !motion.actionShot ? { actionGap: true } : {}),
      shot: {
        name: '4-autoplay.png',
        label: '自动试玩',
        says: `after about ${pictured} seconds of the game playing itself (wing.autoplay)${endPicture ? ', as its end showed' : ''}`,
        file
      }
    };
  } finally {
    await page.close().catch(() => {});
  }
}

/**
 * Whether Playwright records a page's video on this machine: it encodes the video with an ffmpeg of its own, which is
 * there where Playwright's browsers were installed and not in a Wing installed without them. Null until a recording
 * tells.
 */
let pageVideo = null;

/**
 * Records `seconds` of the game on the stage at `url` playing itself (`autoplay=1`), `width` by `height`, into `file`, a
 * WebM, with a picture of its middle in `poster`, a JPEG. Where Playwright's ffmpeg is installed, Playwright records the
 * page (`recordVideo`); elsewhere the game's canvas is recorded in the page (`captureStream` and `MediaRecorder`), which
 * every Chromium can. `by` asks for one of the two (`'video'` or `'canvas'`). Resolves with `{ file, poster, seconds,
 * start, width, height, by }`, `start` being where in the video the game has started, or with `skipped` and why. It
 * never rejects, and what has no time limit of its own is given one: a page that crashes or goes away while it records
 * loses the clip, never the build.
 */
export async function recordClip(
  browser,
  { url, width, height, seconds = 8, file, poster, timeoutMs = 30000, by = null }
) {
  try {
    const target = url + (url.includes('?') ? '&' : '?') + 'autoplay=1';
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (by === 'video' || (!by && pageVideo !== false)) {
      const made = await clipOfPage(browser, { target, width, height, seconds, file, poster, timeoutMs }).catch(
        error => ({ failed: firstLine(error) })
      );
      if (!made.failed) {
        pageVideo = true;
        return made;
      }
      if (by) return { skipped: made.failed };
      // Playwright without its ffmpeg records no page: the canvas is recorded instead, from now on.
      if (/ffmpeg|Executable doesn't exist/i.test(made.failed)) pageVideo = false;
    }
    return await clipOfCanvas(browser, { target, width, height, seconds, file, poster, timeoutMs });
  } catch (error) {
    return { skipped: firstLine(error) };
  }
}

/** The first line of what an error says. */
function firstLine(error) {
  return String(error?.message || error).split('\n')[0];
}

/**
 * What `promise` comes to, its outcome handled from this moment on: its value, `{ failed }` with what it rejected
 * with, or `late` when it has not settled within `ms`. It never rejects.
 */
function settledWithin(promise, ms, late) {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(late), ms);
    Promise.resolve(promise).then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      error => {
        clearTimeout(timer);
        resolve({ failed: firstLine(error) });
      }
    );
  });
}

/** A clip of the page as Playwright records it, from the page's start: the game starts `start` seconds in. */
async function clipOfPage(browser, { target, width, height, seconds, file, poster, timeoutMs }) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-clip-'));
  let context = null;
  try {
    context = await browser.newContext({
      viewport: { width, height },
      recordVideo: { dir: folder, size: { width, height } }
    });
    const opened = Date.now();
    const page = await context.newPage();
    page.setDefaultTimeout(timeoutMs);
    const { booted, bootError } = await openStage(page, target, { timeoutMs });
    if (!booted || bootError) return { skipped: bootError || '游戏没有启动' };
    // The first frames after the start may still show the page coming up.
    await page.waitForTimeout(400);
    const start = (Date.now() - opened) / 1000;
    await page.waitForTimeout((seconds * 1000) / 2);
    await page.screenshot({ path: poster, type: 'jpeg', quality: 80 });
    await page.waitForTimeout((seconds * 1000) / 2);
    const video = page.video();
    await context.close();
    // Saved in the recording's own folder first, so that a save given up on never writes into the film after.
    const saved = path.join(folder, 'clip.webm');
    const outcome = await settledWithin(video.saveAs(saved), timeoutMs, { failed: '录像没有及时保存' });
    if (outcome?.failed) throw new Error(outcome.failed);
    fs.copyFileSync(saved, file);
    return { file, poster, seconds, start, width, height, by: 'video' };
  } finally {
    await context?.close().catch(() => {});
    try {
      fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    } catch {}
  }
}

/** A clip of the game's canvas, recorded in the page from the moment it has started. */
async function clipOfCanvas(browser, { target, width, height, seconds, file, poster, timeoutMs }) {
  const page = await browser.newPage({ viewport: { width, height } });
  try {
    page.setDefaultTimeout(timeoutMs + seconds * 1000);
    const { booted, bootError } = await openStage(page, target, { timeoutMs });
    if (!booted || bootError) return { skipped: bootError || '游戏没有启动' };
    await page.waitForTimeout(400);
    // The recording's outcome is handled from the moment it starts: a page that crashes or closes while the poster is
    // taken rejects it, and the build must not hear of that. A page evaluation has no time limit of its own.
    const recording = settledWithin(
      page.evaluate(async ms => {
        const canvas = window.__wingController?.runtime?.rawGame?.canvas || document.querySelector('canvas');
        if (!canvas?.captureStream || typeof MediaRecorder === 'undefined')
          return { error: '页面里没有可以录制的画布' };
        const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(kind =>
          MediaRecorder.isTypeSupported(kind)
        );
        if (!type) return { error: '浏览器不能录制 WebM' };
        const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 1_600_000 });
        const chunks = [];
        recorder.ondataavailable = event => {
          if (event.data.size) chunks.push(event.data);
        };
        const stopped = new Promise(resolve => {
          recorder.onstop = resolve;
        });
        recorder.start(1000);
        await new Promise(resolve => setTimeout(resolve, ms));
        recorder.stop();
        await stopped;
        const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
        let text = '';
        for (let at = 0; at < bytes.length; at += 0x8000)
          text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
        return { data: btoa(text), width: canvas.width, height: canvas.height };
      }, seconds * 1000),
      seconds * 1000 + timeoutMs,
      { error: '录制没有在时限内结束' }
    );
    await page.waitForTimeout((seconds * 1000) / 2);
    await page.screenshot({ path: poster, type: 'jpeg', quality: 80 }).catch(() => {});
    const made = await recording;
    if (made?.failed) return { skipped: `录制中断：${made.failed}` };
    if (made?.error || !made?.data) return { skipped: made?.error || '没有录到画面' };
    fs.writeFileSync(file, Buffer.from(made.data, 'base64'));
    return { file, poster, seconds, start: 0, width: made.width, height: made.height, by: 'canvas' };
  } finally {
    await page.close().catch(() => {});
  }
}

/**
 * A start the browser's graphics refused rather than the game: a WebGL2 or WebGPU host, or a 3D renderer, that could
 * not start or lost its context while starting. On a Windows runner without a GPU, the first page of a fresh headless
 * Edge to start WebGL2 failed so in some runs, while the same game started on the next try.
 */
const GRAPHICS_START_FAILED =
  /\b(?:WEBGL2_START_FAILED|WEBGL2_CONTEXT_UNAVAILABLE|WEBGL2_CONTEXT_LOST|WEBGPU_START_FAILED|WEBGPU_DEVICE_FAILED|WEBGPU_DEVICE_LOST|WORLD3D_CONTEXT_UNAVAILABLE|WORLD3D_CONTEXT_LOST)\b/;

/**
 * Opens the stage at `url` in `page` and waits until its game starts or says why it did not. A start the browser's
 * graphics refused is tried once more, a second later, and what the first start reported (`errors` from `mark` on) is
 * left out of the playtest's own: it said nothing of the game. Resolves with whether it started, its boot error, and
 * the first start's error when it was tried again.
 */
async function openStage(page, url, { timeoutMs, errors, mark = errors?.length ?? 0 }) {
  const open = async () => {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const booted = await page
      .waitForFunction(() => window.__stageBootError || window.__wingController?.runtime?.rawGame, null, {
        timeout: timeoutMs
      })
      .then(
        () => true,
        () => false
      );
    const bootError = await page.evaluate(() => window.__stageBootError || '').catch(() => '');
    return { booted, bootError };
  };
  const first = await open();
  if (!GRAPHICS_START_FAILED.test(first.bootError)) return first;
  await page.waitForTimeout(1000);
  if (errors) errors.splice(mark);
  const second = await open();
  // Refused twice, the start is told with the browser's version, its WebGL renderer and whether WebGPU is there: a
  // log then tells a machine without graphics, as a CI runner, from a fault of the game.
  if (GRAPHICS_START_FAILED.test(second.bootError)) {
    second.bootError += ` | Graphics: ${graphicsLine(await graphicsInfo(page))}`;
  }
  return { ...second, retried: first.bootError };
}

// Executed in the playtest page. Return bounded data only, never scene objects, asset URLs or pixels.
// Slot status cannot establish visibility in the camera frustum or the identity of a custom direct mesh.
export function sampleModelView(page = window) {
  const controller = page.__wingController;
  const holders = controller?.getStandIns?.() || [];
  const status = controller?.getModelStatus?.();
  if (!holders.length && !status?.ready?.length && !status?.pending?.length) return null;
  const names = ids => (ids || []).slice(0, 8).map(id => String(id).slice(0, 64));
  const canvases = [];
  for (const canvas of page.document.querySelectorAll('canvas:not([data-wing-overlay])')) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    canvases.push({
      css: [Math.round(rect.width), Math.round(rect.height)],
      buffer: [canvas.width, canvas.height]
    });
    if (canvases.length === 3) break;
  }
  return {
    count: holders.reduce((sum, entry) => sum + (Number(entry.count) || 0), 0),
    standIns: names(holders.map(entry => entry.slotId)),
    ready: names(status?.ready),
    pending: names(status?.pending),
    statusKnown: !!status,
    canvases
  };
}

/** How far into a self-play its four moments of play are taken, at most: before most self-plays reach an end. */
const MOTION_AFTER_MS = 8000;

/** Leave 160 ms between captures. Bracket each tracked screenshot, which can itself span several ticks. */
async function fourMoments(page, tracking, targets = []) {
  const sample = () => page.evaluate(readFrame, { targets, followActors: true }).catch(() => null);
  const moments = [];
  for (let at = 0; at < 4; at++) {
    if (at) await page.waitForTimeout(160);
    const before = tracking ? await sample() : null;
    moments.push(await takePicture(page));
    if (tracking) tracking.push({ before, after: await sample() });
  }
  return moments;
}

/**
 * Four pictures of a stage, side by side two by two at half their size, written to `file`; with how much of the
 * stage changed from the first to the last, as the share of its pixels that moved. `file` is null when the pictures
 * could not be read.
 */
export function motionSheet(buffers, file, tracking) {
  try {
    const frames = buffers.map(buffer => decodePngToRgba(buffer));
    const { width, height } = frames[0];
    const half = { width: Math.floor(width / 2), height: Math.floor(height / 2) };
    const out = Buffer.alloc(half.width * 2 * half.height * 2 * 4);
    frames.forEach((frame, at) => {
      const left = (at % 2) * half.width;
      const top = Math.floor(at / 2) * half.height;
      for (let y = 0; y < half.height; y++) {
        for (let x = 0; x < half.width; x++) {
          const from = (y * 2 * frame.width + x * 2) * 4;
          const to = ((top + y) * half.width * 2 + left + x) * 4;
          out.set(frame.rgba.subarray(from, from + 4), to);
        }
      }
    });
    fs.writeFileSync(file, encodeRgbaToPng(half.width * 2, half.height * 2, out));
    // Every fourth pixel of each moment against the one before: the most that changed between two of them. A thing that
    // swings back and forth may stand where it stood a half second earlier.
    let moved = 0;
    for (let at = 1; at < frames.length; at++) {
      const [before, after] = [frames[at - 1], frames[at]];
      let changed = 0;
      let counted = 0;
      for (let pixel = 0; pixel < before.rgba.length && pixel < after.rgba.length; pixel += 16) {
        counted++;
        const difference =
          Math.abs(before.rgba[pixel] - after.rgba[pixel]) +
          Math.abs(before.rgba[pixel + 1] - after.rgba[pixel + 1]) +
          Math.abs(before.rgba[pixel + 2] - after.rgba[pixel + 2]);
        if (difference > 48) changed++;
      }
      if (counted) moved = Math.max(moved, changed / counted);
    }
    const result = { file, moved: Math.round(moved * 1000) / 1000 };
    if (tracking?.length) {
      try {
        const study = actionStudy(frames, tracking);
        if (study) {
          const name = '8-motion-focus.png';
          const target = path.join(path.dirname(file), name);
          fs.writeFileSync(target, study.png);
          result.actionShot = { name, file: target, label: '动作局部', says: study.says };
        }
      } catch {
        // Optional actor evidence must never suppress the ordinary motion sheet.
      }
    }
    return result;
  } catch {
    return { file: null, moved: 0 };
  }
}

/**
 * What a game did to answer its player while it played itself, per minute of its own time: its feedback (tweens,
 * bursts, shakes, flashes, hit stops, Wing's juice and actors' actions) and its sounds, with the counts, the actors
 * Wing animates against the pictures drawn bare, and the share of the stage that moved.
 */
export function feelOf(report, moved = 0) {
  const minutes = Math.max(1 / 60, (Number(report.seconds) || 0) / 60);
  const feedback =
    report.tweens + report.bursts + report.shakes + report.flashes + report.hitStops + report.juice + report.acts;
  return {
    seconds: Math.round(Number(report.seconds) || 0),
    counts: Object.fromEntries(
      [
        'tweens',
        'bursts',
        'shakes',
        'flashes',
        'hitStops',
        'juice',
        'acts',
        'sounds',
        'music',
        'slotActors',
        'images'
      ].map(key => [key, Number(report[key]) || 0])
    ),
    perMinute: { feedback: Math.round(feedback / minutes), sounds: Math.round(report.sounds / minutes) },
    moved
  };
}

/**
 * What an AI is told of a playtest, with the pictures named as `names` gives them (paths, or attachments). With `edit`
 * the pictures are compared with the change the creator asked for rather than with a new game's description. With
 * `built` and `of`, the game holds only its first `built` milestones of `of`, and is judged as that. Words that promise
 * what is not there are built only for a game that is to be whole now: a new one with every milestone, or an edit that
 * builds the last (`completing`).
 */
export function describePlaytest(
  report,
  {
    round = 1,
    width = 960,
    height = 540,
    names = report.shots?.map(shot => shot.file) || [],
    edit = false,
    completing = false,
    built = 0,
    of = 0,
    cards = false
  } = {}
) {
  // A plan without cards has stand-ins for its later milestones, which say what will come there: their words are wrong
  // only once the game is whole. With cards (`hasCards`), each milestone brings its own screens and leaves none empty.
  const partial = Boolean(built && built < of);
  const promised = partial && !cards ? [] : report.promised || [];
  return [
    `PLAYTEST, round ${round}. ${seenLines(report, { width, height, names }).join('\n')}`,
    ...(promised.length
      ? [
          `Words on the screen that still tell the player of work to come: ${promised
            .map(seen => `「${seen.words}」 (${pictureOf(report, seen.where)})`)
            .join(', ')}. ${
            partial || (edit && !completing)
              ? 'The player is told nothing of what is not there yet: take them out with what leads to them, and do not build it now.'
              : 'The game is to be whole now: build what they promise, or take them out with what leads to them.'
          } Words of the game's own story are not meant.`
        ]
      : []),
    edit
      ? 'Look at each picture as the creator would, and compare it with what the creator asked in AGENTS.md. Does the change show, and does it work? Does the player character still answer the input? Is anything that worked before now broken, unreadable, overlapping, off-screen, too small or too dark?'
      : built && built < of
        ? `Look at each picture as the creator would. The game holds milestones 1 to ${built} of the ${of} in plan.json, and the others come later: judge it as that. Does it play its core on its own, from start to a result? Does it look finished, in one style, with the goal clear? Does the player character answer the input? Is anything broken, unreadable, overlapping, off-screen, too small or too dark? Do not build later milestones now.`
        : 'Look at each picture as the creator would, and compare it with the description, "What done means" in AGENTS.md and the systems of plan.json. Is it the described game? Does it look finished, in one style, with the goal clear? Does the player character answer the input? Is anything broken, unreadable, overlapping, off-screen, too small or too dark?',
    'Fix what is wrong in the files. Then reply with one line saying what you changed, or with DONE if nothing needs changing.'
  ].join('\n');
}

/**
 * What an agent is told between two milestones of what Wing saw when it played the game, to fix with the next
 * milestone: the pictures, named as `names` gives them, the errors and what the game reported.
 */
export function describeLook(
  report,
  { width = 960, height = 540, names = report.shots?.map(shot => shot.file) || [] } = {}
) {
  if (report.skipped) return '';
  return [
    `HOW THE GAME LOOKS NOW. ${seenLines(report, { width, height, names }).join('\n')}`,
    'Fix what these show to be broken while you build this milestone.'
  ].join('\n');
}

/** The picture of a playtest named `where`, as the agent is told of it: by its number. */
function pictureOf(report, where) {
  const at = (report.shots || []).findIndex(shot => shot.name === where);
  return at >= 0 ? `picture ${at + 1}` : where;
}

/** What a playtest saw, line by line: the pictures, the errors, the frame rate, the change and the game's reports. */
function seenLines(report, { width, height, names }) {
  const lines = [
    `Wing ran your game in a browser at ${width}×${height}, played it as a new player would and kept these pictures:`
  ];
  (report.shots || []).forEach((shot, index) => lines.push(`${index + 1}. ${names[index] ?? shot.name}: ${shot.says}`));
  lines.push(...compositionLines(report));
  if (report.bootError) lines.push(`The game did not start: ${report.bootError}`);
  lines.push(
    report.errors?.length
      ? `Errors on the page:\n${report.errors.map(error => '- ' + error).join('\n')}`
      : 'Errors on the page: none.'
  );
  // A frame can fit the capture limits and still exceed a backend's preparation
  // budget. Keep the original error and point the next edit at the failing stage.
  const faults = [
    report.bootError,
    ...(report.errors || []),
    report.autoplay?.bootError,
    ...(report.autoplay?.errors || [])
  ].join('\n');
  const captureFailed = /FRAME_BUDGET_EXCEEDED/i.test(faults);
  const preparationFailed = /Geometry preparation budget/i.test(faults);
  if (captureFailed || preparationFailed) {
    lines.push(
      'Isolate the heaviest visible layer in a local run and restore it after measuring. Count repeated decorations, curved strokes and the busiest particle burst. Preserve the subject, collision shapes and controls.',
      ...(preparationFailed
        ? [
            'Geometry preparation failed. Even a frame below the triangle cap can fail here. Simplify complex paths and clipping or bake static detail to a shared image.'
          ]
        : []),
      ...(captureFailed
        ? [
            'Frame capture failed. Check nodes, commands, materials, distinct meshes and triangles before picking a fix. A static vector still counts each time it is drawn.'
          ]
        : []),
      'Keep the engine limits. Replay the opening, peak action and restart on the same backend. A successful build alone does not verify a rendered frame.'
    );
  }
  if (!report.bootError) {
    lines.push(`Frames per second: ${report.fps}.`);
    lines.push(
      `The picture changed under input: ${report.changed >= 0.01 ? `yes (${Math.round(report.changed * 100)}% of it)` : 'barely or not at all: the player may not be able to tell that anything answers them'}.`
    );
    if (report.buttons?.length) {
      const dead = report.buttons.filter(button => !button.answered).map(button => `「${button.words}」`);
      lines.push(
        `Wing pressed Enter and these buttons on the screen, one by one: ${report.buttons.map(button => `「${button.words}」`).join(', ')}. ${
          dead.length
            ? `Nothing Wing could see changed after ${dead.join(', ')}: neither what the game reported nor what it shows.`
            : 'The game answered each.'
        }`
      );
    }
    if (report.overlaps?.length) {
      lines.push(
        `Words the game draws over other words, so that neither reads: ${report.overlaps
          .map(pair => `「${pair.a}」 over 「${pair.b}」 (${pictureOf(report, pair.where)})`)
          .join(', ')}. Move one of each pair, shorten it or give the screen more room.`
      );
    }
    if (report.art?.standIns?.length) {
      lines.push(
        `Things the game showed only as plain stand-ins, with no picture of their own or of their kind: ${report.art.standIns
          .slice(0, 24)
          .map(id => '\`' + id + '\`')
          .join(
            ', '
          )} (${report.art.standIns.length} of the ${report.art.shown} slots it showed). Every character, creature, item and place is a picture in the game's style (see Art in AGENTS.md): draw each, or the picture of its kind.`
      );
    }
    lines.push(`What the game last reported with wing.state: ${JSON.stringify(report.state || {}).slice(0, 600)}`);
    if (report.events?.length) lines.push(`Its latest events: ${report.events.join('; ')}`);
  }
  lines.push(...selfPlayLines(report.autoplay, report.systems));
  lines.push(...journeyLines(report.journey));
  return lines;
}

/**
 * What a player's walk through the game found, as the agent is told it: the front a returning player sees, the screens
 * and their errors, Escape, the other language, and the words the strings table lacks. Empty without a walk.
 */
export function journeyLines(journey) {
  if (!journey || journey.skipped)
    return journey?.skipped ? [`Wing could not walk through the game: ${journey.skipped}.`] : [];
  const lines = [];
  const { front, screens = [], pause = {}, language = {}, shell } = journey;
  lines.push(
    `Then Wing walked through the game as a returning player on the same page. ${
      front?.slots?.length
        ? `The self-play had saved (${front.slots.join(', ')}), and the front offered: ${front.items?.length ? front.items.join(', ') : "none of Wing's buttons"}.`
        : 'The self-play saved nothing with wing.progress.'
    }`
  );
  const registered = (journey.scenes ?? []).map(scene => (typeof scene === 'string' ? scene : scene.id));
  if (screens.length || registered.length) {
    const failing = screens.filter(screen => screen.errors?.length);
    const checked = new Set(screens.map(screen => screen.id));
    const missed = registered.filter(id => !checked.has(id));
    const count = registered.length
      ? `${registered.length - missed.length} of ${registered.length} registered`
      : checked.size;
    lines.push(
      `Wing directly checked ${count} screens${checked.size ? ': ' + [...checked].join(', ') : ''}.${
        missed.length ? ` Unchecked: ${missed.join(', ')}.` : ''
      }${
        failing.length
          ? ` Errors on ${failing.map(screen => `\`${screen.id}\` (${screen.errors[0].slice(0, 120)})`).join('; ')}: a screen must open from any other.`
          : ''
      }`
    );
  }
  const silent = screens.filter(screen => screen.reach && !screen.reach.controls).map(screen => screen.id);
  const unnamed = screens.reduce((sum, screen) => sum + (screen.reach?.unnamed ?? 0), 0);
  if (silent.length || unnamed) {
    lines.push(
      `${silent.length ? `A screen reader finds nothing to press on ${silent.map(id => `\`${id}\``).join(', ')}.` : ''}${
        unnamed ? ` ${unnamed} controls have no name it can read.` : ''
      } Every button of game.button and every part of a game.show view reaches it; give a tapped sprite a name, game.onTap(sprite, tap, { name: wing.text('…') }).`.trim()
    );
  }
  lines.push(...uiLines(screens.map(screen => ({ scene: screen.id, findings: screen.ui ?? [] }))));
  if (pause.tried && !pause.opened) lines.push('Escape on a screen of play did not open the pause menu.');
  else if (pause.opened && !pause.held) lines.push('The pause menu opened, but the game went on underneath it.');
  if (language.left?.length) {
    lines.push(
      `With the game set to English, these words on \`${language.on}\` were still Chinese: ${language.left
        .map(words => `「${String(words).slice(0, 30)}」`)
        .join(', ')}. Every word a player reads comes from the strings table (see The foundation).`
    );
  }
  if (shell?.missingText?.length) {
    lines.push(
      `The game asked wing.text for keys the strings table lacks: ${shell.missingText.slice(0, 12).join(', ')}.`
    );
  }
  if (shell?.untranslated?.length) {
    lines.push(`Rows of strings without the other language: ${shell.untranslated.slice(0, 12).join(', ')}.`);
  }
  const phone = journey.phone;
  if (phone?.file) {
    lines.push(
      `On a phone held ${phone.held === 'landscape' ? 'across' : 'upright'} (${phone.size.width}×${phone.size.height}), \`${phone.on}\` looks as ${phone.name} shows: words must stay readable and buttons large enough for a thumb.${
        phone.fps !== null
          ? ` With the processor ${phone.slowdown} times slower, as a low-end phone's, it drew ${phone.fps} frames a second${
              phone.fps < LOW_END_FPS
                ? ': it would stutter there. Draw less of what is far or hidden, reuse pictures and nodes, and keep work out of update that need not run every frame'
                : ''
            }.`
          : ''
      }`
    );
  }
  return lines;
}

/** The frames a second a game should keep on a low-end phone. */
export const LOW_END_FPS = 30;

/** How little a game may answer its player before Wing says so: feedback and sounds a minute, and the stage moving. */
export const FEEL_FLOOR = { feedback: 20, sounds: 15, moved: 0.005 };

/**
 * Whether what a game did to answer its player while it played itself is too little for a game a player feels. How
 * much moved counts only when it was measured during play (`moved` is null for moments of an end screen).
 */
export function feelIsThin(feel) {
  return Boolean(
    feel &&
      (feel.perMinute.feedback < FEEL_FLOOR.feedback ||
        feel.perMinute.sounds < FEEL_FLOOR.sounds ||
        (typeof feel.moved === 'number' && feel.moved < FEEL_FLOOR.moved))
  );
}

/** How much of the stage moved between the four moments, as the agent reads it. */
function movedText(feel) {
  if (typeof feel?.moved !== 'number') return 'nothing was measured, as the self-play had ended before them';
  return `${Math.round(feel.moved * 1000) / 10}% of the stage changed`;
}

/** What a playtest says of a game's feel: what it did to answer its player, and what moved. */
function feelLines(feel) {
  if (!feel) return [];
  const c = feel.counts;
  return [
    `To answer its player while it played itself (${feel.seconds} seconds of its time), the game made ${c.tweens} tweens, ${c.bursts} bursts, ${c.shakes} shakes, ${c.flashes} flashes, ${c.hitStops} hit stops, ${c.juice} of Wing's juice and ${c.acts} actions of its actors: ${feel.perMinute.feedback} a minute. It played ${c.sounds} sounds (${feel.perMinute.sounds} a minute). It placed ${c.slotActors} things as slot actors, which Wing brings to life, and drew ${c.images} pictures bare. Between the four moments of 8-motion.png, ${movedText(feel)}.`,
    ...(feelIsThin(feel)
      ? [
          'That is too little for a game a player feels: every action, hit, gain and loss shows and sounds (see Feel in AGENTS.md), what is alive moves, and a character is a slot actor (wing.slot2d, wing.act) rather than a picture that never moves.'
        ]
      : [])
  ];
}

/** What a playtest saw while the game played itself, and which systems of the plan it saw at work. */
export function selfPlayLines(autoplay, systems = []) {
  if (!autoplay) return [];
  const moved = Object.entries(autoplay.series || {})
    .slice(0, 16)
    .map(
      ([key, seen]) =>
        `${key} ${seen.first} → ${seen.last}${seen.changes ? ` (changed ${seen.changes} times)` : ' (never changed)'}`
    );
  return [
    `Then Wing opened the game with autoplay=1 for about ${autoplay.seconds} seconds, for it to play itself (wing.autoplay). ${
      autoplay.bootError
        ? `It did not start: ${autoplay.bootError}.`
        : autoplay.ended
          ? `It reached an end: ${JSON.stringify(autoplay.final || {}).slice(0, 200)}.`
          : 'It did not reach an end in that time: no outcome won or lost was reported.'
    }`,
    moved.length
      ? `What it reported while playing itself: ${moved.join('; ')}.`
      : 'It reported nothing with wing.state while playing itself.',
    ...(autoplay.scenes?.length ? [`The screens it showed while playing itself: ${autoplay.scenes.join(', ')}.`] : []),
    ...(autoplay.unseen?.length
      ? [
          `Screens the game registers with wing.scenes that it never showed while playing itself: ${autoplay.unseen.join(', ')}. A player cannot be sure to reach them either: let the self-play go through them.`
        ]
      : []),
    ...(autoplay.lowestFps && autoplay.lowestFps < 30
      ? [
          `While it played itself, the frames per second fell to ${autoplay.lowestFps}: as the world fills up the game stutters. Draw less of what is far or hidden, share models and pictures, and keep work out of update that need not run every frame.`
        ]
      : []),
    ...(autoplay.errors?.length
      ? [`Errors while playing itself:\n${autoplay.errors.map(error => '- ' + error).join('\n')}`]
      : []),
    ...feelLines(autoplay.feel),
    ...modelLines(autoplay.models),
    ...(systems.some(system => !system.later)
      ? [
          `The systems of plan.json, by the values their checks name: ${systems
            .filter(system => !system.later)
            .map(
              system =>
                `${system.ok ? '✓' : '✗'} ${system.name} (${system.saw}, expected to ${system.expect.replace(/s$/, '')})`
            )
            .join('; ')}.`
        ]
      : []),
    ...(systems.some(system => system.later)
      ? [
          `Not judged yet, as their milestones come later: ${systems
            .filter(system => system.later)
            .map(system => system.name)
            .join(', ')}.`
        ]
      : []),
    // A self-play that wins while what should go against the player never does plays better than a player, or the
    // game asks too little: a tower defence's self-play won twelve waves without losing a life.
    ...(String(autoplay.final?.outcome || '').toLowerCase() === 'won' &&
    systems.some(system => !system.later && !system.ok && system.expect === 'decreases')
      ? [
          'It won while the values those checks expect to fall never fell: the self-play may play better than a player can, or the game may ask too little of one. Let it play as a fair player would, and see whether the game is too easy.'
        ]
      : [])
  ];
}
