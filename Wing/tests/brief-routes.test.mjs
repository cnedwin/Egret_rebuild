// SPDX-License-Identifier: Apache-2.0
// The page before a game is built, through a Wing server as the workbench asks it: written, drawn for, written again,
// built from and given up, with a stand-in for the local agent; what is refused; and a guided creation, whose edits and
// size go the same way.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { encodeRgbaToPng } from '../server/atlas-baker.mjs';
import { isolateWingHome } from './wing-home.mjs';
import { startWing } from './wing-with-agent.mjs';

const wingHome = isolateWingHome();
const photo = `data:image/png;base64,${encodeRgbaToPng(2, 2, Buffer.alloc(16, 200)).toString('base64')}`;

const PAGE = {
  title: '麦田守夜',
  pitch: '夜里守一片麦田，冲进敌群一刀清一片，撑到天亮就赢。',
  asks: [
    {
      question: '你说的割草是哪一种？',
      options: [
        { label: '冲进敌群', play: '一刀清一片' },
        {
          label: '真的割草',
          play: '把草地修得整整齐齐',
          pitch: '推着割草机，把一片片草地修整齐。',
          first: '修完一块草地，看它变整齐',
          scene: 'A gardener pushes a mower over a sunny lawn.'
        }
      ],
      pick: 0
    }
  ],
  decided: [{ what: '会输：倒下就重来', instead: '不会输' }, { what: '最好成绩会存下来' }],
  first: { play: '守一夜：能撑到天亮，也会倒下', trial: '一刀扫倒一片时爽不爽' },
  whole: { steps: '约 4 到 6 步', run: '约 5 分钟', all: '约 2 小时' },
  later: ['首领', '更多武器'],
  mode: '2d',
  orientation: 'portrait',
  start: 'survivors',
  scene: 'A reaper stands in a moonlit wheat field, seen from above.',
  looks: [1, 2, 3].map(n => ({ name: `画风${n}`, desc: `第 ${n} 种`, style: `Style number ${n}.` })),
  pictures: ['subject']
};
const AGAIN = { ...PAGE, title: '猫守麦田', asks: [], pitch: '一只猫夜里守麦田，一爪清一片，撑到天亮就赢。' };

/** What the stand-in is told so that it answers with `pages` and draws. */
function pagesOf(...pages) {
  const dir = fs.mkdtempSync(path.join(wingHome, 'pages-'));
  const file = path.join(dir, 'pages.json');
  fs.writeFileSync(file, JSON.stringify(pages));
  return { FAKE_AGENT_BRIEF_FILE: file, FAKE_AGENT_PICTURE_DIR: path.join(dir, 'pictures') };
}

test('an idea becomes a page, which is drawn for, changed and built from', async t => {
  const wing = await startWing(t, pagesOf(PAGE, AGAIN));
  const cat = { name: '我的猫.png', mimeType: 'image/png', dataUrl: photo };
  const asked = await wing.call('/api/briefs', { brief: '割草游戏，带着我的猫', attachments: [cat] });
  assert.equal(asked.status, 200, asked.error);
  let { draft } = asked;
  assert.equal(draft.page.title, '麦田守夜');
  assert.deepEqual(draft.shape, { dimension: '2d', orientation: 'portrait' });
  assert.deepEqual(
    draft.references.map(picture => picture.use),
    ['subject']
  );
  assert.equal(draft.looksState, 'drawable');

  // The build that wrote it names it, and so finds the page again after the window was closed.
  const { builds } = await wing.call('/api/build-queue');
  const written = builds.find(build => build.id === asked.buildId);
  assert.deepEqual([written.kind, written.state, written.briefId], ['brief', 'done', draft.id]);
  assert.deepEqual((await wing.call(`/api/briefs/${draft.id}`)).draft, draft);

  // The screens to choose from are drawn, and served from the page.
  const drawn = await wing.call(`/api/briefs/${draft.id}/looks`, {});
  assert.equal(drawn.status, 200, drawn.error);
  assert.deepEqual(
    drawn.draft.looks.map(look => [look.name, look.from]),
    [1, 2, 3].map(n => [`画风${n}`, 'drawn'])
  );
  const picture = await fetch(wing.url + drawn.draft.looks[0].imageUrl);
  assert.deepEqual([picture.status, picture.headers.get('content-type')], [200, 'image/png']);
  assert.ok((await picture.arrayBuffer()).byteLength > 0);
  assert.equal((await fetch(`${wing.url}/api/briefs/${draft.id}/files/brief.json`)).status, 404);

  // What the creator says to it writes it again.
  const nothing = await wing.call(`/api/briefs/${draft.id}/revise`, {});
  assert.deepEqual([nothing.status, nothing.code], [400, 'BRIEF_NOTES_EMPTY']);
  const revised = await wing.call(`/api/briefs/${draft.id}/revise`, {
    answers: [{ option: 0 }],
    wants: [0],
    notes: '让我的猫当主角'
  });
  assert.equal(revised.status, 200, revised.error);
  ({ draft } = revised);
  assert.equal(draft.page.title, '猫守麦田');
  assert.match(wing.calls().at(-1).specification, /让我的猫当主角/);

  // The game is built from it, keeps it, and the page is gone.
  const look = (await wing.call(`/api/briefs/${draft.id}/looks`, {})).draft.looks[1].id;
  const wrong = await wing.call(`/api/briefs/${draft.id}/build`, { look: 'look-9-9', approved: true });
  assert.deepEqual([wrong.status, wrong.code], [400, 'BRIEF_LOOK_INVALID']);
  const made = await wing.call(`/api/briefs/${draft.id}/build`, {
    look,
    swaps: [0],
    notes: '麦浪要会动',
    approved: true
  });
  assert.equal(made.status, 200, made.error);
  const { id } = made.project;
  const { text } = await wing.call(`/api/projects/${id}/brief`);
  assert.match(text, /猫守麦田/);
  assert.match(text, /不会输/);
  assert.match(text, /麦浪要会动/);
  const design = fs.readdirSync(path.join(wing.gamesRoot, id, 'design')).sort();
  assert.deepEqual(design, ['brief.md', 'look.png', 'subject-1.png']);
  const planned = wing
    .calls()
    .find(call => /plan\.json/.test(call.specification) && /麦浪要会动/.test(call.specification));
  assert.match(planned.specification, /创作者看过并同意了下面这一页/);
  const gone = await wing.call(`/api/briefs/${draft.id}`);
  assert.deepEqual([gone.status, gone.code], [404, 'BRIEF_NOT_FOUND']);
});

test('a page given up is gone, and giving it up again is no error', async t => {
  const wing = await startWing(t, pagesOf(PAGE));
  const { draft } = await wing.call('/api/briefs', { brief: '割草游戏' });
  for (let again = 0; again < 2; again++) {
    const { status, ok } = await wing.call(`/api/briefs/${draft.id}`, undefined, { method: 'DELETE' });
    assert.deepEqual([status, ok], [200, true]);
  }
  for (const [route, body] of [
    ['', undefined],
    ['/looks', {}],
    ['/revise', { notes: '改' }],
    ['/build', {}]
  ]) {
    const { status, code } = await wing.call(`/api/briefs/${draft.id}${route}`, body);
    assert.deepEqual([route, status, code], [route, 404, 'BRIEF_NOT_FOUND']);
  }
  // None of them is told as a build that failed.
  const { builds } = await wing.call('/api/build-queue');
  assert.deepEqual(
    builds.map(build => [build.kind, build.state]),
    [['brief', 'done']]
  );
});

test('a page the AI is at work on is let be, and what is refused of it leaves no failed build', async t => {
  const wing = await startWing(t, pagesOf(PAGE, AGAIN));
  const { draft } = await wing.call('/api/briefs', { brief: '割草游戏' });
  const again = () => wing.call(`/api/briefs/${draft.id}/revise`, { notes: '主角换成猫' });
  const answers = await Promise.all([again(), again()]);
  assert.deepEqual(answers.map(({ status, code }) => code ?? status).sort(), [200, 'BRIEF_BUSY']);
  const { builds } = await wing.call('/api/build-queue');
  assert.deepEqual(
    builds.map(build => [build.kind, build.state]),
    [
      ['brief', 'done'],
      ['brief', 'done']
    ]
  );
});

test('without an AI there is no page and no error, and one that failed says who and why', async t => {
  await t.test('none to ask', async t => {
    const wing = await startWing(t, null, { preferredBrain: 'builtin-synth' });
    const { status, draft, skipped, buildId } = await wing.call('/api/briefs', { brief: '割草游戏' });
    assert.deepEqual([status, draft], [200, null]);
    assert.match(skipped, /AI 模型中心/);
    assert.ok(buildId);
  });
  await t.test('one the creator chose that is not there', async t => {
    const wing = await startWing(t, null);
    const { status, code, attempts } = await wing.call('/api/briefs', { brief: '割草游戏' });
    assert.deepEqual([status, code, attempts.map(attempt => attempt.ran)], [503, 'AI_UNAVAILABLE', [false]]);
  });
  await t.test('one that failed', async t => {
    const wing = await startWing(t, { FAKE_AGENT_MODE: 'fail' });
    const failed = await wing.call('/api/briefs', { brief: '割草游戏' });
    assert.deepEqual([failed.status, failed.code], [502, 'AI_GENERATION_FAILED']);
    assert.match(failed.error, /Codex.*Usage limit reached/);
    assert.deepEqual(
      failed.attempts.map(attempt => [attempt.name, attempt.ran]),
      [['OpenAI Codex CLI', true]]
    );
  });
});

test('what Wing cannot look at is refused by its name, and what is too large says so', async t => {
  const wing = await startWing(t, pagesOf(PAGE));
  const clip = { name: '录像.mp4', mimeType: 'video/mp4', dataUrl: 'data:video/mp4;base64,AAAA' };
  for (const route of ['/api/briefs', '/api/projects/spark-create', '/api/guided']) {
    const { status, code, error } = await wing.call(route, { brief: '割草游戏', attachments: [clip] });
    assert.deepEqual([route, status, code], [route, 400, 'ATTACHMENT_UNSUPPORTED']);
    assert.match(error, /录像\.mp4/);
  }
  const large = {
    name: '大图.png',
    mimeType: 'image/png',
    dataUrl: `data:image/png;base64,${'A'.repeat(61 * 2 ** 20)}`
  };
  const { status, code, error } = await wing.call('/api/briefs', { brief: '割草游戏', attachments: [large] });
  assert.deepEqual([status, code], [413, 'BODY_TOO_LARGE']);
  // Sent as text, pictures are a third longer than their files are.
  assert.match(error, /45 MB/);
  assert.equal(wing.calls().length, 0);
});

test('a guided creation is written again from the creator’s edits, and builds the whole game when they ask for it', async t => {
  const wing = await startWing(t, pagesOf(PAGE));
  const choices = { build: 'whole' };
  let { draft, error } = await wing.call('/api/guided', { brief: '在海湾里拾贝壳', choices });
  assert.ok(draft, error);
  const route = `/api/guided/${draft.id}`;
  const doc = { title: '海湾拾贝', text: `${draft.doc.text}\n\n退潮以后，礁石后面藏着一只旧箱子。` };
  ({ draft, error } = await wing.call(`${route}/generate`, { step: 'doc', notes: '加一个灯塔', doc }));
  assert.ok(draft, error);
  assert.match(wing.calls().at(-1).specification, /礁石后面藏着一只旧箱子/);

  for (const step of ['doc', 'style', 'hero', 'cast', 'mode', 'music']) {
    if (step !== 'doc') ({ draft, error } = await wing.call(`${route}/generate`, { step }));
    assert.ok(draft, error);
    const option = draft.steps?.[step]?.options?.[0]?.id;
    ({ draft, error } = await wing.call(`${route}/pick`, { step, option, ...(step === 'doc' ? { doc } : {}) }));
    assert.ok(draft, error);
  }
  const made = await wing.call(`${route}/build`, {});
  assert.equal(made.status, 200, made.error);
  const { milestones } = made.project.plan;
  assert.ok(milestones.length > 1);
  assert.ok(milestones.every(milestone => milestone.done));
});

test('the main character settled step by step stands in the game, unless the agent drew one from it', async t => {
  const turn = path.join(fs.mkdtempSync(path.join(wingHome, 'own-hero-')), 'turn.mjs');
  // Its first milestone leaves the character's slot empty; its second gives the character a picture.
  fs.writeFileSync(
    turn,
    `import fs from 'node:fs';
export default specification => {
  if (!specification.includes('MILESTONE 2 of')) return;
  const game = JSON.parse(fs.readFileSync('wing.game.json', 'utf8'));
  fs.copyFileSync('design/hero.png', 'assets/walking.png');
  game.slots.push({ id: 'seal-hero', label: '主角', kind: 'sprite2d', file: 'assets/walking.png' });
  fs.writeFileSync('wing.game.json', JSON.stringify(game));
  return '主角会走路了';
};
`
  );
  const wing = await startWing(t, { ...pagesOf(PAGE), FAKE_AGENT_TURN: turn });
  for (const [build, picture] of [
    ['core', /\/assets\/seal-hero-design\.png$/],
    ['whole', /\/assets\/walking\.png$/]
  ]) {
    let { draft, error } = await wing.call('/api/guided', { brief: '在海湾里拾贝壳', choices: { build } });
    assert.ok(draft, error);
    const route = `/api/guided/${draft.id}`;
    for (const step of ['doc', 'style', 'hero', 'cast', 'mode', 'music']) {
      if (step !== 'doc') ({ draft, error } = await wing.call(`${route}/generate`, { step }));
      assert.ok(draft, error);
      const option = draft.steps?.[step]?.options?.[0]?.id;
      ({ draft, error } = await wing.call(`${route}/pick`, { step, option }));
      assert.ok(draft, error);
    }
    const made = await wing.call(`${route}/build`, {});
    assert.equal(made.status, 200, made.error);
    const dir = path.join(wing.gamesRoot, made.project.id);
    const { slots } = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8'));
    const { url } = slots.find(slot => slot.id === 'seal-hero');
    assert.match(url, picture);
    // Either way it is the picture they chose.
    const [shown, chosen] = [path.join('assets', path.basename(url)), path.join('design', 'hero.png')];
    assert.ok(fs.readFileSync(path.join(dir, shown)).equals(fs.readFileSync(path.join(dir, chosen))), build);
    const [asked] = wing.calls().filter(call => call.specification.includes('它就是游戏里的主角'));
    assert.match(asked.specification, /把 `design\/hero\.png` 复制进 `assets\/`/);
  }
});
