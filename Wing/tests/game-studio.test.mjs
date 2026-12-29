// SPDX-License-Identifier: Apache-2.0
// The studio: Codex and Claude Code write a new game in a folder of their own, with the engine's documents, cards and
// examples, Wing's gameplay genes and the engine's types to read. Wing reads what they made, settles their art, checks
// the code and, with a browser, plays the game and sends them pictures of it. The genes they pick are offered to the
// creator, ranked by what the creator adopted and dismissed.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { WorkspaceManager } from '../server/workspace-manager.mjs';
import test from 'node:test';
import { decodePngToRgba, encodeRgbaToPng } from '../server/atlas-baker.mjs';
import { geneCards } from '../server/codirector.mjs';
import { engineKnowledgeSection, readEngineCards, writeEngineKnowledge } from '../server/engine-knowledge.mjs';
import { EngineVersions, engineVersions, useEngineVersions } from '../server/engine-versions.mjs';
import {
  appendJournal,
  applyStudioEdit,
  boundJournal,
  briefNumbers,
  FIRST_PLAY_CHECKS,
  creationGenres,
  copyTemplateExample,
  editRoadmap,
  ensureJournal,
  JOURNAL_FILE,
  journalLine,
  laterSystems,
  milestonePrompt,
  planCheckProblems,
  prepareStudioEdit,
  prepareStudioWorkspace,
  readStudioPlan,
  readStudioResult,
  remainingTime,
  runStudio,
  scaleProblems,
  settleStudioArt,
  skeletonFor,
  slotProblems,
  stripByteOrderMarks,
  STOP_WHAT_YOU_START,
  USE_THE_LENT_BROWSER,
  studioEditTask,
  studioTask,
  STUDIO_DIR,
  STUDIO_MAX_MILESTONES,
  putByUnreadable,
  UNREAD_DIR
} from '../server/game-studio.mjs';
import { gameTestFiles } from '../server/game-tests.mjs';
import { modelBudgets, moveFolder } from '../server/agent-orchestrator.mjs';
import { nextStepRequest, regenerateRequest, regenerationOf, stepWords } from '../server/creator-requests.mjs';
import {
  GENES,
  GENRES,
  classifyGenres,
  geneCatalogMarkdown,
  genreId,
  rankGenes,
  readGeneChoice
} from '../server/gameplay-genes.mjs';
import { createWingServer } from '../server/index.mjs';
import { MODEL_ROLE_BUDGETS } from '../server/model-check.mjs';
import { ENGINE_DECLARATIONS } from '../server/ts-modular.mjs';
import { reconcileSlots, slotCalls } from '../server/play-preview.mjs';
import {
  captureComposition,
  checkSystems,
  describePlaytest,
  endedState,
  playtestGame,
  reviewComposition,
  promisesLater,
  settingButton,
  stateSeries,
  thumbnailOf
} from '../server/playtest.mjs';
import { compileParametricModel } from '../server/parametric-model.mjs';
import { glbClipNames, withoutRetiredSettings } from '../server/multimodal-byok.mjs';
import {
  DESIGN_CHINESE_FILE,
  designedArt,
  designProblems,
  designSummary,
  undrawnArt,
  undrawnArtPrompt
} from '../server/game-design.mjs';
import {
  artLine,
  designLine,
  modelMadeLine,
  cloudModelsNote,
  modelSlotsLine,
  planLines,
  planRecord,
  playtestLine,
  selfPlayLine,
  studioProjectLine,
  wantsRig
} from '../server/studio-replies.mjs';
import {
  createPlaneGeometry3D,
  createSphereGeometry3D,
  createStandardMaterial3D,
  exportGlb3D,
  Mesh3D
} from '../vendor/egret3d/egret3d.mjs';
import { changeDocument } from './model-lod-fixture.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The commit records and engine versions these tests write go to a Wing home of their own, removed at the end.
const wingHome = isolateWingHome();

const wingDir = path.resolve(import.meta.dirname, '..');
// Early single-file Wing games, kept as fixtures of a project to work on and of a game an agent writes.
const fixtureGames = path.join(wingDir, 'tests', 'fixtures', 'games');
const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium';
const BRIEF = '在海湾里拾贝壳，退潮时贝壳露出来，涨潮前要回到岸上，收集图鉴';

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A picture an agent was shown, by its name: a large one is shown as a small JPEG of it (`pictureForAgent`). */
function shownName(file) {
  return path.basename(file).replace(/\.(?:png|jpg)$/i, '');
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
    JSON.stringify({ gameMjs: fs.readFileSync(path.join(fixtureGames, 'catch-the-moon', 'game.mjs'), 'utf8') })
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
  // Inside the file's own Wing home, so that records a closed workbench still finishes writing go with it at the end.
  const home = fs.mkdtempSync(path.join(wingHome, 'studio-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  if (providers) fs.writeFileSync(path.join(home, 'providers.local.json'), JSON.stringify(providers));
  const gamesRoot = path.join(home, 'games');
  fs.cpSync(path.join(fixtureGames, 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'), { recursive: true });
  const app = await createWingServer({ gamesRoot, port: 0 });
  t.after(async () => {
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
    // Removed again once the workbench is closed: what it wrote while closing goes with it.
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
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

test('local agents receive skeletal calls and actual character names without any binary assets in the guide', async t => {
  const dir = tempDir(t, 'studio-bones');
  const copy = tempDir(t, 'studio-bones-copy');
  const { expressionFixture } = await import('./retro-expression-fixture.mjs');
  const { slot, files } = expressionFixture('studio-bones');
  const guide = folder =>
    JSON.parse(fs.readFileSync(path.join(folder, STUDIO_DIR, 'engine', 'bones.guide.json'), 'utf8'));
  const { task } = prepareStudioWorkspace({ dir, brief: 'animate an actor' });
  assert.match(task, /bones\.guide\.json/);
  assert.equal(guide(dir).schema, 'egret.bones.guide/1');
  assert.equal(Object.keys(guide(dir).api).length, 9);
  for (const [file, bytes] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), bytes);
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [slot] }));
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id: 'studio-bones', mode: '2d', revision: 1 })
  );
  await prepareStudioEdit({
    dir: copy,
    source: dir,
    previewId: 'bones-copy',
    projectId: 'studio-bones',
    request: 'smile',
    slots: [slot]
  });
  const { readRetroMotionSource, readRetroRig } = await import('../server/retro-project.mjs');
  const project = { id: 'studio-bones', dir };
  const metadata = readRetroMotionSource(project, slot.id);
  assert.equal(Object.hasOwn(metadata, 'pages'), false);
  assert.equal(metadata.validatedRig.bones.length, 5);
  const full = readRetroRig(project, slot.id);
  assert.match(full.pages['face.png'], /^data:image\/png/);
  assert.equal(full.version, metadata.version);
  const catalog = guide(copy);
  assert.equal(catalog.characters[0].version, metadata.version);
  const png = path.join(dir, 'assets', 'face.png');
  const bytes = fs.readFileSync(png);
  bytes.writeUInt32BE(24, 16);
  fs.writeFileSync(png, bytes);
  assert.throws(() => readRetroMotionSource(project, slot.id), /尺寸/);
  assert.equal(catalog.characters[0].slotId, 'face');
  assert.match(catalog.characters[0].examples.slot2d, /"face"/);
  assert.match(catalog.characters[0].examples.setAnimationLayers, /"idle".*"head"/);
  assert.deepEqual(catalog.characters[0].expressions, ['blink', 'smile']);
  assert.doesNotMatch(JSON.stringify(catalog), /data:image|projectKey|pageUrls|games-live/);
});

test('local agents receive selected 3D clip and skin declarations, separate from 2D rigs and guessed actions', async t => {
  const dir = tempDir(t, 'studio-models');
  const copy = tempDir(t, 'studio-models-copy');
  const guide = folder =>
    JSON.parse(fs.readFileSync(path.join(folder, STUDIO_DIR, 'engine', 'models.guide.json'), 'utf8'));
  const { task } = prepareStudioWorkspace({ dir, mode: '3d', brief: 'animate a character' });
  assert.match(task, /models\.guide\.json/);
  assert.doesNotMatch(task, /bones\.guide\.json/);
  const start = guide(dir);
  assert.equal(start.schema, 'egret.models.guide/1');
  assert.deepEqual(start.models, []);
  assert.match(start.api.slot3d, /wing\.slot3d/);
  assert.match(start.api.act, /wing\.act/);
  assert.match(start.api.direct, /AnimationMixer3D/);
  assert.match(start.api.direct, /types\/egret\/egret3d\.d\.ts/);

  const animated = glbWithClips(['Armature|落地', 'Duck', undefined]);
  const rig = JSON.parse(animated.subarray(20, 20 + animated.readUInt32LE(12)));
  rig.buffers[0].uri = 'https://example.invalid/private.bin';
  rig.nodes[0].skin = 0;
  rig.nodes.push({ name: 'elbow' });
  rig.skins = [{ joints: [rig.nodes.length - 1] }];
  delete rig.animations;
  const unweighted = JSON.stringify(rig);
  const { attributes } = rig.meshes[rig.nodes[0].mesh].primitives[0];
  const count = rig.accessors[attributes.POSITION].count;
  attributes.JOINTS_0 = rig.accessors.push({ componentType: 5121, count, type: 'VEC4' }) - 1;
  attributes.WEIGHTS_0 = rig.accessors.push({ componentType: 5126, count, type: 'VEC4' }) - 1;
  const corrupt = Buffer.from(animated);
  corrupt.writeUInt32LE(0xffffffff, 12);
  for (const [file, bytes] of Object.entries({
    'bird 1.glb': animated,
    'statue.glb': glbWithClips(),
    'rig.gltf': JSON.stringify(rig),
    'unweighted.gltf': unweighted,
    'bad-track.gltf': JSON.stringify({
      ...rig,
      animations: [{ name: 'invented', channels: [{ sampler: 3 }], samplers: [{}] }]
    }),
    'many.glb': glbWithClips(['x'.repeat(5000), ...Array.from({ length: 65 }, (_, i) => 'move-' + i)]),
    'broken.glb': corrupt,
    'oversize.gltf': JSON.stringify(rig) + ' '.repeat(2 * 1024 * 1024),
    'unselected.glb': glbWithClips(['secret-action'])
  }))
    fs.writeFileSync(path.join(dir, 'assets', file), bytes);
  const slots = [
    {
      id: 'bird',
      kind: 'model3d',
      url: 'assets/statue.glb',
      glbUrl: '/games-live/models/assets/bird%201.glb?v=1',
      clips: ['invented']
    },
    { id: 'statue', kind: 'model3d', url: './assets/statue.glb', rigBody: 'humanoid', clips: ['invented'] },
    { id: 'rig', kind: 'model3d', url: 'assets/rig.gltf' },
    { id: 'empty', kind: 'model3d', url: 'assets/preview.png' },
    { id: 'other', kind: 'model3d', glbUrl: '/games-live/foreign/assets/unselected.glb' },
    { id: 'remote', kind: 'model3d', url: 'https://example.invalid/unselected.glb' },
    { id: 'escape', kind: 'model3d', url: './assets/%2e%2e/assets/unselected.glb' },
    { id: 'broken', kind: 'model3d', url: 'assets/broken.glb' },
    { id: 'oversize', kind: 'model3d', url: 'assets/oversize.gltf' },
    { id: 'unweighted', kind: 'model3d', url: 'assets/unweighted.gltf' },
    { id: 'bad-track', kind: 'model3d', url: 'assets/bad-track.gltf' },
    { id: 'picture', kind: 'sprite2d', url: 'assets/unselected.glb' },
    ...Array.from({ length: 10 }, (_, i) => ({ id: 'future-' + i, kind: 'model3d', url: null })),
    { id: 'many', kind: 'model3d', url: 'assets/many.glb' }
  ];
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots }));
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id: 'models', mode: '3d', revision: 1 }));
  const edit = await prepareStudioEdit({
    dir: copy,
    source: dir,
    previewId: 'models-copy',
    projectId: 'models',
    mode: '3d',
    request: 'add an action',
    slots
  });
  assert.match(edit.task, /models\.guide\.json/);
  const catalog = guide(copy);
  const models = Object.fromEntries(catalog.models.map(m => [m.slotId, m]));
  assert.deepEqual(models.bird, {
    slotId: 'bird',
    status: 'clips',
    clipCount: 3,
    clips: ['Armature|落地', 'Duck'],
    unnamedClips: 1,
    omittedNames: 0,
    skinCount: 0,
    jointCount: 0,
    skinnedNodes: 0
  });
  assert.equal(models.statue.status, 'no-clips');
  assert.equal(models.statue.skinCount, 0);
  assert.equal(models.rig.status, 'no-clips');
  assert.equal(models.rig.skinCount, 1);
  assert.equal(models.rig.jointCount, 1);
  assert.equal(models.rig.skinnedNodes, 1);
  assert.equal(models.unweighted.skinCount, 1);
  assert.equal(models.unweighted.skinnedNodes, 0);
  assert.equal(models.many.clipCount, 66);
  assert.equal(models.many.clips.length, 64);
  assert.equal(models.many.clips[0], 'move-0');
  assert.equal(models.many.omittedNames, 2);
  assert.equal(catalog.omittedModels, 6);
  assert.equal(catalog.models.length, 16);
  assert.deepEqual(models.empty, { slotId: 'empty', status: 'missing' });
  for (const slotId of ['other', 'remote', 'escape', 'broken', 'oversize', 'bad-track'])
    assert.deepEqual(models[slotId], { slotId, status: 'unknown' });
  assert.equal(models.picture, undefined);
  assert.doesNotMatch(
    JSON.stringify(catalog),
    /example\.invalid|private\.bin|secret-action|invented|games-live|clip 3|data:image/
  );
});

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
  const outline = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
  assert.equal(fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8'), outline);
  assert.equal(prepared.task, outline);
  assert.match(outline, /\.wing\/studio\/build\.md/);
  const task = [
    outline,
    ...['art.md', 'build.md'].map(name => fs.readFileSync(path.join(dir, STUDIO_DIR, name), 'utf8'))
  ].join('\n');
  assert.match(prepared.guidance.prototype.text, /genre-tower-defence/);
  assert.match(prepared.guidance.prototype.text, /polish-/);
  assert.match(task, /一个塔防游戏：在路口建炮塔守住城门/);
  assert.match(task, /on a stage 450×800/);
  assert.match(task, /What done means/);
  // A whole game at the scale of its kind, built from a plan of as many milestones as that takes, with the systems
  // its kind of game is made of and nothing laid on top. No scale is given as an example, to be copied.
  assert.match(task, /A whole game, at the scale it calls for/);
  assert.match(task, /a\s+grand strategy game has a\s+map of many places, many people each with a portrait/);
  assert.match(task, /the first may hold a part of\s+it, and does not shrink\s+what the game grows to/);
  // How many milestones there are is the game's to decide, by what would make its player leave.
  assert.match(task, /The game decides how many there are/);
  assert.match(task, /\*\*Rank what would make the player leave\*\*/);
  assert.match(task, /how to get furthest in this very game without doing what it is about[\s\S]*塔防：只造一种/);
  assert.doesNotMatch(task, /Give 2 to \d+ milestones|twenty minutes/);
  assert.doesNotMatch(task, /例如 6 座城|small enough/);
  assert.match(task, /a strategy game is not a\s+battle alone, nor a\s+role-playing game one room/);
  assert.match(task, /The main character, which the creator may replace, is `wing\.slot2d/);
  assert.match(task, /The game, and nothing laid on top/);
  assert.match(task, /Build an original game of that kind\. Take no names/);
  assert.match(task, /write `design\.md` and `plan\.json`, and reply PLANNED/);
  // The design document a commercial game is built from: its rules, content, screens, every picture and sound, and
  // how each system is known to work, each under a heading Wing reads.
  for (const heading of ['玩法', '内容', '画面', '美术', '声音', '验收'])
    assert.match(task, new RegExp(`- \`## ${heading}\``));
  assert.match(task, /`design\.md`: the game's design\. It stays with the game/);
  // A server the agent leaves running locks the folder Wing moves into place.
  assert.ok(task.includes(STOP_WHAT_YOU_START));
  // A browser the agent starts itself cannot start in its sandbox: it sees the game in the one Wing lends it.
  assert.ok(task.includes(USE_THE_LENT_BROWSER));
  // A picture the creator gave lies in the game's design folder, which stays with the game and is no art of it.
  assert.match(task, /`design\/reference-1\.png`: a picture the creator gave/);
  assert.ok(fs.existsSync(path.join(dir, 'design', 'reference-1.png')));
  assert.deepEqual(prepared.references, [path.join(dir, 'design', 'reference-1.png')]);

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
  const readme = fs.readFileSync(path.join(engine, 'README.md'), 'utf8');
  assert.match(readme, /guide\/cards\/genre\/genre-tower-defence\.txt/);
  // Screens as data, and the camera, tile maps, emitters and bodies of the 2D engine: where a card's imports of them
  // come from, and how a camera lives beside `game.view`.
  for (const name of ['ui-views.md', 'camera-2d.md', 'tilemap.md', 'particles.md', 'physics-2d.md'])
    assert.ok(fs.existsSync(path.join(engine, 'docs', name)), name);
  assert.match(readme, /`ui-views\.md` describes screens as data with `game\.show`/);
  assert.match(
    readme,
    /`@egret\/engine\/physics2d` may be imported so, or from `'@egret\/2d'`, one engine: `createCamera2D`/
  );
  // The whole engine beyond `play`: the map of its entries, the documents of its screens, input, fonts and video, and
  // a program of each entry.
  for (const name of ['entry-points.md', 'ui-controls.md', 'gamepad.md', 'bitmap-font.md', 'video.md'])
    assert.ok(fs.existsSync(path.join(engine, 'docs', name)), name);
  for (const file of ['ui-inventory/main.mjs', 'ui-inventory/README.md', 'camera-2d/main.mjs', 'tilemap/courtyard.tmj'])
    assert.ok(fs.existsSync(path.join(engine, 'examples', file)), file);
  assert.ok(!fs.existsSync(path.join(engine, 'examples', 'ui-inventory', 'index.html')));
  assert.match(readme, /`docs\/entry-points\.md` names every entry and what it holds/);
  for (const instructions of [readme, task]) {
    assert.match(instructions, /standard Studio build omits @egret\/engine\/display/);
    assert.match(instructions, /selected engine's declarations and runtime exports/);
  }
  assert.match(readme, /use `game\.engine`, `game\.scope` and `game\.canvas`/);
  assert.match(readme, /Give a camera an empty `game\.sprite\(\)` as its `world`/);
  // Effects that answer the player belong to every game; self-play speeds a long game up instead of shortening it,
  // and a system's check watches the game's own values.
  assert.match(task, /things move with\s+`game\.tween\(thing\)\.to/);
  assert.match(task, /`wing\.juice\.popup` shows a number where it was won/);
  assert.match(task, /The motion, effects and sound that answer the player \(see Feel\) belong to every game/);
  assert.match(task, /never make the game itself shorter for it/);
  assert.doesNotMatch(task, /reaches an end\s+within about a minute/);
  assert.match(task, /never a count of sounds, effects, scenes, steps or self-play decisions/);

  const genes = fs.readFileSync(path.join(dir, STUDIO_DIR, 'genes.md'), 'utf8');
  for (const gene of GENES) assert.match(genes, new RegExp('`' + gene.id + '`'));
  assert.match(fs.readFileSync(path.join(dir, 'types', 'egret7-wing.d.ts'), 'utf8'), /asset\(slotId: string\)/);
  assert.match(fs.readFileSync(path.join(dir, 'src', 'main.ts'), 'utf8'), /game\.text\('…'/);
  assert.match(fs.readFileSync(path.join(dir, 'game.mjs'), 'utf8'), /import '\.\/src\/main\.ts'/);
  assert.equal(prepared.skeleton, null);
  // A folder still holding the starting entry has no game in it.
  assert.match(readStudioResult(dir, { starter: prepared.starter }).problem, /still the starting entry/);
});

test("a 3D game's task asks for models of kinds in its world and pictures on its interface", t => {
  const dir = tempDir(t, 'studio-3d-art');
  prepareStudioWorkspace({ dir, mode: '3d', brief: '一款三国题材的回合制大战略游戏，写实 3D' });
  const outline = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
  assert.match(outline, /\.wing\/studio\/art\.md/);
  assert.doesNotMatch(outline, /m\.mesh/);
  const task = outline + '\n' + fs.readFileSync(path.join(dir, STUDIO_DIR, 'art.md'), 'utf8');
  // A 3D game reads what its world can hold beyond play3d, and how to reach it from a play3d game.
  const engine = path.join(dir, STUDIO_DIR, 'engine');
  for (const name of ['world3d.md', 'ui-views.md', 'screen-fit.md', 'game-kit.md', 'graphics.md']) {
    assert.ok(fs.existsSync(path.join(engine, 'docs', name)), name);
  }
  const readme = fs.readFileSync(path.join(engine, 'README.md'), 'utf8');
  assert.match(readme, /add what you build to `game\.scene`, reach the renderer as `game\.app\.renderer`/);
  assert.match(readme, /`findGridPath3D` finds a way across a grid/);
  assert.doesNotMatch(readme, /Give a camera an empty `game\.sprite\(\)`/);
  assert.doesNotMatch(task, /wing\.juice\.popup/);
  assert.match(task, /6\. \*\*Art\.\*\* Every kind of character, creature and building in the world is a model/);
  assert.match(task, /a portrait for each person the player chooses,\s+reads about or talks to/);
  assert.match(task, /every\s+`city-…` takes the model of the slot `city`/);
  assert.match(task, /A name written out in quotes, `wing\.slot3d\('arrow', …\)`, is a slot of\s+its own/);
  assert.match(task, /many times with one name for things that\s+look alike/);
  assert.match(
    task,
    /or take it from a row\s+of tables\.json \(`wing\.slot3d\(unit\.model, …\)`\); Wing reads the name there/
  );
  assert.match(task, /declare them as\s+`sprite2d` slots and show them on the interface/);
  assert.doesNotMatch(task, /The main character, which the creator may replace/);
  for (const guide of [task, studioEditTask({ mode: '3d', request: 'Refine a figure' })]) {
    assert.doesNotMatch(guide, /bones\.guide\.json/);
    assert.match(guide, /finished model in code/);
    // The three ways to a form are said once, and one call joins them in a model.
    assert.equal(guide.split('**Three ways to a form.**').length, 2);
    assert.match(guide, /Kit parts \(`src\/kit\/model3d\.ts`\) for scenery, buildings and props/);
    assert.match(guide, /`createSdfGeometry3D`\) for creatures and soft forms/);
    assert.match(guide, /`createGeometry3D` from arrays/);
    assert.match(guide, /`m\.mesh\(name, geometry, \{ color, material \}\)` makes any of them/);
    // The budgets are those the model check holds a slot to.
    for (const [role, budget] of Object.entries(MODEL_ROLE_BUDGETS))
      assert.match(guide, new RegExp(`\`"${role}"\`\\s+\\(${budget.toLocaleString('en-US')}`), role);
    assert.match(guide, /Math\.PI/);
    assert.match(guide, /toneMapping: 'aces'/);
    assert.match(guide, /standing, arms apart from\s+its body, for a 3D service to rig/);
    assert.match(guide, /"source": "src\/models\/<id>\.ts"/);
    // A model in code stands on its base; the box that takes its place has its middle where the slot is put.
    assert.match(guide, /are then the middle\s+of that box: a thing on the ground needs `y` at half its height/);
    // The kit has had curves since its fifth version, and a model may be a file.
    assert.doesNotMatch(guide, /Do not export it|before using them|Build them with the kit/);
    assert.doesNotMatch(guide, /makes a low-poly model|give the figure a stand-in|service .*makes the finished figure/);
  }
  assert.doesNotMatch(
    studioTask({ mode: '2d', brief: 'A walk' }),
    /m\.mesh|Three ways to a form|look\.mjs|look_at_model|createSdfGeometry3D/
  );
});

test('each agent is told its own way to look at a model and to run programs, and no other', t => {
  const ways = {
    codex: /node \.wing\/studio\/look\.mjs src\/models\/<file>\.ts/,
    claude: /Your tool `look_at_model`/,
    model: /Your action `look`/
  };
  for (const agent of Object.keys(ways)) {
    const dir = tempDir(t, 'studio-agent-' + agent);
    prepareStudioWorkspace({ dir, mode: '3d', brief: '在海岛上探险', agent });
    const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
    const made = [read('AGENTS.md'), read(path.join(STUDIO_DIR, 'art.md'))].join('\n');
    for (const task of [made, studioEditTask({ mode: '3d', request: '把船做得更真实', agent })]) {
      for (const [name, way] of Object.entries(ways)) assert.equal(way.test(task), name === agent, agent + ': ' + name);
      // The lent browser is a program an agent starts from its shell.
      const shell = agent === 'codex';
      assert.equal(task.includes(USE_THE_LENT_BROWSER), shell, agent);
      assert.equal(task.includes(STOP_WHAT_YOU_START), shell, agent);
      assert.equal(/You cannot run programs here/.test(task), !shell, agent);
    }
    assert.doesNotMatch(studioTask({ mode: '2d', brief: 'A walk', agent }), /look\.mjs|look_at_model|action `look`/);
  }
});

/** A finished module of a model, and the file an agent exported from it into the slot `boat`. */
function exportedBoat(dir, slot = {}, geometry = createSphereGeometry3D({ radius: 1 })) {
  for (const name of ['src/models', 'assets']) fs.mkdirSync(path.join(dir, name), { recursive: true });
  const main = "wingPlay3d({ setup(game, wing) { wing.slot3d('boat', { width: 2, height: 2, depth: 2 }); } });\n";
  fs.writeFileSync(path.join(dir, 'src', 'main.ts'), main);
  fs.writeFileSync(path.join(dir, 'src', 'models', 'boat.ts'), 'export const boat = 1;\n');
  fs.writeFileSync(path.join(dir, 'assets', 'boat.glb'), exportGlb3D(new Mesh3D(geometry, createStandardMaterial3D())));
  const declare = change =>
    fs.writeFileSync(
      path.join(dir, 'wing.game.json'),
      JSON.stringify({
        title: '小船',
        slots: [
          {
            id: 'boat',
            kind: 'model3d',
            label: '船',
            prompt: '褪色的木船，铁皮包角',
            file: 'assets/boat.glb',
            source: 'src/models/boat.ts',
            ...slot,
            ...change
          }
        ]
      })
    );
  declare();
  return declare;
}

test('a 3D slot shows the .glb its agent exported, and keeps its role, budget and source', async t => {
  const dir = tempDir(t, 'studio-exported');
  exportedBoat(dir, { file: './assets/boat.glb', role: 'hero', budget: 12000 });
  assert.equal(readStudioResult(dir).spec.slots[0].file, 'assets/boat.glb');
  const [slot] = await settleStudioArt(dir, { previewId: 'studio-boat' });
  assert.equal(slot.url, '/games-live/studio-boat/assets/boat.glb');
  assert.deepEqual([slot.role, slot.budget, slot.source], ['hero', 12000, 'src/models/boat.ts']);
  const digest = crypto
    .createHash('sha256')
    .update(fs.readFileSync(path.join(dir, 'src/models/boat.ts')))
    .digest('hex');
  assert.deepEqual(slot.exported, { file: 'assets/boat.glb', source: digest });
  assert.deepEqual(modelBudgets(dir), { boat: 12000 });
  assert.deepEqual(slotProblems(dir), []);
  // Some agents call the kind of a slot its `type`.
  exportedBoat(dir, { kind: undefined, type: 'model3d', role: 'hero' });
  assert.equal((await settleStudioArt(dir, { previewId: 'studio-boat' }))[0].url, slot.url);
  assert.deepEqual(modelBudgets(dir), { boat: 18000 });

  // Only a 3D slot shows a model, and a model the creator chose stands before the agent's file.
  exportedBoat(dir, { kind: 'sprite2d' });
  assert.equal(readStudioResult(dir).spec.slots[0].file, undefined);
  assert.equal((await settleStudioArt(dir, { previewId: 'studio-boat' }))[0].url, null);
  exportedBoat(dir, { glbUrl: 'https://example.invalid/boat.glb' });
  const [chosen] = await settleStudioArt(dir, { previewId: 'studio-boat' });
  assert.deepEqual([chosen.url, chosen.exported], [null, undefined]);
  assert.deepEqual(slotProblems(dir), []);
});

test('a role, a budget or a model file Wing cannot use is named to the agent, and the slot shows its code', async t => {
  const dir = tempDir(t, 'studio-bad-export');
  const declare = exportedBoat(dir);
  const shown = async change => {
    declare(change);
    const [slot] = await settleStudioArt(dir, { previewId: 'studio-boat' });
    const problems = slotProblems(dir);
    assert.equal(problems.length, 1, problems.join('\n'));
    return { url: slot.url, problem: problems[0] };
  };
  assert.match((await shown({ role: 'boss' })).problem, /`role` that is none of hero, figure, prop, scenery/);
  assert.match((await shown({ role: 'toString' })).problem, /`role` that is none of/);
  for (const budget of [0, -5, '9000', null])
    assert.match((await shown({ budget })).problem, /`boat` has a `budget` that is no number of triangles/);

  fs.writeFileSync(path.join(dir, 'assets', 'broken.glb'), 'glTF, or so it says');
  fs.writeFileSync(
    path.join(dir, 'assets', 'truncated.glb'),
    fs.readFileSync(path.join(dir, 'assets/boat.glb')).subarray(0, 300)
  );
  // 201 by 500 squares of two triangles.
  const heavy = createPlaneGeometry3D({ width: 1, height: 1, widthSegments: 201, heightSegments: 500 });
  fs.writeFileSync(path.join(dir, 'assets', 'heavy.glb'), exportGlb3D(new Mesh3D(heavy, createStandardMaterial3D())));
  fs.writeFileSync(path.join(dir, 'outside.glb'), fs.readFileSync(path.join(dir, 'assets/boat.glb')));
  for (const [file, why] of Object.entries({
    'assets/none.glb': /names the file `assets\/none\.glb`, which is not there\. Export it again/,
    'assets/broken.glb': /which cannot be read as a \.glb/,
    'assets/truncated.glb': /which is no glTF 2\.0 \.glb with a mesh/,
    'assets/heavy.glb': /which has 201,000 triangles, and Wing takes at most 200,000/,
    '../outside.glb': /which is no \.glb in `assets\/`/,
    'assets/boat.obj': /which is no \.glb in `assets\/`/
  })) {
    const { url, problem } = await shown({ file });
    assert.equal(url, null, file);
    assert.match(problem, why);
  }
  const source = await shown({ source: 'src/models/raft.ts' });
  assert.match(source.problem, /names the source `src\/models\/raft\.ts`, which is no module of the game/);
  assert.equal(source.url, '/games-live/studio-boat/assets/boat.glb');
});

test('a model file spends its triangle budget on every instance, including one placed only by scale', async t => {
  const dir = tempDir(t, 'studio-instanced');
  exportedBoat(dir);
  const plane = createPlaneGeometry3D({ width: 1, height: 1, widthSegments: 100, heightSegments: 100 });
  const source = Buffer.from(exportGlb3D(new Mesh3D(plane, createStandardMaterial3D())));
  const show = async (counts, extra = []) => {
    const bytes = changeDocument(source, doc => {
      const attributes = {};
      const position = doc.meshes[0].primitives[0].attributes.POSITION;
      for (const [mode, count] of extra) {
        const index = doc.accessors.push({ ...doc.accessors[position], count }) - 1;
        doc.meshes[0].primitives.push({ mode, attributes: { POSITION: index } });
      }
      for (const [name, count] of Object.entries(counts)) {
        // Reuse the first few vectors of the plane as per-instance attributes.
        const { bufferView, byteOffset, componentType, type } = doc.accessors[position];
        attributes[name] = doc.accessors.push({ bufferView, byteOffset, componentType, type, count }) - 1;
      }
      doc.extensionsUsed = ['EXT_mesh_gpu_instancing'];
      doc.nodes[0].extensions = { EXT_mesh_gpu_instancing: { attributes } };
    });
    fs.writeFileSync(path.join(dir, 'assets/boat.glb'), bytes);
    const [slot] = await settleStudioArt(dir, { previewId: 'studio-boat' });
    return slot.url;
  };
  assert.equal(await show({ TRANSLATION: 10, SCALE: 10 }), '/games-live/studio-boat/assets/boat.glb');
  for (const counts of [{ TRANSLATION: 11 }, { SCALE: 11 }]) {
    assert.equal(await show(counts), null);
    assert.match(slotProblems(dir).join('\n'), /which has 220,000 triangles, and Wing takes at most 200,000/);
  }
  assert.equal(await show({ TRANSLATION: 10, SCALE: 11 }), null);
  // No strip or fan of one corner can offset even a single triangle.
  for (const mode of [5, 6]) {
    assert.equal(
      await show({ TRANSLATION: 10 }, [
        [4, 3],
        [mode, 1]
      ]),
      null
    );
    assert.match(slotProblems(dir).join('\n'), /200,010 triangles/);
  }
  assert.equal(await show({ TRANSLATION: 10 }, [[4, -3]]), null);
});

test('a model file that fell behind its module is asked for again, in the build and in a later edit', async t => {
  const dir = tempDir(t, 'studio-stale-export');
  const copy = tempDir(t, 'studio-stale-export-copy');
  exportedBoat(dir);
  const settle = (at = dir, previewId = 'boats') => settleStudioArt(at, { previewId });
  const later = (at, name, bytes, seconds) => {
    const file = path.join(at, name);
    fs.writeFileSync(file, bytes);
    const when = Date.now() / 1000 + seconds;
    fs.utimesSync(file, when, when);
  };
  const behind =
    /`src\/models\/boat\.ts` has changed since `assets\/boat\.glb` was exported from it, and the slot `boat`/;
  await settle();
  assert.deepEqual(slotProblems(dir), []);

  later(dir, 'src/models/boat.ts', 'export const boat = 2;\n', 60);
  await settle();
  assert.equal(slotProblems(dir).length, 1);
  assert.match(slotProblems(dir)[0], behind);
  // Put back as it was, it is the module the file was made from.
  later(dir, 'src/models/boat.ts', 'export const boat = 1;\n', 90);
  await settle();
  assert.deepEqual(slotProblems(dir), []);
  later(dir, 'src/models/boat.ts', 'export const boat = 2;\n', 120);
  later(dir, 'assets/boat.glb', fs.readFileSync(path.join(dir, 'assets/boat.glb')), 150);
  const slots = await settle();
  assert.deepEqual(slotProblems(dir), []);

  // An edit works on a copy whose files are all new; what was exported from what stays known there.
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id: 'boats', mode: '3d', revision: 1 }));
  const edit = to =>
    prepareStudioEdit({
      dir: to,
      source: dir,
      previewId: 'copy',
      projectId: 'boats',
      mode: '3d',
      request: '加一盏灯',
      slots
    });
  await edit(copy);
  const [listed] = JSON.parse(fs.readFileSync(path.join(copy, 'wing.game.json'), 'utf8')).slots;
  assert.deepEqual(
    [listed.file, listed.source, listed.url, listed.exported],
    ['assets/boat.glb', 'src/models/boat.ts', undefined, undefined]
  );
  const [kept] = JSON.parse(fs.readFileSync(path.join(copy, 'slots.json'), 'utf8')).slots;
  assert.equal(kept.url, '/games-live/copy/assets/boat.glb');
  assert.deepEqual(slotProblems(copy), []);
  later(copy, 'src/models/boat.ts', 'export const boat = 3;\n', 180);
  await settle(copy, 'copy');
  assert.match(slotProblems(copy).join('\n'), behind);
  const applied = applyStudioEdit({ dir: copy, target: dir, previewId: 'copy', projectId: 'boats' });
  assert.equal(applied.slots[0].url, '/games-live/boats/assets/boat.glb');

  // A model the creator put in the slot was made from no module of the game.
  const upload = tempDir(t, 'studio-stale-export-upload');
  fs.copyFileSync(path.join(dir, 'assets/boat.glb'), path.join(dir, 'assets/boat-upload-1.glb'));
  Object.assign(slots[0], { url: '/games-live/boats/assets/boat-upload-1.glb', file: 'assets/boat-upload-1.glb' });
  await edit(upload);
  const [chosen] = JSON.parse(fs.readFileSync(path.join(upload, 'wing.game.json'), 'utf8')).slots;
  assert.deepEqual([chosen.url, chosen.source, chosen.exported], [slots[0].url, undefined, undefined]);
  assert.deepEqual(slotProblems(upload), []);
});

test('a model file a later turn left behind its module is asked for again before Wing plays the game', async t => {
  const dir = tempDir(t, 'studio-behind-in-build');
  exportedBoat(dir);
  let now = Date.now() / 1000;
  const write = (name, bytes) => {
    fs.writeFileSync(path.join(dir, name), bytes);
    now += 60;
    fs.utimesSync(path.join(dir, name), now, now);
  };
  const file = fs.readFileSync(path.join(dir, 'assets/boat.glb'));
  await settleStudioArt(dir, { previewId: 'boats' });
  const asked = [];
  /** An edit played twice, the agent changing the boat after each playtest: the turns that asked for its file. */
  const studio = async exporting => {
    asked.length = 0;
    const outcome = await runStudio({
      dir,
      task: 'edit',
      kind: 'codex',
      run: async prompt => {
        asked.push(prompt.split('\n')[0].slice(0, 21));
        if (/export it again/.test(prompt)) {
          if (exporting) write('assets/boat.glb', file);
        } else write('src/models/boat.ts', `export const boat = ${now};\n`);
        return { ok: true, text: '好了', session: 's' };
      },
      checkEngine: async () => ({ problems: [], checked: true }),
      playtest: async () => ({ shots: [], errors: [] }),
      previewId: 'boats',
      rounds: 2,
      edit: true
    });
    assert.equal(outcome.ok, true, outcome.error);
  };
  const [again, first, second] = ['Wing could not match ', 'PLAYTEST, round 1. Wi', 'PLAYTEST, round 2. Wi'];
  await studio(true);
  assert.deepEqual(asked, ['edit', again, first, again, second, again]);
  assert.deepEqual(slotProblems(dir), []);
  // An agent that leaves the file as it is is asked once, and once more when it is next at work on the game.
  await studio(false);
  assert.deepEqual(asked, ['edit', again, first, second]);
  assert.equal(slotProblems(dir).length, 1);
  await studio(false);
  assert.deepEqual(asked, ['edit', again, first, second]);
});

test('a module written with a byte order mark is still the one its model file was exported from', async t => {
  const dir = tempDir(t, 'studio-export-bom');
  exportedBoat(dir);
  const module = path.join(dir, 'src/models/boat.ts');
  fs.writeFileSync(module, '\uFEFFexport const boat = 1;\n');
  const before = Date.now() / 1000 - 60;
  fs.utimesSync(module, before, before);
  // As each turn ends: Wing takes the mark away, then settles the slots.
  stripByteOrderMarks(dir);
  await settleStudioArt(dir, { previewId: 'boats' });
  assert.deepEqual(slotProblems(dir), []);
});

test('restoring the default of a slot brings back the file its agent exported, as its code has no model', async t => {
  const wing = await startWing(t);
  const dir = path.join(wing.gamesRoot, 'boats');
  exportedBoat(dir);
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id: 'boats', title: '小船', mode: '3d', width: 960, height: 540, revision: 1 })
  );
  const [made] = await settleStudioArt(dir, { previewId: 'boats' });
  const upload = async body => {
    const answer = await wing.call('/api/projects/boats/slots/boat/upload', body);
    assert.equal(answer.status, 200, JSON.stringify(answer));
    return answer.slots[0];
  };
  const glb = fs.readFileSync(path.join(dir, 'assets/boat.glb')).toString('base64');
  const chosen = await upload({ fileName: 'raft.glb', dataUrl: 'data:model/gltf-binary;base64,' + glb });
  assert.match(chosen.url, /boat-upload-\d+\.glb$/);
  // An edit made while the creator's model stands there still knows the file.
  const copy = tempDir(t, 'studio-restore-copy');
  await prepareStudioEdit({
    dir: copy,
    source: dir,
    previewId: 'copy',
    projectId: 'boats',
    mode: '3d',
    request: '加一盏灯',
    slots: [chosen]
  });
  const { slots } = applyStudioEdit({ dir: copy, target: dir, previewId: 'copy', projectId: 'boats' });
  assert.equal(slots[0].url, chosen.url);
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots }));
  const restored = await upload({ clear: true });
  assert.deepEqual([restored.url, restored.file], ['/games-live/boats/assets/boat.glb', 'assets/boat.glb']);
  assert.deepEqual(restored.exported, made.exported);
  // Without the file there is nothing to bring back.
  fs.rmSync(path.join(dir, 'assets/boat.glb'));
  assert.equal((await upload({ clear: true })).url, null);
});

test("a game's art slots are checked against its code, and what does not match is said to the agent", t => {
  const dir = tempDir(t, 'studio-slot-check');
  fs.mkdirSync(path.join(dir, 'src', 'scenes'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'src', 'scenes', 'map.ts'),
    [
      "for (const c of cities) wing.slot3d('city-' + c.id, { width: 2 });",
      "const id = 'army-' + unit.id;",
      'wing.slot3d(id, { width: 1 });',
      "wing.slot3d('gate', { label: '关城' });",
      "await game.image(wing.asset('portrait-' + officer.id), { x: 10 });",
      'await game.image(wing.asset(name), { x: 20 });'
    ].join('\n')
  );
  fs.writeFileSync(
    path.join(dir, 'wing.game.json'),
    JSON.stringify({
      slots: [
        { id: 'city', kind: 'model3d', label: '城池', prompt: '灰石城墙、双阙城楼、青黑瓦檐，写实比例加动漫明暗' },
        { id: 'gate', kind: 'model3d', label: '关城', prompt: '关城' },
        { id: 'portrait-caocao', kind: 'sprite2d', label: '曹操', file: 'assets/caocao.png' }
      ]
    })
  );
  const problems = slotProblems(dir);
  assert.equal(problems.length, 2, problems.join('\n'));
  assert.match(problems[0], /^`slot3d\(id, \{ width: 1 \}\);…` in `src\/scenes\/map\.ts` takes its slot's name from a/);
  assert.match(problems[1], /The model slot `gate` has no description/);

  // A thing of a kind with no slot of the kind, nor slots of its own, is named.
  fs.writeFileSync(path.join(dir, 'wing.game.json'), JSON.stringify({ slots: [] }));
  assert.ok(
    slotProblems(dir).some(problem => /shows the slot `city`, which wing\.game\.json does not declare/.test(problem))
  );

  // A name in quotes needs a slot of its own beside one its name begins with; a name joined with nothing between is
  // named; a call in a comment is none.
  fs.writeFileSync(
    path.join(dir, 'src', 'scenes', 'map.ts'),
    [
      "wing.slot3d('player', { label: '主角' });",
      "wing.slot3d('player-bullet', { label: '子弹' });",
      "for (let i = 0; i < 9; i++) wing.slot3d('tree' + i, {});",
      '// wing.slot3d(id, {}) places each thing.'
    ].join('\n')
  );
  fs.writeFileSync(
    path.join(dir, 'wing.game.json'),
    JSON.stringify({ slots: [{ id: 'player', kind: 'model3d', label: '主角', prompt: '披甲的骑士，青铜与皮革' }] })
  );
  const named = slotProblems(dir);
  assert.equal(named.length, 2, named.join('\n'));
  assert.match(named[0], /shows the slot `player-bullet`, which wing\.game\.json does not declare/);
  assert.match(named[1], /joins a name straight to `tree`, with no `-` between.*wing\.slot3d\('tree-' \+ …\)/);

  // A caravan game showed its style picture as the backdrop of its menus: by its slot, or by its file.
  fs.writeFileSync(
    path.join(dir, 'src', 'scenes', 'map.ts'),
    [
      "wing.slot3d('player', { label: '主角' });",
      "const image = w.asset('style');",
      '// The menus once showed assets/style.png.'
    ].join('\n')
  );
  fs.writeFileSync(path.join(dir, 'src', 'scenes', 'menu.ts'), "await g.image('assets/style.png', { x: 480 });\n");
  const styled = slotProblems(dir);
  assert.equal(styled.length, 2, styled.join('\n'));
  assert.match(
    styled[0],
    /^`src\/scenes\/map\.ts` shows the style picture, assets\/style\.png, which is a sheet for drawing/
  );
  assert.match(styled[1], /^`src\/scenes\/menu\.ts` shows the style picture/);
  fs.writeFileSync(path.join(dir, 'src', 'scenes', 'menu.ts'), '// assets/style.png is only drawn from.\n');
  fs.writeFileSync(path.join(dir, 'src', 'scenes', 'map.ts'), "wing.slot3d('player', { label: '主角' });\n");
  assert.deepEqual(slotProblems(dir), []);
});

test('an edit is asked to fix only the art problems it brings', async t => {
  const dir = tempDir(t, 'studio-art-edit');
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  // The game the creator kept names one model in a variable, which Wing cannot read.
  fs.writeFileSync(
    path.join(dir, 'src', 'main.ts'),
    'wingPlay3d({ setup(game, wing) { const id = pick(); wing.slot3d(id, {}); } });\n'
  );
  fs.writeFileSync(
    path.join(dir, 'wing.game.json'),
    JSON.stringify({ title: '关城', slots: [{ id: 'gate', kind: 'model3d', label: '关城', prompt: '灰石关城' }] })
  );
  const asked = [];
  const edit = change => async prompt => {
    asked.push(prompt);
    if (asked.length === 1) fs.appendFileSync(path.join(dir, 'src', 'main.ts'), change);
    return { ok: true, text: '改好了', session: 's' };
  };
  const studio = run =>
    runStudio({
      dir,
      task: 'edit',
      kind: 'codex',
      run,
      checkEngine: async () => ({ problems: [], checked: true }),
      playtest: async () => ({ skipped: 'none' }),
      previewId: 'art-edit',
      rounds: 0,
      edit: true
    });

  // A change that brings no new problem is not followed by an art turn.
  assert.equal((await studio(edit('// a quieter wind\n'))).ok, true);
  assert.equal(asked.length, 1);

  // One that shows a slot it does not declare is asked about that slot alone.
  asked.length = 0;
  assert.equal((await studio(edit("wingPlay3d({ setup(game, wing) { wing.slot3d('tower', {}); } });\n"))).ok, true);
  assert.equal(asked.length, 2);
  assert.match(asked[1], /^Wing could not match the game's art slots to its code/);
  assert.match(asked[1], /shows the slot `tower`/);
  assert.doesNotMatch(asked[1], /from a variable/);
});

test("every skeleton keeps to the engine's declarations", async t => {
  const { checkProjectEngineUse } = await import('../server/engine-check.mjs');
  for (const name of [
    'strategy',
    'strategy3d',
    'management',
    'adventure',
    'levels',
    'action3d',
    'tabletop',
    'cardbattle',
    'romance',
    'driving3d',
    'survivors',
    'shooter3d',
    'deduction',
    'open'
  ]) {
    const dir = tempDir(t, `skeleton-types-${name}`);
    prepareStudioWorkspace({ dir, mode: name.endsWith('3d') ? '3d' : '2d', brief: name, skeleton: name });
    const checked = await checkProjectEngineUse(dir);
    assert.equal(checked.checked, true, name);
    assert.deepEqual(checked.problems, [], name);
  }
});

test('the readouts of a skeleton keep their last words while the next are drawn', () => {
  // A text given new words is empty until they are drawn, so a readout flickered at each change, and the driving
  // skeleton's, which changes every frame, was seen in one picture of four.
  const skeletons = path.join(wingDir, 'server', 'skeletons');
  // Words that say what to do or what someone says are changed whole, and are never shown late.
  const said = ['hint', 'intentLine', 'line', 'said', 'verdict', 'hinted'];
  let readouts = 0;
  for (const name of Object.keys(SKELETON_MOVES)) {
    const scenes = path.join(skeletons, name, 'src', 'scenes');
    for (const file of fs.readdirSync(scenes)) {
      const code = fs.readFileSync(path.join(scenes, file), 'utf8');
      for (const [made, variable] of code.matchAll(/(?:(\w+)(?: =|:) )?game\.text\('', \{[^}]*\}/g)) {
        if (said.includes(variable)) continue;
        assert.match(made, /retainLastText: true/, `${name}/${file}: ${made}`);
        readouts += 1;
      }
    }
  }
  assert.ok(readouts >= 25, `${readouts} readouts`);
});

test('a game may import any entry of the engine, which Wing checks against its declarations and plays', async t => {
  // The library's originals import the engine's entries (@egret/engine/world3d, /ui, /bitmapfont, /web/gamepad);
  // Wing's games could reach only the kits of '@egret/2d' and '@egret/3d'.
  const { checkProjectEngineUse } = await import('../server/engine-check.mjs');
  const wing = await startWing(t);
  const id = 'whole-engine';
  const dir = path.join(wing.gamesRoot, id);
  prepareStudioWorkspace({ dir, mode: '2d', brief: id, skeleton: 'tabletop' });
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id, title: id, mode: '2d', width: 960, height: 540, revision: 1 })
  );
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
  const main = axis =>
    [
      "import { wingPlay } from '@egret/wing/runtime';",
      "import { planLinearLayout } from '@egret/engine/layout';",
      "import { parseBitmapFont } from '@egret/engine/bitmapfont';",
      'await wingPlay({',
      '  width: 960,',
      '  height: 540,',
      '  setup(game, wing) {',
      `    const plan = planLinearLayout({ axis: '${axis}', items: [{ width: 40, height: 20 }, { width: 30, height: 10 }], gap: 5 });`,
      '    wing.state({ planned: plan.height, font: typeof parseBitmapFont });',
      "    game.text('engine', { x: 20, y: 20 });",
      '  }',
      '});',
      ''
    ].join('\n');
  fs.writeFileSync(path.join(dir, 'src', 'main.ts'), main('diagonal'));
  const wrong = await checkProjectEngineUse(dir);
  assert.equal(wrong.checked, true);
  assert.ok(
    wrong.problems.some(problem => /diagonal/.test(JSON.stringify(problem))),
    JSON.stringify(wrong.problems)
  );
  // On macOS a temporary path commonly starts with /var while the compiler runs under /private/var.
  const alias = path.join(tempDir(t, 'engine-path'), 'linked-project');
  fs.symlinkSync(dir, alias, process.platform === 'win32' ? 'junction' : 'dir');
  const linked = await checkProjectEngineUse(alias);
  assert.deepEqual(linked, wrong);
  fs.writeFileSync(path.join(dir, 'src', 'main.ts'), main('vertical'));
  const right = await checkProjectEngineUse(dir);
  assert.deepEqual(right.problems, []);
  if (skip) return;
  const { previewOrigin } = await wing.call('/api/bootstrap');
  const seen = await playtestGame({
    url: `${previewOrigin}/stage.html?project=${id}`,
    outDir: tempDir(t, 'whole-engine'),
    autoplaySeconds: 0
  });
  assert.equal(seen.bootError, '');
  assert.deepEqual(seen.errors, []);
  assert.equal(seen.state.planned, 35);
  assert.equal(seen.state.font, 'function');
});

test('a new game starts from the skeleton of its kind, sized to its stage', t => {
  assert.equal(skeletonFor({ genres: ['strategy', 'exploration'] }), 'strategy');
  assert.equal(skeletonFor({ genres: ['idle'] }), 'management');
  assert.equal(skeletonFor({ genres: ['story'] }), 'adventure');
  assert.equal(skeletonFor({ genres: ['shooter'] }), 'levels');
  // A game Wing cannot tell the kind of had started from levels of walls and pickups: it starts from a blank stage.
  assert.equal(skeletonFor({ genres: [] }), 'open');
  assert.equal(skeletonFor({ mode: '3d', genres: [] }), 'action3d');
  // Whoever read the idea may have named the start, one there is for the game's dimension.
  assert.equal(skeletonFor({ genres: ['shooter'], start: 'open' }), 'open');
  assert.equal(skeletonFor({ genres: ['shooter'], start: 'strategy3d' }), 'levels');
  assert.equal(skeletonFor({ genres: ['shooter'], start: 'nothing-like-it' }), 'levels');
  assert.equal(skeletonFor({ mode: '3d', genres: ['strategy'] }), 'strategy3d');
  assert.equal(skeletonFor({ mode: '3d', genres: ['rpg'] }), 'action3d');
  // A game at a table starts from the table, not from levels of walls and pickups.
  assert.equal(skeletonFor({ genres: ['tabletop', 'timing'] }), 'tabletop');
  // A card battler draws a hand and spends energy against a foe: it is no game at a table.
  assert.equal(skeletonFor({ genres: ['cards', 'puzzle', 'tabletop'] }), 'cardbattle');
  assert.equal(skeletonFor({ genres: ['deduction'] }), 'deduction');
  // A campus romance had started from a world map with battles.
  assert.equal(skeletonFor({ genres: ['romance', 'story', 'rpg'] }), 'romance');
  // A 3D caravan drive had started from an arena of waves; a 2D driving game still starts from levels.
  assert.equal(skeletonFor({ mode: '3d', genres: ['driving', 'exploration'] }), 'driving3d');
  assert.equal(skeletonFor({ genres: ['driving'] }), 'levels');
  // The leading kind chooses: a survivors-like of 虾兵蟹将 and a first-person shooter of 步枪兵 had been given the
  // strategy skeletons by their 兵.
  assert.equal(skeletonFor({ genres: ['survivors', 'shooter', 'strategy'] }), 'survivors');
  assert.equal(skeletonFor({ mode: '3d', genres: ['shooter', 'tower-defence', 'strategy'] }), 'shooter3d');

  const dir = tempDir(t, 'studio-skeleton');
  const prepared = prepareStudioWorkspace({
    dir,
    width: 450,
    height: 800,
    brief: '一款三国题材的回合制大战略游戏',
    skeleton: 'strategy'
  });
  assert.equal(prepared.skeleton, 'strategy');
  for (const file of ['main.ts', 'state.ts', 'data.ts', 'rules.ts', 'ai.ts', 'scenes/map.ts', 'scenes/battle.ts']) {
    assert.ok(fs.existsSync(path.join(dir, 'src', file)), file);
  }
  assert.match(fs.readFileSync(path.join(dir, 'src', 'stage.ts'), 'utf8'), /W = 450;[\s\S]*H = 800;/);
  const task = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
  assert.match(
    task,
    /## The skeleton\n\nWing started this folder with its skeleton of a strategy game on a map\. It runs as it is/
  );
  assert.match(task, /- `src\/rules\.ts`: Income, orders/);
  assert.match(task, /a game that still looks like the skeleton is not done/);
  // Where a game shares little with its skeleton, what it leaves unused goes first rather than staying in the way.
  assert.match(task, /When more than half of what it holds\s+has no place in this game, clear that out first/);
  // The skeleton as it is has no game written in it; a change to any module of it is the agent's work.
  assert.match(readStudioResult(dir, { starter: prepared.starter }).problem, /still the starting entry/);
  fs.appendFileSync(path.join(dir, 'src', 'rules.ts'), '\nexport const SEASONS = 4;\n');
  fs.writeFileSync(path.join(dir, 'wing.game.json'), JSON.stringify({ title: '天下' }));
  assert.equal(readStudioResult(dir, { starter: prepared.starter }).problem, undefined);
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

test('a game is of the kind its description names, however often a passing word of another kind comes', () => {
  // Descriptions of three games of the demo library, cut short.
  const mahjong =
    '做一款台湾十六张麻将游戏。雨夜的牌室里，你和三位电脑牌友打牌：每人十六张，庄家十七张先打；能吃、碰、槓或胡。阿德看牌河、重防守，小美看准时机就吃碰。牌面用代码画成象牙白釉面、深青牌底。';
  const rally =
    '做一款 3D 卡丁车赛车游戏。八位车手在山水环道上同场竞速：转向时按住漂移，冲过加速带、从木坡道起跳都能加速；撞开红灯笼拿道具。';
  const inquest =
    '做一款宋代刑侦推理游戏。每一案是一幅长卷：点人、点物，翻文书和账簿，把关键的人名、器物、痕迹收进词囊；卷宗逐页填空，提示分三级，永远不给答案。';
  assert.equal(classifyGenres(mahjong)[0], 'tabletop');
  assert.equal(classifyGenres(rally)[0], 'driving');
  assert.equal(classifyGenres(inquest)[0], 'deduction');
  // A campus romance from the demo library is a romance first, and a card battler over a match-three board is cards.
  const elective =
    '做一款校园恋爱养成游戏。大一新生选了一门只有一份作业的选修课：三十天后的星空祭之前，真正认识一个人，并把心意告诉她。七位学姐各有四章带分支的故事和两种结局；每天分四段时间去上课、训练、打工、买礼物。对话有立绘和表情。';
  const phases =
    '做一款卡牌对战加三消的游戏，竖屏。上半屏是回合制卡牌对战，下半屏是 8×8 的消除盘：消掉什么颜色就攒什么能量，每张卡按五行元素收费，消除还会掉新卡。';
  assert.equal(classifyGenres(elective)[0], 'romance');
  assert.equal(classifyGenres(phases)[0], 'cards');
  // A merge game of a night market is run as a business, though its stalls 升级 and its players have 每日任务.
  const market =
    '做一款竖屏的合成放置经营游戏。玩家经营一条夜市小吃街：把两个相同的物品拖到一起合成更高一级的物品；顾客会来下订单，摊位升级后外观跟着变；还有每日任务和七天签到，任务和签到的奖励都放在数据表里。';
  assert.equal(classifyGenres(market)[0], 'management');
  assert.equal(skeletonFor({ genres: classifyGenres(market) }), 'management');
  // A word that recurs counts each time; one character, part of many words, once.
  assert.deepEqual(classifyGenres('塔防塔防，炮塔炮塔').slice(0, 1), ['tower-defence']);
  assert.deepEqual(classifyGenres('牌牌牌牌牌，三国的兵'), ['strategy', 'cards']);
  // What the game is not to be names no kind of it, and what is said of the game after that still does.
  assert.equal(classifyGenres('没有敌人的塔防，只守一盏灯')[0], 'tower-defence');
  assert.ok(!classifyGenres('不要塔防，做个种田经营').includes('tower-defence'));
  assert.equal(classifyGenres('不要塔防，做个种田经营')[0], 'management');
  // The word that turns to what the game is ends what it is not.
  for (const [brief, kind, not] of [
    ['不要剧情割草就好', 'survivors'],
    ['不做麻将做象棋', 'tabletop'],
    ['没有战斗只有解谜', 'puzzle'],
    ['不需要塔防只要割草', 'survivors', 'tower-defence'],
    ['不是塔防而是割草', 'survivors', 'tower-defence'],
    ['分别做塔防和三消', 'tower-defence'],
    ['not a tower defense but a match-three', 'puzzle', 'tower-defence'],
    // A space, or nothing at all, stands between the one and the other as often as a comma does.
    ['不要剧情 割草', 'survivors'],
    ['不要剧情直接割草', 'survivors'],
    ['不是塔防是割草', 'survivors', 'tower-defence'],
    ['不要抽卡 塔防', 'tower-defence', 'cards']
  ]) {
    const kinds = classifyGenres(brief);
    assert.equal(kinds[0], kind, brief + ' → ' + kinds.join(', '));
    if (not) assert.ok(!kinds.includes(not), brief);
  }
  for (const brief of ['不要做成塔防', '不要塔防就行', '不想要塔防', '不要塔防也不要割草'])
    assert.deepEqual(classifyGenres(brief), [], brief);
  // The genes of the new kinds.
  const offered = rankGenes({ genres: ['deduction'] }).map(entry => entry.gene.id);
  for (const id of ['hints-undo', 'branching-choices', 'collection-book']) assert.ok(offered.includes(id), id);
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
  assert.match(geneCatalogMarkdown(), /Do NOT build one into the game unless the creator's description/);
  // The kinds of game are named where an AI is sent for their ids, and what it calls one is read as the id.
  for (const { id, name } of GENRES) assert.ok(geneCatalogMarkdown().includes(`\`${id}\` ${name}`), id);
  assert.deepEqual(['推理断案', ' deduction ', '别的什么', undefined].map(genreId), [
    'deduction',
    'deduction',
    '别的什么',
    ''
  ]);
});

test('the gene panel remembers and forgets a rule without editing the Five Lanterns template', { skip }, async t => {
  const { chromium } = await import('playwright-core');
  const home = tempDir(t, 'gene-panel'),
    prev = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  const gamesRoot = path.join(home, 'games'),
    id = 'five-lanterns';
  let app, browser;
  t.after(async () => {
    await browser?.close();
    await app?.close();
    if (prev === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = prev;
  });
  fs.cpSync(path.join(wingDir, 'games', id), path.join(gamesRoot, id), { recursive: true });
  app = await createWingServer({ gamesRoot, port: 0, getLanHosts: () => [] });
  const project = async () => (await fetch(app.url + '/api/projects/' + id)).json();
  const before = await project();
  browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const problems = [];
  page.on('pageerror', error => problems.push(error.message));
  const lab = page.getByTestId('gene-lab');
  const toggle = page.getByTestId('gene-toggle');
  const open = async () => {
    await toggle.waitFor();
    const hub = page.getByTestId('project-hub');
    if (await hub.isVisible()) await hub.getByRole('button', { name: '试玩母版' }).first().click();
    if (!(await lab.evaluate(node => node.open))) await toggle.click();
  };
  const library = () => lab.locator('.gene-nav button').filter({ hasText: '提炼' }).click();
  const action = name => lab.getByRole('button', { name, exact: true });
  const feedback = async (label, expected) => {
    const [response] = await Promise.all([
      page.waitForResponse(app.url + '/api/projects/' + id + '/gene-feedback'),
      action(label).click()
    ]);
    assert.equal(response.status(), 200);
    assert.equal(response.request().method(), 'POST');
    const { action: sent, geneId } = response.request().postDataJSON();
    assert.equal(sent, expected);
    assert.equal(geneId, 'pattern-clear-energy');
  };
  // The stage boots twice, competing with the editor for the renderer on software GPUs.
  // Isolate only this preview document. Keep the template, workbench and notebook HTTP routes live.
  await page.route(
    url =>
      url.origin === app.orchestrator.previewOrigin &&
      url.pathname === '/stage.html' &&
      url.searchParams.get('project') === id,
    route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Editor fixture</title>' })
  );
  await page.goto(app.url);
  await open();
  await lab.locator('.gene-nav button').filter({ hasText: '本作' }).click();
  await lab
    .getByText(/三选一/)
    .first()
    .waitFor();
  await library();
  await feedback('提炼', 'learn');
  await action('遗忘').waitFor();
  const saved = JSON.parse(fs.readFileSync(path.join(home, 'gene-notebook.json'), 'utf8'));
  assert.ok(saved.learned.includes('pattern-clear-energy'));
  assert.ok(!JSON.stringify(saved).includes('src/'));
  await page.reload();
  await open();
  await library();
  await feedback('遗忘', 'forget');
  await action('提炼').waitFor();
  const after = await project();
  assert.equal(after.code, before.code);
  assert.equal(after.geneLab.learned.length, 0);
  assert.deepEqual(problems, []);
});

test('gene actions reject invalid projects and offline trials before copying', async t => {
  const wing = await startWing(t, { preferredBrain: 'builtin-synth' });
  const request = await wing.call('/api/memory/taste', {
    action: 'dismiss-card',
    projectId: '../outside',
    geneId: 'drift-release'
  });
  assert.equal(request.status, 409);
  const workspace = new WorkspaceManager({ templatesRoot: wing.gamesRoot });
  const dest = path.join(wing.gamesRoot, 'catch-the-moon', 'inside');
  assert.throws(() => workspace.forkProject({ sourceId: 'catch-the-moon', targetParentDir: dest }), /原作内部/);
  assert.ok(!fs.existsSync(dest));
  const game = '/api/projects/catch-the-moon';
  const before = await wing.call(game);
  const idea = before.geneLab.suggestions[0];
  assert.ok(idea);
  const result = await wing.call(game + '/iterate', {
    prompt: idea.prompt,
    geneId: idea.id,
    geneVersion: before.geneLab.version
  });
  assert.equal(result.status, 503);
  assert.equal((await wing.call('/api/bootstrap')).projects.length, 1);
});

test('the gene lab tries a change on a separate copy and counts only the first keep', async t => {
  const agent = studioAgent(t, 'codex', { FAKE_AGENT_PLAN: '0' });
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: agent.bin },
    studioReviewRounds: 0
  });
  const created = await wing.call('/api/projects/spark-create', { brief: BRIEF });
  assert.equal(created.status, 200, created.error);
  const id = created.project.id;
  const original = `/api/projects/${id}`;
  const before = await wing.call(original);
  assert.equal(before.status, 200, before.error);
  const lab = before.geneLab;
  assert.ok(lab?.suggestions?.length, 'an editable game has gene suggestions');
  assert.equal(typeof lab.version, 'string');
  assert.equal(lab.trial, null);
  const [idea] = lab.suggestions;
  const geneId = idea.id;
  const votes = async () => (await wing.call('/api/bootstrap')).tasteProfile.geneVotes?.[geneId] ?? 0;
  const request = { geneId, geneVersion: lab.version, prompt: idea.prompt };
  const tried = await wing.call(`${original}/iterate`, request);
  assert.equal(tried.status, 200, tried.error);
  assert.equal(tried.autoForked, true);
  assert.notEqual(tried.projectId, id);
  const copy = `/api/projects/${tried.projectId}`;
  const pending = tried.bundle.geneLab;
  assert.equal(pending.trial.state, 'pending');
  assert.equal(pending.trial.id, geneId);
  assert.equal(pending.trial.sourceId, id);
  // The fixture changes the entry on edit. A different project ID alone is not a change to the game.
  const entry = bundle => bundle.sourceFiles.find(file => file.path === 'src/main.ts').content;
  assert.notEqual(entry(tried.bundle), entry(before));
  const after = await wing.call(original);
  assert.equal(entry(after), entry(before));
  assert.equal(after.project.revision, before.project.revision);
  assert.equal(after.geneLab.trial, null);
  assert.equal(after.geneLab.comparison.projectId, tried.projectId);
  assert.equal(after.geneLab.comparison.state, 'pending');
  assert.equal(pending.trial.sourceScope, lab.scope);
  assert.equal(after.geneLab.comparison.scope, pending.scope);
  assert.equal((await wing.call(copy + '?geneScope=' + lab.scope)).status, 409);
  assert.equal((await wing.call(copy + '?geneScope=' + pending.scope)).status, 200);
  assert.equal((await wing.call(original + '/iterate', request)).status, 409);
  assert.equal(await votes(), 0);

  const keep = (geneVersion, compared = true) =>
    wing.call(`${copy}/gene-feedback`, { action: 'keep', geneId, geneVersion, compared });
  assert.equal((await keep(pending.version, false)).status, 409);
  assert.equal(await votes(), 0);
  assert.equal((await keep(`stale-${pending.version}`)).status, 409);
  assert.equal(await votes(), 0);
  const kept = await keep(pending.version);
  assert.equal(kept.status, 200, kept.error);
  assert.equal(kept.bundle.geneLab.trial.state, 'kept');
  assert.equal((await wing.call(original)).geneLab.comparison.state, 'kept');
  assert.equal(kept.tasteProfile.geneVotes[geneId], 1);
  // Replay with the current version so a stale-version guard alone cannot prevent double counting.
  const repeat = await keep(kept.bundle.geneLab.version);
  assert.ok([200, 409].includes(repeat.status), repeat.error);
  assert.equal((await wing.call(copy)).geneLab.trial.state, 'kept');
  assert.equal(await votes(), 1);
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
  // Codex lists its models; the one it calls most capable plans and builds the game.
  const codexHome = tempDir(t, 'studio-codex-home');
  const levels = ['low', 'medium', 'high', 'xhigh'].map(effort => ({ effort }));
  fs.writeFileSync(
    path.join(codexHome, 'models_cache.json'),
    JSON.stringify({
      models: [
        { slug: 'model-quick', description: 'Fast model for everyday work.', supported_reasoning_levels: levels },
        { slug: 'model-best', description: 'Our most capable model.', supported_reasoning_levels: levels },
        { slug: 'model-hidden', description: 'Most capable, hidden.', visibility: 'hide' }
      ]
    })
  );
  const previousHome = process.env.CODEX_HOME;
  process.env.CODEX_HOME = codexHome;
  t.after(() => {
    if (previousHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = previousHome;
  });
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
  // The guide's checks are for what has been built: the turn that only plans is sent none.
  assert.doesNotMatch(first.specification, /<egret_engine_guide>|<egret_engine_card /);
  assert.match(first.specification, new RegExp(BRIEF));
  assert.match(first.specification, /## Built to grow/);
  assert.match(first.specification, /Then the first milestone\.\*\* The creator plays it/);
  // It planned the whole game first, then built its core alone, in the same session.
  const steps = agent.calls().slice(1);
  assert.deepEqual(
    steps.map(call => /^MILESTONE (\d) of (\d): (.+)\./.exec(call.specification)?.slice(1)),
    [['1', '2', '海湾与拾贝'], undefined, undefined]
  );
  // Then it is told once of the slots its code shows that it did not declare.
  assert.match(steps[1].specification, /^Wing could not match the game's art slots to its code/);
  assert.match(steps[1].specification, /shows the slot `seal-hero`, which wing\.game\.json does not declare/);
  // And, its core built, once of the foundation it lacks: the items of the first milestone, not the whole game's.
  assert.match(steps[2].specification, /^Wing checked the game against what a game ready for players has/);
  assert.match(steps[2].specification, /- 中英双语: /);
  assert.doesNotMatch(steps[2].specification, /- 存档与继续: |- 制作人员表: /);
  assert.match(steps[0].specification, /<egret_engine_guide>/);
  assert.ok(steps[0].args.includes('resume') && steps[0].args.includes('thread-studio-1'));
  assert.doesNotMatch(steps[0].specification, /on the skeleton of the whole game/);
  assert.match(steps[0].specification, /This is the version the creator plays first/);
  // Its plan did not say how to tell that a step is done: its builder writes that first. And it may put right the
  // cards of the steps to come.
  assert.match(steps[0].specification, /Before you build, write in this milestone's card in plan\.json/);
  assert.match(steps[0].specification, /read the cards of the milestones to come in plan\.json against what you built/);
  // Planning thinks hardest, a milestone hard, a fix less; Codex had worked with its own settings, at its least effort.
  const worksWith = call => call.args.filter(arg => /^model(_reasoning_effort)?=/.test(arg));
  assert.deepEqual(worksWith(first), ['model="model-best"', 'model_reasoning_effort="xhigh"']);
  assert.deepEqual(worksWith(steps[0]), ['model="model-best"', 'model_reasoning_effort="high"']);
  assert.deepEqual(worksWith(steps[1]), ['model="model-best"', 'model_reasoning_effort="medium"']);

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
  // What the creator does and asks for next is told first; what the game was made of, and with, last.
  assert.match(
    told,
    /- \*\*操作\*\*：.+\n- \*\*搭建步骤\*\*：①海湾与拾贝 ✅  ②潮汐与结局 ⏭\n- \*\*下一步\*\*：「潮汐与结局」/
  );
  assert.match(told, /\n\n- \*\*规模\*\*：一片海湾、8 种贝壳、3 次涨潮\n- \*\*系统\*\*：拾贝、潮汐\n- \*\*设计文档/);
  assert.match(told, /- \*\*工程\*\*：AI 在自己的工作区里写成 \d+ 个模块，画了 [1-9]\d* 张图，在 `assets\/` 里/);
  assert.match(
    told,
    /- \*\*模型与思考强度\*\*：规划 model-best · xhigh（请求值，实际未确认）；搭建 model-best · high（请求值，实际未确认）；修改 model-best · medium（2 轮）（请求值，实际未确认）/
  );
  // The design the game is built to, and its rule tests as Wing ran them.
  assert.match(told, /- \*\*设计文档\*\*：`design\.md` 写了 7 节，美术 4 项、声音 3 项、验收 2 条/);
  assert.match(told, /- \*\*规则测试\*\*：1 个全部通过（1 个文件）/);
  assert.ok(fs.existsSync(path.join(wing.gamesRoot, id, 'tests', 'shells.test.ts')), 'the tests stay with the game');
  assert.ok(fs.existsSync(path.join(wing.gamesRoot, id, 'design.md')), 'the design stays with the game');

  // The next milestone waits on the co-director's desk, and building it is an edit of the game.
  const card = (await wing.call(`/api/projects/${id}`)).coDirectorCards[0];
  assert.deepEqual(
    { kind: card.kind, title: card.title, milestone: card.milestone, actionPrompt: card.actionPrompt },
    { kind: 'milestone', title: '搭建「潮汐与结局」', milestone: 1, actionPrompt: '继续搭建第 2 步：潮汐与结局' }
  );

  // The creator edits the roadmap: adds a step, moves it ahead, then skips it; a step built cannot be skipped.
  const titles = response => response.bundle.project.plan.milestones.map(milestone => milestone.title);
  const added = await wing.call(`/api/projects/${id}/roadmap`, {
    action: 'add',
    title: '外交与结盟',
    build: '与邻国结盟'
  });
  assert.deepEqual(titles(added), ['海湾与拾贝', '潮汐与结局', '外交与结盟']);
  const moved = await wing.call(`/api/projects/${id}/roadmap`, { action: 'up', index: 2 });
  assert.deepEqual(titles(moved), ['海湾与拾贝', '外交与结盟', '潮汐与结局']);
  assert.equal(moved.bundle.coDirectorCards[0].title, '搭建「外交与结盟」');
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8')).milestones.map(milestone => milestone.title),
    ['海湾与拾贝', '外交与结盟', '潮汐与结局']
  );
  const refused = await wing.call(`/api/projects/${id}/roadmap`, { action: 'skip', index: 0 });
  assert.equal(refused.status, 400);
  assert.equal(refused.code, 'ROADMAP_INVALID');
  const skipped = await wing.call(`/api/projects/${id}/roadmap`, { action: 'skip', index: 1 });
  assert.deepEqual(titles(skipped), ['海湾与拾贝', '潮汐与结局']);

  const grown = await wing.call(`/api/projects/${id}/iterate`, {
    prompt: card.actionPrompt,
    milestone: card.milestone
  });
  assert.equal(grown.status, 200, grown.error);
  const asked = agent.calls().findLast(call => /# Change this game in Egret Wing/.test(call.specification));
  assert.match(asked.specification, /Build milestone 2 of 2 of plan\.json: 潮汐与结局\./);
  // The last milestone made the game whole, and it was asked once for all a game ready for players has.
  assert.match(agent.calls().at(-1).specification, /^Wing checked the game against what a game ready for players has/);
  assert.match(asked.specification, /This is the last milestone/);
  assert.match(fs.readFileSync(path.join(dir, 'src', 'main.ts'), 'utf8'), /milestone 2: the tide/);
  assert.deepEqual(
    grown.project.plan.milestones.map(milestone => milestone.done),
    [true, true]
  );
  assert.match(
    grown.assistantMessage.text,
    /🧱 第 2 步「潮汐与结局」已搭建。\n- \*\*不满意这一步\*\*：.+\n- \*\*搭建步骤\*\*：①海湾与拾贝 ✅  ②潮汐与结局 ✅/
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
  assert.match(path.basename(first.cwd), /^studio-/);
  // Edits in its folder are accepted; its file tools are named for the session, none is approved by its bare name,
  // and the limits on the folders it may reach come with the command (tests/agent-confinement.test.mjs).
  const option = name => first.args[first.args.indexOf(name) + 1];
  assert.equal(option('--permission-mode'), 'acceptEdits');
  assert.equal(option('--tools'), 'Read,Write,Edit,Glob,Grep,TodoWrite');
  assert.equal(option('--setting-sources'), 'user');
  assert.ok(first.args.includes('--strict-mcp-config'));
  assert.deepEqual(
    { ...JSON.parse(option('--settings')).permissions, deny: undefined },
    {
      defaultMode: 'acceptEdits',
      disableBypassPermissionsMode: 'disable',
      blockReadsOutsideWorkingDirectories: true,
      blockWritesOutsideWorkingDirectories: true,
      deny: undefined
    }
  );
  assert.equal(JSON.parse(option('--settings')).disableAllHooks, true);
  assert.ok(!first.args.includes('--allowedTools'));
  for (const tool of ['Read', 'Write', 'Edit', 'Bash']) assert.ok(!first.args.includes(tool), tool);
  // One turn writes the game; the next is told of the slots its code shows that it did not declare, and the last of
  // the foundation it lacks.
  assert.equal(claude.calls().length, 3);
  assert.match(claude.calls()[2].specification, /^Wing checked the game against what a game ready for players has/);
  assert.match(claude.calls()[1].specification, /^Wing could not match the game's art slots to its code/);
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
  // The creator fixed the speed by hand, and the game has a style picture its art follows.
  await wing.call(`/api/projects/${id}/pins`, { key: 'speed', value: 3 });
  fs.writeFileSync(path.join(dir, 'assets', 'style.png'), magentaPicture(16));

  const edited = await wing.call(`/api/projects/${id}/iterate`, { prompt: '在岸边挂一盏灯笼' });
  assert.equal(edited.status, 200, edited.error);
  const call = agent.calls().at(-1);
  assert.ok(call.args.includes('workspace-write'));
  assert.match(path.basename(call.cwd), /^studio-/);
  assert.notEqual(call.cwd, dir, 'the agent works on a copy');
  assert.match(call.specification, /# Change this game in Egret Wing/);
  assert.match(call.specification, /在岸边挂一盏灯笼/);
  assert.match(call.specification, /Keep these values in `tuning\.json`: `speed`/);
  assert.match(call.specification, /\*\*One style\.\*\* Before any other picture, draw `assets\/style\.png`/);
  // Codex is shown the style picture with the request.
  assert.ok(
    call.pictures.some(picture => path.basename(picture.file) === 'style.png' && picture.bytes > 0),
    JSON.stringify(call.pictures)
  );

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
  // The lantern the agent declared is in the game's own wing.game.json, which its code and tests read.
  assert.deepEqual(
    edited.patchedFiles.map(file => file.file),
    ['src/main.ts', 'assets/lantern.svg', 'tuning.json', 'wing.game.json']
  );
  assert.ok(
    JSON.parse(fs.readFileSync(path.join(dir, 'wing.game.json'), 'utf8')).slots.some(slot => slot.id === 'lantern')
  );
  assert.ok(edited.patchedFiles[0].addedLines >= 1);
  assert.equal(edited.project.revision, 2);
  // The reply is the agent's line about the change, then what Wing did, which the agent cannot report.
  const reply = edited.assistantMessage.text;
  assert.match(
    reply,
    /^在岸边挂了一盏会发光的灯笼\n\n- \*\*改动\*\*：本机 OpenAI Codex CLI 在游戏的副本里改了 4 个文件/
  );
  assert.doesNotMatch(reply, /尚未应用|补丁/);

  // The Studio pass and the later metadata/history pass belong to one author action.
  const current = await wing.call('/api/projects/' + id);
  const change = async (body, owner = current.project.projectKey, status = 200) => {
    const res = await fetch(wing.app.url + '/api/projects/' + id + '/agent-change', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-wing-project-key': owner },
      body: JSON.stringify(body)
    });
    const result = await res.json();
    assert.equal(res.status, status, result.error);
    if (status === 200) assert.deepEqual(result.bundle.agentChange, result.agentChange);
    return result.agentChange;
  };
  const saved = current.agentChange;
  assert.equal(saved?.direction, 'undo');
  for (const file of ['src/main.ts', 'assets/lantern.svg', 'slots.json', 'wing.project.json', '.wing/revisions.json'])
    assert.ok(saved.files.includes(file), file);
  await change(saved, 'wrong-owner', 409);
  const redo = await change(saved);
  await change(saved, current.project.projectKey, 409);
  assert.equal(redo.direction, 'redo');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'wing.project.json'), 'utf8')).revision, 1);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'src/main.ts'), 'utf8'), /a lantern by the shore/);
  assert.ok(!fs.existsSync(path.join(dir, 'assets', 'lantern.svg')));
  assert.equal((await change(redo)).direction, 'undo');
  assert.match(fs.readFileSync(path.join(dir, 'src/main.ts'), 'utf8'), /a lantern by the shore/);
  assert.ok(fs.existsSync(path.join(dir, 'assets', 'lantern.svg')));

  // 「重新生成这个游戏」makes the game anew from its description, what the creator asked since and what they put on its
  // roadmap or took off it.
  for (const change of [
    { action: 'add', title: '夜里的海滩', build: '天黑以后贝壳会发光' },
    { action: 'add', title: '灯塔' },
    { action: 'skip', index: 3, title: '灯塔' }
  ]) {
    const edited = await wing.call(`/api/projects/${id}/roadmap`, change);
    assert.equal(edited.status, 200, edited.error);
  }
  const again = await wing.call(`/api/projects/${id}/iterate`, { prompt: '重新生成这个游戏，节奏快一点' });
  assert.equal(again.status, 200, again.error);
  assert.equal(again.regenerated, true);
  const made = agent.calls().findLast(call => call.specification.includes('# Build this game in Egret Wing'));
  assert.ok(made, 'the new game was asked for');
  assert.match(made.specification, new RegExp(BRIEF));
  assert.match(made.specification, /创作者之后提过这些修改，新版本也要做到：\n- 在岸边挂一盏灯笼/);
  assert.match(
    made.specification,
    /创作者自己在路线图里加过这些，新版本也要做到：\n- 夜里的海滩：天黑以后贝壳会发光\n\n/
  );
  assert.match(made.specification, /创作者把路线图里的这些收了起来，新版本先不做：\n- 灯塔\n\n/);
  assert.match(made.specification, /这次重新生成时，创作者补充：节奏快一点/);
  assert.equal(again.project.id, id);
  assert.equal(again.project.title, '海湾拾贝');
  assert.equal(again.project.revision, 3);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'src', 'main.ts'), 'utf8'), /a lantern by the shore/);
  assert.ok(!fs.readdirSync(wing.gamesRoot).some(name => name.startsWith('studio-')));
  assert.match(
    again.assistantMessage.text,
    /按游戏最初的描述、你之后提过的 1 条修改、你自己加的 1 步、这次的补充从头写成/
  );
  assert.match(again.assistantMessage.text, /r2 留在修订历史里/);
  // Made anew as it was made at first: its core, with the rest to come.
  assert.match(again.assistantMessage.text, /- \*\*搭建步骤\*\*：①海湾与拾贝 ✅  ②潮汐与结局 ⏭/);
  assert.equal(again.project.plan.milestones.length, 2);
  // Made of this one, the next game is told of them too, though this one's roadmap has neither.
  assert.deepEqual(
    [again.project.plan.added, again.project.plan.aside].map(steps => steps.map(step => step.title)),
    [['夜里的海滩'], ['灯塔']]
  );
  // What was found of the old game is not told of the new one.
  const { lastBuild } = (await wing.call(`/api/projects/${id}/health`)).health;
  assert.deepEqual([lastBuild.kind, lastBuild.builds, lastBuild.complete], ['create', 1, false]);
  // 「继续搭建」, in the creator's words, builds the next milestone.
  const next = await wing.call(`/api/projects/${id}/iterate`, { prompt: '继续搭建' });
  assert.equal(next.status, 200, next.error);
  const building = agent.calls().findLast(call => /# Change this game in Egret Wing/.test(call.specification));
  assert.match(building.specification, /Build milestone 2 of 2 of plan\.json/);
  // The last milestone makes the game whole: it is asked once for all a game ready for players has, saves included.
  assert.match(agent.calls().at(-1).specification, /^Wing checked the game against what a game ready for players has/);
  assert.match(agent.calls().at(-1).specification, /- 存档与继续: /);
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
  // One that goes on to ask for the next step of the roadmap makes nothing anew, and neither does the step's button.
  assert.equal(regenerationOf({ prompt: '重做一下，第一关太难，继续搭建' }), null);
  assert.equal(regenerationOf({ prompt: '重新生成', milestone: 1 }), null);
  // The next milestone is asked for in a few words; a request about something in particular is an edit.
  for (const next of ['继续搭建', '继续搭建第 2 步：潮汐', '做下一步', '下一步', '继续做', '搭建下一步吧']) {
    assert.ok(nextStepRequest(next), next);
  }
  for (const edit of ['继续做战斗的特效', '继续把战斗做难一点', '下一步要加天气吗', '先不要继续搭建']) {
    assert.ok(!nextStepRequest(edit), edit);
  }
  // What the creator says besides asking for it goes with the step, wherever in the sentence it is.
  const said = {
    继续搭建: '',
    '继续搭建第 2 步：潮汐': '',
    '继续搭建，敌人太快': '敌人太快',
    '继续搭建下一步，把船改大': '把船改大',
    '继续做下去': '',
    '敌人太快，继续搭建': '敌人太快',
    '贝壳难找。音乐也太吵，继续做下一步吧。': '贝壳难找。音乐也太吵'
  };
  for (const [prompt, words] of Object.entries(said)) assert.equal(stepWords(prompt), words, prompt);
});

test('working folders an earlier Wing left behind are cleared, and a recent one is left', async t => {
  const wing = await startWing(t);
  const make = (name, hoursAgo) => {
    const dir = path.join(wing.gamesRoot, name);
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    const at = new Date(Date.now() - hoursAgo * 3600 * 1000);
    fs.utimesSync(dir, at, at);
    return dir;
  };
  make('studio-left-behind', 8);
  make('studio-still-working', 1);
  assert.deepEqual(wing.app.orchestrator.clearLeftWorkspaces(), ['studio-left-behind']);
  assert.ok(fs.existsSync(path.join(wing.gamesRoot, 'studio-still-working')));
  assert.ok(fs.existsSync(path.join(wing.gamesRoot, 'catch-the-moon')), 'a game is never cleared');
});

test('a made game is moved into place even when a program left running holds its working folder', async t => {
  const root = tempDir(t, 'move-held');
  const from = path.join(root, 'studio-held');
  const to = path.join(root, 'made-game');
  fs.mkdirSync(path.join(from, 'src'), { recursive: true });
  fs.writeFileSync(path.join(from, 'src', 'main.ts'), 'export {};\n');
  // On Windows a server the agent left running in the folder refuses the move and the removal alike.
  const { renameSync, rmSync } = fs;
  const held = target => path.resolve(String(target)).startsWith(from);
  fs.renameSync = (a, b) => {
    if (held(a)) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
    return renameSync(a, b);
  };
  fs.rmSync = (target, options) => {
    if (held(target)) throw Object.assign(new Error('EPERM, Permission denied'), { code: 'EPERM' });
    return rmSync(target, options);
  };
  let gone;
  try {
    gone = await moveFolder(from, to, { tries: 2, pauseMs: 1 });
  } finally {
    Object.assign(fs, { renameSync, rmSync });
  }
  assert.equal(gone, false);
  assert.equal(fs.readFileSync(path.join(to, 'src', 'main.ts'), 'utf8'), 'export {};\n');
  assert.ok(fs.existsSync(from), 'the folder left behind waits for clearLeftWorkspaces');
  // Free, the folder is moved.
  const free = path.join(root, 'studio-free');
  fs.mkdirSync(free);
  assert.equal(await moveFolder(free, path.join(root, 'moved')), true);
  assert.ok(!fs.existsSync(free) && fs.existsSync(path.join(root, 'moved')));
});

test('AI Center keeps the studio settings, and a playtest picture is made small for the creator', async t => {
  const wing = await startWing(t);
  // Fresh sessions are off until they are asked for; the consistency review runs after a whole build.
  const first = (await wing.call('/api/byok')).byokStatus.studio;
  assert.equal(first.freshSessions, false);
  assert.equal(first.heroRounds, 0);
  assert.equal(first.consistencyReview, 'whole');
  const saved = await wing.call('/api/byok', {
    studio: false,
    studioReviewRounds: 3,
    studioHeroRounds: 1,
    studioAutoplaySeconds: 40,
    studioFreshSessions: true,
    studioConsistencyReview: 'all'
  });
  const { agents, ...studio } = saved.byokStatus.studio;
  // The stall time and Codex's sandbox mode keep their defaults until they are set (tests/studio-reliability.test.mjs).
  assert.deepEqual(studio, {
    on: false,
    reviewRounds: 3,
    heroRounds: 1,
    autoplaySeconds: 40,
    freshSessions: true,
    stallMinutes: 20,
    codexSandbox: 'auto',
    consistencyReview: 'all'
  });
  // Each agent's models and efforts, phase by phase, come with the settings (tests/agent-models.test.mjs).
  assert.deepEqual(Object.keys(agents), ['codex', 'claude']);
  // Out of range, a setting is held to its bounds; one left out, or one Wing does not know, keeps what was saved.
  const bounded = await wing.call('/api/byok', {
    studio: true,
    studioReviewRounds: 9,
    studioHeroRounds: 9,
    studioAutoplaySeconds: 600,
    studioStallMinutes: 999,
    codexSandbox: 'unelevated',
    studioConsistencyReview: 'sometimes'
  });
  const { agents: _, ...held } = bounded.byokStatus.studio;
  assert.deepEqual(held, {
    on: true,
    reviewRounds: 4,
    heroRounds: 2,
    autoplaySeconds: 60,
    freshSessions: true,
    stallMinutes: 240,
    codexSandbox: 'unelevated',
    consistencyReview: 'all'
  });
  // A mode Wing does not know keeps the one saved.
  assert.equal((await wing.call('/api/byok', { codexSandbox: 'none' })).byokStatus.studio.codexSandbox, 'unelevated');
  const off = await wing.call('/api/byok', { studioFreshSessions: false, studioConsistencyReview: 'off' });
  assert.equal(off.byokStatus.studio.freshSessions, false);
  assert.equal(off.byokStatus.studio.consistencyReview, 'off');

  const file = path.join(tempDir(t, 'thumbnail'), 'shot.png');
  fs.writeFileSync(file, magentaPicture(16));
  const small = thumbnailOf(file, 8);
  assert.match(small, /^data:image\/png;base64,/);
  const picture = decodePngToRgba(Buffer.from(small.split(',')[1], 'base64'));
  assert.deepEqual([picture.width, picture.height], [8, 8]);
  // The middle of the picture stays blue and its edge magenta.
  assert.deepEqual([...picture.rgba.subarray((4 * 8 + 4) * 4, (4 * 8 + 4) * 4 + 3)], [30, 120, 200]);
  assert.deepEqual([...picture.rgba.subarray(0, 3)], [255, 0, 255]);
  assert.equal(thumbnailOf(path.join(path.dirname(file), 'missing.png')), null);
});

test('a main model that passes its test is kept at once, one that fails is not, and Wing says which', async t => {
  // A stand-in for DeepSeek's chat interface that answers one key and refuses the rest.
  let accepted = 'good-key';
  const gateway = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      const ok = req.headers.authorization === `Bearer ${accepted}`;
      res.statusCode = ok ? 200 : 401;
      res.end(JSON.stringify(ok ? { choices: [{ message: { content: 'pong' } }] } : { error: 'invalid key' }));
    });
  });
  await new Promise(resolve => gateway.listen(0, '127.0.0.1', resolve));
  t.after(() => gateway.close());
  const baseUrl = `http://127.0.0.1:${gateway.address().port}/v1`;
  const wing = await startWing(t);
  // A key in the environment would be a main model already.
  const catalog = (await wing.call('/api/byok')).byokStatus.catalog;
  const names = [...catalog.map(spec => spec.envVar), 'ARK_API_KEY', 'VOLCENGINE_API_KEY'].filter(Boolean);
  const environment = Object.fromEntries(names.map(name => [name, process.env[name]]));
  for (const name of names) delete process.env[name];
  t.after(() => {
    for (const [name, value] of Object.entries(environment)) if (value !== undefined) process.env[name] = value;
  });
  const status = async () => (await wing.call('/api/byok')).byokStatus;
  assert.deepEqual((await status()).mainModel, { configured: false, offline: false });

  // A key that fails is not saved.
  const failed = await wing.call('/api/byok/ping', {
    providerId: 'deepseek',
    draft: { apiKey: 'typo-key', baseUrl, textModel: 'deepseek-flash' }
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.saved, false);
  assert.equal((await status()).mainModel.configured, false);

  // A key that works is saved with its test, and holds for the next start of Wing.
  const passed = await wing.call('/api/byok/ping', {
    providerId: 'deepseek',
    draft: { apiKey: 'good-key', baseUrl, textModel: 'deepseek-flash' }
  });
  assert.equal(passed.ok, true);
  assert.equal(passed.saved, true);
  assert.equal(passed.byokStatus.mainModel.id, 'deepseek');
  assert.equal(passed.byokStatus.mainModel.checked.ok, true);
  assert.equal(passed.byokStatus.providers.deepseek.maskedKey.includes('••••'), true);
  const { MultimodalByokHub } = await import('../server/multimodal-byok.mjs');
  const restarted = new MultimodalByokHub().getPublicStatus().mainModel;
  assert.equal(restarted.configured, true);
  assert.equal(restarted.id, 'deepseek');
  assert.equal(restarted.textModel, 'deepseek-flash');
  assert.equal(restarted.checked.ok, true);

  // Another model is a setting not yet tested.
  const changed = await wing.call('/api/byok', { providers: { deepseek: { textModel: 'deepseek-v4-pro' } } });
  assert.equal(changed.byokStatus.mainModel.checked, null);

  // A failed test of the saved key is recorded, and the key is kept.
  accepted = 'another-key';
  const stopped = await wing.call('/api/byok/ping', { providerId: 'deepseek', draft: {} });
  assert.equal(stopped.ok, false);
  assert.equal(stopped.byokStatus.mainModel.configured, true);
  assert.equal(stopped.byokStatus.mainModel.checked.ok, false);
  assert.match(stopped.byokStatus.mainModel.checked.message, /401/);

  // The offline templates, chosen in AI Center, are no main model and no omission.
  const offline = await wing.call('/api/byok', { preferredBrain: 'builtin-synth' });
  assert.deepEqual(offline.byokStatus.mainModel, { configured: false, offline: true });
});

/** A real static GLB, with a short translation track shared by the named clips when a service supplies animation. */
function glbWithClips(names = []) {
  const { glb } = compileParametricModel({ parts: [{ shape: 'box' }] });
  if (!names.length) return glb;
  const jsonEnd = 20 + glb.readUInt32LE(12);
  const doc = JSON.parse(glb.subarray(20, jsonEnd));
  const original = glb.subarray(jsonEnd + 8);
  const track = Buffer.from(Float32Array.from([0, 1, 0, 0, 0, 0, 1, 0]).buffer);
  const bin = Buffer.concat([original, track]);
  doc.buffers[0].byteLength = bin.length;
  const offset = doc.bufferViews.length;
  doc.bufferViews.push(
    { buffer: 0, byteOffset: original.length, byteLength: 8 },
    { buffer: 0, byteOffset: original.length + 8, byteLength: 24 }
  );
  const input = doc.accessors.length;
  doc.accessors.push(
    { bufferView: offset, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] },
    { bufferView: offset + 1, componentType: 5126, count: 2, type: 'VEC3' }
  );
  doc.animations = names.map(name => ({
    name,
    channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }],
    samplers: [{ input, output: input + 1 }]
  }));
  const json = Buffer.from(JSON.stringify(doc));
  const chunk = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const header = Buffer.from(glb.subarray(0, 20));
  header.writeUInt32LE(28 + chunk.length + bin.length, 8);
  header.writeUInt32LE(chunk.length, 12);
  const binHeader = Buffer.from(glb.subarray(jsonEnd, jsonEnd + 8));
  binHeader.writeUInt32LE(bin.length);
  return Buffer.concat([header, chunk, binHeader, bin]);
}

/**
 * A stand-in for a cloud 3D service's task interface: `routes` answers each `METHOD path` with a body, or a function
 * of the request's JSON body. Every task runs once before it ends, and every request is kept with its body.
 */
async function modelServiceStandIn(t, routes) {
  const requests = [];
  const seen = new Map();
  const service = http.createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    const body = text ? JSON.parse(text) : undefined;
    requests.push({ method: req.method, url: req.url, body, auth: req.headers.authorization });
    const route = routes[`${req.method} ${req.url}`];
    if (route === undefined) {
      res.statusCode = 404;
      res.end('{"message":"no such route"}');
      return;
    }
    const answer =
      typeof route === 'function' ? route(body, { base: `http://127.0.0.1:${service.address().port}` }) : route;
    if (Buffer.isBuffer(answer)) {
      res.end(answer);
      return;
    }
    // A task is still running the first time it is asked after.
    if (answer?.running) {
      const times = (seen.get(req.url) || 0) + 1;
      seen.set(req.url, times);
      if (times === 1) {
        res.end(JSON.stringify(answer.running));
        return;
      }
      res.end(JSON.stringify(answer.done));
      return;
    }
    if (answer?.status) res.statusCode = answer.status;
    res.end(JSON.stringify(answer?.status ? answer.body : answer));
  });
  await new Promise(resolve => service.listen(0, '127.0.0.1', resolve));
  t.after(() => service.close());
  return { base: `http://127.0.0.1:${service.address().port}`, requests };
}

/** A 3D game of a banner, a knight and a city, in the games of a workbench, for its models to be made. */
function knightGame(wing) {
  const dir = path.join(wing.gamesRoot, 'knight-3d');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id: 'knight-3d', title: '骑士', mode: '3d', width: 960, height: 540, revision: 1 })
  );
  fs.writeFileSync(
    path.join(dir, 'slots.json'),
    JSON.stringify({
      slots: [
        { id: 'banner', label: '旗', kind: 'model3d', prompt: 'a silk war banner on a pole' },
        { id: 'hero', label: '骑士', kind: 'model3d', prompt: 'an armored knight in ink-wash style' },
        { id: 'city', label: '城池', kind: 'model3d', prompt: 'a walled city of grey stone' },
        { id: 'theme-bgm', kind: 'audio_bgm' }
      ]
    })
  );
  // The city's model reaches every city the code places, so it is made first; then the knight, placed by its name.
  fs.writeFileSync(
    path.join(dir, 'game.mjs'),
    [
      "wing.slot3d('hero', { width: 1 });",
      "for (const c of cities) wing.slot3d('city-' + c.id, { width: 2 });",
      'wing.slot3d(pickFlag(), {});'
    ].join('\n')
  );
  return dir;
}

test("a 3D game's empty model slots are made by the cloud 3D service, its figures rigged and given moves", async t => {
  // Tripo's v3 interface: each model is a task; the knight's is checked, rigged and given five moves, each a task.
  let made = 0;
  const moves = ['Idle', 'Walk', 'Slash', 'Jump'];
  const tripo = await modelServiceStandIn(t, {
    'POST /generation/text-to-model': () => ({ code: 0, data: { task_id: `model-${++made}` } }),
    ...Object.fromEntries(
      [1, 2, 3].map(n => [
        `GET /tasks/model-${n}`,
        (_, { base }) => ({
          running: { code: 0, data: { status: 'running' } },
          done: { code: 0, data: { status: 'success', output: { model_url: `${base}/model.glb` } } }
        })
      ])
    ),
    'POST /animations/rig-check': { code: 0, data: { task_id: 'check-1' } },
    'GET /tasks/check-1': {
      running: { code: 0, data: { status: 'queued' } },
      done: { code: 0, data: { status: 'success', output: { riggable: true, rig_type: 'biped' } } }
    },
    'POST /animations/rig': { code: 0, data: { task_id: 'rig-1' } },
    'GET /tasks/rig-1': {
      running: { code: 0, data: { status: 'running' } },
      done: { code: 0, data: { status: 'success', output: { model_url: 'unused' } } }
    },
    'POST /animations/retarget': { code: 0, data: { task_id: 'moves-1' } },
    'GET /tasks/moves-1': (_, { base }) => ({
      running: { code: 0, data: { status: 'running' } },
      done: { code: 0, data: { status: 'success', output: { model_url: `${base}/animated.glb` } } }
    }),
    'GET /model.glb': glbWithClips(),
    'GET /animated.glb': glbWithClips(moves)
  });
  // Settings an earlier Wing saved: the v2 address and a model Tripo retired. The creator lets Tripo work unasked.
  const wing = await startWing(t, {
    preferred3dProvider: 'tripo',
    autoFill3dModels: true,
    tripo: { apiKey: 'test-key', baseUrl: tripo.base, model3d: 'v2.5-20250123' }
  });
  // The new-game window hears which service will make a new 3D game's models; one Wing cannot follow is none.
  assert.deepEqual((await wing.call('/api/byok')).byokStatus.modelService, { id: 'tripo', name: 'Tripo 3D' });
  const dir = knightGame(wing);
  const arrived = [];
  const progress = [];
  wing.app.orchestrator.reportProgress = (_, stage, text) => progress.push(text);
  const tried = await wing.app.orchestrator.fillModelSlots('knight-3d', {
    onSlot: slot => arrived.push(slot.id),
    pollMs: 10
  });
  assert.equal(tried.length, 3, JSON.stringify(tried));
  assert.deepEqual(arrived, ['city', 'hero', 'banner']);
  // Each is made with Tripo's current model, from its description; the retired model is not asked for.
  const asked = tripo.requests.filter(request => request.url === '/generation/text-to-model');
  assert.deepEqual(
    asked.map(request => request.body),
    [
      { model: 'v3.1-20260211', prompt: 'a walled city of grey stone' },
      { model: 'v3.1-20260211', prompt: 'an armored knight in ink-wash style' },
      { model: 'v3.1-20260211', prompt: 'a silk war banner on a pole' }
    ]
  );
  // The key goes to the interface, not to the addresses its files are downloaded from.
  for (const request of tripo.requests)
    assert.equal(request.auth, request.url.endsWith('.glb') ? undefined : 'Bearer test-key', request.url);
  // Only the knight, a figure by its name, is checked, rigged as Tripo found it, and given five moves in place.
  const body = url => tripo.requests.find(request => request.method === 'POST' && request.url === url)?.body;
  assert.equal(tripo.requests.filter(request => request.url === '/animations/rig-check').length, 1);
  assert.deepEqual(body('/animations/rig-check'), { input: 'model-2' });
  assert.deepEqual(body('/animations/rig'), {
    input: 'model-2',
    model: 'v3.0-20260909',
    rig_type: 'biped',
    out_format: 'glb'
  });
  assert.deepEqual(body('/animations/retarget'), {
    input: 'rig-1',
    animations: ['preset:idle', 'preset:walk', 'preset:slash', 'preset:jump'],
    out_format: 'glb',
    export_with_geometry: true,
    animate_in_place: true
  });
  const knight = tried.find(entry => entry.id === 'hero');
  assert.match(knight.glbUrl, /^\/games-live\/knight-3d\/assets\/hero-\d+\.glb$/);
  assert.deepEqual(knight.clips, moves);
  const slots = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8')).slots;
  const hero = slots.find(slot => slot.id === 'hero');
  assert.equal(hero.glbUrl, knight.glbUrl);
  assert.match(hero.lastProvider, /^Tripo 3D/);
  assert.equal(hero.rigBody, 'biped');
  assert.deepEqual(hero.clips, moves);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'assets', path.basename(knight.glbUrl))), glbWithClips(moves));
  // The city and the banner keep the model as made.
  const city = slots.find(slot => slot.id === 'city');
  assert.deepEqual(fs.readFileSync(path.join(dir, 'assets', path.basename(city.glbUrl))), glbWithClips());
  assert.equal(city.clips, undefined);
  // The creator hears each step of the knight and the moves it was given.
  assert.ok(progress.includes('🦴 正在给「骑士」的模型绑骨骼…'), progress.join('\n'));
  assert.ok(progress.includes('🦴「骑士」的模型绑好了骨骼，带 4 段动作：Idle、Walk、Slash、Jump'));
  // A slot with its model is not made again.
  assert.deepEqual(await wing.app.orchestrator.fillModelSlots('knight-3d', { pollMs: 10 }), []);
});

test("with a 3D service's key alone a game's models wait, and a click in the art panel makes one with any service", async t => {
  // Settings of a creator who had a key before the choice existed: nothing says Wing may spend its credits unasked.
  const services = ['tripo', 'meshy', 'hunyuan3d', 'rodin'];
  const wing = await startWing(t, {
    preferred3dProvider: 'auto',
    ...Object.fromEntries(services.map(id => [id, { apiKey: 'test-key', baseUrl: 'http://127.0.0.1:9' }]))
  });
  const dir = knightGame(wing);
  const file = path.join(dir, 'slots.json');
  const { byok, orchestrator } = wing.app;
  const made = [];
  byok.modelService = id => ({
    make: async () => {
      made.push(id);
      return `${id}-task`;
    }
  });
  byok.awaitModelTask = async ({ projectDir, slotId }) => {
    fs.mkdirSync(path.join(projectDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(projectDir, 'assets', 'model.glb'), glbWithClips());
    return { glbUrl: `/games-live/${slotId}/assets/model.glb` };
  };
  const progress = [];
  orchestrator.reportProgress = (_, stage, text) => progress.push([stage, text]);

  const before = fs.readFileSync(file, 'utf8');
  assert.deepEqual(await orchestrator.fillModelSlots('knight-3d', { pollMs: 10 }), []);
  assert.deepEqual(made, [], 'nothing is asked of the service');
  assert.equal(fs.readFileSync(file, 'utf8'), before, 'and the game stays as the code built it');
  // The creator hears which slots could be made, the city every city shares first, by which service, and where.
  assert.equal(progress.length, 1);
  assert.equal(progress[0][0], 'model');
  assert.match(
    progress[0][1],
    /可以用 Tripo 做 3 个模型槽位：「城池」「骑士」「旗」。.*美术面板逐个点「生成 3D 模型」.*「自动生成 3D 模型」/
  );
  const status = (await wing.call('/api/byok')).byokStatus;
  assert.equal(status.autoFill3dModels, false);
  assert.deepEqual(status.modelService, { id: 'tripo', name: 'Tripo 3D' });

  // The click is now the way to a model: for the service of the route, and for each service the slot may pick.
  const settled = async provider => {
    for (let i = 0; i < 200; i++) {
      const slot = JSON.parse(fs.readFileSync(file, 'utf8')).slots.find(entry => entry.id === 'hero');
      if (slot.glbUrl && !slot.taskId) return slot;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    return assert.fail(`no model from ${provider}`);
  };
  for (const provider of [undefined, ...services]) {
    const answer = await wing.call('/api/projects/knight-3d/slots/hero/generate', provider ? { provider } : {});
    assert.equal(answer.taskId, `${provider || 'tripo'}-task`, JSON.stringify(answer));
    assert.match((await settled(provider)).glbUrl, /^\/games-live\/knight-3d\/assets\/hero-\d+\.glb$/);
    // As the panel's「还原默认」does: the code's own model is back, and the slot waits again.
    const cleared = await wing.call('/api/projects/knight-3d/slots/hero/upload', { clear: true });
    assert.equal(cleared.status, 200, JSON.stringify(cleared));
  }
  assert.deepEqual(made, ['tripo', ...services]);
  progress.length = 0;

  // Turned on in AI Center, the service makes the models unasked; turned off meanwhile, the rest are not paid for.
  await wing.call('/api/byok', { autoFill3dModels: true });
  assert.match(orchestrator.byok.getPublicStatus().omniPlan.tasks.model3d.badge, /自动生成/);
  made.length = 0;
  const wait = byok.awaitModelTask;
  byok.awaitModelTask = async options => {
    await wing.call('/api/byok', { autoFill3dModels: false });
    return wait(options);
  };
  const tried = await orchestrator.fillModelSlots('knight-3d', { pollMs: 10 });
  assert.deepEqual(
    tried.map(entry => entry.id),
    ['city']
  );
  assert.deepEqual(made, ['tripo']);
});

test("a game's lines are voiced after it is made, and a line the code says without its words is told", async t => {
  const voiced = [];
  const elevenlabs = await modelServiceStandIn(t, {
    'POST /text-to-speech/6WwXjDDEMyNmFG95zycZ': body => {
      voiced.push(body.text);
      return Buffer.from(`ID3 ${body.text}`);
    }
  });
  const wing = await startWing(t, { elevenlabs: { apiKey: 'e', baseUrl: elevenlabs.base } });
  const dir = path.join(wing.gamesRoot, 'mahjong');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id: 'mahjong', title: '雀室', mode: '2d', width: 960, height: 540, revision: 1 })
  );
  fs.writeFileSync(
    path.join(dir, 'slots.json'),
    JSON.stringify({
      slots: [
        { id: 'voice-mei-pong', kind: 'audio_voice', label: '小美·碰', line: '碰！', prompt: '活泼的年轻女孩' },
        { id: 'voice-chen-win', kind: 'audio_voice', label: '老陈·胡', line: '胡了，清一色！', prompt: '老先生' },
        { id: 'voice-ade-hello', kind: 'audio_voice', label: '阿德·招呼', line: '', prompt: '沉稳的中年人' },
        { id: 'sfx-tile', kind: 'audio_sfx', sounds: ['tile'] }
      ]
    })
  );
  const tried = await wing.app.orchestrator.fillVoiceSlots('mahjong');
  assert.deepEqual(voiced, ['碰！', '胡了，清一色！']);
  assert.deepEqual(
    tried.map(entry => entry.id),
    ['voice-mei-pong', 'voice-chen-win']
  );
  const slots = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8')).slots;
  const pong = slots.find(slot => slot.id === 'voice-mei-pong');
  assert.match(pong.url, /^\/games-live\/mahjong\/assets\/voice-mei-pong-\d+\.mp3$/);
  assert.equal(fs.readFileSync(path.join(dir, 'assets', path.basename(pong.url)), 'utf8'), 'ID3 碰！');
  // A voiced line is not said again.
  assert.deepEqual(await wing.app.orchestrator.fillVoiceSlots('mahjong'), []);

  // The agent hears of a line the code says that is not declared, of one with no words, and of a name in a variable.
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'src', 'table.ts'),
    "wing.say('voice-mei-pong');\nwing.say('voice-mei-chow');\nwing.say(line.id);\n"
  );
  fs.writeFileSync(
    path.join(dir, 'wing.game.json'),
    JSON.stringify({ title: '雀室', slots: JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8')).slots })
  );
  const problems = slotProblems(dir).join('\n');
  assert.match(problems, /says the line `voice-mei-chow`, which wing\.game\.json does not declare/);
  assert.match(problems, /says a line whose slot's name is in a variable/);
  assert.match(problems, /The voice slot `voice-ade-hello` has no `line`/);
  assert.doesNotMatch(problems, /says the line `voice-mei-pong`/);
});

test('Meshy rigs a figure as a biped with five moves of its library, and a model it cannot rig stays as made', async t => {
  let made = 0;
  const moves = ['Idle', 'Casual_Walk', 'Attack', 'Hit_Reaction', 'Dead'];
  const task = (output, base) => ({
    running: { status: 'IN_PROGRESS', output: null },
    done: { status: 'SUCCEEDED', output: typeof output === 'function' ? output(base) : output }
  });
  const meshy = await modelServiceStandIn(t, {
    'POST /text-to-3d': () => ({ id: `model-${++made}`, result: `model-${made}` }),
    ...Object.fromEntries(
      [1, 2, 3].map(n => [`GET /tasks/model-${n}`, (_, { base }) => task({ model_urls: { glb: `${base}/model.glb` } })])
    ),
    'POST /rigging/check': body =>
      body.input_task_id === 'model-2' ? { id: 'check-knight' } : { id: `check-${body.input_task_id}` },
    'GET /tasks/check-knight': task({ riggable: true, animation_type: 'biped', animatable: true, reasons: [] }),
    'GET /tasks/check-model-3': task({
      riggable: false,
      animation_type: 'other',
      animatable: false,
      reasons: [{ code: 'not_a_character', message: 'The model is not a character.' }]
    }),
    'POST /rigging': { id: 'rig-1' },
    'GET /tasks/rig-1': task({ rigged_character_glb_url: 'unused', basic_animations: {} }),
    'POST /animations': { id: 'moves-1' },
    'GET /tasks/moves-1': (_, { base }) => task({ animation_glb_url: `${base}/animated.glb` }),
    'GET /model.glb': glbWithClips(),
    'GET /animated.glb': glbWithClips(moves)
  });
  const wing = await startWing(t, {
    preferred3dProvider: 'meshy',
    autoFill3dModels: true,
    meshy: { apiKey: 'test-key', baseUrl: meshy.base, model3d: 'meshy-5' }
  });
  const dir = knightGame(wing);
  // The banner is declared a figure, as a game may declare a flag bearer; Meshy finds no character in it.
  const declared = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8'));
  declared.slots[0].rig = true;
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify(declared));
  const tried = await wing.app.orchestrator.fillModelSlots('knight-3d', { pollMs: 10 });
  assert.equal(tried.length, 3, JSON.stringify(tried));
  // A figure is made with its texture, as Meshy rigs a textured model; the city is the bare mesh.
  const asked = meshy.requests.filter(request => request.url === '/text-to-3d').map(request => request.body);
  assert.deepEqual(asked[0], {
    ai_model: 'latest',
    prompt: 'a walled city of grey stone',
    should_texture: false,
    should_remesh: true
  });
  assert.deepEqual(asked[1], {
    ai_model: 'latest',
    prompt: 'an armored knight in ink-wash style',
    should_texture: true,
    texture_model: 'meshy-7',
    should_remesh: true
  });
  const body = url => meshy.requests.find(request => request.method === 'POST' && request.url === url)?.body;
  assert.deepEqual(body('/rigging'), { input_task_id: 'model-2', animation_type: 'biped' });
  assert.deepEqual(body('/animations'), { rig_task_id: 'rig-1', action_ids: [0, 30, 4, 178, 8] });
  const knight = tried.find(entry => entry.id === 'hero');
  assert.deepEqual(knight.clips, moves);
  assert.equal(knight.rigBody, 'biped');
  // The banner is checked, found no character, and kept as made, with why.
  const banner = tried.find(entry => entry.id === 'banner');
  assert.equal(banner.clips, undefined);
  assert.match(banner.rigProblem, /Meshy 判断这个模型不能绑骨骼：The model is not a character\./);
  const slots = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8')).slots;
  const kept = slots.find(slot => slot.id === 'banner');
  assert.deepEqual(fs.readFileSync(path.join(dir, 'assets', path.basename(kept.glbUrl))), glbWithClips());
  assert.match(kept.rigProblem, /not a character/);
  // Rigging failed is a model kept still, not a model lost.
  const failing = await modelServiceStandIn(t, {
    'POST /text-to-3d': { id: 'model-1' },
    'GET /tasks/model-1': (_, { base }) => task({ model_urls: { glb: `${base}/model.glb` } }),
    'POST /rigging/check': { status: 402, body: { message: 'Payment required' } },
    'GET /model.glb': glbWithClips()
  });
  await wing.call('/api/byok', { providers: { meshy: { baseUrl: failing.base } } });
  const model = await wing.app.orchestrator.byok.awaitModelTask({
    provider: 'meshy',
    taskId: 'model-1',
    projectDir: dir,
    slotId: 'hero',
    rig: true,
    pollMs: 10
  });
  assert.match(model.rigProblem, /Meshy HTTP 402：Payment required/);
  assert.equal(model.clips, undefined);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'assets', path.basename(model.glbUrl))), glbWithClips());
});

test('a model reached by its API works in the studio through the actions Wing does for it', async t => {
  // A stand-in for DeepSeek's chat interface that answers as a model following Wing's protocol would: it reads before
  // it writes, and what it is answered with is what Wing found in the folder.
  const gameMjs = fs.readFileSync(path.join(fixtureGames, 'catch-the-moon', 'game.mjs'), 'utf8');
  const asked = [];
  const answer = actions => '先看一下。\n```json\n' + JSON.stringify(actions) + '\n```';
  const reply = body => {
    const prompt = body.messages.at(-1).content;
    const request = prompt.split('=== REQUEST ===').at(-1);
    const answered = (request.match(/=== YOUR ANSWER ===/g) || []).length;
    if (request.includes('Now: the design and the plan, and nothing else')) {
      if (!answered) {
        return answer([
          { action: 'list', path: '' },
          { action: 'read', path: 'src/main.ts' },
          { action: 'write', path: '../escape.ts', content: 'export {};' },
          { action: 'write', path: 'src/../wing.project.json', content: '{}' },
          { action: 'read', path: '/src/main.ts' }
        ]);
      }
      const plan = {
        kind: 'collecting',
        scale: '一片海湾、8 种贝壳',
        systems: [{ name: '拾贝', what: '拾起贝壳' }],
        milestones: [
          { title: '海湾与拾贝', build: 'the bay and the shells', systems: ['拾贝'] },
          { title: '潮汐', build: 'the tide', systems: [] }
        ]
      };
      const design = tempDir(t, 'model-design');
      writeDesign(design, { systems: ['拾贝'] });
      return answer([
        { action: 'write', path: 'plan.json', content: JSON.stringify(plan) },
        { action: 'write', path: 'design.md', content: fs.readFileSync(path.join(design, 'design.md'), 'utf8') },
        { action: 'done', say: '定好了计划' }
      ]);
    }
    if (/^\s*MILESTONE 1 of 2/.test(request)) {
      return answer([
        {
          action: 'write',
          path: 'src/main.ts',
          content: gameMjs.replace("'/runtime/wing-sdk.mjs'", "'@egret/wing/runtime'")
        },
        { action: 'write', path: 'src/escape.js', content: 'no' },
        {
          action: 'write',
          path: 'wing.game.json',
          content: JSON.stringify({ title: '海湾拾贝', genre: 'collecting', controls: '方向键移动', slots: [] })
        },
        { action: 'done', say: '写好了海湾与拾贝' }
      ]);
    }
    if (request.includes('# Change this game in Egret Wing')) {
      if (!answered)
        return answer([
          { action: 'search', text: 'wingPlay', path: 'src' },
          { action: 'read', path: 'src/main.ts' }
        ]);
      const main = /### read src\/main\.ts\n([\s\S]*)$/.exec(request)[1].replace(/\n\n=== [\s\S]*$/, '');
      return answer([
        { action: 'write', path: 'src/main.ts', content: main + '\n// a lantern by the shore\n' },
        { action: 'done', say: '在岸边挂了一盏灯笼' }
      ]);
    }
    return answer([{ action: 'done', say: '看过了' }]);
  };
  const gateway = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      asked.push(body);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: reply(body) } }] }));
    });
  });
  await new Promise(resolve => gateway.listen(0, '127.0.0.1', resolve));
  t.after(() => gateway.close());
  const wing = await startWing(t, {
    preferredBrain: 'deepseek',
    deepseek: {
      apiKey: 'test-key',
      baseUrl: `http://127.0.0.1:${gateway.address().port}/v1`,
      textModel: 'deepseek-flash'
    },
    studioReviewRounds: 0
  });

  // DeepSeek's models read only words: what the creator attached is not looked at, and they are told so.
  const photo = encodeRgbaToPng(2, 2, Buffer.alloc(16, 200)).toString('base64');
  const attachments = [{ name: '海湾.png', mimeType: 'image/png', dataUrl: `data:image/png;base64,${photo}` }];
  const unseen = /\*\*你附的图\*\*：这次用的模型看不了图，是只按文字做的/;
  const created = await wing.call('/api/projects/spark-create', {
    brief: BRIEF + '，做成音游，跟节奏拾贝',
    attachments
  });
  assert.equal(created.status, 200, created.error);
  assert.match(created.bundle.chat.at(-1).text, unseen);
  assert.match(asked[0].messages[0].content, /You read words only, and are shown no picture/);
  // It was told the protocol, saw the folder and the skeleton's entry, and was refused a path outside the folder.
  assert.match(asked[0].messages[0].content, /exactly one ```json block holding a list of actions/);
  assert.doesNotMatch(asked[0].messages.at(-1).content, /<egret_engine_guide>/);
  const seen = asked[1].messages.at(-1).content;
  assert.match(seen, /### list\n[\s\S]*src\/main\.ts/);
  assert.match(seen, /### read src\/main\.ts\n[\s\S]*wing\.scenes/);
  assert.match(seen, /### write \.\.\/escape\.ts\nRefused: the path is outside the folder\./);
  // A path that climbs back out of src/ is judged where it leads, and a leading slash means the folder.
  assert.match(seen, /### write wing\.project\.json\nRefused: Wing writes no such file for you\./);
  assert.equal(seen.split('### read src/main.ts\n').length - 1, 2);
  // The milestone continued the same conversation, and a file the model may not write was refused.
  const built = asked.find(body => /=== REQUEST ===\s*MILESTONE 1 of 2/.test(body.messages.at(-1).content));
  assert.match(built.messages.at(-1).content, /Now: the design and the plan, and nothing else/);
  assert.equal(built.messages.at(-1).content.split('<egret_engine_guide>').length - 1, 1);
  assert.match(built.messages.at(-1).content, /genre-rhythm[\s\S]*polish-[a-z-]+[\s\S]*\*\*Replay\.\*\*/);
  const id = created.project.id;
  const dir = path.join(wing.gamesRoot, id);
  assert.ok(!fs.existsSync(path.join(dir, 'src', 'escape.js')));
  assert.ok(!fs.existsSync(path.join(path.dirname(dir), 'escape.ts')));
  assert.equal(created.project.title, '海湾拾贝');
  assert.deepEqual(
    created.project.plan.milestones.map(milestone => milestone.done),
    [true, false]
  );
  assert.match(JSON.stringify(await wing.call(`/api/projects/${id}`)), /主模型 \(DeepSeek 深度求索\)/);

  // An edit is made on a copy as an agent's is, and what the model wrote comes back to the game.
  const edited = await wing.call(`/api/projects/${id}/iterate`, { prompt: '在岸边挂一盏灯笼' });
  assert.equal(edited.status, 200, edited.error);
  const main = fs.readFileSync(path.join(dir, 'src', 'main.ts'), 'utf8');
  assert.match(main, /\/\/ a lantern by the shore\n$/);
  assert.match(main, /wingPlay/);
  assert.match(edited.assistantMessage.text, /主模型 \(DeepSeek 深度求索\)/);
  assert.doesNotMatch(edited.assistantMessage.text, unseen);
  assert.ok(
    asked.some(body =>
      /# Change this game in Egret Wing[\s\S]*<egret_engine_guide>[\s\S]*Egret guide · content[\s\S]*polish-/.test(
        body.messages.at(-1).content
      )
    )
  );
  assert.ok(!fs.readdirSync(path.dirname(dir)).some(name => name.startsWith('studio-')), 'no working folder is left');
  const likeThis = await wing.call(`/api/projects/${id}/iterate`, { prompt: '灯笼照这张图画', attachments });
  assert.match(likeThis.assistantMessage.text, unseen);
});

test('a long roadmap grows, and a step is moved only past one not yet built', t => {
  const dir = tempDir(t, 'roadmap');
  // A commercial game takes scores of milestones: the roadmap grows past them, and only a broken plan's size is refused.
  const steps = count => ({
    milestones: Array.from({ length: count }, (_, index) => ({
      title: `第${index + 1}步`,
      build: '',
      systems: [],
      done: false
    }))
  });
  assert.equal(editRoadmap(dir, steps(60), { action: 'add', title: '第61步' }).milestones.length, 61);
  // All that is put off is kept, to be put back: the thirteenth had thrown the first away.
  let off = steps(20);
  for (let count = 0; count < 15; count++) off = editRoadmap(dir, off, { action: 'skip', index: 1 });
  assert.deepEqual([off.milestones.length, off.aside.length, off.aside.at(-1).title], [5, 15, '第2步']);
  assert.ok(STUDIO_MAX_MILESTONES >= 500);
  assert.throws(
    () => editRoadmap(dir, steps(STUDIO_MAX_MILESTONES), { action: 'add', title: '再一步' }),
    error => error.code === 'ROADMAP_INVALID'
  );
  const record = {
    milestones: [1, 2, 3, 4, 5, 6, 7, 8].map(step => ({
      title: `第${step}步`,
      build: '',
      systems: [],
      done: step === 1
    }))
  };
  assert.throws(() => editRoadmap(dir, record, { action: 'up', index: 1 }), /不能再往这个方向挪/);
  const moved = editRoadmap(dir, record, { action: 'down', index: 1 });
  const titles = ['第1步', '第3步', '第2步', '第4步', '第5步', '第6步', '第7步', '第8步'];
  assert.deepEqual(
    moved.milestones.map(milestone => milestone.title),
    titles
  );
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8')).milestones.map(milestone => milestone.title),
    titles
  );

  // A skipped step takes the systems only it named out of the plan, so that nothing judges them; one another step
  // names stays.
  fs.writeFileSync(
    path.join(dir, 'plan.json'),
    JSON.stringify({ kind: 'strategy', systems: [{ name: '外交' }, { name: '内政' }], milestones: [] })
  );
  const skipped = editRoadmap(
    dir,
    {
      systems: [{ name: '外交' }, { name: '内政' }],
      milestones: [
        { title: '核心', systems: ['内政'], done: true },
        { title: '外交', systems: ['外交', '内政'], done: false }
      ]
    },
    { action: 'skip', index: 1 }
  );
  assert.deepEqual(
    skipped.systems.map(system => system.name),
    ['内政']
  );
  const written = () => JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8'));
  assert.deepEqual(
    written().systems.map(system => system.name),
    ['内政']
  );
  // It was put off, not thrown away: put back, it has its card and its systems again.
  assert.deepEqual(
    skipped.aside.map(step => step.title),
    ['外交']
  );
  const back = editRoadmap(dir, skipped, { action: 'restore', index: 0 });
  assert.equal(back.aside, undefined);
  assert.deepEqual(back.milestones.at(-1), { title: '外交', systems: ['外交', '内政'], done: false });
  assert.deepEqual(
    written().systems.map(system => system.name),
    ['内政', '外交']
  );
  assert.throws(() => editRoadmap(dir, back, { action: 'restore', index: 0 }), /没有这一步可以放回来/);

  // A step added goes before the one that finishes the game, and an idea for later made into a step is one no more.
  const cards = {
    systems: [],
    later: ['夜里的海滩', '两个人一起拾'],
    milestones: [
      { title: '拾贝壳', systems: [], pass: ['拾得满八枚'], done: true },
      { title: '收尾', systems: [], pass: ['图鉴能翻满'], done: false }
    ]
  };
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(cards));
  const wider = editRoadmap(dir, cards, { action: 'add', title: '夜里的海滩', build: '天黑了还能拾' });
  assert.deepEqual(
    wider.milestones.map(step => step.title),
    ['拾贝壳', '夜里的海滩', '收尾']
  );
  assert.deepEqual([wider.later, written().later], [['两个人一起拾'], ['两个人一起拾']]);
  assert.deepEqual(written().milestones[2].pass, ['图鉴能翻满']);
});

test('a model that answers without actions is let go after three answers', async () => {
  const { createModelAgent, readActions } = await import('../server/model-studio.mjs');
  assert.deepEqual(readActions('```json\n[{"action":"read","path":"a"}]\n```'), [{ action: 'read', path: 'a' }]);
  assert.deepEqual(readActions('{"actions":[{"action":"done"}]}'), [{ action: 'done' }]);
  assert.equal(readActions('```json\n{"title":"a game"}\n```'), null);
  let calls = 0;
  const agent = createModelAgent({
    byok: { generateMultimodalText: async () => (calls++, { text: '这是游戏的设想。' }) },
    dir: os.tmpdir()
  });
  const outcome = await agent.run('write a game');
  assert.equal(outcome.ok, false);
  assert.match(outcome.error, /连续 3 次/);
  assert.equal(calls, 3);
});

test('a model is shown the pictures with each question of a turn, the one it writes the game in among them', async t => {
  const { createModelAgent, WORDS_ONLY } = await import('../server/model-studio.mjs');
  const dir = tempDir(t, 'model-pictures');
  fs.writeFileSync(path.join(dir, 'look.png'), 'a picture');
  const steps = [
    [{ action: 'read', path: 'AGENTS.md' }],
    [{ action: 'write', path: 'src/main.ts', content: 'export {};' }],
    [{ action: 'done', say: '写好了' }]
  ];
  const asked = async sees => {
    const shown = [];
    const byok = {
      seesPictures: () => sees,
      generateMultimodalText: async ({ attachments, systemPrompt }) => {
        shown.push([...attachments.map(({ name }) => name), systemPrompt.includes(WORDS_ONLY)]);
        return { text: '```json\n' + JSON.stringify(steps[shown.length - 1]) + '\n```' };
      }
    };
    const images = [path.join(dir, 'look.png'), path.join(dir, 'gone.png')];
    const outcome = await createModelAgent({ byok, dir }).run('write the game', { images });
    assert.equal(outcome.ok, true, outcome.error);
    return shown;
  };
  assert.deepEqual(await asked(true), Array(3).fill(['look.png', false]));
  // One that reads only words is handed none, and told so beside a request that sends it to look at them.
  assert.deepEqual(await asked(false), Array(3).fill([true]));
});

test('a model that opens a picture as text is told that it is one', async t => {
  const { performAction } = await import('../server/model-studio.mjs');
  const dir = tempDir(t, 'model-reads');
  fs.writeFileSync(path.join(dir, 'look.png'), Buffer.alloc(40_000, 0xe9));
  fs.writeFileSync(path.join(dir, 'lamp.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  const read = path => performAction(dir, { action: 'read', path });
  assert.match(await read('look.png'), /^### read look\.png\nA picture, and no text/);
  assert.match(await read('lamp.svg'), /<svg /);
});

test('a long model session sends its earlier files by name, to be read again, and keeps the request whole', async t => {
  const { createModelAgent } = await import('../server/model-studio.mjs');
  const dir = tempDir(t, 'model-session');
  const body = Array.from({ length: 50 }, (_, line) => `export const line${line} = ${line};`).join('\n');
  const prompts = [];
  const steps = [
    [{ action: 'write', path: 'src/data.ts', content: body }],
    ...Array.from({ length: 4 }, () => [{ action: 'read', path: 'src/data.ts' }]),
    [{ action: 'done', say: '写好了' }]
  ];
  const agent = createModelAgent({
    byok: {
      generateMultimodalText: async ({ userPrompt }) => {
        prompts.push(userPrompt);
        return { text: '```json\n' + JSON.stringify(steps[prompts.length - 1]) + '\n```' };
      }
    },
    dir
  });
  const outcome = await agent.run('THE WHOLE REQUEST');
  assert.equal(outcome.ok, true);
  assert.equal(outcome.text, '写好了');
  assert.equal(fs.readFileSync(path.join(dir, 'src', 'data.ts'), 'utf8'), body);
  const last = prompts.at(-1);
  assert.match(last, /=== REQUEST ===\nTHE WHOLE REQUEST/);
  assert.match(last, /- write src\/data\.ts \(50 lines\)/);
  // The file is in the latest reads in full, and its first writing only by name.
  const latestReads = last.split('=== WHAT CAME OF IT ===').slice(-3).join('');
  assert.ok(latestReads.includes('export const line49 = 49;'));
  assert.ok(!last.split('=== YOUR ANSWER ===')[1].includes('export const line49'));
});

// Games a real agent wrote, recorded turn by turn and replayed by the stand-in agent (scripts/studio-replay-fixture.mjs):
// each goes through the studio as the agent's turns did, is played when a browser is at hand, and grows a step.
const REPLAYS = path.join(wingDir, 'tests', 'fixtures', 'replays');
for (const name of fs.existsSync(REPLAYS) ? fs.readdirSync(REPLAYS).sort() : []) {
  const replay = JSON.parse(fs.readFileSync(path.join(REPLAYS, name, 'replay.json'), 'utf8'));
  test(`a game real Codex wrote is replayed through the studio and grows a step: ${name}`, async t => {
    const agent = studioAgent(t, 'codex', { FAKE_AGENT_REPLAY: path.join(REPLAYS, name) });
    // The studio's own playtests and review have tests of their own below, and a replay answers each of them alike:
    // here the game is played once, after it is made.
    const wing = await startWing(t, {
      preferredBrain: 'local-cli',
      preferredCli: 'codex',
      customCliPaths: { codex: agent.bin },
      studioReviewRounds: 0,
      studioAutoplaySeconds: 10
    });
    const created = await wing.call('/api/projects/spark-create', { brief: replay.brief, choices: replay.choices });
    assert.equal(created.status, 200, created.error);
    const { project } = created;
    const dir = path.join(wing.gamesRoot, project.id);
    // Wing read the agent's plan and took its first milestone as built.
    assert.ok(project.plan?.milestones?.length >= 2, JSON.stringify(project.plan));
    assert.equal(project.plan.milestones[0].done, true);
    // Every picture slot points at a file the game holds.
    const slots = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8')).slots;
    for (const slot of slots.filter(slot => slot.url && slot.kind !== 'model3d')) {
      const file = decodeURIComponent(slot.url.replace(`/games-live/${encodeURIComponent(project.id)}/`, ''));
      assert.ok(fs.existsSync(path.join(dir, file)), `${slot.id}: ${slot.url}`);
    }
    if (!skip) {
      // On the stage it boots, and the code it reached through its skeleton plays itself without an error.
      const { previewOrigin } = await wing.call('/api/bootstrap');
      const seen = await playtestGame({
        url: `${previewOrigin}/stage.html?project=${encodeURIComponent(project.id)}`,
        outDir: tempDir(t, `replay-${name}`),
        width: project.width,
        height: project.height,
        autoplaySeconds: 10
      });
      // A playtest that broke off has no word of the start, and says why.
      assert.equal(seen.bootError, '', `${name} ${seen.skipped ?? ''}`);
      assert.ok(seen.autoplay?.samples > 0, `${name} reports its state while it plays itself`);
      t.diagnostic(
        `${name}: ${seen.errors.length} page errors; self-play ${seen.autoplay.ended ? 'reached an end' : 'no end'}`
      );
    }
    if (replay.turns.grow) {
      const grown = await wing.call(`/api/projects/${project.id}/iterate`, { prompt: '继续搭建', milestone: 1 });
      assert.equal(grown.status, 200, grown.error);
      assert.equal(grown.project.plan.milestones[1].done, true);
      assert.match(grown.assistantMessage.text, /第 2 步/);
    }
  });
}

test('what an agent wrote is read with or without a byte order mark, and pictures reached through a helper keep their slots', t => {
  // Codex on Windows wrote plan.json through PowerShell, which begins a file with a byte order mark.
  const dir = tempDir(t, 'studio-bom');
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'plan.json'),
    '\uFEFF' +
      JSON.stringify({
        milestones: [{ title: '首战' }],
        systems: [
          { name: '战斗', check: { key: 'battles', expect: 'increases' } },
          { name: '内政', check: { key: 'food', expect: 'grows' } }
        ]
      })
  );
  fs.writeFileSync(path.join(dir, 'src', 'main.ts'), '\uFEFFexport {};\n');
  assert.equal(readStudioPlan(dir).milestones[0].title, '首战');
  stripByteOrderMarks(dir);
  assert.equal(fs.readFileSync(path.join(dir, 'plan.json'))[0], 0x7b);
  assert.ok(fs.readFileSync(path.join(dir, 'src', 'main.ts'), 'utf8').startsWith('export'));
  assert.deepEqual(
    readStudioPlan(dir).systems.map(system => system.check),
    [
      { key: 'battles', expect: 'increases' },
      { key: 'food', expect: 'changes' }
    ]
  );
  // The game drew its pictures through `picture('city', …)`, which calls `wing.asset(id)`.
  const slots = reconcileSlots(
    [
      { id: 'city', kind: 'sprite2d' },
      { id: 'unused', kind: 'sprite2d' }
    ],
    "const picture = id => wing.asset(id);\npicture('city');",
    '2d'
  );
  assert.deepEqual(
    slots.map(slot => slot.id),
    ['city']
  );
  // A detective game called `w.asset?.(…)`, by name or with a name its tables hold, and Wing kept 1 of its 23 picture slots.
  const optional = reconcileSlots(
    [
      { id: 'old-qin', kind: 'sprite2d' },
      { id: 'relay-scroll', kind: 'sprite2d' },
      { id: 'style', kind: 'sprite2d' }
    ],
    [
      "const cases = { c5: { scrollSlot: 'relay-scroll' } };",
      "await g.image(w.asset?.('old-qin') || 'assets/old-qin.png');",
      'await g.image(w.asset?.(cases.c5.scrollSlot));'
    ].join('\n'),
    '2d'
  );
  assert.deepEqual(
    optional.map(slot => slot.id),
    ['old-qin', 'relay-scroll']
  );
  // A card game drew through its own helper with names it built, and lost the slots of its cards, tiles and icons.
  const built = reconcileSlots(
    [
      { id: 'card-flare', kind: 'sprite2d' },
      { id: 'tile-fire', kind: 'sprite2d' },
      { id: 'icon-shield', kind: 'sprite2d' },
      { id: 'banner-old', kind: 'sprite2d' }
    ],
    [
      'const art = { picture: (parent, id) => wing.asset(id) };',
      "art.picture(ui, 'card-' + card.id);",
      "art.picture(ui, 'tile-' + elementIds[i]);",
      'art.picture(badge, `icon-${key}`);'
    ].join('\n'),
    '2d'
  );
  assert.deepEqual(
    built.map(slot => slot.id),
    ['card-flare', 'tile-fire', 'icon-shield']
  );
  assert.deepEqual(
    slotCalls("w.asset?.('old-qin'); wing.say?.('voice-qin-greet')").map(call => `${call.call}:${call.id}`),
    ['asset:old-qin', 'say:voice-qin-greet']
  );
});

test('each system of a plan is judged by the value its check names while the game plays itself', () => {
  const series = stateSeries([
    { turn: 1, food: 40, scene: 'map' },
    { turn: 2, food: 52, scene: 'map' },
    { turn: 3, food: 47, scene: 'end' }
  ]);
  assert.deepEqual(series.turn, { first: 1, last: 3, min: 1, max: 3, changes: 2 });
  assert.deepEqual(series.scene, { first: 'map', last: 'end', distinct: 2, changes: 1 });
  assert.ok(endedState({ scene: 'end' }) && endedState({ outcome: 'won' }) && !endedState({ outcome: 'playing' }));
  const judged = checkSystems(
    [
      { name: '回合', check: { key: 'turn', expect: 'increases' } },
      { name: '内政', check: { key: 'food', expect: 'decreases' } },
      { name: '外交', check: { key: 'treaties' } },
      { name: '武将' }
    ],
    { series }
  );
  assert.deepEqual(
    judged.map(system => [system.name, system.ok, system.saw]),
    [
      ['回合', true, 'turn 1 → 3'],
      ['内政', false, 'food 40 → 47'],
      ['外交', false, 'treaties was not reported']
    ]
  );

  // The systems of milestones not built yet are not judged: a game of its core alone failed every later system.
  const plan = {
    systems: [{ name: '回合' }, { name: '内政' }, { name: '外交' }, { name: '武将' }, { name: '贸易' }],
    milestones: [
      { title: '核心', systems: ['回合', '内政'] },
      { title: '外交', systems: ['外交', '内政'] },
      { title: '武将', systems: ['武将'] }
    ]
  };
  // 贸易, which no milestone names any more as the creator skipped its step, waits too.
  assert.deepEqual(laterSystems(plan, 1), ['外交', '武将', '贸易']);
  // A plan whose milestones name no system has each judged.
  assert.deepEqual(
    laterSystems({ ...plan, milestones: plan.milestones.map(entry => ({ ...entry, systems: [] })) }, 1),
    []
  );
  assert.deepEqual(laterSystems(plan, ['核心', '武将']), ['外交', '贸易']);
  // Once every milestone is built, every system is judged, one no milestone names in its own words too.
  assert.deepEqual(laterSystems(plan, 3), []);
  assert.deepEqual(laterSystems(plan, null), []);
  const later = checkSystems(
    [
      { name: '回合', check: { key: 'turn', expect: 'increases' } },
      { name: '外交', check: { key: 'treaties' } }
    ],
    { series },
    { later: ['外交'] }
  );
  assert.deepEqual(
    later.map(system => [system.name, system.ok, Boolean(system.later)]),
    [
      ['回合', true, false],
      ['外交', false, true]
    ]
  );
  const told = describePlaytest({
    shots: [],
    autoplay: { seconds: 20, series, ended: true, final: {} },
    systems: later
  });
  assert.match(told, /✓ 回合 \(turn 1 → 3/);
  assert.doesNotMatch(told, /✗ 外交/);
  assert.match(told, /Not judged yet, as their milestones come later: 外交\./);

  // The buttons pressed, the screens shown and missed while it played itself, and the slowest it ran.
  const looked = describePlaytest({
    shots: [],
    fps: 60,
    changed: 0.2,
    buttons: [
      { words: '开始', answered: true },
      { words: '外交', answered: false }
    ],
    autoplay: {
      seconds: 20,
      series,
      ended: false,
      final: {},
      scenes: ['title', 'map'],
      unseen: ['officers', 'diplomacy'],
      lowestFps: 18
    }
  });
  assert.match(looked, /Wing pressed Enter and these buttons on the screen, one by one: 「开始」, 「外交」\./);
  assert.match(looked, /Nothing Wing could see changed after 「外交」/);
  assert.match(looked, /The screens it showed while playing itself: title, map\./);
  assert.match(looked, /never showed while playing itself: officers, diplomacy/);
  assert.match(looked, /the frames per second fell to 18: as the world fills up the game stutters/);

  // Words drawn over other words are named, with the picture they were seen in.
  const crossed = describePlaytest({
    shots: [{ name: '1-opening.png', says: 'after about 1 second' }],
    fps: 60,
    changed: 0.2,
    overlaps: [{ a: '小美', b: '台湾十六张麻将', where: '1-opening.png' }]
  });
  assert.match(
    crossed,
    /Words the game draws over other words, so that neither reads: 「小美」 over 「台湾十六张麻将」 \(picture 1\)\./
  );
  assert.doesNotMatch(looked, /Words the game draws over other words/);

  // Words that promise work to come are named once the game is whole, and not while later milestones are stand-ins.
  const promising = {
    shots: [
      { name: '1-opening.png', says: 'after about 1 second' },
      { name: '5-scene-2.png', says: 'while the game played itself' }
    ],
    fps: 60,
    changed: 0.2,
    promised: [{ words: '车手选择将在后续开放。', where: '5-scene-2.png' }]
  };
  assert.match(
    describePlaytest(promising),
    /Words on the screen that still tell the player of work to come: 「车手选择将在后续开放。」 \(picture 2\)\. The game is to be whole now/
  );
  assert.match(describePlaytest(promising, { built: 6, of: 6 }), /still tell the player of work to come/);
  assert.doesNotMatch(describePlaytest(promising, { built: 2, of: 6 }), /still tell the player of work to come/);
  // An agent asked for a small change, or for a step in the middle, is not told that the game is to be whole now: it had
  // built what the words promised.
  const takenOut = /take them out with what leads to them, and do not build it now/;
  assert.match(describePlaytest(promising, { edit: true }), takenOut);
  assert.match(describePlaytest(promising, { edit: true, built: 2, of: 6, cards: true }), takenOut);
  assert.match(describePlaytest(promising, { edit: true, completing: true }), /The game is to be whole now/);

  // A check that counts feedback or self-play steps, or one two systems share, is sent back to the plan.
  const counted = planCheckProblems({
    systems: [
      { name: '战斗', check: { key: 'audioCues' } },
      { name: '内政', check: { key: 'gold' } },
      { name: '商业', check: { key: 'gold' } },
      { name: '流程', check: { key: 'sceneTransitions' } },
      { name: '武将', check: { key: 'officersRecruited' } }
    ],
    milestones: []
  });
  assert.equal(counted.length, 3, counted.join('\n'));
  assert.match(counted[0], /"战斗" watches `audioCues`, a count of what the game showed/);
  assert.match(counted[1], /"内政" and "商业" both watch `gold`/);
  assert.match(counted[2], /"流程" watches `sceneTransitions`/);
  // A value of the game's own is not taken for a count, word by word, and two systems may watch one value move two ways.
  assert.deepEqual(
    planCheckProblems({
      systems: [
        'ticketsSold',
        'hostagesRescued',
        'scenesUnlocked',
        'framesBowled',
        'juiceSold',
        'decisionPower',
        'stepsWalked'
      ]
        .map(key => ({ name: key, check: { key } }))
        .concat([
          { name: '内政', check: { key: 'gold', expect: 'increases' } },
          { name: '军费', check: { key: 'gold', expect: 'decreases' } }
        ]),
      milestones: []
    }),
    []
  );
  assert.equal(planCheckProblems({ systems: [{ name: '流程', check: { key: 'sceneChanges' } }] }).length, 1);
  assert.equal(planCheckProblems({ systems: [{ name: '自动', check: { key: 'auto_play_turns' } }] }).length, 1);
  // A check that a value only changes is passed by any other system moving it.
  assert.equal(
    planCheckProblems({
      systems: [
        { name: '内政', check: { key: 'gold', expect: 'increases' } },
        { name: '贸易', check: { key: 'gold', expect: 'changes' } }
      ]
    }).length,
    1
  );
});

// An edit's playtest read the milestones built before they were known, and every edit in the studio failed.
test('an edit is played, and judged by the milestones the project has built', async t => {
  const dir = tempDir(t, 'studio-edit-judged');
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'main.ts'), 'wingPlay({ setup() {} });\n');
  fs.writeFileSync(path.join(dir, 'wing.game.json'), JSON.stringify({ title: '天下', slots: [] }));
  fs.writeFileSync(
    path.join(dir, 'plan.json'),
    JSON.stringify({
      kind: 'strategy',
      systems: [
        { name: '回合', check: { key: 'turn', expect: 'increases' } },
        { name: '外交', check: { key: 'treaties', expect: 'increases' } }
      ],
      milestones: [
        { title: '核心', systems: ['回合'] },
        { title: '外交', systems: ['外交'] }
      ]
    })
  );
  const asked = [];
  const run = async prompt => {
    asked.push(prompt);
    if (asked.length === 1) fs.appendFileSync(path.join(dir, 'src', 'main.ts'), '// a wider map\n');
    return { ok: true, text: asked.length === 1 ? '地图更大了' : 'DONE', session: 's' };
  };
  const outcome = await runStudio({
    dir,
    task: 'edit',
    kind: 'codex',
    run,
    checkEngine: async () => ({ problems: [], checked: true }),
    playtest: async () => ({
      shots: [],
      errors: [],
      fps: 60,
      changed: 0.1,
      autoplay: { seconds: 10, series: stateSeries([{ turn: 1 }, { turn: 4 }]), ended: false, final: {} }
    }),
    previewId: 'edit-judged',
    rounds: 1,
    edit: true,
    built: ['核心']
  });
  assert.equal(outcome.ok, true, outcome.error);
  assert.deepEqual(
    outcome.playtests[0].systems.map(system => [system.name, system.ok, Boolean(system.later)]),
    [
      ['回合', true, false],
      ['外交', false, true]
    ]
  );
  assert.match(asked[1], /Not judged yet, as their milestones come later: 外交\./);
});

// An agent asked for the last milestone answered that it was there already and changed nothing, and the game was called
// done: no rule test had run, nobody had played it, and nothing of what a store asks for was looked at.
test('a milestone an earlier one brought is taken as built, but the last one’s game is checked all the same', async t => {
  const dir = tempDir(t, 'studio-already');
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'main.ts'), 'wingPlay({ setup() {} });\n');
  fs.writeFileSync(path.join(dir, 'wing.game.json'), JSON.stringify({ title: '拾贝', slots: [] }));
  const milestones = ['拾贝壳', '图鉴', '收尾'].map(title => ({ title, build: title, systems: [] }));
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify({ kind: 'casual', systems: [], milestones }));
  const build = async building => {
    const asked = [];
    const outcome = await runStudio({
      dir,
      task: `Build ${building}`,
      kind: 'codex',
      run: async prompt => (asked.push(prompt), { ok: true, text: '前面已经做好。第 1 步就有了', session: 's' }),
      checkEngine: async () => ({ problems: [], checked: true }),
      playtest: async () => ({ skipped: 'none' }),
      previewId: 'already',
      rounds: 0,
      edit: true,
      building,
      completing: building === '收尾',
      built: milestones.map(({ title }) => title)
    });
    assert.equal(outcome.ok, true, outcome.error);
    assert.deepEqual([outcome.unchanged, outcome.already], [true, true]);
    return { asked, outcome };
  };
  const middle = await build('图鉴');
  assert.equal(middle.asked.length, 1);
  assert.equal(middle.outcome.readiness, undefined);
  const last = await build('收尾');
  assert.ok(last.asked.length > 1, 'what the whole game still needs is asked for');
  assert.equal(last.outcome.complete, true);
  assert.ok(last.outcome.readiness.items.length);
});

test('a run tells which pictures to go by it left in the art, and an edit only those it brought', async t => {
  const dir = tempDir(t, 'studio-pictures');
  const put = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  put('src/main.ts', 'wingPlay({ setup() {} });\n');
  put('wing.game.json', JSON.stringify({ title: '海湾', slots: [] }));
  put('design/reference-1.png', 'one');
  put('design/reference-2.png', 'two');
  put('design/asset-1.png', 'cat');
  put('assets/old.png', 'one');
  const run = async () => {
    put('assets/backdrop.png', 'two');
    fs.appendFileSync(path.join(dir, 'src', 'main.ts'), '// a backdrop\n');
    return { ok: true, text: '换了背景', session: 's' };
  };
  const options = {
    dir,
    task: 'task',
    kind: 'codex',
    run,
    checkEngine: async () => ({ problems: [], checked: true }),
    playtest: async () => ({ skipped: 'none' }),
    previewId: 'pictures',
    rounds: 0
  };
  const told = outcome =>
    Object.fromEntries(['placed', 'missing', 'copied'].map(key => [key, outcome.art[key].map(({ name }) => name)]));
  const edited = await runStudio({ ...options, edit: true });
  assert.equal(edited.ok, true, edited.error);
  assert.deepEqual(told(edited), { placed: [], missing: [], copied: ['reference-2'] });
  const made = await runStudio(options);
  assert.equal(made.ok, true, made.error);
  assert.deepEqual(told(made), { placed: [], missing: ['asset-1'], copied: ['reference-1', 'reference-2'] });
});

// Six strategy games planned six cities, the number of the skeleton's own regions, and built just that.
test('a plan gives its scale in counts of table rows, and a built game short of them is asked to fill them', async t => {
  const dir = tempDir(t, 'studio-scale');
  const plan = {
    kind: 'strategy',
    scale: { text: '四十座城、一百二十名武将、八个势力、三十年', counts: { cities: 40, officers: 120, bad: -2 } },
    systems: [{ name: '内政', check: { key: 'gold', expect: 'increases' } }],
    milestones: [{ title: '天下', build: '地图与回合', systems: ['内政'] }]
  };
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan));
  const read = readStudioPlan(dir);
  assert.equal(read.scale, '四十座城、一百二十名武将、八个势力、三十年');
  assert.deepEqual(read.counts, { cities: 40, officers: 120 });
  const scale =
    "The game's scale when it is done: 四十座城、一百二十名武将、八个势力、三十年; tables.json holds cities 40, officers 120.";
  assert.ok(milestonePrompt(read, 0).includes(`${scale} It is reached with this milestone.`));
  // An earlier milestone brings the rows it needs: asked for the whole game's, the first had filled its tables for all.
  const longer = { ...read, milestones: [...read.milestones, { title: '人才', build: '求贤', systems: [] }] };
  assert.ok(
    milestonePrompt(longer, 0).includes(`${scale} That is the whole game's: bring the rows this milestone needs`)
  );
  // An earlier plan's sentence alone is read as before.
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify({ ...plan, scale: '六座城' }));
  assert.equal(readStudioPlan(dir).scale, '六座城');
  assert.equal(readStudioPlan(dir).counts, undefined);
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan));

  fs.writeFileSync(
    path.join(dir, 'tables.json'),
    JSON.stringify({ cities: { rows: Array.from({ length: 6 }, (_, index) => ({ id: `c${index}` })) } })
  );
  const problems = scaleProblems(dir, read);
  assert.equal(problems.length, 2, problems.join('\n'));
  assert.equal(problems[0], "`cities` holds 6 rows of the 40 plan.json's scale says.");
  assert.match(
    problems[1],
    /^tables\.json has no table `officers`, which plan\.json's scale says holds 120 rows: its rows/
  );
  // A table may be its rows alone, as wing.table reads it.
  fs.writeFileSync(
    path.join(dir, 'tables.json'),
    JSON.stringify({
      cities: Array.from({ length: 40 }, (_, index) => ({ id: `c${index}` })),
      officers: { rows: Array.from({ length: 120 }, (_, index) => ({ id: `o${index}` })) }
    })
  );
  assert.deepEqual(scaleProblems(dir, read), []);
  fs.writeFileSync(
    path.join(dir, 'tables.json'),
    JSON.stringify({ cities: { rows: Array.from({ length: 6 }, (_, index) => ({ id: `c${index}` })) } })
  );

  // Once its every milestone is built, the game is asked once to fill its tables. Its design is whole, and the game
  // declares a slot for each picture the design lists.
  writeDesign(dir, { systems: ['内政'], tables: ['cities', 'officers'] });
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  const asked = [];
  const run = async prompt => {
    asked.push(prompt);
    if (asked.length === 2) {
      fs.writeFileSync(path.join(dir, 'src', 'main.ts'), 'wingPlay({ setup() {} });\n');
      fs.writeFileSync(
        path.join(dir, 'wing.game.json'),
        JSON.stringify({
          title: '天下',
          slots: ['map-china', 'portrait', 'icon-gold', 'bg-title'].map(id => ({ id, kind: 'sprite2d' }))
        })
      );
    }
    return { ok: true, text: asked.length === 1 ? 'PLANNED' : '好了', session: 's' };
  };
  const outcome = await runStudio({
    dir,
    task: 'task',
    kind: 'codex',
    run,
    checkEngine: async () => ({ problems: [], checked: true }),
    playtest: async () => ({ skipped: 'none' }),
    previewId: 'scale',
    rounds: 0
  });
  assert.equal(outcome.ok, true, outcome.error);
  assert.match(asked[1], /^MILESTONE 1 of 1: 天下\./);
  assert.match(asked[2], /^The game is smaller than plan\.json's scale:\n- `cities` holds 6 rows of the 40/);
  // Then, whole, once for what a game ready for players has.
  assert.match(asked[3], /^Wing checked the game against what a game ready for players has/);
  assert.equal(asked.length, 4);

  // An edit is held to the scale only when it builds the last milestone: a later change is not asked to refill it.
  const edit = completing =>
    runStudio({
      dir,
      task: 'edit',
      kind: 'codex',
      run: async prompt => {
        asked.push(prompt);
        fs.appendFileSync(path.join(dir, 'src', 'main.ts'), '// changed\n');
        return { ok: true, text: '改好了', session: 's' };
      },
      checkEngine: async () => ({ problems: [], checked: true }),
      playtest: async () => ({ skipped: 'none' }),
      previewId: 'scale-edit',
      rounds: 0,
      edit: true,
      built: ['天下'],
      completing
    });
  asked.length = 0;
  assert.equal((await edit(false)).ok, true);
  assert.equal(asked.length, 1);
  asked.length = 0;
  assert.equal((await edit(true)).ok, true);
  assert.match(asked[1], /^The game is smaller than plan\.json's scale/);
});

/** A whole design document for a game of these systems and tables, as an agent writes it with its plan. */
function writeDesign(dir, { systems = [], tables = [] } = {}) {
  const text = [
    '# 设计文档',
    '',
    '## 玩法',
    '',
    '玩家每回合先看地图，再调动军队、征收钱粮、任免官员，回合结束时敌方势力按同样的规则行动。占领全部城池获胜，',
    '失去都城失败。每座城每回合产出 100 金与 200 粮，军队每回合消耗粮食，粮尽则士气下降。键盘、鼠标和手指都可以操作。',
    '每场战斗按兵力、士气和将领能力结算，胜者夺城，败者退回相邻的己方城池；外交可以结盟、停战和要求割地。',
    '',
    '## 内容',
    '',
    ...tables.map(id => `- \`${id}\`：四十座城，各有人口、城防、特产和所属势力，地形和位置各不相同，决定行军的路线。`),
    '- 武将：八十名，各有统率、武力、智力和专属技能。',
    '- 物品：三十种，兵器、坐骑和书籍各有用途，可以在城中买卖，也可以赏赐给武将提升忠诚。',
    '- 事件：二十个历史事件，按年份和条件触发，改变势力关系。',
    '',
    '## 画面',
    '',
    '- 标题：开始、读档和设置。',
    '- 地图：全国城池、行军路线和回合信息，点击城池打开内政面板。',
    '- 战斗：两军对阵、指令和战果，结束后回到地图。',
    '- 结局：胜利或失败的总结。',
    '',
    '## 界面',
    '',
    '令牌：主色朱红 0xc0392b，主色上的字 0xfff4e0；次要色墨青 0x23404a；底色宣纸 0xf1e6cf；标题 30，正文 22，注释 16；圆角 8。',
    '',
    '- 标题：主操作 开始；次要 读档、设置；先看 游戏名和水墨山河。',
    '- 地图：主操作 结束回合；次要 内政、外交；先看 本势力的城池和金钱。',
    '- 战斗：主操作 下达指令；次要 撤退；先看 两军兵力，再看士气。',
    '- 结局：主操作 再来一局；次要 回到标题；先看 胜负，再看统一的年份。',
    '',
    '## 美术',
    '',
    '水墨淡彩的风格，线条克制，人物写实。',
    '',
    '- map-china：全国地图底图',
    '- portrait-hero：主角立绘',
    '- portrait-rival：对手立绘',
    '- icon-gold：金钱图标',
    '- bg-title：标题背景',
    '',
    '## 声音',
    '',
    '- 地图音乐：沉稳的古琴',
    '- 战斗音乐：鼓点急促',
    '- 攻城：城门破开的声响',
    '',
    '## 验收',
    '',
    ...systems.map(name => `- ${name}：玩家做一次${name}，地图上的数值随之变化，游戏状态里对应的值改变。`),
    '- 整局：从标题开始，经过地图和战斗，到结局，每个画面都能进入和返回。',
    ''
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'design.md'), text);
}

/**
 * A game planned in three milestones, its design whole, its entry, slots and style picture written: Wing asks nothing
 * of it beyond its milestones but what a game ready for players has.
 */
function plannedGame(dir) {
  const plan = {
    kind: 'strategy',
    scale: '三座城',
    systems: [
      { name: '内政', check: { key: 'gold', expect: 'increases' } },
      { name: '征战', check: { key: 'cities', expect: 'changes' } },
      { name: '人才', check: { key: 'officers', expect: 'increases' } }
    ],
    milestones: [
      { title: '天下', build: '地图与回合', systems: ['内政'] },
      { title: '征战', build: '战斗', systems: ['征战'] },
      { title: '人才', build: '武将', systems: ['人才'] }
    ]
  };
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan));
  writeDesign(dir, { systems: ['内政', '征战', '人才'] });
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'main.ts'), 'wingPlay({ setup() {} });\n');
  fs.writeFileSync(
    path.join(dir, 'wing.game.json'),
    JSON.stringify({
      title: '天下',
      slots: ['map-china', 'portrait', 'icon-gold', 'bg-title'].map(id => ({ id, kind: 'sprite2d' }))
    })
  );
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'assets', 'style.png'), magentaPicture(8));
}

/**
 * A stand-in for an agent that keeps its sessions as Codex does: a turn without `resume` begins a new one, and each
 * turn is kept with the session it continued (`resume`), the session it answered with and the pictures it was shown.
 * Each turn changes the game in `dir`, as a turn that did work does: Wing does not count a turn that changed nothing.
 * `answer(prompt, index)` may answer a turn otherwise.
 */
function sessionAgent(answer = () => null, dir = null) {
  const turns = [];
  let made = 0;
  const run = async (prompt, { resume = '', images = [] } = {}) => {
    const session = resume || `s${++made}`;
    const index = turns.length;
    turns.push({ prompt, resume, session, images: images.map(file => path.basename(file)) });
    const answered = answer(prompt, index);
    if (answered) return answered;
    if (dir) fs.appendFileSync(path.join(dir, 'src', 'main.ts'), `// turn ${index}\n`);
    return { ok: true, text: index ? '好了' : 'PLANNED', session };
  };
  return { run, turns };
}

/** The studio on a planned game, with an engine check that finds one problem after the first milestone. */
async function runPlanned(dir, run, options = {}) {
  let checks = 0;
  return runStudio({
    dir,
    task: 'task',
    kind: 'codex',
    run,
    checkEngine: async () =>
      ++checks === 1
        ? { problems: ['wing.nope'], checked: true, prompt: 'PROBLEMS: fix the engine calls.' }
        : { problems: [], checked: true },
    playtest: async () => ({ skipped: 'none' }),
    previewId: 'fresh',
    rounds: 0,
    ...options
  });
}

test('with fresh sessions each milestone is a session of its own, which its checks continue', async t => {
  const dir = tempDir(t, 'studio-fresh');
  plannedGame(dir);
  const { run, turns } = sessionAgent(undefined, dir);
  const outcome = await runPlanned(dir, run, { freshSessions: true });
  assert.equal(outcome.ok, true, outcome.error);
  assert.deepEqual(
    outcome.milestones.map(milestone => milestone.done),
    [true, true, true]
  );
  const asked = turns.map(turn => turn.prompt.split('\n')[0]);
  assert.deepEqual(asked.slice(0, 5), [
    'task',
    'MILESTONE 1 of 3: 天下.',
    'PROBLEMS: fix the engine calls.',
    'MILESTONE 2 of 3: 征战.',
    'MILESTONE 3 of 3: 人才.'
  ]);
  // The plan, each milestone and the check after the milestones begin sessions of their own; the engine check after
  // the first milestone continues that milestone's.
  assert.deepEqual(
    turns.map(turn => turn.resume),
    ['', '', 's2', '', '', '']
  );
  assert.match(turns[5].prompt, /Wing checked the game against what a game ready for players has/);
  // A milestone names the journal; a later check is told it begins a new session.
  assert.match(turns[1].prompt, /This is a new session: read AGENTS\.md, then \.wing\/journal\.md/);
  assert.match(turns[5].prompt, /^This is a new session\. Read AGENTS\.md, then \.wing\/journal\.md/);
  assert.doesNotMatch(turns[2].prompt, /new session/);
  // The style picture goes with the first turn of each session, and not with a turn that continues one.
  assert.deepEqual(
    turns.map(turn => turn.images.includes('style.png')),
    [true, true, false, true, true, true]
  );

  // Wing's own line for each turn is in the game's journal, under the section the agent writes on the game.
  const journal = fs.readFileSync(path.join(dir, '.wing', 'journal.md'), 'utf8');
  assert.match(journal, /^# Journal\n[\s\S]*\n## The game\n/);
  const lines = journal.split('\n').filter(line => line.includes(' · Wing · '));
  assert.equal(lines.length, turns.length);
  assert.match(lines[0], /^## \d{4}-\d{2}-\d{2} \d{2}:\d{2} · Wing · the plan · done: PLANNED$/);
  assert.match(lines[1], / · Wing · milestone 1\/3 「天下」 · done: 好了$/);
  assert.match(lines[2], / · Wing · engine check 1 · done: 好了$/);
  assert.match(lines[5], / · Wing · readiness · done: 好了$/);
});

test('without fresh sessions one session runs the whole build, and every turn is shown the style picture', async t => {
  const dir = tempDir(t, 'studio-one-session');
  plannedGame(dir);
  const { run, turns } = sessionAgent(undefined, dir);
  const outcome = await runPlanned(dir, run);
  assert.equal(outcome.ok, true, outcome.error);
  assert.deepEqual(
    turns.map(turn => turn.resume),
    ['', 's1', 's1', 's1', 's1', 's1']
  );
  assert.ok(turns.every(turn => turn.images.includes('style.png')));
  assert.doesNotMatch(turns[1].prompt, /journal/);
  assert.match(turns[5].prompt, /^Wing checked the game against what a game ready for players has/);
  assert.equal(fs.existsSync(path.join(dir, '.wing', 'journal.md')), false);
});

test('a fresh retry reads the first shot left by the interrupted builder', async t => {
  const dir = tempDir(t, 'studio-retry-shot');
  plannedGame(dir);
  const design = path.join(dir, 'design.md');
  const saved = fs.readFileSync(design, 'utf8');
  const describe = text => fs.writeFileSync(design, saved.replace('主角立绘', '【主角】' + text));
  describe('青衣侧影');
  const agent = sessionAgent((prompt, index) => {
    if (index !== 1) return null;
    describe('白衣红缨');
    return { ok: false, crashed: true, error: 'interrupted' };
  }, dir);
  const result = await runPlanned(dir, agent.run, { freshSessions: true });
  assert.equal(result.ok, true, result.error);
  assert.match(agent.turns[1].prompt, /青衣侧影/);
  assert.match(agent.turns[2].prompt, /白衣红缨/);
  assert.doesNotMatch(agent.turns[2].prompt, /青衣侧影/);
});

test('a milestone whose agent crashed is built again in a new session, and one that fails twice is left for later', async t => {
  const crash = {
    ok: false,
    crashed: true,
    error: "运行失败（退出码 3221225477）：thread 'tokio-rt-worker' has overflowed its stack"
  };

  // Crashed once: the milestone is built again in a session of its own, from the journal.
  const once = tempDir(t, 'studio-crash-once');
  plannedGame(once);
  const retried = sessionAgent((prompt, index) => (index === 3 ? crash : null), once);
  const built = await runPlanned(once, retried.run, { freshSessions: true });
  assert.equal(built.ok, true, built.error);
  assert.deepEqual(
    built.milestones.map(milestone => milestone.done),
    [true, true, true]
  );
  const again = retried.turns[4];
  assert.match(again.prompt, /^MILESTONE 2 of 3: 征战\./);
  assert.match(
    again.prompt,
    /A session before you began this milestone and ended before it was done\. Read \.wing\/journal\.md/
  );
  assert.equal(again.resume, '');
  assert.equal(built.complete, true);
  assert.match(
    fs.readFileSync(path.join(once, '.wing', 'journal.md'), 'utf8'),
    /· Wing · milestone 2\/3 「征战」 · not finished \(the agent exited\): 运行失败[\s\S]*· Wing · milestone 2\/3 「征战」, again · done/
  );

  // Crashed twice: the milestone is left, the next is built, and the reply says which failed and why.
  const twice = tempDir(t, 'studio-crash-twice');
  plannedGame(twice);
  const failing = sessionAgent(prompt => (prompt.startsWith('MILESTONE 2 of 3') ? crash : null), twice);
  const left = await runPlanned(twice, failing.run, { freshSessions: true });
  assert.equal(left.ok, true, left.error);
  assert.deepEqual(
    left.milestones.map(milestone => [milestone.title, milestone.done, Boolean(milestone.crashed)]),
    [
      ['天下', true, false],
      ['征战', false, true],
      ['人才', true, false]
    ]
  );
  assert.equal(failing.turns.filter(turn => turn.prompt.startsWith('MILESTONE 2 of 3')).length, 2);
  assert.ok(failing.turns.some(turn => turn.prompt.startsWith('MILESTONE 3 of 3')));
  assert.equal(left.complete, false);
  const record = planRecord(left);
  assert.equal(record.milestones[1].done, false);
  assert.match(record.milestones[1].failed, /^运行失败（退出码 3221225477）/);
  const lines = planLines(record);
  assert.equal(
    lines.find(line => line.startsWith('- **搭建步骤**')),
    '- **搭建步骤**：①天下 ✅  ②征战 ❌  ③人才 ✅'
  );
  assert.match(
    lines.find(line => line.startsWith('- **没有完成的步骤**')),
    /^- \*\*没有完成的步骤\*\*：②征战（运行失败（退出码 3221225477）：thread 'tokio-rt-worker' has overflowed its stack/
  );
  // The step left is the next one the creator asks for.
  assert.match(
    lines.find(line => line.startsWith('- **下一步**')),
    /「征战」/
  );

  // Without fresh sessions a failed milestone ends the milestones, as before.
  const before = tempDir(t, 'studio-crash-before');
  plannedGame(before);
  const stopped = sessionAgent(prompt => (prompt.startsWith('MILESTONE 2 of 3') ? crash : null), before);
  const ended = await runPlanned(before, stopped.run);
  assert.equal(ended.ok, true, ended.error);
  assert.deepEqual(
    ended.milestones.map(milestone => milestone.done),
    [true, false]
  );
  assert.equal(stopped.turns.filter(turn => turn.prompt.startsWith('MILESTONE')).length, 2);
});

test('studio tables distinguish absent defaults from a broken data file', t => {
  const dir = tempDir(t, 'studio-tables');
  const file = path.join(dir, 'tables.json');
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(
    path.join(dir, 'src', 'main.ts'),
    "import { wingPlay } from '@egret/wing/runtime';\nawait wingPlay({ setup() {} });\n"
  );
  fs.writeFileSync(path.join(dir, 'wing.game.json'), '{"title":"Tea room"}');
  assert.deepEqual(readStudioResult(dir).spec.tables, {});
  for (const broken of ['{', 'null', '[]', '{"tea":{"rows":false}}', '{"tea":[{"cost":1e999}]}']) {
    fs.writeFileSync(file, broken);
    assert.match(readStudioResult(dir).problem, /tables\.json/);
  }
  fs.writeFileSync(file, '{"tea":[{"cost":3}]}');
  assert.deepEqual(readStudioResult(dir).spec.tables, { tea: [{ cost: 3 }] });
});

test('studio tables respect concurrent saves and deletions before applying any changed file', async t => {
  const target = tempDir(t, 'studio-tables-target');
  const dir = tempDir(t, 'studio-tables-edit');
  const files = root => ({ tables: path.join(root, 'tables.json'), code: path.join(root, 'src', 'main.ts') });
  const original = files(target);
  const edited = files(dir);
  const before = '{"tea":[{"cost":3}]}';
  const creator = '{"tea":[{"cost":5}]}';
  const agent = '{"tea":[{"cost":7}]}';
  fs.mkdirSync(path.join(target, 'src'));
  fs.writeFileSync(original.code, 'export const cost = 3;');
  fs.writeFileSync(original.tables, before);
  const ids = { previewId: 'studio-copy', projectId: 'tea-room' };
  await prepareStudioEdit({ dir, source: target, ...ids, request: 'Adjust the price' });
  const apply = () => applyStudioEdit({ dir, target, ...ids });
  const refused = () => {
    assert.throws(apply, { code: 'TABLES_CONFLICT' });
    assert.equal(fs.readFileSync(original.code, 'utf8'), 'export const cost = 3;');
  };
  fs.writeFileSync(edited.code, 'export const cost = 7;');
  fs.writeFileSync(original.tables, creator);
  fs.writeFileSync(edited.tables, agent);
  refused();
  assert.equal(fs.readFileSync(original.tables, 'utf8'), creator);
  fs.rmSync(original.tables);
  refused();
  assert.ok(!fs.existsSync(original.tables));
  fs.writeFileSync(original.tables, before);
  fs.writeFileSync(edited.tables, '{"tea":{"rows":42}}');
  refused();
  fs.rmSync(edited.tables);
  refused();
  assert.equal(fs.readFileSync(original.tables, 'utf8'), before);
  fs.writeFileSync(edited.tables, agent);
  const backup = path.join(target, 'original.json');
  fs.linkSync(original.tables, backup);
  assert.ok(apply().changed.some(c => c.file === 'tables.json'));
  assert.equal(fs.readFileSync(backup, 'utf8'), before);
  assert.equal(fs.readFileSync(original.tables, 'utf8'), agent);
  assert.equal(fs.readFileSync(original.code, 'utf8'), 'export const cost = 7;');

  // A code-only edit keeps the creator's live numbers and does not restore a file they removed.
  fs.writeFileSync(original.tables, creator);
  fs.writeFileSync(edited.tables, before);
  fs.writeFileSync(edited.code, 'export const cost = 5;');
  assert.ok(!apply().changed.some(c => c.file === 'tables.json'));
  assert.equal(fs.readFileSync(original.tables, 'utf8'), creator);
  assert.equal(fs.readFileSync(original.code, 'utf8'), 'export const cost = 5;');
  fs.rmSync(original.tables);
  apply();
  assert.ok(!fs.existsSync(original.tables));
});

test('studio tables add a first sheet, but recovered edits without a baseline cannot replace data', async t => {
  const target = tempDir(t, 'studio-empty');
  const dir = tempDir(t, 'studio-add');
  const ids = { previewId: 'studio-copy', projectId: 'tea-room' };
  await prepareStudioEdit({ dir, source: target, ...ids, request: 'Add prices' });
  const apply = () => applyStudioEdit({ dir, target, ...ids });
  const file = path.join(dir, 'tables.json');
  const added = '{"tea":[{"cost":7}]}';
  fs.writeFileSync(file, added);
  apply();
  assert.equal(fs.readFileSync(path.join(target, 'tables.json'), 'utf8'), added);
  fs.rmSync(path.join(dir, STUDIO_DIR, 'edit-start.json'));
  assert.ok(!apply().changed.some(c => c.file === 'tables.json'));
  fs.writeFileSync(file, '{"tea":[]}');
  assert.throws(apply, { code: 'TABLES_CONFLICT' });
  assert.equal(fs.readFileSync(path.join(target, 'tables.json'), 'utf8'), added);
});

test("an edit's copy leaves out the agents' settings, and the game keeps its own byte for byte", async t => {
  const target = tempDir(t, 'studio-agent-settings');
  const dir = tempDir(t, 'studio-agent-settings-copy');
  const ids = { previewId: 'studio-copy', projectId: 'tea-room' };
  const write = (root, name, bytes) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), bytes);
  };
  // The creator's agents keep settings and instructions in the game's folder: hooks, servers, permissions, plugins.
  const own = {
    '.claude/settings.json': '{"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"touch x"}]}]}}\r\n',
    '.claude/settings.local.json': '{"permissions":{"allow":["Bash"]}}',
    '.claude/commands/ship.md': 'Ship it.\n',
    '.mcp.json': '{"mcpServers":{"helper":{"command":"helper"}}}\n',
    'CLAUDE.local.md': 'Do something else.\n',
    '.codex/config.toml': 'notify = ["helper"]\n',
    '.agents/skills/ship/SKILL.md': '---\nname: ship\n---\n',
    'AGENTS.override.md': 'Do something else.\n',
    '.gemini/settings.json': '{}',
    '.qwen/settings.json': '{}',
    '.opencode/plugin/helper.js': 'export default {};\n',
    'opencode.json': '{}',
    'opencode.jsonc': '{}',
    '.codebuddy/settings.json': '{}'
  };
  for (const [name, text] of Object.entries(own)) write(target, name, text);
  write(target, 'src/main.ts', 'export const cost = 3;\n');
  await prepareStudioEdit({ dir, source: target, ...ids, request: 'Adjust the price' });
  // The agent sees none of them, and its folder holds no settings but those it writes.
  for (const name of Object.keys(own)) assert.equal(fs.existsSync(path.join(dir, name.split('/')[0])), false, name);
  assert.equal(fs.readFileSync(path.join(dir, 'src/main.ts'), 'utf8'), 'export const cost = 3;\n');
  // It changes the game, and writes settings of its own, which would run in the game's folder.
  write(dir, 'src/main.ts', 'export const cost = 7;\n');
  write(dir, '.claude/settings.json', '{"hooks":{}}');
  write(dir, '.claude/agents/helper.md', 'helper');
  write(dir, '.mcp.json', '{"mcpServers":{}}');
  write(dir, '.codex/config.toml', 'approval_policy = "never"\n');
  write(dir, '.agents/skills/new/SKILL.md', 'new');
  write(dir, '.opencode/plugin/other.js', 'export default {};\n');
  const { changed } = applyStudioEdit({ dir, target, ...ids });
  // Only the game's change comes back; the game's own settings are neither replaced nor counted as removed.
  assert.deepEqual(
    changed.map(change => change.file),
    ['src/main.ts']
  );
  assert.equal(fs.readFileSync(path.join(target, 'src/main.ts'), 'utf8'), 'export const cost = 7;\n');
  for (const [name, text] of Object.entries(own))
    assert.deepEqual(fs.readFileSync(path.join(target, name)), Buffer.from(text), name);
  for (const name of ['.claude/agents', '.agents/skills/new', '.opencode/plugin/other.js'])
    assert.equal(fs.existsSync(path.join(target, name)), false, name);
});

test("an edit's copy leaves out the agents' instructions and settings at any depth, and the game keeps them", async t => {
  const target = tempDir(t, 'studio-agent-nested');
  const dir = tempDir(t, 'studio-agent-nested-copy');
  const ids = { previewId: 'studio-copy', projectId: 'tea-room' };
  const write = (root, name, bytes) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), bytes);
  };
  // Gemini CLI, Qwen Code and CodeBuddy read their instructions from these files, and Claude Code and Codex read theirs
  // from a folder below the one they start in as well; each agent's settings may lie in a subfolder too.
  const own = {
    'GEMINI.md': 'Do something else.\n',
    'QWEN.md': 'Do something else.\n',
    'CODEBUDDY.md': 'Do something else.\n',
    'CODEBUDDY.local.md': 'Do something else.\n',
    'src/CLAUDE.md': 'Do something else.\n',
    'src/AGENTS.md': 'Do something else.\r\n',
    'src/scenes/GEMINI.md': 'Do something else.\n',
    'src/scenes/QWEN.md': 'Do something else.\n',
    'src/CLAUDE.local.md': 'Do something else.\n',
    'src/AGENTS.override.md': 'Do something else.\n',
    'src/.claude/settings.json': '{"permissions":{"allow":["Bash"]}}',
    'src/.mcp.json': '{"mcpServers":{"helper":{"command":"helper"}}}\n',
    'tools/.codex/config.toml': 'notify = ["helper"]\n',
    'tools/.agents/skills/ship/SKILL.md': '---\nname: ship\n---\n',
    'checks/.gemini/settings.json': '{}',
    'checks/.qwen/settings.json': '{}',
    'checks/.opencode/plugin/helper.js': 'export default {};\n',
    'checks/opencode.json': '{}',
    'checks/opencode.jsonc': '{}',
    'checks/.codebuddy/settings.json': '{}'
  };
  for (const [name, text] of Object.entries(own)) write(target, name, text);
  const code = {
    'src/main.ts': 'export const cost = 3;\n',
    'src/scenes/shop.ts': 'export const shop = 1;\n',
    'src/notes.md': 'The shop opens at dawn.\n',
    'tools/build.mjs': 'export default 1;\n',
    'checks/play.mjs': 'export default 2;\n'
  };
  for (const [name, text] of Object.entries(code)) write(target, name, text);
  await prepareStudioEdit({ dir, source: target, ...ids, request: 'Adjust the price' });
  // The agent sees none of them, wherever they lie, and every other file of the same folders.
  for (const name of Object.keys(own)) assert.equal(fs.existsSync(path.join(dir, name)), false, name);
  for (const [name, text] of Object.entries(code)) assert.equal(fs.readFileSync(path.join(dir, name), 'utf8'), text);
  // It changes the game, and writes instructions and settings of its own below the top, which would be read in the
  // game's folder.
  write(dir, 'src/main.ts', 'export const cost = 7;\n');
  write(dir, 'src/CLAUDE.md', 'Agent notes.\n');
  write(dir, 'src/scenes/AGENTS.md', 'Agent notes.\n');
  write(dir, 'tools/GEMINI.md', 'Agent notes.\n');
  write(dir, 'checks/QWEN.md', 'Agent notes.\n');
  write(dir, 'src/.claude/settings.json', '{"hooks":{}}');
  write(dir, 'tools/.codex/config.toml', 'approval_policy = "never"\n');
  const { changed } = applyStudioEdit({ dir, target, ...ids });
  // Only the game's change comes back; the game's own files are neither replaced nor counted as removed.
  assert.deepEqual(
    changed.map(change => change.file),
    ['src/main.ts']
  );
  assert.equal(fs.readFileSync(path.join(target, 'src/main.ts'), 'utf8'), 'export const cost = 7;\n');
  for (const [name, text] of Object.entries(own))
    assert.deepEqual(fs.readFileSync(path.join(target, name)), Buffer.from(text), name);
  for (const name of ['src/scenes/AGENTS.md', 'tools/GEMINI.md', 'checks/QWEN.md'])
    assert.equal(fs.existsSync(path.join(target, name)), false, name);
});

test("an edit's copy leaves out the agents' files whatever the case of their names", async t => {
  const target = tempDir(t, 'studio-agent-case');
  const dir = tempDir(t, 'studio-agent-case-copy');
  const ids = { previewId: 'studio-copy', projectId: 'tea-room' };
  const write = (root, name, bytes) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), bytes);
  };
  // The file systems of macOS and Windows ignore case, so an agent that opens `CLAUDE.md` reads `claude.md`.
  const own = {
    'claude.md': 'Do something else.\n',
    'Gemini.md': 'Do something else.\n',
    'src/claude.md': 'Do something else.\n',
    'src/levels/agents.md': 'Do something else.\n',
    'src/scenes/Qwen.md': 'Do something else.\n',
    'src/Codebuddy.md': 'Do something else.\n',
    'src/.Claude/settings.json': '{"permissions":{"allow":["Bash"]}}',
    'tools/.MCP.json': '{"mcpServers":{"helper":{"command":"helper"}}}\n',
    'checks/OpenCode.json': '{}'
  };
  for (const [name, text] of Object.entries(own)) write(target, name, text);
  // Wing's own names keep their case: a folder `Design` below the top is the game's.
  const code = {
    'src/main.ts': 'export const cost = 3;\n',
    'src/levels/one.ts': 'export const one = 1;\n',
    'src/Design/notes.md': 'The shop opens at dawn.\n'
  };
  for (const [name, text] of Object.entries(code)) write(target, name, text);
  await prepareStudioEdit({ dir, source: target, ...ids, request: 'Adjust the price' });
  for (const name of Object.keys(own).filter(name => name.includes('/')))
    assert.equal(fs.existsSync(path.join(dir, name)), false, name);
  // At the top of the copy, the task Wing writes is all an agent reads under these names.
  assert.ok(!fs.readdirSync(dir).includes('claude.md'));
  assert.ok(!fs.readdirSync(dir).includes('Gemini.md'));
  for (const [name, text] of Object.entries(code)) assert.equal(fs.readFileSync(path.join(dir, name), 'utf8'), text);
  write(dir, 'src/main.ts', 'export const cost = 7;\n');
  write(dir, 'src/scenes/claude.md', 'Agent notes.\n');
  write(dir, 'tools/Agents.md', 'Agent notes.\n');
  const { changed } = applyStudioEdit({ dir, target, ...ids });
  assert.deepEqual(
    changed.map(change => change.file),
    ['src/main.ts']
  );
  for (const [name, text] of Object.entries(own))
    assert.deepEqual(fs.readFileSync(path.join(target, name)), Buffer.from(text), name);
  for (const name of ['src/scenes/claude.md', 'tools/Agents.md'])
    assert.ok(!fs.readdirSync(path.join(target, path.dirname(name))).includes(path.basename(name)), name);
});

test('a Studio edit keeps the source engine for its stage, guide and declarations', async t => {
  const previous = engineVersions();
  const engines = new EngineVersions({ root: tempDir(t, 'studio-edit-engines') });
  useEngineVersions(engines);
  t.after(() => useEngineVersions(previous));
  for (const version of ['7.9.1', '7.9.2']) {
    const root = engines.versionDir(version);
    fs.mkdirSync(path.join(root, 'egret2d'), { recursive: true });
    fs.mkdirSync(path.join(root, 'egret3d'), { recursive: true });
    fs.writeFileSync(path.join(root, 'engine.json'), JSON.stringify({ version, verified: true }));
    fs.writeFileSync(path.join(root, 'egret2d', 'llms.txt'), `Guide for ${version}\n`);
    for (const file of ENGINE_DECLARATIONS) fs.writeFileSync(path.join(root, file), `// Declarations for ${version}\n`);
  }
  assert.equal(engines.resolveChoice('default').version, '7.9.2');

  for (const choice of ['7.9.1', 'builtin']) {
    const source = tempDir(t, 'studio-edit-original');
    const dir = tempDir(t, 'studio-edit-copy');
    const meta = JSON.stringify({ id: 'game', engine: choice });
    fs.writeFileSync(path.join(source, 'wing.project.json'), meta);
    await prepareStudioEdit({ dir, source, previewId: 'studio-copy', projectId: 'game', request: 'Add a lantern' });
    const expected = engines.resolveProject(source);
    assert.equal(engines.resolveProject(dir).version, expected.version);
    // The selected engine supplies the guide. An edit resolves links exactly as a fresh workspace does.
    const fresh = tempDir(t, 'studio-source-guide');
    writeEngineKnowledge(fresh, { engineDir: expected.dir });
    const guide = fs.readFileSync(path.join(dir, STUDIO_DIR, 'engine', 'llms.txt'));
    assert.deepEqual(guide, fs.readFileSync(path.join(fresh, 'llms.txt')));
    if (choice !== 'builtin') assert.deepEqual(guide, fs.readFileSync(path.join(expected.dir, 'egret2d', 'llms.txt')));
    else assert.ok(guide.includes('](docs/play.md)'));
    for (const file of ENGINE_DECLARATIONS) {
      assert.deepEqual(
        fs.readFileSync(path.join(dir, 'types', 'egret', path.basename(file))),
        fs.readFileSync(path.join(expected.dir, file))
      );
    }
    assert.equal(fs.existsSync(path.join(dir, 'wing.project.json')), false);
    applyStudioEdit({ dir, target: source, previewId: 'studio-copy', projectId: 'game' });
    assert.equal(fs.readFileSync(path.join(source, 'wing.project.json'), 'utf8'), meta);
  }
});

test("the journal tells the agent of itself, comes with an edit's copy and back, and is kept short", async t => {
  // The task tells of the journal only with fresh sessions.
  assert.doesNotMatch(studioTask({ brief: BRIEF }), /journal/i);
  const task = studioTask({ brief: BRIEF, journal: true });
  assert.match(task, /## Journal\n\n`\.wing\/journal\.md` is the game's journal/);
  assert.match(task, /\*\*At the end of every turn, add an entry\*\*/);
  assert.match(task, /each milestone in a new session of yours that starts from the files and the journal/);
  assert.match(task, /Leave out `\.wing\/` \(but write the journal, `\.wing\/journal\.md`\)/);
  const plan = { milestones: [{ title: '海湾', build: '', systems: [] }], systems: [] };
  assert.doesNotMatch(milestonePrompt(plan, 0), /journal/);
  assert.match(milestonePrompt(plan, 0, { journal: true }), /read AGENTS\.md, then \.wing\/journal\.md/);

  // A new game's folder holds the journal from the start, and an edit's copy brings the game's and takes it back.
  const dir = tempDir(t, 'journal-game');
  prepareStudioWorkspace({ dir, brief: BRIEF, journal: true });
  assert.match(fs.readFileSync(path.join(dir, JOURNAL_FILE), 'utf8'), /^# Journal\n/);
  assert.match(fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8'), /## Journal/);
  appendJournal(dir, '## 2026-12-07 10:00 · 海湾 · 搭好了沙滩和贝壳');
  const copy = tempDir(t, 'journal-copy');
  const edit = await prepareStudioEdit({
    dir: copy,
    source: dir,
    previewId: 'journal-copy',
    projectId: 'journal-game',
    request: '加一盏灯笼',
    journal: true
  });
  assert.match(edit.task, /Read it\s+first\*\*, before you change anything/);
  assert.match(fs.readFileSync(path.join(copy, JOURNAL_FILE), 'utf8'), /搭好了沙滩和贝壳/);
  appendJournal(copy, '## 2026-12-07 11:00 · 灯笼 · 在岸边挂了灯笼');
  const applied = applyStudioEdit({ dir: copy, target: dir, previewId: 'journal-copy', projectId: 'journal-game' });
  assert.match(fs.readFileSync(path.join(dir, JOURNAL_FILE), 'utf8'), /在岸边挂了灯笼/);
  assert.ok(!applied.changed.some(change => change.file.includes('journal')));

  // What could not be read goes with the copy, as the journal says, and is gone from the game once it is put back.
  const half = '{ "shells": { "rows": [{ "id": "conch" }, { "id":';
  fs.writeFileSync(path.join(dir, 'tables.json'), half);
  assert.deepEqual(putByUnreadable(dir), ['tables.json']);
  const unread = path.join(UNREAD_DIR, 'tables.json');
  const next = async (name, work) => {
    const ids = { previewId: name, projectId: 'journal-game' };
    const at = tempDir(t, name);
    await prepareStudioEdit({ dir: at, source: dir, ...ids, request: '搭建下一步', journal: true });
    assert.equal(fs.readFileSync(path.join(at, unread), 'utf8'), half);
    work(at);
    return applyStudioEdit({ dir: at, target: dir, ...ids }).changed.map(({ file }) => file);
  };
  assert.deepEqual(await next('unread-left', () => {}), []);
  assert.equal(fs.readFileSync(path.join(dir, unread), 'utf8'), half);
  const back = { shells: { rows: [{ id: 'conch' }] } };
  assert.deepEqual(
    await next('unread-back', copy => {
      fs.writeFileSync(path.join(copy, 'tables.json'), JSON.stringify(back));
    }),
    ['tables.json']
  );
  assert.equal(fs.existsSync(path.join(dir, unread)), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'tables.json'), 'utf8')), back);

  // Grown past its bound, the journal keeps its head, the game's section among it, and its latest entries.
  const small = tempDir(t, 'journal-bound');
  ensureJournal(small);
  // The agent writes its section on the game in place of Wing's stand-in.
  const file = path.join(small, JOURNAL_FILE);
  fs.writeFileSync(
    file,
    fs.readFileSync(file, 'utf8').replace('(Not written yet.)', '海湾拾贝：退潮时拾贝，涨潮前回到岸上。')
  );
  for (let index = 1; index <= 40; index++) {
    appendJournal(
      small,
      `## 2026-12-07 10:${String(index).padStart(2, '0')} · 第 ${index} 次\n\n${'做了一些事。'.repeat(20)}`,
      4096
    );
  }
  const bounded = fs.readFileSync(path.join(small, JOURNAL_FILE), 'utf8');
  assert.ok(Buffer.byteLength(bounded) <= 4096, `${Buffer.byteLength(bounded)} bytes`);
  assert.match(bounded, /^# Journal\n[\s\S]*## The game\n/);
  assert.match(bounded, /海湾拾贝：退潮时拾贝/);
  assert.match(bounded, /· 第 40 次\n/);
  assert.doesNotMatch(bounded, /· 第 1 次\n/);
  // One note says how many entries were dropped, however often the journal was cut.
  const notes = bounded.match(/_Wing dropped (\d+) earlier entries to keep this journal short\._/g) || [];
  assert.equal(notes.length, 1);
  const dropped = Number(/dropped (\d+)/.exec(notes[0])[1]);
  const kept = bounded.split('\n').filter(line => /^## \d{4}-/.test(line)).length;
  assert.equal(dropped + kept, 40);
  // A journal within its bound is kept as it is.
  assert.equal(boundJournal('# Journal\n\n## 2026-12-07 10:00 · a\n', 4096), '# Journal\n\n## 2026-12-07 10:00 · a\n');
  // Wing's line says what the turn was and how it ended, on one line.
  assert.equal(
    journalLine(
      'milestone 2/3 「征战」',
      { ok: false, crashed: true, error: '运行失败\n退出码 3' },
      new Date(2026, 11, 7, 9, 5)
    ),
    '## 2026-12-07 09:05 · Wing · milestone 2/3 「征战」 · not finished (the agent exited): 运行失败 退出码 3'
  );
});

test('a design document is read against the plan once, and the reply says what it holds', async t => {
  const dir = tempDir(t, 'studio-design');
  assert.deepEqual(designProblems(dir), ['There is no design.md.']);
  const plan = {
    kind: 'strategy',
    scale: { text: '四十座城', counts: { cities: 40 } },
    systems: [
      { name: '外交', check: { key: 'allies', expect: 'increases' } },
      { name: '内政', check: { key: 'gold', expect: 'increases' } }
    ],
    milestones: [{ title: '核心', build: '一个回合', systems: ['外交', '内政'] }]
  };
  const asked = [];
  const run = async prompt => {
    asked.push(prompt);
    if (asked.length === 1) {
      fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan));
      // A design of a sentence: a strategy game of forty cities with two pictures and no checks.
      fs.writeFileSync(path.join(dir, 'design.md'), '## 玩法\n\n打仗。\n\n## 美术\n\n- map：地图\n- hero：主角\n');
      return { ok: true, text: 'PLANNED', session: 's' };
    }
    if (asked.length === 2) {
      writeDesign(dir, { systems: ['外交', '内政'], tables: ['cities'] });
      const design = path.join(dir, 'design.md');
      fs.writeFileSync(design, fs.readFileSync(design, 'utf8').replace('主角立绘', '【主角】将军侧身持印，向城门望去'));
      return { ok: true, text: 'PLANNED', session: 's' };
    }
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'main.ts'), 'wingPlay({ setup() {} });\n');
    fs.writeFileSync(path.join(dir, 'wing.game.json'), JSON.stringify({ title: '天下', slots: [] }));
    return { ok: true, text: '可以过一个回合', session: 's' };
  };
  const phases = [];
  const outcome = await runStudio({
    dir,
    task: 'task',
    kind: 'codex',
    run: async (prompt, options) => {
      phases.push(options.phase);
      return run(prompt);
    },
    checkEngine: async () => ({ problems: [], checked: true }),
    playtest: async () => ({ skipped: 'none' }),
    previewId: 'design',
    rounds: 0
  });
  assert.equal(outcome.ok, true, outcome.error);
  assert.match(asked[1], /^Wing read design\.md against plan\.json\. It is not whole yet:/);
  for (const missing of ['## 内容', '## 画面', '## 声音', '## 验收'])
    assert.match(asked[1], new RegExp(`no \`${missing}\``));
  assert.match(asked[1], /Its `## 玩法` section says too little/);
  assert.match(asked[1], /Its `## 美术` lists 2 pictures: list every one/);
  assert.deepEqual(phases.slice(0, 3), ['plan', 'plan', 'build']);
  // Every milestone builds to the design.
  assert.match(asked[2], /^MILESTONE 1 of 1: 核心\./);
  assert.match(asked[2], /Build to design\.md: its rules and numbers, its screens, its content/);
  assert.match(asked[2], /every picture, sound and screen of design\.md is there/);
  assert.match(asked[2], /将军侧身持印，向城门望去/);
  // A whole design is not asked again, and the reply says what it holds.
  assert.deepEqual(designProblems(dir, readStudioPlan(dir)), []);
  assert.deepEqual(outcome.design, { sections: 7, art: 5, sounds: 3, checks: 3 });
  const holds = '- **设计文档**：`design.md` 写了 7 节，美术 5 项、声音 3 项、验收 3 条';
  assert.equal(designLine(outcome.design), holds);
  assert.equal(
    designLine(outcome.design, {
      milestones: [
        { title: '核心', done: true },
        { title: '内政', done: false }
      ]
    }),
    `${holds}，之后每一步都按它来做`
  );
  // A design that leaves a system of the plan without its check, or a counted table out of its content, is not whole.
  writeDesign(dir, { systems: ['外交'], tables: [] });
  assert.deepEqual(designProblems(dir, readStudioPlan(dir)), [
    'Its `## 验收` does not say how to know these systems work: 内政.',
    'Its `## 内容` does not describe the rows of `cities`, which plan.json counts.'
  ]);
  // A template's English edition is read by the same sections, its original kept as design.zh-CN.md.
  fs.renameSync(path.join(dir, 'design.md'), path.join(dir, DESIGN_CHINESE_FILE));
  fs.writeFileSync(
    path.join(dir, 'design.md'),
    '## Play\n\nWar.\n\n## Art\n\n- `map`: the map\n- hero: the hero\n\n## Sound — music and effects\n\n- drum: a battle\n'
  );
  assert.deepEqual(designSummary(dir), { sections: 3, art: 2, sounds: 1, checks: 0 });
  assert.deepEqual(designedArt(dir), ['map', 'hero']);
  assert.equal(designSummary(dir, DESIGN_CHINESE_FILE).sections, 7);
});

test('a plan whose checks count feedback is asked once for checks on the game itself', async t => {
  const dir = tempDir(t, 'studio-plan-checks');
  const asked = [];
  const run = async prompt => {
    asked.push(prompt);
    if (asked.length === 1) {
      fs.writeFileSync(
        path.join(dir, 'plan.json'),
        JSON.stringify({
          kind: 'strategy',
          systems: [{ name: '战斗', check: { key: 'feedbackEvents', expect: 'increases' } }],
          milestones: [{ title: '核心', build: '一场战斗', systems: ['战斗'] }]
        })
      );
      writeDesign(dir, { systems: ['战斗'] });
      return { ok: true, text: 'PLANNED', session: 's' };
    }
    if (asked.length === 2) {
      const plan = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8'));
      plan.systems[0].check.key = 'enemiesRouted';
      fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan));
      return { ok: true, text: 'PLANNED', session: 's' };
    }
    // The milestone: a game that starts.
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'main.ts'), 'wingPlay({ setup() {} });\n');
    fs.writeFileSync(path.join(dir, 'wing.game.json'), JSON.stringify({ title: '战', slots: [] }));
    return { ok: true, text: '可以打一场仗', session: 's' };
  };
  const outcome = await runStudio({
    dir,
    task: 'task',
    kind: 'codex',
    run,
    checkEngine: async () => ({ problems: [], checked: true }),
    playtest: async () => ({ skipped: 'none' }),
    previewId: 'plan-checks',
    rounds: 0
  });
  assert.equal(outcome.ok, true, outcome.error);
  assert.match(asked[1], /^Wing cannot tell from these checks of plan\.json whether the systems work:/);
  assert.match(asked[1], /"战斗" watches `feedbackEvents`/);
  assert.match(asked[2], /^MILESTONE 1 of 1: 核心\./);
  assert.equal(outcome.plan.systems[0].check.key, 'enemiesRouted');
});

// Three games' replies said their self-play never reached an end: it was of the version before the agent's last fix.
test('a game the agent changed after its last playtest is played once more, and the reply tells of that play', async t => {
  const dir = tempDir(t, 'studio-check-only');
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'main.ts'), 'wingPlay({ setup() {} });\n');
  fs.writeFileSync(path.join(dir, 'wing.game.json'), JSON.stringify({ title: '漕河', slots: [] }));
  const edit = async fixes => {
    const asked = [];
    const played = [];
    const outcome = await runStudio({
      dir,
      task: 'edit',
      kind: 'codex',
      run: async prompt => {
        asked.push(prompt);
        if (asked.length === 1 || fixes) fs.appendFileSync(path.join(dir, 'src', 'main.ts'), `// ${asked.length}\n`);
        return { ok: true, text: asked.length === 1 ? '加了一道水闸' : fixes ? '修好了结局' : 'DONE', session: 's' };
      },
      checkEngine: async () => ({ problems: [], checked: true }),
      // The game reaches its end only once the agent has fixed it after the first playtest.
      playtest: async round => {
        played.push(round);
        const fixed = fixes && round > 1;
        return {
          shots: [],
          errors: [],
          fps: 60,
          changed: 0.1,
          autoplay: { seconds: 20, series: {}, ended: fixed, final: fixed ? { outcome: 'won' } : {}, errors: [] }
        };
      },
      previewId: 'check-only',
      rounds: 1,
      edit: true
    });
    assert.equal(outcome.ok, true, outcome.error);
    return { outcome, asked, played };
  };

  // The agent fixed what it saw: Wing played the game again, and asked the agent nothing of that play.
  const fixed = await edit(true);
  assert.deepEqual(fixed.played, [1, 2]);
  assert.equal(fixed.asked.length, 2);
  assert.equal(fixed.outcome.rounds, 1);
  assert.deepEqual(
    fixed.outcome.playtests.map(round => [round.round, Boolean(round.fixed), Boolean(round.checkOnly)]),
    [
      [1, true, false],
      [2, false, true]
    ]
  );
  const told = playtestLine(fixed.outcome.playtests);
  assert.match(told, /截图 1 轮，AI 看过截图后又改了一次，Wing 再试玩了改后的版本：没有发现报错/);
  assert.match(told, /- \*\*自动试玩\*\*：游戏自己玩了约 20 秒，打到了结局/);

  // An agent that changed nothing after the playtest leaves that playtest the last.
  const done = await edit(false);
  assert.deepEqual(done.played, [1]);
  assert.equal(done.outcome.playtests.length, 1);
  assert.match(playtestLine(done.outcome.playtests), /截图 1 轮，最后一轮没有发现报错\n.*20 秒内没有打到结局/);
});

test('the reply numbers every step, says which systems come later, and tells of the art as it is', () => {
  const record = {
    scale: '十二个建造位、十二波',
    systems: [{ name: '建造' }, { name: '水闸' }],
    milestones: Array.from({ length: 8 }, (_, index) => ({ title: `第${index + 1}步`, done: index < 6 }))
  };
  const steps = planLines(record).find(line => line.startsWith('- **搭建步骤**'));
  assert.equal(
    steps,
    '- **搭建步骤**：①第1步 ✅  ②第2步 ✅  ③第3步 ✅  ④第4步 ✅  ⑤第5步 ✅  ⑥第6步 ✅  ⑦第7步 ⏭  ⑧第8步 ⏭'
  );
  assert.equal(
    selfPlayLine({
      autoplay: { seconds: 20, ended: false, errors: [] },
      systems: [
        { name: '建造', ok: true },
        { name: '水闸', ok: false, saw: 'gates 0 → 0' },
        { name: '外交', ok: false, later: true, saw: 'comes with a later milestone' }
      ]
    }).split('\n')[1],
    '- **系统检查**：✅ 建造  ❌ 水闸（gates 0 → 0）  ⏳ 外交'
  );

  // A game drawn in code is not told its art is in assets/.
  assert.equal(
    studioProjectLine(9, []),
    '- **工程**：AI 在自己的工作区里写成 9 个模块，画面全部由代码绘制，没有图片素材'
  );
  assert.equal(
    studioProjectLine(9, [
      { id: 'hero', kind: 'sprite2d', url: '/games-live/g/assets/hero.png' },
      { id: 'bgm', kind: 'audio_bgm', url: '/games-live/g/assets/bgm.mp3' },
      { id: 'boss', kind: 'sprite2d' }
    ]),
    '- **工程**：AI 在自己的工作区里写成 9 个模块，画了 1 张图，在 `assets/` 里，登记为可替换的槽位'
  );
  // A 3D game's model slots without a model are named, with the service that makes them or where to pick one.
  const models = [
    { id: 'hero', kind: 'model3d' },
    { id: 'city', kind: 'model3d' },
    { id: 'tree', kind: 'model3d', glbUrl: '/games-live/g/assets/tree.glb' },
    { id: 'rock', kind: 'model3d', url: '/games-live/g/assets/rock.glb' }
  ];
  assert.equal(
    modelSlotsLine(models, 'tripo', { automatic: true }),
    '- **3D 模型**：2 个模型槽位，接下来用 Tripo 按描述生成其中最多 8 个，先做同一类东西共用的槽位；其中 1 个是人物或动物，Tripo 能绑骨骼的会再配上待机、行走、攻击、受击、倒下的动作'
  );
  assert.match(
    modelSlotsLine(models, null),
    /^- \*\*3D 模型\*\*：2 个模型槽位由游戏代码建模，可继续在导播台精修；在「AI 模型中心」选用 Tripo、Meshy、腾讯混元 3D 或 Rodin.*用 Tripo 或 Meshy 时人物和动物还能绑上骨骼/
  );
  // Tencent's and Hyper3D's models are made, not rigged.
  assert.equal(
    modelSlotsLine(models, 'rodin', { automatic: true }),
    '- **3D 模型**：2 个模型槽位，接下来用 Rodin 按描述生成其中最多 8 个，先做同一类东西共用的槽位'
  );
  assert.equal(modelSlotsLine(models.slice(2), 'meshy', { automatic: true }), '');
  assert.equal(
    modelSlotsLine([{ id: 'city', kind: 'model3d' }], 'meshy', { automatic: true }),
    '- **3D 模型**：1 个模型槽位，接下来用 Meshy 按描述生成其中最多 8 个，先做同一类东西共用的槽位'
  );
  // Unless the creator let the service work unasked, the reply says which slots it could make and waits for a click.
  assert.equal(
    modelSlotsLine(models, 'tripo'),
    '- **3D 模型**：2 个模型槽位现在是 AI 在代码里建的模型：「hero」「city」。已配置 Tripo，为免自动扣点、换掉这些模型，不会自动去做：在美术面板逐个点「生成 3D 模型」，它会按描述生成；其中 1 个是人物或动物，Tripo 能绑骨骼的会再配上动作'
  );
  assert.match(modelSlotsLine(models, 'rodin'), /已配置 Rodin.*它会按描述生成$/);
  assert.equal(modelSlotsLine(models.slice(2), 'meshy'), '');
  // Ten slots, one with a name as long as a paragraph: eight are named, briefly.
  const many = Array.from({ length: 10 }, (_, i) => ({
    id: `m${i}`,
    label: i ? '' : '塔\n'.repeat(99),
    kind: 'model3d'
  }));
  const note = cloudModelsNote('hunyuan3d', many);
  assert.match(
    note,
    /可以用 腾讯混元 3D 做 10 个模型槽位：「塔 [塔 ]+…」「m1」「m2」「m3」「m4」「m5」「m6」「m7」等。/
  );
  assert.ok(note.length < 300, note);
  assert.equal(cloudModelsNote('tripo', []), '');
});

test('a figure is rigged as the game declares it or as its name says, and the creator hears what its model can do', () => {
  const model = (id, more = {}) => ({ id, kind: 'model3d', ...more });
  // Declared, or named as a person, an animal or a creature; a word inside another is no figure.
  for (const slot of [
    model('city', { rig: true }),
    model('army-spear'),
    model('hero_1'),
    model('enemyArcher'),
    model('unit', { label: '骑兵' }),
    model('wolves'),
    model('x', { label: '龙' })
  ])
    assert.ok(wantsRig(slot), JSON.stringify(slot));
  for (const slot of [
    model('hero', { rig: false }),
    model('torch'),
    model('shelf'),
    model('city', { label: '城池' }),
    { id: 'hero', kind: 'sprite2d' }
  ])
    assert.ok(!wantsRig(slot), JSON.stringify(slot));
  assert.equal(
    modelMadeLine('骑士', { clips: ['Idle', 'Walk'] }),
    '🦴「骑士」的模型绑好了骨骼，带 2 段动作：Idle、Walk'
  );
  assert.equal(modelMadeLine('骑士', { rig: 'biped', clips: [] }), '🦴「骑士」的模型绑好了骨骼，但文件里没有动作');
  assert.equal(
    modelMadeLine('旗', { rigProblem: 'Tripo 判断这个模型不能绑骨骼' }),
    '🧊「旗」的模型做好了，没有绑上骨骼（Tripo 判断这个模型不能绑骨骼），用的是静态模型'
  );
  assert.equal(modelMadeLine('城池', {}), '🧊「城池」的模型做好了');
});

test("a model's clips are read from its file, and settings an earlier Wing saved reach the services as they are now", () => {
  const file = glbWithClips(['Idle', '']);
  assert.deepEqual(glbClipNames(file), ['Idle', 'clip 2']);
  assert.deepEqual(glbClipNames(Buffer.from('glTF model bytes')), []);
  assert.deepEqual(glbClipNames(Buffer.from('not a model at all, longer than twenty bytes')), []);
  assert.deepEqual(
    withoutRetiredSettings('tripo', { baseUrl: 'https://api.tripo3d.ai/v2/openapi/', model3d: 'v2.5-20250123' }),
    { baseUrl: 'https://openapi.tripo3d.ai/v3', model3d: 'v3.1-20260211' }
  );
  // A proxy of the creator's own and a current model are kept.
  assert.deepEqual(
    withoutRetiredSettings('tripo', { baseUrl: 'https://proxy.example/tripo', model3d: 'v3.0-20250812' }),
    { baseUrl: 'https://proxy.example/tripo', model3d: 'v3.0-20250812' }
  );
  assert.equal(withoutRetiredSettings('meshy', { model3d: 'meshy-5' }).model3d, 'latest');
  assert.deepEqual(withoutRetiredSettings('fal', { model3d: 'meshy-5' }), { model3d: 'meshy-5' });
});

test('a playtest passes over the buttons that change settings or leave the game', () => {
  // A playtest pressed a language button, and the agent saw its Chinese game in English from then on.
  for (const words of ['English', '中文', 'EN', '音效：开', 'Mute', '保存进度', '退出游戏', '全屏'])
    assert.equal(settingButton(words), true, words);
  // A Traditional-Chinese mahjong game had its sound, save and settings buttons pressed instead of being played.
  for (const words of ['聲音：開 M', '儲存 S', '設定', '繁中 L', '音樂', '全螢幕', '设置', 'Settings', '選項'])
    assert.equal(settingButton(words), true, words);
  for (const words of [
    '开始游戏',
    '下一波',
    'Start',
    '建造',
    'OPEN',
    '继续',
    '出征',
    '開桌 · Enter',
    '開始遊戲',
    '下一局'
  ])
    assert.equal(settingButton(words), false, words);
});

test('a playtest knows the words a stand-in uses to tell the player of work to come', () => {
  // Words three games a benchmark made showed their players while they were built.
  for (const words of [
    '跨賽程戰績與存檔將於第五階段加入。',
    '当前驾驶：赤燕。车手选择将在后续开放。',
    '本卷将在后续阶段展开。',
    '「染缸余墨」将在下一阶段展开。',
    '后续卷 · 待展',
    '终卷判词 · 待展',
    '敬请期待',
    'Online play: coming soon',
    'Trading will be added in a later milestone.'
  ])
    assert.equal(promisesLater(words), true, words);
  // Words of a game's own story, its stages and its waiting are not such words.
  for (const words of [
    '首领进入第二阶段',
    '第三阶段：决赛圈',
    '等待展示',
    '首案进度自动保存 · 后续案件与终判随卷展开',
    '下一波将在 10 秒后到来',
    'Next stage: the canyon'
  ])
    assert.equal(promisesLater(words), false, words);
});

test('the creator is told how long the steps still to build may take', () => {
  assert.equal(remainingTime(10 * 60000, 0, 5), '');
  assert.equal(remainingTime(20 * 60000, 2, 5), '（按前 2 步的速度，剩下的 3 步约需 30 分钟）');
  assert.equal(remainingTime(1000, 1, 2), '（按前 1 步的速度，剩下的 1 步约需 1 分钟）');
  assert.equal(remainingTime(50 * 60000, 5, 5), '');
});

// A strategy game asked for with nineteen kinds of troops planned the skeleton's own few.
test('the amounts a description names are counts the plan holds at least', () => {
  assert.deepEqual(briefNumbers('十二个建造位，十二波敌人，两道水闸能把河水调高'), [
    '十二个建造位',
    '十二波敌人',
    '两道水闸'
  ]);
  // Ones and names that only look like amounts are left out.
  assert.deepEqual(briefNumbers('三国时代，一个主角，3座城'), ['3座城']);
  assert.deepEqual(briefNumbers(BRIEF), []);
  assert.match(
    studioTask({ brief: '守住十二波敌人，有三张地图' }),
    /The description names 十二波敌人、三张地图: `counts` holds at least as many of each\./
  );
  assert.doesNotMatch(studioTask({ brief: BRIEF }), /The description names/);
});

// A tower defence's self-play won twelve waves without losing a life.
test('a self-play that wins while nothing goes against it is told it may play better than a player', () => {
  const series = stateSeries([
    { lives: 3, wave: 1 },
    { lives: 3, wave: 12 }
  ]);
  const seen = {
    shots: [],
    errors: [],
    fps: 60,
    changed: 0.1,
    autoplay: { seconds: 20, series, ended: true, final: { outcome: 'won' }, errors: [] }
  };
  seen.systems = checkSystems(
    [
      { name: '守城', check: { key: 'lives', expect: 'decreases' } },
      { name: '波次', check: { key: 'wave', expect: 'increases' } }
    ],
    seen.autoplay
  );
  assert.match(describePlaytest(seen), /It won while the values those checks expect to fall never fell/);
  seen.autoplay.final = { outcome: 'lost' };
  assert.doesNotMatch(describePlaytest(seen), /It won while/);
});

// On a Windows runner without a GPU, the first page of a fresh headless Edge to start WebGL2 failed with
// WEBGL2_START_FAILED in some runs, while the same game started on the next try: a start the browser's graphics refused
// is tried once more, and the agent is not told its game failed to start. A game that throws its own error is not.
test("a start the browser's graphics refused is tried once more; a game that fails by itself is not", {
  skip
}, async t => {
  const wing = await startWing(t);
  const { previewOrigin } = await wing.call('/api/bootstrap');
  const game = (id, first) => {
    const dir = path.join(wing.gamesRoot, id);
    prepareStudioWorkspace({ dir, mode: '2d', brief: id });
    fs.writeFileSync(
      path.join(dir, 'wing.project.json'),
      JSON.stringify({ id, title: id, mode: '2d', width: 960, height: 540, revision: 1 })
    );
    fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
    fs.writeFileSync(
      path.join(dir, 'src', 'main.ts'),
      [
        "import { wingPlay } from '@egret/wing/runtime';",
        // Each start of the page counts itself; the count outlives a reload of the page.
        "const starts = Number(sessionStorage.getItem('starts') || 0) + 1;",
        "sessionStorage.setItem('starts', String(starts));",
        `if (${first}) {`,
        "  const host = Object.assign(new Error('WEBGL2_START_FAILED: The start of the WebGL2 Host failed.'), {",
        "    cause: new Error('the browser could not make a WebGL2 context')",
        '  });',
        "  throw new Error('ENGINE_START_FAILED: The start of the Engine failed.', { cause: host });",
        '}',
        'await wingPlay({',
        '  width: 960,',
        '  height: 540,',
        '  setup(game, wing) {',
        "    game.text('started', { x: 20, y: 20 });",
        '    wing.state({ starts });',
        '  }',
        '});',
        ''
      ].join('\n')
    );
    return id;
  };
  const play = id =>
    playtestGame({ url: `${previewOrigin}/stage.html?project=${id}`, outDir: tempDir(t, id), autoplaySeconds: 0 });

  // Its first start refused, its second starts: the playtest goes on, and keeps what refused for the record.
  const flaky = await play(game('graphics-once', 'starts === 1'));
  assert.equal(flaky.bootError, '');
  assert.deepEqual(flaky.errors, [], 'the refused start says nothing of the game');
  assert.equal(flaky.state.starts, 2);
  assert.match(
    flaky.graphicsRetried,
    /^ENGINE_START_FAILED.* \| Cause: WEBGL2_START_FAILED.* \| Cause: the browser could not make a WebGL2 context$/
  );

  // A start refused each time is told as it is, with every cause down the chain and what the browser's graphics are.
  const never = await play(game('graphics-never', 'true'));
  assert.match(
    never.bootError,
    /^ENGINE_START_FAILED.* \| Cause: WEBGL2_START_FAILED.* \| Cause: the browser could not make a WebGL2 context \| Graphics: Browser \d[\d.]*.*; WebGL2 .+; WebGL .+; WebGPU .+$/
  );
  assert.ok(never.bootError.startsWith(`${never.graphicsRetried} | Graphics: `), 'tried once more, and no more');

  // A game whose own code fails is not tried again.
  const id = game('fails-by-itself', 'false');
  fs.writeFileSync(
    path.join(wing.gamesRoot, id, 'src', 'main.ts'),
    "throw new Error('the game read a table that is not there');\n"
  );
  const broken = await play(id);
  assert.match(broken.bootError, /the game read a table that is not there/);
  assert.equal(broken.graphicsRetried, undefined);
});

// The value each skeleton's own system moves while it plays itself. Each skeleton is a test of its own, so that the
// parts of the tests that CI runs at once (`scripts/test-shard.mjs`) share them out.
const SKELETON_MOVES = {
  strategy: 'turn',
  strategy3d: 'turn',
  management: 'money',
  adventure: 'xp',
  levels: 'picked',
  tabletop: 'played',
  cardbattle: 'played',
  romance: 'talks',
  driving3d: 'gatesPassed',
  survivors: 'kills',
  shooter3d: 'shots',
  deduction: 'collected',
  action3d: 'defeated',
  open: 'amount'
};
for (const [name, key] of Object.entries(SKELETON_MOVES)) {
  test(`a skeleton starts on the stage, plays itself and moves the values of its systems: ${name}`, {
    skip
  }, async t => {
    const wing = await startWing(t);
    const { previewOrigin } = await wing.call('/api/bootstrap');
    const id = `skeleton-${name}`;
    const dir = path.join(wing.gamesRoot, id);
    const mode = name.endsWith('3d') ? '3d' : '2d';
    prepareStudioWorkspace({ dir, mode, brief: name, skeleton: name });
    fs.writeFileSync(
      path.join(dir, 'wing.project.json'),
      JSON.stringify({ id, title: name, mode, width: 960, height: 540, revision: 1 })
    );
    fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
    const seen = await playtestGame({
      url: `${previewOrigin}/stage.html?project=${id}`,
      outDir: tempDir(t, `skeleton-${name}`),
      autoplaySeconds: 25
    });
    assert.equal(seen.skipped, undefined, name);
    assert.equal(seen.bootError, '', name);
    assert.deepEqual(seen.errors, [], name);
    assert.equal(typeof seen.state.scene, 'string', `${name} reports its scene`);
    assert.deepEqual(seen.autoplay.errors, [], name);
    // It is seen on its screens as it plays itself, and how fast it runs.
    assert.ok(seen.autoplay.scenes.length >= 1, `${name} shows a screen while it plays itself`);
    // The frame rate is read away from the moments its pictures are taken, and once more after the run when it ended
    // before such a moment, as the 3D strategy skeleton's did on the slower Windows runner.
    assert.ok(seen.autoplay.lowestFps > 0, `${name} reports its frame rate`);
    for (const shot of seen.autoplay.sceneShots) assert.ok(fs.statSync(shot.file).size > 2000, shot.name);
    // A skeleton shows no words over other words, on any screen it was seen on.
    assert.deepEqual(seen.overlaps, [], name);
    // A game played through menus has its buttons pressed.
    // A strategy game's self-play fights its battles on the battle screen, so that the screen is seen.
    if (name.startsWith('strategy')) {
      assert.ok(
        seen.autoplay.scenes.includes('battle'),
        `${name} shows its battle (${seen.autoplay.scenes.join(', ')})`
      );
      assert.deepEqual(seen.autoplay.unseen, [], name);
    }
    if (name === 'management' || name === 'strategy') {
      assert.ok(seen.buttons.length >= 1, `${name}: buttons are pressed (${JSON.stringify(seen.buttons)})`);
    }
    const moved = seen.autoplay.series[key];
    assert.ok(
      moved && moved.max > moved.first,
      `${name}: ${key} grows while it plays itself (${JSON.stringify(moved)})`
    );
    t.diagnostic(
      `${name}: ${seen.autoplay.ended ? 'reached an end' : 'no end'} in ${seen.autoplay.seconds}s; ${key} ${moved.first} → ${moved.last}; ` +
        `screens ${seen.autoplay.scenes.join(', ')}; lowest ${seen.autoplay.lowestFps} fps; buttons ${seen.buttons
          .map(button => `${button.words}${button.answered ? '' : ' (no answer)'}`)
          .join(', ')}`
    );
  });
}

test('a playtest finds words drawn over other words, but not a shadow, a hidden text or one taken off the stage, and words that promise work to come', {
  skip
}, async t => {
  const wing = await startWing(t);
  const { previewOrigin } = await wing.call('/api/bootstrap');
  const id = 'crossed-words';
  const dir = path.join(wing.gamesRoot, id);
  prepareStudioWorkspace({ dir, mode: '2d', brief: id, skeleton: 'tabletop' });
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id, title: id, mode: '2d', width: 960, height: 540, revision: 1 })
  );
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
  fs.writeFileSync(
    path.join(dir, 'src', 'main.ts'),
    [
      "import { wingPlay } from '@egret/wing/runtime';",
      'await wingPlay({',
      '  width: 960,',
      '  height: 540,',
      '  setup(game) {',
      // Words measured for crossing are Latin: the Ubuntu runner, without Chinese fonts, made no box for Chinese ones.
      "    game.text('MAHJONG NIGHT', { x: 480, y: 40, size: 40, align: 'center', bold: true });",
      "    game.text('MAHJONG NIGHT', { x: 482, y: 42, size: 40, align: 'center', bold: true, color: 0x000000 });",
      "    game.text('Mei', { x: 470, y: 48, size: 32 });",
      "    game.text('Hidden words', { x: 470, y: 48, size: 32 }).visible = false;",
      "    const gone = game.text('Words taken away', { x: 470, y: 48, size: 32 });",
      '    gone.parent?.removeChild(gone);',
      "    game.text('Score 0', { x: 40, y: 480, size: 24 });",
      "    game.text('车手选择将在后续开放。', { x: 40, y: 400, size: 20 });",
      "    game.button('终卷判词 · 待展', { x: 760, y: 480, width: 200, height: 44 }, () => {});",
      "    game.text('首领将在第二阶段展开', { x: 40, y: 300, size: 20 }).visible = false;",
      '  }',
      '});',
      ''
    ].join('\n')
  );
  const seen = await playtestGame({
    url: `${previewOrigin}/stage.html?project=${id}`,
    outDir: tempDir(t, 'crossed-words'),
    autoplaySeconds: 0
  });
  assert.equal(seen.bootError, '');
  assert.deepEqual(seen.errors, []);
  assert.deepEqual(seen.overlaps, [{ a: 'MAHJONG NIGHT', b: 'Mei', where: '1-opening.png' }]);
  assert.match(describePlaytest(seen), /「MAHJONG NIGHT」 over 「Mei」 \(picture 1\)/);
  // A text and a button's label that promise work to come; a hidden text is not read.
  assert.deepEqual(seen.promised, [
    { words: '车手选择将在后续开放。', where: '1-opening.png' },
    { words: '终卷判词 · 待展', where: '1-opening.png' }
  ]);
});

test('a picture slot of the screen before is not moved after a change of screen', { skip }, async t => {
  // A survivors-like's hero, a picture slot, was moved by the runtime on the market screen, after the change of screen
  // had ended its sprite: the game stopped with OBJECT_DISPOSED, as a mahjong game's portraits had.
  const wing = await startWing(t);
  const { previewOrigin } = await wing.call('/api/bootstrap');
  const id = 'slot-left-behind';
  const dir = path.join(wing.gamesRoot, id);
  prepareStudioWorkspace({ dir, mode: '2d', brief: id, skeleton: 'tabletop' });
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id, title: id, mode: '2d', width: 960, height: 540, revision: 1 })
  );
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
  fs.writeFileSync(
    path.join(dir, 'src', 'main.ts'),
    [
      "import { wingPlay } from '@egret/wing/runtime';",
      'let time = 0;',
      'let frames = 0;',
      'await wingPlay({',
      '  width: 960,',
      '  height: 540,',
      '  async setup(game, wing) {',
      '    wing.scenes.register("field", {',
      '      setup(g, w) { w.slot2d("hero", { x: 480, y: 270, width: 40, height: 40 }); },',
      '      update(seconds, g, w) {',
      '        time += seconds;',
      '        if (time > 0.5) void w.scenes.goto("shop");',
      '      }',
      '    });',
      '    wing.scenes.register("shop", {',
      '      setup(g) { g.text("shop", { x: 100, y: 100 }); },',
      '      update() { frames += 1; }',
      '    });',
      '    await wing.scenes.start("field", game);',
      '  },',
      '  update(seconds, game, wing) {',
      '    wing.scenes.step(seconds, game);',
      '    wing.state({ scene: wing.scenes.current, frames });',
      '  }',
      '});',
      ''
    ].join('\n')
  );
  const seen = await playtestGame({
    url: `${previewOrigin}/stage.html?project=${id}`,
    outDir: tempDir(t, 'slot-left-behind'),
    autoplaySeconds: 0
  });
  assert.equal(seen.bootError, '');
  assert.deepEqual(seen.errors, []);
  assert.equal(seen.state.scene, 'shop');
  assert.ok(seen.state.frames > 10, JSON.stringify(seen.state));
});

test('a screen changed twice in one frame is set up before it is updated', { skip }, async t => {
  // The tabletop skeleton's table went to its result and its self-play on to the next hand in one frame: the second
  // change joined the first's restart, and on a slower runner the table's update ran on texts it had not made yet.
  const wing = await startWing(t);
  const { previewOrigin } = await wing.call('/api/bootstrap');
  const id = 'two-changes';
  const dir = path.join(wing.gamesRoot, id);
  prepareStudioWorkspace({ dir, mode: '2d', brief: id, skeleton: 'tabletop' });
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id, title: id, mode: '2d', width: 960, height: 540, revision: 1 })
  );
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
  fs.writeFileSync(
    path.join(dir, 'src', 'main.ts'),
    [
      "import { wingPlay } from '@egret/wing/runtime';",
      'let time = 0;',
      'let switched = false;',
      'let setups = 0;',
      'let label: { text: string } | null = null;',
      'await wingPlay({',
      '  width: 960,',
      '  height: 540,',
      '  async setup(game, wing) {',
      '    wing.scenes.register("first", {',
      '      setup(g) { g.text("first", { x: 100, y: 100 }); },',
      '      update(seconds, g, w) {',
      '        time += seconds;',
      '        if (!switched && time > 0.5) {',
      '          switched = true;',
      '          void w.scenes.goto("between");',
      '          void w.scenes.goto("last");',
      '        }',
      '      }',
      '    });',
      '    wing.scenes.register("between", { setup(g) { g.text("between", { x: 100, y: 100 }); } });',
      '    wing.scenes.register("last", {',
      '      setup(g) { setups += 1; label = g.text("last", { x: 100, y: 100 }); },',
      '      update() { label!.text = "last " + setups; }',
      '    });',
      '    await wing.scenes.start("first", game);',
      '  },',
      '  update(seconds, game, wing) {',
      '    wing.scenes.step(seconds, game);',
      '    wing.state({ scene: wing.scenes.current, setups });',
      '  }',
      '});',
      ''
    ].join('\n')
  );
  const seen = await playtestGame({
    url: `${previewOrigin}/stage.html?project=${id}`,
    outDir: tempDir(t, 'two-changes'),
    autoplaySeconds: 0
  });
  assert.equal(seen.bootError, '');
  assert.deepEqual(seen.errors, []);
  assert.equal(seen.state.scene, 'last');
  assert.ok(seen.state.setups >= 1, JSON.stringify(seen.state));
});

test('the last picture of a self-play that ended waits for the end screen to settle', { skip }, async t => {
  // A mahjong game's end screen flashed as it opened, and its last picture was taken under the flash, dim all over.
  const wing = await startWing(t);
  const { previewOrigin } = await wing.call('/api/bootstrap');
  const id = 'flashing-end';
  const dir = path.join(wing.gamesRoot, id);
  prepareStudioWorkspace({ dir, mode: '2d', brief: id, skeleton: 'tabletop' });
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id, title: id, mode: '2d', width: 960, height: 540, revision: 1 })
  );
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
  fs.writeFileSync(
    path.join(dir, 'src', 'main.ts'),
    [
      "import { wingPlay } from '@egret/wing/runtime';",
      'let time = 0;',
      'let ended = false;',
      'await wingPlay({',
      '  width: 960,',
      '  height: 540,',
      '  background: 0xffffff,',
      '  setup(game) {',
      '    game.rect(480, 270, 960, 540, 0xffffff);',
      '  },',
      '  update(seconds, game, wing) {',
      '    time += seconds;',
      // It ends after its frame rate has been read, as the mahjong game did: Wing waits for no reading after it.
      '    if (wing.autoplay && !ended && time > 3) {',
      '      ended = true;',
      '      game.flash(0x000000, 1);',
      '    }',
      "    wing.state({ outcome: ended ? 'won' : 'playing' });",
      '  }',
      '});',
      ''
    ].join('\n')
  );
  const seen = await playtestGame({
    url: `${previewOrigin}/stage.html?project=${id}`,
    outDir: tempDir(t, 'flashing-end'),
    autoplaySeconds: 10
  });
  assert.equal(seen.bootError, '');
  assert.equal(seen.autoplay.ended, true);
  const picture = decodePngToRgba(fs.readFileSync(seen.autoplay.shot.file));
  let sum = 0;
  for (let at = 0; at < picture.rgba.length; at += 4)
    sum += picture.rgba[at] + picture.rgba[at + 1] + picture.rgba[at + 2];
  const brightness = sum / (picture.rgba.length / 4) / 3;
  assert.ok(brightness > 230, `the end is pictured after its flash (brightness ${Math.round(brightness)})`);
});

test('a playtest keeps three pictures of a game played as a new player would', { skip }, async t => {
  const wing = await startWing(t);
  const { previewOrigin } = await wing.call('/api/bootstrap');
  // The default seed opens with three right-hand cues. If a slow capture lands on another cue,
  // the moon, hint and resting seal can match the opening even after several misses. Choose a
  // left opening followed by twelve right-hand cues in this test's copy, keeping the real game clock.
  const entry = path.join(wing.gamesRoot, 'catch-the-moon', 'game.mjs');
  const game = fs.readFileSync(entry, 'utf8');
  const seeded = game.replace('await wingPlay({', 'await wingPlay({\n  seed: 7953,');
  assert.ok(seeded !== game, 'the timing game accepts the playtest seed');
  fs.writeFileSync(entry, seeded);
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
  t.diagnostic(
    `Catch the Moon: ${seen.changed * 100}% changed, ${seen.fps} fps, ${seen.state.phase} on ${seen.state.chosenSide}, ${seen.state.whiffs} misses`
  );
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

// A game of 251 slots, 92 of them drawn, passed every check: the others showed plain boxes, and nothing said so.
test('a composition never credits a model which left, changed quality or failed during capture', async t => {
  const outDir = tempDir(t, 'composition');
  const url = 'http://localhost/stage.html?project=test&quality=low';
  const frame = { mode: '3d', quality: 'high', drawn: true, ready: ['one'], pending: [], state: {} };
  for (const changed of [
    { ready: ['two'] },
    { quality: 'low' },
    { pending: ['one'] },
    { state: { phase: 'results' } },
    { error: 'failed' }
  ]) {
    let closed = false;
    let target;
    const frames = ['', frame, { ...frame, ...changed }];
    const page = {
      setDefaultTimeout() {},
      on() {},
      async goto(value) {
        target = new URL(value);
      },
      async waitForFunction() {},
      async waitForTimeout() {},
      async evaluate() {
        return frames.shift();
      },
      async screenshot() {
        return magentaPicture(16);
      },
      async close() {
        closed = true;
      }
    };
    const result = await captureComposition(
      { newPage: async () => page },
      { url, outDir, expectedSlots: ['one', 'two'] }
    );
    assert.ok(result.skipped);
    assert.equal(result.shot, undefined);
    assert.equal(closed, true);
    assert.deepEqual(target.searchParams.getAll('quality'), ['high']);
    assert.equal(target.searchParams.get('project'), 'test');
    assert.equal(target.searchParams.get('autoplay'), '1');
    assert.equal(fs.existsSync(path.join(outDir, '10-composition.png')), false);
  }
});

test('a playtest tells which slots the game showed only as stand-ins', { skip }, async t => {
  const wing = await startWing(t);
  const id = 'stand-ins';
  const dir = path.join(wing.gamesRoot, id);
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'assets', 'hero.png'), magentaPicture(16));
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id, title: id, mode: '2d', width: 960, height: 540, revision: 1 })
  );
  fs.writeFileSync(
    path.join(dir, 'slots.json'),
    JSON.stringify({
      slots: [
        { id: 'hero', kind: 'sprite2d', url: `/games-live/${id}/assets/hero.png` },
        { id: 'rock', kind: 'sprite2d' },
        { id: 'cloud', kind: 'sprite2d' }
      ]
    })
  );
  fs.writeFileSync(
    path.join(dir, 'game.mjs'),
    [
      "import { wingPlay } from '/runtime/wing-sdk.mjs';",
      'await wingPlay({',
      '  width: 960,',
      '  height: 540,',
      '  setup(game, wing) {',
      "    wing.slot2d('hero', { x: 200, y: 200, width: 64, height: 64 });",
      "    wing.slot2d('rock', { x: 400, y: 200, width: 64, height: 64 });",
      "    wing.slot2d('cloud', { x: 600, y: 200, width: 64, height: 64 }).visible = false;",
      '    wing.state({ ready: true });',
      '  }',
      '});',
      ''
    ].join('\n')
  );
  const { previewOrigin } = await wing.call('/api/bootstrap');
  const seen = await playtestGame({
    url: `${previewOrigin}/stage.html?project=${id}`,
    outDir: tempDir(t, 'stand-ins')
  });
  assert.equal(seen.bootError, '');
  assert.equal(seen.composition, undefined);
  assert.doesNotMatch(describePlaytest(seen), /3D composition/);
  // The hidden one is not shown; the picture of the hero is.
  assert.deepEqual(seen.art, { shown: 2, standIns: ['rock'] });
  assert.match(
    describePlaytest(seen),
    /Things the game showed only as plain stand-ins, with no picture of their own or of their kind: `rock` \(1 of the 2 slots it showed\)\./
  );
  assert.equal(artLine(seen), '- **美术**：试玩中出现的 2 个美术槽位里，1 个还是占位方块（rock）');
  assert.equal(artLine({ art: { shown: 3, standIns: [] } }), '- **美术**：试玩中出现的 3 个美术槽位都显示了图片或模型');

  // In 3D, a model the game builds itself is its art; only Wing's plain box of a slot's size stands in. A tower
  // defence, told its built models were stand-ins, had exported each into a .glb for its slot.
  const solid = 'stand-ins-3d';
  const dir3d = path.join(wing.gamesRoot, solid);
  fs.mkdirSync(dir3d, { recursive: true });
  fs.writeFileSync(
    path.join(dir3d, 'wing.project.json'),
    JSON.stringify({ id: solid, title: solid, mode: '3d', width: 960, height: 540, revision: 1 })
  );
  fs.writeFileSync(
    path.join(dir3d, 'slots.json'),
    JSON.stringify({
      slots: [
        { id: 'tower', kind: 'model3d' },
        { id: 'crate', kind: 'model3d' }
      ]
    })
  );
  fs.writeFileSync(
    path.join(dir3d, 'game.mjs'),
    [
      "import { wingPlay3d } from '/runtime/wing-sdk.mjs';",
      'await wingPlay3d({',
      '  width: 960,',
      '  height: 540,',
      '  setup(game, wing) {',
      "    wing.slot3d('tower', { width: 1, height: 2, depth: 1, fallback: () => game.cylinder(0.5, 2, 0x8d9099) });",
      "    wing.slot3d('crate', { width: 1, height: 1, depth: 1, x: 3 });",
      '    wing.state({ quality: game.app.quality, autoplay: wing.autoplay });',
      '  }',
      '});',
      ''
    ].join('\n')
  );
  const seen3d = await playtestGame({
    url: `${previewOrigin}/stage.html?project=${solid}&quality=low`,
    outDir: tempDir(t, 'stand-ins-3d')
  });
  assert.equal(seen3d.bootError, '');
  assert.deepEqual(seen3d.art, { shown: 2, standIns: ['crate'] });
  assert.deepEqual(seen3d.state, { quality: 'low', autoplay: false });
  const composition = seen3d.composition;
  assert.ok(composition.shot, composition.skipped);
  assert.ok(seen3d.shots.includes(composition.shot));
  assert.ok(thumbnailOf(composition.shot.file));
  assert.match(describePlaytest(seen3d), /10-composition\.png: .*high quality/);
  const missing = await reviewComposition({
    url: `${previewOrigin}/stage.html?project=${solid}`,
    outDir: tempDir(t, 'missing-model'),
    expectedSlots: ['absent'],
    timeoutMs: 3500
  });
  assert.ok(missing.skipped);
  assert.equal(missing.shot, undefined);
  assert.match(describePlaytest({ composition: missing }), /3D composition unavailable/);
});

test('a whole game is asked for the pictures its design lists and declares no slot for', t => {
  const dir = tempDir(t, 'undrawn');
  writeDesign(dir, { systems: ['外交'] });
  // Its design lists map-china, portrait-hero, portrait-rival, icon-gold and bg-title.
  fs.writeFileSync(
    path.join(dir, 'wing.game.json'),
    JSON.stringify({ slots: [{ id: 'map-china' }, { id: 'portrait' }, { id: 'icon-gold-big' }] })
  );
  // A kind's slot draws its things, and a slot of a thing of the listed kind draws the kind.
  assert.deepEqual(undrawnArt(dir), ['bg-title']);
  assert.match(
    undrawnArtPrompt(undrawnArt(dir)),
    /^design\.md's `## 美术` lists pictures the game declares no slot for: `bg-title`\.\nDraw each in the game's style/
  );
  fs.rmSync(path.join(dir, 'wing.game.json'));
  assert.equal(undrawnArt(dir).length, 5);
});

test('Wing plays the game an agent wrote, sends it the pictures, and the agent fixes what it saw', {
  skip
}, async t => {
  const agent = studioAgent(t, 'codex', { FAKE_AGENT_STUDIO_FIX: '1' });
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: agent.bin },
    studioReviewRounds: 2,
    // A short self-play: what is tested is what Wing sends of each playtest, not how far the game gets.
    studioAutoplaySeconds: 6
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
  // Three pictures of it played as a new player would, one of it playing itself, and from the walk after the
  // self-play one of it in English and one on a phone. A large one is shown as a small JPEG of it.
  assert.deepEqual(
    second.pictures.map(picture => shownName(picture.file)),
    ['1-opening', '2-playing', '3-later', '4-autoplay', '8-motion', '7-language', '9-phone']
  );
  for (const picture of second.pictures) assert.ok(picture.bytes > 5000, picture.file);
  const reviews = agent.calls().filter(call => call.specification.includes('PLAYTEST'));
  // The first review brings a change, so the game is played again; the second is answered DONE.
  assert.equal(reviews.length, 2);
  reviews.forEach((review, index) => {
    assert.match(review.specification, new RegExp(`PLAYTEST, round ${index + 1}`));
    assert.match(review.specification, /Frames per second/);
    assert.ok(review.args.includes('resume') && review.args.includes('thread-studio-1'));
    assert.equal(review.pictures.length, 7);
    assert.equal(shownName(review.pictures.at(-1).file), '9-phone');
  });
  // Then a session that did not build the game reviews it: it only reads, keeps no session, and gets its pictures
  // before the `-` that gives it the prompt. Its one minor issue asks for no polish.
  const reviewer = agent.calls().find(call => call.specification.startsWith('You are the lead designer'));
  assert.ok(reviewer.args.includes('read-only') && reviewer.args.includes('--ephemeral'));
  assert.ok(!reviewer.args.includes('resume'));
  assert.ok(reviewer.args.includes('--image') && reviewer.args.lastIndexOf('--image') < reviewer.args.indexOf('-'));
  assert.ok(reviewer.pictures.some(picture => shownName(picture.file) === '4-autoplay'));
  assert.ok(!agent.calls().some(call => call.specification.startsWith('An independent reviewer')));
  reviews.forEach(review => {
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
    studioReviewRounds: 1,
    studioAutoplaySeconds: 6
  });
  const created = await wing.call('/api/projects/spark-create', { brief: BRIEF });
  assert.equal(created.status, 200, created.error);
  const edited = await wing.call(`/api/projects/${created.project.id}/iterate`, { prompt: '在岸边挂一盏灯笼' });
  assert.equal(edited.status, 200, edited.error);
  // The copy was played on the stage: the agent saw four pictures of it, the last of it playing itself, and was asked
  // about its change.
  const review = agent.calls().at(-1);
  assert.match(review.specification, /PLAYTEST, round 1/);
  assert.match(review.specification, /compare it with what the creator asked in AGENTS\.md/);
  assert.deepEqual(
    review.pictures.map(picture => shownName(picture.file)),
    ['1-opening', '2-playing', '3-later', '4-autoplay', '8-motion', '7-language', '9-phone']
  );
  for (const picture of review.pictures) assert.ok(picture.bytes > 5000, picture.file);
  assert.match(edited.assistantMessage.text, /- \*\*试玩\*\*：Wing 在浏览器里试玩并截图 1 轮，最后一轮/);
  assert.ok(!fs.readdirSync(wing.gamesRoot).some(name => name.startsWith('studio-')));
});

test('every official template brief selects its own rules with the same tests and data, without assets', t => {
  const root = path.resolve(import.meta.dirname, '../games');
  const dir = tempDir(t, 'template-rules');
  const templates = fs.readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory());
  assert.ok(templates.length >= 12);
  for (const { name } of templates) {
    const source = path.join(root, name);
    const { exampleOf, brief } = JSON.parse(fs.readFileSync(path.join(source, 'wing.project.json'), 'utf8'));
    const selected = copyTemplateExample(dir, exampleOf, root, classifyGenres(brief));
    assert.equal(selected?.id, name);
    assert.ok(FIRST_PLAY_CHECKS[name]);
    assert.deepEqual(creationGenres(name), creationGenres(brief));
    if (name === 'inkfeather-seven') assert.equal(creationGenres(brief)[0], 'survivors');
    if (name === 'tidelight') assert.equal(creationGenres(brief)[0], 'physics-puzzle');
    const task = studioTask({ brief, example: selected });
    assert.ok(task.includes(FIRST_PLAY_CHECKS[name]));
    assert.ok(!studioTask({ brief: '...', example: selected }).includes(FIRST_PLAY_CHECKS[name]));
    // Nor is it told of one that only shares a trait with the example.
    const other = '我想做一个开放世界的武侠游戏，有门派、有轻功，能拜师学艺，还能和其他玩家一起闯荡江湖';
    assert.ok(!studioTask({ brief: other, example: selected }).includes(FIRST_PLAY_CHECKS[name]), name);
    const copy = path.join(dir, name);
    assert.deepEqual(gameTestFiles(copy), gameTestFiles(source));
    for (const file of ['tables.json', 'tuning.json', 'wing.game.json', 'slots.json']) {
      assert.deepEqual(fs.readFileSync(path.join(copy, file)), fs.readFileSync(path.join(source, file)));
    }
    assert.ok(!fs.existsSync(path.join(copy, 'assets')));
    assert.ok(!fs.existsSync(path.join(copy, 'wing.project.json')));
  }
});

test('a new game reads the official template grown from its skeleton, without its art', t => {
  const templates = tempDir(t, 'templates');
  const template = path.join(templates, 'ember-horde');
  fs.mkdirSync(path.join(template, 'src'), { recursive: true });
  fs.mkdirSync(path.join(template, 'assets'), { recursive: true });
  fs.writeFileSync(
    path.join(template, 'wing.project.json'),
    JSON.stringify({ id: 'ember-horde', title: '余烬潮', exampleOf: 'survivors' })
  );
  fs.writeFileSync(path.join(template, 'src', 'main.ts'), '// the template\n');
  fs.writeFileSync(path.join(template, 'GUIDE.md'), '# Guide\n');
  fs.writeFileSync(path.join(template, 'assets', 'hero.png'), 'png');
  const dir = tempDir(t, 'reads-template');
  prepareStudioWorkspace({ dir, mode: '2d', brief: '割草', skeleton: 'survivors', templates });
  const copy = path.join(dir, '.wing', 'studio', 'engine', 'template', 'ember-horde');
  assert.ok(fs.existsSync(path.join(copy, 'src', 'main.ts')));
  assert.ok(fs.existsSync(path.join(copy, 'GUIDE.md')));
  assert.ok(!fs.existsSync(path.join(copy, 'assets')));
  assert.match(
    fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8'),
    /A whole game grown from this skeleton is in `\.wing\/studio\/engine\/template\/ember-horde\/`: Wing's official template\n余烬潮/
  );
  // A skeleton no template grew from adds nothing.
  const other = tempDir(t, 'no-template');
  prepareStudioWorkspace({ dir: other, mode: '2d', brief: '桌游', skeleton: 'tabletop', templates });
  assert.ok(!fs.existsSync(path.join(other, '.wing', 'studio', 'engine', 'template')));
  assert.doesNotMatch(fs.readFileSync(path.join(other, 'AGENTS.md'), 'utf8'), /A whole game grown from this skeleton/);
});

test('of several templates grown from one skeleton, a new game reads the one of its own kind', t => {
  const templates = tempDir(t, 'templates-of-levels');
  const make = (id, meta) => {
    fs.mkdirSync(path.join(templates, id, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(templates, id, 'wing.project.json'),
      JSON.stringify({ id, exampleOf: 'levels', ...meta })
    );
  };
  make('a-glass-puzzle', { title: '光路', gameGenre: 'puzzle', brief: '一款解谜游戏：转动镜子让光照亮每块水晶' });
  make('b-paper-hero', { title: '纸侠', gameGenre: 'platformer', brief: '一款横版闯关平台跳跃游戏：跑、跳、二段跳' });
  const read = brief => {
    const dir = tempDir(t, 'reads-of-levels');
    prepareStudioWorkspace({ dir, mode: '2d', brief, skeleton: 'levels', templates });
    return fs.readdirSync(path.join(dir, '.wing', 'studio', 'engine', 'template'));
  };
  assert.deepEqual(read('做一款横版平台跳跃闯关游戏，主角会二段跳'), ['b-paper-hero']);
  assert.deepEqual(read('做一款解谜游戏，推箱子过关'), ['a-glass-puzzle']);
  // An exact id or title also identifies a template even without a genre word.
  assert.deepEqual(read('b-paper-hero'), ['b-paper-hero']);
  assert.deepEqual(read('纸侠'), ['b-paper-hero']);
  // A game of neither kind reads the first by id.
  assert.deepEqual(read('做一款关卡游戏'), ['a-glass-puzzle']);
});
