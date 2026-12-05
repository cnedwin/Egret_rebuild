// SPDX-License-Identifier: Apache-2.0
// The studio: Codex and Claude Code write a new game in a folder of their own, with the engine's documents, cards and
// examples, Wing's gameplay genes and the engine's types to read. Wing reads what they made, settles their art, checks
// the code and, with a browser, plays the game and sends them pictures of it. The genes they pick are offered to the
// creator, ranked by what the creator adopted and dismissed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { nextStepRequest, regenerateRequest, regenerationOf } from '../server/agent-orchestrator.mjs';
import { decodePngToRgba, encodeRgbaToPng } from '../server/atlas-baker.mjs';
import { geneCards } from '../server/codirector.mjs';
import { engineKnowledgeSection, readEngineCards } from '../server/engine-knowledge.mjs';
import { prepareStudioWorkspace, readStudioResult, settleStudioArt, STUDIO_DIR } from '../server/game-studio.mjs';
import { GENES, classifyGenres, geneCatalogMarkdown, rankGenes, readGeneChoice } from '../server/gameplay-genes.mjs';
import { createWingServer } from '../server/index.mjs';
import { describePlaytest, playtestGame } from '../server/playtest.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');
const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium';
const BRIEF = '在海湾里拾贝壳，退潮时贝壳露出来，涨潮前要回到岸上，收集图鉴';

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A PNG of `size` pixels a side: magenta around a blue middle. */
function magentaPicture(size = 8) {
  const rgba = Buffer.alloc(size * size * 4);
  for (let at = 0; at < size * size; at++) {
    const [x, y] = [at % size, Math.floor(at / size)];
    const inside = x > 1 && x < size - 2 && y > 1 && y < size - 2;
    rgba.set(inside ? [30, 120, 200, 255] : [255, 0, 255, 255], at * 4);
  }
  return encodeRgbaToPng(size, size, rgba);
}

/** A local agent at a path of its own that works in the folder it is given, and records each call. */
function studioAgent(t, name, env = {}) {
  const dir = tempDir(t, 'studio-agent');
  const script = path.join(wingDir, 'tests', 'fixtures', 'fake-agent.mjs');
  const log = path.join(dir, 'log.jsonl');
  const game = path.join(dir, 'game.json');
  fs.writeFileSync(
    game,
    JSON.stringify({ gameMjs: fs.readFileSync(path.join(wingDir, 'games', 'catch-the-moon', 'game.mjs'), 'utf8') })
  );
  const all = { FAKE_AGENT_MODE: 'game', FAKE_AGENT_LOG: log, FAKE_AGENT_GAME: game, ...env };
  let bin;
  if (process.platform === 'win32') {
    bin = path.join(dir, name + '.cmd');
    const sets = Object.entries(all).map(([key, value]) => `@set "${key}=${value}"\r\n`);
    fs.writeFileSync(bin, `${sets.join('')}@"${process.execPath}" "${script}" %*\r\n`);
  } else {
    bin = path.join(dir, name);
    const exports = Object.entries(all).map(([key, value]) => `${key}='${value}'`);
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
  return { bin, calls, pictures: path.join(dir, 'pictures') };
}

/** A workbench with its own home, the given AI settings and a copy of catch-the-moon. */
async function startWing(t, providers) {
  const home = tempDir(t, 'studio-home');
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  if (providers) fs.writeFileSync(path.join(home, 'providers.local.json'), JSON.stringify(providers));
  const gamesRoot = path.join(home, 'games');
  fs.cpSync(path.join(wingDir, 'games', 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'), { recursive: true });
  const app = await createWingServer({ gamesRoot, port: 0 });
  t.after(async () => {
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
  });
  const call = async (route, body) => {
    const res = await fetch(app.url + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, ...(await res.json()) };
  };
  return { app, call, gamesRoot };
}

test('the studio folder holds the task, the engine to read, the genes, the types and a starting entry', t => {
  const dir = tempDir(t, 'studio-folder');
  const reference = path.join(tempDir(t, 'studio-reference'), 'ref.png');
  fs.writeFileSync(reference, magentaPicture());
  const prepared = prepareStudioWorkspace({
    dir,
    mode: '2d',
    width: 450,
    height: 800,
    brief: '一个塔防游戏：在路口建炮塔守住城门',
    choicesPrompt: '创作者在新建时的选择（必须遵守）：\n- 竖屏',
    references: [reference]
  });
  const task = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
  assert.equal(fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8'), task);
  assert.equal(prepared.task, task);
  assert.match(task, /一个塔防游戏：在路口建炮塔守住城门/);
  assert.match(task, /on a stage 450×800/);
  assert.match(task, /What done means/);
  // A whole small game, built from a plan, with the systems its kind of game is made of and nothing laid on top.
  assert.match(task, /A whole game, small/);
  assert.match(task, /a strategy game needs its map, its turns, its economy, its people and its battles/);
  assert.match(task, /The game, and nothing laid on top/);
  assert.match(task, /Build an original game of that kind\. Take no names/);
  assert.match(task, /write `plan\.json` and reply PLANNED/);
  assert.match(task, /\.wing\/studio\/references\/reference-1\.png/);
  assert.ok(fs.existsSync(path.join(dir, STUDIO_DIR, 'references', 'reference-1.png')));
  assert.deepEqual(prepared.references, [path.join(dir, STUDIO_DIR, 'references', 'reference-1.png')]);

  // The engine: its guide, its documents, every card of the areas worth reading and complete games.
  const engine = path.join(dir, STUDIO_DIR, 'engine');
  for (const file of ['llms.txt', 'README.md', 'docs/play.md', 'examples/platformer.mjs']) {
    assert.ok(fs.existsSync(path.join(engine, file)), file);
  }
  const cards = readEngineCards();
  assert.ok(cards.length >= 50);
  for (const card of cards)
    assert.ok(fs.existsSync(path.join(engine, 'guide', 'cards', card.area, card.name)), card.id);
  // The recipe of a tower defence is named first.
  assert.match(
    fs.readFileSync(path.join(engine, 'README.md'), 'utf8'),
    /guide\/cards\/genre\/genre-tower-defence\.txt/
  );

  const genes = fs.readFileSync(path.join(dir, STUDIO_DIR, 'genes.md'), 'utf8');
  for (const gene of GENES) assert.match(genes, new RegExp('`' + gene.id + '`'));
  assert.match(fs.readFileSync(path.join(dir, 'types', 'egret7-wing.d.ts'), 'utf8'), /asset\(slotId: string\)/);
  assert.equal(fs.readFileSync(path.join(dir, 'src', 'main.ts'), 'utf8'), prepared.starter);
  assert.match(fs.readFileSync(path.join(dir, 'game.mjs'), 'utf8'), /import '\.\/src\/main\.ts'/);
  // A folder still holding the starting entry has no game in it.
  assert.match(readStudioResult(dir, { starter: prepared.starter }).problem, /still the starting entry/);
});

test('what an agent made is read from its folder, and its art settled once', async t => {
  const dir = tempDir(t, 'studio-art');
  const { starter } = prepareStudioWorkspace({ dir, brief: BRIEF });
  fs.writeFileSync(
    path.join(dir, 'src', 'main.ts'),
    "import { wingPlay } from '@egret/wing/runtime';\nimport { place } from './place.ts';\nawait wingPlay({ setup(game, wing) { place(game, wing.asset('fish')); } });\n"
  );
  fs.writeFileSync(path.join(dir, 'src', 'place.ts'), 'export function place(game, url) { return url; }\n');
  assert.match(readStudioResult(dir, { starter }).problem, /wing\.game\.json/);

  fs.writeFileSync(
    path.join(dir, 'assets', 'hero.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="4" height="4" onclick="x()"/></svg>'
  );
  fs.writeFileSync(
    path.join(dir, 'wing.game.json'),
    JSON.stringify({
      title: '海湾拾贝',
      genre: 'collecting',
      genes: [{ id: 'collection-book', why: '贝壳很多' }, 'precision-timing', { id: 'made-up' }],
      slots: [
        { id: 'hero', kind: 'sprite2d', file: 'assets/hero.svg' },
        { id: 'fish', kind: 'sprite2d', file: 'assets/fish.png', cutout: true },
        { id: 'escape', kind: 'sprite2d', file: '../outside.png' }
      ]
    })
  );
  fs.writeFileSync(path.join(dir, 'tables.json'), JSON.stringify({ shells: { label: '贝壳', rows: [] } }));
  const drawnDir = tempDir(t, 'studio-drawn');
  const drawn = path.join(drawnDir, 'exec-1.png');
  fs.writeFileSync(drawn, magentaPicture());

  const slots = await settleStudioArt(dir, { previewId: 'studio-abc', drawn: [drawn] });
  // The picture the agent drew and did not save takes the slot whose file is missing, without its magenta.
  const fish = decodePngToRgba(fs.readFileSync(path.join(dir, 'assets', 'fish.png')));
  assert.equal(fish.rgba[3], 0, 'the corner is transparent');
  assert.equal(fish.rgba[(4 * 8 + 4) * 4 + 3], 255, 'the middle stays');
  // An SVG keeps its shapes only.
  const svg = fs.readFileSync(path.join(dir, 'assets', 'hero.svg'), 'utf8');
  assert.doesNotMatch(svg, /script|onclick/);
  assert.deepEqual(
    slots.map(slot => [slot.id, slot.url]),
    [
      ['hero', '/games-live/studio-abc/assets/hero.svg'],
      ['fish', '/games-live/studio-abc/assets/fish.png'],
      ['escape', null]
    ]
  );
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8')).slots, slots);
  // Settled again, the cut picture is not cut twice and the drawn picture not used twice.
  const once = fs.readFileSync(path.join(dir, 'assets', 'fish.png'));
  await settleStudioArt(dir, { previewId: 'studio-abc', drawn: [drawn] });
  assert.deepEqual(fs.readFileSync(path.join(dir, 'assets', 'fish.png')), once);

  const { spec } = readStudioResult(dir, { starter });
  assert.equal(spec.title, '海湾拾贝');
  assert.equal(spec.mode, '2d');
  assert.equal(spec.genre, 'collecting');
  assert.deepEqual(
    spec.genes.map(gene => gene.id),
    ['collection-book', 'precision-timing']
  );
  assert.deepEqual(spec.tables, { shells: { label: '贝壳', rows: [] } });
  assert.match(spec.code, /place\(game, wing\.asset\('fish'\)\)/);
  assert.equal(spec.slots.find(slot => slot.id === 'escape').file, undefined);
});

test('genes are offered by how they fit the game and by what the creator adopted and dismissed', () => {
  assert.deepEqual(classifyGenres('一个塔防游戏，守住城门').slice(0, 1), ['tower-defence']);
  assert.deepEqual(readGeneChoice(['economy-loop', 'economy-loop', { id: 'nope' }]), [{ id: 'economy-loop', why: '' }]);

  const ranked = rankGenes({ picked: [{ id: 'quests', why: '渔村的人会托你找贝壳' }], genres: ['collecting'] });
  assert.equal(ranked[0].gene.id, 'quests');
  assert.equal(ranked[0].why, '渔村的人会托你找贝壳');
  assert.ok(ranked.every(({ gene }) => gene.id === 'quests' || gene.fits.includes('collecting')));
  // Adopted here or dismissed here, a gene is not offered again; two votes against it, it is offered nowhere.
  const left = rankGenes({
    genres: ['collecting'],
    adopted: ['collection-book'],
    dismissed: ['rarity-tiers'],
    votes: { achievements: -2, 'day-weather': 2 }
  }).map(({ gene }) => gene.id);
  assert.ok(!left.includes('collection-book') && !left.includes('rarity-tiers') && !left.includes('achievements'));
  assert.equal(left[0], 'day-weather');

  // No gene is offered to every game: a puzzle and a shooter are offered different ones.
  const puzzle = rankGenes({ genres: ['puzzle'] }).map(({ gene }) => gene.id);
  const shooter = rankGenes({ genres: ['shooter'] }).map(({ gene }) => gene.id);
  assert.ok(puzzle.includes('hints-undo') && !shooter.includes('hints-undo'));
  assert.ok(shooter.includes('graze') && !puzzle.includes('graze'));

  const cards = geneCards({
    project: { brief: BRIEF, genes: [{ id: 'collection-book', why: '贝壳很多' }], gameGenre: 'collecting' },
    tasteProfile: {}
  });
  assert.equal(cards.length, 2);
  assert.deepEqual(cards[0], {
    id: 'gene-collection-book',
    kind: 'gene',
    badge: '🧬 📖 玩法基因',
    title: '加入「图鉴收集」',
    reason: '贝壳很多',
    actionPrompt: GENES.find(gene => gene.id === 'collection-book').prompt,
    geneId: 'collection-book'
  });
  assert.match(geneCatalogMarkdown(), /Do NOT build them into the game/);
});

test('a model without file tools reads the recipe of its kind of game and the cards it says to read first', () => {
  const tower = engineKnowledgeSection({ brief: '一个塔防游戏' });
  assert.match(tower, /<egret_engine_guide>/);
  assert.match(tower, /<egret_engine_card id="genre-tower-defence">/);
  assert.ok((tower.match(/<egret_engine_card /g) || []).length > 1, 'the recipe brings its first cards');
  const none = engineKnowledgeSection({ brief: '一个没有任何类型词的东西' });
  assert.match(none, /<egret_engine_guide>/);
  assert.doesNotMatch(none, /<egret_engine_card /);
});

test('Codex writes a new game in a folder of its own, and the game keeps its modules, art and genes', async t => {
  // The pictures it draws lie outside the folder it works in.
  const agent = studioAgent(t, 'codex', { FAKE_AGENT_PICTURE_DIR: tempDir(t, 'studio-codex-pictures') });
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: agent.bin },
    studioReviewRounds: 0
  });
  const created = await wing.call('/api/projects/spark-create', { brief: BRIEF });
  assert.equal(created.status, 200, created.error);
  const [first] = agent.calls();
  assert.ok(first.args.includes('workspace-write'));
  assert.ok(!first.args.includes('--ephemeral'), 'the session is kept to be continued');
  assert.match(path.basename(first.cwd), /^studio-/);
  assert.match(first.specification, /What done means/);
  assert.match(first.specification, new RegExp(BRIEF));
  assert.match(first.specification, /## Built to grow/);
  assert.match(first.specification, /Then the first milestone\.\*\* The creator plays it/);
  // It planned the whole game first, then built its core alone, in the same session.
  const steps = agent.calls().slice(1);
  assert.deepEqual(
    steps.map(call => /^MILESTONE (\d) of (\d): (.+)\./.exec(call.specification)?.slice(1)),
    [['1', '2', '海湾与拾贝']]
  );
  assert.ok(steps[0].args.includes('resume') && steps[0].args.includes('thread-studio-1'));
  assert.match(steps[0].specification, /on the skeleton of the whole game/);
  assert.match(steps[0].specification, /This is the version the creator plays first/);

  const id = created.project.id;
  const dir = path.join(wing.gamesRoot, id);
  const main = fs.readFileSync(path.join(dir, 'src', 'main.ts'), 'utf8');
  assert.match(main, /'@egret\/wing\/runtime'/);
  assert.doesNotMatch(main, /milestone 2: the tide/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8')).milestones.length, 2);
  assert.equal(created.project.build, 'core');
  assert.deepEqual(created.project.plan, {
    kind: 'collecting',
    scale: '一片海湾、8 种贝壳、3 次涨潮',
    systems: [
      { name: '拾贝', what: '退潮时在沙滩上拾起贝壳' },
      { name: '潮汐', what: '涨潮前要回到岸上' }
    ],
    milestones: [
      { title: '海湾与拾贝', build: 'the bay and picking up shells', systems: ['拾贝'], done: true },
      { title: '潮汐与结局', build: 'the tide, the win and the loss', systems: ['潮汐'], done: false }
    ]
  });
  const told = (await wing.call(`/api/projects/${id}`)).chat.at(-1).text;
  assert.match(
    told,
    /- \*\*规模\*\*：一片海湾、8 种贝壳、3 次涨潮\n- \*\*系统\*\*：拾贝、潮汐\n- \*\*搭建步骤\*\*：①海湾与拾贝 ✅  ②潮汐与结局 ⏭\n- \*\*下一步\*\*：「潮汐与结局」/
  );

  // The next milestone waits on the co-director's desk, and building it is an edit of the game.
  const card = (await wing.call(`/api/projects/${id}`)).coDirectorCards[0];
  assert.deepEqual(
    { kind: card.kind, title: card.title, milestone: card.milestone, actionPrompt: card.actionPrompt },
    { kind: 'milestone', title: '搭建「潮汐与结局」', milestone: 1, actionPrompt: '继续搭建第 2 步：潮汐与结局' }
  );
  const grown = await wing.call(`/api/projects/${id}/iterate`, {
    prompt: card.actionPrompt,
    milestone: card.milestone
  });
  assert.equal(grown.status, 200, grown.error);
  const asked = agent.calls().at(-1);
  assert.match(asked.specification, /# Change this game in Egret Wing/);
  assert.match(asked.specification, /Build milestone 2 of 2 of plan\.json: 潮汐与结局\./);
  assert.match(asked.specification, /This is the last milestone/);
  assert.match(fs.readFileSync(path.join(dir, 'src', 'main.ts'), 'utf8'), /milestone 2: the tide/);
  assert.deepEqual(
    grown.project.plan.milestones.map(milestone => milestone.done),
    [true, true]
  );
  assert.match(
    grown.assistantMessage.text,
    /🧱 第 2 步「潮汐与结局」已搭建。\n- \*\*搭建步骤\*\*：①海湾与拾贝 ✅  ②潮汐与结局 ✅/
  );
  assert.ok(!grown.bundle.coDirectorCards.some(entry => entry.kind === 'milestone'));
  for (const gone of ['AGENTS.md', 'CLAUDE.md', STUDIO_DIR]) assert.ok(!fs.existsSync(path.join(dir, gone)), gone);
  assert.ok(!fs.readdirSync(path.dirname(dir)).some(name => name.startsWith('studio-')), 'no working folder is left');
  const fish = decodePngToRgba(fs.readFileSync(path.join(dir, 'assets', 'fish.png')));
  assert.equal(fish.rgba[3], 0);
  // The pictures it declared are served under the game's id; the slots its code uses without declaring them follow.
  const slots = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8')).slots;
  assert.deepEqual(
    slots.map(slot => [slot.id, slot.url]),
    [
      ['hero-art', `/games-live/${id}/assets/hero.svg`],
      ['fish', `/games-live/${id}/assets/fish.png`],
      ['full-moon-emblem', null],
      ['seal-hero', null]
    ]
  );
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'wing.project.json'), 'utf8'));
  assert.equal(meta.title, '海湾拾贝');
  assert.equal(meta.gameGenre, 'collecting');
  assert.deepEqual(
    meta.genes.map(gene => gene.id),
    ['collection-book', 'precision-timing']
  );
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'tables.json'), 'utf8')).shells.rows, [
    { id: 'conch', name: '海螺' }
  ]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'tuning.json'), 'utf8')).parameters[0].key, 'speed');

  // The genes it picked are offered on the right; a dismissed one leaves this game and counts against the gene.
  const bundle = await wing.call(`/api/projects/${id}`);
  const offered = bundle.coDirectorCards.filter(card => card.kind === 'gene').map(card => card.geneId);
  assert.deepEqual(offered, ['collection-book', 'precision-timing']);
  const dismissed = await wing.call('/api/memory/taste', {
    action: 'dismiss-card',
    projectId: id,
    title: '加入「图鉴收集」',
    geneId: 'collection-book'
  });
  assert.equal(dismissed.tasteProfile.geneVotes['collection-book'], -1);
  assert.ok(!(dismissed.tasteProfile.rejectedPatterns || []).some(r => r.summary === '加入「图鉴收集」'));
  const after = await wing.call(`/api/projects/${id}`);
  assert.ok(!after.coDirectorCards.some(card => card.geneId === 'collection-book'));
});

test('Claude Code writes in its folder with edits allowed, and an agent that writes nothing makes no game', async t => {
  // This one writes the game at once, without a plan: the game is taken as it is.
  const claude = studioAgent(t, 'claude', { FAKE_AGENT_PLAN: '0' });
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'claude',
    customCliPaths: { claude: claude.bin },
    studioReviewRounds: 0
  });
  const created = await wing.call('/api/projects/spark-create', { brief: BRIEF });
  assert.equal(created.status, 200, created.error);
  const [first] = claude.calls();
  assert.deepEqual(
    first.args.slice(first.args.indexOf('--permission-mode'), first.args.indexOf('--permission-mode') + 2),
    ['--permission-mode', 'acceptEdits']
  );
  assert.ok(['Read', 'Write', 'Edit'].every(tool => first.args.includes(tool)));
  assert.ok(!first.args.includes('Bash'));
  assert.equal(claude.calls().length, 1);
  assert.equal(created.project.plan, undefined);
  assert.equal(created.project.title, '海湾拾贝');

  const idle = studioAgent(t, 'codex', { FAKE_AGENT_STUDIO: 'idle' });
  const quiet = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: idle.bin },
    studioReviewRounds: 0
  });
  const refused = await quiet.call('/api/projects/spark-create', { brief: BRIEF });
  assert.equal(refused.status, 502);
  assert.equal(refused.code, 'AI_GENERATION_FAILED');
  assert.match(refused.attempts[0].detail, /没有写完游戏/);
  // Asked once more to finish, in the same session.
  const calls = idle.calls();
  assert.equal(calls.length, 2);
  assert.ok(calls[1].args.includes('resume') && calls[1].args.includes('thread-studio-1'));
  assert.deepEqual(fs.readdirSync(quiet.gamesRoot).sort(), ['catch-the-moon']);
});

test('Codex changes a copy of a game; Wing brings back what changed and says what it did, then makes it anew', async t => {
  const agent = studioAgent(t, 'codex');
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: agent.bin },
    studioReviewRounds: 0
  });
  const created = await wing.call('/api/projects/spark-create', { brief: BRIEF });
  assert.equal(created.status, 200, created.error);
  const id = created.project.id;
  const dir = path.join(wing.gamesRoot, id);
  // The creator fixed the speed by hand.
  await wing.call(`/api/projects/${id}/pins`, { key: 'speed', value: 3 });

  const edited = await wing.call(`/api/projects/${id}/iterate`, { prompt: '在岸边挂一盏灯笼' });
  assert.equal(edited.status, 200, edited.error);
  const call = agent.calls().at(-1);
  assert.ok(call.args.includes('workspace-write'));
  assert.match(path.basename(call.cwd), /^studio-/);
  assert.notEqual(call.cwd, dir, 'the agent works on a copy');
  assert.match(call.specification, /# Change this game in Egret Wing/);
  assert.match(call.specification, /在岸边挂一盏灯笼/);
  assert.match(call.specification, /Keep these values in `tuning\.json`: `speed`/);

  // What the agent changed is in the game; the rest is as it was, and no copy is left.
  assert.match(fs.readFileSync(path.join(dir, 'src', 'main.ts'), 'utf8'), /a lantern by the shore/);
  assert.ok(fs.existsSync(path.join(dir, 'assets', 'lantern.svg')));
  assert.ok(!fs.readdirSync(wing.gamesRoot).some(name => name.startsWith('studio-')));
  for (const gone of ['AGENTS.md', 'CLAUDE.md', STUDIO_DIR]) assert.ok(!fs.existsSync(path.join(dir, gone)), gone);
  const slots = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8')).slots;
  assert.deepEqual(
    slots.filter(slot => ['hero-art', 'lantern'].includes(slot.id)).map(slot => [slot.id, slot.url]),
    [
      ['hero-art', `/games-live/${id}/assets/hero.svg`],
      ['lantern', `/games-live/${id}/assets/lantern.svg`]
    ]
  );
  // The agent moved the pinned speed; the pin keeps it.
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'tuning.json'), 'utf8')).parameters[0].value, 3);
  assert.deepEqual(edited.protectedKeys, ['speed']);
  assert.deepEqual(
    edited.patchedFiles.map(file => file.file),
    ['src/main.ts', 'assets/lantern.svg', 'tuning.json']
  );
  assert.ok(edited.patchedFiles[0].addedLines >= 1);
  assert.equal(edited.project.revision, 2);
  // The reply is the agent's line about the change, then what Wing did, which the agent cannot report.
  const reply = edited.assistantMessage.text;
  assert.match(
    reply,
    /^在岸边挂了一盏会发光的灯笼\n\n- \*\*改动\*\*：本机 OpenAI Codex CLI在游戏的副本里改了 3 个文件/
  );
  assert.doesNotMatch(reply, /尚未应用|补丁/);

  // 「重新生成这个游戏」makes the game anew from its description and what the creator asked since.
  const again = await wing.call(`/api/projects/${id}/iterate`, { prompt: '重新生成这个游戏，节奏快一点' });
  assert.equal(again.status, 200, again.error);
  assert.equal(again.regenerated, true);
  const made = agent.calls().findLast(call => call.specification.includes('# Build this game in Egret Wing'));
  assert.ok(made, 'the new game was asked for');
  assert.match(made.specification, new RegExp(BRIEF));
  assert.match(made.specification, /创作者之后提过这些修改，新版本也要做到：\n- 在岸边挂一盏灯笼/);
  assert.match(made.specification, /这次重新生成时，创作者补充：节奏快一点/);
  assert.equal(again.project.id, id);
  assert.equal(again.project.title, '海湾拾贝');
  assert.equal(again.project.revision, 3);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'src', 'main.ts'), 'utf8'), /a lantern by the shore/);
  assert.ok(!fs.readdirSync(wing.gamesRoot).some(name => name.startsWith('studio-')));
  assert.match(again.assistantMessage.text, /按游戏最初的描述、你之后提过的 1 条修改、这次的补充从头写成/);
  assert.match(again.assistantMessage.text, /r2 留在修订历史里/);
  // Made anew as it was made at first: its core, with the rest to come.
  assert.match(again.assistantMessage.text, /- \*\*搭建步骤\*\*：①海湾与拾贝 ✅  ②潮汐与结局 ⏭/);
  assert.equal(again.project.plan.milestones.length, 2);
  // 「继续搭建」, in the creator's words, builds the next milestone.
  const next = await wing.call(`/api/projects/${id}/iterate`, { prompt: '继续搭建' });
  assert.equal(next.status, 200, next.error);
  assert.match(agent.calls().at(-1).specification, /Build milestone 2 of 2 of plan\.json/);
  assert.deepEqual(
    next.project.plan.milestones.map(milestone => milestone.done),
    [true, true]
  );
  // The project as it was is kept in a snapshot taken before.
  const { unzipSync, strFromU8 } = await import('fflate');
  const labels = fs
    .readdirSync(path.join(dir, '.wing', 'backups'))
    .map(name => unzipSync(fs.readFileSync(path.join(dir, '.wing', 'backups', name))))
    .map(files => JSON.parse(strFromU8(files['BACKUP_META.json'])).label);
  assert.ok(labels.includes('重新生成前'), labels.join(', '));
  const bundle = await wing.call(`/api/projects/${id}`);
  assert.deepEqual(
    bundle.revisions.map(revision => revision.revision),
    [1, 2, 3, 4]
  );
});

test('an agent that changes nothing makes no new version, and one not logged in is not asked again', async t => {
  const claude = studioAgent(t, 'claude', { FAKE_AGENT_STUDIO: 'signed-out' });
  const codex = studioAgent(t, 'codex');
  const wing = await startWing(t, {
    preferredBrain: 'auto',
    customCliPaths: { claude: claude.bin, codex: codex.bin },
    studioReviewRounds: 0
  });
  const created = await wing.call('/api/projects/spark-create', { brief: BRIEF });
  assert.equal(created.status, 200, created.error);
  assert.equal(claude.calls().length, 1);
  assert.match(created.project.notice, /Claude Code CLI：没有登录/);
  assert.match(created.project.notice, /接下来半小时，Wing 会先用其他 AI/);
  const id = created.project.id;

  // The edit goes to Codex without asking Claude Code again, and the creator is not told again.
  const edited = await wing.call(`/api/projects/${id}/iterate`, { prompt: '在岸边挂一盏灯笼' });
  assert.equal(edited.status, 200, edited.error);
  assert.equal(claude.calls().length, 1);
  assert.equal(edited.notice, undefined);
  assert.equal(edited.project.revision, 2);

  const idle = studioAgent(t, 'codex', { FAKE_AGENT_STUDIO: 'idle' });
  await wing.call('/api/byok', { customCliPaths: { claude: claude.bin, codex: idle.bin } });
  const same = await wing.call(`/api/projects/${id}/iterate`, { prompt: '灯笼再亮一点' });
  assert.equal(same.status, 200, same.error);
  assert.equal(same.project.revision, 2);
  assert.deepEqual(same.patchedFiles, []);
  assert.match(same.assistantMessage.text, /没有改动任何文件，所以没有生成新版本。它的回复：这个改动不需要修改文件/);
  // Saved settings asked Claude Code again.
  assert.equal(claude.calls().length, 2);
});

test('only a request for the whole game makes it anew', () => {
  const extra = prompt => regenerateRequest(prompt)?.extra;
  assert.equal(extra('重新生成这个游戏'), '');
  assert.equal(extra('把这个游戏重新生成一遍'), '');
  assert.equal(extra('重做一遍吧'), '');
  assert.equal(extra('推倒重来！加入天气'), '加入天气');
  assert.equal(extra('Regenerate the game. Make it harder'), 'Make it harder');
  for (const edit of ['重新生成主角的图片', '重写敌人的AI', '重新生成这个游戏的背景', '重新做个关卡']) {
    assert.equal(regenerateRequest(edit), null, edit);
  }
  // A request that points at something on the stage is an edit of it.
  assert.equal(regenerationOf({ prompt: '重新生成', selectedEntity: { id: 'hero' } }), null);
  assert.deepEqual(regenerationOf({ prompt: '重新生成' }), { extra: '' });
  // The next milestone is asked for in a few words; a request about something in particular is an edit.
  for (const next of ['继续搭建', '继续搭建第 2 步：潮汐', '做下一步', '下一步', '继续做', '搭建下一步吧']) {
    assert.ok(nextStepRequest(next), next);
  }
  for (const edit of ['继续做战斗的特效', '继续把战斗做难一点', '下一步要加天气吗']) {
    assert.ok(!nextStepRequest(edit), edit);
  }
});

test('a playtest keeps three pictures of a game played as a new player would', { skip }, async t => {
  const wing = await startWing(t);
  const { previewOrigin } = await wing.call('/api/bootstrap');
  const out = tempDir(t, 'playtest');
  const seen = await playtestGame({ url: `${previewOrigin}/stage.html?project=catch-the-moon`, outDir: out });
  assert.equal(seen.skipped, undefined);
  assert.equal(seen.bootError, '');
  assert.deepEqual(
    seen.shots.map(shot => path.basename(shot.file)),
    ['1-opening.png', '2-playing.png', '3-later.png']
  );
  for (const shot of seen.shots) assert.ok(fs.statSync(shot.file).size > 5000, shot.name);
  assert.ok(seen.fps > 0);
  // Catch the Moon is a game of timing: the player answers the moon, and the game says so in its events.
  assert.ok(seen.changed >= 0.01, 'the picture changes while it is played');
  assert.ok(
    seen.events.some(event => / (miss|hit|cue) /.test(event)),
    'the game answers the input'
  );
  assert.equal(typeof seen.state.phase, 'string');
  const told = describePlaytest(seen, { round: 1, names: ['a.png', 'b.png', 'c.png'] });
  assert.match(told, /PLAYTEST, round 1/);
  assert.match(told, /1\. a\.png: after about 1 second/);
  assert.match(told, /with DONE if nothing needs changing/);
  assert.match(told, /Its latest events: .*miss/);
});

test('Wing plays the game an agent wrote, sends it the pictures, and the agent fixes what it saw', {
  skip
}, async t => {
  const agent = studioAgent(t, 'codex', { FAKE_AGENT_STUDIO_FIX: '1' });
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: agent.bin },
    studioReviewRounds: 2
  });
  // The whole game at once, as the creator may pick in the new-game window.
  const created = await wing.call('/api/projects/spark-create', { brief: BRIEF, choices: { build: 'whole' } });
  assert.equal(created.status, 200, created.error);
  assert.equal(created.project.build, 'whole');
  assert.deepEqual(
    created.project.plan.milestones.map(milestone => milestone.done),
    [true, true]
  );
  // Between the two milestones Wing looked at the game, and the second milestone came with the pictures.
  const second = agent.calls().find(call => call.specification.startsWith('MILESTONE 2 of 2'));
  assert.match(second.specification, /HOW THE GAME LOOKS NOW\. Wing ran your game in a browser/);
  assert.equal(second.pictures.length, 3);
  for (const picture of second.pictures) assert.ok(picture.bytes > 5000, picture.file);
  const reviews = agent.calls().filter(call => call.specification.includes('PLAYTEST'));
  // The first review brings a change, so the game is played again; the second is answered DONE.
  assert.equal(reviews.length, 2);
  reviews.forEach((review, index) => {
    assert.match(review.specification, new RegExp(`PLAYTEST, round ${index + 1}`));
    assert.match(review.specification, /Frames per second/);
    assert.ok(review.args.includes('resume') && review.args.includes('thread-studio-1'));
    assert.equal(review.pictures.length, 3);
    for (const picture of review.pictures) assert.ok(picture.bytes > 5000, picture.file);
  });
  const dir = path.join(wing.gamesRoot, created.project.id);
  assert.match(fs.readFileSync(path.join(dir, 'src', 'main.ts'), 'utf8'), /\/\/ brighter sea/);
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'wing.project.json'), 'utf8'));
  assert.equal(meta.playtestRounds, 2);
  const bundle = await wing.call(`/api/projects/${created.project.id}`);
  assert.match(bundle.chat.at(-1).text, /试玩检查/);
});

test('Wing plays the changed copy of a game before it brings the change back, and says what it saw', {
  skip
}, async t => {
  const agent = studioAgent(t, 'codex');
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: agent.bin },
    studioReviewRounds: 1
  });
  const created = await wing.call('/api/projects/spark-create', { brief: BRIEF });
  assert.equal(created.status, 200, created.error);
  const edited = await wing.call(`/api/projects/${created.project.id}/iterate`, { prompt: '在岸边挂一盏灯笼' });
  assert.equal(edited.status, 200, edited.error);
  // The copy was played on the stage: the agent saw three pictures of it, and was asked about its change.
  const review = agent.calls().at(-1);
  assert.match(review.specification, /PLAYTEST, round 1/);
  assert.match(review.specification, /compare it with what the creator asked in AGENTS\.md/);
  assert.equal(review.pictures.length, 3);
  for (const picture of review.pictures) assert.ok(picture.bytes > 5000, picture.file);
  assert.match(edited.assistantMessage.text, /- \*\*试玩\*\*：Wing 在浏览器里试玩并截图 1 轮，最后一轮/);
  assert.ok(!fs.readdirSync(wing.gamesRoot).some(name => name.startsWith('studio-')));
});
