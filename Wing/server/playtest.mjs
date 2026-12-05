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
import path from 'node:path';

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
  { name: '3-later.png', label: '几秒后', says: 'after about 8 seconds, input continuing' }
];

/**
 * Plays the stage at `url` in a `width` by `height` window and writes its pictures into `outDir`. Resolves with what
 * was seen: `shots` (the files and what each shows), `errors`, `fps`, `state` (the last `wing.state`), `events`,
 * `changed` (the share of the picture that differed between the first and the last shot) and `bootError`. With no
 * browser, or when the browser cannot run, it resolves with `skipped` and why.
 */
export async function playtestGame({
  url,
  outDir,
  width = 960,
  height = 540,
  browserPath = findBrowser(),
  timeoutMs = 30000
}) {
  if (!browserPath) return { skipped: '没有找到 Microsoft Edge 或 Google Chrome，无法试玩截图' };
  let chromium;
  try {
    ({ chromium } = await import('playwright-core'));
  } catch {
    return { skipped: '缺少 playwright-core，无法试玩截图' };
  }
  fs.mkdirSync(outDir, { recursive: true });
  let browser;
  try {
    browser = await chromium.launch({ executablePath: browserPath, headless: true });
  } catch (error) {
    return { skipped: '浏览器无法启动：' + (error?.message || error).toString().split('\n')[0] };
  }
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width, height } });
    page.setDefaultTimeout(timeoutMs);
    page.on('pageerror', error => errors.push(String(error?.message || error)));
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const booted = await page
      .waitForFunction(() => window.__stageBootError || window.__wingController?.runtime?.rawGame, null, {
        timeout: timeoutMs
      })
      .then(
        () => true,
        () => false
      );
    const bootError = await page.evaluate(() => window.__stageBootError || '');
    if (!booted || bootError) {
      const file = path.join(outDir, PLAYTEST_SHOTS[0].name);
      await page.screenshot({ path: file });
      return {
        shots: [{ ...PLAYTEST_SHOTS[0], file }],
        errors,
        bootError: bootError || `游戏在 ${Math.round(timeoutMs / 1000)} 秒内没有启动`,
        fps: 0,
        state: {},
        events: [],
        changed: 0
      };
    }
    const shots = [];
    const shoot = async index => {
      const file = path.join(outDir, PLAYTEST_SHOTS[index].name);
      await page.screenshot({ path: file });
      shots.push({ ...PLAYTEST_SHOTS[index], file });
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
    await page.waitForTimeout(400);
    await shoot(2);
    const seen = await page.evaluate(() => {
      const runtime = window.__wingController?.runtime || {};
      return {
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
      [pictures[0], pictures[pictures.length - 1]]
    );
    return {
      shots,
      errors: [...new Set([...errors, ...seen.errors])].slice(0, 12),
      bootError: '',
      fps: seen.fps,
      state: seen.state,
      events: seen.events,
      changed: Math.round(changed * 100) / 100
    };
  } catch (error) {
    return { skipped: '试玩没有完成：' + String(error?.message || error).split('\n')[0], errors };
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * What an AI is told of a playtest, with the pictures named as `names` gives them (paths, or attachments). With `edit`
 * the pictures are compared with the change the creator asked for rather than with a new game's description. With
 * `built` and `of`, the game holds only its first `built` milestones of `of`, and is judged as that.
 */
export function describePlaytest(
  report,
  {
    round = 1,
    width = 960,
    height = 540,
    names = report.shots?.map(shot => shot.file) || [],
    edit = false,
    built = 0,
    of = 0
  } = {}
) {
  return [
    `PLAYTEST, round ${round}. ${seenLines(report, { width, height, names }).join('\n')}`,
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

/** What a playtest saw, line by line: the pictures, the errors, the frame rate, the change and the game's reports. */
function seenLines(report, { width, height, names }) {
  const lines = [
    `Wing ran your game in a browser at ${width}×${height}, played it as a new player would and kept these pictures:`
  ];
  (report.shots || []).forEach((shot, index) => lines.push(`${index + 1}. ${names[index] ?? shot.name}: ${shot.says}`));
  if (report.bootError) lines.push(`The game did not start: ${report.bootError}`);
  lines.push(
    report.errors?.length
      ? `Errors on the page:\n${report.errors.map(error => '- ' + error).join('\n')}`
      : 'Errors on the page: none.'
  );
  if (!report.bootError) {
    lines.push(`Frames per second: ${report.fps}.`);
    lines.push(
      `The picture changed under input: ${report.changed >= 0.01 ? `yes (${Math.round(report.changed * 100)}% of it)` : 'barely or not at all: the player may not be able to tell that anything answers them'}.`
    );
    lines.push(`What the game last reported with wing.state: ${JSON.stringify(report.state || {}).slice(0, 600)}`);
    if (report.events?.length) lines.push(`Its latest events: ${report.events.join('; ')}`);
  }
  return lines;
}
