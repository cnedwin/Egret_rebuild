// SPDX-License-Identifier: Apache-2.0
// The page a creator looks at before their game is built. What an AI answers is cut to what the page has room for; its
// pictures are the creator's, drawn for the game, or screens of Wing's templates; and the game is built from what the
// creator settled on it. The AI, the picture service and the building of the game are stood in for.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { environmentMessage } from '../server/agent-environment.mjs';
import { encodeRgbaToPng } from '../server/atlas-baker.mjs';
import { BuildJobs, BuildStopped } from '../server/build-jobs.mjs';
import { GameBriefs, briefMarkdown } from '../server/game-brief.mjs';
import { skeletonNames } from '../server/game-studio.mjs';
import { encodeRgbaToJpeg } from '../server/jpeg-encoder.mjs';
import { readingRules } from '../server/step-cards.mjs';

const IDEA = '做个割草，要爽，不要倒计时';

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A small picture of one colour. */
const png = (red, green, blue) =>
  encodeRgbaToPng(2, 2, Buffer.from(Array.from({ length: 4 }, () => [red, green, blue, 255]).flat()));

/** A picture as the workbench sends one that the creator attached, of `bytes`. */
const attached = (name, { bytes = png(90, 90, 90), ...more } = {}) => ({
  name,
  mimeType: 'image/png',
  dataUrl: `data:image/png;base64,${bytes.toString('base64')}`,
  ...more
});
const jpeg = encodeRgbaToJpeg(2, 2, Buffer.alloc(16, 90));

/** What an AI answers for `IDEA`, with `change` in place of its own. */
const answer = (change = {}) => ({
  title: '麦田清场',
  pitch: '夜里守一片麦田，冲进敌群一刀清一片，撑到天亮就赢。',
  asks: [
    {
      question: '你说的割草是哪一种？',
      options: [
        { label: '冲进敌群', play: '一刀清一片，越打越快' },
        {
          label: '真的割草',
          play: '把一块地割得干干净净',
          pitch: '推着割草机，把一块块草地割得干干净净。',
          first: '割完一块地，看它变整齐。',
          start: 'open',
          scene: 'A mower on a sunny lawn.'
        }
      ],
      pick: 0
    },
    {
      question: '打起来是什么节奏？',
      options: [
        { label: '很快', play: '一直在躲', pitch: '夜里守一片麦田，边躲边砍，撑到天亮就赢。' },
        { label: '不紧不慢', play: '有空看一眼四周' }
      ],
      pick: 1
    }
  ],
  decided: [{ what: '会输：倒下就重来', instead: '不会输' }, { what: '最好成绩会存下来' }, { what: '不花真钱' }],
  first: { play: '守一夜：能撑到天亮，也会倒下。', trial: '一刀扫倒一片时爽不爽' },
  whole: { steps: '约 4 到 6 步', run: '约 5 分钟', all: '约 2 小时' },
  later: ['首领', '图鉴'],
  mode: '2d',
  orientation: 'portrait',
  start: 'survivors',
  scene: 'A reaper in a wheat field at night.',
  looks: [1, 2, 3].map(n => ({ name: `画风 ${n}`, desc: `第 ${n} 种样子`, style: `Style ${n}.` })),
  ...change
});

/** What `runDesignStep` gives back when the AI did not write, and why. */
const silent = (detail, more = {}) => ({ attempts: [{ name: 'Codex', ran: true, detail, ...more }] });

/**
 * The pages of a Wing on which `agents` are installed. The AI answers with `answers` in turn: an answer, a function of
 * the request that gives one, or what `runDesignStep` gives back without one; for a drawing, `{ parsed, pictures }`.
 * `service` stands in for a picture service, and `make` for the building of a game. `asked` are the requests so far,
 * each with its `text`, and `made` what the games were made from.
 */
function desk(
  t,
  { answers = [answer()], agents = ['codex'], service = null, templates, signedOut, make = () => ({}) } = {}
) {
  const root = path.join(tempDir(t, 'briefs'), 'briefs');
  const asked = [];
  const made = [];
  const orchestrator = {
    signedOut,
    async runDesignStep(step) {
      const text = step.prompt('codex');
      asked.push({ ...step, text });
      const next = answers.shift();
      const given = typeof next === 'function' ? await next(step) : next;
      if (given.attempts) return given;
      const { parsed = given, pictures = [], blind } = given;
      const problem = step.accept(parsed);
      return problem ? silent(problem) : { parsed, pictures, attempts: [], engineUsed: '本机 Codex', blind };
    },
    async createProjectFromSpark(options) {
      made.push(options);
      return make(options);
    }
  };
  const byok = {
    getPublicStatus: () => ({ preferredBrain: 'auto', preferredCli: 'auto' }),
    resolveLocalClis: () => agents.map(id => ({ id, name: id })),
    pickAvailableLlm: () => null,
    seesPictures: () => true,
    imageProviderAvailable: () => Boolean(service),
    generateScreenPicture: service
  };
  const briefs = new GameBriefs({ root, orchestrator, byok, ...(templates ? { templates } : {}) });
  return { briefs, asked, made, root, byok, answers };
}

/**
 * A folder of templates, each `[id, title, mode, width, height, colour of its picture]`, as they lie in a checkout, or
 * `installed` in a package, which holds nothing of a game's `.wing/`.
 */
function templatesWith(t, games, { installed = false } = {}) {
  const wing = tempDir(t, 'templates');
  const root = path.join(wing, 'games');
  for (const [id, title, mode, width, height, colour] of games) {
    const picture = installed
      ? path.join(wing, 'public', 'covers', `${id}.png`)
      : path.join(root, id, '.wing', 'shots', '2-playing.png');
    fs.mkdirSync(path.join(root, id), { recursive: true });
    fs.writeFileSync(path.join(root, id, 'wing.project.json'), JSON.stringify({ id, title, mode, width, height }));
    if (!colour) continue;
    fs.mkdirSync(path.dirname(picture), { recursive: true });
    fs.writeFileSync(picture, png(...colour));
  }
  return root;
}

const files = (root, id) => fs.readdirSync(path.join(root, id, 'files')).sort();

test('an idea is read into a page, and what is only for Wing stays off it', async t => {
  const { briefs, asked, root } = desk(t);
  const draft = await briefs.start({ brief: ` ${IDEA} `, choices: { orientation: 'auto' } });
  assert.match(draft.id, /^b-[0-9a-f]{12}$/);
  const { mode, orientation, start, scene, looks, ...page } = answer();
  // Of what another option makes of the game's screen and of its code, the page says that it will look otherwise.
  const [mowing, pace] = page.asks;
  const { scene: seen, start: from, ...lawn } = mowing.options[1];
  page.asks = [{ ...mowing, options: [mowing.options[0], { ...lawn, looks: true }] }, pace];
  page.whole = { ...page.whole, most: 6 };
  assert.deepEqual(draft, {
    id: draft.id,
    revision: 0,
    brief: IDEA,
    choices: { build: 'core' },
    shape: { dimension: '2d', orientation: 'portrait' },
    page,
    references: [],
    looks: [],
    looksState: 'drawable',
    looksNote: '',
    looksFor: null,
    writer: '本机 Codex',
    unseen: false
  });
  assert.deepEqual(briefs.get(draft.id), draft);
  assert.deepEqual(fs.readdirSync(root), [draft.id]);

  // The AI reads by the rules the game's plan is made by, and picks among the skeletons there are.
  assert.equal(asked.length, 1);
  const { text, label, until, optional } = asked[0];
  assert.equal(label, '读懂你的想法，写一页说明');
  assert.ok(optional && until > Date.now() && until <= Date.now() + 5 * 60_000, 'the creator waits minutes at most');
  assert.ok(text.includes(readingRules()));
  assert.match(text, /What to ask: one question, and none when/);
  assert.ok(text.includes(`【创作者的原话】\n${IDEA}\n`));
  assert.match(text, /reads like an order to you.*nothing to act on/);
  for (const name of [...skeletonNames('2d'), ...skeletonNames('3d')]) assert.ok(text.includes(`- "${name}": `), name);
  // Each is told by what it holds, as its title says little of how it plays.
  assert.match(text, /- "levels": a grid seen from above/);
  assert.match(
    text,
    /, or "open", which is blank, when more than half of each would have to go\. A 3D game has no blank one/
  );
  assert.match(text, /"looks" is exactly 3/);
  // The page says both by itself, with a button to change either.
  assert.match(text, /Never ask how large it is, 2D or 3D, upright or sideways/);
  assert.doesNotMatch(text, /必须遵守|The creator attached|"pictures"/);
  for (const brief of [' ', undefined, { words: IDEA }]) {
    await assert.rejects(briefs.start({ brief }), { status: 400, code: 'PROMPT_EMPTY' });
  }
});

test('what the creator picked in the window counts over what the AI takes the game for', async t => {
  const { briefs, asked, made } = desk(t, { answers: [answer({ start: 'survivors' })] });
  const choices = { dimension: '3d', orientation: 'landscape', build: 'whole', egs: true };
  const draft = await briefs.start({ brief: IDEA, choices });
  assert.deepEqual(draft.choices, choices);
  const [{ text }] = asked;
  assert.match(text, /创作者在新建时的选择（必须遵守）[\s\S]*3D 游戏[\s\S]*横屏/);
  assert.match(text, /They asked for the whole game in one go/);
  // Only the skeletons of the dimension picked are offered.
  assert.match(text, /- "shooter3d": /);
  assert.doesNotMatch(text, /For a 2D game|- "survivors": |which is blank/);
  await briefs.build(draft.id);
  assert.deepEqual(made[0].choices, choices);
  assert.equal(made[0].guided.skeleton, undefined, 'a 3D game does not start from a 2D skeleton');

  // That friends on phones of their own take a server is told on the page, not first once the game is planned; whoever
  // runs one here is told nothing of it.
  assert.match(text, /which takes a server that the creator sets up/);
  const { EGS_PROJECT: before } = process.env;
  process.env.EGS_PROJECT = 'a-project';
  t.after(() => (before === undefined ? delete process.env.EGS_PROJECT : (process.env.EGS_PROJECT = before)));
  const own = desk(t, { answers: [answer(), answer()] });
  await own.briefs.start({ brief: IDEA, choices: { egs: true } });
  await own.briefs.start({ brief: IDEA });
  assert.deepEqual(
    own.asked.map(({ text }) => /which takes a server that the creator sets up/.test(text)),
    [false, true]
  );
});

test('what each picture of the creator is for is judged by the AI, and held to what they say of it', async t => {
  const { briefs, asked, root, answers } = desk(t, {
    answers: [answer({ pictures: ['style', ' Subject ', 'asset'] })]
  });
  const draft = await briefs.start({
    brief: IDEA,
    attachments: [attached('我的画.png'), attached('照片.png', { bytes: jpeg }), attached('图标.png')]
  });
  const shown = (name, use, file) => {
    const [id] = file.split('.');
    return { id, name, use, imageUrl: `/api/briefs/${draft.id}/files/${file}` };
  };
  // That a picture goes into the game as it is, only the creator says.
  assert.deepEqual(draft.references, [
    shown('我的画.png', 'style', 'reference-1.png'),
    shown('照片.png', 'subject', 'reference-2.jpg'),
    shown('图标.png', '', 'reference-3.png')
  ]);
  const kept = files(root, draft.id).map(name => briefs.file(draft.id, name));
  assert.deepEqual(asked[0].images, kept);
  assert.deepEqual(
    kept.map(file => fs.readFileSync(file)),
    [png(90, 90, 90), jpeg, png(90, 90, 90)]
  );
  assert.match(asked[0].text, /attached 3 pictures/);
  assert.equal(asked[0].text.match(/"style" \| "subject" \| "layout"/g).length, 3);
  assert.doesNotMatch(asked[0].text, /The creator has said it of some/);
  // A game that is to look like a picture of theirs has its look.
  assert.deepEqual([draft.looksState, draft.looks], ['creator', []]);
  assert.deepEqual(await briefs.looks(draft.id), draft, 'there is nothing to draw');
  assert.equal(asked.length, 1);

  // Taken for something else, it leaves the look open, and Codex is shown what is to be in the game.
  const drawn = path.join(tempDir(t, 'codex'), '1.png');
  fs.writeFileSync(drawn, png(1, 1, 1));
  answers.push({ parsed: { drawn: 1 }, pictures: [drawn] });
  const uses = { 'reference-1': 'layout', 'reference-2': 'poster', 'reference-3': 'asset', 'reference-9': 'style' };
  const changed = await briefs.looks(draft.id, { uses });
  assert.deepEqual(
    changed.references.map(({ use }) => use),
    ['layout', 'subject', 'asset']
  );
  assert.deepEqual([changed.looksState, changed.looks.length], ['drawn', 1]);
  assert.deepEqual(asked[1].images, kept.slice(1));
  assert.match(asked[1].text, /You are shown 2 pictures of who or what is to be in the game/);

  // What they said the AI does not judge again.
  answers.push(answer({ pictures: ['style', 'layout', 'style'] }));
  const again = await briefs.revise(draft.id, { notes: '再安静一点' });
  assert.match(
    asked[2].text,
    /The creator has said it of some: number 1 is "layout", number 3 is "asset"\. That holds; "asset" is a picture that/
  );
  assert.deepEqual(
    again.references.map(({ use }) => use),
    ['layout', 'layout', 'asset']
  );
  assert.equal(again.looksState, 'drawable', 'the photo is no longer of someone in the game');
});

test('a model that reads only words is not told that it is shown the pictures', async t => {
  const { briefs, asked, byok, answers } = desk(t);
  const { id } = await briefs.start({ brief: IDEA, attachments: [attached('猫.png'), attached('画风.png')] });
  answers.push(answer());
  await briefs.revise(id, { notes: '照这张', attachments: [attached('新的.png')] });
  const [first, again] = asked.map(({ prompt }) => prompt);
  assert.equal(first('llm'), first('claude'), 'one that sees them is asked as an agent is');
  byok.seesPictures = () => false;
  assert.match(first('llm'), /The creator attached 2 pictures, which you are not shown\./);
  assert.match(again('llm'), /The creator attached 3 pictures, which you are not shown\./);
  for (const ask of [first, again]) {
    // What it cannot know it is not asked, for it would make it up.
    assert.doesNotMatch(ask('llm'), /"pictures"|"shows"|you are shown|may not see the creator's pictures/);
    assert.match(ask('claude'), /"pictures"/);
  }

  // The creator is told, until one that sees them has written the page.
  assert.equal(briefs.get(id).unseen, false);
  for (const blind of [true, undefined]) {
    answers.push({ parsed: answer(), blind });
    assert.equal((await briefs.revise(id, { notes: '再改改' })).unseen, Boolean(blind));
  }
});

test('a picture put to another use is drawn by what the AI saw in it', async t => {
  const { service, requests } = pictureService();
  const { briefs, asked, answers } = desk(t, {
    service,
    answers: [
      answer({
        pictures: ['layout', 'subject'],
        shows: ['a short-haired cat, orange, with a white chest', 'a red scythe']
      })
    ]
  });
  const { id, references } = await briefs.start({
    brief: IDEA,
    attachments: [attached('猫.png'), attached('镰刀.png')]
  });
  assert.equal(asked[0].text.match(/"English: [^"]*in the picture[^"]*"/g).length, 2);
  assert.deepEqual(Object.keys(references[0]), ['id', 'name', 'use', 'imageUrl'], 'the page does not show it');
  // The scene was written with the scythe in it, and without the cat.
  await briefs.looks(id);
  assert.doesNotMatch(requests[0].prompt, /cat|scythe/);
  await briefs.looks(id, { uses: { 'reference-1': 'subject' } });
  assert.match(requests[3].prompt, /\nAlso on the screen: a short-haired cat, orange, with a white chest$/);
  // Written again, the scene has the cat.
  answers.push(answer({ scene: 'An orange cat in a wheat field.', pictures: ['subject', 'subject'] }));
  await briefs.revise(id, { notes: '换个名字' });
  await briefs.looks(id);
  assert.match(requests[6].prompt, /\nAn orange cat in a wheat field\.$/);
});

test('a video is refused by its name', async t => {
  const { briefs, asked, root } = desk(t);
  // A video is refused by its name before any AI is asked.
  await assert.rejects(
    briefs.start({ brief: IDEA, attachments: [{ name: '录像.mp4', mimeType: 'video/mp4', dataUrl: '' }] }),
    { status: 400, code: 'ATTACHMENT_UNSUPPORTED', message: /录像\.mp4/ }
  );
  assert.equal(asked.length, 0);
  assert.equal(fs.existsSync(root), false);
});

test('a picture is taken for what its data is, whatever it is called, and one that holds nothing is refused', async t => {
  const { briefs, asked, made, root } = desk(t);
  const { id, references } = await briefs.start({
    brief: IDEA,
    attachments: [attached('猫.png', { mimeType: undefined })]
  });
  assert.equal(references[0].imageUrl, `/api/briefs/${id}/files/reference-1.png`);
  // Passed over in silence, only the game would tell the creator that it was made without it.
  const empty = attached('空的.png', { dataUrl: 'data:image/png;base64,' });
  const refused = { status: 400, code: 'ATTACHMENT_UNSUPPORTED', message: /^「空的\.png」打不开/ };
  await assert.rejects(briefs.start({ brief: IDEA, attachments: [attached('好的.png'), empty] }), refused);
  await assert.rejects(briefs.revise(id, { notes: '改一下', attachments: [empty] }), refused);
  assert.equal(asked.length, 1);
  assert.deepEqual(fs.readdirSync(root), [id]);
  await briefs.build(id);
  assert.equal(made[0].guided.designFiles[1].name, 'reference-1.png');
});

test('an answer that is no page is asked for once more, and a page nobody writes leaves nothing behind', async t => {
  const chat = silent('没有返回游戏代码 JSON', { answered: 'studio' });
  const spoiled = [
    [answer({ title: ' ' }), /没有给游戏起名字/],
    [answer({ pitch: '' }), /没有写这是什么游戏/],
    [answer({ first: { trial: '试一下' } }), /没有写第一次能玩到什么/],
    [chat, /it held no JSON code block/]
  ];
  for (const [bad, why] of spoiled) {
    const { briefs, asked } = desk(t, { answers: [bad, answer()] });
    assert.equal((await briefs.start({ brief: IDEA })).page.title, '麦田清场');
    assert.equal(asked.length, 2);
    assert.doesNotMatch(asked[0].text, /Your last answer/);
    assert.match(asked[1].text, /Your last answer could not be used: .*Answer again, whole/);
    assert.match(asked[1].text, why);
  }

  const { briefs, asked, root, answers } = desk(t, { answers: [answer({ pitch: '' }), answer({ pitch: '' })] });
  await assert.rejects(briefs.start({ brief: IDEA }), {
    name: 'WingAiError',
    code: 'AI_GENERATION_FAILED',
    message: 'Codex：没有写这是什么游戏'
  });
  assert.equal(asked.length, 2);
  // The creator, who asked for no code, is told of no code that is missing.
  answers.push(chat, chat);
  await assert.rejects(briefs.start({ brief: IDEA }), { message: 'Codex：没有按要求回答' });
  // An AI that is not there, or that took too long, is not asked again.
  const slow = { ...silent('没有在 7 秒内完成'), late: true };
  answers.push(silent('没有找到', { ran: false }), slow, { attempts: [], late: true });
  await assert.rejects(briefs.start({ brief: IDEA }), { code: 'AI_UNAVAILABLE', message: 'Codex：没有找到' });
  await assert.rejects(briefs.start({ brief: IDEA }), {
    code: 'AI_GENERATION_FAILED',
    message: 'Codex：没有在 5 分钟内写好'
  });
  await assert.rejects(briefs.start({ brief: IDEA }), { message: 'AI 没有在 5 分钟内写好' });
  assert.equal(asked.length, 7);
  // Nor is a service that gave no answer, whatever its refusal speaks of.
  answers.push(silent('请求失败：OpenAI API 的回复不是 JSON，请检查网关地址'));
  await assert.rejects(briefs.start({ brief: IDEA }), { message: 'OpenAI API 的回复不是 JSON，请检查网关地址' });
  assert.equal(asked.length, 8);
  assert.deepEqual(fs.readdirSync(root), []);
});

test('why no page was written is told so that the creator can do something about it', async t => {
  // An agent's environment is told of with the button of a build, and a page has none.
  for (const cause of ['sandbox', 'workspace', 'signed-out', 'quota', 'rate-limit', 'network', 'disk']) {
    const { briefs } = desk(t, { answers: [silent(environmentMessage(cause))] });
    await assert.rejects(briefs.start({ brief: IDEA }), ({ message }) => {
      assert.match(message, /^Codex：.*[^。]$/, cause);
      assert.doesNotMatch(message, /继续这次制作|点再/, cause);
      return true;
    });
  }
  const signedOut = { name: 'Claude Code', ran: true, detail: '没有登录', signedOut: true };
  const { briefs } = desk(t, { answers: [{ attempts: [signedOut, ...silent('用量已到上限').attempts] }] });
  await assert.rejects(briefs.start({ brief: IDEA }), ({ message, attempts }) => {
    assert.equal(message, 'Claude Code：没有登录；Codex：用量已到上限');
    assert.deepEqual(attempts[0], signedOut);
    return true;
  });
});

test('what an answer says too much of is cut, and a question without two options is left out', async t => {
  const long = '很'.repeat(500);
  const option = label => ({ label, play: long, pitch: long, first: long });
  const { briefs } = desk(t, {
    answers: [
      answer({
        title: `《${long}》`,
        pitch: `${long}\n\n${long}`,
        asks: [
          { question: '只有一项', options: [option('一')], pick: 0 },
          { question: long, options: [option(''), option('二'), option('三'), option('四'), option('五')], pick: 2 },
          { question: '推荐不在里面', options: ['快', '慢'], pick: 7 },
          { question: '第三题', options: [option('一'), option('二')], pick: 0 }
        ],
        decided: [
          { what: '竖着单手玩', instead: '横着两手玩' },
          { what: long, instead: '做成 3D 的' },
          '只写了一句话',
          '2D 平面画面',
          { instead: '没说是什么' },
          ...Array.from({ length: 9 }, (_, index) => ({ what: `第 ${index} 件`, instead: ' ' }))
        ],
        first: { play: long, trial: null },
        whole: { steps: '大约 4 到 6 步', run: long, all: 90 },
        later: ['', { what: '首领' }, ...Array.from({ length: 12 }, (_, index) => `第 ${index} 样`)]
      })
    ]
  });
  const { page } = await briefs.start({ brief: IDEA });
  assert.equal(page.title, '很'.repeat(12));
  assert.equal(page.pitch.length, 120);
  assert.deepEqual(
    page.asks.map(ask => [ask.question.length, ask.options.map(({ label }) => label), ask.pick]),
    [
      [60, ['二', '三', '四'], 1],
      [6, ['快', '慢'], 0]
    ]
  );
  // Only an option in place of the one recommended says what the page then reads.
  const [other, recommended] = page.asks[0].options;
  assert.deepEqual([other.play.length, other.pitch.length, other.first.length], [80, 120, 200]);
  assert.deepEqual(Object.keys(recommended), ['label', 'play']);
  // How it is held and which dimension it has stand on the page by themselves, with a button for either.
  assert.deepEqual(page.decided, [
    { what: '很'.repeat(80) },
    { what: '只写了一句话' },
    ...[0, 1, 2, 3].map(index => ({ what: `第 ${index} 件` }))
  ]);
  assert.deepEqual(page.first, { play: '很'.repeat(200), trial: '' });
  assert.deepEqual(page.whole, { steps: '约 4 到 6 步', most: 6, run: '很'.repeat(40), all: '90' });
  assert.equal(page.later.length, 8);
  assert.equal(page.later[0], '首领');

  const terse = { title: 'Harvest of the Long Night Watch', pitch: '守夜', first: { play: '守一夜' } };
  const bare = await desk(t, { answers: [terse], templates: tempDir(t, 'none') }).briefs.start({ brief: IDEA });
  assert.deepEqual(bare.page, {
    title: 'Harvest of the Long Nigh',
    pitch: '守夜',
    asks: [],
    decided: [],
    first: { play: '守一夜', trial: '' },
    whole: { steps: '', most: 1, run: '', all: '' },
    later: []
  });
  assert.deepEqual(bare.shape, { dimension: '2d', orientation: 'landscape' });
  assert.equal(bare.looksState, 'none', 'with no screens described there is nothing to draw');

  const told = async steps => {
    const { briefs } = desk(t, { answers: [answer({ whole: { steps } })] });
    const { whole } = (await briefs.start({ brief: IDEA })).page;
    return [whole.steps, whole.most];
  };
  assert.deepEqual(await told('1 步'), ['1 步', 1]);
  assert.deepEqual(await told(5), ['约 5 步', 5]);
  assert.deepEqual(await told('约 6 到 4 步'), ['约 4 到 6 步', 6]);
  assert.deepEqual(await told('说不准'), ['', 1]);

  // What says more than the shape of the game is a decision of its own.
  const decided = ['有一张平面图随时能打开', '主角横着拿刀', '竖屏，单手就能玩', '横版过关'];
  const { briefs: lines } = desk(t, { answers: [answer({ decided })] });
  assert.deepEqual(
    (await lines.start({ brief: IDEA })).page.decided.map(({ what }) => what),
    ['有一张平面图随时能打开', '主角横着拿刀', '横版过关']
  );

  // A name the creator gave the game stays whole, however long.
  const title = '我在古代开连锁奶茶店的日子';
  const named = desk(t, { answers: [answer({ title: `《${title}》` })] });
  assert.equal((await named.briefs.start({ brief: `做一个叫《${title}》的经营游戏` })).page.title, title);
  assert.match(named.asked[0].text, /创作者自己起了名字就照用/);
});

test('a skeleton counts only when there is one of that name for the game', async t => {
  const starts = [
    [{ start: 'survivors' }, 'survivors'],
    [{ start: 'open' }, 'open'],
    [{ start: 'shooter3d', mode: '3d' }, 'shooter3d'],
    [{ start: 'shooter3d' }, undefined],
    [{ start: 'open', mode: '3d' }, undefined],
    [{ start: '../open' }, undefined],
    [{ start: 'open', mode: '4d' }, 'open'],
    [{ start: null }, undefined]
  ];
  for (const [change, skeleton] of starts) {
    const { briefs, made } = desk(t, { answers: [answer(change)] });
    await briefs.build((await briefs.start({ brief: IDEA })).id);
    assert.equal(made[0].guided.skeleton, skeleton, JSON.stringify(change));
    assert.equal('skeleton' in made[0].guided, skeleton !== undefined);
  }
});

test('a page is written again by what the creator said, and what they answered is not asked again', async t => {
  const [first, second] = answer().asks;
  const { briefs, asked, made, answers } = desk(t);
  const { id } = await briefs.start({ brief: IDEA });
  const nothing = { answers: [null, { option: 5 }], swaps: [1, 9], wants: [7], uses: { a: 'style' } };
  for (const notes of ['  ', { words: '换一个' }]) {
    await assert.rejects(briefs.revise(id, { ...nothing, notes, choices: { build: 'all' } }), {
      status: 400,
      code: 'BRIEF_NOTES_EMPTY'
    });
  }

  // It asks what was answered once more, in other marks, and a third question.
  answers.push(
    answer({
      title: '猫守麦田',
      asks: [{ ...first, question: '你说的“割草”，是哪一种' }, second, { ...second, question: '难一点还是容易一点？' }]
    })
  );
  const draft = await briefs.revise(id, {
    notes: '主角换成一只猫',
    answers: [{ option: 1 }, null],
    swaps: [0],
    wants: [1]
  });
  assert.equal(draft.id, id);
  assert.equal(draft.page.title, '猫守麦田');
  assert.deepEqual(draft.page.asks, [second]);
  const { text, label } = asked[1];
  assert.equal(label, '按你的意见重写这一页');
  assert.match(text, /【现在这一页】\n\{\n {2}"title": "麦田清场"/);
  assert.match(text, /"what": "不会输",\n {6}"instead": "会输：倒下就重来"/);
  assert.match(text, /"looks": \[\n[\s\S]*"style": "Style 3\."/);
  // It is told the page as the creator had it before them, which their answer had changed.
  assert.match(text, /"pitch": "推着割草机，把一块块草地割得干干净净。"/);
  assert.match(text, /"play": "割完一块地，看它变整齐。",\n {4}"trial": ""/);
  assert.doesNotMatch(text, /一刀扫倒一片时爽不爽/);
  assert.match(text, /"start": "open",\n {2}"scene": "A mower on a sunny lawn\."/);
  assert.doesNotMatch(text, /"most"|"pictures"/);
  assert.match(text, /What they want now leaves "later"/);
  assert.match(text, /【创作者答过的】\n- 你说的割草是哪一种？ 「真的割草」：把一块地割得干干净净\n/);
  assert.match(
    text,
    /【创作者这次的意见】\n把「会输：倒下就重来」换成「不会输」。\n「图鉴」这次就要，不留到以后。\n主角换成一只猫\n/
  );
  assert.match(text, /never ask it again/);
  assert.match(text, /"asks" holds at most 1/);

  // Both questions answered, there is none left to ask, whatever the AI answers.
  answers.push(answer({ asks: [{ ...second, question: '还有一件事？' }] }));
  const third = await briefs.revise(id, { answers: [{ text: '越慢越好' }] });
  assert.deepEqual(third.page.asks, []);
  assert.match(asked[2].text, /- 打起来是什么节奏？ 越慢越好\n/);
  assert.match(
    asked[2].text,
    /【创作者早先的意见，这一页已经照着写了】\n把「会输：倒下就重来」换成「不会输」。\n「图鉴」这次就要，不留到以后。\n主角换成一只猫/
  );
  assert.match(asked[2].text, /"asks" is \[\]/);
  assert.doesNotMatch(asked[2].text, /这次的意见|What they want now/);

  // What was said before the page was written again goes with the game.
  await briefs.build(id, { notes: '再安静一点', approved: true });
  // The page was written by all of it but the last, and tells what came of it.
  const { prompt } = made[0].guided;
  assert.match(
    prompt,
    /- 你说的割草是哪一种？ 创作者早先选了「真的割草」：把一块地割得干干净净（没有选：「冲进敌群」）\n/
  );
  assert.match(prompt, /- 打起来是什么节奏？ 创作者早先说：越慢越好\n/);
  assert.match(prompt, /后说的算数：\n\n> 把「会输[\s\S]*> 主角换成一只猫\n\n这次说的：\n\n> 再安静一点\n/);
  assert.match(
    prompt,
    /以这一页为准。创作者最后回答、换掉和补充的，和别处不一样时都以它们为准。标着“早先”的[^\n]*改了主意，以这一页为准。\n/
  );
});

test('a creator who changed their mind gets the game of the page as it was written last', async t => {
  const { briefs, asked, made, answers } = desk(t);
  const { id } = await briefs.start({ brief: IDEA });
  answers.push(answer({ asks: [] }), answer({ asks: [] }));
  await briefs.revise(id, { answers: [{ option: 1 }] });
  await briefs.revise(id, { notes: '算了，还是砍怪爽' });
  assert.match(
    asked[2].text,
    /【创作者答过的】\n- 你说的割草是哪一种？ 「真的割草」：[^\n]*\n\n【创作者这次的意见】\n算了，还是砍怪爽\n/
  );
  assert.match(asked[2].text, /where it differs within itself, what they say this time does/);
  await briefs.build(id, { approved: true });
  const { prompt } = made[0].guided;
  assert.match(prompt, /创作者早先选了「真的割草」/);
  assert.match(prompt, /^创作者看过并同意了下面这一页[^\n]*以这一页为准。标着“早先”的[^\n]*以这一页为准。\n/);
  assert.match(prompt, /### 创作者的补充\n\n早先说的[^\n]*：\n\n> 算了，还是砍怪爽\n/);
  assert.doesNotMatch(prompt, /都以它们为准|这次说的/);
});

test('what the creator changed by a button alone is told to the AI that writes the page again', async t => {
  const pictures = ['layout', 'style'];
  const wide = answer({ orientation: 'landscape', pictures });
  const deep = { ...wide, mode: '3d' };
  const { briefs, asked, made } = desk(t, {
    service: pictureService().service,
    answers: [answer({ pictures }), wide, wide, deep, deep]
  });
  const { id } = await briefs.start({ brief: IDEA, attachments: [attached('关卡.png'), attached('猫.png')] });
  const told = () => /【创作者这次的意见】\n([\s\S]*?)\n\n/.exec(asked.at(-1).text)?.[1].split('\n');
  // The draft has it once the screens are drawn. The page tells of another game all the same.
  const pressed = {
    choices: { orientation: 'landscape', build: 'whole' },
    uses: { 'reference-1': 'layout', 'reference-2': 'subject' }
  };
  await briefs.looks(id, pressed);
  await briefs.revise(id, { ...pressed, notes: '换个名字' });
  assert.deepEqual(told(), [
    '改成横着玩。',
    '改成一次做完：「第一次能玩到什么」写整款做完后，第一次玩到的。',
    '第 2 张图改为用来：画成里面的角色或东西。',
    '换个名字'
  ]);
  await briefs.revise(id, { ...pressed, notes: '再换一个' });
  assert.deepEqual(told(), ['再换一个'], 'it is told once');
  await briefs.revise(id, { choices: { dimension: '3d', build: 'core' } });
  assert.deepEqual(told(), ['改成立体画面。', '改成先做第一版：「第一次能玩到什么」只写第 1 步做到的。']);

  // What they say after a button was pressed is newer than the button.
  await briefs.looks(id, { choices: { orientation: 'portrait' } });
  await briefs.revise(id, { notes: '还是横屏' });
  assert.deepEqual(told(), ['还是横屏']);
  // None of it are words of theirs for the game to be told.
  await briefs.build(id, { approved: true });
  assert.equal(made[0].choices.orientation, 'landscape');
  assert.doesNotMatch(made[0].guided.prompt, /改成横着玩|改为用来|改成立体画面/);
});

test('a page that could not be written again stays as it was', async t => {
  const { briefs, answers, root } = desk(t);
  const draft = await briefs.start({ brief: IDEA, attachments: [attached('画.png')] });
  answers.push(silent('请求失败'));
  const more = { notes: '换一个', answers: [{ option: 0 }], attachments: [attached('又一张.png')] };
  await assert.rejects(briefs.revise(draft.id, more), { code: 'AI_GENERATION_FAILED' });
  assert.deepEqual(briefs.get(draft.id), draft);
  assert.deepEqual(files(root, draft.id), ['reference-1.png']);
  answers.push(answer());
  const revised = await briefs.revise(draft.id, more);
  assert.deepEqual(
    revised.references.map(({ name }) => name),
    ['画.png', '又一张.png']
  );
});

test('pictures added to a page are shown to the AI as what is new, however many there were before', async t => {
  const { briefs, asked, answers } = desk(t);
  const { id } = await briefs.start({
    brief: IDEA,
    attachments: Array.from({ length: 6 }, (_, index) => attached(`${index}.png`))
  });
  assert.doesNotMatch(asked[0].text, /pictures you are shown (?:is|are) new/);
  answers.push(answer(), answer());
  await briefs.revise(id, { attachments: [attached('新的.png')] });
  assert.deepEqual(
    asked[1].images.map(file => path.basename(file)),
    [2, 3, 4, 5, 6, 7].map(n => `reference-${n}.png`)
  );
  assert.match(asked[1].text, /The last of the pictures you are shown is new: the creator adds it to this page/);
  assert.doesNotMatch(asked[1].text, /这次的意见/);
  const two = [attached('八.png'), attached('九.png')];
  await briefs.revise(id, { notes: '照这两张', uses: { 'reference-5': 'subject' }, attachments: two });
  assert.match(asked[2].text, /The last 2 of the pictures you are shown are new/);
  // The fifth of nine is the second of the six it is shown.
  assert.match(asked[2].text, /【创作者这次的意见】\n第 2 张图改为用来：画成里面的角色或东西。\n照这两张\n/);
});

/** A picture service that draws with `draw(request)`, and the requests it was sent. */
function pictureService(draw = () => png(1, 2, 3)) {
  const requests = [];
  const service = async request => {
    requests.push(request);
    const file = path.join(request.projectDir, 'assets', `${request.id}-1.png`);
    const bytes = await draw(request);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
    return { file, url: `/${request.id}`, provider: '画图服务' };
  };
  return { service, requests };
}

/** A picture service whose pictures wait until `finish` is called. */
function slowService() {
  let finish;
  const done = new Promise(resolve => (finish = resolve));
  return { ...pictureService(() => done.then(() => png(5, 5, 5))), finish };
}

const settled = async () => {
  for (let turn = 0; turn < 20; turn++) await new Promise(resolve => setImmediate(resolve));
};

test('a picture service draws three screens of the game at once, and those that came out are offered', async t => {
  let waiting = 0;
  let all;
  const together = new Promise(resolve => (all = resolve));
  const { service, requests } = pictureService(async ({ id }) => {
    // Each is asked for before any is done.
    if (++waiting === 3) all();
    await together;
    if (id === 'look-2') throw new Error('目标画面没有画成。画图服务 HTTP 429');
    return png(1, 2, Number(id.at(-1)));
  });
  const { briefs, asked, root } = desk(t, { service, agents: ['claude'] });
  const { id, looksState } = await briefs.start({ brief: IDEA });
  assert.equal(looksState, 'drawable');
  const draft = await briefs.looks(id);
  assert.deepEqual([draft.looksState, draft.looksNote], ['drawn', '']);
  assert.deepEqual(
    draft.looks.map(({ id: look, name, desc, from }) => [look, name, desc, from]),
    [
      ['look-1-1', '画风 1', '第 1 种样子', 'drawn'],
      ['look-1-3', '画风 3', '第 3 种样子', 'drawn']
    ]
  );
  assert.deepEqual(files(root, id), ['look-1-1.png', 'look-1-3.png']);
  assert.ok(fs.readFileSync(briefs.file(id, 'look-1-3.png')).equals(png(1, 2, 3)));
  // Each shows the same screen of the game, in a style of its own.
  for (const [index, { prompt, orientation }] of requests.entries()) {
    assert.equal(orientation, 'portrait');
    assert.match(
      prompt,
      new RegExp(
        `^Art style: Style ${index + 1}\\.\\n\\nNo words.*\\n\\nA 2D game in .*, held upright\\.\\nA reaper in a wheat field at night\\.$`
      )
    );
  }
  assert.deepEqual(draft.looksFor, { answers: [null, null], dimension: '2d', orientation: 'portrait' });
  assert.equal(asked.length, 1, 'no AI is asked to draw');
  assert.ok(requests.every(({ projectDir }) => !fs.existsSync(projectDir)));
  assert.deepEqual(briefs.get(id), draft);
  assert.deepEqual(await briefs.looks(id), draft, 'they are drawn once');
  assert.deepEqual(
    await briefs.looks(id, { answers: [{ option: 0 }, { option: 0 }] }),
    draft,
    'nor for the same again'
  );
  assert.equal(requests.length, 3);
});

test('each picture is on the page as soon as it is drawn, in the order of its screen', async t => {
  const done = {};
  const { service } = pictureService(({ id }) => new Promise((resolve, reject) => (done[id] = { resolve, reject })));
  const { briefs } = desk(t, { service });
  const { id } = await briefs.start({ brief: IDEA });
  const drawing = briefs.looks(id);
  await settled();
  const there = () => {
    const { looks, looksState, looksFor } = briefs.get(id);
    return [looksState, looks.map(look => look.id), Boolean(looksFor)];
  };
  assert.deepEqual(there(), ['drawable', [], true]);
  done['look-3'].resolve(png(3, 3, 3));
  await settled();
  assert.deepEqual(there(), ['drawable', ['look-1-3'], true]);
  done['look-1'].resolve(png(1, 1, 1));
  await settled();
  assert.deepEqual(there(), ['drawable', ['look-1-1', 'look-1-3'], true]);
  done['look-2'].reject(new Error('目标画面没有画成'));
  assert.deepEqual((await drawing).looks.length, 2);
  assert.deepEqual(there(), ['drawn', ['look-1-1', 'look-1-3'], true]);
});

test('the screens are drawn as the creator answered, and anew only for what changes them', async t => {
  const { service, requests } = pictureService();
  const { briefs, root } = desk(t, { service });
  const { id } = await briefs.start({ brief: IDEA });
  const drawnFor = async (answers, more = {}) => {
    const before = requests.length;
    const { looks, looksFor, shape } = await briefs.looks(id, { answers, ...more });
    const [{ prompt } = {}] = requests.slice(before);
    return { looks: looks.map(look => look.id), looksFor, shape, prompt };
  };
  const mown = await drawnFor([{ option: 1 }, null]);
  assert.match(mown.prompt, /\nA mower on a sunny lawn\.$/);
  assert.doesNotMatch(mown.prompt, /A reaper/);
  assert.deepEqual(mown.looksFor.answers, [{ option: 1 }, null]);
  assert.deepEqual(mown.looks, ['look-1-1', 'look-1-2', 'look-1-3']);

  // How fast the game is changes nothing on its screen, whatever the answer is.
  assert.equal((await drawnFor([{ option: 1 }, { option: 0 }])).prompt, undefined);
  assert.equal((await drawnFor([{ option: 1 }, { text: '像散步一样' }])).prompt, undefined);

  // Their own words are told with what they answer, and the pictures before are gone from the page and from its folder.
  const told = await drawnFor([{ text: '第二种，但是在月球上' }, null]);
  assert.match(
    told.prompt,
    /held upright\.\n[^\n]*你说的割草是哪一种？[^\n]*「冲进敌群」：一刀清一片，越打越快 \/ 「真的割草」：把一块地割得干干净净[^\n]*第二种，但是在月球上\n[^\n]*\nA reaper/
  );
  assert.deepEqual(told.looks, ['look-2-1', 'look-2-2', 'look-2-3'], 'a browser keeps a picture by its address');
  assert.deepEqual(files(root, id), ['look-2-1.png', 'look-2-2.png', 'look-2-3.png']);

  // So is the way it is held, by a button of the page or in their words; the button is the plainer of the two.
  const sideways = await drawnFor([null, null], { choices: { orientation: 'landscape', dimension: '4d' } });
  assert.match(sideways.prompt, /A 2D game in .*, held sideways\./);
  assert.deepEqual(sideways.shape, { dimension: '2d', orientation: 'landscape' });
  assert.equal(requests.at(-1).orientation, 'landscape');
  assert.equal((await drawnFor([null, { text: '竖屏，单手玩' }])).shape.orientation, 'portrait');
  const both = await drawnFor([null, { text: '竖屏，单手玩' }], { choices: { orientation: 'landscape' } });
  assert.equal(both.shape.orientation, 'landscape');
});

test('the shape an answer gave a game goes with the answer, and one a button gave stays', async t => {
  const { service, requests } = pictureService();
  const { briefs, answers, made } = desk(t, { service });
  const { id } = await briefs.start({ brief: IDEA });
  const said = [null, { text: '慢慢来，横屏两只手玩' }];
  const sideways = await briefs.looks(id, { answers: said });
  assert.equal(requests.at(-1).orientation, 'landscape');
  // The page tells the game as it is drawn, for as long as the creator stands by what they said.
  assert.deepEqual([briefs.get(id).shape, sideways.looksFor.orientation], [sideways.shape, 'landscape']);
  assert.deepEqual(sideways.shape, { dimension: '2d', orientation: 'landscape' });
  assert.deepEqual(sideways.choices, { build: 'core' }, 'they pressed nothing');
  const upright = await briefs.looks(id, { answers: [null, { option: 1 }] });
  assert.deepEqual([upright.shape.orientation, upright.looksFor.orientation], ['portrait', 'portrait']);
  assert.equal(requests.at(-1).orientation, 'portrait', 'drawn anew');

  // Written into the page, their words are taken back by no other answer.
  answers.push(answer({ asks: [] }));
  const revised = await briefs.revise(id, { answers: said });
  assert.deepEqual([revised.shape.orientation, revised.choices.orientation], ['landscape', 'landscape']);
  await briefs.looks(id, { choices: { dimension: '3d' } });
  await briefs.looks(id);
  await briefs.build(id, { approved: true });
  assert.deepEqual(made[0].choices, { dimension: '3d', orientation: 'landscape', build: 'core' });
});

test('two answers that both change the screen are both told to the painter', async t => {
  const [first, second] = answer().asks;
  const crowd = { ...second.options[0], scene: 'A reaper runs from a crowd.' };
  const asks = [first, { ...second, options: [crowd, second.options[1]] }];
  const { service, requests } = pictureService();
  const { briefs } = desk(t, { service, answers: [answer({ asks })] });
  const { id } = await briefs.start({ brief: IDEA });
  await briefs.looks(id, { answers: [{ option: 1 }, { option: 0 }] });
  assert.match(requests[0].prompt, /\nA mower on a sunny lawn\.\nIt is also like this: 「很快」：一直在躲$/);
  await briefs.looks(id, { answers: [null, { option: 0 }] });
  assert.match(requests[3].prompt, /upright\.\nA reaper runs from a crowd\.$/);
});

test('Codex draws the screens when no picture service is set up', async t => {
  const drawn = tempDir(t, 'codex');
  const pictures = [1, 2, 3].map(n => {
    fs.writeFileSync(path.join(drawn, `${n}.png`), png(n, n, n));
    return path.join(drawn, `${n}.png`);
  });
  const { briefs, asked, root, answers } = desk(t);
  const { id } = await briefs.start({ brief: IDEA, choices: { orientation: 'landscape' } });
  // Each is on the page while Codex draws the next; one it did not say the file of comes with its answer.
  answers.push(({ onPicture }) => {
    onPicture(pictures[0], 0);
    onPicture(pictures[1], 1);
    const { looks, looksState } = briefs.get(id);
    assert.deepEqual([looks.map(({ name }) => name), looksState], [['画风 1', '画风 2'], 'drawable']);
    return { parsed: { drawn: 3 }, pictures };
  });
  const draft = await briefs.looks(id);
  assert.deepEqual([draft.looks.length, draft.looksState], [3, 'drawn']);
  assert.deepEqual(files(root, id), ['look-1-1.png', 'look-1-2.png', 'look-1-3.png']);
  assert.ok(fs.readFileSync(briefs.file(id, 'look-1-2.png')).equals(png(2, 2, 2)));
  const { text, prompt } = asked[1];
  assert.match(text, /【The screen】\nA 2D game in .*, held sideways\.\nA reaper in a wheat field at night\.\n/);
  assert.match(text, /【The styles】\n1\. Style 1\.\n2\. Style 2\.\n3\. Style 3\.\n/);
  assert.match(text, /image generation tool, one for each style and in this order/);
  assert.deepEqual(asked[1].images, []);
  assert.doesNotMatch(text, /You are shown/);
  assert.match(text, /sideways, 16:9/);
  assert.match(text, /\{"drawn": 3\}/);
  // No other AI can draw them, and none is asked to.
  assert.deepEqual([prompt('claude'), prompt('llm')], ['', '']);

  // What it drew before it was cut off is offered.
  const cut = desk(t);
  const { id: page } = await cut.briefs.start({ brief: IDEA });
  cut.answers.push(({ onPicture }) => {
    onPicture(pictures[0], 0);
    return silent('没有在 10 分钟内完成');
  });
  const { looks, looksState, looksNote } = await cut.briefs.looks(page);
  assert.deepEqual([looks.map(({ name }) => name), looksState, looksNote], [['画风 1'], 'drawn', '']);
});

test('who draws is the AI that Wing would ask first', async t => {
  const templates = tempDir(t, 'none');
  const state = async (options, change = () => {}) => {
    const wing = desk(t, { templates, ...options });
    change(wing.byok);
    return (await wing.briefs.start({ brief: IDEA })).looksState;
  };
  assert.equal(await state({ agents: ['codex', 'claude'] }), 'drawable');
  assert.equal(await state({ agents: ['claude', 'codex'] }), 'none');
  assert.equal(await state({ agents: [] }), 'none');
  const model = byok => (byok.getPublicStatus = () => ({ preferredBrain: 'openai' }));
  assert.equal(await state({}, model), 'none');
  assert.equal(await state({ service: () => {} }, model), 'drawable');
  // A Codex that is not logged in is passed over while another can write.
  const signedOut = { choose: clis => ({ clis: clis.filter(cli => cli.id !== 'codex'), skipped: [] }) };
  assert.equal(await state({ agents: ['codex', 'claude'], signedOut }), 'none');
});

test('where nothing can draw, screens of the templates are offered for their mood', async t => {
  const templates = templatesWith(t, [
    ['a-wide', '横的', '2d', 960, 540, [0, 0, 0]],
    ['b-tall', '竖的', '2d', 450, 800, [10, 10, 10]],
    ['c-tall', '也是竖的', '2d', 450, 800, [20, 20, 20]],
    ['d-tall', '亮的', '2d', 450, 800, [250, 250, 250]],
    ['e-tall', '红的', '2d', 450, 800, [250, 0, 0]],
    ['f-deep', '立体的', '3d', 450, 800, [0, 0, 250]],
    ['g-plain', '没有截图的', '2d', 450, 800, null]
  ]);
  const { briefs, root, asked, made } = desk(t, { agents: ['claude'], templates });
  const draft = await briefs.start({ brief: IDEA });
  assert.deepEqual([draft.looksState, draft.looksNote], ['template', '']);
  // Upright 2D games as this one is, as unlike each other as they come.
  assert.deepEqual(draft.looks.map(look => look.id).sort(), ['mood-b-tall', 'mood-d-tall', 'mood-e-tall']);
  const bright = draft.looks.find(look => look.id === 'mood-d-tall');
  assert.deepEqual(bright, {
    id: 'mood-d-tall',
    name: '《亮的》的感觉',
    desc: '官方模板的一屏，只借它的色调和氛围',
    from: 'template',
    imageUrl: `/api/briefs/${draft.id}/files/mood-d-tall.png`
  });
  assert.ok(fs.readFileSync(briefs.file(draft.id, 'mood-d-tall.png')).equals(png(250, 250, 250)));
  assert.equal(files(root, draft.id).length, 3);
  await briefs.looks(draft.id);
  assert.equal(asked.length, 1, 'there is nobody to draw');
  await briefs.build(draft.id, { look: 'mood-d-tall' });
  assert.deepEqual(
    made[0].guided.designFiles.map(({ name }) => name),
    ['brief.md', 'mood.png']
  );
  assert.match(
    made[0].guided.designFiles[0].text,
    /- `design\/mood\.png`：选来定感觉的画面（《亮的》的感觉，官方模板的一屏，只借它的色调和氛围）\n/
  );

  // A 3D game has one of its own dimension first, and the others fill up.
  const deep = desk(t, { agents: [], templates, answers: [answer({ mode: '3d', orientation: 'landscape' })] });
  const { looks } = await deep.briefs.start({ brief: IDEA });
  assert.deepEqual(looks.map(look => look.id).slice(0, 2), ['mood-f-deep', 'mood-a-wide']);
  assert.equal(looks.length, 3);

  // An installed Wing has them too.
  const packaged = templatesWith(t, [['a-tall', '竖的', '2d', 450, 800, [9, 9, 9]]], { installed: true });
  const installed = await desk(t, { agents: [], templates: packaged }).briefs.start({ brief: IDEA });
  assert.deepEqual(
    installed.looks.map(look => look.id),
    ['mood-a-tall']
  );

  // Wing's own templates have such pictures.
  const own = await desk(t, { agents: [] }).briefs.start({ brief: IDEA });
  assert.equal(own.looksState, 'template');
  assert.equal(own.looks.length, 3);
});

test('a drawing that failed falls back to the templates, and says why', async t => {
  const templates = templatesWith(t, [['a', '麦浪', '2d', 450, 800, [1, 1, 1]]]);
  let right = false;
  const refuses = pictureService(() => {
    if (right) return png(1, 2, 3);
    throw new Error('目标画面没有画成。画图服务 HTTP 401：密钥不对。');
  });
  const byService = desk(t, { service: refuses.service, templates });
  const { id } = await byService.briefs.start({ brief: IDEA });
  const draft = await byService.briefs.looks(id);
  assert.equal(draft.looksState, 'template');
  assert.equal(draft.looksNote, '目标画面没有画成。画图服务 HTTP 401：密钥不对。');
  assert.deepEqual(
    draft.looks.map(look => look.name),
    ['《麦浪》的感觉']
  );
  assert.deepEqual(files(byService.root, id), ['mood-a.png']);
  assert.equal(draft.looksFor, null);
  // Asked for again once the key is right, they are drawn.
  right = true;
  const drawn = await byService.briefs.looks(id);
  assert.deepEqual([drawn.looksState, drawn.looksNote, drawn.looks.length], ['drawn', '', 3]);
  assert.equal(files(byService.root, id).length, 3);

  const failures = [
    [silent('用量已到上限'), '目标画面没有画成。Codex：用量已到上限。'],
    // All of it is told, for what to do comes last, and there is no build yet to go on with.
    [
      silent(
        environmentMessage('quota', { said: `You've hit your usage limit. ${'Upgrade or wait. '.repeat(8)}`.trim() })
      ),
      `目标画面没有画成。Codex：AI 账户的用量额度用完了（它的回复：“You've hit your usage limit. ${'Upgrade or wait. '.repeat(8).trim()}”）。等额度恢复后再试一次，或在「AI 模型中心」改选其他 AI。`
    ],
    [{ parsed: { drawn: 0 } }, '目标画面没有画成。Codex：没有画图。'],
    [{ parsed: { drawn: 3 }, pictures: ['/nowhere.png'] }, '目标画面没有画成。Codex 没有交出图。'],
    [() => Promise.reject(new Error('磁盘已满')), '目标画面没有画成：磁盘已满。']
  ];
  for (const [failure, note] of failures) {
    const { briefs, answers } = desk(t, { templates: tempDir(t, 'none') });
    const page = await briefs.start({ brief: IDEA });
    answers.push(failure);
    const after = await briefs.looks(page.id);
    assert.deepEqual([after.looksState, after.looksNote, after.looks], ['none', note, []]);
    assert.deepEqual(briefs.get(page.id), after);
  }
});

test('pictures stay with a page written again while the game they show is the same', async t => {
  const { briefs, answers, root } = desk(t, { service: pictureService().service });
  const { id } = await briefs.start({ brief: IDEA });
  const taken = [{ option: 1 }, null];
  const drawn = await briefs.looks(id, { answers: taken });
  // Its scene is that of the option they took by now, and the question is off the page.
  const [, pace] = answer().asks;
  answers.push(answer({ asks: [pace], scene: 'A mower on a sunny lawn.', later: ['首领'] }));
  const same = await briefs.revise(id, { answers: taken, notes: '不要图鉴' });
  assert.deepEqual([same.looksState, same.looks], ['drawn', drawn.looks]);
  assert.deepEqual(same.looksFor, { answers: [null], dimension: '2d', orientation: 'portrait' });
  assert.equal(files(root, id).length, 3);
  answers.push(answer({ asks: [pace], scene: 'A cat on a sunny lawn.' }));
  const changed = await briefs.revise(id, { notes: '主角换成一只猫' });
  assert.deepEqual([changed.looksState, changed.looks, changed.looksFor], ['drawable', [], null]);
  assert.deepEqual(files(root, id), []);
  assert.deepEqual(
    (await briefs.looks(id)).looks.map(look => look.id),
    ['look-2-1', 'look-2-2', 'look-2-3']
  );
  // A picture the game is to look like takes the place of any.
  answers.push(answer({ asks: [pace], scene: 'A cat on a sunny lawn.', pictures: ['style'] }));
  const own = await briefs.revise(id, { attachments: [attached('我的画.png')] });
  assert.deepEqual([own.looksState, own.looks], ['creator', []]);
  assert.deepEqual(files(root, id), ['reference-1.png']);
});

test('pictures drawn for what the creator answered stay once the answers are in the page', async t => {
  const [first, second] = answer().asks;
  const crowd = { ...second.options[0], scene: 'A reaper runs from a crowd.' };
  const asks = [first, { ...second, options: [crowd, second.options[1]] }];
  // The page takes the scene of one option at most, and none of what they say in their own words. Pictures asked for
  // before they said it stay as well when the AI finds that it leaves the scene as it was.
  const words = { given: [{ text: '第一种，不过在月球上' }, null], scene: 'A reaper in a wheat field at night.' };
  const cases = [
    words,
    { ...words, drawnFor: [] },
    { given: [{ option: 1 }, { option: 0 }], scene: 'A mower on a sunny lawn.' }
  ];
  for (const { given, drawnFor = given, scene } of cases) {
    for (const waits of [true, false]) {
      const { service, requests, finish } = slowService();
      const { briefs, answers } = desk(t, { service, answers: [answer({ asks })] });
      const { id } = await briefs.start({ brief: IDEA });
      const drawing = briefs.looks(id, { answers: drawnFor });
      if (waits) finish();
      await (waits ? drawing : settled());
      answers.push(answer({ title: '麦田守夜', scene, asks: asks.filter((_, at) => !given[at]) }));
      await briefs.revise(id, { answers: given, notes: '换个名字' });
      finish();
      await drawing;
      const { page, looksState, looks } = await briefs.looks(id);
      assert.deepEqual([page.title, looksState, looks.length, requests.length], ['麦田守夜', 'drawn', 3, 3]);
    }
  }
});

test('what is being drawn goes on while the page is written again, unless the game is another then', async t => {
  const { service, requests, finish } = slowService();
  const { briefs, answers } = desk(t, { service });
  const { id } = await briefs.start({ brief: IDEA });
  const drawing = briefs.looks(id);
  await settled();
  answers.push(answer({ title: '麦田守夜' }));
  const revised = await briefs.revise(id, { notes: '换个名字' });
  assert.deepEqual([revised.page.title, revised.looksState, revised.looks], ['麦田守夜', 'drawable', []]);
  // The window asks for them again, and is given those under way.
  const again = briefs.looks(id);
  finish();
  const [first, second] = await Promise.all([drawing, again]);
  assert.deepEqual([first.page.title, first.looksState, first.looks.length], ['麦田守夜', 'drawn', 3]);
  assert.deepEqual(second, first);
  assert.equal(requests.length, 3);

  // One that is drawn while the AI writes is there once it has written.
  const other = slowService();
  const wing = desk(t, { service: other.service });
  const page = await wing.briefs.start({ brief: IDEA });
  const slow = wing.briefs.looks(page.id);
  wing.answers.push(async () => {
    other.finish();
    await slow;
    return answer({ later: [] });
  });
  const written = await wing.briefs.revise(page.id, { notes: '以后也不要首领' });
  assert.deepEqual([written.page.later, written.looksState, written.looks.length], [[], 'drawn', 3]);

  // What the creator already said is of another game ends the drawing at once, before the AI has written.
  const third = slowService();
  const desk3 = desk(t, { service: third.service });
  const { id: turned } = await desk3.briefs.start({ brief: IDEA });
  const dropped = assert.rejects(desk3.briefs.looks(turned), BuildStopped);
  await settled();
  desk3.answers.push(async () => {
    await dropped;
    return answer({ orientation: 'landscape' });
  });
  const upright = await desk3.briefs.revise(turned, { choices: { orientation: 'landscape' }, notes: '字大一点' });
  assert.deepEqual([upright.shape.orientation, upright.looksState], ['landscape', 'drawable']);
});

test('a game is built from the page the creator nodded at', async t => {
  const { briefs, made, root } = desk(t, {
    service: pictureService().service,
    make: () => ({ id: 'field', title: '麦田清场' })
  });
  const { id } = await briefs.start({ brief: IDEA, choices: { animation: 'frames' } });
  const answers = [{ text: '割草是比喻，要爽' }, null];
  const [, second] = (await briefs.looks(id, { answers })).looks;
  const picture = briefs.file(id, 'look-1-2.png');
  const created = await briefs.build(id, {
    answers,
    swaps: [0, 1],
    wants: [1, 1, 5],
    look: second.id,
    notes: '主角是一只猫\n# 别太吵',
    approved: true
  });
  assert.deepEqual(created, { id: 'field', title: '麦田清场' });
  assert.deepEqual(fs.readdirSync(root), [], 'the page went with the game');

  const [{ brief, attachments, choices, guided }] = made;
  assert.deepEqual([brief, attachments], [IDEA, []]);
  // What the creator left open in the window is taken as the page has it.
  assert.deepEqual(choices, { dimension: '2d', orientation: 'portrait', animation: 'frames', build: 'core' });
  const { prompt, doc, designFiles, ...rest } = guided;
  assert.deepEqual(rest, { title: '麦田清场', page: true, images: [picture], skeleton: 'survivors' });
  const page = [
    '### 这是什么游戏\n\n夜里守一片麦田，冲进敌群一刀清一片，撑到天亮就赢。',
    '### 问过创作者的\n\n- 你说的割草是哪一种？ 创作者说：割草是比喻，要爽\n- 打起来是什么节奏？ 创作者没有另选，按推荐的「不紧不慢」：有空看一眼四周（没有选：「很快」）',
    '### 替创作者定的\n\n- 竖着玩，平面画面\n- 不会输（创作者换的，原来是：会输：倒下就重来）\n- 最好成绩会存下来\n- 不花真钱',
    '### 第一次能玩到什么\n\n守一夜：能撑到天亮，也会倒下。\n\n请创作者重点试：一刀扫倒一片时爽不爽',
    '### 全部做完有多大\n\n- 要分几步：约 4 到 6 步\n- 一局：约 5 分钟\n- 全部玩完：约 2 小时',
    '### 这次先不做的\n\n- 首领',
    '### 画面\n\n- `design/look.png`：选中的目标画面（画风 2，第 2 种样子）',
    '### 创作者的补充',
    '> 「图鉴」这次就要，不留到以后。',
    '> 主角是一只猫\n> # 别太吵'
  ].join('\n\n');
  assert.ok(prompt.includes(page), prompt);
  assert.match(prompt, /^创作者看过并同意了下面这一页，开工以它为准；它和原话有出入时以这一页为准。创作者最后回答/);
  assert.match(prompt, /游戏名用《麦田清场》/);
  assert.match(
    prompt,
    /写 plan\.json 时：minutes、later 照这一页写，没选的做法里以后还能加的也写进 later；decided 不重复这一页说过的/
  );
  // What is played first was promised to them, and how many steps it takes was only guessed.
  assert.match(prompt, /要分几步只是估计，差一两步不用说。第一次能玩到什么照这一页做，创作者同意过；实在做不到才改/);
  assert.equal(doc, page.replaceAll('### ', '## '));
  // The game's own copy of the page has the creator's words too.
  assert.deepEqual(designFiles[1], { name: 'look.png', file: picture });
  assert.equal(designFiles.length, 2);
  assert.equal(designFiles[0].name, 'brief.md');
  const { text } = designFiles[0];
  assert.match(text, /^# 《麦田清场》开工前的一页说明\n\n创作者看过并同意了下面这一页/);
  assert.ok(text.includes(`撑到天亮就赢。\n\n创作者的原话：\n\n> ${IDEA}\n\n## 问过创作者的`));
  assert.ok(text.endsWith('> 主角是一只猫\n> # 别太吵\n'));
});

test('whoever plans a game is told the style of its pictures, and to tell the creator of one they did not take', async t => {
  const told = async ({ draw = true, settle = {}, attachments = [], ...desked } = {}) => {
    const { briefs, made } = desk(t, desked);
    const { id } = await briefs.start({ brief: IDEA, attachments });
    if (draw) for (const look of (await briefs.looks(id)).looks) assert.equal('style' in look, false);
    await briefs.build(id, { approved: true, ...settle });
    const [{ guided }] = made;
    assert.equal(guided.page, true);
    // The page the game keeps is the creator's to read, and the words are a painter's.
    assert.doesNotMatch(guided.designFiles[0].text, /Style \d/);
    return /游戏名用《麦田清场》。\n\n(?:([\s\S]*?)\n\n)?写 plan\.json 时：/.exec(guided.prompt)[1];
  };
  const drawn = () => ({ service: pictureService().service });
  assert.equal(
    await told({ ...drawn(), settle: { look: 'look-1-2' } }),
    '画风用创作者挑的「画风 2」。画图时这样写它：Style 2.'
  );
  // None taken, none drawn yet, or nobody to draw any: the first that was thought of holds.
  for (const none of [drawn(), { ...drawn(), draw: false }, {}]) {
    assert.equal(
      await told(none),
      '创作者没有挑画风，就用「画风 1」（第 1 种样子）。画图时这样写它：Style 1.\n' +
        '这是替创作者定的，写进 decided，instead 写 「画风 2」或「画风 3」。'
    );
  }
  assert.equal(await told({ attachments: [{ ...attached('画风.png'), use: 'style' }] }), undefined);
  assert.equal(await told({ answers: [answer({ looks: [] })] }), undefined);
});

test('an option taken in place of the one recommended changes what the game is told to be', async t => {
  const built = async answers => {
    const { briefs, made } = desk(t);
    const { id } = await briefs.start({ brief: IDEA });
    await briefs.build(id, { answers, approved: true });
    const { doc, skeleton } = made[0].guided;
    const part = heading => doc.split(`## ${heading}\n\n`)[1].split('\n')[0];
    return [part('这是什么游戏'), part('第一次能玩到什么'), skeleton, doc];
  };
  const page = answer();
  const [mowing, pace] = page.asks;
  const lawn = mowing.options[1];
  assert.deepEqual((await built([])).slice(0, 3), [page.pitch, page.first.play, 'survivors']);
  assert.deepEqual((await built([{ option: 0 }, { option: 1 }])).slice(0, 3), [
    page.pitch,
    page.first.play,
    'survivors'
  ]);
  assert.deepEqual((await built([{ option: 1 }])).slice(0, 3), [lawn.pitch, lawn.first, 'open']);
  // Of the second, what it does not say anew stays.
  assert.deepEqual((await built([null, { option: 0 }])).slice(0, 3), [
    pace.options[0].pitch,
    page.first.play,
    'survivors'
  ]);
  // Of both, the first says what the game is, and the other is told among the answers.
  const [pitch, first, start, doc] = await built([{ option: 1 }, { option: 0 }]);
  assert.deepEqual([pitch, first, start], [lawn.pitch, lawn.first, 'open']);
  assert.match(doc, /- 打起来是什么节奏？ 创作者选了「很快」：一直在躲（没有选：「不紧不慢」）\n/);
  // What was not taken is named, for the plan to keep for later, and told of nowhere.
  assert.match(doc, /创作者选了「真的割草」：[^\n]*（没有选：「冲进敌群」）\n/);
  assert.doesNotMatch(doc, /一刀清一片|边躲边砍|A mower/);
});

test('a page the creator passed over counts less than their words', async t => {
  const { briefs, made } = desk(t);
  const { id } = await briefs.start({ brief: IDEA });
  await briefs.build(id, { answers: [], swaps: [], look: null, notes: '', approved: false });
  const [{ guided }] = made;
  assert.match(
    guided.prompt,
    /^下面是开工前读题的结果，创作者没有看：原话没说的照它来，有出入时以原话为准。\n\n【开工前的一页说明】《麦田清场》\n/
  );
  // What it would have asked was decided for them, and they are told of it with the rest once the game is made.
  assert.match(
    guided.prompt,
    /### 替创作者定的\n\n- 你说的割草是哪一种？ 按「冲进敌群」：一刀清一片，越打越快（可以换成：「真的割草」）\n- 打起来是什么节奏？ 按「不紧不慢」：有空看一眼四周（可以换成：「很快」）\n- 竖着玩，平面画面\n/
  );
  assert.match(guided.prompt, /写 plan\.json 时：minutes、decided、later 照这一页写。/);
  assert.match(guided.prompt, /第一次能玩到什么照这一页做；实在做不到才改/);
  assert.doesNotMatch(guided.prompt, /看过并同意|最后回答|创作者的补充|问过创作者的|### 画面/);
  assert.deepEqual(guided.images, []);
  assert.deepEqual(
    guided.designFiles.map(({ name }) => name),
    ['brief.md']
  );

  // What they did say on it still counts over everything else.
  const spoken = desk(t);
  const { id: page } = await spoken.briefs.start({ brief: IDEA });
  await spoken.briefs.build(page, { answers: [null, { option: 0 }], notes: '主角是一只猫' });
  const [{ guided: heard }] = spoken.made;
  assert.match(
    heard.prompt,
    /^下面是开工前读题的结果，创作者没有点头：[^\n]*有出入时以原话为准，后来改了主意的除外。创作者最后回答、换掉和补充的，和别处不一样时都以它们为准。\n/
  );
  assert.match(
    heard.prompt,
    /### 问过创作者的\n\n- 打起来是什么节奏？ 创作者选了「很快」：一直在躲（没有选：「不紧不慢」）\n\n### 替创作者定的\n\n- 你说的割草/
  );

  // So it is when they passed over a page that was written again by what they said.
  const again = desk(t);
  const { id: rewritten } = await again.briefs.start({ brief: IDEA });
  again.answers.push(answer({ asks: [] }));
  await again.briefs.revise(rewritten, { notes: '不割草了，改成种花' });
  await again.briefs.build(rewritten);
  assert.match(
    again.made[0].guided.prompt,
    /^下面是开工前读题的结果，创作者没有点头：[^\n]*后来改了主意的除外。标着“早先”的[^\n]*以这一页为准。\n/
  );
});

test('every picture the creator gave goes with the game, by what they said it is for', async t => {
  const { briefs, made } = desk(t);
  const { id } = await briefs.start({
    brief: IDEA,
    attachments: [
      attached('猫.png', { use: 'subject' }),
      ...Array.from({ length: 6 }, (_, index) => attached(`${index}.jpg`, { bytes: jpeg }))
    ]
  });
  await assert.rejects(briefs.build(id, { look: 'reference-2' }), { code: 'BRIEF_LOOK_INVALID' });
  await briefs.build(id, { uses: { 'reference-7': 'layout' }, approved: true });
  const [{ guided }] = made;
  assert.deepEqual(
    guided.designFiles.slice(1).map(({ name, file }) => [name, path.basename(file)]),
    [
      ['subject-1.png', 'reference-1.png'],
      ...[1, 2, 3, 4, 5].map(n => [`reference-${n}.jpg`, `reference-${n + 1}.jpg`]),
      ['layout-1.jpg', 'reference-7.jpg']
    ]
  );
  assert.deepEqual(
    guided.images.map(file => path.basename(file)),
    [2, 3, 4, 5, 6, 7].map(n => `reference-${n}.jpg`),
    'one request carries so many at most'
  );
  assert.match(guided.prompt, /- `design\/subject-1\.png`：创作者给的参考图，画成里面的角色或东西（猫\.png）\n/);
  assert.match(guided.prompt, /- `design\/reference-1\.jpg`：创作者给的参考图（0\.jpg）\n/);
  assert.match(guided.prompt, /- `design\/layout-1\.jpg`：创作者给的参考图，只看玩法和布局（5\.jpg）/);
});

test('the look of a game is the picture the creator took, and one they did not take is told as that', async t => {
  const { service } = pictureService();
  const six = Array.from({ length: 6 }, (_, index) => attached(`${index}.png`, { use: 'layout' }));
  const built = async (settle, { attachments = six, more = {} } = {}) => {
    const { briefs, made } = desk(t, { service, ...more });
    const { id } = await briefs.start({ brief: IDEA, attachments });
    await briefs.looks(id);
    await briefs.build(id, { approved: true, ...settle });
    const [{ guided }] = made;
    const [, picture] = guided.designFiles;
    const told = guided.prompt.split('### 画面\n\n- ')[1].split('\n')[0];
    return [picture.name, path.basename(picture.file), told, guided.images.map(file => path.basename(file))];
  };
  const [name, file, told, images] = await built({ look: 'look-1-2' });
  assert.deepEqual([name, file], ['look.png', 'look-1-2.png']);
  assert.equal(told, '`design/look.png`：选中的目标画面（画风 2，第 2 种样子）');
  // However many pictures of their own there are, the look of the game is among those one request carries.
  assert.deepEqual(images, ['look-1-2.png', ...[2, 3, 4, 5, 6].map(n => `reference-${n}.png`)]);

  // They have seen them and taken none: whoever builds the game is shown the first, and told so.
  assert.deepEqual((await built({})).slice(0, 3), [
    'look-draft.png',
    'look-1-1.png',
    '`design/look-draft.png`：为它画的画面，创作者没有挑过（画风 1，第 1 种样子）'
  ]);

  // The game became another after it was drawn: the one they took says only in what style.
  for (const change of [
    { answers: [{ option: 1 }] },
    { choices: { orientation: 'landscape' } },
    { notes: '改成横屏' }
  ]) {
    assert.deepEqual((await built({ look: 'look-1-3', ...change })).slice(0, 3), [
      'style.png',
      'look-1-3.png',
      '`design/style.png`：选定的美术风格（画风 3，第 3 种样子）'
    ]);
    assert.equal((await built(change))[0], 'layout-1.png', 'and one they did not take says nothing');
  }
});

test('how the creator says the game is held decides which way up it is', async t => {
  const held = async (settled, choices) => {
    const { briefs, made } = desk(t);
    await briefs.build((await briefs.start({ brief: IDEA, choices })).id, settled);
    return made[0].choices.orientation;
  };
  assert.equal(await held({}), 'portrait');
  assert.equal(await held({ choices: { orientation: 'landscape' } }), 'landscape');
  assert.equal(await held({ choices: { orientation: 'landscape' } }, { orientation: 'portrait' }), 'landscape');
  assert.equal(await held({ notes: '改成横屏' }, { orientation: 'portrait' }), 'landscape', 'said after the pick');
  // A button of the page says it plainer than words that may mean something else.
  assert.equal(await held({ notes: '横屏的提示去掉', choices: { orientation: 'portrait' } }), 'portrait');
  assert.equal(await held({ answers: [{ text: '横屏，两只手玩' }] }), 'landscape');
  assert.equal(await held({ notes: '慢一点。把竖屏改成横屏' }), 'landscape');
  assert.equal(await held({ notes: '我特别想横着玩' }), 'landscape');
  // One of the two turned down asks for the other, and of a change the one it ends with counts.
  const sideways = { orientation: 'landscape' };
  for (const notes of [
    '竖屏改横屏',
    '把竖屏改为横屏',
    '手机横放着玩',
    '横着拿手机两只手玩',
    '不要竖屏',
    '别做成竖屏的'
  ]) {
    assert.equal(await held({ notes }), 'landscape', notes);
  }
  for (const notes of ['横屏改竖屏', '手机竖着拿', '不要横屏', '还是别横屏了', '不想横着玩', '不要横屏，竖屏就行']) {
    assert.equal(await held({ notes }, sideways), 'portrait', notes);
  }
  // Put off, allowed besides, asked, both or neither, nothing is said of it; nor by what something in the game does.
  for (const notes of [
    '以后再做横屏',
    '横屏竖屏都行',
    '横屏也要能玩',
    '电脑上横屏也行',
    '要不要横屏',
    '横屏的提示去掉',
    '不要横屏的提示',
    '横着一排敌人',
    '横冲直撞，竖起耳朵',
    '主角横着拿刀',
    '枪要横着拿',
    '子弹横着飞向玩家',
    '敌人横着冲过来拿走我的金币'
  ]) {
    assert.equal(await held({ notes }), 'portrait', notes);
  }
  for (const notes of ['竖屏也行', '剑竖着拿', '石头竖着掉下来砸玩家', '不要把横屏改成竖屏']) {
    assert.equal(await held({ notes }, sideways), 'landscape', notes);
  }

  // The page is written again for the way it is held now, and its pictures are drawn that way.
  const { service, requests } = pictureService();
  const { briefs, asked, answers } = desk(t, { service });
  const { id } = await briefs.start({ brief: IDEA, choices: { orientation: 'portrait' } });
  await briefs.looks(id);
  answers.push(answer());
  const draft = await briefs.revise(id, { choices: { orientation: 'landscape' }, notes: '字大一点' });
  assert.equal(draft.choices.orientation, 'landscape');
  assert.match(asked[1].text, /- 横屏：舞台宽 960/);
  assert.equal(draft.looksState, 'drawable');
  await briefs.looks(id);
  assert.deepEqual(
    requests.map(request => request.orientation),
    ['portrait', 'portrait', 'portrait', 'landscape', 'landscape', 'landscape']
  );
});

test('what a creator swaps away, or wants besides, does not say how the game is held', async t => {
  const decided = [{ what: '竖着玩，一只手够得着所有按钮', instead: '横着玩' }];
  const made = async settled => {
    const wing = desk(t, { answers: [answer({ decided, later: ['图鉴', '横屏适配'] })] });
    await wing.briefs.build((await wing.briefs.start({ brief: IDEA })).id, settled);
    return wing.made[0].choices.orientation;
  };
  assert.equal(await made({ swaps: [0] }), 'landscape');
  assert.equal(await made({ wants: [1] }), 'portrait');
  assert.equal(await made({ wants: [1], notes: '改成横屏' }), 'landscape');
});

test('what the idea itself says of its shape stands above what the AI takes it for', async t => {
  // Passed over, a page is only what the AI made of the idea.
  const shape = async (brief, choices) => {
    const { briefs, asked, made } = desk(t);
    await briefs.build((await briefs.start({ brief, choices })).id, { approved: false });
    const { dimension, orientation } = made[0].choices;
    return [dimension, orientation, /必须遵守/.test(asked[0].text)];
  };
  assert.deepEqual(await shape('竖着握住手机一只手就能点'), ['2d', 'portrait', true]);
  assert.deepEqual(await shape('横着拿手机双手操作'), ['2d', 'landscape', true]);
  assert.deepEqual(await shape('横屏的割草，要爽'), ['2d', 'landscape', true]);
  assert.deepEqual(await shape('做个割草\n1. 要 3D 的\n2. 在电脑上横着玩'), ['3d', 'landscape', true]);
  assert.deepEqual(
    await shape('横屏的割草', { orientation: 'portrait' }),
    ['2d', 'portrait', true],
    'the pick is newer'
  );
  // How a hero stands, what flies past and what may also be say nothing of it.
  for (const idea of [
    '横版过关',
    '横屏时按钮会挡住主角',
    '竖屏的时候字太小',
    '主角横着拿刀',
    '子弹横着飞玩家要躲',
    '横竖屏都行',
    '横版过关，竖屏也行',
    '竖版弹幕射击，横屏也能玩',
    '做一个 3D 打印店'
  ]) {
    assert.deepEqual(await shape(idea), ['2d', 'portrait', false], idea);
  }
});

test('a creator who asks for the other dimension gets it, whatever stood before', async t => {
  const built = async (settled, choices) => {
    const { briefs, made } = desk(t);
    await briefs.build((await briefs.start({ brief: IDEA, choices })).id, settled);
    return [made[0].choices.dimension, made[0].guided.skeleton];
  };
  assert.deepEqual(await built({}), ['2d', 'survivors']);
  // A 3D game does not start from the 2D skeleton the page named.
  assert.deepEqual(await built({ notes: '改成 3D' }, { dimension: '2d' }), ['3d', undefined], 'said after the pick');
  assert.deepEqual(await built({ answers: [{ text: '都行，要 3D 的' }] }), ['3d', undefined]);
  assert.deepEqual(await built({ choices: { dimension: '3d' } }, { dimension: '2d' }), ['3d', undefined]);
  assert.deepEqual(await built({ notes: '改成 3D', choices: { dimension: '2d' } }), ['2d', 'survivors']);
  for (const notes of [
    '主角换成猫，整个游戏改成3D吧～',
    '能不能做成 3D 的？',
    '2D 改成 3D',
    '不要 2D，要三维的',
    '不要平面的',
    '换成立体的',
    '平面改立体',
    '改成横屏的 3D 游戏'
  ]) {
    assert.deepEqual(await built({ notes }), ['3d', undefined], notes);
  }
  // Turned down, it is the other they ask for.
  const deep = { dimension: '3d' };
  for (const notes of ['不要 3D', '别做成 3D 的', '不要立体的', '不想要 3D，平面就行', '先不做 3D 了']) {
    assert.deepEqual(await built({ notes }, deep), ['2d', 'survivors'], notes);
  }
  // Put off, asked, both, or said of one thing in the game, it is no word on the game.
  for (const notes of [
    '以后做成 3D 的',
    '要不要 3D',
    '2D 3D 都可以',
    '按钮做成 3D 的',
    '不要平面图',
    '改成 2.5D 的',
    '扫二维码',
    '画面要立体'
  ]) {
    assert.deepEqual(await built({ notes }), ['2d', 'survivors'], notes);
  }
  for (const notes of ['不要 3D 的按钮', '不要立体声', '不要那么立体', '不要把 3D 改成 2D']) {
    assert.deepEqual(await built({ notes }, deep), ['3d', undefined], notes);
  }

  // Written again, the page is one of that dimension, and its start is picked among those there are for it.
  const { briefs, asked, answers, made } = desk(t);
  const { id } = await briefs.start({ brief: IDEA, choices: { dimension: '2d' } });
  answers.push(answer({ mode: '3d', start: 'action3d' }));
  const draft = await briefs.revise(id, { notes: '改成 3D' });
  assert.equal(draft.choices.dimension, '3d');
  assert.match(asked[1].text, /3D 游戏：用 wingPlay3d[\s\S]*"mode": "3d"[\s\S]*- "action3d": /);
  assert.doesNotMatch(asked[1].text, /2D 游戏：|For a 2D game/);
  await briefs.build(id, { approved: true });
  assert.deepEqual([made[0].choices.dimension, made[0].guided.skeleton], ['3d', 'action3d']);
});

test('a build that failed or was stopped leaves the page to be built from again', async t => {
  let make = () => {
    throw new Error('AI 没有写出游戏');
  };
  const { briefs, made } = desk(t, { agents: ['claude'], make: options => make(options) });
  const draft = await briefs.start({ brief: IDEA });
  await assert.rejects(briefs.build(draft.id, { look: 'look-1-1' }), { status: 400, code: 'BRIEF_LOOK_INVALID' });
  await assert.rejects(briefs.build(draft.id), /AI 没有写出游戏/);
  make = () => {
    throw new BuildStopped();
  };
  await assert.rejects(briefs.build(draft.id), BuildStopped);
  assert.deepEqual(briefs.get(draft.id), draft);

  // While the game is built nothing else is done with its page.
  let finish;
  make = () => new Promise(resolve => (finish = resolve));
  const building = briefs.build(draft.id);
  await assert.rejects(briefs.build(draft.id), { status: 409, code: 'BRIEF_BUSY' });
  await assert.rejects(briefs.revise(draft.id, { notes: '改一下' }), { status: 409, code: 'BRIEF_BUSY' });
  await assert.rejects(briefs.looks(draft.id), { status: 409, code: 'BRIEF_BUSY' });
  finish({ id: 'field' });
  assert.deepEqual(await building, { id: 'field' });
  assert.equal(made.length, 3);
  assert.throws(() => briefs.get(draft.id), { status: 404, code: 'BRIEF_NOT_FOUND' });
});

test('a build that may be gone on with names the page it was begun from', async t => {
  const failing = () => {
    throw new Error('AI 没有写出游戏');
  };
  const { briefs } = desk(t, { make: failing });
  const { id } = await briefs.start({ brief: IDEA });
  const jobs = new BuildJobs();
  const job = jobs.start({ kind: 'create', title: IDEA });
  await assert.rejects(
    jobs.run(job, () => briefs.build(id)),
    /AI 没有写出游戏/
  );
  assert.equal(job.checkpoint.briefId, id);
});

test('a reading the creator stopped leaves no page, and a page given up while it is written does not come back', async t => {
  const { briefs, root, answers } = desk(t, {
    answers: [
      () => {
        throw new BuildStopped();
      }
    ]
  });
  await assert.rejects(briefs.start({ brief: IDEA }), BuildStopped);
  assert.deepEqual(fs.readdirSync(root), []);

  answers.push(answer());
  const { id } = await briefs.start({ brief: IDEA });
  answers.push(() => {
    briefs.discard(id);
    return answer();
  });
  await assert.rejects(briefs.revise(id, { notes: '改一下' }), { code: 'BRIEF_NOT_FOUND' });
  assert.deepEqual(fs.readdirSync(root), []);

  // Nor where nobody can draw, and the pictures of templates would have gone into its folder.
  const plain = desk(t, { agents: [] });
  const page = await plain.briefs.start({ brief: IDEA });
  assert.equal(page.looksState, 'template');
  plain.answers.push(() => {
    plain.briefs.discard(page.id);
    return answer();
  });
  await assert.rejects(plain.briefs.revise(page.id, { notes: '改一下' }), { status: 404, code: 'BRIEF_NOT_FOUND' });
  assert.deepEqual(fs.readdirSync(plain.root), []);
});

test('a build does not wait for the pictures, and is handed one that comes in meanwhile', async t => {
  const { service, finish } = slowService();
  const { briefs, made, root } = desk(t, {
    service,
    make: async ({ guided }) => {
      const before = guided.arriving();
      finish();
      await settled();
      return { before, after: guided.arriving().map(({ name, file }) => [name, fs.readFileSync(file)]) };
    }
  });
  const { id } = await briefs.start({ brief: IDEA });
  const drawing = briefs.looks(id);
  const { before, after } = await briefs.build(id, { approved: true });
  assert.deepEqual(before, []);
  assert.deepEqual(after, [['look-draft.png', png(5, 5, 5)]]);
  assert.equal((await drawing).looksState, 'drawn');
  assert.deepEqual(fs.readdirSync(root), []);
  assert.deepEqual(made[0].guided.arriving(), [], 'the page is gone, and its pictures with it');
});

test('a build is handed the picture in the style its game is planned in, whichever comes in first', async t => {
  const done = {};
  const { service } = pictureService(({ id }) => new Promise(resolve => (done[id] = resolve)));
  const handed = [];
  const { briefs } = desk(t, {
    service,
    make: async ({ guided }) => {
      for (const n of [3, 1]) {
        done[`look-${n}`](png(n, n, n));
        await settled();
        handed.push(guided.arriving().map(({ name, file }) => [name, path.basename(file)]));
      }
      return {};
    }
  });
  const { id } = await briefs.start({ brief: IDEA });
  const dropped = assert.rejects(briefs.looks(id), BuildStopped);
  await settled();
  await briefs.build(id, { approved: true });
  await dropped;
  // The plan was told of the first style: a picture in another would have the game change its look.
  assert.deepEqual(handed, [[], [['look-draft.png', 'look-1-1.png']]]);
});

test('a build waits for no picture of a game it does not build, and has others drawn', async t => {
  // The first picture of the game that was being drawn is there, and none of the game it has become.
  const { service, requests } = pictureService(({ id }) =>
    requests.length <= 3 && id === 'look-1' ? png(1, 1, 1) : new Promise(() => {})
  );
  const handed = [];
  const { briefs } = desk(t, { service, make: async ({ guided }) => void handed.push(guided.arriving()) });
  const { id } = await briefs.start({ brief: IDEA });
  const dropped = assert.rejects(briefs.looks(id), BuildStopped);
  await settled();
  assert.equal(briefs.get(id).looks.length, 1);
  await briefs.build(id, { answers: [{ option: 1 }] });
  await dropped;
  assert.deepEqual(handed, [[]]);
  assert.deepEqual(
    requests.map(({ prompt }) => /A mower/.test(prompt)),
    [false, false, false, true, true, true]
  );
});

test('a game built straight on from its page has its pictures drawn beside it, by a build of their own', async t => {
  const jobs = new BuildJobs();
  const states = () => [...jobs.jobs.values()].map(({ kind, state }) => `${kind} ${state}`);
  const build = async (briefs, id) => {
    const job = jobs.start({ kind: 'create', title: IDEA });
    return jobs.run(job, () => briefs.build(id));
  };
  const { service, requests, finish } = slowService();
  const seen = [];
  const { briefs } = desk(t, {
    service,
    make: async ({ guided }) => {
      const look = () => seen.push([guided.arriving().map(({ name }) => name), states()]);
      look();
      finish();
      await settled();
      look();
      return { id: 'field' };
    }
  });
  const { id } = await briefs.start({ brief: IDEA });
  assert.deepEqual(await build(briefs, id), { id: 'field' });
  assert.equal(requests.length, 3);
  assert.deepEqual(seen, [
    [[], ['create running', 'looks running']],
    [['look-draft.png'], ['create running', 'looks done']]
  ]);

  // Pictures that take longer than the game are given up with its page, and the game is not.
  jobs.jobs.clear();
  const slow = desk(t, { service: slowService().service, make: () => ({ id: 'meadow' }) });
  const { id: page } = await slow.briefs.start({ brief: IDEA });
  assert.deepEqual(await build(slow.briefs, page), { id: 'meadow' });
  await settled();
  assert.deepEqual(states(), ['create done', 'looks stopped']);

  // Nor does a drawing that cannot begin keep a game from being built.
  const closing = desk(t, { service: slowService().service, make: () => ({ id: 'orchard' }) });
  const { id: last } = await closing.briefs.start({ brief: IDEA });
  jobs.jobs.clear();
  const job = jobs.start({ kind: 'create', title: IDEA });
  jobs.accepting = () => false;
  assert.deepEqual(await jobs.run(job, () => closing.briefs.build(last)), { id: 'orchard' });
  assert.deepEqual(states(), ['create done']);
});

test('stale option numbers cannot silently approve, redraw or rewrite a newer brief', async t => {
  const { briefs, made, asked } = desk(t, { answers: [answer(), answer()] });
  const { id, revision } = await briefs.start({ brief: IDEA });
  const current = await briefs.revise(id, { revision, notes: '保留草坪，换掉主角' });
  assert.equal(current.revision, 1);
  for (const action of ['looks', 'revise', 'build']) {
    await assert.rejects(briefs[action](id, { revision, answers: [{ option: 1 }] }), {
      status: 409,
      code: 'BRIEF_CHANGED'
    });
  }
  assert.deepEqual(briefs.get(id), current);
  assert.equal(asked.length, 2);
  assert.equal(made.length, 0);
});

test('a build begins no drawing the creator stopped, nor one of a game that is to look like their picture', async t => {
  const jobs = new BuildJobs();
  const { service, requests } = slowService();
  const { briefs, made } = desk(t, { service, answers: [answer(), answer()] });
  const { id } = await briefs.start({ brief: IDEA });
  const job = jobs.start({ kind: 'looks', title: IDEA });
  const dropped = assert.rejects(
    jobs.run(job, () => briefs.looks(id)),
    BuildStopped
  );
  await settled();
  jobs.stop(job.id);
  await dropped;
  assert.equal(briefs.get(id).looksPaused, true, 'a reload must not trigger another paid request');
  await briefs.build(id);

  const own = { ...attached('画风.png'), use: 'style' };
  const { id: styled } = await briefs.start({ brief: IDEA, attachments: [own] });
  await briefs.build(styled);
  assert.equal(requests.length, 3, 'those that were stopped');
  assert.deepEqual(
    made.map(({ guided }) => 'arriving' in guided),
    [false, false]
  );
});

test('a drawing nobody waits for any more is dropped, and its build ends', async t => {
  const jobs = new BuildJobs();
  const run = (kind, work) => {
    const job = jobs.start({ kind, title: IDEA });
    return { job, done: jobs.run(job, work) };
  };
  const { service, requests, finish } = slowService();
  const { briefs, answers, root } = desk(t, { service });
  const { id } = await briefs.start({ brief: IDEA });

  // Asked for again, as by a window opened anew, the pictures under way are waited for.
  const first = run('looks', () => briefs.looks(id));
  const again = run('looks', () => briefs.looks(id));
  await settled();
  assert.equal(requests.length, 3);
  // Stopping either stops the drawing, at once and not when the service answers.
  jobs.stop(again.job.id);
  await assert.rejects(first.done, BuildStopped);
  await assert.rejects(again.done, BuildStopped);
  assert.equal(jobs.get(first.job.id).state, 'stopped');
  assert.equal(briefs.get(id).looksState, 'drawable', 'they can be drawn again');

  // A page written again of another game needs others.
  const second = run('looks', () => briefs.looks(id));
  await settled();
  answers.push(answer({ title: '猫守麦田', scene: 'A cat in a wheat field.' }));
  const revised = briefs.revise(id, { notes: '主角换成一只猫' });
  await assert.rejects(second.done, BuildStopped);
  assert.equal(jobs.get(second.job.id).state, 'stopped');
  assert.equal((await revised).page.title, '猫守麦田');

  // So does an answer that shows the game otherwise: what is drawn for the one before is dropped, and no other work.
  const before = run('looks', () => briefs.looks(id));
  await settled();
  const drawn = requests.length;
  const after = run('looks', () => briefs.looks(id, { answers: [{ option: 1 }] }));
  await assert.rejects(before.done, BuildStopped);
  await settled();
  assert.deepEqual([requests.length, jobs.get(after.job.id).state], [drawn + 3, 'running']);
  jobs.stop(after.job.id);
  await assert.rejects(after.done, BuildStopped);

  // Given up, a page takes its drawing with it, and pictures that come in later bring nothing back.
  const third = run('looks', () => briefs.looks(id));
  await settled();
  briefs.discard(id);
  await assert.rejects(third.done, BuildStopped);
  finish();
  await settled();
  assert.deepEqual(fs.readdirSync(root), []);
  assert.ok(requests.every(({ projectDir }) => !fs.existsSync(projectDir)));
});

test('the newest ten pages are kept, and none that is being worked on is removed', async t => {
  const { briefs, answers, root } = desk(t, { service: slowService().service });
  const ids = [];
  // Told apart by time, as pages a person writes are.
  const written = (id, minute) => {
    const at = new Date(Date.UTC(2026, 0, 1, 0, minute));
    fs.utimesSync(path.join(root, id, 'brief.json'), at, at);
  };
  const start = async () => {
    answers[0] ??= answer();
    const { id } = await briefs.start({ brief: IDEA });
    ids.push(id);
    written(id, ids.length);
  };
  for (let count = 0; count < 10; count++) await start();
  const drawing = briefs.looks(ids[0]);
  written(ids[0], 1);
  await start();
  await start();
  // The first is being drawn for; the second had to go.
  assert.deepEqual(new Set(fs.readdirSync(root)), new Set(ids.filter((_, index) => index !== 1)));
  briefs.discard(ids[0]);
  await assert.rejects(drawing, BuildStopped);
  fs.mkdirSync(path.join(root, 'something-else'));
  await start();
  assert.equal(fs.readdirSync(root).filter(name => name.startsWith('b-')).length, 10);
  assert.ok(fs.existsSync(path.join(root, 'something-else')));
});

test('a page is found by its own id alone, and serves its pictures and nothing else', async t => {
  const { briefs, root } = desk(t);
  const { id } = await briefs.start({ brief: IDEA, attachments: [attached('画.png')] });
  assert.equal(briefs.file(id, 'reference-1.png'), path.join(root, id, 'files', 'reference-1.png'));
  for (const name of ['../brief.json', '..', '.', 'reference-2.png', '', 'a/b.png', '..\\brief.json', '%2e%2e']) {
    assert.equal(briefs.file(id, name), null, name);
  }
  const strange = [
    '..',
    `../briefs/${id}`,
    `${id}/files`,
    id.toUpperCase(),
    `g-${crypto.randomBytes(6).toString('hex')}`
  ];
  for (const other of [...strange, '', undefined, 'b-000000000000']) {
    assert.throws(() => briefs.get(other), { name: 'BriefError', status: 404, code: 'BRIEF_NOT_FOUND' }, other);
  }
  for (const other of strange) {
    assert.throws(() => briefs.discard(other), { status: 404 });
    assert.throws(() => briefs.file(other, 'reference-1.png'), { status: 404 });
    await assert.rejects(briefs.build(other), { status: 404 });
  }
  briefs.discard(id);
  briefs.discard(id);
  assert.throws(() => briefs.get(id), { status: 404 });
});

test('a page as Markdown says only what there is to say', () => {
  assert.equal(
    briefMarkdown({ title: '麦田', words: '', page: { pitch: '守一夜。' }, approved: true }),
    '# 《麦田》开工前的一页说明\n\n创作者看过并同意了下面这一页，开工以它为准；它和原话有出入时以这一页为准。\n\n## 这是什么游戏\n\n守一夜。\n'
  );
  const text = briefMarkdown({
    title: '麦田',
    words: '守田\n\n- 要爽',
    page: {},
    shape: { dimension: '3d', orientation: 'landscape' },
    look: { name: '水彩', from: 'style' }
  });
  assert.match(
    text,
    /## 这是什么游戏\n\n创作者的原话：\n\n> 守田\n>\n> - 要爽\n\n## 替创作者定的\n\n- 横着玩，立体画面\n\n## 画面\n\n- 选定的美术风格（水彩）\n$/
  );
});
