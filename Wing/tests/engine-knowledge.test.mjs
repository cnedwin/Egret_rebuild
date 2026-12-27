// SPDX-License-Identifier: Apache-2.0
// Wing's two views of the guide: files in a workspace and a bounded prompt for a model without file tools.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { loadCards, recommendPolish, searchGenre } from '../../tools/egret-guide.mjs';
import {
  engineKnowledgeSection,
  genreRecipesFor,
  packEngineKnowledge,
  readEngineCards,
  recipesFor,
  STUDIO_GUIDE_LIMIT,
  studioGuidance,
  writeEngineKnowledge
} from '../server/engine-knowledge.mjs';

function temporary(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-guide-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('Wing matches CLI triggers for every shared card in a checkout and a packaged copy', async t => {
  const cli = new Map(loadCards().map(card => [card.id, card.triggers]));
  const app = temporary(t);
  packEngineKnowledge(path.join(app, 'vendor', 'egret-knowledge'));
  fs.mkdirSync(path.join(app, 'server'));
  for (const name of ['engine-knowledge.mjs', 'mcp-server.mjs']) {
    fs.copyFileSync(path.resolve(import.meta.dirname, '../server', name), path.join(app, 'server', name));
  }
  const packed = await import(pathToFileURL(path.join(app, 'server', 'engine-knowledge.mjs')).href);
  const packedGuide = path.join(app, 'vendor', 'egret-knowledge', 'guide');
  assert.equal(JSON.parse(fs.readFileSync(path.join(packedGuide, 'cases.json'), 'utf8')).projects.length, 38);
  const workspace = temporary(t);
  const copy = packed.writeEngineKnowledge(workspace, { recipes: packed.recipesFor({ brief: '音游' }) });
  assert.deepEqual(copy.recipes, ['genre-rhythm']);
  assert.ok(copy.written.includes('guide/cases.json'));
  assert.ok(copy.written.some(name => name.startsWith('guide/cards/polish/')));
  assert.deepEqual(
    packed.studioGuidance({ brief: '音游' }).delivery.checks,
    studioGuidance({ brief: '音游' }).delivery.checks
  );
  const cards = readEngineCards();
  assert.ok(cards.length >= 50);
  assert.deepEqual(
    packed.readEngineCards().map(card => card.id),
    cards.map(card => card.id)
  );
  for (const card of [...cards, ...packed.readEngineCards()]) {
    assert.deepEqual(card.triggers, cli.get(card.id), card.id);
  }
  assert.equal(genreRecipesFor('塔防')[0].card.id, 'genre-tower-defence');
  assert.deepEqual(genreRecipesFor('npm test'), []);
  const genres = loadCards().filter(card => card.id.startsWith('genre-'));
  for (const brief of ['tower defense with waves', '音游', 'genre-action-3d', '一款经营放置游戏']) {
    const expected = searchGenre(genres, brief).map(row => row.card.id);
    assert.deepEqual(
      genreRecipesFor(brief).map(row => row.card.id),
      expected
    );
    assert.deepEqual(
      packed.genreRecipesFor(brief).map(row => row.card.id),
      expected
    );
  }
});

test('the recipes named to a game are of its kind, then those its words name, and none for 3D by a word alone', () => {
  const names = (brief, kinds, mode) => recipesFor({ brief, kinds, mode }).map(card => card.id);
  // Its kind counts over a word that comes first: 三国 had made a tower defence a strategy game.
  assert.deepEqual(names('三国题材的塔防', ['tower-defence']), ['genre-tower-defence', 'genre-tactics-strategy']);
  // Of the skeleton it starts from when its words say nothing.
  assert.deepEqual(names('一个人割一大片怪，打击感要强', [undefined, 'genre-survivors']), ['genre-survivors']);
  assert.deepEqual(names('一个人割一大片怪，打击感要强', []), []);
  assert.deepEqual(names('打击感要强', [], '3d'), ['genre-action-3d']);
  // Wing's own kinds go by other names in the guide.
  assert.deepEqual(names('', ['strategy']), ['genre-tactics-strategy']);
  assert.deepEqual(
    [names('', ['action']), names('', ['action'], '3d')],
    [['genre-side-scroller'], ['genre-action-3d']]
  );
  assert.deepEqual([names('', ['shooter']), names('', ['shooter'], '3d')], [[], ['genre-action-3d']]);
  assert.deepEqual(names('', ['driving']), ['genre-driving']);
  assert.deepEqual(names('', ['collecting', '没有这一类', '']), []);
  // The checks a game is sent go by the same, and an edit by the kind the game was saved with.
  assert.match(
    studioGuidance({ brief: '三国', genre: 'cards' }).prototype.text,
    /<egret_engine_card id="genre-match-cards">/
  );
  assert.doesNotMatch(studioGuidance({ brief: '打击感要强' }).prototype.text, /genre-action-3d/);
});

test('Wing rewrites the selected release guide to files supplied for each mode or to the release online', t => {
  const dir = temporary(t);
  const manifest = JSON.parse(fs.readFileSync(new URL('../vendor/studio-engine.json', import.meta.url), 'utf8'));
  assert.match(manifest.sourceCommit, /^[0-9a-f]{40}$/);
  const base = 'https://github.com/cnedwin/Egret_rebuild/blob/' + manifest.sourceCommit + '/';
  for (const mode of ['2d', '3d']) {
    const workspace = path.join(dir, mode);
    const { written } = writeEngineKnowledge(workspace, { mode });
    const text = fs.readFileSync(path.join(workspace, 'llms.txt'), 'utf8');
    const links = [...text.matchAll(/\]\(([^)\s]+)\)/g)].map(match => match[1]);
    assert.ok(links.includes('docs/play.md'));
    assert.ok(links.includes('examples/platformer.mjs'));
    assert.ok(links.includes('guide/cards/game/first-playable-world.txt'));
    for (const link of links.filter(link => !link.startsWith('https:'))) {
      const [file] = link.split('#');
      assert.ok(written.includes(file), link);
      assert.ok(fs.statSync(path.join(workspace, file)).isFile(), link);
    }
    for (const page of ['DOCUMENTATION.md', 'DOCUMENTATION.zh-CN.md']) {
      assert.ok(links.includes(base + page), mode + ' ' + page);
    }
    for (const link of links.filter(link => link.startsWith('https://github.com/cnedwin/Egret_rebuild/blob/'))) {
      assert.ok(link.startsWith(base), link);
    }
  }
});

test('relative online-only pages in older guides resolve to the exact bundle version', t => {
  const dir = temporary(t);
  const bundle = path.join(dir, 'egret2d');
  fs.mkdirSync(bundle);
  fs.writeFileSync(path.join(bundle, 'package.json'), JSON.stringify({ version: '7.2.3' }));
  fs.writeFileSync(path.join(bundle, 'llms.txt'), '[docs](DOCUMENTATION.md#start)');
  const workspace = path.join(dir, 'workspace');
  writeEngineKnowledge(workspace, { engineDir: dir });
  assert.equal(
    fs.readFileSync(path.join(workspace, 'llms.txt'), 'utf8'),
    '[docs](https://github.com/cnedwin/Egret_rebuild/blob/v7.2.3/DOCUMENTATION.md#start)'
  );
});

test('Wing keeps pinned online links, anchors and external links when only some documents are available', t => {
  const dir = temporary(t);
  const bundle = path.join(dir, 'egret2d');
  fs.mkdirSync(bundle);
  const base = 'https://github.com/cnedwin/Egret_rebuild/blob/' + 'a'.repeat(40) + '/';
  const remote = '[more](' + base + 'DOCUMENTATION.md#start) [site](https://example.org/page#start)';
  const text = '[play](' + base + 'knowledge-base/en/docs/play.md#start) ' + remote;
  fs.writeFileSync(path.join(bundle, 'llms.txt'), text);
  const workspace = path.join(dir, 'workspace');
  writeEngineKnowledge(workspace, { engineDir: dir });
  assert.equal(fs.readFileSync(path.join(workspace, 'llms.txt'), 'utf8'), '[play](docs/play.md#start) ' + remote);
  writeEngineKnowledge(workspace, { engineDir: dir, root: null });
  assert.equal(fs.readFileSync(path.join(workspace, 'llms.txt'), 'utf8'), text);
  assert.equal(fs.readFileSync(path.join(bundle, 'llms.txt'), 'utf8'), text);
});

test('Wing limits the whole section in characters and keeps a complete recipe before the long guide', () => {
  const brief = '一个塔防游戏';
  const small = engineKnowledgeSection({ brief, budget: 2500 });
  assert.ok(small.length <= 2500);
  assert.match(small, /<egret_engine_card id="genre-tower-defence">[\s\S]*Done means[\s\S]*<\/egret_engine_card>/);
  const full = engineKnowledgeSection({ brief });
  assert.match(full, /<egret_engine_guide>/);
  for (const section of [full, engineKnowledgeSection({ budget: 4000 })]) {
    assert.match(section, /standard Studio build omits @egret\/engine\/display/);
  }
  assert.ok(full.length <= 64000);
  assert.equal(engineKnowledgeSection({ brief, budget: full.length }), full);
  for (const budget of [0, 1, 120, 1000, 2500, 40000, full.length - 1]) {
    for (const request of [brief, '']) {
      const result = engineKnowledgeSection({ brief: request, budget });
      assert.ok(result.length <= budget, String(budget));
      for (const tag of ['guide', 'card']) {
        assert.equal(result.split('<egret_engine_' + tag).length, result.split('</egret_engine_' + tag + '>').length);
      }
      if (!result.includes('<egret_engine_card ')) assert.doesNotMatch(result, /CARDS OF THE ENGINE GUIDE/);
    }
  }
});

test('the same phase and genre select complete replay checks in every bounded production excerpt', () => {
  const cards = loadCards();
  for (const recipe of cards.filter(card => card.id.startsWith('genre-'))) {
    for (const mode of ['2d', '3d']) {
      const guidance = studioGuidance({ genre: recipe.id, mode });
      for (const [phase, { text, checks }] of Object.entries(guidance)) {
        assert.ok(text.length <= STUDIO_GUIDE_LIMIT, recipe.id);
        assert.match(text, mode === '3d' ? /game\.box\(/ : /game\.keys\.pressed\(/);
        assert.match(text, /missing evidence unverified/);
        const expected = [recipe, ...recommendPolish(cards, { genre: recipe.id, phase })];
        assert.deepEqual(
          checks.map(check => check.id),
          expected.map(card => card.id)
        );
        for (const { id, replay } of checks) {
          assert.ok(text.includes('<egret_engine_card id="' + id + '">'));
          assert.ok(text.includes('**Replay.** ' + replay));
        }
      }
    }
  }
  assert.deepEqual(studioGuidance({ brief: 'a game' }).prototype.checks, []);
  const edit = studioGuidance({ brief: '做个塔防游戏', request: '击败首领同时升级' });
  assert.equal(edit.content.checks[1].id, 'polish-boss-offer');
  assert.doesNotMatch(edit.prototype.text, /polish-boss-offer/);
});

test('production guidance uses the selected engine, even with only a short older guide', t => {
  const engineDir = temporary(t);
  assert.equal(studioGuidance({ engineDir }).prototype.text, '');
  const release = path.join(engineDir, 'egret2d');
  fs.mkdirSync(release);
  fs.writeFileSync(path.join(release, 'llms.txt'), 'Release rules\n\n' + 'Extra details '.repeat(4000));
  const { text } = studioGuidance({ engineDir }).content;
  assert.match(text, /Release rules/);
  assert.doesNotMatch(text, /Extra details/);
});

test('a specific editing request gets at most one whole task card from the guide with its version caution', t => {
  const engineDir = temporary(t);
  const bundle = path.join(engineDir, 'egret3d');
  fs.mkdirSync(bundle);
  fs.writeFileSync(path.join(bundle, 'llms.txt'), 'Older engine API');
  fs.writeFileSync(path.join(engineDir, 'engine.json'), '{"version":"7.2.1"}');
  const request = 'Wing Android app.qualityStats';
  const { text } = studioGuidance({ request, mode: '3d', engineDir }).content;
  assert.match(text, /<egret_task_card id="automatic-quality">[\s\S]*7\.2\.1[\s\S]*Check the selected build/);
  assert.ok(text.includes('**Replay.**') && text.endsWith('</egret_task_card>'));
  assert.ok(text.length <= STUDIO_GUIDE_LIMIT);
  assert.doesNotMatch(studioGuidance({ request, mode: '2d', engineDir }).content.text, /egret_task_card/);
});

test('automatic character direction reaches creation and editing without crossing the 2D and 3D runtimes', () => {
  for (const opts of [
    { brief: '小狐狸边跑边招手，脚底不要滑' },
    { request: '让我跑步时也能抬头、眨眼和换装' },
    { request: '保留当前主角并播放已有的受击动作。' },
    { brief: '动作游戏', animation: 'bones' }
  ]) {
    for (const { text } of Object.values(studioGuidance({ ...opts, mode: '2d' }))) {
      assert.match(text, /<egret_task_card id="wing-bones">/);
      assert.match(text, /wing\.setAnimationLayers/);
      assert.match(text, /pivot.*prop/);
      assert.match(text, /view=review&clip=attack&bone=arm/);
      assert.match(text, /rule ticks.*1\/60 s.*replay/i);
      assert.ok(text.length <= STUDIO_GUIDE_LIMIT);
    }
  }
  for (const options of [
    { brief: '主角使用 GLB 自带的跑步动作' },
    { request: '调整 3D 人物跑步动作' },
    { request: '3D 模型 hero-moyu 走动中要起跳再做空中转身，按当前资产设计。' }
  ]) {
    for (const { text } of Object.values(studioGuidance({ ...options, mode: '3d' }))) {
      assert.match(text, /wing\.slot3d/);
      assert.match(text, /<egret_task_card id="model-in-code">/);
      assert.match(text, /rule ticks.*1\/60 s.*replay/i);
      assert.doesNotMatch(text, /id="wing-bones"/);
      assert.ok(text.length <= STUDIO_GUIDE_LIMIT);
    }
  }
  for (const opts of [
    { brief: '静态图标轻轻放大' },
    { mode: '3d', request: '骨骼动画' },
    { brief: '白鹭龙骨', animation: 'frames' },
    { brief: '白鹭龙骨', animation: 'spine' },
    { request: '不用龙骨，给按钮一个回弹' }
  ])
    assert.doesNotMatch(studioGuidance(opts).content.text, /id="wing-bones"/);
});

test('an edit about delivery or APIs wins over incidental actor cues and the original brief', () => {
  for (const [request, mode, expected] of [
    ['Wing 角色眨眼换装后怎么导出 Android APK', '2d', 'wing-mobile-runtime'],
    ['白鹭5 迁移已有 Spine 游戏', '2d', 'migrate-web'],
    ['Wing 调整角色眨眼换装的配表', '2d', 'wing-balance-tables'],
    ['app.qualityStats for 3D character animation', '3d', 'automatic-quality'],
    ['边跑边招手', '3d', 'model-in-code'],
    ['主角动作片段', '3d', 'model-in-code']
  ]) {
    for (const { text } of Object.values(studioGuidance({ brief: '主角眨眼换装', request, mode }))) {
      assert.deepEqual(
        [...text.matchAll(/<egret_task_card id="([^"]+)">/g)].map(m => m[1]),
        [expected],
        request
      );
      assert.ok(text.length <= STUDIO_GUIDE_LIMIT);
      if (expected !== 'model-in-code') assert.doesNotMatch(text, /Compare anticipation|1\/60 s/);
    }
  }
});

test('a declined rig and unrelated edits do not inherit a creative brief’s character task', () => {
  for (const request of [
    '不要使用龙骨，主角边跑边招手',
    '不想用龙骨，给角色画个头像',
    '不能使用骨骼动画，主角边跑边挥手',
    '禁用白鹭龙骨，主角眨眼',
    '不要用龙骨，保留旧 Spine',
    '不采用龙骨，移除 wing.setSkin 调用',
    '更新背包按钮',
    'Do not use rigging for the waving hero'
  ]) {
    for (const mode of ['2d', '3d']) {
      const { text } = studioGuidance({ brief: '给小狐狸做骨骼动画', request, mode }).content;
      assert.doesNotMatch(text, /<egret_task_card id="(?:wing-bones|model-in-code)">/, request);
    }
  }
});

test('a 3D model edit can find slot APIs even for a prop that has no authored animations', () => {
  const { text } = studioGuidance({ mode: '3d', request: '3D 模型 city-belltower 需要在整点敲钟。' }).content;
  assert.match(text, /models\.guide\.json/);
  assert.match(text, /wing\.slot3d/);
  assert.match(text, /wing\.act/);
  assert.doesNotMatch(text, /wing-bones/);
  assert.ok(text.length <= STUDIO_GUIDE_LIMIT);
});

test('an edit that asks a 3D game for better looks gets the modelling card, and displaces no other', () => {
  const cardOf = ({ text }) => /<egret_task_card id="([^"]+)"/.exec(text)?.[1] ?? '';
  const edits = {
    '3d': {
      'model-in-code': [
        '让主角更精细一些',
        '把马车做得更真实',
        '怪物再好看一点',
        '房子看起来太粗糙了，细节多一些',
        '角色太丑了，重新做一个',
        '这辆车像积木，做精致点',
        '把主角的模型做得更逼真',
        'Make the hero finer',
        'make the car more realistic',
        'The trees should be better looking',
        'Make the boat look better',
        '城堡的效果再真实一点',
        'the rain barrel needs more detail',
        'The dragon looks too simple, give it more detail',
        // Two that the words for motion and for imported models have always selected it by.
        '让主角的挥剑动作更真实',
        '导入的 glb 模型动作不播放'
      ],
      'sdf-tails-and-thin-parts': ['createSdfSweep 的尾巴怎么弯'],
      // What is no model, or no matter of looks, selects nothing, as before.
      '': [
        '让开始按钮更好看',
        'Make the menu look better on a phone',
        '主角跑得更快一点',
        '把画面调亮一点，阴影再柔和些',
        '水面做得更真实',
        '把难度调得更真实',
        '让战斗手感更真实',
        '金币音效更真实一点',
        '剧情更精细一些，对话写得更细致一点',
        '关卡设计更精细',
        '物理效果真实一点',
        '下雨的效果做得更真实',
        '把标题改得更好看',
        'make the story more detailed',
        'make the physics more realistic',
        'make the enemy AI more realistic',
        'the tutorial needs more detail',
        'make the leaderboard nicer',
        'make the explosion look better',
        'add more detailed rules'
      ]
    },
    '2d': {
      'wing-bones': ['让主角挥手更自然'],
      '': ['让主角更精细一些', 'Make the hero look better', '背景画得更真实']
    }
  };
  for (const [mode, cards] of Object.entries(edits))
    for (const [card, requests] of Object.entries(cards))
      for (const request of requests)
        for (const phase of Object.values(studioGuidance({ request, brief: '在海岛上探险', mode })))
          assert.equal(cardOf(phase), card, `${mode}: ${request}`);

  // The words of a brief are of the whole game, and select what they did.
  const briefs = {
    '3d': {
      'model-in-code': ['第三人称打怪，主角挥剑'],
      '': [
        '一款写实的三国战略游戏，城池和武将都要精细',
        'A realistic kart racer with better looking cars than an arcade',
        '在海上开船送信，画面要好看',
        '一个安静的钓鱼小岛，风格真实'
      ]
    },
    '2d': {
      'wing-bones': ['主角是一只会挥手的狐狸'],
      '': ['精致的像素风平台跳跃', '塔防，画面要好看', 'A realistic card game about poets', '消除游戏，糖果更真实']
    }
  };
  for (const [mode, cards] of Object.entries(briefs))
    for (const [card, texts] of Object.entries(cards))
      for (const brief of texts)
        assert.equal(cardOf(studioGuidance({ brief, mode }).content), card, `${mode}: ${brief}`);

  // Beside the recipe and the checks of a game's genre there is no room for the card, so it is only named after them.
  for (const brief of ['一款 3D 卡丁车竞速游戏', '写实的三国战略游戏', '3D 塔防'])
    for (const phase of ['prototype', 'content', 'delivery']) {
      const plain = studioGuidance({ brief, request: '把马车开快', mode: '3d' })[phase];
      const asked = studioGuidance({ brief, request: '把马车做得更真实', mode: '3d' })[phase];
      assert.ok(asked.text.startsWith(plain.text), brief);
      assert.match(asked.text.slice(plain.text.length), /^\n\nFor the look of a model read .*model-in-code\.txt/);
      assert.deepEqual(asked.checks, plain.checks);
      assert.ok(asked.text.length <= STUDIO_GUIDE_LIMIT);
    }
});

test("the engine's README of a 3D game sends no agent to tools that are not in its folder", t => {
  const dir = temporary(t);
  writeEngineKnowledge(dir, { mode: '3d', brief: '在海岛上探险' });
  const readme = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
  assert.match(readme, /`examples\/models`, `tools\/model-preview\.mjs` and `tools\/bake-models\.mjs`.*are not here/);
  assert.match(readme, /Your task's section on art says .* how to look at one while you work/);
  assert.match(readme, /a newer engine or an optional module/);
  for (const name of ['examples/models', 'tools/model-preview.mjs', 'tools/bake-models.mjs'])
    assert.equal(fs.existsSync(path.join(dir, name)), false, name);
});
