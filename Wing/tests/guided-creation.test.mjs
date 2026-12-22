// SPDX-License-Identifier: Apache-2.0
// Guided creation settles a new game step by step: a design document, then an art style, the main character, the
// other main characters, the core play and the music, each picked from what the creator's AI offers. The game is
// then written from what was picked, and the chosen pictures and music go into it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { creatorChoices } from '../server/agent-orchestrator.mjs';
import { readAgentEvent } from '../server/local-agents.mjs';
import { encodeRgbaToPng } from '../server/atlas-baker.mjs';
import { GuidedCreation, cleanSvg, hasTransparentEdges } from '../server/guided-creation.mjs';
import { createWingServer } from '../server/index.mjs';
import { noteFrequency, readScore, renderScoreWav } from '../server/score-synth.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');
// Early single-file Wing games, kept as fixtures of a project to work on and of a game an agent writes.
const fixtureGames = path.join(wingDir, 'tests', 'fixtures', 'games');
const BRIEF = '一个在海湾退潮时拾贝壳的小游戏，躲开涨潮的浪花';

// No agent installed on this machine may run here: PATH and LOCALAPPDATA name an empty folder for the whole file.
const emptyFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-guided-none-'));
process.env.PATH = emptyFolder;
process.env.LOCALAPPDATA = emptyFolder;
after(() => fs.rmSync(emptyFolder, { recursive: true, force: true }));

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A workbench with its own home and AI settings. */
async function startWing(t, providers) {
  const home = tempDir(t, 'guided-home');
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  // These cases are of the agents that answer in one message; tests/game-studio.test.mjs covers the studio.
  if (providers)
    fs.writeFileSync(path.join(home, 'providers.local.json'), JSON.stringify({ studio: false, ...providers }));
  const gamesRoot = path.join(home, 'games');
  fs.cpSync(path.join(fixtureGames, 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'), { recursive: true });
  const app = await createWingServer({ gamesRoot, port: 0 });
  t.after(async () => {
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
  });
  const call = async (route, body, method) => {
    const res = await fetch(app.url + route, {
      method: method || (body === undefined ? 'GET' : 'POST'),
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, ...(await res.json()) };
  };
  return { call, url: app.url, home, gamesRoot };
}

/**
 * A local agent at a path of its own, named `name`, that answers each step of a guided creation and writes the game
 * in the end; `env` adds to what it is told. It records its arguments and the specification of each call.
 */
function fakeAgent(t, name, env = {}) {
  const dir = tempDir(t, 'guided-agent');
  const script = path.join(wingDir, 'tests', 'fixtures', 'fake-agent.mjs');
  const log = path.join(dir, 'log.jsonl');
  const game = path.join(dir, 'game.json');
  const pictures = path.join(dir, 'pictures');
  const vars = { FAKE_AGENT_LOG: log, FAKE_AGENT_GAME: game, FAKE_AGENT_PICTURE_DIR: pictures, ...env };
  let bin;
  if (process.platform === 'win32') {
    bin = path.join(dir, name + '.cmd');
    const sets = Object.entries(vars).map(([key, value]) => `@set "${key}=${value}"\r\n`);
    fs.writeFileSync(bin, `${sets.join('')}@"${process.execPath}" "${script}" %*\r\n`);
  } else {
    bin = path.join(dir, name);
    const exports = Object.entries(vars).map(([key, value]) => `${key}='${value}'`);
    fs.writeFileSync(bin, `#!/bin/sh\nexport ${exports.join(' ')}\nexec "${process.execPath}" "${script}" "$@"\n`, {
      mode: 0o755
    });
  }
  fs.writeFileSync(
    game,
    JSON.stringify({
      title: '别的名字',
      subtitle: '退潮拾贝',
      controls: '方向键移动',
      summary: '海湾拾贝的首玩版本',
      gameMjs: fs.readFileSync(path.join(fixtureGames, 'catch-the-moon', 'game.mjs'), 'utf8'),
      slots: [
        { id: 'seal-hero', label: '主角', kind: 'sprite2d' },
        { id: 'full-moon-emblem', label: '月亮徽记', kind: 'sprite2d' }
      ]
    })
  );
  const calls = () =>
    fs
      .readFileSync(log, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(line => JSON.parse(line));
  return { bin, calls, last: () => calls().at(-1) };
}

/** The pictures a call to Codex was handed with `--image`. */
const handed = call => call.args.flatMap((arg, index) => (arg === '--image' ? [call.args[index + 1]] : []));

test('a guided creation settles each step from what the AI offers, then writes the game from it', async t => {
  const codex = fakeAgent(t, 'codex');
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: codex.bin }
  });
  const guided = (action, body) => wing.call(`/api/guided/${draft.id}/${action}`, body);

  // The design document comes first, with the main character and the other main characters it names.
  let { status, draft } = await wing.call('/api/guided', { brief: BRIEF, choices: { dimension: '2d' } });
  assert.equal(status, 200);
  assert.equal(draft.doc.title, '海湾拾贝');
  // The notice of it opens the draft, which a page read anew meanwhile had lost.
  const [written] = (await wing.call('/api/builds')).recent;
  assert.deepEqual([written.kind, written.title, written.briefId], ['guided', '《海湾拾贝》的设定文档', draft.id]);
  assert.deepEqual(
    draft.doc.others.map(other => other.name),
    ['老船长', '寄居蟹王']
  );
  assert.equal(draft.docConfirmed, false);
  assert.match(codex.last().specification, /一个在海湾退潮时拾贝壳的小游戏/);
  assert.match(codex.last().specification, /2D 游戏：用 wingPlay 编写/);

  // Nothing further is offered before the document is confirmed.
  const early = await guided('generate', { step: 'style' });
  assert.equal(early.status, 409);
  assert.equal(early.code, 'GUIDED_NOT_READY');

  // The creator's words rewrite the document, which the AI is shown as they have edited it on the page.
  const edited = { title: '我的海湾', text: draft.doc.text + '\n\n## 我改的\n贝壳会自己走路。' };
  ({ draft } = await guided('generate', { step: 'doc', notes: '加一个灯塔', doc: edited }));
  assert.equal(draft.doc.title, '灯塔海湾');
  assert.match(codex.last().specification, /这一步创作者的补充要求：\n加一个灯塔/);
  assert.match(codex.last().specification, /【当前设定文档】《我的海湾》\n[\s\S]*贝壳会自己走路。/);
  // What the creator edits is what is confirmed.
  ({ draft } = await guided('pick', {
    step: 'doc',
    doc: { title: '灯塔海湾', text: draft.doc.text + '\n\n## 补充\n灯塔会在夜里亮起。' }
  }));
  assert.equal(draft.docConfirmed, true);
  assert.match(draft.doc.text, /灯塔会在夜里亮起/);

  // Five art styles, each drawn by Codex; a picture is served as an image that runs nothing.
  ({ draft } = await guided('generate', { step: 'style' }));
  const styles = draft.steps.style.options;
  assert.equal(styles.length, 5);
  assert.ok(styles.every(option => option.imageUrl?.endsWith('.png')));
  assert.deepEqual(styles[0].palette, ['#102030', '#f0c040']);
  assert.match(codex.last().specification, /灯塔会在夜里亮起/);
  assert.match(codex.last().specification, /image generation tool/);
  const picture = await fetch(wing.url + styles[1].imageUrl);
  assert.equal(picture.headers.get('content-type'), 'image/png');
  assert.match(picture.headers.get('content-security-policy'), /sandbox/);
  assert.deepEqual([...new Uint8Array(await picture.arrayBuffer()).slice(1, 4)], [80, 78, 71]);
  ({ draft } = await guided('pick', { step: 'style', option: styles[1].id }));
  const styleFile = path.join(wing.home, 'guided', draft.id, 'files', styles[1].image);

  // The main character is drawn in the chosen style, whose picture Codex is handed.
  ({ draft } = await guided('generate', { step: 'hero' }));
  assert.deepEqual(handed(codex.last()), [styleFile]);
  assert.match(codex.last().specification, /【已选定的美术风格】风格2/);
  assert.match(codex.last().specification, /transparent background/);
  const heroes = draft.steps.hero.options;
  assert.equal(heroes.length, 3);
  ({ draft } = await guided('pick', { step: 'hero', option: heroes[0].id }));
  const heroFile = path.join(wing.home, 'guided', draft.id, 'files', heroes[0].image);

  // The other characters are drawn beside the chosen main character.
  ({ draft } = await guided('generate', { step: 'cast' }));
  assert.deepEqual(handed(codex.last()), [styleFile, heroFile]);
  assert.match(codex.last().specification, /老船长（指点航路的长者）/);
  // The creator's own picture may be picked like an option.
  ({ draft } = await guided('upload', {
    step: 'cast',
    attachments: [
      {
        name: '我的草图.png',
        mimeType: 'image/png',
        dataUrl: 'data:image/png;base64,' + encodeRgbaToPng(2, 2, Buffer.alloc(16, 200)).toString('base64')
      }
    ]
  }));
  assert.equal(draft.steps.cast.uploads[0].name, '我上传的图');
  ({ draft } = await guided('pick', { step: 'cast', option: draft.steps.cast.uploads[0].id }));

  // Ways to play are written out; music is composed as a score and played by Wing.
  ({ draft } = await guided('generate', { step: 'mode' }));
  assert.equal(draft.steps.mode.options.length, 4);
  assert.equal(draft.steps.mode.options[0].rules, '收集贝壳，避开浪花');
  const refused = await guided('pick', { step: 'mode', option: draft.steps.cast.uploads[0].id });
  assert.equal(refused.code, 'GUIDED_OPTION_INVALID');
  ({ draft } = await guided('pick', { step: 'mode', option: draft.steps.mode.options[0].id }));
  ({ draft } = await guided('generate', { step: 'music' }));
  assert.match(codex.last().specification, /【已选定的核心玩法】玩法1/);
  const tunes = draft.steps.music.options;
  assert.equal(tunes.length, 3);
  const tune = await fetch(wing.url + tunes[2].audioUrl);
  assert.equal(tune.headers.get('content-type'), 'audio/wav');
  assert.equal(Buffer.from(await tune.arrayBuffer()).toString('ascii', 0, 4), 'RIFF');
  ({ draft } = await guided('pick', { step: 'music', option: tunes[2].id }));
  assert.equal(draft.ready, true);

  // Another art style sends the characters and the music back to be offered anew; the play stays chosen.
  ({ draft } = await guided('pick', { step: 'style', option: styles[3].id }));
  assert.deepEqual(draft.missing, ['hero', 'cast', 'music']);
  assert.equal(draft.steps.mode.picked, draft.steps.mode.options[0].id);
  assert.equal(draft.steps.hero.options.length, 0);
  assert.ok(!fs.existsSync(heroFile), 'the options sent back leave no files behind');
  assert.equal((await guided('build', {})).code, 'GUIDED_NOT_READY');
  for (const step of ['hero', 'cast', 'music']) {
    ({ draft } = await guided('generate', { step }));
    ({ draft } = await guided('pick', { step, option: draft.steps[step].options[0].id }));
  }
  assert.equal(draft.ready, true);

  // The game is written from everything picked, with the chosen pictures in hand.
  const built = await guided('build', {});
  assert.equal(built.status, 200);
  const writing = codex.last();
  assert.match(writing.specification, /游戏名：《灯塔海湾》/);
  assert.match(writing.specification, /【已选定的美术风格】风格4/);
  assert.match(writing.specification, /【已选定的主角】主角1/);
  assert.match(writing.specification, /【已选定的其他主要角色】群像1/);
  assert.match(writing.specification, /【已选定的背景音乐】音乐1/);
  assert.match(writing.specification, /灯塔会在夜里亮起/);
  assert.equal(handed(writing).length, 3);
  assert.equal(built.project.title, '灯塔海湾');

  // The chosen main character, drawn on a transparent background, is the game's main character; the music plays.
  const dir = path.join(wing.gamesRoot, built.project.id);
  const { slots } = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8'));
  const hero = slots.find(slot => slot.id === 'seal-hero');
  assert.match(hero.url, /seal-hero-design\.png$/);
  const theme = slots.find(slot => slot.id === 'theme-bgm');
  assert.equal(theme.kind, 'audio_bgm');
  assert.match(theme.url, /theme-bgm\.wav$/);
  assert.ok(fs.existsSync(path.join(dir, 'assets', 'theme-bgm.wav')));
  assert.deepEqual(fs.readdirSync(path.join(dir, 'design')).sort(), [
    'brief.md',
    'cast.png',
    'design-doc.md',
    'hero.png',
    'music.wav',
    'style.png'
  ]);
  assert.match(fs.readFileSync(path.join(dir, 'design', 'design-doc.md'), 'utf8'), /灯塔会在夜里亮起/);
  assert.match(fs.readFileSync(path.join(dir, 'design', 'brief.md'), 'utf8'), /「群像1」[\s\S]*`design\/cast\.png`/);
  // The draft is gone once its game is written.
  assert.equal((await wing.call(`/api/guided/${draft.id}`)).status, 404);
});

/**
 * A guided creation whose AI and whose building of the game are stood in for. `asked` are the requests the AI was sent;
 * while `down`, it answers none, and one sent while it is `held` waits for that promise. `made` is what the games were
 * made from.
 */
function guidedDesk(t) {
  const desk = { asked: [], made: [], down: false, held: null, blind: undefined };
  const doc = ['## 一句话卖点', '在海湾里拾贝。', '## 世界观与基调', '退潮的海湾很安静。'.repeat(12)].join('\n');
  const option = n => ({
    name: `选项${n}`,
    desc: `第 ${n} 种`,
    palette: ['#102030', '#f0c040'],
    svg: `<svg viewBox="0 0 ${n} ${n}"></svg>`,
    rules: '收集贝壳。\n碰到浪花就输。',
    controls: '方向键',
    score: { bpm: 120, bars: 1, tracks: [{ instrument: 'bell', notes: [[0, 1, 'E5']] }] }
  });
  const orchestrator = {
    async runDesignStep({ prompt, images, accept }) {
      const text = prompt('claude');
      desk.asked.push({ text, images });
      await desk.held;
      if (desk.down) throw new Error('AI 没有回应');
      const parsed = text.includes('write the game design document')
        ? { title: '海湾拾贝', doc, hero: { name: '小汐', desc: '拾贝的女孩' }, others: [] }
        : { options: [1, 2, 3].map(option) };
      assert.equal(accept(parsed), null);
      return { parsed, engineUsed: '本机 Claude Code', attempts: [], blind: desk.blind };
    },
    async createProjectFromSpark(options) {
      desk.made.push(options);
      return { id: 'bay', title: options.guided.title };
    }
  };
  const byok = { imageProviderAvailable: () => false, musicProviderAvailable: () => false };
  const root = path.join(tempDir(t, 'guided-desk'), 'guided');
  return Object.assign(desk, { root, guided: new GuidedCreation({ root, orchestrator, byok }) });
}

/** Confirms the design document of `id`, takes the first option of every other step, and has the game built. */
async function buildFirst(guided, id) {
  guided.pick(id, 'doc');
  for (const step of ['style', 'hero', 'mode', 'music']) {
    const { steps } = await guided.generate(id, step);
    guided.pick(id, step, steps[step].options[0].id);
  }
  return guided.build(id);
}

test('everything settled step by step goes with the game, the way to play and the first pictures included', async t => {
  const { guided, made, root } = guidedDesk(t);
  const { id } = await guided.start({
    brief: BRIEF,
    attachments: [
      {
        name: '海湾.png',
        dataUrl: `data:image/png;base64,${encodeRgbaToPng(1, 1, Buffer.alloc(4, 9)).toString('base64')}`
      }
    ],
    choices: { orientation: 'portrait', build: 'whole' }
  });
  assert.deepEqual(await buildFirst(guided, id), { id: 'bay', title: '海湾拾贝' });
  assert.deepEqual(fs.readdirSync(root), []);
  const [{ choices, guided: settled }] = made;
  assert.deepEqual(choices, { orientation: 'portrait', build: 'whole' });
  const [page, doc, ...pictures] = settled.designFiles;
  assert.deepEqual(
    pictures.map(({ name, file }) => [name, path.basename(file)]),
    [
      ['style.svg', 'style-1-1.svg'],
      ['hero.svg', 'hero-1-1.svg'],
      ['music.wav', 'music-1-1.wav'],
      ['reference-1.png', 'brief-upload-1.png']
    ]
  );
  // The document had said nothing of the way to play the creator chose after it.
  assert.equal(doc.name, 'design-doc.md');
  assert.equal(doc.text, `# 《海湾拾贝》\n\n${settled.doc}\n`);
  assert.match(
    settled.doc,
    /^## 一句话卖点\n[\s\S]*\n\n## 选定的核心玩法\n\n\*\*选项1\*\*：第 1 种\n\n- 规则：收集贝壳。\n碰到浪花就输。\n- 操作：方向键$/
  );
  // The same page as a game made from one brief keeps, written without asking an AI.
  assert.equal(page.name, 'brief.md');
  assert.equal(
    page.text,
    `# 《海湾拾贝》开工前的一页说明

创作者看过并同意了下面这一页，开工以它为准；它和原话有出入时以这一页为准。创作者最后回答、换掉和补充的，和别处不一样时都以它们为准。

## 这是什么游戏

在海湾里拾贝。

创作者的原话：

> ${BRIEF}

## 问过创作者的

- 用哪种画风？ 创作者选了「选项1」：第 1 种 配色：#102030 #f0c040
- 主角小汐长什么样？ 创作者选了「选项1」：第 1 种
- 核心玩法怎么玩？ 创作者选了「选项1」：第 1 种 规则：收集贝壳。 碰到浪花就输。 操作：方向键
- 配什么音乐？ 创作者选了「选项1」：第 1 种

## 画面

- \`design/style.svg\`：选定的美术风格（选项1）
- \`design/hero.svg\`：选定的主角（选项1）
- \`design/reference-1.png\`：创作者给的参考图（海湾.png）
`
  );
});

test('a step written by a model that sees no pictures says so, until one that does has written it', async t => {
  const desk = guidedDesk(t);
  desk.blind = true;
  const { id, docUnseen } = await desk.guided.start({ brief: BRIEF });
  assert.equal(docUnseen, true);
  desk.guided.pick(id, 'doc');
  assert.equal((await desk.guided.generate(id, 'style')).steps.style.unseen, true);
  desk.blind = undefined;
  const { steps, docUnseen: still } = await desk.guided.generate(id, 'style');
  assert.deepEqual([steps.style.unseen, still], [false, true]);
});

test('a picture that holds nothing is refused by its name, and leaves nothing behind', async t => {
  const { guided, asked, root } = guidedDesk(t);
  const empty = { name: '空的.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,' };
  const refused = { status: 400, code: 'ATTACHMENT_UNSUPPORTED', message: /^「空的\.png」打不开/ };
  await assert.rejects(guided.start({ brief: BRIEF, attachments: [empty] }), refused);
  assert.deepEqual([asked.length, fs.readdirSync(root)], [0, []]);
  const { id } = await guided.start({ brief: BRIEF });
  const before = guided.get(id);
  await assert.rejects(guided.generate(id, 'doc', { notes: '照这张图', attachments: [empty] }), refused);
  assert.throws(() => guided.upload(id, 'style', [empty]), refused);
  assert.deepEqual(guided.get(id), before);
});

test('a draft from before the whole game could be asked for is built as it was, its first milestone alone', async t => {
  const { guided, made, root } = guidedDesk(t);
  const { id, choices } = await guided.start({ brief: BRIEF });
  assert.deepEqual(choices, { build: 'core' });
  const file = path.join(root, id, 'draft.json');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), choices: {} }));
  await buildFirst(guided, id);
  assert.equal(creatorChoices(made[0].choices).build, 'core');
});

test('the newest ten guided creations are kept, and none the AI is at work on is removed', async t => {
  const desk = guidedDesk(t);
  const { guided, root } = desk;
  const ids = [];
  // Told apart by time, as creations a person starts are.
  const written = (id, minute) => {
    const at = new Date(Date.UTC(2026, 0, 1, 0, minute));
    fs.utimesSync(path.join(root, id, 'draft.json'), at, at);
  };
  const start = async () => {
    const { id } = await guided.start({ brief: BRIEF });
    ids.push(id);
    written(id, ids.length);
  };
  for (let count = 0; count < 10; count++) await start();
  let answer;
  desk.held = new Promise(resolve => (answer = resolve));
  const working = guided.generate(ids[0], 'doc');
  desk.held = null;
  written(ids[0], 1);
  fs.mkdirSync(path.join(root, 'something-else'));
  await start();
  await start();
  const kept = [...ids.filter((_, index) => index !== 1), 'something-else'];
  assert.deepEqual(new Set(fs.readdirSync(root)), new Set(kept));
  answer();
  assert.equal((await working).id, ids[0]);
  written(ids[0], 1);
  await start();
  assert.deepEqual(new Set(fs.readdirSync(root)), new Set([...ids.slice(3), 'something-else']));
});

test('a document is rewritten as the creator edited it, and their edits stay when it could not be', async t => {
  const desk = guidedDesk(t);
  const { guided, asked } = desk;
  const { id, doc } = await guided.start({ brief: BRIEF });
  const edited = { title: '我的海湾', text: '潮水每天来两次，贝壳会自己走路，捡满一篮就回家。' };
  desk.down = true;
  await assert.rejects(guided.generate(id, 'doc', { notes: '加一个灯塔', doc: edited }), /AI 没有回应/);
  const { text } = asked.at(-1);
  assert.ok(text.includes(`【当前设定文档】《${edited.title}》\n${edited.text}\n`));
  assert.ok(!text.includes(doc.text));
  assert.deepEqual([guided.get(id).doc.title, guided.get(id).doc.text], [edited.title, edited.text]);
  // Without edits it is rewritten from the document as Wing has it.
  desk.down = false;
  assert.equal((await guided.generate(id, 'doc', { notes: '加一个灯塔' })).doc.title, '海湾拾贝');
  assert.ok(asked.at(-1).text.includes(`【当前设定文档】《${edited.title}》`));
});

test('pictures Codex keeps only in its session folder are found there', async t => {
  const codexHome = tempDir(t, 'guided-codex-home');
  const previous = process.env.CODEX_HOME;
  process.env.CODEX_HOME = codexHome;
  t.after(() => {
    if (previous === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = previous;
  });
  const codex = fakeAgent(t, 'codex', { FAKE_AGENT_PICTURE_EVENTS: 'folder' });
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: codex.bin }
  });
  let { draft } = await wing.call('/api/guided', { brief: BRIEF });
  ({ draft } = await wing.call(`/api/guided/${draft.id}/pick`, { step: 'doc' }));
  ({ draft } = await wing.call(`/api/guided/${draft.id}/generate`, { step: 'style' }));
  assert.equal(draft.steps.style.options.filter(option => option.imageUrl).length, 5);
  // Each step is answered in an empty folder of its own, removed after, not among the creator's games.
  assert.ok(codex.calls().length >= 2);
  for (const { cwd } of codex.calls()) {
    assert.match(path.basename(cwd), /^wing-agent-message-[a-zA-Z0-9]{6}$/);
    assert.equal(fs.existsSync(cwd), false);
  }
});

test('an agent that cannot draw writes its pictures as SVG, kept without scripts; a game with no other characters skips them', async t => {
  const claude = fakeAgent(t, 'claude', { FAKE_AGENT_GUIDED_OTHERS: '0' });
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'claude',
    customCliPaths: { claude: claude.bin }
  });
  let { draft } = await wing.call('/api/guided', { brief: BRIEF });
  assert.deepEqual(draft.skipped, ['cast']);
  ({ draft } = await wing.call(`/api/guided/${draft.id}/pick`, { step: 'doc' }));
  ({ draft } = await wing.call(`/api/guided/${draft.id}/generate`, { step: 'style' }));
  assert.match(claude.last().specification, /self-contained SVG/);
  const option = draft.steps.style.options[0];
  assert.match(option.imageUrl, /\.svg$/);
  const svg = await (await fetch(wing.url + option.imageUrl)).text();
  assert.match(svg, /<rect/);
  assert.doesNotMatch(svg, /<script|onclick/);
  ({ draft } = await wing.call(`/api/guided/${draft.id}/pick`, { step: 'style', option: option.id }));
  ({ draft } = await wing.call(`/api/guided/${draft.id}/generate`, { step: 'hero' }));
  // Claude Code is told where the chosen picture is and may read its folder.
  const heroCall = claude.last();
  assert.match(heroCall.specification, /Reference pictures the creator chose/);
  assert.ok(heroCall.args.includes('--add-dir'));
  ({ draft } = await wing.call(`/api/guided/${draft.id}/pick`, {
    step: 'hero',
    option: draft.steps.hero.options[0].id
  }));
  const skipped = await wing.call(`/api/guided/${draft.id}/generate`, { step: 'cast' });
  assert.equal(skipped.status, 409);
  assert.match(skipped.error, /没有其他主要角色/);
  assert.deepEqual(draft.missing, ['mode', 'music']);
  // Abandoned, the creation leaves nothing behind.
  assert.equal((await wing.call(`/api/guided/${draft.id}`, undefined, 'DELETE')).status, 200);
  assert.ok(!fs.existsSync(path.join(wing.home, 'guided', draft.id)));
});

test('with no AI, a guided creation is refused and leaves no draft', async t => {
  const wing = await startWing(t, { preferredBrain: 'builtin-synth' });
  const refused = await wing.call('/api/guided', { brief: BRIEF });
  assert.equal(refused.status, 503);
  assert.equal(refused.code, 'AI_UNAVAILABLE');
  assert.match(refused.error, /分步创作要由 AI 完成/);
  assert.deepEqual(fs.readdirSync(path.join(wing.home, 'guided')), []);
  assert.equal((await wing.call('/api/guided', { brief: ' ' })).code, 'PROMPT_EMPTY');
});

test('a score plays as a WAV loop, whatever an AI got wrong in it', () => {
  assert.equal(Math.round(noteFrequency('A4')), 440);
  assert.equal(Math.round(noteFrequency('C4')), 262);
  assert.equal(noteFrequency('H4'), null);
  const score = readScore({
    bpm: 999,
    bars: 2,
    tracks: [
      {
        instrument: 'theremin',
        notes: [
          [0, 1, 'C4'],
          [0, 1, 'H4'],
          [9, 1, 'C4'],
          [-1, 1, 'C4']
        ]
      },
      { instrument: 'kick', notes: [[0], 4, { t: 2 }] },
      { instrument: 'pad', notes: [] }
    ]
  });
  assert.equal(score.bpm, 200);
  assert.deepEqual(
    score.tracks.map(track => [track.instrument, track.notes.length]),
    [
      ['lead', 1],
      ['kick', 3]
    ]
  );
  assert.equal(readScore({ tracks: [{ notes: [[0, 1, 'Z9']] }] }), null);
  assert.equal(renderScoreWav(null), null);
  const wav = renderScoreWav({ bpm: 120, bars: 2, tracks: [{ instrument: 'bell', notes: [[0, 2, 'E5']] }] });
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(24), 22050);
  // Two passes of a four-second loop, with a short tail.
  const seconds = (wav.length - 44) / 2 / 22050;
  assert.ok(seconds > 8 && seconds < 9.5, `${seconds} seconds`);
  const samples = new Int16Array(wav.buffer, wav.byteOffset + 44, (wav.length - 44) / 2);
  assert.ok(
    samples.some(sample => Math.abs(sample) > 10000),
    'the loop is heard'
  );
});

test('what an AI drew is kept as shapes, and a picture with a transparent background is told apart', t => {
  assert.equal(
    cleanSvg(
      'text <svg viewBox="0 0 1 1"><script>x()</script><a href="https://x.test"><rect onload="y()" fill="url(#g)"/></a><use href="#g"/></svg> after'
    ),
    '<svg viewBox="0 0 1 1"><a><rect fill="url(#g)"/></a><use href="#g"/></svg>'
  );
  assert.equal(cleanSvg('no picture'), null);
  const dir = tempDir(t, 'guided-pictures');
  const write = (name, alpha) => {
    const rgba = Buffer.alloc(4 * 4 * 4, 255);
    for (let at = 0; at < 16; at++) rgba[at * 4 + 3] = alpha(at % 4, Math.floor(at / 4));
    fs.writeFileSync(path.join(dir, name), encodeRgbaToPng(4, 4, rgba));
    return path.join(dir, name);
  };
  assert.equal(hasTransparentEdges(write('clear.png', (x, y) => (x % 3 && y % 3 ? 255 : 0))), true);
  assert.equal(hasTransparentEdges(write('solid.png', () => 255)), false);
  assert.equal(hasTransparentEdges(path.join(dir, 'missing.png')), false);
});

test('a picture Codex draws is read from its event, by file or carried in it', () => {
  assert.deepEqual(readAgentEvent('codex', { type: 'item.started', item: { type: 'image_generation' } }), {
    notes: ['开始画一张图']
  });
  assert.deepEqual(
    readAgentEvent('codex', { type: 'item.completed', item: { type: 'image_generation', saved_path: 'C:/p/1.png' } }),
    { picture: { path: 'C:/p/1.png' } }
  );
  const base64 = 'A'.repeat(200);
  assert.deepEqual(
    readAgentEvent('codex', { type: 'item.completed', item: { type: 'image_generation', result: base64 } }),
    { picture: { base64 } }
  );
});
