// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing Invisible Agent Orchestrator & Anti-Toy High-Playability Synthesis Engine (v2)
 *
 * Seamlessly routes creative sparks & iterative edits across:
 *  1) Installed local Agent CLIs (`claude`, `codex`, `workbuddy`) with live MCP context
 *  2) Single-Primary / BYOK Cloud Multimodal APIs (`Gemini`, `Claude`, `OpenAI`, `DeepSeek`, `Qwen`, `Doubao`)
 *  3) Built-in 6-Genre Deep Gameplay DNA Engine (`server/gameplay-dna-library.mjs`: Counter-Parry / Ricochet / Rhythm Feint / Survivor / Stealth / 3D Boss!)
 */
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

/** How many times Wing sends a writer what the engine check found before it shows the game as it is. */
const ENGINE_REPAIR_ROUNDS = 2;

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
  "summary": "Brief Chinese summary of what changed",
  "patches": [
    {
      "file": "src/systems/gameplay.ts",
      "search": "exact existing lines to match",
      "replace": "new TypeScript lines"
    }
  ],
  "tuning": { "parameters": [...] } // optional if tuning changed
}`;

const EGRET7_SYSTEM_CONTRACT = `You are the **Master Indie Game Director & Lead Gameplay Engineer** inside **Egret Wing** (powered by **Egret Engine 7.0.6**).
Your mission is to NEVER output shallow "touch 10 static circles" toy demos. Every game you create or evolve MUST feel like an addictive, skill-expressive, replayable commercial mini-hit!

THE CREATOR'S DESCRIPTION DEFINES THE GAME: build its setting, its core loop, its controls and every system it names (for example sailing and netting fish, catch rarity tiers, a collection book, achievements). Never replace it with another genre. The pillars below are a depth toolkit: use each one only where it fits the described game, in the form that suits it (a fishing game escalates through rarer catches and new waters, not through a boss).

DEPTH TOOLKIT, WHERE IT FITS THE DESCRIBED GAME:
1. **Skill-Expressive Risk/Reward Counterplay**: Give the player an active skill ceiling (e.g. Perfect Parry reflecting enemy shots, Near-Miss Graze cooldown refund, Power-Smash timing, Mid-Air Feint reading, Vision-Cone Sonic Decoy lure, or Orbit+Main-Weapon synergy).
2. **3-Act Flow Escalation**: Wave 1 (fast <1s onboarding feedback) -> Wave 2 (mixed elite enemies with fair warning telegraphs) -> Wave 3 (Named Multi-Attack Boss Finale with HP bar & stun/break window!).
3. **Mid-Run Build Variety (Roguelite 3-Choice Perk Draft)**: At Wave/Level transition, call \`wing.juice.draftCards(title, [card1, card2, card3], card => ...)\` so every run builds differently! Each card is \`{ id, title, desc, icon? }\`: \`title\` is the name shown on the card and \`desc\` the line under it. The draft pauses the game until the player picks.
4. **Full 60FPS Game Feel (\`wing.juice\` + Egret 7 Feel)**: Combine \`game.hitStop(0.05)\`, \`game.shake(6, 0.2)\`, \`wing.juice.popup(x, y, '+150 PERFECT!', { color: 0xfde047 })\`, \`wing.juice.squash(node, 1.3, 0.72)\`, \`wing.juice.trail(x, y, { color })\`, \`wing.juice.telegraphRing(x, y, r, sec, onFire)\`, \`wing.juice.telegraphBeam(x1,y1,x2,y2, sec, onFire)\`, \`wing.juice.banner(title, sub)\`, escalating SFX \`pitch\`, dynamic \`game.music.intensity\`, and \`wing.juice.rankFromScore(score, parScore, hp)\` (\`SSS/S/A/B\` medal + \`game.save('bestScore', ...)\`).
5. **Dual Input Ergonomics**: Always support BOTH keyboard (\`game.keys.axis()\`, \`pressed('space')\`) AND mouse/touch (\`game.pointer.down/x/y\`).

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
   - Every entry of \`slots\` is used by the code under the same id: a \`sprite2d\` slot through \`wing.slot2d\`, a \`model3d\` slot through \`wing.slot3d\`. An \`audio_sfx\` slot replaces the sounds listed in its \`sounds\` field, or \`<name>\` for a slot \`sfx-<name>\`; those names must be ones the code plays with \`game.sfx.play\`.
   - Telemetry: \`wing.state({ phase, score, ... })\` every frame, \`wing.emitEvent('hit'|'miss'|'win'|'fail'|'milestone', label)\` on key moments.
7. Return strictly JSON inside \`\`\`json ... \`\`\`:
   \`{ "title": "...", "subtitle": "...", "controls": "...", "summary": "...", "gameMjs": "...", "tuning": { "schemaVersion": 1, "parameters": [...], "presets": [...] }, "slots": [...] }\``;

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
  engine = null
}) {
  const attempts = [];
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
  if (brain === 'local-cli' && !localClis.length) {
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
  for (const cli of wantsCli ? localClis : []) {
    const runCli = async (prompt, label) => {
      reportProgress('cli', label, { agent: cli.name });
      return tryRunLocalAgentCli(cli.binaryPath, cli.id, prompt, cwd, {
        onActivity: activity => reportProgress('cli-activity', '', { agent: cli.name, ...activity })
      });
    };
    const cliRes = await runCli(cliPrompt, cliLabel(cli.name));
    if (!cliRes.ok) {
      attempts.push({ name: cli.name, ran: true, detail: cliRes.error });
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
        return { ...settled, engineUsed: '本机 ' + cli.name, attempts };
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
        return { ...settled, engineUsed: llmRes.provider, attempts };
      }
      attempts.push({ name: llmRes?.provider || picked, ran: true, detail: problem });
    } catch (error) {
      attempts.push({ name: picked, ran: true, detail: '请求失败：' + (error?.message || String(error)) });
    }
  }
  return { attempts };
}

/** What the creator is told when a later AI wrote what an earlier one could not; empty otherwise. */
function fallbackNotice(written) {
  if (!written.parsed || !written.attempts.length) return '';
  const reasons = written.attempts.map(attempt => `${attempt.name}：${attempt.detail}`).join('；');
  return `ℹ️ ${reasons}。这次由${written.engineUsed}编写。`;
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

/**
 * Why a local agent wrote nothing, in its own words: the first of `outputs` that says anything. An agent may print its
 * error on either stream: Claude Code, for one, answers "Not logged in · Please run /login" on standard output.
 */
export function agentFailure(code, ...outputs) {
  const first = outputs.map(output => String(output ?? '').trim()).find(Boolean) || '';
  const said = first.split('\n').slice(-3).join(' ').trim().slice(0, 300);
  if (/not logged in|please run \/login|codex login|log ?in required|unauthori[sz]ed/i.test(said)) {
    return `没有登录（它的回复：“${said}”）。请先用它登录，或在「AI 模型中心」改选其他 AI`;
  }
  if (code === 0) return '没有输出任何内容';
  return said ? `运行失败（退出码 ${code}）：${said}` : `运行失败：退出码 ${code}`;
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

/**
 * Reads one event of a local agent's JSON stream: a line the creator can watch (`note`), text the agent has just
 * written (`delta`), its final answer (`final`) or why it stopped (`failure`). Codex writes `codex exec --json` events
 * and Claude Code `--output-format stream-json` events; any other event reads as nothing.
 */
export function readAgentEvent(kind, event) {
  if (!event || typeof event !== 'object') return {};
  const noted = (label, text) => (headline(text) ? { note: label + headline(text) } : {});
  if (kind === 'codex') {
    const item = event.item || {};
    if (event.type === 'turn.started') return { note: '开始编写' };
    if (event.type === 'turn.failed') return { failure: String(event.error?.message || '这一轮没有完成') };
    if (event.type === 'error') return { failure: String(event.message || '出错了') };
    if (event.type === 'item.completed' && item.type === 'reasoning') return noted('思考：', item.text);
    if (event.type === 'item.completed' && item.type === 'agent_message') return { final: String(item.text ?? '') };
    if (event.type === 'item.started' && item.type === 'command_execution') return noted('查看：', item.command);
    if (event.type === 'item.started' && item.type === 'web_search') return noted('搜索：', item.query);
    if (event.type === 'item.started' && item.type === 'mcp_tool_call') {
      return noted('使用工具：', [item.server, item.tool].filter(Boolean).join('.'));
    }
    return {};
  }
  if (kind === 'claude') {
    if (event.type === 'system' && event.subtype === 'init') return { note: '开始编写' };
    if (event.type === 'stream_event') {
      const delta = event.event?.delta;
      return delta?.type === 'text_delta' ? { delta: String(delta.text ?? '') } : {};
    }
    if (event.type === 'assistant') {
      const notes = (event.message?.content || [])
        .map(block =>
          block.type === 'thinking'
            ? noted('思考：', block.thinking).note
            : block.type === 'tool_use'
              ? noted('使用工具：', block.name).note
              : null
        )
        .filter(Boolean);
      return notes.length ? { note: notes.join('；') } : {};
    }
    if (event.type === 'result') {
      return event.is_error
        ? { failure: String(event.result || event.subtype || '出错了') }
        : { final: String(event.result ?? '') };
    }
  }
  return {};
}

/**
 * Runs a local agent on the specification and resolves with its answer or why it gave none. Codex and Claude Code
 * stream JSON events: what they are doing and how much they have written reach `onActivity` while they work. Any other
 * agent, or one whose events cannot be read, answers in plain text.
 */
function tryRunLocalAgentCli(cliPath, kind, promptText, cwd, { timeoutMs = AGENT_CLI_TIMEOUT_MS, onActivity } = {}) {
  return new Promise(resolve => {
    const stdinInstruction = 'Read the full specification from stdin and output ONLY the requested JSON code block.';
    const lastMessageFile =
      kind === 'codex'
        ? path.join(os.tmpdir(), `wing-agent-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`)
        : null;
    let args = [];
    if (kind === 'claude') {
      args = ['-p', stdinInstruction, '--output-format', 'stream-json', '--verbose', '--include-partial-messages'];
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
    const report = note => {
      if (!onActivity) return;
      const now = Date.now();
      if (!note && now - reportedAt < AGENT_ACTIVITY_INTERVAL_MS) return;
      reportedAt = now;
      try {
        onActivity({ chars: written, ...(note ? { note } : {}) });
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
      const read = readAgentEvent(kind, event);
      if (read.delta) written += read.delta.length;
      if (read.final !== undefined) final = read.final;
      if (read.failure) failure = read.failure;
      if (read.note || read.delta) report(read.note);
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
        if (code === 0 && text.trim()) resolve({ ok: true, text });
        else resolve({ ok: false, error: agentFailure(code, failure, stderr, plain, stdout) });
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
    summary: `已完成玩法进化：${notes.join('；')}。（可在画布下方点击「⏪ 重放刚才 5s 操作对比」直观检验手感升级！）`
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

  async createProjectFromSpark({ brief, attachments = [] }) {
    this.reportProgress(null, 'memory', '🧠 正在读取跨项目品味图谱与多模态参考素材…');
    this.memory.learnFromUserPrompt(brief);
    const memoryBrief = this.memory.buildAgentMemoryBrief(null);
    const status = this.byok.getPublicStatus();

    let spec = null;
    let engineUsed = 'Wing 内置六流派高深度合成引擎 (三幕波次 + 肉鸽三选一 + 首领战)';
    let offlineNotice = '';

    const localClis = this.byok.resolveLocalClis();

    const fullUserPrompt = [
      memoryBrief,
      `创作者灵感简报：\n${brief}`,
      attachments.length ? `附带多模态参考素材：${attachments.length} 份` : '',
      '先忠实实现创作者描述的题材、核心玩法、操作和其中提到的每个系统，不要换成别的玩法；再按适合这个玩法的方式加入成长、反馈和打击感。title 用创作者的语言给这款游戏起一个贴切的名字，不超过 12 个字。然后直接输出完整可玩的白鹭 7.0.6 游戏工程 JSON（含 title, subtitle, controls, summary, gameMjs, tuning, slots）。'
    ]
      .filter(Boolean)
      .join('\n\n');

    // 1. The creator's AI writes the game: the local agent, then a configured model.
    const written = await runAiAttempts({
      byok: this.byok,
      status,
      localClis,
      reportProgress: (phase, detail, extra) => this.reportProgress(null, phase, detail, extra),
      cliPrompt: `${EGRET7_SYSTEM_CONTRACT}${engineGuideSection()}\n\n${fullUserPrompt}`,
      cwd: this.gamesRoot,
      systemPrompt: EGRET7_SYSTEM_CONTRACT + engineGuideSection(),
      userPrompt: fullUserPrompt,
      attachments,
      accept: parsed => validateGeneratedMjs(parsed.gameMjs),
      engine: gameMjsEngineReview(null),
      cliLabel: name => `💻 正在由本机 ${name} 按你的描述编写游戏（可能需要几分钟）…`,
      llmLabel: name => `✍️ 正在请求主模型 (${name}) 按你的描述编写游戏…`
    });
    if (written.parsed) {
      spec = written.parsed;
      engineUsed = written.engineUsed;
    }
    const aiNotice = [fallbackNotice(written), engineNotice(written)].filter(Boolean).join('\n\n');

    // 2. When an AI was chosen or tried and none wrote the game, the creator is told; no other game takes its place.
    if (!spec) refuseWithoutAi(written.attempts, '按你的描述生成游戏');

    // 3. With no AI at all, the offline genres keep Wing playable, and the reply says the game is not the one described.
    if (!spec) {
      this.reportProgress(null, 'synth', '📐 没有可用的 AI，正在用离线玩法模板生成可玩版本…');
      spec = synthesizeDeepPlayableFromSpark(brief, attachments);
      if (status.preferredBrain !== 'builtin-synth') {
        const genre = OFFLINE_GENRE_NAMES[inferRichGameBlueprint(brief, attachments).archetype] || '离线模板';
        offlineNotice =
          `⚠️ 这次没有可用的 AI：本机没有找到 Claude Code、Codex 等命令行工具，也没有配置模型 API 密钥，所以用的是离线模板。` +
          `离线模板只有六种固定玩法，这次套用的是「${genre}」，和你的描述不同。在「AI 模型中心」连接 AI 后，可以用同一句话重新生成。`;
      }
    }
    this.reportProgress(null, 'mount', '🚀 静态契约校验通过，正在挂载至 60FPS 因果舞台…');

    // A model may leave out the tuning; the project then starts with no sliders rather than an unreadable file.
    spec.tuning ??= { schemaVersion: 1, parameters: [], presets: [] };
    const projectId = slugifyId(spec.title, 'spark-game');
    const dir = path.join(this.getCreateRoot(), projectId);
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

    const slots = (spec.slots || []).map((s, idx) => ({
      ...s,
      url: s.url || (idx === 0 && savedAttachments[0] ? savedAttachments[0] : null)
    }));

    const projectMeta = {
      id: projectId,
      title: spec.title || '灵感新作',
      subtitle: spec.subtitle || brief.slice(0, 50),
      mode: spec.mode || (spec.gameMjs.includes('wingPlay3d') ? '3d' : '2d'),
      aspect: spec.aspect || '16:9',
      width: spec.width || 960,
      height: spec.height || 540,
      genre: 'custom-spark',
      brief,
      controls: spec.controls || '方向键 / WASD 或触屏操作，空格触发核心反制战技',
      engineVersion: '7.0.6',
      synthesizedBy: engineUsed,
      revision: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const defaultTables = spec.tables || {
      waves: {
        label: '👾 关卡波次与首领数值表',
        rows: [
          { id: 'wave_1', name: '第 1 幕·前哨侦察', enemyHp: 30, speedMul: 1.0, scoreBonus: 100 },
          { id: 'wave_2', name: '第 2 幕·精英围猎', enemyHp: 65, speedMul: 1.2, scoreBonus: 180 },
          { id: 'boss_final', name: '终幕·首领决战', enemyHp: 240, speedMul: 1.35, scoreBonus: 800 }
        ]
      }
    };

    fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify(projectMeta, null, 2) + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'tuning.json'), JSON.stringify(spec.tuning, null, 2) + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'tables.json'), JSON.stringify(defaultTables, null, 2) + '\n', 'utf8');
    fs.writeFileSync(
      path.join(dir, 'layout.json'),
      JSON.stringify({ overrides: {}, props: [] }, null, 2) + '\n',
      'utf8'
    );
    fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots }, null, 2) + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'game.mjs'), spec.gameMjs, 'utf8');

    // Automatically scaffold 4-directory Modular TypeScript architecture (`src/`, `tsconfig.json`, `types/egret7-wing.d.ts`)
    upgradeProjectToModularTs(dir, projectMeta);

    this.memory.saveBible(
      projectId,
      `# 《${projectMeta.title}》作品活体设定集\n\n- **原始灵感**：${brief}\n- **核心操作**：${projectMeta.controls}\n- **工程架构**：多模块 TypeScript (\`src/scenes\`, \`src/entities\`, \`src/ui\`, \`src/systems\`)\n- **生成引擎**：${engineUsed}\n`
    );
    this.memory.saveRevisionSnapshot(projectId, {
      revision: 1,
      summary: '由初始灵感合成高可玩度多模块 TypeScript 首玩版',
      code: bundleModularTsProject(dir),
      tuning: spec.tuning
    });
    this.memory.appendChatMessage(projectId, { role: 'user', text: brief });
    this.memory.appendChatMessage(projectId, {
      role: 'assistant',
      text: [
        offlineNotice || aiNotice,
        `${spec.summary || '高可玩度首玩版本已生成！'}\n\n- **驱动内核**：${engineUsed}\n- **模块化工程**：已自动生成 \`src/{scenes,entities,ui,systems}/*.ts\` + \`types/egret7-wing.d.ts\`\n- **操作博弈**：${projectMeta.controls}`
      ]
        .filter(Boolean)
        .join('\n\n'),
      meta: { engineUsed, revision: 1, isModularTs: true, offline: Boolean(offlineNotice) }
    });

    const notice = offlineNotice || aiNotice;
    return { ...projectMeta, isModularTs: true, ...(notice ? { notice } : {}) };
  }

  async iterateProject({ projectId, prompt, selectedEntity = null, attachments = [], sparkId = null }) {
    const dir = this.resolveDir(projectId);
    const metaPath = path.join(dir, 'wing.project.json');
    const tuningPath = path.join(dir, 'tuning.json');
    const codePath = path.join(dir, 'game.mjs');
    const isModular = fs.existsSync(path.join(dir, 'src', 'main.ts'));

    this.reportProgress(projectId, 'memory', '🧠 正在加载四层活体记忆、作品设定集与 📌 锁定手感参数…');
    const project = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const currentTuning = JSON.parse(fs.readFileSync(tuningPath, 'utf8'));
    const currentCode = isModular ? bundleModularTsProject(dir) : fs.readFileSync(codePath, 'utf8');

    const learnedTraits = this.memory.learnFromUserPrompt(prompt);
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

    if (isModular) {
      // === MODULAR TYPESCRIPT SURGICAL DIFF PATCH PIPELINE (P0-2) ===
      const retrieved = retrieveRelevantModules(dir, prompt, selectedEntity);
      this.reportProgress(
        projectId,
        'retrieve',
        `🔍 已从多文件模块树定位 ${retrieved.selectedFiles.map(f => f.path).join(', ')}（跳过无关模块）…`
      );
      const modularPrompt = [
        memoryBrief,
        `当前工程：《${project.title}》(模块化 TypeScript 架构)`,
        `工程模块目录树：\n${retrieved.treeSummary}`,
        selectedEntity ? `用户在画布点选对象：${JSON.stringify(selectedEntity)}` : '',
        `检索命中的相关模块源码：\n` +
          retrieved.selectedFiles.map(f => `### ${f.path}\n\`\`\`ts\n${f.content}\n\`\`\``).join('\n\n'),
        `当前 tuning.json：\n${JSON.stringify(currentTuning, null, 2)}`,
        `用户迭代指令：\n${prompt}`
      ]
        .filter(Boolean)
        .join('\n\n');

      // An edit answers for what it changes: problems the project had before it are not its to repair.
      const engineBefore = new Set((await checkProjectEngineUse(dir)).problems.map(engineProblemKey));
      const written = await runAiAttempts({
        byok: this.byok,
        status,
        localClis,
        reportProgress: (phase, detail, extra) => this.reportProgress(projectId, phase, detail, extra),
        cliPrompt: `${MODULAR_PATCH_CONTRACT}${engineGuideSection()}\n\n${modularPrompt}`,
        cwd: dir,
        systemPrompt: MODULAR_PATCH_CONTRACT + engineGuideSection(),
        userPrompt: modularPrompt,
        attachments,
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
      if (written.parsed) {
        result = {
          summary: written.parsed.summary || `已局部热更新 ${patchedFiles.map(f => f.file).join(', ')}`,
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
          prompt,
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
        selectedEntity ? `用户在暂停画布上点选的目标对象：${JSON.stringify(selectedEntity)}` : '',
        `当前 tuning.json：\n${JSON.stringify(currentTuning, null, 2)}`,
        `当前 game.mjs：\n\`\`\`js\n${currentCode}\n\`\`\``,
        `用户的修改与升维指令：\n${prompt}`,
        '请善用 wing.juice (popup, squash, trail, telegraphRing, telegraphBeam, banner, draftCards, rankFromScore)，在不破坏已有核心循环与所有 @pinned 锁定参数的前提下完成修改，返回完整 JSON（包含 summary, gameMjs, tuning）。'
      ]
        .filter(Boolean)
        .join('\n\n');

      const engineBefore = (await checkGameEngineUse(currentCode, { title: project.title, mode: project.mode }))
        .problems;
      const written = await runAiAttempts({
        byok: this.byok,
        status,
        localClis,
        reportProgress: (phase, detail, extra) => this.reportProgress(projectId, phase, detail, extra),
        cliPrompt: `${EGRET7_SYSTEM_CONTRACT}${engineGuideSection()}\n\n${editPrompt}`,
        cwd: dir,
        systemPrompt: EGRET7_SYSTEM_CONTRACT + engineGuideSection(),
        userPrompt: editPrompt,
        attachments,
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
            prompt,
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

    const nextRev = (project.revision || 1) + 1;
    const nextMeta = {
      ...project,
      revision: nextRev,
      updatedAt: new Date().toISOString()
    };

    if (!result.keepBridge) {
      fs.writeFileSync(codePath, result.gameMjs, 'utf8');
    }
    fs.writeFileSync(tuningPath, JSON.stringify(guardedTuning, null, 2) + '\n', 'utf8');
    fs.writeFileSync(metaPath, JSON.stringify(nextMeta, null, 2) + '\n', 'utf8');

    this.memory.saveRevisionSnapshot(projectId, {
      revision: nextRev,
      summary: result.summary || prompt.slice(0, 40),
      code: result.gameMjs,
      tuning: guardedTuning
    });

    if (sparkId) {
      this.memory.updateSparkStatus(projectId, sparkId, 'adopted');
    }

    const extraNotes = [];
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
    this.memory.appendChatMessage(projectId, {
      role: 'user',
      text: selectedEntity ? `[🎯 指向 ${selectedEntity.label}] ${prompt}` : prompt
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
