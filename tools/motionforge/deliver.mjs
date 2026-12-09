#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Builds the package a client receives: the Codex plugin and the WorkBuddy Skill, and demonstration characters made by
// MotionForge's own job pipeline, each built as Spine 4.3 and, given a 4.1 runtime, as 4.1, checked with the official
// Spine runtime of its version, recorded in a browser, reviewed and passed by release-check.
//
// Usage: node tools/motionforge/deliver.mjs --output <new folder> --playwright <installed playwright package>
//          [--spine-41 <spine-player-4.1.x.min.js>] [--review <review.json>]
// Without --review it stops after the builds and the key frames, and says what to review. The review file is written
// by whoever looked at the key frames and the playback:
//   { "reviewer": "…", "method": "…", "zh"?: "the same in Chinese, for the landing page",
//     "demos": { "<demo>": { "<check>": { "status": "pass", "note": "…" } } } }
// with one entry per check of lib/job.mjs VISUAL_CHECKS.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { DEMOS } from './demos.mjs';
import { exportArchives } from './export.mjs';
import { buildJob, checkRelease, newJob, VERSION, VISUAL_CHECKS } from './lib/job.mjs';
import { encodePng } from './lib/png.mjs';
import { drawCharacter } from './lib/procedural.mjs';
import { writeZip } from './lib/zip.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = path.resolve(here, '../..');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
};
const escape = text =>
  String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const filesBelow = folder =>
  fs.readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(folder, entry.name);
    return entry.isDirectory() ? filesBelow(full).map(file => entry.name + '/' + file) : [entry.name];
  });

/** Builds every demonstration as each target, from art drawn here through MotionForge's own job pipeline. */
async function buildDemos(work, spine41) {
  const built = [];
  for (const demo of DEMOS) {
    const folder = path.join(work, demo.name);
    fs.mkdirSync(folder, { recursive: true });
    const character = drawCharacter(demo.style);
    const art = path.join(folder, 'art.png');
    fs.writeFileSync(art, encodePng(character.source));
    const job = newJob({ name: demo.name, art, output: path.join(folder, 'job') });
    fs.mkdirSync(path.join(job, 'parts'));
    for (const [file, image] of character.images) fs.writeFileSync(path.join(job, 'parts', file), encodePng(image));
    writeJson(path.join(job, 'parts/manifest.json'), character.manifest);
    writeJson(path.join(job, 'motion-brief.json'), { roles: character.roles, ...demo.brief });
    writeJson(path.join(job, 'job.json'), {
      ...readJson(path.join(job, 'job.json')),
      partsManifest: 'parts/manifest.json'
    });
    const targets = [['4.3', undefined], ...(spine41 ? [['4.1', spine41]] : [])];
    for (const [target, runtime] of targets) {
      const candidate = path.join(folder, 'spine-' + target);
      const report = await buildJob(job, candidate, { spine: target, spineRuntime: runtime });
      if (report.officialRuntime.status !== 'passed')
        throw new Error(demo.name + ' ' + target + ': the official runtime check did not pass');
      if (typeof report.officialPreview !== 'string')
        throw new Error(demo.name + ' ' + target + ': no official runtime page: ' + report.officialPreview.missing);
      built.push({ demo, target, candidate, report });
      console.log(demo.name, target, 'built; official runtime', report.officialRuntime.version, 'passed');
    }
  }
  return built;
}

/** Key frames from the official runtime's page, five per clip, as one image, and the playback as a video. */
async function record(chromium, built) {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const environment = { browser: 'Microsoft Edge ' + browser.version() };
  try {
    for (const item of built) {
      const page = await browser.newPage({ viewport: { width: 520, height: 640 } });
      const errors = [];
      page.on('pageerror', error => errors.push(String(error)));
      await page.goto(pathToFileURL(path.join(item.candidate, 'preview/official.html')).href);
      await page.waitForFunction(() => !!globalThis.__official?.seek, null, { timeout: 30000 });
      const { clips, durations } = await page.evaluate(() => globalThis.__official);
      const shots = [];
      for (const name of clips)
        for (let k = 0; k < 5; k++) {
          await page.evaluate(
            ([clip, time]) => globalThis.__official.seek(clip, time),
            [name, (durations[name] * k) / 4]
          );
          await page.waitForTimeout(80);
          shots.push((await page.locator('#stage, #player').screenshot()).toString('base64'));
        }
      if (errors.length) throw new Error(item.demo.name + ' ' + item.target + ': ' + errors.join('; '));
      await page.close();
      const sheet = await browser.newPage({ viewport: { width: 5 * 200, height: 220 * clips.length } });
      await sheet.setContent(
        '<body style="margin:0;font:14px sans-serif;background:#f2f7f4">' +
          clips
            .map(
              (name, row) =>
                '<div style="padding:4px 6px">' +
                escape(name) +
                '</div><div style="display:grid;grid-template-columns:repeat(5,200px)">' +
                shots
                  .slice(row * 5, row * 5 + 5)
                  .map(
                    s =>
                      '<img style="width:200px;height:196px;object-fit:contain" src="data:image/png;base64,' + s + '">'
                  )
                  .join('') +
                '</div>'
            )
            .join('') +
          '</body>'
      );
      fs.writeFileSync(path.join(item.candidate, 'qa/keyframes.png'), await sheet.screenshot({ fullPage: true }));
      await sheet.close();
      item.clips = clips;
      if (item.target === '4.3') {
        const videos = path.join(path.dirname(item.candidate), 'video');
        const context = await browser.newContext({
          viewport: { width: 640, height: 760 },
          recordVideo: { dir: videos, size: { width: 640, height: 760 } }
        });
        const player = await context.newPage();
        await player.goto(pathToFileURL(path.join(item.candidate, 'preview/official.html')).href);
        await player.waitForFunction(() => !!globalThis.__official, null, { timeout: 30000 });
        for (const name of clips) {
          await player.click('#clips button[data-name="' + name + '"]');
          await player.waitForTimeout(Math.max(1200, durations[name] * 2000));
        }
        const video = player.video();
        await context.close();
        fs.renameSync(await video.path(), path.join(path.dirname(item.candidate), 'playback.webm'));
        fs.rmSync(videos, { recursive: true, force: true });
      }
      console.log(item.demo.name, item.target, 'recorded');
    }
  } finally {
    await browser.close();
  }
  return environment;
}

/** Writes the review into each candidate's visual review and checks the candidate for release. */
function applyReview(built, review) {
  for (const item of built) {
    const checks = review.demos?.[item.demo.name];
    if (!checks) throw new Error('The review has no entry for ' + item.demo.name);
    if (JSON.stringify(checks.runtimeSha256?.[item.target]) !== JSON.stringify(item.report.runtimeSha256))
      throw new Error('The review of ' + item.demo.name + ' ' + item.target + ' is of other runtime files');
    if (!review.reviewer || !review.method) throw new Error('The review names no reviewer or method');
    const file = path.join(item.candidate, 'qa/visual-review.json');
    const visual = readJson(file);
    for (const check of Object.keys(VISUAL_CHECKS)) {
      const entry = checks[check];
      if (!entry || !['pass', 'fail', 'pending'].includes(entry.status))
        throw new Error('The review of ' + item.demo.name + ' needs a status for ' + check);
      visual.checks[check] = {
        ...visual.checks[check],
        status: entry.status,
        ...(entry.note ? { note: entry.note } : {})
      };
    }
    visual.reviewer = review.reviewer;
    visual.method = review.method;
    visual.captures = [{ file: 'qa/keyframes.png', note: 'Five frames of every clip, from preview/official.html' }];
    visual.status = Object.values(visual.checks).every(check => check.status === 'pass') ? 'pass' : 'findings';
    writeJson(file, visual);
    item.release = checkRelease(item.candidate);
    console.log(item.demo.name, item.target, 'release-check', item.release.status);
  }
}

function clipSummary(report) {
  const runtime = readJson(report);
  return runtime.clips.map(clip => ({
    name: clip.name,
    passed: clip.passed,
    events: clip.events.map(event => event.name),
    worstPreviewDifference: Number(clip.worstPreviewDifference.toPrecision(3))
  }));
}

/** The landing page. */
function landing({ built, environment, review, date }) {
  const byDemo = DEMOS.map(demo => ({ demo, items: built.filter(item => item.demo === demo) }));
  const link = (href, text) => '<a href="' + escape(href) + '">' + escape(text) + '</a>';
  const cards = byDemo
    .map(({ demo, items }) => {
      const base = 'demos/' + demo.name + '/';
      const runtimeLinks = items
        .map(item =>
          link(
            base + 'spine-' + item.target + '/preview/official.html',
            '官方运行时播放（Spine ' + item.report.officialRuntime.version + '）'
          )
        )
        .join('');
      return `<section class="demo">
<a class="thumb" href="${escape(base + 'spine-4.3/qa/keyframes.png')}"><img src="${escape(base + 'spine-4.3/qa/keyframes.png')}" alt="${escape(demo.title.zh)} 关键帧"></a>
<div><h3>${escape(demo.title.zh)}</h3>
<p class="clips">动作：${items[0].clips.map(escape).join('、')}</p>
<p class="links">${runtimeLinks}${link(base + 'playback.webm', '播放录屏')}${link(base + 'spine-4.3/preview/index.html', 'MotionForge 预览（网格、逐帧）')}${link(base + 'spine-4.3/', 'Spine 4.3 文件')}${items.some(i => i.target === '4.1') ? link(base + 'spine-4.1/', 'Spine 4.1 文件') : ''}</p></div>
</section>`;
    })
    .join('\n');
  const rows = built
    .map(
      item =>
        `<tr><td>${escape(item.demo.title.zh)}</td><td>Spine ${escape(item.report.spine)}</td><td>${escape(item.report.officialRuntime.runtime)}：通过</td><td>通过</td><td>${item.release ? '通过' : '未运行'}</td></tr>`
    )
    .join('\n');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MotionForge ${VERSION} 交付包</title>
<style>
*{box-sizing:border-box}body{margin:0;padding:clamp(20px,5vw,64px);background:#eff5f1;color:#193a34;font:16px/1.6 system-ui,sans-serif}
main{max-width:900px;margin:0 auto}h1{margin:0;font-size:clamp(30px,5.5vw,48px);letter-spacing:-.03em}
h2{margin:36px 0 12px;font-size:22px}h3{margin:0 0 6px;font-size:19px}p{margin:6px 0}
.lead{color:#35544b;margin:10px 0 0}.demo{display:grid;grid-template-columns:220px 1fr;gap:18px;padding:18px 0;border-top:1px solid #b7cec2}
.thumb img{width:220px;height:auto;border:1px solid #b7cec2;border-radius:8px;background:#fff}
.links{display:flex;flex-wrap:wrap;gap:6px 18px}.clips{color:#35544b}a{color:#126553;text-underline-offset:.2em}
table{border-collapse:collapse;width:100%;font-size:14px}td,th{border-bottom:1px solid #b7cec2;padding:6px 8px;text-align:left}
code{background:#e1ebe5;padding:1px 5px;border-radius:4px}footer{margin-top:40px;border-top:1px solid #b7cec2;padding-top:16px;font-size:14px;color:#35544b}
@media (max-width:640px){.demo{grid-template-columns:1fr}.thumb img{width:100%}}
</style>
</head>
<body>
<main>
<h1>MotionForge ${VERSION} 交付包</h1>
<p class="lead">从一张角色原画制作 Spine 骨骼动画：拆图与补画、加权网格、按项目需要编写的动作、几何检查，以及用官方 Spine 运行时的验收。MotionForge 是 Spine 制作流程中的工具，不取代 Spine。解压整个 ZIP 后打开本页即可离线查看。</p>

<h2>演示角色</h2>
<p>三个原创示例角色，每个都按一类游戏编写动作，分别输出为 Spine 4.3${built.some(i => i.target === '4.1') ? ' 和 4.1' : ''}，并用对应版本的官方运行时检查和播放。</p>
${cards}

<h2>安装</h2>
<p>${link('installers/motionforge-codex-plugin.zip', 'Codex 插件')}　${link('installers/motionforge-workbuddy-skill.zip', 'WorkBuddy 技能')}</p>
<p>按 Codex 和 WorkBuddy 各自导入插件、技能的方式导入对应压缩包。运行只需要 Node 20 或更新版本，不需要安装其他依赖。</p>
<p>每次构建都要用目标版本的官方 Spine 运行时检查，通过后才能发布：</p>
<ul>
<li>Spine 4.3：在工作目录运行 <code>npm install @esotericsoftware/spine-core@4.3.13</code>，或用 <code>--spine-runtime</code> 指向该包的目录。</li>
<li>Spine 4.1：用 <code>--spine-runtime</code> 指向正版 Spine 发行包中的 Spine Web Player 脚本，例如 <code>spine-player-4.1.56.min.js</code>。</li>
</ul>
<p>构建后打开 <code>preview/official.html</code>，即可看到官方运行时实际播放的效果；<code>preview/index.html</code> 提供网格叠加和逐帧查看。</p>

<h2>验证</h2>
<table><thead><tr><th>角色</th><th>输出</th><th>官方运行时检查</th><th>几何检查</th><th>release-check</th></tr></thead>
<tbody>
${rows}
</tbody></table>
<p>视觉审查：${escape(review ? (review.zh ?? review.reviewer + '. ' + review.method) : '尚未完成。')}</p>
<p>浏览器：${escape(environment.browser)}；Node ${escape(process.version)}；生成日期 ${escape(date)}。详细结果见 ${link('verification.json', 'verification.json')}。</p>

<h2>0.4.0 的变化</h2>
<ul>
<li>从 Python 改写为 Node，无需安装 Pillow、NumPy 或其他依赖。</li>
<li>动作按项目需要编写，不再限定待机、招呼、胜利、失败四段；预设只是起点。</li>
<li>默认输出 Spine 4.3，并保留 4.1。</li>
<li>每次构建都用对应版本的官方 Spine 运行时加载并播放全部动作，通过后才能发布；构建同时生成官方运行时播放页。</li>
<li>预览的 Bézier 曲线按 Spine 运行时的方式求值，与官方运行时一致。</li>
</ul>

<h2>说明</h2>
<p>使用说明见 ${link('docs/guide.zh-CN.md', '中文说明')}（${link('docs/guide.en.md', 'English')}）。示例角色由 MotionForge 的程序化模块原创绘制，不含客户美术。</p>
<p>MotionForge 以 ${link('LICENSE', 'Apache-2.0')} 发布。各角色 <code>preview/official/</code> 中的 Spine 运行时是 Esoteric Software 的官方 Spine Runtimes，适用其中的 <code>SPINE-LICENSE.txt</code>，供持有 Spine 授权的用户使用。</p>
<footer>尚未验证：${review ? '' : '人工视觉审查、'}其他画师的角色、手机和其他设备、Safari 和 Firefox、多角色同屏性能，以及在 Spine Editor 中打开 <code>editor/</code> 输出。</footer>
</main>
</body>
</html>
`;
}

async function main() {
  const { values } = parseArgs({
    options: {
      output: { type: 'string' },
      playwright: { type: 'string' },
      'spine-41': { type: 'string' },
      review: { type: 'string' }
    }
  });
  if (!values.output || !values.playwright)
    throw new Error(
      'Usage: deliver.mjs --output <new folder> --playwright <package> [--spine-41 <script>] [--review <file>]'
    );
  const output = path.resolve(values.output);
  if (fs.existsSync(output)) throw new Error('The output folder already exists: ' + output);
  if (!path.relative(root, output).startsWith('..')) throw new Error('Write the delivery outside the repository');
  const playwright = fs.realpathSync(values.playwright);
  const { chromium } = await import(pathToFileURL(path.join(playwright, 'index.mjs')).href);
  const work = path.join(output, 'work');
  const built = await buildDemos(work, values['spine-41'] && path.resolve(values['spine-41']));
  const environment = {
    ...(await record(chromium, built)),
    playwright: readJson(path.join(playwright, 'package.json')).version
  };
  if (!values.review) {
    // A review form naming the runtime files that were looked at: the builds are deterministic, so a later run with
    // the filled form must produce these same files for the review to apply.
    const form = path.join(output, 'review.json');
    writeJson(form, {
      reviewer: '',
      method: '',
      demos: Object.fromEntries(
        DEMOS.map(demo => [
          demo.name,
          {
            runtimeSha256: Object.fromEntries(
              built.filter(item => item.demo === demo).map(item => [item.target, item.report.runtimeSha256])
            ),
            ...Object.fromEntries(Object.keys(VISUAL_CHECKS).map(check => [check, { status: 'pending', note: '' }]))
          }
        ])
      )
    });
    console.log(
      '\nReview the key frames (qa/keyframes.png), the playback and the official runtime pages ' +
        '(preview/official.html) of:\n' +
        built.map(item => '  ' + item.candidate).join('\n') +
        '\nfill in ' +
        form +
        ' (' +
        Object.keys(VISUAL_CHECKS).join(', ') +
        '),\nthen run again into a new folder with --review ' +
        form
    );
    return 2;
  }
  const review = readJson(path.resolve(values.review));
  applyReview(built, review);
  // The local date, as the person who builds the package reads it.
  const now = new Date();
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  const name = 'MotionForge-' + VERSION + '-delivery';
  const pack = path.join(output, name);
  const place = (relative, data) => {
    fs.mkdirSync(path.dirname(path.join(pack, relative)), { recursive: true });
    fs.writeFileSync(path.join(pack, relative), data);
  };
  for (const item of built) {
    for (const file of filesBelow(item.candidate))
      place(
        'demos/' + item.demo.name + '/spine-' + item.target + '/' + file,
        fs.readFileSync(path.join(item.candidate, file))
      );
    const video = path.join(path.dirname(item.candidate), 'playback.webm');
    if (item.target === '4.3' && fs.existsSync(video))
      place('demos/' + item.demo.name + '/playback.webm', fs.readFileSync(video));
  }
  for (const [file, bytes] of exportArchives()) place('installers/' + file, bytes);
  place('docs/guide.zh-CN.md', fs.readFileSync(path.join(root, 'knowledge-base/Cns/docs/motionforge.md')));
  place('docs/guide.en.md', fs.readFileSync(path.join(root, 'knowledge-base/en/docs/motionforge.md')));
  place('LICENSE', fs.readFileSync(path.join(root, 'LICENSE')));
  const verification = {
    tool: 'MotionForge ' + VERSION,
    date,
    environment: { node: process.version, ...environment },
    review: { reviewer: review.reviewer, method: review.method, ...(review.zh ? { zh: review.zh } : {}) },
    demos: built.map(item => ({
      name: item.demo.name,
      target: item.target,
      spine: item.report.spine,
      officialRuntime: item.report.officialRuntime,
      clips: clipSummary(path.join(item.candidate, 'qa/runtime.json')),
      technical: item.report.technical.status,
      release: item.release.status,
      runtimeSha256: item.release.runtimeSha256
    }))
  };
  place('verification.json', JSON.stringify(verification, null, 2) + '\n');
  place('index.html', landing({ built, environment, review, date }));
  const entries = filesBelow(pack)
    .sort()
    .map(file => ({ name: name + '/' + file, data: fs.readFileSync(path.join(pack, file)) }));
  const zip = writeZip(entries);
  const archive = path.join(output, name + '.zip');
  fs.writeFileSync(archive, zip);
  console.log(
    '\n' +
      archive +
      '\n' +
      entries.length +
      ' files, ' +
      (zip.length / 1048576).toFixed(1) +
      ' MiB, sha256 ' +
      sha256(zip)
  );
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().then(
    code => (process.exitCode = code),
    error => {
      console.error(error.message);
      process.exitCode = 1;
    }
  );
