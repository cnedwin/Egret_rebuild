// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing Invisible Agent Orchestrator & Anti-Toy High-Playability Synthesis Engine (v2)
 *
 * Seamlessly routes creative sparks & iterative edits across:
 *  1) Installed local Agent CLIs (`claude`, `codex`, `workbuddy`) with live MCP context
 *  2) Single-Primary / BYOK Cloud Multimodal APIs (`Gemini`, `Claude`, `OpenAI`, `DeepSeek`, `Qwen`, `Doubao`)
 *  3) Built-in 6-Genre Deep Gameplay DNA Engine (`server/gameplay-dna-library.mjs`: Counter-Parry / Ricochet / Rhythm Feint / Survivor / Stealth / 3D Boss!)
 */
import crypto from 'node:crypto';
import { parse } from 'acorn';
import os from 'node:os';
import { isDeepStrictEqual } from 'node:util';
import { candidateCode } from './retro-sources.mjs';
import { snapshotDependency } from './project/source-files.mjs';
import { bibleNow, bibleWith, collectModularSrcFiles } from './memory-engine.mjs';
import { projectKey, writeJsonAtomic } from './workspace-manager.mjs';
import { readJsonOr, writeFileDurable } from './durable-file.mjs';
import { agentChange, commitAgentEdit } from './project/agent-undo.mjs';
import { beginRegeneration } from './project/regeneration.mjs';
import { projectBytes, projectJson, readProject } from './project/commit.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { inferRichGameBlueprint, synthesizeDeepPlayableFromSpark } from './gameplay-dna-library.mjs';
import {
  upgradeProjectToModularTs,
  retrieveRelevantModules,
  applySurgicalPatches,
  applyBuiltinModularSurgicalEdit,
  bundleModularTsProject
} from './ts-modular.mjs';
import {
  checkGameEngineUse,
  checkProjectEngineUse,
  describeEngineProblems,
  engineProblemKey
} from './engine-check.mjs';
import { projectSlots, reconcileSlots, slotCalls, slotReached, slotServes, validTables } from './play-preview.mjs';
import { generateSound } from './workbench/sound-operation.mjs';
import { createModelBatch } from './model-delivery.mjs';
import { generateAgentBonesCharacter } from './bones-character.mjs';
import { generateAgentSpineCharacter } from './asset-pipeline.mjs';
import { markNotes, markedPrompt, pinnedEntity, prepareEditPictures } from './canvas-marks.mjs';
import { requestedMotion, isGame3d } from './creation-format.mjs';
import { motionDirection, motionLead, characterActions, autoBones, bindPortrait } from './character-motion.mjs';
import { studioGuidance } from './engine-knowledge.mjs';
import { projectEngineDir, projectEngineVersion } from './engine-versions.mjs';
import { lessonBrief } from './gene-lab.mjs';
import { GENES, genreId, readGeneChoice } from './gameplay-genes.mjs';
import {
  JOURNAL_FILE,
  UNREAD_DIR,
  putByUnreadable,
  creationGenres,
  STUDIO_AGENTS,
  DIRECT_LIGHT_GUIDE,
  STUDIO_DIR,
  STUDIO_EDIT_REVIEW_ROUNDS,
  STUDIO_REVIEW_ROUNDS,
  applyStudioEdit,
  finishStudioWorkspace,
  milestoneEditRequest,
  prepareStudioEdit,
  prepareStudioWorkspace,
  readStudioPlan,
  readStudioResult,
  skeletonFor,
  stylePicture,
  runStudio
} from './game-studio.mjs';
import {
  attachedPicturesText,
  designPictures,
  picturesInArt,
  picturesShown,
  referenceFiles,
  settledDesign,
  withoutPictures,
  writeDesignFiles
} from './design-folder.mjs';
import {
  contentChanges,
  contentSnapshot,
  holdPlan,
  lazyLine,
  lengthLine,
  openProblems,
  SETTLED_PICTURES,
  STEPS_DIR,
  stepTopic,
  titledPlan,
  writeStepRecord
} from './step-cards.mjs';
import { balanceLine, runGameTests, testsLine } from './game-tests.mjs';
import { readinessLine } from './commercial-readiness.mjs';
import { mergeAgentRelease, RELEASE_FILE, releaseLine } from './release-kit.mjs';
import { insightPrompt, liveInsights } from './live-insights.mjs';
import { reviewLine } from './game-review.mjs';
import { consistencyLine } from './game-quality.mjs';
import { heroesLine, heroRounds, putBackOpenRound } from './model-heroes.mjs';
import { applyBuiltinSurgicalEdit } from './builtin-edit.mjs';
import { PICTURE_TYPES, SignedOutAgents, tryRunLocalAgentCli } from './local-agents.mjs';
import { agentChoice, choiceLabel, turnTimeoutMs } from './agent-models.mjs';
import { slotBudgets } from './model-check.mjs';
import { createModelAgent, WORDS_ONLY } from './model-studio.mjs';
import { cliModelsNote } from './model-cli.mjs';
import { findBrowser, playtestGame } from './playtest.mjs';
import {
  BuildStopped,
  buildKeepsWork,
  currentBuild,
  noteCheckpoint,
  setBuildProject,
  throwIfStopped,
  watchBuildFolder
} from './build-jobs.mjs';
import { codexSandboxMode, preflightCodexSandbox, withoutResume } from './agent-environment.mjs';
import { lendAgentBrowser } from './agent-browser.mjs';
import { lendModelLook } from './model-look.mjs';
import { namingJpegs, slimPicturesInBrowser } from './art-weight.mjs';
import { mergeTuning } from './edit-merge.mjs';
import { regenerateRequest, regenerationOf, stepAsked, stepRequest } from './creator-requests.mjs';
import { forgetHealth, readHealthRecord, recordBuild } from './game-health.mjs';
import {
  artLines,
  blindLine,
  decidedLines,
  fallbackNotice,
  keptLines,
  MODELS_MADE_AT_ONCE,
  cloudModelsNote,
  modelMadeLine,
  modelSlotsLine,
  nextMilestone,
  planFacts,
  planLines,
  planRecord,
  playtestLine,
  refreshedPlan,
  selfPlayLine,
  stepChecks,
  studioEditReply,
  studioProjectLine,
  trialLine,
  uncheckedLine,
  workedLine,
  yoursLine,
  designLine,
  VOICE_LINES_AT_ONCE,
  voiceLinesLine,
  waitsForModel,
  waitsForVoice,
  wantsRig,
  writerName
} from './studio-replies.mjs';

/** Egret Engine 7's own guide to writing games with it, read once from each engine a game runs on. */
const engineGuides = new Map();

/**
 * The engine's guide as a part of a prompt, from the engine the game in `projectDir` runs on (new games' default
 * engine when there is no game yet). Models know three.js and other engines far better than Egret 7, and fill what
 * they do not know with those habits; the guide is the authority for every engine call.
 */
export function engineGuideSection(projectDir = null) {
  const engineDir = projectEngineDir(projectDir || '');
  if (!engineGuides.has(engineDir)) {
    const file = ['egret3d', 'egret2d']
      .map(bundle => path.join(engineDir, bundle, 'llms.txt'))
      .find(candidate => fs.existsSync(candidate));
    engineGuides.set(engineDir, file ? fs.readFileSync(file, 'utf8').trim() : '');
  }
  const engineGuide = engineGuides.get(engineDir);
  return engineGuide
    ? `\n\nEGRET ENGINE 7'S OWN GUIDE: its llms.txt, shipped with the engine this game runs on. It is the authority for every engine call; where Wing's notes above differ from it, follow the guide. Its links point to documents you cannot open: what you need is here.\n<egret_engine_guide>\n${engineGuide}\n</egret_engine_guide>`
    : '';
}

function editGuide(dir, project, request) {
  return studioGuidance({
    mode: project.mode,
    brief: project.brief || project.title,
    genre: project.gameGenre,
    request,
    engineDir: projectEngineDir(dir)
  }).content.text;
}

/** What an agent writing a game in its own folder is asked while it works, as `AGENT_NARRATION_RULE` asks the others. */
const STUDIO_NARRATION_RULE = `WHILE YOU WORK, the creator watches your progress. They read Chinese, not code. First lay out your work as 4 to 8 short steps in Chinese with your plan tool (update_plan in Codex, TodoWrite in Claude Code), in the creator's words, such as「阅读引擎的钓鱼玩法案例」「画出渔船、鱼群和海湾背景」「搭建海湾场景」「编写下网与捕获判定」, and mark each step done as you finish it. Before each step, write one short line in Chinese saying what you are doing for the game. Never describe commands, files or tools to the creator. When you finish, reply in one line.`;

/** How many times Wing sends a writer what the engine check found before it shows the game as it is. */
const ENGINE_REPAIR_ROUNDS = 2;

/** How long a studio playtest lets the game play itself (`wing.autoplay`) after the pictures, in seconds. */
const STUDIO_AUTOPLAY_SECONDS = 20;

/**
 * What an agent whose events Wing streams is asked while it works: the creator watches its plan and its steps, in
 * Chinese and in their words, rather than its commands.
 */
const AGENT_NARRATION_RULE = `WHILE YOU WORK, the creator watches your progress. They read Chinese, not code. First lay out your work as 4 to 8 short steps in Chinese with your plan tool (update_plan in Codex, TodoWrite in Claude Code), in the creator's words, such as「搭建海湾与沙滩场景」「设计八种鱼和它们的稀有度」「编写下网与捕获判定」「加入图鉴与成就」, and mark each step done as you finish it. Before each step, write one short line in Chinese saying what you are doing for the game. Never describe commands, files or tools to the creator. Only your final message holds the JSON block.`;

const ENGINE_REPAIR_CONTRACT = `You are fixing a game written with Egret Engine 7 for Egret Wing. Wing checked it against the engine's own type declarations, and some of its calls do not match the engine. Fix each problem listed below the way the engine's guide says, and change nothing else.`;

/** Applies search-and-replace patches to a text: the text with those that matched, or null when none did. */
function patchText(text, patches) {
  let next = text;
  let applied = 0;
  for (const patch of Array.isArray(patches) ? patches : []) {
    if (typeof patch?.search !== 'string' || !patch.search || typeof patch.replace !== 'string') continue;
    const at = next.indexOf(patch.search);
    if (at < 0) continue;
    next = next.slice(0, at) + patch.replace + next.slice(at + patch.search.length);
    applied++;
  }
  return applied ? next : null;
}

/**
 * The engine check and repair of a game written as one `game.mjs`: the problems go back to the writer with the code,
 * which answers with patches to it. Problems in `known`, which the code had before an edit, are not the edit's.
 */
function gameMjsEngineReview(mode, knowledge, known = []) {
  const before = new Set(known.map(engineProblemKey));
  return {
    review: async parsed => {
      const checked = await checkGameEngineUse(parsed.gameMjs, {
        title: parsed.title,
        mode: mode || parsed.mode || (String(parsed.gameMjs).includes('wingPlay3d') ? '3d' : '2d')
      });
      return { ...checked, problems: checked.problems.filter(found => !before.has(engineProblemKey(found))) };
    },
    prompt: (problems, parsed) =>
      [
        ENGINE_REPAIR_CONTRACT +
          ' Answer with ONLY one ```json block: { "patches": [ { "search": "exact text of game.mjs, enough to be found once", "replace": "the corrected text" } ] }.' +
          knowledge,
        `PROBLEMS (each names the line in Wing's modular copy of the game; the source line shows where it is in game.mjs):\n${describeEngineProblems(problems)}`,
        `GAME.MJS:\n\`\`\`js\n${parsed.gameMjs}\n\`\`\``
      ].join('\n\n'),
    apply: (fix, parsed) => {
      const gameMjs = patchText(parsed.gameMjs, fix?.patches);
      return gameMjs && !validateGeneratedMjs(gameMjs) ? { ...parsed, gameMjs } : null;
    }
  };
}

/** What the creator is told when the engine check still finds problems after the writer's repairs; empty otherwise. */
function engineNotice(written) {
  const problems = written.engineProblems || [];
  if (!problems.length) return '';
  const shown = problems.slice(0, 5).map(problem => `· ${problem.source.slice(0, 120)} —— ${problem.message}`);
  return [
    `⚠️ 按白鹭引擎 7 的类型声明检查，代码里还有 ${problems.length} 处调用与引擎接口不符（已请 AI 修正 ${ENGINE_REPAIR_ROUNDS} 轮）。游戏可以运行，但这些地方可能不会按预期工作：`,
    ...shown,
    problems.length > shown.length ? `· 还有 ${problems.length - shown.length} 处` : ''
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * How a 3D game sets its light and air. Models write fog the way three.js does, as a colour with near and far, and a
 * colour read as the thickness of the air hides the whole world.
 */
const LOOK_3D_RULE =
  "`game.look('day'|'dusk'|'night'|'fog'|'snow')` or `game.look({ background, sky, ground, light, sun, sunIntensity, sunFrom: [x, y, z], fog })`, and nothing else: colours as 0xRRGGBB, `light` (0.9 by day) and `sunIntensity` (2.4 by day) from 0 to 16, and `fog` the thickness of the air, 0 clear, 0.02 a haze, 0.06 a fog, never a colour, near or far: the fog takes the `background` colour. `game.ground(size, color, y)` is a floor whose top is at `y` (0 unless given); what lies below it is hidden.";

/** Where a contract names the engine: `forEngine` puts the version the game runs on there. */
const ENGINE_VERSION_MARK = '{egret-engine-version}';

/** A contract naming the engine as the version the game in `projectDir` runs on, or new games' default engine. */
function forEngine(contract, projectDir = null) {
  return contract.replaceAll(ENGINE_VERSION_MARK, projectEngineVersion(projectDir));
}

const MODULAR_PATCH_CONTRACT = `You are the Lead TypeScript Gameplay Architect inside Egret Wing (Egret Engine ${ENGINE_VERSION_MARK}).
Instead of rewriting the entire codebase, output ONLY minimal surgical search-replace patches targeting the provided TypeScript modules!
The modules import Wing's runtime from '@egret/wing/runtime' and the engine from '@egret/2d' or '@egret/3d' (\`PlayGame\`, \`DisplayObject\`, \`Graphics\`) or from any entry the engine's documents name ('@egret/engine/ui', '@egret/engine/input', …): Wing serves them all from one engine. A colour is a number, 0xRRGGBB; a duration is in seconds.
In 3D: ${LOOK_3D_RULE}
Return ONLY a single \`\`\`json ... \`\`\` block with:
{
  "summary": "One Chinese sentence on what the patches change for the player. Wing applies and checks them itself: do not say whether they are applied or tested",
  "patches": [
    {
      "file": "src/systems/gameplay.ts",
      "search": "exact existing lines to match",
      "replace": "new TypeScript lines"
    }
  ],
  "tuning": { "parameters": [...] } // optional if tuning changed
}`;

const TABLES_RULE = `
   - Place editable content such as levels, item prices and character stats in \`tables\`. Use stable row ids, numeric values and Chinese labels. Example: \`{"levels":{"label":"关卡","rows":[{"id":"first","duration":30}],"columns":{"duration":{"label":"时长","unit":"秒","description":"本关倒计时"}}}}\`. Column metadata is optional. Include min, max or step only when the game defines those limits.
   - For key numbers add columns beside rows, with Chinese label, unit and a short description of what changes in play. Include min, max or step only where the rules require them. Mark informational fields readOnly.
   - In gameMjs read those actual values with \`wing.table('levels', [])\` using each table's own name. Read the rows again when needed or refresh cached data with \`wing.onTable\`. Keep runtime state separate. Include only data the game uses. Return {} for tables when no content belongs in rows.`;

// Existing single-file edits and repairs have no table writer. Only creation asks for a table document.
function gameContract(creating = false) {
  return `You are the game's developer inside **Egret Wing**, the official workbench of **Egret Engine ${ENGINE_VERSION_MARK}**. A creator described a game: build it as a complete small game, one that a player can start, play through and finish.

THE CREATOR'S DESCRIPTION DEFINES THE GAME: build its setting, its core loop, its controls and every system it names (for example sailing and netting fish, catch rarity tiers, a collection book, achievements). Never replace it with another genre. When it names a kind of game or an existing game (仿…, 像…, like …), build an original game of that kind with the systems such games are made of, at a small scale: a strategy game has its map, turns, economy, people and battles, not a battle alone. Take no names, words, characters, pictures or data from a named game; history and legend are free to use.

WHAT DONE MEANS:
1. A whole game, small: from the first screen to an end (a win and a loss, or in a calm game a clear long goal), with the core loop starting within a few seconds and a clear goal.
2. A crafted core scene: a designed space whose layout, terrain and places of interest are data, framed by the camera; not shapes scattered at random.
3. Feel: the main character speeds up and stops with weight, faces where it goes, shows its state and answers the keyboard and the mouse or a finger (\`game.keys.axis()\`, \`pressed('space')\`, \`game.pointer.down/x/y\`).
4. Life: two or three kinds of other characters or objects with behaviours of their own that make the loop interesting.
5. Art: In 3D, build world objects as playable models in \`model3d\` slots. Reserve pictures for the interface, such as portraits, icons and maps. In 2D, draw each character, creature, item and the backdrop as a picture in one style. Write each picture as an SVG document in its slot's \`svg\` field (shapes only, no script, no outside link); Wing saves it, and the code shows it with \`await game.image(wing.asset('<slot id>'), { x, y, width })\` as often as needed. Use plain 2D shapes for effects and the interface only.
6. Sound effects for the main actions and fitting music. Words the player reads are in Chinese unless the description says otherwise.
7. NOTHING LAID ON TOP: beyond the description and what its kind of game is made of, no boss, wave counter, pick-of-three cards, score rank or combo pop-ups unless the description names them. Instead list in \`genes\` up to 4 applicable mechanisms missing from the game, each with its existing interaction as evidence in \`{ "id", "why": "一句中文" }\`. Return an empty list when no mechanic fits. Available IDs are ${GENES.map(gene => gene.id).join(', ')}. The creator decides which to add. \`wing.juice\` (popup, squash, trail, telegraphRing, telegraphBeam, banner, draftCards, rankFromScore) is there for the moments that need it.

CRITICAL EGRET ${ENGINE_VERSION_MARK} & WING SDK RULES:
1. Every game MUST be a complete ES module (\`game.mjs\`) importing ONLY \`{ wingPlay }\` or \`{ wingPlay3d }\` from \`'/runtime/wing-sdk.mjs'\`.
2. Colours MUST be hex numbers (\`0xffd54f\`), NEVER CSS strings (\`'#ffd54f'\`) in Egret draw/shape calls.
3. Declare all game state variables ABOVE \`await wingPlay({ ... })\` and initialize ALL of them inside \`setup(game, wing)\` so \`game.restart()\` resets cleanly.
4. 2D \`wingPlay({ width, height, background, setup(game, wing), update(dt, game, wing) })\`:
   - \`game.rect(x,y,w,h,color)\`, \`game.circle(x,y,r,color)\`, \`game.sprite(g => ...)\`, \`game.text(str, { x, y, size, color, align, bold })\` (with \`retainLastText: true\` for a score, a clock or another readout that changes during play, or its words flicker), \`game.button(label, { x, y, width, height, color }, onTap)\`, \`game.bar({ x, y, width, height, value, max, color, back })\`.
   - Feel & audio: \`game.hitStop(sec)\`, \`game.shake(amp, sec)\`, \`game.flash(color, sec)\`, \`game.burst(x, y, { color, count, speed, life, size })\`, \`game.tween(node).to({ ... }, sec, 'quadOut'|'backOut')\`, \`game.sfx.play('coin'|'hit'|'hurt'|'jump'|'powerup'|'pop'|'explosion'|'win'|'lose', { pitch })\`, \`game.music.play({ mood: 'calm'|'mystery'|'tense'|'battle'|'triumph', tempo, seed })\`.
5. 3D \`wingPlay3d({ width: 960, height: 540, setup(game, wing), update(dt, game, wing) })\`:
   - \`game.look({...})\`, \`game.weather('snow'|'rain')\`, \`game.ground(size, color)\`, \`game.box(w,h,d,color,{x,y,z})\`, \`game.sphere(r,color,{x,y,z})\`, \`game.cylinder(r,h,color,{x,y,z})\`, \`game.cone(r,h,color,{x,y,z})\`, \`game.group([...], {x,y,z})\`, \`game.lamp(color, {x,y,z}, {intensity, range})\`, \`game.follow(target, {x,y,z,smooth})\`.
   - ${LOOK_3D_RULE}
   - ${DIRECT_LIGHT_GUIDE}
6. Wing Causal Hooks:
   - Live sliders: \`wing.tune('paramKey', defaultVal)\`. RESPECT ALL \`@pinned\` values in <wing_living_memory>!
   - Entity tags & replaceable art slots: \`wing.tag(node, { id, label, role, tunableKeys })\`, \`wing.slot2d('<slot id>', { id, label, role, x, y, width, height, fallbackDraw })\`; in 3D, \`wing.slot3d('<slot id>', { id, label, role, x, y, z, width, height, depth, color, fallback: () => game.group([...]) })\` returns the playable code model. Shape its silhouette, joints and material contrast for the gameplay camera. It must look finished on its own. An optional replacement follows it. Write the slot's id in the call, as a string, or a string ending in \`-\` with a thing's own name joined to it (\`'city-' + city.id\` shows the slot \`city\` for every city); Wing reads it there, never from a variable, and a name joined with nothing between (\`'tree' + i\`) shows no slot.
   - Each entry of \`slots\` is exactly \`{ "id", "label", "kind", "prompt", "sounds"?, "svg"?, "motion"?, "actions"? }\`, \`svg\` the picture you drew for it: \`label\` and \`prompt\` in Chinese and English as suits the art, and \`kind\` (never \`type\`) one of \`sprite2d\` (a picture; in a 3D game, one on the interface, such as a portrait, an icon or a map), \`spine2d\` (2D games only), \`model3d\` (3D games only), \`audio_sfx\` and \`audio_bgm\`. A 3D game has no \`spine2d\` slot, and a 2D game no \`model3d\` slot.
   - Every entry of \`slots\` is used by the code under the same id: a \`sprite2d\` or \`spine2d\` slot through \`wing.slot2d\` (one replaceable actor) or \`wing.asset\` (a picture drawn as often as needed), a \`model3d\` slot through \`wing.slot3d\`. An \`audio_sfx\` slot replaces the sounds listed in its \`sounds\` field, or \`<name>\` for a slot \`sfx-<name>\`; those names must be ones the code plays with \`game.sfx.play\` or loops with \`game.sfx.loop\`, written in quotes, held by a row of the tables, or built from a string ending in \`-\` and a name the code writes in quotes (\`'sfx-' + name\`). An \`audio_bgm\` slot plays in place of \`game.music\` where the game plays its music. Wing drops a slot the code does not use.
   - Telemetry: \`wing.state({ phase, score, ... })\` every frame, \`wing.emitEvent('hit'|'miss'|'win'|'fail'|'milestone', label)\` on key moments.${creating ? TABLES_RULE : ''}
7. Return strictly JSON inside \`\`\`json ... \`\`\`:
   \`{ "title": "...", "subtitle": "...", "controls": "...", "summary": "...", "gameMjs": "...", "tuning": { "schemaVersion": 1, "parameters": [...], "presets": [...] }, ${creating ? '"tables": {...}, ' : ''}"slots": [...], "genre": "...", "genes": [{ "id": "...", "why": "..." }] }\``;
}
const EGRET7_SYSTEM_CONTRACT = gameContract();

/**
 * Moves a folder to where it belongs. A folder a browser or an agent has just let go of may stay locked a moment on
 * Windows; failing that, it is copied and removed. A program the agent started and left running holds the folder for
 * as long as it runs: the copy is then the game, and the folder left behind is removed with the other folders agents
 * left (`clearLeftWorkspaces`) rather than failing a game already made. Returns whether the old folder is gone.
 */
export async function moveFolder(from, to, { tries = 5, pauseMs = 300 } = {}) {
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      fs.renameSync(from, to);
      return true;
    } catch {
      await new Promise(resolve => setTimeout(resolve, pauseMs));
    }
  }
  fs.cpSync(from, to, { recursive: true });
  try {
    fs.rmSync(from, { recursive: true, force: true, maxRetries: tries, retryDelay: pauseMs });
    return true;
  } catch {
    return false;
  }
}

/** The slots of a game an agent wrote in its folder, now served under the game's own id. */
function studioSlots(dir, studioId, projectId) {
  let slots = [];
  try {
    slots = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8')).slots || [];
  } catch {}
  const from = `/games-live/${studioId}/`;
  return slots.map(slot =>
    typeof slot.url === 'string' && slot.url.startsWith(from)
      ? { ...slot, url: `/games-live/${projectId}/` + slot.url.slice(from.length) }
      : slot
  );
}

/** The slots the file `name` of the game in `dir` holds; null when it holds none to read. */
function slotsIn(dir, name) {
  try {
    const { slots } = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    return Array.isArray(slots) ? slots : null;
  } catch {
    return null;
  }
}

/** The 3D slots of the game in `dir` that are figures (`wantsRig`): a playtest draws their poses for their sheets. */
function figureSlots(dir) {
  const slots = slotsIn(dir, 'slots.json') ?? slotsIn(dir, 'wing.game.json') ?? [];
  return slots.filter(wantsRig).map(slot => slot.id);
}

/** The triangles the 3D slots of the game in `dir` may have: as its agent wrote them, or as Wing kept them. */
export function modelBudgets(dir) {
  return { ...slotBudgets(slotsIn(dir, 'slots.json')), ...slotBudgets(slotsIn(dir, 'wing.game.json')) };
}

/**
 * The slots of a game written in one message, with each picture it drew as SVG saved in `assets/`: only its shapes
 * are kept.
 */
async function drawnSlots(slots, dir, projectId) {
  if (!Array.isArray(slots)) return slots;
  const { cleanSvg } = await import('./guided-creation.mjs');
  return slots.map(slot => {
    if (!slot || typeof slot.svg !== 'string') return slot;
    const { svg, ...rest } = slot;
    const clean = cleanSvg(svg);
    const name = String(slot.id || '').replace(/[^\w-]/g, '');
    if (!clean || !name) return rest;
    fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'assets', `${name}.svg`), clean);
    return { ...rest, url: `/games-live/${projectId}/assets/${name}.svg` };
  });
}

/** The TypeScript modules of a game, as paths from its folder. */
function listSourceModules(dir) {
  const src = path.join(dir, 'src');
  if (!fs.existsSync(src)) return [];
  return fs
    .readdirSync(src, { recursive: true })
    .map(String)
    .filter(name => /\.(?:ts|mts)$/.test(name))
    .map(name => 'src/' + name.split(path.sep).join('/'))
    .sort();
}

/**
 * What the living bible says of how a game is made, one fact a line. It is told to whoever changes the game from then
 * on: how far the game is built is read from its plan each time, and is none of these.
 */
const madeFacts = ({ dir, controls, record, engineUsed }) => [
  `- **核心操作**：${controls}`,
  ...planFacts(record),
  `- **工程架构**：多模块 TypeScript (\`${listSourceModules(dir).join('`, `')}\`)`,
  `- **生成引擎**：${engineUsed}`
];

function slugifyId(title, fallback = 'wing-spark') {
  const ascii = String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${ascii || fallback}-${suffix}`;
}

function extractJsonFence(rawText) {
  if (!rawText) return null;
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(rawText);
  const candidate = fence ? fence[1].trim() : rawText.trim();
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

/** What a model is told it is when it answers a step of a guided creation; the step's request follows. */
const DESIGN_PARTNER_ROLE =
  'You are the game design partner inside Egret Wing, the official game workbench of Egret Engine 7. Answer ONLY with the JSON code block the request asks for.';

/** A picture file as an attachment a model can look at; null for a file it cannot, such as an SVG. */
function pictureAttachment(file) {
  const mimeType = PICTURE_TYPES[path.extname(String(file)).toLowerCase()];
  if (!mimeType || !fs.existsSync(file)) return null;
  return {
    name: path.basename(file),
    mimeType,
    dataUrl: `data:${mimeType};base64,${fs.readFileSync(file).toString('base64')}`
  };
}

/** A milestone of a game's roadmap as `plan.json` of the game in `dir` has it now; as the roadmap had it without one. */
const milestoneOf = (dir, step) =>
  readStudioPlan(dir)?.milestones.find(milestone => milestone.title === step.title) ?? step;

/**
 * Gives the game in `dir` the music a guided creation settled (`settled.music`), in a slot of its own: it plays where
 * the game plays its music, or throughout a game that writes none.
 */
function giveTheme(slots, settled, dir, projectId) {
  if (!settled?.music) return;
  const name = `theme-bgm${path.extname(settled.music) || '.wav'}`;
  fs.copyFileSync(settled.music, path.join(dir, 'assets', name));
  const theme = {
    id: 'theme-bgm',
    label: '主题音乐',
    kind: 'audio_bgm',
    prompt: settled.musicName || '主题音乐',
    url: `/games-live/${projectId}/assets/${name}`
  };
  const at = slots.findIndex(slot => slot.id === theme.id);
  if (at >= 0) slots[at] = theme;
  else slots.push(theme);
}

/**
 * What the creator is told of a new game in `dir` that a model wrote that reads only words, when there were pictures to
 * go by: '' without any. It can read an SVG, and one that goes into the game as it is needs no looking at.
 */
function unseenLine(dir) {
  const unseen = ({ file, name }) => !/\.svg$/i.test(file) && !name.startsWith('asset-');
  return designPictures(dir).some(unseen) ? blindLine('重新生成一次') : '';
}

/**
 * What a writer that answers in one message is told of the pictures the creator wants in the game as they are: Wing puts
 * each where the writer says. '' without any.
 */
function placingText(pictures) {
  const own = pictures.find(({ name }) => name.startsWith('asset-'));
  return own
    ? `Wing puts each picture the creator wants in the game as it is into the slot that names it: beside its other fields, give that slot \`"picture": "${path.basename(own.file)}"\`. It is the main character's slot unless the picture, or the creator's words, say that it is something else, as a background or a logo is.`
    : '';
}

/**
 * Puts the pictures a creator wanted in the game as they are, which lie in the design folder of the game in `dir`,
 * into its art, for a writer that answered in one message and could not: each into the slot whose `picture` names it
 * (`placingText`). Where no slot of a 2D game names one, the first goes to the main character (`lead`), or else to the
 * first picture slot that is empty; in a 3D game such a slot is of the interface. Returns what became of them, as
 * `picturesInArt` does, each with the slot it went `into`. One that no slot took is not in the game.
 */
function placePictures(slots, lead, { dir, projectId, mode }) {
  const own = designPictures(dir).filter(({ name }) => name.startsWith('asset-'));
  const said = ({ picture }) => path.basename(String(picture ?? ''), path.extname(String(picture ?? ''))).toLowerCase();
  const takes = own.map(({ name }) => slots.find(slot => slot.kind === 'sprite2d' && said(slot) === name));
  if (mode === '2d' && own.length && !takes.some(Boolean)) {
    takes[0] = lead && !lead.url ? lead : slots.find(slot => slot.kind === 'sprite2d' && !slot.url);
  }
  own.forEach((picture, at) => {
    if (!takes[at]) return;
    const name = path.basename(picture.file);
    fs.copyFileSync(picture.path, path.join(dir, 'assets', name));
    takes[at].url = `/games-live/${projectId}/assets/${name}`;
  });
  for (const slot of slots) delete slot.picture;
  return {
    placed: own.map((picture, at) => ({ ...picture, into: takes[at] })).filter(({ into }) => into),
    missing: own.filter((_, at) => !takes[at]),
    copied: [],
    byWing: true
  };
}

/**
 * Gives a 2D game's main character the picture a guided creation settled for it, drawn on a transparent background.
 * With `kept`, a character that has a picture keeps it.
 */
function giveHero(slots, lead, file, dir, projectId, { kept = false } = {}) {
  const hero = lead ?? slots.find(slot => slot.kind === 'sprite2d');
  if (!hero || (kept && (hero.url || hero.file))) return;
  const name = `${hero.id}-design${path.extname(file) || '.png'}`;
  fs.copyFileSync(file, path.join(dir, 'assets', name));
  Object.assign(hero, { url: `/games-live/${projectId}/assets/${name}`, lastProvider: '分步创作选定的主角设定' });
}

function validateGeneratedMjs(code) {
  if (typeof code !== 'string' || code.length < 180) return '生成的 game.mjs 过短';
  if (!code.includes('wingPlay')) return '生成的 game.mjs 未调用 wingPlay / wingPlay3d';
  if (/(?:beginFill|circle|rect|box|sphere)\([^)]*['"]#[0-9a-fA-F]{3,8}['"]/.test(code)) {
    return '检测到字符串颜色（Egret 7 要求使用 0xRRGGBB 数值颜色）';
  }
  return null;
}

/**
 * No AI wrote what the creator asked for: the chosen AI is missing, or it ran and failed. Wing reports this instead of
 * building another game in its place. `attempts` says, for each AI, how it ended.
 */
export class WingAiError extends Error {
  constructor(code, message, attempts) {
    super(message);
    this.name = 'WingAiError';
    this.code = code;
    this.attempts = attempts;
  }
}

/** The names of the local agents, as the creator chose them. */
const LOCAL_AGENT_NAMES = {
  claude: 'Claude Code',
  codex: 'Codex',
  gemini: 'Gemini CLI',
  qwen: 'Qwen Code',
  opencode: 'OpenCode',
  workbuddy: 'CodeBuddy'
};

/** A model service by the name AI Center gives it: `openai` is Wing's own word for one. */
const serviceName = (status, id) => status.providers?.[id]?.name || id;

/** The offline genres, as the reply names the one a brief fell into. */
const OFFLINE_GENRE_NAMES = {
  'counter-pulse': '弹反擂台',
  'ricochet-prism': '弹射破阵',
  'telegraph-catcher': '节奏接落',
  'survivor-swarm': '幸存者割草',
  'stealth-sonar': '潜行声呐',
  'world3d-arena': '3D 首领战'
};

/**
 * Runs the AI a creation or an edit may use, in the creator's order: each local agent, then a configured model. Returns
 * the first parsed answer `accept` takes, with the engine that wrote it, and how every other attempt ended.
 *
 * With `engine`, the answer is then checked against Egret Engine 7's declarations (`engine.review`). What the check
 * finds goes back to the same writer (`engine.prompt`), whose fix is applied (`engine.apply`), for up to
 * `ENGINE_REPAIR_ROUNDS` rounds; `engineProblems` is what remains.
 *
 * `cliPrompt` is the prompt of every local agent, or a function of the agent that gives its own; whoever is given an
 * empty one, a model by `userPrompt`, is passed over. `images` are files of reference pictures the local agents look
 * at; `pictures` in the result are the files of pictures the agent that answered drew, and `blind` says that a model
 * wrote it that reads only words, and was shown none of `attachments`.
 *
 * A local agent works in `cwd`, a folder Wing made for it to read. Without one, each turn starts in a fresh empty
 * folder that is removed when the agent has answered: the prompt holds all it needs, and it reads nothing of the
 * creator's games, nor the settings and instructions an agent would take from the folder it works in.
 */
async function runAiAttempts({
  byok,
  status,
  localClis,
  reportProgress,
  cliPrompt,
  cwd,
  systemPrompt,
  userPrompt,
  attachments,
  accept,
  cliLabel,
  llmLabel,
  engine = null,
  images = [],
  cliTried = false,
  signedOut = null,
  // When the answer is wanted by, in milliseconds since the epoch: whoever is writing then is ended, and no other is
  // asked. Nobody watches so short a step at work, and the agent is not asked to tell of it. 0 leaves each its time.
  until = 0,
  // The model and effort of a local agent, by its kind (`agentChoice`); without it an agent works with its own settings.
  choice = null,
  // Told of each picture Codex draws, as `tryRunLocalAgentCli` tells it.
  onPicture = undefined
}) {
  const attempts = [];
  const late = () => until > 0 && Date.now() >= until;
  // A model's request ends when the creator stops the build, or when the answer is no longer wanted.
  const signal = () => {
    const ends = [
      currentBuild()?.controller.signal,
      until ? AbortSignal.timeout(Math.max(1000, until - Date.now())) : null
    ].filter(Boolean);
    return ends.length ? { signal: AbortSignal.any(ends) } : {};
  };
  // Agents that said not long ago that they are not logged in are left out while something else can write; they are
  // named only when nothing wrote.
  let skipped = [];
  // Checks an accepted answer against the engine and has its writer repair what the check finds.
  const settle = async (parsed, writer) => {
    if (!engine) return { parsed, engineProblems: [], engineChecked: false };
    let current = parsed;
    reportProgress('check', '🔍 正在按白鹭引擎 7 的类型声明检查代码…');
    let result = await engine.review(current);
    for (let round = 1; result.problems.length && round <= ENGINE_REPAIR_ROUNDS; round++) {
      const label = `🔧 引擎检查发现 ${result.problems.length} 处调用与白鹭引擎 7 的接口不符，正在请 ${writer.name} 修正（第 ${round} 轮）…`;
      const answer = await writer.write(engine.prompt(result.problems, current), label);
      const fix = answer ? extractJsonFence(answer) : null;
      const next = fix ? await engine.apply(fix, current) : null;
      if (!next) break;
      current = next;
      reportProgress('check', '🔍 正在按白鹭引擎 7 的类型声明复查修正后的代码…');
      result = await engine.review(current);
    }
    return { parsed: current, engineProblems: result.problems, engineChecked: result.checked };
  };
  const brain = status.preferredBrain;
  if (brain === 'builtin-synth') return { attempts };
  const wantsCli = brain === 'auto' || brain === 'local-cli';
  // A local agent that already ran, as one writing in its own folder does, is not reported missing.
  if (brain === 'local-cli' && !localClis.length && !cliTried) {
    const wanted =
      status.preferredCli && status.preferredCli !== 'auto'
        ? LOCAL_AGENT_NAMES[status.preferredCli] || status.preferredCli
        : '本机 AI 命令行工具';
    attempts.push({
      name: wanted,
      ran: false,
      detail: '在本机没有找到：请安装它，或在「AI 模型中心」填写它的可执行文件路径'
    });
  }
  let clis = wantsCli ? localClis : [];
  if (signedOut) {
    const chosen = signedOut.choose(clis, {
      auto: !status.preferredCli || status.preferredCli === 'auto',
      others: Boolean(byok.pickAvailableLlm())
    });
    clis = chosen.clis;
    skipped = chosen.skipped;
  }
  for (const cli of clis) {
    // A stopped build tries no other writer, and one whose time is up neither.
    throwIfStopped();
    if (late()) break;
    // One there is nothing to ask of, such as to draw when it cannot, is passed over.
    const request = typeof cliPrompt === 'function' ? cliPrompt(cli) : cliPrompt;
    if (!request) continue;
    const works = choice ? choice(cli.id) : {};
    const runCli = async (prompt, label) => {
      reportProgress('cli', label, { agent: cli.name, ...works });
      const watched = !until && (cli.id === 'codex' || cli.id === 'claude');
      const empty = cwd ? null : fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'wing-agent-message-'));
      try {
        return await tryRunLocalAgentCli(
          cli.binaryPath,
          cli.id,
          watched ? `${prompt}\n\n${AGENT_NARRATION_RULE}` : prompt,
          cwd || empty,
          {
            images,
            ...works,
            ...(until ? { timeoutMs: Math.max(1000, until - Date.now()) } : {}),
            sandbox: codexSandboxMode(byok.loadRawConfig?.()),
            onActivity: activity => reportProgress('cli-activity', '', { agent: cli.name, ...activity }),
            onPicture
          }
        );
      } finally {
        // A folder that cannot be removed yet is left to the system's temporary files; the answer stands.
        if (empty)
          try {
            fs.rmSync(empty, { recursive: true, force: true, maxRetries: 3 });
          } catch {}
      }
    };
    const cliRes = await runCli(request, cliLabel(cli.name));
    if (cliRes.stopped) throw new BuildStopped();
    if (!cliRes.ok) {
      if (cliRes.signedOut) signedOut?.add(cli);
      attempts.push({
        name: cli.name,
        ran: true,
        detail: cliRes.error,
        ...(cliRes.signedOut ? { signedOut: true } : {})
      });
    } else {
      const parsed = extractJsonFence(cliRes.text);
      const problem = parsed ? await accept(parsed) : '没有返回游戏代码 JSON';
      if (!problem) {
        const settled = await settle(parsed, {
          name: '本机 ' + cli.name,
          write: async (prompt, label) => {
            const res = await runCli(prompt, label);
            return res.ok ? res.text : null;
          }
        });
        return { ...settled, engineUsed: '本机 ' + cli.name, attempts, pictures: cliRes.pictures || [] };
      }
      // One that can work in the game's own folder needs no better one beside it.
      const answered = STUDIO_AGENTS.includes(cli.id) ? 'studio' : 'message';
      attempts.push({ name: cli.name, ran: true, answered, detail: problem });
    }
  }
  const picked = byok.pickAvailableLlm();
  if (!picked && brain !== 'auto' && brain !== 'local-cli') {
    attempts.push({
      name: serviceName(status, brain),
      ran: false,
      detail: '没有配置 API 密钥，请在「AI 模型中心」填写'
    });
  }
  if (picked && userPrompt && !late()) {
    throwIfStopped();
    reportProgress('llm', llmLabel(serviceName(status, picked)));
    // The service leaves the pictures out for a model that reads only words, and the request speaks of them.
    const blind = attachments?.length > 0 && byok.seesPictures?.(picked) === false;
    try {
      const llmRes = await byok.generateMultimodalText({
        systemPrompt,
        userPrompt: blind ? `${userPrompt}\n\n${WORDS_ONLY}` : userPrompt,
        attachments: blind ? [] : attachments,
        ...signal()
      });
      // A model's answer that arrives after the build was stopped is not used.
      throwIfStopped();
      const parsed = extractJsonFence(llmRes?.text);
      const problem = parsed ? await accept(parsed) : '没有返回游戏代码 JSON';
      if (!problem) {
        const settled = await settle(parsed, {
          name: `主模型 (${serviceName(status, picked)})`,
          write: async (prompt, label) => {
            reportProgress('llm', label);
            try {
              const fixRes = await byok.generateMultimodalText({
                systemPrompt: ENGINE_REPAIR_CONTRACT,
                userPrompt: prompt,
                attachments: [],
                ...signal()
              });
              return fixRes?.text || null;
            } catch {
              return null;
            }
          }
        });
        return { ...settled, engineUsed: llmRes.provider, attempts, pictures: [], ...(blind ? { blind } : {}) };
      }
      attempts.push({ name: llmRes?.provider || picked, ran: true, answered: 'message', detail: problem });
    } catch (error) {
      if (error instanceof BuildStopped) throw error;
      // The stop ended the request.
      throwIfStopped();
      attempts.push({
        name: serviceName(status, picked),
        ran: true,
        detail: late() ? '没有在时限内写完' : '请求失败：' + (error?.message || String(error))
      });
    }
  }
  return { attempts: [...skipped, ...attempts], ...(late() ? { late: true } : {}) };
}

/**
 * What the creator picked for a new game, as far as the request names it: `dimension` `'2d'` or `'3d'`, `orientation`
 * `'landscape'` or `'portrait'`, and for a 2D game how its main character moves, `animation` `'static'`, `'frames'` or
 * `'bones'` or legacy `'spine'`. `prompt` is what the writer is told of it; an unknown or missing pick leaves the choice to the brief.
 * `build` is how much of a game an agent in its folder builds now: `'core'`, its first milestone, unless the creator
 * picks `'whole'`.
 */
export function creatorChoices(choices = {}, brief = '') {
  const build = choices?.build === 'whole' ? 'whole' : 'core';
  const dimension = ['2d', '3d'].includes(choices?.dimension) ? choices.dimension : undefined;
  const orientation = ['landscape', 'portrait'].includes(choices?.orientation) ? choices.orientation : undefined;
  const animation = isGame3d(brief, dimension)
    ? undefined
    : ['static', 'frames', 'bones', 'spine'].includes(choices?.animation)
      ? choices.animation
      : requestedMotion(brief);
  const hero = '主角槽位的 id 使用 hero 或包含 hero 的语义名称，在代码里用 wing.slot2d 使用它';
  const lines = [
    choices?.egs === true &&
      '这是 EGS 联机项目。发布时从 wing.egs 读取 lobbyUrl、sessionUrl 和 socketUrl，按 EGS 协议 1 接入。开发预览没有正式端点时，明确标注本机试玩。不要把本机地址、门票、管理员密钥写进工程，不要用机器人伪装在线玩家。',
    dimension === '3d' &&
      '3D 游戏：用 wingPlay3d 编写；世界里的人物、生物和建筑用 model3d 槽位，通过 wing.slot3d 使用；界面上的头像、图标、地图和菜单底图是图片，用 sprite2d 槽位，通过 wing.asset 和 game.image 显示；不要 spine2d 槽位。',
    dimension === '2d' &&
      '2D 游戏：用 wingPlay 编写，不用 wingPlay3d；美术槽位用 sprite2d 或 spine2d，通过 wing.slot2d 使用；不要 model3d 槽位。',
    orientation === 'portrait' && '竖屏：舞台宽 450、高 800（9:16）。没有另说手机怎么拿时，操作按一只手竖着拿来设计。',
    orientation === 'landscape' && '横屏：舞台宽 960、高 540（16:9）。',
    animation === 'bones' &&
      `主角使用白鹭龙骨动画，${hero}。兼容槽位 kind 为 spine2d。MotionForge 生成 idle、move、attack、hit。用 wing.act(actor,'attack') 启动一次攻击，以 wing.onAnimationEvent(actor, event=>{...}) 的 attack / hit 标记同步接触特效。移动和待机自动切换，避免逐帧重启动作。需要换装时仅使用骨架中已知的插槽和附件键调用 wing.setAttachment(actor,slotName,key)，传 null 隐藏，省略 key 恢复动画控制。表情只调用角色已有定义，wing.setExpression(actor,name,seconds) 到时自动恢复，传 null 可立即清除。重定向或烘焙跟随后用 wing.act 播放已有动作。按当前工程类型定义，持续姿态用 wing.setAnimationState，局部叠加用 wing.setAnimationLayers 并限定 mask，实时 IK、角度限制或物理跟随用 wing.setBoneConstraints。用 null 释放覆盖。先检查角色实际拥有的动作和骨骼名，面向镜头检查动作轮廓、触地与收势。保留可玩占位与游戏规则，不依赖美术资源决定胜负。`,
    animation === 'spine' &&
      `主角有 Spine 骨骼动画：${hero}，kind 为 spine2d；Wing 用 MotionForge 为它生成骨骼，游戏用官方 Spine 运行时播放，不要自己写 Spine 播放代码。`,
    animation === 'frames' && `主角有序列帧动画：${hero}，kind 为 sprite2d；Wing 会为它生成待机、行走和动作的四态帧。`,
    animation === 'static' && `主角用一张静态图：${hero}，kind 为 sprite2d。`
  ].filter(Boolean);
  return {
    dimension,
    orientation,
    animation,
    build,
    ...(choices?.egs === true ? { egs: true } : {}),
    prompt: lines.length ? '创作者在新建时的选择（必须遵守）：\n' + lines.map(line => '- ' + line).join('\n') : ''
  };
}

/** Why a game does not have the dimension the creator chose; null when it does or nothing was chosen. */
function dimensionProblem(code, dimension) {
  const is3d = String(code ?? '').includes('wingPlay3d');
  if (dimension === '3d' && !is3d) return '你选择了 3D 游戏，写出来的却是 2D 游戏（没有用 wingPlay3d）';
  if (dimension === '2d' && is3d) return '你选择了 2D 游戏，写出来的却是 3D 游戏（用了 wingPlay3d）';
  return null;
}

/**
 * Raises the error that tells the creator no AI wrote the game, when an AI was chosen or tried. One that answered, with
 * what Wing could not use, was there: told that it was not, a creator had nothing to put right, and tried in vain.
 */
function refuseWithoutAi(attempts, what) {
  if (!attempts.length) return;
  // Only a new game's build whose folder is still there, with its plan, is gone on with by the button of that name.
  const { dir, plan, built } = currentBuild()?.kind === 'create' ? (currentBuild().checkpoint ?? {}) : {};
  const kept = dir && plan && fs.existsSync(dir);
  const told = kept ? String : withoutResume;
  const ran = attempts.some(attempt => attempt.ran);
  const answered = attempts.filter(attempt => attempt.answered);
  const reasons = attempts.map(attempt => `${attempt.name}：${told(attempt.detail).replace(/。$/, '')}`).join('；');
  // An AI that built some of its steps was there, and they are there to go on from.
  if (kept && built?.length) {
    const left = `做好的 ${built.length} 步都留着，点「继续这次制作」接着做`;
    throw new WingAiError('AI_GENERATION_FAILED', `${what}没有完成（${reasons}）。${left}。`, attempts);
  }
  throw new WingAiError(
    ran ? 'AI_GENERATION_FAILED' : 'AI_UNAVAILABLE',
    answered.length
      ? `${what}没有完成，AI 写的内容没能用上（${reasons}）。换个说法再试一次${
          answered.some(attempt => attempt.answered === 'studio')
            ? ''
            : '，或在「AI 模型中心」连上 Claude Code 或 Codex，它们能直接在游戏的文件夹里写'
        }。`
      : `${what}没有完成，因为 AI 不可用（${reasons}）。Wing 没有用离线模板代替你的描述；处理好后再试一次。`,
    attempts
  );
}

/** The copies of an agent's work that could not be joined with what the creator changed meanwhile, beside the games. */
const CONFLICT_PREFIX = '.wing-conflict-';

/** How many of them are kept, the latest. */
const KEPT_CONFLICTS = 5;

/** Keeps the copy `work` as `kept`, and removes those older than the latest few. */
function keepConflict(work, kept) {
  fs.renameSync(work, kept);
  const now = new Date();
  fs.utimesSync(kept, now, now);
  const root = path.dirname(kept);
  const copies = fs
    .readdirSync(root)
    .filter(name => name.startsWith(CONFLICT_PREFIX))
    .map(name => ({ file: path.join(root, name), at: fs.statSync(path.join(root, name)).mtimeMs }))
    .sort((a, b) => b.at - a.at);
  for (const { file } of copies.slice(KEPT_CONFLICTS)) fs.rmSync(file, { recursive: true, force: true });
}

export class AgentOrchestrator {
  constructor({ gamesRoot, memory, byok, onProgress = null, resolveProjectDir = null, getCreateRootDir = null }) {
    this.gamesRoot = gamesRoot;
    this.memory = memory;
    this.byok = byok;
    this.onProgress = onProgress;
    this.resolveProjectDirFn = resolveProjectDir;
    this.getCreateRootDirFn = getCreateRootDir;
    // Folders where an agent is writing a new game, by the id the stage plays them under.
    this.studioDirs = new Map();
    // The origin of the stage preview, where a playtest plays a game; set once the preview is running.
    this.previewOrigin = '';
    // Local agents that said not long ago that they are not logged in.
    this.signedOut = new SignedOutAgents();
    // What keeps a build's film (`build-film.mjs`): `onStudio({ studioId, dir })` watches the copy a build works in and
    // returns what ends the watch; `planClip()` says whether the playtest under way records a clip of the game, and
    // where. Both are asked within the build, and either may be absent.
    this.onStudio = null;
    this.planClip = null;
  }

  /**
   * Watches the folder `dir` of the current build, played on the stage as `studioId`: each change of it is a heartbeat
   * (`watchBuildFolder`), and the pictures taken in it go into the build's film. Returns what ends both.
   */
  watchStudio(dir, studioId) {
    const beat = watchBuildFolder(dir);
    let film = () => {};
    try {
      film = this.onStudio?.({ studioId, dir }) || film;
    } catch {}
    return () => {
      beat();
      // The film takes its last pictures on its own; nothing of it is waited for, and nothing of it fails the build.
      try {
        Promise.resolve(film()).catch(() => {});
      } catch {}
    };
  }

  /**
   * Removes the working folders (`studio-<id>`, with no `wing.project.json`) an earlier Wing left in the create root
   * when it was closed while an agent worked. A folder changed within `olderThanMs` is left, in case another Wing on
   * the same folder is still working in it, and so is each folder of `keep`, a build that may be resumed. Returns the
   * names removed.
   */
  clearLeftWorkspaces(olderThanMs = 6 * 60 * 60 * 1000, keep = new Set()) {
    const root = this.getCreateRoot();
    const removed = [];
    let names = [];
    try {
      names = fs.readdirSync(root);
    } catch {
      return removed;
    }
    for (const name of names) {
      const dir = path.join(root, name);
      try {
        if (!/^studio-[\w-]+$/.test(name) || this.studioDirs.has(name) || keep.has(name)) continue;
        if (!fs.statSync(dir).isDirectory() || fs.existsSync(path.join(dir, 'wing.project.json'))) continue;
        if (Date.now() - fs.statSync(dir).mtimeMs < olderThanMs) continue;
        fs.rmSync(dir, { recursive: true, force: true });
        removed.push(name);
      } catch {}
    }
    return removed;
  }

  /** The folder of a game an agent is writing, for the stage to play while it is written. */
  studioDir(id) {
    return this.studioDirs.get(id) || null;
  }

  resolveDir(projectId) {
    if (typeof this.resolveProjectDirFn === 'function') {
      return this.resolveProjectDirFn(projectId);
    }
    return path.join(this.gamesRoot, projectId);
  }

  getCreateRoot() {
    if (typeof this.getCreateRootDirFn === 'function') {
      return this.getCreateRootDirFn();
    }
    return this.gamesRoot;
  }

  /**
   * Tells the workbench where a creation or an edit is. A local agent's phase `cli` names the `agent`; while it works,
   * `cli-activity` reports the characters it has written (`chars`) and, now and then, what it is doing (`note`).
   */
  reportProgress(projectId, phase, detail, extra = {}) {
    if (typeof this.onProgress === 'function') {
      try {
        this.onProgress({ ...extra, projectId: projectId || null, phase, detail, timestamp: Date.now() });
      } catch {}
    }
  }

  /**
   * Has the creator's AI answer one step of a guided creation: the design document, or the options of a step.
   * `prompt(kind)` is the request for a writer of that kind, `'codex'`, `'claude'`, another agent or `'llm'`, since
   * Codex draws pictures with its image tool and the others cannot. `images` are files of reference pictures. Returns
   * what `runAiAttempts` returns; when no AI answered, the creator is told why. With `until`, a time in milliseconds
   * since the epoch, the step ends then, whoever is at it, and the agents work with the model and effort of a small
   * fix: a page a creator waits for in front of the screen. With `optional`, a step no AI answered is given back as it
   * is, without `parsed` and `late` when its time ran out, for the caller to say what to do without it. `onPicture` is
   * told of each picture Codex draws, before the step is over (`tryRunLocalAgentCli`).
   */
  async runDesignStep({ prompt, images = [], accept, label, until = 0, optional = false, onPicture }) {
    const raw = this.byok.loadRawConfig?.() || {};
    const written = await runAiAttempts({
      byok: this.byok,
      status: this.byok.getPublicStatus(),
      localClis: this.byok.resolveLocalClis(),
      reportProgress: (phase, detail, extra) => this.reportProgress(null, phase, detail, extra),
      cliPrompt: cli => prompt(cli.id),
      images,
      systemPrompt: DESIGN_PARTNER_ROLE,
      userPrompt: prompt('llm'),
      attachments: images.map(pictureAttachment).filter(Boolean),
      accept,
      onPicture,
      signedOut: this.signedOut,
      ...(until ? { until, choice: kind => agentChoice(raw, kind, 'fix') } : {}),
      cliLabel: name => `💻 正在由本机 ${name} ${label}…`,
      llmLabel: name => `✍️ 正在请主模型 (${name}) ${label}…`
    });
    if (written.parsed || optional) return written;
    refuseWithoutAi(written.attempts, label);
    throw new WingAiError(
      'AI_UNAVAILABLE',
      '分步创作要由 AI 完成，现在没有可用的 AI。请在「AI 模型中心」连接 Codex、Claude Code 或模型 API 后再试，也可以回到「新建」直接开工。',
      []
    );
  }

  /** Whether `cli`, who writes in a game's folder, is a model that is shown no picture (`seesPictures`). */
  readsOnlyWords(cli) {
    return cli.kind === 'model' && this.byok.seesPictures?.() === false;
  }

  /**
   * Has a local agent write a new game in a folder of its own (`game-studio.mjs`): it reads the engine's knowledge,
   * draws the art and writes the modules; Wing checks the code against the engine and plays the game in a browser,
   * and sends the agent what it found with pictures of the game. Resolves with the folder and what the agent made,
   * or with why it failed; a failed folder is removed. Progress is reported for `progressId`, a game being made anew,
   * or for a new game when null.
   */
  async writeInStudio({
    cli,
    brief,
    picked,
    guided,
    memoryBrief,
    attachments,
    mode,
    width,
    height,
    progressId = null
  }) {
    const studioId = `studio-${crypto.randomUUID().slice(0, 12)}`;
    const dir = path.join(this.getCreateRoot(), studioId);
    const uploads = prepareEditPictures({ attachments });
    this.studioDirs.set(studioId, dir);
    const freshSessions = this.freshSessions(cli);
    // The folder is removed when the game is not made, unless Wing ended the build and its work may be resumed.
    // A build that failed with milestones built keeps its folder, for the creator to go on from (`resumable`).
    const discard = ({ stopped = false } = {}) => {
      if (buildKeepsWork() || (!progressId && !stopped && currentBuild()?.checkpoint?.built?.length)) return;
      try {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
      } catch {}
      this.studioDirs.delete(studioId);
    };
    let unwatch = () => {};
    // The browser and the preview bench lent to the agent for the build (`agent-browser.mjs`, `model-look.mjs`), ended
    // with it. Only a 3D game has models to look at.
    let lending = { close: async () => {} };
    let looks = null;
    try {
      const prepared = prepareStudioWorkspace({
        dir,
        mode,
        width,
        height,
        brief,
        choicesPrompt: [picked.prompt, motionDirection(mode, picked.animation, brief)].filter(Boolean).join('\n'),
        animation: picked.animation,
        guidedPrompt: guided?.prompt || '',
        memoryBrief,
        // The pictures the creator gave, and what they settled before this, lie in the game's design folder.
        references: [...uploads.images, ...(guided?.designFiles?.length ? [] : guided?.images || [])],
        uses: uploads.uses,
        design: guided?.designFiles || [],
        build: picked.build,
        // The game starts from Wing's skeleton of its kind, which already runs and holds a whole game's structure.
        skeleton: skeletonFor({ mode, genres: creationGenres(brief), start: guided?.skeleton }),
        // Rules of the creator's own run on this computer only when Wing was started with their project.
        network: picked.egs && process.env.EGS_PROJECT ? 'own' : '',
        page: Boolean(guided?.page),
        journal: freshSessions,
        agent: cli.id
      });
      const raw = this.byok.loadRawConfig?.() || {};
      const rounds = Number.isInteger(raw.studioReviewRounds)
        ? Math.max(0, Math.min(4, raw.studioReviewRounds))
        : STUDIO_REVIEW_ROUNDS;
      // Codex's sandbox is checked before any turn: a broken one had answered every turn of a build with nothing.
      const ready = await this.checkAgentEnvironment(cli, dir);
      if (!ready.ok) {
        discard();
        return { ok: false, error: ready.message, environment: ready.cause };
      }
      // Where the work lies and what a resume needs, for a build Wing is closed during or that stalls. A game made
      // anew (`progressId`) is not resumed: its folder is removed with the build.
      noteCheckpoint({
        kind: progressId ? 'regenerate' : 'create',
        heroRound: null,
        dir,
        studioId,
        // Nothing yet, whatever an agent that was asked before this one had built.
        built: [],
        agent: cli.id,
        engineUsed: writerName(cli),
        brief,
        choices: {
          dimension: picked.dimension,
          orientation: picked.orientation,
          animation: picked.animation,
          build: picked.build,
          ...(picked.egs ? { egs: true } : {})
        },
        mode,
        width,
        height,
        skeleton: prepared.skeleton || null,
        // What a guided creation settled lies in the folder too, but for these.
        ...(guided ? { settled: { title: guided.title || '', musicName: guided.musicName || '' } } : {})
      });
      unwatch = this.watchStudio(dir, studioId);
      lending = await lendAgentBrowser(dir, { game: this.studioPage(studioId) });
      if (mode === '3d') looks = await lendModelLook(dir);
      const outcome = await runStudio({
        dir,
        task: prepared.task,
        guidance: prepared.guidance,
        starter: prepared.starter,
        references: prepared.references,
        kind: cli.id,
        previewId: studioId,
        rounds,
        width,
        height,
        // The core of the game first, unless the creator asked for the whole game at once.
        through: picked.build === 'whole' ? Infinity : 1,
        writer: writerName(cli),
        // A screen still being drawn when the creator said to start is used from the milestone it is there for.
        beforeMilestone: () => writeDesignFiles(dir, guided?.arriving?.() || []),
        freshSessions,
        sandboxMode: codexSandboxMode(raw),
        ...this.studioRunners({
          cli,
          studioId,
          dir,
          width,
          height,
          progressId,
          looks,
          writing:
            picked.build === 'whole'
              ? `💻 正在由${writerName(cli)} 阅读引擎文档与案例，为游戏定计划：要有哪些系统、分几步做（整个游戏会分几步搭完，大一些的游戏可能要半小时以上）…`
              : `💻 正在由${writerName(cli)} 阅读引擎文档与案例，为游戏定计划：要有哪些系统、分几步做（这次先做第 1 步，其余的之后一步一步加）…`
        })
      });
      unwatch();
      await Promise.all([lending.close(), looks?.close()]);
      if (!outcome.ok) {
        discard(outcome);
        return {
          ok: false,
          error: outcome.error,
          signedOut: outcome.signedOut,
          stopped: outcome.stopped,
          environment: outcome.environment
        };
      }
      // What the last playtests and the reviewer saw belongs to the record of the milestone they were of.
      const last = outcome.steps?.at(-1);
      if (last) writeStepRecord(dir, { ...last, checks: stepChecks(outcome) });
      await this.slimStudioArt(dir, progressId);
      finishStudioWorkspace(dir);
      return {
        ok: true,
        dir,
        studioId,
        ...outcome,
        ...(cli.kind === 'model' ? { unchecked: 'model' } : {}),
        ...(this.readsOnlyWords(cli) ? { blind: true } : {}),
        skeleton: prepared.skeleton,
        engineUsed: writerName(cli)
      };
    } catch (error) {
      unwatch();
      const stopped = error instanceof BuildStopped;
      discard({ stopped });
      if (stopped) return { ok: false, stopped: true, error: error.message };
      return { ok: false, error: '工作区出错：' + (error?.message || String(error)) };
    } finally {
      await Promise.all([lending.close(), looks?.close()]);
      uploads.dispose();
    }
  }

  /**
   * Whether `cli` can work in `dir` before it is asked to: Codex's sandbox is started through `codex sandbox`, in the
   * mode AI Center gives it, to make a folder there (`preflightCodexSandbox`). No model is called. Any other agent, or
   * a Codex that cannot be asked so, passes.
   */
  async checkAgentEnvironment(cli, dir) {
    if (cli?.id !== 'codex' || !cli.binaryPath) return { ok: true, unchecked: true };
    const mode = codexSandboxMode(this.byok.loadRawConfig?.());
    try {
      return await preflightCodexSandbox({ cliPath: cli.binaryPath, mode, dir });
    } catch (error) {
      return { ok: true, unchecked: true, said: String(error?.message || error) };
    }
  }

  /**
   * Whether `cli` works in sessions that each hold one part of the work, handed on through the game's journal
   * (`studioFreshSessions` in AI Center's settings, off unless set). Only Codex and Claude Code, which read the task
   * file of their folder in every session, do; a model reached by its API keeps one session.
   */
  freshSessions(cli) {
    return (this.byok.loadRawConfig?.() || {}).studioFreshSessions === true && STUDIO_AGENTS.includes(cli.id);
  }

  /**
   * Makes the pictures a player downloads of the game in `dir` smaller, as `slimPictures` does (`art-weight.mjs`), once
   * the agent has finished: its playtests saw the pictures it drew, and a player gets them lighter. The game's rule
   * tests run again after, and when one fails every picture is put back as it was. Resolves with the stems of the
   * pictures now JPEGs, none when nothing changed.
   */
  async slimStudioArt(dir, progressId) {
    let slimmed = null;
    try {
      // Only opaque pictures become JPEGs here: the rule tests run on a copy without assets/, and could not see a game
      // that checks its pictures' bytes break when a PNG is written again with the same pixels (`slimPictures`).
      slimmed = await slimPicturesInBrowser(dir, { lossless: false });
    } catch {
      return [];
    }
    if (!slimmed || !slimmed.jpegs.length) return [];
    const tests = await runGameTests(dir).catch(() => null);
    if (!tests || tests.error || tests.failed.length) {
      slimmed.restore();
      this.reportProgress(progressId, 'art', '🗜️ 图片瘦身后游戏的测试没有全部通过，已放回原来的图片');
      return [];
    }
    const mb = bytes => `${(bytes / 1048576).toFixed(1)} MB`;
    this.reportProgress(
      progressId,
      'art',
      `🗜️ 已为玩家下载瘦身：${slimmed.jpegs.length} 张不透明大图存成 JPEG，${mb(slimmed.before)} → ${mb(slimmed.after)}`
    );
    return slimmed.jpegs;
  }

  /** The page that plays the studio's copy of a game, `studioId`, on Wing's stage; empty before the stage has started. */
  studioPage(studioId) {
    return this.previewOrigin ? `${this.previewOrigin}/stage.html?project=${encodeURIComponent(studioId)}` : '';
  }

  /**
   * How the studio runs an agent in `dir`, played on the stage as `studioId`, and checks its work: the agent's turns,
   * the engine check (leaving out the problems in `known`, which the game had before an edit) and the playtests.
   * Progress is reported for `progressId`, the game being changed, or a new game when null. `looks` is the preview bench
   * lent for the build of a 3D game (`lendModelLook`). `writes` names files a model reached by its API may write besides
   * those of any game, and `onActivity` hears what the agent does as well.
   */
  studioRunners({
    cli,
    studioId,
    dir,
    width,
    height,
    progressId = null,
    writing,
    known = new Set(),
    looks = null,
    writes = null,
    onActivity = () => {}
  }) {
    const tell = (phase, detail, extra = {}) =>
      this.reportProgress(progressId, phase, detail, { agent: cli.name, ...extra });
    const active = activity => {
      tell('cli-activity', '', activity);
      onActivity(activity);
    };
    const raw = this.byok.loadRawConfig?.() || {};
    const autoplaySeconds = Number.isInteger(raw.studioAutoplaySeconds)
      ? Math.max(0, Math.min(60, raw.studioAutoplaySeconds))
      : STUDIO_AUTOPLAY_SECONDS;
    const model =
      cli.kind === 'model'
        ? createModelAgent({
            byok: this.byok,
            dir,
            onActivity: active,
            look: looks?.look,
            writes
          })
        : null;
    // The first turn writes the plan or the change; every later one works on what Wing found, in the session it
    // continues or in one of its own.
    let turns = 0;
    return {
      report: tell,
      // The consistency review after a whole build, as AI Center sets it (`game-quality.mjs`).
      consistencyReview: raw.studioConsistencyReview,
      run: (
        prompt,
        { resume = '', images = [], label = '', guide = '', phase = resume ? 'fix' : 'build', creative = false } = {}
      ) => {
        const later = turns++ > 0;
        // Each turn has its own pictures of models to spend.
        looks?.turn();
        const doing = label || (resume || later ? `🔧 正在由${writerName(cli)} 按检查结果修改游戏…` : writing);
        // A model reached by its API works through Wing's actions; a local agent with its own tools, and with the
        // model and effort of the phase.
        if (cli.kind === 'model') {
          tell('cli', doing, { turn: phase });
          return model.run(prompt, { resume, images, guide });
        }
        const choice = agentChoice(raw, cli.id, phase, undefined, creative);
        // The model and effort travel with the report, for the build's view to show beside the agent's name.
        tell('cli', doing, {
          turn: phase,
          model: choice.model || '',
          effort: choice.effort || ''
        });
        return tryRunLocalAgentCli(cli.binaryPath, cli.id, `${prompt}\n\n${STUDIO_NARRATION_RULE}`, dir, {
          write: true,
          resume,
          images,
          ...choice,
          // Read at every turn: a mode the creator changes while a build is paused holds for the turns after.
          sandbox: codexSandboxMode(this.byok.loadRawConfig?.()),
          look: Boolean(looks),
          timeoutMs: turnTimeoutMs(phase, choice.effort),
          onActivity: active
        });
      },
      // Whether the agent's environment works, checked without a model before a paused build goes on.
      checkEnvironment: () => this.checkAgentEnvironment(cli, dir),
      // What a hero is looked at with. A model reached by its API that sees no pictures cannot judge or improve one.
      heroBench:
        looks && (cli.kind !== 'model' || this.byok.seesPictures())
          ? {
              // Wing's own pictures are not of the allowance of a turn, which begins anew.
              look: async request => {
                looks.turn();
                return (await looks.look(request)).result;
              },
              rounds: () => heroRounds(this.byok.loadRawConfig?.()),
              missing: findBrowser() ? '' : '这台电脑上没有找到 Edge、Chrome 或 Chromium，看不到模型的样子'
            }
          : null,
      // With `folder`, the reviewer is asked of the pictures that lie there and of nothing else.
      review: async (prompt, { images = [], label = '', folder = '' } = {}) => {
        // A model reached by its API has no tools to read the game with: it is asked of pictures alone.
        if (cli.kind === 'model') {
          if (!folder) return { ok: false, error: 'no review by a model reached by its API' };
          tell('cli', label, { turn: 'build' });
          try {
            const answer = await this.byok.generateMultimodalText({
              systemPrompt: DESIGN_PARTNER_ROLE,
              userPrompt: prompt,
              attachments: images.map(pictureAttachment)
            });
            return answer?.text ? { ok: true, text: answer.text } : { ok: false, error: '没有回答' };
          } catch (error) {
            return { ok: false, error: String(error?.message || error).split('\n')[0] };
          }
        }
        const choice = agentChoice(raw, cli.id, 'review', undefined, images.length > 0);
        // A look at a model while the game is built is a part of building it, and not the review of the whole game.
        tell(folder ? 'cli' : 'review', label || `🧐 正在由${writerName(cli)}作为独立评审试玩这一版…`, {
          turn: folder ? 'build' : 'review',
          model: choice.model || '',
          effort: choice.effort || ''
        });
        return tryRunLocalAgentCli(cli.binaryPath, cli.id, prompt, folder || dir, {
          write: false,
          images,
          ...choice,
          sandbox: codexSandboxMode(this.byok.loadRawConfig?.()),
          timeoutMs: turnTimeoutMs('review', choice.effort),
          onActivity: activity => tell('cli-activity', '', activity)
        });
      },
      runTests: folder => runGameTests(folder),
      checkEngine: async folder => {
        const checked = await checkProjectEngineUse(folder);
        const problems = checked.problems.filter(found => !known.has(engineProblemKey(found)));
        return {
          ...checked,
          problems,
          prompt: `${ENGINE_REPAIR_CONTRACT}\n\nPROBLEMS:\n${describeEngineProblems(problems)}\n\nFix them in the files, then reply in one line.`
        };
      },
      playtest: async round => {
        if (!this.previewOrigin) return { skipped: '舞台预览没有启动' };
        // The first playtest after a step is built records a clip of the game playing itself, for the build's film.
        let clip = null;
        try {
          clip = this.planClip?.() || null;
        } catch {}
        let seen;
        try {
          seen = await playtestGame({
            url: `${this.studioPage(studioId)}&t=${Date.now()}`,
            // A round of the final playtests is numbered; a look between two milestones is named.
            outDir: path.join(dir, STUDIO_DIR, 'playtest', typeof round === 'number' ? `round-${round}` : round),
            width,
            height,
            // Then the game plays itself, to show its systems at work and whether it reaches an end.
            autoplaySeconds,
            checkComposition: typeof round === 'number',
            // A 3D game's world is set beside its style picture, read as each playtest starts.
            style: stylePicture(dir),
            // Its figures, whose poses are drawn for the model sheets drawn of them.
            figures: figureSlots(dir),
            budgets: modelBudgets(dir),
            clip: clip ? { file: clip.file, poster: clip.poster, seconds: clip.seconds } : null
          });
        } finally {
          try {
            clip?.done(seen?.clip ?? null);
          } catch {}
        }
        // The clip is the film's; what the playtest saw goes on without it.
        const { clip: _recorded, ...played } = seen;
        return played;
      }
    };
  }

  /**
   * The agents that work in a folder of their own, in AI Center's order, when the studio is on (`"studio": false` in
   * AI Center's settings has every agent answer in one message). `all` are the local agents among them, when AI
   * Center lets Wing use one; `clis` leaves out one that said not long ago that it is not logged in while something
   * else can write, and `skipped` says so of each left out. A model with a key in AI Center comes last in `clis`
   * (`model-studio.mjs`), unless AI Center asks for local agents only, where it still answers in one message.
   */
  studioClis(status, localClis) {
    const none = { all: [], clis: [], skipped: [] };
    if ((this.byok.loadRawConfig?.() || {}).studio === false) return none;
    const brain = status.preferredBrain;
    const provider = brain === 'local-cli' ? null : this.byok.pickAvailableLlm();
    const model = provider ? [{ id: 'model', kind: 'model', name: `主模型 (${serviceName(status, provider)})` }] : [];
    if (brain !== 'auto' && brain !== 'local-cli') return { ...none, clis: model };
    const all = localClis.filter(cli => STUDIO_AGENTS.includes(cli.id));
    const others = localClis.some(cli => !all.includes(cli)) || Boolean(this.byok.pickAvailableLlm());
    const auto = !status.preferredCli || status.preferredCli === 'auto';
    const chosen = this.signedOut.choose(all, { auto, others });
    return { all, clis: [...chosen.clis, ...model], skipped: chosen.skipped };
  }

  /**
   * Has a local agent change a game on a copy of it, as a developer would (`game-studio.mjs`): it reads the game's
   * modules and the engine's knowledge and changes the copy; Wing checks the code against the engine and plays the
   * copy in a browser, and sends the agent what it found with pictures. Only then are the changed files brought back
   * to the game in `dir`. Resolves with what changed and what Wing saw, or with why it failed; the copy is removed.
   */
  async editInStudio({
    cli,
    projectId,
    dir,
    project,
    request,
    topic,
    images,
    memoryBrief,
    pinned,
    // The milestone this builds, `{ number, title, … }`; null for any other edit.
    step = null,
    agentIntent,
    verify
  }) {
    // Where the copy is kept when its changes could not be joined with what the creator changed meanwhile.
    let preserve = '';
    const building = step?.title || '';
    // How the work ended, for the record of the milestone; null until an agent was asked.
    let ended = null;
    const end = outcome => {
      ended = outcome;
      return outcome;
    };
    const studioId = `studio-${crypto.randomUUID().slice(0, 12)}`;
    const work = path.join(this.getCreateRoot(), studioId);
    const mode = project.mode === '3d' ? '3d' : '2d';
    const width = project.width || 960;
    const height = project.height || 540;
    const freshSessions = this.freshSessions(cli);
    this.studioDirs.set(studioId, work);
    let unwatch = () => {};
    // The browser and the preview bench lent to the agent for the build (`agent-browser.mjs`, `model-look.mjs`), ended
    // with it. Only a 3D game has models to look at.
    let lending = { close: async () => {} };
    let looks = null;
    try {
      // The copy is the edit's own: a build Wing is closed during removes it the next time, and the game stays as it was.
      noteCheckpoint({ kind: 'edit', dir: work, studioId, projectId });
      let slots = [];
      try {
        slots = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8')).slots || [];
      } catch {}
      const prepared = await prepareStudioEdit({
        dir: work,
        source: dir,
        previewId: studioId,
        projectId,
        slots,
        title: project.title,
        subtitle: project.subtitle,
        controls: project.controls,
        genre: project.gameGenre,
        mode,
        width,
        height,
        brief: project.brief,
        // A change asked of the players' data carries the data itself.
        request: /玩家数据|players' data/i.test(request)
          ? [request, insightPrompt(liveInsights(dir))].filter(Boolean).join('\n\n')
          : request,
        ...(topic ? { topic } : {}),
        step: Boolean(building),
        memoryBrief,
        references: images,
        pinned,
        journal: freshSessions,
        agent: cli.id
      });
      // An edit answers for what it changes: problems the game had before it are not its to repair.
      const known = new Set((await checkProjectEngineUse(work)).problems.map(engineProblemKey));
      const raw = this.byok.loadRawConfig?.() || {};
      const rounds = Number.isInteger(raw.studioReviewRounds)
        ? Math.max(0, Math.min(STUDIO_EDIT_REVIEW_ROUNDS, raw.studioReviewRounds))
        : STUDIO_EDIT_REVIEW_ROUNDS;
      const ready = await this.checkAgentEnvironment(cli, work);
      if (!ready.ok) return { ok: false, error: ready.message, environment: ready.cause };
      unwatch = this.watchStudio(work, studioId);
      lending = await lendAgentBrowser(work, { game: this.studioPage(studioId) });
      if (mode === '3d') looks = await lendModelLook(work);
      ended = { ok: false, error: '没有放回游戏' };
      const outcome = await runStudio({
        dir: work,
        task: prepared.task,
        guidance: prepared.guidance,
        starter: '',
        references: prepared.references,
        kind: cli.id,
        previewId: studioId,
        rounds,
        width,
        height,
        edit: true,
        freshSessions,
        sandboxMode: codexSandboxMode(raw),
        // An edit that builds a milestone writes the tests of its rules; another keeps the tests there are passing.
        building,
        writer: writerName(cli),
        // The systems of milestones still to come are not judged when the game plays itself.
        built: Array.isArray(project.plan?.milestones)
          ? [
              ...project.plan.milestones.filter(entry => entry.done).map(entry => entry.title),
              ...(building ? [building] : [])
            ]
          : null,
        // An edit that builds the last milestone holds the game to its plan's scale.
        completing:
          Boolean(building) &&
          Array.isArray(project.plan?.milestones) &&
          project.plan.milestones.every(entry => entry.done || entry.title === building),
        ...this.studioRunners({
          cli,
          studioId,
          dir: work,
          width,
          height,
          progressId: projectId,
          known,
          looks,
          writing: `💻 正在由${writerName(cli)} 在游戏副本里修改：阅读模块、按你的要求改写、需要时绘制素材…`
        })
      });
      unwatch();
      await Promise.all([lending.close(), looks?.close()]);
      if (!outcome.ok) {
        return end({
          ok: false,
          error: outcome.error,
          signedOut: outcome.signedOut,
          stopped: outcome.stopped,
          environment: outcome.environment
        });
      }
      const engineUsed = writerName(cli);
      if (outcome.unchanged) return end({ ...outcome, engineUsed, changed: [], slots });
      throwIfStopped();
      this.reportProgress(projectId, 'apply', '📦 正在把改动的文件放回游戏…');
      const converted = await this.slimStudioArt(work, projectId);
      throwIfStopped();
      verify?.();
      // Told of the game as it is right before, with what the creator changed while the agent worked.
      const content = building ? contentSnapshot(dir) : null;
      const applied = applyStudioEdit({
        dir: work,
        target: dir,
        previewId: studioId,
        projectId,
        agentIntent,
        verify,
        finalizeSlots: slots => {
          const metadata = projectBytes(work, 'tables.json');
          return reconcileSlots(
            namingJpegs(slots, converted),
            bundleModularTsProject(work),
            mode,
            metadata ? JSON.parse(metadata) : null
          );
        }
      });
      const named = applied.slots;
      const changedContent = content ? contentChanges(content, contentSnapshot(dir), { held: pinned }) : '';
      return end({
        ...outcome,
        ...applied,
        slots: named,
        engineUsed,
        // An edit that finishes the game tells the creator what the stores still need of them, and whether a run
        // lasts as long as they were told.
        releaseNote: outcome.complete ? releaseLine(dir) : '',
        lengthNote: building ? lengthLine(readStudioPlan(dir), outcome.tests, { whole: outcome.complete }) : '',
        lazyNote: step ? lazyLine(milestoneOf(dir, step), outcome.tests) : '',
        // An agent of this computer reviews a milestone; an edit is not reviewed, whoever writes it.
        ...(step && cli.kind === 'model' ? { unchecked: 'model' } : {}),
        ...(images.length && this.readsOnlyWords(cli) ? { blind: true } : {}),
        // What a milestone changed of the content that was there before it, which nobody asked it to.
        changedContent
      });
    } catch (error) {
      if (error instanceof BuildStopped) return end({ ok: false, stopped: true, error: error.message });
      // Retrying with another writer could overwrite the creator's intervening balance edit.
      if (error?.code === 'TABLES_CONFLICT' || error?.status === 409) {
        preserve = path.join(path.dirname(work), CONFLICT_PREFIX + studioId);
        const kept = `AI 写好的那一份留在 ${preserve}（最多留最近 ${KEPT_CONFLICTS} 份）`;
        error.message = `${error.message.replace(/。$/, '')}。${kept}`;
        throw error;
      }
      return end({ ok: false, error: '工作区出错：' + (error?.message || String(error)) });
    } finally {
      unwatch();
      await Promise.all([lending.close(), looks?.close()]);
      // What was asked for the milestone and what came of it stays with the game, however the work ended. That it is
      // built is written once the project's record says so too (`writeEdit`).
      if (step && ended) {
        const record = {
          number: step.number,
          title: step.title,
          milestone: milestoneOf(dir, step),
          own: Boolean(ended.kept?.own.includes(step.title)),
          writer: writerName(cli),
          prompt: request,
          answer: ended.said || ended.answers?.join('\n'),
          ok: ended.ok,
          error: ended.error,
          checks: ended.ok ? stepChecks(ended) : []
        };
        if (ended.ok) ended.stepRecord = record;
        else writeStepRecord(dir, record);
      }
      // A browser or an agent that has just let go of the copy may keep it locked a moment on Windows.
      try {
        if (preserve) keepConflict(work, preserve);
        else fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
      } catch {}
      this.studioDirs.delete(studioId);
    }
  }

  /**
   * Has the creator's AI write a new game from `brief`: Codex or Claude Code in a folder of its own (`writeInStudio`),
   * otherwise the other local agents and then a configured model in one message. Resolves with `{ spec, studio,
   * written, engineUsed, aiNotice }`: `studio` is what an agent made in its folder, `written` what `runAiAttempts`
   * returned, and `spec` is null when no AI wrote the game. Progress is reported for `progressId`.
   */
  async writeNewGame({ brief, attachments = [], picked, guided = null, memoryBrief, progressId = null }) {
    const status = this.byok.getPublicStatus();
    const localClis = this.byok.resolveLocalClis();
    // The game's dimension and stage, as picked or as the description suggests.
    const blueprint = inferRichGameBlueprint(brief, attachments, picked);
    const studioMode = picked.dimension || (blueprint.is3D ? '3d' : '2d');
    const portrait = picked.orientation ? picked.orientation === 'portrait' : blueprint.isPortrait;
    const [studioWidth, studioHeight] = portrait ? [450, 800] : [960, 540];

    let spec = null;
    let engineUsed = '';

    // 1. Codex and Claude Code write the game in a folder of their own, as developers do, and see it played.
    let studio = null;
    const studioAttempts = [];
    const studioPick = this.studioClis(status, localClis);
    for (const cli of studioPick.clis) {
      const outcome = await this.writeInStudio({
        cli,
        brief,
        picked,
        guided,
        memoryBrief,
        attachments,
        mode: studioMode,
        width: studioWidth,
        height: studioHeight,
        progressId
      });
      if (outcome.ok) {
        studio = outcome;
        spec = outcome.spec;
        engineUsed = outcome.engineUsed;
        break;
      }
      if (outcome.stopped) throw new BuildStopped();
      if (outcome.signedOut) this.signedOut.add(cli);
      studioAttempts.push({
        name: cli.name,
        ran: true,
        detail: outcome.error,
        ...(outcome.signedOut ? { signedOut: true } : {})
      });
      // What is built of the game stays, to be gone on with: the next agent had begun it anew.
      if (!progressId && currentBuild()?.checkpoint?.built?.length)
        refuseWithoutAi(studioAttempts, '按你的描述生成游戏');
    }

    // 2. Otherwise the other local agents, then a configured model, answer with the game in one message.
    let written = { attempts: [] };
    if (!spec) {
      // The pictures reach a local agent as files, and a model as attachments. They are laid out as the game's design
      // folder is to hold them: one had been handed over as the `reference-1.png` that the words gave to another.
      const uploads = prepareEditPictures({ attachments });
      const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-new-game-'));
      const files = [...referenceFiles(uploads.images, uploads.uses), ...(guided?.designFiles || [])];
      const wanted = guided?.images && new Set([...uploads.images, ...guided.images]);
      writeDesignFiles(
        folder,
        files.filter(({ file }) => file && (!wanted || wanted.has(file)))
      );
      const pictures = designPictures(folder).filter(({ file }) => PICTURE_TYPES[path.extname(file).toLowerCase()]);
      const fullUserPrompt = [
        memoryBrief,
        `创作者灵感简报：\n${brief}`,
        picked.prompt,
        motionDirection(studioMode, picked.animation, brief),
        guided?.prompt || '',
        attachedPicturesText(pictures.map(({ file }) => ({ file }))),
        placingText(pictures),
        '忠实实现创作者描述的题材、核心玩法、操作和其中提到的每个系统，做成一局能从开始玩到结束的小而完整的游戏；描述点名某类游戏或某款游戏时，做出这类游戏应有的系统（规模可以小），不要换成别的玩法，也不要另外叠加描述没有要求的机制（适合的玩法基因写进 genes，由创作者决定是否加入）。title 用创作者的语言给这款游戏起一个贴切的名字，不超过 12 个字。然后直接输出完整可玩的白鹭 ' +
          projectEngineVersion() +
          ' 游戏工程 JSON（含 title, subtitle, controls, summary, gameMjs, tuning, tables, slots, genre, genes）。'
      ]
        .filter(Boolean)
        .join('\n\n');
      const knowledge = studioGuidance({
        brief,
        genre: creationGenres(brief)[0],
        mode: studioMode,
        animation: picked.animation,
        engineDir: projectEngineDir('')
      }).prototype.text;
      const contract = forEngine(gameContract(true)) + knowledge;
      written = await runAiAttempts({
        byok: this.byok,
        status,
        localClis: localClis.filter(cli => !studioPick.all.includes(cli)),
        cliTried: studioPick.all.length > 0,
        signedOut: this.signedOut,
        reportProgress: (phase, detail, extra) => this.reportProgress(progressId, phase, detail, extra),
        cliPrompt: `${contract}\n\n${fullUserPrompt}`,
        systemPrompt: contract,
        userPrompt: fullUserPrompt,
        attachments: pictures.map(picture => pictureAttachment(picture.path)).filter(Boolean),
        images: pictures.map(picture => picture.path),
        accept: parsed =>
          validateGeneratedMjs(parsed.gameMjs) ||
          dimensionProblem(parsed.gameMjs, picked.dimension) ||
          (Object.hasOwn(parsed, 'tables') && !validTables(parsed.tables)
            ? '返回的 tables 格式无效，请检查数据行和数值。'
            : null),
        engine: gameMjsEngineReview(picked.dimension, knowledge),
        cliLabel: name => `💻 正在由本机 ${name} 按你的描述编写游戏（可能需要几分钟）…`,
        llmLabel: name => `✍️ 正在请求主模型 (${name}) 按你的描述编写游戏…`
      }).finally(() => {
        uploads.dispose();
        fs.rmSync(folder, { recursive: true, force: true });
      });
      written.attempts = [...studioPick.skipped, ...studioAttempts, ...written.attempts];
      if (written.parsed) {
        spec = written.parsed;
        engineUsed = written.engineUsed;
      }
    }
    const aiNotice = [
      fallbackNotice(studio ? { parsed: spec, attempts: studioAttempts, engineUsed } : written),
      engineNotice(studio || written)
    ]
      .filter(Boolean)
      .join('\n\n');
    return { spec, studio, written, engineUsed, aiNotice, blind: Boolean((studio || written).blind) };
  }

  async createProjectFromSpark({ brief, attachments = [], choices = {}, guided = null }) {
    const picked = creatorChoices(choices, brief);
    this.reportProgress(null, 'memory', '🧠 正在看你以前定下的习惯和这次附的图…');
    this.memory.learnFromUserPrompt(brief);
    const memoryBrief = [
      this.memory.buildAgentMemoryBrief(null),
      lessonBrief(this.memory.getGeneNotebook(), creationGenres(brief)[0])
    ]
      .filter(Boolean)
      .join('\n');
    const status = this.byok.getPublicStatus();
    let offlineNotice = '';

    const made = await this.writeNewGame({ brief, attachments, picked, guided, memoryBrief });
    // A stopped build makes no game, not even from the offline templates.
    throwIfStopped();
    let spec = made.spec;
    let engineUsed = made.engineUsed || 'Wing 内置六流派离线模板';
    const { studio, written, aiNotice } = made;

    // 3. When an AI was chosen or tried and none wrote the game, the creator is told; no other game takes its place.
    if (!spec) refuseWithoutAi(written.attempts, '按你的描述生成游戏');

    // 4. With no AI at all, the offline genres keep Wing playable, and the reply says the game is not the one described.
    if (!spec) {
      this.reportProgress(null, 'synth', '📐 没有可用的 AI，正在用离线玩法模板生成可玩版本…');
      spec = synthesizeDeepPlayableFromSpark(brief, attachments, picked);
      if (status.preferredBrain !== 'builtin-synth') {
        const genre = OFFLINE_GENRE_NAMES[inferRichGameBlueprint(brief, attachments, picked).archetype] || '离线模板';
        offlineNotice =
          `⚠️ 这次没有可用的 AI：本机没有找到 Claude Code、Codex 等命令行工具，也没有配置模型 API 密钥，所以用的是离线模板。` +
          `离线模板只有六种固定玩法，这次套用的是「${genre}」，和你的描述不同。在「AI 模型中心」连接 AI 后，可以用同一句话重新生成。`;
      }
    }
    return this.mountGame({
      spec,
      studio,
      brief,
      attachments,
      picked,
      guided,
      engineUsed,
      notice: offlineNotice || aiNotice,
      offline: Boolean(offlineNotice),
      template: !made.spec,
      blind: made.blind
    });
  }

  /**
   * Makes a new game a project of the creator's: the studio folder an agent wrote it in (`studio`) is moved into place,
   * or a game written in one message (`spec`) becomes modules; then its `wing.project.json`, its slots with their
   * addresses under the project's id, tuning, tables, layout, the animation the creator picked, the living bible, the
   * first revision, its health and the reply. `adopted` is a studio folder taken up after its build was interrupted
   * (`adoptStudioFolder`), `template` a game of an offline template, which no AI wrote, and `blind` one of a model that
   * reads only words. Returns the project's description, with the notice the creator is given.
   */
  async mountGame({
    spec,
    studio = null,
    brief,
    attachments = [],
    picked,
    guided = null,
    engineUsed,
    notice: said = '',
    offline = false,
    template = false,
    blind = false,
    adopted = false
  }) {
    this.reportProgress(
      null,
      'mount',
      adopted ? '📦 正在把中断前做好的部分接管为项目…' : '🚀 静态契约校验通过，正在挂载至 60FPS 因果舞台…'
    );

    // A model may leave out the tuning; the project then starts with no sliders rather than an unreadable file.
    spec.tuning ??= { schemaVersion: 1, parameters: [], presets: [] };
    // The name the creator settled in a guided creation is the game's name.
    if (guided?.title) spec.title = guided.title;
    const projectId = slugifyId(spec.title, 'spark-game');
    const dir = path.join(this.getCreateRoot(), projectId);
    if (studio) {
      // The agent's folder becomes the game's; the stage stops playing it under its working name. A build Wing was ended
      // during may have an agent at work yet, which writes on into the folder it was given: the game is a copy.
      await moveFolder(studio.dir, dir, adopted ? { tries: 0 } : {});
      this.studioDirs.delete(studio.studioId);
    }
    fs.mkdirSync(path.join(dir, '.wing'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });

    // What the creator settled before the game was built. A build taken up after it was interrupted has it in its own
    // folder, where the music and the document are read back from.
    const settled = adopted ? { ...settledDesign(dir), ...guided } : guided;
    // It lies in the game's design folder, which nothing ships, as it was settled, whatever an agent did to its copy.
    const uploads = prepareEditPictures({ attachments });
    const given = referenceFiles(uploads.images, uploads.uses);
    try {
      writeDesignFiles(dir, [...given, ...(guided?.designFiles || [])]);
    } finally {
      uploads.dispose();
    }

    // The code decides what the game is: a 3D game calls wingPlay3d, and its slots are what its code uses them as.
    const code = studio ? spec.code : spec.gameMjs;
    const mode = String(code).includes('wingPlay3d') ? '3d' : '2d';
    const declared = studio
      ? studioSlots(dir, studio.studioId, projectId)
      : await drawnSlots(spec.slots, dir, projectId);
    const slots = reconcileSlots(declared, code, mode, spec.tables);
    const lead = mode === '2d' ? motionLead(slots, code, Boolean(picked.animation)) : undefined;
    // A guided creation's main character, drawn on a transparent background, stands as a 2D game's main character
    // unless an animation is to be made for it. An agent that wrote in its own folder copied it in itself, or drew the
    // character in motion from it; the slot it left empty had stood as a placeholder in the finished game.
    if (
      guided?.heroPicture &&
      mode === '2d' &&
      picked.animation !== 'bones' &&
      picked.animation !== 'spine' &&
      picked.animation !== 'frames'
    )
      giveHero(slots, lead, guided.heroPicture, dir, projectId, { kept: Boolean(studio) });
    // A picture they gave is put into the game only when they said that it belongs there: a screenshot of another game
    // had stood as the hero of every game made from one. An agent in its own folder copies those in itself.
    const art = studio ? (studio.art ?? picturesInArt(dir)) : placePictures(slots, lead, { dir, projectId, mode });
    giveTheme(slots, settled, dir, projectId);

    const projectMeta = {
      id: projectId,
      title: spec.title || '灵感新作',
      subtitle: spec.subtitle || brief.slice(0, 50),
      mode,
      // An orientation the creator picked decides the stage's shape over what the writer gave.
      aspect:
        picked.orientation === 'portrait'
          ? '9:16'
          : picked.orientation === 'landscape'
            ? '16:9'
            : spec.aspect || '16:9',
      width: picked.orientation === 'portrait' ? 450 : picked.orientation === 'landscape' ? 960 : spec.width || 960,
      height: picked.orientation === 'portrait' ? 800 : picked.orientation === 'landscape' ? 540 : spec.height || 540,
      genre: 'custom-spark',
      ...(picked.egs ? { egs: true } : {}),
      // The kind of game, and the gameplay genes the writer found fitting: the workbench offers them to the creator.
      gameGenre: genreId(spec.genre) || creationGenres(brief)[0] || '',
      genes: readGeneChoice(spec.genes),
      brief,
      controls: spec.controls || '方向键 / WASD 或触屏操作',
      engineVersion: projectEngineVersion(),
      synthesizedBy: engineUsed,
      ...(studio ? { playtestRounds: studio.rounds } : {}),
      // The agent's plan: the systems of the game and its milestones, built or still to come.
      ...(planRecord(studio) ? { plan: planRecord(studio) } : {}),
      // How much the creator asked to be built at first; a game made anew is built the same way.
      build: picked.build,
      // The skeleton of Wing's that the game was built on.
      ...(studio?.skeleton ? { skeleton: studio.skeleton } : {}),
      revision: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    // The game's own content tables; Wing adds none of its own.
    const tables = spec.tables && typeof spec.tables === 'object' && !Array.isArray(spec.tables) ? spec.tables : {};

    writeJsonAtomic(path.join(dir, 'wing.project.json'), projectMeta);
    writeJsonAtomic(path.join(dir, 'tuning.json'), spec.tuning);
    writeJsonAtomic(path.join(dir, 'tables.json'), tables);
    writeJsonAtomic(path.join(dir, 'layout.json'), { overrides: {}, props: [] });
    // Auto can bind one local lead. It never opts into the optional Spine
    // runtime, changes a running rig or replaces an approved reference.
    // A character the creator drew or gave is theirs to have animated; the screen they chose says nothing of one.
    const theirs = (guided?.designFiles || []).some(({ name }) => /^(?:hero|subject|asset|reference)\b/.test(name));
    const automatic =
      !picked.animation && !adopted && !guided?.heroPicture && !theirs && !given.length && autoBones(lead, brief);
    const animation = picked.animation ?? (automatic ? 'bones' : undefined);
    let animationNotice = '',
      animationLine = '';
    if (['bones', 'spine', 'frames'].includes(animation) && mode === '2d') {
      const hero = lead;
      if (!hero) {
        animationNotice = '没有找到通过 wing.slot2d 使用的主角槽位，已保留原有美术。';
      } else if (/\.(?:bones|spine|sheet)\.json(?:[?#]|$)/i.test(hero.url ?? hero.file ?? '')) {
        if (
          !String(hero.url ?? hero.file)
            .toLowerCase()
            .includes('.' + (animation === 'frames' ? 'sheet' : animation) + '.json')
        )
          animationNotice = '主角已有动作资产，已保留原作。可在复古模式检查或更换。';
      } else {
        const spine = animation === 'spine';
        const bones = animation === 'bones';
        this.reportProgress(
          null,
          'animate',
          bones
            ? `正在为「${hero.label}」生成白鹭龙骨动画…`
            : spine
              ? `🦴 正在为「${hero.label}」生成 Spine 骨骼动画…`
              : `🎬 正在为「${hero.label}」生成四态序列帧…`
        );
        try {
          const prompt = hero.prompt || hero.label || hero.id;
          if (bones || spine) {
            const options = {
              projectId,
              projectDir: dir,
              slotId: hero.id,
              prompt,
              byok: automatic ? null : this.byok,
              actions: characterActions(hero, brief)
            };
            const rig = spine
              ? await generateAgentSpineCharacter(options)
              : (automatic && (hero.url || hero.file)) || /\.png$/i.test(hero.url ?? '')
                ? await bindPortrait(options, hero.url)
                : await generateAgentBonesCharacter(options);
            if (automatic) {
              const source = hero.url ? '已按本地原画绑定' : '已生成可替换的示例人形';
              animationLine =
                '- **主角动作** 根据角色需求自动选择白鹭龙骨。' +
                source +
                '，动作包括 ' +
                rig.animations.join('、') +
                '。请在试玩中检查触地和动作衔接。';
            }
            Object.assign(hero, {
              kind: 'spine2d',
              url: rig.url,
              previewUrl: rig.previewUrl,
              animated: true,
              lastProvider: rig.provider,
              spineMeta: {
                animations: rig.animations,
                boneCount: rig.boneCount,
                generator: 'motionforge',
                runtime: rig.runtime,
                preview: rig.motionforgePreview
              }
            });
          } else {
            const sheet = await this.byok.generateAnimatedSheet({
              slotId: hero.id,
              label: hero.label,
              prompt,
              projectDir: dir
            });
            Object.assign(hero, {
              url: sheet.url,
              previewUrl: sheet.previewUrl ?? null,
              animated: true,
              lastProvider: sheet.provider
            });
          }
        } catch (error) {
          animationNotice = `⚠️ 「${hero.label}」的动画没有生成：${error?.message || error}。可以稍后在「美术与音效」里重新生成。`;
        }
      }
    }
    writeJsonAtomic(path.join(dir, 'slots.json'), { slots });
    // An agent that wrote in its own folder left the modules and the entry; a game in one message becomes modules here.
    if (!studio) {
      writeFileDurable(path.join(dir, 'game.mjs'), spec.gameMjs, { keepPrevious: false });
      upgradeProjectToModularTs(dir, projectMeta);
    }

    const record = planRecord(studio);
    const doc = withoutPictures(settled?.doc || '');
    const facts = [
      `- **原始灵感**：${brief}`,
      ...madeFacts({ dir, controls: projectMeta.controls, record, engineUsed })
    ];
    this.memory.saveBible(
      projectId,
      `# 《${projectMeta.title}》作品活体设定集\n\n${doc ? `${doc}\n\n---\n\n` : ''}${facts.join('\n')}\n`
    );
    this.memory.saveRevisionSnapshot(projectId, {
      revision: 1,
      summary: '由初始灵感写成的首玩版本',
      code: bundleModularTsProject(dir),
      tuning: spec.tuning
    });
    const notice = [said, animationNotice].filter(Boolean).join('\n\n');
    // What a writer in its own folder went through: the playtests Wing ran and showed it, then what the last one saw,
    // a check of the agent's last change when it made one after the pictures.
    const played = (studio?.playtests || []).filter(round => !round.skipped);
    const playtested = studio?.playtests?.length
      ? studio.playtests.at(-1).skipped
        ? `- **试玩检查**：当前版本待复测（${studio.playtests.at(-1).skipped}）`
        : [
            `- **试玩检查**：在浏览器里试玩并截图 ${played.filter(round => !round.checkOnly).length} 轮，截图交给 AI 对照修改${played.at(-1)?.checkOnly ? '；AI 改完后，Wing 又试玩了改后的版本' : ''}`,
            selfPlayLine(played.at(-1))
          ]
            .filter(Boolean)
            .join('\n')
      : '';
    // A 3D game's models stay what the code built until the creator asks a 3D service for better ones, or lets one
    // make them unasked.
    const filling = this.byok.modelFillingProvider?.();
    const modelsLine =
      mode === '3d'
        ? modelSlotsLine(slots, filling || this.byok.pick3dProvider?.() || this.byok.modelCliChoice?.(), {
            automatic: Boolean(filling)
          })
        : '';
    // A character's lines wait for a voice service; without one, the game shows them as text.
    const voicesLine = voiceLinesLine(slots, this.byok.voiceProvider?.());
    // What the build found is kept with the game, for its health to show after this reply has scrolled away.
    if (studio) recordBuild(dir, { kind: 'create', engineUsed, outcome: studio });
    this.memory.appendChatMessage(projectId, { role: 'user', text: brief });
    this.memory.appendChatMessage(projectId, {
      role: 'assistant',
      text: [
        notice,
        [
          spec.summary || '首玩版本已生成。',
          '',
          // What the creator does next comes first, then what they may want otherwise.
          ...[
            `- **操作**：${projectMeta.controls}`,
            trialLine(record),
            // Of what a creator read on the page before the game was built, the plan says only what it took another way.
            ...decidedLines(record),
            ...planLines(record),
            blind ? unseenLine(dir) : '',
            // A writer that answered in one message was shown the pictures and could put none of them in.
            !studio && !blind && given.some(({ name }) => !name.startsWith('asset-'))
              ? template
                ? '- **你附的图**：离线模板不看图，图留在工程里，换 AI 重新生成时会用到'
                : '- **你附的图**：AI 看着它们写的，没有直接放进游戏。想让哪张当主角，在「美术与音效」里给主角点「本地上传」换上它'
              : '',
            ...artLines(art, slots),
            modelsLine,
            animationLine,
            voicesLine
          ].filter(Boolean)
        ].join('\n'),
        // What Wing saw of the game.
        [
          playtested,
          heroesLine(studio?.heroes),
          reviewLine(studio?.review) || uncheckedLine(studio?.unchecked),
          testsLine(studio?.tests),
          balanceLine(studio?.tests),
          studio?.plan ? lengthLine(studio.plan, studio.tests, { whole: Boolean(studio.complete) }) : '',
          lazyLine(
            (studio?.plan?.milestones || []).filter(({ title }) =>
              studio.milestones?.some(milestone => milestone?.done && milestone.title === title)
            ),
            studio?.tests
          ),
          ...keptLines(studio?.kept),
          consistencyLine(studio?.consistency),
          readinessLine(studio?.readiness, { complete: Boolean(studio?.complete) }),
          studio?.complete ? releaseLine(dir) : ''
        ]
          .filter(Boolean)
          .join('\n'),
        // How it was made, for whoever looks for it.
        [
          ...planFacts(record),
          designLine(studio?.design, record),
          studio
            ? studioProjectLine(listSourceModules(dir).length, slots)
            : '- **模块化工程**：已自动生成 `src/{scenes,entities,ui,systems}/*.ts` + `types/egret7-wing.d.ts`',
          `- **驱动内核**：${engineUsed}`,
          workedLine(studio?.worked)
        ]
          .filter(Boolean)
          .join('\n')
      ]
        .filter(Boolean)
        .join('\n\n'),
      meta: {
        engineUsed,
        revision: 1,
        isModularTs: true,
        offline,
        ...(adopted ? { adopted: true } : {}),
        // The build that made the game, whose film the reply offers to replay.
        ...(currentBuild() ? { buildId: currentBuild().id } : {})
      }
    });

    return { ...projectMeta, isModularTs: true, ...(notice ? { notice } : {}) };
  }

  /**
   * Takes up the studio folder of a new game's build that did not finish (Wing was closed, or the build stalled or
   * failed), as recorded by its `checkpoint`: what the agent wrote is read from the folder, the plan with the milestones
   * built marked done, and the folder becomes a project through `mountGame`, as a finished build's does. A folder
   * without a plan is not taken. Returns the project's description.
   */
  async adoptStudioFolder(checkpoint) {
    const dir = checkpoint?.dir;
    // A hero's model that was being changed when Wing was closed is put back as it was.
    if (dir) {
      putBackOpenRound(dir, checkpoint.heroRound, () => {
        noteCheckpoint({ heroRound: null }, { required: true, earlier: checkpoint });
        checkpoint.heroRound = null;
      });
    }
    // The plan as Wing last held it: a milestone cut off in its middle may have left another.
    if (dir && checkpoint.plan) {
      holdPlan(dir, checkpoint.plan, { step: checkpoint.building || '', done: checkpoint.built || [] });
    }
    const plan = dir ? readStudioPlan(dir) : null;
    if (!plan)
      throw new WingAiError('BUILD_NOT_RESUMABLE', '这次制作的工作文件夹已经不在，或者还没有计划，无法接着做', []);
    const picked = creatorChoices(checkpoint.choices || {}, checkpoint.brief);
    // A file of the game that cannot be read is put by, and whoever builds the next step puts it right from there.
    const broken = putByUnreadable(dir);
    const read = readStudioResult(dir);
    const mode = checkpoint.mode === '3d' ? '3d' : '2d';
    const own = name => readJsonOr(path.join(dir, name));
    // A build stopped before the game was written still has its skeleton, which runs: it is taken with its plan, and
    // with the tables, the sliders and the slots its folder has.
    const spec = read.spec ?? {
      title:
        String(checkpoint.brief || '')
          .trim()
          .slice(0, 12) || '未完成的游戏',
      subtitle: '',
      controls: '',
      summary: '',
      genre: '',
      genes: [],
      tuning: Array.isArray(own('tuning.json')?.parameters)
        ? own('tuning.json')
        : { schemaVersion: 1, parameters: [], presets: [] },
      tables: own('tables.json') ?? {},
      slots: own('slots.json')?.slots ?? [],
      code: bundleModularTsProject(dir),
      mode
    };
    const built = new Set(checkpoint.built || []);
    // What needs no AI is checked, before the creator is told of a game that nobody has looked at.
    this.reportProgress(null, 'check', '🔎 正在检查接管的部分：引擎接口和规则测试…');
    const engine = await checkProjectEngineUse(dir);
    const tests = await runGameTests(dir);
    throwIfStopped();
    const studio = {
      dir,
      studioId: checkpoint.studioId || path.basename(dir),
      spec,
      plan,
      // One the build did not come to is not one it failed.
      milestones: plan.milestones.map(({ title }) =>
        built.has(title)
          ? { title, done: true }
          : title === checkpoint.building
            ? { title, done: false, error: '做到一半中断了' }
            : null
      ),
      complete: plan.milestones.every(({ title }) => built.has(title)),
      engineProblems: engine.problems,
      engineChecked: engine.checked,
      tests,
      rounds: 0,
      playtests: [],
      answers: [],
      skeleton: checkpoint.skeleton || null,
      engineUsed: checkpoint.engineUsed || ''
    };
    // The task files and the studio folder go, as when a build finishes; the journal stays with the game.
    finishStudioWorkspace(dir);
    this.studioDirs.set(studio.studioId, dir);
    const looked = [engine.checked && '查过引擎接口', tests.files.length && '跑过规则测试'].filter(Boolean).join('、');
    const notice = [
      `ℹ️ 这款游戏的制作中途中断了，Wing 接管了工作文件夹里已经做好的部分（计划的 ${plan.milestones.length} 步里完成了 ${plan.milestones.filter(({ title }) => built.has(title)).length} 步）。`,
      `这部分${looked ? `只${looked}，` : ''}没有试玩，也没有请评审看过。`,
      mode === '3d' && heroRounds(this.byok?.loadRawConfig?.()) ? '接管时没有额外打磨主角模型。' : '',
      broken.length
        ? `${broken.join('、')} 中断时写坏了，读不出来，先空着；写坏的原文留在工程的 ${UNREAD_DIR} 里，搭下一步时 AI 会照着补回来。`
        : ''
    ].join('');
    return this.mountGame({
      spec,
      studio,
      brief: String(checkpoint.brief || ''),
      picked,
      guided: checkpoint.settled || null,
      engineUsed: checkpoint.engineUsed || 'AI',
      notice: [notice, engineNotice(studio)].filter(Boolean).join('\n\n'),
      adopted: true
    });
  }

  /**
   * Takes up a new game's build that did not finish (`adoptStudioFolder`), then builds on, as 继续搭建 does, the
   * milestones the build was to build (`checkpoint.through`: the core, or the whole game) that are not built yet, one
   * edit each. The game is the creator's from the moment it is taken up (`onAdopted`), whatever becomes of the steps
   * after: one that is not built ends the run, and the game keeps what was built. Returns the project.
   */
  async resumeStudioBuild(checkpoint, { onAdopted = async () => {} } = {}) {
    const adopted = await this.adoptStudioFolder(checkpoint);
    setBuildProject(adopted.id, adopted.title);
    await onAdopted(adopted);
    const through = Number.isFinite(checkpoint.through)
      ? checkpoint.through
      : creatorChoices(checkpoint.choices || {}).build === 'whole'
        ? Infinity
        : 1;
    let project = adopted;
    let last = null;
    for (;;) {
      throwIfStopped();
      const next = nextMilestone(project.plan);
      if (next < 0 || next >= through) break;
      const out = await this.iterateProject({ projectId: adopted.id, prompt: '继续搭建', milestone: next }).catch(
        error => {
          if (error instanceof BuildStopped || !(error instanceof Error)) throw error;
          const done = project.plan.milestones.filter(step => step.done).length;
          error.message = `游戏已经建好${done ? `，做好了前 ${done} 步` : ''}。${error.message}`;
          throw error;
        }
      );
      last = out;
      project = out.project;
      // A milestone the edit did not build is not asked for again in this run.
      if (!project.plan?.milestones?.[next]?.done) break;
    }
    return { project: { ...project, isModularTs: true }, adopted, ...(last ? { lastEdit: last } : {}) };
  }

  /**
   * Reads what `request`, one of the director's desk, asks for on the game's roadmap (`stepAsked`), and puts it there:
   * the step to build, as its card does for「继续搭建」, or the edit it comes to when that step is built. When there is
   * nothing to build, or nobody to build it, the creator is told so in the game's chat, and nothing is changed: resolves
   * with what an edit does, `answered`. Null for a request to go on with, which is read once (`stepRead`).
   */
  askStep(request) {
    if (request.stepRead) return null;
    request.stepRead = true;
    const { projectId, prompt, milestone = null, words = '', marks, selectedEntity, attachments } = request;
    const dir = this.resolveDir(projectId);
    const project = readJsonOr(path.join(dir, 'wing.project.json'), {});
    const more = Boolean(marks || selectedEntity || attachments?.length);
    const found = stepAsked(project.plan, { prompt, milestone, words, more });
    if (found.prompt !== undefined) Object.assign(request, { prompt: found.prompt, words: '', milestone: null });
    else if (found.milestone !== undefined) Object.assign(request, found);
    const nobody =
      found.milestone !== undefined && this.byok.getPublicStatus().preferredBrain === 'builtin-synth'
        ? '搭建步骤要由 AI 来写代码，现在用的是内置模式，只能调手感，所以这次没有动游戏。请在「AI 模型中心」换成 Codex、Claude Code 或一个模型，再点「搭建这一步」。'
        : '';
    const answer = found.answer || nobody;
    if (!answer) return null;
    this.memory.appendChatMessage(projectId, { role: 'user', text: [prompt, words].filter(Boolean).join('\n') });
    return {
      project,
      tuning: readJsonOr(path.join(dir, 'tuning.json'), {}),
      assistantMessage: this.memory.appendChatMessage(projectId, { role: 'assistant', text: answer }),
      protectedKeys: [],
      learnedTraits: [],
      patchedFiles: [],
      engineUsed: '',
      answered: true
    };
  }

  /**
   * Changes a game as the creator asks. `marks` are what the creator drew on the paused stage (`readCanvasMarks`):
   * the AI is shown the marked frame and told what each pin says. The picture, and each picture the creator attached,
   * reach a local agent as files that are removed once the edit is written. A request such as「重新生成这个游戏」, with
   * nothing marked, picked or attached, makes the game anew (`regenerateProject`).
   */
  async iterateProject(asked) {
    const told = asked.geneTrial ? null : this.askStep(asked);
    if (told) return told;
    const { attachments = [], marks = null, ...request } = asked;
    const again = !request.geneTrial && regenerationOf({ ...request, marks, attachments });
    if (again) return this.regenerateProject({ projectId: request.projectId, prompt: request.prompt, ...again });
    const pictures = prepareEditPictures({ marks, attachments });
    try {
      return await this.writeEdit({
        ...request,
        marks,
        attachments: pictures.attachments,
        images: pictures.images,
        uses: pictures.uses
      });
    } finally {
      pictures.dispose();
    }
  }

  /**
   * Writes an edit. With `milestone`, the index of a milestone of the game's plan not yet built, the request is that
   * milestone as the plan describes it (`milestoneEditRequest`) with what the creator says of it (`words`), and the
   * plan records it as built once written.
   */
  async writeEdit({
    projectId,
    geneTrial = false,
    prompt,
    selectedEntity = null,
    attachments = [],
    images = [],
    uses = [],
    sparkId = null,
    marks = null,
    milestone = null,
    words = ''
  }) {
    const dir = this.resolveDir(projectId);
    const isModular = fs.existsSync(path.join(dir, 'src', 'main.ts'));

    this.reportProgress(projectId, 'memory', '🧠 正在看这个游戏定下的内容、最近的修改和你锁定的手感…');
    const identity = projectKey({ id: projectId, dir });
    let verifyPatch;
    const verify = () => {
      if (projectKey({ id: projectId, dir: this.resolveDir(projectId) }) !== identity)
        throw Object.assign(new Error('工作区已切换，未提交候选。'), { code: 'PROJECT_CONFLICT', status: 409 });
      // Before any file of it goes back: another agent, over MCP, may have written the game anew since.
      if ((JSON.parse(projectBytes(dir, 'wing.project.json')).revision || 1) !== baseline)
        throw Object.assign(new Error('制作期间游戏换到了别的版本，未提交候选。'), {
          code: 'PROJECT_CONFLICT',
          status: 409
        });
      verifyPatch?.();
    };
    const initial = readProject(dir, () => ({
      meta: projectBytes(dir, 'wing.project.json'),
      tuning: projectBytes(dir, 'tuning.json'),
      code: projectBytes(dir, 'game.mjs'),
      bundled: isModular ? bundleModularTsProject(dir) : null
    }));
    const project = JSON.parse(initial.meta);
    if (project.plan) project.plan = titledPlan(project.plan);
    const currentTuning = JSON.parse(initial.tuning);
    const currentCode = initial.bundled ?? initial.code.toString('utf8');

    // A milestone of the game's plan is asked for as the plan describes it, from plan.json when the game has it.
    const step = Number.isInteger(milestone) ? project.plan?.milestones?.[milestone] : null;
    const building = step && !step.done ? { ...step, number: milestone + 1 } : null;
    // What the AI is asked: the milestone, the creator's words, then what the marks on the stage say. A writer that
    // answers with patches is asked for less of a milestone (`milestoneEditRequest`), and what looks the guides and the
    // modules up by words is given the few that say what it is about.
    let stepRequest = '';
    let patchRequest = '';
    let topic = '';
    if (building) {
      const read = readStudioPlan(dir);
      const at = read ? read.milestones.findIndex(entry => entry.title === step.title) : -1;
      const plan = at >= 0 ? read : { ...project.plan, systems: project.plan.systems || [] };
      const index = at >= 0 ? at : milestone;
      const open = openProblems(readHealthRecord(dir));
      stepRequest = milestoneEditRequest(plan, index, { dir, open });
      patchRequest = milestoneEditRequest(plan, index, { dir, open, patch: true });
      topic = [stepTopic(plan.milestones[index]), words].filter(Boolean).join('\n');
    }
    const said = building ? words : prompt;
    const asked = [
      building && said
        ? `The creator played what is built and says this. Where the card says otherwise, it is what counts: ${said}`
        : said,
      markedPrompt(marks)
    ];
    const instruction = [stepRequest, ...asked].filter(Boolean).join('\n\n');
    const patchInstruction = [patchRequest, ...asked].filter(Boolean).join('\n\n');
    const notes = markNotes(marks);
    // Generated suggestions do not describe the creator’s enduring preferences.
    const learnedTraits = geneTrial ? [] : this.memory.learnFromUserPrompt([said, ...notes].filter(Boolean).join('\n'));
    const memoryBrief = this.memory.buildAgentMemoryBrief(projectId);

    const existingRevs = this.memory.getRevisions(projectId);
    // Imported projects may be missing just the current entry. Preserve any
    // original snapshot already recorded under this revision.
    const baseline = project.revision || 1;
    if (!existingRevs.some(row => row.revision === baseline)) {
      this.memory.saveRevisionSnapshot(projectId, {
        revision: baseline,
        summary: existingRevs.length ? '编辑前的版本' : '初始基线版本',
        code: currentCode,
        tuning: currentTuning
      });
    }

    let result = null;
    let patchedFiles = [];
    const staged = Object.create(null);
    let stagedSources;
    let tuningBase = initial.tuning;
    // What the creator changed while the AI worked and the AI changed too, which is as they have it.
    let yours = [];
    let engineUsed = isModular ? 'Wing 模块化局部 Diff 补丁引擎' : 'Wing 实时因果增量引擎';
    const status = this.byok.getPublicStatus();
    const localClis = this.byok.resolveLocalClis();
    let aiNotice = '';
    // Whether a model that reads only words answered in one message; one in its own folder says so in its reply.
    let blind = false;
    // The pictures the creator settled the game with, for a writer that is shown them and cannot open its folder.
    const settledPictures = building
      ? picturesShown(dir, SETTLED_PICTURES).filter(({ file }) => PICTURE_TYPES[path.extname(file).toLowerCase()])
      : [];
    const shown = {
      images: [...images, ...settledPictures.map(picture => picture.path)],
      attachments: [...attachments, ...settledPictures.map(picture => pictureAttachment(picture.path)).filter(Boolean)]
    };
    const picturesTold = attachedPicturesText([
      ...images.map((file, at) => ({ file: path.basename(file), use: uses[at] })),
      ...settledPictures.map(({ file }) => ({ file }))
    ]);

    // 1. Codex and Claude Code change a copy of a modular game as developers do, and see it played.
    const studioPick = isModular ? this.studioClis(status, localClis) : { all: [], clis: [], skipped: [] };
    const studioAttempts = [];
    let studioEdit = null;
    const work = building ? `搭建第 ${building.number} 步「${building.title}」` : '按你的要求修改游戏';
    // A step written in patches is told what its way of writing leaves unchecked.
    const unchecked = uncheckedLine('patch', {
      off:
        isModular &&
        (this.byok.loadRawConfig?.() || {}).studio === false &&
        localClis.some(cli => STUDIO_AGENTS.includes(cli.id))
    });
    /** Keeps what the writers that answer in one message were asked for a step none of them wrote. */
    const keepAsked = attempts => {
      if (!building || !attempts.length) return;
      writeStepRecord(dir, {
        number: building.number,
        title: building.title,
        milestone: milestoneOf(dir, building),
        writer: attempts.at(-1).name,
        prompt: patchInstruction,
        ok: false,
        error: attempts.map(attempt => `${attempt.name}：${attempt.detail}`).join('；')
      });
    };
    const agentIntent = {};
    const request = [
      instruction,
      selectedEntity
        ? `创作者在暂停的舞台上点选了「${selectedEntity.label || selectedEntity.id}」：${JSON.stringify(selectedEntity)}`
        : ''
    ]
      .filter(Boolean)
      .join('\n\n');
    for (const cli of studioPick.clis) {
      const outcome = await this.editInStudio({
        agentIntent,
        verify,
        cli,
        projectId,
        dir,
        project,
        request,
        topic,
        images,
        memoryBrief,
        pinned: this.memory.getPins(projectId).map(pin => pin.key),
        step: building
      });
      if (outcome.ok) {
        studioEdit = outcome;
        break;
      }
      if (outcome.stopped) throw new BuildStopped();
      if (outcome.signedOut) this.signedOut.add(cli);
      studioAttempts.push({
        name: cli.name,
        ran: true,
        detail: outcome.error,
        ...(outcome.signedOut ? { signedOut: true } : {})
      });
    }

    if (studioEdit) {
      const code = bundleModularTsProject(dir);
      // A last milestone that was there before changes nothing, and the whole game is checked all the same.
      if (!studioEdit.unchanged || studioEdit.tests) {
        recordBuild(dir, { kind: 'edit', engineUsed: studioEdit.engineUsed, outcome: studioEdit });
      }
      let tuning = currentTuning;
      try {
        tuningBase = projectBytes(dir, 'tuning.json');
        tuning = JSON.parse(tuningBase);
      } catch {}
      patchedFiles = studioEdit.changed;
      yours = studioEdit.yours || [];
      result = {
        summary: studioEditReply({ ...studioEdit, slots: readJsonOr(path.join(dir, 'slots.json'))?.slots }),
        revisionSummary: studioEdit.answers?.[0],
        tuning,
        gameMjs: code,
        keepBridge: true,
        unchanged: Boolean(studioEdit.unchanged),
        // An earlier milestone had brought all of this one: nothing changed, and it is built.
        already: Boolean(studioEdit.already)
      };
      engineUsed = studioEdit.engineUsed;
      aiNotice = [fallbackNotice({ parsed: true, attempts: studioAttempts, engineUsed }), engineNotice(studioEdit)]
        .filter(Boolean)
        .join('\n\n');
    } else if (isModular) {
      // === MODULAR TYPESCRIPT SURGICAL DIFF PATCH PIPELINE (P0-2) ===
      // Repair attempts can run for minutes. Never write candidate patches into the running game.
      using trial = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'wing-patch-'));
      const sandbox = trial.path;
      const imports = new Map();
      const before = readProject(dir, () => collectModularSrcFiles(dir, {}, imports));
      if (!before) throw Object.assign(new Error('脚本入口已更改。'), { status: 409, code: 'PROJECT_CONFLICT' });
      for (const [name, content] of Object.entries({
        ...before,
        'wing.project.json': initial.meta,
        'game.mjs': initial.code,
        'tuning.json': initial.tuning
      })) {
        const file = path.join(sandbox, name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, content, { flag: 'wx' });
      }
      const retrieved = retrieveRelevantModules(sandbox, topic || instruction, selectedEntity || pinnedEntity(marks));
      this.reportProgress(
        projectId,
        'retrieve',
        `🔍 已从多文件模块树定位 ${retrieved.selectedFiles.map(f => f.path).join(', ')}（跳过无关模块）…`
      );
      const modularPrompt = [
        memoryBrief,
        `当前工程：《${project.title}》(模块化 TypeScript 架构)`,
        `工程模块目录树：\n${retrieved.treeSummary}`,
        selectedEntity ? `用户在舞台点选对象：${JSON.stringify(selectedEntity)}` : '',
        `检索命中的相关模块源码：\n` +
          retrieved.selectedFiles.map(f => `### ${f.path}\n\`\`\`ts\n${f.content}\n\`\`\``).join('\n\n'),
        `当前 tuning.json：\n${JSON.stringify(currentTuning, null, 2)}`,
        picturesTold,
        `用户迭代指令：\n${patchInstruction}`
      ]
        .filter(Boolean)
        .join('\n\n');

      // An edit answers for what it changes: problems the project had before it are not its to repair.
      const knowledge = editGuide(dir, project, topic || instruction);
      const engineBefore = new Set((await checkProjectEngineUse(sandbox)).problems.map(engineProblemKey));
      const written = await runAiAttempts({
        byok: this.byok,
        status,
        localClis: localClis.filter(cli => !studioPick.all.includes(cli)),
        cliTried: studioPick.all.length > 0,
        signedOut: this.signedOut,
        reportProgress: (phase, detail, extra) => this.reportProgress(projectId, phase, detail, extra),
        cliPrompt: `${forEngine(MODULAR_PATCH_CONTRACT, dir)}${knowledge}\n\n${modularPrompt}`,
        cwd: sandbox,
        systemPrompt: forEngine(MODULAR_PATCH_CONTRACT, dir) + knowledge,
        userPrompt: modularPrompt,
        ...shown,
        accept: parsed => {
          if (!parsed?.patches?.length) return '没有返回模块补丁';
          const pOut = applySurgicalPatches(sandbox, parsed.patches);
          if (!pOut.ok) return '补丁没能应用到模块上：' + (pOut.error || '内容不匹配');
          patchedFiles = pOut.patchedFiles;
          return null;
        },
        engine: {
          review: async () => {
            const checked = await checkProjectEngineUse(sandbox);
            return {
              ...checked,
              problems: checked.problems.filter(found => !engineBefore.has(engineProblemKey(found)))
            };
          },
          prompt: problems =>
            [
              ENGINE_REPAIR_CONTRACT +
                ' Answer with ONLY one ```json block: { "patches": [ { "file": "src/…", "search": "exact existing text of that file", "replace": "the corrected text" } ] }.' +
                knowledge,
              `PROBLEMS:\n${describeEngineProblems(problems)}`,
              ...[...new Set(problems.map(found => found.file))]
                .filter(file => !snapshotDependency(file))
                .map(file => {
                  let content = '';
                  try {
                    content = fs.readFileSync(path.join(sandbox, file), 'utf8');
                  } catch {}
                  return `### ${file}\n\`\`\`ts\n${content}\n\`\`\``;
                })
            ].join('\n\n'),
          apply: (fix, parsed) => {
            if (!fix?.patches?.length) return null;
            const fixed = applySurgicalPatches(sandbox, fix.patches);
            if (!fixed.ok) return null;
            patchedFiles = [...patchedFiles, ...(fixed.patchedFiles || [])];
            return parsed;
          }
        },
        cliLabel: name => `💻 正在通过本机 ${name} 生成局部模块 Diff 补丁…`,
        llmLabel: name => `✍️ 正在请求主模型 (${name}) 输出局部 Search-Replace 补丁…`
      });
      written.attempts = [...studioPick.skipped, ...studioAttempts, ...written.attempts];
      if (written.parsed) {
        // What the writer says is followed by what Wing did with its answer, which the writer cannot see.
        const files = [...new Set(patchedFiles.map(f => f.file))];
        result = {
          summary: [
            written.parsed.summary || `已局部热更新 ${files.join(', ')}`,
            `Wing 已把补丁写进 ${files.length} 个模块（见下方）${written.engineChecked ? '，并按白鹭引擎 7 的类型声明检查过' : ''}${
              // Of a milestone, the reply says what was not checked in a line of its own (`uncheckedLine`).
              building ? '' : '；这种修改方式不会在浏览器里试玩'
            }。`
          ].join('\n\n'),
          revisionSummary: written.parsed.summary,
          tuning: written.parsed.tuning || currentTuning,
          keepBridge: true
        };
        engineUsed = `${written.engineUsed} (局部 Diff 补丁)`;
        blind = Boolean(written.blind);
        aiNotice = [fallbackNotice(written), engineNotice(written)].filter(Boolean).join('\n\n');
      } else {
        // A change the creator stopped is not applied, not even the built-in one.
        throwIfStopped();
        keepAsked(written.attempts);
        refuseWithoutAi(written.attempts, work);
        // A step of the roadmap is code to write: a number moved in its place had been told as the change made.
        if (building) {
          throw new WingAiError(
            'AI_UNAVAILABLE',
            '搭建这一步要由 AI 完成，现在没有可用的 AI。请在「AI 模型中心」连接 Codex、Claude Code 或模型 API 后再试。',
            []
          );
        }
        if (geneTrial)
          throw new WingAiError('AI_UNAVAILABLE', '试做玩法需要连接能改写代码的 Agent。可先复制试做说明。', []);
        this.reportProgress(projectId, 'surgical', '⚡ 没有可用的 AI，正在应用内置的参数调整…');
        const modOut = applyBuiltinModularSurgicalEdit({
          projectDir: sandbox,
          project,
          tuning: currentTuning,
          prompt: instruction,
          selectedEntity
        });
        patchedFiles = modOut.patchedFiles || [];
        result = {
          summary: modOut.summary,
          tuning: modOut.tuning,
          gameMjs: modOut.bundledCode,
          keepBridge: true,
          offline: true
        };
      }
      const files = Object.create(null);
      for (const { file } of patchedFiles) {
        if (!Object.hasOwn(before, file) || snapshotDependency(file))
          throw Object.assign(new Error('补丁文件不在模块清单内。'), { status: 409, code: 'PROJECT_CONFLICT' });
        const after = projectBytes(sandbox, file);
        staged[file] = { before: before[file], after };
        files[file] = after.toString('utf8');
      }
      // The sandbox holds the old dependencies. Resolve the patched imports against
      // the project and use that same candidate for both the bundle and history.
      const collect = () => collectModularSrcFiles(dir, files, imports);
      stagedSources = readProject(dir, collect);
      verifyPatch = () => {
        if (!stagedSources || !isDeepStrictEqual(stagedSources, collect()))
          throw Object.assign(new Error('制作期间工程源码或依赖已变更，未提交候选。'), {
            status: 409,
            code: 'PROJECT_CONFLICT'
          });
      };
      if (stagedSources) result.gameMjs = candidateCode(dir, stagedSources, files);
    } else {
      // === LEGACY SINGLE-FILE `game.mjs` PIPELINE ===
      const editPrompt = [
        memoryBrief,
        `当前工程：《${project.title}》(mode=${project.mode}, width=${project.width}, height=${project.height})`,
        selectedEntity ? `用户在暂停的舞台上点选的目标对象：${JSON.stringify(selectedEntity)}` : '',
        `当前 tuning.json：\n${JSON.stringify(currentTuning, null, 2)}`,
        `当前 game.mjs：\n\`\`\`js\n${currentCode}\n\`\`\``,
        picturesTold,
        `用户的修改与升维指令：\n${patchInstruction}`,
        '只做用户要求的修改，不要顺手加入没有要求的机制；在不破坏已有核心循环与所有 @pinned 锁定参数的前提下完成修改，返回完整 JSON（包含 summary, gameMjs, tuning）。'
      ]
        .filter(Boolean)
        .join('\n\n');

      const knowledge = editGuide(dir, project, topic || instruction);
      const engineBefore = (await checkGameEngineUse(currentCode, { title: project.title, mode: project.mode }))
        .problems;
      const written = await runAiAttempts({
        byok: this.byok,
        status,
        localClis,
        signedOut: this.signedOut,
        reportProgress: (phase, detail, extra) => this.reportProgress(projectId, phase, detail, extra),
        // The game's code and numbers are in the prompt; the agent answers without the game's folder.
        cliPrompt: `${forEngine(EGRET7_SYSTEM_CONTRACT, dir)}${knowledge}\n\n${editPrompt}`,
        systemPrompt: forEngine(EGRET7_SYSTEM_CONTRACT, dir) + knowledge,
        userPrompt: editPrompt,
        ...shown,
        accept: parsed => validateGeneratedMjs(parsed.gameMjs),
        engine: gameMjsEngineReview(project.mode, knowledge, engineBefore),
        cliLabel: name => `💻 正在通过本机 ${name} 增量重构 game.mjs…`,
        llmLabel: name => `✍️ 正在由主模型 (${name}) 编写新机制代码…`
      });
      if (written.parsed) {
        result = written.parsed;
        engineUsed = written.engineUsed;
        blind = Boolean(written.blind);
        aiNotice = [fallbackNotice(written), engineNotice(written)].filter(Boolean).join('\n\n');
      } else {
        // A change the creator stopped is not applied, not even the built-in one.
        throwIfStopped();
        keepAsked(written.attempts);
        refuseWithoutAi(written.attempts, work);
        // A step of the roadmap is code to write: a number moved in its place had been told as the change made.
        if (building) {
          throw new WingAiError(
            'AI_UNAVAILABLE',
            '搭建这一步要由 AI 完成，现在没有可用的 AI。请在「AI 模型中心」连接 Codex、Claude Code 或模型 API 后再试。',
            []
          );
        }
        if (geneTrial)
          throw new WingAiError('AI_UNAVAILABLE', '试做玩法需要连接能改写代码的 Agent。可先复制试做说明。', []);
        this.reportProgress(projectId, 'surgical', '⚡ 没有可用的 AI，正在应用内置的参数调整…');
        result = {
          ...applyBuiltinSurgicalEdit({
            project,
            code: currentCode,
            tuning: currentTuning,
            prompt: instruction,
            selectedEntity
          }),
          offline: true
        };
      }
    }

    this.reportProgress(projectId, 'guard', '🛡️ 正在放回你锁定的手感，并更新舞台…');

    // A slider the creator moved while a patch was being written stays where they left it.
    const sliders = projectBytes(dir, 'tuning.json');
    if (!studioEdit && !sliders.equals(tuningBase)) {
      const read = [tuningBase, sliders].map(bytes => JSON.parse(bytes));
      const moved = new Set();
      result.tuning = mergeTuning(...read, result.tuning || currentTuning, label => moved.add(label));
      tuningBase = sliders;
      yours = [...moved];
    }

    // ENFORCE MATHEMATICAL @pinned GUARD!
    const { tuningDoc: guardedTuning, protectedKeys } = this.memory.enforcePinsOnTuning(
      projectId,
      result.tuning || currentTuning
    );

    // An agent that changed no file makes no new revision. A milestone written by an AI is built; the plan follows what
    // the edit made of plan.json.
    const built = Boolean(building) && !result.offline && (!result.unchanged || result.already);
    const nextRev = result.unchanged ? baseline : this.memory.nextRevision(projectId, baseline);
    // What the creator changed of the project meanwhile, as its name, stays: the milestone is in the game by now, and
    // refused for a new name it was in the game and not on the roadmap.
    const record = projectBytes(dir, 'wing.project.json');
    const current = JSON.parse(record);
    // Keep manual additions and deferred cards made while the writer was working.
    const plan = result.unchanged && !built ? current.plan : refreshedPlan(dir, current.plan, built ? step.title : '');
    const nextMeta = result.unchanged
      ? { ...current, ...(plan ? { plan } : {}) }
      : {
          ...current,
          ...(plan ? { plan } : {}),
          revision: nextRev,
          updatedAt: new Date().toISOString()
        };

    if (!result.unchanged) {
      verify();
      // The bible is told to whoever builds the next step, beside the plan: what it says of the game is as the plan is.
      const bible = projectBytes(dir, '.wing/bible.md')?.toString('utf8');
      const told =
        bible &&
        bibleNow(bible, {
          title: nextMeta.title,
          facts: madeFacts({
            dir,
            controls: nextMeta.controls,
            record: nextMeta.plan,
            engineUsed: nextMeta.synthesizedBy || engineUsed
          })
        });
      const { before, after } = this.memory.planRevisionSnapshot(projectId, {
        revision: nextRev,
        summary: result.revisionSummary || result.summary || (prompt || notes.join('；')).slice(0, 40),
        code: result.gameMjs,
        tuning: guardedTuning,
        sourceFiles: stagedSources,
        project: nextMeta,
        bible: told
      });
      const changes = {
        ...(!result.keepBridge ? { 'game.mjs': { before: initial.code, after: result.gameMjs } } : {}),
        ...staged,
        'tuning.json': { before: tuningBase, after: projectJson(guardedTuning) },
        ...(told !== bible ? { '.wing/bible.md': { before: bible, after: told } } : {}),
        '.wing/revisions.json': { before, after },
        'wing.project.json': { before: record, after: projectJson(nextMeta) }
      };
      commitAgentEdit(dir, { kind: 'iterate', agentIntent, changes, verify });
    } else if (built) {
      verify();
      writeJsonAtomic(path.join(dir, 'wing.project.json'), nextMeta);
    }
    if (studioEdit?.stepRecord) writeStepRecord(dir, studioEdit.stepRecord);
    // Patches are checked as code alone, and one may break a rule that an earlier step brought: the game's own tests
    // tell, and need no AI.
    let tests = null;
    if (!studioEdit && !result.offline && isModular) {
      this.reportProgress(projectId, 'check', '🧪 正在跑游戏自己的规则测试…');
      tests = await runGameTests(dir);
      recordBuild(dir, { kind: 'edit', engineUsed, outcome: { tests } });
    }
    const tested = tests?.files.length ? testsLine(tests) : '';
    if (built && !studioEdit) {
      writeStepRecord(dir, {
        number: building.number,
        title: building.title,
        milestone: milestoneOf(dir, building),
        writer: engineUsed,
        prompt: patchInstruction,
        answer: result.revisionSummary || result.summary,
        ok: true,
        checks: [tested, unchecked].filter(Boolean)
      });
    }

    if (sparkId) {
      this.memory.updateSparkStatus(projectId, sparkId, 'adopted');
    }

    const extraNotes = [];
    if (built) {
      // Where the game stands on its plan, and what comes next.
      extraNotes.push(
        [
          `🧱 第 ${milestone + 1} 步「${step.title}」${result.unchanged ? '前面已经做好，这次没有改动，在路线图上记为做完。' : '已搭建。'}`,
          trialLine(plan, step.title),
          ...planLines(plan, {
            // Undone in one go, the pictures, the tables and the roadmap go back with the code; a rollback leaves some.
            undo: !result.unchanged && agentChange(dir)?.direction === 'undo'
          }),
          ...(studioEdit ? [] : [tested, unchecked])
        ]
          .filter(Boolean)
          .join('\n')
      );
    } else if (tested) extraNotes.push(tested);
    if (yours.length) extraNotes.push(yoursLine(yours));
    if (blind && images.length) extraNotes.push(blindLine('说一遍'));
    if (protectedKeys.length) {
      extraNotes.push(`🛡️ 已自动守护人工锁定参数不被改写：\`${protectedKeys.join(', ')}\``);
    }
    if (learnedTraits.length) {
      extraNotes.push(`🧬 已自动提炼并记住你的长期偏好：「${learnedTraits.join('；')}」`);
    }

    // Without an AI only built-in tuning ran; the reply says so rather than reporting the request as done.
    const offlineNotice =
      result.offline && status.preferredBrain !== 'builtin-synth'
        ? `⚠️ 没有可用的 AI，这次只做了内置的参数调整，你的要求需要 AI 才能实现。在「AI 模型中心」连接 Claude Code、Codex 或模型 API 密钥后再试。`
        : '';
    const notice = offlineNotice || aiNotice;
    const replyText = [notice, result.summary, ...extraNotes].filter(Boolean).join('\n\n');
    const marked = marks
      ? `[✏️ 画面批注：${[marks.pins.length && `${marks.pins.length} 个钉`, marks.strokes && `${marks.strokes} 笔圈画`]
          .filter(Boolean)
          .join('、')}]`
      : '';
    this.memory.appendChatMessage(projectId, {
      role: 'user',
      text: [
        selectedEntity ? `[🎯 指向 ${selectedEntity.label}]` : '',
        marked,
        [prompt, prompt.includes(words) ? '' : words, ...notes].filter(Boolean).join('\n')
      ]
        .filter(Boolean)
        .join(' ')
    });
    const assistantMsg = this.memory.appendChatMessage(projectId, {
      role: 'assistant',
      text: replyText,
      meta: {
        engineUsed,
        revision: nextRev,
        protectedKeys,
        learnedTraits,
        patchedFiles,
        offline: Boolean(result.offline),
        // The build that made the change, whose film the reply offers to replay.
        ...(currentBuild() ? { buildId: currentBuild().id } : {})
      }
    });

    return {
      project: nextMeta,
      tuning: guardedTuning,
      ...(geneTrial ? { unchanged: Boolean(result.unchanged) } : {}),
      assistantMessage: assistantMsg,
      protectedKeys,
      learnedTraits,
      patchedFiles,
      engineUsed,
      ...(notice ? { notice } : {})
    };
  }

  /**
   * Fills the model slots of a 3D game that have no model, from the cloud 3D service set up in AI Center, when the
   * creator turned that on there (`modelFillingProvider`): each is made from its prompt, waited for and kept in
   * `assets/`, and `onSlot` is told as each arrives. At most eight, one after another, the slots of kinds first: a slot
   * of a kind gives its model to every thing of the kind, so eight cover the kinds of most games. With a service the
   * creator did not let work unasked, the progress says which slots it could make and nothing is asked of it: each
   * model costs credits and takes the place of one the code built. Without a service nothing is done either.
   * The model of a figure (`wantsRig`) is rigged and given the moves of `wing.act` when the service can; the slot keeps
   * the body it was rigged as and the names of its clips, or why it stays still. Resolves with each slot it tried, with
   * its model or why it has none.
   */
  async fillModelSlots(projectId, { onSlot = () => {}, pollMs, timeoutMs } = {}) {
    // A service's own command-line tool makes a model only when the creator asks for it: Wing says what waits and costs.
    const unclaimed = slot => waitsForModel(slot) && !slot.taskId;
    const cli = this.byok.modelCliChoice?.();
    if (cli) {
      const projectDir = this.resolveDir(projectId);
      let waiting = [];
      try {
        waiting = (JSON.parse(fs.readFileSync(path.join(projectDir, 'slots.json'), 'utf8')).slots || []).filter(
          unclaimed
        );
      } catch {}
      const note = await cliModelsNote(cli, { projectDir, waiting }).catch(error => error?.message || String(error));
      if (note) this.reportProgress(projectId, 'model', note);
      return [];
    }
    const provider = this.byok.modelFillingProvider?.();
    const offered = provider || this.byok.pick3dProvider?.();
    if (!offered) return [];
    const dir = this.resolveDir(projectId);
    const slotsFile = path.join(dir, 'slots.json');
    const read = () => {
      try {
        return JSON.parse(fs.readFileSync(slotsFile, 'utf8'));
      } catch {
        return { slots: [] };
      }
    };
    // The slot of a kind whose things the code places comes first, as its model reaches all of them; then a slot the
    // code places by its own name; then the rest.
    let calls = [];
    try {
      calls = slotCalls(bundleModularTsProject(dir)).filter(call => call.call === 'slot3d' && !call.unread);
    } catch {}
    const rank = slot =>
      calls.some(call => call.shared && slotServes(slot.id, call))
        ? 0
        : calls.some(call => slotReached(slot.id, call))
          ? 1
          : 2;
    const waiting = (read().slots || [])
      .filter(unclaimed)
      .map((slot, index) => ({ slot, index, rank: rank(slot) }))
      .sort((a, b) => a.rank - b.rank || a.index - b.index)
      .map(entry => entry.slot);
    if (!provider) {
      const note = cloudModelsNote(offered, waiting);
      if (note) this.reportProgress(projectId, 'model', note);
      return [];
    }
    const wanted = waiting.slice(0, MODELS_MADE_AT_ONCE);
    if (!wanted.length) return [];
    const submit = createModelBatch({
      byok: this.byok,
      dir,
      projectId,
      provider,
      resolveProject: id => this.resolveDir(id),
      pollMs,
      timeoutMs,
      onSlot
    });
    const tried = [];
    for (const slot of wanted) {
      // The creator may turn this off, or pick another service, while a model is being made: the rest are not paid for.
      if (this.byok.modelFillingProvider?.() !== provider) break;
      const label = slot.label || slot.id;
      try {
        this.reportProgress(projectId, 'model', `🧊 正在用三维生成服务制作「${label}」的模型…`);
        const stages = {
          check: `🦴 正在检查「${label}」的模型能不能绑骨骼…`,
          rig: `🦴 正在给「${label}」的模型绑骨骼…`,
          animate: `🦴 正在给「${label}」配上待机、行走、攻击、受击、倒下的动作…`
        };
        const result = await submit(slot, stage => this.reportProgress(projectId, 'model', stages[stage] || stage));
        const target = result.slot;
        if (result.status !== 'ready') {
          if (result.status !== 'busy')
            tried.push({ id: slot.id, error: target?.taskError || '等待期间模型槽位已更改，保留现有内容。' });
          continue;
        }
        this.reportProgress(projectId, 'model', modelMadeLine(label, { ...target, rig: target.rigBody }));
        tried.push({
          id: slot.id,
          glbUrl: target.glbUrl,
          ...(target.rigBody ? { rigBody: target.rigBody, clips: target.clips || [] } : {}),
          ...(target.rigProblem ? { rigProblem: target.rigProblem } : {})
        });
      } catch (error) {
        tried.push({ id: slot.id, error: error?.message || String(error) });
      }
    }
    return tried;
  }

  /**
   * Has the lines of a game's characters spoken by the voice service set up in AI Center (ElevenLabs or MiniMax): each
   * voice slot with a `line` and no file yet is said, in the voice its prompt describes, kept in `assets/`, and
   * `onSlot` is told as each arrives. At most `VOICE_LINES_AT_ONCE`, one after another. Without such a service nothing
   * is done: the lines stay silent and the game shows them as text. Resolves with each slot it tried, with its file or
   * why it has none.
   */
  async fillVoiceSlots(projectId, { onSlot = () => {} } = {}) {
    const provider = this.byok.voiceProvider?.();
    if (!provider) return [];
    const dir = this.resolveDir(projectId);
    const target = { id: projectId, dir };
    const identity = projectKey(target);
    const verifyOwner = () => {
      if (
        projectKey({ id: projectId, dir: this.resolveDir(projectId) }) !== identity ||
        projectKey(target) !== identity
      )
        throw new Error('工程已切换，未写入配音。');
    };
    const read = () => readProject(dir, () => projectSlots(dir, projectId).slots);
    const wanted = read().filter(waitsForVoice).slice(0, VOICE_LINES_AT_ONCE);
    const tried = [];
    if (wanted.length) {
      this.reportProgress(projectId, 'voice', `🗣️ 正在给 ${wanted.length} 句台词配音…`);
    }
    for (const slot of wanted) {
      try {
        verifyOwner();
        // A queued line may have changed while an earlier one was being spoken.
        if (
          !isDeepStrictEqual(
            slot,
            read().find(entry => entry.id === slot.id)
          )
        )
          continue;
        const { result } = await generateSound({
          target,
          slot,
          body: { provider },
          byok: this.byok,
          verifyOwner,
          backgroundVoice: true
        });
        verifyOwner();
        if (result.candidate) {
          tried.push({ id: slot.id, candidate: result.candidate });
          continue;
        }
        const current = read().find(entry => entry.id === slot.id);
        if (current?.url !== result.url) continue;
        tried.push({ id: slot.id, url: result.url });
        onSlot(current);
      } catch (error) {
        tried.push({ id: slot.id, error: error?.message || String(error) });
      }
    }
    const voiced = tried.filter(entry => entry.url).length;
    const saved = tried.filter(entry => entry.candidate).length;
    if (wanted.length)
      this.reportProgress(
        projectId,
        'voice',
        `🗣️ 配好了 ${voiced} 句台词` +
          (saved ? `，另有 ${saved} 句已变更，候选录音保存在工程的 .wing/voice-candidates 目录` : '')
      );
    return tried;
  }

  /**
   * Makes a game anew, as the creator asks with「重新生成这个游戏」. The AI writes it as it writes a new game, from the
   * game's first description, the changes the creator asked for since and what they add now (`extra`), and the new
   * game takes the place of the old one's modules, numbers, tables, slots and layout. The game keeps its name, its id,
   * its pictures in `assets/` and what Wing remembers of it; the old version stays in the revisions, and the workbench
   * keeps a snapshot of the whole project taken before.
   */
  async regenerateProject({ projectId, prompt, extra = '' }) {
    const live = this.resolveDir(projectId);
    const identity = projectKey({ id: projectId, dir: live });
    const verify = () => {
      if (projectKey({ id: projectId, dir: this.resolveDir(projectId) }) !== identity)
        throw Object.assign(new Error('工作区已切换，未替换原游戏。'), { status: 409, code: 'PROJECT_CONFLICT' });
    };
    const replacement = beginRegeneration(live);
    const { project } = replacement;
    this.reportProgress(projectId, 'memory', '🧠 正在读取这个游戏最初的描述和你之后提过的修改…');
    const learnedTraits = this.memory.learnFromUserPrompt(prompt);
    const memoryBrief = this.memory.buildAgentMemoryBrief(projectId);
    // What the creator asked after describing the game is the direction they took it in.
    const asked = this.memory
      .getChatHistory(projectId)
      .filter(message => message.role === 'user')
      .map(message => String(message.text || '').trim())
      // Of a request for the next step, what else they said is theirs; the step itself was the old plan's.
      .map(text => stepRequest(text)?.words ?? regenerateRequest(text)?.extra ?? text)
      .filter(text => text && text !== project.brief)
      .slice(-12);
    // What they put on the roadmap of the old game, and what they took off it, they never said in the chat.
    const { aside = [], added: put = [] } = project.plan ?? project.roadmapWishes ?? {};
    const added = put.filter(step => !aside.some(one => one.title === step.title));
    const ofRoadmap = (says, steps) =>
      steps.length
        ? `${says}：\n${steps
            .slice(0, 12)
            .map(
              ({ title, build }) => `- ${title}${build && build !== title ? `：${String(build).slice(0, 200)}` : ''}`
            )
            .join('\n')}`
        : '';
    const brief = [
      project.brief || project.title,
      project.brief ? `这款游戏现在叫《${project.title}》，新版本沿用这个名字。` : '',
      asked.length
        ? `创作者之后提过这些修改，新版本也要做到：\n${asked.map(text => '- ' + text.slice(0, 200)).join('\n')}`
        : '',
      ofRoadmap('创作者自己在路线图里加过这些，新版本也要做到', added),
      ofRoadmap('创作者把路线图里的这些收了起来，新版本先不做', aside),
      extra ? `这次重新生成时，创作者补充：${extra}` : ''
    ]
      .filter(Boolean)
      .join('\n\n');
    const picked = creatorChoices({
      dimension: project.mode === '3d' ? '3d' : '2d',
      orientation: project.aspect === '9:16' || project.height > project.width ? 'portrait' : 'landscape',
      build: project.build
    });

    // What the creator settled before the game was built holds for the new one too.
    const settled = settledDesign(live);
    const made = await this.writeNewGame({ brief, picked, guided: settled, memoryBrief, progressId: projectId });
    if (!made.spec) {
      refuseWithoutAi(made.written.attempts, '重新生成游戏');
      throw new WingAiError(
        'AI_UNAVAILABLE',
        '重新生成游戏要由 AI 完成，现在没有可用的 AI。请在「AI 模型中心」连接 Codex、Claude Code 或模型 API 后再试。',
        []
      );
    }
    const { spec, studio, engineUsed } = made;
    throwIfStopped();
    this.reportProgress(projectId, 'mount', '🚀 正在用新版本替换游戏的代码、美术与参数…');

    // Stage every file before changing the live project. This includes a single-message answer, whose
    // generated modules, images and revision history can still fail after the answer was accepted.
    using scratch = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'wing-regenerate-'));
    const dir = scratch.path;
    const metaPath = path.join(dir, 'wing.project.json');
    verify();
    // Keep a studio candidate beside the game when a concurrent change prevents installation.
    const guarded = action => {
      try {
        return action();
      } catch (error) {
        if (studio && error.status === 409) {
          const kept = path.join(path.dirname(studio.dir), CONFLICT_PREFIX + studio.studioId);
          try {
            keepConflict(studio.dir, kept);
            error.message += ` AI 写好的那一份留在 ${kept}（最多留最近 ${KEPT_CONFLICTS} 份）。`;
          } catch {}
        }
        throw error;
      }
    };
    if (studio) this.studioDirs.delete(studio.studioId);
    const record = guarded(() => replacement.prepare(dir));
    fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
    let declared;
    if (studio) {
      for (const name of ['src', 'assets', 'minigame', 'types', 'tests', STEPS_DIR]) {
        if (fs.existsSync(path.join(studio.dir, name))) {
          // A program beside the game is taken whole: no file of the old one stays in it.
          if (name === 'minigame') fs.rmSync(path.join(dir, name), { recursive: true, force: true });
          fs.cpSync(path.join(studio.dir, name), path.join(dir, name), { recursive: true });
        }
      }
      for (const name of ['tsconfig.json', 'game.mjs', 'wing.game.json', 'plan.json', 'design.md']) {
        if (fs.existsSync(path.join(studio.dir, name)))
          fs.copyFileSync(path.join(studio.dir, name), path.join(dir, name));
      }
      // The store page is the new game's; the ids and the link only the creator gives stay as they were.
      const page = path.join(studio.dir, RELEASE_FILE);
      if (fs.existsSync(page)) {
        const kept = path.join(dir, RELEASE_FILE);
        writeFileDurable(
          kept,
          mergeAgentRelease(fs.readFileSync(page, 'utf8'), fs.existsSync(kept) ? fs.readFileSync(kept, 'utf8') : null),
          { keepPrevious: false }
        );
      }
      // Only the replacement's journal and steps belong to its code.
      if (fs.existsSync(path.join(studio.dir, JOURNAL_FILE))) {
        fs.mkdirSync(path.dirname(path.join(dir, JOURNAL_FILE)), { recursive: true });
        fs.copyFileSync(path.join(studio.dir, JOURNAL_FILE), path.join(dir, JOURNAL_FILE));
      }
      declared = studioSlots(studio.dir, studio.studioId, projectId);
    } else {
      // Bundling may deliberately fall back to an unparsed module. Reject a malformed response before replacement.
      parse(spec.gameMjs, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true });
      // The design stays outside the transaction. Only creator-selected assets are placed in the game.
      for (const picture of designPictures(live)) {
        const destination = path.join(dir, picture.file);
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.copyFileSync(picture.path, destination);
      }
      writeFileDurable(path.join(dir, 'game.mjs'), spec.gameMjs, { keepPrevious: false });
      declared = await drawnSlots(spec.slots, dir, projectId);
    }
    const code = studio ? spec.code : spec.gameMjs;
    const mode = String(code).includes('wingPlay3d') ? '3d' : '2d';
    const slots = reconcileSlots(declared, code, mode, spec.tables);
    // The pictures the creator settled the game with go into the new one as they went into the old.
    let art = studio?.art;
    if (!studio) {
      const lead = mode === '2d' ? motionLead(slots, code, false) : undefined;
      const hero = designPictures(dir).find(({ name }) => name === 'hero');
      const { hasTransparentEdges } = await import('./guided-creation.mjs');
      if (mode === '2d' && hero && hasTransparentEdges(hero.path)) giveHero(slots, lead, hero.path, dir, projectId);
      art = placePictures(slots, lead, { dir, projectId, mode });
    }
    giveTheme(slots, settled, dir, projectId);
    const tables = spec.tables && typeof spec.tables === 'object' && !Array.isArray(spec.tables) ? spec.tables : {};
    const { tuningDoc, protectedKeys } = this.memory.enforcePinsOnTuning(
      projectId,
      spec.tuning ?? { schemaVersion: 1, parameters: [], presets: [] }
    );
    const nextRev = this.memory.nextRevision(projectId, project.revision);
    // The name and the engine are as the creator has them now: they may have changed them while the game was made anew.
    const { plan: _oldPlan, roadmapWishes: _oldWishes, ...kept } = JSON.parse(record);
    // What the creator put on the roadmap and took off it is theirs, and holds for the next game made of this one too.
    const roadmap = planRecord(studio);
    const plan = roadmap && {
      ...roadmap,
      ...(added.length ? { added } : {}),
      ...(aside.length
        ? { aside: aside.filter(step => !roadmap.milestones.some(({ title }) => title === step.title)) }
        : {})
    };
    const nextMeta = {
      ...kept,
      subtitle: spec.subtitle || project.subtitle,
      controls: spec.controls || project.controls,
      mode,
      gameGenre: genreId(spec.genre) || project.gameGenre || '',
      genes: readGeneChoice(spec.genes),
      synthesizedBy: engineUsed,
      ...(studio ? { playtestRounds: studio.rounds } : {}),
      // A game written in one answer has no roadmap to hold them, and they wait for the next one made anew.
      ...(plan ? { plan } : added.length || aside.length ? { roadmapWishes: { added, aside } } : {}),
      // Going back to a revision from before takes back what was made anew: the plan, the layout and the store page too.
      remadeAt: nextRev,
      revision: nextRev,
      updatedAt: new Date().toISOString()
    };
    // Write the candidate manifest before scaffolding so the selected engine version is used.
    writeJsonAtomic(path.join(dir, 'tuning.json'), tuningDoc);
    writeJsonAtomic(path.join(dir, 'tables.json'), tables);
    writeJsonAtomic(path.join(dir, 'slots.json'), { slots });
    writeJsonAtomic(path.join(dir, 'layout.json'), { overrides: {}, props: [] });
    writeJsonAtomic(metaPath, nextMeta);
    if (!studio) upgradeProjectToModularTs(dir, nextMeta);
    // What the bible says of how the game is made was the old game's; what the creator wrote in it stays.
    const bible = bibleWith(
      this.memory.getBible(projectId),
      madeFacts({ dir, controls: spec.controls || project.controls, record: roadmap, engineUsed })
    );
    fs.mkdirSync(path.join(dir, '.wing'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.wing/bible.md'), bible);
    const history = this.memory.planRevisionSnapshot(
      projectId,
      {
        revision: nextRev,
        summary: extra ? `重新生成：${extra}`.slice(0, 60) : '按最初的描述重新生成',
        code: bundleModularTsProject(dir),
        tuning: tuningDoc
      },
      dir
    );
    throwIfStopped();
    guarded(() => replacement.publish(dir, record, history, verify));
    if (studio) {
      try {
        fs.rmSync(studio.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
      } catch {}
    }
    forgetHealth(live);
    if (studio) recordBuild(live, { kind: 'create', engineUsed, outcome: studio });
    const notice = made.aiNotice;
    const from = [
      '游戏最初的描述',
      asked.length ? `你之后提过的 ${asked.length} 条修改` : '',
      added.length ? `你自己加的 ${added.length} 步` : '',
      extra ? '这次的补充' : ''
    ].filter(Boolean);
    const facts = [
      `- **重新生成**：${engineUsed}按${from.join('、')}从头写成，共 ${listSourceModules(dir).length} 个模块`,
      trialLine(roadmap),
      ...decidedLines(roadmap),
      ...planLines(roadmap),
      made.blind ? unseenLine(live) : '',
      ...artLines(art, slots),
      ...keptLines(studio?.kept),
      studio ? playtestLine(studio.playtests) : '- **试玩**：这种写法不会在浏览器里试玩',
      `- **旧版本**：r${project.revision || 1} 留在修订历史里，重新生成前的整个工程另存了一份快照`,
      protectedKeys.length ? `- **锁定参数**：\`${protectedKeys.join(', ')}\` 保持你锁定的值` : ''
    ]
      .filter(Boolean)
      .join('\n');
    const replyText = [notice, spec.summary || '已重新生成游戏。', facts].filter(Boolean).join('\n\n');
    this.memory.appendChatMessage(projectId, { role: 'user', text: prompt });
    const assistantMsg = this.memory.appendChatMessage(projectId, {
      role: 'assistant',
      text: replyText,
      meta: {
        engineUsed,
        revision: nextRev,
        regenerated: true,
        protectedKeys,
        learnedTraits,
        ...(currentBuild() ? { buildId: currentBuild().id } : {})
      }
    });
    return {
      project: nextMeta,
      tuning: tuningDoc,
      assistantMessage: assistantMsg,
      protectedKeys,
      learnedTraits,
      patchedFiles: [],
      engineUsed,
      regenerated: true,
      ...(notice ? { notice } : {})
    };
  }

  /**
   * Silent Auto-Heal Loop: repairs stage runtime errors automatically without bothering the user!
   */
  async autoHealProject({ projectId, errorMessage = '' }) {
    const dir = this.resolveDir(projectId);
    const metaPath = path.join(dir, 'wing.project.json');
    const tuningPath = path.join(dir, 'tuning.json');
    const codePath = path.join(dir, 'game.mjs');

    this.reportProgress(
      projectId,
      'heal',
      `🩹 检测到运行期异常 (${String(errorMessage).slice(0, 48)})，正在自动自愈修复…`
    );
    const project = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const currentTuning = JSON.parse(fs.readFileSync(tuningPath, 'utf8'));
    const brokenCode = fs.readFileSync(codePath, 'utf8');

    let healedCode = brokenCode;
    let healStrategy = '';

    // Pass 1: Deterministic fast code surgery (<5ms)
    const colorFixed = healedCode.replace(/(['"])#([0-9a-fA-F]{6})\1/g, (full, _q, hex, offset, src) => {
      const prev = src.slice(Math.max(0, offset - 32), offset);
      if (/banner|color\s*:/.test(prev) && prev.includes('style')) return full;
      return `0x${hex}`;
    });
    if (colorFixed !== healedCode) {
      healedCode = colorFixed;
      healStrategy = '自动将 CSS 字符串颜色修正为白鹭 7 原生 0xRRGGBB 数值颜色';
    }

    if (healedCode.includes('.closePath()')) {
      healedCode = healedCode.replace(/\.closePath\(\)/g, '');
      healStrategy = healStrategy || '自动移除非标准 .closePath() 调用';
    }

    const undefMatch = /([a-zA-Z_$][a-zA-Z0-9_$]*)\s+is not defined/.exec(errorMessage);
    if (undefMatch) {
      const missingIdent = undefMatch[1];
      const alreadyDeclared = new RegExp(`\\b(?:let|const|var|function)\\s+${missingIdent}\\b`).test(healedCode);
      if (!alreadyDeclared && !['window', 'document', 'wingPlay', 'wingPlay3d'].includes(missingIdent)) {
        const beforeHoist = healedCode;
        if (/(?:await\s+)?wingPlay(?:3d)?\s*\(/.test(healedCode)) {
          healedCode = healedCode.replace(/((?:await\s+)?wingPlay(?:3d)?\s*\()/, `let ${missingIdent} = 0;\n$1`);
        } else {
          healedCode = `let ${missingIdent} = 0;\n` + healedCode;
        }
        if (healedCode !== beforeHoist) {
          healStrategy = healStrategy
            ? `${healStrategy} + 补齐变量声明 let ${missingIdent}`
            : `自动补齐顶层状态变量声明 let ${missingIdent}`;
        }
      }
    }

    // Pass 2: Primary Brain LLM targeted fix
    if (healedCode === brokenCode && this.byok.pickAvailableLlm()) {
      try {
        const llmFix = await this.byok.generateMultimodalText({
          systemPrompt: forEngine(EGRET7_SYSTEM_CONTRACT, dir) + editGuide(dir, project, errorMessage),
          userPrompt: `以下代码在舞台运行时抛出错误：\n${errorMessage}\n\n请只修复该报错并保持所有玩法与 @pinned 参数不变，返回完整 JSON：\n\`\`\`js\n${brokenCode}\n\`\`\``
        });
        const parsed = extractJsonFence(llmFix?.text);
        if (parsed?.gameMjs && !validateGeneratedMjs(parsed.gameMjs) && parsed.gameMjs !== brokenCode) {
          healedCode = parsed.gameMjs;
          healStrategy = `由 ${llmFix.provider} 自动定位堆栈并修复脚本异常`;
        }
      } catch {}
    }

    // Pass 3: Clean rollback to last healthy revision or fresh re-synthesis
    if (healedCode === brokenCode) {
      const revs = this.memory.getRevisions(projectId);
      const healthySnap = [...revs]
        .reverse()
        .find(r => r.code && r.code !== brokenCode && !validateGeneratedMjs(r.code));
      if (healthySnap) {
        healedCode = healthySnap.code;
        healStrategy = `已自动回退至最近稳定基线快照 (r${healthySnap.revision})`;
      } else {
        const fresh = synthesizeDeepPlayableFromSpark(project.brief || project.title, []);
        healedCode = fresh.gameMjs;
        healStrategy = '已自动重编译干净可运行的白鹭 7 舞台内核';
      }
    }

    const { tuningDoc: guardedTuning } = this.memory.enforcePinsOnTuning(projectId, currentTuning);
    writeFileDurable(codePath, healedCode, { keepPrevious: false });
    writeJsonAtomic(tuningPath, guardedTuning);

    const assistantMsg = this.memory.appendChatMessage(projectId, {
      role: 'assistant',
      text: `🩹 **舞台自动自愈完成**：${healStrategy}（所有 📌 锁定手感参数均完好无损）。`,
      meta: { engineUsed: 'Auto-Heal 自愈守卫', revision: project.revision }
    });

    this.reportProgress(projectId, 'done', `✅ 自愈修复完成：${healStrategy}`);
    return {
      healed: true,
      strategy: healStrategy,
      project,
      assistantMessage: assistantMsg
    };
  }
}
