// SPDX-License-Identifier: Apache-2.0
/**
 * Run from a repository checkout with two studio-benchmark output folders and their original brief lists.
 * node Wing/scripts/compare-studio.mjs --a run1 --b run2 --briefs-a list.json --briefs-b list.json
 *   --autoplay-a 20 --autoplay-b 20 --out fresh-folder
 *
 * --max-image-bytes can lower the 64 MiB limit on the combined base64 images.
 * Share only review.html. The key links a returned ballot to the two inputs. The autoplay limit is declared
 * by the operator and checked against the run when the benchmark recorded it. Matching settings do
 * not establish equal agent token use, execution time or actual model delivery.
 */
import { createHash, randomInt, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { crc32 } from 'node:zlib';
import { canonicalTextBytes, fingerprintFile, logicalPath, samePhysicalPath } from '../../tools/lib/file-identity.mjs';

const fields = ['a', 'b', 'briefs-a', 'briefs-b', 'autoplay-a', 'autoplay-b', 'out'];
const { values } = parseArgs({
  options: Object.fromEntries([...fields, 'max-image-bytes'].map(k => [k, { type: 'string' }]))
});
function check(condition, message) {
  if (!condition) throw new Error(message);
}
for (const key of fields) check(values[key]?.trim(), 'Missing --' + key);

const maxEmbedded = 64 * 1024 * 1024;
const imageBudget = Number(values['max-image-bytes'] ?? maxEmbedded);
check(
  Number.isSafeInteger(imageBudget) && imageBudget > 0 && imageBudget <= maxEmbedded,
  'Invalid inline image budget'
);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
function read(root, name) {
  logicalPath(name);
  const file = path.join(root, name);
  check(fs.statSync(file).size <= 32 * 1024 * 1024, 'Input exceeds 32 MiB');
  const receipt = fingerprintFile(root, name);
  const bytes = fs.readFileSync(file);
  check(hash(bytes) === receipt.sha256, 'Input changed during comparison');
  return { bytes, sha256: receipt.sha256 };
}
function documentOf(root, name) {
  const { bytes, sha256 } = read(root, name);
  return { data: JSON.parse(bytes.toString('utf8')), sha256 };
}

// Do not carry timestamps, text chunks or bytes following the PNG into the anonymous page.
function picture(bytes) {
  const sig = bytes.subarray(0, 8);
  check(sig.toString('hex') === '89504e470d0a1a0a', 'Expected a PNG screenshot');
  const chunks = [sig];
  let pixels = false;
  for (let i = 8; i + 12 <= bytes.length; ) {
    const end = i + 12 + bytes.readUInt32BE(i);
    const type = bytes.toString('ascii', i + 4, i + 8);
    check(end <= bytes.length && (i === 8 ? type === 'IHDR' && end === 33 : type !== 'IHDR'), 'Invalid PNG chunk');
    check(bytes.readUInt32BE(end - 4) === crc32(bytes.subarray(i + 4, end - 4)), 'Corrupt PNG screenshot');
    if (i === 8) {
      const width = bytes.readUInt32BE(16),
        height = bytes.readUInt32BE(20);
      check(width > 0 && height > 0 && width * height <= 32 * 1024 * 1024, 'Invalid PNG dimensions');
    }
    if (type === 'IDAT') pixels = true;
    if (['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'cHRM'].includes(type))
      chunks.push(bytes.subarray(i, end));
    if (type === 'IEND' && end === i + 12 && pixels) return Buffer.concat(chunks).toString('base64');
    i = end;
  }
  throw Error('Incomplete PNG screenshot');
}

const phases = new Map([
  ['规划', 'plan'],
  ['搭建', 'build'],
  ['修改', 'fix'],
  ['评审', 'review']
]);
function evidence(config, rows) {
  const model = {};
  if (config) {
    for (const phase of phases.values()) {
      const option = config[phase];
      check(
        typeof option?.model === 'string' &&
          option.model.trim() &&
          typeof option.effort === 'string' &&
          option.effort.trim(),
        'Incomplete studioAgents settings'
      );
      model[phase] = [option.model, option.effort];
    }
  }
  let confirmed = true;
  function inspect(worked, initial) {
    const seen = new Set();
    for (const part of worked?.split('；').filter(Boolean) ?? []) {
      const parsed =
        /^(规划|搭建|修改|评审) (.+?) · ([^\s（]+)(?:（\d+ 轮）)?(（请求值，实际未确认）|（强度未确认）)?$/.exec(part);
      check(parsed, 'Unknown model receipt');
      const phase = phases.get(parsed[1]),
        choice = [parsed[2], parsed[3]];
      if (parsed[4]) confirmed = false;
      check(!choice.includes('默认模型') && !choice.includes('默认强度'), 'Unknown model or effort');
      model[phase] ??= choice;
      check(isDeepStrictEqual(model[phase], choice), 'Model receipt conflicts with comparison settings');
      seen.add(phase);
    }
    if ((initial && !seen.has('plan')) || !seen.has('build')) confirmed = false;
  }
  for (const row of rows) {
    inspect(row.worked, true);
    for (const step of row.grown ?? []) {
      const receipt = /^- \*\*模型与思考强度\*\*：(.*)$/m.exec(step.reply ?? '');
      inspect(receipt?.[1], false);
    }
  }
  check(config || confirmed, 'Supply explicit stage settings or confirmed plan and build receipts');
  return { model, confirmed };
}

function load(group) {
  const root = fs.realpathSync(values[group]);
  const src = fs.realpathSync(values['briefs-' + group]);
  const { data: list, sha256: briefsSha256 } = documentOf(path.dirname(src), path.basename(src));
  const { data: run, sha256: resultsSha256 } = documentOf(root, 'results.json');
  const { data: config, sha256: configSha256 } = documentOf(root, 'home/providers.local.json');
  const { agent, build, grow, rounds, freshSessions, results } = run;
  const autoplay = Number(values['autoplay-' + group]);
  const expectAutoplay = autoplay > 0;
  if (Object.hasOwn(run, 'autoplaySeconds'))
    check(run.autoplaySeconds === autoplay, 'Autoplay budget conflicts with the run');
  check(
    ['core', 'whole'].includes(build) &&
      Number.isSafeInteger(grow) &&
      grow >= 0 &&
      Number.isInteger(rounds) &&
      rounds >= 0 &&
      rounds <= 4 &&
      typeof freshSessions === 'boolean' &&
      Number.isFinite(autoplay) &&
      autoplay >= 0,
    'Invalid benchmark budget'
  );
  check(
    config.preferredBrain === 'local-cli' &&
      config.preferredCli === agent &&
      typeof agent === 'string' &&
      agent &&
      config.studioReviewRounds === rounds &&
      (config.studioFreshSessions ?? false) === freshSessions,
    'Run configuration mismatch'
  );
  check(
    Array.isArray(list) && list.length && Array.isArray(results) && results.length === list.length,
    'Incomplete benchmark'
  );
  const byId = new Map(results.map(row => [row.id, row]));
  const items = new Map();
  for (const { id, brief, choices = {} } of list) {
    check(
      !logicalPath(id).includes('/') &&
        !items.has(id) &&
        typeof brief === 'string' &&
        brief.trim() &&
        choices &&
        typeof choices === 'object' &&
        !Array.isArray(choices),
      'Invalid or repeated brief'
    );
    const row = byId.get(id);
    check(row?.ok === true && row.brief === brief, 'Missing, failed or mismatched brief');
    if (Object.hasOwn(row, 'choices'))
      check(isDeepStrictEqual(row.choices, { ...choices, build }), 'Brief choices conflict with the run');
    const grown = row.grown ?? [];
    check(
      Array.isArray(grown) && grown.length <= grow && grown.every(step => step?.ok === true),
      'Incomplete growth stage'
    );
    const milestones = grown.map(s => s.milestone);
    check(
      milestones.every((n, i) => Number.isSafeInteger(n) && n > (milestones[i - 1] ?? 0)),
      'Invalid milestone order'
    );
    const play = (grown.at(-1) ?? row).playtest;
    const stage = grown.length ? 'grown-' + milestones.at(-1) : 'made';
    check(['2d', '3d'].includes(row.mode), 'Missing actual game mode');
    check(
      play &&
        !play.skipped &&
        !play.bootError &&
        Array.isArray(play.pictures) &&
        Boolean(play.autoplay) === expectAutoplay,
      'Missing playtest evidence'
    );
    const files = new Set(play.pictures.map(logicalPath));
    check(
      files.size === play.pictures.length && [...files].every(f => f.startsWith(id + '/' + stage + '/')),
      'Invalid picture owner'
    );
    items.set(id, { brief, choices: { ...choices, build }, stage, mode: row.mode, milestones, files });
  }
  const { model, confirmed } = evidence(config.studioAgents?.[agent], results);
  const studioAutoplay = Number.isInteger(config.studioAutoplaySeconds)
    ? Math.max(0, Math.min(60, config.studioAutoplaySeconds))
    : 20;
  const settings = { agent, build, grow, rounds, freshSessions, autoplay, studioAutoplay, model };
  return {
    root,
    items,
    settings,
    receipt: {
      briefsSha256,
      resultsSha256,
      configSha256,
      confirmed,
      recordedBudget: Object.hasOwn(run, 'autoplaySeconds') && results.every(row => Object.hasOwn(row, 'choices'))
    }
  };
}

const moments = [
  ['1-opening', '开场'],
  ['2-playing', '首次操作后'],
  ['3-later', '继续试玩'],
  ['4-autoplay', '自动试玩'],
  ['8-motion', '连续动作'],
  ['9-phone', '手机画幅'],
  ['10-composition', '3D 构图']
];
const escapeText = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
function compare(a, b) {
  check(!samePhysicalPath(a.root, b.root), 'Use two distinct benchmark folders');
  check(
    isDeepStrictEqual(a.settings, b.settings) && a.items.size === b.items.size,
    'Different model, budget or number of briefs'
  );
  let remaining = imageBudget;
  const pairs = [],
    panels = [];
  for (const [id, first] of a.items) {
    const second = b.items.get(id);
    check(
      first.brief === second?.brief &&
        first.mode === second.mode &&
        isDeepStrictEqual(first.milestones, second.milestones) &&
        isDeepStrictEqual(first.choices, second.choices),
      'Different brief, choices, mode or growth sequence'
    );
    const [left, right] = randomInt(2) ? ['b', 'a'] : ['a', 'b'];
    const shots = [];
    for (const [name, label] of moments) {
      const file = id + '/' + first.stage + '/' + name + '.png';
      if (!first.files.has(file) || !second.files.has(file)) {
        check(!/^[123]-/.test(name), 'Missing required matched screenshot');
        continue;
      }
      const one = read(a.root, file),
        two = read(b.root, file);
      const images = { a: picture(one.bytes), b: picture(two.bytes) };
      check(one.bytes.subarray(16, 24).equals(two.bytes.subarray(16, 24)), 'Mismatched screenshot dimensions');
      remaining -= images.a.length + images.b.length;
      check(remaining >= 0, 'Inline image budget exceeded');
      shots.push({ name, label, left: images[left], right: images[right], a: one.sha256, b: two.sha256 });
    }
    const sample = pairs.length + 1;
    pairs.push({
      sample,
      id,
      left,
      right,
      stage: first.stage,
      mode: first.mode,
      milestones: first.milestones,
      shots: shots.map(({ name, a, b }) => ({ name, a, b }))
    });
    panels.push(panel(sample, first.brief, shots));
  }
  const ballot = randomUUID();
  return {
    page: page(ballot, panels),
    key: { version: 1, ballot, settings: a.settings, runs: { a: a.receipt, b: b.receipt }, pairs }
  };
}

const questions = [
  ['focus', '主体与构图', '第一眼能否找到主角和目标'],
  ['guidance', '操作提示', '能否看懂下一步该做什么'],
  ['feedback', '动作反馈', '动作、命中和结果是否清楚'],
  ['fit', '创意契合', '画面是否回应了创作要求'],
  ['overall', '整体偏好', '你更想先试玩哪一款']
];
const options = [
  ['left', '左'],
  ['tie', '相当'],
  ['right', '右'],
  ['unsure', '看不出']
];
function panel(sample, brief, shots) {
  const tabs = shots.map(
    ({ label }, i) => `<button type="button" aria-pressed="${!i}" data-view="${i}">${label}</button>`
  );
  const frames = shots.map(
    ({ left, right }, i) => `<div class="pair" ${i ? 'hidden' : ''}>
    <figure><figcaption>左</figcaption><img alt="左侧截图" src="data:image/png;base64,${left}"></figure>
    <figure><figcaption>右</figcaption><img alt="右侧截图" src="data:image/png;base64,${right}"></figure>
  </div>`
  );
  const votes = questions.map(
    ([key, title, hint]) =>
      `<fieldset><legend>${title}</legend><small>${hint}</small><div class="poll">${options
        .map(
          ([value, name]) =>
            `<label><input required type="radio" name="${sample}-${key}" value="${value}"><span>${name}</span></label>`
        )
        .join('')}</div></fieldset>`
  );
  return `<section><h2>创作要求 · ${sample}</h2><p>${escapeText(brief)}</p>
    <nav>${tabs.join('')}</nav>${frames.join('')}<div class="polls">${votes.join('')}</div>
    <input type="text" placeholder="可选，记下一处影响判断的画面细节" aria-label="补充观察" maxlength="600" name="${sample}-note"></section>`;
}
function page(ballot, panels) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>画面盲评 · Wing</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;max-width:1680px;padding:3vw;font:16px/1.55 system-ui,sans-serif;color:#e8ecef;background:#121619}
header,nav,footer,.poll,.pair{display:flex;align-items:center;gap:10px}header,footer{justify-content:space-between}
h1{font-size:24px;margin:0}h2{font-size:15px;color:#90dacf;margin:0}p{margin:.4rem 0 1rem}
small,output{color:#b8c5c6}section{margin:24px 0;padding:22px;border:1px solid #343d42;border-radius:18px;background:#1a2024}
nav{flex-wrap:wrap;margin:1rem 0}.pair[hidden]{display:none}figure{position:relative;margin:0;flex:1;min-width:0}img{display:block;width:100%;max-height:63vh;object-fit:contain;background:#101316;border-radius:8px}
figcaption{text-align:center;color:#b8c5c6;font-size:14px;padding:0 0 6px}
button,label span,input[type=text]{font:inherit;cursor:pointer;display:block;background:#293237;color:inherit;border:1px solid #3e4c50;border-radius:8px;padding:7px 13px}
button[aria-pressed=true],input:checked+span,button[type=submit]{color:#081c20;background:#9ae3d4;border-color:transparent}
.polls{display:grid;grid-template-columns:repeat(auto-fit,minmax(224px,1fr));gap:14px;margin:1.2rem 0}
fieldset,legend{padding:0;border:0;margin:0}legend{font-weight:650}fieldset{min-width:0}.poll{margin-top:9px;gap:4px}
label{position:relative;flex:1}label input{position:absolute;opacity:0;width:100%;height:100%;cursor:pointer;margin:0}
label span{font-size:14px;text-align:center;padding:8px 0}input:focus-visible+span{outline:2px solid white}
input[type=text]{width:100%;cursor:text}button:hover,label:hover span{border-color:#a0d6ce}
@media(max-width:680px){section{padding:12px}.pair{flex-direction:column}figure{width:100%}nav{gap:4px}button{font-size:14px;padding:6px 9px}}
</style></head><body><header><h1>Wing · 画面盲评</h1><output aria-live="polite"></output></header>
<small>每题左右位置随机。切换画面查看相同试玩步骤的两种方案。截图无法证明手感、帧率或通关情况，证据不足可选「看不出」。</small>
<form>${panels.join('\n')}<footer><small>选择仅保留在本页，关闭前请导出。</small><button type="submit">导出评分</button></footer></form>
<script>
const form=document.querySelector('form');
for(const section of form.querySelectorAll('section')){
  const buttons=section.querySelectorAll('nav button');
  for(const button of buttons)button.onclick=()=>{
    for(const item of buttons)item.setAttribute('aria-pressed',String(item===button));
    section.querySelectorAll('.pair').forEach((frame,i)=>{frame.hidden=i!==Number(button.dataset.view)});
  };
}
function progress(){
  document.querySelector('output').textContent='已评 '+form.querySelectorAll(':checked').length+' / '+form.querySelectorAll('fieldset').length;
}
form.onchange=progress;
progress();
form.onsubmit=event=>{
  event.preventDefault();
  const votes=Object.fromEntries(new FormData(form));
  const result={version:1,ballot:'${ballot}',votes};
  const link=document.createElement('a');
  link.download='votes-'+result.ballot+'.json';
  link.href=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),3000);
};
</script></body></html>`;
}

const { key, page: html } = compare(load('a'), load('b'));
const out = path.resolve(values.out);
fs.mkdirSync(out, { mode: 0o700 });
const write = (name, text) =>
  fs.writeFileSync(path.join(out, name), canonicalTextBytes(text), { flag: 'wx', mode: 0o600 });
write('private-key.json', JSON.stringify({ ...key, reviewSha256: hash(canonicalTextBytes(html)) }, null, 2));
write('review.html', html);
console.log('Share review.html only. Keep private-key.json separate.');
