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
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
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
import { reconcileSlots } from './play-preview.mjs';
import { generateAgentSpineCharacter } from './asset-pipeline.mjs';
import { markNotes, markedPrompt, pinnedEntity, prepareEditPictures } from './canvas-marks.mjs';
import { engineKnowledgeSection } from './engine-knowledge.mjs';
import { classifyGenres, readGeneChoice } from './gameplay-genes.mjs';
import {
  STUDIO_AGENTS,
  STUDIO_DIR,
  STUDIO_EDIT_REVIEW_ROUNDS,
  STUDIO_REVIEW_ROUNDS,
  applyStudioEdit,
  finishStudioWorkspace,
  milestoneEditRequest,
  prepareStudioEdit,
  prepareStudioWorkspace,
  readStudioPlan,
  runStudio
} from './game-studio.mjs';
import { playtestGame } from './playtest.mjs';

/** Egret Engine 7's own guide to writing games with it, shipped with the engine Wing serves. */
const ENGINE_GUIDE_FILES = ['egret3d', 'egret2d'].map(bundle =>
  path.resolve(import.meta.dirname, '..', 'vendor', bundle, 'llms.txt')
);
let engineGuide;

/**
 * The engine's guide as a part of a prompt. Models know three.js and other engines far better than Egret 7, and fill
 * what they do not know with those habits; the guide is the authority for every engine call.
 */
export function engineGuideSection() {
  if (engineGuide === undefined) {
    const file = ENGINE_GUIDE_FILES.find(candidate => fs.existsSync(candidate));
    engineGuide = file ? fs.readFileSync(file, 'utf8').trim() : '';
  }
  return engineGuide
    ? `\n\nEGRET ENGINE 7'S OWN GUIDE: its llms.txt, shipped with the engine this game runs on. It is the authority for every engine call; where Wing's notes above differ from it, follow the guide. Its links point to documents you cannot open: what you need is here.\n<egret_engine_guide>\n${engineGuide}\n</egret_engine_guide>`
    : '';
}

/** What an agent writing a game in its own folder is asked while it works, as `AGENT_NARRATION_RULE` asks the others. */
const STUDIO_NARRATION_RULE = `WHILE YOU WORK, the creator watches your progress. They read Chinese, not code. First lay out your work as 4 to 8 short steps in Chinese with your plan tool (update_plan in Codex, TodoWrite in Claude Code), in the creator's words, such as「阅读引擎的钓鱼玩法案例」「画出渔船、鱼群和海湾背景」「搭建海湾场景」「编写下网与捕获判定」, and mark each step done as you finish it. Before each step, write one short line in Chinese saying what you are doing for the game. Never describe commands, files or tools to the creator. When you finish, reply in one line.`;

/** How many times Wing sends a writer what the engine check found before it shows the game as it is. */
const ENGINE_REPAIR_ROUNDS = 2;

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
function gameMjsEngineReview(mode, known = []) {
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
          engineGuideSection(),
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

const MODULAR_PATCH_CONTRACT = `You are the Lead TypeScript Gameplay Architect inside Egret Wing (Egret Engine 7.0.6).
Instead of rewriting the entire codebase, output ONLY minimal surgical search-replace patches targeting the provided TypeScript modules!
The modules import Wing's runtime from '@egret/wing/runtime' and the engine's types from '@egret/2d' or '@egret/3d' (\`PlayGame\`, \`DisplayObject\`, \`Graphics\`). A colour is a number, 0xRRGGBB; a duration is in seconds.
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

const EGRET7_SYSTEM_CONTRACT = `You are the game's developer inside **Egret Wing**, the official workbench of **Egret Engine 7.0.6**. A creator described a game: build it as a complete small game, one that a player can start, play through and finish.

THE CREATOR'S DESCRIPTION DEFINES THE GAME: build its setting, its core loop, its controls and every system it names (for example sailing and netting fish, catch rarity tiers, a collection book, achievements). Never replace it with another genre. When it names a kind of game or an existing game (仿…, 像…, like …), build an original game of that kind with the systems such games are made of, at a small scale: a strategy game has its map, turns, economy, people and battles, not a battle alone. Take no names, words, characters, pictures or data from a named game; history and legend are free to use.

WHAT DONE MEANS:
1. A whole game, small: from the first screen to an end (a win and a loss, or in a calm game a clear long goal), with the core loop starting within a few seconds and a clear goal.
2. A crafted core scene: a designed space whose layout, terrain and places of interest are data, framed by the camera; not shapes scattered at random.
3. Feel: the main character speeds up and stops with weight, faces where it goes, shows its state and answers the keyboard and the mouse or a finger (\`game.keys.axis()\`, \`pressed('space')\`, \`game.pointer.down/x/y\`).
4. Life: two or three kinds of other characters or objects with behaviours of their own that make the loop interesting.
5. Art: draw every character, creature, item and the backdrop as a picture in one style. Write each as an SVG document in its slot's \`svg\` field (shapes only, no script, no outside link); Wing saves it, and the code shows it with \`await game.image(wing.asset('<slot id>'), { x, y, width })\` as often as needed. Plain shapes are for effects and the interface only.
6. Sound effects for the main actions and fitting music. Words the player reads are in Chinese unless the description says otherwise.
7. NOTHING LAID ON TOP: beyond the description and what its kind of game is made of, no boss, wave counter, pick-of-three cards, score rank or combo pop-ups unless the description names them. Instead list in \`genes\` the 2 to 4 of Wing's gameplay genes that fit this game, each as \`{ "id", "why": "一句中文" }\`, from: perfect-parry, graze, three-acts, boss-finale, pick-of-three, combo-fever, ricochet-chain, telegraphs, vision-lure, orbit-synergy, collection-book, rarity-tiers, achievements, upgrade-shop, day-weather, precision-timing, level-progression, score-rank, quests, branching-choices, economy-loop, companion, hazards, impact-feel, hints-undo. The creator decides which to add. \`wing.juice\` (popup, squash, trail, telegraphRing, telegraphBeam, banner, draftCards, rankFromScore) is there for the moments that need it.

CRITICAL EGRET 7.0.6 & WING SDK RULES:
1. Every game MUST be a complete ES module (\`game.mjs\`) importing ONLY \`{ wingPlay }\` or \`{ wingPlay3d }\` from \`'/runtime/wing-sdk.mjs'\`.
2. Colours MUST be hex numbers (\`0xffd54f\`), NEVER CSS strings (\`'#ffd54f'\`) in Egret draw/shape calls.
3. Declare all game state variables ABOVE \`await wingPlay({ ... })\` and initialize ALL of them inside \`setup(game, wing)\` so \`game.restart()\` resets cleanly.
4. 2D \`wingPlay({ width, height, background, setup(game, wing), update(dt, game, wing) })\`:
   - \`game.rect(x,y,w,h,color)\`, \`game.circle(x,y,r,color)\`, \`game.sprite(g => ...)\`, \`game.text(str, { x, y, size, color, align, bold })\`, \`game.button(label, { x, y, width, height, color }, onTap)\`, \`game.bar({ x, y, width, height, value, max, color, back })\`.
   - Feel & audio: \`game.hitStop(sec)\`, \`game.shake(amp, sec)\`, \`game.flash(color, sec)\`, \`game.burst(x, y, { color, count, speed, life, size })\`, \`game.tween(node).to({ ... }, sec, 'quadOut'|'backOut')\`, \`game.sfx.play('coin'|'hit'|'hurt'|'jump'|'powerup'|'pop'|'explosion'|'win'|'lose', { pitch })\`, \`game.music.play({ mood: 'calm'|'mystery'|'tense'|'battle'|'triumph', tempo, seed })\`.
5. 3D \`wingPlay3d({ width: 960, height: 540, setup(game, wing), update(dt, game, wing) })\`:
   - \`game.look({...})\`, \`game.weather('snow'|'rain')\`, \`game.ground(size, color)\`, \`game.box(w,h,d,color,{x,y,z})\`, \`game.sphere(r,color,{x,y,z})\`, \`game.cylinder(r,h,color,{x,y,z})\`, \`game.cone(r,h,color,{x,y,z})\`, \`game.group([...], {x,y,z})\`, \`game.lamp(color, {x,y,z}, {intensity, range})\`, \`game.follow(target, {x,y,z,smooth})\`.
   - ${LOOK_3D_RULE}
6. Wing Causal Hooks:
   - Live sliders: \`wing.tune('paramKey', defaultVal)\`. RESPECT ALL \`@pinned\` values in <wing_living_memory>!
   - Entity tags & replaceable art slots: \`wing.tag(node, { id, label, role, tunableKeys })\`, \`wing.slot2d(slotId, { id, label, role, x, y, width, height, fallbackDraw })\`; in 3D, \`wing.slot3d(slotId, { id, label, role, x, y, z, width, height, depth, color, fallback: () => game.group([...]) })\` returns the stand-in the game moves and tests, and a model put in the slot follows it.
   - Each entry of \`slots\` is exactly \`{ "id", "label", "kind", "prompt", "sounds"?, "svg"? }\`, \`svg\` the picture you drew for it: \`label\` and \`prompt\` in Chinese and English as suits the art, and \`kind\` (never \`type\`) one of \`sprite2d\` and \`spine2d\` (2D games only), \`model3d\` (3D games only), \`audio_sfx\` and \`audio_bgm\`. A 3D game has no \`sprite2d\` or \`spine2d\` slot, and a 2D game no \`model3d\` slot.
   - Every entry of \`slots\` is used by the code under the same id: a \`sprite2d\` or \`spine2d\` slot through \`wing.slot2d\` (one replaceable actor) or \`wing.asset\` (a picture drawn as often as needed), a \`model3d\` slot through \`wing.slot3d\`. An \`audio_sfx\` slot replaces the sounds listed in its \`sounds\` field, or \`<name>\` for a slot \`sfx-<name>\`; those names must be ones the code plays with \`game.sfx.play\`. Wing drops a slot the code does not use.
   - Telemetry: \`wing.state({ phase, score, ... })\` every frame, \`wing.emitEvent('hit'|'miss'|'win'|'fail'|'milestone', label)\` on key moments.
7. Return strictly JSON inside \`\`\`json ... \`\`\`:
   \`{ "title": "...", "subtitle": "...", "controls": "...", "summary": "...", "gameMjs": "...", "tuning": { "schemaVersion": 1, "parameters": [...], "presets": [...] }, "slots": [...], "genre": "...", "genes": [{ "id": "...", "why": "..." }] }\``;

/**
 * Moves a folder to where it belongs. A folder a browser or an agent has just let go of may stay locked a moment on
 * Windows; failing that, it is copied and removed.
 */
async function moveFolder(from, to) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 300));
    }
  }
  fs.cpSync(from, to, { recursive: true });
  fs.rmSync(from, { recursive: true, force: true });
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

const PICTURE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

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

function validateGeneratedMjs(code) {
  if (typeof code !== 'string' || code.length < 180) return '生成的 game.mjs 过短';
  if (!code.includes('wingPlay')) return '生成的 game.mjs 未调用 wingPlay / wingPlay3d';
  if (/(?:beginFill|circle|rect|box|sphere)\([^)]*['"]#[0-9a-fA-F]{3,8}['"]/.test(code)) {
    return '检测到字符串颜色（Egret 7 要求使用 0xRRGGBB 数值颜色）';
  }
  return null;
}

/** How long a local agent may take to write a whole game or a patch before Wing stops it. */
const AGENT_CLI_TIMEOUT_MS = 30 * 60 * 1000;

/** How often, at most, the count of what an agent has written is reported while it writes. */
const AGENT_ACTIVITY_INTERVAL_MS = 1000;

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
 * `cliPrompt` is the prompt of every local agent, or a function of the agent that gives its own. `images` are files
 * of reference pictures the local agents look at; `pictures` in the result are the files of pictures the agent that
 * answered drew.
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
  signedOut = null
}) {
  const attempts = [];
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
    const runCli = async (prompt, label) => {
      reportProgress('cli', label, { agent: cli.name });
      const watched = cli.id === 'codex' || cli.id === 'claude';
      return tryRunLocalAgentCli(
        cli.binaryPath,
        cli.id,
        watched ? `${prompt}\n\n${AGENT_NARRATION_RULE}` : prompt,
        cwd,
        {
          images,
          onActivity: activity => reportProgress('cli-activity', '', { agent: cli.name, ...activity })
        }
      );
    };
    const cliRes = await runCli(typeof cliPrompt === 'function' ? cliPrompt(cli) : cliPrompt, cliLabel(cli.name));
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
      attempts.push({ name: cli.name, ran: true, detail: problem });
    }
  }
  const picked = byok.pickAvailableLlm();
  if (!picked && brain !== 'auto' && brain !== 'local-cli') {
    attempts.push({ name: brain, ran: false, detail: '没有配置 API 密钥' });
  }
  if (picked) {
    reportProgress('llm', llmLabel(picked));
    try {
      const llmRes = await byok.generateMultimodalText({ systemPrompt, userPrompt, attachments });
      const parsed = extractJsonFence(llmRes?.text);
      const problem = parsed ? await accept(parsed) : '没有返回游戏代码 JSON';
      if (!problem) {
        const settled = await settle(parsed, {
          name: `主模型 (${picked})`,
          write: async (prompt, label) => {
            reportProgress('llm', label);
            try {
              const fixRes = await byok.generateMultimodalText({
                systemPrompt: ENGINE_REPAIR_CONTRACT,
                userPrompt: prompt,
                attachments: []
              });
              return fixRes?.text || null;
            } catch {
              return null;
            }
          }
        });
        return { ...settled, engineUsed: llmRes.provider, attempts, pictures: [] };
      }
      attempts.push({ name: llmRes?.provider || picked, ran: true, detail: problem });
    } catch (error) {
      attempts.push({ name: picked, ran: true, detail: '请求失败：' + (error?.message || String(error)) });
    }
  }
  return { attempts: [...skipped, ...attempts] };
}

/**
 * What the creator picked for a new game, as far as the request names it: `dimension` `'2d'` or `'3d'`, `orientation`
 * `'landscape'` or `'portrait'`, and for a 2D game how its main character moves, `animation` `'static'`, `'frames'` or
 * `'spine'`. `prompt` is what the writer is told of it; an unknown or missing pick leaves the choice to the brief.
 * `build` is how much of a game an agent in its folder builds now: `'core'`, its first milestone, unless the creator
 * picks `'whole'`.
 */
export function creatorChoices(choices = {}) {
  const build = choices?.build === 'whole' ? 'whole' : 'core';
  const dimension = ['2d', '3d'].includes(choices?.dimension) ? choices.dimension : undefined;
  const orientation = ['landscape', 'portrait'].includes(choices?.orientation) ? choices.orientation : undefined;
  const animation =
    dimension !== '3d' && ['static', 'frames', 'spine'].includes(choices?.animation) ? choices.animation : undefined;
  const hero = '把主角作为 slots 中的第一个槽位，在代码里用 wing.slot2d 使用它';
  const lines = [
    dimension === '3d' &&
      '3D 游戏：用 wingPlay3d 编写；美术槽位用 model3d，通过 wing.slot3d 使用；不要 sprite2d 或 spine2d 槽位。',
    dimension === '2d' &&
      '2D 游戏：用 wingPlay 编写，不用 wingPlay3d；美术槽位用 sprite2d 或 spine2d，通过 wing.slot2d 使用；不要 model3d 槽位。',
    orientation === 'portrait' && '竖屏：舞台宽 450、高 800（9:16），操作和界面按单手竖持来设计。',
    orientation === 'landscape' && '横屏：舞台宽 960、高 540（16:9）。',
    animation === 'spine' && `主角有 Spine 骨骼动画：${hero}，kind 为 spine2d；Wing 会为它生成骨骼。`,
    animation === 'frames' && `主角有序列帧动画：${hero}，kind 为 sprite2d；Wing 会为它生成待机、行走和动作的四态帧。`,
    animation === 'static' && `主角用一张静态图：${hero}，kind 为 sprite2d。`
  ].filter(Boolean);
  return {
    dimension,
    orientation,
    animation,
    build,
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

/** What the creator is told when a later AI wrote what an earlier one could not; empty otherwise. */
function fallbackNotice(written) {
  // An agent left out because it said a while ago that it is not logged in is not reported again.
  const tried = (written.attempts || []).filter(attempt => attempt.ran || !attempt.signedOut);
  if (!written.parsed || !tried.length) return '';
  const reasons = tried.map(attempt => `${attempt.name}：${attempt.detail}`).join('；');
  const remembered = tried.some(attempt => attempt.ran && attempt.signedOut)
    ? '接下来半小时，Wing 会先用其他 AI，不再每次先试没有登录的那个；登录后在「AI 模型中心」保存一次设置，就会立即再用它。'
    : '';
  return `ℹ️ ${reasons}。这次由${written.engineUsed}编写。${remembered}`;
}

/** What Wing saw when it played a changed game, as a line of the reply; empty when it did not play it. */
function playtestLine(playtests = []) {
  if (!playtests.length) return '';
  const played = playtests.filter(round => !round.skipped);
  if (!played.length) return `- **试玩**：跳过（${playtests[0].skipped}）`;
  const last = played.at(-1);
  const seen = last.bootError
    ? `游戏没有启动（${last.bootError}）`
    : last.errors?.length
      ? `页面报错 ${last.errors.length} 条，第一条是「${String(last.errors[0]).slice(0, 100)}」`
      : '没有发现报错';
  const after = last.fixed ? '；AI 看过截图后又改了一次，改后的版本没有再试玩' : '';
  return `- **试玩**：Wing 在浏览器里试玩并截图 ${played.length} 轮，最后一轮${seen}${after}`;
}

/** The circled numbers of milestones, as the reply lists them. */
const STEP_MARKS = ['①', '②', '③', '④', '⑤'];

/**
 * What a project keeps of its plan (`plan.json`): the kind, the scale, the systems and each milestone with what it
 * builds, its systems and whether it is built. `built(index, milestone)` says whether a milestone is built.
 */
function planRecordOf(plan, built) {
  if (!plan) return null;
  return {
    kind: plan.kind,
    scale: plan.scale,
    systems: plan.systems,
    milestones: plan.milestones.map((milestone, index) => ({
      title: milestone.title,
      build: milestone.build,
      systems: milestone.systems,
      done: Boolean(built(index, milestone))
    }))
  };
}

/** What a project keeps of the plan of a game an agent wrote in its folder, with the milestones it built. */
function planRecord(studio) {
  return planRecordOf(studio?.plan, index => studio.milestones?.[index]?.done);
}

/**
 * The game's plan after an edit: `plan.json` as the game now has it, which the edit may have changed, with the
 * milestones built before still built and `builtTitle`, the milestone this edit built, built too. Null without a plan.
 */
function refreshedPlan(dir, previous, builtTitle = '') {
  const done = new Set(
    (previous?.milestones || []).filter(milestone => milestone.done).map(milestone => milestone.title)
  );
  if (builtTitle) done.add(builtTitle);
  const read = readStudioPlan(dir);
  if (read) return planRecordOf(read, (index, milestone) => done.has(milestone.title));
  if (!previous) return null;
  return {
    ...previous,
    milestones: previous.milestones.map(milestone => ({ ...milestone, done: done.has(milestone.title) }))
  };
}

/** The index of the first milestone of a project's plan not yet built; -1 when there is none. */
function nextMilestone(plan) {
  return (plan?.milestones || []).findIndex(milestone => !milestone.done);
}

/**
 * What the reply says of a game's plan: its scale, its systems, each milestone as built or still to come, and the next
 * one to ask for. Empty lines for a game without a plan.
 */
function planLines(record) {
  if (!record) return [];
  const steps = record.milestones.map(
    (milestone, index) => `${STEP_MARKS[index] || `${index + 1}.`}${milestone.title} ${milestone.done ? '✅' : '⏭'}`
  );
  const next = record.milestones[nextMilestone(record)];
  return [
    record.scale ? `- **规模**：${record.scale}` : '',
    record.systems.length ? `- **系统**：${record.systems.map(system => system.name).join('、')}` : '',
    `- **搭建步骤**：${steps.join('  ')}`,
    next
      ? `- **下一步**：「${next.title}」。在副导演台点「🧱 搭建这一步」，或在导播台说「继续搭建」；游戏每一步都能玩，不满意可以回滚`
      : ''
  ].filter(Boolean);
}

/**
 * Whether the creator asks for the next milestone of the game's plan in words, as in「继续搭建」or「做下一步」.
 */
export function nextStepRequest(prompt) {
  // 「继续做」alone asks for the next step;「继续做战斗特效」is an edit.
  return /^\s*(?:请)?\s*(?:(?:继续|接着)\s*(?:搭建|往下做|下一步)|(?:继续|接着)\s*做(?:下去|下一步)?\s*[。.!！]?\s*$|(?:搭建|做)下一步|下一步\s*[。.!！]?\s*$)/.test(
    String(prompt ?? '')
  );
}

/**
 * What the creator is told of an edit an agent made on a copy of the game: what the agent says changed, then what
 * Wing did and saw, which the agent cannot report.
 */
function studioEditReply(edit) {
  const [said, ...later] = edit.answers || [];
  if (edit.unchanged) {
    return `ℹ️ ${edit.engineUsed}看过游戏后没有改动任何文件，所以没有生成新版本。${said ? `它的回复：${said}` : ''}`;
  }
  const engine = !edit.engineChecked
    ? ''
    : edit.engineProblems?.length
      ? `- **引擎检查**：还有 ${edit.engineProblems.length} 处调用与引擎接口不符（见上方）`
      : '- **引擎检查**：按白鹭引擎 7 的类型声明检查通过';
  const words = [said || '已按你的要求修改。', ...later.map(line => `试玩后又改了：${line}`)].join('\n');
  const facts = [
    `- **改动**：${edit.engineUsed}在游戏的副本里改了 ${edit.changed.length} 个文件，检查和试玩之后放回游戏（见下方）`,
    engine,
    playtestLine(edit.playtests)
  ]
    .filter(Boolean)
    .join('\n');
  return `${words}\n\n${facts}`;
}

/**
 * Whether the creator asks for the whole game anew, as in「重新生成这个游戏」or「重做一遍，节奏快一点」: `{ extra }`, what
 * they add, or null. A request to redo a part, as in「重新生成主角的图片」, is an edit.
 */
export function regenerateRequest(prompt) {
  const text = String(prompt ?? '').trim();
  const chinese =
    /^(?:请|帮我|麻烦你?)?\s*(?:(?:把|将)\s*)?(?:这个|整个|这款)?(?:游戏|作品)?\s*(?:重新生成|重新制作|重新做|重做|重写|重新写|重新编写|推倒重来|从头(?:再)?(?:做|写|生成|开始|来过?))\s*(?:一[遍下次个版])?\s*(?:这个|整个|这款)?(?:游戏|作品)?\s*(?:吧|一下)?\s*(?:$|[，,。.!！;；:：\n]\s*([\s\S]*)$)/.exec(
      text
    );
  const english =
    /^(?:please\s+)?(?:regenerate|rebuild|remake|start over)(?:\s+(?:the|this)\s+game)?\s*(?:$|[,.;:!\n]\s*([\s\S]*)$)/i.exec(
      text
    );
  const found = chinese || english;
  return found ? { extra: String(found[1] || '').trim() } : null;
}

/**
 * Whether a request of the director's desk makes the game anew (`regenerateRequest`): only when nothing is marked on
 * the stage, picked on it or attached, which make it an edit of what they point at.
 */
export function regenerationOf({ prompt, marks = null, selectedEntity = null, attachments = [] }) {
  if (marks || selectedEntity || (Array.isArray(attachments) && attachments.length)) return null;
  return regenerateRequest(prompt);
}

/** Raises the error that tells the creator no AI wrote the game, when an AI was chosen or tried. */
function refuseWithoutAi(attempts, what) {
  if (!attempts.length) return;
  const ran = attempts.some(attempt => attempt.ran);
  const reasons = attempts.map(attempt => `${attempt.name}：${attempt.detail}`).join('；');
  throw new WingAiError(
    ran ? 'AI_GENERATION_FAILED' : 'AI_UNAVAILABLE',
    `${what}没有完成，因为 AI 不可用（${reasons}）。Wing 没有用离线模板代替你的描述；处理好后再试一次。`,
    attempts
  );
}

/** What a local agent says when it is not logged in. */
const SIGNED_OUT = /not logged in|please run \/login|codex login|log ?in required|unauthori[sz]ed/i;

/** The last lines of the first of `outputs` that says anything. */
function agentSaid(outputs) {
  const first = outputs.map(output => String(output ?? '').trim()).find(Boolean) || '';
  return first.split('\n').slice(-3).join(' ').trim().slice(0, 300);
}

/**
 * Why a local agent wrote nothing, in its own words: the first of `outputs` that says anything. An agent may print its
 * error on either stream: Claude Code, for one, answers "Not logged in · Please run /login" on standard output.
 */
export function agentFailure(code, ...outputs) {
  const said = agentSaid(outputs);
  if (SIGNED_OUT.test(said)) {
    return `没有登录（它的回复：“${said}”）。请先用它登录，或在「AI 模型中心」改选其他 AI`;
  }
  if (code === 0) return '没有输出任何内容';
  return said ? `运行失败（退出码 ${code}）：${said}` : `运行失败：退出码 ${code}`;
}

/** How long Wing asks other agents first after one answered that it is not logged in. */
const SIGNED_OUT_MS = 30 * 60 * 1000;

/**
 * The local agents that answered that they are not logged in. While AI Center leaves the choice of agent to Wing and
 * another way to write remains, Wing does not ask them again for half an hour, or until AI Center's settings are
 * saved or an agent is tested there: the creator is told once, not at every edit.
 */
export class SignedOutAgents {
  constructor(ms = SIGNED_OUT_MS) {
    this.ms = ms;
    this.since = new Map();
  }

  static key(cli) {
    return `${cli.id}|${cli.binaryPath || ''}`;
  }

  add(cli) {
    this.since.set(SignedOutAgents.key(cli), Date.now());
  }

  has(cli) {
    const key = SignedOutAgents.key(cli);
    const at = this.since.get(key);
    if (at === undefined) return false;
    if (Date.now() - at < this.ms) return true;
    this.since.delete(key);
    return false;
  }

  clear() {
    this.since.clear();
  }

  /**
   * `clis` without those signed out, and what is said of each left out, when Wing chooses the agent and something
   * else can write (`others`, or an agent left in the list); otherwise every one of `clis`.
   */
  choose(clis, { auto = true, others = false } = {}) {
    const left = clis.filter(cli => !this.has(cli));
    if (!auto || left.length === clis.length || (!left.length && !others)) return { clis, skipped: [] };
    return {
      clis: left,
      skipped: clis
        .filter(cli => !left.includes(cli))
        .map(cli => ({
          name: cli.name,
          ran: false,
          signedOut: true,
          detail: '不久前回复没有登录，这次没有再试。请先用它登录，或在「AI 模型中心」改选其他 AI'
        }))
    };
  }
}

/** The first line of what an agent says, without Markdown marks. */
function headline(text) {
  const line =
    String(text ?? '')
      .split('\n')
      .map(part => part.trim())
      .find(Boolean) || '';
  return line
    .replace(/^#+\s*/, '')
    .replace(/\*\*|__|`/g, '')
    .slice(0, 120);
}

const CJK = /[㐀-鿿]/u;

/** What the creator is told while an agent thinks in words they may not read. */
const THINKING_NOTE = '正在构思玩法与画面';

/**
 * What a command an agent runs does, in plain words. The command itself, its shell and its paths are never shown: a
 * file is named only when it lies outside the hidden folders an agent keeps its own things in.
 */
export function describeAgentCommand(command) {
  let text = String(command ?? '');
  const wrapped = /\s-(?:Command|c)\s+(['"])([\s\S]*)\1\s*$/i.exec(text);
  if (wrapped) text = wrapped[2];
  const file = /([\w-]+(?:\.[\w-]+)*\.(?:md|txt|mjs|cjs|js|ts|json|html|css))(?=['"\s]|$)/i.exec(text)?.[1];
  const named = file && !/(?:^|[\\/])\.[\w-]+[\\/]/.test(text) ? `「${file}」` : '';
  if (/\b(?:Get-Content|gc|cat|type|head|tail|more|less|sed)\b/i.test(text)) return '查阅资料' + named;
  if (/\b(?:rg|grep|Select-String|sls|findstr)\b/i.test(text)) return '搜索资料';
  if (/\b(?:Get-ChildItem|gci|ls|dir|find|tree)\b/i.test(text)) return '浏览文件夹';
  if (/\b(?:node|npm|npx|pnpm|tsc)\b/i.test(text)) return '试运行检查';
  return '做一项准备工作';
}

/** What a tool Claude Code uses does, in plain words. */
function describeClaudeTool(block) {
  const input = block.input || {};
  if (block.name === 'Bash' || block.name === 'PowerShell') return describeAgentCommand(input.command);
  if (block.name === 'Read') return describeAgentCommand(`cat "${input.file_path ?? ''}"`);
  if (block.name === 'Grep' || block.name === 'Glob') return '搜索资料';
  if (block.name === 'WebSearch') return headline(input.query) ? '上网搜索：' + headline(input.query) : '上网搜索';
  if (block.name === 'WebFetch') return '查阅网页';
  return '使用工具';
}

/** A line the agent wrote for the creator: Chinese, and not its answer. */
function narration(text) {
  const line = headline(text);
  return line && CJK.test(line) && !/[{}`]/.test(line) ? line : '';
}

/** What an agent's thinking tells the creator: its first line when it thinks in Chinese, otherwise that it thinks. */
function thinking(text) {
  const line = headline(text);
  return line && CJK.test(line) ? '构思：' + line : THINKING_NOTE;
}

/** An agent's plan as steps: Codex's to-do list or Claude Code's TodoWrite. */
function planSteps(items, done) {
  const steps = (Array.isArray(items) ? items : [])
    .map(item => ({ text: headline(item?.text ?? item?.content), done: done(item) }))
    .filter(step => step.text);
  return steps.length ? steps : undefined;
}

/**
 * Reads one event of a local agent's JSON stream: lines the creator can watch (`notes`), the agent's plan (`plan`),
 * text it has just written (`delta`), its final answer (`final`) or why it stopped (`failure`). Codex writes `codex
 * exec --json` events and Claude Code `--output-format stream-json` events; any other event reads as nothing. What the
 * creator reads is plain: an agent's commands are described, never shown.
 */
export function readAgentEvent(kind, event) {
  if (!event || typeof event !== 'object') return {};
  const said = line => (line ? { notes: [line] } : {});
  if (kind === 'codex') {
    const item = event.item || {};
    if (event.type === 'turn.started') return said('开始构思这款游戏');
    if (event.type === 'turn.failed') return { failure: String(event.error?.message || '这一轮没有完成') };
    if (event.type === 'error') return { failure: String(event.message || '出错了') };
    if (item.type === 'todo_list' && event.type?.startsWith('item.')) {
      const plan = planSteps(item.items, step => Boolean(step?.completed));
      return plan ? { plan } : {};
    }
    if (event.type === 'item.completed' && item.type === 'reasoning') return said(thinking(item.text));
    if (event.type === 'item.completed' && item.type === 'agent_message') {
      return { final: String(item.text ?? ''), ...said(narration(item.text)) };
    }
    if (event.type === 'item.started' && item.type === 'command_execution') {
      return said(describeAgentCommand(item.command));
    }
    if (event.type === 'item.started' && item.type === 'web_search') {
      return said(headline(item.query) ? '上网搜索：' + headline(item.query) : '上网搜索');
    }
    if (event.type === 'item.started' && item.type === 'mcp_tool_call') return said('使用工具');
    // A picture Codex drew with its image tool: Codex keeps the file and says where, or carries the picture itself.
    if (item.type === 'image_generation' && event.type === 'item.started') return said('开始画一张图');
    if (item.type === 'image_generation' && event.type === 'item.completed') {
      const saved = item.saved_path ?? item.savedPath ?? item.path;
      if (typeof saved === 'string' && saved) return { picture: { path: saved } };
      if (typeof item.result === 'string' && item.result.length > 100) return { picture: { base64: item.result } };
      return {};
    }
    return {};
  }
  if (kind === 'claude') {
    if (event.type === 'system' && event.subtype === 'init') return said('开始构思这款游戏');
    if (event.type === 'stream_event') {
      // Thinking is told as it begins: the whole message, its thinking included, arrives only after it is written.
      if (event.event?.type === 'content_block_start' && event.event.content_block?.type === 'thinking') {
        return said(THINKING_NOTE);
      }
      const delta = event.event?.delta;
      return delta?.type === 'text_delta' ? { delta: String(delta.text ?? '') } : {};
    }
    if (event.type === 'assistant') {
      const notes = [];
      let plan;
      for (const block of event.message?.content || []) {
        if (block.type === 'text') notes.push(narration(block.text));
        else if (block.type === 'tool_use' && block.name === 'TodoWrite') {
          plan = planSteps(block.input?.todos, step => step?.status === 'completed');
        } else if (block.type === 'tool_use') notes.push(describeClaudeTool(block));
      }
      const kept = notes.filter(Boolean);
      return { ...(kept.length ? { notes: kept } : {}), ...(plan ? { plan } : {}) };
    }
    if (event.type === 'result') {
      return event.is_error
        ? { failure: String(event.result || event.subtype || '出错了') }
        : { final: String(event.result ?? '') };
    }
  }
  return {};
}

/** How many lines of game code apart Wing tells the creator how far an answer it watches being written has got. */
const CODE_LINES_STEP = 40;

/**
 * Milestones of an answer that arrives as it is written, as Claude Code streams it: the game's name, the code begun and
 * how many lines of it, the feel settings and the replaceable art. `seen` keeps what was told.
 */
export function answerMilestones(text, seen) {
  const notes = [];
  const once = (key, note) => {
    if (seen.has(key)) return;
    seen.add(key);
    notes.push(note);
  };
  const title = /"title"\s*:\s*"((?:[^"\\]|\\.){1,40})"/.exec(text);
  if (title) once('title', `定下游戏名《${title[1].replace(/\\(.)/g, '$1')}》`);
  const code = text.indexOf('"gameMjs"');
  if (code >= 0) {
    once('code', '开始写游戏代码');
    const lines = text.slice(code).split('\\n').length - 1;
    const reached = Math.floor(lines / CODE_LINES_STEP) * CODE_LINES_STEP;
    if (reached > 0) once('lines-' + reached, `游戏代码已写到第 ${reached} 行`);
  }
  if (/"tuning"\s*:/.test(text)) once('tuning', '设定手感参数');
  if (/"slots"\s*:/.test(text)) once('slots', '列出可替换的美术与音效');
  return notes;
}

/** Where Codex keeps its own files, the pictures it draws among them. */
function codexHome() {
  return process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
}

/**
 * The pictures a Codex session drew, oldest first, when its events did not say where they are: Codex keeps them in
 * a folder named after the session.
 */
function codexSessionPictures(threadId) {
  if (!threadId || !/^[\w-]+$/.test(threadId)) return [];
  const dir = path.join(codexHome(), 'generated_images', threadId);
  try {
    return fs
      .readdirSync(dir)
      .filter(name => /\.(png|jpe?g|webp)$/i.test(name))
      .map(name => path.join(dir, name))
      .sort((a, b) => fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs);
  } catch {
    return [];
  }
}

/**
 * Runs a local agent on the specification and resolves with its answer or why it gave none. Codex and Claude Code
 * stream JSON events: what they are doing and how much they have written reach `onActivity` while they work. Any other
 * agent, or one whose events cannot be read, answers in plain text.
 *
 * `images` are reference pictures the agent looks at: Codex receives them with its prompt, and any other agent is
 * told where they are (Claude Code may read their folders). The answer carries `pictures`, the files of the pictures
 * Codex drew with its image tool, in the order it drew them.
 *
 * With `write`, Codex or Claude Code works in `cwd` as a developer would: it reads and writes the files there and
 * answers in a line. Its session is kept, and the answer carries it as `session`; `resume` continues that session
 * with a new request, as Wing does after it has checked and played the game.
 */
function tryRunLocalAgentCli(
  cliPath,
  kind,
  promptText,
  cwd,
  { timeoutMs = AGENT_CLI_TIMEOUT_MS, onActivity, images = [], write = false, resume = '' } = {}
) {
  return new Promise(resolve => {
    const stdinInstruction = write
      ? 'Read the full task from stdin, then do it in the current folder: read and write its files. Answer in one line.'
      : 'Read the full specification from stdin and output ONLY the requested JSON code block.';
    const lastMessageFile =
      kind === 'codex'
        ? path.join(os.tmpdir(), `wing-agent-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`)
        : null;
    const references = images.filter(file => fs.existsSync(file));
    if (references.length && kind !== 'codex') {
      promptText += `\n\nReference pictures the creator chose; look at each one before you answer:\n${references
        .map(file => '- ' + file)
        .join('\n')}`;
    }
    let args = [];
    if (kind === 'claude') {
      args = ['-p', stdinInstruction, '--output-format', 'stream-json', '--verbose', '--include-partial-messages'];
      // A writing session may read, search and change the files of its folder, and nothing else.
      if (write) {
        args.push('--permission-mode', 'acceptEdits');
        args.push('--allowedTools', 'Read', 'Write', 'Edit', 'MultiEdit', 'Glob', 'Grep', 'LS');
      }
      if (resume) args.push('--resume', resume);
      const outside = references.filter(file => !path.resolve(file).startsWith(path.resolve(cwd) + path.sep));
      const folders = [...new Set(outside.map(file => path.dirname(file)))];
      if (folders.length) args.push('--add-dir', ...folders);
    } else if (kind === 'codex' && write) {
      // Codex writes the files of its folder and nothing outside it; the session is kept so Wing can continue it.
      args = resume
        ? ['exec', 'resume', '--skip-git-repo-check', '-c', 'sandbox_mode="workspace-write"']
        : ['exec', '--skip-git-repo-check', '--sandbox', 'workspace-write'];
      args.push('--json', '--output-last-message', lastMessageFile);
      for (const file of references) if (PICTURE_TYPES[path.extname(file).toLowerCase()]) args.push('--image', file);
      if (resume) args.push(resume);
      args.push('-');
    } else if (kind === 'codex') {
      // Codex only reads the specification and answers: no repository check, no writes, no saved session.
      args = [
        'exec',
        '--skip-git-repo-check',
        '--sandbox',
        'read-only',
        '--ephemeral',
        '--json',
        '--output-last-message',
        lastMessageFile,
        '-'
      ];
      // Codex looks at raster pictures only; an SVG reference is left out.
      for (const file of references) if (PICTURE_TYPES[path.extname(file).toLowerCase()]) args.push('--image', file);
    } else if (kind === 'gemini' || kind === 'qwen') {
      args = ['-p', stdinInstruction];
    } else if (kind === 'opencode') {
      args = ['run', stdinInstruction];
    } else {
      args = ['-p', stdinInstruction];
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    // What the event stream says: the plain lines among it, the text written so far, the answer and any failure.
    let pending = '';
    let plain = '';
    let written = 0;
    let final = '';
    let failure = '';
    let reportedAt = 0;
    let lastNote = '';
    // The answer as it streams in, read for milestones every thousand characters or so.
    let answer = '';
    let answerReadAt = 0;
    const milestones = new Set();
    // The session Codex or Claude Code starts, and the pictures Codex says it drew.
    let threadId = '';
    let sessionId = '';
    const pictures = [];
    const report = ({ note, plan } = {}) => {
      if (!onActivity) return;
      if (note === lastNote) note = undefined;
      const now = Date.now();
      if (!note && !plan && now - reportedAt < AGENT_ACTIVITY_INTERVAL_MS) return;
      reportedAt = now;
      if (note) lastNote = note;
      try {
        onActivity({ chars: written, ...(note ? { note } : {}), ...(plan ? { plan } : {}) });
      } catch {}
    };
    const streams = kind === 'codex' || kind === 'claude';
    const readLine = line => {
      // An event is a line holding one object with a `type`; a game written as one line of JSON is not one.
      let event = null;
      if (streams && line.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(line);
          if (typeof parsed?.type === 'string') event = parsed;
        } catch {}
      }
      if (!event) {
        plain += line + '\n';
        return;
      }
      if (event.type === 'thread.started' && typeof event.thread_id === 'string') threadId = event.thread_id;
      if (kind === 'claude' && typeof event.session_id === 'string' && event.session_id) sessionId = event.session_id;
      const read = readAgentEvent(kind, event);
      if (read.picture) {
        pictures.push(read.picture);
        report({ note: `画好第 ${pictures.length} 张图` });
      }
      if (read.final !== undefined) final = read.final;
      if (read.failure) failure = read.failure;
      // The end of a streamed answer is read for what it adds since the last thousand characters.
      if (read.final !== undefined && answer.length > answerReadAt) {
        answerReadAt = answer.length;
        for (const note of answerMilestones(answer, milestones)) report({ note });
      }
      if (read.plan) report({ plan: read.plan });
      for (const note of read.notes || []) report({ note });
      if (read.delta) {
        written += read.delta.length;
        answer += read.delta;
        if (answer.length - answerReadAt >= 1000) {
          answerReadAt = answer.length;
          for (const note of answerMilestones(answer, milestones)) report({ note });
        }
        report();
      }
    };
    const takeAnswer = () => {
      let fromFile = '';
      if (lastMessageFile) {
        try {
          fromFile = fs.readFileSync(lastMessageFile, 'utf8');
        } catch {}
        fs.rm(lastMessageFile, { force: true }, () => {});
      }
      return fromFile.trim() ? fromFile : final.trim() ? final : plain;
    };
    // The files of the pictures drawn: where Codex said, a picture it carried written out, or its session's folder.
    const takePictures = () => {
      const files = pictures
        .map((picture, index) => {
          if (picture.path) return fs.existsSync(picture.path) ? picture.path : null;
          const file = path.join(os.tmpdir(), `wing-picture-${process.pid}-${Date.now()}-${index}.png`);
          try {
            fs.writeFileSync(file, Buffer.from(picture.base64, 'base64'));
            return file;
          } catch {
            return null;
          }
        })
        .filter(Boolean);
      return files.length ? files : kind === 'codex' ? codexSessionPictures(threadId) : [];
    };
    const nodeDir = path.dirname(process.execPath);
    const useCmdShim = process.platform === 'win32' && !/\.exe$/i.test(cliPath);
    const execBin = useCmdShim ? process.env.ComSpec || 'cmd.exe' : cliPath;
    const execArgs = useCmdShim ? ['/d', '/c', cliPath, ...args] : args;
    const child = spawn(execBin, execArgs, {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, PATH: `${nodeDir}${path.delimiter}${process.env.PATH || ''}` },
      windowsHide: true
    });
    try {
      child.stdin?.write(promptText, 'utf8');
      child.stdin?.end();
    } catch {}
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          child.kill();
        } catch {}
        if (lastMessageFile) fs.rm(lastMessageFile, { force: true }, () => {});
        resolve({ ok: false, timedOut: true, error: `没有在 ${Math.round(timeoutMs / 60000)} 分钟内完成` });
      }
    }, timeoutMs);
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', chunk => {
      stdout += chunk;
      pending += chunk;
      const lines = pending.split('\n');
      pending = lines.pop();
      for (const line of lines) readLine(line);
    });
    child.stderr?.on('data', chunk => {
      stderr += chunk;
    });
    child.on('error', err => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        if (lastMessageFile) fs.rm(lastMessageFile, { force: true }, () => {});
        resolve({ ok: false, error: '无法启动：' + err.message });
      }
    });
    child.on('close', code => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        if (pending) readLine(pending);
        const text = takeAnswer();
        if (code === 0 && text.trim()) {
          resolve({ ok: true, text, pictures: takePictures(), session: threadId || sessionId || resume });
        } else {
          const outputs = [failure, stderr, plain, stdout];
          resolve({
            ok: false,
            error: agentFailure(code, ...outputs),
            signedOut: SIGNED_OUT.test(agentSaid(outputs))
          });
        }
      }
    });
  });
}

/**
 * Applies deep gameplay & feel evolutions when neither CLI nor BYOK key is active yet,
 * so natural-language gameplay design iterations work 100% live out-of-the-box!
 */
function applyBuiltinSurgicalEdit({ project, code, tuning, prompt, selectedEntity }) {
  const p = String(prompt || '');
  let nextCode = code;
  const nextTuning = structuredClone(tuning);
  const notes = [];

  // 1. Numeric/directional tuning adjustments
  const faster = /快|加速|提速|faster|speed up/i.test(p);
  const slower = /慢|减速|降速|slower|slow down/i.test(p);
  const easier = /简单|容易|宽松|放大判定|惬意|easier|forgiving/i.test(p);
  const harder = /难|刺激|紧凑|高难|harder|intense/i.test(p);

  for (const param of nextTuning.parameters || []) {
    if (selectedEntity?.tunableKeys?.length && !selectedEntity.tunableKeys.includes(param.key) && !easier && !harder) {
      continue;
    }
    if (/speed|rate|boost/i.test(param.key)) {
      if (faster) {
        param.value = Math.min(param.max, Number((param.value * 1.22).toFixed(2)));
        notes.push(`上调「${param.label}」至 ${param.value}`);
      } else if (slower) {
        param.value = Math.max(param.min, Number((param.value * 0.82).toFixed(2)));
        notes.push(`回调「${param.label}」至 ${param.value}`);
      }
    }
    if (/window|radius|reveal|range|magnet|paddle/i.test(param.key)) {
      if (easier || /大|宽|远/.test(p)) {
        param.value = Math.min(param.max, Number((param.value * 1.28).toFixed(2)));
        notes.push(`扩大「${param.label}」至 ${param.value}`);
      } else if (harder || /小|严|窄/.test(p)) {
        param.value = Math.max(param.min, Number((param.value * 0.78).toFixed(2)));
        notes.push(`收紧「${param.label}」至 ${param.value}`);
      }
    }
    if (/lead|warn/i.test(param.key) && /提前|早|半秒|预警/.test(p)) {
      param.value = Math.min(param.max, Number((param.value + 0.35).toFixed(2)));
      notes.push(`延长「${param.label}」至 ${param.value}s`);
    }
  }

  // 2. Signature Project Gameplay Evolutions
  if (
    /飞鱼|鱼群|银河|彩蛋|满月.*鱼/.test(p) &&
    project.id === 'catch-the-moon' &&
    !nextCode.includes('moon-fish-finale')
  ) {
    nextCode = nextCode.replace(
      "statusLabel.text = '🌕 连续接住！小海豹把璀璨满月顶回了夜空！';",
      `statusLabel.text = '🌕 满月升空！银河飞鱼群跃出舞台谢幕！';
            for (let fi = 0; fi < 8; fi++) {
              const fish = game.sprite(fg => {
                fg.beginFill(0x7dd3fc, 0.9).drawEllipse(-14, -6, 28, 12).endFill();
                fg.beginFill(0xfef08a).moveTo(-14, 0).lineTo(-24, -8).lineTo(-24, 8).endFill();
              });
              fish.x = 120 + fi * 95;
              fish.y = 470;
              wing.tag(fish, { id: 'moon-fish-finale-' + fi, label: '月光谢幕飞鱼', role: 'fx' });
              game.tween(fish).to({ y: 190 + (fi % 3) * 35, rotation: -18 }, 0.9 + fi * 0.08, 'backOut');
            }`
    );
    notes.push('已植入「满月银河飞鱼群跃起谢幕」终章演出代码');
  }

  if (
    /双子|快速星珠|双倍星尘|第二阶段/.test(p) &&
    project.id === 'catch-the-moon' &&
    !nextCode.includes('goldenRapidPearl')
  ) {
    nextCode = nextCode.replace(
      'pearlVy = fallSpeed;',
      `const goldenRapidPearl = streak >= 1;
        pearlVy = goldenRapidPearl ? fallSpeed * 1.25 : fallSpeed;
        if (goldenRapidPearl) {
          wing.juice.popup(pearl.x, 155, '⚡ 疾速双倍星珠!', { color: 0xfde047, size: 18 });
          game.burst(pearl.x, 128, { color: 0xfacc15, count: 14, speed: 160, life: 0.4 });
        }`
    );
    notes.push('已加入连顶后的「金色疾速流星珠」二阶段变速挑战与街机飘字');
  }

  if (/芦苇|隐身|藏|掩护/.test(p) && project.id === 'mist-ferry' && !nextCode.includes('reed-shelter-zone')) {
    nextCode = nextCode
      .replace(
        "wing.tag(dock, { id: 'harbor-beacon', label: '对岸灯楼渡口', role: 'goal' });",
        `wing.tag(dock, { id: 'harbor-beacon', label: '对岸灯楼渡口', role: 'goal' });
    const reedZone = game.sprite(rg => {
      rg.beginFill(0x14532d, 0.48).drawCircle(0, 0, 58).endFill();
      rg.lineStyle(2, 0x4ade80, 0.55).drawCircle(0, 0, 58);
    });
    reedZone.x = 430; reedZone.y = 355;
    wing.tag(reedZone, { id: 'reed-shelter-zone', label: '青芦苇隐蔽湾', role: 'shelter' });
    dock.__reedZone = reedZone;`
      )
      .replace(
        'if (beastChasing > 0 && beastWarnTimer <= 0) {',
        `const inReeds = dock.__reedZone && Math.hypot(boat.x - dock.__reedZone.x, boat.y - dock.__reedZone.y) < 58;
    if (inReeds) { boat.alpha = 0.52; beastChasing = Math.max(0, beastChasing - dt * 2.5); } else { boat.alpha = 1; }
    if (beastChasing > 0 && beastWarnTimer <= 0 && !inReeds) {`
      );
    notes.push('已在河道中央新增「青芦苇隐蔽湾」，驶入后半透明敛息并快速甩脱河灵追踪');
  }

  // 3. Universal Anti-Toy Roguelite 3-Choice Perk Draft Injector!
  if (/肉鸽|三选一|卡牌|觉醒|构筑|流派|draftCards/i.test(p) && !nextCode.includes('draftCards')) {
    nextCode = nextCode
      .replace(
        /setup\s*\(\s*game\s*,\s*wing\s*\)\s*\{/,
        `setup(game, wing) {\n    wing.__perkHits = 0; wing.__perkTriggered = false;`
      )
      .replace(
        /wing\.emitEvent\(\s*['"]hit['"]\s*,\s*([^)]+)\);/,
        `wing.emitEvent('hit', $1);
        wing.__perkHits = (wing.__perkHits || 0) + 1;
        if (wing.__perkHits === 2 && !wing.__perkTriggered) {
          wing.__perkTriggered = true;
          wing.juice.draftCards('🎴 战技突破 · 选择本局构筑流派', [
            { id: 'fury', icon: '⚡', tag: '节奏狂飙', name: '超频狂热律动', desc: '配乐进入高燃态，每次命中额外绽放黄金星尘暴击' },
            { id: 'grace', icon: '🎯', tag: '容错加持', name: '星辉共鸣扩域', desc: '关键判定与感知反馈更从容，连击高潮更易达成' },
            { id: 'finale', icon: '🌟', tag: '演出升华', name: '华彩巨星喝彩', desc: '触发华丽横幅宣告与双倍粒子烟花正反馈' }
          ], (picked) => {
            wing.__activePerk = picked.id;
            game.music.intensity = 0.92;
            wing.juice.banner('✨ 已觉醒：' + picked.name, picked.desc, '#fde047', 1.6);
          });
        }`
      );
    notes.push('已植入局中「🎴 三选一肉鸽战技觉醒卡牌（支持键 1/2/3 快选）」，每局可走出不同强化流派');
  }

  // 4. Universal Arcade Juice Injector (Floating Popups + HitStop + Shake!)
  if (
    /粒子|震|打击感|爽|连击|飘字|跳字|果冻|特效|正反馈|juice/i.test(p) &&
    !nextCode.includes('/* wing-arcade-juice */')
  ) {
    nextCode = nextCode.replace(
      /wing\.emitEvent\(\s*['"]hit['"]\s*,\s*([^)]+)\);/,
      `/* wing-arcade-juice */ wing.emitEvent('hit', $1);
        wing.juice.popup(${project.width ? Math.round(project.width / 2) : 480}, ${project.height ? Math.round(project.height * 0.36) : 200}, '✨ 暴击连奏!', { color: 0xfde047, size: 20 });
        game.shake(5, 0.16);`
    );
    notes.push('已注入「街机暴击跳字飘字 + 顿帧微震」多维视听打击感');
  }

  if (!notes.length) {
    for (const param of (nextTuning.parameters || []).slice(0, 1)) {
      const nudged = Math.min(param.max, Math.max(param.min, Number((param.value * 1.08).toFixed(2))));
      if (nudged !== param.value) {
        param.value = nudged;
        notes.push(`围绕「${selectedEntity?.label || project.title}」精调了「${param.label}」(${param.value})`);
      }
    }
    if (!notes.length) {
      notes.push(`已记录你针对「${selectedEntity?.label || project.title}」的深度设计意图并同步至作品设定集`);
    }
  }

  return {
    gameMjs: nextCode,
    tuning: nextTuning,
    summary: `已完成玩法进化：${notes.join('；')}。（可在舞台下方点击「⏪ 重放刚才 5s 操作对比」直观检验手感升级！）`
  };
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
   * what `runAiAttempts` returns; when no AI answered, the creator is told why.
   */
  async runDesignStep({ prompt, images = [], accept, label }) {
    const written = await runAiAttempts({
      byok: this.byok,
      status: this.byok.getPublicStatus(),
      localClis: this.byok.resolveLocalClis(),
      reportProgress: (phase, detail, extra) => this.reportProgress(null, phase, detail, extra),
      cliPrompt: cli => prompt(cli.id),
      images,
      cwd: this.gamesRoot,
      systemPrompt: DESIGN_PARTNER_ROLE,
      userPrompt: prompt('llm'),
      attachments: images.map(pictureAttachment).filter(Boolean),
      accept,
      signedOut: this.signedOut,
      cliLabel: name => `💻 正在由本机 ${name} ${label}…`,
      llmLabel: name => `✍️ 正在请主模型 (${name}) ${label}…`
    });
    if (written.parsed) return written;
    refuseWithoutAi(written.attempts, label);
    throw new WingAiError(
      'AI_UNAVAILABLE',
      '分步创作要由 AI 完成，现在没有可用的 AI。请在「AI 模型中心」连接 Codex、Claude Code 或模型 API 后再试，也可以改用一键生成。',
      []
    );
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
    try {
      const prepared = prepareStudioWorkspace({
        dir,
        mode,
        width,
        height,
        brief,
        choicesPrompt: picked.prompt,
        guidedPrompt: guided?.prompt || '',
        memoryBrief,
        references: [...uploads.images, ...(guided?.images || [])],
        build: picked.build
      });
      const raw = this.byok.loadRawConfig?.() || {};
      const rounds = Number.isInteger(raw.studioReviewRounds)
        ? Math.max(0, Math.min(4, raw.studioReviewRounds))
        : STUDIO_REVIEW_ROUNDS;
      const outcome = await runStudio({
        dir,
        task: prepared.task,
        starter: prepared.starter,
        references: prepared.references,
        kind: cli.id,
        previewId: studioId,
        rounds,
        width,
        height,
        // The core of the game first, unless the creator asked for the whole game at once.
        through: picked.build === 'whole' ? Infinity : 1,
        ...this.studioRunners({
          cli,
          studioId,
          dir,
          width,
          height,
          progressId,
          writing:
            picked.build === 'whole'
              ? `💻 正在由本机 ${cli.name} 阅读引擎文档与案例，为游戏定计划：要有哪些系统、分几步做（整个游戏会分几步搭完，大一些的游戏可能要半小时以上）…`
              : `💻 正在由本机 ${cli.name} 阅读引擎文档与案例，为游戏定计划：要有哪些系统、分几步做（这次先做核心玩法，其余的之后逐步搭建）…`
        })
      });
      if (!outcome.ok) {
        fs.rmSync(dir, { recursive: true, force: true });
        this.studioDirs.delete(studioId);
        return { ok: false, error: outcome.error, signedOut: outcome.signedOut };
      }
      finishStudioWorkspace(dir);
      return { ok: true, dir, studioId, ...outcome, engineUsed: '本机 ' + cli.name };
    } catch (error) {
      fs.rmSync(dir, { recursive: true, force: true });
      this.studioDirs.delete(studioId);
      return { ok: false, error: '工作区出错：' + (error?.message || String(error)) };
    } finally {
      uploads.dispose();
    }
  }

  /**
   * How the studio runs an agent in `dir`, played on the stage as `studioId`, and checks its work: the agent's turns,
   * the engine check (leaving out the problems in `known`, which the game had before an edit) and the playtests.
   * Progress is reported for `progressId`, the game being changed, or a new game when null.
   */
  studioRunners({ cli, studioId, dir, width, height, progressId = null, writing, known = new Set() }) {
    const tell = (phase, detail, extra = {}) =>
      this.reportProgress(progressId, phase, detail, { agent: cli.name, ...extra });
    return {
      report: tell,
      run: (prompt, { resume = '', images = [] } = {}) => {
        tell('cli', resume ? `🔧 正在由本机 ${cli.name} 按检查结果修改游戏…` : writing);
        return tryRunLocalAgentCli(cli.binaryPath, cli.id, `${prompt}\n\n${STUDIO_NARRATION_RULE}`, dir, {
          write: true,
          resume,
          images,
          onActivity: activity => tell('cli-activity', '', activity)
        });
      },
      checkEngine: async folder => {
        const checked = await checkProjectEngineUse(folder);
        const problems = checked.problems.filter(found => !known.has(engineProblemKey(found)));
        return {
          ...checked,
          problems,
          prompt: `${ENGINE_REPAIR_CONTRACT}\n\nPROBLEMS:\n${describeEngineProblems(problems)}\n\nFix them in the files, then reply in one line.`
        };
      },
      playtest: round =>
        this.previewOrigin
          ? playtestGame({
              url: `${this.previewOrigin}/stage.html?project=${encodeURIComponent(studioId)}&t=${Date.now()}`,
              // A round of the final playtests is numbered; a look between two milestones is named.
              outDir: path.join(dir, STUDIO_DIR, 'playtest', typeof round === 'number' ? `round-${round}` : round),
              width,
              height
            })
          : Promise.resolve({ skipped: '舞台预览没有启动' })
    };
  }

  /**
   * The agents that work in a folder of their own, in AI Center's order, when the studio is on (`"studio": false` in
   * AI Center's settings has every agent answer in one message) and AI Center lets Wing use a local agent. `all` are
   * those agents; `clis` leaves out one that said not long ago that it is not logged in while something else can
   * write, and `skipped` says so of each left out.
   */
  studioClis(status, localClis) {
    const studioOn = (this.byok.loadRawConfig?.() || {}).studio !== false;
    const brain = status.preferredBrain;
    if (!studioOn || (brain !== 'auto' && brain !== 'local-cli')) return { all: [], clis: [], skipped: [] };
    const all = localClis.filter(cli => STUDIO_AGENTS.includes(cli.id));
    const others = localClis.some(cli => !all.includes(cli)) || Boolean(this.byok.pickAvailableLlm());
    const auto = !status.preferredCli || status.preferredCli === 'auto';
    return { all, ...this.signedOut.choose(all, { auto, others }) };
  }

  /**
   * Has a local agent change a game on a copy of it, as a developer would (`game-studio.mjs`): it reads the game's
   * modules and the engine's knowledge and changes the copy; Wing checks the code against the engine and plays the
   * copy in a browser, and sends the agent what it found with pictures. Only then are the changed files brought back
   * to the game in `dir`. Resolves with what changed and what Wing saw, or with why it failed; the copy is removed.
   */
  async editInStudio({ cli, projectId, dir, project, request, images, memoryBrief, pinned }) {
    const studioId = `studio-${crypto.randomUUID().slice(0, 12)}`;
    const work = path.join(this.getCreateRoot(), studioId);
    const mode = project.mode === '3d' ? '3d' : '2d';
    const width = project.width || 960;
    const height = project.height || 540;
    this.studioDirs.set(studioId, work);
    try {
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
        request,
        memoryBrief,
        references: images,
        pinned
      });
      // An edit answers for what it changes: problems the game had before it are not its to repair.
      const known = new Set((await checkProjectEngineUse(work)).problems.map(engineProblemKey));
      const raw = this.byok.loadRawConfig?.() || {};
      const rounds = Number.isInteger(raw.studioReviewRounds)
        ? Math.max(0, Math.min(STUDIO_EDIT_REVIEW_ROUNDS, raw.studioReviewRounds))
        : STUDIO_EDIT_REVIEW_ROUNDS;
      const outcome = await runStudio({
        dir: work,
        task: prepared.task,
        starter: '',
        references: prepared.references,
        kind: cli.id,
        previewId: studioId,
        rounds,
        width,
        height,
        edit: true,
        ...this.studioRunners({
          cli,
          studioId,
          dir: work,
          width,
          height,
          progressId: projectId,
          known,
          writing: `💻 正在由本机 ${cli.name} 在游戏副本里修改：阅读模块、按你的要求改写、需要时绘制素材…`
        })
      });
      if (!outcome.ok) return { ok: false, error: outcome.error, signedOut: outcome.signedOut };
      const engineUsed = '本机 ' + cli.name;
      if (outcome.unchanged) return { ...outcome, engineUsed, changed: [], slots };
      this.reportProgress(projectId, 'apply', '📦 正在把改动的文件放回游戏…');
      return { ...outcome, ...applyStudioEdit({ dir: work, target: dir, previewId: studioId, projectId }), engineUsed };
    } catch (error) {
      return { ok: false, error: '工作区出错：' + (error?.message || String(error)) };
    } finally {
      // A browser or an agent that has just let go of the copy may keep it locked a moment on Windows.
      try {
        fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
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
      if (outcome.signedOut) this.signedOut.add(cli);
      studioAttempts.push({
        name: cli.name,
        ran: true,
        detail: outcome.error,
        ...(outcome.signedOut ? { signedOut: true } : {})
      });
    }

    // 2. Otherwise the other local agents, then a configured model, answer with the game in one message.
    let written = { attempts: [] };
    if (!spec) {
      const fullUserPrompt = [
        memoryBrief,
        `创作者灵感简报：\n${brief}`,
        picked.prompt,
        guided?.prompt || '',
        attachments.length ? `附带多模态参考素材：${attachments.length} 份` : '',
        '忠实实现创作者描述的题材、核心玩法、操作和其中提到的每个系统，做成一局能从开始玩到结束的小而完整的游戏；描述点名某类游戏或某款游戏时，做出这类游戏应有的系统（规模可以小），不要换成别的玩法，也不要另外叠加描述没有要求的机制（适合的玩法基因写进 genes，由创作者决定是否加入）。title 用创作者的语言给这款游戏起一个贴切的名字，不超过 12 个字。然后直接输出完整可玩的白鹭 7.0.6 游戏工程 JSON（含 title, subtitle, controls, summary, gameMjs, tuning, slots, genre, genes）。'
      ]
        .filter(Boolean)
        .join('\n\n');
      const knowledge = engineKnowledgeSection({ brief, mode: studioMode });
      written = await runAiAttempts({
        byok: this.byok,
        status,
        localClis: localClis.filter(cli => !studioPick.all.includes(cli)),
        cliTried: studioPick.all.length > 0,
        signedOut: this.signedOut,
        reportProgress: (phase, detail, extra) => this.reportProgress(progressId, phase, detail, extra),
        cliPrompt: `${EGRET7_SYSTEM_CONTRACT}${knowledge}\n\n${fullUserPrompt}`,
        cwd: this.gamesRoot,
        systemPrompt: EGRET7_SYSTEM_CONTRACT + knowledge,
        userPrompt: fullUserPrompt,
        attachments: [...attachments, ...(guided?.images || []).map(pictureAttachment).filter(Boolean)],
        images: guided?.images || [],
        accept: parsed => validateGeneratedMjs(parsed.gameMjs) || dimensionProblem(parsed.gameMjs, picked.dimension),
        engine: gameMjsEngineReview(picked.dimension),
        cliLabel: name => `💻 正在由本机 ${name} 按你的描述编写游戏（可能需要几分钟）…`,
        llmLabel: name => `✍️ 正在请求主模型 (${name}) 按你的描述编写游戏…`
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
    return { spec, studio, written, engineUsed, aiNotice };
  }

  async createProjectFromSpark({ brief, attachments = [], choices = {}, guided = null }) {
    const picked = creatorChoices(choices);
    this.reportProgress(null, 'memory', '🧠 正在读取跨项目品味图谱与多模态参考素材…');
    this.memory.learnFromUserPrompt(brief);
    const memoryBrief = this.memory.buildAgentMemoryBrief(null);
    const status = this.byok.getPublicStatus();
    let offlineNotice = '';

    const made = await this.writeNewGame({ brief, attachments, picked, guided, memoryBrief });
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
    this.reportProgress(null, 'mount', '🚀 静态契约校验通过，正在挂载至 60FPS 因果舞台…');

    // A model may leave out the tuning; the project then starts with no sliders rather than an unreadable file.
    spec.tuning ??= { schemaVersion: 1, parameters: [], presets: [] };
    // The name the creator settled in a guided creation is the game's name.
    if (guided?.title) spec.title = guided.title;
    const projectId = slugifyId(spec.title, 'spark-game');
    const dir = path.join(this.getCreateRoot(), projectId);
    if (studio) {
      // The agent's folder becomes the game's; the stage stops playing it under its working name.
      await moveFolder(studio.dir, dir);
      this.studioDirs.delete(studio.studioId);
    }
    fs.mkdirSync(path.join(dir, '.wing'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });

    const savedAttachments = [];
    attachments.forEach((att, idx) => {
      const m = /^data:(image\/(png|jpeg|webp));base64,(.+)$/s.exec(att.dataUrl || '');
      if (m) {
        const ext = m[2] === 'jpeg' ? 'jpg' : m[2];
        const fname = `ref-${idx + 1}.${ext}`;
        fs.writeFileSync(path.join(dir, 'assets', fname), Buffer.from(m[3], 'base64'));
        savedAttachments.push(`/games-live/${projectId}/assets/${fname}`);
      }
    });

    // The code decides what the game is: a 3D game calls wingPlay3d, and its slots are what its code uses them as.
    const code = studio ? spec.code : spec.gameMjs;
    const mode = String(code).includes('wingPlay3d') ? '3d' : '2d';
    const declared = studio
      ? studioSlots(dir, studio.studioId, projectId)
      : await drawnSlots(spec.slots, dir, projectId);
    const slots = reconcileSlots(declared, code, mode);
    // A reference picture stands in the first picture slot; a 3D model is not drawn from a picture.
    const pictured = slots.find(slot => slot.kind === 'sprite2d' && !slot.url);
    if (pictured && savedAttachments[0]) pictured.url = savedAttachments[0];
    // A guided creation's main character, drawn on a transparent background, stands as a 2D game's main character
    // unless an animation is to be made for it. An agent that wrote in its own folder was given it to draw from.
    if (
      !studio &&
      guided?.heroPicture &&
      mode === '2d' &&
      picked.animation !== 'spine' &&
      picked.animation !== 'frames'
    ) {
      const hero = slots.find(slot => slot.kind === 'sprite2d');
      if (hero) {
        const name = `${hero.id}-design${path.extname(guided.heroPicture) || '.png'}`;
        fs.copyFileSync(guided.heroPicture, path.join(dir, 'assets', name));
        Object.assign(hero, { url: `/games-live/${projectId}/assets/${name}`, lastProvider: '分步创作选定的主角设定' });
      }
    }
    // The music a guided creation chose plays from the start, in a slot of its own.
    if (guided?.music) {
      const name = `theme-bgm${path.extname(guided.music) || '.wav'}`;
      fs.copyFileSync(guided.music, path.join(dir, 'assets', name));
      const theme = {
        id: 'theme-bgm',
        label: '主题音乐',
        kind: 'audio_bgm',
        prompt: guided.musicName || '主题音乐',
        url: `/games-live/${projectId}/assets/${name}`
      };
      const at = slots.findIndex(slot => slot.id === theme.id);
      if (at >= 0) slots[at] = theme;
      else slots.push(theme);
    }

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
      // The kind of game, and the gameplay genes the writer found fitting: the workbench offers them to the creator.
      gameGenre: String(spec.genre || classifyGenres(brief)[0] || ''),
      genes: readGeneChoice(spec.genes),
      brief,
      controls: spec.controls || '方向键 / WASD 或触屏操作',
      engineVersion: '7.0.6',
      synthesizedBy: engineUsed,
      ...(studio ? { playtestRounds: studio.rounds } : {}),
      // The agent's plan: the systems of the game and its milestones, built or still to come.
      ...(planRecord(studio) ? { plan: planRecord(studio) } : {}),
      // How much the creator asked to be built at first; a game made anew is built the same way.
      build: picked.build,
      revision: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    // The game's own content tables; Wing adds none of its own.
    const tables = spec.tables && typeof spec.tables === 'object' && !Array.isArray(spec.tables) ? spec.tables : {};

    fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify(projectMeta, null, 2) + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'tuning.json'), JSON.stringify(spec.tuning, null, 2) + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'tables.json'), JSON.stringify(tables, null, 2) + '\n', 'utf8');
    fs.writeFileSync(
      path.join(dir, 'layout.json'),
      JSON.stringify({ overrides: {}, props: [] }, null, 2) + '\n',
      'utf8'
    );
    // The animation the creator picked is made for the main character, the first picture slot, before the game opens.
    let animationNotice = '';
    if (picked.animation === 'spine' || picked.animation === 'frames') {
      const hero = slots.find(slot => slot.kind === 'sprite2d' || slot.kind === 'spine2d');
      if (!hero) {
        animationNotice = '⚠️ 游戏里没有可以做动画的 2D 主角槽位，所以没有生成动画。';
      } else {
        const spine = picked.animation === 'spine';
        this.reportProgress(
          null,
          'animate',
          spine ? `🦴 正在为「${hero.label}」生成 Spine 骨骼动画…` : `🎬 正在为「${hero.label}」生成四态序列帧…`
        );
        try {
          const prompt = hero.prompt || hero.label || hero.id;
          if (spine) {
            const rig = await generateAgentSpineCharacter({
              projectId,
              projectDir: dir,
              slotId: hero.id,
              prompt,
              byok: this.byok
            });
            Object.assign(hero, {
              kind: 'spine2d',
              url: rig.url,
              previewUrl: rig.previewUrl,
              animated: true,
              lastProvider: rig.provider,
              spineMeta: { animations: rig.animations, boneCount: rig.boneCount }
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
          animationNotice = `⚠️ 「${hero.label}」的动画没有生成：${error?.message || error}。可以稍后在「换美术音效」里重新生成。`;
        }
      }
    }
    fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots }, null, 2) + '\n', 'utf8');
    // An agent that wrote in its own folder left the modules and the entry; a game in one message becomes modules here.
    if (!studio) {
      fs.writeFileSync(path.join(dir, 'game.mjs'), spec.gameMjs, 'utf8');
      upgradeProjectToModularTs(dir, projectMeta);
    }

    // What a guided creation settled stays with the game: its document and the chosen pictures and music.
    if (guided?.designFiles?.length) {
      const designDir = path.join(dir, 'design');
      fs.mkdirSync(designDir, { recursive: true });
      for (const { name, file, text } of guided.designFiles) {
        if (typeof text === 'string') fs.writeFileSync(path.join(designDir, name), text, 'utf8');
        else if (file && fs.existsSync(file)) fs.copyFileSync(file, path.join(designDir, name));
      }
    }
    const modules = studio
      ? listSourceModules(dir).join('`, `')
      : 'src/scenes`, `src/entities`, `src/ui`, `src/systems';
    const planned = planLines(planRecord(studio));
    const bibleFacts = `- **原始灵感**：${brief}\n- **核心操作**：${projectMeta.controls}\n${planned.map(line => line + '\n').join('')}- **工程架构**：多模块 TypeScript (\`${modules}\`)\n- **生成引擎**：${engineUsed}\n`;
    this.memory.saveBible(
      projectId,
      `# 《${projectMeta.title}》作品活体设定集\n\n${guided?.doc ? `${guided.doc.trim()}\n\n---\n\n` : ''}${bibleFacts}`
    );
    this.memory.saveRevisionSnapshot(projectId, {
      revision: 1,
      summary: '由初始灵感写成的首玩版本',
      code: bundleModularTsProject(dir),
      tuning: spec.tuning
    });
    const notice = [offlineNotice || aiNotice, animationNotice].filter(Boolean).join('\n\n');
    // What a writer in its own folder went through: the playtests Wing ran and showed it.
    const playtested = studio?.playtests?.length
      ? studio.playtests[0].skipped
        ? `- **试玩检查**：跳过（${studio.playtests[0].skipped}）`
        : `- **试玩检查**：在浏览器里试玩并截图 ${studio.playtests.filter(round => !round.skipped).length} 轮，截图交给 AI 对照修改`
      : '';
    this.memory.appendChatMessage(projectId, { role: 'user', text: brief });
    this.memory.appendChatMessage(projectId, {
      role: 'assistant',
      text: [
        notice,
        [
          spec.summary || '首玩版本已生成。',
          '',
          ...[
            `- **驱动内核**：${engineUsed}`,
            ...planned,
            studio
              ? `- **工程**：AI 在自己的工作区里写成 ${listSourceModules(dir).length} 个模块，美术在 \`assets/\` 并登记为可替换槽位`
              : '- **模块化工程**：已自动生成 `src/{scenes,entities,ui,systems}/*.ts` + `types/egret7-wing.d.ts`',
            playtested,
            `- **操作**：${projectMeta.controls}`
          ].filter(Boolean)
        ].join('\n')
      ]
        .filter(Boolean)
        .join('\n\n'),
      meta: { engineUsed, revision: 1, isModularTs: true, offline: Boolean(offlineNotice) }
    });

    return { ...projectMeta, isModularTs: true, ...(notice ? { notice } : {}) };
  }

  /**
   * Changes a game as the creator asks. `marks` are what the creator drew on the paused stage (`readCanvasMarks`):
   * the AI is shown the marked frame and told what each pin says. The picture, and each picture the creator attached,
   * reach a local agent as files that are removed once the edit is written. A request such as「重新生成这个游戏」, with
   * nothing marked, picked or attached, makes the game anew (`regenerateProject`).
   */
  async iterateProject({ attachments = [], marks = null, ...request }) {
    const again = regenerationOf({ ...request, marks, attachments });
    if (again) return this.regenerateProject({ projectId: request.projectId, prompt: request.prompt, ...again });
    // 「继续搭建」asks for the next milestone of the game's plan, as its roadmap card does.
    if (!Number.isInteger(request.milestone) && !marks && nextStepRequest(request.prompt)) {
      let plan = null;
      try {
        plan = JSON.parse(
          fs.readFileSync(path.join(this.resolveDir(request.projectId), 'wing.project.json'), 'utf8')
        ).plan;
      } catch {}
      if (nextMilestone(plan) >= 0) request.milestone = nextMilestone(plan);
    }
    const pictures = prepareEditPictures({ marks, attachments });
    try {
      return await this.writeEdit({ ...request, marks, attachments: pictures.attachments, images: pictures.images });
    } finally {
      pictures.dispose();
    }
  }

  /**
   * Writes an edit. With `milestone`, the index of a milestone of the game's plan not yet built, the request is that
   * milestone as the plan describes it (`milestoneEditRequest`), and the plan records it as built once written.
   */
  async writeEdit({
    projectId,
    prompt,
    selectedEntity = null,
    attachments = [],
    images = [],
    sparkId = null,
    marks = null,
    milestone = null
  }) {
    const dir = this.resolveDir(projectId);
    const metaPath = path.join(dir, 'wing.project.json');
    const tuningPath = path.join(dir, 'tuning.json');
    const codePath = path.join(dir, 'game.mjs');
    const isModular = fs.existsSync(path.join(dir, 'src', 'main.ts'));

    this.reportProgress(projectId, 'memory', '🧠 正在加载四层活体记忆、作品设定集与 📌 锁定手感参数…');
    const project = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const currentTuning = JSON.parse(fs.readFileSync(tuningPath, 'utf8'));
    const currentCode = isModular ? bundleModularTsProject(dir) : fs.readFileSync(codePath, 'utf8');

    // A milestone of the game's plan is asked for as the plan describes it, from plan.json when the game has it.
    const step = Number.isInteger(milestone) ? project.plan?.milestones?.[milestone] : null;
    let stepRequest = '';
    if (step && !step.done) {
      const written = readStudioPlan(dir);
      const at = written ? written.milestones.findIndex(entry => entry.title === step.title) : -1;
      stepRequest =
        at >= 0
          ? milestoneEditRequest(written, at)
          : milestoneEditRequest(
              {
                systems: project.plan.systems || [],
                milestones: project.plan.milestones.map(entry => ({
                  title: entry.title,
                  build: entry.build || '',
                  systems: entry.systems || []
                }))
              },
              milestone
            );
    }
    // What the AI is asked: the creator's words, then what the marks on the stage say.
    const instruction = [stepRequest ? `${stepRequest}\n\nThe creator's words: ${prompt}` : prompt, markedPrompt(marks)]
      .filter(Boolean)
      .join('\n\n');
    const notes = markNotes(marks);
    const learnedTraits = this.memory.learnFromUserPrompt([prompt, ...notes].filter(Boolean).join('\n'));
    const memoryBrief = this.memory.buildAgentMemoryBrief(projectId);

    const existingRevs = this.memory.getRevisions(projectId);
    if (!existingRevs.length) {
      this.memory.saveRevisionSnapshot(projectId, {
        revision: project.revision || 1,
        summary: '初始基线版本',
        code: currentCode,
        tuning: currentTuning
      });
    }

    let result = null;
    let patchedFiles = [];
    let engineUsed = isModular ? 'Wing 模块化局部 Diff 补丁引擎' : 'Wing 实时因果增量引擎';
    const status = this.byok.getPublicStatus();
    const localClis = this.byok.resolveLocalClis();
    let aiNotice = '';

    // 1. Codex and Claude Code change a copy of a modular game as developers do, and see it played.
    const studioPick = isModular ? this.studioClis(status, localClis) : { all: [], clis: [], skipped: [] };
    const studioAttempts = [];
    let studioEdit = null;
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
        cli,
        projectId,
        dir,
        project,
        request,
        images,
        memoryBrief,
        pinned: this.memory.getPins(projectId).map(pin => pin.key)
      });
      if (outcome.ok) {
        studioEdit = outcome;
        break;
      }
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
      if (!studioEdit.unchanged) {
        const slots = reconcileSlots(studioEdit.slots, code, project.mode === '3d' ? '3d' : '2d');
        fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots }, null, 2) + '\n', 'utf8');
      }
      let tuning = currentTuning;
      try {
        tuning = JSON.parse(fs.readFileSync(tuningPath, 'utf8'));
      } catch {}
      patchedFiles = studioEdit.changed;
      result = {
        summary: studioEditReply(studioEdit),
        revisionSummary: studioEdit.answers?.[0],
        tuning,
        gameMjs: code,
        keepBridge: true,
        unchanged: Boolean(studioEdit.unchanged)
      };
      engineUsed = studioEdit.engineUsed;
      aiNotice = [fallbackNotice({ parsed: true, attempts: studioAttempts, engineUsed }), engineNotice(studioEdit)]
        .filter(Boolean)
        .join('\n\n');
    } else if (isModular) {
      // === MODULAR TYPESCRIPT SURGICAL DIFF PATCH PIPELINE (P0-2) ===
      const retrieved = retrieveRelevantModules(dir, instruction, selectedEntity || pinnedEntity(marks));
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
        `用户迭代指令：\n${instruction}`
      ]
        .filter(Boolean)
        .join('\n\n');

      // An edit answers for what it changes: problems the project had before it are not its to repair.
      const engineBefore = new Set((await checkProjectEngineUse(dir)).problems.map(engineProblemKey));
      const written = await runAiAttempts({
        byok: this.byok,
        status,
        localClis: localClis.filter(cli => !studioPick.all.includes(cli)),
        cliTried: studioPick.all.length > 0,
        signedOut: this.signedOut,
        reportProgress: (phase, detail, extra) => this.reportProgress(projectId, phase, detail, extra),
        cliPrompt: `${MODULAR_PATCH_CONTRACT}${engineGuideSection()}\n\n${modularPrompt}`,
        cwd: dir,
        systemPrompt: MODULAR_PATCH_CONTRACT + engineGuideSection(),
        userPrompt: modularPrompt,
        attachments,
        images,
        accept: parsed => {
          if (!parsed?.patches?.length) return '没有返回模块补丁';
          const pOut = applySurgicalPatches(dir, parsed.patches);
          if (!pOut.ok) return '补丁没能应用到模块上：' + (pOut.error || '内容不匹配');
          patchedFiles = pOut.patchedFiles;
          return null;
        },
        engine: {
          review: async () => {
            const checked = await checkProjectEngineUse(dir);
            return {
              ...checked,
              problems: checked.problems.filter(found => !engineBefore.has(engineProblemKey(found)))
            };
          },
          prompt: problems =>
            [
              ENGINE_REPAIR_CONTRACT +
                ' Answer with ONLY one ```json block: { "patches": [ { "file": "src/…", "search": "exact existing text of that file", "replace": "the corrected text" } ] }.' +
                engineGuideSection(),
              `PROBLEMS:\n${describeEngineProblems(problems)}`,
              ...[...new Set(problems.map(found => found.file))].map(file => {
                let content = '';
                try {
                  content = fs.readFileSync(path.join(dir, file), 'utf8');
                } catch {}
                return `### ${file}\n\`\`\`ts\n${content}\n\`\`\``;
              })
            ].join('\n\n'),
          apply: (fix, parsed) => {
            if (!fix?.patches?.length) return null;
            const fixed = applySurgicalPatches(dir, fix.patches);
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
            `Wing 已把补丁写进 ${files.length} 个模块（见下方）${written.engineChecked ? '，并按白鹭引擎 7 的类型声明检查过' : ''}；这种修改方式不会在浏览器里试玩。`
          ].join('\n\n'),
          revisionSummary: written.parsed.summary,
          tuning: written.parsed.tuning || currentTuning,
          gameMjs: bundleModularTsProject(dir),
          keepBridge: true
        };
        engineUsed = `${written.engineUsed} (局部 Diff 补丁)`;
        aiNotice = [fallbackNotice(written), engineNotice(written)].filter(Boolean).join('\n\n');
      } else {
        refuseWithoutAi(written.attempts, '按你的要求修改游戏');
        this.reportProgress(projectId, 'surgical', '⚡ 没有可用的 AI，正在应用内置的参数调整…');
        const modOut = applyBuiltinModularSurgicalEdit({
          projectDir: dir,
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
    } else {
      // === LEGACY SINGLE-FILE `game.mjs` PIPELINE ===
      const editPrompt = [
        memoryBrief,
        `当前工程：《${project.title}》(mode=${project.mode}, width=${project.width}, height=${project.height})`,
        selectedEntity ? `用户在暂停的舞台上点选的目标对象：${JSON.stringify(selectedEntity)}` : '',
        `当前 tuning.json：\n${JSON.stringify(currentTuning, null, 2)}`,
        `当前 game.mjs：\n\`\`\`js\n${currentCode}\n\`\`\``,
        `用户的修改与升维指令：\n${instruction}`,
        '只做用户要求的修改，不要顺手加入没有要求的机制；在不破坏已有核心循环与所有 @pinned 锁定参数的前提下完成修改，返回完整 JSON（包含 summary, gameMjs, tuning）。'
      ]
        .filter(Boolean)
        .join('\n\n');

      const engineBefore = (await checkGameEngineUse(currentCode, { title: project.title, mode: project.mode }))
        .problems;
      const written = await runAiAttempts({
        byok: this.byok,
        status,
        localClis,
        signedOut: this.signedOut,
        reportProgress: (phase, detail, extra) => this.reportProgress(projectId, phase, detail, extra),
        cliPrompt: `${EGRET7_SYSTEM_CONTRACT}${engineGuideSection()}\n\n${editPrompt}`,
        cwd: dir,
        systemPrompt: EGRET7_SYSTEM_CONTRACT + engineGuideSection(),
        userPrompt: editPrompt,
        attachments,
        images,
        accept: parsed => validateGeneratedMjs(parsed.gameMjs),
        engine: gameMjsEngineReview(project.mode, engineBefore),
        cliLabel: name => `💻 正在通过本机 ${name} 增量重构 game.mjs…`,
        llmLabel: name => `✍️ 正在由主模型 (${name}) 编写新机制代码…`
      });
      if (written.parsed) {
        result = written.parsed;
        engineUsed = written.engineUsed;
        aiNotice = [fallbackNotice(written), engineNotice(written)].filter(Boolean).join('\n\n');
      } else {
        refuseWithoutAi(written.attempts, '按你的要求修改游戏');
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

    this.reportProgress(projectId, 'guard', '🛡️ 正在执行 @pinned 锁定参数数学级保护与舞台热重载…');

    // ENFORCE MATHEMATICAL @pinned GUARD!
    const { tuningDoc: guardedTuning, protectedKeys } = this.memory.enforcePinsOnTuning(
      projectId,
      result.tuning || currentTuning
    );

    // An agent that changed no file makes no new revision. A milestone written by an AI is built; the plan follows what
    // the edit made of plan.json.
    const built = Boolean(stepRequest) && !result.unchanged && !result.offline;
    const plan = result.unchanged ? project.plan : refreshedPlan(dir, project.plan, built ? step.title : '');
    const nextRev = (project.revision || 1) + (result.unchanged ? 0 : 1);
    const nextMeta = result.unchanged
      ? project
      : {
          ...project,
          ...(plan ? { plan } : {}),
          revision: nextRev,
          updatedAt: new Date().toISOString()
        };

    if (!result.unchanged) {
      if (!result.keepBridge) {
        fs.writeFileSync(codePath, result.gameMjs, 'utf8');
      }
      fs.writeFileSync(tuningPath, JSON.stringify(guardedTuning, null, 2) + '\n', 'utf8');
      fs.writeFileSync(metaPath, JSON.stringify(nextMeta, null, 2) + '\n', 'utf8');

      this.memory.saveRevisionSnapshot(projectId, {
        revision: nextRev,
        summary: result.revisionSummary || result.summary || (prompt || notes.join('；')).slice(0, 40),
        code: result.gameMjs,
        tuning: guardedTuning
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
          `🧱 第 ${milestone + 1} 步「${step.title}」已搭建。`,
          ...planLines(plan).filter(line => !line.startsWith('- **规模**') && !line.startsWith('- **系统**'))
        ].join('\n')
      );
    }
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
        [prompt, ...notes].filter(Boolean).join('\n')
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
        offline: Boolean(result.offline)
      }
    });

    return {
      project: nextMeta,
      tuning: guardedTuning,
      assistantMessage: assistantMsg,
      protectedKeys,
      learnedTraits,
      patchedFiles,
      engineUsed,
      ...(notice ? { notice } : {})
    };
  }

  /**
   * Makes a game anew, as the creator asks with「重新生成这个游戏」. The AI writes it as it writes a new game, from the
   * game's first description, the changes the creator asked for since and what they add now (`extra`), and the new
   * game takes the place of the old one's modules, numbers, tables, slots and layout. The game keeps its name, its id,
   * its pictures in `assets/` and what Wing remembers of it; the old version stays in the revisions, and the workbench
   * keeps a snapshot of the whole project taken before.
   */
  async regenerateProject({ projectId, prompt, extra = '' }) {
    const dir = this.resolveDir(projectId);
    const metaPath = path.join(dir, 'wing.project.json');
    const project = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    this.reportProgress(projectId, 'memory', '🧠 正在读取这个游戏最初的描述和你之后提过的修改…');
    const learnedTraits = this.memory.learnFromUserPrompt(prompt);
    const memoryBrief = this.memory.buildAgentMemoryBrief(projectId);
    // What the creator asked after describing the game is the direction they took it in.
    const asked = this.memory
      .getChatHistory(projectId)
      .filter(message => message.role === 'user')
      .map(message => String(message.text || '').trim())
      .filter(text => text && text !== project.brief && !regenerateRequest(text) && !nextStepRequest(text))
      .slice(-12);
    const brief = [
      project.brief || project.title,
      asked.length
        ? `创作者之后提过这些修改，新版本也要做到：\n${asked.map(text => '- ' + text.slice(0, 200)).join('\n')}`
        : '',
      extra ? `这次重新生成时，创作者补充：${extra}` : ''
    ]
      .filter(Boolean)
      .join('\n\n');
    const picked = creatorChoices({
      dimension: project.mode === '3d' ? '3d' : '2d',
      orientation: project.aspect === '9:16' || project.height > project.width ? 'portrait' : 'landscape',
      build: project.build
    });

    const made = await this.writeNewGame({ brief, picked, memoryBrief, progressId: projectId });
    if (!made.spec) {
      refuseWithoutAi(made.written.attempts, '重新生成游戏');
      throw new WingAiError(
        'AI_UNAVAILABLE',
        '重新生成游戏要由 AI 完成，现在没有可用的 AI。请在「AI 模型中心」连接 Codex、Claude Code 或模型 API 后再试。',
        []
      );
    }
    const { spec, studio, engineUsed } = made;
    this.reportProgress(projectId, 'mount', '🚀 正在用新版本替换游戏的代码、美术与参数…');

    // The new game's modules replace the old ones; the old pictures stay in assets/ beside the new.
    fs.rmSync(path.join(dir, 'src'), { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
    let declared;
    // The old game's plan goes with its modules; the new game brings its own, if it has one.
    fs.rmSync(path.join(dir, 'plan.json'), { force: true });
    if (studio) {
      for (const name of ['src', 'assets', 'types']) {
        if (fs.existsSync(path.join(studio.dir, name))) {
          fs.cpSync(path.join(studio.dir, name), path.join(dir, name), { recursive: true });
        }
      }
      for (const name of ['tsconfig.json', 'game.mjs', 'wing.game.json', 'plan.json']) {
        if (fs.existsSync(path.join(studio.dir, name)))
          fs.copyFileSync(path.join(studio.dir, name), path.join(dir, name));
      }
      declared = studioSlots(studio.dir, studio.studioId, projectId);
      try {
        fs.rmSync(studio.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
      } catch {}
      this.studioDirs.delete(studio.studioId);
    } else {
      fs.writeFileSync(path.join(dir, 'game.mjs'), spec.gameMjs, 'utf8');
      declared = await drawnSlots(spec.slots, dir, projectId);
    }
    const code = studio ? spec.code : spec.gameMjs;
    const mode = String(code).includes('wingPlay3d') ? '3d' : '2d';
    const slots = reconcileSlots(declared, code, mode);
    const tables = spec.tables && typeof spec.tables === 'object' && !Array.isArray(spec.tables) ? spec.tables : {};
    const { tuningDoc, protectedKeys } = this.memory.enforcePinsOnTuning(
      projectId,
      spec.tuning ?? { schemaVersion: 1, parameters: [], presets: [] }
    );
    const nextRev = (project.revision || 1) + 1;
    const { plan: _oldPlan, ...kept } = project;
    const nextMeta = {
      ...kept,
      subtitle: spec.subtitle || project.subtitle,
      controls: spec.controls || project.controls,
      mode,
      gameGenre: String(spec.genre || project.gameGenre || ''),
      genes: readGeneChoice(spec.genes),
      synthesizedBy: engineUsed,
      ...(studio ? { playtestRounds: studio.rounds } : {}),
      ...(planRecord(studio) ? { plan: planRecord(studio) } : {}),
      revision: nextRev,
      updatedAt: new Date().toISOString()
    };
    fs.writeFileSync(path.join(dir, 'tuning.json'), JSON.stringify(tuningDoc, null, 2) + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'tables.json'), JSON.stringify(tables, null, 2) + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots }, null, 2) + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'layout.json'), JSON.stringify({ overrides: {}, props: [] }, null, 2) + '\n');
    fs.writeFileSync(metaPath, JSON.stringify(nextMeta, null, 2) + '\n', 'utf8');
    if (!studio) upgradeProjectToModularTs(dir, nextMeta);

    this.memory.saveRevisionSnapshot(projectId, {
      revision: nextRev,
      summary: extra ? `重新生成：${extra}`.slice(0, 60) : '按最初的描述重新生成',
      code: bundleModularTsProject(dir),
      tuning: tuningDoc
    });
    const notice = made.aiNotice;
    const from = [
      '游戏最初的描述',
      asked.length ? `你之后提过的 ${asked.length} 条修改` : '',
      extra ? '这次的补充' : ''
    ].filter(Boolean);
    const facts = [
      `- **重新生成**：${engineUsed}按${from.join('、')}从头写成，共 ${listSourceModules(dir).length} 个模块`,
      ...planLines(planRecord(studio)),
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
      meta: { engineUsed, revision: nextRev, regenerated: true, protectedKeys, learnedTraits }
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
          systemPrompt: EGRET7_SYSTEM_CONTRACT + engineGuideSection(),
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
    fs.writeFileSync(codePath, healedCode, 'utf8');
    fs.writeFileSync(tuningPath, JSON.stringify(guardedTuning, null, 2) + '\n', 'utf8');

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
